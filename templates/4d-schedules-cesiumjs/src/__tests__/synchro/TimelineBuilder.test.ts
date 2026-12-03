import { describe, it, expect } from "vitest";
import { buildTimelines } from "../../synchro/TimelineBuilder.js";
import type {
  ScheduleData,
  AppearanceProfile,
  AppearanceSettings,
} from "../../synchro/types.js";
import { ProfileAction, GrowthSimulationMode } from "../../synchro/types.js";

// ── Helpers ────────────────────────────────────────────────────

const BASE_APPEARANCE: AppearanceSettings = {
  color: { r: 0, g: 0, b: 0, a: 255 },
  useOriginalColor: true,
  useOriginalTransparency: true,
  transparency: 1.0,
};

const ACTIVE_APPEARANCE: AppearanceSettings = {
  color: { r: 0, g: 200, b: 0, a: 255 },
  useOriginalColor: false,
  useOriginalTransparency: false,
  transparency: 0,
};

const NO_GROWTH = {
  mode: GrowthSimulationMode.None,
  simulateAsRemove: false,
  pauseAtGrowthPoint: -1,
  customDirection: { x: 0, y: 0, z: 0 },
};

function makeProfile(
  action: ProfileAction,
  id = "p1",
): AppearanceProfile {
  return {
    id,
    name: `${action} Profile`,
    action,
    startAppearance: BASE_APPEARANCE,
    activeAppearance: ACTIVE_APPEARANCE,
    endAppearance: BASE_APPEARANCE,
    growthSimulation: NO_GROWTH,
  };
}

function makeScheduleData(
  action: ProfileAction,
  plannedStart = "2026-03-01T00:00:00Z",
  plannedFinish = "2026-03-15T00:00:00Z",
): ScheduleData {
  const profile = makeProfile(action);
  return {
    schedule: {
      id: "s1",
      displayName: "Test",
      iTwinId: "itwin-1",
      iModelId: "im-1",
      startDate: new Date(plannedStart),
      endDate: new Date(plannedFinish),
    },
    tasks: [
      {
        id: "t1",
        name: "Task 1",
        parentId: null,
        plannedStart: new Date(plannedStart),
        plannedFinish: new Date(plannedFinish),
        actualStart: null,
        actualFinish: null,
      },
    ],
    bindings: [
      {
        taskId: "t1",
        appearanceProfileId: "p1",
        animatedEntityId: "0x1a",
        transformId: null,
        pathAssignmentId: null,
      },
    ],
    profiles: new Map([["p1", profile]]),
    transforms: new Map(),
    pathAssignments: new Map(),
    paths: new Map(),
  };
}

// ── Tests ──────────────────────────────────────────────────────

