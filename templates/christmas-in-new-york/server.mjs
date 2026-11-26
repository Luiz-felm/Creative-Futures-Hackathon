import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 5184);
const PLAYBOOK = join("docs", "christmas-in-new-york-runbook.md");

// The playbook sits two levels up from templates/<id>/ and one level up from a fork in app/.
function findPlaybook() {
  for (const up of ["..", join("..", "..")]) {
    const candidate = join(dir, up, PLAYBOOK);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

// The prompts live only in the playbook: the first ```text block of each "### Step N:" section.
function readPrompts() {
  const file = findPlaybook();
  if (!file) return {};
  const parts = readFileSync(file, "utf8").split(/^### Step (\d+):/m);
  const prompts = {};
  for (let i = 1; i < parts.length; i += 2) {
    const section = parts[i + 1].split(/^#{2,3} /m)[0];
    const block = section.match(/```text\r?\n([\s\S]*?)\r?\n[ \t]*```/);
    if (block) prompts[parts[i]] = block[1].trim();
  }
  return prompts;
}

function send(res, status, type, body) {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(body);
}

createServer((req, res) => {
  const path = new URL(req.url || "/", `http://localhost:${port}`).pathname;
  if (req.method !== "GET") return send(res, 405, "text/plain; charset=utf-8", "Method not allowed");
  if (path === "/") return send(res, 200, "text/html; charset=utf-8", readFileSync(join(dir, "index.html")));
  if (path === "/cover.png") return send(res, 200, "image/png", readFileSync(join(dir, "cover.png")));
  if (path === "/prompts.json") return send(res, 200, "application/json; charset=utf-8", JSON.stringify(readPrompts()));
  if (path === "/playbook.md") {
    const file = findPlaybook();
    if (file) return send(res, 200, "text/plain; charset=utf-8", readFileSync(file));
  }
  send(res, 404, "text/plain; charset=utf-8", "Not found");
}).listen(port, "127.0.0.1", () => {
  console.log(`[christmas-in-new-york] Listening on http://localhost:${port}`);
});
