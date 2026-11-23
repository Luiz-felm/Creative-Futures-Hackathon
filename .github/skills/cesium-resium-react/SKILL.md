---
name: cesium-resium-react
description: Builds React web apps that render CesiumJS through Resium components (Viewer, Entity, Cesium3DTileset, data sources) and wires Cesium's static assets and client-only loading for Vite, Next.js or webpack. Use when a React or Next.js app shows a Cesium globe or 3D scene, or when Resium imports, CESIUM_BASE_URL, missing Workers or widgets CSS, or Next.js SSR "window is not defined" errors come up. Not for vanilla CesiumJS without React, or for non-web Cesium apps.
---

# Cesium with Resium in React

Resium is a React component library over CesiumJS: `<Viewer>` creates a Cesium viewer and child components (`<Entity>`, `<Cesium3DTileset>`, ...) add objects to it, mounting and unmounting with React. Most work is wiring, not Cesium math: copy the static assets, load Cesium only in the browser, and keep props stable so Cesium objects are not rebuilt on every render.

## When to use
- The app is React (`react-dom`) or Next.js and shows a Cesium scene declaratively.
- Setting up Resium, Cesium assets, `CESIUM_BASE_URL`, or widgets CSS in Vite, Next.js or webpack.
- Rendering Cesium inside a Next.js page (client-only, `ssr: false`).

## When not to use
- Plain CesiumJS without React: use the official `cesiumjs-*` skills.
- Generic 3D Tiles styling, picking, camera or georeferencing questions: those are covered by the CesiumJS skills. Use this skill only for the React wrapper layer.
- React Native (Resium does not support it) or server-side rendering of the scene.

## Workflow
1. **Confirm the stack.** Identify the bundler and router (Vite SPA, Next.js App Router, Next.js Pages Router, or webpack). The asset and SSR steps differ per stack.
2. **Install.** `npm install --save cesium resium`. Resium peers are `react >=18.2`, `react-dom >=18.2` and `cesium 1.x`; Node `>=20.19.0` is required by the current release (1.28.0 at time of writing). Check the peer ranges with `npm view resium peerDependencies` before pinning. Do not install `@types/cesium`; Resium uses Cesium's own types.
3. **Wire static assets** (Cesium needs `Workers`, `ThirdParty`, `Assets`, `Widgets`):
   - Vite: `vite-plugin-cesium` copies assets and sets `CESIUM_BASE_URL` (least configuration, from the Resium docs).
   - Next.js: a `postinstall` script copies `node_modules/cesium/Build/Cesium` to `public/cesium`; add `/public/cesium` to `.gitignore`. Do not rely on `next.config` webpack hooks: Turbopack (default in Next 15+) ignores them.
   - webpack: `copy-webpack-plugin` plus `DefinePlugin` for `CESIUM_BASE_URL`.
   - Set `CESIUM_BASE_URL` to the URL where those folders are served (for example `/cesium`).
4. **Import the widgets stylesheet** once, from the client code that renders `<Viewer>`: `cesium/Build/Cesium/Widgets/widgets.css` (classic `cesium` package). Without it the toolbar and credits render unstyled.
5. **Make the Cesium part client-only.**
   - Vite SPA: nothing extra, the app is client-rendered.
   - Next.js App Router: put the scene in a Client Component (`"use client"`), then load it from a client page with `dynamic(() => import("./Cesium"), { ssr: false })`. `ssr: false` is not allowed directly in a Server Component.
   - Next.js Pages Router: same `dynamic(..., { ssr: false })` pattern from a page or component.
6. **Compose the scene with named imports.** `import { Viewer, Entity, PointGraphics, Cesium3DTileset } from "resium"` and `import { Cartesian3, IonResource } from "cesium"`. Use `<Viewer full>` for a full-window scene. Keep the tree shallow: place components directly under `Viewer` or `CesiumWidget`, except the documented nested pairs (`Entity` > `*Graphics`, `Entity` > `EntityDescription`, `CustomDataSource` > `Entity`).
7. **Stabilise read-only props.** Some props (for example `imageryProvider` on `ImageryLayer`) are read-only in Cesium: changing them destroys and recreates the element. Create such objects once at module scope, or with `useMemo` keyed on their real inputs.
8. **Reach the raw Cesium object only after it exists.** Use `ref.current?.cesiumElement` inside `useEffect` or event handlers, or call `useCesium()` from a component rendered under `Viewer`. Never read it during render, and never call `useCesium()` in the same component that renders `<Viewer>`.
9. **Set the Ion token from configuration.** Assign `Ion.defaultAccessToken` from a public env var (`VITE_...` in Vite, `NEXT_PUBLIC_...` in Next.js). Use a placeholder in code and in `.env.example`; never commit a real token (token scoping is covered by `cesium-ion-token-hygiene`).
10. **Run the verification steps below** before reporting done.

