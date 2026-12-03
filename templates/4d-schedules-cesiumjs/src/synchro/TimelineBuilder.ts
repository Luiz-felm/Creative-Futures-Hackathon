/**
 * Builds per-element timelines from schedule data using the 5-action state machine.
 *
 * Layer 2 — Timeline Construction.
 * Reference: specs/001-synchro-4d-schedules/data-model.md § ProfileAction
 * Unity counterpart: Synchro4DSchedules.cs / BuildTimelines
 */
import type {
  ScheduleData,
  Task,
  AppearanceProfile,
  AppearanceSettings,
  AABB,
  RGBA,
  StaticTransform,
  TransformState,
  TransformVectorFn,
  PathAssignment,
  Path3D,
} from "./types.js";
import { ProfileAction, GrowthSimulationMode } from "./types.js";
import { getTaskStartDate, getTaskEndDate } from "./types.js";
import { ElementTimeline } from "./ElementTimeline.js";
import { NO_CLIPPING_PLANE } from "./SchedulesConstants.js";
import { computeGrowthPlanes } from "./GrowthSimulation.js";
import { normalizeId } from "./ElementHierarchy.js";
import type { HierarchyMap } from "./ElementHierarchy.js";

/** Map of element IDs to their constructed timelines. */
export type TimelineMap = Map<string, ElementTimeline>;

/** White color sentinel — tells the shader "use original material." */
const WHITE_SENTINEL: RGBA = { r: 255, g: 255, b: 255, a: 255 };

/**
 * Build per-element timelines from fetched schedule data.
 *
 * For each animation binding:
 * 1. Resolve the task dates (actual overrides planned).
 * 2. Look up the appearance profile.
 * 3. Map the 5-action state machine (Install/Remove/Temporary/Maintenance/Neutral)
 *    to before/during/after keyframes on the element's tracks.
 *
 * Overlapping tasks: the binding with the later task start takes precedence
 * (last-write-wins; bindings are processed in original API order).
 */
export function buildTimelines(
  data: ScheduleData,
  elementBounds?: ReadonlyMap<string, AABB>,
  hierarchy?: HierarchyMap,
  transformVector?: TransformVectorFn,
): TimelineMap {
  const timelines = new Map<string, ElementTimeline>();
  const taskMap = new Map<string, Task>();
  for (const task of data.tasks) {
    taskMap.set(task.id, task);
  }

  // Collect which elements already have direct bindings (for precedence)
  const directlyBound = new Set<string>();

  for (const binding of data.bindings) {
    const task = taskMap.get(binding.taskId);
    if (!task) continue;

    const profile = data.profiles.get(binding.appearanceProfileId);
    if (!profile) continue;

    const start = getTaskStartDate(task);
    const end = getTaskEndDate(task);
    if (!start || !end) continue;

    const startTime = start.getTime();
    const endTime = end.getTime();
    if (endTime <= startTime) continue;

    const elementId = normalizeId(binding.animatedEntityId);
    directlyBound.add(elementId);

    // Apply to the direct target element
    applyToElement(timelines, elementId, profile, startTime, endTime, elementBounds);

    // Apply transform keyframes if binding has a transformId
    if (binding.transformId) {
      const transform = data.transforms.get(binding.transformId);
      if (transform) {
        const tl = timelines.get(elementId)!;
        applyTransformKeyframes(tl, transform, startTime, endTime);
      }
    }

    // Apply path keyframes if binding has a pathAssignmentId
    if (binding.pathAssignmentId) {
      const assignment = data.pathAssignments.get(binding.pathAssignmentId);
      if (assignment) {
        const path = data.paths.get(assignment.pathId);
        if (path && path.keyframes.length > 0) {
          const tl = timelines.get(elementId)!;
          applyPathKeyframes(tl, path, assignment, startTime, endTime, transformVector);
        }
      }
    }

    // Propagate to descendants if hierarchy is available
    if (hierarchy) {
      const children = hierarchy.get(elementId);
      if (children) {
        propagateToDescendants(
          timelines,
          children,
          hierarchy,
          directlyBound,
          profile,
          startTime,
          endTime,
          elementBounds,
          0,
        );
      }
    }
  }

  return timelines;
}

/**
 * Sibling install propagation: elements without timelines that share a parent
 * with Install-pattern siblings (hidden before their first task) should also
 * start hidden. This matches the original Synchro 4D behavior.
 *
 * Strict rule: propagate ONLY when ALL timeline-bearing children in a parent
 * group start hidden (Install/Temporary pattern). If ANY sibling has a
 * timeline that starts visible (Maintain/Remove/Neutral), the group is mixed
 * and unbound children stay visible — they're part of existing structure.
 */
