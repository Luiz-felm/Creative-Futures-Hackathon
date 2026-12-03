import { createRef } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import { GanttPanel } from "./gantt/GanttPanel";
import type { GanttUiCallbacks, GanttUiHandle } from "./ganttUiTypes";

export function mountGanttUI(
  container: HTMLElement,
  callbacks: GanttUiCallbacks,
): GanttUiHandle {
  const ref = createRef<GanttUiHandle>();
  const root = createRoot(container);

  flushSync(() => {
    root.render(<GanttPanel ref={ref} callbacks={callbacks} />);
  });

  if (!ref.current) {
    throw new Error("[mountGanttUI] GanttPanel ref not populated after initial render");
  }

  const withHandle = (invoke: (handle: GanttUiHandle) => void): void => {
    const handle = ref.current;
    if (!handle) {
      return;
    }
    invoke(handle);
  };

  return {
    setScheduleModel: (model) => withHandle((handle) => handle.setScheduleModel(model)),
    setPanelVisible: (visible) => withHandle((handle) => handle.setPanelVisible(visible)),
    setPlayhead: (ms) => withHandle((handle) => handle.setPlayhead(ms)),
    setPlaying: (playing) => withHandle((handle) => handle.setPlaying(playing)),
    setSpeed: (daysPerSec) => withHandle((handle) => handle.setSpeed(daysPerSec)),
    setLoop: (loop) => withHandle((handle) => handle.setLoop(loop)),
    setActiveRange: (startMs, endMs) => withHandle((handle) => handle.setActiveRange(startMs, endMs)),
    setTimescale: (timescale) => withHandle((handle) => handle.setTimescale(timescale)),
    setSelectedTask: (taskId) => withHandle((handle) => handle.setSelectedTask(taskId)),
    setHighlightCount: (count) => withHandle((handle) => handle.setHighlightCount(count)),
    setInspect: (active) => withHandle((handle) => handle.setInspect(active)),
    setStatus: (text) => withHandle((handle) => handle.setStatus(text)),
    setControlsEnabled: (enabled) => withHandle((handle) => handle.setControlsEnabled(enabled)),
    showProgress: (visible) => withHandle((handle) => handle.showProgress(visible)),
    setProgress: (fraction0to1) => withHandle((handle) => handle.setProgress(fraction0to1)),
    setProgressLabel: (label) => withHandle((handle) => handle.setProgressLabel(label)),
    unmount: () => {
      root.unmount();
    },
  };
}
