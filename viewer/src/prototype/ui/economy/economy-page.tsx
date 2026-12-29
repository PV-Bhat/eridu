/**
 * Open Eridu — Economy Folio Page (`ui/economy/economy-page.tsx`).
 * Sprint 8 Track C — §III-D (Law 1–Law 6).
 *
 * Replaces the legacy dark espresso `ScoresModal` with a native Parchment &
 * Nocturnal Folio sheet inside `FolioFrame`:
 *   - Sentence-case tabs: Overview · Trajectory · Agent matrix
 *   - Figures row with token sparklines & verified score subtraction
 *   - Single stacked Wealth Composition bar from semantic CSS tokens
 *   - Leaderboard with `<GovernorSeal>` & house nicknames (never raw `Agent-N`)
 *   - 10 sorted Stockpile rows & Cargo moved today with painted `<GoodIcon>`
 *   - Unified governor state summary from `summarizeGovernorStates()`
 *   - Tokenized Trajectory SVG chart on `--surface` (zero navy island)
 */

import { useCallback, useEffect, useMemo, useState } from "preact/hooks";
import { getAgentColorIdentity } from "../../agent-palette";
import { GOOD_LABELS, GOOD_ORDER, GoodIcon, type GoodId } from "../../assets/icons";
import { fmtStat } from "../../brand";
import {
  aggregateCityEconomy,
  computeGiniAndTopShare,
  deriveArchetypeFromRoles,
  formatCompact,
  formatRegimeBadge,
  formatValidationReason,
  hasValidAfterlifeTelemetry,
  niceDayTicks,
  rankAgentsByMetric,
  resolveMachineDayDisplay,
  trajectoryDayFromRatio,
  trendLogTransform,
  wealthCompositionOf,
  type AfterlifeLoadState,
  type LeaderboardSortKey,
  type MaybeValidatedSeries,
  type ObservatoryModalTab,
  type RunHistoryData,
  type StatSeries,
  type TimelineDayPoint,
} from "../../hud-model";
import {
  clearAfterlifeCache,
  isCommunitySourceId,
  listAvailableRuns,
  loadResearchDay,
  loadRunAfterlifeResult,
  resolvePublicUrl,
} from "../../run-adapter";
import type { ResearchDayFrame } from "../../types";
import {
  FolioFrame,
  GovernorSeal,
  StateMark,
  formatGovernorStateSummary,
  formatPolicyThroughput,
  plural,
  resolveGovernorState,
  summarizeGovernorStates,
  type FolioPage,
} from "../kit";
import "./economy.css";

function normalizeGoodId(raw: string): GoodId | null {
  const clean = raw.toLowerCase().trim();
  if (clean === "wood") return "timber";
  if (clean === "brick") return "bricks";
  return (GOOD_ORDER as readonly string[]).includes(clean) ? (clean as GoodId) : null;
}

function wealthSegmentToken(label: string): { displayLabel: string; cssVar: string } {
  const low = label.toLowerCase();
  if (low.includes("building")) return { displayLabel: "Buildings", cssVar: "var(--lapis)" };
  if (low.includes("stock")) return { displayLabel: "Stockpiles", cssVar: "var(--c-goods)" };
  if (low.includes("public") || low.includes("monument") || low.includes("citadel")) {
    return { displayLabel: "Citadel and monuments", cssVar: "var(--vermilion)" };
  }
  return { displayLabel: "Coin", cssVar: "var(--c-fired)" };
}

function seriesTokenColor(id: string): string {
  switch (id) {
    case "score":
      return "var(--dawn-ink)";
    case "buildings":
      return "var(--lapis)";
    case "stock":
      return "var(--c-goods)";
    case "policies":
      return "var(--c-fired)";
    case "signals":
    case "workers":
      return "var(--c-signal)";
    case "transfers":
    case "firings":
    case "refusals":
      return "var(--vermilion)";
    default:
      return "var(--lapis)";
  }
}

function historyFromTimeline(timeline: readonly TimelineDayPoint[]): RunHistoryData | null {
  if (!timeline || timeline.length < 2) return null;
  const sorted = [...timeline].filter((p) => p.day >= 1).sort((a, b) => a.day - b.day);
  if (sorted.length < 2) return null;
  return {
    days: sorted.map((p) => p.day),
    series: [
      { id: "score", label: "Score", color: seriesTokenColor("score"), values: sorted.map((p) => p.score) },
      { id: "buildings", label: "Buildings value", color: seriesTokenColor("buildings"), values: sorted.map((p) => p.buildingsValue) },
      { id: "workers", label: "Workforce", color: seriesTokenColor("workers"), values: sorted.map((p) => p.workers) },
      { id: "policies", label: "Policies", color: seriesTokenColor("policies"), values: sorted.map((p) => p.policies) },
      { id: "refusals", label: "Refusals", color: seriesTokenColor("refusals"), values: sorted.map((p) => p.refusals) },
    ],
  };
}

