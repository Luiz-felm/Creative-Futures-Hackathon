---
name: deploy-spa-csp-validation
description: Validates a browser app deployed under a base path that loads CesiumJS assets or signs in to Bentley iTwin or Cesium ion. Checks Vite base path and Cesium static asset URLs, OAuth callback routes, Content-Security-Policy for Cesium and provider endpoints, and HTTPS plus exact redirect URI registration. Use when deploying or previewing a Vite/SPA build that uses CesiumJS, when workers or assets 404 after deploy, when sign-in redirects fail, or when a CSP or redirect URI must be configured. Not for local dev-only work, for choosing the Bentley auth flow, or for the Cesium viewer bootstrap itself.
---

# Deploy SPA CSP and Callback Validation

A browser SPA that uses CesiumJS and OAuth sign-in has three deployment-sensitive surfaces: the base path (where Cesium workers, assets and callback pages are served), the callback routes (which must match the registered redirect URIs exactly), and the Content-Security-Policy (which can silently block workers, tiles, or token calls). A successful build does not prove any of them. This skill is a checklist to prove them before a deploy or demo.

## When to use
- Deploying or previewing a built SPA that serves CesiumJS workers/assets or uses sign-in.
- Assets, workers, or Widgets CSS return 404 when the app is not served from `/`.
- A Bentley or Cesium ion sign-in popup fails with a redirect or state mismatch.
- A CSP is being added, changed, or reviewed for a deployed origin.

## When not to use
- Local-only development on `http://127.0.0.1:<port>` with no deployment or CSP work.
- Choosing an OAuth flow or registering an app type (use the app-registration skill for that).
- Bootstrapping the Cesium viewer, camera, or picking code (use the official CesiumJS skills).
- Non-browser targets (native, Unreal, VR headsets) that have no CSP or browser redirect.

