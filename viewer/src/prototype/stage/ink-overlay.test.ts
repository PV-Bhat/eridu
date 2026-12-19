import { describe, expect, it } from "vitest";
import { createAgentCharacters3D } from "../agent-characters-3d";
import type { AgentChatMessage, PolicyRecord, ResearchDayFrame, SignalEdge } from "../types";
import {
  assignHubPorts,
  computeRightBowControlPoint,
  distSqPointToSegment2D,
  renderInkLegendSampleSvg,
  trimPolyline2D,
  INK_PALETTES,
} from "./ink-overlay";
import {
  clampLandmarkPinToSafeRect,
  clampTagToSafeRect,
  formatSeatTagText,
  isLandmarkOccludedBySafeInsets,
  resolveLandmarkPinCollisions,
  resolveMedallionCollisions,
  snapDevicePx,
  type MedallionSeatInput,
} from "./seat-medallions";
import {
  computeLensOverlayData,
  MAX_OVERVIEW_POLICY_DEPS,
  MAX_OVERVIEW_SIGNAL_ROUTES,
  MAX_SIGNAL_SHOW_ALL_REMAINDER,
  type LensAdapterAnchors,
} from "./lens-adapters";
import {
  AGENT_BAR_WIDTH,
  AGENT_BASE_HEIGHT,
  CASTLE_BASE_HEIGHT,
  createScoreColumns,
  niceStep,
  TOTAL_BAR_INK_HEX,
  TOTAL_BAR_WIDTH,
} from "../score-columns";
import { DEFAULT_OBSERVATORY_STATE } from "../types";
import { buildStageNetworkIndex, MAX_OVERVIEW_COMM_BUNDLES } from "./stage-network";

function makeFrame(opts?: {
  agents?: Array<{ seat: string; awake: boolean; policies?: PolicyRecord[]; signals?: number }>;
  messages?: AgentChatMessage[];
  signalEdges?: SignalEdge[];
  boardPosts?: ResearchDayFrame["boardPosts"];
}): ResearchDayFrame {
  const agentsList = opts?.agents ?? [
    { seat: "Agent-1", awake: true },
    { seat: "Agent-2", awake: false },
    { seat: "Agent-3", awake: true },
  ];
  return {
    sourceId: "runs/test-s4/export",
    runName: "test-s4",
    isSynthetic: false,
    day: 36,
    totalDays: 100,
    agentCount: agentsList.length,
    score: 1000,
    totalBuildings: 30,
    awakeCount: agentsList.filter((a) => a.awake).length,
    asleepCount: agentsList.filter((a) => !a.awake).length,
    totalPolicies: 20,
    totalFiringsToday: 5,
    totalRefusalsToday: 1,
    totalLoopPassesToday: 0,
    castle: {
      level: 3,
      monumentsBuilt: [],
      monumentsInProgress: [],
      openOrders: 2,
      openTraders: 1,
    },
    agents: agentsList.map((a, idx) => ({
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
      sleepUntil: a.awake ? null : 38,
      effort: "med",
      computeSpentToday: 0,
      computeBalance: 10,
      roles: {} as ResearchDayFrame["agents"][number]["roles"],
      totalBuildings: 10,
      guildHallCount: 1,
      maxHouseLevel: 3,
      signals: Array.from({ length: a.signals ?? 0 }, (_, si) => ({
        id: `sig-${a.seat}-${si}`,
        seat: a.seat,
        name: `s${si}`,
        kind: "computed" as const,
        valueText: "1",
        on: true,
        rose: false,
        broken: false,
        readers: [],
      })),
      policies: a.policies ?? [],
      policyCount: (a.policies ?? []).length,
      firingsToday: (a.policies ?? []).filter((p) => p.firedToday > 0).length,
      policyFiredTodayCount: (a.policies ?? []).filter((p) => p.firedToday > 0).length,
      refusalsToday: (a.policies ?? []).filter((p) => p.refusedToday > 0).length,
      loopPassesToday: 0,
      libraryImports: 0,
      specialization: "Guild",
    })),
    signalEdges: opts?.signalEdges ?? [],
    carts: [],
    messages: opts?.messages ?? [],
    boardPosts: opts?.boardPosts ?? [],
  };
}

