import { describe, expect, it } from "vitest";
import {
  ERIDU_DAWN_GOLD_HEX,
  ERIDU_DAWN_GOLD_SOFT_HEX,
  ERIDU_LAPIS_HEX,
  MIN_MAJOR_SHIPMENT_QTY,
  SHIPMENT_CONVOY_STYLE,
  classifyShipmentConvoy,
  computeMajorShipmentThreshold,
  detectCivicCompletionEvents,
  type ClassifiableCartTrip,
} from "./motion";
import type { AgentDistrictData, BuildingRole, CartTrip, ResearchDayFrame, RoleAggregate } from "./types";

function makeRoles(greatHouseCount = 0): Record<BuildingRole, RoleAggregate> {
  const empty = (role: BuildingRole, count = 0): RoleAggregate => ({
    role,
    count,
    maxLevel: count > 0 ? 1 : 0,
    working: count,
    starved: 0,
    idle: 0,
    pending: 0,
  });
  return {
    house: empty("house", 2),
    "great house": empty("great house", greatHouseCount),
    farm: empty("farm", 1),
    "flax field": empty("flax field"),
    "clay pit": empty("clay pit"),
    woodlot: empty("woodlot"),
    bakery: empty("bakery"),
    weavery: empty("weavery"),
    kiln: empty("kiln"),
    joinery: empty("joinery"),
    winery: empty("winery"),
    "guild hall": empty("guild hall"),
  };
}

function makeAgent(seat: string, displayName: string, greatHouseCount = 0): AgentDistrictData {
  return {
    seat,
    displayName,
    index: 0,
    q: 1,
    r: 0,
    colorHex: 0x3b6e84,
    coin: 100,
    wealth: 500,
    workers: 10,
    stock: { grain: 20 },
    awake: true,
    effort: "medium",
    computeSpentToday: 1,
    computeBalance: 10,
    roles: makeRoles(greatHouseCount),
    totalBuildings: 3 + greatHouseCount,
    guildHallCount: 0,
    maxHouseLevel: 1,
    signals: [],
    policies: [],
    policyCount: 0,
    firingsToday: 0,
    refusalsToday: 0,
    loopPassesToday: 0,
    libraryImports: 0,
    specialization: "Farming",
  };
}

function makeFrame(overrides: Partial<ResearchDayFrame> = {}): ResearchDayFrame {
  return {
    sourceId: "runs/astra-castle-n20-01/export",
    runName: "astra-castle-n20-01",
    isSynthetic: false,
    day: 10,
    totalDays: 100,
    agentCount: 2,
    score: 1000,
    totalBuildings: 6,
    awakeCount: 2,
    asleepCount: 0,
    totalPolicies: 2,
    totalFiringsToday: 1,
    totalRefusalsToday: 0,
    totalLoopPassesToday: 0,
    castle: {
      level: 0,
      monumentsBuilt: [],
      monumentsInProgress: [],
      openOrders: 1,
      openTraders: 0,
    },
    agents: [makeAgent("S00", "Enki", 0), makeAgent("S01", "Nanna", 0)],
    signalEdges: [],
    carts: [],
    ...overrides,
  };
}

function makeCart(overrides: Partial<ClassifiableCartTrip> = {}): ClassifiableCartTrip {
  return {
    id: "cart-1",
    fromSeat: "S00",
    toSeat: "S01",
    toKind: "agent",
    good: "grain",
    qty: 80,
    by: "policy",
    label: "S00 → S01 grain",
    ...overrides,
  };
}

