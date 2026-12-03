import { describe, it, expect } from "vitest";
import { TileLifecycleManager } from "../../synchro/TileLifecycleManager.js";
import { SceneMapping } from "../../synchro/SceneMapping.js";
import { NonAnimatedMode } from "../../synchro/types.js";
import type { ElementVisualState, RGBA } from "../../synchro/types.js";

// ── Mock helpers ───────────────────────────────────────────────

function makeMockCesium() {
  return {
    Color: {
      fromBytes(r: number, g: number, b: number, a: number) {
        return { red: r / 255, green: g / 255, blue: b / 255, alpha: a / 255 };
      },
      WHITE: { red: 1, green: 1, blue: 1, alpha: 1 },
    },
  };
}

function makeMockFeature(elementId: string) {
  return {
    show: true,
    color: { red: 1, green: 1, blue: 1, alpha: 1 },
    getProperty(name: string): unknown {
      if (name === "element") return elementId;
      return null;
    },
  };
}

function makeMockTile(features: ReturnType<typeof makeMockFeature>[]) {
  return {
    content: {
      featuresLength: features.length,
      getFeature(index: number) {
        return features[index];
      },
    },
  };
}

function makeMockTileset() {
  const visibleCallbacks: Array<(tile: unknown) => void> = [];
  const unloadCallbacks: Array<(tile: unknown) => void> = [];
  return {
    tileLoad: {
      addEventListener(_cb: (tile: unknown) => void) {
        return () => {};
      },
    },
    tileVisible: {
      addEventListener(cb: (tile: unknown) => void) {
        visibleCallbacks.push(cb);
        return () => {};
      },
    },
    tileUnload: {
      addEventListener(cb: (tile: unknown) => void) {
        unloadCallbacks.push(cb);
        return () => {};
      },
    },
    _fireVisible(tile: unknown) {
      for (const cb of visibleCallbacks) cb(tile);
    },
    _fireUnload(tile: unknown) {
      for (const cb of unloadCallbacks) cb(tile);
    },
  };
}

function makeMockHierarchy(parentMap: Record<string, string | null>) {
  return {
    getParentId(id: string) {
      return parentMap[id] ?? null;
    },
    findAllAnimatedAncestors(leafId: string, animatedIds: ReadonlySet<string>) {
      const ancestors: string[] = [];
      let current = parentMap[leafId] ?? null;
      while (current) {
        if (animatedIds.has(current)) ancestors.push(current);
        current = parentMap[current] ?? null;
      }
      return ancestors;
    },
  };
}

// ── Tests ──────────────────────────────────────────────────────

