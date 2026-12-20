/**
 * ERiDU Archival Atlas — Civilization Command Dossier & Citizen Folio
 *
 * Conforms to /DESIGN.md:
 *   - Default Archival Parchment theme (`var(--background)` / `var(--surface)` + cotton grain)
 *     with full Nocturnal Folio (`[data-theme="dark"]`) parity via semantic CSS tokens.
 *   - Crisp architectural geometry (2px–4px radii, max 6px on folio shells), 1px hairlines,
 *     Newsreader editorial serif titles, Inter UI copy, IBM Plex Mono tabular metrics.
 *   - Zero blinking/pulsing dots, zero 999px capsule pills, zero card-in-card soup, zero neon glow.
 *   - Split Master-Detail layout: Left Command Roster rail (memoized + content-visibility)
 *     paired with Right Strategy Ruler Folio (auto-selecting #1 leader on Citizens view).
 */

import { memo } from "preact/compat";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import {
  type AgentBoardPost,
  type AgentChatMessage,
  type AgentDistrictData,
  type ResearchDayFrame,
} from "./types";
import { fmtStat } from "./brand";
import { agentName } from "../names";
import { resolveTripPolicyOrigin } from "./city-study";
import {
  MannequinAvatarSvg,
  agentSeatNumber,
  buildAgentIdentityMap,
  type AgentColorIdentity,
} from "./avatar-mannequin";
import { NetworkCanvas, type NetworkMode } from "./network-canvas";
import {
  AgentWakeTracePanel,
  buildCausalChainSummary,
  extractPolicyRecordGrammar,
  formatPolicyRecordStateStamp,
} from "./wake-trace";
import {
  computeCanonicalAutomation,
  deriveCanonicalCitizenRole,
  formatArchivalTitle,
} from "./ui/citizen-metrics";
import {
  Badge,
  Button,
  Empty,
  Separator,
  TabsList,
  TabsTrigger,
  ToggleGroup,
  ToggleGroupItem,
} from "./ui/primitives";

export type HubSection = "citizens" | "board" | "messages" | "policies" | "trade";
export interface CausalFilterSlice {
  seat: string;
  kind: "wake" | "policies" | "carts" | "outcome";
}
type RosterSortKey = "rank" | "wealth" | "automation" | "fired";
type RosterStatusFilter = "all" | "awake" | "code" | "asleep";
type DossierTab = "overview" | "activity" | "policies" | "messages" | "assets";

const ROSTER_ROW_HEIGHT = 54;
const VIRTUALIZE_THRESHOLD = 30;

interface CityRankings {
  rankBySeat: Map<string, number>;
  orderedByWealth: AgentDistrictData[];
  leader: AgentDistrictData | null;
  runnerUp: AgentDistrictData | null;
  totalCityWealth: number;
  maxWealth: number;
}

function computeCityRankings(agents: readonly AgentDistrictData[]): CityRankings {
  const orderedByWealth = [...agents].sort(
    (a, b) => b.wealth - a.wealth || b.policyCount - a.policyCount || a.index - b.index,
  );
  const rankBySeat = new Map<string, number>();
  let totalCityWealth = 0;
  for (let i = 0; i < orderedByWealth.length; i++) {
    const a = orderedByWealth[i]!;
    rankBySeat.set(a.seat, i + 1);
    if (Number.isFinite(a.wealth) && a.wealth > 0) totalCityWealth += a.wealth;
  }
  const leader = orderedByWealth[0] ?? null;
  return {
    rankBySeat,
    orderedByWealth,
    leader,
    runnerUp: orderedByWealth[1] ?? null,
    totalCityWealth,
    maxWealth: leader && leader.wealth > 0 ? leader.wealth : 1,
  };
}

interface ChatThreadSummary {
  peerId: string; // seat id or "__broadcast__"
  peerName: string;
  peerSub: string;
  peerAgent: AgentDistrictData | null;
  messages: AgentChatMessage[];
  lastDay: number;
  lastText: string;
}

function humanizeName(s: string): string {
  return formatArchivalTitle(s);
}

function canonicalAgentId(agent?: AgentDistrictData | null, fallbackSeat?: string): string {
  if (agent?.displayName) return agent.displayName;
  if (fallbackSeat) return `Agent-${agentSeatNumber(fallbackSeat, 0)}`;
  return "";
}

function agentHoverTitle(nickname: string, canonicalId: string, extra?: string): string {
  const base = canonicalId && canonicalId !== nickname ? `${canonicalId} (${nickname}) · canonical log ID` : nickname;
  return extra ? `${base} · ${extra}` : base;
}

function agentStatusKind(a: AgentDistrictData): "awake" | "code" | "asleep" {
  if (a.awake) return "awake";
  if (a.policyCount > 0) return "code";
  return "asleep";
}

function agentStatusMeta(status: "awake" | "code" | "asleep"): { glyph: string; label: string; short: string } {
  if (status === "awake") return { glyph: "●", label: "Awake", short: "Awake" };
  if (status === "code") return { glyph: "▸", label: "Code Alone", short: "Code" };
  return { glyph: "○", label: "Sleeping", short: "Sleep" };
}

function formatSignedDelta(delta: number): string {
  const rounded = Math.round(delta);
  if (rounded === 0) return "±0";
  const abs = Math.abs(rounded).toLocaleString("en-US");
  return rounded > 0 ? `+${abs}` : `−${abs}`;
}

function deliveryStatus(msg: AgentChatMessage, recipientSeat?: string): { icon: string; label: string; read: boolean } {
  const values = recipientSeat && msg.delivery[recipientSeat]
    ? [msg.delivery[recipientSeat]!]
    : Object.values(msg.delivery ?? {});
  if (values.some((v) => /read|deliv|seen|ok/i.test(v))) return { icon: "✓✓", label: "Read", read: true };
  if (values.some((v) => /expir|drop|fail/i.test(v))) return { icon: "—", label: "Expired", read: false };
  return { icon: "✓", label: "Sent", read: false };
}

function buildThreadsForAgent(
  agent: AgentDistrictData,
  frame: ResearchDayFrame,
  identities: Map<string, AgentColorIdentity>,
): ChatThreadSummary[] {
  const agentBySeat = new Map(frame.agents.map((a) => [a.seat, a] as const));
  const byPeer = new Map<string, AgentChatMessage[]>();

  for (const m of frame.messages ?? []) {
    if (m.day > frame.day) continue;
    const isSender = m.from === agent.seat;
    const isReceiver = !m.broadcast && m.to.includes(agent.seat);
    if (m.broadcast) {
      if (isSender || m.from !== agent.seat) {
        const list = byPeer.get("__broadcast__") ?? [];
        list.push(m);
        byPeer.set("__broadcast__", list);
      }
      continue;
    }
    if (isSender) {
      for (const peer of m.to) {
        if (!peer || peer === agent.seat) continue;
        const list = byPeer.get(peer) ?? [];
        list.push(m);
        byPeer.set(peer, list);
      }
    } else if (isReceiver) {
      const peer = m.from;
      if (peer && peer !== agent.seat) {
        const list = byPeer.get(peer) ?? [];
        list.push(m);
        byPeer.set(peer, list);
      }
    }
  }

  const threads: ChatThreadSummary[] = [];
  for (const [peerId, msgs] of byPeer.entries()) {
    const dedup = new Map<string, AgentChatMessage>();
    for (const m of msgs) dedup.set(m.id, m);
    const ordered = [...dedup.values()].sort((a, b) => a.day - b.day || a.id.localeCompare(b.id));
    const last = ordered[ordered.length - 1];
    if (!last) continue;
    if (peerId === "__broadcast__") {
      threads.push({
        peerId,
        peerName: "City Broadcasts",
        peerSub: "Public Channel",
        peerAgent: null,
        messages: ordered,
        lastDay: last.day,
        lastText: last.text,
      });
    } else {
      const peerAgent = agentBySeat.get(peerId) ?? null;
      const peerIdent = identities.get(peerId);
      const canon = canonicalAgentId(peerAgent, peerId);
      threads.push({
        peerId,
        peerName: peerIdent?.nickname ?? peerAgent?.displayName ?? peerId,
        peerSub: peerAgent ? `${canon} · ${peerAgent.rankTitle || peerAgent.specialization}` : canon || peerId,
        peerAgent,
        messages: ordered,
        lastDay: last.day,
        lastText: last.text,
      });
    }
  }

  threads.sort((a, b) => {
    if (a.peerId === "__broadcast__") return 1;
    if (b.peerId === "__broadcast__") return -1;
    return b.lastDay - a.lastDay || b.messages.length - a.messages.length;
  });
  return threads;
}

function collectBoardPosts(frame: ResearchDayFrame): AgentBoardPost[] {
  const seen = new Map<string, AgentBoardPost>();
  for (const p of frame.boardPosts ?? []) {
    if (p.day <= frame.day) seen.set(`${p.seat}:${p.version}`, p);
  }
  for (const a of frame.agents) {
    if (a.boardPost && a.boardPost.day <= frame.day) {
      seen.set(`${a.boardPost.seat}:${a.boardPost.version}`, a.boardPost);
    }
  }
  return [...seen.values()].sort((a, b) => b.day - a.day || b.version - a.version);
}

