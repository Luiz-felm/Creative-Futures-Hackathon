import { describe, expect, it } from "vitest";
import { PlaybackController } from "../../synchro/PlaybackController.js";

const START = new Date("2026-01-01T00:00:00Z");
const END = new Date("2026-01-11T00:00:00Z");
const DAY_MS = 24 * 60 * 60 * 1000;

function makeController() {
  return new PlaybackController({
    startDate: START,
    endDate: END,
    speed: 1,
  });
}

describe("PlaybackController active range and loop", () => {
  it("setActiveRange clamps to bounds and enforces >=1 day gap", () => {
    const pc = makeController();
    pc.setActiveRange(
      new Date("2025-12-20T00:00:00Z"),
      new Date("2026-01-01T06:00:00Z"),
    );

    expect(pc.activeStartDate.getTime()).toBe(START.getTime());
    expect(pc.activeEndDate.getTime()).toBe(START.getTime() + DAY_MS);
  });

  it("resetActiveRange restores full schedule range", () => {
    const pc = makeController();
    pc.setActiveRange(
      new Date("2026-01-03T00:00:00Z"),
      new Date("2026-01-06T00:00:00Z"),
    );
    pc.resetActiveRange();

    expect(pc.activeStartDate.getTime()).toBe(START.getTime());
    expect(pc.activeEndDate.getTime()).toBe(END.getTime());
  });

  it("tick wraps at active end when loop=true", () => {
    const pc = makeController();
    pc.setActiveRange(
      new Date("2026-01-03T00:00:00Z"),
      new Date("2026-01-05T00:00:00Z"),
    );
    pc.loop = true;
    pc.setDate(new Date("2026-01-04T12:00:00Z"));

    pc.play();
    pc.tick(0);
    pc.tick(1000); // +1 day -> 2026-01-05T12:00 => wraps

    expect(pc.currentDate.getTime()).toBe(pc.activeStartDate.getTime());
    expect(pc.isPlaying).toBe(true);
  });

  it("tick stops at active end when loop=false", () => {
    const pc = makeController();
    pc.setActiveRange(
      new Date("2026-01-03T00:00:00Z"),
      new Date("2026-01-05T00:00:00Z"),
    );
    pc.loop = false;
    pc.setDate(new Date("2026-01-04T12:00:00Z"));

    pc.play();
    pc.tick(0);
    pc.tick(1000);

    expect(pc.currentDate.getTime()).toBe(pc.activeEndDate.getTime());
    expect(pc.isPlaying).toBe(false);
  });

  it("stop and goToStart move to active start", () => {
    const pc = makeController();
    pc.setActiveRange(
      new Date("2026-01-03T00:00:00Z"),
      new Date("2026-01-05T00:00:00Z"),
    );
    pc.setDate(new Date("2026-01-04T00:00:00Z"));

    pc.stop();
    expect(pc.currentDate.getTime()).toBe(pc.activeStartDate.getTime());

    pc.setDate(new Date("2026-01-04T00:00:00Z"));
    pc.goToStart();
    expect(pc.currentDate.getTime()).toBe(pc.activeStartDate.getTime());
  });

  it("goToEnd pauses at active end", () => {
    const pc = makeController();
    pc.setActiveRange(
      new Date("2026-01-03T00:00:00Z"),
      new Date("2026-01-05T00:00:00Z"),
    );

    pc.play();
    pc.goToEnd();

    expect(pc.currentDate.getTime()).toBe(pc.activeEndDate.getTime());
    expect(pc.isPlaying).toBe(false);
  });

  it("setDate clamps to active range", () => {
    const pc = makeController();
    pc.setActiveRange(
      new Date("2026-01-03T00:00:00Z"),
      new Date("2026-01-05T00:00:00Z"),
    );

    pc.setDate(new Date("2026-01-02T00:00:00Z"));
    expect(pc.currentDate.getTime()).toBe(pc.activeStartDate.getTime());

    pc.setDate(new Date("2026-01-08T00:00:00Z"));
    expect(pc.currentDate.getTime()).toBe(pc.activeEndDate.getTime());
  });
});
