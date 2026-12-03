# 4D Schedules — Unity vs Unreal Cross-Platform Audit

> **Date**: 2026-04-01
> **Scope**: Full architectural comparison of the Synchro 4D construction scheduling system across the Unity and Unreal implementations.

---

## 1. End-to-End Pipeline (Shared Across Both Engines)

Both engines follow an identical 7-stage pipeline:

```
FETCH → CACHE → BUILD → REGISTER → ANIMATE → WRITE → RENDER
```

| Stage | Unity | Unreal | CesiumJS Web (planned) |
|-------|-------|--------|------------------------|
| **FETCH** | `ScheduleApiClient.cs` (Editor coroutines) | `SchedulesImport.cpp` (FReusableJsonQueries, async HTTP) | `ScheduleApiClient.ts` (fetch + auth token) |
| **CACHE** | `ScheduleCacheManager.cs` (JSON + WebGL TextAsset) | In-memory only (FSchedulesImport lifetime) | `ScheduleCache.ts` (IndexedDB) |
| **BUILD** | `TimelineBuilder.cs` (pure function) | `ITwinSynchro4DSchedulesTimelineBuilder.cpp` | `TimelineBuilder.ts` (pure TypeScript port) |
| **REGISTER** | `SceneMapping.cs` (tile creation callback) | `ITwinSceneMappingBuilder.cpp` (OnTileLoaded) | `SceneMapping.ts` (`tileLoad` event — **spike validated**) |
| **ANIMATE** | `Synchro4DAnimator.cs` (every frame) | `ITwinSynchro4DAnimator.cpp` (time-budgeted ticks) | `Synchro4DAnimator.ts` (RAF loop) |
| **WRITE** | `DynamicFeatureTexture.cs` (per-tile Texture2D) | Per-tile UTexture2D via FStateToApply | `DynamicFeatureTexture.ts` (single global texture — **spike validated**) |
| **RENDER** | URP ShaderGraph + `Synchro4DCuttingPlane.hlsl` | `GetPerFeatureValues.ush` (HLSL) + MaterialInstanceDynamic | `CustomShader` + GLSL fragment (featureId_0 + `v_positionWC` — **spike validated**) |

---

## 2. Bentley Schedules REST API

**Base URL**: `https://api.bentley.com/schedules`

| Endpoint | Pagination | Purpose |
|----------|------------|---------|
| `GET /schedules?iModelId={id}` | — | List available schedules |
| `GET /schedules/{id}/tasks` | 10,000 per page | Task list with date ranges |
| `GET /schedules/{id}/animationBindings` | 50,000 per page | Element ↔ task ↔ profile mapping |
| `GET /schedules/{id}/appearanceProfiles` | — | Color/visibility state machine definitions |
| `GET /schedules/{id}/3dTransforms` | — | Static transform overrides |
| `GET /schedules/{id}/3dPathAssignments` | — | Path animation assignments |
| `GET /schedules/{id}/3dPathKeyframes` | — | Keyframes along 3D paths |

**iModel RPC ECSQL** (for saved view / hierarchy data):
- `https://api.bentley.com/imodel/rpc/v4/.../IModelReadRpcInterface-3.7.0-queryRows`
- Queries: `DisplayStyle3d` (renderTimeline + timePoint), `SpatialViewDefinition` (selectors), `bis.Element` (parent hierarchy)

---

## 3. 5-Action Appearance Profile State Machine

Identical in both engines. Each action defines three phases: **before task**, **during task**, **after task**.

| Action | Before | During (Active) | After |
|--------|--------|-----------------|-------|
| **Install** | Hidden (α=0) | Active color | Visible (original) |
| **Remove** | Visible (original) | Active color | Hidden (α=0) |
| **Temporary** | Hidden (α=0) | Active color | Hidden (α=0) |
| **Maintenance** | Visible (original) | Active color | Visible (original) |
| **Neutral** | Visible (original) | Hidden (α=0) | Visible (original) |

Each profile carries:
- `activeColor` (RGBA) — color during the active phase
- `finishColor` (RGBA, optional) — color after the task completes
- `growthSimulationMode` — one of 7 modes for cutting plane animation

---

## 4. Per-Feature GPU Texture Layout

Both engines use the same per-feature texture addressing scheme:

```
Texture size: N × N where N = ceil(sqrt(maxFeatureId + 1))
Pixel address: x = featureId % N, y = floor(featureId / N)
```

**Two textures per tile:**

