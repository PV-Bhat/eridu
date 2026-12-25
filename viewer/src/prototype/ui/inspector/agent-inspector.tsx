// Extracted from prototype/index.tsx in Sprint 8 Phase 0 (pure move).
import { agentName } from "../../../names";
import { buildAgentIdentityMap, getAgentColorIdentity } from "../../agent-palette";
import { GoodIcon, GOOD_LABELS, type GoodId } from "../../assets/icons";
import { FocusedPlayerCard } from "../../cards/player-card";
import { buildingMixFromRoles, commodityColor, formatCompact, formatDeliveryLabel, humanizeIdentifier, humanizePolicyName, pluralize, STOCK_GOOD_ORDER, type CharacterCardTab, type PieSlice, type ZoneSummary } from "../../hud-model";
import { PolicyInspectorTab } from "../../policy/policy-inspector-tab";
import { BUILDING_ROLES, DEFAULT_ARCHITECTURAL_STYLE, MAX_BUILDING_LEVEL, type AgentActionLogItem, type AgentChatMessage, type AgentDistrictData, type ArchitecturalStyleId, type ResearchDayFrame, type RoleAggregate } from "../../types";
import { EastScopeBar } from "../east-scope";
import { createLazyModal } from "../kit/lazy-modal";
import { TabsList, TabsTrigger } from "../primitives";
import { LevelProgressionTrack } from "./level-track";
import { lazy, Suspense } from "preact/compat";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { LiveGameSnapshot } from "../../live/live-client";

const LazyDecreeDesk = lazy(() =>
  import("../../live/decree-desk").then((m) => ({ default: m.DecreeDesk })),
);
const LazyDecreeHistoryList = lazy(() =>
  import("../../live/decree-desk").then((m) => ({ default: m.DecreeHistoryList })),
);

import type { AgentWakeTracePanel as AgentWakeTracePanelType } from "../../wake-trace";
const AgentWakeTracePanel = createLazyModal<Parameters<typeof AgentWakeTracePanelType>[0]>(
  () => import("../../wake-trace").then((m) => m.AgentWakeTracePanel),
  "Wake Trace",
);

const RPG_ACTION_BADGE: Record<AgentActionLogItem["kind"], { label: string; cls: string }> = {
  built: { label: "+ BUILT", cls: "chg-built" },
  upgraded: { label: "↑ UPGRADED", cls: "chg-upgraded" },
  removed: { label: "× REMOVED", cls: "chg-removed" },
  transfer: { label: "→ SENT / SOLD", cls: "chg-transfer" },
  "policy-new": { label: "★ NEW POLICY", cls: "chg-pol-new" },
  "policy-edit": { label: "✎ EDITED", cls: "chg-pol-edit" },
  "policy-del": { label: "× DEL POLICY", cls: "chg-pol-del" },
  message: { label: "✉ TALK", cls: "chg-msg" },
  refused: { label: "! REFUSED", cls: "chg-refused" },
  other: { label: "• ACTION", cls: "chg-other" },
};

/** Pure SVG Pie Chart (Cities: Skylines District / Outside Connections / City Information style). */
function MiniPieChart({ slices, size = 58 }: { slices: readonly PieSlice[]; size?: number }) {
  const nonZero = slices.filter((s) => s.value > 0);
  const total = nonZero.reduce((sum, s) => sum + s.value, 0);
  const r = size / 2 - 2;
  const cx = size / 2;
  const cy = size / 2;

  if (total <= 0) {
    return (
      <svg class="obs-pie" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={cx} cy={cy} r={r} fill="rgba(148, 163, 184, 0.16)" stroke="rgba(148, 163, 184, 0.35)" stroke-width="1" />
      </svg>
    );
  }
  if (nonZero.length === 1) {
    return (
      <svg class="obs-pie" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={cx} cy={cy} r={r} fill={nonZero[0]!.color} stroke="#0f172a" stroke-width="1">
          <title>{`${nonZero[0]!.label}: ${nonZero[0]!.value.toLocaleString("en-US")} (100%)`}</title>
        </circle>
      </svg>
    );
  }
  let angle = -Math.PI / 2;
  return (
    <svg class="obs-pie" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      {nonZero.map((s) => {
        const sweep = (s.value / total) * Math.PI * 2;
        const a0 = angle;
        const a1 = angle + sweep;
        angle = a1;
        const x0 = cx + r * Math.cos(a0);
        const y0 = cy + r * Math.sin(a0);
        const x1 = cx + r * Math.cos(a1);
        const y1 = cy + r * Math.sin(a1);
        const large = sweep > Math.PI ? 1 : 0;
        const d = `M ${cx} ${cy} L ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)} Z`;
        return (
          <path d={d} fill={s.color} stroke="#0f172a" stroke-width="0.9">
            <title>{`${s.label}: ${s.value.toLocaleString("en-US")} (${Math.round((s.value / total) * 100)}%)`}</title>
          </path>
        );
      })}
    </svg>
  );
}

