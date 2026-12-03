import type { ElementVisualState } from "./types";

export interface ElementStateWriter {
  applyElementState(elementId: string, state: ElementVisualState): void;
}

const HIGHLIGHT_STATE: ElementVisualState = {
  opacity: 1,
  color: { r: 255, g: 235, b: 59, a: 255 },
  hasColorOverride: true,
  cuttingPlane: null,
  transform: null,
};

const CLEAR_HIGHLIGHT_STATE: ElementVisualState = {
  opacity: 1,
  color: null,
  hasColorOverride: false,
  cuttingPlane: null,
  transform: null,
};

export class ElementHighlighter {
  readonly #writer: ElementStateWriter;
  #highlighted = new Set<string>();

  constructor(writer: ElementStateWriter) {
    this.#writer = writer;
  }

  /** Highlight task-bound elements and return highlighted element count. */
  highlightElements(elementIds: Iterable<string>): number {
    const next = new Set<string>();
    for (const id of elementIds) {
      if (!id) {
        continue;
      }
      next.add(id);
    }

    for (const id of this.#highlighted) {
      if (!next.has(id)) {
        this.#writer.applyElementState(id, CLEAR_HIGHLIGHT_STATE);
      }
    }

    for (const id of next) {
      this.#writer.applyElementState(id, HIGHLIGHT_STATE);
    }

    this.#highlighted = next;
    return next.size;
  }

  clear(): void {
    for (const id of this.#highlighted) {
      this.#writer.applyElementState(id, CLEAR_HIGHLIGHT_STATE);
    }
    this.#highlighted.clear();
  }
}
