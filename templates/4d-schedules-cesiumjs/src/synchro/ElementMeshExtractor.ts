/**
 * ElementMeshExtractor — fetches per-element mesh data via iModel RPC and
 * converts it to a minimal glTF 2.0 Binary (GLB) for loading as Cesium.Model.
 *
 * Pipeline:
 *   1. POST to IModelReadRpcInterface-3.7.0-generateElementMeshes → raw binary
 *   2. Parse LMSH chunk container → extract PLFC chunks
 *   3. Each PLFC chunk = "bg0001fb" + FlatBuffer VariantGeometry(Polyface)
 *   4. Decode Polyface: positions (Float64 iModel coords) + signed-1-based face indices
 *   5. Center positions at centroid (Float32 precision), expand indices to triangle list
 *   6. Build minimal GLB → return {glb, centroid}
 *
 * No flatbuffers npm dependency — uses an inline minimal FlatBuffer reader.
 */

import { retryWithBackoff } from "./retryWithBackoff.js";

export interface ElementMeshOptions {
  getAccessToken: () => Promise<string>;
  iTwinId: string;
  iModelId: string;
  changesetId: string;
  elementId: string;
  /** Chord tolerance in metres; lower = more detail. Default: 0.10 */
  chordTolerance?: number;
  /** Called on 429 response — lets a ConcurrencyPool reduce its limit. */
  onRateLimit?: () => void;
}

// ─────────────────────────────────────────────────────────
// iModel Connection Props — fetch globalOrigin via RPC
// ─────────────────────────────────────────────────────────

export async function queryIModelGlobalOrigin(opts: {
  getAccessToken: () => Promise<string>;
  iTwinId: string;
  iModelId: string;
  changesetId: string;
}): Promise<{ x: number; y: number; z: number }> {
  const { getAccessToken, iTwinId, iModelId, changesetId } = opts;

  const rpcUrl =
    `https://api.bentley.com/imodel/rpc/v4/mode/1` +
    `/context/${encodeURIComponent(iTwinId)}` +
    `/imodel/${encodeURIComponent(iModelId)}` +
    `/changeset/${encodeURIComponent(changesetId)}` +
    `/IModelReadRpcInterface-3.7.0-getConnectionProps`;

  const token = await getAccessToken();
  const body = JSON.stringify([
    { iTwinId, iModelId, changeset: { id: changesetId } },
  ]);

  const response = await fetch(rpcUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "text/plain; charset=utf-8",
    },
    body,
  });

  if (!response.ok) {
    console.warn(`[ElementMeshExtractor] getConnectionProps failed ${response.status}, falling back to (0,0,0)`);
    return { x: 0, y: 0, z: 0 };
  }

  const json = await response.json() as Record<string, unknown>;
  const go = json.globalOrigin as number[] | undefined;
  if (Array.isArray(go) && go.length >= 3) {
    return { x: go[0], y: go[1], z: go[2] };
  }

  console.warn("[ElementMeshExtractor] No globalOrigin in connection props, falling back to (0,0,0)", json);
  return { x: 0, y: 0, z: 0 };
}

export interface ElementMeshResult {
  /** GLB as Uint8Array (glTF 2.0 Binary) */
  glb: Uint8Array;
  /** Centroid of the mesh in iModel coordinate space (units: metres) */
  centroidIModel: { x: number; y: number; z: number };
}

/** Material properties to bake into the extracted GLB */
export interface GlbMaterialProps {
  /** Base color RGBA [0–1] */
  baseColorFactor: [number, number, number, number];
  metallicFactor: number;
  roughnessFactor: number;
  doubleSided: boolean;
  /** Optional PNG/JPEG image bytes to embed as base color texture */
  textureImage?: Uint8Array;
  /** MIME type of the embedded texture (default: "image/png") */
  textureMimeType?: string;
}

// ─────────────────────────────────────────────────────────
// 1. RPC CALL — IModelReadRpcInterface 3.7.0
// ─────────────────────────────────────────────────────────

async function fetchElementMeshBinary(opts: ElementMeshOptions): Promise<Uint8Array> {
  const { getAccessToken, iTwinId, iModelId, changesetId, elementId, chordTolerance = 0.10, onRateLimit } = opts;

  const rpcUrl =
    `https://api.bentley.com/imodel/rpc/v4/mode/1` +
    `/context/${encodeURIComponent(iTwinId)}` +
    `/imodel/${encodeURIComponent(iModelId)}` +
    `/changeset/${encodeURIComponent(changesetId)}` +
    `/IModelReadRpcInterface-3.7.0-generateElementMeshes`;

  const token = await getAccessToken();

  const body = JSON.stringify([
    { iTwinId, iModelId, changeset: { id: changesetId } },
    { source: elementId, chordTolerance, angleTolerance: 0.5 },
  ]);

  const response = await retryWithBackoff(
    () =>
      fetch(rpcUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "text/plain; charset=utf-8",
        },
        body,
      }),
    { onRateLimit },
  );

  if (!response.ok) {
    throw new Error(`generateElementMeshes RPC ${response.status}: ${await response.text()}`);
  }

  const contentType = response.headers.get("Content-Type") ?? "";
  if (contentType.includes("application/json") || contentType.includes("text/")) {
    // Might be a JSON-wrapped base64 or error response
    const text = await response.text();
    try {
      const json = JSON.parse(text) as unknown;
      // If the response is a JSON object with a `data` field that is a base64 string
      if (
        typeof json === "object" &&
        json !== null &&
        "data" in json &&
        typeof (json as Record<string, unknown>).data === "string"
      ) {
        const b64 = (json as Record<string, string>).data;
        return base64ToUint8Array(b64);
      }
    } catch {
      // not JSON
    }
    throw new Error(`Unexpected text response from generateElementMeshes: ${text.slice(0, 200)}`);
  }

  const buf = await response.arrayBuffer();
  return new Uint8Array(buf);
}

