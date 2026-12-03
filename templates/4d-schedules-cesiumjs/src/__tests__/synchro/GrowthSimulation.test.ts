import { describe, it, expect } from "vitest";
import { computeGrowthPlanes } from "../../synchro/GrowthSimulation.js";
import { GrowthSimulationMode } from "../../synchro/types.js";
import type { AABB, GrowthSimulationSettings } from "../../synchro/types.js";

const UNIT_BOUNDS: AABB = {
  min: { x: 0, y: 0, z: 0 },
  max: { x: 10, y: 10, z: 10 },
};

// ECEF-sized bounds (Earth-center offset)
const ECEF_BOUNDS: AABB = {
  min: { x: 6370000, y: -5, z: -5 },
  max: { x: 6370010, y: 5, z: 5 },
};

function makeSettings(
  mode: GrowthSimulationMode,
  simulateAsRemove = false,
): GrowthSimulationSettings {
  return {
    mode,
    simulateAsRemove,
    pauseAtGrowthPoint: -1,
    customDirection: { x: 0, y: 0, z: 0 },
  };
}

describe("GrowthSimulation", () => {
  describe("computeGrowthPlanes", () => {
    it("returns null for mode None", () => {
      const result = computeGrowthPlanes(
        UNIT_BOUNDS,
        makeSettings(GrowthSimulationMode.None),
      );
      expect(result).toBeNull();
    });

    describe("cardinal directions", () => {
      it("Bottom2Top — normal (0,0,+1)", () => {
        const result = computeGrowthPlanes(
          UNIT_BOUNDS,
          makeSettings(GrowthSimulationMode.Bottom2Top),
        )!;
        expect(result).not.toBeNull();
        const [start, end] = result;
        expect(start.nx).toBe(0);
        expect(start.ny).toBe(0);
        expect(start.nz).toBe(1);
        // Start plane clips everything: d is at max (more negative dot)
        expect(start.d).toBeGreaterThan(end.d);
      });

      it("Top2Bottom — normal (0,0,-1)", () => {
        const result = computeGrowthPlanes(
          UNIT_BOUNDS,
          makeSettings(GrowthSimulationMode.Top2Bottom),
        )!;
        expect(result[0].nz).toBe(-1);
      });

      it("Left2Right — normal (+1,0,0)", () => {
        const result = computeGrowthPlanes(
          UNIT_BOUNDS,
          makeSettings(GrowthSimulationMode.Left2Right),
        )!;
        expect(result[0].nx).toBe(1);
        expect(result[0].ny).toBe(0);
        expect(result[0].nz).toBe(0);
      });

      it("Right2Left — normal (-1,0,0)", () => {
        const result = computeGrowthPlanes(
          UNIT_BOUNDS,
          makeSettings(GrowthSimulationMode.Right2Left),
        )!;
        expect(result[0].nx).toBe(-1);
      });

      it("Front2Back — normal (0,+1,0)", () => {
        const result = computeGrowthPlanes(
          UNIT_BOUNDS,
          makeSettings(GrowthSimulationMode.Front2Back),
        )!;
        expect(result[0].ny).toBe(1);
      });

      it("Back2Front — normal (0,-1,0)", () => {
        const result = computeGrowthPlanes(
          UNIT_BOUNDS,
          makeSettings(GrowthSimulationMode.Back2Front),
        )!;
        expect(result[0].ny).toBe(-1);
      });
    });

    describe("simulateAsRemove", () => {
      it("reverses sweep direction", () => {
        const normal = computeGrowthPlanes(
          UNIT_BOUNDS,
          makeSettings(GrowthSimulationMode.Bottom2Top, false),
        )!;
        const reversed = computeGrowthPlanes(
          UNIT_BOUNDS,
          makeSettings(GrowthSimulationMode.Bottom2Top, true),
        )!;

        // Start/end planes should be swapped
        expect(normal[0].d).toBe(reversed[1].d);
        expect(normal[1].d).toBe(reversed[0].d);
      });
    });

    describe("ECEF offset", () => {
      it("produces d values in the ECEF range", () => {
        const result = computeGrowthPlanes(
          ECEF_BOUNDS,
          makeSettings(GrowthSimulationMode.Left2Right),
        )!;
        // d values should be in the millions range (Earth-center offset)
        expect(Math.abs(result[0].d)).toBeGreaterThan(6_000_000);
        expect(Math.abs(result[1].d)).toBeGreaterThan(6_000_000);
      });
    });

    describe("custom direction", () => {
      it("uses custom normal when mode is Custom", () => {
        const settings: GrowthSimulationSettings = {
          mode: GrowthSimulationMode.Custom,
          simulateAsRemove: false,
          pauseAtGrowthPoint: -1,
          customDirection: { x: 1, y: 1, z: 0 }, // diagonal
        };
        const result = computeGrowthPlanes(UNIT_BOUNDS, settings)!;
        expect(result).not.toBeNull();
        // Normal should be normalized
        const len = Math.sqrt(
          result[0].nx ** 2 + result[0].ny ** 2 + result[0].nz ** 2,
        );
        expect(len).toBeCloseTo(1.0);
      });

      it("returns null for zero-length custom direction", () => {
        const settings: GrowthSimulationSettings = {
          mode: GrowthSimulationMode.Custom,
          simulateAsRemove: false,
          pauseAtGrowthPoint: -1,
          customDirection: { x: 0, y: 0, z: 0 },
        };
        const result = computeGrowthPlanes(UNIT_BOUNDS, settings);
        expect(result).toBeNull();
      });
    });
  });
});
