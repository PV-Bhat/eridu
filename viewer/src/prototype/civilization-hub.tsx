/**
 * ERiDU MMO Civilization Viewer — Cyber-Sumer × Liquid Glass Agent Hub & Admin Player Cards
 *
 * Theme: dark (honed basalt / obsidian smoked glass) by default; travertine light via
 * `theme="light"` (or any ancestor `[data-theme="light"]`). Tokens live in cyber-sumer-theme.css.
 *
 * Implements:
 *   - Smoked-obsidian (dark) / frosted-alabaster (light) veil over the 3D city (minimizing restores normal 3D view)
 *   - Pet-Society / MMO panoramic "ERIDU — Agent Civilization" banner of colored pawn mannequins
 *   - Rounded-rectangle Admin-View Player Card (left avatar window, top Color Nickname + # + Title,
 *     close & Chats buttons, clean game-design stats)
 *   - In-place `Chats` transition (hides avatar & title, lists all conversation partners, opens
 *     WhatsApp-style chat threads with Day dividers, pawn profile pictures & delivery ticks, plus
 *     scrollable Board Posts with avatar profile pictures)
 *   - Integrated day-scrubbable Network Visualizers (Messages, Policies, Trade)
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import {
  COMMODITY_HEX,
  type AgentBoardPost,
  type AgentChatMessage,
  type AgentDistrictData,
  type ResearchDayFrame,
} from "./types";
import {
  MannequinAvatarSvg,
  agentSeatNumber,
  buildAgentIdentityMap,
  getAgentOutfit,
  type AgentColorIdentity,
} from "./avatar-mannequin";
import { NetworkCanvas, type NetworkMode } from "./network-canvas";
import { AgentWakeTracePanel } from "./wake-trace";

export type HubSection = "citizens" | "board" | "messages" | "policies" | "trade";
type ParadeSortKey = "rank" | "wealth" | "policies";
type ParadeStatusFilter = "all" | "awake" | "asleep";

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

interface AgentAutomationMetrics {
  pct: number;
  autoCount: number;
  handCount: number;
  detailLabel: string;
  activeToday: boolean;
}

function computeAutomationMetrics(agent: AgentDistrictData, day: number): AgentAutomationMetrics {
  const actions = agent.recentActions ?? [];
  const todayActions = actions.filter((item) => item.day === day);
  const sample = todayActions.length > 0 ? todayActions : actions;
  let logAuto = 0;
  let logHand = 0;
  for (const item of sample) {
    if (item.source === "auto") logAuto += 1;
    else logHand += 1;
  }
  const autoCount = Math.max(logAuto, Math.max(0, agent.firingsToday));
  const handCount = logHand;
  const total = autoCount + handCount;
  const activeToday = Boolean(
    agent.awake && (agent.firingsToday > 0 || todayActions.length > 0 || agent.boardPost?.updatedToday),
  );

  if (total > 0) {
    const pct = Math.min(100, Math.max(0, Math.round((autoCount / total) * 100)));
    return {
      pct,
      autoCount,
      handCount,
      detailLabel: `${autoCount} auto · ${handCount} manual`,
      activeToday,
    };
  }
  if (!agent.awake && agent.policyCount > 0) {
    return {
      pct: 100,
      autoCount: 0,
      handCount: 0,
      detailLabel: `Asleep · ${agent.policyCount} pol on guard`,
      activeToday: false,
    };
  }
  return {
    pct: 0,
    autoCount: 0,
    handCount: 0,
    detailLabel: agent.policyCount > 0 ? `${agent.policyCount} policies · 0 fired` : "No automation yet",
    activeToday,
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

function fmtCompact(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1e9) return `${(v / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `${(v / 1e3).toFixed(1)}k`;
  return String(Math.round(v));
}

function hexToCss(hex: number | undefined, fallback = "#64748b"): string {
  if (hex === undefined || !Number.isFinite(hex)) return fallback;
  return `#${Math.max(0, Math.min(0xffffff, Math.round(hex))).toString(16).padStart(6, "0")}`;
}

function humanizeName(s: string): string {
  return s.replace(/[_-]+/g, " ").replace(/\b\w/g, (m) => m.toUpperCase()).trim();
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
  if (values.some((v) => /expir|drop|fail/i.test(v))) return { icon: "⏱", label: "Expired", read: false };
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
        peerSub: "Public Town Channel",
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
 * MMO Admin-View Player Card (Rounded Rectangle)
 * - Profile mode: left fractional pawn mannequin window + top Color Nickname / # / Title + Close & Chats buttons + clean stats.
 * - Chats mode: keeps the exact same rounded rectangle frame, hides avatar & title, lists all talked-to agents,
 *   and opens authentic WhatsApp-style chats (dates, bubbles, pawn profile pics, delivery ticks) + Board Posts!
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
  const [cardMode, setCardMode] = useState<"profile" | "chats">(initialMode);
  const [profileTab, setProfileTab] = useState<"overview" | "policies" | "trace">("overview");
  const [chatsTab, setChatsTab] = useState<"direct" | "board">("direct");
  const [activePeerId, setActivePeerId] = useState<string | null>(null);
  const [expandedRuleId, setExpandedRuleId] = useState<string | null>(null);

  useEffect(() => {
    setCardMode(initialMode);
    setActivePeerId(null);
  }, [agent.seat, initialMode]);

  const identity = identities.get(agent.seat);
  const outfit = useMemo(() => getAgentOutfit(agent.seat, agent.specialization), [agent.seat, agent.specialization]);
  const seatNum = agentSeatNumber(agent.seat, agent.index);
  const threads = useMemo(() => buildThreadsForAgent(agent, frame, identities), [agent, frame, identities]);
  const boardPosts = useMemo(() => collectBoardPosts(frame), [frame]);
  const agentBySeat = useMemo(() => new Map(frame.agents.map((a) => [a.seat, a] as const)), [frame.agents]);

  const wealthRank = rankings.rankBySeat.get(agent.seat) ?? seatNum;
  const totalCitizens = frame.agents.length;
  const wealthSharePct = rankings.totalCityWealth > 0 ? (Math.max(0, agent.wealth) / rankings.totalCityWealth) * 100 : 0;
  const autoMetrics = useMemo(() => computeAutomationMetrics(agent, frame.day), [agent, frame.day]);

  const currentIdx = orderedSeats.indexOf(agent.seat);
  const prevSeat =
    orderedSeats.length > 1
      ? orderedSeats[(currentIdx <= 0 ? orderedSeats.length - 1 : currentIdx - 1)]!
      : null;
  const nextSeat =
    orderedSeats.length > 1
      ? orderedSeats[(currentIdx < 0 || currentIdx >= orderedSeats.length - 1 ? 0 : currentIdx + 1)]!
      : null;

  const leader = rankings.leader;
  const runnerUp = rankings.runnerUp;
  const isLeader = Boolean(leader && leader.seat === agent.seat);
  const leaderIdent = leader ? identities.get(leader.seat) : null;
  const runnerUpIdent = runnerUp ? identities.get(runnerUp.seat) : null;
  const wealthGapVsLeader = leader ? agent.wealth - leader.wealth : 0;
  const pctOfLeader = leader && leader.wealth > 0 ? Math.min(100, Math.max(0, Math.round((agent.wealth / leader.wealth) * 100))) : 100;
  const policyDeltaVsLeader = leader ? agent.policyCount - leader.policyCount : 0;
  const leadOverSecond = isLeader && runnerUp ? agent.wealth - runnerUp.wealth : 0;
  const leadPctOverSecond =
    isLeader && runnerUp && runnerUp.wealth > 0 ? Math.round(((agent.wealth - runnerUp.wealth) / runnerUp.wealth) * 100) : 0;

  const activeThread = activePeerId ? threads.find((t) => t.peerId === activePeerId) ?? null : null;
  const totalDirectMessages = useMemo(
    () => threads.reduce((acc, t) => acc + t.messages.length, 0),
    [threads],
  );

  const nonZeroBuildings = useMemo(
    () =>
      Object.values(agent.roles)
        .filter((r) => r.count > 0)
        .sort((a, b) => b.count - a.count)
        .slice(0, 8),
    [agent.roles],
  );

  const stockGoods = useMemo(
    () =>
      Object.entries(agent.stock ?? {})
        .filter(([, qty]) => qty > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8),
    [agent.stock],
  );
  const maxStockQty = useMemo(
    () => stockGoods.reduce((m, [, qty]) => (qty > m ? qty : m), 0),
    [stockGoods],
  );

  // CHATS VIEW (Exact same rounded card frame — avatar & title hidden!)
  if (cardMode === "chats") {
    return (
      <section class="eridu-player-card is-chats-mode" aria-label={`${identity?.nickname ?? agent.displayName} Chats & Board`}>
        <header class="eridu-chats-topbar">
          <div class="eridu-chats-topbar-left">
            <button
              type="button"
              class="eridu-back-btn"
              onClick={() => {
                if (activeThread) setActivePeerId(null);
                else setCardMode("profile");
              }}
            >
              ← {activeThread ? "Contacts" : "Player Card"}
            </button>
            {!activeThread && (
              <div class="eridu-seg sm">
                <button
                  type="button"
                  class={`eridu-seg-btn${chatsTab === "direct" ? " is-active" : ""}`}
                  onClick={() => setChatsTab("direct")}
                >
                  Chats ({threads.length})
                </button>
                <button
                  type="button"
                  class={`eridu-seg-btn${chatsTab === "board" ? " is-active" : ""}`}
                  onClick={() => setChatsTab("board")}
                >
                  Board Posts ({boardPosts.length})
                </button>
              </div>
            )}
            {activeThread && (
              <div class="eridu-wa-peer-head">
                {activeThread.peerAgent ? (
                  <span class="eridu-headshot">
                    <MannequinAvatarSvg
                      seat={activeThread.peerAgent.seat}
                      index={activeThread.peerAgent.index}
                      specialization={activeThread.peerAgent.specialization}
                      awake={activeThread.peerAgent.awake}
                      variant="avatar"
                      size={36}
                    />
                  </span>
                ) : (
                  <span class="eridu-wa-broadcast-ico">📣</span>
                )}
                <div>
                  <b title={activeThread.peerAgent ? agentHoverTitle(activeThread.peerName, canonicalAgentId(activeThread.peerAgent, activeThread.peerId)) : activeThread.peerName}>
                    {activeThread.peerName}
                  </b>
                  <small>{activeThread.peerSub}</small>
                </div>
              </div>
            )}
          </div>
          <button type="button" class="eridu-card-close" onClick={onClose} aria-label="Close player card" title="Close">
            ×
          </button>
        </header>

        {/* Subview A: WhatsApp-style Conversation Thread */}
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
                                size={32}
                              />
                            </span>
                          </button>
                        )}
                        <div class={`eridu-wa-bubble ${isOut ? "is-out" : "is-in"}`}>
                          {activeThread.peerId === "__broadcast__" && (
                            <div
                              class="eridu-wa-sender"
                              style={`color:${senderIdent?.baseHex ?? "#e2b466"}`}
                              title={agentHoverTitle(senderIdent?.nickname ?? m.from, canonicalAgentId(senderAgent, m.from))}
                            >
                              {senderIdent?.nickname ?? m.from} · {canonicalAgentId(senderAgent, m.from)}
                            </div>
                          )}
                          <p class="eridu-wa-text">{m.text}</p>
                          <div class="eridu-wa-meta">
                            {m.byPolicy && <span class="eridu-wa-pol-tag">⚙️ Policy</span>}
                            <span>Day {m.day}</span>
                            {isOut && (
                              <span class={`eridu-wa-tick${deliv.read ? " is-read" : ""}`} title={deliv.label}>
                                {deliv.icon}
                              </span>
                            )}
                          </div>
                        </div>
                        {isOut && (
                          <div class="eridu-wa-pfp-self">
                            <span class="eridu-headshot is-self">
                              <MannequinAvatarSvg
                                seat={agent.seat}
                                index={agent.index}
                                specialization={agent.specialization}
                                awake={agent.awake}
                                variant="avatar"
                                size={32}
                              />
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
            <div class="eridu-wa-readonly-bar">
              <span>
                Admin Observer View · Read-only transcript between {identity?.nickname ?? agent.displayName} ({canonicalAgentId(agent, agent.seat)}) and {activeThread.peerName}
                {activeThread.peerAgent ? ` (${canonicalAgentId(activeThread.peerAgent, activeThread.peerId)})` : ""}
              </span>
            </div>
          </div>
        ) : chatsTab === "direct" ? (
          /* Subview B: Contact List (All agents talked to) */
          <div class="eridu-contact-list">
            {threads.length === 0 ? (
              <div class="eridu-empty-state">
                <b>No conversations up to Day {frame.day}</b>
                <p>{identity?.nickname ?? agent.displayName} has not exchanged direct messages yet. Scrub forward or check Board Posts.</p>
              </div>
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
                            size={44}
                          />
                        </span>
                      ) : (
                        <span class="eridu-wa-broadcast-ico lg">📣</span>
                      )}
                    </div>
                    <div class="eridu-contact-body">
                      <div class="eridu-contact-top">
                        <span>
                          <b>{t.peerName}</b>
                          {t.peerAgent && <span class="eridu-canonical-id sm" style="margin-left:6px">{canonicalAgentId(t.peerAgent, t.peerId)}</span>}
                        </span>
                        <span class="eridu-contact-day">Day {t.lastDay}</span>
                      </div>
                    <div class="eridu-contact-bottom">
                      <span class="eridu-contact-preview">{t.lastText}</span>
                      <span class="eridu-contact-count">{t.messages.length}</span>
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
        ) : (
          /* Subview C: Scrollable Board Posts with Pawn Profile Pictures */
          <div class="eridu-board-feed in-card">
            {boardPosts.length === 0 ? (
              <div class="eridu-empty-state">
                <b>No public board posts on Day {frame.day}</b>
                <p>Agents post notices and market calls to the town board as the civilization grows.</p>
              </div>
            ) : (
              boardPosts.map((post) => {
                const poster = agentBySeat.get(post.seat);
                const posterIdent = identities.get(post.seat);
                const isOwn = post.seat === agent.seat;
                return (
                  <article key={`${post.seat}:${post.version}`} class={`eridu-board-card${isOwn ? " is-own" : ""}`}>
                    <header class="eridu-board-card-head">
                      <button
                        type="button"
                        class="eridu-board-author"
                        title={agentHoverTitle(posterIdent?.nickname ?? post.displayName, canonicalAgentId(poster, post.seat))}
                        onClick={() => onSwitchAgent(post.seat)}
                      >
                        {poster && (
                          <span class={`eridu-headshot${isOwn ? " is-self" : ""}`}>
                            <MannequinAvatarSvg
                              seat={poster.seat}
                              index={poster.index}
                              specialization={poster.specialization}
                              awake={poster.awake}
                              variant="avatar"
                              size={36}
                            />
                          </span>
                        )}
                        <div>
                          <b>{posterIdent?.nickname ?? post.displayName}</b>
                          <small>{canonicalAgentId(poster, post.seat)} · Day {post.day} · v{post.version}</small>
                        </div>
                      </button>
                      {post.updatedToday && <span class="eridu-new-pill">Today</span>}
                    </header>
                    <p class="eridu-board-text">{post.text}</p>
                    {post.readers.length > 0 && (
                      <div class="eridu-board-readers">
                        <span>Seen by:</span>
                        {post.readers.slice(0, 8).map((r) => {
                          const ra = agentBySeat.get(r);
                          const ri = identities.get(r);
                          return (
                            <button
                              key={r}
                              type="button"
                              class="eridu-reader-pill"
                              title={agentHoverTitle(ri?.nickname ?? r, canonicalAgentId(ra, r))}
                              onClick={() => onSwitchAgent(r)}
                            >
                              {ra && (
                                <MannequinAvatarSvg seat={ra.seat} index={ra.index} specialization={ra.specialization} awake={ra.awake} variant="avatar" size={18} />
                              )}
                              <span>{ri?.nickname ?? r}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </div>
        )}
      </section>
    );
  }

  // PROFILE VIEW (Full-width balanced 2-column Cyber-Sumer × Liquid Glass Dossier)
  return (
    <section class="eridu-player-card" aria-label={`Player card for ${identity?.nickname ?? agent.displayName}`}>
      {/* Left Fractional Avatar Window */}
      <div class="eridu-card-left cs-bronze-corners" style={`--agent-accent:${identity?.baseHex ?? "#d8a956"}`}>
        <div class="eridu-card-status-row">
          <span class={`eridu-awake-pill${agent.awake ? " awake" : " asleep"}`}>
            {agent.awake ? "☀ Awake" : "☾ Auto"}
          </span>
          <span class="eridu-craft-pill">{outfit.craftLabel}</span>
        </div>

        <div class="eridu-card-mannequin-stage">
          <span class="eridu-card-plinth" aria-hidden="true" />
          <MannequinAvatarSvg
            seat={agent.seat}
            index={agent.index}
            specialization={agent.specialization}
            awake={agent.awake}
            variant="card"
            size={164}
          />
        </div>

        <button type="button" class="eridu-locate-3d-btn" onClick={() => onFocusIn3D(agent.seat)}>
          View District in 3D →
        </button>
      </div>

      {/* Right Fractional Info & Admin Controls */}
      <div class="eridu-card-right">
        <header class="eridu-card-header">
          <div class="eridu-card-identity">
            <span class="eridu-card-eyebrow">
              Citizen Dossier · Day {frame.day} · Rank #{wealthRank} / {totalCitizens}
            </span>
            <div class="eridu-card-name-row" title={agentHoverTitle(identity?.nickname ?? agent.displayName, canonicalAgentId(agent, agent.seat))}>
              <i class="eridu-color-dot" style={`background:${identity?.baseHex ?? "#e2b466"};color:${identity?.baseHex ?? "#e2b466"}`} />
              <h2>{identity?.nickname ?? agent.displayName}</h2>
              <span class="eridu-canonical-id" title="Canonical agent ID in simulation logs">{canonicalAgentId(agent, agent.seat)}</span>
              <span
                class={`eridu-rank-badge${wealthRank <= 3 ? ` is-top-${wealthRank}` : ""}`}
                title={`Wealth Rank #${wealthRank} of ${totalCitizens} (${wealthSharePct.toFixed(1)}% of city wealth)`}
              >
                #{wealthRank} / {totalCitizens}
              </span>
            </div>
            <div class="eridu-card-title-row">
              <span class="eridu-role-title">{agent.rankTitle || agent.archetype || outfit.craftLabel}</span>
              <span class="eridu-dot-sep">·</span>
              <span class="eridu-spec-lbl">{agent.specialization}</span>
            </div>
          </div>

          <div class="eridu-card-top-actions">
            {prevSeat && nextSeat && (
              <div class="eridu-card-stepper" role="group" aria-label="Switch citizen">
                <button
                  type="button"
                  class="eridu-step-btn"
                  onClick={() => onSwitchAgent(prevSeat)}
                  title="Previous citizen"
                  aria-label="Previous citizen"
                >
                  ◀
                </button>
                <button
                  type="button"
                  class="eridu-step-btn"
                  onClick={() => onSwitchAgent(nextSeat)}
                  title="Next citizen"
                  aria-label="Next citizen"
                >
                  ▶
                </button>
              </div>
            )}
            <button
              type="button"
              class="eridu-chats-cta"
              onClick={() => setCardMode("chats")}
              title="Open direct chats & board posts"
            >
              <svg viewBox="0 0 18 18" width="15" height="15" aria-hidden="true">
                <path d="M3 3.5h12a1.2 1.2 0 0 1 1.2 1.2v7.2a1.2 1.2 0 0 1-1.2 1.2H7.6L4.2 15.8v-2.7H3A1.2 1.2 0 0 1 1.8 11.9V4.7A1.2 1.2 0 0 1 3 3.5Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" />
              </svg>
              <span>Chats</span>
              {totalDirectMessages > 0 && <em class="eridu-chats-badge">{totalDirectMessages}</em>}
            </button>
            <button type="button" class="eridu-card-close" onClick={onClose} aria-label="Close player card" title="Close">
              ×
            </button>
          </div>
        </header>

        {/* Clean 4-Stat Game Strip with Share of City Wealth */}
        <div class="eridu-stat-grid">
          <div class="eridu-stat-box">
            <small>Wealth</small>
            <b>{fmtCompact(agent.wealth)}</b>
            <em class="is-gold">{wealthSharePct.toFixed(1)}% of city</em>
          </div>
          <div class="eridu-stat-box">
            <small>Coin</small>
            <b>{fmtCompact(agent.coin)}</b>
            <em class="is-muted">{agent.ledger?.debt && agent.ledger.debt > 0 ? `${fmtCompact(agent.ledger.debt)} debt` : "Liquid"}</em>
          </div>
          <div class="eridu-stat-box">
            <small>Workers</small>
            <b>{fmtCompact(agent.workers)}</b>
            <em class="is-muted">{fmtCompact(agent.totalBuildings)} bldgs</em>
          </div>
          <div class="eridu-stat-box hi">
            <small>Policies</small>
            <b>{agent.policyCount}</b>
            <em>
              {agent.firingsToday} fired
              {agent.refusalsToday > 0 ? ` · ${agent.refusalsToday} ref` : ""}
            </em>
          </div>
        </div>

        {/* Compact Automation Share + Compare vs #1 Leader Strip */}
        <div class="eridu-dossier-intel-strip">
          <div class="eridu-intel-cell is-auto">
            <div class="eridu-intel-head">
              <span>Automation Share</span>
              <b>{autoMetrics.pct}% policy-driven</b>
            </div>
            <div class="eridu-auto-bar" role="progressbar" aria-valuenow={autoMetrics.pct} aria-valuemin={0} aria-valuemax={100}>
              <i style={`width:${autoMetrics.pct}%`} />
            </div>
            <small class="eridu-intel-sub">{autoMetrics.detailLabel}</small>
          </div>

          {leader && (
            <div class={`eridu-intel-cell is-compare${isLeader ? " is-leader" : ""}`}>
              <div class="eridu-intel-head">
                <span>{isLeader ? "City Wealth Leader" : `Compare vs #1 ${leaderIdent?.nickname ?? leader.displayName}`}</span>
                {isLeader ? (
                  <b class="is-pos">Rank #1</b>
                ) : (
                  <button
                    type="button"
                    class="eridu-compare-jump"
                    onClick={() => onSwitchAgent(leader.seat)}
                    title={`Inspect #1 leader ${leaderIdent?.nickname ?? leader.displayName}`}
                  >
                    Inspect #1 →
                  </button>
                )}
              </div>
              {isLeader ? (
                <div class="eridu-compare-deltas">
                  <span class="eridu-delta-pill is-pos">
                    {runnerUp
                      ? `+${fmtCompact(leadOverSecond)} ahead of #2 ${runnerUpIdent?.nickname ?? runnerUp.displayName}`
                      : "Sole citizen"}
                  </span>
                  {runnerUp && leadPctOverSecond > 0 && (
                    <span class="eridu-delta-pill">+{leadPctOverSecond}% lead</span>
                  )}
                </div>
              ) : (
                <div class="eridu-compare-deltas">
                  <span class="eridu-delta-pill is-neg">
                    {wealthGapVsLeader >= 0 ? `+${fmtCompact(wealthGapVsLeader)}` : `-${fmtCompact(Math.abs(wealthGapVsLeader))}`} wealth
                  </span>
                  <span class="eridu-delta-pill">{pctOfLeader}% of #1</span>
                  <span class={`eridu-delta-pill${policyDeltaVsLeader > 0 ? " is-pos" : policyDeltaVsLeader < 0 ? " is-neg" : ""}`}>
                    {policyDeltaVsLeader >= 0 ? `+${policyDeltaVsLeader}` : policyDeltaVsLeader} pol
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Clean 3-Tab Switcher (District & Stockpile | Policies | Wake Trace) */}
        <div class="eridu-card-tabs" role="tablist" aria-label="Citizen dossier sections">
          <button
            type="button"
            role="tab"
            aria-selected={profileTab === "overview"}
            class={`eridu-card-tab${profileTab === "overview" ? " is-active" : ""}`}
            onClick={() => setProfileTab("overview")}
          >
            District &amp; Stockpile
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={profileTab === "policies"}
            class={`eridu-card-tab${profileTab === "policies" ? " is-active" : ""}`}
            onClick={() => setProfileTab("policies")}
          >
            Policies ({agent.policies.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={profileTab === "trace"}
            class={`eridu-card-tab${profileTab === "trace" ? " is-active" : ""}`}
            onClick={() => setProfileTab("trace")}
          >
            Wake Trace
          </button>
        </div>

        {profileTab === "overview" ? (
          <div class="eridu-card-body">
            {/* Balanced 2-Column Buildings + Stockpile Bars so Resources Held is NEVER clipped */}
            <div class="eridu-dossier-split">
              {/* Buildings */}
              <div class="eridu-card-sec">
                <div class="eridu-card-sec-head">
                  <span>Buildings</span>
                  <b>{fmtCompact(agent.totalBuildings)} total</b>
                </div>
                {nonZeroBuildings.length === 0 ? (
                  <p class="eridu-muted-sub">No structures built yet.</p>
                ) : (
                  <div class="eridu-chip-wrap">
                    {nonZeroBuildings.map((r) => (
                      <span key={r.role} class="eridu-bldg-chip">
                        <span>{humanizeName(r.role)}</span>
                        <b>×{fmtCompact(r.count)}</b>
                        <small>L{r.maxLevel}</small>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Resources Held with proportional stockpile bars */}
              <div class="eridu-card-sec">
                <div class="eridu-card-sec-head">
                  <span>Resources Held</span>
                  <b>{stockGoods.length} goods</b>
                </div>
                {stockGoods.length === 0 ? (
                  <p class="eridu-muted-sub">Storehouse empty on Day {frame.day}.</p>
                ) : (
                  <div class="eridu-stock-bars">
                    {stockGoods.map(([good, qty]) => {
                      const pct = maxStockQty > 0 ? Math.max(8, Math.round((qty / maxStockQty) * 100)) : 0;
                      const swatch = hexToCss(COMMODITY_HEX[good.toLowerCase()], "#d8a956");
                      return (
                        <div key={good} class="eridu-stock-row">
                          <span class="eridu-stock-lbl">
                            <i style={`background:${swatch};color:${swatch}`} />
                            <span>{humanizeName(good)}</span>
                          </span>
                          <span class="eridu-stock-track">
                            <em style={`width:${pct}%;background:${swatch}`} />
                          </span>
                          <b class="eridu-stock-val">{fmtCompact(qty)}</b>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Latest Board Post Preview */}
            {agent.boardPost && (
              <div class="eridu-card-sec">
                <div class="eridu-card-sec-head">
                  <span>Latest Board Notice</span>
                  <small>Day {agent.boardPost.day}</small>
                </div>
                <p class="eridu-card-quote">“{agent.boardPost.text}”</p>
              </div>
            )}
          </div>
        ) : profileTab === "policies" ? (
          <div class="eridu-card-body policies">
            {agent.policies.length === 0 ? (
              <p class="eridu-muted-sub">No policies written yet on Day {frame.day}.</p>
            ) : (
              agent.policies.map((p) => {
                const open = expandedRuleId === p.id;
                return (
                  <div key={p.id} class={`eridu-pol-row${p.firedToday > 0 ? " is-fired" : ""}`}>
                    <div class="eridu-pol-row-top">
                      <span class="eridu-pol-num">#{p.orderIndex + 1}</span>
                      <b>{humanizeName(p.name)}</b>
                      {p.firedToday > 0 ? (
                        <span class="badge-run">Ran ×{p.firedToday}</span>
                      ) : p.refusedToday > 0 ? (
                        <span class="badge-ref">Refused ×{p.refusedToday}</span>
                      ) : (
                        <span class="badge-idle">{p.paused ? "Paused" : "Idle"}</span>
                      )}
                    </div>
                    <div class="eridu-pol-row-sub">
                      <span>{p.actions.length > 0 ? p.actions.map((a) => a.summary).join(" · ") : p.doText}</span>
                      <button type="button" class="eridu-text-btn" onClick={() => setExpandedRuleId(open ? null : p.id)}>
                        {open ? "Hide" : "Rule"}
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
        ) : (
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
  /** Optional run base ID (e.g. `runs/...`) for embedded Wake Trace forensics inside the Citizen Dossier. */
  runBase?: string;
  /** Optional flag indicating ERIDU_PRIVATE=1 raw attempt disclosure is enabled. */
  privateMode?: boolean;
  /** Optional callback to jump the simulation timeline to a specific day from the Dossier Wake Trace. */
  onJumpDay?: (day: number) => void;
  /** Optional explicit theme for the hub subtree. Omit to inherit from any ancestor `[data-theme]` (`:root` defaults to dark). */
  theme?: "dark" | "light";
  /** Optional: when provided, a ☀/☾ toggle is rendered in the hub header. */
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
    const target = paradeRef.current.querySelector<HTMLButtonElement>(`button[data-parade-seat="${CSS.escape(selectedSeat)}"]`);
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

  const handleStatusChip = (status: "awake" | "asleep") => {
    setParadeStatus((prev) => (prev === status ? "all" : status));
  };

  return (
    <div
      class="eridu-frosted-backdrop"
      data-theme={theme}
      role="dialog"
      aria-modal="false"
      aria-label="ERiDU Agent Civilization Hub"
    >
      <div class="eridu-hub-container">
        {/* Pet-Society / MMO Panoramic "ERIDU — Agent Civilization" Banner */}
        <header class="eridu-pano-banner">
          <div class="eridu-pano-top">
            <div class="eridu-pano-brand">
              <span class="eridu-pano-crest">ERIDU</span>
              <div class="eridu-pano-titles">
                <h1>Agent Civilization</h1>
                <p>
                  <b>{frame.agentCount}</b> Citizens · Day <b>{frame.day}</b>/{frame.totalDays} · <b>{frame.totalPolicies}</b> Policies · <b>{fmtCompact(frame.score)}</b> Score
                </p>
              </div>
            </div>

            <nav class="eridu-hub-nav" aria-label="Civilization views">
              {([
                ["citizens", "Citizens"],
                ["board", `Board (${boardPosts.length})`],
                ["messages", "Connections"],
                ["policies", "Policy Web"],
                ["trade", "Trade Web"],
              ] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  class={`eridu-hub-tab${activeSection === id ? " is-active" : ""}`}
                  onClick={() => onChangeSection(id)}
                >
                  {label}
                </button>
              ))}
            </nav>

            <div class="eridu-hub-actions">
              {onToggleTheme && (
                <button
                  type="button"
                  class="eridu-hub-theme-btn"
                  onClick={onToggleTheme}
                  title={theme === "light" ? "Switch to dark basalt" : "Switch to light travertine"}
                  aria-label={theme === "light" ? "Switch to dark theme" : "Switch to light theme"}
                >
                  {theme === "light" ? "☾" : "☀"}
                </button>
              )}
              <button
                type="button"
                class="eridu-minimize-hub-btn"
                onClick={onClose}
                title="Return to live 3D City (Esc)"
              >
                <span>Back to 3D</span>
                <b>×</b>
              </button>
            </div>
          </div>

          <div class="eridu-pano-zig" aria-hidden="true" />

          {/* Parade Sort / Filter Bar + Visible Count + Smooth Horizontal Scroll Controls */}
          <div class="eridu-parade-controls" aria-label="Citizens parade controls">
            <div class="eridu-parade-filters" role="group" aria-label="Sort and filter citizens">
              <button
                type="button"
                class={`eridu-parade-chip${paradeSort === "rank" ? " is-active" : ""}`}
                onClick={() => handleSortChip("rank")}
                title="Order by Wealth Rank (#1 to #N)"
              >
                Rank
              </button>
              <button
                type="button"
                class={`eridu-parade-chip${paradeSort === "wealth" ? " is-active" : ""}`}
                onClick={() => handleSortChip("wealth")}
                title="Sort by Wealth (click again to flip direction)"
              >
                Wealth{paradeSort === "wealth" ? (paradeSortAsc ? " ↑" : " ↓") : ""}
              </button>
              <button
                type="button"
                class={`eridu-parade-chip${paradeSort === "policies" ? " is-active" : ""}`}
                onClick={() => handleSortChip("policies")}
                title="Sort by Policies count (click again to flip direction)"
              >
                Policies{paradeSort === "policies" ? (paradeSortAsc ? " ↑" : " ↓") : ""}
              </button>
              <span class="eridu-parade-sep" aria-hidden="true" />
              <button
                type="button"
                class={`eridu-parade-chip is-status${paradeStatus === "awake" ? " is-active" : ""}`}
                onClick={() => handleStatusChip("awake")}
                title="Filter to Awake citizens"
              >
                <i class="eridu-status-dot is-awake" />
                <span>Awake</span>
                <em>{awakeCount}</em>
              </button>
              <button
                type="button"
                class={`eridu-parade-chip is-status${paradeStatus === "asleep" ? " is-active" : ""}`}
                onClick={() => handleStatusChip("asleep")}
                title="Filter to Asleep (autopilot) citizens"
              >
                <i class="eridu-status-dot is-asleep" />
                <span>Asleep</span>
                <em>{asleepCount}</em>
              </button>
            </div>

            <div class="eridu-parade-nav">
              <span class="eridu-parade-count" data-testid="parade-count-badge">
                {paradeAgents.length === frame.agents.length
                  ? `Showing ${frame.agents.length} Citizens`
                  : `Showing ${paradeAgents.length} / ${frame.agents.length} Citizens`}
              </span>
              <div class="eridu-parade-scroll-btns" role="group" aria-label="Scroll citizens parade">
                <button
                  type="button"
                  class="eridu-parade-arrow"
                  disabled={!canScrollLeft}
                  onClick={() => scrollParadeBy(-340)}
                  aria-label="Scroll citizens left"
                  title="Scroll parade left"
                >
                  ◀
                </button>
                <button
                  type="button"
                  class="eridu-parade-arrow"
                  disabled={!canScrollRight}
                  onClick={() => scrollParadeBy(340)}
                  aria-label="Scroll citizens right"
                  title="Scroll parade right"
                >
                  ▶
                </button>
              </div>
            </div>
          </div>

          {/* Illuminated courtyard diorama: standing 2.5D mannequins on a cedar & limestone terrace */}
          <div class={`eridu-parade-shell${canScrollLeft ? " has-fade-left" : ""}${canScrollRight ? " has-fade-right" : ""}`}>
            <div
              ref={paradeRef}
              class="eridu-pano-parade"
              role="listbox"
              aria-label="Eridu citizens parade"
              onScroll={syncParadeScroll}
            >
              <div class="eridu-pano-skyline" aria-hidden="true" />
              <div class="eridu-pano-terrace" aria-hidden="true" />
              <div class="eridu-pano-pawns">
                {paradeAgents.length === 0 ? (
                  <div class="eridu-parade-empty">
                    <span>No {paradeStatus} citizens on Day {frame.day}.</span>
                    <button type="button" class="eridu-parade-reset" onClick={() => setParadeStatus("all")}>
                      Show all {frame.agents.length}
                    </button>
                  </div>
                ) : (
                  paradeAgents.map((a) => {
                    const id = identities.get(a.seat);
                    const isSel = selectedSeat === a.seat;
                    const rank = rankings.rankBySeat.get(a.seat) ?? a.index + 1;
                    const activeToday = Boolean(
                      a.awake && (a.firingsToday > 0 || a.boardPost?.updatedToday || (a.recentActions?.some((r) => r.day === frame.day) ?? false)),
                    );
                    const statusCls = !a.awake ? "is-asleep" : activeToday ? "is-active" : "is-awake";
                    const statusLabel = !a.awake ? "Asleep · autopilot" : activeToday ? "Awake · active today" : "Awake";
                    return (
                      <button
                        key={a.seat}
                        type="button"
                        data-parade-seat={a.seat}
                        class={`eridu-parade-pawn${isSel ? " is-selected" : ""}`}
                        onClick={() => handleOpenPlayerCard(a.seat, false)}
                        title={agentHoverTitle(
                          id?.nickname ?? a.displayName,
                          canonicalAgentId(a, a.seat),
                          `Rank #${rank} · ${fmtCompact(a.wealth)} wealth · ${a.policyCount} policies · ${statusLabel}`,
                        )}
                      >
                        {rank <= 3 && (
                          <span class={`eridu-rank-medal rank-${rank}`} aria-label={`Rank ${rank}`}>
                            #{rank}
                          </span>
                        )}
                        <MannequinAvatarSvg
                          seat={a.seat}
                          index={a.index}
                          specialization={a.specialization}
                          awake={a.awake}
                          variant="banner"
                          size={54}
                          selected={isSel}
                        />
                        <span class="eridu-parade-name">
                          <i class={`eridu-status-dot ${statusCls}`} title={statusLabel} />
                          <span>{id?.nickname ?? a.displayName}</span>
                          <em class="eridu-parade-seat">A{agentSeatNumber(a.seat, a.index)}</em>
                        </span>
                        <span class="eridu-parade-meta">
                          <span class="is-wealth">{fmtCompact(a.wealth)}</span>
                          <span class="is-pol">{a.policyCount}p</span>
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
                    <span class="eridu-lobby-hint">Select any citizen to open their Player Card, Chats, Policies &amp; Wake Trace</span>
                    <input
                      type="search"
                      class="eridu-lobby-search"
                      placeholder="Filter by color name, Agent-N, or trade…"
                      value={searchText}
                      onInput={(e) => setSearchText((e.currentTarget as HTMLInputElement).value)}
                    />
                  </div>
                  <div class="eridu-citizen-grid">
                    {filteredAgents.map((a) => {
                      const id = identities.get(a.seat);
                      const outfit = getAgentOutfit(a.seat, a.specialization);
                      const rank = rankings.rankBySeat.get(a.seat) ?? a.index + 1;
                      return (
                        <article
                          key={a.seat}
                          class="eridu-mini-card"
                          style={`--agent-accent:${id?.baseHex ?? "#e2b466"}`}
                          title={agentHoverTitle(id?.nickname ?? a.displayName, canonicalAgentId(a, a.seat), `Rank #${rank} · ${a.rankTitle || outfit.craftLabel}`)}
                          onClick={() => handleOpenPlayerCard(a.seat, false)}
                        >
                          <div class="eridu-mini-card-avatar" style={`--agent-accent:${id?.baseHex ?? "#e2b466"}`}>
                            {rank <= 3 && <span class={`eridu-rank-medal sm rank-${rank}`}>#{rank}</span>}
                            <MannequinAvatarSvg
                              seat={a.seat}
                              index={a.index}
                              specialization={a.specialization}
                              awake={a.awake}
                              variant="card"
                              size={62}
                            />
                          </div>
                          <div class="eridu-mini-card-info">
                            <div class="eridu-mini-card-top">
                              <i class="eridu-color-dot sm" style={`background:${id?.baseHex ?? "#e2b466"};color:${id?.baseHex ?? "#e2b466"}`} />
                              <b>{id?.nickname ?? a.displayName}</b>
                              <span class="eridu-canonical-id sm">{canonicalAgentId(a, a.seat)}</span>
                              <span class={`eridu-mini-rank${rank <= 3 ? ` is-top-${rank}` : ""}`}>#{rank}</span>
                            </div>
                            <span class="eridu-mini-role">{a.rankTitle || outfit.craftLabel}</span>
                            <div class="eridu-mini-metrics">
                              <span><b>{fmtCompact(a.wealth)}</b> wealth</span>
                              <span><b>{a.policyCount}</b> pol</span>
                            </div>
                          </div>
                          <button
                            type="button"
                            class="eridu-mini-chat-btn"
                            title={`Open ${id?.nickname}'s Chats`}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenPlayerCard(a.seat, true);
                            }}
                          >
                            💬
                          </button>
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
                  <h2>Town Notice Board</h2>
                  <p>Public proclamations &amp; offers posted across Eridu up to Day {frame.day}</p>
                </div>
                <span class="eridu-net-day-pill">{boardPosts.length} posts</span>
              </div>
              <div class="eridu-board-feed">
                {boardPosts.length === 0 ? (
                  <div class="eridu-empty-state">
                    <b>No board posts on Day {frame.day}</b>
                    <p>Scrub forward along the Day timeline below to read notices posted by citizens.</p>
                  </div>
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
                                  size={40}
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
                            {post.updatedToday && <span class="eridu-new-pill">Today</span>}
                            <button
                              type="button"
                              class="eridu-pill-btn sm"
                              onClick={() => handleOpenPlayerCard(post.seat, true)}
                            >
                              Chats
                            </button>
                          </div>
                        </header>
                        <p class="eridu-board-text">{post.text}</p>
                        {post.readers.length > 0 && (
                          <div class="eridu-board-readers">
                            <span>Seen by:</span>
                            {post.readers.slice(0, 10).map((r) => {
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
                                  {ra && (
                                    <MannequinAvatarSvg seat={ra.seat} index={ra.index} specialization={ra.specialization} awake={ra.awake} variant="avatar" size={18} />
                                  )}
                                  <span>{ri?.nickname ?? r}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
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
