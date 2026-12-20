/**
 * Project ERiDU — Follow POV Telemetry Card (`FollowTelemetryCard`)
 * Conforms strictly to Executive Mechanics Directive §4c & §5 and `cartographic-ui-craft`:
 *  - Hard ceiling: `<= 280 × 140 px`, zero box-in-box card soup, zero pulsing dots, zero 999px pills.
 *  - Law 1 (No fabricated drama): real fields ONLY (nickname, wakeCause, last 3 fired policies,
 *    latest verbatim boardPost quote, coin Δ today).
 *  - Law 4 (Human copy): zero engineering jargon (`0-LLM`, `LLM`, `P0`, `afterlife`, `IVA`, `resolver`).
 *  - Sleep collapse: when `!agent.awake`, collapses cleanly to one compact line:
 *    `{Name} · asleep until D{n}` (or `{Name} · asleep · {k} programs running`).
 */

import type { ResearchDayFrame } from "../types";
import { agentName } from "../../names";
import { getAgentColorIdentity } from "../agent-palette";

export interface FollowPolicyFiring {
  id: string;
  name: string;
  firedToday: number;
}

export interface FollowTelemetryData {
  seat: string;
  /** Canonical seat ID label (e.g. "Agent-14"). */
  seatId: string;
  name: string;
  swatchHex: string;
  day: number;
  awake: boolean;
  /** Human-readable wake cause (e.g. "Scheduled turn", "Signal: grain_low"). Null when asleep. */
  wakeCauseLabel: string | null;
  /** Compact single-line sleep label when `!awake`. */
  sleepLabel: string | null;
  /** Coin/wealth delta from `prevFrame` to `curFrame` (`null` when no previous frame exists). */
  coinDelta: number | null;
  /** Formatted signed coin delta (e.g. "+420", "−85", "0"). */
  coinDeltaText: string | null;
  /** Total compiled programs owned by this agent (used in sleep collapse fallback). */
  programCount: number;
  /** Up to 3 policies that fired today, sorted by `firedToday` descending. */
  recentFirings: FollowPolicyFiring[];
  /** Latest verbatim `boardPost.text` trimmed cleanly (never fabricated). */
  quote: string | null;
}

export interface FollowTelemetryIdentity {
  nickname: string;
  baseHex: string;
}

function formatHumanWakeCause(raw?: string, frame?: ResearchDayFrame): string | null {
  if (!raw) return null;
  const c = raw.trim();
  if (!c) return null;
  if (c === "scheduled" || c === "scheduled turn") return "Scheduled turn";
  if (c.startsWith("wake_policy:signal:")) {
    return `Signal: ${c.slice("wake_policy:signal:".length).replace(/_/g, " ")}`;
  }
  if (c.startsWith("wake_policy:message:")) {
    const sender = c.slice("wake_policy:message:".length).trim();
    const senderSeatId = agentName(sender);
    const senderAgent = frame?.agents.find((a) => a.seat === sender);
    if (senderAgent) {
      const nick = getAgentColorIdentity(senderAgent.seat, senderAgent.index).nickname;
      return `Note from ${nick === senderSeatId ? nick : `${nick} (${senderSeatId})`}`;
    }
    return `Note from ${senderSeatId}`;
  }
  if (c === "wake_policy" || c === "wake_rule") return "Wake rule";
  return c.replace(/[_:]+/g, " ");
}

function formatHumanSleepLabel(
  name: string,
  sleepUntil: number | string | null | undefined,
  programCount: number,
): string {
  const s = sleepUntil == null ? "" : String(sleepUntil).trim();
  if (/^\d+$/.test(s)) {
    return `${name} · asleep until D${s}`;
  }
  if (programCount > 0) {
    return `${name} · asleep · ${programCount} ${programCount === 1 ? "program" : "programs"} running`;
  }
  return `${name} · asleep`;
}

function formatSignedCoin(delta: number): string {
  const rounded = Math.round(delta);
  if (rounded === 0) return "0";
  const abs = Math.abs(rounded).toLocaleString("en-US");
  return rounded > 0 ? `+${abs}` : `−${abs}`;
}

