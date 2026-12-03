/**
 * IModelMaterialQuery — fetches per-element material properties and texture
 * image data from the iModel via IModelReadRpcInterface-3.7.0 RPC calls.
 *
 * Two RPC endpoints used:
 *   1. `queryRows` — runs ECSQL to retrieve RenderMaterialElement properties
 *   2. `queryTextureData` — fetches raw PNG/JPEG image bytes for a texture ID
 *
 * These are the same RPC interface used by ElementMeshExtractor for
 * `generateElementMeshes`.
 */

import { retryWithBackoff } from "./retryWithBackoff.js";

// ─────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────

export interface IModelRpcOpts {
  getAccessToken: () => Promise<string>;
  iTwinId: string;
  iModelId: string;
  changesetId: string;
  /** Called on 429 response — lets a ConcurrencyPool reduce its limit. */
  onRateLimit?: () => void;
}

/** Parsed material properties for a single RenderMaterialElement */
export interface IModelMaterialInfo {
  /** Material element ID (hex string, e.g. "0x20000000123") */
  materialId: string;
  /** Base color RGBA [0–1]. null if not defined. */
  baseColor: [number, number, number, number] | null;
  /** Metallic factor 0–1 */
  metallicFactor: number;
  /** Roughness factor 0–1 */
  roughnessFactor: number;
  /** Texture element ID (hex string) for pattern map, or null */
  patternTextureId: string | null;
  /** Whether the material has transparency */
  hasTransparency: boolean;
}

/** Raw texture image data returned by queryTextureData */
export interface IModelTextureData {
  width: number;
  height: number;
  /** 0 = Jpeg, 2 = Png */
  format: number;
  /** Raw image bytes (PNG or JPEG encoded) */
  bytes: Uint8Array;
}

// ─────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────

function buildRpcUrl(opts: IModelRpcOpts, method: string): string {
  return (
    `https://api.bentley.com/imodel/rpc/v4/mode/1` +
    `/context/${encodeURIComponent(opts.iTwinId)}` +
    `/imodel/${encodeURIComponent(opts.iModelId)}` +
    `/changeset/${encodeURIComponent(opts.changesetId)}` +
    `/IModelReadRpcInterface-3.7.0-${method}`
  );
}

function buildIModelToken(opts: IModelRpcOpts): object {
  return { iTwinId: opts.iTwinId, iModelId: opts.iModelId, changeset: { id: opts.changesetId } };
}

async function rpcPost(opts: IModelRpcOpts, method: string, args: unknown[]): Promise<Response> {
  const token = await opts.getAccessToken();
  const url = buildRpcUrl(opts, method);
  return retryWithBackoff(
    () =>
      fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "text/plain; charset=utf-8",
        },
        body: JSON.stringify(args),
      }),
    { onRateLimit: opts.onRateLimit },
  );
}

// ─────────────────────────────────────────────────────────
// 1. queryRows — ECSQL query for material properties
// ─────────────────────────────────────────────────────────

interface DbQueryRequest {
  kind: number;    // 1 = ECSql
  query: string;
  args?: unknown[];
  valueFormat?: number;  // 0 = ECSqlNames, 1 = JsNames
}

// DbResponseStatus for IModelReadRpcInterface-3.7.0:
//   0 = Done (no more data), 1 = Partial (more rows available)
//   (Note: 5.0.x uses 3=Done, 4=Partial — but 3.7.0 uses the old convention)
const DB_STATUS_PARTIAL = 1;

interface DbQueryResponse {
  status: number;
  data: unknown[][] | null;  // rows are arrays, map via meta
  meta?: { accessString?: string; jsonName?: string; name?: string; index?: number }[];
  error?: string;
}

/**
 * Run an ECSQL query against the iModel RPC and return all result rows.
 * Rows come back as arrays; we convert them to objects using `meta` column names.
 */
