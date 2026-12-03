import { useEffect, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import IconButton from "@mui/material/IconButton";
import Popover from "@mui/material/Popover";
import Stack from "@mui/material/Stack";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import Typography from "@mui/material/Typography";
import { Icon } from "@stratakit/mui";
import ChevronLeftIcon from "@stratakit/icons/chevron-left.svg";
import ChevronRightIcon from "@stratakit/icons/chevron-right.svg";

import { validateRange } from "./state/activeRange";
import { classifyCell, monthGrid, yearSpan, yearsForSpan } from "./state/calendarMath";

const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

type TabMode = "start" | "end";
type DrillView = "days" | "months" | "years";

interface CalendarPopoverProps {
  anchorEl: HTMLElement | null;
  open: boolean;
  activeRangeStartMs: number;
  activeRangeEndMs: number;
  scheduleStartMs: number;
  scheduleEndMs: number;
  onClose: () => void;
  onApply: (startMs: number, endMs: number) => void;
  onReset: () => void;
}

export function CalendarPopover({
  anchorEl,
  open,
  activeRangeStartMs,
  activeRangeEndMs,
  scheduleStartMs,
  scheduleEndMs,
  onClose,
  onApply,
  onReset,
}: CalendarPopoverProps) {
  const [mode, setMode] = useState<TabMode>("start");
  const [view, setView] = useState<DrillView>("days");
  const [year, setYear] = useState(new Date(activeRangeStartMs).getUTCFullYear());
  const [month, setMonth] = useState(new Date(activeRangeStartMs).getUTCMonth());
  const [pendingStartMs, setPendingStartMs] = useState<number | null>(activeRangeStartMs);
  const [pendingEndMs, setPendingEndMs] = useState<number | null>(activeRangeEndMs);

  useEffect(() => {
    if (!open) {
      return;
    }

    const start = new Date(activeRangeStartMs);
    setMode("start");
    setView("days");
    setYear(start.getUTCFullYear());
    setMonth(start.getUTCMonth());
    setPendingStartMs(activeRangeStartMs);
    setPendingEndMs(activeRangeEndMs);
  }, [open, activeRangeEndMs, activeRangeStartMs]);

  const validation = useMemo(
    () =>
      validateRange(
        pendingStartMs,
        pendingEndMs,
        scheduleStartMs,
        scheduleEndMs,
      ),
    [pendingStartMs, pendingEndMs, scheduleStartMs, scheduleEndMs],
  );

  const canApply = validation.ok && pendingStartMs != null && pendingEndMs != null;
  const [yearStart, yearEnd] = yearSpan(year);

  const handleNavigate = (dir: -1 | 1) => {
    if (view === "days") {
      const d = new Date(Date.UTC(year, month + dir, 1));
      setYear(d.getUTCFullYear());
      setMonth(d.getUTCMonth());
      return;
    }

    if (view === "months") {
      setYear((prev) => prev + dir);
      return;
    }

    setYear((prev) => prev + dir * 12);
  };

  const handlePickDay = (ms: number) => {
    if (mode === "start") {
      setPendingStartMs(ms);
      setMode("end");
      return;
    }

    setPendingEndMs(ms);
  };

  return (
    <Popover
      open={open}
      anchorEl={anchorEl}
      onClose={onClose}
      anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
      transformOrigin={{ vertical: "top", horizontal: "right" }}
    >
      <Box sx={{ width: 320, p: 1.25 }}>
        <Tabs
          value={mode}
          onChange={(_, value: TabMode) => setMode(value)}
          variant="fullWidth"
          sx={{ minHeight: 32 }}
        >
          <Tab value="start" label={`Start: ${shortDate(pendingStartMs)}`} sx={{ minHeight: 32 }} />
          <Tab value="end" label={`End: ${shortDate(pendingEndMs)}`} sx={{ minHeight: 32 }} />
        </Tabs>

        <Stack direction="row" role="group" aria-label="Calendar navigation" sx={{ mt: 1, alignItems: "center", justifyContent: "space-between" }}>
          <IconButton size="small" aria-label="Previous calendar page" onClick={() => handleNavigate(-1)}>
            <Icon href={ChevronLeftIcon} aria-hidden="true" />
          </IconButton>

          <Button
            size="small"
            variant="text"
            onClick={() => {
              if (view === "days") {
                setView("months");
                return;
              }
              if (view === "months") {
                setView("years");
              }
            }}
          >
            {view === "days" ? `${MONTH_LABELS[month]} ${year}` : view === "months" ? `${year}` : `${yearStart}-${yearEnd}`}
          </Button>

          <IconButton size="small" aria-label="Next calendar page" onClick={() => handleNavigate(1)}>
            <Icon href={ChevronRightIcon} aria-hidden="true" />
          </IconButton>
        </Stack>

        {view === "days" ? (
          <Box sx={{ mt: 0.5 }}>
            <Box sx={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 0.5 }}>
              {WEEKDAY_LABELS.map((day) => (
                <Typography key={day} variant="caption" sx={{ textAlign: "center", color: "text.secondary" }}>
                  {day}
                </Typography>
              ))}
            </Box>
            <Box sx={{ mt: 0.5, display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 0.5 }}>
              {monthGrid(year, month).map((cell) => {
                const states = classifyCell(
                  cell,
                  pendingStartMs,
                  pendingEndMs,
                  scheduleStartMs,
                  scheduleEndMs,
                  Date.now(),
                );
                const isDisabled = states.includes("disabled");
                const isSelected = states.includes("range-start") || states.includes("range-end");
                const isInRange = states.includes("in-range");
                const isAdjacent = states.includes("adjacent");
                const label = new Date(cell.ms).getUTCDate();

                return (
                  <ButtonBase
                    key={cell.ms}
                    disabled={isDisabled}
                    onClick={() => handlePickDay(cell.ms)}
                    sx={{
                      height: 28,
                      borderRadius: 0.75,
                      bgcolor: isSelected
                        ? "primary.main"
                        : isInRange
                          ? "action.selected"
                          : "transparent",
                      color: isSelected
                        ? "primary.contrastText"
                        : isAdjacent
                          ? "text.disabled"
                          : "text.primary",
                      border: states.includes("today") ? 1 : 0,
                      borderColor: "primary.main",
                      "&.Mui-disabled": { color: "text.disabled" },
                    }}
                  >
                    <Typography variant="caption">{label}</Typography>
                  </ButtonBase>
                );
              })}
            </Box>
          </Box>
        ) : null}

        {view === "months" ? (
          <Box sx={{ mt: 1, display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 0.75 }}>
            {MONTH_LABELS.map((label, idx) => (
              <ButtonBase
                key={label}
                onClick={() => {
                  setMonth(idx);
                  setView("days");
                }}
                sx={{
                  height: 36,
                  borderRadius: 0.75,
                  bgcolor: idx === month ? "action.selected" : "transparent",
                }}
              >
                <Typography variant="body2">{label}</Typography>
              </ButtonBase>
            ))}
          </Box>
        ) : null}

        {view === "years" ? (
          <Box sx={{ mt: 1, display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 0.75 }}>
            {yearsForSpan(year).map((y) => (
              <ButtonBase
                key={y}
                onClick={() => {
                  setYear(y);
                  setView("months");
                }}
                sx={{
                  height: 36,
                  borderRadius: 0.75,
                  bgcolor: y === year ? "action.selected" : "transparent",
                }}
              >
                <Typography variant="body2">{y}</Typography>
              </ButtonBase>
            ))}
          </Box>
        ) : null}

        <Typography variant="caption" color={validation.ok ? "text.secondary" : "error.main"} sx={{ mt: 1, display: "block" }}>
          {validation.ok ? "Select start and end dates, then apply." : validation.message}
        </Typography>

        <Stack direction="row" spacing={1} role="group" aria-label="Range actions" sx={{ mt: 1 }}>
          <Button
            variant="contained"
            size="small"
            disabled={!canApply}
            onClick={() => {
              if (pendingStartMs == null || pendingEndMs == null) {
                return;
              }
              onApply(pendingStartMs, pendingEndMs);
              onClose();
            }}
          >
            Apply
          </Button>
          <Button
            variant="outlined"
            size="small"
            onClick={() => {
              onReset();
              onClose();
            }}
          >
            Reset
          </Button>
        </Stack>
      </Box>
    </Popover>
  );
}

function shortDate(ms: number | null): string {
  if (ms == null) {
    return "-";
  }

  const d = new Date(ms);
  return `${MONTH_LABELS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}
