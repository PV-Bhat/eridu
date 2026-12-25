import { describe, expect, it } from "vitest";
import index from "../../../public/episodes/ep1-chapters-index.json";
import {
  initialTutorial,
  MYSTERIES,
  TOUR_BEATS,
  tutorialReducer,
} from "./tutorial-machine";
import { chooseCart, chooseRule, mossNote } from "./tutorial-data";
import type { AgentDistrictData, CartTrip, PolicyRecord, ResearchDayFrame } from "../types";

describe("Animated 3D Tour & Detective Mysteries", () => {
  it("uses only bundled Act I keyframes across all 6 animated tour beats and 3 mysteries", () => {
    expect(TOUR_BEATS).toHaveLength(6);
    expect(MYSTERIES).toHaveLength(3);
    for (const beat of TOUR_BEATS) {
      expect(index.fastStartPack.keyDays.includes(beat.day)).toBe(true);
      expect(beat.durationSec).toBeGreaterThanOrEqual(6);
      expect(beat.durationSec).toBeLessThanOrEqual(12);
      expect(beat.title).not.toContain("\u2014");
      expect(beat.line).not.toContain("\u2014");
    }
    for (const m of MYSTERIES) {
      expect(index.fastStartPack.keyDays.includes(m.day)).toBe(true);
      expect(m.hook).not.toContain("\u2014");
      expect(m.revealBody).not.toContain("\u2014");
    }
    expect(initialTutorial(3).step).toBe(3);
    expect(initialTutorial(7).step).toBe(1);
  });

  it("advances cleanly through all 6 animated beats into the interactive mystery picker", () => {
    let s = initialTutorial(1);
    expect(s.playing).toBe(true);
    for (let i = 1; i <= 6; i++) {
      expect(s.screen).toBe(i);
      expect(s.step).toBe(i);
      s = tutorialReducer(s, { type: "next" });
    }
    expect(s.screen).toBe("mysteries");
    expect(s.step).toBe("graduated");
    expect(s.playing).toBe(false);

    // Selecting a mystery marks it solved and stepping back returns to picker
    s = tutorialReducer(s, { type: "selectMystery", id: "traffic-jam" });
    expect(s.activeMystery).toBe("traffic-jam");
    expect(s.solvedMysteries).toEqual(["traffic-jam"]);

    s = tutorialReducer(s, { type: "back" });
    expect(s.screen).toBe("mysteries");
    expect(s.activeMystery).toBeNull();

    // Stepping back from picker returns to Beat 6
    s = tutorialReducer(s, { type: "back" });
    expect(s.screen).toBe(6);
  });

  it("supports instant jump, play/pause, lights-out trigger, skip-to-mysteries, and replay", () => {
    let s = initialTutorial(1);
    s = tutorialReducer(s, { type: "togglePlay" });
    expect(s.playing).toBe(false);

    s = tutorialReducer(s, { type: "goto", step: 6 });
    expect(s.screen).toBe(6);
    expect(s.lightsOutTriggered).toBe(false);

    s = tutorialReducer(s, { type: "triggerLightsOut" });
    expect(s.lightsOutTriggered).toBe(true);

    s = tutorialReducer(s, { type: "skipToMysteries" });
    expect(s.screen).toBe("mysteries");
    s = tutorialReducer(s, { type: "selectMystery", id: "sleeping-city" });
    expect(s.solvedMysteries).toEqual(["sleeping-city"]);

    s = tutorialReducer(s, { type: "replayTour" });
    expect(s.screen).toBe(1);
    expect(s.playing).toBe(true);
    expect(s.solvedMysteries).toEqual(["sleeping-city"]);
  });

  it("chooses a live policy shipment by Moss, quantity, then id regardless of order", () => {
    const base = { toKind: "agent", by: "policy", policyId: "p", fromSeat: "Moss", qty: 8 } as CartTrip;
    const carts: CartTrip[] = [
      { ...base, id: "z" },
      { ...base, id: "a" },
      { ...base, id: "absent", qty: 30 },
      { ...base, id: "big", fromSeat: "Other", qty: 80 },
      { ...base, id: "hand", by: "hand", qty: 90 },
      { ...base, id: "unknown", policyId: undefined, qty: 91 },
    ];
    for (const c of [carts, [...carts].reverse()]) {
      expect(chooseCart(c, "Moss", (id) => id !== "absent")?.id).toBe("a");
    }
  });

  it("prefers the followed policy and falls back deterministically without paused or incomplete sentences", () => {
    const base = {
      id: "a",
      seat: "A",
      whenText: "every day",
      doText: "make bread",
      actions: [],
      firedToday: 3,
      paused: false,
    } as unknown as PolicyRecord;
    const policies = [
      { ...base, id: "z" },
      base,
      { ...base, id: "p", paused: true, firedToday: 99 },
      { ...base, id: "long", doText: "make bread ".repeat(20), firedToday: 100 },
      { ...base, id: "x", firedToday: 1 },
    ];
    const cart = { policySeat: "A", policyId: "x" } as CartTrip;
    const frame = { day: 45, agents: [{ seat: "A", policies }] } as ResearchDayFrame;
    expect(chooseRule(frame, cart)).toMatchObject({ linked: true, fired: 1 });
    const fallback = chooseRule(frame, { ...cart, policyId: "p" });
    expect(fallback).toMatchObject({ id: "a", linked: false, fired: 3 });
    expect(chooseRule(frame)).toEqual(fallback);
    policies.reverse();
    expect(chooseRule(frame)).toEqual(fallback);
    policies.forEach((p) => (p.paused = true));
    expect(chooseRule(frame, cart)).toBeUndefined();
  });

  it("never substitutes a missing board post", () => {
    expect(mossNote({} as AgentDistrictData)).toBeUndefined();
    const text = "I am switching to bread as Agent-1 suggested.";
    expect(mossNote({ boardPost: { day: 2, text: text + " More." } } as AgentDistrictData)).toBe(text);
  });
});
