/**
 * Extracts per-feature world-space (ECEF) centroids from a loaded Cesium3DTileset.
 *
 * REQUIRES the CesiumJS patch (Changes 4–7 in apply-cesium-patch.ts) that retains
 * POSITION and FEATURE_ID typed arrays for 3D Tiles content. Without the patch,
 * typed arrays are released after GPU upload and centroids cannot be computed.
 *
 * Usage:
 *   tileset.tileLoad.addEventListener((tile) => {
 *     const centroids = extractTileFeatureCentroids(tile);
 *     // centroids is Map<number, Cartesian3> (featureId → world ECEF)
 *   });
 */

import {
  Cartesian3,
  Cesium3DTile,
} from "cesium";

// ── CesiumJS internal type stubs (private APIs) ──────────────────────

interface CesiumAttribute {
  semantic: string;
  setIndex?: number;
  typedArray?: Float32Array | Uint8Array | Uint16Array | Uint32Array | Int8Array | Int16Array;
  count: number;
  min?: Cartesian3;
  max?: Cartesian3;
}

interface CesiumFeatureIdAttribute {
  setIndex: number;
  positionalLabel: string;
  featureCount: number;
}

interface CesiumFeatureIdImplicitRange {
  offset: number;
  repeat: number;
  featureCount: number;
  positionalLabel: string;
}

interface CesiumPrimitive {
  attributes: CesiumAttribute[];
  featureIds: Array<CesiumFeatureIdAttribute | CesiumFeatureIdImplicitRange | unknown>;
}

interface CesiumRuntimePrimitive {
  primitive: CesiumPrimitive;
}

interface CesiumRuntimeNode {
  computedTransform: number[] | Float64Array;
  runtimePrimitives: CesiumRuntimePrimitive[];
}

interface CesiumSceneGraph {
  _runtimeNodes: Array<CesiumRuntimeNode | undefined>;
  _axisCorrectionMatrix: number[] | Float64Array;
}

interface CesiumModel {
  _sceneGraph: CesiumSceneGraph;
  featureTableId: number;
  featureTables: Array<{ featuresLength: number }>;
}

interface CesiumTileContent {
  _model: CesiumModel;
  featuresLength: number;
}

// ── Semantic constants (matching CesiumJS VertexAttributeSemantic) ────

const POSITION_SEMANTIC = "POSITION";
const FEATURE_ID_SEMANTIC = "_FEATURE_ID";

// ── Helpers ──────────────────────────────────────────────────────────

function isFeatureIdAttribute(
  fid: unknown,
): fid is CesiumFeatureIdAttribute {
  return (
    fid != null &&
    typeof fid === "object" &&
    "setIndex" in fid &&
    typeof (fid as CesiumFeatureIdAttribute).setIndex === "number" &&
    !("repeat" in fid)
  );
}

function isFeatureIdImplicitRange(
  fid: unknown,
): fid is CesiumFeatureIdImplicitRange {
  return (
    fid != null &&
    typeof fid === "object" &&
    "repeat" in fid &&
    typeof (fid as CesiumFeatureIdImplicitRange).repeat === "number"
  );
}

/**
 * Multiply a column-major 4×4 matrix by a 3D point (w=1) and store in result.
 */
function multiplyByPoint(
  m: number[] | Float64Array,
  px: number,
  py: number,
  pz: number,
): [number, number, number] {
  return [
    m[0] * px + m[4] * py + m[8] * pz + m[12],
    m[1] * px + m[5] * py + m[9] * pz + m[13],
    m[2] * px + m[6] * py + m[10] * pz + m[14],
  ];
}

/**
 * Multiply two 4×4 column-major matrices: result = A × B.
 */
function multiply4x4(
  a: number[] | Float64Array,
  b: number[] | Float64Array,
): Float64Array {
  const r = new Float64Array(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      r[col * 4 + row] =
        a[0 * 4 + row] * b[col * 4 + 0] +
        a[1 * 4 + row] * b[col * 4 + 1] +
        a[2 * 4 + row] * b[col * 4 + 2] +
        a[3 * 4 + row] * b[col * 4 + 3];
    }
  }
  return r;
}

