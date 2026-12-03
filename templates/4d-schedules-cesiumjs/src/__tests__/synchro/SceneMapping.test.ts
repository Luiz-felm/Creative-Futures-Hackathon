import { describe, it, expect } from "vitest";
import { SceneMapping } from "../../synchro/SceneMapping.js";
import type { AABB } from "../../synchro/types.js";

const BOUNDS_A: AABB = {
  min: { x: 0, y: 0, z: 0 },
  max: { x: 1, y: 1, z: 1 },
};

const BOUNDS_B: AABB = {
  min: { x: -1, y: -1, z: -1 },
  max: { x: 2, y: 2, z: 2 },
};

describe("SceneMapping", () => {
  describe("registerTileFeatures", () => {
    it("creates bidirectional mapping", () => {
      const sm = new SceneMapping();
      const tileRef = {};
      sm.registerTileFeatures(tileRef, [
        { elementId: "e1", bounds: BOUNDS_A },
        { elementId: "e2", bounds: BOUNDS_A },
      ]);

      expect(sm.getElementForFeature(0)).toBe("e1");
      expect(sm.getElementForFeature(1)).toBe("e2");
      expect(sm.getFeaturesForElement("e1")?.has(0)).toBe(true);
      expect(sm.getFeaturesForElement("e2")?.has(1)).toBe(true);
    });

    it("maps multiple features to the same element", () => {
      const sm = new SceneMapping();
      sm.registerTileFeatures(
        {},
        [
          { elementId: "e1", bounds: BOUNDS_A },
          { elementId: "e1", bounds: BOUNDS_A },
          { elementId: "e1", bounds: BOUNDS_A },
        ],
      );

      const features = sm.getFeaturesForElement("e1")!;
      expect(features.size).toBe(3);
      expect(sm.elementCount).toBe(1);
      expect(sm.featureSlotCount).toBe(3);
    });

    it("returns correct FeatureRange", () => {
      const sm = new SceneMapping();
      const range1 = sm.registerTileFeatures({}, [
        { elementId: "e1", bounds: null },
      ]);
      const range2 = sm.registerTileFeatures({}, [
        { elementId: "e2", bounds: null },
        { elementId: "e3", bounds: null },
      ]);

      expect(range1).toEqual({ startSlot: 0, count: 1 });
      expect(range2).toEqual({ startSlot: 1, count: 2 });
    });
  });

  describe("unregisterTile", () => {
    it("removes feature slots for unloaded tile", () => {
      const sm = new SceneMapping();
      const tile1 = {};
      const tile2 = {};
      sm.registerTileFeatures(tile1, [
        { elementId: "e1", bounds: null },
      ]);
      sm.registerTileFeatures(tile2, [
        { elementId: "e2", bounds: null },
      ]);

      sm.unregisterTile(tile1);

      expect(sm.getElementForFeature(0)).toBeUndefined();
      expect(sm.getFeaturesForElement("e1")).toBeUndefined();
      // tile2 should still be present
      expect(sm.getElementForFeature(1)).toBe("e2");
    });

    it("is a no-op for unknown tiles", () => {
      const sm = new SceneMapping();
      expect(() => sm.unregisterTile({})).not.toThrow();
    });

    it("removes element entry when last feature is unregistered", () => {
      const sm = new SceneMapping();
      const tile = {};
      sm.registerTileFeatures(tile, [
        { elementId: "e1", bounds: null },
      ]);

      sm.unregisterTile(tile);
      expect(sm.elementCount).toBe(0);
    });
  });

  describe("AABB accumulation", () => {
    it("accumulates bounds from multiple tiles", () => {
      const sm = new SceneMapping();
      sm.registerTileFeatures({}, [
        { elementId: "e1", bounds: BOUNDS_A },
      ]);
      sm.registerTileFeatures({}, [
        { elementId: "e1", bounds: BOUNDS_B },
      ]);

      const bounds = sm.elementBounds.get("e1")!;
      expect(bounds.min).toEqual({ x: -1, y: -1, z: -1 });
      expect(bounds.max).toEqual({ x: 2, y: 2, z: 2 });
    });

    it("handles null bounds gracefully", () => {
      const sm = new SceneMapping();
      sm.registerTileFeatures({}, [
        { elementId: "e1", bounds: null },
      ]);

      expect(sm.elementBounds.has("e1")).toBe(false);
    });
  });
});
