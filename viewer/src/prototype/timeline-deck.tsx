/**
 * Project Eridu — Cinematic Bottom Timeline Deck (/prototype).
 *
 *   - HUGE hero timeline lane (Act I: Agents Playing, Days 1→100 | Act II: Only Policies and Signals Remain, Days 100→400).
 *   - Togglable pop-out Economic Production bar-graph stage, bars aligned day-by-day with the lane below it
 *     (Score · Daily Output Δ/day · Activity · Sector Breakdown), click/drag any bar to scrub the 3D city.
 *   - Right-edge "Agents Removed" mode-shifter gate (Act I → Act II) and "← Agents Playing" return latch.
 *
 * Purely presentational: every canonical validation decision (valid series, invalid reason, HTTP 404/500
 * unavailability, machine-day display, LLM-call telemetry) is resolved by `index.tsx` and passed in.
 * This component NEVER fabricates continuation scores.
 */

import type { ComponentChildren } from "preact";
import { memo } from "preact/compat";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { fmtStat } from "./brand";
import { agentName } from "../names";
import { getAgentColorIdentity } from "./agent-palette";
import { formatAct2TradeNotice } from "./corpus-facts";
import { isResearchDayCached } from "./run-adapter";
import { COMMODITY_HEX, type AfterlifePoint, type AfterlifeSeries, type ResearchDayFrame, type TimelineMilestone } from "./types";
import { Button, Separator, ToggleGroup, ToggleGroupItem } from "./ui/primitives";
import { soundscape, type SoundMilestoneKind } from "./soundscape";
import "./timeline-deck.css";

/* ────────────────────────────────────────────────────────────────────────── */
/* Public types                                                              */
/* ────────────────────────────────────────────────────────────────────────── */

/** Structural subset of `TimelineDayPoint` (index.tsx) — pass the existing `timeline` array directly. */
export interface DeckTimelinePoint {
  day: number;
  score: number;
  wealth?: number;
  buildingsValue?: number;
  workers?: number;
  policies?: number;
  ordersSettled?: number;
  refusals?: number;
  milestone?: boolean;
}

/** Structural subset of `MachineDayDisplay` (index.tsx) — pass `machineDisplay` directly. */
export interface DeckMachineDisplay {
  status: "loading" | "ok" | "missing" | "error" | "invalid";
  dayScoreText: string;
  dailyGainText: string;
  multVsD100Text: string;
  dailyGain?: number | null;
}

/** Honest Act II continuation state (resolve with `resolveDeckContinuation`). */
export type DeckContinuation =
  | { kind: "none" }
  | { kind: "loading" }
  | { kind: "ok"; series: AfterlifeSeries }
  | { kind: "missing"; message: string }
  | { kind: "error"; message: string }
  | { kind: "invalid"; reason: string };

export type ProductionTab = "score" | "delta" | "activity" | "sectors";
export type ProductionScale = "linear" | "log";
export type ActivityMetric = "policies" | "workers" | "ordersSettled" | "refusals" | "buildingsValue";

/** Sentinel rival ID activating the 1-click "Top 3 Frontier Labs" multi-curve comparison mode (C2-EX-2). */
export const RIVAL_ALL_LABS_ID = "__top3_labs__";

/** Real recorded peer run for side-by-side trajectory comparison inside the Pop-Out Production Graph (EX-2 / C2-EX-2). */
export interface RivalComparisonRun {
  /** Run sourceId (`run.id`), passed back to `onSelectRivalAtDay`. */
  sourceId: string;
  /** Canonical run name (`run.name`). */
  runName: string;
  /** Human-readable model & seed label (e.g. "Claude Opus 5.5 · Seed #1"). */
  label: string;
  /** Compact badge label (e.g. "Opus 5.5"). */
  shortLabel: string;
  /** Official lab accent color from `brand.ts` (`run.labColor`). */
  color: string;
  /** Lab identifier from `brand.ts` (`openai`, `anthropic`, `google`, etc.) for cross-lab grouping. */
  labId?: string;
  /** Display lab name (e.g. "Anthropic", "Google"). */
  labName?: string;
  /** Agent count N for matched-scale comparison. */
  agentCount: number;
  /** Real recorded Act I daily score series (when loaded/cached — strictly empirical). */
  act1Points?: readonly { day: number; score: number }[] | null;
  /** Validated Act II continuation series (already passed `isValidAfterlifeSeries` — strictly empirical). */
  act2Series?: AfterlifeSeries | null;
  /** Catalog Act I Day-100 score (for selector display). */
  finalScore?: number | null;
  /** Validated Act II final score (for selector display). */
  afterlifeLastScore?: number | null;
  /** Validated Act II last day (for stall/completion indicator). */
  afterlifeLastDay?: number | null;
  /** True when the rival hit a verified early stall. */
  stallVerified?: boolean;
}

/**
 * Pick up to `maxCount` distinct-lab peer runs for the "Top 3 Frontier Labs" multi-curve overlay (C2-EX-2 / C3-EX-1).
 * Groups by lab preserving contrasting-lab order from `options` and picks each lab's strongest Act II run
 * when `preferAfterlife` is true (or highest Day 100 run when false).
 */
export function selectTopDistinctLabRivals(
  options: readonly RivalComparisonRun[],
  maxCount = 3,
  preferAfterlife = true,
): RivalComparisonRun[] {
  const hasAfterlifeData = (r: RivalComparisonRun) =>
    Boolean(r.act2Series && r.act2Series.points.length > 0) || (r.afterlifeLastDay != null && r.afterlifeLastDay > 100);
  const act2ScoreOf = (r: RivalComparisonRun) =>
    r.act2Series?.lastScore ?? r.afterlifeLastScore ?? r.finalScore ?? 0;

  // Preserve first-seen lab order (index.tsx places contrasting labs ahead of same-lab siblings).
  const labOrder: string[] = [];
  const byLab = new Map<string, RivalComparisonRun[]>();
  for (const r of options) {
    const key = (r.labId || r.shortLabel).toLowerCase();
    let list = byLab.get(key);
    if (!list) {
      list = [];
      byLab.set(key, list);
      labOrder.push(key);
    }
    list.push(r);
  }

  const out: RivalComparisonRun[] = [];
  const pickedLabs = new Set<string>();

  if (preferAfterlife) {
    for (const key of labOrder) {
      const candidates = (byLab.get(key) ?? []).filter(hasAfterlifeData);
      if (!candidates.length) continue;
      candidates.sort((a, b) => act2ScoreOf(b) - act2ScoreOf(a));
      pickedLabs.add(key);
      out.push(candidates[0]!);
      if (out.length >= maxCount) return out;
    }
  }

  for (const key of labOrder) {
    if (pickedLabs.has(key)) continue;
    const candidates = [...(byLab.get(key) ?? [])];
    if (!candidates.length) continue;
    candidates.sort((a, b) => (b.finalScore ?? 0) - (a.finalScore ?? 0));
    pickedLabs.add(key);
    out.push(candidates[0]!);
    if (out.length >= maxCount) break;
  }
  return out;
}

export function formatGapRatio(ratio: number): string {
  if (!Number.isFinite(ratio) || ratio <= 0) return "—";
  if (ratio >= 1_000_000) return `${fmtStat(ratio)}×`;
  if (ratio >= 10_000) return `${Math.round(ratio / 1_000)}k×`;
  if (ratio >= 1_000) return `${(ratio / 1_000).toFixed(1)}k×`;
  if (ratio >= 100) return `${Math.round(ratio)}×`;
  if (ratio >= 10) return `${ratio.toFixed(1)}×`;
  return `${ratio.toFixed(2)}×`;
}

/** Curated Cities: Skylines-style showcase camera bookmarks & Camera Director presets. */
export type ShowcaseCameraPreset = "overview" | "citadel" | "harbor" | "street" | "suburbs" | "isometric" | "free_orbit";

export const SHOWCASE_CAMERA_BOOKMARKS: readonly {
  id: ShowcaseCameraPreset;
  label: string;
  subtitle: string;
  keyHint?: string;
}[] = [
  { id: "overview", label: "Isometric", subtitle: "Grand Metropolis Valley", keyHint: "I" },
  { id: "harbor", label: "Harbor View", subtitle: "Riverfront, Bridges & Port", keyHint: "H" },
  { id: "citadel", label: "Citadel Piazza", subtitle: "Eridu Sovereign Citadel" },
  { id: "street", label: "Street Life", subtitle: "Sunlit Promenade & Carts" },
  { id: "suburbs", label: "Suburban Fringe", subtitle: "Skyline Taper & Countryside" },
];

export interface BottomTimelineDeckProps {
  /** Active run source id (used for Act I cached-day scrub throttling). */
  sourceId: string;
  /** Act I committed day (`frame?.day ?? state.day`). */
  currentDay: number;
  /** Act I length (`frame?.totalDays`, usually 100). */
  totalDays: number;
  /** Effective Act II machine day (`effectiveAfterlifeDay`) or `null` while Agents are Playing. */
  afterlifeDay: number | null;
  /** Act I daily aggregates (`timeline`). */
  timeline: readonly DeckTimelinePoint[];
  /** Recorded Act I milestones (`frame?.milestones`). */
  milestones?: readonly TimelineMilestone[];
  /** Active frame (Sector Breakdown tab: stock by good & top agent wealth). Frozen D100 snapshot in Act II. */
  frame?: ResearchDayFrame | null;
  /** Act I score for the committed day (`frame?.score`). */
  currentScore?: number | null;

  /* Transport */
  playing: boolean;
  speed: number;
  speeds?: readonly number[];
  transportDisabled?: boolean;
  playDisabled?: boolean;
  canStepBack?: boolean;
  canStepForward?: boolean;
  /** Run failed to load (Day readout shows `—`). */
  loadFailed?: boolean;
  onTogglePlay: () => void;
  onSetSpeed: (speed: number) => void;
  onStepBack: () => void;
  onStepForward: () => void;
  tourCount?: number;
  tourIndex?: number;
  onStepTour?: () => void;
  /** Curated 1-click Cities: Skylines showcase camera presets rendered inside the `Camera ▾` Director menu. */
  onSelectCameraPreset?: (preset: ShowcaseCameraPreset) => void;
  activeCameraPreset?: ShowcaseCameraPreset | null;
  /** Camera Director modes (Cinematic Tour, Follow Agent, Free Orbit). */
  cinematicTourActive?: boolean;
  onToggleCinematicTour?: () => void;
  followAgentActive?: boolean;
  followedAgentLabel?: string | null;
  onToggleFollowAgent?: () => void;
  freeOrbitActive?: boolean;
  onResetFreeOrbit?: () => void;
  /** Optional procedural WebAudio soundscape state & toggle (`M`). Defaults to internal `soundscape` singleton when omitted. */
  audioEnabled?: boolean;
  onToggleAudio?: () => void;
  /** Optional callback invoked when a user clicks a timeline drama marker (camera swoop + highlight). */
  onJumpToMilestone?: (milestone: TimelineMilestone) => void;
  /** Optional listener notified when the `Camera ▾` Director menu opens or closes (avoids overlapping nearby helper pills). */
  onTourMenuOpenChange?: (open: boolean) => void;
  /** Launch the interactive 4-beat "Why Policies Compound" Story Walkthrough from the `Tour ▾` menu (EX-1). */
  onStartStoryWalkthrough?: () => void;
  onStudy?: () => void;
  studyOpen?: boolean;
  storyWalkthroughActive?: boolean;
  showReplay?: boolean;
  onReplay?: () => void;

  /* EX-2: Ghost Rival Trajectory Overlay & Same-Day Model Swap */
  rivalOptions?: readonly RivalComparisonRun[];
  selectedRivalId?: string | null;
  onSelectRivalId?: (sourceId: string | null) => void;
  onSelectRivalAtDay?: (sourceId: string, day: number, inAct2: boolean) => void;
  rivalLoading?: boolean;

  /* C5-EX-1 / C5-EX-4: Live Streaming Timeline Horizon & Pace-Setter Benchmark Overlay */
  /** True when the active run is currently streaming live on disk (`live: true` / `status === "in progress"`). */
  isLiveRun?: boolean;
  /** Number of Act I days committed so far on a live streaming run (e.g. 53). */
  committedDays?: number;
  /** Target full Act I horizon on a live streaming run (e.g. 100). */
  targetDays?: number;
  /** True when auto-following the live frontier (`D{committedDays}`). */
  followingLive?: boolean;
  /** Toggle Follow Live mode (clicking snaps to the live frontier or pauses auto-follow). */
  onToggleFollowLive?: () => void;
  /** Explicit Follow Live setter (`C7-EX-1`, invoked with `true` when clicking the live frontier snap pin). */
  onFollowLiveChange?: (following: boolean) => void;

  /* C6-LR-4: Optional localhost 0-LLM Act II machine continuation trigger when no Act II exists yet */
  canTriggerAfterlife?: boolean;
  afterlifeTriggerRunning?: boolean;
  onTriggerAfterlife?: () => void;

  /* Act II continuation */
  continuation: DeckContinuation;
  /** Catalog-advertised last machine day (`activeRunEnriched?.afterlifeLastDay`). */
  afterlifeLastDay?: number | null;
  /** Protocol target (400). */
  protocolTargetDay?: number;
  /** Canonical machine-day display (`machineDisplay`). */
  machineDisplay?: DeckMachineDisplay | null;
  /** Canonical regime chip (`formatDockMachineChipBadge(...)` → `{ text, cls }`). */
  machineChip?: { text: string; cls: string } | null;
  /** `hasValidAfterlifeTelemetry(machineDisplay, validAfterlifeSeries) ? "0" : "—"`. */
  llmCallsText?: string;

  /* Navigation */
  onScrubDay: (day: number) => void;
  onScrubAfterlifeDay: (day: number) => void;
  /** Fires `true` on pointerdown and `false` on pointerup/cancel so playback can pause cleanly mid-drag without clobbering user play/pause intent. */
  onScrubbingChange?: (active: boolean) => void;
  /** Optional override when the Agents Removed gate is thrown (defaults to `onScrubAfterlifeDay(target)`). */
  onEnterAgentsRemoved?: (targetDay: number) => void;
  /** Optional override for the `← Agents Playing` latch (defaults to `onScrubDay(totalDays)`). */
  onExitAgentsRemoved?: () => void;
  onRetryAfterlife?: () => void;
  /** Clicking the score readout (e.g. `openEconomyModal(...)`). */
  onOpenEconomy?: () => void;

  /** Changing this clears sticky hover previews (lens/modal switches). */
  resetKey?: string;
  /** Override cache probe (defaults to `isResearchDayCached`). */
  isDayCached?: (sourceId: string, day: number) => boolean;
  /** Optional controlled pop-out state. */
  productionOpen?: boolean;
  onProductionOpenChange?: (open: boolean) => void;
  /** Hide the built-in `data-act2-score="dock"` score readout (only if index.tsx keeps its own). */
  hideScoreReadout?: boolean;
  /** Optional external ref to the `<footer>` (e.g. existing `dockRef`). */
  dockRef?: { current: HTMLElement | null };
  /** Optional curated warm-brass badge shown in place of the disabled Act II toggle on architectural showcase cities. */
  showcaseBadgeLabel?: string | null;
  /** When true, switches from position: absolute to flex item inside SouthDockLayout so the bar shifts smoothly beside SouthLegendDrawer. */
  embeddedInSouthDock?: boolean;
  /** Optional compact active-filter chip shown at the far left of .etd-topbar whenever the legend drawer is closed. */
  activeFilterChip?: {
    label: string;
    summary?: string;
    enabled: boolean;
    legendOpen: boolean;
    onOpenLegend: () => void;
    onToggleEnabled: (next: boolean) => void;
  } | null;
  /** Cyber-Sumer theme (dark default). Also honours any ancestor `[data-theme="light"]`. */
  theme?: "dark" | "light";
  className?: string;
}

/* ────────────────────────────────────────────────────────────────────────── */
/* Pure helpers (exported for tests / integration)                           */
/* ────────────────────────────────────────────────────────────────────────── */

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Enrich bare seat IDs (e.g. `S13`, `Agent-14`) inside milestone/notification copy with house name alongside seat ID. */
export function formatNamedAgentText(
  text: string,
  agents?: ReadonlyArray<{ seat: string; index: number }>,
): string {
  if (!text || !agents || agents.length === 0) return text;
  const bySeat = new Map<string, string>();
  const byAgentId = new Map<string, { nickname: string; seatId: string }>();
  for (const a of agents) {
    const nick = getAgentColorIdentity(a.seat, a.index).nickname;
    const seatId = agentName(a.seat);
    const label = nick === seatId ? nick : `${nick} (${seatId})`;
    bySeat.set(a.seat, label);
    byAgentId.set(seatId, { nickname: nick, seatId });
  }
  return text
    .replace(/\bS\d+\b/g, (m) => bySeat.get(m) ?? m)
    .replace(/\bAgent-(\d+)\b/g, (full, _n, offset, str) => {
      // Avoid double-wrapping when already inside `Name (Agent-N)`
      const before = offset > 0 ? str.slice(Math.max(0, offset - 2), offset) : "";
      if (before.endsWith("(")) return full;
      const hit = byAgentId.get(full);
      if (!hit || hit.nickname === hit.seatId) return full;
      return `${hit.nickname} (${hit.seatId})`;
    });
}

/** Resolve a human-readable followed agent label ensuring house name + canonical seat ID appear together. */
function formatFollowedLabel(
  raw: string | null | undefined,
  agents?: ReadonlyArray<{ seat: string; index: number }>,
): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!agents || agents.length === 0) return trimmed;
  if (/\(Agent-\d+\)/.test(trimmed)) return trimmed;
  const matched = agents.find((a) => {
    const nick = getAgentColorIdentity(a.seat, a.index).nickname;
    return a.seat === trimmed || agentName(a.seat) === trimmed || nick === trimmed;
  });
  if (!matched) return trimmed;
  const nick = getAgentColorIdentity(matched.seat, matched.index).nickname;
  const sid = agentName(matched.seat);
  return nick === sid ? nick : `${nick} (${sid})`;
}

/** Returns `summary` only when it adds distinct information beyond `label` (avoids "Signals Signals ON"). */
export function dedupeFilterChipSummary(label: string, summary?: string | null): string | null {
  const cleanSummary = summary?.trim() ?? "";
  if (!cleanSummary) return null;
  if (cleanSummary.toLowerCase() === label.trim().toLowerCase()) return null;
  return cleanSummary;
}

/** Era header copy for the viewer & dock. */
export function deckEraLabel(inAct2: boolean): { eyebrow: string; title: string } {
  return inAct2
    ? { eyebrow: "Act II · Agents Removed", title: "Only Policies and Signals Remain" }
    : { eyebrow: "Act I · Swarm Era", title: "Agents Playing" };
}