function base64ToUint8Array(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ─────────────────────────────────────────────────────────
// 2. LMSH CHUNK CONTAINER PARSER
// ─────────────────────────────────────────────────────────

interface LmshChunk {
  magic: string;  // 4-char ASCII
  data: Uint8Array;
}

/** Parse LMSH binary: sequence of [4-byte magic][4-byte LE uint32 length][data...] chunks */
function parseLmshChunks(raw: Uint8Array): LmshChunk[] {
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const chunks: LmshChunk[] = [];
  let pos = 0;

  while (pos + 8 <= raw.byteLength) {
    const magic = String.fromCharCode(raw[pos], raw[pos + 1], raw[pos + 2], raw[pos + 3]);
    const length = view.getUint32(pos + 4, true); // little-endian
    pos += 8;

    if (pos + length > raw.byteLength) break;

    chunks.push({ magic, data: raw.subarray(pos, pos + length) });
    pos += length;
  }

  return chunks;
}

// ─────────────────────────────────────────────────────────
// 3. INLINE MINIMAL FLATBUFFER READER
//    Mirrors flatbuffers.ByteBuffer API needed for BGFBAccessors
// ─────────────────────────────────────────────────────────

class FB {
  private dv: DataView;
  private bytes: Uint8Array;
  pos: number;

  constructor(bytes: Uint8Array, startPos = 0) {
    this.bytes = bytes;
    this.dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.pos = startPos;
  }

  readInt32(offset: number): number {
    return this.dv.getInt32(offset, true);
  }

  readUint32(offset: number): number {
    return this.dv.getUint32(offset, true);
  }

  readFloat64(offset: number): number {
    return this.dv.getFloat64(offset, true);
  }

  readInt16(offset: number): number {
    return this.dv.getInt16(offset, true);
  }

  readUint8(offset: number): number {
    return this.dv.getUint8(offset);
  }

  readInt8(offset: number): number {
    return this.dv.getInt8(offset);
  }

  /** FlatBuffer vtable offset lookup: returns field offset (0 if missing) */
  __offset(bbPos: number, vtableOffset: number): number {
    const vtable = bbPos - this.readInt32(bbPos);
    const vtableSize = this.readInt16(vtable);
    return vtableOffset < vtableSize ? this.readInt16(vtable + vtableOffset) : 0;
  }

  /** Resolve vector start address (absolute offset to first element) */
  __vector(offset: number): number {
    return offset + this.readInt32(offset) + 4;
  }

  /** Resolve vector element count */
  __vector_len(offset: number): number {
    return this.readInt32(offset + this.readInt32(offset));
  }

  /** Follow an indirect (relative offset), returning absolute position of pointee */
  __indirect(offset: number): number {
    return offset + this.readInt32(offset);
  }

  /** Read a Float64 vector starting at field vtableOffset of table bbPos */
  float64Vec(bbPos: number, vtableOffset: number): Float64Array | null {
    const vt = this.__offset(bbPos, vtableOffset);
    if (!vt) return null;
    const ptr = bbPos + vt;
    const start = this.__vector(ptr);
    const len = this.__vector_len(ptr);
    return new Float64Array(this.bytes.buffer, this.bytes.byteOffset + start, len);
  }

  /** Read an Int32 vector starting at field vtableOffset of table bbPos */
  int32Vec(bbPos: number, vtableOffset: number): Int32Array | null {
    const vt = this.__offset(bbPos, vtableOffset);
    if (!vt) return null;
    const ptr = bbPos + vt;
    const start = this.__vector(ptr);
    const len = this.__vector_len(ptr);
    return new Int32Array(this.bytes.buffer, this.bytes.byteOffset + start, len);
  }

  /** Read a scalar Int32 field of table bbPos at vtableOffset */
  int32Field(bbPos: number, vtableOffset: number, defaultValue = 0): number {
    const vt = this.__offset(bbPos, vtableOffset);
    return vt ? this.readInt32(bbPos + vt) : defaultValue;
  }

  /** Read a scalar Uint8 field of table bbPos at vtableOffset */
  uint8Field(bbPos: number, vtableOffset: number, defaultValue = 0): number {
    const vt = this.__offset(bbPos, vtableOffset);
    return vt ? this.readUint8(bbPos + vt) : defaultValue;
  }

  /** Read a Uint32 vector starting at field vtableOffset of table bbPos */
  uint32Vec(bbPos: number, vtableOffset: number): Uint32Array | null {
    const vt = this.__offset(bbPos, vtableOffset);
    if (!vt) return null;
    const ptr = bbPos + vt;
    const start = this.__vector(ptr);
    const len = this.__vector_len(ptr);
    return new Uint32Array(this.bytes.buffer, this.bytes.byteOffset + start, len);
  }
}

// ─────────────────────────────────────────────────────────
// 4. FLATBUFFER POLYFACE DECODER
//    BentleyGeometryFlatBuffer PLFC chunk structure:
//      [8-byte signature "bg0001fb"] [FlatBuffer VariantGeometry root]
//    VariantGeometry vtable offsets:
//      4 = geometryType (uint8, 13 = tagPolyface)
//      6 = geometry (union offset to Polyface table)
//    Polyface vtable offsets (from @itwin/core-geometry BGFBAccessors.js):
//      4  = point       (Float64[], interleaved XYZ)
//      6  = param       (Float64[], interleaved UV)
//      8  = normal      (Float64[], interleaved XYZ)
//      10 = doubleColor (Float64[])
//      12 = intColor    (Uint32[], packed 0xTTBBGGRR)
//      14 = pointIndex  (Int32[], signed-1-based)
//      16 = paramIndex  (Int32[], signed-1-based)
//      18 = normalIndex (Int32[], signed-1-based)
//      20 = colorIndex  (Int32[], signed-1-based)
//      22 = colorTable  (Int32[])
//      24 = numPerFace  (Int32, 0 = variable)
//      26 = numPerRow   (Int32)
//      28 = meshStyle   (Int32)
//      30 = twoSided    (Bool)
// ─────────────────────────────────────────────────────────

// Signature bytes: ASCII "bg0001fb"
const BGFB_SIGNATURE = new Uint8Array([98, 103, 48, 48, 48, 49, 102, 98]);
const BGFB_SIG_LEN = 8;

export interface DecodedPolyface {
  /** XYZ positions as Float64, length = 3 * numVertices */
  positions: Float64Array;
  /** Normal XYZ as Float64, may be null */
  normals: Float64Array | null;
  /** Per-vertex UV coordinates as Float64 [U,V,...], length = 2 * numVertices. Null if not present. */
  uvs: Float64Array | null;
  /** Per-vertex RGBA colors as Uint8 [R,G,B,A,...], length = 4 * numVertices. Null if not present. */
  vertexColors: Uint8Array | null;
  /** 0-based vertex indices, length = 3 * numTriangles */
  triangleIndices: Uint32Array;
}

function decodePlfc(data: Uint8Array): DecodedPolyface | null {
  // Check signature
  for (let i = 0; i < BGFB_SIG_LEN; i++) {
    if (data[i] !== BGFB_SIGNATURE[i]) {
      console.warn("[ElementMeshExtractor] PLFC chunk missing bg0001fb signature");
      return null;
    }
  }

  const fb = new FB(data, BGFB_SIG_LEN);

  // Read VariantGeometry root
  const rootOffset = fb.readInt32(BGFB_SIG_LEN) + BGFB_SIG_LEN;

  // VariantGeometry.geometryType() → vtable offset 4, uint8
  const geomType = fb.uint8Field(rootOffset, 4, 0);
  if (geomType !== 13 /* tagPolyface */) {
    console.warn(`[ElementMeshExtractor] PLFC geomType=${geomType}, expected 13 (Polyface)`);
    return null;
  }

  // VariantGeometry.geometry() → vtable offset 6, union offset → Polyface table
  const geomVT = fb.__offset(rootOffset, 6);
  if (!geomVT) return null;
  const polyfacePos = fb.__indirect(rootOffset + geomVT);

  // ── DEBUG: Dump Polyface vtable to see which fields are populated ──
  if (decodePlfc._dumpCount < 2) {
    decodePlfc._dumpCount++;
    const vtableFields: string[] = [];
    for (let vtOff = 4; vtOff <= 30; vtOff += 2) {
      const fieldOff = fb.__offset(polyfacePos, vtOff);
      vtableFields.push(`vt[${vtOff}]=${fieldOff}`);
    }

    // Try reading vectors at every even offset 4–24 to see which are populated
    for (let vtOff = 4; vtOff <= 24; vtOff += 2) {
      const fieldOff = fb.__offset(polyfacePos, vtOff);
      if (fieldOff === 0) continue;
    }
  }

  // Polyface.point → vtable offset 4, Float64[]
  const positions = fb.float64Vec(polyfacePos, 4);
  if (!positions || positions.length === 0) return null;

  // Polyface.normal → vtable offset 8, Float64[]
  const normals = fb.float64Vec(polyfacePos, 8);

  // Polyface.param → vtable offset 6 (!), Float64[] (UV coordinates, interleaved UV pairs)
  const param = fb.float64Vec(polyfacePos, 6);

  // Polyface.intColor → vtable offset 12, Uint32[] (packed 0xTTBBGGRR)
  const intColor = fb.uint32Vec(polyfacePos, 12);

  // Polyface.pointIndex → vtable offset 14, Int32[]
  const pointIndex = fb.int32Vec(polyfacePos, 14);
  if (!pointIndex || pointIndex.length === 0) return null;

  // Polyface.paramIndex → vtable offset 16, Int32[] (signed-1-based, parallels pointIndex)
  const paramIndex = fb.int32Vec(polyfacePos, 16);

  // Polyface.colorIndex → vtable offset 20, Int32[] (signed-1-based, parallels pointIndex)
  const colorIndex = fb.int32Vec(polyfacePos, 20);

  // Polyface.numPerFace → vtable offset 24, Int32
  const numPerFace = fb.int32Field(polyfacePos, 24, 0);

  // Expand face indices to triangle list
  const triangleIndices = expandIndicesToTriangles(pointIndex, numPerFace);

  // Expand per-vertex colors if available
  let vertexColors: Uint8Array | null = null;
  if (intColor && intColor.length > 0) {
    const numVerts = positions.length / 3;
    vertexColors = new Uint8Array(numVerts * 4);

    if (colorIndex && colorIndex.length > 0) {
      // Color indices parallel point indices — map via the same signed-1-based convention
      // Build per-vertex color by walking indices in parallel with pointIndex
      const vertexColorMap = new Map<number, number>(); // vertex → color index (0-based)
      for (let i = 0; i < pointIndex.length && i < colorIndex.length; i++) {
        const pv = pointIndex[i];
        const cv = colorIndex[i];
        if (pv === 0 || cv === 0) continue; // face terminator or padding
        const vertIdx = pv > 0 ? pv - 1 : -pv - 1;
        const colIdx = cv > 0 ? cv - 1 : -cv - 1;
        if (!vertexColorMap.has(vertIdx)) {
          vertexColorMap.set(vertIdx, colIdx);
        }
      }
      for (const [vertIdx, colIdx] of vertexColorMap) {
        if (colIdx < intColor.length && vertIdx < numVerts) {
          const packed = intColor[colIdx];
          // iModel packed color: 0xTTBBGGRR (T=transparency, not alpha)
          vertexColors[vertIdx * 4 + 0] = packed & 0xFF;         // R
          vertexColors[vertIdx * 4 + 1] = (packed >> 8) & 0xFF;  // G
          vertexColors[vertIdx * 4 + 2] = (packed >> 16) & 0xFF; // B
          const transparency = (packed >> 24) & 0xFF;
          vertexColors[vertIdx * 4 + 3] = 255 - transparency;    // A = 255 - T
        }
      }
    } else {
      // No colorIndex — apply first color to all vertices (single-color mesh)
      const packed = intColor[0];
      const r = packed & 0xFF;
      const g = (packed >> 8) & 0xFF;
      const b = (packed >> 16) & 0xFF;
      const t = (packed >> 24) & 0xFF;
      const a = 255 - t;
      for (let v = 0; v < numVerts; v++) {
        vertexColors[v * 4 + 0] = r;
        vertexColors[v * 4 + 1] = g;
        vertexColors[v * 4 + 2] = b;
        vertexColors[v * 4 + 3] = a;
      }
    }
  }

  // Expand per-vertex UVs if available
  let uvs: Float64Array | null = null;
  if (param && param.length > 0) {
    const numVerts = positions.length / 3;
    uvs = new Float64Array(numVerts * 2);

    if (paramIndex && paramIndex.length > 0) {
      // paramIndex parallels pointIndex — map vertex → UV index
      for (let i = 0; i < pointIndex.length && i < paramIndex.length; i++) {
        const pv = pointIndex[i];
        const uvi = paramIndex[i];
        if (pv === 0 || uvi === 0) continue;
        const vertIdx = pv > 0 ? pv - 1 : -pv - 1;
        const uvIdx = uvi > 0 ? uvi - 1 : -uvi - 1;
        if (vertIdx < numVerts && uvIdx * 2 + 1 < param.length) {
          uvs[vertIdx * 2] = param[uvIdx * 2];
          uvs[vertIdx * 2 + 1] = param[uvIdx * 2 + 1];
        }
      }
    } else {
      // No paramIndex — UVs parallel positions (1:1 mapping)
      const uvCount = Math.min(numVerts, param.length / 2);
      for (let v = 0; v < uvCount; v++) {
        uvs[v * 2] = param[v * 2];
        uvs[v * 2 + 1] = param[v * 2 + 1];
      }
    }
  }

  // Compute smooth normals from triangle geometry if the FlatBuffer didn't include them
  const finalNormals = (normals && normals.length > 0)
    ? normals
    : computeSmoothNormals(positions, triangleIndices);

  return { positions, normals: finalNormals, uvs, vertexColors, triangleIndices };
}
/** Counter for vtable dump logging */
decodePlfc._dumpCount = 0;

/**
 * Convert signed-1-based FlatBuffer indices to 0-based triangle list.
 *
 * FlatBuffer convention (from BGFBReader.ts):
 *   v > 0 → vertex index = v - 1 (interior vertex of face)
 *   v < 0 → vertex index = -v - 1 (last vertex of face → terminates face)
 *   v === 0 → face terminator (variable) or padding (fixed)
 *
 * If numPerFace >= 3, all faces have exactly numPerFace vertices (0-terminated/padded);
 * otherwise variable-length faces terminated by the negative/zero convention.
 */
function expandIndicesToTriangles(signed1Based: Int32Array, numPerFace: number): Uint32Array {
  const tris: number[] = [];

  if (numPerFace >= 3) {
    // Fixed-size faces: read numPerFace values per face, skipping zeros (padding)
    const face: number[] = [];
    for (const v of signed1Based) {
      if (v === 0) continue; // padding
      const idx = v > 0 ? v - 1 : -v - 1;
      face.push(idx);
      if (face.length === numPerFace) {
        fanTriangulate(face, tris);
        face.length = 0;
      }
    }
  } else {
    // Variable-size faces: terminated by v < 0 or v === 0
    const face: number[] = [];
    for (const v of signed1Based) {
      if (v === 0) {
        // face terminator (zero-based)
        if (face.length >= 3) fanTriangulate(face, tris);
        face.length = 0;
      } else if (v > 0) {
        face.push(v - 1);
      } else /* v < 0 */ {
        face.push(-v - 1); // last vertex of face
        if (face.length >= 3) fanTriangulate(face, tris);
        face.length = 0;
      }
    }
  }

  return new Uint32Array(tris);
}

/** Add (i0, i1, i2), (i0, i2, i3), ... triangles for a fan */
function fanTriangulate(face: number[], tris: number[]): void {
  const i0 = face[0];
  for (let j = 1; j + 1 < face.length; j++) {
    tris.push(i0, face[j], face[j + 1]);
  }
}

/**
 * Compute smooth (area-weighted) vertex normals from positions and triangle indices.
 * Each face's cross-product (whose magnitude ∝ triangle area) is accumulated at its
 * three vertices, then normalised.  This gives smooth shading across shared edges.
 */
function computeSmoothNormals(positions: Float64Array, triangleIndices: Uint32Array): Float64Array {
  const numVerts = positions.length / 3;
  const normals = new Float64Array(numVerts * 3); // zero-initialised

  for (let i = 0; i < triangleIndices.length; i += 3) {
    const i0 = triangleIndices[i];
    const i1 = triangleIndices[i + 1];
    const i2 = triangleIndices[i + 2];

    // Edge vectors from i0
    const ax = positions[i1 * 3]     - positions[i0 * 3];
    const ay = positions[i1 * 3 + 1] - positions[i0 * 3 + 1];
    const az = positions[i1 * 3 + 2] - positions[i0 * 3 + 2];
    const bx = positions[i2 * 3]     - positions[i0 * 3];
    const by = positions[i2 * 3 + 1] - positions[i0 * 3 + 1];
    const bz = positions[i2 * 3 + 2] - positions[i0 * 3 + 2];

    // Cross product (unnormalised — magnitude = 2 × triangle area)
    const nx = ay * bz - az * by;
    const ny = az * bx - ax * bz;
    const nz = ax * by - ay * bx;

    // Accumulate at each vertex of the triangle
    normals[i0 * 3] += nx; normals[i0 * 3 + 1] += ny; normals[i0 * 3 + 2] += nz;
    normals[i1 * 3] += nx; normals[i1 * 3 + 1] += ny; normals[i1 * 3 + 2] += nz;
    normals[i2 * 3] += nx; normals[i2 * 3 + 1] += ny; normals[i2 * 3 + 2] += nz;
  }

  // Normalise each vertex normal
  for (let v = 0; v < numVerts; v++) {
    const x = normals[v * 3];
    const y = normals[v * 3 + 1];
    const z = normals[v * 3 + 2];
    const len = Math.sqrt(x * x + y * y + z * z);
    if (len > 1e-10) {
      normals[v * 3]     = x / len;
      normals[v * 3 + 1] = y / len;
      normals[v * 3 + 2] = z / len;
    } else {
      // Degenerate vertex — default to Z-up
      normals[v * 3 + 2] = 1;
    }
  }

  return normals;
}

// ─────────────────────────────────────────────────────────
// 5. GLB BUILDER
// ─────────────────────────────────────────────────────────

/**
 * Build a minimal glTF 2.0 Binary (.glb) from a list of decoded polyfaces.
 * Positions are in iModel units (float64 → float32 after centroid subtraction).
 * Returns the GLB bytes and the centroid used for the subtraction.
 */
function buildGlb(
  polyfaces: DecodedPolyface[],
  matProps: GlbMaterialProps,
): { glb: Uint8Array; centroid: { x: number; y: number; z: number } } {
  const color = matProps.baseColorFactor;
  const textureImage = matProps.textureImage ?? null;
  const textureMime = matProps.textureMimeType ?? "image/png";
  // Collect all positions, normals, UVs, colors, and triangles
  const allPositions: number[] = [];
  const allNormals: number[] = [];
  const allUVs: number[] = []; // Float32 UV pairs
  const allColors: number[] = []; // RGBA bytes 0-255
  const allTriangles: number[] = [];
  let hasNormals = true;
  let hasVertexColors = true;
  let hasUVs = true;

  for (const pf of polyfaces) {
    if (!pf.normals || pf.normals.length === 0) hasNormals = false;
    if (!pf.vertexColors || pf.vertexColors.length === 0) hasVertexColors = false;
    if (!pf.uvs || pf.uvs.length === 0) hasUVs = false;

    const base = allPositions.length / 3;
    for (let i = 0; i < pf.positions.length; i += 3) {
      allPositions.push(pf.positions[i], pf.positions[i + 1], pf.positions[i + 2]);
    }
    if (hasNormals && pf.normals) {
      for (let i = 0; i < pf.normals.length; i += 3) {
        allNormals.push(pf.normals[i], pf.normals[i + 1], pf.normals[i + 2]);
      }
    }
    if (hasUVs && pf.uvs) {
      for (let i = 0; i < pf.uvs.length; i += 2) {
        allUVs.push(pf.uvs[i], pf.uvs[i + 1]);
      }
    }
    if (hasVertexColors && pf.vertexColors) {
      for (let i = 0; i < pf.vertexColors.length; i++) {
        allColors.push(pf.vertexColors[i]);
      }
    }
    for (const idx of pf.triangleIndices) {
      allTriangles.push(idx + base);
    }
  }

  if (allPositions.length === 0 || allTriangles.length === 0) {
    throw new Error("No geometry to build GLB from");
  }

  // Compute centroid (mean of all vertices)
  let cx = 0, cy = 0, cz = 0;
  const nv = allPositions.length / 3;
  for (let i = 0; i < allPositions.length; i += 3) {
    cx += allPositions[i];
    cy += allPositions[i + 1];
    cz += allPositions[i + 2];
  }
  cx /= nv;
  cy /= nv;
  cz /= nv;

  // Build Float32 positions (centred)
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  const posF32 = new Float32Array(allPositions.length);
  for (let i = 0; i < allPositions.length; i += 3) {
    const x = allPositions[i] - cx;
    const y = allPositions[i + 1] - cy;
    const z = allPositions[i + 2] - cz;
    posF32[i] = x;
    posF32[i + 1] = y;
    posF32[i + 2] = z;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }

  const indices = new Uint32Array(allTriangles);

  // Build vertex color buffer (RGBA uint8) if available
  const colorU8 = hasVertexColors ? new Uint8Array(allColors) : null;

  // Build UV buffer (Float32 pairs) if available
  const uvF32 = hasUVs ? new Float32Array(allUVs) : null;

  // --- Binary buffer: [positions] [normals?] [uvs?] [colors?] [indices] [texture?] ---
  const posByteLen = posF32.byteLength;
  const norByteLen = hasNormals ? allNormals.length * 4 : 0;
  const uvByteLen = uvF32 ? uvF32.byteLength : 0;
  const colByteLen = colorU8 ? align4(colorU8.byteLength) : 0;
  const idxByteLen = indices.byteLength;
  const texByteLen = (textureImage && uvF32) ? align4(textureImage.byteLength) : 0;

  // Aligned offsets
  const posByteOffset = 0;
  const norByteOffset = posByteLen;
  const uvByteOffset = norByteOffset + norByteLen;
  const colByteOffset = uvByteOffset + uvByteLen;
  const idxByteOffset = align4(colByteOffset + colByteLen);
  const texByteOffset = align4(idxByteOffset + idxByteLen);
  const totalBinLen = texByteOffset + texByteLen;

  const binBuffer = new ArrayBuffer(align4(totalBinLen));
  const binView = new Uint8Array(binBuffer);
  binView.set(new Uint8Array(posF32.buffer), posByteOffset);
  if (hasNormals) {
    const norF32 = new Float32Array(allNormals);
    binView.set(new Uint8Array(norF32.buffer), norByteOffset);
  }
  if (uvF32) {
    binView.set(new Uint8Array(uvF32.buffer), uvByteOffset);
  }
  if (colorU8) {
    binView.set(colorU8, colByteOffset);
  }
  binView.set(new Uint8Array(indices.buffer), idxByteOffset);
  if (textureImage && uvF32) {
    binView.set(textureImage, texByteOffset);
  }

  // --- glTF JSON ---
  const numVertices = nv;
  const numIndices = allTriangles.length;

  // Build accessors and bufferViews dynamically
  const accessors: object[] = [];
  const bufferViews: object[] = [];
  const primitiveAttributes: Record<string, number> = {};

  // POSITION (accessor 0, bufferView 0)
  const posBvIdx = bufferViews.length;
  bufferViews.push({ buffer: 0, byteOffset: posByteOffset, byteLength: posByteLen });
  const posAccIdx = accessors.length;
  accessors.push({
    bufferView: posBvIdx,
    byteOffset: 0,
    componentType: 5126, // FLOAT
    count: numVertices,
    type: "VEC3",
    min: [minX, minY, minZ],
    max: [maxX, maxY, maxZ],
  });
  primitiveAttributes.POSITION = posAccIdx;

  // NORMAL (optional)
  if (hasNormals) {
    const norBvIdx = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset: norByteOffset, byteLength: norByteLen });
    const norAccIdx = accessors.length;
    accessors.push({
      bufferView: norBvIdx,
      byteOffset: 0,
      componentType: 5126,
      count: numVertices,
      type: "VEC3",
    });
    primitiveAttributes.NORMAL = norAccIdx;
  }

  // TEXCOORD_0 (optional — from PLFC param/paramIndex)
  if (uvF32) {
    const uvBvIdx = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset: uvByteOffset, byteLength: uvF32.byteLength });
    const uvAccIdx = accessors.length;
    accessors.push({
      bufferView: uvBvIdx,
      byteOffset: 0,
      componentType: 5126, // FLOAT
      count: numVertices,
      type: "VEC2",
    });
    primitiveAttributes.TEXCOORD_0 = uvAccIdx;
  }

  // COLOR_0 (optional — from PLFC intColor/colorIndex)
  if (colorU8) {
    const colBvIdx = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset: colByteOffset, byteLength: colorU8.byteLength });
    const colAccIdx = accessors.length;
    accessors.push({
      bufferView: colBvIdx,
      byteOffset: 0,
      componentType: 5121, // UNSIGNED_BYTE
      count: numVertices,
      type: "VEC4",
      normalized: true,
    });
    primitiveAttributes.COLOR_0 = colAccIdx;
  }

  // INDICES
  const idxBvIdx = bufferViews.length;
  bufferViews.push({ buffer: 0, byteOffset: idxByteOffset, byteLength: idxByteLen });
  const indexAccessorIndex = accessors.length;
  accessors.push({
    bufferView: idxBvIdx,
    byteOffset: 0,
    componentType: 5125, // UNSIGNED_INT
    count: numIndices,
    type: "SCALAR",
  });

  // Optionally add texture image as a bufferView/image/texture/sampler
  const images: object[] = [];
  const textures: object[] = [];
  const samplers: object[] = [];
  // When vertex colors are present, use white baseColorFactor so COLOR_0 isn't tinted.
  // glTF spec: final color = baseColorFactor * COLOR_0 (component-wise multiply).
  const effectiveColor = colorU8 ? [1.0, 1.0, 1.0, 1.0] : color;
  const pbrMetallicRoughness: Record<string, unknown> = {
    baseColorFactor: effectiveColor,
    metallicFactor: matProps.metallicFactor,
    roughnessFactor: matProps.roughnessFactor,
  };

  // Only include texture if mesh has UV coordinates — CesiumJS will generate
  // a shader expecting TEXCOORD_0 if baseColorTexture is present.
  if (textureImage && uvF32) {
    // Add bufferView for the texture image
    const texBvIndex = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset: texByteOffset, byteLength: textureImage.byteLength });

    // Add sampler (repeat wrap, linear filter)
    samplers.push({
      magFilter: 9729, // LINEAR
      minFilter: 9987, // LINEAR_MIPMAP_LINEAR
      wrapS: 10497,    // REPEAT
      wrapT: 10497,    // REPEAT
    });

    // Add image referencing the bufferView
    images.push({
      bufferView: texBvIndex,
      mimeType: textureMime,
    });

    // Add texture referencing image + sampler
    textures.push({ source: 0, sampler: 0 });

    // Reference texture in material
    pbrMetallicRoughness["baseColorTexture"] = { index: 0, texCoord: 0 };
  }

  const gltfJson: Record<string, unknown> = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [
      {
        primitives: [
          {
            attributes: primitiveAttributes,
            indices: indexAccessorIndex,
            material: 0,
            mode: 4, // TRIANGLES
          },
        ],
      },
    ],
    materials: [
      {
        pbrMetallicRoughness,
        doubleSided: matProps.doubleSided,
      },
    ],
    accessors,
    bufferViews,
    buffers: [{ byteLength: binView.byteLength }],
  };

  // Only include arrays if non-empty
  if (samplers.length > 0) gltfJson["samplers"] = samplers;
  if (images.length > 0) gltfJson["images"] = images;
  if (textures.length > 0) gltfJson["textures"] = textures;

  const jsonStr = JSON.stringify(gltfJson);
  const jsonBytes = new TextEncoder().encode(jsonStr);
  const jsonPadded = padTo4(jsonBytes, 0x20); // pad with space

  const binPadded = binView; // already aligned above

  // GLB header + chunks
  const headerLen = 12;
  const jsonChunkLen = 8 + jsonPadded.byteLength;
  const binChunkLen = 8 + binPadded.byteLength;
  const totalLen = headerLen + jsonChunkLen + binChunkLen;

  const glbBuf = new ArrayBuffer(totalLen);
  const glb8 = new Uint8Array(glbBuf);
  const glbView = new DataView(glbBuf);

  let off = 0;
  // GLB header
  glbView.setUint32(off, 0x46546C67, true); off += 4; // magic 'glTF'
  glbView.setUint32(off, 2, true);          off += 4; // version
  glbView.setUint32(off, totalLen, true);   off += 4; // length

  // JSON chunk
  glbView.setUint32(off, jsonPadded.byteLength, true); off += 4;
  glbView.setUint32(off, 0x4E4F534A, true);            off += 4; // 'JSON'
  glb8.set(jsonPadded, off); off += jsonPadded.byteLength;

  // BIN chunk
  glbView.setUint32(off, binPadded.byteLength, true); off += 4;
  glbView.setUint32(off, 0x004E4942, true);            off += 4; // 'BIN\0'
  glb8.set(binPadded, off);

  return {
    glb: new Uint8Array(glbBuf),
    centroid: { x: cx, y: cy, z: cz },
  };
}