describe("TileLifecycleManager", () => {
  describe("#applyStateToFeature", () => {
    // T015: opacity 0 sets feature.show = false
    it("hides feature when opacity is 0", () => {
      const sm = new SceneMapping();
      const manager = new TileLifecycleManager(sm);
      manager.setCesium(makeMockCesium());

      const feature = makeMockFeature("0x1");
      const tileset = makeMockTileset();
      const tile = makeMockTile([feature]);
      const animatedIds = new Set(["0x1"]);
      manager.setHierarchy(makeMockHierarchy({}) as never, animatedIds);
      manager.attach(tileset as never);

      // Register feature by firing tileVisible
      tileset._fireVisible(tile);

      // Apply state with opacity 0
      const state: ElementVisualState = {
        opacity: 0,
        color: null,
        hasColorOverride: false,
        cuttingPlane: null,
        transform: null,
      };
      manager.applyElementState("0x1", state);

      expect(feature.show).toBe(false);
    });

    // T014: hasColorOverride true sets override color bytes
    it("applies override color bytes when hasColorOverride is true", () => {
      const sm = new SceneMapping();
      const manager = new TileLifecycleManager(sm);
      const cesium = makeMockCesium();
      manager.setCesium(cesium);

      const feature = makeMockFeature("0x2");
      const tileset = makeMockTileset();
      const tile = makeMockTile([feature]);
      const animatedIds = new Set(["0x2"]);
      manager.setHierarchy(makeMockHierarchy({}) as never, animatedIds);
      manager.attach(tileset as never);
      tileset._fireVisible(tile);

      const overrideColor: RGBA = { r: 0, g: 200, b: 0, a: 255 };
      const state: ElementVisualState = {
        opacity: 1.0,
        color: overrideColor,
        hasColorOverride: true,
        cuttingPlane: null,
        transform: null,
      };
      manager.applyElementState("0x2", state);

      expect(feature.show).toBe(true);
      // Color should match the override: green at full opacity
      expect(feature.color.red).toBeCloseTo(0, 5);
      expect(feature.color.green).toBeCloseTo(200 / 255, 2);
      expect(feature.color.blue).toBeCloseTo(0, 5);
      expect(feature.color.alpha).toBeCloseTo(1.0, 5);
    });

    // T013: hasColorOverride false preserves material (HIGHLIGHT: white tint)
    it("preserves material color when hasColorOverride is false (white tint)", () => {
      const sm = new SceneMapping();
      const manager = new TileLifecycleManager(sm);
      const cesium = makeMockCesium();
      manager.setCesium(cesium);

      const feature = makeMockFeature("0x3");
      const tileset = makeMockTileset();
      const tile = makeMockTile([feature]);
      const animatedIds = new Set(["0x3"]);
      manager.setHierarchy(makeMockHierarchy({}) as never, animatedIds);
      manager.attach(tileset as never);
      tileset._fireVisible(tile);

      const state: ElementVisualState = {
        opacity: 0.8,
        color: null,
        hasColorOverride: false,
        cuttingPlane: null,
        transform: null,
      };
      manager.applyElementState("0x3", state);

      expect(feature.show).toBe(true);
      // Under HIGHLIGHT mode, white (1,1,1) × material = material (preserves original)
      // The code sets Color.fromBytes(255, 255, 255, alpha)
      expect(feature.color.red).toBeCloseTo(1.0, 5);
      expect(feature.color.green).toBeCloseTo(1.0, 5);
      expect(feature.color.blue).toBeCloseTo(1.0, 5);
      // Alpha = 0.8 * 255 = 204
      expect(feature.color.alpha).toBeCloseTo(204 / 255, 2);
    });
  });

  describe("non-animated modes", () => {
    function setupWithNonAnimated() {
      const sm = new SceneMapping();
      const manager = new TileLifecycleManager(sm);
      manager.setCesium(makeMockCesium());

      const animatedFeature = makeMockFeature("0xa");
      const nonAnimatedFeature = makeMockFeature("0xb");
      const tileset = makeMockTileset();
      const tile = makeMockTile([animatedFeature, nonAnimatedFeature]);

      // Only 0xa is animated; 0xb is non-animated
      const animatedIds = new Set(["0xa"]);
      manager.setHierarchy(makeMockHierarchy({}) as never, animatedIds);
      manager.attach(tileset as never);
      tileset._fireVisible(tile);

      return { manager, animatedFeature, nonAnimatedFeature, tileset, tile };
    }

    // T019: non-animated features are skipped in Normal mode
    it("non-animated features are untouched in Normal mode (default)", () => {
      const { nonAnimatedFeature } = setupWithNonAnimated();

      // Non-animated feature should remain visible and untouched in Normal mode
      expect(nonAnimatedFeature.show).toBe(true);
      expect(nonAnimatedFeature.color.alpha).toBe(1);
    });

    // T020: non-animated features get reduced opacity in Faded mode
    it("non-animated features get reduced opacity in Faded mode", () => {
      const { manager, nonAnimatedFeature, tileset, tile } =
        setupWithNonAnimated();

      manager.setNonAnimatedMode(NonAnimatedMode.Faded);
      // Re-fire tileVisible to trigger re-apply
      tileset._fireVisible(tile);

      expect(nonAnimatedFeature.show).toBe(true);
      // Faded: alpha should be significantly less than 1
      expect(nonAnimatedFeature.color.alpha).toBeLessThan(1);
      expect(nonAnimatedFeature.color.alpha).toBeGreaterThan(0);
    });

    // T021: non-animated features are hidden in Masked mode
    it("non-animated features are hidden in Masked mode", () => {
      const { manager, nonAnimatedFeature, tileset, tile } =
        setupWithNonAnimated();

      manager.setNonAnimatedMode(NonAnimatedMode.Masked);
      tileset._fireVisible(tile);

      expect(nonAnimatedFeature.show).toBe(false);
    });

    // T022: animated features are unaffected by mode changes
    it("animated features are unaffected by non-animated mode changes", () => {
      const { manager, animatedFeature, tileset, tile } =
        setupWithNonAnimated();

      // Apply a state to the animated feature
      const state: ElementVisualState = {
        opacity: 0.5,
        color: { r: 100, g: 200, b: 50, a: 255 },
        hasColorOverride: true,
        cuttingPlane: null,
        transform: null,
      };
      manager.applyElementState("0xa", state);

      const colorBefore = { ...animatedFeature.color };

      // Change mode to Masked — animated features should be unaffected
      manager.setNonAnimatedMode(NonAnimatedMode.Masked);
      tileset._fireVisible(tile);

      // Animated feature should still have the same color applied
      expect(animatedFeature.show).toBe(true);
      expect(animatedFeature.color.red).toBeCloseTo(colorBefore.red, 5);
      expect(animatedFeature.color.green).toBeCloseTo(colorBefore.green, 5);
    });
  });
});
