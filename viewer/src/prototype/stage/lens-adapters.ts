/**
 * OpenERiDU — Pure Canvas2D Ink & Medallion Adapters for Agents, Policies & Signals
 * (`stage/lens-adapters.ts`)
 *
 * Pure, DOM-free adapters turning `ResearchDayFrame` + `StageNetworkIndex` + anchors into:
 *   - `InkRoute[]` for `stage/ink-overlay.ts`
 *   - `MedallionSeatInput[]` & `LandmarkPinInput[]` for `stage/seat-medallions.ts`
 *   - `LensStats` (`shown`, `total`, `byChannel`) for `stageController.getLensStats()`
 */

import { getAgentColorIdentity } from "../agent-palette";
import {
  collectConfirmedPolicyEffects,
  collectConfirmedPolicyEffectTrips,
  matchesSignalChannelFilter,
  resolveSignalChannelId,
  SIGNAL_CHANNEL_SPEC_BY_ID,
  type SignalChannelFilterMap,
  type SignalFilterMode,
} from "../trade-pipelines";
import type {
  AgentDistrictData,
  InfoView,
  LensStats,
  PolicyRecord,
  ResearchDayFrame,
} from "../types";
import type {
  InkArrowStyle,
  InkColorRole,
  InkMarkerShape,
  InkRoute,
  InkStrokeStyle,
} from "./ink-overlay";
import type { LandmarkPinInput, MedallionSeatInput } from "./seat-medallions";
import {
  MAX_OVERVIEW_COMM_BUNDLES,
  type CommDeliveryStatus,
  type StageNetworkIndex,
} from "./stage-network";

export const MAX_OVERVIEW_POLICY_DEPS = 10;
export const MAX_OVERVIEW_SIGNAL_ROUTES = 12;
export const MAX_SIGNAL_SHOW_ALL_REMAINDER = 60;

export interface WorldAnchor3D {
  x: number;
  y: number;
  z: number;
}

export interface LensAdapterAnchors {
  seats: ReadonlyMap<string, WorldAnchor3D>;
  citadel: WorldAnchor3D | null;
  harbor: WorldAnchor3D | null;
  market: WorldAnchor3D | null;
}

export interface LensAdapterOptions {
  lens: InfoView;
  frame: ResearchDayFrame;
  networkIndex: StageNetworkIndex | null;
  anchors: LensAdapterAnchors;
  selectedSeat: string | null;
  hoveredSeat: string | null;
  hoveredRouteId: string | null;
  highlightedMessageId: string | null;
  highlightedPolicyId: string | null;
  policyFocusSeat: string | null;
  messagesOn: boolean;
  sleepWakeOn: boolean;
  showAllRoutes: boolean;
  signalFilter: SignalFilterMode;
  signalChannels?: SignalChannelFilterMap | null;
}

export interface LensAdapterResult {
  routes: InkRoute[];
  seats: MedallionSeatInput[];
  landmarks: LandmarkPinInput[];
  stats: LensStats;
  threadFocusActive: boolean;
}

function resolveAnchor(
  seat: string,
  anchors: LensAdapterAnchors,
): WorldAnchor3D | null {
  if (seat === "castle" || seat === "citadel") return anchors.citadel;
  if (seat === "harbor") return anchors.harbor;
  if (seat === "market") return anchors.market;
  return anchors.seats.get(seat) ?? null;
}

function resolveNickname(
  frame: ResearchDayFrame,
  seat: string,
  indexBySeat: ReadonlyMap<string, number>,
): string {
  if (seat === "castle" || seat === "citadel") return "Citadel";
  if (seat === "harbor") return "Harbor";
  if (seat === "market") return "Market";
  const idx = indexBySeat.get(seat) ?? 0;
  return getAgentColorIdentity(seat, idx).nickname;
}

function weightForCount(count: number): number {
  if (count >= 5) return 4.0;
  if (count >= 2) return 2.5;
  return 1.5;
}

function deliveryStatusLabel(status: CommDeliveryStatus): string {
  if (status === "shown") return "Delivered";
  if (status === "queued") return "Queued";
  if (status === "failed") return "Failed";
  return "Unknown";
}

function deliveryVisuals(
  status: CommDeliveryStatus,
  baseRole: InkColorRole,
  baseAlpha: number,
): {
  strokeStyle: InkStrokeStyle;
  arrowStyle: InkArrowStyle;
  endMarker: InkMarkerShape;
  colorRole: InkColorRole;
  alpha: number;
} {
  if (status === "failed") {
    return {
      strokeStyle: "dashed_8_5",
      arrowStyle: "cross",
      endMarker: "none",
      colorRole: "destructive",
      alpha: Math.max(baseAlpha, 0.9),
    };
  }
  if (status === "queued") {
    return {
      strokeStyle: "dashed_8_5",
      arrowStyle: "hollow",
      endMarker: "ring",
      colorRole: baseRole,
      alpha: baseAlpha,
    };
  }
  if (status === "unknown") {
    return {
      strokeStyle: "solid",
      arrowStyle: "filled",
      endMarker: "dash",
      colorRole: baseRole,
      alpha: Math.min(baseAlpha, 0.4),
    };
  }
  // Delivered ("shown")
  return {
    strokeStyle: "solid",
    arrowStyle: "filled",
    endMarker: "circle",
    colorRole: baseRole,
    alpha: baseAlpha,
  };
}

function countFiredPolicies(agent: AgentDistrictData): number {
  let fired = 0;
  for (let i = 0; i < agent.policies.length; i++) {
    const p = agent.policies[i]!;
    if (p.firedToday > 0 || p.outcomeToday === "applied" || p.outcomeToday === "partial") {
      fired++;
    }
  }
  return fired;
}