/** Load multi-day history for Trajectory tab (uses token color vars, zero hex literals). */
async function loadObservatoryHistory(
  rawSourceId: string,
  totalDays: number,
  fallbackTimeline?: readonly TimelineDayPoint[],
  runName?: string,
): Promise<RunHistoryData> {
  let sourceId = rawSourceId.trim();
  const cleanRunName = runName?.trim() ?? "";

  // Resolve short run names (e.g. `astra-castle-n20-02`) or `"auto"` against the active run catalog.
  if (
    !sourceId ||
    sourceId === "auto" ||
    (!sourceId.startsWith("synthetic:") && !isCommunitySourceId(sourceId) && !sourceId.includes("/"))
  ) {
    try {
      const runs = await listAvailableRuns();
      const matched = runs.find(
        (r) =>
          r.id === sourceId ||
          r.name === sourceId ||
          r.communitySlug === sourceId ||
          r.id === `cities/${sourceId}` ||
          (cleanRunName !== "" && (r.name === cleanRunName || r.id === cleanRunName)),
      );
      if (matched) {
        sourceId = matched.id;
      } else if (cleanRunName && !sourceId.includes("/") && !sourceId.startsWith("synthetic:")) {
        sourceId = `runs/${cleanRunName}/export`;
      }
    } catch {
      if (cleanRunName && !sourceId.includes("/") && !sourceId.startsWith("synthetic:")) {
        sourceId = `runs/${cleanRunName}/export`;
      }
    }
  }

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
        { id: "score", label: "Score", color: seriesTokenColor("score"), values: frames.map((f) => f.score) },
        { id: "buildings", label: "Buildings", color: seriesTokenColor("buildings"), values: frames.map((f) => f.totalBuildings) },
        { id: "policies", label: "Policies", color: seriesTokenColor("policies"), values: frames.map((f) => f.totalPolicies) },
        { id: "firings", label: "Policy runs", color: seriesTokenColor("firings"), values: frames.map((f) => f.totalFiringsToday) },
        { id: "sleep", label: "Asleep agents", color: seriesTokenColor("sleep"), values: frames.map((f) => f.asleepCount) },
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
    const res = await fetch(
      resolvePublicUrl(`/cities/${encodeURIComponent(slug)}/cache/export/observer/aggregates/daily_summary.json`),
      { cache: "no-store" },
    );
    if (res.ok) {
      const parsed = (await res.json()) as { days?: typeof rows } | typeof rows;
      rows = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.days) ? parsed.days : [];
    }
    rows = [...rows].filter((r) => r.day >= 1).sort((a, b) => a.day - b.day);
  } else {
    const candidateBases = [sourceId];
    if (cleanRunName) {
      const canonicalExport = `runs/${cleanRunName}/export`;
      if (!candidateBases.includes(canonicalExport)) candidateBases.push(canonicalExport);
    }
    const { openCachedRun } = await import("../../../load");
    for (const base of candidateBases) {
      try {
        const run = await openCachedRun(base);
        rows = [...run.summary].filter((r) => r.day >= 1).sort((a, b) => a.day - b.day);
        if (rows.length >= 2) break;
      } catch {
        // Try next candidate or direct daily_summary endpoint below.
      }
    }
    if (rows.length < 2) {
      for (const base of candidateBases) {
        try {
          const cleanBase = base.replace(/^\/+/, "").replace(/\/+$/, "");
          const summaryUrl = cleanBase.startsWith("data/")
            ? resolvePublicUrl(`/${cleanBase}/observer/aggregates/daily_summary.json`)
            : resolvePublicUrl(`/data/${cleanBase}/observer/aggregates/daily_summary.json`);
          const res = await fetch(summaryUrl, { cache: "no-store" });
          if (res.ok) {
            const parsed = (await res.json()) as { days?: typeof rows } | typeof rows;
            const parsedRows = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.days) ? parsed.days : [];
            rows = [...parsedRows].filter((r) => r.day >= 1).sort((a, b) => a.day - b.day);
            if (rows.length >= 2) break;
          }
        } catch {
          // Continue through fallbacks.
        }
      }
    }
    if (rows.length < 2) {
      const fromTl = fallbackTimeline ? historyFromTimeline(fallbackTimeline) : null;
      if (fromTl) return fromTl;
      // Last resort: sample evenly spaced days through `loadResearchDay` (instant in-RAM hit for `.epack` runs).
      const count = Math.max(2, totalDays);
      const step = count > 25 ? Math.ceil(count / 25) : 1;
      const sampleDays: number[] = [];
      for (let d = 1; d <= count; d += step) sampleDays.push(d);
      if (sampleDays[sampleDays.length - 1] !== count) sampleDays.push(count);
      const sampledFrames = await Promise.all(sampleDays.map((d) => loadResearchDay(sourceId, d, undefined, false)));
      return {
        days: sampleDays,
        series: [
          { id: "score", label: "Score", color: seriesTokenColor("score"), values: sampledFrames.map((f) => f.score) },
          { id: "buildings", label: "Buildings", color: seriesTokenColor("buildings"), values: sampledFrames.map((f) => f.totalBuildings) },
          { id: "policies", label: "Policies", color: seriesTokenColor("policies"), values: sampledFrames.map((f) => f.totalPolicies) },
          { id: "workers", label: "Workforce", color: seriesTokenColor("workers"), values: sampledFrames.map((f) => f.agents.reduce((s, a) => s + a.workers, 0)) },
          { id: "firings", label: "Policy runs", color: seriesTokenColor("firings"), values: sampledFrames.map((f) => f.totalFiringsToday) },
        ],
      };
    }
  }
  const days = rows.map((r) => r.day);
  return {
    days,
    series: [
      { id: "score", label: "Score", color: seriesTokenColor("score"), values: rows.map((r) => r.score) },
      { id: "buildings", label: "Buildings value", color: seriesTokenColor("buildings"), values: rows.map((r) => r.components?.buildings ?? 0) },
      { id: "stock", label: "Stockpiles value", color: seriesTokenColor("stock"), values: rows.map((r) => r.components?.stock ?? 0) },
      { id: "policies", label: "Policies", color: seriesTokenColor("policies"), values: rows.map((r) => r.automation?.policies ?? 0) },
      { id: "signals", label: "Signals", color: seriesTokenColor("signals"), values: rows.map((r) => r.automation?.signals ?? 0) },
      { id: "transfers", label: "Peer trade", color: seriesTokenColor("transfers"), values: rows.map((r) => (r.gives ?? 0) + (r.takes ?? 0)) },
      { id: "workers", label: "Workforce", color: seriesTokenColor("workers"), values: rows.map((r) => r.workers ?? 0) },
      { id: "refusals", label: "Refusals", color: seriesTokenColor("refusals"), values: rows.map((r) => r.refusals ?? 0) },
    ],
  };
}

/** Tokenized inline SVG trend sparkline (ink for metrics; dawn-ink for Score only). */
function MiniSparklineSvg({
  values,
  color = "var(--ink)",
  width = 68,
  height = 24,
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
  const ci =
    currentIdx !== undefined ? Math.max(0, Math.min(values.length - 1, currentIdx)) : values.length - 1;
  return (
    <svg class="econ-spark" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <polygon points={area} fill={color} opacity="0.14" />
      <polyline fill="none" stroke={color} stroke-width="1.6" stroke-linejoin="round" points={line} />
      <circle cx={xOf(ci)} cy={yOf(values[ci] ?? 0)} r="2.2" fill={color} />
    </svg>
  );
}

export const LEADERBOARD_SORTS: readonly { id: LeaderboardSortKey; label: string }[] = [
  { id: "wealth", label: "Wealth" },
  { id: "buildings", label: "Buildings" },
  { id: "coin", label: "Coin" },
  { id: "workers", label: "Workers" },
  { id: "policies", label: "Policies" },
];

export const OBSERVATORY_MODAL_TABS: readonly { id: ObservatoryModalTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "trends", label: "Trajectory" },
  { id: "matrix", label: "Agent matrix" },
];

