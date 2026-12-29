/**
 * Open Eridu — Agents Stage Flow Toggles (§3.5)
 *
 * - Primary switches first: `Messages` + `Sleep state`.
 * - Remaining 4 layers (`Agent trade`, `Citadel deliveries`, `Signals`, `Policy rings`)
 *   live under a `"More layers"` disclosure, collapsed by default (keys 1–6 still active).
 * - `"Showing N of M routes · Show all"` wired to `LensStats` and `config.showAllRoutes`.
 * - Compact `"Talk vs trade"` bar at the bottom.
 */

import { memo } from "preact/compat";
import { useCallback, useEffect, useState } from "preact/hooks";
import {
  DEFAULT_STAGE_FLOW_CONFIG,
  StageFlowFlag,
  type LensStats,
  type StageFlowConfig,
  type StageFlowFlagBit,
  type StageFlowMask,
} from "../types";
import type { SignalChannelId } from "../trade-pipelines";
import "./stage-flow-toggles.css";

export interface StageFlowToggleDef {
  bit: StageFlowFlagBit;
  keyHint: "1" | "2" | "3" | "4" | "5" | "6";
  label: string;
  accent: string;
  accentText: string;
  primary?: boolean;
}

export const STAGE_FLOW_TOGGLES: readonly StageFlowToggleDef[] = [
  { bit: StageFlowFlag.MESSAGES_BOARD, keyHint: "1", label: "Messages", accent: "var(--c-talk)", accentText: "var(--foreground)", primary: true },
  { bit: StageFlowFlag.SLEEP_WAKE, keyHint: "2", label: "Sleep state", accent: "var(--c-rest)", accentText: "var(--foreground)", primary: true },
  { bit: StageFlowFlag.AGENT_TRADE, keyHint: "3", label: "Agent trade", accent: "var(--c-goods)", accentText: "var(--foreground)" },
  { bit: StageFlowFlag.CASTLE_DELIVERIES, keyHint: "4", label: "Citadel deliveries", accent: "var(--c-goods)", accentText: "var(--foreground)" },
  { bit: StageFlowFlag.SIGNALS, keyHint: "5", label: "Signals", accent: "var(--c-signal)", accentText: "var(--foreground)" },
  { bit: StageFlowFlag.ME_DIALS, keyHint: "6", label: "Policy rings", accent: "var(--c-fired)", accentText: "var(--foreground)" },
] as const;

const SIGNAL_SUBCHANNELS: readonly { id: SignalChannelId; label: string }[] = [
  { id: "direct", label: "Direct" },
  { id: "order", label: "Orders" },
  { id: "market", label: "Market" },
  { id: "trader", label: "Trader" },
  { id: "self", label: "Self" },
];

export function hasStageFlowBit(mask: StageFlowMask, bit: StageFlowFlagBit): boolean {
  return (mask & bit) !== 0;
}

export function toggleStageFlowBit(mask: StageFlowMask, bit: StageFlowFlagBit): StageFlowMask {
  return (mask ^ bit) & 0b111111;
}

export function soloStageFlowBit(mask: StageFlowMask, bit: StageFlowFlagBit): StageFlowMask {
  return mask === bit ? DEFAULT_STAGE_FLOW_CONFIG.mask : bit;
}

export interface TalkVsTradeGlyphProps {
  talkCount: number;
  tradeCount: number;
}

