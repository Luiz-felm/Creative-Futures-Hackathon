# 4D Schedules — cesium-itwin Shader Infrastructure Analysis

> **Date**: 2026-04-01
> **Scope**: Audit of existing CustomShader patterns, per-feature styling, tile lifecycle, clipping, and animation infrastructure in the cesium-itwin project, evaluated against 4D schedule requirements.

---

## 1. Existing Shader & Styling Inventory

### Custom Shaders (Vertex + Fragment)

| File | Exports | Technique |
|------|---------|-----------|
| `src/layers/cylinderHeightShader.ts` | `createHeightScaleShader()`, `attachHeightShader()`, `detachHeightShader()`, `updateHeightScale()`, `computeHeightScale()` | Vertex shader decomposes instanced cylinder geometry into height/radial components, scales independently via `u_heightScale`, `u_radiusScale`. Fragment shader applies `material.alpha *= u_alpha`. `CustomShaderTranslucencyMode.TRANSLUCENT`. |
| `src/autoTransparency/autoTransparency.ts` | `createAutoTransparency()`, `AutoTransparencyController` | Fragment-only shader: `material.alpha *= u_alpha`. Animated via `requestAnimationFrame` with `easeInOut` easing. Attaches/detaches shader from Google + background tilesets. |

### Per-Feature Batch-Table Styling

| File | Technique |
|------|-----------|
| `src/layers/layerOrchestrator.ts` (L809–955) | Dynamic `Cesium3DTileStyle` builder — constructs `show` and `color` expressions from year range, condition toggles (G/F/P), ADT filters. Colour uses `hsla()` expressions with `pow()` and `clamp()` driven by batch-table properties. |
| `src/conditionFilter/tilesetConditionFilter.ts` | Toggle visibility by condition value (G/F/P). Rebuilds `show` expression. |
| `src/yearFilter/tilesetYearFilter.ts` | Dual-handle year range slider → `show` expression: `YEAR_BUILT >= min && YEAR_BUILT <= max`. |
| `src/yearFilter/tilesetAdtFilter.ts` | ADT percentile range filtering → `show` expression with quantile breakpoints. |

### Clipping

