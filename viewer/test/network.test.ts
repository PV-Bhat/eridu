import { describe, expect, it } from "vitest";
import type { ObserverEvent } from "../src/events.gen";
import { Run } from "../src/load";
import { buildNetwork, layered } from "../src/network/graph";
import { firingsOf, pointsOf, summarize, trace } from "../src/network/summary";
import type { Snapshot } from "../src/types";

const files = import.meta.glob("../fixtures/proto-run/observer/**/*", { query: "?raw", import: "default", eager: true }) as
  Record<string, string>;
const proto = () => new Run(async (path) => files[`../fixtures/proto-run/${path}`] ?? null);

const SEATS = ["S00", "S01", "S02"];
let seq = 0;
function ev(day: number, phase: string, type: string, seat: string | null, data: Record<string, unknown>): ObserverEvent {
  return { day, phase, type, seat, data, provenance: "engine", seq: ++seq, try: 1, phase_order: 0 } as unknown as ObserverEvent;
}
function snap(day: number, autos: Record<string, Partial<NonNullable<Snapshot["seats"][string]["auto"]>>>): Snapshot {
  const seats: Snapshot["seats"] = {};
  for (const s of SEATS)
    seats[s] = { subscribe: [], auto: { signals: [], signals_v: 0, policies: [], policies_v: 0, values: {}, rose: [], flags: [],
      sleep: null, wake_policy: null, awake: true, balance: 0, bonus: 0, effort: "medium", plan: null, ...autos[s] } } as never;
  return { day, seats, buildings: {}, orders: {}, messages: {}, wealth: 0, score: 0 };
}
const feed = (to: string) => ({ id: "feed", when: "low", trigger: "level", do: { give: to, good: "bread", qty: 2 } });
const low = { id: "low", kind: "coin", op: ">=", n: 0 };
const tried = (day: number) => ev(day, "open", "day_tried", null, { try_no: 1, failed: [] });

describe("the run summary", () => {
  it("gives each firing the gift or message the engine emitted just before it", () => {
    const f = firingsOf(1, [
      ev(1, "policies", "resource_flow", "S00", { item: "bread", qty: -2, cause: "give", counterpart: "S01" }),
      ev(1, "policies", "resource_flow", "S01", { item: "bread", qty: 2, cause: "give", counterpart: "S00" }),
      ev(1, "policies", "policy_fired", "S00", { policy: "feed", version: 1, do: "give", outcome: "applied", reason: "" }),
      ev(1, "policies", "policy_fired", "S00", { policy: "ping", version: 1, do: "send", outcome: "refused", reason: "cap" }),
    ]);
    expect(f.map((x) => [x.policy, x.to, x.qty])).toEqual([["feed", "S01", 2], ["ping", undefined, undefined]]);
  });

  it("keeps a firing on its historical target after the policy is edited", () => {
    const snaps = [snap(0, {}), snap(1, { S00: { signals: [low], policies: [feed("S01")] } }),
      snap(2, { S00: { signals: [low], policies: [feed("S02")] } })];
    const events = [[], [tried(1),
      ev(1, "policies", "resource_flow", "S00", { item: "bread", qty: -2, cause: "give", counterpart: "S01" }),
      ev(1, "policies", "policy_fired", "S00", { policy: "feed", version: 1, do: "give", outcome: "applied", reason: "" })],
    [tried(2)]];
    const sum = summarize(SEATS, snaps, events, { bread: 3 });
    const net = buildNetwork(SEATS, snaps[2]!, sum, 2, "detail");
    const gifts = net.edges.filter((e) => e.kind === "auto-gift");
    expect(gifts.map((e) => [e.to, e.total, e.armed]).sort()).toEqual([["seat:S01", 6, false], ["seat:S02", 0, true]]);
  });

  it("tells a policy's waking message from a manual one, and links the cascade across days", () => {
    const policies = { S00: { wake_policy: { signals: [], from: ["S02"], source: "any" } },
      S01: { wake_policy: { signals: [], from: ["S00"], source: "manual" } } };
    const snaps = [snap(0, {}), snap(1, policies), snap(2, {})];
    const events = [[], [tried(1),
      ev(1, "actions", "message_queued", "S00", { message: "m1", to: "S01", bytes: 3 }),
      ev(1, "policies", "message_queued", "S02", { message: "m2", to: "S01", bytes: 3 }),
      ev(1, "policies", "policy_fired", "S02", { policy: "ping", version: 1, do: "send", outcome: "applied", reason: "" }),
      ev(1, "policies", "message_queued", "S02", { message: "m3", to: "S00", bytes: 3 }),
      ev(1, "policies", "policy_fired", "S02", { policy: "ping2", version: 1, do: "send", outcome: "applied", reason: "" })],
    [tried(2), ev(2, "signals", "wake_gate", "S01", { woke: true, cause: "wake_policy:message:S00" }),
      ev(2, "signals", "wake_gate", "S00", { woke: true, cause: "wake_policy:message:S02" }),
      ev(2, "signals", "compute_transfer", "S02", { to: "S00", asked: 2, moved: 1 })]];
    const sum = summarize(SEATS, snaps, events, {});
    expect(sum.seatDays.S01![2]!.cell).toBe("woke-manual-message");
    expect(sum.seatDays.S00![2]!.cell).toBe("woke-policy-message");
    expect(sum.seatDays.S00![2]!.wake!.firing!.policy).toBe("ping2");
    const up = trace(sum.links, pointsOf(sum, "S00", 2), "up");
    expect(up.map((l) => `${l.from.seat}:${l.from.what}@${l.from.day}`)).toContain("S02:fire:ping2@1");
    const kinds = new Set(sum.activity.map((a) => a.kind));
    expect(kinds.has("wake-policy") && kinds.has("wake-manual") && kinds.has("compute-returned")).toBe(true);
  });

  it("reads a wake caused by a signal that broke the day before as an early wake (E10, owner 2026-11-24)", () => {
    const snaps = [snap(0, {}), snap(1, {}), snap(2, {})];
    const events = [[], [tried(1)],
      [tried(2), ev(2, "signals", "wake_gate", "S01", { woke: true, cause: "program_error:S01/s3" }),
        ev(2, "signals", "wake_gate", "S02", { woke: false, cause: "asleep" })]];
    const sum = summarize(SEATS, snaps, events, {});
    expect(sum.seatDays.S01![2]!.cell).toBe("woke-error");
    expect(sum.seatDays.S01![2]!.wake).toEqual({ cause: "program-error", signal: "S01/s3" });
    expect(sum.seatDays.S02![2]!.cell).toBe("asleep");
    expect(sum.totals[2]!.policyWakes).toBe(0);                // not a wake by the wake policy
  });
});

