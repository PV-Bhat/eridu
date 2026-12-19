import { describe, expect, it } from "vitest";
import { FloatType, HalfFloatType, Ray, Vector3 } from "three";
import {
  DEFAULT_DAY_LOOP_DURATION_SEC,
  createDayLoopClock,
  dayLoopCycleIndex,
  dayLoopPhase01,
  dayLoopPulse01,
  dayLoopSweepAngleRad,
  dayLoopWindow01,
} from "./day-loop";
import {
  SEAT_INDEX_CASTLE,
  SEAT_INDEX_HARBOR,
  SEAT_TEXTURE_HEIGHT,
  SEAT_TEXTURE_TOTAL_FLOATS,
  SEAT_TEXTURE_WIDTH,
  SeatStateCode,
  createSeatTextureStore,
} from "./seat-texture";
import {
  MAX_OVERVIEW_COMM_BUNDLES,
  buildStageNetworkIndex,
  createStageNetworkTracker,
} from "./stage-network";
import {
  DELIVERY_BURST_PERIOD_SEC,
  MAX_QUEUED_STACK_PER_RECIPIENT,
  MESSAGE_RIBBONS_MAX_DRAW_CALLS,
  VOICE_RING_PERIOD_SEC,
  computeCatenaryLift,
  createMessageRibbonsLayer,
  evaluateCatenaryPoint,
} from "./message-ribbons";
import {
  classifyTradeDestination,
  collectConfirmedPolicyEffectTrips,
  matchesStageTradeFlow,
} from "../trade-pipelines";
import {
  DEFAULT_STAGE_FLOW_CONFIG,
  StageFlowFlag,
  type AgentChatMessage,
  type CartTrip,
  type PolicyRecord,
  type ResearchDayFrame,
} from "../types";

function makeMinimalFrame(
  day: number,
  agents: Array<{ seat: string; awake: boolean; policyFiredTodayCount?: number }>,
  messages: AgentChatMessage[],
  opts?: {
    sourceId?: string;
    carts?: CartTrip[];
    boardPosts?: ResearchDayFrame["boardPosts"];
  },
): ResearchDayFrame {
  return {
    sourceId: opts?.sourceId ?? "runs/astra-guild-01/export",
    runName: "astra-guild-01",
    isSynthetic: false,
    day,
    totalDays: 100,
    agentCount: agents.length,
    score: 1000,
    totalBuildings: agents.length * 4,
    awakeCount: agents.filter((a) => a.awake).length,
    asleepCount: agents.filter((a) => !a.awake).length,
    totalPolicies: 2,
    totalFiringsToday: 1,
    totalRefusalsToday: 0,
    totalLoopPassesToday: 0,
    castle: {
      level: 1,
      monumentsBuilt: [],
      monumentsInProgress: [],
      openOrders: 0,
      openTraders: 0,
    },
    agents: agents.map((a, idx) => ({
      seat: a.seat,
      displayName: a.seat,
      index: idx,
      q: idx,
      r: 0,
      colorHex: 0x3b82f6,
      coin: 100,
      wealth: 500,
      workers: 4,
      stock: {},
      awake: a.awake,
      effort: "med",
      computeSpentToday: 0,
      computeBalance: 10,
      roles: {} as ResearchDayFrame["agents"][number]["roles"],
      totalBuildings: 4,
      guildHallCount: 0,
      maxHouseLevel: 2,
      signals: [],
      policies: [],
      policyCount: 0,
      firingsToday: a.policyFiredTodayCount ?? 0,
      policyFiredTodayCount: a.policyFiredTodayCount ?? 0,
      refusalsToday: 0,
      loopPassesToday: 0,
      libraryImports: 0,
      specialization: "Guild",
    })),
    signalEdges: [],
    carts: opts?.carts ?? [],
    messages,
    boardPosts: opts?.boardPosts ?? [],
  };
}

