import { describe, expect, it } from "vitest";
import { allocationRows } from "../src/compute";
import type { ObserverEvent } from "../src/events.gen";
import { firingsOf, summarize } from "../src/network/summary";
import type { Snapshot } from "../src/types";

const emptySeat = {
  coin: 30, debt: 0, stock: { bread: 10 }, escrow: {}, workers: 4, priority: [], listings: {}, subscribe: [],
  post: { text: "", version: 0, readers: {} },
  ledger: { coin: 30, debt: 0, stock: 30, escrow: 0, buildings: 0 }, wealth: 60,
};
const SEATS = ["Agent-1", "Agent-2", "Agent-3"];
const snap = (day: number): Snapshot => ({ day, seats: Object.fromEntries(SEATS.map((s) => [s, emptySeat])), buildings: {},
  orders: {}, messages: {}, wealth: 180, score: 0, compute_surplus: 0 });
const summary1 = (events: ObserverEvent[]) => summarize(SEATS, [snap(0), snap(1)], [[], events], { bread: 3, coin: 1 });

const fired = (eid: string, policy: string, outcome: "applied" | "partial" | "refused", extra = {}): ObserverEvent => ({
  day: 1, phase: "policies", type: "policy_fired", seat: "Agent-1", provenance: "engine", eid,
  data: { policy, version: 1, trigger: "expr", do: "give", outcome, reason: outcome === "applied" ? "" : "no stock",
    allowance_left: 2, outflow_value: 6, steps_total: 2, steps_ok: outcome === "applied" ? 2 : outcome === "partial" ? 1 : 0,
    ...extra },
});
const give = (parent: string, n: number, to: string, qty: number): ObserverEvent[] => [
  { day: 1, phase: "policies", type: "resource_flow", seat: "Agent-1", provenance: "engine", eid: `${parent}.${n}`,
    cause_eid: parent, data: { item: "bread", qty: -qty, cause: "give", counterpart: to } },
  { day: 1, phase: "policies", type: "resource_flow", seat: to, provenance: "engine", eid: `${parent}.${n + 1}`,
    cause_eid: parent, data: { item: "bread", qty, cause: "give", counterpart: "Agent-1" } },
];
const tell = (parent: string, n: number, to: string, message: string): ObserverEvent => ({
  day: 1, phase: "policies", type: "message_queued", seat: "Agent-1", provenance: "engine", eid: `${parent}.${n}`,
  cause_eid: parent, data: { message, to, bytes: 5 },
});
const changed = (seat: string, data: Partial<Record<string, number | string>>): ObserverEvent => ({
  day: 1, phase: "open", type: "compute_changed", seat, provenance: "engine",
  data: { grant: 2, spent: 0, effort: "", saved: 0, sent: 0, received: 0, returned: 0, lost: 0, bonus: 0, opening: 0,
    closing: 0, ...data } as Extract<ObserverEvent, { type: "compute_changed" }>["data"],
});
const lookup = (seat: string, credits: number): ObserverEvent => ({
  day: 1, phase: "actions", type: "compute_lookup", seat, provenance: "engine",
  data: { steps: 1, credits, targets: [["Agent-2"]] },
});
const refund = (seat: string, credits: number): ObserverEvent => ({
  day: 1, phase: "open", type: "compute_refund", seat, provenance: "engine", data: { credits, lost: 0 },
});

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

  it("keeps lookup credits out of effort spending and takes them off the closing balance", () => {
    const summary = summary1([changed("Agent-1", { grant: 2, spent: 1, effort: "low", closing: 1 }), lookup("Agent-1", 1)]);
    const l = summary.ledger["Agent-1"]![1]!;
    expect(l.lookup).toBe(1);
    expect(l.spent).toBe(1);
    expect(l.closing).toBe(0);
  });
});

