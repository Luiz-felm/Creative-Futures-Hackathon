# 4D Schedules — CesiumJS Web Feasibility Assessment

> **Date**: 2026-04-01
> **Scope**: Evaluation of CesiumJS platform capabilities against the full 4D schedule rendering requirements derived from the Unity and Unreal reference implementations.

---

## 1. CesiumJS API Surface for 4D

### CustomShader System

| API | Availability | 4D Use |
|-----|-------------|--------|
| `new CustomShader({ uniforms, vertexShaderText, fragmentShaderText })` | ✅ Stable | 4D shader factory |
| `shader.setUniform(name, value)` | ✅ Stable | Per-frame texture + scalar updates |
| `UniformType.SAMPLER_2D` | ✅ Stable | Per-feature color + cutting plane textures |
| `UniformType.FLOAT` | ✅ Stable | Texture size, animation time |
| `new TextureUniform({ typedArray, width, height, pixelFormat, pixelDatatype })` | ✅ Stable | CPU → GPU texture upload |
| `CustomShaderTranslucencyMode.TRANSLUCENT` | ✅ Stable | Semi-transparent 4D states |
| `vertexShaderText` access to `vsOutput.positionMC` | ✅ Stable | Transform animation (3D paths) |
| `fragmentShaderText` access to `fsInput.featureIds.featureId_0` | ✅ Stable (3D Tiles 1.1) | Per-feature texture lookup key |
| `fragmentShaderText` access to `v_positionWC` | ✅ **Confirmed by spike** | Cutting plane world-space evaluation |

### Tile Lifecycle Events

| API | Availability | 4D Use |
|-----|-------------|--------|
| `tileset.tileLoad` (Event) | ✅ Stable | Register feature mappings when tile geometry arrives |
| `tileset.tileUnload` (Event) | ✅ Stable | Reclaim texture slots when tile is evicted |
| `tileset.tileVisible` (Event) | ✅ Stable | Mark features as needing animation this frame |
| `tileset.allTilesLoaded` (Event) | ✅ Stable | Finalize deferred AABB calculations |

### Per-Feature Metadata (CPU-Side)

| API | Availability | 4D Use |
|-----|-------------|--------|
| `tile.content.featuresLength` | ✅ 3D Tiles 1.0+ | Count features per tile |
| `tile.content.getFeature(i)` | ✅ 3D Tiles 1.0+ | Access feature properties |
| `feature.getProperty(name)` | ✅ 3D Tiles 1.0+ | Read elementId from batch table |
| `tileset.featureIdLabel` | ✅ 3D Tiles 1.1 | Select which featureId set to use |

### Styling (Expression-Based)

| API | Availability | 4D Use |
|-----|-------------|--------|
| `Cesium3DTileStyle.show` | ✅ Stable | Initial category/model filtering |
| `Cesium3DTileStyle.color` | ✅ Stable | Static color overrides (not per-frame) |
| `Cesium3DTileColorBlendMode.REPLACE` | ✅ Stable | Force 4D colors over baked material |

---

## 2. Layer-by-Layer Feasibility

### 2.1 Per-Feature Color Override

**Requirement**: Set RGBA color per element ID every animation frame.

**CesiumJS approach**: `CustomShader` + `SAMPLER_2D` texture uniform. Fragment shader reads `featureId_0`, computes UV into NxN texture, samples color.

```glsl
void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
  int fid = token from fsInput.featureIds.featureId_0;
  float fi = float(fid);
  vec2 uv = (vec2(mod(fi, u_texSize), floor(fi / u_texSize)) + 0.5) / u_texSize;
  vec4 c = texture(u_s4dColor, uv);
  // sentinel: rgb(0,0,0) = no override
  if (c.r > 0.0 || c.g > 0.004 || c.b > 0.0) {
    material.diffuse = c.rgb;
  }
  material.alpha *= c.a;
}
```

**Feasibility**: ✅ **High — CONFIRMED by spike** — all required APIs exist. `TextureUniform` with `typedArray` tested: per-frame re-upload works via `shader.setUniform()` with fresh `TextureUniform` (4 color cycles visually confirmed). Pattern proven on live iModel tileset.

### 2.2 Per-Feature Visibility (Show/Hide)

**Requirement**: Toggle individual elements visible/hidden per animation frame.

**CesiumJS approach**: Encode visibility as alpha=0 in the color texture. Fragment shader discards when alpha is zero.

```glsl
if (c.a == 0.0) discard;
```

**Feasibility**: ✅ **High** — trivial extension of color override. No new API needed.

### 2.3 Per-Feature Opacity

**Requirement**: Semi-transparent states during active construction phases.