function makeAnchors(seats: string[]): LensAdapterAnchors {
  const map = new Map<string, { x: number; y: number; z: number }>();
  seats.forEach((s, i) => {
    const ang = (i / Math.max(1, seats.length)) * Math.PI * 2;
    map.set(s, { x: Math.cos(ang) * 40, y: 0, z: Math.sin(ang) * 40 });
  });
  return {
    seats: map,
    citadel: { x: 0, y: 0, z: 0 },
    harbor: { x: 60, y: 0, z: 20 },
    market: { x: -12, y: 0, z: 8 },
  };
}

describe("Blueprint §2.1 & §2.2: Kaiju scale cap & deleted 3D stage props", () => {
  it("caps actor root scale at <= 1.12 in every mode and contains zero deleted stage props", () => {
    const sys = createAgentCharacters3D();
    const frame = makeFrame({
      agents: [
        { seat: "Agent-1", awake: true },
        { seat: "Agent-2", awake: false },
      ],
    });
    const plazas = new Map([
      ["Agent-1", { x: 10, y: 0, z: 10, yaw: 0 }],
      ["Agent-2", { x: -10, y: 0, z: -10, yaw: 0 }],
    ]);

    sys.sync(frame, plazas, "Agent-1");
    // Simulate entering Agents lens with high camera distance and prominence = 1.0
    sys.setPresentationMode("agents", false);
    sys.setStageProminence(1.0, 220, 900, 42);
    sys.animate(1.0, 0.016, false);

    const forbiddenNames = new Set([
      "ShadedRestPavilion",
      "SleepBreathMotes",
      "StageHouseContactDisc",
      "StageOuterAutomationGear",
      "StageSleepCrescent",
      "StageQueuedInboxStack",
    ]);

    sys.group.traverse((obj) => {
      expect(forbiddenNames.has(obj.name)).toBe(false);
    });

    // Check every actor root scale <= 1.12 and asleep figure hidden outdoors
    for (const child of sys.group.children) {
      expect(child.scale.x).toBeLessThanOrEqual(1.12);
      expect(child.scale.y).toBeLessThanOrEqual(1.12);
      expect(child.scale.z).toBeLessThanOrEqual(1.12);
      if (child.name === "AgentChar_Agent-1") {
        expect(child.scale.x).toBeCloseTo(1.12, 5);
      }
      if (child.name === "AgentChar_Agent-2") {
        expect(child.scale.x).toBeCloseTo(1.0, 5);
        const body = child.getObjectByName("CitizenStrollAnchor");
        const plinth = child.getObjectByName("OctagonalGuildPlinth");
        expect(body?.visible).toBe(false);
        expect(plinth?.visible).toBe(false);
      }
    }

    // Far zoom (< 10 px tall) hides outdoor figure
    sys.setStageProminence(0, 600, 900, 42);
    sys.animate(2.0, 0.016, false);
    const a1 = sys.group.getObjectByName("AgentChar_Agent-1");
    expect(a1?.getObjectByName("CitizenStrollAnchor")?.visible).toBe(false);

    sys.dispose();
  });
});

