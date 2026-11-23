---
name: itwin-data-ingest
description: Routes user-supplied engineering and geospatial files (DGN, DWG, DXF, RVT, IFC, NWD, GeoJSON, KML, SHP, LAS/point clouds, meshes) into the right Bentley iTwin or Cesium ion pipeline. Covers the iTwin Synchronization API (iModel connectors), Reality Management and Reality Conversion, the iTwin CLI (itp), and the Cesium ion BIM/CAD tilers. Use when a hackathon app must ingest the participant's own data files, choose between iModel sync and 3D Tiles tiling, or set up manifest connections or ingest runs. Do not use for viewer UI, camera or picking code, or for auth-only work.
---

# iTwin Data Ingest

Turns a user-supplied file into something an app can display or query. The first decision is the target: an **iModel** (queryable BIM data, changesets, iTwin apps) or **3D Tiles / imagery** (fast web or CesiumJS display). File type narrows the route. Other skills cover viewer and camera code; this skill covers getting the data in.

## When to use
- The app must ingest participant-supplied DGN, DWG, DXF, RVT, IFC, NWD, RVM, SHP, GeoJSON, KML, LAS, E57, meshes or photogrammetry.
- You must choose between the Synchronization API, Reality Conversion, or a Cesium ion BIM/CAD tiler.
- You must create a manifest connection, run a sync, or re-run after the source file changes.
- You must import an existing iModel into Cesium ion.

## When not to use
- The data is already a public 3D Tiles/ion asset, or it is a plain GeoJSON/KML/CZML file that only needs styling or CRS handling (use the CesiumJS skills).
- The task is only sign-in, scopes or token handling (use auth docs).
- The task is UI layout or design-system work.

## Workflow
1. **Inventory the inputs.** For each file, record format, version, source application, coordinate reference system (CRS) if known, size, and whether it is one file or a multi-file set (references, textures, sidecars). Do not write these details into the repo.
2. **Pick the target.**
   - *Engineering or BIM data the app will query or sync over time* → Synchronization API (iModel). Route by the connector table below.
   - *Display-only BIM/CAD geometry on the web or in CesiumJS* → Cesium ion BIM/CAD tiler (Design Tiler for IFC/glTF/RVT with add-in; BIM/CAD Tiler with Database for RVT/IFC/DGN/DWG/DXF).
   - *Point clouds, meshes, orthophotos or reality captures* → Reality Management upload, then a Reality Conversion job.
   - *iModel already exists in Bentley Infrastructure Cloud* → import it into ion from BIC (owner role required).
3. **Check lifecycle before coding.** See Sources. Synchronization, Reality Management, and Reality Conversion are GA. The Cesium BIM/CAD Tiler with Database is Technology Preview. Re-check the API metadata lifecycle tags before you rely on any endpoint.
4. **Prepare the source.** Confirm the file's connector version range is supported. For interchange formats (ACIS, STEP, IGES, Parasolid, etc.), convert to DGN in MicroStation first; the MicroStation connector only accepts DGN. Mark the spatial root for files that carry CRS data.
5. **Synchronization path.**
   a. Get a pre-authenticated file URL from the storage the user already has (for example Azure Blob or SharePoint, or iTwin Storage). Generate it right before each run.
   b. Create a manifest connection (`POST synchronization/imodels/manifestconnections`).
   c. Add source files if needed (`POST .../manifestconnections/{connectionId}/sourcefiles`).
   d. Start a run (`POST .../manifestconnections/{connectionId}/runs`) with the access URLs.
   e. Poll the run (`GET .../runs/{runId}`) until it finishes.
   f. Read the diagnostic report (`GET synchronization/reports?iModelId=...&runId=...`).
   g. For updates, run the same connection again. Unchanged sources produce no changesets.
   Choose the auth mode per app: a user-facing app uses the connection owner's refresh token (from Get Authorization Information); a backend or script uses a Service application and sets `authenticationType: "Service"` on the connection.
6. **Tiling path (ion).** Upload the file in the ion dashboard or REST API and select BIM/CAD (3D Tiles) or the Database variant. Wait for the asset to reach COMPLETE. Set the location with the CRS in the file, the location editor, or the REST API.
7. **Reality path.** Upload the reality data through Reality Management, then submit a Reality Conversion job. Subscribe to `realityConversion.jobCompleted.v2` via Webhooks if you need push notification. Use `@itwin/reality-capture` (Active), not the deprecated `@itwin/reality-data-client`.
8. **Tooling.** Install the iTwin CLI from its GitHub releases, then run `itp auth login` and `itp user me` to confirm access. Use `itp --help` to find the iModel and synchronization commands in your installed version; the command names were not verified here.
9. **Record provenance.** Keep a small note in the app (not a repo file) of each source file, its CRS, the connection or asset ID, and the run or job ID.

