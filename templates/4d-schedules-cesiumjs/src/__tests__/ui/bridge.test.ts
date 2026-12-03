// ── T006: Failing tests (written FIRST per Constitution V TDD) ───────────────
// These tests should FAIL before bridge.ts is implemented.
import { describe, expect, it } from "vitest";
import { fractionToPercent } from "../../ui/bridge";

describe("fractionToPercent", () => {
  it("0 → 0", () => { expect(fractionToPercent(0)).toBe(0); });
  it("1 → 100", () => { expect(fractionToPercent(1)).toBe(100); });
  it("0.5 → 50", () => { expect(fractionToPercent(0.5)).toBe(50); });
  it("clamps below 0", () => { expect(fractionToPercent(-1)).toBe(0); });
  it("clamps above 1", () => { expect(fractionToPercent(2)).toBe(100); });
  it("rounds fractional percent", () => { expect(fractionToPercent(0.333)).toBe(33); });
  it("0.999 → 100", () => { expect(fractionToPercent(0.999)).toBe(100); });
});
