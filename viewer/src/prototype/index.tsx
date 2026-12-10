/**
 * Project Eridu — Real Research City Observatory (/prototype).
 * Inspired directly by Cities: Skylines (PT City) & Caesar III:
 *   - Calm dark slate-charcoal panels with crisp cyan / emerald / amber semantic accents
 *   - Left Info-Views rail + contextual top-left Legend/Metric cards (Policy Density ramp, Signals, Trade pie+filters, Awake/Sleep)
 *   - District Detail + Tabbed Policies Drawer (Building-Mix pie, L1..L4 segmented level bars, active green policy rows, Single-Policy Circuit)
 *   - Settlement Information Popover + Cities: Skylines Statistics History Modal (real observer/aggregates/daily_summary.json)
 *   - Paused simulation border & day-bar accent, floating clickable District Nameplates, Agent Search Jump, and Free Camera toggle
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { GOOD_COLOR } from "../icons";
import { openCachedRun } from "../load";
import { agentName } from "../names";
import {
  fmtStat,
  formatRunDisplay,
  resolveModelBrand,
  type ModelLabId,
  type ModelMarkerShape,
} from "./brand";
import {
  ATMOSPHERE_PRESET_IDS,
  BUILDING_LEVEL_MILESTONES,
  BUILDING_ROLES,
  CART_LEVEL_MILESTONES,
  CLASSIC_MAXED_CITY_ID,
  CLASSIC_MAXED_CITY_NAME,
  COMMODITY_HEX,
  DEFAULT_ARCHITECTURAL_STYLE,
  DEFAULT_ATMOSPHERE_PRESET,
  DEFAULT_OBSERVATORY_STATE,
  DEFAULT_RENDER_DISTANCE,
  DEFAULT_ROAD_APPEARANCE,
  MAX_BUILDING_LEVEL,
  MAX_CART_LEVEL,
  RENDER_DISTANCE_PRESETS,
  ROAD_APPEARANCES,
  ROLE_ZONE,
  type AfterlifeLoadResult,
  type AfterlifeRegime,
  type AfterlifeSeries,
  type AgentActionLogItem,
  type AgentBoardPost,
  type AgentChatMessage,
  type AgentDistrictData,
  type ArchitecturalStyleId,
  type AtmospherePreset,
  type BuildingRole,
  type CartTrip,
  type CrossStyleStack,
  type InfoView,
  type MachineEraVisualState,
  type ObservatoryState,
  type ObservatoryTelemetry,
  type PolicyMetric,
  type PolicyRecord,
  type ProjectedLabel,
  type RenderDistancePreset,
  type ResearchDayFrame,
  type RoadAppearanceId,
  type RoleAggregate,
  type RoleZone,
  type RunOption,
  type SelectedBuilding,
  type SignalEdgeKind,
  type SpeechBubbleAnchor,
  type TimelineMilestone,
  type ZoomTier,
} from "./types";
import {
  clearAfterlifeCache,
  clearResearchDayCache,
  getGameCacheStats,
  isCommunitySourceId,
  isCorpusOnlyRun,
  isResearchDayCached,
  listAvailableRuns,
  loadResearchDay,
  loadRunAfterlife,
  loadRunAfterlifeResult,
  prefetchResearchDay,
  refreshLiveRunState,
  refreshRunsCatalog,
  resolveInitialSource,
  resolvePublicUrl,
  RunLoadError,
} from "./run-adapter";
import { buildAgentIdentityMap, getAgentColorIdentity, MannequinHeadshot, type AgentColorIdentity } from "./avatar-mannequin";
import { CivilizationHub, type HubSection } from "./civilization-hub";

const CivilizationHubWithWake = CivilizationHub as (
  props: Parameters<typeof CivilizationHub>[0] & {
    runBase?: string;
    privateMode?: boolean;
    onJumpDay?: (day: number) => void;
  },
) => ReturnType<typeof CivilizationHub>;
import { BlueprintStudioModal } from "./blueprint-studio";
import { TopNavigationBar, RunSelectorFunnel, ClassicTempleIcon, getLiveRunMeta, type StrategicGapStory } from "./run-funnel";
import {
  LiveActivityDock,
  NewRunStudio,
  STATIC_FALLBACK_CAPABILITIES,
  fetchRunnerCapabilities,
  fetchRunnerJobs,
  startAfterlifeJob,
  stopRunnerJob,
  type ActiveCityForkTemplate,
  type LiveCatalogRunSummary,
  type RunnerCapabilities,
  type RunnerJobInfo,
} from "./run-studio";
import { AgentWakeTracePanel } from "./wake-trace";
import {
  BottomTimelineDeck,
  formatGapRatio,
  resolveDeckContinuation,
  RIVAL_ALL_LABS_ID,
  selectTopDistinctLabRivals,
  SHOWCASE_CAMERA_BOOKMARKS,
  type RivalComparisonRun,
  type ShowcaseCameraPreset,
} from "./timeline-deck";
import { StoryWalkthroughCard, STORY_BEAT_IDS, type StoryWalkthroughContext } from "./story-walkthrough";
import { composeStudioCardPng, formatShareSummary, type StudioCardMeta, type StudioCardRivalGap } from "./studio-card";
import {
  mountObservatoryScene,
  type MountedObservatoryScene,
  type ObservatoryCallbacks,
  type ProjectedOverlayArcCallout,
} from "./scene";
import "./civilization-hub.css";
import "./prototype.css";

const INFO_VIEWS: readonly { id: InfoView; label: string; short: string; key: string }[] = [
  { id: "city", label: "City", short: "City", key: "1" },
  { id: "policies", label: "Policy Density", short: "Policies", key: "2" },
  { id: "signals", label: "Signals", short: "Signals", key: "3" },
  { id: "trade", label: "Trade & Carts", short: "Trade", key: "4" },
  { id: "awake", label: "Sleep", short: "Sleep", key: "5" },
];

export type SignalFilterMode = ObservatoryState["signalFilter"];
export type TradeProducerGood = ObservatoryState["tradeProducerGood"];
export type SocialFeedFilter = "all" | "posts" | "chat" | "today";
export type CharacterCardTab = "talk" | "board" | "actions" | "policies" | "signals" | "trace";
export type ObservatoryModalTab = "overview" | "trends" | "matrix";

const SIGNAL_FILTER_OPTIONS: readonly { id: SignalFilterMode; label: string }[] = [
  { id: "all", label: "All Sensing" },
  { id: "direct", label: "Direct" },
  { id: "market", label: "Market & Orders" },
];

// High-contrast antique burnished gold for Coin trade routes & legend swatches:
// WCAG vs dark #181412 = 3.91 (>=3.5), WCAG vs light #efe7db = 3.81 (>=3.0), min pairwise CIE ΔE2000 = 23.03 (>=20.0)!
COMMODITY_HEX.coin = 0x986c16;

/** Strict OpenEridu logarithmic Score -> Max Building Height ceiling (`10k -> 14m`, `1M -> 54m`, `1B -> 181.5m`, `5B+ -> 260m`). */
export function maxHeightForCityScore(score: number): number {
  if (!Number.isFinite(score) || score <= 10_000) return 14.0;
  const x = Math.log10(Math.max(10_000, score)) - 4.0;
  return Math.round(Math.min(260.0, 14.0 + 11.0 * x + 4.5 * x * x) * 10) / 10;
}

/** Safe Web Audio synthesized Sumer-Steampunk brass bell & soft pneumatic steam micro-feedback (zero external audio files). */
let sharedAudioCtx: AudioContext | null = null;
function playSteampunkFeedback(
  enabled: boolean | undefined,
  kind: "style" | "level" | "apex" | "road",
  levelHint = 5,
): void {
  if (!enabled || typeof window === "undefined") return;
  try {
    const AudioCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;
    if (!sharedAudioCtx) sharedAudioCtx = new AudioCtor();
    const ctx = sharedAudioCtx;
    if (ctx.state === "suspended") void ctx.resume();
    const now = ctx.currentTime;

    const ringBrass = (freq: number, delay: number, dur: number, peakGain: number) => {
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const gain = ctx.createGain();
      osc1.type = "triangle";
      osc2.type = "sine";
      osc1.frequency.setValueAtTime(freq, now + delay);
      osc2.frequency.setValueAtTime(freq * 2.756, now + delay); // bronze bell harmonic
      gain.gain.setValueAtTime(0.0001, now + delay);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + delay + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(ctx.destination);
      osc1.start(now + delay);
      osc2.start(now + delay);
      osc1.stop(now + delay + dur + 0.02);
      osc2.stop(now + delay + dur + 0.02);
    };

    const puffSteam = (delay: number, dur: number, peakGain: number) => {
      const sampleCount = Math.max(256, Math.floor(ctx.sampleRate * dur));
      const buf = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < sampleCount; i++) data[i] = (Math.random() * 2 - 1) * 0.65;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(1650, now + delay);
      filter.Q.setValueAtTime(1.4, now + delay);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now + delay);
      gain.gain.linearRampToValueAtTime(peakGain, now + delay + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now + delay);
      src.stop(now + delay + dur + 0.02);
    };

    if (kind === "apex") {
      ringBrass(440, 0, 0.34, 0.055);
      ringBrass(659.25, 0.085, 0.42, 0.06);
      puffSteam(0.02, 0.16, 0.025);
    } else if (kind === "level") {
      const clamped = Math.max(1, Math.min(10, Math.round(levelHint)));
      const baseFreq = 310 + (clamped - 1) * 34;
      ringBrass(baseFreq, 0, 0.24, 0.048);
      if (clamped >= 5) puffSteam(0.015, 0.12, 0.024);
    } else if (kind === "road") {
      ringBrass(246.94, 0, 0.15, 0.036);
    } else {
      ringBrass(392, 0, 0.28, 0.05);
      puffSteam(0.01, 0.11, 0.018);
    }
  } catch {
    /* Web Audio unavailable in headless/restricted environment */
  }
}

export function parseArchitecturalStyleParam(raw: string | null | undefined): ArchitecturalStyleId | null {
  const s = (raw ?? "").trim().toLowerCase();
  if (s === "bastion_fort" || s === "rotunda_arcade" || s === "samarra_spiral" || s === "aqueduct_conservatory") {
    return s;
  }
  return null;
}

export function parseRoadAppearanceParam(raw: string | null | undefined): RoadAppearanceId | null {
  const r = (raw ?? "").trim().toLowerCase();
  if (r === "auto" || r === "earth_cobble" || r === "travertine_avenue" || r === "basalt_bastion" || r === "lapis_tramway") {
    return r;
  }
  return null;
}

export function parseLevelPreviewParam(raw: string | null | undefined): number | null {
  if (raw == null || raw.trim() === "") return null;
  const n = Number(raw.trim());
  if (!Number.isFinite(n)) return null;
  return Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(n)));
}

export function inferStyleFromSourceId(sourceId: string | null | undefined): ArchitecturalStyleId | null {
  const clean = (sourceId ?? "").trim().toLowerCase();
  const m = /(?:^|[:/])max-(bastion_fort|rotunda_arcade|samarra_spiral|aqueduct_conservatory)$/.exec(clean);
  return m ? (m[1] as ArchitecturalStyleId) : null;
}

/** High-contrast commodity color hex CSS matched 1:1 with 3D Trade map & producer highlights. */
export function commodityColor(good: string): string {
  const key = good.toLowerCase();
  if (key === "coin") return "#986c16";
  const hex = COMMODITY_HEX[key];
  if (hex !== undefined) return `#${hex.toString(16).padStart(6, "0")}`;
  return GOOD_COLOR[good] ?? "#94a3b8";
}

/** Humanize a policy identifier (single-word or snake_case/kebab-case) into clean Title Case ("expand" -> "Expand", "castle_furniture" -> "Castle Furniture"). */
export function humanizePolicyName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "";
  return trimmed
    .split(/[_\-\s]+/)
    .filter(Boolean)
    .map((w) => (/[A-Z]/.test(w.slice(1)) ? w : w[0]!.toUpperCase() + w.slice(1)))
    .join(" ");
}

/** Humanize snake_case / Policy identifiers inside action labels & details for clean UI display. */
export function humanizeIdentifier(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  return trimmed
    .replace(/\b([a-z][a-z0-9]*(?:_[a-z0-9]+)+)\b/gi, (tok) =>
      tok
        .split("_")
        .filter(Boolean)
        .map((w) => w[0]!.toUpperCase() + w.slice(1))
        .join(" "),
    )
    .replace(/^policy:\s*([a-z0-9_-]+)/i, (_, name: string) => `Policy: ${humanizePolicyName(name)}`)
    .replace(/\bPolicy\s+([a-z][a-z0-9_-]*)\b/g, (_, name: string) => `Policy ${humanizePolicyName(name)}`);
}

/** Normalize repeated trailing dots/ellipses so truncated text never renders double ellipses ("cover h......"). */
export function cleanEllipsis(raw: string): string {
  return raw
    .replace(/\.{2,}…+|…+\.{2,}|…{2,}|\.{4,}/g, "…")
    .replace(/\s*\.{3}$/g, "…");
}

/** True 3-decade log10 share-of-peak transform mapping [0.1%, 1%, 10%, 100%] -> [0, 1/3, 2/3, 1]. */
export function trendLogTransform(val: number, peak: number): number {
  if (!Number.isFinite(val) || !Number.isFinite(peak) || val <= 0 || peak <= 0) return 0;
  const ratio = Math.max(1e-3, Math.min(1, val / peak));
  return Math.max(0, Math.min(1, (Math.log10(ratio) + 3) / 3));
}

/** Clean English singular/plural formatter ("1 reader" vs "4 readers", "1 build" vs "3 builds"). */
export function pluralize(count: number, singular: string, plural?: string): string {
  const abs = Math.abs(count);
  const unit = abs === 1 ? singular : (plural ?? `${singular}s`);
  return `${count} ${unit}`;
}

/** Exact clean X-axis day ticks (e.g. [1, 20, 40, 60, 80, 100] for a 100-day run). */
export function niceDayTicks(minDay: number, maxDay: number): number[] {
  const lo = Math.round(minDay);
  const hi = Math.round(maxDay);
  if (hi <= lo) return [lo];
  const span = hi - lo;
  const step = span >= 70 ? 20 : span >= 30 ? 10 : span >= 15 ? 5 : span >= 6 ? 2 : 1;
  const ticks: number[] = [lo];
  const first = Math.ceil((lo + 1) / step) * step;
  for (let d = first; d < hi; d += step) {
    if (d - lo >= step * 0.45 && hi - d >= step * 0.45) {
      ticks.push(d);
    }
  }
  if (ticks[ticks.length - 1] !== hi) ticks.push(hi);
  return ticks;
}

const TRADE_PRODUCER_OPTIONS: readonly { id: TradeProducerGood; label: string; color?: string }[] = [
  { id: "none", label: "Off" },
  { id: "all", label: "All" },
  { id: "grain", label: "Grain", color: commodityColor("grain") },
  { id: "bread", label: "Bread", color: commodityColor("bread") },
  { id: "cloth", label: "Cloth", color: commodityColor("cloth") },
  { id: "bricks", label: "Bricks", color: commodityColor("bricks") },
  { id: "timber", label: "Timber", color: commodityColor("timber") },
  { id: "wine", label: "Wine", color: commodityColor("wine") },
];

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

const POLICY_METRICS: readonly { id: PolicyMetric; label: string; unit: string }[] = [
  { id: "policies", label: "Policies", unit: "policies" },
  { id: "firings", label: "Firings", unit: "fired today" },
  { id: "loops", label: "Loops", unit: "loop passes" },
  { id: "refusals", label: "Refusals", unit: "refused" },
  { id: "imports", label: "Imports", unit: "library imports" },
];

export type PolicyFilterTab = "all" | "cross" | "active" | "refused" | "imported";
export type CartFilterMode = "all" | "policy" | "hand";

const POLICY_TABS: readonly { id: PolicyFilterTab; label: string }[] = [
  { id: "all", label: "All" },
  { id: "cross", label: "Cross-Agent" },
  { id: "active", label: "Active" },
  { id: "refused", label: "Refused" },
  { id: "imported", label: "Imports" },
];

const ZOOMS: readonly { id: ZoomTier; label: string; lodLabel: string; key: string }[] = [
  { id: "street", label: "Street", lodLabel: "Street", key: "Z" },
  { id: "district", label: "District", lodLabel: "District", key: "X" },
  { id: "macro", label: "Region", lodLabel: "Regional Map", key: "C" },
];

const ZONE_META: readonly { zone: RoleZone; label: string; color: string; maxCap: number }[] = [
  { zone: "core", label: "Houses", color: "#22c55e", maxCap: 4 },
  { zone: "workshop", label: "Workshops", color: "#f59e0b", maxCap: 3 },
  { zone: "extractor", label: "Extractors", color: "#0ea5e9", maxCap: 3 },
  { zone: "guild", label: "Guild Halls", color: "#a855f7", maxCap: 3 },
];

const SPEEDS = [1, 2, 4, 8] as const;

/** Proportional Act I day-advancement cadence (deadline-compensated so 1×/2×/4×/8× scale cleanly even on N=20 cities). */
export function act1PlaybackStepSpec(speed: number, totalDays: number): { ms: number; step: number } {
  const s = Number.isFinite(speed) && speed > 0 ? speed : 1;
  if (s >= 8) return totalDays > 25 ? { ms: 240, step: 2 } : { ms: 130, step: 1 };
  if (s >= 4) return { ms: 250, step: 1 };
  if (s >= 2) return { ms: 500, step: 1 };
  return { ms: 1000, step: 1 };
}

/** Proportional Act II (D101→D400) machine-era cadence across 1×/2×/4×/8×. */
export function act2PlaybackStepSpec(speed: number): { ms: number; step: number } {
  const s = Number.isFinite(speed) && speed > 0 ? speed : 1;
  if (s >= 8) return { ms: 180, step: 4 };
  if (s >= 4) return { ms: 200, step: 2 };
  if (s >= 2) return { ms: 225, step: 1 };
  return { ms: 450, step: 1 };
}

/** Lightweight structural signature so unchanged 3.5s live catalog polls never trigger state churn or reset timers. */
export function runsCatalogSignature(list: readonly RunOption[]): string {
  let out = `${list.length}`;
  for (let i = 0; i < list.length; i++) {
    const r = list[i]!;
    const meta = getLiveRunMeta(r);
    out += `;${r.id}|${r.status ?? ""}|${r.days}|${meta.committed}|${meta.target}|${r.mtime ?? ""}|${r.finalScore ?? ""}|${r.afterlifeLastDay ?? ""}|${r.afterlifeRegime ?? ""}`;
  }
  return out;
}

export type RunArchiveSort = "score" | "newest" | "model" | "scale";
export type RunArchiveLabFilter = "all" | "openai" | "google" | "anthropic" | "thinkingmachines" | "synthetic";
export type RunArchiveScaleFilter = "all" | "20" | "10" | "5" | "3";
export type ObservatoryPanel = "none" | "findings" | "economy" | "archive";
export type ObservatoryEra = "swarm" | "machine";

export interface RunArchiveQuery {
  lab: RunArchiveLabFilter;
  scale: RunArchiveScaleFilter;
  hideSmoke: boolean;
  search: string;
  sort: RunArchiveSort;
}

export interface EnrichedRunOption extends RunOption {
  labId: ModelLabId;
  labName: string;
  labShort: string;
  labLogo: string;
  labColor: string;
  seriesHex: string;
  markerShape: ModelMarkerShape;
  dashArray: string;
  modelName: string;
  modelShort: string;
  rawModel: string;
  displayTitle: string;
  displaySubtitle: string;
  scenario: string;
  isSmoke: boolean;
  finalScore: number;
  mtime: number;
}

/** Enrich any RunOption with canonical ERiDU v11 model branding, distinct per-model palette, human title, scenario & smoke classification. */
export function enrichRunOption(run: RunOption): EnrichedRunOption {
  const brand = resolveModelBrand(run.rawModel ?? run.modelId, run.name);
  const formatted = formatRunDisplay({
    name: run.name,
    model: run.modelId ?? brand.modelName,
    agents: run.agents,
    seed: run.seed,
    scenario: run.scenario,
    kind: run.kind,
  });
  const labId: ModelLabId = run.kind === "synthetic" ? "synthetic" : (run.labId ?? brand.labId);
  const modelName = run.modelName ?? brand.modelName;
  const rawModel = run.rawModel ?? run.modelId ?? brand.rawModelId;
  // Distinct dashed stroke for GPT-6.2 Sol across Fig 1, Fig 2 & inline SVG legends (while GPT-6.2 Astra remains solid!)
  const isSolModel = /gpt-6\.2[\s-]*sol\b/i.test(`${modelName} ${rawModel} ${run.name}`);
  return {
    ...run,
    labId,
    labName: run.labName ?? brand.labName,
    labShort: run.isCommunityCity ? (run.submissionAuthor || "OpenEridu") : brand.labShort,
    labLogo: resolvePublicUrl(run.labLogo ?? brand.logoUrl),
    labColor: run.labColor ?? brand.accentHex,
    seriesHex: brand.seriesHex,
    markerShape: brand.markerShape,
    dashArray: isSolModel ? "6 3" : brand.dashArray,
    modelName,
    modelShort: brand.modelShort,
    rawModel,
    displayTitle: run.displayTitle ?? formatted.title,
    displaySubtitle: formatted.subtitle,
    scenario: run.scenario ?? formatted.scenario,
    isSmoke: run.isSmoke ?? formatted.isSmoke,
    finalScore: run.finalScore ?? 0,
    mtime: run.mtime ?? 0,
  };
}

/** Deterministic filter & sort pipeline for the ERiDU v11 Simulation Archive Run Chooser. */
export function filterAndSortRuns(runs: readonly RunOption[], query: RunArchiveQuery): EnrichedRunOption[] {
  const enriched = runs.map(enrichRunOption);
  const q = query.search.trim().toLowerCase();
  const filtered = enriched.filter((r) => {
    if (query.lab !== "all" && r.labId !== query.lab) return false;
    if (query.scale !== "all" && r.agents !== Number(query.scale)) return false;
    if (query.hideSmoke && r.isSmoke && query.lab !== "synthetic" && !q) return false;
    if (q) {
      const hay = `${r.displayTitle} ${r.displaySubtitle} ${r.modelName} ${r.labName} ${r.scenario} ${r.name} ${r.id} ${r.seed ?? ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return filtered.sort((a, b) => {
    if (query.sort === "newest") {
      if (b.mtime !== a.mtime) return b.mtime - a.mtime;
      if (b.finalScore !== a.finalScore) return b.finalScore - a.finalScore;
      return a.displayTitle.localeCompare(b.displayTitle);
    }
    if (query.sort === "model") {
      const cmp = a.modelName.localeCompare(b.modelName);
      if (cmp !== 0) return cmp;
      if ((b.agents ?? 0) !== (a.agents ?? 0)) return (b.agents ?? 0) - (a.agents ?? 0);
      return b.finalScore - a.finalScore;
    }
    if (query.sort === "scale") {
      if ((b.agents ?? 0) !== (a.agents ?? 0)) return (b.agents ?? 0) - (a.agents ?? 0);
      if (b.finalScore !== a.finalScore) return b.finalScore - a.finalScore;
      return a.displayTitle.localeCompare(b.displayTitle);
    }
    // Default: "score" — real runs ranked by score, smoke/synthetic cleanly ordered
    if (a.kind !== b.kind && query.lab === "all") return a.kind === "real" ? -1 : 1;
    if (b.finalScore !== a.finalScore) return b.finalScore - a.finalScore;
    if (b.mtime !== a.mtime) return b.mtime - a.mtime;
    return a.displayTitle.localeCompare(b.displayTitle);
  });
}

/** Human-friendly delivery status copy ("shown" -> "Read", "queued" -> "Pending", "proved" -> "Verified"). */
export function formatDeliveryLabel(rawState?: string, proved = false, broadcast = false): string {
  if (broadcast) return "Broadcast";
  if (proved) return "Verified";
  const st = (rawState ?? "").trim().toLowerCase();
  if (st === "shown") return "Read";
  if (st === "queued") return "Pending";
  if (st === "expired") return "Expired";
  if (!st || st === "sent") return "Delivered";
  return st[0]!.toUpperCase() + st.slice(1);
}

function isMonochromeLabLogo(labId?: string): boolean {
  // thinkingmachines.svg is natively hollow frost-white (#f1f5f9 with subtle inner fill-opacity)
  return labId === "openai" || labId === "xai" || labId === "anthropic";
}

/** Exact Gini coefficient [0..1] and Top-1 wealth concentration share [0..100%] across settlement agents. */
export function computeGiniAndTopShare(values: readonly number[]): { gini: number; top1SharePct: number } {
  const clean = values.map((v) => (Number.isFinite(v) ? Math.max(0, v) : 0)).sort((a, b) => a - b);
  const n = clean.length;
  if (n === 0) return { gini: 0, top1SharePct: 0 };
  const total = clean.reduce((s, v) => s + v, 0);
  if (total <= 0) return { gini: 0, top1SharePct: 0 };
  let weighted = 0;
  for (let i = 0; i < n; i++) {
    weighted += (2 * (i + 1) - n - 1) * clean[i]!;
  }
  const gini = Math.max(0, Math.min(1, weighted / (n * total)));
  const top1SharePct = (clean[n - 1]! / total) * 100;
  return { gini, top1SharePct };
}

/** Global log10 bar width [4..100%] across the entire Simulation Archive (never rescales when filtering!). */
export function globalLogBarPct(score: number, minScore: number, maxScore: number): number {
  if (!Number.isFinite(score) || score <= 0) return 0;
  const lo = Math.log10(Math.max(10, minScore));
  const hi = Math.log10(Math.max(Math.max(10, minScore) * 10, maxScore));
  const cur = Math.log10(Math.max(10, score));
  const t = hi > lo ? (cur - lo) / (hi - lo) : 1;
  return Math.max(4, Math.min(100, t * 100));
}

/** True statistical median (averaging the two middle values for even n). */
export function computeMedian(values: readonly number[]): number {
  const clean = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  const n = clean.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? clean[mid]! : (clean[mid - 1]! + clean[mid]!) / 2;
}

/** Strictly require verified 10-day <0.1%/day terminal stall (NEVER trust stale afterlifeRegime==="stalled" without stallVerified!). */
export function isVerifiedStallRun(
  run: Pick<RunOption, "afterlifeRegime" | "afterlifeStallVerified">,
): boolean {
  return run.afterlifeStallVerified === true;
}

/** Resolve effective afterlife regime, downgrading unverified stale "stalled" metadata strictly to "incomplete". */
export function effectiveRunAfterlifeRegime(
  run: Pick<RunOption, "afterlifeRegime" | "afterlifeStallVerified">,
): AfterlifeRegime {
  const reg = run.afterlifeRegime ?? "none";
  if (reg === "stalled") {
    return run.afterlifeStallVerified === true ? "stalled" : "incomplete";
  }
  return reg;
}

/** Human-readable autonomous machine regime badge for Days 100->400 continuation (7-regime 30-day window classifier). */
export function formatRegimeBadge(
  regime?: AfterlifeRegime,
  lastDay?: number | null,
): { label: string; cls: string } {
  if (regime === "accelerating") return { label: "Accelerating", cls: "reg-compound" };
  if (regime === "linear") return { label: "Near-Linear", cls: "reg-steady" };
  if (regime === "decelerating") return { label: "Decelerating", cls: "reg-decay" };
  if (regime === "reversal") return { label: lastDay && lastDay < 400 ? `Reversal D${lastDay}` : "Reversal", cls: "reg-stalled" };
  if (regime === "stalled") return { label: lastDay ? `Stalled D${lastDay}` : "Stalled", cls: "reg-stalled" };
  if (regime === "incomplete") return { label: lastDay ? `Incomplete · Last recorded D${lastDay}` : "Incomplete", cls: "reg-undef" };
  if (regime === "undefined") return { label: "Undefined", cls: "reg-undef" };
  return { label: "—", cls: "reg-none" };
}

/** Unified Figure 2 tooltip + legend status formatter honoring declining vs flat verified early stops (`Reversal D140` vs `Stalled D163`). */
export function formatFig2SeriesStatus(
  series: Pick<AfterlifeSeries, "regime" | "stallVerified" | "lastDay" | "targetDay" | "multToEnd">,
): { effRegime: AfterlifeRegime; tooltipRegimeLabel: string; legendLabel: string; isVerifiedStall: boolean; isIncomplete: boolean } {
  const isVerifiedStall = series.stallVerified === true;
  const isIncomplete = !isVerifiedStall && (series.regime === "incomplete" || series.lastDay < series.targetDay);
  const effRegime: AfterlifeRegime = isVerifiedStall
    ? series.regime === "reversal"
      ? "reversal"
      : "stalled"
    : isIncomplete || series.regime === "stalled"
      ? "incomplete"
      : series.regime;
  const tooltipRegimeLabel = formatRegimeBadge(effRegime, series.lastDay).label;
  const legendLabel = isVerifiedStall
    ? tooltipRegimeLabel
    : isIncomplete
      ? `Incomplete · Last recorded D${series.lastDay}`
      : `${series.multToEnd.toFixed(1)}×`;
  return { effRegime, tooltipRegimeLabel, legendLabel, isVerifiedStall, isIncomplete };
}

export type AfterlifeLoadState =
  | { status: "idle"; series: null; error?: undefined }
  | { status: "loading"; series: null; error?: undefined }
  | AfterlifeLoadResult;

export interface MachineDayDisplay {
  status: "loading" | "ok" | "missing" | "error" | "invalid";
  dayScore: number | null;
  dayScoreText: string;
  dailyGain: number | null;
  dailyGainText: string;
  multVsD100: number | null;
  multVsD100Text: string;
  d100BaseScore: number;
  catalogFinalScore: number | null;
  errorMessage: string | null;
  errorReason?: string | null;
}

/** ONE shared predicate gating numeric Act II telemetry (`0 LLM calls` / `LLM Calls 0`) across Banner, Overview, and Bottom Dock. */
export function hasValidAfterlifeTelemetry(
  machineDisplay: Pick<MachineDayDisplay, "status">,
  validSeries: MaybeValidatedSeries | null | undefined,
): boolean {
  return Boolean(validSeries && machineDisplay.status === "ok");
}

/**
 * ONE authoritative Act II Machine Day score resolver shared across Banner, Bottom Dock, and Economy Modal:
 * - `ok`: exact recorded continuation point score, daily gain & multiplier vs D100 (only when `series.valid !== false`)
 * - `invalid`: invalid D100 baseline / overrun / truncated protocol target -> suppresses score & trajectory cleanly (`—` + `Validation failed`)!
 * - `error`: ALL surfaces show `—` + retryable error (NEVER leaks Catalog Final 519M!)
 * - `missing`: explicit `No post-agent continuation recorded` or unrecorded gap day
 */
export function resolveMachineDayDisplay(
  loadState: AfterlifeLoadState,
  day: number | null,
  d100Score: number,
  catalogFinalScore?: number | null,
): MachineDayDisplay {
  const safeCatalogFinal = catalogFinalScore && catalogFinalScore > 0 ? catalogFinalScore : null;
  if (loadState.status === "error") {
    return {
      status: "error",
      dayScore: null,
      dayScoreText: "—",
      dailyGain: null,
      dailyGainText: "—",
      multVsD100: null,
      multVsD100Text: "—",
      d100BaseScore: d100Score,
      catalogFinalScore: null,
      errorMessage: loadState.error || "Continuation data unavailable",
      errorReason: "fetch_error",
    };
  }
  if (loadState.status === "missing") {
    return {
      status: "missing",
      dayScore: null,
      dayScoreText: "—",
      dailyGain: null,
      dailyGainText: "—",
      multVsD100: null,
      multVsD100Text: "—",
      d100BaseScore: d100Score,
      catalogFinalScore: null,
      errorMessage: "No post-agent continuation recorded",
      errorReason: null,
    };
  }
  if (loadState.status === "ok" && loadState.series) {
    const sExt = loadState.series as MaybeValidatedSeries;
    if (sExt.valid === false || sExt.contiguous === false) {
      const reason = sExt.malformedReason ?? (sExt.contiguous === false ? "non_contiguous_days" : "invalid_continuation");
      return {
        status: "invalid",
        dayScore: null,
        dayScoreText: "—",
        dailyGain: null,
        dailyGainText: "—",
        multVsD100: null,
        multVsD100Text: "—",
        d100BaseScore: d100Score,
        catalogFinalScore: null,
        errorMessage: `Validation failed (${reason})`,
        errorReason: reason,
      };
    }
  }
  if (loadState.status !== "ok" || !loadState.series?.points.length || day == null) {
    return {
      status: "loading",
      dayScore: null,
      dayScoreText: "—",
      dailyGain: null,
      dailyGainText: "—",
      multVsD100: null,
      multVsD100Text: "—",
      d100BaseScore: d100Score,
      catalogFinalScore: safeCatalogFinal,
      errorMessage: null,
      errorReason: null,
    };
  }
  const pts = loadState.series.points;
  const exactIdx = pts.findIndex((p) => p.day === day);
  if (exactIdx === -1) {
    return {
      status: "missing",
      dayScore: null,
      dayScoreText: "—",
      dailyGain: null,
      dailyGainText: "—",
      multVsD100: null,
      multVsD100Text: "—",
      d100BaseScore: loadState.series.d100Score || d100Score,
      catalogFinalScore: null,
      errorMessage: `Day ${day} not recorded in continuation`,
    };
  }
  const pt = pts[exactIdx]!;
  const prev = exactIdx > 0 && pts[exactIdx - 1]!.day === day - 1 ? pts[exactIdx - 1]! : null;
  const dailyGain = prev
    ? pt.score - prev.score
    : null;
  const base = Math.max(1, loadState.series.d100Score || d100Score);
  const multVsD100 = base > 0 ? pt.score / base : null;
  return {
    status: "ok",
    dayScore: pt.score,
    dayScoreText: fmtStat(pt.score),
    dailyGain,
    dailyGainText: dailyGain != null ? `${dailyGain >= 0 ? "+" : ""}${fmtStat(dailyGain)}/day` : "—",
    multVsD100,
    multVsD100Text: multVsD100 != null ? `${multVsD100.toFixed(1)}×` : "—",
    d100BaseScore: loadState.series.d100Score || d100Score,
    catalogFinalScore: loadState.series.lastScore,
    errorMessage: null,
  };
}

/** ONE shared authoritative run-counting utility used by Archive, Findings, and lab chips so denominators ALWAYS reconcile 100%! */
export function countRuns(runs: readonly RunOption[]) {
  const enriched = runs.map(enrichRunOption);
  const realRuns = enriched.filter((r) => r.kind === "real");
  const aiLabRuns = realRuns.filter((r) => !r.isSmoke && !r.isCommunityCity && !r.id.startsWith("cities/") && r.scenario !== "OpenEridu");
  const smokeRuns = realRuns.filter((r) => r.isSmoke);
  const benchmarkRuns = enriched.filter((r) => r.kind === "synthetic");
  const aiLabCount = new Set(
    aiLabRuns.filter((r) => r.labId !== "unknown" && r.labId !== "synthetic").map((r) => r.labId),
  ).size;
  const withAfterlife = aiLabRuns.filter((r) => r.afterlifeLastDay != null && r.afterlifeLastDay > 100);
  return {
    enriched,
    realRuns,
    aiLabRuns,
    smokeRuns,
    benchmarkRuns,
    aiLabCount,
    withAfterlife,
    totalPool: enriched.length,
  };
}

/** Exact Simulation Archive header arithmetic (separating AI-lab runs, Stress Benchmarks & smoke tests). */
export function computeArchiveCounts(
  runs: readonly RunOption[],
  visibleCount: number,
  hideSmoke: boolean,
): {
  recordedRuns: number;
  aiLabRuns: number;
  aiLabCount: number;
  benchmarkCount: number;
  smokeCount: number;
  hiddenSmokeCount: number;
  totalPool: number;
  showing: number;
} {
  const c = countRuns(runs);
  return {
    recordedRuns: c.aiLabRuns.length,
    aiLabRuns: c.aiLabRuns.length,
    aiLabCount: c.aiLabCount,
    benchmarkCount: c.benchmarkRuns.length,
    smokeCount: c.smokeRuns.length,
    hiddenSmokeCount: hideSmoke ? c.smokeRuns.length : 0,
    totalPool: c.totalPool,
    showing: visibleCount,
  };
}

/** Generate a clean, accurate BibTeX citation for Project ERiDU v11 with honest model-pin reproducibility disclosure. */
export function buildBibtexCitation(opts?: {
  runName?: string;
  title?: string;
  modelId?: string;
  pinStatus?: string;
  seed?: string;
  rulesSha?: string;
  day?: number;
  score?: number;
  isSandbox?: boolean;
  isLive?: boolean;
  committedDays?: number;
  targetDays?: number;
}): string {
  const key = opts?.runName
    ? `eridu_v11_${opts.runName.replace(/[^a-z0-9]+/gi, "_").toLowerCase()}`
    : "project_eridu_v11_2026";
  const isSandbox = Boolean(
    opts?.isSandbox ||
      /^sandbox-/i.test(opts?.runName ?? "") ||
      /^mock:/i.test(opts?.modelId ?? ""),
  );
  const noteParts: string[] = [];
  if (opts?.runName) noteParts.push(`Run: ${opts.runName}`);
  if (isSandbox) {
    noteParts.push("Regime: Deterministic Bot Sandbox (0 API keys)");
  } else if (opts?.modelId) {
    noteParts.push(`Model: ${opts.modelId}`);
  }
  if (opts?.seed) noteParts.push(`Seed: ${opts.seed}`);
  if (opts?.rulesSha) noteParts.push(`Rules SHA: ${opts.rulesSha.slice(0, 12)}`);
  if (opts?.isLive) {
    const c = opts.committedDays ?? opts.day ?? 1;
    const t = opts.targetDays ?? Math.max(c, 100);
    noteParts.push(`Status: Live In-Progress Run (Day ${c}/${t})`);
  }
  if (opts?.score !== undefined && opts?.day !== undefined) {
    noteParts.push(`Day ${opts.day} Score: ${Math.round(opts.score).toLocaleString("en-US")}`);
  }
  if (!isSandbox) {
    noteParts.push(
      opts?.pinStatus === "verified"
        ? "Model snapshot pin verified"
        : "Reproducibility note: model recorded under live provider alias (immutable digest unpinned)",
    );
  }
  const title = opts?.title
    ? `Project ERiDU v11: ${opts.title}`
    : "Project ERiDU v11: Multi-Agent Civilization Benchmark and Observatory";
  return [
    `@misc{${key},`,
    `  title = {${title}},`,
    `  author = {Project ERiDU Contributors},`,
    `  year = {2026},`,
    `  version = {v11},`,
    `  note = {${noteParts.join("; ")}},`,
    `}`,
  ].join("\n");
}

/** Exported Findings CSV header including explicit `afterlife_stall_verified` verification flag. */
export const FINDINGS_CSV_HEADER =
  "run_name,lab,model,raw_model,pin_status,rules_sha256,agents,seed,days,day100_score,per_agent_score,afterlife_last_day,afterlife_score,afterlife_early_gain,afterlife_late_gain,afterlife_accel,afterlife_regime,afterlife_stall_verified,exclusion_reason";

/** Canonical publication-safe afterlife regime string for CSV/JSON exports (NEVER emits `stalled` unless `stallVerified === true`). */
export function exportAfterlifeRegimeValue(
  r: Pick<RunOption, "afterlifeRegime" | "afterlifeStallVerified" | "afterlifeLastDay">,
): string {
  const eff = effectiveRunAfterlifeRegime(r);
  if (eff === "incomplete" && r.afterlifeLastDay) {
    return `incomplete_day_${r.afterlifeLastDay}`;
  }
  return eff;
}

export interface UnavailableContinuationInfo {
  kind: "error" | "missing";
  message: string;
}

export type UnavailableContinuationArg = string | UnavailableContinuationInfo | null | undefined;

export function normalizeUnavailableContinuation(
  arg?: UnavailableContinuationArg,
): UnavailableContinuationInfo | null {
  if (!arg) return null;
  if (typeof arg === "string") {
    const trimmed = arg.trim();
    return trimmed ? { kind: "error", message: trimmed } : null;
  }
  return {
    kind: arg.kind === "missing" ? "missing" : "error",
    message: arg.message || (arg.kind === "missing" ? "HTTP 404 continuation missing" : "Continuation load failed"),
  };
}

/** True iff the catalog advertised a post-agent continuation for this run (distinct from genuine non-continued runs!). */
export function isCatalogAdvertisedContinuation(
  run?: Pick<RunOption, "afterlifeLastDay" | "afterlifeRegime"> | null,
): boolean {
  if (!run) return false;
  return Boolean(
    (run.afterlifeLastDay != null && run.afterlifeLastDay > 100) ||
    (run.afterlifeRegime != null && run.afterlifeRegime !== "none"),
  );
}

/**
 * Resolve the authoritative Day 100 baseline score strictly from catalog or exact Day `totalDays` data.
 * NEVER substitutes an earlier Act I frame score (e.g. Day 68 `614,498`) as `finalScore` / `day100Score`!
 */
export function resolveAuthoritativeDay100Score(
  activeRunFinalScore: number | null | undefined,
  frameDay: number | null | undefined,
  frameTotalDays: number | null | undefined,
  frameScore: number | null | undefined,
  timeline?: readonly TimelineDayPoint[] | null,
): number | undefined {
  if (activeRunFinalScore != null && Number.isFinite(activeRunFinalScore) && activeRunFinalScore > 0) {
    return activeRunFinalScore;
  }
  if (
    frameTotalDays != null &&
    frameTotalDays > 0 &&
    frameDay === frameTotalDays &&
    frameScore != null &&
    Number.isFinite(frameScore) &&
    frameScore > 0
  ) {
    return frameScore;
  }
  if (timeline && timeline.length > 0 && frameTotalDays != null && frameTotalDays > 0) {
    const endPt = timeline.find((p) => p.day === frameTotalDays && Number.isFinite(p.score) && p.score > 0);
    if (endPt) return endPt.score;
  }
  return undefined;
}

export interface PersistedAfterlifeState {
  loaded: Record<string, AfterlifeSeries>;
  unavailable: Record<string, UnavailableContinuationInfo>;
}

/**
 * Persist an observed continuation load outcome (ok / HTTP 500 error / catalog-advertised HTTP 404 missing)
 * across run switches so Archive, Run Spec, and Findings NEVER revert to stale catalog scores after switching runs.
 * Clears a persisted failure ONLY when a subsequent load/Retry succeeds with `status === "ok"`.
 */
export function applyAfterlifeLoadToPersistedMaps(
  prev: PersistedAfterlifeState,
  runName: string,
  result: AfterlifeLoadResult,
  catalogAdvertised: boolean,
): PersistedAfterlifeState {
  if (result.status === "ok" && result.series) {
    const nextLoaded = { ...prev.loaded, [runName]: result.series };
    if (!(runName in prev.unavailable)) return { loaded: nextLoaded, unavailable: prev.unavailable };
    const nextUnavail = { ...prev.unavailable };
    delete nextUnavail[runName];
    return { loaded: nextLoaded, unavailable: nextUnavail };
  }
  if (result.status === "error" || (result.status === "missing" && catalogAdvertised)) {
    const info: UnavailableContinuationInfo =
      result.status === "missing"
        ? { kind: "missing", message: "HTTP 404 continuation missing" }
        : { kind: "error", message: result.error || "Continuation load failed" };
    const nextUnavail = { ...prev.unavailable, [runName]: info };
    if (!(runName in prev.loaded)) return { loaded: prev.loaded, unavailable: nextUnavail };
    const nextLoaded = { ...prev.loaded };
    delete nextLoaded[runName];
    return { loaded: nextLoaded, unavailable: nextUnavail };
  }
  return prev;
}

/**
 * Strictly prefix-invariant causal Act II 3D visual state derived ONLY from `series.points` observed at or before `afterlifeDay`
 * (NEVER reads `series.lastDay`, `series.stallVerified`, `series.regime`, or any point `> afterlifeDay`!).
 * When the observed trailing contiguous `<0.1%/day` streak up to `afterlifeDay` reaches `>= 10`:
 *   - emits `"reversal"` if net change over those 10 days is negative (`score[last] < score[last - 10]`),
 *   - emits `"stalled"` otherwise (flat / non-negative plateau).
 */
export function computeCausalAct2VisualState(
  series: Pick<AfterlifeSeries, "points" | "d100Score">,
  afterlifeDay: number,
  act1TotalDays = 100,
): { progress: number; regime: AfterlifeRegime; gainRatio: number; scoreMultiplier: number; peakScoreMultiplier: number } {
  const protoSpan = Math.max(1, 400 - act1TotalDays);
  const progress = Math.max(0, Math.min(1, (afterlifeDay - act1TotalDays) / protoSpan));
  const observed = series.points
    .filter((p) => p.day <= afterlifeDay)
    .sort((a, b) => a.day - b.day);
  const byDay = new Map<number, number>();
  for (const p of observed) byDay.set(p.day, p.score);

  const d100Base = Math.max(1, byDay.get(act1TotalDays) ?? observed[0]?.score ?? series.d100Score ?? 1);
  const exactScore = byDay.get(afterlifeDay);
  const scoreMultiplier = exactScore != null ? Math.max(1, exactScore / d100Base) : 1;
  // Sol R3 P0-1: Strictly causal high-water peak multiplier over observed [D100..afterlifeDay] (zero future leak on rewind).
  const peakScoreMultiplier = observed.reduce((m, p) => Math.max(m, p.score / d100Base), 1);

  // Strictly causal trailing contiguous `<0.1%/day` flat streak computed ONLY from `observed` (zero future lookahead!).
  let flatStreak = 0;
  for (let i = observed.length - 1; i >= 1; i--) {
    const cur = observed[i]!;
    const prev = observed[i - 1]!;
    if (cur.day === prev.day + 1 && prev.score > 0 && cur.score < prev.score * 1.001) {
      flatStreak++;
    } else {
      break;
    }
  }
  if (flatStreak >= 10) {
    const lastPt = observed[observed.length - 1]!;
    const tenAgo = observed[observed.length - 11]!;
    if (lastPt.score < tenAgo.score) {
      return { progress, regime: "reversal", gainRatio: 0.15, scoreMultiplier, peakScoreMultiplier };
    }
    return { progress, regime: "stalled", gainRatio: 0.1, scoreMultiplier, peakScoreMultiplier };
  }

  const preCapDay = afterlifeDay === 400 && byDay.has(399) ? 399 : afterlifeDay;
  const elapsed = Math.max(1, preCapDay - act1TotalDays);
  const earlyEnd =
    elapsed >= 30
      ? act1TotalDays + 30
      : elapsed >= 2
        ? act1TotalDays + Math.floor(elapsed / 2)
        : preCapDay;
  const recentStart =
    elapsed >= 30
      ? Math.max(act1TotalDays, preCapDay - 30)
      : elapsed >= 2
        ? earlyEnd
        : act1TotalDays;

  const sStart = byDay.get(act1TotalDays) ?? d100Base;
  const sEarlyEnd = byDay.get(earlyEnd) ?? exactScore ?? sStart;
  const sRecStart = byDay.get(recentStart) ?? sStart;
  const sRecEnd = byDay.get(preCapDay) ?? exactScore ?? sStart;

  const earlyMean = (sEarlyEnd - sStart) / Math.max(1, earlyEnd - act1TotalDays);
  const recentMean = (sRecEnd - sRecStart) / Math.max(1, preCapDay - recentStart);

  if (!Number.isFinite(earlyMean) || earlyMean <= 0) {
    return { progress, regime: "undefined", gainRatio: 0.5, scoreMultiplier, peakScoreMultiplier };
  }
  if (!Number.isFinite(recentMean) || recentMean <= 0) {
    return { progress, regime: "reversal", gainRatio: 0.15, scoreMultiplier, peakScoreMultiplier };
  }
  const ratio = Math.round((recentMean / earlyMean) * 1000) / 1000;
  const regime: AfterlifeRegime = ratio > 1.5 ? "accelerating" : ratio >= 0.9 ? "linear" : "decelerating";
  return { progress, regime, gainRatio: ratio, scoreMultiplier, peakScoreMultiplier };
}

export interface PublishedContinuationSummary {
  hasContinuation: boolean;
  lastDay: number | null;
  targetDay: number;
  finalScore: number | null;
  earlyMeanGain: number | null;
  lateMeanGain: number | null;
  accel: number | null;
  regime: AfterlifeRegime;
  exportRegime: string;
  stallVerified: boolean;
  isIncomplete: boolean;
  isValid: boolean;
  catalogMismatch: boolean;
  verifiedBySeries: boolean;
  loadFailed?: boolean;
  unavailableKind?: "error" | "missing";
  loadError?: string;
}

/** Format authoritative protocol target suffix (`→ D400 Machine`, `(stopped D163)`, or `(last recorded D130)`). */
export function formatProtocolContinuationSuffix(
  pub: Pick<PublishedContinuationSummary, "hasContinuation" | "lastDay" | "targetDay" | "stallVerified" | "isIncomplete" | "isValid">,
  arrow = "→",
): string {
  if (!pub.hasContinuation) return "";
  const target = Math.max(400, pub.targetDay || 400);
  if (pub.stallVerified && pub.lastDay != null && pub.lastDay < target) {
    return ` ${arrow} D${target} Machine (stopped D${pub.lastDay})`;
  }
  if ((pub.isIncomplete || !pub.isValid) && pub.lastDay != null && pub.lastDay < target) {
    return ` ${arrow} D${target} Machine (last recorded D${pub.lastDay})`;
  }
  return ` ${arrow} D${target} Machine`;
}

/** ONE canonical validity predicate for continuation series across Dock, Live Card, Score Pill, Playback, and 3D scene. */
export function isValidAfterlifeSeries(
  s: MaybeValidatedSeries | null | undefined,
): s is AfterlifeSeries {
  return Boolean(s && s.valid !== false && s.contiguous !== false);
}

/** Human-readable validation failure label (ZERO raw snake_case codes in Banner, Dock, Overview, or Run Spec!). */
export function formatValidationReason(reason?: string | null): string {
  switch (reason) {
    case "truncated_before_protocol_target":
      return "Truncated before D400 target";
    case "d100_baseline_mismatch":
      return "Day 100 baseline mismatch";
    case "continued_past_protocol_stop":
      return "Continued past protocol stop";
    case "exceeds_target_day":
      return "Exceeds D400 target";
    case "non_contiguous_days":
    case "non_contiguous":
      return "Non-contiguous day series";
    case "missing_window_anchors":
      return "Missing window anchors";
    default:
      return "Invalid continuation data";
  }
}

/** Resolve unified Archive table & Featured Story Card continuation score/badge strictly honoring live/server validation & load errors. */
export function resolveArchiveRunDisplay(
  run: Pick<
    RunOption,
    | "finalScore"
    | "afterlifeLastDay"
    | "afterlifeTargetDay"
    | "afterlifeLastScore"
    | "afterlifeEarlyGain"
    | "afterlifeLateGain"
    | "afterlifeAccel"
    | "afterlifeRegime"
    | "afterlifeStallVerified"
    | "isCommunityCity"
  >,
  loadedSeries?: MaybeValidatedSeries | null,
  loadError?: UnavailableContinuationArg,
): {
  hasContinuation: boolean;
  score: number | null;
  scoreText: string;
  badgeLabel: string;
  badgeCls: string;
  isValid: boolean;
  catalogMismatch: boolean;
  loadFailed: boolean;
  unavailableKind?: "error" | "missing";
  lastDay: number | null;
  targetDay: number;
} {
  const pub = resolvePublishedContinuationSummary(run, loadedSeries, loadError);
  if (pub.loadFailed) {
    return {
      hasContinuation: true,
      score: null,
      scoreText: "—",
      badgeLabel: pub.unavailableKind === "missing" ? "Missing" : "Load failed",
      badgeCls: "reg-stalled",
      isValid: false,
      catalogMismatch: false,
      loadFailed: true,
      unavailableKind: pub.unavailableKind,
      lastDay: null,
      targetDay: pub.targetDay,
    };
  }
  if (!pub.hasContinuation) {
    return {
      hasContinuation: false,
      score: null,
      scoreText: "",
      badgeLabel: "—",
      badgeCls: "reg-none",
      isValid: true,
      catalogMismatch: false,
      loadFailed: false,
      lastDay: null,
      targetDay: pub.targetDay,
    };
  }
  if (!pub.isValid) {
    return {
      hasContinuation: true,
      score: null,
      scoreText: "—",
      badgeLabel: "Invalid",
      badgeCls: "reg-stalled",
      isValid: false,
      catalogMismatch: pub.catalogMismatch,
      loadFailed: false,
      lastDay: pub.lastDay,
      targetDay: pub.targetDay,
    };
  }
  if (pub.catalogMismatch) {
    return {
      hasContinuation: true,
      score: pub.finalScore,
      scoreText: pub.finalScore != null ? formatCompact(pub.finalScore) : "—",
      badgeLabel: "Mismatch",
      badgeCls: "reg-stalled",
      isValid: true,
      catalogMismatch: true,
      loadFailed: false,
      lastDay: pub.lastDay,
      targetDay: pub.targetDay,
    };
  }
  const reg = formatRegimeBadge(pub.regime, pub.lastDay);
  return {
    hasContinuation: true,
    score: pub.finalScore,
    scoreText: pub.finalScore != null ? formatCompact(pub.finalScore) : "",
    badgeLabel: reg.label,
    badgeCls: reg.cls,
    isValid: true,
    catalogMismatch: false,
    loadFailed: false,
    lastDay: pub.lastDay,
    targetDay: pub.targetDay,
  };
}

/** Pure keyboard navigation target for the Act II slider so `Home` strictly matches `aria-valuemin` (`safeTotal`). */
export function act2SliderKeyTarget(
  key: string,
  curDay: number,
  safeTotal: number,
  maxAfterDay: number,
): { kind: "act1" | "act2"; day: number } | null {
  if (key === "ArrowRight") return { kind: "act2", day: Math.min(maxAfterDay, curDay + 1) };
  if (key === "ArrowLeft") {
    if (curDay <= safeTotal + 1) return { kind: "act1", day: safeTotal };
    return { kind: "act2", day: Math.max(safeTotal + 1, curDay - 1) };
  }
  if (key === "End") return { kind: "act2", day: maxAfterDay };
  if (key === "Home") return { kind: "act1", day: safeTotal };
  return null;
}

type MaybeValidatedSeries = Omit<AfterlifeSeries, "d399Score"> & {
  d399Score?: number | null;
  contiguous?: boolean;
  valid?: boolean;
  malformedReason?: string;
};

/** RFC 4180 CSV cell escaping (quotes and doubles internal `"` whenever needed; `alwaysQuote` for text columns). */
export function escapeCsvCell(val: string | number | null | undefined, alwaysQuote = false): string {
  const s = val == null ? "" : String(val);
  if (alwaysQuote || /[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * ONE canonical single-revision continuation resolver shared across Run Spec, Findings CSV, Findings JSON,
 * Copied Run Provenance, Figure 2 representative-run ranking, and Figure 3 Regime Map:
 *   - If a validated `loadedSeries` is provided, derives ALL fields from that one series (and flags `catalogMismatch`
 *     if catalog differed on lastDay, lastScore, regime, d100Score, earlyMeanGain, lateMeanGain, or accelRatio).
 *   - Whenever the effective regime is `incomplete` / invalid / `none`, blanks `earlyMeanGain`, `lateMeanGain`, and `accel` (`null`),
 *     and blanks `finalScore` when no valid fetched series verified the truncated endpoint (NEVER pairs stale D400 `519M` with `incomplete_day_130`!).
 */
export function resolvePublishedContinuationSummary(
  run: Pick<
    RunOption,
    | "finalScore"
    | "afterlifeLastDay"
    | "afterlifeTargetDay"
    | "afterlifeLastScore"
    | "afterlifeEarlyGain"
    | "afterlifeLateGain"
    | "afterlifeAccel"
    | "afterlifeRegime"
    | "afterlifeStallVerified"
    | "isCommunityCity"
  >,
  loadedSeries?: MaybeValidatedSeries | null,
  loadError?: UnavailableContinuationArg,
): PublishedContinuationSummary {
  // R34/R35 (Sol P1 #1): Active continuation load failure (HTTP 500) OR catalog-advertised HTTP 404 suppresses stale catalog metrics across ALL surfaces!
  const unavailable = normalizeUnavailableContinuation(loadError);
  if (unavailable) {
    const isMissing = unavailable.kind === "missing";
    return {
      hasContinuation: true,
      lastDay: null,
      targetDay: 400,
      finalScore: null,
      earlyMeanGain: null,
      lateMeanGain: null,
      accel: null,
      regime: "incomplete",
      exportRegime: isMissing ? "missing_artifact" : "load_error",
      stallVerified: false,
      isIncomplete: true,
      isValid: false,
      catalogMismatch: false,
      verifiedBySeries: false,
      loadFailed: true,
      unavailableKind: unavailable.kind,
      loadError: unavailable.message,
    };
  }
  if (loadedSeries) {
    const targetDay = run.isCommunityCity ? (loadedSeries.targetDay || run.afterlifeTargetDay || 400) : 400;
    const isContiguous = loadedSeries.contiguous !== false;
    // R34 (Sol P1 #1): Exact ±1 rounding-unit Day 100 baseline parity (matching brand.ts & all 76 on-disk corpus runs!).
    const d100Drift = Boolean(
      run.finalScore != null &&
      run.finalScore > 0 &&
      Math.abs(loadedSeries.d100Score - run.finalScore) > 1,
    );
    const exceedsTarget = loadedSeries.lastDay > targetDay || loadedSeries.lastDay > loadedSeries.targetDay;
    const isValid = loadedSeries.valid !== false && isContiguous && !d100Drift && !exceedsTarget;
    const stallVerified = isValid && loadedSeries.stallVerified === true;
    const lastDay = loadedSeries.lastDay;
    const isIncomplete =
      !stallVerified &&
      (!isValid || loadedSeries.regime === "incomplete" || loadedSeries.lastDay < targetDay);
    const regime: AfterlifeRegime = stallVerified
      ? loadedSeries.regime === "reversal"
        ? "reversal"
        : "stalled"
      : isIncomplete
        ? "incomplete"
        : loadedSeries.regime === "stalled"
          ? "incomplete"
          : loadedSeries.regime;
    const exportRegime = regime === "incomplete" && lastDay ? `incomplete_day_${lastDay}` : regime;
    const catalogReg = effectiveRunAfterlifeRegime(run);
    const earlyDrift = Boolean(
      run.afterlifeEarlyGain != null &&
      Number.isFinite(run.afterlifeEarlyGain) &&
      Math.abs(run.afterlifeEarlyGain - loadedSeries.earlyMeanGain) >
        Math.max(10, Math.abs(loadedSeries.earlyMeanGain) * 0.02),
    );
    const lateDrift = Boolean(
      run.afterlifeLateGain != null &&
      Number.isFinite(run.afterlifeLateGain) &&
      Math.abs(run.afterlifeLateGain - loadedSeries.lateMeanGain) >
        Math.max(10, Math.abs(loadedSeries.lateMeanGain) * 0.02),
    );
    // R34 (Opus P2 #9): Match 3dp classification precision (`0.0015`, down from `0.05`).
    const accelDrift = Boolean(
      run.afterlifeAccel != null &&
      Number.isFinite(run.afterlifeAccel) &&
      (loadedSeries.accelRatio == null || Math.abs(run.afterlifeAccel - loadedSeries.accelRatio) > 0.0015),
    );
    const catalogMismatch = Boolean(
      !isValid ||
      d100Drift ||
      (run.afterlifeLastDay != null && run.afterlifeLastDay !== loadedSeries.lastDay) ||
      (run.afterlifeLastScore != null &&
        run.afterlifeLastScore > 0 &&
        Math.abs(run.afterlifeLastScore - loadedSeries.lastScore) > Math.max(10, loadedSeries.lastScore * 0.005)) ||
      (run.afterlifeRegime != null && catalogReg !== regime) ||
      earlyDrift ||
      lateDrift ||
      accelDrift,
    );
    const hasExactEndpoint = loadedSeries.points.some((p) => p.day === loadedSeries.lastDay);
    const finalScore = isValid && hasExactEndpoint ? loadedSeries.lastScore : null;
    const allowWindowMetrics = isValid && !isIncomplete && !stallVerified && regime !== "none";
    return {
      hasContinuation: lastDay > 100,
      lastDay,
      targetDay,
      finalScore,
      earlyMeanGain: allowWindowMetrics && Number.isFinite(loadedSeries.earlyMeanGain) ? loadedSeries.earlyMeanGain : null,
      lateMeanGain: allowWindowMetrics && Number.isFinite(loadedSeries.lateMeanGain) ? loadedSeries.lateMeanGain : null,
      accel:
        allowWindowMetrics && loadedSeries.accelRatio != null && Number.isFinite(loadedSeries.accelRatio)
          ? loadedSeries.accelRatio
          : null,
      regime,
      exportRegime,
      stallVerified,
      isIncomplete,
      isValid,
      catalogMismatch,
      verifiedBySeries: true,
    };
  }

  const targetDay = run.isCommunityCity
    ? (run.afterlifeTargetDay ?? run.afterlifeLastDay ?? 400)
    : Math.max(400, run.afterlifeTargetDay ?? 400);
  const hasContinuation = run.afterlifeLastDay != null && run.afterlifeLastDay > 100;
  const lastDay = hasContinuation ? run.afterlifeLastDay! : null;
  const stallVerified = hasContinuation && isVerifiedStallRun(run);
  const rawEff = effectiveRunAfterlifeRegime(run);
  const isIncomplete = hasContinuation && !stallVerified && (rawEff === "incomplete" || (lastDay ?? 0) < targetDay);
  const regime: AfterlifeRegime = !hasContinuation
    ? "none"
    : stallVerified
      ? rawEff === "reversal"
        ? "reversal"
        : "stalled"
      : isIncomplete
        ? "incomplete"
        : rawEff;
  const exportRegime = regime === "incomplete" && lastDay ? `incomplete_day_${lastDay}` : regime;

  // Without a matching fetched series, NEVER publish stale catalog D400 score or window gains for an incomplete run!
  if (!hasContinuation || isIncomplete || regime === "none") {
    return {
      hasContinuation,
      lastDay,
      targetDay,
      finalScore: null,
      earlyMeanGain: null,
      lateMeanGain: null,
      accel: null,
      regime,
      exportRegime,
      stallVerified: false,
      isIncomplete,
      isValid: !isIncomplete,
      catalogMismatch: Boolean(isIncomplete && run.afterlifeLastScore && run.afterlifeLastScore > 0),
      verifiedBySeries: false,
    };
  }

  const finalScore = run.afterlifeLastScore != null && run.afterlifeLastScore > 0 ? run.afterlifeLastScore : null;
  const allowWindowMetrics = !stallVerified;
  return {
    hasContinuation: true,
    lastDay,
    targetDay,
    finalScore,
    earlyMeanGain:
      allowWindowMetrics && run.afterlifeEarlyGain !== undefined && Number.isFinite(run.afterlifeEarlyGain)
        ? run.afterlifeEarlyGain
        : null,
    lateMeanGain:
      allowWindowMetrics && run.afterlifeLateGain !== undefined && Number.isFinite(run.afterlifeLateGain)
        ? run.afterlifeLateGain
        : null,
    accel:
      allowWindowMetrics && run.afterlifeAccel != null && Number.isFinite(run.afterlifeAccel)
        ? run.afterlifeAccel
        : null,
    regime,
    exportRegime,
    stallVerified,
    isIncomplete: false,
    isValid: true,
    catalogMismatch: false,
    verifiedBySeries: false,
  };
}

/** Derive publication-safe exclusion reason strictly from `resolvePublishedContinuationSummary` (NEVER blank on incomplete/mismatch/load_error!). */
export function computePublicationExclusionReason(
  r: Pick<
    RunOption,
    | "finalScore"
    | "afterlifeLastDay"
    | "afterlifeLastScore"
    | "afterlifeEarlyGain"
    | "afterlifeLateGain"
    | "afterlifeAccel"
    | "afterlifeRegime"
    | "afterlifeStallVerified"
  >,
  loadedSeries?: MaybeValidatedSeries | null,
  loadError?: UnavailableContinuationArg,
): string {
  const pub = resolvePublishedContinuationSummary(r, loadedSeries, loadError);
  if (pub.loadFailed) return pub.unavailableKind === "missing" ? "missing_artifact" : "load_error";
  if (!pub.hasContinuation) return "no_afterlife_continuation";
  if (pub.stallVerified || pub.regime === "stalled") return `early_stop_day_${pub.lastDay ?? ""}`;
  if (pub.regime === "incomplete" || pub.isIncomplete || !pub.isValid) {
    return pub.exportRegime.startsWith("incomplete")
      ? pub.exportRegime
      : pub.lastDay
        ? `incomplete_day_${pub.lastDay}`
        : "incomplete_continuation";
  }
  if (pub.catalogMismatch) return "catalog_mismatch";
  if (pub.regime === "undefined") return "non_positive_early_mean_gain";
  return "";
}

/** Compute Figure 3 Autonomous Machine Regime Map strictly from `resolvePublishedContinuationSummary` (moves mismatched/incomplete/failed/missing runs to strip!). */
export function computeFig3RegimeData(
  cohortWithAfterlife: readonly EnrichedRunOption[],
  loadedSeriesMap?: ReadonlyMap<string, MaybeValidatedSeries>,
  failedAfterlifeMap?: ReadonlyMap<string, string | UnavailableContinuationInfo>,
): {
  plotted: Array<{ run: EnrichedRunOption; perAgent: number; accel: number; regime: AfterlifeRegime }>;
  excluded: Array<{ run: EnrichedRunOption; perAgent: number; regime: AfterlifeRegime; reason: string; badge: string }>;
  labCounts: Map<ModelLabId, number>;
} {
  const plotted: Array<{ run: EnrichedRunOption; perAgent: number; accel: number; regime: AfterlifeRegime }> = [];
  const excluded: Array<{ run: EnrichedRunOption; perAgent: number; regime: AfterlifeRegime; reason: string; badge: string }> = [];
  const labCounts = new Map<ModelLabId, number>();
  for (const r of cohortWithAfterlife) {
    if (!r.agents || r.agents <= 0 || r.finalScore <= 0) continue;
    labCounts.set(r.labId, (labCounts.get(r.labId) ?? 0) + 1);
    const perAgent = r.finalScore / r.agents;
    const pub = resolvePublishedContinuationSummary(r, loadedSeriesMap?.get(r.name), failedAfterlifeMap?.get(r.name));
    if (pub.loadFailed) {
      const isMissing = pub.unavailableKind === "missing";
      excluded.push({
        run: r,
        perAgent,
        regime: "incomplete",
        reason: pub.loadError || (isMissing ? "Continuation artifact missing (HTTP 404)" : "Continuation load failed"),
        badge: isMissing ? "Missing (404)" : "Load failed",
      });
    } else if (pub.stallVerified || pub.regime === "stalled") {
      const isDecliningStop = pub.regime === "reversal";
      excluded.push({
        run: r,
        perAgent,
        regime: isDecliningStop ? "reversal" : "stalled",
        reason: isDecliningStop
          ? `10 consecutive declining days — stopped at D${pub.lastDay ?? "?"}`
          : `10 consecutive days <0.1%/day — stopped at D${pub.lastDay ?? "?"}`,
        badge: isDecliningStop ? `Reversal D${pub.lastDay ?? "?"}` : `Stalled D${pub.lastDay ?? "?"}`,
      });
    } else if (!pub.isValid || pub.isIncomplete || pub.regime === "incomplete") {
      excluded.push({
        run: r,
        perAgent,
        regime: "incomplete",
        reason: `Incomplete or invalid continuation (ended D${pub.lastDay ?? "?"})`,
        badge: `Incomplete · Last recorded D${pub.lastDay ?? "?"}`,
      });
    } else if (pub.catalogMismatch) {
      excluded.push({
        run: r,
        perAgent,
        regime: "incomplete",
        reason: `Catalog metadata conflicts with fetched continuation series`,
        badge: `Mismatch · D${pub.lastDay ?? "?"}`,
      });
    } else if (pub.regime === "reversal") {
      excluded.push({
        run: r,
        perAgent,
        regime: "reversal",
        reason: `Late 30d mean gain ≤ 0 after positive early growth`,
        badge: "Reversal (late 30d gain ≤ 0)",
      });
    } else if (pub.regime === "undefined" || pub.accel == null || !Number.isFinite(pub.accel) || pub.accel <= 0) {
      excluded.push({
        run: r,
        perAgent,
        regime: "undefined",
        reason: `Early 30d mean gain ≤ 0 — ratio undefined`,
        badge: "Undefined (early 30d gain ≤ 0)",
      });
    } else {
      plotted.push({ run: r, perAgent, accel: pub.accel, regime: pub.regime });
    }
  }
  return { plotted, excluded, labCounts };
}

/** Live cohort sensitivity check comparing primary `[0.9×, 1.5×]` vs symmetric log-band `[0.80×, 1.25×]`. */
export function computeRegimeSensitivity(
  cohortWithAfterlife: readonly EnrichedRunOption[],
  loadedSeriesMap?: ReadonlyMap<string, MaybeValidatedSeries>,
  failedAfterlifeMap?: ReadonlyMap<string, string | UnavailableContinuationInfo>,
): {
  total: number;
  primary: { accelerating: number; nearLinear: number; decelerating: number };
  symmetric: { accelerating: number; nearLinear: number; decelerating: number };
  flagshipAccel: number | null;
} {
  const fig3 = computeFig3RegimeData(cohortWithAfterlife, loadedSeriesMap, failedAfterlifeMap);
  const primary = { accelerating: 0, nearLinear: 0, decelerating: 0 };
  const symmetric = { accelerating: 0, nearLinear: 0, decelerating: 0 };
  let flagshipAccel: number | null = null;
  for (const pt of fig3.plotted) {
    // R32 (Sol P1 #3): Match 3dp rounding precision with `classifyAfterlifeSeries` so `1.5004× -> 1.500×` classifies identically!
    const a = Math.round(pt.accel * 1000) / 1000;
    if (a > 1.5) primary.accelerating++;
    else if (a >= 0.9) primary.nearLinear++;
    else primary.decelerating++;

    if (a > 1.25) symmetric.accelerating++;
    else if (a >= 0.8) symmetric.nearLinear++;
    else symmetric.decelerating++;

    if (pt.run.name === "astra-castle-n20-01") flagshipAccel = a;
  }
  return { total: fig3.plotted.length, primary, symmetric, flagshipAccel };
}

/** Single-revision Dock Machine Chip badge resolver (NEVER prints stale catalog `519M` when fetched series disagrees or fails validation!). */
export function formatDockMachineChipBadge(
  run: Pick<
    RunOption,
    | "finalScore"
    | "afterlifeLastDay"
    | "afterlifeTargetDay"
    | "afterlifeLastScore"
    | "afterlifeEarlyGain"
    | "afterlifeLateGain"
    | "afterlifeAccel"
    | "afterlifeRegime"
    | "afterlifeStallVerified"
    | "isCommunityCity"
  >,
  loadedSeries?: MaybeValidatedSeries | null,
): { text: string; cls: string; lastDay: number | null; targetDay: number; isValid: boolean; stallVerified: boolean; isIncomplete: boolean } {
  const pub = resolvePublishedContinuationSummary(run, loadedSeries);
  if (!pub.isValid) {
    return { text: "Invalid", cls: "reg-stalled", lastDay: pub.lastDay, targetDay: pub.targetDay, isValid: false, stallVerified: false, isIncomplete: pub.isIncomplete };
  }
  if (pub.stallVerified) {
    const lbl = pub.regime === "reversal" ? "Reversal" : "Stalled";
    return { text: `${lbl} D${pub.lastDay ?? "?"}`, cls: "reg-stalled", lastDay: pub.lastDay, targetDay: pub.targetDay, isValid: true, stallVerified: true, isIncomplete: false };
  }
  if (pub.isIncomplete) {
    return { text: `Inc. D${pub.lastDay ?? "?"}`, cls: "reg-undef", lastDay: pub.lastDay, targetDay: pub.targetDay, isValid: true, stallVerified: false, isIncomplete: true };
  }
  if (pub.catalogMismatch) {
    const scoreTxt = pub.finalScore != null ? formatCompact(pub.finalScore) : "—";
    return { text: `${scoreTxt} · Mismatch`, cls: "reg-stalled", lastDay: pub.lastDay, targetDay: pub.targetDay, isValid: true, stallVerified: false, isIncomplete: false };
  }
  const regBadge = formatRegimeBadge(pub.regime, pub.lastDay);
  return {
    text: pub.finalScore != null ? formatCompact(pub.finalScore) : regBadge.label,
    cls: regBadge.cls,
    lastDay: pub.lastDay,
    targetDay: pub.targetDay,
    isValid: true,
    stallVerified: false,
    isIncomplete: false,
  };
}

/** Select representative runs for Figure 2 strictly from validated, non-conflicting continuations (NEVER plots catalogMismatch, invalid, or load-failed runs!). */
export function selectFig2RepresentativeRuns(
  cohortWithAfterlife: readonly EnrichedRunOption[],
  loadedSeriesMap?: ReadonlyMap<string, MaybeValidatedSeries>,
  failedAfterlifeMap?: ReadonlyMap<string, string | UnavailableContinuationInfo>,
): EnrichedRunOption[] {
  const picked = new Map<string, EnrichedRunOption>();
  const sorted = [...cohortWithAfterlife].sort((a, b) => {
    const pa = resolvePublishedContinuationSummary(a, loadedSeriesMap?.get(a.name), failedAfterlifeMap?.get(a.name));
    const pb = resolvePublishedContinuationSummary(b, loadedSeriesMap?.get(b.name), failedAfterlifeMap?.get(b.name));
    const completeA = !pa.loadFailed && !pa.isIncomplete && pa.isValid && !pa.catalogMismatch && pa.finalScore != null ? 1 : 0;
    const completeB = !pb.loadFailed && !pb.isIncomplete && pb.isValid && !pb.catalogMismatch && pb.finalScore != null ? 1 : 0;
    if (completeB !== completeA) return completeB - completeA;
    const scoreA = pa.finalScore ?? a.finalScore;
    const scoreB = pb.finalScore ?? b.finalScore;
    return scoreB - scoreA;
  });
  for (const r of sorted) {
    const pub = resolvePublishedContinuationSummary(r, loadedSeriesMap?.get(r.name), failedAfterlifeMap?.get(r.name));
    if (pub.loadFailed || !pub.isValid || pub.catalogMismatch || (!pub.stallVerified && pub.isIncomplete)) continue;
    if (!picked.has(`top:${r.modelName}`)) picked.set(`top:${r.modelName}`, r);
  }
  for (const r of cohortWithAfterlife) {
    const pub = resolvePublishedContinuationSummary(r, loadedSeriesMap?.get(r.name), failedAfterlifeMap?.get(r.name));
    if (!pub.loadFailed && pub.stallVerified && pub.isValid && !pub.catalogMismatch) {
      if (![...picked.values()].some((p) => p.id === r.id)) {
        picked.set(`stalled:${r.id}`, r);
      }
    }
  }
  return [...picked.values()];
}

/** Build one RFC 4180 escaped CSV row for Findings export strictly honoring single-revision continuation integrity, load failures & verified-stall rule. */
export function buildFindingsCsvRow(
  r: EnrichedRunOption,
  exclusionReason?: string,
  loadedSeries?: MaybeValidatedSeries | null,
  loadError?: UnavailableContinuationArg,
): string {
  const pub = resolvePublishedContinuationSummary(r, loadedSeries, loadError);
  const resolvedExclusion =
    exclusionReason !== undefined && exclusionReason !== ""
      ? exclusionReason
      : computePublicationExclusionReason(r, loadedSeries, loadError);
  return [
    escapeCsvCell(r.name),
    escapeCsvCell(r.labName, true),
    escapeCsvCell(r.modelName, true),
    escapeCsvCell(r.rawModel, true),
    escapeCsvCell(r.pinStatus ?? "unpinned"),
    escapeCsvCell(r.rulesSha ?? ""),
    r.agents ?? "",
    escapeCsvCell(r.seed ?? ""),
    r.days,
    Math.round(r.finalScore),
    r.agents ? Math.round(r.finalScore / r.agents) : "",
    pub.lastDay ?? "",
    pub.finalScore != null ? Math.round(pub.finalScore) : "",
    pub.earlyMeanGain != null ? pub.earlyMeanGain.toFixed(2) : "",
    pub.lateMeanGain != null ? pub.lateMeanGain.toFixed(2) : "",
    pub.accel != null ? pub.accel.toFixed(4) : "",
    escapeCsvCell(pub.exportRegime),
    pub.stallVerified ? "true" : "false",
    escapeCsvCell(resolvedExclusion),
  ].join(",");
}

/** Build one JSON run record for Findings export strictly honoring single-revision continuation integrity, load failures & verified-stall rule. */
export function buildFindingsJsonRecord(
  r: EnrichedRunOption,
  exclusionReason?: string,
  loadedSeries?: MaybeValidatedSeries | null,
  loadError?: UnavailableContinuationArg,
) {
  const pub = resolvePublishedContinuationSummary(r, loadedSeries, loadError);
  const resolvedExclusion =
    exclusionReason !== undefined && exclusionReason !== ""
      ? exclusionReason
      : computePublicationExclusionReason(r, loadedSeries, loadError);
  return {
    runName: r.name,
    lab: r.labName,
    model: r.modelName,
    rawModel: r.rawModel,
    pinStatus: r.pinStatus ?? "unpinned",
    rulesSha256: r.rulesSha ?? null,
    agents: r.agents ?? null,
    seed: r.seed ?? null,
    day100Score: r.finalScore,
    perAgentScore: r.agents ? r.finalScore / r.agents : null,
    afterlifeLastDay: pub.lastDay,
    afterlifeLastScore: pub.finalScore,
    afterlifeEarlyGain: pub.earlyMeanGain,
    afterlifeLateGain: pub.lateMeanGain,
    afterlifeAccel: pub.accel,
    afterlifeRegime: pub.exportRegime,
    afterlifeStallVerified: pub.stallVerified,
    afterlife_stall_verified: pub.stallVerified,
    catalogMismatch: pub.catalogMismatch,
    exclusionReason: resolvedExclusion || null,
  };
}

/** Format truthful board-post observation/publication date label (NEVER claims "Updated Day 100" for retained historical posts!). */
export function formatBoardPostDateLabel(post: Pick<AgentBoardPost, "day" | "updatedToday">): string {
  return post.updatedToday ? `Published Day ${post.day}` : `Active on Day ${post.day}`;
}

/** Build full plain-text run provenance summary for one-click research copy. */
export function buildFullProvenanceText(opts: {
  runName: string;
  title: string;
  labName: string;
  rawModel: string;
  agents: number;
  days: number;
  seed?: string;
  pinStatus?: string;
  pinId?: string;
  rulesSha?: string;
  fingerprint?: string;
  day: number;
  score: number;
  /** Authoritative Day 100 baseline score (used to verify continuation baseline even when copying provenance from an earlier Act I day like Day 68!). */
  day100Score?: number;
  afterlifeLastDay?: number | null;
  afterlifeLastScore?: number;
  afterlifeRegime?: AfterlifeRegime;
  afterlifeStallVerified?: boolean;
  afterlifeSeries?: MaybeValidatedSeries | null;
  afterlifeUnavailable?: UnavailableContinuationArg;
  url?: string;
}): string {
  // R34/R35 (Opus P2 #1 + Sol P2 #1): NEVER fall back to a mid-run Act I score (e.g. Day 68 `614k`) as the Day 100 baseline!
  const authD100Score = resolveAuthoritativeDay100Score(opts.day100Score, opts.day, opts.days, opts.score);
  const baselineUnverified = authD100Score === undefined;
  const pub = resolvePublishedContinuationSummary(
    {
      finalScore: authD100Score,
      afterlifeLastDay: opts.afterlifeLastDay,
      afterlifeLastScore: opts.afterlifeLastScore,
      afterlifeRegime: opts.afterlifeRegime,
      afterlifeStallVerified: opts.afterlifeStallVerified,
    },
    opts.afterlifeSeries,
    opts.afterlifeUnavailable,
  );
  const mismatchTag = pub.catalogMismatch ? " · Catalog Mismatch" : "";
  const unverifiedNote = baselineUnverified && opts.afterlifeSeries ? " (Day 100 baseline unverified — catalog unavailable)" : "";
  const afterlifeLine = pub.loadFailed
    ? pub.unavailableKind === "missing"
      ? `Afterlife: Missing (HTTP 404 — endpoint withheld)`
      : `Afterlife: Unavailable (Load failed — endpoint withheld)`
    : pub.hasContinuation
      ? pub.isIncomplete && pub.finalScore == null
        ? `Afterlife: Incomplete · Last recorded D${pub.lastDay ?? "?"} (D${pub.targetDay} metrics withheld)${mismatchTag}${unverifiedNote}`
        : !pub.isValid
          ? `Afterlife: Invalid (${formatValidationReason(opts.afterlifeSeries?.malformedReason)}) (D${pub.targetDay} metrics withheld)${mismatchTag}${unverifiedNote}`
          : pub.finalScore != null
            ? `Afterlife D${pub.lastDay ?? pub.targetDay}: ${Math.round(pub.finalScore).toLocaleString("en-US")} (${formatRegimeBadge(pub.regime, pub.lastDay).label})${mismatchTag}${unverifiedNote}`
            : null
      : null;
  const protoSuffix = formatProtocolContinuationSuffix(pub, "->");
  return [
    `Project ERiDU v11 — Run Provenance`,
    `Run ID: ${opts.runName} (${opts.title})`,
    `Lab / Model: ${opts.labName} · ${opts.rawModel}`,
    `Model Pin: ${opts.pinStatus === "verified" ? `Verified (${opts.pinId ?? "pinned"})` : "Unpinned (live alias — provider returned no immutable digest)"}`,
    `Protocol: ${opts.agents} agents · ${opts.days}d Swarm${protoSuffix ? `${protoSuffix} (0 LLM calls)` : ""}`,
    `Seed: ${opts.seed ?? "default"}`,
    ...(opts.rulesSha ? [`Rules SHA-256: ${opts.rulesSha}`] : []),
    ...(opts.fingerprint ? [`Fingerprint: ${opts.fingerprint}`] : []),
    `Observed Day ${opts.day} Score: ${Math.round(opts.score).toLocaleString("en-US")}`,
    ...(afterlifeLine ? [afterlifeLine] : []),
    ...(opts.url ? [`URL: ${opts.url}`] : []),
  ].join("\n");
}

/** Build a canonical shareable deep-link URL preserving city/run, era/act, day, view/lens, panel, seat/agent, zoom, split & Sumer-Steampunk craft params. */
export function buildDeepLinkUrl(
  baseOriginPath: string,
  params: {
    run: string;
    city?: string | null;
    era?: ObservatoryEra;
    act?: 1 | 2;
    day?: number;
    view?: InfoView;
    lens?: InfoView;
    panel?: ObservatoryPanel;
    agent?: string | null;
    seat?: string | null;
    zoom?: ZoomTier | "skyline";
    split?: boolean;
    style?: ArchitecturalStyleId;
    road?: RoadAppearanceId;
    lvl?: number | null;
    rival?: string | null;
    prod?: boolean;
    keepPrototype?: boolean;
  },
): string {
  const sp = new URLSearchParams();
  if (params.keepPrototype) sp.set("prototype", "1");
  const cleanCity = (params.city ?? "").trim();
  const isCityMode = Boolean(cleanCity);
  if (isCityMode) {
    sp.set("city", cleanCity);
  } else if (params.run && params.run !== "auto") {
    sp.set("run", params.run);
  }
  const effectiveAct: 1 | 2 = params.act ?? (params.era === "machine" ? 2 : 1);
  if (isCityMode) {
    if (params.day && params.day > 0) sp.set("day", String(params.day));
    if (effectiveAct === 2) sp.set("act", "2");
  } else {
    if (effectiveAct === 2) sp.set("era", "machine");
    if (params.day && params.day > 0) sp.set("day", String(params.day));
  }
  const lens = params.lens ?? params.view;
  if (lens && lens !== "city") sp.set(isCityMode ? "view" : "lens", lens);
  if (params.panel && params.panel !== "none") sp.set("panel", params.panel);
  const targetSeat = params.seat ?? params.agent;
  if (targetSeat) sp.set(isCityMode ? "seat" : "agent", targetSeat);
  if (params.zoom && params.zoom !== "district") sp.set("zoom", params.zoom);
  if (params.split) sp.set("split", "1");
  if (params.style && params.style !== DEFAULT_ARCHITECTURAL_STYLE) sp.set("style", params.style);
  if (params.road && params.road !== DEFAULT_ROAD_APPEARANCE) sp.set("road", params.road);
  if (params.lvl != null && Number.isFinite(params.lvl)) {
    const clamped = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(params.lvl)));
    sp.set("lvl", String(clamped));
  }
  if (params.prod) sp.set("prod", "1");
  const cleanRival = (params.rival ?? "").trim();
  if (cleanRival) sp.set("rival", cleanRival);
  const qs = sp.toString();
  return qs ? `${baseOriginPath}?${qs}` : baseOriginPath;
}

/** Parse canonical panel, Act II era, Production Stage & Rival Comparison overrides from URL query. */
export function initialPanelAndEraFromSearch(search: string): {
  panel: ObservatoryPanel;
  era: ObservatoryEra;
  machineDay: number | null;
  skylineZoom?: boolean;
  productionOpen?: boolean;
  rivalParam?: string;
} {
  const p = new URLSearchParams(search);
  const rawPanel = (p.get("panel") ?? "").trim().toLowerCase();
  const rawView = (p.get("view") ?? "").trim().toLowerCase();
  let panel: ObservatoryPanel = "none";
  if (rawPanel === "findings" || rawPanel === "economy" || rawPanel === "archive") {
    panel = rawPanel;
  } else if (rawView === "findings" || rawView === "economy" || rawView === "archive") {
    panel = rawView;
  }
  const rawEra = (p.get("era") ?? "").trim().toLowerCase();
  const rawAct = (p.get("act") ?? "").trim();
  const hasCity = Boolean(p.get("city"));
  const rawDay = p.get("day");
  const dayNum = rawDay !== null && Number.isFinite(Number(rawDay)) ? Math.floor(Number(rawDay)) : null;
  const era: ObservatoryEra =
    rawEra === "machine" || rawAct === "2" || (!hasCity && rawAct !== "1" && rawEra !== "swarm" && dayNum !== null && dayNum > 100)
      ? "machine"
      : "swarm";
  const machineDay = era === "machine" ? Math.max(101, dayNum ?? 250) : null;
  const skylineZoom = (p.get("zoom") ?? "").trim().toLowerCase() === "skyline";
  const rawProd = (p.get("prod") ?? "").trim().toLowerCase();
  const productionOpen = rawProd === "1" || rawProd === "true";
  const rivalParam = (p.get("rival") ?? "").trim();
  return {
    panel,
    era,
    machineDay,
    ...(skylineZoom ? { skylineZoom: true } : {}),
    ...(productionOpen ? { productionOpen: true } : {}),
    ...(rivalParam ? { rivalParam } : {}),
  };
}

/** Human compass direction from axial hex coordinates (e.g. (-1, 0) -> "W District · (-1, 0)"). */
export function formatDistrictCompass(q: number, r: number): string {
  if (q === 0 && r === 0) return "Central Plaza · (0, 0)";
  const x = q + r * 0.5;
  const y = r * 0.866;
  const angle = Math.atan2(y, x);
  const dirs = ["E", "SE", "S", "SW", "W", "NW", "N", "NE"] as const;
  const idx = ((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8;
  return `${dirs[idx]} District · (${q}, ${r})`;
}

/** Translate a compiled policy record into a crisp, strictly faithful plain-English summary (no invented conditions). */
export function plainEnglishPolicySummary(policy: PolicyRecord): string {
  const realActs = cleanPolicyActions(policy.actions);
  const verbs = new Set(realActs.map((a) => a.verb.toLowerCase()));
  const rawDo = (policy.doText ?? "").trim();
  const rawWhen = (policy.whenText ?? "").trim();
  const rawLower = `${rawDo} ${rawWhen}`.toLowerCase();
  const goods = [...new Set(realActs.map((a) => a.good).filter((g): g is string => !!g))];
  const roles = [...new Set(realActs.map((a) => a.targetRole).filter((r): r is BuildingRole => !!r))];
  const goodTxt = goods.slice(0, 2).join(" & ");
  const roleTxt = roles.slice(0, 2).join(" & ");
  const nameNice = humanizePolicyName(policy.name);

  if (verbs.has("priority") || /\bpriority\b/.test(rawLower)) {
    return roleTxt ? `Prioritizes staffing for ${roleTxt}` : `Prioritizes staffing order across district buildings`;
  }
  if (verbs.has("list") || /\blist\s+[a-z]+\s+at\b/.test(rawLower)) {
    const listedGood = goodTxt || (/\blist\s+([a-z]+)/.exec(rawLower)?.[1] ?? "goods");
    const priceMatch = /\bat\s+(\d+(?:\.\d+)?)/.exec(rawLower);
    const fmtCoin = (s: string) => {
      const n = Number(s);
      return Number.isFinite(n) ? n.toLocaleString("en-US") : s;
    };
    return priceMatch
      ? `Lists ${listedGood} on the market at ${fmtCoin(priceMatch[1]!)} coin`
      : `Lists ${listedGood} on the market`;
  }
  if (verbs.has("deliver") || verbs.has("fill")) {
    // Extract exact monument/order target + goods + concise condition so Finish Great House vs Finish Watchtower are NEVER generic duplicates!
    const textGoods = [...`${rawDo} ${nameNice}`.toLowerCase().matchAll(/\b(grain|bread|bricks?|clay|timber|wood|furniture|flax|cloth|wine|coin)\b/g)]
      .map((m) => m[1]!)
      .filter((v, i, arr) => arr.indexOf(v) === i);
    const deliverGoodTxt = goodTxt || textGoods.slice(0, 2).join(" & ") || "materials";
    const monRx = /\b(great[\s_-]+house|watchtower|grand[\s_-]+market|granary|lighthouse|library|cathedral|monument|aqueduct|basilica|bridge|harbor|castle[\s_-]+l?\d+)\b/i;
    const monMatch = monRx.exec(rawDo) ?? monRx.exec(nameNice) ?? monRx.exec(rawWhen);
    const monLabel = monMatch ? humanizePolicyName(monMatch[1]!) : null;
    const orderMatch = /\border\s*#?(\d+|[a-z0-9_-]+)/i.exec(rawDo) ?? /\b(o\d+)\b/i.exec(rawDo);
    const targetPhrase = monLabel
      ? `to finish ${monLabel}`
      : orderMatch
        ? `for Castle order ${orderMatch[1]}`
        : "to the Castle";
    const cleanCond = rawWhen
      ? humanizeIdentifier(rawWhen)
          .replace(/\b(\d{4,})\s+coin\b/gi, (_, num: string) => `${Number(num).toLocaleString("en-US")} coin`)
          .replace(/\s+/g, " ")
          .trim()
      : "";
    const condSuffix = !cleanCond || /^always$/i.test(cleanCond)
      ? ""
      : ` (when ${cleanCond.length > 42 ? `${cleanCond.slice(0, 39)}…` : cleanCond})`;
    return `Delivers ${deliverGoodTxt} ${targetPhrase}${condSuffix}`;
  }
  if (verbs.has("sell")) {
    return `Exports ${goodTxt || "goods"} through Harbor traders`;
  }
  if (verbs.has("take") && !verbs.has("give")) {
    return `Sources ${goodTxt || "inputs"} from market or neighbor`;
  }
  if (verbs.has("give") || verbs.has("take")) {
    const peers = [...new Set(realActs.map((a) => a.targetSeat).filter((s): s is string => !!s && s !== "castle" && s !== "harbor" && s !== policy.seat))];
    const peerTxt = peers.length ? ` with ${peers.slice(0, 2).map(agentName).join(", ")}` : "";
    return `Transfers ${goodTxt || "supplies"}${peerTxt}`;
  }
  if (verbs.has("build") || verbs.has("upgrade")) {
    const actionLabel = verbs.has("build") && verbs.has("upgrade") ? "Builds & upgrades" : verbs.has("upgrade") ? "Upgrades" : "Builds";
    // Differentiate exact target structure (e.g. Finish Great House vs Finish Watchtower) cleanly!
    const specificTarget = roleTxt
      || (/\b(great house|watchtower|guild hall|clay pit|flax field|bakery|weavery|joinery|winery|woodlot|kiln|farm|house)\b/i.exec(`${rawDo} ${nameNice}`)?.[1]?.toLowerCase() ?? "");
    return `${actionLabel} ${specificTarget || "district structures"}`;
  }
  if (policy.outwardBroadcasts.length > 0) {
    return `Broadcasts status update to neighboring districts`;
  }
  if (verbs.has("sleep") || verbs.has("wake")) {
    return `Manages agent sleep/wake schedule`;
  }
  const cleanDo = humanizeIdentifier(rawDo || rawWhen || nameNice || "Automated district rule");
  return cleanDo.length > 96 ? `${cleanDo.slice(0, 93)}…` : cleanDo;
}

const RULER_PORTRAIT_SRC = {
  sovereign: resolvePublicUrl("/brand/rulers/sovereign.png"),
  merchant: resolvePublicUrl("/brand/rulers/merchant.png"),
  vintner: resolvePublicUrl("/brand/rulers/vintner.png"),
  artisan: resolvePublicUrl("/brand/rulers/artisan.png"),
  weaver: resolvePublicUrl("/brand/rulers/weaver.png"),
  mason: resolvePublicUrl("/brand/rulers/mason.png"),
} as const;

/** Map an agent's dominant industry/archetype to its distinct painterly Guildmaster portrait (all 6 portraits). */
export function rulerPortraitForAgent(
  agent: Pick<AgentDistrictData, "archetype" | "specialization" | "rankTitle" | "roles" | "guildHallCount" | "totalBuildings">,
): { src: string; roleLabel: string } {
  const probe = `${agent.archetype ?? ""} ${agent.specialization ?? ""} ${agent.rankTitle ?? ""}`.toLowerCase();
  if (probe.includes("vintner") || probe.includes("wine")) {
    return { src: RULER_PORTRAIT_SRC.vintner, roleLabel: "Master Vintner" };
  }
  if (probe.includes("weaver") || probe.includes("cloth") || probe.includes("flax") || probe.includes("textile")) {
    return { src: RULER_PORTRAIT_SRC.weaver, roleLabel: "Silk Guildmistress" };
  }
  if (probe.includes("mason") || probe.includes("brick") || probe.includes("kiln") || probe.includes("clay") || probe.includes("quarry")) {
    return { src: RULER_PORTRAIT_SRC.mason, roleLabel: "Master Mason" };
  }
  if (probe.includes("baker") || probe.includes("grain") || probe.includes("farm") || probe.includes("merchant") || probe.includes("trade")) {
    return { src: RULER_PORTRAIT_SRC.merchant, roleLabel: "Grain & Trade Steward" };
  }
  if (probe.includes("joiner") || probe.includes("timber") || probe.includes("wood") || probe.includes("furniture")) {
    return { src: RULER_PORTRAIT_SRC.artisan, roleLabel: "Master Joiner" };
  }
  if (probe.includes("sovereign") || probe.includes("grand guildmaster") || agent.totalBuildings >= 1000) {
    return { src: RULER_PORTRAIT_SRC.sovereign, roleLabel: "Sovereign Guildmaster" };
  }
  return { src: RULER_PORTRAIT_SRC.artisan, roleLabel: "Master Artisan" };
}

/** Accessible Modal Focus Trap + Focus Return hook (traps Tab/Shift+Tab, handles Escape, restores opener focus on close). */
function useModalFocusTrap(
  containerRef: { current: HTMLElement | null },
  active: boolean,
  onClose?: () => void,
) {
  useEffect(() => {
    if (!active) return;
    const prevFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const root = containerRef.current;
    const getFocusable = (): HTMLElement[] => {
      if (!root) return [];
      const sel = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
      return Array.from(root.querySelectorAll<HTMLElement>(sel)).filter((el) => el.offsetParent !== null);
    };
    // Move focus into dialog cleanly if focus isn't already inside
    if (root && !root.contains(document.activeElement)) {
      const first = getFocusable()[0];
      if (first) first.focus();
      else root.focus();
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && onClose) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== "Tab" || !root) return;
      const items = getFocusable();
      if (items.length === 0) {
        e.preventDefault();
        root.focus();
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey) {
        if (document.activeElement === first || !root.contains(document.activeElement)) {
          e.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last || !root.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      if (prevFocused && prevFocused.isConnected) {
        prevFocused.focus();
      }
    };
  }, [active, containerRef, onClose]);
}

export type LeaderboardSortKey = "wealth" | "buildings" | "coin" | "workers" | "policies";

export interface RankedAgentRow {
  rank: number;
  agent: AgentDistrictData;
  value: number;
  barPct: number;
  sharePct: number;
}

export interface GoodsAmount {
  good: string;
  qty: number;
  color: string;
}

export interface CityEconomySummary {
  score: number;
  totalWealth: number;
  totalCoin: number;
  totalWorkers: number;
  totalBuildings: number;
  castleLevel: number;
  monumentsBuiltCount: number;
  policyAutomationPct: number;
  stockpiles: GoodsAmount[];
  tradeGoodsToday: GoodsAmount[];
  totalGoodsMovedToday: number;
}

export interface TimelineDayPoint {
  day: number;
  score: number;
  wealth: number;
  buildingsValue: number;
  workers: number;
  policies: number;
  ordersSettled: number;
  refusals: number;
  milestone?: boolean;
}

const ERIDU_GOODS_ORDER = [
  "bread",
  "wine",
  "cloth",
  "furniture",
  "bricks",
  "timber",
  "grain",
  "clay",
  "flax",
] as const;

export interface PieSlice {
  label: string;
  value: number;
  color: string;
}

export interface ZoneSummary {
  zone: RoleZone;
  label: string;
  color: string;
  count: number;
  avgLevel: number;
  maxCap: number;
}

export interface StatSeries {
  id: string;
  label: string;
  color: string;
  values: number[];
}

export interface RunHistoryData {
  days: number[];
  series: StatSeries[];
}

export function zoomTierLabel(zoom: ZoomTier): string {
  return ZOOMS.find((z) => z.id === zoom)?.lodLabel ?? "District";
}

const NON_ACTION_VERBS = new Set(["let", "if", "for", "while", "return", "var", "not", "and", "or", "const", "set_var"]);

/** Filter out AST expression/control-flow operators so only real physical/economic actions appear in Policy Circuit UI. */
export function cleanPolicyActions(actions: PolicyRecord["actions"]): PolicyRecord["actions"] {
  return actions.filter((a) => {
    const v = a.verb.trim().toLowerCase();
    if (!v || /^[+\-*/%<>=!&|?:()]+$/.test(v) || NON_ACTION_VERBS.has(v)) return false;
    return true;
  });
}

/** Pure helper summarizing a policy's Inward / Outward / Action circuit footprint for 1-second scanning. */
export function policyCircuitBadges(policy: PolicyRecord): {
  inCount: number;
  crossIn: boolean;
  outCount: number;
  crossOut: boolean;
  actCount: number;
  crossAct: boolean;
} {
  const realActions = cleanPolicyActions(policy.actions);
  const inCount = policy.inwardSignals.length;
  const crossIn = policy.inwardSignals.some((s) => s.ownerSeat !== policy.seat);
  const outCount = policy.outwardBroadcasts.length;
  const crossOut = policy.outwardBroadcasts.some((b) => b.targetSeats.some((t) => t !== policy.seat));
  const actCount = realActions.length;
  const crossAct = realActions.some((a) => !!a.targetSeat && a.targetSeat !== policy.seat);
  return { inCount, crossIn, outCount, crossOut, actCount, crossAct };
}

/** Filter an agent's ordered policies by the Cities: Skylines policy drawer tab. */
export function filterPoliciesByTab(policies: readonly PolicyRecord[], tab: PolicyFilterTab): PolicyRecord[] {
  if (tab === "all") return [...policies];
  if (tab === "active") return policies.filter((p) => p.firedToday > 0 || p.outcomeToday === "applied" || p.outcomeToday === "partial");
  if (tab === "refused") return policies.filter((p) => p.refusedToday > 0 || p.outcomeToday === "refused");
  if (tab === "imported") return policies.filter((p) => !!p.importRef);
  return policies.filter((p) => {
    const cb = policyCircuitBadges(p);
    return cb.crossIn || cb.crossOut || cb.crossAct;
  });
}

const ROLE_MATCH_PATTERN: Record<BuildingRole, RegExp> = {
  house: /(?<![a-z0-9])houses?(?![a-z0-9])/i,
  "great house": /(?<![a-z0-9])great[\s_-]+houses?(?![a-z0-9])/i,
  farm: /(?<![a-z0-9])farms?(?![a-z0-9])/i,
  "flax field": /(?<![a-z0-9])flax[\s_-]+fields?(?![a-z0-9])/i,
  "clay pit": /(?<![a-z0-9])clay[\s_-]+pits?(?![a-z0-9])/i,
  woodlot: /(?<![a-z0-9])woodlots?(?![a-z0-9])/i,
  bakery: /(?<![a-z0-9])baker(?:y|ies)(?![a-z0-9])/i,
  weavery: /(?<![a-z0-9])weaver(?:y|ies)(?![a-z0-9])/i,
  kiln: /(?<![a-z0-9])kilns?(?![a-z0-9])/i,
  joinery: /(?<![a-z0-9])joiner(?:y|ies)(?![a-z0-9])/i,
  winery: /(?<![a-z0-9])winer(?:y|ies)(?![a-z0-9])/i,
  "guild hall": /(?<![a-z0-9])guild[\s_-]+halls?(?![a-z0-9])/i,
};
const GREAT_HOUSE_MASK = /(?<![a-z0-9])great[\s_-]+houses?(?![a-z0-9])/gi;

/** Return an agent's real policies that reference a specific building role without substring false positives. */
export function policiesRelatedToRole(agent: Pick<AgentDistrictData, "policies">, role: BuildingRole): PolicyRecord[] {
  const rx = ROLE_MATCH_PATTERN[role];
  if (!rx) return [];
  const matchesText = (raw: string | undefined): boolean => {
    if (!raw) return false;
    const text = role === "house" ? raw.replace(GREAT_HOUSE_MASK, " ") : raw;
    return rx.test(text);
  };
  return agent.policies.filter((p) => {
    const realActions = cleanPolicyActions(p.actions);
    if (realActions.some((a) => a.targetRole === role)) return true;
    if (realActions.some((a) => matchesText(a.summary))) return true;
    return matchesText(p.whenText) || matchesText(p.doText);
  });
}

/** Compute 4-zone building counts & weighted average levels (Houses, Workshops, Extractors, Guild Halls). */
export function buildingMixFromRoles(roles: Partial<Record<BuildingRole, RoleAggregate>>): ZoneSummary[] {
  const acc: Record<RoleZone, { count: number; levelSum: number }> = {
    core: { count: 0, levelSum: 0 },
    workshop: { count: 0, levelSum: 0 },
    extractor: { count: 0, levelSum: 0 },
    guild: { count: 0, levelSum: 0 },
  };
  for (const role of BUILDING_ROLES) {
    const agg = roles[role];
    if (!agg || agg.count <= 0) continue;
    const z = ROLE_ZONE[role];
    acc[z].count += agg.count;
    acc[z].levelSum += agg.count * Math.max(1, agg.maxLevel);
  }
  return ZONE_META.map((m) => {
    const row = acc[m.zone];
    return {
      zone: m.zone,
      label: m.label,
      color: m.color,
      count: row.count,
      avgLevel: row.count > 0 ? row.levelSum / row.count : 0,
      maxCap: m.maxCap,
    };
  });
}

/** Aggregate 4-zone building mix across an entire settlement of agents. */
export function settlementBuildingMix(agents: readonly AgentDistrictData[]): ZoneSummary[] {
  const acc: Record<RoleZone, { count: number; levelSum: number }> = {
    core: { count: 0, levelSum: 0 },
    workshop: { count: 0, levelSum: 0 },
    extractor: { count: 0, levelSum: 0 },
    guild: { count: 0, levelSum: 0 },
  };
  for (const agent of agents) {
    for (const role of BUILDING_ROLES) {
      const agg = agent.roles?.[role];
      if (!agg || agg.count <= 0) continue;
      const z = ROLE_ZONE[role];
      acc[z].count += agg.count;
      acc[z].levelSum += agg.count * Math.max(1, agg.maxLevel);
    }
  }
  return ZONE_META.map((m) => {
    const row = acc[m.zone];
    return {
      zone: m.zone,
      label: m.label,
      color: m.color,
      count: row.count,
      avgLevel: row.count > 0 ? row.levelSum / row.count : 0,
      maxCap: m.maxCap,
    };
  });
}

/** Filter cart trips and compute commodity pie slices + policy automation percentage. */
export function commodityMixOf(carts: readonly CartTrip[], filter: CartFilterMode): {
  filtered: CartTrip[];
  slices: PieSlice[];
  totalQty: number;
  policyPct: number;
} {
  const filtered = filter === "all" ? [...carts] : carts.filter((c) => c.by === filter);
  const byGood = new Map<string, number>();
  let totalQty = 0;
  for (const c of filtered) {
    byGood.set(c.good, (byGood.get(c.good) ?? 0) + c.qty);
    totalQty += c.qty;
  }
  const slices: PieSlice[] = [...byGood.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([good, value]) => ({ label: good, value, color: commodityColor(good) }));
  const policyCount = carts.filter((c) => c.by === "policy").length;
  const policyPct = carts.length > 0 ? Math.round((policyCount / carts.length) * 100) : 0;
  return { filtered, slices, totalQty, policyPct };
}

/** Roll up trailing pie/legend slices into an "other" bucket so pie and legend always sum 100% to total. */
export function rollupPieSlices(slices: readonly PieSlice[], maxItems = 6): PieSlice[] {
  if (slices.length <= maxItems) return [...slices];
  const top = slices.slice(0, maxItems - 1);
  const restValue = slices.slice(maxItems - 1).reduce((sum, s) => sum + s.value, 0);
  return restValue > 0 ? [...top, { label: "other", value: restValue, color: "#64748b" }] : top;
}

/** Pure HUD safe-zone predicate so floating nameplates never clip off viewport edges or peek behind HUD rails, legends, drawers, or Split seam. */
export function isLabelInHudSafeZone(
  label: Pick<ProjectedLabel, "x" | "y" | "visible">,
  vw: number,
  vh: number,
  opts: {
    hasLegend: boolean;
    hasInspector: boolean;
    hasModal?: boolean;
    leftRailWidth?: number;
    hasSideDrawer?: boolean;
    splitDividerX?: number;
    legendWidth?: number;
    legendHeight?: number;
  },
): boolean {
  if (!label.visible || opts.hasModal) return false;
  const railRight = opts.leftRailWidth ?? 108;
  // Keep centered nameplates strictly >= 18px inside left/right viewport edges (half-width ~46px -> 64px margin)
  if (label.x < 64 || label.x > vw - 64) return false;
  if (label.x < railRight + 54 && label.y < vh - 100) return false; // Left ERiDU v11 rail
  if (opts.hasSideDrawer && label.x < railRight + 362 + 56) return false; // Left Agents / Feed drawer
  if (opts.hasLegend && label.x < railRight + (opts.legendWidth ?? 330) + 56 && label.y < (opts.legendHeight ?? 475) + 26) {
    return false; // Top-left Info-View Legend card
  }
  if (opts.hasInspector && label.x > vw - 404 - 58) return false; // Right Inspector / MMORPG Character Card
  if (!opts.hasInspector && label.x > vw - 360 && label.y < 126) return false; // Top-right City Craft / Studio / Share pill
  if (opts.splitDividerX !== undefined && Math.abs(label.x - opts.splitDividerX) < 58) return false; // Split Compare vertical seam
  if (label.y > vh - 108 || label.y < 26) return false; // Bottom two-row Replay Deck & top edge
  return true;
}

/** Derive an agent's MMORPG Archetype from real adapter metadata or building mix. */
export function deriveArchetypeFromRoles(agent: Pick<AgentDistrictData, "archetype" | "roles" | "guildHallCount">): string {
  if (agent.archetype && agent.archetype.trim()) return agent.archetype;
  const r = agent.roles ?? ({} as Partial<Record<BuildingRole, RoleAggregate>>);
  const gh = r["guild hall"];
  if ((gh && gh.maxLevel >= 3) || agent.guildHallCount >= 3) return "Grand Guildmaster";
  if ((gh && gh.count >= 2) || agent.guildHallCount >= 2) return "Guild Architect";
  const chains: Array<{ label: string; master: string; count: number; maxLevel: number }> = [
    { label: "Vintner", master: "Master Vintner", count: r.winery?.count ?? 0, maxLevel: r.winery?.maxLevel ?? 0 },
    { label: "Grain Steward", master: "Master Baker", count: (r.farm?.count ?? 0) + (r.bakery?.count ?? 0), maxLevel: Math.max(r.farm?.maxLevel ?? 0, r.bakery?.maxLevel ?? 0) },
    { label: "Clothier", master: "Master Weaver", count: (r["flax field"]?.count ?? 0) + (r.weavery?.count ?? 0), maxLevel: Math.max(r["flax field"]?.maxLevel ?? 0, r.weavery?.maxLevel ?? 0) },
    { label: "Brickmaker", master: "Master Mason", count: (r["clay pit"]?.count ?? 0) + (r.kiln?.count ?? 0), maxLevel: Math.max(r["clay pit"]?.maxLevel ?? 0, r.kiln?.maxLevel ?? 0) },
    { label: "Master Joiner", master: "Timber Baron", count: (r.woodlot?.count ?? 0) + (r.joinery?.count ?? 0), maxLevel: Math.max(r.woodlot?.maxLevel ?? 0, r.joinery?.maxLevel ?? 0) },
  ].filter((c) => c.count > 0).sort((a, b) => b.count - a.count || b.maxLevel - a.maxLevel);
  if (chains[0]) return chains[0].maxLevel >= 3 ? chains[0].master : chains[0].label;
  if (gh && gh.count > 0) return "Guild Architect";
  if ((r.house?.count ?? 0) > 0 || (r["great house"]?.count ?? 0) > 0) return "Homesteader";
  return "Unsettled Pioneer";
}

export type HomeBuildingKind = NonNullable<AgentDistrictData["homeBuildingKind"]>;

/** Derive an agent's actual home building display name & silhouette tier from real adapter data or role counts. */
export function deriveHomeBuildingFromRoles(
  agent: Pick<AgentDistrictData, "homeBuildingName" | "homeBuildingKind" | "roles" | "totalBuildings" | "guildHallCount" | "maxHouseLevel">,
): { name: string; kind: HomeBuildingKind } {
  const gh = agent.roles?.["guild hall"];
  const ghLevel = Math.max(1, gh?.maxLevel ?? 1);
  const hasGuildHall = agent.guildHallCount > 0 || (!!gh && gh.count > 0);
  if (agent.homeBuildingName && agent.homeBuildingKind) {
    if (agent.homeBuildingKind === "house" && hasGuildHall) {
      return { name: `Guild Hall L${ghLevel}`, kind: "guild" };
    }
    return { name: agent.homeBuildingName, kind: agent.homeBuildingKind };
  }
  if (agent.totalBuildings >= 1000) return { name: "Sovereign Ziggurat", kind: "ziggurat" };
  if (agent.totalBuildings >= 250 || (gh && gh.count >= 10)) return { name: `Grand Guild Basilica L${ghLevel}`, kind: "citadel" };
  if (agent.totalBuildings >= 60) return { name: `Grand Insula Quarter L${Math.max(1, agent.maxHouseLevel)}`, kind: "mega" };
  if (hasGuildHall) return { name: `Guild Hall L${ghLevel}`, kind: "guild" };
  return { name: `Townhouse L${Math.max(1, agent.maxHouseLevel)}`, kind: "house" };
}

export interface SocialFeedEntry {
  key: string;
  messageId?: string;
  kind: "post" | "chat";
  day: number;
  isToday: boolean;
  seat: string;
  displayName: string;
  colorCss: string;
  text: string;
  version?: number;
  readers?: string[];
  toSeats?: string[];
  broadcast?: boolean;
  byPolicy?: boolean;
  delivery?: Record<string, string>;
}

/** Build a unified reverse-chronological feed of real Board Posts & Agent Chat Messages/Broadcasts. */
export function buildSocialFeed(
  frame: Pick<ResearchDayFrame, "day" | "agents" | "boardPosts" | "messages"> | null,
  filter: SocialFeedFilter = "all",
  query = "",
): SocialFeedEntry[] {
  if (!frame) return [];
  const colorBySeat = new Map<string, string>();
  const nameBySeat = new Map<string, string>();
  for (const a of frame.agents) {
    colorBySeat.set(a.seat, `#${a.colorHex.toString(16).padStart(6, "0")}`);
    nameBySeat.set(a.seat, a.displayName);
  }
  const entries: SocialFeedEntry[] = [];

  if (filter !== "chat") {
    const posts: AgentBoardPost[] = frame.boardPosts && frame.boardPosts.length > 0
      ? frame.boardPosts
      : frame.agents.map((a) => a.boardPost).filter((p): p is AgentBoardPost => !!p && !!p.text.trim());
    for (const p of posts) {
      if (!p.text.trim()) continue;
      // Strictly treat a board post as "today" ONLY when `post_published` fired on `frame.day` (`updatedToday === true`)!
      const isToday = p.updatedToday === true;
      if (filter === "today" && !isToday) continue;
      entries.push({
        key: `post:${p.seat}:v${p.version}`,
        kind: "post",
        day: p.day,
        isToday,
        seat: p.seat,
        displayName: p.displayName || nameBySeat.get(p.seat) || agentName(p.seat),
        colorCss: colorBySeat.get(p.seat) ?? "#38bdf8",
        text: p.text,
        version: p.version,
        readers: p.readers ?? [],
      });
    }
  }

  if (filter !== "posts") {
    const msgs: AgentChatMessage[] = frame.messages ?? [];
    for (const m of msgs) {
      if (!m.text.trim()) continue;
      const isToday = m.day === frame.day;
      if (filter === "today" && !isToday) continue;
      entries.push({
        key: `msg:${m.id}`,
        messageId: m.id,
        kind: "chat",
        day: m.day,
        isToday,
        seat: m.from,
        displayName: nameBySeat.get(m.from) || agentName(m.from),
        colorCss: colorBySeat.get(m.from) ?? "#38bdf8",
        text: m.text,
        toSeats: m.to ?? [],
        broadcast: m.broadcast,
        byPolicy: m.byPolicy,
        delivery: m.delivery ?? {},
      });
    }
  }

  const q = query.trim().toLowerCase();
  const filtered = q
    ? entries.filter((e) =>
      e.displayName.toLowerCase().includes(q)
      || e.seat.toLowerCase().includes(q)
      || e.text.toLowerCase().includes(q)
      || (e.toSeats ?? []).some((s) => agentName(s).toLowerCase().includes(q)),
    )
    : entries;

  return filtered.sort((a, b) => {
    if (b.day !== a.day) return b.day - a.day;
    if (a.isToday !== b.isToday) return a.isToday ? -1 : 1;
    if (a.kind !== b.kind) return a.kind === "chat" ? -1 : 1;
    return a.displayName.localeCompare(b.displayName);
  });
}

/** Prune overhead 3D speech bubbles against HUD safe zones, Split seam, and greedy screen-space boxes so zero bubbles overlap. */
export function filterSpeechBubbles(
  bubbles: readonly SpeechBubbleAnchor[],
  vw: number,
  vh: number,
  opts: {
    hasLegend: boolean;
    hasInspector: boolean;
    hasModal?: boolean;
    leftRailWidth?: number;
    hasSideDrawer?: boolean;
    splitDividerX?: number;
    maxCount?: number;
  },
): SpeechBubbleAnchor[] {
  if (opts.hasModal || !bubbles.length) return [];
  const limit = opts.maxCount ?? 7;
  const railRight = opts.leftRailWidth ?? 108;
  const minX = (opts.hasSideDrawer ? railRight + 370 : railRight + 14) + 86;
  const maxX = (opts.hasInspector ? vw - 410 : vw - 16) - 86;
  const minY = 74;
  const maxY = vh - 118;

  const sorted = [...bubbles].filter((b) => b.visible && !!b.text.trim()).sort((a, b) => {
    if (a.isToday !== b.isToday) return a.isToday ? -1 : 1;
    if (b.day !== a.day) return b.day - a.day;
    return b.moreCount - a.moreCount;
  });

  const placed: Array<{ b: SpeechBubbleAnchor; x0: number; y0: number; x1: number; y1: number }> = [];
  const bw = 192;
  const bh = 64;
  for (const b of sorted) {
    if (placed.length >= limit) break;
    if (b.x < minX || b.x > maxX || b.y < minY || b.y > maxY) continue;
    if (opts.splitDividerX !== undefined && Math.abs(b.x - opts.splitDividerX) < bw * 0.5 + 12) continue;
    if (opts.hasLegend && !opts.hasSideDrawer && b.x < railRight + 365 + bw * 0.5 && b.y < 375) continue;
    const x0 = b.x - bw * 0.5;
    const x1 = b.x + bw * 0.5;
    const y0 = b.y - bh;
    const y1 = b.y;
    const collides = placed.some((p) => !(x1 + 8 < p.x0 || x0 - 8 > p.x1 || y1 + 8 < p.y0 || y0 - 8 > p.y1));
    if (collides) continue;
    placed.push({ b, x0, y0, x1, y1 });
  }
  return placed.map((p) => p.b);
}

/** Count active Signals & Cross-Agent Sensing layers cleanly from a ResearchDayFrame. */
export function signalLayerCounts(frame: Pick<ResearchDayFrame, "signalEdges" | "agents"> | null): {
  totalEdges: number;
  activeEdges: number;
  direct: number;
  market: number;
  orders: number;
  traders: number;
  broken: number;
  selfBeacons: number;
} {
  if (!frame) return { totalEdges: 0, activeEdges: 0, direct: 0, market: 0, orders: 0, traders: 0, broken: 0, selfBeacons: 0 };
  let activeEdges = 0, direct = 0, market = 0, orders = 0, traders = 0, broken = 0;
  for (const e of frame.signalEdges) {
    if (e.activeToday) activeEdges++;
    if (e.broken) broken++;
    const k: SignalEdgeKind = e.kind ?? "signal";
    if (k === "signal" || k === "import") direct++;
    else if (k === "market") market++;
    else if (k === "order") orders++;
    else if (k === "trader") traders++;
  }
  const selfBeacons = frame.agents.reduce((sum, a) => sum + (a.signals?.length ?? 0), 0);
  return { totalEdges: frame.signalEdges.length, activeEdges, direct, market, orders, traders, broken, selfBeacons };
}

export interface WealthCompositionSlice {
  id: string;
  label: string;
  value: number;
  pct: number;
  color: string;
}

/** Resolve the exact focus target ID represented by an overhead Speech Bubble anchor (message ID for chat, `board:<seat>` for Board posts). */
export function findMessageIdForBubble(
  frame: Pick<ResearchDayFrame, "messages"> | null,
  bubble: Pick<SpeechBubbleAnchor, "seat" | "day" | "kind" | "text">,
): string | null {
  if (bubble.kind === "post") return `board:${bubble.seat}`;
  if (!frame?.messages?.length) return null;
  const snippet = cleanEllipsis(bubble.text).replace(/[…]+$/g, "").trim().toLowerCase();
  const prefix = snippet.slice(0, Math.min(36, snippet.length));
  const candidates = frame.messages.filter((m) => m.from === bubble.seat && m.day === bubble.day);
  if (prefix) {
    const exact = candidates.find((m) => m.text.trim().toLowerCase().startsWith(prefix));
    if (exact) return exact.id;
    const partial = candidates.find((m) => m.text.trim().toLowerCase().includes(prefix.slice(0, 18)));
    if (partial) return partial.id;
  }
  return candidates[0]?.id ?? null;
}

/** Compute exact real Gross Wealth Composition segments (Buildings, Stockpiles, Castle & Monuments, Net Coin, Escrow) summing 100% to snapshot Gross Wealth (Compute Surplus kept separate). */
export function wealthCompositionOf(frame: ResearchDayFrame): WealthCompositionSlice[] {
  let buildings = 0;
  let stock = 0;
  let coin = 0;
  let escrow = 0;
  let publicWorks = 0;
  const lt = frame.ledgerTotals as (NonNullable<ResearchDayFrame["ledgerTotals"]> & { totalWealth?: number }) | undefined;
  if (lt) {
    buildings = Math.max(0, lt.buildings);
    stock = Math.max(0, lt.stock);
    coin = Math.max(0, lt.coin - Math.max(0, lt.debt));
    escrow = Math.max(0, lt.escrow);
    publicWorks = Math.max(0, lt.publicWorks ?? 0);
  } else {
    for (const a of frame.agents) {
      if (a.ledger) {
        buildings += Math.max(0, a.ledger.buildings);
        stock += Math.max(0, a.ledger.stock);
        coin += Math.max(0, a.ledger.coin - Math.max(0, a.ledger.debt));
        escrow += Math.max(0, a.ledger.escrow);
      } else {
        coin += Math.max(0, a.coin);
        buildings += Math.max(0, a.wealth - Math.max(0, a.coin));
      }
    }
  }
  const raw = [
    { id: "buildings", label: "Buildings", value: buildings, color: "#38bdf8" },
    { id: "stock", label: "Stockpiles", value: stock, color: "#f59e0b" },
    { id: "publicWorks", label: "Castle & Monuments", value: publicWorks, color: "#ec4899" },
    { id: "coin", label: "Net Coin", value: coin, color: "#22c55e" },
    { id: "escrow", label: "Escrow", value: escrow, color: "#a855f7" },
  ].filter((x) => x.value > 0);
  const componentSum = raw.reduce((s, x) => s + x.value, 0);
  const denom = Math.max(1, lt?.totalWealth && lt.totalWealth > 0 ? lt.totalWealth : componentSum);
  return raw.map((x) => ({ ...x, pct: (x.value / denom) * 100 }));
}

/** Map a normalized timeline scrub ratio [0..1] onto a valid 1-based simulation day [1..totalDays]. */
export function dayFromScrubRatio(ratio: number, totalDays: number): number {
  const maxDay = Math.max(1, Math.floor(Number.isFinite(totalDays) ? totalDays : 1));
  const clamped = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  if (maxDay <= 1) return 1;
  return 1 + Math.round(clamped * (maxDay - 1));
}

/** Clamp draggable Split Compare divider ratio cleanly into [0.22, 0.78] (default 0.5). */
export function clampSplitRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return 0.5;
  return Math.max(0.22, Math.min(0.78, ratio));
}

export type SelectedCartStatus = "active" | "in_transit" | "completed";

export interface SelectedCartResolution {
  cart: CartTrip;
  status: SelectedCartStatus;
  dayCaptured: number;
}

/** Parse day prefix from day-qualified shipment IDs (e.g. "d71-cart-25" -> 71). */
function dispatchDayOfId(id: string): number | null {
  const m = /^d(\d+)-/i.exec(id);
  return m ? Number(m[1]) : null;
}

/** Resolve selected cart stably across day advances using strict day-qualified dispatchId matching. */
export function resolveSelectedCartState(
  selectedCartId: string | null,
  frame: Pick<ResearchDayFrame, "day" | "carts"> | null,
  snapshot: { cart: CartTrip; dayCaptured: number } | null,
  inFlight = false,
): SelectedCartResolution | null {
  if (!selectedCartId) return null;
  const expectedDay = dispatchDayOfId(selectedCartId);
  const frameMatchesDay = expectedDay === null || (frame !== null && frame.day === expectedDay);
  const live = frameMatchesDay ? (frame?.carts.find((c) => c.id === selectedCartId) ?? null) : null;
  if (live) {
    return { cart: live, status: "active", dayCaptured: expectedDay ?? frame!.day };
  }
  if (snapshot && snapshot.cart.id === selectedCartId) {
    return {
      cart: snapshot.cart,
      status: inFlight ? "in_transit" : "completed",
      dayCaptured: expectedDay ?? snapshot.dayCaptured,
    };
  }
  return null;
}

function metricValueOfAgent(agent: AgentDistrictData, key: LeaderboardSortKey): number {
  if (key === "buildings") return agent.totalBuildings;
  if (key === "coin") return agent.coin;
  if (key === "workers") return agent.workers;
  if (key === "policies") return agent.policyCount;
  return agent.wealth;
}

/** Deterministically rank all agents descending by the selected economic metric with relative bar & share percentages. */
export function rankAgentsByMetric(
  agents: readonly AgentDistrictData[],
  sortKey: LeaderboardSortKey,
): RankedAgentRow[] {
  const sorted = [...agents].sort((a, b) => {
    const diff = metricValueOfAgent(b, sortKey) - metricValueOfAgent(a, sortKey);
    if (diff !== 0) return diff;
    if (b.wealth !== a.wealth) return b.wealth - a.wealth;
    return a.index - b.index;
  });
  const values = sorted.map((a) => metricValueOfAgent(a, sortKey));
  const maxPos = Math.max(1, ...values.map((v) => Math.max(0, v)));
  const sumPos = values.reduce((sum, v) => sum + Math.max(0, v), 0);
  return sorted.map((agent, i) => {
    const value = values[i]!;
    const pos = Math.max(0, value);
    return {
      rank: i + 1,
      agent,
      value,
      barPct: Math.min(100, (pos / maxPos) * 100),
      sharePct: sumPos > 0 ? (pos / sumPos) * 100 : 0,
    };
  });
}

/** Aggregate real Eridu settlement economy totals, 9-good stockpiles, and daily trade volumes from a ResearchDayFrame. */
export function aggregateCityEconomy(frame: ResearchDayFrame): CityEconomySummary {
  let totalWealth = 0;
  let totalCoin = 0;
  let totalWorkers = 0;
  const stockAcc = new Map<string, number>();
  for (const g of ERIDU_GOODS_ORDER) stockAcc.set(g, 0);

  for (const a of frame.agents) {
    totalWealth += a.wealth;
    totalCoin += a.coin;
    totalWorkers += a.workers;
    for (const [good, rawQty] of Object.entries(a.stock ?? {})) {
      if (!Number.isFinite(rawQty) || rawQty <= 0) continue;
      stockAcc.set(good, (stockAcc.get(good) ?? 0) + rawQty);
    }
  }

  const orderedGoods = new Set<string>(ERIDU_GOODS_ORDER);
  const stockpiles: GoodsAmount[] = [
    ...ERIDU_GOODS_ORDER.map((good) => ({
      good,
      qty: stockAcc.get(good) ?? 0,
      color: commodityColor(good),
    })),
    ...[...stockAcc.entries()]
      .filter(([g, q]) => !orderedGoods.has(g) && q > 0)
      .map(([good, qty]) => ({ good, qty, color: commodityColor(good) })),
  ];

  const tradeAcc = new Map<string, number>();
  let totalGoodsMovedToday = 0;
  let policyCarts = 0;
  for (const c of frame.carts) {
    if (c.by === "policy") policyCarts++;
    if (Number.isFinite(c.qty) && c.qty > 0) {
      tradeAcc.set(c.good, (tradeAcc.get(c.good) ?? 0) + c.qty);
      totalGoodsMovedToday += c.qty;
    }
  }
  const tradeGoodsToday: GoodsAmount[] = [...tradeAcc.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([good, qty]) => ({ good, qty, color: commodityColor(good) }));

  const policyAutomationPct = frame.carts.length > 0 ? Math.round((policyCarts / frame.carts.length) * 100) : 0;

  return {
    score: frame.score,
    totalWealth,
    totalCoin,
    totalWorkers,
    totalBuildings: frame.totalBuildings,
    castleLevel: frame.castle.level,
    monumentsBuiltCount: frame.castle.monumentsBuilt.length,
    policyAutomationPct,
    stockpiles,
    tradeGoodsToday,
    totalGoodsMovedToday,
  };
}

export function formatCompact(n: number): string {
  return fmtStat(n);
}

/** Parse clean URL overrides for deep links & public sharing (`?run=...&era=machine&day=...&lens=...&panel=...&agent=...`). */
export function isMaxShowcaseParam(raw: string | null | undefined): boolean {
  const clean = (raw ?? "").trim().toLowerCase();
  return clean === "max-eridu" || clean === CLASSIC_MAXED_CITY_ID || clean.startsWith("max-") || clean.startsWith("synthetic:max-");
}

export function initialObservatoryStateFromSearch(search: string): ObservatoryState {
  const p = new URLSearchParams(search);
  const next: ObservatoryState = { ...DEFAULT_OBSERVATORY_STATE };
  const cityParam = (p.get("city") ?? "").trim();
  const src = p.get("run") ?? p.get("source") ?? p.get("sourceId");
  const isMaxShowcase = isMaxShowcaseParam(cityParam) || isMaxShowcaseParam(src);
  if (cityParam) {
    if (isMaxShowcaseParam(cityParam)) {
      next.sourceId = CLASSIC_MAXED_CITY_ID;
    } else {
      next.sourceId = cityParam.startsWith("cities/") ? cityParam : `cities/${cityParam}`;
    }
  } else if (src && src.trim()) {
    const clean = src.trim();
    const synthNum = /^synthetic:(\d+)$/i.exec(clean);
    if (synthNum) {
      next.sourceId = `synthetic:n${synthNum[1]}`;
    } else if (isMaxShowcaseParam(clean)) {
      next.sourceId = CLASSIC_MAXED_CITY_ID;
    } else {
      next.sourceId = clean.includes("/") || clean.startsWith("synthetic:") ? clean : `runs/${clean}/export`;
    }
  }
  const day = p.get("day");
  const rawEraParam = (p.get("era") ?? "").trim().toLowerCase();
  const rawActParam = (p.get("act") ?? "").trim();
  if (day !== null && Number.isFinite(Number(day)) && Number(day) >= 0) {
    const parsedDay = Math.floor(Number(day));
    // Only clamp Act I day to 100 for classic E11 Machine Era deep links (NEVER clamp 160/200+ day OpenEridu community cities!)
    const isClassicMachineDay = !cityParam && rawActParam !== "1" && rawEraParam !== "swarm" && parsedDay > 100;
    next.day = isClassicMachineDay ? 100 : parsedDay;
    if (p.get("play") !== "1" && p.get("play") !== "true") {
      next.playing = false;
    }
  } else if (isMaxShowcase || next.sourceId === CLASSIC_MAXED_CITY_ID || next.sourceId.startsWith("synthetic:max-")) {
    next.day = 100;
    if (p.get("play") !== "1" && p.get("play") !== "true") {
      next.playing = false;
    }
  } else if (cityParam && p.get("play") !== "1" && p.get("play") !== "true") {
    next.playing = false;
  }
  const view = p.get("lens") ?? p.get("view");
  if (view === "city" || view === "policies" || view === "signals" || view === "trade" || view === "awake") next.view = view;
  const agentParam = p.get("agent") ?? p.get("seat");
  if (agentParam && agentParam.trim()) {
    const raw = agentParam.trim();
    const numMatch = /^agent[-_\s]?(\d+)$/i.exec(raw);
    if (numMatch) {
      const idx = Math.max(0, Number(numMatch[1]) - 1);
      next.selectedSeat = `S${String(idx).padStart(2, "0")}`;
    } else {
      next.selectedSeat = raw;
    }
  }
  const metric = p.get("metric") ?? p.get("policyMetric");
  if (metric === "policies" || metric === "firings" || metric === "loops" || metric === "refusals" || metric === "imports") {
    next.policyMetric = metric;
  }
  const zoom = p.get("zoom");
  if (zoom === "street" || zoom === "district" || zoom === "macro") next.zoom = zoom;
  if (p.get("split") === "1" || p.get("split") === "true") next.splitCompare = true;
  const sr = p.get("splitRatio");
  next.splitRatio = sr !== null && Number.isFinite(Number(sr))
    ? clampSplitRatio(Number(sr))
    : clampSplitRatio(next.splitRatio ?? 0.5);
  const cf = p.get("cartFilter");
  next.cartFilter = (cf === "all" || cf === "policy" || cf === "hand")
    ? cf
    : (next.cartFilter ?? "all");
  if (p.get("labels") === "0" || p.get("labels") === "false") next.showLabels = false;
  if (p.get("pawns") === "0" || p.get("pawns") === "false") next.showAgentPawns = false;
  if (p.get("bubbles") === "0" || p.get("bubbles") === "false") next.showSpeechBubbles = false;
  if (p.get("traffic") === "1" || p.get("traffic") === "true") next.showTrafficInAnalysis = true;
  const sf = p.get("signalFilter");
  if (sf === "all" || sf === "direct" || sf === "market") next.signalFilter = sf;
  const prod = p.get("producers") ?? p.get("tradeProducerGood");
  if (prod === "none" || prod === "all" || prod === "grain" || prod === "bread" || prod === "cloth" || prod === "bricks" || prod === "timber" || prod === "wine") {
    next.tradeProducerGood = prod;
  }
  const styleParam = parseArchitecturalStyleParam(p.get("style"));
  if (styleParam) next.architecturalStyle = styleParam;
  const roadParam = parseRoadAppearanceParam(p.get("road"));
  if (roadParam) next.roadAppearance = roadParam;
  const lvlParam = parseLevelPreviewParam(p.get("lvl") ?? p.get("level"));
  if (lvlParam != null) next.levelPreviewOverride = lvlParam;
  if (p.get("sound") === "1" || p.get("sound") === "true") next.soundFeedback = true;
  if (p.get("cinema") === "1" || p.get("cinema") === "true" || p.get("hideHud") === "1" || p.get("photo") === "1") next.cinema = true;
  if (p.get("playing") === "0" || p.get("playing") === "false") next.playing = false;
  return next;
}

const WELCOME_STORAGE_KEY = "eridu_welcome_dismissed_v1";

/** Suppress the first-visit orientation pill when dismissed, in gallery/QA mode, or in Photo Mode. */
export function shouldSuppressWelcomePill(search: string): boolean {
  const p = new URLSearchParams(search);
  if (
    p.has("gallery") ||
    p.has("qa") ||
    p.get("cinema") === "1" ||
    p.get("cinema") === "true" ||
    p.get("hideHud") === "1" ||
    p.get("photo") === "1"
  ) {
    return true;
  }
  try {
    return window.localStorage.getItem(WELCOME_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

/** Pure summary stats for the active Policy Density metric across all agents in a day frame. */
export function policyMetricStats(frame: ResearchDayFrame | null, metric: PolicyMetric): {
  min: number;
  avg: number;
  max: number;
  total: number;
} {
  if (!frame || !frame.agents.length) return { min: 0, avg: 0, max: 0, total: 0 };
  const valueOf = (a: AgentDistrictData) => {
    if (metric === "policies") return a.policyCount;
    if (metric === "firings") return a.firingsToday;
    if (metric === "loops") return a.loopPassesToday;
    if (metric === "refusals") return a.refusalsToday;
    return a.libraryImports;
  };
  let min = Infinity, max = -Infinity, total = 0;
  for (const a of frame.agents) {
    const v = valueOf(a);
    if (v < min) min = v;
    if (v > max) max = v;
    total += v;
  }
  return { min, avg: total / frame.agents.length, max, total };
}

/** Pure filter for the Agent Search Jump box (supports seat id, displayName, specialization, or hex coords). */
export function filterAgents(agents: readonly AgentDistrictData[], query: string, limit = 10): AgentDistrictData[] {
  const q = query.trim().toLowerCase();
  if (!q) return agents.slice(0, limit);
  return agents
    .filter((a) =>
      a.displayName.toLowerCase().includes(q)
      || a.seat.toLowerCase().includes(q)
      || a.specialization.toLowerCase().includes(q)
      || `${a.q},${a.r}`.includes(q),
    )
    .slice(0, limit);
}

/** Labels for single-WebGL pixel-locked Split View (`City` left vs active Info-View right). */
export function splitViewTags(view: InfoView, day: number): { left: string; right: string } {
  const rightView = view === "city" ? "Policy Density" : (INFO_VIEWS.find((v) => v.id === view)?.label ?? "Overlay");
  return {
    left: `City · Day ${day}`,
    right: `${rightView} · Day ${day}`,
  };
}

/** Load real multi-day history for the Cities: Skylines Statistics modal (instant via observer/aggregates/daily_summary.json). */
async function loadObservatoryHistory(sourceId: string, totalDays: number): Promise<RunHistoryData> {
  if (sourceId.startsWith("synthetic:")) {
    const count = Math.max(1, totalDays);
    const step = count > 30 ? Math.ceil(count / 30) : 1;
    const days: number[] = [];
    for (let d = 1; d <= count; d += step) days.push(d);
    if (days[days.length - 1] !== count) days.push(count);
    const frames = await Promise.all(days.map((d) => loadResearchDay(sourceId, d)));
    return {
      days,
      series: [
        { id: "score", label: "Score", color: "#a3e635", values: frames.map((f) => f.score) },
        { id: "buildings", label: "Buildings", color: "#38bdf8", values: frames.map((f) => f.totalBuildings) },
        { id: "policies", label: "Policies", color: "#c084fc", values: frames.map((f) => f.totalPolicies) },
        { id: "firings", label: "Daily Firings", color: "#fb923c", values: frames.map((f) => f.totalFiringsToday) },
        { id: "sleep", label: "Sleeping Agents", color: "#60a5fa", values: frames.map((f) => f.asleepCount) },
      ],
    };
  }
  let rows: Array<{
    day: number;
    score: number;
    wealth: number;
    components?: { buildings?: number; stock?: number; coin?: number; debt?: number; escrow?: number };
    workers?: number;
    automation?: { policies?: number; signals?: number };
    orders_settled?: number;
    refusals?: number;
    gives?: number;
    takes?: number;
  }> = [];
  if (isCommunitySourceId(sourceId)) {
    const slug = sourceId.slice("cities/".length).split("/")[0] ?? "";
    const res = await fetch(resolvePublicUrl(`/cities/${encodeURIComponent(slug)}/cache/export/observer/aggregates/daily_summary.json`), { cache: "no-store" });
    if (res.ok) {
      const parsed = (await res.json()) as { days?: typeof rows } | typeof rows;
      rows = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.days) ? parsed.days : []);
    }
    rows = [...rows].filter((r) => r.day >= 1).sort((a, b) => a.day - b.day);
  } else {
    const run = await openCachedRun(sourceId);
    rows = [...run.summary].filter((r) => r.day >= 1).sort((a, b) => a.day - b.day);
  }
  const days = rows.map((r) => r.day);
  return {
    days,
    series: [
      { id: "score", label: "Score", color: "#a3e635", values: rows.map((r) => r.score) },
      { id: "buildings", label: "Buildings Value", color: "#38bdf8", values: rows.map((r) => r.components?.buildings ?? 0) },
      { id: "stock", label: "Stockpiles Value", color: "#facc15", values: rows.map((r) => r.components?.stock ?? 0) },
      { id: "policies", label: "Compiled Policies", color: "#c084fc", values: rows.map((r) => r.automation?.policies ?? 0) },
      { id: "signals", label: "Compiled Signals", color: "#22d3ee", values: rows.map((r) => r.automation?.signals ?? 0) },
      { id: "transfers", label: "Inter-Agent Trade", color: "#fb923c", values: rows.map((r) => (r.gives ?? 0) + (r.takes ?? 0)) },
      { id: "workers", label: "Active Workforce", color: "#34d399", values: rows.map((r) => r.workers ?? 0) },
      { id: "refusals", label: "Refusals", color: "#f87171", values: rows.map((r) => r.refusals ?? 0) },
    ],
  };
}

/** Load lightweight per-day summary points for the full-width sparkline scrubber & Economy Scores header. */
type RawSummaryTimelineRow = {
  day: number;
  score: number;
  wealth: number;
  components?: { buildings?: number; stock?: number; coin?: number; debt?: number; escrow?: number };
  workers?: number;
  automation?: { policies?: number; signals?: number };
  orders_settled?: number;
  refusals?: number;
  gives?: number;
  takes?: number;
};

function mapSummaryRowsToTimelinePoints(rawRows: readonly RawSummaryTimelineRow[]): TimelineDayPoint[] {
  const rows = [...rawRows].filter((r) => r.day >= 1).sort((a, b) => a.day - b.day);
  const thresholds = [10_000, 100_000, 1_000_000, 10_000_000];
  let nextThreshIdx = 0;
  let sawPolicies = false;
  return rows.map((r) => {
    const pols = r.automation?.policies ?? 0;
    let milestone = false;
    if (!sawPolicies && pols > 0) {
      sawPolicies = true;
      milestone = true;
    }
    while (nextThreshIdx < thresholds.length && r.score >= thresholds[nextThreshIdx]!) {
      milestone = true;
      nextThreshIdx++;
    }
    if ((r.orders_settled ?? 0) >= 3) milestone = true;
    return {
      day: r.day,
      score: r.score,
      wealth: r.wealth,
      buildingsValue: r.components?.buildings ?? 0,
      workers: r.workers ?? 0,
      policies: pols,
      ordersSettled: r.orders_settled ?? 0,
      refusals: r.refusals ?? 0,
      milestone,
    };
  });
}

async function loadTimelineSummary(sourceId: string, totalDays: number): Promise<TimelineDayPoint[]> {
  if (!sourceId || sourceId === "auto") return [];
  if (sourceId.startsWith("synthetic:")) {
    const maxDay = Math.max(1, totalDays);
    const step = maxDay > 24 ? Math.ceil(maxDay / 24) : 1;
    const days: number[] = [];
    for (let d = 1; d <= maxDay; d += step) days.push(d);
    if (days[days.length - 1] !== maxDay) days.push(maxDay);
    const frames = await Promise.all(days.map((d) => loadResearchDay(sourceId, d)));
    return frames.map((f, idx) => ({
      day: f.day,
      score: f.score,
      wealth: f.agents.reduce((s, a) => s + a.wealth, 0),
      buildingsValue: f.totalBuildings,
      workers: f.agents.reduce((s, a) => s + a.workers, 0),
      policies: f.totalPolicies,
      ordersSettled: 0,
      refusals: f.totalRefusalsToday,
      milestone: idx === 0 || idx === frames.length - 1 || f.totalPolicies > (frames[idx - 1]?.totalPolicies ?? 0) + 8,
    }));
  }
  let rows: RawSummaryTimelineRow[] = [];
  if (isCommunitySourceId(sourceId)) {
    const slug = sourceId.slice("cities/".length).split("/")[0] ?? "";
    const res = await fetch(resolvePublicUrl(`/cities/${encodeURIComponent(slug)}/cache/export/observer/aggregates/daily_summary.json`), { cache: "no-store" });
    if (res.ok) {
      const parsed = (await res.json()) as { days?: RawSummaryTimelineRow[] } | RawSummaryTimelineRow[];
      rows = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.days) ? parsed.days : []);
    }
  } else {
    const run = await openCachedRun(sourceId);
    rows = [...run.summary];
  }
  return mapSummaryRowsToTimelinePoints(rows);
}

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

function ViewIcon({ id }: { id: InfoView }) {
  if (id === "city") {
    return (
      <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true">
        <path d="M2 15h14v-1.5H2zm1.5-2.5V7l3-2.5L9.5 7v5.5h-2v-3h-2v3zm7 0V4.5L13 3l2.5 1.5v8h-1.8v-2.2h-1.4v2.2z" fill="currentColor" />
      </svg>
    );
  }
  if (id === "policies") {
    return (
      <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true">
        <rect x="2.5" y="9.5" width="3.5" height="6" rx="0.6" fill="currentColor" opacity="0.65" />
        <rect x="7.2" y="6" width="3.5" height="9.5" rx="0.6" fill="currentColor" opacity="0.85" />
        <rect x="12" y="2.5" width="3.5" height="13" rx="0.6" fill="currentColor" />
      </svg>
    );
  }
  if (id === "signals") {
    return (
      <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true">
        <circle cx="9" cy="9" r="2.2" fill="currentColor" />
        <path d="M5.4 5.4a5.1 5.1 0 0 0 0 7.2M12.6 5.4a5.1 5.1 0 0 1 0 7.2M3 3a8.5 8.5 0 0 0 0 12M15 3a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
      </svg>
    );
  }
  if (id === "trade") {
    return (
      <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true">
        <path d="M2 11.5h10.5l1.8-4.5H5.5L4.5 5H2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
        <circle cx="6.2" cy="14" r="1.5" fill="currentColor" />
        <circle cx="11.8" cy="14" r="1.5" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true">
      <circle cx="9" cy="9" r="5.5" fill="none" stroke="currentColor" stroke-width="1.5" />
      <path d="M9 5.5V9l2.6 1.8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
    </svg>
  );
}

/** Stylized MMORPG Tabletop Meeple Crest SVG in the agent's exact faction roof color with Awake/Asleep aura. */
function MeepleAvatarSvg({
  colorCss,
  awake,
  size = 44,
}: {
  colorCss: string;
  awake: boolean;
  effort?: string;
  size?: number;
}) {
  return (
    <div class={`obs-meeple-crest${awake ? " awake" : " asleep"}`} style={`width:${size}px;height:${size}px;`}>
      <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden="true">
        <defs>
          <radialGradient id={`mHalo-${colorCss.replace("#", "")}-${awake ? "1" : "0"}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color={awake ? "#fbbf24" : "#64748b"} stop-opacity={awake ? "0.34" : "0.22"} />
            <stop offset="100%" stop-color={awake ? "#fbbf24" : "#334155"} stop-opacity="0" />
          </radialGradient>
        </defs>
        <circle cx="24" cy="24" r="22" fill={`url(#mHalo-${colorCss.replace("#", "")}-${awake ? "1" : "0"})`} />
        <circle
          cx="24"
          cy="24"
          r="20"
          fill="rgba(12, 18, 28, 0.72)"
          stroke={awake ? "#fbbf24" : "rgba(148, 163, 184, 0.45)"}
          stroke-width={awake ? "1.6" : "1.2"}
          stroke-dasharray={awake ? undefined : "3 2.5"}
        />
        {/* Ornamental pedestal ring */}
        <ellipse cx="24" cy="39" rx="11.5" ry="2.6" fill="rgba(56, 189, 248, 0.25)" stroke={awake ? "#fbbf24" : "#94a3b8"} stroke-width="0.9" />
        {/* Cloaked Meeple body */}
        <path
          d="M15 37.5 L17.5 26.5 L12.5 24.5 L14.5 20.2 L20 21.6 L24 19.5 L28 21.6 L33.5 20.2 L35.5 24.5 L30.5 26.5 L33 37.5 Z"
          fill={colorCss}
          stroke="rgba(255,255,255,0.42)"
          stroke-width="1"
          stroke-linejoin="round"
        />
        {/* Meeple head */}
        <circle cx="24" cy="14.5" r="5" fill={colorCss} stroke="rgba(255,255,255,0.55)" stroke-width="1" />
        {/* Gilded crown / scroll crest */}
        <path d="M20.2 9.8 L22 7 L24 9 L26 7 L27.8 9.8 Z" fill="#fbbf24" stroke="#78350f" stroke-width="0.6" />
        {/* Sleep crescent moon when asleep */}
        {!awake && (
          <path d="M35.5 9.5a4.5 4.5 0 1 0 3.8 6.8a3.6 3.6 0 1 1 -3.8 -6.8z" fill="#93c5fd" opacity="0.9" />
        )}
      </svg>
    </div>
  );
}

const HOME_PORTRAIT_SRC: Record<HomeBuildingKind, string> = {
  ziggurat: resolvePublicUrl("/brand/buildings/ziggurat.png"),
  citadel: resolvePublicUrl("/brand/buildings/basilica.png"),
  mega: resolvePublicUrl("/brand/buildings/basilica.png"),
  guild: resolvePublicUrl("/brand/buildings/guild_hall.png"),
  house: resolvePublicUrl("/brand/buildings/townhouse.png"),
};

/** Museum-grade Anno/Civ-style painterly architectural miniature portrait with CTA cleanly below artwork. */
function HomeBuildingPortrait({
  kind,
  name,
  onFocus,
}: {
  kind: HomeBuildingKind;
  name: string;
  onFocus: () => void;
}) {
  const src = HOME_PORTRAIT_SRC[kind] ?? HOME_PORTRAIT_SRC.house;
  return (
    <button
      type="button"
      class="obs-home-portrait-frame"
      onClick={onFocus}
      title={`Go to ${name}`}
    >
      <img src={src} alt={name} class="obs-home-portrait-img" />
      <span class="obs-home-portrait-cta">Go to district →</span>
    </button>
  );
}

/** Compact inline SVG trend sparkline for HUD SCORE pill and Visual Economy KPI cards. */
function MiniSparklineSvg({
  values,
  color = "#fbbf24",
  width = 58,
  height = 20,
  currentIdx,
}: {
  values: readonly number[];
  color?: string;
  width?: number;
  height?: number;
  currentIdx?: number;
}) {
  if (values.length < 2) return null;
  const maxV = Math.max(1, ...values);
  const midV = values[Math.floor(values.length / 2)] ?? 1;
  const useLog = maxV / Math.max(1, midV) > 20;
  const px = 2;
  const py = 2.5;
  const xOf = (i: number) => px + (i / Math.max(1, values.length - 1)) * (width - px * 2);
  const yOf = (v: number) => {
    const safe = Math.max(0, v);
    const t = useLog ? Math.log10(safe + 1) / Math.max(0.01, Math.log10(maxV + 1)) : safe / maxV;
    return height - py - t * (height - py * 2);
  };
  const line = values.map((v, i) => `${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`).join(" ");
  const area = `${xOf(0).toFixed(1)},${(height - py).toFixed(1)} ${line} ${xOf(values.length - 1).toFixed(1)},${(height - py).toFixed(1)}`;
  const ci = currentIdx !== undefined ? Math.max(0, Math.min(values.length - 1, currentIdx)) : values.length - 1;
  return (
    <svg class="obs-mini-spark" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <polygon points={area} fill={color} opacity="0.18" />
      <polyline fill="none" stroke={color} stroke-width="1.6" stroke-linejoin="round" points={line} />
      <circle cx={xOf(ci)} cy={yOf(values[ci] ?? 0)} r="2.2" fill={color} />
    </svg>
  );
}

/** Thick SVG Commodity Donut Wheel with center summary readout for the Visual Economy Overview. */
function DonutChartSvg({
  slices,
  centerLabel,
  centerSub,
  size = 112,
}: {
  slices: readonly PieSlice[];
  centerLabel: string;
  centerSub: string;
  size?: number;
}) {
  const nonZero = slices.filter((s) => s.value > 0);
  const total = nonZero.reduce((sum, s) => sum + s.value, 0);
  const r = size / 2 - 11;
  const cx = size / 2;
  const cy = size / 2;
  const circ = 2 * Math.PI * r;
  let offset = 0;

  return (
    <svg class="obs-donut" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-label={`${centerSub}: ${centerLabel}`}>
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="rgba(148,163,184,0.16)" stroke-width="13" />
      {total > 0 && nonZero.map((s) => {
        const seg = (s.value / total) * circ;
        const dashOffset = -offset;
        offset += seg;
        return (
          <circle
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke={s.color}
            stroke-width="13"
            stroke-dasharray={`${Math.max(1, seg - 0.8).toFixed(2)} ${circ.toFixed(2)}`}
            stroke-dashoffset={dashOffset.toFixed(2)}
            transform={`rotate(-90 ${cx} ${cy})`}
          >
            <title>{`${s.label}: ${s.value.toLocaleString("en-US")} (${Math.round((s.value / total) * 100)}%)`}</title>
          </circle>
        );
      })}
      <text x={cx} y={cy - 2} text-anchor="middle" class="obs-donut-val">{centerLabel}</text>
      <text x={cx} y={cy + 12} text-anchor="middle" class="obs-donut-sub">{centerSub}</text>
    </svg>
  );
}

/** Compact Cities: Skylines Info-View Legend & Metric Card (top-left normally, right-pane docked in Split Compare). */
function InfoViewLegendCard({
  view,
  policyMetric,
  cartFilter,
  signalFilter,
  tradeProducerGood,
  showTrafficInAnalysis,
  frame,
  telemetry,
  selectedAgentName,
  splitCompare,
  splitRatio,
  railLeftOffset,
  rightInspectorKind,
  onMetric,
  onCartFilter,
  onSignalFilter,
  onTradeProducer,
  onToggleTraffic,
  onClose,
}: {
  view: InfoView;
  policyMetric: PolicyMetric;
  cartFilter: CartFilterMode;
  signalFilter: SignalFilterMode;
  tradeProducerGood: TradeProducerGood;
  showTrafficInAnalysis: boolean;
  frame: ResearchDayFrame | null;
  telemetry: (ObservatoryTelemetry & { signalsEdgesTotal?: number; signalsEdgesDrawn?: number }) | null;
  selectedAgentName?: string | null;
  splitCompare: boolean;
  splitRatio: number;
  railLeftOffset: number;
  rightInspectorKind: "none" | "cart" | "building" | "agent";
  onMetric: (m: PolicyMetric) => void;
  onCartFilter: (f: CartFilterMode) => void;
  onSignalFilter: (f: SignalFilterMode) => void;
  onTradeProducer: (g: TradeProducerGood) => void;
  onToggleTraffic: (show: boolean) => void;
  onClose: () => void;
}) {
  if (view === "city") return null;

  const [collapsedInSplit, setCollapsedInSplit] = useState(false);
  const [rightDockCollapsed, setRightDockCollapsed] = useState(false);
  const eventsUnavailable = Boolean(frame?.eventsUnavailable);
  const pStats = useMemo(() => policyMetricStats(frame, policyMetric), [frame, policyMetric]);
  const tradeMix = useMemo(() => commodityMixOf(frame?.carts ?? [], cartFilter), [frame?.carts, cartFilter]);
  const tradeSlices = useMemo(() => rollupPieSlices(tradeMix.slices, 6), [tradeMix.slices]);
  const sigCounts = useMemo(() => signalLayerCounts(frame), [frame]);
  const policyCarts = useMemo(() => frame?.carts.filter((c) => c.by === "policy").length ?? 0, [frame]);
  const totalRoutes = frame?.carts.length ?? 0;
  const totalLedgerLegs = useMemo(
    () => (frame?.carts ?? []).reduce((s, c) => s + (c.eventCount ?? 1), 0),
    [frame],
  );
  const handCarts = totalRoutes - policyCarts;

  const [viewportWidth, setViewportWidth] = useState<number>(() => (typeof window !== "undefined" ? window.innerWidth : 1440));
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const clampedRatio = clampSplitRatio(splitRatio);
  const splitPct = (clampedRatio * 100).toFixed(2);
  const rightPanePct = ((1 - clampedRatio) * 100).toFixed(2);
  const vw = viewportWidth;
  const rightPanePx = (1 - clampedRatio) * vw;
  const isSplitNarrow = splitCompare && clampedRatio > 0.7;
  const tightWithInspector = splitCompare && rightInspectorKind !== "none" && rightPanePx < 780;
  const dockBottomInSplit = tightWithInspector && (rightInspectorKind === "cart" || rightInspectorKind === "building");
  const compactPillInSplit = tightWithInspector && rightInspectorKind === "agent" && !collapsedInSplit;
  // Sol R3 P1-2: Guarantee mathematically 0px overlap between expanded legend and right 404px Agent Inspector at all split ratios.
  const rightAvailBesideAgentInspector = rightPanePx - 446;
  const dockLeftInSplit = splitCompare && rightInspectorKind === "agent" && rightAvailBesideAgentInspector < 280;
  const constrainRightForAgentInspector = splitCompare && rightInspectorKind === "agent" && rightAvailBesideAgentInspector >= 280;
  const viewLabel = INFO_VIEWS.find((v) => v.id === view)?.label ?? "Lens";

  // Reset manual expand/collapse whenever exiting tight agent-drawer Split state or exiting Split Compare
  useEffect(() => {
    if (!(tightWithInspector && rightInspectorKind === "agent")) setCollapsedInSplit(false);
  }, [tightWithInspector, rightInspectorKind]);
  useEffect(() => {
    if (!splitCompare) setRightDockCollapsed(false);
  }, [splitCompare]);

  const flushRightInSplit = splitCompare && rightInspectorKind === "none";

  if (flushRightInSplit && rightDockCollapsed) {
    return (
      <button
        type="button"
        class="obs-legend-pill is-right-docked"
        style="right:14px;left:auto;top:calc(var(--topnav-bottom, 68px) + 46px);"
        onClick={() => setRightDockCollapsed(false)}
        title={`Expand ${viewLabel} legend`}
        aria-expanded="false"
      >
        <span class="obs-legend-pill-dot" aria-hidden="true" />
        <span>{viewLabel}</span>
        <span aria-hidden="true">▾</span>
      </button>
    );
  }

  if (compactPillInSplit) {
    const pillLeft = dockLeftInSplit
      ? railLeftOffset
      : Math.max(railLeftOffset, Math.min(vw - 560, Math.round(clampedRatio * vw) + 10));
    return (
      <button
        type="button"
        class="obs-legend-pill"
        style={`left:${pillLeft}px;top:calc(var(--topnav-bottom, 68px) + 82px);`}
        onClick={() => setCollapsedInSplit(true)}
        title={`Expand ${viewLabel} legend`}
      >
        <span>{viewLabel}</span>
        <span>▾</span>
      </button>
    );
  }

  const cardStyle = splitCompare
    ? flushRightInSplit
      ? `right:14px;left:auto;width:min(264px, calc(${rightPanePct}% - 22px));top:calc(var(--topnav-bottom, 68px) + 46px);max-height:calc(100vh - var(--topnav-bottom, 68px) - var(--dock-h, 114px) - 58px);overflow-y:auto;`
      : dockBottomInSplit
        ? `left:calc(${splitPct}% + 10px);width:min(252px, calc(${rightPanePct}% - 20px));top:auto;bottom:146px;`
        : dockLeftInSplit
          ? `left:${railLeftOffset}px;width:min(252px, calc(${splitPct}% - ${railLeftOffset + 14}px));top:calc(var(--topnav-bottom, 68px) + 82px);max-height:calc(100vh - var(--topnav-bottom, 68px) - 234px);overflow-y:auto;`
          : constrainRightForAgentInspector
            ? `left:calc(${splitPct}% + 12px);width:min(252px, calc(${rightPanePct}% - 446px));top:calc(var(--topnav-bottom, 68px) + 82px);max-height:calc(100vh - var(--topnav-bottom, 68px) - 234px);overflow-y:auto;`
            : isSplitNarrow
              ? `left:calc(${splitPct}% + 10px);width:min(252px, calc(${rightPanePct}% - 20px));top:calc(var(--topnav-bottom, 68px) + 82px);max-height:calc(100vh - var(--topnav-bottom, 68px) - 234px);overflow-y:auto;`
              : `left:calc(${splitPct}% + 12px);width:min(252px, calc(${rightPanePct}% - 24px));top:calc(var(--topnav-bottom, 68px) + 82px);max-height:calc(100vh - var(--topnav-bottom, 68px) - 234px);overflow-y:auto;`
    : `left:${railLeftOffset}px;`;

  return (
    <section
      class={`obs-legend-card v-${view}${splitCompare ? " in-split" : ""}${flushRightInSplit ? " is-right-docked" : ""}${isSplitNarrow ? " in-split-narrow" : ""}${dockBottomInSplit ? " split-dock-bottom" : ""}`}
      style={cardStyle}
      aria-label="Info-View Legend"
    >
      <header class="obs-card-head">
        <h3>{viewLabel}</h3>
        <div class="obs-head-actions">
          {flushRightInSplit && (
            <button
              type="button"
              class="obs-x obs-legend-collapse-btn"
              onClick={() => setRightDockCollapsed(true)}
              aria-label={`Collapse ${viewLabel} legend`}
              title="Collapse legend to compact pill"
            >
              ▴
            </button>
          )}
          {tightWithInspector && rightInspectorKind === "agent" && (
            <button type="button" class="obs-x" onClick={() => setCollapsedInSplit(false)} aria-label="Collapse legend" title="Collapse legend">▴</button>
          )}
          <button type="button" class="obs-x" onClick={onClose} aria-label="Return to City view">×</button>
        </div>
      </header>

      {view === "policies" && (
        <div class="obs-legend-body">
          <div class="eridu-house-legend" aria-label="Policy density color scale">
            <div class="eridu-house-legend-head">
              <span>District Color</span>
              <span>Policy Density Ramp</span>
            </div>
            <div class="eridu-color-rule">One scale: active metric below (not agent name)</div>
            <div class="eridu-ramp-bar" style="height:8px;border-radius:999px;background:linear-gradient(90deg,#d8cfc4 0%,#d9a75c 38%,#c85a32 74%,#9b2c1a 100%);margin:5px 0 4px;" aria-hidden="true" />
            <div class="eridu-house-legend-grid">
              <span class="eridu-house-swatch"><i style="background:#d8cfc4" />0 (None)</span>
              <span class="eridu-house-swatch"><i style="background:#d9a75c" />Low</span>
              <span class="eridu-house-swatch"><i style="background:#c85a32" />High</span>
              <span class="eridu-house-swatch"><i style="background:#9b2c1a" />Peak</span>
            </div>
          </div>
          <div class="obs-metric-tabs" role="group" aria-label="Policy Density metric">
            {POLICY_METRICS.map((m) => (
              <button
                type="button"
                aria-pressed={policyMetric === m.id}
                onClick={() => onMetric(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>
          <div class="obs-stat-strip">
            <span>Total: <b>{formatCompact(pStats.total)}</b></span>
            <span>Avg: <b>{pStats.avg.toFixed(1)}</b></span>
            <span>Max: <b>{formatCompact(pStats.max)}</b></span>
          </div>
          <label class="obs-inline-toggle">
            <input
              type="checkbox"
              checked={showTrafficInAnalysis}
              onChange={(e) => onToggleTraffic((e.currentTarget as HTMLInputElement).checked)}
            />
            <span>Show city movement</span>
          </label>
        </div>
      )}

      {view === "signals" && (
        <div class="obs-legend-body">
          <div class="eridu-house-legend" aria-label="House signal roles">
            <div class="eridu-house-legend-head">
              <span>District Color</span>
              <span>Net Signal Role</span>
            </div>
            <div class="eridu-color-rule">Districts = signal role (not agent name)</div>
            <div class="eridu-house-legend-grid">
              <span class="eridu-house-swatch"><i style="background:#d8a956" />Net Source</span>
              <span class="eridu-house-swatch"><i style="background:#c85a32" />Net Reader</span>
              <span class="eridu-house-swatch"><i style="background:#6b7db3" />Balanced Hub</span>
              <span class="eridu-house-swatch"><i style="background:#38bdf8" />Self-Signal</span>
            </div>
          </div>
          <div class="obs-metric-tabs sig-filter-tabs" role="group" aria-label="Signal sensing layer filter">
            {SIGNAL_FILTER_OPTIONS.map((opt) => (
              <button
                type="button"
                aria-pressed={signalFilter === opt.id}
                onClick={() => onSignalFilter(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <div class="obs-stat-strip wrap">
            <span>Direct: <b>{eventsUnavailable ? "—" : sigCounts.direct}</b></span>
            <span>Market: <b>{eventsUnavailable ? "—" : sigCounts.market}</b></span>
            <span>Orders/Port: <b>{eventsUnavailable ? "—" : sigCounts.orders + sigCounts.traders}</b></span>
            <span>Beacons: <b>{eventsUnavailable ? "—" : sigCounts.selfBeacons}</b></span>
            {!eventsUnavailable && sigCounts.broken > 0 && <span class="bad">Broken: <b>{sigCounts.broken}</b></span>}
          </div>
          {selectedAgentName ? (
            <div class="obs-sig-coverage focused">
              Focused on <b>{selectedAgentName}</b> — showing all outgoing &amp; incoming links
            </div>
          ) : (() => {
            const total = telemetry?.signalsEdgesTotal ?? sigCounts.totalEdges;
            const drawn = telemetry?.signalsEdgesDrawn;
            if (drawn !== undefined && total > 0 && drawn < total) {
              return (
                <div class="obs-sig-coverage">
                  Showing <b>{drawn}</b> of <b>{total}</b> corridors — click any agent to show all its links
                </div>
              );
            }
            return null;
          })()}
          <ul class="obs-key-list">
            <li><i class="sw-line cyan" />Direct cross-agent signals &amp; library imports</li>
            <li><i class="sw-line violet" />Market, listing &amp; request reads</li>
            <li><i class="sw-line gold" />Castle order sensing</li>
            <li><i class="sw-line teal" />Harbor trader sensing</li>
            <li class="obs-key-sep" aria-hidden="true" />
            <li>
              <svg class="sw-glyph" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <circle cx="8" cy="8" r="6.5" fill="rgba(56,189,248,0.22)" />
                <circle cx="8" cy="8" r="4" fill="#38bdf8" stroke="#e0f2fe" stroke-width="1" />
              </svg>
              <span>Source HQ (FROM)</span>
            </li>
            <li>
              <svg class="sw-glyph" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <circle cx="8" cy="8" r="5.4" fill="none" stroke="#c084fc" stroke-width="2.1" />
              </svg>
              <span>Destination HQ (TO)</span>
            </li>
            <li>
              <svg class="sw-glyph" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <polygon points="8,1.5 14,8 8,14.5 2,8" fill="#fbbf24" stroke="#fef3c7" stroke-width="1" />
              </svg>
              <span>Self-Signal HQ Beacon</span>
            </li>
            <li>
              <svg class="sw-glyph" viewBox="0 0 22 14" width="18" height="12" aria-hidden="true">
                <line x1="1" y1="4" x2="21" y2="4" stroke="#38bdf8" stroke-width="2.2" stroke-linecap="round" />
                <line x1="1" y1="10.5" x2="21" y2="10.5" stroke="#c084fc" stroke-width="2" stroke-dasharray="3.5 2.5" stroke-linecap="round" />
              </svg>
              <span>Focused agent: solid out · dashed in</span>
            </li>
            {sigCounts.broken > 0 && <li><i class="sw-line red" />Broken / missing signal reference</li>}
          </ul>
          <label class="obs-inline-toggle">
            <input
              type="checkbox"
              checked={showTrafficInAnalysis}
              onChange={(e) => onToggleTraffic((e.currentTarget as HTMLInputElement).checked)}
            />
            <span>Show city movement</span>
          </label>
        </div>
      )}

      {view === "trade" && (
        <div class="obs-legend-body">
          {/* Colored Houses Legend (Origin vs Destination vs Hub vs Inactive!) */}
          <div class="eridu-house-legend" aria-label="Trade route house color key">
            <div class="eridu-house-legend-head">
              <span>District Color</span>
              <span>Net Trade Flow</span>
            </div>
            <div class="eridu-color-rule">Districts = net flow (not agent name) · Lines = good transferred (E2 non-spatial)</div>
            <div class="eridu-house-legend-grid">
              <span class="eridu-house-swatch"><i style="background:#2d8a7e" />Net Exporter</span>
              <span class="eridu-house-swatch"><i style="background:#c85a32" />Net Importer</span>
              <span class="eridu-house-swatch"><i style="background:#6b7db3" />Balanced Hub</span>
              <span class="eridu-house-swatch"><i style="background:#d8cfc4" />Inactive</span>
            </div>
          </div>

          {/* Calm Solid Policy Automation Gauge */}
          <div class="obs-flow-gauge">
            <div class="obs-flow-top">
              <span>Policy-driven routes</span>
              <b>{eventsUnavailable ? "— (events unavailable)" : `${policyCarts} of ${totalRoutes} (${tradeMix.policyPct}%)`}</b>
            </div>
            <div class="obs-flow-solid-track">
              <i style={`width:${eventsUnavailable ? 0 : tradeMix.policyPct}%`} />
            </div>
          </div>

          {/* Cart Dispatch Filter */}
          <div class="obs-cart-filters" role="group" aria-label="Cart dispatch filter">
            {([
              ["all", `All (${eventsUnavailable ? "—" : (frame?.carts.length ?? 0)})`],
              ["policy", `Policy (${eventsUnavailable ? "—" : policyCarts})`],
              ["hand", `Direct (${eventsUnavailable ? "—" : handCarts})`],
            ] as const).map(([id, lbl]) => (
              <button
                type="button"
                class="obs-chk-btn"
                aria-pressed={cartFilter === id}
                onClick={() => onCartFilter(id)}
              >
                <span class="chk-box" />
                <span>{lbl}</span>
              </button>
            ))}
          </div>

          {/* Producer Highlight Toggle */}
          <div class="obs-prod-block">
            <div class="obs-trade-head">
              <span>Highlight Producers</span>
              <b>{tradeProducerGood === "none" ? "Off" : tradeProducerGood === "all" ? "All goods" : tradeProducerGood}</b>
            </div>
            <div class="obs-prod-chips" role="group" aria-label="Highlight producer buildings by good">
              {TRADE_PRODUCER_OPTIONS.map((opt) => (
                <button
                  type="button"
                  class="obs-prod-btn"
                  aria-pressed={tradeProducerGood === opt.id}
                  onClick={() => onTradeProducer(opt.id)}
                >
                  {opt.color && <i style={`background:${opt.color}`} />}
                  <span>{opt.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Dynamic Trade Route Color Legend (driven from ALL active rendered routes including Furniture!) */}
          <div class="obs-trade-legend" aria-label="Trade route color key">
            {(() => {
              const activeGoods = [...new Set((frame?.carts ?? []).map((c) => c.good.toLowerCase()))];
              const baseGoods = TRADE_PRODUCER_OPTIONS.filter((o) => !!o.color).map((o) => o.id);
              const merged = [...new Set([...activeGoods, ...baseGoods])];
              return merged.map((g) => (
                <span key={g} class={tradeProducerGood === g ? "is-hi" : undefined}>
                  <i style={`background:${commodityColor(g)}`} />
                  {g[0]!.toUpperCase() + g.slice(1)}
                </span>
              ));
            })()}
          </div>

          {/* Crisp Sorted Horizontal Commodity Bars */}
          <div class="obs-trade-head">
            <span>Transferred today · Day {frame?.day ?? 0}</span>
            <b>{eventsUnavailable ? "—" : `${formatCompact(tradeMix.totalQty)} units`}</b>
          </div>
          {!eventsUnavailable && totalRoutes > 0 && (
            <div class="obs-trade-unit-sub">
              <span>{totalRoutes} {totalRoutes === 1 ? "route" : "routes"} · {totalLedgerLegs} {totalLedgerLegs === 1 ? "ledger leg" : "ledger legs"}</span>
            </div>
          )}
          <div class="obs-trade-bars">
            {eventsUnavailable ? (
              <span class="obs-muted">Event data unavailable — live cart cargo suppressed.</span>
            ) : tradeSlices.length === 0 ? (
              <span class="obs-muted">No carts matching filter.</span>
            ) : (() => {
              const maxSlice = Math.max(1, ...tradeSlices.map((s) => s.value));
              return tradeSlices.map((s) => (
                <div class="obs-trade-bar-row">
                  <span class="tb-name"><i style={`background:${s.color}`} />{s.label}</span>
                  <div class="tb-track">
                    <i style={`width:${Math.max(4, (s.value / maxSlice) * 100).toFixed(1)}%;background:${s.color}`} />
                  </div>
                  <b class="tb-val">{formatCompact(s.value)}</b>
                </div>
              ));
            })()}
          </div>
          <p class="obs-hint">Click any transfer route or cart to inspect daily recorded transfers (illustrative layout; non-spatial E2).</p>
        </div>
      )}

      {view === "awake" && (
        <div class="obs-legend-body">
          <div class="eridu-color-rule" style="margin-bottom:4px;">District color = deliberation state (not agent name)</div>
          <div class="obs-stat-strip">
            <span>Awake: <b>{frame?.awakeCount ?? 0}</b></span>
            <span>Asleep: <b>{frame?.asleepCount ?? 0}</b></span>
          </div>
          {frame && frame.agentCount > 0 && (
            <div class="obs-ratio-bar" aria-hidden="true">
              <i class="r-awake" style={`width:${(frame.awakeCount / frame.agentCount) * 100}%`} />
              <i class="r-asleep" style={`width:${(frame.asleepCount / frame.agentCount) * 100}%`} />
            </div>
          )}
          <ul class="obs-key-list">
            <li><i class="sw-box amber" />Awake — active reasoning turn</li>
            <li><i class="sw-box slate" />Asleep — running automated policies</li>
            <li><i class="sw-box coral" />Early signal / error wake</li>
          </ul>
          <p class="obs-hint">Column height reflects daily compute spent per district.</p>
        </div>
      )}
    </section>
  );
}

const ARCHIVE_LAB_FILTERS: readonly { id: RunArchiveLabFilter; label: string; logo?: string }[] = [
  { id: "all", label: "All Runs" },
  { id: "openai", label: "OpenAI", logo: resolvePublicUrl("/brand/models/openai.svg") },
  { id: "google", label: "DeepMind", logo: resolvePublicUrl("/brand/models/gemini-color.svg") },
  { id: "anthropic", label: "Anthropic", logo: resolvePublicUrl("/brand/models/claude-color.svg") },
  { id: "thinkingmachines", label: "Thinking Machines", logo: resolvePublicUrl("/brand/models/thinkingmachines.svg") },
  { id: "synthetic", label: "Stress Benchmarks", logo: resolvePublicUrl("/brand/eridu-sunburst-128.png") },
];

const ARCHIVE_SCALES: readonly { id: RunArchiveScaleFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "20", label: "20 Agents" },
  { id: "10", label: "10 Agents" },
  { id: "5", label: "5 Agents" },
  { id: "3", label: "3 Agents" },
];

const ARCHIVE_SORTS: readonly { id: RunArchiveSort; label: string }[] = [
  { id: "score", label: "Day 100 Score" },
  { id: "newest", label: "Newest" },
  { id: "model", label: "Model" },
  { id: "scale", label: "Team Size" },
];

/** Flagship ERiDU v11 Simulation Archive / Run Chooser Modal (hotkey R): Editorial Stories + Compact Global-Log Research Table. */
function RunArchiveModal({
  runs,
  activeSourceId,
  loadedSeriesMap,
  failedAfterlifeMap,
  catalogError = null,
  onRetryCatalog,
  onSelectRun,
  onOpenFindings,
  onClose,
}: {
  runs: readonly RunOption[];
  activeSourceId: string;
  loadedSeriesMap?: ReadonlyMap<string, MaybeValidatedSeries>;
  failedAfterlifeMap?: ReadonlyMap<string, string | UnavailableContinuationInfo>;
  catalogError?: string | null;
  onRetryCatalog?: () => void;
  onSelectRun: (run: RunOption) => void;
  onOpenFindings: () => void;
  onClose: () => void;
}) {
  const [lab, setLab] = useState<RunArchiveLabFilter>("all");
  const [scale, setScale] = useState<RunArchiveScaleFilter>("all");
  const [hideSmoke, setHideSmoke] = useState(true);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<RunArchiveSort>("score");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useModalFocusTrap(dialogRef, true, onClose);
  useEffect(() => {
    searchInputRef.current?.focus();
  }, []);

  const runSummary = useMemo(() => countRuns(runs), [runs]);
  const enrichedAll = runSummary.enriched;
  const visibleRuns = useMemo(
    () => filterAndSortRuns(runs, { lab, scale, hideSmoke, search, sort }),
    [runs, lab, scale, hideSmoke, search, sort],
  );
  const counts = useMemo(
    () => computeArchiveCounts(runs, visibleRuns.length, hideSmoke),
    [runs, visibleRuns.length, hideSmoke],
  );
  const labCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of enrichedAll) {
      if (hideSmoke && r.isSmoke && r.labId !== "synthetic") continue;
      map.set(r.labId, (map.get(r.labId) ?? 0) + 1);
    }
    return map;
  }, [enrichedAll, hideSmoke]);

  // ONE global log scale across the entire archive — never rescales when switching filters!
  const { globalMinScore, globalMaxScore } = useMemo(() => {
    const scores = enrichedAll.map((r) => r.finalScore).filter((s) => s > 0);
    return {
      globalMinScore: scores.length ? Math.min(...scores) : 100,
      globalMaxScore: scores.length ? Math.max(...scores) : 14_000_000,
    };
  }, [enrichedAll]);

  // Dynamically derive ALL 3 Editorial Story Cards strictly from resolved/validated continuations (ZERO stale catalog scores!)
  const storyCards = useMemo(() => {
    const aiRuns = runSummary.aiLabRuns.filter((r) => r.finalScore > 0);
    const resolvedScoreOf = (r: EnrichedRunOption) => {
      const disp = resolveArchiveRunDisplay(r, loadedSeriesMap?.get(r.name), failedAfterlifeMap?.get(r.name));
      return disp.isValid && !disp.loadFailed && disp.score != null ? disp.score : r.finalScore;
    };
    const byScore = [...aiRuns].sort((a, b) => resolvedScoreOf(b) - resolvedScoreOf(a));
    const featured = byScore[0] ?? null;
    const featuredCellCount = featured
      ? aiRuns.filter((r) => r.modelName === featured.modelName && r.agents === featured.agents).length
      : 0;
    const featuredN10Runs = featured
      ? aiRuns.filter((r) => r.modelName === featured.modelName && r.agents === 10)
      : [];
    const featuredN10Median = featuredN10Runs.length
      ? computeMedian(featuredN10Runs.map((r) => r.finalScore))
      : 0;
    const featuredN10Count = featuredN10Runs.length;

    // Best small-team (3 agents) afterlife multiplier breakout (valid continuations only!)
    const smallWithAfter = aiRuns
      .filter((r) => {
        if (r.agents !== 3) return false;
        const disp = resolveArchiveRunDisplay(r, loadedSeriesMap?.get(r.name), failedAfterlifeMap?.get(r.name));
        return disp.isValid && !disp.loadFailed && !disp.catalogMismatch && disp.score != null && disp.score > r.finalScore;
      })
      .sort((a, b) => {
        const sa = resolveArchiveRunDisplay(a, loadedSeriesMap?.get(a.name), failedAfterlifeMap?.get(a.name)).score ?? 0;
        const sb = resolveArchiveRunDisplay(b, loadedSeriesMap?.get(b.name), failedAfterlifeMap?.get(b.name)).score ?? 0;
        return (sb / b.finalScore) - (sa / a.finalScore);
      });
    const breakout = smallWithAfter[0] ?? aiRuns.find((r) => r.agents === 3) ?? null;

    // Notable verified protocol-stop run (strictly afterlifeStallVerified === true, NEVER unverified incomplete!)
    const stalled = aiRuns
      .filter((r) => {
        const pub = resolvePublishedContinuationSummary(r, loadedSeriesMap?.get(r.name), failedAfterlifeMap?.get(r.name));
        return pub.isValid && !pub.loadFailed && pub.stallVerified && pub.lastDay != null && pub.lastDay < pub.targetDay;
      })
      .sort((a, b) => b.finalScore - a.finalScore)[0] ?? null;

    return { featured, featuredCellCount, featuredN10Median, featuredN10Count, breakout, stalled };
  }, [runSummary.aiLabRuns, loadedSeriesMap, failedAfterlifeMap]);

  const copyRunLink = async (e: Event, run: EnrichedRunOption) => {
    e.stopPropagation();
    const url = buildDeepLinkUrl(`${location.origin}${location.pathname}`, { run: run.name });
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(run.id);
      window.setTimeout(() => setCopiedId((cur) => (cur === run.id ? null : cur)), 1600);
    } catch {
      // Only confirm Copied! after clipboard write actually resolves
    }
  };

  return (
    <div class="obs-modal-backdrop" onClick={onClose}>
      <div ref={dialogRef} tabIndex={-1} class="obs-archive-modal" role="dialog" aria-modal="true" aria-label="ERiDU v11 Simulation Archive" onClick={(e) => e.stopPropagation()}>
        <header class="obs-archive-head">
          <div class="obs-archive-brand">
            <img src={resolvePublicUrl("/brand/eridu-logo-sm.png")} alt="Project ERiDU" class="obs-archive-tablet" />
            <div class="obs-archive-title-col">
              <div class="obs-archive-title-row">
                <h2>SIMULATION ARCHIVE</h2>
                <span class="obs-ver-badge">ERiDU v11</span>
              </div>
              <small>
                <b>{counts.aiLabRuns}</b> AI-lab runs · {counts.aiLabCount} AI Labs
                {counts.benchmarkCount > 0 ? ` · ${counts.benchmarkCount} stress benchmarks` : ""}
                {counts.smokeCount > 0 ? ` · ${counts.smokeCount} smoke tests (${hideSmoke ? "hidden" : "shown"})` : ""}
                {" · "}Showing <b>{counts.showing}</b> of {counts.totalPool}
              </small>
            </div>
          </div>
          <div class="obs-archive-head-right">
            <button
              type="button"
              class="obs-archive-findings-btn"
              onClick={() => { onClose(); onOpenFindings(); }}
              title="Open Empirical Findings paper & figures (F)"
            >
              Findings (F) →
            </button>
            <input
              ref={searchInputRef}
              type="search"
              class="obs-archive-search"
              placeholder="Search model, seed, regime, run ID…"
              aria-label="Search simulation archive"
              value={search}
              onInput={(e) => setSearch((e.currentTarget as HTMLInputElement).value)}
            />
            <button type="button" class="obs-x" onClick={onClose} aria-label="Close Simulation Archive">×</button>
          </div>
        </header>

        {/* 3 Dynamic Editorial Story Cards (zero hardcoded scores; strictly obeys live/server validation) */}
        <div class="obs-story-strip">
          {storyCards.featured && (() => {
            const r = storyCards.featured;
            const disp = resolveArchiveRunDisplay(r, loadedSeriesMap?.get(r.name), failedAfterlifeMap?.get(r.name));
            const headScore = disp.isValid && !disp.loadFailed && disp.score != null ? fmtStat(disp.score) : fmtStat(r.finalScore);
            return (
              <button
                type="button"
                class="obs-story-card"
                onClick={() => { onSelectRun(r); onClose(); }}
              >
                <span class="sc-eyebrow">
                  Featured Run · {r.agents ?? "?"} agents{storyCards.featuredCellCount === 1 ? " · n=1 seed" : ` · n=${storyCards.featuredCellCount} seeds`}
                </span>
                <b>
                  {r.modelShort} ({r.agents ?? "?"} agents) · {headScore}
                  {disp.loadFailed
                    ? disp.unavailableKind === "missing" ? " · Missing (404)" : " · Load failed"
                    : !disp.isValid ? " · Invalid" : disp.catalogMismatch ? " · Mismatch" : ""}
                </b>
                <small>
                  Reaches {fmtStat(r.finalScore)} by D100
                  {disp.loadFailed
                    ? disp.unavailableKind === "missing"
                      ? " · Continuation missing (HTTP 404)"
                      : " · Continuation unavailable (load failed)"
                    : disp.isValid && disp.score != null
                      ? ` → ${fmtStat(disp.score)} by D${disp.lastDay ?? disp.targetDay} (0 LLM calls${disp.catalogMismatch ? " · Catalog Mismatch" : ""})`
                      : disp.hasContinuation && !disp.isValid
                        ? " · Continuation invalid (D400 score withheld)"
                        : ""}
                  {storyCards.featuredN10Median > 0 ? ` · ${r.modelShort} 10-agent median: ${fmtStat(storyCards.featuredN10Median)}, n=${storyCards.featuredN10Count}` : ""}.
                </small>
              </button>
            );
          })()}
          {storyCards.breakout && (() => {
            const r = storyCards.breakout;
            const disp = resolveArchiveRunDisplay(r, loadedSeriesMap?.get(r.name), failedAfterlifeMap?.get(r.name));
            const mult = r.finalScore > 0 && disp.isValid && !disp.loadFailed && disp.score != null
              ? Math.round(disp.score / r.finalScore)
              : null;
            return (
              <button
                type="button"
                class="obs-story-card"
                onClick={() => { onSelectRun(r); onClose(); }}
              >
                <span class="sc-eyebrow">Small-Team Breakout · {r.agents ?? 3} agents</span>
                <b>{r.modelShort} ({r.agents ?? 3} agents){mult ? ` · ${mult}×` : ""} Afterlife</b>
                <small>
                  {r.name}: {fmtStat(r.finalScore)} (D100) → {disp.isValid && !disp.loadFailed && disp.score != null ? fmtStat(disp.score) : "—"} (D{disp.lastDay ?? disp.targetDay}){mult ? ` · ${mult}×` : ""} on compiled policies, economy &amp; scheduled traders (0 LLM calls).
                </small>
              </button>
            );
          })()}
          {storyCards.stalled ? (() => {
            const r = storyCards.stalled;
            const disp = resolveArchiveRunDisplay(r, loadedSeriesMap?.get(r.name), failedAfterlifeMap?.get(r.name));
            return (
              <button
                type="button"
                class="obs-story-card accent"
                onClick={() => { onSelectRun(r); onClose(); }}
              >
                <span class="sc-eyebrow">Protocol Stop · {r.agents ?? "?"} agents</span>
                <b>{r.modelShort} ({r.agents ?? "?"} agents) · Stalled D{disp.lastDay ?? r.afterlifeLastDay}</b>
                <small>
                  {r.name} halts at Day {disp.lastDay ?? r.afterlifeLastDay} (10 consecutive days &lt;0.1%/day · {fmtStat(disp.score ?? r.finalScore)}) — contrasting with accelerating machines.
                </small>
              </button>
            );
          })() : (
            <button
              type="button"
              class="obs-story-card accent"
              onClick={() => { onClose(); onOpenFindings(); }}
            >
              <span class="sc-eyebrow">Empirical Paper · 3 Figures</span>
              <b>Cross-Lab Scaling &amp; Regimes →</b>
              <small>
                Compare all {counts.aiLabCount} AI labs across 3–20 agents and Days 100→400 autonomous machine regimes.
              </small>
            </button>
          )}
        </div>

        {/* Official Model Lab Filter Pills */}
        <div class="obs-archive-labs" role="tablist" aria-label="Filter by AI Lab">
          {ARCHIVE_LAB_FILTERS.map((lf) => {
            const cnt = lf.id === "all"
              ? enrichedAll.filter((r) => !(hideSmoke && r.isSmoke && r.labId !== "synthetic")).length
              : (labCounts.get(lf.id) ?? 0);
            if (lf.id !== "all" && cnt === 0) return null;
            return (
              <button
                type="button"
                role="tab"
                class={`obs-lab-pill${lab === lf.id ? " active" : ""}`}
                aria-selected={lab === lf.id}
                onClick={() => setLab(lf.id)}
              >
                {lf.logo && (
                  <img
                    src={lf.logo}
                    alt=""
                    class={`obs-lab-ico${isMonochromeLabLogo(lf.id) ? " mono" : ""}`}
                  />
                )}
                <span>{lf.label}</span>
                <em>{cnt}</em>
              </button>
            );
          })}
        </div>

        {/* Scale, Smoke Filter & Sort Toolbar */}
        <div class="obs-archive-toolbar">
          <div class="obs-scale-seg" role="group" aria-label="Filter by agent count">
            {ARCHIVE_SCALES.map((sc) => (
              <button
                type="button"
                aria-pressed={scale === sc.id}
                onClick={() => setScale(sc.id)}
              >
                {sc.label}
              </button>
            ))}
          </div>

          <label class="obs-smoke-toggle" title={`${counts.smokeCount} short smoke tests in archive`}>
            <input
              type="checkbox"
              checked={hideSmoke}
              onChange={(e) => setHideSmoke((e.currentTarget as HTMLInputElement).checked)}
            />
            <span>Hide Smoke Tests ({counts.smokeCount})</span>
          </label>

          <div class="obs-sort-seg" role="group" aria-label="Sort simulations">
            {ARCHIVE_SORTS.map((st) => (
              <button
                type="button"
                aria-pressed={sort === st.id}
                onClick={() => setSort(st.id)}
              >
                {st.label}
              </button>
            ))}
          </div>
        </div>

        {/* Persistent Catalog Error Banner (independent of direct-run frame loads!) */}
        {catalogError && (
          <div class="obs-catalog-error" role="alert">
            <div>
              <b>Catalog unavailable</b>
              <span>{catalogError}</span>
            </div>
            {onRetryCatalog && (
              <button type="button" class="ab-btn primary" onClick={onRetryCatalog}>
                Retry Catalog
              </button>
            )}
          </div>
        )}

        {/* Compact Sortable Research Table with Global Log10 Score Bars */}
        <div class="obs-archive-body table-mode">
          {visibleRuns.length === 0 ? (
            <div class="obs-archive-empty">
              <p>No simulations match the active filters.</p>
              <button
                type="button"
                class="obs-mini-btn"
                onClick={() => { setLab("all"); setScale("all"); setHideSmoke(false); setSearch(""); }}
              >
                Reset filters
              </button>
            </div>
          ) : (
            <table class="obs-archive-table">
              <thead>
                <tr>
                  <th>Model &amp; Run</th>
                  <th class="num">N</th>
                  <th>Seed</th>
                  <th>Day 100 Score <small>(global log scale)</small></th>
                  <th class="num">Per-Agent</th>
                  <th>Day 400 &amp; Regime</th>
                  <th class="act">Share</th>
                </tr>
              </thead>
              <tbody>
                {visibleRuns.map((r) => {
                  const isActive = r.id === activeSourceId;
                  const barPct = globalLogBarPct(r.finalScore, globalMinScore, globalMaxScore);
                  const perAgent = r.finalScore > 0 && r.agents && r.agents > 0 ? r.finalScore / r.agents : 0;
                  const archDisp = resolveArchiveRunDisplay(r, loadedSeriesMap?.get(r.name), failedAfterlifeMap?.get(r.name));
                  return (
                    <tr
                      key={r.id}
                      data-archive-run={r.name}
                      class={`obs-arch-row${isActive ? " is-active" : ""}${r.isSmoke ? " is-smoke" : ""}`}
                      onClick={() => { onSelectRun(r); onClose(); }}
                    >
                      <td class="col-model">
                        <div class="arch-model-cell">
                          <span class="arch-logo-box" style={`border-color:color-mix(in srgb, ${r.labColor} 45%, rgba(148,163,184,0.22))`}>
                            <img
                              src={r.labLogo}
                              alt={r.labName}
                              class={`arch-logo-img${isMonochromeLabLogo(r.labId) ? " mono" : ""}`}
                            />
                          </span>
                          <div class="arch-model-text">
                            <div class="arch-model-top">
                              <button
                                type="button"
                                class="arch-row-btn"
                                aria-label={`Load ${r.modelName} (${r.name})`}
                                onClick={(e) => { e.stopPropagation(); onSelectRun(r); onClose(); }}
                              >
                                {r.modelName}
                              </button>
                              {isActive && <span class="rc-active-pill">ACTIVE</span>}
                              {isCorpusOnlyRun(r) && (
                                <span
                                  class="rc-tag scenario"
                                  data-corpus-badge="true"
                                  title="Benchmark metrics hydrated from tracked docs/eridu-v11-corpus.json (download local runs/ for 3D replay)"
                                >
                                  Corpus
                                </span>
                              )}
                              {r.isSmoke && <span class="rc-smoke-pill">Smoke</span>}
                              {r.scenario && r.scenario !== "Castle" && <span class="rc-tag scenario">{r.scenario}</span>}
                            </div>
                            <code class="arch-run-id">{r.name}</code>
                          </div>
                        </div>
                      </td>
                      <td class="num col-n">{r.agents ?? "—"}</td>
                      <td class="col-seed">{r.seed ? `#${r.seed}` : "—"}</td>
                      <td class="col-score">
                        <div class="arch-score-wrap">
                          <b>{r.finalScore > 0 ? formatCompact(r.finalScore) : "—"}</b>
                          <div class="arch-log-bar" aria-hidden="true">
                            {barPct > 0 && <i style={`width:${barPct.toFixed(1)}%;background:${r.labColor}`} />}
                          </div>
                        </div>
                      </td>
                      <td class="num col-per">{perAgent > 0 ? formatCompact(perAgent) : "—"}</td>
                      <td class="col-afterlife">
                        <div class="arch-reg-cell">
                          {archDisp.scoreText ? (
                            <b class="arch-d400">{archDisp.scoreText}</b>
                          ) : null}
                          <span class={`obs-regime-badge ${archDisp.badgeCls}`}>{archDisp.badgeLabel}</span>
                        </div>
                      </td>
                      <td class="act">
                        <button
                          type="button"
                          class={`rc-copy-btn${copiedId === r.id ? " copied" : ""}`}
                          onClick={(e) => { void copyRunLink(e, r); }}
                          onKeyDown={(e) => { e.stopPropagation(); }}
                          title="Copy shareable run link"
                        >
                          {copiedId === r.id ? "Copied!" : "Copy"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

/** Colorblind-safe SVG marker glyph (`circle | triangle | square | diamond | down-triangle | cross`) for Findings plots. */
function SvgMarkerGlyph({
  shape,
  cx,
  cy,
  r = 4.4,
  fill,
  stroke,
  strokeWidth = 1.2,
  fillOpacity = 1,
}: {
  shape: ModelMarkerShape | "down-triangle" | "cross";
  cx: number;
  cy: number;
  r?: number;
  fill: string;
  stroke: string;
  strokeWidth?: number;
  fillOpacity?: number;
}) {
  if (shape === "triangle") {
    const pts = `${cx},${cy - r * 1.15} ${cx + r * 1.05},${cy + r * 0.85} ${cx - r * 1.05},${cy + r * 0.85}`;
    return <polygon points={pts} fill={fill} fill-opacity={fillOpacity} stroke={stroke} stroke-width={strokeWidth} class="obs-fig-dot" />;
  }
  if (shape === "down-triangle") {
    const pts = `${cx - r * 1.05},${cy - r * 0.85} ${cx + r * 1.05},${cy - r * 0.85} ${cx},${cy + r * 1.15}`;
    return <polygon points={pts} fill={fill} fill-opacity={fillOpacity} stroke={stroke} stroke-width={strokeWidth} class="obs-fig-dot" />;
  }
  if (shape === "square") {
    const s = r * 1.65;
    return <rect x={cx - s / 2} y={cy - s / 2} width={s} height={s} rx="1" fill={fill} fill-opacity={fillOpacity} stroke={stroke} stroke-width={strokeWidth} class="obs-fig-dot" />;
  }
  if (shape === "diamond") {
    const d = r * 1.22;
    const pts = `${cx},${cy - d} ${cx + d},${cy} ${cx},${cy + d} ${cx - d},${cy}`;
    return <polygon points={pts} fill={fill} fill-opacity={fillOpacity} stroke={stroke} stroke-width={strokeWidth} class="obs-fig-dot" />;
  }
  if (shape === "cross") {
    const d = r * 0.9;
    return (
      <path
        d={`M${cx - d},${cy - d} L${cx + d},${cy + d} M${cx + d},${cy - d} L${cx - d},${cy + d}`}
        stroke={stroke}
        stroke-width={Math.max(1.8, strokeWidth)}
        stroke-linecap="round"
        class="obs-fig-dot"
      />
    );
  }
  return <circle cx={cx} cy={cy} r={r} fill={fill} fill-opacity={fillOpacity} stroke={stroke} stroke-width={strokeWidth} class="obs-fig-dot" />;
}

/** De-overlap vertical label Y positions cleanly inside [minY..maxY] for direct right-end line labels. */
function spreadLabelYs(items: Array<{ id: string; y: number }>, minGap: number, minY: number, maxY: number): Map<string, number> {
  const sorted = [...items].sort((a, b) => a.y - b.y);
  const out = new Map<string, number>();
  let prevY = minY - minGap;
  for (const it of sorted) {
    const nextY = Math.max(minY, Math.max(it.y, prevY + minGap));
    out.set(it.id, nextY);
    prevY = nextY;
  }
  // Push upward gently if the bottom overflowed maxY
  const rev = [...sorted].reverse();
  let nextCap = maxY;
  for (const it of rev) {
    const cur = out.get(it.id)!;
    if (cur > nextCap) {
      out.set(it.id, nextCap);
      nextCap -= minGap;
    } else {
      nextCap = cur - minGap;
    }
  }
  return out;
}

/** Full-Screen ERiDU v11 Empirical Findings Research Page (hotkey F + top of EXPLORE rail). */
function FindingsModal({
  runs,
  activeRunName,
  activeAfterlifeSeries,
  sharedSeriesMap,
  sharedFailedMap,
  onSeriesFetched,
  onSeriesFailed,
  onSelectRun,
  onClose,
}: {
  runs: readonly RunOption[];
  activeRunName?: string | null;
  activeAfterlifeSeries?: AfterlifeSeries | null;
  sharedSeriesMap?: ReadonlyMap<string, AfterlifeSeries>;
  sharedFailedMap?: ReadonlyMap<string, string | UnavailableContinuationInfo>;
  onSeriesFetched?: (entries: ReadonlyArray<readonly [string, AfterlifeSeries]>) => void;
  onSeriesFailed?: (entries: ReadonlyArray<readonly [string, UnavailableContinuationInfo]>) => void;
  onSelectRun: (run: RunOption) => void;
  onClose: () => void;
}) {
  const [methodsOpen, setMethodsOpen] = useState(false);
  const [exclPopoverOpen, setExclPopoverOpen] = useState(false);
  const [fig1PerAgent, setFig1PerAgent] = useState(true);
  const [fig2Indexed, setFig2Indexed] = useState(false);
  const [rulesCohort, setRulesCohort] = useState<string>("all");
  const [copiedBib, setCopiedBib] = useState(false);
  const [hoverTip, setHoverTip] = useState<{ fig: 1 | 2 | 3; xPct: number; yPct: number; title: string; detail: string } | null>(null);
  const [hoveredRunId, setHoveredRunId] = useState<string | null>(null);
  const [fig2HoveredId, setFig2HoveredId] = useState<string | null>(null);
  const [clusterPicker, setClusterPicker] = useState<{
    fig: 1 | 3;
    xPct: number;
    yPct: number;
    items: Array<{ run: EnrichedRunOption; meta: string }>;
  } | null>(null);
  const [fetchedSeriesByRun, setFetchedSeriesByRun] = useState<Record<string, AfterlifeSeries>>({});
  const [failedSeriesByRun, setFailedSeriesByRun] = useState<Record<string, UnavailableContinuationInfo>>({});
  const [unavailableAfterlifeCount, setUnavailableAfterlifeCount] = useState(0);
  const [loadingAfterlife, setLoadingAfterlife] = useState(false);
  const inFlightNamesRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const pendingAfterlifeFetchRef = useRef<Promise<void> | null>(null);
  const effectiveSeriesMapRef = useRef<Map<string, AfterlifeSeries>>(new Map());
  const effectiveFailedMapRef = useRef<Map<string, UnavailableContinuationInfo>>(new Map());
  const dialogRef = useRef<HTMLDivElement>(null);
  const clusterPickerRef = useRef<HTMLDivElement>(null);
  const clusterTriggerRef = useRef<Element | null>(null);
  const fig1Ref = useRef<HTMLElement>(null);
  const fig2Ref = useRef<HTMLElement>(null);
  const fig3Ref = useRef<HTMLElement>(null);

  const closeClusterPicker = useCallback((restoreFocus = true) => {
    setClusterPicker(null);
    if (restoreFocus) {
      const trig = clusterTriggerRef.current;
      window.requestAnimationFrame(() => {
        if (trig && (trig instanceof HTMLElement || trig instanceof SVGElement) && trig.isConnected) {
          trig.focus();
        }
      });
    }
  }, []);

  const handleFindingsEscape = useCallback(() => {
    if (clusterPickerRef.current) {
      closeClusterPicker(true);
      return;
    }
    onClose();
  }, [closeClusterPicker, onClose]);

  useModalFocusTrap(dialogRef, true, handleFindingsEscape);

  // Focus management for .obs-cluster-picker: auto-focus first run button, trap Tab/Shift+Tab, Escape closes ONLY picker & restores focus to clicked marker
  useEffect(() => {
    if (!clusterPicker) return undefined;
    const focusFirst = () => {
      const firstBtn = clusterPickerRef.current?.querySelector<HTMLElement>(".obs-cluster-btn");
      firstBtn?.focus();
    };
    const raf = window.requestAnimationFrame(focusFirst);
    const onKeyCapture = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        closeClusterPicker(true);
        return;
      }
      if (e.key === "Tab") {
        const box = clusterPickerRef.current;
        if (!box) return;
        const focusables = Array.from(box.querySelectorAll<HTMLElement>("button:not([disabled]), [tabindex]:not([tabindex='-1'])"));
        if (!focusables.length) return;
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey) {
          if (!active || active === first || !box.contains(active)) {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            last.focus();
          }
        } else if (!active || active === last || !box.contains(active)) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyCapture, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKeyCapture, true);
    };
  }, [clusterPicker, closeClusterPicker]);

  const runSummary = useMemo(() => countRuns(runs), [runs]);
  const allAiLabRuns = runSummary.aiLabRuns;
  const aiLabCount = runSummary.aiLabCount;

  // Distinct rules_sha256 cohorts for scientific cohort filtering
  const rulesCohorts = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of allAiLabRuns) {
      const key = r.rulesSha ? r.rulesSha.slice(0, 8) : "untagged";
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [allAiLabRuns]);

  const cohortRuns = useMemo(
    () => (rulesCohort === "all"
      ? allAiLabRuns
      : allAiLabRuns.filter((r) => (r.rulesSha ? r.rulesSha.slice(0, 8) : "untagged") === rulesCohort)),
    [allAiLabRuns, rulesCohort],
  );
  const cohortWithAfterlife = useMemo(
    () => cohortRuns.filter((r) => r.afterlifeLastDay != null && r.afterlifeLastDay > 100),
    [cohortRuns],
  );

  // Single unified loaded-series & load-failure maps (merges shared Archive/Findings state + Fig. 2 fetched + active run!)
  const effectiveLoadedSeriesMap = useMemo(() => {
    const map = new Map<string, AfterlifeSeries>();
    if (sharedSeriesMap) {
      for (const [k, v] of sharedSeriesMap.entries()) map.set(k, v);
    }
    for (const [k, v] of Object.entries(fetchedSeriesByRun)) map.set(k, v);
    if (activeRunName && activeAfterlifeSeries) map.set(activeRunName, activeAfterlifeSeries);
    effectiveSeriesMapRef.current = map;
    return map;
  }, [sharedSeriesMap, fetchedSeriesByRun, activeRunName, activeAfterlifeSeries]);

  const effectiveFailedMap = useMemo(() => {
    const map = new Map<string, UnavailableContinuationInfo>();
    if (sharedFailedMap) {
      for (const [k, v] of sharedFailedMap.entries()) {
        const norm = normalizeUnavailableContinuation(v);
        if (norm) map.set(k, norm);
      }
    }
    for (const [k, v] of Object.entries(failedSeriesByRun)) map.set(k, v);
    // Clear any stale failure once a valid series loaded for that run
    for (const k of effectiveLoadedSeriesMap.keys()) map.delete(k);
    effectiveFailedMapRef.current = map;
    return map;
  }, [sharedFailedMap, failedSeriesByRun, effectiveLoadedSeriesMap]);

  // Representative runs for Figure 2: ranked strictly by validated continuation summary using effectiveLoadedSeriesMap + effectiveFailedMap!
  const fig2Targets = useMemo(
    () => selectFig2RepresentativeRuns(cohortWithAfterlife, effectiveLoadedSeriesMap, effectiveFailedMap),
    [cohortWithAfterlife, effectiveLoadedSeriesMap, effectiveFailedMap],
  );

  useEffect(() => {
    const toFetch = fig2Targets.filter(
      (r) => !effectiveLoadedSeriesMap.has(r.name) && !effectiveFailedMap.has(r.name) && !inFlightNamesRef.current.has(r.name),
    );
    if (!toFetch.length) {
      const missingCount = fig2Targets.filter((r) => !effectiveLoadedSeriesMap.has(r.name)).length + effectiveFailedMap.size;
      setUnavailableAfterlifeCount(missingCount);
      if (inFlightNamesRef.current.size === 0) setLoadingAfterlife(false);
      return;
    }
    for (const r of toFetch) inFlightNamesRef.current.add(r.name);
    setLoadingAfterlife(true);
    const job = Promise.all(
      toFetch.map(async (run) => {
        try {
          const res = await loadRunAfterlifeResult(run.name, {
            expectedD100Score: run.finalScore > 0 ? run.finalScore : undefined,
            expectedTargetDay: run.afterlifeTargetDay ?? 400,
          });
          if (res.status === "ok" && res.series) return { kind: "ok" as const, name: run.name, series: res.series };
          if (res.status === "error") {
            return { kind: "unavailable" as const, name: run.name, info: { kind: "error" as const, message: res.error || "Load failed" } };
          }
          if (res.status === "missing") {
            return { kind: "unavailable" as const, name: run.name, info: { kind: "missing" as const, message: "HTTP 404 continuation missing" } };
          }
          return null;
        } finally {
          inFlightNamesRef.current.delete(run.name);
        }
      }),
    )
      .then((res) => {
        if (!mountedRef.current) return;
        const okEntries: Array<readonly [string, AfterlifeSeries]> = [];
        const errEntries: Array<readonly [string, UnavailableContinuationInfo]> = [];
        for (const item of res) {
          if (!item) continue;
          if (item.kind === "ok") okEntries.push([item.name, item.series] as const);
          else errEntries.push([item.name, item.info] as const);
        }
        if (okEntries.length > 0) {
          const nextMap = new Map(effectiveSeriesMapRef.current);
          for (const [k, v] of okEntries) nextMap.set(k, v);
          effectiveSeriesMapRef.current = nextMap;
          onSeriesFetched?.(okEntries);
          setFetchedSeriesByRun((prev) => {
            const copy = { ...prev };
            for (const [k, v] of okEntries) copy[k] = v;
            return copy;
          });
        }
        if (errEntries.length > 0) {
          const nextFail = new Map(effectiveFailedMapRef.current);
          for (const [k, v] of errEntries) nextFail.set(k, v);
          effectiveFailedMapRef.current = nextFail;
          onSeriesFailed?.(errEntries);
          setFailedSeriesByRun((prev) => {
            const copy = { ...prev };
            for (const [k, v] of errEntries) copy[k] = v;
            return copy;
          });
        }
        if (inFlightNamesRef.current.size === 0) setLoadingAfterlife(false);
      })
      .catch(() => {
        if (mountedRef.current && inFlightNamesRef.current.size === 0) setLoadingAfterlife(false);
      });
    pendingAfterlifeFetchRef.current = job;
  }, [fig2Targets, effectiveLoadedSeriesMap, effectiveFailedMap, onSeriesFetched, onSeriesFailed]);

  const afterlifeCurves = useMemo(() => {
    const out: Array<{ run: EnrichedRunOption; series: AfterlifeSeries }> = [];
    for (const run of fig2Targets) {
      if (effectiveFailedMap.has(run.name)) continue;
      const s = effectiveLoadedSeriesMap.get(run.name);
      if (s) out.push({ run, series: s });
    }
    return out;
  }, [fig2Targets, effectiveLoadedSeriesMap, effectiveFailedMap]);

  const exclusionReasonOf = (
    r: EnrichedRunOption,
    seriesMap?: ReadonlyMap<string, AfterlifeSeries>,
    failMap?: ReadonlyMap<string, string | UnavailableContinuationInfo>,
  ): string =>
    computePublicationExclusionReason(
      r,
      (seriesMap ?? effectiveLoadedSeriesMap).get(r.name),
      (failMap ?? effectiveFailedMap).get(r.name),
    );

  const exportCsv = async () => {
    if (pendingAfterlifeFetchRef.current) {
      try { await pendingAfterlifeFetchRef.current; } catch { /* ignore */ }
    }
    const map = effectiveSeriesMapRef.current;
    const failMap = effectiveFailedMapRef.current;
    const lines = cohortRuns.map((r) => buildFindingsCsvRow(r, exclusionReasonOf(r, map, failMap), map.get(r.name), failMap.get(r.name)));
    const blob = new Blob([[FINDINGS_CSV_HEADER, ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "eridu-v11-findings.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const exportJson = async () => {
    if (pendingAfterlifeFetchRef.current) {
      try { await pendingAfterlifeFetchRef.current; } catch { /* ignore */ }
    }
    const map = effectiveSeriesMapRef.current;
    const failMap = effectiveFailedMapRef.current;
    const payload = {
      version: "ERiDU v11",
      generatedAt: new Date().toISOString(),
      cohort: rulesCohort,
      completedAiLabRuns: cohortRuns.length,
      runsWithContinuation: cohortWithAfterlife.length,
      reproducibilityNote: "Runs without verified immutable snapshot digests are recorded under their live provider model aliases (pinStatus: unpinned).",
      runs: cohortRuns.map((r) => buildFindingsJsonRecord(r, exclusionReasonOf(r, map, failMap), map.get(r.name), failMap.get(r.name))),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "eridu-v11-findings.json";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const copyBibtex = async () => {
    try {
      await navigator.clipboard.writeText(buildBibtexCitation());
      setCopiedBib(true);
      window.setTimeout(() => setCopiedBib(false), 1800);
    } catch { /* ignore */ }
  };

  // --- FIGURE 1: Swarm Scaling (9 distinct per-model colors + shapes, TRUE median, break across missing N, exact exclusions) ---
  const nTicks = [3, 5, 10, 20] as const;
  const fig1Data = useMemo(() => {
    const validN = new Set<number>(nTicks);
    let exclNonStdN = 0;
    let exclShortOrZero = 0;
    const excludedRuns: Array<{ run: EnrichedRunOption; reason: string }> = [];
    const pts: Array<{ run: EnrichedRunOption; n: number; val: number }> = [];
    for (const r of cohortRuns) {
      if (r.days < 100 || r.finalScore <= 0) {
        exclShortOrZero++;
        excludedRuns.push({ run: r, reason: r.days < 100 ? `Incomplete (${r.days}d < 100d)` : "Zero final score" });
        continue;
      }
      if (r.agents === undefined || !validN.has(r.agents)) {
        exclNonStdN++;
        excludedRuns.push({ run: r, reason: `Non-standard team size (${r.agents ?? "?"} agents)` });
        continue;
      }
      pts.push({ run: r, n: r.agents, val: fig1PerAgent ? r.finalScore / r.agents : r.finalScore });
    }
    const byModel = new Map<string, {
      model: string;
      short: string;
      color: string;
      shape: ModelMarkerShape;
      dash: string;
      labId: ModelLabId;
      cells: Map<number, typeof pts>;
    }>();
    for (const p of pts) {
      let row = byModel.get(p.run.modelName);
      if (!row) {
        row = {
          model: p.run.modelName,
          short: p.run.modelShort,
          color: p.run.seriesHex,
          shape: p.run.markerShape,
          dash: p.run.dashArray,
          labId: p.run.labId,
          cells: new Map(),
        };
        byModel.set(p.run.modelName, row);
      }
      const list = row.cells.get(p.n) ?? [];
      list.push(p);
      row.cells.set(p.n, list);
    }
    const vals = pts.map((p) => p.val);
    const minVal = vals.length ? Math.min(...vals) : 100;
    const maxVal = vals.length ? Math.max(...vals) : 1_000_000;
    const minPow = Math.floor(Math.log10(Math.max(10, minVal)));
    const maxPow = Math.ceil(Math.log10(Math.max(100, maxVal)));
    return {
      pts,
      models: [...byModel.values()],
      minPow,
      maxPow,
      excludedTotal: exclNonStdN + exclShortOrZero,
      exclNonStdN,
      exclShortOrZero,
      excludedRuns,
    };
  }, [cohortRuns, fig1PerAgent]);

  // --- FIGURE 3: Autonomous Machine Regime Map (Lab Color + Regime Shape + Honest Dedicated Bottom Strip, unified with effectiveLoadedSeriesMap + effectiveFailedMap!) ---
  const fig3Data = useMemo(
    () => computeFig3RegimeData(cohortWithAfterlife, effectiveLoadedSeriesMap, effectiveFailedMap),
    [cohortWithAfterlife, effectiveLoadedSeriesMap, effectiveFailedMap],
  );
  const regimeSensitivity = useMemo(
    () => computeRegimeSensitivity(cohortWithAfterlife, effectiveLoadedSeriesMap, effectiveFailedMap),
    [cohortWithAfterlife, effectiveLoadedSeriesMap, effectiveFailedMap],
  );

  const regimeShape = (reg: AfterlifeRegime): ModelMarkerShape | "down-triangle" | "cross" => {
    if (reg === "accelerating") return "triangle";
    if (reg === "linear") return "circle";
    if (reg === "decelerating") return "down-triangle";
    return "cross";
  };

  // Shared SVG geometry (extra right margin PR=116 for crisp direct right-end line labels!)
  const FW = 820, FH = 304, PL = 68, PR = 116, PT = 20, PB = 38;
  const plotW = FW - PL - PR;
  const plotH = FH - PT - PB;

  // Fig 1 mappers
  const f1X = (n: number) => PL + ((Math.log10(n) - Math.log10(2.6)) / (Math.log10(23) - Math.log10(2.6))) * plotW;
  const f1Y = (v: number) => {
    const lv = Math.log10(Math.max(1, v));
    const span = Math.max(1, fig1Data.maxPow - fig1Data.minPow);
    return PT + plotH - ((lv - fig1Data.minPow) / span) * plotH;
  };
  const f1YPows = Array.from({ length: Math.max(2, fig1Data.maxPow - fig1Data.minPow + 1) }, (_, i) => fig1Data.minPow + i);

  // Place right-end labels for 20-agent series at the right margin, and series ending at <=10 agents cleanly next to their last real point — nudged clear of nearby plotted seed dots (e.g. Inkling 2S)!
  const fig1RightLabels = useMemo(() => {
    const rightCol: Array<{ id: string; y: number; x: number; lastN: number; label: string; color: string }> = [];
    const inlineCol: Array<{ id: string; y: number; x: number; lastN: number; label: string; color: string }> = [];
    const plottedDots: Array<{ cx: number; cy: number }> = [];
    fig1Data.models.forEach((m, mi) => {
      for (const [n, list] of m.cells.entries()) {
        list.forEach((p, si) => {
          const jitter = (si - (list.length - 1) / 2) * 5.2 + ((mi % 3) - 1) * 2.2;
          plottedDots.push({ cx: f1X(n) + jitter, cy: f1Y(p.val) });
        });
      }
      const present = nTicks.filter((n) => (m.cells.get(n)?.length ?? 0) > 0);
      if (!present.length) return;
      const lastN = present[present.length - 1]!;
      const med = computeMedian(m.cells.get(lastN)!.map((p) => p.val));
      const item = { id: m.model, x: f1X(lastN), y: f1Y(med), lastN, label: m.short, color: m.color };
      if (lastN === 20) rightCol.push(item);
      else inlineCol.push(item);
    });
    const rightY = spreadLabelYs(rightCol.map((r) => ({ id: r.id, y: r.y })), 13.5, PT + 8, PT + plotH - 4);
    const inlineY = spreadLabelYs(inlineCol.map((r) => ({ id: r.id, y: r.y })), 14.5, PT + 8, PT + plotH - 4);
    const inlinePlaced = inlineCol.map((r) => {
      const lx = r.x + 17;
      let ly = inlineY.get(r.id) ?? r.y;
      const labelW = Math.max(46, r.label.length * 5.8);
      const hitsDot = (candY: number) =>
        plottedDots.some((d) => d.cx >= lx - 9 && d.cx <= lx + labelW + 6 && Math.abs(d.cy - candY) < 11.5);
      // Also avoid resting directly on top of a neighboring series line at the same Y (e.g. Inkling 2S vs Inkling 2M dashed line)
      const hitsLine = (candY: number) =>
        rightCol.some((rc) => Math.abs(rc.y - candY) < 9.5);
      if (hitsDot(ly) || hitsLine(ly)) {
        for (const dy of [-13, -18, 14, -24, 22, -30, 30]) {
          const cand = Math.max(PT + 9, Math.min(PT + plotH - 4, ly + dy));
          if (!hitsDot(cand) && !hitsLine(cand)) {
            ly = cand;
            break;
          }
        }
      }
      return { ...r, lx, ly, isRightEdge: false, hasLeader: Math.abs(ly - r.y) > 2.5 || lx - r.x > 14 };
    });
    return [
      ...rightCol.map((r) => ({ ...r, lx: FW - PR + 9, ly: rightY.get(r.id) ?? r.y, isRightEdge: true, hasLeader: true })),
      ...inlinePlaced,
    ];
  }, [fig1Data]);

  // Fig 2 mappers (Days 100 -> 400)
  const f2Meta = useMemo(() => {
    let minV = Infinity, maxV = -Infinity;
    for (const { series } of afterlifeCurves) {
      const base = Math.max(1, series.d100Score);
      for (const pt of series.points) {
        const v = fig2Indexed ? pt.score / base : pt.score;
        if (v > 0) {
          if (v < minV) minV = v;
          if (v > maxV) maxV = v;
        }
      }
    }
    if (!Number.isFinite(minV)) { minV = fig2Indexed ? 1 : 1000; maxV = fig2Indexed ? 100 : 1_000_000_000; }
    const minPow = Math.floor(Math.log10(Math.max(fig2Indexed ? 0.5 : 10, minV)));
    const maxPow = Math.ceil(Math.log10(Math.max(fig2Indexed ? 10 : 1000, maxV)));
    return { minPow, maxPow };
  }, [afterlifeCurves, fig2Indexed]);
  const f2X = (day: number) => PL + ((Math.max(100, Math.min(400, day)) - 100) / 300) * plotW;
  const f2Y = (v: number) => {
    const lv = Math.log10(Math.max(fig2Indexed ? 0.5 : 1, v));
    const span = Math.max(1, f2Meta.maxPow - f2Meta.minPow);
    return PT + plotH - ((lv - f2Meta.minPow) / span) * plotH;
  };
  const f2YPows = Array.from({ length: Math.max(2, f2Meta.maxPow - f2Meta.minPow + 1) }, (_, i) => f2Meta.minPow + i);

  const fig2RightLabels = useMemo(() => {
    const raw = afterlifeCurves
      .filter(({ series }) => !series.stallVerified && series.regime !== "stalled" && series.regime !== "incomplete" && series.lastDay >= series.targetDay && series.points.length > 0)
      .map(({ run, series }) => {
        const base = Math.max(1, series.d100Score);
        const last = series.points[series.points.length - 1]!;
        const v = fig2Indexed ? last.score / base : last.score;
        return { id: run.id, y: f2Y(v), label: `${run.modelShort}`, color: run.seriesHex };
      });
    // Generous 16px minGap vertically de-collides Inkling 2M / Inkling 2S / Opus 5.5 cleanly clear of adjacent curves!
    const yMap = spreadLabelYs(raw.map((r) => ({ id: r.id, y: r.y })), 16, PT + 8, PT + plotH - 4);
    return raw.map((r) => ({ ...r, ly: yMap.get(r.id) ?? r.y }));
  }, [afterlifeCurves, fig2Indexed, f2Meta]);

  // De-collided early-stop / incomplete endpoint labels in Figure 2 (prevents `Neon D139` / `Neon D145` / `Neon D163` collisions!)
  const fig2StubLabelPos = useMemo(() => {
    const raw = afterlifeCurves
      .filter(({ series }) => {
        const { isVerifiedStall, isIncomplete } = formatFig2SeriesStatus(series);
        return (isVerifiedStall || isIncomplete) && series.points.length > 0;
      })
      .map(({ run, series }) => {
        const base = Math.max(1, series.d100Score);
        const last = series.points[series.points.length - 1]!;
        const v = fig2Indexed ? last.score / base : last.score;
        return { id: run.id, day: last.day, x: f2X(last.day), y: f2Y(v) };
      });
    // Cluster nearby X stubs (< 115 SVG px apart) and vertically spread each cluster with 16.5px clearance + subtle horizontal stagger!
    const sorted = [...raw].sort((a, b) => a.x - b.x || a.y - b.y);
    const out = new Map<string, { lx: number; ly: number; y: number }>();
    let cluster: typeof sorted = [];
    const flush = () => {
      if (!cluster.length) return;
      const byY = [...cluster].sort((a, b) => a.y - b.y || a.x - b.x);
      const yMap = spreadLabelYs(byY.map((c) => ({ id: c.id, y: c.y })), 16.5, PT + 10, PT + plotH - 5);
      const maxX = FW - PR - 72;
      byY.forEach((c, idx) => {
        const stagger = byY.length >= 2 && c.day >= 130 && c.day <= 175 ? (idx % 2) * 14 : 0;
        const lx = Math.min(maxX, c.x + 12 + stagger);
        out.set(c.id, { lx, ly: yMap.get(c.id) ?? c.y, y: c.y });
      });
      cluster = [];
    };
    for (const item of sorted) {
      if (cluster.length > 0 && item.x - cluster[cluster.length - 1]!.x > 115) flush();
      cluster.push(item);
    }
    flush();
    return out;
  }, [afterlifeCurves, fig2Indexed, f2Meta]);

  // Fig 3 mappers: TRUE dynamic Y-axis enclosing EVERY positive run (0 clipped dots, 0 overflow chevrons!)
  const f3Meta = useMemo(() => {
    const xs = fig3Data.plotted.map((p) => p.perAgent);
    const ys = fig3Data.plotted.map((p) => p.accel);
    const minXP = Math.floor(Math.log10(Math.max(10, xs.length ? Math.min(...xs) : 100)));
    const maxXP = Math.ceil(Math.log10(Math.max(1000, xs.length ? Math.max(...xs) : 1_000_000)));
    const minPosAccel = ys.length ? Math.min(...ys) : 0.25;
    const maxPosAccel = ys.length ? Math.max(...ys) : 20;
    const minLogY = Math.log10(Math.min(0.25, minPosAccel / 1.25));
    const maxLogY = Math.log10(Math.max(20, maxPosAccel * 1.25));
    return { minXP, maxXP, minLogY, maxLogY, minPosAccel };
  }, [fig3Data.plotted]);
  const f3X = (v: number) => PL + ((Math.log10(Math.max(10, v)) - f3Meta.minXP) / Math.max(1, f3Meta.maxXP - f3Meta.minXP)) * plotW;
  const f3Y = (v: number) => {
    const clampedLog = Math.max(f3Meta.minLogY, Math.min(f3Meta.maxLogY, Math.log10(v)));
    return PT + plotH - ((clampedLog - f3Meta.minLogY) / Math.max(0.2, f3Meta.maxLogY - f3Meta.minLogY)) * plotH;
  };
  const f3TickBase = f3Meta.minPosAccel < 0.25 ? [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100] : [0.25, 0.5, 1, 2, 5, 10, 20, 50, 100];
  const f3Ticks = f3TickBase.filter((v) => Math.log10(v) >= f3Meta.minLogY - 0.01 && Math.log10(v) <= f3Meta.maxLogY + 0.01);

  const fig3PlottedCoords = useMemo(() => {
    const base = fig3Data.plotted.map((pt) => {
      const cx = f3X(pt.perAgent);
      const cy = f3Y(pt.accel);
      const clippedLow = Math.log10(pt.accel) < f3Meta.minLogY - 1e-6;
      const clippedHigh = Math.log10(pt.accel) > f3Meta.maxLogY + 1e-6;
      return { ...pt, cx, cy, clippedLow, clippedHigh };
    });
    // Render hovered/focused dot LAST so it sits on top in SVG z-order!
    return [...base].sort((a, b) => (a.run.name === hoveredRunId ? 1 : b.run.name === hoveredRunId ? -1 : 0));
  }, [fig3Data.plotted, f3Meta, hoveredRunId]);

  const handleFig3PointClick = (clicked: typeof fig3PlottedCoords[number], triggerEl: Element | null) => {
    // Match exact hit-area overlap radius (2 * r=6.5 + 0.5 = 13.5 SVG units) so ALL overlapping pairs open .obs-cluster-picker!
    const nearby = fig3PlottedCoords.filter((other) => Math.hypot(other.cx - clicked.cx, other.cy - clicked.cy) <= 13.5);
    if (nearby.length <= 1) {
      setClusterPicker(null);
      selectAndClose(clicked.run);
      return;
    }
    clusterTriggerRef.current = triggerEl;
    const xPct = Math.max(18, Math.min(82, (clicked.cx / FW) * 100));
    const yPct = Math.max(22, Math.min(82, (clicked.cy / FH) * 100));
    setClusterPicker({
      fig: 3,
      xPct,
      yPct,
      items: nearby
        .sort((a, b) => Math.hypot(a.cx - clicked.cx, a.cy - clicked.cy) - Math.hypot(b.cx - clicked.cx, b.cy - clicked.cy))
        .map((it) => ({
          run: it.run,
          meta: `${fmtStat(it.perAgent)}/ag · ${it.accel.toFixed(2)}×`,
        })),
    });
  };

  const showFloatingTip = (fig: 1 | 2 | 3, svgX: number, svgY: number, title: string, detail: string) => {
    const xPct = Math.max(18, Math.min(82, (svgX / FW) * 100));
    const yPct = Math.max(18, Math.min(84, (svgY / FH) * 100));
    setHoverTip({ fig, xPct, yPct, title, detail });
  };

  const selectAndClose = (run: RunOption) => {
    onSelectRun(run);
    onClose();
  };

  const scrollToRef = (ref: { current: HTMLElement | null }) => {
    ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div class="obs-modal-backdrop findings-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        class="obs-findings-modal"
        role="dialog"
        aria-modal="true"
        aria-label="ERiDU v11 Empirical Findings"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Compact Atmospheric Key-Art Hero Header (never clips Fig 2 x-axis on scroll!) */}
        <header class="obs-findings-hero">
          <img src={resolvePublicUrl("/brand/eridu-hero-banner.jpg")} alt="" class="obs-findings-banner-bg" aria-hidden="true" />
          <div class="obs-findings-banner-scrim" />
          <div class="obs-findings-hero-content">
            <div class="obs-findings-top-row">
              <div class="obs-findings-brand">
                <img src={resolvePublicUrl("/brand/eridu-logo-sm.png")} alt="Project ERiDU" class="obs-findings-logo" />
                <div>
                  <div class="obs-archive-title-row">
                    <h1>EMPIRICAL FINDINGS</h1>
                    <span class="obs-ver-badge">ERiDU v11</span>
                  </div>
                  <p class="obs-findings-sub">
                    Autonomous civilization scaling across <b>{cohortRuns.length}</b> AI-lab runs (<b>{cohortRuns.filter((r) => r.days >= 100 && r.finalScore > 0).length}</b> complete ≥100d · <b>{cohortWithAfterlife.length}</b> with Days 100–400 continuations) and <b>{aiLabCount}</b> frontier AI labs.
                  </p>
                </div>
              </div>
              <div class="obs-findings-actions">
                <button type="button" class={`obs-findings-btn${methodsOpen ? " active" : ""}`} onClick={() => setMethodsOpen((v) => !v)}>
                  {methodsOpen ? "Hide Methods" : "Methods & Protocol"}
                </button>
                <button type="button" class="obs-findings-btn" onClick={exportCsv}>Export CSV</button>
                <button type="button" class="obs-findings-btn" onClick={exportJson}>Export JSON</button>
                <button type="button" class="obs-findings-btn primary" onClick={() => { void copyBibtex(); }}>
                  {copiedBib ? "BibTeX Copied ✓" : "Copy BibTeX"}
                </button>
                <button type="button" class="obs-x obs-findings-close" onClick={onClose} aria-label="Close Findings">×</button>
              </div>
            </div>
          </div>
        </header>

        {/* Figure Quick-Jump Bar + Rules Version (rules_sha256) Cohort Pills */}
        <div class="obs-findings-jump">
          <div class="obs-jump-pills" role="navigation" aria-label="Jump to figure">
            <button type="button" class="obs-jump-pill" onClick={() => scrollToRef(fig1Ref)}>Fig 1 · Scaling</button>
            <button type="button" class="obs-jump-pill" onClick={() => scrollToRef(fig2Ref)}>Fig 2 · Afterlife</button>
            <button type="button" class="obs-jump-pill" onClick={() => scrollToRef(fig3Ref)}>Fig 3 · Regimes</button>
          </div>
          {rulesCohorts.length > 0 && (
            <div class="obs-cohort-pills" role="group" aria-label="Filter by rules version">
              <span class="obs-cohort-lbl">Rules SHA:</span>
              <button
                type="button"
                class="obs-cohort-pill"
                aria-pressed={rulesCohort === "all"}
                onClick={() => setRulesCohort("all")}
              >
                All Rules ({allAiLabRuns.length})
              </button>
              {rulesCohorts.map(([sha, cnt]) => (
                <button
                  type="button"
                  class="obs-cohort-pill"
                  aria-pressed={rulesCohort === sha}
                  onClick={() => setRulesCohort(sha)}
                  title={`Filter to rules_sha256 cohort ${sha} (${cnt} runs)`}
                >
                  {sha} ({cnt})
                </button>
              ))}
            </div>
          )}
        </div>

        <div class="obs-findings-scroll">
          {methodsOpen && (
            <section class="obs-methods-box" aria-label="Experimental Methods">
              <h3>Experimental Protocol, Accounting &amp; Reproducibility</h3>
              <p>
                <b>Act I — Swarm Era (Days 1–100):</b> Teams of 3, 5, 10, or 20 independent LLM agents coordinate over a shared economy, writing compiled signals and ordered policies into their Guild Halls. Score equals exact snapshot Gross Wealth minus Start Wealth (<code>agentCount × 147</code>, e.g. <code>2,940</code> for 20 agents). Compute Surplus is tracked separately and never added to Score.
              </p>
              <p>
                <b>Act II — Autonomous Machine Continuation (Days 100–400 · 0 Model Calls):</b> At Day 100, all LLM turns cease permanently. The underlying economy, scheduled harbor traders, and compiled policy machines continue executing for up to 300 additional days under zero model calls, verified to exact <code>±1</code> Day 100 baseline parity against each run manifest. Runs halt early when <b>ten consecutive daily gains fall below 0.1%</b> (classified as <i>Stalled</i> when verified; short unverified files are labeled <i>Incomplete</i>). Because Day 400 settles final escrow/orders, dynamical gain acceleration uses <b>fixed 30-day endpoint windows (Days 369–399 vs Days 100–130)</b> anchored to pre-settlement Day 399, with the ratio rounded to 3 decimal places before classification: <code>lateMeanGain(D369→D399) / earlyMeanGain(D100→D130)</code>. Runs with <code>earlyMeanGain ≤ 0</code> (<i>Undefined</i>) or <code>lateMeanGain ≤ 0</code> (<i>Reversal</i>) appear in a dedicated bottom strip rather than clamped onto the log axis.
              </p>
              <p>
                <b>Regime Thresholds &amp; Sensitivity Check:</b> The acceleration ratio compares the mean daily gain of the final 30-day pre-settlement window (Days 369–399) against the initial 30-day window (Days 100–130), rounded to 3 decimal places before classification; a ratio &gt;1.5× indicates &gt;50% faster late-window daily gain rate (comparing two endpoint windows summarizes net acceleration rather than proving monotonic compounding on every intermediate day). The ERiDU v11 benchmark reporting band <code>[0.9×, 1.5×]</code> separates net deceleration (<code>&lt;0.9×</code>) from &gt;50% faster late-window gain rate (<code>&gt;1.5×</code>; see live symmetric <code>[0.80×, 1.25×]</code> sensitivity check below). Across the <b>{regimeSensitivity.total}</b> plotted runs in this cohort: primary <code>[0.9×, 1.5×]</code> yields <b>{regimeSensitivity.primary.accelerating}</b> Accelerating / <b>{regimeSensitivity.primary.nearLinear}</b> Near-Linear / <b>{regimeSensitivity.primary.decelerating}</b> Decelerating, whereas the live symmetric log-band sensitivity table <code>[0.80×, 1.25×]</code> (<code>1/1.25</code> to <code>1.25</code>) yields <b>{regimeSensitivity.symmetric.accelerating}</b> Accelerating / <b>{regimeSensitivity.symmetric.nearLinear}</b> Near-Linear / <b>{regimeSensitivity.symmetric.decelerating}</b> Decelerating
                {regimeSensitivity.flagshipAccel != null
                  ? ` — notably, flagship astra-castle-n20-01 (${regimeSensitivity.flagshipAccel.toFixed(2)}×, +${((regimeSensitivity.flagshipAccel - 1) * 100).toFixed(1)}%) shifts from Near-Linear to Accelerating under the tighter symmetric band.`
                  : "."}
              </p>
              <p>
                <b>Model Pin Reproducibility Note:</b> Where a provider API returned no immutable snapshot digest, runs are labeled <i>Unpinned (live alias)</i> in Run Spec, CSV/JSON exports, and BibTeX notes. Use the <b>Rules SHA</b> cohort pills above to isolate identical engine rules hashes.
              </p>
            </section>
          )}

          {/* FIGURE 1: Swarm Scaling */}
          <section ref={fig1Ref} id="findings-fig-1" class="obs-fig-card">
            <div class="obs-fig-head">
              <div>
                <span class="obs-fig-kicker">
                  <span>Figure 1 · Team Scaling · {fig1Data.pts.length} of {cohortRuns.length} runs plotted</span>
                  {fig1Data.excludedTotal > 0 && (
                    <span class="obs-excl-wrap">
                      {" · "}
                      <button
                        type="button"
                        class="obs-excl-btn"
                        aria-expanded={exclPopoverOpen}
                        onClick={() => setExclPopoverOpen((v) => !v)}
                        title={fig1Data.excludedRuns.map((e) => `${e.run.name}: ${e.reason}`).join("\n")}
                      >
                        {fig1Data.excludedTotal} excluded ⓘ
                      </button>
                      {" "}({fig1Data.exclNonStdN} non-standard N · {fig1Data.exclShortOrZero} &lt;100d)
                      {exclPopoverOpen && (
                        <div class="obs-excl-popover" role="region" aria-label="Excluded runs list">
                          <div class="obs-cluster-head">
                            <span>Excluded from Fig 1 ({fig1Data.excludedTotal})</span>
                            <button type="button" class="obs-x" onClick={() => setExclPopoverOpen(false)} aria-label="Close excluded runs list">×</button>
                          </div>
                          {fig1Data.excludedRuns.map(({ run, reason }) => (
                            <button
                              key={run.id}
                              type="button"
                              class="obs-cluster-btn"
                              onClick={() => { setExclPopoverOpen(false); selectAndClose(run); }}
                            >
                              <i style={`background:${run.labColor}`} />
                              <span>{run.name}</span>
                              <small>{reason}</small>
                            </button>
                          ))}
                        </div>
                      )}
                    </span>
                  )}
                  <span>{" · "}{fig1Data.models.length} models · {rulesCohort === "all" ? `Descriptive pooled view (${rulesCohorts.length} rules hashes)` : `Rules ${rulesCohort}`}</span>
                </span>
                <h2>Swarm Scaling: Day 100 Score vs. Team Size (3, 5, 10, 20 agents)</h2>
                <p>Log-log medians (true even-n average; lines break across missing sizes). Solid shapes mark single-rules-hash replicated cells (≥ 2 distinct seeds); hollow outlines mark single-seed or mixed-hash pooled cells. Click or press Enter on any point to load that simulation.</p>
              </div>
              <div class="obs-scale-seg" role="group" aria-label="Figure 1 metric">
                <button type="button" aria-pressed={fig1PerAgent} onClick={() => setFig1PerAgent(true)}>Per-Agent</button>
                <button type="button" aria-pressed={!fig1PerAgent} onClick={() => setFig1PerAgent(false)}>Total Score</button>
              </div>
            </div>
            <div class="obs-fig-chart">
              <svg viewBox={`0 0 ${FW} ${FH}`} class="obs-fig-svg">
                <text x={14} y={PT + plotH / 2} text-anchor="middle" class="st-axis-title" transform={`rotate(-90 14 ${PT + plotH / 2})`}>
                  {fig1PerAgent ? "Day 100 Score / Agent (Log)" : "Day 100 Total Score (Log)"}
                </text>
                {f1YPows.map((pw) => {
                  const y = f1Y(Math.pow(10, pw));
                  return (
                    <g>
                      <line x1={PL} x2={FW - PR} y1={y} y2={y} stroke="rgba(226,186,144,0.14)" stroke-width="1" />
                      <text x={PL - 8} y={y + 3.5} text-anchor="end" class="st-axis">{fmtStat(Math.pow(10, pw))}</text>
                    </g>
                  );
                })}
                {nTicks.map((n) => {
                  const x = f1X(n);
                  const nCount = fig1Data.pts.filter((p) => p.n === n).length;
                  return (
                    <g>
                      <line x1={x} x2={x} y1={PT} y2={PT + plotH} stroke="rgba(226,186,144,0.14)" stroke-width="1" />
                      <text x={x} y={FH - 15} text-anchor="middle" class="st-axis">{n} agents</text>
                      <text x={x} y={FH - 3} text-anchor="middle" class="fig-sub-axis">n={nCount} runs</text>
                    </g>
                  );
                })}
                {/* True median segments — break across missing adjacent team sizes! */}
                {fig1Data.models.map((m) => {
                  const segs: string[] = [];
                  let cur: string[] = [];
                  for (const n of nTicks) {
                    const list = m.cells.get(n);
                    if (list && list.length > 0) {
                      const med = computeMedian(list.map((p) => p.val));
                      cur.push(`${f1X(n).toFixed(1)},${f1Y(med).toFixed(1)}`);
                    } else {
                      if (cur.length >= 2) segs.push(cur.join(" "));
                      cur = [];
                    }
                  }
                  if (cur.length >= 2) segs.push(cur.join(" "));
                  return segs.map((ptsStr, idx) => (
                    <polyline
                      key={`${m.model}-${idx}`}
                      data-model={m.model}
                      fill="none"
                      stroke={m.color}
                      stroke-width="2.1"
                      stroke-dasharray={m.dash || undefined}
                      opacity="0.88"
                      points={ptsStr}
                    />
                  ));
                })}
                {/* Direct endpoint labels (right margin for 20-agent series; inline next to last point for <=10-agent series — NEVER crosses 20 agents!) */}
                {fig1RightLabels.map((lbl) => (
                  <g key={`lbl-${lbl.id}`}>
                    {(lbl.isRightEdge || lbl.hasLeader) && (
                      <line x1={lbl.x + 5} x2={lbl.lx - 3} y1={lbl.y} y2={lbl.ly} stroke={lbl.color} stroke-width="0.7" opacity="0.45" />
                    )}
                    <text x={lbl.lx} y={lbl.ly + 3} fill={lbl.color} font-size="9.5" font-weight="700">{lbl.label}</text>
                  </g>
                ))}
                {/* Individual clickable & keyboard-accessible seed points w/ tight r=6.5 hit ring */}
                {fig1Data.models.map((m, mi) =>
                  [...m.cells.entries()].map(([n, list]) => {
                    const cellMed = computeMedian(list.map((p) => p.val));
                    // Strictly key replication by (full rules_sha256, distinct seed) — NEVER label mixed-hash cells as replicated!
                    const byFullHash = new Map<string, { count: number; seeds: Set<string> }>();
                    for (const item of list) {
                      const fullHash = item.run.rulesSha || "untagged";
                      let bucket = byFullHash.get(fullHash);
                      if (!bucket) { bucket = { count: 0, seeds: new Set() }; byFullHash.set(fullHash, bucket); }
                      bucket.count += 1;
                      bucket.seeds.add(item.run.seed || item.run.name);
                    }
                    const hashEntries = [...byFullHash.entries()].sort((a, b) => a[1].count - b[1].count);
                    const isMixedHash = hashEntries.length >= 2;
                    const singleHash = hashEntries.length === 1 ? hashEntries[0]! : null;
                    const isStrictlyReplicated = !!singleHash && singleHash[0] !== "untagged" && singleHash[1].seeds.size >= 2;
                    const mixedBreakdown = hashEntries.map(([h, b]) => `${b.count} (${h === "untagged" ? "untagged" : h.slice(0, 8)})`).join(" + ");
                    const cellStatusLabel = isStrictlyReplicated
                      ? `replicated n=${list.length} (${singleHash![1].seeds.size} seeds · rules ${singleHash![0].slice(0, 8)})`
                      : isMixedHash
                        ? `Pooled descriptive median · ${mixedBreakdown}`
                        : `single-seed n=${list.length} (rules ${singleHash ? (singleHash[0] === "untagged" ? "untagged" : singleHash[0].slice(0, 8)) : "untagged"})`;
                    return list.map((p, si) => {
                      const jitter = (si - (list.length - 1) / 2) * 5.2 + ((mi % 3) - 1) * 2.2;
                      const cx = f1X(n) + jitter;
                      const cy = f1Y(p.val);
                      const isHollow = !isStrictlyReplicated;
                      const tipTitle = `${p.run.modelName} (${p.run.name}) · ${n} agents`;
                      const tipDetail = `${fig1PerAgent ? `${fmtStat(p.val)}/ag` : fmtStat(p.val)} · median ${fmtStat(cellMed)} · ${cellStatusLabel}`;
                      return (
                        <g
                          key={p.run.id}
                          class="obs-fig-hit"
                          role="button"
                          tabIndex={0}
                          data-run-id={p.run.name}
                          data-run-name={p.run.name}
                          data-model={m.model}
                          data-median={Math.round(cellMed)}
                          aria-label={`Load ${tipTitle}: ${tipDetail}`}
                          onMouseEnter={() => showFloatingTip(1, cx, cy, tipTitle, tipDetail)}
                          onFocus={() => showFloatingTip(1, cx, cy, tipTitle, tipDetail)}
                          onMouseLeave={() => setHoverTip(null)}
                          onBlur={() => setHoverTip(null)}
                          onClick={() => selectAndClose(p.run)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectAndClose(p.run); }
                          }}
                        >
                          <circle cx={cx} cy={cy} r="6.5" fill="transparent" />
                          <SvgMarkerGlyph
                            shape={m.shape}
                            cx={cx}
                            cy={cy}
                            r={4.3}
                            fill={isHollow ? "#0d131e" : m.color}
                            stroke={isHollow ? m.color : "#0d131e"}
                            strokeWidth={isHollow ? 1.9 : 1.1}
                          />
                        </g>
                      );
                    });
                  }),
                )}
              </svg>
              {hoverTip?.fig === 1 && (
                <div class="obs-floating-tip" style={`left:${hoverTip.xPct.toFixed(1)}%;top:${hoverTip.yPct.toFixed(1)}%`}>
                  <div>{hoverTip.title}</div>
                  <small>{hoverTip.detail}</small>
                </div>
              )}
              <div class="obs-fig-foot">
                <div class="obs-fig-legend">
                  {fig1Data.models.map((m) => (
                    <span>
                      <svg class="fig-line-swatch" viewBox="0 0 22 8" width="22" height="8" aria-hidden="true">
                        <line x1="0" y1="4" x2="22" y2="4" stroke={m.color} stroke-width="2.2" stroke-dasharray={m.dash || undefined} />
                      </svg>
                      {m.model}
                    </span>
                  ))}
                  <span class="fig-key-hollow"><i />Single-seed or mixed-rules cell</span>
                </div>
                <p class="obs-fig-fn">Solid &amp; dashed strokes distinguish models within each AI lab.</p>
              </div>
            </div>
          </section>

          {/* FIGURE 2: After the Agents Leave (Days 100 -> 400 · 0 Model Calls) */}
          <section ref={fig2Ref} id="findings-fig-2" class="obs-fig-card">
            <div class="obs-fig-head">
              <div>
                <span class="obs-fig-kicker">
                  Figure 2 · Autonomous Machine Continuation ({afterlifeCurves.length} selected examples from {cohortWithAfterlife.length} of {cohortRuns.length} runs with continuation{unavailableAfterlifeCount > 0 ? ` · ${unavailableAfterlifeCount} unavailable` : ""})
                </span>
                <h2>After the Agents Leave: Days 100 → 400 (0 Model Calls)</h2>
                <p>Selection rule: highest-scoring continuation per model plus all verified early-stop runs (ten consecutive daily gains &lt;0.1%, e.g. D126, D163). Economy, scheduled traders &amp; compiled policies continue under 0 LLM calls; acceleration compares fixed 30-day endpoint windows (Days 369–399 vs Days 100–130), ratio rounded to 3 decimal places before classification.</p>
              </div>
              <div class="obs-scale-seg" role="group" aria-label="Figure 2 scale">
                <button type="button" aria-pressed={!fig2Indexed} onClick={() => setFig2Indexed(false)}>Absolute</button>
                <button type="button" aria-pressed={fig2Indexed} onClick={() => setFig2Indexed(true)}>Indexed ×D100</button>
              </div>
            </div>
            <div class="obs-fig-chart">
              {loadingAfterlife && afterlifeCurves.length === 0 ? (
                <div class="obs-muted pad">Loading machine-only continuation trajectories…</div>
              ) : afterlifeCurves.length === 0 ? (
                <div class="obs-muted pad">No machine-only continuation files found for this cohort.</div>
              ) : (
                <>
                  <svg viewBox={`0 0 ${FW} ${FH}`} class="obs-fig-svg">
                    <text x={14} y={PT + plotH / 2} text-anchor="middle" class="st-axis-title" transform={`rotate(-90 14 ${PT + plotH / 2})`}>
                      {fig2Indexed ? "Multiple of Day 100 (Log)" : "Score (Log)"}
                    </text>
                    {f2YPows.map((pw) => {
                      const val = Math.pow(10, pw);
                      const y = f2Y(val);
                      return (
                        <g>
                          <line x1={PL} x2={FW - PR} y1={y} y2={y} stroke="rgba(226,186,144,0.14)" stroke-width="1" />
                          <text x={PL - 8} y={y + 3.5} text-anchor="end" class="st-axis">
                            {fig2Indexed ? `${val >= 1 ? fmtStat(val) : val}×` : fmtStat(val)}
                          </text>
                        </g>
                      );
                    })}
                    {[100, 150, 200, 250, 300, 350, 400].map((d) => {
                      const x = f2X(d);
                      return (
                        <g>
                          <line x1={x} x2={x} y1={PT} y2={PT + plotH} stroke="rgba(226,186,144,0.12)" stroke-width="1" />
                          <text x={x} y={FH - 10} text-anchor="middle" class="st-axis">Day {d}</text>
                        </g>
                      );
                    })}
                    {/* Pre-settlement Day 399 reference hairline */}
                    <line x1={f2X(399)} x2={f2X(399)} y1={PT} y2={PT + plotH} stroke="rgba(245,158,11,0.38)" stroke-dasharray="3 3" stroke-width="1" />
                    {afterlifeCurves.map(({ run, series }) => {
                      const base = Math.max(1, series.d100Score);
                      const step = Math.max(1, Math.floor(series.points.length / 90));
                      const sampled = series.points.filter((_, idx) => idx % step === 0 || idx === series.points.length - 1);
                      const ptsStr = sampled.map((pt) => `${f2X(pt.day).toFixed(1)},${f2Y(fig2Indexed ? pt.score / base : pt.score).toFixed(1)}`).join(" ");
                      const lastPt = sampled[sampled.length - 1];
                      const lx = lastPt ? f2X(lastPt.day) : f2X(400);
                      const ly = lastPt ? f2Y(fig2Indexed ? lastPt.score / base : lastPt.score) : PT;
                      const { isVerifiedStall, isIncomplete, tooltipRegimeLabel } = formatFig2SeriesStatus(series);
                      const tipTitle = `${run.modelName} (${run.name})`;
                      const tipDetail = `D100 ${fmtStat(series.d100Score)} → D${series.lastDay} ${fmtStat(series.lastScore)} (${series.multToEnd.toFixed(1)}× · ${tooltipRegimeLabel})`;
                      const probe = `${run.modelName} ${run.modelShort}`.toLowerCase();
                      const isInkling2M = /inkling.*mini|\b2m\b/.test(probe);
                      const isInkling2S = /inkling.*small|\b2s\b/.test(probe);
                      const isOpus55 = /\bopus\b/.test(probe);
                      const curveOpacity = fig2HoveredId && fig2HoveredId !== run.id ? 0.22 : 1;
                      const waypointDays = isInkling2S
                        ? [150, 250, 350]
                        : isInkling2M
                          ? [175, 275, 375]
                          : isOpus55
                            ? [200, 300]
                            : [];
                      const waypoints = waypointDays
                        .map((wd) => series.points.find((p) => p.day === wd))
                        .filter((p): p is AfterlifeSeries["points"][number] => Boolean(p));
                      return (
                        <g
                          key={run.id}
                          class="obs-fig-curve obs-fig-hit"
                          role="button"
                          tabIndex={0}
                          data-run-name={run.name}
                          opacity={curveOpacity}
                          aria-label={`Load ${tipTitle}: ${tipDetail}`}
                          onMouseEnter={() => { setFig2HoveredId(run.id); showFloatingTip(2, lx, ly, tipTitle, tipDetail); }}
                          onFocus={() => { setFig2HoveredId(run.id); showFloatingTip(2, lx, ly, tipTitle, tipDetail); }}
                          onMouseLeave={() => { setFig2HoveredId(null); setHoverTip(null); }}
                          onBlur={() => { setFig2HoveredId(null); setHoverTip(null); }}
                          onClick={() => selectAndClose(run)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectAndClose(run); }
                          }}
                        >
                          {(() => {
                            const strokeStyle = isVerifiedStall || isIncomplete
                              ? { width: "2", dash: "4 3", offset: undefined as string | undefined }
                              : isInkling2M
                                ? { width: "2.2", dash: "2 3", offset: undefined as string | undefined }
                                : isInkling2S
                                  ? { width: "1.6", dash: undefined as string | undefined, offset: undefined as string | undefined }
                                  : isOpus55
                                    ? { width: "2.3", dash: "7 3", offset: "3" }
                                    : { width: "2.3", dash: run.dashArray || undefined, offset: undefined as string | undefined };
                            return (
                              <polyline
                                fill="none"
                                stroke={run.seriesHex}
                                stroke-width={fig2HoveredId === run.id ? String(Number(strokeStyle.width) + 0.7) : strokeStyle.width}
                                stroke-dasharray={strokeStyle.dash}
                                stroke-dashoffset={strokeStyle.offset}
                                points={ptsStr}
                              />
                            );
                          })()}
                          {/* Staggered waypoint markers at exact recorded days for tight lower-cluster traceability (Inkling 2S / 2M / Opus 5.5) */}
                          {waypoints.map((wp) => {
                            const wx = f2X(wp.day);
                            const wy = f2Y(fig2Indexed ? wp.score / base : wp.score);
                            if (isInkling2S) {
                              return <circle key={`wp-${wp.day}`} cx={wx} cy={wy} r={2.8} fill="#f8fafc" stroke={run.seriesHex} stroke-width="1.3" />;
                            }
                            if (isInkling2M) {
                              return <SvgMarkerGlyph key={`wp-${wp.day}`} shape="diamond" cx={wx} cy={wy} r={3.2} fill="#0d131e" stroke="#cbd5e1" strokeWidth={1.5} />;
                            }
                            return <SvgMarkerGlyph key={`wp-${wp.day}`} shape="triangle" cx={wx} cy={wy} r={3.3} fill="#fb7185" stroke="#0d131e" strokeWidth={1.0} />;
                          })}
                          {lastPt && (
                            <>
                              <circle cx={lx} cy={ly} r="10" fill="transparent" />
                              <SvgMarkerGlyph
                                shape={isVerifiedStall ? "cross" : isIncomplete ? "square" : run.markerShape}
                                cx={lx}
                                cy={ly}
                                r={4.1}
                                fill={isVerifiedStall ? "#f43f5e" : isIncomplete ? "#0d131e" : run.seriesHex}
                                stroke={isVerifiedStall ? "#fda4af" : isIncomplete ? run.seriesHex : "#0d131e"}
                                strokeWidth={isIncomplete ? 1.8 : 1.2}
                              />
                              {(isVerifiedStall || isIncomplete) && (() => {
                                const pos = fig2StubLabelPos.get(run.id);
                                const tx = pos ? pos.lx : lx + 10;
                                const ty = pos ? pos.ly : ly;
                                return (
                                  <>
                                    {Math.abs(ty - ly) > 1.5 && (
                                      <line x1={lx + 4} y1={ly} x2={tx - 2} y2={ty} stroke="#fda4af" stroke-width="0.8" opacity="0.65" />
                                    )}
                                    <text x={tx} y={ty + 3.2} class="fig-end-lbl">
                                      {isVerifiedStall ? `${run.modelShort} D${series.lastDay}` : `${run.modelShort} Inc. D${series.lastDay}`}
                                    </text>
                                  </>
                                );
                              })()}
                            </>
                          )}
                        </g>
                      );
                    })}
                    {/* Direct right-end line labels + leader ticks for Day 400 curves */}
                    {fig2RightLabels.map((lbl) => (
                      <g key={`f2lbl-${lbl.id}`} opacity={fig2HoveredId && fig2HoveredId !== lbl.id ? 0.25 : 1}>
                        <line x1={FW - PR + 2} y1={lbl.y} x2={FW - PR + 7} y2={lbl.ly} stroke={lbl.color} stroke-width="0.9" opacity="0.65" />
                        <text x={FW - PR + 9} y={lbl.ly + 3} fill={lbl.color} font-size="9.5" font-weight="700">
                          {lbl.label}
                        </text>
                      </g>
                    ))}
                  </svg>
                  {/* Round 32 (Opus P2 #6): Dedicated Non-Overlapping Zoomed Inset magnifying 10k -> 50k (Days 100 -> 400) with evenly spaced 10k..50k ticks & left-anchored early-stop stub labels! */}
                  {!fig2Indexed && (() => {
                    const insetMin = 10_000;
                    const insetMax = 50_000;
                    const lowerCurves = afterlifeCurves.filter(({ series }) =>
                      series.points.some((p) => p.score >= 8_000 && p.score <= insetMax * 1.15) &&
                      series.lastScore <= insetMax * 1.25,
                    );
                    if (lowerCurves.length < 2) return null;
                    const IH = 112, IPT = 22, IPB = 18;
                    const iPlotH = IH - IPT - IPB;
                    const iY = (v: number) => {
                      const cl = Math.max(insetMin, Math.min(insetMax, v));
                      return IPT + iPlotH - ((cl - insetMin) / (insetMax - insetMin)) * iPlotH;
                    };
                    const iTicks = [10_000, 20_000, 30_000, 40_000, 50_000];
                    const fmtInsetScore = (s: number) =>
                      s >= 1_000 && s < 100_000 ? `${(s / 1_000).toFixed(1)}k` : fmtStat(s);
                    const fullSpanInset = lowerCurves.filter(({ series }) => series.lastDay >= 360);
                    const earlyStopInset = lowerCurves.filter(({ series }) => series.lastDay < 360);
                    const insetRightRaw = fullSpanInset.map(({ run, series }) => {
                      const last = series.points[series.points.length - 1]!;
                      return { id: run.id, y: iY(last.score), label: `${run.modelShort} (${fmtInsetScore(last.score)})`, color: run.seriesHex };
                    });
                    const insetYMap = spreadLabelYs(insetRightRaw.map((r) => ({ id: r.id, y: r.y })), 12.5, IPT + 6, IPT + iPlotH - 3);
                    return (
                      <div class="obs-fig2-inset-wrap" aria-label="Zoomed lower cluster inset 10k to 50k">
                        <svg viewBox={`0 0 ${FW} ${IH}`} class="obs-fig-svg obs-fig2-inset-svg">
                          <rect x={PL} y={IPT} width={plotW} height={iPlotH} rx={3} fill="rgba(12, 18, 28, 0.72)" stroke="rgba(148, 163, 184, 0.25)" stroke-width="1" />
                          <text x={PL + 6} y={IPT - 6} fill="#cbd5e1" font-size="9.5" font-weight="700" letter-spacing="0.03em">
                            ZOOMED INSET · LOWER CLUSTER (10k → 50k LINEAR SCALE, DAYS 100–400)
                          </text>
                          {iTicks.map((tv) => {
                            const y = iY(tv);
                            return (
                              <g key={`it-${tv}`}>
                                <line x1={PL} x2={FW - PR} y1={y} y2={y} stroke="rgba(148,163,184,0.14)" stroke-width="1" />
                                <text x={PL - 8} y={y + 3} text-anchor="end" class="st-axis">{`${Math.round(tv / 1000)}k`}</text>
                              </g>
                            );
                          })}
                          {[100, 200, 300, 400].map((d) => {
                            const x = f2X(d);
                            return (
                              <g key={`ix-${d}`}>
                                <line x1={x} x2={x} y1={IPT} y2={IPT + iPlotH} stroke="rgba(148,163,184,0.12)" stroke-width="1" />
                                <text x={x} y={IH - 4} text-anchor="middle" class="st-axis">D{d}</text>
                              </g>
                            );
                          })}
                          {lowerCurves.map(({ run, series }) => {
                            const step = Math.max(1, Math.floor(series.points.length / 90));
                            const sampled = series.points.filter((_, idx) => idx % step === 0 || idx === series.points.length - 1);
                            const ptsStr = sampled.map((pt) => `${f2X(pt.day).toFixed(1)},${iY(pt.score).toFixed(1)}`).join(" ");
                            const probe = `${run.modelName} ${run.modelShort}`.toLowerCase();
                            const is2M = /inkling.*mini|\b2m\b/.test(probe);
                            const is2S = /inkling.*small|\b2s\b/.test(probe);
                            const isOpus = /\bopus\b/.test(probe);
                            const isStub = series.lastDay < 360;
                            const strokeStyle = isStub
                              ? { width: "2", dash: "4 3", offset: undefined as string | undefined }
                              : is2M
                                ? { width: "2.2", dash: "2 3", offset: undefined as string | undefined }
                                : is2S
                                  ? { width: "1.8", dash: undefined as string | undefined, offset: undefined as string | undefined }
                                  : isOpus
                                    ? { width: "2.2", dash: "7 3", offset: "3" }
                                    : { width: "2", dash: run.dashArray || undefined, offset: undefined as string | undefined };
                            const wpDays = is2S ? [150, 250, 350] : is2M ? [175, 275, 375] : isOpus ? [200, 300] : [];
                            const wps = wpDays
                              .map((wd) => series.points.find((p) => p.day === wd))
                              .filter((p): p is AfterlifeSeries["points"][number] => Boolean(p));
                            return (
                              <g
                                key={`inset-${run.id}`}
                                opacity={fig2HoveredId && fig2HoveredId !== run.id ? 0.22 : 1}
                                style="cursor:pointer"
                                onMouseEnter={() => setFig2HoveredId(run.id)}
                                onMouseLeave={() => setFig2HoveredId(null)}
                                onClick={() => selectAndClose(run)}
                              >
                                <polyline
                                  fill="none"
                                  stroke={run.seriesHex}
                                  stroke-width={strokeStyle.width}
                                  stroke-dasharray={strokeStyle.dash}
                                  stroke-dashoffset={strokeStyle.offset}
                                  points={ptsStr}
                                />
                                {wps.map((wp) => {
                                  const wx = f2X(wp.day);
                                  const wy = iY(wp.score);
                                  if (is2S) return <circle key={`iwp-${wp.day}`} cx={wx} cy={wy} r={2.8} fill="#f8fafc" stroke={run.seriesHex} stroke-width="1.3" />;
                                  if (is2M) return <SvgMarkerGlyph key={`iwp-${wp.day}`} shape="diamond" cx={wx} cy={wy} r={3.2} fill="#0d131e" stroke="#cbd5e1" strokeWidth={1.5} />;
                                  return <SvgMarkerGlyph key={`iwp-${wp.day}`} shape="triangle" cx={wx} cy={wy} r={3.3} fill="#fb7185" stroke="#0d131e" strokeWidth={1.0} />;
                                })}
                              </g>
                            );
                          })}
                          {/* Early-stopped stub curves (e.g. Terra D126, Neon D145/D163) de-collided cleanly beside their endpoints! */}
                          {(() => {
                            const insetStubRaw = earlyStopInset.map(({ run, series }) => {
                              const last = series.points[series.points.length - 1]!;
                              return { id: run.id, run, series, last, sx: f2X(last.day), sy: iY(last.score) };
                            });
                            const insetStubYMap = spreadLabelYs(
                              insetStubRaw.map((s) => ({ id: s.id, y: s.sy })),
                              13.5,
                              IPT + 7,
                              IPT + iPlotH - 3,
                            );
                            return insetStubRaw.map(({ id, run, series, last, sx, sy }) => {
                              const ty = insetStubYMap.get(id) ?? sy;
                              return (
                                <g key={`istub-${id}`} data-inset-stub={run.name} opacity={fig2HoveredId && fig2HoveredId !== id ? 0.25 : 1}>
                                  <SvgMarkerGlyph
                                    shape="cross"
                                    cx={sx}
                                    cy={sy}
                                    r={3.8}
                                    fill="#f43f5e"
                                    stroke="#fda4af"
                                    strokeWidth={1.3}
                                  />
                                  {Math.abs(ty - sy) > 1.5 && (
                                    <line x1={sx + 4} y1={sy} x2={sx + 9} y2={ty} stroke="#fda4af" stroke-width="0.8" opacity="0.65" />
                                  )}
                                  <text x={sx + 10} y={ty + 3} fill="#fda4af" font-size="9" font-weight="700">
                                    {run.modelShort} D{series.lastDay} ({fmtInsetScore(last.score)})
                                  </text>
                                </g>
                              );
                            });
                          })()}
                          {insetRightRaw.map((lbl) => {
                            const ly = insetYMap.get(lbl.id) ?? lbl.y;
                            return (
                              <g key={`ilbl-${lbl.id}`} opacity={fig2HoveredId && fig2HoveredId !== lbl.id ? 0.25 : 1}>
                                <line x1={FW - PR + 2} y1={lbl.y} x2={FW - PR + 7} y2={ly} stroke={lbl.color} stroke-width="0.9" opacity="0.65" />
                                <text x={FW - PR + 9} y={ly + 3} fill={lbl.color} font-size="9" font-weight="700">{lbl.label}</text>
                              </g>
                            );
                          })}
                        </svg>
                      </div>
                    );
                  })()}
                  {hoverTip?.fig === 2 && (
                    <div class="obs-floating-tip" style={`left:${hoverTip.xPct.toFixed(1)}%;top:${hoverTip.yPct.toFixed(1)}%`}>
                      <div>{hoverTip.title}</div>
                      <small>{hoverTip.detail}</small>
                    </div>
                  )}
                  <div class="obs-fig-foot">
                    <div class="obs-fig-legend">
                      {afterlifeCurves.map(({ run, series }) => {
                        const isVerifiedStall = series.stallVerified === true;
                        const isIncomplete = !isVerifiedStall && (series.regime === "incomplete" || series.lastDay < series.targetDay);
                        const probe = `${run.modelName} ${run.modelShort}`.toLowerCase();
                        const swatchStyle = isVerifiedStall || isIncomplete
                          ? { width: "2", dash: "4 3", offset: undefined as string | undefined }
                          : /inkling.*mini|\b2m\b/.test(probe)
                            ? { width: "2.2", dash: "2 3", offset: undefined as string | undefined }
                            : /inkling.*small|\b2s\b/.test(probe)
                              ? { width: "1.6", dash: undefined as string | undefined, offset: undefined as string | undefined }
                              : /\bopus\b/.test(probe)
                                ? { width: "2.3", dash: "7 3", offset: "3" }
                                : { width: "2.2", dash: run.dashArray || undefined, offset: undefined as string | undefined };
                        return (
                          <button
                            type="button"
                            class="fig-leg-btn"
                            onMouseEnter={() => setFig2HoveredId(run.id)}
                            onMouseLeave={() => setFig2HoveredId(null)}
                            onFocus={() => setFig2HoveredId(run.id)}
                            onBlur={() => setFig2HoveredId(null)}
                            onClick={() => selectAndClose(run)}
                          >
                            <svg class="fig-line-swatch" viewBox="0 0 22 8" width="22" height="8" aria-hidden="true">
                              <line
                                x1="0"
                                y1="4"
                                x2="22"
                                y2="4"
                                stroke={run.seriesHex}
                                stroke-width={swatchStyle.width}
                                stroke-dasharray={swatchStyle.dash}
                                stroke-dashoffset={swatchStyle.offset}
                              />
                            </svg>
                            <span>{run.modelShort} ({run.agents} ag)</span>
                            <em>{formatFig2SeriesStatus(series).legendLabel}</em>
                          </button>
                        );
                      })}
                    </div>
                    <p class="obs-fig-fn">Solid &amp; dashed strokes distinguish models within each AI lab; short dashed endpoints mark verified protocol stops (✕) or incomplete records (□).</p>
                  </div>
                </>
              )}
            </div>
          </section>

          {/* FIGURE 3: Autonomous Machine Regime Map */}
          <section ref={fig3Ref} id="findings-fig-3" class="obs-fig-card">
            <div class="obs-fig-head">
              <div>
                <span class="obs-fig-kicker">
                  Figure 3 · Dynamical Regimes ({fig3Data.plotted.length} plotted · {fig3Data.excluded.length} in Stalled/Undefined strip)
                </span>
                <h2>Autonomous Machine Regime Map: Day 100 Productivity vs. 30-Day Gain Acceleration</h2>
                <p>Color encodes AI Lab; shape encodes 30-day dynamical regime (<code>lateMeanGain / earlyMeanGain</code>). Stalled &amp; Undefined (<code>earlyMeanGain ≤ 0</code>) runs appear honestly in the dedicated strip below — never clamped onto the log axis.</p>
              </div>
            </div>
            <div class="obs-fig-chart">
              {fig3Data.plotted.length === 0 && fig3Data.excluded.length === 0 ? (
                <div class="obs-muted pad">No afterlife regime data available in this cohort.</div>
              ) : (
                <>
                  <svg viewBox={`0 0 ${FW} ${FH}`} class="obs-fig-svg" onClick={() => closeClusterPicker(false)}>
                    <text x={14} y={PT + plotH / 2} text-anchor="middle" class="st-axis-title" transform={`rotate(-90 14 ${PT + plotH / 2})`}>
                      30d Gain Accel (Late / Early, Log)
                    </text>
                    {/* True dynamic positive log ticks enclosing EVERY plotted run (0 clipped dots, 0 chevrons!) */}
                    {f3Ticks.map((v) => {
                      const y = f3Y(v);
                      if (y < PT - 2 || y > PT + plotH + 2) return null;
                      return (
                        <g>
                          <line x1={PL} x2={FW - PR} y1={y} y2={y} stroke="rgba(226,186,144,0.14)" stroke-width="1" />
                          <text x={PL - 8} y={y + 3.5} text-anchor="end" class="st-axis">{v >= 1 ? `${fmtStat(v)}×` : `${v}×`}</text>
                        </g>
                      );
                    })}
                    {/* Inline right-edge regime threshold lines (1.5x Accelerating & 0.9x Decelerating) */}
                    {([
                      { v: 1.5, label: "1.5× Accelerating", color: "#34d399" },
                      { v: 0.9, label: "0.9× Decelerating", color: "#fbbf24" },
                    ] as const).map((th) => {
                      const y = f3Y(th.v);
                      if (y < PT || y > PT + plotH) return null;
                      return (
                        <g>
                          <line x1={PL} x2={FW - PR} y1={y} y2={y} stroke={th.color} stroke-dasharray="4 3" stroke-width="1.2" opacity="0.72" />
                          <text x={FW - PR + 6} y={y + 3} fill={th.color} font-size="9.5" font-weight="700">{th.label}</text>
                        </g>
                      );
                    })}
                    {Array.from({ length: Math.max(2, f3Meta.maxXP - f3Meta.minXP + 1) }, (_, i) => f3Meta.minXP + i).map((pw) => {
                      const x = f3X(Math.pow(10, pw));
                      return (
                        <g>
                          <line x1={x} x2={x} y1={PT} y2={PT + plotH} stroke="rgba(226,186,144,0.12)" stroke-width="1" />
                          <text x={x} y={FH - 19} text-anchor="middle" class="st-axis">{fmtStat(Math.pow(10, pw))}/ag</text>
                        </g>
                      );
                    })}
                    <text x={PL + plotW / 2} y={FH - 3} text-anchor="middle" class="st-axis-title">
                      Day 100 Score / Agent (Log)
                    </text>
                    {fig3PlottedCoords.map((pt) => {
                      const tipTitle = `${pt.run.modelName} (${pt.run.name}) · ${pt.run.agents} agents`;
                      const tipDetail = `${fmtStat(pt.perAgent)}/ag · 30d Accel ${pt.accel.toFixed(2)}× (${formatRegimeBadge(pt.regime, pt.run.afterlifeLastDay).label})${pt.run.rulesSha ? ` · rules ${pt.run.rulesSha.slice(0, 8)}` : ""}`;
                      const isHot = hoveredRunId === pt.run.name;
                      return (
                        <g
                          key={pt.run.id}
                          class="obs-fig-hit"
                          role="button"
                          tabIndex={0}
                          data-run-id={pt.run.name}
                          data-run-name={pt.run.name}
                          data-regime={pt.regime}
                          data-clipped={pt.clippedLow || pt.clippedHigh ? "true" : "false"}
                          aria-label={`Load ${tipTitle}: ${tipDetail}`}
                          onMouseEnter={() => { setHoveredRunId(pt.run.name); showFloatingTip(3, pt.cx, pt.cy, tipTitle, tipDetail); }}
                          onFocus={() => { setHoveredRunId(pt.run.name); showFloatingTip(3, pt.cx, pt.cy, tipTitle, tipDetail); }}
                          onMouseLeave={() => { setHoveredRunId(null); setHoverTip(null); }}
                          onBlur={() => { setHoveredRunId(null); setHoverTip(null); }}
                          onClick={(e) => { e.stopPropagation(); handleFig3PointClick(pt, e.currentTarget); }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectAndClose(pt.run); }
                          }}
                        >
                          <circle cx={pt.cx} cy={pt.cy} r="6.5" fill="transparent" />
                          <SvgMarkerGlyph
                            shape={regimeShape(pt.regime)}
                            cx={pt.cx}
                            cy={pt.cy}
                            r={isHot ? 5.8 : 4.8}
                            fill={pt.run.labColor}
                            fillOpacity={isHot ? 1 : 0.82}
                            stroke={isHot ? "#ffffff" : "#0d131e"}
                            strokeWidth={isHot ? 1.8 : 1.15}
                          />
                        </g>
                      );
                    })}
                  </svg>
                  {hoverTip?.fig === 3 && !clusterPicker && (
                    <div class="obs-floating-tip" style={`left:${hoverTip.xPct.toFixed(1)}%;top:${hoverTip.yPct.toFixed(1)}%`}>
                      <div>{hoverTip.title}</div>
                      <small>{hoverTip.detail}</small>
                    </div>
                  )}
                  {clusterPicker?.fig === 3 && (
                    <div
                      ref={clusterPickerRef}
                      class="obs-cluster-picker"
                      role="menu"
                      aria-label="Choose run from overlapping cluster"
                      style={`left:${clusterPicker.xPct.toFixed(1)}%;top:${clusterPicker.yPct.toFixed(1)}%`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div class="obs-cluster-head">
                        <span>{clusterPicker.items.length} overlapping runs</span>
                        <button type="button" class="obs-x" onClick={() => closeClusterPicker(true)} aria-label="Close cluster picker">×</button>
                      </div>
                      {clusterPicker.items.map((it) => (
                        <button
                          key={it.run.id}
                          type="button"
                          role="menuitem"
                          data-run-id={it.run.name}
                          class="obs-cluster-btn"
                          onClick={() => { setClusterPicker(null); selectAndClose(it.run); }}
                        >
                          <i style={`background:${it.run.labColor}`} />
                          <span>{it.run.name}</span>
                          <small>{it.meta}</small>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Dedicated Horizontal Strip for Stalled, Incomplete, Reversal & Undefined Runs (ZERO fake clamping!) */}
                  {fig3Data.excluded.length > 0 && (
                    <div class="obs-fig3-strip" aria-label="Stalled, Incomplete, Reversal and Undefined continuation runs">
                      <div class="obs-fig3-strip-head">
                        <span>Stalled, Reversal &amp; Undefined Continuations ({fig3Data.excluded.length})</span>
                        <small>Separated honestly from positive log acceleration axis — click any run to inspect</small>
                      </div>
                      <div class="obs-fig3-strip-chips">
                        {fig3Data.excluded.map((ex) => (
                          <button
                            key={ex.run.id}
                            type="button"
                            data-run-id={ex.run.name}
                            data-run-name={ex.run.name}
                            class={`obs-fig3-chip${ex.regime === "undefined" || ex.regime === "incomplete" ? " kind-undef" : ""}`}
                            onClick={() => selectAndClose(ex.run)}
                            title={`${ex.run.modelName} (${ex.run.name}) · ${ex.reason}`}
                          >
                            <i style={`background:${ex.run.labColor}`} />
                            <span>{ex.regime === "incomplete" ? "□" : "✕"} {ex.run.modelShort} ({ex.run.agents} ag)</span>
                            <em>{ex.badge}</em>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div class="obs-fig-foot">
                    <div class="obs-fig-legend">
                      <span><b>▲</b> Accelerating (&gt;1.5×)</span>
                      <span><b>●</b> Near-Linear (0.9–1.5×)</span>
                      <span><b>▼</b> Decelerating (&lt;0.9×)</span>
                      <span><b>✕</b> Stalled / Incomplete / Mismatch / Reversal / Undefined (strip above)</span>
                      <span><i style="background:#10b981" />OpenAI ({fig3Data.labCounts.get("openai") ?? 0})</span>
                      <span><i style="background:#60a5fa" />DeepMind ({fig3Data.labCounts.get("google") ?? 0})</span>
                      <span><i style="background:#e0815e" />Anthropic ({fig3Data.labCounts.get("anthropic") ?? 0})</span>
                      <span><i style="background:#cbd5e1" />Thinking Machines ({fig3Data.labCounts.get("thinkingmachines") ?? 0})</span>
                    </div>
                  </div>
                </>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

/** Slim Anchored ERiDU v11 Run Spec & Provenance Popover (hotkey I). */
function SettlementInfoPopover({
  frame,
  activeRun,
  timeline,
  afterlifeSeries,
  afterlifeUnavailable = null,
  currentUrl,
  railLeftOffset,
  onOpenFindings,
  onOpenArchive,
  onClose,
}: {
  frame: ResearchDayFrame;
  activeRun: EnrichedRunOption | null;
  timeline?: readonly TimelineDayPoint[];
  afterlifeSeries?: AfterlifeSeries | null;
  afterlifeUnavailable?: UnavailableContinuationInfo | null;
  currentUrl: string;
  railLeftOffset: number;
  onOpenFindings: () => void;
  onOpenArchive: () => void;
  onClose: () => void;
}) {
  const [copiedMode, setCopiedMode] = useState<"none" | "bib" | "view" | "prov">("none");

  const brand = useMemo(() => resolveModelBrand(frame.modelId ?? activeRun?.rawModel ?? activeRun?.modelId, frame.runName), [frame.modelId, activeRun?.rawModel, activeRun?.modelId, frame.runName]);
  const title = frame.displayTitle ?? activeRun?.displayTitle ?? frame.runName;
  const logoUrl = frame.labLogo ?? activeRun?.labLogo ?? brand.logoUrl;
  const labId = frame.labId ?? activeRun?.labId ?? brand.labId;
  const seed = frame.seed ?? activeRun?.seed;
  const pinStatus = frame.pinStatus ?? activeRun?.pinStatus;
  const pinId = activeRun?.pinId;
  const rulesSha = frame.rulesSha ?? activeRun?.rulesSha;
  const rawModel = activeRun?.rawModel ?? frame.modelId ?? brand.rawModelId;
  const authD100Score = useMemo(
    () => resolveAuthoritativeDay100Score(activeRun?.finalScore, frame.day, frame.totalDays, frame.score, timeline),
    [activeRun?.finalScore, frame.day, frame.totalDays, frame.score, timeline],
  );
  const resolvedAfterlife = useMemo(() => {
    const liveSeries = afterlifeSeries ?? frame.afterlife ?? null;
    if (!activeRun && !liveSeries && !afterlifeUnavailable) return null;
    const baselineRun = activeRun
      ? { ...activeRun, finalScore: authD100Score }
      : { finalScore: authD100Score };
    return resolvePublishedContinuationSummary(
      baselineRun,
      liveSeries,
      afterlifeUnavailable,
    );
  }, [activeRun, authD100Score, afterlifeSeries, frame.afterlife, afterlifeUnavailable]);
  const afterlifeReg = formatRegimeBadge(
    resolvedAfterlife?.regime,
    resolvedAfterlife?.lastDay,
  );

  const flashCopied = (mode: "bib" | "view" | "prov") => {
    setCopiedMode(mode);
    window.setTimeout(() => setCopiedMode((cur) => (cur === mode ? "none" : cur)), 1800);
  };

  const copyBibtex = async () => {
    const bib = buildBibtexCitation({
      runName: frame.runName,
      title,
      modelId: rawModel,
      pinStatus,
      seed,
      rulesSha,
      day: frame.day,
      score: frame.score,
    });
    try {
      await navigator.clipboard.writeText(bib);
      flashCopied("bib");
    } catch { /* ignore */ }
  };

  const copyCurrentView = async () => {
    try {
      await navigator.clipboard.writeText(currentUrl);
      flashCopied("view");
    } catch { /* ignore */ }
  };

  const copyFullProvenance = async () => {
    const txt = buildFullProvenanceText({
      runName: frame.runName,
      title,
      labName: frame.labName ?? brand.labName,
      rawModel,
      agents: frame.agentCount,
      days: frame.totalDays,
      seed,
      pinStatus,
      pinId,
      rulesSha,
      fingerprint: frame.fingerprint ?? activeRun?.fingerprint,
      day: frame.day,
      score: frame.score,
      day100Score: authD100Score,
      afterlifeLastDay: activeRun?.afterlifeLastDay,
      afterlifeLastScore: activeRun?.afterlifeLastScore,
      afterlifeRegime: activeRun ? effectiveRunAfterlifeRegime(activeRun) : undefined,
      afterlifeStallVerified: activeRun ? isVerifiedStallRun(activeRun) : undefined,
      afterlifeSeries: afterlifeSeries ?? frame.afterlife ?? null,
      afterlifeUnavailable,
      url: currentUrl,
    });
    try {
      await navigator.clipboard.writeText(txt);
      flashCopied("prov");
    } catch { /* ignore */ }
  };

  return (
    <div class="obs-settlement-card slim-anchored" style={`left:${Math.max(14, railLeftOffset)}px;`} role="dialog" aria-label="Run Specification">
      <header class="obs-card-head">
        <div class="obs-head-title">
          <img src={logoUrl} alt="" class={`obs-spec-logo${isMonochromeLabLogo(labId) ? " mono" : ""}`} />
          <div class="obs-spec-title-col">
            <h3>{title}</h3>
            <small>ERiDU {frame.eriduVersion ?? "v11"} · {frame.runName}</small>
          </div>
        </div>
        <button type="button" class="obs-x" onClick={onClose} aria-label="Close Run Spec">×</button>
      </header>
      <div class="obs-settle-body slim">
        <dl class="obs-spec-dl">
          <div>
            <dt>Lab &amp; Model</dt>
            <dd>{frame.labName ?? brand.labName} · <code>{rawModel}</code></dd>
          </div>
          <div>
            <dt>Protocol</dt>
            <dd>
              {frame.agentCount} agents · {frame.totalDays}d Swarm
              {resolvedAfterlife ? formatProtocolContinuationSuffix(resolvedAfterlife) : ""}
            </dd>
          </div>
          <div>
            <dt>Seed</dt>
            <dd>{seed ? `Seed ${seed}` : "Default"}</dd>
          </div>
          <div>
            <dt>Model Pin</dt>
            <dd>
              {pinStatus === "verified" ? (
                <span class="obs-spec-chip pin-verified" title={`Provider returned immutable snapshot ID: ${pinId ?? "verified"}`}>Verified snapshot</span>
              ) : (
                <span class="obs-spec-chip pin-unpinned" title="Model pin unverified: provider did not return an immutable model digest; recorded under the live requested model alias">Unpinned (live alias)</span>
              )}
            </dd>
          </div>
          {rulesSha && (
            <div>
              <dt>Rules SHA</dt>
              <dd><code title={rulesSha}>{rulesSha.slice(0, 16)}…</code></dd>
            </div>
          )}
          {resolvedAfterlife?.hasContinuation ? (() => {
            const liveSeriesMeta = (afterlifeSeries ?? frame.afterlife ?? null) as MaybeValidatedSeries | null;
            return (
              <div>
                <dt>Afterlife</dt>
                <dd>
                  <b>{resolvedAfterlife.finalScore != null ? formatCompact(resolvedAfterlife.finalScore) : "—"}</b>{" "}
                  {resolvedAfterlife.loadFailed ? (
                    <span class="obs-regime-badge reg-stalled" data-spec-unavailable={resolvedAfterlife.unavailableKind ?? "error"}>
                      {resolvedAfterlife.unavailableKind === "missing" ? "Missing (404)" : "Load failed"}
                    </span>
                  ) : !resolvedAfterlife.isValid ? (
                    <span class="obs-regime-badge reg-stalled" data-spec-invalid="true">
                      Invalid · {formatValidationReason(liveSeriesMeta?.malformedReason)}
                    </span>
                  ) : (
                    <span class={`obs-regime-badge ${afterlifeReg.cls}`}>
                      {afterlifeReg.label}
                      {resolvedAfterlife.accel != null ? ` · ${resolvedAfterlife.accel.toFixed(2)}×` : ""}
                    </span>
                  )}
                  {resolvedAfterlife.catalogMismatch && (
                    <>
                      {" "}
                      <span class="obs-regime-badge reg-stalled" data-spec-conflict="catalog_mismatch" title="Catalog metadata conflicts with fetched continuation series">
                        Catalog Mismatch
                      </span>
                    </>
                  )}
                </dd>
              </div>
            );
          })() : null}
        </dl>

        <div class="obs-settle-actions">
          <button type="button" class="obs-stats-btn" onClick={() => { void copyBibtex(); }}>
            <span>{copiedMode === "bib" ? "BibTeX Copied ✓" : "Copy BibTeX Citation"}</span>
          </button>
          <button type="button" class="obs-mini-btn" onClick={() => { void copyCurrentView(); }}>
            {copiedMode === "view" ? "View Link Copied ✓" : "Copy current view"}
          </button>
          <button type="button" class="obs-mini-btn" onClick={() => { void copyFullProvenance(); }}>
            {copiedMode === "prov" ? "Provenance Copied ✓" : "Copy full provenance"}
          </button>
          <button type="button" class="obs-mini-btn" onClick={() => { onClose(); onOpenArchive(); }}>
            Switch Run
          </button>
          <button type="button" class="obs-mini-btn" onClick={() => { onClose(); onOpenFindings(); }}>
            Findings
          </button>
        </div>
      </div>
      <i class="obs-spec-caret" aria-hidden="true" />
    </div>
  );
}

const LEADERBOARD_SORTS: readonly { id: LeaderboardSortKey; label: string }[] = [
  { id: "wealth", label: "Wealth" },
  { id: "buildings", label: "Buildings" },
  { id: "coin", label: "Coin" },
  { id: "workers", label: "Workers" },
  { id: "policies", label: "Policies" },
];

const OBSERVATORY_MODAL_TABS: readonly { id: ObservatoryModalTab; label: string }[] = [
  { id: "overview", label: "Visual Overview" },
  { id: "trends", label: "Trajectory (1→400)" },
  { id: "matrix", label: "Agent Matrix" },
];

/** Exact unified day coordinate transform for the Trajectory chart across [minDay..maxDay] (Act I 1-100 or Full 1-400). */
export function trajectoryDayFromRatio(ratio: number, minDay: number, maxDay: number): number {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  return Math.max(minDay, Math.min(maxDay, Math.round(minDay + clamped * Math.max(0, maxDay - minDay))));
}

/** Unified Visual Economy & Statistics Observatory (3 first-class tabs: Visual Overview | Trajectory 1->400 | Agent Matrix). */
function ScoresModal({
  sourceId,
  frame,
  timeline,
  afterlifeDay = null,
  afterlifeLoad,
  catalogAdvertisedAfterlife = false,
  catalogFinalScore = null,
  onRetryAfterlife,
  initialTab = "overview",
  onSelectDay,
  onSelectAfterlifeDay,
  onJumpSeat,
  onClose,
}: {
  sourceId: string;
  frame: ResearchDayFrame;
  timeline: readonly TimelineDayPoint[];
  afterlifeDay?: number | null;
  afterlifeLoad?: AfterlifeLoadState;
  catalogAdvertisedAfterlife?: boolean;
  catalogFinalScore?: number | null;
  onRetryAfterlife?: () => void;
  initialTab?: ObservatoryModalTab;
  onSelectDay: (day: number) => void;
  onSelectAfterlifeDay?: (day: number) => void;
  onJumpSeat: (seat: string) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<ObservatoryModalTab>(initialTab);
  const [sortKey, setSortKey] = useState<LeaderboardSortKey>("wealth");

  // Full Trajectory (Days 1->100 + real machine-only 100->400 continuation)
  const [history, setHistory] = useState<RunHistoryData | null>(null);
  const [localAfterlifeLoad, setLocalAfterlifeLoad] = useState<AfterlifeLoadState>({ status: "idle", series: null });
  const [localAfterlifeRetry, setLocalAfterlifeRetry] = useState(0);
  const [histErr, setHistErr] = useState<string | null>(null);
  const [enabled, setEnabled] = useState<Set<string>>(() => new Set(["score"]));
  const [logScale, setLogScale] = useState(true);
  const [trajDomain, setTrajDomain] = useState<"full" | "act1">("full");
  const [hoverDay, setHoverDay] = useState<number | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useModalFocusTrap(dialogRef, true, onClose);

  useEffect(() => {
    let alive = true;
    setHistErr(null);
    loadObservatoryHistory(sourceId, frame.totalDays).then(
      (h) => { if (alive) setHistory(h); },
      (e: unknown) => { if (alive) setHistErr(e instanceof Error ? e.message : String(e)); },
    );
    if (!afterlifeLoad) {
      if (!frame.isSynthetic && frame.runName) {
        setLocalAfterlifeLoad({ status: "loading", series: null });
        loadRunAfterlifeResult(frame.runName)
          .then((res) => { if (alive) setLocalAfterlifeLoad(res); })
          .catch((err) => { if (alive) setLocalAfterlifeLoad({ status: "error", series: null, error: err instanceof Error ? err.message : String(err) }); });
      } else {
        setLocalAfterlifeLoad({ status: "missing", series: null });
      }
    }
    return () => { alive = false; };
  }, [sourceId, frame.totalDays, frame.isSynthetic, frame.runName, afterlifeLoad, localAfterlifeRetry]);

  const effectiveAfterlifeLoad = afterlifeLoad ?? localAfterlifeLoad;
  const rawAfterlife = effectiveAfterlifeLoad.status === "ok" ? effectiveAfterlifeLoad.series : null;
  const afterlifeInvalidReason = rawAfterlife &&
    ((rawAfterlife as MaybeValidatedSeries).valid === false || (rawAfterlife as MaybeValidatedSeries).contiguous === false)
    ? ((rawAfterlife as MaybeValidatedSeries).malformedReason ?? "invalid_continuation")
    : null;
  const afterlife = afterlifeInvalidReason ? null : rawAfterlife;
  const handleRetryAfterlife = () => {
    if (onRetryAfterlife) {
      onRetryAfterlife();
    } else if (frame.runName) {
      clearAfterlifeCache(frame.runName);
      setLocalAfterlifeRetry((n) => n + 1);
    }
  };

  const econ = useMemo(() => aggregateCityEconomy(frame), [frame]);
  const wealthComp = useMemo(() => wealthCompositionOf(frame), [frame]);
  const ltExt = frame.ledgerTotals as (NonNullable<ResearchDayFrame["ledgerTotals"]> & { totalWealth?: number }) | undefined;
  const grossWealthTotal = useMemo(() => {
    const compSum = wealthComp.reduce((s, x) => s + x.value, 0);
    return ltExt?.totalWealth && ltExt.totalWealth > 0 ? ltExt.totalWealth : compSum;
  }, [wealthComp, ltExt?.totalWealth]);
  const startWealthVal = Math.max(0, Math.round(frame.startWealth ?? Math.max(0, grossWealthTotal - econ.score)));
  const computeSurplusVal = Math.max(0, ltExt?.computeSurplus ?? 0);
  const ranked = useMemo(() => rankAgentsByMetric(frame.agents, sortKey), [frame.agents, sortKey]);
  const concentration = useMemo(
    () => computeGiniAndTopShare(frame.agents.map((a) => a.wealth)),
    [frame.agents],
  );
  const stockDonutSlices = useMemo(
    () => rollupPieSlices(
      [...econ.stockpiles]
        .filter((g) => g.qty > 0)
        .sort((a, b) => b.qty - a.qty)
        .map((g) => ({ label: g.good, value: g.qty, color: g.color })),
      6,
    ),
    [econ.stockpiles],
  );
  const totalStockUnits = useMemo(() => econ.stockpiles.reduce((s, g) => s + g.qty, 0), [econ.stockpiles]);

  const curTimelineIdx = useMemo(() => {
    if (!timeline.length) return 0;
    let best = 0, bestDiff = Infinity;
    for (let i = 0; i < timeline.length; i++) {
      const diff = Math.abs(timeline[i]!.day - frame.day);
      if (diff < bestDiff) { bestDiff = diff; best = i; }
    }
    return best;
  }, [timeline, frame.day]);

  const scoreSeries = useMemo(() => timeline.map((p) => p.score), [timeline]);
  const workersSeries = useMemo(() => timeline.map((p) => p.workers), [timeline]);
  const bldgSeries = useMemo(() => timeline.map((p) => p.buildingsValue), [timeline]);
  const policySeries = useMemo(() => timeline.map((p) => p.policies), [timeline]);
  const peakScore = useMemo(() => Math.max(frame.score, ...scoreSeries, 0), [frame.score, scoreSeries]);
  const peakWorkers = useMemo(() => Math.max(econ.totalWorkers, ...workersSeries, 0), [econ.totalWorkers, workersSeries]);
  const peakPolicies = useMemo(() => Math.max(frame.totalPolicies, ...policySeries, 0), [frame.totalPolicies, policySeries]);

  const maxAgentWealth = useMemo(() => Math.max(1, ...frame.agents.map((a) => a.wealth)), [frame.agents]);
  const maxAgentBldgs = useMemo(() => Math.max(1, ...frame.agents.map((a) => a.totalBuildings)), [frame.agents]);
  const maxAgentWorkers = useMemo(() => Math.max(1, ...frame.agents.map((a) => a.workers)), [frame.agents]);
  const maxAgentPolicies = useMemo(() => Math.max(1, ...frame.agents.map((a) => a.policyCount)), [frame.agents]);

  // Trends SVG math — ONE unified day domain transform across Act I (1-100) or Full (1-lastDay)
  const toggleSeries = (id: string) => {
    setEnabled((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        if (next.size > 1) next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };
  const activeSeries = useMemo(
    () => (history ? history.series.filter((s) => enabled.has(s.id)) : []),
    [history, enabled],
  );
  const TW = 500, TH = 310, TPL = 76, TPR = 40, TPT = 28, TPB = 34;
  const tPlotW = TW - TPL - TPR;
  const tPlotH = TH - TPT - TPB;
  const tDays = history?.days ?? [];
  const tMinD = tDays[0] ?? 1;
  const act1MaxD = Math.max(tMinD + 1, tDays[tDays.length - 1] ?? frame.totalDays ?? 100);
  const afterlifeAvailable = !!afterlife && afterlife.points.length > 1 && afterlife.lastDay > act1MaxD;
  const showFullAfterlife = afterlifeAvailable && trajDomain === "full";
  const tMaxD = showFullAfterlife ? afterlife!.lastDay : act1MaxD;
  const tXOf = (d: number) => TPL + ((Math.max(tMinD, Math.min(tMaxD, d)) - tMinD) / Math.max(1, tMaxD - tMinD)) * tPlotW;
  const selectedDisplayDay = afterlifeDay != null && afterlifeDay > act1MaxD ? afterlifeDay : frame.day;

  const lookupAct1Idx = useCallback((day: number) => {
    if (!tDays.length) return -1;
    let best = 0, bestDiff = Infinity;
    for (let i = 0; i < tDays.length; i++) {
      const diff = Math.abs(tDays[i]! - day);
      if (diff < bestDiff) { bestDiff = diff; best = i; }
    }
    return best;
  }, [tDays]);

  const lookupAfterlifeScore = useCallback((day: number): number | null => {
    if (!afterlife?.points.length) return null;
    const exact = afterlife.points.find((p) => p.day === day);
    return exact ? exact.score : null;
  }, [afterlife]);

  const tCurIdx = useMemo(() => lookupAct1Idx(frame.day), [lookupAct1Idx, frame.day]);
  const singleMode = activeSeries.length === 1;
  const scoreOnlyMode = singleMode && activeSeries[0]!.id === "score";

  const scorePeakAct1 = useMemo(
    () => Math.max(1, ...(history?.series.find((s) => s.id === "score")?.values ?? [1])),
    [history],
  );
  const scorePeakInView = useMemo(() => {
    if (!showFullAfterlife || !afterlife) return scorePeakAct1;
    return Math.max(scorePeakAct1, ...afterlife.points.map((p) => p.score));
  }, [scorePeakAct1, showFullAfterlife, afterlife]);

  const peakForSeries = useCallback((s: StatSeries) => {
    if (s.id === "score") return scorePeakInView;
    return Math.max(1, ...s.values);
  }, [scorePeakInView]);

  // Absolute currency log10 bounds when ONLY Score is plotted so Act I (1k -> 13.8M) rises vividly!
  const absScoreLogBounds = useMemo(() => {
    const scoreVals = (history?.series.find((s) => s.id === "score")?.values ?? []).filter((v) => v > 0);
    const minS = scoreVals.length ? Math.min(...scoreVals) : 1_000;
    const minPow = Math.max(2, Math.floor(Math.log10(Math.max(100, minS))));
    const maxPow = Math.max(minPow + 2, Math.ceil(Math.log10(Math.max(1_000, scorePeakInView))));
    return { minPow, maxPow };
  }, [history, scorePeakInView]);

  const singleMax = singleMode ? peakForSeries(activeSeries[0]!) : 100;
  const tTransform = (v: number, seriesMax: number) => {
    const safe = Math.max(0, v);
    if (scoreOnlyMode && logScale) {
      const { minPow, maxPow } = absScoreLogBounds;
      const lv = Math.log10(Math.max(Math.pow(10, minPow), safe));
      return Math.max(0, Math.min(1, (lv - minPow) / Math.max(1, maxPow - minPow)));
    }
    const peak = Math.max(1, singleMode ? singleMax : seriesMax);
    if (logScale) return trendLogTransform(safe, peak);
    return Math.min(1, safe / peak);
  };
  const tYOf = (t: number) => TPT + tPlotH - Math.max(0, Math.min(1, t)) * tPlotH;
  const tYTicks: Array<{ t: number; label: string }> = scoreOnlyMode && logScale
    ? Array.from(
      { length: Math.max(2, absScoreLogBounds.maxPow - absScoreLogBounds.minPow + 1) },
      (_, i) => {
        const pw = absScoreLogBounds.minPow + i;
        const span = Math.max(1, absScoreLogBounds.maxPow - absScoreLogBounds.minPow);
        return { t: i / span, label: fmtStat(Math.pow(10, pw)) };
      },
    )
    : logScale
      ? [
        { t: 0, label: singleMode ? `≤${fmtStat(singleMax * 1e-3)}` : "≤0.1%" },
        { t: 1 / 3, label: singleMode ? fmtStat(singleMax * 1e-2) : "1%" },
        { t: 2 / 3, label: singleMode ? fmtStat(singleMax * 1e-1) : "10%" },
        { t: 1, label: singleMode ? fmtStat(singleMax) : "100%" },
      ]
      : [0, 0.25, 0.5, 0.75, 1].map((t) => ({
        t,
        label: singleMode ? fmtStat(t * singleMax) : `${Math.round(t * 100)}%`,
      }));
  const tXTicks = useMemo(
    () => (showFullAfterlife
      ? [1, 100, 200, 300, tMaxD].filter((d, i, arr) => d <= tMaxD && arr.indexOf(d) === i)
      : niceDayTicks(tMinD, tMaxD)),
    [showFullAfterlife, tMinD, tMaxD],
  );
  const yAxisTitle = scoreOnlyMode && logScale
    ? "Score (Absolute Log10)"
    : singleMode
      ? `${activeSeries[0]!.label}${logScale ? " (Log10)" : ""}`
      : logScale
        ? "Share of Peak (Log10)"
        : "% of Metric Peak";

  const raceRows = ranked;
  const eventsUnavailable = Boolean(frame.eventsUnavailable);
  const trajTabLabel = afterlifeAvailable ? `Trajectory (1→${afterlife!.lastDay})` : "Trajectory (1→400)";

  return (
    <div class="obs-modal-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        class="obs-scores-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Economy and Statistics Observatory"
        onClick={(e) => e.stopPropagation()}
      >
        <header class="obs-stats-head">
          <div class="obs-head-title">
            <span class="obs-scores-badge">★</span>
            <div>
              <h2>ECONOMY &amp; STATISTICS</h2>
              <small>
                {frame.runName} ·{" "}
                {afterlifeDay != null && afterlifeDay > frame.totalDays && !afterlifeAvailable
                  ? `Day ${selectedDisplayDay} · ${afterlifeInvalidReason ? `Validation failed · ${formatValidationReason(afterlifeInvalidReason)}` : effectiveAfterlifeLoad.status === "error" ? "Continuation unavailable" : effectiveAfterlifeLoad.status === "missing" && catalogAdvertisedAfterlife ? "Missing (404)" : effectiveAfterlifeLoad.status === "loading" ? "Loading continuation…" : "No continuation"}`
                  : `Day ${selectedDisplayDay}/${afterlifeAvailable ? afterlife!.lastDay : frame.totalDays}`}{" "}
                · {frame.agentCount} agents
              </small>
            </div>
          </div>
          <div class="obs-modal-tabs" role="tablist" aria-label="Economy observatory tabs">
            {OBSERVATORY_MODAL_TABS.map((t) => (
              <button
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
              >
                {t.id === "trends" ? trajTabLabel : t.label}
              </button>
            ))}
          </div>
          <div class="obs-stats-tools">
            <button type="button" class="obs-x" onClick={onClose} aria-label="Close Economy & Statistics">×</button>
          </div>
        </header>

        <div class="obs-scores-body">
          {/* TAB 1: VISUAL OVERVIEW */}
          {tab === "overview" && (() => {
            const inAct2 = afterlifeDay != null && (afterlifeDay > frame.totalDays);
            const machineDisplay = resolveMachineDayDisplay(effectiveAfterlifeLoad, afterlifeDay, econ.score, catalogFinalScore);
            const topCargo = econ.tradeGoodsToday.slice(0, 6);
            const otherCargoQty = econ.tradeGoodsToday.slice(6).reduce((s, g) => s + g.qty, 0);
            const d100Tag = inAct2 ? <span class="obs-d100-badge">D{frame.totalDays}</span> : null;
            return (
              <>
                {inAct2 && (
                  <div class="obs-vis-kpis">
                    <div class="obs-vis-kpi hero" style="grid-column: 1 / -1;">
                      <div class="vk-top">
                        <div>
                          <small>
                            Machine Score (Day {selectedDisplayDay} · {hasValidAfterlifeTelemetry(machineDisplay, afterlife) ? "0 LLM calls" : "Machine protocol · 0-LLM"})
                          </small>
                          <b data-act2-score="overview">{machineDisplay.dayScoreText}</b>
                        </div>
                        {machineDisplay.status === "error" || machineDisplay.status === "invalid" || (machineDisplay.status === "missing" && catalogAdvertisedAfterlife) ? (
                          <div class="obs-inline-err-bar" role="alert">
                            <span>
                              {machineDisplay.status === "invalid"
                                ? `Validation failed · ${formatValidationReason(machineDisplay.errorReason)}`
                                : machineDisplay.status === "missing"
                                  ? "Missing (404)"
                                  : "Continuation unavailable"}
                            </span>
                            <button type="button" class="ab-btn primary" onClick={handleRetryAfterlife}>
                              {machineDisplay.status === "invalid" ? "Reload" : "Retry"}
                            </button>
                          </div>
                        ) : (
                          <MiniSparklineSvg values={scoreSeries} color="#df6e45" width={96} height={30} currentIdx={curTimelineIdx} />
                        )}
                      </div>
                      <span>
                        D{frame.totalDays} Base {fmtStat(econ.score)}
                        {afterlife
                          ? ` · Final D${afterlife.lastDay} ${fmtStat(afterlife.lastScore)} · Peak ${fmtStat(scorePeakInView)}`
                          : machineDisplay.status === "missing" && catalogAdvertisedAfterlife
                            ? " · Continuation artifact missing (HTTP 404)"
                            : machineDisplay.status !== "error" && machineDisplay.status !== "invalid" && machineDisplay.catalogFinalScore != null
                              ? ` · Catalog Final ${fmtStat(machineDisplay.catalogFinalScore)}`
                              : machineDisplay.status === "missing"
                                ? " · No post-agent continuation recorded"
                                : ""}
                      </span>
                    </div>
                  </div>
                )}

                <div class={inAct2 ? "obs-d100-snap-sec" : undefined}>
                  {inAct2 && (
                    <div class="obs-d100-snap-head">
                      <h3>Day {frame.totalDays} Recorded City Baseline</h3>
                      <span class="obs-muted">Recorded per-agent structural breakdown at departure · 3D view illustrates autonomous Act II expansion</span>
                    </div>
                  )}

                  {/* Hero Visual KPI Cards with Embedded 100-Day SVG Sparklines */}
                  <div class="obs-vis-kpis">
                    {!inAct2 && (
                      <div class="obs-vis-kpi hero">
                        <div class="vk-top">
                          <div>
                            <small>City Score</small>
                            <b>{fmtStat(econ.score)}</b>
                          </div>
                          <MiniSparklineSvg values={scoreSeries} color="#fbbf24" width={74} height={28} currentIdx={curTimelineIdx} />
                        </div>
                        <span>Day {frame.day} · Peak {fmtStat(peakScore)}</span>
                      </div>
                    )}
                    <div class="obs-vis-kpi">
                      <div class="vk-top">
                        <div>
                          <small>Active Workforce {d100Tag}</small>
                          <b>{fmtStat(econ.totalWorkers)}</b>
                        </div>
                        <MiniSparklineSvg values={workersSeries} color="#e2b466" width={74} height={28} currentIdx={curTimelineIdx} />
                      </div>
                      <span>Peak {fmtStat(peakWorkers)} · {frame.asleepCount}/{frame.agentCount} asleep · {frame.agentCount} agents</span>
                    </div>
                    <div class="obs-vis-kpi">
                      <div class="vk-top">
                        <div>
                          <small>Buildings &amp; Castle {d100Tag}</small>
                          <b>{fmtStat(econ.totalBuildings)}</b>
                        </div>
                        <MiniSparklineSvg values={bldgSeries} color="#38bdf8" width={74} height={28} currentIdx={curTimelineIdx} />
                      </div>
                      <span>Castle L{econ.castleLevel} · {pluralize(econ.monumentsBuiltCount, "monument")}</span>
                    </div>
                    <div class="obs-vis-kpi">
                      <div class="vk-top">
                        <div>
                          <small>Automation &amp; Policies {d100Tag}</small>
                          <b>{frame.totalPolicies}</b>
                        </div>
                        <MiniSparklineSvg values={policySeries} color="#c084fc" width={74} height={28} currentIdx={curTimelineIdx} />
                      </div>
                      <span>
                        {eventsUnavailable
                          ? `— policy runs · — auto carts · Peak ${peakPolicies}`
                          : `${frame.totalFiringsToday} policy runs · ${econ.policyAutomationPct}% auto carts · Peak ${peakPolicies}`}
                      </span>
                    </div>
                  </div>

                  {/* Wealth Composition Stacked Bar (100% Exact Snapshot Gross Wealth; explicit Gross - Start equation) */}
                  {wealthComp.length > 0 && (
                    <div class="obs-wealth-comp">
                      <div class="obs-sec-head">
                        <h4>Wealth Composition {d100Tag}</h4>
                        <div class="obs-comp-meta">
                          <span>
                            Day {frame.day} · 100% of <b>{fmtStat(grossWealthTotal)}</b> Gross Wealth
                          </span>
                          <span class="obs-comp-pill">
                            Score = Gross Wealth − Start Wealth ({fmtStat(grossWealthTotal, { exact: true })} − {fmtStat(startWealthVal, { exact: true })} = {fmtStat(econ.score, { exact: true })})
                          </span>
                          {computeSurplusVal > 0 && (
                            <span
                              class="obs-comp-pill compute"
                              title="Unspent LLM compute budget credits under the value_first scoring rule. Tracked separately as efficiency telemetry and not added to Gross Wealth or Score."
                            >
                              Compute Surplus: {fmtStat(computeSurplusVal, { exact: true })}
                            </span>
                          )}
                        </div>
                      </div>
                      <div class="obs-comp-bar" aria-label="Wealth composition breakdown">
                        {wealthComp.filter((seg) => seg.pct >= 0.25).map((seg) => (
                          <div
                            class="obs-comp-seg"
                            style={`width:${seg.pct.toFixed(2)}%;background:${seg.color}`}
                            title={`${seg.label}: ${fmtStat(seg.value)} (${seg.pct.toFixed(1)}%)`}
                          />
                        ))}
                      </div>
                      <div class="obs-comp-legend">
                        {wealthComp.map((seg) => (
                          <span>
                            <i style={`background:${seg.color}`} />
                            {seg.label} <b>{fmtStat(seg.value)}</b>
                            <em>{seg.pct >= 0.1 ? `${seg.pct.toFixed(1)}%` : "<0.1%"}</em>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Visual Centerpiece: Compact All-Agents Race-Bars w/ Gini + Commodity Donut Wheel & Cargo */}
                  <div class="obs-vis-split">
                    <section class="obs-race-panel" aria-label="Visual Agent Leaderboard Race-Bars">
                      <div class="obs-lb-head">
                        <div class="obs-lb-title-wrap">
                          <h3>Agent Leaderboard ({frame.agentCount}) {d100Tag}</h3>
                          <span class="obs-gini-pill" title="Wealth inequality (Gini) & largest single-agent share on this day">
                            Gini <b>{concentration.gini.toFixed(2)}</b> · Top-1 <b>{concentration.top1SharePct.toFixed(1)}%</b>
                          </span>
                        </div>
                        <div class="obs-lb-tabs" role="tablist" aria-label="Race-bar sort metric">
                          {LEADERBOARD_SORTS.map((s) => (
                            <button
                              type="button"
                              role="tab"
                              aria-selected={sortKey === s.id}
                              onClick={() => setSortKey(s.id)}
                            >
                              {s.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div class="obs-race-list compact-all">
                        {raceRows.map((row) => {
                          const a = row.agent;
                          const colorCss = `#${a.colorHex.toString(16).padStart(6, "0")}`;
                          return (
                            <button
                              type="button"
                              class="obs-race-row"
                              onClick={() => { onClose(); onJumpSeat(a.seat); }}
                              title={`Go to ${a.displayName} (${deriveArchetypeFromRoles(a)})`}
                            >
                              <span class={`obs-rank-num${row.rank <= 3 ? ` r${row.rank}` : ""}`}>#{row.rank}</span>
                              <i class="obs-swatch" style={`background:${colorCss}`} />
                              <div class="obs-race-main">
                                <div class="obs-race-top">
                                  <b>{a.displayName}</b>
                                  <small>{deriveArchetypeFromRoles(a)}</small>
                                  <span class="obs-race-val">{fmtStat(row.value)}</span>
                                </div>
                                <div class="obs-race-bar">
                                  <i style={`width:${Math.max(2, row.barPct).toFixed(1)}%;background:${colorCss}`} />
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </section>

                    <section class="obs-donut-panel" aria-label="Commodity Stockpile Donut Wheel">
                      <div class="obs-sec-head">
                        <h4>Commodity Stockpile Wheel {d100Tag}</h4>
                        <span>{fmtStat(totalStockUnits)} total units</span>
                      </div>
                      <div class="obs-donut-wrap">
                        <DonutChartSvg
                          slices={stockDonutSlices}
                          centerLabel={fmtStat(totalStockUnits)}
                          centerSub="in stock"
                          size={130}
                        />
                        <div class="obs-donut-legend">
                          {econ.stockpiles.map((g) => (
                            <span class={`obs-good-chip${g.qty === 0 ? " zero" : ""}`}>
                              <i style={`background:${g.color}`} />
                              <span class="g-lbl">{g.good}</span>
                              <b>{fmtStat(g.qty)}</b>
                            </span>
                          ))}
                        </div>
                      </div>
                      <div class="obs-donut-trade">
                        <div class="obs-sec-head">
                          <h4>{inAct2 ? `Cargo Moved on D${frame.totalDays}` : "Cargo Moved Today"}</h4>
                          <span>
                            {eventsUnavailable
                              ? "— units · — trips"
                              : `${fmtStat(econ.totalGoodsMovedToday)} units · ${pluralize(frame.carts.length, "trip")}`}
                          </span>
                        </div>
                        <p class="obs-trade-scope-note">All deliveries incl. Castle &amp; harbor traders (Trajectory &ldquo;Inter-Agent Trade&rdquo; counts peer gives/takes only).</p>
                        <div class="obs-econ-chips">
                          {eventsUnavailable ? (
                            <span class="obs-muted">Event data unavailable for Day {frame.day}.</span>
                          ) : econ.tradeGoodsToday.length === 0 ? (
                            <span class="obs-muted">No cart shipments on Day {frame.day}.</span>
                          ) : (
                            <>
                              {topCargo.map((g) => (
                                <span class="obs-good-chip">
                                  <i style={`background:${g.color}`} />
                                  <span>{g.good}</span>
                                  <b>{fmtStat(g.qty)}</b>
                                </span>
                              ))}
                              {otherCargoQty > 0 && (
                                <span class="obs-good-chip" title="Remaining active goods summing to 100% of total cargo moved">
                                  <i style="background:#94a3b8" />
                                  <span>Other</span>
                                  <b>{fmtStat(otherCargoQty)}</b>
                                </span>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    </section>
                  </div>
                </div>
              </>
            );
          })()}

          {/* TAB 2: TRAJECTORY (1->400) — Unified Pointer Domain, Segmented Era & Scale Controls, Reconciled 4-Column Peaks */}
          {tab === "trends" && (
            <div class="obs-stats-body embedded">
              <div class="obs-stats-chart-wrap">
                <div class="obs-traj-controls">
                  {afterlifeAvailable ? (
                    <div class="obs-scale-seg" role="group" aria-label="Trajectory time domain">
                      <button type="button" aria-pressed={trajDomain === "act1"} onClick={() => setTrajDomain("act1")}>
                        Act I (1–{act1MaxD})
                      </button>
                      <button type="button" aria-pressed={trajDomain === "full"} onClick={() => setTrajDomain("full")}>
                        Full (1–{afterlife!.lastDay})
                      </button>
                    </div>
                  ) : effectiveAfterlifeLoad.status === "error" || (effectiveAfterlifeLoad.status === "missing" && catalogAdvertisedAfterlife) || afterlifeInvalidReason ? (
                    <div class="obs-inline-err-bar" role="alert">
                      <span>
                        {afterlifeInvalidReason
                          ? `Validation failed · ${formatValidationReason(afterlifeInvalidReason)}`
                          : effectiveAfterlifeLoad.status === "missing"
                            ? "Missing (404)"
                            : `Continuation unavailable (${effectiveAfterlifeLoad.error || "load failed"})`}
                      </span>
                      <button type="button" class="ab-btn primary" onClick={handleRetryAfterlife}>
                        {afterlifeInvalidReason ? "Reload" : "Retry"}
                      </button>
                    </div>
                  ) : (
                    <span class="obs-muted">Act I Swarm Era (Days 1–{act1MaxD})</span>
                  )}
                  <div class="obs-scale-seg" role="group" aria-label="Trajectory y-axis scale">
                    <button type="button" aria-pressed={!logScale} onClick={() => setLogScale(false)}>Linear</button>
                    <button type="button" aria-pressed={logScale} onClick={() => setLogScale(true)}>Log</button>
                  </div>
                </div>
                {histErr ? (
                  <div class="obs-muted">Could not load trends: {histErr}</div>
                ) : !history ? (
                  <div class="obs-muted">Loading run trajectory…</div>
                ) : (
                  <>
                    <svg
                      class="obs-stats-svg"
                      viewBox={`0 0 ${TW} ${TH}`}
                      onMouseMove={(e) => {
                        if (!tDays.length) return;
                        const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
                        const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * TW;
                        const frac = Math.max(0, Math.min(1, (relX - TPL) / tPlotW));
                        setHoverDay(trajectoryDayFromRatio(frac, tMinD, tMaxD));
                      }}
                      onMouseLeave={() => setHoverDay(null)}
                      onClick={(e) => {
                        if (!tDays.length) return;
                        const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
                        const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * TW;
                        const frac = Math.max(0, Math.min(1, (relX - TPL) / tPlotW));
                        const clickedDay = trajectoryDayFromRatio(frac, tMinD, tMaxD);
                        if (clickedDay > act1MaxD && onSelectAfterlifeDay) {
                          onSelectAfterlifeDay(clickedDay);
                        } else {
                          onSelectDay(Math.max(1, Math.min(act1MaxD, clickedDay)));
                        }
                      }}
                    >
                      <text
                        x={14}
                        y={TPT + tPlotH / 2}
                        text-anchor="middle"
                        class="st-axis-title"
                        transform={`rotate(-90 14 ${TPT + tPlotH / 2})`}
                      >
                        {yAxisTitle}
                      </text>
                      {tYTicks.map((tick) => {
                        const y = tYOf(tick.t);
                        return (
                          <g>
                            <line x1={TPL} x2={TW - TPR} y1={y} y2={y} stroke="rgba(148,163,184,0.18)" stroke-width="1" />
                            <text x={TPL - 8} y={y + 3.5} text-anchor="end" class="st-axis">{tick.label}</text>
                          </g>
                        );
                      })}
                      {tXTicks.map((d) => {
                        const x = tXOf(d);
                        return (
                          <g>
                            <line x1={x} x2={x} y1={TPT} y2={TPT + tPlotH} stroke="rgba(148,163,184,0.14)" stroke-width="1" />
                            <text x={x} y={TH - 9} text-anchor="middle" class="st-axis">Day {d}</text>
                          </g>
                        );
                      })}
                      {selectedDisplayDay >= tMinD && selectedDisplayDay <= tMaxD && (() => {
                        const cx = tXOf(selectedDisplayDay);
                        const pillX = Math.max(TPL + 44, Math.min(TW - TPR - 44, cx));
                        const isAct2 = selectedDisplayDay > act1MaxD;
                        const cursorY2 = showFullAfterlife && afterlife ? TPT + tPlotH - 32 : TPT + tPlotH;
                        return (
                          <g>
                            <line x1={cx} x2={cx} y1={TPT} y2={cursorY2} stroke={isAct2 ? "rgba(223, 110, 69, 0.88)" : "rgba(226, 180, 102, 0.82)"} stroke-width="1.4" stroke-dasharray="3 3" />
                            <rect x={pillX - 42} y={2} width={84} height={22} rx={4} fill={isAct2 ? "#4a1f12" : "#2b2016"} stroke={isAct2 ? "#df6e45" : "#e2b466"} stroke-width="1" />
                            <text x={pillX} y={17} text-anchor="middle" class="st-cur-pill">Day {selectedDisplayDay}</text>
                          </g>
                        );
                      })()}
                      {showFullAfterlife && afterlife && (() => {
                        const x100 = tXOf(act1MaxD);
                        const pillW = Math.min(242, Math.max(180, TW - TPR - x100 - 10));
                        return (
                          <g>
                            <rect x={x100} y={TPT} width={Math.max(0, TW - TPR - x100)} height={tPlotH} fill="rgba(200, 90, 50, 0.08)" />
                            <line x1={x100} x2={x100} y1={TPT} y2={TPT + tPlotH} stroke="rgba(224, 116, 64, 0.72)" stroke-width="1.3" stroke-dasharray="4 3" />
                            <rect x={x100 + 6} y={TPT + tPlotH - 21} width={pillW} height={19} rx={4} fill="rgba(12, 18, 28, 0.92)" stroke="rgba(224, 116, 64, 0.52)" stroke-width="1" />
                            <text x={x100 + 12} y={TPT + tPlotH - 7} class="st-after-lbl">Agents leave (D{act1MaxD}) · 0 LLM calls</text>
                          </g>
                        );
                      })()}
                      {activeSeries.map((s) => {
                        const peak = peakForSeries(s);
                        const pts = tDays.map((d, idx) => `${tXOf(d).toFixed(1)},${tYOf(tTransform(s.values[idx] ?? 0, peak)).toFixed(1)}`).join(" ");
                        return <polyline fill="none" stroke={s.color} stroke-width="2.2" stroke-linejoin="round" points={pts} />;
                      })}
                      {showFullAfterlife && afterlife && enabled.has("score") && (() => {
                        const step = Math.max(1, Math.floor(afterlife.points.length / 90));
                        const sampled = afterlife.points.filter((_, idx) => idx % step === 0 || idx === afterlife.points.length - 1);
                        const pts = sampled
                          .map((p) => `${tXOf(p.day).toFixed(1)},${tYOf(tTransform(p.score, scorePeakInView)).toFixed(1)}`)
                          .join(" ");
                        return (
                          <polyline
                            fill="none"
                            stroke="#a3e635"
                            stroke-width="2.2"
                            stroke-dasharray="5 3"
                            stroke-linejoin="round"
                            points={pts}
                          />
                        );
                      })()}
                      {hoverDay !== null && (
                        <line x1={tXOf(hoverDay)} x2={tXOf(hoverDay)} y1={TPT} y2={showFullAfterlife && afterlife ? TPT + tPlotH - 32 : TPT + tPlotH} stroke="rgba(255,255,255,0.45)" stroke-width="1" />
                      )}
                    </svg>
                    {hoverDay !== null && (
                      <div class="obs-stats-hover">
                        <b>Day {hoverDay}{hoverDay > act1MaxD ? " (Machine · 0 LLM calls)" : ""}</b>
                        {hoverDay > act1MaxD ? (() => {
                          const hScore = lookupAfterlifeScore(hoverDay);
                          return <span style="color:#a3e635">Score: <b>{hScore != null ? fmtStat(hScore) : "—"}</b></span>;
                        })() : (() => {
                          const hIdx = lookupAct1Idx(hoverDay);
                          return activeSeries.map((s) => (
                            <span style={`color:${s.color}`}>{s.label}: <b>{fmtStat(s.values[hIdx] ?? 0)}</b></span>
                          ));
                        })()}
                      </div>
                    )}
                    <div class="obs-stats-floor-note">
                      {scoreOnlyMode && logScale
                        ? "Absolute log10 score axis across full trajectory."
                        : logScale
                          ? "Multi-metric log share-of-peak axis (values ≤0.1% sit on floor)."
                          : "Linear scale."}
                      {showFullAfterlife && afterlife
                        ? (() => {
                            const reg = afterlife.regime;
                            const regPhrase =
                              reg === "linear"
                                ? (afterlife.accelRatio != null ? `near-linear ${afterlife.accelRatio.toFixed(2)}×` : "near-linear growth regime")
                                : reg === "accelerating"
                                  ? (afterlife.accelRatio != null ? `accelerating ${afterlife.accelRatio.toFixed(2)}×` : "accelerating growth regime")
                                  : reg === "decelerating"
                                    ? (afterlife.accelRatio != null ? `decelerating ${afterlife.accelRatio.toFixed(2)}×` : "decelerating growth regime")
                                    : formatRegimeBadge(reg, afterlife.lastDay).label;
                            return ` Dashed curve: real zero-LLM machine continuation through Day ${afterlife.lastDay} (${fmtStat(afterlife.lastScore)} · ${regPhrase}).`;
                          })()
                        : ""}
                    </div>
                  </>
                )}
              </div>
              <aside class="obs-stats-checks" aria-label="Chart metrics">
                <div class="obs-stats-cols cols-4">
                  <span>Metric</span>
                  <span>D{act1MaxD}</span>
                  <span data-col="selected" title={`Selected Day ${selectedDisplayDay}`}>D{selectedDisplayDay}</span>
                  <span>Final D{afterlifeAvailable ? afterlife!.lastDay : "400"}</span>
                  <span>Peak</span>
                </div>
                {(history?.series ?? []).map((s) => {
                  const on = enabled.has(s.id);
                  const isScore = s.id === "score";
                  const inAct2Selected = selectedDisplayDay > act1MaxD;
                  const d100Val = s.values[s.values.length - 1] ?? 0;
                  const trajMachineDisplay = isScore && inAct2Selected
                    ? resolveMachineDayDisplay(effectiveAfterlifeLoad, selectedDisplayDay, d100Val, catalogFinalScore)
                    : null;
                  const selVal: number | null = isScore
                    ? (inAct2Selected ? (trajMachineDisplay?.dayScore ?? null) : (tCurIdx >= 0 ? (s.values[tCurIdx] ?? 0) : 0))
                    : (inAct2Selected ? null : (tCurIdx >= 0 ? (s.values[tCurIdx] ?? 0) : 0));
                  const d400Val = isScore && afterlifeAvailable ? afterlife!.lastScore : null;
                  const peakVal = peakForSeries(s);
                  return (
                    <button
                      type="button"
                      class={`obs-stat-chk cols-4${on ? " on" : ""}`}
                      aria-pressed={on}
                      data-metric={s.id}
                      onClick={() => toggleSeries(s.id)}
                    >
                      <span class="st-box" style={on ? `background:${s.color};border-color:${s.color}` : undefined}>
                        {on ? "✓" : ""}
                      </span>
                      <span class="st-lbl" style={`color:${s.color}`} title={!isScore && showFullAfterlife ? `${s.label} (Act I only)` : s.label}>
                        {s.label}
                        {!isScore && showFullAfterlife && <sup class="obs-act1-sup">†</sup>}
                      </span>
                      <span class="st-num">{fmtStat(d100Val)}</span>
                      <b class="st-num" data-col="selected" data-act2-score={isScore ? "trajectory" : undefined}>
                        {isScore && inAct2Selected
                          ? (trajMachineDisplay?.dayScoreText ?? "—")
                          : (selVal != null ? fmtStat(selVal) : "—")}
                      </b>
                      <span class="st-num">{d400Val != null ? fmtStat(d400Val) : "—"}</span>
                      <b class="st-num">{fmtStat(peakVal)}</b>
                    </button>
                  );
                })}
                {showFullAfterlife && (
                  <p class="obs-fig-fn">† Act I only (Days 1–{act1MaxD}); D{selectedDisplayDay} shows <b>—</b> during Act II while D{act1MaxD} preserves departure values.</p>
                )}
                <p class="obs-hint">Click anywhere on the chart to jump directly to that Act I or Act II day.</p>
              </aside>
            </div>
          )}

          {/* TAB 3: AGENT MATRIX (Visual Inline-Heatbar Comparison Table) */}
          {tab === "matrix" && (
            <section class="obs-lb-section full" aria-label="Agent Matrix">
              <div class="obs-lb-head">
                <h3>Agent Economic Matrix ({frame.agentCount})</h3>
                <div class="obs-lb-tabs" role="tablist" aria-label="Matrix sort metric">
                  {LEADERBOARD_SORTS.map((s) => (
                    <button
                      type="button"
                      role="tab"
                      aria-selected={sortKey === s.id}
                      onClick={() => setSortKey(s.id)}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
              <div class="obs-lb-table-wrap tall">
                <table class="obs-lb-table">
                  <thead>
                    <tr>
                      <th class="col-rank">#</th>
                      <th class="col-agent">Agent</th>
                      <th>Archetype</th>
                      <th class="num">Wealth</th>
                      <th class="num">Coin</th>
                      <th class="num">Buildings</th>
                      <th class="num">Workers</th>
                      <th class="num">Policies (Fired)</th>
                      <th>Sleep</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ranked.map((row) => {
                      const a = row.agent;
                      const ident = getAgentColorIdentity(a.seat, a.index);
                      const colorCss = ident.baseHex;
                      const wPct = Math.round((Math.max(0, a.wealth) / maxAgentWealth) * 100);
                      const bPct = Math.round((Math.max(0, a.totalBuildings) / maxAgentBldgs) * 100);
                      const wkPct = Math.round((Math.max(0, a.workers) / maxAgentWorkers) * 100);
                      const pPct = Math.round((Math.max(0, a.policyCount) / maxAgentPolicies) * 100);
                      return (
                        <tr class={row.rank <= 3 ? `top-${row.rank}` : undefined}>
                          <td class="col-rank">
                            <span class={`obs-rank-num${row.rank <= 3 ? ` r${row.rank}` : ""}`}>#{row.rank}</span>
                          </td>
                          <td class="col-agent">
                            <button
                              type="button"
                              class="obs-lb-agent-btn"
                              onClick={() => { onClose(); onJumpSeat(a.seat); }}
                              title={`Fly to ${a.displayName} (${ident.nickname}) — canonical log ID: ${a.displayName}`}
                            >
                              <i class="obs-swatch" style={`background:${colorCss}`} />
                              <span>{ident.nickname}</span>
                              <small style="opacity:0.65;font-family:var(--cs-font-mono,monospace);margin-left:4px;">{a.displayName}</small>
                            </button>
                          </td>
                          <td class="col-spec">{deriveArchetypeFromRoles(a)}</td>
                          <td
                            class={`num heat${sortKey === "wealth" ? " hi" : ""}`}
                            style={`--heat:${wPct}%;--heat-col:rgba(226,180,102,0.22)`}
                          >
                            {formatCompact(a.wealth)}
                          </td>
                          <td class={`num${sortKey === "coin" ? " hi" : ""}`}>{formatCompact(a.coin)}</td>
                          <td
                            class={`num heat${sortKey === "buildings" ? " hi" : ""}`}
                            style={`--heat:${bPct}%;--heat-col:rgba(200,90,50,0.22)`}
                          >
                            {formatCompact(a.totalBuildings)}
                          </td>
                          <td
                            class={`num heat${sortKey === "workers" ? " hi" : ""}`}
                            style={`--heat:${wkPct}%;--heat-col:rgba(216,169,86,0.2)`}
                          >
                            {a.workers}
                          </td>
                          <td
                            class={`num heat${sortKey === "policies" ? " hi" : ""}`}
                            style={`--heat:${pPct}%;--heat-col:rgba(168,85,247,0.22)`}
                          >
                            {a.policyCount} <small class="obs-lb-sub">({a.firingsToday})</small>
                          </td>
                          <td>
                            <span class={`obs-awake-pill${a.awake ? " awake" : " asleep"}`}>
                              {a.awake ? "Awake" : "Asleep"}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

/** Left-Docked Agents Roster & Live Visibility Controls Drawer. */
function AgentsDrawer({
  frame,
  state,
  railLeftOffset,
  onPatchState,
  onJumpSeat,
  onClose,
}: {
  frame: ResearchDayFrame | null;
  state: ObservatoryState;
  railLeftOffset: number;
  onPatchState: (patch: Partial<ObservatoryState>) => void;
  onJumpSeat: (seat: string, tab?: CharacterCardTab) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<"name" | "wealth" | "buildings" | "policies" | "awake">("wealth");

  const rows = useMemo(() => {
    const agents = frame?.agents ?? [];
    const q = query.trim().toLowerCase();
    const filtered = q
      ? agents.filter((a) =>
        a.displayName.toLowerCase().includes(q)
        || a.seat.toLowerCase().includes(q)
        || deriveArchetypeFromRoles(a).toLowerCase().includes(q)
        || a.specialization.toLowerCase().includes(q),
      )
      : [...agents];
    return filtered.sort((a, b) => {
      if (sortBy === "name") return a.index - b.index;
      if (sortBy === "buildings") return b.totalBuildings - a.totalBuildings || a.index - b.index;
      if (sortBy === "policies") return b.policyCount - a.policyCount || a.index - b.index;
      if (sortBy === "awake") return (b.awake ? 1 : 0) - (a.awake ? 1 : 0) || b.wealth - a.wealth;
      return b.wealth - a.wealth || a.index - b.index;
    });
  }, [frame?.agents, query, sortBy]);

  return (
    <aside class="obs-side-drawer agents-drawer" style={`left:${railLeftOffset}px;`} aria-label="Agents Roster and Visibility Controls">
      <header class="obs-card-head">
        <div class="obs-head-title">
          <h3>Agents ({frame?.agentCount ?? 0})</h3>
          {frame && <span class="obs-sub-pill">{frame.awakeCount} awake · {frame.asleepCount} asleep</span>}
        </div>
        <button type="button" class="obs-x" onClick={onClose} aria-label="Close Agents drawer">×</button>
      </header>

      {/* Live 3D Presence & Analysis Visibility Toggles */}
      <div class="obs-vis-toggles">
        <label class="obs-tog-chip">
          <input
            type="checkbox"
            checked={state.showAgentPawns}
            onChange={(e) => onPatchState({ showAgentPawns: (e.currentTarget as HTMLInputElement).checked })}
          />
          <span>Agent Pawns</span>
        </label>
        <label class="obs-tog-chip">
          <input
            type="checkbox"
            checked={state.showSpeechBubbles}
            onChange={(e) => onPatchState({ showSpeechBubbles: (e.currentTarget as HTMLInputElement).checked })}
          />
          <span>Speech Bubbles</span>
        </label>
        <label class="obs-tog-chip">
          <input
            type="checkbox"
            checked={state.showLabels}
            onChange={(e) => onPatchState({ showLabels: (e.currentTarget as HTMLInputElement).checked })}
          />
          <span>Nameplates</span>
        </label>
        <label class="obs-tog-chip">
          <input
            type="checkbox"
            checked={state.showTrafficInAnalysis}
            onChange={(e) => onPatchState({ showTrafficInAnalysis: (e.currentTarget as HTMLInputElement).checked })}
          />
          <span>Show city movement</span>
        </label>
      </div>

      {/* Search + Sort Bar */}
      <div class="obs-drawer-tools">
        <input
          type="search"
          class="obs-drawer-search"
          placeholder="Filter by agent, archetype, industry…"
          value={query}
          onInput={(e) => setQuery((e.currentTarget as HTMLInputElement).value)}
        />
        <div class="obs-pol-tabs">
          {([
            ["wealth", "Wealth"],
            ["buildings", "Bldgs"],
            ["policies", "Pols"],
            ["awake", "Sleep"],
            ["name", "Name"],
          ] as const).map(([id, lbl]) => (
            <button type="button" aria-selected={sortBy === id} onClick={() => setSortBy(id)}>{lbl}</button>
          ))}
        </div>
      </div>

      {/* Live MMORPG Agent Roster */}
      <div class="obs-roster-list">
        {rows.map((a) => {
          const colorCss = `#${a.colorHex.toString(16).padStart(6, "0")}`;
          const arch = deriveArchetypeFromRoles(a);
          const home = deriveHomeBuildingFromRoles(a);
          const isSelected = state.selectedSeat === a.seat;
          return (
            <button
              type="button"
              class={`obs-roster-row${isSelected ? " selected" : ""}`}
              onClick={() => onJumpSeat(a.seat)}
            >
              <MeepleAvatarSvg colorCss={colorCss} awake={a.awake} size={32} />
              <div class="obs-roster-main">
                <div class="obs-roster-top">
                  <i class="obs-swatch" style={`background:${colorCss}`} />
                  <b>{a.displayName}</b>
                  <span class={`obs-awake-pill${a.awake ? " awake" : " asleep"}`}>
                    {a.awake ? "Awake" : "Asleep"}
                  </span>
                </div>
                <div class="obs-roster-sub">
                  <span>{arch}</span>
                  <em>· {home.name}</em>
                </div>
              </div>
              <div class="obs-roster-val">
                <b>{formatCompact(a.wealth)}</b>
                <small>{formatCompact(a.totalBuildings)} bldgs · {pluralize(a.policyCount, "policy", "policies")}</small>
              </div>
            </button>
          );
        })}
      </div>
    </aside>
  );
}

/** Left-Docked Public Board Posts & Agent Chat / Broadcast Stream Drawer. */
function BoardDrawer({
  frame,
  railLeftOffset,
  onJumpSeat,
  onClose,
}: {
  frame: ResearchDayFrame | null;
  railLeftOffset: number;
  onJumpSeat: (seat: string, tab?: CharacterCardTab, focusMessageId?: string | null) => void;
  onClose: () => void;
}) {
  const [filter, setFilter] = useState<SocialFeedFilter>("all");
  const [query, setQuery] = useState("");
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set());

  const feed = useMemo(() => buildSocialFeed(frame, filter, query), [frame, filter, query]);
  const toggleExpand = (k: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };

  return (
    <aside class="obs-side-drawer board-drawer" style={`left:${railLeftOffset}px;`} aria-label="Board Posts and Agent Talk">
      <header class="obs-card-head">
        <div class="obs-head-title">
          <h3>Board Posts &amp; Talk</h3>
          <span class="obs-sub-pill">{feed.length} items</span>
        </div>
        <button type="button" class="obs-x" onClick={onClose} aria-label="Close Board drawer">×</button>
      </header>

      <div class="obs-drawer-tools">
        <div class="obs-pol-tabs cols-4" role="tablist" aria-label="Social feed filter">
          {([
            ["all", "All"],
            ["posts", "Board Posts"],
            ["chat", "Chat"],
            ["today", "Today Only"],
          ] as const).map(([id, lbl]) => (
            <button type="button" role="tab" aria-selected={filter === id} onClick={() => setFilter(id)}>{lbl}</button>
          ))}
        </div>
        <input
          type="search"
          class="obs-drawer-search"
          placeholder="Search posts, messages, agents…"
          value={query}
          onInput={(e) => setQuery((e.currentTarget as HTMLInputElement).value)}
        />
      </div>

      <div class="obs-board-feed">
        {feed.length === 0 ? (
          <p class="obs-muted pad">No board posts or chat messages match this filter on Day {frame?.day ?? 0}.</p>
        ) : (
          feed.slice(0, 80).map((item) => {
            const expanded = expandedKeys.has(item.key);
            const isLong = item.text.length > 165;
            const deliveryStates = Object.values(item.delivery ?? {});
            const provedCount = deliveryStates.filter((v) => v === "shown").length;
            return (
              <article class={`obs-feed-card kind-${item.kind}${item.isToday ? " is-today" : ""}`}>
                <div class="obs-feed-head">
                  <button
                    type="button"
                    class="obs-feed-author"
                    onClick={() => onJumpSeat(
                      item.seat,
                      item.kind === "post" ? "board" : "talk",
                      item.kind === "post" ? `board:${item.seat}` : (item.messageId ?? null),
                    )}
                  >
                    <i class="obs-swatch" style={`background:${item.colorCss}`} />
                    <b>{item.displayName}</b>
                  </button>
                  {item.kind === "post" ? (
                    <span class="obs-feed-tag post">Board v{item.version ?? 1}</span>
                  ) : item.broadcast ? (
                    <span class="obs-feed-tag bcast">→ All</span>
                  ) : (
                    <span class="obs-feed-tag direct">
                      → {(item.toSeats ?? []).slice(0, 2).map(agentName).join(", ")}
                      {(item.toSeats?.length ?? 0) > 2 ? ` +${item.toSeats!.length - 2}` : ""}
                    </span>
                  )}
                  <span class="obs-feed-day">
                    {item.kind === "post" ? (item.isToday ? `published d${item.day}` : `active d${item.day}`) : `d${item.day}`}
                  </span>
                </div>
                <p class={`obs-feed-text${!expanded && isLong ? " obs-clamp-3" : ""}`}>{cleanEllipsis(item.text)}</p>
                <div class="obs-feed-foot">
                  {item.kind === "post" ? (
                    <span class="obs-feed-meta">👁 {pluralize(item.readers?.length ?? 0, "reader")}</span>
                  ) : (
                    <span class="obs-feed-meta">
                      {item.byPolicy ? "Policy" : "Direct"}
                      {provedCount > 0
                        ? ` · Verified (${provedCount})`
                        : deliveryStates.length > 0
                          ? ` · ${formatDeliveryLabel(deliveryStates[0], false, item.broadcast)}`
                          : ""}
                    </span>
                  )}
                  <div class="obs-feed-actions">
                    {(item.kind === "post" || item.messageId) && (
                      <button
                        type="button"
                        class="obs-feed-btn"
                        onClick={() => onJumpSeat(
                          item.seat,
                          item.kind === "post" ? "board" : "talk",
                          item.kind === "post" ? `board:${item.seat}` : (item.messageId ?? null),
                        )}
                        title={item.kind === "post"
                          ? `Focus ${item.displayName}'s Board Post`
                          : `Focus this message in ${item.displayName}'s Talk tab`}
                      >
                        Focus
                      </button>
                    )}
                    {isLong && (
                      <button type="button" class="obs-feed-btn" onClick={() => toggleExpand(item.key)}>
                        {expanded ? "Collapse" : "Show full"}
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })
        )}
      </div>
    </aside>
  );
}

/** Compact guild emblem derived from an agent's real dominant economic specialization. */
function guildRoleGlyph(specialization?: string | null): string {
  const s = (specialization ?? "").toLowerCase();
  if (s.includes("kiln") || s.includes("brick") || s.includes("clay") || s.includes("mason")) return "⚒";
  if (s.includes("farm") || s.includes("baker") || s.includes("grain") || s.includes("bread")) return "🌾";
  if (s.includes("wine") || s.includes("vine") || s.includes("vint")) return "🍷";
  if (s.includes("flax") || s.includes("cloth") || s.includes("weav")) return "🧵";
  if (s.includes("wood") || s.includes("timber") || s.includes("join") || s.includes("furn")) return "🪵";
  if (s.includes("guild") || s.includes("civic") || s.includes("citadel") || s.includes("compound")) return "🏛";
  return "⚖";
}

/** Live Overhead MMO Comic Speech Bubbles anchored above talking agents' glowing 3D pawns. */
function SpeechBubblesLayer({
  visibleBubbles,
  policyCountBySeat,
  agentBySeat,
  identityMap,
  onClickBubble,
}: {
  visibleBubbles: readonly SpeechBubbleAnchor[];
  policyCountBySeat: ReadonlyMap<string, number>;
  agentBySeat: ReadonlyMap<string, AgentDistrictData>;
  identityMap: ReadonlyMap<string, AgentColorIdentity>;
  onClickBubble: (bubble: SpeechBubbleAnchor) => void;
}) {
  if (!visibleBubbles.length) return null;

  const formatToLabel = (raw: string): string => {
    const m = raw.match(/^(→\s*)(Agent-\d+|S\d+)(.*)$/i);
    if (!m) return raw;
    const targetIdent = identityMap.get(m[2]!);
    return targetIdent ? `${m[1]}${targetIdent.nickname}${m[3]}` : raw;
  };

  return (
    <div class="obs-bubbles-layer" aria-label="Agent Speech Bubbles">
      {visibleBubbles.map((b) => {
        const polCount = policyCountBySeat.get(b.seat) ?? 0;
        const ag = agentBySeat.get(b.seat);
        const ident = identityMap.get(b.seat);
        const speakerName = ident?.nickname ?? b.displayName;
        const dotColor = ident?.baseHex ?? b.colorCss;
        const glyph = ag ? guildRoleGlyph(ag.specialization) : null;
        const isAwake = ag ? ag.awake : true;
        return (
          <button
            key={`${b.seat}-${b.day}-${b.kind}`}
            type="button"
            class={`obs-speech-bubble kind-${b.kind}${b.isToday ? " today" : " recent"}${isAwake ? " is-awake" : " is-asleep"}`}
            style={`transform:translate3d(${b.x.toFixed(1)}px,${b.y.toFixed(1)}px,0) translate(-50%,-100%);--sb-accent:${dotColor}`}
            onClick={() => onClickBubble(b)}
            title={`${b.displayName} (${speakerName})${ag ? ` · ${ag.specialization} · ${isAwake ? "Awake" : "Asleep"}` : ""} — Open Character Card`}
          >
            <div class="sb-head">
              <i class={`sb-dot${isAwake ? " awake" : " asleep"}`} style={`background:${dotColor}`} />
              {glyph && <span class="sb-guild" aria-hidden="true">{glyph}</span>}
              <b>{speakerName}</b>
              <span class="sb-seat" style="font-size:10px;opacity:0.78;font-family:var(--cs-font-mono,monospace);">{b.displayName}</span>
              {polCount > 0 && <span class="sb-pol" title={`${polCount} compiled policies`}>{polCount} pol</span>}
              <span class={`sb-to kind-${b.kind}`}>{formatToLabel(b.toLabel)}</span>
              {!b.isToday && <em class="sb-day">Day {b.day}</em>}
            </div>
            <div class="sb-text">
              {cleanEllipsis(b.text)}
              {b.moreCount > 0 && <span class="sb-more">+{b.moreCount}</span>}
            </div>
            <i class="sb-tail" aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}

/** Full-Width Two-Act Interactive Log-Scaled Milestone Scrubber (Act I: Swarm Era 1–100 | Act II: Autonomous Machine 100→400). */
function TimelineScrubTrack({
  sourceId,
  currentDay,
  totalDays,
  timeline,
  milestones = [],
  playing,
  disabled = false,
  resetKey,
  finalScore,
  afterlifeLastDay,
  afterlifeLastScore,
  afterlifeRegime,
  afterlifeStallVerified,
  afterlifeSeries,
  afterlifeLoad,
  afterlifeDay,
  onScrubDay,
  onScrubAfterlifeDay,
  onRetryAfterlife,
  onOpenAfterlife,
}: {
  sourceId: string;
  currentDay: number;
  totalDays: number;
  timeline: readonly TimelineDayPoint[];
  milestones?: readonly TimelineMilestone[];
  playing: boolean;
  disabled?: boolean;
  resetKey?: string;
  finalScore?: number;
  afterlifeLastDay?: number | null;
  afterlifeLastScore?: number;
  afterlifeRegime?: AfterlifeRegime;
  afterlifeStallVerified?: boolean;
  afterlifeSeries?: AfterlifeSeries | null;
  afterlifeLoad?: AfterlifeLoadState;
  afterlifeDay?: number | null;
  onScrubDay: (day: number) => void;
  onScrubAfterlifeDay?: (day: number) => void;
  onRetryAfterlife?: () => void;
  onOpenAfterlife?: () => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const afterTrackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const afterDraggingRef = useRef(false);
  const dragRectRef = useRef<{ left: number; width: number } | null>(null);
  const afterDragRectRef = useRef<{ left: number; width: number } | null>(null);
  const lastEmitDayRef = useRef<number | null>(null);
  const pendingDayRef = useRef<number | null>(null);
  const lastEmitTsRef = useRef<number>(0);
  const scrubTimerRef = useRef<number | null>(null);
  const lastAfterEmitDayRef = useRef<number | null>(null);
  const onScrubDayRef = useRef(onScrubDay);
  onScrubDayRef.current = onScrubDay;
  const onScrubAfterlifeDayRef = useRef(onScrubAfterlifeDay);
  onScrubAfterlifeDayRef.current = onScrubAfterlifeDay;
  const [hoverState, setHoverState] = useState<{ day: number; pct: number; milestone?: TimelineMilestone } | null>(null);
  const [afterHover, setAfterHover] = useState<{ day: number; pct: number } | null>(null);

  const flushAct1Scrub = useCallback((day: number) => {
    if (scrubTimerRef.current !== null) {
      window.clearTimeout(scrubTimerRef.current);
      scrubTimerRef.current = null;
    }
    pendingDayRef.current = null;
    if (lastEmitDayRef.current === day) return;
    lastEmitDayRef.current = day;
    lastEmitTsRef.current = performance.now();
    onScrubDayRef.current(day);
  }, []);

  const scheduleAct1Scrub = useCallback((day: number) => {
    if (day === lastEmitDayRef.current && pendingDayRef.current === null) return;
    const cached = isResearchDayCached(sourceId, day);
    if (cached) {
      const elapsed = performance.now() - lastEmitTsRef.current;
      if (elapsed >= 80) {
        flushAct1Scrub(day);
        return;
      }
      pendingDayRef.current = day;
      if (scrubTimerRef.current === null) {
        scrubTimerRef.current = window.setTimeout(() => {
          scrubTimerRef.current = null;
          const target = pendingDayRef.current;
          if (target !== null) flushAct1Scrub(target);
        }, Math.max(16, 80 - elapsed));
      }
      return;
    }
    // Uncached Act I day (can be 50+ MB JSONL on Day 90-100): debounce 180ms while dragging
    // so dragging across 1..100 NEVER piles up dozens of 55 MB fetches, then flush immediately on pointerup!
    pendingDayRef.current = day;
    if (scrubTimerRef.current !== null) window.clearTimeout(scrubTimerRef.current);
    scrubTimerRef.current = window.setTimeout(() => {
      scrubTimerRef.current = null;
      const target = pendingDayRef.current;
      if (target !== null) flushAct1Scrub(target);
    }, 180);
  }, [sourceId, flushAct1Scrub]);

  const endAct1Drag = useCallback((el?: HTMLDivElement | null, pointerId?: number) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    dragRectRef.current = null;
    const pending = pendingDayRef.current;
    if (pending !== null) flushAct1Scrub(pending);
    else if (scrubTimerRef.current !== null) {
      window.clearTimeout(scrubTimerRef.current);
      scrubTimerRef.current = null;
    }
    lastEmitDayRef.current = null;
    if (el && pointerId !== undefined && el.hasPointerCapture(pointerId)) {
      try { el.releasePointerCapture(pointerId); } catch { /* ignore */ }
    }
    setHoverState(null);
  }, [flushAct1Scrub]);

  const endAct2Drag = useCallback((el?: HTMLDivElement | null, pointerId?: number) => {
    if (!afterDraggingRef.current) return;
    afterDraggingRef.current = false;
    afterDragRectRef.current = null;
    lastAfterEmitDayRef.current = null;
    if (el && pointerId !== undefined && el.hasPointerCapture(pointerId)) {
      try { el.releasePointerCapture(pointerId); } catch { /* ignore */ }
    }
    setAfterHover(null);
  }, []);

  // Clear hover preview cleanly on run switch, day commit, lens switch, modal open, or blur so tooltips NEVER stick!
  useEffect(() => {
    if (!draggingRef.current) setHoverState(null);
    if (!afterDraggingRef.current) setAfterHover(null);
  }, [currentDay, afterlifeDay, resetKey]);

  useEffect(() => {
    setHoverState(null);
    setAfterHover(null);
    draggingRef.current = false;
    afterDraggingRef.current = false;
    dragRectRef.current = null;
    afterDragRectRef.current = null;
    lastEmitDayRef.current = null;
    pendingDayRef.current = null;
    lastAfterEmitDayRef.current = null;
    if (scrubTimerRef.current !== null) {
      window.clearTimeout(scrubTimerRef.current);
      scrubTimerRef.current = null;
    }
    const clearHover = () => {
      endAct1Drag();
      endAct2Drag();
      setHoverState(null);
      setAfterHover(null);
    };
    window.addEventListener("blur", clearHover);
    return () => {
      window.removeEventListener("blur", clearHover);
      if (scrubTimerRef.current !== null) {
        window.clearTimeout(scrubTimerRef.current);
        scrubTimerRef.current = null;
      }
    };
  }, [sourceId, totalDays, endAct1Drag, endAct2Drag]);

  const safeTotal = Math.max(1, totalDays);
  const clampedDay = Math.max(1, Math.min(safeTotal, currentDay));
  const inAfterlife = afterlifeDay != null && afterlifeDay > safeTotal;
  const visualAct1Day = draggingRef.current && hoverState ? hoverState.day : clampedDay;
  const playheadPct = inAfterlife && !draggingRef.current
    ? 100
    : (safeTotal <= 1 ? 0 : ((visualAct1Day - 1) / (safeTotal - 1)) * 100);
  const hasAfterlifeAct = !!afterlifeLastDay && afterlifeLastDay > safeTotal;
  const maxAfterDay = hasAfterlifeAct ? afterlifeLastDay! : safeTotal;
  const visualAfterDay = afterDraggingRef.current && afterHover ? afterHover.day : afterlifeDay;
  const afterPlayheadPct = inAfterlife && hasAfterlifeAct && visualAfterDay != null
    ? Math.max(0, Math.min(100, ((visualAfterDay - safeTotal) / Math.max(1, maxAfterDay - safeTotal)) * 100))
    : 0;

  const lookupPoint = useCallback((day: number): TimelineDayPoint | null => {
    if (!timeline.length) return null;
    let best = timeline[0]!;
    let bestDiff = Math.abs(best.day - day);
    for (const p of timeline) {
      const diff = Math.abs(p.day - day);
      if (diff < bestDiff) { best = p; bestDiff = diff; }
    }
    return best;
  }, [timeline]);

  const validAfterlife = useMemo(
    () => (isValidAfterlifeSeries(afterlifeSeries) ? afterlifeSeries : null),
    [afterlifeSeries],
  );
  const afterlifeInvalid = Boolean(afterlifeSeries && !validAfterlife);

  const lookupAfterPoint = useCallback((day: number) => {
    const pts = validAfterlife?.points;
    if (!pts?.length) return null;
    return pts.find((p) => p.day === day) ?? null;
  }, [validAfterlife]);

  const computeFromClientX = useCallback((clientX: number, rectOverride?: { left: number; width: number } | null): { day: number; pct: number } => {
    const rect = rectOverride ?? (draggingRef.current && dragRectRef.current ? dragRectRef.current : trackRef.current?.getBoundingClientRect());
    if (!rect) return { day: clampedDay, pct: playheadPct };
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return { day: dayFromScrubRatio(ratio, safeTotal), pct: ratio * 100 };
  }, [clampedDay, playheadPct, safeTotal]);

  const computeAfterFromClientX = useCallback((clientX: number, rectOverride?: { left: number; width: number } | null): { day: number; pct: number } => {
    const rect = rectOverride ?? (afterDraggingRef.current && afterDragRectRef.current ? afterDragRectRef.current : afterTrackRef.current?.getBoundingClientRect());
    if (!rect) return { day: Math.min(maxAfterDay, safeTotal + 1), pct: 0 };
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const span = Math.max(1, maxAfterDay - safeTotal);
    const day = Math.max(safeTotal + 1, Math.min(maxAfterDay, safeTotal + Math.max(1, Math.round(ratio * span))));
    return { day, pct: ratio * 100 };
  }, [safeTotal, maxAfterDay]);

  const afterCurve = useMemo(() => {
    const pts = validAfterlife?.points;
    if (!pts || pts.length < 2 || !hasAfterlifeAct) return null;
    const W = 280, H = 28, PY = 3;
    const logs = pts.map((p) => Math.log10(Math.max(1, p.score)));
    const minL = Math.min(...logs);
    const maxL = Math.max(minL + 0.15, Math.max(...logs));
    const step = Math.max(1, Math.floor(pts.length / 70));
    const sampled = pts.filter((_, i) => i % step === 0 || i === pts.length - 1);
    const span = Math.max(1, maxAfterDay - safeTotal);
    const xOf = (d: number) => Math.max(0, Math.min(1, (d - safeTotal) / span)) * W;
    const yOf = (s: number) => H - PY - ((Math.log10(Math.max(1, s)) - minL) / (maxL - minL)) * (H - PY * 2 - 2);
    const line = sampled.map((p) => `${xOf(p.day).toFixed(1)},${yOf(p.score).toFixed(1)}`).join(" ");
    const area = `0,${H} ${line} ${xOf(sampled[sampled.length - 1]!.day).toFixed(1)},${H}`;
    return { W, H, line, area };
  }, [validAfterlife, hasAfterlifeAct, safeTotal, maxAfterDay]);

  const curve = useMemo(() => {
    const W = 1000, H = 28, PY = 3;
    const pts = timeline.length >= 2
      ? timeline
      : [
        { day: 1, score: 1, wealth: 0, buildingsValue: 0, workers: 0, policies: 0, ordersSettled: 0, refusals: 0 },
        { day: safeTotal, score: 1, wealth: 0, buildingsValue: 0, workers: 0, policies: 0, ordersSettled: 0, refusals: 0 },
      ];
    const positiveScores = pts.map((p) => Math.max(1, p.score));
    const minLog = Math.log10(Math.min(...positiveScores));
    const maxLog = Math.max(minLog + 0.25, Math.log10(Math.max(...positiveScores)));
    const xOf = (d: number) => safeTotal <= 1 ? 0 : ((Math.max(1, Math.min(safeTotal, d)) - 1) / (safeTotal - 1)) * W;
    // Always log-scaled so Days 1-80 show vivid compounding instead of a flat line on the floor!
    const yOf = (s: number) => {
      const ls = Math.log10(Math.max(1, s));
      const t = Math.max(0, Math.min(1, (ls - minLog) / (maxLog - minLog)));
      return H - PY - t * (H - PY * 2 - 2);
    };
    const line = pts.map((p) => `${xOf(p.day).toFixed(1)},${yOf(p.score).toFixed(1)}`).join(" ");
    const area = `${xOf(pts[0]!.day).toFixed(1)},${H} ${line} ${xOf(pts[pts.length - 1]!.day).toFixed(1)},${H}`;
    const milestones = pts.filter((p) => p.milestone).slice(0, 12).map((p) => xOf(p.day));
    const tickStep = safeTotal > 60 ? 10 : safeTotal > 25 ? 5 : 1;
    const ticks: number[] = [];
    for (let d = tickStep; d < safeTotal; d += tickStep) ticks.push(xOf(d));
    return { W, H, line, area, milestones, ticks, hasData: timeline.length >= 2 };
  }, [timeline, safeTotal]);

  const hoverPoint = hoverState ? lookupPoint(hoverState.day) : null;
  const effectiveAfterRegime = afterlifeSeries
    ? (afterlifeSeries.regime === "stalled" && !afterlifeSeries.stallVerified ? "incomplete" : afterlifeSeries.regime)
    : effectiveRunAfterlifeRegime({ afterlifeRegime, afterlifeStallVerified });
  const regBadge = formatRegimeBadge(effectiveAfterRegime, afterlifeLastDay);
  const afterlifeErrored = afterlifeLoad?.status === "error";
  const afterlifeMissing = afterlifeLoad?.status === "missing" && hasAfterlifeAct;
  const afterlifeUnavailable = afterlifeErrored || afterlifeMissing;

  return (
    <div class={`obs-two-act-wrap${hasAfterlifeAct ? " has-afterlife" : ""}`}>
      <div
        ref={trackRef}
        class={`obs-scrub-track${!playing ? " paused" : ""}${disabled ? " is-disabled" : ""}`}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled ? "true" : undefined}
        aria-label="Simulation Timeline Scrubber (Act I: Swarm Era)"
        aria-valuemin={1}
        aria-valuemax={safeTotal}
        aria-valuenow={clampedDay}
        aria-valuetext={`Day ${clampedDay} of ${safeTotal}`}
        onPointerDown={(e) => {
          if (disabled || e.button !== 0) return;
          const r = e.currentTarget.getBoundingClientRect();
          dragRectRef.current = { left: r.left, width: Math.max(1, r.width) };
          draggingRef.current = true;
          lastEmitDayRef.current = null;
          e.currentTarget.setPointerCapture(e.pointerId);
          const next = computeFromClientX(e.clientX, dragRectRef.current);
          setHoverState(next);
          if (isResearchDayCached(sourceId, next.day)) {
            flushAct1Scrub(next.day);
          } else {
            scheduleAct1Scrub(next.day);
          }
        }}
        onPointerMove={(e) => {
          if (disabled) return;
          if (draggingRef.current && (e.buttons & 1) === 0) {
            endAct1Drag(e.currentTarget, e.pointerId);
            return;
          }
          const next = computeFromClientX(e.clientX);
          setHoverState(next);
          if (draggingRef.current) scheduleAct1Scrub(next.day);
        }}
        onPointerUp={(e) => {
          endAct1Drag(e.currentTarget, e.pointerId);
        }}
        onLostPointerCapture={() => {
          endAct1Drag();
        }}
        onPointerCancel={() => { endAct1Drag(); }}
        onPointerLeave={() => { if (!draggingRef.current) setHoverState(null); }}
        onMouseLeave={() => { if (!draggingRef.current) setHoverState(null); }}
        onBlur={() => { endAct1Drag(); }}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); onScrubDay(Math.max(1, clampedDay - 1)); }
          else if (e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); onScrubDay(Math.min(safeTotal, clampedDay + 1)); }
          else if (e.key === "Home") { e.preventDefault(); e.stopPropagation(); onScrubDay(1); }
          else if (e.key === "End") { e.preventDefault(); e.stopPropagation(); onScrubDay(safeTotal); }
        }}
      >
        <svg class="obs-scrub-svg" viewBox={`0 0 ${curve.W} ${curve.H}`} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <clipPath id="obsScrubPastClip">
              <rect x="0" y="0" width={((playheadPct / 100) * curve.W).toFixed(1)} height={curve.H} />
            </clipPath>
          </defs>
          {curve.ticks.map((x) => (
            <line x1={x.toFixed(1)} x2={x.toFixed(1)} y1={curve.H - 5} y2={curve.H} stroke="rgba(148,163,184,0.28)" stroke-width="1.4" />
          ))}
          {curve.hasData && (
            <>
              <polygon points={curve.area} fill="rgba(148, 163, 184, 0.12)" />
              <polyline fill="none" stroke="rgba(148, 163, 184, 0.42)" stroke-width="1.6" points={curve.line} />
            </>
          )}
          {curve.hasData ? (
            <g clip-path="url(#obsScrubPastClip)">
              <polygon points={curve.area} fill={playing ? "rgba(56, 189, 248, 0.28)" : "rgba(224, 116, 64, 0.24)"} />
              <polyline fill="none" stroke={playing ? "#38bdf8" : "#f59e0b"} stroke-width="2.2" points={curve.line} />
            </g>
          ) : (
            <rect
              x="0"
              y={curve.H - 6}
              width={((playheadPct / 100) * curve.W).toFixed(1)}
              height="6"
              fill={playing ? "rgba(56, 189, 248, 0.45)" : "rgba(224, 116, 64, 0.45)"}
            />
          )}
          {curve.milestones.map((x) => (
            <rect x={(x - 1.5).toFixed(1)} y="1" width="3" height="4.5" rx="1" fill="#fbbf24" opacity="0.88" />
          ))}
        </svg>

        {/* Named Act I Recorded Milestone Pins (Castle L1-L3, 100k, 1M, Monuments) */}
        {milestones.slice(0, 10).map((m) => {
          const pct = safeTotal <= 1 ? 0 : ((Math.max(1, Math.min(safeTotal, m.day)) - 1) / (safeTotal - 1)) * 100;
          return (
            <button
              key={`${m.day}-${m.kind}-${m.title}`}
              type="button"
              class="obs-milestone-pin"
              style={`left:${pct.toFixed(2)}%`}
              title={`Day ${m.day} · ${m.title}: ${m.detail}`}
              aria-label={`Jump to milestone Day ${m.day}: ${m.title}`}
              onPointerDown={(e) => { e.stopPropagation(); }}
              onMouseEnter={() => setHoverState({ day: m.day, pct, milestone: m })}
              onFocus={() => setHoverState({ day: m.day, pct, milestone: m })}
              onMouseLeave={() => { if (!draggingRef.current) setHoverState(null); }}
              onBlur={() => setHoverState(null)}
              onClick={(e) => { e.stopPropagation(); onScrubDay(m.day); }}
            />
          );
        })}

        {/* Distinct Preview Hover Tooltip (auto-clears on pointer leave, commit, or blur) */}
        {hoverState && hoverState.day >= 1 && hoverState.day <= safeTotal && (
          <>
            <div class="obs-scrub-hover-line" style={`left:${hoverState.pct.toFixed(2)}%`} />
            <div
              class="obs-scrub-tooltip"
              style={`left:${Math.max(10, Math.min(90, hoverState.pct)).toFixed(2)}%`}
            >
              <em>{hoverState.milestone ? hoverState.milestone.title : "Preview"}</em>
              <b>Day {hoverState.day}</b>
              {hoverState.milestone ? (
                <span>· {hoverState.milestone.detail}</span>
              ) : hoverPoint && (
                <>
                  <span>· Score <b>{fmtStat(hoverPoint.score)}</b></span>
                  {hoverPoint.policies > 0 && <span>· {hoverPoint.policies} policies</span>}
                </>
              )}
            </div>
          </>
        )}

        <div class="obs-scrub-head" style={`left:${playheadPct.toFixed(2)}%`}>
          <span class="obs-scrub-cap" />
        </div>
      </div>

      {/* Act II: Interactive Autonomous Machine Continuation Scrubber (Days 100 -> 400 · 0 LLM calls) */}
      {hasAfterlifeAct && (
        <>
          <div class="obs-act-divider" title="Day 100 — Agents leave; 0 LLM calls from Day 101 onward">
            <span>D{safeTotal}</span>
          </div>
          <div
            ref={afterTrackRef}
            class={`obs-afterlife-act${inAfterlife ? " is-active" : ""}${disabled ? " is-disabled" : ""}`}
            role="slider"
            tabIndex={disabled ? -1 : 0}
            aria-disabled={disabled ? "true" : undefined}
            aria-label={`Act II: Autonomous Machine Continuation (Days ${safeTotal} to ${maxAfterDay}, 0 LLM calls)`}
            aria-valuemin={safeTotal}
            aria-valuemax={maxAfterDay}
            aria-valuenow={inAfterlife ? Math.max(safeTotal, Math.min(maxAfterDay, afterlifeDay!)) : safeTotal}
            aria-valuetext={inAfterlife ? `Machine Day ${afterlifeDay} of ${maxAfterDay}` : `Machine ${safeTotal} to ${maxAfterDay}`}
            title={`Act II: Autonomous Machine Continuation (Days ${safeTotal} → ${maxAfterDay}, 0 LLM calls). Click or drag to inspect real machine-only score progression while 3D stays honestly at Day ${safeTotal}.`}
            onPointerDown={(e) => {
              if (disabled || e.button !== 0) return;
              const r = e.currentTarget.getBoundingClientRect();
              afterDragRectRef.current = { left: r.left, width: Math.max(1, r.width) };
              afterDraggingRef.current = true;
              lastAfterEmitDayRef.current = null;
              e.currentTarget.setPointerCapture(e.pointerId);
              const next = computeAfterFromClientX(e.clientX, afterDragRectRef.current);
              setAfterHover(next);
              if (onScrubAfterlifeDay) {
                lastAfterEmitDayRef.current = next.day;
                onScrubAfterlifeDay(next.day);
              } else {
                onOpenAfterlife?.();
              }
            }}
            onPointerMove={(e) => {
              if (disabled) return;
              if (afterDraggingRef.current && (e.buttons & 1) === 0) {
                endAct2Drag(e.currentTarget, e.pointerId);
                return;
              }
              const next = computeAfterFromClientX(e.clientX);
              setAfterHover(next);
              if (afterDraggingRef.current && onScrubAfterlifeDay && next.day !== lastAfterEmitDayRef.current) {
                lastAfterEmitDayRef.current = next.day;
                onScrubAfterlifeDay(next.day);
              }
            }}
            onPointerUp={(e) => {
              endAct2Drag(e.currentTarget, e.pointerId);
            }}
            onLostPointerCapture={() => {
              endAct2Drag();
            }}
            onPointerCancel={() => { endAct2Drag(); }}
            onPointerLeave={() => { if (!afterDraggingRef.current) setAfterHover(null); }}
            onMouseLeave={() => { if (!afterDraggingRef.current) setAfterHover(null); }}
            onBlur={() => { endAct2Drag(); }}
            onKeyDown={(e) => {
              if (disabled || !onScrubAfterlifeDay) return;
              const cur = inAfterlife ? afterlifeDay! : safeTotal + 1;
              const target = act2SliderKeyTarget(e.key, cur, safeTotal, maxAfterDay);
              if (!target) return;
              e.preventDefault();
              e.stopPropagation();
              if (target.kind === "act1") onScrubDay(target.day);
              else onScrubAfterlifeDay(target.day);
            }}
          >
            {afterlifeUnavailable ? (
              <span class="af-top">
                <b class="af-lbl">Machine {safeTotal}–{Math.max(400, maxAfterDay)}</b>
                <em class="af-reg reg-stalled">{afterlifeMissing ? "Missing (404)" : "Unavailable"}</em>
              </span>
            ) : (() => {
              const chip = formatDockMachineChipBadge(
                {
                  finalScore,
                  afterlifeLastDay,
                  afterlifeLastScore,
                  afterlifeRegime,
                  afterlifeStallVerified,
                },
                afterlifeSeries,
              );
              const chipEndDay = !chip.isValid || (!chip.stallVerified && chip.isIncomplete)
                ? Math.max(400, chip.targetDay || 400)
                : (chip.lastDay ?? maxAfterDay);
              return (
                <span class="af-top">
                  <b class="af-lbl">Machine {safeTotal}–{chipEndDay}</b>
                  <em class={`af-reg ${chip.cls}`}>{chip.text}</em>
                </span>
              );
            })()}
            {/* Dedicated 12px lower sparkline + scrubber track — cursor line NEVER crosses text! */}
            <div class="obs-after-track">
              {afterlifeUnavailable ? (
                <span class="obs-after-track-msg">{afterlifeMissing ? "Continuation missing (404)" : "Continuation unavailable"}</span>
              ) : afterlifeInvalid ? (
                <span class="obs-after-track-msg">
                  {formatValidationReason((afterlifeSeries as MaybeValidatedSeries | null)?.malformedReason)}
                </span>
              ) : (
                <>
                  {afterCurve && (
                    <svg class="obs-after-svg" viewBox={`0 0 ${afterCurve.W} ${afterCurve.H}`} preserveAspectRatio="none" aria-hidden="true">
                      <polygon points={afterCurve.area} fill="rgba(16, 185, 129, 0.16)" />
                      <polyline fill="none" stroke="rgba(52, 211, 153, 0.8)" stroke-width="1.6" stroke-dasharray="4 2" points={afterCurve.line} />
                    </svg>
                  )}
                  {inAfterlife && (
                    <div class="obs-after-head" style={`left:${afterPlayheadPct.toFixed(2)}%`} />
                  )}
                </>
              )}
            </div>
            {afterHover && !afterlifeUnavailable && validAfterlife && (
              <div class="obs-scrub-tooltip after-tip" style={`left:${Math.max(12, Math.min(88, afterHover.pct)).toFixed(2)}%`}>
                <em>Preview</em>
                <b>Machine Day {afterHover.day}</b>
                {(() => {
                  const pt = lookupAfterPoint(afterHover.day);
                  return pt ? <span>· Score <b>{formatCompact(pt.score)}</b></span> : <span>· Score <b>—</b></span>;
                })()}
              </div>
            )}
          </div>
          {(afterlifeUnavailable || afterlifeInvalid) && onRetryAfterlife ? (
            <button
              type="button"
              class="obs-act2-end-btn obs-act2-retry-btn"
              onClick={onRetryAfterlife}
              title={afterlifeInvalid ? "Reload continuation data" : "Retry loading continuation data"}
              aria-label={afterlifeInvalid ? "Reload continuation data" : "Retry loading continuation data"}
            >
              {afterlifeInvalid ? "Reload" : "Retry"}
            </button>
          ) : onScrubAfterlifeDay && (
            <button
              type="button"
              class="obs-act2-end-btn"
              onClick={() => onScrubAfterlifeDay(maxAfterDay)}
              title={`Jump to final recorded Machine Day ${maxAfterDay}`}
              aria-label={`Jump to End (Day ${maxAfterDay})`}
            >
              {(afterlifeSeries ? afterlifeSeries.stallVerified === true : afterlifeStallVerified === true) || maxAfterDay < 400
                ? `End (D${maxAfterDay})`
                : "End"}
            </button>
          )}
        </>
      )}
    </div>
  );
}

/** Single-Policy Simplified Circuit Card synced 1:1 with the 3D city circuit overlay. */
function PolicyCircuitCard({
  policy,
  onJumpSeat,
  onClearPolicy,
}: {
  policy: PolicyRecord;
  onJumpSeat: (seat: string) => void;
  onClearPolicy: () => void;
}) {
  const [expandedRule, setExpandedRule] = useState(false);
  const realActions = useMemo(() => cleanPolicyActions(policy.actions), [policy.actions]);
  const longDo = (policy.doText?.length ?? 0) > 120;

  return (
    <div class="obs-circuit-card">
      <div class="obs-circuit-head">
        <div>
          <span class="obs-circuit-eyebrow">Policy Circuit · #{policy.orderIndex + 1}</span>
          <h4>{humanizePolicyName(policy.name)}</h4>
        </div>
        <button type="button" class="obs-mini-btn" onClick={onClearPolicy}>Clear circuit</button>
      </div>

      {/* 1. Inward Signal Intake (Cyan) */}
      <div class="obs-circuit-sec in">
        <div class="obs-circuit-lbl">← Inward Signal Intake ({policy.inwardSignals.length})</div>
        {policy.inwardSignals.length === 0 ? (
          <p class="obs-muted">No external/named signal inputs (local state condition).</p>
        ) : (
          <div class="obs-pill-list">
            {policy.inwardSignals.map((sig) => (
              <button
                type="button"
                class={`obs-sig-pill in${sig.broken ? " broken" : ""}`}
                onClick={() => onJumpSeat(sig.ownerSeat)}
                title={`Jump to ${agentName(sig.ownerSeat)}`}
              >
                <b>{agentName(sig.ownerSeat)}</b>/{sig.signalName}
                <em>= {sig.valueText}</em>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 2. Policy Rule (Plain English, compact by default so Outward & Actions always fit in view) */}
      <div class="obs-circuit-sec rule">
        <div class="obs-circuit-lbl">
          <span>Policy Rule</span>
          <span class={`obs-outcome st-${policy.outcomeToday}`}>
            {policy.paused ? "paused" : policy.outcomeToday}
            {policy.loopPassesToday > 1 ? ` · ×${policy.loopPassesToday} loops` : ""}
          </span>
        </div>
        <div class="obs-rule-lines">
          <div><small>When</small><span class={expandedRule ? "" : "obs-clamp-2"}>{policy.whenText || "always"}</span></div>
          <div><small>Do</small><span class={expandedRule ? "" : "obs-clamp-3"}>{policy.doText || "—"}</span></div>
          {policy.elseText && <div><small>Else</small><span class={expandedRule ? "" : "obs-clamp-2"}>{policy.elseText}</span></div>}
        </div>
        {longDo && (
          <button type="button" class="obs-rule-toggle" onClick={() => setExpandedRule((v) => !v)}>
            {expandedRule ? "Collapse rule" : "Expand full rule"}
          </button>
        )}
        {policy.reasonToday && <p class="obs-refusal-note">Refused: {policy.reasonToday}</p>}
      </div>

      {/* 3. Outward Broadcasts (Emerald) & Physical Actions (Amber) */}
      <div class="obs-circuit-sec out">
        <div class="obs-circuit-lbl">→ Outward Broadcasts & Physical Actions ({policy.outwardBroadcasts.length + realActions.length})</div>
        {policy.outwardBroadcasts.length === 0 && realActions.length === 0 ? (
          <p class="obs-muted">No outward broadcasts or physical actions recorded.</p>
        ) : (
          <div class="obs-pill-list">
            {policy.outwardBroadcasts.map((b) => (
              <div class="obs-sig-pill out">
                <span class="tag">{b.kind}</span>
                <span>{b.summary || b.name}</span>
                {b.targetSeats.length > 0 && (
                  <span class="targets">
                    → {b.targetSeats.slice(0, 4).map((s) => (
                      <button type="button" class="obs-inline-jump" onClick={() => onJumpSeat(s)}>{agentName(s)}</button>
                    ))}
                    {b.targetSeats.length > 4 && <em>+{b.targetSeats.length - 4}</em>}
                  </span>
                )}
              </div>
            ))}
            {realActions.map((act) => (
              <div class={`obs-sig-pill act${act.executedToday ? " ran" : ""}`}>
                <span class="tag">{act.verb}</span>
                <span>{act.summary}</span>
                {act.targetSeat && act.targetSeat !== "castle" && act.targetSeat !== "harbor" && (
                  <button type="button" class="obs-inline-jump" onClick={() => onJumpSeat(act.targetSeat!)}>
                    → {agentName(act.targetSeat)}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const ROLE_LEVEL_FALLBACK: Readonly<Record<BuildingRole, { maxStories: number; title: string }>> = {
  "guild hall": { maxStories: 10, title: "Grand Civic Guild Hall" },
  "great house": { maxStories: 9, title: "Grand Terrace Manor" },
  house: { maxStories: 9, title: "Courtyard Residence" },
  kiln: { maxStories: 6, title: "Terracotta Brickworks" },
  bakery: { maxStories: 6, title: "Grand Hearth Bakery" },
  weavery: { maxStories: 6, title: "Linen & Dye Weavery" },
  joinery: { maxStories: 6, title: "Cedar Timber Joinery" },
  winery: { maxStories: 6, title: "Amphora Terrace Winery" },
  farm: { maxStories: 4, title: "Irrigated Grain Farmstead" },
  "flax field": { maxStories: 4, title: "Canal-Fed Flax Estate" },
  "clay pit": { maxStories: 4, title: "Stepped Clay Quarry" },
  woodlot: { maxStories: 4, title: "Cedar Grove Woodlot" },
};

/** Miniature progressive Classic ERiDU building silhouette (L1 hut -> L10 stepped mid-rise) for visual goal-gradient steppers. */
function LevelSilhouetteGlyph({ level }: { level: number }) {
  const lvl = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(level)));
  const totalH = Math.round(5 + ((lvl - 1) / 9) * 16); // 5px -> 21px
  const baseY = 23;
  const topY = baseY - totalH;
  const hasSetback = lvl >= 6;
  const hasCrown = lvl >= 8;
  const midY = Math.round(baseY - totalH * 0.56);
  return (
    <svg viewBox="0 0 18 24" width="16" height="22" aria-hidden="true" class="obs-lvl-sil-svg">
      {hasSetback ? (
        <>
          <rect x="2.5" y={midY} width="13" height={baseY - midY} rx="0.8" fill="currentColor" opacity="0.88" />
          <rect x="4.5" y={topY + (hasCrown ? 3 : 0)} width="9" height={Math.max(2, midY - topY - (hasCrown ? 3 : 0) + 0.5)} rx="0.7" fill="currentColor" />
          {hasCrown && <path d={`M6.5 ${topY + 3.2} L9 ${topY} L11.5 ${topY + 3.2} Z`} fill="currentColor" />}
        </>
      ) : (
        <>
          <rect x={lvl >= 4 ? "3.2" : "4"} y={topY + (lvl >= 4 ? 1.5 : 0)} width={lvl >= 4 ? "11.6" : "10"} height={Math.max(3, totalH - (lvl >= 4 ? 1.5 : 0))} rx="0.8" fill="currentColor" />
          {lvl >= 4 && <rect x="6" y={topY} width="6" height="2" rx="0.5" fill="currentColor" />}
        </>
      )}
    </svg>
  );
}

/** Goal-Gradient & Zeigarnik 10-Step Building Level Progression Bar (L1 -> L10) with Role-Accurate Floors, Era tag & honest unlock reason. */
function LevelProgressionTrack({
  level,
  role,
  stories,
  maxStories,
  roleTierTitle,
  levelReason,
  nextMilestone,
  isPreview = false,
  heading = "Level Progression",
  customTitle,
  compact = false,
  onPreviewLevel,
}: {
  level: number;
  styleId?: ArchitecturalStyleId;
  role?: BuildingRole;
  stories?: number;
  maxStories?: number;
  roleTierTitle?: string;
  levelReason?: string;
  nextMilestone?: string;
  isPreview?: boolean;
  heading?: string;
  customTitle?: string;
  compact?: boolean;
  onPreviewLevel?: (lvl: number) => void;
}) {
  const clamped = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(level)));
  const cur = BUILDING_LEVEL_MILESTONES[clamped - 1] ?? BUILDING_LEVEL_MILESTONES[0]!;
  const next = clamped < MAX_BUILDING_LEVEL ? BUILDING_LEVEL_MILESTONES[clamped] ?? null : null;
  const isApex = clamped >= MAX_BUILDING_LEVEL;
  const roleFb = role ? ROLE_LEVEL_FALLBACK[role] : undefined;
  const resolvedMaxStories = maxStories ?? roleFb?.maxStories ?? 10;
  const resolvedStories =
    stories != null && Number.isFinite(stories)
      ? Math.max(1, Math.min(resolvedMaxStories, Math.round(stories)))
      : roleFb
        ? Math.max(1, Math.min(resolvedMaxStories, Math.round(1 + ((clamped - 1) / 9) * (resolvedMaxStories - 1))))
        : Math.min(resolvedMaxStories, cur.stories);
  const resolvedTitle =
    customTitle ??
    (roleTierTitle
      ? `${roleTierTitle}${isApex ? " (L10 Cap)" : ""}`
      : roleFb
        ? `${roleFb.title}${isApex ? " (L10 Cap)" : ""}`
        : cur.title);

  return (
    <div class={`obs-lvl-prog${compact ? " is-compact" : ""}${isApex ? " is-apex" : ""}`} style="--style-accent:#d9a24b">
      <div class="obs-lvl-prog-head">
        <div class="obs-lvl-prog-left">
          <span class="obs-lvl-era-pill">
            <i class="obs-lvl-era-dot" aria-hidden="true" />
            {cur.eraTag}
          </span>
          <b class="obs-lvl-num">L{clamped}</b>
          <span class="obs-lvl-floors">
            {resolvedStories} / {resolvedMaxStories} {resolvedMaxStories === 1 ? "floor" : "floors"}
          </span>
          {isPreview && <span class="obs-lvl-preview-tag">Preview</span>}
        </div>
        <span class="obs-lvl-style-chip" title="Handcrafted Classic ERiDU Mediterranean-Mesopotamian Architecture">
          <ClassicTempleIcon size={13} className="obs-lvl-style-ico" />
          <span>Classic Eridu</span>
        </span>
      </div>

      <div class="obs-lvl-steps" role="meter" aria-label={`${heading}: Level ${clamped} of ${MAX_BUILDING_LEVEL}`} aria-valuemin={1} aria-valuemax={MAX_BUILDING_LEVEL} aria-valuenow={clamped}>
        {BUILDING_LEVEL_MILESTONES.map((m) => {
          const achieved = m.level <= clamped;
          const isCur = m.level === clamped;
          const cls = `obs-lvl-seg-btn${achieved ? " is-done" : ""}${isCur ? " is-current" : ""}`;
          return onPreviewLevel ? (
            <button
              key={m.level}
              type="button"
              class={cls}
              onClick={() => onPreviewLevel(m.level)}
              title={`Preview L${m.level}: ${m.title} — ${m.visualUnlock}`}
              aria-label={`Preview Level ${m.level}: ${m.title}`}
            >
              <span>{m.level}</span>
            </button>
          ) : (
            <span key={m.level} class={cls} title={`L${m.level}: ${m.title}`}>
              <span>{m.level}</span>
            </span>
          );
        })}
      </div>

      <div class="obs-lvl-current">
        <b>{resolvedTitle}</b>
        <small>{cur.visualUnlock} · <em>{cur.throughputNote}</em></small>
        {levelReason && <small class="obs-lvl-reason"><b>Why this level:</b> {levelReason}</small>}
      </div>

      {next ? (
        <div class="obs-lvl-next">
          <div class="obs-lvl-next-copy">
            <span class="obs-lvl-next-kicker">Next Unlock</span>
            <span>
              {nextMilestone ? (
                <><b>L{next.level}</b> — {nextMilestone}</>
              ) : (
                <><b>L{next.level} {next.title}</b> — {next.visualUnlock}</>
              )}
            </span>
          </div>
          {onPreviewLevel && (
            <button
              type="button"
              class="obs-lvl-next-btn"
              onClick={() => onPreviewLevel(next.level)}
              title={`Preview city at Level ${next.level}`}
            >
              Preview L{next.level}
            </button>
          )}
        </div>
      ) : (
        <div class="obs-lvl-apex-banner">
          <span>★ Apex {resolvedMaxStories}-Floor Classic Eridu Achieved</span>
          <small>Handcrafted Master Tier · L10 Cap</small>
        </div>
      )}
    </div>
  );
}

/** Goal-Gradient 10-Step Cart Evolution Bar (L1 Timber Handcart -> L10 Apex Articulated Steam-Tram). */
function CartEvolutionTrack({
  cartLevel,
  isPreview = false,
  onPreviewLevel,
}: {
  cartLevel: number;
  isPreview?: boolean;
  onPreviewLevel?: (lvl: number) => void;
}) {
  const clamped = Math.max(1, Math.min(MAX_CART_LEVEL, Math.round(cartLevel)));
  const cur = CART_LEVEL_MILESTONES[clamped - 1] ?? CART_LEVEL_MILESTONES[0]!;
  const next = clamped < MAX_CART_LEVEL ? CART_LEVEL_MILESTONES[clamped] ?? null : null;
  const isApex = clamped >= MAX_CART_LEVEL;

  return (
    <div class={`obs-lvl-prog is-cart${isApex ? " is-apex" : ""}`}>
      <div class="obs-lvl-prog-head">
        <div class="obs-lvl-prog-left">
          <span class="obs-lvl-era-pill">
            <i class="obs-lvl-era-dot" aria-hidden="true" />
            {cur.propulsion}
          </span>
          <b class="obs-lvl-num">L{clamped}</b>
          <span class="obs-lvl-floors">{cur.speedMult.toFixed(2)}× speed</span>
          {isPreview && <span class="obs-lvl-preview-tag">Preview</span>}
        </div>
        <span class="obs-lvl-style-chip">Cart Tier</span>
      </div>

      <div class="obs-lvl-steps" role="meter" aria-label={`Cart Evolution: Level ${clamped} of ${MAX_CART_LEVEL}`} aria-valuemin={1} aria-valuemax={MAX_CART_LEVEL} aria-valuenow={clamped}>
        {CART_LEVEL_MILESTONES.map((m) => {
          const achieved = m.level <= clamped;
          const isCur = m.level === clamped;
          const cls = `obs-lvl-seg-btn${achieved ? " is-done" : ""}${isCur ? " is-current" : ""}`;
          return onPreviewLevel ? (
            <button
              key={m.level}
              type="button"
              class={cls}
              onClick={() => onPreviewLevel(m.level)}
              title={`Preview L${m.level}: ${m.name} (${m.propulsion}, ${m.speedMult.toFixed(2)}×)`}
            >
              <span>{m.level}</span>
            </button>
          ) : (
            <span key={m.level} class={cls} title={`L${m.level}: ${m.name}`}>
              <span>{m.level}</span>
            </span>
          );
        })}
      </div>

      <div class="obs-lvl-current">
        <b>L{cur.level} {cur.name}</b>
        <small>{cur.visualSignature}</small>
      </div>

      {next ? (
        <div class="obs-lvl-next">
          <div class="obs-lvl-next-copy">
            <span class="obs-lvl-next-kicker">Next Cart Tier</span>
            <span>
              <b>L{next.level} {next.name}</b> · {next.propulsion} · {next.speedMult.toFixed(2)}×
            </span>
          </div>
          {onPreviewLevel && (
            <button type="button" class="obs-lvl-next-btn" onClick={() => onPreviewLevel(next.level)}>
              Preview L{next.level}
            </button>
          )}
        </div>
      ) : (
        <div class="obs-lvl-apex-banner">
          <span>★ Apex Articulated Steam-Tram</span>
          <small>1.65× pneumatic rail-steam</small>
        </div>
      )}
    </div>
  );
}

/** Single Cart Inspector Card (PT City Oil Truck style) with stable trip status & L1->L10 Cart Evolution bar. */
function CartInspectorCard({
  cart,
  frame,
  levelPreviewOverride,
  status = "active",
  dayCaptured,
  onJumpSeat,
  onInspectPolicy,
  onPreviewLevel,
  onClose,
}: {
  cart: CartTrip;
  frame?: ResearchDayFrame | null;
  levelPreviewOverride?: number | null;
  status?: SelectedCartStatus;
  dayCaptured?: number;
  onJumpSeat: (seat: string) => void;
  onInspectPolicy: (seat: string, policyId: string) => void;
  onPreviewLevel?: (lvl: number) => void;
  onClose: () => void;
}) {
  const destLabel = cart.toKind === "castle" ? "Castle" : cart.toKind === "harbor" ? "Harbor" : agentName(cart.toSeat);
  const statusText = status === "in_transit"
    ? `Transferred today${dayCaptured !== undefined ? ` (Day ${dayCaptured})` : ""}`
    : status === "completed"
      ? `Transferred${dayCaptured !== undefined ? ` (Day ${dayCaptured})` : ""}`
      : null;
  const senderAgent = frame?.agents.find((a) => a.seat === cart.fromSeat);
  const senderMaxLvl = senderAgent
    ? Math.max(1, senderAgent.maxHouseLevel || 1, ...Object.values(senderAgent.roles ?? {}).map((r) => r?.maxLevel ?? 0))
    : 1;
  const effectiveCartLevel = Math.max(
    1,
    Math.min(MAX_CART_LEVEL, Math.round(levelPreviewOverride ?? cart.cartLevel ?? frame?.cityTierLevel ?? senderMaxLvl)),
  );
  return (
    <aside class="obs-inspector cart-only" aria-label="Cart Trip Inspector">
      <header class="obs-card-head">
        <div class="obs-head-title">
          <i class="obs-swatch" style={`background:${commodityColor(cart.good)}`} />
          <h3>{agentName(cart.fromSeat)} Cart</h3>
          <span class="obs-bldg-tier">L{effectiveCartLevel}</span>
          {statusText && <span class={`obs-cart-status st-${status}`}>{statusText}</span>}
        </div>
        <button type="button" class="obs-x" onClick={onClose} aria-label="Clear cart route">×</button>
      </header>
      <div class="obs-cart-body">
        <CartEvolutionTrack
          cartLevel={effectiveCartLevel}
          isPreview={levelPreviewOverride != null}
          onPreviewLevel={onPreviewLevel}
        />
        <div class="obs-cart-line">
          <span>Owner</span>
          <button type="button" class="obs-inline-jump" onClick={() => onJumpSeat(cart.fromSeat)}>
            {agentName(cart.fromSeat)}
          </button>
        </div>
        <div class="obs-cart-line">
          <span>Cargo</span>
          <b>{cart.qty.toLocaleString("en-US")} {cart.good}</b>
        </div>
        <div class="obs-cart-line">
          <span>Destination</span>
          {cart.toKind === "agent" ? (
            <button type="button" class="obs-inline-jump" onClick={() => onJumpSeat(cart.toSeat)}>{destLabel}</button>
          ) : (
            <b>{destLabel}</b>
          )}
        </div>
        {cart.eventCount != null && (
          <div class="obs-cart-line">
            <span>Ledger Legs</span>
            <b>
              {cart.eventCount} {cart.eventCount === 1 ? "ledger leg" : "ledger legs"} grouped into 1 route
            </b>
          </div>
        )}
        {cart.policyRefs && cart.policyRefs.length > 0 ? (
          <div class="obs-cart-policies">
            <span class="obs-cart-sub-lbl">
              {cart.policyRefs.length === 1 ? "Dispatch Policy" : `Contributing Policies (${cart.policyRefs.length})`}
            </span>
            <div class="obs-cart-policy-list">
              {cart.policyRefs.map((ref) => (
                <button
                  key={`${ref.seat}:${ref.policyId}`}
                  type="button"
                  class="obs-inline-jump obs-cart-pol-btn"
                  onClick={() => onInspectPolicy(ref.seat, ref.policyId)}
                  title={`Inspect policy ${ref.policyName} owned by ${agentName(ref.seat)}`}
                >
                  {ref.policyName} ({ref.seat}) · {ref.qty.toLocaleString("en-US")} {cart.good}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div class="obs-cart-line">
            <span>Dispatch</span>
            {cart.by === "policy" && cart.policyId ? (
              <button
                type="button"
                class="obs-inline-jump"
                onClick={() => onInspectPolicy(cart.policySeat ?? cart.fromSeat, cart.policyId!)}
              >
                Policy: {cart.policyName ?? cart.policyId}
              </button>
            ) : (
              <b>{cart.by === "policy" ? `Policy: ${cart.policyName ?? "automated"}` : "Manual (by hand)"}</b>
            )}
          </div>
        )}
        {cart.legs && cart.legs.length > 1 && (
          <div class="obs-cart-legs">
            <span class="obs-cart-sub-lbl">Ledger Breakdown ({cart.legs.length} legs)</span>
            <ul class="obs-cart-leg-list">
              {cart.legs.map((leg, idx) => (
                <li key={leg.eventId ?? `${leg.cause}-${idx}`} class="obs-cart-leg-row">
                  <b>{leg.qty.toLocaleString("en-US")} {cart.good}</b>
                  <span class="leg-cause">{leg.cause}</span>
                  <span class="leg-pol">{leg.policyName ?? "manual"}</span>
                  {leg.eventId && <code class="leg-eid">{leg.eventId}</code>}
                </li>
              ))}
            </ul>
          </div>
        )}
        <p class="obs-cart-summary">{cart.label}</p>
        <button type="button" class="obs-clear-btn" onClick={onClose}>Clear route</button>
      </div>
    </aside>
  );
}

function buildingSwatchColor(building: SelectedBuilding): string {
  if (building.kind === "skyscraper") return "#e2b466";
  if (building.kind === "castle") return "#eab308";
  if (building.kind === "harbor") return "#38bdf8";
  if (building.kind === "monument") return "#c084fc";
  if (building.role) {
    const z = ROLE_ZONE[building.role];
    return ZONE_META.find((m) => m.zone === z)?.color ?? "#22c55e";
  }
  return "#22c55e";
}

function groupMonumentNames(names: readonly string[]): Array<{ name: string; count: number }> {
  const counts = new Map<string, number>();
  for (const n of names) counts.set(n, (counts.get(n) ?? 0) + 1);
  return [...counts.entries()].map(([name, count]) => ({ name, count }));
}

/** Cities: Skylines-Style Floating 3D Building Inspector Card (Role Buildings, Skyscrapers, Megacomplexes, Castle, Harbor, Monuments). */
function BuildingInspectorCard({
  building,
  frame,
  levelPreviewOverride = null,
  onPreviewLevel,
  onFocusBuilding,
  onJumpSeat,
  onInspectPolicy,
  onOpenSettlementInfo,
  onOpenBlueprintStudio,
  onClose,
}: {
  building: SelectedBuilding;
  frame: ResearchDayFrame;
  levelPreviewOverride?: number | null;
  onPreviewLevel?: (lvl: number) => void;
  onFocusBuilding?: (building: SelectedBuilding) => void;
  onJumpSeat: (seat: string, tab?: CharacterCardTab) => void;
  onInspectPolicy: (seat: string, policyId: string) => void;
  onOpenSettlementInfo: () => void;
  onOpenBlueprintStudio?: (blueprintId?: string | null) => void;
  onClose: () => void;
}) {
  const bp = building.blueprint ?? null;
  const tw = building.tower ?? null;
  const effectiveOwnerSeat = building.seat ?? tw?.ownerSeat ?? bp?.authorSeat ?? null;
  const ownerAgent = useMemo(
    () => (effectiveOwnerSeat ? frame.agents.find((a) => a.seat === effectiveOwnerSeat) ?? null : null),
    [effectiveOwnerSeat, frame.agents],
  );
  const architectSeat = bp?.authorSeat ?? tw?.authorSeat ?? tw?.ownerSeat ?? building.seat ?? null;
  const architectAgent = useMemo(
    () => (architectSeat ? frame.agents.find((a) => a.seat === architectSeat) ?? null : null),
    [architectSeat, frame.agents],
  );
  const architectIdent = useMemo(
    () => (architectSeat ? getAgentColorIdentity(architectSeat, architectAgent?.index ?? 0) : null),
    [architectSeat, architectAgent?.index],
  );
  const liveRoleAgg = building.kind === "role" && building.role && ownerAgent
    ? ownerAgent.roles?.[building.role] ?? null
    : null;

  const working = liveRoleAgg?.working ?? building.working;
  const starved = liveRoleAgg?.starved ?? building.starved;
  const idle = liveRoleAgg?.idle ?? building.idle;
  const statusTotal = Math.max(1, working + starved + idle);
  const totalRoleCount = liveRoleAgg?.count ?? building.totalRoleCount;
  const lotLevel = building.level > 0 ? building.level : (liveRoleAgg?.maxLevel ?? 1);

  const relatedPolicies = useMemo(() => {
    if (building.kind !== "role" || !building.role || !ownerAgent) return [];
    const matched = policiesRelatedToRole(ownerAgent, building.role);
    // Prioritize active/firing policies at the top while keeping deterministic orderIndex within each group
    return [...matched].sort((a, b) => {
      const aAct = a.firedToday > 0 && !a.paused ? 1 : 0;
      const bAct = b.firedToday > 0 && !b.paused ? 1 : 0;
      if (bAct !== aAct) return bAct - aAct;
      return a.orderIndex - b.orderIndex;
    });
  }, [building.kind, building.role, ownerAgent]);

  const castleBuiltGrouped = useMemo(() => groupMonumentNames(frame.castle.monumentsBuilt), [frame.castle.monumentsBuilt]);
  const castleInProgGrouped = useMemo(() => groupMonumentNames(frame.castle.monumentsInProgress), [frame.castle.monumentsInProgress]);
  const totalGoodsMoved = useMemo(() => frame.carts.reduce((sum, c) => sum + c.qty, 0), [frame.carts]);
  const harborCarts = useMemo(() => frame.carts.filter((c) => c.toKind === "harbor").length, [frame.carts]);

  const liveDistrictRoleLevel = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(liveRoleAgg?.maxLevel ?? building.level ?? 1)));
  const renderedLotLevel = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(building.level > 0 ? building.level : liveDistrictRoleLevel)));
  // `building.level` is already kept in sync with the visible tapered 3D lot via `reResolveSelectedBuilding()`,
  // so keep badge, progression bar, and floor count truthful to the actual visible building even on outer tapered lots!
  const effectiveRoleLevel = renderedLotLevel;
  const effectiveCastleLevel = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(levelPreviewOverride ?? frame.castle.level)));
  const headerDisplayName =
    building.kind === "castle" && levelPreviewOverride != null
      ? "Eridu Sovereign Citadel"
      : building.displayName;

  const tierBadge = building.kind === "skyscraper"
    ? `Tier ${bp?.spec.tier ?? tw?.tier ?? Math.max(4, building.level)}`
    : building.kind === "role"
      ? (building.countRepresented > 1 ? building.tierLabel : `L${effectiveRoleLevel}`)
      : building.kind === "castle"
        ? `L${effectiveCastleLevel}`
        : building.kind === "harbor"
          ? "Port"
          : "Monument";

  const monumentBuilt = building.kind === "monument" && !!building.monumentName
    ? frame.castle.monumentsBuilt.includes(building.monumentName)
    : building.kind === "monument" && frame.castle.monumentsBuilt.length > 0;
  const monumentInProg = building.kind === "monument" && !!building.monumentName
    ? frame.castle.monumentsInProgress.includes(building.monumentName)
    : false;

  const swatch = buildingSwatchColor(building);

  return (
    <aside
      class="obs-inspector building-only"
      style="bottom:auto;height:auto;max-height:calc(100vh - var(--topnav-bottom, 68px) - var(--dock-h, 114px) - 26px);overflow-y:auto;"
      aria-label={`${building.displayName} Building Inspector`}
    >
      <header class="obs-card-head">
        <div class="obs-head-title" style="align-items:flex-start;">
          <i class="obs-swatch" style={`background:${swatch};margin-top:4px;`} />
          <div style="display:flex;flex-direction:column;gap:4px;min-width:0;flex:1;">
            <h3 title={headerDisplayName} style="white-space:normal;line-height:1.2;">{headerDisplayName}</h3>
            <span class={`obs-bldg-tier${building.countRepresented >= 100 ? " mega" : ""}`} style="align-self:flex-start;">{tierBadge}</span>
          </div>
        </div>
        <div class="obs-head-actions">
          {onFocusBuilding && (
            <button
              type="button"
              class="obs-focus-btn"
              onClick={() => onFocusBuilding(building)}
              title="Smoothly glide camera onto this building"
              aria-label={`Focus camera on ${building.displayName}`}
            >
              <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                <circle cx="8" cy="8" r="4.6" fill="none" stroke="currentColor" stroke-width="1.45" />
                <circle cx="8" cy="8" r="1.4" fill="currentColor" />
                <path d="M8 1.4v2M8 12.6v2M1.4 8h2M12.6 8h2" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" />
              </svg>
              <span>Focus</span>
            </button>
          )}
          <button type="button" class="obs-x" onClick={onClose} aria-label="Close building inspector">×</button>
        </div>
      </header>

      <div class="obs-bldg-body">
        {/* Owner District Row (Agent Buildings) */}
        {ownerAgent && (() => {
          const ownerIdent = getAgentColorIdentity(ownerAgent.seat, ownerAgent.index);
          const ownerLabel =
            ownerIdent.nickname && ownerIdent.nickname !== ownerAgent.displayName
              ? `${ownerIdent.nickname} (${ownerAgent.displayName})`
              : ownerAgent.displayName;
          return (
            <div class="obs-bldg-owner">
              <div class="obs-bldg-owner-left">
                <button type="button" class="obs-inline-jump bldg-owner-btn" onClick={() => onJumpSeat(ownerAgent.seat)}>
                  <i class="obs-swatch sm" style={`background:${ownerIdent.baseHex}`} />
                  {ownerLabel}
                </button>
                <span class="obs-bldg-spec">{ownerAgent.specialization}</span>
              </div>
              <div class="obs-bldg-owner-right">
                <button
                  type="button"
                  class="obs-bldg-trace-btn"
                  onClick={() => onJumpSeat(ownerAgent.seat, "trace")}
                  title={`Open ${ownerAgent.displayName} UK AISI Wake Forensics & Policy Trace`}
                >
                  Wake Trace →
                </button>
                <span
                  class={`obs-awake-pill${ownerAgent.awake ? " awake" : working > 0 ? " auto-policy" : " asleep"}`}
                  title={
                    ownerAgent.awake
                      ? "Agent is awake and actively reasoning"
                      : working > 0
                        ? "Agent is asleep while compiled automated policies keep this building operating"
                        : "Agent is asleep between deliberation turns"
                  }
                >
                  {ownerAgent.awake ? "Awake" : working > 0 ? "Automated Policy" : "Asleep"}
                </span>
              </div>
            </div>
          );
        })()}

        {/* Real Eridu Telemetry by Building Kind */}
        {building.kind === "role" && (
          <>
            <LevelProgressionTrack
              level={effectiveRoleLevel}
              role={building.role}
              stories={building.stories}
              maxStories={building.maxStories}
              roleTierTitle={building.roleTierTitle}
              levelReason={
                levelPreviewOverride != null
                  ? effectiveRoleLevel < levelPreviewOverride
                    ? `Outer lot tapered to L${effectiveRoleLevel} under L${levelPreviewOverride} city preview (live district ${building.role ?? "role"} is L${liveDistrictRoleLevel})`
                    : `Visual preview pinned to Level ${levelPreviewOverride} (live district ${building.role ?? "role"} is L${liveDistrictRoleLevel})`
                  : (building.levelReason ??
                    (frame.sourceId === CLASSIC_MAXED_CITY_ID || frame.sourceId.startsWith("synthetic:max-")
                      ? `Classic ERiDU handcrafted L1–L10 showcase (Day ${frame.day})`
                      : `Derived from district ${building.role ?? "building"} upgrades on Day ${frame.day}`))
              }
              nextMilestone={building.nextMilestone}
              isPreview={levelPreviewOverride != null}
              heading={`${headerDisplayName} Level`}
              onPreviewLevel={onPreviewLevel}
            />

            <div class="obs-bldg-kpis cols-3">
              <div><small>Lot</small><b>×{formatCompact(Math.max(1, building.countRepresented))}</b></div>
              <div><small>District Total</small><b>{formatCompact(totalRoleCount)}</b></div>
              <div title={`${formatCompact(working)} working of ${formatCompact(working + starved + idle)} total`}>
                <small>Utilization</small>
                <b>{working + starved + idle > 0 ? `${Math.round((working / statusTotal) * 100)}%` : "—"}</b>
              </div>
            </div>

            <div class="obs-bldg-status">
              <div class="obs-bldg-status-head">
                <span>Role Status</span>
                <span class="obs-bldg-role-tag">{building.role}</span>
              </div>
              <div class="obs-bldg-bar" aria-hidden="true">
                {working > 0 && <i class="st-work" style={`width:${(working / statusTotal) * 100}%`} />}
                {starved > 0 && <i class="st-starve" style={`width:${(starved / statusTotal) * 100}%`} />}
                {idle > 0 && <i class="st-idle" style={`width:${(idle / statusTotal) * 100}%`} />}
              </div>
              <div class="obs-bldg-legend">
                <span><i class="dot work" />Working <b>{formatCompact(working)}</b></span>
                <span class={starved > 0 ? "bad" : ""}><i class="dot starve" />Starved <b>{formatCompact(starved)}</b></span>
                <span><i class="dot idle" />Idle <b>{formatCompact(idle)}</b></span>
              </div>
            </div>

            {/* Related Policies for this Role */}
            {ownerAgent && building.role && (
              <div class="obs-bldg-pols">
                <div class="obs-sec-head">
                  <h4>Related Policies ({relatedPolicies.length})</h4>
                  {relatedPolicies.length > 4 && (
                    <button type="button" class="obs-inline-jump" onClick={() => onJumpSeat(ownerAgent.seat)}>
                      All {ownerAgent.policyCount}
                    </button>
                  )}
                </div>
                {relatedPolicies.length === 0 ? (
                  <p class="obs-muted">No district policies explicitly reference {building.role}.</p>
                ) : (
                  <div class="obs-bldg-pol-list">
                    {relatedPolicies.slice(0, 4).map((p) => {
                      const cb = policyCircuitBadges(p);
                      const isActiveGreen = p.firedToday > 0 && p.refusedToday === 0 && !p.paused;
                      return (
                        <button
                          type="button"
                          class={`obs-pol-row compact st-${p.outcomeToday}${isActiveGreen ? " cs-active" : ""}${p.paused ? " paused" : ""}`}
                          onClick={() => onInspectPolicy(ownerAgent.seat, p.id)}
                          title={`Inspect ${p.name} 3D policy circuit`}
                        >
                          <span class="p-idx">#{p.orderIndex + 1}</span>
                          <div class="p-main">
                            <div class="p-top">
                              <b>{humanizePolicyName(p.name)}</b>
                              <span class="p-io-pills">
                                {cb.inCount > 0 && <span class={`io-tag in${cb.crossIn ? " cross" : ""}`}>IN</span>}
                                {cb.outCount > 0 && <span class={`io-tag out${cb.crossOut ? " cross" : ""}`}>OUT</span>}
                                {cb.actCount > 0 && <span class={`io-tag act${cb.crossAct ? " cross" : ""}`}>ACT</span>}
                              </span>
                            </div>
                            <small>{p.doText || p.whenText}</small>
                          </div>
                          <div class="p-badges">
                            {p.firedToday > 0 && <span class="b-fire">{isActiveGreen ? "✓ " : ""}{p.firedToday}×</span>}
                            {p.refusedToday > 0 && <span class="b-ref">!{p.refusedToday}</span>}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {building.kind === "castle" && (
          <>
            <LevelProgressionTrack
              level={effectiveCastleLevel}
              stories={levelPreviewOverride == null ? building.stories : undefined}
              maxStories={building.maxStories ?? 10}
              levelReason={
                levelPreviewOverride != null
                  ? `Visual preview pinned to Level ${levelPreviewOverride} (live Castle is L${frame.castle.level})`
                  : (building.levelReason ?? `Central civic citadel scaling with settlement orders & built monuments`)
              }
              nextMilestone={levelPreviewOverride == null ? building.nextMilestone : undefined}
              isPreview={levelPreviewOverride != null}
              heading="Castle Citadel Progression"
              customTitle={`Eridu Sovereign Citadel · L${effectiveCastleLevel}`}
              onPreviewLevel={onPreviewLevel}
            />
            <div class="obs-bldg-kpis cols-2">
              <div><small>Castle Level</small><b>L{effectiveCastleLevel} / L10</b></div>
              <div><small>Monuments Built</small><b>{frame.castle.monumentsBuilt.length}</b></div>
              <div><small>Open Orders</small><b>{frame.castle.openOrders}</b></div>
              <div><small>Open Traders</small><b>{frame.castle.openTraders}</b></div>
            </div>
            {(castleBuiltGrouped.length > 0 || castleInProgGrouped.length > 0) && (
              <div class="obs-bldg-monuments">
                <div class="obs-sec-head">
                  <h4>Civic Monuments</h4>
                  <span>Day {frame.day}</span>
                </div>
                <div class="obs-info-mons">
                  {castleBuiltGrouped.map((m) => (
                    <span class="obs-mon-chip built">{m.name}{m.count > 1 ? ` ×${m.count}` : ""}</span>
                  ))}
                  {castleInProgGrouped.map((m) => (
                    <span class="obs-mon-chip prog">{m.name}{m.count > 1 ? ` ×${m.count}` : ""} (building)</span>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {building.kind === "harbor" && (
          <>
            <div class="obs-bldg-kpis cols-3">
              <div><small>Open Traders</small><b>{frame.castle.openTraders}</b></div>
              <div><small>Active Carts</small><b>{frame.carts.length}</b></div>
              <div><small>Goods Moved</small><b>{formatCompact(totalGoodsMoved)}</b></div>
            </div>
            <p class="obs-cart-summary">
              {harborCarts > 0
                ? `${harborCarts} transfer${harborCarts === 1 ? "" : "s"} bound for Harbor · ${formatCompact(totalGoodsMoved)} units transferred today (Day ${frame.day}; non-spatial E2).`
                : `${frame.carts.length} daily transfer${frame.carts.length === 1 ? "" : "s"} totaling ${formatCompact(totalGoodsMoved)} units on Day ${frame.day} (illustrative layout; non-spatial E2).`}
            </p>
          </>
        )}

        {building.kind === "monument" && (
          <>
            <div class="obs-cart-line">
              <span>Monument</span>
              <b>{building.monumentName || building.displayName}</b>
            </div>
            <div class="obs-cart-line">
              <span>Status</span>
              <span class={`obs-mon-pill${monumentInProg && !monumentBuilt ? " prog" : " built"}`}>
                {monumentInProg && !monumentBuilt ? "In Progress" : "Built"}
              </span>
            </div>
            <div class="obs-bldg-kpis cols-3">
              <div><small>Castle Level</small><b>L{frame.castle.level}</b></div>
              <div><small>Monuments</small><b>{frame.castle.monumentsBuilt.length}</b></div>
              <div><small>Open Orders</small><b>{frame.castle.openOrders}</b></div>
            </div>
            <p class="obs-cart-summary">
              Civic monument on the Castle green — scales shared settlement milestones alongside Castle L{frame.castle.level}.
            </p>
          </>
        )}

        {building.kind === "skyscraper" && (() => {
          const bpExt = bp as (typeof bp & {
            originatorSeatId?: string;
            adoptedBySeats?: string[];
            adoptionCount?: number;
            resourceDiscountPct?: number;
          }) | null;
          const specExt = bp?.spec as (NonNullable<typeof bp>["spec"] & {
            modularStack?: {
              style?: string;
              palette?: string;
              base?: string;
              podium?: string;
              floors?: string[];
              tiers?: string[];
              roof?: string;
              crown?: string;
              accent?: string;
              wings?: string;
            };
          }) | undefined;
          const originatorSeat = bpExt?.originatorSeatId ?? architectSeat;
          const originatorAgent = originatorSeat ? frame.agents.find((a) => a.seat === originatorSeat) ?? null : architectAgent;
          const originatorIdent = originatorSeat ? getAgentColorIdentity(originatorSeat, originatorAgent?.index ?? 0) : architectIdent;
          const adopters = bpExt?.adoptedBySeats ?? bp?.licensees ?? [];
          const adoptionCount = bpExt?.adoptionCount ?? adopters.length;
          const discountPct = bpExt?.resourceDiscountPct ?? 15;
          const mod = specExt?.modularStack;
          const modStyle = mod?.style ?? mod?.palette;
          const modBase = mod?.base ?? mod?.podium;
          const modFloors = mod?.floors ?? mod?.tiers;
          const modRoof = mod?.roof ?? mod?.crown;
          const modAccent = mod?.accent ?? mod?.wings;
          return (
            <>
              <div class="obs-sky-architect">
                <span class="obs-sky-arch-lbl">Originated by</span>
                {originatorSeat ? (
                  <button type="button" class="obs-inline-jump bldg-owner-btn" onClick={() => onJumpSeat(originatorSeat)}>
                    <i class="obs-swatch sm" style={`background:${originatorIdent?.baseHex ?? "#e2b466"}`} />
                    {originatorIdent?.nickname ? `${originatorIdent.nickname} (${agentName(originatorSeat)})` : agentName(originatorSeat)}
                  </button>
                ) : (
                  <b>City Guild</b>
                )}
              </div>
              <div
                class="obs-sky-note"
                style="padding:6px 9px;border-radius:7px;background:rgba(200,90,50,0.12);border:1px solid rgba(226,180,102,0.24);"
              >
                {adoptionCount > 0 ? (
                  <>
                    <b>Adopted by {adoptionCount} {adoptionCount === 1 ? "agent" : "agents"}</b>{" "}
                    <span style="color:#e2b466;">(-{discountPct}% resources)</span>
                  </>
                ) : (
                  <>
                    <b>Adopters save −{discountPct}% resources</b>{" "}
                    <span style="color:#d6c7b4;">· none yet</span>
                  </>
                )}
              </div>
              <div class="obs-bldg-kpis cols-3">
                <div><small>Height</small><b>{bp ? `${bp.totalHeightMeters.toFixed(1)}m` : "—"}</b></div>
                <div><small>Score Cap</small><b title={`Max certified building height at ${formatCompact(frame.score)} city score`}>{(bp?.scoreHeightCapMeters ?? maxHeightForCityScore(frame.score)).toFixed(1)}m</b></div>
                <div><small>Craft Score</small><b>{bp ? `${Math.round(bp.craftScore)}/100` : tw ? `${Math.round(tw.craftScore)}/100` : "—"}</b></div>
              </div>
              <div class="obs-bldg-kpis cols-3">
                <div><small>Multiplier</small><b>×{(tw?.throughputMultiplier ?? bp?.throughputMultiplier ?? 1).toFixed(2)}</b></div>
                <div><small>Compute</small><b>{bp ? (bp.computeSpent === 0 ? "0 (T1–T3 free)" : formatCompact(bp.computeSpent)) : "—"}</b></div>
                <div><small>Adopted · Day</small><b>{adoptionCount} · D{tw?.builtDay ?? bp?.designedDay ?? frame.day}</b></div>
              </div>
              {mod && (modStyle || modBase || modRoof) && (
                <p class="obs-sky-note">
                  <b>Combination:</b>{" "}
                  {[
                    modStyle ? humanizeIdentifier(modStyle) : null,
                    modBase ? humanizeIdentifier(modBase) : null,
                    modFloors?.length ? `${modFloors.length} floors` : null,
                    modRoof ? humanizeIdentifier(modRoof) : null,
                    modAccent && modAccent !== "none" ? humanizeIdentifier(modAccent) : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
              {bp?.spec.paletteSummary && (
                <p class="obs-sky-note">
                  <b>Style Palette:</b> {bp.spec.paletteSummary}
                </p>
              )}
              {bp?.spec.architectNote && (
                <p class="obs-cart-summary">{bp.spec.architectNote}</p>
              )}
              {adopters.length > 0 && (
                <div class="obs-sky-licensees">
                  <span>Adopted by (-{discountPct}% brick/timber/coin):</span>
                  <div class="obs-sky-lic-row">
                    {adopters.slice(0, 6).map((ls) => (
                      <button key={ls} type="button" class="obs-inline-jump" onClick={() => onJumpSeat(ls)}>
                        {agentName(ls)}
                      </button>
                    ))}
                    {adopters.length > 6 && <small>+{adopters.length - 6}</small>}
                  </div>
                </div>
              )}
            </>
          );
        })()}

        <div class="obs-bldg-actions">
          {building.kind === "skyscraper" && onOpenBlueprintStudio ? (
            <button
              type="button"
              class="obs-bldg-primary obs-sky-studio-cta"
              onClick={() => onOpenBlueprintStudio(bp?.spec.id ?? tw?.blueprintId ?? null)}
            >
              Open in 3D Blueprint Studio →
            </button>
          ) : ownerAgent ? (
            <button type="button" class="obs-bldg-primary" onClick={() => onJumpSeat(ownerAgent.seat)}>
              Open {ownerAgent.displayName} District
            </button>
          ) : (
            <button type="button" class="obs-bldg-primary" onClick={onOpenSettlementInfo}>
              Settlement Info
            </button>
          )}
          <button type="button" class="obs-clear-btn" onClick={onClose}>Close</button>
        </div>
      </div>
    </aside>
  );
}

const CHARACTER_TABS: readonly { id: CharacterCardTab; label: string }[] = [
  { id: "talk", label: "Messages" },
  { id: "board", label: "Board" },
  { id: "actions", label: "Actions" },
  { id: "policies", label: "Policies" },
  { id: "signals", label: "Signals" },
  { id: "trace", label: "Trace" },
];

/** MMORPG-Style Agent Character Card (opens on clicking any Agent District, 3D Pawn, Speech Bubble, or Roster Row). */
function AgentInspectorDrawer({
  agent,
  frame,
  activeStyle = DEFAULT_ARCHITECTURAL_STYLE,
  levelPreviewOverride = null,
  onPreviewLevel,
  initialTab = "policies",
  focusMessageId = null,
  selectedPolicyId,
  onSelectPolicy,
  onJumpSeat,
  onFocus,
  followCam = false,
  onToggleFollowCam,
  onOpenPlayerCard,
  runBase,
  privateMode = false,
  onJumpDay,
  onClose,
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
  onJumpSeat: (seat: string, tab?: CharacterCardTab, focusMessageId?: string | null) => void;
  onFocus: () => void;
  followCam?: boolean;
  onToggleFollowCam?: () => void;
  onOpenPlayerCard?: (openChats?: boolean) => void;
  runBase?: string;
  privateMode?: boolean;
  onJumpDay?: (day: number) => void;
  onClose: () => void;
}) {
  const [cardTab, setCardTab] = useState<CharacterCardTab>(initialTab);
  const [policyTab, setPolicyTab] = useState<PolicyFilterTab>("all");
  const [expandedDslIds, setExpandedDslIds] = useState<Set<string>>(() => new Set());
  const [boardFocusGlow, setBoardFocusGlow] = useState(false);
  const talkListRef = useRef<HTMLDivElement>(null);
  const boardPostRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  useModalFocusTrap(cardRef, true, onClose);

  const toggleDslCode = (id: string, e: Event) => {
    e.stopPropagation();
    setExpandedDslIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  useEffect(() => {
    if (selectedPolicyId) setCardTab("policies");
  }, [selectedPolicyId]);

  useEffect(() => {
    setCardTab(initialTab);
  }, [agent.seat, initialTab, focusMessageId]);

  useEffect(() => {
    if (cardTab !== "talk" || !focusMessageId || focusMessageId.startsWith("board:")) return;
    const host = talkListRef.current;
    if (!host) return;
    const el = Array.from(host.querySelectorAll<HTMLElement>("[data-msg-id]"))
      .find((node) => node.dataset.msgId === focusMessageId);
    if (el) el.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [cardTab, focusMessageId, agent.seat]);

  useEffect(() => {
    if (cardTab === "board" && focusMessageId === `board:${agent.seat}`) {
      setBoardFocusGlow(true);
      boardPostRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
      const timer = window.setTimeout(() => setBoardFocusGlow(false), 4000);
      return () => window.clearTimeout(timer);
    }
    setBoardFocusGlow(false);
    return undefined;
  }, [cardTab, focusMessageId, agent.seat]);

  const zones = useMemo(() => buildingMixFromRoles(agent.roles ?? {}), [agent.roles]);
  const nonZeroRoles = useMemo(
    () => BUILDING_ROLES.map((r) => agent.roles?.[r]).filter((agg): agg is RoleAggregate => !!agg && agg.count > 0),
    [agent.roles],
  );
  const visiblePolicies = useMemo(() => filterPoliciesByTab(agent.policies, policyTab), [agent.policies, policyTab]);
  const selectedPolicy = selectedPolicyId
    ? agent.policies.find((p) => p.id === selectedPolicyId) ?? null
    : null;
  const identityMap = useMemo(() => buildAgentIdentityMap(frame.agents), [frame.agents]);
  const agentIdentity = identityMap.get(agent.seat);
  const colorCss = agentIdentity?.baseHex ?? `#${agent.colorHex.toString(16).padStart(6, "0")}`;
  const archetype = deriveArchetypeFromRoles(agent);
  const home = deriveHomeBuildingFromRoles(agent);
  const ruler = rulerPortraitForAgent(agent);
  const showRank = !!agent.rankTitle && agent.rankTitle.trim().toLowerCase() !== archetype.trim().toLowerCase();

  // Wealth rank (#1..N), City Wealth Share %, Prev/Next agent ordering, and Today's Automation Pulse
  const orderedAgents = useMemo(
    () => [...frame.agents].sort((a, b) => a.index - b.index || a.seat.localeCompare(b.seat)),
    [frame.agents],
  );
  const currentAgentIdx = useMemo(
    () => orderedAgents.findIndex((a) => a.seat === agent.seat),
    [orderedAgents, agent.seat],
  );
  const prevAgent = orderedAgents.length > 1
    ? orderedAgents[(currentAgentIdx - 1 + orderedAgents.length) % orderedAgents.length] ?? null
    : null;
  const nextAgent = orderedAgents.length > 1
    ? orderedAgents[(currentAgentIdx + 1) % orderedAgents.length] ?? null
    : null;

  const wealthRankInfo = useMemo(() => {
    const byWealth = [...frame.agents].sort((a, b) => b.wealth - a.wealth || a.index - b.index);
    const rank = Math.max(1, byWealth.findIndex((a) => a.seat === agent.seat) + 1);
    const totalWealth = frame.agents.reduce((s, a) => s + Math.max(0, a.wealth), 0);
    const sharePct = totalWealth > 0 ? (Math.max(0, agent.wealth) / totalWealth) * 100 : 0;
    return { rank, total: frame.agents.length, sharePct };
  }, [frame.agents, agent.seat, agent.wealth]);

  const automationPulse = useMemo(() => {
    const todayActions = (agent.recentActions ?? []).filter((a) => a.day === frame.day);
    const manualToday = todayActions.filter((a) => a.source === "hand" && a.kind !== "refused" && !a.reason).length;
    const firedToday = Math.max(0, agent.firingsToday ?? 0);
    const refusalsToday = Math.max(0, agent.refusalsToday ?? 0);
    const totalOps = manualToday + firedToday;
    const autoPct = totalOps > 0
      ? Math.round((firedToday / totalOps) * 100)
      : agent.policyCount > 0 && !agent.awake
        ? 100
        : 0;
    return { manualToday, firedToday, refusalsToday, autoPct, totalOps };
  }, [agent.recentActions, agent.firingsToday, agent.refusalsToday, agent.policyCount, agent.awake, frame.day]);

  // Visual RPG Stat Bars normalized to the settlement max on this day (unified fmtStat — zero raw unformatted numbers!)
  const statBars = useMemo(() => {
    const maxW = Math.max(1, ...frame.agents.map((a) => a.wealth));
    const maxC = Math.max(1, ...frame.agents.map((a) => a.coin));
    const maxWk = Math.max(1, ...frame.agents.map((a) => a.workers));
    const maxCp = Math.max(1, ...frame.agents.map((a) => a.computeBalance));
    const maxB = Math.max(1, ...frame.agents.map((a) => a.totalBuildings));
    return [
      { label: "Wealth", val: fmtStat(agent.wealth), exactVal: fmtStat(agent.wealth, { exact: true }), maxVal: fmtStat(maxW), pct: Math.min(100, (Math.max(0, agent.wealth) / maxW) * 100), color: "#e2b466" },
      { label: "Coin", val: fmtStat(agent.coin), exactVal: fmtStat(agent.coin, { exact: true }), maxVal: fmtStat(maxC), pct: Math.min(100, (Math.max(0, agent.coin) / maxC) * 100), color: "#df6e45" },
      { label: "Workers", val: fmtStat(agent.workers), exactVal: fmtStat(agent.workers, { exact: true }), maxVal: fmtStat(maxWk), pct: Math.min(100, (Math.max(0, agent.workers) / maxWk) * 100), color: "#38bdf8" },
      { label: "Compute", val: fmtStat(agent.computeBalance), exactVal: fmtStat(agent.computeBalance, { exact: true }), maxVal: fmtStat(maxCp), pct: Math.min(100, (Math.max(0, agent.computeBalance) / maxCp) * 100), color: "#14b8a6" },
      { label: "Buildings", val: fmtStat(agent.totalBuildings), exactVal: fmtStat(agent.totalBuildings, { exact: true }), maxVal: fmtStat(maxB), pct: Math.min(100, (Math.max(0, agent.totalBuildings) / maxB) * 100), color: "#c084fc" },
    ];
  }, [agent, frame.agents]);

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
    () => ERIDU_GOODS_ORDER.map((g) => ({ good: g, qty: agent.stock?.[g] ?? 0, color: commodityColor(g) })),
    [agent.stock],
  );

  const seatColorMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of frame.agents) map.set(a.seat, `#${a.colorHex.toString(16).padStart(6, "0")}`);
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
    <div ref={cardRef} tabIndex={-1} class="obs-inspector rpg-card" role="dialog" aria-modal="true" aria-label={`${agent.displayName} Character Card`}>
      {/* MMORPG Hero Portrait Banner: Painterly Guildmaster Portrait + Identity + District Citadel Crest */}
      <header class="obs-rpg-hero">
        {/* Compact Agent Navigator: Wealth Rank + Prev/Next Switcher + Follow Cam */}
        <div class="obs-rpg-nav-strip">
          <span
            class={`obs-rpg-rank-badge${wealthRankInfo.rank <= 3 ? ` is-top-${wealthRankInfo.rank}` : ""}`}
            title={`Ranked #${wealthRankInfo.rank} of ${wealthRankInfo.total} citizens by wealth on Day ${frame.day}`}
          >
            #{wealthRankInfo.rank} / {wealthRankInfo.total}
          </span>
          {orderedAgents.length > 1 && (
            <div class="obs-rpg-stepper" role="group" aria-label="Switch citizen">
              <button
                type="button"
                class="obs-rpg-step-btn"
                onClick={() => prevAgent && onJumpSeat(prevAgent.seat, cardTab)}
                title={prevAgent ? `Previous: ${identityMap.get(prevAgent.seat)?.nickname ?? prevAgent.displayName} (${prevAgent.displayName})` : "Previous citizen"}
                aria-label="Previous citizen"
              >
                ◀
              </button>
              <button
                type="button"
                class="obs-rpg-step-btn"
                onClick={() => nextAgent && onJumpSeat(nextAgent.seat, cardTab)}
                title={nextAgent ? `Next: ${identityMap.get(nextAgent.seat)?.nickname ?? nextAgent.displayName} (${nextAgent.displayName})` : "Next citizen"}
                aria-label="Next citizen"
              >
                ▶
              </button>
            </div>
          )}
          {onToggleFollowCam && (
            <button
              type="button"
              class={`obs-rpg-follow-btn${followCam ? " is-active" : ""}`}
              aria-pressed={followCam}
              onClick={onToggleFollowCam}
              title={followCam ? "Camera follows this citizen across switches and days" : "Enable camera follow while cycling citizens"}
            >
              <span>{followCam ? "● Follow Cam" : "Follow Cam"}</span>
            </button>
          )}
          <button type="button" class="obs-x obs-rpg-close-inline" onClick={onClose} aria-label="Close character card">×</button>
        </div>

        <div class="obs-rpg-hero-top">
          <div class="obs-ruler-portrait-frame" style={`--ruler-accent:${colorCss};display:grid;place-items:center;background:#16110e;`} title={`${agent.displayName} (${agentIdentity?.nickname ?? agent.displayName}) — ${ruler.roleLabel}`}>
            <MannequinHeadshot
              seat={agent.seat}
              index={agent.index}
              specialization={agent.specialization}
              awake={agent.awake}
              size={56}
              selected={true}
            />
            <i class={`obs-ruler-status-dot${agent.awake ? " awake" : " asleep"}`} aria-hidden="true" />
          </div>
          <div class="obs-rpg-id">
            <div class="obs-agent-row">
              <h3 title={`Canonical log ID: ${agent.displayName}`}>{agentIdentity?.nickname ?? agent.displayName}</h3>
              {agentIdentity && <span class="obs-rpg-rank" title={`Matches ${agent.displayName} in run logs & notes`} style="opacity:0.86;font-family:var(--cs-font-mono,monospace);">{agent.displayName}</span>}
              <span class={`obs-awake-pill${agent.awake ? " awake" : " asleep"}`}>
                {agent.awake ? "☀ Awake" : "☾ Asleep"}
              </span>
            </div>
            <div class="obs-rpg-arch">
              {archetype && <span>{archetype}</span>}
              {showRank && <span class="obs-rpg-rank">{agent.rankTitle}</span>}
              {onOpenPlayerCard && (
                <button
                  type="button"
                  onClick={() => onOpenPlayerCard(false)}
                  style="margin-left:auto;border:1px solid rgba(56,189,248,0.45);background:rgba(14,165,233,0.16);color:#e0f2fe;border-radius:999px;padding:2px 8px;font-size:10px;font-weight:700;cursor:pointer;"
                  title="Open full Admin Player Card & WhatsApp Chats"
                >
                  Player Card →
                </button>
              )}
            </div>
            <small title={home.name} style="white-space:normal;line-height:1.3;">
              {guildRoleGlyph(agent.specialization)} {agent.specialization} · {formatDistrictCompass(agent.q, agent.r)}
              {!agent.awake && agent.sleepUntil ? ` · wakes D${agent.sleepUntil}` : ""}
            </small>
          </div>
          <HomeBuildingPortrait kind={home.kind} name={home.name} onFocus={onFocus} />
        </div>

        {/* Visual RPG Stat Bars (normalized to Day settlement max) */}
        <div class="obs-rpg-stats">
          {statBars.map((st) => (
            <div
              class="obs-rpg-stat"
              title={`${st.label}: ${st.exactVal} (${st.val} / ${st.maxVal} settlement max, Day ${frame.day})`}
            >
              <div class="obs-rpg-stat-lbl">
                <span>{st.label}</span>
                <b>{st.val}</b>
              </div>
              <div class="obs-rpg-stat-track">
                <i style={`width:${Math.max(4, st.pct).toFixed(1)}%;background:${st.color}`} />
              </div>
            </div>
          ))}
        </div>

        {/* Compact Agent Telemetry & Automation Share Strip */}
        <div class="obs-rpg-telemetry-bar" aria-label="Agent automation and daily telemetry">
          <div class="obs-rpg-share-chip" title={`Holds ${wealthRankInfo.sharePct.toFixed(1)}% of total settlement wealth on Day ${frame.day}`}>
            <span>Wealth Share</span>
            <b>{wealthRankInfo.sharePct.toFixed(1)}%</b>
          </div>
          <div class="obs-rpg-auto-meter" title={`Policy automation share today: ${automationPulse.autoPct}% (${automationPulse.firedToday} policy firings vs ${automationPulse.manualToday} manual actions)`}>
            <div class="obs-rpg-auto-head">
              <span>Automation</span>
              <b>{automationPulse.autoPct}%</b>
            </div>
            <div class="obs-rpg-auto-track" aria-hidden="true">
              <i style={`width:${Math.max(4, automationPulse.autoPct)}%`} />
            </div>
          </div>
          <div class="obs-rpg-pulse-pills">
            <span class="obs-pulse-pill" title="Manual actions today">{automationPulse.manualToday} act</span>
            <span class="obs-pulse-pill is-pol" title="Policies fired today">{automationPulse.firedToday} pol</span>
            {automationPulse.refusalsToday > 0 && (
              <span class="obs-pulse-pill is-ref" title="Refused actions today">{automationPulse.refusalsToday} ref</span>
            )}
          </div>
        </div>
      </header>

      {/* 5 Clean MMORPG Character Tabs */}
      <nav class="obs-rpg-tabs" role="tablist" aria-label="Character Card tabs">
        {CHARACTER_TABS.map((t) => {
          const count = t.id === "talk"
            ? agentMessages.length
            : t.id === "actions"
              ? actions.length
              : t.id === "policies"
                ? agent.policies.length
                : t.id === "signals"
                  ? agent.signals.length
                  : t.id === "trace"
                    ? 0
                    : boardPost?.text
                      ? 1
                      : 0;
          return (
            <button
              type="button"
              role="tab"
              aria-selected={cardTab === t.id}
              onClick={() => setCardTab(t.id)}
            >
              <span>{t.label}</span>
              {count > 0 && <em>{count}</em>}
            </button>
          );
        })}
      </nav>

      {/* TAB 1: MESSAGES (Day-Grouped Chat Bubbles w/ Roof-Color Faction Swatches) */}
      {cardTab === "talk" && (
        <section class="obs-rpg-body talk-tab" aria-label="Agent Messages">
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
                    const senderColor = senderIdent?.baseHex ?? seatColorMap.get(m.from) ?? "#38bdf8";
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
                                        <i class="obs-swatch sm" style={`background:${toIdent?.baseHex ?? seatColorMap.get(s) ?? "#94a3b8"}`} />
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

      {/* TAB 2: BOARD (Agent's Real Public Board Post) */}
      {cardTab === "board" && (
        <section class="obs-rpg-body board-tab" aria-label="Agent Public Board Post">
          {!boardPost || !boardPost.text.trim() ? (
            <p class="obs-muted pad">{agent.displayName} has not published a public Board Post by Day {frame.day}.</p>
          ) : (
            <div
              ref={boardPostRef}
              data-board-seat={agent.seat}
              class={`obs-board-post-detail${boardFocusGlow ? " is-focused-msg" : ""}`}
            >
              <div class="obs-bp-meta">
                <span class="obs-feed-tag post">Version v{boardPost.version}</span>
                <span class="obs-sub-pill">{formatBoardPostDateLabel(boardPost)}</span>
                <span class="obs-sub-pill">👁 {pluralize(boardPost.readers.length, "reader")}</span>
              </div>
              <pre class="obs-bp-text">{boardPost.text}</pre>
              {boardPost.readers.length > 0 && (
                <div class="obs-bp-readers">
                  <div class="obs-cs-sub">Read By ({boardPost.readers.length})</div>
                  <div class="obs-reader-chips">
                    {boardPost.readers.map((s) => (
                      <button type="button" class="obs-reader-chip" onClick={() => onJumpSeat(s, "board")}>
                        {agentName(s)}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* TAB 3: ACTIONS (Grouped: Under Construction / Refused / Completed) */}
      {cardTab === "actions" && (
        <section class="obs-rpg-body actions-tab" aria-label="Agent Recent Actions">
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
                    <small>Blocked by rules or insufficient resources</small>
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
                    <small>Executed by policies &amp; manual turns</small>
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
        </section>
      )}

      {/* TAB 4: POLICIES (Existing 9.3/10 Tabbed Policies + Single-Policy 3D Circuit) */}
      {cardTab === "policies" && (
        <div class="obs-rpg-body policies-tab">
          {selectedPolicy && (
            <PolicyCircuitCard
              policy={selectedPolicy}
              onJumpSeat={onJumpSeat}
              onClearPolicy={() => onSelectPolicy(null)}
            />
          )}
          <section class="obs-sec policies-sec">
            <div class="obs-sec-head">
              <h4>District Policies ({visiblePolicies.length}/{agent.policies.length})</h4>
              <span>
                {agent.firingsToday} fired
                {agent.refusalsToday > 0 ? ` · ${agent.refusalsToday} refused` : ""}
              </span>
            </div>
            <div class="obs-pol-tabs" role="tablist" aria-label="Policy filter tabs">
              {POLICY_TABS.map((t) => (
                <button
                  type="button"
                  role="tab"
                  aria-selected={policyTab === t.id}
                  onClick={() => setPolicyTab(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>
            {visiblePolicies.length === 0 ? (
              <p class="obs-muted">No policies in this tab.</p>
            ) : (
              <div class="obs-pol-list-wrap">
                <div class="obs-pol-list">
                  {visiblePolicies.map((p) => {
                    const isSelected = p.id === selectedPolicyId;
                    const cb = policyCircuitBadges(p);
                    const ranToday = p.firedToday > 0;
                    const isActiveGreen = ranToday && p.refusedToday === 0 && !p.paused;
                    const isIdleOnly = !ranToday && p.refusedToday === 0;
                    const isRefusedOnly = !ranToday && p.refusedToday > 0;
                    const showDsl = expandedDslIds.has(p.id);
                    const plainSummary = plainEnglishPolicySummary(p);
                    const rowStateCls = `${ranToday ? " is-ran" : isIdleOnly ? " is-idle" : isRefusedOnly ? " is-refused-only" : ""}`;
                    return (
                      <div
                        key={p.id}
                        class={`obs-pol-row-wrap obs-policy-item st-${p.outcomeToday}${isActiveGreen ? " cs-active" : ""}${isSelected ? " selected" : ""}${p.paused && !ranToday ? " paused" : ""}${rowStateCls}`}
                      >
                        <button
                          type="button"
                          class={`obs-pol-row st-${p.outcomeToday}${isActiveGreen ? " cs-active" : ""}${isSelected ? " selected" : ""}${p.paused && !ranToday ? " paused" : ""}${rowStateCls}`}
                          aria-pressed={isSelected}
                          onClick={() => onSelectPolicy(isSelected ? null : p.id)}
                        >
                          <span class="p-idx">#{p.orderIndex + 1}</span>
                          <div class="p-main">
                            <div class="p-top">
                              <b>{humanizePolicyName(p.name)}</b>
                              {isSelected && <span class="p-sel-pill">Viewing</span>}
                              {p.importRef && (
                                <span class={`p-imp${p.importBroken ? " bad" : ""}`} title={`Imported from ${p.importRef}`}>
                                  import
                                </span>
                              )}
                              <span class="p-io-pills">
                                {cb.inCount > 0 && (
                                  <span
                                    class={`io-tag in${cb.crossIn ? " cross" : ""}`}
                                    title={`Inward signal intake: ${p.inwardSignals.map((s) => `${agentName(s.ownerSeat)}/${s.signalName}`).join(", ")}`}
                                  >
                                    IN
                                  </span>
                                )}
                                {cb.outCount > 0 && (
                                  <span
                                    class={`io-tag out${cb.crossOut ? " cross" : ""}`}
                                    title={`Outward broadcasts: ${p.outwardBroadcasts.map((b) => b.name || b.kind).join(", ")}`}
                                  >
                                    OUT
                                  </span>
                                )}
                                {cb.actCount > 0 && (
                                  <span
                                    class={`io-tag act${cb.crossAct ? " cross" : ""}`}
                                    title={`Actions: ${cleanPolicyActions(p.actions).map((a) => a.summary).join("; ")}`}
                                  >
                                    ACT
                                  </span>
                                )}
                              </span>
                            </div>
                            <span class="obs-pol-plain">{plainSummary}</span>
                          </div>
                          <div class="p-badges">
                            {p.firedToday > 0 && (
                              <span class="b-fire" title={`Executed ${p.firedToday} time(s) on Day ${frame.day}`}>
                                Ran ×{p.firedToday} today
                              </span>
                            )}
                            {p.firedToday === 0 && p.refusedToday === 0 && (
                              <span class="b-idle" title={p.paused ? "Policy paused — did not run today" : "Condition not triggered on this day"}>
                                {p.paused ? "Paused" : "Idle today"}
                              </span>
                            )}
                            {p.loopPassesToday > 1 && <span class="b-loop">↻{p.loopPassesToday}</span>}
                            {p.refusedToday > 0 && <span class="b-ref" title={`Refused ${p.refusedToday} time(s) on Day ${frame.day}`}>!{p.refusedToday} refused</span>}
                          </div>
                        </button>
                        <div class="obs-pol-code-bar">
                          <button
                            type="button"
                            class="obs-pol-dsl-toggle"
                            aria-expanded={showDsl}
                            onClick={(e) => toggleDslCode(p.id, e)}
                          >
                            {showDsl ? "Hide policy code" : "View policy code"}
                          </button>
                        </div>
                        {showDsl && (
                          <div class="obs-pol-code-panel">
                            <div class="obs-pol-dsl-box">
                              {p.whenText && <div><b>when:</b> {p.whenText}</div>}
                              {p.doText && <div><b>do:</b> {p.doText}</div>}
                              {p.elseText && <div><b>else:</b> {p.elseText}</div>}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                {visiblePolicies.length > 5 && <div class="obs-pol-fade" aria-hidden="true" />}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 5: SIGNALS & ASSETS (Live Signals + Building Mix + 9-Good Stockpile) */}
      {cardTab === "signals" && (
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
                <span class={`obs-good-chip${g.qty === 0 ? " zero" : ""}`}>
                  <i style={`background:${g.color}`} />
                  <span>{g.good}</span>
                  <b>{formatCompact(g.qty)}</b>
                </span>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* TAB 6: TRACE (UK AISI Inspect-View Per-Agent Wake & Policy Forensics — C6-LR-1) */}
      {cardTab === "trace" && (
        <section class="obs-rpg-body trace-tab" aria-label="Agent Wake Forensics Trace">
          <AgentWakeTracePanel
            seat={agent.seat}
            day={frame.day}
            runBase={runBase}
            totalDays={frame.totalDays}
            privateMode={privateMode}
            onJumpDay={onJumpDay}
          />
        </section>
      )}
    </div>
  );
}

interface ProjectedOverlayStore {
  labels: ProjectedLabel[];
  bubbles: SpeechBubbleAnchor[];
  arcCallout: ProjectedOverlayArcCallout | null;
  listeners: Set<() => void>;
}

function createProjectedOverlayStore(): ProjectedOverlayStore {
  return { labels: [], bubbles: [], arcCallout: null, listeners: new Set() };
}

function notifyProjectedOverlayStore(store: ProjectedOverlayStore) {
  for (const fn of store.listeners) fn();
}

function ProjectedOverlaysHost(props: {
  store: ProjectedOverlayStore;
  showLabels: boolean;
  showSpeechBubbles: boolean;
  cinema: boolean;
  infoOpen: boolean;
  effectiveAfterlifeDay: number | null;
  vw: number;
  vh: number;
  hudSafeOpts: {
    hasLegend: boolean;
    hasInspector: boolean;
    hasModal: boolean;
    leftRailWidth: number;
    hasSideDrawer: boolean;
    splitDividerX: number | undefined;
    legendWidth: number;
    legendHeight: number;
  };
  policyCountBySeat: Map<string, number>;
  frame: ResearchDayFrame | null;
  levelPreviewOverride?: number | null;
  onJumpToSeat: (seat: string, tab?: CharacterCardTab, focusMsgId?: string | null) => void;
  onDismissArcCallout?: () => void;
}) {
  const {
    store,
    showLabels,
    showSpeechBubbles,
    cinema,
    infoOpen,
    effectiveAfterlifeDay,
    vw,
    vh,
    hudSafeOpts,
    policyCountBySeat,
    frame,
    levelPreviewOverride = null,
    onJumpToSeat,
    onDismissArcCallout,
  } = props;
  const [, setVersion] = useState(0);

  useEffect(() => {
    const bump = () => setVersion((v) => (v + 1) & 0x7fffffff);
    store.listeners.add(bump);
    return () => {
      store.listeners.delete(bump);
    };
  }, [store]);

  const [focusedLabelId, setFocusedLabelId] = useState<string | null>(null);
  const [hoveredLabelId, setHoveredLabelId] = useState<string | null>(null);
  const labels = store.labels;
  const bubbles = store.bubbles;
  const arcCallout = !cinema && !hudSafeOpts.hasModal ? store.arcCallout : null;

  const visibleBubbles =
    showSpeechBubbles && !cinema && !infoOpen && effectiveAfterlifeDay == null && bubbles.length > 0
      ? filterSpeechBubbles(bubbles, vw, vh, hudSafeOpts)
      : [];
  const activeBubbleSeats = visibleBubbles.length > 0 ? new Set(visibleBubbles.map((b) => b.seat)) : null;

  const identityMap = useMemo(() => (frame ? buildAgentIdentityMap(frame.agents) : new Map()), [frame]);

  // Greedy priority-sorted 2D bounding-box de-overlap culling so district nameplates NEVER pile on top of each other (especially on Skyline horizon views!).
  const visibleLabels = (() => {
    if (!showLabels || cinema || labels.length === 0) return [] as ProjectedLabel[];
    const candidates: Array<{ l: ProjectedLabel; prio: number; w: number; h: number }> = [];
    for (const l of labels) {
      if (!isLabelInHudSafeZone(l, vw, vh, hudSafeOpts)) continue;
      const isAgent = l.kind === "agent";
      if (isAgent && (effectiveAfterlifeDay != null || (activeBubbleSeats !== null && activeBubbleSeats.has(l.id)))) {
        continue;
      }
      const ident = isAgent ? identityMap.get(l.id) : undefined;
      const mainLen = (ident?.nickname ?? l.text).length;
      const seatLen = isAgent ? l.text.length : 0;
      const polW = isAgent && l.policyCount && l.policyCount > 0 ? 44 : 0;
      const w = Math.min(224, Math.max(92, (mainLen + seatLen) * 6.8 + polW + 32));
      const h = 26;
      const isPinned = Boolean(l.selected || focusedLabelId === l.id || hoveredLabelId === l.id);
      const prio =
        (isPinned ? 100_000 : 0) +
        (!isAgent ? 50_000 : 0) +
        (l.awake ? 2_000 : 0) +
        (l.policyCount ?? 0) * 10 +
        l.y * 0.25;
      candidates.push({ l, prio, w, h });
    }
    candidates.sort((a, b) => b.prio - a.prio);

    // Reserve active speech bubble screen rects so nameplates never collide with overhead bubbles either!
    const occupied: Array<{ x1: number; y1: number; x2: number; y2: number }> = visibleBubbles.map((b) => ({
      x1: b.x - 115,
      y1: b.y - 68,
      x2: b.x + 115,
      y2: b.y + 4,
    }));
    const padX = 5;
    const padY = 4;
    const isMaxShowcase = Boolean(frame?.sourceId?.startsWith("synthetic:max-"));
    const maxUnpinnedAgents = isMaxShowcase ? 6 : 999;
    let unpinnedAgentCount = 0;
    const accepted: ProjectedLabel[] = [];
    for (const c of candidates) {
      const isPinned = c.prio >= 100_000;
      if (c.l.kind === "agent" && !isPinned && unpinnedAgentCount >= maxUnpinnedAgents) continue;
      const rect = {
        x1: c.l.x - c.w * 0.5 - padX,
        y1: c.l.y - c.h - padY,
        x2: c.l.x + c.w * 0.5 + padX,
        y2: c.l.y + padY,
      };
      const overlaps = occupied.some(
        (o) => rect.x1 < o.x2 && rect.x2 > o.x1 && rect.y1 < o.y2 && rect.y2 > o.y1,
      );
      if (overlaps && !isPinned) continue;
      occupied.push(rect);
      accepted.push(c.l);
      if (c.l.kind === "agent" && !isPinned) unpinnedAgentCount++;
    }
    return accepted;
  })();

  const isShowcaseCity = Boolean(frame?.sourceId?.startsWith("synthetic:max-"));
  const agentBySeat = useMemo(() => {
    const m = new Map<string, AgentDistrictData>();
    if (frame) {
      for (const a of frame.agents) m.set(a.seat, a);
    }
    return m;
  }, [frame]);

  return (
    <>
      {visibleLabels.length > 0 && (
        <div class="obs-labels-layer" aria-label="District Nameplates">
          {visibleLabels.map((l) => {
            const isAgent = l.kind === "agent";
            const ag = isAgent ? agentBySeat.get(l.id) : undefined;
            const ident = isAgent ? identityMap.get(l.id) : undefined;
            const seatTag = isAgent ? l.text : null;
            const guildGlyph = ag ? guildRoleGlyph(ag.specialization) : null;
            const labelText =
              l.kind === "castle" && levelPreviewOverride != null
                ? (/\bL\d+\b/i.test(l.text) ? l.text.replace(/\bL\d+\b/i, `L${levelPreviewOverride}`) : `${l.text} L${levelPreviewOverride}`)
                : l.text;
            const hoverTitle = isAgent
              ? `${l.text} (${ident?.nickname ?? l.text})${ag ? ` · ${ag.specialization}` : ""} · ${l.awake ? "Awake (reasoning)" : "Asleep (automated policies)"}${l.policyCount ? ` · ${l.policyCount} compiled policies` : ""} — click to inspect`
              : `${labelText}${l.subtext ? ` · ${l.subtext}` : ""}`;
            const muteShowcase = isShowcaseCity && isAgent && !l.selected && hoveredLabelId !== l.id && focusedLabelId !== l.id;
            return (
              <button
                key={l.id}
                type="button"
                class={`obs-nameplate kind-${l.kind}${l.selected ? " selected" : ""}${l.awake === false ? " asleep" : ""}${muteShowcase ? " is-showcase-muted" : ""}`}
                style={`transform:translate3d(${l.x.toFixed(1)}px,${l.y.toFixed(1)}px,0) translate(-50%,-100%)`}
                onClick={() => { if (isAgent) onJumpToSeat(l.id); }}
                onFocus={() => { if (isAgent) setFocusedLabelId(l.id); }}
                onBlur={() => { if (isAgent) setFocusedLabelId((cur) => (cur === l.id ? null : cur)); }}
                onMouseEnter={() => { if (isAgent) setHoveredLabelId(l.id); }}
                onMouseLeave={() => { if (isAgent) setHoveredLabelId((cur) => (cur === l.id ? null : cur)); }}
                disabled={!isAgent}
                title={hoverTitle}
                aria-label={hoverTitle}
              >
                <i class="np-bar" style={`background:${ident?.baseHex ?? l.colorCss}`} />
                {guildGlyph && <span class="np-guild" aria-hidden="true">{guildGlyph}</span>}
                <span class="np-text">{ident?.nickname ?? labelText}</span>
                {seatTag && <span class="np-seat">{seatTag}</span>}
                {isAgent && (
                  <i
                    class={`np-state-dot${l.awake ? " awake" : " asleep"}`}
                    aria-hidden="true"
                  />
                )}
                {isAgent && l.policyCount !== undefined && l.policyCount > 0 && (
                  <span class="np-pol">{l.policyCount} pol</span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {visibleBubbles.length > 0 && (
        <SpeechBubblesLayer
          visibleBubbles={visibleBubbles}
          policyCountBySeat={policyCountBySeat}
          agentBySeat={agentBySeat}
          identityMap={identityMap}
          onClickBubble={(bubble) => {
            const msgId = findMessageIdForBubble(frame, bubble);
            onJumpToSeat(bubble.seat, bubble.kind === "post" ? "board" : "talk", msgId);
          }}
        />
      )}

      {arcCallout && (() => {
        const { arc, sx, sy, pinned } = arcCallout;
        const swatchHex = `#${arc.colorHex.toString(16).padStart(6, "0")}`;
        const fromIdent = identityMap.get(arc.fromSeat);
        const toIdent = identityMap.get(arc.toSeat);
        const fromLabel = fromIdent ? `${fromIdent.nickname} (${arc.fromName})` : arc.fromName;
        const toLabel = toIdent ? `${toIdent.nickname} (${arc.toName})` : arc.toName;
        const fromShort = fromIdent?.nickname ?? arc.fromName;
        const toShort = toIdent?.nickname ?? arc.toName;
        const kindBadge = arc.broken
          ? "BROKEN"
          : arc.kind === "trade"
            ? "TRADE"
            : arc.kind === "policies"
              ? "POLICY"
              : "SIGNAL";
        const jumpTab: CharacterCardTab =
          arc.kind === "policies" ? "policies" : arc.kind === "signals" ? "signals" : "talk";
        const canFocusFrom = arc.fromSeat !== "castle" && arc.fromSeat !== "harbor";
        const canFocusTo = arc.toSeat !== "castle" && arc.toSeat !== "harbor";
        return (
          <div
            class={`obs-arc-callout${pinned ? " is-pinned" : ""}${arc.broken ? " is-broken" : ""}`}
            style={`left:${sx}px;top:${sy}px;--arc-accent:${swatchHex}`}
            role={pinned ? "dialog" : "status"}
            aria-label={`${fromLabel} to ${toLabel}: ${arc.summary}`}
          >
            <div class="oac-head">
              <i class="oac-dot" style={`background:${swatchHex}`} aria-hidden="true" />
              <span class="oac-route" title={`${fromLabel} → ${toLabel}`}>
                <b>{fromShort}</b>
                <span class="oac-arrow" aria-hidden="true">→</span>
                <b>{toShort}</b>
              </span>
              <span class={`oac-badge kind-${arc.broken ? "broken" : arc.kind}`}>{kindBadge}</span>
              {pinned && (
                <button
                  type="button"
                  class="oac-close"
                  onClick={() => onDismissArcCallout?.()}
                  aria-label="Dismiss corridor readout"
                  title="Dismiss (Esc)"
                >
                  ×
                </button>
              )}
            </div>
            <div class="oac-summary">{arc.summary}</div>
            {pinned ? (
              <div class="oac-actions">
                {canFocusFrom && (
                  <button
                    type="button"
                    class="oac-action-btn"
                    onClick={() => {
                      onDismissArcCallout?.();
                      onJumpToSeat(arc.fromSeat, jumpTab);
                    }}
                  >
                    Inspect {fromShort}
                  </button>
                )}
                {canFocusTo && (
                  <button
                    type="button"
                    class="oac-action-btn"
                    onClick={() => {
                      onDismissArcCallout?.();
                      onJumpToSeat(arc.toSeat, jumpTab);
                    }}
                  >
                    Inspect {toShort}
                  </button>
                )}
              </div>
            ) : (
              <div class="oac-hint">Click arc to pin &amp; inspect</div>
            )}
          </div>
        );
      })()}
    </>
  );
}

export function PrototypeApp() {
  const initMetaRef = useRef<ReturnType<typeof initialPanelAndEraFromSearch> | null>(null);
  if (!initMetaRef.current) initMetaRef.current = initialPanelAndEraFromSearch(location.search);
  const [state, setState] = useState<ObservatoryState>(() => initialObservatoryStateFromSearch(location.search));
  const [runs, setRuns] = useState<RunOption[]>([]);
  const [frame, setFrame] = useState<ResearchDayFrame | null>(null);
  const [loading, setLoading] = useState(true);
  const overlayStoreRef = useRef<ProjectedOverlayStore | null>(null);
  if (!overlayStoreRef.current) overlayStoreRef.current = createProjectedOverlayStore();
  const [telemetry, setTelemetry] = useState<ObservatoryTelemetry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogRetryNonce, setCatalogRetryNonce] = useState(0);
  const [loadError, setLoadError] = useState<{ runId: string; day: number; message: string } | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [searchFocused, setSearchFocused] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [scoresOpen, setScoresOpen] = useState(() => initMetaRef.current?.panel === "economy");
  const [archiveOpen, setArchiveOpen] = useState(() => initMetaRef.current?.panel === "archive");
  const [findingsOpen, setFindingsOpen] = useState(() => initMetaRef.current?.panel === "findings");
  const [mapKeyOpen, setMapKeyOpen] = useState(true);
  const [tourIdx, setTourIdx] = useState(-1);
  const [cinemaToastFaded, setCinemaToastFaded] = useState(false);
  const [scoresTab, setScoresTab] = useState<ObservatoryModalTab>("overview");
  const [railMenu, setRailMenu] = useState<"none" | "lenses" | "studio">("none");
  const [hubSection, setHubSection] = useState<HubSection | null>(null);
  const [hubOpenChats, setHubOpenChats] = useState(false);
  const [productionOpen, setProductionOpen] = useState(
    () => Boolean(initMetaRef.current?.productionOpen || initMetaRef.current?.rivalParam),
  );
  const [selectedRivalId, setSelectedRivalId] = useState<string | null>(() => {
    const r = initMetaRef.current?.rivalParam;
    if (!r) return null;
    if (r === RIVAL_ALL_LABS_ID || r.toLowerCase() === "top3") return RIVAL_ALL_LABS_ID;
    return null;
  });
  const pendingUrlRivalRef = useRef<string | null>(initMetaRef.current?.rivalParam ?? null);
  const rivalOptionsRef = useRef<RivalComparisonRun[]>([]);
  const [rivalAct1BySource, setRivalAct1BySource] = useState<Record<string, readonly { day: number; score: number }[]>>({});
  const [rivalLoading, setRivalLoading] = useState(false);
  const [storyActive, setStoryActive] = useState(false);
  const [storyBeatIdx, setStoryBeatIdx] = useState(0);
  const [storyAuto, setStoryAuto] = useState(true);
  const [blueprintStudioOpen, setBlueprintStudioOpen] = useState(false);
  const [blueprintStudioInitialId, setBlueprintStudioInitialId] = useState<string | null>(null);
  const [runStudioOpen, setRunStudioOpen] = useState(false);
  const [dockExpanded, setDockExpanded] = useState(false);
  const [followAgentCam, setFollowAgentCam] = useState(false);
  const [runnerCaps, setRunnerCaps] = useState<RunnerCapabilities>(STATIC_FALLBACK_CAPABILITIES);
  const [runnerJobs, setRunnerJobs] = useState<RunnerJobInfo[]>([]);
  const [followingLive, setFollowingLive] = useState(true);
  const [liveOverride, setLiveOverride] = useState<{
    sourceId: string;
    committedDays: number;
    targetDays: number;
    live: boolean;
  } | null>(null);
  const pendingAutoWatchRunIdRef = useRef<string | null>(null);
  const pendingAfterlifeRunRef = useRef<string | null>(null);
  const followingLiveRef = useRef(followingLive);
  followingLiveRef.current = followingLive;
  const [shareOpen, setShareOpen] = useState(false);
  const [craftOpen, setCraftOpen] = useState(false);
  const prevCityTierRef = useRef<{ sourceId: string; tier: number } | null>(null);
  const [brassToast, setBrassToast] = useState<{
    key: number;
    eyebrow: string;
    title: string;
    detail?: string;
    accentHex?: string;
  } | null>(null);
  const brassToastTimerRef = useRef<number | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const [summaryCopied, setSummaryCopied] = useState(false);
  const [bibtexCopied, setBibtexCopied] = useState(false);
  const [sharePrOpen, setSharePrOpen] = useState(false);
  const [studioCardBusy, setStudioCardBusy] = useState(false);
  const [skylineActive, setSkylineActive] = useState<boolean>(() => Boolean(initMetaRef.current?.skylineZoom));
  const [activeCameraPreset, setActiveCameraPreset] = useState<ShowcaseCameraPreset | null>(null);
  const [tourMenuOpen, setTourMenuOpen] = useState(false);
  const [welcomeVisible, setWelcomeVisible] = useState<boolean>(() => !shouldSuppressWelcomePill(location.search));
  const welcomeTourTimersRef = useRef<number[]>([]);
  const [cacheResetTick, setCacheResetTick] = useState(0);
  const [theme, setTheme] = useState<"dark" | "light">(() => {
    try {
      const saved = window.localStorage.getItem("eridu.theme");
      if (saved === "light" || saved === "dark") return saved;
    } catch {
      // ignore storage errors
    }
    return "dark";
  });
  const toggleTheme = useCallback(() => {
    setTheme((t) => {
      const next = t === "dark" ? "light" : "dark";
      try {
        window.localStorage.setItem("eridu.theme", next);
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  const [leftDrawer, setLeftDrawer] = useState<"none" | "agents" | "board">("none");
  const [characterInitialTab, setCharacterInitialTab] = useState<CharacterCardTab>("policies");
  const [focusMessageId, setFocusMessageId] = useState<string | null>(null);
  const [timeline, setTimeline] = useState<TimelineDayPoint[]>([]);
  const [afterlifeLoad, setAfterlifeLoad] = useState<AfterlifeLoadState>({ status: "idle", series: null });
  const [afterlifeRetryNonce, setAfterlifeRetryNonce] = useState(0);
  const [sharedAfterlifeByRun, setSharedAfterlifeByRun] = useState<Record<string, AfterlifeSeries>>({});
  const [failedAfterlifeByRun, setFailedAfterlifeByRun] = useState<Record<string, UnavailableContinuationInfo>>({});
  const afterlifeSeries = afterlifeLoad.status === "ok" ? afterlifeLoad.series : null;
  const [afterlifeDay, setAfterlifeDay] = useState<number | null>(() => initMetaRef.current?.machineDay ?? null);
  const [clampedNotice, setClampedNotice] = useState<string | null>(null);
  const [corpusNotice, setCorpusNotice] = useState<string | null>(null);
  const [endOfRun, setEndOfRun] = useState(false);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const isScrubbingRef = useRef(false);
  isScrubbingRef.current = isScrubbing;
  const lastAct1AdvanceTsRef = useRef(0);
  const afterlifeSeriesRef = useRef<AfterlifeSeries | null>(afterlifeSeries);
  afterlifeSeriesRef.current = afterlifeSeries;
  const afterlifeLoadStatusRef = useRef<AfterlifeLoadState["status"]>(afterlifeLoad.status);
  afterlifeLoadStatusRef.current = afterlifeLoad.status;
  const [selectedCartSnap, setSelectedCartSnap] = useState<{ cart: CartTrip; dayCaptured: number } | null>(null);
  const [viewport, setViewport] = useState<{ w: number; h: number }>(() => ({
    w: typeof window !== "undefined" ? window.innerWidth : 1440,
    h: typeof window !== "undefined" ? window.innerHeight : 900,
  }));
  const shellRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const prevSourceRef = useRef<string>(state.sourceId);
  const afterlifeDayRef = useRef<number | null>(afterlifeDay);
  afterlifeDayRef.current = afterlifeDay;

  // Dynamic ResizeObserver measuring real bottom dock & top nav heights -> --dock-h & --topnav-bottom so ZERO overlap can ever occur!
  useEffect(() => {
    const dock = dockRef.current;
    const shell = shellRef.current;
    if (!shell) return;
    const sync = () => {
      if (dock) {
        const h = Math.ceil(dock.getBoundingClientRect().height);
        if (h > 0) shell.style.setProperty("--dock-h", `${h}px`);
      }
      const topNav = shell.querySelector<HTMLElement>(".rf-topnav");
      if (topNav) {
        const rect = topNav.getBoundingClientRect();
        if (rect.height > 0) shell.style.setProperty("--topnav-bottom", `${Math.ceil(rect.bottom) + 10}px`);
      } else {
        shell.style.setProperty("--topnav-bottom", "14px");
      }
    };
    sync();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(sync);
    if (dock) ro.observe(dock);
    const topNav = shell.querySelector<HTMLElement>(".rf-topnav");
    if (topNav) ro.observe(topNav);
    const mo = typeof MutationObserver !== "undefined" ? new MutationObserver(sync) : null;
    if (mo) mo.observe(shell, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    return () => {
      ro.disconnect();
      mo?.disconnect();
    };
  }, [state.cinema, afterlifeDay, frame?.sourceId, hubSection, viewport.w, viewport.h]);

  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Auto-fade Clean HUD whisper toast cleanly after 2.0s so creator captures are 100% spotless
  useEffect(() => {
    if (!state.cinema) {
      setCinemaToastFaded(false);
      return undefined;
    }
    setCinemaToastFaded(false);
    const t = window.setTimeout(() => setCinemaToastFaded(true), 2000);
    return () => window.clearTimeout(t);
  }, [state.cinema]);

  const openEconomyModal = useCallback((tab: ObservatoryModalTab = "overview") => {
    setScoresTab(tab);
    setScoresOpen(true);
    setArchiveOpen(false);
    setFindingsOpen(false);
    setInfoOpen(false);
    setBlueprintStudioOpen(false);
    setShareOpen(false);
    setCraftOpen(false);
    setHubSection(null);
    setRailMenu("none");
  }, []);

  const openArchiveModal = useCallback(() => {
    setArchiveOpen(true);
    setScoresOpen(false);
    setFindingsOpen(false);
    setInfoOpen(false);
    setBlueprintStudioOpen(false);
    setShareOpen(false);
    setCraftOpen(false);
    setHubSection(null);
    setRailMenu("none");
  }, []);

  const openFindingsModal = useCallback(() => {
    setFindingsOpen(true);
    setArchiveOpen(false);
    setScoresOpen(false);
    setInfoOpen(false);
    setBlueprintStudioOpen(false);
    setShareOpen(false);
    setCraftOpen(false);
    setHubSection(null);
    setRailMenu("none");
  }, []);

  const openBlueprintStudio = useCallback((blueprintId?: string | null) => {
    setBlueprintStudioInitialId(blueprintId ?? null);
    setBlueprintStudioOpen(true);
    setRunStudioOpen(false);
    setFindingsOpen(false);
    setArchiveOpen(false);
    setScoresOpen(false);
    setInfoOpen(false);
    setShareOpen(false);
    setCraftOpen(false);
    setHubSection(null);
    setRailMenu("none");
  }, []);

  const openNewRunStudio = useCallback(() => {
    setRunStudioOpen(true);
    setFindingsOpen(false);
    setArchiveOpen(false);
    setScoresOpen(false);
    setInfoOpen(false);
    setBlueprintStudioOpen(false);
    setShareOpen(false);
    setCraftOpen(false);
    setHubSection(null);
    setRailMenu("none");
  }, []);

  const toggleHubSection = useCallback((section: HubSection, openChats = false) => {
    setRailMenu("none");
    setFindingsOpen(false);
    setScoresOpen(false);
    setArchiveOpen(false);
    setInfoOpen(false);
    setBlueprintStudioOpen(false);
    setShareOpen(false);
    setCraftOpen(false);
    setLeftDrawer("none");
    setHubOpenChats(openChats);
    setHubSection((cur) => {
      if (section === "citizens") return cur === "citizens" || cur === "board" ? null : "citizens";
      if (section === "messages") {
        return cur === "messages" || cur === "policies" || cur === "trade" ? null : "messages";
      }
      return cur === section ? null : section;
    });
  }, []);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<MountedObservatoryScene | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const runsRef = useRef(runs);
  runsRef.current = runs;
  const frameRef = useRef(frame);
  frameRef.current = frame;
  const loadErrorRef = useRef(loadError);
  loadErrorRef.current = loadError;
  const loadingRef = useRef(loading);
  loadingRef.current = loading;

  const loadSeqRef = useRef(0);

  const patchState = useCallback((patch: Partial<ObservatoryState>) => {
    setState((prev) => {
      const next = { ...prev, ...patch };
      if (patch.selectedSeat !== undefined && patch.selectedSeat !== prev.selectedSeat && patch.selectedPolicyId === undefined) {
        next.selectedPolicyId = null;
      }
      if (patch.selectedSeat !== undefined && patch.selectedSeat !== null) {
        if (patch.selectedCartId === undefined) next.selectedCartId = null;
        if (patch.selectedBuilding === undefined) next.selectedBuilding = null;
      }
      if (patch.selectedCartId !== undefined && patch.selectedCartId !== null) {
        if (patch.selectedSeat === undefined) {
          next.selectedSeat = null;
          next.selectedPolicyId = null;
        }
        if (patch.selectedBuilding === undefined) next.selectedBuilding = null;
      }
      if (patch.selectedBuilding !== undefined && patch.selectedBuilding !== null) {
        if (patch.selectedCartId === undefined) next.selectedCartId = null;
        if (patch.selectedSeat === undefined) {
          next.selectedSeat = null;
          next.selectedPolicyId = null;
        }
      }
      for (const k of Object.keys(next) as Array<keyof ObservatoryState>) {
        if (next[k] !== prev[k]) return next;
      }
      return prev;
    });
  }, []);

  // Load available real runs + Synthetic N=100 / N=37 benchmarks (persistent catalogError stays independent of direct-run frame loads!)
  useEffect(() => {
    let alive = true;
    listAvailableRuns()
      .then((list) => {
        if (!alive) return;
        setRuns(list);
        setCatalogError(null);
        const resolved = resolveInitialSource(list, stateRef.current.sourceId);
        const searchHasDay = new URLSearchParams(location.search).has("day");
        if (resolved.corpusOnlyRunName) {
          setLoadError(null);
          setAfterlifeDay(null);
          setCorpusNotice(
            `Recorded 3D replay requires local runs/${resolved.corpusOnlyRunName}/ — showing benchmark metrics from tracked corpus`,
          );
        }
        setState((prev) => ({
          ...prev,
          sourceId: resolved.sourceId,
          day: resolved.corpusOnlyRunName ? resolved.defaultDay : (searchHasDay ? prev.day : resolved.defaultDay),
        }));
      })
      .catch((err) => {
        if (!alive) return;
        const msg = err instanceof Error ? err.message : String(err);
        setCatalogError(`Could not load simulation catalog: ${msg}`);
        if (stateRef.current.sourceId === "auto") {
          setError(`Could not list runs: ${msg}`);
        }
      });
    return () => { alive = false; };
  }, [catalogRetryNonce]);

  // Load current day's real ResearchDayFrame whenever sourceId, day, or retryNonce changes (ZERO silent synthetic swap!)
  // Monotonic `loadSeqRef` + exact `(requestedSource, requestedDay)` check prevents Preact's async effect-cleanup microtask
  // from EVER reverting `state.day` back to a stale day (which caused infinite 4<->5 / 99<->100 scrub ping-pong freezes!).
  useEffect(() => {
    const requestedSource = state.sourceId;
    const requestedDay = state.day;
    if (!requestedSource || requestedSource === "auto") return;
    let alive = true;
    const reqSeq = ++loadSeqRef.current;
    const ac = new AbortController();
    setLoading(true);
    setLoadError(null);
    loadResearchDay(requestedSource, requestedDay, ac.signal)
      .then((f) => {
        if (
          !alive ||
          ac.signal.aborted ||
          reqSeq !== loadSeqRef.current ||
          stateRef.current.sourceId !== requestedSource ||
          stateRef.current.day !== requestedDay
        ) {
          return;
        }
        setFrame(f);
        setLoading(false);
        setError(null);
        setLoadError(null);
        sceneRef.current?.setFrame(f);
        // Pause autoplay cleanly when events HTTP failed so Day 100 Act I stays locked showing POLICY RUNS (TODAY) = "—" + Retry!
        if (f.eventsUnavailable) {
          setState((prev) =>
            prev.day === f.day && !prev.playing
              ? prev
              : { ...prev, day: f.day, playing: false },
          );
        } else if (f.day !== requestedDay) {
          // Only update state.day if the loader genuinely clamped an out-of-range requestedDay (NEVER bounce against a newer scrub!)
          setState((prev) => (prev.day === requestedDay && prev.day !== f.day ? { ...prev, day: f.day } : prev));
        }
      })
      .catch((err) => {
        if (
          !alive ||
          ac.signal.aborted ||
          (err && typeof err === "object" && "name" in err && (err as { name?: string }).name === "AbortError") ||
          reqSeq !== loadSeqRef.current ||
          stateRef.current.sourceId !== requestedSource ||
          stateRef.current.day !== requestedDay
        ) {
          return;
        }
        setLoading(false);
        setFrame(null);
        setState((prev) => (prev.playing ? { ...prev, playing: false } : prev));
        if (err instanceof RunLoadError) {
          setLoadError({ runId: err.runId, day: err.day, message: err.message });
        } else {
          setLoadError({
            runId: requestedSource,
            day: requestedDay,
            message: err instanceof Error ? err.message : String(err),
          });
        }
      });
    return () => {
      alive = false;
      ac.abort();
    };
  }, [state.sourceId, state.day, retryNonce]);

  // Mount Three.js Research Observatory scene once
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let handle: MountedObservatoryScene | null = null;
    try {
      const sceneCallbacks: ObservatoryCallbacks & {
        onSelectBuilding?: (b: SelectedBuilding | null) => void;
        onBubbles?: (nextBubbles: SpeechBubbleAnchor[]) => void;
      } = {
        onTelemetry: (t) => {
          setTelemetry((prev) => {
            if (
              prev &&
              prev.detectedZoom === t.detectedZoom &&
              prev.instances === t.instances &&
              prev.activeCarts === t.activeCarts &&
              prev.giftRiderCount === t.giftRiderCount &&
              prev.signalsEdgesTotal === t.signalsEdgesTotal &&
              prev.signalsEdgesDrawn === t.signalsEdgesDrawn &&
              prev.agentCount === t.agentCount &&
              prev.atlasesLoaded === t.atlasesLoaded
            ) {
              return prev;
            }
            return t;
          });
        },
        onLabels: (nextLabels) => {
          const store = overlayStoreRef.current;
          if (!store) return;
          store.labels = nextLabels;
          notifyProjectedOverlayStore(store);
        },
        onBubbles: (nextBubbles) => {
          const store = overlayStoreRef.current;
          if (!store) return;
          store.bubbles = nextBubbles;
          notifyProjectedOverlayStore(store);
        },
        onOverlayArcCallout: (nextCallout) => {
          const store = overlayStoreRef.current;
          if (!store) return;
          store.arcCallout = nextCallout;
          notifyProjectedOverlayStore(store);
        },
        onSelectSeat: (seat) => {
          if (seat) setCharacterInitialTab(stateRef.current.view === "policies" ? "policies" : "talk");
          patchState({ selectedSeat: seat, selectedCartId: null, selectedBuilding: null });
        },
        onSelectCart: (cartId) => patchState({ selectedCartId: cartId, selectedSeat: null, selectedPolicyId: null, selectedBuilding: null }),
        onSelectBuilding: (building) => patchState({ selectedBuilding: building, selectedCartId: null, selectedSeat: null, selectedPolicyId: null }),
        onStatePatch: (patch) => patchState(patch),
        getRuns: () => runsRef.current,
      };
      handle = mountObservatoryScene(canvas, stateRef.current, sceneCallbacks);
      sceneRef.current = handle;
      if (frameRef.current) handle.setFrame(frameRef.current);

      const api = window.__ERIDU_PROTO__;
      if (api) {
        const origSetState = api.setState.bind(api);
        api.setState = (patch: Partial<ObservatoryState>) => {
          if (patch.day !== undefined && patch.day <= (frameRef.current?.totalDays ?? 100)) {
            setAfterlifeDay(null);
          }
          origSetState(patch);
          patchState(patch);
        };
        const origSetStyle = api.setArchitecturalStyle?.bind(api);
        api.setArchitecturalStyle = (style: ArchitecturalStyleId) => {
          origSetStyle?.(style);
          patchState({ architecturalStyle: style, crossStyleStack: null });
        };
        const origSetStack = api.setCrossStyleStack?.bind(api);
        api.setCrossStyleStack = (stack: CrossStyleStack | null) => {
          origSetStack?.(stack);
          patchState({ crossStyleStack: stack });
        };
        const origSetRoad = api.setRoadAppearance?.bind(api);
        api.setRoadAppearance = (road: RoadAppearanceId) => {
          origSetRoad?.(road);
          patchState({ roadAppearance: road });
        };
        const origSetLvl = api.setLevelPreviewOverride?.bind(api);
        api.setLevelPreviewOverride = (level: number | null) => {
          origSetLvl?.(level);
          patchState({ levelPreviewOverride: level });
        };
      }
    } catch (err) {
      console.error("[ERIDU WebGL init error]", err);
      (window as unknown as { __ERIDU_WEBGL_ERR__?: string }).__ERIDU_WEBGL_ERR__ =
        err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err);
      setError(`WebGL Observatory could not start: ${err instanceof Error ? err.message : String(err)}`);
    }
    return () => {
      handle?.dispose();
      sceneRef.current = null;
    };
  }, [patchState]);

  // Push ObservatoryState changes to 3D scene
  useEffect(() => {
    sceneRef.current?.updateState(state);
  }, [state]);

  // Pause 3D WebGL render loop while any full-screen modal (Economy, Archive, Findings) is open
  useEffect(() => {
    const sc = sceneRef.current as (MountedObservatoryScene & { setPausedRender?: (paused: boolean) => void }) | null;
    sc?.setPausedRender?.(scoresOpen || archiveOpen || findingsOpen);
    return () => { sc?.setPausedRender?.(false); };
  }, [scoresOpen, archiveOpen, findingsOpen]);

  // Sync canonical shareable URL deep-link (?run=&era=&day=&lens=&panel=&agent=&zoom=&split=)
  const activePanel: ObservatoryPanel = findingsOpen
    ? "findings"
    : scoresOpen
      ? "economy"
      : archiveOpen
        ? "archive"
        : "none";

  const effectiveAfterlifeDay = useMemo(() => {
    if (afterlifeDay == null) return null;
    const total = Math.max(1, frame?.totalDays ?? 100);
    const maxA = afterlifeSeries?.lastDay ?? runs.find((r) => r.id === state.sourceId)?.afterlifeLastDay ?? null;
    if (maxA != null && maxA <= total) return null;
    if (maxA != null && afterlifeDay > maxA) return maxA;
    return afterlifeDay;
  }, [afterlifeDay, afterlifeSeries?.lastDay, runs, state.sourceId, frame?.totalDays]);

  // Clamp out-of-range ?era=machine&day=250 URLs strictly to actual series bounds BEFORE rewriting URL!
  // On status === "error", keep afterlifeDay intact so Retry restores the exact requested day cleanly!
  useEffect(() => {
    if (afterlifeDay == null) return;
    if (afterlifeLoad.status === "error" || afterlifeLoad.status === "loading") return;
    const total = Math.max(1, frame?.totalDays ?? 100);
    const runMatch = runs.find((r) => r.id === state.sourceId);
    if (afterlifeLoad.status === "missing") {
      setAfterlifeDay(null);
      setClampedNotice("No post-agent continuation recorded");
      return;
    }
    const maxA = afterlifeSeries?.lastDay ?? runMatch?.afterlifeLastDay ?? null;
    if (maxA == null) return;
    if (maxA <= total) {
      setAfterlifeDay(null);
      setClampedNotice("No post-agent continuation recorded");
      return;
    }
    if (afterlifeDay > maxA) {
      setAfterlifeDay(maxA);
      const isVerifiedStall = afterlifeSeries
        ? afterlifeSeries.stallVerified === true
        : runMatch?.afterlifeStallVerified === true;
      const isIncomplete = afterlifeSeries
        ? (!afterlifeSeries.stallVerified && (afterlifeSeries.regime === "incomplete" || afterlifeSeries.lastDay < afterlifeSeries.targetDay))
        : (!isVerifiedStall && (runMatch?.afterlifeRegime === "incomplete" || runMatch?.afterlifeRegime === "stalled"));
      setClampedNotice(
        isVerifiedStall
          ? `Clamped to Day ${maxA} — run stalled`
          : isIncomplete
            ? `Incomplete · Last recorded D${maxA}`
            : `Clamped to Day ${maxA} — final recorded day`,
      );
    }
  }, [afterlifeDay, afterlifeLoad.status, afterlifeSeries, runs, state.sourceId, frame?.totalDays]);

  const currentCanonicalUrl = useMemo(() => {
    if (!frame || !state.sourceId || state.sourceId === "auto") return `${location.origin}${location.pathname}${location.search}`;
    const keepProto = new URLSearchParams(location.search).has("prototype");
    const runMatch = runs.find((r) => r.id === state.sourceId);
    const isClassicMax = state.sourceId === CLASSIC_MAXED_CITY_ID || state.sourceId.startsWith("synthetic:max-");
    const citySlug = isClassicMax
      ? "max-eridu"
      : (frame.submission?.slug
        ?? runMatch?.communitySlug
        ?? (state.sourceId.startsWith("cities/") ? state.sourceId.slice("cities/".length).split("/")[0] : null));
    const runSlug = frame.isSynthetic ? frame.sourceId : frame.runName;
    const seatTag = state.selectedSeat ? agentName(state.selectedSeat) : null;
    const rivalParam =
      productionOpen && selectedRivalId
        ? selectedRivalId === RIVAL_ALL_LABS_ID
          ? RIVAL_ALL_LABS_ID
          : (runs.find((r) => r.id === selectedRivalId)?.name ?? null)
        : null;
    const rel = buildDeepLinkUrl(location.pathname, {
      run: runSlug,
      city: citySlug,
      era: effectiveAfterlifeDay != null ? "machine" : "swarm",
      act: effectiveAfterlifeDay != null ? 2 : 1,
      day: effectiveAfterlifeDay ?? frame.day,
      lens: state.view,
      panel: activePanel,
      agent: state.selectedSeat,
      seat: seatTag,
      zoom: skylineActive ? "skyline" : state.zoom,
      split: state.splitCompare,
      road: state.roadAppearance,
      lvl: state.levelPreviewOverride,
      rival: rivalParam,
      prod: productionOpen,
      keepPrototype: keepProto,
    });
    return `${location.origin}${rel}`;
  }, [
    frame?.sourceId,
    frame?.runName,
    frame?.day,
    frame?.isSynthetic,
    frame?.submission?.slug,
    runs,
    state.sourceId,
    state.view,
    state.selectedSeat,
    state.zoom,
    state.splitCompare,
    state.roadAppearance,
    state.levelPreviewOverride,
    skylineActive,
    effectiveAfterlifeDay,
    activePanel,
    productionOpen,
    selectedRivalId,
  ]);

  // Debounce browser history.replaceState (180ms) so fast timeline scrubbing NEVER floods Chromium's history IPC limiter or flickers the URL bar!
  useEffect(() => {
    if (!frame || !state.sourceId || state.sourceId === "auto") return;
    const timer = window.setTimeout(() => {
      try {
        const urlObj = new URL(currentCanonicalUrl);
        const nextRel = `${urlObj.pathname}${urlObj.search}`;
        if (`${location.pathname}${location.search}` !== nextRel) {
          window.history.replaceState(null, "", nextRel);
        }
      } catch { /* ignore history restrictions */ }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [frame, state.sourceId, currentCanonicalUrl]);

  // Scalar catalog values for the active run so background 3.5s `runs` polls NEVER reset timeline loads or playback timers!
  const activeCatalogMatch = useMemo(
    () => runs.find((r) => r.id === state.sourceId) ?? null,
    [runs, state.sourceId],
  );
  const activeCatalogDays = activeCatalogMatch?.days ?? 100;
  const activeCatalogAfterlifeLastDay = activeCatalogMatch?.afterlifeLastDay ?? 0;

  // Lazily load lightweight per-day timeline summary for the full-width sparkline scrubber & Scores screen
  useEffect(() => {
    if (!state.sourceId || state.sourceId === "auto") return;
    let alive = true;
    const totalDays = frame?.totalDays ?? activeCatalogDays;
    loadTimelineSummary(state.sourceId, totalDays)
      .then((pts) => { if (alive) setTimeline(pts); })
      .catch(() => { if (alive) setTimeline([]); });
    return () => { alive = false; };
  }, [state.sourceId, frame?.totalDays, activeCatalogDays]);

  // Reset Act I deadline clock whenever playback starts, speed changes, run changes, or a scrub drag finishes.
  useEffect(() => {
    if (state.playing && !isScrubbing) {
      lastAct1AdvanceTsRef.current = performance.now();
    }
  }, [state.playing, state.speed, state.sourceId, isScrubbing]);

  const inAct2Playback = afterlifeDay != null;

  // Keep `endOfRun` cleanly synced during manual Act II scrubbing without tearing down the Act II interval on every tick.
  useEffect(() => {
    if (afterlifeDay == null || !frame || frame.totalDays <= 1) return;
    const validAfter = isValidAfterlifeSeries(afterlifeSeries) ? afterlifeSeries : null;
    if (!validAfter) return;
    const atEnd = afterlifeDay >= validAfter.lastDay && validAfter.lastDay > frame.totalDays;
    setEndOfRun(atEnd);
    if (atEnd && stateRef.current.playing && !isScrubbingRef.current) {
      setState((prev) => (prev.playing ? { ...prev, playing: false } : prev));
    }
  }, [afterlifeDay, afterlifeSeries, frame?.totalDays]);

  // Authoritative Two-Act playback timer: smoothly advances Act I (1->100) AND valid Act II (101->lastRecordedDay);
  // suspends cleanly during active scrubbing without clobbering `state.playing`, and never depends on `runs` array identity!
  useEffect(() => {
    if (!frame || frame.totalDays <= 1) {
      setEndOfRun(false);
      return;
    }
    const validAfter = isValidAfterlifeSeries(afterlifeSeries) ? afterlifeSeries : null;
    const afterlifeRejected = Boolean(afterlifeSeries && !validAfter) || afterlifeLoad.status === "error";
    const maxAfter = validAfter ? validAfter.lastDay : (afterlifeRejected ? 0 : activeCatalogAfterlifeLastDay);
    const hasAfter = !afterlifeRejected && maxAfter > frame.totalDays;

    if (inAct2Playback) {
      if (afterlifeLoad.status === "error" || (afterlifeLoad.status === "ok" && !validAfter)) {
        setEndOfRun(false);
        if (state.playing) setState((prev) => (prev.playing ? { ...prev, playing: false } : prev));
        return;
      }
      if (afterlifeLoad.status !== "ok" || !validAfter) return;
      if (isScrubbing) return;
      if ((afterlifeDayRef.current ?? 0) >= maxAfter && maxAfter > frame.totalDays) {
        setEndOfRun(true);
        if (state.playing) setState((prev) => (prev.playing ? { ...prev, playing: false } : prev));
        return;
      }
      setEndOfRun(false);
      if (!state.playing) return;
      const { ms, step } = act2PlaybackStepSpec(state.speed);
      const timer = window.setInterval(() => {
        if (isScrubbingRef.current) return;
        setAfterlifeDay((prev) => {
          if (prev == null) return prev;
          const next = Math.min(maxAfter, prev + step);
          if (next >= maxAfter) {
            setEndOfRun(true);
            setState((cur) => (cur.playing ? { ...cur, playing: false } : cur));
          }
          return next;
        });
      }, ms);
      return () => clearInterval(timer);
    }

    // Suspend Act I ticks while the user is actively dragging the timeline scrubber (without mutating `state.playing`!).
    if (isScrubbing) return;

    // Sol #1 (P0 Race Gate): NEVER advance Act I or transition Act I -> Act II while the current day frame is mid-fetch or unsettled!
    if (loading || frame.day !== state.day) return;
    if (frame.eventsUnavailable) {
      if (state.playing) setState((prev) => (prev.playing ? { ...prev, playing: false } : prev));
      return;
    }

    if (state.day < frame.totalDays) {
      setEndOfRun(false);
    } else if (!hasAfter) {
      setEndOfRun(true);
      if (state.playing) setState((prev) => (prev.playing ? { ...prev, playing: false } : prev));
      return;
    } else {
      setEndOfRun(false);
    }
    if (!state.playing) return;

    const { ms, step } = act1PlaybackStepSpec(state.speed, frame.totalDays);
    // Warm the next step (and +2 steps at high speed) in RAM so 4×/8× hit cache in <2ms!
    if (state.day < frame.totalDays) {
      const nextStepDay = Math.min(frame.totalDays, state.day + step);
      prefetchResearchDay(state.sourceId, nextStepDay);
      if (state.speed >= 4 && nextStepDay < frame.totalDays) {
        prefetchResearchDay(state.sourceId, Math.min(frame.totalDays, nextStepDay + step));
      }
    }

    const now = performance.now();
    const elapsed = lastAct1AdvanceTsRef.current > 0 ? Math.max(0, now - lastAct1AdvanceTsRef.current) : 0;
    // Subtract fetch/rebuild latency from the target beat (minimum 40ms paint yield so every frame visibly renders).
    const targetMs = state.day >= frame.totalDays && hasAfter ? Math.min(ms, 450) : ms;
    const delay = Math.max(40, Math.round(targetMs - elapsed));
    const timer = window.setTimeout(() => {
      if (loadingRef.current || isScrubbingRef.current) return;
      const curFrame = frameRef.current;
      if (!curFrame || curFrame.day !== stateRef.current.day) return;
      if (curFrame.eventsUnavailable) {
        setState((cur) => (cur.playing ? { ...cur, playing: false } : cur));
        return;
      }
      lastAct1AdvanceTsRef.current = performance.now();
      const maxDay = curFrame.totalDays;
      if (stateRef.current.day >= maxDay) {
        if (hasAfter) {
          setAfterlifeDay(maxDay + 1);
        } else {
          setEndOfRun(true);
          setState((cur) => (cur.playing ? { ...cur, playing: false } : cur));
        }
        return;
      }
      setState((prev) => ({ ...prev, day: Math.min(maxDay, prev.day + step) }));
    }, delay);
    return () => window.clearTimeout(timer);
  }, [
    state.playing,
    state.speed,
    state.day,
    isScrubbing,
    loading,
    frame?.day,
    frame?.totalDays,
    frame?.eventsUnavailable,
    inAct2Playback,
    afterlifeLoad.status,
    afterlifeSeries?.lastDay,
    activeCatalogAfterlifeLastDay,
    state.sourceId,
  ]);

  // Capture a stable snapshot of the clicked cart so advancing days never mutates the Cart Inspector into another trip
  useEffect(() => {
    if (!state.selectedCartId) {
      setSelectedCartSnap(null);
      return;
    }
    if (!frame) return;
    const live = frame.carts.find((c) => c.id === state.selectedCartId);
    if (live) {
      setSelectedCartSnap({ cart: live, dayCaptured: frame.day });
    }
  }, [state.selectedCartId, frame]);

  // Clear stale cart snapshot and Machine Era day ONLY when switching between distinct runs (preserve initial URL ?era=machine!)
  useEffect(() => {
    const prev = prevSourceRef.current;
    prevSourceRef.current = state.sourceId;
    setSelectedCartSnap(null);
    setEndOfRun(false);
    setTourIdx(-1);
    if (prev !== "auto" && prev !== state.sourceId) {
      setAfterlifeDay(null);
      setAfterlifeLoad({ status: "idle", series: null });
      setClampedNotice(null);
    }
  }, [state.sourceId]);

  // Sync golden-dusk Autonomous Machine Era 3D atmospheric & spatial progression state with scene.ts (strictly gated on isValidAfterlifeSeries + 300d protocol span!)
  useEffect(() => {
    const sc = sceneRef.current as (MountedObservatoryScene & {
      setMachineEraVisual?: (st: MachineEraVisualState) => void;
    }) | null;
    if (!sc?.setMachineEraVisual) return;
    const total = Math.max(1, frame?.totalDays ?? 100);
    const validAfter = isValidAfterlifeSeries(afterlifeSeries) ? afterlifeSeries : null;
    if (afterlifeDay == null || afterlifeDay <= total || !validAfter) {
      sc.setMachineEraVisual({ active: false, progress: 0, regime: "none", gainRatio: 1, scoreMultiplier: 1, peakScoreMultiplier: 1 });
      return;
    }
    // R35 + Sol R3 P0-1: Strictly causal Act II visual state + causal peakScoreMultiplier derived ONLY from observed points `<= afterlifeDay` (zero future lookahead on rewind!).
    const causal = computeCausalAct2VisualState(validAfter, afterlifeDay, total);
    sc.setMachineEraVisual({ active: true, ...causal });
  }, [afterlifeDay, afterlifeSeries, frame?.totalDays]);

  const jumpToSeat = useCallback((seat: string, tab?: CharacterCardTab, msgId?: string | null) => {
    if (tab) setCharacterInitialTab(tab);
    else setCharacterInitialTab(stateRef.current.view === "policies" ? "policies" : "talk");
    setFocusMessageId(msgId ?? null);
    patchState({ selectedSeat: seat, selectedCartId: null, selectedBuilding: null, searchQuery: "" });
    setSearchFocused(false);
    sceneRef.current?.focusSeat(seat);
  }, [patchState]);

  const inspectPolicy = useCallback((seat: string, policyId: string) => {
    setCharacterInitialTab("policies");
    patchState({ selectedSeat: seat, selectedPolicyId: policyId, selectedCartId: null, selectedBuilding: null });
    sceneRef.current?.focusSeat(seat);
  }, [patchState]);

  const triggerZoom = useCallback((zoom: ZoomTier) => {
    setSkylineActive(false);
    setActiveCameraPreset(null);
    patchState({ zoom });
    sceneRef.current?.setCameraPreset(zoom);
  }, [patchState]);

  const triggerSkylineCamera = useCallback(() => {
    setSkylineActive(true);
    setActiveCameraPreset(null);
    const sc = sceneRef.current as (MountedObservatoryScene & { setCameraPreset?: (preset: string) => void }) | null;
    sc?.setCameraPreset?.("skyline");
  }, []);

  // Honor `?zoom=skyline` deep links as soon as the initial 3D frame is mounted.
  const appliedInitialSkylineRef = useRef(false);
  useEffect(() => {
    if (!frame || appliedInitialSkylineRef.current) return;
    if (initMetaRef.current?.skylineZoom) {
      appliedInitialSkylineRef.current = true;
      const t = window.setTimeout(() => triggerSkylineCamera(), 120);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [frame, triggerSkylineCamera]);

  const copySharePermalink = useCallback(() => {
    try {
      void navigator.clipboard?.writeText(currentCanonicalUrl);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  }, [currentCanonicalUrl]);

  const buildStudioCardMeta = useCallback((): StudioCardMeta => {
    const curFrame = frameRef.current;
    const afterDay = afterlifeDayRef.current;
    const isAct2 = afterDay != null;
    const activeDay = afterDay ?? curFrame?.day ?? stateRef.current.day;
    const act1Total = curFrame?.totalDays ?? stateRef.current.day;
    const runMatch = runsRef.current.find((r) => r.id === stateRef.current.sourceId);
    const enriched = runMatch ? enrichRunOption(runMatch) : null;
    const totalHorizon = isAct2
      ? Math.max(400, curFrame?.afterlife?.lastDay ?? enriched?.afterlifeLastDay ?? afterDay!)
      : act1Total;
    const isMaxShowcase =
      stateRef.current.sourceId === CLASSIC_MAXED_CITY_ID ||
      stateRef.current.sourceId.startsWith("synthetic:max-");
    const modelName = isMaxShowcase
      ? CLASSIC_MAXED_CITY_NAME
      : (enriched?.displayTitle ?? enriched?.modelName ?? curFrame?.modelName ?? curFrame?.runName ?? "ERiDU City");
    const labName = isMaxShowcase ? "Classic ERiDU" : (enriched?.labName ?? null);
    const labColor = isMaxShowcase ? "#d9a24b" : (enriched?.labColor ?? "#d9a24b");
    const act2Valid = isAct2 && curFrame?.afterlife && isValidAfterlifeSeries(curFrame.afterlife);
    const act2Pt = act2Valid
      ? curFrame!.afterlife!.points.find((p) => p.day === afterDay) ?? null
      : null;
    const scoreText = isAct2
      ? (act2Pt ? fmtStat(act2Pt.score) : "—")
      : (curFrame?.score != null && Number.isFinite(curFrame.score) ? fmtStat(curFrame.score) : "—");
    const d100 = curFrame?.afterlife?.d100Score ?? curFrame?.score ?? 0;
    const multText = isAct2 && act2Pt && d100 > 0
      ? `${(act2Pt.score / d100).toFixed(act2Pt.score / d100 >= 10 ? 1 : 2)}×`
      : null;
    const viewLabel = INFO_VIEWS.find((v) => v.id === stateRef.current.view)?.label ?? "City";

    // C4-EX-3: Live cross-lab strategic-gap comparison pills + wealth trajectory sparkline
    const activeScoreNum = isAct2 ? (act2Pt?.score ?? Number.NaN) : (curFrame?.score ?? Number.NaN);
    const curRivalOptions = rivalOptionsRef.current;
    const activeRivals =
      selectedRivalId === RIVAL_ALL_LABS_ID
        ? selectTopDistinctLabRivals(curRivalOptions, 3, isAct2)
        : selectedRivalId
          ? curRivalOptions.filter((r) => r.sourceId === selectedRivalId)
          : [];
    const rivalGaps: StudioCardRivalGap[] = [];
    for (const r of activeRivals) {
      const rLastDay = r.act2Series?.lastDay ?? r.afterlifeLastDay ?? null;
      if (isAct2 && r.stallVerified && rLastDay != null && activeDay > rLastDay) {
        rivalGaps.push({ label: r.shortLabel, gapText: `Stalled D${rLastDay}`, color: r.color });
        continue;
      }
      const rVal = isAct2
        ? (r.act2Series?.points.find((p) => p.day === activeDay)?.score ?? null)
        : (r.act1Points?.find((p) => p.day === activeDay)?.score ?? null);
      if (rVal != null && Number.isFinite(rVal) && rVal > 0 && Number.isFinite(activeScoreNum) && activeScoreNum > 0) {
        rivalGaps.push({ label: r.shortLabel, gapText: formatGapRatio(activeScoreNum / rVal), color: r.color });
      }
    }

    const rawSeries: Array<{ day: number; score: number }> =
      isAct2 && act2Valid && curFrame!.afterlife!.points.length >= 2
        ? curFrame!.afterlife!.points.map((p) => ({ day: p.day, score: p.score }))
        : timeline.map((p) => ({ day: p.day, score: p.score }));
    const sparkline: number[] = [];
    let sparklineActiveIdx: number | undefined;
    if (rawSeries.length >= 2) {
      const step = Math.max(1, Math.floor(rawSeries.length / 44));
      let bestDist = Infinity;
      for (let i = 0; i < rawSeries.length; i += step) {
        const pt = rawSeries[i]!;
        if (!Number.isFinite(pt.score)) continue;
        const idx = sparkline.length;
        sparkline.push(pt.score);
        const dist = Math.abs(pt.day - activeDay);
        if (dist < bestDist) { bestDist = dist; sparklineActiveIdx = idx; }
      }
      const tail = rawSeries[rawSeries.length - 1]!;
      if (Number.isFinite(tail.score) && (rawSeries.length - 1) % step !== 0) {
        const idx = sparkline.length;
        sparkline.push(tail.score);
        if (Math.abs(tail.day - activeDay) < bestDist) sparklineActiveIdx = idx;
      }
    }

    return {
      modelName,
      labName,
      labColor,
      runName: curFrame?.runName ?? "city",
      agents: curFrame?.agentCount ?? enriched?.agents ?? null,
      day: activeDay,
      totalDays: totalHorizon,
      isAct2,
      scoreText,
      multText,
      llmCallsText: isAct2
        ? (act2Valid ? "0 LLM Calls" : "Autonomous Machine")
        : (/^sandbox-/i.test(curFrame?.runName ?? runMatch?.name ?? "") || /^mock:/i.test(enriched?.rawModel ?? ""))
          ? "0 API Keys (Bot)"
          : "LLM Swarm",
      viewLabel,
      splitCompare: stateRef.current.splitCompare,
      ...(rivalGaps.length > 0 ? { rivalGaps } : {}),
      ...(sparkline.length >= 2 ? { sparkline, sparklineActiveIdx } : {}),
      permalink: currentCanonicalUrl,
      emblemUrl: resolvePublicUrl("/brand/eridu-sunburst-128.png"),
    };
  }, [currentCanonicalUrl, selectedRivalId, timeline]);

  const copyShareSummary = useCallback(() => {
    try {
      const blurb = formatShareSummary(buildStudioCardMeta());
      void navigator.clipboard?.writeText(blurb);
      setSummaryCopied(true);
      window.setTimeout(() => setSummaryCopied(false), 2000);
    } catch { /* ignore clipboard denial */ }
  }, [buildStudioCardMeta]);

  const copyShareBibtex = useCallback(() => {
    try {
      const curFrame = frameRef.current;
      const afterDay = afterlifeDayRef.current;
      const isAct2 = afterDay != null;
      const runMatch = runsRef.current.find((r) => r.id === stateRef.current.sourceId);
      const enriched = runMatch ? enrichRunOption(runMatch) : null;
      const activeDay = afterDay ?? curFrame?.day ?? stateRef.current.day;
      const act2Valid = isAct2 && curFrame?.afterlife && isValidAfterlifeSeries(curFrame.afterlife);
      const act2Pt = act2Valid
        ? curFrame!.afterlife!.points.find((p) => p.day === afterDay) ?? null
        : null;
      const scoreVal = isAct2
        ? (act2Pt?.score ?? undefined)
        : (curFrame?.score != null && Number.isFinite(curFrame.score) ? curFrame.score : undefined);
      const runName = curFrame?.runName ?? runMatch?.name ?? undefined;
      const rawModelId = enriched?.rawModel ?? curFrame?.modelName ?? undefined;
      const isSandboxRun = Boolean(
        /^sandbox-/i.test(runName ?? "") || /^mock:/i.test(rawModelId ?? ""),
      );
      const liveMeta = getLiveRunMeta(runMatch);
      const bibtex = buildBibtexCitation({
        runName,
        title: curFrame?.submission?.title ?? enriched?.displayTitle ?? enriched?.modelName ?? undefined,
        modelId: rawModelId,
        pinStatus: enriched?.pinStatus,
        seed: runMatch?.seed != null ? String(runMatch.seed) : undefined,
        rulesSha: curFrame?.submission?.bundleSha256 ?? curFrame?.rulesSha ?? undefined,
        day: activeDay,
        score: scoreVal,
        isSandbox: isSandboxRun,
        isLive: liveMeta.isLive || /(?:^|\/)live\/?$/i.test(stateRef.current.sourceId),
        committedDays: liveMeta.isLive ? liveMeta.committed : activeDay,
        targetDays: liveMeta.isLive ? liveMeta.target : (curFrame?.totalDays ?? activeDay),
      });
      void navigator.clipboard?.writeText(bibtex);
      setBibtexCopied(true);
      window.setTimeout(() => setBibtexCopied(false), 2000);
    } catch { /* ignore clipboard denial */ }
  }, []);

  const captureStill = useCallback(() => {
    const sc = sceneRef.current as (MountedObservatoryScene & { captureSnapshotPng?: () => string | null }) | null;
    const rawUrl = sc?.captureSnapshotPng?.() ?? sc?.captureDataUrl?.();
    if (!rawUrl) return;
    const meta = buildStudioCardMeta();
    const filename = `eridu-v11-${meta.runName}-${meta.isAct2 ? `m${meta.day}` : `d${meta.day}`}-${stateRef.current.view}.png`;

    const download = (href: string) => {
      const a = document.createElement("a");
      a.href = href;
      a.download = filename;
      a.click();
    };

    setStudioCardBusy(true);
    void composeStudioCardPng(rawUrl, meta)
      .then((cardUrl) => download(cardUrl))
      .catch(() => download(rawUrl))
      .finally(() => setStudioCardBusy(false));
  }, [buildStudioCardMeta]);

  const showBrassToast = useCallback((eyebrow: string, title: string, detail?: string, accentHex?: string) => {
    if (brassToastTimerRef.current != null) window.clearTimeout(brassToastTimerRef.current);
    setBrassToast({ key: Date.now() + Math.random(), eyebrow, title, detail, accentHex });
    brassToastTimerRef.current = window.setTimeout(() => {
      setBrassToast(null);
      brassToastTimerRef.current = null;
    }, 2400);
  }, []);

  useEffect(() => () => {
    if (brassToastTimerRef.current != null) window.clearTimeout(brassToastTimerRef.current);
  }, []);

  const stopWelcomeTour = useCallback(() => {
    for (const id of welcomeTourTimersRef.current) window.clearTimeout(id);
    welcomeTourTimersRef.current = [];
  }, []);

  useEffect(() => {
    const cancelIfTouring = (e: Event) => {
      if (!welcomeTourTimersRef.current.length) return;
      if (e.type === "keydown") {
        const ke = e as KeyboardEvent;
        const target = ke.target instanceof Element ? ke.target : null;
        if (target?.closest("input, select, textarea")) return;
        const k = ke.key.toLowerCase();
        const cancelsTour =
          ke.key === "Escape" ||
          k === "w" ||
          k === "a" ||
          k === "s" ||
          k === "d" ||
          ke.key === "ArrowUp" ||
          ke.key === "ArrowDown" ||
          ke.key === "ArrowLeft" ||
          ke.key === "ArrowRight";
        if (!cancelsTour) return;
      }
      if (e.type === "pointerdown") {
        const target = e.target instanceof Element ? e.target : null;
        if (target && !target.closest("canvas")) return;
      }
      stopWelcomeTour();
    };
    window.addEventListener("pointerdown", cancelIfTouring, { passive: true });
    window.addEventListener("wheel", cancelIfTouring, { passive: true });
    window.addEventListener("keydown", cancelIfTouring);
    return () => {
      window.removeEventListener("pointerdown", cancelIfTouring);
      window.removeEventListener("wheel", cancelIfTouring);
      window.removeEventListener("keydown", cancelIfTouring);
      stopWelcomeTour();
    };
  }, [stopWelcomeTour]);

  const dismissWelcome = useCallback(() => {
    setWelcomeVisible(false);
    try {
      window.localStorage.setItem(WELCOME_STORAGE_KEY, "1");
    } catch {
      /* ignore storage errors */
    }
  }, []);

  const triggerShowcaseCameraPreset = useCallback((preset: ShowcaseCameraPreset, quiet = false) => {
    if (!quiet) stopWelcomeTour();
    setSkylineActive(false);
    setActiveCameraPreset(preset);
    const sc = sceneRef.current as (MountedObservatoryScene & { setCameraPreset?: (p: string) => void }) | null;
    sc?.setCameraPreset?.(preset);
    if (!quiet) {
      const meta = SHOWCASE_CAMERA_BOOKMARKS.find((b) => b.id === preset);
      if (meta) showBrassToast("Showcase Camera", meta.label, meta.subtitle, "#d9a24b");
    }
  }, [stopWelcomeTour, showBrassToast]);

  const startWelcomeTour = useCallback(() => {
    dismissWelcome();
    stopWelcomeTour();
    const stops: readonly ShowcaseCameraPreset[] = ["overview", "citadel", "harbor", "street", "suburbs"];
    const stepMs = 4000;
    stops.forEach((preset, idx) => {
      const id = window.setTimeout(() => {
        triggerShowcaseCameraPreset(preset, true);
        const meta = SHOWCASE_CAMERA_BOOKMARKS.find((b) => b.id === preset);
        if (meta) {
          showBrassToast(
            `20s Guided Tour · ${idx + 1}/${stops.length}`,
            meta.label,
            meta.subtitle,
            "#d9a24b",
          );
        }
      }, idx * stepMs);
      welcomeTourTimersRef.current.push(id);
    });
    const endId = window.setTimeout(() => {
      welcomeTourTimersRef.current = [];
    }, stops.length * stepMs);
    welcomeTourTimersRef.current.push(endId);
  }, [dismissWelcome, stopWelcomeTour, triggerShowcaseCameraPreset, showBrassToast]);

  const focusSelectedBuilding = useCallback((b: SelectedBuilding) => {
    stopWelcomeTour();
    setSkylineActive(false);
    setActiveCameraPreset(null);
    const sc = sceneRef.current as (MountedObservatoryScene & {
      focusBuilding?: (worldPos: [number, number, number], radius?: number) => void;
    }) | null;
    const bExt = b as SelectedBuilding & {
      footprintHalfW?: number;
      footprintHalfD?: number;
    };
    if (b.worldPos && sc?.focusBuilding) {
      const radius = Math.max(
        bExt.footprintHalfW ?? 0,
        bExt.footprintHalfD ?? 0,
        b.kind === "castle" ? 13 : b.kind === "harbor" ? 11 : b.kind === "skyscraper" ? 9 : 5,
      );
      sc.focusBuilding(b.worldPos, radius);
    } else if (b.seat) {
      sceneRef.current?.focusSeat(b.seat);
    }
  }, [stopWelcomeTour]);

  const enterPhotoMode = useCallback(() => {
    setCraftOpen(false);
    setShareOpen(false);
    setRailMenu("none");
    setInfoOpen(false);
    setHelpOpen(false);
    patchState({ cinema: true });
  }, [patchState]);

  // Keep 3D scene's optional hideHud flag synced cleanly with Photo Mode (`state.cinema`)
  useEffect(() => {
    const sc = sceneRef.current as (MountedObservatoryScene & { setHideHud?: (hidden: boolean) => void }) | null;
    sc?.setHideHud?.(state.cinema);
  }, [state.cinema]);

  // Celebratory Peak-End toast + chime when scrubbing/playing across city tier level-ups on maxed showcase cities!
  useEffect(() => {
    if (!frame || (frame.sourceId !== CLASSIC_MAXED_CITY_ID && !frame.sourceId.startsWith("synthetic:max-"))) {
      prevCityTierRef.current = null;
      return;
    }
    const curTier = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(frame.cityTierLevel ?? 1)));
    const prev = prevCityTierRef.current;
    prevCityTierRef.current = { sourceId: frame.sourceId, tier: curTier };
    if (stateRef.current.levelPreviewOverride != null) return;
    if (prev && prev.sourceId === frame.sourceId && curTier > prev.tier) {
      const m = BUILDING_LEVEL_MILESTONES[curTier - 1] ?? BUILDING_LEVEL_MILESTONES[0]!;
      const cm = CART_LEVEL_MILESTONES[curTier - 1] ?? CART_LEVEL_MILESTONES[0]!;
      playSteampunkFeedback(stateRef.current.soundFeedback, curTier >= MAX_BUILDING_LEVEL ? "apex" : "level", curTier);
      showBrassToast(
        `Day ${frame.day} · Level ${curTier} Reached`,
        m.title,
        `${m.eraTag} Era · ${cm.name} (${cm.speedMult.toFixed(2)}×)`,
      );
    }
  }, [frame?.sourceId, frame?.day, frame?.cityTierLevel, showBrassToast]);

  const selectRoadAppearance = useCallback((roadId: RoadAppearanceId) => {
    const meta = ROAD_APPEARANCES.find((r) => r.id === roadId);
    patchState({ roadAppearance: roadId });
    const sc = sceneRef.current as (MountedObservatoryScene & {
      setRoadAppearance?: (r: RoadAppearanceId) => void;
    }) | null;
    sc?.setRoadAppearance?.(roadId);
    playSteampunkFeedback(stateRef.current.soundFeedback, "road");
    if (meta) showBrassToast("Road Surfacing", meta.name, meta.description, meta.accentHex);
  }, [patchState, showBrassToast]);

  const selectLevelPreview = useCallback((level: number | null) => {
    const clamped = level == null ? null : Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(level)));
    patchState({ levelPreviewOverride: clamped });
    const sc = sceneRef.current as (MountedObservatoryScene & {
      setLevelPreviewOverride?: (lvl: number | null) => void;
    }) | null;
    sc?.setLevelPreviewOverride?.(clamped);
    if (clamped == null) {
      playSteampunkFeedback(stateRef.current.soundFeedback, "road");
      showBrassToast("Level Explorer", "Live Run Levels", "Showing actual recorded building & cart tiers");
    } else {
      const m = BUILDING_LEVEL_MILESTONES[clamped - 1] ?? BUILDING_LEVEL_MILESTONES[0]!;
      const cm = CART_LEVEL_MILESTONES[clamped - 1] ?? CART_LEVEL_MILESTONES[0]!;
      playSteampunkFeedback(stateRef.current.soundFeedback, clamped >= MAX_BUILDING_LEVEL ? "apex" : "level", clamped);
      showBrassToast(
        `Level ${clamped} · ${m.eraTag} Era`,
        m.title,
        `${m.stories} / 10 floors · ${cm.name} (${cm.speedMult.toFixed(2)}×)`,
      );
    }
  }, [patchState, showBrassToast]);

  const launchClassicMaxedCity = useCallback(() => {
    setCorpusNotice(null);
    setFocusMessageId(null);
    setCraftOpen(false);
    setArchiveOpen(false);
    patchState({
      sourceId: CLASSIC_MAXED_CITY_ID,
      day: 100,
      playing: false,
      roadAppearance: "auto",
      levelPreviewOverride: null,
      selectedSeat: null,
      selectedPolicyId: null,
      selectedCartId: null,
      selectedBuilding: null,
    });
    const sc = sceneRef.current as (MountedObservatoryScene & {
      setRoadAppearance?: (r: RoadAppearanceId) => void;
      setLevelPreviewOverride?: (lvl: number | null) => void;
    }) | null;
    sc?.setRoadAppearance?.("auto");
    sc?.setLevelPreviewOverride?.(null);
    playSteampunkFeedback(stateRef.current.soundFeedback, "apex");
    showBrassToast(
      "Classic ERiDU L1–L10 Showcase",
      CLASSIC_MAXED_CITY_NAME,
      "All 12 handcrafted roles at L10 · Sovereign Citadel · Brass-Rail Steam-Trams",
      "#d9a24b",
    );
  }, [patchState, showBrassToast]);

  const selectRunOption = useCallback((run: RunOption) => {
    if (isCorpusOnlyRun(run)) {
      setCorpusNotice(
        `Recorded 3D replay requires local runs/${run.name}/ — showing benchmark metrics from tracked corpus`,
      );
      return;
    }
    if (isMaxShowcaseParam(run.id) || isMaxShowcaseParam(run.name)) {
      launchClassicMaxedCity();
      return;
    }
    setCorpusNotice(null);
    const resolved = resolveInitialSource(runsRef.current, run.id);
    setFocusMessageId(null);
    patchState({
      sourceId: resolved.sourceId,
      day: resolved.defaultDay,
      selectedSeat: null,
      selectedPolicyId: null,
      selectedCartId: null,
      selectedBuilding: null,
    });
  }, [patchState, launchClassicMaxedCity]);

  const handleScrubbingChange = useCallback((active: boolean) => {
    setIsScrubbing(active);
    if (!active) {
      lastAct1AdvanceTsRef.current = performance.now();
    }
  }, []);

  // Unified Play/Pause toggle (used by BOTH bottom dock orb AND Spacebar):
  // rewinds cleanly to Day 1 (or Act II start) when pressing Play at the end of a run, and disables live-frontier snap when playing!
  const togglePlayback = useCallback(() => {
    if (loadErrorRef.current || !frameRef.current) return;
    if (stateRef.current.playing) {
      patchState({ playing: false });
      return;
    }
    const curFrame = frameRef.current;
    const safeTotal = Math.max(1, curFrame.totalDays ?? stateRef.current.day);
    const curSeries = afterlifeSeriesRef.current;
    const validAfter = isValidAfterlifeSeries(curSeries) ? curSeries : null;
    const loadStatus = afterlifeLoadStatusRef.current;
    const afterlifeRejected = Boolean(curSeries && !validAfter) || loadStatus === "error" || loadStatus === "missing";
    const catalogAfterMax = runsRef.current.find((r) => r.id === stateRef.current.sourceId)?.afterlifeLastDay ?? 0;
    const maxAfter = validAfter ? validAfter.lastDay : (afterlifeRejected ? 0 : catalogAfterMax);
    const hasAfter = !afterlifeRejected && maxAfter > safeTotal;

    lastAct1AdvanceTsRef.current = performance.now();
    if (afterlifeDayRef.current != null) {
      if (afterlifeRejected) return;
      if (maxAfter > safeTotal && afterlifeDayRef.current >= maxAfter) {
        setAfterlifeDay(safeTotal + 1);
        setEndOfRun(false);
        patchState({ playing: true });
        return;
      }
      setEndOfRun(false);
      patchState({ playing: true });
      return;
    }

    setFollowingLive(false);
    if (stateRef.current.day >= safeTotal) {
      if (hasAfter) {
        setAfterlifeDay(safeTotal + 1);
        setEndOfRun(false);
        patchState({ day: safeTotal, playing: true });
      } else {
        setEndOfRun(false);
        patchState({ day: 1, playing: true });
      }
      return;
    }
    setEndOfRun(false);
    patchState({ playing: true });
  }, [patchState]);

  // Cities: Skylines + Observatory keyboard shortcuts (modal-safe: disables background hotkeys while any dialog is open!)
  useEffect(() => {
    const anyModalOpen = findingsOpen || archiveOpen || scoresOpen || infoOpen || blueprintStudioOpen || shareOpen;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (e.defaultPrevented || document.querySelector(".obs-cluster-picker")) return;
        if (runStudioOpen) { setRunStudioOpen(false); return; }
        if (blueprintStudioOpen) { setBlueprintStudioOpen(false); return; }
        if (storyActive) { setStoryActive(false); return; }
        if (shareOpen) { setShareOpen(false); return; }
        if (craftOpen) { setCraftOpen(false); return; }
        if (hubSection !== null) { setHubSection(null); return; }
        if (railMenu !== "none") { setRailMenu("none"); return; }
        if (findingsOpen) { setFindingsOpen(false); return; }
        if (archiveOpen) { setArchiveOpen(false); return; }
        if (scoresOpen) { setScoresOpen(false); return; }
        if (infoOpen) { setInfoOpen(false); return; }
        if (leftDrawer !== "none") { setLeftDrawer("none"); return; }
        setHelpOpen(false);
        setState((prev) => (prev.cinema
          ? { ...prev, cinema: false }
          : prev.selectedPolicyId
            ? { ...prev, selectedPolicyId: null }
            : { ...prev, selectedSeat: null, selectedCartId: null, selectedBuilding: null }));
        return;
      }
      if (anyModalOpen) return;
      if (e.defaultPrevented) return;
      const target = e.target instanceof Element ? e.target : document.body;
      if (target.closest("input, select, textarea")) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const onInteractiveControl = Boolean(target.closest("[role='slider'], [role='separator']"));
      const k = e.key.toLowerCase();
      if (k === "1") patchState({ view: "city" });
      else if (k === "2") patchState({ view: "policies" });
      else if (k === "3") patchState({ view: "signals" });
      else if (k === "4") patchState({ view: "trade" });
      else if (k === "5") patchState({ view: "awake" });
      else if (k === "z") triggerZoom("street");
      else if (k === "x") triggerZoom("district");
      else if (k === "c") triggerZoom("macro");
      else if (k === "v" && !e.repeat) setState((prev) => ({ ...prev, splitCompare: !prev.splitCompare }));
      else if (e.shiftKey && k === "n" && !e.repeat) {
        e.preventDefault();
        setRunStudioOpen((open) => !open);
      }
      else if (k === "n") setState((prev) => ({ ...prev, showLabels: !prev.showLabels }));
      else if (k === "g" && !e.repeat) toggleHubSection("citizens");
      else if (k === "b" && !e.repeat) toggleHubSection("board");
      else if (k === "r" && !e.repeat) {
        setArchiveOpen(true);
        setScoresOpen(false);
        setFindingsOpen(false);
        setInfoOpen(false);
      }
      else if (k === "f" && !e.repeat) {
        setFindingsOpen(true);
        setArchiveOpen(false);
        setScoresOpen(false);
        setInfoOpen(false);
      }
      else if (k === "i") { setInfoOpen((v) => !v); setScoresOpen(false); setArchiveOpen(false); setFindingsOpen(false); }
      else if (k === "e" && !e.repeat) {
        setScoresOpen(true);
        setScoresTab("overview");
        setArchiveOpen(false);
        setFindingsOpen(false);
        setInfoOpen(false);
      }
      else if (e.key === "/") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
      else if (k === "h") { e.preventDefault(); setState((prev) => ({ ...prev, cinema: !prev.cinema })); }
      else if (e.key === "Tab" && stateRef.current.cinema) {
        // Tab cleanly restores HUD from Clean HUD for keyboard-first accessibility!
        e.preventDefault();
        setState((prev) => ({ ...prev, cinema: false }));
      }
      else if (e.key === "ArrowRight") {
        if (onInteractiveControl) return;
        e.preventDefault();
        if (loadErrorRef.current || !frameRef.current) return;
        const total = Math.max(1, frameRef.current.totalDays ?? stateRef.current.day);
        const curRun = runsRef.current.find((r) => r.id === stateRef.current.sourceId);
        const liveAfter = frameRef.current.afterlife ?? null;
        const canStepAct2 = !liveAfter || isValidAfterlifeSeries(liveAfter);
        const maxA = canStepAct2 ? (liveAfter?.lastDay ?? curRun?.afterlifeLastDay ?? total) : total;
        if (afterlifeDayRef.current != null) {
          if (canStepAct2 && afterlifeDayRef.current < maxA) setAfterlifeDay(afterlifeDayRef.current + 1);
        } else if (stateRef.current.day >= total && canStepAct2 && maxA > total) {
          setAfterlifeDay(total + 1);
          patchState({ day: total, playing: false, selectedSeat: null, selectedPolicyId: null, selectedBuilding: null, selectedCartId: null });
        } else {
          patchState({ day: Math.min(total, stateRef.current.day + 1), playing: false });
        }
      }
      else if (e.key === "ArrowLeft") {
        if (onInteractiveControl) return;
        e.preventDefault();
        if (loadErrorRef.current || !frameRef.current) return;
        const total = Math.max(1, frameRef.current.totalDays ?? stateRef.current.day);
        if (afterlifeDayRef.current != null) {
          if (afterlifeDayRef.current <= total + 1) setAfterlifeDay(null);
          else setAfterlifeDay(afterlifeDayRef.current - 1);
        } else {
          setFollowingLive(false);
          patchState({ day: Math.max(1, stateRef.current.day - 1), playing: false });
        }
      }
      else if (e.key === "Home") {
        if (onInteractiveControl) return;
        if (loadErrorRef.current || !frameRef.current) return;
        e.preventDefault();
        setAfterlifeDay(null);
        setFollowingLive(false);
        patchState({ day: 1, playing: false });
      }
      else if (e.key === "End") {
        if (onInteractiveControl) return;
        if (loadErrorRef.current || !frameRef.current) return;
        e.preventDefault();
        const total = Math.max(1, frameRef.current.totalDays ?? stateRef.current.day);
        setAfterlifeDay(null);
        patchState({ day: total, playing: false });
      }
      else if (e.key === "?") { e.preventDefault(); setHelpOpen((v) => !v); }
      else if (e.key === " " && !target.closest("button")) {
        e.preventDefault();
        togglePlayback();
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [patchState, togglePlayback, triggerZoom, findingsOpen, archiveOpen, scoresOpen, infoOpen, blueprintStudioOpen, runStudioOpen, shareOpen, craftOpen, leftDrawer, hubSection, railMenu, toggleHubSection]);

  const selectedAgent = useMemo(
    () => (state.selectedSeat && frame ? frame.agents.find((a) => a.seat === state.selectedSeat) ?? null : null),
    [state.selectedSeat, frame],
  );
  const selectedCartResolved = useMemo(() => {
    if (!state.selectedCartId) return null;
    let inFlight = false;
    if (selectedCartSnap && selectedCartSnap.cart.id === state.selectedCartId) {
      const activeList = window.__ERIDU_PROTO__?.getActiveCarts?.();
      if (activeList) {
        inFlight = activeList.some((c) => {
          const item = c as { id?: string; dispatchId?: string; daySpawned: number; fromSeat: string; toSeat: string; good: string };
          const activeId = item.id ?? item.dispatchId;
          if (activeId) return activeId === selectedCartSnap.cart.id;
          return item.daySpawned === selectedCartSnap.dayCaptured
            && item.fromSeat === selectedCartSnap.cart.fromSeat
            && item.toSeat === selectedCartSnap.cart.toSeat
            && item.good === selectedCartSnap.cart.good;
        });
      }
    }
    return resolveSelectedCartState(state.selectedCartId, frame, selectedCartSnap, inFlight);
  }, [state.selectedCartId, frame, selectedCartSnap, telemetry?.activeCarts, telemetry?.giftRiderCount]);
  const rightInspectorKind: "none" | "cart" | "building" | "agent" = selectedCartResolved
    ? "cart"
    : state.selectedBuilding && frame
      ? "building"
      : selectedAgent
        ? "agent"
        : "none";
  const activeCartFilter: CartFilterMode = state.cartFilter ?? "all";
  const splitRatio = clampSplitRatio(state.splitRatio ?? 0.5);
  const splitPct = (splitRatio * 100).toFixed(2);
  const railWidth = 56;
  const railLeftOffset = 82;
  const activeRunEnriched = useMemo(() => {
    const match = runs.find((r) => r.id === state.sourceId);
    if (match) return enrichRunOption(match);
    if (frame) {
      return enrichRunOption({
        id: frame.sourceId,
        name: frame.runName,
        kind: frame.isSynthetic ? "synthetic" : "real",
        agents: frame.agentCount,
        days: frame.totalDays,
        status: "complete",
        modelId: frame.modelId,
        modelName: frame.modelName,
        labId: frame.labId,
        labName: frame.labName,
        labLogo: frame.labLogo,
        labColor: frame.labColor,
        displayTitle: frame.displayTitle,
        scenario: frame.scenario,
        seed: frame.seed,
        finalScore: resolveAuthoritativeDay100Score(undefined, frame.day, frame.totalDays, frame.score, timeline),
      });
    }
    return null;
  }, [runs, state.sourceId, frame, timeline]);

  // ── Cycle 5/6 Coupled Live Simulation Studio, Runner Bridge & Incremental Live Streaming ──
  const existingRunNames = useMemo(() => runs.map((r) => r.name), [runs]);
  const studioInitialConfig = useMemo(
    () => (activeRunEnriched ? { baselineRunName: activeRunEnriched.name } : undefined),
    [activeRunEnriched?.name],
  );
  const activeCityTemplate = useMemo<ActiveCityForkTemplate | null>(() => {
    if (!activeRunEnriched || activeRunEnriched.kind === "synthetic") return null;
    const rawName = activeRunEnriched.name;
    const rawModel = activeRunEnriched.rawModel ?? activeRunEnriched.modelId;
    const isSandbox = /^sandbox-/i.test(rawName) || /^mock:/i.test(rawModel ?? "");
    const isCoopPrompt = !isSandbox && /coop|contrib|prompt/i.test(`${rawName} ${activeRunEnriched.scenario ?? ""}`);
    const daysCandidate = Math.max(5, Math.min(100, activeRunEnriched.days || frame?.totalDays || 100));
    return {
      runName: rawName,
      displayTitle: activeRunEnriched.displayTitle || activeRunEnriched.modelName || rawName,
      modelId: rawModel,
      seats: activeRunEnriched.agents ?? frame?.agentCount ?? 10,
      days: daysCandidate,
      seed: activeRunEnriched.seed != null ? String(activeRunEnriched.seed) : undefined,
      isSandbox,
      isCoopPrompt,
    };
  }, [
    activeRunEnriched?.kind,
    activeRunEnriched?.name,
    activeRunEnriched?.displayTitle,
    activeRunEnriched?.modelName,
    activeRunEnriched?.rawModel,
    activeRunEnriched?.modelId,
    activeRunEnriched?.agents,
    activeRunEnriched?.days,
    activeRunEnriched?.seed,
    activeRunEnriched?.scenario,
    frame?.agentCount,
    frame?.totalDays,
  ]);

  const liveCatalogRuns = useMemo<LiveCatalogRunSummary[]>(() => {
    const out: LiveCatalogRunSummary[] = [];
    for (const r of runs) {
      const meta = getLiveRunMeta(r);
      if (!meta.isLive) continue;
      out.push({
        id: r.id,
        name: r.name,
        modelName: r.modelName,
        agents: r.agents,
        days: meta.target,
        status: r.status,
        finalScore: r.finalScore,
        committedDays: meta.committed,
        live: true,
      });
    }
    return out;
  }, [runs]);

  const activeLiveJobCount = useMemo(
    () => runnerJobs.filter((j) => j.status === "starting" || j.status === "running" || j.status === "exporting").length,
    [runnerJobs],
  );

  const activeLiveCount = useMemo(() => {
    const jobNames = new Set(runnerJobs.map((j) => j.runId.toLowerCase()));
    const extCount = liveCatalogRuns.filter((r) => !jobNames.has(r.name.toLowerCase())).length;
    return activeLiveJobCount + extCount;
  }, [runnerJobs, liveCatalogRuns, activeLiveJobCount]);

  const activeLiveStatus = useMemo(() => {
    const matchedRun = runs.find((r) => r.id === state.sourceId);
    const catalogMeta = getLiveRunMeta(matchedRun);
    const matchedJob = runnerJobs.find(
      (j) =>
        j.runId.toLowerCase() === (matchedRun?.name ?? "").toLowerCase() ||
        state.sourceId.includes(`runs/${j.runId}/`),
    );
    const jobActive = Boolean(
      matchedJob && (matchedJob.status === "starting" || matchedJob.status === "running" || matchedJob.status === "exporting"),
    );
    const ov = liveOverride && liveOverride.sourceId === state.sourceId ? liveOverride : null;
    const isLiveRun = ov ? ov.live : (catalogMeta.isLive || jobActive || /(?:^|\/)live\/?$/i.test(state.sourceId));
    const committedDays = Math.max(
      1,
      ov?.committedDays ?? 0,
      matchedJob?.committedDays ?? 0,
      catalogMeta.isLive ? catalogMeta.committed : 0,
      frame?.totalDays ?? 1,
    );
    // Bug A: Prioritize authoritative target horizon (manifest override -> active runner job -> catalog target -> frame total)
    // and NEVER let a fallback 100 override a shorter run (e.g. a 20-day sandbox).
    const explicitRunTarget = (matchedRun as (RunOption & { targetDays?: number }) | undefined)?.targetDays;
    const authoritativeTarget =
      (ov && ov.targetDays > 0 ? ov.targetDays : null) ??
      (matchedJob && matchedJob.days > 0 ? matchedJob.days : null) ??
      (typeof explicitRunTarget === "number" && explicitRunTarget > 0 ? explicitRunTarget : null) ??
      (catalogMeta.isLive ? catalogMeta.target : null) ??
      frame?.totalDays ??
      committedDays;
    const targetDays = Math.max(committedDays, authoritativeTarget);
    return { isLiveRun, committedDays, targetDays };
  }, [runs, state.sourceId, runnerJobs, liveOverride, frame?.totalDays]);

  // C7-SK-1: Push active HUD drawer safe-zone insets into Three.js 3D bubble & nameplate culling
  useEffect(() => {
    const sc = sceneRef.current;
    if (!sc) return;
    if (state.cinema) {
      sc.setHudSafeInsets({ top: 0, right: 0, bottom: 0, left: 0 });
      return;
    }
    const hasInspector = Boolean(state.selectedSeat || state.selectedBuilding || state.selectedCartId);
    const right = Math.max(
      runStudioOpen ? 464 : 0,
      dockExpanded ? 444 : 0,
      hasInspector ? 404 : 0,
    );
    const bottom = productionOpen ? 296 : 0;
    const left = hubSection !== null ? 440 : 0;
    sc.setHudSafeInsets({ top: 0, right, bottom, left });
  }, [
    Boolean(frame),
    state.cinema,
    productionOpen,
    runStudioOpen,
    dockExpanded,
    hubSection,
    state.selectedSeat,
    state.selectedBuilding,
    state.selectedCartId,
  ]);

  // Smoothly track selected agent in 3D when Follow Cam is enabled in AgentInspectorDrawer
  useEffect(() => {
    if (!followAgentCam || !state.selectedSeat || !frame) return;
    sceneRef.current?.focusSeat(state.selectedSeat);
  }, [followAgentCam, state.selectedSeat, frame?.day]);

  // Reset per-source live override when switching runs
  useEffect(() => {
    setLiveOverride(null);
    setFollowingLive(true);
  }, [state.sourceId]);

  // Probe local runner bridge capabilities once on mount (404 on static hosts -> graceful fallback)
  useEffect(() => {
    let alive = true;
    void fetchRunnerCapabilities().then((caps) => {
      if (!alive) return;
      setRunnerCaps(caps);
      if (caps.localRunner) {
        void fetchRunnerJobs().then((jobs) => {
          if (alive) setRunnerJobs(jobs);
        });
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  const handleWatchLiveRun = useCallback(
    (runNameOrId: string) => {
      const needle = runNameOrId.trim().toLowerCase();
      if (!needle) return;
      const list = runsRef.current;
      const matched =
        list.find((r) => r.id.toLowerCase() === needle) ??
        list.find((r) => r.name.toLowerCase() === needle && getLiveRunMeta(r).isLive) ??
        list.find((r) => r.name.toLowerCase() === needle);
      const targetSourceId = matched
        ? matched.id
        : runNameOrId.includes("/")
          ? runNameOrId
          : `runs/${runNameOrId}/live`;
      const meta = getLiveRunMeta(matched);
      const targetDay = matched ? Math.max(1, meta.isLive ? meta.committed : matched.days) : 1;

      setRunStudioOpen(false);
      setArchiveOpen(false);
      setFindingsOpen(false);
      setScoresOpen(false);
      setBlueprintStudioOpen(false);
      setHubSection(null);
      setCorpusNotice(null);
      setAfterlifeDay(null);
      setFollowingLive(true);
      setFocusMessageId(null);
      patchState({
        sourceId: targetSourceId,
        day: targetDay,
        playing: false,
        selectedSeat: null,
        selectedPolicyId: null,
        selectedCartId: null,
        selectedBuilding: null,
      });
    },
    [patchState],
  );

  const handleRefreshCatalog = useCallback(() => {
    void refreshRunsCatalog()
      .then((fresh) => {
        setRuns(fresh);
        setCatalogError(null);
      })
      .catch(() => {
        // Keep existing catalog intact on transient refresh errors
      });
    if (runnerCaps.localRunner) {
      void fetchRunnerJobs().then((jobs) => setRunnerJobs(jobs));
    }
  }, [runnerCaps.localRunner]);

  const handleJobStarted = useCallback(
    (job: RunnerJobInfo) => {
      setRunnerJobs((prev) => [job, ...prev.filter((j) => j.id !== job.id)]);
      pendingAutoWatchRunIdRef.current = job.runId;
      setFollowingLive(true);
      setRunStudioOpen(false);
      showBrassToast(
        "Live Sandbox Launched",
        job.runId,
        `${job.bot} · N=${job.seats} · ${job.days} days — auto-switching once Day 1 commits`,
        "#34d399",
      );
      handleRefreshCatalog();
    },
    [showBrassToast, handleRefreshCatalog],
  );

  const handleStopJob = useCallback(async (jobId: string) => {
    const res = await stopRunnerJob(jobId);
    if (res.ok && res.job) {
      setRunnerJobs((prev) => prev.map((j) => (j.id === jobId ? res.job! : j)));
    } else {
      const fresh = await fetchRunnerJobs();
      setRunnerJobs(fresh);
    }
  }, []);

  const handleOpenFinalRun = useCallback(
    (runId: string, openAct2 = false) => {
      const cleanId = runId.trim();
      if (!cleanId) return;
      clearAfterlifeCache(cleanId);
      const exportId = cleanId.includes("/") ? cleanId.replace(/\/live\/?$/i, "/export") : `runs/${cleanId}/export`;
      setRunStudioOpen(false);
      setArchiveOpen(false);
      setFindingsOpen(false);
      setScoresOpen(false);
      setBlueprintStudioOpen(false);
      setHubSection(null);
      setCorpusNotice(null);
      setFollowingLive(false);
      setLiveOverride(null);
      setFocusMessageId(null);

      void refreshRunsCatalog()
        .then((fresh) => {
          setRuns(fresh);
          setCatalogError(null);
          const matched = fresh.find(
            (r) => r.id.toLowerCase() === exportId.toLowerCase() || r.name.toLowerCase() === cleanId.toLowerCase(),
          );
          const targetDay = matched ? Math.max(1, matched.days) : Math.max(1, frameRef.current?.totalDays ?? 100);
          patchState({
            sourceId: matched?.id ?? exportId,
            day: targetDay,
            playing: false,
            selectedSeat: null,
            selectedPolicyId: null,
            selectedCartId: null,
            selectedBuilding: null,
          });
          setAfterlifeRetryNonce((n) => n + 1);
          if (openAct2) {
            void loadRunAfterlifeResult(matched?.name ?? cleanId).then((res) => {
              if (res.status === "ok" && res.series && res.series.lastDay > targetDay) {
                setAfterlifeDay(res.series.lastDay);
              }
            });
          } else {
            setAfterlifeDay(null);
          }
        })
        .catch(() => {
          patchState({ sourceId: exportId, playing: false });
          setAfterlifeRetryNonce((n) => n + 1);
        });
    },
    [patchState],
  );

  const handleTriggerAfterlife = useCallback(async () => {
    const runName = activeRunEnriched?.name;
    if (!runName || !runnerCaps.localRunner) return;
    const res = await startAfterlifeJob(runName, 400);
    if (!res.ok) {
      showBrassToast("0-LLM Act II Unavailable", runName, res.error, "#f87171");
      return;
    }
    setRunnerJobs((prev) => [res.job, ...prev.filter((j) => j.id !== res.job.id)]);
    pendingAfterlifeRunRef.current = runName;
    showBrassToast(
      "0-LLM Act II Started",
      runName,
      "Simulating autonomous policy continuation to Day 400 with 0 API calls",
      "#34d399",
    );
    handleRefreshCatalog();
  }, [activeRunEnriched?.name, runnerCaps.localRunner, showBrassToast, handleRefreshCatalog]);

  const handleToggleFollowLive = useCallback(() => {
    setFollowingLive((prev) => {
      const next = !prev;
      if (next) {
        setAfterlifeDay(null);
        patchState({ day: activeLiveStatus.committedDays, playing: false });
      }
      return next;
    });
  }, [activeLiveStatus.committedDays, patchState]);

  // Lightweight catalog & jobs poller (3.5s) — active ONLY while jobs/live runs exist or Studio/Browse is open
  const shouldPollCatalog =
    activeLiveJobCount > 0 ||
    liveCatalogRuns.length > 0 ||
    runStudioOpen ||
    archiveOpen ||
    pendingAutoWatchRunIdRef.current !== null ||
    pendingAfterlifeRunRef.current !== null;

  useEffect(() => {
    if (!shouldPollCatalog) return;
    let alive = true;
    const poll = async () => {
      let latestJobs: RunnerJobInfo[] | null = null;
      if (runnerCaps.localRunner) {
        latestJobs = await fetchRunnerJobs();
        if (!alive) return;
        setRunnerJobs((prev) => {
          if (
            prev.length === latestJobs!.length &&
            prev.every((p, i) => {
              const q = latestJobs![i]!;
              return (
                p.id === q.id &&
                p.status === q.status &&
                p.committedDays === q.committedDays &&
                p.updatedAt === q.updatedAt &&
                p.logs.length === q.logs.length &&
                p.error === q.error
              );
            })
          ) {
            return prev;
          }
          return latestJobs!;
        });
      }
      try {
        const freshRuns = await refreshRunsCatalog();
        if (!alive) return;
        if (runsCatalogSignature(freshRuns) !== runsCatalogSignature(runsRef.current)) {
          setRuns(freshRuns);
        }
        setCatalogError(null);

        const pendingRunId = pendingAutoWatchRunIdRef.current;
        if (pendingRunId) {
          const pendingJob = latestJobs?.find((j) => j.runId === pendingRunId);
          const pendingCatalog = freshRuns.find((r) => r.name.toLowerCase() === pendingRunId.toLowerCase());
          const jobReady = Boolean(pendingJob && (pendingJob.committedDays >= 1 || pendingJob.status === "complete"));
          if (jobReady || pendingCatalog) {
            pendingAutoWatchRunIdRef.current = null;
            const targetId = pendingCatalog
              ? pendingCatalog.id
              : pendingJob?.status === "complete"
                ? `runs/${pendingRunId}/export`
                : `runs/${pendingRunId}/live`;
            handleWatchLiveRun(targetId);
          } else if (pendingJob && (pendingJob.status === "failed" || pendingJob.status === "stopped")) {
            pendingAutoWatchRunIdRef.current = null;
          }
        }

        const pendingAfterlife = pendingAfterlifeRunRef.current;
        if (pendingAfterlife) {
          const aftJob = latestJobs?.find(
            (j) => j.mode === "afterlife" && j.runId.toLowerCase() === pendingAfterlife.toLowerCase(),
          );
          if (aftJob?.status === "complete") {
            pendingAfterlifeRunRef.current = null;
            clearAfterlifeCache(pendingAfterlife);
            setAfterlifeRetryNonce((n) => n + 1);
            showBrassToast(
              "Act II Ready (0 LLM Calls)",
              pendingAfterlife,
              "Autonomous machine continuation to Day 400 is now unlocked",
              "#dfad56",
            );
          } else if (aftJob && (aftJob.status === "failed" || aftJob.status === "stopped")) {
            pendingAfterlifeRunRef.current = null;
          }
        }
      } catch {
        // Never disrupt the mounted 3D scene on transient poll failure
      }
    };
    const timer = window.setInterval(() => {
      void poll();
    }, 3500);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [shouldPollCatalog, runnerCaps.localRunner, handleWatchLiveRun, showBrassToast]);

  // Active live-run incremental horizon poller (4s) — refreshes manifest + summary without clearing cached past days
  useEffect(() => {
    if (
      !activeLiveStatus.isLiveRun ||
      !state.sourceId ||
      state.sourceId === "auto" ||
      state.sourceId.startsWith("synthetic:") ||
      isCommunitySourceId(state.sourceId)
    ) {
      return;
    }
    let alive = true;
    const sourceId = state.sourceId;
    const pollLiveHorizon = async () => {
      try {
        const refreshed = await refreshLiveRunState(sourceId);
        if (!alive || !refreshed || stateRef.current.sourceId !== sourceId) return;

        // C6-LR-3: Seamless live -> export auto-promotion & instant Act II awakening!
        if (refreshed.promotedExportId && refreshed.promotedExportId !== sourceId) {
          const runNameMatch = /^runs\/([^/]+)\//i.exec(refreshed.promotedExportId);
          const promotedName = runNameMatch?.[1] ?? activeRunEnriched?.name ?? "";
          if (promotedName) clearAfterlifeCache(promotedName);
          setFollowingLive(false);
          setLiveOverride(null);
          handleRefreshCatalog();
          patchState({
            sourceId: refreshed.promotedExportId,
            day: Math.max(1, refreshed.committedDays),
            playing: false,
          });
          if (refreshed.afterlifeReady) {
            setAfterlifeRetryNonce((n) => n + 1);
            showBrassToast(
              "Simulation Complete · Act II Ready",
              promotedName || "Finalized City",
              "Promoted to final export — Day 400 autonomous machine Act II unlocked",
              "#dfad56",
            );
          }
          return;
        }

        setLiveOverride({
          sourceId,
          committedDays: refreshed.committedDays,
          targetDays: refreshed.targetDays,
          live: refreshed.live,
        });
        if (refreshed.summary.length > 0) {
          setTimeline(mapSummaryRowsToTimelinePoints(refreshed.summary));
        }
        if (refreshed.advanced) {
          if (followingLiveRef.current && afterlifeDayRef.current == null) {
            if (stateRef.current.day === refreshed.committedDays) {
              setRetryNonce((n) => n + 1);
            } else {
              patchState({ day: refreshed.committedDays, playing: false });
            }
          }
        }
        if (!refreshed.live && refreshed.status === "complete") {
          handleRefreshCatalog();
        }
      } catch {
        // Ignore transient Windows live-swap rename races; next tick retries cleanly
      }
    };
    void pollLiveHorizon();
    const timer = window.setInterval(() => {
      void pollLiveHorizon();
    }, 4000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [activeLiveStatus.isLiveRun, state.sourceId, patchState, handleRefreshCatalog, showBrassToast, activeRunEnriched?.name]);
  // Lazily load verified machine_only.json continuation for the active run with explicit ok/missing/error state.
  // Hoist `wantAfterlife` so returning Act II -> Act I (when `afterlifeLastDay` is already truthy) NEVER re-fetches a failed continuation until explicit Retry!
  const wantAfterlife = Boolean(
    activeRunEnriched?.kind === "real" && (activeRunEnriched.afterlifeLastDay || afterlifeDay != null),
  );
  const activeCatalogAdvertisedAfterlife = isCatalogAdvertisedContinuation(activeRunEnriched);
  const handleSharedSeriesFetched = useCallback((entries: ReadonlyArray<readonly [string, AfterlifeSeries]>) => {
    setSharedAfterlifeByRun((prev) => {
      const copy = { ...prev };
      for (const [k, v] of entries) copy[k] = v;
      return copy;
    });
    setFailedAfterlifeByRun((prev) => {
      let changed = false;
      const copy = { ...prev };
      for (const [k] of entries) {
        if (k in copy) {
          delete copy[k];
          changed = true;
        }
      }
      return changed ? copy : prev;
    });
  }, []);
  const handleSharedSeriesFailed = useCallback((entries: ReadonlyArray<readonly [string, UnavailableContinuationInfo]>) => {
    setFailedAfterlifeByRun((prev) => {
      const copy = { ...prev };
      for (const [k, info] of entries) copy[k] = info;
      return copy;
    });
    setSharedAfterlifeByRun((prev) => {
      let changed = false;
      const copy = { ...prev };
      for (const [k] of entries) {
        if (k in copy) {
          delete copy[k];
          changed = true;
        }
      }
      return changed ? copy : prev;
    });
  }, []);
  useEffect(() => {
    const runName = wantAfterlife && activeRunEnriched ? activeRunEnriched.name : null;
    if (!runName) {
      setAfterlifeLoad({ status: "idle", series: null });
      return;
    }
    let alive = true;
    setAfterlifeLoad({ status: "loading", series: null });
    const catalogAdvertised = activeCatalogAdvertisedAfterlife;
    const expectedD100Score =
      activeRunEnriched?.finalScore && activeRunEnriched.finalScore > 0
        ? activeRunEnriched.finalScore
        : undefined;
    // R33 (Sol P1 #1): Strict protocol target `400` for E11 runs; honor community run's recorded continuation target cleanly!
    const expectedTargetDay = activeRunEnriched?.isCommunityCity
      ? (activeRunEnriched.afterlifeTargetDay ?? activeRunEnriched.afterlifeLastDay ?? 400)
      : 400;
    loadRunAfterlifeResult(runName, { expectedD100Score, expectedTargetDay })
      .then((res) => {
        if (!alive) return;
        setAfterlifeLoad(res);
        // R36 (Sol P1 #2): Persist observed HTTP 500 & catalog-advertised HTTP 404 failures across run switches; clear ONLY on `status === "ok"`!
        if (res.status === "ok" && res.series) {
          handleSharedSeriesFetched([[runName, res.series]]);
        } else if (res.status === "error") {
          handleSharedSeriesFailed([[runName, { kind: "error", message: res.error || "Continuation load failed" }]]);
        } else if (res.status === "missing" && catalogAdvertised) {
          handleSharedSeriesFailed([[runName, { kind: "missing", message: "HTTP 404 continuation missing" }]]);
        }
        if ((res.status === "error" || res.status === "missing") && afterlifeDayRef.current != null) {
          setState((prev) => (prev.playing ? { ...prev, playing: false } : prev));
        }
        setFrame((prev) => {
          if (!prev || prev.runName !== runName) return prev;
          const updated: ResearchDayFrame = {
            ...prev,
            afterlife: res.status === "ok" ? (res.series ?? undefined) : undefined,
            afterlifeResult: res,
          };
          sceneRef.current?.setFrame(updated);
          return updated;
        });
      })
      .catch((err) => {
        if (!alive) return;
        const msg = err instanceof Error ? err.message : String(err);
        const errRes: AfterlifeLoadResult = { status: "error", series: null, error: msg };
        setAfterlifeLoad(errRes);
        handleSharedSeriesFailed([[runName, { kind: "error", message: msg || "Continuation load failed" }]]);
        if (afterlifeDayRef.current != null) {
          setState((prev) => (prev.playing ? { ...prev, playing: false } : prev));
        }
      });
    return () => { alive = false; };
  }, [activeRunEnriched?.kind, activeRunEnriched?.name, wantAfterlife, activeCatalogAdvertisedAfterlife, afterlifeRetryNonce, handleSharedSeriesFetched, handleSharedSeriesFailed]);

  const retryAfterlife = useCallback(() => {
    const runName = activeRunEnriched?.name ?? frameRef.current?.runName;
    if (runName) clearAfterlifeCache(runName);
    setAfterlifeRetryNonce((n) => n + 1);
  }, [activeRunEnriched?.name]);

  const machineDisplay = useMemo(
    () => resolveMachineDayDisplay(afterlifeLoad, effectiveAfterlifeDay, frame?.score ?? 0, activeRunEnriched?.afterlifeLastScore),
    [afterlifeLoad, effectiveAfterlifeDay, frame?.score, activeRunEnriched?.afterlifeLastScore],
  );

  const scrubAfterlifeDay = useCallback((d: number) => {
    const total = Math.max(1, frameRef.current?.totalDays ?? stateRef.current.day);
    const maxA = activeRunEnriched?.afterlifeLastDay ?? afterlifeSeries?.lastDay ?? 400;
    const clamped = Math.max(total + 1, Math.min(maxA, Math.round(d)));
    setAfterlifeDay(clamped);
    // Keep the 3D city honestly anchored at Day 100 and clear any Act I agent/building selection cleanly — preserving user play/pause state!
    patchState({ day: total, selectedSeat: null, selectedPolicyId: null, selectedBuilding: null, selectedCartId: null });
  }, [activeRunEnriched?.afterlifeLastDay, afterlifeSeries?.lastDay, patchState]);

  const validAfterlifeSeries = useMemo(
    () => (isValidAfterlifeSeries(afterlifeSeries) ? afterlifeSeries : null),
    [afterlifeSeries],
  );
  const afterlifeInvalid = Boolean(afterlifeSeries && !validAfterlifeSeries);
  const effectiveLoadedSeriesMap = useMemo(() => {
    const map = new Map<string, AfterlifeSeries>();
    for (const [k, v] of Object.entries(sharedAfterlifeByRun)) map.set(k, v);
    const activeName = activeRunEnriched?.name ?? frame?.runName ?? null;
    if (activeName && afterlifeSeries) map.set(activeName, afterlifeSeries);
    return map;
  }, [sharedAfterlifeByRun, activeRunEnriched?.name, frame?.runName, afterlifeSeries]);
  const activeAfterlifeUnavailable: UnavailableContinuationInfo | null = useMemo(() => {
    if (afterlifeLoad.status === "error") {
      return { kind: "error", message: afterlifeLoad.error || "Continuation load failed" };
    }
    if (afterlifeLoad.status === "missing" && activeCatalogAdvertisedAfterlife) {
      return { kind: "missing", message: "HTTP 404 continuation missing" };
    }
    const activeName = activeRunEnriched?.name ?? frame?.runName ?? null;
    if (afterlifeLoad.status !== "ok" && activeName && failedAfterlifeByRun[activeName]) {
      return failedAfterlifeByRun[activeName]!;
    }
    return null;
  }, [afterlifeLoad, activeCatalogAdvertisedAfterlife, activeRunEnriched?.name, frame?.runName, failedAfterlifeByRun]);
  const effectiveFailedAfterlifeMap = useMemo(() => {
    const map = new Map<string, UnavailableContinuationInfo>();
    for (const [k, v] of Object.entries(failedAfterlifeByRun)) map.set(k, v);
    const activeName = activeRunEnriched?.name ?? frame?.runName ?? null;
    if (activeName) {
      if (activeAfterlifeUnavailable) {
        map.set(activeName, activeAfterlifeUnavailable);
      } else if (afterlifeLoad.status === "ok") {
        map.delete(activeName);
      }
    }
    return map;
  }, [failedAfterlifeByRun, activeRunEnriched?.name, frame?.runName, activeAfterlifeUnavailable, afterlifeLoad.status]);
  const protocolTargetDay =
    activeRunEnriched?.afterlifeTargetDay
    ?? validAfterlifeSeries?.targetDay
    ?? (activeRunEnriched?.isCommunityCity && activeRunEnriched.afterlifeLastDay && activeRunEnriched.afterlifeLastDay > (frame?.totalDays ?? 100)
      ? activeRunEnriched.afterlifeLastDay
      : 400);
  const showEndOfRun = endOfRun || (!!frame && frame.totalDays > 1 && state.day >= frame.totalDays);
  const hudScoreTrack = useMemo(() => {
    const pts: Array<{ day: number; score: number }> = timeline.map((p) => ({ day: p.day, score: p.score }));
    if (validAfterlifeSeries?.points.length) {
      const step = Math.max(1, Math.floor(validAfterlifeSeries.points.length / 24));
      for (let i = 0; i < validAfterlifeSeries.points.length; i += step) {
        const ap = validAfterlifeSeries.points[i]!;
        if (ap.day > (pts[pts.length - 1]?.day ?? 100)) pts.push({ day: ap.day, score: ap.score });
      }
      const lastAp = validAfterlifeSeries.points[validAfterlifeSeries.points.length - 1]!;
      if (lastAp.day > (pts[pts.length - 1]?.day ?? 100)) pts.push({ day: lastAp.day, score: lastAp.score });
    }
    return pts;
  }, [timeline, validAfterlifeSeries]);
  const hudScoreValues = useMemo(() => hudScoreTrack.map((p) => p.score), [hudScoreTrack]);
  const hudScoreCurIdx = useMemo(() => {
    const targetDay = effectiveAfterlifeDay ?? frame?.day ?? state.day;
    if (!hudScoreTrack.length) return 0;
    let best = 0, bestDiff = Infinity;
    for (let i = 0; i < hudScoreTrack.length; i++) {
      const diff = Math.abs(hudScoreTrack[i]!.day - targetDay);
      if (diff < bestDiff) { bestDiff = diff; best = i; }
    }
    return best;
  }, [hudScoreTrack, effectiveAfterlifeDay, frame?.day, state.day]);

  // 1-click guided Tour stops across recorded Act I milestones + Act II continuation
  const tourStops = useMemo(() => {
    const stops: Array<{ era: ObservatoryEra; day: number; label: string }> = [];
    for (const m of (frame?.milestones ?? []).slice(0, 6)) {
      stops.push({ era: "swarm", day: m.day, label: m.title });
    }
    const maxAct1 = frame?.totalDays ?? 100;
    if (!stops.some((s) => s.day === maxAct1)) {
      stops.push({ era: "swarm", day: maxAct1, label: `Day ${maxAct1} Swarm Peak` });
    }
    if (activeRunEnriched?.afterlifeLastDay && activeRunEnriched.afterlifeLastDay > maxAct1) {
      const mid = Math.round((maxAct1 + activeRunEnriched.afterlifeLastDay) / 2);
      stops.push({ era: "machine", day: mid, label: `Machine Day ${mid}` });
      stops.push({ era: "machine", day: activeRunEnriched.afterlifeLastDay, label: `Machine Day ${activeRunEnriched.afterlifeLastDay}` });
    }
    return stops;
  }, [frame?.milestones, frame?.totalDays, activeRunEnriched?.afterlifeLastDay]);

  const stepTour = useCallback(() => {
    if (!tourStops.length) return;
    const nextIdx = (tourIdx + 1) % tourStops.length;
    setTourIdx(nextIdx);
    const stop = tourStops[nextIdx]!;
    if (stop.era === "machine") {
      scrubAfterlifeDay(stop.day);
    } else {
      setAfterlifeDay(null);
      patchState({ day: stop.day, playing: false });
    }
  }, [tourStops, tourIdx, scrubAfterlifeDay, patchState]);

  // ── EX-2 / C3-EX-1 / C3-EX-2: Matched-scale empirical Rival Comparison Overlay, Permalink Restore & Same-Day Model Swap ──
  const pendingSwapRivalRef = useRef<string | null>(null);
  const prevRivalSourceRef = useRef<string>(state.sourceId);
  useEffect(() => {
    const prev = prevRivalSourceRef.current;
    prevRivalSourceRef.current = state.sourceId;
    if (pendingSwapRivalRef.current) {
      const nextRival = pendingSwapRivalRef.current;
      pendingSwapRivalRef.current = null;
      setSelectedRivalId(nextRival !== state.sourceId ? nextRival : null);
      return;
    }
    // Preserve URL-bootstrapped `?rival=...` while initial sourceId settles from `"auto"` to the resolved run.
    if (prev === state.sourceId || prev === "auto") return;
    setSelectedRivalId(null);
  }, [state.sourceId]);

  // C3-EX-2: Resolve `?rival=<runName|__top3_labs__>` once catalog loads.
  useEffect(() => {
    const raw = pendingUrlRivalRef.current;
    if (!raw || !runs.length || !state.sourceId || state.sourceId === "auto") return;
    pendingUrlRivalRef.current = null;
    if (raw === RIVAL_ALL_LABS_ID || raw.toLowerCase() === "top3") {
      setSelectedRivalId(RIVAL_ALL_LABS_ID);
      return;
    }
    const lower = raw.toLowerCase();
    const matched = runs.find(
      (r) => r.id === raw || r.name === raw || r.name.toLowerCase() === lower,
    );
    if (matched && matched.id !== state.sourceId) {
      setSelectedRivalId(matched.id);
    }
  }, [runs, state.sourceId]);

  const rivalOptions = useMemo<RivalComparisonRun[]>(() => {
    const activeN = activeRunEnriched?.agents ?? frame?.agentCount ?? 0;
    const activeLabId = activeRunEnriched?.labId ?? frame?.labId ?? null;
    const realRuns = runs.filter((r) => r.kind === "real" && !r.isSmoke && r.id !== state.sourceId);
    const sameScale = activeN > 0 ? realRuns.filter((r) => (r.agents ?? 0) === activeN) : [];
    const pool = sameScale.length > 0 ? sameScale : realRuns.filter((r) => (r.agents ?? 0) >= 5);
    const enriched = pool.map((r) => enrichRunOption(r));
    enriched.sort((a, b) => (b.finalScore ?? 0) - (a.finalScore ?? 0));

    const hasAct2 = (r: EnrichedRunOption) =>
      (r.afterlifeLastDay ?? 0) > (r.days || 100) && (r.afterlifeLastScore ?? 0) > 0;
    const byAct2Desc = [...enriched]
      .filter(hasAct2)
      .sort((a, b) => (b.afterlifeLastScore ?? 0) - (a.afterlifeLastScore ?? 0));

    // C3-EX-1: Guarantee contrasting frontier labs FIRST with BOTH Act II continuation coverage (e.g. Claude Opus 5.5)
    // AND Day 100 leaders (e.g. Fable 5.2), before filling same-lab siblings.
    const picked: EnrichedRunOption[] = [];
    const pickedIds = new Set<string>();
    const addPicked = (r: EnrichedRunOption) => {
      if (pickedIds.has(r.id)) return false;
      pickedIds.add(r.id);
      picked.push(r);
      return true;
    };
    const seenAct2Labs = new Set<string>();
    const seenD100Labs = new Set<string>();
    const seenModels = new Set<string>();

    // Pass 1A: strongest Act II continuation run from each CONTRASTING lab
    for (const r of byAct2Desc) {
      if (activeLabId && r.labId === activeLabId) continue;
      if (seenAct2Labs.has(r.labId)) continue;
      seenAct2Labs.add(r.labId);
      seenModels.add(r.modelName);
      addPicked(r);
      if (picked.length >= 6) break;
    }
    // Pass 1B: highest Day 100 run from each CONTRASTING lab (if distinct from Pass 1A)
    for (const r of enriched) {
      if (activeLabId && r.labId === activeLabId) continue;
      if (seenD100Labs.has(r.labId)) continue;
      seenD100Labs.add(r.labId);
      seenModels.add(r.modelName);
      addPicked(r);
      if (picked.length >= 9) break;
    }
    // Pass 2: distinct contrasting-lab & same-lab sibling models (preferring Act II runs first)
    for (const r of [...byAct2Desc, ...enriched]) {
      if (picked.length >= 11) break;
      if (seenModels.has(r.modelName)) continue;
      seenModels.add(r.modelName);
      addPicked(r);
    }
    // Pass 3: additional seeds up to 12
    for (const r of enriched) {
      if (picked.length >= 12) break;
      addPicked(r);
    }
    // C7-RF-1: Always include explicitly selected head-to-head rival (even across scales or custom seeds)
    if (selectedRivalId && selectedRivalId !== RIVAL_ALL_LABS_ID && selectedRivalId !== state.sourceId && !pickedIds.has(selectedRivalId)) {
      const explicitMatch = runs.find((r) => r.id === selectedRivalId);
      if (explicitMatch) {
        addPicked(enrichRunOption(explicitMatch));
      }
    }

    return picked.map((r) => {
      const rawSeries = effectiveLoadedSeriesMap.get(r.name);
      const validSeries = isValidAfterlifeSeries(rawSeries) ? rawSeries : null;
      const shortModel = r.modelName.replace(/^Claude\s+/i, "").replace(/^Gemini\s+/i, "").replace(/^GPT-/i, "GPT-");
      const seedSuffix = r.seed ? ` · #${r.seed}` : "";
      return {
        sourceId: r.id,
        runName: r.name,
        label: `${r.modelName}${seedSuffix}`,
        shortLabel: shortModel,
        color: r.labColor || "#e2b466",
        labId: r.labId,
        labName: r.labName,
        agentCount: r.agents ?? activeN,
        act1Points: rivalAct1BySource[r.id] ?? null,
        act2Series: validSeries,
        finalScore: r.finalScore ?? null,
        afterlifeLastScore: validSeries ? validSeries.lastScore : (r.afterlifeLastScore ?? null),
        afterlifeLastDay: validSeries ? validSeries.lastDay : (r.afterlifeLastDay ?? null),
        stallVerified: validSeries ? validSeries.stallVerified === true : r.afterlifeStallVerified === true,
      };
    });
  }, [runs, state.sourceId, selectedRivalId, activeRunEnriched?.agents, activeRunEnriched?.labId, frame?.agentCount, frame?.labId, effectiveLoadedSeriesMap, rivalAct1BySource]);
  rivalOptionsRef.current = rivalOptions;

  useEffect(() => {
    if (!selectedRivalId) {
      setRivalLoading(false);
      return;
    }
    // C3-EX-1: In multi-lab mode, preload BOTH Act I and Act II top distinct-lab representatives so switching acts is instant.
    const targetIds =
      selectedRivalId === RIVAL_ALL_LABS_ID
        ? Array.from(
            new Set([
              ...selectTopDistinctLabRivals(rivalOptions, 3, true).map((r) => r.sourceId),
              ...selectTopDistinctLabRivals(rivalOptions, 3, false).map((r) => r.sourceId),
            ]),
          )
        : [selectedRivalId];
    const targetRuns = targetIds
      .map((id) => runs.find((r) => r.id === id))
      .filter((r): r is RunOption => Boolean(r));
    if (!targetRuns.length) return;
    let alive = true;
    const tasks: Promise<void>[] = [];
    for (const targetRun of targetRuns) {
      if (!rivalAct1BySource[targetRun.id] && !isCorpusOnlyRun(targetRun)) {
        tasks.push(
          loadTimelineSummary(targetRun.id, Math.max(1, targetRun.days || 100))
            .then((pts) => {
              if (!alive || !pts.length) return;
              setRivalAct1BySource((prev) => ({
                ...prev,
                [targetRun.id]: pts.map((d) => ({ day: d.day, score: d.score })),
              }));
            })
            .catch(() => { /* keep honest empty state */ }),
        );
      }
      const hasAfterlifeCatalog = (targetRun.afterlifeLastDay ?? 0) > (targetRun.days || 100);
      if (hasAfterlifeCatalog && !effectiveLoadedSeriesMap.get(targetRun.name)) {
        tasks.push(
          loadRunAfterlifeResult(targetRun.name)
            .then((res) => {
              if (!alive) return;
              if (res.status === "ok" && res.series && isValidAfterlifeSeries(res.series)) {
                handleSharedSeriesFetched([[targetRun.name, res.series]]);
              }
            })
            .catch(() => { /* keep honest empty state */ }),
        );
      }
    }
    if (!tasks.length) {
      setRivalLoading(false);
      return;
    }
    setRivalLoading(true);
    Promise.allSettled(tasks).finally(() => {
      if (alive) setRivalLoading(false);
    });
    return () => { alive = false; };
  }, [selectedRivalId, rivalOptions, runs, rivalAct1BySource, effectiveLoadedSeriesMap, handleSharedSeriesFetched]);

  const handleSelectRivalAtDay = useCallback((rivalSourceId: string, day: number, inAct2: boolean) => {
    const targetRun = runsRef.current.find((r) => r.id === rivalSourceId);
    if (!targetRun) return;
    if (isCorpusOnlyRun(targetRun)) {
      selectRunOption(targetRun);
      return;
    }
    const prevSource = stateRef.current.sourceId;
    const prevIsReal = runsRef.current.some((r) => r.id === prevSource && r.kind === "real");
    pendingSwapRivalRef.current = prevIsReal ? prevSource : null;
    setCorpusNotice(null);
    setFocusMessageId(null);
    const resolved = resolveInitialSource(runsRef.current, targetRun.id);
    const maxAct1 = Math.max(1, targetRun.days || 100);
    const rivalMaxAfter = targetRun.afterlifeLastDay ?? 0;
    if (inAct2 && rivalMaxAfter > maxAct1) {
      const clampedAfter = Math.max(maxAct1 + 1, Math.min(rivalMaxAfter, Math.round(day)));
      patchState({
        sourceId: resolved.sourceId,
        day: maxAct1,
        playing: false,
        selectedSeat: null,
        selectedPolicyId: null,
        selectedCartId: null,
        selectedBuilding: null,
      });
      setAfterlifeDay(clampedAfter);
    } else {
      setAfterlifeDay(null);
      patchState({
        sourceId: resolved.sourceId,
        day: Math.max(1, Math.min(maxAct1, Math.round(day))),
        playing: false,
        selectedSeat: null,
        selectedPolicyId: null,
        selectedCartId: null,
        selectedBuilding: null,
      });
    }
  }, [patchState, selectRunOption]);

  // ── C3-EX-3: Launch curated Strategic Gap Story from RunSelectorFunnel ──
  const handleLaunchStory = useCallback((story: StrategicGapStory) => {
    const targetRun = runsRef.current.find((r) => r.id === story.run.id) ?? story.run;
    if (isCorpusOnlyRun(targetRun)) {
      selectRunOption(targetRun);
      return;
    }
    setStoryActive(false);
    setCorpusNotice(null);
    setFocusMessageId(null);
    const resolved = resolveInitialSource(runsRef.current, targetRun.id);
    const maxAct1 = Math.max(1, targetRun.days || 100);
    const maxAfter = targetRun.afterlifeLastDay ?? 0;
    const nextRival = story.rivalId && story.rivalId !== resolved.sourceId ? story.rivalId : null;
    if (resolved.sourceId === stateRef.current.sourceId) {
      setSelectedRivalId(nextRival);
    } else {
      pendingSwapRivalRef.current = nextRival;
    }
    setProductionOpen(Boolean(story.productionOpen));
    if (story.era === "machine" && maxAfter > maxAct1) {
      const clampedAfter = Math.max(maxAct1 + 1, Math.min(maxAfter, Math.round(story.day)));
      patchState({
        sourceId: resolved.sourceId,
        day: maxAct1,
        view: story.view,
        splitCompare: Boolean(story.splitCompare),
        playing: false,
        selectedSeat: null,
        selectedPolicyId: null,
        selectedCartId: null,
        selectedBuilding: null,
      });
      setAfterlifeDay(clampedAfter);
    } else {
      setAfterlifeDay(null);
      patchState({
        sourceId: resolved.sourceId,
        day: Math.max(1, Math.min(maxAct1, Math.round(story.day))),
        view: story.view,
        splitCompare: Boolean(story.splitCompare),
        playing: false,
        selectedSeat: null,
        selectedPolicyId: null,
        selectedCartId: null,
        selectedBuilding: null,
      });
    }
  }, [patchState, selectRunOption]);

  // C7-RF-1: 1-click Head-to-Head "Compare A vs B" launch from Browse Runs
  const handleCompareRuns = useCallback(
    (runA: RunOption, runB: RunOption) => {
      const targetA = runsRef.current.find((r) => r.id === runA.id) ?? runA;
      const targetB = runsRef.current.find((r) => r.id === runB.id) ?? runB;
      if (isCorpusOnlyRun(targetA)) {
        selectRunOption(targetA);
        return;
      }
      setStoryActive(false);
      setCorpusNotice(null);
      setFocusMessageId(null);
      setArchiveOpen(false);
      setFindingsOpen(false);
      setScoresOpen(false);
      setRunStudioOpen(false);
      setAfterlifeDay(null);
      const resolvedA = resolveInitialSource(runsRef.current, targetA.id);
      const nextRival = targetB.id && targetB.id !== resolvedA.sourceId ? targetB.id : null;
      if (resolvedA.sourceId === stateRef.current.sourceId) {
        setSelectedRivalId(nextRival);
      } else {
        pendingSwapRivalRef.current = nextRival;
      }
      setProductionOpen(true);
      patchState({
        sourceId: resolvedA.sourceId,
        day: resolvedA.defaultDay,
        playing: false,
        selectedSeat: null,
        selectedPolicyId: null,
        selectedCartId: null,
        selectedBuilding: null,
      });
    },
    [patchState, selectRunOption],
  );

  // ── EX-1: Interactive 4-Beat "Why Policies Compound" Story Walkthrough ──
  const applyStoryBeat = useCallback((beatIdx: number) => {
    const safeIdx = Math.max(0, Math.min(STORY_BEAT_IDS.length - 1, beatIdx));
    const beatId = STORY_BEAT_IDS[safeIdx]!;
    const safeTotal = Math.max(1, frameRef.current?.totalDays ?? 100);
    const curMaxAfter = validAfterlifeSeries?.lastDay ?? activeRunEnriched?.afterlifeLastDay ?? 0;
    const canEnterAct2 = !afterlifeInvalid && !activeAfterlifeUnavailable && curMaxAfter > safeTotal;

    if (beatId === "agents-policies") {
      setAfterlifeDay(null);
      setProductionOpen(false);
      const midDay = Math.max(1, Math.min(safeTotal, Math.round(safeTotal * 0.55)));
      patchState({ day: midDay, view: "policies", splitCompare: false, playing: false });
      triggerShowcaseCameraPreset("overview", true);
    } else if (beatId === "division-of-labor") {
      setAfterlifeDay(null);
      setProductionOpen(false);
      patchState({ view: "trade", splitCompare: true, playing: false });
    } else if (beatId === "agents-removed") {
      patchState({ view: "city", splitCompare: false, playing: false });
      if (canEnterAct2) {
        const targetAct2 = Math.max(safeTotal + 1, Math.min(curMaxAfter, Math.round(safeTotal + (curMaxAfter - safeTotal) * 0.55)));
        scrubAfterlifeDay(targetAct2);
        setProductionOpen(true);
      } else {
        setProductionOpen(true);
      }
    } else if (beatId === "compare-models") {
      patchState({ view: "city", splitCompare: false, playing: false });
      setProductionOpen(true);
      if (rivalOptions.length > 0 && !selectedRivalId) {
        const distinct = selectTopDistinctLabRivals(rivalOptions, 3);
        setSelectedRivalId(distinct.length >= 2 ? RIVAL_ALL_LABS_ID : rivalOptions[0]!.sourceId);
      }
    }
  }, [validAfterlifeSeries?.lastDay, activeRunEnriched?.afterlifeLastDay, afterlifeInvalid, activeAfterlifeUnavailable, patchState, triggerShowcaseCameraPreset, scrubAfterlifeDay, rivalOptions, selectedRivalId]);

  const startStoryWalkthrough = useCallback(() => {
    dismissWelcome();
    stopWelcomeTour();
    setHubSection(null);
    setRailMenu("none");
    setShareOpen(false);
    setCraftOpen(false);
    setInfoOpen(false);
    setHelpOpen(false);
    setStoryActive(true);
    setStoryAuto(true);
    setStoryBeatIdx(0);
    applyStoryBeat(0);
  }, [dismissWelcome, stopWelcomeTour, applyStoryBeat]);

  const selectStoryBeat = useCallback((idx: number, manual = true) => {
    const clamped = Math.max(0, Math.min(STORY_BEAT_IDS.length - 1, idx));
    if (manual) setStoryAuto(false);
    setStoryBeatIdx(clamped);
    applyStoryBeat(clamped);
  }, [applyStoryBeat]);

  const closeStoryWalkthrough = useCallback(() => {
    setStoryActive(false);
    setStoryAuto(false);
    patchState({ splitCompare: false, view: "city" });
  }, [patchState]);

  const loadRecordedAct2RunForStory = useCallback(() => {
    const candidates = runsRef.current
      .filter((r) => r.kind === "real" && !r.isSmoke && !isCorpusOnlyRun(r) && (r.afterlifeLastDay ?? 0) > (r.days || 100))
      .sort((a, b) => (b.afterlifeLastScore ?? b.finalScore ?? 0) - (a.afterlifeLastScore ?? a.finalScore ?? 0));
    const best = candidates[0];
    if (!best) {
      openArchiveModal();
      return;
    }
    const maxA = best.afterlifeLastDay ?? 400;
    const midAfter = Math.round(((best.days || 100) + maxA) / 2);
    handleSelectRivalAtDay(best.id, midAfter, true);
    setProductionOpen(true);
  }, [handleSelectRivalAtDay, openArchiveModal]);

  useEffect(() => {
    if (!storyActive || !storyAuto) return;
    if (storyBeatIdx >= STORY_BEAT_IDS.length - 1) return;
    const id = window.setTimeout(() => {
      const next = storyBeatIdx + 1;
      setStoryBeatIdx(next);
      applyStoryBeat(next);
    }, 11000);
    return () => window.clearTimeout(id);
  }, [storyActive, storyAuto, storyBeatIdx, applyStoryBeat]);

  const buildingScaleRatio = useMemo(() => {
    const apiRatio = window.__ERIDU_PROTO__?.getBuildingScaleRatio?.();
    if (apiRatio && apiRatio > 0) return apiRatio;
    if (!frame || !telemetry?.instances) return 1;
    return Math.max(1, Math.round(frame.totalBuildings / Math.max(1, telemetry.instances)));
  }, [frame?.totalBuildings, telemetry?.instances]);
  const vw = viewport.w;
  const vh = viewport.h;
  const splitDividerX = state.splitCompare ? splitRatio * vw : undefined;
  const legendWidth = state.splitCompare ? 252 : state.view === "trade" ? 344 : 284;
  const legendHeight = state.view === "signals" ? 495 : state.view === "trade" ? 470 : 340;
  const hudSafeOpts = {
    hasLegend: state.view !== "city" && !state.splitCompare && leftDrawer === "none" && railMenu === "none" && hubSection === null,
    hasInspector: !!(selectedCartResolved || state.selectedBuilding || selectedAgent),
    hasModal: scoresOpen || archiveOpen || findingsOpen || blueprintStudioOpen || shareOpen || craftOpen || hubSection !== null,
    leftRailWidth: railWidth + 26,
    hasSideDrawer: leftDrawer !== "none" || railMenu !== "none",
    splitDividerX,
    legendWidth,
    legendHeight,
  };
  const policyCountBySeat = useMemo(() => {
    const map = new Map<string, number>();
    if (frame) {
      for (const a of frame.agents) map.set(a.seat, a.policyCount);
    }
    return map;
  }, [frame]);
  const frameIdentityMap = useMemo(
    () => (frame ? buildAgentIdentityMap(frame.agents) : new Map<string, AgentColorIdentity>()),
    [frame],
  );
  const searchMatches = useMemo(() => {
    if (!frame) return [];
    const base = filterAgents(frame.agents, state.searchQuery, 8);
    const q = state.searchQuery.trim().toLowerCase();
    if (!q) return base;
    const seen = new Set(base.map((a) => a.seat));
    const nickMatches = frame.agents.filter((a) => {
      if (seen.has(a.seat)) return false;
      const nick = frameIdentityMap.get(a.seat)?.nickname.toLowerCase() ?? "";
      return nick.includes(q);
    });
    return [...nickMatches, ...base].slice(0, 8);
  }, [frame, frameIdentityMap, state.searchQuery]);
  const splitTags = useMemo(() => splitViewTags(state.view, frame?.day ?? state.day), [state.view, frame?.day, state.day]);
  const replayFromStart = useCallback(() => {
    setAfterlifeDay(null);
    setEndOfRun(false);
    patchState({ day: 1, playing: true });
  }, [patchState]);
  const splitDraggingRef = useRef(false);

  const eventsUnavailable = Boolean(frame?.eventsUnavailable);
  const eventsLoadError = frame?.eventsLoadError ?? null;
  const retryCurrentDay = useCallback(() => {
    clearResearchDayCache(stateRef.current.sourceId, stateRef.current.day);
    setRetryNonce((n) => n + 1);
  }, []);

  const showAfterlifeBanner = false;

  return (
    <div ref={shellRef} data-theme={theme} class={`obs-shell has-topnav${state.cinema ? " cinema" : ""}${state.splitCompare ? " split" : ""}${!state.playing && !state.cinema ? " paused" : ""}${effectiveAfterlifeDay != null ? " in-act2" : ""}${hubSection !== null ? " hub-open" : ""}`}>
      {/* Full-Bleed Daylight 3D City Canvas */}
      <div class="obs-stage">
        <canvas ref={canvasRef} class="obs-canvas" />

        {/* Honest Act II Machine Simulation Banner (deduplicated single status badge; hidden when any major modal is open!) */}
        {showAfterlifeBanner && frame && (() => {
          const vSeries = afterlifeSeries as MaybeValidatedSeries | null;
          const isStalledStop = Boolean(
            vSeries
              ? (vSeries.stallVerified === true && vSeries.lastDay < protocolTargetDay)
              : (activeRunEnriched?.afterlifeStallVerified === true && (activeRunEnriched.afterlifeLastDay ?? protocolTargetDay) < protocolTargetDay),
          );
          const stopDay = vSeries?.lastDay ?? activeRunEnriched?.afterlifeLastDay ?? null;
          const isAlertState = machineDisplay.status === "error" || machineDisplay.status === "invalid" || Boolean(activeAfterlifeUnavailable);
          const validAct2Telemetry = hasValidAfterlifeTelemetry(machineDisplay, validAfterlifeSeries);
          const showClampedPill = Boolean(clampedNotice && !isAlertState && !isStalledStop);
          const showIncompletePill = Boolean(
            !isAlertState && !showClampedPill && vSeries && !vSeries.stallVerified && vSeries.regime === "incomplete",
          );
          return (
            <div class="obs-afterlife-banner" role="status" aria-live="polite">
              <span class="ab-tag">Day {frame.totalDays} 3D Snapshot</span>
              <span class="ab-sep">·</span>
              <span class="ab-main">
                <b>Machine Simulation Day {effectiveAfterlifeDay}</b>
                {` / ${protocolTargetDay}`}
                {isStalledStop && stopDay ? ` · Stopped at D${stopDay}` : ""}{" "}
                <em>{validAct2Telemetry ? "(0 LLM calls)" : "(Machine protocol · 0-LLM)"}</em>
              </span>
              {showClampedPill && <span class="obs-clamped-notice">{clampedNotice}</span>}
              {showIncompletePill && vSeries && (
                <span class="obs-clamped-notice">Incomplete · Last recorded D{vSeries.lastDay}</span>
              )}
              <span class="ab-sep">·</span>
              <span class="ab-metric">
                Score <b data-act2-score="banner">{machineDisplay.dayScoreText}</b>
                {machineDisplay.status === "ok" && machineDisplay.dailyGain != null && (
                  <small> ({machineDisplay.dailyGainText})</small>
                )}
              </span>
              {isAlertState ? (
                <>
                  <span class="obs-clamped-notice" role="alert">
                    {machineDisplay.status === "invalid"
                      ? `Validation failed · ${formatValidationReason(machineDisplay.errorReason)}${vSeries && vSeries.lastDay < protocolTargetDay ? ` (last D${vSeries.lastDay})` : ""}`
                      : activeAfterlifeUnavailable?.kind === "missing"
                        ? "Missing (404)"
                        : "Continuation unavailable"}
                  </span>
                  <button type="button" class="ab-btn primary" onClick={retryAfterlife}>
                    {machineDisplay.status === "invalid" ? "Reload" : "Retry"}
                  </button>
                </>
              ) : machineDisplay.status === "missing" ? (
                <span class="obs-clamped-notice">No post-agent continuation recorded</span>
              ) : (
                <button type="button" class="ab-btn primary" onClick={() => openEconomyModal("trends")}>
                  Trajectory 1→{validAfterlifeSeries?.lastDay ?? activeRunEnriched?.afterlifeLastDay ?? protocolTargetDay}
                </button>
              )}
              <button type="button" class="ab-btn" onClick={() => { setClampedNotice(null); setAfterlifeDay(null); }}>
                Return to D{frame.totalDays}
              </button>
            </div>
          );
        })()}

        {/* Non-Error Corpus-Only Replay Notice (when clicking a tracked-corpus run on a fresh clone without local runs/) */}
        {!state.cinema && corpusNotice && (
          <div class="obs-afterlife-banner" role="status" aria-live="polite" data-corpus-notice="true">
            <span class="ab-tag">Tracked Corpus</span>
            <span class="ab-sep">·</span>
            <span class="ab-main">{corpusNotice}</span>
            <button type="button" class="ab-btn primary" onClick={() => { setCorpusNotice(null); openFindingsModal(); }}>
              Open Findings
            </button>
            <button type="button" class="ab-btn" onClick={() => setCorpusNotice(null)} aria-label="Dismiss corpus notice">
              Dismiss
            </button>
          </div>
        )}

        {/* Explicit Retryable Event-404 Banner (NEVER silently shows fake 0 carts/messages when events HTTP fails!) */}
        {!state.cinema && frame && eventsUnavailable && (
          <div class="obs-events-unavail-banner" role="alert">
            <b>Event data unavailable</b>
            <span>{eventsLoadError || `Day ${frame.day} events could not be loaded. Snapshot score remains intact; event-derived counts are suppressed (—).`}</span>
            <button type="button" class="ab-btn primary" onClick={retryCurrentDay}>
              Retry
            </button>
          </div>
        )}

        {/* Minimal Honest Act II Spatial-Expansion Micro-Caption (hides whenever ANY modal, Production pop-out, Run Spec, OR inspector is open!) */}
        {!state.cinema && !scoresOpen && !findingsOpen && !archiveOpen && !infoOpen && !blueprintStudioOpen && !shareOpen && !productionOpen && hubSection === null && rightInspectorKind === "none" && effectiveAfterlifeDay != null && frame && (
          <div class="obs-act2-canvas-badge" style={`left:${railLeftOffset}px;`} aria-label="Act II autonomous machine economy note">
            {machineDisplay.status === "invalid"
              ? `D${frame.totalDays} Snapshot · Continuation Validation Failed`
              : afterlifeLoad.status === "error"
                ? `D${frame.totalDays} Snapshot · Continuation Unavailable`
                : afterlifeLoad.status === "missing"
                  ? `D${frame.totalDays} Snapshot · No Continuation Recorded`
                  : `Act II · D${effectiveAfterlifeDay} Machine Economy (${machineDisplay.multVsD100Text}) · Illustrative Spatial Expansion (Non-Spatial E2)`}
          </div>
        )}

        {/* Pixel-Locked Draggable Split Compare Divider + Tags (hidden cleanly in Photo Mode!) */}
        {state.splitCompare && !state.cinema && (
          <div class="obs-split-overlay">
            <div
              class="obs-split-divider"
              role="separator"
              aria-orientation="vertical"
              aria-label="Split compare divider"
              aria-valuemin={22}
              aria-valuemax={78}
              aria-valuenow={Math.round(splitRatio * 100)}
              tabIndex={0}
              style={`left:${splitPct}%`}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                e.currentTarget.setPointerCapture(e.pointerId);
                splitDraggingRef.current = true;
                const vw = Math.max(1, window.innerWidth);
                patchState({ splitRatio: clampSplitRatio(e.clientX / vw) });
              }}
              onPointerMove={(e) => {
                if (!splitDraggingRef.current) return;
                e.stopPropagation();
                const vw = Math.max(1, window.innerWidth);
                patchState({ splitRatio: clampSplitRatio(e.clientX / vw) });
              }}
              onPointerUp={(e) => {
                if (splitDraggingRef.current) {
                  splitDraggingRef.current = false;
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                }
              }}
              onPointerCancel={() => { splitDraggingRef.current = false; }}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); patchState({ splitRatio: clampSplitRatio(splitRatio - 0.04) }); }
                else if (e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); patchState({ splitRatio: clampSplitRatio(splitRatio + 0.04) }); }
                else if (e.key === "Home") { e.preventDefault(); e.stopPropagation(); patchState({ splitRatio: 0.22 }); }
                else if (e.key === "End") { e.preventDefault(); e.stopPropagation(); patchState({ splitRatio: 0.78 }); }
              }}
              title="Drag to resize Split Compare panes (Left / Right arrow keys)"
            >
              <span class="obs-split-line" />
              <span class="obs-split-grip" aria-hidden="true">⋮</span>
            </div>
            {!state.cinema && hubSection === null && (
              <>
                <div class="obs-split-tag left" style={`left:calc(${splitPct}% - 12px);top:calc(var(--topnav-bottom, 124px) + 46px);`}>{splitTags.left}</div>
                <div class="obs-split-tag right" style={`left:calc(${splitPct}% + 12px);top:calc(var(--topnav-bottom, 124px) + 46px);`}>{splitTags.right}</div>
                <div class="eridu-split-bar" role="toolbar" aria-label="Split Compare lens switcher">
                  <span class="eridu-split-side-lbl">LEFT: <b>City</b></span>
                  <span class="eridu-split-sep" aria-hidden="true">◧</span>
                  <span class="eridu-split-side-lbl">RIGHT:</span>
                  <div class="eridu-split-lens-group" role="group" aria-label="Right split lens">
                    {(["policies", "signals", "trade", "awake"] as const).map((lid) => {
                      const meta = INFO_VIEWS.find((v) => v.id === lid);
                      const isActive = state.view === lid;
                      return (
                        <button
                          key={lid}
                          type="button"
                          class={`eridu-split-pill${isActive ? " is-active" : ""}`}
                          aria-pressed={isActive}
                          onClick={() => patchState({ view: lid })}
                        >
                          {meta?.short ?? lid}
                        </button>
                      );
                    })}
                  </div>
                  <div class="eridu-split-snap-group" role="group" aria-label="Split position presets">
                    {([0.35, 0.5, 0.65] as const).map((r) => (
                      <button
                        key={r}
                        type="button"
                        class={`eridu-split-snap${Math.abs(splitRatio - r) < 0.04 ? " is-active" : ""}`}
                        onClick={() => patchState({ splitRatio: r })}
                        title={`Snap divider to ${Math.round(r * 100)}%`}
                      >
                        {Math.round(r * 100)}%
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    class="eridu-split-exit"
                    onClick={() => patchState({ splitCompare: false })}
                    title="Exit Split Compare (V)"
                    aria-label="Exit Split Compare"
                  >
                    × Exit
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* Isolated 30Hz Projected District Nameplates & Live Overhead Speech Bubbles (ZERO PrototypeApp root re-renders!) */}
        <ProjectedOverlaysHost
          store={overlayStoreRef.current}
          showLabels={state.showLabels}
          showSpeechBubbles={state.showSpeechBubbles}
          cinema={state.cinema}
          infoOpen={infoOpen}
          effectiveAfterlifeDay={effectiveAfterlifeDay}
          vw={vw}
          vh={vh}
          hudSafeOpts={hudSafeOpts}
          policyCountBySeat={policyCountBySeat}
          frame={frame}
          levelPreviewOverride={state.levelPreviewOverride ?? null}
          onJumpToSeat={jumpToSeat}
          onDismissArcCallout={() => sceneRef.current?.clearPinnedOverlayArc()}
        />
      </div>

      {/* Honest Error Recovery Card (NEVER silently replaces a broken real run with synthetic!) */}
      {loadError && (
        <div class="obs-error-card" role="alert">
          <h3>Could not load recorded simulation</h3>
          <p>
            Requested run <code>{loadError.runId}</code> (Day <code>{loadError.day}</code>) failed to load: {loadError.message}
          </p>
          <p>Real runs are never silently substituted with synthetic benchmarks.</p>
          <div class="obs-error-actions">
            <button type="button" class="primary" onClick={retryCurrentDay}>
              Retry
            </button>
            <button type="button" onClick={openArchiveModal}>
              Open Archive
            </button>
          </div>
        </div>
      )}
      {error && !loadError && <div class="obs-error" role="alert">{error}</div>}
      {loading && !frame && !error && !loadError && <div class="obs-loading">Loading ERiDU v11 observatory…</div>}

      {/* Photo / Showcase Mode: Whisper-subtle restore badge + Capture PNG (excluded from canvas-only captureSnapshotPng!) */}
      {state.cinema && (
        <div class="obs-cinema-bar" style="position:fixed;right:16px;bottom:14px;z-index:15;display:inline-flex;gap:8px;align-items:center;">
          <button
            type="button"
            class={`obs-cinema-exit subtle-pill${cinemaToastFaded ? " faded" : ""}`}
            style="position:static;"
            onClick={captureStill}
            title="Save clean PNG snapshot"
            aria-label="Capture PNG"
          >
            <span>Capture PNG</span>
          </button>
          <button
            type="button"
            class={`obs-cinema-exit subtle-pill${cinemaToastFaded ? " faded" : ""}`}
            style="position:static;"
            onClick={() => patchState({ cinema: false })}
            title="Restore UI (H, Tab, or Escape)"
            aria-label="Photo Mode — Press H to restore UI"
          >
            <img src={resolvePublicUrl("/brand/eridu-sunburst-128.png")} alt="" class="obs-cinema-ico" />
            <span><b>Photo Mode</b> · Press H to restore UI</span>
          </button>
        </div>
      )}

      {/* Minimal Game-UI HUD Overlay */}
      {!state.cinema && (
        <div class="obs-hud">
          {/* Collapsible Cyber-Sumer × Liquid Glass Top Command Bar (Agents Playing ↔ Only Policies & Signals Remain; hidden cleanly behind full-screen modals!) */}
          {hubSection === null && !findingsOpen && !scoresOpen && !archiveOpen && !blueprintStudioOpen && (
            <TopNavigationBar
              activeRun={activeRunEnriched ?? null}
              day={frame?.day ?? state.day}
              totalDays={activeLiveStatus.isLiveRun ? activeLiveStatus.targetDays : (frame?.totalDays ?? 100)}
              agentCount={frame?.agentCount ?? 0}
              act1Score={frame?.score}
              effectiveAfterlifeDay={effectiveAfterlifeDay}
              protocolTargetDay={protocolTargetDay}
              machineDisplay={machineDisplay}
              afterlifeTelemetryValid={hasValidAfterlifeTelemetry(machineDisplay, validAfterlifeSeries)}
              onRetryAfterlife={retryAfterlife}
              onOpenRunSelector={openArchiveModal}
              runSelectorOpen={archiveOpen}
              runLoadError={loadError ? `Load failed · ${loadError.runId}` : null}
              hubSection={hubSection}
              onOpenCitizens={() => toggleHubSection("citizens", false)}
              onOpenNetworks={() => toggleHubSection("messages", false)}
              onOpenRunSpec={() => { setInfoOpen((v) => !v); setScoresOpen(false); setArchiveOpen(false); setFindingsOpen(false); }}
              runSpecOpen={infoOpen}
              onOpenEconomy={() => openEconomyModal(effectiveAfterlifeDay != null ? "trends" : "overview")}
              economyOpen={scoresOpen}
              zoom={telemetry?.detectedZoom ?? state.zoom}
              onZoom={triggerZoom}
              agents={frame?.agents ?? []}
              identityMap={frameIdentityMap}
              onFocusAgent={jumpToSeat}
              selectedSeat={state.selectedSeat}
              searchQuery={state.searchQuery}
              onSearchQueryChange={(q) => patchState({ searchQuery: q })}
              searchInputRef={searchInputRef}
              theme={theme}
              onToggleTheme={toggleTheme}
              levelPreviewOverride={state.levelPreviewOverride ?? null}
              hubOpen={hubSection !== null}
              isLiveRun={activeLiveStatus.isLiveRun}
              liveCommittedDays={activeLiveStatus.committedDays}
              liveTargetDays={activeLiveStatus.targetDays}
              activeLiveCount={activeLiveCount}
              onOpenNewRun={openNewRunStudio}
            />
          )}

          {/* Antigravity-Style Minimal Rounded-Square Left Icon Rail (click opens, re-click minimizes!) */}
          <nav class="obs-left-rail is-minimal-rail" aria-label="ERiDU Primary Views">
            <button
              type="button"
              class="eridu-rail-emblem has-wordmark"
              onClick={() => {
                setHubSection(null);
                setRailMenu("none");
                setFindingsOpen(false);
                setScoresOpen(false);
                setArchiveOpen(false);
                patchState({ view: "city" });
              }}
              title="Project ERiDU — Return to 3D City"
              aria-label="Project ERiDU Home"
            >
              <img src={resolvePublicUrl("/brand/eridu-sunburst-128.png")} alt="ERiDU" />
              <span class="eridu-rail-wordmark" aria-hidden="true">ERiDU</span>
            </button>

            <div class="eridu-rail-divider" />

            {/* 1. World Lenses */}
            <button
              type="button"
              class={`eridu-rail-tile${railMenu === "lenses" ? " is-active" : ""}${state.view !== "city" ? " has-lens-dot" : ""}`}
              aria-pressed={railMenu === "lenses"}
              onClick={() => {
                setHubSection(null);
                setRailMenu((m) => (m === "lenses" ? "none" : "lenses"));
              }}
              title="World Lenses — City, Trade, Policies, Signals (1–5)"
              aria-label="World Lenses"
            >
              <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
                <path d="M10 3L2.5 7L10 11L17.5 7L10 3Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" />
                <path d="M2.5 10.5L10 14.5L17.5 10.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
                <path d="M2.5 14L10 18L17.5 14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
              <span class="eridu-rail-tip" aria-hidden="true"><b>Lenses</b><kbd>1–5</kbd></span>
            </button>

            {/* 2. Citizens / MMO Agent Civilization Hub */}
            <button
              type="button"
              class={`eridu-rail-tile${hubSection === "citizens" || hubSection === "board" ? " is-active" : ""}`}
              aria-pressed={hubSection === "citizens" || hubSection === "board"}
              onClick={() => toggleHubSection("citizens", false)}
              title="Agent Civilization — Player Cards, Chats & Board (G)"
              aria-label="Agent Civilization"
            >
              <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
                <circle cx="10" cy="6.2" r="3.1" fill="none" stroke="currentColor" stroke-width="1.7" />
                <path d="M4.5 16.8C5.2 13 7.2 11.4 10 11.4C12.8 11.4 14.8 13 15.5 16.8Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" />
              </svg>
              <span class="eridu-rail-tip" aria-hidden="true"><b>Citizens</b><kbd>G</kbd></span>
            </button>

            {/* 3. Networks (Connections, Policy Web & Trade Web — live day-scrubbable!) */}
            <button
              type="button"
              class={`eridu-rail-tile${hubSection === "messages" || hubSection === "policies" || hubSection === "trade" ? " is-active" : ""}`}
              aria-pressed={hubSection === "messages" || hubSection === "policies" || hubSection === "trade"}
              onClick={() => toggleHubSection("messages", false)}
              title="Networks — Connections, Policy Web & Trade Flows"
              aria-label="Interaction Networks"
            >
              <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
                <circle cx="10" cy="4.2" r="2.1" fill="none" stroke="currentColor" stroke-width="1.6" />
                <circle cx="4.6" cy="14.6" r="2.1" fill="none" stroke="currentColor" stroke-width="1.6" />
                <circle cx="15.4" cy="14.6" r="2.1" fill="none" stroke="currentColor" stroke-width="1.6" />
                <path d="M8.8 6L5.8 12.6M11.2 6L14.2 12.6M6.8 14.6H13.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
              </svg>
              <span class="eridu-rail-tip" aria-hidden="true"><b>Networks</b></span>
            </button>

            {/* 4. Research Findings */}
            <button
              type="button"
              class={`eridu-rail-tile${findingsOpen ? " is-active" : ""}`}
              aria-pressed={findingsOpen}
              onClick={() => {
                if (findingsOpen) setFindingsOpen(false);
                else openFindingsModal();
              }}
              title="Research Findings & Scaling Analysis (F)"
              aria-label="Research Findings"
            >
              <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
                <rect x="3" y="3" width="14" height="14" rx="3" fill="none" stroke="currentColor" stroke-width="1.6" />
                <path d="M6.4 12.6L9.4 9.5L11.8 11.4L14.4 7.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
              <span class="eridu-rail-tip" aria-hidden="true"><b>Findings</b><kbd>F</kbd></span>
            </button>

            {/* 5. OpenEridu 3D Blueprint Studio & Skyline Catalog */}
            <button
              type="button"
              class={`eridu-rail-tile obs-rail-tower${blueprintStudioOpen ? " is-active" : ""}`}
              aria-pressed={blueprintStudioOpen}
              onClick={() => {
                if (blueprintStudioOpen) setBlueprintStudioOpen(false);
                else openBlueprintStudio(null);
              }}
              title="3D Blueprint Studio & Skyline Catalog — Inspect & Author Classic ERiDU Landmarks"
              aria-label="3D Blueprint Studio"
            >
              <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
                <path d="M10 2.2L11.4 4.5H13.6V8.4H15.6V17.4H4.4V8.4H6.4V4.5H8.6L10 2.2Z" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linejoin="round" />
                <path d="M7.5 17.4V11.2H12.5V17.4M10 4.5V8.4M6.4 11.2H13.6" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" />
              </svg>
              {(frame?.blueprints?.length ?? 0) > 0 && (
                <span class="obs-rail-badge">{frame!.blueprints!.length}</span>
              )}
              <span class="eridu-rail-tip" aria-hidden="true"><b>Studio</b></span>
            </button>

            {/* 5B. Run Lab — Launch Live Bot Sandbox or Generate CLI / Agent Launch Brief (Shift+N) */}
            <button
              type="button"
              class={`eridu-rail-tile obs-rail-runlab${runStudioOpen ? " is-active" : ""}`}
              aria-pressed={runStudioOpen}
              onClick={() => {
                if (runStudioOpen) setRunStudioOpen(false);
                else openNewRunStudio();
              }}
              title="Run Lab — Launch Live Simulation or Copy Agent Brief (Shift+N)"
              aria-label="Run Lab — New Simulation"
            >
              <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
                <path d="M10 4.2V15.8M4.2 10H15.8" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
              </svg>
              {activeLiveCount > 0 && (
                <span class="eridu-rail-live-dot" aria-label={`${activeLiveCount} live simulation running`} />
              )}
              <span class="eridu-rail-tip" aria-hidden="true"><b>Run Lab</b><kbd>Shift+N</kbd></span>
            </button>

            <div class="eridu-rail-divider" />

            {/* 6. Display & Settings */}
            <button
              type="button"
              class={`eridu-rail-tile${railMenu === "studio" ? " is-active" : ""}`}
              aria-pressed={railMenu === "studio"}
              onClick={() => {
                setHubSection(null);
                setRailMenu((m) => (m === "studio" ? "none" : "studio"));
              }}
              title="Display, Atmosphere & Cache Settings"
              aria-label="Display & Settings"
            >
              <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
                <path d="M4 6H16M4 10H16M4 14H16" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
                <circle cx="7.5" cy="6" r="1.8" fill="currentColor" />
                <circle cx="13" cy="10" r="1.8" fill="currentColor" />
                <circle cx="8.5" cy="14" r="1.8" fill="currentColor" />
              </svg>
              <span class="eridu-rail-tip" aria-hidden="true"><b>Display</b></span>
            </button>
          </nav>

          {/* Rounded Antigravity-Style Lenses Menu */}
          {railMenu === "lenses" && (
            <aside class="eridu-rail-popover" aria-label="World Lenses Menu">
              <div class="eridu-pop-head">
                <h3>World Lenses</h3>
                <button type="button" class="eridu-pop-close" onClick={() => setRailMenu("none")} aria-label="Minimize Lenses">×</button>
              </div>
              <div class="eridu-pop-list">
                {INFO_VIEWS.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    class={`eridu-pop-item${state.view === v.id ? " is-active" : ""}`}
                    onClick={() => {
                      if (v.id === "city" && state.splitCompare) {
                        patchState({ view: "city", splitCompare: false });
                      } else {
                        patchState({ view: v.id });
                      }
                      setRailMenu("none");
                    }}
                  >
                    <span class="eridu-pop-item-ico"><ViewIcon id={v.id} /></span>
                    <span class="eridu-pop-item-text">
                      <b>{v.label}</b>
                      <small>
                        {v.id === "city"
                          ? "Full-color sunlit civilization"
                          : v.id === "trade"
                            ? "Moving routes & Origin/Dest houses"
                            : v.id === "policies"
                              ? "Policy paths & active districts"
                              : v.id === "signals"
                                ? "Cross-agent signal & market links"
                                : "Awake reasoning vs. sleep automation"}
                      </small>
                    </span>
                    <span class="eridu-pop-kbd">{v.key}</span>
                  </button>
                ))}
              </div>
              <div class="eridu-pop-sec-lbl">Compare Mode</div>
              <div class="eridu-pop-list">
                <button
                  type="button"
                  class={`eridu-pop-item${state.splitCompare ? " is-active" : ""}`}
                  onClick={() => {
                    const nextSplit = !state.splitCompare;
                    patchState({
                      splitCompare: nextSplit,
                      view: nextSplit && state.view === "city" ? "trade" : state.view,
                    });
                    setRailMenu("none");
                  }}
                >
                  <span class="eridu-pop-item-ico">◧</span>
                  <span class="eridu-pop-item-text">
                    <b>{state.splitCompare ? "Exit Split Compare" : "Split Compare"}</b>
                    <small>City on left · instant lens bar on right</small>
                  </span>
                  <span class="eridu-pop-kbd">V</span>
                </button>
              </div>
            </aside>
          )}

          {/* Rounded Antigravity-Style Studio & Settings Menu */}
          {railMenu === "studio" && (() => {
            const cStats = getGameCacheStats();
            void cacheResetTick;
            return (
              <aside class="eridu-rail-popover" aria-label="Studio and Settings">
                <div class="eridu-pop-head">
                  <h3>Studio &amp; Settings</h3>
                  <button type="button" class="eridu-pop-close" onClick={() => setRailMenu("none")} aria-label="Minimize Studio">×</button>
                </div>
                <div class="eridu-pop-list">
                  <button type="button" class="eridu-pop-item" onClick={() => { setRailMenu("none"); openBlueprintStudio(null); }}>
                    <span class="eridu-pop-item-ico">🏛</span>
                    <span class="eridu-pop-item-text"><b>3D Blueprint Studio</b><small>Inspect skyscrapers &amp; live ArchCode</small></span>
                  </button>
                  {((frame?.towers?.length ?? 0) > 0 || (frame?.blueprints?.length ?? 0) > 0) && (
                    <button
                      type="button"
                      class={`eridu-pop-item${skylineActive ? " is-active" : ""}`}
                      onClick={() => { setRailMenu("none"); triggerSkylineCamera(); }}
                    >
                      <span class="eridu-pop-item-ico">🌇</span>
                      <span class="eridu-pop-item-text"><b>Skyline Horizon Camera</b><small>Low-angle dramatic tower panorama</small></span>
                    </button>
                  )}
                  <button type="button" class="eridu-pop-item" onClick={() => { setRailMenu("none"); setShareOpen(true); }}>
                    <span class="eridu-pop-item-ico">🔗</span>
                    <span class="eridu-pop-item-text"><b>Share City &amp; Submit PR</b><small>Copy permalink &amp; OpenEridu guide</small></span>
                  </button>
                  <button type="button" class="eridu-pop-item" onClick={() => { setRailMenu("none"); openArchiveModal(); }}>
                    <span class="eridu-pop-item-ico">🗂</span>
                    <span class="eridu-pop-item-text"><b>Simulation Archive</b><small>Switch model runs &amp; seeds</small></span>
                    <span class="eridu-pop-kbd">R</span>
                  </button>
                  <button type="button" class="eridu-pop-item" onClick={() => { setRailMenu("none"); openEconomyModal("overview"); }}>
                    <span class="eridu-pop-item-ico">📈</span>
                    <span class="eridu-pop-item-text"><b>Economy &amp; Trajectory</b><small>Score curves &amp; Act II machine era</small></span>
                    <span class="eridu-pop-kbd">E</span>
                  </button>
                  <button
                    type="button"
                    class={`eridu-pop-item${state.splitCompare ? " is-active" : ""}`}
                    onClick={() => {
                      const nextSplit = !state.splitCompare;
                      patchState({
                        splitCompare: nextSplit,
                        view: nextSplit && state.view === "city" ? "trade" : state.view,
                      });
                    }}
                  >
                    <span class="eridu-pop-item-ico">◧</span>
                    <span class="eridu-pop-item-text"><b>Split Compare</b><small>City left vs. active lens right</small></span>
                    <span class="eridu-pop-kbd">V</span>
                  </button>
                  <button type="button" class="eridu-pop-item" onClick={() => { setRailMenu("none"); captureStill(); }}>
                    <span class="eridu-pop-item-ico">📷</span>
                    <span class="eridu-pop-item-text"><b>Capture Snapshot PNG</b><small>Save crisp 3D city frame</small></span>
                  </button>
                  <button type="button" class="eridu-pop-item" onClick={() => { setRailMenu("none"); patchState({ cinema: true }); }}>
                    <span class="eridu-pop-item-ico">👁</span>
                    <span class="eridu-pop-item-text"><b>Hide HUD (Clean View)</b><small>Press H or Tab to restore</small></span>
                    <span class="eridu-pop-kbd">H</span>
                  </button>
                </div>

                <div class="eridu-pop-sec-lbl">Render Distance</div>
                <div class="eridu-seg-row" role="group" aria-label="Viewer Render Distance">
                  {RENDER_DISTANCE_PRESETS.map((rd: RenderDistancePreset) => {
                    const activeRd = state.renderDistance ?? DEFAULT_RENDER_DISTANCE;
                    const label = rd === "near" ? "Near" : rd === "balanced" ? "Balanced" : rd === "far" ? "Far" : "Ultra";
                    return (
                      <button
                        key={rd}
                        type="button"
                        class={`eridu-seg-btn${activeRd === rd ? " is-active" : ""}`}
                        aria-pressed={activeRd === rd}
                        onClick={() => patchState({ renderDistance: rd })}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>

                <div class="eridu-pop-sec-lbl">Atmosphere &amp; Theme</div>
                <div class="eridu-seg-row" role="group" aria-label="3D Atmosphere Preset">
                  {ATMOSPHERE_PRESET_IDS.map((ap: AtmospherePreset) => {
                    const activeAp = state.atmospherePreset ?? DEFAULT_ATMOSPHERE_PRESET;
                    const label = ap === "golden_hour" ? "Golden" : ap === "mediterranean" ? "Noon" : "Brass Dusk";
                    return (
                      <button
                        key={ap}
                        type="button"
                        class={`eridu-seg-btn${activeAp === ap ? " is-active" : ""}`}
                        aria-pressed={activeAp === ap}
                        onClick={() => patchState({ atmospherePreset: ap })}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>

                <div class="eridu-pop-list" style="margin-top:4px;">
                  <label class="eridu-toggle-row">
                    <span>Dark Sumer-Steampunk UI</span>
                    <input type="checkbox" checked={theme === "dark"} onChange={toggleTheme} />
                  </label>
                  <label class="eridu-toggle-row">
                    <span>Living City VFX (Smoke &amp; Birds)</span>
                    <input type="checkbox" checked={state.livingCity ?? true} onChange={(e) => patchState({ livingCity: (e.currentTarget as HTMLInputElement).checked })} />
                  </label>
                  <label class="eridu-toggle-row">
                    <span>Cinematic Lens (Tilt-Shift)</span>
                    <input type="checkbox" checked={state.cinematicLens ?? false} onChange={(e) => patchState({ cinematicLens: (e.currentTarget as HTMLInputElement).checked })} />
                  </label>
                  <label class="eridu-toggle-row">
                    <span>Brass &amp; Steam Audio Feedback</span>
                    <input
                      type="checkbox"
                      checked={state.soundFeedback ?? false}
                      onChange={(e) => {
                        const on = (e.currentTarget as HTMLInputElement).checked;
                        patchState({ soundFeedback: on });
                        if (on) playSteampunkFeedback(true, "style");
                      }}
                    />
                  </label>
                </div>

                <div class="eridu-pop-sec-lbl">Display</div>
                <div class="eridu-pop-list">
                  <label class="eridu-toggle-row">
                    <span>District Nameplates</span>
                    <input type="checkbox" checked={state.showLabels} onChange={(e) => patchState({ showLabels: (e.currentTarget as HTMLInputElement).checked })} />
                  </label>
                  <label class="eridu-toggle-row">
                    <span>Speech Bubbles</span>
                    <input type="checkbox" checked={state.showSpeechBubbles} onChange={(e) => patchState({ showSpeechBubbles: (e.currentTarget as HTMLInputElement).checked })} />
                  </label>
                  <label class="eridu-toggle-row">
                    <span>3D Agent Pawns</span>
                    <input type="checkbox" checked={state.showAgentPawns} onChange={(e) => patchState({ showAgentPawns: (e.currentTarget as HTMLInputElement).checked })} />
                  </label>
                </div>

                <div class="eridu-pop-sec-lbl">Game Cache</div>
                <div class="eridu-toggle-row" style="cursor:default;">
                  <span>
                    Cached: <b>{cStats.writes}</b> · Hits: <b>{cStats.l3MemoryHits + cStats.l2IndexedDbHits + cStats.l1ServerHits}</b>
                    {` (DB ${cStats.l2IndexedDbHits} · Disk ${cStats.l1ServerHits})`}
                  </span>
                  <button
                    type="button"
                    class="eridu-text-btn"
                    onClick={() => {
                      clearResearchDayCache();
                      setCacheResetTick((t) => t + 1);
                    }}
                  >
                    Clear
                  </button>
                </div>
              </aside>
            );
          })()}

          {/* Full-Screen Cyber-Sumer × Liquid Glass MMO Civilization & Network Hub */}
          {hubSection !== null && frame && (
            <CivilizationHubWithWake
              frame={frame}
              activeSection={hubSection}
              selectedSeat={state.selectedSeat}
              initialOpenChats={hubOpenChats}
              cartFilter={activeCartFilter}
              theme={theme}
              runBase={state.sourceId}
              privateMode={runnerCaps.privateMode}
              onJumpDay={(d) => {
                setFollowingLive(false);
                setAfterlifeDay(null);
                patchState({ day: d, playing: false });
              }}
              onToggleTheme={toggleTheme}
              onCartFilter={(f) => patchState({ cartFilter: f })}
              onChangeSection={(s) => {
                setHubOpenChats(false);
                setHubSection(s);
              }}
              onSelectSeat={(seat) => patchState({ selectedSeat: seat, selectedBuilding: null, selectedCartId: null })}
              onFocusIn3D={(seat) => {
                setHubSection(null);
                patchState({ selectedSeat: seat, selectedBuilding: null, selectedCartId: null });
                sceneRef.current?.focusSeat(seat);
              }}
              onClose={() => {
                setHubSection(null);
                setHubOpenChats(false);
              }}
            />
          )}

          {/* Contextual Info-View Legend Card (shown in 3D analysis lenses when frosted hub & popovers are closed) */}
          {hubSection === null && railMenu === "none" && (leftDrawer === "none" || state.splitCompare) && (
            <InfoViewLegendCard
              view={state.view}
              policyMetric={state.policyMetric}
              cartFilter={activeCartFilter}
              signalFilter={state.signalFilter ?? "all"}
              tradeProducerGood={state.tradeProducerGood ?? "none"}
              showTrafficInAnalysis={state.showTrafficInAnalysis ?? false}
              frame={frame}
              telemetry={telemetry}
              selectedAgentName={selectedAgent?.displayName ?? null}
              splitCompare={state.splitCompare}
              splitRatio={splitRatio}
              railLeftOffset={railLeftOffset}
              rightInspectorKind={rightInspectorKind}
              onMetric={(m) => patchState({ policyMetric: m })}
              onCartFilter={(f) => patchState({ cartFilter: f })}
              onSignalFilter={(f) => patchState({ signalFilter: f })}
              onTradeProducer={(g) => patchState({ tradeProducerGood: g })}
              onToggleTraffic={(show) => patchState({ showTrafficInAnalysis: show })}
              onClose={() => patchState({ view: "city" })}
            />
          )}

          {/* Slim Anchored ERiDU v11 Run Spec & Provenance Popover (hotkey I) */}
          {infoOpen && frame && (
            <SettlementInfoPopover
              frame={frame}
              activeRun={activeRunEnriched}
              timeline={timeline}
              afterlifeSeries={afterlifeSeries}
              afterlifeUnavailable={activeAfterlifeUnavailable}
              currentUrl={currentCanonicalUrl}
              railLeftOffset={216}
              onOpenFindings={openFindingsModal}
              onOpenArchive={openArchiveModal}
              onClose={() => setInfoOpen(false)}
            />
          )}

          {/* Celebratory Brass Toast Banner (Peak-End Rule: non-blocking 2.4s feedback on style switch, L10 city launch, or level-up) */}
          {brassToast && !state.cinema && (
            <div
              key={brassToast.key}
              class="obs-toast-brass"
              role="status"
              aria-live="polite"
              style={brassToast.accentHex ? `--toast-accent:${brassToast.accentHex}` : undefined}
            >
              <span class="obs-toast-pip" aria-hidden="true" />
              <div class="obs-toast-body">
                <small>{brassToast.eyebrow}</small>
                <b>{brassToast.title}</b>
                {brassToast.detail && <span>{brassToast.detail}</span>}
              </div>
            </div>
          )}

          {/* Crisp Floating Classic ERiDU City Craft & OpenEridu Quick Pill: City Craft + Skyline + Studio + Share */}
          {hubSection === null && !findingsOpen && !scoresOpen && !archiveOpen && !blueprintStudioOpen && rightInspectorKind === "none" && frame && (() => {
            const hasSkyscrapers = (frame.towers?.length ?? 0) > 0 || (frame.blueprints?.length ?? 0) > 0;
            const bpCount = frame.blueprints?.length ?? 0;
            const lvlOverride = state.levelPreviewOverride ?? null;
            const liveCityMaxLvl = Math.max(
              1,
              Math.min(
                MAX_BUILDING_LEVEL,
                Math.round(
                  frame.cityTierLevel ??
                    Math.max(
                      frame.castle.level || 1,
                      ...frame.agents.map((a) => a.maxHouseLevel || 1),
                    ),
                ),
              ),
            );
            const shownLvl = lvlOverride ?? liveCityMaxLvl;
            return (
              <div class="obs-openeridu-pill" role="toolbar" aria-label="City Craft, Skyline & Sharing">
                <button
                  type="button"
                  class={`obs-oe-btn obs-oe-craft${craftOpen ? " is-active" : ""}`}
                  style="--style-accent:#d9a24b"
                  onClick={() => {
                    setCraftOpen((v) => !v);
                    setShareOpen(false);
                    setRailMenu("none");
                    setInfoOpen(false);
                  }}
                  aria-expanded={craftOpen}
                  title="ERiDU City Craft — Handcrafted L1→L10 Progression, Road Level Surfacing & L10 Metropolis Showcase"
                >
                  <ClassicTempleIcon size={14} className="obs-oe-style-ico" />
                  <span class="obs-oe-style-lbl">City Craft</span>
                  <em class={`obs-oe-count${lvlOverride != null ? " is-preview" : ""}`}>L{shownLvl}</em>
                </button>
                <span class="obs-oe-sep" aria-hidden="true" />
                {hasSkyscrapers && (
                  <button
                    type="button"
                    class={`obs-oe-btn${skylineActive ? " is-active" : ""}`}
                    onClick={triggerSkylineCamera}
                    title="Dramatic low-angle Skyline Horizon Camera"
                    aria-pressed={skylineActive}
                  >
                    <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                      <path d="M2 13.5H14M4 13.5V7.5H6.2V13.5M6.8 13.5V4L8 2.2L9.2 4V13.5M10 13.5V6.5H12.2V13.5" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" stroke-linecap="round" />
                    </svg>
                    <span>Skyline</span>
                  </button>
                )}
                <button
                  type="button"
                  class="obs-oe-btn"
                  onClick={() => openBlueprintStudio(null)}
                  title="Open 3D Blueprint Studio & Skyline Catalog"
                >
                  <span>Studio</span>
                  {bpCount > 0 && <em class="obs-oe-count">{bpCount}</em>}
                </button>
                <button
                  type="button"
                  class="obs-oe-btn obs-oe-photo"
                  onClick={enterPhotoMode}
                  title="Photo Mode — hide all UI chrome for unobstructed 3D showcase (H)"
                  aria-label="Enter Photo Mode (H)"
                >
                  <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                    <path d="M2.2 5.2h2.2l1-1.6h5.2l1 1.6h2.2a1.2 1.2 0 0 1 1.2 1.2v5.8a1.2 1.2 0 0 1-1.2 1.2H2.2A1.2 1.2 0 0 1 1 12.2V6.4a1.2 1.2 0 0 1 1.2-1.2Z" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" />
                    <circle cx="8" cy="9.2" r="2.3" fill="none" stroke="currentColor" stroke-width="1.35" />
                  </svg>
                  <span class="obs-oe-photo-lbl">Photo</span>
                </button>
                <button
                  type="button"
                  class={`obs-oe-btn primary${shareOpen ? " is-active" : ""}`}
                  onClick={() => { setShareOpen((v) => !v); setCraftOpen(false); setRailMenu("none"); setInfoOpen(false); }}
                  aria-expanded={shareOpen}
                  title="Share Direct Permalink & Submit Your City PR"
                >
                  <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                    <circle cx="12" cy="3.5" r="2" fill="none" stroke="currentColor" stroke-width="1.4" />
                    <circle cx="4" cy="8" r="2" fill="none" stroke="currentColor" stroke-width="1.4" />
                    <circle cx="12" cy="12.5" r="2" fill="none" stroke="currentColor" stroke-width="1.4" />
                    <path d="M5.8 7L10.2 4.5M5.8 9L10.2 11.5" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" />
                  </svg>
                  <span>Share</span>
                </button>
              </div>
            );
          })()}

          {/* Clean, Focused Classic ERiDU City Craft Drawer (Handcrafted L1-L10 Explorer + Road Level Surfacing — ZERO Scrollbar at 1440x900 & 1024x640!) */}
          {craftOpen && hubSection === null && !findingsOpen && !scoresOpen && !archiveOpen && !blueprintStudioOpen && rightInspectorKind === "none" && frame && (() => {
            const activeRoadId: RoadAppearanceId = state.roadAppearance ?? DEFAULT_ROAD_APPEARANCE;
            const activeRoadMeta = ROAD_APPEARANCES.find((r) => r.id === activeRoadId) ?? ROAD_APPEARANCES[0]!;
            const lvlOverride = state.levelPreviewOverride ?? null;
            const liveCityMaxLvl = Math.max(
              1,
              Math.min(
                MAX_BUILDING_LEVEL,
                Math.round(
                  frame.cityTierLevel ??
                    Math.max(
                      frame.castle.level || 1,
                      ...frame.agents.map((a) => a.maxHouseLevel || 1),
                    ),
                ),
              ),
            );
            const shownLvl = lvlOverride ?? liveCityMaxLvl;
            const shownMilestone = BUILDING_LEVEL_MILESTONES[shownLvl - 1] ?? BUILDING_LEVEL_MILESTONES[0]!;
            const shownCart = CART_LEVEL_MILESTONES[shownLvl - 1] ?? CART_LEVEL_MILESTONES[0]!;
            const isMaxCityActive = state.sourceId === CLASSIC_MAXED_CITY_ID || state.sourceId.startsWith("synthetic:max-");
            return (
              <div class="obs-craft-popover" role="dialog" aria-label="ERiDU City Craft — Levels, Roads & Carts">
                <header class="obs-craft-head">
                  <div>
                    <span class="obs-share-eyebrow">ERiDU City Craft</span>
                    <h3>Levels, Roads &amp; Carts</h3>
                  </div>
                  <div class="obs-craft-head-actions">
                    <button
                      type="button"
                      class={`obs-craft-audio-pill${state.soundFeedback ? " is-active" : ""}`}
                      aria-pressed={state.soundFeedback ?? false}
                      title="Toggle tactile brass & steam micro-audio chimes on level & road changes"
                      onClick={() => {
                        const on = !(state.soundFeedback ?? false);
                        patchState({ soundFeedback: on });
                        if (on) playSteampunkFeedback(true, "style");
                      }}
                    >
                      <span aria-hidden="true">{state.soundFeedback ? "🔊" : "🔇"}</span>
                      <span>Audio</span>
                    </button>
                    <button type="button" class="obs-x" onClick={() => setCraftOpen(false)} aria-label="Close City Craft drawer">×</button>
                  </div>
                </header>

                {/* 1. Handcrafted L1 -> L10 Level Progression Explorer */}
                <section class="obs-craft-sec" aria-label="Handcrafted L1 to L10 Level Progression Explorer">
                  <div class="obs-craft-sec-head">
                    <h4>Handcrafted L1–L10 Progression</h4>
                    <div class="obs-craft-mode-pills">
                      <button
                        type="button"
                        class={`obs-craft-mode-btn${lvlOverride == null ? " is-active" : ""}`}
                        aria-pressed={lvlOverride == null}
                        onClick={() => selectLevelPreview(null)}
                      >
                        Live (L{liveCityMaxLvl})
                      </button>
                      <button
                        type="button"
                        class={`obs-craft-mode-btn${lvlOverride === MAX_BUILDING_LEVEL ? " is-active" : ""}`}
                        onClick={() => selectLevelPreview(MAX_BUILDING_LEVEL)}
                      >
                        Apex L10
                      </button>
                    </div>
                  </div>

                  <div class="obs-craft-stepper is-silhouettes" role="group" aria-label="Preview city level 1 to 10">
                    {BUILDING_LEVEL_MILESTONES.map((m) => {
                      const isCur = shownLvl === m.level;
                      const isDone = m.level <= shownLvl;
                      return (
                        <button
                          key={m.level}
                          type="button"
                          class={`obs-craft-step-sil${isDone ? " is-done" : ""}${isCur ? " is-current" : ""}${lvlOverride === m.level ? " is-pinned" : ""}`}
                          aria-pressed={lvlOverride === m.level}
                          onClick={() => selectLevelPreview(m.level)}
                          title={`L${m.level} ${m.title} · ${m.visualUnlock} · Carts: ${CART_LEVEL_MILESTONES[m.level - 1]?.name ?? ""}`}
                        >
                          <LevelSilhouetteGlyph level={m.level} />
                          <span>{m.level}</span>
                        </button>
                      );
                    })}
                  </div>

                  <input
                    type="range"
                    class="obs-craft-slider"
                    min={1}
                    max={MAX_BUILDING_LEVEL}
                    step={1}
                    value={shownLvl}
                    aria-label="Slide city level from 1 to 10"
                    onInput={(e) => selectLevelPreview(Number((e.currentTarget as HTMLInputElement).value))}
                  />

                  <div class="obs-craft-milestone-box">
                    <div class="obs-craft-milestone-top">
                      <span class="obs-lvl-era-pill">
                        <i class="obs-lvl-era-dot" aria-hidden="true" />
                        {shownMilestone.eraTag}
                      </span>
                      <b>L{shownLvl} {shownMilestone.title}</b>
                      <span>Up to {shownMilestone.stories} floors</span>
                    </div>
                    <small class="obs-craft-milestone-sub">{shownMilestone.visualUnlock} · {shownMilestone.throughputNote}</small>
                    <small class="obs-craft-milestone-cart">
                      Carts: <b>L{shownCart.level} {shownCart.name}</b> ({shownCart.propulsion} · {shownCart.speedMult.toFixed(2)}×)
                    </small>
                  </div>

                  <button
                    type="button"
                    class={`obs-craft-launch-btn${isMaxCityActive ? " is-active" : ""}`}
                    onClick={launchClassicMaxedCity}
                    data-launch-classic-metropolis="1"
                  >
                    <ClassicTempleIcon size={15} className="obs-craft-launch-ico" />
                    <span>{isMaxCityActive ? "Maxed L10 Metropolis Active ✓" : "Launch Maxed L10 Eridu Metropolis ↗"}</span>
                  </button>
                </section>

                {/* 2. Road Level Surfacing */}
                <section class="obs-craft-sec" aria-label="Road Level Surfacing">
                  <div class="obs-craft-sec-head">
                    <h4>Road Level Surfacing</h4>
                    <span>{activeRoadMeta.name}</span>
                  </div>
                  <div class="obs-craft-roads" role="group" aria-label="Road level surfacing presets">
                    {ROAD_APPEARANCES.map((road) => {
                      const isSel = activeRoadId === road.id;
                      return (
                        <button
                          key={road.id}
                          type="button"
                          class={`obs-craft-road-btn${isSel ? " is-active" : ""}`}
                          aria-pressed={isSel}
                          onClick={() => selectRoadAppearance(road.id)}
                          title={road.description}
                        >
                          <i class="obs-road-pip" style={`background:${road.accentHex}`} aria-hidden="true" />
                          <span>{road.shortName}</span>
                        </button>
                      );
                    })}
                  </div>
                  <p class="obs-craft-road-desc">{activeRoadMeta.description}</p>
                </section>
              </div>
            );
          })()}

          {/* Share City & OpenEridu PR Submission Popover */}
          {shareOpen && frame && (() => {
            const sub = frame.submission ?? null;
            const isSelfReported = sub?.verifiedStatus === "self_reported";
            const isVerifiedCustom = sub?.verifiedStatus === "verified_custom_mod";
            const isVerifiedVanilla = sub?.verifiedStatus === "verified_vanilla";
            const badgeText = isVerifiedVanilla
              ? "✓ Verified Vanilla"
              : isVerifiedCustom
                ? "✓ Verified Custom Mod"
                : isSelfReported
                  ? "◇ Self-Reported (LLM)"
                  : frame.isSynthetic
                    ? "Synthetic Benchmark"
                    : "Recorded Observatory Run";
            const badgeTitle = isVerifiedVanilla
              ? "Full deterministic replay verified"
              : isVerifiedCustom
                ? "Replayed with declared mods & rules hash"
                : isSelfReported
                  ? "Integrity & ArchCode recompiled; live LLM run not replayed"
                  : "Recorded ERiDU observatory benchmark";
            const badgeCls = isVerifiedVanilla ? "vanilla" : isVerifiedCustom ? "custom" : "official";
            const selfReportedStyle = isSelfReported
              ? "background:rgba(217,119,6,0.18);border:1px solid rgba(245,158,11,0.48);color:#fcd34d;"
              : undefined;
            const shaPreview = sub?.bundleSha256 ?? frame.rulesSha ?? null;
            return (
              <div class="obs-share-popover" role="dialog" aria-label="Share City & Submit PR">
                <header class="obs-share-head">
                  <div>
                    <span class="obs-share-eyebrow">OpenEridu Permalink &amp; Provenance</span>
                    <h3>{sub?.title ?? activeRunEnriched?.displayTitle ?? frame.runName}</h3>
                  </div>
                  <button type="button" class="obs-x" onClick={() => setShareOpen(false)} aria-label="Close Share dialog">×</button>
                </header>

                <div class="obs-share-badges">
                  <span class={`obs-verify-badge ${badgeCls}`} style={selfReportedStyle} title={badgeTitle}>{badgeText}</span>
                  {sub?.author && <span class="obs-share-author">by <b>{sub.author}</b></span>}
                  {shaPreview && <code class="obs-share-sha" title={shaPreview}>SHA {shaPreview.slice(0, 12)}</code>}
                </div>
                {sub && <p class="obs-share-tagline" style="font-size:11.5px;opacity:0.9;">{badgeTitle}</p>}

                {(() => {
                  const subExt = sub as (typeof sub & {
                    modSpecs?: Record<string, { growthFactor?: number; towerValueFactor?: number; act2UpkeepFactor?: number; summary?: string }>;
                  }) | null;
                  const specs = subExt?.modSpecs;
                  if (!specs || Object.keys(specs).length === 0) return null;
                  return (
                    <div class="obs-sky-licensees" style="gap:4px;">
                      <span style="font-weight:700;color:#e2b466;">Declared Custom Mod Rules:</span>
                      {Object.entries(specs).map(([modId, spec]) => (
                        <div key={modId} style="font-size:11px;line-height:1.4;color:#dfd3c2;">
                          <b>{modId}</b>{spec?.summary ? ` — ${spec.summary}` : ""}
                        </div>
                      ))}
                    </div>
                  );
                })()}

                {sub?.tagline && <p class="obs-share-tagline">{sub.tagline}</p>}

                <div class="obs-share-studio-box">
                  <span class="obs-share-lbl">Creator Studio Card, Social &amp; Academic Citation</span>
                  <button
                    type="button"
                    class="obs-share-studio-btn primary is-full"
                    disabled={studioCardBusy}
                    onClick={captureStill}
                    title="Download branded ERiDU Studio Card PNG with live model, day, score & Act II multiplier"
                  >
                    <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                      <path d="M8 2.2v7.4M5 6.8L8 9.8l3-3M2.5 12.6h11" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" />
                    </svg>
                    <span>{studioCardBusy ? "Rendering Card…" : "Download Studio Card (PNG)"}</span>
                  </button>
                  <div class="obs-share-studio-row is-pair">
                    <button
                      type="button"
                      class="obs-share-studio-btn"
                      onClick={copyShareSummary}
                      title="Copy ready-to-paste X / YouTube / educator summary with model score & permalink"
                    >
                      <span>{summaryCopied ? "Summary Copied ✓" : "Copy Share Summary"}</span>
                    </button>
                    <button
                      type="button"
                      class="obs-share-studio-btn"
                      onClick={copyShareBibtex}
                      title="Copy academic BibTeX citation with active run, model, seed, rules SHA & score provenance"
                    >
                      <span>{bibtexCopied ? "Citation Copied ✓" : "Copy Citation (BibTeX)"}</span>
                    </button>
                  </div>
                </div>

                <div class="obs-share-link-box">
                  <label class="obs-share-lbl" for="obs-share-url-input">Direct Permalink (City, Day, Act, Lens, Camera &amp; Seat)</label>
                  <div class="obs-share-url-row">
                    <input
                      id="obs-share-url-input"
                      type="text"
                      readOnly
                      class="obs-share-url-input"
                      value={currentCanonicalUrl}
                      onFocus={(e) => (e.currentTarget as HTMLInputElement).select()}
                    />
                    <button type="button" class="obs-share-copy-btn" onClick={copySharePermalink}>
                      {shareCopied ? "Copied ✓" : "Copy Link"}
                    </button>
                  </div>
                </div>

                <div class={`obs-share-pr-box${sharePrOpen ? " is-open" : ""}`}>
                  <button
                    type="button"
                    class="obs-share-pr-toggle"
                    aria-expanded={sharePrOpen}
                    onClick={() => setSharePrOpen((v) => !v)}
                  >
                    <span class="obs-share-pr-title">Contribute a City via PR</span>
                    <span class="obs-share-pr-meta">3 steps · CI-verified</span>
                    <span class="obs-share-pr-caret" aria-hidden="true">{sharePrOpen ? "▴" : "▾"}</span>
                  </button>
                  {sharePrOpen && (
                    <ol class="obs-share-pr-steps">
                      <li><code>python -m openeridu.cli run --agents 10 --days 100 --slug my-city</code></li>
                      <li><code>python tools/verify_submission.py submissions/my-city</code></li>
                      <li><code>git checkout -b city/my-city &amp;&amp; git add submissions/my-city &amp;&amp; git commit -m "Add my-city" &amp;&amp; gh pr create</code></li>
                    </ol>
                  )}
                </div>
              </div>
            );
          })()}

          {/* Right Contextual Inspector (hidden while full-screen frosted Civilization Hub is open!) */}
          {hubSection === null && !blueprintStudioOpen && (selectedCartResolved ? (
            <CartInspectorCard
              cart={selectedCartResolved.cart}
              frame={frame}
              levelPreviewOverride={state.levelPreviewOverride ?? null}
              status={selectedCartResolved.status}
              dayCaptured={selectedCartResolved.dayCaptured}
              onJumpSeat={jumpToSeat}
              onInspectPolicy={inspectPolicy}
              onPreviewLevel={(lvl) => selectLevelPreview(lvl)}
              onClose={() => patchState({ selectedCartId: null })}
            />
          ) : state.selectedBuilding && frame ? (
            <BuildingInspectorCard
              building={state.selectedBuilding}
              frame={frame}
              levelPreviewOverride={state.levelPreviewOverride ?? null}
              onPreviewLevel={(lvl) => selectLevelPreview(lvl)}
              onFocusBuilding={focusSelectedBuilding}
              onJumpSeat={jumpToSeat}
              onInspectPolicy={inspectPolicy}
              onOpenSettlementInfo={() => setInfoOpen(true)}
              onOpenBlueprintStudio={openBlueprintStudio}
              onClose={() => patchState({ selectedBuilding: null })}
            />
          ) : selectedAgent && frame ? (
            <AgentInspectorDrawer
              agent={selectedAgent}
              frame={frame}
              levelPreviewOverride={state.levelPreviewOverride ?? null}
              onPreviewLevel={(lvl) => selectLevelPreview(lvl)}
              initialTab={characterInitialTab}
              focusMessageId={focusMessageId}
              selectedPolicyId={state.selectedPolicyId}
              onSelectPolicy={(id) => patchState({ selectedPolicyId: id })}
              onJumpSeat={jumpToSeat}
              onFocus={() => sceneRef.current?.focusSeat(selectedAgent.seat)}
              followCam={followAgentCam}
              onToggleFollowCam={() => {
                setFollowAgentCam((prev) => {
                  const next = !prev;
                  if (next) sceneRef.current?.focusSeat(selectedAgent.seat);
                  return next;
                });
              }}
              onOpenPlayerCard={(openChats) => {
                setRailMenu("none");
                setHubOpenChats(Boolean(openChats));
                setHubSection("citizens");
              }}
              runBase={state.sourceId}
              privateMode={runnerCaps.privateMode}
              onJumpDay={(d) => {
                setFollowingLive(false);
                setAfterlifeDay(null);
                patchState({ day: d, playing: false });
              }}
              onClose={() => { setFocusMessageId(null); patchState({ selectedSeat: null, selectedPolicyId: null, selectedBuilding: null, selectedCartId: null }); }}
            />
          ) : null)}

          {/* Non-Blocking First-Visit Orientation Pill (bottom-left above timeline; suppressed in gallery/QA/Photo mode, Story Walkthrough, Tour menu & after dismissal) */}
          {welcomeVisible && !storyActive && !tourMenuOpen && frame && hubSection === null && !findingsOpen && !scoresOpen && !archiveOpen && !blueprintStudioOpen && !productionOpen && rightInspectorKind === "none" && !helpOpen && (() => {
            const maxHorizonDay = Math.max(
              frame.totalDays || 100,
              activeRunEnriched?.afterlifeLastDay ?? 0,
              validAfterlifeSeries?.lastDay ?? 0,
            );
            return (
              <div class="obs-welcome-pill" role="region" aria-label="First-visit orientation">
                <span class="obs-welcome-dot" aria-hidden="true" />
                <p class="obs-welcome-copy">
                  <b>AI agents build &amp; automate this city</b>
                  <span> · Click any building · Scrub Day 1→{maxHorizonDay} · Press <kbd>H</kbd> for Photo Mode</span>
                </p>
                <div class="obs-welcome-actions">
                  <button type="button" class="obs-welcome-btn primary" onClick={startStoryWalkthrough}>
                    4-Beat Story Tour
                  </button>
                  <button type="button" class="obs-welcome-btn" onClick={dismissWelcome}>
                    Got it
                  </button>
                </div>
              </div>
            );
          })()}

          {/* EX-1: Interactive 4-Beat "Why Policies Compound" Story Walkthrough */}
          {storyActive && frame && (() => {
            const safeTotal = Math.max(1, frame.totalDays || 100);
            const totalCarts = frame.carts?.length ?? 0;
            const policyCarts = frame.carts?.filter((c) => c.by === "policy").length ?? 0;
            const storyCtx: StoryWalkthroughContext = {
              modelTitle: activeRunEnriched?.displayTitle ?? frame.displayTitle ?? frame.runName,
              agentCount: frame.agentCount,
              day: frame.day,
              totalDays: safeTotal,
              score: frame.score,
              totalPolicies: frame.totalPolicies,
              asleepCount: frame.asleepCount,
              policyCartSharePct: totalCarts > 0 ? (policyCarts / totalCarts) * 100 : null,
              hasAct2: (activeRunEnriched?.afterlifeLastDay ?? validAfterlifeSeries?.lastDay ?? 0) > safeTotal,
              isShowcaseCity: state.sourceId === CLASSIC_MAXED_CITY_ID || state.sourceId.startsWith("synthetic:max-"),
              act2Day: effectiveAfterlifeDay,
              act2ScoreText: machineDisplay.dayScoreText,
              act2MultText: machineDisplay.multVsD100Text,
              act2StallDay: validAfterlifeSeries?.stallVerified ? validAfterlifeSeries.lastDay : null,
            };
            return (
              <StoryWalkthroughCard
                active={storyActive}
                beatIndex={storyBeatIdx}
                autoAdvancing={storyAuto}
                context={storyCtx}
                productionOpen={productionOpen}
                theme={theme}
                onSelectBeat={(i) => selectStoryBeat(i, true)}
                onPrev={() => selectStoryBeat(storyBeatIdx - 1, true)}
                onNext={() => selectStoryBeat(storyBeatIdx + 1, true)}
                onToggleAuto={() => setStoryAuto((v) => !v)}
                onClose={closeStoryWalkthrough}
                onLoadRecordedAct2Run={loadRecordedAct2RunForStory}
                onOpenFindings={() => { setStoryActive(false); openFindingsModal(); }}
                onOpenBrowseRuns={() => { setStoryActive(false); openArchiveModal(); }}
              />
            );
          })()}

          {/* Discreet One-Line Shortcuts Pill (toggled via Shortcuts / ?) */}
          {helpOpen && (
            <div class="obs-controls-hint" role="status" aria-label="Keyboard shortcuts">
              <span><b>WASD</b> pan · <b>Right-drag</b> orbit · <b>Space</b> play · <b>R</b> archive · <b>Shift+N</b> Run Lab · <b>F</b> findings · <b>G</b> agents · <b>E</b> economy · <b>V</b> split · <b>/</b> search · <b>H</b> Photo Mode</span>
              <button type="button" class="obs-x" onClick={() => setHelpOpen(false)} aria-label="Dismiss shortcuts">×</button>
            </div>
          )}

          {/* Monumental Cyber-Sumer Bottom Timeline Deck + Pop-Out Economic Production Bars + Agents Removed Shifter */}
          {(() => {
            const transportDisabled = Boolean(loadError || !frame);
            const safeTotal = Math.max(1, frame?.totalDays ?? state.day);
            // Use authoritative requested `state.day` (clamped) for the timeline head so scrubbing uncached days NEVER snaps back while loading!
            const curAct1Day = Math.max(1, Math.min(safeTotal, state.day));
            const canAct2 = !afterlifeInvalid && !activeAfterlifeUnavailable;
            const maxAfter = canAct2 ? (validAfterlifeSeries?.lastDay ?? activeRunEnriched?.afterlifeLastDay ?? safeTotal) : safeTotal;
            const continuation = resolveDeckContinuation({
              hasAfterlifeAct: (activeRunEnriched?.afterlifeLastDay ?? 0) > safeTotal,
              loadStatus: afterlifeLoad.status,
              validSeries: validAfterlifeSeries,
              invalidReasonText: afterlifeInvalid
                ? formatValidationReason((afterlifeSeries as MaybeValidatedSeries | null)?.malformedReason)
                : null,
              unavailable: activeAfterlifeUnavailable,
            });
            const chip = formatDockMachineChipBadge(
              {
                finalScore: resolveAuthoritativeDay100Score(activeRunEnriched?.finalScore, frame?.day, frame?.totalDays, frame?.score, timeline),
                afterlifeLastDay: activeRunEnriched?.afterlifeLastDay,
                afterlifeTargetDay: activeRunEnriched?.afterlifeTargetDay,
                afterlifeLastScore: activeRunEnriched?.afterlifeLastScore,
                afterlifeRegime: activeRunEnriched?.afterlifeRegime,
                afterlifeStallVerified: activeRunEnriched?.afterlifeStallVerified,
                isCommunityCity: activeRunEnriched?.isCommunityCity,
              },
              afterlifeSeries,
            );
            return (
              <BottomTimelineDeck
                dockRef={dockRef}
                theme={theme}
                sourceId={state.sourceId}
                currentDay={curAct1Day}
                totalDays={safeTotal}
                afterlifeDay={effectiveAfterlifeDay}
                timeline={timeline}
                milestones={frame?.milestones ?? []}
                frame={frame}
                currentScore={frame?.score}
                playing={state.playing}
                speed={state.speed}
                speeds={SPEEDS}
                transportDisabled={transportDisabled}
                playDisabled={afterlifeDay != null && (afterlifeInvalid || Boolean(activeAfterlifeUnavailable))}
                canStepBack={!transportDisabled && !(afterlifeDay == null && curAct1Day <= 1)}
                canStepForward={
                  !transportDisabled &&
                  !(afterlifeDay != null
                    ? (afterlifeInvalid || Boolean(activeAfterlifeUnavailable) || afterlifeDay >= (validAfterlifeSeries?.lastDay ?? activeRunEnriched?.afterlifeLastDay ?? afterlifeDay))
                    : curAct1Day >= Math.max(1, (canAct2 ? (validAfterlifeSeries?.lastDay ?? activeRunEnriched?.afterlifeLastDay) : null) ?? safeTotal))
                }
                loadFailed={Boolean(loadError && !frame)}
                onTogglePlay={() => {
                  if (transportDisabled || (afterlifeDay != null && (afterlifeInvalid || Boolean(activeAfterlifeUnavailable)))) return;
                  togglePlayback();
                }}
                onSetSpeed={(spd) => patchState({ speed: spd })}
                onStepBack={() => {
                  if (transportDisabled) return;
                  if (afterlifeDay != null) {
                    if (afterlifeDay <= safeTotal + 1) setAfterlifeDay(null);
                    else setAfterlifeDay(afterlifeDay - 1);
                  } else {
                    const nextDay = Math.max(1, curAct1Day - 1);
                    if (activeLiveStatus.isLiveRun && nextDay < activeLiveStatus.committedDays) {
                      setFollowingLive(false);
                    }
                    patchState({ day: nextDay, playing: false });
                  }
                }}
                onStepForward={() => {
                  if (transportDisabled) return;
                  if (afterlifeDay != null) {
                    if (canAct2 && afterlifeDay < maxAfter) setAfterlifeDay(afterlifeDay + 1);
                  } else if (curAct1Day >= safeTotal && canAct2 && maxAfter > safeTotal) {
                    scrubAfterlifeDay(safeTotal + 1);
                  } else {
                    const maxAct1 = activeLiveStatus.isLiveRun ? activeLiveStatus.committedDays : safeTotal;
                    patchState({ day: Math.min(maxAct1, curAct1Day + 1), playing: false });
                  }
                }}
                tourCount={tourStops.length}
                tourIndex={tourIdx}
                onStepTour={stepTour}
                onSelectCameraPreset={triggerShowcaseCameraPreset}
                activeCameraPreset={activeCameraPreset}
                onTourMenuOpenChange={setTourMenuOpen}
                onStartStoryWalkthrough={startStoryWalkthrough}
                storyWalkthroughActive={storyActive}
                rivalOptions={rivalOptions}
                selectedRivalId={selectedRivalId}
                onSelectRivalId={setSelectedRivalId}
                onSelectRivalAtDay={handleSelectRivalAtDay}
                rivalLoading={rivalLoading}
                isLiveRun={activeLiveStatus.isLiveRun}
                committedDays={activeLiveStatus.committedDays}
                targetDays={activeLiveStatus.targetDays}
                followingLive={followingLive}
                onToggleFollowLive={handleToggleFollowLive}
                onFollowLiveChange={setFollowingLive}
                canTriggerAfterlife={Boolean(
                  runnerCaps.localRunner &&
                  runnerCaps.pythonAvailable &&
                  activeRunEnriched &&
                  activeRunEnriched.kind === "real" &&
                  !activeRunEnriched.isCommunityCity &&
                  !activeLiveStatus.isLiveRun &&
                  /^runs\/[^/]+\/export\/?$/i.test(state.sourceId) &&
                  !activeRunEnriched.afterlifeLastDay &&
                  !validAfterlifeSeries,
                )}
                afterlifeTriggerRunning={Boolean(
                  activeRunEnriched &&
                  runnerJobs.some(
                    (j) =>
                      j.mode === "afterlife" &&
                      j.runId.toLowerCase() === activeRunEnriched.name.toLowerCase() &&
                      (j.status === "starting" || j.status === "running" || j.status === "exporting"),
                  ),
                )}
                onTriggerAfterlife={handleTriggerAfterlife}
                showReplay={showEndOfRun}
                onReplay={replayFromStart}
                continuation={continuation}
                afterlifeLastDay={activeRunEnriched?.afterlifeLastDay}
                protocolTargetDay={protocolTargetDay}
                machineDisplay={machineDisplay}
                machineChip={{ text: chip.text, cls: chip.cls }}
                llmCallsText={hasValidAfterlifeTelemetry(machineDisplay, validAfterlifeSeries) ? "0" : "—"}
                onScrubDay={(d) => {
                  setClampedNotice(null);
                  setAfterlifeDay(null);
                  lastAct1AdvanceTsRef.current = performance.now();
                  if (activeLiveStatus.isLiveRun) {
                    setFollowingLive(d >= activeLiveStatus.committedDays);
                  }
                  // Preserve user `playing` state cleanly when scrubbing (dragging already suspends timer via `onScrubbingChange`)!
                  patchState({ day: d });
                }}
                onScrubAfterlifeDay={scrubAfterlifeDay}
                onExitAgentsRemoved={() => {
                  setClampedNotice(null);
                  setAfterlifeDay(null);
                  patchState({ day: safeTotal, playing: false });
                }}
                onScrubbingChange={handleScrubbingChange}
                onRetryAfterlife={retryAfterlife}
                onOpenEconomy={() => openEconomyModal(effectiveAfterlifeDay != null ? "trends" : "overview")}
                productionOpen={productionOpen}
                onProductionOpenChange={setProductionOpen}
                showcaseBadgeLabel={
                  state.sourceId === CLASSIC_MAXED_CITY_ID || state.sourceId.startsWith("synthetic:max-")
                    ? (state.levelPreviewOverride != null
                        ? `L${state.levelPreviewOverride} Architectural Preview`
                        : curAct1Day >= 96
                          ? "L10 Metropolis Showcase"
                          : `Day ${curAct1Day} · L${Math.min(10, 1 + Math.floor(((Math.max(1, curAct1Day) - 1) / 94) * 9))} Showcase`)
                    : null
                }
                resetKey={`${state.view}|${scoresOpen ? 1 : 0}|${archiveOpen ? 1 : 0}|${findingsOpen ? 1 : 0}|${state.cinema ? 1 : 0}`}
              />
            );
          })()}

          {/* OpenEridu 3D Blueprint Studio & Skyline Catalog Modal */}
          {blueprintStudioOpen && frame && (
            <BlueprintStudioModal
              frame={frame}
              initialBlueprintId={blueprintStudioInitialId}
              activeStyle={state.architecturalStyle ?? DEFAULT_ARCHITECTURAL_STYLE}
              theme={theme}
              onClose={() => setBlueprintStudioOpen(false)}
            />
          )}

          {/* ERiDU v11 Listing-Search Funnel Run Selector Modal (hotkey R) */}
          {archiveOpen && (
            <RunSelectorFunnel
              runs={runs}
              activeSourceId={state.sourceId}
              enrichRun={enrichRunOption}
              resolveDisplay={(r) => resolveArchiveRunDisplay(r, effectiveLoadedSeriesMap.get(r.name), effectiveFailedAfterlifeMap.get(r.name))}
              buildRunLink={(name) => buildDeepLinkUrl(`${location.origin}${location.pathname}`, { run: name })}
              catalogError={catalogError}
              onRetryCatalog={() => setCatalogRetryNonce((n) => n + 1)}
              onSelectRun={selectRunOption}
              onCompareRuns={handleCompareRuns}
              onLaunchStory={handleLaunchStory}
              onSelectClassicMetropolis={launchClassicMaxedCity}
              onOpenNewRun={openNewRunStudio}
              activeLiveCount={activeLiveCount}
              onOpenFindings={openFindingsModal}
              onClose={() => setArchiveOpen(false)}
              theme={theme}
            />
          )}

          {/* Cycle 5/6: Non-Blocking New Run Studio Slide-Over Drawer (hotkey Shift+N) */}
          <NewRunStudio
            open={runStudioOpen}
            theme={theme}
            capabilities={runnerCaps}
            existingRunNames={existingRunNames}
            initialConfig={studioInitialConfig}
            activeCityTemplate={activeCityTemplate}
            onClose={() => setRunStudioOpen(false)}
            onJobStarted={handleJobStarted}
            onWatchRun={handleWatchLiveRun}
            onRefreshCatalog={handleRefreshCatalog}
          />

          {/* Cycle 5/6: Trigger-and-Detach Live Activity Pill & Log-Tail Drawer (0px when idle; collapsed pill suppressed while Economic Production is open!) */}
          {!runStudioOpen && hubSection === null && !findingsOpen && !scoresOpen && !archiveOpen && !blueprintStudioOpen && (
            <LiveActivityDock
              jobs={runnerJobs}
              liveRuns={liveCatalogRuns}
              activeRunName={activeRunEnriched?.name ?? frame?.runName ?? null}
              theme={theme}
              localRunnerAvailable={runnerCaps.localRunner}
              suppressCollapsedPill={productionOpen || Boolean(state.selectedSeat) || Boolean(state.selectedBuilding) || Boolean(state.selectedCartId)}
              onExpandedChange={setDockExpanded}
              onWatchRun={handleWatchLiveRun}
              onOpenFinalRun={handleOpenFinalRun}
              onStopJob={handleStopJob}
              onRefreshCatalog={handleRefreshCatalog}
              onOpenNewRun={openNewRunStudio}
            />
          )}

          {/* ERiDU v11 Empirical Findings Research Page (hotkey F) */}
          {findingsOpen && (
            <FindingsModal
              runs={runs.filter((r) => !r.isCommunityCity)}
              activeRunName={activeRunEnriched?.name ?? frame?.runName ?? null}
              activeAfterlifeSeries={afterlifeSeries}
              sharedSeriesMap={effectiveLoadedSeriesMap}
              sharedFailedMap={effectiveFailedAfterlifeMap}
              onSeriesFetched={handleSharedSeriesFetched}
              onSeriesFailed={handleSharedSeriesFailed}
              onSelectRun={selectRunOption}
              onClose={() => setFindingsOpen(false)}
            />
          )}

          {/* Unified Visual Economy & Trajectory (1->400) Observatory (hotkey E) */}
          {scoresOpen && frame && (
            <ScoresModal
              sourceId={state.sourceId}
              frame={frame}
              timeline={timeline}
              afterlifeDay={effectiveAfterlifeDay}
              afterlifeLoad={afterlifeLoad}
              catalogAdvertisedAfterlife={activeCatalogAdvertisedAfterlife}
              catalogFinalScore={activeRunEnriched?.afterlifeLastScore ?? null}
              onRetryAfterlife={retryAfterlife}
              initialTab={scoresTab}
              onSelectDay={(d) => { setClampedNotice(null); setAfterlifeDay(null); patchState({ day: d, playing: false }); }}
              onSelectAfterlifeDay={(d) => scrubAfterlifeDay(d)}
              onJumpSeat={(seat) => jumpToSeat(seat)}
              onClose={() => setScoresOpen(false)}
            />
          )}
        </div>
      )}
    </div>
  );
}
