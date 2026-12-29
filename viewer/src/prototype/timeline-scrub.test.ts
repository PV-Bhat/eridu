import { describe, expect, it } from "vitest";
import { timeCenterPct, timeFromSlotRatio } from "./timeline-deck";
import { MAX_FRAC, phaseLabel } from "./ui/intraday-clock";

describe("timeline continuous-time mapping & Dawn phase labels", () => {
  it("maps the final day's complete evening across the right half-slot without 100.5 truncation", () => {
    expect(timeCenterPct(1, 1, 100)).toBeCloseTo(0.5, 5);
    expect(timeCenterPct(50, 1, 100)).toBeCloseTo(49.5, 5);
    expect(timeCenterPct(100, 1, 100)).toBeCloseTo(99.5, 5);
    expect(timeCenterPct(100 + MAX_FRAC / 2, 1, 100)).toBeCloseTo(99.75, 5);
    expect(timeCenterPct(100 + MAX_FRAC, 1, 100)).toBeCloseTo(100, 5);

    for (const t of [1, 1.25, 24.75, 50, 99.9, 100, 100.5, 100.85, 100 + MAX_FRAC]) {
      const pct = timeCenterPct(t, 1, 100);
      expect(timeFromSlotRatio(pct / 100, 1, 100), `round-trip ${t}`).toBeCloseTo(t, 4);
    }
    expect(timeFromSlotRatio(1, 1, 100)).toBeCloseTo(100 + MAX_FRAC, 5);
  });

  it("uses Dawn/Noon/Twilight/Night labels with zero Dusk", () => {
    expect([phaseLabel(0.1), phaseLabel(0.35), phaseLabel(0.6), phaseLabel(0.9)]).toEqual([
      "Dawn",
      "Noon",
      "Twilight",
      "Night",
    ]);
  });
});
