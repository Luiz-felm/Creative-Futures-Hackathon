---
name: cesium-bim-element-queries
description: Query, look up and highlight individual BIM/CAD elements (walls, doors, spaces, etc.) in a Cesium ion asset tiled with the BIM/CAD Tiler with Database, using CesiumJS IonAssetElementService (experimental). Covers reading an element id from a picked feature, fetching element properties, JSON filter queries with paging, highlighting matches via 3D Tiles styling, and flying to results. Use when a feature must query, look up or highlight BIM elements in an ion BIM/CAD asset, or must show an element's source properties. Not for generic 3D Tiles metadata reads or picking, which the cesiumjs-3d-tiles skill covers.
---

# CesiumJS BIM Element Queries (IonAssetElementService)

`Cesium.IonAssetElementService` calls the Cesium ion Asset Elements REST API for one BIM/CAD asset. It turns a picked rendered feature into an element id, returns that element's full property set, runs JSON-filter queries, and provides a bounding sphere for camera framing. **The API is experimental.** Its surface may change without CesiumJS's standard deprecation policy, so check the lifecycle note in the reference docs before you build on it.

Generic tileset metadata (`getProperty`, `getPropertyInherited`, `EXT_structural_metadata`) and picking are covered by the `cesiumjs-3d-tiles` and `cesiumjs-interaction` skills. Use them for those parts.

## When to use
- The app must read the properties of a clicked BIM/CAD element (name, category, volume, IFC class, etc.).
- The app must search elements by property value and highlight the results.
- The app must fly the camera to a specific element or a query result.
- The source model is a BIM/CAD asset (RVT, IFC, DWG) tiled with the BIM/CAD Tiler with Database, or added from Bentley Infrastructure Cloud.

## When not to use
- The data is a plain glTF, 3D Tiles, or point cloud with no element ids. The service returns `undefined` for those features.
- The app only needs generic per-feature metadata already in the tiles. Use `feature.getProperty()` from the 3D Tiles skill.
- The target is a non-Cesium viewer or a non-ion backend. This service is ion-only.
- You need full ids or element data offline. Every call is an online REST request.

## Workflow
1. **Check the lifecycle first.** `IonAssetElementService` is marked *Experimental* in the CesiumJS reference. The BIM/CAD Tiler with Database is *Technology Preview* per the Cesium guide. Say so in the project's README or docs, and re-check both before a release.
2. **Confirm the asset.** Upload the design file with the BIM/CAD Tiler with Database, or add the model from Bentley Infrastructure Cloud. Georeference uploads with an EPSG code and vertical datum so elements get a `location`. Note the ion asset id as `<ASSET_ID>`.
3. **Provide a token with `assets:read`.** Set `Cesium.Ion.defaultAccessToken` from a secret store or env var (for example `<ION_ACCESS_TOKEN>`). Set it before you create the service, because the service reads the default token at creation time. You can also pass `accessToken` and `server` options per service.
4. **Create one service per asset.** `const elements = Cesium.IonAssetElementService.fromAssetId(<ASSET_ID>);`. The constructor is not normally called directly.
5. **Turn picks into element ids.** In your pick handler, call `viewer.scene.pick(...)` and then `Cesium.IonAssetElementService.getElementId(feature)`. If the result is `undefined`, clear the selection (the globe or a non-element feature was hit).
6. **Fetch element data.** Call `await elements.getElement(id)`. Show `label`, `location`, and each property's `displayValue`. Use `value` only for logic, because for reference properties (such as Category) `value` is an id and `displayValue` is the name.
7. **Query by filter with paging.** Call `listElements({ filter, top, continuationToken })`. Keep requesting while `continuationToken` is defined, passing the same filter each time. Use `top` to set page size (default 100). Update results as each page arrives, and drop pages from a superseded query by checking a signal or a request counter. Requests are not cancelable.
8. **Highlight with styling, not per-element entities.** Set `tileset.style` with a `color.evaluateColor` callback. Inside it, read `getElementId(feature)`, look it up in a `Set` of matching ids, and return a color. After any change to the selection or match set, call `tileset.makeStyleDirty()`. A common pattern: the selected element gets one color, query matches another, and everything else is faded (for example white at low alpha) while a query or selection is active.
8a. **Handle terrain and the globe if results sit under them.** The Cesium example enables `viewer.scene.globe.depthTestAgainstTerrain` and `viewer.scene.globe.translucency.enabled` when terrain is loaded, and lowers `frontFaceAlpha` while results are shown, so buried elements remain visible. Restore the alpha when results are cleared.
9. **Fly to results.** `Cesium.IonAssetElementService.getBoundingSphere(element)` returns a sphere, or `undefined` if the element has no `location`. Pass it to `camera.flyToBoundingSphere`. Fall back to `viewer.zoomTo(tileset)` when it is `undefined`. Enlarge very small radii before flying, so the camera does not end up inside the element.
10. **Aggregate when you only need numbers.** `elements.aggregate({ propertyKeys, filter })` returns count, min, max, avg and sum per numeric key. Use it instead of paging through all elements.
11. **Browse the tree if needed.** `getElementTreeChildren({ nodeKey? })` lists root or child nodes. `getElementTreeParents(elementId)` returns the root-first path. Both are experimental.