describe("Stage Phase-0: day-loop deterministic clock", () => {
  it("evaluates identical phase across forward steps, negative times, and random-access seeks", () => {
    expect(dayLoopPhase01(0, 4)).toBe(0);
    expect(dayLoopPhase01(1, 4)).toBeCloseTo(0.25, 9);
    expect(dayLoopPhase01(5, 4)).toBeCloseTo(0.25, 9);
    expect(dayLoopPhase01(-1, 4)).toBeCloseTo(0.75, 9);
    expect(dayLoopCycleIndex(9.2, 4)).toBe(2);
    expect(dayLoopSweepAngleRad(2, 4)).toBeCloseTo(Math.PI, 9);
    expect(dayLoopWindow01(0.5, 0.25, 0.75)).toBeCloseTo(0.5, 9);
    expect(dayLoopPulse01(0.1, 0.95, 0.2)).toBeCloseTo(0.25, 6);

    const clock = createDayLoopClock(DEFAULT_DAY_LOOP_DURATION_SEC);
    clock.setMode("fixed", 2.5);
    expect(clock.phase01()).toBeCloseTo(dayLoopPhase01(2.5), 9);
    // In fixed (cinema) mode, wall advance is a no-op unless forced
    clock.advance(0.5);
    expect(clock.timeSec).toBe(2.5);
    clock.setAbsoluteTime(1.25);
    expect(clock.phase01()).toBeCloseTo(dayLoopPhase01(1.25), 9);
  });
});

describe("Stage Phase-0: 256x2 SeatTextureStore GPU contract", () => {
  it("packs Row 0 head sockets and Row 1 evidence-gated states with RGBAFloat and HalfFloat fallback", () => {
    const store = createSeatTextureStore();
    expect(store.data.length).toBe(SEAT_TEXTURE_TOTAL_FLOATS);
    expect(store.texture.image.width).toBe(SEAT_TEXTURE_WIDTH);
    expect(store.texture.image.height).toBe(SEAT_TEXTURE_HEIGHT);
    expect(store.texture.type).toBe(FloatType);
    expect(store.indexOf("castle")).toBe(SEAT_INDEX_CASTLE);
    expect(store.indexOf("harbor")).toBe(SEAT_INDEX_HARBOR);

    expect(store.syncSeatIds(["Agent-1", "Agent-2", "Agent-4"])).toBe(true);
    // Idempotent second call -> zero rebuild
    expect(store.syncSeatIds(["Agent-1", "Agent-2", "Agent-4"])).toBe(false);

    store.writeSeat(1, 12.5, 6.25, -8.0, 1.15, SeatStateCode.ASLEEP_AUTOMATED, 0.65, 3, 1.0);
    expect(store.dirty).toBe(true);
    expect(store.commit()).toBe(true);
    expect(store.commit()).toBe(false);

    const out = { x: 0, y: 0, z: 0 };
    expect(store.readHeadBySeatInto("Agent-2", out)).toBe(true);
    expect(out).toEqual({ x: 12.5, y: 6.25, z: -8.0 });
    expect(store.getTokenScale(1)).toBeCloseTo(1.15, 5);
    expect(store.getStateCode(1)).toBe(SeatStateCode.ASLEEP_AUTOMATED);
    expect(store.getSleepProgress(1)).toBeCloseTo(0.65, 5);
    expect(store.getFiringsToday(1)).toBe(3);
    expect(store.getFocusWeight(1)).toBe(1);
    store.dispose();

    const halfStore = createSeatTextureStore({ forceHalfFloat: true });
    expect(halfStore.isHalfFloat).toBe(true);
    expect(halfStore.texture.type).toBe(HalfFloatType);
    halfStore.writeHead(0, 4, 8, -2, 1);
    expect(halfStore.commit()).toBe(true);
    expect(halfStore.halfData![0]).not.toBe(0);
    halfStore.dispose();
  });
});