export function propagateSiblingInstallState(
  timelines: TimelineMap,
  parentToChildren: ReadonlyMap<string, ReadonlySet<string>>,
): number {
  let propagated = 0;

  for (const [, children] of parentToChildren) {
    let latestInstallStart = -Infinity;
    let hasTimelineSibling = false;
    let allStartHidden = true;

    for (const childId of children) {
      const tl = timelines.get(childId);
      if (!tl) continue;
      const vis = tl.visibilityTrack;
      if (vis.length === 0) continue;

      hasTimelineSibling = true;

      // Install/Temporary pattern: first visibility keyframe value is 0 (hidden)
      if (vis.values[0] === 0) {
        // The second keyframe is typically the task start (when it becomes visible)
        if (vis.length >= 2) {
          const taskStart = vis.times[1];
          if (taskStart > latestInstallStart) {
            latestInstallStart = taskStart;
          }
        }
      } else {
        // At least one sibling starts visible — mixed group, skip entirely
        allStartHidden = false;
        break;
      }
    }

    if (!hasTimelineSibling || !allStartHidden) continue;

    // All timeline-bearing siblings start hidden → propagate to unbound children
    for (const childId of children) {
      if (timelines.has(childId)) continue; // Already has a timeline — skip

      const tl = new ElementTimeline(childId);
      // Hidden before the latest sibling task start
      tl.visibilityTrack.add(latestInstallStart - 1, 0.0);
      // Visible once the last sibling's task begins
      tl.visibilityTrack.add(latestInstallStart, 1.0);
      timelines.set(childId, tl);
      propagated++;
    }
  }

  return propagated;
}

/**
 * Compute the minimum and maximum keyframe times across all timelines.
 * Used by the orchestrator to set the PlaybackController range so that
 * seek(0) / seek(1) always land outside all keyframe boundaries.
 */
export function computeTimelineBounds(
  timelines: TimelineMap,
): { minTime: number; maxTime: number } | null {
  let minTime = Infinity;
  let maxTime = -Infinity;

  for (const [, tl] of timelines) {
    for (const track of [tl.visibilityTrack, tl.colorTrack, tl.cuttingPlaneTrack, tl.transformTrack]) {
      if (track.length > 0) {
        if (track.times[0] < minTime) minTime = track.times[0];
        if (track.times[track.length - 1] > maxTime) maxTime = track.times[track.length - 1];
      }
    }
  }

  return minTime <= maxTime ? { minTime, maxTime } : null;
}

/** Apply profile keyframes to a single element, creating timeline if needed. */
function applyToElement(
  timelines: TimelineMap,
  elementId: string,
  profile: AppearanceProfile,
  startTime: number,
  endTime: number,
  elementBounds?: ReadonlyMap<string, AABB>,
): void {
  let timeline = timelines.get(elementId);
  if (!timeline) {
    timeline = new ElementTimeline(elementId);
    timelines.set(elementId, timeline);
  }

  applyProfileKeyframes(timeline, profile, startTime, endTime);

  if (
    profile.growthSimulation &&
    profile.growthSimulation.mode !== GrowthSimulationMode.None &&
    elementBounds
  ) {
    const bounds = elementBounds.get(elementId);
    if (bounds) {
      applyGrowthKeyframes(timeline, profile, startTime, endTime, bounds);
    }
  }
}

/** Recursively propagate timeline to descendant elements. */
function propagateToDescendants(
  timelines: TimelineMap,
  children: ReadonlySet<string>,
  hierarchy: HierarchyMap,
  directlyBound: ReadonlySet<string>,
  profile: AppearanceProfile,
  startTime: number,
  endTime: number,
  elementBounds: ReadonlyMap<string, AABB> | undefined,
  depth: number,
): void {
  if (depth >= 50) return; // MAX_HIERARCHY_DEPTH safety

  for (const childId of children) {
    // Child's own direct binding takes precedence — skip if directly bound
    if (directlyBound.has(childId)) continue;

    applyToElement(timelines, childId, profile, startTime, endTime, elementBounds);

    // Recurse to grandchildren
    const grandchildren = hierarchy.get(childId);
    if (grandchildren) {
      propagateToDescendants(
        timelines,
        grandchildren,
        hierarchy,
        directlyBound,
        profile,
        startTime,
        endTime,
        elementBounds,
        depth + 1,
      );
    }
  }
}

