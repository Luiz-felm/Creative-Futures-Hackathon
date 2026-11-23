---
name: native-cesium-bridge-visionos
description: Guides a native visionOS or RealityKit app that renders cesium-native (C++) 3D Tiles through an Objective-C++ and Swift bridge. Covers who owns tile render resources, freeing them in the cesium-native prepare and free callbacks, RealityView make/update lifecycle limits, one SQLite cache per tileset fetcher, teardown on the render thread, and patching Bentley iTwin tileset.json version before cesium-native parses it. Use when a visionOS, RealityKit or other native (non-web) app streams 3D Tiles or iTwin Mesh Export through cesium-native, adds or removes tilesets or fetchers at runtime, sees memory grow after tiles are evicted, or sees tiles fail to parse or vanish after a reload. Not for CesiumJS web apps, Unity or Unreal.
---

# Native cesium-native Bridge on visionOS

A native app drives cesium-native from a dedicated render thread, then hands each loaded glTF to a RealityKit entity through an Objective-C++ preparer and a Swift bridge. Most failures come from lifetime: who frees a tile's render resources, which thread deletes a tileset, and which view layer owns the entity. Read the lifetime rules before changing the bridge.

## When to use

- The app links cesium-native (C++) and shows tiles in RealityKit, a `RealityView`, or another native scene graph.
- You add, replace or tear down a tileset, a fetcher, or a RealityKit entity while the app runs.
- Memory climbs after tiles are evicted, or Swift model counts diverge from cesium-native's loaded-tile count.
- An iTwin tileset.json fails to parse, or tiles vanish after an Apply or reload.

## When not to use

- CesiumJS in a browser: use the Cesium 3D Tiles and resource-cleanup skills instead.
- Pure SwiftUI or networking work that never touches tile content.
- Choosing an iTwin API or auth flow (use the iTwin skills).

## Workflow

1. **Map the ownership chain before editing.** Write down, for each object, the thread that creates it, the thread that frees it, and the owner that keeps it alive. A typical chain is: tileset (render thread) -> `prepareInLoadThread` result -> `prepareInMainThread` result -> Swift model -> RealityKit entity (main actor).
2. **Implement the preparer contract exactly.** `prepareInLoadThread` runs on a load thread and returns a future. `prepareInMainThread` runs on the thread that calls `updateView`, and it receives the load-thread pointer, which you must either free or carry forward in the value you return. `free` runs on the thread that called `updateView` or deleted the tileset. cesium-native passes `nullptr` for whichever stage did not run, so `free` must accept either pointer and free the one that is set.
3. **Give every fetcher its own resources.** Each fetcher needs its own `TilesetExternals`, its own asset accessor, its own resource preparer, and its own cache file. Two `SqliteCache` instances on one file lock each other.
4. **Keep teardown on the render thread.** Stop the fetcher with a flag, let the render loop exit, then delete tilesets there. Do not assign the owning object to `nil` on the UI thread, because that deallocates C++ tilesets on the main thread while the render thread is still reading them.
5. **Free entities, not only models.** Freeing the Swift model is not enough. Remove the entity from its parent on the main actor, then release the mesh and texture references. Use one lock order for the model table and the entity table everywhere.
6. **Respect the RealityView lifecycle.** Add and remove entities in `make` and `update`. Do not write app state from those closures; publish changes off the synchronous update pass, and only when the value changes. Hide content with `Entity.isEnabled`, not `.opacity`, `.disabled` or `.allowsHitTesting` on the RealityView.
7. **Patch the iTwin tileset before cesium-native parses it.** Download the raw bytes, keep an untouched copy, apply the version fix and any placement edits in a fixed order from that raw copy, and register the result with the asset accessor. Re-patch from the raw copy; never patch the previously patched bytes.
8. **Serve patched tileset bytes for the whole reload window.** cesium-native may request `tileset.json` more than once during one load. Keep the patched entry until it is overwritten by the next load. Do not erase it on first serve.
9. **Rebuild native binaries when the toolchain changes.** If the Xcode major version that archives the app differs from the one that built the cesium-native libraries, rebuild the libraries first. Then check the logs for `bad any cast`.
10. **Add telemetry.** Log live Swift model count, freed count and cesium-native loaded tile count on a slow timer. Treat a widening gap as a leak.

