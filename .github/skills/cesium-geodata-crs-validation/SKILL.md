---
name: cesium-geodata-crs-validation
description: Validates and prepares external geodata (GeoJSON, KML, CZML, Shapefile-derived layers) before it is shown in CesiumJS. Detects each layer's source CRS, reprojects projected data to EPSG:4326 longitude/latitude with PROJ, checks ring closure, winding and geometry validity, and records per-layer provenance. Use when a feature loads GeoJSON, KML or CZML whose coordinate reference system, axis order or geometry validity is unknown, or when a layer must be traceable to its source file. Not for styling, clustering, camera framing or time-dynamic entity APIs (use the cesiumjs-entities and cesiumjs-time-properties skills).
---

# Cesium Geodata CRS and Geometry Validation

Most "the layer is in the wrong place" or "the polygon vanished" bugs come from data, not rendering. Before any geodata reaches Cesium, detect its CRS, convert it to WGS 84 longitude/latitude, check its geometry, and record where each layer came from. Do this in a build or server step, not in the browser, unless the data is already known to be WGS 84.

## When to use
- Input is GeoJSON, KML/KMZ, CZML, or data converted from Shapefile, GeoPackage, or a municipal portal, and its CRS is not stated or is not EPSG:4326.
- Coordinates look like meters (values in the hundreds of thousands) instead of degrees.
- Polygons render inverted, drop out, or fail point-in-polygon checks.
- A layer must be reproducible and auditable (source, CRS, transform, counts).

## When not to use
- Styling, clustering, labels, or framing the camera: use `cesiumjs-entities` and `cesiumjs-camera`.
- Time-dynamic CZML properties and sampled positions: use `cesiumjs-time-properties`.
- Data already in EPSG:4326 from a trusted, documented source. Still run the quick checks in Verification.
- Pure 3D Tiles or imagery georeferencing (these have their own tile or ion metadata).

## Workflow
1. **Inventory each layer.** Record the file or URL, format, feature count, and any `.prj`, `crs`, or metadata that states a CRS.
2. **Decide the source CRS by format, not by guessing.**
   - GeoJSON (RFC 7946): coordinates are WGS 84 longitude, latitude (decimal degrees), with optional height in meters. Alternative CRSs were removed from the spec, so a top-level `crs` member is legacy and must be checked, not trusted.
   - KML: coordinates are WGS 84 `lon,lat[,alt]`, in that order, with no CRS choice.
   - CZML: `cartographicDegrees` and `cartographicRadians` are WGS 84 `[lon, lat, height]`. `cartesian` values are meters in the `referenceFrame` (`FIXED` by default, or `INERTIAL`), so they are not a geographic CRS.
   - Shapefile: read the `.prj` WKT for the CRS. Some `.prj` files are not UTF-8; the DS pipeline decodes them as `cp1252`.
   - Anything else, or a GeoJSON file with a `crs` member or coordinates such as `2611000, 1267500`: treat the CRS as unknown and resolve it from the source documentation before continuing.
3. **Sanity-check magnitudes.** Longitudes must be in [-180, 180] and latitudes in [-90, 90]. Values outside those ranges mean projected or swapped data. Stop and fix the CRS rather than clamping values.
4. **Reproject projected data to EPSG:4326 in a build step.** Use PROJ through `pyproj`:
   ```python
   from pyproj import CRS, Transformer
   src = CRS.from_wkt(prj_text)          # or CRS.from_user_input("EPSG:2056")
   to_wgs84 = Transformer.from_crs(src, "EPSG:4326", always_xy=True)
   ```
   - `always_xy=True` makes the transform take and return `(x, y)` = `(east, north)` and `(lon, lat)`. EPSG:4326's authority axis order is latitude first, so omitting this flag swaps coordinates silently. (The DS code uses this flag; PROJ axis semantics are not re-verified here.)
   - Transform every vertex (for example with `shapely.ops.transform`), not just a bounding box. Re-check the result against Step 3.
   - Do not hand-roll projection formulas or approximate with local-meter offsets for data that has a known CRS.
5. **Check geometry.** For each Polygon and MultiPolygon ring:
   - It has at least four positions and its first and last positions are identical (RFC 7946 §3.1.6). Close open rings only after recording the fix.
   - Winding: RFC 7946 asks for counterclockwise exteriors and clockwise holes, but says parsers SHOULD NOT reject reverse-wound polygons. Normalize winding in the build step if a downstream algorithm needs it, and log the count.
   - Validity: with Shapely, `geometry.is_valid` and `is_empty`. Repair (`make_valid` or `buffer(0)`) only when you log the number of repaired features and the largest area change.
   - Empty or null geometries: drop them and log the count. Do not leave them in the layer.
