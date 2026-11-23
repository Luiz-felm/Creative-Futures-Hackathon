---
name: itwin-curated-content-basemap
description: Adds free Cesium curated global content (Cesium World Terrain, Cesium OSM Buildings, imagery, Japan 3D Buildings) to a 3D map or 3D Tiles app through the Bentley iTwin Cesium Curated Content API, which is Technology Preview. Covers listing content, requesting short-lived tile access tokens, passing them to CesiumJS or other 3D Tiles clients, and displaying required attributions. Use when an app needs free terrain, OpenStreetMap buildings or base imagery under iTwin or iModel content, or when code calls api.bentley.com curated-content/cesium endpoints or handles their accessToken or attributions. Not for production use.
---

# iTwin Curated Content Basemap (Cesium)

The Cesium Curated Content API, part of the Bentley iTwin platform, returns URLs and short-lived access tokens for Cesium-curated 3D tiles: terrain, OSM buildings, imagery and others. Your app calls the API with an iTwin access token, gets a tile entry URL plus a tile token, then loads the tiles in a 3D client and shows the attribution the API returns. This skill covers only that integration. For iModel mesh export, Reality Data or CesiumJS interaction, use the other skills or the official docs.

## When to use
- The app needs a free terrain, OSM building or imagery basemap and has no own data for it.
- Code calls `https://api.bentley.com/curated-content/cesium/...`, or handles `accessToken`, `attributions` or `contentId`.
- The team has already decided to build with a Technology Preview API for a demo or hackathon.

## When not to use
- Production or commercial apps. The developer portal says "Technical Preview ... Do not use in production."
- Apps that already have licensed terrain or imagery with a fixed provider. Use that provider.
- Pure iModel mesh export or Reality Data work. Those are separate APIs.

## Workflow
1. **Check the lifecycle first.** Fetch `https://api.bentley.com/api-metadata/v2/apis/cesium-curated-content/tags`. The `technology-preview` tag confirms Technology Preview. Re-check before you build, because status can change.
2. **Get an iTwin access token** with scope `itwin-platform` (the only scope this API lists) through the iTwin auth flow your app already uses. Send it as `Authorization: Bearer <ACCESS_TOKEN>` with `Accept: application/vnd.bentley.itwin-platform.v1+json`. Never hard-code it.
3. **List content** with `GET https://api.bentley.com/curated-content/cesium/`. Each item has an `id`, a `type` (`TERRAIN`, `3DTILES`, `IMAGERY`, and others), a `name`, an `attribution` string and a `status`. Pick ids by `name` or `type` at runtime. Do not hard-code the sample ids.
4. **Request tile access** with `GET https://api.bentley.com/curated-content/cesium/{contentId}/tiles` using the same headers. Only request this when you need it. The response has `type`, `url`, `accessToken` and `attributions`.
5. **Build the tile resource by type:**
   - `3DTILES`: `url` is the full `tileset.json` path. Load it with `Cesium3DTileset.fromUrl`.
   - `TERRAIN`: `url` is the base URL of the quantized-mesh terrain. Pass it to `CesiumTerrainProvider.fromUrl`, which reads `layer.json` from it.
   - `IMAGERY`: `url` is a base URL for TMS or WMTS. Read the capabilities file (`WMTSCapabilities.xml` or `tilemapresource.xml`) to pick the provider and layer settings. The exact provider for each format is unverified here, so check the CesiumJS reference before you write it.
6. **Send the tile token on every tile request** as `Authorization: Bearer <accessToken>`. In CesiumJS, create a `Cesium.Resource({ url, headers: { Authorization: "Bearer " + token } })` and pass it to the loader. The API docs say the token is different from the iTwin token. Never send the iTwin token to the tile host.
7. **Handle expiry.** The token lasts about one hour. Set `retryCallback` and `retryAttempts` on the `Resource`. In the callback, call the `/tiles` endpoint again, put the new token in the headers, and return `true`. Do not cache the tile URL or the token across sessions or app instances.
8. **Show attribution.** For each returned `attributions` entry, render its `html` in the UI. If `collapsible` is `true`, keep it visible while the content is on screen. If `false`, it may sit on a separate panel or page. In CesiumJS you can also wrap the HTML with `new Cesium.Credit(html, showOnScreen)`.
9. **Verify** (see Verification) and report the content name, type and attribution text you displayed.

