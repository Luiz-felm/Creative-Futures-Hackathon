/**
 * Top-level orchestrator — ties all layers together.
 *
 * Layer 7 — Orchestration.
 * Reference: specs/001-synchro-4d-schedules/spec.md, plan.md § Project Structure
 * Unity counterpart: Synchro4DSchedules.cs
 *
 * Sequence:
 *   1. Fetch schedule data (ScheduleApiClient)
 *   2. Build per-element timelines (TimelineBuilder)
 *   3. Fetch element hierarchy (ElementHierarchy)
 *   4. Hook tile lifecycle with hierarchy (TileLifecycleManager)
 *   5. Create PlaybackController
 *   6. Create Synchro4DAnimator
 *   7. Return public API
 *
 * Architecture note:
 *   No CustomShader or GPU textures are used. Colors are applied via
 *   CesiumJS's built-in feature.color/show API (per-tile batch table textures).
 *   Element hierarchy walk-UP maps leaf geometry → animated ancestors.
 */
import { ScheduleApiClient } from "./ScheduleApiClient.js";
import { buildTimelines, propagateSiblingInstallState, computeTimelineBounds } from "./TimelineBuilder.js";
import { SceneMapping } from "./SceneMapping.js";
import { TileLifecycleManager } from "./TileLifecycleManager.js";
import { PlaybackController } from "./PlaybackController.js";
import { Synchro4DAnimator } from "./Synchro4DAnimator.js";
import type { ExtractedElementStateCallback } from "./Synchro4DAnimator.js";
import { ScheduleCache } from "./ScheduleCache.js";
import { ElementHierarchy } from "./ElementHierarchy.js";
import type { DateChangedCallback } from "./PlaybackController.js";
import type {
  ElementVisualState,
  NonAnimatedMode,
  ScheduleData,
  TransformState,
  TransformVectorFn,
} from "./types.js";

// Minimal CesiumJS tileset shape
interface CesiumTileset {
  customShader: unknown;
  maximumScreenSpaceError: number;
  colorBlendMode: number;
  tileLoad: { addEventListener(cb: (tile: unknown) => void): () => void };
  tileUnload: { addEventListener(cb: (tile: unknown) => void): () => void };
  tileVisible: { addEventListener(cb: (tile: unknown) => void): () => void };
}

// Minimal CesiumJS namespace shape
interface CesiumNamespace {
  Color: {
    fromBytes(r: number, g: number, b: number, a: number): unknown;
    WHITE: unknown;
  };
  Cesium3DTileColorBlendMode: {
    HIGHLIGHT: number;
    REPLACE: number;
    MIX: number;
  };
}

export interface CreateSynchro4DOptions {
  /** The CesiumJS module namespace. */
  Cesium: CesiumNamespace;
  /** The 3D Tileset to animate. */
  tileset: CesiumTileset;
  /** The iModel ID. */
  iModelId: string;
  /** The iTwin (project) ID. */
  iTwinId: string;
  /** Function that returns a fresh access token. */
  getAccessToken: () => Promise<string>;
  /** Initial playback speed (days/second). Default: 1.0 */
  speed?: number;
  /** Changeset ID for cache key (optional). */
  changesetId?: string;
  /**
   * Optional function that transforms a direction vector from iModel space to world/ECEF space.
   * When provided, 3D path keyframes are pre-converted at build time (matching Unreal's approach),
   * which ensures correct interpolation for multi-keyframe curved paths.
   * Equivalent to Unreal's CoordConv.IModelToUnreal.TransformVector().
   */
  transformVector?: TransformVectorFn;
}

