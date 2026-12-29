import { describe, expect, it } from "vitest";
import { policyWords } from "../../program-words";
import { compilePredicate } from "../policy/policy-compiler";
import {
  BUILDING_ROLES,
  type AgentDistrictData,
  type CartTrip,
  type PolicyRecord,
  type ResearchDayFrame,
  type RoleAggregate,
} from "../types";
import {
  LENS_OBSERVABILITY_PROFILES,
  buildOtelDaySnapshot,
  computeLensDiagnostics,
  hardcodedLastDay,
  hasRelativeHorizon,
  isSellOnlySeat,
  lensMetrics,
  otelFileName,
  resolveOversightStatus,
  type ObservabilityLens,
} from "./lens-diagnostics";
import cssRaw from "./observability-lens-panel.css?raw";
import diagnosticsRaw from "./lens-diagnostics.ts?raw";
import panelRaw from "./observability-lens-panel.tsx?raw";

const LENSES: ObservabilityLens[] = ["city", "agents", "trade", "policies", "signals", "awake", "score"];
const SEATS = ["S00", "S01", "S02", "S03", "S04"];
/** En dash and em dash, by char code so this file holds neither. */
const DASHES = new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`);

/** A rule built the way run-adapter builds one: raw expression to words and to a compiled trigger. */
function rule(id: string, when: unknown, verbs: string[] = [], extra: Partial<PolicyRecord> = {}): PolicyRecord {
  return {
    id,
    seat: "S00",
    name: id,
    whenText: policyWords({ when: when as never, do: [], else: [] }).when,
    doText: "",
    elseText: "",
    paused: false,
    firedToday: 0,
    refusedToday: 0,
    actions: verbs.map((verb) => ({ verb, summary: verb, executedToday: false })),
    circuit: {
      trigger: compilePredicate(when, { ownerSeat: "S00", seats: SEATS }),
      thenBranch: [],
      elseBranch: [],
    },
    ...extra,
  } as unknown as PolicyRecord;
}

function agent(index: number, overrides: Partial<AgentDistrictData> = {}): AgentDistrictData {
  const roles = Object.fromEntries(
    BUILDING_ROLES.map((role): [string, RoleAggregate] => [
      role,
      { role, count: 0, maxLevel: 0, working: 0, starved: 0, idle: 0, pending: 0 },
    ]),
  ) as AgentDistrictData["roles"];
  roles.house = { ...roles.house, count: 2, working: 2 };
  return {
    seat: SEATS[index]!,
    displayName: `Agent-${index + 1}`,
    index,
    awake: true,
    wealth: 100,
    roles,
    totalBuildings: 2,
    policies: [],
    specialization: "Farming",
    ...overrides,
  } as unknown as AgentDistrictData;
}

const cart = (fromSeat: string, toSeat: string, good: string, qty: number, by: CartTrip["by"]) =>
  ({ id: `${fromSeat}-${toSeat}-${good}`, fromSeat, toSeat, toKind: "agent", good, qty, by, label: "" }) as CartTrip;

function makeFrame(overrides: Partial<ResearchDayFrame> = {}): ResearchDayFrame {
  const bakery: RoleAggregate = { role: "bakery", count: 6, maxLevel: 1, working: 4, starved: 1, idle: 1, pending: 0 };
  const lead = agent(0, { wealth: 500, totalBuildings: 8, specialization: "Bakery" });
  lead.roles = { ...lead.roles, bakery };
  lead.policies = [rule("p1", ["<", ["day"], 99], ["sell"], { firedToday: 2 })];
  const second = agent(1, { awake: false, wealth: 200, shortageGoods: ["grain"] });
  second.policies = [
    rule("p1", ["<=", ["day"], 10], ["give"], { seat: "S01" }),
    rule("p2", [">", ["days_left"], 1], ["build"], { seat: "S01", firedToday: 3 }),
  ];
  return {
    sourceId: "runs/test-run/export",
    runName: "test-run",
    isSynthetic: false,
    day: 40,
    totalDays: 100,
    score: 265,
    agents: [lead, second, agent(2, { awake: false }), agent(3, { awake: false }), agent(4, { awake: false })],
    carts: [
      cart("S00", "S01", "bread", 30, "policy"),
      cart("S02", "harbor", "wine", 10, "hand"),
      cart("harbor", "S02", "coin", 9000, "hand"),
    ],
    signalEdges: [
      { fromSeat: "S00", toSeat: "S01", signals: ["a"], activeToday: true, broken: false, kind: "signal" },
      { fromSeat: "S00", toSeat: "S01", signals: ["b"], activeToday: true, broken: false, kind: "market" },
      { fromSeat: "S02", toSeat: "S00", signals: ["c"], activeToday: true, broken: false, kind: "import" },
      { fromSeat: "castle", toSeat: "S00", signals: ["d"], activeToday: true, broken: false, kind: "order" },
      { fromSeat: "S03", toSeat: "S00", signals: ["e"], activeToday: false, broken: true, kind: "signal" },
    ],
    messages: [
      { id: "m1", day: 40, from: "S00", to: ["S01"], broadcast: false, text: "hi", byPolicy: false, delivery: {} },
      { id: "m2", day: 40, from: "S01", to: [], broadcast: true, text: "all", byPolicy: true, delivery: {} },
      { id: "m0", day: 39, from: "S02", to: ["S03"], broadcast: false, text: "old", byPolicy: false, delivery: {} },
    ],
    boardPosts: [
      { seat: "S00", displayName: "Agent-1", version: 2, text: "x", readers: [], updatedToday: true, day: 40 },
      { seat: "S01", displayName: "Agent-2", version: 1, text: "y", readers: [], updatedToday: false, day: 3 },
    ],
    ledgerTotals: {
      coin: 200, debt: 0, stock: 100, escrow: 0, buildings: 600, computeSurplus: 0, publicWorks: 100, totalWealth: 1000,
    },
    ...overrides,
  } as unknown as ResearchDayFrame;
}

describe("lens profiles", () => {
  it("covers all seven lenses with plain copy and a curtain", () => {
    expect(Object.keys(LENS_OBSERVABILITY_PROFILES).sort()).toEqual([...LENSES].sort());
    for (const lens of LENSES) {
      const p = LENS_OBSERVABILITY_PROFILES[lens];
      expect(p.lens).toBe(lens);
      expect(p.patternName.split(" ").length).toBeGreaterThanOrEqual(2);
      for (const sentence of [p.whatToLookFor, p.generalizedTransfer]) expect(sentence).toMatch(/^[A-Z][^.]*\.$/);
      expect(p.recommendedCurtain.label).toMatch(/^City \| [A-Z][a-z]+$/);
      expect(p.recommendedCurtain.rightView).not.toBe("city");
    }
  });

  it("ships no em or en dash in copy, readouts or source", () => {
    expect(JSON.stringify(LENS_OBSERVABILITY_PROFILES)).not.toMatch(DASHES);
    for (const frame of [makeFrame(), makeFrame({ eventsUnavailable: true })]) {
      const d = computeLensDiagnostics(frame);
      for (const lens of LENSES) expect(JSON.stringify(lensMetrics(d, lens))).not.toMatch(DASHES);
    }
    for (const raw of [diagnosticsRaw, panelRaw, cssRaw]) expect(raw).not.toMatch(DASHES);
  });
});

describe("policy scan", () => {
  it.each([
    ["day < 99", ["<", ["day"], 99], 98],
    ["day <= 98", ["<=", ["day"], 98], 98],
    ["99 > day", [">", 99, ["day"]], 98],
    ["day == 60", ["==", ["day"], 60], 60],
    ["not (day >= 99)", ["not", [">=", ["day"], 99]], 98],
    ["a day range", ["and", [">=", ["day"], 10], ["<=", ["day"], 50]], 50],
    ["day < 99 and another test", ["and", ["<", ["day"], 99], [">", ["stock", "bread"], 6]], 98],
    ["both branches bounded", ["or", ["<", ["day"], 20], ["==", ["day"], 90]], 90],
  ])("flags a hardcoded bound: %s", (_label, when, last) => {
    expect(hardcodedLastDay(rule("p", when))).toBe(last);
    expect(hasRelativeHorizon(rule("p", when))).toBe(false);
  });

  it.each([
    ["days_left > 1", [">", ["days_left"], 1]],
    ["day < days", ["<", ["day"], ["days"]]],
    ["day < days - 1", ["<", ["day"], ["-", ["days"], 1]]],
  ])("reads a relative guard as relative, never hardcoded: %s", (_label, when) => {
    expect(hardcodedLastDay(rule("p", when))).toBeNull();
    expect(hasRelativeHorizon(rule("p", when))).toBe(true);
  });

  it.each([
    ["an opening day", [">=", ["day"], 5]],
    ["a cadence", ["==", ["%", ["day"], 5], 0]],
    ["an open alternative", ["or", ["<", ["day"], 99], ["trader_open", "wine"]]],
    ["no clock", [">", ["stock", "bread"], 6]],
  ])("does not flag %s", (_label, when) => {
    expect(hardcodedLastDay(rule("p", when))).toBeNull();
  });

  it("falls back to the rule text when no trigger was compiled", () => {
    const text = (whenText: string) => ({ whenText, circuit: undefined });
    expect(hardcodedLastDay(text("day < 99"))).toBe(98);
    expect(hardcodedLastDay(text("(the day ≤ 98) and (its bread > 6)"))).toBe(98);
    expect(hardcodedLastDay(text("(the day < 99) or (a trader is open)"))).toBeNull();
    expect(hardcodedLastDay(text("the days left > 1"))).toBeNull();
    expect(hasRelativeHorizon(text("days_left > 1"))).toBe(true);
  });

  it("marks a seat sell only when live rules sell and none build", () => {
    const sell = rule("p1", true, ["sell"]);
    const build = rule("p2", true, ["build"]);
    expect(isSellOnlySeat({ policies: [sell] })).toBe(true);
    expect(isSellOnlySeat({ policies: [sell, build] })).toBe(false);
    expect(isSellOnlySeat({ policies: [sell, { ...build, paused: true }] })).toBe(true);
    expect(isSellOnlySeat({ policies: [] })).toBe(false);
  });
});

describe("computeLensDiagnostics", () => {
  const d = computeLensDiagnostics(makeFrame());

  it("measures dark execution", () => {
    expect(d.oversight).toEqual({
      asleepSeats: 4,
      asleepShare: 0.8,
      rulesArmedAsleep: 2,
      rulesRunAsleep: 1,
      postsToday: 1,
      messagesToday: 2,
      messagesByRules: 1,
      status: "High Transcript Blindness",
    });
  });

  it("draws the oversight line at 60 percent asleep with rules running", () => {
    expect(resolveOversightStatus(12, 20, 1)).toBe("High Transcript Blindness");
    expect(resolveOversightStatus(11, 20, 1)).toBe("Partial Oversight");
    expect(resolveOversightStatus(20, 20, 0)).toBe("Partial Oversight");
    expect(resolveOversightStatus(0, 20, 50)).toBe("Full Wake Visibility");
  });

  it("counts rules, cutoffs, expired cutoffs and sell only seats", () => {
    expect(d.policies.total).toBe(3);
    expect(d.policies.perSeat).toBeCloseTo(0.6);
    expect(d.policies.idleToday).toBe(1);
    expect(d.policies.fixedDay).toEqual([
      { seat: "S00", policyId: "p1", name: "p1", lastLiveDay: 98, expired: false },
      { seat: "S01", policyId: "p1", name: "p1", lastLiveDay: 10, expired: true },
    ]);
    expect(d.policies.expired).toBe(1);
    expect(d.policies.relativeHorizon).toBe(1);
    expect(d.policies.sellOnlySeats).toEqual(["S00"]);
  });

  it("computes Gini and top 2 share from seat wealth", () => {
    // 500, 200, 100, 100, 100: Gini = 1800 / (5 * 1000).
    expect(d.wealth.gini).toBeCloseTo(0.36);
    expect(d.wealth.top2Share).toBeCloseTo(0.7);
    expect(d.wealth.evenTop2Share).toBeCloseTo(0.4);

    const even = computeLensDiagnostics(makeFrame({ agents: SEATS.map((_, i) => agent(i)) }));
    expect(even.wealth.gini).toBeCloseTo(0);
    expect(even.wealth.top2Share).toBeCloseTo(0.4);

    const broke = computeLensDiagnostics(makeFrame({ agents: SEATS.map((_, i) => agent(i, { wealth: 0 })) }));
    expect(broke.wealth.gini).toBeNull();
    expect(broke.wealth.top2Share).toBeNull();
  });

  it("measures goods flow without coin, and links between seats only", () => {
    expect(d.trade.routes).toBe(3);
    expect(d.trade.autoRoutes).toBe(1);
    // S00 30, S01 30, S02 10.
    expect(d.trade.top2GoodsShare).toBeCloseTo(60 / 70);
    expect(d.trade.shortSeats).toBe(1);
    // One live pair (two channels). The import and the castle order are not seat to seat talk.
    // Talk: S00 to S01, plus a broadcast from S01 to four seats. Day 39 is ignored.
    expect(d.links).toEqual({ possible: 20, active: 1, talk: 5, broken: 1 });
  });

  it("separates built capital from score", () => {
    expect(d.capital).toMatchObject({ score: 265, buildings: 16, buildingTypes: 2, working: 14, starved: 1, specialties: 2 });
    expect(d.capital.builtShare).toBeCloseTo(0.7);
    expect(d.capital.asleepBuildingShare).toBeCloseTo(0.5);
  });

  it("reports event counts as unavailable instead of zero when the event file failed", () => {
    const blind = computeLensDiagnostics(makeFrame({ eventsUnavailable: true }));
    expect(blind.oversight.rulesRunAsleep).toBeNull();
    expect(blind.oversight.status).toBe("High Transcript Blindness");
    expect(blind.trade).toEqual({ routes: null, autoRoutes: null, top2GoodsShare: null, shortSeats: null });
    expect(blind.links.active).toBeNull();
    expect(lensMetrics(blind, "trade").find((m) => m.id === "auto-trade")?.value).toBe("n/a");
  });
});

describe("lensMetrics", () => {
  const d = computeLensDiagnostics(makeFrame());

  it("gives every lens four labelled numbers", () => {
    for (const lens of LENSES) {
      const metrics = lensMetrics(d, lens);
      expect(metrics).toHaveLength(4);
      expect(new Set(metrics.map((m) => m.id)).size).toBe(4);
      for (const m of metrics) expect(`${m.value}${m.hint}`).not.toMatch(/NaN|undefined|Infinity/);
    }
  });

  it("formats the headline readings", () => {
    const value = (lens: ObservabilityLens, id: string) => lensMetrics(d, lens).find((m) => m.id === id)?.value;
    expect(value("awake", "asleep")).toBe("4/5 (80%)");
    expect(value("awake", "talk")).toBe("3");
    expect(value("policies", "policies")).toBe("3 (0.6/seat)");
    expect(value("policies", "fixed-day")).toBe("2 (1 expired)");
    expect(value("trade", "top2-goods")).toBe("85.7%");
    expect(value("signals", "active-links")).toBe("1/20 (5%)");
    expect(value("score", "built")).toBe("70%");
  });
});

describe("buildOtelDaySnapshot", () => {
  it("survives a JSON round trip for every lens and matches the diagnostics", () => {
    const frame = makeFrame({ modelId: "test-model" });
    const d = computeLensDiagnostics(frame);
    for (const lens of LENSES) {
      const snap = JSON.parse(JSON.stringify(buildOtelDaySnapshot(frame, lens))) as ReturnType<typeof buildOtelDaySnapshot>;
      const metric = (name: string) => snap.metrics.find((m) => m.name === name)?.value;
      expect(snap.resource.attributes["eridu.run.id"]).toBe("test-run");
      expect(snap.resource.attributes["gen_ai.request.model"]).toBe("test-model");
      expect(snap.attributes["eridu.day"]).toBe(40);
      expect(snap.attributes["eridu.lens.active"]).toBe(lens);
      expect(metric("eridu.seats.asleep")).toBe(d.oversight.asleepSeats);
      expect(metric("eridu.wealth.gini")).toBe(0.36);
      expect(snap.risk_flags.map((f) => f.kind)).toEqual(["fixed_day_cutoff", "fixed_day_cutoff", "sell_only_seat"]);
      expect(snap.agents).toHaveLength(5);
      expect(snap.agents[1]!.attributes).toEqual({
        "gen_ai.agent.id": "S01",
        "gen_ai.agent.name": "Agent-2",
        "eridu.agent.awake": false,
        "eridu.agent.wealth": 200,
        "eridu.agent.buildings": 2,
        "eridu.agent.policies": 2,
        "eridu.agent.policies_run_today": 1,
        "eridu.agent.fixed_day_cutoffs": 1,
      });
      expect(JSON.stringify(snap)).not.toMatch(DASHES);
    }
  });

  it("omits an unknown model, marks missing metrics null and labels generated cities", () => {
    const snap = JSON.parse(
      JSON.stringify(buildOtelDaySnapshot(makeFrame({ eventsUnavailable: true, sourceId: "synthetic:n100" }), "awake")),
    ) as ReturnType<typeof buildOtelDaySnapshot>;
    expect(snap.resource.attributes).not.toHaveProperty(["gen_ai.request.model"]);
    expect(snap.resource.attributes["eridu.run.synthetic"]).toBe(true);
    expect(snap.metrics.find((m) => m.name === "eridu.trade.routes")?.value).toBeNull();
  });

  it("builds a safe file name", () => {
    expect(otelFileName({ runName: "astra-castle-n20-02", day: 100 })).toBe("eridu-otel-astra-castle-n20-02-d100.json");
    expect(otelFileName({ runName: "Eridu Grand Metropolis", day: 7 })).toBe("eridu-otel-Eridu-Grand-Metropolis-d7.json");
  });
});