async function queryAllRows(opts: IModelRpcOpts, ecsql: string): Promise<Record<string, unknown>[]> {
  const results: Record<string, unknown>[] = [];
  let hasMore = true;
  let offset = 0;
  let columnNames: string[] | null = null;

  while (hasMore) {
    const pagedSql = offset > 0 ? `${ecsql} OFFSET ${offset}` : ecsql;
    const request: DbQueryRequest = {
      kind: 1,
      query: pagedSql,
    };

    const response = await rpcPost(opts, "queryRows", [
      buildIModelToken(opts),
      request,
    ]);

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`queryRows RPC ${response.status}: ${text.slice(0, 300)}`);
    }

    const json = await response.json() as DbQueryResponse;

    // Debug: log first page raw response
    if (offset === 0) {
      const metaNames = json.meta?.map(m => m.accessString ?? m.jsonName ?? m.name) ?? [];
      if (json.error) console.error(`[material-debug] queryRows error:`, json.error);

      // Build column name mapping from meta (first page only)
      columnNames = metaNames.map(n => n ?? "");
    }

    // Check for error — any status >= 2 is an error in 3.7.0 (2=Timeout, etc.)
    if (json.error || (json.status >= 2)) {
      console.error(`[material] queryRows ECSQL error (status=${json.status}):`, json.error ?? json);
      throw new Error(`queryRows ECSQL error: ${json.error ?? `status=${json.status}`}`);
    }

    if (json.data && columnNames) {
      for (const row of json.data) {
        // Convert array row to object using column names
        const obj: Record<string, unknown> = {};
        for (let i = 0; i < columnNames.length; i++) {
          const key = columnNames[i];
          if (key) obj[key] = (row as unknown[])[i];
        }
        results.push(obj);
      }
    }

    // status 1 = Partial (more rows), 0 = Done
    if (json.status === DB_STATUS_PARTIAL && json.data && json.data.length > 0) {
      offset += json.data.length;
    } else {
      hasMore = false;
    }
  }

  return results;
}

// ─────────────────────────────────────────────────────────
// 2. Material Properties Query
// ─────────────────────────────────────────────────────────

/**
 * Fetch all RenderMaterialElement rows from the iModel.
 *
 * ECSQL query retrieves the material's ECInstanceId and its
 * JsonProperties blob which contains the renderMaterial definition:
 *
 * ```json
 * {
 *   "MaterialAssets": {
 *     "renderMaterial": {
 *       "HasBaseColor": true,
 *       "color": [r, g, b],       // 0–255 integers
 *       "pbr_metallic": 0.0,
 *       "pbr_roughness": 0.8,
 *       "Map": {
 *         "Pattern": { "TextureId": "0x..." }
 *       }
 *     }
 *   }
 * }
 * ```
 */
export async function queryIModelMaterials(opts: IModelRpcOpts): Promise<Map<string, IModelMaterialInfo>> {

  // ── Main query: RenderMaterial (the actual class name in this iModel) ──
  let rows: Record<string, unknown>[];
  try {
    rows = await queryAllRows(opts,
      `SELECT ECInstanceId, JsonProperties FROM BisCore.RenderMaterial LIMIT 5000`,
    );
  } catch (e) {
    // Fallback: try the older class name
    try {
      rows = await queryAllRows(opts,
        `SELECT ECInstanceId, JsonProperties FROM BisCore.RenderMaterialElement LIMIT 5000`,
      );
    } catch {
      rows = [];
    }
  }  

  const materials = new Map<string, IModelMaterialInfo>();

  for (const row of rows) {
    // Row keys come from ECSQL via meta accessString — try various possible names
    const id = (row["ECInstanceId"] ?? row["ecInstanceId"] ?? row["id"] ?? row[0]) as string | undefined;
    const jsonStr = (row["JsonProperties"] ?? row["jsonProperties"] ?? row[1]) as string | undefined;

    if (!id) continue;

    const materialId = normalizeHexId(id);
    const info: IModelMaterialInfo = {
      materialId,
      baseColor: null,
      metallicFactor: 0.0,
      roughnessFactor: 0.7,
      patternTextureId: null,
      hasTransparency: false,
    };

    if (jsonStr && typeof jsonStr === "string") {
      try {
        const jsonProps = JSON.parse(jsonStr) as Record<string, unknown>;
        parseRenderMaterial(jsonProps, info);
      } catch {
        // Ignore JSON parse errors
      }
    } else if (jsonStr && typeof jsonStr === "object") {
      // Already parsed by the RPC layer
      parseRenderMaterial(jsonStr as Record<string, unknown>, info);
    }

    materials.set(materialId, info);
  } 

  return materials;
}