/** Resolve the honest Act II state from the canonical values already computed in index.tsx. */
export function resolveDeckContinuation(args: {
  /** Catalog advertises a continuation (`afterlifeLastDay > totalDays`). */
  hasAfterlifeAct: boolean;
  /** `afterlifeLoad.status`. */
  loadStatus: "idle" | "loading" | "ok" | "missing" | "error";
  /** `validAfterlifeSeries` (already passed `isValidAfterlifeSeries`). */
  validSeries: AfterlifeSeries | null;
  /** `afterlifeInvalid ? formatValidationReason(malformedReason) : null`. */
  invalidReasonText?: string | null;
  /** `activeAfterlifeUnavailable`. */
  unavailable?: { kind: "error" | "missing"; message?: string } | null;
}): DeckContinuation {
  if (args.unavailable) {
    return args.unavailable.kind === "missing"
      ? { kind: "missing", message: args.unavailable.message || "HTTP 404 continuation missing" }
      : { kind: "error", message: args.unavailable.message || "Continuation load failed" };
  }
  if (args.invalidReasonText) return { kind: "invalid", reason: args.invalidReasonText };
  if (args.validSeries && args.validSeries.points.length > 0) return { kind: "ok", series: args.validSeries };
  if (!args.hasAfterlifeAct) return { kind: "none" };
  if (args.loadStatus === "missing") return { kind: "missing", message: "HTTP 404 continuation missing" };
  if (args.loadStatus === "error") return { kind: "error", message: "Continuation load failed" };
  return { kind: "loading" };
}

/** Center of a day's slot as a % of a lane spanning `[startDay, endDay]` (slot-aligned with the bar graph). */
export function slotCenterPct(day: number, startDay: number, endDay: number): number {
  const n = Math.max(1, endDay - startDay + 1);
  const d = clamp(Math.round(day), startDay, endDay);
  return ((d - startDay + 0.5) / n) * 100;
}

/** Inverse of `slotCenterPct`: pointer ratio `[0, 1]` → day in `[startDay, endDay]`. */
export function dayFromSlotRatio(ratio: number, startDay: number, endDay: number): number {
  const n = Math.max(1, endDay - startDay + 1);
  const r = clamp(Number.isFinite(ratio) ? ratio : 0, 0, 1);
  return clamp(startDay + Math.floor(r * n), startDay, endDay);
}

/** Pure helper: deterministically derive clickable empirical Act II inflection diamonds from `AfterlifeSeries.points` (C2-EX-1). */
export function deriveAct2InflectionMilestones(
  series: AfterlifeSeries | null | undefined,
  safeTotal: number,
): TimelineMilestone[] {
  if (!series || !series.points.length) return [];
  const pts = series.points
    .filter((p) => Number.isFinite(p.day) && Number.isFinite(p.score) && p.day > safeTotal)
    .slice()
    .sort((a, b) => a.day - b.day);
  if (!pts.length) return [];

  const maxDay = pts[pts.length - 1]!.day;
  const span = Math.max(1, maxDay - safeTotal);
  const d100 = Number.isFinite(series.d100Score) && series.d100Score > 0 ? series.d100Score : 0;

  interface Candidate { priority: number; milestone: TimelineMilestone; allowEdge?: boolean }
  const cands: Candidate[] = [];

  if (series.stallVerified === true) {
    const isRev = series.regime === "reversal";
    cands.push({
      priority: 100,
      allowEdge: true,
      milestone: {
        day: series.lastDay,
        kind: "monument",
        title: isRev ? "Reversal Point" : "Growth Stall",
        detail: `${fmtStat(series.lastScore)} · daily gain < 0.1%/day (0 LLM calls)`,
      },
    });
  }

  if (d100 > 0) {
    const multTargets: ReadonlyArray<{ mult: number; prio: number }> = [
      { mult: 2, prio: 86 },
      { mult: 10, prio: 84 },
      { mult: 25, prio: 76 },
    ];
    for (const { mult, prio } of multTargets) {
      const hit = pts.find((p) => p.score >= d100 * mult);
      if (hit) {
        cands.push({
          priority: prio,
          milestone: {
            day: hit.day,
            kind: "wealth",
            title: `${mult}× Day ${safeTotal}`,
            detail: `Crossed ${fmtStat(hit.score)} with 0 LLM calls`,
          },
        });
      }
    }
  }

  const wealthTargets: ReadonlyArray<{ threshold: number; label: string; prio: number }> = [
    { threshold: 10_000_000, label: "10M", prio: 72 },
    { threshold: 100_000_000, label: "100M", prio: 82 },
    { threshold: 500_000_000, label: "500M", prio: 80 },
    { threshold: 1_000_000_000, label: "1B", prio: 88 },
  ];
  for (const { threshold, label, prio } of wealthTargets) {
    if (d100 > 0 && d100 * 1.15 >= threshold) continue;
    const hit = pts.find((p) => p.score >= threshold);
    if (hit) {
      cands.push({
        priority: prio,
        milestone: {
          day: hit.day,
          kind: "wealth",
          title: `${label} Wealth`,
          detail: `Machine economy reached ${fmtStat(hit.score)}`,
        },
      });
    }
  }

  let peakPt: AfterlifePoint | null = null;
  for (const p of pts) {
    if (!Number.isFinite(p.dailyGain) || p.dailyGain <= 0) continue;
    if (!peakPt || p.dailyGain > peakPt.dailyGain) peakPt = p;
  }
  if (peakPt && peakPt.day > safeTotal + 2) {
    cands.push({
      priority: 74,
      allowEdge: peakPt.day >= maxDay - 2,
      milestone: {
        day: peakPt.day,
        kind: "castle",
        title: "Peak Daily Output",
        detail: `+${fmtStat(peakPt.dailyGain)}/day · Score ${fmtStat(peakPt.score)}`,
      },
    });
  }

  const minGap = Math.max(8, Math.round(span * 0.065));
  cands.sort((a, b) => b.priority - a.priority || a.milestone.day - b.milestone.day);
  const picked: TimelineMilestone[] = [];
  for (const c of cands) {
    const d = c.milestone.day;
    if (!c.allowEdge && (d < safeTotal + 3 || d > maxDay - 2)) continue;
    if (picked.some((p) => Math.abs(p.day - d) < minGap)) continue;
    picked.push(c.milestone);
    if (picked.length >= 7) break;
  }
  picked.sort((a, b) => a.day - b.day);
  return picked;
}

/** Pure helper: derive strictly empirical `(day, value)` rival trajectory points for Act I or Act II (EX-2). */
export function buildRivalCurvePoints(
  rival: RivalComparisonRun | null,
  act: "act1" | "act2",
  tab: "score" | "delta",
  startDay: number,
  endDay: number,
): Array<{ day: number; value: number }> {
  if (!rival) return [];
  if (act === "act2") {
    const pts = rival.act2Series?.points;
    if (!pts || !pts.length) return [];
    const out: Array<{ day: number; value: number }> = [];
    for (const p of pts) {
      if (p.day < startDay || p.day > endDay) continue;
      const v = tab === "delta" ? p.dailyGain : p.score;
      if (Number.isFinite(v)) out.push({ day: p.day, value: v });
    }
    out.sort((a, b) => a.day - b.day);
    return out;
  }
  const pts = rival.act1Points;
  if (!pts || !pts.length) return [];
  const sorted = [...pts]
    .filter((p) => Number.isFinite(p.day) && Number.isFinite(p.score) && p.day >= startDay && p.day <= endDay)
    .sort((a, b) => a.day - b.day);
  if (tab === "score") return sorted.map((p) => ({ day: p.day, value: p.score }));
  const out: Array<{ day: number; value: number }> = [];
  let prev: { day: number; score: number } | null = null;
  for (const p of sorted) {
    if (prev) {
      const dv = (p.score - prev.score) / Math.max(1, p.day - prev.day);
      if (Number.isFinite(dv)) out.push({ day: p.day, value: dv });
    } else if (p.day === 1) {
      out.push({ day: p.day, value: p.score });
    }
    prev = p;
  }
  return out;
}

/** Map a horizontal fraction `[0, 1]` inside a multi-day bucket bar linearly to its exact day in `[startDay, endDay]`. */
export function exactDayInBucket(ratioInBar: number, bar: Pick<ProductionBar, "startDay" | "endDay">): number {
  const span = Math.max(1, bar.endDay - bar.startDay + 1);
  const r = clamp(Number.isFinite(ratioInBar) ? ratioInBar : 0, 0, 0.999999);
  return clamp(bar.startDay + Math.floor(r * span), bar.startDay, bar.endDay);
}

export interface ProductionBar {
  key: string;
  /** Representative (last) day of the bar — the day a click scrubs to. */
  day: number;
  startDay: number;
  endDay: number;
  score: number;
  /** Δ score per day (mean over bucket / gap). `NaN` when unknown. */
  delta: number;
  /** True when the bar aggregates more than one day. */
  bucketed: boolean;
  activity?: Partial<Record<ActivityMetric, number>>;
}

/** Act I bars: one per recorded day. Δ uses the Day 0 baseline (score 0) for Day 1 and a per-day mean across gaps. */
export function buildAct1Bars(timeline: readonly DeckTimelinePoint[], totalDays: number): ProductionBar[] {
  const pts = [...timeline]
    .filter((p) => Number.isFinite(p.day) && Number.isFinite(p.score) && p.day >= 1 && p.day <= totalDays)
    .sort((a, b) => a.day - b.day);
  const out: ProductionBar[] = [];
  let prev: { day: number; score: number } | null = null;
  for (const p of pts) {
    let delta = Number.NaN;
    if (prev) delta = (p.score - prev.score) / Math.max(1, p.day - prev.day);
    else if (p.day === 1) delta = p.score; // Day 0 score is 0 by definition (wealth − start wealth − compute)
    out.push({
      key: `a1-${p.day}`,
      day: p.day,
      startDay: p.day,
      endDay: p.day,
      score: p.score,
      delta,
      bucketed: false,
      activity: {
        policies: p.policies,
        workers: p.workers,
        ordersSettled: p.ordersSettled,
        refusals: p.refusals,
        buildingsValue: p.buildingsValue,
      },
    });
    prev = p;
  }
  return out;
}

/** Act II bars: recorded machine days ≥ `startDay`, bucketed to at most `maxBars` crisp bars (bucket score = last day, Δ = mean daily gain). */
export function buildAct2Bars(points: readonly AfterlifePoint[], startDay: number, maxBars = 100): ProductionBar[] {
  const pts = points
    .filter((p) => Number.isFinite(p.day) && Number.isFinite(p.score) && p.day >= startDay)
    .slice()
    .sort((a, b) => a.day - b.day);
  if (!pts.length) return [];
  const k = Math.max(1, Math.ceil(pts.length / Math.max(1, maxBars)));
  const out: ProductionBar[] = [];
  for (let i = 0; i < pts.length; i += k) {
    const chunk = pts.slice(i, i + k);
    const last = chunk[chunk.length - 1]!;
    const gains = chunk.map((c) => c.dailyGain).filter((g) => Number.isFinite(g));
    const delta = gains.length ? gains.reduce((s, g) => s + g, 0) / gains.length : Number.NaN;
    out.push({
      key: `a2-${chunk[0]!.day}`,
      day: last.day,
      startDay: chunk[0]!.day,
      endDay: last.day,
      score: last.score,
      delta,
      bucketed: chunk.length > 1,
    });
  }
  return out;
}

function niceStep(range: number, target: number): number {
  const raw = Math.max(1e-9, range / Math.max(1, target));
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  return (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
}

export interface BarScale {
  /** Normalized `[0, 1]` vertical position (0 = plot bottom). */
  y: (v: number) => number;
  /** Normalized baseline. */
  zero: number;
  ticks: Array<{ t: number; label: string }>;
}

/** Linear / log (or symmetric-log when signed) vertical scale with crisp ticks. */
export function makeBarScale(values: readonly number[], mode: ProductionScale, signed: boolean): BarScale {
  const finite = values.filter((v) => Number.isFinite(v));
  const minV = finite.length ? Math.min(0, ...finite) : 0;
  const maxV = finite.length ? Math.max(0, ...finite) : 1;
  if (mode === "linear") {
    const span = Math.max(1e-9, maxV - minV);
    const step = niceStep(span, 4);
    const lo = signed ? Math.floor(minV / step) * step : 0;
    const hi = Math.max(lo + step, Math.ceil(maxV / step) * step);
    const y = (v: number) => clamp((v - lo) / (hi - lo), 0, 1);
    const ticks: BarScale["ticks"] = [];
    for (let v = lo; v <= hi + step * 0.01; v += step) ticks.push({ t: y(v), label: fmtStat(Math.abs(v) < step * 1e-6 ? 0 : v) });
    return { y, zero: y(0), ticks };
  }
  if (!signed) {
    const pos = finite.filter((v) => v > 0);
    const lo = pos.length ? Math.floor(Math.log10(Math.min(...pos))) : 0;
    const hi = Math.max(lo + 1, pos.length ? Math.ceil(Math.log10(Math.max(...pos))) : 1);
    const y = (v: number) => (v <= 0 ? 0 : clamp((Math.log10(v) - lo) / (hi - lo), 0, 1));
    const every = hi - lo > 6 ? 2 : 1;
    const ticks: BarScale["ticks"] = [];
    for (let e = lo; e <= hi; e += every) ticks.push({ t: y(Math.pow(10, e)), label: fmtStat(Math.pow(10, e)) });
    return { y, zero: 0, ticks };
  }
  const f = (v: number) => Math.sign(v) * Math.log10(1 + Math.abs(v));
  const lo = Math.min(0, f(minV));
  const hi = Math.max(lo + 1, f(maxV));
  const y = (v: number) => clamp((f(v) - lo) / (hi - lo), 0, 1);
  const ticks: BarScale["ticks"] = [{ t: y(0), label: "0" }];
  const maxE = Math.floor(Math.log10(Math.max(1, Math.abs(maxV))));
  const minE = Math.floor(Math.log10(Math.max(1, Math.abs(minV))));
  const every = maxE > 6 ? 2 : 1;
  for (let e = every; e <= maxE; e += every) ticks.push({ t: y(Math.pow(10, e)), label: fmtStat(Math.pow(10, e)) });
  for (let e = every; e <= minE && minV < 0; e += every) ticks.push({ t: y(-Math.pow(10, e)), label: fmtStat(-Math.pow(10, e)) });
  return { y, zero: y(0), ticks };
}

function signed(n: number): string {
  if (!Number.isFinite(n)) return "—";
  return `${n > 0 ? "+" : ""}${fmtStat(n)}`;
}

/** Normalize an already-formatted daily-gain string (e.g. "+1.71M/day") to compact "+1.71M/d" with zero double suffix. */
export function formatCompactDailyGain(raw?: string | null): string {
  if (!raw) return "—";
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "—" || trimmed === "…") return trimmed || "—";
  const base = trimmed.replace(/\s*\/\s*(?:day|d)\s*$/i, "").trim();
  if (!base || base === "—" || base === "…") return base || "—";
  return `${base}/d`;
}

function commodityCss(good: string): string {
  const hex = COMMODITY_HEX[good.toLowerCase()];
  return hex !== undefined ? `#${hex.toString(16).padStart(6, "0")}` : "#94a3b8";
}

const ACTIVITY_LABEL: Record<ActivityMetric, string> = {
  policies: "Policies",
  workers: "Workers",
  ordersSettled: "Orders settled",
  refusals: "Refusals",
  buildingsValue: "Buildings value",
};

const TAB_DEFS: ReadonlyArray<{ id: ProductionTab; label: string; sub: string }> = [
  { id: "score", label: "Score", sub: "Settlement wealth" },
  { id: "delta", label: "Daily Output", sub: "Δ Score/day" },
  { id: "activity", label: "Activity", sub: "Agent programs" },
  { id: "sectors", label: "Sector Breakdown", sub: "Stock & wealth" },
];

const SECTOR_GOODS = ["grain", "bread", "flax", "cloth", "clay", "bricks", "timber", "furniture", "wine"] as const;

const MILESTONE_ICON: Record<SoundMilestoneKind, string> = {
  castle: "Castle",
  monument: "Monument",
  wealth: "Wealth",
  policy: "Policy",
  trade: "Trade Boom",
  crisis: "Crisis",
  rank_change: "Lead Change",
};

/** Classify a recorded milestone into its archival drama category for marker color, shape, and chime. */
export function classifyMilestoneDrama(m: TimelineMilestone): SoundMilestoneKind {
  const hay = `${m.title} ${m.detail}`.toLowerCase();
  if (/stall|revers|refus|crisis|collapse|drop|shortage|deficit|halt|fail/.test(hay)) return "crisis";
  if (/trade|caravan|harbor|port|cart|export|market|boom|order/.test(hay)) return "trade";
  return m.kind;
}

const PREFS_KEY = "eridu.timelineDeck.v1";
interface DeckPrefs { open: boolean; tab: ProductionTab; scale: ProductionScale; activity: ActivityMetric }
function loadPrefs(): DeckPrefs {
  const base: DeckPrefs = { open: false, tab: "score", scale: "log", activity: "policies" };
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(PREFS_KEY) : null;
    if (!raw) return base;
    const p = JSON.parse(raw) as Partial<DeckPrefs>;
    return {
      open: typeof p.open === "boolean" ? p.open : base.open,
      tab: p.tab && TAB_DEFS.some((t) => t.id === p.tab) ? p.tab : base.tab,
      scale: p.scale === "linear" || p.scale === "log" ? p.scale : base.scale,
      activity: p.activity && p.activity in ACTIVITY_LABEL ? p.activity : base.activity,
    };
  } catch {
    return base;
  }
}

let deckUid = 0;

/** Crisp 12px chevron matching North Marginalia Tools ▾ */
function ChevronDownIcon({ open = false, className = "" }: { open?: boolean; className?: string }) {
  return (
    <svg
      viewBox="0 0 12 12"
      width="12"
      height="12"
      aria-hidden="true"
      class={`etd-chevron${open ? " is-open" : ""}${className ? ` ${className}` : ""}`}
    >
      <path d="M2.5 4.25L6 7.75L9.5 4.25" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  );
}

/* ────────────────────────────────────────────────────────────────────────── */
/* Lane: the HUGE scrub track (shared by Act I & Act II)                     */
/* ────────────────────────────────────────────────────────────────────────── */

type ScrubPhase = "down" | "move" | "up" | "key";

interface DeckLaneProps {
  uid: string;
  variant: "act1" | "act2";
  startDay: number;
  endDay: number;
  value: number | null;
  curve: ReadonlyArray<{ day: number; score: number }>;
  milestones?: readonly TimelineMilestone[];
  disabled?: boolean;
  paused?: boolean;
  ariaLabel: string;
  valueText: string;
  resetKey?: string;
  message?: ComponentChildren;
  startCap?: string;
  endCap?: string;
  laneRef?: { current: HTMLDivElement | null };
  renderTip: (day: number) => ComponentChildren;
  onScrub: (day: number, phase: ScrubPhase) => void;
  onScrubbingChange?: (active: boolean) => void;
  onDragDayChange?: (day: number | null) => void;
  /** Optional live-streaming committed frontier day (`committedDays < endDay`); days after this render as hatched pending horizon. */
  liveFrontierDay?: number | null;
  /** C7-EX-1: Called when user clicks the glowing live-frontier pin to snap straight to live & resume Follow Live. */
  onSnapLiveFrontier?: () => void;
  /** Called when clicking a timeline drama marker diamond (camera swoop + audio chime). */
  onMilestoneClick?: (milestone: TimelineMilestone, drama: SoundMilestoneKind) => void;
  /** Optional active frame agents used to enrich milestone tooltips with house names alongside seat IDs. */
  agents?: ReadonlyArray<{ seat: string; index: number }>;
  /** Custom key handling (return true when handled). */
  onKey?: (key: string, cur: number) => boolean;
}

