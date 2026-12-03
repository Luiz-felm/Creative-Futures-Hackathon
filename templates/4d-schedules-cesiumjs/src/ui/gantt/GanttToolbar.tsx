import { useEffect, useState, type ReactElement, type ReactNode } from "react";
import Badge from "@mui/material/Badge";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import Stack from "@mui/material/Stack";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { Icon } from "@stratakit/mui";
import GoToStartIcon from "@stratakit/icons/go-to-start.svg";
import PlayIcon from "@stratakit/icons/play.svg";
import PauseIcon from "@stratakit/icons/pause.svg";
import StopIcon from "@stratakit/icons/stop.svg";
import GoToEndIcon from "@stratakit/icons/go-to-end.svg";
import SettingsIcon from "@stratakit/icons/settings.svg";
import CalendarIcon from "@stratakit/icons/calendar.svg";
import FitAllIcon from "@stratakit/icons/window-maximize.svg";
import FocusIcon from "@stratakit/icons/snap-center.svg";
import InspectIcon from "@stratakit/icons/visibility-show.svg";

import { formatDate } from "./ganttBridge";
import { CalendarPopover } from "./CalendarPopover";
import { SettingsPopover } from "./SettingsPopover";
import { TIMESCALES, type Timescale } from "./state/timescale";

interface GanttToolbarProps {
  scheduleStartMs: number;
  scheduleEndMs: number;
  activeRangeStart: number;
  activeRangeEnd: number;
  isPlaying: boolean;
  loop: boolean;
  speedDaysPerSec: number;
  timescale: Timescale;
  controlsEnabled: boolean;
  inspectActive: boolean;
  highlightedCount: number;
  closePopoversToken: number;
  onPlayPause: () => void;
  onStop: () => void;
  onGoToStart: () => void;
  onGoToEnd: () => void;
  onToggleLoop: (next: boolean) => void;
  onSetSpeed: (next: number) => void;
  onSetTimescale: (next: Timescale) => void;
  onFitAll: () => void;
  onFocusRange: () => void;
  onToggleInspect: (next: boolean) => void;
  onSetActiveRange: (startMs: number, endMs: number) => void;
  onResetRange: () => void;
}

const TOOL_BUTTON_SX = {
  width: 30,
  height: 30,
  borderRadius: 1,
  flexShrink: 0,
};

const TOOL_GROUP_SX = {
  minHeight: 36,
  alignItems: "center",
  gap: 0.35,
  px: 0.5,
  py: 0.25,
  border: 1,
  borderColor: "divider",
  borderRadius: 1,
  bgcolor: "transparent",
  whiteSpace: "nowrap",
};

const TOOLBAR_SECTION_SX = {
  minWidth: 0,
  alignItems: "center",
  gap: 0.75,
  flexWrap: "wrap",
};

function ToolbarGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Stack direction="row" role="group" aria-label={label} sx={TOOL_GROUP_SX}>
      <Typography
        variant="caption"
        color="text.secondary"
        sx={{ fontWeight: 700, lineHeight: 1, px: 0.25, whiteSpace: "nowrap" }}
      >
        {label}
      </Typography>
      {children}
    </Stack>
  );
}

function ToolbarTooltip({ title, children }: { title: string; children: ReactElement }) {
  return (
    <Tooltip title={title} arrow enterDelay={350}>
      <Box component="span" sx={{ display: "inline-flex" }}>
        {children}
      </Box>
    </Tooltip>
  );
}

