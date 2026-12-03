import { describe, it, expect, vi } from "vitest";
import { PlaybackController } from "../../synchro/PlaybackController.js";

const START = new Date("2026-01-01T00:00:00Z");
const END = new Date("2026-12-31T00:00:00Z");

function makeController(speed = 1.0) {
  return new PlaybackController({
    startDate: START,
    endDate: END,
    speed,
  });
}

describe("PlaybackController", () => {
  describe("initial state", () => {
    it("starts at schedule start date", () => {
      const pc = makeController();
      expect(pc.currentDate.getTime()).toBe(START.getTime());
    });

    it("is not playing initially", () => {
      const pc = makeController();
      expect(pc.isPlaying).toBe(false);
    });

    it("has progress 0", () => {
      const pc = makeController();
      expect(pc.progress).toBe(0);
    });
  });

  describe("play/pause", () => {
    it("sets isPlaying on play", () => {
      const pc = makeController();
      pc.play();
      expect(pc.isPlaying).toBe(true);
    });

    it("clears isPlaying on pause", () => {
      const pc = makeController();
      pc.play();
      pc.pause();
      expect(pc.isPlaying).toBe(false);
    });

    it("toggles play/pause", () => {
      const pc = makeController();
      pc.togglePlayPause();
      expect(pc.isPlaying).toBe(true);
      pc.togglePlayPause();
      expect(pc.isPlaying).toBe(false);
    });
  });

  describe("seek", () => {
    it("seeks to normalized position", () => {
      const pc = makeController();
      pc.seek(0.5);
      expect(pc.progress).toBeCloseTo(0.5);
    });

    it("clamps seek to [0, 1]", () => {
      const pc = makeController();
      pc.seek(-0.5);
      expect(pc.progress).toBe(0);
      pc.seek(1.5);
      expect(pc.progress).toBe(1);
    });

    it("fires onDateChanged callback", () => {
      const pc = makeController();
      const cb = vi.fn();
      pc.onDateChanged = cb;
      pc.seek(0.5);
      expect(cb).toHaveBeenCalledOnce();
    });
  });

  describe("tick (time advancement)", () => {
    it("does not advance when paused", () => {
      const pc = makeController();
      const initialMs = pc.currentDate.getTime();
      pc.tick(1000);
      expect(pc.currentDate.getTime()).toBe(initialMs);
    });

    it("advances time proportional to speed", () => {
      const pc = makeController(1.0); // 1 day per second
      pc.play();
      pc.tick(0); // first tick sets lastFrameTime
      pc.tick(1000); // 1 second → 1 day = 86400000 ms

      const expectedMs = START.getTime() + 86400 * 1000;
      expect(pc.currentDate.getTime()).toBeCloseTo(expectedMs, -2);
    });

    it("speed multiplier affects advancement rate", () => {
      const pc = makeController(2.0); // 2 days per second
      pc.play();
      pc.tick(0);
      pc.tick(1000); // 1 second × 2.0 = 2 days

      const expectedMs = START.getTime() + 2 * 86400 * 1000;
      expect(pc.currentDate.getTime()).toBeCloseTo(expectedMs, -2);
    });

    it("auto-stops at schedule end date", () => {
      const pc = makeController(1000); // very fast
      pc.play();
      pc.tick(0);
      pc.tick(100000); // will overshoot

      expect(pc.currentDate.getTime()).toBe(END.getTime());
      expect(pc.isPlaying).toBe(false);
      expect(pc.progress).toBe(1);
    });
  });

  describe("setSpeed", () => {
    it("changes the speed multiplier", () => {
      const pc = makeController(1.0);
      pc.setSpeed(4.0);
      expect(pc.speed).toBe(4.0);
    });
  });

  describe("setDate", () => {
    it("sets date within range", () => {
      const pc = makeController();
      const mid = new Date("2026-06-15T00:00:00Z");
      pc.setDate(mid);
      expect(pc.currentDate.getTime()).toBe(mid.getTime());
    });

    it("clamps date to schedule range", () => {
      const pc = makeController();
      pc.setDate(new Date("2020-01-01T00:00:00Z"));
      expect(pc.currentDate.getTime()).toBe(START.getTime());
    });
  });
});