/**
 * Build a single GLB with one mesh primitive per material group.
 * This dramatically reduces model count: one Cesium.Model per element
 * instead of one per unique material.
 */
export function buildMultiMaterialGlb(
  groups: { polyfaces: DecodedPolyface[]; matProps: GlbMaterialProps }[],
): { glb: Uint8Array; centroid: { x: number; y: number; z: number } } {
  if (groups.length === 0) throw new Error("No groups");

  // ── 1. Flatten polyfaces per group and compute global centroid ──
  interface FlatGroup {
    positions: number[];
    normals: number[];
    uvs: number[];
    colors: number[];
    triangles: number[];
    hasNormals: boolean;
    hasUVs: boolean;
    hasVertexColors: boolean;
  }
  const flats: FlatGroup[] = [];
  let totalVerts = 0;
  let gx = 0, gy = 0, gz = 0;

  for (const g of groups) {
    const f: FlatGroup = {
      positions: [], normals: [], uvs: [], colors: [], triangles: [],
      hasNormals: true, hasUVs: true, hasVertexColors: true,
    };
    for (const pf of g.polyfaces) {
      if (!pf.normals?.length) f.hasNormals = false;
      if (!pf.uvs?.length) f.hasUVs = false;
      if (!pf.vertexColors?.length) f.hasVertexColors = false;
      const base = f.positions.length / 3;
      for (let i = 0; i < pf.positions.length; i++) f.positions.push(pf.positions[i]);
      if (f.hasNormals && pf.normals) for (let i = 0; i < pf.normals.length; i++) f.normals.push(pf.normals[i]);
      if (f.hasUVs && pf.uvs) for (let i = 0; i < pf.uvs.length; i++) f.uvs.push(pf.uvs[i]);
      if (f.hasVertexColors && pf.vertexColors) for (let i = 0; i < pf.vertexColors.length; i++) f.colors.push(pf.vertexColors[i]);
      for (const idx of pf.triangleIndices) f.triangles.push(idx + base);
    }
    flats.push(f);
    const nv = f.positions.length / 3;
    for (let i = 0; i < f.positions.length; i += 3) {
      gx += f.positions[i]; gy += f.positions[i + 1]; gz += f.positions[i + 2];
    }
    totalVerts += nv;
  }
  if (totalVerts === 0) throw new Error("No geometry");
  const cx = gx / totalVerts, cy = gy / totalVerts, cz = gz / totalVerts;

  // ── 2. Build typed arrays per group ──
  interface GroupBin {
    posF32: Float32Array;
    norF32: Float32Array | null;
    uvF32: Float32Array | null;
    colU8: Uint8Array | null;
    indices: Uint32Array;
    minPos: [number, number, number];
    maxPos: [number, number, number];
    numVerts: number;
  }
  const bins: GroupBin[] = [];

  for (const f of flats) {
    const nv = f.positions.length / 3;
    const posF32 = new Float32Array(f.positions.length);
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < f.positions.length; i += 3) {
      const x = f.positions[i] - cx, y = f.positions[i + 1] - cy, z = f.positions[i + 2] - cz;
      posF32[i] = x; posF32[i + 1] = y; posF32[i + 2] = z;
      if (x < minX) minX = x; if (y < minY) minY = y; if (z < minZ) minZ = z;
      if (x > maxX) maxX = x; if (y > maxY) maxY = y; if (z > maxZ) maxZ = z;
    }
    bins.push({
      posF32,
      norF32: f.hasNormals ? new Float32Array(f.normals) : null,
      uvF32: f.hasUVs ? new Float32Array(f.uvs) : null,
      colU8: f.hasVertexColors ? new Uint8Array(f.colors) : null,
      indices: new Uint32Array(f.triangles),
      minPos: [minX, minY, minZ], maxPos: [maxX, maxY, maxZ],
      numVerts: nv,
    });
  }

  // ── 3. Compute binary layout ──
  let sharedTexImage: Uint8Array | null = null;
  let sharedTexMime = "image/png";
  for (const g of groups) {
    if (g.matProps.textureImage) {
      sharedTexImage = g.matProps.textureImage;
      sharedTexMime = g.matProps.textureMimeType ?? "image/png";
      break;
    }
  }

  interface GroupLayout { posOff: number; norOff: number; uvOff: number; colOff: number; idxOff: number }
  const layouts: GroupLayout[] = [];
  let binLen = 0;

  for (const gb of bins) {
    const l: GroupLayout = { posOff: 0, norOff: 0, uvOff: 0, colOff: 0, idxOff: 0 };
    l.posOff = align4(binLen);       binLen = l.posOff + gb.posF32.byteLength;
    if (gb.norF32) { l.norOff = binLen; binLen += gb.norF32.byteLength; }
    if (gb.uvF32) { l.uvOff = binLen; binLen += gb.uvF32.byteLength; }
    if (gb.colU8) { l.colOff = align4(binLen); binLen = l.colOff + align4(gb.colU8.byteLength); }
    l.idxOff = align4(binLen);       binLen = l.idxOff + gb.indices.byteLength;
    layouts.push(l);
  }

  let texOff = 0;
  if (sharedTexImage) { texOff = align4(binLen); binLen = texOff + align4(sharedTexImage.byteLength); }

  // ── 4. Fill binary buffer and build glTF structures ──
  const binBuffer = new ArrayBuffer(align4(binLen));
  const binBytes = new Uint8Array(binBuffer);

  const accessors: object[] = [];
  const bufferViews: object[] = [];
  const materials: object[] = [];
  const primitives: object[] = [];
  const images: object[] = [];
  const textures: object[] = [];
  const samplers: object[] = [];
  let sharedTexIdx = -1;

  if (sharedTexImage) binBytes.set(sharedTexImage, texOff);

  for (let gi = 0; gi < bins.length; gi++) {
    const gb = bins[gi], l = layouts[gi], mp = groups[gi].matProps;
    const attrs: Record<string, number> = {};

    // Write and register POSITION
    binBytes.set(new Uint8Array(gb.posF32.buffer), l.posOff);
    const posBv = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset: l.posOff, byteLength: gb.posF32.byteLength });
    attrs.POSITION = accessors.length;
    accessors.push({ bufferView: posBv, byteOffset: 0, componentType: 5126, count: gb.numVerts, type: "VEC3", min: gb.minPos, max: gb.maxPos });

    // NORMAL
    if (gb.norF32) {
      binBytes.set(new Uint8Array(gb.norF32.buffer), l.norOff);
      const bv = bufferViews.length;
      bufferViews.push({ buffer: 0, byteOffset: l.norOff, byteLength: gb.norF32.byteLength });
      attrs.NORMAL = accessors.length;
      accessors.push({ bufferView: bv, byteOffset: 0, componentType: 5126, count: gb.numVerts, type: "VEC3" });
    }

    // TEXCOORD_0
    if (gb.uvF32) {
      binBytes.set(new Uint8Array(gb.uvF32.buffer), l.uvOff);
      const bv = bufferViews.length;
      bufferViews.push({ buffer: 0, byteOffset: l.uvOff, byteLength: gb.uvF32.byteLength });
      attrs.TEXCOORD_0 = accessors.length;
      accessors.push({ bufferView: bv, byteOffset: 0, componentType: 5126, count: gb.numVerts, type: "VEC2" });
    }

    // COLOR_0
    if (gb.colU8) {
      binBytes.set(gb.colU8, l.colOff);
      const bv = bufferViews.length;
      bufferViews.push({ buffer: 0, byteOffset: l.colOff, byteLength: gb.colU8.byteLength });
      attrs.COLOR_0 = accessors.length;
      accessors.push({ bufferView: bv, byteOffset: 0, componentType: 5121, count: gb.numVerts, type: "VEC4", normalized: true });
    }

    // INDICES
    binBytes.set(new Uint8Array(gb.indices.buffer), l.idxOff);
    const idxBv = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset: l.idxOff, byteLength: gb.indices.byteLength });
    const idxAcc = accessors.length;
    accessors.push({ bufferView: idxBv, byteOffset: 0, componentType: 5125, count: gb.indices.length, type: "SCALAR" });

    // MATERIAL
    const effectiveColor = gb.colU8 ? [1.0, 1.0, 1.0, 1.0] : mp.baseColorFactor;
    const pbr: Record<string, unknown> = {
      baseColorFactor: effectiveColor,
      metallicFactor: mp.metallicFactor,
      roughnessFactor: mp.roughnessFactor,
    };
    if (mp.textureImage && gb.uvF32 && sharedTexImage) {
      if (sharedTexIdx < 0) {
        const bv = bufferViews.length;
        bufferViews.push({ buffer: 0, byteOffset: texOff, byteLength: sharedTexImage.byteLength });
        samplers.push({ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 });
        images.push({ bufferView: bv, mimeType: sharedTexMime });
        textures.push({ source: 0, sampler: 0 });
        sharedTexIdx = 0;
      }
      pbr.baseColorTexture = { index: sharedTexIdx, texCoord: 0 };
    }
    const matIdx = materials.length;
    materials.push({ pbrMetallicRoughness: pbr, doubleSided: mp.doubleSided });

    primitives.push({ attributes: attrs, indices: idxAcc, material: matIdx, mode: 4 });
  }

  // ── 5. Assemble GLB ──
  const gltfJson: Record<string, unknown> = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives }],
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: binBytes.byteLength }],
  };
  if (samplers.length > 0) gltfJson.samplers = samplers;
  if (images.length > 0) gltfJson.images = images;
  if (textures.length > 0) gltfJson.textures = textures;

  const jsonPadded = padTo4(new TextEncoder().encode(JSON.stringify(gltfJson)), 0x20);
  const headerLen = 12;
  const totalLen = headerLen + 8 + jsonPadded.byteLength + 8 + binBytes.byteLength;
  const glbBuf = new ArrayBuffer(totalLen);
  const glb8 = new Uint8Array(glbBuf);
  const dv = new DataView(glbBuf);

  let off = 0;
  dv.setUint32(off, 0x46546C67, true); off += 4;
  dv.setUint32(off, 2, true);          off += 4;
  dv.setUint32(off, totalLen, true);   off += 4;
  dv.setUint32(off, jsonPadded.byteLength, true); off += 4;
  dv.setUint32(off, 0x4E4F534A, true);            off += 4;
  glb8.set(jsonPadded, off); off += jsonPadded.byteLength;
  dv.setUint32(off, binBytes.byteLength, true); off += 4;
  dv.setUint32(off, 0x004E4942, true);            off += 4;
  glb8.set(binBytes, off);

  return { glb: new Uint8Array(glbBuf), centroid: { x: cx, y: cy, z: cz } };
}

