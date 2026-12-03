import { describe, it, expect } from "vitest";
import {
  NO_COLOR_OVERRIDE,
  BLACK_GUARD_G,
  NO_CLIPPING_PLANE,
  KEYFRAME_EPSILON,
  MAX_HIERARCHY_DEPTH,
} from "../../synchro/SchedulesConstants.js";

describe("SchedulesConstants", () => {
  describe("NO_COLOR_OVERRIDE", () => {
    it("is RGB(0,0,0) with full alpha", () => {
      expect(NO_COLOR_OVERRIDE.r).toBe(0);
      expect(NO_COLOR_OVERRIDE.g).toBe(0);
      expect(NO_COLOR_OVERRIDE.b).toBe(0);
      expect(NO_COLOR_OVERRIDE.a).toBe(255);
    });
  });

  describe("BLACK_GUARD_G", () => {
    it("maps to byte value 1 (1/255 ≈ 0.00392)", () => {
      expect(BLACK_GUARD_G).toBeGreaterThan(0);
      expect(BLACK_GUARD_G).toBeLessThan(1 / 200); // well under visible green
    });

    it("distinguishes sentinel black from actual black", () => {
      // Shader: if (color.g > BLACK_GUARD_G) → apply override color
      // Sentinel: g === 0 (byte 0) → no override
      // Real black: g = 2/255 (byte 2, minimum that exceeds guard)
      const realBlackG = 2 / 255; // byte value 2 → float ≈ 0.00784
      expect(realBlackG).toBeGreaterThan(BLACK_GUARD_G);
      // Byte value 0 must NOT pass the guard
      expect(0).toBeLessThan(BLACK_GUARD_G);
    });
  });

  describe("NO_CLIPPING_PLANE", () => {
    it("is zero-vector plane (0,0,0,0)", () => {
      expect(NO_CLIPPING_PLANE.nx).toBe(0);
      expect(NO_CLIPPING_PLANE.ny).toBe(0);
      expect(NO_CLIPPING_PLANE.nz).toBe(0);
      expect(NO_CLIPPING_PLANE.d).toBe(0);
    });

    it("has zero-length normal for shader detection", () => {
      const len = Math.sqrt(
        NO_CLIPPING_PLANE.nx ** 2 +
          NO_CLIPPING_PLANE.ny ** 2 +
          NO_CLIPPING_PLANE.nz ** 2,
      );
      expect(len).toBe(0);
    });
  });

  describe("KEYFRAME_EPSILON", () => {
    it("is a small positive value in seconds", () => {
      expect(KEYFRAME_EPSILON).toBeGreaterThan(0);
      expect(KEYFRAME_EPSILON).toBeLessThan(0.01);
    });
  });

  describe("MAX_HIERARCHY_DEPTH", () => {
    it("provides reasonable depth limit", () => {
      expect(MAX_HIERARCHY_DEPTH).toBe(50);
    });
  });
});
