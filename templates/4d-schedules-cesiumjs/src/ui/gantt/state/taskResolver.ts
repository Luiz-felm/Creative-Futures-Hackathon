import type { GanttModel } from "./ganttModel";

export type TaskResolveReason =
  | "ExactMatch"
  | "TimelineContains"
  | "NearestByStart"
  | "NearestByProximity";

export type TaskResolveResult = {
  taskId: string;
  reason: TaskResolveReason;
};

export function resolveTask(
  candidateTaskIds: string[],
  model: GanttModel,
  playheadMs: number,
): TaskResolveResult | null {
  const candidates = candidateTaskIds
    .map((taskId) => model.byTaskId.get(taskId))
    .filter((node): node is NonNullable<typeof node> => node != null);

  if (candidates.length === 0) {
    return null;
  }

  if (candidates.length === 1) {
    return {
      taskId: candidates[0].taskId,
      reason: "ExactMatch",
    };
  }

  const containing = candidates.filter(
    (task) => task.effectiveStartMs <= playheadMs && playheadMs <= task.effectiveFinishMs,
  );

  if (containing.length === 1) {
    return {
      taskId: containing[0].taskId,
      reason: "TimelineContains",
    };
  }

  if (containing.length > 1) {
    const byNearestStart = [...containing].sort(
      (a, b) => Math.abs(a.effectiveStartMs - playheadMs) - Math.abs(b.effectiveStartMs - playheadMs),
    );

    return {
      taskId: byNearestStart[0].taskId,
      reason: "NearestByStart",
    };
  }

  const byNearestRange = [...candidates].sort((a, b) => {
    const aDistance = distanceToRange(playheadMs, a.effectiveStartMs, a.effectiveFinishMs);
    const bDistance = distanceToRange(playheadMs, b.effectiveStartMs, b.effectiveFinishMs);
    return aDistance - bDistance;
  });

  return {
    taskId: byNearestRange[0].taskId,
    reason: "NearestByProximity",
  };
}

function distanceToRange(point: number, start: number, end: number): number {
  if (start <= point && point <= end) {
    return 0;
  }

  if (point < start) {
    return start - point;
  }

  return point - end;
}
