export type GanttPalette = {
  install: string;
  remove: string;
  temporary: string;
  maintain: string;
  neutral: string;
  playhead: string;
  selection: string;
  handleStart: string;
  handleEnd: string;
};

/**
 * Concrete Gantt data-visualization colors: schedule-category bars, the
 * playhead scrubber, active-range handles, and selection.
 *
 * Applied as literal color values in `sx` (e.g. `bgcolor: GANTT_COLORS.playhead`)
 * rather than MUI palette tokens. A custom `palette.gantt.*` namespace does not
 * resolve under StrataKit's `<Root>`, which drives MUI through CSS variables: a
 * nested MUI `ThemeProvider` never emits the CSS-variable definitions, so
 * `bgcolor: "gantt.*"` collapses to an undefined CSS var and renders
 * transparent. Centralizing values here keeps components free of inline hex.
 */
export const GANTT_COLORS: GanttPalette = {
  install: "#4CAF50",
  remove: "#F44336",
  temporary: "#FFC107",
  maintain: "#2196F3",
  neutral: "#9E9E9E",
  playhead: "#FF5722",
  selection: "rgba(255, 235, 59, 0.5)",
  handleStart: "#66BB6A",
  handleEnd: "#EF5350",
};
