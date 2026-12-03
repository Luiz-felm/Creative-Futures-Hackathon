/**
 * Paginated REST client for the Bentley Schedules API.
 *
 * Layer 1 — Data Pipeline.
 * Reference: specs/001-synchro-4d-schedules/contracts/schedules-api.md
 * Unity counterpart: ScheduleApiClient.cs
 */
import type {
  Schedule,
  Task,
  AnimationBinding,
  AppearanceProfile,
  AppearanceSettings,
  RGBA,
  ScheduleData,
  StaticTransform,
  Path3D,
  PathAssignment,
  Quaternion,
} from "./types.js";
import { ProfileAction, GrowthSimulationMode } from "./types.js";

const BASE_URL = "https://api.bentley.com/schedules";
/**
 * OData-style Accept header — matches Unreal's SchedulesImport.cpp.
 * The iTwin Platform "v1" Accept header (`application/vnd.bentley.itwin-platform.v1+json`)
 * uses a different response envelope that may omit `nextPageToken`.
 */
const ACCEPT_HEADER =
  "application/json;odata.metadata=minimal;odata.streaming=true";

const TASKS_PAGE_SIZE = 10_000;
const BINDINGS_PAGE_SIZE = 50_000;
/** NextGen schedules reject $top>10K; fall back to this. */
const BINDINGS_PAGE_SIZE_NEXTGEN = 10_000;

/** Convert API rotation (quaternion {x,y,z,w} or axis-angle {angle,x,y,z}) to Quaternion. */
function parseRotation(r: { x: number; y: number; z: number; w?: number; angle?: number }): Quaternion {
  if (r.w !== undefined) {
    return { x: r.x, y: r.y, z: r.z, w: r.w };
  }
  // Axis-angle: angle in degrees, (x,y,z) is the axis
  const angleDeg = r.angle ?? 0;
  const halfRad = (angleDeg * Math.PI) / 360;
  const len = Math.sqrt(r.x * r.x + r.y * r.y + r.z * r.z);
  if (len < 1e-10) {
    return { x: 0, y: 0, z: 0, w: 1 };
  }
  const s = Math.sin(halfRad) / len;
  return { x: r.x * s, y: r.y * s, z: r.z * s, w: Math.cos(halfRad) };
}

/** Options for creating the API client. */
export interface ScheduleApiClientOptions {
  /** Function that returns a current access token (without "Bearer " prefix). */
  getAccessToken: () => Promise<string>;
}

export class ScheduleApiClient {
  readonly #getAccessToken: () => Promise<string>;

  constructor(options: ScheduleApiClientOptions) {
    this.#getAccessToken = options.getAccessToken;
  }

  /** Fetch schedule data for the most viable schedule returned for an iModel. */
  async fetchScheduleData(iModelId: string, iTwinId: string): Promise<ScheduleData | null> {
    const schedules = await this.#listSchedules(iModelId, iTwinId);
    if (schedules.length === 0) return null;

    const { schedule, bindings: selectedBindings } =
      await this.#selectScheduleCandidate(schedules);

    const [tasks, bindings, profiles] = await Promise.all([
      this.#fetchTasks(schedule.id),
      selectedBindings !== null
        ? Promise.resolve(selectedBindings)
        : this.#fetchAnimationBindings(schedule.id),
      this.#fetchAppearanceProfiles(schedule.id),
    ]);

    // Derive schedule date range from tasks
    let startDate = new Date(8640000000000000); // max
    let endDate = new Date(-8640000000000000); // min
    for (const task of tasks) {
      const s = task.actualStart ?? task.plannedStart;
      const e = task.actualFinish ?? task.plannedFinish;
      if (s && s < startDate) startDate = s;
      if (e && e > endDate) endDate = e;
    }

    const profileMap = new Map<string, AppearanceProfile>();
    for (const p of profiles) {
      profileMap.set(p.id, p);
    }

    return {
      schedule: { ...schedule, startDate, endDate },
      tasks,
      bindings,
      profiles: profileMap,
      transforms: new Map(),
      pathAssignments: new Map(),
      paths: new Map(),
    };
  }

