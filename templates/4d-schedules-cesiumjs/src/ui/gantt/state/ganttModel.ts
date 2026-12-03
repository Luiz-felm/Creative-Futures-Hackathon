import {
  ProfileAction,
  getTaskEndDate,
  getTaskStartDate,
  type ScheduleData,
  type Task,
} from "../../../synchro/types";
import { GANTT_COLORS } from "../ganttTheme";

export type TaskTreeNode = {
  taskId: string;
  name: string;
  depth: number;
  parentId: string | null;
  children: TaskTreeNode[];
  isExpanded: boolean;
  isSummary: boolean;
  isMilestone: boolean;
  effectiveStartMs: number;
  effectiveFinishMs: number;
  action: keyof typeof ProfileAction;
  elementIds: string[];
};

export type GanttModel = {
  scheduleName: string;
  roots: TaskTreeNode[];
  byTaskId: Map<string, TaskTreeNode>;
  elementToTaskIds: Map<string, string[]>;
  scheduleStartMs: number;
  scheduleEndMs: number;
  taskCount: number;
};

function looksLikeOpaqueId(value: string): boolean {
  const text = value.trim();
  if (text.length === 0) return true;

  // Common UUID form used by schedule identifiers.
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(text)) {
    return true;
  }

  // Typical slug/identifier tokens with low human readability.
  if (/^[a-z0-9][a-z0-9_-]{14,}$/i.test(text) && !/\s/.test(text)) {
    return true;
  }

  return false;
}

function resolveScheduleName(data: ScheduleData, roots: TaskTreeNode[]): string {
  const display = data.schedule.displayName.trim();
  const scheduleId = data.schedule.id.trim();

  if (
    display.length > 0
    && display.toLowerCase() !== scheduleId.toLowerCase()
    && !looksLikeOpaqueId(display)
  ) {
    return display;
  }

  if (roots.length === 1) {
    const rootName = roots[0].name.trim();
    if (rootName.length > 0 && !looksLikeOpaqueId(rootName)) {
      return rootName;
    }
  }

  return "Schedule";
}

function effectiveRange(task: Task, fallbackMs: number): { start: number; end: number } {
  const start = getTaskStartDate(task)?.getTime();
  const end = getTaskEndDate(task)?.getTime();
  if (start == null && end == null) {
    return { start: fallbackMs, end: fallbackMs };
  }

  const s = start ?? end ?? fallbackMs;
  const e = end ?? start ?? s;
  return { start: s, end: e };
}

function cloneNode(node: TaskTreeNode): TaskTreeNode {
  return {
    ...node,
    children: node.children.map(cloneNode),
  };
}

function cloneModel(model: GanttModel): GanttModel {
  const byTaskId = new Map<string, TaskTreeNode>();

  const cloneRoots = model.roots.map((root) => {
    const cloned = cloneNode(root);
    const stack = [cloned];
    while (stack.length > 0) {
      const current = stack.pop()!;
      byTaskId.set(current.taskId, current);
      for (const child of current.children) stack.push(child);
    }
    return cloned;
  });

  return {
    ...model,
    roots: cloneRoots,
    byTaskId,
  };
}

export function colorTokenForAction(action: keyof typeof ProfileAction): string {
  if (action === ProfileAction.Install) return GANTT_COLORS.install;
  if (action === ProfileAction.Remove) return GANTT_COLORS.remove;
  if (action === ProfileAction.Temporary) return GANTT_COLORS.temporary;
  if (action === ProfileAction.Maintain) return GANTT_COLORS.maintain;
  return GANTT_COLORS.neutral;
}