describe("Stage Step 2: stage-network Acceptance Scene A, Scene B, rewind safety & 48-bundle cap", () => {
  it("handles Acceptance Scene A (astra-guild-01 D30->31: m111 queued->shown + separate m119 4-way broadcast + clean rewind)", () => {
    const seats = [
      { seat: "Agent-1", awake: false },
      { seat: "Agent-2", awake: true },
      { seat: "Agent-3", awake: false },
      { seat: "Agent-4", awake: true },
      { seat: "Agent-5", awake: false },
    ];
    const m111D30: AgentChatMessage = {
      id: "m111",
      day: 30,
      from: "Agent-2",
      to: ["Agent-4"],
      broadcast: false,
      text: "Check timber stock",
      byPolicy: false,
      delivery: { "Agent-4": "queued" },
    };
    const m111D31: AgentChatMessage = {
      ...m111D30,
      delivery: { "Agent-4": "shown" },
    };
    const m119D31: AgentChatMessage = {
      id: "m119",
      day: 31,
      from: "Agent-4",
      to: ["Agent-1", "Agent-2", "Agent-3", "Agent-5"],
      broadcast: true,
      text: "Guild update for all",
      byPolicy: false,
      delivery: {
        "Agent-1": "queued",
        "Agent-2": "queued",
        "Agent-3": "queued",
        "Agent-5": "queued",
      },
    };

    const frameD30 = makeMinimalFrame(30, seats, [m111D30]);
    const frameD31 = makeMinimalFrame(31, seats, [m111D31, m119D31]);

    const tracker = createStageNetworkTracker();
    const idxD30 = tracker.update(frameD30);
    expect(idxD30.queuedInboxBySeat.get("Agent-4")?.map((q) => q.msgId)).toEqual(["m111"]);
    expect(idxD30.deliveryBursts).toHaveLength(0);
    expect(idxD30.directBundles).toHaveLength(1);
    expect(idxD30.directBundles[0]!.status).toBe("queued");

    const idxD31 = tracker.update(frameD31);
    // m111 transitioned queued -> shown on D31!
    expect(idxD31.deliveryBursts).toHaveLength(1);
    expect(idxD31.deliveryBursts[0]!.msgId).toBe("m111");
    expect(idxD31.deliveryBursts[0]!.toSeat).toBe("Agent-4");
    expect(idxD31.queuedInboxBySeat.get("Agent-4") ?? []).toHaveLength(0);
    // m119 independently broadcasts to all 4 queued recipients (no invented link to m111!)
    expect(idxD31.broadcastBundles).toHaveLength(1);
    expect(idxD31.broadcastBundles[0]!.msgId).toBe("m119");
    expect(idxD31.broadcastBundles[0]!.recipients).toHaveLength(4);
    expect(idxD31.broadcastBundles[0]!.recipients.every((r) => r.status === "queued")).toBe(true);

    // Rewind D31 -> D30: ZERO stale D31 animations or bursts!
    const idxRewind = tracker.update(frameD30);
    expect(idxRewind.deliveryBursts).toHaveLength(0);
    expect(idxRewind.broadcastBundles).toHaveLength(0);
    expect(idxRewind.queuedInboxBySeat.get("Agent-4")?.map((q) => q.msgId)).toEqual(["m111"]);
  });

  it("handles Acceptance Scene B (astra-guild-01 D72->73: m147 queued on sleeping Agent-2 -> shown burst on wake)", () => {
    const m147D72: AgentChatMessage = {
      id: "m147",
      day: 72,
      from: "Agent-1",
      to: ["Agent-2"],
      broadcast: false,
      text: "Flour shipment ready",
      byPolicy: true,
      delivery: { "Agent-2": "queued" },
    };
    const m147D73: AgentChatMessage = {
      ...m147D72,
      delivery: { "Agent-2": "shown" },
    };

    const frameD72 = makeMinimalFrame(
      72,
      [
        { seat: "Agent-1", awake: true },
        { seat: "Agent-2", awake: false, policyFiredTodayCount: 1 },
      ],
      [m147D72],
    );
    const frameD73 = makeMinimalFrame(
      73,
      [
        { seat: "Agent-1", awake: true },
        { seat: "Agent-2", awake: true },
      ],
      [m147D73],
    );

    const idxD72 = buildStageNetworkIndex(frameD72);
    expect(idxD72.queuedInboxBySeat.get("Agent-2")?.length).toBe(1);
    expect(idxD72.queuedInboxBySeat.get("Agent-2")![0]!.sealKind).toBe("gear");

    const idxD73 = buildStageNetworkIndex(frameD73, { prevFrame: frameD72 });
    expect(idxD73.deliveryBursts).toHaveLength(1);
    expect(idxD73.deliveryBursts[0]!.msgId).toBe("m147");
    expect(idxD73.deliveryBursts[0]!.toSeat).toBe("Agent-2");
    expect(idxD73.queuedInboxBySeat.get("Agent-2") ?? []).toHaveLength(0);
  });

  it("removes broadcast recipient cap (>6 recipients), caps overview at 48 bundles, and reserves full budget for focused agent", () => {
    const agents = Array.from({ length: 16 }, (_, i) => ({ seat: `S${i + 1}`, awake: true }));
    const recipients12 = agents.slice(1, 13).map((a) => a.seat);
    const msgs: AgentChatMessage[] = [
      {
        id: "b1",
        day: 10,
        from: "S1",
        to: recipients12,
        broadcast: true,
        text: "Wide broadcast",
        byPolicy: false,
        delivery: Object.fromEntries(recipients12.map((r) => [r, "shown"])),
      },
    ];
    // Add 60 distinct direct messages to test 48 overview cap + focus reservation
    let msgIdx = 0;
    for (let i = 0; i < 12; i++) {
      for (let j = 0; j < 6; j++) {
        if (i === j) continue;
        msgs.push({
          id: `dm${msgIdx++}`,
          day: 10,
          from: `S${i + 1}`,
          to: [`S${j + 1}`],
          broadcast: false,
          text: "ping",
          byPolicy: false,
          delivery: { [`S${j + 1}`]: "shown" },
        });
      }
    }

    const frame = makeMinimalFrame(10, agents, msgs);
    const overview = buildStageNetworkIndex(frame);
    expect(overview.bundles.length).toBe(MAX_OVERVIEW_COMM_BUNDLES);
    const bcast = overview.broadcastBundles.find((b) => b.msgId === "b1");
    expect(bcast).toBeDefined();
    expect(bcast!.recipients.length).toBe(12); // ZERO 6-recipient truncation!

    const focused = buildStageNetworkIndex(frame, { focusedSeat: "S12" });
    const focusedTouches = focused.bundles.filter((b) => b.touchesFocus);
    expect(focusedTouches.length).toBeGreaterThan(0);
    // Every S12 bundle is guaranteed present
    expect(
      overview.totalActiveBundles > MAX_OVERVIEW_COMM_BUNDLES &&
        focusedTouches.every((b) => !b.dimmed),
    ).toBe(true);
  });
});