// ── Profile-to-keyframe mapping ────────────────────────────────

/**
 * Get opacity alpha from an appearance's transparency settings.
 * Unity counterpart: AppearanceSettings.GetAlpha() + useOriginalTransparency check
 *
 * @returns alpha in [0, 1] range
 */
function getAppearanceAlpha(appearance: AppearanceSettings): number {
  if (appearance.useOriginalTransparency) return 1.0;
  const t = appearance.transparency ?? 0;
  return 1.0 - Math.min(1, Math.max(0, t / 100));
}

/**
 * Apply the 5-action state machine to an element's tracks.
 * Unity counterpart: TimelineBuilder.cs ApplyAppearanceKeyframes()
 *
 * Timing pattern (matches Unity's epsilon boundaries):
 *   taskStart - 1ms: boundary "before" state
 *   taskStart:       active phase begins
 *   taskEnd:         active phase ends
 *   taskEnd + 1ms:   boundary "after" state
 *
 * | Action      | Before Task        | During Task        | After Task         |
 * |-------------|--------------------|--------------------|---------------------|
 * | Install     | Hidden (α=0)       | activeAppearance α | endAppearance α     |
 * | Remove      | startAppearance α  | activeAppearance α | Hidden (α=0)        |
 * | Temporary   | Hidden (α=0)       | activeAppearance α | Hidden (α=0)        |
 * | Maintain    | Visible (α=1)      | activeAppearance α | Visible (α=1)       |
 * | Neutral     | Visible (α=1)      | Hidden (α=0)       | Visible (α=1)       |
 */
function applyProfileKeyframes(
  timeline: ElementTimeline,
  profile: AppearanceProfile,
  startTime: number,
  endTime: number,
): void {
  const { action, startAppearance, activeAppearance, endAppearance } = profile;
  const activeAlpha = activeAppearance
    ? getAppearanceAlpha(activeAppearance)
    : 1.0;

  switch (action) {
    case ProfileAction.Install:
      // Before: hidden
      addVisibilityIfNotSet(timeline, startTime - 1, 0.0);
      // During: activeAppearance
      if (activeAppearance) {
        setActiveAppearance(timeline, activeAppearance, activeAlpha, startTime, endTime);
      }
      // After: endAppearance or default visible
      if (endAppearance) {
        setAppearance(timeline, endAppearance, endTime + 1);
      } else {
        addVisibilityIfNotSet(timeline, endTime + 1, 1.0);
      }
      break;

    case ProfileAction.Remove:
      // Before: startAppearance or default visible
      if (startAppearance) {
        setAppearance(timeline, startAppearance, startTime - 1);
      } else {
        addVisibilityIfNotSet(timeline, startTime - 1, 1.0);
      }
      // During: activeAppearance
      if (activeAppearance) {
        setActiveAppearance(timeline, activeAppearance, activeAlpha, startTime, endTime);
      }
      // After: hidden
      addVisibilityIfNotSet(timeline, endTime + 1, 0.0);
      break;

    case ProfileAction.Temporary:
      // Before: hidden
      addVisibilityIfNotSet(timeline, startTime - 1, 0.0);
      // During: activeAppearance
      if (activeAppearance) {
        setActiveAppearance(timeline, activeAppearance, activeAlpha, startTime, endTime);
      }
      // After: hidden
      addVisibilityIfNotSet(timeline, endTime + 1, 0.0);
      break;

    case ProfileAction.Maintain:
      // Before: visible (original)
      addVisibilityIfNotSet(timeline, startTime - 1, 1.0);
      // During: activeAppearance
      if (activeAppearance) {
        setActiveAppearance(timeline, activeAppearance, activeAlpha, startTime, endTime);
      }
      // After: visible (original)
      addVisibilityIfNotSet(timeline, endTime + 1, 1.0);
      break;

    case ProfileAction.Neutral:
      // Before: visible (original)
      addVisibilityIfNotSet(timeline, startTime - 1, 1.0);
      // During: hidden
      addVisibilityIfNotSet(timeline, startTime, 0.0);
      addVisibilityIfNotSet(timeline, endTime, 0.0);
      // After: visible (original)
      addVisibilityIfNotSet(timeline, endTime + 1, 1.0);
      break;
  }
}

/**
 * Set visibility only if not already set at that time.
 * Unity counterpart: SetVisibilityIfNotSet()
 * Prevents later bindings from overwriting earlier boundary states.
 */