function buildBaseLandmarks(
  frame: ResearchDayFrame,
  anchors: LensAdapterAnchors,
  lens: InfoView,
  boardCount: number | null,
): LandmarkPinInput[] {
  const out: LandmarkPinInput[] = [];
  if (anchors.citadel) {
    const lvl = frame.castle?.level ?? 1;
    out.push({
      id: "citadel",
      label: `Eridu Citadel · L${lvl}`,
      x: anchors.citadel.x,
      y: anchors.citadel.y,
      z: anchors.citadel.z,
    });
    if (lens === "agents") {
      // Board pin sits beside the Citadel (§3.1); count hidden when MESSAGES_BOARD is OFF (§3.5)
      out.push({
        id: "board",
        label: "Board",
        x: anchors.citadel.x + 10,
        y: anchors.citadel.y,
        z: anchors.citadel.z + 6,
        countBadge: boardCount,
      });
    }
  }
  if (anchors.harbor) {
    out.push({
      id: "harbor",
      label: "Harbor",
      x: anchors.harbor.x,
      y: anchors.harbor.y,
      z: anchors.harbor.z,
    });
  }
  if (anchors.market && (lens === "signals" || lens === "policies")) {
    out.push({
      id: "market",
      label: "Market",
      x: anchors.market.x,
      y: anchors.market.y,
      z: anchors.market.z,
    });
  }
  return out;
}

// ============================================================================
// 1. Agents Lens Adapter (§3.1-3.3, §3.5)
// ============================================================================

