---
name: 3d-tile-memory-lifecycle
description: Diagnoses and controls memory for large 3D Tiles tilesets in CesiumJS or native Cesium apps. Covers who owns the tile cache, how cacheBytes, maximumCacheOverflowBytes and maximumCachedBytes behave, churn versus heavy-load versus leak symptoms, selection budgets, and releasing app-side objects on tile unload. Use when a large tileset crashes, gets killed for memory, slows or stutters while zooming, or its memory keeps growing, including when loading several iModel or reality tilesets at once. Not for basic tileset loading, styling, picking, camera control, general frame-rate profiling, or viewer teardown.
---

# 3D Tile Memory Lifecycle

Large tilesets fail in one of three ways: they are too heavy for the selection the camera needs, they churn (load and unload the same tiles repeatedly), or the app leaks objects it created for tiles. The engine cache budget only governs the engine's own tile data. It does not bound the selection, and it does not free objects your app created. Diagnose the symptom first, then adjust the right knob.

## When to use
- A tileset crashes, is killed for memory (jetsam, OOM, tab reload), or memory climbs over a session.
- Frames stutter or hitch while zooming or panning, and tile load/unload counts stay high.
- Several tilesets (iModels, reality meshes, photogrammetry, Google tiles) run in one scene.
- The tileset is swapped, reloaded or removed at runtime.

## When not to use
- First-time tileset loading, styling, feature picking, or camera work (use `cesiumjs-3d-tiles`, `cesiumjs-interaction`, `cesiumjs-camera`).
- General frame-rate or device budget profiling (use `cesium-perf-budget-profiling`).
- Teardown of models, viewers or event handlers that are not tile-cache related (use `cesium-resource-cleanup`).

## Workflow
1. **Log the baseline.** Once per second (or per camera-stop), record: tileset memory (`tileset.totalMemoryUsageInBytes` in CesiumJS), count of tiles loaded (`tileLoad` minus `tileUnload`), count of app-side objects created per tile (entities, primitives, native render resources), and process footprint if on native or mobile.
2. **Classify the symptom.**
   - *Heavy load:* memory stays above `cacheBytes` while the camera is still and tiles do not unload. The selection itself needs more bytes than the budget. Fix the selection (step 4).
   - *Churn:* memory oscillates around the budget while the camera moves, and `tileLoad`/`tileUnload` counts keep rising for the same areas. Fix refinement stability and load pressure (step 4), not the cache size.
   - *Leak:* after the camera is idle and tiles are unloaded, process footprint or app object count never returns to baseline. Fix the release path (step 5).
   - Do not classify from one number. A high footprint with a flat app object count and a flat tile count is usually heavy load; a rising app object count while tile count is flat is a leak.
3. **Set the engine cache budget per device class.**
   - CesiumJS: `cacheBytes` (default 536870912) and `maximumCacheOverflowBytes` (default 536870912). The tileset may exceed `cacheBytes` by up to the overflow when the current view truly needs it; past `cacheBytes + maximumCacheOverflowBytes`, `memoryAdjustedScreenSpaceError` coarsens the view.
   - cesium-native: `TilesetOptions::maximumCachedBytes` (default 512 MiB). Tiles needed for rendering are never unloaded, so this value bounds only the unneeded cache.
   - Choose values from measured telemetry on the target device, not from a fixed number. Keep the sum across all tilesets in the scene below the device's safe limit, and leave headroom for app-side objects.
4. **Control the selection, not only the cache.**
   - Raise `maximumScreenSpaceError` (CesiumJS default 16; cesium-native default 16.0) to select fewer tiles. This is the main lever for heavy load.
   - Use `dynamicScreenSpaceError` (CesiumJS) to coarsen distant horizon tiles when the view is near the ground.
   - Reduce `maximumSimultaneousTileLoads` (cesium-native default 20) to limit in-flight loads and peak memory.
   - For churn, avoid sudden large SSE changes during camera moves and cap how often the app changes budgets.
   - Re-check after each change. A lower SSE that improves quality is a budget decision: verify memory still meets the budget.
5. **Release app-side objects on unload.** For every object the app creates when a tile becomes visible or loads (entities, primitives, GPU or render resources, caches keyed by tile), release it in the matching unload path. Use `tileUnload` in CesiumJS. Do not create or modify entities or primitives inside `tileLoad`, `tileUnload` or `tileVisible`; those run during traversal. Defer such work to after the frame, and only use `tileVisible` for styling.
6. **Handle tileset swaps and removal.** Remove the old tileset from the scene, then destroy it (`tileset.destroy()` in CesiumJS releases its WebGL resources). Drop any async results that arrive after the swap. Use a unique persistent cache per tileset when you run one.
7. **Respond to memory pressure (native and mobile).** Wire the platform's low-memory signal to a handler that lowers the SSE, lowers the cache budget, or unloads secondary tilesets. The exact hook depends on the platform; verify it in the platform SDK before relying on it.
8. **Verify** (see below), then record the chosen budgets and their evidence in the project's docs.

