import { describe, it, expect, vi, beforeEach } from "vitest";
import { ScheduleApiClient } from "../../synchro/ScheduleApiClient.js";

// ── Test helpers ───────────────────────────────────────────────

function mockFetch(responses: Array<{ status: number; body: unknown }>) {
  let callIndex = 0;
  return vi.fn(async () => {
    const resp = responses[callIndex++];
    return {
      ok: resp.status >= 200 && resp.status < 300,
      status: resp.status,
      statusText: `Status ${resp.status}`,
      json: async () => resp.body,
    } as Response;
  });
}

function makeClient(token = "test-token") {
  return new ScheduleApiClient({
    getAccessToken: vi.fn(async () => token),
  });
}

// ── Fixtures ───────────────────────────────────────────────────

const SCHEDULE = {
  id: "sched-1",
  displayName: "Main Schedule",
  iTwinId: "itwin-1",
  iModelId: "imodel-1",
};

const TASK = {
  id: "task-1",
  name: "Pour Foundation",
  parentId: null,
  plannedStart: "2026-03-01T00:00:00Z",
  plannedFinish: "2026-03-15T00:00:00Z",
  actualStart: null,
  actualFinish: null,
};

const BINDING = {
  taskId: "task-1",
  appearanceProfileId: "profile-1",
  animatedEntityId: "0x1a",
  transformId: null,
  pathAssignmentId: null,
};

const PROFILE = {
  id: "profile-1",
  name: "Install Profile",
  action: "Install",
  startAppearance: {
    color: "#000000",
    useOriginalColor: false,
    transparency: 0.0,
    useOriginalTransparency: false,
  },
  activeAppearance: {
    color: "#00c800",
    useOriginalColor: false,
    transparency: 1.0,
    useOriginalTransparency: false,
  },
  growthSimulation: {
    mode: "None",
    simulateAsRemove: false,
    pauseAtGrowthPoint: -1,
    customDirection: { x: 0, y: 0, z: 0 },
  },
};

// ── Tests ──────────────────────────────────────────────────────