export function buildFromScheduleData(data: ScheduleData): GanttModel {
  const fallbackMs = data.schedule.startDate.getTime();
  const actionByTaskId = new Map<string, keyof typeof ProfileAction>();
  const elementIdsByTaskId = new Map<string, Set<string>>();
  const elementToTaskIds = new Map<string, string[]>();

  for (const binding of data.bindings) {
    const profile = data.profiles.get(binding.appearanceProfileId);
    const action = profile?.action ?? ProfileAction.Neutral;
    if (!actionByTaskId.has(binding.taskId)) {
      actionByTaskId.set(binding.taskId, action);
    }

    const set = elementIdsByTaskId.get(binding.taskId) ?? new Set<string>();
    set.add(binding.animatedEntityId);
    elementIdsByTaskId.set(binding.taskId, set);

    const taskIds = elementToTaskIds.get(binding.animatedEntityId) ?? [];
    if (!taskIds.includes(binding.taskId)) {
      taskIds.push(binding.taskId);
    }
    elementToTaskIds.set(binding.animatedEntityId, taskIds);
  }

  const byTaskId = new Map<string, TaskTreeNode>();
  for (const task of data.tasks) {
    const range = effectiveRange(task, fallbackMs);
    byTaskId.set(task.id, {
      taskId: task.id,
      name: task.name,
      depth: 0,
      parentId: task.parentId,
      children: [],
      isExpanded: true,
      isSummary: false,
      isMilestone: range.start === range.end,
      effectiveStartMs: range.start,
      effectiveFinishMs: range.end,
      action: actionByTaskId.get(task.id) ?? ProfileAction.Neutral,
      elementIds: [...(elementIdsByTaskId.get(task.id) ?? new Set<string>())],
    });
  }

  const roots: TaskTreeNode[] = [];
  for (const node of byTaskId.values()) {
    if (node.parentId && byTaskId.has(node.parentId)) {
      byTaskId.get(node.parentId)!.children.push(node);
    } else {
      roots.push(node);
    }
  }

  function finalize(node: TaskTreeNode, depth: number): void {
    node.depth = depth;
    for (const child of node.children) finalize(child, depth + 1);

    if (node.children.length > 0) {
      node.children.sort((a, b) => a.effectiveStartMs - b.effectiveStartMs);
      node.isSummary = true;
      node.isMilestone = false;
      node.effectiveStartMs = Math.min(...node.children.map((c) => c.effectiveStartMs));
      node.effectiveFinishMs = Math.max(...node.children.map((c) => c.effectiveFinishMs));
    }
  }

  for (const root of roots) finalize(root, 0);

  const scheduleStartMs = byTaskId.size > 0
    ? Math.min(...[...byTaskId.values()].map((n) => n.effectiveStartMs))
    : data.schedule.startDate.getTime();
  const scheduleEndMs = byTaskId.size > 0
    ? Math.max(...[...byTaskId.values()].map((n) => n.effectiveFinishMs))
    : data.schedule.endDate.getTime();

  return {
    scheduleName: resolveScheduleName(data, roots),
    roots,
    byTaskId,
    elementToTaskIds,
    scheduleStartMs,
    scheduleEndMs,
    taskCount: byTaskId.size,
  };
}

export function flatVisibleList(model: GanttModel): TaskTreeNode[] {
  const out: TaskTreeNode[] = [];

  function walk(node: TaskTreeNode): void {
    out.push(node);
    if (!node.isExpanded) return;
    for (const child of node.children) walk(child);
  }

  for (const root of model.roots) walk(root);
  return out;
}

export function toggleExpand(model: GanttModel, taskId: string): GanttModel {
  const next = cloneModel(model);
  const node = next.byTaskId.get(taskId);
  if (!node || node.children.length === 0) {
    return next;
  }
  node.isExpanded = !node.isExpanded;
  return next;
}

export function expandAncestors(model: GanttModel, taskId: string): GanttModel {
  const next = cloneModel(model);
  let current = next.byTaskId.get(taskId);

  while (current?.parentId) {
    const parent = next.byTaskId.get(current.parentId);
    if (!parent) break;
    parent.isExpanded = true;
    current = parent;
  }

  return next;
}
