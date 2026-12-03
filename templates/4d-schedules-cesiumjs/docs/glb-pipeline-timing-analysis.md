# GLB Extraction Pipeline — Timing Analysis

## Overview
The GLB extraction pipeline processes iModel element mesh data into glTF 2.0 Binary format for CesiumJS rendering. The pipeline consists of **6 major phases**, each with distinct computational characteristics.

---

## Phase Breakdown & Time Estimates

### **Phase 1: RPC Fetch (Network I/O)**
**File**: [ElementMeshExtractor.ts](../web-app/src/synchro/ElementMeshExtractor.ts#L98) — `fetchElementMeshBinary()`

**Operation**:
- `POST` to Bentley iModel RPC: `IModelReadRpcInterface-3.7.0-generateElementMeshes`
- Parameters: element ID, changeset ID, chord tolerance (default: 0.05m)
- Response: LMSH binary container (raw mesh bytes)

**Computational Complexity**: O(1) network latency bound
- No local computation
- Bandwidth-bound on `chunk_size`

**Timing Estimate**:
- **Small element** (< 100KB): **50–150 ms** (network RTT + server processing)
- **Medium element** (100KB–1MB): **150–500 ms** (includes mesh tessellation delay on server)
- **Large element** (> 1MB): **500–2000+ ms** (server tessellation + bandwidth)
- **Network conditions**: +0–500 ms variance (latency, congestion, region)

**Bottleneck Risk**: ⚠️ **HIGH**
- iModel server tessellation is synchronous
- Chord tolerance directly impacts geometric complexity
- No local caching (though `GlbCache` mitigates repeated requests)

---

### **Phase 2: LMSH Container Parsing**
**File**: [ElementMeshExtractor.ts](../web-app/src/synchro/ElementMeshExtractor.ts#L192) — `parseLmshChunks()`

**Operation**:
- Parse 4-byte magic + 4-byte length header for each chunk in LMSH container
- Extract bytes for each chunk (PLFC = polyface, others ignored)

**Algorithm**: Single-pass linear scan
```typescript
while (pos + 8 <= raw.byteLength) {
  magic = readString(pos, 4);
  length = readUint32(pos + 4);
  chunks.push({ magic, data });
  pos += 8 + length;  // O(1) per chunk
}
```

**Computational Complexity**: O(n) where n = LMSH byte length
- CPU bound: memory I/O bandwidth
- No allocations (subarray returns view)

**Timing Estimate**:
- **Small** (< 100KB): **< 1 ms**
- **Medium** (100KB–1MB): **1–5 ms** (L3 cache misses likely)
- **Large** (> 1MB): **5–20 ms** (main memory I/O)

**Bottleneck Risk**: ℹ️ **MINIMAL**
- CPU bound by memory bandwidth (~10–100 GB/s on modern hardware)
- Negligible vs. RPC (~1 MB/s network)

---

### **Phase 3: FlatBuffer Polyface Decoding**
**File**: [ElementMeshExtractor.ts](../web-app/src/synchro/ElementMeshExtractor.ts#L365) — `decodePlfc()`

**Operation**:
- Check BGFB 8-byte signature
- Read FlatBuffer vtable pointers → extract typed arrays:
  - **Positions** (Float64): XYZ coordinates (iModel space)
  - **Indices** (Int32): signed-1-based face terminator convention
  - **Normals** (Float64): XYZ per vertex (optional)
  - **Colors** (Uint32): packed 0xTTBBGGRR (optional)
  - **UVs** (Float64): UV texture coords (optional)
- Expand face indices to triangle list
- Compute smooth normals if missing
- Unpack vertex colors (RGBA)

**Sub-phases**:

| Sub-phase | Operation | Complexity | Time |
|-----------|-----------|-----------|------|
| **3a. Signature check** | 8-byte comparison | O(1) | < 0.1 ms |
| **3b. FlatBuffer vtable lookup** | Read 6–8 vtable offsets, resolve vectors | O(1) per array | < 0.5 ms |
| **3c. Data extraction** | Read positions, indices, normals, colors | O(m) m=vertex count | 2–50 ms |
| **3d. Index expansion** | Convert signed-1 to 0-based triangle list (fan triangulation) | O(t) t=triangle count | 1–10 ms |
| **3e. Smooth normals** | If missing: cross-product per triangle + normalize | O(3t) = O(t) | 2–20 ms |
| **3f. Color unpacking** | Unpack RGBA from packed format | O(v) v=vertex count | 1–5 ms |

**Computational Complexity**: O(v + t) where v = vertex count, t = triangle count
- Typically v ≈ 2–4t (after fan triangulation)
- Memory-bound (touching each vertex/index once)

**Timing Estimate** (per PLFC chunk):
- **Tiny** (< 1K vertices, < 3K triangles): **1–3 ms**
- **Small** (1–10K vertices): **3–10 ms**
- **Medium** (10–100K vertices): **10–50 ms** (L3 cache spillover)
- **Large** (> 100K vertices): **50–200+ ms** (main memory I/O dominant)
- **Smooth normals** (if computed): +2–20 ms to the above

**Bottleneck Risk**: ⚠️ **MEDIUM**
- Memory bandwidth is the limiter for large meshes
- Smooth normal computation adds 2–20 ms for large polyfaces
- Multiple PLFC chunks are decoded sequentially (no batching)

---

### **Phase 4a: Centroid Calculation**
**File**: [ElementMeshExtractor.ts](../web-app/src/synchro/ElementMeshExtractor.ts#L667) — `buildGlb()` (centroid section)

**Operation**:
- Sum all position XYZ coordinates
- Divide by vertex count to get mean

**Algorithm**:
```typescript
for (let i = 0; i < posCount; i += 3) {
  cx += positions[i];     // O(1) per vertex
  cy += positions[i + 1];
  cz += positions[i + 2];
}
cx /= nv;  // Single division
```

**Computational Complexity**: O(v) where v = vertex count
- CPU bound: simple arithmetic

**Timing Estimate**:
- **Any size**: **0.1–2 ms** (CPU arithmetic, not memory-bound)

**Bottleneck Risk**: ✓ **NEGLIGIBLE**

---

### **Phase 4b: Position Float32 Conversion & Min/Max Bounds**
**File**: [ElementMeshExtractor.ts](../web-app/src/synchro/ElementMeshExtractor.ts#L884) — Position buffer construction

**Operation**:
- Convert Float64 positions to Float32 (centroid-relative)
- Track min/max per XYZ component

**Algorithm**:
```typescript
for (let i = 0; i < positions.length; i += 3) {
  const x = positions[i] - cx;      // 3 subtractions + 1 truncation
  posF32[i] = x;                    // 1 write
  if (x < minX) minX = x;           // 1 compare
  // ... repeat for y, z
}
```

**Computational Complexity**: O(v) where v = vertex count
- CPU bound: arithmetic + branch (min/max comparisons)

**Timing Estimate**:
- **Any size**: **0.2–3 ms** (slightly heavier than centroid calc due to min/max)

**Bottleneck Risk**: ✓ **NEGLIGIBLE**

---

### **Phase 4c: Vertex Attribute Buffer Assembly**
**File**: [ElementMeshExtractor.ts](../web-app/src/synchro/ElementMeshExtractor.ts#L706) — `buildGlb()` (geometry collection)

**Operation**:
- Flatten normals, UVs, colors from all polyfaces
- Allocate typed arrays (normals: Float32, UVs: Float32, colors: Uint8)
- Concatenate per-polyface buffers

**Computational Complexity**: O(v × a) where a = number of attributes (1–4)
- Memory-bound for allocation + memcpy

**Timing Estimate**:
- **Vertex positions only** (trivial): **0.5–1 ms**
- **Positions + normals**: **0.5–2 ms**
- **Positions + normals + UVs + colors**: **1–5 ms**
- Scales with total vertex data volume

**Bottleneck Risk**: ℹ️ **MINIMAL**
- Modern browsers: memcpy bandwidth ~10–50 GB/s
- 100K vertices × 4 attributes × 4 bytes = 1.6 MB → **< 1 ms**

---

### **Phase 4d: glTF JSON + GLB Binary Packing**
**File**: [ElementMeshExtractor.ts](../web-app/src/synchro/ElementMeshExtractor.ts#L850) — GLB builder final section

**Operation**:
- Construct glTF JSON object (accessors, bufferViews, materials, textures)
- Serialize JSON to UTF-8 string
- Align to 4-byte boundaries (JSON: pad with spaces)
- Write GLB header + JSON chunk + BIN chunk

**Sub-phases**:

| Sub-phase | Operation | Complexity | Time |
|-----------|-----------|-----------|------|
| **4di. JSON object creation** | Allocate arrays, set properties | O(accessories) | < 0.5 ms |
| **4dii. JSON.stringify()** | Serialize all object tree | O(JSON size) | 0.5–5 ms |
| **4diii. Encode UTF-8** | TextEncoder | O(JSON bytes) | 0.1–1 ms |
| **4div. GLB layout & write** | Memcpy buffers into final GLB | O(total bytes) | 1–10 ms |

**Computational Complexity**: O(j + b) where j = JSON size, b = binary buffer size
- JSON serialization: O(j) worst case, typically < 8 KB for single-mesh GLB
- Binary packing: O(b) memory-bound

**Timing Estimate**:
- **Small GLB** (< 10 MB): **2–5 ms**
- **Medium GLB** (10–100 MB): **5–20 ms**
- **Large GLB** (> 100 MB): **20–50 ms+**

**Bottleneck Risk**: ℹ️ **MINIMAL**
- JSON serialization is fast in modern JS engines (V8 optimizations)
- Binary packing limited by memory bandwidth

---

### **Phase 5: Centroid Lookup (Optional)**
**File**: [ElementMeshExtractor.ts](../web-app/src/synchro/ElementMeshExtractor.ts#L30) — `queryIModelGlobalOrigin()` (one-time, per iModel)

**Operation**:
- Fetch global origin from iModel RPC (typically called once per iModel)
- Returns global [X, Y, Z] in iModel space

**Timing Estimate**:
- **Cached**: **0 ms**
- **First call**: **50–200 ms** (network latency)

**Note**: Stored in SessionStorage; only needed once per page load.

---

### **Phase 6: IndexedDB Cache Storage (Optional)**
**File**: [GlbCache.ts](../web-app/src/synchro/GlbCache.ts) — `GlbCache.put()`

**Operation**:
- Write GLB + centroid to IndexedDB store `synchro4d-glb-cache`
- Key: `{iModelId}/{changesetId}/{elementId}`

**Timing Estimate**:
- **Write latency**: **1–10 ms** (IDB async, non-blocking)
- **Read latency** (cache hit): **1–5 ms** (IDB lookup)

**Bottleneck Risk**: ✓ **NONE** (async, doesn't block rendering)

---

## End-to-End Timing Summary

### Single Element Extraction (`extractElementGlb()`)

| Scenario | RPC | Parse | Decode | buildGlb | **Total** | Bottleneck |
|----------|-----|-------|--------|----------|-----------|-----------|
| **Tiny element** (< 10KB) | 50 ms | 0.5 ms | 2 ms | 1 ms | **53 ms** | RPC |
| **Small element** (50 KB) | 100 ms | 1 ms | 5 ms | 2 ms | **108 ms** | RPC |
| **Medium element** (500 KB) | 300 ms | 5 ms | 30 ms | 5 ms | **340 ms** | RPC |
| **Large element** (2 MB) | 1000 ms | 10 ms | 100 ms | 15 ms | **1125 ms** | RPC |
| **Very large** (10+ MB) | 2000+ ms | 20 ms | 200+ ms | 30+ ms | **2250+ ms** | RPC |

**Key Insight**: RPC fetch typically **accounts for 80–95%** of total time. Local processing is ~10–20× faster than network.

---

## Performance Bottlenecks & Mitigation

### 1. **RPC Mesh Tessellation (CRITICAL)**
- **Issue**: Server-side geometric tessellation is synchronous and proportional to cube of mesh complexity
- **Mitigation**:
  - Use appropriate `chordTolerance` (default 0.05m); increase for larger elements
  - Batch requests if architecture allows
  - Cache at `GlbCache` level (avoid re-fetching same element)
  - Consider server-side caching (iTwin services)

### 2. **Large Polyface Decoding**
- **Issue**: Smooth normal computation is O(3t) for large meshes (100K+ triangles)
- **Mitigation**:
  - Skip smooth normal computation if already present in FlatBuffer
  - Defer to WebWorker for very large meshes (> 500K triangles)
  - Use lower chord tolerance to reduce triangle count

### 3. **Memory Bandwidth (Medium elements)**
- **Issue**: > 100K vertices cause L3 cache spills, main memory I/O dominates
- **Mitigation**:
  - Use appropriate precision (Float32 vs Float64 for position)
  - Compress normals to Snorm8 (if not requiring high precision)
  - Consider draco compression in GLB (reduces payload 10–100×)

### 4. **Sequential PLFC Decoding**
- **Issue**: Multiple polyfaces per element decoded sequentially
- **Mitigation**:
  - Parallelize PLFC decoding in Web Worker
  - Batch multiple elements across workers

---

## Optimization Opportunities

### Quick Wins (1–2 week effort)
1. **Increase default chord tolerance** (0.05m → 0.1–0.2m)
   - **Impact**: 30–50% reduction in RPC + decode time
   - **Trade-off**: Slight visual quality loss for distant objects

2. **Parallel PLFC decoding (Web Worker)**
   - **Impact**: 2–3× speedup for multi-PLFC elements
   - **Effort**: ~3h implementation

3. **IndexedDB cache prefetching**
   - **Impact**: Eliminates RPC for repeated views
   - **Effort**: ~2h implementation

### Medium-term (2–4 week effort)
4. **Draco compression**
   - **Impact**: 10–100× payload reduction, 5–10 ms decompression
   - **Trade-off**: 3–5 ms decompression overhead
   - **Effort**: Integrate draco.js library (~4h)

5. **Server-side mesh caching**
   - **Impact**: 50–80% reduction in RPC latency after first request
   - **Effort**: iTwin API integration (~5h)

---

## Recommendations for `.env` Configuration

Add these performance tuning parameters:

```env
# GLB Extraction Tuning
GLB_CHORD_TOLERANCE=0.1          # meters; increase from default 0.05 for speed
GLB_ANGLE_TOLERANCE=1.0          # degrees; increase from default 0.5 for speed
GLB_ENABLE_CACHE=true            # IndexedDB caching (very low cost)
GLB_CACHE_TTL_HOURS=72           # Cache expiry for changeset updates
GLB_WORKER_POOL_SIZE=2           # Number of Web Workers for PLFC decode

# Frame rate targets
TARGET_FPS=30                     # 4D animation frame rate
PLAYBACK_FETCH_AHEAD_FRAMES=10   # Pre-fetch N frames worth of GLBs
```

---

## Testing & Monitoring

### Recommended Metrics
- **RPC latency** (network waterfall)
- **Decode time** (FlatBuffer → Polyface)
- **buildGlb() time** (geometry packing)
- **Cache hit rate** (% of queries hitting IndexedDB)
- **Memory allocation** (total GLBs in VRAM)

### Sample Performance Monitoring Code

```typescript
const t0 = performance.now();
const rawBinary = await fetchElementMeshBinary(opts);  // Phase 1
const t1 = performance.now();

const chunks = parseLmshChunks(rawBinary);  // Phase 2
const t2 = performance.now();

const polyfaces = chunks
  .filter(c => c.magic === "PLFC")
  .map(c => decodePlfc(c.data));  // Phase 3
const t3 = performance.now();

const { glb, centroid } = buildGlb(polyfaces, matProps);  // Phase 4
const t4 = performance.now();

console.log(`[GLB] RPC: ${t1-t0}ms, Parse: ${t2-t1}ms, Decode: ${t3-t2}ms, Build: ${t4-t3}ms, Total: ${t4-t0}ms`);
```

---

## Conclusion

The GLB extraction pipeline is **RPC-bound** for most real-world scenarios. Local processing (parsing + decoding + building) accounts for only **10–20%** of total time. Optimizations should focus on:

1. **Reducing RPC payload** (chord tolerance, caching) — **80% impact potential**
2. **Parallelizing decode** (Web Workers) — **20% impact potential**
3. **Memory efficiency** (compression) — **5–10% impact potential**

For typical 4D construction models, expect **100–500 ms per element** on modern broadband; **500–2000+ ms** for very large elements.
