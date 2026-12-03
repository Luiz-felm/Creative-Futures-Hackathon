# Why `apply-cesium-patch.ts` Exists

This document explains why the project ships a post-install script
([web-app/scripts/apply-cesium-patch.ts](../web-app/scripts/apply-cesium-patch.ts))
that patches the installed `@cesium/engine` source, what each patch does, and the
conditions under which the patches could be removed.

> **TL;DR** — CesiumJS does not expose the per-feature data or the color-blending
> behavior this project's 4D scheduling needs. The patches add two missing
> capabilities at the engine level: (1) correct **per-feature color blending**
> that preserves white features, and (2) retained **POSITION + FEATURE_ID typed
> arrays** so per-feature world centroids can be computed at runtime. Until
> CesiumJS ships equivalent public APIs, these patches remain required.

---

## Background: the core limitation

CesiumJS renders 3D Tiles (and iModel tilesets) as GPU-resident batches. It does
**not** support moving, transforming, or independently animating an individual
tile or an individual feature inside a tileset. For 4D construction sequencing we
need exactly that — elements must appear, grow, and move along a schedule.

Because the engine cannot transform a single element in place, the application
extracts element geometry into standalone **GLB models** that it can position and
animate independently. To do that extraction correctly, the app needs two things
the stock engine does not provide:

1. The **world-space position (centroid)** of every feature, so extracted GLBs can
   be placed at the right location.
2. Correct **feature-color blending** so highlighted/recolored elements look right
   and white (uncolored) features are left untouched.

Both needs are satisfied by patching the engine source rather than forking
CesiumJS, keeping upgrades to a single, auditable script.

---

## How the patch is applied

The script runs automatically via the `postinstall` hook in
[web-app/package.json](../web-app/package.json). It:

1. Resolves the installed engine source via `@cesium/engine/package.json`.
2. Applies each patch with an exact string match (idempotent — already-patched
   files are skipped).
3. Clears the Vite dependency pre-bundle cache (`node_modules/.vite`) so the dev
   server re-bundles from patched sources.
4. Exits non-zero if any patch's anchor text is not found (e.g. after a CesiumJS
   version bump), so a broken patch fails loudly instead of silently.

---

## The two patch groups

### Group A — Feature color blending (Changes 1–3)

**Files:** `Shaders/Model/CPUStylingStageFS.js`, `Scene/Cesium3DTileBatchTable.js`

The stock blend logic recolors every feature uniformly. This project needs:

- **White features preserve their original material.** An `isNotWhite` sentinel
  (`all RGB ≥ 0.99`) zeroes out the blend for white features so uncolored elements
  keep their native appearance.
- **Non-white features fully adopt the feature color**, blended in **linear color
  space** (`czm_srgbToLinear`) to match `material.diffuse`, which is evaluated
  before lighting. Without the conversion, recolored elements appear too bright.

This is intentional, project-specific rendering behavior — not an upstream bug —
so CesiumJS is unlikely to ever "fix" it for us.

### Group B — Feature centroid support (Changes 4–7)

**Files:** `Scene/GltfLoader.js`, `Scene/Model/Model.js`

By default, CesiumJS **releases** the `POSITION` and `FEATURE_ID` typed arrays
after uploading them to the GPU, so per-feature coordinates cannot be read back on
the CPU. These patches add a `loadForFeatureCentroids` loader option that retains
those typed arrays for 3D Tiles content.

The retained arrays are consumed by
[web-app/src/synchro/FeatureCentroidExtractor.ts](../web-app/src/synchro/FeatureCentroidExtractor.ts),
which computes each feature's world-space (ECEF) centroid as tiles load. Those
centroids place extracted GLBs at the correct position. The raw arrays are
released again immediately after centroids are computed
([web-app/src/main.ts](../web-app/src/main.ts)) to avoid retaining memory.

| Change | File | Purpose |
|--------|------|---------|
| 1 | `CPUStylingStageFS.js` | White-preserving, linear-space blend (modern glTF path) |
| 2 | `Cesium3DTileBatchTable.js` | Same blend fix in `getDefaultShader()` |
| 3 | `Cesium3DTileBatchTable.js` | Guard `HIGHLIGHT` multiply against white in `modifyDiffuse()` |
| 4 | `GltfLoader.js` | Add `loadForFeatureCentroids` constructor option |
| 5 | `GltfLoader.js` | Store `_loadForFeatureCentroids` flag |
| 6 | `GltfLoader.js` | Retain POSITION + FEATURE_ID typed arrays when flag set |
| 7 | `Model.js` | Pass `loadForFeatureCentroids` for 3D Tiles content |

---

## When can the patches be removed?

The patches were written against **CesiumJS 1.139** (the app currently runs
`cesium ^1.142.0`). They remain necessary as of June 2026. Two upstream
developments could eventually replace them:

- **Time-Dynamic 3D Tiles** — tracked in
  [CesiumGS/cesium#12717](https://github.com/CesiumGS/cesium/issues/12717)
  (Open, assigned, proof-of-concept branch only). This targets swapping tile
  *content* over time via three **draft** spec extensions
  (`3DTILES_implicit_tiling_custom_template_variables`,
  `3DTILES_implicit_tiling_multiple_contents`, `3DTILES_time_dynamic`). Note this
  swaps content rather than applying arbitrary per-element transforms, so it may
  only partially replace the GLB approach.
- **A public per-feature data / per-tile transform API** — none exists today.

### Per-version audit checklist

When bumping CesiumJS, verify:

1. **Patches still apply** — run `npm install` (or
   `npx tsx scripts/apply-cesium-patch.ts`) from `web-app/` and confirm all 7
   report `OK`/`SKIP`. A `FAIL` means a version changed the anchor text and the
   `original` strings need re-anchoring (the patch logic stays valid).
2. **Changelog** ([docs/CHANGES.md](./CHANGES.md)) grep for: `time.dynamic`,
   `3DTILES_time_dynamic`, `implicit_tiling_multiple_contents`, per-tile transform
   APIs, or feature-color/`colorBlend` changes.
3. **Issue #12717 "Development" section** — a linked PR or assigned milestone is
   the early signal the feature is actually landing.

Until those land in a released version, both the patches and the GLB extraction
pipeline remain required.