describe("detectCivicCompletionEvents", () => {
  it("fires on sequential Citadel upgrades (L0 -> L1, L1 -> L2)", () => {
    const f0 = makeFrame({ day: 12, castle: { level: 0, monumentsBuilt: [], monumentsInProgress: [], openOrders: 1, openTraders: 0 } });
    const f1 = makeFrame({ day: 13, castle: { level: 1, monumentsBuilt: [], monumentsInProgress: [], openOrders: 1, openTraders: 0 } });
    const f2 = makeFrame({ day: 15, castle: { level: 2, monumentsBuilt: [], monumentsInProgress: [], openOrders: 1, openTraders: 0 } });

    const ev1 = detectCivicCompletionEvents(f0, f1);
    expect(ev1).toHaveLength(1);
    expect(ev1[0]).toMatchObject({
      kind: "castle_upgrade",
      day: 13,
      prevValue: 0,
      nextValue: 1,
      targetName: "castle",
      colorHex: ERIDU_DAWN_GOLD_SOFT_HEX,
    });

    // dayGap === 2 is also valid sequential step
    const ev2 = detectCivicCompletionEvents(f1, f2);
    expect(ev2).toHaveLength(1);
    expect(ev2[0]).toMatchObject({
      kind: "castle_upgrade",
      day: 15,
      prevValue: 1,
      nextValue: 2,
    });
  });

  it("fires on newly completed civic monuments (including duplicate kinds) and Great Houses", () => {
    const prev = makeFrame({
      day: 20,
      castle: { level: 1, monumentsBuilt: ["watchtower"], monumentsInProgress: ["temple"], openOrders: 1, openTraders: 0 },
      agents: [makeAgent("S00", "Enki", 0), makeAgent("S01", "Nanna", 1)],
    });
    const next = makeFrame({
      day: 21,
      castle: { level: 1, monumentsBuilt: ["watchtower", "watchtower", "temple"], monumentsInProgress: [], openOrders: 1, openTraders: 0 },
      agents: [makeAgent("S00", "Enki", 1), makeAgent("S01", "Nanna", 1)],
    });

    const events = detectCivicCompletionEvents(prev, next);
    expect(events).toHaveLength(3);
    expect(events.filter((e) => e.kind === "monument").map((e) => e.targetName)).toEqual(["watchtower", "temple"]);
    expect(events.filter((e) => e.kind === "great_house")).toMatchObject([
      { kind: "great_house", seat: "S00", prevValue: 0, nextValue: 1 },
    ]);
  });

  it("never fires on run switch, agent count change, backward seek, same day, or direct jump (dayGap > 2)", () => {
    const base = makeFrame({
      day: 10,
      castle: { level: 0, monumentsBuilt: [], monumentsInProgress: [], openOrders: 1, openTraders: 0 },
    });
    const upgraded = makeFrame({
      day: 11,
      castle: { level: 2, monumentsBuilt: ["temple"], monumentsInProgress: [], openOrders: 1, openTraders: 0 },
      agents: [makeAgent("S00", "Enki", 1), makeAgent("S01", "Nanna", 0)],
    });

    expect(detectCivicCompletionEvents(null, upgraded)).toEqual([]);
    expect(detectCivicCompletionEvents(base, { ...upgraded, sourceId: "runs/other/export" })).toEqual([]);
    expect(detectCivicCompletionEvents(base, { ...upgraded, agentCount: 3 })).toEqual([]);
    expect(detectCivicCompletionEvents(base, { ...upgraded, day: 10 })).toEqual([]);
    expect(detectCivicCompletionEvents(base, { ...upgraded, day: 9 })).toEqual([]);
    expect(detectCivicCompletionEvents(base, { ...upgraded, day: 13 })).toEqual([]);
  });

  it("returns [] when no civic project completed", () => {
    const f1 = makeFrame({
      day: 30,
      castle: { level: 1, monumentsBuilt: ["market"], monumentsInProgress: ["temple"], openOrders: 2, openTraders: 0 },
    });
    const f2 = makeFrame({
      day: 31,
      castle: { level: 1, monumentsBuilt: ["market"], monumentsInProgress: ["temple"], openOrders: 1, openTraders: 0 },
    });
    expect(detectCivicCompletionEvents(f1, f2)).toEqual([]);
  });
});

