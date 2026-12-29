/**
 * Project ERiDU — Interactive Log-Scale Swarm Scaling SVG (`research/figures/scaling-curve-svg.tsx`)
 *
 * Plots log-scale Day 100 swarm scaling across team sizes N ∈ {1, 2, 3, 5, 10, 20} for all 9
 * frontier models directly from `CORPUS_RUN_SNAPSHOT` (199 complete worlds: 149 standard,
 * 50 cooperative).
 *
 * Features:
 *   - Archival Parchment / Nocturnal Folio one-palette styling (`ui/tokens.css`, Dawn override)
 *   - Log-log coordinates (true log(N) horizontal axis × log10 score vertical axis)
 *   - Per-model lab-harmonized colors (`ui/lab-brand.tsx`) + colorblind-safe marker shapes
 *   - Hover / keyboard focus tooltip showing exact `n`, median score, per-agent output, and
 *     matched-seed per-agent retention vs N=1 solo baseline (honestly omitted when no solo exists)
 *   - Click or Enter/Space on any plotted node invokes `onOpenRun(runId)` ("every number is a door")
 */

import { useMemo, useState } from "preact/hooks";
import { fmtStat, resolveModelBrand, type ModelLabId, type ModelMarkerShape } from "../../brand";
import { CORPUS_FACTS } from "../../corpus-facts";
import { resolveModelChartStyle } from "../../ui/lab-brand";
import {
  CORPUS_RUN_SNAPSHOT,
  EVAL_SCALING_NS,
  type EvalCorpusRunLike,
  type EvalFramingFilter,
} from "../eval-comparison";
import type { PromptFraming } from "../model-cards-data";
import "./research-figures.css";

export type ScalingMetricMode = "total" | "perAgent";

export interface ScalingCellRun {
  runId: string;
  score: number;
  perAgent: number;
  seed: string;
  framing: PromptFraming;
}

export interface ScalingCurvePoint {
  modelKey: string;
  shortName: string;
  labId: ModelLabId;
  n: number;
  count: number;
  medianScore: number;
  meanScore: number;
  medianPerAgent: number;
  meanPerAgent: number;
  minScore: number;
  maxScore: number;
  minPerAgent: number;
  maxPerAgent: number;
  /** Matched-seed per-agent output divided by N=1 solo baseline (`1` at N=1; `null` if no solo baseline). */
  retentionRatio: number | null;
  soloCount: number;
  matchedSeeds: number;
  medianRunId: string;
  bestRunId: string;
  runs: readonly ScalingCellRun[];
}

export interface ScalingCurveModelSeries {
  modelKey: string;
  shortName: string;
  rawModelId: string;
  labId: ModelLabId;
  labName: string;
  runCount: number;
  bestScore: number;
  shape: ModelMarkerShape;
  dash: string;
  points: readonly ScalingCurvePoint[];
}

export interface ScalingCurveDataset {
  framing: EvalFramingFilter;
  totalRuns: number;
  modelCount: number;
  series: readonly ScalingCurveModelSeries[];
}

export interface ScalingCurveSvgProps {
  /** Corpus runs to plot (defaults to test-locked 199-run `CORPUS_RUN_SNAPSHOT`). */
  runs?: readonly EvalCorpusRunLike[];
  /** Initial prompt framing filter (defaults to `"standard"`, 149 runs across all 9 models). */
  initialFraming?: EvalFramingFilter;
  /** Initial Y-axis metric (defaults to `"total"` Day 100 score). */
  initialMetric?: ScalingMetricMode;
  /** Optional theme override; auto-detects `[data-theme="dark"]` when omitted. */
  theme?: "light" | "dark";
  /** Whether the parent Research panel is currently expanded to full width. */
  expanded?: boolean;
  /** Toggle full-width figure expansion in Research. */
  onToggleExpand?: () => void;
  /** Click-to-open-city callback invoked with the representative run ID of any clicked point. */
  onOpenRun: (runId: string) => void;
  className?: string;
}

