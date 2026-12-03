export const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_WINDOW_MS = DAY_MS;

export type Viewport = {
  vpStartMs: number;
  vpEndMs: number;
  pixelWidth: number;
};

export function createViewport(
  vpStartMs: number,
  vpEndMs: number,
  pixelWidth: number,
): Viewport {
  if (vpEndMs <= vpStartMs) {
    throw new Error("Viewport end must be greater than start");
  }

  return {
    vpStartMs,
    vpEndMs,
    pixelWidth,
  };
}

export function dateToX(vp: Viewport, ms: number): number {
  const ratio = (ms - vp.vpStartMs) / (vp.vpEndMs - vp.vpStartMs);
  return ratio * vp.pixelWidth;
}

export function xToDate(vp: Viewport, x: number): number {
  const ratio = x / vp.pixelWidth;
  return vp.vpStartMs + ratio * (vp.vpEndMs - vp.vpStartMs);
}

export function pixelsPerDay(vp: Viewport): number {
  return vp.pixelWidth / ((vp.vpEndMs - vp.vpStartMs) / DAY_MS);
}

export function zoomAt(vp: Viewport, centerMs: number, factor: number): Viewport {
  const span = vp.vpEndMs - vp.vpStartMs;
  const nextSpan = Math.max(MIN_WINDOW_MS, span * factor);
  const left = centerMs - vp.vpStartMs;
  const right = vp.vpEndMs - centerMs;
  const leftRatio = left / span;
  const rightRatio = right / span;

  return {
    ...vp,
    vpStartMs: centerMs - nextSpan * leftRatio,
    vpEndMs: centerMs + nextSpan * rightRatio,
  };
}

export function pan(vp: Viewport, deltaDays: number): Viewport {
  const deltaMs = deltaDays * DAY_MS;
  return {
    ...vp,
    vpStartMs: vp.vpStartMs + deltaMs,
    vpEndMs: vp.vpEndMs + deltaMs,
  };
}

export function clampToBounds(
  vp: Viewport,
  scheduleStartMs: number,
  scheduleEndMs: number,
  padPct = 0.1,
): Viewport {
  const span = scheduleEndMs - scheduleStartMs;
  const pad = span * padPct;
  const minBound = scheduleStartMs - pad;
  const maxBound = scheduleEndMs + pad;
  const vpSpan = vp.vpEndMs - vp.vpStartMs;

  if (vpSpan >= maxBound - minBound) {
    return {
      ...vp,
      vpStartMs: minBound,
      vpEndMs: maxBound,
    };
  }

  let nextStart = vp.vpStartMs;
  let nextEnd = vp.vpEndMs;

  if (nextStart < minBound) {
    const shift = minBound - nextStart;
    nextStart += shift;
    nextEnd += shift;
  }

  if (nextEnd > maxBound) {
    const shift = nextEnd - maxBound;
    nextStart -= shift;
    nextEnd -= shift;
  }

  return {
    ...vp,
    vpStartMs: nextStart,
    vpEndMs: nextEnd,
  };
}

export function fitAll(
  scheduleStartMs: number,
  scheduleEndMs: number,
  pixelWidth: number,
  padPct = 0.05,
): Viewport {
  const span = scheduleEndMs - scheduleStartMs;
  const pad = Math.round(span * padPct);
  return createViewport(scheduleStartMs - pad, scheduleEndMs + pad, pixelWidth);
}

export function fitRange(
  startMs: number,
  endMs: number,
  pixelWidth: number,
  padPct = 0.05,
): Viewport {
  const span = endMs - startMs;
  const pad = Math.round(span * padPct);
  return createViewport(startMs - pad, endMs + pad, pixelWidth);
}
