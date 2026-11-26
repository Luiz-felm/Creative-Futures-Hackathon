---
name: cesium-ion-assets-and-mcp
description: Finds, inspects, uploads and tiles Cesium ion assets, and connects AI clients to the hosted Cesium ion MCP server (search_assets, get_asset, wait_for_asset, launch_ion_asset_importer, import_imodel). Covers ion OAuth 2.0 with PKCE for user sign-in and safe recovery of non-idempotent asset creation. Use when a feature lists, searches, uploads or waits on Cesium ion assets, signs users into their own ion account, imports a Bentley iModel into ion, or asks an AI assistant to manage ion data through MCP. Not for token storage or rotation, viewer setup, or 3D Tiles styling.
---

# Cesium ion Assets and MCP

Cesium ion turns source data into **assets** (3D Tiles, imagery, or terrain) that apps stream by asset ID. Work with them in one of two ways: the REST API from your app code (with an OAuth or access token), or the hosted Cesium ion MCP server, which lets an AI client search, upload and monitor assets for you. Choose the path by who acts: a developer's coding agent, an agent embedded in your app, or your app's own runtime code.

## When to use
- Listing, searching or reading metadata for ion assets (including tileset bounding volumes).
- Uploading local source data to ion and waiting until tiling finishes.
- Connecting an MCP client (VS Code Copilot, Claude, Codex, Cursor) to an ion account.
- Importing a Bentley iModel into ion as a 3D Tiles asset.
- Letting end users sign into their own ion account with OAuth.

## When not to use
- Storing, scoping, restricting or rotating an access token: use `cesium-ion-token-hygiene`.
- Wiring the default token into a viewer or loading an `IonResource` for display: use CesiumJS viewer setup.
- Styling, picking or clipping 3D Tiles features, or camera work.
- Non-ion data sources (plain URLs, Google Photorealistic Tiles, local files that never reach ion).

## Workflow
1. **Pick the path.** Use MCP for interactive discovery, developer-side asset work, and iModel imports. Use the REST API in app code for runtime catalogs and user-authorized uploads. Do not make an app's runtime depend on a developer's MCP session.
2. **Connect MCP.** The server URL is `https://mcp.ion.cesium.com` (Streamable HTTP with OAuth). This workspace pre-configures it as `cesiumIon` in root `.mcp.json` for GitHub Copilot (VS Code and Copilot CLI): trust the workspace, open **Chat: Open Customizations → MCP Servers** (or run `MCP: List Servers`), start/authenticate `cesiumIon`, and approve the OAuth consent screen on `ion.cesium.com`. For global setup or other clients, run `MCP: Add Server...` → HTTP → `https://mcp.ion.cesium.com` (or `copilot mcp add --transport http cesiumIon https://mcp.ion.cesium.com`). Uploads need an MCP Apps-capable client.
3. **Find assets.** `search_assets` needs a `search` string and optionally `type` (`3DTILES`, `GLTF`, `IMAGERY`, `TERRAIN`, `KML`, `CZML`, `GEOJSON`) and `status`. Use `list_assets` to page through everything. Use `get_asset` for metadata and `get_tileset` for a 3DTILES bounding volume. In app code, load the asset by ID with `IonResource.fromAssetId(<ASSET_ID>)`.
4. **Upload through MCP.** Call `launch_ion_asset_importer` with `name`, `type` (`3DTILES`, `IMAGERY` or `TERRAIN`), `sourceType` and an optional `description`. Files are chosen in the importer panel and never reach the model. After the panel reports completion, call `wait_for_asset`, which defaults to a 1800 s timeout and a 10 s poll interval. Do not call `presign_uploads` or `finalize_upload`; they are internal to the panel.
5. **Upload through REST.** (a) `POST https://api.cesium.com/v1/assets` with `name`, `description`, `type` and `options.sourceType`. (b) The response contains `assetMetadata`, `uploadLocation` (temporary S3 credentials, about one hour) and `onComplete` (`url` and `fields`). (c) Upload the bytes to `uploadLocation` with an S3 client. (d) POST `onComplete.fields` to `onComplete.url`. (e) Poll `GET /v1/assets/{id}` until `COMPLETE`.
6. **Import an iModel.** The caller needs the iModel GUID, because no MCP tool looks it up. The ion account must have a linked Bentley account, be an owner of the iTwin, and belong to the same organization as that iTwin. Call `import_imodel` with `iModelId` and `name`, then `wait_for_asset`. Only assets created this way support the element tools (`list_asset_elements`, `get_asset_element`, `search_elements`) and `compare_assets` / `list_tileset_revisions`.
7. **Sign users into ion (app code).** Use Authorization Code with PKCE S256 through `https://ion.cesium.com/oauth`. Request only the scopes the feature needs (`assets:list`, `assets:read`, and `assets:write` only for uploads). Generate a random `state` and reject a mismatch. Exchange the code at `https://api.cesium.com/oauth/token` with `code_verifier`, the same `redirect_uri`, and `grant_type=authorization_code`. Access tokens expire (the docs example shows about 30 days), so use the `refresh_token` grant for renewal. For `client_id`, use a dashboard numeric ID, a CIMD metadata URL, or a DCR `dcr:` ID. DCR is `POST https://api.cesium.com/oauth/register` and returns the same ID for the same name and redirect URIs.
8. **Recover uncertain creates.** Before `POST /v1/assets`, persist a unique marker (for example in `description`) and the operation state. On timeout, 5xx, or a malformed response, record the result as `unknown` and do not re-POST. Reconcile by paging `GET /v1/assets` and matching the exact stored marker. If the scan is incomplete or nothing matches, keep `unknown` and ask the user before creating again.