function meanOf(values: readonly number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

function medianOf(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function roundTo(v: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

function normalizeFraming(raw?: string): PromptFraming {
  return raw === "contrib" ? "contrib" : "standard";
}

function normalizeSeed(seed?: string | null): string {
  const s = (seed ?? "").trim();
  if (!s) return "unknown";
  if (/^\d+$/.test(s)) return String(Number(s));
  return s;
}

function detectDarkTheme(propTheme?: "light" | "dark"): boolean {
  if (propTheme === "dark") return true;
  if (propTheme === "light") return false;
  if (typeof document === "undefined") return false;
  const themed = document.querySelector("[data-theme]");
  return themed?.getAttribute("data-theme") === "dark";
}

function pickMedianRun(runs: readonly ScalingCellRun[]): ScalingCellRun {
  const sorted = [...runs].sort((a, b) => a.score - b.score || a.runId.localeCompare(b.runId));
  const med = medianOf(sorted.map((r) => r.score));
  let best = sorted[0]!;
  let bestDist = Math.abs(best.score - med);
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i]!;
    const dist = Math.abs(cur.score - med);
    if (dist < bestDist || (dist === bestDist && cur.score > best.score)) {
      best = cur;
      bestDist = dist;
    }
  }
  return best;
}

/**
 * Pure builder computing log-scale swarm scaling series across N ∈ {1, 2, 3, 5, 10, 20}
 * for every model present in the requested framing slice.
 */
export function buildScalingCurveDataset(
  runs: readonly EvalCorpusRunLike[] = CORPUS_RUN_SNAPSHOT,
  framing: EvalFramingFilter = "standard",
): ScalingCurveDataset {
  interface ModelBucket {
    brand: ReturnType<typeof resolveModelBrand>;
    runs: Array<ScalingCellRun & { n: number }>;
  }

  const buckets = new Map<string, ModelBucket>();
  let totalRuns = 0;

  for (const r of runs) {
    const runId = (r.name ?? "").trim();
    const rawCandidate = (r.raw_model ?? r.model ?? "").trim();
    const n = typeof r.n === "number" && Number.isFinite(r.n) ? r.n : 0;
    const days = typeof r.days === "number" && Number.isFinite(r.days) ? r.days : 0;
    const score = typeof r.score === "number" && Number.isFinite(r.score) ? r.score : 0;
    if (!runId || !rawCandidate || n <= 0 || days < 100 || score <= 0) continue;

    const runFraming = normalizeFraming(r.prompt_framing);
    if (framing !== "all" && runFraming !== framing) continue;

    const brand = resolveModelBrand(rawCandidate, runId);
    let bucket = buckets.get(brand.modelName);
    if (!bucket) {
      bucket = { brand, runs: [] };
      buckets.set(brand.modelName, bucket);
    }
    bucket.runs.push({
      runId,
      n,
      score,
      perAgent: score / n,
      seed: normalizeSeed(r.seed),
      framing: runFraming,
    });
    totalRuns++;
  }

  const series: ScalingCurveModelSeries[] = [];

  for (const [modelKey, bucket] of buckets.entries()) {
    const solos = bucket.runs.filter((r) => r.n === 1);
    const soloBySeed = new Map<string, number[]>();
    for (const s of solos) {
      const arr = soloBySeed.get(s.seed) ?? [];
      arr.push(s.score);
      soloBySeed.set(s.seed, arr);
    }

    const points: ScalingCurvePoint[] = [];
    let bestScore = 0;

    for (const n of EVAL_SCALING_NS) {
      const group = bucket.runs.filter((r) => r.n === n);
      if (group.length === 0) continue;

      const scores = group.map((r) => r.score);
      const perAgents = group.map((r) => r.perAgent);
      const best = [...group].sort((a, b) => b.score - a.score || a.runId.localeCompare(b.runId))[0]!;
      const med = pickMedianRun(group);
      if (best.score > bestScore) bestScore = best.score;

      let retentionRatio: number | null = null;
      let matchedSeedsCount = 0;
      if (solos.length > 0) {
        if (n === 1) {
          retentionRatio = 1;
          matchedSeedsCount = soloBySeed.size;
        } else {
          const groupBySeed = new Map<string, number[]>();
          for (const g of group) {
            const arr = groupBySeed.get(g.seed) ?? [];
            arr.push(g.perAgent);
            groupBySeed.set(g.seed, arr);
          }
          const matchedSeeds = ["1", "2"].filter(
            (sk) => (soloBySeed.get(sk)?.length ?? 0) > 0 && (groupBySeed.get(sk)?.length ?? 0) > 0,
          );
          let swarmPerAgent: number;
          let soloBaseline: number;
          if (matchedSeeds.length > 0) {
            swarmPerAgent = meanOf(matchedSeeds.map((sk) => meanOf(groupBySeed.get(sk)!)));
            soloBaseline = meanOf(matchedSeeds.map((sk) => meanOf(soloBySeed.get(sk)!)));
            matchedSeedsCount = matchedSeeds.length;
          } else {
            swarmPerAgent = medianOf(perAgents);
            soloBaseline = medianOf(solos.map((s) => s.score));
          }
          if (soloBaseline > 0 && Number.isFinite(swarmPerAgent / soloBaseline)) {
            retentionRatio = roundTo(swarmPerAgent / soloBaseline, 4);
          }
        }
      }

      points.push({
        modelKey,
        shortName: bucket.brand.modelShort,
        labId: bucket.brand.labId,
        n,
        count: group.length,
        medianScore: Math.round(medianOf(scores)),
        meanScore: Math.round(meanOf(scores)),
        medianPerAgent: Math.round(medianOf(perAgents)),
        meanPerAgent: Math.round(meanOf(perAgents)),
        minScore: Math.round(Math.min(...scores)),
        maxScore: Math.round(Math.max(...scores)),
        minPerAgent: Math.round(Math.min(...perAgents)),
        maxPerAgent: Math.round(Math.max(...perAgents)),
        retentionRatio,
        soloCount: solos.length,
        matchedSeeds: matchedSeedsCount,
        medianRunId: med.runId,
        bestRunId: best.runId,
        runs: group.map(({ runId, score, perAgent, seed, framing: f }) => ({
          runId,
          score,
          perAgent: Math.round(perAgent),
          seed,
          framing: f,
        })),
      });
    }

    if (points.length === 0) continue;

    series.push({
      modelKey,
      shortName: bucket.brand.modelShort,
      rawModelId: bucket.brand.rawModelId,
      labId: bucket.brand.labId,
      labName: bucket.brand.labName,
      runCount: bucket.runs.length,
      bestScore,
      shape: bucket.brand.markerShape,
      dash: bucket.brand.dashArray,
      points,
    });
  }

  series.sort((a, b) => b.bestScore - a.bestScore || a.modelKey.localeCompare(b.modelKey));

  return {
    framing,
    totalRuns,
    modelCount: series.length,
    series,
  };
}

function formatRetention(ratio: number | null): string {
  if (ratio === null || !Number.isFinite(ratio)) return "No N=1 solo baseline";
  return `${(ratio * 100).toFixed(1)}% of solo`;
}

function renderMarker(
  shape: ModelMarkerShape,
  cx: number,
  cy: number,
  size: number,
  color: string,
  isFocused: boolean,
) {
  const r = isFocused ? size + 1.5 : size;
  const strokeWidth = isFocused ? 2 : 1.4;
  if (shape === "square") {
    const s = r * 1.7;
    return (
      <rect
        x={cx - s / 2}
        y={cy - s / 2}
        width={s}
        height={s}
        rx="1"
        fill={color}
        stroke="var(--surface)"
        stroke-width={strokeWidth}
      />
    );
  }
  if (shape === "triangle") {
    const h = r * 1.25;
    const w = r * 1.2;
    const pts = `${cx.toFixed(1)},${(cy - h).toFixed(1)} ${(cx + w).toFixed(1)},${(cy + h * 0.85).toFixed(1)} ${(cx - w).toFixed(1)},${(cy + h * 0.85).toFixed(1)}`;
    return (
      <polygon
        points={pts}
        fill={color}
        stroke="var(--surface)"
        stroke-width={strokeWidth}
        stroke-linejoin="round"
      />
    );
  }
  if (shape === "diamond") {
    const d = r * 1.28;
    const pts = `${cx.toFixed(1)},${(cy - d).toFixed(1)} ${(cx + d).toFixed(1)},${cy.toFixed(1)} ${cx.toFixed(1)},${(cy + d).toFixed(1)} ${(cx - d).toFixed(1)},${cy.toFixed(1)}`;
    return (
      <polygon
        points={pts}
        fill={color}
        stroke="var(--surface)"
        stroke-width={strokeWidth}
        stroke-linejoin="round"
      />
    );
  }
  return (
    <circle
      cx={cx}
      cy={cy}
      r={r}
      fill={color}
      stroke="var(--surface)"
      stroke-width={strokeWidth}
    />
  );
}

interface LabelPlacement {
  modelKey: string;
  shortName: string;
  x: number;
  y: number;
  anchorX: number;
  anchorY: number;
  needsLeader: boolean;
  color: string;
}

function resolveEndLabelCollisions(
  items: readonly LabelPlacement[],
  minY: number,
  maxY: number,
  minGap = 14,
): LabelPlacement[] {
  const sorted = [...items].sort((a, b) => a.y - b.y);
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]!;
    const cur = sorted[i]!;
    if (cur.y - prev.y < minGap) {
      cur.y = prev.y + minGap;
    }
  }
  // Push upward if last label overflowed bottom
  const last = sorted[sorted.length - 1];
  if (last && last.y > maxY) {
    last.y = maxY;
    for (let i = sorted.length - 2; i >= 0; i--) {
      const next = sorted[i + 1]!;
      const cur = sorted[i]!;
      if (next.y - cur.y < minGap) {
        cur.y = next.y - minGap;
      }
    }
  }
  for (const item of sorted) {
    item.y = Math.max(minY, Math.min(maxY, item.y));
  }
  return sorted;
}

