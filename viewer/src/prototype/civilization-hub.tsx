/**
 * ERiDU Archival Atlas — Agent Civilization Hub & Citizen Folio
 *
 * Conforms to /DESIGN.md:
 *   - Default Archival Parchment theme (`var(--background)` / `var(--surface)` + cotton grain)
 *     with full Nocturnal Folio (`[data-theme="dark"]`) parity via semantic CSS tokens.
 *   - Crisp architectural geometry (2px–4px radii, max 6px on folio shells), 1px hairlines,
 *     Newsreader editorial serif titles, Inter UI copy, IBM Plex Mono tabular metrics.
 *   - Zero blinking/pulsing dots, zero 999px capsule pills, zero card-in-card soup, zero neon glow.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import {
  type AgentBoardPost,
  type AgentChatMessage,
  type AgentDistrictData,
  type ResearchDayFrame,
} from "./types";
import { fmtStat } from "./brand";
import {
  MannequinAvatarSvg,
  agentSeatNumber,
  buildAgentIdentityMap,
  type AgentColorIdentity,
} from "./avatar-mannequin";
import { NetworkCanvas, type NetworkMode } from "./network-canvas";
import { AgentWakeTracePanel } from "./wake-trace";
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
type ParadeSortKey = "rank" | "wealth" | "policies";
type ParadeStatusFilter = "all" | "awake" | "asleep";
type DossierTab = "overview" | "activity" | "policies" | "messages" | "assets";

interface CityRankings {
  rankBySeat: Map<string, number>;
  orderedByWealth: AgentDistrictData[];
  leader: AgentDistrictData | null;
  runnerUp: AgentDistrictData | null;
  totalCityWealth: number;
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
  return {
    rankBySeat,
    orderedByWealth,
    leader: orderedByWealth[0] ?? null,
    runnerUp: orderedByWealth[1] ?? null,
    totalCityWealth,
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

/**
 * Single-Plane Hairline Archival Folio Dossier for one Citizen.
 * Left: clean parchment portrait plate + Locate in 3D trigger.
 * Right: Editorial Serif title, 3-column hairline metric strip, quiet disclosure strip,
 *        and crisp underline tabs (`Overview | Messages | Policies | Assets | Trace`).
 */
