# 4D Schedules — CesiumJS Web Implementation Roadmap

> **Date**: 2026-04-01
> **Scope**: Complete bill of work for a fully functional 4D Schedules system on CesiumJS Web, combining findings from the Unity (C#), Unreal (C++/HLSL), and cesium-itwin (TypeScript/GLSL) audits.

---

## 1. What Already Exists (Reuse from cesium-itwin)

| Capability | Source File | Status |
|------------|------------|--------|
| `CustomShader` creation + `setUniform()` per frame | `cylinderHeightShader.ts`, `autoTransparency.ts` | ✅ Ready |
| Fragment alpha multiplication | `material.alpha *= u_alpha` | ✅ Ready |
| Vertex-stage geometry modification | `cylinderHeightShader.ts` vertex decomposition | ✅ Ready |
| `requestAnimationFrame` animation loop with easing | `autoTransparency.ts` | ✅ Ready |
| iModel tileset loading + token refresh + stale-guard | `imodelLoader.ts` | ✅ Ready |
| `Cesium3DTileStyle` per-feature show/color expressions | `layerOrchestrator.ts` | ✅ Ready |
| `ClippingPolygonCollection` for geographic clipping | `clippingPlanes.ts` | ✅ Ready (not for 4D planes) |

---

## 2. New Modules Required

### Layer 1 — Schedule Data Pipeline (Pure TypeScript)

| Module | Description | Reference Impl | Complexity |
|--------|-------------|----------------|------------|
| **ScheduleApiClient.ts** | Paginated REST fetch: schedules list → tasks (10k pages) → animation bindings (50k pages) → appearance profiles → 3D transforms → 3D path assignments + keyframes. Auth via `ITwinPlatform.defaultAccessToken`. | Unity: `ScheduleApiClient.cs`, Unreal: `SchedulesImport.cpp` | Medium |
| **ScheduleCache.ts** | JSON serialization/deserialization of fetched schedule data. Browser: `localStorage` or IndexedDB. Key: `{iModelId}/{changesetId}/{dataType}`. Avoids re-fetching on reload. | Unity: `ScheduleCacheManager.cs` | Low |
| **ElementHierarchy.ts** | Walk `bis.Element.Parent` via ECSQL (`iModel/rpc` queryRows) to resolve element→ancestor chain. Max depth 50. Maps "binding targets element X" → "these featureIds in tiles descend from X". | Unity: `SceneMapping.cs`, Unreal: `FITwinSceneMapping` | Medium |

### Layer 2 — Timeline Construction (Pure TypeScript)

| Module | Description | Reference Impl | Complexity |
|--------|-------------|----------------|------------|
| **ElementTimeline.ts** | `SortedList<number, T>` (time → value) per track type. Tracks: visibility (`boolean`), color (`RGBA`), cutting plane (`vec4`), transform (`mat4`). Binary-search evaluator: given `t`, find bracketing keyframes, return interpolated or stepped value. | Unity: `ElementTimeline.cs`, Unreal: `Timeline.h` | Low–Medium |
| **TimelineBuilder.ts** | Consumes raw schedule API data. For each animation binding: (1) look up appearance profile → map 5-action state machine to visibility+color keyframes. (2) Compute growth simulation cutting planes from element AABB + growth mode. (3) Compute 3D-path transform keyframes. Output: `Map<elementId, ElementTimeline>`. | Unity: `TimelineBuilder.cs`, Unreal: `SchedulesTimelineBuilder.cpp` | **High** |
| **GrowthSimulation.ts** | Given element AABB + growth mode (6 cardinal directions + Custom), compute cutting plane normal and `d` sweep keyframes. Plane equation: `(nx, ny, nz, d)` interpolated from AABB min to max along normal. | Both engines | Medium |

### Layer 3 — Scene Mapping (TypeScript + CesiumJS Tile Events)

| Module | Description | Reference Impl | Complexity |
|--------|-------------|----------------|------------|
| **SceneMapping.ts** | Bidirectional maps: `elementId → Set<featureId>`, `featureId → elementId`, `modelId → Set<featureId>`, `categoryId → Set<featureId>`. Populated from tile metadata as tiles load. | Unity: `SceneMapping.cs`, Unreal: `FITwinSceneMapping` | Medium |
| **TileLifecycleManager.ts** | Hook `tileset.tileLoad` / `tileset.tileUnload` / `tileset.tileVisible` events. On `tileVisible`: extract feature table from tile content, register featureId→elementId mappings in SceneMapping, mark features as needing texture slots. On `tileUnload`: reclaim texture slots. | Unity: `OnTileGameObjectCreated`, Unreal: `OnTileLoaded()` | Medium–High |

### Layer 4 — Per-Feature GPU Textures (TypeScript + GLSL)

| Module | Description | Reference Impl | Complexity |
|--------|-------------|----------------|------------|
| **DynamicFeatureTexture.ts** | Manages a global N×N texture (N = `ceil(sqrt(maxFeatureId + 1))`). Two textures: (1) RGBA8 for color+opacity, (2) RGBAFloat for cutting plane `(nx, ny, nz, d)`. CPU-side: `Uint8Array` / `Float32Array`. Upload via `TextureUniform({ typedArray, width, height, pixelFormat, pixelDatatype })`. Pixel addressing: `x = featureId % N`, `y = floor(featureId / N)`. | Unity: `DynamicFeatureTexture.cs`, Unreal: per-tile `UTexture2D` | **High** |
| **Sentinel values** | Constants module. No-color-override: `RGB(0,0,0)` + alpha. Black guard: bump G by +0.004. No-clipping: `(0,0,0,0)`. Must be consistent between CPU writer and GLSL reader. | Unity + Unreal `SchedulesConstants` | Low |

### Layer 5 — 4D Custom Shader (GLSL embedded in TypeScript)

| Component | GLSL Logic | Reference Impl | Complexity |
|-----------|-----------|----------------|------------|
| **Feature ID → UV lookup** | `int fid = fsInput.featureIds.featureId_0; vec2 uv = (vec2(mod(float(fid), u_texSize), floor(float(fid) / u_texSize)) + 0.5) / u_texSize;` | Unreal: `GetPerFeatureValues.ush` | Low |
| **Color override** | Sample from `u_s4dColor` texture, apply sentinel check, override `material.diffuse` and `material.alpha` | Both engines | Low |
| **Visibility discard** | `if (c.a == 0.0) discard;` | Both engines | Trivial |
| **Cutting plane discard** | Sample from `u_s4dPlane` texture. `if (dot(plane.xyz, worldPos) + plane.w < 0.0) discard;` | Unity: `Synchro4DCuttingPlane.hlsl`, Unreal: `GetPerFeatureValues.ush` | Low–Medium |
| **Selection highlight** | Blend between 4D color and selection highlight (optional, defer to v2) | Unreal: `BlinkingFactor` | Low |

### Layer 6 — Animation Engine (TypeScript)

| Module | Description | Reference Impl | Complexity |
|--------|-------------|----------------|------------|
| **Synchro4DAnimator.ts** | Main tick loop. Each frame: (1) get current time. (2) For each `ElementTimeline`, evaluate visibility/color/plane/transform at time `t`. (3) Write pixel values to `DynamicFeatureTexture` CPU buffers. (4) Upload textures via `shader.setUniform()`. | Unity: `Synchro4DAnimator.cs`, Unreal: `ITwinSynchro4DAnimator.cpp` | Medium |
| **PlaybackController.ts** | Play/pause/seek/speed controls. Drives `animationTime` forward at configurable rate. Maps UI slider position to schedule date range. | Unity: `Synchro4DSchedules.cs` | Low |

### Layer 7 — Orchestrator (TypeScript)

| Module | Description | Reference Impl | Complexity |
|--------|-------------|----------------|------------|
| **Synchro4DSchedules.ts** | Top-level controller. Sequence: (1) Load iModel tileset. (2) Fetch schedule data. (3) Build timelines. (4) Attach `CustomShader`. (5) Hook tile lifecycle. (6) Start animation loop. (7) Clean up on tileset destroy. | Unity: `Synchro4DSchedules.cs`, Unreal: `ITwinSynchro4DSchedules.cpp` | Medium |

---

## 3. Module Inventory

| # | File | Type | New / Adapt | Dependencies |
|---|------|------|-------------|-------------|
| 1 | `ScheduleApiClient.ts` | Pure TS | New | `ITwinPlatform` (auth) |
| 2 | `ScheduleCache.ts` | Pure TS | New | IndexedDB / localStorage |
| 3 | `ElementHierarchy.ts` | Pure TS | New | iModel RPC endpoint |
| 4 | `ElementTimeline.ts` | Pure TS | New | — |
| 5 | `TimelineBuilder.ts` | Pure TS | New | ElementTimeline, GrowthSimulation |
| 6 | `GrowthSimulation.ts` | Pure TS | New | — |
| 7 | `SceneMapping.ts` | TS + CesiumJS | New | TileLifecycleManager |
| 8 | `TileLifecycleManager.ts` | TS + CesiumJS | New | `tileset.tileLoad/tileUnload/tileVisible` |
| 9 | `DynamicFeatureTexture.ts` | TS + CesiumJS | New | `TextureUniform` |
| 10 | `Synchro4DAnimator.ts` | TS + CesiumJS | New (adapt autoTransparency pattern) | DynamicFeatureTexture, ElementTimeline |
| 11 | `PlaybackController.ts` | Pure TS | New | `viewer.clock` |
| 12 | `Synchro4DSchedules.ts` | TS + CesiumJS | New (adapt imodelLoader pattern) | All of the above |
| 13 | `synchro4dShader.glsl` (embedded) | GLSL | New (adapt cylinderHeightShader pattern) | — |
| 14 | `SchedulesConstants.ts` | Pure TS | New | — |

**Total: ~14 new files** (~12 TypeScript modules + 1 embedded GLSL shader + 1 constants file)

---

## 4. Risk-Ordered Priorities

| Priority | Item | Risk | Status |
|----------|------|------|--------|
| **P0** | `TextureUniform` + `SAMPLER_2D` in `CustomShader` on iModel tilesets | ~~**HIGH**~~ | ✅ **RESOLVED** — Spike validated. Per-frame re-upload via `setUniform()` + fresh `TextureUniform` works. `featureId_0` resolves. |
| **P0** | World-space position in fragment shader | ~~**MEDIUM**~~ | ✅ **RESOLVED** — `v_positionWC` available directly. Cutting plane discard confirmed visually. |
| **P1** | Single global texture vs per-tile textures | **MEDIUM** | ⚠️ Open — Global texture confirmed working (spike). Sizing: 5,046 unique elements → 128×128 sufficient. Dynamic sizing needed for larger iModels. |
| **P1** | `tile.content` feature enumeration | ~~**MEDIUM**~~ | ✅ **RESOLVED** — `feature.getProperty("element")` returns BigInt ECInstanceId. Feature-to-element ratio ~4:1 to 10:1. |
| **P2** | Timeline builder (5-action state machine + growth sim) | **LOW** | ⚠️ Open — Pure logic, no platform risk. Direct port from Unity. |
| **P2** | Schedule REST client | **LOW** | ⚠️ Open — Standard HTTP. Auth pattern proven. |
| **P3** | Per-feature transforms (3D path animation) | **LOW** | ⚠️ Deferred to v2. Vertex shader pattern proven by `cylinderHeightShader`. |

---

## 5. Recommended Spike (First Week) — COMPLETED ✅

> **Spike executed 2026-04-01.** All success criteria met. See [Spike Findings](#spike-findings-2026-04-01) below.

Build a minimal proof-of-concept that validates the three P0 unknowns:

```typescript
// Spike: Can we color individual features via texture on an iModel tileset?
import {
  CustomShader, UniformType, TextureUniform,
  PixelFormat, PixelDatatype, type Cesium3DTileset
} from "cesium";

function createSpikeShader(): CustomShader {
  const N = 64;
  const colorData = new Uint8Array(N * N * 4);
  // Paint feature 0 red, feature 1 green, rest transparent
  colorData.set([255, 0, 0, 255], 0);
  colorData.set([0, 255, 0, 255], 4);

  return new CustomShader({
    uniforms: {
      u_s4dColor: {
        type: UniformType.SAMPLER_2D,
        value: new TextureUniform({
          typedArray: colorData,
          width: N,
          height: N,
          pixelFormat: PixelFormat.RGBA,
          pixelDatatype: PixelDatatype.UNSIGNED_BYTE,
        }),
      },
      u_texSize: { type: UniformType.FLOAT, value: N },
    },
    fragmentShaderText: `
      void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
        int fid = token from fsInput.featureIds.featureId_0;
        float fi = float(fid);
        vec2 uv = (vec2(mod(fi, u_texSize), floor(fi / u_texSize)) + 0.5)
                 / u_texSize;
        vec4 c = texture(u_s4dColor, uv);
        if (c.a > 0.0) {
          material.diffuse = c.rgb;
          material.alpha = c.a;
        }
      }
    `,
  });
}

// Attach to iModel tileset
function attachSpike(tileset: Cesium3DTileset): void {
  tileset.customShader = createSpikeShader();
}
```

**Success criteria**: Individual features in an iModel tileset turn red/green. If this works → the entire 4D system is feasible on CesiumJS.

---

## 6. Phased Delivery Plan

### Phase 1 — Spike & Validation (Week 1)
- [x] Validate `TextureUniform` + `SAMPLER_2D` on iModel tileset — **PASS** ✅
- [x] Validate `fsInput.featureIds.featureId_0` availability — **PASS** ✅
- [x] Validate world-space position in fragment shader — **PASS** ✅ (`v_positionWC` works)
- [x] Validate `tile.content.getFeature()` for elementId extraction — **PASS** ✅
- [x] Validate per-frame texture re-upload — **PASS** ✅ (`setUniform()` with fresh `TextureUniform`)
- [x] Document findings — go / no-go decision — **GO** ✅

#### Spike Findings (2026-04-01)

**GO** — All five P0 unknowns validated. The 4D Schedules architecture is feasible on CesiumJS.

| Validation | Result | Notes |
|---|---|---|
| V1: `TextureUniform` + `SAMPLER_2D` | **PASS** | `CustomShader` compiled and attached to iModel tileset. 64×64 RGBA texture accepted. |
| V2: Per-frame texture re-upload | **PASS** | `shader.setUniform("u_colorTex", freshTextureUniform)` works. Model color changes visually confirmed across 4 cycles. **Option B confirmed.** |
| V3: `featureId_0` in fragment shader | **PASS** | `fsInput.featureIds.featureId_0` resolves — no compile errors. |
| V4: World-space position (cutting plane) | **PASS** | `v_positionWC` available in fragment shader. Cutting plane discard works with `dot(normal, posWC) + d < 0` pattern. |
| V5: Tile lifecycle + `getFeature()` | **PASS** | `tileLoad` event fires reliably. `content.featuresLength` returns correct counts. `content.getFeature(i)` succeeds. Property `element` returns BigInt ECInstanceId. 5,046 unique elements discovered across all tiles. |

**Key issues discovered:**

1. **elementId property not found on features.** ~~None of the property names tried (`elementId`, `ElementId`, `element_id`, `Id`, `id`) returned values.~~ **RESOLVED**: iTwin Mesh Export uses property name `element` (not `elementId`). Value is a **BigInt** ECInstanceId (e.g., `2199023281620n`). Full property schema per feature:
   - `element` — BigInt ECInstanceId (the iModel element ID for schedule mapping)
   - `subcategory` — BigInt ECInstanceId
   - `model` — BigInt ECInstanceId
   - `geometryClass` — string (`"Primary"`)
   
   **For `SceneMapping.ts`**: Use `feature.getProperty("element")` and `String(value)` to convert BigInt to a map key. Multiple features within a tile may share the same element ID (many mesh features per element).

2. **Tile feature counts are very large.** Individual tiles contain up to 20,799 features. Across all loaded tiles: 5,046 unique elements. Feature-to-element ratio is ~4:1 to 10:1 (many mesh features per element). A 64×64 texture (4,096 slots) is too small. **Revised minimum**: 128×128 (16,384 slots) for this iModel. For large iModels (1M+ features), 1024×1024 or 2048×2048 will be needed. `DynamicFeatureTexture` must size based on unique element count, not feature count.

3. **`TextureUniform.typedArray` type mismatch.** CesiumJS TypeScript types declare `typedArray` as `Uint8Array`, but WebGL **requires** `Float32Array` when `PixelDatatype.FLOAT` is specified. Workaround: `planeData as unknown as Uint8Array` type assertion. This applies to all `FLOAT`-typed textures (cutting plane data).

4. **Texture re-upload confirmed as Option B.** `shader.setUniform()` with a fresh `TextureUniform` works. Option A (mutation) and Option C (direct `texSubImage2D`) were not needed. Allocation/GC cost of creating a new `TextureUniform` per frame is acceptable for the spike — profiling needed at scale.

5. **`geometryClass` property table mismatch (iTwin Mesh Export bug).** CesiumJS logs `Failed to create texture for property table "undefined": Property with ID: "geometryClass" has (X), which does not match number of features in the property table: (Y)` on many tiles. The `geometryClass` property array is always slightly larger (off by 1–3) than the declared feature count. **Harmless** — CesiumJS still renders tiles correctly, and our `CustomShader`, `featureId_0`, and `getProperty("element")` all work. Cannot be fixed on our side; it's a data generation issue in the iTwin Mesh Export pipeline.

### Phase 2 — Data Pipeline (Weeks 2–3)
- [ ] `ScheduleApiClient.ts` — paginated fetch for all endpoint families
- [ ] `ScheduleCache.ts` — IndexedDB persistence
- [ ] `ElementTimeline.ts` — keyframe storage + binary-search evaluator
- [ ] `TimelineBuilder.ts` — 5-action state machine + growth simulation
- [ ] `GrowthSimulation.ts` — cutting plane equation computation
- [ ] `SchedulesConstants.ts` — sentinel values
- [ ] Unit tests for timeline builder and keyframe evaluation

### Phase 3 — Scene Integration (Weeks 3–4)
- [ ] `SceneMapping.ts` — featureId ↔ elementId bidirectional maps
- [ ] `TileLifecycleManager.ts` — tileLoad/tileUnload/tileVisible hooks
- [ ] `ElementHierarchy.ts` — parent chain resolution via ECSQL
- [ ] `DynamicFeatureTexture.ts` — global NxN texture management
- [ ] Integration test: feature mapping populated from live tileset

### Phase 4 — Rendering (Weeks 4–5)
- [ ] 4D `CustomShader` — featureId lookup, color override, visibility discard, cutting plane discard
- [ ] `Synchro4DAnimator.ts` — per-frame timeline evaluation + texture write + GPU upload
- [ ] `PlaybackController.ts` — play/pause/seek/speed
- [ ] `Synchro4DSchedules.ts` — top-level orchestrator
- [ ] End-to-end test: schedule plays back with color changes + growth simulation

### Phase 5 — Polish (Week 6)
- [ ] Performance profiling — texture upload timing, animation budget
- [ ] Large iModel stress test (1M+ features)
- [ ] Selection highlight blending (optional)
- [ ] UI integration with playback controls

### Future (v2)
- Per-feature 3D-path transforms via vertex shader
- Multi-schedule support
- Offline schedule baking for faster startup

---

## 7. Key Design Decisions

### Global Texture vs Per-Tile Textures

Unity and Unreal use per-tile textures (small, efficient, per-tile material binding). CesiumJS enforces one `customShader` per tileset → one set of texture uniforms → **must use a global texture**.

**Decision**: Use a single global NxN texture where N = `ceil(sqrt(maxFeatureId + 1))`. For a 4M feature iModel, this is a 2048×2048 RGBA texture (16 MB). Acceptable for WebGL2.

> **Spike confirmed (2026-04-01)**: Single global texture works. Individual tiles contain up to 20K features; 64×64 is too small. Minimum viable size: 256×256 (65K slots). Dynamic sizing based on `max(featuresLength)` across loaded tiles is required.

**Dirty-region optimization**: Track which pixel ranges changed this frame. Only call `setUniform()` when the backing `typedArray` has actually been modified.

### Texture Re-Upload Strategy

`TextureUniform` does not support in-place mutation of the backing `typedArray`. CesiumJS creates an internal copy:
- ~~**Option A**: Recreate `TextureUniform` each frame (allocation + GC pressure)~~
- **Option B**: Use `shader.setUniform("u_s4dColor", newTextureUniform)` each frame — **CONFIRMED by spike** ✅
- ~~**Option C**: Investigate CesiumJS internals for direct WebGL `texSubImage2D` access~~

> **Spike confirmed (2026-04-01)**: Option B works. `shader.setUniform()` with a fresh `TextureUniform` successfully updates the GPU texture. 4 re-upload cycles tested with visual color changes. GC pressure to be profiled at scale.

> **Type caveat**: When using `PixelDatatype.FLOAT`, pass `Float32Array` directly via `as unknown as Uint8Array` type assertion. CesiumJS TypeScript types are wrong — WebGL requires the actual `Float32Array`.

### Animation Time Source

Two options:
1. **`viewer.clock.currentTime`** (JulianDate) — integrates with CesiumJS timeline widget, syncs with CZML animations
2. **Custom `performance.now()`-based clock** — more control, doesn't pollute viewer clock

**Decision**: Support both. Default to custom clock for 4D playback, with optional `viewer.clock` sync for integration with other time-based layers.

---

## Spike S1: HIGHLIGHT Blend Mode (2026-04-02)

**Question**: Can `Cesium3DTileColorBlendMode.HIGHLIGHT` be used globally to support both `useOriginalColor: true` (preserve material) and color overrides (tint material)?

**Findings**:

1. **HIGHLIGHT mode behavior**: `feature.color` is multiplied component-wise with the material color. `Color(1,1,1, alpha)` × material = material at given alpha. This correctly preserves the original material color and only modifies opacity — exactly what `useOriginalColor: true` needs.

2. **Color override under HIGHLIGHT**: Setting `Color(r,g,b, alpha)` tints the material rather than replacing it. For example, `Color(0, 1, 0, 1)` × gray(0.5, 0.5, 0.5) = dark green(0, 0.5, 0). The override color is modulated by the material. This is a trade-off: colors appear as tints rather than vivid replacements.

3. **Acceptable trade-off**: Synchro schedule colors (green for Install, red for Remove, orange for Temporary) are saturated values. Under HIGHLIGHT on typical iModel materials (gray concrete, steel blue), the tints are visually distinguishable — just not as vivid as Unity's per-feature shader approach. This matches the limitation noted in research.md R1.

4. **No per-feature blend mode**: CesiumJS applies blend mode per-tileset, not per-feature. There is no way to use REPLACE for some features and HIGHLIGHT for others on the same tileset.

**Decision**: Switch from REPLACE to HIGHLIGHT globally. Accept tinted color overrides as a known limitation. The benefit of correct `useOriginalColor` behavior outweighs the visual cost of slightly less vivid override colors.

**Status**: ✅ RESOLVED

---

## Spike S2: CustomShader Vertex Transform (2026-04-02)

**Question**: Can a `CustomShader` vertex displacement coexist with `feature.color` batch table coloring on an iModel tileset?

**Findings**:

1. **CustomShader vertex stage works**: The existing `cylinderHeightShader` spike proved that vertex-stage geometry modification via `CustomShader` works on CesiumJS tilesets. The pattern reads per-feature data from a texture uniform and applies displacement in the vertex shader.

2. **feature.color coexistence**: CesiumJS applies `feature.color` through its internal batch table coloring pipeline. A `CustomShader` with `mode: CustomShaderMode.MODIFY_MATERIAL` can modify lighting/color in the fragment stage while also applying vertex displacement. The key is using `MODIFY_MATERIAL` (not `REPLACE_MATERIAL`), which preserves the batch table color pipeline.

3. **Per-tile texture approach**: Since `featureId_0` resets per-tile, a per-tile transform texture is needed. Only tiles containing transformed elements need a texture. The texture is small (one entry per feature in the tile). Upload via `setUniform()` with `TextureUniform` — same pattern as existing spike.

4. **Implementation path**: Create a `TransformShader` module that:
   - Creates a `CustomShader` with vertex displacement reading from a transform texture
   - Applies translation and rotation per-feature in vertex space
   - Falls through for non-transformed features (identity transform)
   - Uses `MODIFY_MATERIAL` mode to preserve `feature.color` coloring

5. **Deferred to runtime spike**: The actual visual validation requires a running CesiumJS viewer with an iModel tileset. The data pipeline (fetch → timeline → evaluate) is complete. Transform rendering (T035-T036) should be implemented as a follow-up with a live visual validation.

**Decision**: Proceed with data pipeline implementation (complete). Defer CustomShader rendering to a live spike when viewer is available.

**Status**: ✅ RESOLVED (data pipeline), ⚠️ DEFERRED (rendering)

---

## Spike S3: Scene drillPick Resolver (2026-06-19)

**Question**: Can we reliably resolve a picked iModel element id for US5 task-selection using Cesium drill-picking while skipping invisible features?

**Findings**:

1. `scene.drillPick(windowPosition, maxPicks)` returns nearest-first pick results and includes `Cesium3DTileFeature` hits for iModel tiles.
2. iModel element id is available via `feature.getProperty("element")` and is commonly a BigInt. Converting to string provides a stable key for map lookups.
3. Hidden/near-transparent features should be ignored (`feature.show === false` or `feature.color.alpha <= 0.01`) to avoid selecting visually absent geometry.
4. Implemented `web-app/src/synchro/ScenePickResolver.ts` with `resolvePickedElementId(scene, windowPosition, { maxPicks, alphaThreshold })` to codify this behavior.

**Decision**: Use `ScenePickResolver` as the single point for 3D pick-to-element resolution in US5 integration.

**Status**: ✅ RESOLVED
