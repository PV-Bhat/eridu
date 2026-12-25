import { describe, expect, it } from "vitest";
import { computeNextDeliveryDay, formatLiveSeatStatus } from "../src/prototype/live/live-client";
import { obbsOverlap, overlapsAnyPackedObb, packObbTable, type OBB2D } from "../src/prototype/grid";
import { buildShareLinkUrl, parseShareLinkUrl } from "../src/prototype/share-link";

describe("v13 Live Game Mode & Two-Door Routing", () => {
  it("formats live seat statuses without saying signed before commit", () => {
    expect(
      formatLiveSeatStatus("Agent-1", "Copper", { status: "deliberating", day: 42 }),
    ).toBe("Copper is deliberating");

    expect(
      formatLiveSeatStatus(
        "Agent-1",
        "Copper",
        { status: "reading", day: 42, targets: ["Agent-2"] },
        (s) => (s === "Agent-2" ? "Indigo" : s),
      ),
    ).toBe("Copper is reading Indigo's program");

    const replied = formatLiveSeatStatus("Agent-1", "Copper", {
      status: "replied",
      day: 42,
      actions: 3,
      policies: 1,
    });
    expect(replied).toBe("Copper drafted 3 actions and 1 policy");
    expect(replied.toLowerCase()).not.toContain("signed");

    expect(
      formatLiveSeatStatus("Agent-2", "Indigo", { status: "asleep", day: 42 }),
    ).toBe("Indigo is asleep");

    expect(
      formatLiveSeatStatus("Agent-1", "Copper", { status: "committed", day: 42 }),
    ).toBe("Copper's policy took effect");
  });

  it("computes consistent next delivery day without off-by-1 drift", () => {
    expect(computeNextDeliveryDay({ day: 2, days: 8, state: "INTERVENTION_WINDOW" })).toBe(3);
    expect(computeNextDeliveryDay({ day: 2, days: 8, state: "HELD" })).toBe(3);
    // While Day 3 is already sealed & running, new decrees queue for Day 4
    expect(computeNextDeliveryDay({ day: 2, days: 8, state: "RUNNING_DAY" })).toBe(4);
    expect(computeNextDeliveryDay({ day: 7, days: 8, state: "RUNNING_DAY" })).toBe(8);
  });

  it("packed Float32Array OBB table matches obbsOverlap across rotated boxes and margins", () => {
    const existing: OBB2D[] = [
      { x: 0, z: 0, yaw: 0, halfW: 4, halfD: 2 },
      { x: 18, z: -6, yaw: 0.72, halfW: 5, halfD: 3.5 },
      { x: -12, z: 9, yaw: -1.1, halfW: 3, halfD: 6 },
    ];
    const packed = packObbTable(existing);
    const probes: OBB2D[] = [
      { x: 3.5, z: 1.5, yaw: 0.3, halfW: 2, halfD: 2 },
      { x: 30, z: 30, yaw: 0.5, halfW: 2, halfD: 2 },
      { x: 14, z: -4, yaw: 0.2, halfW: 3, halfD: 2 },
      { x: -12, z: 16.5, yaw: 0.1, halfW: 2, halfD: 2 },
    ];
    for (const margin of [0, 0.04, 0.12]) {
      for (const p of probes) {
        const expected = existing.some((b) => obbsOverlap(p, b, margin));
        const actual = overlapsAnyPackedObb(p.x, p.z, p.yaw, p.halfW, p.halfD, margin, packed, existing.length);
        expect(actual).toBe(expected);
      }
    }
  });

  it("maps legacy screen=play&game=... to swarm and round-trips swarm links cleanly", () => {
    const legacyPlayUrl = buildShareLinkUrl("http://127.0.0.1:8765/", {
      screen: "play",
      game: "g-7f3a",
      run: "runs/g-7f3a/live",
      day: 12,
    });
    expect(legacyPlayUrl).toContain("game=g-7f3a");

    const parsedLegacy = parseShareLinkUrl(legacyPlayUrl);
    expect(parsedLegacy.screen).toBe("swarm");
    expect(parsedLegacy.game).toBe("g-7f3a");
    expect(parsedLegacy.run).toBe("runs/g-7f3a/live");
    expect(parsedLegacy.day).toBe(12);

    const swarmUrl = buildShareLinkUrl("http://127.0.0.1:8765/", {
      screen: "swarm",
      game: "g-7f3a",
      run: "runs/g-7f3a/live",
      day: 12,
    });
    expect(swarmUrl).toContain("screen=swarm");
    expect(parseShareLinkUrl(swarmUrl).screen).toBe("swarm");

    // Legacy ?run= links without screen= still open explore
    const legacy = parseShareLinkUrl("?run=astra-castle-n20-02&day=45");
    expect(legacy.screen).toBe("explore");
    expect(legacy.run).toBe("astra-castle-n20-02");
  });
});