function buildAgentsAdapter(
  opts: LensAdapterOptions,
  indexBySeat: ReadonlyMap<string, number>,
): LensAdapterResult {
  const {
    frame,
    networkIndex,
    anchors,
    selectedSeat,
    hoveredRouteId,
    highlightedMessageId,
    messagesOn,
    showAllRoutes,
  } = opts;

  const routes: InkRoute[] = [];
  const focusTagsBySeat = new Map<string, { text: string; isSummary: boolean }>();
  const sentTodayBySeat = new Map<string, number>();
  const bcastCountBySeat = new Map<string, number>();
  const queuedCountBySeat = new Map<string, number>();
  let threadFocusActive = false;
  let totalAvailable = 0;
  let shownCount = 0;

  // Count sent today & broadcasts per seat from StageNetworkIndex
  if (networkIndex && messagesOn) {
    for (let i = 0; i < networkIndex.messages.length; i++) {
      const m = networkIndex.messages[i]!;
      if (!m.isToday) continue;
      sentTodayBySeat.set(m.from, (sentTodayBySeat.get(m.from) ?? 0) + 1);
      if (m.broadcast) {
        bcastCountBySeat.set(m.from, (bcastCountBySeat.get(m.from) ?? 0) + 1);
      }
    }
    for (const [seat, items] of networkIndex.queuedInboxBySeat) {
      queuedCountBySeat.set(seat, items.length);
    }
  }

  // Highlighted / focused seats for dimming
  const activeSeatsInFocus = new Set<string>();

  if (networkIndex && messagesOn) {
    // A. Thread focus (card clicked or hovered in ConversationRail)
    const focusedMsg = highlightedMessageId
      ? networkIndex.messages.find((m) => m.id === highlightedMessageId) ?? null
      : null;

    if (focusedMsg) {
      threadFocusActive = true;
      activeSeatsInFocus.add(focusedMsg.from);
      const fromAnc = resolveAnchor(focusedMsg.from, anchors);
      const fromName = resolveNickname(frame, focusedMsg.from, indexBySeat);
      let deliveredN = 0;
      let queuedN = 0;
      let failedN = 0;
      let unknownN = 0;

      for (let i = 0; i < focusedMsg.recipients.length; i++) {
        const rec = focusedMsg.recipients[i]!;
        activeSeatsInFocus.add(rec.seat);
        if (rec.status === "shown") deliveredN++;
        else if (rec.status === "queued") queuedN++;
        else if (rec.status === "failed") failedN++;
        else unknownN++;

        const toAnc = resolveAnchor(rec.seat, anchors);
        if (fromAnc && toAnc) {
          const toName = resolveNickname(frame, rec.seat, indexBySeat);
          const vis = deliveryVisuals(rec.status, "focus", 0.95);
          routes.push({
            id: `thread|${focusedMsg.id}|${focusedMsg.from}|${rec.seat}`,
            lens: "agents",
            fromSeat: focusedMsg.from,
            toSeat: rec.seat,
            from: fromAnc,
            to: toAnc,
            widthPx: 2.5,
            strokeStyle: vis.strokeStyle,
            colorRole: vis.colorRole,
            alpha: vis.alpha,
            arrowStyle: vis.arrowStyle,
            endMarker: vis.endMarker,
            focused: true,
            pickMeta: {
              bundleKey: `thread|${focusedMsg.id}`,
              kind: focusedMsg.broadcast ? "broadcast" : "direct",
              fromSeat: focusedMsg.from,
              toSeat: rec.seat,
              fromName,
              toName,
              messageIds: [focusedMsg.id],
              byPolicy: focusedMsg.byPolicy,
              status: rec.status,
              count: 1,
              summary: `${fromName} → ${toName} · ${deliveryStatusLabel(rec.status)}`,
            },
          });
        }
      }

      totalAvailable = focusedMsg.recipients.length;
      shownCount = routes.length;

      if (focusedMsg.recipients.length <= 6) {
        for (let i = 0; i < focusedMsg.recipients.length; i++) {
          const rec = focusedMsg.recipients[i]!;
          const recName = resolveNickname(frame, rec.seat, indexBySeat);
          focusTagsBySeat.set(rec.seat, {
            text: `${recName} · ${deliveryStatusLabel(rec.status)}`,
            isSummary: false,
          });
        }
      } else {
        const parts = [`to ${focusedMsg.recipients.length}`];
        if (deliveredN > 0) parts.push(`${deliveredN} delivered`);
        if (queuedN > 0) parts.push(`${queuedN} queued`);
        if (failedN > 0) parts.push(`${failedN} failed`);
        if (unknownN > 0) parts.push(`${unknownN} unknown`);
        focusTagsBySeat.set(focusedMsg.from, {
          text: parts.join(" · "),
          isSummary: true,
        });
      }
    } else {
      // B. Aggregate direct messages per ordered sender -> recipient pair (§3.1)
      interface AggDirectPair {
        key: string;
        fromSeat: string;
        toSeat: string;
        count: number;
        rankScore: number;
        status: CommDeliveryStatus;
        byPolicy: boolean;
        messageIds: string[];
      }
      const pairMap = new Map<string, AggDirectPair>();
      const sourceBundles = networkIndex.allDirectBundles ?? networkIndex.directBundles;
      for (let i = 0; i < sourceBundles.length; i++) {
        const b = sourceBundles[i]!;
        const key = `${b.fromSeat}|${b.toSeat}`;
        const prev = pairMap.get(key);
        if (prev) {
          prev.count += b.count;
          prev.rankScore = Math.max(prev.rankScore, b.rankScore);
          if (b.byPolicy) prev.byPolicy = true;
          for (let m = 0; m < b.messageIds.length; m++) {
            prev.messageIds.push(b.messageIds[m]!);
          }
          // Preserve worst/most urgent status without inventing
          if (b.status === "failed" || prev.status === "failed") prev.status = "failed";
          else if (b.status === "queued" || prev.status === "queued") prev.status = "queued";
          else if (b.status === "shown") prev.status = "shown";
        } else {
          pairMap.set(key, {
            key,
            fromSeat: b.fromSeat,
            toSeat: b.toSeat,
            count: b.count,
            rankScore: b.rankScore,
            status: b.status,
            byPolicy: b.byPolicy,
            messageIds: [...b.messageIds],
          });
        }
      }

      const allPairs = [...pairMap.values()].sort(
        (a, b) => b.rankScore - a.rankScore || b.count - a.count || a.key.localeCompare(b.key),
      );

      if (selectedSeat) {
        // Seat focus (§3.3): all routes touching selectedSeat (outgoing coral, incoming neutral 80%)
        activeSeatsInFocus.add(selectedSeat);
        const touching = allPairs.filter(
          (p) => p.fromSeat === selectedSeat || p.toSeat === selectedSeat,
        );
        totalAvailable = touching.length;
        for (let i = 0; i < touching.length; i++) {
          const p = touching[i]!;
          const fromAnc = resolveAnchor(p.fromSeat, anchors);
          const toAnc = resolveAnchor(p.toSeat, anchors);
          if (!fromAnc || !toAnc) continue;
          const isOutgoing = p.fromSeat === selectedSeat;
          const routeId = `agents|${p.fromSeat}|${p.toSeat}`;
          const isHovered = hoveredRouteId === routeId;
          const baseRole: InkColorRole = isOutgoing || isHovered ? "focus" : "neutral";
          const baseAlpha = isOutgoing || isHovered ? 0.95 : 0.8;
          const vis = deliveryVisuals(p.status, baseRole, baseAlpha);
          const fromName = resolveNickname(frame, p.fromSeat, indexBySeat);
          const toName = resolveNickname(frame, p.toSeat, indexBySeat);

          routes.push({
            id: routeId,
            lens: "agents",
            fromSeat: p.fromSeat,
            toSeat: p.toSeat,
            from: fromAnc,
            to: toAnc,
            widthPx: weightForCount(p.count),
            strokeStyle: vis.strokeStyle,
            colorRole: vis.colorRole,
            alpha: vis.alpha,
            arrowStyle: vis.arrowStyle,
            endMarker: vis.endMarker,
            focused: true,
            pickMeta: {
              bundleKey: p.key,
              kind: "direct",
              fromSeat: p.fromSeat,
              toSeat: p.toSeat,
              fromName,
              toName,
              messageIds: p.messageIds,
              byPolicy: p.byPolicy,
              status: p.status,
              count: p.count,
              summary: `${fromName} → ${toName} · ${p.count} ${p.count === 1 ? "message" : "messages"} · ${deliveryStatusLabel(p.status)}`,
            },
          });
        }
        shownCount = routes.length;
      } else {
        // Overview (§3.1): top 12 by rankScore; showAllRoutes draws remainder at 1.5px / 45%
        totalAvailable = allPairs.length;
        const limit = showAllRoutes ? allPairs.length : Math.min(MAX_OVERVIEW_COMM_BUNDLES, allPairs.length);
        for (let i = 0; i < limit; i++) {
          const p = allPairs[i]!;
          const fromAnc = resolveAnchor(p.fromSeat, anchors);
          const toAnc = resolveAnchor(p.toSeat, anchors);
          if (!fromAnc || !toAnc) continue;
          const isRemainder = i >= MAX_OVERVIEW_COMM_BUNDLES;
          const routeId = `agents|${p.fromSeat}|${p.toSeat}`;
          const isHovered = hoveredRouteId === routeId;
          const baseRole: InkColorRole = isHovered ? "focus" : "neutral";
          const baseAlpha = isHovered ? 0.95 : isRemainder ? 0.45 : 0.62;
          const vis = deliveryVisuals(p.status, baseRole, baseAlpha);
          const fromName = resolveNickname(frame, p.fromSeat, indexBySeat);
          const toName = resolveNickname(frame, p.toSeat, indexBySeat);

          routes.push({
            id: routeId,
            lens: "agents",
            fromSeat: p.fromSeat,
            toSeat: p.toSeat,
            from: fromAnc,
            to: toAnc,
            widthPx: isRemainder ? 1.5 : weightForCount(p.count),
            strokeStyle: vis.strokeStyle,
            colorRole: vis.colorRole,
            alpha: vis.alpha,
            arrowStyle: vis.arrowStyle,
            endMarker: vis.endMarker,
            focused: isHovered,
            pickMeta: {
              bundleKey: p.key,
              kind: "direct",
              fromSeat: p.fromSeat,
              toSeat: p.toSeat,
              fromName,
              toName,
              messageIds: p.messageIds,
              byPolicy: p.byPolicy,
              status: p.status,
              count: p.count,
              summary: `${fromName} → ${toName} · ${p.count} ${p.count === 1 ? "message" : "messages"} · ${deliveryStatusLabel(p.status)}`,
            },
          });
        }
        shownCount = routes.length;
      }
    }
  }

  // Top 3 senders of the day get automatic overview tags (name only, §3.1)
  const topSenders = [...sentTodayBySeat.entries()]
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([seat]) => seat);
  const topSenderSet = new Set(topSenders);

  const hasFocusDim = threadFocusActive || selectedSeat !== null;
  const seats: MedallionSeatInput[] = [];
  for (let i = 0; i < frame.agents.length; i++) {
    const ag = frame.agents[i]!;
    const anc = anchors.seats.get(ag.seat);
    if (!anc) continue;
    const id = getAgentColorIdentity(ag.seat, ag.index ?? i);
    const sent = sentTodayBySeat.get(ag.seat) ?? 0;
    const queued = queuedCountBySeat.get(ag.seat) ?? 0;
    const bcast = bcastCountBySeat.get(ag.seat) ?? 0;
    const fTag = focusTagsBySeat.get(ag.seat);
    const isDimmed = hasFocusDim && !activeSeatsInFocus.has(ag.seat) && ag.seat !== selectedSeat;

    seats.push({
      seat: ag.seat,
      seatIndex: ag.index ?? i,
      nickname: id.nickname,
      colorHex: id.baseHex,
      x: anc.x,
      y: anc.y,
      z: anc.z,
      awake: ag.awake,
      sleepUntil: ag.sleepUntil,
      selected: ag.seat === selectedSeat,
      dimmed: isDimmed,
      activityScore: sent * 3 + queued + bcast * 2,
      sentToday: sent,
      queuedCount: queued,
      broadcastCount: bcast,
      policiesFiredToday: countFiredPolicies(ag),
      policiesTotal: ag.policies.length,
      signalsReads: 0,
      signalsReadBy: 0,
      selfSignalCount: ag.signals.length,
      focusTagText: fTag?.text ?? null,
      focusTagIsSummary: fTag?.isSummary ?? false,
      autoOverviewTag: !hasFocusDim && topSenderSet.has(ag.seat),
    });
  }

  const boardCount = messagesOn && networkIndex ? networkIndex.boardPosts.length : null;
  const landmarks = buildBaseLandmarks(frame, anchors, "agents", boardCount);

  return {
    routes,
    seats,
    landmarks,
    stats: {
      lens: "agents",
      shown: shownCount,
      total: totalAvailable,
    },
    threadFocusActive,
  };
}