function DeckLane(props: DeckLaneProps) {
  const {
    uid, variant, startDay, endDay, value, curve, milestones = [], disabled, paused,
    ariaLabel, valueText, resetKey, message, startCap, endCap, laneRef, renderTip, onScrub,
    onScrubbingChange, onDragDayChange,
    liveFrontierDay = null, onSnapLiveFrontier, onMilestoneClick, agents, onKey,
  } = props;
  const elRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const rectRef = useRef<{ left: number; width: number } | null>(null);
  const lastDayRef = useRef<number | null>(null);
  const onScrubRef = useRef(onScrub);
  onScrubRef.current = onScrub;
  const onScrubbingChangeRef = useRef(onScrubbingChange);
  onScrubbingChangeRef.current = onScrubbingChange;
  const onDragDayChangeRef = useRef(onDragDayChange);
  onDragDayChangeRef.current = onDragDayChange;
  const [hover, setHover] = useState<{ day: number; milestone?: TimelineMilestone } | null>(null);
  const [dragDay, setDragDay] = useState<number | null>(null);

  const n = Math.max(1, endDay - startDay + 1);
  const shownDay = dragDay ?? value;
  const headPct = shownDay != null ? slotCenterPct(shownDay, startDay, endDay) : null;

  useEffect(() => {
    if (!draggingRef.current) setHover(null);
  }, [value, resetKey]);

  useEffect(() => {
    const clear = () => {
      if (draggingRef.current) {
        draggingRef.current = false;
        onScrubbingChangeRef.current?.(false);
      }
      rectRef.current = null;
      lastDayRef.current = null;
      setDragDay(null);
      onDragDayChangeRef.current?.(null);
      setHover(null);
    };
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("blur", clear);
      if (draggingRef.current) {
        draggingRef.current = false;
        onScrubbingChangeRef.current?.(false);
      }
      onDragDayChangeRef.current?.(null);
    };
  }, []);

  const maxScrubDay = liveFrontierDay != null && liveFrontierDay >= startDay ? Math.min(endDay, liveFrontierDay) : endDay;
  const hasPendingFrontier = liveFrontierDay != null && liveFrontierDay >= startDay && liveFrontierDay < endDay;
  const frontierPct = hasPendingFrontier ? ((liveFrontierDay - startDay + 1) / n) * 100 : null;

  const dayAt = useCallback((clientX: number): number => {
    const rect = (draggingRef.current && rectRef.current) || elRef.current?.getBoundingClientRect();
    if (!rect) return value ?? startDay;
    return clamp(dayFromSlotRatio((clientX - rect.left) / Math.max(1, rect.width), startDay, endDay), startDay, maxScrubDay);
  }, [value, startDay, endDay, maxScrubDay]);

  const hoverDayAt = useCallback((clientX: number): number => {
    const rect = (draggingRef.current && rectRef.current) || elRef.current?.getBoundingClientRect();
    if (!rect) return value ?? startDay;
    return dayFromSlotRatio((clientX - rect.left) / Math.max(1, rect.width), startDay, endDay);
  }, [value, startDay, endDay]);

  const endDrag = useCallback((el?: HTMLElement | null, pointerId?: number) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    rectRef.current = null;
    const last = lastDayRef.current;
    lastDayRef.current = null;
    if (el && pointerId !== undefined && el.hasPointerCapture(pointerId)) {
      try { el.releasePointerCapture(pointerId); } catch { /* ignore */ }
    }
    setDragDay(null);
    onDragDayChangeRef.current?.(null);
    setHover(null);
    if (last != null) onScrubRef.current(last, "up");
    onScrubbingChangeRef.current?.(false);
  }, []);

  const curveGeom = useMemo(() => {
    const W = 1000, H = 100, TOP = 34, BOT = 96;
    const pts = curve.filter((p) => p.day >= startDay && p.day <= endDay && Number.isFinite(p.score));
    if (pts.length < 2) return null;
    const step = Math.max(1, Math.floor(pts.length / 420));
    const sampled = pts.filter((_, i) => i % step === 0 || i === pts.length - 1);
    const logs = sampled.map((p) => Math.log10(Math.max(1, p.score)));
    const minL = Math.min(...logs);
    const maxL = Math.max(minL + 0.2, Math.max(...logs));
    const xOf = (d: number) => (slotCenterPct(d, startDay, endDay) / 100) * W;
    const yOf = (s: number) => BOT - ((Math.log10(Math.max(1, s)) - minL) / (maxL - minL)) * (BOT - TOP);
    const line = sampled.map((p) => `${xOf(p.day).toFixed(1)},${yOf(p.score).toFixed(1)}`).join(" ");
    const first = sampled[0]!, last = sampled[sampled.length - 1]!;
    const area = `${xOf(first.day).toFixed(1)},${H} ${line} ${xOf(last.day).toFixed(1)},${H}`;
    return { W, H, line, area };
  }, [curve, startDay, endDay]);

  const grid = useMemo(() => {
    const major = n > 200 ? 50 : n > 60 ? 10 : n > 14 ? 5 : n > 7 ? 2 : 1;
    const minor: number[] = [];
    const majors: number[] = [];
    for (let d = startDay; d <= endDay; d++) {
      const pct = slotCenterPct(d, startDay, endDay);
      if (d % major === 0) majors.push(pct);
      else if (n <= 160) minor.push(pct);
      else if (d % 10 === 0) minor.push(pct);
    }
    const labels: Array<{ pct: number; text: string; edge?: "start" | "end" }> = [];
    const startPct = slotCenterPct(startDay, startDay, endDay);
    const endPct = slotCenterPct(endDay, startDay, endDay);
    labels.push({ pct: startPct, text: `D${startDay}`, edge: "start" });
    if (endDay > startDay) {
      for (let d = Math.ceil(startDay / major) * major; d <= endDay; d += major) {
        if (d === startDay || d === endDay) continue;
        const pct = slotCenterPct(d, startDay, endDay);
        if (pct < (startCap ? 15 : 5) || pct > (endCap ? 85 : 93)) continue;
        if (Math.abs(pct - startPct) < 4.5 || Math.abs(pct - endPct) < 4.5) continue;
        labels.push({ pct, text: `${d}` });
      }
      labels.push({ pct: endPct, text: `D${endDay}`, edge: "end" });
    }
    return { minor, majors, labels };
  }, [n, startDay, endDay, startCap, endCap]);

  const hoverPct = hover ? slotCenterPct(hover.day, startDay, endDay) : null;
  const tipContent = hover ? renderTip(hover.day) : null;
  const clipId = `${uid}-${variant}-past`;
  const fillId = `${uid}-${variant}-fill`;

  return (
    <div class={`etd-lane-wrap ${variant}`}>
      <div
        ref={(el) => { elRef.current = el; if (laneRef) laneRef.current = el; }}
        class={`etd-lane ${variant}${paused ? " is-paused" : ""}${disabled ? " is-disabled" : ""}${dragDay != null ? " is-dragging" : ""}`}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled ? "true" : undefined}
        aria-label={ariaLabel}
        aria-valuemin={startDay}
        aria-valuemax={endDay}
        aria-valuenow={value ?? startDay}
        aria-valuetext={valueText}
        aria-orientation="horizontal"
        onPointerDown={(e) => {
          if (disabled || e.button !== 0) return;
          const r = e.currentTarget.getBoundingClientRect();
          rectRef.current = { left: r.left, width: Math.max(1, r.width) };
          draggingRef.current = true;
          onScrubbingChangeRef.current?.(true);
          e.currentTarget.setPointerCapture(e.pointerId);
          const d = dayAt(e.clientX);
          lastDayRef.current = d;
          setDragDay(d);
          onDragDayChangeRef.current?.(d);
          setHover({ day: d });
          onScrubRef.current(d, "down");
        }}
        onPointerMove={(e) => {
          if (disabled) return;
          if (draggingRef.current && (e.buttons & 1) === 0) { endDrag(e.currentTarget, e.pointerId); return; }
          if (!draggingRef.current && (e.target as Element | null)?.closest?.(".etd-diamond")) return;
          const hd = draggingRef.current ? dayAt(e.clientX) : hoverDayAt(e.clientX);
          if (!hover || hover.day !== hd || hover.milestone) setHover({ day: hd });
          if (draggingRef.current) {
            const d = dayAt(e.clientX);
            if (d !== lastDayRef.current) {
              lastDayRef.current = d;
              setDragDay(d);
              onDragDayChangeRef.current?.(d);
              onScrubRef.current(d, "move");
            }
          }
        }}
        onPointerUp={(e) => endDrag(e.currentTarget, e.pointerId)}
        onPointerCancel={() => endDrag()}
        onLostPointerCapture={() => endDrag()}
        onPointerLeave={() => { if (!draggingRef.current) setHover(null); }}
        onBlur={() => { if (!draggingRef.current) setHover(null); }}
        onKeyDown={(e) => {
          if (disabled) return;
          const cur = value ?? startDay;
          if (onKey && onKey(e.key, cur)) { e.preventDefault(); e.stopPropagation(); return; }
          const big = Math.max(1, Math.round(n / 10));
          let next: number | null = null;
          if (e.key === "ArrowLeft" || e.key === "ArrowDown") next = cur - (e.shiftKey ? big : 1);
          else if (e.key === "ArrowRight" || e.key === "ArrowUp") next = cur + (e.shiftKey ? big : 1);
          else if (e.key === "PageDown") next = cur - big;
          else if (e.key === "PageUp") next = cur + big;
          else if (e.key === "Home") next = startDay;
          else if (e.key === "End") next = maxScrubDay;
          if (next == null) return;
          e.preventDefault();
          e.stopPropagation();
          onScrubRef.current(clamp(next, startDay, maxScrubDay), "key");
        }}
      >
        <svg class="etd-lane-svg" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" class="etd-fill-top" />
              <stop offset="100%" class="etd-fill-bot" />
            </linearGradient>
            <clipPath id={clipId}>
              <rect x="0" y="0" width={headPct != null ? ((headPct / 100) * 1000).toFixed(1) : "0"} height="100" />
            </clipPath>
          </defs>
          {grid.minor.map((pct) => (
            <line class="etd-grid-minor" x1={(pct * 10).toFixed(1)} x2={(pct * 10).toFixed(1)} y1="58" y2="100" vector-effect="non-scaling-stroke" />
          ))}
          {grid.majors.map((pct) => (
            <line class="etd-grid-major" x1={(pct * 10).toFixed(1)} x2={(pct * 10).toFixed(1)} y1="14" y2="100" vector-effect="non-scaling-stroke" />
          ))}
          {!message && curveGeom && (
            <>
              <polygon class="etd-curve-area ghost" points={curveGeom.area} />
              <polyline class="etd-curve-line ghost" points={curveGeom.line} vector-effect="non-scaling-stroke" />
              <g clip-path={`url(#${clipId})`}>
                <polygon class="etd-curve-area" points={curveGeom.area} fill={`url(#${fillId})`} />
                <polyline class="etd-curve-line" points={curveGeom.line} vector-effect="non-scaling-stroke" />
              </g>
            </>
          )}
          {!message && !curveGeom && headPct != null && (
            <rect class="etd-curve-progress" x="0" y="88" width={((headPct / 100) * 1000).toFixed(1)} height="12" />
          )}
        </svg>

        {message && <div class="etd-lane-msg">{message}</div>}

        {hasPendingFrontier && frontierPct != null && !message && (() => {
          const tooCloseToHead = headPct != null && Math.abs(headPct - frontierPct) < 6.5;
          const showFrontierTag = shownDay != null && liveFrontierDay != null && shownDay < liveFrontierDay && !tooCloseToHead;
          return (
            <>
              <div class="etd-pending-horizon" style={`left:${frontierPct.toFixed(3)}%`} aria-hidden="true" />
              <button
                type="button"
                class="etd-frontier-pin"
                style={`left:${frontierPct.toFixed(3)}%`}
                disabled={disabled}
                aria-label={`Jump to live frontier Day ${liveFrontierDay}`}
                title={`Jump to live frontier Day ${liveFrontierDay} & follow live`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  if (onSnapLiveFrontier) onSnapLiveFrontier();
                  else if (liveFrontierDay != null) onScrubRef.current(liveFrontierDay, "key");
                }}
              >
                <span class="etd-frontier-dot" aria-hidden="true" />
                {showFrontierTag && <em class="etd-frontier-tag">LIVE D{liveFrontierDay}</em>}
              </button>
            </>
          );
        })()}

        {!message && milestones.slice(0, 14).map((m) => {
          if (m.day < startDay || m.day > endDay) return null;
          const pct = slotCenterPct(m.day, startDay, endDay);
          const drama = classifyMilestoneDrama(m);
          return (
            <button
              key={`${m.day}-${m.kind}-${m.title}`}
              type="button"
              class={`etd-diamond k-${m.kind} d-${drama}${value === m.day ? " is-current" : ""}`}
              style={`left:${pct.toFixed(3)}%`}
              tabIndex={disabled ? -1 : 0}
              disabled={disabled}
              aria-label={`Jump to ${MILESTONE_ICON[drama]} milestone Day ${m.day}: ${formatNamedAgentText(m.title, agents)}`}
              onPointerDown={(e) => e.stopPropagation()}
              onPointerEnter={() => { if (!draggingRef.current) setHover({ day: m.day, milestone: m }); }}
              onPointerMove={(e) => { if (!draggingRef.current) e.stopPropagation(); }}
              onPointerLeave={() => { if (!draggingRef.current) setHover(null); }}
              onMouseEnter={() => { if (!draggingRef.current) setHover({ day: m.day, milestone: m }); }}
              onFocus={() => setHover({ day: m.day, milestone: m })}
              onMouseLeave={() => { if (!draggingRef.current) setHover(null); }}
              onBlur={() => setHover(null)}
              onClick={(e) => {
                e.stopPropagation();
                onScrubRef.current(m.day, "key");
                onMilestoneClick?.(m, drama);
              }}
            >
              <i aria-hidden="true" />
            </button>
          );
        })}

        {hoverPct != null && hover && !message && (
          <div class="etd-hover-line" style={`left:${hoverPct.toFixed(3)}%`} aria-hidden="true" />
        )}

        {headPct != null && !message && (
          <div class={`etd-head${headPct < 5 ? " near-start" : headPct > 95 ? " near-end" : ""}`} style={`left:${headPct.toFixed(3)}%`}>
            <span class="etd-head-line" aria-hidden="true" />
            <span class="etd-head-knob" aria-hidden="true" />
          </div>
        )}
      </div>

      {hover && hoverPct != null && !message && tipContent && (
        <div
          class={`etd-tip ${variant}${hover.milestone ? " milestone" : ""}`}
          style={`left:${clamp(hoverPct, 9, 91).toFixed(2)}%`}
          role="tooltip"
        >
          {hover.milestone ? (() => {
            const drama = classifyMilestoneDrama(hover.milestone);
            return (
              <>
                <em class={`etd-tip-kind k-${hover.milestone.kind} d-${drama}`}>{MILESTONE_ICON[drama]} · Day {hover.milestone.day}</em>
                <b>{formatNamedAgentText(hover.milestone.title, agents)}</b>
                <span>{formatNamedAgentText(hover.milestone.detail, agents)}</span>
                <em class="etd-tip-cta">Click to jump &amp; inspect</em>
              </>
            );
          })() : tipContent}
        </div>
      )}

      <div class="etd-ticks" aria-hidden="true">
        {startCap && <span class="etd-cap start">{startCap}</span>}
        {grid.labels.map((l) => (
          <span class={`etd-tick${l.edge ? ` edge-${l.edge}` : ""}`} style={`left:${l.pct.toFixed(3)}%`}>{l.text}</span>
        ))}
        {endCap && <span class="etd-cap end">{endCap}</span>}
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────── */
/* Pop-out Economic Production stage                                         */
/* ────────────────────────────────────────────────────────────────────────── */

interface ProductionStageProps {
  id: string;
  act: "act1" | "act2";
  startDay: number;
  endDay: number;
  currentDay: number | null;
  totalDays: number;
  timeline: readonly DeckTimelinePoint[];
  continuation: DeckContinuation;
  frame?: ResearchDayFrame | null;
  plotBox: { left: number; width: number; right: number } | null;
  tab: ProductionTab;
  scale: ProductionScale;
  activity: ActivityMetric;
  disabled?: boolean;
  onTab: (t: ProductionTab) => void;
  onScale: (s: ProductionScale) => void;
  onActivity: (m: ActivityMetric) => void;
  onScrub: (day: number, phase: ScrubPhase) => void;
  onScrubbingChange?: (active: boolean) => void;
  onDragDayChange?: (day: number | null) => void;
  onRetry?: () => void;
  onClose: () => void;
  rivalOptions?: readonly RivalComparisonRun[];
  selectedRivalId?: string | null;
  onSelectRivalId?: (sourceId: string | null) => void;
  onSelectRivalAtDay?: (sourceId: string, day: number, inAct2: boolean) => void;
  rivalLoading?: boolean;
  isLiveRun?: boolean;
  committedDays?: number;
}