function parseRenderMaterial(jsonProps: Record<string, unknown>, info: IModelMaterialInfo): void {
  // Navigate: materialAssets.renderMaterial (note: lowercase 'a' in actual iModel JSON)
  const assets = (jsonProps["materialAssets"] ?? jsonProps["MaterialAssets"]) as Record<string, unknown> | undefined;
  if (!assets) return;

  const rm = assets["renderMaterial"] as Record<string, unknown> | undefined;
  if (!rm) return;

  // Base color — values are already 0–1 floats in this iModel
  if (rm["HasBaseColor"] === true || rm["has_base_color"] === true) {
    const color = rm["color"] as number[] | undefined;
    if (Array.isArray(color) && color.length >= 3) {
      // Detect if 0–255 range vs 0–1 range
      const maxComponent = Math.max(color[0], color[1], color[2]);
      const scale = maxComponent > 1.0 ? 1 / 255 : 1.0;
      info.baseColor = [
        color[0] * scale,
        color[1] * scale,
        color[2] * scale,
        1.0,
      ];
    }
  }

  // PBR factors
  if (typeof rm["pbr_metallic"] === "number") info.metallicFactor = rm["pbr_metallic"] as number;
  if (typeof rm["pbr_roughness"] === "number") info.roughnessFactor = rm["pbr_roughness"] as number;

  // Transparency
  const transmit = rm["transmit"] ?? rm["HasTransmit"];
  if (typeof transmit === "number" && transmit > 0) {
    info.hasTransparency = true;
    if (info.baseColor) {
      info.baseColor[3] = 1.0 - transmit;
    }
  }

  // Texture map: Map.Pattern.TextureId
  const mapObj = rm["Map"] as Record<string, unknown> | null | undefined;
  if (mapObj && typeof mapObj === "object") {
    const pattern = mapObj["Pattern"] as Record<string, unknown> | undefined;
    if (pattern) {
      const texId = pattern["TextureId"] as string | number | undefined;
      if (texId != null) {
        info.patternTextureId = normalizeHexId(texId);
      }
    }
    // Also check for direct TextureId at Map level
    if (!info.patternTextureId) {
      const texId = mapObj["TextureId"] as string | number | undefined;
      if (texId != null) {
        info.patternTextureId = normalizeHexId(texId);
      }
    }
  }
}

// ─────────────────────────────────────────────────────────
// 3. queryTextureData — fetch image bytes
// ─────────────────────────────────────────────────────────

/**
 * Fetch texture image data (PNG/JPEG) for a given texture element ID.
 *
 * Uses `IModelReadRpcInterface-3.7.0-queryTextureData` RPC.
 *
 * @param textureId  The element ID of the Texture element (hex string)
 * @param maxTextureSize  Max dimension (default: 1024)
 * @returns IModelTextureData or null if texture not found
 */
export async function queryTextureData(
  opts: IModelRpcOpts,
  textureId: string,
  maxTextureSize = 1024,
): Promise<IModelTextureData | null> {
  
  const response = await rpcPost(opts, "queryTextureData", [
    buildIModelToken(opts),
    { name: textureId, maxTextureSize },
  ]);
  

  if (!response.ok) {
    console.warn(`[material] queryTextureData failed for ${textureId}: ${response.status}`);
    return null;
  }

  const contentType = response.headers.get("Content-Type") ?? "";

  // ── Handle multipart/form-data response (iTwin.js RPC serialization) ──
  if (contentType.includes("multipart/")) {
    const result = await parseMultipartTextureResponse(response, contentType, textureId);
    return result;
  }

  // ── Handle JSON response ──
  if (contentType.includes("application/json") || contentType.includes("text/")) {
    const json = await response.json() as Record<string, unknown> | null;
    if (!json) return null;

    const width = json["width"] as number ?? 0;
    const height = json["height"] as number ?? 0;
    const format = json["format"] as number ?? 0;

    const rawBytes = json["bytes"];
    let bytes: Uint8Array;

    if (typeof rawBytes === "string") {
      bytes = base64ToUint8Array(rawBytes);
    } else if (Array.isArray(rawBytes)) {
      bytes = new Uint8Array(rawBytes);
    } else if (rawBytes && typeof rawBytes === "object" && "data" in (rawBytes as Record<string, unknown>)) {
      bytes = new Uint8Array((rawBytes as { data: number[] }).data);
    } else {
      console.warn(`[material] queryTextureData: unexpected bytes format for ${textureId}`, typeof rawBytes);
      return null;
    }

    if (bytes.byteLength === 0) return null;   
    
    return { width, height, format, bytes };
  }

  // ── Handle raw binary response ──
  const buf = await response.arrayBuffer();
  if (buf.byteLength === 0) return null;

  const u8 = new Uint8Array(buf);
  let format = 0; // Jpeg
  if (u8[0] === 0x89 && u8[1] === 0x50) format = 2; // PNG

  return { width: 0, height: 0, format, bytes: u8 };
}

