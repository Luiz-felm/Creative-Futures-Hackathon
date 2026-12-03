/**
 * Per-element keyframed timeline tracks with binary-search evaluation.
 *
 * Layer 2 — Timeline Data Structures.
 * Reference: specs/001-synchro-4d-schedules/data-model.md § ElementTimeline, SortedKeyframes
 * Unity counterpart: SynchroDataModels.cs / ElementTimeline
 */
import type { RGBA, ElementVisualState, PlaneEquation, TransformState } from "./types.js";
import { InterpolationMode } from "./types.js";
import { NO_CLIPPING_PLANE } from "./SchedulesConstants.js";

// ── Helpers ────────────────────────────────────────────────────

function isRGBA(v: unknown): v is RGBA {
  return (
    v !== null &&
    typeof v === "object" &&
    "r" in v! &&
    "g" in v! &&
    "b" in v! &&
    "a" in v!
  );
}

function isTransformState(v: unknown): v is TransformState {
  return (
    v !== null &&
    typeof v === "object" &&
    "translation" in v! &&
    "rotation" in v! &&
    "isActive" in v!
  );
}

/** Channel-wise linear interpolation of two RGBA colors (0-255 range). */
export function lerpRGBA(a: RGBA, b: RGBA, t: number): RGBA {
  return {
    r: Math.round(a.r + (b.r - a.r) * t),
    g: Math.round(a.g + (b.g - a.g) * t),
    b: Math.round(a.b + (b.b - a.b) * t),
    a: Math.round(a.a + (b.a - a.a) * t),
  };
}

/** Linear interpolation of TransformState (lerp translation, nlerp rotation). */
function lerpTransformState(a: TransformState, b: TransformState, t: number): TransformState {
  // Only interpolate between two active keyframes
  if (!a.isActive || !b.isActive) return a;

  const translation = {
    x: a.translation.x + (b.translation.x - a.translation.x) * t,
    y: a.translation.y + (b.translation.y - a.translation.y) * t,
    z: a.translation.z + (b.translation.z - a.translation.z) * t,
  };

  // Normalised lerp (nlerp) for quaternion — cheaper than slerp, fine for small steps.
  // Ensure shortest-path by flipping b if dot(a, b) < 0 (quaternion double-cover).
  // Unreal uses FQuat::Slerp which handles this internally.
  const dot = a.rotation.x * b.rotation.x + a.rotation.y * b.rotation.y
            + a.rotation.z * b.rotation.z + a.rotation.w * b.rotation.w;
  const sign = dot < 0 ? -1 : 1;
  let rx = a.rotation.x + (sign * b.rotation.x - a.rotation.x) * t;
  let ry = a.rotation.y + (sign * b.rotation.y - a.rotation.y) * t;
  let rz = a.rotation.z + (sign * b.rotation.z - a.rotation.z) * t;
  let rw = a.rotation.w + (sign * b.rotation.w - a.rotation.w) * t;
  const len = Math.sqrt(rx * rx + ry * ry + rz * rz + rw * rw) || 1;
  rx /= len;
  ry /= len;
  rz /= len;
  rw /= len;

  return {
    translation,
    rotation: { x: rx, y: ry, z: rz, w: rw },
    isActive: true,
    anchor: a.anchor,
  };
}

// ── SortedKeyframes ────────────────────────────────────────────

/**
 * Generic sorted keyframe container with binary-search evaluation.
 * Times are stored in monotonically increasing order.
 */
export class SortedKeyframes<T> {
  readonly times: number[] = [];
  readonly values: T[] = [];

  get length(): number {
    return this.times.length;
  }

  /** Insert a keyframe in sorted order, overwriting if timestamp exists. */
  add(time: number, value: T): void {
    const idx = this.#insertionIndex(time);
    if (idx < this.times.length && this.times[idx] === time) {
      this.values[idx] = value;
    } else {
      this.times.splice(idx, 0, time);
      this.values.splice(idx, 0, value);
    }
  }

  /**
   * Evaluate the track at a given time.
   *
   * - Stepped: returns the value at or before `time`.
   * - Linear: interpolates between bracketing keyframes (only for number values).
   *
   * Returns `undefined` if no keyframes exist.
   */
  evaluateAt(time: number, mode: InterpolationMode): T | undefined {
    const n = this.times.length;
    if (n === 0) return undefined;

    // Before first keyframe
    if (time <= this.times[0]) return this.values[0];

    // After last keyframe
    if (time >= this.times[n - 1]) return this.values[n - 1];

    // Binary search for the bracket [i, i+1] where times[i] <= time < times[i+1]
    const i = this.#bracketIndex(time);

    if (mode === InterpolationMode.Stepped) {
      return this.values[i];
    }

    // Linear interpolation (only works for numeric values)
    const t0 = this.times[i];
    const t1 = this.times[i + 1];
    const fraction = (time - t0) / (t1 - t0);
    const v0 = this.values[i];
    const v1 = this.values[i + 1];

    if (typeof v0 === "number" && typeof v1 === "number") {
      return (v0 + (v1 - v0) * fraction) as T;
    }

    if (isRGBA(v0) && isRGBA(v1)) {
      return lerpRGBA(v0, v1, fraction) as T;
    }

    if (isTransformState(v0) && isTransformState(v1)) {
      return lerpTransformState(v0, v1, fraction) as T;
    }

    // For other non-numeric types, fall back to stepped
    return v0;
  }

