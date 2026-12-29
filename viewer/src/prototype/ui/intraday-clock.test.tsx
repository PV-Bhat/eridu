import { describe, expect, it } from "vitest";
import {
  MAX_FRAC,
  SUNLIT_GOLD,
  TWILIGHT_INDIGO,
  clockTones,
  dialScrubTime,
  fracFromPointer,
  phaseLabel,
  playbackSpin,
  polar,
  splitDayTime,
  sweepAngle,
  toneAt,
  wedgePath,
} from "./intraday-clock";
import { slotCenterPct, timeCenterPct, timeFromSlotRatio } from "../timeline-deck";

describe("intraday clock: alternating colour flip", () => {
  it("even days eat Sunlit Gold off a Twilight Indigo disc, odd days the reverse", () => {
    expect(clockTones(42)).toEqual({ base: TWILIGHT_INDIGO, wedge: SUNLIT_GOLD });
    expect(clockTones(43)).toEqual({ base: SUNLIT_GOLD, wedge: TWILIGHT_INDIGO });
    expect(clockTones(0)).toEqual({ base: TWILIGHT_INDIGO, wedge: SUNLIT_GOLD });
  });

  it("never flashes at the rollover: the end of one day and the start of the next look the same everywhere", () => {
    for (const day of [0, 1, 2, 41, 42, 99]) {
      for (let angle = 0; angle < 360; angle += 7.5) {
        const endOfDay = toneAt(day, MAX_FRAC, angle);
        const startOfNext = toneAt(day + 1, 0, angle);
        // At the end of the day only the last sliver before 12 o'clock is still uneaten.
        if (angle < sweepAngle(MAX_FRAC)) expect(endOfDay).toBe(startOfNext);
      }
      // The whole next disc is the colour the day just finished.
      expect(toneAt(day + 1, 0, 180)).toBe(clockTones(day).base);
    }
  });

  it("the eaten part shows the base and the rest shows the wedge", () => {
    expect(toneAt(42, 0.5, 90)).toBe(TWILIGHT_INDIGO);
    expect(toneAt(42, 0.5, 270)).toBe(SUNLIT_GOLD);
    expect(toneAt(43, 0.5, 90)).toBe(SUNLIT_GOLD);
    expect(toneAt(43, 0.5, 270)).toBe(TWILIGHT_INDIGO);
  });
});

describe("intraday clock: clockwise sweep", () => {
  it("the cut turns 0 to 360 degrees clockwise from 12 o'clock", () => {
    expect(sweepAngle(0)).toBe(0);
    expect(sweepAngle(0.25)).toBe(90);
    expect(sweepAngle(0.5)).toBe(180);
    expect(sweepAngle(0.75)).toBe(270);
    expect(sweepAngle(1)).toBeCloseTo(MAX_FRAC * 360, 6);
    expect(sweepAngle(1)).toBeLessThan(360);
  });

  it("polar points run clockwise: 12, 3, 6 and 9 o'clock", () => {
    const at = (deg: number) => polar(24, 24, 10, deg).map((n) => Math.round(n * 1000) / 1000);
    expect(at(0)).toEqual([24, 14]);
    expect(at(90)).toEqual([34, 24]);
    expect(at(180)).toEqual([24, 34]);
    expect(at(270)).toEqual([14, 24]);
  });

  it("draws the uneaten slice from the cut round to 12 o'clock, a whole disc at dawn", () => {
    const whole = wedgePath(0, 24, 24, 20);
    expect(whole.startsWith("M24.000 4.000")).toBe(true);
    expect(whole.match(/A/g)).toHaveLength(2);
    // A quarter eaten: the slice from 3 o'clock to 12 o'clock is three quarters, the large arc.
    expect(wedgePath(0.25, 24, 24, 20)).toBe("M24.000 24.000L44.000 24.000A20 20 0 1 1 24.000 4.000Z");
    // Three quarters eaten: the slice from 9 o'clock to 12 o'clock is the small arc.
    expect(wedgePath(0.75, 24, 24, 20)).toBe("M24.000 24.000L4.000 24.000A20 20 0 0 1 24.000 4.000Z");
    for (const f of [Number.NaN, -1, 2, Infinity]) expect(wedgePath(f, 24, 24, 20)).not.toContain("NaN");
  });

  it("names the part of the day by quarter", () => {
    expect([0, 0.3, 0.6, 0.9].map(phaseLabel)).toEqual(["Dawn", "Noon", "Twilight", "Night"]);
  });
});