function addVisibilityIfNotSet(
  timeline: ElementTimeline,
  time: number,
  opacity: number,
): void {
  // Check if a keyframe already exists at this exact time
  const track = timeline.visibilityTrack;
  const idx = track.times.indexOf(time);
  if (idx !== -1) return; // Already set — preserve the earlier value
  track.add(time, opacity);
}

/**
 * Set both color and visibility from an appearance at a single time point.
 * Unity counterpart: SetStartAppearance() / SetFinishAppearance()
 */
function setAppearance(
  timeline: ElementTimeline,
  appearance: AppearanceSettings,
  time: number,
): void {
  const alpha = getAppearanceAlpha(appearance);
  timeline.visibilityTrack.add(time, alpha);
  addColorKeyframe(timeline, time, appearance);
}

/**
 * Set the active phase appearance (color + visibility) at both start and end of the phase.
 * Unity counterpart: SetActiveAppearance()
 */
function setActiveAppearance(
  timeline: ElementTimeline,
  appearance: AppearanceSettings,
  alpha: number,
  startTime: number,
  endTime: number,
): void {
  timeline.visibilityTrack.add(startTime, alpha);
  timeline.visibilityTrack.add(endTime, alpha);
  addColorKeyframe(timeline, startTime, appearance);
  addColorKeyframe(timeline, endTime, appearance);

  // When the active phase overrides color, add white sentinels at boundaries
  // so that adjacent phases (or gaps between tasks) correctly revert to
  // original material.  Uses if-not-set to avoid overwriting a neighbor's
  // active color at the same boundary timestamp.
  if (!appearance.useOriginalColor) {
    addColorSentinel(timeline, startTime - 1);
    addColorSentinel(timeline, endTime + 1);
  }
}

/**
 * Add a color keyframe.  When useOriginalColor is true, emits a white
 * sentinel instead of skipping — this ensures the color track has an explicit
 * "use original material" marker that the stepped evaluator can return.
 */
function addColorKeyframe(
  timeline: ElementTimeline,
  time: number,
  appearance: AppearanceSettings,
): void {
  if (appearance.useOriginalColor) {
    timeline.colorTrack.add(time, WHITE_SENTINEL);
  } else {
    timeline.colorTrack.add(time, appearance.color);
  }
}

/**
 * Add a white color sentinel ONLY if no keyframe exists at that time.
 * Prevents overwriting a neighbor phase's active color at a shared boundary.
 */
function addColorSentinel(
  timeline: ElementTimeline,
  time: number,
): void {
  const times = timeline.colorTrack.times;
  if (times.indexOf(time) !== -1) return;
  timeline.colorTrack.add(time, WHITE_SENTINEL);
}

/** Apply growth simulation cutting plane keyframes to an element timeline. */
function applyGrowthKeyframes(
  timeline: ElementTimeline,
  profile: AppearanceProfile,
  startTime: number,
  endTime: number,
  bounds: AABB,
): void {
  const planes = computeGrowthPlanes(bounds, profile.growthSimulation!);
  if (!planes) return;

  const [startPlane, endPlane] = planes;

  // Before task: no clipping plane
  timeline.cuttingPlaneTrack.add(startTime - 1, NO_CLIPPING_PLANE);
  // At task start: begin with start plane
  timeline.cuttingPlaneTrack.add(startTime, startPlane);
  // At task end: end plane (linearly interpolated d between start and end)
  timeline.cuttingPlaneTrack.add(endTime, endPlane);
  // After task: no clipping plane
  timeline.cuttingPlaneTrack.add(endTime + 1, NO_CLIPPING_PLANE);
}

/**
 * Apply static transform keyframes to an element's transform track.
 * Active during [startTime, endTime], inactive before/after.
 */
function applyTransformKeyframes(
  timeline: ElementTimeline,
  transform: StaticTransform,
  startTime: number,
  endTime: number,
): void {
  const active: TransformState = {
    translation: transform.translation,
    rotation: transform.rotation,
    isActive: true,
    anchor: "static",
  };
  const inactive: TransformState = {
    translation: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    isActive: false,
    anchor: "static",
  };

  // Before task: no transform
  timeline.transformTrack.add(startTime - 1, inactive);
  // At task start: active transform
  timeline.transformTrack.add(startTime, active);
  // At task end: still active
  timeline.transformTrack.add(endTime, active);
  // After task: inactive
  timeline.transformTrack.add(endTime + 1, inactive);
}