/** Inline crisp SVG micro-sparkline for wealth trajectory (no blur, no animation). */
function WealthSparkline({ values, colorHex }: { values: readonly number[]; colorHex: string }) {
  if (values.length < 2) return null;
  let min = values[0]!;
  let max = values[0]!;
  for (let i = 1; i < values.length; i++) {
    const v = values[i]!;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const span = Math.max(1, max - min);
  const w = 48;
  const h = 14;
  const pad = 1.5;
  const pts = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * (w - pad * 2) + pad;
      const y = h - pad - ((v - min) / span) * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const lastX = w - pad;
  const lastY = h - pad - ((values[values.length - 1]! - min) / span) * (h - pad * 2);
  return (
    <svg class="eridu-sparkline" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <polyline fill="none" stroke={colorHex} stroke-width="1.35" stroke-linejoin="round" stroke-linecap="round" points={pts} />
      <rect x={lastX - 1.5} y={lastY - 1.5} width="3" height="3" fill={colorHex} />
    </svg>
  );
}

/** Ultra-lightweight 3-primitive architectural house sigil for virtualized roster rows (zero heavy DOM). */
function RosterHouseSigil({
  colorHex,
  awake,
  size = 28,
}: {
  colorHex: string;
  awake: boolean;
  size?: number;
}) {
  return (
    <svg
      class="eridu-house-sigil"
      width={size}
      height={size}
      viewBox="0 0 28 28"
      aria-hidden="true"
    >
      <polygon
        points="14,2 25,8 25,20 14,26 3,20 3,8"
        fill={awake ? colorHex : "var(--muted)"}
        fill-opacity={awake ? "0.18" : "0.5"}
        stroke={colorHex}
        stroke-width="1.5"
        stroke-linejoin="round"
      />
      <polygon
        points="14,7 20,10.5 20,17.5 14,21 8,17.5 8,10.5"
        fill={colorHex}
        fill-opacity={awake ? "0.85" : "0.42"}
      />
      <rect x="12.5" y="12.5" width="3" height="3" fill="var(--surface)" />
    </svg>
  );
}

interface RosterRowProps {
  seat: string;
  index: number;
  rank: number;
  rankDelta: number; // positive = moved up (e.g. +2 means #5 -> #3), negative = moved down
  nickname: string;
  canonicalId: string;
  role: string;
  specialization: string;
  baseHex: string;
  awake: boolean;
  status: "awake" | "code" | "asleep";
  wealth: number;
  sharePct: number;
  autoPct: number;
  firingsToday: number;
  refusalsToday: number;
  policyCount: number;
  sparkValues: readonly number[] | null;
  selected: boolean;
  following: boolean;
  virtualTop?: number;
  onSelect: (seat: string) => void;
  onInspectMind: (seat: string) => void;
  onFocusIn3D: (seat: string) => void;
  onFollowIn3D?: (seat: string) => void;
}

const RosterRow = memo(function RosterRow(p: RosterRowProps) {
  const statusMeta = agentStatusMeta(p.status);
  const rankCls = p.rank === 1 ? " rank-1" : p.rank === 2 ? " rank-2" : p.rank === 3 ? " rank-3" : "";
  const titleText = agentHoverTitle(
    p.nickname,
    p.canonicalId,
    `Rank #${p.rank} · ${p.role} · ${fmtStat(p.wealth)} wealth · ${p.autoPct}% auto · ${p.firingsToday} fired · ${statusMeta.label}`,
  );
  const inlineStyle =
    p.virtualTop !== undefined
      ? `--agent-accent:${p.baseHex};position:absolute;top:0;left:0;right:0;transform:translateY(${p.virtualTop}px)`
      : `--agent-accent:${p.baseHex}`;
  return (
    <div
      role="option"
      aria-selected={p.selected}
      data-roster-seat={p.seat}
      class={`eridu-roster-row${p.selected ? " is-selected" : ""}${p.status === "asleep" ? " is-asleep" : ""}${p.virtualTop !== undefined ? " is-virtual" : ""}`}
      style={inlineStyle}
      title={titleText}
      onClick={() => p.onSelect(p.seat)}
    >
      <div class="eridu-roster-rank-col">
        <span class={`eridu-roster-rank${rankCls}`}>#{p.rank}</span>
        {p.rankDelta !== 0 && (
          <span
            class={`eridu-rank-delta${p.rankDelta > 0 ? " is-up" : " is-down"}`}
            aria-label={p.rankDelta > 0 ? `Up ${p.rankDelta} ranks` : `Down ${Math.abs(p.rankDelta)} ranks`}
          >
            {p.rankDelta > 0 ? `▲${p.rankDelta}` : `▼${Math.abs(p.rankDelta)}`}
          </span>
        )}
      </div>

      <span class="eridu-roster-avatar">
        <RosterHouseSigil colorHex={p.baseHex} awake={p.awake} size={24} />
      </span>

      <div class="eridu-roster-main">
        <div class="eridu-roster-line1">
          <b class="eridu-roster-name">{p.nickname}</b>
          <span class={`eridu-status-glyph is-${p.status}`} title={statusMeta.label} aria-label={statusMeta.label}>
            {statusMeta.glyph}
          </span>
        </div>
        <div class="eridu-roster-line2">
          <span class="eridu-roster-role">{p.role}</span>
          <span class="eridu-roster-dot" aria-hidden="true">·</span>
          <span class={`eridu-roster-auto${p.refusalsToday > 0 ? " is-danger" : ""}`}>
            {p.autoPct}% · {p.firingsToday} ran
          </span>
        </div>
      </div>

      <div class="eridu-roster-metrics">
        <span class="eridu-roster-wealth">{fmtStat(p.wealth)}</span>
        {p.sparkValues && p.sparkValues.length >= 2 ? (
          <WealthSparkline values={p.sparkValues} colorHex={p.baseHex} />
        ) : (
          <span class="eridu-roster-bar" aria-hidden="true">
            <em style={`width:${Math.max(4, Math.min(100, Math.round(p.sharePct)))}%`} />
          </span>
        )}
      </div>

      <div class="eridu-roster-actions" role="group" aria-label={`Quick actions for ${p.nickname}`}>
        {p.onFollowIn3D && (
          <button
            type="button"
            class={`eridu-qact-btn${p.following ? " is-active" : ""}`}
            title={p.following ? `Stop following ${p.nickname} POV` : `Follow ${p.nickname} POV in 3D`}
            aria-label={p.following ? `Stop following ${p.nickname}` : `Follow ${p.nickname} in 3D`}
            aria-pressed={p.following}
            onClick={(e) => {
              e.stopPropagation();
              p.onFollowIn3D!(p.seat);
            }}
          >
            <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
              <circle cx="8" cy="8" r="2.2" />
              <path d="M1.8 8C3.2 5 5.4 3.5 8 3.5s4.8 1.5 6.2 4.5C12.8 11 10.6 12.5 8 12.5S3.2 11 1.8 8Z" />
            </svg>
          </button>
        )}
        <button
          type="button"
          class="eridu-qact-btn"
          title={`Focus ${p.nickname}'s district in 3D`}
          aria-label={`Focus ${p.nickname} district`}
          onClick={(e) => {
            e.stopPropagation();
            p.onFocusIn3D(p.seat);
          }}
        >
          <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
            <circle cx="8" cy="8" r="3.2" />
            <path d="M8 1.5v2.2M8 12.3v2.2M1.5 8h2.2M12.3 8h2.2" />
          </svg>
        </button>
        <button
          type="button"
          class="eridu-qact-btn"
          title={`Inspect ${p.nickname}'s mind & causal timeline`}
          aria-label={`Inspect ${p.nickname} mind`}
          onClick={(e) => {
            e.stopPropagation();
            p.onInspectMind(p.seat);
          }}
        >
          <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M2 12.5l3.2-4.2 2.8 2.4 3.4-5.4L14 7.8" />
          </svg>
        </button>
      </div>
    </div>
  );
});

/**
 * Strategy-Game Ruler Folio Dossier for one Citizen.
 * Features Today's Impact Hero Strip, verbatim boardPost quote banner,
 * 5-second WHEN / THEN / TO / Today Policy Circuits, and Causal Timeline.
 */
function AdminPlayerCard({
  agent,
  frame,
  prevFrame,
  identities,
  rankings,
  rankDelta = 0,
  orderedSeats,
  runBase,
  privateMode = false,
  onJumpDay,
  initialTab = "overview",
  initialPolicyId = null,
  onInspectPolicy,
  onSwitchAgent,
  onFocusIn3D,
  onFollowIn3D,
  followingSeat = null,
  onCausalFilter3D,
  activeCausalSlice = null,
  onClose,
}: {
  agent: AgentDistrictData;
  frame: ResearchDayFrame;
  prevFrame?: ResearchDayFrame | null;
  identities: Map<string, AgentColorIdentity>;
  rankings: CityRankings;
  rankDelta?: number;
  orderedSeats: readonly string[];
  runBase?: string;
  privateMode?: boolean;
  onJumpDay?: (day: number) => void;
  initialTab?: DossierTab;
  initialPolicyId?: string | null;
  onInspectPolicy?: (seat: string, policyId: string) => void;
  onSwitchAgent: (seat: string) => void;
  onFocusIn3D: (seat: string) => void;
  onFollowIn3D?: (seat: string) => void;
  followingSeat?: string | null;
  onCausalFilter3D?: (slice: CausalFilterSlice | null) => void;
  activeCausalSlice?: CausalFilterSlice | null;
  onClose: () => void;
}) {
  const [dossierTab, setDossierTab] = useState<DossierTab>(initialTab);
  const [messagesView, setMessagesView] = useState<"direct" | "board">("direct");
  const [activePeerId, setActivePeerId] = useState<string | null>(null);
  const [expandedRuleId, setExpandedRuleId] = useState<string | null>(initialPolicyId);
  const [showCompare, setShowCompare] = useState(false);

  useEffect(() => {
    setDossierTab(initialTab);
    setActivePeerId(null);
    if (initialPolicyId) setExpandedRuleId(initialPolicyId);
  }, [agent.seat, initialTab, initialPolicyId]);

  const identity = identities.get(agent.seat);
  const canonicalRole = useMemo(() => deriveCanonicalCitizenRole(agent), [agent]);
  const seatNum = agentSeatNumber(agent.seat, agent.index);
  const status = agentStatusKind(agent);
  const statusMeta = agentStatusMeta(status);
  // Gate thread building strictly on Messages tab for <50ms warm seat switching
  const threads = useMemo(
    () => (dossierTab === "messages" ? buildThreadsForAgent(agent, frame, identities) : []),
    [dossierTab, agent, frame, identities],
  );
  const directMessageBadgeCount = useMemo(() => {
    let n = 0;
    for (const m of frame.messages ?? []) {
      if (m.day > frame.day) continue;
      if (m.from === agent.seat || (!m.broadcast && m.to.includes(agent.seat))) n++;
    }
    return n;
  }, [frame.messages, frame.day, agent.seat]);
  const boardPosts = useMemo(() => collectBoardPosts(frame), [frame]);
  const agentBySeat = useMemo(() => new Map(frame.agents.map((a) => [a.seat, a] as const)), [frame.agents]);

  const wealthRank = rankings.rankBySeat.get(agent.seat) ?? seatNum;
  const totalCitizens = frame.agents.length;
  const wealthSharePct = rankings.totalCityWealth > 0 ? (Math.max(0, agent.wealth) / rankings.totalCityWealth) * 100 : 0;

  const prevAgent = useMemo(() => {
    if (!prevFrame || prevFrame.sourceId !== frame.sourceId || prevFrame.day !== frame.day - 1) return null;
    return prevFrame.agents.find((a) => a.seat === agent.seat) ?? null;
  }, [prevFrame, frame.sourceId, frame.day, agent.seat]);

  const wealthDelta = prevAgent && Number.isFinite(prevAgent.wealth) ? Math.round(agent.wealth - prevAgent.wealth) : null;

  const autoStats = useMemo(() => computeCanonicalAutomation(agent, frame.day), [agent, frame.day]);
  const autoDetailLabel = autoStats.fromDayActivity
    ? `${autoStats.firedToday} auto · ${autoStats.manualToday} manual`
    : autoStats.policyCount > 0 && !agent.awake
      ? `${autoStats.policyCount} policies active`
      : autoStats.policyCount > 0
        ? `${autoStats.policyCount} policies · 0 fired`
        : "Manual only";

  // Strictly real cart shipments touching this agent today
  const cartStats = useMemo(() => {
    let outLegs = 0;
    let inLegs = 0;
    const goods = new Set<string>();
    for (const c of frame.carts ?? []) {
      const count = c.eventCount ?? 1;
      if (c.fromSeat === agent.seat) {
        outLegs += count;
        if (c.good) goods.add(c.good);
      }
      if (c.toSeat === agent.seat) {
        inLegs += count;
        if (c.good) goods.add(c.good);
      }
    }
    return { total: outLegs + inLegs, outLegs, inLegs, goodsCount: goods.size };
  }, [frame.carts, agent.seat]);

  // Strictly real policy-driven shipments touching this agent today
  const policyDrivenTrips = useMemo(() => {
    const out: Array<{
      id: string;
      fromSeat: string;
      toSeat: string;
      toKind: "agent" | "castle" | "harbor";
      good: string;
      qty: number;
      origin: { seat: string; policyId: string; policyName?: string };
    }> = [];
    for (const c of frame.carts ?? []) {
      if (c.fromSeat !== agent.seat && c.toSeat !== agent.seat) continue;
      if (c.by !== "policy" && !c.policyId && !(c.policyRefs && c.policyRefs.length > 0)) continue;
      const origin = resolveTripPolicyOrigin(c, frame);
      if (!origin) continue;
      out.push({
        id: c.id,
        fromSeat: c.fromSeat,
        toSeat: c.toSeat,
        toKind: c.toKind,
        good: c.good,
        qty: c.qty,
        origin,
      });
    }
    return out.sort((a, b) => b.qty - a.qty).slice(0, 6);
  }, [frame, agent.seat]);

  const formatSeatLabel = useCallback(
    (seat: string, kind?: "agent" | "castle" | "harbor") => {
      if (kind === "castle" || seat === "castle") return { nick: "Citadel", sid: "" };
      if (kind === "harbor" || seat === "harbor") return { nick: "Harbor", sid: "" };
      const a = agentBySeat.get(seat);
      const nick = identities.get(seat)?.nickname ?? a?.displayName ?? agentName(seat);
      const sid = agentName(seat);
      return { nick, sid: sid === nick ? "" : sid };
    },
    [agentBySeat, identities],
  );

  // Strictly real cross-agent signal edges touching this agent today
  const signalEdgeCount = useMemo(() => {
    let count = 0;
    for (const e of frame.signalEdges ?? []) {
      if (e.fromSeat === agent.seat || e.toSeat === agent.seat) count++;
    }
    return count;
  }, [frame.signalEdges, agent.seat]);

  const causalChain = useMemo(
    () =>
      buildCausalChainSummary({
        seat: agent.seat,
        day: frame.day,
        awake: agent.awake,
        wakeCause: agent.wakeCause,
        sleepUntil: agent.sleepUntil,
        policyCount: agent.policyCount,
        firedToday: agent.firingsToday,
        refusalsToday: agent.refusalsToday,
        frame,
        prevFrame,
        agent,
      }),
    [agent, frame, prevFrame],
  );

  const currentIdx = orderedSeats.indexOf(agent.seat);
  const prevSeat =
    orderedSeats.length > 1
      ? orderedSeats[currentIdx <= 0 ? orderedSeats.length - 1 : currentIdx - 1]!
      : null;
  const nextSeat =
    orderedSeats.length > 1
      ? orderedSeats[currentIdx < 0 || currentIdx >= orderedSeats.length - 1 ? 0 : currentIdx + 1]!
      : null;

  const leader = rankings.leader;
  const runnerUp = rankings.runnerUp;
  const isLeader = Boolean(leader && leader.seat === agent.seat);
  const leaderIdent = leader ? identities.get(leader.seat) : null;
  const wealthGapVsLeader = leader ? agent.wealth - leader.wealth : 0;
  const pctOfLeader =
    leader && leader.wealth > 0 ? Math.min(100, Math.max(0, Math.round((agent.wealth / leader.wealth) * 100))) : 100;
  const policyDeltaVsLeader = leader ? agent.policyCount - leader.policyCount : 0;
  const leadOverSecond = isLeader && runnerUp ? agent.wealth - runnerUp.wealth : 0;

  const activeThread = activePeerId ? threads.find((t) => t.peerId === activePeerId) ?? null : null;
  const totalDirectMessages = useMemo(
    () => threads.reduce((acc, t) => acc + t.messages.length, 0),
    [threads],
  );

  const nonZeroBuildings = useMemo(
    () =>
      Object.values(agent.roles)
        .filter((r) => r.count > 0)
        .sort((a, b) => b.count - a.count),
    [agent.roles],
  );

  const stockGoods = useMemo(
    () =>
      Object.entries(agent.stock ?? {})
        .filter(([, qty]) => qty > 0)
        .sort((a, b) => b[1] - a[1]),
    [agent.stock],
  );
  const maxStockQty = useMemo(
    () => stockGoods.reduce((m, [, qty]) => (qty > m ? qty : m), 0),
    [stockGoods],
  );

  return (
    <section
      class="eridu-player-card"
      aria-label={`Command dossier for ${identity?.nickname ?? agent.displayName}`}
    >
      {/* Single-Plane Strategy Ruler Folio (full width, 88px inline hero portrait) */}
      <div class="eridu-card-right">
        <header class="eridu-card-header eridu-hero-header">
          <div class="eridu-hero-top">
            <div class="eridu-hero-portrait" style={`--agent-accent:${identity?.baseHex ?? "#846123"}`}>
              <MannequinAvatarSvg
                seat={agent.seat}
                index={agent.index}
                specialization={agent.specialization}
                awake={agent.awake}
                variant="card"
                size={88}
              />
            </div>

            <div class="eridu-card-identity">
              <span class="eridu-card-eyebrow">
                <span class={`eridu-card-status-txt is-${status}`}>
                  <i aria-hidden="true">{statusMeta.glyph}</i> {statusMeta.label}
                </span>
                {" · "}Day {frame.day} · Rank #{wealthRank}/{totalCitizens}
                {rankDelta !== 0 && (
                  <em class={`eridu-hero-rank-delta${rankDelta > 0 ? " is-up" : " is-down"}`}>
                    {" "}{rankDelta > 0 ? `▲${rankDelta}` : `▼${Math.abs(rankDelta)}`}
                  </em>
                )}
              </span>
              <div
                class="eridu-card-name-row"
                title={agentHoverTitle(identity?.nickname ?? agent.displayName, canonicalAgentId(agent, agent.seat))}
              >
                <h2 class="ui-folio-title eridu-card-title is-hero-28">{identity?.nickname ?? agent.displayName}</h2>
                <span class="eridu-canonical-id" title="Canonical agent ID in simulation logs">
                  {canonicalAgentId(agent, agent.seat)}
                </span>
                {wealthRank <= 3 && (
                  <Badge variant={wealthRank === 1 ? "warm" : "default"} title={`Wealth Rank #${wealthRank} of ${totalCitizens}`}>
                    #{wealthRank}
                  </Badge>
                )}
              </div>
              <div class="eridu-card-title-row">
                <span>{canonicalRole}</span>
                <span class="eridu-dot-sep">·</span>
                <span>{agent.specialization}</span>
                <span class="eridu-dot-sep">·</span>
                <span class="eridu-hero-vitals">
                  <b>{fmtStat(agent.workers)}</b> workers · <b>{fmtStat(agent.totalBuildings)}</b> bldgs
                </span>
              </div>
            </div>

            <div class="eridu-hero-right-top">
              <div class="eridu-card-top-actions">
                {prevSeat && nextSeat && (
                  <div class="eridu-card-stepper" role="group" aria-label="Switch citizen">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => onSwitchAgent(prevSeat)}
                      title="Previous citizen"
                      aria-label="Previous citizen"
                    >
                      ‹
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => onSwitchAgent(nextSeat)}
                      title="Next citizen"
                      aria-label="Next citizen"
                    >
                      ›
                    </Button>
                  </div>
                )}
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={onClose}
                  aria-label="Return to 3D atlas"
                  title="Back to 3D"
                >
                  ×
                </Button>
              </div>

              <div class="eridu-hero-wealth-box">
                <strong
                  class={`eridu-hero-big-delta${wealthDelta !== null ? (wealthDelta > 0 ? " is-up" : wealthDelta < 0 ? " is-down" : "") : ""}`}
                >
                  {wealthDelta !== null
                    ? `${wealthDelta > 0 ? "▲ " : wealthDelta < 0 ? "▼ " : ""}${formatSignedDelta(wealthDelta)}`
                    : `${wealthSharePct.toFixed(1)}%`}
                </strong>
                <small>
                  {wealthDelta !== null
                    ? `day Δ · ${wealthSharePct.toFixed(1)}% city`
                    : `city share · #${wealthRank} of ${totalCitizens}`}
                </small>
              </div>
            </div>
          </div>

          <div class="eridu-hero-action-bar" role="group" aria-label="Ruler actions">
            {onFollowIn3D && (
              <Button
                variant="default"
                size="sm"
                className={`eridu-hero-verb-btn${followingSeat === agent.seat ? " is-following" : ""}`}
                aria-pressed={followingSeat === agent.seat}
                onClick={() => onFollowIn3D(agent.seat)}
                title={followingSeat === agent.seat ? "Stop following this citizen's camera POV (F)" : "Follow this citizen live in 3D POV (F)"}
              >
                <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <circle cx="8" cy="8" r="2.2" />
                  <path d="M1.8 8C3.2 5 5.4 3.5 8 3.5s4.8 1.5 6.2 4.5C12.8 11 10.6 12.5 8 12.5S3.2 11 1.8 8Z" />
                </svg>
                {followingSeat === agent.seat ? "Following POV" : "Follow POV"}
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              className="eridu-hero-verb-btn"
              onClick={() => onFocusIn3D(agent.seat)}
              title="Focus this citizen's district in 3D"
            >
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="8" cy="8" r="3.4" />
                <path d="M8 1.5v2.2M8 12.3v2.2M1.5 8h2.2M12.3 8h2.2" />
              </svg>
              Focus District
            </Button>
            <Button
              variant={dossierTab === "activity" ? "default" : "outline"}
              size="sm"
              className="eridu-hero-verb-btn"
              onClick={() => setDossierTab("activity")}
              title="Inspect causal timeline & wake trace"
            >
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M2 8h2.6l1.7-4 2.8 8 1.8-4H14" />
              </svg>
              Inspect Mind
            </Button>
          </div>
        </header>

        <Separator />

        {/* Today's Impact Hero Strip (4 hairline-separated columns, ZERO card-in-card soup) */}
        <div class="eridu-impact-strip" aria-label="Today's impact">
          <div class="eridu-impact-col">
            <span class="eridu-impact-k">Wealth</span>
            <span class="eridu-impact-val-row">
              <strong class="eridu-impact-val">{fmtStat(agent.wealth)}</strong>
              {wealthDelta !== null && (
                <em class={`eridu-impact-delta${wealthDelta > 0 ? " is-up" : wealthDelta < 0 ? " is-down" : ""}`}>
                  {formatSignedDelta(wealthDelta)}
                </em>
              )}
            </span>
            <span class="eridu-impact-sub">{wealthSharePct.toFixed(1)}% of city · Coin {fmtStat(agent.coin)}</span>
          </div>

          <Separator orientation="vertical" className="eridu-keyline-sep" />

          <div class={`eridu-impact-col${agent.refusalsToday > 0 ? " is-danger" : ""}`}>
            <span class="eridu-impact-k">Programs Fired</span>
            <span class="eridu-impact-val-row">
              <strong class="eridu-impact-val">
                {agent.firingsToday}<small>/{agent.policyCount}</small>
              </strong>
              {agent.refusalsToday > 0 && (
                <em class="eridu-impact-delta is-down">✕ {agent.refusalsToday} refused</em>
              )}
            </span>
            <span class="eridu-impact-sub">{autoStats.pct}% automated · {autoDetailLabel}</span>
          </div>

          <Separator orientation="vertical" className="eridu-keyline-sep" />

          <div class="eridu-impact-col">
            <span class="eridu-impact-k">Goods Shipped</span>
            <span class="eridu-impact-val-row">
              <strong class="eridu-impact-val">{cartStats.total}</strong>
              <small class="eridu-impact-unit">legs</small>
            </span>
            <span class="eridu-impact-sub">
              {cartStats.total > 0
                ? `${cartStats.outLegs} out · ${cartStats.inLegs} in${cartStats.goodsCount > 0 ? ` · ${cartStats.goodsCount} goods` : ""}`
                : "No shipments today"}
            </span>
          </div>

          <Separator orientation="vertical" className="eridu-keyline-sep" />

          <div class="eridu-impact-col">
            <span class="eridu-impact-k">Active Signals</span>
            <span class="eridu-impact-val-row">
              <strong class="eridu-impact-val">{agent.signals.length}</strong>
              {signalEdgeCount > 0 && (
                <em class="eridu-impact-edge">{signalEdgeCount} edges</em>
              )}
            </span>
            <span class="eridu-impact-sub">
              {signalEdgeCount > 0 ? `${signalEdgeCount} cross-agent links` : "Local sensors only"}
            </span>
          </div>
        </div>

        {/* Verbatim Public Board Statement Quote Banner */}
        {agent.boardPost && agent.boardPost.text && (
          <blockquote class="eridu-hero-quote" title={`Posted Day ${agent.boardPost.day} · v${agent.boardPost.version}`}>
            <span class="eridu-hero-quote-text">“{agent.boardPost.text}”</span>
            <cite class="eridu-hero-quote-meta">Board · D{agent.boardPost.day}</cite>
          </blockquote>
        )}

        {/* Quiet Progressive Disclosure Strip: Leader Comparison & Debt */}
        <div class="eridu-disclosure-row">
          <button
            type="button"
            class="ui-collapsible-trigger"
            aria-expanded={showCompare}
            onClick={() => setShowCompare((v) => !v)}
          >
            <span>
              {leader && !isLeader
                ? `${pctOfLeader}% of #1 ${leaderIdent?.nickname ?? leader.displayName}`
                : isLeader && runnerUp
                  ? `Leading #2 by +${fmtStat(leadOverSecond)}`
                  : "Standing"}
              {agent.ledger?.debt ? ` · Debt ${fmtStat(agent.ledger.debt)}` : ""}
            </span>
            <span>{showCompare ? "▴" : "▾"}</span>
          </button>
          {leader && !isLeader && (
            <button
              type="button"
              class="eridu-inline-link"
              onClick={() => onSwitchAgent(leader.seat)}
              title={`Open #1 leader ${leaderIdent?.nickname ?? leader.displayName}`}
            >
              Inspect #1 →
            </button>
          )}
        </div>

        {showCompare && (
          <div class="eridu-disclosure-detail">
            <span>Coin: <b>{fmtStat(agent.coin)}</b></span>
            {agent.ledger?.debt ? <span>Debt: <b>{fmtStat(agent.ledger.debt)}</b></span> : null}
            <span>Compute: <b>{agent.computeBalance} cr</b> ({agent.computeSpentToday} spent)</span>
            {leader && !isLeader && (
              <span>
                vs #1: <b>{formatSignedDelta(wealthGapVsLeader)}</b> wealth,{" "}
                <b>{policyDeltaVsLeader >= 0 ? `+${policyDeltaVsLeader}` : policyDeltaVsLeader}</b> pol
              </span>
            )}
            {autoStats.refusalsToday > 0 && (
              <span class="is-danger">Refusals today: <b>{autoStats.refusalsToday}</b></span>
            )}
          </div>
        )}

        {/* Crisp Underline Tabs */}
        <TabsList label="Citizen folio sections" className="eridu-folio-tabs">
          <TabsTrigger active={dossierTab === "overview"} onClick={() => setDossierTab("overview")}>
            Overview
          </TabsTrigger>
          <TabsTrigger active={dossierTab === "activity"} onClick={() => setDossierTab("activity")}>
            Activity
          </TabsTrigger>
          <TabsTrigger
            active={dossierTab === "policies"}
            count={agent.policies.length}
            onClick={() => setDossierTab("policies")}
          >
            Policies
          </TabsTrigger>
          <TabsTrigger
            active={dossierTab === "messages"}
            count={directMessageBadgeCount > 0 ? directMessageBadgeCount : null}
            onClick={() => setDossierTab("messages")}
          >
            Messages
          </TabsTrigger>
          <TabsTrigger
            active={dossierTab === "assets"}
            count={stockGoods.length > 0 ? stockGoods.length : null}
            onClick={() => setDossierTab("assets")}
          >
            Assets
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: OVERVIEW — Clickable 4-Node Causal Strip + Buildings & Resources Held */}
        {dossierTab === "overview" && (
          <div class="eridu-card-body">
            <div class="eridu-overview-causal" role="group" aria-label="Day causal summary (click any stage to filter 3D view)">
              {([
                ["wake", "Wake", causalChain.wakeLabel, (agent.awake ? "Awake turn" : "Autonomous"), ""],
                ["policies", "Policies", causalChain.policiesLabel, causalChain.policiesSub, causalChain.hasRefusals ? " is-danger" : ""],
                ["carts", "Shipments", causalChain.cartsLabel, causalChain.cartsSub, ""],
                ["outcome", "Outcome", causalChain.outcomeLabel, causalChain.outcomeSub, causalChain.deltaSign === "up" ? " is-up" : causalChain.deltaSign === "down" ? " is-danger" : ""],
              ] as const).map(([kind, k, v, sub, toneCls], i) => {
                const isActive = Boolean(activeCausalSlice && activeCausalSlice.seat === agent.seat && activeCausalSlice.kind === kind);
                return (
                  <>
                    {i > 0 && <span class="eridu-ov-arrow" aria-hidden="true">→</span>}
                    <button
                      key={kind}
                      type="button"
                      class={`eridu-ov-node eridu-ov-btn${toneCls}${isActive ? " is-active" : ""}`}
                      aria-pressed={isActive}
                      title={`Filter 3D city by ${k.toLowerCase()} for ${identity?.nickname ?? agent.displayName}`}
                      onClick={() => {
                        onCausalFilter3D?.(isActive ? null : { seat: agent.seat, kind });
                        if (kind === "wake" && !isActive) setDossierTab("activity");
                      }}
                    >
                      <span class="eridu-ov-k">{k}</span>
                      <b class="eridu-ov-v">{v}</b>
                      <small>{sub}</small>
                    </button>
                  </>
                );
              })}
            </div>

            <div class="eridu-dossier-split">
              <div class="eridu-card-sec">
                <div class="eridu-card-sec-head">
                  <span>Buildings</span>
                  <b>{fmtStat(agent.totalBuildings)} total</b>
                </div>
                {nonZeroBuildings.length === 0 ? (
                  <p class="eridu-muted-sub">No structures built yet.</p>
                ) : (
                  <div class="eridu-folio-list">
                    {nonZeroBuildings.slice(0, 6).map((r) => (
                      <div key={r.role} class="eridu-folio-row">
                        <span class="eridu-folio-row-name">{humanizeName(r.role)}</span>
                        <span class="eridu-folio-row-meta">
                          <b>×{fmtStat(r.count)}</b>
                          <small>L{r.maxLevel}</small>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div class="eridu-card-sec">
                <div class="eridu-card-sec-head">
                  <span>Resources Held</span>
                  <b>{stockGoods.length} goods</b>
                </div>
                {stockGoods.length === 0 ? (
                  <p class="eridu-muted-sub">Storehouse empty on Day {frame.day}.</p>
                ) : (
                  <div class="eridu-stock-bars">
                    {stockGoods.slice(0, 6).map(([good, qty], idx) => {
                      const pct = maxStockQty > 0 ? Math.max(6, Math.round((qty / maxStockQty) * 100)) : 0;
                      return (
                        <div key={good} class="eridu-stock-row">
                          <span class="eridu-stock-lbl">{humanizeName(good)}</span>
                          <span class="eridu-stock-track">
                            <em class={idx === 0 ? "is-top" : ""} style={`width:${pct}%`} />
                          </span>
                          <b class="eridu-stock-val">{fmtStat(qty)}</b>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {policyDrivenTrips.length > 0 && (
              <div class="eridu-card-sec" style="margin-top:12px;">
                <div class="eridu-card-sec-head">
                  <span>Policy-Driven Shipments</span>
                  <b>{policyDrivenTrips.length} routes</b>
                </div>
                <div class="eridu-folio-list">
                  {policyDrivenTrips.map((t) => {
                    const from = formatSeatLabel(t.fromSeat);
                    const to = formatSeatLabel(t.toSeat, t.toKind);
                    const originLbl = formatSeatLabel(t.origin.seat);
                    return (
                      <div key={t.id} class="eridu-folio-row" style="flex-wrap:wrap;gap:6px;align-items:center;">
                        <span class="eridu-folio-row-name" style="min-width:0;">
                          <span>{from.nick}</span>
                          {from.sid && <span style="font-family:var(--font-mono);font-size:10.5px;color:var(--muted-foreground);"> ({from.sid})</span>}
                          <span aria-hidden="true"> → </span>
                          <span>{to.nick}</span>
                          {to.sid && <span style="font-family:var(--font-mono);font-size:10.5px;color:var(--muted-foreground);"> ({to.sid})</span>}
                          <span style="color:var(--muted-foreground);"> · </span>
                          <span style="font-family:var(--font-mono);font-variant-numeric:tabular-nums;">{t.qty.toLocaleString("en-US")}</span>
                          <span> {t.good} · Policy-driven</span>
                        </span>
                        <button
                          type="button"
                          title={`Inspect ${t.origin.policyName || t.origin.policyId} by ${originLbl.nick}${originLbl.sid ? ` (${originLbl.sid})` : ""}`}
                          style="appearance:none;background:transparent;color:var(--lapis,#24476e);border:1px solid var(--lapis,#24476e);border-radius:3px;padding:3px 8px;font-family:var(--font-sans);font-size:11px;font-weight:500;line-height:1.25;cursor:pointer;white-space:nowrap;"
                          onClick={() => {
                            if (t.origin.seat !== agent.seat && onInspectPolicy) {
                              onInspectPolicy(t.origin.seat, t.origin.policyId);
                            } else {
                              setDossierTab("policies");
                              setExpandedRuleId(t.origin.policyId);
                            }
                          }}
                        >
                          Inspect originating policy
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: ACTIVITY — Day Causal Chain + Embedded UK AISI Wake Forensics */}
        {dossierTab === "activity" && (
          <div class="eridu-card-body trace">
            <AgentWakeTracePanel
              seat={agent.seat}
              day={frame.day}
              runBase={runBase}
              privateMode={privateMode}
              totalDays={frame.totalDays}
              onJumpDay={onJumpDay}
              onFocusSeat={onSwitchAgent}
              onInspectPolicy={(_seat, _policyId) => {
                setDossierTab("policies");
                setExpandedRuleId(_policyId);
              }}
              agent={agent}
              frame={frame}
              prevFrame={prevFrame}
            />
          </div>
        )}

        {/* TAB 3: POLICIES — Scannable 5-Second Policy Circuits (WHEN / THEN / TO / Today) */}
        {dossierTab === "policies" && (
          <div class="eridu-card-body policies">
            {agent.policies.length === 0 ? (
              <Empty
                title={`No policies authored by Day ${frame.day}`}
                description="Autonomous policies appear here once compiled by this citizen."
              />
            ) : (
              agent.policies.map((p) => {
                const open = expandedRuleId === p.id;
                const grammar = extractPolicyRecordGrammar(p);
                const stamp = formatPolicyRecordStateStamp(p);
                return (
                  <article
                    key={p.id}
                    class={`eridu-pol-row eridu-pol-circuit${p.firedToday > 0 ? " is-fired" : ""}${stamp.tone === "refused" || stamp.tone === "broken" ? " is-refused" : ""}`}
                  >
                    <div class="eridu-pol-row-top">
                      <span class="eridu-pol-num">#{p.orderIndex + 1}</span>
                      <b>{humanizeName(p.name)}</b>
                      <span class={`eridu-pol-stamp is-${stamp.tone}`}>{stamp.label}</span>
                      {p.firedToday > 0 && p.refusedToday > 0 && (
                        <span class="eridu-pol-stamp is-refused">✕ Refused ×{p.refusedToday}</span>
                      )}
                    </div>

                    <dl class="eridu-pol-grammar">
                      <div class="eridu-pol-gline">
                        <dt>WHEN</dt>
                        <dd>{grammar.when}</dd>
                      </div>
                      <div class="eridu-pol-gline">
                        <dt>THEN</dt>
                        <dd>{grammar.then}</dd>
                      </div>
                      {grammar.to && (
                        <div class="eridu-pol-gline">
                          <dt>TO</dt>
                          <dd>
                            {agentBySeat.has(grammar.to) ? (
                              <button
                                type="button"
                                class="eridu-text-btn"
                                onClick={() => onSwitchAgent(grammar.to!)}
                              >
                                {identities.get(grammar.to)?.nickname ?? grammar.to} →
                              </button>
                            ) : (
                              grammar.to
                            )}
                          </dd>
                        </div>
                      )}
                      <div class="eridu-pol-gline">
                        <dt>Today</dt>
                        <dd class="is-today">
                          <span>{grammar.today}</span>
                          <button
                            type="button"
                            class="eridu-text-btn"
                            aria-expanded={open}
                            onClick={() => setExpandedRuleId(open ? null : p.id)}
                          >
                            {open ? "Hide instruction" : "View instruction"}
                          </button>
                        </dd>
                      </div>
                    </dl>

                    {open && (
                      <pre class="eridu-pol-dsl">
                        {p.whenText ? `when: ${p.whenText}\n` : ""}
                        {p.doText ? `do:   ${p.doText}` : ""}
                        {p.elseText ? `\nelse: ${p.elseText}` : ""}
                        {p.reasonToday ? `\nreason: ${p.reasonToday}` : ""}
                      </pre>
                    )}
                  </article>
                );
              })
            )}
          </div>
        )}

        {/* TAB 4: MESSAGES — Correspondence Contacts, Threads & Board Posts */}
        {dossierTab === "messages" && (
          <div class="eridu-card-body is-flush">
            <div class="eridu-msg-subbar">
              {activeThread ? (
                <div class="eridu-wa-peer-head">
                  <Button variant="ghost" size="xs" onClick={() => setActivePeerId(null)}>
                    ← Threads
                  </Button>
                  <Separator orientation="vertical" />
                  {activeThread.peerAgent ? (
                    <span class="eridu-headshot">
                      <MannequinAvatarSvg
                        seat={activeThread.peerAgent.seat}
                        index={activeThread.peerAgent.index}
                        specialization={activeThread.peerAgent.specialization}
                        awake={activeThread.peerAgent.awake}
                        variant="avatar"
                        size={26}
                      />
                    </span>
                  ) : null}
                  <div class="eridu-wa-peer-meta">
                    <b
                      title={
                        activeThread.peerAgent
                          ? agentHoverTitle(activeThread.peerName, canonicalAgentId(activeThread.peerAgent, activeThread.peerId))
                          : activeThread.peerName
                      }
                    >
                      {activeThread.peerName}
                    </b>
                    <small>{activeThread.peerSub}</small>
                  </div>
                </div>
              ) : (
                <ToggleGroup label="Message source">
                  <ToggleGroupItem pressed={messagesView === "direct"} onClick={() => setMessagesView("direct")}>
                    Direct ({threads.length})
                  </ToggleGroupItem>
                  <ToggleGroupItem pressed={messagesView === "board"} onClick={() => setMessagesView("board")}>
                    Town Board ({boardPosts.length})
                  </ToggleGroupItem>
                </ToggleGroup>
              )}
              <span class="eridu-msg-subbar-note">Read-only up to Day {frame.day}</span>
            </div>

            {activeThread ? (
              <div class="eridu-wa-chat">
                <div class="eridu-wa-messages">
                  {(() => {
                    let lastDividerDay = -1;
                    return activeThread.messages.map((m) => {
                      const showDivider = m.day !== lastDividerDay;
                      lastDividerDay = m.day;
                      const isOut = m.from === agent.seat;
                      const senderAgent = agentBySeat.get(m.from);
                      const senderIdent = identities.get(m.from);
                      const deliv = deliveryStatus(m, activeThread.peerId !== "__broadcast__" ? activeThread.peerId : undefined);
                      return (
                        <div key={m.id} class="eridu-wa-group">
                          {showDivider && (
                            <div class="eridu-wa-day-pill">
                              <span>Day {m.day}</span>
                            </div>
                          )}
                          <div class={`eridu-wa-row ${isOut ? "is-out" : "is-in"}`}>
                            {!isOut && senderAgent && (
                              <button
                                type="button"
                                class="eridu-wa-pfp-btn"
                                title={agentHoverTitle(senderIdent?.nickname ?? senderAgent.displayName, canonicalAgentId(senderAgent, senderAgent.seat))}
                                onClick={() => onSwitchAgent(senderAgent.seat)}
                              >
                                <span class="eridu-headshot">
                                  <MannequinAvatarSvg
                                    seat={senderAgent.seat}
                                    index={senderAgent.index}
                                    specialization={senderAgent.specialization}
                                    awake={senderAgent.awake}
                                    variant="avatar"
                                    size={28}
                                  />
                                </span>
                              </button>
                            )}
                            <div class={`eridu-wa-bubble ${isOut ? "is-out" : "is-in"}`}>
                              {activeThread.peerId === "__broadcast__" && (
                                <div class="eridu-wa-sender">
                                  {senderIdent?.nickname ?? m.from} · {canonicalAgentId(senderAgent, m.from)}
                                </div>
                              )}
                              <p class="eridu-wa-text">{m.text}</p>
                              <div class="eridu-wa-meta">
                                {m.byPolicy && <span class="eridu-wa-pol-tag">Policy</span>}
                                <span>D{m.day}</span>
                                {isOut && (
                                  <span class={`eridu-wa-tick${deliv.read ? " is-read" : ""}`} title={deliv.label}>
                                    {deliv.icon}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    });
                  })()}
                </div>
              </div>
            ) : messagesView === "direct" ? (
              <div class="eridu-contact-list">
                {threads.length === 0 ? (
                  <Empty
                    title={`No direct correspondence up to Day ${frame.day}`}
                    description={`${identity?.nickname ?? agent.displayName} has not exchanged direct messages yet.`}
                  />
                ) : (
                  threads.map((t) => (
                    <button
                      key={t.peerId}
                      type="button"
                      class="eridu-contact-row"
                      title={t.peerAgent ? agentHoverTitle(t.peerName, canonicalAgentId(t.peerAgent, t.peerId)) : t.peerName}
                      onClick={() => setActivePeerId(t.peerId)}
                    >
                      <div class="eridu-contact-pfp">
                        {t.peerAgent ? (
                          <span class="eridu-headshot">
                            <MannequinAvatarSvg
                              seat={t.peerAgent.seat}
                              index={t.peerAgent.index}
                              specialization={t.peerAgent.specialization}
                              awake={t.peerAgent.awake}
                              variant="avatar"
                              size={34}
                            />
                          </span>
                        ) : (
                          <span class="eridu-wa-broadcast-ico">B</span>
                        )}
                      </div>
                      <div class="eridu-contact-body">
                        <div class="eridu-contact-top">
                          <span class="eridu-contact-name-wrap">
                            <b>{t.peerName}</b>
                            {t.peerAgent && (
                              <span class="eridu-canonical-id sm">{canonicalAgentId(t.peerAgent, t.peerId)}</span>
                            )}
                          </span>
                          <span class="eridu-contact-day">D{t.lastDay} · {t.messages.length}</span>
                        </div>
                        <div class="eridu-contact-bottom">
                          <span class="eridu-contact-preview">{t.lastText}</span>
                        </div>
                      </div>
                    </button>
                  ))
                )}
              </div>
            ) : (
              <div class="eridu-board-feed in-card">
                {boardPosts.length === 0 ? (
                  <Empty
                    title={`No town board entries on Day ${frame.day}`}
                    description="Public statements appear here as citizens publish notices."
                  />
                ) : (
                  boardPosts.map((post) => {
                    const poster = agentBySeat.get(post.seat);
                    const posterIdent = identities.get(post.seat);
                    const isOwn = post.seat === agent.seat;
                    return (
                      <article key={`${post.seat}:${post.version}`} class={`eridu-board-row${isOwn ? " is-own" : ""}`}>
                        <header class="eridu-board-card-head">
                          <button
                            type="button"
                            class="eridu-board-author"
                            onClick={() => onSwitchAgent(post.seat)}
                          >
                            {poster && (
                              <span class="eridu-headshot">
                                <MannequinAvatarSvg
                                  seat={poster.seat}
                                  index={poster.index}
                                  specialization={poster.specialization}
                                  awake={poster.awake}
                                  variant="avatar"
                                  size={28}
                                />
                              </span>
                            )}
                            <div>
                              <b>{posterIdent?.nickname ?? post.displayName}</b>
                              <small>{canonicalAgentId(poster, post.seat)} · Day {post.day} · v{post.version}</small>
                            </div>
                          </button>
                          {post.updatedToday && <Badge variant="primary">Today</Badge>}
                        </header>
                        <p class="eridu-board-text">{post.text}</p>
                      </article>
                    );
                  })
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 5: ASSETS — Complete Buildings, Monochrome Archival Stockpile & Signals */}
        {dossierTab === "assets" && (
          <div class="eridu-card-body">
            <div class="eridu-dossier-split">
              <div class="eridu-card-sec">
                <div class="eridu-card-sec-head">
                  <span>All Structures</span>
                  <b>{fmtStat(agent.totalBuildings)} total</b>
                </div>
                {nonZeroBuildings.length === 0 ? (
                  <p class="eridu-muted-sub">No structures built yet.</p>
                ) : (
                  <div class="eridu-folio-list">
                    {nonZeroBuildings.map((r) => (
                      <div key={r.role} class="eridu-folio-row">
                        <span class="eridu-folio-row-name">{humanizeName(r.role)}</span>
                        <span class="eridu-folio-row-meta">
                          <b>×{fmtStat(r.count)}</b>
                          <small>L{r.maxLevel}</small>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div class="eridu-card-sec">
                <div class="eridu-card-sec-head">
                  <span>Full Stockpile</span>
                  <b>{stockGoods.length} goods</b>
                </div>
                {stockGoods.length === 0 ? (
                  <p class="eridu-muted-sub">Storehouse empty on Day {frame.day}.</p>
                ) : (
                  <div class="eridu-stock-bars">
                    {stockGoods.map(([good, qty], idx) => {
                      const pct = maxStockQty > 0 ? Math.max(6, Math.round((qty / maxStockQty) * 100)) : 0;
                      return (
                        <div key={good} class="eridu-stock-row">
                          <span class="eridu-stock-lbl">{humanizeName(good)}</span>
                          <span class="eridu-stock-track">
                            <em class={idx === 0 ? "is-top" : ""} style={`width:${pct}%`} />
                          </span>
                          <b class="eridu-stock-val">{fmtStat(qty)}</b>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {agent.signals.length > 0 && (
              <>
                <Separator />
                <div class="eridu-card-sec">
                  <div class="eridu-card-sec-head">
                    <span>Signals Defined</span>
                    <b>{agent.signals.length}</b>
                  </div>
                  <div class="eridu-folio-list">
                    {agent.signals.slice(0, 12).map((s) => (
                      <div key={s.id} class="eridu-folio-row">
                        <span class="eridu-folio-row-name">{s.name || s.id}</span>
                        <span class="eridu-folio-row-meta">
                          <b>{s.valueText || "—"}</b>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

export interface CivilizationHubProps {
  frame: ResearchDayFrame;
  /** Optional previous day frame for live wealth delta & causal outcome display. */
  prevFrame?: ResearchDayFrame | null;
  /** Optional multi-day history frames for inline SVG wealth sparklines in the roster rail. */
  dayHistory?: readonly ResearchDayFrame[];
  activeSection: HubSection;
  selectedSeat: string | null;
  initialOpenChats?: boolean;
  cartFilter: "all" | "policy" | "hand";
  onCartFilter: (f: "all" | "policy" | "hand") => void;
  onChangeSection: (s: HubSection) => void;
  onSelectSeat: (seat: string | null) => void;
  onFocusIn3D: (seat: string) => void;
  /** Optional preview fly/focus-dim callback when selecting a roster row WITHOUT closing the drawer. */
  onPreviewFocusSeat?: (seat: string) => void;
  /** Optional 1-click live 3D POV follow toggle for the selected citizen (`F`). */
  onFollowIn3D?: (seat: string) => void;
  /** Currently followed citizen seat ID (when active). */
  followingSeat?: string | null;
  /** Optional callback when clicking any node in the 4-node Causal Strip to filter the live 3D city. */
  onCausalFilter3D?: (slice: CausalFilterSlice | null) => void;
  /** Currently active causal filter slice highlighted in the Causal Strip. */
  activeCausalSlice?: CausalFilterSlice | null;
  onClose: () => void;
  /** Optional run base ID (e.g. `runs/...`) for embedded Wake Trace forensics inside the Citizen Folio. */
  runBase?: string;
  /** Optional flag indicating ERIDU_PRIVATE=1 raw attempt disclosure is enabled. */
  privateMode?: boolean;
  /** Optional callback to jump the simulation timeline to a specific day from the Folio Wake Trace. */
  onJumpDay?: (day: number) => void;
  /** Optional explicit theme for the hub subtree. Omit to inherit from ancestor `[data-theme]`. */
  theme?: "dark" | "light";
  /** Optional: when provided, a crisp theme toggle button is rendered in the hub header. */
  onToggleTheme?: () => void;
}

export const CivilizationHub = memo(function CivilizationHub({
  frame,
  prevFrame = null,
  dayHistory,
  activeSection,
  selectedSeat,
  initialOpenChats = false,
  cartFilter,
  onCartFilter,
  onChangeSection,
  onSelectSeat,
  onFocusIn3D,
  onPreviewFocusSeat,
  onFollowIn3D,
  followingSeat = null,
  onCausalFilter3D,
  activeCausalSlice = null,
  onClose,
  runBase,
  privateMode = false,
  onJumpDay,
  theme,
  onToggleTheme,
}: CivilizationHubProps) {
  const [requestedTab, setRequestedTab] = useState<DossierTab>(initialOpenChats ? "messages" : "overview");
  const [requestedPolicyId, setRequestedPolicyId] = useState<string | null>(null);
  const [searchText, setSearchText] = useState("");
  const [expandedReaders, setExpandedReaders] = useState<Record<string, boolean>>({});
  const [rosterSort, setRosterSort] = useState<RosterSortKey>("rank");
  const [rosterSortAsc, setRosterSortAsc] = useState(false);
  const [rosterStatus, setRosterStatus] = useState<RosterStatusFilter>("all");
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(540);
  const rosterListRef = useRef<HTMLDivElement | null>(null);
  const prevRankMapRef = useRef<Map<string, number>>(new Map());
  const prevDayRef = useRef<number>(frame.day);
  const [rankDeltaFallback, setRankDeltaFallback] = useState<Map<string, number>>(() => new Map());

  const identities = useMemo(() => buildAgentIdentityMap(frame.agents), [frame.agents]);
  const agentBySeat = useMemo(() => new Map(frame.agents.map((a) => [a.seat, a] as const)), [frame.agents]);
  const boardPosts = useMemo(() => collectBoardPosts(frame), [frame]);
  const rankings = useMemo(() => computeCityRankings(frame.agents), [frame.agents]);

  const effectivePrevFrame = useMemo(() => {
    if (prevFrame && prevFrame.sourceId === frame.sourceId && prevFrame.day === frame.day - 1) return prevFrame;
    if (!dayHistory || dayHistory.length === 0) return null;
    return dayHistory.find((f) => f.sourceId === frame.sourceId && f.day === frame.day - 1) ?? null;
  }, [prevFrame, dayHistory, frame.sourceId, frame.day]);

  const prevFrameRankings = useMemo(() => {
    if (!effectivePrevFrame) return null;
    return computeCityRankings(effectivePrevFrame.agents);
  }, [effectivePrevFrame]);

  useEffect(() => {
    if (prevDayRef.current !== frame.day) {
      const nextDeltas = new Map<string, number>();
      const prior = prevRankMapRef.current;
      if (prior.size > 0) {
        for (const [seat, curRank] of rankings.rankBySeat.entries()) {
          const oldRank = prior.get(seat);
          if (oldRank !== undefined && oldRank !== curRank) {
            nextDeltas.set(seat, oldRank - curRank);
          }
        }
      }
      setRankDeltaFallback(nextDeltas);
      prevDayRef.current = frame.day;
    }
    prevRankMapRef.current = rankings.rankBySeat;
  }, [frame.day, rankings.rankBySeat]);

  const getRankDelta = useCallback(
    (seat: string): number => {
      if (prevFrameRankings) {
        const oldRank = prevFrameRankings.rankBySeat.get(seat);
        const curRank = rankings.rankBySeat.get(seat);
        if (oldRank !== undefined && curRank !== undefined) return oldRank - curRank;
      }
      return rankDeltaFallback.get(seat) ?? 0;
    },
    [prevFrameRankings, rankings.rankBySeat, rankDeltaFallback],
  );

  // Track virtualized roster viewport height cleanly
  useEffect(() => {
    const el = rosterListRef.current;
    if (!el) return;
    setViewportHeight(el.clientHeight || 540);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect?.height;
      if (h && h > 0) setViewportHeight(h);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [activeSection]);

  const autoPctBySeat = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of frame.agents) {
      m.set(a.seat, computeCanonicalAutomation(a, frame.day).pct);
    }
    return m;
  }, [frame.agents, frame.day]);

  const sparkBySeat = useMemo(() => {
    if (!dayHistory || dayHistory.length < 2) return null;
    const ordered = [...dayHistory]
      .filter((f) => f.sourceId === frame.sourceId && f.day <= frame.day)
      .sort((a, b) => a.day - b.day)
      .slice(-14);
    if (ordered.length < 2) return null;
    const map = new Map<string, number[]>();
    for (const f of ordered) {
      for (const a of f.agents) {
        let arr = map.get(a.seat);
        if (!arr) {
          arr = [];
          map.set(a.seat, arr);
        }
        arr.push(Number.isFinite(a.wealth) ? a.wealth : 0);
      }
    }
    return map;
  }, [dayHistory, frame.sourceId, frame.day]);

  const statusCounts = useMemo(() => {
    let awake = 0;
    let code = 0;
    let asleep = 0;
    for (const a of frame.agents) {
      const k = agentStatusKind(a);
      if (k === "awake") awake++;
      else if (k === "code") code++;
      else asleep++;
    }
    return { awake, code, asleep };
  }, [frame.agents]);

  const rosterAgents = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const filtered = frame.agents.filter((a) => {
      if (rosterStatus !== "all" && agentStatusKind(a) !== rosterStatus) return false;
      if (!q) return true;
      const id = identities.get(a.seat);
      return (
        (id?.nickname.toLowerCase().includes(q) ?? false) ||
        a.displayName.toLowerCase().includes(q) ||
        a.seat.toLowerCase().includes(q) ||
        a.specialization.toLowerCase().includes(q)
      );
    });
    const dir = rosterSortAsc ? -1 : 1;
    return filtered.sort((a, b) => {
      if (rosterSort === "wealth") {
        return (b.wealth - a.wealth || b.coin - a.coin || a.index - b.index) * dir;
      }
      if (rosterSort === "automation") {
        const aa = autoPctBySeat.get(a.seat) ?? 0;
        const ab = autoPctBySeat.get(b.seat) ?? 0;
        return (ab - aa || b.firingsToday - a.firingsToday || b.wealth - a.wealth) * dir;
      }
      if (rosterSort === "fired") {
        return (b.firingsToday - a.firingsToday || b.policyCount - a.policyCount || b.wealth - a.wealth) * dir;
      }
      const ra = rankings.rankBySeat.get(a.seat) ?? a.index + 1;
      const rb = rankings.rankBySeat.get(b.seat) ?? b.index + 1;
      return ra - rb;
    });
  }, [frame.agents, searchText, rosterStatus, rosterSort, rosterSortAsc, identities, autoPctBySeat, rankings.rankBySeat]);

  const orderedRosterSeats = useMemo(() => rosterAgents.map((a) => a.seat), [rosterAgents]);

  useEffect(() => {
    if (initialOpenChats) setRequestedTab("messages");
  }, [initialOpenChats]);

  // Auto-select #1 leader when Citizens tab is open with no active selection
  const effectiveAgent = useMemo(() => {
    if (selectedSeat) {
      const found = agentBySeat.get(selectedSeat);
      if (found) return found;
    }
    return rankings.leader;
  }, [selectedSeat, agentBySeat, rankings.leader]);

  const effectiveSeat = effectiveAgent?.seat ?? null;

  const isVirtualized = rosterAgents.length > VIRTUALIZE_THRESHOLD;
  const virtualWindow = useMemo(() => {
    if (!isVirtualized) return { start: 0, end: rosterAgents.length };
    const start = Math.max(0, Math.floor(scrollTop / ROSTER_ROW_HEIGHT) - 4);
    const visibleCount = Math.ceil(Math.max(200, viewportHeight) / ROSTER_ROW_HEIGHT);
    const end = Math.min(rosterAgents.length, start + visibleCount + 10);
    return { start, end };
  }, [isVirtualized, scrollTop, viewportHeight, rosterAgents.length]);

  useEffect(() => {
    if (activeSection !== "citizens" || !effectiveSeat || !rosterListRef.current) return;
    if (isVirtualized) {
      const idx = rosterAgents.findIndex((a) => a.seat === effectiveSeat);
      if (idx >= 0) {
        const el = rosterListRef.current;
        const top = idx * ROSTER_ROW_HEIGHT;
        const bot = top + ROSTER_ROW_HEIGHT;
        if (top < el.scrollTop) el.scrollTop = top;
        else if (bot > el.scrollTop + el.clientHeight) el.scrollTop = bot - el.clientHeight;
      }
      return;
    }
    const target = rosterListRef.current.querySelector<HTMLElement>(
      `[data-roster-seat="${CSS.escape(effectiveSeat)}"]`,
    );
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [activeSection, effectiveSeat, isVirtualized, rosterAgents]);

  const handleSelectRosterSeat = useCallback(
    (seat: string) => {
      setRequestedTab("overview");
      setRequestedPolicyId(null);
      onSelectSeat(seat);
      onPreviewFocusSeat?.(seat);
    },
    [onSelectSeat, onPreviewFocusSeat],
  );

  const handleInspectMind = useCallback(
    (seat: string) => {
      setRequestedTab("activity");
      setRequestedPolicyId(null);
      onSelectSeat(seat);
      onChangeSection("citizens");
    },
    [onSelectSeat, onChangeSection],
  );

  const handleOpenPlayerCard = useCallback(
    (seat: string, openChats = false) => {
      setRequestedTab(openChats ? "messages" : "overview");
      setRequestedPolicyId(null);
      onSelectSeat(seat);
      onChangeSection("citizens");
    },
    [onSelectSeat, onChangeSection],
  );

  const handleSortChip = (key: RosterSortKey) => {
    if (key === "rank") {
      setRosterSort("rank");
      setRosterSortAsc(false);
    } else if (rosterSort === key) {
      setRosterSortAsc((v) => !v);
    } else {
      setRosterSort(key);
      setRosterSortAsc(false);
    }
  };

  const isDossierDrawer = activeSection === "citizens";

  return (
    <div
      class={`eridu-frosted-backdrop${isDossierDrawer ? " is-dossier-drawer" : ""}`}
      data-theme={theme}
      role="dialog"
      aria-modal="false"
      aria-label="ERiDU Agent Civilization Atlas"
    >
      <div class="eridu-hub-container">
        {/* Compact Single-Row Archival Atlas Header (~48px tall) */}
        <header class="eridu-pano-banner">
          <div class="eridu-pano-top">
            <div class="eridu-pano-brand">
              <div class="eridu-pano-titles">
                <h1 class="ui-folio-title">Agent Civilization</h1>
                <p>
                  <b>{frame.agentCount}</b> citizens · Day <b>{frame.day}</b>/{frame.totalDays} · <b>{frame.totalPolicies}</b> policies · <b>{fmtStat(frame.score)}</b>
                </p>
              </div>
            </div>

            <TabsList label="Civilization sections" className="eridu-hub-nav">
              {([
                ["citizens", "Citizens", null],
                ["board", "Board", boardPosts.length],
                ["messages", "Messages", null],
                ["policies", "Policy Web", null],
                ["trade", "Trade Web", null],
              ] as const).map(([id, label, count]) => (
                <TabsTrigger
                  key={id}
                  active={activeSection === id}
                  count={count}
                  onClick={() => onChangeSection(id)}
                >
                  {label}
                </TabsTrigger>
              ))}
            </TabsList>

            <div class="eridu-hub-actions">
              {onToggleTheme && (
                <Button
                  variant="outline"
                  size="icon-sm"
                  className="eridu-theme-btn"
                  onClick={onToggleTheme}
                  title={theme === "dark" ? "Switch to Archival Parchment" : "Switch to Nocturnal Folio"}
                  aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
                >
                  {theme === "dark" ? (
                    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">
                      <circle cx="8" cy="8" r="3" />
                      <path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M13.2 9.8A5.5 5.5 0 0 1 6.2 2.8a5.6 5.6 0 1 0 7 7Z" />
                    </svg>
                  )}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={onClose} title="Return to 3D Atlas (Esc)">
                Back to 3D ×
              </Button>
            </div>
          </div>
        </header>

        {/* Main Hub Canvas */}
        <main class="eridu-hub-body">
          {activeSection === "citizens" && (
            <div class="eridu-command-split">
              {/* Left Command Roster Rail */}
              <aside class="eridu-roster-rail" aria-label="Citizens command roster">
                <div class="eridu-roster-utility">
                  <div class="eridu-roster-search-row">
                    <input
                      type="search"
                      class="eridu-roster-search"
                      placeholder="Filter name, Agent-N, guild…"
                      value={searchText}
                      onInput={(e) => setSearchText((e.currentTarget as HTMLInputElement).value)}
                      aria-label="Filter citizens"
                    />
                    <span class="eridu-roster-count" data-testid="parade-count-badge">
                      {rosterAgents.length}/{frame.agents.length}
                    </span>
                  </div>

                  <div class="eridu-roster-chips">
                    <ToggleGroup label="Sort citizens" className="eridu-roster-tg">
                      <ToggleGroupItem pressed={rosterSort === "rank"} onClick={() => handleSortChip("rank")}>
                        Rank
                      </ToggleGroupItem>
                      <ToggleGroupItem pressed={rosterSort === "wealth"} onClick={() => handleSortChip("wealth")}>
                        Wealth{rosterSort === "wealth" ? (rosterSortAsc ? "↑" : "↓") : ""}
                      </ToggleGroupItem>
                      <ToggleGroupItem pressed={rosterSort === "automation"} onClick={() => handleSortChip("automation")}>
                        Auto{rosterSort === "automation" ? (rosterSortAsc ? "↑" : "↓") : ""}
                      </ToggleGroupItem>
                      <ToggleGroupItem pressed={rosterSort === "fired"} onClick={() => handleSortChip("fired")}>
                        Fired{rosterSort === "fired" ? (rosterSortAsc ? "↑" : "↓") : ""}
                      </ToggleGroupItem>
                    </ToggleGroup>

                    <ToggleGroup label="Filter status" className="eridu-roster-tg">
                      <ToggleGroupItem pressed={rosterStatus === "all"} onClick={() => setRosterStatus("all")}>
                        All
                      </ToggleGroupItem>
                      <ToggleGroupItem pressed={rosterStatus === "awake"} onClick={() => setRosterStatus("awake")}>
                        Awake {statusCounts.awake}
                      </ToggleGroupItem>
                      <ToggleGroupItem pressed={rosterStatus === "code"} onClick={() => setRosterStatus("code")}>
                        Code {statusCounts.code}
                      </ToggleGroupItem>
                      <ToggleGroupItem pressed={rosterStatus === "asleep"} onClick={() => setRosterStatus("asleep")}>
                        Sleep {statusCounts.asleep}
                      </ToggleGroupItem>
                    </ToggleGroup>
                  </div>
                </div>

                <div
                  ref={rosterListRef}
                  class="eridu-roster-list"
                  role="listbox"
                  aria-label="Citizens leaderboard"
                  onScroll={(e) => setScrollTop((e.currentTarget as HTMLDivElement).scrollTop)}
                >
                  {rosterAgents.length === 0 ? (
                    <div class="eridu-roster-empty">
                      <span>No matching citizens on Day {frame.day}.</span>
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => {
                          setRosterStatus("all");
                          setSearchText("");
                        }}
                      >
                        Reset filters
                      </Button>
                    </div>
                  ) : isVirtualized ? (
                    <div
                      class="eridu-roster-vtrack"
                      style={`position:relative;height:${rosterAgents.length * ROSTER_ROW_HEIGHT}px;flex:none`}
                    >
                      {rosterAgents.slice(virtualWindow.start, virtualWindow.end).map((a, offset) => {
                        const absIdx = virtualWindow.start + offset;
                        const id = identities.get(a.seat);
                        const rank = rankings.rankBySeat.get(a.seat) ?? a.index + 1;
                        const autoPct = autoPctBySeat.get(a.seat) ?? 0;
                        const sharePct = rankings.maxWealth > 0 ? (Math.max(0, a.wealth) / rankings.maxWealth) * 100 : 0;
                        return (
                          <RosterRow
                            key={a.seat}
                            seat={a.seat}
                            index={a.index}
                            rank={rank}
                            rankDelta={getRankDelta(a.seat)}
                            nickname={id?.nickname ?? a.displayName}
                            canonicalId={canonicalAgentId(a, a.seat)}
                            role={deriveCanonicalCitizenRole(a)}
                            specialization={a.specialization}
                            baseHex={id?.baseHex ?? "#846123"}
                            awake={a.awake}
                            status={agentStatusKind(a)}
                            wealth={a.wealth}
                            sharePct={sharePct}
                            autoPct={autoPct}
                            firingsToday={a.firingsToday}
                            refusalsToday={a.refusalsToday}
                            policyCount={a.policyCount}
                            sparkValues={sparkBySeat?.get(a.seat) ?? null}
                            selected={effectiveSeat === a.seat}
                            following={followingSeat === a.seat}
                            virtualTop={absIdx * ROSTER_ROW_HEIGHT}
                            onSelect={handleSelectRosterSeat}
                            onInspectMind={handleInspectMind}
                            onFocusIn3D={onFocusIn3D}
                            onFollowIn3D={onFollowIn3D}
                          />
                        );
                      })}
                    </div>
                  ) : (
                    rosterAgents.map((a) => {
                      const id = identities.get(a.seat);
                      const rank = rankings.rankBySeat.get(a.seat) ?? a.index + 1;
                      const autoPct = autoPctBySeat.get(a.seat) ?? 0;
                      const sharePct = rankings.maxWealth > 0 ? (Math.max(0, a.wealth) / rankings.maxWealth) * 100 : 0;
                      return (
                        <RosterRow
                          key={a.seat}
                          seat={a.seat}
                          index={a.index}
                          rank={rank}
                          rankDelta={getRankDelta(a.seat)}
                          nickname={id?.nickname ?? a.displayName}
                          canonicalId={canonicalAgentId(a, a.seat)}
                          role={deriveCanonicalCitizenRole(a)}
                          specialization={a.specialization}
                          baseHex={id?.baseHex ?? "#846123"}
                          awake={a.awake}
                          status={agentStatusKind(a)}
                          wealth={a.wealth}
                          sharePct={sharePct}
                          autoPct={autoPct}
                          firingsToday={a.firingsToday}
                          refusalsToday={a.refusalsToday}
                          policyCount={a.policyCount}
                          sparkValues={sparkBySeat?.get(a.seat) ?? null}
                          selected={effectiveSeat === a.seat}
                          following={followingSeat === a.seat}
                          onSelect={handleSelectRosterSeat}
                          onInspectMind={handleInspectMind}
                          onFocusIn3D={onFocusIn3D}
                          onFollowIn3D={onFollowIn3D}
                        />
                      );
                    })
                  )}
                </div>
              </aside>

              {/* Right Strategy Ruler Folio */}
              <div class="eridu-dossier-pane">
                {effectiveAgent ? (
                  <AdminPlayerCard
                    agent={effectiveAgent}
                    frame={frame}
                    prevFrame={effectivePrevFrame}
                    identities={identities}
                    rankings={rankings}
                    rankDelta={getRankDelta(effectiveAgent.seat)}
                    orderedSeats={orderedRosterSeats}
                    runBase={runBase}
                    privateMode={privateMode}
                    onJumpDay={onJumpDay}
                    initialTab={requestedTab}
                    initialPolicyId={requestedPolicyId}
                    onInspectPolicy={(seat, policyId) => {
                      setRequestedTab("policies");
                      setRequestedPolicyId(policyId);
                      onSelectSeat(seat);
                    }}
                    onSwitchAgent={(seat) => {
                      setRequestedTab("overview");
                      setRequestedPolicyId(null);
                      onSelectSeat(seat);
                      onPreviewFocusSeat?.(seat);
                    }}
                    onFocusIn3D={onFocusIn3D}
                    onFollowIn3D={onFollowIn3D}
                    followingSeat={followingSeat}
                    onCausalFilter3D={onCausalFilter3D}
                    activeCausalSlice={activeCausalSlice}
                    onClose={onClose}
                  />
                ) : (
                  <Empty
                    title="No citizens available"
                    description="Scrub to a day with active citizens to inspect their dossiers."
                  />
                )}
              </div>
            </div>
          )}

          {activeSection === "board" && (
            <div class="eridu-board-page">
              <div class="eridu-board-page-head">
                <div>
                  <h2 class="ui-folio-title">Town Notice Board</h2>
                  <p>Public statements published across Eridu up to Day {frame.day}</p>
                </div>
                <span class="eridu-net-day-pill">{boardPosts.length} entries</span>
              </div>
              <Separator />
              <div class="eridu-board-feed">
                {boardPosts.length === 0 ? (
                  <Empty
                    title={`No town board entries on Day ${frame.day}`}
                    description="Scrub forward along the timeline below to read citizen statements."
                  />
                ) : (
                  boardPosts.map((post) => {
                    const poster = agentBySeat.get(post.seat);
                    const posterIdent = identities.get(post.seat);
                    return (
                      <article key={`${post.seat}:${post.version}`} class="eridu-board-card">
                        <header class="eridu-board-card-head" style="flex-wrap:wrap;gap:6px;">
                          <button
                            type="button"
                            class="eridu-board-author"
                            title={agentHoverTitle(posterIdent?.nickname ?? post.displayName, canonicalAgentId(poster, post.seat))}
                            onClick={() => handleOpenPlayerCard(post.seat, false)}
                          >
                            {poster && (
                              <span class="eridu-headshot">
                                <MannequinAvatarSvg
                                  seat={poster.seat}
                                  index={poster.index}
                                  specialization={poster.specialization}
                                  awake={poster.awake}
                                  variant="avatar"
                                  size={34}
                                />
                              </span>
                            )}
                            <div>
                              <b>{posterIdent?.nickname ?? post.displayName}</b>
                              <small>
                                {canonicalAgentId(poster, post.seat)}
                                {poster ? ` · ${poster.rankTitle || poster.specialization}` : ""}
                                {post.day > 0 ? ` · Published Day ${post.day}` : " · Publication date unknown"}
                              </small>
                            </div>
                          </button>
                          <div class="eridu-board-card-right">
                            {post.updatedToday && <Badge variant="primary">Today</Badge>}
                            <Button
                              variant="outline"
                              size="xs"
                              onClick={() => handleOpenPlayerCard(post.seat, true)}
                            >
                              Messages
                            </Button>
                          </div>
                        </header>
                        <p class="eridu-board-text" style="overflow-wrap:anywhere;">{post.text}</p>
                        {(() => {
                          const postKey = `${post.seat}:${post.version}`;
                          const peerReaders = post.readers.filter((r) => r !== post.seat && !/^\d+$/.test(r));
                          if (peerReaders.length === 0) {
                            return (
                              <div class="eridu-board-readers is-empty">
                                <span>Not yet read by other citizens</span>
                              </div>
                            );
                          }
                          const isExp = Boolean(expandedReaders[postKey]);
                          const visible = isExp ? peerReaders : peerReaders.slice(0, 10);
                          const hiddenCount = peerReaders.length - visible.length;
                          return (
                            <div class="eridu-board-readers">
                              <span>Read by {peerReaders.length}:</span>
                              {visible.map((r) => {
                                const ra = agentBySeat.get(r);
                                const ri = identities.get(r);
                                return (
                                  <button
                                    key={r}
                                    type="button"
                                    class="eridu-reader-pill"
                                    title={agentHoverTitle(ri?.nickname ?? r, canonicalAgentId(ra, r))}
                                    onClick={() => handleOpenPlayerCard(r, false)}
                                  >
                                    <span>{ri?.nickname ?? r}</span>
                                  </button>
                                );
                              })}
                              {peerReaders.length > 10 && (
                                <button
                                  type="button"
                                  class="eridu-reader-pill"
                                  onClick={() => setExpandedReaders((prev) => ({ ...prev, [postKey]: !prev[postKey] }))}
                                >
                                  <span>{isExp ? "Show fewer" : `+${hiddenCount} more`}</span>
                                </button>
                              )}
                            </div>
                          );
                        })()}
                      </article>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {(activeSection === "messages" || activeSection === "policies" || activeSection === "trade") && (
            <NetworkCanvas
              frame={frame}
              mode={activeSection as NetworkMode}
              selectedSeat={selectedSeat}
              cartFilter={cartFilter}
              onCartFilter={onCartFilter}
              onSelectSeat={onSelectSeat}
              onOpenPlayerCard={handleOpenPlayerCard}
              onFocusIn3D={onFocusIn3D}
            />
          )}
        </main>
      </div>
    </div>
  );
});
