import { PROJECT_ERIDU_VERSION } from "./brand-intro";
/**
 * Project ERiDU · Frontier-Lab Empirical Findings Research Monograph (`FindingsModal`)
 *
 * Publication-grade interactive research suite combining:
 *   - Theme-native Archival Parchment (light) & Nocturnal Folio (dark) typography (`Newsreader`, `Inter`, `IBM Plex Mono`)
 *   - Distinct inline frontier-lab SVG icons & high-contrast lab color families (`ui/lab-brand.tsx`)
 *   - Smooth scrolling monograph with sticky scroll-spy chapter bar & Prev / Next stepping
 *   - Six core research plates:
 *       1. Log-Scale Team Scaling (N = 1, 2, 3, 5, 10, 20)
 *       2. Swarm Synergy & Coordination Tax (σ = per-agent swarm ÷ solo baseline + StewardCastle bot control)
 *       3. Prompt Framing Differences (Standard Collective vs. Cooperative-Contribution Attribution)
 *       4. Autonomous Machine Continuation (Act II · Days 100 -> 400 · 0 LLM Calls)
 *       5. Dynamical Regimes (Day 100 Scale vs. 30-Day Gain Acceleration)
 *       6. Machine Pace (10-Day Relative Growth Strips across all verified continuations)
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { openCachedRun } from "../load";
import { fmtStat, type ModelLabId, type ModelMarkerShape } from "./brand";
import { CORPUS_FACTS, describeLiveCatalogScope } from "./corpus-facts";
import {
  classifyPromptFraming,
  computeBranchComparison,
  computeLogScalingData,
  computePromptFramingData,
  computeSwarmSynergyData,
  computeSyncedBranchDelta,
  DEFAULT_STEWARD_CASTLE_BOT_REF,
  deriveFourDiscoveryQuestions,
  findDefaultRivalRun,
  FULL_SCALING_NS,
  MULTI_AGENT_NS,
  rankCampaignHighlights,
  type BranchAfterlifeSummary,
  type BranchDailyPoint,
  type PromptFramingKind,
  type SyncedAfterlifeCurve,
} from "./findings-analytics";
import { PacePlate } from "./pace-plate";
import { hydrateCorpusRuns, loadRunAfterlifeResult, resolvePublicUrl } from "./run-adapter";
import type { AfterlifeRegime, AfterlifeSeries, RunOption } from "./types";
import { LAB_IDENTITIES, LabIcon, resolveModelChartStyle, SvgLabGlyph } from "./ui/lab-brand";
import { Button, ToggleGroup, ToggleGroupItem } from "./ui/primitives";
import "./findings-modal.css";

export interface FindingsEnrichedRun extends RunOption {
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

export interface FindingsUnavailableInfo {
  kind: "error" | "missing";
  message: string;
}

export interface FindingsRegimeData {
  plotted: Array<{ run: FindingsEnrichedRun; perAgent: number; accel: number; regime: AfterlifeRegime }>;
  excluded: Array<{ run: FindingsEnrichedRun; perAgent: number; regime: AfterlifeRegime; reason: string; badge: string }>;
  labCounts: Map<ModelLabId, number>;
}

export interface FindingsSensitivity {
  total: number;
  primary: { accelerating: number; nearLinear: number; decelerating: number };
  symmetric: { accelerating: number; nearLinear: number; decelerating: number };
  flagshipAccel: number | null;
}

export interface FindingsModalHelpers {
  countRuns: (runs: readonly RunOption[]) => {
    aiLabRuns: FindingsEnrichedRun[];
    aiLabCount: number;
  };
  normalizeUnavailableContinuation: (
    err?: string | FindingsUnavailableInfo | null,
  ) => FindingsUnavailableInfo | null;
  selectFig2RepresentativeRuns: (
    cohortWithAfterlife: readonly FindingsEnrichedRun[],
    loadedSeriesMap?: ReadonlyMap<string, AfterlifeSeries>,
    failedAfterlifeMap?: ReadonlyMap<string, string | FindingsUnavailableInfo>,
  ) => FindingsEnrichedRun[];
  computePublicationExclusionReason: (
    r: FindingsEnrichedRun,
    loadedSeries?: AfterlifeSeries | null,
    loadError?: string | FindingsUnavailableInfo | null,
  ) => string;
  computeFig3RegimeData: (
    cohortWithAfterlife: readonly FindingsEnrichedRun[],
    loadedSeriesMap?: ReadonlyMap<string, AfterlifeSeries>,
    failedAfterlifeMap?: ReadonlyMap<string, string | FindingsUnavailableInfo>,
  ) => FindingsRegimeData;
  computeRegimeSensitivity: (
    cohortWithAfterlife: readonly FindingsEnrichedRun[],
    loadedSeriesMap?: ReadonlyMap<string, AfterlifeSeries>,
    failedAfterlifeMap?: ReadonlyMap<string, string | FindingsUnavailableInfo>,
  ) => FindingsSensitivity;
  formatFig2SeriesStatus: (
    series: Pick<AfterlifeSeries, "regime" | "stallVerified" | "lastDay" | "targetDay" | "multToEnd">,
  ) => {
    effRegime: AfterlifeRegime;
    tooltipRegimeLabel: string;
    legendLabel: string;
    isVerifiedStall: boolean;
    isIncomplete: boolean;
  };
  formatRegimeBadge: (regime?: AfterlifeRegime, lastDay?: number | null) => { label: string; cls: string };
  csvHeader: string;
  buildFindingsCsvRow: (
    r: FindingsEnrichedRun,
    exclusionReason?: string,
    loadedSeries?: AfterlifeSeries | null,
    loadError?: string | FindingsUnavailableInfo | null,
  ) => string;
  buildFindingsJsonRecord: (
    r: FindingsEnrichedRun,
    exclusionReason?: string,
    loadedSeries?: AfterlifeSeries | null,
    loadError?: string | FindingsUnavailableInfo | null,
  ) => Record<string, unknown>;
  buildBibtexCitation: () => string;
}

export interface FindingsModalProps {
  runs: readonly RunOption[];
  activeRunName?: string | null;
  activeAfterlifeSeries?: AfterlifeSeries | null;
  sharedSeriesMap?: ReadonlyMap<string, AfterlifeSeries>;
  sharedFailedMap?: ReadonlyMap<string, string | FindingsUnavailableInfo>;
  onSeriesFetched?: (entries: ReadonlyArray<readonly [string, AfterlifeSeries]>) => void;
  onSeriesFailed?: (entries: ReadonlyArray<readonly [string, FindingsUnavailableInfo]>) => void;
  onSelectRun: (run: RunOption) => void;
  onClose: () => void;
  theme?: "light" | "dark";
  helpers: FindingsModalHelpers;
}

const CHAPTERS = [
  { id: "findings-cmp", num: "00", label: "Comparator" },
  { id: "findings-fig-1", num: "01", label: "Log Scaling" },
  { id: "findings-fig-2", num: "02", label: "Swarm Synergy" },
  { id: "findings-fig-3", num: "03", label: "Prompt Framing" },
  { id: "findings-fig-4", num: "04", label: "Autonomous Era" },
  { id: "findings-fig-5", num: "05", label: "Regime Map" },
  { id: "findings-fig-6", num: "06", label: "Machine Pace" },
] as const;

function SvgMarker({
  shape,
  cx,
  cy,
  r = 4.4,
  fill,
  stroke,
  strokeWidth = 1.3,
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
    return <polygon points={pts} fill={fill} fill-opacity={fillOpacity} stroke={stroke} stroke-width={strokeWidth} />;
  }
  if (shape === "down-triangle") {
    const pts = `${cx - r * 1.05},${cy - r * 0.85} ${cx + r * 1.05},${cy - r * 0.85} ${cx},${cy + r * 1.15}`;
    return <polygon points={pts} fill={fill} fill-opacity={fillOpacity} stroke={stroke} stroke-width={strokeWidth} />;
  }
  if (shape === "square") {
    const s = r * 1.62;
    return <rect x={cx - s / 2} y={cy - s / 2} width={s} height={s} rx="1" fill={fill} fill-opacity={fillOpacity} stroke={stroke} stroke-width={strokeWidth} />;
  }
  if (shape === "diamond") {
    const d = r * 1.22;
    const pts = `${cx},${cy - d} ${cx + d},${cy} ${cx},${cy + d} ${cx - d},${cy}`;
    return <polygon points={pts} fill={fill} fill-opacity={fillOpacity} stroke={stroke} stroke-width={strokeWidth} />;
  }
  if (shape === "cross") {
    const d = r * 0.9;
    return (
      <path
        d={`M${cx - d},${cy - d} L${cx + d},${cy + d} M${cx + d},${cy - d} L${cx - d},${cy + d}`}
        stroke={stroke}
        stroke-width={Math.max(1.8, strokeWidth)}
        stroke-linecap="round"
      />
    );
  }
  return <circle cx={cx} cy={cy} r={r} fill={fill} fill-opacity={fillOpacity} stroke={stroke} stroke-width={strokeWidth} />;
}

/** De-overlap vertical label positions inside [minY..maxY] cleanly. */
function spreadYs(items: Array<{ id: string; y: number }>, minGap: number, minY: number, maxY: number): Map<string, number> {
  const sorted = [...items].sort((a, b) => a.y - b.y);
  const out = new Map<string, number>();
  let prevY = minY - minGap;
  for (const it of sorted) {
    const nextY = Math.max(minY, Math.max(it.y, prevY + minGap));
    out.set(it.id, nextY);
    prevY = nextY;
  }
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

function fmtMult(v: number): string {
  if (!Number.isFinite(v)) return "…";
  if (v >= 10) return `${v.toFixed(1)}×`;
  if (v >= 1) return `${v.toFixed(2)}×`;
  return `${v.toFixed(2)}×`;
}

function fmtPctDelta(pct: number): string {
  if (!Number.isFinite(pct)) return "…";
  const sign = pct >= 0 ? "+" : "";
  return `${sign}${Math.round(pct)}%`;
}

// Module-scope cache so reopening FindingsModal with a sandbox/short-run catalog is instant
let cachedFallbackCorpus: { runs: RunOption[]; series: Record<string, AfterlifeSeries> } | null = null;

export function FindingsModal({
  runs,
  activeRunName,
  activeAfterlifeSeries,
  sharedSeriesMap,
  sharedFailedMap,
  onSeriesFetched,
  onSeriesFailed,
  onSelectRun,
  onClose,
  theme = "light",
  helpers,
}: FindingsModalProps) {
  const isDark = theme === "dark";
  const plotSurfaceBg = isDark ? "#171411" : "#f5efe3";
  const pointRingStroke = isDark ? "#171411" : "#faf6ee";

  // Global monograph controls
  const [activeChapterIdx, setActiveChapterIdx] = useState(0);
  const [methodsOpen, setMethodsOpen] = useState(false);
  const [exclPopoverOpen, setExclPopoverOpen] = useState(false);
  const [labFilter, setLabFilter] = useState<ModelLabId | "all">("all");
  const [rulesCohort, setRulesCohort] = useState<string>("all");
  const [copiedBib, setCopiedBib] = useState(false);
  const [cmpAName, setCmpAName] = useState<string | null>(null);
  const [cmpBName, setCmpBName] = useState<string | null>(null);
  const [cmpDay, setCmpDay] = useState<number>(60);
  const [dailySeriesByRun, setDailySeriesByRun] = useState<Record<string, BranchDailyPoint[]>>({});
  const dailyFetchInFlightRef = useRef<Set<string>>(new Set());

  // Per-figure controls
  const [fig1PerAgent, setFig1PerAgent] = useState(true);
  const [fig1Framing, setFig1Framing] = useState<"standard" | "contrib" | "both">("standard");
  const [fig1HoveredModel, setFig1HoveredModel] = useState<string | null>(null);

  const [fig2Framing, setFig2Framing] = useState<PromptFramingKind>("standard");
  const [fig2Estimator, setFig2Estimator] = useState<"matched_mean" | "median">("matched_mean");
  const [fig2HoveredModel, setFig2HoveredModel] = useState<string | null>(null);

  const [fig3View, setFig3View] = useState<"lift" | "shift">("lift");

  const [fig4Indexed, setFig4Indexed] = useState(false);
  const [fig4Framing, setFig4Framing] = useState<"all" | "standard" | "contrib">("all");
  const [fig4HoveredId, setFig4HoveredId] = useState<string | null>(null);

  const [fig5HoveredRun, setFig5HoveredRun] = useState<string | null>(null);

  // Floating tooltip & cluster picker
  const [hoverTip, setHoverTip] = useState<{
    fig: 1 | 2 | 3 | 4 | 5;
    xPct: number;
    yPct: number;
    labId: ModelLabId;
    title: string;
    detail: string;
    cta?: string;
  } | null>(null);
  const [clusterPicker, setClusterPicker] = useState<{
    fig: 5;
    xPct: number;
    yPct: number;
    items: Array<{ run: FindingsEnrichedRun; meta: string }>;
  } | null>(null);

  // Afterlife fetching state
  const [fetchedSeriesByRun, setFetchedSeriesByRun] = useState<Record<string, AfterlifeSeries>>({});
  const [failedSeriesByRun, setFailedSeriesByRun] = useState<Record<string, FindingsUnavailableInfo>>({});
  const [unavailableAfterlifeCount, setUnavailableAfterlifeCount] = useState(0);
  const [loadingAfterlife, setLoadingAfterlife] = useState(false);

  const inFlightNamesRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);
  const pendingAfterlifeFetchRef = useRef<Promise<void> | null>(null);
  const effectiveSeriesMapRef = useRef<Map<string, AfterlifeSeries>>(new Map());
  const effectiveFailedMapRef = useRef<Map<string, FindingsUnavailableInfo>>(new Map());

  const dialogRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const clusterPickerRef = useRef<HTMLDivElement>(null);
  const cmpRef = useRef<HTMLElement>(null);
  const fig1Ref = useRef<HTMLElement>(null);
  const fig2Ref = useRef<HTMLElement>(null);
  const fig3Ref = useRef<HTMLElement>(null);
  const fig4Ref = useRef<HTMLElement>(null);
  const fig5Ref = useRef<HTMLElement>(null);
  const fig6Ref = useRef<HTMLElement>(null);
  const sectionRefs = [cmpRef, fig1Ref, fig2Ref, fig3Ref, fig4Ref, fig5Ref, fig6Ref];

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Auto-hydrate bundled 199-run corpus when local `runs` prop has 0 complete 100-day AI-lab runs
  const [corpusFallback, setCorpusFallback] = useState<{ runs: RunOption[]; series: Record<string, AfterlifeSeries> } | null>(
    () => cachedFallbackCorpus,
  );
  const needsCorpusFallback = useMemo(
    () => !helpers.countRuns(runs).aiLabRuns.some((r) => r.days >= 100 && r.finalScore > 0),
    [runs, helpers],
  );
  const effectiveRuns = useMemo(() => {
    if (!needsCorpusFallback || !corpusFallback || corpusFallback.runs.length === 0) return runs;
    const seen = new Set(runs.map((r) => r.name));
    const merged = [...runs];
    for (const cr of corpusFallback.runs) {
      if (!seen.has(cr.name)) {
        seen.add(cr.name);
        merged.push(cr);
      }
    }
    return merged;
  }, [runs, needsCorpusFallback, corpusFallback]);

  useEffect(() => {
    if (!needsCorpusFallback || cachedFallbackCorpus) return;
    let cancelled = false;
    void fetch(resolvePublicUrl("/corpus/eridu-all-runs-corpus.json"))
      .then((res) => (res.ok ? res.json() : null))
      .then((doc) => {
        if (cancelled || !doc || !Array.isArray(doc.runs)) return;
        const hydrated = hydrateCorpusRuns(doc) as RunOption[];
        const seriesMap: Record<string, AfterlifeSeries> = {};
        for (const cr of hydrated) {
          const maybe = (cr as RunOption & { afterlifeSeries?: AfterlifeSeries }).afterlifeSeries;
          if (maybe && maybe.points?.length > 0) {
            seriesMap[cr.name] = maybe;
          }
        }
        // Fallback build directly from raw corpus series tuples if hydrateCorpusRuns omitted afterlifeSeries
        for (const raw of doc.runs) {
          if (!raw?.name || seriesMap[raw.name]) continue;
          const tuples = raw.afterlife?.series;
          if (!Array.isArray(tuples) || tuples.length === 0) continue;
          const firstScore = Number(tuples[0]?.[1] ?? 0);
          const lastTuple = tuples[tuples.length - 1];
          const lastDay = Number(lastTuple?.[0] ?? 100);
          const lastScore = Number(lastTuple?.[1] ?? firstScore);
          const d100Score = Number(tuples.find((t: [number, number]) => t[0] === 100)?.[1] ?? raw.score ?? firstScore);
          const d399Score = Number(tuples.find((t: [number, number]) => t[0] === 399)?.[1] ?? lastScore);
          const points = tuples.map(([d, s]: [number, number], idx: number) => ({
            day: Number(d),
            score: Number(s),
            dailyGain: idx > 0 ? Number(s) - Number(tuples[idx - 1][1]) : 0,
          }));
          const gainAt = (d: number) => points.find((p) => p.day === d)?.dailyGain ?? 0;
          const scoreAt = (d: number) => {
            let best = d100Score;
            for (const p of points) {
              if (p.day <= d) best = p.score;
            }
            return best;
          };
          const earlyMeanGain = (scoreAt(130) - scoreAt(100)) / 30;
          const lateMeanGain = (scoreAt(Math.min(399, lastDay)) - scoreAt(Math.max(100, Math.min(399, lastDay) - 30))) / 30;
          const regime = (raw.afterlife?.regime ?? "linear") as AfterlifeRegime;
          const stallVerified = Boolean(raw.afterlife?.stallVerified ?? raw.afterlife?.stall_verified);
          const rawAccel = raw.afterlife?.accelRatio ?? raw.afterlife?.accel_ratio;
          const accelRatio =
            regime === "stalled" || earlyMeanGain <= 0
              ? null
              : rawAccel != null && Number.isFinite(Number(rawAccel))
                ? Number(rawAccel)
                : lateMeanGain / earlyMeanGain;
          seriesMap[raw.name] = {
            runName: raw.name,
            targetDay: Number(raw.afterlife?.to ?? 400),
            lastDay,
            stalledAtCeiling: regime === "stalled",
            stallVerified,
            d100Score,
            d399Score,
            lastScore,
            multToEnd: d100Score > 0 ? lastScore / d100Score : 1,
            gainD101: gainAt(101),
            gainPreEnd: points[points.length - 1]?.dailyGain ?? 0,
            earlyMeanGain,
            lateMeanGain,
            accelRatio,
            regime,
            points,
          };
        }
        cachedFallbackCorpus = { runs: hydrated, series: seriesMap };
        if (!cancelled) {
          setCorpusFallback(cachedFallbackCorpus);
          setFetchedSeriesByRun((prev) => ({ ...seriesMap, ...prev }));
          setActiveChapterIdx(0);
          if (scrollRef.current) scrollRef.current.scrollTop = 0;
        }
      })
      .catch(() => { /* ignore offline/missing corpus */ });
    return () => {
      cancelled = true;
    };
  }, [needsCorpusFallback]);

  // Keyboard navigation: Capture-phase Escape ALWAYS closes picker/modal cleanly
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (clusterPickerRef.current) {
          setClusterPicker(null);
          return;
        }
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    dialogRef.current?.focus();
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  // Live scroll-spy for sticky chapter bar (starts on Chapter 00 Comparator)
  useEffect(() => {
    const root = scrollRef.current;
    if (!root || typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        let bestIdx = -1;
        let bestRatio = 0;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const idx = CHAPTERS.findIndex((c) => c.id === entry.target.id);
          if (idx >= 0 && entry.intersectionRatio > bestRatio) {
            bestRatio = entry.intersectionRatio;
            bestIdx = idx;
          }
        }
        if (bestIdx >= 0) setActiveChapterIdx(bestIdx);
      },
      { root, threshold: [0.15, 0.4, 0.7] },
    );
    for (const ref of sectionRefs) {
      if (ref.current) observer.observe(ref.current);
    }
    return () => observer.disconnect();
  }, [Boolean(effectiveRuns.length), Boolean(corpusFallback)]);

  const jumpToChapter = useCallback((idx: number) => {
    const clamped = Math.max(0, Math.min(CHAPTERS.length - 1, idx));
    setActiveChapterIdx(clamped);
    const target = sectionRefs[clamped]?.current;
    target?.scrollIntoView({ behavior: clamped === 6 ? "instant" : "smooth", block: "start" });
  }, []);

  // ───────────────────── Corpus & Cohort Aggregation ─────────────────────
  const runSummary = useMemo(() => helpers.countRuns(effectiveRuns), [effectiveRuns, helpers]);
  const allAiLabRuns = runSummary.aiLabRuns;
  const aiLabCount = runSummary.aiLabCount;

  const labBreakdown = useMemo(() => {
    const map = new Map<ModelLabId, number>();
    for (const r of allAiLabRuns) {
      if (r.days < 100 || r.finalScore <= 0) continue;
      map.set(r.labId, (map.get(r.labId) ?? 0) + 1);
    }
    return [...map.entries()].sort(
      (a, b) => (LAB_IDENTITIES[a[0]]?.order ?? 99) - (LAB_IDENTITIES[b[0]]?.order ?? 99),
    );
  }, [allAiLabRuns]);

  const rulesCohorts = useMemo(() => {
    const map = new Map<string, { count: number; isContrib: boolean }>();
    for (const r of allAiLabRuns) {
      const key = r.rulesSha ? r.rulesSha.slice(0, 8) : "untagged";
      const cur = map.get(key) ?? { count: 0, isContrib: false };
      cur.count += 1;
      if (classifyPromptFraming(r) === "contrib") cur.isContrib = true;
      map.set(key, cur);
    }
    return [...map.entries()].sort((a, b) => b[1].count - a[1].count);
  }, [allAiLabRuns]);

  const cohortRuns = useMemo(
    () =>
      allAiLabRuns.filter((r) => {
        if (rulesCohort !== "all" && (r.rulesSha ? r.rulesSha.slice(0, 8) : "untagged") !== rulesCohort) {
          return false;
        }
        return true;
      }),
    [allAiLabRuns, rulesCohort],
  );

  const labScopedRuns = useMemo(
    () => (labFilter === "all" ? cohortRuns : cohortRuns.filter((r) => r.labId === labFilter)),
    [cohortRuns, labFilter],
  );

  const completeRuns = useMemo(
    () => labScopedRuns.filter((r) => r.days >= 100 && r.finalScore > 0),
    [labScopedRuns],
  );
  const visibleLabCount = useMemo(
    () => new Set(completeRuns.map((r) => r.labId)).size,
    [completeRuns],
  );
  const standardCompleteCount = useMemo(
    () => completeRuns.filter((r) => classifyPromptFraming(r) === "standard").length,
    [completeRuns],
  );
  const contribCompleteCount = useMemo(
    () => completeRuns.filter((r) => classifyPromptFraming(r) === "contrib").length,
    [completeRuns],
  );

  const cohortWithAfterlife = useMemo(
    () => labScopedRuns.filter((r) => r.afterlifeLastDay != null && r.afterlifeLastDay > 100),
    [labScopedRuns],
  );
  const allCompleteCount = useMemo(
    () => allAiLabRuns.filter((r) => r.days >= 100 && r.finalScore > 0).length,
    [allAiLabRuns],
  );
  const allWithAfterlifeCount = useMemo(
    () => allAiLabRuns.filter((r) => r.afterlifeLastDay != null && r.afterlifeLastDay > 100).length,
    [allAiLabRuns],
  );
  const datasetScope = useMemo(
    () =>
      describeLiveCatalogScope({
        catalogAiLabTotal: allAiLabRuns.length,
        catalogCompleteRuns: allCompleteCount,
        catalogContinuations: allWithAfterlifeCount,
      }),
    [allAiLabRuns.length, allCompleteCount, allWithAfterlifeCount],
  );
  const isUnfilteredCatalog = labFilter === "all" && rulesCohort === "all";

  // Unified loaded afterlife series map
  const effectiveLoadedSeriesMap = useMemo(() => {
    const map = new Map<string, AfterlifeSeries>();
    if (needsCorpusFallback && corpusFallback?.series) {
      for (const [k, v] of Object.entries(corpusFallback.series)) map.set(k, v);
    }
    if (sharedSeriesMap) {
      for (const [k, v] of sharedSeriesMap.entries()) map.set(k, v);
    }
    for (const [k, v] of Object.entries(fetchedSeriesByRun)) map.set(k, v);
    if (activeRunName && activeAfterlifeSeries) map.set(activeRunName, activeAfterlifeSeries);
    effectiveSeriesMapRef.current = map;
    return map;
  }, [needsCorpusFallback, corpusFallback, sharedSeriesMap, fetchedSeriesByRun, activeRunName, activeAfterlifeSeries]);

  const effectiveFailedMap = useMemo(() => {
    const map = new Map<string, FindingsUnavailableInfo>();
    if (sharedFailedMap) {
      for (const [k, v] of sharedFailedMap.entries()) {
        const norm = helpers.normalizeUnavailableContinuation(v);
        if (norm) map.set(k, norm);
      }
    }
    for (const [k, v] of Object.entries(failedSeriesByRun)) map.set(k, v);
    for (const k of effectiveLoadedSeriesMap.keys()) map.delete(k);
    effectiveFailedMapRef.current = map;
    return map;
  }, [sharedFailedMap, failedSeriesByRun, effectiveLoadedSeriesMap, helpers]);

  const fig4Pool = useMemo(
    () =>
      fig4Framing === "all"
        ? cohortWithAfterlife
        : cohortWithAfterlife.filter((r) => classifyPromptFraming(r) === fig4Framing),
    [cohortWithAfterlife, fig4Framing],
  );

  const fig4Targets = useMemo(
    () => helpers.selectFig2RepresentativeRuns(fig4Pool, effectiveLoadedSeriesMap, effectiveFailedMap),
    [fig4Pool, effectiveLoadedSeriesMap, effectiveFailedMap, helpers],
  );

  useEffect(() => {
    const toFetch = fig4Targets.filter(
      (r) => !effectiveLoadedSeriesMap.has(r.name) && !effectiveFailedMap.has(r.name) && !inFlightNamesRef.current.has(r.name),
    );
    if (!toFetch.length) {
      const missingCount = fig4Targets.filter((r) => !effectiveLoadedSeriesMap.has(r.name)).length + effectiveFailedMap.size;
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
        const errEntries: Array<readonly [string, FindingsUnavailableInfo]> = [];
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
  }, [fig4Targets, effectiveLoadedSeriesMap, effectiveFailedMap, onSeriesFetched, onSeriesFailed]);

  const afterlifeCurves = useMemo(() => {
    const out: Array<{ run: FindingsEnrichedRun; series: AfterlifeSeries }> = [];
    for (const run of fig4Targets) {
      if (effectiveFailedMap.has(run.name)) continue;
      const s = effectiveLoadedSeriesMap.get(run.name);
      if (s) out.push({ run, series: s });
    }
    return out;
  }, [fig4Targets, effectiveLoadedSeriesMap, effectiveFailedMap]);

  // ───────────────────── Export Handlers ─────────────────────
  const exclusionReasonOf = (
    r: FindingsEnrichedRun,
    seriesMap?: ReadonlyMap<string, AfterlifeSeries>,
    failMap?: ReadonlyMap<string, string | FindingsUnavailableInfo>,
  ) =>
    helpers.computePublicationExclusionReason(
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
    const lines = labScopedRuns.map((r) =>
      helpers.buildFindingsCsvRow(r, exclusionReasonOf(r, map, failMap), map.get(r.name), failMap.get(r.name)),
    );
    const blob = new Blob([[helpers.csvHeader, ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "eridu-empirical-findings.csv";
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
      version: `Project ERiDU ${PROJECT_ERIDU_VERSION}`,
      generatedAt: new Date().toISOString(),
      datasetScope: datasetScope.isFrozenBenchmark ? "frozen_benchmark" : "live_local_catalog",
      benchmarkCorpusVersion: CORPUS_FACTS.schemaVersion,
      benchmarkCompleteRuns: CORPUS_FACTS.totalCompleteRuns,
      benchmarkContinuations: CORPUS_FACTS.totalContinuations,
      benchmarkExcludedIncompleteRuns: CORPUS_FACTS.excludedIncompleteRuns,
      cohort: rulesCohort,
      labFilter,
      completedAiLabRuns: completeRuns.length,
      incompleteRunsInCatalog: datasetScope.catalogIncompleteRuns,
      standardRuns: standardCompleteCount,
      contribRuns: contribCompleteCount,
      runsWithContinuation: cohortWithAfterlife.length,
      runs: labScopedRuns.map((r) => ({
        ...helpers.buildFindingsJsonRecord(r, exclusionReasonOf(r, map, failMap), map.get(r.name), failMap.get(r.name)),
        promptFraming: classifyPromptFraming(r),
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "eridu-empirical-findings.json";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const copyBibtex = async () => {
    try {
      await navigator.clipboard.writeText(helpers.buildBibtexCitation());
      setCopiedBib(true);
      window.setTimeout(() => setCopiedBib(false), 1800);
    } catch { /* ignore */ }
  };

  const selectAndClose = (run: RunOption) => {
    onSelectRun(run);
    onClose();
  };

  // Grand Campaign Chronicle & Head-to-Head Branch Comparator
  const afterlifeSummaryMap = useMemo(() => {
    const map = new Map<string, BranchAfterlifeSummary>();
    for (const r of allAiLabRuns) {
      const s = effectiveLoadedSeriesMap.get(r.name);
      if (s) {
        map.set(r.name, {
          lastDay: s.lastDay,
          multToEnd: s.multToEnd,
          regime: s.regime,
          stallVerified: s.stallVerified,
        });
      } else if (r.afterlifeLastDay != null && r.afterlifeLastDay > 100) {
        map.set(r.name, {
          lastDay: r.afterlifeLastDay,
          multToEnd: null,
          regime: r.afterlifeRegime ?? null,
          stallVerified: null,
        });
      }
    }
    return map;
  }, [allAiLabRuns, effectiveLoadedSeriesMap]);

  const comparatorPool = useMemo(
    () =>
      [...allAiLabRuns]
        .filter((r) => r.days >= 100 && r.finalScore > 0)
        .sort((a, b) => b.finalScore - a.finalScore),
    [allAiLabRuns],
  );

  const branchA = useMemo(() => {
    if (cmpAName) {
      const found = comparatorPool.find((r) => r.name === cmpAName);
      if (found) return found;
    }
    if (activeRunName) {
      const active = comparatorPool.find((r) => r.name === activeRunName);
      if (active) return active;
    }
    return comparatorPool[0] ?? null;
  }, [cmpAName, activeRunName, comparatorPool]);

  const branchB = useMemo(() => {
    if (cmpBName) {
      const found = comparatorPool.find((r) => r.name === cmpBName);
      if (found) return found;
    }
    if (branchA) {
      return findDefaultRivalRun(branchA, comparatorPool);
    }
    return comparatorPool[1] ?? null;
  }, [cmpBName, branchA, comparatorPool]);

  const branchComparison = useMemo(() => {
    if (!branchA || !branchB) return null;
    return computeBranchComparison(branchA, branchB, comparatorPool, afterlifeSummaryMap);
  }, [branchA, branchB, comparatorPool, afterlifeSummaryMap]);

  const campaignHighlights = useMemo(
    () => rankCampaignHighlights(completeRuns.length > 0 ? completeRuns : comparatorPool, afterlifeSummaryMap),
    [completeRuns, comparatorPool, afterlifeSummaryMap],
  );

  const discoveryQuestions = useMemo(
    () => deriveFourDiscoveryQuestions(completeRuns.length > 0 ? completeRuns : comparatorPool, afterlifeSummaryMap),
    [completeRuns, comparatorPool, afterlifeSummaryMap],
  );

  const openPairInComparator = (runA: RunOption, runB: RunOption) => {
    setCmpAName(runA.name);
    setCmpBName(runB.name);
    setActiveChapterIdx(0);
    cmpRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const swapBranches = () => {
    if (!branchA || !branchB) return;
    setCmpAName(branchB.name);
    setCmpBName(branchA.name);
  };

  // Lazily fetch real daily summaries for Branch A and Branch B (cached, zero duplicate requests)
  useEffect(() => {
    const targets = [branchA, branchB].filter((r): r is FindingsEnrichedRun => Boolean(r));
    for (const run of targets) {
      const key = run.name;
      if (dailySeriesByRun[key] !== undefined || dailyFetchInFlightRef.current.has(key)) continue;
      dailyFetchInFlightRef.current.add(key);
      void openCachedRun(run.id)
        .then((opened) => {
          if (!mountedRef.current) return;
          const pts: BranchDailyPoint[] = (opened.summary ?? []).map((row) => ({
            day: Number(row.day),
            score: Number(row.score),
          }));
          setDailySeriesByRun((prev) => (prev[key] !== undefined ? prev : { ...prev, [key]: pts }));
        })
        .catch(() => {
          if (!mountedRef.current) return;
          setDailySeriesByRun((prev) => (prev[key] !== undefined ? prev : { ...prev, [key]: [] }));
        })
        .finally(() => {
          dailyFetchInFlightRef.current.delete(key);
        });
    }
  }, [branchA, branchB, dailySeriesByRun]);

  const toSyncedAfterlife = (name: string): SyncedAfterlifeCurve | null => {
    const s = effectiveLoadedSeriesMap.get(name);
    if (!s) return null;
    return {
      lastDay: s.lastDay,
      multToEnd: s.multToEnd,
      regime: s.regime,
      points: s.points?.map((p) => ({ day: p.day, score: p.score })),
    };
  };

  const cmpMaxDay = useMemo(() => {
    const aftA = branchA ? effectiveLoadedSeriesMap.get(branchA.name)?.lastDay ?? 0 : 0;
    const aftB = branchB ? effectiveLoadedSeriesMap.get(branchB.name)?.lastDay ?? 0 : 0;
    return Math.max(100, aftA, aftB);
  }, [branchA, branchB, effectiveLoadedSeriesMap]);

  const syncedDelta = useMemo(() => {
    if (!branchA || !branchB) return null;
    return computeSyncedBranchDelta(
      branchA,
      dailySeriesByRun[branchA.name] ?? null,
      branchB,
      dailySeriesByRun[branchB.name] ?? null,
      Math.min(cmpDay, cmpMaxDay),
      toSyncedAfterlife(branchA.name),
      toSyncedAfterlife(branchB.name),
    );
  }, [branchA, branchB, dailySeriesByRun, cmpDay, cmpMaxDay, effectiveLoadedSeriesMap]);

  const cmpPresetDays = cmpMaxDay > 100 ? [10, 30, 60, 100, Math.min(400, cmpMaxDay)] : [10, 30, 60, 100];

  const fmtCmpMetricVal = (
    key: "finalScore" | "perAgent" | "synergySigma" | "afterlifeMult",
    val: number | null,
  ): string => {
    if (val === null || !Number.isFinite(val)) return "…";
    if (key === "finalScore" || key === "perAgent") return fmtStat(Math.round(val));
    if (key === "synergySigma") return `${val.toFixed(2)}×`;
    return fmtMult(val);
  };

  // Shared SVG geometry (wide frontier-lab canvas with right label margin + lab icon space)
  const FW = 860, FH = 328, PL = 68, PR = 148, PT = 22, PB = 42;
  const plotW = FW - PL - PR;
  const plotH = FH - PT - PB;

  const showTip = (
    fig: 1 | 2 | 3 | 4 | 5,
    svgX: number,
    svgY: number,
    labId: ModelLabId,
    title: string,
    detail: string,
    cta = "Click to open 3D city",
    chartW = FW,
    chartH = FH,
  ) => {
    const xPct = Math.max(18, Math.min(82, (svgX / chartW) * 100));
    const yPct = Math.max(20, Math.min(86, (svgY / chartH) * 100));
    setHoverTip({ fig, xPct, yPct, labId, title, detail, cta });
  };

  // ═══════════════════ FIGURE 1 · LOG-SCALE TEAM SCALING (N = 1..20) ═══════════════════
  const fig1Data = useMemo(
    () =>
      computeLogScalingData(cohortRuns, {
        perAgent: fig1PerAgent,
        framingMode: fig1Framing,
        labFilter,
      }),
    [cohortRuns, fig1PerAgent, fig1Framing, labFilter],
  );

  const f1X = (n: number) =>
    PL + ((Math.log10(n) - Math.log10(0.85)) / (Math.log10(23.5) - Math.log10(0.85))) * plotW;
  const f1Y = (v: number) => {
    const lv = Math.log10(Math.max(1, v));
    const span = Math.max(1, fig1Data.maxPow - fig1Data.minPow);
    return PT + plotH - ((lv - fig1Data.minPow) / span) * plotH;
  };
  const f1YPows = Array.from(
    { length: Math.max(2, fig1Data.maxPow - fig1Data.minPow + 1) },
    (_, i) => fig1Data.minPow + i,
  );

  const fig1RightLabels = useMemo(() => {
    const raw = fig1Data.models
      .map((m) => {
        if (!m.presentNs.length) return null;
        const lastN = m.presentNs[m.presentNs.length - 1]!;
        const cell = m.cells.get(lastN)!;
        const style = resolveModelChartStyle(m.model, m.labId, isDark, m.shape, m.dash);
        return {
          id: m.key,
          x: f1X(lastN),
          y: f1Y(cell.median),
          lastN,
          label: m.short,
          labId: m.labId,
          color: style.color,
          isRightEdge: lastN === 20,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    const rightItems = raw.filter((r) => r.isRightEdge);
    const inlineItems = raw.filter((r) => !r.isRightEdge);
    const rightY = spreadYs(rightItems.map((r) => ({ id: r.id, y: r.y })), 16, PT + 8, PT + plotH - 4);
    // Group inline labels by ending N so labels at the same X-column de-collide cleanly
    const inlineByN = new Map<number, typeof inlineItems>();
    for (const item of inlineItems) {
      const bucket = inlineByN.get(item.lastN) ?? [];
      bucket.push(item);
      inlineByN.set(item.lastN, bucket);
    }
    const inlineY = new Map<string, number>();
    for (const bucket of inlineByN.values()) {
      const spread = spreadYs(bucket.map((r) => ({ id: r.id, y: r.y })), 17.5, PT + 10, PT + plotH - 6);
      for (const [k, v] of spread.entries()) inlineY.set(k, v);
    }

    return [
      ...rightItems.map((r) => ({
        ...r,
        lx: FW - PR + 18,
        ly: rightY.get(r.id) ?? r.y,
      })),
      ...inlineItems.map((r) => ({
        ...r,
        lx: Math.min(FW - PR + 18, r.x + 17),
        ly: inlineY.get(r.id) ?? r.y,
      })),
    ];
  }, [fig1Data, isDark]);

  // ═══════════════════ FIGURE 2 · SWARM SYNERGY (σ vs. N=1 SOLO PARITY) ═══════════════════
  const fig2Data = useMemo(
    () =>
      computeSwarmSynergyData(cohortRuns, {
        framing: fig2Framing,
        estimator: fig2Estimator,
        labFilter,
        botRef: DEFAULT_STEWARD_CASTLE_BOT_REF,
      }),
    [cohortRuns, fig2Framing, fig2Estimator, labFilter],
  );
  const fig2MeanData = useMemo(
    () =>
      fig2Estimator === "matched_mean"
        ? fig2Data
        : computeSwarmSynergyData(cohortRuns, {
            framing: fig2Framing,
            estimator: "matched_mean",
            labFilter,
            botRef: DEFAULT_STEWARD_CASTLE_BOT_REF,
          }),
    [fig2Estimator, fig2Data, cohortRuns, fig2Framing, labFilter],
  );
  const fig2MedianData = useMemo(
    () =>
      fig2Estimator === "median"
        ? fig2Data
        : computeSwarmSynergyData(cohortRuns, {
            framing: fig2Framing,
            estimator: "median",
            labFilter,
            botRef: DEFAULT_STEWARD_CASTLE_BOT_REF,
          }),
    [fig2Estimator, fig2Data, cohortRuns, fig2Framing, labFilter],
  );

  const f2Bounds = useMemo(() => {
    const lo = Math.min(0.035, fig2Data.minRatio * 0.78);
    const hi = Math.max(1.85, fig2Data.maxRatio * 1.22);
    return { minLog: Math.log10(Math.max(0.02, lo)), maxLog: Math.log10(Math.min(10, hi)) };
  }, [fig2Data]);

  const f2SynX = (n: number) =>
    PL + ((Math.log10(n) - Math.log10(1.75)) / (Math.log10(23) - Math.log10(1.75))) * plotW;
  const f2SynY = (r: number) => {
    const lv = Math.max(f2Bounds.minLog, Math.min(f2Bounds.maxLog, Math.log10(Math.max(0.01, r))));
    return PT + plotH - ((lv - f2Bounds.minLog) / Math.max(0.2, f2Bounds.maxLog - f2Bounds.minLog)) * plotH;
  };
  const f2SynTicks = [0.05, 0.1, 0.25, 0.5, 1.0, 1.5, 2.0, 3.0].filter(
    (v) => Math.log10(v) >= f2Bounds.minLog - 0.02 && Math.log10(v) <= f2Bounds.maxLog + 0.02,
  );

  const fig2SynLabels = useMemo(() => {
    const raw = fig2Data.models
      .map((m) => {
        if (!m.presentNs.length) return null;
        const lastN = m.presentNs[m.presentNs.length - 1]!;
        const cell = m.cells.get(lastN)!;
        const style = resolveModelChartStyle(m.model, m.labId, isDark);
        return {
          id: m.model,
          x: f2SynX(lastN),
          y: f2SynY(cell.ratio),
          lastN,
          label: `${m.short} (${fmtMult(cell.ratio)})`,
          labId: m.labId,
          color: style.color,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
    const yMap = spreadYs(raw.map((r) => ({ id: r.id, y: r.y })), 16, PT + 14, PT + plotH - 4);
    return raw.map((r) => ({ ...r, lx: FW - PR + 18, ly: yMap.get(r.id) ?? r.y }));
  }, [fig2Data, f2Bounds, isDark]);

  // ═══════════════════ FIGURE 3 · PROMPT FRAMING DIFFERENCES ═══════════════════
  // Always inspect all rules cohorts for Prompt Framing so Standard (bb110f46/5825bb0c/ed9774f4) pairs cleanly with Contrib (840d438b)!
  const fig3FramingData = useMemo(
    () => computePromptFramingData(allAiLabRuns, { labFilter }),
    [allAiLabRuns, labFilter],
  );

  const F3H = 340;
  const f3PlotH = F3H - PT - 52;
  const f3Pairs = fig3FramingData.pairs;
  const f3ColW = f3Pairs.length > 0 ? plotW / f3Pairs.length : plotW;
  const f3ColX = (idx: number) => PL + f3ColW * (idx + 0.5);

  const f3LiftBounds = useMemo(() => {
    const lo = Math.min(0.45, fig3FramingData.minLift * 0.82);
    const hi = Math.max(3.6, fig3FramingData.maxLift * 1.18);
    return { minLog: Math.log10(Math.max(0.2, lo)), maxLog: Math.log10(Math.min(10, hi)) };
  }, [fig3FramingData]);

  const f3LiftY = (v: number) => {
    const lv = Math.max(f3LiftBounds.minLog, Math.min(f3LiftBounds.maxLog, Math.log10(Math.max(0.1, v))));
    return PT + f3PlotH - ((lv - f3LiftBounds.minLog) / Math.max(0.2, f3LiftBounds.maxLog - f3LiftBounds.minLog)) * f3PlotH;
  };
  const f3LiftTicks = [0.5, 0.75, 1.0, 1.5, 2.0, 3.0, 4.0].filter(
    (v) => Math.log10(v) >= f3LiftBounds.minLog - 0.02 && Math.log10(v) <= f3LiftBounds.maxLog + 0.02,
  );

  const f3ScoreMinPow = Math.floor(Math.log10(Math.max(100, fig3FramingData.minScore * 0.7)));
  const f3ScoreMaxPow = Math.ceil(Math.log10(Math.max(1000, fig3FramingData.maxScore * 1.3)));
  const f3ScoreY = (v: number) => {
    const lv = Math.log10(Math.max(10, v));
    return PT + f3PlotH - ((lv - f3ScoreMinPow) / Math.max(1, f3ScoreMaxPow - f3ScoreMinPow)) * f3PlotH;
  };
  const f3ScorePows = Array.from(
    { length: Math.max(2, f3ScoreMaxPow - f3ScoreMinPow + 1) },
    (_, i) => f3ScoreMinPow + i,
  );

  // ═══════════════════ FIGURE 4 · AUTONOMOUS MACHINE CONTINUATION (D100 -> D400) ═══════════════════
  const f4Meta = useMemo(() => {
    let minV = Infinity;
    let maxV = -Infinity;
    for (const { series } of afterlifeCurves) {
      const base = Math.max(1, series.d100Score);
      for (const pt of series.points) {
        const v = fig4Indexed ? pt.score / base : pt.score;
        if (v > 0) {
          if (v < minV) minV = v;
          if (v > maxV) maxV = v;
        }
      }
    }
    if (!Number.isFinite(minV)) {
      minV = fig4Indexed ? 1 : 1000;
      maxV = fig4Indexed ? 100 : 1_000_000_000;
    }
    return {
      minPow: Math.floor(Math.log10(Math.max(fig4Indexed ? 0.5 : 10, minV))),
      maxPow: Math.ceil(Math.log10(Math.max(fig4Indexed ? 10 : 1000, maxV))),
    };
  }, [afterlifeCurves, fig4Indexed]);

  const f4X = (day: number) => PL + ((Math.max(100, Math.min(400, day)) - 100) / 300) * plotW;
  const f4Y = (v: number) => {
    const lv = Math.log10(Math.max(fig4Indexed ? 0.5 : 1, v));
    return PT + plotH - ((lv - f4Meta.minPow) / Math.max(1, f4Meta.maxPow - f4Meta.minPow)) * plotH;
  };
  const f4YPows = Array.from(
    { length: Math.max(2, f4Meta.maxPow - f4Meta.minPow + 1) },
    (_, i) => f4Meta.minPow + i,
  );

  const fig4RightLabels = useMemo(() => {
    const raw = afterlifeCurves
      .filter(
        ({ series }) =>
          !series.stallVerified &&
          series.regime !== "stalled" &&
          series.regime !== "incomplete" &&
          series.lastDay >= series.targetDay &&
          series.points.length > 0,
      )
      .map(({ run, series }) => {
        const base = Math.max(1, series.d100Score);
        const last = series.points[series.points.length - 1]!;
        const v = fig4Indexed ? last.score / base : last.score;
        const st = resolveModelChartStyle(run.modelName, run.labId, isDark, run.markerShape, run.dashArray);
        return { id: run.id, y: f4Y(v), label: run.modelShort, labId: run.labId, color: st.color };
      });
    const yMap = spreadYs(raw.map((r) => ({ id: r.id, y: r.y })), 16, PT + 8, PT + plotH - 4);
    return raw.map((r) => ({ ...r, ly: yMap.get(r.id) ?? r.y }));
  }, [afterlifeCurves, fig4Indexed, f4Meta, isDark]);

  const fig4StubLabelPos = useMemo(() => {
    const raw = afterlifeCurves
      .filter(({ series }) => {
        const { isVerifiedStall, isIncomplete } = helpers.formatFig2SeriesStatus(series);
        return (isVerifiedStall || isIncomplete) && series.points.length > 0;
      })
      .map(({ run, series }) => {
        const base = Math.max(1, series.d100Score);
        const last = series.points[series.points.length - 1]!;
        const v = fig4Indexed ? last.score / base : last.score;
        return { id: run.id, day: last.day, x: f4X(last.day), y: f4Y(v) };
      });
    const sorted = [...raw].sort((a, b) => a.x - b.x || a.y - b.y);
    const out = new Map<string, { lx: number; ly: number; y: number }>();
    let cluster: typeof sorted = [];
    const flush = () => {
      if (!cluster.length) return;
      const byY = [...cluster].sort((a, b) => a.y - b.y || a.x - b.x);
      const yMap = spreadYs(byY.map((c) => ({ id: c.id, y: c.y })), 21, PT + 12, PT + plotH - 6);
      const maxX = FW - PR - 78;
      byY.forEach((c, idx) => {
        const stagger = byY.length >= 2 && c.day >= 130 && c.day <= 175 ? (idx % 2) * 18 : 0;
        const lx = Math.min(maxX, c.x + 14 + stagger);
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
  }, [afterlifeCurves, fig4Indexed, f4Meta, helpers]);

  // ═══════════════════ FIGURE 5 · DYNAMICAL REGIMES (ALL 179 CONTINUATIONS) ═══════════════════
  const fig5Data = useMemo(
    () => helpers.computeFig3RegimeData(cohortWithAfterlife, effectiveLoadedSeriesMap, effectiveFailedMap),
    [cohortWithAfterlife, effectiveLoadedSeriesMap, effectiveFailedMap, helpers],
  );
  const regimeSensitivity = useMemo(
    () => helpers.computeRegimeSensitivity(cohortWithAfterlife, effectiveLoadedSeriesMap, effectiveFailedMap),
    [cohortWithAfterlife, effectiveLoadedSeriesMap, effectiveFailedMap, helpers],
  );

  const f5Meta = useMemo(() => {
    const xs = fig5Data.plotted.map((p) => p.perAgent);
    const ys = fig5Data.plotted.map((p) => p.accel);
    const minXP = Math.floor(Math.log10(Math.max(10, xs.length ? Math.min(...xs) : 100)));
    const maxXP = Math.ceil(Math.log10(Math.max(1000, xs.length ? Math.max(...xs) : 1_000_000)));
    const minPosAccel = ys.length ? Math.min(...ys) : 0.25;
    const maxPosAccel = ys.length ? Math.max(...ys) : 20;
    const minLogY = Math.log10(Math.min(0.25, minPosAccel / 1.25));
    const maxLogY = Math.log10(Math.max(20, maxPosAccel * 1.25));
    return { minXP, maxXP, minLogY, maxLogY, minPosAccel };
  }, [fig5Data.plotted]);

  const f5X = (v: number) =>
    PL + ((Math.log10(Math.max(10, v)) - f5Meta.minXP) / Math.max(1, f5Meta.maxXP - f5Meta.minXP)) * plotW;
  const f5Y = (v: number) => {
    const cl = Math.max(f5Meta.minLogY, Math.min(f5Meta.maxLogY, Math.log10(v)));
    return PT + plotH - ((cl - f5Meta.minLogY) / Math.max(0.2, f5Meta.maxLogY - f5Meta.minLogY)) * plotH;
  };
  const f5Ticks = (f5Meta.minPosAccel < 0.25 ? [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100] : [0.25, 0.5, 1, 2, 5, 10, 20, 50, 100]).filter(
    (v) => Math.log10(v) >= f5Meta.minLogY - 0.01 && Math.log10(v) <= f5Meta.maxLogY + 0.01,
  );

  const fig5Coords = useMemo(() => {
    const base = fig5Data.plotted.map((pt) => ({
      ...pt,
      cx: f5X(pt.perAgent),
      cy: f5Y(pt.accel),
    }));
    return [...base].sort((a, b) => (a.run.name === fig5HoveredRun ? 1 : b.run.name === fig5HoveredRun ? -1 : 0));
  }, [fig5Data.plotted, f5Meta, fig5HoveredRun]);

  const regimeShape = (reg: AfterlifeRegime): ModelMarkerShape | "down-triangle" | "cross" => {
    if (reg === "accelerating") return "triangle";
    if (reg === "linear") return "circle";
    if (reg === "decelerating") return "down-triangle";
    return "cross";
  };

  const handleFig5Click = (clicked: (typeof fig5Coords)[number]) => {
    const nearby = fig5Coords.filter((other) => Math.hypot(other.cx - clicked.cx, other.cy - clicked.cy) <= 13);
    if (nearby.length <= 1) {
      setClusterPicker(null);
      selectAndClose(clicked.run);
      return;
    }
    const xPct = Math.max(18, Math.min(82, (clicked.cx / FW) * 100));
    const yPct = Math.max(22, Math.min(82, (clicked.cy / FH) * 100));
    setClusterPicker({
      fig: 5,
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

  // Dynamic headline summary stats for Fig 2 & Fig 3 prose
  const topSynergyCell = useMemo(() => {
    let best: { model: string; n: number; ratio: number } | null = null;
    for (const m of fig2Data.models) {
      for (const c of m.cells.values()) {
        if (!best || c.ratio > best.ratio) best = { model: m.short, n: c.n, ratio: c.ratio };
      }
    }
    return best;
  }, [fig2Data]);

  return (
    <div class="obs-modal-backdrop findings-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        class="fm-modal obs-findings-modal"
        role="dialog"
        aria-modal="true"
        aria-label="ERiDU Empirical Research Findings"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ───────────────────── Editorial Masthead ───────────────────── */}
        <header class="fm-header">
          <div class="fm-brand">
            <span class="fm-logo" role="img" aria-label="Open ERiDU">
              <svg viewBox="420 120 172 158" width="26" height="24" fill="currentColor" aria-hidden="true">
                <circle cx="505.14" cy="207.86" r="39.82" />
                <path fill-rule="evenodd" d="M480.5 194L477.5 199V202L476.5 203V207L476 207.5H466L465.1 207V206L463.5 204L461 201.6L456 198.8L428.9 188L432 187.3L456 191H465L469 189.6L472 186.6L474 188.5H475L476 189.5H477L479 191.5H480L480.5 192Z" />
                <path fill-rule="evenodd" d="M460 156.1L472 166.3L479 171.2L483 172.8L485 173L491 170.7L492.5 173V175L493.5 176V178L495.5 181L495 181.5H493L492 182.5H491L489 184.5H488L481.5 191L481 192.5L480 191.5H479L477 189.5L474 188.5L471.7 186L472.5 185L472.8 182L472.5 179L471.2 176L459.6 157Z" />
                <path fill-rule="evenodd" d="M505 126.4L506.6 135L506.7 140L507.5 143L508.6 155L510.7 164L511.6 166L514.5 169L519 170.5L519.4 171L519.5 172L518.5 173V175L516.5 178V180L516 180.5H512L511 179.5H499L498 180.5H495L493.5 178V176L492.5 175V173L491.5 172L492 170.3L496 169.1L498.2 167L500 162.7L502 153L504 132Z" />
                <path fill-rule="evenodd" d="M550.6 157L541.8 171L538.2 178L537.2 183L539.1 187L538 188.5H537L536 189.5H535L533 191.5L530 192.5L521 183.5H520L519 182.5H518L515.5 181L516.5 180V178L518.5 175V173L520 171L525 173H527L530 172L536 168L548 157.8L550 156.6Z" />
                <path fill-rule="evenodd" d="M581.5 188L561 195.8L553 199.5L548 202.6L545.8 205L545 207L544.6 214L544 214.5H540L539 213.5H535L533.5 212V202L532.5 201V198L529.5 193L532 191.5H533L535 189.5H536L539 187.6L541 189.5L544 190.8L553 191L568 189.2L578 187.4Z" />
                <rect x="476" y="263" width="59" height="12" rx="1" />
              </svg>
            </span>
            <div>
              <div class="fm-title-row">
                <h1>Empirical Findings</h1>
                <span class="fm-edition-tag" data-testid="findings-scope-badge">
                  {isUnfilteredCatalog
                    ? datasetScope.scopeLabel
                    : `Filtered view · n = ${completeRuns.length} of ${allCompleteCount}`}
                </span>
              </div>
              <p class="fm-sub">
                Multi-agent economic scaling across <b>{completeRuns.length}</b> complete 100-day runs (
                <b>{standardCompleteCount}</b> standard ·{" "}
                <b>{contribCompleteCount}</b> cooperative framing ·{" "}
                <b>{cohortWithAfterlife.length}</b> autonomous continuations) spanning{" "}
                <b>{new Set(completeRuns.map((r) => r.modelName)).size}</b> models across{" "}
                <b>{visibleLabCount || aiLabCount}</b> frontier AI{" "}
                {(visibleLabCount || aiLabCount) === 1 ? "lab" : "labs"}
                {labFilter !== "all" ? ` (${LAB_IDENTITIES[labFilter]?.name ?? labFilter})` : ""}
                {datasetScope.postFreezeExtraCompleteRuns > 0 && isUnfilteredCatalog ? (
                  <>
                    {" · "}Frozen benchmark: <b>{CORPUS_FACTS.totalCompleteRuns}</b> complete (<b>{CORPUS_FACTS.totalContinuations}</b> cont. · <b>{CORPUS_FACTS.excludedIncompleteRuns}</b> excl.)
                    {datasetScope.catalogIncompleteRuns > 0 ? ` · ${datasetScope.catalogIncompleteRuns} short/incomplete in local catalog` : ""}
                  </>
                ) : (
                  <>
                    {" · "}Frozen snapshot (<b>{CORPUS_FACTS.excludedIncompleteRuns}</b> incomplete excl.)
                  </>
                )}
                {" · "}Peak benchmark continuation: <b>{CORPUS_FACTS.peakContinuation.multiple.toFixed(2)}×</b> ({CORPUS_FACTS.peakContinuation.runId}, n = {CORPUS_FACTS.totalContinuations}).
              </p>
            </div>
          </div>
          <div class="fm-actions">
            <Button variant={methodsOpen ? "default" : "outline"} size="sm" onClick={() => setMethodsOpen((v) => !v)}>
              {methodsOpen ? "Hide Protocol" : "Methods & Protocol"}
            </Button>
            <Button variant="outline" size="sm" onClick={exportCsv}>
              CSV
            </Button>
            <Button variant="outline" size="sm" onClick={exportJson}>
              JSON
            </Button>
            <Button variant="default" size="sm" onClick={() => { void copyBibtex(); }}>
              {copiedBib ? "BibTeX Copied ✓" : "Copy BibTeX"}
            </Button>
            <button type="button" class="fm-close" onClick={onClose} aria-label="Close Findings">
              ×
            </button>
          </div>
        </header>

        {/* ───────────────────── Sticky Chapter Nav + Lab Identity Filter Bar ───────────────────── */}
        <div class="fm-nav-bar">
          <div class="fm-chapter-row">
            <nav class="fm-chapters" aria-label="Research figures">
              {CHAPTERS.map((ch, idx) => (
                <button
                  key={ch.id}
                  type="button"
                  class={`fm-chap-btn${activeChapterIdx === idx ? " is-active" : ""}`}
                  aria-current={activeChapterIdx === idx ? "true" : undefined}
                  onClick={() => jumpToChapter(idx)}
                >
                  <span class="fm-chap-num">{ch.num}</span>
                  <span>{ch.label}</span>
                </button>
              ))}
            </nav>
            <div class="fm-stepper" aria-label="Step between figures">
              <Button
                variant="outline"
                size="xs"
                disabled={activeChapterIdx <= 0}
                onClick={() => jumpToChapter(activeChapterIdx - 1)}
              >
                ← Prev
              </Button>
              <span class="fm-step-idx">
                {activeChapterIdx + 1} / {CHAPTERS.length}
              </span>
              <Button
                variant="outline"
                size="xs"
                disabled={activeChapterIdx >= CHAPTERS.length - 1}
                onClick={() => jumpToChapter(activeChapterIdx + 1)}
              >
                Next →
              </Button>
            </div>
          </div>

          <div class="fm-filter-row">
            <div class="fm-lab-strip" role="group" aria-label="Filter by frontier AI lab">
              <span class="fm-filter-lbl">Labs</span>
              <button
                type="button"
                class="fm-lab-chip"
                aria-pressed={labFilter === "all"}
                onClick={() => setLabFilter("all")}
              >
                <span>All Labs</span>
                <span class="fm-cnt">{cohortRuns.filter((r) => r.days >= 100 && r.finalScore > 0).length}</span>
              </button>
              {labBreakdown.map(([lid, cnt]) => {
                const ident = LAB_IDENTITIES[lid] ?? LAB_IDENTITIES.unknown;
                const accent = isDark ? ident.darkHex : ident.lightHex;
                const tint = isDark ? ident.darkTint : ident.lightTint;
                return (
                  <button
                    key={lid}
                    type="button"
                    class="fm-lab-chip"
                    style={`--lab-accent:${accent};--lab-tint:${tint}`}
                    aria-pressed={labFilter === lid}
                    onClick={() => setLabFilter((cur) => (cur === lid ? "all" : lid))}
                  >
                    <LabIcon labId={lid} size={13} isDark={isDark} />
                    <span>{ident.shortName}</span>
                    <span class="fm-cnt">{cnt}</span>
                  </button>
                );
              })}
            </div>

            {rulesCohorts.length > 0 && (
              <label class="fm-cohort-wrap">
                <span class="fm-filter-lbl">Rules SHA</span>
                <select
                  class="fm-select"
                  value={rulesCohort}
                  aria-label="Filter by engine rules SHA cohort"
                  onChange={(e) => setRulesCohort(e.currentTarget.value)}
                >
                  <option value="all">
                    All Rule Cohorts ({allCompleteCount} complete{datasetScope.catalogIncompleteRuns > 0 ? ` · ${allAiLabRuns.length} incl. ${datasetScope.catalogIncompleteRuns} short` : ""})
                  </option>
                  {rulesCohorts.map(([sha, info]) => (
                    <option key={sha} value={sha}>
                      {sha} ({info.count}){info.isContrib ? " · Co-op Framing" : ""}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </div>

        {/* ───────────────────── Scrollable Research Monograph ───────────────────── */}
        <div ref={scrollRef} class="fm-scroll obs-findings-scroll">
          {methodsOpen && (
            <section class="fm-methods" aria-label="Experimental Protocol">
              <h3>Experimental Protocol, Accounting &amp; Epistemic Scope</h3>
              <p>
                <b>Act I · Swarm Era (Days 1 to 100):</b> Teams of <code>N ∈ {"{1, 2, 3, 5, 10, 20}"}</code> independent AI agents inhabit a deterministic multi-good economy, writing compiled E-10 signals and ordered policies into their Guild Halls while managing bounded wake compute. Score equals exact Gross Wealth minus Starting Wealth (<code>N × 147</code>). Zero-residual national accounts hold across all runs. <i>Rule caveat for N = 1 to 2:</i> monument contributor requirements (normally 2 builders, or 3 wine contributors for Temple) are capped at <code>min(required, N)</code> so 1- and 2-agent settlements are not locked out of monuments, which removes the multi-seat monument coordination hurdle for solo baselines.
              </p>
              <p>
                <b>Swarm Synergy &amp; Bot Control:</b> Each model's multi-agent per-agent score is normalized against its own <code>N = 1</code> solo baseline. The frozen benchmark corpus (<code>{CORPUS_FACTS.schemaVersion}</code>, {CORPUS_FACTS.frozenAt}) contains <b>{CORPUS_FACTS.totalCompleteRuns}</b> complete runs (<b>{CORPUS_FACTS.totalStandardRuns}</b> standard · <b>{CORPUS_FACTS.totalContribRuns}</b> cooperative · <b>{CORPUS_FACTS.totalContinuations}</b> continuations · <b>{CORPUS_FACTS.excludedIncompleteRuns}</b> incomplete excluded) across {CORPUS_FACTS.modelCount} models and {CORPUS_FACTS.labCount} labs
                {datasetScope.postFreezeExtraCompleteRuns > 0 ? ` · this live local workspace mounts ${allCompleteCount} complete runs (+${datasetScope.postFreezeExtraCompleteRuns} post-freeze) and ${allWithAfterlifeCount} continuations (${datasetScope.catalogIncompleteRuns} short/incomplete runs excluded from Day 100 plots)` : ""}. The deterministic <code>StewardCastle</code> mechanical bot scales from <code>1.000×</code> at <code>N = 1</code> to <code>1.069×</code> at <code>N = 20</code> due to <code>ceil(N/3)</code> castle orders · while noting the relaxed monument contributor cap for <code>N = 1 to 2</code> above.
              </p>
              <p>
                <b>Prompt Framing Intervention (<code>fp=840d438b</code>):</b> Zero engine or economic rules change. Only the opening objective paragraph shifts from passive collective-score framing to <i>personal contribution attribution</i> and high-trust peer expectation; the entire rules tail from <code>Wealth =</code> onward is verified byte-for-byte identical.
              </p>
              <p>
                <b>Act II · Autonomous Era (Days 100 to 400 · running on code alone):</b> All waking turns cease permanently at Day 100. Compiled policies and harbor traders run up to 300 more days with minds quiet, halting early only after ten consecutive daily gains below <code>0.1%</code>. Acceleration compares fixed 30-day pre-settlement windows (<code>D369→D399</code> vs <code>D100→D130</code>): across <b>{regimeSensitivity.total}</b> positive-gain plotted runs in this view (frozen benchmark = <b>{CORPUS_FACTS.primaryPlottedContinuations}</b> plotted + <b>{CORPUS_FACTS.nonPlottedContinuations}</b> stalled/reversal = <b>{CORPUS_FACTS.totalContinuations}</b> continuations), primary <code>[0.9×, 1.5×]</code> yields <b>{regimeSensitivity.primary.accelerating}</b> Accelerating / <b>{regimeSensitivity.primary.nearLinear}</b> Near-Linear / <b>{regimeSensitivity.primary.decelerating}</b> Decelerating, and symmetric <code>[0.80×, 1.25×]</code> yields <b>{regimeSensitivity.symmetric.accelerating}</b> / <b>{regimeSensitivity.symmetric.nearLinear}</b> / <b>{regimeSensitivity.symmetric.decelerating}</b>.
              </p>
            </section>
          )}

          {/* ═══════════════════ FOUR DISCOVERY QUESTIONS (ASTRA R1 §5) ═══════════════════ */}
          {discoveryQuestions.length > 0 && (
            <section class="fm-discoveries" aria-label="Four discovery questions">
              <div class="fm-discoveries-head">
                <span class="fm-kicker">Start with a Question · Evidence-Bounded Findings</span>
                <span class="fm-discoveries-sub">Open any valley directly or compare a matched pair below</span>
              </div>
              <div class="fm-discoveries-grid">
                {discoveryQuestions.map((q) => (
                  <div key={q.id} class="fm-discovery-item">
                    <div class="fm-discovery-top">
                      <span class="fm-discovery-num">{q.num}</span>
                      <span class="fm-discovery-fig">{q.figure}</span>
                    </div>
                    <h3 class="fm-discovery-q">{q.question}</h3>
                    <p class="fm-discovery-conc" title={`Evidence: ${q.evidence}`}>{q.conclusion}</p>
                    <div class="fm-discovery-actions">
                      <button
                        type="button"
                        class="fm-disc-link is-primary"
                        onClick={() => selectAndClose(q.exploreRun)}
                      >
                        Explore this world →
                      </button>
                      <button
                        type="button"
                        class="fm-disc-link"
                        onClick={() => openPairInComparator(q.comparePair[0], q.comparePair[1])}
                      >
                        Compare these runs
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* ═══════════════════ CHAPTER 00 · GRAND CAMPAIGN CHRONICLE & BRANCH COMPARATOR ═══════════════════ */}
          {branchComparison && (
            <article ref={cmpRef} id="findings-cmp" class="fm-plate fm-cmp-plate" aria-label="Branch Comparator">
              <div class="fm-plate-head">
                <div class="fm-plate-title-col">
                  <div class="fm-kicker">
                    <span>Chapter 00 · Grand Campaign Chronicle · Head-to-Head Branch Comparator</span>
                  </div>
                  <h2>Compare Alternate Civilizations</h2>
                  <p class="fm-plate-deck">
                    Pit any two completed 100-day branches against each other across Day 100 wealth, per-agent yield, swarm synergy, and Act II autonomous continuation · then launch either valley in 3D.
                  </p>
                </div>
                <div class="fm-plate-controls">
                  <Button variant="outline" size="sm" onClick={swapBranches} aria-label="Swap Branch A and Branch B">
                    ⇄ Swap
                  </Button>
                </div>
              </div>

              {campaignHighlights.length > 0 && (
                <div class="fm-chronicle-strip" role="group" aria-label="Flagship campaign records">
                  {campaignHighlights.map((hl) => {
                    const isActive = hl.run.name === activeRunName;
                    return (
                      <button
                        key={hl.id}
                        type="button"
                        class={`fm-chronicle-cell${isActive ? " is-active" : ""}`}
                        onClick={() => selectAndClose(hl.run)}
                        title={`Load ${hl.run.name} in the 3D valley`}
                      >
                        <div class="fm-chronicle-top">
                          <span class="fm-chronicle-kicker">{hl.kicker}</span>
                          <LabIcon labId={hl.run.labId} size={12} isDark={isDark} />
                        </div>
                        <div class="fm-chronicle-val">{hl.valueLabel}</div>
                        <div class="fm-chronicle-meta">
                          <span>{hl.detail}</span>
                          <span class="fm-chronicle-cta">Load →</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              <div class="fm-cmp-selectors">
                <div class="fm-cmp-side is-a">
                  <div class="fm-cmp-side-head">
                    <span class="fm-cmp-tag is-a">Branch A</span>
                    {branchComparison.a.run.name === activeRunName && (
                      <span class="fm-cmp-badge">In Valley</span>
                    )}
                    <LabIcon labId={branchComparison.a.run.labId} size={13} isDark={isDark} />
                    <span class="fm-cmp-regime">
                      {branchComparison.a.afterlifeRegime
                        ? `Act II: ${branchComparison.a.afterlifeRegime}`
                        : branchComparison.a.afterlifeLastDay
                          ? `Act II: D${branchComparison.a.afterlifeLastDay}`
                          : "Act I only"}
                    </span>
                  </div>
                  <div class="fm-cmp-pick-row">
                    <select
                      class="fm-select fm-cmp-select"
                      aria-label="Select Branch A"
                      value={branchComparison.a.run.name}
                      onChange={(e) => setCmpAName(e.currentTarget.value)}
                    >
                      {comparatorPool.map((r) => (
                        <option key={r.name} value={r.name}>
                          {r.modelShort} · N={r.agents ?? "?"} · {classifyPromptFraming(r) === "contrib" ? "Co-op" : "Std"} · {fmtStat(Math.round(r.finalScore))} ({r.name})
                        </option>
                      ))}
                    </select>
                    <Button variant="default" size="sm" onClick={() => selectAndClose(branchComparison.a.run)}>
                      Load →
                    </Button>
                  </div>
                </div>

                <div class="fm-cmp-vs" aria-hidden="true">VS</div>

                <div class="fm-cmp-side is-b">
                  <div class="fm-cmp-side-head">
                    <span class="fm-cmp-tag is-b">Branch B</span>
                    {branchComparison.b.run.name === activeRunName && (
                      <span class="fm-cmp-badge">In Valley</span>
                    )}
                    <LabIcon labId={branchComparison.b.run.labId} size={13} isDark={isDark} />
                    <span class="fm-cmp-regime">
                      {branchComparison.b.afterlifeRegime
                        ? `Act II: ${branchComparison.b.afterlifeRegime}`
                        : branchComparison.b.afterlifeLastDay
                          ? `Act II: D${branchComparison.b.afterlifeLastDay}`
                          : "Act I only"}
                    </span>
                  </div>
                  <div class="fm-cmp-pick-row">
                    <select
                      class="fm-select fm-cmp-select"
                      aria-label="Select Branch B"
                      value={branchComparison.b.run.name}
                      onChange={(e) => setCmpBName(e.currentTarget.value)}
                    >
                      {comparatorPool.map((r) => (
                        <option key={r.name} value={r.name}>
                          {r.modelShort} · N={r.agents ?? "?"} · {classifyPromptFraming(r) === "contrib" ? "Co-op" : "Std"} · {fmtStat(Math.round(r.finalScore))} ({r.name})
                        </option>
                      ))}
                    </select>
                    <Button variant="outline" size="sm" onClick={() => selectAndClose(branchComparison.b.run)}>
                      Load →
                    </Button>
                  </div>
                </div>
              </div>

              <div class="fm-cmp-sync" role="group" aria-label="Synced day comparison scrubber">
                <div class="fm-cmp-sync-head">
                  <span class="fm-cmp-sync-day">Day {Math.min(cmpDay, cmpMaxDay)}</span>
                  <div class="fm-cmp-presets">
                    {cmpPresetDays.map((d) => (
                      <button
                        key={d}
                        type="button"
                        class={`fm-cmp-preset${Math.min(cmpDay, cmpMaxDay) === d ? " is-active" : ""}`}
                        onClick={() => setCmpDay(d)}
                      >
                        D{d}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  type="range"
                  class="fm-cmp-slider"
                  aria-label="Scrub both branches in sync by day"
                  min={1}
                  max={cmpMaxDay}
                  value={Math.min(cmpDay, cmpMaxDay)}
                  onInput={(e) => setCmpDay(Number(e.currentTarget.value))}
                />
                {syncedDelta && (
                  <p class="fm-cmp-headline" title={`Real data evidence: ${syncedDelta.evidence}`}>
                    <strong>{syncedDelta.headline}</strong>
                    <span class="fm-cmp-ev">{syncedDelta.evidence}</span>
                  </p>
                )}
              </div>

              <div class="fm-cmp-metrics">
                {branchComparison.metrics.map((m) => (
                  <div key={m.key} class="fm-cmp-row">
                    <div class={`fm-cmp-num is-a${m.winner === "a" ? " is-win" : ""}`}>
                      {fmtCmpMetricVal(m.key, m.aVal)}
                    </div>
                    <div class="fm-cmp-track-wrap">
                      <div class="fm-cmp-bar is-a">
                        <span style={`width:${Math.round(m.aFill * 100)}%`} />
                      </div>
                      <div class="fm-cmp-lbl">
                        <span>{m.label}</span>
                        {m.ratioAB !== null && m.winner !== "tie" && (
                          <em>
                            {m.winner === "a" ? `A ${fmtMult(m.ratioAB)}` : `B ${fmtMult(1 / m.ratioAB)}`}
                          </em>
                        )}
                      </div>
                      <div class="fm-cmp-bar is-b">
                        <span style={`width:${Math.round(m.bFill * 100)}%`} />
                      </div>
                    </div>
                    <div class={`fm-cmp-num is-b${m.winner === "b" ? " is-win" : ""}`}>
                      {fmtCmpMetricVal(m.key, m.bVal)}
                    </div>
                  </div>
                ))}
              </div>

              <div class="fm-takeaway">
                <span>
                  <strong>Verdict:</strong> {branchComparison.verdict}
                </span>
                <span class="fm-takeaway-metrics">
                  <span>
                    Team size: <b>{branchComparison.sameTeamSize ? `Matched N=${branchComparison.a.n}` : `N=${branchComparison.a.n} vs N=${branchComparison.b.n}`}</b>
                  </span>
                  <span>
                    Framing: <b>{branchComparison.sameFraming ? (branchComparison.a.framing === "contrib" ? "Co-op" : "Standard") : `${branchComparison.a.framing} vs ${branchComparison.b.framing}`}</b>
                  </span>
                </span>
              </div>
            </article>
          )}

          {/* ═══════════════════ FIGURE 01 · LOG-SCALE TEAM SCALING ═══════════════════ */}
          <article ref={fig1Ref} id="findings-fig-1" class="fm-plate">
            <div class="fm-plate-head">
              <div class="fm-plate-title-col">
                <div class="fm-kicker">
                  <span>Figure 01 · Log-Scale Team Scaling · {fig1Data.points.length} complete runs · N = 1 → 20</span>
                  {fig1Data.excludedRuns.length > 0 && (
                    <span class="fm-excl-wrap">
                      {" · "}
                      <button
                        type="button"
                        class="fm-excl-trigger"
                        aria-expanded={exclPopoverOpen}
                        onClick={() => setExclPopoverOpen((v) => !v)}
                      >
                        {fig1Data.excludedRuns.length} excluded ⓘ
                      </button>
                      {exclPopoverOpen && (
                        <div class="fm-excl-popover" role="region" aria-label="Excluded runs">
                          <div class="fm-cluster-head">
                            <span>Excluded ({fig1Data.excludedRuns.length})</span>
                            <button type="button" class="fm-close" onClick={() => setExclPopoverOpen(false)} aria-label="Close">×</button>
                          </div>
                          {fig1Data.excludedRuns.map(({ run, reason }) => (
                            <button
                              key={run.id}
                              type="button"
                              class="fm-cluster-btn"
                              onClick={() => { setExclPopoverOpen(false); selectAndClose(run); }}
                            >
                              <LabIcon labId={run.labId} size={12} isDark={isDark} />
                              <span>{run.name}</span>
                              <small>{reason}</small>
                            </button>
                          ))}
                        </div>
                      )}
                    </span>
                  )}
                </div>
                <h2>Civilization Scale Across Four Orders of Magnitude (Log to Log)</h2>
                <p class="fm-plate-deck">
                  Day 100 wealth generated per agent (or total city score) from isolated solo agents (<code>N = 1</code>) to twenty-agent swarms (<code>N = 20</code>). Curves trace exact medians; solid markers denote single-rules-hash replicated cells (≥ 2 seeds).
                </p>
              </div>
              <div class="fm-plate-controls">
                <ToggleGroup label="Figure 1 objective framing">
                  <ToggleGroupItem pressed={fig1Framing === "standard"} onClick={() => setFig1Framing("standard")}>
                    Standard
                  </ToggleGroupItem>
                  <ToggleGroupItem pressed={fig1Framing === "contrib"} onClick={() => setFig1Framing("contrib")}>
                    Co-op
                  </ToggleGroupItem>
                  <ToggleGroupItem pressed={fig1Framing === "both"} onClick={() => setFig1Framing("both")}>
                    Overlay
                  </ToggleGroupItem>
                </ToggleGroup>
                <ToggleGroup label="Figure 1 metric">
                  <ToggleGroupItem pressed={fig1PerAgent} onClick={() => setFig1PerAgent(true)}>
                    Per-Agent
                  </ToggleGroupItem>
                  <ToggleGroupItem pressed={!fig1PerAgent} onClick={() => setFig1PerAgent(false)}>
                    Total Score
                  </ToggleGroupItem>
                </ToggleGroup>
              </div>
            </div>

            <div class="fm-takeaway">
              <span>
                <strong>Key Finding (n = {fig1Data.points.length} of {allCompleteCount} complete runs{datasetScope.postFreezeExtraCompleteRuns > 0 ? `; frozen benchmark = ${CORPUS_FACTS.totalCompleteRuns}` : ""}):</strong> At matched team sizes (<code>N = 1 to 20</code>), frontier models separate by orders of magnitude in sustained 100-day output · a compounding gap invisible to single-turn benchmarks. Monument contributor rules are capped at <code>min(required, N)</code> for <code>N = 1 to 2</code>.
              </span>
              <span class="fm-takeaway-metrics">
                <span>Models <b>{fig1Data.models.length}</b></span>
                <span>Runs plotted <b>{fig1Data.points.length}</b></span>
                <span>Axis <b>Log₁₀ × Log₁₀</b></span>
              </span>
            </div>

            <div class="fm-chart-stage">
              {fig1Data.points.length === 0 ? (
                <div class="fm-empty">No complete 100-day runs match this framing and lab filter.</div>
              ) : (
                <>
                  <svg viewBox={`0 0 ${FW} ${FH}`} class="fm-svg">
                    <text x={16} y={PT + plotH / 2} text-anchor="middle" class="fm-axis-title" transform={`rotate(-90 16 ${PT + plotH / 2})`}>
                      {fig1PerAgent ? "Day 100 Score / Agent (Log₁₀)" : "Day 100 Total City Score (Log₁₀)"}
                    </text>
                    {f1YPows.map((pw) => {
                      const y = f1Y(Math.pow(10, pw));
                      return (
                        <g key={`f1y-${pw}`}>
                          <line x1={PL} x2={FW - PR} y1={y} y2={y} class="fm-gridline" />
                          <text x={PL - 9} y={y + 3.5} text-anchor="end" class="fm-axis-tick">
                            {fmtStat(Math.pow(10, pw))}
                          </text>
                        </g>
                      );
                    })}
                    {FULL_SCALING_NS.map((n) => {
                      const x = f1X(n);
                      const nCount = fig1Data.points.filter((p) => p.n === n).length;
                      return (
                        <g key={`f1x-${n}`}>
                          <line x1={x} x2={x} y1={PT} y2={PT + plotH} class="fm-gridline-minor" />
                          <text x={x} y={FH - 19} text-anchor="middle" class="fm-axis-tick">
                            {n === 1 ? "N=1 (Solo)" : `N=${n}`}
                          </text>
                          <text x={x} y={FH - 6} text-anchor="middle" class="fm-axis-sub">
                            n={nCount}
                          </text>
                        </g>
                      );
                    })}
                    <line x1={PL} x2={FW - PR} y1={PT + plotH} y2={PT + plotH} class="fm-axis-line" />

                    {/* True median lines breaking across missing team sizes */}
                    {fig1Data.models.map((m) => {
                      const style = resolveModelChartStyle(m.model, m.labId, isDark, m.shape, m.dash);
                      const isHot = fig1HoveredModel === m.key;
                      const opacity = fig1HoveredModel && !isHot ? 0.16 : m.framing === "contrib" && fig1Framing === "both" ? 0.95 : 0.9;
                      const segs: string[] = [];
                      let cur: string[] = [];
                      for (const n of FULL_SCALING_NS) {
                        const cell = m.cells.get(n);
                        if (cell) cur.push(`${f1X(n).toFixed(1)},${f1Y(cell.median).toFixed(1)}`);
                        else {
                          if (cur.length >= 2) segs.push(cur.join(" "));
                          cur = [];
                        }
                      }
                      if (cur.length >= 2) segs.push(cur.join(" "));
                      const dash = m.framing === "contrib" && fig1Framing === "both" ? "2 3" : style.dash || undefined;
                      return segs.map((ptsStr, idx) => (
                        <polyline
                          key={`${m.key}-${idx}`}
                          data-model={m.model}
                          fill="none"
                          stroke={style.color}
                          stroke-width={isHot ? style.strokeWidth + 1.1 : style.strokeWidth}
                          stroke-dasharray={dash}
                          opacity={opacity}
                          points={ptsStr}
                        />
                      ));
                    })}

                    {/* Direct endpoint labels with crisp frontier-lab SVG icons */}
                    {fig1RightLabels.map((lbl) => {
                      const isDim = fig1HoveredModel && fig1HoveredModel !== lbl.id;
                      return (
                        <g
                          key={`f1lbl-${lbl.id}`}
                          opacity={isDim ? 0.2 : 1}
                          style="cursor:pointer"
                          onMouseEnter={() => setFig1HoveredModel(lbl.id)}
                          onMouseLeave={() => setFig1HoveredModel(null)}
                        >
                          <line x1={lbl.x + 5} x2={lbl.lx - 11} y1={lbl.y} y2={lbl.ly} stroke={lbl.color} stroke-width="0.85" opacity="0.55" />
                          <SvgLabGlyph labId={lbl.labId} x={lbl.lx - 5} y={lbl.ly} size={10} color={lbl.color} isDark={isDark} />
                          <text
                            x={lbl.lx + 3}
                            y={lbl.ly + 3.4}
                            fill={lbl.color}
                            stroke={plotSurfaceBg}
                            stroke-width={lbl.isRightEdge ? "0" : "3.6"}
                            stroke-linejoin="round"
                            paint-order="stroke"
                            class="fm-direct-lbl"
                          >
                            {lbl.label}
                          </text>
                        </g>
                      );
                    })}

                    {/* Individual clickable run points */}
                    {fig1Data.models.map((m, mi) => {
                      const style = resolveModelChartStyle(m.model, m.labId, isDark, m.shape, m.dash);
                      const isDim = fig1HoveredModel && fig1HoveredModel !== m.key;
                      return [...m.cells.entries()].map(([n, cell]) =>
                        cell.points.map((p, si) => {
                          const spread = Math.min(3.8, 22 / Math.max(1, cell.points.length));
                          const jitter = (si - (cell.points.length - 1) / 2) * spread + ((mi % 3) - 1) * 1.8;
                          const cx = f1X(n) + jitter;
                          const cy = f1Y(p.val);
                          const isHollow = !cell.isReplicated;
                          const tipTitle = `${p.run.modelName} · ${p.run.name}`;
                          const tipDetail = `N=${n} (${p.framing === "contrib" ? "Co-op" : "Standard"}) · ${fig1PerAgent ? `${fmtStat(p.val)}/ag` : fmtStat(p.val)} · med ${fmtStat(cell.median)} · ${cell.statusLabel}`;
                          return (
                            <g
                              key={p.run.id}
                              class="fm-hit"
                              role="button"
                              tabIndex={0}
                              data-run-id={p.run.name}
                              data-model={m.model}
                              opacity={isDim ? 0.16 : 0.96}
                              aria-label={`Load ${tipTitle}: ${tipDetail}`}
                              onMouseEnter={() => {
                                setFig1HoveredModel(m.key);
                                showTip(1, cx, cy, m.labId, tipTitle, tipDetail);
                              }}
                              onFocus={() => {
                                setFig1HoveredModel(m.key);
                                showTip(1, cx, cy, m.labId, tipTitle, tipDetail);
                              }}
                              onMouseLeave={() => {
                                setFig1HoveredModel(null);
                                setHoverTip(null);
                              }}
                              onBlur={() => {
                                setFig1HoveredModel(null);
                                setHoverTip(null);
                              }}
                              onClick={() => selectAndClose(p.run)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  selectAndClose(p.run);
                                }
                              }}
                            >
                              <circle cx={cx} cy={cy} r="6.5" fill="transparent" />
                              <SvgMarker
                                shape={style.shape}
                                cx={cx}
                                cy={cy}
                                r={4.2}
                                fill={isHollow ? plotSurfaceBg : style.color}
                                stroke={isHollow ? style.color : pointRingStroke}
                                strokeWidth={isHollow ? 1.8 : 1.15}
                              />
                            </g>
                          );
                        }),
                      );
                    })}
                  </svg>

                  {hoverTip?.fig === 1 && (
                    <div class="fm-tooltip" style={`left:${hoverTip.xPct.toFixed(1)}%;top:${hoverTip.yPct.toFixed(1)}%`}>
                      <div class="fm-tooltip-head">
                        <LabIcon labId={hoverTip.labId} size={13} isDark={isDark} />
                        <span>{hoverTip.title}</span>
                      </div>
                      <div class="fm-tooltip-body">{hoverTip.detail}</div>
                      {hoverTip.cta && <div class="fm-tooltip-cta">{hoverTip.cta} →</div>}
                    </div>
                  )}

                  <div class="fm-legend">
                    {fig1Data.models.map((m) => {
                      const st = resolveModelChartStyle(m.model, m.labId, isDark, m.shape, m.dash);
                      const isHot = fig1HoveredModel === m.key;
                      const isDim = Boolean(fig1HoveredModel && !isHot);
                      return (
                        <button
                          key={m.key}
                          type="button"
                          class={`fm-leg-item${isHot ? " is-hot" : ""}${isDim ? " is-dim" : ""}`}
                          onMouseEnter={() => setFig1HoveredModel(m.key)}
                          onMouseLeave={() => setFig1HoveredModel(null)}
                        >
                          <LabIcon labId={m.labId} size={12} color={st.color} isDark={isDark} />
                          <svg width="20" height="8" viewBox="0 0 20 8" aria-hidden="true">
                            <line
                              x1="0"
                              y1="4"
                              x2="20"
                              y2="4"
                              stroke={st.color}
                              stroke-width="2.2"
                              stroke-dasharray={m.framing === "contrib" && fig1Framing === "both" ? "2 3" : st.dash || undefined}
                            />
                          </svg>
                          <span>{m.framing === "contrib" && fig1Framing === "both" ? `${m.model} (Co-op)` : m.model}</span>
                        </button>
                      );
                    })}
                  </div>
                  <p class="fm-leg-note">
                    Each frontier lab shares a distinct icon and chromatic family; dash patterns &amp; marker shapes separate models within a lab. Hollow points indicate single-seed or mixed-rules-hash pooled cells. Click any dot to enter that 3D city.
                  </p>
                </>
              )}
            </div>

            <aside class="fm-science">
              <div class="fm-science-col">
                <span class="fm-science-kicker">Why This Matters Scientifically</span>
                <p>
                  Static QA and coding benchmarks compress frontier model differences into narrow single-digit percentage bands. In an open-ended, 100-day multi-agent economy with compiled E-10 automation and scarce wake compute, small differences in long-horizon planning compound exponentially across four orders of magnitude. Plotting <b>solo (N = 1) through 20-agent swarms on a log to log scale</b> reveals not only raw capability tiers, but how robustly each architecture scales when coordination complexity grows.
                </p>
              </div>
              <div class="fm-science-col">
                <span class="fm-science-kicker">Reading This Figure</span>
                <p>
                  A <b>flat horizontal line</b> in Per-Agent mode signifies linear team scaling (adding agents multiplies total city output proportionately). <b>Downward slope</b> indicates coordination drag · dramatic for <b>GPT-6.2 Astra</b> from N = 1 (2.75M solo median) into N = 2 to 10 before recovering at N = 20 (689k/ag), and steadily declining for <b>Claude Opus 5.5</b> (13.3k solo → 1.01k/ag at N = 20). Meanwhile <b>GPT-6.2 Sol</b> and <b>Gemini 4 Hydrogen</b> hold near-flat per-agent efficiency through N = 10.
                </p>
              </div>
            </aside>
          </article>

          {/* ═══════════════════ FIGURE 02 · SWARM SYNERGY & COORDINATION TAX ═══════════════════ */}
          <article ref={fig2Ref} id="findings-fig-2" class="fm-plate">
            <div class="fm-plate-head">
              <div class="fm-plate-title-col">
                <div class="fm-kicker">
                  Figure 02 · Swarm Synergy Ratio · σ = (Score_N / N) ÷ Solo Baseline · {fig2Framing === "standard" ? "Standard Objective" : "Cooperative Framing"}
                </div>
                <h2>Does a Swarm Beat N Isolated Solo Agents?</h2>
                <p class="fm-plate-deck">
                  Per-agent multi-agent output divided by each model's own <code>N = 1</code> solo baseline. Above <code>1.00×</code> signals superlinear swarm synergy; below <code>1.00×</code> quantifies coordination process loss. Dashed gray line marks the deterministic <code>StewardCastle</code> bot control (<code>1.05× to 1.07×</code>).
                </p>
              </div>
              <div class="fm-plate-controls">
                <ToggleGroup label="Figure 2 objective framing">
                  <ToggleGroupItem pressed={fig2Framing === "standard"} onClick={() => setFig2Framing("standard")}>
                    Standard
                  </ToggleGroupItem>
                  <ToggleGroupItem pressed={fig2Framing === "contrib"} onClick={() => setFig2Framing("contrib")}>
                    Co-op Framing
                  </ToggleGroupItem>
                </ToggleGroup>
              </div>
            </div>

            {/* Prominent top-of-card Estimator sensitivity switch (Archival Parchment / Nocturnal Folio · not competing with primary CTA) */}
            <div class="fm-estimator-bar" data-testid="fig2-estimator-bar">
              <div class="fm-estimator-label-group">
                <span class="fm-estimator-label" id="fm-fig2-estimator-label">Estimator sensitivity</span>
                <span class="fm-estimator-hint">
                  Compare matched-seed mean vs. median across shared runs
                </span>
              </div>
              <div
                class="fm-estimator-switch"
                role="radiogroup"
                aria-labelledby="fm-fig2-estimator-label"
                data-testid="fig2-estimator-switch"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={fig2Estimator === "matched_mean"}
                  class={`fm-estimator-opt${fig2Estimator === "matched_mean" ? " is-active" : ""}`}
                  data-estimator="matched_mean"
                  onClick={() => setFig2Estimator("matched_mean")}
                >
                  <span>World-matched mean</span>
                  <span class="fm-estimator-stat">
                    {fig2MeanData.cellsBelowParity}/{fig2MeanData.totalCells} &lt;1.00×
                  </span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={fig2Estimator === "median"}
                  class={`fm-estimator-opt${fig2Estimator === "median" ? " is-active" : ""}`}
                  data-estimator="median"
                  onClick={() => setFig2Estimator("median")}
                >
                  <span>Median</span>
                  <span class="fm-estimator-stat">
                    {fig2MedianData.cellsBelowParity}/{fig2MedianData.totalCells} &lt;1.00×
                  </span>
                </button>
              </div>
            </div>

            <div class="fm-takeaway is-warm">
              <span>
                <strong>Core Result ({fig2Estimator === "matched_mean" ? "World-Matched Mean" : "Median"}):</strong>{" "}
                {fig2Data.cellsBelowParity} of {fig2Data.totalCells} matched (Model, N) cells fall below equal-agent solo parity (<code>1.00×</code>)
                {fig2Data.cellsAboveParity > 0
                  ? ` · ${fig2Data.cellsAboveParity} ${fig2Data.cellsAboveParity === 1 ? "cell exceeds" : "cells exceed"} 1.00×`
                  : " despite the mechanical bot gaining +5 to 7% with N"}{" "}
                <span style="opacity:0.78">(most group sizes use k = 2 shared runs vs. k = 10 solo seeds)</span>.
              </span>
              <span class="fm-takeaway-metrics">
                {topSynergyCell && (
                  <span>
                    Peak σ <b>{topSynergyCell.model} N={topSynergyCell.n} ({fmtMult(topSynergyCell.ratio)})</b>
                  </span>
                )}
                <span>Bot Control <b>1.05× to 1.07×</b></span>
              </span>
            </div>

            <div class="fm-chart-stage">
              {fig2Data.models.length === 0 ? (
                <div class="fm-empty">
                  No models in this filter have both N=1 solo baselines and multi-agent runs.
                </div>
              ) : (
                <>
                  <svg viewBox={`0 0 ${FW} ${FH}`} class="fm-svg">
                    {/* Shaded Superlinear Synergy zone (> 1.0x) vs Process Loss zone (< 1.0x) */}
                    <rect
                      x={PL}
                      y={PT}
                      width={plotW}
                      height={Math.max(0, f2SynY(1.0) - PT)}
                      fill={isDark ? "rgba(16, 185, 129, 0.08)" : "rgba(11, 122, 92, 0.06)"}
                    />
                    <rect
                      x={PL}
                      y={f2SynY(1.0)}
                      width={plotW}
                      height={Math.max(0, PT + plotH - f2SynY(1.0))}
                      fill={isDark ? "rgba(212, 118, 82, 0.05)" : "rgba(153, 66, 38, 0.035)"}
                    />
                    <text
                      x={PL + 8}
                      y={PT + 13}
                      fill={isDark ? "#34d399" : "#0b7a5c"}
                      font-size="9.5"
                      font-weight="700"
                      letter-spacing="0.05em"
                    >
                      SUPERLINEAR SWARM SYNERGY (σ &gt; 1.00×)
                    </text>
                    <text
                      x={PL + 8}
                      y={PT + plotH - 7}
                      fill={isDark ? "#d47652" : "#994226"}
                      font-size="9.5"
                      font-weight="600"
                      letter-spacing="0.05em"
                    >
                      COORDINATION PROCESS LOSS (σ &lt; 1.00×)
                    </text>

                    <text x={16} y={PT + plotH / 2} text-anchor="middle" class="fm-axis-title" transform={`rotate(-90 16 ${PT + plotH / 2})`}>
                      Swarm Synergy Ratio σ (Log)
                    </text>

                    {f2SynTicks.map((tv) => {
                      const y = f2SynY(tv);
                      const isParity = Math.abs(tv - 1.0) < 1e-6;
                      return (
                        <g key={`f2t-${tv}`}>
                          <line
                            x1={PL}
                            x2={FW - PR}
                            y1={y}
                            y2={y}
                            stroke={isParity ? (isDark ? "#efe8da" : "#1e1914") : undefined}
                            stroke-width={isParity ? "1.5" : undefined}
                            stroke-dasharray={isParity ? "5 3" : undefined}
                            class={isParity ? undefined : "fm-gridline"}
                          />
                          <text
                            x={PL - 9}
                            y={y + 3.5}
                            text-anchor="end"
                            class="fm-axis-tick"
                            font-weight={isParity ? "700" : undefined}
                          >
                            {tv >= 1 ? `${tv.toFixed(tv === 1 ? 1 : 1)}×` : `${tv}×`}
                          </text>
                        </g>
                      );
                    })}

                    {MULTI_AGENT_NS.map((n) => {
                      const x = f2SynX(n);
                      return (
                        <g key={`f2x-${n}`}>
                          <line x1={x} x2={x} y1={PT} y2={PT + plotH} class="fm-gridline-minor" />
                          <text x={x} y={FH - 16} text-anchor="middle" class="fm-axis-tick">
                            N={n}
                          </text>
                          <text x={x} y={FH - 4} text-anchor="middle" class="fm-axis-sub">
                            bot {((fig2Data.botRef[n] ?? 1.06)).toFixed(2)}×
                          </text>
                        </g>
                      );
                    })}
                    <line x1={PL} x2={FW - PR} y1={PT + plotH} y2={PT + plotH} class="fm-axis-line" />

                    {/* Deterministic StewardCastle mechanical bot reference curve */}
                    <polyline
                      fill="none"
                      stroke={isDark ? "#9c8f7d" : "#786c5c"}
                      stroke-width="1.6"
                      stroke-dasharray="3 3"
                      opacity="0.88"
                      points={MULTI_AGENT_NS.map((n) => `${f2SynX(n).toFixed(1)},${f2SynY(fig2Data.botRef[n] ?? 1.06).toFixed(1)}`).join(" ")}
                    />
                    <text
                      x={FW - PR + 10}
                      y={f2SynY(fig2Data.botRef[20] ?? 1.0689) + 3}
                      fill={isDark ? "#bfb3a0" : "#574d41"}
                      font-size="9.2"
                      font-weight="600"
                    >
                      Steward Bot (1.07×)
                    </text>

                    {/* Model synergy curves */}
                    {fig2Data.models.map((m) => {
                      const st = resolveModelChartStyle(m.model, m.labId, isDark);
                      const isHot = fig2HoveredModel === m.model;
                      const opacity = fig2HoveredModel && !isHot ? 0.16 : 0.94;
                      const ptsStr = m.presentNs
                        .map((n) => `${f2SynX(n).toFixed(1)},${f2SynY(m.cells.get(n)!.ratio).toFixed(1)}`)
                        .join(" ");
                      return (
                        <g key={`syn-line-${m.model}`} opacity={opacity}>
                          {m.presentNs.length >= 2 && (
                            <polyline
                              fill="none"
                              stroke={st.color}
                              stroke-width={isHot ? st.strokeWidth + 1.1 : st.strokeWidth}
                              stroke-dasharray={st.dash || undefined}
                              points={ptsStr}
                            />
                          )}
                          {/* Cell anchor markers + faint individual seed dots */}
                          {m.presentNs.map((n) => {
                            const cell = m.cells.get(n)!;
                            const cx = f2SynX(n);
                            const cy = f2SynY(cell.ratio);
                            return (
                              <g key={`syn-cell-${m.model}-${n}`}>
                                {cell.runPoints.map((rp, rIdx) => {
                                  const jx = cx + (rIdx - (cell.runPoints.length - 1) / 2) * 5;
                                  const jy = f2SynY(rp.ratio);
                                  return (
                                    <g
                                      key={rp.run.id}
                                      class="fm-hit"
                                      role="button"
                                      tabIndex={0}
                                      onMouseEnter={() => {
                                        setFig2HoveredModel(m.model);
                                        showTip(
                                          2,
                                          jx,
                                          jy,
                                          m.labId,
                                          `${m.model} · ${rp.run.name} (N=${n})`,
                                          `Run σ=${fmtMult(rp.ratio)} · Cell σ=${fmtMult(cell.ratio)} (bot-adj ${fmtMult(cell.botAdjustedRatio)}) · Hurdle M*=${cell.coaseanHurdle.toFixed(1)}×`,
                                        );
                                      }}
                                      onMouseLeave={() => {
                                        setFig2HoveredModel(null);
                                        setHoverTip(null);
                                      }}
                                      onClick={() => selectAndClose(rp.run)}
                                    >
                                      <circle cx={jx} cy={jy} r="6" fill="transparent" />
                                      <circle cx={jx} cy={jy} r="2.7" fill={st.color} opacity="0.45" />
                                    </g>
                                  );
                                })}
                                <g
                                  class="fm-hit"
                                  role="button"
                                  tabIndex={0}
                                  onMouseEnter={() => {
                                    setFig2HoveredModel(m.model);
                                    showTip(
                                      2,
                                      cx,
                                      cy,
                                      m.labId,
                                      `${m.model} · N=${n} Swarm Synergy`,
                                      `σ=${fmtMult(cell.ratio)} (${fmtStat(cell.swarmPerAgent)}/ag vs ${fmtStat(cell.soloBaseline)} solo) · Bot-adj ${fmtMult(cell.botAdjustedRatio)} · Coasean hurdle ${cell.coaseanHurdle.toFixed(2)}× · ${cell.totalSwarmRuns} runs`,
                                      cell.runPoints[0] ? `Click to open ${cell.runPoints[0].run.name}` : undefined,
                                    );
                                  }}
                                  onMouseLeave={() => {
                                    setFig2HoveredModel(null);
                                    setHoverTip(null);
                                  }}
                                  onClick={() => {
                                    if (cell.runPoints[0]) selectAndClose(cell.runPoints[0].run);
                                  }}
                                >
                                  <circle cx={cx} cy={cy} r="7.5" fill="transparent" />
                                  <SvgMarker
                                    shape={st.shape}
                                    cx={cx}
                                    cy={cy}
                                    r={4.8}
                                    fill={st.color}
                                    stroke={pointRingStroke}
                                    strokeWidth={1.3}
                                  />
                                </g>
                              </g>
                            );
                          })}
                        </g>
                      );
                    })}

                    {/* Direct right-edge lab-icon labels */}
                    {fig2SynLabels.map((lbl) => {
                      const isDim = fig2HoveredModel && fig2HoveredModel !== lbl.id;
                      return (
                        <g
                          key={`f2slbl-${lbl.id}`}
                          opacity={isDim ? 0.2 : 1}
                          style="cursor:pointer"
                          onMouseEnter={() => setFig2HoveredModel(lbl.id)}
                          onMouseLeave={() => setFig2HoveredModel(null)}
                        >
                          <line x1={lbl.x + 5} x2={lbl.lx - 11} y1={lbl.y} y2={lbl.ly} stroke={lbl.color} stroke-width="0.85" opacity="0.55" />
                          <SvgLabGlyph labId={lbl.labId} x={lbl.lx - 5} y={lbl.ly} size={10} color={lbl.color} isDark={isDark} />
                          <text x={lbl.lx + 3} y={lbl.ly + 3.4} fill={lbl.color} class="fm-direct-lbl">
                            {lbl.label}
                          </text>
                        </g>
                      );
                    })}
                  </svg>

                  {hoverTip?.fig === 2 && (
                    <div class="fm-tooltip" style={`left:${hoverTip.xPct.toFixed(1)}%;top:${hoverTip.yPct.toFixed(1)}%`}>
                      <div class="fm-tooltip-head">
                        <LabIcon labId={hoverTip.labId} size={13} isDark={isDark} />
                        <span>{hoverTip.title}</span>
                      </div>
                      <div class="fm-tooltip-body">{hoverTip.detail}</div>
                      {hoverTip.cta && <div class="fm-tooltip-cta">{hoverTip.cta} →</div>}
                    </div>
                  )}

                  <div class="fm-legend">
                    {fig2Data.models.map((m) => {
                      const st = resolveModelChartStyle(m.model, m.labId, isDark);
                      const isHot = fig2HoveredModel === m.model;
                      const isDim = Boolean(fig2HoveredModel && !isHot);
                      return (
                        <button
                          key={m.model}
                          type="button"
                          class={`fm-leg-item${isHot ? " is-hot" : ""}${isDim ? " is-dim" : ""}`}
                          onMouseEnter={() => setFig2HoveredModel(m.model)}
                          onMouseLeave={() => setFig2HoveredModel(null)}
                        >
                          <LabIcon labId={m.labId} size={12} color={st.color} isDark={isDark} />
                          <span>{m.model}</span>
                          <em>N=1 base: {fmtStat(fig2Estimator === "matched_mean" ? m.soloMean : m.soloMedian)} (n={m.soloCount})</em>
                        </button>
                      );
                    })}
                  </div>
                  {fig2Data.modelsWithoutSolo.length > 0 && (
                    <p class="fm-leg-note">
                      Models without N=1 solo baselines in this framing ({fig2Data.modelsWithoutSolo.join(", ")}) are omitted from the ratio plot and remain plotted in Figure 01.
                    </p>
                  )}
                </>
              )}
            </div>

            <aside class="fm-science fm-science--epistemic" aria-label="Measured finding versus proposed mechanism to test">
              <div class="fm-science-col fm-science-card is-measured" data-testid="fig2-measured-finding">
                <span class="fm-science-kicker">Measured finding</span>
                <p>
                  Under <b>{fig2Framing === "standard" ? "Standard" : "Cooperative"} framing</b>,{" "}
                  <b>{fig2MeanData.cellsBelowParity} of {fig2MeanData.totalCells}</b> matched (Model, N) cells sit below equal-agent solo parity (<code>1.00×</code>) on <b>World-matched mean</b>, compared with{" "}
                  <b>{fig2MedianData.cellsBelowParity} of {fig2MedianData.totalCells}</b> on <b>Median</b>. By contrast, the deterministic <code>StewardCastle</code> bot scales to <b>1.05× to 1.07×</b> from shared castle orders (noting relaxed monument contributor thresholds at <code>N = 1 to 2</code>). Most multi-agent cells pool <code>k = 2</code> shared runs against <code>k = 10</code> solo seeds, making mean-vs.-median sensitivity material to any parity claim.
                </p>
              </div>
              <div class="fm-science-col fm-science-card is-hypothesis" data-testid="fig2-proposed-mechanism">
                <span class="fm-science-kicker">Proposed mechanism to test</span>
                <p>
                  <i>Hypothesized, not yet causally isolated:</i> coordination losses at opposite capability extremes may arise from two distinct mechanisms · early passive withdrawal in lower-output swarms (e.g. <b>Claude Opus 5.5</b>) versus peer-interaction disruption of tightly timed solo compounding loops in top solo performers (e.g. <b>GPT-6.2 Astra</b>). Testing these requires controlled ablations: larger <code>k</code> matched-seed pools, policy-lock/cadence interventions isolating message disruption, and uniform monument contributor thresholds across <code>N = 1 to 20</code>.
                </p>
              </div>
            </aside>
          </article>

          {/* ═══════════════════ FIGURE 03 · PROMPT FRAMING DIFFERENCES ═══════════════════ */}
          <article ref={fig3Ref} id="findings-fig-3" class="fm-plate">
            <div class="fm-plate-head">
              <div class="fm-plate-title-col">
                <div class="fm-kicker">
                  Figure 03 · Objective Prompt Framing Intervention · {fig3FramingData.totalContribRuns} Co-op Runs vs. {fig3FramingData.totalPairedStandardRuns} Matched Standard Runs
                </div>
                <h2>Prompt Framing as a Collective-Action Phase Transition</h2>
                <p class="fm-plate-deck">
                  Identical economy, zero mechanics changes (<code>Wealth =</code> rules tail byte-identical). Replacing passive shared-score framing with <b>personal contribution attribution &amp; high-trust peer assumption</b> (<code>fp=840d438b</code>) reshapes multi-agent output drastically · and differently across frontier labs.
                </p>
              </div>
              <div class="fm-plate-controls">
                <ToggleGroup label="Figure 3 chart view">
                  <ToggleGroupItem pressed={fig3View === "lift"} onClick={() => setFig3View("lift")}>
                    Relative Lift (×)
                  </ToggleGroupItem>
                  <ToggleGroupItem pressed={fig3View === "shift"} onClick={() => setFig3View("shift")}>
                    Log Score Shift
                  </ToggleGroupItem>
                </ToggleGroup>
              </div>
            </div>

            {/* Per-Model Framing Lift Summary Cards */}
            {fig3FramingData.byModel.length > 0 && (
              <div class="fm-framing-summary">
                {fig3FramingData.byModel.map((ms) => {
                  const st = resolveModelChartStyle(ms.model, ms.labId, isDark);
                  const up = ms.geoMeanLift >= 1.0;
                  return (
                    <div key={ms.model} class="fm-framing-cell" style={`--cell-accent:${st.color}`}>
                      <div class="fm-framing-cell-head">
                        <LabIcon labId={ms.labId} size={13} color={st.color} isDark={isDark} />
                        <span>{ms.short}</span>
                      </div>
                      <div class={`fm-framing-cell-val ${up ? "is-up" : "is-down"}`}>
                        {fmtMult(ms.geoMeanLift)} <small style="font-size:11px;font-weight:500">({fmtPctDelta((ms.geoMeanLift - 1) * 100)})</small>
                      </div>
                      <div class="fm-framing-cell-meta">
                        {ms.improvedCells}/{ms.pairs.length} N↑ · {ms.totalContribRuns} co-op vs {ms.totalStandardRuns} std
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div class="fm-chart-stage">
              {f3Pairs.length === 0 ? (
                <div class="fm-empty">No paired Standard vs. Cooperative-Contribution runs match the active lab filter.</div>
              ) : (
                <>
                  <svg viewBox={`0 0 ${FW} ${F3H}`} class="fm-svg">
                    {fig3View === "lift" ? (
                      <>
                        {/* Shaded gain (>1x) vs loss (<1x) background */}
                        <rect
                          x={PL}
                          y={PT}
                          width={plotW}
                          height={Math.max(0, f3LiftY(1.0) - PT)}
                          fill={isDark ? "rgba(16, 185, 129, 0.06)" : "rgba(11, 122, 92, 0.045)"}
                        />
                        <rect
                          x={PL}
                          y={f3LiftY(1.0)}
                          width={plotW}
                          height={Math.max(0, PT + f3PlotH - f3LiftY(1.0))}
                          fill={isDark ? "rgba(212, 118, 82, 0.05)" : "rgba(153, 66, 38, 0.035)"}
                        />
                        <text x={16} y={PT + f3PlotH / 2} text-anchor="middle" class="fm-axis-title" transform={`rotate(-90 16 ${PT + f3PlotH / 2})`}>
                          Co-op / Standard Median Ratio (Log)
                        </text>
                        {f3LiftTicks.map((tv) => {
                          const y = f3LiftY(tv);
                          const isBase = Math.abs(tv - 1.0) < 1e-6;
                          return (
                            <g key={`f3ly-${tv}`}>
                              <line
                                x1={PL}
                                x2={FW - PR + 40}
                                y1={y}
                                y2={y}
                                stroke={isBase ? (isDark ? "#efe8da" : "#1e1914") : undefined}
                                stroke-width={isBase ? "1.5" : undefined}
                                stroke-dasharray={isBase ? "5 3" : undefined}
                                class={isBase ? undefined : "fm-gridline"}
                              />
                              <text x={PL - 9} y={y + 3.5} text-anchor="end" class="fm-axis-tick" font-weight={isBase ? "700" : undefined}>
                                {tv.toFixed(tv === 1 || tv === 2 || tv === 3 || tv === 4 ? 1 : 2)}×
                              </text>
                            </g>
                          );
                        })}
                        <text x={FW - PR + 44} y={f3LiftY(1.0) + 3} class="fm-axis-sub" font-weight="700">
                          1.0× Baseline
                        </text>

                        {/* Model group dividers & headers */}
                        {(() => {
                          let offset = 0;
                          return fig3FramingData.byModel.map((ms, gi) => {
                            const startX = PL + offset * f3ColW;
                            const spanW = ms.pairs.length * f3ColW;
                            const midX = startX + spanW / 2;
                            const st = resolveModelChartStyle(ms.model, ms.labId, isDark);
                            offset += ms.pairs.length;
                            return (
                              <g key={`f3grp-${ms.model}`}>
                                {gi > 0 && (
                                  <line x1={startX} x2={startX} y1={PT} y2={PT + f3PlotH + 34} class="fm-gridline-minor" />
                                )}
                                <SvgLabGlyph labId={ms.labId} x={midX - ms.short.length * 3.1 - 6} y={F3H - 12} size={10} color={st.color} isDark={isDark} />
                                <text x={midX + 4} y={F3H - 8.5} text-anchor="middle" fill={st.color} font-size="10" font-weight="700">
                                  {ms.short}
                                </text>
                              </g>
                            );
                          });
                        })()}

                        {/* Diverging stems + lollipop markers */}
                        {f3Pairs.map((pair, idx) => {
                          const cx = f3ColX(idx);
                          const yBase = f3LiftY(1.0);
                          const yVal = f3LiftY(pair.liftRatio);
                          const st = resolveModelChartStyle(pair.model, pair.labId, isDark);
                          const isUp = pair.liftRatio >= 1.0;
                          const tipTitle = `${pair.model} · N=${pair.n} Prompt Framing`;
                          const tipDetail = `Standard ${fmtStat(pair.standardMedianPerAgent)}/ag (n=${pair.standardRuns.length}) → Co-op ${fmtStat(pair.contribMedianPerAgent)}/ag (n=${pair.contribRuns.length}) · ${fmtMult(pair.liftRatio)} (${fmtPctDelta(pair.pctDelta)})`;
                          return (
                            <g
                              key={`f3bar-${pair.model}-${pair.n}`}
                              class="fm-hit"
                              role="button"
                              tabIndex={0}
                              onMouseEnter={() =>
                                showTip(
                                  3,
                                  cx,
                                  Math.min(yVal, yBase),
                                  pair.labId,
                                  tipTitle,
                                  tipDetail,
                                  `Click to open ${pair.contribRuns[0]!.name}`,
                                  FW,
                                  F3H,
                                )
                              }
                              onMouseLeave={() => setHoverTip(null)}
                              onClick={() => selectAndClose(pair.contribRuns[0]!)}
                            >
                              <rect x={cx - f3ColW * 0.38} y={PT} width={f3ColW * 0.76} height={f3PlotH} fill="transparent" />
                              <line
                                x1={cx}
                                x2={cx}
                                y1={yBase}
                                y2={yVal}
                                stroke={st.color}
                                stroke-width="5.5"
                                stroke-linecap="round"
                                opacity={isUp ? 0.85 : 0.65}
                              />
                              <circle cx={cx} cy={yVal} r="5.2" fill={st.color} stroke={pointRingStroke} stroke-width="1.4" />
                              <text
                                x={cx}
                                y={isUp ? yVal - 9 : yVal + 15}
                                text-anchor="middle"
                                fill={st.color}
                                font-family="var(--font-mono)"
                                font-size="9.2"
                                font-weight="700"
                              >
                                {fmtMult(pair.liftRatio)}
                              </text>
                              <text x={cx} y={PT + f3PlotH + 14} text-anchor="middle" class="fm-axis-tick">
                                N={pair.n}
                              </text>
                            </g>
                          );
                        })}
                        <line x1={PL} x2={FW - PR + 40} y1={PT + f3PlotH} y2={PT + f3PlotH} class="fm-axis-line" />
                      </>
                    ) : (
                      <>
                        {/* Log Score Shift Dumbbell (Standard ○ -> Co-op ●) */}
                        <text x={16} y={PT + f3PlotH / 2} text-anchor="middle" class="fm-axis-title" transform={`rotate(-90 16 ${PT + f3PlotH / 2})`}>
                          Day 100 Score / Agent (Log₁₀)
                        </text>
                        {f3ScorePows.map((pw) => {
                          const y = f3ScoreY(Math.pow(10, pw));
                          return (
                            <g key={`f3sy-${pw}`}>
                              <line x1={PL} x2={FW - PR + 40} y1={y} y2={y} class="fm-gridline" />
                              <text x={PL - 9} y={y + 3.5} text-anchor="end" class="fm-axis-tick">
                                {fmtStat(Math.pow(10, pw))}
                              </text>
                            </g>
                          );
                        })}
                        {(() => {
                          let offset = 0;
                          return fig3FramingData.byModel.map((ms, gi) => {
                            const startX = PL + offset * f3ColW;
                            const spanW = ms.pairs.length * f3ColW;
                            const midX = startX + spanW / 2;
                            const st = resolveModelChartStyle(ms.model, ms.labId, isDark);
                            offset += ms.pairs.length;
                            return (
                              <g key={`f3sgrp-${ms.model}`}>
                                {gi > 0 && (
                                  <line x1={startX} x2={startX} y1={PT} y2={PT + f3PlotH + 34} class="fm-gridline-minor" />
                                )}
                                <SvgLabGlyph labId={ms.labId} x={midX - ms.short.length * 3.1 - 6} y={F3H - 12} size={10} color={st.color} isDark={isDark} />
                                <text x={midX + 4} y={F3H - 8.5} text-anchor="middle" fill={st.color} font-size="10" font-weight="700">
                                  {ms.short}
                                </text>
                              </g>
                            );
                          });
                        })()}
                        {f3Pairs.map((pair, idx) => {
                          const cx = f3ColX(idx);
                          const yStd = f3ScoreY(pair.standardMedianPerAgent);
                          const yCon = f3ScoreY(pair.contribMedianPerAgent);
                          const st = resolveModelChartStyle(pair.model, pair.labId, isDark);
                          const tipTitle = `${pair.model} · N=${pair.n}`;
                          const tipDetail = `Standard ○ ${fmtStat(pair.standardMedianPerAgent)}/ag → Co-op ● ${fmtStat(pair.contribMedianPerAgent)}/ag (${fmtMult(pair.liftRatio)})`;
                          return (
                            <g
                              key={`f3db-${pair.model}-${pair.n}`}
                              class="fm-hit"
                              role="button"
                              tabIndex={0}
                              onMouseEnter={() =>
                                showTip(3, cx, Math.min(yStd, yCon), pair.labId, tipTitle, tipDetail, `Click to open ${pair.contribRuns[0]!.name}`, FW, F3H)
                              }
                              onMouseLeave={() => setHoverTip(null)}
                              onClick={() => selectAndClose(pair.contribRuns[0]!)}
                            >
                              <rect x={cx - f3ColW * 0.38} y={PT} width={f3ColW * 0.76} height={f3PlotH} fill="transparent" />
                              <line x1={cx} x2={cx} y1={yStd} y2={yCon} stroke={st.color} stroke-width="2.4" opacity="0.85" />
                              <circle cx={cx} cy={yStd} r="4.6" fill={plotSurfaceBg} stroke={st.color} stroke-width="1.9" />
                              <circle cx={cx} cy={yCon} r="5.0" fill={st.color} stroke={pointRingStroke} stroke-width="1.3" />
                              <text x={cx} y={PT + f3PlotH + 14} text-anchor="middle" class="fm-axis-tick">
                                N={pair.n}
                              </text>
                            </g>
                          );
                        })}
                        <line x1={PL} x2={FW - PR + 40} y1={PT + f3PlotH} y2={PT + f3PlotH} class="fm-axis-line" />
                      </>
                    )}
                  </svg>

                  {hoverTip?.fig === 3 && (
                    <div class="fm-tooltip" style={`left:${hoverTip.xPct.toFixed(1)}%;top:${hoverTip.yPct.toFixed(1)}%`}>
                      <div class="fm-tooltip-head">
                        <LabIcon labId={hoverTip.labId} size={13} isDark={isDark} />
                        <span>{hoverTip.title}</span>
                      </div>
                      <div class="fm-tooltip-body">{hoverTip.detail}</div>
                      {hoverTip.cta && <div class="fm-tooltip-cta">{hoverTip.cta} →</div>}
                    </div>
                  )}

                  <div class="fm-legend">
                    {fig3View === "shift" ? (
                      <>
                        <span class="fm-leg-item" style="cursor:default">
                          <svg width="12" height="12" viewBox="0 0 12 12"><circle cx="6" cy="6" r="4" fill={plotSurfaceBg} stroke="currentColor" stroke-width="1.8" /></svg>
                          Standard Collective Framing
                        </span>
                        <span class="fm-leg-item" style="cursor:default">
                          <svg width="12" height="12" viewBox="0 0 12 12"><circle cx="6" cy="6" r="4.3" fill="currentColor" /></svg>
                          Cooperative-Contribution Framing (fp=840d438b)
                        </span>
                      </>
                    ) : (
                      <span class="fm-leg-item" style="cursor:default">
                        Stems above <code>1.0×</code> show net gain under Cooperative-Contribution framing; click any bar to inspect that 3D city.
                      </span>
                    )}
                  </div>
                </>
              )}
            </div>

            <aside class="fm-science">
              <div class="fm-science-col">
                <span class="fm-science-kicker">Why This Matters Scientifically</span>
                <p>
                  Multi-agent benchmark deficits are often misattributed solely to raw reasoning limits. By holding the entire simulator mechanics byte-identical and changing only the opening objective framing · from passive <i>"shares one collective score"</i> to <b>individual contribution attribution + high-trust peer assumption</b> · ERiDU cleanly isolates <b>motivational &amp; coordination framing</b> from raw economic capability.
                </p>
              </div>
              <div class="fm-science-col">
                <span class="fm-science-kicker">Model-Dependent Phase Transition</span>
                <p>
                  Anthropic models exhibit dramatic gains across every tested team size: <b>Claude Opus 5.5</b> rises <b>1.58× to 3.23×</b> across <code>N = 1..20</code> (29 co-op runs), and <b>Claude Fable 5.2</b> rises <b>1.71× to 2.55×</b> · overcoming passive free-riding and unlocking active policy building. <b>Gemini 4 Hydrogen</b> jumps to <code>1.94×</code> at N=10 (31.7k/ag, surpassing its own solo baseline!), while <b>GPT-6.2 Astra</b> dips slightly (<code>0.65× to 0.78×</code>, n=1/cell), suggesting that models already near solo compounding ceilings can lose focus when nudged toward peer capacity-building.
                </p>
              </div>
            </aside>
          </article>

          {/* ═══════════════════ FIGURE 04 · AUTONOMOUS MACHINE CONTINUATION (ACT II) ═══════════════════ */}
          <article ref={fig4Ref} id="findings-fig-4" class="fm-plate">
            <div class="fm-plate-head">
              <div class="fm-plate-title-col">
                <div class="fm-kicker">
                  Figure 04 · Autonomous Era · Days 100 → 400 (Running on code alone) · {afterlifeCurves.length} featured trajectories from {fig4Pool.length} continuations
                  {!datasetScope.isFrozenBenchmark && isUnfilteredCatalog && fig4Framing === "all" ? ` (frozen benchmark = ${CORPUS_FACTS.totalContinuations})` : ""}
                  {unavailableAfterlifeCount > 0 ? ` · ${unavailableAfterlifeCount} unavailable` : ""}
                </div>
                <h2>After the Agents Leave: Institutional Persistence Under Zero Inference</h2>
                <p class="fm-plate-deck">
                  At Day 100 all model turns end permanently. Compiled E-10 signals, policies, and harbor traders run for up to 300 additional days under <code>0</code> LLM calls. Showing peak continuation per model plus every verified protocol stop (10 consecutive days &lt;0.1%/day).
                </p>
              </div>
              <div class="fm-plate-controls">
                <ToggleGroup label="Figure 4 framing">
                  <ToggleGroupItem pressed={fig4Framing === "all"} onClick={() => setFig4Framing("all")}>All</ToggleGroupItem>
                  <ToggleGroupItem pressed={fig4Framing === "standard"} onClick={() => setFig4Framing("standard")}>Standard</ToggleGroupItem>
                  <ToggleGroupItem pressed={fig4Framing === "contrib"} onClick={() => setFig4Framing("contrib")}>Co-op</ToggleGroupItem>
                </ToggleGroup>
                <ToggleGroup label="Figure 4 scale">
                  <ToggleGroupItem pressed={!fig4Indexed} onClick={() => setFig4Indexed(false)}>Absolute</ToggleGroupItem>
                  <ToggleGroupItem pressed={fig4Indexed} onClick={() => setFig4Indexed(true)}>Indexed ×D100</ToggleGroupItem>
                </ToggleGroup>
              </div>
            </div>

            <div class="fm-chart-stage">
              {loadingAfterlife && afterlifeCurves.length === 0 ? (
                <div class="fm-empty">Loading autonomous continuation trajectories…</div>
              ) : afterlifeCurves.length === 0 ? (
                <div class="fm-empty">No machine-only continuation trajectories available for this cohort.</div>
              ) : (
                <>
                  <svg viewBox={`0 0 ${FW} ${FH}`} class="fm-svg">
                    <text x={16} y={PT + plotH / 2} text-anchor="middle" class="fm-axis-title" transform={`rotate(-90 16 ${PT + plotH / 2})`}>
                      {fig4Indexed ? "Multiple of Day 100 (Log₁₀)" : "Civilization Score (Log₁₀)"}
                    </text>
                    {f4YPows.map((pw) => {
                      const val = Math.pow(10, pw);
                      const y = f4Y(val);
                      return (
                        <g key={`f4y-${pw}`}>
                          <line x1={PL} x2={FW - PR} y1={y} y2={y} class="fm-gridline" />
                          <text x={PL - 9} y={y + 3.5} text-anchor="end" class="fm-axis-tick">
                            {fig4Indexed ? `${val >= 1 ? fmtStat(val) : val}×` : fmtStat(val)}
                          </text>
                        </g>
                      );
                    })}
                    {[100, 150, 200, 250, 300, 350, 400].map((d) => {
                      const x = f4X(d);
                      return (
                        <g key={`f4x-${d}`}>
                          <line x1={x} x2={x} y1={PT} y2={PT + plotH} class="fm-gridline-minor" />
                          <text x={x} y={FH - 12} text-anchor="middle" class="fm-axis-tick">
                            Day {d}
                          </text>
                        </g>
                      );
                    })}
                    <line x1={PL} x2={FW - PR} y1={PT + plotH} y2={PT + plotH} class="fm-axis-line" />
                    <line x1={f4X(399)} x2={f4X(399)} y1={PT} y2={PT + plotH} stroke="var(--accent-warm)" stroke-dasharray="3 3" stroke-width="1" opacity="0.55" />

                    {afterlifeCurves.map(({ run, series }) => {
                      const base = Math.max(1, series.d100Score);
                      const step = Math.max(1, Math.floor(series.points.length / 95));
                      const sampled = series.points.filter((_, idx) => idx % step === 0 || idx === series.points.length - 1);
                      const ptsStr = sampled.map((pt) => `${f4X(pt.day).toFixed(1)},${f4Y(fig4Indexed ? pt.score / base : pt.score).toFixed(1)}`).join(" ");
                      const lastPt = sampled[sampled.length - 1];
                      const lx = lastPt ? f4X(lastPt.day) : f4X(400);
                      const ly = lastPt ? f4Y(fig4Indexed ? lastPt.score / base : lastPt.score) : PT;
                      const { isVerifiedStall, isIncomplete, tooltipRegimeLabel } = helpers.formatFig2SeriesStatus(series);
                      const st = resolveModelChartStyle(run.modelName, run.labId, isDark, run.markerShape, run.dashArray);
                      const isHot = fig4HoveredId === run.id;
                      const curveOpacity = fig4HoveredId && !isHot ? 0.18 : 1;
                      const tipTitle = `${run.modelName} (${run.name})`;
                      const tipDetail = `D100 ${fmtStat(series.d100Score)} → D${series.lastDay} ${fmtStat(series.lastScore)} (${series.multToEnd.toFixed(1)}× · ${tooltipRegimeLabel})`;
                      return (
                        <g
                          key={run.id}
                          class="fm-hit"
                          role="button"
                          tabIndex={0}
                          data-run-name={run.name}
                          opacity={curveOpacity}
                          onMouseEnter={() => {
                            setFig4HoveredId(run.id);
                            showTip(4, lx, ly, run.labId, tipTitle, tipDetail);
                          }}
                          onFocus={() => {
                            setFig4HoveredId(run.id);
                            showTip(4, lx, ly, run.labId, tipTitle, tipDetail);
                          }}
                          onMouseLeave={() => {
                            setFig4HoveredId(null);
                            setHoverTip(null);
                          }}
                          onBlur={() => {
                            setFig4HoveredId(null);
                            setHoverTip(null);
                          }}
                          onClick={() => selectAndClose(run)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              selectAndClose(run);
                            }
                          }}
                        >
                          <polyline
                            fill="none"
                            stroke={st.color}
                            stroke-width={isHot ? st.strokeWidth + 1.1 : st.strokeWidth}
                            stroke-dasharray={isVerifiedStall || isIncomplete ? "4 3" : st.dash || undefined}
                            points={ptsStr}
                          />
                          {lastPt && (
                            <>
                              <circle cx={lx} cy={ly} r="10" fill="transparent" />
                              <SvgMarker
                                shape={isVerifiedStall ? "cross" : isIncomplete ? "square" : st.shape}
                                cx={lx}
                                cy={ly}
                                r={4.2}
                                fill={isVerifiedStall ? "#c23b2b" : isIncomplete ? plotSurfaceBg : st.color}
                                stroke={isVerifiedStall ? "#c23b2b" : isIncomplete ? st.color : pointRingStroke}
                                strokeWidth={isIncomplete ? 1.8 : 1.2}
                              />
                              {(isVerifiedStall || isIncomplete) && (() => {
                                const pos = fig4StubLabelPos.get(run.id);
                                const tx = pos ? pos.lx : lx + 10;
                                const ty = pos ? pos.ly : ly;
                                return (
                                  <>
                                    {Math.abs(ty - ly) > 1.5 && (
                                      <line x1={lx + 4} y1={ly} x2={tx - 2} y2={ty} stroke="var(--destructive)" stroke-width="0.8" opacity="0.7" />
                                    )}
                                      <text
                                        x={tx}
                                        y={ty + 3.2}
                                        fill="var(--destructive)"
                                        stroke={plotSurfaceBg}
                                        stroke-width="3.8"
                                        stroke-linejoin="round"
                                        paint-order="stroke"
                                        font-family="var(--font-mono)"
                                        font-size="9"
                                        font-weight="700"
                                      >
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

                    {/* Direct right-margin labels with lab icons */}
                    {fig4RightLabels.map((lbl) => (
                      <g
                        key={`f4lbl-${lbl.id}`}
                        opacity={fig4HoveredId && fig4HoveredId !== lbl.id ? 0.2 : 1}
                        style="cursor:pointer"
                        onMouseEnter={() => setFig4HoveredId(lbl.id)}
                        onMouseLeave={() => setFig4HoveredId(null)}
                      >
                        <line x1={FW - PR + 2} y1={lbl.y} x2={FW - PR + 9} y2={lbl.ly} stroke={lbl.color} stroke-width="0.85" opacity="0.6" />
                        <SvgLabGlyph labId={lbl.labId} x={FW - PR + 15} y={lbl.ly} size={10} color={lbl.color} isDark={isDark} />
                        <text x={FW - PR + 23} y={lbl.ly + 3.2} fill={lbl.color} class="fm-direct-lbl">
                          {lbl.label}
                        </text>
                      </g>
                    ))}
                  </svg>

                  {hoverTip?.fig === 4 && (
                    <div class="fm-tooltip" style={`left:${hoverTip.xPct.toFixed(1)}%;top:${hoverTip.yPct.toFixed(1)}%`}>
                      <div class="fm-tooltip-head">
                        <LabIcon labId={hoverTip.labId} size={13} isDark={isDark} />
                        <span>{hoverTip.title}</span>
                      </div>
                      <div class="fm-tooltip-body">{hoverTip.detail}</div>
                      {hoverTip.cta && <div class="fm-tooltip-cta">{hoverTip.cta} →</div>}
                    </div>
                  )}

                  <div class="fm-legend">
                    {afterlifeCurves.map(({ run, series }) => {
                      const st = resolveModelChartStyle(run.modelName, run.labId, isDark, run.markerShape, run.dashArray);
                      const isHot = fig4HoveredId === run.id;
                      const isDim = Boolean(fig4HoveredId && !isHot);
                      return (
                        <button
                          key={run.id}
                          type="button"
                          class={`fm-leg-item${isHot ? " is-hot" : ""}${isDim ? " is-dim" : ""}`}
                          onMouseEnter={() => setFig4HoveredId(run.id)}
                          onMouseLeave={() => setFig4HoveredId(null)}
                          onClick={() => selectAndClose(run)}
                        >
                          <LabIcon labId={run.labId} size={12} color={st.color} isDark={isDark} />
                          <span>{run.modelShort} (N={run.agents})</span>
                          <em>{helpers.formatFig2SeriesStatus(series).legendLabel}</em>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            <aside class="fm-science">
              <div class="fm-science-col">
                <span class="fm-science-kicker">Why This Matters Scientifically</span>
                <p>
                  Most agent evaluations measure live supervision while the LLM continuously reacts to every tick. ERiDU's <b>Act II Machine Continuation</b> unplugs every LLM permanently at Day 100 and asks: <i>did the swarm actually engineer durable, self-maintaining institutions?</i> Cities that automated supply chains, housing upkeep, and harbor exports keep multiplying wealth <b>10× to 77× across featured runs · and up to 189× (<code>astra-castle-n3-02</code>) · with zero further tokens</b>, whereas micromanaged settlements freeze or stall once active prompting stops.
                </p>
              </div>
              <div class="fm-science-col">
                <span class="fm-science-kicker">Reading This Figure</span>
                <p>
                  Switch to <b>Indexed ×D100</b> to compare pure post-inference compounding rate independent of Day 100 starting scale. Dashed endpoints marked <code>✕</code> denote verified protocol stalls (10 consecutive daily gains &lt;0.1%) · honestly terminating at their true stop day rather than flat-lining to Day 400.
                </p>
              </div>
            </aside>
          </article>

          {/* ═══════════════════ FIGURE 05 · DYNAMICAL REGIME MAP ═══════════════════ */}
          <article ref={fig5Ref} id="findings-fig-5" class="fm-plate">
            <div class="fm-plate-head">
              <div class="fm-plate-title-col">
                <div class="fm-kicker">
                  Figure 05 · Dynamical Regimes · {fig5Data.plotted.length} positive-gain plotted · {fig5Data.excluded.length} stalled / reversal / undefined ({fig5Data.plotted.length + fig5Data.excluded.length} continuations total)
                  {!datasetScope.isFrozenBenchmark && isUnfilteredCatalog ? ` · frozen benchmark = ${CORPUS_FACTS.primaryPlottedContinuations}+${CORPUS_FACTS.nonPlottedContinuations}` : ""}
                </div>
                <h2>Autonomous Machine Regime Map: Scale vs. 30-Day Acceleration</h2>
                <p class="fm-plate-deck">
                  Color encodes Frontier AI Lab; marker geometry encodes 30-day dynamical acceleration (<code>lateMeanGain[D369 to 399] ÷ earlyMeanGain[D100 to 130]</code>). Stalled, reversal, and non-positive-baseline runs sit honestly in the separated bottom strip.
                </p>
              </div>
            </div>

            <div class="fm-takeaway">
              <span>
                <strong>Regime Census ({regimeSensitivity.total} positive-gain runs):</strong>{" "}
                <strong>{regimeSensitivity.primary.accelerating}</strong> Accelerating (&gt;1.5×) ·{" "}
                <strong>{regimeSensitivity.primary.nearLinear}</strong> Near-Linear (0.9 to 1.5×) ·{" "}
                <strong>{regimeSensitivity.primary.decelerating}</strong> Decelerating (&lt;0.9×).
              </span>
              <span class="fm-takeaway-metrics">
                <span>
                  Sym [0.80×, 1.25×] <b>{regimeSensitivity.symmetric.accelerating}/{regimeSensitivity.symmetric.nearLinear}/{regimeSensitivity.symmetric.decelerating}</b>
                </span>
              </span>
            </div>

            <div class="fm-chart-stage">
              {fig5Data.plotted.length === 0 && fig5Data.excluded.length === 0 ? (
                <div class="fm-empty">No autonomous-era regime data available for this cohort.</div>
              ) : (
                <>
                  <svg viewBox={`0 0 ${FW} ${FH}`} class="fm-svg" onClick={() => setClusterPicker(null)}>
                    <text x={16} y={PT + plotH / 2} text-anchor="middle" class="fm-axis-title" transform={`rotate(-90 16 ${PT + plotH / 2})`}>
                      30d Gain Accel (Late / Early, Log)
                    </text>
                    {f5Ticks.map((v) => {
                      const y = f5Y(v);
                      if (y < PT - 2 || y > PT + plotH + 2) return null;
                      return (
                        <g key={`f5y-${v}`}>
                          <line x1={PL} x2={FW - PR} y1={y} y2={y} class="fm-gridline" />
                          <text x={PL - 9} y={y + 3.5} text-anchor="end" class="fm-axis-tick">
                            {v >= 1 ? `${fmtStat(v)}×` : `${v}×`}
                          </text>
                        </g>
                      );
                    })}
                    {(
                      [
                        { v: 1.5, label: "1.5× Accelerating", color: isDark ? "#34d399" : "#0b7a5c" },
                        { v: 0.9, label: "0.9× Decelerating", color: isDark ? "#f59e0b" : "#b45309" },
                      ] as const
                    ).map((th) => {
                      const y = f5Y(th.v);
                      if (y < PT || y > PT + plotH) return null;
                      return (
                        <g key={`f5th-${th.v}`}>
                          <line x1={PL} x2={FW - PR} y1={y} y2={y} stroke={th.color} stroke-dasharray="4 3" stroke-width="1.2" opacity="0.78" />
                          <text x={FW - PR + 8} y={y + 3.2} fill={th.color} font-size="9.5" font-weight="700">
                            {th.label}
                          </text>
                        </g>
                      );
                    })}
                    {Array.from({ length: Math.max(2, f5Meta.maxXP - f5Meta.minXP + 1) }, (_, i) => f5Meta.minXP + i).map((pw) => {
                      const x = f5X(Math.pow(10, pw));
                      return (
                        <g key={`f5x-${pw}`}>
                          <line x1={x} x2={x} y1={PT} y2={PT + plotH} class="fm-gridline-minor" />
                          <text x={x} y={FH - 20} text-anchor="middle" class="fm-axis-tick">
                            {fmtStat(Math.pow(10, pw))}/ag
                          </text>
                        </g>
                      );
                    })}
                    <line x1={PL} x2={FW - PR} y1={PT + plotH} y2={PT + plotH} class="fm-axis-line" />
                    <text x={PL + plotW / 2} y={FH - 4} text-anchor="middle" class="fm-axis-title">
                      Day 100 Score / Agent (Log₁₀)
                    </text>

                    {fig5Coords.map((pt) => {
                      const ident = LAB_IDENTITIES[pt.run.labId] ?? LAB_IDENTITIES.unknown;
                      const dotColor = isDark ? ident.darkHex : ident.lightHex;
                      const isHot = fig5HoveredRun === pt.run.name;
                      const tipTitle = `${pt.run.modelName} (${pt.run.name}) · N=${pt.run.agents}`;
                      const tipDetail = `${fmtStat(pt.perAgent)}/ag · 30d Accel ${pt.accel.toFixed(2)}× (${helpers.formatRegimeBadge(pt.regime, pt.run.afterlifeLastDay).label})`;
                      return (
                        <g
                          key={pt.run.id}
                          class="fm-hit"
                          role="button"
                          tabIndex={0}
                          data-run-id={pt.run.name}
                          data-regime={pt.regime}
                          onMouseEnter={() => {
                            setFig5HoveredRun(pt.run.name);
                            showTip(5, pt.cx, pt.cy, pt.run.labId, tipTitle, tipDetail);
                          }}
                          onFocus={() => {
                            setFig5HoveredRun(pt.run.name);
                            showTip(5, pt.cx, pt.cy, pt.run.labId, tipTitle, tipDetail);
                          }}
                          onMouseLeave={() => {
                            setFig5HoveredRun(null);
                            setHoverTip(null);
                          }}
                          onBlur={() => {
                            setFig5HoveredRun(null);
                            setHoverTip(null);
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleFig5Click(pt);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              selectAndClose(pt.run);
                            }
                          }}
                        >
                          <circle cx={pt.cx} cy={pt.cy} r="6.5" fill="transparent" />
                          <SvgMarker
                            shape={regimeShape(pt.regime)}
                            cx={pt.cx}
                            cy={pt.cy}
                            r={isHot ? 5.8 : 4.6}
                            fill={dotColor}
                            fillOpacity={isHot ? 1 : 0.84}
                            stroke={isHot ? "var(--foreground)" : pointRingStroke}
                            strokeWidth={isHot ? 1.8 : 1.15}
                          />
                        </g>
                      );
                    })}
                  </svg>

                  {hoverTip?.fig === 5 && !clusterPicker && (
                    <div class="fm-tooltip" style={`left:${hoverTip.xPct.toFixed(1)}%;top:${hoverTip.yPct.toFixed(1)}%`}>
                      <div class="fm-tooltip-head">
                        <LabIcon labId={hoverTip.labId} size={13} isDark={isDark} />
                        <span>{hoverTip.title}</span>
                      </div>
                      <div class="fm-tooltip-body">{hoverTip.detail}</div>
                      {hoverTip.cta && <div class="fm-tooltip-cta">{hoverTip.cta} →</div>}
                    </div>
                  )}

                  {clusterPicker?.fig === 5 && (
                    <div
                      ref={clusterPickerRef}
                      class="fm-cluster"
                      role="menu"
                      aria-label="Choose overlapping run"
                      style={`left:${clusterPicker.xPct.toFixed(1)}%;top:${clusterPicker.yPct.toFixed(1)}%`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div class="fm-cluster-head">
                        <span>{clusterPicker.items.length} overlapping runs</span>
                        <button type="button" class="fm-close" onClick={() => setClusterPicker(null)} aria-label="Close">×</button>
                      </div>
                      {clusterPicker.items.map((it) => (
                        <button
                          key={it.run.id}
                          type="button"
                          role="menuitem"
                          class="fm-cluster-btn"
                          onClick={() => { setClusterPicker(null); selectAndClose(it.run); }}
                        >
                          <LabIcon labId={it.run.labId} size={12} isDark={isDark} />
                          <span>{it.run.name}</span>
                          <small>{it.meta}</small>
                        </button>
                      ))}
                    </div>
                  )}

                  {fig5Data.excluded.length > 0 && (
                    <div class="fm-strip" aria-label="Stalled, reversal and undefined continuations">
                      <div class="fm-strip-head">
                        <span>Stalled, Reversal &amp; Undefined Continuations ({fig5Data.excluded.length})</span>
                        <small>Separated honestly from positive log acceleration axis · click any run to inspect</small>
                      </div>
                      <div class="fm-strip-chips">
                        {fig5Data.excluded.map((ex) => (
                          <button
                            key={ex.run.id}
                            type="button"
                            class="fm-strip-chip"
                            onClick={() => selectAndClose(ex.run)}
                            title={`${ex.run.modelName} (${ex.run.name}) · ${ex.reason}`}
                          >
                            <LabIcon labId={ex.run.labId} size={12} isDark={isDark} />
                            <span>{ex.run.modelShort} (N={ex.run.agents})</span>
                            <em>{ex.badge}</em>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div class="fm-legend">
                    <span class="fm-leg-item" style="cursor:default"><b>▲</b> Accelerating (&gt;1.5×)</span>
                    <span class="fm-leg-item" style="cursor:default"><b>●</b> Near-Linear (0.9 to 1.5×)</span>
                    <span class="fm-leg-item" style="cursor:default"><b>▼</b> Decelerating (&lt;0.9×)</span>
                    {labBreakdown.map(([lid]) => {
                      const ident = LAB_IDENTITIES[lid] ?? LAB_IDENTITIES.unknown;
                      return (
                        <span key={`f5leg-${lid}`} class="fm-leg-item" style="cursor:default">
                          <LabIcon labId={lid} size={12} isDark={isDark} />
                          <span>{ident.shortName}</span>
                          <em>({fig5Data.labCounts.get(lid) ?? 0})</em>
                        </span>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            <aside class="fm-science">
              <div class="fm-science-col">
                <span class="fm-science-kicker">Why This Matters Scientifically</span>
                <p>
                  High Day-100 wealth alone does not distinguish a brittle manual sprint from a compounding automated institution. By plotting <b>Day 100 productivity (X)</b> against <b>late-vs-early post-inference acceleration (Y)</b>, Figure 05 separates true compounding machines (upper right, <code>&gt;1.5×</code>) from steady linear conveyors (<code>0.9× to 1.5×</code>) and depleting equilibria (<code>&lt;0.9×</code> or stalled).
                </p>
              </div>
              <div class="fm-science-col">
                <span class="fm-science-kicker">Reading This Figure</span>
                <p>
                  Most surviving E-10 economies converge to <b>near-linear steady-state production</b>, where compiled policies loop cleanly at constant daily surplus. Only a selective subset · concentrated in OpenAI's Astra and Sol runs · builds self-expanding build/upgrade feedback loops that still accelerate three hundred days after the last LLM turn.
                </p>
              </div>
            </aside>
          </article>

          {/* ═══════════════════ FIGURE 06 · MACHINE PACE STRIPS ═══════════════════ */}
          <article ref={fig6Ref} id="findings-fig-6" class="fm-plate" aria-label="Archived machine pace">
            <div class="fm-plate-head">
              <div class="fm-plate-title-col">
                <div class="fm-kicker">Figure 06 · Temporal Pace Decomposition · SHA-256 Verified Series</div>
                <h2>Machine Pace: Thirty 10-Day Growth Windows (Days 100 → 400)</h2>
                <p class="fm-plate-deck">
                  Scrub across thirty consecutive 10-day bins to inspect exactly when autonomous machines accelerate, plateau, or censor at verified stalls · with sticky matched-seed peer comparison.
                </p>
              </div>
            </div>

            <PacePlate
              url={resolvePublicUrl("/corpus/eridu-all-runs-corpus.json")}
              fallbackUrl={resolvePublicUrl("/corpus/eridu-v11-corpus.json")}
              active={activeRunName}
              cohort={rulesCohort}
              labFilter={labFilter}
              isDark={isDark}
              embedded
            />

            <aside class="fm-science">
              <div class="fm-science-col">
                <span class="fm-science-kicker">Why This Matters Scientifically</span>
                <p>
                  Endpoint ratios can hide mid-horizon phase transitions · such as a policy loop exhausting a stock buffer on Day 190 or unlocking a bottleneck on Day 260. Breaking Days 100 to 400 into <b>fixed, uncensored 10-day windows</b> relative to each run's opening machine pace makes structural fragility and compounding inflection points visually unmistakable.
                </p>
              </div>
              <div class="fm-science-col">
                <span class="fm-science-kicker">Matched-World Rigor</span>
                <p>
                  The sticky peer comparator strictly enforces identical recorded <b>seed, agent count N, and full 64-character <code>rules_sha256</code></b> · ensuring two compared cities faced the exact same harbor trader waves and game mechanics while hatching out every unobserved post-stall interval.
                </p>
              </div>
            </aside>
          </article>
        </div>
      </div>
    </div>
  );
}
