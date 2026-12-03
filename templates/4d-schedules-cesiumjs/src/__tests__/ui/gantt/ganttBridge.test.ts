import { describe, expect, it } from "vitest";

import {
  daysBetween,
  durationLabel,
  formatDate,
  formatDateTime,
  speedLabel,
} from "../../../ui/gantt/ganttBridge";

const START_MS = Date.UTC(2026, 0, 5, 12, 0, 0);

describe("formatDate", () => {
  it("formats as YYYY-MM-DD", () => {
    expect(formatDate(START_MS)).toBe("2026-01-05");
  });
});

describe("formatDateTime", () => {
  it("formats as YYYY-MM-DD HH:mm", () => {
    expect(formatDateTime(START_MS)).toBe("2026-01-05 12:00");
  });
});

describe("daysBetween", () => {
  it("returns absolute day delta", () => {
    const endMs = Date.UTC(2026, 0, 9, 12, 0, 0);
    expect(daysBetween(START_MS, endMs)).toBe(4);
    expect(daysBetween(endMs, START_MS)).toBe(4);
  });
});

describe("durationLabel", () => {
  it("returns milestone label when flagged", () => {
    expect(durationLabel(START_MS, START_MS, true)).toBe("Milestone");
  });

  it("returns less-than-a-day for same-day ranges", () => {
    const endMs = START_MS + 1000 * 60 * 60 * 6;
    expect(durationLabel(START_MS, endMs, false)).toBe("<1 day");
  });

  it("returns N days for multi-day ranges", () => {
    const endMs = Date.UTC(2026, 0, 8, 12, 0, 0);
    expect(durationLabel(START_MS, endMs, false)).toBe("3 days");
  });

  it("returns 1 day singular label", () => {
    const endMs = Date.UTC(2026, 0, 6, 12, 0, 0);
    expect(durationLabel(START_MS, endMs, false)).toBe("1 day");
  });
});

describe("speedLabel", () => {
  it("formats with one decimal place", () => {
    expect(speedLabel(1)).toBe("1.0 d/s");
    expect(speedLabel(0.34)).toBe("0.3 d/s");
    expect(speedLabel(12.99)).toBe("13.0 d/s");
  });
});
