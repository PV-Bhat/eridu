import { describe, expect, it } from "vitest";
import type { AgentDistrictData, ResearchDayFrame } from "../types";
import { deriveFollowTelemetry } from "./follow-telemetry";

function makeAgent(overrides: Partial<AgentDistrictData> = {}): AgentDistrictData {
  return {
    seat: "enlil",
    index: 0,
    colorHex: 0x3b6e8c,
    awake: true,
    wakeCause: "scheduled",
    sleepUntil: null,
    wealth: 1500,
    policyCount: 4,
    firingsToday: 3,
    refusalsToday: 0,
    policies: [
      { id: "p1", seat: "enlil", name: "Auto Bake", version: 1, orderIndex: 0, whenText: "", doText: "", paused: false, firedToday: 2, refusedToday: 0, loopPassesToday: 0, outcomeToday: "applied", inwardSignals: [], outwardBroadcasts: [], actions: [] },
      { id: "p2", seat: "enlil", name: "Grain Buy", version: 1, orderIndex: 1, whenText: "", doText: "", paused: false, firedToday: 5, refusedToday: 0, loopPassesToday: 0, outcomeToday: "applied", inwardSignals: [], outwardBroadcasts: [], actions: [] },
      { id: "p3", seat: "enlil", name: "Kiln Run", version: 1, orderIndex: 2, whenText: "", doText: "", paused: false, firedToday: 1, refusedToday: 0, loopPassesToday: 0, outcomeToday: "applied", inwardSignals: [], outwardBroadcasts: [], actions: [] },
      { id: "p4", seat: "enlil", name: "Idle Rule", version: 1, orderIndex: 3, whenText: "", doText: "", paused: false, firedToday: 0, refusedToday: 0, loopPassesToday: 0, outcomeToday: "idle", inwardSignals: [], outwardBroadcasts: [], actions: [] },
      { id: "p5", seat: "enlil", name: "Wine Ship", version: 1, orderIndex: 4, whenText: "", doText: "", paused: false, firedToday: 3, refusedToday: 0, loopPassesToday: 0, outcomeToday: "applied", inwardSignals: [], outwardBroadcasts: [], actions: [] },
    ],
    boardPost: {
      seat: "enlil",
      displayName: "Enlil",
      version: 2,
      text: "Buying surplus grain east of the river.",
      readers: ["ninsun"],
      updatedToday: true,
      day: 42,
    },
    ...overrides,
  } as unknown as AgentDistrictData;
}

function makeFrame(day: number, agent: AgentDistrictData, sourceId = "run-a"): ResearchDayFrame {
  return {
    sourceId,
    runName: "test-run",
    day,
    agents: [agent],
  } as unknown as ResearchDayFrame;
}