describe("TimelineBuilder", () => {
  describe("buildTimelines", () => {
    it("skips tasks without dates", () => {
      const data = makeScheduleData(ProfileAction.Install);
      const tasks = [...data.tasks];
      tasks[0] = {
        ...tasks[0],
        plannedStart: null,
        plannedFinish: null,
      };
      const modifiedData = { ...data, tasks };

      const timelines = buildTimelines(modifiedData);
      expect(timelines.size).toBe(0);
    });

    it("skips bindings with unknown task", () => {
      const data = makeScheduleData(ProfileAction.Install);
      const bindings = [...data.bindings];
      bindings[0] = { ...bindings[0], taskId: "nonexistent" };
      const modifiedData = { ...data, bindings };

      const timelines = buildTimelines(modifiedData);
      expect(timelines.size).toBe(0);
    });

    it("skips bindings with unknown profile", () => {
      const data = makeScheduleData(ProfileAction.Install);
      const bindings = [...data.bindings];
      bindings[0] = {
        ...bindings[0],
        appearanceProfileId: "nonexistent",
      };
      const modifiedData = { ...data, bindings };

      const timelines = buildTimelines(modifiedData);
      expect(timelines.size).toBe(0);
    });
  });

  describe("Install action", () => {
    it("produces hidden→visible→visible sequence", () => {
      const data = makeScheduleData(ProfileAction.Install);
      const timelines = buildTimelines(data);
      const tl = timelines.get("0x1a")!;
      expect(tl).toBeDefined();

      const start = data.tasks[0].plannedStart!.getTime();
      const end = data.tasks[0].plannedFinish!.getTime();

      // Before: hidden
      expect(tl.evaluateAt(start - 2).opacity).toBe(0.0);
      // During: visible + active color
      const during = tl.evaluateAt(start + 1);
      expect(during.opacity).toBe(1.0);
      expect(during.color).toEqual(ACTIVE_APPEARANCE.color);
      // After: visible + no color override (outside color keyframe range)
      const after = tl.evaluateAt(end + 2);
      expect(after.opacity).toBe(1.0);
      expect(after.hasColorOverride).toBe(false);
      expect(after.color).toBeNull();
    });

    it("does not produce NaN opacity when transparency is undefined", () => {
      const activeWithUndefined: AppearanceSettings = {
        color: { r: 0, g: 255, b: 0, a: 255 },
        useOriginalColor: false,
        useOriginalTransparency: false,
        transparency: undefined as unknown as number,
      };
      const profile: AppearanceProfile = {
        id: "p1",
        name: "Install",
        action: ProfileAction.Install,
        startAppearance: BASE_APPEARANCE,
        activeAppearance: activeWithUndefined,
        endAppearance: BASE_APPEARANCE,
        growthSimulation: NO_GROWTH,
      };
      const data = makeScheduleData(ProfileAction.Install);
      const modifiedData = {
        ...data,
        profiles: new Map([["p1", profile]]),
      };
      const timelines = buildTimelines(modifiedData);
      const tl = timelines.get("0x1a")!;
      const start = data.tasks[0].plannedStart!.getTime();

      const during = tl.evaluateAt(start + 1000);
      expect(Number.isFinite(during.opacity)).toBe(true);
    });
  });

  describe("Remove action", () => {
    it("produces visible→visible→hidden sequence", () => {
      const data = makeScheduleData(ProfileAction.Remove);
      const timelines = buildTimelines(data);
      const tl = timelines.get("0x1a")!;

      const start = data.tasks[0].plannedStart!.getTime();
      const end = data.tasks[0].plannedFinish!.getTime();

      // Before: visible
      expect(tl.evaluateAt(start - 2).opacity).toBe(1.0);
      // During: visible + active color
      expect(tl.evaluateAt(start + 1).opacity).toBe(1.0);
      // After: hidden (boundary at end + 1ms)
      expect(tl.evaluateAt(end + 2).opacity).toBe(0.0);
    });
  });

  describe("Temporary action", () => {
    it("produces hidden→visible→hidden sequence", () => {
      const data = makeScheduleData(ProfileAction.Temporary);
      const timelines = buildTimelines(data);
      const tl = timelines.get("0x1a")!;

      const start = data.tasks[0].plannedStart!.getTime();
      const end = data.tasks[0].plannedFinish!.getTime();

      expect(tl.evaluateAt(start - 2).opacity).toBe(0.0);
      expect(tl.evaluateAt(start + 1).opacity).toBe(1.0);
      // After: hidden (boundary at end + 1ms)
      expect(tl.evaluateAt(end + 2).opacity).toBe(0.0);
    });
  });

  describe("Maintain action", () => {
    it("produces visible→visible→visible sequence with color change", () => {
      const data = makeScheduleData(ProfileAction.Maintain);
      const timelines = buildTimelines(data);
      const tl = timelines.get("0x1a")!;

      const start = data.tasks[0].plannedStart!.getTime();
      const end = data.tasks[0].plannedFinish!.getTime();

      expect(tl.evaluateAt(start - 2).opacity).toBe(1.0);
      const during = tl.evaluateAt(start + 1);
      expect(during.color).toEqual(ACTIVE_APPEARANCE.color);
      expect(tl.evaluateAt(end + 1).opacity).toBe(1.0);
    });
  });

  describe("Neutral action", () => {
    it("produces visible→hidden→visible sequence", () => {
      const data = makeScheduleData(ProfileAction.Neutral);
      const timelines = buildTimelines(data);
      const tl = timelines.get("0x1a")!;

      const start = data.tasks[0].plannedStart!.getTime();
      const end = data.tasks[0].plannedFinish!.getTime();

      expect(tl.evaluateAt(start - 2).opacity).toBe(1.0);
      expect(tl.evaluateAt(start + 1).opacity).toBe(0.0);
      // After: visible (boundary at end + 1ms)
      expect(tl.evaluateAt(end + 2).opacity).toBe(1.0);
    });
  });

  describe("actual dates override planned", () => {
    it("uses actualStart/actualFinish when present", () => {
      const data = makeScheduleData(ProfileAction.Install);
      const actualStart = new Date("2026-04-01T00:00:00Z");
      const actualFinish = new Date("2026-04-10T00:00:00Z");
      const tasks = [...data.tasks];
      tasks[0] = {
        ...tasks[0],
        actualStart,
        actualFinish,
      };
      const modifiedData = { ...data, tasks };

      const timelines = buildTimelines(modifiedData);
      const tl = timelines.get("0x1a")!;

      // Should use actual dates, not planned
      expect(tl.evaluateAt(actualStart.getTime() - 2).opacity).toBe(0.0);
      expect(tl.evaluateAt(actualStart.getTime() + 1).opacity).toBe(1.0);
    });
  });

  describe("growth simulation integration", () => {
    it("generates cutting plane keyframes for Bottom2Top mode", () => {
      const data = makeScheduleData(ProfileAction.Install);
      // Override profile with growth simulation
      const profile = data.profiles.get("p1")!;
      const withGrowth = new Map([
        [
          "p1",
          {
            ...profile,
            growthSimulation: {
              mode: GrowthSimulationMode.Bottom2Top as GrowthSimulationMode,
              simulateAsRemove: false,
              pauseAtGrowthPoint: -1,
              customDirection: { x: 0, y: 0, z: 0 },
            },
          },
        ],
      ]);
      const modifiedData = { ...data, profiles: withGrowth };
      const bounds = new Map([
        ["0x1a", { min: { x: 0, y: 0, z: 0 }, max: { x: 10, y: 10, z: 10 } }],
      ]);

      const timelines = buildTimelines(modifiedData, bounds);
      const tl = timelines.get("0x1a")!;
      expect(tl.cuttingPlaneTrack.length).toBeGreaterThan(0);

      const start = data.tasks[0].plannedStart!.getTime();
      const end = data.tasks[0].plannedFinish!.getTime();

      // Before task: no cutting plane
      expect(tl.evaluateAt(start - 2).cuttingPlane).toBeNull();
      // During task: cutting plane exists
      const mid = tl.evaluateAt((start + end) / 2);
      expect(mid.cuttingPlane).not.toBeNull();
      expect(mid.cuttingPlane!.nz).toBe(1); // Bottom2Top → Z axis
      // After task: no cutting plane
      expect(tl.evaluateAt(end + 2).cuttingPlane).toBeNull();
    });

    it("does not generate planes when mode is None", () => {
      const data = makeScheduleData(ProfileAction.Install);
      const bounds = new Map([
        ["0x1a", { min: { x: 0, y: 0, z: 0 }, max: { x: 10, y: 10, z: 10 } }],
      ]);

      const timelines = buildTimelines(data, bounds);
      const tl = timelines.get("0x1a")!;
      expect(tl.cuttingPlaneTrack.length).toBe(0);
    });

    it("does not generate planes when bounds are not available", () => {
      const data = makeScheduleData(ProfileAction.Install);
      const profile = data.profiles.get("p1")!;
      const withGrowth = new Map([
        [
          "p1",
          {
            ...profile,
            growthSimulation: {
              mode: GrowthSimulationMode.Bottom2Top as GrowthSimulationMode,
              simulateAsRemove: false,
              pauseAtGrowthPoint: -1,
              customDirection: { x: 0, y: 0, z: 0 },
            },
          },
        ],
      ]);
      const modifiedData = { ...data, profiles: withGrowth };
      // No bounds provided for the element
      const emptyBounds = new Map<string, { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } }>();

      const timelines = buildTimelines(modifiedData, emptyBounds);
      const tl = timelines.get("0x1a")!;
      expect(tl.cuttingPlaneTrack.length).toBe(0);
    });
  });

  // T028: transform keyframes when binding has transformId
  describe("static transform keyframes", () => {
    it("creates transform keyframes when binding has transformId", () => {
      const data = makeScheduleData(ProfileAction.Install);
      // Add transformId to binding
      const bindings = [{ ...data.bindings[0], transformId: "tf-1" }];
      const transforms = new Map([
        [
          "tf-1",
          {
            id: "tf-1",
            translation: { x: 10, y: 0, z: 5 },
            rotation: { x: 0, y: 0, z: 0, w: 1 },
          },
        ],
      ]);
      const modifiedData = { ...data, bindings, transforms };

      const timelines = buildTimelines(modifiedData);
      const tl = timelines.get("0x1a")!;

      expect(tl.transformTrack.length).toBeGreaterThan(0);

      const start = data.tasks[0].plannedStart!.getTime();
      const end = data.tasks[0].plannedFinish!.getTime();

      // During task: active transform
      const mid = tl.evaluateAt((start + end) / 2);
      expect(mid.transform).not.toBeNull();
      expect(mid.transform!.translation.x).toBe(10);
      // After task: inactive (null transform)
      expect(tl.evaluateAt(end + 2).transform).toBeNull();
    });

    // T029: missing transform logs warning and skips
    it("skips transform when transformId references missing transform", () => {
      const data = makeScheduleData(ProfileAction.Install);
      const bindings = [{ ...data.bindings[0], transformId: "tf-missing" }];
      // transforms map does NOT contain "tf-missing"
      const modifiedData = { ...data, bindings };

      const timelines = buildTimelines(modifiedData);
      const tl = timelines.get("0x1a")!;

      // Should still create the timeline (for color/visibility)
      // but NO transform keyframes
      expect(tl.transformTrack.length).toBe(0);
    });
  });

  // T040-T043: 3D path transform keyframes
  describe("3D path transform keyframes", () => {
    function makePathData() {
      const data = makeScheduleData(ProfileAction.Install);
      const bindings = [
        { ...data.bindings[0], pathAssignmentId: "pa-1" },
      ];
      const pathAssignments = new Map([
        [
          "pa-1",
          { id: "pa-1", pathId: "path-1", reverseDirection: false },
        ],
      ]);
      const paths = new Map([
        [
          "path-1",
          {
            id: "path-1",
            keyframes: [
              {
                position: { x: 0, y: 0, z: 0 },
                rotation: { x: 0, y: 0, z: 0, w: 1 },
                interpolation: "Linear" as const,
                distanceAlongPath: 0.0,
              },
              {
                position: { x: 100, y: 0, z: 0 },
                rotation: { x: 0, y: 0, z: 0, w: 1 },
                interpolation: "Linear" as const,
                distanceAlongPath: 1.0,
              },
            ],
          },
        ],
      ]);
      return { ...data, bindings, pathAssignments, paths };
    }

    // T040: path transform keyframes at proportional timestamps
    it("creates path transform keyframes when binding has pathAssignmentId", () => {
      const data = makePathData();
      const timelines = buildTimelines(data);
      const tl = timelines.get("0x1a")!;

      expect(tl.transformTrack.length).toBeGreaterThan(0);

      const start = data.tasks[0].plannedStart!.getTime();
      const end = data.tasks[0].plannedFinish!.getTime();

      // At task start: first waypoint position
      const atStart = tl.evaluateAt(start);
      expect(atStart.transform).not.toBeNull();
      expect(atStart.transform!.translation.x).toBe(0);

      // At task end: last waypoint position
      const atEnd = tl.evaluateAt(end);
      expect(atEnd.transform).not.toBeNull();
      expect(atEnd.transform!.translation.x).toBe(100);
    });

    // T041: reverse direction path
    it("traverses path in reverse when reverseDirection is true", () => {
      const data = makePathData();
      // Set reverse direction
      data.pathAssignments = new Map([
        [
          "pa-1",
          { id: "pa-1", pathId: "path-1", reverseDirection: true },
        ],
      ]);

      const timelines = buildTimelines(data);
      const tl = timelines.get("0x1a")!;

      const start = data.tasks[0].plannedStart!.getTime();
      const end = data.tasks[0].plannedFinish!.getTime();

      // At task start: LAST waypoint (reversed)
      const atStart = tl.evaluateAt(start);
      expect(atStart.transform).not.toBeNull();
      expect(atStart.transform!.translation.x).toBe(100);

      // At task end: FIRST waypoint (reversed)
      const atEnd = tl.evaluateAt(end);
      expect(atEnd.transform).not.toBeNull();
      expect(atEnd.transform!.translation.x).toBe(0);
    });

    // T042: missing path is skipped
    it("skips binding with pathAssignmentId referencing missing path", () => {
      const data = makeScheduleData(ProfileAction.Install);
      const bindings = [
        { ...data.bindings[0], pathAssignmentId: "pa-missing" },
      ];
      const modifiedData = { ...data, bindings };

      const timelines = buildTimelines(modifiedData);
      const tl = timelines.get("0x1a")!;
      expect(tl.transformTrack.length).toBe(0);
    });

    // T043: path with zero waypoints is skipped
    it("skips path with zero waypoints", () => {
      const data = makePathData();
      // Override with empty keyframes
      data.paths = new Map([
        ["path-1", { id: "path-1", keyframes: [] }],
      ]);

      const timelines = buildTimelines(data);
      const tl = timelines.get("0x1a")!;
      expect(tl.transformTrack.length).toBe(0);
    });
  });
});
