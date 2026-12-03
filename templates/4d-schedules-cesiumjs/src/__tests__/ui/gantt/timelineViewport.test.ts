import { describe, expect, it } from "vitest";

import {
  DAY_MS,
  clampToBounds,
  createViewport,
  dateToX,
  fitAll,
  fitRange,
  pan,
  xToDate,
  zoomAt,
} from "../../../ui/gantt/state/timelineViewport";

const scheduleStartMs = Date.UTC(2026, 0, 1);
const scheduleEndMs = Date.UTC(2026, 0, 11);

describe("date/x mapping", () => {
  it("round-trips dateToX/xToDate", () => {
    const vp = createViewport(scheduleStartMs, scheduleEndMs, 1000);
    const source = Date.UTC(2026, 0, 4);
    const x = dateToX(vp, source);
    expect(x).toBe(300);
    expect(xToDate(vp, x)).toBe(source);
  });
});

describe("zoomAt", () => {
  it("keeps the zoom center stationary", () => {
    const vp = createViewport(scheduleStartMs, scheduleEndMs, 1000);
    const center = Date.UTC(2026, 0, 6);
    const centerX = dateToX(vp, center);
    const zoomed = zoomAt(vp, center, 0.5);
    expect(dateToX(zoomed, center)).toBe(centerX);
  });

  it("enforces minimum 1-day window", () => {
    const vp = createViewport(scheduleStartMs, scheduleStartMs + DAY_MS, 1000);
    const zoomed = zoomAt(vp, scheduleStartMs + DAY_MS / 2, 0.1);
    expect(zoomed.vpEndMs - zoomed.vpStartMs).toBe(DAY_MS);
  });
});

describe("pan", () => {
  it("moves the viewport by whole day deltas", () => {
    const vp = createViewport(scheduleStartMs, scheduleEndMs, 1000);
    const shifted = pan(vp, 2);
    expect(shifted.vpStartMs).toBe(scheduleStartMs + DAY_MS * 2);
    expect(shifted.vpEndMs).toBe(scheduleEndMs + DAY_MS * 2);
  });
});

describe("clampToBounds", () => {
  it("clamps to schedule with 10% padding", () => {
    const paddedStart = scheduleStartMs - DAY_MS;
    const paddedEnd = scheduleEndMs + DAY_MS;
    const wide = createViewport(scheduleStartMs - DAY_MS * 6, scheduleEndMs + DAY_MS * 6, 1000);
    const clamped = clampToBounds(wide, scheduleStartMs, scheduleEndMs, 0.1);
    expect(clamped.vpStartMs).toBe(paddedStart);
    expect(clamped.vpEndMs).toBe(paddedEnd);
  });
});

describe("fit helpers", () => {
  it("fitAll applies default 5% padding", () => {
    const fitted = fitAll(scheduleStartMs, scheduleEndMs, 1000);
    expect(fitted.vpStartMs).toBe(scheduleStartMs - DAY_MS / 2);
    expect(fitted.vpEndMs).toBe(scheduleEndMs + DAY_MS / 2);
  });

  it("fitRange applies default 5% padding", () => {
    const start = Date.UTC(2026, 0, 5);
    const end = Date.UTC(2026, 0, 9);
    const fitted = fitRange(start, end, 1000);
    expect(fitted.vpStartMs).toBe(start - DAY_MS * 0.2);
    expect(fitted.vpEndMs).toBe(end + DAY_MS * 0.2);
  });
});
