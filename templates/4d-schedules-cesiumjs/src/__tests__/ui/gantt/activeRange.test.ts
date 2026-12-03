import { describe, expect, it } from "vitest";

import {
  clampToSchedule,
  enforceMinGap,
  snapToDay,
  validateRange,
} from "../../../ui/gantt/state/activeRange";

const DAY_MS = 24 * 60 * 60 * 1000;

describe("snapToDay", () => {
  it("snaps to UTC day boundaries", () => {
    const midday = Date.UTC(2026, 0, 15, 12, 30);
    expect(snapToDay(midday)).toBe(Date.UTC(2026, 0, 15));
  });
});

describe("enforceMinGap", () => {
  it("enforces scale-specific minimum gap", () => {
    const start = Date.UTC(2026, 0, 10);
    const range = { startMs: start, endMs: start + DAY_MS };
    const enforced = enforceMinGap(range, "Month");

    expect(enforced.startMs).toBe(start);
    expect(enforced.endMs - enforced.startMs).toBe(28 * DAY_MS);
  });
});

describe("clampToSchedule", () => {
  it("clamps range edges to schedule bounds", () => {
    const scheduleStart = Date.UTC(2026, 0, 1);
    const scheduleEnd = Date.UTC(2026, 0, 31);
    const range = {
      startMs: Date.UTC(2025, 11, 20),
      endMs: Date.UTC(2026, 1, 10),
    };

    const clamped = clampToSchedule(range, scheduleStart, scheduleEnd);
    expect(clamped.startMs).toBe(scheduleStart);
    expect(clamped.endMs).toBe(scheduleEnd);
  });
});

describe("validateRange", () => {
  const scheduleStart = Date.UTC(2026, 0, 1);
  const scheduleEnd = Date.UTC(2026, 0, 31);

  it("returns message when one side is missing", () => {
    expect(validateRange(null, scheduleEnd, scheduleStart, scheduleEnd)).toEqual({
      ok: false,
      message: "Select both start and end dates.",
    });
  });

  it("returns message when range is shorter than one day", () => {
    const start = Date.UTC(2026, 0, 10, 10);
    const end = Date.UTC(2026, 0, 11, 8);

    expect(validateRange(start, end, scheduleStart, scheduleEnd)).toEqual({
      ok: false,
      message: "Start must be at least 1 day before End.",
    });
  });

  it("returns message when range is outside schedule bounds", () => {
    expect(
      validateRange(
        Date.UTC(2025, 11, 30),
        Date.UTC(2026, 0, 5),
        scheduleStart,
        scheduleEnd,
      ),
    ).toEqual({
      ok: false,
      message: "Range must stay within schedule bounds.",
    });
  });

  it("returns ok for a valid range", () => {
    expect(
      validateRange(
        Date.UTC(2026, 0, 10),
        Date.UTC(2026, 0, 15),
        scheduleStart,
        scheduleEnd,
      ),
    ).toEqual({ ok: true, message: "" });
  });
});
