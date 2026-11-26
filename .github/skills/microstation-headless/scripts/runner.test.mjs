import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { batchFiles, generate, parseArguments, runProcess } from "./runner.mjs";

const scriptsDir = dirname(fileURLToPath(import.meta.url));

async function fixture(context, changes = {}) {
  const root = await mkdtemp(join(tmpdir(), "ms-headless-test "));
  context.after(() => rm(root, { recursive: true, force: true }));
  const microStationDir = join(root, "MicroStation install");
  for (const file of ["MicroStation.exe", "Default/Seed/seed3d.dgn", "MdlSys/Asneeded/UstnPython.ma"]) {
    const path = join(microStationDir, file);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, "qualified seed fixture");
  }
  const pythonPath = join(root, "python.exe");
  await writeFile(pythonPath, "fixture");
  const script = join(root, "geometry.py");
  const source = await readFile(join(scriptsDir, "../assets/box.py"));
  await writeFile(script, source);
  const options = { microStationDir, pythonPath, script, outputRoot: join(root, "generated"), name: "box", timeoutMs: 10000,
    expectedSize: [1.2, 1.0, 0.8] };
  const calls = [];
  const execute = async (file, args, settings) => {
    calls.push({ file, args, settings });
    if (file === pythonPath) {
      return { stdout: JSON.stringify({ approved: !changes.blocked, violations: changes.blocked ? [{ rule: "statement" }] : [],
        policyVersion: "1", scriptSha256: changes.wrongHash ? "wrong" : createHash("sha256").update(source).digest("hex") }), stderr: "" };
    }
    if (file.endsWith("powershell.exe")) return { stdout: changes.busy ? "12345" : "", stderr: "" };
    const batchPath = args[1].slice(3, -1);
    const jobDir = dirname(batchPath);
    const stage = batchPath.endsWith("build.bprc") ? "build" : "verify";
    await writeFile(join(jobDir, `${stage}.log`), changes.zeroFiles ? "BatchProcess: 0 files processed" : "BatchProcess: 1 files processed");
    if (stage === "build") {
      await writeFile(join(jobDir, "result.json"), changes.malformed ? "invalid json" : JSON.stringify({ ok: true, elementsAdded: 1, uorPerMeter: 10000 }));
    } else {
      await writeFile(join(jobDir, "verify.json"), JSON.stringify({ ok: !changes.empty, has3dGraphic: !changes.empty,
        elementCount: changes.empty ? 0 : 1, rangeMeters: { x: changes.wrongSize ? 10 : 1.2, y: 1, z: 0.8 } }));
      changes.cancelController?.abort();
    }
    return { stdout: "", stderr: "" };
  };
  return { root, options, calls, dependencies: { runProcess: execute, platform: "win32", lockPath: join(root, "job.lock") } };
}

test("validates options and batch-path injection before execution", () => {
  for (const args of [["--name", "../escape"], ["--script"], ["--unknown"], ["--timeout-ms", "NaN"],
    ["--expect-size", "1,2,NaN"], ["--output-root", "bad\n[source=other]"]]) {
    assert.throws(() => parseArguments(args), { code: "arguments" });
  }
  const options = parseArguments(["--script", "geometry.py", "--name", "beam", "--expect-size", "1,2,3"], {});
  assert.equal(options.name, "beam");
  assert.deepEqual(options.expectedSize, [1, 2, 3]);
});

test("writes settings before sources and quotes absolute Python key-ins", () => {
  const files = batchFiles(join(tmpdir(), "job with spaces"), "build");
  assert.ok(files.job.indexOf("[SETTINGS=bpOptions]") < files.job.indexOf("[source="));
  assert.match(files.command, /PYTHON LOAD ".*run_design\.py"/);
  assert.match(files.job, /\[MODEL=:AllModels:\]/);
});

test("publishes only verified geometry and preserves prior outputs", async context => {
  const { options, calls, dependencies } = await fixture(context);
  const first = await generate(options, dependencies);
  const second = await generate(options, dependencies);
  assert.notEqual(first.designPath, second.designPath);
  assert.ok((await stat(first.designPath)).size > 0);
  assert.equal(first.ok, true);
  assert.deepEqual(first.rangeMeters, { x: 1.2, y: 1, z: 0.8 });
  const native = calls.filter(call => call.file.endsWith("MicroStation.exe"));
  assert.equal(native.length, 4);
  assert.ok(native.every(call => call.settings.verbatim && call.settings.cwd === options.microStationDir));
  await assert.rejects(stat(dependencies.lockPath), { code: "ENOENT" });
});