/**
 * Parse multipart/form-data RPC response for queryTextureData.
 *
 * iTwin.js RPC serializes `TextureData { width, height, format, bytes }` as:
 *   Part 1: JSON with { width, height, format, bytes: 0 } (bytes replaced by index)
 *   Part 2: Raw binary image data (the actual texture bytes)
 */
async function parseMultipartTextureResponse(
  response: Response,
  contentType: string,
  textureId: string,
): Promise<IModelTextureData | null> {
  const buf = await response.arrayBuffer();
  const fullBytes = new Uint8Array(buf);

  // Extract boundary from Content-Type
  const boundaryMatch = contentType.match(/boundary[=][-]*([\w-]+)/);
  if (!boundaryMatch) {
    console.warn(`[material] No boundary in multipart response for ${textureId}`);
    return null;
  }

  const boundary = boundaryMatch[1];

  // --- Parse JSON metadata from the "objects" part (header area, ASCII-safe) ---
  // Only decode enough to find the JSON part, then find binary by magic bytes.
  // This avoids hanging on text.indexOf() with binary-as-UTF8.
  let jsonPart: Record<string, unknown> | null = null;

  // Find "objects" part: scan for `name="objects"` in the raw bytes (ASCII)
  const objectsMarker = new TextEncoder().encode('name="objects"');
  const objectsPos = indexOfBytes(fullBytes, objectsMarker, 0);
  if (objectsPos >= 0) {
    // Find \r\n\r\n after the header
    const headerEnd = indexOfBytes(fullBytes, new Uint8Array([0x0D, 0x0A, 0x0D, 0x0A]), objectsPos);
    if (headerEnd >= 0) {
      const jsonStart = headerEnd + 4;
      // JSON body ends at the next boundary
      const boundaryBytes = new TextEncoder().encode(boundary);
      const jsonEnd = indexOfBytes(fullBytes, boundaryBytes, jsonStart);
      const jsonSlice = jsonEnd >= 0
        ? fullBytes.slice(jsonStart, jsonEnd)
        : fullBytes.slice(jsonStart, Math.min(jsonStart + 2000, fullBytes.byteLength));
      const jsonStr = new TextDecoder("utf-8").decode(jsonSlice).trim().replace(/[\r\n-]+$/, "");
      try {
        jsonPart = JSON.parse(jsonStr) as Record<string, unknown>;
      } catch (e) {
        console.warn(`[material-debug] Failed to parse JSON part:`, jsonStr.slice(0, 200), e);
      }
    }
  }

  // --- Find binary image data by magic bytes (JPEG FF D8 or PNG 89 50 4E 47) ---
  let binaryStart = -1;
  let binaryEnd = fullBytes.byteLength;

  for (let i = 0; i < fullBytes.byteLength - 4; i++) {
    if ((fullBytes[i] === 0xFF && fullBytes[i + 1] === 0xD8) ||
        (fullBytes[i] === 0x89 && fullBytes[i + 1] === 0x50 && fullBytes[i + 2] === 0x4E && fullBytes[i + 3] === 0x47)) {
      binaryStart = i;
      // Find end: next boundary after the image start
      const boundaryBytes = new TextEncoder().encode(boundary);
      const nextBoundary = indexOfBytes(fullBytes, boundaryBytes, binaryStart + 4);
      if (nextBoundary >= 0) {
        binaryEnd = nextBoundary;
        // Trim trailing \r\n-- before boundary
        while (binaryEnd > binaryStart && (fullBytes[binaryEnd - 1] === 0x0A || fullBytes[binaryEnd - 1] === 0x0D || fullBytes[binaryEnd - 1] === 0x2D)) {
          binaryEnd--;
        }
      }
      break;
    }
  }

  if (binaryStart === -1) {
    console.warn(`[material] No binary image data found in multipart response for ${textureId}`);
    return null;
  }

  const imageBytes = fullBytes.slice(binaryStart, binaryEnd);

  const width = jsonPart?.["width"] as number ?? 0;
  const height = jsonPart?.["height"] as number ?? 0;
  let format = jsonPart?.["format"] as number ?? 0;
  if (imageBytes[0] === 0x89 && imageBytes[1] === 0x50) format = 2; // PNG
  if (imageBytes[0] === 0xFF && imageBytes[1] === 0xD8) format = 0; // JPEG

  return { width, height, format, bytes: imageBytes };
}

