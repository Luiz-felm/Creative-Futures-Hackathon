---
name: cesium-ion-dashboard-to-api
description: Maps Cesium ion dashboard actions (upload or import assets, footprints/clipping polygons, iModel import, element queries, CRS lookup, labels, archives, exports) to their REST API or ion MCP tool equivalents, with OAuth scope, async status polling and error rules. Use when the user asks to automate, script, or call from code an action that they would normally do in the ion dashboard (ion.cesium.com), or when choosing between an ion REST endpoint, an MCP tool, or a manual UI step. Not for CesiumJS viewer code or for streaming assets that already exist.
---

# Cesium ion Dashboard Actions to API

Cesium ion (`https://api.cesium.com`) exposes its dashboard actions as REST endpoints (OpenAPI v1) and, for many of them, as tools in the ion MCP server. This skill turns a dashboard action into the right call, the scope it needs, and how to wait for the result. Verified items are marked as such. Anything not verified is marked **unverified**.

## When to use
- A user wants to script, automate, or batch an action done in the ion dashboard: create or modify assets, import an iModel, generate a clipping polygon, query BIM elements, look up a CRS, manage labels, archives or exports.
- Deciding whether a dashboard step has an API equivalent, and which token scope it needs.

## When not to use
- Viewing or streaming an existing asset in CesiumJS only (use the CesiumJS 3D Tiles skills).
- Token storage, rotation or hygiene (use the ion token hygiene skill).
- Ion OAuth sign-in flow design (use the ion asset/MCP skill).

## Workflow
1. **Identify the dashboard action and its API equivalent** using the map below. If there is no row, mark the step as manual and say so.
2. **Check lifecycle first.** Several endpoints are Experimental or beta (see the map). Confirm the endpoint is still available before building on it.
3. **Pick the token scope.** Use the least-privileged scope that works (see Scopes). Any write action needs `assets:write`, which is private.
4. **Keep private-scope calls out of browser code.** Calls with `assets:write`, `assets:list`, `labels:*`, `archives:*`, `exports:*`, `tokens:*` or `profile:read` run on a backend, a CLI, or a trusted script. Browser code gets `assets:read` and `geocode` only.
5. **Create the request** with `Authorization: Bearer <ION_TOKEN>` where `<ION_TOKEN>` comes from an environment variable. Never hard-code it.
6. **For async actions, poll** the returned asset (`GET /v1/assets/{assetId}`) until `status` is `COMPLETE`, `ERROR` or `DATA_ERROR`. Use a poll interval of about 10 s and a timeout of at least 30 min (the MCP `wait_for_asset` defaults are 10 s and 1800 s).
7. **Handle errors** per the Pitfalls section (400, 401, 404, 409, 402, 422 and 5xx).
8. **Verify** the result (see Verification).

## Dashboard to API map

