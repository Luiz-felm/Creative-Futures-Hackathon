import { describe, expect, it } from "vitest";

import { buildFromScheduleData } from "../../../ui/gantt/state/ganttModel";
import { resolveTask } from "../../../ui/gantt/state/taskResolver";
import { ProfileAction, type ScheduleData } from "../../../synchro/types";

const scheduleData: ScheduleData = {
  schedule: {
    id: "s1",
    displayName: "Resolver Demo",
    iTwinId: "tw",
    iModelId: "im",
    startDate: new Date(Date.UTC(2026, 0, 1)),
    endDate: new Date(Date.UTC(2026, 0, 31)),
  },
  tasks: [
    {
      id: "a",
      name: "A",
      parentId: null,
      plannedStart: new Date(Date.UTC(2026, 0, 2)),
      plannedFinish: new Date(Date.UTC(2026, 0, 5)),
      actualStart: null,
      actualFinish: null,
    },
    {
      id: "b",
      name: "B",
      parentId: null,
      plannedStart: new Date(Date.UTC(2026, 0, 4)),
      plannedFinish: new Date(Date.UTC(2026, 0, 10)),
      actualStart: null,
      actualFinish: null,
    },
    {
      id: "c",
      name: "C",
      parentId: null,
      plannedStart: new Date(Date.UTC(2026, 0, 12)),
      plannedFinish: new Date(Date.UTC(2026, 0, 14)),
      actualStart: null,
      actualFinish: null,
    },
  ],
  bindings: [
    {
      taskId: "a",
      appearanceProfileId: "p",
      animatedEntityId: "el-a",
      transformId: null,
      pathAssignmentId: null,
    },
    {
      taskId: "b",
      appearanceProfileId: "p",
      animatedEntityId: "el-b",
      transformId: null,
      pathAssignmentId: null,
    },
    {
      taskId: "c",
      appearanceProfileId: "p",
      animatedEntityId: "el-c",
      transformId: null,
      pathAssignmentId: null,
    },
  ],
  profiles: new Map([
    [
      "p",
      {
        id: "p",
        name: "Neutral",
        action: ProfileAction.Neutral,
        startAppearance: null,
        activeAppearance: null,
        endAppearance: null,
        growthSimulation: null,
      },
    ],
  ]),
  transforms: new Map(),
  pathAssignments: new Map(),
  paths: new Map(),
};

describe("resolveTask", () => {
  const model = buildFromScheduleData(scheduleData);

  it("returns ExactMatch for a single candidate", () => {
    expect(resolveTask(["a"], model, Date.UTC(2026, 0, 3))).toEqual({
      taskId: "a",
      reason: "ExactMatch",
    });
  });

  it("returns TimelineContains when exactly one candidate spans playhead", () => {
    expect(resolveTask(["a", "b"], model, Date.UTC(2026, 0, 9))).toEqual({
      taskId: "b",
      reason: "TimelineContains",
    });
  });

  it("returns NearestByStart when multiple candidates span playhead", () => {
    expect(resolveTask(["a", "b"], model, Date.UTC(2026, 0, 5))).toEqual({
      taskId: "b",
      reason: "NearestByStart",
    });
  });

  it("returns NearestByProximity when no candidate spans playhead", () => {
    expect(resolveTask(["a", "c"], model, Date.UTC(2026, 0, 10))).toEqual({
      taskId: "c",
      reason: "NearestByProximity",
    });
  });

  it("returns null when there are no known candidates", () => {
    expect(resolveTask([], model, Date.UTC(2026, 0, 10))).toBeNull();
    expect(resolveTask(["missing"], model, Date.UTC(2026, 0, 10))).toBeNull();
  });
});
