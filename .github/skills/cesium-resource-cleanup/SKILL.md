---
name: cesium-resource-cleanup
description: Own, swap and tear down CesiumJS models, 3D Tiles tilesets, data sources, primitives, event handlers and viewers at runtime without leaks. Use when a feature adds or removes models, tilesets or viewers while the app runs, replaces a loaded asset, or when async loads (fromUrl, fromGltfAsync, data source loads) may finish after the viewer or owning component is removed.
---

# CesiumJS Resource Cleanup

Runtime Cesium features create GPU-backed objects and promises that outlive the code that started them. This skill gives every Cesium object one owner, a single idempotent release path, and guards so that late async completions never touch a destroyed viewer. It covers the runtime ownership gap only; viewer creation, asset setup and Google tileset quotas are handled by other Cesium skills.

## When to use

- Adding, replacing or removing tilesets, glTF models, GeoJSON/KML/CZML data sources, or custom primitives while the viewer is live.
- Showing or hiding loaded content, or loading one model per list item, where items can be deleted before their load finishes.
- Destroying a viewer when its page, panel, route or component unmounts.
- Any `await` between starting a load and adding the result to the scene.

## When not to use

- One-off viewer creation and static asset setup with no removal (use `cesiumjs-viewer-setup`).
- Google Photorealistic entitlement or quota questions (use the Google tiles quota skill).
- Camera framing or picking logic, except where it must be detached on teardown.

## Workflow

1. **Inventory the objects.** List every Cesium object the feature creates: tilesets, models, data sources, primitives, entities added to collections, `ScreenSpaceEventHandler`s, and the viewer itself. Also list non-Cesium resources they depend on (object URLs, workers, DOM listeners, timers).
2. **Assign one owner per object.** The owner is the code that decided to create it (a feature controller, a store entry, a component). Only the owner removes it. Keep a map from a stable id (asset id, instance id) to a release function, not raw Cesium objects scattered across modules.
3. **Register at creation, not after.** Create a release handle as soon as the object exists, and register it in the owner's collection before any further `await`. A handle has one method that disposes it:
   - Remove the object from its collection (`scene.primitives.remove`, `dataSources.remove`, `entities.remove`), then destroy it only if it is still alive.
   - Ask the collection to remove only; it destroys by default (see Pitfalls).
   - Request a render afterwards if the scene uses `requestRenderMode`.
4. **Guard every await.** After each `await` in a load, check in this order: the owner is still alive, the request is still current (generation or id match), and `viewer.isDestroyed()` is false. If any check fails, destroy the late object (or dispose its preview resources) and return without adding it.
5. **Swap by release-then-add.** When replacing an asset for the same owner, release the old handle before or immediately after the new one is added, and never keep two live objects for one owner unless the feature needs both on screen. A generation counter per owner makes a stale completion detectable: an older load that finishes after a newer one must be discarded.
6. **Make release idempotent.** Store a `disposed` flag inside the handle and return early on repeat calls. Release functions should return `undefined` and never throw on second call.
7. **Tear down in order on owner destruction.** Dispose all owned handles first (they still need the viewer), cancel pending loads, unregister event handlers, then call `viewer.destroy()` only if `!viewer.isDestroyed()`. Make the owner's own `destroy()` idempotent in the same way.
8. **Expose visibility, not deletion, for toggles.** Use `show` for hide/show. Only remove or destroy when the user removes the item or the owner dies.
9. **Test the lifecycle.** Use a fake viewer with `isDestroyed`, `destroy`, `scene.primitives` and `scene.requestRender` spies (see Verification).

## Pitfalls

- **`PrimitiveCollection.remove` destroys the primitive by default.** Its `destroyPrimitives` option defaults to `true`, so removing a model or tileset also destroys it. Do not call `destroy()` again afterwards: Cesium objects throw a `DeveloperError` for any method other than `isDestroyed()` once destroyed. Guard with `if (!obj.isDestroyed())` before each explicit destroy or remove.
- **`viewer.destroy()` is not idempotent.** After the first call the viewer rejects other calls. Check `viewer.isDestroyed()` and keep your own flag.
- **`ScreenSpaceEventHandler.destroy()` has the same rule.** Set the handler reference to `undefined` after destroying it, and remove only handlers you registered.
- **Async completions after teardown.** `Cesium3DTileset.fromUrl`, `Model.fromGltfAsync` and `DataSourceCollection.add` (promise form) resolve later. A resolved object added after `viewer.destroy()` is a leak or a crash. Check liveness after every await, as in step 4.
- **Destroy vs. remove for data sources.** Removing a data source from `viewer.dataSources` does not necessarily release its resources. Unverified: whether `DataSourceCollection.remove` has a destroy argument and its default; check the `remove` section of the reference before relying on it. Pick one behaviour per owner and document it.
- **Object URLs and blobs are resources too.** If a model is loaded from a `blob:` URL created with `URL.createObjectURL`, revoke it with the same release handle, and keep it alive until the load settles (Cesium may still read companion files).
- **Framework setup can run twice.** Effects in frameworks that double-invoke setup in development (for example React StrictMode) will create, destroy and recreate a viewer. The cleanup must be safe for the first instance and must not leave handles pointing at the destroyed viewer.
- **`requestRenderMode` hides stale state.** With request-render on, a removal that does not request a render can leave the old model visible until the next input. Request one after each release.
- **Unverified:** whether every `DataSource` subclass (for example custom or third-party ones) tolerates `destroy()` after `remove()`. Check its reference page before relying on it.

## Verification

- Unit tests with a fake viewer prove that:
  - calling a handle's dispose twice releases the object once;
  - a load that resolves after its owner is destroyed is destroyed and never added to `scene.primitives`;
  - a replaced load's older completion is discarded;
  - `viewer.destroy()` is called once and only when `isDestroyed()` is false;
  - no `destroy()` is called on an object whose `isDestroyed()` already returns true.
- Typecheck and build pass.
- Browser check: add and remove an asset ten times; `scene.primitives.length` returns to its baseline, and no console `DeveloperError` appears.
- Remove the owning view or component while a large load is pending; no error appears and the viewer is not used afterwards.

## Sources

- CesiumJS `PrimitiveCollection` reference (`destroyPrimitives`, `remove`, `destroy` behaviour), GA: https://cesium.com/learn/cesiumjs/ref-doc/PrimitiveCollection.html
- CesiumJS `Viewer` reference (`destroy`, `isDestroyed`, `flyTo`), GA: https://cesium.com/learn/cesiumjs/ref-doc/Viewer.html
- CesiumJS `ScreenSpaceEventHandler` reference (`destroy` and the post-destroy rule), GA: https://cesium.com/learn/cesiumjs/ref-doc/ScreenSpaceEventHandler.html
- CesiumJS `Cesium3DTileset` reference (`fromUrl`), GA: https://cesium.com/learn/cesiumjs/ref-doc/Cesium3DTileset.html
- CesiumJS `Model` reference (`fromGltfAsync`), GA: https://cesium.com/learn/cesiumjs/ref-doc/Model.html
- CesiumJS `DataSourceCollection` reference, GA: https://cesium.com/learn/cesiumjs/ref-doc/DataSourceCollection.html
- Gap context: `cesiumjs-viewer-setup` (CesiumGS/cesiumjs-skills) covers `viewer.destroy()` only: https://github.com/CesiumGS/cesiumjs-skills/tree/main/skills/cesiumjs-viewer-setup
- Patterns observed in the NY_Hackathon past project (owned-resource lifecycle helper, generation checks, idempotent handles). Reference only, not copied.