| Dashboard action | API equivalent | Scope | Async | Status |
|---|---|---|---|---|
| List assets | `GET /v1/assets` (paged via `Link` header; `search`, `type`, `status`, `sortBy`) | `assets:list` (all) or `assets:limited-list` (selected) | No | Verified (OpenAPI) |
| Asset details | `GET /v1/assets/{assetId}` | `assets:read` | No | Verified (OpenAPI) |
| Search assets (MCP) | MCP `search_assets` / `list_assets` (read-only) | MCP sign-in scopes | No | Verified (MCP reference) |
| Add data (upload) | 1) `POST /v1/assets` returns `uploadLocation` and `onComplete`. 2) Upload source files to the S3 location in `uploadLocation`. 3) `POST` the `onComplete.url`. 4) Poll asset | `assets:write` | Yes | Verified (OpenAPI and REST tutorial) |
| Edit name, description, attribution | `PATCH /v1/assets/{assetId}` | `assets:write` | No | Verified (OpenAPI) |
| Delete asset | `DELETE /v1/assets/{assetId}` (destructive, irreversible) | `assets:write` | No | Verified (OpenAPI) |
| Clipping assist (footprint) | `POST /v1/assets/clipping-polygon` with `{assetId, options}`. Returns a `GEOJSON` asset. Read the polygon from `GET /v1/assets/{id}/endpoint` once `COMPLETE` | `assets:write` (create); `assets:read` (read endpoint) | Yes | Verified (OpenAPI) |
| Import iModel | `POST /v1/assets/imodel` with `{name, iModelId}` and optional `changesetIndex`. MCP equivalent: `import_imodel`. Then poll | `assets:write` | Yes | Verified (OpenAPI, MCP, tutorial) |
| Re-upload new iModel version | `POST /v1/assets` with `sourceType: BIM_CAD_DB`, `baseAssetId`, and `existingFileBehavior: KEEP` | `assets:write` | Yes | Partly verified (changelog 2026-09-08 only). Check the request schema before use |
| CRS lookup (georeference help) | `GET /v1/coordinate-reference-system?search=<text or EPSG code>`. Use the numeric code alone (e.g. `7856`). Pass the result as `inputCrs` on upload | `geocode` (per spec; see Pitfalls) | No | Verified path and params (OpenAPI). Scope behaviour unverified |
| Georeference wizard (interactive) | No API found | n/a | n/a | **Manual.** Use the dashboard. Pass `inputCrs` at upload time instead where supported |
| Labels: list, create, edit, delete | `GET`, `POST /v1/labels`; `PATCH`, `DELETE /v1/labels/{labelId}` | `labels:read`, `labels:write` | No | Verified (OpenAPI) |
| Attach or detach labels | `PUT /v1/assets/{assetId}/labels` (adds) and `DELETE /v1/assets/{assetId}/labels` (removes), body `{labelIds}` | `assets:write` | No | Verified (OpenAPI) |
| Element list and filter | `GET /v1/assets/{assetId}/elements` with `filter`, `top`, `continuationToken`, `includeProperties` (cursor paging). Single element: `GET .../elements/{elementId}` | `assets:read` | No | Experimental (changelog 2026-10-26) |
| Element full-text search | `GET /v1/assets/{assetId}/elements/search?search=...` (max 50 per page, `continuationToken`) | `assets:read` | No | Verified in OpenAPI; labelled Experimental in changelog for `/elements` family |
| Element stats | `GET .../elements/aggregate?aggregations=...`; property lists at `.../elements/properties` and `.../elements/properties/values`; index state at `.../elements/property-index` | `assets:read` | Indexing is async | Experimental. How to request indexing: **unverified** |
| Element queries (MCP) | `list_asset_elements` (uses `where`), `get_asset_element`, `search_elements` | MCP sign-in scopes | No | Verified (MCP). Note the REST `filter` syntax differs from MCP `where`; see Pitfalls |
| Change detection between two iModel versions | `POST /v1/assets/compare` with `{fromAssetId, toAssetId}` (returns a `CHANGE_DETECTION` asset). Revisions: `GET /v1/assets/{assetId}/tileset-revisions` | `assets:write` (compare); `assets:read` (revisions) | Yes | Experimental |
| Archive or download | `POST /v1/archives`, then `GET /v1/archives/{archiveId}` until `COMPLETE`, then `GET /v1/archives/{archiveId}/download`. Per-asset archive routes are deprecated | `archives:write`, `archives:read` | Yes | Verified (OpenAPI) |
| Export to your S3 or Azure | `POST /v1/assets/{assetId}/exports`; status at `GET .../exports/{exportId}` | `exports:write`, `exports:read` | Yes | Verified (OpenAPI). Needs your own storage credentials |
| Stream URL for an asset | `GET /v1/assets/{assetId}/endpoint` | `assets:read` | No | Verified (OpenAPI) |
| Token management | `/v2/tokens*`. Needs a Cesium ion access token, not OAuth | private | No | Verified (changelog 2026-08-13). Endpoint detail **unverified** |

## Scopes
- **Public** (safe in browser code): `assets:read`, `assets:limited-list`, `geocode`.
- **Private** (backend or CLI only, never shipped to a browser): `assets:list`, `assets:write`, `profile:read`, `labels:read`, `labels:write`, `tokens:read`, `tokens:write`, `archives:read`, `archives:write`, `exports:read`, `exports:write`.
- The default account token has `assets:read` and `geocode`. It cannot write.
- OAuth 2.0 apps can't get `tokens:write`. `tokens:read` is available again as of 2026-08-18.
- The MCP server asks for `assets:list`, `assets:read`, `assets:write`, `labels:read`, `labels:write` at sign-in.