function align4(n: number): number {
  return (n + 3) & ~3;
}

function padTo4(src: Uint8Array, padByte: number): Uint8Array {
  const padded = align4(src.byteLength);
  const out = new Uint8Array(padded);
  out.fill(padByte);
  out.set(src);
  return out;
}

// ─────────────────────────────────────────────────────────
// 6. PUBLIC API
// ─────────────────────────────────────────────────────────

/**
 * Fetch and decode an element's mesh into raw polyface data (no GLB).
 * Returns one DecodedPolyface per PLFC chunk, or null if no geometry.
 */
export async function fetchElementPolyfaces(
  opts: ElementMeshOptions,
): Promise<DecodedPolyface[] | null> {
  let rawBinary: Uint8Array;
  try {
    rawBinary = await fetchElementMeshBinary(opts);
  } catch (err) {
    console.warn(`[ElementMeshExtractor] RPC failed for ${opts.elementId}:`, err);
    return null;
  }

  if (rawBinary.byteLength < 8) return null;
  const magic = String.fromCharCode(...rawBinary.subarray(0, 4));
  if (magic !== "LMSH") return null;

  const chunks = parseLmshChunks(rawBinary);
  const plfcChunks = chunks.filter((c) => c.magic === "PLFC");
  if (plfcChunks.length === 0) return null;

  const results: DecodedPolyface[] = [];
  for (const chunk of plfcChunks) {
    const pf = decodePlfc(chunk.data);
    if (pf && pf.triangleIndices.length > 0) results.push(pf);
  }
  return results.length > 0 ? results : null;
}