// ── Public API ───────────────────────────────────────────────────────

/**
 * Compute per-feature centroids in world space (ECEF) for all features
 * in the given tile's content.
 *
 * Returns a Map from tile-local featureId (0..N-1) to a world-space
 * Cartesian3. Features with no vertices are omitted from the Map.
 *
 * Call this from a `tileset.tileLoad` listener after the tile has loaded.
 *
 * @param tile - A Cesium3DTile whose content is loaded
 * @returns Map of featureId → Cartesian3 (ECEF), or null if extraction failed
 */
export function extractTileFeatureCentroids(
  tile: Cesium3DTile,
): Map<number, Cartesian3> | null {
  const content = tile.content as unknown as CesiumTileContent;
  if (!content?._model) return null;

  const model = content._model;
  const sceneGraph = model._sceneGraph;
  if (!sceneGraph) return null;

  const featureTableId = model.featureTableId;
  const featureTable = model.featureTables?.[featureTableId];
  if (!featureTable) return null;

  const featuresLength = featureTable.featuresLength;
  if (featuresLength === 0) return null;

  // Accumulators: sum of positions and count per feature
  const sums = new Float64Array(featuresLength * 3);
  const counts = new Uint32Array(featuresLength);

  const runtimeNodes = sceneGraph._runtimeNodes;
  const axisCorrection = sceneGraph._axisCorrectionMatrix;

  for (let n = 0; n < runtimeNodes.length; n++) {
    const runtimeNode = runtimeNodes[n];
    if (!runtimeNode) continue;

    // Combined: axisCorrectionMatrix × nodeTransform
    const nodeTransform = runtimeNode.computedTransform;
    const combinedLocal = multiply4x4(axisCorrection, nodeTransform);

    for (let p = 0; p < runtimeNode.runtimePrimitives.length; p++) {
      const rp = runtimeNode.runtimePrimitives[p];
      const primitive = rp.primitive;

      // Find POSITION attribute with retained typedArray
      let posAttr: CesiumAttribute | null = null;
      for (const attr of primitive.attributes) {
        if (attr.semantic === POSITION_SEMANTIC && attr.typedArray) {
          posAttr = attr;
          break;
        }
      }
      if (!posAttr || !posAttr.typedArray) continue;

      // Find the feature-ID mapping for this primitive
      const featureIdSet = primitive.featureIds[featureTableId] ?? primitive.featureIds[0];
      if (!featureIdSet) continue;

      const posArray = posAttr.typedArray;
      const vertexCount = posAttr.count;

      // Build the vertex → featureId lookup
      let getFeatureId: ((v: number) => number) | null = null;

      if (isFeatureIdAttribute(featureIdSet)) {
        // Look for the FEATURE_ID_n attribute with matching setIndex
        let fidAttr: CesiumAttribute | null = null;
        for (const attr of primitive.attributes) {
          if (
            attr.semantic === FEATURE_ID_SEMANTIC &&
            attr.setIndex === featureIdSet.setIndex &&
            attr.typedArray
          ) {
            fidAttr = attr;
            break;
          }
        }
        if (!fidAttr?.typedArray) continue;
        const fidArray = fidAttr.typedArray;
        getFeatureId = (v: number) => fidArray[v];
      } else if (isFeatureIdImplicitRange(featureIdSet)) {
        const repeat = featureIdSet.repeat;
        const offset = featureIdSet.offset;
        getFeatureId = (v: number) => offset + Math.floor(v / repeat);
      } else {
        // FeatureIdTexture — GPU-only, cannot extract on CPU
        continue;
      }

      // Accumulate vertex positions per feature
      const m = combinedLocal;
      for (let v = 0; v < vertexCount; v++) {
        const fid = getFeatureId(v);
        if (fid < 0 || fid >= featuresLength) continue;

        // Position in glTF local space (tightly packed vec3)
        const px = posArray[v * 3];
        const py = posArray[v * 3 + 1];
        const pz = posArray[v * 3 + 2];

        // Transform by (axisCorrectionMatrix × nodeTransform) → model space
        const [mx, my, mz] = multiplyByPoint(m, px, py, pz);

        sums[fid * 3] += mx;
        sums[fid * 3 + 1] += my;
        sums[fid * 3 + 2] += mz;
        counts[fid]++;
      }
    }
  }

  // Convert accumulated sums → averaged model-space centroids,
  // then transform by tile.computedTransform → ECEF world space
  const tileTransform = (tile as unknown as { computedTransform: number[] | Float64Array })
    .computedTransform;
  const result = new Map<number, Cartesian3>();

  for (let f = 0; f < featuresLength; f++) {
    if (counts[f] === 0) continue;

    // Model-space centroid
    const cx = sums[f * 3] / counts[f];
    const cy = sums[f * 3 + 1] / counts[f];
    const cz = sums[f * 3 + 2] / counts[f];

    // tile.computedTransform includes tileset.modelMatrix → produces ECEF
    const [wx, wy, wz] = multiplyByPoint(tileTransform, cx, cy, cz);
    result.set(f, new Cartesian3(wx, wy, wz));
  }

  return result;
}