for (const [label, changes, code] of [
  ["blocked scripts", { blocked: true }, "script-blocked"],
  ["hash mismatches", { wrongHash: true }, "script-blocked"],
  ["existing sessions", { busy: true }, "busy"],
  ["zero processed files despite exit zero", { zeroFiles: true }, "batch-failed"],
  ["malformed reports", { malformed: true }, "invalid-report"],
  ["empty reopened geometry", { empty: true }, "verification-failed"],
  ["wrong dimensions", { wrongSize: true }, "verification-failed"],
]) {
  test(`rejects ${label} without publishing a successful DGN`, async context => {
    const { options, calls, dependencies } = await fixture(context, changes);
    let jobDir;
    await assert.rejects(generate(options, dependencies), error => {
      assert.equal(error.code, code);
      jobDir = error.jobDir;
      return true;
    });
    assert.equal(JSON.parse(await readFile(join(jobDir, "failure.json"), "utf8")).ok, false);
    await assert.rejects(stat(join(jobDir, "box.dgn")), { code: "ENOENT" });
    await assert.rejects(stat(dependencies.lockPath), { code: "ENOENT" });
    if (changes.blocked || changes.wrongHash || changes.busy) assert.equal(calls.filter(call => call.file.endsWith("MicroStation.exe")).length, 0);
  });
}

test("does not remove another job's lock", async context => {
  const { options, dependencies } = await fixture(context);
  await writeFile(dependencies.lockPath, "other owner");
  await assert.rejects(generate(options, dependencies), { code: "busy" });
  assert.equal(await readFile(dependencies.lockPath, "utf8"), "other owner");
});

test("releases its lock on cancellation", async context => {
  const { options, dependencies } = await fixture(context);
  const controller = new globalThis.AbortController();
  controller.abort();
  await assert.rejects(generate({ ...options, signal: controller.signal }, dependencies), { code: "cancelled" });
  await assert.rejects(stat(dependencies.lockPath), { code: "ENOENT" });
});

test("does not publish when cancelled during final verification", async context => {
  const controller = new globalThis.AbortController();
  const { options, dependencies } = await fixture(context, { cancelController: controller });
  await assert.rejects(generate({ ...options, signal: controller.signal }, dependencies), { code: "cancelled" });
  await assert.rejects(stat(dependencies.lockPath), { code: "ENOENT" });
});

test("terminates an owned process when its deadline expires", async () => {
  await assert.rejects(runProcess(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { timeoutMs: 250 }), { code: "timeout" });
});

test("reports executable launch failures", async () => {
  await assert.rejects(runProcess(join(tmpdir(), "missing-ms-executable"), [], { timeoutMs: 1000 }), { code: "ENOENT" });
});

const checkerPython = parseArguments(["--check"], {}).pythonPath;
test("real Python checker accepts geometry and rejects dangerous or excessive scripts", { skip: !existsSync(checkerPython) }, async context => {
  const { options } = await fixture(context);
  const valid = await readFile(options.script, "utf8");
  const cases = [
    [valid, true],
    ["for index in range(3):\n    print(index)\n", true],
    ["import os\n", false],
    ["open('other-file', 'w')\n", false],
    ["model.SendKeyin('FILEDESIGN')\n", false],
    ["model.ProcessChanges(0)\n", false],
    ["model.GetDgnFile().DoSaveTo('outside.dgn')\n", false],
    ["DgnGCS = 1\n", false],
    ["MaterialManager.GetManager().__class__\n", false],
    ["level = model.GetDgnFile().GetLevelCache().CreateLevel('Test', LEVEL_NULL_CODE, LEVEL_NULL_ID)\n", true],
    ["base = BaseGCS()\n", true],
    ["print.__call__.__globals__\n", false],
    ["while True:\n    pass\n", false],
    ["print(2 ** 100000)\n", false],
    [`print('${"a".repeat(1001)}')\n`, false],
    ["pass\n".repeat(60000), false],
  ];
  for (const [source, approved] of cases) {
    await writeFile(options.script, source);
    const result = await runProcess(checkerPython,
      ["-I", "-B", join(scriptsDir, "check_script.py"), options.script, join(scriptsDir, "policy.json")], { timeoutMs: 15000 });
    const verdict = JSON.parse(result.stdout);
    assert.equal(verdict.approved, approved, source.slice(0, 100));
    assert.equal(verdict.scriptSha256, createHash("sha256").update(source).digest("hex"));
    assert.equal(verdict.violations.length === 0, approved);
  }
});