## Pitfalls
- **`CESIUM_BASE_URL` must be set before Cesium is imported** (Cesium quickstart). Assigning `window.CESIUM_BASE_URL` in a module that also imports `resium` runs after its ES imports are evaluated, so prefer a bundler `define`/`DefinePlugin` value or a first-imported setup module. The Resium Next example uses the runtime assignment; if workers 404, switch to the build-time define. (Ordering behaviour in Resium's Next example: unverified, test it.)
- **Default imports fail.** `import Cesium from "cesium"` errors (no default export). Resium exports only named components, so use named imports or `import * as Cesium from "cesium"`.
- **SSR breaks the build or the page.** Resium does not support server-side rendering. A top-level `window` access or a static `import` of a Cesium component into a server-rendered page gives `window is not defined`. Gate with `dynamic(..., { ssr: false })`.
- **Missing assets look like a blank or broken globe.** Workers or `Assets` returning 404 usually mean the copy step did not run or `CESIUM_BASE_URL` points to the wrong path after a base-path change.
- **Creating providers inline re-creates layers.** Passing `new ArcGisMapServerImageryProvider(...)` directly in JSX rebuilds `ImageryLayer` every render.
- **`cesiumElement` is undefined at first render.** Root components initialise asynchronously; Resium re-renders when the element is ready.
- **Event handlers get a pick result, not an entity** (since v1.14). Use `target?.id instanceof Entity` for entities and `target?.primitive` for primitives; `target` is what `scene.pick` returns.
- **Deprecated/removed props:** `onMount`/`onUpdate`/`onUnmount` are replaced by `ref`; `EntityStaticDescription` is removed (use `EntityDescription` or the `description` prop); `url`/`czml` on data sources are merged into `data` (see the Resium migration guide).
- **Cesium 1.142+ changed `boundingVolume`** on `BufferPointCollection`, `BufferPolylineCollection` and `BufferPolygonCollection` to world space. Pass world-space volumes only.
- **Keep Cesium versions aligned.** If you use the modular packages (`@cesium/engine` + `@cesium/widgets`) instead of `cesium`, keep them on matching versions.
- **Data sources can suspend.** `GeoJsonDataSource`, `KmlDataSource` and `CzmlDataSource` accept `suspense` for URL data; without it they load asynchronously via `onLoad`/`onError`.
- **Unverified:** React StrictMode double-mount behaviour with `Viewer` (test that only one canvas exists and the viewer is destroyed on unmount); behaviour of the Pages Router examples (copied from docs, not run).

## Verification
1. `npm run build` passes, including for Next.js (no prerender `window` errors).
2. Dev server: the globe renders, the toolbar is styled (widgets CSS loaded), and the browser console has no 404 for `Workers`, `Assets` or `Widgets` files.
3. Asset check: `curl -I http://localhost:<port>/<CESIUM_BASE_URL>/Workers/<any file in the copied Workers folder>` returns `200`.
4. Lifecycle check: unmount and remount the scene (navigate away and back). Exactly one Cesium canvas exists afterwards, and changing a non-read-only prop updates the scene without recreating it.
5. Token check: the Ion-backed layers load with the token from env, and the repo contains no real token (`git grep` for the token value returns nothing).

## Sources
- Resium docs, Installation (Vite, Next.js, webpack, modular packages): https://resium.reearth.io/installation/ (Community library by Re:Earth; lifecycle: stable 1.x, not a Bentley or Cesium product)
- Resium docs, Getting Started: https://resium.reearth.io/getting-started/
- Resium docs, Guide (lifecycle, read-only props, `ref`, `useCesium`, SSR limitation): https://resium.reearth.io/guide/
- Resium docs, Advanced (`suspense`, `createCesiumComponent`): https://resium.reearth.io/advanced/
- Resium docs, Migration guide: https://resium.reearth.io/migration/
- Resium repository: https://github.com/reearth/resium (MIT; named exports in `src/index.ts`)
- npm registry metadata for `resium` (version 1.28.0, peers, engines): https://registry.npmjs.org/resium/latest
- CesiumJS quickstart (`CESIUM_BASE_URL` ordering, asset folders, `Ion.defaultAccessToken`): https://cesium.com/learn/cesiumjs-learn/cesiumjs-quickstart/ (CesiumJS GA; quickstart shows 1.147)