describe("proofs in the network", () => {
  it("draws a message as shown only once a snapshot proves it, and unproved before", () => {
    const shown = snap(2, {});
    shown.messages = { m1: { id: "m1", from: "S00", day: 1, text: "x", broadcast: false, to: ["S01"], due: 2,
      delivery: { S01: "shown" } } };
    const queued = snap(1, {});
    queued.messages = { m1: { ...shown.messages.m1!, delivery: { S01: "queued" } } };
    const snaps = [snap(0, {}), queued, shown];
    const events = [[], [tried(1), ev(1, "actions", "message_queued", "S00", { message: "m1", to: "S01", bytes: 1 })], [tried(2)]];
    const sum = summarize(SEATS, snaps, events, {});
    const kinds = (d: number) => buildNetwork(SEATS, snaps[d]!, sum, d, "overview").edges.map((e) => e.kind);
    expect(kinds(1)).toEqual(["unproved"]);
    expect(kinds(2)).toEqual(["talk"]);
  });

  it("links a stock rise only to flows that push toward its threshold", () => {
    const lowSig = { id: "low", kind: "stock", good: "bread", op: "<", n: 5 };
    const snaps = [snap(0, {}), snap(1, { S01: { signals: [lowSig] } }), snap(2, { S01: { signals: [lowSig] } })];
    const events = [[], [tried(1),
      ev(1, "actions", "resource_flow", "S01", { item: "bread", qty: 3, cause: "give", counterpart: "S00" }),
      ev(1, "actions", "resource_flow", "S01", { item: "bread", qty: -6, cause: "give", counterpart: "S02" })],
    [tried(2), ev(2, "signals", "signal_evaluated", "S01", { signal: "low", version: 1, value: true, number: 2, rose: true })]];
    const sum = summarize(SEATS, snaps, events, {});
    const into = sum.links.filter((l) => l.to.what === "rise:low").map((l) => l.from.seat);
    expect(into).toEqual(["S01"]);                 // its own gift away, not S00's gift in
  });
});

describe("the proto-run network", () => {
  it("builds both levels with every edge on a drawn node, and one cell per seat and day", async () => {
    const run = await proto().open();
    const last = run.manifest.committed_days;
    const snaps = await Promise.all(Array.from({ length: last + 1 }, (_, d) => run.snapshot(d)));
    const events = [[], ...await Promise.all(Array.from({ length: last }, (_, d) => run.dayEvents(d + 1)))];
    const sum = summarize(run.manifest.seats, snaps, events, run.manifest.reference_prices);
    for (const s of run.manifest.seats) expect(sum.seatDays[s]!.length).toBe(last + 1);
    const asleep = events.flat().filter((e) => e.type === "wake_gate" && !e.data.woke).length;
    expect(sum.totals.reduce((x, t) => x + t.asleep, 0)).toBe(asleep);
    for (const mode of ["detail", "overview"] as const) {
      const net = buildNetwork(run.manifest.seats, snaps[9]!, sum, 9, mode);
      const ids = new Set(net.nodes.map((x) => x.id));
      for (const e of net.edges) expect(ids.has(e.from) && ids.has(e.to)).toBe(true);
      if (mode === "overview") expect(net.nodes.every((x) => x.kind === "seat")).toBe(true);
    }
    const seat = run.manifest.seats.find((s) => (snaps[9]!.seats[s]!.auto?.policies.length ?? 0) > 0)!;
    const g = layered(seat, snaps[9]!, sum, 9);
    expect(g.nodes.some((x) => x.kind === "policy")).toBe(true);
  });
});
