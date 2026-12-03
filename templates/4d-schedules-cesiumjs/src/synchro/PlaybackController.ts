/**
 * Manages play/pause/seek state and wall-clock-to-schedule-date mapping.
 *
 * Layer 6 — Playback Control.
 * Reference: specs/001-synchro-4d-schedules/spec.md US1
 * Unity counterpart: Synchro4DSchedules.cs playback logic
 */

export interface PlaybackControllerOptions {
  startDate: Date;
  endDate: Date;
  /** Days per second of wall-clock time. Default: 1.0 */
  speed?: number;
}

export type DateChangedCallback = (date: Date) => void;

export class PlaybackController {
  readonly #startMs: number;
  readonly #endMs: number;
  readonly #durationMs: number;
  readonly #minRangeGapMs: number;

  #currentMs: number;
  #speed: number;
  #loop = false;
  #activeStartMs: number;
  #activeEndMs: number;
  #isPlaying = false;
  #lastFrameTime: number | null = null;
  #onDateChanged: DateChangedCallback | null = null;

  constructor(options: PlaybackControllerOptions) {
    this.#startMs = options.startDate.getTime();
    this.#endMs = options.endDate.getTime();
    this.#durationMs = this.#endMs - this.#startMs;
    this.#minRangeGapMs = 24 * 60 * 60 * 1000;
    this.#currentMs = this.#startMs;
    this.#speed = Math.max(0.1, options.speed ?? 1.0);
    this.#activeStartMs = this.#startMs;
    this.#activeEndMs = this.#endMs;
  }

  get currentDate(): Date {
    return new Date(this.#currentMs);
  }

  get isPlaying(): boolean {
    return this.#isPlaying;
  }

  /** 0–1 normalized progress through the schedule. */
  get progress(): number {
    if (this.#durationMs <= 0) return 0;
    return (this.#currentMs - this.#startMs) / this.#durationMs;
  }

  get speed(): number {
    return this.#speed;
  }

  get loop(): boolean {
    return this.#loop;
  }

  set loop(value: boolean) {
    this.#loop = value;
  }

  get activeStartDate(): Date {
    return new Date(this.#activeStartMs);
  }

  get activeEndDate(): Date {
    return new Date(this.#activeEndMs);
  }

  set onDateChanged(callback: DateChangedCallback | null) {
    this.#onDateChanged = callback;
  }

  play(): void {
    if (this.#isPlaying) return;
    if (this.#currentMs >= this.#activeEndMs && !this.#loop) {
      this.#currentMs = this.#activeStartMs;
    }
    this.#isPlaying = true;
    this.#lastFrameTime = null; // will be set on first tick
    this.#notifyDateChanged();
  }

  pause(): void {
    this.#isPlaying = false;
    this.#lastFrameTime = null;
  }

  /** Toggle play/pause. */
  togglePlayPause(): void {
    if (this.#isPlaying) this.pause();
    else this.play();
  }

  /**
   * Set playback speed.
   * @param multiplier Days per second (e.g. 0.25, 0.5, 1.0, 2.0, 4.0)
   */
  setSpeed(multiplier: number): void {
    this.#speed = Math.max(0.1, multiplier);
  }

  /** Set and clamp the active playback range to schedule bounds with >=1 day gap. */
  setActiveRange(start: Date, end: Date): void {
    const inputStart = start.getTime();
    const inputEnd = end.getTime();

    let nextStart = Math.max(this.#startMs, Math.min(this.#endMs, inputStart));
    let nextEnd = Math.max(this.#startMs, Math.min(this.#endMs, inputEnd));

    if (nextEnd <= nextStart) {
      nextEnd = nextStart + this.#minRangeGapMs;
    }

    if (nextEnd - nextStart < this.#minRangeGapMs) {
      nextEnd = nextStart + this.#minRangeGapMs;
    }

    if (nextEnd > this.#endMs) {
      nextEnd = this.#endMs;
      nextStart = Math.max(this.#startMs, nextEnd - this.#minRangeGapMs);
    }

    this.#activeStartMs = nextStart;
    this.#activeEndMs = nextEnd;

    this.#currentMs = Math.max(this.#activeStartMs, Math.min(this.#activeEndMs, this.#currentMs));
    this.#notifyDateChanged();
  }

  /** Reset active playback range to full schedule bounds. */
  resetActiveRange(): void {
    this.#activeStartMs = this.#startMs;
    this.#activeEndMs = this.#endMs;
    this.#currentMs = Math.max(this.#activeStartMs, Math.min(this.#activeEndMs, this.#currentMs));
    this.#notifyDateChanged();
  }

  /** Pause and jump to active-range start. */
  stop(): void {
    this.#isPlaying = false;
    this.#lastFrameTime = null;
    this.#currentMs = this.#activeStartMs;
    this.#notifyDateChanged();
  }

  /** Jump to active-range start without changing loop flag. */
  goToStart(): void {
    this.#currentMs = this.#activeStartMs;
    this.#notifyDateChanged();
  }

  /** Pause and jump to active-range end. */
  goToEnd(): void {
    this.#isPlaying = false;
    this.#lastFrameTime = null;
    this.#currentMs = this.#activeEndMs;
    this.#notifyDateChanged();
  }

  /** Seek to a normalized position (0–1). */
  seek(normalizedPosition: number): void {
    const clamped = Math.max(0, Math.min(1, normalizedPosition));
    this.#currentMs = this.#startMs + clamped * this.#durationMs;
    this.#notifyDateChanged();
  }

  /** Set current date directly. */
  setDate(date: Date): void {
    const ms = date.getTime();
    this.#currentMs = Math.max(this.#activeStartMs, Math.min(this.#activeEndMs, ms));
    this.#notifyDateChanged();
  }

  /**
   * Advance the playback. Call this once per frame.
   * @param nowMs Current time from performance.now() (milliseconds).
   * @returns The current schedule time in milliseconds (epoch).
   */
  tick(nowMs: number): number {
    if (!this.#isPlaying) return this.#currentMs;

    if (this.#lastFrameTime === null) {
      this.#lastFrameTime = nowMs;
      return this.#currentMs;
    }

    const wallDeltaMs = nowMs - this.#lastFrameTime;
    this.#lastFrameTime = nowMs;

    // speed = days/second → ms/ms = speed * 86400000 / 1000
    const scheduleDeltaMs = wallDeltaMs * this.#speed * 86400;
    this.#currentMs += scheduleDeltaMs;

    if (this.#currentMs >= this.#activeEndMs) {
      if (this.#loop) {
        this.#currentMs = this.#activeStartMs;
      } else {
        this.#currentMs = this.#activeEndMs;
        this.#isPlaying = false;
        this.#lastFrameTime = null;
      }
    }

    if (this.#currentMs < this.#activeStartMs) {
      this.#currentMs = this.#activeStartMs;
    }

    this.#notifyDateChanged();
    return this.#currentMs;
  }

  #notifyDateChanged(): void {
    this.#onDateChanged?.(this.currentDate);
  }
}