function escSvg(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Synthesize a self-contained, theme-matched publication-grade SVG of the active Economic Production
 * & Cross-Lab Strategic Gap / Pace-Setter chart (`C6-EX-1`).
 */
export function buildProductionChartSvg(opts: {
  act: "act1" | "act2";
  tab: ProductionTab;
  scale: ProductionScale;
  metricName: string;
  startDay: number;
  endDay: number;
  currentDay: number | null;
  totalDays: number;
  hasLiveHorizon: boolean;
  liveCommitted: number;
  bars: readonly ProductionBar[];
  valueOf: (b: ProductionBar) => number;
  yScale: BarScale;
  isSigned: boolean;
  rivals: ReadonlyArray<{
    rival: RivalComparisonRun;
    pts: ReadonlyArray<{ day: number; value: number }>;
    byDay: ReadonlyMap<number, number>;
    dash: string;
  }>;
  endLabels: ReadonlyArray<{
    shortLabel: string;
    color: string;
    xPct: number;
    yPct: number;
    isStall: boolean;
    stallDay: number;
    rightPinned: boolean;
  }>;
  runTitle: string;
  runName: string;
  agentCount?: number | null;
  activeScoreText: string;
  activeDeltaText?: string;
  theme: "dark" | "light";
}): string {
  const W = 1200;
  const H = 450;
  const px = 76;
  const py = 96;
  const pw = 1084;
  const ph = 280;
  const n = Math.max(1, opts.endDay - opts.startDay + 1);
  const light = opts.theme === "light";

  const bg = light ? "#fdfaf4" : "#17120e";
  const panelBg = light ? "#f5efe4" : "#201914";
  const border = light ? "rgba(68,48,28,0.2)" : "rgba(226,186,144,0.22)";
  const gridCol = light ? "rgba(68,48,28,0.13)" : "rgba(226,186,144,0.14)";
  const zeroCol = light ? "rgba(68,48,28,0.42)" : "rgba(226,186,144,0.45)";
  const inkStrong = light ? "#0c0a09" : "#fff8ee";
  const ink = light ? "#292524" : "#e6dacb";
  const muted = light ? "#574f48" : "#a89886";
  const accent = opts.act === "act2" ? (light ? "#b44620" : "#e87a4f") : (light ? "#8a5a12" : "#e2b466");
  const barPos = opts.act === "act2" ? (light ? "#b44620" : "#df6e45") : (light ? "#9e6a16" : "#d9a24b");
  const barNeg = light ? "#b42318" : "#df5d49";
  const barAct = light ? "#1d4ed8" : "#6ca6d8";
  const pillBg = light ? "#fffcf7" : "#140f0c";
  const haloCol = light ? "rgba(253,250,244,0.85)" : "rgba(16,11,8,0.82)";

  const eyebrow =
    opts.act === "act1"
      ? opts.hasLiveHorizon
        ? `LIVE STREAM · D1→D${opts.liveCommitted} OF D${opts.endDay}${opts.rivals.length ? " · PACE TARGET" : ""}`
        : `ACT I · AGENTS PLAYING · D1→D${opts.totalDays}`
      : `ACT II · AUTONOMOUS MACHINE · D${opts.totalDays}→D${opts.endDay} · 0 LLM CALLS`;

  const scaleTag = opts.tab === "activity" ? "Linear" : opts.scale === "log" ? "Log10" : "Linear";
  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escSvg(`Project ERiDU Economic Production — ${opts.runTitle}`)}">`,
    `<defs>`,
    `<linearGradient id="eriduTopBar" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#f6d58f"/><stop offset="55%" stop-color="${accent}"/><stop offset="100%" stop-color="#c45d36"/></linearGradient>`,
    `<pattern id="eriduPendingHatch" width="10" height="10" patternTransform="rotate(-48)" patternUnits="userSpaceOnUse"><line x1="0" y1="0" x2="0" y2="10" stroke="${light ? "rgba(120,82,48,0.16)" : "rgba(226,186,144,0.14)"}" stroke-width="3"/></pattern>`,
    `</defs>`,
    `<rect width="${W}" height="${H}" rx="18" fill="${bg}" stroke="${border}" stroke-width="1.2"/>`,
    `<rect x="0" y="0" width="${W}" height="4" fill="url(#eriduTopBar)"/>`,
    `<rect x="${px}" y="${py}" width="${pw}" height="${ph}" rx="10" fill="${panelBg}" stroke="${border}" stroke-width="1"/>`,
  );

  // Header
  const font = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  parts.push(
    `<text x="${px}" y="34" fill="${accent}" font-family="${font}" font-size="11" font-weight="800" letter-spacing="1.4">${escSvg(eyebrow)}</text>`,
    `<text x="${px}" y="62" fill="${inkStrong}" font-family="${font}" font-size="21" font-weight="800">${escSvg(`Project ERiDU · ${opts.runTitle}`)}</text>`,
    `<text x="${px}" y="82" fill="${muted}" font-family="${font}" font-size="12" font-weight="600">${escSvg(`${opts.metricName} (${scaleTag} scale) · Active Day ${opts.currentDay ?? opts.endDay}: ${opts.activeScoreText}${opts.activeDeltaText ? ` · Δ/day ${opts.activeDeltaText}` : ""}`)}</text>`,
  );

  // Y gridlines & labels
  for (const t of opts.yScale.ticks) {
    const yy = py + (1 - t.t) * ph;
    const isZero = Math.abs(t.t - opts.yScale.zero) < 1e-6;
    parts.push(
      `<line x1="${px}" y1="${yy.toFixed(1)}" x2="${px + pw}" y2="${yy.toFixed(1)}" stroke="${isZero ? zeroCol : gridCol}" stroke-width="${isZero ? 1.4 : 1}" stroke-dasharray="${isZero ? "" : "3 3"}"/>`,
      `<text x="${px - 10}" y="${(yy + 4).toFixed(1)}" text-anchor="end" fill="${muted}" font-family="${font}" font-size="11" font-weight="700">${escSvg(t.label)}</text>`,
    );
  }

  // Live pending horizon
  if (opts.hasLiveHorizon) {
    const fx = px + ((opts.liveCommitted - opts.startDay + 1) / n) * pw;
    const fw = Math.max(0, px + pw - fx);
    parts.push(
      `<rect x="${fx.toFixed(1)}" y="${py}" width="${fw.toFixed(1)}" height="${ph}" fill="url(#eriduPendingHatch)"/>`,
      `<line x1="${fx.toFixed(1)}" y1="${py}" x2="${fx.toFixed(1)}" y2="${py + ph}" stroke="${accent}" stroke-width="1.6" stroke-dasharray="5 4"/>`,
      `<rect x="${(fx + 8).toFixed(1)}" y="${(py + ph - 24).toFixed(1)}" width="118" height="18" rx="6" fill="${pillBg}" stroke="${accent}" stroke-width="1"/>`,
      `<text x="${(fx + 15).toFixed(1)}" y="${(py + ph - 11.5).toFixed(1)}" fill="${accent}" font-family="${font}" font-size="10" font-weight="800">${escSvg(`LIVE D${opts.liveCommitted} → D${opts.endDay}`)}</text>`,
    );
  }

  // Bars
  for (const b of opts.bars) {
    const v = opts.valueOf(b);
    if (!Number.isFinite(v)) continue;
    const bx = px + ((b.startDay - opts.startDay) / n) * pw;
    const bw = Math.max(1.5, ((b.endDay - b.startDay + 1) / n) * pw - (n > 80 ? 1 : 2));
    const yv = opts.yScale.y(v);
    let topNorm = 1 - yv;
    let hNorm = yv;
    let fill = opts.tab === "activity" ? barAct : barPos;
    if (opts.isSigned) {
      if (v >= 0) {
        topNorm = 1 - yv;
        hNorm = yv - opts.yScale.zero;
        fill = barPos;
      } else {
        topNorm = 1 - opts.yScale.zero;
        hNorm = opts.yScale.zero - yv;
        fill = barNeg;
      }
    }
    const bh = Math.max(2, hNorm * ph);
    const by = py + topNorm * ph;
    const isCur = opts.currentDay != null && opts.currentDay >= b.startDay && opts.currentDay <= b.endDay;
    const isFuture = opts.currentDay != null && b.startDay > opts.currentDay;
    parts.push(
      `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="1.5" fill="${fill}" fill-opacity="${isFuture ? "0.35" : "0.92"}"${isCur ? ` stroke="${inkStrong}" stroke-width="1.6"` : ""}/>`,
    );
  }

  // Rival curves
  const xOfDay = (d: number) => px + (slotCenterPct(d, opts.startDay, opts.endDay) / 100) * pw;
  for (const r of opts.rivals) {
    if (!r.pts.length) continue;
    const step = Math.max(1, Math.floor(r.pts.length / 180));
    const sampled = r.pts.filter((_, i) => i % step === 0 || i === r.pts.length - 1);
    const poly = sampled
      .map((p) => `${xOfDay(p.day).toFixed(1)},${(py + (1 - opts.yScale.y(p.value)) * ph).toFixed(1)}`)
      .join(" ");
    parts.push(
      `<polyline fill="none" stroke="${haloCol}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" points="${poly}"/>`,
      `<polyline fill="none" stroke="${escSvg(r.rival.color)}" stroke-width="2.4" stroke-dasharray="${escSvg(r.dash)}" stroke-linecap="round" stroke-linejoin="round" points="${poly}"/>`,
    );
    if (opts.currentDay != null) {
      const rVal = r.byDay.get(opts.currentDay);
      if (rVal != null && Number.isFinite(rVal)) {
        const cx = xOfDay(opts.currentDay);
        const cy = py + (1 - opts.yScale.y(rVal)) * ph;
        parts.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.8" fill="${escSvg(r.rival.color)}" stroke="${inkStrong}" stroke-width="1.8"/>`);
      }
    }
  }

  // Inline end-of-curve labels
  for (const lbl of opts.endLabels) {
    const text = lbl.isStall ? `${lbl.shortLabel} ✕ D${lbl.stallDay}` : lbl.shortLabel;
    const pillW = Math.max(56, text.length * 6.5 + 22);
    const lx = lbl.rightPinned ? px + pw - pillW - 6 : px + (clamp(lbl.xPct + 1.1, 4, 80) / 100) * pw;
    const ly = py + (lbl.yPct / 100) * ph;
    parts.push(
      `<rect x="${lx.toFixed(1)}" y="${(ly - 9.5).toFixed(1)}" width="${pillW.toFixed(1)}" height="19" rx="9.5" fill="${pillBg}" stroke="${escSvg(lbl.isStall ? barNeg : lbl.color)}" stroke-width="1.2"/>`,
      `<circle cx="${(lx + 9).toFixed(1)}" cy="${ly.toFixed(1)}" r="3.4" fill="${escSvg(lbl.color)}"/>`,
      `<text x="${(lx + 16).toFixed(1)}" y="${(ly + 3.5).toFixed(1)}" fill="${inkStrong}" font-family="${font}" font-size="10.5" font-weight="750">${escSvg(text)}</text>`,
    );
  }

  // X ticks
  const major = n > 200 ? 50 : n > 60 ? 10 : n > 14 ? 5 : n > 7 ? 2 : 1;
  const xTickDays = new Set<number>([opts.startDay, opts.endDay]);
  for (let d = Math.ceil(opts.startDay / major) * major; d <= opts.endDay; d += major) xTickDays.add(d);
  for (const d of xTickDays) {
    const tx = xOfDay(d);
    const label = d === opts.startDay || d === opts.endDay ? `D${d}` : String(d);
    parts.push(
      `<text x="${tx.toFixed(1)}" y="${py + ph + 18}" text-anchor="middle" fill="${muted}" font-family="${font}" font-size="11" font-weight="700">${escSvg(label)}</text>`,
    );
  }

  // Provenance footer
  const agentPart = opts.agentCount ? ` · ${opts.agentCount} agents` : "";
  parts.push(
    `<line x1="${px}" y1="408" x2="${px + pw}" y2="408" stroke="${border}" stroke-width="1"/>`,
    `<text x="${px}" y="430" fill="${ink}" font-family="${font}" font-size="11.5" font-weight="650">${escSvg(`Run: ${opts.runName}${agentPart} · Day ${opts.currentDay ?? opts.endDay}/${opts.endDay}`)}</text>`,
    `<text x="${px + pw}" y="430" text-anchor="end" fill="${muted}" font-family="${font}" font-size="11" font-weight="650">${escSvg("Project ERiDU v12 · Open Eridu Observatory")}</text>`,
    `</svg>`,
  );
  return parts.join("\n");
}

