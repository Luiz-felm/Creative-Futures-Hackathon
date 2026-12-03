/**
 * IndexedDB cache for extracted GLB meshes — avoids re-fetching element
 * geometry from the iModel RPC on every page load.
 *
 * Key: `{iModelId}/{changesetId}/{elementId}`
 * Store: GLB bytes (Uint8Array) + centroid in iModel coordinates.
 */
import type { ElementMeshResult } from "./ElementMeshExtractor.js";

const DB_NAME = "synchro4d-glb-cache";
const DB_VERSION = 6;
const STORE_NAME = "glbs";
const MATERIALS_STORE = "materials";

interface StoredGlbEntry {
  /** GLB binary */
  glb: ArrayBuffer;
  /** Centroid in iModel space */
  centroidIModel: { x: number; y: number; z: number };
  /** Timestamp for potential future TTL eviction */
  storedAt: number;
}

/** Serialized material maps cached per iModel changeset. */
export interface StoredMaterialEntry {
  materialMap: [string, unknown][];
  elementMaterialMap: [string, string[]][];
  storedAt: number;
}

export class GlbCache {
  #dbPromise: Promise<IDBDatabase> | null = null;

  /** Retrieve a cached GLB for the given element, or null if not cached. */
  async get(
    iModelId: string,
    changesetId: string,
    elementId: string,
  ): Promise<ElementMeshResult | null> {
    const db = await this.#openDB();
    const key = `${iModelId}/${changesetId}/${elementId}`;

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const request = store.get(key);

      request.onsuccess = () => {
        const stored = request.result as StoredGlbEntry | undefined;
        if (!stored) {
          resolve(null);
          return;
        }
        resolve({
          glb: new Uint8Array(stored.glb),
          centroidIModel: stored.centroidIModel,
        });
      };
      request.onerror = () => reject(request.error);
    });
  }

  /** Store a GLB extraction result in the cache. */
  async put(
    iModelId: string,
    changesetId: string,
    elementId: string,
    result: ElementMeshResult,
  ): Promise<void> {
    const db = await this.#openDB();
    const key = `${iModelId}/${changesetId}/${elementId}`;

    const stored: StoredGlbEntry = {
      glb: (result.glb.buffer as ArrayBuffer).slice(
        result.glb.byteOffset,
        result.glb.byteOffset + result.glb.byteLength,
      ),
      centroidIModel: result.centroidIModel,
      storedAt: Date.now(),
    };

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const request = store.put(stored, key);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  /** Store a "no geometry" sentinel so we don't re-fetch empty elements. */
  async putEmpty(
    iModelId: string,
    changesetId: string,
    elementId: string,
  ): Promise<void> {
    const db = await this.#openDB();
    const key = `${iModelId}/${changesetId}/${elementId}`;

    const stored: StoredGlbEntry = {
      glb: new ArrayBuffer(0),
      centroidIModel: { x: 0, y: 0, z: 0 },
      storedAt: Date.now(),
    };

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const request = store.put(stored, key);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  /** Check whether an element is cached as having no geometry. */
  isEmptySentinel(result: ElementMeshResult): boolean {
    return result.glb.byteLength === 0;
  }

  /** Invalidate all cached GLBs for an iModel. */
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

  /** Retrieve cached material maps for an iModel changeset, or null. */
  async getMaterials(
    iModelId: string,
    changesetId: string,
  ): Promise<StoredMaterialEntry | null> {
    const db = await this.#openDB();
    const key = `${iModelId}/${changesetId}`;

    return new Promise((resolve, reject) => {
      const tx = db.transaction(MATERIALS_STORE, "readonly");
      const store = tx.objectStore(MATERIALS_STORE);
      const request = store.get(key);

      request.onsuccess = () => {
        const stored = request.result as StoredMaterialEntry | undefined;
        resolve(stored ?? null);
      };
      request.onerror = () => reject(request.error);
    });
  }

  /** Cache material maps for an iModel changeset. */
  async putMaterials(
    iModelId: string,
    changesetId: string,
    materialMap: Map<string, unknown>,
    elementMaterialMap: Map<string, string[]>,
  ): Promise<void> {
    const db = await this.#openDB();
    const key = `${iModelId}/${changesetId}`;

    const stored: StoredMaterialEntry = {
      materialMap: Array.from(materialMap.entries()),
      elementMaterialMap: Array.from(elementMaterialMap.entries()),
      storedAt: Date.now(),
    };

    return new Promise((resolve, reject) => {
      const tx = db.transaction(MATERIALS_STORE, "readwrite");
      const store = tx.objectStore(MATERIALS_STORE);
      const request = store.put(stored, key);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  #openDB(): Promise<IDBDatabase> {
    if (this.#dbPromise) return this.#dbPromise;

    this.#dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (db.objectStoreNames.contains(STORE_NAME)) {
          db.deleteObjectStore(STORE_NAME);
        }
        db.createObjectStore(STORE_NAME);
        if (!db.objectStoreNames.contains(MATERIALS_STORE)) {
          db.createObjectStore(MATERIALS_STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    return this.#dbPromise;
  }
}
