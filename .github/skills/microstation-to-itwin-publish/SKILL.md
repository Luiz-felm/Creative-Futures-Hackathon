---
name: microstation-to-itwin-publish
description: Publishes a MicroStation DGN design file into a Bentley iTwin iModel through the Synchronization API (or the iTwin CLI) and then produces a streamable OGC 3D Tiles URL via Mesh Export for display in CesiumJS. Use when a feature needs a DGN or MicroStation result shown in an iTwin or Cesium app, when DGN files must be synchronized into an iModel, or when a Mesh Export tileset must be loaded from a synced iModel. Not for editing DGN files, MCP setup, or sample-data-only work.
---

# MicroStation DGN to iTwin Publish

Turns a DGN design file into an iModel by synchronization, then exposes the iModel as 3D Tiles through Mesh Export so a CesiumJS viewer can stream it. The end-to-end route (DGN → iModel → Mesh Export → Cesium) has **not been validated by the organizer**. Each API step below was checked against developer.bentley.com or the iTwin CLI repo, but the chaining and the CLI flags were not run end to end. Organizer validation is required before relying on it.

## When to use
- A DGN (or a result exported from MicroStation) must appear in an iTwin viewer or a CesiumJS scene.
- You need to create or update an iModel from DGN files via iTwin Synchronization.
- You need a `tileset.json` URL for an iModel's geometry.

## When not to use
- The participant has no DGN and no MicroStation: use the no-MicroStation fallback (sample iModel or 3D Tiles).
- The source is already a Cesium ion asset or a 3D Tiles tileset: load it directly with the 3D Tiles skill.
- Editing or saving DGN files through MicroStation MCP: out of scope here.

## Workflow
1. **Check lifecycle first.** Mesh Export is **Technical Preview** ("do not use in production"). Confirm the status of the Synchronization pages you use before the demo.
2. **Get a token.** Use a service application with client credentials against `https://ims.bentley.com/connect/token`, scope `itwin-platform`, `grant_type=client_credentials`. Read `CLIENT_ID` and `CLIENT_SECRET` from environment variables only.
3. **Make an iModel** in the target iTwin (`POST https://api.bentley.com/imodels` with `iTwinId` and a unique `name`), or reuse one. Optionally set `extent` (southWest/northEast lat-long) so the iModel is placed on the globe; without it the DGN may render far from the expected location.
4. **Synchronize the DGN.** Choose one route:
   - **Storage route (simplest for files you own):** upload the DGN to iTwin Storage, create a storage connection (`POST /synchronization/imodels/storageconnections`, `connectorType` `MSTN` for DGN), then run it (`POST /synchronization/imodels/storageconnections/{connectionId}/run`).
   - **Manifest route (files in your own blob or SharePoint):** create a manifest connection, then run it with pre-authenticated file URLs (`POST /synchronization/imodels/manifestconnections/{connectionId}/runs`).
   - **CLI route:** `itp auth login`, then `itp imodel populate --imodel-id <IMODEL_ID> --file "<file.dgn>" --connector-type "MSTN"`. Flags come from the CLI docs (unverified against the installed version; run `itp imodel populate --help`).
5. **Poll the run** until it finishes: `GET .../manifestconnections/{connectionId}/runs/{runId}` (manifest) or the storage-connection run GET. Runs are asynchronous: a `202` with a `Location` header means accepted, not done. Treat `state: "Completed"` plus `result` as the outcome, and poll with a delay (for example 10–30 s) rather than in a tight loop. `PartialSuccess` or `Error` means read the run's synchronization report (`synchronization/reports?iModelId=...&runId=...`) before continuing.
6. **Manifest payload (if used).** Each source file needs an `id`, `name`, `action` (`bridge` for a new or changed file), a pre-authenticated `url`, and `connectorType` (`MSTN` for DGN). Reuse the same `id` on later runs so the file is updated rather than duplicated.
7. **Wait for auto-generated 3D Tiles.** Mesh Export generates tiles automatically after iModel changes. Call `GET https://api.bentley.com/mesh-export/?iModelId=<IMODEL_ID>&exportType=3DTiles` with header `Prefer: return=representation`. If the list is empty, retry after 10–30 s.
8. **Read the export.** Pick the entry with `status: "Complete"` and read `_links.mesh.href`. Mark `Invalid` as a failure and show the error to the user.
9. **Build the tileset URL.** Split `_links.mesh.href` at `?` into base and query. The tileset is `{base}/tileset.json?{query}`. Keep the SAS query intact. The link expires after one hour, so refresh it before long sessions.
10. **Load in CesiumJS.** Use `await Cesium.Cesium3DTileset.fromUrl(tilesetUrl)` and add the result to `viewer.scene.primitives`. Then `viewer.zoomTo(tileset)` for framing. Follow the 3D Tiles skill for styling and picking.
11. **Refresh on expiry.** When the SAS link lapses, repeat steps 7–9 rather than caching the URL across sessions.

