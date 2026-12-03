export const TIMESCALES = ["Day", "Week", "Month", "Quarter", "Year"] as const;

export type Timescale = (typeof TIMESCALES)[number];

import { pixelsPerDay, type Viewport } from "./timelineViewport";

const DAYS_PER_MAJOR: Record<Timescale, number> = {
  Day: 1,
  Week: 7,
  Month: 30,
  Quarter: 91,
  Year: 365,
};

const MINOR_SCALE: Record<Timescale, Timescale> = {
  Day: "Day",
  Week: "Day",
  Month: "Week",
  Quarter: "Month",
  Year: "Quarter",
};

export const MIN_GAP_DAYS: Record<Timescale, number> = {
  Day: 1,
  Week: 7,
  Month: 28,
  Quarter: 90,
  Year: 365,
};

export function daysPerMajor(scale: Timescale): number {
  return DAYS_PER_MAJOR[scale];
}

export function minorOf(scale: Timescale): Timescale {
  return MINOR_SCALE[scale];
}

export function minGapDays(scale: Timescale): number {
  return MIN_GAP_DAYS[scale];
}

export function autoZoom(vp: Viewport, scale: Timescale): Viewport {
  const targetPixelsPerMajor = 80;
  const targetPixelsPerDay = targetPixelsPerMajor / daysPerMajor(scale);
  const currentPixelsPerDay = pixelsPerDay(vp);

  if (currentPixelsPerDay >= targetPixelsPerDay * 0.3 && currentPixelsPerDay <= targetPixelsPerDay * 3) {
    return vp;
  }

  const center = (vp.vpStartMs + vp.vpEndMs) / 2;
  const nextSpanDays = vp.pixelWidth / targetPixelsPerDay;
  const nextSpanMs = Math.max(24 * 60 * 60 * 1000, nextSpanDays * 24 * 60 * 60 * 1000);

  return {
    ...vp,
    vpStartMs: center - nextSpanMs / 2,
    vpEndMs: center + nextSpanMs / 2,
  };
}
