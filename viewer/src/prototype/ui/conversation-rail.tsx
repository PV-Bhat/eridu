/**
 * Open Eridu — East-Sheet Conversations Rail (§3.4, §3.5)
 *
 * - Sits cleanly in the shared East sheet rectangle (`right: 12px`, `bottom: calc(var(--dock-h) + 20px)`)
 *   so it NEVER covers the South timeline scrubber.
 * - Consistent scope counts across All / Direct / Board tabs (`"All 252"` unscoped, `"All 109 of 252"` scoped).
 * - Dynamic day-window toggle (`"Day 100"` / `"Days 98–100"`, hidden when data spans one day).
 * - Shows `"Map messages are off"` + `"Show"` banner when `MESSAGES_BOARD` bit is off.
 * - Crest + nickname (`getAgentColorIdentity(...).nickname`) + `Agent-N` mono id.
 * - Collapsed card <= 76px (2-line clamp, zero recipient chips); expanded card shows full text,
 *   2-column recipient list with shape+word delivery status (`Delivered / Queued / Failed / Unknown`),
 *   and `"Sent by policy"` with policy glyph when `byPolicy` is true.
 */

import { memo } from "preact/compat";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { agentName } from "../../names";
import type {
  AgentBoardPost,
  AgentChatMessage,
  AgentDistrictData,
  ResearchDayFrame,
} from "../types";
import { getAgentColorIdentity } from "../agent-palette";
import { getHouseEmblem, renderHouseEmblemSvg } from "../stage/house-emblems";
import { POLICY_GLYPHS, type GlyphPrimitive } from "../policy/policy-glyphs";
import { EastScopeBar, type EastScopeAgentInfo } from "./east-scope";
import "./conversation-rail.css";

export type ConversationRailTab = "all" | "direct" | "board";
export type DeliveryStateKey = "shown" | "queued" | "failed" | "unknown";

export interface ConversationRailProps {
  frame: ResearchDayFrame | null;
  selectedSeat: string | null;
  onSelectSeat?: (seat: string | null) => void;
  highlightedMessageId?: string | null;
  selectedMessageId?: string | null;
  onHoverMessage?: (messageId: string | null) => void;
  onSelectMessage?: (message: AgentChatMessage | null) => void;
  /** Whether the map Messages layer (`StageFlowFlag.MESSAGES_BOARD`) is currently enabled. */
  mapMessagesVisible?: boolean;
  /** Callback for the "Show" button in the "Map messages are off" banner. */
  onShowMapMessages?: () => void;
  /** Last selected agent shown as the left segment in the Agents scope bar (`[crest Ruby] [All agents N]`). */
  lastAgent?: EastScopeAgentInfo | null;
  /** Switch scope bar back to the last selected agent. */
  onSwitchToAgent?: () => void;
  /** Collapse sheet to top-right tab (`›` button — never changes lens). */
  onCollapse?: () => void;
  /** @deprecated Handled by shared publishSafeArea(); kept optional for backward compatibility. */
  onReserveRightInsetPx?: (rightPx: number) => void;
  onClose: () => void;
  onOpenLegacyHub?: () => void;
  theme?: "light" | "dark";
}

export function normalizeDeliveryState(raw: string | undefined): DeliveryStateKey {
  const s = (raw ?? "").trim().toLowerCase();
  if (s === "shown" || s === "delivered" || s === "read") return "shown";
  if (s === "queued" || s === "pending") return "queued";
  if (s === "failed" || s === "dropped" || s === "error") return "failed";
  return "unknown";
}

export function deliveryStateLabel(state: DeliveryStateKey): string {
  switch (state) {
    case "shown":
      return "Delivered";
    case "queued":
      return "Queued";
    case "failed":
      return "Failed";
    case "unknown":
      return "Unknown";
  }
}

export function primaryDeliveryStatus(msg: AgentChatMessage): DeliveryStateKey {
  const vals = Object.values(msg.delivery ?? {}).map(normalizeDeliveryState);
  if (vals.length === 0) return "unknown";
  if (vals.some((v) => v === "failed")) return "failed";
  if (vals.some((v) => v === "queued")) return "queued";
  if (vals.every((v) => v === "shown")) return "shown";
  return vals.some((v) => v === "shown") ? "shown" : "unknown";
}

