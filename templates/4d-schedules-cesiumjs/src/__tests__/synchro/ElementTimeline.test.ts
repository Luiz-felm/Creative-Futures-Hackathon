import { describe, it, expect } from "vitest";
import {
  SortedKeyframes,
  ElementTimeline,
} from "../../synchro/ElementTimeline.js";
import { InterpolationMode } from "../../synchro/types.js";
import { NO_CLIPPING_PLANE } from "../../synchro/SchedulesConstants.js";
import type { RGBA, PlaneEquation } from "../../synchro/types.js";

// ── SortedKeyframes ────────────────────────────────────────────

describe("SortedKeyframes", () => {
  describe("add", () => {
    it("inserts keyframes in sorted order", () => {
      const kf = new SortedKeyframes<number>();
      kf.add(3, 30);
      kf.add(1, 10);
      kf.add(2, 20);

      expect(kf.times).toEqual([1, 2, 3]);
      expect(kf.values).toEqual([10, 20, 30]);
    });

    it("reports correct length", () => {
      const kf = new SortedKeyframes<number>();
      expect(kf.length).toBe(0);
      kf.add(0, 0);
      kf.add(1, 1);
      expect(kf.length).toBe(2);
    });

    // T005: overwrite value when inserting at existing timestamp
    it("overwrites value at existing timestamp instead of inserting duplicate", () => {
      const kf = new SortedKeyframes<number>();
      kf.add(1, 10);
      kf.add(2, 20);
      kf.add(3, 30);

      // Overwrite t=2 with new value
      kf.add(2, 99);

      expect(kf.times).toEqual([1, 2, 3]);
      expect(kf.values).toEqual([10, 99, 30]);
      expect(kf.length).toBe(3);
    });
  });

  describe("evaluateAt (Stepped)", () => {
    it("returns undefined for empty track", () => {
      const kf = new SortedKeyframes<number>();
      expect(kf.evaluateAt(0, InterpolationMode.Stepped)).toBeUndefined();
    });

    it("returns first value when time is before first keyframe", () => {
      const kf = new SortedKeyframes<number>();
      kf.add(5, 50);
      kf.add(10, 100);

      expect(kf.evaluateAt(0, InterpolationMode.Stepped)).toBe(50);
    });

    it("returns last value when time is after last keyframe", () => {
      const kf = new SortedKeyframes<number>();
      kf.add(5, 50);
      kf.add(10, 100);

      expect(kf.evaluateAt(999, InterpolationMode.Stepped)).toBe(100);
    });

    it("returns exact match value", () => {
      const kf = new SortedKeyframes<number>();
      kf.add(1, 10);
      kf.add(2, 20);
      kf.add(3, 30);

      expect(kf.evaluateAt(2, InterpolationMode.Stepped)).toBe(20);
    });

    it("returns preceding value when between keyframes (stepped)", () => {
      const kf = new SortedKeyframes<number>();
      kf.add(0, 0);
      kf.add(10, 100);

      expect(kf.evaluateAt(5, InterpolationMode.Stepped)).toBe(0);
    });

    it("works with non-numeric types (RGBA)", () => {
      const kf = new SortedKeyframes<RGBA>();
      const red: RGBA = { r: 255, g: 0, b: 0, a: 255 };
      const blue: RGBA = { r: 0, g: 0, b: 255, a: 255 };
      kf.add(0, red);
      kf.add(10, blue);

      expect(kf.evaluateAt(5, InterpolationMode.Stepped)).toEqual(red);
      expect(kf.evaluateAt(10, InterpolationMode.Stepped)).toEqual(blue);
    });
  });

  describe("evaluateAt (Linear)", () => {
    it("interpolates numeric values linearly", () => {
      const kf = new SortedKeyframes<number>();
      kf.add(0, 0);
      kf.add(10, 100);

      expect(kf.evaluateAt(5, InterpolationMode.Linear)).toBe(50);
      expect(kf.evaluateAt(2.5, InterpolationMode.Linear)).toBe(25);
    });

    it("clamps to first/last for out-of-range times", () => {
      const kf = new SortedKeyframes<number>();
      kf.add(0, 0);
      kf.add(10, 100);

      expect(kf.evaluateAt(-5, InterpolationMode.Linear)).toBe(0);
      expect(kf.evaluateAt(20, InterpolationMode.Linear)).toBe(100);
    });

    it("interpolates RGBA values linearly (no longer falls back to stepped)", () => {
      const kf = new SortedKeyframes<RGBA>();
      const red: RGBA = { r: 255, g: 0, b: 0, a: 255 };
      const blue: RGBA = { r: 0, g: 0, b: 255, a: 255 };
      kf.add(0, red);
      kf.add(10, blue);

      // RGBA → linear interpolation at midpoint
      expect(kf.evaluateAt(5, InterpolationMode.Linear)).toEqual({
        r: 128,
        g: 0,
        b: 128,
        a: 255,
      });
    });

    // T006: RGBA linear interpolation at midpoint
    it("interpolates RGBA values linearly at midpoint", () => {
      const kf = new SortedKeyframes<RGBA>();
      const green: RGBA = { r: 0, g: 255, b: 0, a: 255 };
      const red: RGBA = { r: 255, g: 0, b: 0, a: 255 };
      kf.add(0, green);
      kf.add(10, red);

      const mid = kf.evaluateAt(5, InterpolationMode.Linear);
      expect(mid).toEqual({ r: 128, g: 128, b: 0, a: 255 });
    });

    // T007: RGBA interpolation with single keyframe returns that color
    it("returns single RGBA keyframe at any time", () => {
      const kf = new SortedKeyframes<RGBA>();
      const blue: RGBA = { r: 0, g: 0, b: 255, a: 255 };
      kf.add(5, blue);

      expect(kf.evaluateAt(0, InterpolationMode.Linear)).toEqual(blue);
      expect(kf.evaluateAt(5, InterpolationMode.Linear)).toEqual(blue);
      expect(kf.evaluateAt(99, InterpolationMode.Linear)).toEqual(blue);
    });
  });
});

