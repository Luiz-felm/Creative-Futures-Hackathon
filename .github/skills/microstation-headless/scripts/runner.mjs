import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, mkdtemp, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { clearTimeout, setTimeout } from "node:timers";
import { fileURLToPath, pathToFileURL } from "node:url";

const scriptsDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptsDir, "../../../..");
const maximumSourceBytes = 262144;
const maximumReportBytes = 65536;
const inheritedNames = [
  "SystemRoot", "PATH", "TEMP", "TMP", "LOCALAPPDATA", "APPDATA", "USERPROFILE",
  "ProgramData", "ProgramFiles", "COMPUTERNAME",
];

export class GenerationError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.name = "GenerationError";
  }
}

export function parseArguments(args, env = process.env) {
  const options = {
    microStationDir: resolve(env.MS_HEADLESS_DIR ?? "C:\\Program Files\\Bentley\\MicroStation 2026\\MicroStation"),
    pythonPath: resolve(env.MS_HEADLESS_PYTHON ?? "C:\\ProgramData\\Bentley\\PowerPlatformPython\\python\\python.exe"),
    outputRoot: resolve(env.MS_HEADLESS_OUTPUT ?? join(repoRoot, "generated", "microstation")),
    timeoutMs: 240000,
    name: "geometry",
  };
  const valueFlags = new Set(["--script", "--name", "--output-root", "--microstation-dir", "--python", "--timeout-ms", "--expect-size"]);
  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index];
    if (flag === "--check" || flag === "--help") {
      options[flag.slice(2)] = true;
      continue;
    }
    if (!valueFlags.has(flag) || !args[index + 1] || args[index + 1].startsWith("--")) {
      throw new GenerationError("arguments", `Unknown option or missing value: ${flag}`);
    }
    const value = args[++index];
    if (flag === "--script") options.script = resolve(value);
    if (flag === "--name") options.name = value;
    if (flag === "--output-root") options.outputRoot = resolve(value);
    if (flag === "--microstation-dir") options.microStationDir = resolve(value);
    if (flag === "--python") options.pythonPath = resolve(value);
    if (flag === "--timeout-ms") options.timeoutMs = /^\d+$/.test(value) ? Number(value) : NaN;
    if (flag === "--expect-size") options.expectedSize = value.split(",").map(Number);
  }
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(options.name)) {
    throw new GenerationError("arguments", "Name must be 1-64 lowercase letters, digits, or hyphens.");
  }
  if (!Number.isSafeInteger(options.timeoutMs) || options.timeoutMs < 1000 || options.timeoutMs > 900000) {
    throw new GenerationError("arguments", "Timeout must be 1000-900000 milliseconds.");
  }
  if (options.expectedSize && (options.expectedSize.length !== 3 || options.expectedSize.some(value => !Number.isFinite(value) || value < 0))) {
    throw new GenerationError("arguments", "Expected size must be three finite, nonnegative metre dimensions: x,y,z.");
  }
  if (!options.help && !options.check && !options.script) {
    throw new GenerationError("arguments", "Provide --script <geometry.py>, or use --check.");
  }
  for (const path of [options.microStationDir, options.outputRoot]) validateBatchPath(path);
  return options;
}

function validateBatchPath(path) {
  if (Array.from(path).some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) >= 127 || ['"', "[", "]"].includes(character))) {
    throw new GenerationError("arguments", "MicroStation batch paths must be ASCII and cannot contain quotes, brackets, or control characters.");
  }
}

function childEnvironment() {
  return Object.fromEntries(inheritedNames.flatMap(name => {
    const key = Object.keys(process.env).find(candidate => candidate.toLowerCase() === name.toLowerCase());
    return key ? [[name, process.env[key]]] : [];
  }));
}

