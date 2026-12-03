/**
 * Sentinel values and magic constants for the Synchro 4D schedule shader pipeline.
 *
 * These must match the shader's sentinel detection logic exactly.
 * Data-model reference: specs/001-synchro-4d-schedules/data-model.md § Sentinel Values
 */
import type { RGBA, PlaneEquation } from "./types.js";

/** RGB(0,0,0) signals "preserve original material color" in the color texture. */
export const NO_COLOR_OVERRIDE: RGBA = { r: 0, g: 0, b: 0, a: 255 } as const;

/**
 * Minimum green-channel value (float) used to distinguish real black from the
 * no-override sentinel.  In byte terms this maps to g = 1.
 * Shader test: `if (color.g > BLACK_GUARD_G) { use override color; }`
 */
export const BLACK_GUARD_G = 0.004;

/** Plane (0,0,0,0) means no cutting plane active for this element. */
export const NO_CLIPPING_PLANE: PlaneEquation = { nx: 0, ny: 0, nz: 0, d: 0 } as const;

/** Tolerance when comparing keyframe timestamps (seconds). */
export const KEYFRAME_EPSILON = 0.001;

/** Safety limit for hierarchy traversal depth. */
export const MAX_HIERARCHY_DEPTH = 50;