### Knob map

| Symptom | Adjust first | Do not expect |
|---|---|---|
| Memory high, camera still, tiles stay loaded | Raise SSE or drop detail on the heavy area | Cache size changes |
| Load/unload churn while moving | Smooth SSE changes, cap in-flight loads | Larger cache alone |
| Footprint climbs after unloads | Release app-side objects in unload path | Any cache setting |
| Several tilesets, total too high | Budget per tileset, unload secondary ones | Raising one tileset's budget |

Sizing rule: `sum(cache budgets) + app overhead + OS headroom <= measured safe limit on the target device`. Measure app overhead with the baseline log before choosing values.

## Pitfalls
- **Lowering `cacheBytes` does not fix heavy load.** Tiles needed for the current selection stay loaded. Lowering the budget only adds churn. Raising it does not help a heavy selection either; it only raises the ceiling.
- **`cacheBytes` counts engine tile data only.** It does not include JavaScript objects, entities, native mesh copies or UI memory. A process footprint several times larger than the cache estimate is normal for a heavy scene.
- **A leak looks like a budget problem.** If `tileUnload` fires but app objects are never freed, footprint climbs with every eviction. Compare the app object count with the loaded tile count. Known case: a native integration whose free path only ran for tiles that never reached the main-thread prepare step, so displayed-then-evicted tiles kept their render models until the process was killed.
- **Single giant tiles cannot be split by the cache.** One tile with hundreds of thousands of vertices stays resident whenever it is needed. The fix is a lower SSE on that area or re-tiling the source, not a larger cache.
- **Refinement mode changes residency.** `refine: "ADD"` keeps ancestors resident with their descendants, which increases memory. Check the tileset's `refine` values before tuning budgets. Changing them alters content, so it is a data decision.
- **Unverified tier numbers.** Third-party blog guidance gives per-phone values (for example 256 and 128 MiB). It is not from Cesium; use it only as a starting point and measure on the device.
- **Names differ between engines.** CesiumJS uses `cacheBytes` plus `maximumCacheOverflowBytes`; cesium-native uses `maximumCachedBytes`. Do not copy one engine's values into the other without checking its semantics.
- **Lifecycle:** CesiumJS (checked against 1.147 reference) and cesium-native (checked against 0.66.0 reference) list these options as current. Re-check the version your project pins before shipping.

## Verification
- **Soak test:** replay a camera path that zooms, pans and orbits for at least 10 minutes. Pass if footprint stays below the budget plus app overhead, and tile load counts per minute fall after the first few minutes.
- **Idle check:** stop the camera for 60 seconds. Pass if tile memory drops toward the cache budget and app object count tracks the loaded tile count.
- **Smoke check (CesiumJS):** after idle, `tileset.totalMemoryUsageInBytes <= tileset.cacheBytes + tileset.maximumCacheOverflowBytes`.
- **Leak check:** the number of app-side objects created should equal the number released plus the tiles still loaded. A growing gap across cycles is a leak.
- **Heavy vs churn check:** heavy load shows high memory with flat tile counts; churn shows rising load and unload counts with memory near the budget.

## Sources
- CesiumJS `Cesium3DTileset` reference (cacheBytes, maximumCacheOverflowBytes, maximumScreenSpaceError, totalMemoryUsageInBytes, tileUnload, destroy), https://cesium.com/learn/cesiumjs/ref-doc/Cesium3DTileset.html (GA)
- cesium-native `Cesium3DTilesSelection::TilesetOptions` reference (maximumCachedBytes, maximumSimultaneousTileLoads, tileCacheUnloadTimeLimit), https://cesium.com/learn/cesium-native/ref-doc/structCesium3DTilesSelection_1_1TilesetOptions.html (GA)
- Heuristic device-tier values (not official, verify on device): https://www.3d-geospatial.com/lod-management-optimization-strategies/streaming-sync-patterns/tuning-tileset-cache-bytes-for-memory-constrained-clients/
- Project evidence (VisionOS integration, local only): cache budget not an eviction control, selection size controls memory, and freed-tile leak; not a public source.

Unverified: exact platform memory-warning hooks for visionOS and other native targets. Check the platform SDK before relying on one.