// ── ElementTimeline ────────────────────────────────────────────

describe("ElementTimeline", () => {
  describe("evaluateAt", () => {
    it("returns default state when all tracks are empty", () => {
      const tl = new ElementTimeline("elem-1");
      const state = tl.evaluateAt(0);

      expect(state.opacity).toBe(1.0);
      expect(state.color).toBeNull();
      expect(state.hasColorOverride).toBe(false);
      expect(state.cuttingPlane).toBeNull();
    });

    it("evaluates visibility track (linear interpolation)", () => {
      const tl = new ElementTimeline("elem-1");
      tl.visibilityTrack.add(0, 0.0); // hidden before task
      tl.visibilityTrack.add(5, 1.0); // visible during task
      tl.visibilityTrack.add(10, 0.0); // hidden after task

      expect(tl.evaluateAt(-1).opacity).toBe(0.0);
      // Linear interpolation: between 0(0.0) and 5(1.0), at t=3 → 0.6
      expect(tl.evaluateAt(3).opacity).toBeCloseTo(0.6, 5);
      expect(tl.evaluateAt(5).opacity).toBe(1.0);
      expect(tl.evaluateAt(7).opacity).toBeCloseTo(0.6, 5);
      expect(tl.evaluateAt(10).opacity).toBe(0.0);
    });

    it("evaluates color track (stepped, with time range check)", () => {
      const tl = new ElementTimeline("elem-1");
      const green: RGBA = { r: 0, g: 200, b: 0, a: 255 };
      tl.colorTrack.add(5, green);

      // Before color keyframe range → hasColorOverride = false
      expect(tl.evaluateAt(3).color).toBeNull();
      expect(tl.evaluateAt(3).hasColorOverride).toBe(false);
      // At exact keyframe → in range
      expect(tl.evaluateAt(5).hasColorOverride).toBe(true);
      expect(tl.evaluateAt(5).color).toEqual(green);
    });

    it("evaluates cutting plane track with linear d interpolation", () => {
      const tl = new ElementTimeline("elem-1");
      const p0: PlaneEquation = { nx: 0, ny: 0, nz: 1, d: 100 };
      const p1: PlaneEquation = { nx: 0, ny: 0, nz: 1, d: 200 };
      tl.cuttingPlaneTrack.add(0, p0);
      tl.cuttingPlaneTrack.add(10, p1);

      const mid = tl.evaluateAt(5);
      expect(mid.cuttingPlane).not.toBeNull();
      expect(mid.cuttingPlane!.nx).toBe(0);
      expect(mid.cuttingPlane!.nz).toBe(1);
      expect(mid.cuttingPlane!.d).toBe(150); // linear interpolation
    });

    it("returns null plane for NO_CLIPPING_PLANE sentinel", () => {
      const tl = new ElementTimeline("elem-1");
      tl.cuttingPlaneTrack.add(0, { ...NO_CLIPPING_PLANE });

      expect(tl.evaluateAt(0).cuttingPlane).toBeNull();
    });

    it("combines all tracks at a given time", () => {
      const tl = new ElementTimeline("elem-1");
      const color: RGBA = { r: 50, g: 100, b: 150, a: 255 };
      const plane: PlaneEquation = { nx: 1, ny: 0, nz: 0, d: 500 };

      tl.visibilityTrack.add(0, 0.0);
      tl.visibilityTrack.add(5, 1.0);
      tl.colorTrack.add(5, color);
      tl.cuttingPlaneTrack.add(5, plane);

      const before = tl.evaluateAt(3);
      // Linear interpolation: between 0(0.0) and 5(1.0) → 0.6
      expect(before.opacity).toBeCloseTo(0.6, 5);

      const during = tl.evaluateAt(7);
      expect(during.opacity).toBe(1.0);
      // Color at t=7 is after last color keyframe (t=5), so no override
      expect(during.hasColorOverride).toBe(false);
      expect(during.cuttingPlane).toEqual(plane);
    });

    // T010: stepped color between two keyframes (returns preceding value)
    it("returns stepped color between two color keyframes", () => {
      const tl = new ElementTimeline("elem-1");
      const green: RGBA = { r: 0, g: 255, b: 0, a: 255 };
      const red: RGBA = { r: 255, g: 0, b: 0, a: 255 };
      tl.colorTrack.add(0, green);
      tl.colorTrack.add(10, red);

      const mid = tl.evaluateAt(5);
      expect(mid.hasColorOverride).toBe(true);
      // Stepped interpolation: returns the preceding keyframe value (green)
      expect(mid.color).toEqual(green);
    });

    // T011: single color keyframe returns that color at any time in range
    it("with single color keyframe returns that color at the keyframe time", () => {
      const tl = new ElementTimeline("elem-1");
      const blue: RGBA = { r: 0, g: 0, b: 255, a: 255 };
      tl.colorTrack.add(5, blue);

      // At exact keyframe time → in range, single keyframe → clamp to that value
      const state = tl.evaluateAt(5);
      expect(state.hasColorOverride).toBe(true);
      expect(state.color).toEqual(blue);
    });

    // T027: transform state evaluation
    it("returns active transform during task range and null outside", () => {
      const tl = new ElementTimeline("elem-1");
      const transform = {
        translation: { x: 10, y: 0, z: 5 },
        rotation: { x: 0, y: 0, z: 0, w: 1 },
        isActive: true,
        anchor: "static" as const,
      };
      const inactive = {
        translation: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0, w: 1 },
        isActive: false,
        anchor: "static" as const,
      };
      tl.transformTrack.add(5, transform);
      tl.transformTrack.add(10, inactive);

      // Before first keyframe → clamp to first (active)
      expect(tl.evaluateAt(3).transform).not.toBeNull();
      // During active range
      const mid = tl.evaluateAt(7);
      expect(mid.transform).not.toBeNull();
      expect(mid.transform!.translation.x).toBe(10);
      // After last keyframe (inactive)
      expect(tl.evaluateAt(15).transform).toBeNull();
    });
  });
});
