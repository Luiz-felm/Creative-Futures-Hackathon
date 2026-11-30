#!/usr/bin/env node
/**
 * Zero-dependency local launcher for Creative Futures Hackathon.
 *
 * Serves welcome.html on http://127.0.0.1:4173 (override with HACKATHON_PORT)
 * and provides local endpoints so Launch and Fork buttons execute real
 * workspace commands without requiring participants to touch the terminal.
 */
import { createServer } from "node:http";
import { execFileSync, spawn } from "node:child_process";
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { collectWelcomeData, REPO_ROOT, writeWelcomeDataFile } from "./build-welcome-data.mjs";

const PORT = Number(process.env.HACKATHON_PORT || 4173);
const HOST = "127.0.0.1";

/** @type {Map<string, { child: import('node:child_process').ChildProcess, url: string, pid: number, startedAt: string, cwd: string }>} */
const running = new Map();

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Private-Network": "true",
};

function sendJson(res, status, payload) {
  res.writeHead(status, {
    ...CORS_HEADERS,
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolveBody, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) reject(new Error("Request body too large"));
    });
    req.on("end", () => {
      if (!raw) return resolveBody({});
      try {
        resolveBody(JSON.parse(raw));
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

function killProcessTree(child) {
  if (!child || child.killed || !child.pid) return;
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      child.kill("SIGTERM");
    }
  }
}

function runCommand(cmd, cwd) {
  return new Promise((resolveCmd, rejectCmd) => {
    const child = spawn(cmd, { cwd, shell: true, stdio: "inherit" });
    child.on("error", rejectCmd);
    child.on("exit", (code) => {
      if (code === 0) resolveCmd();
      else rejectCmd(new Error(`Command "${cmd}" exited with code ${code}`));
    });
  });
}

async function waitForUrl(url, timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { method: "GET" });
      if (res.status < 500) return true;
    } catch {
      // Server still starting
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

function serializeRunning() {
  const out = {};
  for (const [id, info] of running.entries()) {
    out[id] = {
      status: "running",
      url: info.url,
      pid: info.pid,
      startedAt: info.startedAt,
    };
  }
  return out;
}

async function handleLaunch(body, res) {
  const id = String(body.id || "").trim();
  const data = collectWelcomeData(REPO_ROOT);

  let targetDir;
  let installCmd = null;
  let launchCmd = null;
  let readyUrl = null;
  let key = id;

  if (id === "__app__") {
    if (!data.forkedApp.exists || !data.forkedApp.launchCmd) {
      return sendJson(res, 404, { ok: false, error: "No launchable forked app found in app/." });
    }
    targetDir = join(REPO_ROOT, "app");
    installCmd = data.forkedApp.installCmd;
    launchCmd = data.forkedApp.launchCmd;
    readyUrl = data.forkedApp.readyUrl;
  } else {
    const tpl = data.templates.find((t) => t.id === id);
    if (!tpl) {
      return sendJson(res, 404, { ok: false, error: `Unknown template: ${id}` });
    }
    if (!tpl.launchCmd) {
      return sendJson(res, 400, { ok: false, error: `Template "${tpl.name}" has no launchCmd configured.` });
    }
    targetDir = join(REPO_ROOT, "templates", tpl.folder);
    installCmd = tpl.installCmd;
    launchCmd = tpl.launchCmd;
    readyUrl = tpl.readyUrl;
  }

  // If already running and healthy, reuse it immediately
  if (running.has(key)) {
    const existing = running.get(key);
    const alive = existing.url ? await waitForUrl(existing.url, 1500) : true;
    if (alive) {
      return sendJson(res, 200, { ok: true, id: key, url: existing.url, status: "running", reused: true });
    }
    killProcessTree(existing.child);
    running.delete(key);
  }

  // If another process is using the same readyUrl (e.g. template vs forked app on same port), stop it first
  if (readyUrl) {
    for (const [otherKey, otherInfo] of running.entries()) {
      if (otherInfo.url === readyUrl && otherKey !== key) {
        killProcessTree(otherInfo.child);
        running.delete(otherKey);
      }
    }
  }

  try {
    if (installCmd && !existsSync(join(targetDir, "node_modules"))) {
      console.log(`[launcher] Installing dependencies for ${key}...`);
      await runCommand(installCmd, targetDir);
    }

    console.log(`[launcher] Starting ${key} in ${targetDir}: ${launchCmd}`);
    const child = spawn(launchCmd, {
      cwd: targetDir,
      shell: true,
      stdio: "inherit",
      detached: process.platform !== "win32",
    });

    const record = {
      child,
      url: readyUrl,
      pid: child.pid,
      startedAt: new Date().toISOString(),
      cwd: targetDir,
    };
    running.set(key, record);

    child.on("exit", () => {
      if (running.get(key)?.child === child) {
        running.delete(key);
      }
    });

    if (readyUrl) {
      const ready = await waitForUrl(readyUrl, 25000);
      if (!ready) {
        return sendJson(res, 504, {
          ok: false,
          error: `Started "${key}", but ${readyUrl} did not respond within 25s. Check the launcher terminal output.`,
        });
      }
    }

    return sendJson(res, 200, { ok: true, id: key, url: readyUrl, status: "running" });
  } catch (err) {
    return sendJson(res, 500, { ok: false, error: err.message || String(err) });
  }
}

function handleStop(body, res) {
  const id = String(body.id || "").trim();
  const info = running.get(id);
  if (!info) {
    return sendJson(res, 200, { ok: true, id, status: "stopped" });
  }
  killProcessTree(info.child);
  running.delete(id);
  console.log(`[launcher] Stopped ${id}`);
  return sendJson(res, 200, { ok: true, id, status: "stopped" });
}

function handleFork(body, res) {
  const id = String(body.id || "").trim();
  const overwrite = Boolean(body.overwrite);
  const data = collectWelcomeData(REPO_ROOT);
  const tpl = data.templates.find((t) => t.id === id);

  if (!tpl) {
    return sendJson(res, 404, { ok: false, error: `Unknown template: ${id}` });
  }
  if (tpl.forkable === false) {
    return sendJson(res, 400, { ok: false, error: `Template "${tpl.name}" cannot be forked.` });
  }

  const srcDir = join(REPO_ROOT, "templates", tpl.folder);
  const destDir = join(REPO_ROOT, "app");

  if (existsSync(destDir) && !overwrite) {
    return sendJson(res, 409, {
      ok: false,
      code: "APP_EXISTS",
      error: "app/ already exists. Confirm overwrite if you want to replace it with this template.",
      existingOrigin: data.forkedApp.origin,
    });
  }

  // Stop any running process inside app/ before replacing it
  if (running.has("__app__")) {
    killProcessTree(running.get("__app__").child);
    running.delete("__app__");
  }

  try {
    if (existsSync(destDir)) {
      rmSync(destDir, { recursive: true, force: true });
    }
    cpSync(srcDir, destDir, {
      recursive: true,
      filter: (src) => {
        const norm = src.replace(/\\/g, "/");
        return !norm.endsWith("/node_modules") && !norm.endsWith("/.git");
      },
    });

    const origin = {
      templateId: tpl.id,
      templateName: tpl.name,
      forkedAt: new Date().toISOString(),
    };
    writeFileSync(join(destDir, ".fork-origin.json"), JSON.stringify(origin, null, 2) + "\n", "utf8");
    writeWelcomeDataFile(REPO_ROOT);
    console.log(`[launcher] Forked template "${tpl.name}" into app/`);

    return sendJson(res, 200, {
      ok: true,
      targetDir: "app",
      origin,
    });
  } catch (err) {
    return sendJson(res, 500, { ok: false, error: err.message || String(err) });
  }
}

function handleUnfork(res, repoRoot = REPO_ROOT) {
  if (running.has("__app__")) {
    killProcessTree(running.get("__app__").child);
    running.delete("__app__");
  }

  const destDir = join(repoRoot, "app");
  try {
    const removed = existsSync(destDir);
    if (removed) {
      rmSync(destDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
    }
    writeWelcomeDataFile(repoRoot);
    console.log(`[launcher] Unforked app/ (removed=${removed})`);
    return sendJson(res, 200, { ok: true, removed });
  } catch (err) {
    return sendJson(res, 500, { ok: false, error: err.message || String(err) });
  }
}

let cachedVsCodeCli = null;

function findCliJsInRoot(rootDir, fsDeps = { existsSync, readdirSync }) {
  const direct = join(rootDir, "resources", "app", "out", "cli.js");
  if (fsDeps.existsSync(direct)) return direct;
  // Modern VS Code installs place versioned resources inside a commit-hash subfolder
  try {
    const entries = fsDeps.readdirSync(rootDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const nested = join(rootDir, entry.name, "resources", "app", "out", "cli.js");
      if (fsDeps.existsSync(nested)) return nested;
    }
  } catch {
    // Ignore unreadable dirs
  }
  return null;
}

export function resolveVsCodeCli(options = {}) {
  const useCache = Object.keys(options).length === 0;
  if (useCache && cachedVsCodeCli) return cachedVsCodeCli;

  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const exists = options.existsSync ?? existsSync;
  const readdir = options.readdirSync ?? readdirSync;
  const execFile = options.execFileSync ?? execFileSync;
  const home = options.homeDir ?? homedir();

  let resolved;

  if (platform === "win32") {
    const roots = [];
    try {
      const found = execFile("where.exe", ["code"], { encoding: "utf8", windowsHide: true })
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      for (const candidate of found) {
        roots.push(dirname(dirname(candidate)));
      }
    } catch {
      // Fall back to default install paths
    }
    roots.push(
      join(env.LOCALAPPDATA || "", "Programs", "Microsoft VS Code"),
      join(env.ProgramFiles || "", "Microsoft VS Code"),
    );

    for (const rootDir of roots) {
      if (!rootDir) continue;
      const exe = join(rootDir, "Code.exe");
      const cliJs = findCliJsInRoot(rootDir, { existsSync: exists, readdirSync: readdir });
      if (exists(exe) && cliJs) {
        resolved = {
          command: exe,
          prefixArgs: [cliJs],
          env: { ...env, VSCODE_DEV: "", ELECTRON_RUN_AS_NODE: "1" },
          useShell: false,
        };
        break;
      }
    }

    if (!resolved) {
      resolved = { command: "code.cmd", prefixArgs: [], env, useShell: true };
    }
  } else if (platform === "darwin") {
    // On macOS the `code` shell command is often not installed in PATH
    const macCandidates = [
      "/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code",
      join(home, "Applications", "Visual Studio Code.app", "Contents", "Resources", "app", "bin", "code"),
      "/Applications/Visual Studio Code - Insiders.app/Contents/Resources/app/bin/code",
      join(home, "Applications", "Visual Studio Code - Insiders.app", "Contents", "Resources", "app", "bin", "code"),
    ];
    const command = macCandidates.find((p) => exists(p)) || "code";
    resolved = { command, prefixArgs: [], env, useShell: false };
  } else {
    resolved = { command: "code", prefixArgs: [], env, useShell: false };
  }

  if (useCache) cachedVsCodeCli = resolved;
  return resolved;
}

export function buildChatArgs({ mode = "agent", attachFile = "", repoRoot = REPO_ROOT, existsSyncFn = existsSync } = {}) {
  const normalizedMode = String(mode || "agent").trim() || "agent";
  // Omit the positional prompt so VS Code opens Copilot Chat with the requested
  // mode/agent selected and focuses the input box without auto-submitting; then
  // paste the exact prompt into the focused composer so the user can review/edit.
  const args = ["chat", "-r", "-m", normalizedMode];

  const trimmedAttach = attachFile ? String(attachFile).trim() : "";
  if (trimmedAttach) {
    const absRoot = resolve(repoRoot);
    const absAttach = resolve(absRoot, trimmedAttach);
    const insideRoot = absAttach === absRoot || absAttach.startsWith(absRoot + "/") || absAttach.startsWith(absRoot + "\\");
    if (insideRoot && existsSyncFn(absAttach)) {
      args.push("-a", absAttach);
    }
  }

  return args;
}

export function pasteIntoFocusedChat(prompt, options = {}) {
  if (!prompt) return Promise.resolve(false);

  const platform = options.platform ?? process.platform;
  const spawnFn = options.spawn ?? spawn;
  const timeoutMs = options.timeoutMs ?? 3500;
  const pasteDelayMs = options.pasteDelayMs ?? 450;

  if (platform === "win32") {
    const b64 = Buffer.from(prompt, "utf8").toString("base64");
    const psScript = [
      `$text = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${b64}'))`,
      `Set-Clipboard -Value $text`,
      `Start-Sleep -Milliseconds ${pasteDelayMs}`,
      `$wshell = New-Object -ComObject WScript.Shell`,
      `$wshell.SendKeys('^v')`,
    ].join("; ");

    return new Promise((resolvePaste) => {
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolvePaste(ok);
      };
      const child = spawnFn(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", psScript],
        { windowsHide: true, stdio: "ignore" },
      );
      const timer = setTimeout(() => {
        killProcessTree(child);
        done(false);
      }, timeoutMs);
      child.on("error", () => done(false));
      child.on("exit", (code) => done(code === 0));
    });
  }

  if (platform === "darwin") {
    return new Promise((resolvePaste) => {
      let settled = false;
      let osa = null;
      let delayTimer = null;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(overallTimer);
        if (delayTimer) clearTimeout(delayTimer);
        resolvePaste(ok);
      };

      const pb = spawnFn("pbcopy", [], { stdio: ["pipe", "ignore", "ignore"] });
      const overallTimer = setTimeout(() => {
        killProcessTree(pb);
        if (osa) killProcessTree(osa);
        done(false);
      }, timeoutMs);

      pb.on("error", () => done(false));
      if (pb.stdin) {
        pb.stdin.on("error", () => {});
        pb.stdin.end(prompt);
      }
      pb.on("exit", (pbCode) => {
        if (settled) return;
        if (pbCode !== 0) return done(false);
        delayTimer = setTimeout(() => {
          if (settled) return;
          osa = spawnFn("osascript", ["-e", 'tell application "System Events" to keystroke "v" using command down'], {
            stdio: "ignore",
          });
          osa.on("error", () => done(false));
          osa.on("exit", (code) => done(code === 0));
        }, pasteDelayMs);
      });
    });
  }

  return Promise.resolve(false);
}