  /** Fetch static transforms for a schedule. Returns map of id → StaticTransform. */
  async fetchStaticTransforms(
    scheduleId: string,
  ): Promise<Map<string, StaticTransform>> {
    let data: Record<string, unknown>;
    try {
      data = await this.#fetchJson(
        `${BASE_URL}/${encodeURIComponent(scheduleId)}/animation-3d-transforms?$top=10000`,
      );
    } catch {
      return new Map();
    }    
    const raw = data.animation3dTransforms as Array<{
      id: string;
      translation: { x: number; y: number; z: number };
      rotation: { x: number; y: number; z: number; w: number };
    }> | undefined;
    if (!raw) return new Map();
    const result = new Map<string, StaticTransform>();
    for (const t of raw) {
      result.set(t.id, {
        id: t.id,
        translation: { x: t.translation.x, y: t.translation.y, z: t.translation.z },
        rotation: { x: t.rotation.x, y: t.rotation.y, z: t.rotation.z, w: t.rotation.w },
      });
    }
    return result;
  }

  /** Fetch 3D path definitions for a schedule. Returns map of id → Path3D.
   *  API returns a flat keyframe array; each entry has a `pathId`. We group by pathId. */
  async fetchPaths3d(scheduleId: string): Promise<Map<string, Path3D>> {
    let data: Record<string, unknown>;
    try {
      data = await this.#fetchJson(
        `${BASE_URL}/${encodeURIComponent(scheduleId)}/animation-3d-paths/keyframes?$top=10000`,
      );
    } catch {
      return new Map();
    }
    const raw = data.keyframes as Array<{
      pathId: string;
      position: { x: number; y: number; z: number };
      rotation: { x: number; y: number; z: number; w?: number; angle?: number };
      interpolation: string;
      distanceAlongPath?: number;
      time?: number;
    }> | undefined;
    if (!raw) return new Map();

    // Group flat keyframe list by pathId
    const grouped = new Map<string, Path3D["keyframes"][number][]>();
    for (const kf of raw) {
      const rotation = parseRotation(kf.rotation);
      const distanceAlongPath =
        typeof kf.distanceAlongPath === "number"
          ? kf.distanceAlongPath
          : typeof kf.time === "number"
            ? kf.time
            : 0;
      const parsed = {
        position: { x: kf.position.x, y: kf.position.y, z: kf.position.z },
        rotation,
        interpolation: kf.interpolation as "Linear" | "Spline",
        distanceAlongPath,
      };
      let arr = grouped.get(kf.pathId);
      if (!arr) {
        arr = [];
        grouped.set(kf.pathId, arr);
      }
      arr.push(parsed);
    }

    const result = new Map<string, Path3D>();
    for (const [id, keyframes] of grouped) {
      keyframes.sort((left, right) => left.distanceAlongPath - right.distanceAlongPath);
      result.set(id, { id, keyframes });
    }
    return result;
  }

  /** Fetch path assignments for a schedule. Returns map of id → PathAssignment. */
  async fetchPathAssignments(
    scheduleId: string,
  ): Promise<Map<string, PathAssignment>> {
    let data: Record<string, unknown>;
    try {
      data = await this.#fetchJson(
        `${BASE_URL}/${encodeURIComponent(scheduleId)}/animation-3d-path-assignments?$top=10000`,
      );
    } catch {
      return new Map();
    }
    const raw = data.animation3dPathAssignments as Array<{
      id: string;
      pathId: string;
      reverseDirection: boolean;
    }> | undefined;
    if (!raw) return new Map();
    const result = new Map<string, PathAssignment>();
    for (const pa of raw) {
      result.set(pa.id, {
        id: pa.id,
        pathId: pa.pathId,
        reverseDirection: pa.reverseDirection,
      });
    }
    return result;
  }

  // ── Private helpers ──────────────────────────────────────────

  async #selectScheduleCandidate(
    schedules: Schedule[],
  ): Promise<{ schedule: Schedule; bindings: AnimationBinding[] | null }> {
    if (schedules.length === 1) {
      return { schedule: schedules[0], bindings: null };
    }

    const candidates = await Promise.all(
      schedules.map(async (schedule, index) => ({
        index,
        schedule,
        bindings: await this.#fetchAnimationBindings(schedule.id),
      })),
    );

    let selected = candidates[0];
    for (const candidate of candidates.slice(1)) {
      if (candidate.bindings.length > selected.bindings.length) {
        selected = candidate;
      }
    }

    return { schedule: selected.schedule, bindings: selected.bindings };
  }

  async #listSchedules(iModelId: string, iTwinId: string): Promise<Schedule[]> {
    const data = await this.#fetchJson(
      `${BASE_URL}?iTwinId=${encodeURIComponent(iTwinId)}&iModelId=${encodeURIComponent(iModelId)}`,
    );
    return ((data.schedules as RawSchedule[] | undefined) ?? []).map((s) => ({
      id: s.id,
      displayName: s.displayName ?? s.name ?? s.title ?? "Schedule",
      iTwinId: s.iTwinId,
      iModelId: s.iModelId,
      startDate: new Date(0),
      endDate: new Date(0),
    }));
  }

  async #fetchTasks(scheduleId: string): Promise<Task[]> {
    const raw = await this.#fetchPaginated<RawTask>(
      `${BASE_URL}/${encodeURIComponent(scheduleId)}/tasks`,
      "tasks",
      TASKS_PAGE_SIZE,
    );
    return raw.map(parseTask);
  }

  async #fetchAnimationBindings(
    scheduleId: string,
  ): Promise<AnimationBinding[]> {
    return this.#fetchPaginated<AnimationBinding>(
      `${BASE_URL}/${encodeURIComponent(scheduleId)}/animation-bindings`,
      "animationBindings",
      BINDINGS_PAGE_SIZE,
    );
  }

  async #fetchAppearanceProfiles(
    scheduleId: string,
  ): Promise<AppearanceProfile[]> {
    const data = await this.#fetchJson(
      `${BASE_URL}/${encodeURIComponent(scheduleId)}/appearance-profiles`,
    );
    return (data.appearanceProfiles as RawAppearanceProfile[]).map(
      parseAppearanceProfile,
    );
  }

  /**
   * Cursor-based pagination with multiple pagination signal support.
   *
   * The Bentley Schedules API supports two response formats depending on
   * the Accept header:
   *   - OData format: `nextPageToken` field + `$continuationToken` param
   *   - iTwin Platform v1: `_links.next.href` full URL
   *
   * We check both and follow whichever is present. If neither exists,
   * pagination is complete.
   *
   * Unreal reference: SchedulesImport.cpp — uses OData Accept header and
   * `$continuationToken` / `nextPageToken`.
   *
   * NextGen schedule fallback: if `$top=50000` returns an
   * `InvalidSchedulesRequest` / `InvalidValue` / `Top value` error,
   * the page size is reduced to 10,000 and the request is retried.
   */
  async #fetchPaginated<T>(
    baseUrl: string,
    key: string,
    pageSize: number,
  ): Promise<T[]> {
    const results: T[] = [];
    let effectivePageSize = pageSize;

    // First request URL is built from baseUrl + $top
    const separator = baseUrl.includes("?") ? "&" : "?";
    let nextUrl: string | null = `${baseUrl}${separator}$top=${effectivePageSize}`;

    while (nextUrl) {
      let data: Record<string, unknown>;
      try {
        data = await this.#fetchJson(nextUrl);
      } catch (err) {
        // NextGen schedule fallback: $top too large → retry with 10K
        if (
          effectivePageSize > BINDINGS_PAGE_SIZE_NEXTGEN &&
          err instanceof Error &&
          this.#isTopPageSizeError(err.message)
        ) {
          effectivePageSize = BINDINGS_PAGE_SIZE_NEXTGEN;
          nextUrl = `${baseUrl}${separator}$top=${effectivePageSize}`;
          continue;
        }
        throw err;
      }

      const page = data[key] as T[];
      if (!Array.isArray(page) || page.length === 0) break;
      results.push(...page);

      // Determine next page URL from response signals
      nextUrl = this.#extractNextPageUrl(data, baseUrl, effectivePageSize);
    }
    return results;
  }

  /**
   * Extract the next page URL from the API response.
   * Checks (in priority order):
   *   1. `nextPageToken` → build URL with `$continuationToken`
   *   2. `_links.next.href` → use full URL directly
   * Returns null if no more pages.
   */
  #extractNextPageUrl(
    data: Record<string, unknown>,
    baseUrl: string,
    pageSize: number,
  ): string | null {
    // Signal 1: OData-style nextPageToken
    const nextToken = data.nextPageToken as string | undefined;
    if (nextToken) {
      const sep = baseUrl.includes("?") ? "&" : "?";
      return `${baseUrl}${sep}$top=${pageSize}&$continuationToken=${encodeURIComponent(nextToken)}`;
    }

    // Signal 2: iTwin Platform _links.next.href (full URL)
    const links = data._links as Record<string, { href?: string }> | undefined;
    const linksNextHref = links?.next?.href;
    if (linksNextHref) {
      return linksNextHref;
    }

    return null;
  }

  #isTopPageSizeError(message: string): boolean {
    return (
      message.includes("InvalidSchedulesRequest") &&
      message.includes("InvalidValue") &&
      message.includes("Top value")
    );
  }

  async #buildApiErrorMessage(response: Response): Promise<string> {
    const prefix = `Schedules API error ${response.status}: ${response.statusText}`;

    try {
      const body = await response.json();
      if (body !== null && body !== undefined) {
        return `${prefix} ${JSON.stringify(body)}`;
      }
    } catch {
      // Fall through to text parsing when the response body is not JSON.
    }

    try {
      const text = await response.text();
      if (text.trim().length > 0) {
        return `${prefix} ${text.trim()}`;
      }
    } catch {
      // Ignore response body parsing errors and fall back to the status line.
    }

    return prefix;
  }

  async #fetchJson(url: string): Promise<Record<string, unknown>> {
    const token = await this.#getAccessToken();
    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: ACCEPT_HEADER,
      },
    });

    if (response.status === 401) {
      // Token may have expired — get a fresh one and retry once
      const freshToken = await this.#getAccessToken();
      const retry = await fetch(url, {
        headers: {
          Authorization: `Bearer ${freshToken}`,
          Accept: ACCEPT_HEADER,
        },
      });
      if (!retry.ok) {
        throw new Error(await this.#buildApiErrorMessage(retry));
      }
      return (await retry.json()) as Record<string, unknown>;
    }

    if (!response.ok) {
      throw new Error(await this.#buildApiErrorMessage(response));
    }
    return (await response.json()) as Record<string, unknown>;
  }
}