async function killChild(pid) {
  if (process.platform !== "win32") {
    process.kill(pid, "SIGKILL");
    return;
  }
  await new Promise((fulfill, reject) => {
    const killer = spawn(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe"),
      ["/PID", String(pid), "/T", "/F"], { windowsHide: true, shell: false, stdio: "ignore", env: childEnvironment() });
    killer.once("error", reject);
    killer.once("close", code => {
      if (code === 0) fulfill();
      else {
        try {
          process.kill(pid, 0);
          reject(new GenerationError("cleanup", "Could not terminate the owned process tree."));
        } catch (error) {
          if (error.code === "ESRCH") fulfill();
          else reject(error);
        }
      }
    });
  });
}

export async function runProcess(file, args, { cwd, timeoutMs, signal, verbatim = false }) {
  if (signal?.aborted) throw new GenerationError("cancelled", "Generation cancelled.");
  return new Promise((fulfill, reject) => {
    const child = spawn(file, args, {
      cwd, shell: false, windowsHide: true, env: childEnvironment(),
      windowsVerbatimArguments: verbatim,
      argv0: process.platform === "win32" && verbatim ? `"${file}"` : undefined,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let failure;
    let termination;
    const stop = code => {
      if (failure) return;
      failure = new GenerationError(code, code === "timeout" ? "Generation exceeded its time limit." : "Generation cancelled.");
      if (child.pid) {
        termination = killChild(child.pid);
        void termination.catch(() => {});
      }
    };
    const timer = setTimeout(() => stop("timeout"), timeoutMs);
    const onAbort = () => stop("cancelled");
    signal?.addEventListener("abort", onAbort, { once: true });
    if (signal?.aborted) onAbort();
    child.stdout.on("data", chunk => { stdout = (stdout + chunk.toString("utf8")).slice(0, maximumReportBytes); });
    child.stderr.on("data", chunk => { stderr = (stderr + chunk.toString("utf8")).slice(0, maximumReportBytes); });
    child.once("error", error => { failure = error; });
    child.once("close", async code => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      try {
        await termination;
        if (failure) throw failure;
        if (code !== 0) throw new GenerationError("process-failed", `Process exited with code ${code}: ${stderr.slice(0, 2000)}`);
        fulfill({ stdout, stderr });
      } catch (error) {
        reject(error);
      }
    });
  });
}

export async function preflight(options, platform = process.platform) {
  if (platform !== "win32") throw new GenerationError("installation", "Headless MicroStation requires Windows.");
  const files = [
    join(options.microStationDir, "MicroStation.exe"),
    join(options.microStationDir, "Default", "Seed", "seed3d.dgn"),
    join(options.microStationDir, "MdlSys", "Asneeded", "UstnPython.ma"),
    options.pythonPath,
  ];
  for (const file of files) {
    const info = await stat(file).catch(() => null);
    if (!info?.isFile()) throw new GenerationError("installation", `Required installation file is missing: ${file}`);
  }
  return { ok: true, state: "installed", microStationDir: options.microStationDir, pythonPath: options.pythonPath,
    outputRoot: options.outputRoot, licensing: "A signed-in licensed desktop session is required; file checks do not prove licensing." };
}

export function batchFiles(jobDir, stage) {
  validateBatchPath(jobDir);
  const commandPath = join(jobDir, `${stage}.cmd`);
  const script = stage === "build" ? "run_design.py" : "verify_design.py";
  return {
    command: `MDL SILENTLOAD UstnPython\r\nPYTHON LOAD "${join(jobDir, script)}"\r\n`,
    job: ["[SETTINGS=bpOptions]", `   logFile=${join(jobDir, `${stage}.log`)}`,
      `   cmdFileName=${commandPath}`, "   clearLog=1", "   initialModel=-18",
      `[source=${join(jobDir, "design.dgn")}]`, "[MODEL=:AllModels:]", ""].join("\r\n"),
  };
}

async function readBounded(path, limit) {
  const info = await stat(path);
  if (info.size > limit) throw new GenerationError("invalid-report", `Report exceeds its size limit: ${path}`);
  return readFile(path, "utf8");
}

async function readReport(path) {
  try {
    const value = JSON.parse(await readBounded(path, maximumReportBytes));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected an object");
    return value;
  } catch (error) {
    throw new GenerationError("invalid-report", `Missing or invalid report ${path}: ${error.message}`);
  }
}

export async function generate(options, dependencies = {}) {
  const execute = dependencies.runProcess ?? runProcess;
  await preflight(options, dependencies.platform ?? process.platform);
  const sourceInfo = await stat(options.script);
  if (!sourceInfo.isFile() || sourceInfo.size > maximumSourceBytes) {
    throw new GenerationError("script-blocked", "Geometry script must be a file no larger than 262144 bytes.");
  }
  const source = await readFile(options.script);
  if (source.length > maximumSourceBytes) throw new GenerationError("script-blocked", "Geometry script is too large.");
  const hash = createHash("sha256").update(source).digest("hex");
  const lockPath = dependencies.lockPath ?? join(tmpdir(), "microstation-headless.lock");
  let lock;
  try {
    lock = await open(lockPath, "wx");
  } catch (error) {
    if (error.code === "EEXIST") throw new GenerationError("busy", `Another job or a stale lock exists: ${lockPath}. Do not remove it while a job is active.`);
    throw error;
  }
  let jobDir;
  try {
    await lock.writeFile(JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }) + "\n");
    await mkdir(options.outputRoot, { recursive: true });
    jobDir = await mkdtemp(join(options.outputRoot, `${options.name}-`));
    validateBatchPath(jobDir);
    const deadline = Date.now() + options.timeoutMs;
    const remaining = () => {
      if (options.signal?.aborted) throw new GenerationError("cancelled", "Generation cancelled.");
      const duration = deadline - Date.now();
      if (duration <= 0) throw new GenerationError("timeout", "Generation exceeded its time limit.");
      return duration;
    };
    await writeFile(join(jobDir, "design_script.py"), source, { flag: "wx" });
    for (const name of ["run_design.py", "verify_design.py", "policy.json"]) {
      await copyFile(join(scriptsDir, name), join(jobDir, name));
    }
    const checked = await execute(options.pythonPath,
      ["-I", "-B", join(scriptsDir, "check_script.py"), join(jobDir, "design_script.py"), join(jobDir, "policy.json")],
      { timeoutMs: Math.min(15000, remaining()), signal: options.signal });
    let verdict;
    try { verdict = JSON.parse(checked.stdout); } catch { throw new GenerationError("script-blocked", "Checker returned an invalid verdict."); }
    await writeFile(join(jobDir, "verdict.json"), JSON.stringify(verdict, null, 2) + "\n", { flag: "wx" });
    if (verdict.approved !== true || verdict.scriptSha256 !== hash || verdict.policyVersion !== "1" || !Array.isArray(verdict.violations) || verdict.violations.length) {
      throw new GenerationError("script-blocked", `Script was not approved. Inspect ${join(jobDir, "verdict.json")}.`);
    }
    await writeFile(join(jobDir, "approved.sha256"), hash + "\n", { flag: "wx" });
    const sessionCheck = await execute(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
      ["-NoProfile", "-NonInteractive", "-Command", "@(Get-Process MicroStation -ErrorAction SilentlyContinue) | ForEach-Object { $_.Id }"],
      { timeoutMs: Math.min(15000, remaining()), signal: options.signal });
    if (sessionCheck.stdout.trim()) throw new GenerationError("busy", "Close the existing MicroStation session before running a headless job. It has not been disturbed.");
    await copyFile(join(options.microStationDir, "Default", "Seed", "seed3d.dgn"), join(jobDir, "design.dgn"));
    let build;
    let verification;
    for (const stage of ["build", "verify"]) {
      const files = batchFiles(jobDir, stage);
      await writeFile(join(jobDir, `${stage}.cmd`), files.command, { encoding: "ascii", flag: "wx" });
      await writeFile(join(jobDir, `${stage}.bprc`), files.job, { encoding: "ascii", flag: "wx" });
      const result = await execute(join(options.microStationDir, "MicroStation.exe"), ["-wabatchprocess", `-i"${join(jobDir, `${stage}.bprc`)}"`],
        { cwd: options.microStationDir, timeoutMs: remaining(), signal: options.signal, verbatim: true });
      await writeFile(join(jobDir, `${stage}.process.json`), JSON.stringify(result, null, 2) + "\n", { flag: "wx" });
      const log = await readBounded(join(jobDir, `${stage}.log`), 1048576);
      if (!/\b[1-9]\d* files processed\b/i.test(log)) {
        throw new GenerationError("batch-failed", `Batch ${stage} processed no file. Inspect ${stage}.log for startup, script, or licensing failures.`);
      }
      if (stage === "build") {
        build = await readReport(join(jobDir, "result.json"));
        if (build.ok !== true || !Number.isSafeInteger(build.elementsAdded) || build.elementsAdded <= 0 || !Number.isFinite(build.uorPerMeter) || build.uorPerMeter <= 0) {
          throw new GenerationError("build-failed", `Geometry was not saved successfully. Inspect ${join(jobDir, "result.json")}.`);
        }
      } else {
        verification = await readReport(join(jobDir, "verify.json"));
        const dimensions = [verification.rangeMeters?.x, verification.rangeMeters?.y, verification.rangeMeters?.z];
        if (verification.ok !== true || verification.has3dGraphic !== true || !Number.isSafeInteger(verification.elementCount) || verification.elementCount <= 0 ||
          dimensions.some(value => !Number.isFinite(value) || value < 0) || !dimensions.some(value => value > 0)) {
          throw new GenerationError("verification-failed", "The reopened DGN has no verified nonempty geometry. Inspect verify.json.");
        }
        if (options.expectedSize && dimensions.some((value, index) => Math.abs(value - options.expectedSize[index]) > 0.0001)) {
          throw new GenerationError("verification-failed", "The reopened geometry does not match the requested metre dimensions. Inspect verify.json.");
        }
      }
    }
    const info = await stat(join(jobDir, "design.dgn"));
    if (!info.isFile() || info.size < 8) throw new GenerationError("verification-failed", "The saved DGN is missing or empty.");
    remaining();
    const designPath = join(jobDir, `${options.name}.dgn`);
    await rename(join(jobDir, "design.dgn"), designPath);
    const report = { ok: true, designPath, jobDir, bytes: info.size, scriptSha256: hash,
      elementCount: verification.elementCount, rangeMeters: verification.rangeMeters, elementsAdded: build.elementsAdded };
    await writeFile(join(jobDir, "generation.json"), JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
    return report;
  } catch (error) {
    if (jobDir) {
      error.jobDir = jobDir;
      await writeFile(join(jobDir, "failure.json"), JSON.stringify({ ok: false, code: error.code ?? "generation-failed", message: error.message, jobDir }, null, 2) + "\n");
    }
    throw error;
  } finally {
    await lock.close();
    await rm(lockPath, { force: true });
  }
}

async function main() {
  const controller = new globalThis.AbortController();
  const abort = () => controller.abort();
  process.on("SIGINT", abort);
  process.on("SIGTERM", abort);
  try {
    const options = parseArguments(process.argv.slice(2));
    if (options.help) {
      process.stdout.write("Usage: npm run microstation -- --script <geometry.py> --name <name>\nOptions: --check, --output-root <folder>, --microstation-dir <folder>, --python <exe>, --timeout-ms <1000-900000>, --expect-size <x,y,z>\n");
      return;
    }
    const result = options.check ? await preflight(options) : await generate({ ...options, signal: controller.signal });
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  } catch (error) {
    process.stderr.write(JSON.stringify({ ok: false, code: error.code ?? "generation-failed", message: error.message, jobDir: error.jobDir }, null, 2) + "\n");
    process.exitCode = 1;
  } finally {
    process.off("SIGINT", abort);
    process.off("SIGTERM", abort);
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) await main();