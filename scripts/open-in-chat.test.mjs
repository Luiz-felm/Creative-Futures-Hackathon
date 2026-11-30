import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  buildChatArgs,
  createLauncherServer,
  pasteIntoFocusedChat,
  resolveVsCodeCli,
} from "./launcher.mjs";
import { REPO_ROOT } from "./build-welcome-data.mjs";

function makeFakeChild({ exitCode = 0, stderr = "", emitError = null, delayMs = 5, hang = false } = {}) {
  const child = new EventEmitter();
  child.pid = 0; // avoid taskkill on synthetic processes
  child.killed = false;
  child.stdin = new PassThrough();
  child.stderr = new PassThrough();
  child.kill = () => {
    child.killed = true;
  };

  if (!hang) {
    setTimeout(() => {
      if (emitError) {
        child.emit("error", emitError);
        return;
      }
      if (stderr) {
        child.stderr.end(stderr);
      } else {
        child.stderr.end();
      }
      child.emit("exit", exitCode);
    }, delayMs);
  }
  return child;
}

async function startTestServer(options = {}) {
  const server = createLauncherServer({ host: "127.0.0.1", port: 0, ...options });
  await new Promise((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(0, "127.0.0.1", resolveListen);
  });
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return {
    baseUrl,
    close: () => new Promise((r) => server.close(r)),
  };
}

test("buildChatArgs builds non-submitting chat args and validates attachFile inside repo", () => {
  assert.deepEqual(buildChatArgs({ mode: "Product & Spec Coach" }), [
    "chat",
    "-r",
    "-m",
    "Product & Spec Coach",
  ]);

  assert.deepEqual(buildChatArgs({ mode: "" }), ["chat", "-r", "-m", "agent"]);

  const withValidFile = buildChatArgs({
    mode: "agent",
    attachFile: "README.md",
    repoRoot: REPO_ROOT,
  });
  assert.deepEqual(withValidFile, ["chat", "-r", "-m", "agent", "-a", resolve(REPO_ROOT, "README.md")]);

  const withTraversal = buildChatArgs({
    mode: "agent",
    attachFile: "../../etc/passwd",
    repoRoot: REPO_ROOT,
    existsSyncFn: () => true,
  });
  assert.deepEqual(withTraversal, ["chat", "-r", "-m", "agent"]);
});

test("resolveVsCodeCli discovers VS Code across macOS, Windows, and Linux", () => {
  // macOS: standard /Applications bundle
  const macStd = resolveVsCodeCli({
    platform: "darwin",
    homeDir: "/Users/tester",
    existsSync: (p) => p === "/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code",
  });
  assert.equal(macStd.command, "/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code");
  assert.equal(macStd.useShell, false);

  // macOS: ~/Applications fallback
  const userAppPath = join(
    "/Users/tester",
    "Applications",
    "Visual Studio Code.app",
    "Contents",
    "Resources",
    "app",
    "bin",
    "code",
  );
  const macUser = resolveVsCodeCli({
    platform: "darwin",
    homeDir: "/Users/tester",
    existsSync: (p) => p === userAppPath,
  });
  assert.equal(macUser.command, userAppPath);

  // macOS: fallback to PATH "code"
  const macFallback = resolveVsCodeCli({
    platform: "darwin",
    homeDir: "/Users/tester",
    existsSync: () => false,
  });
  assert.equal(macFallback.command, "code");

  // Windows: resolves Code.exe + nested commit-hash cli.js
  const winRoot = "C:\\VSCode";
  const winExe = join(winRoot, "Code.exe");
  const winCliJs = join(winRoot, "abc123", "resources", "app", "out", "cli.js");
  const winResolved = resolveVsCodeCli({
    platform: "win32",
    env: { LOCALAPPDATA: "", ProgramFiles: "" },
    execFileSync: () => join(winRoot, "bin", "code.cmd") + "\r\n",
    existsSync: (p) => p === winExe || p === winCliJs,
    readdirSync: () => [{ name: "abc123", isDirectory: () => true }],
  });
  assert.equal(winResolved.command, winExe);
  assert.deepEqual(winResolved.prefixArgs, [winCliJs]);
  assert.equal(winResolved.env.ELECTRON_RUN_AS_NODE, "1");
  assert.equal(winResolved.useShell, false);

  // Windows: fallback to code.cmd when install not found
  const winFallback = resolveVsCodeCli({
    platform: "win32",
    env: { LOCALAPPDATA: "", ProgramFiles: "" },
    execFileSync: () => {
      throw new Error("not found");
    },
    existsSync: () => false,
  });
  assert.equal(winFallback.command, "code.cmd");
  assert.equal(winFallback.useShell, true);

  // Linux
  const linuxResolved = resolveVsCodeCli({ platform: "linux" });
  assert.equal(linuxResolved.command, "code");
  assert.equal(linuxResolved.useShell, false);
});