// ============================================================================
// 2. Signals Lens Adapter (§5)
// ============================================================================

type CanonicalSignalChannel = "direct" | "orders" | "market" | "trader";

function mapToCanonicalSignalChannel(kind: string | undefined): CanonicalSignalChannel {
  const id = resolveSignalChannelId(kind);
  if (id === "order") return "orders";
  if (id === "market") return "market";
  if (id === "trader") return "trader";
  return "direct";
}

function signalChannelStyle(
  ch: CanonicalSignalChannel,
  broken: boolean,
): {
  colorRole: InkColorRole;
  strokeStyle: InkStrokeStyle;
  sourceMarker: InkMarkerShape;
  arrowStyle: InkArrowStyle;
} {
  // Broken link keeps the channel's own line construction & marker, coloured red, with cross at reader (§4.2)
  const strokeStyle: InkStrokeStyle =
    ch === "direct"
      ? "solid"
      : ch === "orders"
        ? "double_2_5"
        : ch === "market"
          ? "dotted_round_3_5_12"
          : "long_dash_14_9";
  const sourceMarker: InkMarkerShape =
    ch === "direct"
      ? "circle"
      : ch === "orders"
        ? "square"
        : ch === "market"
          ? "diamond"
          : "triangle";
  if (broken) {
    return {
      colorRole: "destructive",
      strokeStyle,
      sourceMarker,
      arrowStyle: "cross",
    };
  }
  const colorRole: InkColorRole =
    ch === "direct"
      ? "sig_direct"
      : ch === "orders"
        ? "sig_orders"
        : ch === "market"
          ? "sig_market"
          : "sig_trader";
  return {
    colorRole,
    strokeStyle,
    sourceMarker,
    arrowStyle: "filled",
  };
}

