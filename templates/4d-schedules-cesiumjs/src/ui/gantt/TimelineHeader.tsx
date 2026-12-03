import { useCallback, useRef } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";

import { GANTT_COLORS } from "./ganttTheme";
import { snapToDay } from "./state/activeRange";
import { computeHeaderLabels } from "./state/gridGen";
import { minGapDays, type Timescale } from "./state/timescale";
import { dateToX } from "./state/timelineViewport";
import type { Viewport } from "./state/timelineViewport";

const DAY_MS = 24 * 60 * 60 * 1000;

interface TimelineHeaderProps {
  viewport: Viewport;
  timescale: Timescale;
  activeRangeStartMs: number;
  activeRangeEndMs: number;
  scheduleStartMs: number;
  scheduleEndMs: number;
  onSetActiveRange: (startMs: number, endMs: number) => void;
  height?: number;
}

export function TimelineHeader({
  viewport,
  timescale,
  activeRangeStartMs,
  activeRangeEndMs,
  scheduleStartMs,
  scheduleEndMs,
  onSetActiveRange,
  height = 40,
}: TimelineHeaderProps) {
  const labels = computeHeaderLabels(viewport, timescale);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const minGapMs = minGapDays(timescale) * DAY_MS;

  const applyDrag = useCallback(
    (edge: "start" | "end", clientX: number, bypassSnap: boolean) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect || viewport.pixelWidth <= 0) {
        return;
      }

      const localX = clamp(clientX - rect.left, 0, viewport.pixelWidth);
      const rawMs = viewport.vpStartMs + (localX / viewport.pixelWidth) * (viewport.vpEndMs - viewport.vpStartMs);
      const targetMs = bypassSnap ? rawMs : snapToDay(rawMs);

      if (edge === "start") {
        const nextStart = clamp(targetMs, scheduleStartMs, activeRangeEndMs - minGapMs);
        onSetActiveRange(nextStart, activeRangeEndMs);
        return;
      }

      const nextEnd = clamp(targetMs, activeRangeStartMs + minGapMs, scheduleEndMs);
      onSetActiveRange(activeRangeStartMs, nextEnd);
    },
    [
      activeRangeEndMs,
      activeRangeStartMs,
      minGapMs,
      onSetActiveRange,
      scheduleEndMs,
      scheduleStartMs,
      viewport.pixelWidth,
      viewport.vpEndMs,
      viewport.vpStartMs,
    ],
  );

  const onHandleMouseDown = useCallback(
    (edge: "start" | "end", e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();

      applyDrag(edge, e.clientX, e.shiftKey);

      const handleMove = (ev: MouseEvent) => {
        applyDrag(edge, ev.clientX, ev.shiftKey);
      };
      const handleUp = () => {
        window.removeEventListener("mousemove", handleMove);
        window.removeEventListener("mouseup", handleUp);
      };

      window.addEventListener("mousemove", handleMove);
      window.addEventListener("mouseup", handleUp);
    },
    [applyDrag],
  );

  const startX = dateToX(viewport, activeRangeStartMs);
  const endX = dateToX(viewport, activeRangeEndMs);

  return (
    <Box
      ref={containerRef}
      sx={{
        position: "relative",
        height,
        minHeight: height,
        overflow: "hidden",
        flexShrink: 0,
        borderBottom: 1,
        borderColor: "divider",
        bgcolor: "background.paper",
      }}
    >
      <Box
        role="slider"
        aria-label="Active range start"
        aria-valuemin={scheduleStartMs}
        aria-valuemax={scheduleEndMs}
        aria-valuenow={Math.round(activeRangeStartMs)}
        tabIndex={0}
        onMouseDown={(e) => onHandleMouseDown("start", e)}
        sx={{
          position: "absolute",
          left: startX - 2,
          top: 0,
          bottom: 0,
          width: 4,
          bgcolor: GANTT_COLORS.handleStart,
          cursor: "ew-resize",
          zIndex: 8,
          "&:hover": { width: 6 },
          "&:focus-visible": { outline: 2, outlineColor: "primary.main" },
        }}
      />

      <Box
        role="slider"
        aria-label="Active range end"
        aria-valuemin={scheduleStartMs}
        aria-valuemax={scheduleEndMs}
        aria-valuenow={Math.round(activeRangeEndMs)}
        tabIndex={0}
        onMouseDown={(e) => onHandleMouseDown("end", e)}
        sx={{
          position: "absolute",
          left: endX - 2,
          top: 0,
          bottom: 0,
          width: 4,
          bgcolor: GANTT_COLORS.handleEnd,
          cursor: "ew-resize",
          zIndex: 8,
          "&:hover": { width: 6 },
          "&:focus-visible": { outline: 2, outlineColor: "primary.main" },
        }}
      />

      {labels.map((lbl) => (
        <Typography
          key={lbl.dateMs}
          variant="caption"
          sx={{
            position: "absolute",
            left: lbl.x + 3,
            top: lbl.kind === "major" ? 7 : 23,
            fontSize: lbl.kind === "major" ? 10 : 9,
            color: lbl.kind === "major" ? "text.secondary" : "text.disabled",
            whiteSpace: "nowrap",
            pointerEvents: "none",
            userSelect: "none",
          }}
        >
          {lbl.label}
        </Typography>
      ))}
    </Box>
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
