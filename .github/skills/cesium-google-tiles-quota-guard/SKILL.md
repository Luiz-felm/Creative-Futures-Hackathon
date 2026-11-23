---
name: cesium-google-tiles-quota-guard
description: Guards CesiumJS apps that stream Google Photorealistic 3D Tiles. Covers checking that the Google tileset is entitled and loads (key or Cesium ion asset 2275207), falling back to a public tileset when it is not, warning about the monthly root-tile quota, and using globe:false for Google-only scenes. Use when a feature loads createGooglePhotorealistic3DTileset or Google 3D Tiles, when Google tiles fail or are unavailable, or when a demo may exhaust the Cesium ion or Google tile quota. Not for generic tileset loading, viewer setup, or Cesium ion token hygiene.
---

# Cesium Google Tiles Quota Guard

Google Photorealistic 3D Tiles are metered. Each root tileset request counts against a quota (Cesium ion: root tiles per month; Google Map Tiles API: a per-project daily quota), and the tileset can fail for reasons unrelated to your code. This skill adds a guard around the Google tileset: verify it loads, fall back when it does not, count and warn about root-tile use, and keep the scene working without the globe when the Google tiles are the whole scene. It covers only that guard. Loading the tileset, viewer setup and the Google geocoder are covered by the official `cesiumjs-3d-tiles` skill and by the Cesium setup docs.

## When to use
- A feature calls `createGooglePhotorealistic3DTileset` or loads the Google root tileset URL.
- The app must still run when Google entitlement, key or quota is missing (demos, kiosks, VR, shared builds).
- The scene is Google-only and the default globe would hide or fight the tiles.

## When not to use
- Public or self-hosted tilesets only (use the `cesiumjs-3d-tiles` skill).
- Viewer creation, geocoder setup, or camera work (see the official Cesium skills).
- Native-only apps with no CesiumJS path (apply the same rules, but check the native SDK docs for the actual API names).

## Workflow
1. **Decide the source path first.** Check which credential the app uses:
   - Google API key (`GoogleMaps.defaultApiKey` or `apiOptions.key`): calls `tile.googleapis.com/v1/3dtiles/root.json?key=...` directly and is billed by Google.
   - No key: the factory silently loads Cesium ion asset `2275207` through the ion token. This is the path the iTwin-Viewer-VisionOS app uses (`CESIUM_DETAIL_ASSET_ID 2275207`), and it is billed to the ion account. Do not assume "no key" means "no quota".
