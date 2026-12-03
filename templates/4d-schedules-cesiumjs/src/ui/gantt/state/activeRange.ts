import { minGapDays, type Timescale } from "./timescale";

const DAY_MS = 24 * 60 * 60 * 1000;

export type ActiveRange = {
  startMs: number;
  endMs: number;
};

export type RangeValidation = {
  ok: boolean;
  message: string;
};

export function createRange(startMs: number, endMs: number): ActiveRange {
  if (endMs <= startMs) {
    throw new Error("Range end must be greater than start");
  }

  return { startMs, endMs };
}

export function snapToDay(ms: number): number {
  return Math.floor(ms / DAY_MS) * DAY_MS;
}

export function enforceMinGap(range: ActiveRange, scale: Timescale): ActiveRange {
  const minimumSpanMs = minGapDays(scale) * DAY_MS;
  if (range.endMs - range.startMs >= minimumSpanMs) {
    return range;
  }

  return {
    startMs: range.startMs,
    endMs: range.startMs + minimumSpanMs,
  };
}

export function clampToSchedule(
  range: ActiveRange,
  scheduleStartMs: number,
  scheduleEndMs: number,
): ActiveRange {
  const clampedStart = clamp(range.startMs, scheduleStartMs, scheduleEndMs);
  const clampedEnd = clamp(range.endMs, scheduleStartMs, scheduleEndMs);

  if (clampedEnd >= clampedStart + DAY_MS) {
    return {
      startMs: clampedStart,
      endMs: clampedEnd,
    };
  }

  if (clampedStart + DAY_MS <= scheduleEndMs) {
    return {
      startMs: clampedStart,
      endMs: clampedStart + DAY_MS,
    };
  }

  return {
    startMs: Math.max(scheduleStartMs, scheduleEndMs - DAY_MS),
    endMs: scheduleEndMs,
  };
}

export function validateRange(
  startMs: number | null,
  endMs: number | null,
  scheduleStartMs: number,
  scheduleEndMs: number,
): RangeValidation {
  if (startMs == null || endMs == null) {
    return { ok: false, message: "Select both start and end dates." };
  }

  if (endMs - startMs < DAY_MS) {
    return { ok: false, message: "Start must be at least 1 day before End." };
  }

  if (startMs < scheduleStartMs || endMs > scheduleEndMs) {
    return { ok: false, message: "Range must stay within schedule bounds." };
  }

  return { ok: true, message: "" };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
