---
name: itwin-reality-data-to-cesium
description: Lists iTwin Reality Data (point clouds, photogrammetry meshes, Gaussian splats, orthophotos, GeoJSON, KML) through the Bentley Reality Management API, gets a read-access container URL, and loads the content into CesiumJS as a 3D Tiles tileset or a GeoJSON/KML data source. Use when a feature must show iTwin reality data, a reality model, a point cloud, a splat, or GeoJSON/KML from an iTwin in a Cesium app, or when choosing whether a reality data type can be loaded directly or must be converted first. Not for iModel mesh export or general Cesium viewer setup.
---

# iTwin Reality Data to CesiumJS

Reality Data is a versioned container of files (a 3D Tiles tileset, point cloud, mesh, image set, or vector file) bound to an iTwin. The Reality Management API returns metadata and a short-lived Azure Blob container URL with read access. Your app reads the root document from that container and passes it to CesiumJS. Decide per `type` whether CesiumJS can load it directly, or whether it needs conversion first.

## When to use
- The feature lists or displays an iTwin's reality data (reality models, point clouds, splats, orthophotos, GeoJSON, KML).
- You need the `readaccess` container URL to stream files from Reality Data into a Cesium scene.
- You must decide whether a reality data type is loadable in CesiumJS or needs conversion.

## When not to use
- Exporting an iModel as 3D Tiles (Mesh Export). That is a separate flow.
- Ingesting raw user files (DGN, IFC, RVT, LAS) into iTwin. Use the data-ingest flow.
- Generic CesiumJS viewer, camera, or picking setup. Use the official `cesiumjs-*` skills.
- Google Photorealistic 3D Tiles or Cesium ion assets (no Reality Data container involved).

## Workflow
1. **Get an access token** with the `itwin-platform` scope (OAuth2). Store client IDs and secrets in env vars, never in code. The caller must be an Organization Administrator for the iTwin's owning org, or have the `realitydata_use` permission on the iTwin.
2. **List reality data for the iTwin**: `GET https://api.bentley.com/reality-management/reality-data/?iTwinId=<ITWIN_ID>`. Optional filters include `types` and `$top`/`continuationToken` for paging. Send `Authorization: Bearer <TOKEN>` and `Accept: application/vnd.bentley.itwin-platform.v1+json`.
3. **Read the metadata** for the chosen item: `GET https://api.bentley.com/reality-management/reality-data/{id}?iTwinId=<ITWIN_ID>`. Use `type`, `classification`, `rootDocument`, `extent`, and `crs`. `rootDocument` is the path of the file to load, relative to the container root (for example `Tileset/tileset.json`).
4. **Get the container link**: `GET https://api.bentley.com/reality-management/reality-data/{id}/readaccess?iTwinId=<ITWIN_ID>`. The response has `type: "AzureBlobSasUrl"`, `access: "Read"`, and `_links.containerUrl.href`. Pass `iTwinId` whenever you have it; the service uses it to pick permissions.
5. **Build the file URL** by inserting `rootDocument` between the container path and the SAS query string (the `?sv=...&sig=...` part). Do not append the path after the query. Verify the result by fetching it once (HTTP 200) before handing it to Cesium.
6. **Load by type** (use the table below):
   - 3D Tiles family (`Cesium3DTiles`, `PNTS`, `GS_3DT`, `GS_PLY`/`GS_SPZ` through a tileset): `await Cesium.Cesium3DTileset.fromUrl(url)`, then `viewer.scene.primitives.add(tileset)`.
   - Vector (`GeoJSON`, `KML`): `Cesium.GeoJsonDataSource.load(url, options)` or `Cesium.KmlDataSource.load(url, options)`, then `viewer.dataSources.add(...)`. KML and KMZ both go through `KmlDataSource`.
   - Everything else: convert first (see Pitfalls), or show metadata only.
7. **Position the camera** from `extent` (southWest/northEast) or from `tileset.boundingSphere` when the extent is missing. Use `viewer.zoomTo(tileset)` or `viewer.camera.flyTo`.
8. **Refresh on expiry**. Treat the SAS URL as short-lived and re-request `readaccess` when a fetch returns 403 or the SAS expiry (`se=`) has passed. Do not store it long-term.

## Type support (decision table)

Types from the Reality Management type table. "iTwin.js Ready" means iTwin's own viewer can show them.