function buildSignalsAdapter(
  opts: LensAdapterOptions,
  indexBySeat: ReadonlyMap<string, number>,
): LensAdapterResult {
  const {
    frame,
    anchors,
    selectedSeat,
    hoveredRouteId,
    showAllRoutes,
    signalFilter,
    signalChannels,
  } = opts;

  interface BundledSignalRoute {
    key: string;
    fromSeat: string;
    toSeat: string;
    channel: CanonicalSignalChannel;
    rawKind: string;
    weight: number;
    activeToday: boolean;
    broken: boolean;
    priority: number;
    matchesFilter: boolean;
  }

  const bundleMap = new Map<string, BundledSignalRoute>();
  const readsCount = new Map<string, number>();
  const readByCount = new Map<string, number>();

  for (let i = 0; i < frame.signalEdges.length; i++) {
    const e = frame.signalEdges[i]!;
    if (!e.fromSeat || !e.toSeat || e.fromSeat === e.toSeat) continue;
    const ch = mapToCanonicalSignalChannel(e.kind);
    const weight = e.count ?? e.signals?.length ?? 1;
    readByCount.set(e.fromSeat, (readByCount.get(e.fromSeat) ?? 0) + weight);
    readsCount.set(e.toSeat, (readsCount.get(e.toSeat) ?? 0) + weight);

    const chId = resolveSignalChannelId(e.kind);
    const basePri = e.broken ? 100 : SIGNAL_CHANNEL_SPEC_BY_ID[chId].priority + (e.activeToday ? 0 : -10);
    const matches = matchesSignalChannelFilter(e.kind, signalFilter, signalChannels ?? null);

    const key = `${e.fromSeat}|${e.toSeat}|${ch}`;
    const prev = bundleMap.get(key);
    if (prev) {
      prev.weight += weight;
      if (e.activeToday) prev.activeToday = true;
      if (e.broken) prev.broken = true;
      if (basePri > prev.priority) prev.priority = basePri;
      if (matches) prev.matchesFilter = true;
    } else {
      bundleMap.set(key, {
        key,
        fromSeat: e.fromSeat,
        toSeat: e.toSeat,
        channel: ch,
        rawKind: e.kind ?? "signal",
        weight,
        activeToday: Boolean(e.activeToday),
        broken: Boolean(e.broken),
        priority: basePri,
        matchesFilter: matches,
      });
    }
  }

  const byChannel: Record<CanonicalSignalChannel, { shown: number; total: number }> = {
    direct: { shown: 0, total: 0 },
    orders: { shown: 0, total: 0 },
    market: { shown: 0, total: 0 },
    trader: { shown: 0, total: 0 },
  };

  const allBundles = [...bundleMap.values()];
  for (let i = 0; i < allBundles.length; i++) {
    const b = allBundles[i]!;
    byChannel[b.channel].total++;
  }

  const eligible = allBundles
    .filter((b) => b.matchesFilter)
    .sort((a, b) => b.priority - a.priority || b.weight - a.weight || a.key.localeCompare(b.key));

  const routes: InkRoute[] = [];
  const focusTaggedSeats = new Set<string>();
  let totalAvailable = eligible.length;

  const isLandmarkSeat = (seat: string): boolean =>
    seat === "castle" || seat === "citadel" || seat === "harbor" || seat === "market";

  const pushSignalRoute = (
    b: BundledSignalRoute,
    widthPx: number,
    alpha: number,
    focused: boolean,
    isContextRemainder = false,
  ) => {
    const fromAnc = resolveAnchor(b.fromSeat, anchors);
    const toAnc = resolveAnchor(b.toSeat, anchors);
    if (!fromAnc || !toAnc) return;
    const style = signalChannelStyle(b.channel, b.broken);
    const fromName = resolveNickname(frame, b.fromSeat, indexBySeat);
    const toName = resolveNickname(frame, b.toSeat, indexBySeat);
    const routeId = `signals|${b.fromSeat}|${b.toSeat}|${b.channel}`;
    const isHovered = !isContextRemainder && hoveredRouteId === routeId;
    const chLabel =
      b.channel === "direct"
        ? "Direct"
        : b.channel === "orders"
          ? "Orders"
          : b.channel === "market"
            ? "Market"
            : "Trader";
    const bowRatio = isLandmarkSeat(b.fromSeat) || isLandmarkSeat(b.toSeat) ? 0.07 : 0.12;

    if (isContextRemainder) {
      // Sprint 5 §4.4 "Show all" context remainder: 1.25px, 30% alpha, solid, channel colour, no marker/arrow/dart
      routes.push({
        id: routeId,
        lens: "signals",
        fromSeat: b.fromSeat,
        toSeat: b.toSeat,
        from: fromAnc,
        to: toAnc,
        bowRatio,
        widthPx: 1.25,
        strokeStyle: "solid",
        colorRole: style.colorRole,
        alpha: 0.3,
        arrowStyle: "none",
        sourceMarker: "none",
        midDart: false,
        focused: false,
      });
    } else {
      routes.push({
        id: routeId,
        lens: "signals",
        fromSeat: b.fromSeat,
        toSeat: b.toSeat,
        from: fromAnc,
        to: toAnc,
        bowRatio,
        widthPx: isHovered ? widthPx + 1.0 : widthPx,
        strokeStyle: style.strokeStyle,
        colorRole: style.colorRole,
        alpha: isHovered ? 1.0 : alpha,
        arrowStyle: style.arrowStyle,
        sourceMarker: style.sourceMarker,
        midDart: true,
        focused: focused || isHovered,
        pickMeta: {
          kind: "signals",
          fromSeat: b.fromSeat,
          toSeat: b.toSeat,
          fromName,
          toName,
          channel: b.channel,
          volume: b.weight,
          count: b.weight,
          broken: b.broken,
          policyDriven: b.activeToday && !b.broken,
          summary: b.broken
            ? `${fromName} → ${toName} · ${chLabel} · Broken`
            : `${fromName} → ${toName} · ${chLabel} · ${b.weight}`,
        },
      });
    }
    byChannel[b.channel].shown++;
    if (focused || isHovered) {
      focusTaggedSeats.add(b.fromSeat);
      focusTaggedSeats.add(b.toSeat);
    }
  };

  if (selectedSeat) {
    // Seat focus (§5.3): links it reads at full strength; links others read from it at 70%
    const touching = eligible.filter(
      (b) => b.fromSeat === selectedSeat || b.toSeat === selectedSeat,
    );
    totalAvailable = touching.length;
    for (let i = 0; i < touching.length; i++) {
      const b = touching[i]!;
      const isReader = b.toSeat === selectedSeat;
      pushSignalRoute(b, 2.5, isReader ? 0.95 : 0.7, true, false);
    }
  } else {
    // Overview (§4.4): top 12 routes with >= 1 slot guaranteed per present channel;
    // "Show all" adds up to 60 context-only remainder routes (1.25px, 30%, solid, no marks).
    const reserved: BundledSignalRoute[] = [];
    const reservedKeys = new Set<string>();
    const reservedChannels = new Set<CanonicalSignalChannel>();
    for (let i = 0; i < eligible.length; i++) {
      const b = eligible[i]!;
      if (!reservedChannels.has(b.channel)) {
        reservedChannels.add(b.channel);
        reserved.push(b);
        reservedKeys.add(b.key);
      }
    }
    const ordered: BundledSignalRoute[] = [...reserved];
    for (let i = 0; i < eligible.length; i++) {
      const b = eligible[i]!;
      if (!reservedKeys.has(b.key)) ordered.push(b);
    }

    const limit = showAllRoutes
      ? Math.min(ordered.length, MAX_OVERVIEW_SIGNAL_ROUTES + MAX_SIGNAL_SHOW_ALL_REMAINDER)
      : Math.min(MAX_OVERVIEW_SIGNAL_ROUTES, ordered.length);
    for (let i = 0; i < limit; i++) {
      const b = ordered[i]!;
      const isRemainder = i >= MAX_OVERVIEW_SIGNAL_ROUTES;
      pushSignalRoute(b, 2.5, b.channel === "direct" ? 0.96 : 0.9, false, isRemainder);
    }
  }

  const seats: MedallionSeatInput[] = [];
  for (let i = 0; i < frame.agents.length; i++) {
    const ag = frame.agents[i]!;
    const anc = anchors.seats.get(ag.seat);
    if (!anc) continue;
    const id = getAgentColorIdentity(ag.seat, ag.index ?? i);
    const reads = readsCount.get(ag.seat) ?? 0;
    const readBy = readByCount.get(ag.seat) ?? 0;
    const selfCount = ag.signals.length;
    const isDimmed = selectedSeat !== null && ag.seat !== selectedSeat && !focusTaggedSeats.has(ag.seat);

    seats.push({
      seat: ag.seat,
      seatIndex: ag.index ?? i,
      nickname: id.nickname,
      colorHex: id.baseHex,
      x: anc.x,
      y: anc.y,
      z: anc.z,
      awake: ag.awake,
      sleepUntil: ag.sleepUntil,
      selected: ag.seat === selectedSeat,
      dimmed: isDimmed,
      activityScore: reads + readBy + selfCount,
      sentToday: 0,
      queuedCount: 0,
      broadcastCount: 0,
      policiesFiredToday: countFiredPolicies(ag),
      policiesTotal: ag.policies.length,
      signalsReads: reads,
      signalsReadBy: readBy,
      selfSignalCount: selfCount,
      focusTagText: selectedSeat && focusTaggedSeats.has(ag.seat) && ag.seat !== selectedSeat ? id.nickname : null,
      autoOverviewTag: false,
    });
  }

  const landmarks = buildBaseLandmarks(frame, anchors, "signals", null);

  return {
    routes,
    seats,
    landmarks,
    stats: {
      lens: "signals",
      shown: routes.length,
      total: totalAvailable,
      byChannel,
    },
    threadFocusActive: selectedSeat !== null && focusTaggedSeats.size > 0,
  };
}