test("pasteIntoFocusedChat handles macOS pbcopy errors and osascript timeouts without crashing", async () => {
  // Empty prompt short-circuits
  assert.equal(await pasteIntoFocusedChat(""), false);

  // macOS pbcopy ENOENT must resolve false (never throw uncaught error)
  const missingPbcopy = await pasteIntoFocusedChat("hello", {
    platform: "darwin",
    spawn: () => makeFakeChild({ emitError: Object.assign(new Error("spawn pbcopy ENOENT"), { code: "ENOENT" }) }),
    pasteDelayMs: 5,
    timeoutMs: 200,
  });
  assert.equal(missingPbcopy, false);

  // macOS osascript hang (e.g. Accessibility prompt) must time out cleanly to false
  const hangingOsascript = await pasteIntoFocusedChat("hello", {
    platform: "darwin",
    spawn: (cmd) => (cmd === "pbcopy" ? makeFakeChild({ exitCode: 0 }) : makeFakeChild({ hang: true })),
    pasteDelayMs: 5,
    timeoutMs: 80,
  });
  assert.equal(hangingOsascript, false);

  // macOS happy path
  const macOk = await pasteIntoFocusedChat("hello", {
    platform: "darwin",
    spawn: () => makeFakeChild({ exitCode: 0 }),
    pasteDelayMs: 5,
    timeoutMs: 300,
  });
  assert.equal(macOk, true);

  // Windows happy path & error path
  const winOk = await pasteIntoFocusedChat("hello", {
    platform: "win32",
    spawn: () => makeFakeChild({ exitCode: 0 }),
    pasteDelayMs: 5,
    timeoutMs: 300,
  });
  assert.equal(winOk, true);

  const winErr = await pasteIntoFocusedChat("hello", {
    platform: "win32",
    spawn: () => makeFakeChild({ emitError: new Error("powershell missing") }),
    pasteDelayMs: 5,
    timeoutMs: 300,
  });
  assert.equal(winErr, false);

  // Linux returns false
  assert.equal(await pasteIntoFocusedChat("hello", { platform: "linux" }), false);
});

test("OPTIONS /api/chat returns CORS and Private Network Access headers", async () => {
  const srv = await startTestServer();
  try {
    const res = await fetch(`${srv.baseUrl}/api/chat`, {
      method: "OPTIONS",
      headers: {
        Origin: "null",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "Content-Type",
      },
    });
    assert.equal(res.status, 204);
    assert.equal(res.headers.get("access-control-allow-origin"), "*");
    assert.match(res.headers.get("access-control-allow-methods") || "", /POST/);
    assert.match(res.headers.get("access-control-allow-headers") || "", /Content-Type/i);
    assert.equal(res.headers.get("access-control-allow-private-network"), "true");
  } finally {
    await srv.close();
  }
});

test("POST /api/chat invokes VS Code CLI and returns structured JSON on success", async () => {
  const spawned = [];
  const pastedPrompts = [];
  const srv = await startTestServer({
    resolveVsCodeCli: () => ({ command: "/mock/code", prefixArgs: ["--mock"], env: {}, useShell: false }),
    spawn: (cmd, args) => {
      spawned.push({ cmd, args });
      return makeFakeChild({ exitCode: 0 });
    },
    pasteIntoFocusedChat: async (prompt) => {
      pastedPrompts.push(prompt);
      return true;
    },
  });

  try {
    const res = await fetch(`${srv.baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "Product & Spec Coach",
        prompt: "Help me turn my hackathon idea into a confirmed PRD.md",
      }),
    });
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.deepEqual(json, {
      ok: true,
      mode: "Product & Spec Coach",
      prompt: "Help me turn my hackathon idea into a confirmed PRD.md",
      prefilled: true,
    });
    assert.equal(spawned.length, 1);
    assert.equal(spawned[0].cmd, "/mock/code");
    assert.deepEqual(spawned[0].args, ["--mock", "chat", "-r", "-m", "Product & Spec Coach"]);
    assert.deepEqual(pastedPrompts, ["Help me turn my hackathon idea into a confirmed PRD.md"]);
  } finally {
    await srv.close();
  }
});

test("POST /api/chat returns 200 with prefilled=false when paste fails", async () => {
  const srv = await startTestServer({
    resolveVsCodeCli: () => ({ command: "/mock/code", prefixArgs: [], env: {}, useShell: false }),
    spawn: () => makeFakeChild({ exitCode: 0 }),
    pasteIntoFocusedChat: async () => false,
  });

  try {
    const res = await fetch(`${srv.baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "agent", prompt: "Test prompt" }),
    });
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.ok, true);
    assert.equal(json.prefilled, false);
  } finally {
    await srv.close();
  }
});