/** Public API returned by createSynchro4DSchedules. */
export interface Synchro4DController {
  /** The resolved changeset ID used for iModel RPC queries. */
  readonly changesetId: string;
  /** The full schedule data (tasks, bindings, profiles) — used by the Gantt UI. */
  readonly scheduleData: ScheduleData;
  play(): void;
  pause(): void;
  togglePlayPause(): void;
  seek(normalizedPosition: number): void;
  setSpeed(multiplier: number): void;
  get speed(): number;
  setDate(date: Date): void;
  setActiveRange(start: Date, end: Date): void;
  resetActiveRange(): void;
  stop(): void;
  goToStart(): void;
  goToEnd(): void;
  get activeStartDate(): Date;
  get activeEndDate(): Date;
  get loop(): boolean;
  set loop(value: boolean);
  setNonAnimatedMode(mode: NonAnimatedMode): void;
  /** SPIKE: Toggle magenta highlight for elements that need extraction. */
  setSpikeHighlightExtracts(enabled: boolean): void;
  /** SPIKE: Get extractable element count. */
  get extractableElementCount(): number;
  /** SPIKE: Get the set of extractable (transform-animated) element IDs. */
  get extractableElementIds(): ReadonlySet<string>;
  /** SPIKE: Check if a leaf element (or any of its ancestors) is extractable. */
  isElementExtractable(leafElementId: string): boolean;
  /** SPIKE: Resolve a leaf element to its specific extractable ancestor ID (or itself if directly extractable). */
  getExtractableAncestorId(leafElementId: string): string | null;
  /** SPIKE: Get the tile bounding sphere center (ECEF) for an element, if loaded. */
  getElementTileCenterEcef(elementId: string): { x: number; y: number; z: number } | null;
  /** SPIKE: Get the tile bounding sphere radius for an element, if loaded. */
  getElementTileRadius(elementId: string): number | null;
  /** Get the current transform state for a specific element (null if no active transform). */
  getElementTransform(elementId: string): TransformState | null;
  applyElementState(elementId: string, state: ElementVisualState): void;
  /** Diagnostic: element IDs that currently have loaded scene features (highlight target). */
  getLoadedElementIds(): IterableIterator<string>;
  /** Get all descendant element IDs for a given element (including itself). */
  getDescendantIds(elementId: string): ReadonlySet<string>;
  /**
   * Register element IDs that have extracted GLB copies.
   * Their tileset features will be hidden; the per-frame callback drives GLB show/hide + transform.
   */
  registerExtractedElements(ids: ReadonlySet<string>): void;
  /**
   * Per-frame callback fired for each extracted element with its current visual state.
   * Use `state.opacity` for show/hide and `state.transform` for translation + rotation.
   */
  set onExtractedElementState(callback: ExtractedElementStateCallback | null);
  get currentDate(): Date;
  get isPlaying(): boolean;
  get progress(): number;
  set onDateChanged(callback: DateChangedCallback | null);
  destroy(): void;
}



/**
 * Create and initialize the 4D Synchro Schedule visualization system.
 *
 * @returns A controller API, or null if no schedules exist for the iModel.
 */