6. **Record provenance per layer.** Write a manifest entry with: layer id, source URL or file path, format, source CRS (EPSG code or WKT digest), transform (`EPSG:x -> EPSG:4326`, `always_xy`), PROJ/pyproj version, input and output feature counts, repairs and drops, and a SHA-256 of the output file. Keep it free of tokens and personal data.
7. **Load into Cesium with validated, WGS 84 data only.** Use the `cesiumjs-entities` API for the loader. Cesium's `GeoJsonDataSource` does not reproject projected coordinates. Its `crsNames`, `crsLinkHrefs` and `crsLinkTypes` hooks exist (CesiumJS 1.147 reference), but their behavior for unknown names is unverified, so prefer step 4.

## Pitfalls
- **Silent axis swap.** `EPSG:4326` with default axis order expects lat, lon. Always pass `always_xy=True`, then assert that Basel-like test points land at about lon 7.6, lat 47.6 and not the reverse.
- **Western-hemisphere sign loss.** A dropped minus sign puts data in the wrong hemisphere. Check bounds, not only a sample point.
- **`.prj` decoding.** Reading a Shapefile `.prj` as UTF-8 can fail or mangle the WKT. Decode per the source (the DS pipeline uses `cp1252`), then wrap errors as explicit validation failures.
- **Projected data passed as GeoJSON.** Cesium and most GeoJSON readers treat numbers as degrees, so a 2,600,000 m easting renders far off-globe or is discarded.
- **Winding assumptions.** Do not assume winding fixes the render. Use a Cesium polygon only after closure is confirmed; winding is a normalization step, not a validity rule.
- **Partial repair hides data loss.** `buffer(0)` can silently delete slivers or change area. Log the repair counts and compare areas before and after.
- **Point-in-polygon on invalid geometry.** Shapely `covers()` on invalid input can give wrong results; validate first (the DS demand builder rejects invalid zone geometry for this reason).
- **Antimeridian and poles.** Lines and polygons that cross ±180° need special handling (RFC 7946 §3.1.9, not re-verified here). Flag them rather than letting them draw across the globe.
- **Mixed KML and CZML units.** KML altitude defaults to 0 and CZML heights are meters; neither is a projected CRS. Do not reproject them with the same path as GeoJSON.
- **Feature loss during load.** Compare the Cesium entity count with the validated feature count. Hidden entities (`show = false`) still count in `entities.values`.

## Verification
- Run the build step on each layer and check that the manifest matches the source: feature count, CRS, transform, and SHA-256 are all present.
- Assert bounds: `min lon >= -180`, `max lon <= 180`, `min lat >= -90`, `max lat <= 90`, and for a city layer the bounds should fall inside the expected region.
- Round-trip one known point: transform a known coordinate from the source CRS to EPSG:4326 and check it against an independent reference (an official landmark or the source's documentation). Do not use the output of the same code as its own reference.
- Check ring closure and empty-geometry counts equal the logged values (zero unexpected drops).
- In the running app, after `await viewer.zoomTo(dataSource)`, confirm the data appears where expected, and that `dataSource.entities.values.length` equals the validated feature count.

## Sources
- RFC 7946, The GeoJSON Format (IETF, Aug 2016; Standards Track): https://www.rfc-editor.org/rfc/rfc7946.txt (§3.1.6 rings, §4 CRS, §5 bbox). Status: Standard.
- CesiumJS `GeoJsonDataSource` reference, v1.147 (GA): https://cesium.com/learn/cesiumjs/ref-doc/GeoJsonDataSource.html
- `CesiumGS/cesiumjs-skills` `cesiumjs-entities` (GA guidance, CesiumJS 1.144 baseline): https://raw.githubusercontent.com/CesiumGS/cesiumjs-skills/main/skills/cesiumjs-entities/SKILL.md
- CZML Position (community wiki for `czml-writer`, legacy): https://github.com/AnalyticalGraphicsInc/czml-writer/wiki/Position. Status: older documentation; check the current Cesium CZML docs for newer fields.
- OGC KML 2.2 reference via Google: https://developers.google.com/kml/documentation/kmlreference#coordinates
- pyproj `CRS` API docs (stable): https://pyproj4.github.io/pyproj/stable/api/crs/crs.html
- Local reference (Drees-Sommer-Hackathon-v2): `server/scripts/download_basel_od_prior.py` (`.prj` reading, `Transformer.from_crs`, `always_xy=True`), `server/scripts/build_basel_demand.py` (`is_valid`, `covers`), `tests/server/test_basel_city_api.py` (Basel-area coordinate fixtures).

**Unverified:** pyproj `Transformer` API page (fetch timed out; usage is taken from the DS code); behavior of `GeoJsonDataSource.crsNames` for unknown CRS names; Cesium's internal handling of ring winding; RFC 7946 §3.1.9 antimeridian detail. Check these against the official docs before relying on them.