test("POST /api/chat surfaces CLI stderr, ENOENT, timeout, and bad JSON without crashing server", async () => {
  let behavior = "exit-error";
  const srv = await startTestServer({
    cliTimeoutMs: 60,
    resolveVsCodeCli: () => ({ command: "/mock/code", prefixArgs: [], env: {}, useShell: false }),
    spawn: () => {
      if (behavior === "exit-error") {
        return makeFakeChild({ exitCode: 1, stderr: "Unknown option -m" });
      }
      if (behavior === "enoent") {
        return makeFakeChild({ emitError: Object.assign(new Error("spawn code ENOENT"), { code: "ENOENT" }) });
      }
      if (behavior === "hang") {
        return makeFakeChild({ hang: true });
      }
      return makeFakeChild({ exitCode: 0 });
    },
    pasteIntoFocusedChat: async () => true,
  });

  try {
    // 1. Non-zero exit with stderr
    let res = await fetch(`${srv.baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "agent", prompt: "hi" }),
    });
    assert.equal(res.status, 500);
    let json = await res.json();
    assert.equal(json.ok, false);
    assert.match(json.error, /exited with code 1.*Unknown option -m/);

    // 2. ENOENT spawn failure
    behavior = "enoent";
    res = await fetch(`${srv.baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "agent", prompt: "hi" }),
    });
    assert.equal(res.status, 500);
    json = await res.json();
    assert.equal(json.ok, false);
    assert.match(json.error, /ENOENT/);

    // 3. CLI hang returns 504 instead of dropping connection
    behavior = "hang";
    res = await fetch(`${srv.baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "agent", prompt: "hi" }),
    });
    assert.equal(res.status, 504);
    json = await res.json();
    assert.equal(json.ok, false);
    assert.match(json.error, /timed out/i);

    // 4. Malformed JSON body
    res = await fetch(`${srv.baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{not-json",
    });
    assert.equal(res.status, 500);
    json = await res.json();
    assert.equal(json.ok, false);

    // 5. Server is still alive and healthy after all error cases
    behavior = "ok";
    res = await fetch(`${srv.baseUrl}/api/status`);
    assert.equal(res.status, 200);
    json = await res.json();
    assert.equal(json.launcher, true);
  } finally {
    await srv.close();
  }
});

test("welcome.html wires Open in Chat buttons, loopback fallback, and prefilled=false clipboard copy", () => {
  const html = readFileSync(join(REPO_ROOT, "welcome.html"), "utf8");
  assert.match(html, /async function openInChat\(/);
  assert.match(html, /\/api\/chat/);
  assert.match(html, /postChatRequest\(DEFAULT_LAUNCHER_ORIGIN/);
  assert.match(html, /json\.prefilled === false/);
  assert.match(html, /err instanceof TypeError/);
  assert.match(html, /js-chat-agent/);
  assert.match(html, /js-chat-mcp/);
  assert.match(html, /idea-chat-btn/);
  assert.match(html, /id="unfork-btn"/);
  assert.match(html, /\/api\/unfork/);
});

test("POST /api/unfork removes forked app/ folder and refreshes welcome-data.js", async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "cfh-unfork-"));
  const appDir = join(tempRoot, "app");
  mkdirSync(appDir, { recursive: true });
  writeFileSync(join(appDir, ".fork-origin.json"), JSON.stringify({ templateId: "simple-viewer" }), "utf8");

  const srv = await startTestServer({ repoRoot: tempRoot });
  try {
    let res = await fetch(`${srv.baseUrl}/api/unfork`, { method: "POST" });
    assert.equal(res.status, 200);
    let json = await res.json();
    assert.deepEqual(json, { ok: true, removed: true });
    assert.equal(existsSync(appDir), false);

    const statusRes = await fetch(`${srv.baseUrl}/api/status`);
    const statusJson = await statusRes.json();
    assert.equal(statusJson.data.forkedApp.exists, false);

    // Calling unfork again when app/ is already absent succeeds cleanly
    res = await fetch(`${srv.baseUrl}/api/unfork`, { method: "POST" });
    assert.equal(res.status, 200);
    json = await res.json();
    assert.deepEqual(json, { ok: true, removed: false });
  } finally {
    await srv.close();
    rmSync(tempRoot, { recursive: true, force: true });
  }
});
