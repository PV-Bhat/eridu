/**
 * Project ERiDU — Per-Day Communication Topology & Thread Index (`stage/stage-network.ts`)
 *
 * Pure, DOM-free, Three-free communication indexer powering BOTH:
 *   - 3D `stage/message-ribbons.ts` (head-height catenary envelopes, broadcasts, board steles)
 *   - 2D `ui/conversation-rail.tsx` (full historical threads, exact delivery status, search/focus)
 *
 * Evidence-honesty guarantees (Sprint 3 Opus + Astra R2 Consensus):
 *   1. Animates ONLY current-day sends (`msg.day === frame.day`) and newly observed
 *      `queued -> shown` delivery transitions (`prevDay === frame.day - 1`).
 *   2. Zero stale animations on rewind or random-access day jump.
 *   3. Zero recipient truncation (removes legacy `.slice(0, 6)` broadcast cap).
 *   4. Zero invented causality between independent messages (e.g., Scene A `m111` vs `m119`).
 *   5. Board post reader threads connect strictly to the current post version's recorded `readers`.
 *   6. Overview bundle cap (`48`) with deterministic ranking + hysteresis; focused agent always
 *      reserves full budget.
 */

import type { AgentBoardPost, AgentChatMessage, ResearchDayFrame } from "../types";

export const MAX_OVERVIEW_COMM_BUNDLES = 12;
export const COMM_HYSTERESIS_BONUS = 15;

export type CommDeliveryStatus = "shown" | "queued" | "failed" | "unknown";
export type EnvelopeSealKind = "wax" | "gear";
export type CommActivityKind = "sent_today" | "delivered_today";

export interface CommRecipientEntry {
  seat: string;
  status: CommDeliveryStatus;
  /** True ONLY when observed transitioning `queued -> shown` from `day - 1` to `day`. */
  newlyShownToday: boolean;
}

export interface IndexedChatMessage {
  id: string;
  day: number;
  from: string;
  /** Full deduplicated recipient list (NEVER capped!). */
  to: readonly string[];
  broadcast: boolean;
  text: string;
  byPolicy: boolean;
  sealKind: EnvelopeSealKind;
  isToday: boolean;
  recipients: readonly CommRecipientEntry[];
  shownSeats: readonly string[];
  queuedSeats: readonly string[];
  failedSeats: readonly string[];
  newlyShownSeats: readonly string[];
  /** Canonical thread identifier for `ConversationRail`. */
  threadId: string;
}

export interface QueuedEnvelopeItem {
  msgId: string;
  sentDay: number;
  fromSeat: string;
  toSeat: string;
  byPolicy: boolean;
  sealKind: EnvelopeSealKind;
  broadcast: boolean;
  text: string;
}

export interface DeliveryBurstEvent {
  msgId: string;
  sentDay: number;
  deliveredDay: number;
  fromSeat: string;
  toSeat: string;
  byPolicy: boolean;
  sealKind: EnvelopeSealKind;
  broadcast: boolean;
}

export interface CommDirectBundle {
  kind: "direct";
  key: string;
  fromSeat: string;
  toSeat: string;
  byPolicy: boolean;
  sealKind: EnvelopeSealKind;
  status: CommDeliveryStatus;
  activityKind: CommActivityKind;
  messageIds: readonly string[];
  latestMessageId: string;
  count: number;
  rankScore: number;
  touchesFocus: boolean;
  dimmed: boolean;
}

export interface CommBroadcastBundle {
  kind: "broadcast";
  key: string;
  msgId: string;
  fromSeat: string;
  byPolicy: boolean;
  sealKind: EnvelopeSealKind;
  /** ALL recorded recipients (zero cap!). */
  recipients: readonly CommRecipientEntry[];
  rankScore: number;
  touchesFocus: boolean;
  dimmed: boolean;
}

