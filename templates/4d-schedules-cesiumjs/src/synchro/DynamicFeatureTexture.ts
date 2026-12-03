/**
 * Manages three NxN GPU textures for the 4D schedule shader pipeline.
 *
 * Layer 4 — GPU Texture Management.
 * Reference: research.md R2 (global texture sizing), spike.ts FLOAT texture
 * Unity counterpart: Synchro4DAnimator.cs per-tile textures (adapted to global)
 *
 * Textures:
 *   u_featureToElement — RGBA8, maps feature slot → element slot (static after tile load)
 *   u_s4dColor — RGBA8, element slot → (r, g, b, opacity) per frame
 *   u_s4dPlane — RGBA32F, element slot → (nx, ny, nz, d) per frame
 *
 * CesiumJS constraint: one CustomShader per tileset → global textures.
 * Texture re-upload: Option B — setUniform with fresh TextureUniform each dirty frame.
 */
import type { RGBA, PlaneEquation } from "./types.js";
import { NO_COLOR_OVERRIDE, NO_CLIPPING_PLANE } from "./SchedulesConstants.js";

/** Compute the smallest power-of-two texture size to hold `count` pixels. */
function computeTexSize(count: number): number {
  if (count <= 0) return 1;
  const side = Math.ceil(Math.sqrt(count));
  // Round up to power of two
  let size = 1;
  while (size < side) size <<= 1;
  return size;
}

export class DynamicFeatureTexture {
  // ── Feature-to-element mapping texture (RGBA8) ─────────────
  #featureTexSize: number;
  #featureTexData: Uint8Array; // 4 bytes per pixel: encode elementSlot as RGBA
  #featureTexDirty = false;

  // ── Element color texture (RGBA8) ──────────────────────────
  #elementTexSize: number;
  #colorData: Uint8Array; // 4 bytes per pixel: r, g, b, opacity (byte 0–255)
  #colorDirty = false;

  // ── Element plane texture (RGBA32F) ────────────────────────
  #planeData: Float32Array; // 4 floats per pixel: nx, ny, nz, d
  #planeDirty = false;

  // ── Element slot assignment ────────────────────────────────
  readonly #elementSlotMap = new Map<string, number>();
  #nextElementSlot = 0;

  #maxFeatureSlots: number;
  #maxElementSlots: number;

  constructor(initialFeatureCount = 1024, initialElementCount = 1024) {
    // Feature texture
    this.#featureTexSize = computeTexSize(initialFeatureCount);
    this.#maxFeatureSlots = this.#featureTexSize * this.#featureTexSize;
    this.#featureTexData = new Uint8Array(this.#maxFeatureSlots * 4);

    // Element textures
    this.#elementTexSize = computeTexSize(initialElementCount);
    this.#maxElementSlots = this.#elementTexSize * this.#elementTexSize;
    this.#colorData = new Uint8Array(this.#maxElementSlots * 4);
    this.#planeData = new Float32Array(this.#maxElementSlots * 4);

    // Initialize with sentinel values
    this.#clearColor();
    this.#clearPlanes();
  }

  get featureTexSize(): number {
    return this.#featureTexSize;
  }

  get elementTexSize(): number {
    return this.#elementTexSize;
  }

  get featureTexData(): Uint8Array {
    return this.#featureTexData;
  }

  get colorData(): Uint8Array {
    return this.#colorData;
  }

  get planeData(): Float32Array {
    return this.#planeData;
  }

  get isColorDirty(): boolean {
    return this.#colorDirty;
  }

  get isPlaneDirty(): boolean {
    return this.#planeDirty;
  }

  get isFeatureTexDirty(): boolean {
    return this.#featureTexDirty;
  }

  /** Get or assign a stable element slot index for an element ID. */
  getOrAssignElementSlot(elementId: string): number {
    let slot = this.#elementSlotMap.get(elementId);
    if (slot !== undefined) return slot;

    slot = this.#nextElementSlot++;
    this.#elementSlotMap.set(elementId, slot);

    // Grow element textures if needed
    if (slot >= this.#maxElementSlots) {
      this.#growElementTextures();
    }

    return slot;
  }

  /** Get the element slot for an element ID (undefined if not assigned). */
  getElementSlot(elementId: string): number | undefined {
    return this.#elementSlotMap.get(elementId);
  }