/** Unified Economy Folio Page (Overview · Trajectory · Agent matrix). */
export function ScoresModal({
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
  onChangeFolioPage,
  act2 = false,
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
  onChangeFolioPage?: (page: FolioPage) => void;
  act2?: boolean;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<ObservatoryModalTab>(initialTab);
  const [sortKey, setSortKey] = useState<LeaderboardSortKey>("wealth");

  const [history, setHistory] = useState<RunHistoryData | null>(null);
  const [localAfterlifeLoad, setLocalAfterlifeLoad] = useState<AfterlifeLoadState>({
    status: "idle",
    series: null,
  });
  const [localAfterlifeRetry, setLocalAfterlifeRetry] = useState(0);
  const [histErr, setHistErr] = useState<string | null>(null);
  const [enabled, setEnabled] = useState<Set<string>>(() => new Set(["score"]));
  const [logScale, setLogScale] = useState(true);
  const [trajDomain, setTrajDomain] = useState<"full" | "act1">("full");
  const [hoverDay, setHoverDay] = useState<number | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const effectiveSourceId =
    frame.sourceId && frame.sourceId !== "auto" ? frame.sourceId : sourceId;

  useEffect(() => {
    let alive = true;
    setHistErr(null);
    loadObservatoryHistory(effectiveSourceId, frame.totalDays, timeline, frame.runName).then(
      (h) => {
        if (alive) setHistory(h);
      },
      (e: unknown) => {
        if (alive) setHistErr(e instanceof Error ? e.message : String(e));
      },
    );
    if (!afterlifeLoad) {
      if (!frame.isSynthetic && frame.runName) {
        setLocalAfterlifeLoad({ status: "loading", series: null });
        loadRunAfterlifeResult(frame.runName)
          .then((res) => {
            if (alive) setLocalAfterlifeLoad(res);
          })
          .catch((err) => {
            if (alive) {
              setLocalAfterlifeLoad({
                status: "error",
                series: null,
                error: err instanceof Error ? err.message : String(err),
              });
            }
          });
      } else {
        setLocalAfterlifeLoad({ status: "missing", series: null });
      }
    }
    return () => {
      alive = false;
    };
  }, [effectiveSourceId, frame.totalDays, frame.isSynthetic, frame.runName, afterlifeLoad, localAfterlifeRetry]);

  const effectiveHistory = useMemo(
    () => (history && history.days.length >= 2 ? history : historyFromTimeline(timeline)),
    [history, timeline],
  );

  const effectiveAfterlifeLoad = afterlifeLoad ?? localAfterlifeLoad;
  const rawAfterlife = effectiveAfterlifeLoad.status === "ok" ? effectiveAfterlifeLoad.series : null;
  const afterlifeInvalidReason =
    rawAfterlife &&
    ((rawAfterlife as MaybeValidatedSeries).valid === false ||
      (rawAfterlife as MaybeValidatedSeries).contiguous === false)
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
  const ltExt = frame.ledgerTotals as
    | (NonNullable<ResearchDayFrame["ledgerTotals"]> & { totalWealth?: number })
    | undefined;
  const grossWealthTotal = useMemo(() => {
    const compSum = wealthComp.reduce((s, x) => s + x.value, 0);
    return ltExt?.totalWealth && ltExt.totalWealth > 0 ? ltExt.totalWealth : compSum;
  }, [wealthComp, ltExt?.totalWealth]);
  const startWealthVal = Math.max(0, Math.round(frame.startWealth ?? Math.max(0, grossWealthTotal - econ.score)));
  const scoreSubtractionExact =
    grossWealthTotal > 0 &&
    startWealthVal > 0 &&
    Math.abs(grossWealthTotal - startWealthVal - econ.score) <= Math.max(2, econ.score * 0.005);
  const computeSurplusVal = Math.max(0, ltExt?.computeSurplus ?? 0);

  const ranked = useMemo(() => rankAgentsByMetric(frame.agents, sortKey), [frame.agents, sortKey]);
  const totalAgentWealth = useMemo(
    () => Math.max(1, frame.agents.reduce((sum, a) => sum + Math.max(0, a.wealth), 0)),
    [frame.agents],
  );
  const concentration = useMemo(
    () => computeGiniAndTopShare(frame.agents.map((a) => a.wealth)),
    [frame.agents],
  );

  // Canonical 10-good sorted Stockpile rows
  const stockpileRows = useMemo(() => {
    const map = new Map<GoodId, number>();
    for (const g of GOOD_ORDER) map.set(g, 0);
    for (const entry of econ.stockpiles) {
      const id = normalizeGoodId(entry.good);
      if (id) map.set(id, (map.get(id) ?? 0) + Math.max(0, entry.qty));
    }
    return [...map.entries()]
      .map(([good, qty]) => ({ good, label: GOOD_LABELS[good], qty }))
      .sort((a, b) => b.qty - a.qty || GOOD_ORDER.indexOf(a.good) - GOOD_ORDER.indexOf(b.good));
  }, [econ.stockpiles]);
  const maxStockQty = useMemo(
    () => Math.max(1, ...stockpileRows.map((r) => r.qty)),
    [stockpileRows],
  );
  const totalStockUnits = useMemo(
    () => stockpileRows.reduce((s, r) => s + r.qty, 0),
    [stockpileRows],
  );

  // Canonical sorted Cargo Moved Today rows
  const cargoRows = useMemo(() => {
    const map = new Map<GoodId, number>();
    for (const entry of econ.tradeGoodsToday) {
      const id = normalizeGoodId(entry.good);
      if (id && entry.qty > 0) map.set(id, (map.get(id) ?? 0) + entry.qty);
    }
    return [...map.entries()]
      .map(([good, qty]) => ({ good, label: GOOD_LABELS[good], qty }))
      .sort((a, b) => b.qty - a.qty || GOOD_ORDER.indexOf(a.good) - GOOD_ORDER.indexOf(b.good));
  }, [econ.tradeGoodsToday]);
  const maxCargoQty = useMemo(() => Math.max(1, ...cargoRows.map((r) => r.qty)), [cargoRows]);

  const inAct2 = Boolean(act2 || (afterlifeDay != null && afterlifeDay > frame.totalDays));
  const governorCounts = useMemo(
    () => summarizeGovernorStates(frame.agents, inAct2),
    [frame.agents, inAct2],
  );
  const governorStateLine = useMemo(
    () => formatGovernorStateSummary(governorCounts, inAct2),
    [governorCounts, inAct2],
  );
  const distinctPoliciesRan = useMemo(
    () =>
      frame.agents.reduce(
        (sum, a) => sum + (a.policies?.filter((p) => p.firedToday > 0).length ?? 0),
        0,
      ),
    [frame.agents],
  );

  const curTimelineIdx = useMemo(() => {
    if (!timeline.length) return 0;
    let best = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < timeline.length; i++) {
      const diff = Math.abs(timeline[i]!.day - frame.day);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = i;
      }
    }
    return best;
  }, [timeline, frame.day]);

  const scoreSeries = useMemo(() => timeline.map((p) => p.score), [timeline]);
  const workersSeries = useMemo(() => timeline.map((p) => p.workers), [timeline]);
  const bldgSeries = useMemo(() => timeline.map((p) => p.buildingsValue), [timeline]);
  const policySeries = useMemo(() => timeline.map((p) => p.policies), [timeline]);
  const peakScore = useMemo(() => Math.max(frame.score, ...scoreSeries, 0), [frame.score, scoreSeries]);

  const maxAgentWealth = useMemo(() => Math.max(1, ...frame.agents.map((a) => a.wealth)), [frame.agents]);
  const maxAgentBldgs = useMemo(() => Math.max(1, ...frame.agents.map((a) => a.totalBuildings)), [frame.agents]);
  const maxAgentWorkers = useMemo(() => Math.max(1, ...frame.agents.map((a) => a.workers)), [frame.agents]);
  const maxAgentPolicies = useMemo(() => Math.max(1, ...frame.agents.map((a) => a.policyCount)), [frame.agents]);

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
    () => (effectiveHistory ? effectiveHistory.series.filter((s) => enabled.has(s.id)) : []),
    [effectiveHistory, enabled],
  );
  const TW = 540;
  const TH = 310;
  const TPL = 76;
  const TPR = 36;
  const TPT = 28;
  const TPB = 34;
  const tPlotW = TW - TPL - TPR;
  const tPlotH = TH - TPT - TPB;
  const tDays = effectiveHistory?.days ?? [];
  const tMinD = tDays[0] ?? 1;
  const act1MaxD = Math.max(tMinD + 1, tDays[tDays.length - 1] ?? frame.totalDays ?? 100);
  const afterlifeAvailable = !!afterlife && afterlife.points.length > 1 && afterlife.lastDay > act1MaxD;
  const showFullAfterlife = afterlifeAvailable && trajDomain === "full";
  const tMaxD = showFullAfterlife ? afterlife!.lastDay : act1MaxD;
  const tXOf = (d: number) =>
    TPL + ((Math.max(tMinD, Math.min(tMaxD, d)) - tMinD) / Math.max(1, tMaxD - tMinD)) * tPlotW;
  const selectedDisplayDay = afterlifeDay != null && afterlifeDay > act1MaxD ? afterlifeDay : frame.day;

  const lookupAct1Idx = useCallback(
    (day: number) => {
      if (!tDays.length) return -1;
      let best = 0;
      let bestDiff = Infinity;
      for (let i = 0; i < tDays.length; i++) {
        const diff = Math.abs(tDays[i]! - day);
        if (diff < bestDiff) {
          bestDiff = diff;
          best = i;
        }
      }
      return best;
    },
    [tDays],
  );

  const lookupAfterlifeScore = useCallback(
    (day: number): number | null => {
      if (!afterlife?.points.length) return null;
      const exact = afterlife.points.find((p) => p.day === day);
      return exact ? exact.score : null;
    },
    [afterlife],
  );

  const tCurIdx = useMemo(() => lookupAct1Idx(frame.day), [lookupAct1Idx, frame.day]);
  const singleMode = activeSeries.length === 1;
  const scoreOnlyMode = singleMode && activeSeries[0]!.id === "score";

  const scorePeakAct1 = useMemo(
    () => Math.max(1, ...(effectiveHistory?.series.find((s) => s.id === "score")?.values ?? [1])),
    [effectiveHistory],
  );
  const scorePeakInView = useMemo(() => {
    if (!showFullAfterlife || !afterlife) return scorePeakAct1;
    return Math.max(scorePeakAct1, ...afterlife.points.map((p) => p.score));
  }, [scorePeakAct1, showFullAfterlife, afterlife]);

  const peakForSeries = useCallback(
    (s: StatSeries) => {
      if (s.id === "score") return scorePeakInView;
      return Math.max(1, ...s.values);
    },
    [scorePeakInView],
  );

  const absScoreLogBounds = useMemo(() => {
    const scoreVals = (effectiveHistory?.series.find((s) => s.id === "score")?.values ?? []).filter((v) => v > 0);
    const minS = scoreVals.length ? Math.min(...scoreVals) : 1_000;
    const minPow = Math.max(2, Math.floor(Math.log10(Math.max(100, minS))));
    const maxPow = Math.max(minPow + 2, Math.ceil(Math.log10(Math.max(1_000, scorePeakInView))));
    return { minPow, maxPow };
  }, [effectiveHistory, scorePeakInView]);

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
  const tYTicks: Array<{ t: number; label: string }> =
    scoreOnlyMode && logScale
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
    () =>
      showFullAfterlife
        ? [1, 100, 200, 300, tMaxD].filter((d, i, arr) => d <= tMaxD && arr.indexOf(d) === i)
        : niceDayTicks(tMinD, tMaxD),
    [showFullAfterlife, tMinD, tMaxD],
  );
  const yAxisTitle =
    scoreOnlyMode && logScale
      ? "Score (log scale)"
      : singleMode
        ? `${activeSeries[0]!.label}${logScale ? " (log)" : ""}`
        : logScale
          ? "Share of peak (log)"
          : "Share of peak";

  const eventsUnavailable = Boolean(frame.eventsUnavailable);
  const trajTabLabel = afterlifeAvailable ? `Trajectory (1–${afterlife!.lastDay})` : "Trajectory";

  return (
    <FolioFrame
      activePage="economy"
      onChangePage={onChangeFolioPage ?? (() => {})}
      onClose={onClose}
      headerRight={
        <span class="econ-head-meta">
          Day <strong>{selectedDisplayDay}</strong> of{" "}
          <strong>
            {selectedDisplayDay > frame.totalDays && afterlifeAvailable
              ? afterlife!.lastDay
              : frame.totalDays}
          </strong>{" "}
          · {plural(frame.agentCount, "agent")}
        </span>
      }
    >
      <div class="econ-sheet">
        <div class="econ-subtabs">
          <div class="econ-subtab-list" role="tablist" aria-label="Economy views">
            {OBSERVATORY_MODAL_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                class="econ-subtab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
              >
                {t.id === "trends" ? trajTabLabel : t.label}
              </button>
            ))}
          </div>
          <span class="econ-sec-meta">{governorStateLine}</span>
        </div>

        {/* TAB 1: OVERVIEW */}
        {tab === "overview" && (() => {
          const machineDisplay = resolveMachineDayDisplay(
            effectiveAfterlifeLoad,
            afterlifeDay,
            econ.score,
            catalogFinalScore,
          );
          const d100Tag = inAct2 ? <span class="econ-d100-tag">Day {frame.totalDays}</span> : null;
          return (
            <>
              {inAct2 && (
                <div class="econ-act2-banner">
                  <div class="econ-act2-copy">
                    <span class="econ-act2-kicker">
                      Autonomous score · day {selectedDisplayDay} ·{" "}
                      {hasValidAfterlifeTelemetry(machineDisplay, afterlife)
                        ? "rules running without agents"
                        : "machine continuation"}
                    </span>
                    <strong class="econ-act2-val" data-act2-score="overview">
                      {machineDisplay.dayScoreText}
                    </strong>
                    <span class="econ-act2-sub">
                      Day {frame.totalDays} departure {fmtStat(econ.score)}
                      {afterlife
                        ? ` · final day ${afterlife.lastDay} ${fmtStat(afterlife.lastScore)} · peak ${fmtStat(scorePeakInView)}`
                        : machineDisplay.status === "missing" && catalogAdvertisedAfterlife
                          ? " · continuation record missing"
                          : machineDisplay.catalogFinalScore != null
                            ? ` · final ${fmtStat(machineDisplay.catalogFinalScore)}`
                            : " · no continuation recorded"}
                    </span>
                  </div>
                  {machineDisplay.status === "error" ||
                  machineDisplay.status === "invalid" ||
                  (machineDisplay.status === "missing" && catalogAdvertisedAfterlife) ? (
                    <div class="econ-inline-err" role="alert">
                      <span>
                        {machineDisplay.status === "invalid"
                          ? `Validation failed · ${formatValidationReason(machineDisplay.errorReason)}`
                          : machineDisplay.status === "missing"
                            ? "Continuation missing (404)"
                            : "Continuation unavailable"}
                      </span>
                      <button
                        type="button"
                        class="ui-btn ui-btn--outline ui-btn--xs"
                        onClick={handleRetryAfterlife}
                      >
                        {machineDisplay.status === "invalid" ? "Reload" : "Retry"}
                      </button>
                    </div>
                  ) : (
                    <MiniSparklineSvg
                      values={scoreSeries}
                      color="var(--dawn-ink)"
                      width={96}
                      height={30}
                      currentIdx={curTimelineIdx}
                    />
                  )}
                </div>
              )}

              {inAct2 && (
                <div class="econ-baseline-head">
                  <h3>Day {frame.totalDays} recorded departure baseline</h3>
                  <span class="econ-sec-meta">
                    Recorded per-governor holdings at departure · city layout frozen at day {frame.totalDays}
                  </span>
                </div>
              )}

              {/* Figures row */}
              <div class={`econ-figures${inAct2 ? " cols-3" : ""}`}>
                {!inAct2 && (
                  <div class="econ-fig is-score">
                    <div class="econ-fig-top">
                      <div>
                        <span class="econ-fig-lbl">Score</span>
                        <strong class="econ-fig-val">{fmtStat(econ.score)}</strong>
                      </div>
                      <MiniSparklineSvg
                        values={scoreSeries}
                        color="var(--dawn-ink)"
                        width={72}
                        height={26}
                        currentIdx={curTimelineIdx}
                      />
                    </div>
                    <span class="econ-fig-sub">
                      {scoreSubtractionExact
                        ? `Gross ${fmtStat(grossWealthTotal)} − start ${fmtStat(startWealthVal)} = ${fmtStat(econ.score)}`
                        : `Day ${frame.day} · peak ${fmtStat(peakScore)}`}
                    </span>
                  </div>
                )}

                <div class="econ-fig">
                  <div class="econ-fig-top">
                    <div>
                      <span class="econ-fig-lbl">
                        Workforce {d100Tag}
                      </span>
                      <strong class="econ-fig-val">{fmtStat(econ.totalWorkers)}</strong>
                    </div>
                    <MiniSparklineSvg
                      values={workersSeries}
                      color="var(--ink)"
                      width={72}
                      height={26}
                      currentIdx={curTimelineIdx}
                    />
                  </div>
                  <span class="econ-fig-sub">{governorStateLine}</span>
                </div>

                <div class="econ-fig" data-citadel-level={econ.castleLevel}>
                  <div class="econ-fig-top">
                    <div>
                      <span class="econ-fig-lbl">
                        Buildings {d100Tag}
                      </span>
                      <strong class="econ-fig-val">{fmtStat(econ.totalBuildings)}</strong>
                    </div>
                    <MiniSparklineSvg
                      values={bldgSeries}
                      color="var(--ink)"
                      width={72}
                      height={26}
                      currentIdx={curTimelineIdx}
                    />
                  </div>
                  <span class="econ-fig-sub">
                    Citadel level {econ.castleLevel} · {plural(econ.monumentsBuiltCount, "civic work")}
                  </span>
                </div>

                <div class="econ-fig">
                  <div class="econ-fig-top">
                    <div>
                      <span class="econ-fig-lbl">
                        Policies {d100Tag}
                      </span>
                      <strong class="econ-fig-val">{frame.totalPolicies}</strong>
                    </div>
                    <MiniSparklineSvg
                      values={policySeries}
                      color="var(--ink)"
                      width={72}
                      height={26}
                      currentIdx={curTimelineIdx}
                    />
                  </div>
                  <span class="econ-fig-sub">
                    {eventsUnavailable
                      ? "Policy runs not recorded on this day"
                      : formatPolicyThroughput(
                          distinctPoliciesRan,
                          frame.totalPolicies,
                          frame.totalFiringsToday,
                        )}
                  </span>
                </div>
              </div>

              {/* Wealth composition stacked bar */}
              {wealthComp.length > 0 && (
                <section class="econ-plate" aria-label="Wealth composition">
                  <div class="econ-sec-head">
                    <h3 class="econ-sec-title">
                      Wealth composition {d100Tag}
                    </h3>
                    <span class="econ-sec-meta">
                      Gross wealth <span class="ui-mono">{fmtStat(grossWealthTotal)}</span>
                      {scoreSubtractionExact
                        ? ` · starting wealth −${fmtStat(startWealthVal)} · score ${fmtStat(econ.score)}`
                        : ""}
                    </span>
                  </div>

                  <div class="econ-comp-bar" aria-label="Wealth composition bar">
                    {wealthComp
                      .filter((seg) => seg.pct >= 0.25)
                      .map((seg) => {
                        const tok = wealthSegmentToken(seg.label);
                        return (
                          <div
                            key={seg.label}
                            class="econ-comp-seg"
                            style={`width:${seg.pct.toFixed(2)}%;background-color:${tok.cssVar}`}
                            title={`${tok.displayLabel}: ${fmtStat(seg.value)} (${seg.pct.toFixed(1)}%)`}
                          />
                        );
                      })}
                  </div>

                  <div class="econ-comp-legend">
                    {wealthComp.map((seg) => {
                      const tok = wealthSegmentToken(seg.label);
                      return (
                        <span key={seg.label} class="econ-comp-item">
                          <i class="econ-comp-swatch" style={`background-color:${tok.cssVar}`} aria-hidden="true" />
                          <span>{tok.displayLabel}</span>
                          <strong>{fmtStat(seg.value)}</strong>
                          <span class="econ-comp-pct">
                            {seg.pct >= 0.1 ? `${seg.pct.toFixed(1)}%` : "<0.1%"}
                          </span>
                        </span>
                      );
                    })}
                  </div>

                  {computeSurplusVal > 0 && (
                    <details class="econ-details">
                      <summary>Unspent compute balance</summary>
                      <p>
                        Unspent agent budget credits:{" "}
                        <span class="ui-mono">{fmtStat(computeSurplusVal, { exact: true })}</span>.
                        Tracked separately from settlement wealth and not added to score.
                      </p>
                    </details>
                  )}
                </section>
              )}

              {/* Split: Leaderboard | Stockpiles & Cargo moved today */}
              <div class="econ-split">
                <section class="econ-plate" aria-label="Governor leaderboard">
                  <div class="econ-sec-head">
                    <div>
                      <h3 class="econ-sec-title">
                        Leaderboard {d100Tag}
                      </h3>
                      <span class="econ-sec-meta">
                        Gini <span class="ui-mono">{concentration.gini.toFixed(2)}</span> · top share{" "}
                        <span class="ui-mono">{concentration.top1SharePct.toFixed(1)}%</span>
                      </span>
                    </div>
                    <div class="econ-sort-group" role="tablist" aria-label="Sort leaderboard">
                      {LEADERBOARD_SORTS.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          role="tab"
                          class="econ-sort-btn"
                          aria-selected={sortKey === s.id}
                          onClick={() => setSortKey(s.id)}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div class="econ-race-list">
                    {ranked.map((row) => {
                      const a = row.agent;
                      const ident = getAgentColorIdentity(a.seat, a.index);
                      const role = deriveArchetypeFromRoles(a);
                      const wealthSharePct = (Math.max(0, a.wealth) / totalAgentWealth) * 100;
                      return (
                        <button
                          key={a.seat}
                          type="button"
                          class="econ-race-row"
                          onClick={() => {
                            onClose();
                            onJumpSeat(a.seat);
                          }}
                          title={`${ident.nickname} (${a.displayName}) · ${role}`}
                        >
                          <span class={`econ-rank${row.rank <= 3 ? " is-top" : ""}`}>#{row.rank}</span>
                          <GovernorSeal seat={a.seat} index={a.index} houseHex={ident.baseHex} size={22} />
                          <div class="econ-race-main">
                            <div class="econ-race-top">
                              <span class="econ-race-id">
                                <span class="econ-race-name">{ident.nickname}</span>
                                <span class="econ-race-role">{role}</span>
                              </span>
                              <span class="econ-race-nums">
                                <span>{fmtStat(row.value)}</span>
                                {sortKey === "wealth" && (
                                  <span class="econ-race-share">{wealthSharePct.toFixed(1)}%</span>
                                )}
                              </span>
                            </div>
                            <div class="econ-bar-track" aria-hidden="true">
                              <div
                                class="econ-bar-fill"
                                style={`width:${Math.max(2, row.barPct).toFixed(1)}%;background-color:${ident.baseHex}`}
                              />
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>

                <div class="econ-goods-col">
                  <section class="econ-plate" aria-label="City stockpiles">
                    <div class="econ-sec-head">
                      <h3 class="econ-sec-title">
                        Stockpiles {d100Tag}
                      </h3>
                      <span class="econ-sec-meta">
                        <span class="ui-mono">{fmtStat(totalStockUnits)}</span> total units
                      </span>
                    </div>

                    <div class="econ-good-list">
                      {stockpileRows.map((row) => (
                        <div
                          key={row.good}
                          class={`econ-good-row${row.qty === 0 ? " is-zero" : ""}`}
                        >
                          <span class="econ-good-icon">
                            <GoodIcon good={row.good} size={32} />
                          </span>
                          <span class="econ-good-name">{row.label}</span>
                          <div class="econ-good-bar" aria-hidden="true">
                            <div
                              class="econ-good-bar-fill"
                              style={`width:${row.qty > 0 ? Math.max(2, (row.qty / maxStockQty) * 100).toFixed(1) : "0"}%`}
                            />
                          </div>
                          <span class="econ-good-qty">{fmtStat(row.qty)}</span>
                        </div>
                      ))}
                    </div>
                  </section>

                  <section class="econ-plate" aria-label="Cargo moved today">
                    <div class="econ-sec-head">
                      <h3 class="econ-sec-title">
                        {inAct2 ? `Cargo moved on day ${frame.totalDays}` : "Cargo moved today"}
                      </h3>
                      <span class="econ-sec-meta">
                        {eventsUnavailable
                          ? "Not recorded"
                          : `${fmtStat(econ.totalGoodsMovedToday)} units · ${plural(frame.carts.length, "shipment")}`}
                      </span>
                    </div>
                    <p class="econ-scope-note">
                      All deliveries including Citadel and Harbor.
                    </p>
                    {eventsUnavailable ? (
                      <p class="econ-scope-note">Event data not recorded for day {frame.day}.</p>
                    ) : cargoRows.length === 0 ? (
                      <p class="econ-scope-note">No cargo shipments on day {frame.day}.</p>
                    ) : (
                      <div class="econ-good-list">
                        {cargoRows.map((row) => (
                          <div key={row.good} class="econ-good-row is-compact">
                            <span class="econ-good-icon">
                              <GoodIcon good={row.good} size={24} />
                            </span>
                            <span class="econ-good-name">{row.label}</span>
                            <div class="econ-good-bar" aria-hidden="true">
                              <div
                                class="econ-good-bar-fill is-cargo"
                                style={`width:${Math.max(3, (row.qty / maxCargoQty) * 100).toFixed(1)}%`}
                              />
                            </div>
                            <span class="econ-good-qty">{fmtStat(row.qty)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              </div>
            </>
          );
        })()}

        {/* TAB 2: TRAJECTORY */}
        {tab === "trends" && (
          <div class="econ-traj-grid">
            <section class="econ-plate" aria-label="Trajectory chart">
              <div class="econ-traj-controls">
                {afterlifeAvailable ? (
                  <div class="econ-seg-group" role="group" aria-label="Trajectory time span">
                    <button
                      type="button"
                      aria-pressed={trajDomain === "act1"}
                      onClick={() => setTrajDomain("act1")}
                    >
                      Act I (1 to {act1MaxD})
                    </button>
                    <button
                      type="button"
                      aria-pressed={trajDomain === "full"}
                      onClick={() => setTrajDomain("full")}
                    >
                      Full (1 to {afterlife!.lastDay})
                    </button>
                  </div>
                ) : effectiveAfterlifeLoad.status === "error" ||
                  (effectiveAfterlifeLoad.status === "missing" && catalogAdvertisedAfterlife) ||
                  afterlifeInvalidReason ? (
                  <div class="econ-inline-err" role="alert">
                    <span>
                      {afterlifeInvalidReason
                        ? `Validation failed · ${formatValidationReason(afterlifeInvalidReason)}`
                        : effectiveAfterlifeLoad.status === "missing"
                          ? "Continuation missing (404)"
                          : `Continuation unavailable (${effectiveAfterlifeLoad.error || "load failed"})`}
                    </span>
                    <button
                      type="button"
                      class="ui-btn ui-btn--outline ui-btn--xs"
                      onClick={handleRetryAfterlife}
                    >
                      {afterlifeInvalidReason ? "Reload" : "Retry"}
                    </button>
                  </div>
                ) : (
                  <span class="econ-sec-meta">Act I · days 1–{act1MaxD}</span>
                )}

                <div class="econ-seg-group" role="group" aria-label="Vertical axis scale">
                  <button
                    type="button"
                    aria-pressed={!logScale}
                    onClick={() => setLogScale(false)}
                  >
                    Linear
                  </button>
                  <button
                    type="button"
                    aria-pressed={logScale}
                    onClick={() => setLogScale(true)}
                  >
                    Log
                  </button>
                </div>
              </div>

              {!effectiveHistory && histErr ? (
                <p class="econ-scope-note">Could not load trajectory: {histErr}</p>
              ) : !effectiveHistory ? (
                <p class="econ-scope-note">Loading run trajectory…</p>
              ) : (
                <>
                  <svg
                    class="econ-traj-svg"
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
                      class="econ-axis-title"
                      transform={`rotate(-90 14 ${TPT + tPlotH / 2})`}
                    >
                      {yAxisTitle}
                    </text>

                    {tYTicks.map((tick) => {
                      const y = tYOf(tick.t);
                      return (
                        <g key={tick.label}>
                          <line x1={TPL} x2={TW - TPR} y1={y} y2={y} stroke="var(--hairline)" stroke-width="1" />
                          <text x={TPL - 8} y={y + 3.5} text-anchor="end" class="econ-axis-text">
                            {tick.label}
                          </text>
                        </g>
                      );
                    })}

                    {tXTicks.map((d) => {
                      const x = tXOf(d);
                      return (
                        <g key={d}>
                          <line x1={x} x2={x} y1={TPT} y2={TPT + tPlotH} stroke="var(--hairline)" stroke-width="1" />
                          <text x={x} y={TH - 9} text-anchor="middle" class="econ-axis-text">
                            {d}
                          </text>
                        </g>
                      );
                    })}

                    {showFullAfterlife && afterlife && (() => {
                      const x100 = tXOf(act1MaxD);
                      const pillW = Math.min(136, Math.max(118, TW - TPR - x100 - 10));
                      return (
                        <g>
                          <rect
                            x={x100}
                            y={TPT}
                            width={Math.max(0, TW - TPR - x100)}
                            height={tPlotH}
                            class="econ-after-band"
                          />
                          <line
                            x1={x100}
                            x2={x100}
                            y1={TPT}
                            y2={TPT + tPlotH}
                            stroke="var(--vermilion)"
                            stroke-width="1.2"
                            stroke-dasharray="4 3"
                          />
                          <rect
                            x={x100 + 6}
                            y={TPT + tPlotH - 22}
                            width={pillW}
                            height={19}
                            rx={3}
                            class="econ-after-pill-bg"
                          />
                          <text x={x100 + 12} y={TPT + tPlotH - 8} class="econ-after-pill-txt">
                            Agents leave · day {act1MaxD}
                          </text>
                        </g>
                      );
                    })()}

                    {selectedDisplayDay >= tMinD && selectedDisplayDay <= tMaxD && (() => {
                      const cx = tXOf(selectedDisplayDay);
                      const pillX = Math.max(TPL + 44, Math.min(TW - TPR - 44, cx));
                      const cursorY2 = showFullAfterlife && afterlife ? TPT + tPlotH - 30 : TPT + tPlotH;
                      return (
                        <g>
                          <line
                            x1={cx}
                            x2={cx}
                            y1={TPT}
                            y2={cursorY2}
                            stroke="var(--dawn-orange)"
                            stroke-width="1.4"
                            stroke-dasharray="3 3"
                          />
                          <rect x={pillX - 38} y={3} width={76} height={20} rx={3} class="econ-cur-pill-bg" />
                          <text x={pillX} y={17} text-anchor="middle" class="econ-cur-pill-txt">
                            Day {selectedDisplayDay}
                          </text>
                        </g>
                      );
                    })()}

                    {activeSeries.map((s) => {
                      const peak = peakForSeries(s);
                      const pts = tDays
                        .map((d, idx) => `${tXOf(d).toFixed(1)},${tYOf(tTransform(s.values[idx] ?? 0, peak)).toFixed(1)}`)
                        .join(" ");
                      return (
                        <polyline
                          key={s.id}
                          fill="none"
                          stroke={s.color}
                          stroke-width="2.2"
                          stroke-linejoin="round"
                          points={pts}
                        />
                      );
                    })}

                    {showFullAfterlife && afterlife && enabled.has("score") && (() => {
                      const step = Math.max(1, Math.floor(afterlife.points.length / 90));
                      const sampled = afterlife.points.filter(
                        (_, idx) => idx % step === 0 || idx === afterlife.points.length - 1,
                      );
                      const pts = sampled
                        .map((p) => `${tXOf(p.day).toFixed(1)},${tYOf(tTransform(p.score, scorePeakInView)).toFixed(1)}`)
                        .join(" ");
                      return (
                        <polyline
                          fill="none"
                          stroke="var(--dawn-ink)"
                          stroke-width="2.2"
                          stroke-dasharray="5 3"
                          stroke-linejoin="round"
                          points={pts}
                        />
                      );
                    })()}

                    {hoverDay !== null && (
                      <line
                        x1={tXOf(hoverDay)}
                        x2={tXOf(hoverDay)}
                        y1={TPT}
                        y2={showFullAfterlife && afterlife ? TPT + tPlotH - 30 : TPT + tPlotH}
                        stroke="var(--border-strong)"
                        stroke-width="1"
                      />
                    )}
                  </svg>

                  {hoverDay !== null && (
                    <div class="econ-hover-bar ui-atlas-surface">
                      <strong>
                        Day {hoverDay}
                        {hoverDay > act1MaxD ? " · rules running" : ""}
                      </strong>
                      {hoverDay > act1MaxD ? (
                        <span>
                          Score:{" "}
                          <strong>
                            {(() => {
                              const hs = lookupAfterlifeScore(hoverDay);
                              return hs != null ? fmtStat(hs) : "—";
                            })()}
                          </strong>
                        </span>
                      ) : (
                        (() => {
                          const hIdx = lookupAct1Idx(hoverDay);
                          return activeSeries.map((s) => (
                            <span key={s.id}>
                              {s.label}: <strong>{fmtStat(s.values[hIdx] ?? 0)}</strong>
                            </span>
                          ));
                        })()
                      )}
                    </div>
                  )}

                  <p class="econ-scope-note">
                    {scoreOnlyMode && logScale
                      ? "Logarithmic score axis."
                      : logScale
                        ? "Logarithmic share-of-peak axis."
                        : "Linear axis."}
                    {showFullAfterlife && afterlife
                      ? (() => {
                          const reg = afterlife.regime;
                          const regPhrase =
                            reg === "linear"
                              ? afterlife.accelRatio != null
                                ? `near-linear ${afterlife.accelRatio.toFixed(2)}×`
                                : "near-linear"
                              : reg === "accelerating"
                                ? afterlife.accelRatio != null
                                  ? `accelerating ${afterlife.accelRatio.toFixed(2)}×`
                                  : "accelerating"
                                : reg === "decelerating"
                                  ? afterlife.accelRatio != null
                                    ? `decelerating ${afterlife.accelRatio.toFixed(2)}×`
                                    : "decelerating"
                                  : formatRegimeBadge(reg, afterlife.lastDay).label;
                          return ` Dashed line: autonomous continuation through day ${afterlife.lastDay} (${fmtStat(afterlife.lastScore)} · ${regPhrase}).`;
                        })()
                      : ""}{" "}
                    Click anywhere on the plot to jump to that day.
                  </p>
                </>
              )}
            </section>

            <aside class="econ-plate" aria-label="Chart metrics">
              <div class="econ-checks-head">
                <span />
                <span>Metric</span>
                <span>D{act1MaxD}</span>
                <span data-col="selected">
                  {selectedDisplayDay === act1MaxD ? "Current" : `D${selectedDisplayDay}`}
                </span>
                <span>D{afterlifeAvailable ? afterlife!.lastDay : "400"}</span>
                <span>Peak</span>
              </div>
              <div>
                {(effectiveHistory?.series ?? []).map((s) => {
                  const on = enabled.has(s.id);
                  const isScore = s.id === "score";
                  const inAct2Selected = selectedDisplayDay > act1MaxD;
                  const d100Val = s.values[s.values.length - 1] ?? 0;
                  const trajMachineDisplay =
                    isScore && inAct2Selected
                      ? resolveMachineDayDisplay(effectiveAfterlifeLoad, selectedDisplayDay, d100Val, catalogFinalScore)
                      : null;
                  const selVal: number | null = isScore
                    ? inAct2Selected
                      ? trajMachineDisplay?.dayScore ?? null
                      : tCurIdx >= 0
                        ? s.values[tCurIdx] ?? 0
                        : 0
                    : inAct2Selected
                      ? null
                      : tCurIdx >= 0
                        ? s.values[tCurIdx] ?? 0
                        : 0;
                  const d400Val = isScore && afterlifeAvailable ? afterlife!.lastScore : null;
                  const peakVal = peakForSeries(s);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      class="econ-check-row"
                      aria-pressed={on}
                      data-metric={s.id}
                      onClick={() => toggleSeries(s.id)}
                    >
                      <span
                        class="econ-check-box"
                        style={on ? `background-color:${s.color};border-color:${s.color}` : undefined}
                      >
                        {on ? "✓" : ""}
                      </span>
                      <span class="econ-check-lbl">{s.label}</span>
                      <span class="econ-check-num">{fmtStat(d100Val)}</span>
                      <span
                        class="econ-check-num is-strong"
                        data-col="selected"
                        data-act2-score={isScore ? "trajectory" : undefined}
                      >
                        {isScore && inAct2Selected
                          ? trajMachineDisplay?.dayScoreText ?? "—"
                          : selVal != null
                            ? fmtStat(selVal)
                            : "—"}
                      </span>
                      <span class="econ-check-num">{d400Val != null ? fmtStat(d400Val) : "—"}</span>
                      <span class="econ-check-num is-strong">{fmtStat(peakVal)}</span>
                    </button>
                  );
                })}
              </div>
            </aside>
          </div>
        )}

        {/* TAB 3: AGENT MATRIX */}
        {tab === "matrix" && (
          <section class="econ-plate" aria-label="Agent matrix">
            <div class="econ-sec-head">
              <h3 class="econ-sec-title">
                Agent matrix · {plural(frame.agentCount, "agent")}
              </h3>
              <div class="econ-sort-group" role="tablist" aria-label="Sort agent matrix">
                {LEADERBOARD_SORTS.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    role="tab"
                    class="econ-sort-btn"
                    aria-selected={sortKey === s.id}
                    onClick={() => setSortKey(s.id)}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            <div class="econ-matrix-wrap">
              <table class="econ-matrix-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Governor</th>
                    <th>Specialty</th>
                    <th class="num">Wealth</th>
                    <th class="num">Coin</th>
                    <th class="num">Buildings</th>
                    <th class="num">Workers</th>
                    <th class="num">Policies (runs)</th>
                    <th>State</th>
                  </tr>
                </thead>
                <tbody>
                  {ranked.map((row) => {
                    const a = row.agent;
                    const ident = getAgentColorIdentity(a.seat, a.index);
                    const state = resolveGovernorState(a, inAct2);
                    const wPct = Math.round((Math.max(0, a.wealth) / maxAgentWealth) * 100);
                    const bPct = Math.round((Math.max(0, a.totalBuildings) / maxAgentBldgs) * 100);
                    const wkPct = Math.round((Math.max(0, a.workers) / maxAgentWorkers) * 100);
                    const pPct = Math.round((Math.max(0, a.policyCount) / maxAgentPolicies) * 100);
                    return (
                      <tr key={a.seat}>
                        <td>
                          <span class={`econ-rank${row.rank <= 3 ? " is-top" : ""}`}>#{row.rank}</span>
                        </td>
                        <td>
                          <button
                            type="button"
                            class="econ-matrix-agent-btn"
                            onClick={() => {
                              onClose();
                              onJumpSeat(a.seat);
                            }}
                            title={`Fly to ${ident.nickname} (${a.displayName})`}
                          >
                            <GovernorSeal seat={a.seat} index={a.index} houseHex={ident.baseHex} size={20} />
                            <span>{ident.nickname}</span>
                          </button>
                        </td>
                        <td class="econ-matrix-role">{deriveArchetypeFromRoles(a)}</td>
                        <td
                          class={`num is-heat${sortKey === "wealth" ? " is-hi" : ""}`}
                          style={`--heat:${wPct}%`}
                        >
                          {formatCompact(a.wealth)}
                        </td>
                        <td class={`num${sortKey === "coin" ? " is-hi" : ""}`}>{formatCompact(a.coin)}</td>
                        <td
                          class={`num is-heat${sortKey === "buildings" ? " is-hi" : ""}`}
                          style={`--heat:${bPct}%`}
                        >
                          {formatCompact(a.totalBuildings)}
                        </td>
                        <td
                          class={`num is-heat${sortKey === "workers" ? " is-hi" : ""}`}
                          style={`--heat:${wkPct}%`}
                        >
                          {a.workers}
                        </td>
                        <td
                          class={`num is-heat${sortKey === "policies" ? " is-hi" : ""}`}
                          style={`--heat:${pPct}%`}
                        >
                          {a.policyCount} <span class="econ-matrix-sub">({a.firingsToday})</span>
                        </td>
                        <td>
                          <StateMark state={state} />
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
    </FolioFrame>
  );
}