**CesiumJS approach**: `material.alpha *= c.a` where `c.a` comes from the per-feature texture. `CustomShaderTranslucencyMode.TRANSLUCENT` already proven.

**Feasibility**: ✅ **High** — proven pattern in autoTransparency.

### 2.4 Cutting Planes (Growth Simulation)

**Requirement**: Arbitrary 3D plane equation `(nx, ny, nz, d)` per element. Fragment shader evaluates `dot(N, worldPos) + d < 0 → discard`.

**CesiumJS approach**: Second `SAMPLER_2D` texture (RGBAFloat) holds plane equations. Fragment shader discards below-plane fragments.

```glsl
vec4 plane = texture(u_s4dPlane, uv);
if (length(plane.xyz) > 0.001) {
  if (dot(plane.xyz, v_positionWC) + plane.w < 0.0) discard;
}
```

**Feasibility**: ✅ **High — CONFIRMED by spike** — `v_positionWC` is available directly in the fragment shader (no vertex-to-fragment varying needed). Cutting plane discard visually confirmed: model clips progressively from bottom to top using `dot(normal, v_positionWC) + d < 0 → discard`. Note: in ECEF coordinates, `d` must account for Earth-center offset (~6.37M meters), not just bounding sphere radius.

### 2.5 Per-Feature Transforms (3D Path Animation)

**Requirement**: Translate/rotate/scale individual elements along 3D paths over time.

**CesiumJS approach**: Vertex shader reads per-feature transform from texture or uniform buffer. Modifies `vsOutput.positionMC`.

**Feasibility**: ⚠️ **Low-Medium** — vertex-stage per-feature transforms would require a 4×4 matrix per feature encoded in texture (16 floats = 4 RGBA pixels per feature). Complex but pattern proven by cylinderHeightShader's vertex modification. **Defer to v2.**

### 2.6 Schedule API Data Fetch

**Requirement**: Paginated REST calls to Bentley Schedules API (tasks, bindings, profiles, transforms, paths).

**CesiumJS approach**: Standard `fetch()` with `Authorization: Bearer` header from `ITwinPlatform.defaultAccessToken`. Pagination loop.

**Feasibility**: ✅ **High** — standard web API. Auth pattern already proven in imodelLoader.ts.

### 2.7 Timeline Building & Keyframe Evaluation

**Requirement**: Build per-element timelines from schedule data, evaluate at arbitrary time `t`.

**CesiumJS approach**: Pure TypeScript port of Unity's `TimelineBuilder.cs` + `ElementTimeline.cs`. No platform dependencies.

**Feasibility**: ✅ **High** — pure logic, no CesiumJS API dependency.

### 2.8 Element Hierarchy Resolution

**Requirement**: Resolve "binding targets parent element X" → "child featureIds Y, Z in loaded tiles".

**CesiumJS approach**: ECSQL query via iModel RPC for `bis.Element.Parent` chain. Build `elementId → featureId[]` map from tile metadata.

**Feasibility**: ✅ **Medium** — requires iModel RPC endpoint access from web. Auth already available.

---

## 3. Critical Constraint: One Shader Per Tileset

CesiumJS allows only **one `customShader` per `Cesium3DTileset`**. This is fundamentally different from Unity/Unreal where each tile gets its own material/texture binding.

### Impact

| Aspect | Unity/Unreal | CesiumJS |
|--------|-------------|----------|
| Texture scope | Per-tile | **Global** (one texture for all features across all tiles) |
| Shader instance | Per-tile material | **Single** shader for entire tileset |
| Uniform updates | Per-tile material property | **Global** via `setUniform()` — applies to all tiles |
| Feature ID range | Per-tile (small textures) | **Global** (one large NxN texture, N = ceil(sqrt(maxFeatureId+1))) |

### Design Consequence

Must use a **single global texture** that covers all featureIds across all visible tiles. This is architecturally simpler (one texture to update) but requires:
- Knowing the maximum featureId across all tiles upfront
- One-time texture allocation large enough (e.g., 2048×2048 = 4M features)
- Per-frame partial updates to the texture (only changed pixels)

---

## 4. Two Viable Rendering Approaches

### Approach A: Cesium3DTileStyle Only (MVP, ~80% Feature Parity)

Use `tileVisible` to evaluate timelines, then rebuild `Cesium3DTileStyle` with per-feature `show`/`color` expressions.

| Pro | Con |
|-----|-----|
| No custom GLSL needed | Expression rebuild per frame may be slow for thousands of features |
| Uses proven layerOrchestrator patterns | No cutting planes possible |
| Simpler implementation | No semi-transparency (show is binary) |
| | No growth simulation |

**Covers**: Color override, visibility toggle, basic animation playback
**Missing**: Cutting planes, growth simulation, opacity, transforms