/** Compact Talk vs trade balance row (§3.5). */
export function TalkVsTradeBalanceBar({ talkCount, tradeCount }: TalkVsTradeGlyphProps) {
  const safeTalk = Math.max(0, Math.round(talkCount));
  const safeTrade = Math.max(0, Math.round(tradeCount));
  const total = safeTalk + safeTrade;
  const talkFrac = total > 0 ? safeTalk / total : 0.5;
  const talkPct = Math.round(talkFrac * 100);
  const tradePct = total > 0 ? 100 - talkPct : 50;

  return (
    <div class="sft-balance" role="group" aria-label={`Talk versus trade: ${safeTalk} talk, ${safeTrade} trade`}>
      <div class="sft-balance-head">
        <span>Talk vs trade</span>
        <span class="sft-balance-counts">
          {total > 0 ? `Talk ${talkPct}% · Trade ${tradePct}%` : "—"}
        </span>
      </div>
      <svg
        class="sft-balance-svg"
        viewBox="0 0 100 8"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <rect x="0" y="0" width="100" height="8" fill="var(--surface-recessed)" />
        {total > 0 && (
          <>
            <rect x="0" y="0" width={Math.max(2, talkFrac * 100)} height="8" fill="var(--c-talk)" />
            <rect
              x={talkFrac * 100}
              y="0"
              width={Math.max(0, 100 - talkFrac * 100)}
              height="8"
              fill="var(--c-goods)"
            />
            <line x1={talkFrac * 100} y1="0" x2={talkFrac * 100} y2="8" stroke="var(--surface-elevated)" stroke-width="1.2" />
          </>
        )}
      </svg>
    </div>
  );
}

export interface StageFlowTogglesProps {
  config: StageFlowConfig;
  onChange: (next: StageFlowConfig) => void;
  signalChannels?: Partial<Record<SignalChannelId, boolean>>;
  onToggleSignalChannel?: (channel: SignalChannelId) => void;
  talkCount?: number;
  tradeCount?: number;
  lensStats?: LensStats | null;
  /** When true, listens to global `1–6` and `Shift+1–6` hotkeys. */
  enableHotkeys?: boolean;
  theme?: "light" | "dark";
}

