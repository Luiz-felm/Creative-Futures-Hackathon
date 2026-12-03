import { describe, expect, it } from "vitest";

import {
  MIN_GAP_DAYS,
  TIMESCALES,
  autoZoom,
  daysPerMajor,
  minorOf,
} from "../../../ui/gantt/state/timescale";
import { createViewport, pixelsPerDay } from "../../../ui/gantt/state/timelineViewport";

describe("timescale constants", () => {
  it("exposes the full scale list in order", () => {
    expect(TIMESCALES).toEqual(["Day", "Week", "Month", "Quarter", "Year"]);
  });

  it("exposes expected min-gap table", () => {
    expect(MIN_GAP_DAYS).toEqual({
      Day: 1,
      Week: 7,
      Month: 28,
      Quarter: 90,
      Year: 365,
    });
  });
});

describe("daysPerMajor", () => {
  it("maps each scale to major-division days", () => {
    expect(daysPerMajor("Day")).toBe(1);
    expect(daysPerMajor("Week")).toBe(7);
    expect(daysPerMajor("Month")).toBe(30);
    expect(daysPerMajor("Quarter")).toBe(91);
    expect(daysPerMajor("Year")).toBe(365);
  });
});

describe("minorOf", () => {
  it("maps each scale to minor subdivision scale", () => {
    expect(minorOf("Day")).toBe("Day");
    expect(minorOf("Week")).toBe("Day");
    expect(minorOf("Month")).toBe("Week");
    expect(minorOf("Quarter")).toBe("Month");
    expect(minorOf("Year")).toBe("Quarter");
  });
});

describe("autoZoom", () => {
  it("keeps viewport when current scale density is within 0.3x-3x band", () => {
    const vp = createViewport(Date.UTC(2026, 0, 1), Date.UTC(2027, 0, 1), 800);
    const next = autoZoom(vp, "Month");
    expect(next).toEqual(vp);
  });

  it("recomputes span when zoomed out too far", () => {
    const vp = createViewport(Date.UTC(2026, 0, 1), Date.UTC(2027, 6, 1), 800);
    const next = autoZoom(vp, "Week");
    expect(next.vpEndMs - next.vpStartMs).toBeLessThan(vp.vpEndMs - vp.vpStartMs);

    const targetPixelsPerDay = 80 / 7;
    expect(pixelsPerDay(next)).toBeCloseTo(targetPixelsPerDay, 6);
  });
});