### Connector routing (Synchronization)
| Source | Connector | Notes |
|---|---|---|
| DGN, i.dgn, 3DS, CGM, SVG (MicroStation) | MicroStation (MSTN) | Versions from CONNECT Update 4 |
| DWG, DXF | DWG (AutoCAD) | AutoCAD 2015–2025 |
| RVT | REVIT | Revit 2015–2024 |
| NWD, NWC | NWD (Navisworks) | Navisworks 2013–2024 |
| RVM | RVM | |
| IFC | IFC | IFC2x3, IFC4, IFC4.3 |
| GeoJSON, KML, SHP, GeoDB | GEOSPATIAL | ArcGIS 10.6+ for feature services |
| Interchange formats (ACIS, STEP, IGES, etc.) | MicroStation (via DGN) | Convert to DGN first |

### Tiler routing (Cesium ion)
| Source | Design Tiler | BIM/CAD Tiler with Database (Tech Preview) |
|---|---|---|
| IFC | yes | yes |
| RVT | yes, needs Cesium for ion Revit add-in | yes, no local Revit needed |
| DGN, DWG, DXF | no | yes (only option) |
| glTF/GLB | yes (element metadata via EXT_structural_metadata) | no |

## Pitfalls
- **Lifecycle:** The BIM/CAD Tiler with Database is Technology Preview; its APIs may change. Say so in the app and avoid building the only demo path on it without a fallback.
- **Run status is asynchronous.** A run can return before processing finishes. Poll and check the diagnostic report; an empty result is not a success.
- **One run per connection.** Do not start a second run while one is active.
- **Expired URLs.** Pre-authenticated file URLs expire. Generate them just before each run, not once at setup.
- **Duplicate source files.** Adding a file already mapped to the iModel returns 409 `FileMappingToTheIModelAlreadyExists`. Update the existing source file instead.
- **Spatial root missing.** Without a spatial root, the iModel can be placed incorrectly. Mark it, and check the location visually against a known point.
- **Version drift.** Connector support is tied to specific application versions. Check the version column before promising a format.
- **Revit on ion.** The Design Tiler needs the Revit add-in. Use the Database tiler when no local Revit install is available.
- **Interchange formats.** Uploading ACIS/STEP/IGES directly to the MicroStation connector will fail; convert to DGN first.
- **Secrets.** Never embed Service client secrets or refresh tokens in browser or mobile code. Keep them in server-side environment variables. Do not commit real IDs, tokens or SAS URLs.
- **Deprecated client.** `@itwin/reality-data-client` is deprecated; use `@itwin/reality-capture`.
- **Unverified:** LAS/E57 point-cloud input formats for Reality Conversion were not verified. Check the job input schema in the API metadata before you promise support. The exact run-status enum values were not verified; read them from a live response.

## Verification
- **Sync:** the run reaches a terminal state, the diagnostic report lists no blocking errors, and a changeset exists for the iModel. Query an element you know is in the file and confirm its property values.
- **Second sync:** run the same connection again without changing the file. Expect no new changeset.
- **Ion:** the asset status is COMPLETE, and the tileset loads in a viewer with bounds that match the known location of the source model.
- **Reality:** the conversion job completes, and the output loads in the viewer.
- **Tooling:** `itp user me` returns the expected user.
- Report what you ran. Do not claim a check passed unless you executed it.

## Sources
- [Synchronization API overview](https://developer.bentley.com/apis/synchronization/overview/). Status GA (tag `general-availability`, API metadata). Read: manifest connection workflow, run and report endpoints, backend Service auth.
- [Synchronization supported formats](https://developer.bentley.com/apis/synchronization/supported-formats/). Status GA. Read: connector and version table.
- [Synchronization API metadata](https://api.bentley.com/api-metadata/v2/apis/synchronization/operations). Status GA. Read: sourcefile operation, 409 and 422 responses, `itwin-platform` scope.
- [Reality Conversion API](https://developer.bentley.com/apis/reality-conversion/overview/). Status GA (tags `general-availability`, `reality-modeling`). Read: job model and webhook event.
- [Reality Management overview](https://developer.bentley.com/apis/reality-management/overview/). Read: reality data model and client packages.
- [iTwin/reality-capture](https://github.com/iTwin/reality-capture). Read: package status table (`@itwin/reality-capture` Active; `@itwin/reality-data-client` Deprecated).
- [iTwin CLI (itp)](https://github.com/iTwin/itwin-cli). Read: install via releases, `itp auth login`, `itp user me`. Lifecycle not stated.
- [Cesium: Tiler data formats](https://cesium.com/learn/3d-tiling/tiler-data-formats/). Read: BIM/CAD format list.
- [Cesium: BIM/CAD Tiler Selection Guide](https://cesium.com/learn/bim-cad/tiling-bim-cad-models/bim-cad-tiler-selection-guide/). Status: Database tiler is Technology Preview. Read: tiler choice and format tables.
- [Cesium: Design Tiler](https://cesium.com/learn/bim-cad/tiling-bim-cad-models/using-design-tiler/). Read: Design Tiler formats, geolocation options. Note: this page lists Revit as add-in only, and the selection guide is newer.
- [Cesium: Importing iModels from Bentley Infrastructure Cloud](https://cesium.com/learn/bim-cad/importing-from-bentley-infrastructure-cloud/). Read: owner requirement, Database tiler path.
