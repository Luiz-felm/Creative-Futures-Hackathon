/**
 * Bidirectional mapping between tile features and iModel elements.
 *
 * Layer 3 — Scene Mapping.
 * Reference: specs/001-synchro-4d-schedules/data-model.md § SceneMappingEntry
 * Unity counterpart: Synchro4DSchedules.cs per-tile feature registration
 */
import type { AABB } from "./types.js";

/** Range of global feature slots assigned to a tile. */
export interface FeatureRange {
  readonly startSlot: number;
  readonly count: number;
}

export class SceneMapping {
  /** Element ID → set of global feature slot indices. */
  readonly elementToFeatures = new Map<string, Set<number>>();
  /** Global feature slot → element ID. */
  readonly featureToElement = new Map<number, string>();
  /** Element ID → accumulated bounding box. */
  readonly elementBounds = new Map<string, AABB>();
  /** Tile content reference → slot range (for cleanup on unload). */
  readonly #tileFeatures = new Map<object, FeatureRange>();

  #nextSlot = 0;

  /** Total number of unique elements registered. */
  get elementCount(): number {
    return this.elementToFeatures.size;
  }

  /** Total number of feature slots allocated. */
  get featureSlotCount(): number {
    return this.#nextSlot;
  }

  /**
   * Register all features from a loaded tile.
   *
   * @param tileRef Opaque tile content reference (used as key for unregister).
   * @param features Array of (elementId, bounds) pairs extracted from the tile.
   * @returns The allocated FeatureRange for this tile.
   */
  registerTileFeatures(
    tileRef: object,
    features: ReadonlyArray<{ elementId: string; bounds: AABB | null }>,
  ): FeatureRange {
    const startSlot = this.#nextSlot;
    const count = features.length;

    for (let i = 0; i < count; i++) {
      const slot = startSlot + i;
      const { elementId, bounds } = features[i];

      // Feature → element
      this.featureToElement.set(slot, elementId);

      // Element → features
      let featureSet = this.elementToFeatures.get(elementId);
      if (!featureSet) {
        featureSet = new Set<number>();
        this.elementToFeatures.set(elementId, featureSet);
      }
      featureSet.add(slot);

      // Accumulate bounds
      if (bounds) {
        this.#accumulateBounds(elementId, bounds);
      }
    }

    const range: FeatureRange = { startSlot, count };
    this.#tileFeatures.set(tileRef, range);
    this.#nextSlot += count;

    return range;
  }

  /** Unregister features from an unloaded tile. */
  unregisterTile(tileRef: object): void {
    const range = this.#tileFeatures.get(tileRef);
    if (!range) return;

    for (let slot = range.startSlot; slot < range.startSlot + range.count; slot++) {
      const elementId = this.featureToElement.get(slot);
      if (elementId) {
        const featureSet = this.elementToFeatures.get(elementId);
        if (featureSet) {
          featureSet.delete(slot);
          if (featureSet.size === 0) {
            this.elementToFeatures.delete(elementId);
          }
        }
      }
      this.featureToElement.delete(slot);
    }

    this.#tileFeatures.delete(tileRef);
  }

  /** Get all feature slots for an element. */
  getFeaturesForElement(elementId: string): ReadonlySet<number> | undefined {
    return this.elementToFeatures.get(elementId);
  }

  /** Get the element ID for a feature slot. */
  getElementForFeature(featureSlot: number): string | undefined {
    return this.featureToElement.get(featureSlot);
  }

  /** Accumulate a bounding box into the element's existing bounds. */
  #accumulateBounds(elementId: string, bounds: AABB): void {
    const existing = this.elementBounds.get(elementId);
    if (!existing) {
      this.elementBounds.set(elementId, {
        min: { ...bounds.min },
        max: { ...bounds.max },
      });
      return;
    }
    existing.min.x = Math.min(existing.min.x, bounds.min.x);
    existing.min.y = Math.min(existing.min.y, bounds.min.y);
    existing.min.z = Math.min(existing.min.z, bounds.min.z);
    existing.max.x = Math.max(existing.max.x, bounds.max.x);
    existing.max.y = Math.max(existing.max.y, bounds.max.y);
    existing.max.z = Math.max(existing.max.z, bounds.max.z);
  }
}
