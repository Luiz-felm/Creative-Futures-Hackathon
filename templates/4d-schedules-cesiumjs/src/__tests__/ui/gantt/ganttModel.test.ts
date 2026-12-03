import { describe, expect, it } from "vitest";

import {
  buildFromScheduleData,
  colorTokenForAction,
  expandAncestors,
  flatVisibleList,
  toggleExpand,
} from "../../../ui/gantt/state/ganttModel";
import { GANTT_COLORS } from "../../../ui/gantt/ganttTheme";
import { ProfileAction, type ScheduleData } from "../../../synchro/types";

const scheduleData: ScheduleData = {
  schedule: {
    id: "s1",
    displayName: "Demo",
    iTwinId: "tw",
    iModelId: "im",
    startDate: new Date(Date.UTC(2026, 0, 1)),
    endDate: new Date(Date.UTC(2026, 0, 31)),
  },
  tasks: [
    {
      id: "root",
      name: "Root",
      parentId: null,
      plannedStart: new Date(Date.UTC(2026, 0, 2)),
      plannedFinish: new Date(Date.UTC(2026, 0, 10)),
      actualStart: null,
      actualFinish: null,
    },
    {
      id: "child2",
      name: "Child 2",
      parentId: "root",
      plannedStart: new Date(Date.UTC(2026, 0, 4)),
      plannedFinish: new Date(Date.UTC(2026, 0, 4)),
      actualStart: null,
      actualFinish: null,
    },
    {
      id: "child1",
      name: "Child 1",
      parentId: "root",
      plannedStart: new Date(Date.UTC(2026, 0, 3)),
      plannedFinish: new Date(Date.UTC(2026, 0, 8)),
      actualStart: null,
      actualFinish: null,
    },
  ],
  bindings: [
    {
      taskId: "child1",
      appearanceProfileId: "p-install",
      animatedEntityId: "el-1",
      transformId: null,
      pathAssignmentId: null,
    },
    {
      taskId: "child2",
      appearanceProfileId: "p-maintain",
      animatedEntityId: "el-1",
      transformId: null,
      pathAssignmentId: null,
    },
  ],
  profiles: new Map([
    [
      "p-install",
      {
        id: "p-install",
        name: "Install",
        action: ProfileAction.Install,
        startAppearance: null,
        activeAppearance: null,
        endAppearance: null,
        growthSimulation: null,
      },
    ],
    [
      "p-maintain",
      {
        id: "p-maintain",
        name: "Maintain",
        action: ProfileAction.Maintain,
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

describe("buildFromScheduleData", () => {
  it("builds hierarchy and sorts children by effective start", () => {
    const model = buildFromScheduleData(scheduleData);
    const root = model.byTaskId.get("root");
    expect(root).toBeDefined();
    expect(root?.children.map((c) => c.taskId)).toEqual(["child1", "child2"]);
  });

  it("computes summary roll-ups and milestone flags", () => {
    const model = buildFromScheduleData(scheduleData);
    const root = model.byTaskId.get("root");
    const child2 = model.byTaskId.get("child2");

    expect(root?.effectiveStartMs).toBe(Date.UTC(2026, 0, 3));
    expect(root?.effectiveFinishMs).toBe(Date.UTC(2026, 0, 8));
    expect(child2?.isMilestone).toBe(true);
  });

  it("builds reverse element map", () => {
    const model = buildFromScheduleData(scheduleData);
    expect(model.elementToTaskIds.get("el-1")).toEqual(["child1", "child2"]);
  });

  it("uses a human-readable title when schedule display name is an ID", () => {
    const withIdTitle: ScheduleData = {
      ...scheduleData,
      schedule: {
        ...scheduleData.schedule,
        id: "6a8fd0b2-86cd-4f0f-8db3-d8b3d8cb2271",
        displayName: "6a8fd0b2-86cd-4f0f-8db3-d8b3d8cb2271",
      },
      tasks: [
        {
          ...scheduleData.tasks[0],
          name: "Campus Build Plan",
        },
        ...scheduleData.tasks.slice(1),
      ],
    };

    const model = buildFromScheduleData(withIdTitle);
    expect(model.scheduleName).toBe("Campus Build Plan");
  });
});

describe("model operations", () => {
  it("flattens only visible nodes", () => {
    const model = buildFromScheduleData(scheduleData);
    const collapsed = toggleExpand(model, "root");
    expect(flatVisibleList(collapsed).map((n) => n.taskId)).toEqual(["root"]);
  });

  it("expands ancestors", () => {
    const model = buildFromScheduleData(scheduleData);
    const collapsed = toggleExpand(model, "root");
    const expanded = expandAncestors(collapsed, "child1");
    expect(expanded.byTaskId.get("root")?.isExpanded).toBe(true);
  });
});

describe("colorTokenForAction", () => {
  it("maps all profile actions including Maintain and Neutral default", () => {
    expect(colorTokenForAction(ProfileAction.Install)).toBe(GANTT_COLORS.install);
    expect(colorTokenForAction(ProfileAction.Remove)).toBe(GANTT_COLORS.remove);
    expect(colorTokenForAction(ProfileAction.Temporary)).toBe(GANTT_COLORS.temporary);
    expect(colorTokenForAction(ProfileAction.Maintain)).toBe(GANTT_COLORS.maintain);
    expect(colorTokenForAction(ProfileAction.Neutral)).toBe(GANTT_COLORS.neutral);
  });
}
);
