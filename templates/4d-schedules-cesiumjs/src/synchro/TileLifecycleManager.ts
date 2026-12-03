/**
 * Hooks tileset tile-load/tile-unload events to register features in SceneMapping
 * and apply per-feature colors via CesiumJS built-in batch table system.
 *
 * Layer 3 — Tile Lifecycle.
 * Reference: spike.ts feature enumeration, data-model.md § SceneMappingEntry
 * Unity counterpart: CesiumTilesetSchedules.cs tile lifecycle hooks + SceneMapping.cs walk-UP
 *
 * CesiumJS API:
 *   tileset.tileLoad.addEventListener(tile => ...)
 *   tileset.tileUnload.addEventListener(tile => ...)
 *   tile.content.featuresLength
 *   tile.content.getFeature(i).getProperty("element") → BigInt ECInstanceId
 *   feature.color = Cesium.Color  (per-tile batch table — no global texture needed)
 *   feature.show = boolean
 *
 * Hierarchy walk-UP (Unity counterpart: SceneMapping.cs RegisterTile):
 *   Animation bindings reference parent assembly IDs, but tile geometry contains
 *   leaf element IDs. On tile load, each leaf element walks UP the hierarchy to
 *   find the nearest ancestor that has a timeline (animated entity). The leaf
 *   feature is then registered under that ancestor's ID for animation.
 */
import type { AABB, ElementVisualState } from "./types.js";
import type { NonAnimatedMode } from "./types.js";
import type { SceneMapping } from "./SceneMapping.js";
import type { ElementHierarchy } from "./ElementHierarchy.js";
import { normalizeId } from "./ElementHierarchy.js";

// CesiumJS types (minimal shapes to avoid importing full Cesium for typing)
interface CesiumColor {
  red: number;
  green: number;
  blue: number;
  alpha: number;
}

interface CesiumFeature {
  show: boolean;
  color: CesiumColor;
  getProperty(name: string): unknown;
}

interface CesiumTile {
  content: {
    featuresLength: number;
    getFeature(index: number): CesiumFeature;
  };
  boundingSphere?: { center: { x: number; y: number; z: number }; radius: number };
}

interface CesiumTileset {
  tileLoad: { addEventListener(callback: (tile: CesiumTile) => void): () => void };
  tileUnload: { addEventListener(callback: (tile: CesiumTile) => void): () => void };
  tileVisible: { addEventListener(callback: (tile: CesiumTile) => void): () => void };
}

interface CesiumColorConstructor {
  fromBytes(r: number, g: number, b: number, a: number): CesiumColor;
  WHITE: CesiumColor;
}

interface CesiumNamespace {
  Color: CesiumColorConstructor;
}

/** A live feature reference for a loaded tile, mapped to its animated element. */
interface LiveFeatureEntry {
  readonly feature: CesiumFeature;
  /** The animated element ID this feature is registered under (may be an ancestor). */
  readonly animatedElementId: string;
}

export class TileLifecycleManager {
  readonly #sceneMapping: SceneMapping;
  readonly #removeListeners: Array<() => void> = [];
  /** Tile content → list of live feature entries. */
  readonly #loadedTiles = new Map<object, LiveFeatureEntry[]>();
  /** Tile content → list of non-animated {feature, elementId} entries in that tile. */
  readonly #nonAnimatedTileFeatures = new Map<object, Array<{ feature: CesiumFeature; elementId: string }>>();
  /** Animated element ID → set of CesiumJS feature objects currently loaded. */
  readonly #elementFeatures = new Map<string, Set<CesiumFeature>>();
  /** Current element visual states (set by the animator). */
  #elementStates: ReadonlyMap<string, ElementVisualState> | null = null;
  #Cesium: CesiumNamespace | null = null;
  /** Element hierarchy for walk-UP ancestor lookup. */
  #hierarchy: ElementHierarchy | null = null;
  /** Set of element IDs that have timelines (animated entities). */
  #animatedElementIds: ReadonlySet<string> | null = null;
  /** Features that are not animated (no timeline). */
  readonly #nonAnimatedFeatures = new Set<CesiumFeature>();
  /** Display mode for non-animated elements. */
  #nonAnimatedMode: NonAnimatedMode = "Normal";
  /** Counter to limit color log spam. */
  #colorLogCount = 0;
  /** SPIKE: element IDs that have transform keyframes (would need extraction). */
  #extractableElementIds: ReadonlySet<string> | null = null;
  /** SPIKE: whether to highlight extractable elements in magenta. */
  #spikeHighlightExtracts = false;
  /** Element IDs whose GLB copies have been extracted — tileset features are always hidden. */
  #extractedElementIds: ReadonlySet<string> | null = null;
  /** SPIKE: element ID → tile bounding sphere center in ECEF (last-seen tile). */
  readonly #elementTileCenters = new Map<string, { x: number; y: number; z: number }>();
  /** SPIKE: element ID → tile bounding sphere radius (last-seen tile). */
  readonly #elementTileRadii = new Map<string, number>();

