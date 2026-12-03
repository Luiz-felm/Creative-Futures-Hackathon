/**
 * ConcurrencyPool — gates async operations to a maximum number of
 * concurrent in-flight promises.  Provides adaptive throttling:
 * when a 429 rate-limit is detected, the pool automatically reduces
 * its concurrency to avoid further exhaustion.
 */

export class ConcurrencyPool {
  #max: number;
  #running = 0;
  #queue: Array<() => void> = [];
  #retryCount = 0;

  constructor(maxConcurrency: number) {
    this.#max = maxConcurrency;
  }

  get retryCount(): number {
    return this.#retryCount;
  }
  get maxConcurrency(): number {
    return this.#max;
  }

  /** Execute `fn` within the pool's concurrency limit. */
  async run<T>(fn: () => Promise<T>): Promise<T> {
    await this.#acquire();
    try {
      return await fn();
    } finally {
      this.#release();
    }
  }

  /**
   * Signal that a 429 rate-limit was received.
   * Reduces max concurrency by 40% (floor 4) to back off proactively.
   */
  onRateLimit(): void {
    this.#retryCount++;
    const newMax = Math.max(4, Math.floor(this.#max * 0.6));
    if (newMax < this.#max) {
      console.warn(
        `[ConcurrencyPool] 429 detected — reducing concurrency ${this.#max} → ${newMax}`,
      );
      this.#max = newMax;
    }
  }

  #acquire(): Promise<void> {
    if (this.#running < this.#max) {
      this.#running++;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      this.#queue.push(resolve);
    });
  }

  #release(): void {
    if (this.#queue.length > 0) {
      const next = this.#queue.shift()!;
      // Transfer the slot to the next waiter (don't decrement)
      next();
    } else {
      this.#running--;
    }
  }
}
