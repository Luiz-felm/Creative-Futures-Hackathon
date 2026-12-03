/// <reference types="node" />
/**
 * Post-install patch script for CesiumJS engine files.
 *
 * Patches applied:
 *   1–3: Color blending — sentinel-based conditional replace so that:
 *        - White features (all RGB ≥ 0.99) preserve original material.
 *        - Non-white features fully replace material color.
 *        - Feature colors are converted to linear space for pre-lighting blending.
 *   4–7: Feature centroid support — retain POSITION + FEATURE_ID typed arrays
 *        for 3D Tiles so per-feature world coordinates can be computed at runtime.
 *
 * Run automatically via the `postinstall` npm hook.
 */

import { readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const require = createRequire(import.meta.url);

const ENGINE_ROOT = resolve(
  dirname(require.resolve("@cesium/engine/package.json")),
  "Source",
);

// ── Patch definitions ──────────────────────────────────────────────────

interface PatchDef {
  file: string;
  label: string;
  original: string;
  patched: string;
}

const patches: PatchDef[] = [
  // ── Change 1: CPUStylingStageFS.js (modern glTF pipeline) ──
  {
    file: "Shaders/Model/CPUStylingStageFS.js",
    label: "CPUStylingStageFS — isNotWhite conditional replace",
    original: [
      "    float highlight = ceil(model_colorBlend);\\n\\",
      "    material.diffuse *= mix(featureColor.rgb, vec3(1.0), highlight);\\n\\",
    ].join("\n"),
    patched: [
      "    // White features preserve original material regardless of blend mode (CesiumJS spec).\\n\\",
      "    float isNotWhite = 1.0 - step(0.99, featureColor.r) * step(0.99, featureColor.g) * step(0.99, featureColor.b);\\n\\",
      "    // Convert feature color to linear space to match material.diffuse (pre-lighting).\\n\\",
      "    #ifdef HDR\\n\\",
      "    vec3 linearFeatureColor = featureColor.rgb;\\n\\",
      "    #else\\n\\",
      "    vec3 linearFeatureColor = czm_srgbToLinear(featureColor.rgb);\\n\\",
      "    #endif\\n\\",
      "    float blend = model_colorBlend * isNotWhite;\\n\\",
      "    material.diffuse = mix(material.diffuse, linearFeatureColor, blend);\\n\\",
      "    float highlight = ceil(blend);\\n\\",
      "    material.diffuse *= mix(linearFeatureColor, vec3(1.0), highlight);\\n\\",
    ].join("\n"),
  },

  // ── Change 2: Cesium3DTileBatchTable.js — getDefaultShader() ──
  {
    file: "Scene/Cesium3DTileBatchTable.js",
    label: "Cesium3DTileBatchTable getDefaultShader() — isNotWhite",
    original: [
      "    `    float highlight = ceil(tile_colorBlend); \\n` +",
      "    `    out_FragColor.rgb *= mix(tile_featureColor.rgb, vec3(1.0), highlight); \\n` +",
    ].join("\n"),
    patched: [
      "    `    float isNotWhite = 1.0 - step(0.99, tile_featureColor.r) * step(0.99, tile_featureColor.g) * step(0.99, tile_featureColor.b); \\n` +",
      "    `    float blend = tile_colorBlend * isNotWhite; \\n` +",
      "    `    out_FragColor.rgb = mix(out_FragColor.rgb, tile_featureColor.rgb, blend); \\n` +",
      "    `    float highlight = ceil(blend); \\n` +",
      "    `    out_FragColor.rgb *= mix(tile_featureColor.rgb, vec3(1.0), highlight); \\n` +",
    ].join("\n"),
  },

  // ── Change 3: Cesium3DTileBatchTable.js — modifyDiffuse() highlight var ──
  {
    file: "Scene/Cesium3DTileBatchTable.js",
    label: "Cesium3DTileBatchTable modifyDiffuse() — isNotWhite",
    original: [
      '    "    float highlight = ceil(tile_colorBlend); \\n" +',
      '    "    out_FragColor.rgb *= mix(tile_featureColor.rgb, vec3(1.0), highlight); \\n";',
    ].join("\n"),
    patched: [
      '    "    float isNotWhite = 1.0 - step(0.99, tile_featureColor.r) * step(0.99, tile_featureColor.g) * step(0.99, tile_featureColor.b); \\n" +',
      '    "    float highlight = ceil(tile_colorBlend * isNotWhite); \\n" +',
      '    "    out_FragColor.rgb *= mix(tile_featureColor.rgb, vec3(1.0), highlight); \\n";',
    ].join("\n"),
    // Note: modifyDiffuse path already has tile_diffuse_final() which handles
    // REPLACE/MIX mode pre-rendering. We only guard the HIGHLIGHT multiply with
    // isNotWhite (so white features aren't tinted). No post-render mix needed.
  },

  // ── Change 4: GltfLoader constructor — add loadForFeatureCentroids option ──
  {
    file: "Scene/GltfLoader.js",
    label: "GltfLoader constructor — loadForFeatureCentroids option",
    original: [
      "      loadForClassification = false,",
      "      renameBatchIdSemantic = false,",
      "    } = options;",
    ].join("\n"),
    patched: [
      "      loadForClassification = false,",
      "      loadForFeatureCentroids = false,",
      "      renameBatchIdSemantic = false,",
      "    } = options;",
    ].join("\n"),
  },

  // ── Change 5: GltfLoader constructor — store _loadForFeatureCentroids flag ──
  {
    file: "Scene/GltfLoader.js",
    label: "GltfLoader constructor — store _loadForFeatureCentroids",
    original: [
      "    this._loadForClassification = loadForClassification;",
      "    this._renameBatchIdSemantic = renameBatchIdSemantic;",
    ].join("\n"),
    patched: [
      "    this._loadForClassification = loadForClassification;",
      "    this._loadForFeatureCentroids = loadForFeatureCentroids;",
      "    this._renameBatchIdSemantic = renameBatchIdSemantic;",
    ].join("\n"),
  },

  // ── Change 6: GltfLoader loadVertexAttribute — retain POSITION + FEATURE_ID typed arrays ──
  {
    file: "Scene/GltfLoader.js",
    label: "GltfLoader loadVertexAttribute — retain typed arrays for centroids",
    original: [
      "  const loadTypedArrayForClassification =",
      "    loader._loadForClassification && isFeatureIdAttribute;",
      "",
      "  // Whether the final output should be a buffer or typed array",
      "  // after loading and post-processing.",
      "  const outputTypedArrayOnly = loader._loadAttributesAsTypedArray;",
      "  const outputBuffer = !outputTypedArrayOnly;",
      "  const outputTypedArray =",
      "    outputTypedArrayOnly ||",
      "    loadTypedArrayFor2D ||",
      "    loadTypedArrayForPicking ||",
      "    loadTypedArrayForClassification;",
    ].join("\n"),
    patched: [
      "  const loadTypedArrayForClassification =",
      "    loader._loadForClassification && isFeatureIdAttribute;",
      "",
      "  const loadTypedArrayForCentroids =",
      "    (isPositionAttribute || isFeatureIdAttribute) &&",
      "    loader._loadForFeatureCentroids;",
      "",
      "  // Whether the final output should be a buffer or typed array",
      "  // after loading and post-processing.",
      "  const outputTypedArrayOnly = loader._loadAttributesAsTypedArray;",
      "  const outputBuffer = !outputTypedArrayOnly;",
      "  const outputTypedArray =",
      "    outputTypedArrayOnly ||",
      "    loadTypedArrayFor2D ||",
      "    loadTypedArrayForPicking ||",
      "    loadTypedArrayForClassification ||",
      "    loadTypedArrayForCentroids;",
    ].join("\n"),
  },

  // ── Change 7: Model.js — pass loadForFeatureCentroids for 3D Tiles ──
  {
    file: "Scene/Model/Model.js",
    label: "Model._fromGltf — pass loadForFeatureCentroids for 3D Tiles",
    original: [
      "    loadForClassification: defined(options.classificationType),",
      "  };",
      "",
      "  const basePath = options.basePath",
    ].join("\n"),
    patched: [
      "    loadForClassification: defined(options.classificationType),",
      "    loadForFeatureCentroids: defined(options.content),",
      "  };",
      "",
      "  const basePath = options.basePath",
    ].join("\n"),
  },
];

// ── Patch application ──────────────────────────────────────────────────

let failures = 0;

for (const patch of patches) {
  const filePath = resolve(ENGINE_ROOT, patch.file);
  let content: string;

  try {
    content = readFileSync(filePath, "utf-8");
  } catch {
    console.error(`FAIL  ${patch.label}`);
    console.error(`      File not found: ${filePath}`);
    failures++;
    continue;
  }

  // Already patched?
  if (content.includes(patch.patched)) {
    console.log(`SKIP  ${patch.label} (already patched)`);
    continue;
  }

  // Locate original text
  if (!content.includes(patch.original)) {
    console.error(`FAIL  ${patch.label}`);
    console.error(`      Original text not found in ${patch.file}`);
    console.error(
      "      The CesiumJS version may have changed. Update the patch strings.",
    );
    failures++;
    continue;
  }

  // Apply
  const patched = content.replace(patch.original, patch.patched);

  // Verify
  if (!patched.includes(patch.patched)) {
    console.error(`FAIL  ${patch.label}`);
    console.error("      Replacement verification failed.");
    failures++;
    continue;
  }

  writeFileSync(filePath, patched, "utf-8");
  console.log(`OK    ${patch.label}`);
}

// ── Clear Vite dep pre-bundling cache ──────────────────────────────────
// Vite caches pre-bundled node_modules in .vite/deps/. Always clear it
// after patching so the dev server re-bundles from the patched sources.
const viteCache = resolve(__dirname, "../node_modules/.vite");
if (existsSync(viteCache)) {
  rmSync(viteCache, { recursive: true, force: true });
  console.log("\nCleared Vite cache (node_modules/.vite) — will re-bundle on next dev start.");
}

if (failures > 0) {
  console.error(`\n${failures} patch(es) failed. See errors above.`);
  process.exit(1);
} else {
  console.log("\nAll CesiumJS patches applied successfully.");
}
