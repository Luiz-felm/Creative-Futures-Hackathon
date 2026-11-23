---
name: cesium-asset-pipeline-vite
description: Configure how CesiumJS runtime files (Workers, ThirdParty, Assets, Widgets) are copied, served and located in a Vite or webpack app, by setting CESIUM_BASE_URL and checking the deployed base path. Use when a Cesium app bundles with Vite or webpack and workers or assets return 404, CESIUM_BASE_URL is unset or wrong, the app is deployed under a sub-path, or the Cesium package version and copied runtime files may disagree. Not for viewer setup, CSP, or ion API work.
---

# CesiumJS Asset Pipeline for Vite and webpack

CesiumJS loads web workers, SVG icons, and other static files at runtime from a base URL, not from the JavaScript bundle. A bundler must copy four Cesium directories to that URL, and `CESIUM_BASE_URL` must point at the same place. This skill covers that pipeline only. Viewer bootstrap and widgets CSS belong to `cesiumjs-viewer-setup`; CSP belongs to a separate security skill.

## When to use
- Vite or webpack app that uses CesiumJS and shows 404s for workers, icons, or `Assets/` files.
- Console error about `CESIUM_BASE_URL` (Cesium throws "Unable to determine Cesium base URL automatically" when it is not defined).
- App deployed under a sub-path (for example `/maps/`) or behind a reverse proxy.
- Upgrading or changing the Cesium package version.

## When not to use
- Building the viewer itself, picking, or camera work (use the Cesium viewer and interaction skills).
- CSP errors such as `unsafe-eval` or `worker-src` (security scope).
- Cesium ion asset upload or REST calls.
- Apps that only load Cesium from a CDN script tag (no bundler copy needed; set `CESIUM_BASE_URL` to the CDN path if needed).

## Workflow
1. **Pin the version.** Install `cesium` and record its exact version. Copy runtime files from that same installed package so workers match the library. Never copy from a different Cesium version or a hand-downloaded build.
2. **Choose the copy source.** Use `node_modules/cesium/Build/Cesium/` (full package). Copy these four directories, keeping their names and relative paths: `Workers`, `ThirdParty`, `Assets`, `Widgets`. Copying all of `Build/Cesium/*` also works but ships the full bundle and is heavier.
3. **Copy with a bundler plugin, not into the repo.** For Vite, use `vite-plugin-static-copy`. It serves files directly in dev and copies them to `outDir` at build. For webpack, use `CopyWebpackPlugin` with the same four patterns. Do not commit Cesium files into `public/` or `src/`.
4. **Choose one destination prefix**, for example `cesium/`, and use it for both the copy `dest` and the URL. Destinations in `vite-plugin-static-copy` are relative to `build.outDir`.
5. **Derive `CESIUM_BASE_URL` from the same base as the app.** For Vite:
   - Read the deployment base once (for example `BASE_URL`), normalize it to one trailing slash, and append the prefix from step 4.
   - Expose it with `define`: `CESIUM_BASE_URL: JSON.stringify(<normalized base> + "cesium/")`. Vite statically replaces it in build and defines it as a global in dev.
   - Prefer an absolute base such as `/maps/`. A relative base (`./`) resolves differently for nested routes.
   - Do not hard-code `/cesium/` if the app can be served under a sub-path.
6. **Set the global before Cesium loads.** `window.CESIUM_BASE_URL` (or the `define` above) must exist before the Cesium import is evaluated. Official docs say to set it before importing. An ES `import` is hoisted, so a `window.CESIUM_BASE_URL = ...` statement in the entry module after its imports is too late; put it in the HTML before the module script, or in a module that is imported first.
7. **Import the widgets stylesheet** from the installed package (`cesium/Build/Cesium/Widgets/widgets.css`). This is covered by the viewer skill; do not duplicate it here.
8. **Check the deployed base path.** Build, then serve the output under the real base (for example `vite preview --base /maps/` or the production static host) and request the runtime files through the same prefix.
9. **Verify** using the checklist below.

