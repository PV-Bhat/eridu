import { describe, expect, it } from "vitest";
import type { ObserverEvent } from "../src/events.gen";
import { Run } from "../src/load";
import { buildNetwork, layered } from "../src/network/graph";
import { firingsOf, pointsOf, summarize, trace } from "../src/network/summary";
import { GAME_CACHE_SCHEMA_VERSION } from "../src/prototype/game-cache";
import { summarizeTradeCorridors } from "../src/prototype/network-canvas";
import {
  buildFrameFromRealDay,
  hydrateCommunityCities,
  isCommunitySourceId,
  resolveAutoRunId,
  resolveInitialSource,
} from "../src/prototype/run-adapter";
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

describe("Sol R3 P1-1 trade ledger provenance & corridor units", () => {
  const makeRealRun = (seats: string[]): Run =>
    ({
      manifest: {
        contract: 1,
        run_id: "astra-day100-test",
        seed: "1",
        fingerprint: "test-fp",
        n: seats.length,
        days: 100,
        seats,
        phases: ["open", "signals", "actions", "policies", "production", "consumption", "close"],
        switches: {},
        stop_rules: { failed_seats_abort: 0, max_tries: 3, streak_limit: 3, attempts_per_try: 1 },
        reference_prices: { timber: 2, bread: 3, coin: 1 },
        rules: {},
        models: {},
        pins: {},
        status: "complete",
        stop_reason: null,
        committed_days: 100,
        aborted_tries: [],
        score: 1000,
      },
    }) as unknown as Run;

  const makeSnap = (seats: string[], day: number): Snapshot => {
    const seatRecs: Snapshot["seats"] = {};
    for (const s of seats) {
      seatRecs[s] = {
        coin: 100,
        debt: 0,
        stock: { timber: 500, bread: 100 },
        escrow: {},
        workers: 5,
        priority: [],
        listings: {},
        subscribe: [],
        post: { text: "", version: 0, readers: {} },
        ledger: { coin: 100, debt: 0, stock: 500, escrow: 0, buildings: 0 },
        wealth: 600,
      };
    }
    return { day, seats: seatRecs, buildings: {}, orders: {}, messages: {}, wealth: 600 * seats.length, score: 1000 };
  };

  it("bumps GAME_CACHE_SCHEMA_VERSION to 5 for multi-policy cart provenance", () => {
    expect(GAME_CACHE_SCHEMA_VERSION).toBe(5);
  });

  it("renders directed reference-city trades and sales without inventing a return leg", () => {
    const flow = (to: string, cause: string) => ev(100, "policies", "resource_flow", "S00",
      { from: "S00", to, good: "bread", qty: 10, cause, policy: "export_bread" });
    const frame = buildFrameFromRealDay("cities/demo", "demo", makeRealRun(SEATS), 100,
      makeSnap(SEATS, 100), null, [flow("S01", "give"), flow("harbor", "sale"), flow("missing", "give")]);
    expect(frame.carts).toHaveLength(2);
    expect(frame.carts[0]).toMatchObject({ fromSeat: "S00", toSeat: "S01", good: "bread", qty: 10, policyId: "export_bread" });
    expect(frame.carts[1]).toMatchObject({ fromSeat: "S00", toKind: "harbor", qty: 10 });
  });

  it("resolves order-independent multi-policy cause_eid provenance, exact ledger leg counts, and corridor units", () => {
    const seats = ["Agent-3", "Agent-17", "Agent-5"];
    const run = makeRealRun(seats);
    const s100 = makeSnap(seats, 100);
    const events: ObserverEvent[] = [
      // Policy-fired event BEFORE its caused resource_flow (real Astra Day 100 pull/"take" leg #1)
      {
        day: 100,
        phase: "policies",
        type: "policy_fired",
        seat: "Agent-3",
        eid: "d100:e641",
        provenance: "engine",
        data: { policy: "Agent-3/p47", name: "construction_supplies", version: 6, trigger: "expr", do: "for", outcome: "applied", reason: "", allowance_left: 1275, outflow_value: 0 },
      },
      {
        day: 100,
        phase: "policies",
        type: "resource_flow",
        seat: "Agent-17",
        eid: "d100:e817",
        cause_eid: "d100:e641",
        provenance: "engine",
        data: { item: "timber", qty: -1891, cause: "take", counterpart: "Agent-3", verb: "take" },
      },
      // resource_flow BEFORE its policy_fired event (proves order-independent cause_eid lookup!)
      {
        day: 100,
        phase: "policies",
        type: "resource_flow",
        seat: "Agent-17",
        eid: "d100:e837",
        cause_eid: "d100:e668",
        provenance: "engine",
        data: { item: "timber", qty: -268, cause: "take", counterpart: "Agent-3", verb: "take" },
      },
      {
        day: 100,
        phase: "policies",
        type: "policy_fired",
        seat: "Agent-3",
        eid: "d100:e668",
        provenance: "engine",
        data: { policy: "Agent-3/p68", name: "supply_processors", version: 1, trigger: "expr", do: "for", outcome: "applied", reason: "", allowance_left: 1275, outflow_value: 0 },
      },
      // Second good on the same corridor via explicit d.policy fallback (two repeated legs of the same policy)
      {
        day: 100,
        phase: "policies",
        type: "resource_flow",
        seat: "Agent-17",
        eid: "d100:e900",
        provenance: "engine",
        data: { item: "bread", qty: -40, cause: "give", counterpart: "Agent-3", policy: "Agent-17/p12" } as never,
      },
      {
        day: 100,
        phase: "policies",
        type: "resource_flow",
        seat: "Agent-17",
        eid: "d100:e901",
        provenance: "engine",
        data: { item: "bread", qty: -10, cause: "give", counterpart: "Agent-3", policy: "Agent-17/p12" } as never,
      },
      // Manual transfer (no policy)
      {
        day: 100,
        phase: "actions",
        type: "resource_flow",
        seat: "Agent-5",
        eid: "d100:e104",
        provenance: "manual",
        data: { item: "clay", qty: -600, cause: "take", counterpart: "Agent-3" },
      },
    ];

    const frame = buildFrameFromRealDay("runs/test", "astra-day100-test", run, 100, s100, null, events);
    expect(frame.carts).toHaveLength(3);
    const totalLegs = frame.carts.reduce((s, c) => s + (c.eventCount ?? 1), 0);
    expect(totalLegs).toBe(5);

    const timberRoute = frame.carts.find((c) => c.fromSeat === "Agent-17" && c.toSeat === "Agent-3" && c.good === "timber")!;
    expect(timberRoute.qty).toBe(2159);
    expect(timberRoute.by).toBe("policy");
    expect(timberRoute.eventCount).toBe(2);
    expect(timberRoute.policySeat).toBe("Agent-3");
    expect(timberRoute.policyId).toBe("Agent-3/p47");
    expect(timberRoute.policyName).toBe("construction_supplies");
    expect(timberRoute.policyRefs).toEqual([
      { seat: "Agent-3", policyId: "Agent-3/p47", policyName: "construction_supplies", qty: 1891, eventId: "d100:e641" },
      { seat: "Agent-3", policyId: "Agent-3/p68", policyName: "supply_processors", qty: 268, eventId: "d100:e668" },
    ]);
    expect(timberRoute.legs).toEqual([
      { qty: 1891, cause: "take", eventId: "d100:e817", causeEid: "d100:e641", policySeat: "Agent-3", policyId: "Agent-3/p47", policyName: "construction_supplies" },
      { qty: 268, cause: "take", eventId: "d100:e837", causeEid: "d100:e668", policySeat: "Agent-3", policyId: "Agent-3/p68", policyName: "supply_processors" },
    ]);

    const breadRoute = frame.carts.find((c) => c.good === "bread")!;
    expect(breadRoute.qty).toBe(50);
    expect(breadRoute.eventCount).toBe(2);
    expect(breadRoute.policyRefs).toHaveLength(1);
    expect(breadRoute.policyRefs![0]).toMatchObject({ seat: "Agent-17", policyId: "Agent-17/p12", qty: 50 });

    const manualRoute = frame.carts.find((c) => c.good === "clay")!;
    expect(manualRoute.by).toBe("hand");
    expect(manualRoute.eventCount).toBe(1);
    expect(manualRoute.policyRefs).toBeUndefined();

    // Single-route corridor matches exact Sol R3 P1-1 unit hierarchy wording
    const singleCorridors = summarizeTradeCorridors([timberRoute], "all");
    expect(singleCorridors).toHaveLength(1);
    expect(singleCorridors[0]!.detail).toBe("2.16k timber transferred today · 1 route (2 ledger legs) · 2 policies");

    // Multi-route corridor aggregates both timber + bread routes on Agent-17 -> Agent-3
    const allCorridors = summarizeTradeCorridors(frame.carts, "all");
    const a17ToA3 = allCorridors.find((c) => c.key === "Agent-17->Agent-3")!;
    expect(a17ToA3.routeCount).toBe(2);
    expect(a17ToA3.legCount).toBe(4);
    expect(a17ToA3.policyCount).toBe(3);
    expect(a17ToA3.detail).toBe("2.21k goods (mostly timber) transferred today · 2 routes (4 ledger legs) · 3 policies");
  });

  it("hydrates OpenEridu community cities from registry.json and resolves ?city=<slug> cleanly", () => {
    const cities = hydrateCommunityCities({
      cities: [
        {
          slug: "openeridu-ziggurat-metro-01",
          title: "Ziggurat Metro 01",
          tagline: "12-agent Cyber-Sumer skyline",
          author: "pruthvi",
          verifiedStatus: "verified_vanilla",
          highestTier: 6,
          uniqueBlueprints: 10,
          cityThemeName: "Golden Hour",
          agents: 12,
          days: 200,
          score: 842000,
        },
        {
          slug: "crimson-basalt-arcology-02",
          title: "Crimson Basalt Arcology",
          author: "pruthvi",
          verifiedStatus: "verified_custom_mod",
          customMods: ["obsidian-guild-tax-0.8x"],
          highestTier: 6,
          uniqueBlueprints: 8,
          cityThemeName: "Kiln Twilight",
          agents: 10,
          days: 160,
          score: 510000,
        },
      ],
    });
    expect(cities).toHaveLength(2);
    expect(isCommunitySourceId(cities[0]!.id)).toBe(true);
    expect(cities[0]!.isCommunityCity).toBe(true);
    expect(cities[0]!.verifiedStatus).toBe("verified_vanilla");
    expect(cities[1]!.verifiedStatus).toBe("verified_custom_mod");
    expect(cities[1]!.customMods).toEqual(["obsidian-guild-tax-0.8x"]);

    // Resolves both bare slug (?city=crimson-basalt-arcology-02) and full cities/ id
    const bySlug = resolveInitialSource(cities, "crimson-basalt-arcology-02");
    expect(bySlug.sourceId).toBe("cities/crimson-basalt-arcology-02");
    expect(bySlug.defaultDay).toBe(160);

    // Static hosting fallback prefers verified community city over synthetic:n100
    expect(resolveAutoRunId(cities)).toBe("cities/openeridu-ziggurat-metro-01");
  });
});
