/**
 * 4D Synchro Schedules — Public API
 *
 * Barrel export for the synchro module.
 * Layers: 1 (Data Pipeline), 2 (Timeline), 3 (Scene Mapping),
 *         4 (GPU Textures), 5 (Shader), 6 (Animation), 7 (Orchestrator)
 */
export type {
  Schedule,
  Task,
  AnimationBinding,
  AppearanceProfile,
  AppearanceSettings,
  GrowthSimulationSettings,
  ElementVisualState,
  PlaneEquation,
  RGBA,
  ScheduleData,
  StaticTransform,
  TransformState,
  Path3D,
  PathKeyframe,
  PathAssignment,
  Vec3,
  Quaternion,
} from "./types.js";

export { ProfileAction, GrowthSimulationMode, NonAnimatedMode } from "./types.js";

export {
  NO_COLOR_OVERRIDE,
  BLACK_GUARD_G,
  NO_CLIPPING_PLANE,
  KEYFRAME_EPSILON,
  MAX_HIERARCHY_DEPTH,
} from "./SchedulesConstants.js";

// Layer 7 — Orchestrator
export {
  createSynchro4DSchedules,
} from "./Synchro4DSchedules.js";
export type {
  Synchro4DController,
  CreateSynchro4DOptions,
} from "./Synchro4DSchedules.js";
export type { ExtractedElementStateCallback } from "./Synchro4DAnimator.js";

// Layer 6 — Playback
export { PlaybackController } from "./PlaybackController.js";
export type { DateChangedCallback } from "./PlaybackController.js";
export { resolvePickedElementId } from "./ScenePickResolver.js";
export type { ScenePickResolveOptions } from "./ScenePickResolver.js";
export { ElementHighlighter } from "./ElementHighlighter.js";
export type { ElementStateWriter } from "./ElementHighlighter.js";

// Utilities
export { normalizeId } from "./ElementHierarchy.js";
export { GlbCache } from "./GlbCache.js";