export function formatHumanPolicyName(raw: string): string {
  const cleaned = raw.trim().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
  if (!cleaned) return "Standing program";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function fallbackDisplayName(seat: string): string {
  const s = seat.trim();
  if (!s) return "Citizen";
  return s.charAt(0).toUpperCase() + s.slice(1).replace(/[_-]+/g, " ");
}

function colorHexFromNumber(hex: number | undefined): string {
  if (typeof hex !== "number" || !Number.isFinite(hex)) return "#4a6fa5";
  return `#${(hex & 0xffffff).toString(16).padStart(6, "0")}`;
}

/**
 * Pure extractor producing strictly real telemetry for the followed agent on `curFrame`.
 * Returns `null` if `seat` is not present in `curFrame.agents`.
 */
export function deriveFollowTelemetry(
  prevFrame: ResearchDayFrame | null,
  curFrame: ResearchDayFrame,
  seat: string,
  identity?: FollowTelemetryIdentity,
): FollowTelemetryData | null {
  const agent = curFrame.agents.find((a) => a.seat === seat);
  if (!agent) return null;

  const displayName =
    typeof (agent as { displayName?: unknown }).displayName === "string"
      ? (agent as { displayName?: string }).displayName!.trim()
      : "";
  const name = identity?.nickname?.trim() || displayName || fallbackDisplayName(seat);
  const swatchHex = identity?.baseHex?.trim() || colorHexFromNumber(agent.colorHex);
  const programCount = Math.max(0, agent.policyCount ?? agent.policies?.length ?? 0);

  const prevAgent =
    prevFrame &&
    prevFrame.sourceId === curFrame.sourceId &&
    prevFrame.day === curFrame.day - 1
      ? prevFrame.agents.find((a) => a.seat === seat)
      : undefined;

  const coinDelta =
    prevAgent && Number.isFinite(prevAgent.wealth) && Number.isFinite(agent.wealth)
      ? Math.round(agent.wealth - prevAgent.wealth)
      : null;

  const recentFirings: FollowPolicyFiring[] = (agent.policies ?? [])
    .filter((p) => (p.firedToday ?? 0) > 0)
    .sort((a, b) => (b.firedToday ?? 0) - (a.firedToday ?? 0) || a.id.localeCompare(b.id))
    .slice(0, 3)
    .map((p) => ({
      id: p.id,
      name: formatHumanPolicyName(p.name || p.id),
      firedToday: Math.round(p.firedToday),
    }));

  const rawQuote = typeof agent.boardPost?.text === "string" ? agent.boardPost.text.trim() : "";
  const quote = rawQuote.length > 0 ? rawQuote : null;

  const awake = Boolean(agent.awake);

  const seatId = agentName(seat);

  return {
    seat,
    seatId,
    name,
    swatchHex,
    day: curFrame.day,
    awake,
    wakeCauseLabel: awake ? formatHumanWakeCause(agent.wakeCause, curFrame) : null,
    sleepLabel: awake ? null : formatHumanSleepLabel(name, agent.sleepUntil, programCount),
    coinDelta,
    coinDeltaText: coinDelta === null ? null : formatSignedCoin(coinDelta),
    programCount,
    recentFirings,
    quote,
  };
}

export interface FollowTelemetryCardProps {
  data: FollowTelemetryData | null;
  onSelectPolicy?: (seat: string, policyId: string) => void;
  onClose?: () => void;
  className?: string;
}

/**
 * Compact architectural POV card (`<= 280 × 140 px`) anchored during Follow mode.
 * Uses strictly semantic CSS tokens from `ui/tokens.css` so Parchment and Nocturnal Folio
 * both hit WCAG AA contrast with zero box-in-box nesting, zero 999px pills, and zero pulsing dots.
 */
export function FollowTelemetryCard({
  data,
  onSelectPolicy,
  onClose,
  className,
}: FollowTelemetryCardProps) {
  if (!data) return null;

  const rootClasses = [
    "eridu-follow-card",
    data.awake ? "is-awake" : "is-asleep",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  const deltaColor =
    data.coinDelta === null || data.coinDelta === 0
      ? "var(--muted-foreground)"
      : data.coinDelta > 0
        ? "var(--primary)"
        : "var(--destructive)";

  if (!data.awake) {
    const showSeatId = Boolean(data.seatId && data.seatId !== data.name);
    return (
      <aside
        class={rootClasses}
        data-testid="follow-telemetry-card"
        data-awake="false"
        aria-label={`Following ${data.name}${showSeatId ? ` (${data.seatId})` : ""}`}
        style={{
          maxWidth: "280px",
          maxHeight: "140px",
          padding: "7px 10px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
          background: "var(--surface-elevated, #faf6ee)",
          color: "var(--foreground, #1e1914)",
          border: "1px solid var(--border-strong, #c5b9a3)",
          borderRadius: "var(--radius-sm, 3px)",
          boxShadow: "var(--shadow-popover, 0 6px 18px rgba(24,20,16,0.14))",
          fontFamily: "var(--font-sans, Inter, system-ui, sans-serif)",
          fontSize: "11.5px",
          lineHeight: "1.3",
          boxSizing: "border-box",
          overflow: "hidden",
        }}
      >
        <span
          class="eridu-follow-sleep"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            minWidth: 0,
            color: "var(--foreground-secondary, #473f35)",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          <i
            aria-hidden="true"
            style={{
              display: "inline-block",
              width: "7px",
              height: "7px",
              borderRadius: "1px",
              background: data.swatchHex,
              flexShrink: 0,
            }}
          />
          <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
            {data.sleepLabel}
            {showSeatId && (
              <span
                style={{
                  marginLeft: "5px",
                  fontFamily: "var(--font-mono, 'IBM Plex Mono', monospace)",
                  fontSize: "10px",
                  color: "var(--muted-foreground, #574d41)",
                }}
              >
                ({data.seatId})
              </span>
            )}
          </span>
        </span>
        {onClose && (
          <button
            type="button"
            class="eridu-follow-close"
            aria-label={`Stop following ${data.name}`}
            onClick={onClose}
            style={{
              appearance: "none",
              background: "transparent",
              border: 0,
              color: "var(--muted-foreground, #574d41)",
              cursor: "pointer",
              padding: "0 2px",
              fontSize: "14px",
              lineHeight: "1",
              flexShrink: 0,
            }}
          >
            ×
          </button>
        )}
      </aside>
    );
  }

  const showSeatId = Boolean(data.seatId && data.seatId !== data.name);

  return (
    <aside
      class={rootClasses}
      data-testid="follow-telemetry-card"
      data-awake="true"
      aria-label={`Following ${data.name}${showSeatId ? ` (${data.seatId})` : ""}`}
      style={{
        width: "280px",
        maxWidth: "280px",
        maxHeight: "140px",
        padding: "6px 10px",
        display: "flex",
        flexDirection: "column",
        gap: "3px",
        background: "var(--surface-elevated, #faf6ee)",
        color: "var(--foreground, #1e1914)",
        border: "1px solid var(--border-strong, #c5b9a3)",
        borderRadius: "var(--radius-sm, 3px)",
        boxShadow: "var(--shadow-popover, 0 6px 18px rgba(24,20,16,0.14))",
        fontFamily: "var(--font-sans, Inter, system-ui, sans-serif)",
        fontSize: "11px",
        lineHeight: "1.25",
        boxSizing: "border-box",
        overflow: "hidden",
      }}
    >
      <header
        class="eridu-follow-head"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "6px",
          borderBottom: "1px solid var(--border, #d5cbb8)",
          paddingBottom: "3px",
          flexShrink: 0,
        }}
      >
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            minWidth: 0,
          }}
        >
          <i
            aria-hidden="true"
            style={{
              display: "inline-block",
              width: "8px",
              height: "12px",
              borderRadius: "1px",
              background: data.swatchHex,
              flexShrink: 0,
            }}
          />
          <strong
            class="eridu-follow-name"
            style={{
              fontFamily: "var(--font-serif, Newsreader, Georgia, serif)",
              fontWeight: 500,
              fontSize: "13px",
              color: "var(--foreground, #1e1914)",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {data.name}
          </strong>
          {showSeatId && (
            <span
              class="eridu-follow-seat-id"
              style={{
                fontFamily: "var(--font-mono, 'IBM Plex Mono', monospace)",
                fontSize: "10px",
                color: "var(--muted-foreground, #574d41)",
                whiteSpace: "nowrap",
                flexShrink: 0,
              }}
            >
              ({data.seatId})
            </span>
          )}
        </div>
        <div style={{ display: "inline-flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
          {data.coinDeltaText !== null && (
            <span
              class="eridu-follow-delta"
              data-testid="follow-coin-delta"
              style={{
                fontFamily: "var(--font-mono, 'IBM Plex Mono', monospace)",
                fontVariantNumeric: "tabular-nums",
                fontWeight: 600,
                fontSize: "11px",
                color: deltaColor,
              }}
            >
              {data.coinDeltaText}
            </span>
          )}
          {onClose && (
            <button
              type="button"
              class="eridu-follow-close"
              aria-label={`Stop following ${data.name}`}
              onClick={onClose}
              style={{
                appearance: "none",
                background: "transparent",
                border: 0,
                color: "var(--muted-foreground, #574d41)",
                cursor: "pointer",
                padding: "0 2px",
                fontSize: "14px",
                lineHeight: "1",
              }}
            >
              ×
            </button>
          )}
        </div>
      </header>

      {data.wakeCauseLabel && (
        <div
          class="eridu-follow-cause"
          style={{
            fontSize: "10px",
            lineHeight: "1.25",
            color: "var(--muted-foreground, #574d41)",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
            flexShrink: 0,
          }}
        >
          {data.wakeCauseLabel}
        </div>
      )}

      {data.recentFirings.length > 0 && (
        <div
          class="eridu-follow-firings"
          data-testid="follow-recent-firings"
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "1px",
            flexShrink: 0,
          }}
        >
          {data.recentFirings.map((f) =>
            onSelectPolicy ? (
              <button
                key={f.id}
                type="button"
                class="eridu-follow-firing-btn"
                onClick={() => onSelectPolicy(data.seat, f.id)}
                style={{
                  appearance: "none",
                  background: "transparent",
                  border: 0,
                  padding: "0",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "6px",
                  cursor: "pointer",
                  font: "inherit",
                  fontSize: "10.5px",
                  lineHeight: "1.2",
                  color: "var(--foreground, #1e1914)",
                  textAlign: "left",
                }}
              >
                <span
                  style={{
                    fontFamily: "var(--font-sans, Inter, system-ui, sans-serif)",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {f.name}
                </span>
                <span
                  style={{
                    fontFamily: "var(--font-mono, 'IBM Plex Mono', monospace)",
                    fontVariantNumeric: "tabular-nums",
                    fontSize: "10px",
                    color: "var(--primary, #2c5282)",
                    flexShrink: 0,
                  }}
                >
                  ×{f.firedToday}
                </span>
              </button>
            ) : (
              <div
                key={f.id}
                class="eridu-follow-firing-row"
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "6px",
                  fontSize: "10.5px",
                  lineHeight: "1.2",
                }}
              >
                <span
                  style={{
                    fontFamily: "var(--font-sans, Inter, system-ui, sans-serif)",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {f.name}
                </span>
                <span
                  style={{
                    fontFamily: "var(--font-mono, 'IBM Plex Mono', monospace)",
                    fontVariantNumeric: "tabular-nums",
                    fontSize: "10px",
                    color: "var(--primary, #2c5282)",
                    flexShrink: 0,
                  }}
                >
                  ×{f.firedToday}
                </span>
              </div>
            ),
          )}
        </div>
      )}

      {data.quote && (
        <div
          class="eridu-follow-quote"
          data-testid="follow-quote"
          style={{
            fontFamily: "var(--font-serif, Newsreader, Georgia, serif)",
            fontStyle: "italic",
            fontSize: "10.5px",
            lineHeight: "1.32",
            color: "var(--foreground-secondary, #473f35)",
            borderTop: "1px solid var(--border, #d5cbb8)",
            paddingTop: "3px",
            display: "-webkit-box",
            WebkitLineClamp: 2,
            WebkitBoxOrient: "vertical",
            overflow: "hidden",
            textOverflow: "ellipsis",
            maxHeight: "calc(2 * 1.32em + 4px)",
            flexShrink: 0,
          }}
        >
          “{data.quote}”
        </div>
      )}
    </aside>
  );
}
