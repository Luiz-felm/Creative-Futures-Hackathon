import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, forwardRef } from "react";
import Box from "@mui/material/Box";
import LinearProgress from "@mui/material/LinearProgress";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import { Root } from "@stratakit/mui";

import {
  COLOR_SCHEME,
  DEFAULT_SPEED_DAYS_PER_SECOND,
  type GanttModel,
  type GanttUiCallbacks,
  type GanttUiHandle,
  type Timescale,
} from "../ganttUiTypes";
import { TIMESCALES, autoZoom } from "./state/timescale";
import { expandAncestors, flatVisibleList, toggleExpand } from "./state/ganttModel";
import { clampToBounds, fitAll, fitRange } from "./state/timelineViewport";
import type { Viewport } from "./state/timelineViewport";
import { GanttToolbar } from "./GanttToolbar";
import { TaskListPane } from "./TaskListPane";
import { TimelineHeader } from "./TimelineHeader";
import { TimelinePane } from "./TimelinePane";
import { StatusBar } from "./StatusBar";
import { Splitter } from "./Splitter";
import { HoverCard } from "./HoverCard";

interface GanttPanelProps {
  callbacks: GanttUiCallbacks;
}

const GANTT_PANEL_HEIGHT = 456;
const LIST_DEFAULT_WIDTH = 280;
const TIMELINE_HEADER_H = 40;

type UiState = {
  model: GanttModel | null;
  panelVisible: boolean;
  playing: boolean;
  loop: boolean;
  speedDaysPerSec: number;
  playheadMs: number;
  activeRange: { startMs: number; endMs: number } | null;
  selectedTaskId: string | null;
  inspect: boolean;
  status: string;
  highlightedCount: number;
  timescale: Timescale;
  controlsEnabled: boolean;
  progressVisible: boolean;
  progressFraction: number;
  progressLabel: string;
  closePopoversToken: number;
};

const INITIAL_STATE: UiState = {
  model: null,
  panelVisible: false,
  playing: false,
  loop: false,
  speedDaysPerSec: DEFAULT_SPEED_DAYS_PER_SECOND,
  playheadMs: Date.now(),
  activeRange: null,
  selectedTaskId: null,
  inspect: false,
  status: "Loading schedule...",
  highlightedCount: 0,
  timescale: TIMESCALES[2], // "Month" default
  controlsEnabled: false,
  progressVisible: false,
  progressFraction: 0,
  progressLabel: "Extracting elements...",
  closePopoversToken: 0,
};

