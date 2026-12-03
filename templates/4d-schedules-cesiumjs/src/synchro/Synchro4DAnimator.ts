/**
 * Per-frame animation engine — evaluates timelines and applies per-feature colors.
 *
 * Layer 6 — Animation.
 * Reference: specs/001-synchro-4d-schedules/spec.md US1 (color playback)
 * Unity counterpart: Synchro4DAnimator.cs
 *
 * Each frame:
 *   1. Get currentTime from PlaybackController.tick()
 *   2. Evaluate all ElementTimelines at currentTime
 *   3. Apply per-feature colors via CesiumJS feature.color/feature.show API
 *
 * Architecture note:
 *   Previous approach used three GPU textures with a CustomShader, but
 *   featureId_0 in CesiumJS is per-tile (resets to 0 for each tile), making
 *   a single global texture unable to correctly map overlapping IDs.
 *   This version uses CesiumJS's built-in per-feature color/show API which
 *   internally uses per-tile batch table textures, handling per-tile scope correctly.
 */
import type { TimelineMap } from "./TimelineBuilder.js";
import type { TileLifecycleManager } from "./TileLifecycleManager.js";
import type { PlaybackController } from "./PlaybackController.js";
import type { ElementVisualState, TransformState } from "./types.js";

/** Callback fired per frame for each extracted element with its current visual state. */
export type ExtractedElementStateCallback = (
  elementId: string,
  state: ElementVisualState,
) => void;

export interface Synchro4DAnimatorOptions {
  timelines: TimelineMap;
  tileManager: TileLifecycleManager;
  playbackController: PlaybackController;
}

export class Synchro4DAnimator {
  readonly #timelines: TimelineMap;
  readonly #tileManager: TileLifecycleManager;
  readonly #playbackController: PlaybackController;
  readonly #elementStates = new Map<string, ElementVisualState>();
  #animationFrameId: number | null = null;
  #lastEvaluatedTime: number | null = null;
  #evalLogCount = 0;
  /** IDs of elements with extracted GLB copies. */
  #extractedElementIds: ReadonlySet<string> | null = null;
  /** Per-frame callback for extracted element states. */
  #onExtractedElementState: ExtractedElementStateCallback | null = null;

  constructor(options: Synchro4DAnimatorOptions) {
    this.#timelines = options.timelines;
    this.#tileManager = options.tileManager;
    this.#playbackController = options.playbackController;

    // Share the element states map with the tile manager so newly loaded tiles
    // can immediately apply current animation state.
    this.#tileManager.setElementStates(this.#elementStates);
  }

  /** Start the animation loop. */
  start(): void {
    if (this.#animationFrameId !== null) return;
    const loop = () => {
      this.#animationFrameId = requestAnimationFrame(loop);
      this.#tick();
    };
    this.#animationFrameId = requestAnimationFrame(loop);
  }

  /** Stop the animation loop. */
  stop(): void {
    if (this.#animationFrameId !== null) {
      cancelAnimationFrame(this.#animationFrameId);
      this.#animationFrameId = null;
    }
  }

  /** Force evaluation at a specific schedule time (for seek). */
  evaluateAt(scheduleTimeMs: number): void {
    this.#evaluateTimelines(scheduleTimeMs);
    this.#applyStates();
    this.#notifyExtractedElements();    
  }

  #tick(): void {
    const nowMs = performance.now();
    const scheduleTimeMs = this.#playbackController.tick(nowMs);

    // Skip if time hasn't changed
    if (scheduleTimeMs === this.#lastEvaluatedTime) return;
    this.#lastEvaluatedTime = scheduleTimeMs;

    this.#evaluateTimelines(scheduleTimeMs);
    this.#applyStates();
    this.#notifyExtractedElements();
  }

  #evaluateTimelines(scheduleTimeMs: number): void {
    let colorOverrides = 0;
    let hidden = 0;
    let noOverride = 0;
    for (const [elementId, timeline] of this.#timelines) {
      const state = timeline.evaluateAt(scheduleTimeMs);
      this.#elementStates.set(elementId, state);
      if (state.opacity <= 0) hidden++;
      else if (state.hasColorOverride && state.color !== null) colorOverrides++;
      else noOverride++;
    }
    if (this.#evalLogCount < 3 || colorOverrides > 0) {             
      this.#evalLogCount++;
    }
  }

  #applyStates(): void {
    this.#tileManager.applyAllStates(this.#elementStates);
  }

  /** Get the current transform state for a specific element. */
  getElementTransform(elementId: string): TransformState | null {
    const state = this.#elementStates.get(elementId);
    return state?.transform ?? null;
  }

  /** Register element IDs that have extracted GLB copies. */
  setExtractedElementIds(ids: ReadonlySet<string>): void {
    this.#extractedElementIds = ids;
  }

  /** Set the per-frame callback for extracted element visual states. */
  set onExtractedElementState(cb: ExtractedElementStateCallback | null) {
    this.#onExtractedElementState = cb;
  }

  /** Notify callback of current state for all extracted elements. */
  #notifyExtractedElements(): void {
    const cb = this.#onExtractedElementState;
    const ids = this.#extractedElementIds;
    if (!cb || !ids || ids.size === 0) return;
    for (const elementId of ids) {
      const state = this.#elementStates.get(elementId);
      if (state) cb(elementId, state);
    }
  }
  
}