function isEditable(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

function StageFlowTogglesImpl({
  config,
  onChange,
  signalChannels,
  onToggleSignalChannel,
  talkCount = 0,
  tradeCount = 0,
  lensStats = null,
  enableHotkeys = false,
  theme,
}: StageFlowTogglesProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const [tradeExpanded, setTradeExpanded] = useState(false);
  const [signalsExpanded, setSignalsExpanded] = useState(false);

  const handleToggle = useCallback(
    (bit: StageFlowFlagBit, solo: boolean) => {
      const nextMask = solo ? soloStageFlowBit(config.mask, bit) : toggleStageFlowBit(config.mask, bit);
      onChange({ ...config, mask: nextMask });
    },
    [config, onChange],
  );

  const handleHarborToggle = useCallback(() => {
    onChange({ ...config, harborSales: !config.harborSales });
  }, [config, onChange]);

  const handleToggleShowAll = useCallback(() => {
    onChange({ ...config, showAllRoutes: !config.showAllRoutes });
  }, [config, onChange]);

  useEffect(() => {
    if (!enableHotkeys) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditable(e.target)) return;
      const idx = ["1", "2", "3", "4", "5", "6"].indexOf(e.key);
      if (idx === -1) return;
      const def = STAGE_FLOW_TOGGLES[idx];
      if (!def) return;
      e.preventDefault();
      e.stopPropagation();
      handleToggle(def.bit, e.shiftKey);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [enableHotkeys, handleToggle]);

  const primaryToggles = STAGE_FLOW_TOGGLES.filter((d) => d.primary);
  const secondaryToggles = STAGE_FLOW_TOGGLES.filter((d) => !d.primary);
  const activeSecondaryCount = secondaryToggles.filter((d) => hasStageFlowBit(config.mask, d.bit)).length;

  const renderToggleRow = (def: StageFlowToggleDef) => {
    const on = hasStageFlowBit(config.mask, def.bit);
    const isTrade = def.bit === StageFlowFlag.AGENT_TRADE;
    const isSignals = def.bit === StageFlowFlag.SIGNALS;
    return (
      <div class="sft-group" key={def.bit}>
        <div class="sft-row">
          <button
            type="button"
            class={`sft-toggle${on ? " is-on" : ""}`}
            aria-pressed={on}
            title={`${def.label} — key ${def.keyHint} toggles, Shift+${def.keyHint} solos`}
            style={{
              "--sft-accent": def.accent,
              "--sft-accent-text": def.accentText,
            } as Record<string, string>}
            onClick={(e) => handleToggle(def.bit, e.shiftKey)}
          >
            <span class="sft-toggle-left">
              <span class="sft-swatch" aria-hidden="true" />
              <span class="sft-label">{def.label}</span>
            </span>
            <span class="sft-toggle-right">
              <span class="sft-state-dot">{on ? "On" : "Off"}</span>
              <kbd class="sft-kbd">{def.keyHint}</kbd>
            </span>
          </button>
          {(isTrade || isSignals) && (
            <button
              type="button"
              class="sft-expand-btn"
              aria-expanded={isTrade ? tradeExpanded : signalsExpanded}
              aria-label={isTrade ? "Expand trade options" : "Expand signal channels"}
              title={isTrade ? "Harbor sales option" : "Signal channels"}
              onClick={() =>
                isTrade
                  ? setTradeExpanded((v) => !v)
                  : setSignalsExpanded((v) => !v)
              }
            >
              {(isTrade ? tradeExpanded : signalsExpanded) ? "▾" : "▸"}
            </button>
          )}
        </div>

        {isTrade && tradeExpanded && (
          <div class="sft-subpanel" aria-label="Trade options">
            <button
              type="button"
              class={`sft-subtoggle${config.harborSales ? " is-on" : ""}`}
              aria-pressed={config.harborSales}
              onClick={handleHarborToggle}
            >
              <span>Harbor sales</span>
              <span class="sft-state-dot">{config.harborSales ? "On" : "Off"}</span>
            </button>
            <span class="sft-subnote">
              Export sales only — never included in Citadel deliveries.
            </span>
          </div>
        )}

        {isSignals && signalsExpanded && (
          <div class="sft-subpanel" aria-label="Signal channels">
            <div class="sft-sig-grid">
              {SIGNAL_SUBCHANNELS.map((ch) => {
                const chOn = signalChannels?.[ch.id] !== false;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    class={`sft-subtoggle${chOn ? " is-on" : ""}`}
                    aria-pressed={chOn}
                    onClick={() => onToggleSignalChannel?.(ch.id)}
                  >
                    <span>{ch.label}</span>
                    <span class="sft-state-dot">{chOn ? "On" : "Off"}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  };

  const shownRoutes = lensStats?.lens === "agents" ? lensStats.shown : null;
  const totalRoutes = lensStats?.lens === "agents" ? lensStats.total : null;
  const showDensityRow = totalRoutes != null && totalRoutes > 0;
  const showAll = Boolean(config.showAllRoutes);

  return (
    <div class="sft-root" data-theme={theme}>
      <div
        class="sft-list"
        role="group"
        aria-label="Primary agent layers"
        title="Keys 1–6 toggle layers; Shift+1–6 solos"
      >
        {primaryToggles.map(renderToggleRow)}
      </div>

      {showDensityRow && shownRoutes != null && totalRoutes != null && (
        <div class="sft-density-row">
          <span>
            Showing <b>{shownRoutes}</b> of <b>{totalRoutes}</b> routes
          </span>
          {(shownRoutes < totalRoutes || showAll) && (
            <button
              type="button"
              class="sft-show-all-btn"
              aria-pressed={showAll}
              onClick={handleToggleShowAll}
            >
              {showAll ? "Top 12" : "Show all"}
            </button>
          )}
        </div>
      )}

      <div class="sft-more">
        <button
          type="button"
          class="sft-more-trigger"
          aria-expanded={moreOpen}
          title="Keys 1–6 toggle layers; Shift+1–6 solos"
          onClick={() => setMoreOpen((v) => !v)}
        >
          <span>
            More layers{activeSecondaryCount > 0 ? ` (${activeSecondaryCount} on)` : ""}
          </span>
          <span aria-hidden="true">{moreOpen ? "▾" : "▸"}</span>
        </button>
        {moreOpen && (
          <div class="sft-list" role="group" aria-label="Additional layers">
            {secondaryToggles.map(renderToggleRow)}
          </div>
        )}
      </div>

      <TalkVsTradeBalanceBar talkCount={talkCount} tradeCount={tradeCount} />
    </div>
  );
}

export const StageFlowToggles = memo(StageFlowTogglesImpl);
