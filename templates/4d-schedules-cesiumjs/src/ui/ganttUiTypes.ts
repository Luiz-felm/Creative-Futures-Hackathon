import type { GanttModel } from "./gantt/state/ganttModel";
import {
  TIMESCALES,
  type Timescale,
} from "./gantt/state/timescale";

export const COLOR_SCHEME = "dark" as const;
export const DEFAULT_SPEED_DAYS_PER_SECOND = 1;

export { TIMESCALES };
export type { Timescale };
export type { GanttModel };

export interface GanttUiCallbacks {
  onPlayPause(): void;
  onStop(): void;
  onGoToStart(): void;
  onGoToEnd(): void;
  onSeekDate(ms: number): void;
  onSetSpeed(daysPerSec: number): void;
  onToggleLoop(next: boolean): void;
  onSetActiveRange(startMs: number, endMs: number): void;
  onResetRange(): void;
  onSetTimescale(scale: Timescale): void;
  onFocusTimeline(): void;
  onFitAll(): void;
  onSelectTask(taskId: string | null): void;
  onToggleInspect(next: boolean): void;
  onToggleExpand(taskId: string): void;
}

export interface GanttUiHandle {
  setScheduleModel(model: GanttModel): void;
  setPanelVisible(visible: boolean): void;
  setPlayhead(ms: number): void;
  setPlaying(playing: boolean): void;
  setSpeed(daysPerSec: number): void;
  setLoop(loop: boolean): void;
  setActiveRange(startMs: number, endMs: number): void;
  setTimescale(scale: Timescale): void;
  setSelectedTask(taskId: string | null): void;
  setHighlightCount(count: number): void;
  setInspect(active: boolean): void;
  setStatus(text: string): void;
  setControlsEnabled(enabled: boolean): void;
  showProgress(visible: boolean): void;
  setProgress(fraction0to1: number): void;
  setProgressLabel(label: string): void;
  unmount(): void;
}