## Pitfalls

- **Freeing only the load-thread pointer leaks everything displayed.** cesium-native passes the main-thread pointer once `prepareInMainThread` has run. A `free` that tests only the load-thread pointer leaks every tile that was displayed and later evicted.
- **`prepareInMainThread` must free what it does not keep.** If it returns `nullptr` or fails, free the Swift model and call `setRenderResources(nullptr)` in the same branch.
- **Deleting a tileset or fetcher from the wrong thread crashes or corrupts state.** Keep deletion on the render thread. Prefer waiting on cesium-native's async destruction event over a fixed sleep. The project used an 800 ms sleep after unload as a workaround. Check the event name in your cesium-native version first (unverified in the vendored build).
- **A RealityKit entity can outlive its model.** Freeing the model table entry does not remove the entity from the scene. Entities hold mesh and texture memory until removed.
- **Tile-content `std::any` casts depend on the compiler.** A library built with a different Xcode generation can fail every iTwin `std::any_cast` silently. The symptom is `bad any cast` in the log and iTwin tiles with zero data.
- **Render-loop exceptions kill the thread silently.** Wrap the per-frame callback in `@try/@catch`. Invalidate timers and display links before calling `CFRunLoopStop`, or the run loop restarts.
- **Stale cache entries.** Two fetchers that share a static counter or a file name collide. Derive the cache name from a unique per-fetcher id.
- **Bentley version string.** The project saw `"version":"00250000"` in iTwin tileset.json and patched it to `"1.0"`, which cesium-native parses. The exact value is project-observed, not checked against the Mesh Export API. Confirm against your own export before relying on it.
- **String-replacing JSON is fragile.** The project patches with string search. A parsed JSON edit of `asset.version` is safer when you add other edits.
- **CDN signed query parameters are dropped on child URLs.** Child tile URLs are built from the base path, so keep the auth parameters per export prefix and append them to sub-resource requests.
- **Ion tokens belong in an ignored config file.** Never commit the token or paste it into logs.

## Verification

- Build the app and load one tileset. Confirm zero `bad any cast` lines and non-zero rendered tile count in the log.
- Load, then unload or switch tilesets 5 times. Confirm that the Swift model count returns near its baseline and that the freed count tracks the displayed count.
- Trigger a reload of the tileset. Confirm that the patched bytes are served for every `tileset.json` request in that window (no raw fetch in the log).
- Tap, hide and show a tile group. Confirm that tiles stay interactive; no gesture stops responding after a hide.
- Stop the fetcher and dismiss the immersive scene. Confirm the render thread logs a clean exit and no crash on teardown.

## Sources

- cesium-native `IPrepareRendererResources.h` (read in full; defines `prepareInLoadThread`, `prepareInMainThread`, `free` and thread rules): https://raw.githubusercontent.com/CesiumGS/cesium-native/main/Cesium3DTilesSelection/include/Cesium3DTilesSelection/IPrepareRendererResources.h (GA, open source)
- cesium-native `TilesetExternals` reference (search snippet only): https://cesium.com/learn/cesium-native/ref-doc/classCesium3DTilesSelection_1_1TilesetExternals.html
- cesium-native async operations, secondary summary (async destruction event; verify in source): https://deepwiki.com/CesiumGS/cesium-native/5-asynchronous-operations
- Apple RealityView documentation (make and update closures add and remove entities): https://developer.apple.com/documentation/realitykit/realityview/
- Project lessons (local, read only): `KNOWN_ISSUES.md` (free-path leak, `std::any` toolchain rule, cached-response erase bug, entity teardown), `HANDOVER.md` (hard rules on fetchers, `onDisappear`, hit testing), `README.md` (unique cache file per fetcher).
- The netshade cesium-native fork used by the project is not an official Cesium release. Check its branch and version before reusing these notes.

Unverified: exact Bentley `"00250000"` value (project-observed); async destruction API name in the pinned cesium-native version; 3D Tiles `asset.version` value (cite the 3D Tiles spec before relying on it).