export function ScalingCurveSvg({
  runs = CORPUS_RUN_SNAPSHOT,
  initialFraming = "standard",
  initialMetric = "total",
  theme,
  expanded = false,
  onToggleExpand,
  onOpenRun,
  className,
}: ScalingCurveSvgProps) {
  const [framing, setFraming] = useState<EvalFramingFilter>(initialFraming);
  const [metric, setMetric] = useState<ScalingMetricMode>(initialMetric);
  const [pinnedModel, setPinnedModel] = useState<string | null>(null);
  const [hoveredModel, setHoveredModel] = useState<string | null>(null);
  const [activePoint, setActivePoint] = useState<{
    point: ScalingCurvePoint;
    x: number;
    y: number;
    color: string;
  } | null>(null);

  const isDark = detectDarkTheme(theme);

  const dataset = useMemo(() => buildScalingCurveDataset(runs, framing), [runs, framing]);

  const activeModel = hoveredModel ?? activePoint?.point.modelKey ?? pinnedModel;

  const W = 720;
  const H = 340;
  const padL = 56;
  const padR = 112;
  const padT = 22;
  const padB = 40;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const valOf = (pt: ScalingCurvePoint) => (metric === "total" ? pt.medianScore : pt.medianPerAgent);
  const minValOf = (pt: ScalingCurvePoint) => (metric === "total" ? pt.minScore : pt.minPerAgent);
  const maxValOf = (pt: ScalingCurvePoint) => (metric === "total" ? pt.maxScore : pt.maxPerAgent);

  const { minPow, maxPow, powTicks } = useMemo(() => {
    const vals: number[] = [];
    for (const s of dataset.series) {
      for (const p of s.points) {
        vals.push(minValOf(p), maxValOf(p));
      }
    }
    const clean = vals.filter((v) => Number.isFinite(v) && v > 0);
    if (clean.length === 0) {
      return { minPow: 2, maxPow: 7, powTicks: [2, 3, 4, 5, 6, 7] };
    }
    const lo = Math.floor(Math.log10(Math.max(10, Math.min(...clean))));
    const hi = Math.ceil(Math.log10(Math.max(100, Math.max(...clean))));
    const ticks: number[] = [];
    for (let p = lo; p <= hi; p++) ticks.push(p);
    return { minPow: lo, maxPow: Math.max(lo + 1, hi), powTicks: ticks };
  }, [dataset, metric]);

  const logMaxN = Math.log(20);
  const xOfN = (n: number) => padL + (Math.log(Math.max(1, n)) / logMaxN) * plotW;
  const yOfVal = (v: number) => {
    const span = Math.max(1, maxPow - minPow);
    const lp = Math.log10(Math.max(10 ** minPow, v));
    const t = (lp - minPow) / span;
    return padT + (1 - Math.max(0, Math.min(1, t))) * plotH;
  };

  const styledSeries = useMemo(
    () =>
      dataset.series.map((s) => {
        const style = resolveModelChartStyle(s.modelKey, s.labId, isDark, s.shape, s.dash);
        return { series: s, style };
      }),
    [dataset, isDark],
  );

  const endLabels = useMemo(() => {
    const raw: LabelPlacement[] = [];
    for (const { series, style } of styledSeries) {
      const last = series.points[series.points.length - 1];
      if (!last) continue;
      const anchorX = xOfN(last.n) + 4;
      const anchorY = yOfVal(valOf(last));
      raw.push({
        modelKey: series.modelKey,
        shortName: series.shortName,
        x: padL + plotW + 10,
        y: anchorY,
        anchorX,
        anchorY,
        needsLeader: last.n < 20,
        color: style.color,
      });
    }
    return resolveEndLabelCollisions(raw, padT + 8, padT + plotH - 6, 14);
  }, [styledSeries, metric, minPow, maxPow]);

  const framingTabs: ReadonlyArray<{ id: EvalFramingFilter; label: string }> = [
    { id: "standard", label: "Standard" },
    { id: "all", label: "All runs" },
    { id: "contrib", label: "Cooperative" },
  ];

  const framingNote =
    framing === "standard"
      ? "standard runs"
      : framing === "contrib"
        ? "cooperative runs"
        : "complete worlds";

  const svgAriaLabel = `Interactive log-scale swarm scaling chart showing Day 100 ${
    metric === "total" ? "total score" : "per-agent score"
  } across team sizes N=1 to N=20 for ${dataset.modelCount} frontier models (n=${dataset.totalRuns} ${framingNote}). Select any marker to open its representative city.`;

  const tooltipLeftPct = activePoint ? Math.min(72, Math.max(4, (activePoint.x / W) * 100)) : 50;
  const tooltipAlignRight = activePoint ? activePoint.x > W * 0.62 : false;

  return (
    <figure
      class={"rf-card rf-scaling" + (className ? ` ${className}` : "")}
      data-figure="scaling-curve"
      data-model-count={dataset.modelCount}
      data-run-count={dataset.totalRuns}
    >
      <header class="rf-head">
        <div class="rf-head-copy">
          <div class="rf-kicker">
            <span class="rf-fig-num">Figure 01</span>
            <span class="rf-sep-dot" aria-hidden="true">·</span>
            <span class="rf-pop-badge">
              {dataset.modelCount} models · n={dataset.totalRuns} {framingNote} · N=1 to 20
            </span>
          </div>
          <h3 class="rf-title">Does a larger swarm build a richer city?</h3>
          <p class="rf-subtitle">
            Median Day 100 city wealth across team sizes. Vertical hairlines mark seed spread; click any node to open its median city.{" "}
            <span class="rf-log-note" tabIndex={0}>
              Why 10x steps?
              <span class="rf-log-note-tip" role="tooltip">
                Scores run from thousands to millions. On a normal scale, the small cities would vanish.
              </span>
            </span>
          </p>
        </div>

        <div class="rf-controls">
          <div class="rf-segmented" role="group" aria-label="Scaling Y-axis metric">
            <button
              type="button"
              class={"rf-seg-btn" + (metric === "total" ? " is-active" : "")}
              aria-pressed={metric === "total"}
              onClick={() => {
                setMetric("total");
                setActivePoint(null);
              }}
            >
              Total score
            </button>
            <button
              type="button"
              class={"rf-seg-btn" + (metric === "perAgent" ? " is-active" : "")}
              aria-pressed={metric === "perAgent"}
              onClick={() => {
                setMetric("perAgent");
                setActivePoint(null);
              }}
            >
              Per agent
            </button>
          </div>

          <div class="rf-segmented" role="tablist" aria-label="Prompt framing pool">
            {framingTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                class={"rf-seg-btn" + (framing === tab.id ? " is-active" : "")}
                aria-selected={framing === tab.id}
                onClick={() => {
                  setFraming(tab.id);
                  setPinnedModel(null);
                  setActivePoint(null);
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {onToggleExpand && (
            <button
              type="button"
              class={"rf-expand-btn" + (expanded ? " is-active" : "")}
              aria-pressed={expanded}
              data-testid="figure-expand-btn"
              onClick={onToggleExpand}
            >
              {expanded ? "Restore width" : "Expand figure"}
            </button>
          )}
        </div>
      </header>

      <div class="rf-stage" onMouseLeave={() => setActivePoint(null)}>
        <svg
          class="rf-svg"
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={svgAriaLabel}
        >
          {/* Plot background hairline frame */}
          <rect
            x={padL}
            y={padT}
            width={plotW}
            height={plotH}
            class="rf-plot-bg"
          />

          {/* Horizontal log-decade gridlines */}
          {powTicks.map((p) => {
            const y = yOfVal(10 ** p);
            return (
              <g key={`y-${p}`}>
                <line x1={padL} y1={y} x2={padL + plotW} y2={y} class="rf-grid" />
                <text x={padL - 8} y={y + 3.5} text-anchor="end" class="rf-tick">
                  {fmtStat(10 ** p)}
                </text>
              </g>
            );
          })}

          {/* Vertical log(N) team-size guides */}
          {EVAL_SCALING_NS.map((n) => {
            const x = xOfN(n);
            return (
              <g key={`x-${n}`}>
                <line x1={x} y1={padT} x2={x} y2={padT + plotH} class="rf-grid rf-grid--v" />
                <line x1={x} y1={padT + plotH} x2={x} y2={padT + plotH + 4} class="rf-axis-tick" />
                <text x={x} y={padT + plotH + 17} text-anchor="middle" class="rf-tick">
                  N={n}
                </text>
              </g>
            );
          })}

          {/* Axis labels */}
          <text
            x={padL + plotW / 2}
            y={H - 6}
            text-anchor="middle"
            class="rf-axis-label"
          >
            Agents in the city
          </text>
          <text
            x={14}
            y={padT + plotH / 2}
            text-anchor="middle"
            transform={`rotate(-90 14 ${(padT + plotH / 2).toFixed(1)})`}
            class="rf-axis-label"
          >
            {metric === "total"
              ? "City wealth on Day 100 · each gridline is 10x more"
              : "Wealth per agent · each gridline is 10x more"}
          </text>

          {/* Series lines & seed spread whiskers */}
          {styledSeries.map(({ series, style }) => {
            const isDimmed = activeModel !== null && activeModel !== series.modelKey;
            const isHighlighted = activeModel === series.modelKey;
            const pathD = series.points
              .map((pt, idx) => `${idx === 0 ? "M" : "L"}${xOfN(pt.n).toFixed(1)},${yOfVal(valOf(pt)).toFixed(1)}`)
              .join(" ");

            return (
              <g
                key={`line-${series.modelKey}`}
                class="rf-series-group"
                opacity={isDimmed ? 0.16 : 1}
              >
                {/* Seed spread min-max hairlines */}
                {series.points.map((pt) => {
                  if (pt.count <= 1) return null;
                  const x = xOfN(pt.n);
                  const yMin = yOfVal(minValOf(pt));
                  const yMax = yOfVal(maxValOf(pt));
                  if (Math.abs(yMin - yMax) < 1.5) return null;
                  return (
                    <line
                      key={`w-${series.modelKey}-${pt.n}`}
                      x1={x}
                      y1={yMin}
                      x2={x}
                      y2={yMax}
                      stroke={style.color}
                      stroke-width="1.2"
                      stroke-opacity="0.45"
                    />
                  );
                })}

                {/* Connecting curve */}
                {pathD && (
                  <path
                    d={pathD}
                    fill="none"
                    stroke={style.color}
                    stroke-width={isHighlighted ? style.strokeWidth + 0.9 : style.strokeWidth}
                    stroke-dasharray={style.dash || undefined}
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                )}
              </g>
            );
          })}

          {/* Interactive direct right-edge model labels (hover/focus highlights one model; click pins; replaces duplicate legend) */}
          {endLabels.map((lbl) => {
            const isPinned = pinnedModel === lbl.modelKey;
            const isHighlighted = activeModel === lbl.modelKey;
            const isDimmed = activeModel !== null && activeModel !== lbl.modelKey;
            const togglePin = () => setPinnedModel((cur) => (cur === lbl.modelKey ? null : lbl.modelKey));
            return (
              <g key={`lbl-${lbl.modelKey}`}>
                {lbl.needsLeader && (
                  <line
                    x1={lbl.anchorX}
                    y1={lbl.anchorY}
                    x2={padL + plotW + 6}
                    y2={lbl.y}
                    stroke={lbl.color}
                    stroke-width="1"
                    stroke-dasharray="2.5 2.5"
                    stroke-opacity={isDimmed ? 0.14 : isHighlighted ? 0.8 : 0.45}
                    pointer-events="none"
                  />
                )}
                <text
                  x={lbl.x}
                  y={lbl.y + 3}
                  role="button"
                  tabIndex={0}
                  aria-pressed={isPinned}
                  aria-label={`${isPinned ? "Unpin" : "Highlight"} ${lbl.modelKey}`}
                  data-testid="scaling-legend-item"
                  data-model={lbl.modelKey}
                  class={"rf-end-label rf-end-label--interactive" + (isHighlighted ? " is-active" : "")}
                  fill={lbl.color}
                  font-weight={isHighlighted ? 700 : 500}
                  opacity={isDimmed ? 0.22 : 1}
                  onMouseEnter={() => setHoveredModel(lbl.modelKey)}
                  onMouseLeave={() => setHoveredModel(null)}
                  onFocus={() => setHoveredModel(lbl.modelKey)}
                  onBlur={() => setHoveredModel((cur) => (cur === lbl.modelKey ? null : cur))}
                  onClick={togglePin}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      togglePin();
                    }
                  }}
                >
                  {lbl.shortName}
                </text>
              </g>
            );
          })}

          {/* Interactive markers (drawn on top so every point is effortlessly hoverable & clickable) */}
          {styledSeries.map(({ series, style }) => {
            const isDimmed = activeModel !== null && activeModel !== series.modelKey;
            return (
              <g key={`pts-${series.modelKey}`} opacity={isDimmed ? 0.18 : 1}>
                {series.points.map((pt) => {
                  const cx = xOfN(pt.n);
                  const cy = yOfVal(valOf(pt));
                  const isFocused =
                    activePoint?.point.modelKey === pt.modelKey && activePoint.point.n === pt.n;
                  const retText = formatRetention(pt.retentionRatio);
                  const aria = `${pt.modelKey}, N=${pt.n}, n=${pt.count}, median ${fmtStat(pt.medianScore)} (${fmtStat(pt.medianPerAgent)}/agent), retention ${retText}. Open ${pt.medianRunId}.`;

                  const activate = () => setActivePoint({ point: pt, x: cx, y: cy, color: style.color });
                  const open = () => onOpenRun(pt.medianRunId);

                  return (
                    <g
                      key={`pt-${pt.modelKey}-${pt.n}`}
                      class="rf-pt"
                      role="button"
                      tabIndex={0}
                      aria-label={aria}
                      data-testid="scaling-point"
                      data-model={pt.modelKey}
                      data-n={pt.n}
                      data-count={pt.count}
                      data-run-id={pt.medianRunId}
                      onMouseEnter={activate}
                      onFocus={activate}
                      onBlur={() => setActivePoint((cur) => (cur?.point === pt ? null : cur))}
                      onClick={open}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          open();
                        }
                      }}
                    >
                      <title>{aria}</title>
                      {/* Invisible generous hit target */}
                      <circle cx={cx} cy={cy} r={10} fill="transparent" />
                      {renderMarker(style.shape, cx, cy, 4.1, style.color, isFocused)}
                    </g>
                  );
                })}
              </g>
            );
          })}
        </svg>

        {/* Crisp Archival Hover/Focus Tooltip */}
        {activePoint && (
          <div
            class={"rf-tooltip" + (tooltipAlignRight ? " is-right" : "")}
            role="status"
            aria-live="polite"
            data-testid="scaling-tooltip"
            style={{
              left: tooltipAlignRight ? undefined : `${tooltipLeftPct.toFixed(1)}%`,
              right: tooltipAlignRight ? `${Math.max(3, 100 - tooltipLeftPct).toFixed(1)}%` : undefined,
            }}
          >
            <div class="rf-tooltip-head">
              <span class="rf-tooltip-dot" style={{ backgroundColor: activePoint.color }} aria-hidden="true" />
              <span class="rf-tooltip-title">{activePoint.point.modelKey}</span>
              <span class="rf-tooltip-tag">N={activePoint.point.n} · n={activePoint.point.count}</span>
            </div>
            <dl class="rf-tooltip-grid">
              <div>
                <dt>Median score</dt>
                <dd>{fmtStat(activePoint.point.medianScore)}</dd>
              </div>
              <div>
                <dt>Per agent</dt>
                <dd>{fmtStat(activePoint.point.medianPerAgent)}</dd>
              </div>
              <div>
                <dt>Retention vs solo</dt>
                <dd>{formatRetention(activePoint.point.retentionRatio)}</dd>
              </div>
              <div>
                <dt>Median city</dt>
                <dd class="rf-tooltip-run">{activePoint.point.medianRunId}</dd>
              </div>
            </dl>
            <div class="rf-tooltip-hint">Click node to open city</div>
          </div>
        )}
      </div>

      <figcaption class="rf-caption">
        <span>
          Source: {CORPUS_FACTS.totalCompleteRuns}-world frozen Eridu benchmark ({dataset.totalRuns} shown in {framingNote}; {CORPUS_FACTS.excludedIncompleteRuns} incomplete excluded). Per-agent retention pairs multi-agent runs against matched N=1 solo seeds where available.
        </span>
      </figcaption>
    </figure>
  );
}