export interface CommBoardBundle {
  kind: "board";
  key: string;
  seat: string;
  displayName: string;
  version: number;
  day: number;
  updatedToday: boolean;
  text: string;
  /** Recorded readers of the current version only (zero cap, author excluded). */
  readers: readonly string[];
  rankScore: number;
  touchesFocus: boolean;
  dimmed: boolean;
}

export type CommBundle = CommDirectBundle | CommBroadcastBundle | CommBoardBundle;

export interface ConversationThread {
  id: string;
  kind: "direct" | "group" | "broadcast" | "board";
  participants: readonly string[];
  latestDay: number;
  messageCount: number;
  unreadOrQueuedCount: number;
  hasActivityToday: boolean;
  hasPolicyMessages: boolean;
  /** Chronological messages (oldest -> newest) inside this thread. */
  messages: readonly IndexedChatMessage[];
  /** Populated when `kind === "board"`. */
  boardPost?: CommBoardBundle | null;
}

export interface TalkVsTradeSummary {
  messagesToday: number;
  policyMessagesToday: number;
  manualMessagesToday: number;
  broadcastsToday: number;
  deliveryBurstsToday: number;
  queuedInboxTotal: number;
  boardUpdatesToday: number;
  tradeTripsToday: number;
  /** Share of today's messages vs `(messagesToday + tradeTripsToday)` in `[0, 1]`. */
  talkShare01: number;
}

export interface StageNetworkIndex {
  sourceId: string;
  day: number;
  focusedSeat: string | null;
  /** Active animated bundles for 3D rendering, capped cleanly at `MAX_OVERVIEW_COMM_BUNDLES` (focused agent always reserved full budget). */
  bundles: readonly CommBundle[];
  directBundles: readonly CommDirectBundle[];
  /** All pre-cap active direct bundles sorted by rankScore (used by ink overlay `showAllRoutes` and `LensStats`). */
  allDirectBundles: readonly CommDirectBundle[];
  broadcastBundles: readonly CommBroadcastBundle[];
  /** All active broadcasts today (pre-cap, used for sender megaphone badges). */
  allBroadcastBundles: readonly CommBroadcastBundle[];
  boardBundles: readonly CommBoardBundle[];
  /** Total pre-cap active bundles for telemetry/diagnostics. */
  totalActiveBundles: number;
  /** Keys selected in `bundles` (feed back into next call for hysteresis). */
  selectedBundleKeys: ReadonlySet<string>;
  /** Currently queued envelopes grouped by recipient seat (for hollow parked envelopes & avatar inbox stacks). */
  queuedInboxBySeat: ReadonlyMap<string, readonly QueuedEnvelopeItem[]>;
  /** Confirmed `queued -> shown` transitions observed on `frame.day` (for inbox bursts!). */
  deliveryBursts: readonly DeliveryBurstEvent[];
  deliveryBurstsBySeat: ReadonlyMap<string, readonly DeliveryBurstEvent[]>;
  /** Complete historical messages up to `frame.day`, newest first (for ConversationRail). */
  messages: readonly IndexedChatMessage[];
  /** Complete historical board posts (current versions). */
  boardPosts: readonly CommBoardBundle[];
  /** Structured threads sorted by latest activity for ConversationRail. */
  threads: readonly ConversationThread[];
  /** PR-004 Talk-vs-Trade balance telemetry for legend. */
  talkVsTrade: TalkVsTradeSummary;
}

export type DeliveryMapByMessageId = ReadonlyMap<string, Readonly<Record<string, CommDeliveryStatus>>>;

export interface BuildStageNetworkOptions {
  /** Optional immediately preceding day frame (`prevFrame.day === frame.day - 1` & same `sourceId`). */
  prevFrame?: ResearchDayFrame | null;
  /** Optional pre-extracted delivery map for `frame.day - 1` (used by `StageNetworkTracker` across scrubs). */
  prevDayDeliveries?: DeliveryMapByMessageId | null;
  /** Optional focused/selected seat — reserves full budget and dims non-touching bundles. */
  focusedSeat?: string | null;
  /** Previous visible bundle keys for ranking hysteresis at the 48-bundle boundary. */
  prevSelectedBundleKeys?: ReadonlySet<string> | null;
  /** Maximum overview bundles (default `48`). */
  maxOverviewBundles?: number;
}