describe("classifyShipmentConvoy", () => {
  it("classifies Citadel and monument contribution carts as 'monument'", () => {
    const frame = makeFrame();

    expect(classifyShipmentConvoy(makeCart({ toKind: "castle", toSeat: "castle", qty: 40 }), frame)).toBe("monument");
    expect(classifyShipmentConvoy(makeCart({ isMonumentContribution: true, qty: 25 }), frame)).toBe("monument");
    expect(classifyShipmentConvoy(makeCart({ target: "watchtower", qty: 30 }), frame)).toBe("monument");
    expect(classifyShipmentConvoy(makeCart({ reason: "great house timber contribution", qty: 18 }), frame)).toBe("monument");
    expect(classifyShipmentConvoy(makeCart({ to: "citadel", qty: 10 }), frame)).toBe("monument");

    // Outbound delivery FROM castle to an agent is NOT a monument contribution
    expect(
      classifyShipmentConvoy(
        makeCart({ fromSeat: "castle", toSeat: "S00", toKind: "agent", qty: 50, label: "Castle → S00 coin" }),
        frame,
      ),
    ).toBe("routine");
  });

  it("classifies top-tier high-volume deliveries as 'major' and small deliveries as 'routine'", () => {
    const carts: CartTrip[] = [
      makeCart({ id: "c1", qty: 40 }),
      makeCart({ id: "c2", qty: 90 }),
      makeCart({ id: "c3", qty: 120 }),
      makeCart({ id: "c4", qty: 240 }),
      makeCart({ id: "c5", qty: 620 }),
      makeCart({ id: "c6", qty: 1400 }),
      makeCart({ id: "c7", qty: 55 }),
    ];
    const frame = makeFrame({ carts });
    const threshold = computeMajorShipmentThreshold(frame);
    expect(threshold).toBeGreaterThanOrEqual(MIN_MAJOR_SHIPMENT_QTY);
    expect(threshold).toBe(620);

    expect(classifyShipmentConvoy(carts[5]!, frame)).toBe("major");
    expect(classifyShipmentConvoy(carts[4]!, frame)).toBe("major");
    expect(classifyShipmentConvoy(carts[3]!, frame)).toBe("routine");
    expect(classifyShipmentConvoy(carts[0]!, frame)).toBe("routine");

    // Sparse low-volume day does not falsely elevate tiny carts
    const tinyFrame = makeFrame({ carts: [makeCart({ qty: 12 }), makeCart({ qty: 25 })] });
    expect(computeMajorShipmentThreshold(tinyFrame)).toBe(MIN_MAJOR_SHIPMENT_QTY);
    expect(classifyShipmentConvoy(makeCart({ qty: 25 }), tinyFrame)).toBe("routine");
  });

  it("provides distinct grounded Dawn-gold & Eridu-lapis visual specs without coral/neon", () => {
    const routine = SHIPMENT_CONVOY_STYLE.routine;
    const major = SHIPMENT_CONVOY_STYLE.major;
    const monument = SHIPMENT_CONVOY_STYLE.monument;

    expect(monument.scaleMult).toBeGreaterThan(major.scaleMult);
    expect(major.scaleMult).toBeGreaterThan(routine.scaleMult);
    expect(routine.escortLantern).toBe(false);
    expect(major.escortLantern).toBe(true);
    expect(monument.escortLantern).toBe(true);
    expect(monument.lanternScale).toBeGreaterThan(major.lanternScale);

    expect(monument.bodyTintHex).toBe(ERIDU_LAPIS_HEX);
    expect(monument.metalTintHex).toBe(ERIDU_DAWN_GOLD_HEX);
    expect(major.bodyTintHex).toBe(ERIDU_DAWN_GOLD_SOFT_HEX);
    expect(major.metalTintHex).toBe(ERIDU_DAWN_GOLD_HEX);

    for (const spec of [routine, major, monument]) {
      expect(spec.bodyTintHex).not.toBe(0xe8846b);
      expect(spec.metalTintHex).not.toBe(0xe8846b);
      expect(spec.emissiveTintHex).not.toBe(0xe8846b);
      expect(spec.lanternColorHex).not.toBe(0xe8846b);
    }
  });
});