  /** Binary search: find the largest index where times[index] <= time. */
  #bracketIndex(time: number): number {
    let lo = 0;
    let hi = this.times.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >>> 1;
      if (this.times[mid] <= time) {
        lo = mid;
      } else {
        hi = mid - 1;
      }
    }
    return lo;
  }

  /** Find the insertion index to maintain sorted order. */
  #insertionIndex(time: number): number {
    let lo = 0;
    let hi = this.times.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.times[mid] < time) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    return lo;
  }
}

// ── ElementTimeline ────────────────────────────────────────────

/**
 * Per-element runtime timeline holding three independent animation tracks.
 *
 * - visibilityTrack: opacity keyframes (0.0 or 1.0, stepped)
 * - colorTrack: RGBA color override keyframes (stepped)
 * - cuttingPlaneTrack: PlaneEquation keyframes (linear interpolation on d)
 */
export class ElementTimeline {
  readonly elementId: string;
  readonly visibilityTrack = new SortedKeyframes<number>();
  readonly colorTrack = new SortedKeyframes<RGBA>();
  readonly cuttingPlaneTrack = new SortedKeyframes<PlaneEquation>();
  readonly transformTrack = new SortedKeyframes<TransformState>();

  constructor(elementId: string) {
    this.elementId = elementId;
  }

  /** Evaluate all tracks at a given time, returning the composite visual state. */
  evaluateAt(time: number): ElementVisualState {
    const opacity =
      this.visibilityTrack.evaluateAt(time, InterpolationMode.Linear) ?? 1.0;

    const color =
      this.colorTrack.evaluateAt(time, InterpolationMode.Stepped) ?? null;

    // Unity: hasColorOverride = colorKeyframes.Count > 0 && IsWithinRange(time)
    // Only override color when the time is within the range of color keyframes.
    const hasColorOverride =
      this.colorTrack.length > 0 && this.#isWithinColorRange(time);

    const plane = this.#evaluateCuttingPlane(time);

    // Transform: linear interpolation between active keyframes,
    // stepped at inactive sentinel boundaries (hard task start/end).
    const transformValue =
      this.transformTrack.evaluateAt(time, InterpolationMode.Linear) ?? null;
    const transform =
      transformValue !== null && transformValue.isActive
        ? transformValue
        : null;

    return {
      opacity,
      color: hasColorOverride ? color : null,
      hasColorOverride,
      cuttingPlane: plane,
      transform,
    };
  }

  /** Check if time is within the range of color keyframes [first, last]. */
  #isWithinColorRange(time: number): boolean {
    const times = this.colorTrack.times;
    return times.length > 0 && time >= times[0] && time <= times[times.length - 1];
  }

  /** Cutting plane: linear interpolation on d, stepped on normal. */
  #evaluateCuttingPlane(time: number): PlaneEquation | null {
    const track = this.cuttingPlaneTrack;
    const n = track.times.length;
    if (n === 0) return null;

    if (time <= track.times[0]) {
      return this.#planeOrNull(track.values[0]);
    }
    if (time >= track.times[n - 1]) {
      return this.#planeOrNull(track.values[n - 1]);
    }

    // Binary search for bracket
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >>> 1;
      if (track.times[mid] <= time) lo = mid;
      else hi = mid - 1;
    }

    const p0 = track.values[lo];
    const p1 = track.values[lo + 1];
    const t0 = track.times[lo];
    const t1 = track.times[lo + 1];
    const fraction = (time - t0) / (t1 - t0);

    // Linearly interpolate only d; normal stays from p0
    const interpolated: PlaneEquation = {
      nx: p0.nx,
      ny: p0.ny,
      nz: p0.nz,
      d: p0.d + (p1.d - p0.d) * fraction,
    };
    return this.#planeOrNull(interpolated);
  }

  /** Return null if the plane is the NO_CLIPPING_PLANE sentinel. */
  #planeOrNull(plane: PlaneEquation): PlaneEquation | null {
    if (
      plane.nx === NO_CLIPPING_PLANE.nx &&
      plane.ny === NO_CLIPPING_PLANE.ny &&
      plane.nz === NO_CLIPPING_PLANE.nz &&
      plane.d === NO_CLIPPING_PLANE.d
    ) {
      return null;
    }
    return plane;
  }
}