describe("FollowTelemetryCard — deriveFollowTelemetry", () => {
  it("returns null when the requested seat does not exist on the frame", () => {
    const cur = makeFrame(10, makeAgent({ seat: "ninsun" }));
    expect(deriveFollowTelemetry(null, cur, "unknown")).toBeNull();
  });

  it("extracts real coin delta, top 3 fired policies descending, human wakeCause, and verbatim quote", () => {
    const prev = makeFrame(41, makeAgent({ wealth: 1200 }));
    const cur = makeFrame(42, makeAgent({ wealth: 1620, wakeCause: "wake_policy:signal:grain_low" }));

    const data = deriveFollowTelemetry(prev, cur, "enlil", { nickname: "Enlil", baseHex: "#3b6e8c" });
    expect(data).not.toBeNull();
    expect(data!.awake).toBe(true);
    expect(data!.coinDelta).toBe(420);
    expect(data!.coinDeltaText).toBe("+420");
    expect(data!.wakeCauseLabel).toBe("Signal: grain low");
    expect(data!.recentFirings.map((f) => [f.id, f.firedToday])).toEqual([
      ["p2", 5],
      ["p5", 3],
      ["p1", 2],
    ]);
    expect(data!.quote).toBe("Buying surplus grain east of the river.");
    expect(data!.sleepLabel).toBeNull();
  });

  it("omits coin delta when switching runs, when prevFrame is null, or when prevFrame is not day - 1", () => {
    const prevOtherRun = makeFrame(41, makeAgent({ wealth: 100 }), "other-run");
    const prevSeekJump = makeFrame(30, makeAgent({ wealth: 100 }), "run-a");
    const cur = makeFrame(42, makeAgent({ wealth: 1620 }), "run-a");
    expect(deriveFollowTelemetry(null, cur, "enlil")!.coinDelta).toBeNull();
    expect(deriveFollowTelemetry(prevOtherRun, cur, "enlil")!.coinDelta).toBeNull();
    expect(deriveFollowTelemetry(prevSeekJump, cur, "enlil")!.coinDelta).toBeNull();
    expect(deriveFollowTelemetry(prevSeekJump, cur, "enlil")!.coinDeltaText).toBeNull();
  });

  it("leaves wakeCauseLabel null when wakeCause is missing or blank, and prefers identity -> displayName -> seat", () => {
    const missing = makeFrame(12, makeAgent({ wakeCause: undefined, displayName: "Enlil the Elder" } as Partial<AgentDistrictData>));
    const d1 = deriveFollowTelemetry(null, missing, "enlil")!;
    expect(d1.wakeCauseLabel).toBeNull();
    expect(d1.name).toBe("Enlil the Elder");

    const blank = makeFrame(12, makeAgent({ wakeCause: "   ", displayName: "Enlil the Elder" } as Partial<AgentDistrictData>));
    const d2 = deriveFollowTelemetry(null, blank, "enlil", { nickname: "Ninsun", baseHex: "#3b6e8c" })!;
    expect(d2.wakeCauseLabel).toBeNull();
    expect(d2.name).toBe("Ninsun");

    const scheduled = makeFrame(12, makeAgent({ wakeCause: "scheduled" }));
    expect(deriveFollowTelemetry(null, scheduled, "enlil")!.wakeCauseLabel).toBe("Scheduled turn");
  });

  it("collapses sleeping agents to exact human sleep label with zero engineering jargon", () => {
    const curNum = makeFrame(42, makeAgent({ awake: false, sleepUntil: 49, policyCount: 3 }));
    const d1 = deriveFollowTelemetry(null, curNum, "enlil", { nickname: "Enlil", baseHex: "#3b6e8c" })!;
    expect(d1.awake).toBe(false);
    expect(d1.sleepLabel).toBe("Enlil · asleep until D49");

    const curRule = makeFrame(42, makeAgent({ awake: false, sleepUntil: "wake_policy", policyCount: 2 }));
    const d2 = deriveFollowTelemetry(null, curRule, "enlil", { nickname: "Enlil", baseHex: "#3b6e8c" })!;
    expect(d2.sleepLabel).toBe("Enlil · asleep · 2 programs running");

    for (const bad of ["0-LLM", "LLM", "P0", "afterlife", "IVA", "resolver"]) {
      expect(d1.sleepLabel!.includes(bad)).toBe(false);
      expect(d2.sleepLabel!.includes(bad)).toBe(false);
    }
  });

  it("humanizes snake_case and kebab-case policy names cleanly for display", () => {
    const cur = makeFrame(
      50,
      makeAgent({
        policies: [
          { id: "list_bricks", seat: "enlil", name: "list_bricks", version: 1, orderIndex: 0, whenText: "", doText: "", paused: false, firedToday: 4, refusedToday: 0, loopPassesToday: 0, outcomeToday: "applied", inwardSignals: [], outwardBroadcasts: [], actions: [] },
          { id: "order-cloth", seat: "enlil", name: "order_cloth", version: 1, orderIndex: 1, whenText: "", doText: "", paused: false, firedToday: 2, refusedToday: 0, loopPassesToday: 0, outcomeToday: "applied", inwardSignals: [], outwardBroadcasts: [], actions: [] },
        ] as unknown as AgentDistrictData["policies"],
      }),
    );
    const data = deriveFollowTelemetry(null, cur, "enlil")!;
    expect(data.recentFirings.map((f) => f.name)).toEqual(["List bricks", "Order cloth"]);
  });

  it("exposes canonical seatId and resolves wake_policy:message senders with house identity", () => {
    const sender = makeAgent({ seat: "S13", index: 13 });
    const receiver = makeAgent({ seat: "S00", index: 0, wakeCause: "wake_policy:message:S13" });
    const cur = {
      sourceId: "run-a",
      runName: "test-run",
      day: 42,
      agents: [receiver, sender],
    } as unknown as ResearchDayFrame;

    const data = deriveFollowTelemetry(null, cur, "S00", { nickname: "Slate", baseHex: "#24476e" })!;
    expect(data.seatId).toBe("Agent-1");
    expect(data.wakeCauseLabel).toMatch(/^Note from .+ \(Agent-14\)$/);
  });
});