| Texture | Format | Content |
|---------|--------|---------|
| Color + Opacity | RGBA8 (Unity) / BGRA8 (Unreal) | Per-feature color override + alpha |
| Cutting Plane | RGBAFloat (both) | Plane equation `(nx, ny, nz, d)` |

### Sentinel Values

| Sentinel | Unity | Unreal | Meaning |
|----------|-------|--------|---------|
| No color override | `RGB(0,0,0)` + alpha | `S4D_MAT_BGR_DISABLED = {0,0,0}` | Preserve original material |
| Black guard | `G += 0.004` | `G += 1` (byte) | Distinguish "actual black" from "no override" |
| No clipping | `(0,0,0,0)` | `S4D_CLIPPING_DISABLED = {0,0,0,0}` | Don't clip this feature |
| Keyframe epsilon | `0.001s` | `KEYFRAME_TIME_EPSILON = 0.01s` | Minimum time between keyframes |

---

## 5. Growth Simulation (Cutting Planes)

6 cardinal directions + Custom mode:

| Mode | Normal Direction | Sweep |
|------|-----------------|-------|
| `Bottom2Top` | `(0, 0, +1)` | AABB bottom → top |
| `Top2Bottom` | `(0, 0, -1)` | AABB top → bottom |
| `Left2Right` | `(+1, 0, 0)` | AABB left → right |
| `Right2Left` | `(-1, 0, 0)` | AABB right → left |
| `Front2Back` | `(0, +1, 0)` | AABB front → back |
| `Back2Front` | `(0, -1, 0)` | AABB back → front |
| `Custom` | User-defined | User-defined |

**Algorithm**:
1. Project element AABB onto the normal direction
2. Create two keyframe plane equations at task start and task end
3. `d` parameter sweeps from AABB min to AABB max along the projection
4. Fragment shader evaluates: `dot(normal, worldPos) + d >= 0 ? keep : discard`

**Unreal deferred finalization**: Uses `DeferredFullyGrown` / `DeferredFullyRemoved` states when AABB is not yet known (tile not loaded), resolved when tile geometry arrives.

---

## 6. Tile Lifecycle & Feature Mapping

### Unity
- **Hook**: `Cesium3DTileset.OnTileGameObjectCreated` callback
- **Feature ID source**: Baked into UV3 channel manually during tile creation
- **Mapping**: `SceneMapping.cs` maintains `_elementToFeatures`, `_featureToElement`, `_modelToFeatures`, `_categoryToFeatures`
- **Hierarchy walk**: `bis.Element.Parent` ECSQL query, max depth 50

### Unreal
- **Hook**: `FITwinCesiumTileLifecycleCallbacks` via `OnTileLoaded()` delegate
- **Feature ID source**: Native Cesium `FeatureID` (no manual baking needed)
- **Mapping**: `FITwinSceneMapping` with `ITwinElementID` parent chain
- **Material creation**: `CreateMaterial()` creates `UMaterialInstanceDynamic` per tile, with optional translucent base for semi-transparent elements

### CesiumJS Web (spike validated)
- **Hook**: `tileset.tileLoad` event (`Event.addEventListener`) — fires reliably per tile
- **Feature ID source**: `fsInput.featureIds.featureId_0` in shader (native 3D Tiles 1.1); `content.getFeature(i).getProperty("element")` on CPU side
- **Element ID**: `element` property — BigInt ECInstanceId (e.g., `2199023539330n`). Use `String(value)` for map keys.
- **Property schema**: `element`, `subcategory`, `model`, `geometryClass` (4 properties per feature)
- **Mapping**: Many-to-one — multiple mesh features share the same element ID (~4:1 to 10:1 ratio). 5,046 unique elements observed in test model across 80+ tiles. Max 20,799 features per tile.
- **Material**: Single global `CustomShader` per tileset (not per-tile). One RGBA8 color texture + one RGBAFloat plane texture.

---

## 7. Animation Engine

### Unity — `Synchro4DAnimator.cs`
- Processes **all** element timelines in a single frame
- For each timeline: evaluate visibility, color, cutting plane, transform at current time
- Writes pixel values directly to `DynamicFeatureTexture` CPU buffer
- Calls `Texture2D.Apply()` to upload to GPU
- Uses `MaterialPropertyBlock` to set texture references per-renderer

### Unreal — `ITwinSynchro4DAnimator.cpp`
- **Time-budgeted**: `MaxTimelineUpdateMilliseconds = 50ms` per tick
- `TickAnimation()` distributes work across multiple ticks
- `ApplyTimeline()` evaluates one timeline at `AnimationTime`
- Uses `FStateToApply` struct with lazy evaluators: `EnsureBGRA()`, `EnsurePlaneEquation()`, `EnsureTransform()`
- `PimplPtr` pattern (PIMPL) for implementation hiding
- Writes BGRA pixels to per-tile texture, then `UpdateTextureRegions()` to GPU