describe("Blueprint §2.3 & §2.6: Ink overlay geometry, picking & medallion layout", () => {
  it("bows A->B and B->A to opposite sides and trims 16px from endpoints", () => {
    const cAB = computeRightBowControlPoint(0, 0, 0, 100, 0, 0);
    const cBA = computeRightBowControlPoint(100, 0, 0, 0, 0, 0);
    expect(cAB.x).toBeCloseTo(50, 5);
    expect(cBA.x).toBeCloseTo(50, 5);
    expect(cAB.z).toBeCloseTo(12, 5);
    expect(cBA.z).toBeCloseTo(-12, 5);
    expect(cAB.y).toBeCloseTo(0.5, 5);

    const line = [0, 0, 50, 0, 100, 0];
    const out = new Float32Array(12);
    const trimmed = trimPolyline2D(line, 3, 16, out);
    expect(trimmed.count).toBe(3);
    expect(out[0]).toBeCloseTo(16, 4);
    expect(out[(trimmed.count - 1) * 2]).toBeCloseTo(84, 4);
    expect(trimmed.totalLen).toBeCloseTo(68, 4);

    // 2D segment distance check (6px tolerance)
    expect(Math.sqrt(distSqPointToSegment2D(50, 5, 16, 0, 84, 0))).toBeCloseTo(5, 5);
    expect(Math.sqrt(distSqPointToSegment2D(50, 8, 16, 0, 84, 0))).toBeCloseTo(8, 5);
  });

  it("nudges overlapping medallions (<26px) apart by at most 10px and clamps tags to safe rect", () => {
    const nudged = resolveMedallionCollisions([
      { x: 100, y: 100, priority: 10 },
      { x: 110, y: 100, priority: 1 },
    ]);
    expect(nudged[0]!.x).toBeLessThan(100);
    expect(nudged[1]!.x).toBeGreaterThan(110);
    expect(Math.abs(nudged[0]!.x - 100)).toBeLessThanOrEqual(10);
    expect(Math.abs(nudged[1]!.x - 110)).toBeLessThanOrEqual(10);
    expect(nudged[0]!.zIndex).toBeGreaterThan(nudged[1]!.zIndex);

    const clamped = clampTagToSafeRect(
      1190,
      40,
      140,
      26,
      1600,
      900,
      { top: 66, right: 396, bottom: 88, left: 360 },
    );
    expect(clamped.x + 140).toBeLessThanOrEqual(1600 - 396 - 12);
    expect(clamped.y).toBeGreaterThanOrEqual(66 + 12);

    // Harbor / Citadel / Board landmark pins hide when their true anchor is occluded behind East sheet / West legend
    const safeForHarbor = { top: 66, right: 396, bottom: 88, left: 360 };
    expect(isLandmarkOccludedBySafeInsets(1280, 420, 1600, 900, safeForHarbor)).toBe(true);
    expect(isLandmarkOccludedBySafeInsets(200, 420, 1600, 900, safeForHarbor)).toBe(true);
    expect(isLandmarkOccludedBySafeInsets(1180, 420, 1600, 900, safeForHarbor)).toBe(false);

    // Visible landmark pin near right safe edge flips its label left without crossing into East sheet
    const harborClamped = clampLandmarkPinToSafeRect(
      1180,
      420,
      92,
      22,
      1600,
      900,
      safeForHarbor,
    );
    expect(harborClamped.flipped).toBe(true);
    expect(harborClamped.x + 92).toBeLessThanOrEqual(1600 - 396 - 12);
    expect(harborClamped.x).toBeGreaterThanOrEqual(360 + 12);
    expect(harborClamped.y).toBeGreaterThanOrEqual(66 + 12);
    expect(harborClamped.y + 22).toBeLessThanOrEqual(900 - 88 - 12);

    // Zero pairwise AABB overlaps even when all 4 landmark pins project to the exact same screen pixel
    const insets = { top: 66, right: 396, bottom: 88, left: 360 };
    const stacked = resolveLandmarkPinCollisions(
      [
        { id: "citadel", x: 700, y: 400, width: 155, height: 22, flipped: false },
        { id: "harbor", x: 700, y: 400, width: 85, height: 22, flipped: false },
        { id: "market", x: 700, y: 400, width: 85, height: 22, flipped: false },
        { id: "board", x: 700, y: 400, width: 80, height: 22, flipped: false },
      ],
      1600,
      900,
      insets,
    );
    expect(stacked).toHaveLength(4);
    for (let i = 0; i < stacked.length; i++) {
      const a = stacked[i]!;
      expect(a.x).toBeGreaterThanOrEqual(insets.left + 12);
      expect(a.x + a.width).toBeLessThanOrEqual(1600 - insets.right - 12);
      expect(a.y).toBeGreaterThanOrEqual(insets.top + 12);
      expect(a.y + a.height).toBeLessThanOrEqual(900 - insets.bottom - 12);
      for (let j = i + 1; j < stacked.length; j++) {
        const b = stacked[j]!;
        const overlapX = a.x < b.x + b.width && a.x + a.width > b.x;
        const overlapY = a.y < b.y + b.height && a.y + a.height > b.y;
        expect(overlapX && overlapY).toBe(false);
      }
    }
  });

  it("formats sentence-case seat tags per lens and matches Sprint 5 ink palettes & device-pixel snap", () => {
    expect(INK_PALETTES.light.neutralHex).toBe("#1b2133");
    expect(INK_PALETTES.light.focusHex).toBe("#a84a36");
    expect(INK_PALETTES.light.sigDirectHex).toBe("#1a45c2");
    expect(INK_PALETTES.light.sigOrdersHex).toBe("#8a4900");
    expect(INK_PALETTES.light.sigTraderHex).toBe("#0a5a54");
    expect(INK_PALETTES.dark.neutralHex).toBe("#f3ede6");
    expect(INK_PALETTES.dark.focusHex).toBe("#f2a679");

    // Device-pixel snapping across 100%, 125%, 150%, 200%
    expect(snapDevicePx(100.37, 1)).toBe(100);
    expect(snapDevicePx(100.37, 1.25)).toBeCloseTo(100, 5);
    expect(snapDevicePx(100.45, 1.25)).toBeCloseTo(100.8, 5);
    expect(snapDevicePx(100.37, 1.5)).toBeCloseTo(100.6667, 3);
    expect(snapDevicePx(100.37, 2)).toBe(100.5);

    const seat: MedallionSeatInput = {
      seat: "Agent-17",
      seatIndex: 16,
      nickname: "Ruby",
      colorHex: "#dc2626",
      x: 0,
      y: 0,
      z: 0,
      awake: false,
      sleepUntil: 38,
      selected: true,
      dimmed: false,
      activityScore: 10,
      sentToday: 4,
      queuedCount: 2,
      broadcastCount: 1,
      policiesFiredToday: 22,
      policiesTotal: 38,
      signalsReads: 7,
      signalsReadBy: 3,
      selfSignalCount: 0,
    };
    expect(formatSeatTagText(seat, "city")).toBe("Ruby · asleep until D38");
    expect(formatSeatTagText({ ...seat, sleepUntil: "38" }, "trade")).toBe("Ruby · asleep until D38");
    expect(formatSeatTagText({ ...seat, sleepUntil: "wake_policy" }, "trade")).toBe("Ruby · asleep until policy wakes");
    expect(formatSeatTagText({ ...seat, sleepUntil: "wake_rule" }, "awake")).toBe("Ruby · asleep until policy wakes");
    expect(formatSeatTagText({ ...seat, sleepUntil: "wake_policy:signal:wheat_low" }, "awake")).toBe("Ruby · asleep until signal (wheat low)");
    expect(formatSeatTagText({ ...seat, sleepUntil: "wake_policy:message:A03" }, "awake")).toBe("Ruby · asleep until message from A03");
    expect(formatSeatTagText({ ...seat, sleepUntil: "custom_wake_trigger" }, "awake")).toBe("Ruby · asleep (custom wake trigger)");
    expect(formatSeatTagText({ ...seat, sleepUntil: null }, "awake")).toBe("Ruby · asleep");
    expect(formatSeatTagText(seat, "agents")).toBe("Ruby · 4 sent · 2 queued");
    expect(formatSeatTagText(seat, "policies")).toBe("Ruby · 22 of 38 fired today");
    expect(formatSeatTagText(seat, "signals")).toBe("Ruby · reads 7 · read by 3");
  });
});