function HouseEmblem({
  seat,
  index,
  title,
  sizePx = 16,
}: {
  seat: string;
  index: number;
  title?: string;
  sizePx?: number;
}) {
  const spec = getHouseEmblem(seat, index);
  const svgMarkup = renderHouseEmblemSvg(spec, sizePx);
  return (
    <span
      class="cr-emblem"
      style={{ width: `${sizePx}px`, height: `${sizePx}px` }}
      role="img"
      aria-label={title ?? seat}
      title={title ?? seat}
      dangerouslySetInnerHTML={{ __html: svgMarkup }}
    />
  );
}

/** Shape marker paired with delivery word (§3.2 — never colour alone, never word alone). */
function DeliveryMarker({ state }: { state: DeliveryStateKey }) {
  return (
    <span class={`cr-state-mark is-${state}`} aria-hidden="true">
      {state === "shown" && (
        <svg viewBox="0 0 12 12" fill="none">
          <path d="M2.2 6.3L4.8 8.8L9.8 3.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      )}
      {state === "queued" && (
        <svg viewBox="0 0 12 12" fill="none">
          <circle cx="6" cy="6" r="4.2" stroke="currentColor" stroke-width="1.4" />
          <path d="M6 3.6V6.2L7.8 7.3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      )}
      {state === "failed" && (
        <svg viewBox="0 0 12 12" fill="none">
          <path d="M2.6 2.6L9.4 9.4M9.4 2.6L2.6 9.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
        </svg>
      )}
      {state === "unknown" && (
        <svg viewBox="0 0 12 12" fill="none">
          <line x1="2.5" y1="6" x2="9.5" y2="6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
        </svg>
      )}
    </span>
  );
}

function glyphPaint(token: GlyphPrimitive["fill"] | GlyphPrimitive["stroke"], isStroke: boolean): string {
  switch (token) {
    case "none":
      return "none";
    case "accent":
      return "var(--accent-warm)";
    case "danger":
      return "var(--destructive)";
    case "surface":
      return "var(--card)";
    case "muted":
      return "var(--muted-foreground)";
    case "currentColor":
      return "currentColor";
    default:
      return isStroke ? "currentColor" : "none";
  }
}

function PolicySealGlyph() {
  const def = POLICY_GLYPHS["envelope-policy"];
  return (
    <svg width="14" height="14" viewBox="0 0 32 32" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      {def.primitives.map((p, i) => {
        const fill = glyphPaint(p.fill, false);
        const stroke = glyphPaint(p.stroke, true);
        const sw = p.strokeWidth ?? 2;
        if (p.kind === "path") {
          return <path key={i} d={p.d} fill={fill} stroke={stroke} stroke-width={sw} stroke-dasharray={p.dash} />;
        }
        if (p.kind === "circle") {
          return <circle key={i} cx={p.cx} cy={p.cy} r={p.r} fill={fill} stroke={stroke} stroke-width={sw} stroke-dasharray={p.dash} />;
        }
        return <rect key={i} x={p.x} y={p.y} width={p.width} height={p.height} rx={p.rx} fill={fill} stroke={stroke} stroke-width={sw} stroke-dasharray={p.dash} />;
      })}
    </svg>
  );
}

function formatTabCount(scopedCount: number, totalCount: number, isScoped: boolean): string {
  return isScoped ? `${scopedCount} of ${totalCount}` : `${totalCount}`;
}

function ConversationRailImpl({
  frame,
  selectedSeat,
  onSelectSeat,
  highlightedMessageId = null,
  selectedMessageId = null,
  onHoverMessage,
  onSelectMessage,
  mapMessagesVisible = true,
  onShowMapMessages,
  lastAgent = null,
  onSwitchToAgent,
  onCollapse,
  onClose,
  onOpenLegacyHub,
  theme,
}: ConversationRailProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [tab, setTab] = useState<ConversationRailTab>("all");
  const [todayOnly, setTodayOnly] = useState(false);

  const agentBySeat = useMemo(() => {
    const map = new Map<string, AgentDistrictData>();
    if (!frame) return map;
    for (const a of frame.agents) map.set(a.seat, a);
    return map;
  }, [frame]);

  const agentMeta = useCallback(
    (seat: string) => {
      const a = agentBySeat.get(seat);
      const index = a?.index ?? 0;
      const id = getAgentColorIdentity(seat, index);
      return {
        nickname: id.nickname,
        seatId: agentName(seat),
        index,
        colorCss: id.baseHex,
      };
    },
    [agentBySeat],
  );

  const allMessages = useMemo(() => {
    if (!frame) return [];
    const list = frame.messages ?? [];
    return [...list].sort((a, b) => b.day - a.day || (a.id < b.id ? 1 : -1));
  }, [frame]);

  const allBoardPosts = useMemo<AgentBoardPost[]>(() => {
    if (!frame) return [];
    const posts: AgentBoardPost[] = [];
    for (const a of frame.agents) {
      if (a.boardPost) posts.push(a.boardPost);
    }
    return posts.sort((a, b) => b.day - a.day || Number(b.updatedToday) - Number(a.updatedToday));
  }, [frame]);

  // Dynamic day window derived from listed messages
  const dayBounds = useMemo(() => {
    const currentDay = frame?.day ?? 0;
    let minDay = currentDay;
    let maxDay = currentDay;
    for (const m of allMessages) {
      if (m.day > 0) {
        if (minDay === 0 || m.day < minDay) minDay = m.day;
        if (m.day > maxDay) maxDay = m.day;
      }
    }
    return {
      currentDay,
      minDay,
      maxDay,
      hasRange: maxDay > minDay && minDay > 0,
    };
  }, [allMessages, frame?.day]);

  const effectiveTodayOnly = dayBounds.hasRange ? todayOnly : false;

  // Window-filtered global totals (unscoped)
  const windowAllMessages = useMemo(() => {
    if (!effectiveTodayOnly) return allMessages;
    return allMessages.filter((m) => m.day === dayBounds.currentDay);
  }, [allMessages, effectiveTodayOnly, dayBounds.currentDay]);

  const windowDirectMessages = useMemo(
    () => windowAllMessages.filter((m) => !m.broadcast),
    [windowAllMessages],
  );

  const windowBoardPosts = useMemo(() => {
    if (!effectiveTodayOnly) return allBoardPosts;
    return allBoardPosts.filter((p) => p.day === dayBounds.currentDay || p.updatedToday);
  }, [allBoardPosts, effectiveTodayOnly, dayBounds.currentDay]);

  // Seat-scoped lists (always strict subsets of the window lists!)
  const scopedAllMessages = useMemo(() => {
    if (!selectedSeat) return windowAllMessages;
    return windowAllMessages.filter((m) => m.from === selectedSeat || m.to.includes(selectedSeat));
  }, [windowAllMessages, selectedSeat]);

  const scopedDirectMessages = useMemo(
    () => scopedAllMessages.filter((m) => !m.broadcast),
    [scopedAllMessages],
  );

  const scopedBoardPosts = useMemo(() => {
    if (!selectedSeat) return windowBoardPosts;
    return windowBoardPosts.filter((p) => p.seat === selectedSeat || p.readers.includes(selectedSeat));
  }, [windowBoardPosts, selectedSeat]);

  const visibleMessages = tab === "direct" ? scopedDirectMessages : scopedAllMessages;
  const isScoped = Boolean(selectedSeat);
  const selectedMeta = selectedSeat ? agentMeta(selectedSeat) : null;

  // Reset scroll on tab/scope/window change
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [tab, selectedSeat, effectiveTodayOnly]);

  const summarizeRecipients = useCallback(
    (msg: AgentChatMessage): string => {
      if (msg.broadcast || msg.to.length > 2) {
        return msg.to.length > 0 ? `${msg.to.length} seats` : "All seats";
      }
      if (msg.to.length === 0) return "Board";
      return msg.to.map((seat) => agentMeta(seat).nickname).join(", ");
    },
    [agentMeta],
  );

  return (
    <aside
      class="cr-rail"
      data-theme={theme}
      aria-label="Conversations"
    >
      <EastScopeBar
        mode="all"
        inAgentsLens
        agent={lastAgent}
        totalMessages={windowAllMessages.length}
        hasSelection={false}
        onSelectAgentMode={onSwitchToAgent}
        onSelectAllMode={() => {}}
        onCollapse={onCollapse ?? onClose}
      />

      {!mapMessagesVisible && (
        <div class="cr-off-banner" role="status">
          <span>Map messages are off</span>
          {onShowMapMessages && (
            <button type="button" class="cr-off-show-btn" onClick={onShowMapMessages}>
              Show
            </button>
          )}
        </div>
      )}

      <div class="cr-scope-bar">
        {selectedMeta ? (
          <span class="cr-seat-chip">
            <HouseEmblem
              seat={selectedSeat!}
              index={selectedMeta.index}
              title={`${selectedMeta.nickname} (${selectedMeta.seatId})`}
              sizePx={14}
            />
            <span>{selectedMeta.nickname}</span>
            {selectedMeta.seatId !== selectedMeta.nickname && (
              <span class="cr-sender-id">{selectedMeta.seatId}</span>
            )}
            <button
              type="button"
              class="cr-chip-clear"
              aria-label={`Clear ${selectedMeta.nickname} (${selectedMeta.seatId}) filter`}
              onClick={() => onSelectSeat?.(null)}
            >
              ×
            </button>
          </span>
        ) : (
          <span class="cr-scope-label">All seats</span>
        )}

        {dayBounds.hasRange && (
          <div class="cr-window-toggle" role="group" aria-label="Day window">
            <button
              type="button"
              aria-pressed={effectiveTodayOnly}
              onClick={() => setTodayOnly(true)}
            >
              Day {dayBounds.currentDay}
            </button>
            <button
              type="button"
              aria-pressed={!effectiveTodayOnly}
              onClick={() => setTodayOnly(false)}
            >
              Days {dayBounds.minDay}–{dayBounds.maxDay}
            </button>
          </div>
        )}
      </div>

      <div class="cr-tabs" role="tablist" aria-label="Conversation filters">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "all"}
          class={`cr-tab${tab === "all" ? " is-active" : ""}`}
          onClick={() => setTab("all")}
        >
          <span>All</span>
          <span class="cr-tab-count">
            {formatTabCount(scopedAllMessages.length, windowAllMessages.length, isScoped)}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "direct"}
          class={`cr-tab${tab === "direct" ? " is-active" : ""}`}
          onClick={() => setTab("direct")}
        >
          <span>Direct</span>
          <span class="cr-tab-count">
            {formatTabCount(scopedDirectMessages.length, windowDirectMessages.length, isScoped)}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "board"}
          class={`cr-tab${tab === "board" ? " is-active" : ""}`}
          onClick={() => setTab("board")}
        >
          <span>Board</span>
          <span class="cr-tab-count">
            {formatTabCount(scopedBoardPosts.length, windowBoardPosts.length, isScoped)}
          </span>
        </button>
      </div>

      <div ref={scrollRef} class="cr-scroll">
        {tab === "board" ? (
          scopedBoardPosts.length === 0 ? (
            <div class="cr-empty">No board posts recorded for this selection.</div>
          ) : (
            <div class="cr-list">
              {scopedBoardPosts.map((post) => {
                const meta = agentMeta(post.seat);
                return (
                  <article
                    key={`${post.seat}:v${post.version}`}
                    class={`cr-post${post.updatedToday ? " is-today" : ""}`}
                  >
                    <div class="cr-post-head">
                      <span class="cr-route">
                        <button
                          type="button"
                          class="cr-sender-btn"
                          title={`Inspect ${meta.nickname} (${meta.seatId})`}
                          onClick={() => onSelectSeat?.(post.seat)}
                        >
                          <HouseEmblem
                            seat={post.seat}
                            index={meta.index}
                            title={`${meta.nickname} (${meta.seatId})`}
                          />
                          <span class="cr-sender-name">{meta.nickname}</span>
                        </button>
                        {meta.seatId !== meta.nickname && <span class="cr-sender-id">{meta.seatId}</span>}
                      </span>
                      <span class="cr-meta-right">
                        <span class="cr-day">v{post.version}</span>
                        <span class="cr-day">D{post.day}</span>
                      </span>
                    </div>
                    <p class="cr-body is-expanded">{post.text}</p>
                    <div class="cr-post-readers">
                      <span>Read by {post.readers.length}:</span>
                      {post.readers.length === 0 ? (
                        <span>none</span>
                      ) : (
                        post.readers.map((r) => {
                          const rm = agentMeta(r);
                          return (
                            <span key={r} class="cr-reader-item" title={`${rm.nickname} (${rm.seatId})`}>
                              <HouseEmblem seat={r} index={rm.index} title={rm.nickname} sizePx={12} />
                              <span>{rm.nickname}</span>
                            </span>
                          );
                        })
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )
        ) : visibleMessages.length === 0 ? (
          <div class="cr-empty">No messages recorded for this selection.</div>
        ) : (
          <div class="cr-list">
            {visibleMessages.map((msg) => {
              const fromMeta = agentMeta(msg.from);
              const status = primaryDeliveryStatus(msg);
              const statusWord = deliveryStateLabel(status);
              const isSelected = selectedMessageId === msg.id;
              const isHovered = highlightedMessageId === msg.id;
              const recipientSummary = summarizeRecipients(msg);
              const recipientRows: Array<{ seat: string; state: DeliveryStateKey }> =
                msg.to.length > 0
                  ? msg.to.map((seat) => ({
                      seat,
                      state: normalizeDeliveryState(msg.delivery?.[seat]),
                    }))
                  : Object.entries(msg.delivery ?? {}).map(([seat, st]) => ({
                      seat,
                      state: normalizeDeliveryState(st),
                    }));

              return (
                <div
                  key={msg.id}
                  class={`cr-card${isSelected ? " is-selected" : ""}${isHovered ? " is-hovered" : ""}`}
                >
                  <div
                    role="button"
                    tabIndex={0}
                    class="cr-msg"
                    aria-expanded={isSelected}
                    onMouseEnter={() => onHoverMessage?.(msg.id)}
                    onMouseLeave={() => onHoverMessage?.(null)}
                    onClick={() => onSelectMessage?.(isSelected ? null : msg)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelectMessage?.(isSelected ? null : msg);
                      }
                    }}
                  >
                    <div class="cr-msg-top">
                      <span class="cr-route">
                        <button
                          type="button"
                          class="cr-sender-btn"
                          title={`Inspect ${fromMeta.nickname} (${fromMeta.seatId})`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectSeat?.(msg.from);
                          }}
                        >
                          <HouseEmblem
                            seat={msg.from}
                            index={fromMeta.index}
                            title={`${fromMeta.nickname} (${fromMeta.seatId})`}
                          />
                          <span class="cr-sender-name">{fromMeta.nickname}</span>
                        </button>
                        {fromMeta.seatId !== fromMeta.nickname && <span class="cr-sender-id">{fromMeta.seatId}</span>}
                        <span class="cr-arrow" aria-hidden="true">→</span>
                        <span class="cr-recip-summary">{recipientSummary}</span>
                      </span>
                      <span class="cr-meta-right">
                        <span class={`cr-state-pill is-${status}`}>
                          <DeliveryMarker state={status} />
                          <span>{statusWord}</span>
                        </span>
                        <span class="cr-day">D{msg.day}</span>
                      </span>
                    </div>
                    <p class={`cr-body${isSelected ? " is-expanded" : ""}`}>{msg.text}</p>
                  </div>

                  {isSelected && (
                    <div class="cr-expanded">
                      {msg.byPolicy && (
                        <div class="cr-policy-note">
                          <PolicySealGlyph />
                          <span>Sent by policy</span>
                        </div>
                      )}
                      {recipientRows.length > 0 && (
                        <div class="cr-recip-grid" role="list" aria-label="Recipients and delivery status">
                          {recipientRows.map(({ seat, state }) => {
                            const rm = agentMeta(seat);
                            return (
                              <div key={seat} class="cr-recip-row" role="listitem">
                                <span class="cr-recip-who" title={`${rm.nickname} (${rm.seatId})`}>
                                  <HouseEmblem seat={seat} index={rm.index} title={`${rm.nickname} (${rm.seatId})`} sizePx={13} />
                                  <span class="cr-recip-name">{rm.nickname}</span>
                                  {rm.seatId !== rm.nickname && (
                                    <span class="cr-sender-id">{rm.seatId}</span>
                                  )}
                                </span>
                                <span class={`cr-state-pill is-${state}`}>
                                  <DeliveryMarker state={state} />
                                  <span>{deliveryStateLabel(state)}</span>
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {onOpenLegacyHub && (
        <footer class="cr-footer">
          <button type="button" class="cr-footer-btn" onClick={onOpenLegacyHub}>
            Open legacy hub
          </button>
        </footer>
      )}
    </aside>
  );
}

export const ConversationRail = memo(ConversationRailImpl);