describe("Stage Step 2: message-ribbons (<= 4 draws, catenary curve, zero-rebuild opacity)", () => {
  it("stays strictly <= 4 instanced draws and evaluates head-height catenary lift cleanly", () => {
    expect(computeCatenaryLift(5)).toBe(1.8);
    expect(computeCatenaryLift(40)).toBeCloseTo(3.2, 6);
    expect(computeCatenaryLift(200)).toBe(6.0);

    const mid = { x: 0, y: 0, z: 0 };
    evaluateCatenaryPoint(0, 5, 0, 40, 5, 0, 3.2, 0.06, 0.5, mid);
    expect(mid.x).toBeCloseTo(20, 6);
    expect(mid.y).toBeCloseTo(5 + 3.2 * (1 - 0.06), 6);

    const seatTex = createSeatTextureStore();
    seatTex.syncSeatIds(["Agent-2", "Agent-4", "Agent-5"]);
    seatTex.writeHead(0, 0, 5, 0, 1);
    seatTex.writeHead(1, 30, 5, 0, 1);
    seatTex.writeHead(2, 15, 5, 25, 1);
    seatTex.commit();

    const frame = makeMinimalFrame(
      31,
      [
        { seat: "Agent-2", awake: true },
        { seat: "Agent-4", awake: true },
        { seat: "Agent-5", awake: false },
      ],
      [
        {
          id: "m111",
          day: 31,
          from: "Agent-2",
          to: ["Agent-4"],
          broadcast: false,
          text: "Direct policy msg",
          byPolicy: true,
          delivery: { "Agent-4": "shown" },
        },
        {
          id: "m119",
          day: 31,
          from: "Agent-4",
          to: ["Agent-2", "Agent-5"],
          broadcast: true,
          text: "Broadcast",
          byPolicy: false,
          delivery: { "Agent-2": "shown", "Agent-5": "queued" },
        },
      ],
      {
        boardPosts: [
          {
            seat: "Agent-2",
            displayName: "Agent-2",
            version: 2,
            text: "Timber offer",
            readers: ["Agent-4"],
            updatedToday: true,
            day: 31,
          },
        ],
      },
    );

    const net = buildStageNetworkIndex(frame);
    const layer = createMessageRibbonsLayer();
    layer.syncFromNetwork(net, seatTex);
    layer.update(1.5, seatTex, DEFAULT_DAY_LOOP_DURATION_SEC, 1080);

    const stats = layer.getStats();
    expect(VOICE_RING_PERIOD_SEC).toBeCloseTo(1.2, 6);
    expect(DELIVERY_BURST_PERIOD_SEC).toBeCloseTo(0.6, 6);
    expect(MAX_QUEUED_STACK_PER_RECIPIENT).toBe(5);
    expect(stats.drawCalls).toBeLessThanOrEqual(MESSAGE_RIBBONS_MAX_DRAW_CALLS);
    expect(stats.drawCalls).toBe(4);
    expect(stats.ribbonCount).toBeGreaterThanOrEqual(4); // direct + 2 bcast rays + 1 board reader thread
    // Strictly <= 1 envelope per ribbon (1 direct shown + 1 queued broadcast recipient = 2 total, ZERO double-stacking!)
    expect(stats.envelopeCount).toBe(2);
    // 1 sender broadcast voice ring + 2 recipient contact rings = 3 rings in 1 instanced draw
    expect(stats.voiceRingCount).toBe(3);
    expect(stats.steleCount).toBe(1);

    // Ray-pick directly through midpoint of Agent-2 <-> Agent-4 catenary span
    const pick = layer.pickRibbon(new Ray(new Vector3(15, 15, 0), new Vector3(0, -1, 0)));
    expect(pick).not.toBeNull();
    expect(["Agent-2", "Agent-4"]).toContain(pick!.fromSeat);
    expect(["Agent-2", "Agent-4"]).toContain(pick!.toSeat);

    // Uniform-only opacity off hides cleanly with 0 draws
    layer.setFlowOpacity(0);
    expect(layer.getStats().drawCalls).toBe(0);
    layer.setFlowOpacity(1);
    expect(layer.getStats().drawCalls).toBe(4);

    layer.dispose();
    seatTex.dispose();
  });
});

