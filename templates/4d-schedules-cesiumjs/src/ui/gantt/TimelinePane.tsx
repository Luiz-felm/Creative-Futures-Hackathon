import { useCallback } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";

import { GANTT_COLORS } from "./ganttTheme";
import { colorTokenForAction, type TaskTreeNode } from "./state/ganttModel";
import {
  clampToBounds,
  dateToX,
  pan,
  xToDate,
  zoomAt,
  type Viewport,
} from "./state/timelineViewport";

export const ROW_HEIGHT = 28;
export const BAR_HEIGHT = 16;
export const SUMMARY_HEIGHT = 8;
export const HEADER_HEIGHT = 40;

const PLAYHEAD_COLOR = GANTT_COLORS.playhead;
const SELECTION_BG = GANTT_COLORS.selection;
const MILESTONE_COLOR = GANTT_COLORS.maintain;

interface TimelinePaneProps {
  viewport: Viewport;
  visibleNodes: TaskTreeNode[];
  playheadMs: number;
  activeRangeStartMs: number;
  activeRangeEndMs: number;
  scheduleStartMs: number;
  scheduleEndMs: number;
  selectedTaskId: string | null;
  scrollTop: number;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  onSelectTask: (taskId: string) => void;
  onSeekDate: (ms: number) => void;
  onViewportChange: (next: Viewport) => void;
  onBarMouseEnter?: (taskId: string, e: React.MouseEvent) => void;
  onBarMouseLeave?: () => void;
  onScroll?: (scrollTop: number) => void;
  containerHeight: number;
}