## Decision rules
- **Terrain only:** request one `TERRAIN` item and set the terrain provider. Do not add buildings or imagery you do not show.
- **Buildings on top of terrain:** add the `3DTILES` item as a separate tileset, with its own token and attribution.
- **Imagery:** add it as an imagery layer under your iTwin models. Keep the imagery's own attribution.
- **Token per item:** each `/tiles` call returns its own `accessToken`. Track expiry per item, not per app.
- **Fallback:** if the API keeps failing or its lifecycle tag changes, switch to the basemap your app already uses, or the default globe with no terrain. Do not invent replacement endpoints.
- **Ids:** fetch ids from the list endpoint at runtime.

## Pitfalls
- **Technology Preview.** The docs say "Do not use in production." Mark the demo that way.
- **Two tokens.** The iTwin access token authenticates the REST call. The `accessToken` from `/tiles` authenticates tile downloads. Mixing them is a common bug.
- **Expiry.** After about one hour, tile requests fail until you call `/tiles` again. Don't assume a token lasts for the whole session.
- **URLs are opaque.** The docs say to treat returned URLs as opaque, do not cache them, and change them only by parsing the URL, not by string concatenation. Concatenation is fine only for the documented suffixes (`/layer.json`, `/WMTSCapabilities.xml`, `/tilemapresource.xml`).
- **Attribution is mandatory.** Dropping `attributions` breaks the data terms. Don't hide it behind a hover-only control.
- **Subscription key header.** The API metadata lists `subscriptionRequired: true` with header `X-Api-Subscription-Key`, but the developer docs show only Bearer auth. Unverified whether a key is needed. Check the portal for your app, and keep any key in an env var.
- **Unverified 422 detail.** A sample 422 error mentions an `itwinId` target, but no `itwinId` query parameter is documented for `/tiles` or the list endpoint. Unverified whether it is required. Test before you add it.
- **Rate limits.** A 429 response includes `retry-after` seconds. Wait that long before retrying.
- **Terrain format.** Terrain is quantized mesh. For vertex normals or water masks, set the matching `CesiumTerrainProvider` options and confirm the server provides them.

## Verification
1. `GET .../curated-content/cesium/` returns 200 with a non-empty `items` array.
2. `GET .../curated-content/cesium/{contentId}/tiles` for a `3DTILES` or `TERRAIN` item returns 200 with `type`, `url`, `accessToken` and at least one `attributions` entry.
3. Fetch the entry URL (`tileset.json` or `layer.json`) with `Authorization: Bearer <accessToken>` and get 200. Without the header, expect 401 or 403.
4. The map renders the content and the attribution HTML appears in the DOM and is visible on screen.
5. Simulate expiry (set a short or invalid token) and confirm the retry callback fetches a new token.

## Sources
- Cesium Curated Content API overview (developer.bentley.com/apis/cesium-curated-content/overview/). Technology Preview. Lists the content types and the `curated-content/cesium` endpoints.
- Access tiles operation (developer.bentley.com/apis/cesium-curated-content/operations/access-tiles/). Technical Preview, "Do not use in production." Confirms the URL formats, the one-hour `accessToken`, the attribution fields and the Bearer format for tile requests.
- API metadata (api.bentley.com/api-metadata/v2/apis/cesium-curated-content and `/operations`, `/tags`). Lifecycle tag `technology-preview`; operation contracts; scope `itwin-platform`; the subscription key note.
- CesiumJS reference: `CesiumTerrainProvider` (cesium.com/learn/cesiumjs/ref-doc/CesiumTerrainProvider.html), `Resource` (cesium.com/learn/cesiumjs/ref-doc/Resource.html), `Credit` (cesium.com/learn/cesiumjs/ref-doc/Credit.html), `Cesium3DTileset` (cesium.com/learn/cesiumjs/ref-doc/Cesium3DTileset.html). The pages show CesiumJS 1.147 and do not flag these APIs as experimental.