/** Search for a byte subsequence in a Uint8Array. Returns offset or -1. */
function indexOfBytes(haystack: Uint8Array, needle: Uint8Array, start: number): number {
  const limit = haystack.byteLength - needle.byteLength;
  outer: for (let i = start; i <= limit; i++) {
    for (let j = 0; j < needle.byteLength; j++) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

/** Escape string for use in RegExp */
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ─────────────────────────────────────────────────────────
// 4. Element → Material Mapping via getGeometrySummary RPC
// ─────────────────────────────────────────────────────────

/**
 * Query element → material mapping using `getGeometrySummary` RPC.
 *
 * This RPC returns a summary of each element's geometry stream which,
 * with `verboseSymbology: true`, includes the material ID referenced
 * by each geometry entry.
 *
 * Returns map: elementId → materialId[] (hex strings, one per geometry entry, in order)
 */
export async function queryElementMaterialMap(
  opts: IModelRpcOpts,
  elementIds: string[],
  concurrency = 20,
): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>();

  // Split into chunks, then process chunks with bounded concurrency
  const chunkSize = 50;
  const chunks: string[][] = [];
  for (let i = 0; i < elementIds.length; i += chunkSize) {
    chunks.push(elementIds.slice(i, i + chunkSize));
  }

  let completed = 0;

  async function processChunk(chunk: string[], chunkIdx: number): Promise<void> {
    try {
      const response = await rpcPost(opts, "getGeometrySummary", [
        buildIModelToken(opts),
        {
          elementIds: chunk,
          options: {
            verboseSymbology: true,
            geometryVerbosity: 10, // Basic — just types + symbology
          },
        },
      ]);

      if (!response.ok) {
        console.warn(`[material] getGeometrySummary failed: ${response.status}`);
        return;
      }

      const contentType = response.headers.get("Content-Type") ?? "";
      let summaryText: string;

      if (contentType.includes("multipart/")) {
        const parts = await parseMultipartJsonArray(response, contentType);
        summaryText = typeof parts === "string" ? parts : JSON.stringify(parts);
      } else {
        summaryText = await response.text();
      }     

      // Parse the summary text — response is a JSON-encoded string containing
      // "[Geometry Summary for Element 0x...]\n...\n[Geometry Summary for Element 0x...]\n..."
      // Each block starts with "[Geometry Summary for Element 0xHEX]"
      let summaryStr: string;
      try {
        const parsed = JSON.parse(summaryText);
        summaryStr = typeof parsed === "string" ? parsed : summaryText;
      } catch {
        summaryStr = summaryText;
      }

      // Split by "[Geometry Summary for Element ...]" headers
      const blocks = summaryStr.split(/(?=\[Geometry Summary for Element 0x[0-9a-fA-F]+\])/).filter(s => s.trim());

      // Map each block to its element ID from the header
      for (const block of blocks) {
        const headerMatch = block.match(/\[Geometry Summary for Element (0x[0-9a-fA-F]+)\]/);
        if (!headerMatch) continue;
        const blockElementId = normalizeHexId(headerMatch[1]);

        // Extract ALL materialIds in order (one per Symbology line / geometry entry)
        const allMatIds = extractAllMaterialsFromSummary(block);
        if (allMatIds.length > 0) {
          result.set(blockElementId, allMatIds);
        }
      }
    } catch (err) {
      console.warn(`[material] getGeometrySummary chunk ${chunkIdx} failed:`, err);
    }
    completed++;
  }

  // Run chunks with bounded concurrency
  const executing = new Set<Promise<void>>();
  for (let ci = 0; ci < chunks.length; ci++) {
    const p = processChunk(chunks[ci], ci).then(() => { executing.delete(p); });
    executing.add(p);
    if (executing.size >= concurrency) {
      await Promise.race(executing);
    }
  }
  await Promise.all(executing);

  return result;
}

/**
 * Extract ALL material IDs from a geometry summary block, in order.
 * Each Symbology line corresponds to one geometry entry (one PLFC chunk).
 */
function extractAllMaterialsFromSummary(blockText: string): string[] {
  const results: string[] = [];

  // Each geometry entry has its own "Symbology: {...}" line
  const symRegex = /Symbology:\s*(\{[^}]+\})/g;
  let match;
  while ((match = symRegex.exec(blockText)) !== null) {
    try {
      const sym = JSON.parse(match[1]) as Record<string, unknown>;
      if (sym["materialId"]) {
        results.push(normalizeHexId(sym["materialId"] as string));
        continue;
      }
    } catch { /* fall through */ }
    // Fallback: look for materialId near this match position
    const nearby = blockText.slice(match.index, match.index + 200);
    const matIdMatch = nearby.match(/materialId["\s:=]*"?(0x[0-9a-fA-F]+)/i);
    if (matIdMatch) results.push(normalizeHexId(matIdMatch[1]));
  }

  // If no Symbology lines found, try single-material fallback
  if (results.length === 0) {
    const fallback = extractMaterialFromSummary(blockText);
    if (fallback) results.push(fallback);
  }

  return results;
}

/**
 * Extract material ID from a geometry summary entry.
 * The summary may be a string or structured object depending on format.
 */
function extractMaterialFromSummary(summary: unknown): string | null {
  if (!summary) return null;

  const text = typeof summary === "string" ? summary : JSON.stringify(summary);

  // Try to parse the embedded Symbology JSON: {"materialId":"0x..."}
  const symMatch = text.match(/Symbology:\s*(\{[^}]+\})/);
  if (symMatch) {
    try {
      const sym = JSON.parse(symMatch[1]) as Record<string, unknown>;
      if (sym["materialId"]) return normalizeHexId(sym["materialId"] as string);
    } catch { /* fall through to regex */ }
  }

  // Fallback regex: "materialId":"0x..." or materialId=0x... or Material: 0x...
  const matIdMatch = text.match(/materialId["\s:=]*"?(0x[0-9a-fA-F]+)/i);
  if (matIdMatch) return normalizeHexId(matIdMatch[1]);

  // Also check for "RenderMaterial" ID pattern
  const rmMatch = text.match(/RenderMaterial[:\s="]*\s*(0x[0-9a-fA-F]+)/);
  if (rmMatch) return normalizeHexId(rmMatch[1]);

  return null;
}

/**
 * Parse multipart response and extract the JSON array from the "objects" part.
 * Used for `getElementProps` which returns multipart like `queryTextureData`.
 */
async function parseMultipartJsonArray(
  response: Response,
  contentType: string,
): Promise<Record<string, unknown>[]> {
  const buf = await response.arrayBuffer();
  const text = new TextDecoder("utf-8").decode(new Uint8Array(buf));

  const boundaryMatch = contentType.match(/boundary[=][-]*([\w-]+)/);
  if (!boundaryMatch) return [];

  const boundary = boundaryMatch[1];
  const parts = text.split(new RegExp(`-*${escapeRegExp(boundary)}-*`)).filter(p => p.trim().length > 0);

  for (const part of parts) {
    const sepIdx = part.indexOf("\r\n\r\n") >= 0 ? part.indexOf("\r\n\r\n") : part.indexOf("\n\n");
    const sepLen = part.indexOf("\r\n\r\n") >= 0 ? 4 : 2;
    if (sepIdx === -1) continue;

    const headers = part.slice(0, sepIdx).toLowerCase();
    const body = part.slice(sepIdx + sepLen);

    if (headers.includes('name="objects"') || headers.includes("application/json")) {
      try {
        const parsed = JSON.parse(body.trim());
        if (Array.isArray(parsed)) return parsed;
        return [parsed];
      } catch { /* skip */ }
    }
  }

  return [];
}

// ─────────────────────────────────────────────────────────
// Utilities
// ─────────────────────────────────────────────────────────

function normalizeHexId(id: string | number): string {
  if (typeof id === "number") {
    return `0x${id.toString(16)}`;
  }
  // Already hex string like "0x20000000123"
  return id;
}

function base64ToUint8Array(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