/**
 * Convenience: compute centroids for ALL currently-loaded tiles in a tileset.
 *
 * @param tileset - A Cesium3DTileset
 * @returns Map of `${tileUrl}:${featureId}` → Cartesian3 (ECEF)
 */
export function extractAllFeatureCentroids(
  tileset: { _selectedTiles: Cesium3DTile[] },
): Map<string, Cartesian3> {
  const allCentroids = new Map<string, Cartesian3>();
  const selectedTiles = tileset._selectedTiles;

  for (const tile of selectedTiles) {
    const tileCentroids = extractTileFeatureCentroids(tile);
    if (!tileCentroids) continue;

    const tileUrl = (tile.content as unknown as { url?: string })?.url ?? "unknown";
    for (const [fid, pos] of tileCentroids) {
      allCentroids.set(`${tileUrl}:${fid}`, pos);
    }
  }

  return allCentroids;
}

/**
 * Get the world-space (ECEF) centroid of a specific feature by its
 * Cesium3DTileFeature reference.
 *
 * @param feature - A Cesium3DTileFeature obtained from picking or iteration
 * @returns Cartesian3 in ECEF, or null if extraction failed
 */
export function getFeatureWorldPosition(
  feature: { featureId: number; content: unknown },
): Cartesian3 | null {
  const content = feature.content as unknown as CesiumTileContent & { _tile: Cesium3DTile };
  if (!content?._model) return null;

  const tile = (content as unknown as { _tile: Cesium3DTile })._tile;
  const centroids = extractTileFeatureCentroids(tile);
  if (!centroids) return null;

  return centroids.get(feature.featureId) ?? null;
}

/**
 * Release the POSITION and FEATURE_ID typed arrays retained by the CesiumJS
 * patch after centroids have been computed. Call this once per tile after
 * {@link extractTileFeatureCentroids} to free the CPU-side vertex data that
 * is no longer needed (the GPU buffers remain intact for rendering).
 *
 * @param tile - A Cesium3DTile whose centroid data has already been extracted
 */
export function releaseCentroidArrays(tile: Cesium3DTile): void {
  const content = tile.content as unknown as CesiumTileContent;
  const model = content?._model;
  if (!model?._sceneGraph) return;

  for (const runtimeNode of model._sceneGraph._runtimeNodes) {
    if (!runtimeNode) continue;
    for (const rp of runtimeNode.runtimePrimitives) {
      for (const attr of rp.primitive.attributes) {
        if (
          (attr.semantic === POSITION_SEMANTIC ||
            attr.semantic === FEATURE_ID_SEMANTIC) &&
          attr.typedArray
        ) {
          attr.typedArray = undefined as never;
        }
      }
    }
  }
}