### Approach B: CustomShader + TextureUniform (Full Parity)

Attach a `CustomShader` with `SAMPLER_2D` uniforms. Fragment shader does per-feature texture lookup for color, visibility, and cutting planes.

| Pro | Con |
|-----|-----|
| Full feature parity with Unity/Unreal | More complex implementation |
| Per-frame GPU texture upload (fast) | ~~`TextureUniform` per-frame update not yet tested~~ **CONFIRMED** |
| Cutting planes in GLSL | Single global texture design (new pattern) |
| Growth simulation possible | ~~World-space position in fragment needs verification~~ **CONFIRMED** |
| Smooth opacity transitions | |

**Covers**: Everything — color, visibility, opacity, cutting planes, growth simulation
**Missing**: Per-feature transforms (deferred to v2, but vertex shader pattern is proven)

### Recommendation

**Approach B confirmed by spike (2026-04-01)** — the CustomShader + TextureUniform path is fully validated. All 5 P0 unknowns passed. Approach A is no longer needed as a fallback.

---

## 5. Risk Matrix

| Risk | Severity | Likelihood | Status |
|------|----------|------------|--------|
| `TextureUniform` doesn't support per-frame re-upload | **Critical** | ~~Low~~ | ✅ **RESOLVED** — `shader.setUniform()` with fresh `TextureUniform` works. 4 cycles confirmed. |
| `fsInput.featureIds.featureId_0` not available for iModel tiles | **Critical** | ~~Low~~ | ✅ **RESOLVED** — compiles and resolves on live iModel tileset. |
| World-space position not available in fragment shader | **High** | ~~Medium~~ | ✅ **RESOLVED** — `v_positionWC` available directly. Cutting plane works. |
| Global texture too large for high-feature-count iModels | **Medium** | Medium | ⚠️ Open — spike used 64×64 (too small). 5,046 unique elements found; 128×128 sufficient for this model. 2048×2048 budgeted for production. |
| Per-frame texture upload exceeds 16ms budget | **Medium** | Low | ⚠️ Open — spike re-upload worked but profiling at scale pending. |
| Tile content API doesn't expose elementId reliably | **Medium** | ~~Medium~~ | ✅ **RESOLVED** — `feature.getProperty("element")` returns BigInt ECInstanceId. Property names: `element`, `subcategory`, `model`, `geometryClass`. |
| CesiumJS TypeScript types mismatch for Float textures | **Low** | Confirmed | ✅ **Workaround found** — `Float32Array as unknown as Uint8Array` type assertion. |
| iTwin Mesh Export `geometryClass` property table mismatch | **Low** | Confirmed | ✅ **Harmless** — CesiumJS warns but renders correctly. Data issue in export pipeline. |

---

## 6. Verdict

**Fully feasible — CONFIRMED by spike (2026-04-01).** All five P0 unknowns validated on a live iModel tileset. CesiumJS provides all the primitives needed:

- `CustomShader` with `SAMPLER_2D` uniforms → per-feature texture lookup
- `TextureUniform` with `typedArray` → CPU-to-GPU texture upload
- `featureId_0` in fragment shader → per-feature addressing
- `tileLoad`/`tileUnload`/`tileVisible` → tile lifecycle management
- `tile.content.getFeature()` → CPU-side feature enumeration

The architecture maps cleanly from Unity/Unreal with one key difference: **global texture instead of per-tile textures** (simpler, not harder).

~~Three items need a spike before committing to full implementation:~~
~~1. `TextureUniform` per-frame re-upload on an iModel tileset~~
~~2. `fsInput.featureIds.featureId_0` availability for iModel 3D Tiles~~
~~3. World-space position access in fragment shader (for cutting planes)~~

**All three resolved by spike (2026-04-01).** See [research-implementation-roadmap.md](research-implementation-roadmap.md#spike-findings-2026-04-01) for full results.

### Additional Spike Discoveries

| Finding | Detail |
|---|---|
| Element ID property name | `feature.getProperty("element")` — BigInt ECInstanceId (e.g., `2199023539330n`) |
| Feature property schema | `element`, `subcategory`, `model`, `geometryClass` (4 properties per feature) |
| Feature-to-element ratio | ~4:1 to 10:1 (many mesh features per iModel element) |
| Unique elements (test model) | 5,046 unique elements across all loaded tiles |
| Max features per tile | 20,799 |
| World-space position variable | `v_positionWC` (available directly in fragment shader, no vertex varying needed) |
| Float texture type workaround | `Float32Array as unknown as Uint8Array` for `PixelDatatype.FLOAT` textures |
| Texture re-upload strategy | Option B confirmed: `shader.setUniform(name, newTextureUniform)` |