/**
 * Build a GLB from one or more polyfaces with a single material.
 * Exported so callers can merge polyfaces across elements before building.
 */
export { buildGlb };

const DEFAULT_MAT: GlbMaterialProps = {
  baseColorFactor: [0.7, 0.7, 0.7, 1.0],
  metallicFactor: 0.0,
  roughnessFactor: 0.7,
  doubleSided: true,
};

/**
 * Extract element mesh as GLBs grouped by material.
 * PLFC chunks that share the same material are merged into a single GLB,
 * reducing the total number of Cesium.Model instances.
 *
 * @param opts  Connection + element options
 * @param materialPropsPerChunk  Ordered material props, one per geometry entry.
 *   If fewer than the number of PLFC chunks, the last entry is reused.
 *   If empty/undefined, a default grey material is used.
 * @returns Array of ElementMeshResult (one per unique material), or null.
 */
export async function extractElementGlbs(
  opts: ElementMeshOptions,
  materialPropsPerChunk?: GlbMaterialProps[],
): Promise<ElementMeshResult[] | null> {
  let rawBinary: Uint8Array;
  try {
    rawBinary = await fetchElementMeshBinary(opts);
  } catch (err) {
    console.warn(`[ElementMeshExtractor] RPC failed for ${opts.elementId}:`, err);
    return null;
  }

  if (rawBinary.byteLength < 8) {
    console.warn(`[ElementMeshExtractor] Empty response for ${opts.elementId}`);
    return null;
  }

  const magic = String.fromCharCode(...rawBinary.subarray(0, 4));
  if (magic !== "LMSH") {
    console.warn(`[ElementMeshExtractor] Unexpected binary magic "${magic}" (expected "LMSH")`);
    return null;
  }

  const chunks = parseLmshChunks(rawBinary);
  const plfcChunks = chunks.filter((c) => c.magic === "PLFC");

  if (plfcChunks.length === 0) {
    if (extractElementGlbs._logCount < 5) {
      console.warn(`[ElementMeshExtractor] No PLFC chunks for ${opts.elementId}. LMSH total=${rawBinary.byteLength}B`);
    }
    return null;
  }

  // Decode each PLFC into a polyface
  const polyfaces: (DecodedPolyface | null)[] = plfcChunks.map(chunk => {
    const pf = decodePlfc(chunk.data);
    return pf && pf.triangleIndices.length > 0 ? pf : null;
  });

  const matArr = materialPropsPerChunk && materialPropsPerChunk.length > 0
    ? materialPropsPerChunk
    : [DEFAULT_MAT];

  // Group polyfaces by their material index, then merge same-material
  // chunks into a single GLB to reduce Cesium.Model count.
  const materialGroups = new Map<number, DecodedPolyface[]>();
  for (let i = 0; i < polyfaces.length; i++) {
    const pf = polyfaces[i];
    if (!pf) continue;
    const matIdx = Math.min(i, matArr.length - 1);
    let group = materialGroups.get(matIdx);
    if (!group) { group = []; materialGroups.set(matIdx, group); }
    group.push(pf);
  } 

  const results: ElementMeshResult[] = [];
  for (const [matIdx, faces] of materialGroups) {
    const mat = matArr[matIdx];
    try {
      const { glb, centroid } = buildGlb(faces, mat);
      results.push({ glb, centroidIModel: centroid });
    } catch (err) {
      console.warn(`[ElementMeshExtractor] GLB build failed for ${opts.elementId} mat ${matIdx}:`, err);
    }
  }

  return results.length > 0 ? results : null;
}
/** Counter for limiting debug logs */
extractElementGlbs._logCount = 0;