## Workflow
1. **Inventory the surfaces.** Find the Vite `base` (often from an env var such as `BASE_URL`), the Cesium static copy targets (`Workers`, `ThirdParty`, `Assets`, `Widgets`), every HTML entry used as an OAuth callback, and every external origin the app calls (Cesium ion, Bentley IMS, Bentley API, tile hosts).
2. **Check the base path end to end.** Set the base to the deploy subpath (for example `/viewer/`) and build. Confirm `CESIUM_BASE_URL` resolves to `<base>cesium/` and that the built output contains `cesium/Workers`, `cesium/Assets`, `cesium/ThirdParty`, and `cesium/Widgets` at that same path. The Cesium Vite guidance sets `window.CESIUM_BASE_URL` (via `define`) to the folder you copy assets into; both must agree.
3. **Check every hard-coded URL against the base.** Absolute paths such as `new URL("/callback.html", origin)` ignore the Vite base. Build the callback and asset URLs from `import.meta.env.BASE_URL` or from the same base value used by Vite. Note that the registered redirect URI must include the subpath.
4. **Check callback routes.** For each callback HTML page, confirm it is a Rollup input in the build (built output contains the file) and that its script loads the callback logic. Make sure the root route does not swallow callback query strings if the same URI is registered for sign-in (detect callbacks by `state` plus `code` or `error`, and by opener or iframe context).
5. **Register redirect URIs exactly.** For each provider, list the full URI used by the deployed build: scheme, host, port, path and base path must all match what the code sends. Register the silent-renew redirect as well if the code uses one. Bentley's browser client docs state that the silent redirect URI must also be registered; a silent URI that the code never sets, or sets to a page that is not registered, causes silent renew failures.
6. **Require HTTPS for deployed origins.** Use HTTPS for any non-local deployment. `127.0.0.1` / `localhost` are for local runs only; do not assume a `localhost` registration works for a `127.0.0.1` origin or the reverse (unverified in every provider; check each provider's registration rules).
7. **Write the CSP for the deployed origin.** Start from the app's actual network calls, then tighten. Typical needs (verify each by watching the browser console, not by assumption):
   - `script-src`: the app bundle; workers need `worker-src` (`'self'` and `blob:` if the bundle creates worker blobs).
   - `connect-src`: the app origin, `https://ion.cesium.com`, `https://api.cesium.com` (ion OAuth and API), `https://ims.bentley.com` (Bentley authority), `https://api.bentley.com`, and the asset/tile hosts your ion assets actually request (inspect the Network tab rather than guessing a wildcard).
   - `img-src` / `font-src`: `'self'`, `data:`, and `blob:` only if the viewer or imagery needs them.
   - `frame-src` / `child-src`: `'self'` if the sign-in popup or silent renew uses an iframe on the same origin.
   - `'wasm-unsafe-eval'` and `'unsafe-eval'` (in `script-src`): add only if the console reports a block for WebAssembly or eval; the app's own FEATURES doc lists `unsafe-eval` as an open question for Cesium. Do not add `unsafe-eval` pre-emptively.
   - Avoid `*`, `https:` on `connect-src`, and `data:`/`blob:` in `script-src`.
8. **Deliver the CSP as a header.** A `<meta http-equiv>` CSP cannot set `frame-ancestors` and does not cover every directive; prefer the hosting server or CDN response header. Do not invent a host-specific config; use the host's documented header setting.
9. **Run the validation pass** (see Verification) and fix each failure before declaring the deploy ready.

## Pitfalls
- **Base path drift.** `CESIUM_BASE_URL` set to `/cesium/` while the app is served at `/viewer/` produces worker and asset 404s that appear only after deploy.
- **Absolute callback URLs.** Building a redirect as `origin + "/ion-auth-callback.html"` drops the base path, so the sign-in returns to the wrong page or the callback check fails. The same applies to defaults in config code.
- **Redirect registration mismatch.** Trailing slash, `http` vs `https`, `127.0.0.1` vs `localhost`, a different port, or a missing base path each fail the callback. Compare the URI in the browser address bar with the registered one character by character.
- **Silent renew without a registered silent URI.** With automatic silent renew off and no renew, a Bentley access token expires after about an hour. Decide whether renew is needed for the demo; if it is, register and serve a silent callback page.
- **Root-route callbacks.** If the sign-in redirect URI is the app root, the app must detect the callback before rendering the main UI, or the popup will load the whole app.
- **CSP blocks look like app bugs.** Workers failing to start, tiles not loading, or token calls failing with a generic error are often CSP violations. Always check the console first.
- **`unsafe-eval` and `'wasm-unsafe-eval'`** are easy to over-grant. Add only what the console shows is blocked.
- **Public configuration.** Every `VITE_*` value ends up in the bundle. Never put a client secret or write-scoped token into the build to make a CSP or redirect work.
- **Build is not proof.** A passing `build` does not validate CSP, the deployed base path, or provider callback registration.
- **Preview is not the deploy.** `vite preview` serves with the base path but without your production CSP header; test the header on the real host.

## Verification
1. Build with the real deploy base path: `npm run build` (with the base env var set). Confirm `dist/cesium/Workers`, `dist/cesium/Assets`, `dist/cesium/Widgets`, `dist/cesium/ThirdParty` exist and the callback HTML pages are in the output.
2. Serve the build under the same base path (for example `npm run preview -- --host 127.0.0.1 --port 4173 --strictPort`, with the base set) and request the worker, one asset, the Widgets CSS, and each callback page. Each must return HTTP 200 with the expected content type. A 404 at any of them is a failure.
3. Open the app in a browser with devtools on. Load the viewer and trigger each sign-in. Expect zero CSP violation messages and zero 404s for `cesium/` paths.
4. For each provider, confirm the registered redirect URI equals the URI the browser sends (copy from the network request), including the base path and scheme.
5. Only after steps 1-4 pass on the deployed origin (HTTPS), mark the deploy as validated. Record the exact origin and base path used.

## Sources
- Cesium: Configuring Vite or Webpack for CesiumJS (static asset copy, `CESIUM_BASE_URL`, `define`): https://cesium.com/blog/2024/02/13/configuring-vite-or-webpack-for-cesiumjs/ (GA; CesiumJS library)
- Cesium ion OAuth2 (authorize at `ion.cesium.com/oauth`, token at `api.cesium.com/oauth/token`, redirect URI must match exactly, PKCE required): https://cesium.com/learn/ion/ion-oauth2/ (GA). Client ID Metadata Documents and Dynamic Client Registration lifecycle: unverified, check the page before relying on them.
- Bentley SPA authorization tutorial (SPA app type, `ims.bentley.com/connect/authorize`, `api.bentley.com`): https://developer.bentley.com/tutorials/authorize-spa/ (lifecycle: no Preview label on the page; check the iTwin platform release notes before use).
- Bentley Native/SPA PKCE overview (redirect URI must match the registration; `itwin-platform` scope): https://developer.bentley.com/apis/overview/authorization/native-spa/
- iTwin `@itwin/browser-authorization` README (silent redirect URI is required for automatic renewal and must be registered): https://github.com/iTwin/auth-clients/tree/main/packages/browser
- Vite `base` option: https://vite.dev/config/shared-options#base
- Reference implementation pattern (read-only): a Vite app with Cesium static copy, `BASE_URL`-driven `define`, and separate Bentley and ion callback HTML entries; its FEATURES and README note that no CSP is configured and that a build does not validate production CSP.

Unverified: the exact CesiumJS CSP directive set (no official CSP page was found; derive it from the browser console), the tile/asset hosts ion uses at runtime, and whether providers accept `127.0.0.1` versus `localhost` redirect URIs. Check each in the provider's registration UI or devtools before relying on it.