describe("E10 multi-step rules (Sol-2 finding 7)", () => {
  it("gives the gift to Agent-2 and the message to Agent-3 when a rule gives and then tells", () => {
    const sum = summary1([fired("d1:e1", "Agent-1/r1", "applied"), ...give("d1:e1", 1, "Agent-2", 2),
      tell("d1:e1", 3, "Agent-3", "m1")]);
    const gifts = sum.links.filter((l) => l.to.what === "gift:Agent-1");
    expect(gifts.map((l) => [l.to.seat, l.note])).toEqual([["Agent-2", "Agent-1/Agent-1/r1 gave 2 bread to Agent-2"]]);
    expect(sum.flows[1]).toEqual([{ from: "Agent-1", to: "Agent-2", item: "bread", qty: 2, by: "rule", policy: "Agent-1/r1" }]);
    expect(sum.messages.map((m) => [m.id, m.kind, m.to])).toEqual([["m1", "policy-message", "seat:Agent-3"]]);
    expect(sum.firings[1]![0]!.effects).toEqual([{ kind: "gift", to: "Agent-2", item: "bread", qty: 2 },
      { kind: "message", to: "Agent-3", message: "m1" }]);
    expect(sum.totals[1]!.autoGifts).toBe(1);
    expect(sum.activity.find((a) => a.kind === "auto-gift")?.to).toBe("seat:Agent-2");
  });

  it("keeps each gift of a rule that gives twice", () => {
    const sum = summary1([fired("d1:e1", "Agent-1/r1", "applied"), ...give("d1:e1", 1, "Agent-2", 2),
      ...give("d1:e1", 3, "Agent-3", 1)]);
    expect(sum.flows[1]!.map((f) => [f.to, f.qty])).toEqual([["Agent-2", 2], ["Agent-3", 1]]);
    expect(sum.links.filter((l) => l.to.what === "gift:Agent-1").map((l) => l.to.seat)).toEqual(["Agent-2", "Agent-3"]);
  });

  it("keeps the successful first step of a partial rule", () => {
    const sum = summary1([fired("d1:e1", "Agent-1/r1", "partial"), ...give("d1:e1", 1, "Agent-2", 2)]);
    expect(sum.flows[1]!.map((f) => [f.from, f.to, f.item, f.qty, f.by])).toEqual([["Agent-1", "Agent-2", "bread", 2, "rule"]]);
    expect(sum.links.some((l) => l.to.seat === "Agent-2" && l.to.what === "gift:Agent-1" && l.proof === "proved")).toBe(true);
    expect(sum.totals[1]!.autoGifts).toBe(1);
    expect(sum.totals[1]!.refused).toBe(0);
  });

  it("links a rule to the signals it recorded reading", () => {
    const sum = summary1([fired("d1:e1", "Agent-1/r1", "applied", {
      reads: [{ kind: "signal", ref: "Agent-2/s1", mode: "sig", value: true, value_day: 1 },
        { kind: "signal", ref: "Agent-2/s1", mode: "sig", value: true, value_day: 1 },
        { kind: "signal", ref: "Agent-3/s2", mode: "prev", value: 4, value_day: 0 },
        { kind: "signal", ref: "Agent-3/gone", mode: "sig", missing: true },
        { kind: "flag", seat: "Agent-2", flag: "hungry", value: true }],
    })]);
    const reads = sum.links.filter((l) => l.from.what.startsWith("signal:"));
    expect(reads.map((l) => [l.from.day, l.from.seat, l.from.what, l.to.what])).toEqual([
      [1, "Agent-2", "signal:s1", "fire:Agent-1/r1"], [0, "Agent-3", "signal:s2", "fire:Agent-1/r1"]]);
    expect(reads.every((l) => l.proof === "proved")).toBe(true);
  });
});

describe("E10 compute ledger and allocation (Sol-2 finding 10, Sol #16)", () => {
  it("adds a failed wake's refund to the closing balance and shows a paid lookup on its own", () => {
    const opened = changed("Agent-1", { opening: 5, grant: 2, spent: 4, effort: "medium", closing: 3 });
    for (const order of [[lookup("Agent-1", 1), refund("Agent-1", 4)], [refund("Agent-1", 4), lookup("Agent-1", 1)]]) {
      const sum = summary1([opened, ...order]);
      const l = sum.ledger["Agent-1"]![1]!;
      expect([l.spent, l.lookup, l.refunded, l.closing]).toEqual([4, 1, 4, 6]);   // 3 - 1 + 4
      const [row] = allocationRows(sum.ledger, SEATS, 1);
      expect(row).toEqual({ low: 0, medium: 0, high: 0, lookup: 1, kept: 1, saved: 0, sent: 0, lost: 0 });
    }
  });

  it("counts a free lookup as nothing and leaves effort spending alone", () => {
    const sum = summary1([changed("Agent-1", { opening: 4, grant: 2, spent: 2, effort: "high", closing: 4 }),
      lookup("Agent-1", 0), changed("Agent-2", { opening: 0, grant: 2, saved: 2, closing: 2 })]);
    const l = sum.ledger["Agent-1"]![1]!;
    expect([l.spent, l.lookup, l.refunded, l.closing]).toEqual([2, 0, 0, 4]);
    expect(allocationRows(sum.ledger, SEATS, 1)[0]).toEqual({ low: 0, medium: 0, high: 2, lookup: 0, kept: 2, saved: 2,
      sent: 0, lost: 0 });
  });
});
