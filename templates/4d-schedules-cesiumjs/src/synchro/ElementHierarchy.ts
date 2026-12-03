/**
 * Resolves parent→child element hierarchy via iModel ECSQL RPC queries.
 *
 * Layer 1 — Data Pipeline (Hierarchy).
 * Reference: contracts/schedules-api.md § iModel RPC ECSQL Endpoint
 * Unity counterpart: Synchro4DSchedules.cs hierarchy resolution + SceneMapping.cs walk-UP
 *
 * Fetches parent chain via:
 *   SELECT ECInstanceId, Parent.Id FROM bis.Element WHERE Parent.Id IS NOT NULL
 * Builds both parent→children map (for walk-DOWN) and child→parent map (for walk-UP).
 */
import { MAX_HIERARCHY_DEPTH } from "./SchedulesConstants.js";

const RPC_PAGE_SIZE = 10_000;

export interface ElementHierarchyOptions {
  getAccessToken: () => Promise<string>;
  iTwinId: string;
  iModelId: string;
  changesetId: string;
}

/** Map of parent element ID → set of child element IDs. */
export type HierarchyMap = Map<string, Set<string>>;

/** Normalize an element ID to lowercase hex format "0x{hex}". */
export function normalizeId(raw: unknown): string {
  if (typeof raw === "bigint") return `0x${raw.toString(16)}`;
  if (typeof raw === "number") return `0x${raw.toString(16)}`;
  const str = String(raw);
  if (str.startsWith("0x") || str.startsWith("0X")) return str.toLowerCase();
  // Try to parse as decimal and convert to hex
  const num = parseInt(str, 10);
  if (!isNaN(num) && num >= 0) return `0x${num.toString(16)}`;
  return str;
}

export class ElementHierarchy {
  /** Parent → children map (for walk-DOWN propagation). */
  readonly parentToChildren: HierarchyMap = new Map();
  /** Child → parent map (for walk-UP ancestor lookup). */
  readonly childToParent = new Map<string, string>();

  /**
   * Fetch element hierarchy from iModel RPC endpoint.
   * Unity counterpart: ScheduleApiClient.cs FetchElementHierarchyCoroutine()
   */
  async fetch(options: ElementHierarchyOptions): Promise<void> {
    const { getAccessToken, iTwinId, iModelId, changesetId } = options;
    if (!changesetId) return;

    const rpcUrl =
      `https://api.bentley.com/imodel/rpc/v4/mode/1` +
      `/context/${encodeURIComponent(iTwinId)}` +
      `/imodel/${encodeURIComponent(iModelId)}` +
      `/changeset/${encodeURIComponent(changesetId)}` +
      `/IModelReadRpcInterface-3.7.0-queryRows`;

    const ecsql =
      "SELECT ECInstanceId, Parent.Id FROM bis.Element WHERE Parent.Id IS NOT NULL";

    let offset = 0;
    for (;;) {
      const token = await getAccessToken();

      // RPC protocol: JSON array [iModelRpcProps, DbQueryRequest]
      const body = JSON.stringify([
        {
          iTwinId,
          iModelId,
          changeset: { id: changesetId },
        },
        {
          kind: 1,        // ECSql
          query: ecsql,
          rowFormat: 1,   // UseECSqlPropertyNames
          convertClassIdsToClassNames: true,
          valueFormat: 0, // ECSqlNames
          limit: { offset, count: RPC_PAGE_SIZE },
        },
      ]);

      const response = await fetch(rpcUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "text/plain; charset=utf-8",
        },
        body,
      });

      if (!response.ok) {
        throw new Error(
          `Hierarchy RPC error ${response.status}: ${response.statusText}`,
        );
      }

      const json = (await response.json()) as { data?: unknown[] };
      const dataArray = json.data;
      if (!Array.isArray(dataArray) || dataArray.length === 0) break;

      for (const row of dataArray) {
        if (!Array.isArray(row) || row.length < 2) continue;
        const childId = normalizeId(row[0]);
        const parentId = normalizeId(row[1]);

        // Parent → children (for walk-DOWN)
        let children = this.parentToChildren.get(parentId);
        if (!children) {
          children = new Set<string>();
          this.parentToChildren.set(parentId, children);
        }
        children.add(childId);

        // Child → parent (for walk-UP)
        this.childToParent.set(childId, parentId);
      }

      offset += dataArray.length;
      if (dataArray.length < RPC_PAGE_SIZE) break;
    }
  }

  /**
   * Walk UP from a leaf element to find the first ancestor that is in
   * the `animatedIds` set. Returns the ancestor ID, or null if none found.
   * Unity counterpart: SceneMapping.cs RegisterTile() hierarchy walk.
   */
  findAnimatedAncestor(
    elementId: string,
    animatedIds: ReadonlySet<string>,
  ): string | null {
    let current = elementId;
    let depth = 0;
    while (depth < MAX_HIERARCHY_DEPTH) {
      const parentId = this.childToParent.get(current);
      if (!parentId) return null;
      if (animatedIds.has(parentId)) return parentId;
      current = parentId;
      depth++;
    }
    return null;
  }

  /**
   * Walk UP from a leaf element and return ALL ancestors that are in
   * the `animatedIds` set. Unity registers features under every animated
   * ancestor, not just the nearest one.
   */
  findAllAnimatedAncestors(
    elementId: string,
    animatedIds: ReadonlySet<string>,
  ): string[] {
    const results: string[] = [];
    let current = elementId;
    let depth = 0;
    while (depth < MAX_HIERARCHY_DEPTH) {
      const parentId = this.childToParent.get(current);
      if (!parentId) break;
      if (animatedIds.has(parentId)) results.push(parentId);
      current = parentId;
      depth++;
    }
    return results;
  }

  /**
   * Get all descendant element IDs for a given element (including itself).
   * Capped at MAX_HIERARCHY_DEPTH to prevent infinite loops.
   */
  getDescendants(elementId: string): Set<string> {
    const result = new Set<string>();
    const queue: Array<{ id: string; depth: number }> = [{ id: elementId, depth: 0 }];

    while (queue.length > 0) {
      const current = queue.shift()!;
      if (result.has(current.id)) continue;

      result.add(current.id);
      if (current.depth >= MAX_HIERARCHY_DEPTH) continue;

      const children = this.parentToChildren.get(current.id);
      if (children) {
        for (const child of children) {
          if (!result.has(child)) {
            queue.push({ id: child, depth: current.depth + 1 });
          }
        }
      }
    }

    return result;
  }
}
