#!/usr/bin/env node
/**
 * Scans .github/agents/, .github/skills/, and templates/ to build the live
 * metadata consumed by welcome.html. Works both as an imported module (used
 * live by scripts/launcher.mjs) and as a standalone CLI that writes
 * welcome-data.js so welcome.html works offline over file:// too.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(__dirname, "..");

function parseFrontmatter(markdown) {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return {};
  const data = {};
  for (const line of match[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!kv) continue;
    let val = kv[2].trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    data[kv[1]] = val;
  }
  return data;
}

function classifySkill(skillName) {
  if (skillName.startsWith("speckit-")) return "Spec Kit";
  if (skillName.startsWith("itwin")) return "Bentley iTwin Platform";
  if (
    skillName.startsWith("cesium") ||
    skillName.startsWith("3d-tile") ||
    skillName.startsWith("deploy-spa") ||
    skillName.startsWith("xr-") ||
    skillName.startsWith("unreal-") ||
    skillName.startsWith("native-cesium")
  ) {
    return "CesiumJS, ion & XR";
  }
  return "StrataKit UI & MicroStation";
}

function readAgents(repoRoot) {
  const dir = join(repoRoot, ".github", "agents");
  if (!existsSync(dir)) return [];
  const order = [
    "hackathon-concierge.agent.md",
    "idea-discovery-coach.agent.md",
    "product-spec-coach.agent.md",
    "itwin-cesium-architect.agent.md",
    "stratakit-ui-coach.agent.md",
  ];
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".agent.md"))
    .sort((a, b) => {
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      if (ia !== -1 || ib !== -1) return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
      return a.localeCompare(b);
    });

  return files.map((file) => {
    const raw = readFileSync(join(dir, file), "utf8");
    const fm = parseFrontmatter(raw);
    return {
      id: file.replace(/\.agent\.md$/, ""),
      file: `.github/agents/${file}`,
      name: fm.name || file.replace(/\.agent\.md$/, ""),
      description: fm.description || "",
      samplePrompt: fm.samplePrompt || "",
    };
  });
}

function shortSummary(text, maxLen = 170) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const firstSentence = clean.match(/^.*?[.!?](?:\s|$)/);
  const candidate = firstSentence ? firstSentence[0].trim() : clean;
  if (candidate.length <= maxLen) return candidate;
  return candidate.slice(0, maxLen - 1).trimEnd() + "…";
}

function readSkills(repoRoot) {
  const dir = join(repoRoot, ".github", "skills");
  if (!existsSync(dir)) return [];
  const entries = readdirSync(dir).sort((a, b) => a.localeCompare(b));
  const skills = [];
  for (const entry of entries) {
    const skillPath = join(dir, entry, "SKILL.md");
    if (!existsSync(skillPath)) continue;
    const raw = readFileSync(skillPath, "utf8");
    if (!raw.trim()) continue;
    const fm = parseFrontmatter(raw);
    const name = fm.name || entry;
    const description = fm.description || "";
    skills.push({
      id: entry,
      name,
      category: classifySkill(entry),
      description,
      shortDescription: shortSummary(description),
      file: `.github/skills/${entry}/SKILL.md`,
    });
  }
  return skills;
}

function readTemplates(repoRoot) {
  const dir = join(repoRoot, "templates");
  if (!existsSync(dir)) return [];
  const entries = readdirSync(dir).filter((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() && existsSync(join(full, "template.json"));
  });

  const templates = entries.map((folder) => {
    const manifestPath = join(dir, folder, "template.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    return {
      id: manifest.id || folder,
      folder,
      name: manifest.name || folder,
      order: typeof manifest.order === "number" ? manifest.order : 999,
      bestFor: manifest.bestFor || "",
      stack: Array.isArray(manifest.stack) ? manifest.stack : [],
      description: manifest.description || "",
      status: manifest.status || "ready",
      forkable: manifest.forkable !== false,
      screenshot: manifest.screenshot || null,
      installCmd: manifest.installCmd || null,
      launchCmd: manifest.launchCmd || null,
      port: manifest.port || null,
      readyUrl: manifest.readyUrl || (manifest.port ? `http://localhost:${manifest.port}` : null),
    };
  });

  templates.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  return templates;
}

function readForkedApp(repoRoot) {
  const appDir = join(repoRoot, "app");
  if (!existsSync(appDir)) {
    return { exists: false, origin: null, readyUrl: null, launchCmd: null };
  }
  let origin = null;
  const originFile = join(appDir, ".fork-origin.json");
  if (existsSync(originFile)) {
    try {
      origin = JSON.parse(readFileSync(originFile, "utf8"));
    } catch {
      origin = null;
    }
  }
  let manifest = null;
  const manifestFile = join(appDir, "template.json");
  if (existsSync(manifestFile)) {
    try {
      manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
    } catch {
      manifest = null;
    }
  }
  return {
    exists: true,
    origin,
    readyUrl: manifest?.readyUrl || (manifest?.port ? `http://localhost:${manifest.port}` : null),
    launchCmd: manifest?.launchCmd || null,
    installCmd: manifest?.installCmd || null,
  };
}

function readMcpServers(repoRoot) {
  const candidates = [".mcp.json", join(".github", "mcp.json")];
  for (const rel of candidates) {
    const filePath = join(repoRoot, rel);
    if (!existsSync(filePath)) continue;
    try {
      const parsed = JSON.parse(readFileSync(filePath, "utf8"));
      const entries = parsed?.mcpServers && typeof parsed.mcpServers === "object" ? parsed.mcpServers : {};
      return Object.entries(entries).map(([id, cfg]) => ({
        id,
        type: cfg?.type || (cfg?.url ? "http" : "stdio"),
        url: cfg?.url || null,
        command: cfg?.command || null,
        source: rel.replace(/\\/g, "/"),
      }));
    } catch {
      return [];
    }
  }
  return [];
}

export function collectWelcomeData(repoRoot = REPO_ROOT) {
  const agents = readAgents(repoRoot);
  const skills = readSkills(repoRoot);
  const templates = readTemplates(repoRoot);
  const mcpServers = readMcpServers(repoRoot);
  const forkedApp = readForkedApp(repoRoot);
  const hasPrd = existsSync(join(repoRoot, "PRD.md"));

  return {
    generatedAt: new Date().toISOString(),
    hasPrd,
    forkedApp,
    agents,
    skills,
    templates,
    mcpServers,
  };
}

export function writeWelcomeDataFile(repoRoot = REPO_ROOT) {
  const data = collectWelcomeData(repoRoot);
  const target = join(repoRoot, "welcome-data.js");
  const content = `// Auto-generated by scripts/build-welcome-data.mjs — do not edit by hand.\nwindow.__HACKATHON_DATA__ = ${JSON.stringify(data, null, 2)};\n`;
  writeFileSync(target, content, "utf8");
  return data;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const data = writeWelcomeDataFile(REPO_ROOT);
  console.log(
    `[welcome-data] Generated welcome-data.js (${data.agents.length} agents, ${data.skills.length} skills, ${data.templates.length} templates, ${data.mcpServers.length} MCP servers)`,
  );
}