2. **Load once, behind a guard.** Wrap the factory in a single memoized promise per app session. Do not call it on every view change, hot reload or scene switch, because each call re-requests the root tileset.
3. **Catch failures and fall back.** Treat any rejection of the factory or of the tileset load as "Google unavailable". Typical causes are a missing or invalid ion token, an ion account without the asset, a bad or restricted key, a missing Google geocoder setting, or quota exhaustion. Log the reason, then switch to a public URL-backed tileset the app already ships with (for example a CesiumGS sample tileset), and show a visible notice in the UI. Do not fail the whole viewer.
4. **Keep the globe only when needed.** For a Google-only scene, hide the base globe with `viewer.scene.globe.show = false` (Google's own sample does this). Re-enable the globe when you switch to the fallback, or the fallback will render over a blank background.
5. **Count root-tile usage in the client.** Increment a counter on each successful root load and each re-creation. Warn at a threshold you choose (for example 50% of the plan allowance for the month) and log the count. The client cannot read remaining quota from the SDK. Check the Cesium ion dashboard and the Google Cloud console for the real number.
6. **Plan re-creation for long sessions.** Google states that one root tileset request covers at least three hours of tile requests, after which a new root request is needed. For long-running kiosks or VR sessions, schedule a controlled reload instead of letting tiles fail silently.
7. **Respect attribution.** Google tiles require copyright attribution on screen. Keep `showCreditsOnScreen` on, or ensure the renderer shows credits, whenever the Google tileset is visible.
8. **Keep the geocoder consistent.** Google tiles should be used with the Google geocoder. The factory warns once unless you pass `onlyUsingWithGoogleGeocoder: true`; pass it only after you have configured that geocoder.
9. **Keep secrets out of the repo.** Read the key or ion token from environment or a gitignored config (use placeholders such as `<GOOGLE_MAPS_API_KEY>` and `<CESIUM_ION_TOKEN>` in docs).

### Decision table

| Situation | Action |
|---|---|
| Google tileset loads | Use it; count one root load; show Google attribution |
| Load rejects (token, key, entitlement, geocoder, quota) | Log reason, load public fallback, show notice, keep viewer alive |
| Google-only scene, Google loaded | Hide globe (`scene.globe.show = false`) |
| Fallback active | Globe on again; notice visible; no retry loop on each frame |
| Session older than ~3 hours | Plan a controlled root reload |
| Count near warning threshold | Warn in UI and log; check dashboards for the real number |

Guard shape (names are CesiumJS; wrap your own app's lifecycle):

```js
let googleLoad;
export function loadGoogleTiles(viewer) {
  googleLoad ??= createGooglePhotorealistic3DTileset({ onlyUsingWithGoogleGeocoder: true })
    .then((t) => { viewer.scene.primitives.add(t); return t; })
    .catch((err) => { console.warn("Google 3D Tiles unavailable:", err); return null; });
  return googleLoad;
}
```

A failed load stays memoized, so repeated calls do not re-request the root tileset. Reset the memo only on an explicit user retry.

## Pitfalls
- **Silent ion fallback.** `createGooglePhotorealistic3DTileset` with no key loads ion asset 2275207 (verified in the factory source). Quota and entitlement then belong to the ion account, not to a Google key.
- **Default tokens are for evaluation only.** CesiumJS ships a default ion access token "for evaluation purposes only" (verified in `Cesium.Ion` docs). Do not rely on it in a hackathon build.
- **Factory defaults are large.** The JS factory sets `cacheBytes` to 1536 MB, `maximumCacheOverflowBytes` to 1024 MB and `enableCollision: true` (verified in source). Native or mobile ports must set their own budgets. Heavy cache churn is a quota and memory risk (see the VOS RENDERING_QUALITY notes).
- **Quota numbers differ by plan.** Cesium ion lists 1,000 root tiles per month on Community (evaluation/personal use only), 5,000 on Commercial and 10,000 on Premium (verified on the Cesium pricing page; plan limits can change, so re-check). Commercial hackathon use needs a commercial plan or a key on a Google billing account.
- **Google daily quota.** Google's Map Tiles usage page describes a per-project daily quota that counts root tileset requests. The exact limit came from a search snippet and was not fetched; verify it in the Google Cloud console before relying on it.
- **globe:false is not a switch.** `globe: false` on the viewer is one option; re-enabling must be explicit. Setting `scene.globe.show = false` only hides the globe and does not remove the base imagery.
- **Entitlement errors are async.** Errors surface as rejected promises from the factory or from tileset load, and may also appear as `tileFailed` events on the tileset (event name not verified in the ref doc; check the `Cesium3DTileset` reference before relying on it). Attach both, and do not treat a returned tileset object as proof the data loaded.
- **Do not hide quota loss.** A silent fallback that shows no notice makes a demo look broken. Always show which source is active.
- **EEA terms.** For billing addresses in the European Economic Area, Google's EEA terms apply and some Map Tiles content is no longer returned (verified on Google's 3D Tiles page). Check the billing region before a public demo.

## Verification
- Start the app with a deliberately invalid token or key. The Google path must fail, the fallback tileset must load, and a visible notice must appear. Confirm with a console log or a UI check.
- Start with valid credentials. Exactly one root tileset request must appear in the network log per session, even after several camera moves or view switches.
- For a Google-only scene, confirm the globe is hidden and the tiles render. For the fallback, confirm the globe is visible again.
- Confirm the on-screen attribution is visible while Google tiles are shown.
- Confirm no key or token appears in committed files (`git grep` for the literal value).

## Sources
- Cesium pricing (plan root-tile quotas, Community/Commercial/Premium; GA): https://cesium.com/platform/cesium-ion/pricing/
- `createGooglePhotorealistic3DTileset` source, CesiumJS 1.147 (key path, ion asset 2275207 fallback, cache defaults, geocoder warning; GA): https://raw.githubusercontent.com/CesiumGS/cesium/1.147/packages/engine/Source/Scene/createGooglePhotorealistic3DTileset.js
- `GoogleMaps` reference (default key, endpoint `https://tile.googleapis.com/`): https://cesium.com/learn/cesiumjs/ref-doc/GoogleMaps.html
- `Cesium.Ion` reference (default token is for evaluation only): https://cesium.com/learn/cesiumjs/ref-doc/Ion.html
- Google Photorealistic 3D Tiles guide (root request covers at least 3 hours, attribution, `scene.globe.show = false`, EEA note; GA): https://developers.google.com/maps/documentation/tile/3d-tiles
- Google Map Tiles usage and billing (daily quota; read from search snippet only, unverified in full): https://developers.google.com/maps/documentation/tile/usage-and-billing

Unverified: the exact HTTP status codes for quota exhaustion, the Cesium ion REST endpoint for reading usage, and the `tileFailed` event name. Check the Cesium ion dashboard, the ion API docs, and the `Cesium3DTileset` reference before relying on them.