  constructor(sceneMapping: SceneMapping) {
    this.#sceneMapping = sceneMapping;
  }

  /** Set the CesiumJS namespace (needed for Color construction). */
  setCesium(cesium: CesiumNamespace): void {
    this.#Cesium = cesium;
  }

  /** Set the element hierarchy and animated element IDs for walk-UP resolution. */
  setHierarchy(
    hierarchy: ElementHierarchy,
    animatedElementIds: ReadonlySet<string>,
  ): void {
    this.#hierarchy = hierarchy;
    this.#animatedElementIds = animatedElementIds;
  }

  /** Update the current element states reference (called by animator). */
  setElementStates(states: ReadonlyMap<string, ElementVisualState>): void {
    this.#elementStates = states;
  }

  /** Set the display mode for non-animated elements. */
  setNonAnimatedMode(mode: NonAnimatedMode): void {
    this.#nonAnimatedMode = mode;
  }

  /** SPIKE: Set element IDs that have transform keyframes (extractable). */
  setExtractableElementIds(ids: ReadonlySet<string>): void {
    this.#extractableElementIds = ids;
  }

  /** SPIKE: Toggle magenta highlight for extractable elements. */
  setSpikeHighlightExtracts(enabled: boolean): void {
    this.#spikeHighlightExtracts = enabled;
  }

  /** SPIKE: Get the current highlight state. */
  get spikeHighlightExtracts(): boolean {
    return this.#spikeHighlightExtracts;
  }

  /** SPIKE: Get extractable element count. */
  get extractableElementCount(): number {
    return this.#extractableElementIds?.size ?? 0;
  }

  /** Register element IDs whose GLB copies have been extracted.
   *  Their tileset features will always be hidden (GLB takes over). */
  setExtractedElementIds(ids: ReadonlySet<string>): void {
    this.#extractedElementIds = ids;
  }

  /** Attach tile-visible/tile-unload listeners to a tileset.
   *
   * Uses `tileVisible` instead of `tileLoad` because:
   * - `tileLoad` only fires once when a tile's content first loads.
   *   Tiles loaded before `attach()` is called are never processed.
   * - `tileVisible` fires every frame for every rendered tile, so it
   *   catches already-loaded tiles AND re-applies states when CesiumJS
   *   swaps LOD tiles during camera movement.
   */
  attach(tileset: CesiumTileset): void {
    const removeVisible = tileset.tileVisible.addEventListener((tile) => {
      this.#onTileVisible(tile);
    });
    const removeUnload = tileset.tileUnload.addEventListener((tile) => {
      this.#onTileUnload(tile);
    });
    this.#removeListeners.push(removeVisible, removeUnload);
  }

  /** Remove all listeners and cleanup. */
  detach(): void {
    for (const remove of this.#removeListeners) {
      remove();
    }
    this.#removeListeners.length = 0;
    this.#loadedTiles.clear();
    this.#nonAnimatedTileFeatures.clear();
    this.#nonAnimatedFeatures.clear();
    this.#elementFeatures.clear();
  }

  /** Apply a visual state to all loaded features of a specific element. */
  applyElementState(elementId: string, state: ElementVisualState): void {
    const features = this.#elementFeatures.get(elementId);
    if (!features || !this.#Cesium) return;
    for (const feature of features) {
      this.#applyStateToFeature(feature, state, elementId);
    }
  }

  /** Apply visual states to ALL loaded features. */
  applyAllStates(states: ReadonlyMap<string, ElementVisualState>): void {
    if (!this.#Cesium) return;
    for (const [elementId, features] of this.#elementFeatures) {
      const state = states.get(elementId);
      if (!state) continue;
      for (const feature of features) {
        this.#applyStateToFeature(feature, state, elementId);
      }
    }
  }

  /** Get all element IDs that have loaded features. */
  getLoadedElementIds(): IterableIterator<string> {
    return this.#elementFeatures.keys();
  }

  /**
   * Resolve a leaf element ID to ALL animated elements it belongs to.
   * Unity counterpart: SceneMapping.cs RegisterTile() hierarchy walk.
   *
   * Returns ancestors FIRST, leaf LAST so that when #reapplyStates iterates
   * entries sequentially, the leaf's own state overwrites ancestor states
   * (last-write-wins → leaf takes precedence, matching Unity).
   */
  #resolveAnimatedElements(leafElementId: string): string[] {
    const results: string[] = [];

    // Ancestors first (lower priority — overwritten by leaf)
    if (this.#hierarchy && this.#animatedElementIds) {
      const ancestors = this.#hierarchy.findAllAnimatedAncestors(
        leafElementId,
        this.#animatedElementIds,
      );
      results.push(...ancestors);
    }

    // Leaf last (highest priority — last-write-wins)
    if (this.#animatedElementIds?.has(leafElementId)) {
      results.push(leafElementId);
    }

    return results;
  }