---

## 8. Shader Logic

### Unity — URP ShaderGraph + `Synchro4DCuttingPlane.hlsl`
```hlsl
// Cutting plane evaluation
float side = dot(planeNormal, worldPos) + planeD;
if (side < 0.0) discard;
```
- ShaderGraph samples from per-tile `_Synchro4DColorTex` and `_Synchro4DPlaneTex`
- UV computed from feature ID stored in UV3

### Unreal — `GetPerFeatureValues.ush`
```hlsl
// Feature ID from Cesium native
int FeatureID = token from CesiumFeatureIdAttribute;

// Texture lookup
float2 UV = (float2(FeatureID % TextureSize, FeatureID / TextureSize) + 0.5) / TextureSize;
float4 ColorOverride = Synchro4D_RGBA_DATA.SampleLevel(sampler, UV, 0);
float4 PlaneEq = Synchro4D_CutPlanes_DATA.SampleLevel(sampler, UV, 0);

// Selection highlight blending
float3 FinalColor = lerp(S4DColor, SelectionColor, BlinkingFactor);
```

---

## 9. Caching Strategy

### Unity — `ScheduleCacheManager.cs`
- 10 JSON cache files per `{iModelId}/{changesetId}`: schedules, tasks, bindings, profiles, transforms, paths, pathKeyframes, savedViewInfo, renderTimeline, timePoint
- Platform-aware: file system on desktop, `Resources/TextAsset` fallback on WebGL
- Cache validation by iModelId + changesetId key

### Unreal
- In-memory only (lives in `FSchedulesImport` lifetime)
- No persistent disk cache
- Dual API support: APIM (new) + ES-API (legacy) with automatic fallback

---

## 10. Key Architectural Differences

| Aspect | Unity | Unreal | CesiumJS Web |
|--------|-------|--------|---------------|
| Feature ID source | UV3 (manually baked) | Native Cesium FeatureID | `featureId_0` (native 3D Tiles 1.1) — **spike confirmed** |
| Texture per | Per tile | Per tile | **Single global** (one shader per tileset) |
| Material system | `MaterialPropertyBlock` (shared material, per-instance data) | `UMaterialInstanceDynamic` (per-tile material instance) | `CustomShader` + `setUniform()` (global) |
| Animation timing | All timelines per frame | Time-budgeted across frames (50ms cap) | All timelines per frame (time-budget optional) |
| API client location | Editor-only (offline bake) | Runtime (async HTTP) | Runtime (`fetch()` + OIDC token) |
| Shader language | HLSL (URP) + ShaderGraph | USH/HLSL (custom material nodes) | GLSL (embedded in TypeScript) |
| Implementation pattern | MonoBehaviour lifecycle | PimplPtr (PIMPL idiom) | Factory function + closure (proven in cesium-itwin) |
| AABB resolution | Immediate (mesh loaded) | Deferred (DeferredFullyGrown/Removed states) | Deferred (elements discovered as tiles stream in) |
| Cache persistence | JSON files + WebGL TextAsset | In-memory only | IndexedDB (planned) |
| Element ID access | `SceneMapping.cs` | `ITwinElementID` | `feature.getProperty("element")` — BigInt ECInstanceId |
| World-space position | Shader builtin | Shader builtin | `v_positionWC` — **spike confirmed** |
| Float texture typing | Native | Native | Type assertion needed (`Float32Array as unknown as Uint8Array`) |

---

## 11. Shared Concepts (Pseudologic)

Despite implementation differences, the following logic is **identical** in both engines (and will port directly to CesiumJS Web):

1. **5-action state machine** → visibility/color keyframe generation from appearance profiles
2. **Growth simulation** → cutting plane sweep from AABB projection onto cardinal normal — **cutting plane confirmed by spike on CesiumJS**
3. **Per-feature texture addressing** → `featureId % N, featureId / N` pixel lookup — **confirmed by spike on CesiumJS**
4. **Sentinel value convention** → `RGB(0,0,0)` = no override, `(0,0,0,0)` = no clipping
5. **Hierarchy walk** → resolve bindings targeting parent elements to child featureIds
6. **Binary-search keyframe evaluation** → find bracketing keyframes, return stepped/interpolated value
7. **Two-texture approach** → separate RGBA8 (color) and RGBAFloat (plane) per tile — **both texture types confirmed by spike on CesiumJS** (global instead of per-tile)