export async function createSynchro4DSchedules(
  options: CreateSynchro4DOptions,
): Promise<Synchro4DController | null> {
  const { Cesium, tileset, iModelId, iTwinId, getAccessToken } = options;
  const changesetId = options.changesetId ?? "default";

  // 0. Resolve latest changeset ID (needed for iModel RPC queries)
  const resolvedChangesetId = await resolveLatestChangesetId(iModelId, getAccessToken);

  // 1. Fetch schedule data (check cache first)
  const cache = new ScheduleCache();
  let scheduleData = await cache.getCached(iModelId, changesetId).catch(() => null);
  let fetchedFromApi = false;

  if (scheduleData && scheduleData.bindings.length === 0) {
    scheduleData = null;
  }

  if (!scheduleData) {
    const apiClient = new ScheduleApiClient({ getAccessToken });
    scheduleData = await apiClient.fetchScheduleData(iModelId, iTwinId);
    if (!scheduleData) return null;
    fetchedFromApi = true;
  }

  // 1b. Conditionally fetch transforms/paths if any bindings reference them
  const hasTransforms = scheduleData.bindings.some((b) => b.transformId !== null);
  const hasPaths = scheduleData.bindings.some((b) => b.pathAssignmentId !== null);

  const needsTransformFetch =
    (hasTransforms && scheduleData.transforms.size === 0) ||
    (hasPaths && scheduleData.paths.size === 0);

  if (needsTransformFetch) {
    const extraClient = new ScheduleApiClient({ getAccessToken });
    const scheduleId = scheduleData.schedule.id;
    try {
      const [transforms, pathAssignments, paths] = await Promise.all([
        hasTransforms
          ? extraClient.fetchStaticTransforms(scheduleId)
          : Promise.resolve(new Map()),
        hasPaths
          ? extraClient.fetchPathAssignments(scheduleId)
          : Promise.resolve(new Map()),
        hasPaths
          ? extraClient.fetchPaths3d(scheduleId)
          : Promise.resolve(new Map()),
      ]);

      scheduleData = { ...scheduleData, transforms, pathAssignments, paths };
      fetchedFromApi = true; // cache needs update with transforms
    } catch (err) {
      console.warn("[Synchro4D] Transform/path fetch failed:", err);
    }
  }

  // Store complete data in cache (after transforms/paths are included)
  if (fetchedFromApi) {
    await cache.putCache(iModelId, changesetId, scheduleData).catch(() => {
      // Cache write failure is non-fatal
    });
  }

  // 2. Fetch element hierarchy for walk-UP resolution and parent→child propagation
  const hierarchy = new ElementHierarchy();
  try {
    await hierarchy.fetch({
      getAccessToken,
      iTwinId,
      iModelId,
      changesetId: resolvedChangesetId,
    });
  } catch (err) {
    console.warn("[Synchro4D] Hierarchy fetch failed, only direct bindings will work:", err);
  }

  // 3. Build per-element timelines (with hierarchy for parent→child propagation)
  // When a binding targets a parent element, propagateToDescendants gives all
  // its children the same Install/Remove/etc. timeline — matching Unity/Unreal.
  const timelines = buildTimelines(
    scheduleData,
    undefined,
    hierarchy.parentToChildren.size > 0 ? hierarchy.parentToChildren : undefined,
    options.transformVector,
  );

  // 3b. Sibling install propagation: when bindings target individual siblings
  // (not the parent), unbound children in all-Install groups start hidden.
  // The allStartHidden guard ensures mixed groups (some visible) are skipped.
  if (hierarchy.parentToChildren.size > 0) {
    propagateSiblingInstallState(
      timelines,
      hierarchy.parentToChildren,
    );
  }

  // Collect animated element IDs (all elements that have timelines)
  const animatedElementIds = new Set(timelines.keys());

  // SPIKE: Identify elements with transform keyframes (would need extraction)
  const extractableIds = new Set<string>();
  for (const [elementId, timeline] of timelines) {
    if (timeline.transformTrack.length > 0) {
      extractableIds.add(elementId);
    }
  }
  // 4. Hook tile lifecycle with hierarchy
  const sceneMapping = new SceneMapping();
  const tileManager = new TileLifecycleManager(sceneMapping);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tileManager.setCesium(Cesium as any);
  tileManager.setHierarchy(hierarchy, animatedElementIds);
  tileManager.setExtractableElementIds(extractableIds);
  // Force higher-detail tiles at greater distances so per-feature element
  // properties are available (leaf tiles have individual element IDs;
  // parent tiles at low LOD often merge geometry or lack element properties).
  (tileset as CesiumTileset).maximumScreenSpaceError = 4;
  // Use REPLACE blend mode — the shader patches (isNotWhite sentinel) make
  // white == keep original material, non-white == full color replacement.
  // This achieves exact visual parity with Unity/Unreal schedule rendering.
  (tileset as CesiumTileset).colorBlendMode =
    (Cesium as CesiumNamespace).Cesium3DTileColorBlendMode.REPLACE;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tileManager.attach(tileset as any);

  // 5. Create PlaybackController
  // Compute effective range from actual keyframe bounds so that seek(0)
  // lands before the earliest keyframe and seek(1) lands after the latest.
  // This replaces the old hardcoded 1-day padding: iModels where tasks
  // start at the schedule start get a tiny pad; iModels with headroom don't.
  const scheduleStartMs = scheduleData.schedule.startDate.getTime();
  const scheduleEndMs = scheduleData.schedule.endDate.getTime();
  const keyframeBounds = computeTimelineBounds(timelines);
  const effectiveStartMs = keyframeBounds
    ? Math.min(scheduleStartMs, keyframeBounds.minTime - 1)
    : scheduleStartMs;
  const effectiveEndMs = keyframeBounds
    ? Math.max(scheduleEndMs, keyframeBounds.maxTime + 1)
    : scheduleEndMs;
  const playbackController = new PlaybackController({
    startDate: new Date(effectiveStartMs),
    endDate: new Date(effectiveEndMs),
    speed: options.speed,
  });

  // 6. Create animator
  const animator = new Synchro4DAnimator({
    timelines,
    tileManager,
    playbackController,
  });

  // Initial evaluation before all keyframes ("before all tasks" state)
  animator.evaluateAt(effectiveStartMs);
  animator.start();

  // 7. Return public API
  return {
    get scheduleData() { return scheduleData; },
    play() {
      playbackController.play();
    },
    pause() {
      playbackController.pause();
    },
    togglePlayPause() {
      playbackController.togglePlayPause();
    },
    seek(normalizedPosition: number) {
      playbackController.seek(normalizedPosition);
      animator.evaluateAt(playbackController.currentDate.getTime());
    },
    setSpeed(multiplier: number) {
      playbackController.setSpeed(multiplier);
    },
    get speed() {
      return playbackController.speed;
    },
    setDate(date: Date) {
      playbackController.setDate(date);
      animator.evaluateAt(playbackController.currentDate.getTime());
    },
    setActiveRange(start: Date, end: Date) {
      playbackController.setActiveRange(start, end);
      animator.evaluateAt(playbackController.currentDate.getTime());
    },
    resetActiveRange() {
      playbackController.resetActiveRange();
      animator.evaluateAt(playbackController.currentDate.getTime());
    },
    stop() {
      playbackController.stop();
      animator.evaluateAt(playbackController.currentDate.getTime());
    },
    goToStart() {
      playbackController.goToStart();
      animator.evaluateAt(playbackController.currentDate.getTime());
    },
    goToEnd() {
      playbackController.goToEnd();
      animator.evaluateAt(playbackController.currentDate.getTime());
    },
    get activeStartDate() {
      return playbackController.activeStartDate;
    },
    get activeEndDate() {
      return playbackController.activeEndDate;
    },
    get loop() {
      return playbackController.loop;
    },
    set loop(value: boolean) {
      playbackController.loop = value;
    },
    setNonAnimatedMode(mode: NonAnimatedMode) {
      tileManager.setNonAnimatedMode(mode);
    },
    get currentDate() {
      return playbackController.currentDate;
    },
    get isPlaying() {
      return playbackController.isPlaying;
    },
    get progress() {
      return playbackController.progress;
    },
    set onDateChanged(callback: DateChangedCallback | null) {
      playbackController.onDateChanged = callback;
    },
    /** SPIKE: Toggle magenta highlight for elements that need extraction. */
    setSpikeHighlightExtracts(enabled: boolean) {
      tileManager.setSpikeHighlightExtracts(enabled);
    },
    /** SPIKE: Get extractable element count. */
    get extractableElementCount() {
      return tileManager.extractableElementCount;
    },
    /** SPIKE: Get the set of extractable element IDs. */
    get extractableElementIds() {
      return extractableIds as ReadonlySet<string>;
    },
    /** SPIKE: Check if a leaf element (or ancestor) is extractable. */
    isElementExtractable(leafElementId: string): boolean {
      if (extractableIds.has(leafElementId)) return true;
      // Walk up hierarchy to check ancestors
      const ancestors = hierarchy.findAllAnimatedAncestors(leafElementId, extractableIds);
      return ancestors.length > 0;
    },
    /** SPIKE: Resolve leaf → specific extractable ancestor (or self). */
    getExtractableAncestorId(leafElementId: string): string | null {
      if (extractableIds.has(leafElementId)) return leafElementId;
      const ancestors = hierarchy.findAllAnimatedAncestors(leafElementId, extractableIds);
      return ancestors.length > 0 ? ancestors[0] : null;
    },
    getElementTileCenterEcef(elementId: string) {
      return tileManager.getElementTileCenterEcef(elementId);
    },
    getElementTileRadius(elementId: string) {
      return tileManager.getElementTileRadius(elementId);
    },
    getElementTransform(elementId: string) {
      return animator.getElementTransform(elementId);
    },
    applyElementState(elementId: string, state: ElementVisualState) {
      tileManager.applyElementState(elementId, state);
    },
    getLoadedElementIds() {
      return tileManager.getLoadedElementIds();
    },
    registerExtractedElements(ids: ReadonlySet<string>) {
      tileManager.setExtractedElementIds(ids);
      animator.setExtractedElementIds(ids);
    },
    set onExtractedElementState(cb: ExtractedElementStateCallback | null) {
      animator.onExtractedElementState = cb;
    },
    destroy() {
      animator.stop();
      tileManager.detach();
    },
    get changesetId() {
      return resolvedChangesetId;
    },
    /** Get all descendant element IDs for a given element (including itself). */
    getDescendantIds(elementId: string): ReadonlySet<string> {
      return hierarchy.getDescendants(elementId);
    },
  };
}

/**
 * Resolve the latest changeset ID for an iModel.
 * Unity counterpart: BentleyAPIClient.cs ResolveLatestChangeset()
 * Returns empty string if resolution fails (hierarchy fetch will be skipped).
 */
async function resolveLatestChangesetId(
  iModelId: string,
  getAccessToken: () => Promise<string>,
): Promise<string> {
  try {
    const token = await getAccessToken();
    const url =
      `https://api.bentley.com/imodels/${encodeURIComponent(iModelId)}` +
      `/changesets?$top=1&$orderBy=index+desc`;
    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.bentley.itwin-platform.v2+json",
        Prefer: "return=representation",
      },
    });
    if (!response.ok) return "";
    const json = (await response.json()) as {
      changesets?: Array<{ id: string }>;
    };
    return json.changesets?.[0]?.id ?? "";
  } catch {
    return "";
  }
}