  /**
   * Called every frame for each visible tile.
   * - First visit: register features and resolve hierarchy (like tileLoad).
   * - Subsequent visits: re-apply current animation state (fast path).
   */
  #onTileVisible(tile: CesiumTile): void {
    const content = tile.content;
    const count = content.featuresLength;
    if (count === 0) return;

    // Fast path: tile already registered → just re-apply current states
    if (this.#loadedTiles.has(content) || this.#nonAnimatedTileFeatures.has(content)) {
      this.#reapplyStates(content);
      return;
    }

    // First visit: full registration (same as old tileLoad handler)
    const entries: LiveFeatureEntry[] = [];
    const nonAnimatedInTile: Array<{ feature: CesiumFeature; elementId: string }> = [];
    const sceneMappingFeatures: Array<{ elementId: string; bounds: AABB | null }> = [];
    const bounds = this.#tileBoundsToAABB(tile);
    const tileCenter = tile.boundingSphere?.center;

    for (let i = 0; i < count; i++) {
      const feature = content.getFeature(i);
      const elementRaw = feature.getProperty("element");
      if (elementRaw == null) {
        continue;
      }
      // Normalize to consistent "0x{hex}" format
      const leafElementId = normalizeId(elementRaw);

      sceneMappingFeatures.push({ elementId: leafElementId, bounds });

      // Resolve: which animated elements does this leaf belong to?
      // Register under ALL ancestors with timelines (matching Unity behavior).
      const animatedElementIds = this.#resolveAnimatedElements(leafElementId);
      if (animatedElementIds.length === 0) {
        // Non-animated feature — track for mode styling
        nonAnimatedInTile.push({ feature, elementId: leafElementId });
        this.#nonAnimatedFeatures.add(feature);
        this.#applyNonAnimatedMode(feature);
        continue;
      }      

      for (const animatedElementId of animatedElementIds) {
        entries.push({ feature, animatedElementId });
        // SPIKE: record tile center for coordinate diagnostics
        if (tileCenter) this.#elementTileCenters.set(animatedElementId, tileCenter);
        if (tile.boundingSphere) this.#elementTileRadii.set(animatedElementId, tile.boundingSphere.radius);

        // Track in animated element → features map
        let featureSet = this.#elementFeatures.get(animatedElementId);
        if (!featureSet) {
          featureSet = new Set();
          this.#elementFeatures.set(animatedElementId, featureSet);
        }
        featureSet.add(feature);
      }
    }

    // Register in SceneMapping for AABB tracking (uses leaf IDs)
    if (sceneMappingFeatures.length > 0) {
      this.#sceneMapping.registerTileFeatures(content, sceneMappingFeatures);
    }

    // Store non-animated features for this tile (for fast-path reapply)
    if (nonAnimatedInTile.length > 0) {
      this.#nonAnimatedTileFeatures.set(content, nonAnimatedInTile);
    }

    if (entries.length === 0) {
      return;
    }
    this.#loadedTiles.set(content, entries);