export function GanttToolbar({
  scheduleStartMs,
  scheduleEndMs,
  activeRangeStart,
  activeRangeEnd,
  isPlaying,
  loop,
  speedDaysPerSec,
  timescale,
  controlsEnabled,
  inspectActive,
  highlightedCount,
  closePopoversToken,
  onPlayPause,
  onStop,
  onGoToStart,
  onGoToEnd,
  onToggleLoop,
  onSetSpeed,
  onSetTimescale,
  onFitAll,
  onFocusRange,
  onToggleInspect,
  onSetActiveRange,
  onResetRange,
}: GanttToolbarProps) {
  const disabled = !controlsEnabled;
  const [settingsAnchor, setSettingsAnchor] = useState<HTMLElement | null>(null);
  const [calendarAnchor, setCalendarAnchor] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setSettingsAnchor(null);
    setCalendarAnchor(null);
  }, [closePopoversToken]);

  return (
    <Box
      role="toolbar"
      aria-label="Gantt playback and view controls"
      sx={{
        minHeight: 60,
        display: "grid",
        gridTemplateColumns: "minmax(0, 1fr) minmax(260px, auto)",
        alignItems: "center",
        columnGap: 1,
        rowGap: 0.75,
        px: 1.5,
        py: 0.75,
        borderBottom: 1,
        borderColor: "divider",
        bgcolor: "background.paper",
        flexShrink: 0,
        "@media (max-width: 1100px)": {
          gridTemplateColumns: "1fr",
          alignItems: "stretch",
        },
      }}
    >
      <Stack
        direction="row"
        sx={{ ...TOOLBAR_SECTION_SX, justifyContent: "flex-start" }}
      >
        <ToolbarGroup label="Playback">
          <ToolbarTooltip title="Jump to schedule start">
            <IconButton size="small" disabled={disabled} aria-label="Go to start" onClick={onGoToStart} sx={TOOL_BUTTON_SX}>
              <Icon href={GoToStartIcon} aria-hidden="true" />
            </IconButton>
          </ToolbarTooltip>
          <ToolbarTooltip title={isPlaying ? "Pause playback" : "Play schedule"}>
            <IconButton
              size="small"
              disabled={disabled}
              aria-label={isPlaying ? "Pause playback" : "Play"}
              aria-pressed={isPlaying}
              onClick={onPlayPause}
              sx={TOOL_BUTTON_SX}
            >
              <Icon href={isPlaying ? PauseIcon : PlayIcon} aria-hidden="true" />
            </IconButton>
          </ToolbarTooltip>
          <ToolbarTooltip title="Stop playback">
            <IconButton size="small" disabled={disabled} aria-label="Stop playback" onClick={onStop} sx={TOOL_BUTTON_SX}>
              <Icon href={StopIcon} aria-hidden="true" />
            </IconButton>
          </ToolbarTooltip>
          <ToolbarTooltip title="Jump to schedule end">
            <IconButton size="small" disabled={disabled} aria-label="Go to end" onClick={onGoToEnd} sx={TOOL_BUTTON_SX}>
              <Icon href={GoToEndIcon} aria-hidden="true" />
            </IconButton>
          </ToolbarTooltip>
        </ToolbarGroup>

        <ToolbarGroup label="View">
          <ToolbarTooltip title="Fit the full schedule in view">
            <IconButton size="small" disabled={disabled} aria-label="Fit all timeline" onClick={onFitAll} sx={TOOL_BUTTON_SX}>
              <Icon href={FitAllIcon} aria-hidden="true" />
            </IconButton>
          </ToolbarTooltip>
          <ToolbarTooltip title="Zoom to the active date range">
            <IconButton size="small" disabled={disabled} aria-label="Focus active range" onClick={onFocusRange} sx={TOOL_BUTTON_SX}>
              <Icon href={FocusIcon} aria-hidden="true" />
            </IconButton>
          </ToolbarTooltip>
          <ToolbarTooltip title={highlightedCount > 0 ? `${highlightedCount} elements highlighted in 3D` : "Toggle 3D inspection"}>
            <Badge
              color="warning"
              badgeContent={highlightedCount > 0 ? highlightedCount : null}
              overlap="circular"
            >
              <IconButton
                size="small"
                color={inspectActive ? "primary" : "default"}
                disabled={disabled}
                aria-label="Toggle 3D inspection"
                aria-pressed={inspectActive}
                onClick={() => onToggleInspect(!inspectActive)}
                sx={TOOL_BUTTON_SX}
              >
                <Icon href={InspectIcon} aria-hidden="true" />
              </IconButton>
            </Badge>
          </ToolbarTooltip>
        </ToolbarGroup>

        <ToolbarGroup label="Scale">
          <ToolbarTooltip title="Change timeline scale">
            <Select
              size="small"
              disabled={disabled}
              value={timescale}
              aria-label="Timescale"
              onChange={(event) => onSetTimescale(event.target.value as Timescale)}
              sx={{ width: 112, height: 30 }}
            >
              {TIMESCALES.map((scale) => (
                <MenuItem key={scale} value={scale}>{scale}</MenuItem>
              ))}
            </Select>
          </ToolbarTooltip>
        </ToolbarGroup>
      </Stack>

      <Stack
        direction="row"
        sx={{ ...TOOLBAR_SECTION_SX, justifyContent: "flex-end", "@media (max-width: 1100px)": { justifyContent: "flex-start" } }}
      >
        <ToolbarGroup label="Range">
          <Box
            aria-label="Active range"
            sx={{
              height: 30,
              width: 196,
              px: 1,
              display: "flex",
              alignItems: "center",
              border: 1,
              borderColor: "divider",
              borderRadius: 1,
              color: "text.secondary",
            }}
          >
            <Typography variant="caption" noWrap>
              {formatDate(activeRangeStart)}&nbsp;→&nbsp;{formatDate(activeRangeEnd)}
            </Typography>
          </Box>
          <ToolbarTooltip title="Open calendar range picker">
            <IconButton
              size="small"
              disabled={disabled}
              aria-label="Open calendar range picker"
              onClick={(event) => setCalendarAnchor(event.currentTarget)}
              sx={TOOL_BUTTON_SX}
            >
              <Icon href={CalendarIcon} aria-hidden="true" />
            </IconButton>
          </ToolbarTooltip>
          <ToolbarTooltip title="Open playback settings">
            <IconButton
              size="small"
              disabled={disabled}
              aria-label="Open playback settings"
              onClick={(event) => setSettingsAnchor(event.currentTarget)}
              sx={TOOL_BUTTON_SX}
            >
              <Icon href={SettingsIcon} aria-hidden="true" />
            </IconButton>
          </ToolbarTooltip>
        </ToolbarGroup>
      </Stack>

      <SettingsPopover
        anchorEl={settingsAnchor}
        open={Boolean(settingsAnchor)}
        loop={loop}
        speedDaysPerSec={speedDaysPerSec}
        disabled={disabled}
        onClose={() => setSettingsAnchor(null)}
        onToggleLoop={onToggleLoop}
        onSetSpeed={onSetSpeed}
        onResetRange={onResetRange}
      />
      <CalendarPopover
        anchorEl={calendarAnchor}
        open={Boolean(calendarAnchor)}
        activeRangeStartMs={activeRangeStart}
        activeRangeEndMs={activeRangeEnd}
        scheduleStartMs={scheduleStartMs}
        scheduleEndMs={scheduleEndMs}
        onClose={() => setCalendarAnchor(null)}
        onApply={onSetActiveRange}
        onReset={onResetRange}
      />
    </Box>
  );
}
