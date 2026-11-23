---
name: cesium-perf-budget-profiling
description: Measure-first performance and memory budgeting for CesiumJS and native Cesium 3D apps. Covers baseline frame-rate and memory profiling, per-device cache budgets (cacheBytes, maximumCacheOverflowBytes), adaptive screen-space-error back-off under memory pressure, and choosing 3D Tiles versus batched primitives for large static vector data. Use when a Cesium feature drops frames, is slow on target devices (phones, tablets, headsets, low-end laptops), runs out of memory, or needs a performance budget or before/after profiling. Not for initial viewer setup, tileset styling, or camera work.
---

# Cesium Performance Budget & Profiling

Cesium features often look fine on a development laptop and fail on the target device. This skill sets a repeatable measure-first loop: record a baseline on the target device with a fixed camera path, derive a memory budget for that device, change one knob at a time, and re-measure. It covers the budget and profiling gap only; the tuning knobs themselves are documented in the official Cesium skills.

## When to use
- A feature drops frames, stutters during camera motion, or is slow on a target device.
- The app is killed, crashes, or the tab reloads after a long session (memory growth or memory warnings).
- You need to choose `cacheBytes`, `maximumCacheOverflowBytes`, or `maximumScreenSpaceError` for a device class.
- You must decide between streaming a dataset as a 3D Tiles tileset and drawing it with batched primitives.
- A spec or plan needs measurable performance acceptance criteria.

## When not to use
- First-time viewer or scene setup, Ion/imagery configuration: use the official `cesiumjs-viewer-setup` skill.
- Tileset loading, styling, or picking: use `cesiumjs-3d-tiles`.
- Batched primitive API details: use `cesiumjs-primitives`.
- Pure camera or interaction bugs with no performance symptom.

## Workflow
1. **Define the target and the pass criteria first.** Name the device class(es), a target frame rate (for example a p95 frame time or a minimum average FPS you choose for the project; there is no universal number), a peak-memory ceiling, and a soak duration. Write them into the spec or plan.
2. **Build a release configuration.** Profile minified or production builds on the real device. Development builds, debug overlays, and attached debuggers distort both FPS and memory.
3. **Script a repeatable camera path.** Record a fixed sequence (fly-to, pan, zoom into the densest area, return) and reuse it for every run. Idle measurements do not show streaming cost.
4. **Record the baseline** with the metrics in the table below, on each target device.
5. **Derive a per-device memory budget.** Start from the memory the platform reports as available to the app and reserve headroom for the rest of the app (UI, imagery, terrain, entities, your own data). Split the remainder between Cesium tilesets and other consumers. Treat any number as a starting heuristic, then tune it from the measurements.
6. **Apply cache limits per tileset.** In CesiumJS set `cacheBytes` (target) and `maximumCacheOverflowBytes` (extra allowed when the view needs more tiles). Peak tileset memory is roughly `cacheBytes + maximumCacheOverflowBytes`, so size the overflow for the device, not the desktop default.
7. **Add a pressure response** (see Pitfalls for the pattern) if the app can run long or on constrained devices: lower the cache target and raise `maximumScreenSpaceError` when memory is near the ceiling, and restore them slowly once it recovers.
8. **Change one variable per run**, re-run the same path, and compare against the baseline. Keep a small results table in the PR or spec, not in a separate planning file.
9. **Choose the data representation** for large static vector data (decision rule below), then re-measure.
10. **Run a soak test** (the same path on loop for the agreed duration) and confirm memory is flat, not climbing.

### Metrics to record

| Metric | CesiumJS source | Notes |
|---|---|---|
| Average FPS over a window | `FrameRateMonitor.fromScene(scene).lastFramesPerSecond` | Sliding window; default `samplingWindow` is 5 s. Or sample your own `requestAnimationFrame` timings. |
| Frame time p50/p95 | Your own timing around the frame loop | Average FPS hides stutter; report p95 too. |
| Tileset GPU memory estimate | `tileset.totalMemoryUsageInBytes` | Estimated GPU bytes for this tileset only. |
| Tile churn | `tileset.tileLoad`, `tileset.tileUnload` event counts | Rising unload/reload counts on a repeated path mean the cache is too small. |
| Load status | `tileset.tilesLoaded`, `tileset.allTilesLoaded` | View-dependent; do not use as a performance metric. |
| Process memory | Platform tooling (browser memory profiler, Xcode/Instruments, Android Studio profiler) | Covers everything the tileset number omits. |

For native Cesium (cesium-native based engines), record the equivalent: per-tileset byte totals, process footprint, and available-memory headroom reported by the platform. Units and names differ by engine, so verify them against your engine's headers before writing thresholds.

## Decision rules

- **Budget first, then knobs.** If peak memory exceeds the device budget, lower `cacheBytes`/overflow or raise `maximumScreenSpaceError` before touching anything else.
- **Frames low, memory fine:** the cost is usually geometry or draw calls. Raise `maximumScreenSpaceError`, reduce the number of tilesets or primitives, or simplify styling.
- **Memory high, frames fine:** lower the cache target and overflow; check for leaks outside the tileset.
- **Reloads high on a repeated path:** the cache is too small for the working set; raise `cacheBytes` within budget, or reduce the view's SSE.
- **Large static vector data** (many polygons/polylines that never change):
  - Use a tileset when the dataset is too large to hold in memory at once or needs LOD and streaming.
  - Use batched primitives when the data fits comfortably in the budget, does not need LOD, and draw-call count is the bottleneck. Measure both on the device before committing.
