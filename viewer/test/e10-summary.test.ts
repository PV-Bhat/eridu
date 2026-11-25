import { describe, expect, it } from "vitest";
import { allocationRows } from "../src/compute";
import type { ObserverEvent } from "../src/events.gen";
import { firingsOf, libraryOf, libraryWords, loopWords, summarize, trace } from "../src/network/summary";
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
const refund = (seat: string, credits: number, lost = 0): ObserverEvent => ({
  day: 1, phase: "open", type: "compute_refund", seat, provenance: "engine", data: { credits, lost },
});

describe("E10 viewer summary fixes (Sol #11 & #16)", () => {
  it("attaches E10 policy resource flows to the matching policy via cause_eid, not the following policy", () => {
    const events: ObserverEvent[] = [
      {
        day: 2, phase: "policies", type: "policy_fired", seat: "Agent-1", provenance: "engine", eid: "d2:e10",
        data: { policy: "Agent-1/p1", version: 1, trigger: "expr", do: "give", outcome: "applied", reason: "",
          allowance_left: 3, outflow_value: 3 },
      },
      {
        day: 2, phase: "policies", type: "resource_flow", seat: "Agent-1", provenance: "engine", eid: "d2:e11",
        cause_eid: "d2:e10",
        data: { item: "bread", qty: -2, cause: "give", counterpart: "Agent-2" },
      },
      {
        day: 2, phase: "policies", type: "policy_fired", seat: "Agent-1", provenance: "engine", eid: "d2:e12",
        data: { policy: "Agent-1/p2", version: 1, trigger: "expr", do: "list", outcome: "applied", reason: "",
          allowance_left: 3, outflow_value: 0 },
      },
    ];
    const fired = firingsOf(2, events);
    expect(fired).toHaveLength(2);
    expect(fired[0]!.policy).toBe("Agent-1/p1");
    expect(fired[0]!.to).toBe("Agent-2");
    expect(fired[0]!.item).toBe("bread");
    expect(fired[0]!.qty).toBe(2);
    expect(fired[1]!.policy).toBe("Agent-1/p2");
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

describe("E10 multi-step policies (Sol-2 finding 7)", () => {
  it("gives the gift to Agent-2 and the message to Agent-3 when a policy gives and then tells", () => {
    const sum = summary1([fired("d1:e1", "Agent-1/p1", "applied"), ...give("d1:e1", 1, "Agent-2", 2),
      tell("d1:e1", 3, "Agent-3", "m1")]);
    const gifts = sum.links.filter((l) => l.to.what === "gift:Agent-1");
    expect(gifts.map((l) => [l.to.seat, l.note])).toEqual([["Agent-2", "Agent-1/Agent-1/p1 gave 2 bread to Agent-2"]]);
    expect(sum.flows[1]).toEqual([{ from: "Agent-1", to: "Agent-2", item: "bread", qty: 2, by: "policy", policy: "Agent-1/p1" }]);
    expect(sum.messages.map((m) => [m.id, m.kind, m.to])).toEqual([["m1", "policy-message", "seat:Agent-3"]]);
    expect(sum.firings[1]![0]!.effects).toEqual([{ kind: "gift", to: "Agent-2", item: "bread", qty: 2, eid: "d1:e1.1" },
      { kind: "message", to: "Agent-3", message: "m1" }]);
    expect(sum.totals[1]!.autoGifts).toBe(1);
    expect(sum.activity.find((a) => a.kind === "auto-gift")?.to).toBe("seat:Agent-2");
  });

  it("keeps each gift of a policy that gives twice", () => {
    const sum = summary1([fired("d1:e1", "Agent-1/p1", "applied"), ...give("d1:e1", 1, "Agent-2", 2),
      ...give("d1:e1", 3, "Agent-3", 1)]);
    expect(sum.flows[1]!.map((f) => [f.to, f.qty])).toEqual([["Agent-2", 2], ["Agent-3", 1]]);
    expect(sum.links.filter((l) => l.to.what === "gift:Agent-1").map((l) => l.to.seat)).toEqual(["Agent-2", "Agent-3"]);
  });

  it("keeps the successful first step of a partial policy", () => {
    const sum = summary1([fired("d1:e1", "Agent-1/p1", "partial"), ...give("d1:e1", 1, "Agent-2", 2)]);
    expect(sum.flows[1]!.map((f) => [f.from, f.to, f.item, f.qty, f.by])).toEqual([["Agent-1", "Agent-2", "bread", 2, "policy"]]);
    expect(sum.links.some((l) => l.to.seat === "Agent-2" && l.to.what === "gift:Agent-1" && l.proof === "proved")).toBe(true);
    expect(sum.totals[1]!.autoGifts).toBe(1);
    expect(sum.totals[1]!.refused).toBe(0);
  });

  it("links a policy to the signals it recorded reading", () => {
    const sum = summary1([fired("d1:e1", "Agent-1/p1", "applied", {
      reads: [{ kind: "signal", ref: "Agent-2/s1", mode: "sig", value: true, value_day: 1 },
        { kind: "signal", ref: "Agent-2/s1", mode: "sig", value: true, value_day: 1 },
        { kind: "signal", ref: "Agent-3/s2", mode: "prev", value: 4, value_day: 0 },
        { kind: "signal", ref: "Agent-3/gone", mode: "sig", missing: true },
        { kind: "flag", seat: "Agent-2", flag: "hungry", value: true }],
    })]);
    const reads = sum.links.filter((l) => l.from.what.startsWith("signal:"));
    expect(reads.map((l) => [l.from.day, l.from.seat, l.from.what, l.to.what])).toEqual([
      [1, "Agent-2", "signal:s1", "fire:Agent-1/p1"], [0, "Agent-3", "signal:s2", "fire:Agent-1/p1"]]);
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

describe("E10 review 3 regressions", () => {
  const evaluated = (eid: string, seat: string, signal: string, reads: Record<string, unknown>[] = [],
    phase: "signals" | "policies" = "signals"): ObserverEvent => ({
    day: 1, phase, type: "signal_evaluated", seat, provenance: "engine", eid,
    data: { signal, version: 1, value: false, number: null, rose: false, reads },
  });

  it("keeps the true existence check and the false value read on the same day", () => {
    const ref = "Agent-2/s1";
    const sum = summary1([evaluated("d1:e1", "Agent-2", ref), fired("d1:e2", "Agent-1/p1", "applied", {
      reads: [{ kind: "signal", ref, mode: "exists", value: true, value_day: 1, cause_eid: "d1:e1" },
        { kind: "signal", ref, mode: "sig", value: false, value_day: 1, cause_eid: "d1:e1" }],
    })]);
    const reads = trace(sum.links, [{ day: 1, seat: "Agent-1", what: "fire:Agent-1/p1", eid: "d1:e2" }], "up");
    expect(reads.map((l) => [l.mode, l.from.eid, l.note.endsWith("true"), l.note.endsWith("false")])).toEqual([
      ["exists", "d1:e1", true, false], ["sig", "d1:e1", false, true],
    ]);
  });

  it("traces a signal write to its firing policy", () => {
    const ref = "Agent-1/s1";
    const sum = summary1([fired("d1:e1", "Agent-1/p1", "applied"), {
      day: 1, phase: "policies", type: "signal_written", seat: "Agent-1", eid: "d1:e2", cause_eid: "d1:e1",
      provenance: "engine", data: { signal: ref, name: "ping", kind: "pulse", op: "pulse", old_value: false,
        new_value: true, writer_seat: "Agent-1", writer_kind: "policy", writer_ref: "Agent-1/p1" },
    }, fired("d1:e3", "Agent-1/p2", "applied", {
      reads: [{ kind: "signal", ref, mode: "sig", value: true, cause_eid: "d1:e2" }],
    })]);
    const links = trace(sum.links, [{ day: 1, seat: "Agent-1", what: "fire:Agent-1/p2", eid: "d1:e3" }], "up");
    expect(links.map(l => [l.from.eid, l.to.eid])).toEqual([["d1:e2", "d1:e3"], ["d1:e1", "d1:e2"]]);
  });

  it("follows computed-signal reads through the event IDs to the first signal", () => {
    for (const phase of ["signals", "policies"] as const) {
      const mode = phase === "signals" ? "sig" : "live_sig";
      const read = (ref: string, cause_eid: string) => ({ kind: "signal", ref, mode, value: false, cause_eid });
      const sum = summary1([evaluated("d1:e1", "Agent-3", "Agent-3/s2"),
        evaluated("d1:e2", "Agent-2", "Agent-2/s1", [read("Agent-3/s2", "d1:e1")], phase),
        evaluated("d1:e3", "Agent-1", "Agent-1/s1", [read("Agent-2/s1", "d1:e2")], phase),
        fired("d1:e4", "Agent-1/p1", "applied", { reads: [read("Agent-1/s1", "d1:e3")] })]);
      const reads = trace(sum.links, [{ day: 1, seat: "Agent-1", what: "fire:Agent-1/p1", eid: "d1:e4" }], "up");
      expect(reads.map((l) => [l.from.eid, l.to.eid])).toEqual([["d1:e3", "d1:e4"], ["d1:e2", "d1:e3"], ["d1:e1", "d1:e2"]]);
    }
  });

  it("labels a bread fill and a timber gift by their child events and links the selected request", () => {
    const request = (message: string): ObserverEvent => ({
      day: 1, phase: "actions", type: "message_queued", seat: "Agent-2", provenance: "manual",
      data: { message, to: "Agent-1", bytes: 10 },
    });
    const effects: ObserverEvent[] = [
      { day: 2, phase: "policies", type: "resource_flow", seat: "Agent-1", provenance: "engine", cause_eid: "d2:e1",
        data: { item: "bread", qty: -2, cause: "give", counterpart: "Agent-2", verb: "fill", request: "m2" } },
      { day: 2, phase: "policies", type: "resource_flow", seat: "Agent-1", provenance: "engine", cause_eid: "d2:e1",
        data: { item: "timber", qty: -1, cause: "give", counterpart: "Agent-3", verb: "give" } },
    ];
    const sum = summarize(SEATS, [snap(0), snap(1), snap(2)],
      [[], [request("m1"), request("m2")], [{ ...fired("d2:e1", "Agent-1/p1", "applied", { do: "fill" }), day: 2 }, ...effects]],
      { bread: 3, timber: 2 });
    expect(sum.activity.map((a) => [a.kind, a.to, a.perDay[2]])).toEqual([
      ["fill", "seat:Agent-2", 6], ["auto-gift", "seat:Agent-3", 2],
    ]);
    expect(sum.links.filter((l) => l.from.what.startsWith("talk:")).map((l) => [l.from.what, l.to.eid]))
      .toEqual([["talk:m2", "d2:e1"]]);
  });

  it("puts the lost credit from a failed medium wake in the cap loss bar", () => {
    const open = changed("Agent-1", { opening: 7, grant: 2, spent: 2, effort: "medium", closing: 7 });
    for (const order of [[open, refund("Agent-1", 1, 1)], [refund("Agent-1", 1, 1), open]]) {
      const sum = summary1(order);
      expect(sum.ledger["Agent-1"]![1]).toMatchObject({ refunded: 1, lost: 1, closing: 8 });
      expect(sum.computeLost["Agent-1"]![1]).toBe(1);
      expect(allocationRows(sum.ledger, SEATS, 1)[0]).toMatchObject({ medium: 0, lost: 1 });
    }
  });
});

describe("loop passes (E11 program steps)", () => {
  it("keeps each loop of a firing, its passes and what ended it, and says it in plain words", () => {
    const loops = [{ path: "do[0]", kind: "for", passes: 4, ended: "done", ended_step: "do[0]" },
      { path: "do[1]", kind: "while", passes: 1, ended: "break", ended_step: "do[1].body[0].if.then[0]" }];
    const [f] = firingsOf(1, [fired("d1:e1", "Agent-1/p1", "applied", { loops })]);
    expect(f!.loops).toEqual(loops);
    expect(f!.loops!.map(loopWords)).toEqual(["for do[0]: 4 passes, ended by done", "while do[1]: 1 pass, ended by break at do[1].body[0].if.then[0]"]);
    expect(firingsOf(1, [fired("d1:e2", "Agent-1/p2", "applied")])[0]!.loops).toBeUndefined();
  });
});

describe("the library (E11)", () => {
  const lib = (type: string, seat: string, data: Record<string, unknown>): ObserverEvent =>
    ({ day: 1, phase: "open", type, seat, provenance: "engine", data }) as unknown as ObserverEvent;

  it("keeps each day's library events and says them in plain words", () => {
    const events = [lib("library_published", "Agent-1", { entry: "Agent-1/p9", kind: "policy", name: "sell_wine", version: 1 }),
      lib("library_imported", "Agent-2", { entry: "Agent-1/p9", author: "Agent-1", local_id: "p4", name: "sell_wine", kind: "policy", version: 1 }),
      lib("library_updated", "Agent-1", { entry: "Agent-1/p9", kind: "policy", name: "sell_wine", version: 2, importers: ["Agent-2"] }),
      lib("library_broken", "Agent-3", { entry: "Agent-1/s2", author: "Agent-1", local_id: "s7", name: "spare", kind: "signal", reason: "the entry was removed" }),
      lib("library_detached", "Agent-2", { entry: "Agent-1/p9", author: "Agent-1", local_id: "p4", name: "sell_wine", kind: "policy", reason: "overwritten" }),
      lib("library_unpublished", "Agent-1", { entry: "Agent-1/p9", kind: "policy", reason: "removed" })];
    const notes = summary1(events).programs.library[1]!;
    expect(notes.map((n) => n.type)).toEqual(["published", "imported", "updated", "broken", "detached", "unpublished"]);
    expect(notes.map((n) => libraryWords(n, (s) => s))).toEqual([
      "Agent-1 published policy sell_wine (Agent-1/p9, v1)",
      "Agent-2 imported Agent-1's policy sell_wine as p4 (v1)",
      "Agent-1 updated policy sell_wine to v2: Agent-2 runs it from the next day",
      "Agent-3's s7 (Agent-1/s2) is broken: the entry was removed",
      "Agent-2's p4 no longer imports Agent-1/p9 (overwritten)",
      "Agent-1 took Agent-1/p9 out of the library (removed)"]);
  });

  it("lists each published entry with the agents that import it", () => {
    const withMachine = (policies: Record<string, unknown>) => ({ ...emptySeat, auto: { machine: { signals: {}, policies, policy_order: Object.keys(policies) } } });
    const day = { ...snap(1), library: { "Agent-1/p9": { entry: "Agent-1/p9", author: "Agent-1", id: "p9", kind: "policy", name: "sell_wine", version: 1,
      published_day: 1, updated_day: 1 } }, seats: { "Agent-1": withMachine({ p9: { id: "p9", name: "sell_wine" } }),
      "Agent-2": withMachine({ p4: { id: "p4", name: "sell_wine", import: "Agent-1/p9", import_author: "Agent-1", import_broken: false } }),
      "Agent-3": withMachine({ p2: { id: "p2", name: "sell_wine", import: "Agent-1/p9", import_broken: true } }) } } as unknown as Snapshot;
    expect(libraryOf(day, SEATS).map((e) => [e.entry, e.importers])).toEqual([["Agent-1/p9",
      [{ seat: "Agent-2", localId: "p4", broken: false }, { seat: "Agent-3", localId: "p2", broken: true }]]]);
    expect(libraryOf(snap(1), SEATS)).toEqual([]); // no library: nothing to show
  });
});