## Pitfalls
- **Hard-coded root path.** `window.CESIUM_BASE_URL = "/cesium/"` in `index.html` works only when the app is served at the root. Under a base like `/maps/` it returns 404.
- **Missing or mismatched prefix.** The `dest` in the copy step and the path in `CESIUM_BASE_URL` must match exactly, including the trailing slash. A mismatch causes silent worker 404s.
- **Version drift.** Workers and the library must be the same Cesium version. Re-copy after every Cesium upgrade; stale `dist/` output can keep old files.
- **Windows globs.** `vite-plugin-static-copy` globs need forward slashes. Convert `path.join`/`path.resolve` results with `replace(/\\/g, "/")` or Vite's `normalizePath` before using them as `src`.
- **Import order.** Setting the base URL after Cesium is imported is ignored for the first module-level lookup.
- **Large bundle copies.** Copying the whole `Build/Cesium/*` folder adds the full bundle to output. Copy only the four runtime folders unless you need more.
- **Partial copies.** Copying `Workers` but not `Assets`/`Widgets` produces missing icons and credit images at runtime, which may look like a rendering bug rather than a 404.
- **Relative base for SPAs.** `base: "./"` relies on each page's URL depth and breaks for nested routes.
- **Dev vs build.** Dev serves copied files from the plugin; a build without the copy step can pass `vite dev` and fail after deployment. Always check the built output.
- **Cesium ships ESM with `eval`-based dependencies in some builds.** Treat that as a CSP issue (out of scope) rather than an asset-path issue.

## Verification
1. `npm run build` completes, and `dist/` (or your `outDir`) contains `<prefix>/Workers/`, `<prefix>/ThirdParty/`, `<prefix>/Assets/`, and `<prefix>/Widgets/`.
2. Search the built JS for the resolved base string: it must equal your deployed base plus the prefix (for example `/maps/cesium/`), and must not contain a bare `/cesium/` if you use a sub-path.
3. Serve the build under the real base (`vite preview --base <BASE_URL>`). Request one file from each folder through that prefix (for example `curl -I <origin><base>cesium/Widgets/widgets.css`) and expect `200`. Pick a filename from the copied `Workers/` folder for the worker check.
4. Open the app in a browser with devtools; confirm no 404 for `Workers/` or `Assets/` requests and no `CESIUM_BASE_URL` errors.
5. Re-run step 3 after every Cesium version change.

## Sources
- CesiumJS quickstart, "Configuring CESIUM_BASE_URL" (cesium.com/learn/cesiumjs-learn/cesiumjs-quickstart/), GA: lists the four directories and the set-before-import rule.
- Cesium source `packages/engine/Source/Core/buildModuleUrl.js` (github.com/CesiumGS/cesium): reads a global `CESIUM_BASE_URL` and throws if it cannot be determined.
- `CesiumGS/cesium-vite-example` `vite.config.js` (github.com/CesiumGS/cesium-vite-example), GA: `define` plus `viteStaticCopy`.
- `CesiumGS/cesium-webpack-example` README (github.com/CesiumGS/cesium-webpack-example), GA: `CopyWebpackPlugin` patterns.
- `vite-plugin-static-copy` README (github.com/sapphi-red/vite-plugin-static-copy): dev-server serving, `dest` relative to `outDir`, Windows `normalizePath` note.
- Vite docs: shared options `define` and `base` (vite.dev/config/shared-options), GA.
- Local reference patterns (not copied): NY_Hackathon `vite.config.ts` and `docs/tutorials/cesium-viewer.md`; Drees-Sommer-Hackathon-v2 `web/vite.config.ts` and `web/index.html`.

Unverified: the exact `Build/Cesium` path layout for the pinned version must be checked in `node_modules/cesium` before copying; the webpack `DefinePlugin` form was not verified (use the `window.CESIUM_BASE_URL` pattern from step 6 instead).