async function handleChat(body, res, deps = {}) {
  const prompt = String(body.prompt || "").trim();
  const mode = String(body.mode || "agent").trim() || "agent";
  const attachFile = body.attachFile ? String(body.attachFile).trim() : "";

  const repoRoot = deps.repoRoot ?? REPO_ROOT;
  const resolveCli = deps.resolveVsCodeCli ?? resolveVsCodeCli;
  const spawnFn = deps.spawn ?? spawn;
  const pasteFn = deps.pasteIntoFocusedChat ?? pasteIntoFocusedChat;
  const cliTimeoutMs = deps.cliTimeoutMs ?? 10000;

  const args = buildChatArgs({ mode, attachFile, repoRoot });

  try {
    const cli = resolveCli();
    await new Promise((resolveCliRun, rejectCliRun) => {
      let settled = false;
      let stderrText = "";
      const finish = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (err) rejectCliRun(err);
        else resolveCliRun();
      };

      const child = spawnFn(cli.command, [...cli.prefixArgs, ...args], {
        cwd: repoRoot,
        env: cli.env,
        shell: cli.useShell,
        stdio: ["ignore", "ignore", "pipe"],
        windowsHide: true,
      });

      if (child.stderr) {
        child.stderr.on("data", (chunk) => {
          if (stderrText.length < 1000) stderrText += String(chunk);
        });
      }

      const timer = setTimeout(() => {
        killProcessTree(child);
        const timeoutErr = new Error(`VS Code CLI timed out after ${cliTimeoutMs}ms`);
        timeoutErr.statusCode = 504;
        finish(timeoutErr);
      }, cliTimeoutMs);

      child.on("error", (err) => finish(err));
      child.on("exit", (code) => {
        if (code === 0) finish(null);
        else {
          const detail = stderrText.trim();
          finish(new Error(detail ? `VS Code CLI exited with code ${code}: ${detail}` : `VS Code CLI exited with code ${code}`));
        }
      });
    });

    const pasted = await pasteFn(prompt);
    console.log(`[launcher] Opened VS Code Chat (mode="${mode}", prefilled=${pasted})`);
    return sendJson(res, 200, { ok: true, mode, prompt, prefilled: Boolean(pasted) });
  } catch (err) {
    const status = err && typeof err.statusCode === "number" ? err.statusCode : 500;
    return sendJson(res, status, { ok: false, error: err.message || String(err) });
  }
}

