/**
 * IndexedDB cache for schedule data — repeat visits skip API calls.
 *
 * Layer 1 — Data Pipeline (Cache).
 * Reference: specs/001-synchro-4d-schedules/spec.md US4
 *
 * Key: `{iModelId}/{changesetId}`
 * Store: Serialized ScheduleData (tasks, bindings, profiles).
 */
import type { ScheduleData, StaticTransform, PathAssignment, Path3D } from "./types.js";

const DB_NAME = "synchro4d-cache";
const DB_VERSION = 2;
const STORE_NAME = "schedules";

/** Serialize ScheduleData for storage (Map → Array). */
interface StoredScheduleData {
  schedule: ScheduleData["schedule"];
  tasks: ScheduleData["tasks"];
  bindings: ScheduleData["bindings"];
  profiles: Array<[string, ScheduleData["profiles"] extends ReadonlyMap<string, infer V> ? V : never]>;
  transforms: Array<[string, StaticTransform]>;
  pathAssignments: Array<[string, PathAssignment]>;
  paths: Array<[string, Path3D]>;
  storedAt: number;
}

export class ScheduleCache {
  #dbPromise: Promise<IDBDatabase> | null = null;

  /** Get cached schedule data, or null if not cached. */
  async getCached(
    iModelId: string,
    changesetId: string,
  ): Promise<ScheduleData | null> {
    const db = await this.#openDB();
    const key = `${iModelId}/${changesetId}`;

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const request = store.get(key);

      request.onsuccess = () => {
        const stored = request.result as StoredScheduleData | undefined;
        if (!stored) {
          resolve(null);
          return;
        }
        resolve(deserialize(stored));
      };
      request.onerror = () => reject(request.error);
    });
  }

  /** Store schedule data in the cache. */
  async putCache(
    iModelId: string,
    changesetId: string,
    data: ScheduleData,
  ): Promise<void> {
    const db = await this.#openDB();
    const key = `${iModelId}/${changesetId}`;
    const stored = serialize(data);

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const request = store.put(stored, key);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  /** Invalidate all cached data for an iModel. */
  async invalidate(iModelId: string): Promise<void> {
    const db = await this.#openDB();

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const request = store.openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (cursor) {
          const key = cursor.key as string;
          if (key.startsWith(`${iModelId}/`)) {
            cursor.delete();
          }
          cursor.continue();
        } else {
          resolve();
        }
      };
      request.onerror = () => reject(request.error);
    });
  }

  #openDB(): Promise<IDBDatabase> {
    if (this.#dbPromise) return this.#dbPromise;

    this.#dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        // Drop stale store on version bump (schema/format change)
        if (db.objectStoreNames.contains(STORE_NAME)) {
          db.deleteObjectStore(STORE_NAME);
        }
        db.createObjectStore(STORE_NAME);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    return this.#dbPromise;
  }
}

function serialize(data: ScheduleData): StoredScheduleData {
  return {
    schedule: {
      ...data.schedule,
      startDate: data.schedule.startDate,
      endDate: data.schedule.endDate,
    },
    tasks: data.tasks,
    bindings: data.bindings,
    profiles: [...data.profiles.entries()],
    transforms: [...data.transforms.entries()],
    pathAssignments: [...data.pathAssignments.entries()],
    paths: [...data.paths.entries()],
    storedAt: Date.now(),
  };
}

function deserialize(stored: StoredScheduleData): ScheduleData {
  return {
    schedule: {
      ...stored.schedule,
      startDate: new Date(stored.schedule.startDate),
      endDate: new Date(stored.schedule.endDate),
    },
    tasks: stored.tasks.map((t) => ({
      ...t,
      plannedStart: t.plannedStart ? new Date(t.plannedStart) : null,
      plannedFinish: t.plannedFinish ? new Date(t.plannedFinish) : null,
      actualStart: t.actualStart ? new Date(t.actualStart) : null,
      actualFinish: t.actualFinish ? new Date(t.actualFinish) : null,
    })),
    bindings: stored.bindings,
    profiles: new Map(stored.profiles),
    transforms: new Map(stored.transforms ?? []),
    pathAssignments: new Map(stored.pathAssignments ?? []),
    paths: new Map(stored.paths ?? []),
  };
}