// ============================================================================
// 3. Policies Lens Adapter (§4.4)
// ============================================================================

type PolicyDepState = "fired" | "idle" | "refused";

function buildPoliciesAdapter(
  opts: LensAdapterOptions,
  indexBySeat: ReadonlyMap<string, number>,
): LensAdapterResult {
  const {
    frame,
    anchors,
    selectedSeat,
    hoveredRouteId,
    highlightedPolicyId,
    policyFocusSeat,
    showAllRoutes,
  } = opts;

  const focusSeat = policyFocusSeat ?? selectedSeat;

  interface AggPolicyDep {
    key: string;
    fromSeat: string;
    toSeat: string;
    firedCount: number;
    refusedCount: number;
    totalPolicies: number;
    policyIds: Set<string>;
    strongestPolicyId: string | null;
    strongestFired: number;
    confirmedGoodSummary: string | null;
  }

  const depMap = new Map<string, AggPolicyDep>();

  const pushDep = (
    fromSeat: string,
    toSeat: string,
    policy: PolicyRecord | null,
    fired: boolean,
    refused: boolean,
    confirmedSummary?: string | null,
  ) => {
    if (!fromSeat || !toSeat || fromSeat === toSeat) return;
    if (!resolveAnchor(fromSeat, anchors) || !resolveAnchor(toSeat, anchors)) return;
    const key = `${fromSeat}|${toSeat}`;
    const prev = depMap.get(key);
    const pFired = policy?.firedToday ?? (fired ? 1 : 0);
    if (prev) {
      if (fired) prev.firedCount += Math.max(1, pFired);
      if (refused) prev.refusedCount += Math.max(1, policy?.refusedToday ?? 1);
      prev.totalPolicies++;
      if (policy) {
        prev.policyIds.add(policy.id);
        if (pFired > prev.strongestFired || !prev.strongestPolicyId) {
          prev.strongestPolicyId = policy.id;
          prev.strongestFired = pFired;
        }
      }
      if (confirmedSummary && !prev.confirmedGoodSummary) {
        prev.confirmedGoodSummary = confirmedSummary;
      }
    } else {
      const ids = new Set<string>();
      if (policy) ids.add(policy.id);
      depMap.set(key, {
        key,
        fromSeat,
        toSeat,
        firedCount: fired ? Math.max(1, pFired) : 0,
        refusedCount: refused ? Math.max(1, policy?.refusedToday ?? 1) : 0,
        totalPolicies: 1,
        policyIds: ids,
        strongestPolicyId: policy?.id ?? null,
        strongestFired: pFired,
        confirmedGoodSummary: confirmedSummary ?? null,
      });
    }
  };

  for (let ai = 0; ai < frame.agents.length; ai++) {
    const a = frame.agents[ai]!;
    for (let pi = 0; pi < a.policies.length; pi++) {
      const p = a.policies[pi]!;
      const pFired = p.firedToday > 0 || p.outcomeToday === "applied" || p.outcomeToday === "partial";
      const pRefused = p.refusedToday > 0 || p.outcomeToday === "refused";

      // 1. Confirmed goods transfers (for exact callout summary e.g. "4 furniture · confirmed")
      const confirmedGoods = collectConfirmedPolicyEffectTrips(p, frame.carts);
      for (let ti = 0; ti < confirmedGoods.confirmedTrips.length; ti++) {
        const trip = confirmedGoods.confirmedTrips[ti]!;
        const summary = `${Math.round(trip.qty)} ${trip.good} · confirmed`;
        pushDep(trip.fromSeat, trip.toSeat, p, true, false, summary);
      }

      // 2. Confirmed non-goods effects (signals, pulses, broadcasts)
      const confirmedEffects = collectConfirmedPolicyEffects(p);
      for (let ei = 0; ei < confirmedEffects.length; ei++) {
        const eff = confirmedEffects[ei]!;
        if (eff.toSeat && eff.toSeat !== a.seat) {
          pushDep(a.seat, eff.toSeat, p, true, false);
        }
      }

      // 3. Cross-agent policy actions (configured or fired)
      for (let aci = 0; aci < p.actions.length; aci++) {
        const act = p.actions[aci]!;
        let target = act.targetSeat;
        if (!target) {
          const v = act.verb.toLowerCase();
          if (v === "deliver" || v === "fill") target = "castle";
          else if (v === "sell" || v === "buy" || v === "list" || v === "bid") target = "market";
        }
        if (target && target !== a.seat) {
          pushDep(a.seat, target, p, pFired && act.executedToday, pRefused);
        }
      }

      // 4. Outward broadcasts
      for (let bi = 0; bi < p.outwardBroadcasts.length; bi++) {
        const b = p.outwardBroadcasts[bi]!;
        for (let ri = 0; ri < b.targetSeats.length; ri++) {
          const reader = b.targetSeats[ri]!;
          if (reader !== a.seat) {
            pushDep(a.seat, reader, p, pFired, pRefused);
          }
        }
      }

      // 5. Inward signal inputs (source -> policy owner)
      for (let si = 0; si < p.inwardSignals.length; si++) {
        const sig = p.inwardSignals[si]!;
        if (sig.ownerSeat && sig.ownerSeat !== a.seat) {
          pushDep(sig.ownerSeat, a.seat, p, pFired, pRefused || Boolean(sig.broken));
        }
      }
    }
  }

  // Also include cross-agent signal/import edges as policy dependencies when no policy-specific entry exists
  for (let i = 0; i < frame.signalEdges.length; i++) {
    const e = frame.signalEdges[i]!;
    if (e.kind === "import" || e.kind === "signal") {
      pushDep(e.fromSeat, e.toSeat, null, Boolean(e.activeToday), Boolean(e.broken));
    }
  }

  const allDeps = [...depMap.values()].sort(
    (a, b) =>
      b.firedCount - a.firedCount ||
      b.refusedCount - a.refusedCount ||
      b.totalPolicies - a.totalPolicies ||
      a.key.localeCompare(b.key),
  );

  const routes: InkRoute[] = [];
  const focusTaggedTargets = new Set<string>();
  let totalAvailable = allDeps.length;

  const pushDepRoute = (
    dep: AggPolicyDep,
    widthPx: number,
    isFocusedRoute: boolean,
    isRemainder: boolean,
  ) => {
    const fromAnc = resolveAnchor(dep.fromSeat, anchors);
    const toAnc = resolveAnchor(dep.toSeat, anchors);
    if (!fromAnc || !toAnc) return;
    const routeId = `policies|${dep.fromSeat}|${dep.toSeat}`;
    const isHovered = hoveredRouteId === routeId;

    const state: PolicyDepState =
      dep.refusedCount > 0 ? "refused" : dep.firedCount > 0 ? "fired" : "idle";

    let colorRole: InkColorRole = "neutral";
    let strokeStyle: InkStrokeStyle = "solid";
    let arrowStyle: InkArrowStyle = "filled";
    let alpha = isRemainder ? 0.45 : 0.72;
    let midpointCross = false;

    if (state === "refused") {
      colorRole = isHovered ? "focus" : "destructive";
      strokeStyle = "solid";
      arrowStyle = "filled";
      alpha = isRemainder ? 0.55 : 0.92;
      midpointCross = true;
    } else if (state === "fired") {
      colorRole = isHovered || isFocusedRoute ? "focus" : "neutral";
      strokeStyle = "solid";
      arrowStyle = "filled";
      alpha = isHovered || isFocusedRoute ? 0.95 : isRemainder ? 0.45 : 0.78;
    } else {
      // Configured but idle today (§4.4)
      colorRole = isHovered || isFocusedRoute ? "focus" : "neutral";
      strokeStyle = "dashed_8_5";
      arrowStyle = "hollow";
      alpha = isHovered || isFocusedRoute ? 0.85 : 0.45;
    }

    const fromName = resolveNickname(frame, dep.fromSeat, indexBySeat);
    const toName = resolveNickname(frame, dep.toSeat, indexBySeat);
    const summaryDetail = dep.confirmedGoodSummary
      ? dep.confirmedGoodSummary
      : state === "refused"
        ? `Refused ×${dep.refusedCount}`
        : state === "fired"
          ? `Fired ×${dep.firedCount}`
          : "Idle today";

    routes.push({
      id: routeId,
      lens: "policies",
      fromSeat: dep.fromSeat,
      toSeat: dep.toSeat,
      from: fromAnc,
      to: toAnc,
      widthPx: isRemainder ? 1.5 : widthPx,
      strokeStyle,
      colorRole,
      alpha,
      arrowStyle,
      midpointCross,
      focused: isFocusedRoute || isHovered,
      pickMeta: {
        kind: "policies",
        fromSeat: dep.fromSeat,
        toSeat: dep.toSeat,
        fromName,
        toName,
        policyId: dep.strongestPolicyId ?? undefined,
        policyDriven: dep.firedCount > 0,
        broken: state === "refused",
        count: dep.totalPolicies,
        volume: Math.max(1, dep.firedCount || dep.totalPolicies),
        summary: `${fromName} → ${toName} · ${summaryDetail}`,
      },
    });
  };

  if (highlightedPolicyId) {
    // Single-policy focus (§4.4): only that policy's routes, tag targets
    const matching = allDeps.filter((d) => d.policyIds.has(highlightedPolicyId));
    totalAvailable = matching.length;
    for (let i = 0; i < matching.length; i++) {
      const d = matching[i]!;
      pushDepRoute(d, 2.5, true, false);
      focusTaggedTargets.add(d.toSeat);
    }
  } else if (focusSeat) {
    // Seat focus (§4.4): all dependencies in and out of that seat
    const touching = allDeps.filter((d) => d.fromSeat === focusSeat || d.toSeat === focusSeat);
    totalAvailable = touching.length;
    for (let i = 0; i < touching.length; i++) {
      const d = touching[i]!;
      pushDepRoute(d, weightForCount(Math.max(1, d.firedCount)), true, false);
    }
  } else {
    // Overview (§4.4): top 10 by fired count; showAllRoutes shows all
    totalAvailable = allDeps.length;
    const limit = showAllRoutes ? allDeps.length : Math.min(MAX_OVERVIEW_POLICY_DEPS, allDeps.length);
    for (let i = 0; i < limit; i++) {
      const d = allDeps[i]!;
      const isRemainder = i >= MAX_OVERVIEW_POLICY_DEPS;
      pushDepRoute(d, weightForCount(Math.max(1, d.firedCount)), false, isRemainder);
    }
  }

  const seats: MedallionSeatInput[] = [];
  for (let i = 0; i < frame.agents.length; i++) {
    const ag = frame.agents[i]!;
    const anc = anchors.seats.get(ag.seat);
    if (!anc) continue;
    const id = getAgentColorIdentity(ag.seat, ag.index ?? i);
    const fired = countFiredPolicies(ag);
    const total = ag.policies.length;
    const isDimmed =
      (focusSeat !== null && ag.seat !== focusSeat && !focusTaggedTargets.has(ag.seat)) ||
      (highlightedPolicyId !== null && ag.seat !== focusSeat && !focusTaggedTargets.has(ag.seat));

    seats.push({
      seat: ag.seat,
      seatIndex: ag.index ?? i,
      nickname: id.nickname,
      colorHex: id.baseHex,
      x: anc.x,
      y: anc.y,
      z: anc.z,
      awake: ag.awake,
      sleepUntil: ag.sleepUntil,
      selected: ag.seat === selectedSeat,
      dimmed: isDimmed,
      activityScore: fired * 2 + total * 0.1,
      sentToday: 0,
      queuedCount: 0,
      broadcastCount: 0,
      policiesFiredToday: fired,
      policiesTotal: total,
      signalsReads: 0,
      signalsReadBy: 0,
      selfSignalCount: ag.signals.length,
      focusTagText: focusTaggedTargets.has(ag.seat) ? id.nickname : null,
      autoOverviewTag: false,
    });
  }

  const landmarks = buildBaseLandmarks(frame, anchors, "policies", null);

  return {
    routes,
    seats,
    landmarks,
    stats: {
      lens: "policies",
      shown: routes.length,
      total: totalAvailable,
    },
    threadFocusActive: highlightedPolicyId !== null && focusTaggedTargets.size > 0,
  };
}

