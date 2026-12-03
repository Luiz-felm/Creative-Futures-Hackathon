import { describe, expect, it } from "vitest";

import { createViewport } from "../../../ui/gantt/state/timelineViewport";
import {
  computeHeaderLabels,
  gridDates,
  labelFor,
  minorScale,
} from "../../../ui/gantt/state/gridGen";

describe("minorScale", () => {
  it("maps timescale hierarchy", () => {
    expect(minorScale("Day")).toBe("Day");
    expect(minorScale("Week")).toBe("Day");
    expect(minorScale("Month")).toBe("Week");
    expect(minorScale("Quarter")).toBe("Month");
    expect(minorScale("Year")).toBe("Quarter");
  });
});

describe("gridDates", () => {
  it("snaps week boundaries to Mondays", () => {
    const vp = createViewport(Date.UTC(2026, 0, 6), Date.UTC(2026, 0, 25), 1000);
    const dates = gridDates(vp, "Week");
    expect(dates[0]).toBe(Date.UTC(2026, 0, 12));
    expect(dates[1]).toBe(Date.UTC(2026, 0, 19));
  });

  it("snaps month boundaries to first of month", () => {
    const vp = createViewport(Date.UTC(2026, 0, 10), Date.UTC(2026, 3, 20), 1000);
    const dates = gridDates(vp, "Month");
    expect(dates).toEqual([
      Date.UTC(2026, 1, 1),
      Date.UTC(2026, 2, 1),
      Date.UTC(2026, 3, 1),
    ]);
  });
});

describe("labelFor", () => {
  const sample = Date.UTC(2026, 4, 15);

  it("formats per scale", () => {
    expect(labelFor(sample, "Day")).toBe("May 15");
    expect(labelFor(sample, "Week")).toBe("May 15");
    expect(labelFor(sample, "Month")).toBe("May 2026");
    expect(labelFor(sample, "Quarter")).toBe("Q2 2026");
    expect(labelFor(sample, "Year")).toBe("2026");
  });
});

describe("computeHeaderLabels", () => {
  it("skips overlapping labels", () => {
    const vp = createViewport(Date.UTC(2026, 0, 1), Date.UTC(2026, 0, 7), 120);
    const labels = computeHeaderLabels(vp, "Day");
    expect(labels.length).toBeLessThan(7);
    expect(labels.length).toBeGreaterThan(0);
  });
});
