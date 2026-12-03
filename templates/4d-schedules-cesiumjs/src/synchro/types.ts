/**
 * 4D Synchro Schedules — Shared Type Definitions
 *
 * All types derived from the data model in specs/001-synchro-4d-schedules/data-model.md.
 * Maps 1:1 to Bentley Schedules REST API response schemas and the Unity
 * SynchroDataModels.cs reference implementation.
 */

// ── Enums (as string literal unions for erasableSyntaxOnly) ──

/** 5-action appearance profile state machine. */
export type ProfileAction = "Install" | "Remove" | "Temporary" | "Maintain" | "Neutral";
export const ProfileAction = {
  Install: "Install",
  Remove: "Remove",
  Temporary: "Temporary",
  Maintain: "Maintain",
  Neutral: "Neutral",
} as const;

/** Growth simulation sweep directions. */
export type GrowthSimulationMode = "None" | "Bottom2Top" | "Top2Bottom" | "Left2Right" | "Right2Left" | "Front2Back" | "Back2Front" | "Custom";
export const GrowthSimulationMode = {
  None: "None",
  Bottom2Top: "Bottom2Top",
  Top2Bottom: "Top2Bottom",
  Left2Right: "Left2Right",
  Right2Left: "Right2Left",
  Front2Back: "Front2Back",
  Back2Front: "Back2Front",
  Custom: "Custom",
} as const;

/** Display mode for elements without schedule bindings. */
export type NonAnimatedMode = "Normal" | "Faded" | "Masked";
export const NonAnimatedMode = {
  Normal: "Normal",
  Faded: "Faded",
  Masked: "Masked",
} as const;

// ── Value types ────────────────────────────────────────────────

/** RGBA color with 0–255 integer components (API format). */
export interface RGBA {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

/** 3D plane equation: dot(normal, position) + d = 0 */
export interface PlaneEquation {
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly d: number;
}

/** Axis-aligned bounding box. */
export interface AABB {
  min: { x: number; y: number; z: number };
  max: { x: number; y: number; z: number };
}

/** 3D vector. */
export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Quaternion rotation (x, y, z, w). */
export interface Quaternion {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

// ── GLB Pipeline Configuration ─────────────────────────────────

/** Tuning knobs for the GLB extraction pipeline (005-glb-pipeline-optimization). */
export interface PipelineConfig {
  readonly extractConcurrency: number;
  readonly materialMapConcurrency: number;
  readonly materialMapChunkSize: number;
  readonly chordTolerance: number;
  readonly maxRetries: number;
  readonly retryBaseDelayMs: number;
}

export const DEFAULT_PIPELINE_CONFIG: PipelineConfig = {
  extractConcurrency: 20,
  materialMapConcurrency: 20,
  materialMapChunkSize: 50,
  chordTolerance: 0.10,
  maxRetries: 3,
  retryBaseDelayMs: 1000,
};

// ── API response types (Layer 1) ───────────────────────────────

/** Static transform offset applied during a task's active phase. */
export interface StaticTransform {
  readonly id: string;
  readonly translation: Vec3;
  readonly rotation: Quaternion;
}

/** A single waypoint along a 3D path. */
export interface PathKeyframe {
  readonly position: Vec3;
  readonly rotation: Quaternion;
  readonly interpolation: "Linear" | "Spline";
  readonly distanceAlongPath: number;
}

/** An ordered set of waypoints defining a movement trajectory. */
export interface Path3D {
  readonly id: string;
  readonly keyframes: readonly PathKeyframe[];
}

/** Links a 3D path to an animation binding. */
export interface PathAssignment {
  readonly id: string;
  readonly pathId: string;
  readonly reverseDirection: boolean;
}

export interface Schedule {
  readonly id: string;
  readonly displayName: string;
  readonly iTwinId: string;
  readonly iModelId: string;
  readonly startDate: Date;
  readonly endDate: Date;
}

export interface Task {
  readonly id: string;
  readonly name: string;
  readonly parentId: string | null;
  readonly plannedStart: Date | null;
  readonly plannedFinish: Date | null;
  readonly actualStart: Date | null;
  readonly actualFinish: Date | null;
}

export interface AnimationBinding {
  readonly taskId: string;
  readonly appearanceProfileId: string;
  readonly animatedEntityId: string;
  readonly transformId: string | null;
  readonly pathAssignmentId: string | null;
}

export interface AppearanceSettings {
  readonly color: RGBA;
  readonly useOriginalColor: boolean;
  readonly transparency: number;
  readonly useOriginalTransparency: boolean;
  /** Active-appearance only: end-of-task transparency (0-100). */
  readonly finishTransparency?: number;
}

export interface GrowthSimulationSettings {
  readonly mode: GrowthSimulationMode;
  readonly simulateAsRemove: boolean;
  readonly pauseAtGrowthPoint: number;
  readonly customDirection: { readonly x: number; readonly y: number; readonly z: number };
}

export interface AppearanceProfile {
  readonly id: string;
  readonly name: string;
  readonly action: ProfileAction;
  readonly startAppearance: AppearanceSettings | null;
  readonly activeAppearance: AppearanceSettings | null;
  readonly endAppearance: AppearanceSettings | null;
  readonly growthSimulation: GrowthSimulationSettings | null;
}

/** Aggregate container for all fetched schedule data. */
export interface ScheduleData {
  readonly schedule: Schedule;
  readonly tasks: readonly Task[];
  readonly bindings: readonly AnimationBinding[];
  readonly profiles: ReadonlyMap<string, AppearanceProfile>;
  readonly transforms: ReadonlyMap<string, StaticTransform>;
  readonly pathAssignments: ReadonlyMap<string, PathAssignment>;
  readonly paths: ReadonlyMap<string, Path3D>;
}

// ── Runtime types (Layers 2–4) ─────────────────────────────────

/**
 * Function that transforms a direction vector from iModel space to world space.
 * Equivalent to Unreal's CoordConv.IModelToUnreal.TransformVector().
 */
export type TransformVectorFn = (v: Vec3) => Vec3;

/** Runtime state for an element's spatial offset at a point in time. */
export interface TransformState {
  readonly translation: Vec3;
  readonly rotation: Quaternion;
  readonly isActive: boolean;
  /**
   * Transform anchor point (determines rotation pivot and coordinate space).
   * - "static": rotate around iModel origin; values in iModel space (static transforms)
   * - "original": rotate around element's own center; values in iModel space (unconverted paths)
   * - "path": rotate around element's own center; values pre-converted to world/ECEF space
   * Reference: ITwinSynchro4DSchedules.cpp ComputeTransformFromFinalizedKeyframe()
   */
  readonly anchor: "static" | "original" | "path";
}

/** Result of evaluating an ElementTimeline at a specific time. */
export interface ElementVisualState {
  readonly opacity: number;
  readonly color: RGBA | null;
  readonly hasColorOverride: boolean;
  readonly cuttingPlane: PlaneEquation | null;
  readonly transform: TransformState | null;
}

/** Interpolation mode for keyframe evaluation. */
export type InterpolationMode = "Stepped" | "Linear";
export const InterpolationMode = {
  Stepped: "Stepped",
  Linear: "Linear",
} as const;

/** Effective task start/end after resolving actual vs planned dates. */
export function getTaskStartDate(task: Task): Date | null {
  return task.actualStart ?? task.plannedStart;
}

export function getTaskEndDate(task: Task): Date | null {
  return task.actualFinish ?? task.plannedFinish;
}