## Pitfalls
- **Mesh Export is Technical Preview.** Label the demo as such.
- **Tiles are not always ready.** The first generation after a change can be slow; the list may be empty at first.
- **Do not drop the SAS query.** Appending `tileset.json` to the base alone returns 403 or 404 for the tiles.
- **Export type conflict.** The Mesh Export Get Exports docs use `exportType=3DTiles` and describe auto-generation (no create call). A CLI doc mentions a `CESIUM` export type and a "Start Export" call that the Get Exports page does not describe. Use `3DTiles` and treat the Start Export path as unverified.
- **Mesh Export auto-generation is not instant.** The first tile build for an iModel is slower than later ones; tell the user.
- **Service connections need `authenticationType: "Service"`** when a backend runs them; user-context connections need a user token and may need the owner's refresh token.
- **Only one active run per iModel.** A 303 means an existing run is active; a 409 means a concurrent create. Poll the existing run instead of retrying blindly.
- **Use a spatial root.** A DGN without geographic reference can render far from the globe. Check the iTwin geolocation (iTwin Spatial Alignment guide) before publishing.
- **Connector choice.** For DGN use `MSTN`. Other DGN connectors (CIVIL, OBD, PROSTRUCTURES) apply to specific MicroStation products.
- **Files exported "via dgn"** (for example IFC, SKP, STEP) must first be saved as DGN in MicroStation; the MSTN connector only reads DGN.
- **Never commit** client secrets, SAS URLs, or the CLI's stored login.

## Verification
- Run `GET .../runs/{runId}` and confirm `state` is `Completed` with a `result` of `Success` (or `PartialSuccess` with a reviewed report).
- Call the Mesh Export list with `iModelId` and confirm one entry has `status: "Complete"` and an `_links.mesh.href`.
- Fetch the built `tileset.json` URL and expect HTTP 200 with JSON containing `"asset"`.
- Smoke-test the API calls with a bearer token: `GET https://api.bentley.com/imodels?iTwinId=<ITWIN_ID>` should list the target iModel (`Accept: application/vnd.bentley.itwin-platform.v1+json`).
- Confirm the CLI with `itp user me` after `itp auth login` before running populate.
- In the app, the geometry should appear at the expected location with the console free of tileset load errors.

## Sources
- Mesh Export overview (Technical Preview notice on Get Exports; 3D Tiles and CDN description): https://developer.bentley.com/apis/mesh-export/overview/ and https://developer.bentley.com/apis/mesh-export/operations/get-exports/ — **Technical Preview**
- Synchronization overview (connectors, runs, auth types): https://developer.bentley.com/apis/synchronization/overview/ — lifecycle not shown on the pages read; check before use
- Create ManifestConnection Run: https://developer.bentley.com/apis/synchronization/operations/create-manifest-connection-run/
- Get ManifestConnection Run: https://developer.bentley.com/apis/synchronization/operations/get-manifest-connection-run/
- Create StorageConnection: https://developer.bentley.com/apis/synchronization/operations/create-storage-connection/
- Create StorageConnection Run: https://developer.bentley.com/apis/synchronization/operations/run-storage-connection/
- Supported formats (MSTN connector): https://developer.bentley.com/apis/synchronization/supported-formats/
- iTwin CLI README and populate docs: https://github.com/iTwin/itwin-cli and https://raw.githubusercontent.com/iTwin/itwin-cli/main/docs/command-workflows/imodel-populate.md
- CesiumJS `Cesium3DTileset.fromUrl`: https://cesium.com/learn/cesiumjs/ref-doc/Cesium3DTileset.html

**Unverified (organizer must validate):** the full DGN → iModel → Mesh Export → Cesium chain; CLI `itp imodel populate` flags; the CESIUM "Start Export" path; spatial placement of synced DGNs.