## Pitfalls
- **Upload credentials expire.** The OpenAPI says the S3 credentials last 12 hours. The REST tutorial says "about an hour". Upload promptly and re-request the upload location if it expires.
- **Upload is not done until `onComplete` is POSTed.** An asset stays in `AWAITING_FILES` until that call succeeds.
- **Asset status values:** `AWAITING_FILES`, `NOT_STARTED`, `IN_PROGRESS` (use `percentComplete`), `COMPLETE`, `ERROR`, `DATA_ERROR`. Only `COMPLETE` is usable. `DATA_ERROR` means the source files are bad. `ERROR` is an ion-side failure.
- **Clipping polygon is a suggestion, not a boundary.** Input must be a complete, georeferenced 3D Tiles asset, or the call returns 400. Tune `options` (`resolution`, `gridSize`, `simplificationTolerance`) if the polygon is too wide or too tight. The original asset is unchanged.
- **iModel import needs all three:** an owner role on the iTwin, the same organization as the iTwin, and a linked Bentley account in ion. Missing any of these gives 409 or an auth failure. There is no MCP tool to look up an iModel GUID, so take it from Infrastructure Cloud.
- **BIM element, revision and compare tools only work on assets created with `import_imodel`** (or the iModel upload path). Other 3D Tiles assets return 409 or 400.
- **Element endpoint names differ between MCP and REST.** MCP `list_asset_elements` takes a SQL-style `where`. REST `GET /v1/assets/{id}/elements` does not accept `where`, `page` or `limit`. It takes `filter` and `top`, with `continuationToken` for paging. Don't copy MCP parameter names into REST calls. Some `/assets/{id}/elements/properties` paths without `/v1` are marked `x-beta`.
- **Element search** returns at most 50 items per page. Follow `continuationToken`. Pagination is forward-only.
- **CRS lookup scope is unclear.** The security block says `geocode`, but the scope table says geocoding is "not yet available in the REST API". Test with a real token before relying on it.
- **Compare returns 409** when a report already exists for that pair. Read the existing report id from the message rather than retrying.
- **Element-index endpoints** return 404 when element indexing is not enabled or not requested for the current version, and 503/504 when the index is unavailable. Retry 502/503/504 with backoff. Don't retry 404 or 422.
- **Exports and archives** count against quota. Exports need your own S3 or Azure write credentials, and ion does not return them later. Quota errors return 402.
- **Poll `GET /v1/assets/{id}` to read `status`** for a single asset, rather than scanning the paged list.

## Error handling
- **400:** invalid body or option (check `options` against `sourceType`), or the asset is not eligible (e.g. not georeferenced for clipping).
- **401:** missing, expired or wrong-scope token. Check the scope list above first. Responses contain `{"code":"InvalidCredentials"}` for a bad token.
- **402:** quota exceeded (exports and archives).
- **404:** asset or resource not found, or not accessible to this account.
- **409:** conflict. For import, the request is invalid for this iModel. For compare, a report already exists.
- **422, 502, 503, 504:** element-index problems. Retry only 502, 503, 504, with backoff.

## Verification
- After any write, `GET /v1/assets/{assetId}` returns the expected `name`, `type` and `status`, and reaches `COMPLETE`.
- For an upload, `status` moves from `AWAITING_FILES` to `COMPLETE` within the poll timeout.
- For a clipping polygon, `GET /v1/assets/{id}/endpoint` returns data once `COMPLETE`.
- For an element query, `GET /v1/assets/{id}/elements?top=1` returns at least one item with `id` and `label`.
- For a CRS lookup, the EPSG code you pass resolves in the response's `epsg` field.

## Sources
- Cesium ion OpenAPI v1: https://ion.cesium.com/openapi.yaml (no lifecycle label on core asset, label, archive and export routes; element, compare, revision, snap and tree routes are marked Experimental or `x-beta`.)
- Cesium ion MCP tool reference: https://cesium.com/learn/ion/mcp-tool-reference/
- Automate uploads with the REST API (tutorial): https://cesium.com/learn/ion/ion-upload-rest/
- Importing iModels from Bentley iTwin (tutorial): https://cesium.com/learn/ion/importing-imodels-from-bentley-itwin/
- Not verified in this pass: dashboard screenshots and UI labels, token v2 request schemas, the element-indexing request endpoint, and the BIM/CAD re-upload schema.