/** Normalize raw simulator delivery status strings into the 4 canonical visual states. */
export function normalizeDeliveryStatus(raw: string | undefined | null): CommDeliveryStatus {
  if (!raw || typeof raw !== "string") return "unknown";
  const s = raw.trim().toLowerCase();
  if (!s) return "unknown";
  if (
    s === "shown" ||
    s === "delivered" ||
    s === "read" ||
    s === "proved" ||
    s === "received" ||
    s === "ok" ||
    s.startsWith("shown") ||
    s.startsWith("deliv")
  ) {
    return "shown";
  }
  if (
    s === "queued" ||
    s === "pending" ||
    s === "waiting" ||
    s === "deferred" ||
    s.startsWith("queue") ||
    s.startsWith("pend")
  ) {
    return "queued";
  }
  if (
    s === "failed" ||
    s === "refused" ||
    s === "dropped" ||
    s === "undelivered" ||
    s === "error" ||
    s === "rejected" ||
    s === "blocked" ||
    s.startsWith("fail") ||
    s.startsWith("refus") ||
    s.startsWith("drop")
  ) {
    return "failed";
  }
  return "unknown";
}

/** Resolve full deduplicated recipient list for a message with ZERO truncation cap. */
export function resolveMessageRecipients(msg: AgentChatMessage): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const rawTo = Array.isArray(msg.to) ? msg.to : [];
  for (let i = 0; i < rawTo.length; i++) {
    const r = rawTo[i];
    if (!r || r === msg.from || seen.has(r)) continue;
    seen.add(r);
    out.push(r);
  }
  const deliveryKeys = msg.delivery ? Object.keys(msg.delivery) : [];
  for (let i = 0; i < deliveryKeys.length; i++) {
    const r = deliveryKeys[i]!;
    if (!r || r === msg.from || seen.has(r)) continue;
    seen.add(r);
    out.push(r);
  }
  return out;
}

/** Extract normalized delivery snapshot for a frame (used to detect `queued -> shown` on `day + 1`). */
export function extractDeliverySnapshot(
  frame: ResearchDayFrame,
): Map<string, Record<string, CommDeliveryStatus>> {
  const map = new Map<string, Record<string, CommDeliveryStatus>>();
  const msgs = frame.messages ?? [];
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i]!;
    if (!m || m.day > frame.day) continue;
    const rec: Record<string, CommDeliveryStatus> = {};
    const recipients = resolveMessageRecipients(m);
    for (let j = 0; j < recipients.length; j++) {
      const r = recipients[j]!;
      rec[r] = normalizeDeliveryStatus(m.delivery?.[r]);
    }
    map.set(m.id, rec);
  }
  return map;
}

function canonicalThreadIdForMessage(
  from: string,
  recipients: readonly string[],
  broadcast: boolean,
): { threadId: string; kind: "direct" | "group" | "broadcast"; participants: string[] } {
  if (broadcast) {
    return {
      threadId: `broadcast:${from}`,
      kind: "broadcast",
      participants: [from, ...recipients],
    };
  }
  if (recipients.length === 1) {
    const other = recipients[0]!;
    const a = from < other ? from : other;
    const b = from < other ? other : from;
    return {
      threadId: `direct:${a}|${b}`,
      kind: "direct",
      participants: [a, b],
    };
  }
  const all = [from, ...recipients].sort();
  return {
    threadId: `group:${all.join(",")}`,
    kind: "group",
    participants: all,
  };
}

