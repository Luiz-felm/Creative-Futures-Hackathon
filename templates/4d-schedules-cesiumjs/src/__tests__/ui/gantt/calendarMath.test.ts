import { describe, expect, it } from "vitest";

import {
  classifyCell,
  monthGrid,
  yearSpan,
  yearsForSpan,
} from "../../../ui/gantt/state/calendarMath";

describe("monthGrid", () => {
  it("uses Monday-first offset and always yields 42 cells", () => {
    const cells = monthGrid(2026, 1);

    expect(cells).toHaveLength(42);
    expect(cells[0].ms).toBe(Date.UTC(2026, 0, 26));
    expect(cells[0].inCurrentMonth).toBe(false);
    expect(cells[6].ms).toBe(Date.UTC(2026, 1, 1));
    expect(cells[6].inCurrentMonth).toBe(true);
  });
});

describe("classifyCell", () => {
  it("classifies range and state flags", () => {
    const today = Date.UTC(2026, 1, 10);
    const schedStart = Date.UTC(2026, 1, 1);
    const schedEnd = Date.UTC(2026, 1, 28);
    const pendingStart = Date.UTC(2026, 1, 9);
    const pendingEnd = Date.UTC(2026, 1, 12);

    const adjacent = { ms: Date.UTC(2026, 0, 31), inCurrentMonth: false };
    const disabled = { ms: Date.UTC(2026, 2, 1), inCurrentMonth: false };
    const start = { ms: pendingStart, inCurrentMonth: true };
    const middle = { ms: Date.UTC(2026, 1, 10), inCurrentMonth: true };
    const end = { ms: pendingEnd, inCurrentMonth: true };

    expect(classifyCell(adjacent, pendingStart, pendingEnd, schedStart, schedEnd, today)).toContain("adjacent");
    expect(classifyCell(disabled, pendingStart, pendingEnd, schedStart, schedEnd, today)).toContain("disabled");
    expect(classifyCell(start, pendingStart, pendingEnd, schedStart, schedEnd, today)).toContain("range-start");
    expect(classifyCell(middle, pendingStart, pendingEnd, schedStart, schedEnd, today)).toContain("in-range");
    expect(classifyCell(middle, pendingStart, pendingEnd, schedStart, schedEnd, today)).toContain("today");
    expect(classifyCell(end, pendingStart, pendingEnd, schedStart, schedEnd, today)).toContain("range-end");
  });
});

describe("year drill", () => {
  it("builds a 12-year span and returns 12 years", () => {
    const [start, end] = yearSpan(2026);
    expect(start).toBe(2020);
    expect(end).toBe(2031);

    const years = yearsForSpan(2026);
    expect(years).toHaveLength(12);
    expect(years[0]).toBe(2020);
    expect(years[11]).toBe(2031);
  });
});
