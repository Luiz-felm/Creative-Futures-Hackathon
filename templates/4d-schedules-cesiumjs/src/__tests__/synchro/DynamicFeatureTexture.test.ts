import { describe, it, expect } from "vitest";
import { DynamicFeatureTexture } from "../../synchro/DynamicFeatureTexture.js";
import { NO_COLOR_OVERRIDE, NO_CLIPPING_PLANE } from "../../synchro/SchedulesConstants.js";

describe("DynamicFeatureTexture", () => {
  describe("construction", () => {
    it("creates power-of-two textures", () => {
      const tex = new DynamicFeatureTexture(100, 100);
      // 100 → ceil(sqrt(100)) = 10 → next power of 2 = 16
      expect(tex.featureTexSize).toBe(16);
      expect(tex.elementTexSize).toBe(16);
    });

    it("initializes color data with NO_COLOR_OVERRIDE sentinel", () => {
      const tex = new DynamicFeatureTexture(4, 4);
      // Texture size: ceil(sqrt(4))=2, next pow2=2, so 2×2=4 slots
      const cd = tex.colorData;
      for (let i = 0; i < 4; i++) {
        expect(cd[i * 4]).toBe(NO_COLOR_OVERRIDE.r);
        expect(cd[i * 4 + 1]).toBe(NO_COLOR_OVERRIDE.g);
        expect(cd[i * 4 + 2]).toBe(NO_COLOR_OVERRIDE.b);
        expect(cd[i * 4 + 3]).toBe(NO_COLOR_OVERRIDE.a);
      }
    });

    it("initializes plane data with NO_CLIPPING_PLANE sentinel", () => {
      const tex = new DynamicFeatureTexture(4, 4);
      const pd = tex.planeData;
      for (let i = 0; i < 4; i++) {
        expect(pd[i * 4]).toBe(NO_CLIPPING_PLANE.nx);
        expect(pd[i * 4 + 1]).toBe(NO_CLIPPING_PLANE.ny);
        expect(pd[i * 4 + 2]).toBe(NO_CLIPPING_PLANE.nz);
        expect(pd[i * 4 + 3]).toBe(NO_CLIPPING_PLANE.d);
      }
    });
  });

  describe("element slot assignment", () => {
    it("assigns sequential slots", () => {
      const tex = new DynamicFeatureTexture(16, 16);
      expect(tex.getOrAssignElementSlot("e1")).toBe(0);
      expect(tex.getOrAssignElementSlot("e2")).toBe(1);
      expect(tex.getOrAssignElementSlot("e3")).toBe(2);
    });

    it("returns same slot for same element", () => {
      const tex = new DynamicFeatureTexture(16, 16);
      const slot = tex.getOrAssignElementSlot("e1");
      expect(tex.getOrAssignElementSlot("e1")).toBe(slot);
    });

    it("getElementSlot returns undefined for unassigned", () => {
      const tex = new DynamicFeatureTexture(16, 16);
      expect(tex.getElementSlot("unknown")).toBeUndefined();
    });
  });

  describe("pixel addressing", () => {
    it("encodes elementSlot in feature texture as low/high bytes", () => {
      const tex = new DynamicFeatureTexture(16, 16);
      const elementSlot = 258; // 0x0102 → R=2, G=1
      tex.setFeatureMapping(0, elementSlot);

      const fd = tex.featureTexData;
      expect(fd[0]).toBe(258 & 0xff); // 2
      expect(fd[1]).toBe((258 >> 8) & 0xff); // 1
    });

    it("writes color at correct offset", () => {
      const tex = new DynamicFeatureTexture(16, 16);
      tex.getOrAssignElementSlot("e1"); // slot 0
      tex.setColor(0, { r: 100, g: 150, b: 200, a: 128 });

      const cd = tex.colorData;
      expect(cd[0]).toBe(100);
      expect(cd[1]).toBe(150);
      expect(cd[2]).toBe(200);
      expect(cd[3]).toBe(128);
    });

    it("writes plane at correct offset", () => {
      const tex = new DynamicFeatureTexture(16, 16);
      tex.getOrAssignElementSlot("e1"); // slot 0
      tex.setPlane(0, { nx: 0, ny: 0, nz: 1, d: 6370000 });

      const pd = tex.planeData;
      expect(pd[0]).toBe(0);
      expect(pd[1]).toBe(0);
      expect(pd[2]).toBe(1);
      expect(pd[3]).toBe(6370000);
    });
  });

  describe("dirty tracking", () => {
    it("marks color dirty on write", () => {
      const tex = new DynamicFeatureTexture(4, 4);
      expect(tex.isColorDirty).toBe(false);
      tex.setColor(0, { r: 1, g: 2, b: 3, a: 4 });
      expect(tex.isColorDirty).toBe(true);
    });

    it("marks plane dirty on write", () => {
      const tex = new DynamicFeatureTexture(4, 4);
      expect(tex.isPlaneDirty).toBe(false);
      tex.setPlane(0, { nx: 1, ny: 0, nz: 0, d: 0 });
      expect(tex.isPlaneDirty).toBe(true);
    });

    it("clears dirty flags", () => {
      const tex = new DynamicFeatureTexture(4, 4);
      tex.setColor(0, { r: 1, g: 2, b: 3, a: 4 });
      tex.setPlane(0, { nx: 1, ny: 0, nz: 0, d: 0 });
      tex.clearColorDirtyFlag();
      tex.clearPlaneDirtyFlag();
      expect(tex.isColorDirty).toBe(false);
      expect(tex.isPlaneDirty).toBe(false);
    });
  });

  describe("resize", () => {
    it("grows element textures when slots exceed capacity", () => {
      // Start with size 2 (4 slots)
      const tex = new DynamicFeatureTexture(4, 4);
      const initialSize = tex.elementTexSize;

      // Assign enough elements to exceed capacity
      for (let i = 0; i < initialSize * initialSize + 1; i++) {
        tex.getOrAssignElementSlot(`e${i}`);
      }

      expect(tex.elementTexSize).toBeGreaterThan(initialSize);
    });

    it("preserves existing data after grow", () => {
      const tex = new DynamicFeatureTexture(4, 4);
      tex.getOrAssignElementSlot("e0");
      tex.setColor(0, { r: 42, g: 43, b: 44, a: 45 });

      // Force grow
      for (let i = 1; i <= 5; i++) {
        tex.getOrAssignElementSlot(`e${i}`);
      }

      // Original data should be preserved
      expect(tex.colorData[0]).toBe(42);
      expect(tex.colorData[1]).toBe(43);
      expect(tex.colorData[2]).toBe(44);
      expect(tex.colorData[3]).toBe(45);
    });
  });
});