describe("ScheduleApiClient", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe("fetchScheduleData", () => {
    it("returns null when no schedules exist", async () => {
      vi.stubGlobal(
        "fetch",
        mockFetch([{ status: 200, body: { schedules: [] } }]),
      );
      const client = makeClient();

      const result = await client.fetchScheduleData("imodel-1", "itwin-1");

      expect(result).toBeNull();
    });

    it("fetches and assembles schedule data", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
          let body: unknown;
          if (url.includes("/schedules?")) {
            body = { schedules: [SCHEDULE] };
          } else if (url.includes("/animation-bindings")) {
            body = { animationBindings: [BINDING] };
          } else if (url.includes("/tasks")) {
            body = { tasks: [TASK] };
          } else if (url.includes("/appearance-profiles")) {
            body = { appearanceProfiles: [PROFILE] };
          } else {
            body = {};
          }
          return { ok: true, status: 200, statusText: "OK", json: async () => body } as Response;
        }),
      );
      const client = makeClient();

      const result = await client.fetchScheduleData("imodel-1", "itwin-1");

      expect(result).not.toBeNull();
      expect(result!.tasks).toHaveLength(1);
      expect(result!.tasks[0].name).toBe("Pour Foundation");
      expect(result!.tasks[0].plannedStart).toBeInstanceOf(Date);
      expect(result!.bindings).toHaveLength(1);
      expect(result!.profiles.size).toBe(1);
      expect(result!.profiles.get("profile-1")!.action).toBe("Install");
    });

    it("selects the schedule with bindings when multiple schedules are returned", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
          let body: unknown;
          if (url.includes("/schedules?")) {
            body = {
              schedules: [
                {
                  id: "sched-empty",
                  iTwinId: "itwin-1",
                  iModelId: "imodel-1",
                },
                {
                  id: "sched-full",
                  displayName: "Bound Schedule",
                  iTwinId: "itwin-1",
                  iModelId: "imodel-1",
                },
              ],
            };
          } else if (url.includes("/schedules/sched-empty/animation-bindings")) {
            body = { animationBindings: [] };
          } else if (url.includes("/schedules/sched-full/animation-bindings")) {
            body = { animationBindings: [BINDING] };
          } else if (url.includes("/schedules/sched-full/tasks")) {
            body = { tasks: [TASK] };
          } else if (url.includes("/schedules/sched-full/appearance-profiles")) {
            body = { appearanceProfiles: [PROFILE] };
          } else {
            body = {};
          }
          return { ok: true, status: 200, statusText: "OK", json: async () => body } as Response;
        }),
      );
      const client = makeClient();

      const result = await client.fetchScheduleData("imodel-1", "itwin-1");

      expect(result).not.toBeNull();
      expect(result!.schedule.id).toBe("sched-full");
      expect(result!.schedule.displayName).toBe("Bound Schedule");
      expect(result!.bindings).toHaveLength(1);

      const calls = (fetch as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0] as string);
      expect(calls.some((url: string) => url.includes("/schedules/sched-empty/tasks"))).toBe(false);
      expect(calls.some((url: string) => url.includes("/schedules/sched-full/tasks"))).toBe(true);
    });
  });

  describe("pagination", () => {
    it("fetches multiple pages using continuationToken", async () => {
      const fullPage = Array.from({ length: 10_000 }, (_, i) => ({
        ...TASK,
        id: `task-${i}`,
      }));
      const partialPage = [{ ...TASK, id: "task-last" }];

      let taskCallIndex = 0;
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
          let body: unknown;
          if (url.includes("/schedules?")) {
            body = { schedules: [SCHEDULE] };
          } else if (url.includes("/animation-bindings")) {
            body = { animationBindings: [] };
          } else if (url.includes("/tasks")) {
            if (taskCallIndex++ === 0) {
              body = { tasks: fullPage, nextPageToken: "page2-token" };
            } else {
              body = { tasks: partialPage };
            }
          } else if (url.includes("/appearance-profiles")) {
            body = { appearanceProfiles: [] };
          } else {
            body = {};
          }
          return { ok: true, status: 200, statusText: "OK", json: async () => body } as Response;
        }),
      );
      const client = makeClient();

      const result = await client.fetchScheduleData("imodel-1", "itwin-1");

      expect(result!.tasks).toHaveLength(10_001);

      // Verify the second task call used the continuation token
      const calls = (fetch as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0] as string);
      const taskCalls = calls.filter((u: string) => u.includes("/tasks"));
      expect(taskCalls[1]).toContain("$continuationToken=page2-token");
    });

    it("retries animation bindings with a smaller $top when the API rejects 50000", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
          let status = 200;
          let body: unknown;

          if (url.includes("/schedules?")) {
            body = { schedules: [SCHEDULE] };
          } else if (url.includes("/tasks")) {
            body = { tasks: [TASK] };
          } else if (url.includes("/appearance-profiles")) {
            body = { appearanceProfiles: [] };
          } else if (url.includes("/animation-bindings") && url.includes("$top=50000")) {
            status = 400;
            body = {
              error: {
                code: "InvalidSchedulesRequest",
                details: [
                  {
                    code: "InvalidValue",
                    message: "Top value is not positive, or exceeds maximum page size.",
                    target: "$top",
                  },
                ],
                message: "The request contains invalid properties.",
              },
            };
          } else if (url.includes("/animation-bindings") && url.includes("$top=10000")) {
            body = { animationBindings: [BINDING] };
          } else {
            body = {};
          }

          return {
            ok: status >= 200 && status < 300,
            status,
            statusText: status === 400 ? "" : "OK",
            json: async () => body,
          } as Response;
        }),
      );
      const client = makeClient();

      const result = await client.fetchScheduleData("imodel-1", "itwin-1");

      expect(result).not.toBeNull();
      expect(result!.bindings).toHaveLength(1);

      const calls = (fetch as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0] as string);
      const bindingCalls = calls.filter((u: string) => u.includes("/animation-bindings"));
      expect(bindingCalls).toHaveLength(2);
      expect(bindingCalls[0]).toContain("$top=50000");
      expect(bindingCalls[1]).toContain("$top=10000");
    });
  });

  describe("error handling", () => {
    it("retries on 401 with fresh token", async () => {
      vi.stubGlobal(
        "fetch",
        mockFetch([
          // First call → 401
          { status: 401, body: {} },
          // Retry with fresh token → 200
          { status: 200, body: { schedules: [] } },
        ]),
      );
      const client = makeClient();

      const result = await client.fetchScheduleData("imodel-1", "itwin-1");

      expect(result).toBeNull();
      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it("throws on non-retryable error", async () => {
      vi.stubGlobal(
        "fetch",
        mockFetch([{ status: 403, body: { error: "Forbidden" } }]),
      );
      const client = makeClient();

      await expect(client.fetchScheduleData("imodel-1", "itwin-1")).rejects.toThrow(
        /403/,
      );
    });
  });

  describe("date parsing", () => {
    it("derives schedule date range from task dates", async () => {
      const tasks = [
        {
          ...TASK,
          id: "t1",
          plannedStart: "2026-01-01T00:00:00Z",
          plannedFinish: "2026-06-01T00:00:00Z",
        },
        {
          ...TASK,
          id: "t2",
          plannedStart: "2026-03-01T00:00:00Z",
          plannedFinish: "2026-12-31T00:00:00Z",
        },
      ];

      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
          let body: unknown;
          if (url.includes("/schedules?")) {
            body = { schedules: [SCHEDULE] };
          } else if (url.includes("/animation-bindings")) {
            body = { animationBindings: [] };
          } else if (url.includes("/tasks")) {
            body = { tasks };
          } else if (url.includes("/appearance-profiles")) {
            body = { appearanceProfiles: [] };
          } else {
            body = {};
          }
          return { ok: true, status: 200, statusText: "OK", json: async () => body } as Response;
        }),
      );
      const client = makeClient();

      const result = await client.fetchScheduleData("imodel-1", "itwin-1");

      expect(result!.schedule.startDate).toEqual(
        new Date("2026-01-01T00:00:00Z"),
      );
      expect(result!.schedule.endDate).toEqual(
        new Date("2026-12-31T00:00:00Z"),
      );
    });
  });

  // T026: fetchStaticTransforms parses response correctly
  describe("fetchStaticTransforms", () => {
    it("parses static transforms response", async () => {
      vi.stubGlobal(
        "fetch",
        mockFetch([
          {
            status: 200,
            body: {
              animation3dTransforms: [
                {
                  id: "tf-1",
                  translation: { x: 10, y: 0, z: 5 },
                  rotation: { x: 0, y: 0, z: 0, w: 1 },
                },
                {
                  id: "tf-2",
                  translation: { x: -3, y: 7, z: 0 },
                  rotation: { x: 0.1, y: 0.2, z: 0.3, w: 0.9 },
                },
              ],
            },
          },
        ]),
      );
      const client = makeClient();

      const result = await client.fetchStaticTransforms("sched-1");

      expect(result.size).toBe(2);
      expect(result.get("tf-1")).toEqual({
        id: "tf-1",
        translation: { x: 10, y: 0, z: 5 },
        rotation: { x: 0, y: 0, z: 0, w: 1 },
      });
      expect(result.get("tf-2")!.rotation.w).toBe(0.9);
    });
  });

  // T038: fetchPaths3d parses path response with keyframes
  describe("fetchPaths3d", () => {
    it("parses path response with keyframes", async () => {
      vi.stubGlobal(
        "fetch",
        mockFetch([
          {
            status: 200,
            body: {
              keyframes: [
                {
                  pathId: "path-1",
                  position: { x: 0, y: 0, z: 0 },
                  rotation: { x: 0, y: 0, z: 0, w: 1 },
                  interpolation: "Linear",
                  distanceAlongPath: 0.0,
                },
                {
                  pathId: "path-1",
                  position: { x: 100, y: 50, z: 0 },
                  rotation: { x: 0, y: 0, z: 0, w: 1 },
                  interpolation: "Linear",
                  distanceAlongPath: 1.0,
                },
              ],
            },
          },
        ]),
      );
      const client = makeClient();

      const result = await client.fetchPaths3d("sched-1");

      expect(result.size).toBe(1);
      const path = result.get("path-1")!;
      expect(path.keyframes).toHaveLength(2);
      expect(path.keyframes[0].position.x).toBe(0);
      expect(path.keyframes[1].position.x).toBe(100);
      expect(path.keyframes[1].distanceAlongPath).toBe(1.0);
    });
  });

  // T039: fetchPathAssignments parses response
  describe("fetchPathAssignments", () => {
    it("parses path assignments response", async () => {
      vi.stubGlobal(
        "fetch",
        mockFetch([
          {
            status: 200,
            body: {
              animation3dPathAssignments: [
                {
                  id: "pa-1",
                  pathId: "path-1",
                  reverseDirection: false,
                },
                {
                  id: "pa-2",
                  pathId: "path-2",
                  reverseDirection: true,
                },
              ],
            },
          },
        ]),
      );
      const client = makeClient();

      const result = await client.fetchPathAssignments("sched-1");

      expect(result.size).toBe(2);
      expect(result.get("pa-1")).toEqual({
        id: "pa-1",
        pathId: "path-1",
        reverseDirection: false,
      });
      expect(result.get("pa-2")!.reverseDirection).toBe(true);
    });
  });

  describe("cursor pagination", () => {
    it("follows nextPageToken across multiple pages", async () => {
      let bindingCallIndex = 0;
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
          let body: unknown;
          if (url.includes("/schedules?")) {
            body = { schedules: [SCHEDULE] };
          } else if (url.includes("/animation-bindings")) {
            if (bindingCallIndex === 0) {
              body = {
                animationBindings: [{ ...BINDING, animatedEntityId: "0x1" }],
                nextPageToken: "token-page2",
              };
            } else if (bindingCallIndex === 1) {
              body = {
                animationBindings: [{ ...BINDING, animatedEntityId: "0x2" }],
                nextPageToken: "token-page3",
              };
            } else {
              body = {
                animationBindings: [{ ...BINDING, animatedEntityId: "0x3" }],
                // No nextPageToken — last page
              };
            }
            bindingCallIndex++;
          } else if (url.includes("/tasks")) {
            body = { tasks: [] };
          } else if (url.includes("/appearance-profiles")) {
            body = { appearanceProfiles: [] };
          } else {
            body = {};
          }
          return { ok: true, status: 200, statusText: "OK", json: async () => body } as Response;
        }),
      );
      const client = makeClient();

      const result = await client.fetchScheduleData("imodel-1", "itwin-1");

      expect(result!.bindings).toHaveLength(3);
      expect(result!.bindings[0].animatedEntityId).toBe("0x1");
      expect(result!.bindings[2].animatedEntityId).toBe("0x3");

      // Verify continuation tokens were passed in URLs
      const calls = (fetch as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0] as string);
      const bindingCalls = calls.filter((u: string) => u.includes("/animation-bindings"));
      expect(bindingCalls[0]).not.toContain("$continuationToken");
      expect(bindingCalls[1]).toContain("$continuationToken=token-page2");
      expect(bindingCalls[2]).toContain("$continuationToken=token-page3");
    });

    it("stops on empty first page", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
          let body: unknown;
          if (url.includes("/schedules?")) {
            body = { schedules: [SCHEDULE] };
          } else if (url.includes("/animation-bindings")) {
            body = { animationBindings: [] };
          } else if (url.includes("/tasks")) {
            body = { tasks: [] };
          } else if (url.includes("/appearance-profiles")) {
            body = { appearanceProfiles: [] };
          } else {
            body = {};
          }
          return { ok: true, status: 200, statusText: "OK", json: async () => body } as Response;
        }),
      );
      const client = makeClient();

      const result = await client.fetchScheduleData("imodel-1", "itwin-1");

      expect(result!.bindings).toHaveLength(0);
    });
  });
});
