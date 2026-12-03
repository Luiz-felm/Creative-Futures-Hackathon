import {
  Ion,
  ITwinData,
  ITwinPlatform,
  Viewer,
} from "cesium";
import * as Cesium from "cesium";
import "cesium/Build/Cesium/Widgets/widgets.css";
import "./style.css";
import { signIn } from "./auth";
import { createSynchro4DSchedules } from "./synchro/Synchro4DSchedules";
import { normalizeId } from "./synchro/ElementHierarchy";
import { fetchElementPolyfaces, buildMultiMaterialGlb } from "./synchro/ElementMeshExtractor";
import type { GlbMaterialProps, DecodedPolyface } from "./synchro/ElementMeshExtractor";
import { extractTileFeatureCentroids, releaseCentroidArrays } from "./synchro/FeatureCentroidExtractor";
import { GlbCache } from "./synchro/GlbCache";
import type { StoredMaterialEntry } from "./synchro/GlbCache";
import { queryIModelMaterials, queryTextureData, queryElementMaterialMap } from "./synchro/IModelMaterialQuery";
import type { IModelMaterialInfo, IModelTextureData } from "./synchro/IModelMaterialQuery";
import { DEFAULT_PIPELINE_CONFIG } from "./synchro/types";
import { ConcurrencyPool } from "./synchro/ConcurrencyPool";
import { ElementHighlighter } from "./synchro/ElementHighlighter";
import { resolvePickedElementId } from "./synchro/ScenePickResolver";
import { mountGanttUI } from "./ui/mountGanttUI";
import { mountSetupGuidance, type RequiredEnvKey } from "./ui/SetupGuidanceDialog";
import type { GanttUiHandle } from "./ui/ganttUiTypes";
import { buildFromScheduleData } from "./ui/gantt/state/ganttModel";
import { resolveTask } from "./ui/gantt/state/taskResolver";

// ── Environment variables ──────────────────────────────────────
const REQUIRED_ENV_KEYS: RequiredEnvKey[] = [
  "VITE_ION_TOKEN",
  "VITE_CLIENT_ID",
  "VITE_IMODEL_ID",
  "VITE_ITWIN_ID",
];

function readEnv(key: RequiredEnvKey): string | undefined {
  const value = (import.meta.env as Record<string, string | undefined>)[key]?.trim();
  return value || undefined;
}

const missingEnvKeys = REQUIRED_ENV_KEYS.filter((key) => !readEnv(key));

// ── Bootstrap ──────────────────────────────────────────────────
document.querySelector<HTMLDivElement>("#app")!.innerHTML = `
  <main id="cesiumContainer" aria-label="3D model viewer" style="width:100%;height:100vh;background:#111b24;"></main>
`;