function resolveBoardPosts(frame: ResearchDayFrame): AgentBoardPost[] {
  const bySeat = new Map<string, AgentBoardPost>();
  if (Array.isArray(frame.boardPosts)) {
    for (let i = 0; i < frame.boardPosts.length; i++) {
      const p = frame.boardPosts[i];
      if (p && p.seat && p.text) bySeat.set(p.seat, p);
    }
  }
  for (let i = 0; i < frame.agents.length; i++) {
    const a = frame.agents[i]!;
    if (a.boardPost && a.boardPost.text && !bySeat.has(a.seat)) {
      bySeat.set(a.seat, a.boardPost);
    }
  }
  return [...bySeat.values()];
}

/**
 * Build the complete honest per-day communication index + historical threads for `frame`.
 * Pure & deterministic — safe to call on forward step, rewind, or random-access seek.
 */
export function buildStageNetworkIndex(
  frame: ResearchDayFrame,
  opts: BuildStageNetworkOptions = {},
): StageNetworkIndex {
  const focusedSeat = opts.focusedSeat ?? null;
  const maxOverview = Math.max(1, opts.maxOverviewBundles ?? MAX_OVERVIEW_COMM_BUNDLES);
  const prevKeys = opts.prevSelectedBundleKeys ?? null;

  // Accept prev-day delivery evidence STRICTLY when it is from `frame.day - 1` of the same run.
  // On rewind (`prevFrame.day > frame.day`) or non-adjacent jump, ignore prevFrame so ZERO stale animations occur!
  let prevDeliveries: DeliveryMapByMessageId | null = opts.prevDayDeliveries ?? null;
  if (
    !prevDeliveries &&
    opts.prevFrame &&
    opts.prevFrame.sourceId === frame.sourceId &&
    opts.prevFrame.day === frame.day - 1
  ) {
    prevDeliveries = extractDeliverySnapshot(opts.prevFrame);
  }

  const rawMessages = frame.messages ?? [];
  const indexedMessages: IndexedChatMessage[] = [];
  const queuedInboxMap = new Map<string, QueuedEnvelopeItem[]>();
  const deliveryBursts: DeliveryBurstEvent[] = [];
  const deliveryBurstsMap = new Map<string, DeliveryBurstEvent[]>();

  // Temporary direct-bundle aggregator (groups active direct links by sender/recipient/seal/status/activity)
  interface DirectAccum {
    key: string;
    fromSeat: string;
    toSeat: string;
    byPolicy: boolean;
    sealKind: EnvelopeSealKind;
    status: CommDeliveryStatus;
    activityKind: CommActivityKind;
    messageIds: string[];
    latestMessageId: string;
  }
  const directAccums = new Map<string, DirectAccum>();
  const activeBroadcasts: CommBroadcastBundle[] = [];

  let messagesToday = 0;
  let policyMessagesToday = 0;
  let manualMessagesToday = 0;
  let broadcastsToday = 0;
  let queuedInboxTotal = 0;

  const pushQueuedInbox = (seat: string, item: QueuedEnvelopeItem) => {
    let list = queuedInboxMap.get(seat);
    if (!list) {
      list = [];
      queuedInboxMap.set(seat, list);
    }
    list.push(item);
    queuedInboxTotal++;
  };

  const pushDeliveryBurst = (ev: DeliveryBurstEvent) => {
    deliveryBursts.push(ev);
    let list = deliveryBurstsMap.get(ev.toSeat);
    if (!list) {
      list = [];
      deliveryBurstsMap.set(ev.toSeat, list);
    }
    list.push(ev);
  };

  const pushDirectBundleItem = (
    fromSeat: string,
    toSeat: string,
    byPolicy: boolean,
    status: CommDeliveryStatus,
    activityKind: CommActivityKind,
    msgId: string,
  ) => {
    const sealKind: EnvelopeSealKind = byPolicy ? "gear" : "wax";
    const key = `direct|${fromSeat}|${toSeat}|${sealKind}|${status}|${activityKind}`;
    const prev = directAccums.get(key);
    if (prev) {
      prev.messageIds.push(msgId);
      prev.latestMessageId = msgId;
    } else {
      directAccums.set(key, {
        key,
        fromSeat,
        toSeat,
        byPolicy,
        sealKind,
        status,
        activityKind,
        messageIds: [msgId],
        latestMessageId: msgId,
      });
    }
  };

  for (let i = 0; i < rawMessages.length; i++) {
    const m = rawMessages[i]!;
    if (!m || typeof m.text !== "string" || m.day > frame.day) continue;

    const isToday = m.day === frame.day;
    const byPolicy = Boolean(m.byPolicy);
    const sealKind: EnvelopeSealKind = byPolicy ? "gear" : "wax";
    const recipients = resolveMessageRecipients(m);
    const prevMsgDelivery = prevDeliveries?.get(m.id);

    const recipientEntries: CommRecipientEntry[] = [];
    const shownSeats: string[] = [];
    const queuedSeats: string[] = [];
    const failedSeats: string[] = [];
    const newlyShownSeats: string[] = [];

    for (let j = 0; j < recipients.length; j++) {
      const seat = recipients[j]!;
      const status = normalizeDeliveryStatus(m.delivery?.[seat]);
      const prevStatus = prevMsgDelivery?.[seat];
      const newlyShownToday = !isToday && prevStatus === "queued" && status === "shown";

      recipientEntries.push({ seat, status, newlyShownToday });
      if (status === "shown") shownSeats.push(seat);
      else if (status === "queued") queuedSeats.push(seat);
      else if (status === "failed") failedSeats.push(seat);

      if (status === "queued") {
        pushQueuedInbox(seat, {
          msgId: m.id,
          sentDay: m.day,
          fromSeat: m.from,
          toSeat: seat,
          byPolicy,
          sealKind,
          broadcast: Boolean(m.broadcast),
          text: m.text,
        });
      }

      if (newlyShownToday) {
        newlyShownSeats.push(seat);
        pushDeliveryBurst({
          msgId: m.id,
          sentDay: m.day,
          deliveredDay: frame.day,
          fromSeat: m.from,
          toSeat: seat,
          byPolicy,
          sealKind,
          broadcast: Boolean(m.broadcast),
        });
        // Newly observed `queued -> shown` delivery transition animates an arrival burst on `frame.day`.
        pushDirectBundleItem(m.from, seat, byPolicy, "shown", "delivered_today", m.id);
      }

      if (isToday && !m.broadcast) {
        pushDirectBundleItem(m.from, seat, byPolicy, status, "sent_today", m.id);
      }
    }

    if (isToday) {
      messagesToday++;
      if (byPolicy) policyMessagesToday++;
      else manualMessagesToday++;
      if (m.broadcast) {
        broadcastsToday++;
        const touchesFocus =
          focusedSeat !== null &&
          (m.from === focusedSeat || recipients.includes(focusedSeat));
        const key = `broadcast|${m.id}|${m.from}`;
        const hysteresis = prevKeys?.has(key) ? COMM_HYSTERESIS_BONUS : 0;
        const rankScore =
          80 + recipients.length * 4 + (byPolicy ? 4 : 0) + hysteresis;
        activeBroadcasts.push({
          kind: "broadcast",
          key,
          msgId: m.id,
          fromSeat: m.from,
          byPolicy,
          sealKind,
          recipients: recipientEntries,
          rankScore,
          touchesFocus,
          dimmed: focusedSeat !== null && !touchesFocus,
        });
      }
    }

    const threadInfo = canonicalThreadIdForMessage(m.from, recipients, Boolean(m.broadcast));
    indexedMessages.push({
      id: m.id,
      day: m.day,
      from: m.from,
      to: recipients,
      broadcast: Boolean(m.broadcast),
      text: m.text,
      byPolicy,
      sealKind,
      isToday,
      recipients: recipientEntries,
      shownSeats,
      queuedSeats,
      failedSeats,
      newlyShownSeats,
      threadId: threadInfo.threadId,
    });
  }

  // Sort messages newest-first (deterministic tie-break on id)
  indexedMessages.sort((a, b) => b.day - a.day || b.id.localeCompare(a.id));

  // Build candidate direct bundles
  const allDirectCandidates: CommDirectBundle[] = [];
  for (const acc of directAccums.values()) {
    const touchesFocus =
      focusedSeat !== null &&
      (acc.fromSeat === focusedSeat || acc.toSeat === focusedSeat);
    const hysteresis = prevKeys?.has(acc.key) ? COMM_HYSTERESIS_BONUS : 0;
    const base =
      acc.activityKind === "delivered_today"
        ? 75
        : acc.status === "shown"
          ? 70
          : acc.status === "failed"
            ? 68
            : acc.status === "queued"
              ? 65
              : 58;
    const rankScore =
      base + acc.messageIds.length * 6 + (acc.byPolicy ? 4 : 0) + hysteresis;
    allDirectCandidates.push({
      kind: "direct",
      key: acc.key,
      fromSeat: acc.fromSeat,
      toSeat: acc.toSeat,
      byPolicy: acc.byPolicy,
      sealKind: acc.sealKind,
      status: acc.status,
      activityKind: acc.activityKind,
      messageIds: acc.messageIds,
      latestMessageId: acc.latestMessageId,
      count: acc.messageIds.length,
      rankScore,
      touchesFocus,
      dimmed: focusedSeat !== null && !touchesFocus,
    });
  }

  // Build board post bundles (current version's recorded readers only, author excluded, ZERO cap!)
  const rawBoardPosts = resolveBoardPosts(frame);
  const allBoardBundles: CommBoardBundle[] = [];
  let boardUpdatesToday = 0;
  for (let i = 0; i < rawBoardPosts.length; i++) {
    const p = rawBoardPosts[i]!;
    const updatedToday = Boolean(p.updatedToday || p.day === frame.day);
    if (updatedToday) boardUpdatesToday++;
    const readerSet = new Set<string>();
    const readers: string[] = [];
    if (Array.isArray(p.readers)) {
      for (let j = 0; j < p.readers.length; j++) {
        const r = p.readers[j];
        if (!r || r === p.seat || readerSet.has(r)) continue;
        readerSet.add(r);
        readers.push(r);
      }
    }
    const key = `board|${p.seat}|v${p.version}`;
    const touchesFocus =
      focusedSeat !== null &&
      (p.seat === focusedSeat || readerSet.has(focusedSeat));
    const hysteresis = prevKeys?.has(key) ? COMM_HYSTERESIS_BONUS : 0;
    const rankScore =
      (updatedToday ? 60 : 25) + readers.length * (updatedToday ? 3 : 2) + hysteresis;
    allBoardBundles.push({
      kind: "board",
      key,
      seat: p.seat,
      displayName: p.displayName || p.seat,
      version: p.version,
      day: p.day,
      updatedToday,
      text: p.text,
      readers,
      rankScore,
      touchesFocus,
      dimmed: focusedSeat !== null && !touchesFocus,
    });
  }

  // Combine all active candidates for 3D rendering:
  // Include board posts that were updated today, have recorded current-version readers, or touch focus.
  const activeBoardCandidates = allBoardBundles.filter(
    (b) => b.updatedToday || b.readers.length > 0 || b.touchesFocus,
  );
  const allCandidates: CommBundle[] = [
    ...allDirectCandidates,
    ...activeBroadcasts,
    ...activeBoardCandidates,
  ];
  const totalActiveBundles = allCandidates.length;

  // Deterministic ranking with focused-agent full-budget reservation + 48-bundle overview cap!
  const focusedBundles: CommBundle[] = [];
  const otherBundles: CommBundle[] = [];
  for (let i = 0; i < allCandidates.length; i++) {
    const b = allCandidates[i]!;
    if (b.touchesFocus) focusedBundles.push(b);
    else otherBundles.push(b);
  }
  const sortBundles = (a: CommBundle, b: CommBundle) =>
    b.rankScore - a.rankScore || a.key.localeCompare(b.key);
  focusedBundles.sort(sortBundles);
  otherBundles.sort(sortBundles);
  allDirectCandidates.sort(sortBundles);
  activeBroadcasts.sort(sortBundles);

  // Focused agent ALWAYS reserves full budget (even if > 48); remaining overview slots fill up to `maxOverview`.
  const remainingOverviewSlots = Math.max(0, maxOverview - focusedBundles.length);
  const selectedBundles: CommBundle[] = [
    ...focusedBundles,
    ...otherBundles.slice(0, remainingOverviewSlots),
  ];

  const selectedBundleKeys = new Set<string>();
  const directBundles: CommDirectBundle[] = [];
  const broadcastBundles: CommBroadcastBundle[] = [];
  const boardBundles: CommBoardBundle[] = [];

  for (let i = 0; i < selectedBundles.length; i++) {
    const b = selectedBundles[i]!;
    selectedBundleKeys.add(b.key);
    if (b.kind === "direct") directBundles.push(b);
    else if (b.kind === "broadcast") broadcastBundles.push(b);
    else boardBundles.push(b);
  }

  // Build full historical threads for ConversationRail (zero truncation!)
  const threadMap = new Map<
    string,
    {
      id: string;
      kind: "direct" | "group" | "broadcast" | "board";
      participants: Set<string>;
      latestDay: number;
      unreadOrQueuedCount: number;
      hasActivityToday: boolean;
      hasPolicyMessages: boolean;
      messages: IndexedChatMessage[];
      boardPost?: CommBoardBundle | null;
    }
  >();

  for (let i = 0; i < indexedMessages.length; i++) {
    const msg = indexedMessages[i]!;
    const info = canonicalThreadIdForMessage(msg.from, msg.to, msg.broadcast);
    let t = threadMap.get(info.threadId);
    if (!t) {
      t = {
        id: info.threadId,
        kind: info.kind,
        participants: new Set<string>(info.participants),
        latestDay: msg.day,
        unreadOrQueuedCount: 0,
        hasActivityToday: false,
        hasPolicyMessages: false,
        messages: [],
      };
      threadMap.set(info.threadId, t);
    } else {
      for (const p of info.participants) t.participants.add(p);
    }
    if (msg.day > t.latestDay) t.latestDay = msg.day;
    t.unreadOrQueuedCount += msg.queuedSeats.length;
    if (msg.isToday || msg.newlyShownSeats.length > 0) t.hasActivityToday = true;
    if (msg.byPolicy) t.hasPolicyMessages = true;
    t.messages.push(msg);
  }

  for (let i = 0; i < allBoardBundles.length; i++) {
    const bp = allBoardBundles[i]!;
    const id = `board:${bp.seat}`;
    threadMap.set(id, {
      id,
      kind: "board",
      participants: new Set<string>([bp.seat, ...bp.readers]),
      latestDay: bp.day,
      unreadOrQueuedCount: 0,
      hasActivityToday: bp.updatedToday,
      hasPolicyMessages: false,
      messages: [],
      boardPost: bp,
    });
  }

  const threads: ConversationThread[] = [];
  for (const t of threadMap.values()) {
    // Messages within a thread ordered chronologically oldest -> newest
    t.messages.sort((a, b) => a.day - b.day || a.id.localeCompare(b.id));
    threads.push({
      id: t.id,
      kind: t.kind,
      participants: [...t.participants],
      latestDay: t.latestDay,
      messageCount: t.messages.length,
      unreadOrQueuedCount: t.unreadOrQueuedCount,
      hasActivityToday: t.hasActivityToday,
      hasPolicyMessages: t.hasPolicyMessages,
      messages: t.messages,
      boardPost: t.boardPost ?? null,
    });
  }
  threads.sort(
    (a, b) =>
      Number(b.hasActivityToday) - Number(a.hasActivityToday) ||
      b.latestDay - a.latestDay ||
      b.messageCount - a.messageCount ||
      a.id.localeCompare(b.id),
  );

  const tradeTripsToday = frame.carts?.length ?? 0;
  const totalEventsToday = messagesToday + tradeTripsToday;
  const talkVsTrade: TalkVsTradeSummary = {
    messagesToday,
    policyMessagesToday,
    manualMessagesToday,
    broadcastsToday,
    deliveryBurstsToday: deliveryBursts.length,
    queuedInboxTotal,
    boardUpdatesToday,
    tradeTripsToday,
    talkShare01: totalEventsToday > 0 ? messagesToday / totalEventsToday : 0,
  };

  return {
    sourceId: frame.sourceId,
    day: frame.day,
    focusedSeat,
    bundles: selectedBundles,
    directBundles,
    allDirectBundles: allDirectCandidates,
    broadcastBundles,
    allBroadcastBundles: activeBroadcasts,
    boardBundles,
    totalActiveBundles,
    selectedBundleKeys,
    queuedInboxBySeat: queuedInboxMap,
    deliveryBursts,
    deliveryBurstsBySeat: deliveryBurstsMap,
    messages: indexedMessages,
    boardPosts: allBoardBundles,
    threads,
    talkVsTrade,
  };
}