| `type` | Display name | Direct in CesiumJS? | Action |
|---|---|---|---|
| `Cesium3DTiles` | OGC 3D Tiles | Yes | `fromUrl` on `rootDocument` (a `.json` tileset) |
| `PNTS` | OGC 3D Tiles point cloud | Yes | Same as 3D Tiles |
| `RealityMesh3DTiles` | Web-ready 3D scalable mesh | Yes | Same as 3D Tiles |
| `Terrain3DTiles` | Web-ready terrain mesh | Unverified as a tileset in Cesium | Load as a tileset and check it renders; do not assume terrain support |
| `GS_3DT` | Gaussian splat OGC 3D Tiles | Yes, experimental | Check Cesium's splat status first |
| `GS_SPZ`, `GS_PLY` | Gaussian splat files | Unverified as direct loads | Use a 3D Tiles splat tileset |
| `GeoJSON` | GeoJSON | Yes | `GeoJsonDataSource.load` |
| `KML` | Google Earth KML | Yes | `KmlDataSource.load` |
| `OPC`, `3MX`, `3SM`, `S3C`, `OSGB`, `SLPK`, `LAS`, `LAZ`, `E57`, `PointCloud`, `PLY`, `DGN`, `FBX`, `OBJ`, `Orthophoto`, `OrthophotoDSM`, `DSM` | Various | No (not verified in Cesium) | Convert to 3D Tiles or PNTS, or show metadata only |

## Pitfalls
- **`readaccess` is not an API result you can cache.** It returns a SAS container link. Re-request it when it expires.
- **Wrong URL composition.** `rootDocument` goes before the `?sas` query string. A path appended after the query returns an error or a 404.
- **`Accept` header matters.** Send `application/vnd.bentley.itwin-platform.v1+json` on Reality Management calls.
- **Permission errors.** `403 InsufficientPermissions` means the caller lacks `realitydata_use` on the iTwin (or is not an org admin). Pass the correct `iTwinId`.
- **Size may lag.** The `size` field can be stale after an upload. Do not use it to decide whether data is present.
- **Reality Conversion v1 is deprecated** and reaches end of life on March 31, 2027. Check the current conversion API version before building on it (v2 docs URL unverified).
- **Experimental Cesium paths.** CesiumJS Gaussian splat support for SPZ uses draft glTF extensions and is experimental. The 1.147 API reference says it may change without the normal deprecation policy. Check the Cesium release notes for your version.
- **Lifecycle.** The Reality Management API pages do not show a GA/Preview label in what was fetched (status unverified). Check the lifecycle status in the developer portal before relying on it.
- **UE note.** The iTwin Unreal plugin's docs say Reality Data loads through Blueprints only and has no GUI. Its external tileset actor (`Cesium3DTileset`) takes a URL or ion asset. The same root-document URL logic applies there.
- **Coordinates.** `crs` is informational and does not reproject data. Check `extent` and the tileset `root.transform` before assuming it lands in the right place.

## Verification
- Call `readaccess` for one item and confirm `_links.containerUrl.href` is present.
- `fetch` the composed `rootDocument` URL: expect 200 and JSON for a tileset.
- After `fromUrl`, confirm `tileset.boundingSphere` is defined and the camera can zoom to it. For vector data, confirm `dataSource.entities.values.length > 0`.
- Log the `type` and whether it was loaded directly or skipped. Missing conversions must show a clear message, not a blank scene.

## Sources
- Retrieve read access to reality data container (GET `/reality-management/reality-data/{id}/readaccess`), lifecycle not shown: https://developer.bentley.com/apis/reality-management/operations/get-read-access-to-reality-data-container/
- Reality Data Properties (types table, classification, rootDocument, crs): https://developer.bentley.com/apis/reality-management/rm-rd-details/
- Reality Management reference (list and metadata routes, `types` filter): https://developer.bentley.com/apis/reality-management/operations/
- Reality Management overview (`@itwin/reality-data-client`): https://developer.bentley.com/apis/reality-management/overview/
- Get reality data metadata (GET `/reality-management/reality-data/{id}?iTwinId`): https://developer.bentley.com/apis/reality-management/operations/get-reality-data-details/
- Reality Conversion (DEPRECATED v1, EOL 2027-03-31): https://developer.bentley.com/apis/realityconversion/
- iTwin Unreal plugin, installation and use (Reality Data via Blueprints only): https://github.com/iTwin/itwin-unreal-plugin/tree/main/Documentation/InstallationAndUse
- CesiumJS `Cesium3DTileset` reference, CesiumJS 1.147 (Gaussian splat SPZ marked experimental): https://cesium.com/learn/cesiumjs/ref-doc/Cesium3DTileset.html
- CesiumJS `GeoJsonDataSource` reference: https://cesium.com/learn/cesiumjs/ref-doc/GeoJsonDataSource.html
- CesiumJS `KmlDataSource` reference: https://cesium.com/learn/cesiumjs/ref-doc/KmlDataSource.html
- Cesium tutorial, 3D Gaussian splat tilesets with LODs: https://cesium.com/learn/cesiumjs-learn/3d-guassian-splat-tilesets-lods/

## Unverified items
- Exact `types` filter value format for the list endpoint (comma-separated assumed; check the reference).
- SAS validity window for `readaccess` links (check the response expiry on a live call).
- Reality Conversion v2 endpoints and supported input formats (check the current docs).
- Which non-3D-Tiles types CesiumJS can load directly (assumed no; verify per type before relying on it).
