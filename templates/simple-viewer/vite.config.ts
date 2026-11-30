import { viteStaticCopy } from "vite-plugin-static-copy";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const require = createRequire(import.meta.url);
const cesiumSource = path.dirname(require.resolve("cesium/package.json"));
const cesiumBuild = path.join(cesiumSource, "Build", "Cesium");
const cesiumGlob = cesiumBuild.replace(/\\/g, "/");
const basePath = (process.env.BASE_URL ?? "/").replace(/\/?$/, "/");

function launchEditorForFile(filePath: string): Promise<string> {
  const trySpawn = (cmd: string, args: string[], shell = false): Promise<boolean> =>
    new Promise((resolve) => {
      try {
        const child = spawn(cmd, args, { stdio: "ignore", detached: true, shell });
        child.once("error", () => resolve(false));
        child.once("spawn", () => {
          child.unref();
          resolve(true);
        });
      } catch {
        resolve(false);
      }
    });

  return (async () => {
    const codeCmd = process.platform === "win32" ? "code.cmd" : "code";
    if (await trySpawn(codeCmd, ["-r", filePath], process.platform === "win32")) {
      return "vscode";
    }
    if (process.platform === "win32") {
      if (await trySpawn("cmd", ["/c", "start", "", filePath])) return "system";
    } else if (process.platform === "darwin") {
      if (await trySpawn("open", [filePath])) return "system";
    } else if (await trySpawn("xdg-open", [filePath])) {
      return "system";
    }
    throw new Error(`Could not open ${filePath} automatically.`);
  })();
}

function openEnvFilePlugin(): Plugin {
  return {
    name: "open-env-file",
    configureServer(server) {
      server.middlewares.use("/__open-env", (req, res) => {
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ ok: false, error: "Method not allowed" }));
          return;
        }
        const rootDir = server.config.root;
        const envPath = path.join(rootDir, ".env");
        const examplePath = path.join(rootDir, ".env.example");
        let created = false;
        try {
          if (!fs.existsSync(envPath)) {
            if (fs.existsSync(examplePath)) {
              fs.copyFileSync(examplePath, envPath);
            } else {
              fs.writeFileSync(
                envPath,
                "VITE_BENTLEY_CLIENT_ID=\nVITE_BENTLEY_AUTHORITY=https://ims.bentley.com\nVITE_BENTLEY_REDIRECT_URI=http://127.0.0.1:5173/auth-callback.html\nVITE_BENTLEY_SILENT_REDIRECT_URI=http://127.0.0.1:5173/silent-callback.html\n",
                "utf8",
              );
            }
            created = true;
          }
          void launchEditorForFile(envPath)
            .then((opener) => {
              res.statusCode = 200;
              res.setHeader("Content-Type", "application/json");
              res.end(JSON.stringify({ ok: true, created, path: envPath, opener }));
            })
            .catch((err: unknown) => {
              res.statusCode = 500;
              res.setHeader("Content-Type", "application/json");
              res.end(JSON.stringify({ ok: false, created, path: envPath, error: err instanceof Error ? err.message : String(err) }));
            });
        } catch (err: unknown) {
          res.statusCode = 500;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }));
        }
      });
    },
  };
}

export default defineConfig({
  base: process.env.BASE_URL ?? "/",
  plugins: [
    react(),
    openEnvFilePlugin(),
    viteStaticCopy({
      targets: [
        { src: `${cesiumGlob}/Workers/**/*`, dest: "cesium/Workers" },
        { src: `${cesiumGlob}/Assets/**/*`, dest: "cesium/Assets" },
        { src: `${cesiumGlob}/ThirdParty/**/*`, dest: "cesium/ThirdParty" },
        { src: `${cesiumGlob}/Widgets/**/*`, dest: "cesium/Widgets" },
      ],
    }),
  ],
  define: {
    CESIUM_BASE_URL: JSON.stringify(`${basePath}cesium/`),
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  build: {
    assetsInlineLimit: 0,
    rollupOptions: {
      input: {
        app: path.resolve("index.html"),
        bentleyAuth: path.resolve("auth-callback.html"),
        bentleySilentAuth: path.resolve("silent-callback.html"),
      },
    },
  },
});