// ============================================================================
// 4. Generic Lens Fallback (Trade / Awake / Score / Custom / City)
// ============================================================================

function buildPassiveMedallionsAdapter(
  opts: LensAdapterOptions,
): LensAdapterResult {
  const { frame, anchors, selectedSeat, hoveredSeat, lens } = opts;
  const seats: MedallionSeatInput[] = [];

  for (let i = 0; i < frame.agents.length; i++) {
    const ag = frame.agents[i]!;
    // In City, medallions are NOT shown at rest — only for hovered or selected seat (§2.4)
    if (lens === "city" && ag.seat !== selectedSeat && ag.seat !== hoveredSeat) continue;
    const anc = anchors.seats.get(ag.seat);
    if (!anc) continue;
    const id = getAgentColorIdentity(ag.seat, ag.index ?? i);
    seats.push({
      seat: ag.seat,
      seatIndex: ag.index ?? i,
      nickname: id.nickname,
      colorHex: id.baseHex,
      x: anc.x,
      y: anc.y,
      z: anc.z,
      awake: ag.awake,
      sleepUntil: ag.sleepUntil,
      selected: ag.seat === selectedSeat,
      dimmed: false,
      activityScore: ag.wealth * 0.001,
      sentToday: 0,
      queuedCount: 0,
      broadcastCount: 0,
      policiesFiredToday: countFiredPolicies(ag),
      policiesTotal: ag.policies.length,
      signalsReads: 0,
      signalsReadBy: 0,
      selfSignalCount: ag.signals.length,
      autoOverviewTag: false,
    });
  }

  const landmarks = lens === "city" ? [] : buildBaseLandmarks(frame, anchors, lens, null);

  return {
    routes: [],
    seats,
    landmarks,
    stats: {
      lens,
      shown: 0,
      total: 0,
    },
    threadFocusActive: false,
  };
}

/** Master pure dispatcher computing routes, medallions, landmarks & LensStats for any active lens. */
export function computeLensOverlayData(opts: LensAdapterOptions): LensAdapterResult {
  const indexBySeat = new Map<string, number>();
  for (let i = 0; i < opts.frame.agents.length; i++) {
    const ag = opts.frame.agents[i]!;
    indexBySeat.set(ag.seat, ag.index ?? i);
  }

  if (opts.lens === "agents") {
    return buildAgentsAdapter(opts, indexBySeat);
  }
  if (opts.lens === "signals") {
    return buildSignalsAdapter(opts, indexBySeat);
  }
  if (opts.lens === "policies") {
    return buildPoliciesAdapter(opts, indexBySeat);
  }
  return buildPassiveMedallionsAdapter(opts);
}
