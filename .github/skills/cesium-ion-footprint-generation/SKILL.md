---
name: cesium-ion-footprint-generation
description: Generates a clipping footprint for a Cesium ion 3D Tiles asset through the ion REST API (POST /v1/assets/clipping-polygon, the "Suggest Polygon" feature), then polls the new GEOJSON asset to COMPLETE, fetches it, and reviews or hand-edits it. Use when a feature must auto-create a clipping polygon or footprint from an ion 3D Tiles model by API or backend script, or must poll that ion job. Not for applying clippingPolygons in CesiumJS (see cesiumjs-3d-tiles), for non-ion GeoJSON/KML/CZML footprints (see cesium-footprint-source-clipping), or for ion UI-only steps.
---

# Cesium ion Footprint Generation (API)

Cesium ion can suggest a clipping polygon for a 3D Tiles asset. The API call creates a new GEOJSON asset; the source asset is not changed. The app then waits for that job, fetches the polygon, reviews it, and applies it in CesiumJS. This skill covers only the ion API side. Applying the polygon in CesiumJS is in `cesiumjs-3d-tiles`.

## When to use
- A feature must create a footprint or clipping polygon from an ion 3D Tiles asset without a manual UI step.
- A backend script or CLI must batch-generate footprints for several ion assets.
- Code must poll an ion job created by this endpoint until it is ready.

## When not to use
- The footprint comes from a GeoJSON, KML, CZML file or typed coordinates: use `cesium-footprint-source-clipping`.
- The task is only to set `clippingPolygons` or `inverse` on a tileset: use `cesiumjs-3d-tiles`.
- The task is a UI walkthrough of Clipping assist: this skill is API-only.

## Workflow
1. **Check the source asset.** `GET https://api.cesium.com/v1/assets/{assetId}` with `assets:read`. Require `type == "3DTILES"` and `status == "COMPLETE"`. The asset must be georeferenced and contain mesh data. Point clouds are not supported. Stop early if these fail.
2. **Use a backend token with `assets:write`.** `assets:write` is a private scope: keep the token on a server or CLI and never ship it in browser code. The account's default token has only `assets:read` and `geocode`, so create a dedicated token with `assets:write` and load it from an env var such as `ION_ACCESS_TOKEN`. Never hard-code tokens or asset IDs from tutorials.
3. **Create the job.**
   ```
   POST https://api.cesium.com/v1/assets/clipping-polygon
   Authorization: Bearer <ION_ACCESS_TOKEN>
   Content-Type: application/json

   {"assetId": <SOURCE_ASSET_ID>, "options": {"resolution": 0, "gridSize": 4096, "simplificationTolerance": 0}}
   ```
   `options` is optional. Defaults are `resolution` 0 (auto from tileset bounds), `gridSize` 4096, and `simplificationTolerance` 0 (auto). The 200 response is asset metadata with `type: "GEOJSON"`. Save its `id`.
4. **Poll the new asset.** Call `GET /v1/assets/{id}` every few seconds. Use a backoff and a timeout; the interval is a choice, not a documented value. Read `status` and `percentComplete`. Stop when `status` is `COMPLETE`. On `ERROR` or `DATA_ERROR`, report the failure and do not retry blindly. The status enum is `AWAITING_FILES`, `NOT_STARTED`, `IN_PROGRESS`, `COMPLETE`, `ERROR`, `DATA_ERROR`. The initial status returned by the POST is not documented; treat any non-terminal value as "keep polling".
5. **Fetch the polygon.** `GET /v1/assets/{id}/endpoint` with `assets:read` returns `type`, `url`, and `accessToken`. Request the `url` with `Authorization: Bearer <accessToken>`. The access token lasts about one hour; request the endpoint again when it expires. Do not cache `url`.
6. **Review.** Parse the GeoJSON and render it over the source model. The polygon is a starting point, not an exact boundary, so check its edges. If it is too wide or too tight, run again with a smaller `resolution` or a lower `simplificationTolerance`. Each call creates a new asset, so compare results before keeping one.
7. **Hand-edit if needed.** The API for hand-editing is unverified. The documented path is the ion UI: make the asset downloadable, download the GeoJSON, edit it locally, and upload it as a new asset. Do not assume `POST /v1/assets` with `sourceType: VECTOR_DATA` produces a clipping footprint; that option tiles vector data into 3D Tiles and is marked "technical preview".
8. **Apply.** Pass the polygon positions to a `ClippingPolygon` in CesiumJS. Use `cesiumjs-3d-tiles` for `clippingPolygons` and `inverse`. Store the generated asset ID in app config, not in code.

## Error handling
- `400`: body invalid, or the source is not a complete, georeferenced 3D Tiles asset. Fix the input; do not retry unchanged.
- `401`: missing or invalid token, or the token lacks `assets:write` for the POST. Check the token's scopes.
- `404`: the source asset does not exist or is not accessible to this account. Verify the ID and owner.
- Job `ERROR` or `DATA_ERROR` during polling: report the asset ID and status; ion's docs say contact support for internal `ERROR`.

## Pitfalls
- **Wrong asset type is the most common failure.** Only complete, georeferenced 3D Tiles assets are accepted. The OpenAPI returns `400` for these cases. Check the type before you spend a job.
- **Repeated calls create duplicate GEOJSON assets.** The source is unchanged, but each POST adds a new asset. Reuse the stored ID.
- **Using a token without `assets:write`** fails. The default token cannot create jobs. A `401` means invalid credentials.
- **Browser exposure.** `assets:write` is private. Putting the token in a web app leaks write access to the account.
- **Tutorial IDs are examples.** The official tutorial uses asset IDs such as `2533131` and `2533124`. Replace them with your own.
- **Polygon quality.** The first result may not match the model. Adjust `resolution` or `simplificationTolerance` instead of accepting a poor outline.
- **Lifecycle.** The OpenAPI does not mark this operation Experimental, and the changelog does not mention it. Treat it as GA per the spec. Check the current Cesium docs before release (unverified against the docs site).
- **Unverified details.** No documented rate limit, job timeout, or polling interval. No documented `400` cause beyond the asset checks above. The status of the asset returned by the POST is not stated.

## Verification
- The POST returns 200 with `type: "GEOJSON"` and an `id` that differs from the source asset ID.
- Polling reaches `status: "COMPLETE"` and `percentComplete: 100`.
- `GET /v1/assets/{id}/endpoint` returns `type: "GEOJSON"` and a `url` plus `accessToken`. Fetching the URL with the Bearer token returns a valid GeoJSON document containing a Polygon or MultiPolygon.
- The source asset still returns `COMPLETE` with the same ID.
- In the app, the polygon visibly covers the model footprint before it is applied.

## Sources
- Cesium ion OpenAPI, `https://ion.cesium.com/openapi.yaml`. Read operation `postAssetClippingPolygon` (`POST /v1/assets/clipping-polygon`, scopes `assets:write`), `AssetMetadata`, `AssetStatus`, `AssetEndpoint`, and the scope tables. No Experimental badge. GA per spec.
- Cesium ion REST API docs, `https://cesium.com/learn/ion/rest-api/`. Read via search snippets only; the page is client-rendered, so the operation text was taken from the OpenAPI.
- Cesium tutorial "Hide Regions of 3D Tiles or Terrain with Clipping Polygons", `https://cesium.com/learn/cesiumjs-learn/cesiumjs-clipping-polygons/`. Asset requirements, Advanced options, hand-edit workflow.