function serveStaticFile(filePath, res) {
  if (!existsSync(filePath)) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }
  const ext = extname(filePath).toLowerCase();
  res.writeHead(200, {
    "Content-Type": MIME[ext] || "application/octet-stream",
    "Cache-Control": "no-store",
  });
  res.end(readFileSync(filePath));
}

export function createLauncherServer(options = {}) {
  const host = options.host ?? HOST;
  const port = options.port ?? PORT;
  const repoRoot = options.repoRoot ?? REPO_ROOT;
  const chatDeps = {
    repoRoot,
    resolveVsCodeCli: options.resolveVsCodeCli,
    spawn: options.spawn,
    pasteIntoFocusedChat: options.pasteIntoFocusedChat,
    cliTimeoutMs: options.cliTimeoutMs,
  };

  return createServer(async (req, res) => {
    const url = new URL(req.url || "/", `http://${host}:${port}`);
    const pathname = decodeURIComponent(url.pathname);

    if (req.method === "OPTIONS") {
      res.writeHead(204, CORS_HEADERS);
      res.end();
      return;
    }

    try {
      if (req.method === "GET" && pathname === "/api/status") {
        return sendJson(res, 200, {
          ok: true,
          launcher: true,
          port,
          data: collectWelcomeData(repoRoot),
          running: serializeRunning(),
        });
      }

      if (req.method === "POST" && pathname === "/api/launch") {
        const body = await readBody(req);
        return await handleLaunch(body, res);
      }

      if (req.method === "POST" && pathname === "/api/stop") {
        const body = await readBody(req);
        return handleStop(body, res);
      }

      if (req.method === "POST" && pathname === "/api/fork") {
        const body = await readBody(req);
        return handleFork(body, res);
      }

      if (req.method === "POST" && pathname === "/api/unfork") {
        return handleUnfork(res, repoRoot);
      }

      if (req.method === "POST" && pathname === "/api/chat") {
        const body = await readBody(req);
        return await handleChat(body, res, chatDeps);
      }

      if (req.method === "GET" && (pathname === "/" || pathname === "/welcome.html")) {
        return serveStaticFile(join(repoRoot, "welcome.html"), res);
      }

      if (req.method === "GET" && pathname === "/welcome-data.js") {
        const data = collectWelcomeData(repoRoot);
        res.writeHead(200, {
          "Content-Type": "application/javascript; charset=utf-8",
          "Cache-Control": "no-store",
        });
        res.end(`window.__HACKATHON_DATA__ = ${JSON.stringify(data, null, 2)};\n`);
        return;
      }

      // Allow serving template screenshots/assets safely inside templates/
      if (req.method === "GET" && pathname.startsWith("/templates/")) {
        const rel = normalize(pathname.slice(1)).replace(/^(\.\.[/\\])+/, "");
        const full = resolve(repoRoot, rel);
        if (full.startsWith(join(repoRoot, "templates"))) {
          return serveStaticFile(full, res);
        }
      }

      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message || String(err) });
    }
  });
}

function cleanup() {
  for (const info of running.values()) {
    killProcessTree(info.child);
  }
  running.clear();
  process.exit(0);
}

const isMainModule =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isMainModule) {
  process.on("SIGINT", cleanup);
  process.on("SIGTERM", cleanup);

  const server = createLauncherServer();
  writeWelcomeDataFile(REPO_ROOT);
  console.log("[launcher] Starting Creative Futures Hackathon Welcome Hub...");

  server.on("error", async (err) => {
    if (err && err.code === "EADDRINUSE") {
      try {
        const res = await fetch(`http://${HOST}:${PORT}/api/status`);
        if (res.ok) {
          console.log(`[launcher] Creative Futures Hackathon Welcome ready at http://localhost:${PORT} (already running)`);
          process.exit(0);
        }
      } catch {
        // Fall through to report port conflict
      }
    }
    console.error(`[launcher] Failed to start on http://localhost:${PORT}: ${err.message || err}`);
    process.exit(1);
  });

  server.listen(PORT, HOST, () => {
    console.log(`[launcher] Creative Futures Hackathon Welcome ready at http://localhost:${PORT}`);
  });
}