/** Per-element hues spread evenly around the colour wheel */
const HUES = [
  [0.0, 1.0, 0.5, 1.0],   // red
  [0.33, 1.0, 0.5, 1.0],  // green
  [0.66, 1.0, 0.5, 1.0],  // blue
  [0.16, 1.0, 0.5, 1.0],  // yellow
  [0.83, 1.0, 0.5, 1.0],  // purple
] as Array<[number, number, number, number]>;

function hslToRgba(h: number, s: number, l: number): [number, number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h * 6) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 1 / 6) { r = c; g = x; }
  else if (h < 2 / 6) { r = x; g = c; }
  else if (h < 3 / 6) { g = c; b = x; }
  else if (h < 4 / 6) { g = x; b = c; }
  else if (h < 5 / 6) { r = x; b = c; }
  else { r = c; b = x; }
  return [r + m, g + m, b + m, 1.0];
}

/**
 * Extract element mesh as GLB + centroid from the iModel RPC.
 *
 * @param opts  Connection + element options
 * @param colorIndex  Index used to pick a distinct display colour (0–N)
 * @returns ElementMeshResult or null if the element has no geometry
 */
export async function extractElementGlb(
  opts: ElementMeshOptions,
  materialProps?: GlbMaterialProps,
): Promise<ElementMeshResult | null> {
  let rawBinary: Uint8Array;
  try {
    rawBinary = await fetchElementMeshBinary(opts);
  } catch (err) {
    console.warn(`[ElementMeshExtractor] RPC failed for ${opts.elementId}:`, err);
    return null;
  }

  if (rawBinary.byteLength < 8) {
    console.warn(`[ElementMeshExtractor] Empty response for ${opts.elementId}`);
    return null;
  }

  // Check LMSH magic
  const magic = String.fromCharCode(...rawBinary.subarray(0, 4));
  if (magic !== "LMSH") {
    console.warn(
      `[ElementMeshExtractor] Unexpected binary magic "${magic}" (expected "LMSH")`,
    );
    return null;
  }

  const chunks = parseLmshChunks(rawBinary);
  
  const plfcChunks = chunks.filter((c) => c.magic === "PLFC");

  if (plfcChunks.length === 0) {
    const chunkSummary = chunks.map((c) => `${c.magic}(${c.data.byteLength}B)`).join(", ");
    console.warn(
      `[ElementMeshExtractor] No PLFC chunks for ${opts.elementId}. ` +
      `LMSH total=${rawBinary.byteLength}B, chunks=[${chunkSummary}]`,
    );
    return null;
  }

  const polyfaces: DecodedPolyface[] = [];
  for (const chunk of plfcChunks) {
    const pf = decodePlfc(chunk.data);
    if (pf && pf.triangleIndices.length > 0) {
      polyfaces.push(pf);
    }
  }

  if (polyfaces.length === 0) {
    console.warn(`[ElementMeshExtractor] All PLFC chunks yielded no geometry for ${opts.elementId}`);
    return null;
  }

  // Log vertex color/UV info for first few elements
  const hasVC = polyfaces.some(pf => pf.vertexColors !== null);
  const hasUV = polyfaces.some(pf => pf.uvs !== null);
  if (extractElementGlb._logCount < 5) {
    extractElementGlb._logCount++;
    const nVerts = polyfaces.reduce((s, pf) => s + pf.positions.length / 3, 0);
    const parts: string[] = [`${nVerts} verts`];
    parts.push(hasVC ? "HAS vertex colors" : "NO vertex colors");
    parts.push(hasUV ? "HAS UVs" : "NO UVs");
    if (hasVC) {
      const firstPf = polyfaces.find(pf => pf.vertexColors !== null)!;
      const sample = firstPf.vertexColors!.subarray(0, 16);
      parts.push(`First RGBA: [${Array.from(sample).join(',')}]`);
    }
  }

  const matProps = materialProps ?? {
    baseColorFactor: hslToRgba(HUES[0][0], HUES[0][1], HUES[0][2]),
    metallicFactor: 0.0,
    roughnessFactor: 0.7,
    doubleSided: true,
  };

  try {
    const { glb, centroid } = buildGlb(polyfaces, matProps);
    return { glb, centroidIModel: centroid };
  } catch (err) {
    console.warn(`[ElementMeshExtractor] GLB build failed for ${opts.elementId}:`, err);
    return null;
  }
}
/** Counter for limiting debug logs */
extractElementGlb._logCount = 0;