/** Cities: Skylines Average Building Level Segmented Bars (L1..L4) + Building-Mix Pie Chart block. */
function ZoneLevelAndPieBlock({ zones }: { zones: readonly ZoneSummary[] }) {
  const pieSlices = useMemo(
    () => zones.map((z) => ({ label: z.label, value: z.count, color: z.color })),
    [zones],
  );
  return (
    <div class="obs-cs-mix">
      <div class="obs-lvl-bars">
        <div class="obs-cs-sub">Average Building Level</div>
        {zones.map((z) => (
          <div class="obs-lvl-row" title={`${z.label}: ${z.count.toLocaleString("en-US")} buildings · avg L${z.avgLevel.toFixed(1)}`}>
            <span class="obs-lvl-dot" style={`background:${z.color}`} />
            <span class="obs-lvl-name">{z.label}</span>
            <div class="obs-lvl-segs">
              {Array.from({ length: z.maxCap }, (_, i) => {
                const fill = Math.max(0, Math.min(1, z.avgLevel - i));
                return (
                  <span class="obs-lvl-seg">
                    <i style={`width:${Math.round(fill * 100)}%;background:${z.color}`} />
                  </span>
                );
              })}
            </div>
            <b class="obs-lvl-num">{z.count > 0 ? `L${z.avgLevel.toFixed(1)}` : "–"}</b>
          </div>
        ))}
      </div>
      <div class="obs-mix-pie">
        <div class="obs-cs-sub">Building Mix</div>
        <MiniPieChart slices={pieSlices} size={62} />
      </div>
    </div>
  );
}

export type EastFolioTab = "activity" | "policies" | "messages" | "assets";

function mapLegacyCardTabToFolio(tab: CharacterCardTab): EastFolioTab {
  if (tab === "policies") return "policies";
  if (tab === "talk" || tab === "board") return "messages";
  if (tab === "signals") return "assets";
  return "activity";
}

function mapFolioToLegacyCardTab(tab: EastFolioTab): CharacterCardTab {
  if (tab === "policies") return "policies";
  if (tab === "messages") return "talk";
  if (tab === "assets") return "signals";
  return "trace";
}