/**
 * Apply 3D path keyframes to an element's transform track.
 * Each waypoint maps to: taskStart + (distanceAlongPath × duration).
 */
function applyPathKeyframes(
  timeline: ElementTimeline,
  path: Path3D,
  assignment: PathAssignment,
  startTime: number,
  endTime: number,
  transformVector?: TransformVectorFn,
): void {
  const duration = endTime - startTime;
  const anchorType = transformVector ? "path" as const : "original" as const;
  const inactive: TransformState = {
    translation: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    isActive: false,
    anchor: anchorType,
  };

  // Before task: no transform
  timeline.transformTrack.add(startTime - 1, inactive);

  // Process keyframes in order (or reversed)
  const keyframes = assignment.reverseDirection
    ? [...path.keyframes].reverse()
    : path.keyframes;

  // Path positions from the API are absolute iModel-space coordinates.
  // Convert to relative offsets from the first keyframe position (the element's
  // start location on the path). This matches Unreal's "Original" anchor behavior
  // where FirstPos is always the min-distanceAlongPath keyframe regardless of
  // reverse direction.
  // Reference: ITwinSynchro4DSchedulesTimelineBuilder.cpp Add3DPathTransformToTimeline()
  const firstPos = path.keyframes.length > 0
    ? path.keyframes[0].position   // Always from sorted (non-reversed) first keyframe
    : { x: 0, y: 0, z: 0 };

  // Normalize distanceAlongPath to [0,1] — the API "time" field should already be [0,1]
  // but distanceAlongPath could be absolute distance; divide by max to be safe.
  // Unreal reads the "time" field directly (RelativeTime); we also accept distanceAlongPath.
  const maxDist = path.keyframes.length > 0
    ? path.keyframes[path.keyframes.length - 1].distanceAlongPath
    : 1;
  const distScale = maxDist > 0 ? maxDist : 1;

  for (let i = 0; i < keyframes.length; i++) {
    const kf = keyframes[i];
    // For reversed paths, map index proportionally (Unreal: 1 - RelativeTime)
    const progress = assignment.reverseDirection
      ? i / Math.max(keyframes.length - 1, 1)
      : kf.distanceAlongPath / distScale;
    const time = startTime + progress * duration;

    // Relative translation in iModel space
    let translation = {
      x: kf.position.x - firstPos.x,
      y: kf.position.y - firstPos.y,
      z: kf.position.z - firstPos.z,
    };
    let rotation = kf.rotation;

    if (transformVector) {
      // Convert to world/ECEF space at build time, matching Unreal's approach:
      //   RotAxis = CoordConv.IModelToUnreal.TransformVector(RotAxis);
      //   Position = CoordConv.IModelToUnreal.TransformVector(offset);
      // Ref: ITwinSynchro4DSchedulesTimelineBuilder.cpp Add3DPathTransformToTimeline()

      // Convert translation offset
      translation = transformVector(translation);

      // Convert rotation: decompose quat → axis+angle, transform axis, reconstruct quat
      const { x: qx, y: qy, z: qz, w: qw } = rotation;
      // angle = 2 * acos(w), but use atan2 for numerical stability
      const sinHalf = Math.sqrt(qx * qx + qy * qy + qz * qz);
      if (sinHalf > 1e-10) {
        const angle = 2 * Math.atan2(sinHalf, qw);
        // Extract normalized axis in iModel space
        const axisIModel = { x: qx / sinHalf, y: qy / sinHalf, z: qz / sinHalf };
        // Transform axis to world space
        const axisWorld = transformVector(axisIModel);
        // Normalize (transformVector may include scale)
        const aLen = Math.sqrt(axisWorld.x * axisWorld.x + axisWorld.y * axisWorld.y + axisWorld.z * axisWorld.z) || 1;
        // Reconstruct quaternion from world-space axis + original angle
        const halfAngle = angle / 2;
        const s = Math.sin(halfAngle) / aLen;
        rotation = {
          x: axisWorld.x * s,
          y: axisWorld.y * s,
          z: axisWorld.z * s,
          w: Math.cos(halfAngle),
        };
      }
      // else: near-identity rotation, keep as-is
    }

    const state: TransformState = {
      translation,
      rotation,
      isActive: true,
      anchor: anchorType,
    };
    timeline.transformTrack.add(time, state);
  }

  // After task: inactive
  timeline.transformTrack.add(endTime + 1, inactive);
}