// ── Raw API response shapes (internal) ─────────────────────────

interface RawSchedule {
  id: string;
  displayName?: string;
  name?: string;
  title?: string;
  iTwinId: string;
  iModelId: string;
}

interface RawTask {
  id: string;
  name: string;
  parentId: string | null;
  plannedStart: string | null;
  plannedFinish: string | null;
  actualStart: string | null;
  actualFinish: string | null;
}

interface RawAppearanceSettings {
  color: string;
  useOriginalColor: boolean;
  transparency?: number;
  startTransparency?: number;
  finishTransparency?: number;
  useOriginalTransparency: boolean;
}

interface RawGrowthSimulation {
  mode: string;
  simulateAsRemove: boolean;
  pauseAtGrowthPoint: number;
  customDirection: { x: number; y: number; z: number };
}

interface RawAppearanceProfile {
  id: string;
  name: string;
  action: string;
  startAppearance: RawAppearanceSettings | null;
  activeAppearance: RawAppearanceSettings | null;
  finishAppearance?: RawAppearanceSettings | null;
  endAppearance?: RawAppearanceSettings | null;
  growthSimulation: RawGrowthSimulation | null;
}

// ── Parsers ────────────────────────────────────────────────────

function parseTask(raw: RawTask): Task {
  return {
    id: raw.id,
    name: raw.name,
    parentId: raw.parentId,
    plannedStart: raw.plannedStart ? new Date(raw.plannedStart) : null,
    plannedFinish: raw.plannedFinish ? new Date(raw.plannedFinish) : null,
    actualStart: raw.actualStart ? new Date(raw.actualStart) : null,
    actualFinish: raw.actualFinish ? new Date(raw.actualFinish) : null,
  };
}