describe("intraday clock: continuous time and edge clamping", () => {
  it("splits day + fraction and never returns NaN", () => {
    expect(splitDayTime(42.6, 1, 100)).toEqual({ time: expect.closeTo(42.6, 9), day: 42, frac: expect.closeTo(0.6, 9) });
    expect(splitDayTime(0, 0, 100)).toEqual({ time: 0, day: 0, frac: 0 });
    expect(splitDayTime(-3, 1, 100)).toEqual({ time: 1, day: 1, frac: 0 });
    const top = splitDayTime(500, 1, 100);
    expect(top.day).toBe(100);
    expect(top.frac).toBe(MAX_FRAC);
    for (const bad of [Number.NaN, Infinity, -Infinity]) {
      const s = splitDayTime(bad, 1, 100);
      expect(Number.isFinite(s.time) && Number.isFinite(s.day) && Number.isFinite(s.frac)).toBe(true);
    }
    // Broken bounds collapse to day 0 rather than NaN.
    expect(splitDayTime(5, Number.NaN, Number.NaN)).toEqual({ time: MAX_FRAC, day: 0, frac: MAX_FRAC });
  });

  it("maps a pointer around the centre to a fraction of the turn", () => {
    expect(fracFromPointer(0, -10)).toBe(0);
    expect(fracFromPointer(10, 0)).toBeCloseTo(0.25, 9);
    expect(fracFromPointer(0, 10)).toBeCloseTo(0.5, 9);
    expect(fracFromPointer(-10, 0)).toBeCloseTo(0.75, 9);
    expect(fracFromPointer(0, 0)).toBe(0);
    expect(fracFromPointer(Number.NaN, 1)).toBe(0);
  });

  it("dragging the dial past 12 o'clock rolls into the next or previous day", () => {
    expect(dialScrubTime(42.2, 0.4, 1, 100)).toBeCloseTo(42.4, 9);
    expect(dialScrubTime(42.95, 0.05, 1, 100)).toBeCloseTo(43.05, 9);
    expect(dialScrubTime(42.05, 0.95, 1, 100)).toBeCloseTo(41.95, 9);
    // Never before the first day or after the last.
    expect(dialScrubTime(1.05, 0.95, 1, 100)).toBe(1);
    expect(dialScrubTime(100.95, 0.05, 1, 100)).toBeCloseTo(100 + MAX_FRAC, 9);
  });

  it("playback sweeps whole turns across a beat and holds just short of the end", () => {
    expect(playbackSpin(0, 800)).toBe(0);
    expect(playbackSpin(400, 800)).toBeCloseTo(0.5, 9);
    expect(playbackSpin(5000, 800)).toBeCloseTo(MAX_FRAC, 9);
    // Two days per beat at 8x: two full turns, so the colours still alternate in step with the day.
    expect(playbackSpin(110, 220, 2)).toBeCloseTo(1, 9);
    expect(playbackSpin(1000, 220, 2)).toBeCloseTo(1 + MAX_FRAC, 9);
    expect(playbackSpin(100, 0)).toBe(0);
    expect(playbackSpin(Number.NaN, 800)).toBe(0);
  });
});

describe("timeline lane: fine-grained scrubbing between days", () => {
  it("whole days sit on their slot centres, so the head still lines up with ticks and milestones", () => {
    for (const d of [1, 2, 50, 100]) expect(timeCenterPct(d, 1, 100)).toBeCloseTo(slotCenterPct(d, 1, 100), 9);
    expect(timeCenterPct(42.5, 1, 100)).toBeCloseTo((slotCenterPct(42, 1, 100) + slotCenterPct(43, 1, 100)) / 2, 9);
    expect(timeCenterPct(Number.NaN, 1, 100)).toBeCloseTo(slotCenterPct(1, 1, 100), 9);
    expect(timeCenterPct(1000, 1, 100)).toBeLessThanOrEqual(100);
  });

  it("maps any pointer position to a time between days and back", () => {
    for (const t of [1, 1.25, 42, 42.37, 99.9]) {
      expect(timeFromSlotRatio(timeCenterPct(t, 1, 100) / 100, 1, 100)).toBeCloseTo(t, 9);
    }
    expect(timeFromSlotRatio(0, 1, 100)).toBe(1);
    // The right edge of the lane reaches the final day's complete evening (no 100.5 truncation).
    expect(timeFromSlotRatio(1, 1, 100)).toBeCloseTo(100 + MAX_FRAC, 9);
    // A live run cannot be scrubbed past its committed frontier.
    expect(timeFromSlotRatio(1, 1, 100, 60)).toBeCloseTo(60 + MAX_FRAC, 9);
    expect(timeFromSlotRatio(Number.NaN, 1, 100)).toBe(1);
  });
});