    // Apply current animation state to newly loaded features
    if (this.#elementStates && this.#Cesium) {
      for (const entry of entries) {
        const state = this.#elementStates.get(entry.animatedElementId);
        if (state) {
          this.#applyStateToFeature(entry.feature, state, entry.animatedElementId);
        }
      }
    }
  }

  #onTileUnload(tile: CesiumTile): void {
    const content = tile.content;
    const entries = this.#loadedTiles.get(content);
    if (entries) {
      // Remove features from animated element → features map
      for (const entry of entries) {
        const featureSet = this.#elementFeatures.get(entry.animatedElementId);
        if (featureSet) {
          featureSet.delete(entry.feature);
          if (featureSet.size === 0) {
            this.#elementFeatures.delete(entry.animatedElementId);
          }
        }
      }
      this.#loadedTiles.delete(content);
    }
    // Clean up non-animated features for this tile
    const naEntries = this.#nonAnimatedTileFeatures.get(content);
    if (naEntries) {
      for (const { feature } of naEntries) {
        this.#nonAnimatedFeatures.delete(feature);
      }
      this.#nonAnimatedTileFeatures.delete(content);
    }
    this.#sceneMapping.unregisterTile(content);
  }

  /** Re-apply current animation states to an already-registered tile's features. */
  #reapplyStates(content: object): void {
    if (!this.#Cesium) return;

    // Re-apply animated states
    if (this.#elementStates) {
      const entries = this.#loadedTiles.get(content);
      if (entries) {
        for (const entry of entries) {
          const state = this.#elementStates.get(entry.animatedElementId);
          if (state) {
            this.#applyStateToFeature(entry.feature, state, entry.animatedElementId);
          }
        }
      }
    }

    // Re-apply non-animated mode
    const naEntries = this.#nonAnimatedTileFeatures.get(content);
    if (naEntries) {
      for (const { feature } of naEntries) {
        this.#applyNonAnimatedMode(feature);
      }
    }
  }

  /** SPIKE: Get the tile bounding sphere center (ECEF) for an element, if loaded. */
  getElementTileCenterEcef(elementId: string): { x: number; y: number; z: number } | null {
    return this.#elementTileCenters.get(elementId) ?? null;
  }

  /** SPIKE: Get the tile bounding sphere radius for an element, if loaded. */
  getElementTileRadius(elementId: string): number | null {
    return this.#elementTileRadii.get(elementId) ?? null;
  }

  /** SPIKE: Check if element would need extraction. */
  #isExtractable(elementId: string): boolean {
    if (!this.#extractableElementIds) return false;
    return this.#extractableElementIds.has(elementId);
  }

  /** Check if an element (or any of its ancestors) has been extracted to GLB. */
  #isExtractedOrDescendant(elementId: string): boolean {
    if (!this.#extractedElementIds || this.#extractedElementIds.size === 0) return false;
    if (this.#extractedElementIds.has(elementId)) return true;
    // Walk up: if any ancestor is extracted, this child's tileset feature must hide
    if (this.#hierarchy) {
      const ancestors = this.#hierarchy.findAllAnimatedAncestors(
        elementId,
        this.#extractedElementIds,
      );
      if (ancestors.length > 0) return true;
    }
    return false;
  }

  /** Apply an ElementVisualState to a single CesiumJS feature. */
  #applyStateToFeature(feature: CesiumFeature, state: ElementVisualState, elementId: string): void {
    const C = this.#Cesium!;

    // Extracted elements: always hide tileset copy (GLB copy handles rendering).
    // Check the element itself AND walk up ancestors — child elements whose
    // parent was extracted must also be hidden in the tileset.
    if (this.#isExtractedOrDescendant(elementId)) {
      feature.show = false;
      return;
    }

    // Hidden element
    if (state.opacity <= 0) {
      feature.show = false;
      return;
    }

    feature.show = true;

    // SPIKE: Override extractable elements to magenta
    if (this.#spikeHighlightExtracts && this.#isExtractable(elementId)) {
      feature.color = C.Color.fromBytes(255, 0, 255, 255); // Magenta
      return;
    }

    const alpha = Math.round(state.opacity * 255);

    if (state.hasColorOverride && state.color !== null) {
      const c = state.color;
      // Defensive: validate RGBA structure
      if (typeof c.r !== 'number' || typeof c.g !== 'number' || typeof c.b !== 'number') {
        if (this.#colorLogCount < 3) {
          console.error(`[TileLifecycle] INVALID color object — missing r/g/b:`, c, 'type:', typeof c, 'keys:', typeof c === 'object' ? Object.keys(c as object) : 'N/A');
          this.#colorLogCount++;
        }
        // Fall back to white (preserve original material)
        feature.color = C.Color.fromBytes(255, 255, 255, Number.isFinite(alpha) ? alpha : 255);
        return;
      }
      feature.color = C.Color.fromBytes(c.r, c.g, c.b, alpha);
      // Log first few color assignments
      if (this.#colorLogCount < 5) {
        this.#colorLogCount++;
      }
    } else {
      // No color override → white tint preserves original material
      feature.color = C.Color.fromBytes(255, 255, 255, alpha);
    }
  }

  /** Apply non-animated display mode to a feature. */
  #applyNonAnimatedMode(feature: CesiumFeature): void {
    const C = this.#Cesium;
    if (!C) return;

    switch (this.#nonAnimatedMode) {
      case "Normal":
        feature.show = true;
        feature.color = C.Color.fromBytes(255, 255, 255, 255);
        break;
      case "Faded":
        feature.show = true;
        feature.color = C.Color.fromBytes(255, 255, 255, 76);
        break;
      case "Masked":
        feature.show = false;
        break;
    }
  }

  /** Extract an AABB from a tile's bounding sphere (approximate). */
  #tileBoundsToAABB(tile: CesiumTile): AABB | null {
    const bs = tile.boundingSphere;
    if (!bs) return null;
    const r = bs.radius;
    return {
      min: { x: bs.center.x - r, y: bs.center.y - r, z: bs.center.z - r },
      max: { x: bs.center.x + r, y: bs.center.y + r, z: bs.center.z + r },
    };
  }
}