| File | Technique |
|------|-----------|
| `src/imodels/clippingPlanes.ts` | GeoJSON → `ClippingPolygon[]` converter. `applyClipping()` creates separate `ClippingPolygonCollection` for tileset and globe (can't share). `MAX_CLIPPING_POSITIONS = 200,000`. |
| `src/stateFilter/stateFilter.ts` (L549–629) | State-level clipping polygons with simplified rings (~0.05° tolerance). |

### Tile & iModel Lifecycle

| File | Technique |
|------|-----------|
| `src/imodels/imodelLoader.ts` | `ITwinData.createTilesetFromIModelId()` → `primitives.add()` → `primitives.remove()` → `destroy()`. Stale-result guard via `loadGeneration` counter. Token retry on 401. Height offset via `Matrix4.fromTranslation()`. |
| `src/layers/loader.ts` | Generic layer lifecycle: `loadLayer()` dispatches by type (CZML/KML/GeoJSON/3D Tiles). Returns discriminated union `LoadedLayer`. `removeLayer()` for cleanup. |

---

## 2. Proven CesiumJS API Patterns

| API | How It's Used | Relevant to 4D? |
|-----|---------------|------------------|
| `new CustomShader({ uniforms, vertexShaderText, fragmentShaderText })` | cylinderHeightShader, autoTransparency | **Yes** — factory for 4D shader |
| `shader.setUniform(name, value)` | Updates `u_alpha`, `u_heightScale`, `u_radiusScale` per frame | **Yes** — will update texture uniforms per animation tick |
| `tileset.customShader = shader` | Assigns shader to tileset (one per tileset) | **Yes** — same assignment for 4D shader |
| `CustomShaderTranslucencyMode.TRANSLUCENT` | Enables alpha blending + depth sorting | **Yes** — needed for semi-transparent 4D states |
| `new Cesium3DTileStyle({ show, color })` | Batch-table expression filtering | **Partial** — useful for category/model filtering, not for per-frame 4D animation |
| `Cesium3DTileColorBlendMode.REPLACE` | Overrides baked per-point RGB | **Yes** — needed to force 4D colors over original material |
| `ClippingPolygonCollection` | 2D geographic clipping | **No** — 4D uses arbitrary 3D plane equations, not polygon footprints |
| `requestAnimationFrame` + easing | Smooth animation loop | **Yes** — drives 4D playback tick |
| `viewer.clock.currentTime` | Time source for lighting | **Yes** — 4D time base (or custom playback clock) |
| `ITwinData.createTilesetFromIModelId()` | iModel tileset creation | **Yes** — loads the tileset that receives 4D animation |
| `scene.primitives.add()/remove()` | Tileset lifecycle | **Yes** — cleanup on scene exit |

---

## 3. Architectural Patterns Transferable to 4D

### Pattern A: Shader Factory + Attach/Detach

```typescript
// From cylinderHeightShader.ts
export function createHeightScaleShader(): CustomShader {
  return new CustomShader({
    translucencyMode: CustomShaderTranslucencyMode.TRANSLUCENT,
    uniforms: {
      u_heightScale: { type: UniformType.FLOAT, value: 1.0 },
      u_radiusScale: { type: UniformType.FLOAT, value: 1.0 },
      u_alpha:       { type: UniformType.FLOAT, value: 1.0 },
    },
    vertexShaderText: VERTEX_SHADER,
    fragmentShaderText: FRAGMENT_SHADER,
  });
}

export function attachHeightShader(tileset, shader): void {
  if (tileset.customShader !== shader) tileset.customShader = shader;
}

export function detachHeightShader(tileset): void {
  tileset.customShader = undefined;
}
```

**4D adaptation**: Replace float uniforms with `SAMPLER_2D` texture uniforms. Same factory/attach/detach lifecycle.

### Pattern B: Animated Uniform Updates

```typescript
// From autoTransparency.ts
function animate(fromAlpha, toAlpha, onDone?) {
  const start = performance.now();
  function step(now) {
    const t = Math.min((now - start) / duration, 1);
    const alpha = fromAlpha + (toAlpha - fromAlpha) * easeInOut(t);
    shader.setUniform("u_alpha", alpha);
    attachShaders();
    if (t < 1) animFrameId = requestAnimationFrame(step);
    else onDone?.();
  }
  animFrameId = requestAnimationFrame(step);
}
```

**4D adaptation**: Replace `setUniform("u_alpha", number)` with `setUniform("u_s4dColor", textureUniform)`. Same RAF loop drives the animation tick.

### Pattern C: Stale-Result Guard

```typescript
// From imodelLoader.ts
const thisGeneration = ++loadGeneration;
const tileset = await ITwinData.createTilesetFromIModelId({ iModelId });
if (thisGeneration !== loadGeneration) {
  tileset.destroy();
  return;
}
```

**4D adaptation**: Guard schedule API fetches the same way — if user switches iModel while schedule is loading, discard stale results.

### Pattern D: Controller Lifecycle (Factory Function)

```typescript
// From autoTransparency.ts
export function createAutoTransparency(options): AutoTransparencyController {
  // private state
  let currentAlpha = 1.0;
  let animFrameId = 0;
  const shader = new CustomShader({ ... });

  function fadeIn() { ... }
  function destroy() { cancel(); viewer = null; }

  return { fadeIn, fadeOut, setProgress, cancel, destroy };
}
```

**4D adaptation**: `createSynchro4DController(options)` returns `{ play, pause, seek, setSpeed, destroy }`.

---

## 4. What cesium-itwin Does NOT Have (Gaps for 4D)

> **Status update (2026-04-01)**: All items below were validated by the Phase 1 spike. See [research-implementation-roadmap.md](research-implementation-roadmap.md#spike-findings-2026-04-01).

| Capability | Status | Impact on 4D |
|------------|--------|--------------|
| `TextureUniform` / `SAMPLER_2D` usage | ~~**Never used**~~ ✅ **Spike validated** | Core 4D requirement — per-feature color/plane lookup. Confirmed working with RGBA8 (color) and RGBAFloat (cutting plane) textures. |
| `fsInput.featureIds.featureId_0` in GLSL | ~~**Never used**~~ ✅ **Spike validated** | Fragment shader resolves `featureId_0` on iModel 3D Tiles without compile errors. |
| `tileset.tileLoad` / `tileUnload` / `tileVisible` events | ~~**Never used**~~ ✅ **Spike validated** | `tileLoad` fires reliably. 5,046 unique elements extracted via `content.getFeature(i).getProperty("element")`. |
| `tile.content.getFeature(i)` CPU-side feature enumeration | ~~**Never used**~~ ✅ **Spike validated** | Works. Property name is `element` (BigInt ECInstanceId). Full schema: `element`, `subcategory`, `model`, `geometryClass`. |
| Per-frame texture upload | ~~**Never done**~~ ✅ **Spike validated** | `shader.setUniform()` with fresh `TextureUniform` works. 4 color cycles confirmed visually. |
| World-space position in fragment shader | ~~**Never accessed**~~ ✅ **Spike validated** | `v_positionWC` available directly. Cutting plane `dot(n, pos) + d < 0 → discard` works. |
| Any timeline / keyframe / animation-playback system | **Not present** | Must build from scratch (pure TypeScript) |
| Bentley Schedules REST client | **Not present** | Must build from scratch (can reuse auth pattern) |

---

## 5. Constraint: One CustomShader Per Tileset

CesiumJS enforces a single `customShader` per `Cesium3DTileset`. Both cylinderHeightShader and autoTransparency confirm this — they set `tileset.customShader = shader` once.

**Implications for 4D**:

1. Cannot have separate shaders per tile — all tiles share the same `CustomShader` instance
2. The per-feature texture must be **global** (one large N×N texture covering all featureIds across all visible tiles), unlike Unity/Unreal which use per-tile textures
3. If 4D and height-scaling (or transparency) are needed simultaneously, they must be **merged into a single shader**
4. `setUniform()` updates apply to all tiles at once — this is actually ideal for 4D since animation state is global

---

## 6. Reusability Summary

| cesium-itwin Asset | 4D Reuse Level | How |
|--------------------|----------------|-----|
| `CustomShader` factory pattern | **Direct copy** | Template for `createSynchro4DShader()` |
| `material.alpha *= u_alpha` fragment | **Extend** | Sample alpha from per-feature texture instead of global uniform |
| `setUniform()` per-frame loop | **Direct copy** | Push texture uniforms each animation tick |
| `requestAnimationFrame` animation | **Direct copy** | 4D playback engine frame loop |
| `imodelLoader.ts` (auth + lifecycle) | **Reference** | Auth pattern for schedule API, stale-guard for tileset switching |
| `Cesium3DTileStyle` expression builder | **Limited** | Initial category/model filtering only, not per-frame |
| `ClippingPolygonCollection` | **Not usable** | Wrong clipping type (2D polygons vs 3D planes) |
| `viewer.clock` time integration | **Direct use** | 4D playback time source |
