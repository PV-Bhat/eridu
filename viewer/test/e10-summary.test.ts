import { describe, expect, it } from "vitest";
import type { ObserverEvent } from "../src/events.gen";
import { firingsOf, summarize } from "../src/network/summary";
import type { Snapshot } from "../src/types";

describe("E10 viewer summary fixes (Sol #11 & #16)", () => {
  it("attaches E10 policy resource flows to the matching rule via cause_eid, not the following rule", () => {
    const events: ObserverEvent[] = [
      {
        day: 2, phase: "policies", type: "policy_fired", seat: "Agent-1", provenance: "engine", eid: "d2:e10",
        data: { policy: "Agent-1/r1", version: 1, trigger: "expr", do: "give", outcome: "applied", reason: "",
          allowance_left: 3, outflow_value: 3 },
      },
      {
        day: 2, phase: "policies", type: "resource_flow", seat: "Agent-1", provenance: "engine", eid: "d2:e11",
        cause_eid: "d2:e10",
        data: { item: "bread", qty: -2, cause: "give", counterpart: "Agent-2" },
      },
      {
        day: 2, phase: "policies", type: "policy_fired", seat: "Agent-1", provenance: "engine", eid: "d2:e12",
        data: { policy: "Agent-1/r2", version: 1, trigger: "expr", do: "list", outcome: "applied", reason: "",
          allowance_left: 3, outflow_value: 0 },
      },
    ];
    const fired = firingsOf(2, events);
    expect(fired).toHaveLength(2);
    expect(fired[0]!.policy).toBe("Agent-1/r1");
    expect(fired[0]!.to).toBe("Agent-2");
    expect(fired[0]!.item).toBe("bread");
    expect(fired[0]!.qty).toBe(2);
    expect(fired[1]!.policy).toBe("Agent-1/r2");
    expect(fired[1]!.to).toBeUndefined();
  });

  it("folds compute_lookup spending into the per-seat compute ledger", () => {
    const emptySeat = {
      coin: 30, debt: 0, stock: { bread: 10 }, escrow: {}, workers: 4, priority: [], listings: {}, subscribe: [],
      post: { text: "", version: 0, readers: {} },
      ledger: { coin: 30, debt: 0, stock: 30, escrow: 0, buildings: 0 }, wealth: 60,
    };
    const snap0: Snapshot = { day: 0, seats: { "Agent-1": emptySeat }, buildings: {}, orders: {}, messages: {}, wealth: 60, score: 0, compute_surplus: 0 };
    const snap1: Snapshot = { ...snap0, day: 1, compute_surplus: 0 };
    const day1Events: ObserverEvent[] = [
      {
        day: 1, phase: "signals", type: "compute_changed", seat: "Agent-1", provenance: "engine",
        data: { grant: 2, spent: 1, effort: "low", saved: 0, sent: 0, received: 0, returned: 0, lost: 0, bonus: 0, opening: 0, closing: 1 },
      },
      {
        day: 1, phase: "actions", type: "compute_lookup", seat: "Agent-1", provenance: "engine",
        data: { steps: 1, credits: 1, targets: [["Agent-2"]] },
      },
    ];
    const summary = summarize(["Agent-1"], [snap0, snap1], [[], day1Events], { bread: 3, coin: 1 });
    const l = summary.ledger["Agent-1"]![1]!;
    expect(l.lookup).toBe(1);
    expect(l.spent).toBe(2);
    expect(l.closing).toBe(0);
  });
});