### MCP tool map (from the official Tool Reference)

| Group | Tools | Behavior |
|---|---|---|
| Assets, read | `list_assets`, `search_assets`, `get_asset`, `get_tileset`, `wait_for_asset` | Read-only |
| Assets, write | `modify_asset`, `launch_ion_asset_importer`, `import_imodel`, `create_label`, `modify_label`, `add_asset_labels`, `compare_assets` | Write |
| Destructive | `delete_asset`, `delete_label`, `remove_asset_labels`, `delete_compare_assets_job` | Client asks for confirmation |
| BIM elements (`import_imodel` assets only) | `list_asset_elements`, `get_asset_element`, `search_elements`, `list_tileset_revisions` | Read-only |
| Internal, never call | `presign_uploads`, `finalize_upload` | Used only by the importer panel |

Labels are `list_labels` (read-only). `search_elements` takes Lucene syntax; `list_asset_elements` takes a SQL-style `where`.

## Pitfalls
- **Marker double prefix (verified in NY_Hackathon):** `saveOperations.ts` stores `viewer-submit-<uuid>` as the description, but `reconciliation.ts` prepends `viewer-submit-` again, so an exact match never succeeds. Store the marker once and compare the exact stored string.
- **Incomplete scans are not absence.** NY caps reconciliation at 50 pages or 5,000 assets. Report "not proven", never "not created".
- **Upload credentials expire in about an hour.** After a lost response, do not reuse old credentials. Reconcile first.
- **`ERROR` and `DATA_ERROR` differ.** `DATA_ERROR` means the source files are bad. `ERROR` is a service-side failure that should go to Cesium support. `wait_for_asset` timing out is not a failure; check again later.
- **Destructive tools.** `delete_asset`, `delete_label`, `remove_asset_labels` and `delete_compare_assets_job` prompt for confirmation. Deleting an asset breaks every app that streams it, so require explicit user intent.
- **Scopes differ by surface.** The OAuth docs list `assets:list`, `assets:read` and `assets:write`. The MCP Tool Reference also requests `labels:read` and `labels:write`. Do not copy MCP scopes into an app that does not need labels.
- **MCP is account-wide.** The server acts on any asset the signed-in account can reach, including team assets. Use a non-production account for testing.
- **Lifecycle:** the MCP server was announced on 2026-10-12 as a "first release". Check current status with Cesium before relying on it. The BIM/CAD element and change-detection tools are newer; confirm availability.
- **Unverified:** the `uploadLocation.endpoint` field used in the REST tutorial code is absent from its sample response. Check the POST `/v1/assets` reference before relying on it. Idempotency of `POST /v1/assets` is not documented, so treat it as non-idempotent. The REST API reference did not render during verification.

## Verification
- **MCP smoke test:** ask the client "List my Cesium ion assets". Expect a list with IDs and statuses. Then run `search_assets` with a known name and `get_asset` on the result, and confirm `status` is `COMPLETE` for a tiled asset.
- **REST smoke test:** `GET https://api.cesium.com/v1/assets/<ASSET_ID>` with a bearer token returns 200 and a status. Do not log the token.
- **Upload recovery test:** simulate a lost create response in a test double. Reconciliation must find exactly one asset by marker, and a repeated run must create no second asset.
- **PKCE check:** `state` mismatch and a missing `code_verifier` must both fail before any token request.

## Sources
- Cesium ion MCP overview (GA status not stated; first release): https://cesium.com/learn/ion/mcp/
- MCP Tool Reference (tool names, parameters, scopes): https://cesium.com/learn/ion/mcp-tool-reference/
- Connect Your AI Client (server URL, VS Code steps): https://cesium.com/learn/ion/connect-your-ai-client/
- Importing iModels from Bentley iTwin (permissions, `import_imodel`): https://cesium.com/learn/ion/importing-imodels-from-bentley-itwin/
- Launch announcement, 2026-10-12: https://cesium.com/blog/2026/10/12/introducing-the-cesium-ion-mcp-server/
- Cesium ion OAuth 2.0 (CIMD, DCR, PKCE, refresh): https://cesium.com/learn/ion/ion-oauth2/
- REST upload tutorial (create, S3 upload, uploadComplete, status): https://cesium.com/learn/ion/ion-upload-rest/
- IonResource reference (CesiumJS 1.147): https://cesium.com/learn/cesiumjs/ref-doc/IonResource.html
- NY_Hackathon local evidence: `src/providers/ion/auth.ts`, `saveOperations.ts`, `reconciliation.ts`, `FEATURES.md`