## Filter rules
- Keys are property names as returned by `getElement`, including dotted namespaces such as `Pset_WallCommon.IsExternal`. Keys are case sensitive.
- The special key `@label` matches the element label.
- Keys in one object are ANDed. Use `$and`, `$or`, `$in`, `$gt` and similar operators for more complex logic.
- `$like` is case-insensitive. Use `%` wildcards, for example `{ "@label": { "$like": "%Retail%" } }`.
- Numeric comparisons (`$gt`) work on raw numeric values. Filter reference properties on their text key (for example `IFC Class Name`), not on the id-valued Category.
- The filter syntax is MongoDB-style, but not every MongoDB operator is supported. Check the ion REST docs before you rely on an operator the examples do not show.

## Pitfalls
- **Ids are decimal strings.** `getElementId` and `Element.id` return strings such as `"3298534886898"`. Compare them with `===` or in a `Set`. Do not convert them to numbers, because large ids lose precision.
- **Clicking the globe returns `undefined`.** Do not treat that as an error. Clear the selection instead.
- **`tileset.metadata` undefined or a 404 from `getElement`.** The asset was not tiled with the BIM/CAD Tiler with Database. Re-upload it, or confirm the picked feature belongs to that asset.
- **Wrong token scope or wrong asset.** A token without `assets:read`, or without access to the asset, fails the request. Check that the asset id matches the tileset you loaded.
- **Token timing.** The service reads `Cesium.Ion.defaultAccessToken` when created. Setting the token afterwards does not update an existing service.
- **Tile properties vs API properties.** Properties in tiles are a small subset kept for streaming. `getElement` returns the full set. Do not assume a property exists in the tile just because it exists in the API.
- **List results may omit `properties`.** Call `getElement` for the full set. Keep per-row detail fetches small, because each row is one request.
- **Race conditions on click and query.** Rapid clicks or query changes can return out of order. Use a request counter or an `AbortController` pattern, and check it after each `await`.
- **`total` can be `null`.** Use the number of fetched items when the total is unavailable.
- **Do not inject element names as HTML.** Labels and property values come from the source model. Set them with `textContent`, or escape them before building HTML.
- **Expect large result sets.** Filters can match thousands of elements (the Cesium example's preset filters match from 18 to over 1,000). Use a `Set` lookup in `evaluateColor` rather than long style condition lists.
- **Hidden globe.** Elements under terrain or the globe can look missing. Enable globe translucency and depth testing against terrain as described in step 8a.
- **Do not copy the Sandcastle IDs.** The Cesium examples use sample asset ids. Replace them with `<ASSET_ID>`.

## Verification
- Load the tileset with `Cesium.Cesium3DTileset.fromIonAssetId(<ASSET_ID>)` and confirm `tileset.metadata` is defined.
- Pick a known element and check that `getElementId(feature)` returns a non-empty decimal string.
- Call `getElement(id)` and check that `id` matches the input and that `properties` is non-empty.
- Run one filter query (for example `{ "IFC Class Name": "ifcwall" }` on an IFC model) and check that `listElements` returns `items`, follows `continuationToken` to the end, and the total matches the expected count (or the fetched count when `total` is `null`).
- Confirm highlighting: after a query, the matched elements render in the highlight color and call `makeStyleDirty()` after each change.
- Confirm a request with an invalid token or asset id produces a handled error, not an unhandled rejection.

## Sources
- Cesium guide, "Working with the Asset Elements API" (verified 2026-11): https://cesium.com/learn/bim-cad/bim-cad-asset-elements-api/. Notes that `IonAssetElementService` is experimental, that the BIM/CAD Tiler with Database is Technology Preview, and that the token needs `assets:read`.
- CesiumJS reference, `IonAssetElementService` (CesiumJS 1.147 source): https://cesium.com/learn/ion-sdk/ref-doc/IonAssetElementService.html. Status: **Experimental**. Verified methods: `fromAssetId`, `getElementId` (static), `getBoundingSphere` (static), `getElement`, `listElements`, `aggregate`, `getElementTreeChildren`, `getElementTreeParents`.
- Cesium ion REST API, Asset Elements tag (for filter syntax and endpoint details): https://cesium.com/learn/ion/rest-api/#tag/Asset-Elements. Not read in full while writing this skill. Check the exact filter operators there before relying on an operator not shown in the guide.

Unverified: the exact list of supported filter operators beyond those in the guide examples (`$and`, `$or`, `$in`, `$gt`, `$like`). Confirm against the REST docs.