function ProductionStage(props: ProductionStageProps) {
  const {
    id, act, startDay, endDay, currentDay, totalDays, timeline, continuation, frame, plotBox,
    tab, scale, activity, disabled, onTab, onScale, onActivity, onScrub, onScrubbingChange, onDragDayChange, onRetry, onClose,
    rivalOptions = [], selectedRivalId = null, onSelectRivalId, onSelectRivalAtDay, rivalLoading = false,
    isLiveRun = false, committedDays,
  } = props;
  const plotRef = useRef<HTMLDivElement | null>(null);
  const rivalMenuRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const lastDayRef = useRef<number | null>(null);
  const onScrubbingChangeRef = useRef(onScrubbingChange);
  onScrubbingChangeRef.current = onScrubbingChange;
  const onDragDayChangeRef = useRef(onDragDayChange);
  onDragDayChangeRef.current = onDragDayChange;
  const [hoverDay, setHoverDay] = useState<number | null>(null);
  const [rivalMenuOpen, setRivalMenuOpen] = useState(false);
  const [svgExported, setSvgExported] = useState(false);

  const finishPlotDrag = useCallback((el?: HTMLElement | null, pointerId?: number) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    if (el && pointerId !== undefined && el.hasPointerCapture(pointerId)) {
      try { el.releasePointerCapture(pointerId); } catch { /* ignore */ }
    }
    const last = lastDayRef.current;
    lastDayRef.current = null;
    onDragDayChangeRef.current?.(null);
    if (last != null) onScrub(last, "up");
    onScrubbingChangeRef.current?.(false);
  }, [onScrub]);

  useEffect(() => {
    const clear = () => finishPlotDrag();
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("blur", clear);
      if (draggingRef.current) {
        draggingRef.current = false;
        onDragDayChangeRef.current?.(null);
        onScrubbingChangeRef.current?.(false);
      }
    };
  }, [finishPlotDrag]);

  useEffect(() => {
    if (!rivalMenuOpen) return;
    const onDown = (e: PointerEvent) => {
      if (rivalMenuRef.current && !rivalMenuRef.current.contains(e.target as Node)) setRivalMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); setRivalMenuOpen(false); }
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [rivalMenuOpen]);

  const topDistinctLabRivals = useMemo(
    () => selectTopDistinctLabRivals(rivalOptions, 3, act === "act2"),
    [rivalOptions, act],
  );
  const isMultiLabMode = selectedRivalId === RIVAL_ALL_LABS_ID && topDistinctLabRivals.length >= 2;
  const activeRivals = useMemo<RivalComparisonRun[]>(() => {
    if (!selectedRivalId) return [];
    if (selectedRivalId === RIVAL_ALL_LABS_ID) return topDistinctLabRivals;
    const one = rivalOptions.find((r) => r.sourceId === selectedRivalId);
    return one ? [one] : [];
  }, [selectedRivalId, topDistinctLabRivals, rivalOptions]);
  const activeRival = activeRivals.length === 1 ? activeRivals[0]! : null;
  const canCompareRival = (tab === "score" || tab === "delta") && rivalOptions.length > 0;

  const rivalSeriesList = useMemo(() => {
    if (!activeRivals.length || (tab !== "score" && tab !== "delta")) return [];
    const dashes = ["6 4", "10 3.5 2 3.5", "3 3"];
    return activeRivals.map((rival, idx) => {
      const pts = buildRivalCurvePoints(rival, act, tab, startDay, endDay);
      const byDay = new Map<number, number>();
      for (const p of pts) byDay.set(p.day, p.value);
      return { rival, pts, byDay, dash: dashes[idx % dashes.length]! };
    });
  }, [activeRivals, act, tab, startDay, endDay]);

  const act2Series = continuation.kind === "ok" ? continuation.series : null;
  const d100 = act2Series?.d100Score ?? 0;
  const act2PointByDay = useMemo(() => {
    const m = new Map<number, AfterlifePoint>();
    for (const p of act2Series?.points ?? []) m.set(p.day, p);
    return m;
  }, [act2Series]);

  const liveCommitted = act === "act1" && isLiveRun ? Math.max(1, Math.min(endDay, Math.round(committedDays ?? totalDays))) : endDay;
  const hasLiveHorizon = act === "act1" && isLiveRun && liveCommitted < endDay;
  const bars = useMemo<ProductionBar[]>(() => {
    if (act === "act1") return buildAct1Bars(timeline, hasLiveHorizon ? liveCommitted : totalDays);
    return act2Series ? buildAct2Bars(act2Series.points, startDay, 100) : [];
  }, [act, timeline, totalDays, act2Series, startDay, hasLiveHorizon, liveCommitted]);

  const availableActivity = useMemo(() => {
    const keys = Object.keys(ACTIVITY_LABEL) as ActivityMetric[];
    return keys.filter((k) => bars.some((b) => Number.isFinite(b.activity?.[k] ?? Number.NaN)));
  }, [bars]);
  const activityMetric: ActivityMetric = availableActivity.includes(activity) ? activity : (availableActivity[0] ?? "policies");

  const valueOf = useCallback((b: ProductionBar): number => {
    if (tab === "delta") return b.delta;
    if (tab === "activity") return b.activity?.[activityMetric] ?? Number.NaN;
    return b.score;
  }, [tab, activityMetric]);

  const isSigned = tab === "delta";
  const effScale: ProductionScale = tab === "activity" ? "linear" : scale;
  const allRivalValues = useMemo(
    () => rivalSeriesList.flatMap((s) => s.pts.map((p) => p.value)),
    [rivalSeriesList],
  );
  const yScale = useMemo(
    () => makeBarScale([...bars.map(valueOf), ...allRivalValues], effScale, isSigned),
    [bars, valueOf, allRivalValues, effScale, isSigned],
  );

  const rivalSvgList = useMemo(() => {
    return rivalSeriesList
      .filter((s) => s.pts.length > 0)
      .map((s) => {
        const step = Math.max(1, Math.floor(s.pts.length / 180));
        const sampled = s.pts.filter((_, i) => i % step === 0 || i === s.pts.length - 1);
        const coords = sampled.map((p) => {
          const x = (slotCenterPct(p.day, startDay, endDay) / 100) * 1000;
          const y = (1 - yScale.y(p.value)) * 100;
          return { day: p.day, x, y };
        });
        const polyline = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
        const last = coords[coords.length - 1]!;
        return { ...s, polyline, last };
      });
  }, [rivalSeriesList, startDay, endDay, yScale]);

  // C4-EX-2: Collision-deconflicted inline end-of-curve labels & stall pins inside `.etd-plot`
  const rivalEndLabels = useMemo(() => {
    if (!rivalSvgList.length || (tab !== "score" && tab !== "delta")) return [];
    const MIN_GAP_PCT = 13.0; // >= ~20px inside 164px plot height
    const MIN_Y = 8;
    const MAX_Y = 92;

    const items = rivalSvgList.map((s) => {
      const xPct = s.last.x / 10;
      const isStall = Boolean(act === "act2" && s.rival.stallVerified && s.last.day < endDay - 1);
      const rightPinned = !isStall && xPct >= 82;
      return {
        id: s.rival.sourceId,
        shortLabel: s.rival.shortLabel,
        color: s.rival.color,
        xPct,
        yPct: clamp(s.last.y, MIN_Y, MAX_Y),
        isStall,
        stallDay: s.last.day,
        rightPinned,
      };
    });

    // Deconflict vertically among right-pinned labels (greedy forward + backward clamp pass)
    const rightGroup = items.filter((it) => it.rightPinned).sort((a, b) => a.yPct - b.yPct);
    for (let i = 1; i < rightGroup.length; i++) {
      const prev = rightGroup[i - 1]!;
      const cur = rightGroup[i]!;
      if (cur.yPct - prev.yPct < MIN_GAP_PCT) cur.yPct = prev.yPct + MIN_GAP_PCT;
    }
    if (rightGroup.length > 0 && rightGroup[rightGroup.length - 1]!.yPct > MAX_Y) {
      rightGroup[rightGroup.length - 1]!.yPct = MAX_Y;
      for (let i = rightGroup.length - 2; i >= 0; i--) {
        const next = rightGroup[i + 1]!;
        const cur = rightGroup[i]!;
        if (next.yPct - cur.yPct < MIN_GAP_PCT) cur.yPct = Math.max(MIN_Y, next.yPct - MIN_GAP_PCT);
      }
    }

    // Also deconflict any mid-plot stalled labels against each other if close in X
    const midGroup = items.filter((it) => !it.rightPinned).sort((a, b) => a.yPct - b.yPct);
    for (let i = 1; i < midGroup.length; i++) {
      const prev = midGroup[i - 1]!;
      const cur = midGroup[i]!;
      if (Math.abs(cur.xPct - prev.xPct) < 22 && cur.yPct - prev.yPct < MIN_GAP_PCT) {
        cur.yPct = Math.min(MAX_Y, prev.yPct + MIN_GAP_PCT);
      }
    }

    return items;
  }, [rivalSvgList, tab, act, endDay]);

  const n = Math.max(1, endDay - startDay + 1);
  const barAt = useCallback((day: number): ProductionBar | null => {
    for (const b of bars) if (day >= b.startDay && day <= b.endDay) return b;
    return null;
  }, [bars]);

  const exactDayAtX = (clientX: number, clampToLive = false): number => {
    const r = plotRef.current?.getBoundingClientRect();
    if (!r) return currentDay ?? startDay;
    const plotRatio = clamp((clientX - r.left) / Math.max(1, r.width), 0, 0.999999);
    const rawDay = dayFromSlotRatio(plotRatio, startDay, endDay);
    const limitDay = clampToLive && hasLiveHorizon ? liveCommitted : endDay;
    const clampedRaw = clamp(rawDay, startDay, limitDay);
    const b = barAt(clampedRaw);
    if (!b || !b.bucketed) return b ? b.day : clampedRaw;
    const barLeftRatio = (b.startDay - startDay) / n;
    const barWidthRatio = Math.max(1e-6, (b.endDay - b.startDay + 1) / n);
    return clamp(exactDayInBucket((plotRatio - barLeftRatio) / barWidthRatio, b), startDay, limitDay);
  };

  const focusBar = (hoverDay != null ? barAt(hoverDay) : null) ?? (currentDay != null ? barAt(currentDay) : null) ?? bars[bars.length - 1] ?? null;
  const focusIsHover = hoverDay != null && focusBar != null && hoverDay >= focusBar.startDay && hoverDay <= focusBar.endDay;
  const exactFocusDay = focusBar
    ? (focusIsHover
        ? hoverDay!
        : (currentDay != null && currentDay >= focusBar.startDay && currentDay <= focusBar.endDay
            ? currentDay
            : focusBar.day))
    : null;
  const exactFocusPt = act === "act2" && exactFocusDay != null ? (act2PointByDay.get(exactFocusDay) ?? null) : null;
  const exactFocusGain = exactFocusPt ? exactFocusPt.dailyGain : (focusBar?.delta ?? Number.NaN);
  const exactFocusScore = exactFocusPt ? exactFocusPt.score : (focusBar?.score ?? Number.NaN);

  const plotStyle = plotBox
    ? `left:${plotBox.left.toFixed(1)}px;width:${plotBox.width.toFixed(1)}px`
    : "left:14px;right:14px";

  const blocked: ComponentChildren | null = (() => {
    if (tab === "sectors") return null;
    if (act === "act2") {
      if (continuation.kind === "loading") return <span class="etd-stage-msg">Loading recorded machine continuation…</span>;
      if (continuation.kind === "missing") return <span class="etd-stage-msg bad">Continuation missing (404) — no Act II production recorded for this run.</span>;
      if (continuation.kind === "error") {
        return (
          <span class="etd-stage-msg bad">
            Continuation unavailable · {continuation.message}
            {onRetry && <button type="button" class="etd-mini-btn" onClick={onRetry}>Retry</button>}
          </span>
        );
      }
      if (continuation.kind === "invalid") {
        return (
          <span class="etd-stage-msg bad">
            Validation failed · {continuation.reason} — scores withheld.
            {onRetry && <button type="button" class="etd-mini-btn" onClick={onRetry}>Reload</button>}
          </span>
        );
      }
      if (continuation.kind === "none") return <span class="etd-stage-msg">No Act II continuation recorded for this run.</span>;
      if (tab === "activity") {
        return (
          <span class="etd-stage-msg">
            Agents removed at D{totalDays} — 0 LLM calls. The D{totalDays} building layout is held constant while {frame ? <b>{fmtStat(frame.totalPolicies)} compiled policies</b> : "compiled policies"} keep compounding wealth (switch to Score view to see vertical wealth spires grow).
          </span>
        );
      }
    }
    if (!bars.length) return <span class="etd-stage-msg">Daily aggregates not loaded yet for this run.</span>;
    if (tab === "activity" && !availableActivity.length) return <span class="etd-stage-msg">No activity aggregates recorded for this run.</span>;
    return null;
  })();

  const focusValue = focusBar ? valueOf(focusBar) : Number.NaN;
  const tabDef = TAB_DEFS.find((t) => t.id === tab)!;
  const metricName = tab === "score" ? "Score" : tab === "delta" ? "Δ Score/day" : tab === "activity" ? ACTIVITY_LABEL[activityMetric] : "Sectors";

  const handleExportChartSvg = useCallback(() => {
    if (!bars.length || tab === "sectors") return;
    try {
      const isDark = Boolean(plotRef.current?.closest?.('[data-theme="dark"]'));
      const isLight = !isDark;
      const runName = frame?.runName ?? "eridu-run";
      const runTitle = frame?.displayTitle ?? frame?.modelName ?? runName;
      const activeDayNum = exactFocusDay ?? currentDay ?? endDay;
      const activeScoreTxt =
        tab === "delta"
          ? signed(focusValue)
          : tab === "score" && focusBar?.bucketed && Number.isFinite(exactFocusScore)
            ? fmtStat(exactFocusScore)
            : Number.isFinite(focusValue)
              ? fmtStat(focusValue)
              : "—";
      const deltaTxt = Number.isFinite(exactFocusGain) ? signed(exactFocusGain) : undefined;
      const svg = buildProductionChartSvg({
        act,
        tab,
        scale: effScale,
        metricName,
        startDay,
        endDay,
        currentDay: activeDayNum,
        totalDays,
        hasLiveHorizon,
        liveCommitted,
        bars,
        valueOf,
        yScale,
        isSigned,
        rivals: rivalSeriesList,
        endLabels: rivalEndLabels,
        runTitle,
        runName,
        agentCount: frame?.agentCount ?? null,
        activeScoreText: activeScoreTxt,
        activeDeltaText: deltaTxt,
        theme: isLight ? "light" : "dark",
      });
      const slug = runName.replace(/[^a-z0-9_-]+/gi, "-").replace(/^-|-$/g, "").slice(0, 48) || "run";
      const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `eridu-production-${slug}-d${activeDayNum}.svg`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setSvgExported(true);
      window.setTimeout(() => setSvgExported(false), 2000);
    } catch {
      /* ignore export denial */
    }
  }, [
    bars, tab, frame, exactFocusDay, currentDay, endDay, focusValue, focusBar, exactFocusScore, exactFocusGain,
    act, effScale, metricName, startDay, totalDays, hasLiveHorizon, liveCommitted, valueOf, yScale, isSigned,
    rivalSeriesList, rivalEndLabels,
  ]);

  return (
    <section
      id={id}
      class={`etd-stage ${act}`}
      aria-label={`Economic production bar graph — ${act === "act1" ? "Act I, Agents Playing" : "Act II, Only Policies and Signals Remain"}`}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}
    >
      <header class="etd-stage-head">
        <div class="etd-stage-title">
          <span class="etd-stage-eyebrow">
            {act === "act1"
              ? hasLiveHorizon
                ? `LIVE STREAM · D1→D${liveCommitted} of D${endDay}${activeRivals.length > 0 ? " · Pace Target Active" : ""}`
                : `Act I · Agents Playing · D1→D${totalDays}`
              : `Act II · Autonomous Machine · D${totalDays}→D${endDay} · 0 LLM`}
          </span>
          <b>Economic Production</b>
        </div>
        <div class="etd-stage-tabs" role="tablist" aria-label="Production metric">
          {TAB_DEFS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              class="etd-tab"
              aria-selected={tab === t.id}
              aria-controls={`${id}-body`}
              onClick={() => onTab(t.id)}
            >
              <b>{t.label}</b>
              <small>{t.sub}</small>
            </button>
          ))}
        </div>
        <div class="etd-stage-tools">
          {tab === "activity" && act === "act1" && availableActivity.length > 0 && (
            <div class="etd-seg" role="group" aria-label="Activity metric">
              {availableActivity.map((m) => (
                <button key={m} type="button" aria-pressed={activityMetric === m} onClick={() => onActivity(m)}>{ACTIVITY_LABEL[m]}</button>
              ))}
            </div>
          )}
          {(tab === "score" || tab === "delta") && (
            <div class="etd-seg" role="group" aria-label="Vertical scale">
              <button type="button" aria-pressed={scale === "linear"} onClick={() => onScale("linear")}>Linear</button>
              <button type="button" aria-pressed={scale === "log"} onClick={() => onScale("log")}>Log</button>
            </div>
          )}
          {tab !== "sectors" && bars.length > 0 && !blocked && (
            <button
              type="button"
              class={`etd-svg-export-btn${svgExported ? " is-done" : ""}`}
              onClick={handleExportChartSvg}
              title="Download publication-grade vector SVG of this production & rival chart"
              aria-label="Export Economic Production chart as SVG"
            >
              <svg viewBox="0 0 16 16" width="11.5" height="11.5" aria-hidden="true">
                <path d="M8 2.2v7.6M5 7l3 3 3-3M2.8 11.8v1.4a1 1 0 001 1h8.4a1 1 0 001-1v-1.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
              <span>{svgExported ? "SVG ✓" : "SVG"}</span>
            </button>
          )}
          {canCompareRival && onSelectRivalId && (
            <div class="etd-rival-wrap" ref={rivalMenuRef}>
              <button
                type="button"
                class={`etd-rival-btn${activeRivals.length > 0 ? " is-on" : ""}${isMultiLabMode ? " is-multi" : ""}`}
                style={activeRival ? `--rival-col:${activeRival.color}` : undefined}
                aria-haspopup="menu"
                aria-expanded={rivalMenuOpen}
                onClick={() => setRivalMenuOpen((v) => !v)}
                title="Overlay matched-scale peer model trajectories"
              >
                {isMultiLabMode ? (
                  <span class="etd-rival-dots" aria-hidden="true">
                    {topDistinctLabRivals.map((r) => (
                      <i key={r.sourceId} style={`background:${r.color}`} />
                    ))}
                  </span>
                ) : (
                  <span class="etd-rival-dot" aria-hidden="true" />
                )}
                <span>
                  {isMultiLabMode
                    ? `vs Top ${topDistinctLabRivals.length} Labs`
                    : activeRival
                      ? `vs ${activeRival.shortLabel}`
                      : "vs Rival"}
                </span>
                <ChevronDownIcon open={rivalMenuOpen} />
              </button>
              {rivalMenuOpen && (
                <div class="etd-rival-pop" role="menu" aria-label="Select rival model trajectory">
                  <span class="etd-rival-head">Compare Matched-Scale Peer Runs</span>
                  {activeRivals.length > 0 && (
                    <button
                      type="button"
                      role="menuitem"
                      class="etd-rival-item is-clear"
                      onClick={() => { onSelectRivalId(null); setRivalMenuOpen(false); }}
                    >
                      <span class="etd-rival-txt"><b>Clear Rival Overlay</b><small>Show active run only</small></span>
                    </button>
                  )}
                  {topDistinctLabRivals.length >= 2 && (
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={isMultiLabMode}
                      class={`etd-rival-item is-multi-opt${isMultiLabMode ? " is-active" : ""}`}
                      onClick={() => { onSelectRivalId(isMultiLabMode ? null : RIVAL_ALL_LABS_ID); setRivalMenuOpen(false); }}
                    >
                      <span class="etd-rival-dots" aria-hidden="true">
                        {topDistinctLabRivals.map((r) => (
                          <i key={r.sourceId} style={`background:${r.color}`} />
                        ))}
                      </span>
                      <span class="etd-rival-txt">
                        <b>Top {topDistinctLabRivals.length} Frontier Labs</b>
                        <small>{topDistinctLabRivals.map((r) => r.shortLabel).join(" · ")}</small>
                      </span>
                      {isMultiLabMode && <span class="etd-rival-check" aria-hidden="true">✓</span>}
                    </button>
                  )}
                  {rivalOptions.map((r) => {
                    const isSel = r.sourceId === selectedRivalId;
                    const subScore = act === "act2"
                      ? (r.stallVerified && r.afterlifeLastDay
                          ? `Stalled D${r.afterlifeLastDay}${r.afterlifeLastScore != null ? ` · ${fmtStat(r.afterlifeLastScore)}` : ""}`
                          : r.afterlifeLastScore != null
                            ? `D${r.afterlifeLastDay ?? 400}: ${fmtStat(r.afterlifeLastScore)}`
                            : "No Act II")
                      : (r.finalScore != null ? `D100: ${fmtStat(r.finalScore)}` : `N=${r.agentCount}`);
                    return (
                      <button
                        key={r.sourceId}
                        type="button"
                        role="menuitemradio"
                        aria-checked={isSel}
                        class={`etd-rival-item${isSel ? " is-active" : ""}`}
                        style={`--rival-col:${r.color}`}
                        onClick={() => { onSelectRivalId(isSel ? null : r.sourceId); setRivalMenuOpen(false); }}
                      >
                        <span class="etd-rival-dot" aria-hidden="true" />
                        <span class="etd-rival-txt">
                          <b>{r.label}</b>
                          <small>{r.labName ? `${r.labName} · ` : ""}N={r.agentCount} · {subScore}</small>
                        </span>
                        {isSel && <span class="etd-rival-check" aria-hidden="true">✓</span>}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          <button type="button" class="etd-stage-close" onClick={onClose} aria-label="Close production bar graph" title="Close (Esc)">×</button>
        </div>
      </header>

      <div class={`etd-stage-body${tab === "sectors" ? " is-sectors" : ""}`} id={`${id}-body`} role="tabpanel" aria-label={tabDef.label}>
        {tab === "sectors" ? (
          <SectorBreakdown frame={frame ?? null} act={act} totalDays={totalDays} continuation={continuation} />
        ) : blocked ? (
          <div class="etd-stage-blocked" style={plotStyle}>{blocked}</div>
        ) : (
          <>
            {focusBar && (
              <div class="etd-readout-bar" style={plotStyle} aria-live="polite">
                <span class="etd-rb-tag">
                  {focusIsHover ? "Preview" : "Selected"} · {focusBar.bucketed ? `D${focusBar.startDay}–D${focusBar.endDay}` : `Day ${focusBar.day}`}
                </span>
                <span class="etd-rb-hero">
                  <small>
                    {focusBar.bucketed && tab === "delta"
                      ? `Avg Δ/day (D${focusBar.startDay}–D${focusBar.endDay})`
                      : focusBar.bucketed && tab === "score" && exactFocusDay != null
                        ? `Day ${exactFocusDay} Score`
                        : metricName}
                  </small>
                  <b class={tab === "delta" ? (focusValue < 0 ? "neg" : "pos") : undefined}>
                    {tab === "delta"
                      ? signed(focusValue)
                      : tab === "score" && focusBar.bucketed && Number.isFinite(exactFocusScore)
                        ? fmtStat(exactFocusScore)
                        : Number.isFinite(focusValue) ? fmtStat(focusValue) : "—"}
                  </b>
                </span>
                {focusBar.bucketed && exactFocusDay != null && Number.isFinite(exactFocusGain) && (
                  <span class="etd-rb-item">
                    <small>Day {exactFocusDay} Δ/day</small>
                    <b class={exactFocusGain < 0 ? "neg" : "pos"}>{signed(exactFocusGain)}</b>
                  </span>
                )}
                {tab !== "score" && (
                  <span class="etd-rb-item">
                    <small>{focusBar.bucketed && exactFocusDay != null ? `Day ${exactFocusDay} Score` : "Score"}</small>
                    <b>{fmtStat(focusBar.bucketed && Number.isFinite(exactFocusScore) ? exactFocusScore : focusBar.score)}</b>
                  </span>
                )}
                {tab !== "delta" && (
                  <span class="etd-rb-item">
                    <small>{focusBar.bucketed ? `Avg Δ/day (D${focusBar.startDay}–D${focusBar.endDay})` : "Δ/day"}</small>
                    <b class={focusBar.delta < 0 ? "neg" : "pos"}>{signed(focusBar.delta)}</b>
                  </span>
                )}
                {act === "act2" && d100 > 0 && (
                  <span class="etd-rb-item">
                    <small>vs D{totalDays}</small>
                    <b class="pos">{((Number.isFinite(exactFocusScore) ? exactFocusScore : focusBar.score) / d100).toFixed(2)}×</b>
                  </span>
                )}
                {activeRivals.length > 0 && (tab === "score" || tab === "delta") && (() => {
                  const fDay = exactFocusDay ?? focusBar.day;
                  const activeVal = tab === "score"
                    ? (focusBar.bucketed && Number.isFinite(exactFocusScore) ? exactFocusScore : focusBar.score)
                    : (focusBar.bucketed && Number.isFinite(exactFocusGain) ? exactFocusGain : focusBar.delta);

                  const formatGap = (s: typeof rivalSeriesList[number], compact: boolean): string => {
                    const r = s.rival;
                    const rVal = s.byDay.get(fDay);
                    const rLastDay = r.act2Series?.lastDay ?? r.afterlifeLastDay ?? null;
                    if (rivalLoading && !s.pts.length) return compact ? `${r.shortLabel} …` : `Loading ${r.shortLabel}…`;
                    if (act === "act2" && rLastDay != null && fDay > rLastDay) {
                      return r.stallVerified
                        ? `${r.shortLabel} ${compact ? "stall" : "stalled"} D${rLastDay}`
                        : `${r.shortLabel} D${rLastDay}`;
                    }
                    if (rVal != null && Number.isFinite(rVal)) {
                      if (tab === "score" && Number.isFinite(activeVal) && activeVal > 0 && rVal > 0) {
                        const ratioStr = formatGapRatio(activeVal / rVal);
                        return compact
                          ? `${r.shortLabel} ${ratioStr}`
                          : `${ratioStr} vs ${r.shortLabel} (${fmtStat(rVal)})`;
                      }
                      return `${r.shortLabel} ${tab === "delta" ? signed(rVal) : fmtStat(rVal)}`;
                    }
                    return compact ? `${r.shortLabel} —` : `${r.shortLabel}: no D${fDay} data`;
                  };

                  if (isMultiLabMode) {
                    return (
                      <div class="etd-rb-multilab" role="group" aria-label="Multi-lab rival comparison">
                        {hasLiveHorizon && <span class="etd-rb-pace-tag" title="Finished frontier runs plotted across full horizon as live pace targets">Pace · D{fDay}</span>}
                        {rivalSeriesList.map((s) => (
                          <button
                            key={s.rival.sourceId}
                            type="button"
                            class="etd-rb-labchip"
                            style={`--rival-col:${s.rival.color}`}
                            disabled={!onSelectRivalAtDay}
                            onClick={() => onSelectRivalAtDay?.(s.rival.sourceId, fDay, act === "act2")}
                            title={`Click to switch city to ${s.rival.label} at Day ${fDay}`}
                          >
                            <span class="etd-rival-dot" aria-hidden="true" />
                            <b>{formatGap(s, true)}</b>
                            {onSelectRivalAtDay && <em aria-hidden="true">→</em>}
                          </button>
                        ))}
                      </div>
                    );
                  }

                  const s0 = rivalSeriesList[0];
                  if (!s0) return null;
                  return (
                    <span class="etd-rb-rival" style={`--rival-col:${s0.rival.color}`}>
                      <span class="etd-rival-dot" aria-hidden="true" />
                      <b>{formatGap(s0, false)}</b>
                      {onSelectRivalAtDay && (
                        <button
                          type="button"
                          class="etd-rival-swap"
                          onClick={() => onSelectRivalAtDay(s0.rival.sourceId, fDay, act === "act2")}
                          title={`Switch city to ${s0.rival.label} at Day ${fDay}`}
                        >
                          Swap to {s0.rival.shortLabel} →
                        </button>
                      )}
                    </span>
                  );
                })()}
                {activeRivals.length === 0 && <span class="etd-rb-hint">Click or drag any bar to scrub</span>}
              </div>
            )}
            <div
              ref={plotRef}
              class={`etd-plot tab-${tab}${disabled ? " is-disabled" : ""}`}
              style={plotStyle}
              role="slider"
              tabIndex={disabled ? -1 : 0}
              aria-label={`${metricName} bars — select a day`}
              aria-valuemin={startDay}
              aria-valuemax={endDay}
              aria-valuenow={currentDay ?? startDay}
              aria-valuetext={focusBar ? `Day ${exactFocusDay ?? focusBar.day}: ${metricName} ${Number.isFinite(focusValue) ? fmtStat(focusValue) : "not recorded"}` : "No data"}
              onPointerDown={(e) => {
                if (disabled || e.button !== 0) return;
                draggingRef.current = true;
                onScrubbingChangeRef.current?.(true);
                e.currentTarget.setPointerCapture(e.pointerId);
                const d = exactDayAtX(e.clientX, true);
                lastDayRef.current = d;
                setHoverDay(d);
                onDragDayChangeRef.current?.(d);
                onScrub(d, "down");
              }}
              onPointerMove={(e) => {
                const d = exactDayAtX(e.clientX, draggingRef.current);
                setHoverDay(d);
                if (!draggingRef.current) return;
                if ((e.buttons & 1) === 0) { finishPlotDrag(e.currentTarget, e.pointerId); return; }
                if (d !== lastDayRef.current) {
                  lastDayRef.current = d;
                  onDragDayChangeRef.current?.(d);
                  onScrub(d, "move");
                }
              }}
              onPointerUp={(e) => finishPlotDrag(e.currentTarget, e.pointerId)}
              onPointerCancel={() => finishPlotDrag()}
              onLostPointerCapture={() => finishPlotDrag()}
              onPointerLeave={() => { if (!draggingRef.current) setHoverDay(null); }}
              onKeyDown={(e) => {
                if (disabled || !bars.length) return;
                const cur = currentDay ?? startDay;
                const limitDay = hasLiveHorizon ? liveCommitted : endDay;
                let targetDay: number | null = null;
                if (e.key === "ArrowLeft") targetDay = Math.max(startDay, cur - 1);
                else if (e.key === "ArrowRight") targetDay = Math.min(limitDay, cur + 1);
                else if (e.key === "Home") targetDay = startDay;
                else if (e.key === "End") targetDay = limitDay;
                if (targetDay == null) return;
                e.preventDefault();
                e.stopPropagation();
                onScrub(targetDay, "key");
              }}
            >
              {yScale.ticks.map((t) => (
                <i class={`etd-hgrid${Math.abs(t.t - yScale.zero) < 1e-6 ? " zero" : ""}`} style={`bottom:${(t.t * 100).toFixed(2)}%`} aria-hidden="true" />
              ))}
              {hasLiveHorizon && (() => {
                const fPct = ((liveCommitted - startDay + 1) / n) * 100;
                return (
                  <div class="etd-plot-pending" style={`left:${fPct.toFixed(3)}%`} aria-hidden="true">
                    <span class="etd-plot-frontier-tag">LIVE D{liveCommitted} → D{endDay}</span>
                  </div>
                );
              })()}
              <div class="etd-yaxis-inline" aria-hidden="true">
                {yScale.ticks.map((t) => (
                  <span style={`bottom:${(t.t * 100).toFixed(2)}%`}>{t.label}</span>
                ))}
              </div>
              {bars.map((b) => {
                const v = valueOf(b);
                const left = ((b.startDay - startDay) / n) * 100;
                const width = ((b.endDay - b.startDay + 1) / n) * 100;
                const isCur = currentDay != null && currentDay >= b.startDay && currentDay <= b.endDay;
                const isFuture = currentDay != null && b.startDay > currentDay;
                const isHover = hoverDay != null && hoverDay >= b.startDay && hoverDay <= b.endDay;
                let bottom = 0, height = 0, cls = "score";
                if (Number.isFinite(v)) {
                  const yv = yScale.y(v);
                  if (isSigned) {
                    if (v >= 0) { bottom = yScale.zero; height = yv - yScale.zero; cls = "pos"; }
                    else { bottom = yv; height = yScale.zero - yv; cls = "neg"; }
                    if (Math.abs(v) < 1e-9) cls = "flat";
                  } else {
                    height = yv;
                    cls = tab === "activity" ? "act" : "score";
                  }
                }
                return (
                  <div
                    key={b.key}
                    class={`etd-bar-slot${isCur ? " is-current" : ""}${isFuture ? " is-future" : ""}${isHover ? " is-hover" : ""}`}
                    style={`left:${left.toFixed(3)}%;width:${width.toFixed(3)}%`}
                    aria-hidden="true"
                  >
                    {Number.isFinite(v) ? (
                      <i class={`etd-bar ${cls}`} style={`bottom:${(bottom * 100).toFixed(2)}%;height:max(2px, ${(height * 100).toFixed(2)}%)`} />
                    ) : (
                      <i class="etd-bar missing" />
                    )}
                  </div>
                );
              })}
              {rivalSvgList.length > 0 && (tab === "score" || tab === "delta") && (() => {
                const fDay = exactFocusDay ?? focusBar?.day ?? null;
                return (
                  <svg class="etd-rival-svg" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
                    {rivalSvgList.map((s) => {
                      const rVal = fDay != null ? s.byDay.get(fDay) : undefined;
                      const dotX = fDay != null ? (slotCenterPct(fDay, startDay, endDay) / 100) * 1000 : null;
                      const dotY = rVal != null && Number.isFinite(rVal) ? (1 - yScale.y(rVal)) * 100 : null;
                      return (
                        <g key={s.rival.sourceId}>
                          <polyline
                            class="etd-rival-halo"
                            fill="none"
                            stroke-width="4"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            vector-effect="non-scaling-stroke"
                            points={s.polyline}
                          />
                          <polyline
                            fill="none"
                            stroke={s.rival.color}
                            stroke-width="2"
                            stroke-dasharray={s.dash}
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            vector-effect="non-scaling-stroke"
                            points={s.polyline}
                          />
                          {act === "act2" && s.rival.stallVerified && (
                            <circle class="etd-rival-stall-dot" cx={s.last.x.toFixed(1)} cy={s.last.y.toFixed(1)} r="3.8" stroke-width="1.5" vector-effect="non-scaling-stroke" />
                          )}
                          {dotX != null && dotY != null && (
                            <circle class="etd-rival-marker" cx={dotX.toFixed(1)} cy={dotY.toFixed(1)} r="4.2" fill={s.rival.color} stroke-width="1.8" vector-effect="non-scaling-stroke" />
                          )}
                        </g>
                      );
                    })}
                  </svg>
                );
              })()}
              {rivalEndLabels.length > 0 && (
                <div class="etd-curve-labels" aria-hidden="true">
                  {rivalEndLabels.map((lbl) => (
                    <span
                      key={lbl.id}
                      class={`etd-curve-label${lbl.rightPinned ? " is-right" : " is-mid"}${lbl.isStall ? " is-stall" : ""}`}
                      style={
                        lbl.rightPinned
                          ? `top:${lbl.yPct.toFixed(2)}%;--rival-col:${lbl.color}`
                          : `top:${lbl.yPct.toFixed(2)}%;left:${clamp(lbl.xPct + 1.1, 4, 80).toFixed(2)}%;--rival-col:${lbl.color}`
                      }
                    >
                      <span class="etd-rival-dot" />
                      <b>{lbl.shortLabel}</b>
                      {lbl.isStall && <em>✕ D{lbl.stallDay}</em>}
                    </span>
                  ))}
                </div>
              )}
              {hoverDay != null && (() => {
                const b = barAt(hoverDay);
                if (!b) return null;
                const v = valueOf(b);
                const pct = slotCenterPct(hoverDay, startDay, endDay);
                const hPt = act === "act2" ? (act2PointByDay.get(hoverDay) ?? act2PointByDay.get(b.day) ?? null) : null;
                return (
                  <div class="etd-bar-tip" style={`left:${clamp(pct, 8, 92).toFixed(2)}%`} role="tooltip">
                    <em>{b.bucketed ? `Day ${hoverDay} (${b.startDay}–${b.endDay})` : `Day ${b.day}`}</em>
                    <b>{tab === "delta" ? signed(v) : (b.bucketed && tab === "score" && hPt ? fmtStat(hPt.score) : Number.isFinite(v) ? fmtStat(v) : "—")}</b>
                    <span>
                      {b.bucketed && tab === "delta"
                        ? `Avg Δ/day${hPt ? ` · D${hoverDay} ${signed(hPt.dailyGain)}` : ""}`
                        : metricName}
                    </span>
                  </div>
                );
              })()}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

function SectorBreakdown({
  frame,
  act,
  totalDays,
  continuation,
}: {
  frame: ResearchDayFrame | null;
  act: "act1" | "act2";
  totalDays: number;
  continuation: DeckContinuation;
}) {
  const data = useMemo(() => {
    if (!frame) return null;
    const stock: Record<string, number> = {};
    for (const a of frame.agents) {
      for (const [g, q] of Object.entries(a.stock ?? {})) {
        if (Number.isFinite(q)) stock[g] = (stock[g] ?? 0) + q;
      }
    }
    const goods = SECTOR_GOODS.map((g) => ({ good: g, qty: stock[g] ?? 0 }));
    const maxQ = Math.max(1, ...goods.map((g) => g.qty));
    const agents = [...frame.agents]
      .filter((a) => Number.isFinite(a.wealth))
      .sort((a, b) => b.wealth - a.wealth)
      .slice(0, 8);
    const maxW = Math.max(1, ...agents.map((a) => Math.abs(a.wealth)));

    const nAgents = Math.max(1, frame.agentCount || frame.agents.length);
    const policiesPerAgent = (frame.totalPolicies / nAgents).toFixed(1);
    const totalCarts = frame.carts?.length ?? 0;
    const policyCarts = totalCarts > 0 ? frame.carts.filter((c) => c.by === "policy").length : 0;
    const policyTradePct = totalCarts > 0 ? Math.round((policyCarts / totalCarts) * 100) : null;
    const sleepPct = Math.round((frame.asleepCount / nAgents) * 100);

    let verdictVal = "Act I only";
    let verdictSub = "No machine run";
    let verdictTone: "gold" | "terra" | "coral" | "muted" = "muted";
    if (continuation.kind === "ok") {
      const s = continuation.series;
      const mult = s.d100Score > 0 && Number.isFinite(s.lastScore) ? s.lastScore / s.d100Score : null;
      const multTxt = mult != null ? `${mult >= 100 ? Math.round(mult) : mult.toFixed(1)}×` : fmtStat(s.lastScore);
      if (s.stallVerified) {
        verdictVal = `Stalled D${s.lastDay}`;
        verdictSub = `${multTxt} · 0 LLM`;
        verdictTone = "coral";
      } else {
        const regLabel =
          s.regime === "accelerating" ? "Accelerating" :
          s.regime === "linear" ? "Near-Linear" :
          s.regime === "decelerating" ? "Decelerating" :
          s.regime === "reversal" ? "Reversal" :
          s.regime === "incomplete" ? `Incomplete D${s.lastDay}` :
          "Compounding";
        verdictVal = `${regLabel} · ${multTxt}`;
        verdictSub = `D${s.lastDay} · ${fmtStat(s.lastScore)}`;
        verdictTone = s.regime === "reversal" ? "coral" : "terra";
      }
    } else if (continuation.kind === "loading") {
      verdictVal = "Loading…";
      verdictSub = "Fetching Act II";
      verdictTone = "muted";
    } else if (continuation.kind === "missing") {
      verdictVal = "No Act II";
      verdictSub = "Act I recorded";
      verdictTone = "muted";
    } else if (continuation.kind === "invalid") {
      verdictVal = "Invalid Act II";
      verdictSub = "Validation failed";
      verdictTone = "coral";
    } else if (continuation.kind === "error") {
      verdictVal = "Load error";
      verdictSub = "Retry required";
      verdictTone = "coral";
    }

    return {
      goods,
      maxQ,
      agents,
      maxW,
      kpis: [
        {
          id: "policies",
          label: "Compiled Policies",
          value: fmtStat(frame.totalPolicies),
          sub: `${policiesPerAgent}/agent`,
          tone: "gold" as const,
        },
        {
          id: "trade",
          label: "Policy-Driven Trade",
          value: policyTradePct != null ? `${policyTradePct}%` : "—",
          sub: totalCarts > 0 ? `${policyCarts}/${totalCarts} routes` : "No active routes",
          tone: policyTradePct != null && policyTradePct >= 60 ? ("terra" as const) : ("gold" as const),
        },
        {
          id: "sleep",
          label: "Autonomous Sleep",
          value: `${sleepPct}%`,
          sub: `${frame.asleepCount}/${frame.agentCount} asleep`,
          tone: sleepPct >= 50 ? ("gold" as const) : ("muted" as const),
        },
        {
          id: "verdict",
          label: "Act II Verdict",
          value: verdictVal,
          sub: verdictSub,
          tone: verdictTone,
        },
      ],
    };
  }, [frame, continuation]);

  if (!frame || !data) return <div class="etd-stage-blocked centered"><span class="etd-stage-msg">Day snapshot not loaded.</span></div>;
  return (
    <div class="etd-sector-wrap">
      <div class="etd-why-strip" role="group" aria-label="Run summary metrics">
        {data.kpis.map((k) => (
          <div key={k.id} class={`etd-why-kpi tone-${k.tone}`}>
            <span class="etd-why-lbl">{k.label}</span>
            <div class="etd-why-row">
              <b>{k.value}</b>
              <small>{k.sub}</small>
            </div>
          </div>
        ))}
      </div>
      <div class="etd-sectors">
        <div class="etd-sector-panel">
          <h5>Settlement stock by good <small>{act === "act2" ? `Frozen D${totalDays} snapshot` : `Day ${frame.day}`}</small></h5>
          <ul>
            {data.goods.map((g) => (
              <li key={g.good}>
                <span class="etd-hlabel"><i class="etd-swatch" style={`background:${commodityCss(g.good)}`} />{g.good}</span>
                <span class="etd-htrack"><i class="etd-hbar" style={`width:${((g.qty / data.maxQ) * 100).toFixed(2)}%;background:${commodityCss(g.good)}`} /></span>
                <b>{fmtStat(g.qty)}</b>
              </li>
            ))}
          </ul>
        </div>
        <div class="etd-sector-panel">
          <h5>Top agent wealth <small>{act === "act2" ? `Frozen D${totalDays} snapshot` : `Day ${frame.day}`} · {frame.agentCount} agents</small></h5>
          <ul>
            {data.agents.map((a, i) => {
              const ident = getAgentColorIdentity(a.seat, a.index);
              const seatId = agentName(a.seat);
              const showSeatId = seatId !== ident.nickname;
              return (
                <li key={a.seat} title={`${ident.nickname}${showSeatId ? ` (${seatId})` : ""}`}>
                  <span class="etd-hlabel">
                    <i class="etd-rank">{i + 1}</i>
                    <span class="etd-hname">{ident.nickname}</span>
                    {showSeatId && <span class="etd-seat-id">{seatId}</span>}
                  </span>
                  <span class="etd-htrack">
                    <i
                      class="etd-hbar wealth"
                      style={`width:${((Math.abs(a.wealth) / data.maxW) * 100).toFixed(2)}%;--agent:${ident.baseHex}`}
                    />
                  </span>
                  <b>{fmtStat(a.wealth)}</b>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────── */
/* The Deck                                                                  */
/* ────────────────────────────────────────────────────────────────────────── */

const DEFAULT_SPEEDS = [1, 2, 4, 8] as const;

function BottomTimelineDeckImpl(props: BottomTimelineDeckProps) {
  const {
    sourceId, currentDay, totalDays, afterlifeDay, timeline, milestones = [], frame, currentScore,
    playing, speed, speeds = DEFAULT_SPEEDS, transportDisabled = false, playDisabled = false,
    canStepBack = true, canStepForward = true, loadFailed = false,
    onTogglePlay, onSetSpeed, onStepBack, onStepForward,
    tourCount = 0, tourIndex = -1, onStepTour, onSelectCameraPreset, activeCameraPreset = null,
    cinematicTourActive = false, onToggleCinematicTour,
    followAgentActive = false, followedAgentLabel = null, onToggleFollowAgent,
    freeOrbitActive = false, onResetFreeOrbit,
    audioEnabled: controlledAudioEnabled, onToggleAudio,
    onJumpToMilestone,
    showReplay = false, onReplay,
    continuation, afterlifeLastDay, protocolTargetDay = 400, machineDisplay, machineChip, llmCallsText = "—",
    onScrubDay, onScrubAfterlifeDay, onScrubbingChange, onEnterAgentsRemoved, onExitAgentsRemoved, onRetryAfterlife, onOpenEconomy,
    resetKey, isDayCached = isResearchDayCached, productionOpen, onProductionOpenChange,
    onTourMenuOpenChange, onStartStoryWalkthrough, storyWalkthroughActive = false, onStudy, studyOpen,
    rivalOptions = [], selectedRivalId: controlledRivalId, onSelectRivalId, onSelectRivalAtDay, rivalLoading = false,
    isLiveRun = false, committedDays, targetDays, followingLive = false, onToggleFollowLive, onFollowLiveChange,
    canTriggerAfterlife = false, afterlifeTriggerRunning = false, onTriggerAfterlife,
    hideScoreReadout = false, showcaseBadgeLabel, dockRef, embeddedInSouthDock = false, activeFilterChip = null, theme, className,
  } = props;

  const uid = useMemo(() => `etd${++deckUid}`, []);
  const footerRef = useRef<HTMLElement | null>(null);
  const centerRef = useRef<HTMLDivElement | null>(null);
  const laneRef = useRef<HTMLDivElement | null>(null);
  const [plotBox, setPlotBox] = useState<{ left: number; width: number; right: number } | null>(null);

  const prefsRef = useRef<DeckPrefs | null>(null);
  if (!prefsRef.current) prefsRef.current = loadPrefs();
  const [barsOpenState, setOpenState] = useState<boolean>(prefsRef.current.open);
  const [tourMenuOpen, setTourMenuOpen] = useState(false);
  const tourMenuRef = useRef<HTMLDivElement | null>(null);
  const [infoNoteOpen, setInfoNoteOpen] = useState(false);
  const infoNoteRef = useRef<HTMLDivElement | null>(null);
  const [tab, setTab] = useState<ProductionTab>(prefsRef.current.tab);
  const [scale, setScale] = useState<ProductionScale>(prefsRef.current.scale);
  const [activity, setActivity] = useState<ActivityMetric>(prefsRef.current.activity);
  const [rivalIdState, setRivalIdState] = useState<string | null>(null);
  const [activeDragDay, setActiveDragDay] = useState<number | null>(null);
  const [localAudioEnabled, setLocalAudioEnabled] = useState<boolean>(() => soundscape.isEnabled());
  useEffect(() => soundscape.subscribe(setLocalAudioEnabled), []);
  const isAudioOn = controlledAudioEnabled !== undefined ? controlledAudioEnabled : localAudioEnabled;
  const handleToggleAudio = useCallback(() => {
    if (onToggleAudio) {
      onToggleAudio();
      return;
    }
    soundscape.toggle();
  }, [onToggleAudio]);
  useEffect(() => {
    if (onToggleAudio) return; // Parent owns `M` shortcut when controlled
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) return;
      if (e.key === "m" || e.key === "M") {
        soundscape.toggle();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onToggleAudio]);
  const handleMilestoneClick = useCallback((milestone: TimelineMilestone, drama: SoundMilestoneKind) => {
    soundscape.playMilestone(drama);
    onJumpToMilestone?.(milestone);
  }, [onJumpToMilestone]);
  const barsOpen = productionOpen ?? barsOpenState;
  const activeRivalId = controlledRivalId !== undefined ? controlledRivalId : rivalIdState;
  const handleSelectRivalId = useCallback((id: string | null) => {
    if (controlledRivalId === undefined) setRivalIdState(id);
    onSelectRivalId?.(id);
  }, [controlledRivalId, onSelectRivalId]);
  useEffect(() => {
    if (controlledRivalId === undefined) setRivalIdState(null);
  }, [sourceId, controlledRivalId]);

  useEffect(() => { setTourMenuOpen(false); setInfoNoteOpen(false); }, [resetKey]);
  useEffect(() => { onTourMenuOpenChange?.(tourMenuOpen); }, [tourMenuOpen, onTourMenuOpenChange]);
  useEffect(() => {
    if (!infoNoteOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (infoNoteRef.current && !infoNoteRef.current.contains(e.target as Node)) {
        setInfoNoteOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); setInfoNoteOpen(false); }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [infoNoteOpen]);
  useEffect(() => {
    if (!tourMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (tourMenuRef.current && !tourMenuRef.current.contains(e.target as Node)) {
        setTourMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setTourMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [tourMenuOpen]);
  const setBarsOpen = useCallback((v: boolean) => {
    if (productionOpen === undefined) setOpenState(v);
    onProductionOpenChange?.(v);
  }, [productionOpen, onProductionOpenChange]);

  useEffect(() => {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify({ open: barsOpen, tab, scale, activity } satisfies DeckPrefs)); } catch { /* ignore */ }
  }, [barsOpen, tab, scale, activity]);

  /* Act geometry (C5-EX-1 / C5-EX-4: live runs honor true targetDays without hardcoding 100 while clamping scrubs to committedDays) */
  const safeTotal = Math.max(1, Math.round(totalDays));
  const safeCommitted = isLiveRun ? Math.max(1, Math.round(committedDays ?? safeTotal)) : safeTotal;
  const liveHorizon = isLiveRun ? Math.max(safeCommitted, Math.round(targetDays ?? safeTotal)) : safeTotal;
  const clampedDay = clamp(Math.round(currentDay), 1, safeCommitted);
  const inAct2 = afterlifeDay != null && afterlifeDay > safeTotal;
  const hasLiveHorizon = Boolean(isLiveRun && !inAct2 && liveHorizon > safeCommitted);
  const hasAct2 = continuation.kind !== "none";
  const seriesLast = continuation.kind === "ok" ? continuation.series.lastDay : null;
  const maxAfterDay = Math.max(safeTotal + 1, seriesLast ?? afterlifeLastDay ?? protocolTargetDay);
  const act2Start = safeTotal + 1;
  const act2Blocked = continuation.kind === "missing" || continuation.kind === "error" || continuation.kind === "invalid";
  const era = deckEraLabel(inAct2);
  const lastAct2DayRef = useRef<number | null>(null);
  if (inAct2) lastAct2DayRef.current = afterlifeDay;
  useEffect(() => { lastAct2DayRef.current = null; }, [sourceId]);

  /* Measure lane box so the pop-out bars align day-for-day with the lane */
  useLayoutEffect(() => {
    const footer = footerRef.current;
    if (!footer) return;
    const measure = () => {
      const lane = laneRef.current;
      if (!lane) return;
      const fr = footer.getBoundingClientRect();
      const lr = lane.getBoundingClientRect();
      const next = { left: lr.left - fr.left, width: lr.width, right: fr.right - lr.right };
      setPlotBox((prev) => (prev && Math.abs(prev.left - next.left) < 0.5 && Math.abs(prev.width - next.width) < 0.5 ? prev : next));
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(footer);
    if (centerRef.current) ro.observe(centerRef.current);
    if (laneRef.current) ro.observe(laneRef.current);
    return () => ro.disconnect();
  }, [inAct2, barsOpen, hasAct2]);

  /* Act I scrub throttling: cached days rAF-coalesced (1 per display frame), uncached days debounced 110ms, flushed on release */
  const lastEmitDayRef = useRef<number | null>(null);
  const pendingDayRef = useRef<number | null>(null);
  const lastEmitTsRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const onScrubDayRef = useRef(onScrubDay);
  onScrubDayRef.current = onScrubDay;
  const onScrubAfterRef = useRef(onScrubAfterlifeDay);
  onScrubAfterRef.current = onScrubAfterlifeDay;

  const clearTimer = () => {
    if (timerRef.current !== null) { window.clearTimeout(timerRef.current); timerRef.current = null; }
    if (rafRef.current !== null) { window.cancelAnimationFrame(rafRef.current); rafRef.current = null; }
  };
  const flushAct1 = useCallback((day: number) => {
    clearTimer();
    pendingDayRef.current = null;
    if (lastEmitDayRef.current === day) return;
    lastEmitDayRef.current = day;
    lastEmitTsRef.current = performance.now();
    onScrubDayRef.current(day);
  }, []);
  const scheduleAct1 = useCallback((day: number) => {
    if (day === lastEmitDayRef.current && pendingDayRef.current === null) return;
    if (isDayCached(sourceId, day)) {
      pendingDayRef.current = day;
      if (timerRef.current !== null) { window.clearTimeout(timerRef.current); timerRef.current = null; }
      if (rafRef.current === null) {
        rafRef.current = window.requestAnimationFrame(() => {
          rafRef.current = null;
          const t = pendingDayRef.current;
          if (t !== null) flushAct1(t);
        });
      }
      return;
    }
    pendingDayRef.current = day;
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      const t = pendingDayRef.current;
      if (t !== null) flushAct1(t);
    }, 110);
  }, [sourceId, isDayCached, flushAct1]);

  useEffect(() => () => clearTimer(), []);
  useEffect(() => {
    clearTimer();
    pendingDayRef.current = null;
    lastEmitDayRef.current = null;
    setActiveDragDay(null);
  }, [sourceId, safeTotal]);

  const scrubAct1 = useCallback((day: number, phase: ScrubPhase) => {
    if (phase === "key") { clearTimer(); pendingDayRef.current = null; lastEmitDayRef.current = null; onScrubDayRef.current(day); return; }
    if (phase === "down") {
      // Flush immediately on pointerdown (cached or uncached) so single-clicks feel instant and state.day updates right away.
      lastEmitDayRef.current = null;
      flushAct1(day);
      return;
    }
    if (phase === "move") { scheduleAct1(day); return; }
    // "up": flush pending immediately
    const pending = pendingDayRef.current;
    if (pending !== null) flushAct1(pending);
    else if (lastEmitDayRef.current !== day) flushAct1(day);
    lastEmitDayRef.current = null;
  }, [flushAct1, scheduleAct1]);

  const lastAfterEmitRef = useRef<number | null>(null);
  const scrubAct2 = useCallback((day: number, phase: ScrubPhase) => {
    const d = clamp(day, act2Start, maxAfterDay);
    if (phase === "up") { lastAfterEmitRef.current = null; return; }
    if (phase !== "key" && d === lastAfterEmitRef.current) return;
    lastAfterEmitRef.current = phase === "key" ? null : d;
    onScrubAfterRef.current(d);
  }, [act2Start, maxAfterDay]);

  const enterAct2 = useCallback(() => {
    if (!hasAct2 || transportDisabled) return;
    soundscape.playActTransition(true);
    const remembered = lastAct2DayRef.current;
    const target = clamp(remembered ?? act2Start, act2Start, maxAfterDay);
    if (onEnterAgentsRemoved) onEnterAgentsRemoved(target);
    else onScrubAfterRef.current(target);
  }, [hasAct2, transportDisabled, act2Start, maxAfterDay, onEnterAgentsRemoved]);

  const exitAct2 = useCallback(() => {
    soundscape.playActTransition(false);
    if (onExitAgentsRemoved) onExitAgentsRemoved();
    else onScrubDayRef.current(safeTotal);
  }, [onExitAgentsRemoved, safeTotal]);

  /* Data lookups */
  const sortedTimeline = useMemo(() => [...timeline].filter((p) => Number.isFinite(p.score)).sort((a, b) => a.day - b.day), [timeline]);
  const pointByDay = useMemo(() => {
    const m = new Map<number, DeckTimelinePoint>();
    for (const p of sortedTimeline) m.set(p.day, p);
    return m;
  }, [sortedTimeline]);
  const act2Series = continuation.kind === "ok" ? continuation.series : null;
  const act2ByDay = useMemo(() => {
    const m = new Map<number, AfterlifePoint>();
    for (const p of act2Series?.points ?? []) m.set(p.day, p);
    return m;
  }, [act2Series]);
  const act2Milestones = useMemo(
    () => deriveAct2InflectionMilestones(act2Series, safeTotal),
    [act2Series, safeTotal],
  );

  const act1Delta = (day: number): number => {
    const p = pointByDay.get(day);
    if (!p) return Number.NaN;
    if (day === 1) return p.score;
    const prev = pointByDay.get(day - 1);
    return prev ? p.score - prev.score : Number.NaN;
  };

  const shownScore = currentScore ?? pointByDay.get(clampedDay)?.score ?? null;
  const act2TargetDay = maxAfterDay > safeTotal ? maxAfterDay : protocolTargetDay;
  const displayDay = loadFailed ? null : (activeDragDay ?? (inAct2 ? afterlifeDay : clampedDay));
  const denominator = inAct2 ? act2TargetDay : (isLiveRun ? liveHorizon : safeTotal);
  const md = machineDisplay;
  const compactGainText = formatCompactDailyGain(md?.dailyGainText);

  const act2LaneMessage: ComponentChildren | null = (() => {
    if (continuation.kind === "missing") return <><b>Continuation missing (404)</b><span>No recorded Act II for this run — nothing is extrapolated.</span></>;
    if (continuation.kind === "error") return <><b>Continuation unavailable</b><span>{continuation.message}</span></>;
    if (continuation.kind === "invalid") return <><b>Validation failed</b><span>{continuation.reason} — scores withheld.</span></>;
    if (continuation.kind === "loading") return <><b>Loading machine continuation…</b><span>Days {safeTotal} → {maxAfterDay}</span></>;
    return null;
  })();

  const chipTone = (cls?: string): string => {
    switch (cls) {
      case "reg-compound": return "tone-terra";
      case "reg-steady": return "tone-gold";
      case "reg-decay": return "tone-amber";
      case "reg-stalled": return "tone-coral";
      default: return "tone-slate";
    }
  };

  const isMaxShowcase = sourceId.startsWith("synthetic:max-");
  const resolvedShowcaseBadge =
    showcaseBadgeLabel !== undefined
      ? showcaseBadgeLabel
      : isMaxShowcase
        ? "L10 Architectural Showcase"
        : null;

  const gateStatus: { text: string; tone: string; retry?: string } = (() => {
    switch (continuation.kind) {
      case "none": return { text: "No Act II recorded", tone: "tone-slate" };
      case "loading": return { text: "Loading…", tone: "tone-slate" };
      case "missing": return { text: "Missing (404)", tone: "tone-coral", retry: "Retry" };
      case "error": return { text: "Load failed", tone: "tone-coral", retry: "Retry" };
      case "invalid": return { text: `Invalid · ${continuation.reason}`, tone: "tone-coral", retry: "Reload" };
      default: return machineChip ? { text: machineChip.text, tone: chipTone(machineChip.cls) } : { text: `D${maxAfterDay}`, tone: "tone-terra" };
    }
  })();

  const stageId = `${uid}-stage`;

  return (
    <footer
      ref={(el) => { footerRef.current = el; if (dockRef) dockRef.current = el; }}
      class={`obs-bottom-dock eridu-timeline-dock${!playing ? " is-paused" : ""}${inAct2 ? " is-act2" : " is-act1"}${isLiveRun && !inAct2 ? " is-live-dock" : ""}${barsOpen ? " bars-open" : ""}${embeddedInSouthDock ? " is-south-embedded" : ""}${className ? ` ${className}` : ""}`}
      aria-label={`ERiDU Timeline Deck — ${era.title}`}
      data-era={inAct2 ? "machine" : "swarm"}
      data-theme={theme}
      style={plotBox ? `--etd-lane-left:${plotBox.left.toFixed(1)}px;--etd-lane-width:${plotBox.width.toFixed(1)}px` : undefined}
    >
      {barsOpen && (
        <ProductionStage
          id={stageId}
          act={inAct2 ? "act2" : "act1"}
          startDay={inAct2 ? act2Start : 1}
          endDay={inAct2 ? maxAfterDay : liveHorizon}
          currentDay={inAct2 ? afterlifeDay : clampedDay}
          totalDays={safeTotal}
          timeline={sortedTimeline}
          continuation={continuation}
          frame={frame}
          plotBox={plotBox}
          tab={tab}
          scale={scale}
          activity={activity}
          disabled={transportDisabled}
          onTab={setTab}
          onScale={setScale}
          onActivity={setActivity}
          onScrub={inAct2 ? scrubAct2 : scrubAct1}
          onScrubbingChange={onScrubbingChange}
          onDragDayChange={setActiveDragDay}
          onRetry={onRetryAfterlife}
          onClose={() => setBarsOpen(false)}
          rivalOptions={rivalOptions}
          selectedRivalId={activeRivalId}
          onSelectRivalId={handleSelectRivalId}
          onSelectRivalAtDay={onSelectRivalAtDay}
          rivalLoading={rivalLoading}
          isLiveRun={isLiveRun && !inAct2}
          committedDays={safeCommitted}
        />
      )}

      {/* ── Tier 1: Calm 3-Group South Chronometer (Playback | Analysis | Presentation) ── */}
      <div class="etd-topbar">
        <div class="etd-group etd-group--playback" role="group" aria-label="Playback controls">
          {activeFilterChip && !activeFilterChip.legendOpen && (() => {
            const chipSummary = dedupeFilterChipSummary(activeFilterChip.label, activeFilterChip.summary);
            return (
              <div
                class={`etd-filter-chip${activeFilterChip.enabled ? " is-on" : " is-off"}`}
                data-filter-chip="true"
                data-filter-enabled={activeFilterChip.enabled ? "true" : "false"}
              >
                <button
                  type="button"
                  class="etd-filter-chip-open"
                  title={chipSummary ? `${activeFilterChip.label}: ${chipSummary} — click to open legend` : `Open ${activeFilterChip.label} legend`}
                  aria-label={`Open ${activeFilterChip.label} legend`}
                  onClick={() => activeFilterChip.onOpenLegend()}
                >
                  <span class="etd-filter-chip-label">{activeFilterChip.label}</span>
                  {chipSummary && <span class="etd-filter-chip-summary">{chipSummary}</span>}
                </button>
                <button
                  type="button"
                  role="switch"
                  aria-checked={activeFilterChip.enabled}
                  aria-label={activeFilterChip.enabled ? `Turn ${activeFilterChip.label} filter off` : `Turn ${activeFilterChip.label} filter on`}
                  class={`etd-filter-chip-toggle${activeFilterChip.enabled ? " is-on" : ""}`}
                  title={activeFilterChip.enabled ? "Turn filter off" : "Turn filter on"}
                  onClick={() => activeFilterChip.onToggleEnabled(!activeFilterChip.enabled)}
                >
                  {activeFilterChip.enabled ? "ON" : "OFF"}
                </button>
              </div>
            );
          })()}
          <Button
            variant={playing ? "outline" : "default"}
            size="icon-sm"
            className="etd-play-btn"
            disabled={transportDisabled || playDisabled}
            onClick={onTogglePlay}
            title={playing ? "Pause (Space)" : "Play (Space)"}
            aria-label={playing ? "Pause simulation" : "Play simulation"}
          >
            {playing ? (
              <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                <rect x="3.5" y="2.8" width="3" height="10.4" rx="0.5" fill="currentColor" />
                <rect x="9.5" y="2.8" width="3" height="10.4" rx="0.5" fill="currentColor" />
              </svg>
            ) : (
              <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                <path d="M4.6 2.6 L13.2 8 L4.6 13.4 Z" fill="currentColor" />
              </svg>
            )}
          </Button>

          <div class="etd-day-nav" aria-live="polite">
            <Button
              variant="ghost"
              size="icon-sm"
              className="etd-step-btn"
              onClick={onStepBack}
              disabled={transportDisabled || !canStepBack}
              title="Previous day (←)"
              aria-label="Previous day"
            >
              ‹
            </Button>
            <span class="etd-day">
              <small>Day</small>
              <b>{displayDay ?? "—"}</b>
              {!loadFailed && <span>/ {denominator}</span>}
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              className="etd-step-btn"
              onClick={onStepForward}
              disabled={transportDisabled || !canStepForward}
              title="Next day (→)"
              aria-label="Next day"
            >
              ›
            </Button>
          </div>

          {!hideScoreReadout && (
            <div class="etd-score-strip" aria-live="polite">
              <span class="etd-score-val" data-act2-score="dock">
                {inAct2 ? (md?.dayScoreText ?? "—") : shownScore != null ? fmtStat(shownScore) : "—"}
              </span>
              {inAct2 && md?.status === "ok" && md.multVsD100Text && md.multVsD100Text !== "—" && (
                <span class="etd-score-mult" title={`Multiplier vs Day ${safeTotal} baseline`}>
                  {md.multVsD100Text}
                </span>
              )}
              {inAct2 && (
                <span
                  class="etd-layout-tag"
                  data-act2-honesty="day100"
                  title={formatAct2TradeNotice()}
                >
                  City · Day {safeTotal} layout
                </span>
              )}
            </div>
          )}

          {isLiveRun && !inAct2 && !loadFailed && (
            <Button
              variant="outline"
              size="xs"
              className="etd-live-btn"
              onClick={() => {
                if (onToggleFollowLive) onToggleFollowLive();
                else onScrubDayRef.current(safeCommitted);
              }}
              aria-pressed={followingLive}
              title={
                followingLive
                  ? `Following live frontier (Day ${safeCommitted}/${liveHorizon}) — click to pause live follow`
                  : `Live simulation at Day ${safeCommitted}/${liveHorizon} — click to snap to live frontier`
              }
            >
              <span class="etd-live-mark" aria-hidden="true">■</span>
              <span>{followingLive ? `Live D${safeCommitted}/${liveHorizon}` : `Follow D${safeCommitted}`}</span>
            </Button>
          )}

          {showReplay && onReplay && (
            <Button
              variant="ghost"
              size="icon-sm"
              className="etd-reset-btn"
              disabled={transportDisabled}
              onClick={onReplay}
              title="Reset day"
              aria-label="Reset day"
            >
              ⟲
            </Button>
          )}
        </div>

        {/* Visually-hidden LLM-calls telemetry anchor preserved for automated audits */}
        <span class="etd-sr-only" data-telem="act2-llm-calls">{llmCallsText}</span>

        <Separator orientation="vertical" className="etd-group-sep" />

        <div class="etd-group etd-group--analysis" role="group" aria-label="Analysis controls">
          <ToggleGroup label="Playback speed" className="etd-speeds-tg">
            {speeds.map((s) => (
              <ToggleGroupItem
                key={s}
                pressed={speed === s}
                disabled={transportDisabled}
                onClick={() => onSetSpeed(s)}
                title={`Playback speed ${s}×`}
              >
                {s}×
              </ToggleGroupItem>
            ))}
          </ToggleGroup>

          {/* Dramatic Day-100 "Inference Shutoff" Act I | Act II Gate */}
          {!hasAct2 && resolvedShowcaseBadge ? (
            <span class="etd-showcase-stamp" role="status" title="Classic ERiDU handcrafted L1–L10 architectural showcase city">
              {resolvedShowcaseBadge}
            </span>
          ) : (
            <div class={`etd-era-control${inAct2 ? " is-act2" : ""}`}>
              <ToggleGroup label="Simulation era" className="etd-era-tg">
                <ToggleGroupItem
                  pressed={!inAct2}
                  disabled={transportDisabled}
                  onClick={() => { if (inAct2) exitAct2(); }}
                  title={`Act I — Agents playing (Days 1 → ${safeTotal})`}
                  className="etd-era-act1"
                >
                  {inAct2 ? (
                    <>
                      <span class="etd-act-long">← Agents playing</span>
                      <span class="etd-act-short">Act I</span>
                    </>
                  ) : "Act I"}
                </ToggleGroupItem>
                <span class="etd-era-gate-mark" aria-hidden="true" title={`Day ${safeTotal} Inference Shutoff threshold`}>
                  D{safeTotal}
                </span>
                {!hasAct2 && !isLiveRun && canTriggerAfterlife && onTriggerAfterlife ? (
                  <ToggleGroupItem
                    pressed={false}
                    warm
                    disabled={transportDisabled || afterlifeTriggerRunning}
                    onClick={onTriggerAfterlife}
                    title={`Day ${safeTotal} — the last thought. Run continuation on code alone (D${safeTotal} → D400)`}
                    className="etd-era-act2"
                  >
                    {afterlifeTriggerRunning ? "Starting…" : "Run Act II"}
                  </ToggleGroupItem>
                ) : (
                  <ToggleGroupItem
                    pressed={inAct2}
                    warm
                    disabled={(!hasAct2 && !inAct2) || transportDisabled}
                    onClick={() => { if (!inAct2) enterAct2(); }}
                    title={
                      hasAct2
                        ? `Day ${safeTotal} — the last thought → Running on code alone (D${safeTotal} → D${act2TargetDay} · ${gateStatus.text})`
                        : "No continuation recorded for this run"
                    }
                    className="etd-era-act2"
                  >
                    {inAct2 ? "Code Alone" : "Agents Removed"}
                  </ToggleGroupItem>
                )}
              </ToggleGroup>
              {(act2Blocked || gateStatus.retry) && onRetryAfterlife && (
                <Button
                  variant="destructive"
                  size="xs"
                  onClick={onRetryAfterlife}
                  aria-label={`${gateStatus.retry ?? "Retry"} continuation data`}
                >
                  {gateStatus.retry ?? "Retry"}
                </Button>
              )}
            </div>
          )}

          {onStudy && <Button variant="ghost" size="sm" className="etd-study-btn" aria-expanded={studyOpen}
            onClick={onStudy} title="Pin a day, compare districts and inspect the ledger">Study day</Button>}
          <Button
            variant="outline"
            size="sm"
            className="etd-prod-toggle"
            aria-expanded={barsOpen}
            aria-controls={stageId}
            onClick={() => setBarsOpen(!barsOpen)}
            title="Toggle the Economic Production bar graph & cross-lab comparison"
          >
            <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
              <rect x="1.5" y="8" width="3" height="6.5" rx="0.4" fill="currentColor" />
              <rect x="6.5" y="4.5" width="3" height="10" rx="0.4" fill="currentColor" />
              <rect x="11.5" y="1.5" width="3" height="13" rx="0.4" fill="currentColor" />
            </svg>
            <span>Production</span>
            <ChevronDownIcon open={barsOpen} className="etd-caret" />
          </Button>
        </div>

        <Separator orientation="vertical" className="etd-group-sep" />

        <div class="etd-group etd-group--presentation" role="group" aria-label="Presentation controls">
          {(onStartStoryWalkthrough || onSelectCameraPreset || onToggleCinematicTour || onToggleFollowAgent || onResetFreeOrbit || (tourCount > 0 && onStepTour)) && (
            <div class="etd-tour-wrap" ref={tourMenuRef}>
              <Button
                variant={tourMenuOpen || storyWalkthroughActive || cinematicTourActive || followAgentActive || tourIndex >= 0 || activeCameraPreset != null ? "outline" : "ghost"}
                size="sm"
                className={`etd-tour-trigger${tourMenuOpen || storyWalkthroughActive || cinematicTourActive || followAgentActive || tourIndex >= 0 || activeCameraPreset != null ? " is-active" : ""}`}
                disabled={transportDisabled && !onSelectCameraPreset && !onStartStoryWalkthrough && !onToggleCinematicTour && !onToggleFollowAgent && !onResetFreeOrbit}
                aria-haspopup="menu"
                aria-expanded={tourMenuOpen}
                onClick={() => setTourMenuOpen((v) => !v)}
                title="Camera Director — modes (T/F/O), showcase views (I/H), story walkthrough & milestones"
              >
                <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" class="etd-cam-ico">
                  <rect x="2" y="4.2" width="8.6" height="7.6" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.35" />
                  <path d="M10.6 6.6 L14 4.8 L14 11.2 L10.6 9.4 Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" />
                </svg>
                <span>
                  {followAgentActive
                    ? "Following"
                    : cinematicTourActive
                      ? "Touring"
                      : tourIndex >= 0
                        ? `Tour ${tourIndex + 1}/${tourCount}`
                        : "Camera"}
                </span>
                <ChevronDownIcon open={tourMenuOpen} className="etd-tour-caret" />
              </Button>
              {tourMenuOpen && (
                <div class="etd-tour-pop" role="menu" aria-label="Camera Director">
                  {(onToggleCinematicTour || onToggleFollowAgent || onResetFreeOrbit) && (
                    <div class="etd-tour-sec is-modes">
                      <span class="etd-tour-eyebrow">Camera Director</span>
                      {onToggleCinematicTour && (
                        <button
                          type="button"
                          role="menuitemcheckbox"
                          aria-checked={cinematicTourActive}
                          class={`etd-tour-item${cinematicTourActive ? " is-active" : ""}`}
                          onClick={() => {
                            soundscape.playCameraSwoop();
                            onToggleCinematicTour();
                            setTourMenuOpen(false);
                          }}
                        >
                          <span class="etd-tour-mark" aria-hidden="true" />
                          <span class="etd-tour-txt">
                            <b>Cinematic Tour</b>
                            <small>{cinematicTourActive ? "Auto-orbit active · click to stop" : "Slow sweeping showcase orbit"}</small>
                          </span>
                          <kbd class="etd-kbd">T</kbd>
                          {cinematicTourActive && <span class="etd-tour-check" aria-hidden="true">✓</span>}
                        </button>
                      )}
                      {onToggleFollowAgent && (
                        <button
                          type="button"
                          role="menuitemcheckbox"
                          aria-checked={followAgentActive}
                          class={`etd-tour-item${followAgentActive ? " is-active" : ""}`}
                          onClick={() => {
                            soundscape.playCameraSwoop();
                            onToggleFollowAgent();
                            setTourMenuOpen(false);
                          }}
                        >
                          <span class="etd-tour-mark" aria-hidden="true" />
                          <span class="etd-tour-txt">
                            <b>Follow Agent</b>
                            <small>{followAgentActive && followedAgentLabel ? `Tracking ${formatFollowedLabel(followedAgentLabel, frame?.agents)}` : "Lock camera onto a citizen POV"}</small>
                          </span>
                          <kbd class="etd-kbd">F</kbd>
                          {followAgentActive && <span class="etd-tour-check" aria-hidden="true">✓</span>}
                        </button>
                      )}
                      {onResetFreeOrbit && (
                        <button
                          type="button"
                          role="menuitemradio"
                          aria-checked={freeOrbitActive}
                          class={`etd-tour-item${freeOrbitActive ? " is-active" : ""}`}
                          onClick={() => {
                            soundscape.playUiTick();
                            onResetFreeOrbit();
                            setTourMenuOpen(false);
                          }}
                        >
                          <span class="etd-tour-mark" aria-hidden="true" />
                          <span class="etd-tour-txt">
                            <b>Free Orbit</b>
                            <small>Manual pan, rotate &amp; zoom</small>
                          </span>
                          <kbd class="etd-kbd">O</kbd>
                          {freeOrbitActive && <span class="etd-tour-check" aria-hidden="true">✓</span>}
                        </button>
                      )}
                    </div>
                  )}
                  {onSelectCameraPreset && (
                    <div class="etd-tour-sec">
                      <span class="etd-tour-eyebrow">Signature Views</span>
                      {SHOWCASE_CAMERA_BOOKMARKS.map((bm) => {
                        const isCur = activeCameraPreset === bm.id || (bm.id === "overview" && activeCameraPreset === "isometric");
                        return (
                          <button
                            key={bm.id}
                            type="button"
                            role="menuitemradio"
                            aria-checked={isCur}
                            class={`etd-tour-item${isCur ? " is-active" : ""}`}
                            onClick={() => {
                              soundscape.playCameraSwoop();
                              onSelectCameraPreset(bm.id);
                              setTourMenuOpen(false);
                            }}
                          >
                            <span class="etd-tour-mark" aria-hidden="true" />
                            <span class="etd-tour-txt">
                              <b>{bm.label}</b>
                              <small>{bm.subtitle}</small>
                            </span>
                            {bm.keyHint && <kbd class="etd-kbd">{bm.keyHint}</kbd>}
                            {isCur && <span class="etd-tour-check" aria-hidden="true">✓</span>}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {onStartStoryWalkthrough && (
                    <div class="etd-tour-sec is-story">
                      <span class="etd-tour-eyebrow">Interactive Explainer</span>
                      <button
                        type="button"
                        role="menuitem"
                        class={`etd-tour-item is-story-btn${storyWalkthroughActive ? " is-active" : ""}`}
                        onClick={() => {
                          soundscape.playUiTick();
                          onStartStoryWalkthrough();
                          setTourMenuOpen(false);
                        }}
                      >
                        <span class="etd-tour-play" aria-hidden="true">✦</span>
                        <span class="etd-tour-txt">
                          <b>Why Policies Compound (4-Beat Story)</b>
                          <small>Act I Policies → Trade → Running on Code Alone</small>
                        </span>
                      </button>
                    </div>
                  )}
                  {tourCount > 0 && onStepTour && (
                    <div class="etd-tour-sec is-guided">
                      <span class="etd-tour-eyebrow">Timeline Milestones</span>
                      <button
                        type="button"
                        role="menuitem"
                        class="etd-tour-item is-step"
                        disabled={transportDisabled}
                        onClick={() => {
                          if (transportDisabled) return;
                          soundscape.playUiTick();
                          onStepTour();
                          setTourMenuOpen(false);
                        }}
                      >
                        <span class="etd-tour-play" aria-hidden="true">▸</span>
                        <span class="etd-tour-txt">
                          <b>{tourIndex >= 0 ? `Next Milestone (${tourIndex + 1}/${tourCount})` : "Step Guided Tour"}</b>
                          <small>Jump across recorded turning points</small>
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <Button
            variant={isAudioOn ? "outline" : "ghost"}
            size="icon-sm"
            className={`etd-audio-btn${isAudioOn ? " is-on" : ""}`}
            aria-pressed={isAudioOn}
            onClick={handleToggleAudio}
            title={isAudioOn ? "Mute ambient soundscape & bronze chimes (M)" : "Enable ambient soundscape & bronze chimes (M)"}
            aria-label={isAudioOn ? "Mute soundscape" : "Enable soundscape"}
          >
            {isAudioOn ? (
              <svg viewBox="0 0 16 16" width="12.5" height="12.5" aria-hidden="true">
                <path d="M2.6 6.2H5l3.3-2.9v9.4L5 9.8H2.6z" fill="currentColor" />
                <path d="M10.4 5.5a3.6 3.6 0 010 5M12.3 3.7a6.1 6.1 0 010 8.6" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" />
              </svg>
            ) : (
              <svg viewBox="0 0 16 16" width="12.5" height="12.5" aria-hidden="true">
                <path d="M2.6 6.2H5l3.3-2.9v9.4L5 9.8H2.6z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" />
                <path d="M10.4 6l3.4 4M13.8 6l-3.4 4" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" />
              </svg>
            )}
          </Button>

          <div class="etd-info-wrap" ref={infoNoteRef}>
            <Button
              variant="ghost"
              size="icon-sm"
              className="etd-info-btn"
              aria-expanded={infoNoteOpen}
              aria-haspopup="dialog"
              aria-label="Simulation methodology note (E2)"
              title="Illustrative spatial layout · Engine is non-spatial (E2)"
              onClick={() => setInfoNoteOpen((v) => !v)}
            >
              <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                <circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.35" />
                <line x1="8" y1="7.2" x2="8" y2="11.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
                <circle cx="8" cy="4.9" r="0.85" fill="currentColor" />
              </svg>
            </Button>
            {infoNoteOpen && (
              <div class="etd-info-pop" role="dialog" aria-label="Simulation methodology note">
                <div class="etd-info-title">Archival Note · {inAct2 ? "Act II (Policies & Signals)" : "Act I (Agents Playing)"}</div>
                <p>Illustrative spatial layout · Engine is non-spatial (E2). Building positions visualize recorded aggregate ledgers and inter-agent flows.</p>
                {inAct2 && (
                  <>
                    <p class="etd-info-sub">
                      {formatAct2TradeNotice()}
                    </p>
                    <p class="etd-info-sub">
                      Autonomous continuation D{safeTotal}→D{act2TargetDay} · LLM calls: {llmCallsText}
                      {md?.status === "ok" ? ` · ${md.multVsD100Text} vs D${safeTotal} (${compactGainText})` : ""}
                    </p>
                  </>
                )}
                {onOpenEconomy && (
                  <button
                    type="button"
                    class="etd-info-link"
                    onClick={() => { setInfoNoteOpen(false); onOpenEconomy(); }}
                  >
                    Open Economy &amp; Trends Ledger (E) →
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <div class="etd-lane-stage" ref={centerRef}>
        {inAct2 ? (
          <DeckLane
            key="lane-act2"
            uid={uid}
            variant="act2"
            startDay={act2Start}
            endDay={maxAfterDay}
            value={afterlifeDay}
            curve={act2Series?.points ?? []}
            milestones={act2Milestones}
            agents={frame?.agents}
            disabled={transportDisabled || act2Blocked || continuation.kind === "loading"}
            paused={!playing}
            ariaLabel={`Act II: Only Policies and Signals Remain (Days ${act2Start} to ${maxAfterDay}, 0 LLM calls)`}
            valueText={`Machine Day ${afterlifeDay} of ${maxAfterDay}`}
            resetKey={resetKey}
            message={act2LaneMessage}
            laneRef={laneRef}
            onScrub={scrubAct2}
            onScrubbingChange={onScrubbingChange}
            onDragDayChange={setActiveDragDay}
            onMilestoneClick={handleMilestoneClick}
            onKey={(key, cur) => {
              if (key === "ArrowLeft" && cur <= act2Start) { exitAct2(); return true; }
              return false;
            }}
            renderTip={(day) => {
              const p = act2ByDay.get(day);
              const d100 = act2Series?.d100Score ?? 0;
              return (
                <>
                  <em>Preview · Machine Day</em>
                  <b>D{day}</b>
                  {p ? (
                    <span>
                      Score <b>{fmtStat(p.score)}</b> · <i class={p.dailyGain < 0 ? "neg" : "pos"}>{signed(p.dailyGain)}/d</i>
                      {d100 > 0 && <> · {(p.score / d100).toFixed(2)}× D{safeTotal}</>}
                    </span>
                  ) : (
                    <span>Score <b>—</b> (not recorded)</span>
                  )}
                </>
              );
            }}
          />
        ) : (
          <DeckLane
            key="lane-act1"
            uid={uid}
            variant="act1"
            startDay={1}
            endDay={liveHorizon}
            value={loadFailed ? null : clampedDay}
            curve={sortedTimeline}
            milestones={milestones}
            agents={frame?.agents}
            liveFrontierDay={hasLiveHorizon ? safeCommitted : null}
            onSnapLiveFrontier={() => {
              onScrubDayRef.current(safeCommitted);
              if (onFollowLiveChange) onFollowLiveChange(true);
              else if (!followingLive && onToggleFollowLive) onToggleFollowLive();
            }}
            disabled={transportDisabled}
            paused={!playing}
            ariaLabel={isLiveRun ? `Live Act I simulation — Day ${clampedDay} of ${safeCommitted} committed (${liveHorizon} target)` : "Act I: Agents Playing — simulation day scrubber"}
            valueText={isLiveRun ? `Day ${clampedDay} of ${safeCommitted} committed (${liveHorizon} target)` : `Day ${clampedDay} of ${safeTotal}`}
            resetKey={resetKey}
            laneRef={laneRef}
            onScrub={scrubAct1}
            onScrubbingChange={onScrubbingChange}
            onDragDayChange={setActiveDragDay}
            onMilestoneClick={handleMilestoneClick}
            renderTip={(day) => {
              if (hasLiveHorizon && day > safeCommitted) {
                return (
                  <>
                    <em>Pending · Live Run</em>
                    <b>Day {day}</b>
                    <span>Awaiting simulation commit (live at D{safeCommitted}/{liveHorizon})</span>
                  </>
                );
              }
              const p = pointByDay.get(day);
              const dd = act1Delta(day);
              return (
                <>
                  <em>{isLiveRun && day === safeCommitted ? "Live Frontier" : "Preview"}</em>
                  <b>Day {day}</b>
                  {p ? (
                    <span>
                      Score <b>{fmtStat(p.score)}</b>
                      {Number.isFinite(dd) && <> · <i class={dd < 0 ? "neg" : "pos"}>{signed(dd)}/d</i></>}
                      {(p.policies ?? 0) > 0 && <> · {p.policies} policies</>}
                    </span>
                  ) : (
                    <span>Aggregates loading…</span>
                  )}
                </>
              );
            }}
          />
        )}
      </div>
    </footer>
  );
}

export const BottomTimelineDeck = memo(BottomTimelineDeckImpl);