  /** Write feature→element mapping: featureSlot → elementSlot. */
  setFeatureMapping(featureSlot: number, elementSlot: number): void {
    // Grow feature texture if needed
    if (featureSlot >= this.#maxFeatureSlots) {
      this.#growFeatureTexture(featureSlot + 1);
    }

    // Encode elementSlot as RGBA8: R = low byte, G = high byte, B=A=0
    // Supports up to 65535 element slots (256×256 texture)
    const offset = featureSlot * 4;
    this.#featureTexData[offset] = elementSlot & 0xff;
    this.#featureTexData[offset + 1] = (elementSlot >> 8) & 0xff;
    this.#featureTexData[offset + 2] = 0;
    this.#featureTexData[offset + 3] = 255;
    this.#featureTexDirty = true;
  }

  /** Set color for an element slot. */
  setColor(elementSlot: number, color: RGBA): void {
    const offset = elementSlot * 4;
    this.#colorData[offset] = color.r;
    this.#colorData[offset + 1] = color.g;
    this.#colorData[offset + 2] = color.b;
    this.#colorData[offset + 3] = color.a;
    this.#colorDirty = true;
  }

  /** Set cutting plane for an element slot. */
  setPlane(elementSlot: number, plane: PlaneEquation): void {
    const offset = elementSlot * 4;
    this.#planeData[offset] = plane.nx;
    this.#planeData[offset + 1] = plane.ny;
    this.#planeData[offset + 2] = plane.nz;
    this.#planeData[offset + 3] = plane.d;
    this.#planeDirty = true;
  }

  /** Clear all color data to NO_COLOR_OVERRIDE sentinel. */
  clearColorDirtyFlag(): void {
    this.#colorDirty = false;
  }

  /** Clear plane dirty flag after upload. */
  clearPlaneDirtyFlag(): void {
    this.#planeDirty = false;
  }

  /** Clear feature texture dirty flag after upload. */
  clearFeatureTexDirtyFlag(): void {
    this.#featureTexDirty = false;
  }

  // ── Private ──────────────────────────────────────────────────

  #clearColor(): void {
    for (let i = 0; i < this.#maxElementSlots; i++) {
      const offset = i * 4;
      this.#colorData[offset] = NO_COLOR_OVERRIDE.r;
      this.#colorData[offset + 1] = NO_COLOR_OVERRIDE.g;
      this.#colorData[offset + 2] = NO_COLOR_OVERRIDE.b;
      this.#colorData[offset + 3] = NO_COLOR_OVERRIDE.a;
    }
  }

  #clearPlanes(): void {
    for (let i = 0; i < this.#maxElementSlots; i++) {
      const offset = i * 4;
      this.#planeData[offset] = NO_CLIPPING_PLANE.nx;
      this.#planeData[offset + 1] = NO_CLIPPING_PLANE.ny;
      this.#planeData[offset + 2] = NO_CLIPPING_PLANE.nz;
      this.#planeData[offset + 3] = NO_CLIPPING_PLANE.d;
    }
  }

  #growElementTextures(): void {
    const newSize = this.#elementTexSize * 2;
    const newMax = newSize * newSize;

    // Grow color buffer
    const newColor = new Uint8Array(newMax * 4);
    newColor.set(this.#colorData);
    // Initialize new slots with sentinel
    for (let i = this.#maxElementSlots; i < newMax; i++) {
      const offset = i * 4;
      newColor[offset] = NO_COLOR_OVERRIDE.r;
      newColor[offset + 1] = NO_COLOR_OVERRIDE.g;
      newColor[offset + 2] = NO_COLOR_OVERRIDE.b;
      newColor[offset + 3] = NO_COLOR_OVERRIDE.a;
    }
    this.#colorData = newColor;

    // Grow plane buffer
    const newPlane = new Float32Array(newMax * 4);
    newPlane.set(this.#planeData);
    this.#planeData = newPlane;

    this.#elementTexSize = newSize;
    this.#maxElementSlots = newMax;
    this.#colorDirty = true;
    this.#planeDirty = true;
  }

  #growFeatureTexture(minSlots: number): void {
    const newSize = computeTexSize(minSlots);
    const newMax = newSize * newSize;
    const newData = new Uint8Array(newMax * 4);
    newData.set(this.#featureTexData);
    this.#featureTexData = newData;
    this.#featureTexSize = newSize;
    this.#maxFeatureSlots = newMax;
    this.#featureTexDirty = true;
  }
}