- Do not change the SSE and cache knobs in the same run; you cannot attribute the result.

## Pitfalls

- **Units differ by engine.** In CesiumJS, `cacheBytes` and `totalMemoryUsageInBytes` are estimated GPU memory (geometry, textures, batch tables), not process RAM. Native cesium-native budgets may count encoded or decoded bytes differently. Do not copy numbers between engines.
- **`maximumCacheOverflowBytes` is a ceiling on extra loading, not a guarantee.** Tiles needed to meet `maximumScreenSpaceError` may exceed `cacheBytes` by up to the overflow; unselected tiles are unloaded once they leave view. Large overflow values can spike peak memory on small devices.
- **Lowering the cache target does not reduce a memory spike** while those tiles are still selected. Pair it with a higher SSE when you need an immediate effect.
- **`totalMemoryUsageInBytes` covers only one tileset.** Imagery, terrain, entities, and app data are separate. A steady climb with a flat tileset total points outside the tileset.
- **`debugShowFramesPerSecond` and `debug*` tileset options are debug-only.** The official docs say they are not for production; turn them off before measuring, because overlays (`debugShowMemoryUsage`, bounding-volume and URL labels) add cost.
- **Idle FPS is not a benchmark.** With `requestRenderMode`, frames render only when requested, so measure during the scripted motion path; otherwise the numbers say little about streaming cost.
- **Monitors can redirect or emit events on low FPS.** `FrameRateMonitor` options such as `minimumFrameRateAfterWarmup` (default 8) and `redirectOnLowFrameRateUrl` affect app behavior. Use it for measurement and only attach a redirect deliberately.
- **Averages hide stutter.** Record p95 frame time and the count of frames over budget, not only average FPS.
- **Backing off too fast oscillates.** If you adapt SSE to memory pressure, use hysteresis: step up quickly when over budget, step down only after memory stays under the recovery threshold for a dwell period, and do not step while tiles are still loading.
- **Memory warnings are a signal, not a target.** On a platform memory warning, drop to a minimal cache and pause new loads; resume only after headroom returns.
- **Gaussian splats, point clouds, and vector tiles** have their own memory costs; measure them separately before combining them with other tilesets.

### Reference values from a native visionOS project (illustrative only)
The `iTwin-Viewer-VisionOS` project uses cesium-native with these starting points: native soft/pause/recovery thresholds of 450/600/360 MiB, available-headroom bands of 512/256/640 MiB, cache targets of 256 MiB normal, 64 MiB under pressure, 32 MiB on warning, and 16 MiB at critical headroom, plus a recovery-FPS floor of 40. They are tuned to that app and device, not a general budget. Use them only as an example of the pattern.

## Verification
- Before/after table exists for each change, with the same device, build, camera path, and duration.
- Peak tileset memory stays within the agreed budget for the whole path (`totalMemoryUsageInBytes` ≤ `cacheBytes + maximumCacheOverflowBytes` except during logged overflow).
- The soak run ends with memory flat (no monotonic climb) and the app still responsive.
- p95 frame time meets the target recorded in the spec on each target device class.
- Debug overlays and `debugShowFramesPerSecond` are off in the measured build.
- If any metric cannot be measured on the device, the skill output says so; do not claim the budget is met.

## Sources
- Cesium3DTileset API reference (`cacheBytes`, `maximumCacheOverflowBytes`, debug properties, `totalMemoryUsageInBytes`): https://cesium.com/learn/cesiumjs/ref-doc/Cesium3DTileset.html (CesiumJS 1.147 docs read; not marked experimental for these members; GA)
- FrameRateMonitor API reference: https://cesium.com/learn/cesiumjs/ref-doc/FrameRateMonitor.html (GA)
- Scene API reference (`debugShowFramesPerSecond` marked debug-only, `requestRenderMode`): https://cesium.com/learn/cesiumjs/ref-doc/Scene.html (GA; `debugShowFramesPerSecond` confirmed via search snippet)
- Official CesiumJS viewer setup skill (`requestRenderMode`, `scene3DOnly`, `msaaSamples`): https://github.com/CesiumGS/cesiumjs-skills/tree/main/skills/cesiumjs-viewer-setup (GA)
- Official 3D Tiles skill (default `cacheBytes` 536870912, `maximumCacheOverflowBytes` 536870912): https://github.com/CesiumGS/cesiumjs-skills/tree/main/skills/cesiumjs-3d-tiles
- Local reference (native pattern, not an official API): `iTwin-Viewer-VisionOS`, `YII 2026/Cesium/TileMemoryBudget.hpp`

## Unverified items
- The per-device budget formula is a heuristic; there is no official Cesium guidance for a specific device memory ratio.
- Third-party guidance on tuning cache bytes for memory-constrained clients (3d-geospatial.com) was seen in search results only and was not used as a source.
- Native memory APIs for visionOS/iOS (available-memory and footprint queries) are used as the project does; verify against current platform docs before reuse.