/**
 * Parse a hex color string (e.g. "#00ff00", "#FF0000FF") to RGBA.
 * Falls back to opaque white if the string is malformed.
 * Unity counterpart: ColorUtility.TryParseHtmlString(color)
 */
function parseHexColor(hex: string): RGBA {
  if (!hex || typeof hex !== "string") return { r: 255, g: 255, b: 255, a: 255 };
  const h = hex.startsWith("#") ? hex.slice(1) : hex;
  if (h.length === 6) {
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      a: 255,
    };
  }
  if (h.length === 8) {
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      a: parseInt(h.slice(6, 8), 16),
    };
  }
  return { r: 255, g: 255, b: 255, a: 255 };
}

/** Parse raw appearance settings, converting hex color string → RGBA. */
function parseAppearanceSettings(
  raw: RawAppearanceSettings | null | undefined,
): AppearanceSettings | null {
  if (!raw) return null;
  return {
    color: parseHexColor(raw.color),
    useOriginalColor: raw.useOriginalColor,
    // Active appearances use startTransparency instead of transparency
    transparency: raw.transparency ?? raw.startTransparency ?? 0,
    useOriginalTransparency: raw.useOriginalTransparency,
    finishTransparency: raw.finishTransparency,
  };
}

function parseAppearanceProfile(raw: RawAppearanceProfile): AppearanceProfile {
  const gs = raw.growthSimulation;
  return {
    id: raw.id,
    name: raw.name,
    action: raw.action as ProfileAction,
    startAppearance: parseAppearanceSettings(raw.startAppearance),
    activeAppearance: parseAppearanceSettings(raw.activeAppearance),
    endAppearance: parseAppearanceSettings(raw.finishAppearance ?? raw.endAppearance),
    growthSimulation: gs
      ? {
          mode: gs.mode as GrowthSimulationMode,
          simulateAsRemove: gs.simulateAsRemove,
          pauseAtGrowthPoint: gs.pauseAtGrowthPoint,
          customDirection: gs.customDirection,
        }
      : null,
  };
}
