import { defineConfig, type Plugin } from "vite";
import { viteStaticCopy } from "vite-plugin-static-copy";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const cesiumSource = "node_modules/cesium/Build/Cesium";
const cesiumBaseUrl = "cesiumStatic";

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
                "VITE_ION_TOKEN=\nVITE_CLIENT_ID=\nVITE_IMODEL_ID=\nVITE_ITWIN_ID=\n",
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
  // Keep SVGs as URL assets so Stratakit Icon can consume href imports.
  assetsInclude: ["**/*.svg"],
  optimizeDeps: {
    include: [
      "react",
      "react-dom",
      "@stratakit/mui",
      "@mui/material",
      "@emotion/react",
      "@emotion/styled",
    ],
  },
  build: {
    // Prevent SVG assets from @stratakit/icons being inlined as base64
    assetsInlineLimit: 0,
  },
  server: {
    host: "localhost",
    port: 5173,
    strictPort: true,
  },
  define: {
    CESIUM_BASE_URL: JSON.stringify(`/${cesiumBaseUrl}`),
  },
  plugins: [
    openEnvFilePlugin(),
    viteStaticCopy({
      targets: [
        { src: `${cesiumSource}/ThirdParty`, dest: cesiumBaseUrl },
        { src: `${cesiumSource}/Workers`, dest: cesiumBaseUrl },
        { src: `${cesiumSource}/Assets`, dest: cesiumBaseUrl },
        { src: `${cesiumSource}/Widgets`, dest: cesiumBaseUrl },
      ],
    }),
  ],
});