describe("Stage Step 2: Honest Trade/Castle/Harbor Split & Acceptance Scene C ConfirmedEffects", () => {
  it("never leaks Harbor sales into Castle Deliveries and enforces 6-bit StageFlowMask", () => {
    expect(classifyTradeDestination("harbor")).toBe("harbor");
    expect(classifyTradeDestination("castle")).toBe("castle");
    expect(classifyTradeDestination("S08")).toBe("agent");

    const peerTrip = { toSeat: "S08", toKind: "agent" as const };
    const castleTrip = { toSeat: "castle", toKind: "castle" as const };
    const harborTrip = { toSeat: "harbor", toKind: "harbor" as const };

    // Default (Messages + Sleep/Wake only): ALL trade flows OFF
    expect(matchesStageTradeFlow(peerTrip, DEFAULT_STAGE_FLOW_CONFIG)).toBe(false);
    expect(matchesStageTradeFlow(castleTrip, DEFAULT_STAGE_FLOW_CONFIG)).toBe(false);
    expect(matchesStageTradeFlow(harborTrip, DEFAULT_STAGE_FLOW_CONFIG)).toBe(false);

    // Castle Deliveries ON -> lights ONLY Castle, NEVER Harbor!
    const castleOnly = { mask: StageFlowFlag.CASTLE_DELIVERIES, harborSales: false };
    expect(matchesStageTradeFlow(castleTrip, castleOnly)).toBe(true);
    expect(matchesStageTradeFlow(harborTrip, castleOnly)).toBe(false);
    expect(matchesStageTradeFlow(peerTrip, castleOnly)).toBe(false);

    // Harbor Sales ON -> lights ONLY Harbor!
    const harborOnly = { mask: 0, harborSales: true };
    expect(matchesStageTradeFlow(harborTrip, harborOnly)).toBe(true);
    expect(matchesStageTradeFlow(castleTrip, harborOnly)).toBe(false);
    expect(matchesStageTradeFlow(peerTrip, harborOnly)).toBe(false);
  });

  it("Acceptance Scene C (openeridu-ziggurat-metro-01 D68): lights ONLY e470 (4 wine S04->S08), keeps Harbor e471 dark, and drops firing inference", () => {
    const carts: CartTrip[] = [
      {
        id: "cart-e470",
        fromSeat: "S04",
        toSeat: "S08",
        toKind: "agent",
        good: "wine",
        qty: 4,
        by: "policy",
        policySeat: "S04",
        policyId: "p12",
        legs: [{ qty: 4, cause: "policy", eventId: "e470", causeEid: "e469", policySeat: "S04", policyId: "p12" }],
        label: "4 wine S04->S08",
      },
      {
        id: "cart-e471",
        fromSeat: "S04",
        toSeat: "harbor",
        toKind: "harbor",
        good: "wine",
        qty: 35,
        by: "hand",
        legs: [{ qty: 35, cause: "sell", eventId: "e471" }],
        label: "35 wine S04->harbor",
      },
    ];

    const s04WinePolicy: PolicyRecord = {
      id: "p12",
      seat: "S04",
      name: "wine_to_s08",
      version: 1,
      orderIndex: 0,
      whenText: "stock wine > 6",
      doText: "give S08 wine 4",
      elseText: "",
      paused: false,
      firedToday: 1,
      refusedToday: 0,
      loopPassesToday: 0,
      outcomeToday: "applied",
      inwardSignals: [],
      outwardBroadcasts: [],
      actions: [
        { verb: "give", targetSeat: "S08", good: "wine", qty: 4, summary: "give S08 wine 4", executedToday: true },
        { verb: "sell", targetSeat: "harbor", good: "wine", qty: 35, summary: "sell harbor wine 35", executedToday: true },
      ],
      circuit: {
        schemaVersion: 1,
        ownerSeat: "S04",
        policyId: "p12",
        version: 1,
        orderIndex: 0,
        trigger: { kind: "stock", good: "wine", op: ">", threshold: 6, evalValue: null },
        thenBranch: [{ stepIndex: 0, verb: "give", good: "wine", qty: 4, targetSeat: "S08", targetKind: "seat" }],
        elseBranch: [],
        paused: false,
        evidence: [
          {
            eventId: "e469",
            day: 68,
            branch: "do",
            outcome: "applied",
            effects: [
              {
                kind: "give",
                good: "wine",
                qty: 4,
                fromSeat: "S04",
                toSeat: "S08",
                targetKind: "seat",
                causeEid: "e469",
                legId: "e470",
              },
            ],
          },
        ],
        firingHistory: [1],
        glyphCoverage: 1,
      },
    };

    const res = collectConfirmedPolicyEffectTrips(s04WinePolicy, carts);
    expect(res.confirmedTrips).toHaveLength(1);
    expect(res.confirmedTrips[0]!.toSeat).toBe("S08");
    expect(res.confirmedTrips[0]!.qty).toBe(4);
    expect(res.confirmedTrips[0]!.legs![0]!.eventId).toBe("e470");
    // Independent Harbor sale e471 MUST remain completely unlit/excluded!
    expect(res.confirmedTrips.some((t) => t.toSeat === "harbor")).toBe(false);

    // Policy with firedToday > 0 + executedToday: true but NO ConfirmedEffect evidence -> ZERO lit trips!
    const inferredOnlyPolicy: PolicyRecord = {
      ...s04WinePolicy,
      id: "p99",
      firedToday: 5,
      circuit: undefined,
    };
    expect(collectConfirmedPolicyEffectTrips(inferredOnlyPolicy, carts).confirmedTrips).toHaveLength(0);
  });
});