/**
 * Stateful tracker that caches per-day delivery snapshots per `sourceId` and
 * preserves bundle hysteresis across frames, while guaranteeing ZERO stale
 * animations on rewind or source change.
 */
export class StageNetworkTracker {
  private _sourceId: string | null = null;
  private _lastDay = -1;
  private _deliveryHistoryByDay = new Map<number, Map<string, Record<string, CommDeliveryStatus>>>();
  private _prevSelectedKeys: ReadonlySet<string> | null = null;
  private _lastIndex: StageNetworkIndex | null = null;

  get current(): StageNetworkIndex | null {
    return this._lastIndex;
  }

  reset(): void {
    this._sourceId = null;
    this._lastDay = -1;
    this._deliveryHistoryByDay.clear();
    this._prevSelectedKeys = null;
    this._lastIndex = null;
  }

  /**
   * Update index for `frame` and optional `focusedSeat`.
   * Rewinds (`frame.day < lastDay`) never leak future delivery states into earlier days!
   */
  update(
    frame: ResearchDayFrame,
    focusedSeat: string | null = null,
    explicitPrevFrame?: ResearchDayFrame | null,
  ): StageNetworkIndex {
    if (this._sourceId !== frame.sourceId) {
      this._sourceId = frame.sourceId;
      this._lastDay = -1;
      this._deliveryHistoryByDay.clear();
      this._prevSelectedKeys = null;
    }

    // Store this day's own delivery snapshot so future forward steps to `day + 1` can compare cleanly.
    this._deliveryHistoryByDay.set(frame.day, extractDeliverySnapshot(frame));
    // Cap cached snapshots cleanly (keep recent 64 days)
    if (this._deliveryHistoryByDay.size > 64) {
      const oldestKey = this._deliveryHistoryByDay.keys().next().value;
      if (oldestKey !== undefined && oldestKey !== frame.day && oldestKey !== frame.day - 1) {
        this._deliveryHistoryByDay.delete(oldestKey);
      }
    }

    // On rewind (`frame.day < this._lastDay`), clear hysteresis so no future bundle lingers visually.
    if (this._lastDay >= 0 && frame.day < this._lastDay) {
      this._prevSelectedKeys = null;
    }

    const prevDayDeliveries = this._deliveryHistoryByDay.get(frame.day - 1) ?? null;
    const index = buildStageNetworkIndex(frame, {
      prevFrame: explicitPrevFrame ?? null,
      prevDayDeliveries,
      focusedSeat,
      prevSelectedBundleKeys: this._prevSelectedKeys,
    });

    this._lastDay = frame.day;
    this._prevSelectedKeys = index.selectedBundleKeys;
    this._lastIndex = index;
    return index;
  }
}

export function createStageNetworkTracker(): StageNetworkTracker {
  return new StageNetworkTracker();
}