describe("Blueprint §3, §4.4, §5: Agents, Policies & Signals lens adapters", () => {
  it("caps Agents overview at 12 routes, never fans broadcasts, respects MESSAGES_BOARD filter & thread summary > 6", () => {
    expect(MAX_OVERVIEW_COMM_BUNDLES).toBe(12);
    const seatIds = Array.from({ length: 12 }, (_, i) => `Agent-${i + 1}`);
    const messages: AgentChatMessage[] = [];
    // 16 distinct ordered direct pairs
    let mid = 0;
    for (let i = 0; i < 4; i++) {
      for (let j = 4; j < 8; j++) {
        messages.push({
          id: `dm-${mid++}`,
          day: 36,
          from: seatIds[i]!,
          to: [seatIds[j]!],
          broadcast: false,
          text: "hello",
          byPolicy: false,
          delivery: { [seatIds[j]!]: mid % 3 === 0 ? "queued" : mid % 5 === 0 ? "failed" : "shown" },
        });
      }
    }
    // 8-recipient broadcast (must NEVER fan at overview!)
    const recipients8 = seatIds.slice(1, 9);
    messages.push({
      id: "bcast-1",
      day: 36,
      from: "Agent-1",
      to: recipients8,
      broadcast: true,
      text: "Town hall",
      byPolicy: false,
      delivery: Object.fromEntries(recipients8.map((r, idx) => [r, idx < 5 ? "shown" : idx < 7 ? "queued" : "failed"])),
    });

    const frame = makeFrame({
      agents: seatIds.map((seat) => ({ seat, awake: true })),
      messages,
      boardPosts: [
        { seat: "Agent-1", displayName: "Agent-1", version: 1, text: "Notice", readers: ["Agent-2"], updatedToday: true, day: 36 },
      ],
    });
    const net = buildStageNetworkIndex(frame);
    const anchors = makeAnchors(seatIds);

    // Overview: top 12 drawn, total 16
    const ov = computeLensOverlayData({
      lens: "agents",
      frame,
      networkIndex: net,
      anchors,
      selectedSeat: null,
      hoveredSeat: null,
      hoveredRouteId: null,
      highlightedMessageId: null,
      highlightedPolicyId: null,
      policyFocusSeat: null,
      messagesOn: true,
      sleepWakeOn: true,
      showAllRoutes: false,
      signalFilter: "all",
    });
    expect(ov.routes).toHaveLength(12);
    expect(ov.stats).toEqual({ lens: "agents", shown: 12, total: 16 });
    expect(ov.seats.find((s) => s.seat === "Agent-1")?.broadcastCount).toBe(1);
    expect(ov.landmarks.find((l) => l.id === "board")?.countBadge).toBe(1);

    // showAllRoutes draws all 16, remainder at 1.5px / 45%
    const all = computeLensOverlayData({
      lens: "agents",
      frame,
      networkIndex: net,
      anchors,
      selectedSeat: null,
      hoveredSeat: null,
      hoveredRouteId: null,
      highlightedMessageId: null,
      highlightedPolicyId: null,
      policyFocusSeat: null,
      messagesOn: true,
      sleepWakeOn: true,
      showAllRoutes: true,
      signalFilter: "all",
    });
    expect(all.routes).toHaveLength(16);
    expect(all.stats).toEqual({ lens: "agents", shown: 16, total: 16 });
    expect(all.routes[15]!.widthPx).toBe(1.5);
    expect(all.routes[15]!.alpha).toBeCloseTo(0.45, 5);

    // Thread focus on >6-recipient broadcast produces sender summary tag
    const thread = computeLensOverlayData({
      lens: "agents",
      frame,
      networkIndex: net,
      anchors,
      selectedSeat: null,
      hoveredSeat: null,
      hoveredRouteId: null,
      highlightedMessageId: "bcast-1",
      highlightedPolicyId: null,
      policyFocusSeat: null,
      messagesOn: true,
      sleepWakeOn: true,
      showAllRoutes: false,
      signalFilter: "all",
    });
    expect(thread.routes).toHaveLength(8);
    expect(thread.seats.find((s) => s.seat === "Agent-1")?.focusTagText).toBe(
      "to 8 · 5 delivered · 2 queued · 1 failed",
    );

    // MESSAGES_BOARD OFF hides all routes, broadcast badges, queued badges and Board count
    const off = computeLensOverlayData({
      lens: "agents",
      frame,
      networkIndex: net,
      anchors,
      selectedSeat: null,
      hoveredSeat: null,
      hoveredRouteId: null,
      highlightedMessageId: null,
      highlightedPolicyId: null,
      policyFocusSeat: null,
      messagesOn: false,
      sleepWakeOn: true,
      showAllRoutes: true,
      signalFilter: "all",
    });
    expect(off.routes).toHaveLength(0);
    expect(off.seats.every((s) => s.broadcastCount === 0 && s.queuedCount === 0)).toBe(true);
    expect(off.landmarks.find((l) => l.id === "board")?.countBadge).toBeNull();
  });

  it("guarantees >= 1 slot per channel in Signals top 12 and encodes distinct grayscale styles", () => {
    const seatIds = Array.from({ length: 16 }, (_, i) => `Agent-${i + 1}`);
    const edges: SignalEdge[] = [];
    // 14 high-priority direct links + 1 orders + 1 market + 1 trader
    for (let i = 0; i < 14; i++) {
      edges.push({
        fromSeat: seatIds[i]!,
        toSeat: seatIds[(i + 1) % seatIds.length]!,
        signals: ["s1"],
        activeToday: true,
        broken: false,
        kind: "signal",
        count: 5,
      });
    }
    edges.push(
      { fromSeat: "Agent-1", toSeat: "castle", signals: ["o1"], activeToday: true, broken: false, kind: "order", count: 1 },
      { fromSeat: "Agent-2", toSeat: "market", signals: ["m1"], activeToday: true, broken: false, kind: "market", count: 1 },
      { fromSeat: "Agent-3", toSeat: "harbor", signals: ["t1"], activeToday: true, broken: false, kind: "trader", count: 1 },
    );

    const frame = makeFrame({
      agents: seatIds.map((seat) => ({ seat, awake: true, signals: 2 })),
      signalEdges: edges,
    });
    const res = computeLensOverlayData({
      lens: "signals",
      frame,
      networkIndex: null,
      anchors: makeAnchors(seatIds),
      selectedSeat: null,
      hoveredSeat: null,
      hoveredRouteId: null,
      highlightedMessageId: null,
      highlightedPolicyId: null,
      policyFocusSeat: null,
      messagesOn: true,
      sleepWakeOn: true,
      showAllRoutes: false,
      signalFilter: "all",
    });

    expect(res.routes).toHaveLength(MAX_OVERVIEW_SIGNAL_ROUTES);
    expect(res.stats.shown).toBe(12);
    expect(res.stats.total).toBe(17);
    expect(res.stats.byChannel?.direct.shown).toBeGreaterThanOrEqual(1);
    expect(res.stats.byChannel?.orders.shown).toBe(1);
    expect(res.stats.byChannel?.market.shown).toBe(1);
    expect(res.stats.byChannel?.trader.shown).toBe(1);

    // Every channel uses distinct Sprint 5 construction (solid, double_2_5, dotted_round_3_5_12, long_dash_14_9)
    const styles = new Set(res.routes.map((r) => `${r.strokeStyle}|${r.sourceMarker}`));
    expect(styles.size).toBe(4);
    expect(styles.has("solid|circle")).toBe(true);
    expect(styles.has("double_2_5|square")).toBe(true);
    expect(styles.has("dotted_round_3_5_12|diamond")).toBe(true);
    expect(styles.has("long_dash_14_9|triangle")).toBe(true);

    const directRoute = res.routes.find((r) => r.colorRole === "sig_direct");
    expect(directRoute?.widthPx).toBe(2.5);
    expect(directRoute?.bowRatio).toBe(0.12);
    expect(res.routes.find((r) => r.colorRole === "sig_orders")?.bowRatio).toBe(0.07);
    expect(res.routes.every((r) => r.midDart)).toBe(true);
    // Self signals produce badge count, zero lines
    expect(res.seats[0]!.selfSignalCount).toBe(2);

    // "Show all" remainder is context-only: 1.25px, 30%, solid, no arrow/marker/dart, capped at 60
    const allRes = computeLensOverlayData({
      lens: "signals",
      frame,
      networkIndex: null,
      anchors: makeAnchors(seatIds),
      selectedSeat: null,
      hoveredSeat: null,
      hoveredRouteId: null,
      highlightedMessageId: null,
      highlightedPolicyId: null,
      policyFocusSeat: null,
      messagesOn: true,
      sleepWakeOn: true,
      showAllRoutes: true,
      signalFilter: "all",
    });
    expect(allRes.routes.length).toBeLessThanOrEqual(MAX_OVERVIEW_SIGNAL_ROUTES + MAX_SIGNAL_SHOW_ALL_REMAINDER);
    expect(allRes.routes.length).toBe(17);
    const rem = allRes.routes[16]!;
    expect(rem.widthPx).toBe(1.25);
    expect(rem.alpha).toBeCloseTo(0.3, 5);
    expect(rem.strokeStyle).toBe("solid");
    expect(rem.arrowStyle).toBe("none");
    expect(rem.sourceMarker).toBe("none");
    expect(rem.midDart).toBe(false);
  });

  it("Sprint 5 §4.4 & §4.5: assignHubPorts separates converging routes >= 20° on 22px ring & renders 44×12 legend samples", () => {
    const ports = assignHubPorts(500, 300, [
      { id: "r1", approachAngleRad: 0.0 },
      { id: "r2", approachAngleRad: 0.02 },
      { id: "r3", approachAngleRad: 0.04 },
    ]);
    expect(ports.size).toBe(3);
    const list = [...ports.values()].sort((a, b) => a.angleRad - b.angleRad);
    for (const p of list) {
      expect(Math.hypot(p.x - 500, p.y - 300)).toBeCloseTo(22, 4);
    }
    const deg1 = ((list[1]!.angleRad - list[0]!.angleRad) * 180) / Math.PI;
    const deg2 = ((list[2]!.angleRad - list[1]!.angleRad) * 180) / Math.PI;
    expect(deg1).toBeGreaterThanOrEqual(19.9);
    expect(deg2).toBeGreaterThanOrEqual(19.9);

    // Legend sample SVGs for all 4 channels in light & dark themes
    for (const ch of ["direct", "orders", "market", "trader"] as const) {
      for (const theme of ["light", "dark"] as const) {
        const svg = renderInkLegendSampleSvg(ch, theme);
        expect(svg).toContain('viewBox="0 0 44 12"');
        expect(svg).toContain('width="44" height="12"');
        // Contains notched dart arrowhead
        expect(svg).toContain('points="43,6 33,1.5 35.5,6 33,10.5"');
      }
    }
    expect(renderInkLegendSampleSvg("orders", "light")).toContain('y1="4.75"');
    expect(renderInkLegendSampleSvg("orders", "light")).toContain('y1="7.25"');
    expect(renderInkLegendSampleSvg("trader", "light")).toContain('stroke-dasharray="14 9"');
  });

  it("Sprint 5 §6: Score columns render sleek zero-based thin bar-graph with niceStep scale notches & getScale()", () => {
    expect(AGENT_BASE_HEIGHT).toBe(0.6);
    expect(CASTLE_BASE_HEIGHT).toBe(0.6);
    expect(AGENT_BAR_WIDTH).toBe(2.4);
    expect(TOTAL_BAR_WIDTH).toBe(3.6);
    expect(TOTAL_BAR_INK_HEX).toBe(0x1b2133);

    expect(niceStep(480)).toBe(500);
    expect(niceStep(120)).toBe(100);
    expect(niceStep(240)).toBe(200);
    expect(niceStep(8500)).toBe(10000);

    const score = createScoreColumns();
    const frame = makeFrame({
      agents: [
        { seat: "Agent-1", awake: true },
        { seat: "Agent-2", awake: true },
      ],
    });
    const sites = new Map([
      ["Agent-1", { x: 10, z: 10, width: 6.4 }],
      ["Agent-2", { x: -10, z: 10, width: 6.4 }],
      ["castle", { x: 0, z: 0, width: 12.0 }],
    ]);
    score.update(frame, { ...DEFAULT_OBSERVATORY_STATE, view: "score" }, sites, { runScaleScore: 5000 });
    const scale = score.getScale();
    expect(scale.agentTick).toBeGreaterThan(0);
    expect(scale.totalTick).toBe(1000);
    // Ignores masonry site.width: uses 2.4 agent / 3.6 total, and label anchor top = h + 0.5
    const a1 = score.markers.get("Agent-1")!;
    const tot = score.markers.get("castle")!;
    expect(a1.width).toBe(2.4);
    expect(tot.width).toBe(3.6);
    expect(tot.hex).toBe(TOTAL_BAR_INK_HEX);
    expect(a1.top).toBeCloseTo(a1.height + 0.5, 5);

    // Log mode suppresses notches (ticks return 0)
    score.update(
      frame,
      { ...DEFAULT_OBSERVATORY_STATE, view: "score", layers: { ...DEFAULT_OBSERVATORY_STATE.layers, logarithmic: true } as any },
      sites,
      { runScaleScore: 5000 },
    );
    expect(score.getScale()).toEqual({ agentTick: 0, totalTick: 0 });
    score.dispose();
  });

  it("caps Policies overview at 10 dependencies, uses full policy count for medallion ring, and supports single-policy focus", () => {
    const seatIds = Array.from({ length: 14 }, (_, i) => `Agent-${i + 1}`);
    const makePol = (id: string, seat: string, target: string, outcome: PolicyRecord["outcomeToday"]): PolicyRecord => ({
      id,
      seat,
      name: `Rule ${id}`,
      version: 1,
      orderIndex: 1,
      whenText: "grain > 2",
      doText: `give ${target} 2 grain`,
      elseText: "",
      paused: false,
      firedToday: outcome === "applied" ? 1 : 0,
      refusedToday: outcome === "refused" ? 1 : 0,
      loopPassesToday: 0,
      outcomeToday: outcome,
      inwardSignals: [],
      outwardBroadcasts: [],
      actions: [{ verb: "give", targetSeat: target, summary: "give", executedToday: outcome === "applied" }],
    });

    // Give Agent-1 15 policies (> 12-pip legacy cap!) to verify full policy list count
    const a1Policies: PolicyRecord[] = Array.from({ length: 15 }, (_, idx) =>
      makePol(`p-${idx}`, "Agent-1", seatIds[(idx % 13) + 1]!, idx < 11 ? "applied" : idx === 11 ? "refused" : "idle"),
    );
    const frame = makeFrame({
      agents: seatIds.map((seat, idx) => ({
        seat,
        awake: true,
        policies: idx === 0 ? a1Policies : [],
      })),
    });

    const ov = computeLensOverlayData({
      lens: "policies",
      frame,
      networkIndex: null,
      anchors: makeAnchors(seatIds),
      selectedSeat: null,
      hoveredSeat: null,
      hoveredRouteId: null,
      highlightedMessageId: null,
      highlightedPolicyId: null,
      policyFocusSeat: null,
      messagesOn: true,
      sleepWakeOn: true,
      showAllRoutes: false,
      signalFilter: "all",
    });

    expect(ov.routes).toHaveLength(MAX_OVERVIEW_POLICY_DEPS);
    expect(ov.stats).toEqual({ lens: "policies", shown: 10, total: 13 });
    const a1Med = ov.seats.find((s) => s.seat === "Agent-1")!;
    expect(a1Med.policiesTotal).toBe(15); // NOT capped at 12!
    expect(a1Med.policiesFiredToday).toBe(11);

    // Single-policy focus isolates only that policy's dependency
    const refFocus = computeLensOverlayData({
      lens: "policies",
      frame,
      networkIndex: null,
      anchors: makeAnchors(seatIds),
      selectedSeat: "Agent-1",
      hoveredSeat: null,
      hoveredRouteId: null,
      highlightedMessageId: null,
      highlightedPolicyId: "p-11",
      policyFocusSeat: "Agent-1",
      messagesOn: true,
      sleepWakeOn: true,
      showAllRoutes: false,
      signalFilter: "all",
    });
    expect(refFocus.routes).toHaveLength(1);
    expect(refFocus.routes[0]!.midpointCross).toBe(true);
    expect(refFocus.routes[0]!.colorRole).toBe("destructive");
  });
});
