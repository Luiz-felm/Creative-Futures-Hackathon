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
import { dirname, extname, join, normalize, resolve } from "node:path";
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

let cachedVsCodeCli = null;

function findCliJsInRoot(rootDir) {
  const direct = join(rootDir, "resources", "app", "out", "cli.js");
  if (existsSync(direct)) return direct;
  // Modern VS Code installs place versioned resources inside a commit-hash subfolder
  try {
    const entries = readdirSync(rootDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const nested = join(rootDir, entry.name, "resources", "app", "out", "cli.js");
      if (existsSync(nested)) return nested;
    }
  } catch {
    // Ignore unreadable dirs
  }
  return null;
}

function resolveVsCodeCli() {
  if (cachedVsCodeCli) return cachedVsCodeCli;

  if (process.platform === "win32") {
    const roots = [];
    try {
      const found = execFileSync("where.exe", ["code"], { encoding: "utf8", windowsHide: true })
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
      join(process.env.LOCALAPPDATA || "", "Programs", "Microsoft VS Code"),
      join(process.env.ProgramFiles || "", "Microsoft VS Code"),
    );

    for (const rootDir of roots) {
      const exe = join(rootDir, "Code.exe");
      const cliJs = findCliJsInRoot(rootDir);
      if (existsSync(exe) && cliJs) {
        cachedVsCodeCli = {
          command: exe,
          prefixArgs: [cliJs],
          env: { ...process.env, VSCODE_DEV: "", ELECTRON_RUN_AS_NODE: "1" },
          useShell: false,
        };
        return cachedVsCodeCli;
      }
    }

    cachedVsCodeCli = { command: "code.cmd", prefixArgs: [], env: process.env, useShell: true };
    return cachedVsCodeCli;
  }

  // On macOS the `code` shell command is often not installed in PATH
  const macCli = "/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code";
  const command = process.platform === "darwin" && existsSync(macCli) ? macCli : "code";
  cachedVsCodeCli = { command, prefixArgs: [], env: process.env, useShell: false };
  return cachedVsCodeCli;
}

function pasteIntoFocusedChat(prompt) {
  if (!prompt) return Promise.resolve(false);

  if (process.platform === "win32") {
    const b64 = Buffer.from(prompt, "utf8").toString("base64");
    const psScript = [
      `$text = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${b64}'))`,
      `Set-Clipboard -Value $text`,
      `Start-Sleep -Milliseconds 450`,
      `$wshell = New-Object -ComObject WScript.Shell`,
      `$wshell.SendKeys('^v')`,
    ].join("; ");

    return new Promise((resolvePaste) => {
      const child = spawn(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", psScript],
        { windowsHide: true, stdio: "ignore" },
      );
      child.on("error", () => resolvePaste(false));
      child.on("exit", (code) => resolvePaste(code === 0));
    });
  }

  if (process.platform === "darwin") {
    return new Promise((resolvePaste) => {
      const pb = spawn("pbcopy", [], { stdio: ["pipe", "ignore", "ignore"] });
      pb.stdin.end(prompt);
      pb.on("exit", () => {
        setTimeout(() => {
          const osa = spawn("osascript", ["-e", 'tell application "System Events" to keystroke "v" using command down'], {
            stdio: "ignore",
          });
          osa.on("error", () => resolvePaste(false));
          osa.on("exit", (code) => resolvePaste(code === 0));
        }, 450);
      });
    });
  }

  return Promise.resolve(false);
}

async function handleChat(body, res) {
  const prompt = String(body.prompt || "").trim();
  const mode = String(body.mode || "agent").trim() || "agent";
  const attachFile = body.attachFile ? String(body.attachFile).trim() : "";

  // Omit the positional prompt so VS Code opens Copilot Chat with the requested
  // mode/agent selected and focuses the input box without auto-submitting; then
  // paste the exact prompt into the focused composer so the user can review/edit.
  const args = ["chat", "-r", "-m", mode];

  if (attachFile) {
    const absAttach = resolve(REPO_ROOT, attachFile);
    if (absAttach.startsWith(REPO_ROOT) && existsSync(absAttach)) {
      args.push("-a", absAttach);
    }
  }

  try {
    const cli = resolveVsCodeCli();
    await new Promise((resolveCli, rejectCli) => {
      const child = spawn(cli.command, [...cli.prefixArgs, ...args], {
        cwd: REPO_ROOT,
        env: cli.env,
        shell: cli.useShell,
        stdio: "ignore",
        windowsHide: true,
      });
      child.on("error", rejectCli);
      child.on("exit", (code) => {
        if (code === 0) resolveCli();
        else rejectCli(new Error(`VS Code CLI exited with code ${code}`));
      });
    });

    const pasted = await pasteIntoFocusedChat(prompt);
    console.log(`[launcher] Opened VS Code Chat (mode="${mode}", prefilled=${pasted})`);
    return sendJson(res, 200, { ok: true, mode, prompt, prefilled: pasted });
  } catch (err) {
    return sendJson(res, 500, { ok: false, error: err.message || String(err) });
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

const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);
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
        port: PORT,
        data: collectWelcomeData(REPO_ROOT),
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

    if (req.method === "POST" && pathname === "/api/chat") {
      const body = await readBody(req);
      return await handleChat(body, res);
    }

    if (req.method === "GET" && (pathname === "/" || pathname === "/welcome.html")) {
      return serveStaticFile(join(REPO_ROOT, "welcome.html"), res);
    }

    if (req.method === "GET" && pathname === "/welcome-data.js") {
      const data = collectWelcomeData(REPO_ROOT);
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
      const full = resolve(REPO_ROOT, rel);
      if (full.startsWith(join(REPO_ROOT, "templates"))) {
        return serveStaticFile(full, res);
      }
    }

    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err.message || String(err) });
  }
});

function cleanup() {
  for (const info of running.values()) {
    killProcessTree(info.child);
  }
  running.clear();
  process.exit(0);
}

process.on("SIGINT", cleanup);
process.on("SIGTERM", cleanup);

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