export const GanttPanel = forwardRef<GanttUiHandle, GanttPanelProps>(function GanttPanel(
  props,
  ref,
) {
  const { callbacks } = props;
  const [state, setState] = useState<UiState>(INITIAL_STATE);
  const [listWidth, setListWidth] = useState(LIST_DEFAULT_WIDTH);
  const [scrollTop, setScrollTop] = useState(0);
  const [hoveredTaskId, setHoveredTaskId] = useState<string | null>(null);
  const [hoverCursor, setHoverCursor] = useState({ x: 0, y: 0 });
  const listScrollRef = useRef<HTMLDivElement>(null);
  const timelineScrollRef = useRef<HTMLDivElement>(null);
  const timelineBoxRef = useRef<HTMLDivElement>(null);
  const lastModelRef = useRef<GanttModel | null>(null);
  const [viewport, setViewport] = useState<Viewport>(() => {
    const now = Date.now();
    return { vpStartMs: now - 30 * 86400000, vpEndMs: now + 30 * 86400000, pixelWidth: 800 };
  });

  function patch(partial: Partial<UiState>): void {
    setState((prev) => ({ ...prev, ...partial }));
  }

  useImperativeHandle(ref, () => ({
    setScheduleModel: (model) => patch({ model }),
    setPanelVisible: (visible) => patch({ panelVisible: visible }),
    setPlayhead: (ms) => patch({ playheadMs: ms }),
    setPlaying: (playing) => patch({ playing }),
    setSpeed: (daysPerSec) => patch({ speedDaysPerSec: daysPerSec }),
    setLoop: (loop) => patch({ loop }),
    setActiveRange: (startMs, endMs) => patch({ activeRange: { startMs, endMs } }),
    setTimescale: (timescale) => patch({ timescale }),
    setSelectedTask: (taskId) => {
      setState((prev) => {
        if (!prev.model || !taskId) {
          return { ...prev, selectedTaskId: taskId };
        }

        return {
          ...prev,
          model: expandAncestors(prev.model, taskId),
          selectedTaskId: taskId,
        };
      });
    },
    setHighlightCount: (count) => patch({ highlightedCount: count }),
    setInspect: (active) => patch({ inspect: active }),
    setStatus: (text) => patch({ status: text }),
    setControlsEnabled: (enabled) => patch({ controlsEnabled: enabled }),
    showProgress: (visible) => patch({ progressVisible: visible }),
    setProgress: (fraction0to1) => patch({ progressFraction: Math.max(0, Math.min(1, fraction0to1)) }),
    setProgressLabel: (label) => patch({ progressLabel: label }),
    unmount: () => { /* handled by mountGanttUI root.unmount() */ },
  }), []);

  // Derive the flat visible node list from the current model
  const visibleNodes = useMemo(
    () => (state.model ? flatVisibleList(state.model) : []),
    [state.model],
  );

  useEffect(() => {
    const timelineWidth = Math.max(400, timelineBoxRef.current?.clientWidth ?? viewport.pixelWidth);

    if (!state.model) {
      setViewport((prev) => ({ ...prev, pixelWidth: timelineWidth }));
      lastModelRef.current = null;
      return;
    }

    if (lastModelRef.current !== state.model) {
      setViewport(fitAll(state.model.scheduleStartMs, state.model.scheduleEndMs, timelineWidth));
      lastModelRef.current = state.model;
      return;
    }

    setViewport((prev) => ({ ...prev, pixelWidth: timelineWidth }));
  }, [listWidth, state.model, viewport.pixelWidth]);

  useEffect(() => {
    if (!state.selectedTaskId) {
      return;
    }

    const row = document.getElementById(`gantt-row-${state.selectedTaskId}`);
    const bar = document.getElementById(`gantt-bar-${state.selectedTaskId}`);

    row?.scrollIntoView({ block: "nearest", inline: "nearest" });
    bar?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [state.selectedTaskId]);

  // Active range fallback: full schedule bounds
  const activeRange = state.activeRange ?? (state.model
    ? { startMs: state.model.scheduleStartMs, endMs: state.model.scheduleEndMs }
    : { startMs: viewport.vpStartMs, endMs: viewport.vpEndMs });

  // Scroll sync: list scrolls → sync timeline; timeline scrolls → sync list
  const syncingFromList = useRef(false);
  const syncingFromTimeline = useRef(false);

  const handleListScroll = useCallback((top: number) => {
    setScrollTop(top);
    if (!syncingFromTimeline.current && timelineScrollRef.current) {
      syncingFromList.current = true;
      timelineScrollRef.current.scrollTop = top;
      syncingFromList.current = false;
    }
  }, []);

  const handleTimelineScroll = useCallback((top: number) => {
    setScrollTop(top);
    if (!syncingFromList.current && listScrollRef.current) {
      syncingFromTimeline.current = true;
      listScrollRef.current.scrollTop = top;
      syncingFromTimeline.current = false;
    }
  }, []);

  // Selection: update model expand + call back to shell
  const handleSelectTask = useCallback(
    (taskId: string) => {
      const newId = taskId === state.selectedTaskId ? null : taskId;
      patch({ selectedTaskId: newId });
      callbacks.onSelectTask(newId);
    },
    [state.selectedTaskId, callbacks],
  );

  const handleToggleExpand = useCallback(
    (taskId: string) => {
      if (!state.model) return;
      const next = toggleExpand(state.model, taskId);
      patch({ model: next });
      callbacks.onToggleExpand(taskId);
    },
    [state.model, callbacks],
  );

  const handleSetSpeed = useCallback((next: number) => {
    const clamped = Math.max(0.1, next);
    patch({ speedDaysPerSec: clamped });
    callbacks.onSetSpeed(clamped);
  }, [callbacks]);

  const handleToggleLoop = useCallback((next: boolean) => {
    patch({ loop: next });
    callbacks.onToggleLoop(next);
  }, [callbacks]);

  const handleSetActiveRange = useCallback((startMs: number, endMs: number) => {
    patch({ activeRange: { startMs, endMs } });
    callbacks.onSetActiveRange(startMs, endMs);
  }, [callbacks]);

  const handleViewportChange = useCallback((next: Viewport) => {
    setViewport(next);
  }, []);

  const handleFitAllView = useCallback(() => {
    if (!state.model) {
      return;
    }

    const width = Math.max(400, timelineBoxRef.current?.clientWidth ?? viewport.pixelWidth);
    setViewport(fitAll(state.model.scheduleStartMs, state.model.scheduleEndMs, width));
    callbacks.onFitAll();
  }, [callbacks, state.model, viewport.pixelWidth]);

  const handleFocusRangeView = useCallback(() => {
    const width = Math.max(400, timelineBoxRef.current?.clientWidth ?? viewport.pixelWidth);
    setViewport(fitRange(activeRange.startMs, activeRange.endMs, width));
    callbacks.onFocusTimeline();
  }, [activeRange.endMs, activeRange.startMs, callbacks, viewport.pixelWidth]);

  const handleSetTimescale = useCallback((scale: Timescale) => {
    patch({ timescale: scale });
    callbacks.onSetTimescale(scale);

    if (!state.model) {
      return;
    }

    setViewport((prev) => {
      const next = autoZoom(prev, scale);
      return clampToBounds(next, state.model!.scheduleStartMs, state.model!.scheduleEndMs);
    });
  }, [callbacks, state.model]);

  const handleHoverTask = useCallback((taskId: string, e: React.MouseEvent) => {
    setHoveredTaskId(taskId);
    setHoverCursor({ x: e.clientX, y: e.clientY });
  }, []);

  const handleHoverLeave = useCallback(() => {
    setHoveredTaskId(null);
  }, []);

  useEffect(() => {
    if (!state.panelVisible) {
      return;
    }

    const isTypingTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) {
        return false;
      }

      if (target.isContentEditable) {
        return true;
      }

      const tagName = target.tagName;
      return tagName === "INPUT" || tagName === "TEXTAREA" || tagName === "SELECT";
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) {
        return;
      }

      if (event.key === "Escape") {
        event.preventDefault();
        patch({ closePopoversToken: state.closePopoversToken + 1 });
        return;
      }

      if (!state.controlsEnabled) {
        return;
      }

      if (event.code === "Space") {
        event.preventDefault();
        callbacks.onPlayPause();
        return;
      }

      if (event.key.toLowerCase() === "f") {
        event.preventDefault();
        if (event.shiftKey) {
          handleFitAllView();
        } else {
          handleFocusRangeView();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [
    callbacks,
    handleFitAllView,
    handleFocusRangeView,
    state.closePopoversToken,
    state.controlsEnabled,
    state.panelVisible,
  ]);

  if (!state.panelVisible) return null;

  const schedule = state.model;

  return (
    <Root colorScheme={COLOR_SCHEME}>
      <Box
        sx={{
          position: "fixed",
          inset: 0,
          pointerEvents: "none",
          zIndex: 900,
        }}
      >
        <Paper
          component="section"
          elevation={8}
          aria-label="Gantt panel"
          sx={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            height: GANTT_PANEL_HEIGHT,
            pointerEvents: "auto",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            borderTop: 1,
            borderColor: "divider",
          }}
        >
          {/* ── Toolbar ── */}
          <GanttToolbar
            scheduleStartMs={schedule?.scheduleStartMs ?? viewport.vpStartMs}
            scheduleEndMs={schedule?.scheduleEndMs ?? viewport.vpEndMs}
            activeRangeStart={activeRange.startMs}
            activeRangeEnd={activeRange.endMs}
            isPlaying={state.playing}
            loop={state.loop}
            speedDaysPerSec={state.speedDaysPerSec}
            timescale={state.timescale}
            controlsEnabled={state.controlsEnabled}
            inspectActive={state.inspect}
            highlightedCount={state.highlightedCount}
            closePopoversToken={state.closePopoversToken}
            onPlayPause={callbacks.onPlayPause}
            onStop={callbacks.onStop}
            onGoToStart={callbacks.onGoToStart}
            onGoToEnd={callbacks.onGoToEnd}
            onToggleLoop={handleToggleLoop}
            onSetSpeed={handleSetSpeed}
            onSetTimescale={handleSetTimescale}
            onFitAll={handleFitAllView}
            onFocusRange={handleFocusRangeView}
            onToggleInspect={callbacks.onToggleInspect}
            onSetActiveRange={handleSetActiveRange}
            onResetRange={callbacks.onResetRange}
          />

          {/* ── Split view ── */}
          <Box sx={{ flex: 1, display: "flex", flexDirection: "row", overflow: "hidden", minHeight: 0, bgcolor: "background.default" }}>
            {/* Task list */}
            <Box sx={{ width: listWidth, minWidth: listWidth, maxWidth: listWidth, display: "flex", flexDirection: "column", overflow: "hidden", borderRight: 1, borderColor: "divider", bgcolor: "background.paper" }}>
              <TaskListPane
                visibleNodes={visibleNodes}
                selectedTaskId={state.selectedTaskId}
                scrollRef={listScrollRef}
                onSelectTask={handleSelectTask}
                onToggleExpand={handleToggleExpand}
                onRowMouseEnter={handleHoverTask}
                onRowMouseLeave={handleHoverLeave}
                onScroll={handleListScroll}
              />
            </Box>

            {/* Splitter */}
            <Splitter listWidth={listWidth} onWidthChange={setListWidth} />

            {/* Timeline area */}
            <Box
              ref={timelineBoxRef}
              sx={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", minWidth: 0 }}
            >
              <TimelineHeader
                viewport={viewport}
                timescale={state.timescale}
                activeRangeStartMs={activeRange.startMs}
                activeRangeEndMs={activeRange.endMs}
                scheduleStartMs={schedule?.scheduleStartMs ?? viewport.vpStartMs}
                scheduleEndMs={schedule?.scheduleEndMs ?? viewport.vpEndMs}
                onSetActiveRange={handleSetActiveRange}
                height={TIMELINE_HEADER_H}
              />
              <TimelinePane
                viewport={viewport}
                visibleNodes={visibleNodes}
                playheadMs={state.playheadMs}
                activeRangeStartMs={activeRange.startMs}
                activeRangeEndMs={activeRange.endMs}
                scheduleStartMs={schedule?.scheduleStartMs ?? viewport.vpStartMs}
                scheduleEndMs={schedule?.scheduleEndMs ?? viewport.vpEndMs}
                selectedTaskId={state.selectedTaskId}
                scrollTop={scrollTop}
                scrollRef={timelineScrollRef}
                onSelectTask={handleSelectTask}
                onSeekDate={callbacks.onSeekDate}
                onViewportChange={handleViewportChange}
                onBarMouseEnter={handleHoverTask}
                onBarMouseLeave={handleHoverLeave}
                onScroll={handleTimelineScroll}
                containerHeight={GANTT_PANEL_HEIGHT}
              />
            </Box>
          </Box>

          <HoverCard
            node={hoveredTaskId ? (state.model?.byTaskId.get(hoveredTaskId) ?? null) : null}
            cursorX={hoverCursor.x}
            cursorY={hoverCursor.y}
          />

          {/* ── Status bar ── */}
          <StatusBar
            taskCount={schedule?.taskCount ?? 0}
            scheduleStartMs={schedule?.scheduleStartMs ?? Date.now()}
            scheduleEndMs={schedule?.scheduleEndMs ?? Date.now()}
            playheadMs={state.playheadMs}
          />

          {/* ── Extraction progress (retained from feature 008) ── */}
          {state.progressVisible ? (
            <Box sx={{ px: 2, pb: 1 }}>
              <Typography variant="caption" color="text.secondary" aria-live="polite">
                {state.progressLabel}
              </Typography>
              <LinearProgress
                variant="determinate"
                value={state.progressFraction * 100}
                aria-label="Element extraction progress"
                sx={{ mt: 0.5 }}
              />
            </Box>
          ) : null}
        </Paper>
      </Box>
    </Root>
  );
});