export function TimelinePane({
  viewport,
  visibleNodes,
  playheadMs,
  activeRangeStartMs,
  activeRangeEndMs,
  scheduleStartMs,
  scheduleEndMs,
  selectedTaskId,
  scrollTop,
  scrollRef,
  onSelectTask,
  onSeekDate,
  onViewportChange,
  onBarMouseEnter,
  onBarMouseLeave,
  onScroll,
  containerHeight,
}: TimelinePaneProps) {
  const handleScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      onScroll?.((e.target as HTMLDivElement).scrollTop);
    },
    [onScroll],
  );

  const contentHeight = Math.max(visibleNodes.length * ROW_HEIGHT, containerHeight - HEADER_HEIGHT - 24);
  const overscanRows = 10;
  const viewportRows = Math.max(1, Math.ceil((containerHeight - HEADER_HEIGHT) / ROW_HEIGHT));
  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - overscanRows);
  const endIndex = Math.min(visibleNodes.length, startIndex + viewportRows + overscanRows * 2);
  const visibleWindow = visibleNodes.slice(startIndex, endIndex);

  const playheadX = dateToX(viewport, playheadMs);

  const seekFromClientX = useCallback((clientX: number) => {
    if (!scrollRef.current) return;
    const rect = scrollRef.current.getBoundingClientRect();
    const localX = Math.max(0, Math.min(viewport.pixelWidth, clientX - rect.left));
    const unclamped = viewport.vpStartMs + (localX / viewport.pixelWidth) * (viewport.vpEndMs - viewport.vpStartMs);
    const clamped = Math.max(activeRangeStartMs, Math.min(activeRangeEndMs, unclamped));
    onSeekDate(clamped);
  }, [scrollRef, viewport, activeRangeStartMs, activeRangeEndMs, onSeekDate]);

  const onPlayheadMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    seekFromClientX(e.clientX);

    const handleMove = (ev: MouseEvent) => seekFromClientX(ev.clientX);
    const handleUp = () => {
      window.removeEventListener("mousemove", handleMove);
      window.removeEventListener("mouseup", handleUp);
    };

    window.addEventListener("mousemove", handleMove);
    window.addEventListener("mouseup", handleUp);
  }, [seekFromClientX]);

  const handleWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    if (!scrollRef.current) {
      return;
    }

    e.preventDefault();
    const rect = scrollRef.current.getBoundingClientRect();
    const localX = Math.max(0, Math.min(viewport.pixelWidth, e.clientX - rect.left));
    const centerMs = xToDate(viewport, localX);
    const factor = e.deltaY > 0 ? 1.1 : 0.9;
    const next = clampToBounds(
      zoomAt(viewport, centerMs, factor),
      scheduleStartMs,
      scheduleEndMs,
    );
    onViewportChange(next);
  }, [onViewportChange, scheduleEndMs, scheduleStartMs, scrollRef, viewport]);

  const handlePanMouseDown = useCallback((e: React.MouseEvent) => {
    if (e.button !== 0) {
      return;
    }

    const target = e.target as HTMLElement;
    if (target.closest('[role="button"], [role="slider"], button, input, select, textarea')) {
      return;
    }

    e.preventDefault();
    const startX = e.clientX;
    const startViewport = viewport;

    const handleMove = (ev: MouseEvent) => {
      const deltaX = ev.clientX - startX;
      const dayMs = 24 * 60 * 60 * 1000;
      const currentPixelsPerDay = viewport.pixelWidth / ((startViewport.vpEndMs - startViewport.vpStartMs) / dayMs);
      if (currentPixelsPerDay <= 0) {
        return;
      }

      const deltaDays = -deltaX / currentPixelsPerDay;
      const next = clampToBounds(
        pan(startViewport, deltaDays),
        scheduleStartMs,
        scheduleEndMs,
      );
      onViewportChange(next);
    };

    const handleUp = () => {
      window.removeEventListener("mousemove", handleMove);
      window.removeEventListener("mouseup", handleUp);
    };

    window.addEventListener("mousemove", handleMove);
    window.addEventListener("mouseup", handleUp);
  }, [onViewportChange, scheduleEndMs, scheduleStartMs, viewport]);

  return (
    <Box sx={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", position: "relative" }}>
      {/* Scroll area */}
      <Box
        ref={scrollRef}
        onScroll={handleScroll}
        onWheel={handleWheel}
        sx={{
          flex: 1,
          overflowY: "auto",
          overflowX: "hidden",
          position: "relative",
          "&::-webkit-scrollbar": { width: 10, height: 10 },
          "&::-webkit-scrollbar-thumb": { bgcolor: "action.disabled", borderRadius: 5 },
        }}
      >
        {/* Canvas */}
        <Box
          onMouseDown={handlePanMouseDown}
          sx={{ position: "relative", height: contentHeight, minWidth: "100%", cursor: "grab", bgcolor: "background.default" }}
        >
          {/* Task bars / milestones */}
          {visibleWindow.map((node, i) => {
            const rowTop = (startIndex + i) * ROW_HEIGHT;
            const isSelected = node.taskId === selectedTaskId;

            if (node.isMilestone) {
              const x = dateToX(viewport, node.effectiveStartMs);
              return (
                <Box
                  key={node.taskId}
                  id={`gantt-bar-${node.taskId}`}
                  role="button"
                  aria-label={node.name}
                  aria-pressed={isSelected}
                  tabIndex={0}
                  onClick={(e) => { e.stopPropagation(); onSelectTask(node.taskId); }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectTask(node.taskId);
                    }
                  }}
                  onMouseEnter={onBarMouseEnter ? (e) => onBarMouseEnter(node.taskId, e) : undefined}
                  onMouseLeave={onBarMouseLeave}
                  sx={{
                    position: "absolute",
                    left: x - 6,
                    top: rowTop + 6,
                    width: 12,
                    height: 12,
                    transform: "rotate(45deg)",
                    bgcolor: isSelected ? SELECTION_BG : MILESTONE_COLOR,
                    borderWidth: isSelected ? 1 : 0,
                    borderStyle: "solid",
                    borderColor: "warning.main",
                    cursor: "pointer",
                    zIndex: 2,
                    "&:focus-visible": { outline: 2, outlineColor: "primary.main" },
                  }}
                />
              );
            }

            const x1 = dateToX(viewport, node.effectiveStartMs);
            const x2 = dateToX(viewport, node.effectiveFinishMs);
            const barW = Math.max(2, x2 - x1);
            const barToken = colorTokenForAction(node.action);

            const barTop = node.isSummary ? rowTop + (ROW_HEIGHT - SUMMARY_HEIGHT) / 2 : rowTop + (ROW_HEIGHT - BAR_HEIGHT) / 2;
            const barH = node.isSummary ? SUMMARY_HEIGHT : BAR_HEIGHT;

            return (
              <Box
                key={node.taskId}
                id={`gantt-bar-${node.taskId}`}
                role="button"
                aria-label={node.name}
                aria-pressed={isSelected}
                tabIndex={0}
                onClick={(e) => { e.stopPropagation(); onSelectTask(node.taskId); }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectTask(node.taskId);
                  }
                }}
                onMouseEnter={onBarMouseEnter ? (e) => onBarMouseEnter(node.taskId, e) : undefined}
                onMouseLeave={onBarMouseLeave}
                sx={{
                  position: "absolute",
                  left: x1,
                  width: barW,
                  top: barTop,
                  height: barH,
                  bgcolor: isSelected ? SELECTION_BG : barToken,
                  borderWidth: isSelected ? 1 : 0,
                  borderStyle: "solid",
                  borderColor: barToken,
                  borderRadius: node.isSummary ? 0 : 0.5,
                  overflow: "hidden",
                  cursor: "pointer",
                  zIndex: 1,
                  "&:focus-visible": { outline: 2, outlineColor: "primary.main" },
                }}
              >
                {!node.isSummary && barW > 30 ? (
                  <Typography
                    variant="caption"
                    noWrap
                    sx={{
                      display: "block",
                      px: 0.25,
                      fontSize: 9,
                      lineHeight: `${barH}px`,
                      color: "text.primary",
                      pointerEvents: "none",
                      userSelect: "none",
                    }}
                  >
                    {node.name}
                  </Typography>
                ) : null}
              </Box>
            );
          })}

          {/* Playhead line */}
          {playheadX >= 0 && playheadX <= viewport.pixelWidth ? (
            <Box
              aria-hidden="true"
              sx={{
                position: "absolute",
                left: playheadX,
                top: 0,
                bottom: 0,
                width: 2,
                bgcolor: PLAYHEAD_COLOR,
                zIndex: 10,
                pointerEvents: "none",
              }}
            >
              {/* knob */}
              <Box
                sx={{
                  position: "absolute",
                  top: -4,
                  left: -4,
                  width: 10,
                  height: 10,
                  borderRadius: "50%",
                  bgcolor: PLAYHEAD_COLOR,
                }}
              />
            </Box>
          ) : null}

          {/* Playhead drag hit-area */}
          {playheadX >= 0 && playheadX <= viewport.pixelWidth ? (
            <Box
              role="slider"
              aria-label="Schedule playhead"
              aria-valuemin={activeRangeStartMs}
              aria-valuemax={activeRangeEndMs}
              aria-valuenow={Math.round(playheadMs)}
              tabIndex={0}
              onMouseDown={onPlayheadMouseDown}
              onKeyDown={(e) => {
                const oneDay = 24 * 60 * 60 * 1000;
                if (e.key === "ArrowLeft") {
                  e.preventDefault();
                  onSeekDate(Math.max(activeRangeStartMs, playheadMs - oneDay));
                } else if (e.key === "ArrowRight") {
                  e.preventDefault();
                  onSeekDate(Math.min(activeRangeEndMs, playheadMs + oneDay));
                }
              }}
              sx={{
                position: "absolute",
                left: playheadX - 6,
                top: 0,
                bottom: 0,
                width: 12,
                cursor: "ew-resize",
                backgroundColor: "transparent",
                zIndex: 11,
              }}
            />
          ) : null}
        </Box>
      </Box>
    </Box>
  );
}
