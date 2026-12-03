import { dateToX, type Viewport } from "./timelineViewport";
import { minorOf, type Timescale } from "./timescale";

const DAY_MS = 24 * 60 * 60 * 1000;

export type HeaderLabel = {
  dateMs: number;
  x: number;
  label: string;
  kind: "major" | "minor";
};

function startOfDay(ms: number): number {
  const date = new Date(ms);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

function startOfWeekMonday(ms: number): number {
  const day = startOfDay(ms);
  const date = new Date(day);
  const dow = date.getUTCDay();
  const mondayOffset = (dow + 6) % 7;
  return day - mondayOffset * DAY_MS;
}

function startOfMonth(ms: number): number {
  const date = new Date(ms);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
}

function startOfQuarter(ms: number): number {
  const date = new Date(ms);
  const month = date.getUTCMonth();
  const qStart = month - (month % 3);
  return Date.UTC(date.getUTCFullYear(), qStart, 1);
}

function startOfYear(ms: number): number {
  const date = new Date(ms);
  return Date.UTC(date.getUTCFullYear(), 0, 1);
}

function addByScale(ms: number, scale: Timescale): number {
  const date = new Date(ms);
  if (scale === "Day") return ms + DAY_MS;
  if (scale === "Week") return ms + 7 * DAY_MS;
  if (scale === "Month") return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
  if (scale === "Quarter") return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 3, 1);
  return Date.UTC(date.getUTCFullYear() + 1, 0, 1);
}

function snap(ms: number, scale: Timescale): number {
  if (scale === "Day") return startOfDay(ms);
  if (scale === "Week") return startOfWeekMonday(ms);
  if (scale === "Month") return startOfMonth(ms);
  if (scale === "Quarter") return startOfQuarter(ms);
  return startOfYear(ms);
}

export function minorScale(scale: Timescale): Timescale {
  return minorOf(scale);
}

export function gridDates(vp: Viewport, scale: Timescale): number[] {
  const out: number[] = [];
  let cursor = addByScale(snap(vp.vpStartMs, scale), scale);
  while (cursor <= vp.vpEndMs) {
    out.push(cursor);
    cursor = addByScale(cursor, scale);
  }
  return out;
}

export function labelFor(ms: number, scale: Timescale): string {
  const date = new Date(ms);
  const year = date.getUTCFullYear();
  const monthName = date.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
  const day = date.getUTCDate();

  if (scale === "Year") return String(year);
  if (scale === "Quarter") return `Q${Math.floor(date.getUTCMonth() / 3) + 1} ${year}`;
  if (scale === "Month") return `${monthName} ${year}`;
  return `${monthName} ${day}`;
}

export function computeHeaderLabels(vp: Viewport, scale: Timescale): HeaderLabel[] {
  const dates = gridDates(vp, scale);
  const labels: HeaderLabel[] = [];
  let lastRightEdge = -Infinity;

  for (const dateMs of dates) {
    const x = dateToX(vp, dateMs);
    const label = labelFor(dateMs, scale);
    const estimatedWidth = label.length * 6;
    const left = x - estimatedWidth / 2;
    const right = x + estimatedWidth / 2;

    if (left <= lastRightEdge + 4) {
      continue;
    }

    labels.push({
      dateMs,
      x,
      label,
      kind: "major",
    });
    lastRightEdge = right;
  }

  return labels;
}
