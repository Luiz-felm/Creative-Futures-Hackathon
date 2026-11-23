---
name: itwinjs-viewer-scaffold
description: Scaffolds a web app from the official iTwin Viewer template (degit of iTwin/viewer packages/templates/web, Vite, @itwin/web-viewer-react) to display an iModel with Bentley iTwin.js, instead of building a CesiumJS viewer. Covers .env IMJS_* keys, redirect and scope setup, npm version alignment of @itwin packages, and smoke checks. Use when the user asks to use the official iTwin Viewer or the iTwin.js web viewer, to start a web viewer from the Bentley template, or to show an iModel in a browser without Cesium. Not for CesiumJS-only apps or non-web targets.
---

# iTwin Viewer Scaffold (Web)

The official iTwin Viewer template is a Vite + React app that wraps iTwin.js in the `@itwin/web-viewer-react` component, with sign-in, an iModel tree, property grid and measure tools already wired. Use it to get a working iModel viewer quickly, then extend it. It is an alternative to building a CesiumJS viewer for iModel data, not a drop-in replacement for every Cesium scenario.

## When to use
- The user wants an iModel shown in a browser with the official Bentley viewer, and no custom 3D stack.
- The team needs a starting point with sign-in and iModel loading already working.
- A Bentley-first app needs the standard viewer UI (tree, properties, measure) without extra work.

## When not to use
- Non-web targets (desktop, Unity, Unreal, visionOS, XR). Use the matching skill or path instead.
- Globe-scale or non-iModel data (3D Tiles, terrain, GeoJSON) that the team wants in CesiumJS. Keep CesiumJS for that; you may still embed the Viewer for iModel data.
- Apps that are not React and cannot host a React root. The template is React; a non-React app should use the iTwin.js core packages directly (unverified path, check the iTwin.js learning docs first).
- Work that only needs an OIDC client or iModel IDs. Use the app-registration or hackathon-onboarding skills.

## Workflow
1. **Check lifecycle and versions first.** Run `npm view @itwin/web-viewer-react version` and `npm view @itwin/core-frontend version`. The template pins `@itwin/core-*` at `^5.11.2`, while npm may report a newer 5.x. Pick one iTwin.js line and use it for every `@itwin/*` package. The lifecycle of this viewer was not confirmed in the sources read, so check the release notes before committing to it.
2. **Scaffold.** From the parent folder, run `npx degit iTwin/viewer/packages/templates/web#master <app-name>`, then `cd <app-name>` and `npm install`. Use npm, as the template README does.
3. **Create the client config.** Register a SPA-type OIDC client (see app-registration skill). Copy `.env` to `.env.local` if you want to keep local values out of the tracked file, then set:
   - `IMJS_AUTH_CLIENT_CLIENT_ID=<CLIENT_ID>`
   - `IMJS_AUTH_CLIENT_REDIRECT_URI=http://localhost:3000/signin-callback` (must match the registered URI exactly)
   - `IMJS_AUTH_CLIENT_LOGOUT_URI=<LOGOUT_URI>`
   - `IMJS_AUTH_CLIENT_SCOPES=itwin-platform`
   - `IMJS_AUTH_AUTHORITY=https://ims.bentley.com` (template default; keep unless told otherwise)
   - `IMJS_ITWIN_ID=<ITWIN_ID>` and `IMJS_IMODEL_ID=<IMODEL_ID>`
   Use placeholders in any shared file. Never paste real values into the skill, docs or commits.
4. **Run the dev server.** `npm start` serves on port 3000 (strict port) and opens a browser. Sign in, then confirm the iModel loads.
5. **Switch models without editing code.** Use query parameters, for example `http://localhost:3000/?iTwinId=<ITWIN_ID>&iModelId=<IMODEL_ID>`.
6. **Customize through props, not forks, where possible.** The component accepts `uiProviders`, `frontstages`, `backstageItems`, `viewportOptions`, `defaultUiConfig`, `onIModelConnected`, `backendConfiguration` and others. Check `@itwin/web-viewer-react` README for the current list.
7. **Blank viewer for no-iModel scenes.** Pass `location` and `extents` (and `blankConnectionViewState`). `authClient` is optional only when `iTwinId` is not passed.
8. **Build and lint** before handoff (see Verification).

## Pitfalls
- **Env var prefix.** `vite.config.mts` sets `envPrefix: "IMJS_"`. Variables without that prefix are not exposed to the client bundle. Vite reads `.env` at server start, so restart `npm start` after editing it.
- **Redirect URI mismatch.** The template uses `signin-callback` on port 3000 with `strictPort: true`. If the port is busy, the dev server fails rather than switching ports, and sign-in breaks if the registered URI differs.
- **Missing `itwin-platform` scope.** The viewer expects it in `IMJS_AUTH_CLIENT_SCOPES`.
- **Mixed `@itwin/*` versions.** `@itwin/web-viewer-react` peers on `@itwin/core-frontend` `^5.0.0` and depends on `@itwin/viewer-react` (pinned 5.1.0 in 5.0.2). Keep all iTwin.js packages on one line, or you get duplicate copies at runtime.
- **`.npmrc` hides conflicts.** The template sets `legacy-peer-deps=true`, which suppresses peer-dependency errors. Check `npm ls @itwin/core-frontend` for duplicates after any upgrade.
- **Commit safety.** The template ships an empty `.env`. Before the first commit, confirm `.gitignore` excludes `.env` and `.env.local` (not verified in the sources read; check it). Never commit IDs or secrets.
- **Missing icons from the template repo.** The template README says icons may be missing with `pnpm start` when run from the source repo. Use `npm run build && npm run preview` to confirm icons.
- **Wrong iModel.** An iModel ID must belong to the iTwin in `IMJS_ITWIN_ID`. A mismatch shows as a load failure, not a clear auth error.
- **Blank viewer and props.** `location`/`extents` cannot be combined with `iModelId`.

## Verification
- `npm run lint` and `npm run build` (runs `tsc -b && vite build`) both exit 0.
- `npm ls @itwin/core-frontend` shows one version across the tree.
- Start with `npm start`, sign in, and confirm the iModel renders and the tree lists models. The URL query params change the model.
- Check the browser console: no 401/403 from the iModel access service, and no missing `IMJS_*` values.
- Optional: `npm run preview` after build serves the production bundle on port 3000 and should also load the model.

## Sources
- iTwin Viewer monorepo README (read): https://github.com/iTwin/viewer
- Web template README (read): https://github.com/iTwin/viewer/tree/master/packages/templates/web
- Template `package.json`, `.env`, `.npmrc`, `vite.config.mts` (read): https://github.com/iTwin/viewer/tree/master/packages/templates/web
- `@itwin/web-viewer-react` README (read, props and blank viewer): https://github.com/iTwin/viewer/blob/master/packages/modules/web-viewer-react/README.md
- npm package metadata (checked with `npm view`, 5.0.2 latest, peers and dependencies): https://www.npmjs.com/package/@itwin/web-viewer-react
- iTwin.js API reference index (read): https://www.itwinjs.org/reference/
- Bentley learning, web viewer env setup (search snippet only): https://dev.itwinjs.org/learning/tutorials/develop-web-viewer/
- Lifecycle: GA status not confirmed in these sources. Check the release notes and the iTwin.js versioning page before depending on it.
