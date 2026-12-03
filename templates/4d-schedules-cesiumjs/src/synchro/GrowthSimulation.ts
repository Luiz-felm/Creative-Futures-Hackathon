/**
 * Computes cutting plane equations for growth simulation.
 *
 * Layer 2 — Growth Simulation.
 * Reference: data-model.md § GrowthSimulationMode, research.md R6 (AABB resolution)
 * Unity counterpart: Synchro4DAnimator.cs growth plane computation
 *
 * Given an element's AABB and a GrowthSimulationMode, computes the cutting plane
 * normal and the `d` sweep range for the task duration. The plane equation
 * dot(normal, position) + d = 0 reveals geometry progressively.
 *
 * ECEF note: `d` must account for the Earth-center offset (~6.37M meters).
 * The spike validated that bounding-sphere-only `d` produces no visible effect.
 */
import type { AABB, PlaneEquation } from "./types.js";
import type { GrowthSimulationMode, GrowthSimulationSettings } from "./types.js";
import { GrowthSimulationMode as GSM } from "./types.js";

/** Normal vectors for each cardinal direction. */
const DIRECTION_NORMALS: Record<string, { x: number; y: number; z: number }> = {
  [GSM.Bottom2Top]: { x: 0, y: 0, z: 1 },
  [GSM.Top2Bottom]: { x: 0, y: 0, z: -1 },
  [GSM.Left2Right]: { x: 1, y: 0, z: 0 },
  [GSM.Right2Left]: { x: -1, y: 0, z: 0 },
  [GSM.Front2Back]: { x: 0, y: 1, z: 0 },
  [GSM.Back2Front]: { x: 0, y: -1, z: 0 },
};

/**
 * Compute start and end cutting plane equations for a growth simulation.
 *
 * Returns [startPlane, endPlane] where the plane sweeps from fully-clipped
 * to fully-revealed over the task duration. Linear interpolation of `d`
 * between these two planes produces the animation.
 *
 * @param bounds Element's axis-aligned bounding box (ECEF coordinates).
 * @param settings Growth simulation settings (mode, direction, simulateAsRemove).
 * @returns Tuple of [startPlane, endPlane], or null if mode is None.
 */
export function computeGrowthPlanes(
  bounds: AABB,
  settings: GrowthSimulationSettings,
): [PlaneEquation, PlaneEquation] | null {
  if (settings.mode === GSM.None) return null;

  const normal = getDirectionNormal(settings.mode, settings.customDirection);
  if (!normal) return null;

  // Project AABB onto the normal direction to get the d-sweep range
  // d = -dot(normal, point) for the plane equation dot(normal, P) + d = 0
  const corners = getAABBCorners(bounds);
  let dMin = Infinity;
  let dMax = -Infinity;

  for (const corner of corners) {
    const d = -(normal.x * corner.x + normal.y * corner.y + normal.z * corner.z);
    if (d < dMin) dMin = d;
    if (d > dMax) dMax = d;
  }

  // Start: plane clips everything (d at the "behind" end)
  // End: plane reveals everything (d past the "front" end)
  let startPlane: PlaneEquation = { nx: normal.x, ny: normal.y, nz: normal.z, d: dMax };
  let endPlane: PlaneEquation = { nx: normal.x, ny: normal.y, nz: normal.z, d: dMin };

  // For "simulate as remove", reverse the sweep direction
  if (settings.simulateAsRemove) {
    [startPlane, endPlane] = [endPlane, startPlane];
  }

  return [startPlane, endPlane];
}

/** Get the direction normal for a growth simulation mode. */
function getDirectionNormal(
  mode: GrowthSimulationMode,
  customDirection: { readonly x: number; readonly y: number; readonly z: number },
): { x: number; y: number; z: number } | null {
  if (mode === GSM.Custom) {
    const len = Math.sqrt(
      customDirection.x ** 2 + customDirection.y ** 2 + customDirection.z ** 2,
    );
    if (len < 0.001) return null;
    return {
      x: customDirection.x / len,
      y: customDirection.y / len,
      z: customDirection.z / len,
    };
  }
  return DIRECTION_NORMALS[mode] ?? null;
}

/** Get all 8 corners of an AABB. */
function getAABBCorners(bounds: AABB): Array<{ x: number; y: number; z: number }> {
  const { min, max } = bounds;
  return [
    { x: min.x, y: min.y, z: min.z },
    { x: max.x, y: min.y, z: min.z },
    { x: min.x, y: max.y, z: min.z },
    { x: max.x, y: max.y, z: min.z },
    { x: min.x, y: min.y, z: max.z },
    { x: max.x, y: min.y, z: max.z },
    { x: min.x, y: max.y, z: max.z },
    { x: max.x, y: max.y, z: max.z },
  ];
}