async function main() {
  if (missingEnvKeys.length > 0) {
    const uiRoot = document.getElementById("ui-root")!;
    mountSetupGuidance(uiRoot, missingEnvKeys);
    return;
  }

  const ION_TOKEN = readEnv("VITE_ION_TOKEN")!;
  const CLIENT_ID = readEnv("VITE_CLIENT_ID")!;
  const IMODEL_ID = readEnv("VITE_IMODEL_ID")!;
  const ITWIN_ID = readEnv("VITE_ITWIN_ID")!;

  // 1. Configure Cesium Ion
  Ion.defaultAccessToken = ION_TOKEN;

  // 2. Create a basic viewer
  const viewer = new Viewer("cesiumContainer", {
    timeline: false,
    animation: false,
  });

  viewer.scene.debugShowFramesPerSecond = true;
  viewer.scene.globe.show = true;

  // ── React StrataKit UI overlay ──────────────────────────────────────────────
  // Mutable variables captured by overlay callbacks (populated lazily).
  let currentTileset: Cesium.Cesium3DTileset | undefined = undefined;
  type SyncController = NonNullable<Awaited<ReturnType<typeof createSynchro4DSchedules>>>;
  let syncController: SyncController | null = null;
  let currentGanttModel: ReturnType<typeof buildFromScheduleData> | null = null;
  let elementHighlighter: ElementHighlighter | null = null;
  let inspectEnabled = false;

  const selectTaskAndHighlight = (taskId: string | null) => {
    ui.setSelectedTask(taskId);

    if (!taskId || !currentGanttModel || !elementHighlighter) {
      elementHighlighter?.clear();
      ui.setHighlightCount(0);
      return;
    }

    const node = currentGanttModel.byTaskId.get(taskId);
    if (!node) {
      elementHighlighter.clear();
      ui.setHighlightCount(0);
      return;
    }

    // [inspect debug] A bound element only highlights if its tile is currently
    // loaded as a scene feature. Compare against the LOADED animated-element set
    // (NOT extractableElementIds — that is a narrow transform-extraction subset).
    const loadedIds = new Set(syncController?.getLoadedElementIds() ?? []);
    const loadedMatches = node.elementIds.filter((id) => loadedIds.has(id)).length;
    console.debug(
      "[inspect] highlight task", taskId, "→",
      node.elementIds.length, "bound id(s);",
      loadedMatches, "currently loaded in the scene. sample bound:",
      node.elementIds.slice(0, 5),
    );
    if (loadedMatches === 0 && node.elementIds.length > 0) {
      console.warn(
        "[inspect] none of this task's bound elements are loaded right now —",
        "they will highlight once their tiles stream into view.",
      );
    }

    const count = elementHighlighter.highlightElements(node.elementIds);
    ui.setHighlightCount(count);
  };

  const uiRoot = document.getElementById("ui-root")!;
  const ui: GanttUiHandle = mountGanttUI(uiRoot, {
    onPlayPause: () => {
      syncController?.togglePlayPause();
      ui.setPlaying(syncController?.isPlaying ?? false);
    },
    onStop: () => {
      if (!syncController) return;
      syncController.stop();
      ui.setPlayhead(syncController.currentDate.getTime());
      ui.setPlaying(syncController.isPlaying);
    },
    onGoToStart: () => {
      if (!syncController) return;
      syncController.goToStart();
      ui.setPlayhead(syncController.currentDate.getTime());
      ui.setPlaying(syncController.isPlaying);
    },
    onGoToEnd: () => {
      if (!syncController) return;
      syncController.goToEnd();
      ui.setPlayhead(syncController.currentDate.getTime());
      ui.setPlaying(syncController.isPlaying);
    },
    onSeekDate: (ms) => {
      if (!syncController) return;
      syncController.setDate(new Date(ms));
      ui.setPlayhead(syncController.currentDate.getTime());
      ui.setPlaying(syncController.isPlaying);
    },
    onSetSpeed: (daysPerSec) => {
      syncController?.setSpeed(daysPerSec);
      ui.setSpeed(daysPerSec);
    },
    onToggleLoop: (next) => {
      if (!syncController) return;
      syncController.loop = next;
      ui.setLoop(next);
    },
    onSetActiveRange: (startMs, endMs) => {
      if (!syncController) return;
      syncController.setActiveRange(new Date(startMs), new Date(endMs));
      ui.setActiveRange(
        syncController.activeStartDate.getTime(),
        syncController.activeEndDate.getTime(),
      );
      ui.setPlayhead(syncController.currentDate.getTime());
    },
    onResetRange: () => {
      if (!syncController) return;
      syncController.resetActiveRange();
      ui.setActiveRange(
        syncController.activeStartDate.getTime(),
        syncController.activeEndDate.getTime(),
      );
      ui.setPlayhead(syncController.currentDate.getTime());
    },
    onSetTimescale: (scale) => ui.setTimescale(scale),
    onFocusTimeline: () => { if (currentTileset) void viewer.flyTo(currentTileset); },
    onFitAll: () => { if (currentTileset) void viewer.flyTo(currentTileset); },
    onSelectTask: (taskId) => {
      selectTaskAndHighlight(taskId);
    },
    onToggleInspect: (next) => {
      inspectEnabled = next;
      ui.setInspect(next);
    },
    onToggleExpand: (_taskId) => {},
  });

  viewer.scene.canvas.addEventListener("click", (event) => {
    if (!inspectEnabled || !syncController || !currentGanttModel) {
      return;
    }

    const rect = viewer.scene.canvas.getBoundingClientRect();
    const position = new Cesium.Cartesian2(event.clientX - rect.left, event.clientY - rect.top);
    const elementId = resolvePickedElementId(viewer.scene, position);
    if (!elementId) {
      console.debug("[inspect] click: no visible element under cursor (drillPick miss)");
      return;
    }

    const candidates = currentGanttModel.elementToTaskIds.get(elementId) ?? [];
    if (candidates.length === 0) {
      // [inspect debug] Most likely failure point: the picked id namespace differs
      // from the gantt-model / scene id namespace (decimal vs "0x"-hex).
      console.warn(
        "[inspect] picked element matched NO task binding:\n",
        " picked elementId:", elementId, "\n",
        " sample model keys:", [...currentGanttModel.elementToTaskIds.keys()].slice(0, 5), "\n",
        " sample scene keys:", [...syncController.extractableElementIds].slice(0, 5), "\n",
        " → if these formats differ, normalize element ids consistently.",
      );
    }
    const picked = resolveTask(candidates, currentGanttModel, syncController.currentDate.getTime());
    console.debug(
      "[inspect] click resolved:", picked,
      `(from ${candidates.length} candidate task id(s))`,
    );
    if (!picked) {
      return;
    }

    selectTaskAndHighlight(picked.taskId);
  });

  // 3. Authenticate with Bentley iTwin Platform
  const { accessToken, authClient } = await signIn(CLIENT_ID);
  let currentToken = accessToken;
  ITwinPlatform.defaultAccessToken = currentToken.replace("Bearer ", "");

  // Keep the token current on silent refresh
  authClient.onAccessTokenChanged.addListener((newToken: string) => {
    currentToken = newToken;
    ITwinPlatform.defaultAccessToken = newToken.replace("Bearer ", "");
  });

  // 4. Load the iModel tileset via Mesh Export API
  const tileset = await ITwinData.createTilesetFromIModelId({
    iModelId: IMODEL_ID,
  });

  if (!tileset) {
    console.error("Failed to create tileset – check that the iModel has a completed mesh export.");
    return;
  }

  viewer.scene.primitives.add(tileset);
  await viewer.flyTo(tileset);

  currentTileset = tileset;

  // 5. Initialize 4D Schedule Playback
  ui.setPanelVisible(true);

  try {
    // Build a transformVector callback that converts direction vectors from iModel → ECEF space.
    // This is used at timeline build time to convert 3D path keyframes before interpolation,
    // matching Unreal's CoordConv.IModelToUnreal.TransformVector() in Add3DPathTransformToTimeline().
    const rootTransform = (tileset as any).root?.transform;
    const iModelToEcefRot3ForBuild = rootTransform
      ? Cesium.Matrix4.getMatrix3(rootTransform, new Cesium.Matrix3())
      : undefined;
    const transformVector = iModelToEcefRot3ForBuild
      ? (v: { x: number; y: number; z: number }) => {
          const result = Cesium.Matrix3.multiplyByVector(
            iModelToEcefRot3ForBuild,
            new Cesium.Cartesian3(v.x, v.y, v.z),
            new Cesium.Cartesian3(),
          );
          return { x: result.x, y: result.y, z: result.z };
        }
      : undefined;

    const controller = await createSynchro4DSchedules({
      Cesium: Cesium as any,
      tileset: tileset as any,
      iModelId: IMODEL_ID,
      iTwinId: ITWIN_ID,
      getAccessToken: async () => currentToken.replace("Bearer ", ""),
      transformVector,
    });

    if (!controller) {
      console.warn("[main] createSynchro4DSchedules returned null — no schedules found");
      ui.setStatus("No schedules found for this iModel.");
      return;
    }    
    syncController = controller;
    elementHighlighter = new ElementHighlighter({
      applyElementState: (elementId, visualState) => {
        syncController?.applyElementState(elementId, visualState);
      },
    });
    ui.setControlsEnabled(true);
    ui.setStatus("Schedule loaded.");
    ui.setPanelVisible(true);
    ui.setLoop(controller.loop);
    ui.setSpeed(controller.speed);
    ui.setActiveRange(
      controller.activeStartDate.getTime(),
      controller.activeEndDate.getTime(),
    );
    const ganttModel = buildFromScheduleData(controller.scheduleData);
    currentGanttModel = ganttModel;
    ui.setScheduleModel(ganttModel);
    ui.setPlayhead(controller.currentDate.getTime());

    // ── Per-feature world positions for extractable elements ──
    // Shared map: extractable element ID → ECEF centroid (populated as tiles load)
    const elementCentroidsEcef = new Map<string, Cesium.Cartesian3>();
    // Assembly parents → leaf geometry IDs that appeared in tiles
    const assemblyLeafIds = new Map<string, Set<string>>();
    // Extractable parent → extractable child relationships (nested schedule items)
    const extractableChildIds = new Map<string, Set<string>>();
    // Per-leaf ECEF centroids (for placing assembly children at their own tile position)
    const leafCentroidsEcef = new Map<string, Cesium.Cartesian3>();
    {
      const extractableIds = new Set(controller.extractableElementIds);

      const processTile = (tile: Cesium.Cesium3DTile) => {
        const centroids = extractTileFeatureCentroids(tile);
        if (!centroids) return;

        // Release raw POSITION + FEATURE_ID typed arrays now that centroids
        // have been computed — keeps GPU buffers intact for rendering.
        releaseCentroidArrays(tile);

        const content = tile.content;
        const count = content.featuresLength;

        for (let i = 0; i < count; i++) {
          const feature = content.getFeature(i);
          const elementRaw = feature.getProperty("element");
          if (elementRaw == null) continue;

          const leafId = normalizeId(elementRaw);

          let matchId: string | null = null;
          if (extractableIds.has(leafId)) {
            matchId = leafId;
            // Also track extractable→extractable parent relationships
            // (nested schedule items where both parent and child are extractable)
            const ancestor = controller.getExtractableAncestorId(leafId);
            if (ancestor && ancestor !== leafId) {
              let children = extractableChildIds.get(ancestor);
              if (!children) { children = new Set(); extractableChildIds.set(ancestor, children); }
              children.add(leafId);
            }
          } else {
            const ancestorId = controller.getExtractableAncestorId(leafId);
            if (ancestorId) matchId = ancestorId;
          }
          if (!matchId) continue;

          const worldPos = centroids.get(i);
          if (!worldPos) continue;

          // Track leaf→assembly mapping for assembly fallback extraction
          if (matchId !== leafId) {
            let leaves = assemblyLeafIds.get(matchId);
            if (!leaves) { leaves = new Set(); assemblyLeafIds.set(matchId, leaves); }
            leaves.add(leafId);
            // Store leaf's own ECEF so we can position its extracted GLB
            if (!leafCentroidsEcef.has(leafId)) {
              leafCentroidsEcef.set(leafId, worldPos);
            }
          }

          if (!elementCentroidsEcef.has(matchId)) {
            elementCentroidsEcef.set(matchId, worldPos);
          }
        }
      };

      // Listen for future tile loads
      tileset.tileLoad.addEventListener(processTile);

      // Process tiles that already loaded before we registered the listener
      const walkTiles = (tile: Cesium.Cesium3DTile) => {
        if (tile.content && tile.content.featuresLength > 0) processTile(tile);
        for (const child of tile.children) walkTiles(child);
      };
      walkTiles(tileset.root);
    }

    // Log centroid collection results
    const allExtractable = [...controller.extractableElementIds];
    const withoutCentroid = allExtractable.filter((id) => !elementCentroidsEcef.has(id));
    if (withoutCentroid.length > 0) {
      console.warn(`[centroid] Missing centroids for ${withoutCentroid.length} elements:`, withoutCentroid);
    }

    // ── Compute green centroid (tile-based ECEF) for group correction ──
    let greenDotEcef: Cesium.Cartesian3 | null = null;
    if (elementCentroidsEcef.size > 0) {
      const sum = new Cesium.Cartesian3(0, 0, 0);
      for (const pos of elementCentroidsEcef.values()) {
        Cesium.Cartesian3.add(sum, pos, sum);
      }
      greenDotEcef = Cesium.Cartesian3.divideByScalar(
        sum, elementCentroidsEcef.size, new Cesium.Cartesian3(),
      );
    }

    // ── Extract element GLBs and position using globalOrigin ──
    interface ElementModelEntry {
      model: Cesium.Model;
      baseMatrix: Cesium.Matrix4;
    }

    /**
     * Recursively collect all descendant leaf IDs for an element.
     * Combines non-extractable tile leaves (assemblyLeafIds) with
     * extractable-to-extractable children (extractableChildIds), recursing
     * through intermediate assemblies so deeply nested geometry is included.
     */
    function getAllDescendantLeafIds(
      elementId: string,
      nonExtractableLeaves: Map<string, Set<string>>,
      extractableChildren: Map<string, Set<string>>,
    ): Set<string> {
      const result = new Set<string>();
      const queue = [elementId];
      const visited = new Set<string>();
      while (queue.length > 0) {
        const current = queue.pop()!;
        if (visited.has(current)) continue;
        visited.add(current);
        // Add non-extractable leaves (actual geometry IDs from tiles)
        const leaves = nonExtractableLeaves.get(current);
        if (leaves) for (const lid of leaves) result.add(lid);
        // Recurse into extractable children (nested schedule items)
        const children = extractableChildren.get(current);
        if (children) {
          for (const cid of children) {
            // If child has its own descendants, recurse into it
            const hasDescendants = nonExtractableLeaves.has(cid) || extractableChildren.has(cid);
            if (hasDescendants) {
              queue.push(cid);
            } else {
              // Leaf extractable element — add directly
              result.add(cid);
            }
          }
        }
      }
      return result;
    }

    const elementModels = new Map<string, ElementModelEntry[]>();

    {
      const elementIds = [...controller.extractableElementIds];
      const iModelToEcef = tileset!.root.transform;

      // Show loading bar
      ui.showProgress(true);

      // Phase 1: Extract all GLBs (with IndexedDB cache)
      const glbCache = new GlbCache();
      interface ExtractedEntry {
        elementId: string;
        glb: Uint8Array;
        centroidIModel: { x: number; y: number; z: number };
        isAssemblyChild: boolean;
        leafId?: string;
      }
      const extracted: ExtractedEntry[] = [];
      const changesetId = controller.changesetId;
      let cacheHits = 0;
      let cacheMisses = 0;

      // ── Query material properties & textures from iModel ──
      const rpcPool = new ConcurrencyPool(DEFAULT_PIPELINE_CONFIG.extractConcurrency);
      const rpcOpts = {
        getAccessToken: async () => currentToken.replace("Bearer ", ""),
        iTwinId: ITWIN_ID,
        iModelId: IMODEL_ID,
        changesetId,
        onRateLimit: () => rpcPool.onRateLimit(),
      };      

      // ── T013: Check material cache before RPC ──
      let materialMap = new Map<string, IModelMaterialInfo>();
      let elementMaterialMap = new Map<string, string[]>();
      let materialCacheHit = false;

      const cachedMaterials: StoredMaterialEntry | null = await glbCache
        .getMaterials(IMODEL_ID, changesetId)
        .catch(() => null);

      
      if (cachedMaterials) {
        materialCacheHit = true;
        materialMap = new Map(
          cachedMaterials.materialMap as [string, IModelMaterialInfo][],
        );
        elementMaterialMap = new Map(cachedMaterials.elementMaterialMap);
      } else {
        try {
          materialMap = await queryIModelMaterials(rpcOpts);
        } catch (err) {
          console.warn("[extract] Material query failed, will use defaults:", err);
        }
      }
      
      // Fetch texture images for materials that have Pattern textures (parallel)
      const textureCache = new Map<string, IModelTextureData>();
      {
        const uniqueTexIds = [...new Set(
          [...materialMap.values()]
            .map((mat) => mat.patternTextureId)
            .filter((id): id is string => id != null),
        )];

        if (uniqueTexIds.length > 0) {
          ui.setProgressLabel(`Downloading ${uniqueTexIds.length} textures…`);
          ui.setProgress(0);
          
          let completed = 0;
          let totalBytes = 0;
          let successCount = 0;
          let failCount = 0;

          await Promise.all(
            uniqueTexIds.map(async (texId) => {
              try {
                const texData = await queryTextureData(rpcOpts, texId);
                if (texData) {
                  textureCache.set(texId, texData);
                  totalBytes += texData.bytes.byteLength;
                  successCount++;
                } else {
                  failCount++;
                  console.warn(`[Texture] ${texId} | No data (null response)`);
                }
              } catch (err) {
                failCount++;
                console.warn(`[Texture] ${texId} | Download failed:`, err);
              } finally {
                completed++;
                ui.setProgress(completed / uniqueTexIds.length * 0.5);
                ui.setProgressLabel(`Downloading textures… ${completed} / ${uniqueTexIds.length}`);
              }
            }),
          );
          
        }
      }

      // ── Query element→material map (must complete before extraction for correct textures) ──
      // Gather all IDs we might actually extract: top-level + all descendants
      const allQueryIds = [...elementIds];
      for (const eid of elementIds) {
        const allLeaves = getAllDescendantLeafIds(eid, assemblyLeafIds, extractableChildIds);
        for (const lid of allLeaves) allQueryIds.push(lid);
      }

      if (!materialCacheHit) {
        try {
          elementMaterialMap = await queryElementMaterialMap(rpcOpts, allQueryIds);
        } catch (err) {
          console.warn("[extract] Element→material mapping failed:", err);
        }

        // Cache material data after successful fetch
        await glbCache
          .putMaterials(IMODEL_ID, changesetId, materialMap as Map<string, unknown>, elementMaterialMap)
          .catch(() => {});
      }

      // Build a quick lookup: pick the first material that has a color/texture
      // (Many elements share the same material; the mapping is by materialId)
      const materialList = [...materialMap.values()];

      /** Convert a material ID to GlbMaterialProps */
      function matIdToProps(matId: string): GlbMaterialProps {
        const mat = materialMap.get(matId) ?? null;
        const result: GlbMaterialProps = {
          baseColorFactor: mat?.baseColor ?? [0.7, 0.7, 0.7, 1.0],
          metallicFactor: mat?.metallicFactor ?? 0.0,
          roughnessFactor: mat?.roughnessFactor ?? 0.7,
          doubleSided: true,
        };
        if (mat?.patternTextureId) {
          const texData = textureCache.get(mat.patternTextureId);
          if (texData) {
            result.textureImage = texData.bytes;
            result.textureMimeType = texData.format === 2 ? "image/png" : "image/jpeg";
          }
        }
        return result;
      }

      const rpcBase = {
        getAccessToken: async () => currentToken.replace("Bearer ", ""),
        iTwinId: ITWIN_ID,
        iModelId: IMODEL_ID,
        changesetId,
        onRateLimit: () => rpcPool.onRateLimit(),
      };

      /**
       * Fetch polyfaces for one element ID and tag each with its materialId.
       * Returns one entry per PLFC chunk decoded.
       */
      async function fetchTaggedPolyfaces(
        leafId: string,
        fallbackIdx: number,
      ): Promise<{ polyface: DecodedPolyface; materialId: string }[]> {
        const polyfaces = await fetchElementPolyfaces({ ...rpcBase, elementId: leafId });
        if (!polyfaces) return [];
        const matIds = elementMaterialMap.get(leafId) ?? [];
        return polyfaces.map((pf, i) => ({
          polyface: pf,
          // Use per-chunk materialId; fall back to last known or cycling fallback
          materialId: matIds[i] ?? matIds[matIds.length - 1] ?? (materialList.length > 0
            ? materialList[fallbackIdx % materialList.length].materialId
            : "unknown"),
        }));
      }

      /**
       * Group tagged polyfaces by materialId, build ONE multi-material GLB.
       * Single mesh with multiple primitives → one Cesium.Model per element.
       */
      function buildElementGlb(
        tagged: { polyface: DecodedPolyface; materialId: string }[],
      ): { glb: Uint8Array; centroidIModel: { x: number; y: number; z: number } } {
        const groupMap = new Map<string, DecodedPolyface[]>();
        for (const t of tagged) {
          let arr = groupMap.get(t.materialId);
          if (!arr) { arr = []; groupMap.set(t.materialId, arr); }
          arr.push(t.polyface);
        }
        const groups = [...groupMap.entries()].map(([matId, polyfaces]) => ({
          polyfaces,
          matProps: matIdToProps(matId),
        }));
        const { glb, centroid } = buildMultiMaterialGlb(groups);
        return { glb, centroidIModel: centroid };
      }

      let totalFetchMs = 0;
      let totalBuildMs = 0;
      let totalCacheWriteMs = 0;

      // Process elements with bounded concurrency — actual RPC calls gated by rpcPool
      const ELEMENT_CONCURRENCY = 50; // High: pool gates the real bottleneck (RPCs)
      let completedCount = 0;

      /** T020: Monotonic progress update — always shows increasing count. */
      function updateProgress(): void {
        const pct = Math.round((completedCount / elementIds.length) * 100);
        ui.setProgressLabel(`Extracting elements… ${completedCount} / ${elementIds.length}`);
        ui.setProgress(0.5 + pct / 200);
      }

      async function processOneElement(elementId: string, idx: number): Promise<void> {

        // Resolve ALL descendant leaves (non-extractable + nested extractable children)
        const allChildIds = getAllDescendantLeafIds(elementId, assemblyLeafIds, extractableChildIds);
        const isAssembly = allChildIds.size > 0;

        // ── Check GLB cache first ──
        const cached = await glbCache.get(IMODEL_ID, changesetId, elementId).catch(() => null);
        if (cached) {
          if (glbCache.isEmptySentinel(cached)) {
            cacheHits++;
          } else {
            cacheHits++;
            extracted.push({ elementId, glb: cached.glb, centroidIModel: cached.centroidIModel, isAssemblyChild: isAssembly });
          }
          completedCount++;
          updateProgress();
          return;
        }

        // ── Cache miss — fetch from iModel RPC ──
        cacheMisses++;

        // Collect leaf IDs to fetch polyfaces from
        const leafIds = allChildIds.size > 0 ? [...allChildIds] : [elementId];

        // Fetch polyfaces from ALL leaves via the shared RPC pool
        // (prevents assembly bursts from overwhelming the API)
        const tFetchStart = performance.now();
        const taggedArrays = await Promise.all(
          leafIds.map((lid, ci) =>
            rpcPool.run(() => fetchTaggedPolyfaces(lid, idx * 1000 + ci)),
          ),
        );
        const tFetchEnd = performance.now();
        const allTagged = taggedArrays.flat();

        if (allTagged.length === 0) {
          if (idx < 3) console.warn(`[Extract] ${elementId}: no polyfaces decoded`);
          await glbCache.putEmpty(IMODEL_ID, changesetId, elementId).catch(() => {});
          completedCount++;
          updateProgress();
          return;
        }

        // Build ONE multi-material GLB per element → one Cesium.Model
        const tBuildStart = performance.now();
        const result = buildElementGlb(allTagged);
        const tBuildEnd = performance.now();

        // Store in cache for next load
        const tCacheStart = performance.now();
        await glbCache.put(IMODEL_ID, changesetId, elementId, result).catch(() => {});
        const tCacheEnd = performance.now();

        extracted.push({ elementId, glb: result.glb, centroidIModel: result.centroidIModel, isAssemblyChild: isAssembly });
        
        totalFetchMs += tFetchEnd - tFetchStart;
        totalBuildMs += tBuildEnd - tBuildStart;
        totalCacheWriteMs += tCacheEnd - tCacheStart;

        completedCount++;
        updateProgress();        
      }

      // Bounded concurrency runner
      {
        const executing = new Set<Promise<void>>();
        for (let idx = 0; idx < elementIds.length; idx++) {
          const p = processOneElement(elementIds[idx], idx).then(() => { executing.delete(p); });
          executing.add(p);
          if (executing.size >= ELEMENT_CONCURRENCY) {
            await Promise.race(executing);
          }
        }
        await Promise.all(executing);
      }

      // Phase 2: Position and add all models using globalOrigin
      ui.setProgressLabel(`Placing ${extracted.length} models…`);
      ui.setProgress(1);

      const failed: string[] = [];
      let modelLoadSuccessCount = 0;
      let modelLoadFailCount = 0;

      for (const e of extracted) {
        const tModelStart = performance.now();
        
        const baseMatrix = Cesium.Matrix4.multiply(
          iModelToEcef,
          Cesium.Matrix4.fromTranslation(
            new Cesium.Cartesian3(e.centroidIModel.x, e.centroidIModel.y, e.centroidIModel.z),
          ),
          new Cesium.Matrix4(),
        );

        const blobUrl = URL.createObjectURL(new Blob([e.glb.buffer as ArrayBuffer], { type: "model/gltf-binary" }));
        try {
          const model = await Cesium.Model.fromGltfAsync({
            url: blobUrl,
            modelMatrix: Cesium.Matrix4.clone(baseMatrix),
            show: false,
            incrementallyLoadTextures: false,
            upAxis: Cesium.Axis.Z,
            forwardAxis: Cesium.Axis.X,
          });
          
          URL.revokeObjectURL(blobUrl);
          viewer.scene.primitives.add(model);
          const entries = elementModels.get(e.elementId) ?? [];
          entries.push({ model, baseMatrix });
          elementModels.set(e.elementId, entries);
          modelLoadSuccessCount++;
          
          
        } catch (err) {
          const tModelEnd = performance.now();
          const modelLoadMs = tModelEnd - tModelStart;
          
          URL.revokeObjectURL(blobUrl);
          failed.push(e.elementId);
          modelLoadFailCount++;
          console.warn(`[Model.load] ${e.elementId} | Failed after ${modelLoadMs.toFixed(1)}ms:`, err);
        }
      }      

      // Hide loading bar
      ui.showProgress(false);

      // ── Shift all models as a group to align with tile centroids ──
      if (greenDotEcef && elementModels.size > 0) {
        // Compute red centroid (one per element ID)
        const elementGlobalOriginEcef = new Map<string, Cesium.Cartesian3>();
        for (const e of extracted) {
          if (!elementGlobalOriginEcef.has(e.elementId)) {
            elementGlobalOriginEcef.set(e.elementId, Cesium.Matrix4.multiplyByPoint(
              iModelToEcef,
              new Cesium.Cartesian3(e.centroidIModel.x, e.centroidIModel.y, e.centroidIModel.z),
              new Cesium.Cartesian3(),
            ));
          }
        }
        const redSum = new Cesium.Cartesian3(0, 0, 0);
        for (const pos of elementGlobalOriginEcef.values()) {
          Cesium.Cartesian3.add(redSum, pos, redSum);
        }
        const redCentroidEcef = Cesium.Cartesian3.divideByScalar(
          redSum, elementGlobalOriginEcef.size, new Cesium.Cartesian3(),
        );

        const offsetEcef = Cesium.Cartesian3.subtract(
          greenDotEcef, redCentroidEcef, new Cesium.Cartesian3(),
        );
        for (const entries of elementModels.values()) {
          for (const entry of entries) {
            const pos = Cesium.Matrix4.getTranslation(entry.baseMatrix, new Cesium.Cartesian3());
            Cesium.Cartesian3.add(pos, offsetEcef, pos);
            const shifted = Cesium.Matrix4.setTranslation(entry.baseMatrix, pos, new Cesium.Matrix4());
            entry.model.modelMatrix = shifted;
            entry.baseMatrix = shifted;
          }
        }
      }

      // Show all models now that they are in place
      for (const entries of elementModels.values()) {
        for (const entry of entries) {
          entry.model.show = true;
        }
      }

      // ── Register extracted elements with 4D controller ──
      // This hides their tileset copies and drives GLB show/hide + transform per frame.
      controller.registerExtractedElements(new Set(elementModels.keys()));

      // Pre-compute inverse once (iModelToEcef is constant for the tileset)
      const iModelToEcefInv = Cesium.Matrix4.inverse(iModelToEcef, new Cesium.Matrix4());
      // Extract the 3×3 rotational part of iModelToEcef for vector/axis conversion.
      // This converts directions from iModel space → ECEF space (like Unreal's TransformVector).
      const iModelToEcefRot3 = Cesium.Matrix4.getMatrix3(iModelToEcef, new Cesium.Matrix3());
      // Scratch matrices reused per frame to avoid GC pressure
      const _scratchMat4A = new Cesium.Matrix4();
      const _scratchMat4B = new Cesium.Matrix4();
      const _scratchMat4C = new Cesium.Matrix4();

      controller.onExtractedElementState = (elementId, state) => {
        const entries = elementModels.get(elementId);
        if (!entries) return;

        const visible = state.opacity > 0;

        for (const entry of entries) {
          entry.model.show = visible;

          if (!visible) continue;

          if (state.transform) {
            const t = state.transform.translation;
            const q = state.transform.rotation;

            if (state.transform.anchor === "static") {
              // Static anchor: rotation & translation stored in raw iModel space.
              // Unreal (row-vector L→R): UnrealToIModel * Rotation * Translation * IModelToUnreal
              // CesiumJS (col-major R→L): iModelToEcef * T * R * iModelToEcef⁻¹
              // Ref: ITwinSynchro4DSchedules.cpp ComputeTransformFromFinalizedKeyframe() Static branch
              const rotMatrix = Cesium.Matrix3.fromQuaternion(
                Cesium.Quaternion.conjugate(new Cesium.Quaternion(q.x, q.y, q.z, q.w), new Cesium.Quaternion()),
              );
              const R = Cesium.Matrix4.fromRotationTranslation(rotMatrix, Cesium.Cartesian3.ZERO);
              const T = Cesium.Matrix4.fromTranslation(new Cesium.Cartesian3(t.x, t.y, t.z));
              const step1 = Cesium.Matrix4.multiply(R, iModelToEcefInv, _scratchMat4A);
              const step2 = Cesium.Matrix4.multiply(T, step1, _scratchMat4B);
              const computed = Cesium.Matrix4.multiply(iModelToEcef, step2, _scratchMat4C);
              entry.model.modelMatrix = Cesium.Matrix4.multiply(computed, entry.baseMatrix, new Cesium.Matrix4());
            } else if (state.transform.anchor === "path") {
              // Path anchor (pre-converted): translation & rotation already in world/ECEF space.
              // Converted at build time in TimelineBuilder.applyPathKeyframes() so that
              // interpolation (nlerp/slerp) happens in ECEF space, matching Unreal exactly.
              // Compose: T(anchor + d) * R * T(-anchor) * base
              // Ref: ITwinSynchro4DSchedules.cpp ComputeTransformFromFinalizedKeyframe() Original branch
              const dEcef = new Cesium.Cartesian3(t.x, t.y, t.z);
              const rotMatEcef = Cesium.Matrix3.fromQuaternion(
                Cesium.Quaternion.conjugate(new Cesium.Quaternion(q.x, q.y, q.z, q.w), new Cesium.Quaternion()),
              );
              const R_ecef = Cesium.Matrix4.fromRotationTranslation(rotMatEcef, Cesium.Cartesian3.ZERO);

              // anchor = element center in ECEF
              const anchorEcef = Cesium.Matrix4.getTranslation(entry.baseMatrix, new Cesium.Cartesian3());

              // T(-anchor) then R_ecef then T(anchor + d_ecef)
              const negAnchor = Cesium.Cartesian3.negate(anchorEcef, new Cesium.Cartesian3());
              const anchorPlusD = Cesium.Cartesian3.add(anchorEcef, dEcef, new Cesium.Cartesian3());

              const TFwd = Cesium.Matrix4.fromTranslation(negAnchor);
              const TBack = Cesium.Matrix4.fromTranslation(anchorPlusD);

              // computed = TBack * R_ecef * TFwd  (column-major, right-to-left)
              const s1 = Cesium.Matrix4.multiply(R_ecef, TFwd, _scratchMat4A);
              const computed = Cesium.Matrix4.multiply(TBack, s1, _scratchMat4B);
              entry.model.modelMatrix = Cesium.Matrix4.multiply(computed, entry.baseMatrix, new Cesium.Matrix4());
            } else {
              // Legacy "original" anchor: iModel-space values, convert at render time.
              // (Fallback if transformVector wasn't provided to buildTimelines)
              const dIModel = new Cesium.Cartesian3(t.x, t.y, t.z);
              const dEcef = Cesium.Matrix3.multiplyByVector(iModelToEcefRot3, dIModel, new Cesium.Cartesian3());

              const qCesium = Cesium.Quaternion.conjugate(new Cesium.Quaternion(q.x, q.y, q.z, q.w), new Cesium.Quaternion());
              const axisIModel = new Cesium.Cartesian3();
              const angle = Cesium.Quaternion.computeAngle(qCesium);
              if (angle > 1e-10) {
                const axis = Cesium.Quaternion.computeAxis(qCesium, axisIModel);
                const axisEcef = Cesium.Matrix3.multiplyByVector(iModelToEcefRot3, axis, new Cesium.Cartesian3());
                Cesium.Cartesian3.normalize(axisEcef, axisEcef);
                Cesium.Quaternion.fromAxisAngle(axisEcef, angle, qCesium);
              }
              const rotMatEcef = Cesium.Matrix3.fromQuaternion(qCesium);
              const R_ecef = Cesium.Matrix4.fromRotationTranslation(rotMatEcef, Cesium.Cartesian3.ZERO);

              const anchorEcef = Cesium.Matrix4.getTranslation(entry.baseMatrix, new Cesium.Cartesian3());
              const negAnchor = Cesium.Cartesian3.negate(anchorEcef, new Cesium.Cartesian3());
              const anchorPlusD = Cesium.Cartesian3.add(anchorEcef, dEcef, new Cesium.Cartesian3());

              const TFwd = Cesium.Matrix4.fromTranslation(negAnchor);
              const TBack = Cesium.Matrix4.fromTranslation(anchorPlusD);

              const s1 = Cesium.Matrix4.multiply(R_ecef, TFwd, _scratchMat4A);
              const computed = Cesium.Matrix4.multiply(TBack, s1, _scratchMat4B);
              entry.model.modelMatrix = Cesium.Matrix4.multiply(computed, entry.baseMatrix, new Cesium.Matrix4());
            }
          } else {
            // No active transform — use base placement
            entry.model.modelMatrix = entry.baseMatrix;
          }
        }
      };

      // Force re-evaluation so GLBs pick up current state immediately
      controller.seek(controller.progress);

      if (failed.length > 0) {
        console.warn(`[extract]   Failed model IDs:`, failed);
      }
    }

    // Date display callback — drives React overlay via imperative handle
    controller.onDateChanged = (date: Date) => {
      ui.setPlayhead(date.getTime());
      ui.setPlaying(controller.isPlaying);
    };

    // Trigger initial date display (play/seek/speed handled by overlay callbacks)
    controller.seek(0);
  } catch (err) {
    ui.setStatus(`Error: ${err instanceof Error ? err.message : String(err)}`);
    console.error("4D Schedule initialization failed:", err);
  }
}

main().catch(console.error);