function AdminPlayerCard({
  agent,
  frame,
  identities,
  rankings,
  orderedSeats,
  runBase,
  privateMode = false,
  onJumpDay,
  initialMode = "profile",
  onSwitchAgent,
  onFocusIn3D,
  onClose,
}: {
  agent: AgentDistrictData;
  frame: ResearchDayFrame;
  identities: Map<string, AgentColorIdentity>;
  rankings: CityRankings;
  orderedSeats: readonly string[];
  runBase?: string;
  privateMode?: boolean;
  onJumpDay?: (day: number) => void;
  initialMode?: "profile" | "chats";
  onSwitchAgent: (seat: string) => void;
  onFocusIn3D: (seat: string) => void;
  onClose: () => void;
}) {
  const [dossierTab, setDossierTab] = useState<DossierTab>(initialMode === "chats" ? "messages" : "overview");
  const [messagesView, setMessagesView] = useState<"direct" | "board">("direct");
  const [activePeerId, setActivePeerId] = useState<string | null>(null);
  const [expandedRuleId, setExpandedRuleId] = useState<string | null>(null);
  const [showCompare, setShowCompare] = useState(false);

  useEffect(() => {
    setDossierTab(initialMode === "chats" ? "messages" : "overview");
    setActivePeerId(null);
  }, [agent.seat, initialMode]);

  const identity = identities.get(agent.seat);
  const canonicalRole = useMemo(() => deriveCanonicalCitizenRole(agent), [agent]);
  const seatNum = agentSeatNumber(agent.seat, agent.index);
  const threads = useMemo(() => buildThreadsForAgent(agent, frame, identities), [agent, frame, identities]);
  const boardPosts = useMemo(() => collectBoardPosts(frame), [frame]);
  const agentBySeat = useMemo(() => new Map(frame.agents.map((a) => [a.seat, a] as const)), [frame.agents]);

  const wealthRank = rankings.rankBySeat.get(agent.seat) ?? seatNum;
  const totalCitizens = frame.agents.length;
  const wealthSharePct = rankings.totalCityWealth > 0 ? (Math.max(0, agent.wealth) / rankings.totalCityWealth) * 100 : 0;
  const autoStats = useMemo(() => computeCanonicalAutomation(agent, frame.day), [agent, frame.day]);
  const autoDetailLabel = autoStats.fromDayActivity
    ? `${autoStats.firedToday} auto · ${autoStats.manualToday} manual`
    : autoStats.policyCount > 0 && !agent.awake
      ? `${autoStats.policyCount} policies active`
      : autoStats.policyCount > 0
        ? `${autoStats.policyCount} policies · 0 fired`
        : "Manual only";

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
  const runnerUpIdent = runnerUp ? identities.get(runnerUp.seat) : null;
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
      aria-label={`Citizen folio for ${identity?.nickname ?? agent.displayName}`}
    >
      {/* Left Portrait Folio Plate */}
      <aside class="eridu-card-left" style={`--agent-accent:${identity?.baseHex ?? "#846123"}`}>
        <div class="eridu-card-status-row">
          <span class="eridu-card-status-txt">{agent.awake ? "Awake" : "Asleep · Auto"}</span>
          <span class="eridu-card-craft-txt">{canonicalRole}</span>
        </div>

        <div class="eridu-card-mannequin-stage">
          <MannequinAvatarSvg
            seat={agent.seat}
            index={agent.index}
            specialization={agent.specialization}
            awake={agent.awake}
            variant="card"
            size={168}
          />
          <span class="eridu-card-baseline" aria-hidden="true" />
        </div>

        <div class="eridu-card-left-foot">
          <Button variant="outline" size="sm" className="eridu-locate-3d-btn" onClick={() => onFocusIn3D(agent.seat)}>
            Locate in 3D →
          </Button>
        </div>
      </aside>

      {/* Right Single-Plane Hairline Folio */}
      <div class="eridu-card-right">
        <header class="eridu-card-header">
          <div class="eridu-card-identity">
            <span class="eridu-card-eyebrow">
              Citizen Folio · Day {frame.day} · Rank #{wealthRank} of {totalCitizens}
            </span>
            <div
              class="eridu-card-name-row"
              title={agentHoverTitle(identity?.nickname ?? agent.displayName, canonicalAgentId(agent, agent.seat))}
            >
              <i class="eridu-color-swatch" style={`background:${identity?.baseHex ?? "#846123"}`} />
              <h2 class="ui-folio-title eridu-card-title">{identity?.nickname ?? agent.displayName}</h2>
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
            </div>
          </div>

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
              aria-label="Close citizen folio"
              title="Close folio"
            >
              ×
            </Button>
          </div>
        </header>

        <Separator />

        {/* Single 3-Column Hairline Keyline Metric Strip (ZERO card-in-card boxes!) */}
        <div class="eridu-keyline-strip">
          <div class="eridu-keyline-col">
            <span class="eridu-keyline-val">{fmtStat(agent.wealth)}</span>
            <span class="eridu-keyline-lbl">Wealth · {wealthSharePct.toFixed(1)}% of city</span>
          </div>
          <Separator orientation="vertical" className="eridu-keyline-sep" />
          <div class="eridu-keyline-col">
            <span class="eridu-keyline-val">{autoStats.pct}%</span>
            <span class="eridu-keyline-lbl">
              Automated · {autoStats.policyCount} policies{autoStats.firedToday > 0 ? ` (${autoStats.firedToday} ran)` : ""}
            </span>
          </div>
          <Separator orientation="vertical" className="eridu-keyline-sep" />
          <div class="eridu-keyline-col">
            <span class="eridu-keyline-val">{fmtStat(agent.workers)}</span>
            <span class="eridu-keyline-lbl">Workers · {fmtStat(agent.totalBuildings)} buildings</span>
          </div>
        </div>

        {/* Quiet Progressive Disclosure Strip: Coin, Debt & Leader Comparison */}
        <div class="eridu-disclosure-row">
          <button
            type="button"
            class="ui-collapsible-trigger"
            aria-expanded={showCompare}
            onClick={() => setShowCompare((v) => !v)}
          >
            <span>
              Coin {fmtStat(agent.coin)}
              {leader && !isLeader
                ? ` · ${pctOfLeader}% of #1 ${leaderIdent?.nickname ?? leader.displayName}`
                : isLeader && runnerUp
                  ? ` · Leading #2 by +${fmtStat(leadOverSecond)}`
                  : ""}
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
            <span>Automation: <b>{autoDetailLabel}</b></span>
            {leader && !isLeader && (
              <span>
                vs #1: <b>{wealthGapVsLeader >= 0 ? `+${fmtStat(wealthGapVsLeader)}` : `−${fmtStat(Math.abs(wealthGapVsLeader))}`}</b> wealth,{" "}
                <b>{policyDeltaVsLeader >= 0 ? `+${policyDeltaVsLeader}` : policyDeltaVsLeader}</b> pol
              </span>
            )}
            {autoStats.refusalsToday > 0 && (
              <span class="is-danger">Refusals today: <b>{autoStats.refusalsToday}</b></span>
            )}
          </div>
        )}

        {/* Crisp Underline Tabs aligned 1:1 with East Folio (Overview | Activity | Policies | Messages | Assets) */}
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
            count={totalDirectMessages > 0 ? totalDirectMessages : null}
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

        {/* TAB 1: OVERVIEW — Balanced 2-Column Buildings & Monochrome Archival Stockpile */}
        {dossierTab === "overview" && (
          <div class="eridu-card-body">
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

            {agent.boardPost && (
              <>
                <Separator />
                <div class="eridu-card-sec">
                  <div class="eridu-card-sec-head">
                    <span>Pinned Board Statement</span>
                    <small>Day {agent.boardPost.day}</small>
                  </div>
                  <p class="eridu-card-quote">“{agent.boardPost.text}”</p>
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 2: ACTIVITY — Embedded UK AISI Inspect-View Wake Forensics */}
        {dossierTab === "activity" && (
          <div class="eridu-card-body trace">
            <AgentWakeTracePanel
              seat={agent.seat}
              day={frame.day}
              runBase={runBase}
              privateMode={privateMode}
              totalDays={frame.totalDays}
              onJumpDay={onJumpDay}
            />
          </div>
        )}

        {/* TAB 2: MESSAGES — Correspondence Contacts, Threads & Board Posts */}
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

        {/* TAB 3: POLICIES — Hairline-separated policy rules with parchment CodeBlock */}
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
                return (
                  <div key={p.id} class={`eridu-pol-row${p.firedToday > 0 ? " is-fired" : ""}`}>
                    <div class="eridu-pol-row-top">
                      <span class="eridu-pol-num">#{p.orderIndex + 1}</span>
                      <b>{humanizeName(p.name)}</b>
                      {p.firedToday > 0 ? (
                        <Badge variant="warm">Ran ×{p.firedToday}</Badge>
                      ) : p.refusedToday > 0 ? (
                        <Badge variant="destructive">Refused ×{p.refusedToday}</Badge>
                      ) : (
                        <Badge>{p.paused ? "Paused" : "Idle"}</Badge>
                      )}
                    </div>
                    <div class="eridu-pol-row-sub">
                      <span>{p.actions.length > 0 ? p.actions.map((a) => a.summary).join(" · ") : p.doText}</span>
                      <button type="button" class="eridu-text-btn" onClick={() => setExpandedRuleId(open ? null : p.id)}>
                        {open ? "Hide rule" : "Rule"}
                      </button>
                    </div>
                    {open && (
                      <pre class="eridu-pol-dsl">
                        {p.whenText ? `when: ${p.whenText}\n` : ""}
                        {p.doText ? `do:   ${p.doText}` : ""}
                      </pre>
                    )}
                  </div>
                );
              })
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
  activeSection: HubSection;
  selectedSeat: string | null;
  initialOpenChats?: boolean;
  cartFilter: "all" | "policy" | "hand";
  onCartFilter: (f: "all" | "policy" | "hand") => void;
  onChangeSection: (s: HubSection) => void;
  onSelectSeat: (seat: string | null) => void;
  onFocusIn3D: (seat: string) => void;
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

export function CivilizationHub({
  frame,
  activeSection,
  selectedSeat,
  initialOpenChats = false,
  cartFilter,
  onCartFilter,
  onChangeSection,
  onSelectSeat,
  onFocusIn3D,
  onClose,
  runBase,
  privateMode = false,
  onJumpDay,
  theme,
  onToggleTheme,
}: CivilizationHubProps) {
  const [openCardChats, setOpenCardChats] = useState(initialOpenChats);
  const [searchText, setSearchText] = useState("");
  const [paradeSort, setParadeSort] = useState<ParadeSortKey>("rank");
  const [paradeSortAsc, setParadeSortAsc] = useState(false);
  const [paradeStatus, setParadeStatus] = useState<ParadeStatusFilter>("all");
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const paradeRef = useRef<HTMLDivElement | null>(null);

  const identities = useMemo(() => buildAgentIdentityMap(frame.agents), [frame.agents]);
  const agentBySeat = useMemo(() => new Map(frame.agents.map((a) => [a.seat, a] as const)), [frame.agents]);
  const boardPosts = useMemo(() => collectBoardPosts(frame), [frame]);
  const rankings = useMemo(() => computeCityRankings(frame.agents), [frame.agents]);

  const awakeCount = useMemo(() => frame.agents.reduce((n, a) => n + (a.awake ? 1 : 0), 0), [frame.agents]);
  const asleepCount = frame.agents.length - awakeCount;

  const paradeAgents = useMemo(() => {
    const filtered = frame.agents.filter((a) => {
      if (paradeStatus === "awake") return a.awake;
      if (paradeStatus === "asleep") return !a.awake;
      return true;
    });
    const dir = paradeSortAsc ? -1 : 1;
    return filtered.sort((a, b) => {
      if (paradeSort === "policies") {
        return (b.policyCount - a.policyCount || b.firingsToday - a.firingsToday || b.wealth - a.wealth) * dir;
      }
      if (paradeSort === "wealth") {
        return (b.wealth - a.wealth || b.coin - a.coin || a.index - b.index) * dir;
      }
      const ra = rankings.rankBySeat.get(a.seat) ?? a.index + 1;
      const rb = rankings.rankBySeat.get(b.seat) ?? b.index + 1;
      return ra - rb;
    });
  }, [frame.agents, paradeStatus, paradeSort, paradeSortAsc, rankings.rankBySeat]);

  const orderedParadeSeats = useMemo(() => paradeAgents.map((a) => a.seat), [paradeAgents]);

  const syncParadeScroll = useCallback(() => {
    const el = paradeRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    syncParadeScroll();
    const onResize = () => syncParadeScroll();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [syncParadeScroll, paradeAgents.length, frame.day]);

  useEffect(() => {
    if (!selectedSeat || !paradeRef.current) return;
    const target = paradeRef.current.querySelector<HTMLButtonElement>(
      `button[data-parade-seat="${CSS.escape(selectedSeat)}"]`,
    );
    if (target) {
      target.scrollIntoView({ behavior: "smooth", inline: "nearest", block: "nearest" });
      window.setTimeout(syncParadeScroll, 220);
    }
  }, [selectedSeat, syncParadeScroll]);

  const scrollParadeBy = (delta: number) => {
    const el = paradeRef.current;
    if (!el) return;
    el.scrollBy({ left: delta, behavior: "smooth" });
    window.setTimeout(syncParadeScroll, 260);
  };

  useEffect(() => {
    setOpenCardChats(initialOpenChats);
  }, [initialOpenChats]);

  const selectedAgent = useMemo(
    () => (selectedSeat ? frame.agents.find((a) => a.seat === selectedSeat) ?? null : null),
    [frame.agents, selectedSeat],
  );

  const filteredAgents = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const base = paradeAgents;
    if (!q) return base;
    return base.filter((a) => {
      const id = identities.get(a.seat);
      return (
        (id?.nickname.toLowerCase().includes(q) ?? false) ||
        a.displayName.toLowerCase().includes(q) ||
        a.seat.toLowerCase().includes(q) ||
        a.specialization.toLowerCase().includes(q)
      );
    });
  }, [paradeAgents, identities, searchText]);

  const handleOpenPlayerCard = (seat: string, openChats = false) => {
    setOpenCardChats(openChats);
    onSelectSeat(seat);
    onChangeSection("citizens");
  };

  const handleSortChip = (key: ParadeSortKey) => {
    if (key === "rank") {
      setParadeSort("rank");
      setParadeSortAsc(false);
    } else if (paradeSort === key) {
      setParadeSortAsc((v) => !v);
    } else {
      setParadeSort(key);
      setParadeSortAsc(false);
    }
  };

  return (
    <div
      class="eridu-frosted-backdrop"
      data-theme={theme}
      role="dialog"
      aria-modal="false"
      aria-label="ERiDU Agent Civilization Atlas"
    >
      <div class="eridu-hub-container">
        {/* Archival Atlas Header + Section Tabs + Scannable Citizens Roster */}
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

          <Separator />

          {/* Parade Sort/Filter Utility Bar + Horizontal Scroll Controls */}
          <div class="eridu-parade-controls" aria-label="Citizens roster controls">
            <div class="eridu-parade-filters">
              <ToggleGroup label="Sort citizens">
                <ToggleGroupItem
                  pressed={paradeSort === "rank"}
                  onClick={() => handleSortChip("rank")}
                  title="Order by Wealth Rank (#1 to #N)"
                >
                  Rank
                </ToggleGroupItem>
                <ToggleGroupItem
                  pressed={paradeSort === "wealth"}
                  onClick={() => handleSortChip("wealth")}
                  title="Sort by Wealth (click again to reverse)"
                >
                  Wealth{paradeSort === "wealth" ? (paradeSortAsc ? " ↑" : " ↓") : ""}
                </ToggleGroupItem>
                <ToggleGroupItem
                  pressed={paradeSort === "policies"}
                  onClick={() => handleSortChip("policies")}
                  title="Sort by Policy count (click again to reverse)"
                >
                  Policies{paradeSort === "policies" ? (paradeSortAsc ? " ↑" : " ↓") : ""}
                </ToggleGroupItem>
              </ToggleGroup>

              <Separator orientation="vertical" />

              <ToggleGroup label="Filter status">
                <ToggleGroupItem pressed={paradeStatus === "all"} onClick={() => setParadeStatus("all")}>
                  All
                </ToggleGroupItem>
                <ToggleGroupItem pressed={paradeStatus === "awake"} onClick={() => setParadeStatus("awake")}>
                  Awake ({awakeCount})
                </ToggleGroupItem>
                <ToggleGroupItem pressed={paradeStatus === "asleep"} onClick={() => setParadeStatus("asleep")}>
                  Asleep ({asleepCount})
                </ToggleGroupItem>
              </ToggleGroup>
            </div>

            <div class="eridu-parade-nav">
              <span class="eridu-parade-count" data-testid="parade-count-badge">
                {paradeAgents.length === frame.agents.length
                  ? `Showing ${frame.agents.length} Citizens`
                  : `Showing ${paradeAgents.length} / ${frame.agents.length} Citizens`}
              </span>
              <div class="eridu-parade-scroll-btns" role="group" aria-label="Scroll citizens roster">
                <Button
                  variant="outline"
                  size="icon-sm"
                  className="eridu-parade-arrow"
                  disabled={!canScrollLeft}
                  onClick={() => scrollParadeBy(-360)}
                  aria-label="Scroll citizens left"
                  title="Scroll roster left"
                >
                  ‹
                </Button>
                <Button
                  variant="outline"
                  size="icon-sm"
                  className="eridu-parade-arrow"
                  disabled={!canScrollRight}
                  onClick={() => scrollParadeBy(360)}
                  aria-label="Scroll citizens right"
                  title="Scroll roster right"
                >
                  ›
                </Button>
              </div>
            </div>
          </div>

          {/* Scannable Archival Citizens Parade Roster: Avatar (3px frame) + Name + Guild Role + Wealth & subtle #1–#3 mark */}
          <div class={`eridu-parade-shell${canScrollLeft ? " has-fade-left" : ""}${canScrollRight ? " has-fade-right" : ""}`}>
            <div
              ref={paradeRef}
              class="eridu-pano-parade"
              role="listbox"
              aria-label="Eridu citizens roster"
              onScroll={syncParadeScroll}
            >
              <div class="eridu-pano-pawns">
                {paradeAgents.length === 0 ? (
                  <div class="eridu-parade-empty">
                    <span>No {paradeStatus} citizens on Day {frame.day}.</span>
                    <Button variant="outline" size="xs" onClick={() => setParadeStatus("all")}>
                      Show all {frame.agents.length}
                    </Button>
                  </div>
                ) : (
                  paradeAgents.map((a) => {
                    const id = identities.get(a.seat);
                    const role = deriveCanonicalCitizenRole(a);
                    const isSel = selectedSeat === a.seat;
                    const rank = rankings.rankBySeat.get(a.seat) ?? a.index + 1;
                    return (
                      <button
                        key={a.seat}
                        type="button"
                        data-parade-seat={a.seat}
                        aria-selected={isSel}
                        class={`eridu-parade-card${isSel ? " is-selected" : ""}${!a.awake ? " is-asleep" : ""}`}
                        onClick={() => handleOpenPlayerCard(a.seat, false)}
                        title={agentHoverTitle(
                          id?.nickname ?? a.displayName,
                          canonicalAgentId(a, a.seat),
                          `Rank #${rank} · ${role} · ${fmtStat(a.wealth)} wealth · ${a.policyCount} policies · ${a.awake ? "Awake" : "Asleep"}`,
                        )}
                      >
                        <span class="eridu-parade-avatar">
                          <MannequinAvatarSvg
                            seat={a.seat}
                            index={a.index}
                            specialization={a.specialization}
                            awake={a.awake}
                            variant="avatar"
                            size={36}
                            selected={isSel}
                          />
                        </span>
                        <span class="eridu-parade-copy">
                          <span class="eridu-parade-line1">
                            <b>{id?.nickname ?? a.displayName}</b>
                            {rank <= 3 && <em class={`eridu-rank-mark rank-${rank}`}>#{rank}</em>}
                          </span>
                          <span class="eridu-parade-role">{role}</span>
                          <span class="eridu-parade-wealth">{fmtStat(a.wealth)}</span>
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </header>

        {/* Main Hub Canvas */}
        <main class="eridu-hub-body">
          {activeSection === "citizens" && (
            <div class="eridu-citizens-stage">
              {selectedAgent ? (
                <div class="eridu-card-center-wrap">
                  <AdminPlayerCard
                    agent={selectedAgent}
                    frame={frame}
                    identities={identities}
                    rankings={rankings}
                    orderedSeats={orderedParadeSeats}
                    runBase={runBase}
                    privateMode={privateMode}
                    onJumpDay={onJumpDay}
                    initialMode={openCardChats ? "chats" : "profile"}
                    onSwitchAgent={(seat) => {
                      setOpenCardChats(false);
                      onSelectSeat(seat);
                    }}
                    onFocusIn3D={onFocusIn3D}
                    onClose={() => {
                      setOpenCardChats(false);
                      onSelectSeat(null);
                    }}
                  />
                </div>
              ) : (
                <div class="eridu-lobby-wrap">
                  <div class="eridu-lobby-bar">
                    <span class="eridu-lobby-hint">Select a citizen to inspect their folio, correspondence, policies &amp; wake trace</span>
                    <input
                      type="search"
                      class="eridu-lobby-search"
                      placeholder="Filter by name, Agent-N, or guild…"
                      value={searchText}
                      onInput={(e) => setSearchText((e.currentTarget as HTMLInputElement).value)}
                    />
                  </div>
                  <div class="eridu-citizen-grid">
                    {filteredAgents.map((a) => {
                      const id = identities.get(a.seat);
                      const role = deriveCanonicalCitizenRole(a);
                      const rank = rankings.rankBySeat.get(a.seat) ?? a.index + 1;
                      return (
                        <article
                          key={a.seat}
                          class="eridu-mini-card"
                          title={agentHoverTitle(id?.nickname ?? a.displayName, canonicalAgentId(a, a.seat), `Rank #${rank} · ${role}`)}
                          onClick={() => handleOpenPlayerCard(a.seat, false)}
                        >
                          <div class="eridu-mini-card-avatar">
                            <MannequinAvatarSvg
                              seat={a.seat}
                              index={a.index}
                              specialization={a.specialization}
                              awake={a.awake}
                              variant="avatar"
                              size={42}
                            />
                          </div>
                          <div class="eridu-mini-card-info">
                            <div class="eridu-mini-card-top">
                              <b>{id?.nickname ?? a.displayName}</b>
                              <span class="eridu-canonical-id sm">{canonicalAgentId(a, a.seat)}</span>
                              {rank <= 3 && <em class={`eridu-rank-mark rank-${rank}`}>#{rank}</em>}
                            </div>
                            <span class="eridu-mini-role">{role} · {a.awake ? "Awake" : "Asleep"}</span>
                          </div>
                          <div class="eridu-mini-metric-col">
                            <b>{fmtStat(a.wealth)}</b>
                            <small>{a.policyCount} pol</small>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              )}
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
                        <header class="eridu-board-card-head">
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
                                {` · Day ${post.day}`}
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
                        <p class="eridu-board-text">{post.text}</p>
                        {(() => {
                          const peerReaders = post.readers.filter((r) => r !== post.seat);
                          if (peerReaders.length === 0) {
                            return (
                              <div class="eridu-board-readers is-empty">
                                <span>No peer subscribers yet</span>
                              </div>
                            );
                          }
                          return (
                            <div class="eridu-board-readers">
                              <span>Seen by:</span>
                              {peerReaders.slice(0, 10).map((r) => {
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
}