/** Archival Atlas East Folio — Citizen Inspector Sheet (368px, hairline-divided, progressive disclosure). */
export function AgentInspectorDrawer({
  act2,
  agent,
  frame,
  activeStyle = DEFAULT_ARCHITECTURAL_STYLE,
  levelPreviewOverride = null,
  onPreviewLevel,
  initialTab = "trace",
  focusMessageId = null,
  selectedPolicyId,
  onSelectPolicy,
  onHoverPolicy,
  onJumpSeat,
  onFocus,
  followCam = false,
  onToggleFollowCam,
  onOpenPlayerCard,
  runBase,
  privateMode = false,
  onJumpDay,
  onActiveTabChange,
  inAgentsLens = false,
  totalMessages = null,
  onSwitchToAllAgents,
  onCollapse,
  onClose,
  liveGame = null,
}: {
  agent: AgentDistrictData;
  frame: ResearchDayFrame;
  activeStyle?: ArchitecturalStyleId;
  levelPreviewOverride?: number | null;
  onPreviewLevel?: (lvl: number) => void;
  initialTab?: CharacterCardTab;
  focusMessageId?: string | null;
  selectedPolicyId: string | null;
  onSelectPolicy: (id: string | null) => void;
  onHoverPolicy?: (id: string | null) => void;
  onJumpSeat: (seat: string, tab?: CharacterCardTab, focusMessageId?: string | null) => void;
  onFocus: () => void;
  followCam?: boolean;
  onToggleFollowCam?: () => void;
  onOpenPlayerCard?: (openChats?: boolean) => void;
  runBase?: string;
  privateMode?: boolean;
  onJumpDay?: (day: number) => void;
  onActiveTabChange?: (tab: EastFolioTab) => void;
  inAgentsLens?: boolean;
  totalMessages?: number | null;
  onSwitchToAllAgents?: () => void;
  onCollapse?: () => void;
  onClose: () => void;
  act2: boolean;
  liveGame?: {
    game: LiveGameSnapshot;
    sessionToken: string | null;
    onDecreeChanged: () => void;
  } | null;
}) {
  const [folioTab, setFolioTab] = useState<EastFolioTab>(() => mapLegacyCardTabToFolio(initialTab));
  const [rawActionsOpen, setRawActionsOpen] = useState<boolean>(() => initialTab === "actions");
  const [boardFocusGlow, setBoardFocusGlow] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const talkListRef = useRef<HTMLDivElement>(null);
  const boardPostRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    onActiveTabChange?.(folioTab);
  }, [folioTab, onActiveTabChange]);

  useEffect(() => {
    if (selectedPolicyId) setFolioTab("policies");
  }, [selectedPolicyId]);

  useEffect(() => {
    setFolioTab(mapLegacyCardTabToFolio(initialTab));
    if (initialTab === "actions") setRawActionsOpen(true);
    else if (initialTab === "trace") setRawActionsOpen(false);
  }, [agent.seat, initialTab, focusMessageId]);

  useEffect(() => {
    if (!rawActionsOpen || folioTab !== "activity" || initialTab !== "actions") return;
    cardRef.current?.querySelector(".obs-act-group.completed .obs-act-row")?.scrollIntoView({ block: "nearest" });
  }, [rawActionsOpen, folioTab, agent.seat, frame.day, initialTab]);

  useEffect(() => {
    if (folioTab !== "messages" || !focusMessageId || focusMessageId.startsWith("board:")) return;
    const host = talkListRef.current;
    if (!host) return;
    const el = Array.from(host.querySelectorAll<HTMLElement>("[data-msg-id]"))
      .find((node) => node.dataset.msgId === focusMessageId);
    if (el) el.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [folioTab, focusMessageId, agent.seat]);

  useEffect(() => {
    if (folioTab === "messages" && focusMessageId === `board:${agent.seat}`) {
      setBoardFocusGlow(true);
      boardPostRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
      const timer = window.setTimeout(() => setBoardFocusGlow(false), 4000);
      return () => window.clearTimeout(timer);
    }
    setBoardFocusGlow(false);
    return undefined;
  }, [folioTab, focusMessageId, agent.seat]);

  const zones = useMemo(() => buildingMixFromRoles(agent.roles ?? {}), [agent.roles]);
  const nonZeroRoles = useMemo(
    () => BUILDING_ROLES.map((r) => agent.roles?.[r]).filter((agg): agg is RoleAggregate => !!agg && agg.count > 0),
    [agent.roles],
  );
  const identityMap = useMemo(() => buildAgentIdentityMap(frame.agents), [frame.agents]);
  const agentIdentity = identityMap.get(agent.seat);
  const colorCss = agentIdentity?.baseHex ?? `#${agent.colorHex.toString(16).padStart(6, "0")}`;
  // Agent Talk bubbles (outgoing right-aligned, incoming left-aligned)
  const agentMessages = useMemo(() => {
    const all = frame.messages ?? [];
    return all
      .filter((m) => m.from === agent.seat || m.to.includes(agent.seat) || m.broadcast)
      .sort((a, b) => b.day - a.day);
  }, [frame.messages, agent.seat]);

  const boardPost = useMemo(
    () => agent.boardPost ?? frame.boardPosts?.find((p) => p.seat === agent.seat) ?? null,
    [agent.boardPost, frame.boardPosts, agent.seat],
  );
  const actions = agent.recentActions ?? [];
  const refusedActions = useMemo(
    () => actions.filter((a) => a.kind === "refused" || !!a.reason),
    [actions],
  );
  const completedActions = useMemo(
    () => actions.filter((a) => a.kind !== "refused" && !a.reason),
    [actions],
  );
  const inventoryGoods = useMemo(
    () => STOCK_GOOD_ORDER.map((g) => ({ good: g, qty: agent.stock?.[g] ?? 0, color: commodityColor(g) })),
    [agent.stock],
  );

  const seatColorMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of frame.agents) map.set(a.seat, getAgentColorIdentity(a.seat,a.index).baseHex);
    return map;
  }, [frame.agents]);

  // Agent Messages grouped cleanly by day (Day 9, Day 8, ...)
  const messagesByDay = useMemo(() => {
    const groups: Array<{ day: number; items: AgentChatMessage[] }> = [];
    for (const m of agentMessages.slice(0, 60)) {
      const last = groups[groups.length - 1];
      if (last && last.day === m.day) last.items.push(m);
      else groups.push({ day: m.day, items: [m] });
    }
    return groups;
  }, [agentMessages]);

  return (
    <div ref={cardRef} tabIndex={-1} class={`obs-inspector rpg-card ef-folio${expanded ? " is-expanded" : ""}`} role="region" aria-label={`${agent.displayName} citizen folio`}>
      {/* 0. Shared East Scope Bar (› collapse always present; × deselect & close) */}
      <EastScopeBar
        mode="agent"
        inAgentsLens={inAgentsLens}
        agent={{
          seat: agent.seat,
          index: agent.index,
          nickname: agentIdentity?.nickname ?? agent.displayName,
        }}
        totalMessages={totalMessages}
        hasSelection
        onSelectAgentMode={() => {}}
        onSelectAllMode={onSwitchToAllAgents}
        onCollapse={onCollapse ?? onClose}
        onDeselectClose={onClose}
      />

      <FocusedPlayerCard frame={frame} agent={agent} act2={act2} following={followCam} expanded={expanded}
        onFollow={onToggleFollowCam ?? onFocus}
        onStep={seat => { cardRef.current?.scrollTo(0, 0); onJumpSeat(seat, mapFolioToLegacyCardTab(folioTab)); }}
        onTab={tab => {
          setFolioTab(tab);
          requestAnimationFrame(() => cardRef.current?.querySelector(".ef-tabs")?.scrollIntoView({ block: "start" }));
        }}
        onFolio={() => setExpanded((v) => !v)} />

      {liveGame && (
        <Suspense fallback={null}>
          <LazyDecreeDesk
            seat={agent.seat}
            nickname={agentIdentity?.nickname ?? agent.displayName}
            game={liveGame.game}
            sessionToken={liveGame.sessionToken}
            seatNicknames={
              new Map(frame.agents.map((a) => [a.seat, identityMap.get(a.seat)?.nickname ?? a.displayName]))
            }
            onDecreeChanged={liveGame.onDecreeChanged}
          />
        </Suspense>
      )}

      {/* 4. Crisp 4-Tab Underline Navigation (shadcn TabsList — ZERO bordered pill boxes) */}
      <TabsList label="Citizen folio sections" className="ef-tabs">
        <TabsTrigger active={folioTab === "activity"} onClick={() => setFolioTab("activity")}>
          Activity
        </TabsTrigger>
        <TabsTrigger active={folioTab === "policies"} count={agent.policies.length} onClick={() => setFolioTab("policies")}>
          Policies
        </TabsTrigger>
        <TabsTrigger active={folioTab === "messages"} count={agentMessages.length} onClick={() => setFolioTab("messages")}>
          Messages
        </TabsTrigger>
        <TabsTrigger active={folioTab === "assets"} onClick={() => setFolioTab("assets")}>
          Assets
        </TabsTrigger>
      </TabsList>

      {/* TAB 1: ACTIVITY (UK AISI Wake Trace immediately beneath main TabsList + collapsible Raw Day Actions disclosure below) */}
      {folioTab === "activity" && (
        <section class="obs-rpg-body ef-body-activity" aria-label="Citizen activity and wake trace">
          <AgentWakeTracePanel
            seat={agent.seat}
            day={frame.day}
            agent={agent}
            frame={frame}
            runBase={runBase}
            totalDays={frame.totalDays}
            privateMode={privateMode}
            onJumpDay={onJumpDay}
          />
          <div class="ef-raw-actions-disclosure">
            <button
              type="button"
              class="ui-collapsible-trigger"
              aria-expanded={rawActionsOpen}
              onClick={() => setRawActionsOpen((v) => !v)}
            >
              <span>Raw day actions ({actions.length})</span>
              <span aria-hidden="true">{rawActionsOpen ? "▴" : "▾"}</span>
            </button>
            {rawActionsOpen && (
              <div class="ef-actions-wrap">
                {(agent.pendingBuildsToday || agent.pendingUpgradesToday) ? (
                  <div class="obs-construction-banner">
                    <span>Under construction today:</span>
                    {!!agent.pendingBuildsToday && <b>+{pluralize(agent.pendingBuildsToday, "build")}</b>}
                    {!!agent.pendingUpgradesToday && <b>↑{pluralize(agent.pendingUpgradesToday, "upgrade")}</b>}
                  </div>
                ) : null}
                {Boolean(frame.eventsUnavailable) && actions.length === 0 ? (
                  <p class="obs-muted pad">Event data unavailable for Day {frame.day} — action log suppressed.</p>
                ) : actions.length === 0 ? (
                  <p class="obs-muted pad">No recorded action log entries for {agent.displayName} on Day {frame.day}.</p>
                ) : (
                  <div class="obs-actions-list">
                    {refusedActions.length > 0 && (
                      <div class="obs-act-group refused">
                        <div class="obs-act-group-head">
                          <span>Refused ({refusedActions.length})</span>
                          <small>Blocked by rules or resources</small>
                        </div>
                        {refusedActions.slice(0, 20).map((act) => {
                          const badge = RPG_ACTION_BADGE[act.kind] ?? RPG_ACTION_BADGE.refused;
                          return (
                            <div class="obs-act-row chg-refused">
                              <div class="obs-act-top">
                                <span class={`obs-act-badge ${badge.cls}`}>{badge.label}</span>
                                <span class={`obs-act-src ${act.source}`}>
                                  {act.source === "auto" ? humanizePolicyName(act.sourceLabel || act.source) : humanizeIdentifier(act.sourceLabel || act.source)}
                                </span>
                                <span class="obs-feed-day">d{act.day}</span>
                              </div>
                              {act.reason && <div class="obs-refusal-lead">{humanizeIdentifier(act.reason)}</div>}
                              <div class="obs-act-detail muted">{humanizeIdentifier(act.detail)}</div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {completedActions.length > 0 && (
                      <div class="obs-act-group completed">
                        <div class="obs-act-group-head">
                          <span>Completed ({completedActions.length})</span>
                          <small>Policies &amp; manual turns</small>
                        </div>
                        {completedActions.slice(0, 45).map((act) => {
                          const badge = RPG_ACTION_BADGE[act.kind] ?? RPG_ACTION_BADGE.other;
                          return (
                            <div class={`obs-act-row ${badge.cls}`}>
                              <div class="obs-act-top">
                                <span class={`obs-act-badge ${badge.cls}`}>{badge.label}</span>
                                <span class={`obs-act-src ${act.source}`}>
                                  {act.source === "auto" ? humanizePolicyName(act.sourceLabel || act.source) : humanizeIdentifier(act.sourceLabel || act.source)}
                                </span>
                                <span class="obs-feed-day">d{act.day}</span>
                              </div>
                              <div class="obs-act-detail">{humanizeIdentifier(act.detail)}</div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {/* TAB 2: MESSAGES (Pinned Public Board Statement + Day-Grouped Messages) */}
      {folioTab === "messages" && (
        <section class="obs-rpg-body talk-tab" aria-label="Citizen Messages and Board">
          {liveGame && (
            <Suspense fallback={null}>
              <LazyDecreeHistoryList
                seat={agent.seat}
                gameId={liveGame.game.game_id}
                sessionToken={liveGame.sessionToken}
                decrees={liveGame.game.decrees}
                onChanged={liveGame.onDecreeChanged}
              />
            </Suspense>
          )}
          {boardPost && boardPost.text.trim() && (
            <div
              ref={boardPostRef}
              data-board-seat={agent.seat}
              class={`ef-board-pin${boardFocusGlow ? " is-focused-msg" : ""}`}
            >
              <div class="ef-board-pin-head">
                <span class="ef-board-pin-lbl">Board · v{boardPost.version}</span>
                <span class="ef-board-pin-meta">
                  Day {boardPost.day} · {pluralize(boardPost.readers.length, "reader")}
                </span>
              </div>
              <p class="ef-board-pin-text">{boardPost.text}</p>
            </div>
          )}
          {Boolean(frame.eventsUnavailable) && agentMessages.length === 0 ? (
            <p class="obs-muted pad">Event data unavailable for Day {frame.day} — messages suppressed.</p>
          ) : agentMessages.length === 0 ? (
            <p class="obs-muted pad">No direct messages or broadcasts involving {agent.displayName} up to Day {frame.day}.</p>
          ) : (
            <div class="obs-chat-stream" ref={talkListRef}>
              {messagesByDay.map((grp) => (
                <div key={grp.day} class="obs-chat-day-group">
                  <div class="obs-chat-day-sep"><span>Day {grp.day}</span></div>
                  {grp.items.map((m) => {
                    const outgoing = m.from === agent.seat;
                    const isFocused = !!focusMessageId && m.id === focusMessageId;
                    const deliveryEntries = Object.entries(m.delivery ?? {});
                    const proved = deliveryEntries.some(([, st]) => st === "shown");
                    const statusBadge = formatDeliveryLabel(deliveryEntries[0]?.[1], proved, m.broadcast);
                    const senderIdent = identityMap.get(m.from);
                    const senderColor = senderIdent?.baseHex ?? seatColorMap.get(m.from) ?? "#24476e";
                    const formatActor = (seatId: string, fallbackName?: string) => {
                      const id = identityMap.get(seatId);
                      const canon = agentName(seatId);
                      if (id?.nickname && id.nickname !== canon) return `${id.nickname} (${canon})`;
                      return fallbackName || canon;
                    };
                    const senderLabel = formatActor(m.from);
                    const selfLabel = formatActor(agent.seat, agent.displayName);
                    return (
                      <div
                        key={m.id}
                        data-msg-id={m.id}
                        class={`obs-chat-bubble ${outgoing ? "out" : "in"}${isFocused ? " is-focused-msg" : ""}`}
                        style={outgoing ? `--bubble-accent:${colorCss}` : undefined}
                      >
                        <div class="cb-meta">
                          {outgoing ? (
                            <span class="cb-who">
                              <i class="obs-swatch sm" style={`background:${colorCss}`} />
                              <b>{selfLabel}</b> →{" "}
                              {m.broadcast ? (
                                <b>All</b>
                              ) : (
                                m.to.map((s, idx) => {
                                  const toIdent = identityMap.get(s);
                                  return (
                                    <>
                                      {idx > 0 ? ", " : ""}
                                      <button type="button" class="obs-inline-jump cb-peer" onClick={() => onJumpSeat(s, "talk")}>
                                        <i class="obs-swatch sm" style={`background:${toIdent?.baseHex ?? seatColorMap.get(s) ?? "#6e6253"}`} />
                                        {formatActor(s)}
                                      </button>
                                    </>
                                  );
                                })
                              )}
                            </span>
                          ) : (
                            <span class="cb-who">
                              <button type="button" class="obs-inline-jump cb-peer" onClick={() => onJumpSeat(m.from, "talk")}>
                                <i class="obs-swatch sm" style={`background:${senderColor}`} />
                                {senderLabel}
                              </button>
                              {m.broadcast ? " → All" : <> → <b>{selfLabel}</b></>}
                            </span>
                          )}
                          <span class="cb-right">
                            <em class={`cb-proof${proved ? " proved" : m.broadcast ? " bcast" : ""}`}>{statusBadge}</em>
                          </span>
                        </div>
                        <p class="cb-text">{m.text}</p>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB 3: POLICIES — Unified East-sheet policy inspector (§4.1–4.3) */}
      {folioTab === "policies" && (
        <PolicyInspectorTab
          agent={agent}
          frame={frame}
          selectedPolicyId={selectedPolicyId}
          onSelectPolicy={onSelectPolicy}
          onHoverPolicy={onHoverPolicy}
          onJumpSeat={(seat) => onJumpSeat(seat, "policies")}
        />
      )}

      {/* TAB 4: ASSETS (Buildings, Stockpile, District Tier & Active Signals) */}
      {folioTab === "assets" && (
        <div class="obs-rpg-body signals-tab">
          <section class="obs-sec">
            <div class="obs-sec-head">
              <h4>Active Signals ({agent.signals.length})</h4>
              <span>{agent.signals.filter((s) => s.on).length} on</span>
            </div>
            {agent.signals.length === 0 ? (
              <p class="obs-muted">No compiled signals defined yet.</p>
            ) : (
              <div class="obs-sig-list">
                {agent.signals.map((s) => (
                  <div class={`obs-sig-item${s.on ? " on" : ""}${s.broken ? " broken" : ""}`}>
                    <div class="obs-sig-top">
                      <span class={`sig-kind k-${s.kind}`}>{s.kind}</span>
                      <b>{s.name}</b>
                      <span class="sig-val">{s.valueText}</span>
                      {s.rose && <em class="sig-rose">ROSE</em>}
                    </div>
                    {s.readers.length > 0 && (
                      <div class="obs-reader-chips sm">
                        <span class="obs-muted">Readers:</span>
                        {s.readers.map((r) => (
                          <button type="button" class="obs-reader-chip" onClick={() => onJumpSeat(r, "signals")}>
                            {agentName(r)}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section class="obs-sec">
            <LevelProgressionTrack
              level={Math.max(
                1,
                Math.min(
                  MAX_BUILDING_LEVEL,
                  Math.round(
                    levelPreviewOverride ??
                      Math.max(
                        agent.maxHouseLevel || 1,
                        ...nonZeroRoles.map((r) => r.maxLevel || 1),
                      ),
                  ),
                ),
              )}
              isPreview={levelPreviewOverride != null}
              heading={`${agent.displayName} District Tier`}
              compact
              onPreviewLevel={onPreviewLevel}
            />
          </section>

          <section class="obs-sec">
            <ZoneLevelAndPieBlock zones={zones} />
          </section>

          <section class="obs-sec">
            <div class="obs-sec-head">
              <h4>Buildings by Role</h4>
              <span>{nonZeroRoles.length} active roles</span>
            </div>
            {nonZeroRoles.length === 0 ? (
              <p class="obs-muted">No structures built yet.</p>
            ) : (
              <div class="obs-role-pills">
                {nonZeroRoles.map((agg) => (
                  <span
                    class={`obs-role-pill${agg.starved > 0 ? " starved" : ""}`}
                    title={`${agg.role}: ${agg.count} total, max L${agg.maxLevel}, ${agg.working} working, ${agg.starved} starved, ${agg.idle} idle`}
                  >
                    <span class="r-name">{agg.role}</span>
                    <b>×{formatCompact(agg.count)}</b>
                    <small>L{agg.maxLevel}</small>
                    {agg.starved > 0 && <em class="r-bad">!{agg.starved}</em>}
                  </span>
                ))}
              </div>
            )}
          </section>

          <section class="obs-sec">
            <div class="obs-sec-head">
              <h4>Inventory Stockpiles</h4>
              <span>{formatCompact(agent.coin)} coin</span>
            </div>
            <div class="obs-econ-chips">
              {inventoryGoods.map((g) => (
                <span class={`obs-good-chip${g.qty === 0 ? " zero" : ""}`} key={g.good}>
                  <GoodIcon good={g.good as GoodId} size={24} className={g.qty === 0 ? "depleted" : ""} />
                  <span>{GOOD_LABELS[g.good as GoodId] ?? g.good}</span>
                  <b>{formatCompact(g.qty)}</b>
                </span>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

