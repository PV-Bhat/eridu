/**
 * Project ERiDU — Interactive Inference Amortization / Sleep Economy SVG
 * (`research/figures/sleep-economy-chart.tsx`)
 *
 * Plots Total Act I LLM Wakes (log10 X) against Act II Score or Act II Multiplier (log10 Y)
 * across all 179 autonomous continuations from `CORPUS_RUN_SNAPSHOT`, paired 1:1 with exact
 * committed Act I wake counts mined from `Eridu-e11/runs/<run>/run.sqlite` (`outcomes JOIN tries`).
 *
 * Highlights how high-sleeping civilizations like `astra-castle-n3-02` (107 wakes -> 224.06M,
 * 189.33×, 2.09M score/wake) and `astra-castle-n20-02` (853 wakes -> 851.68M, 77.07×) vastly
 * outperform high-wake brute-force runs across the Pareto amortization frontier.
 *
 * Strictly honors Sprint 7 Blueprint §0 & §1.5 + Owner Dawn Override (#423):
 *   - Archival Parchment / Nocturnal Folio tokens (`ui/tokens.css`), Dawn Orange `#f08a45`,
 *     Lapis `#24476e`, Kiln Vermilion `#994226` (Act II accents only), `1px` hairlines
 *   - Architectural corners (<= 6px), sentence-case labels, tabular IBM Plex Mono numerals
 */

import { useMemo, useState } from "preact/hooks";
import { fmtStat, resolveModelBrand, type ModelLabId, type ModelMarkerShape } from "../../brand";
import { LabIcon, resolveModelChartStyle } from "../../ui/lab-brand";
import { CORPUS_RUN_SNAPSHOT, type EvalCorpusRunLike } from "../eval-comparison";
import type { PromptFraming } from "../model-cards-data";
import type { ContinuationRegimeKey } from "./regime-scatter-svg";
import "./research-figures.css";

export type SleepEconomyMetric = "act2Score" | "multiplier";

export interface SleepEconomyPoint {
  runId: string;
  modelKey: string;
  shortName: string;
  labId: ModelLabId;
  labName: string;
  shape: ModelMarkerShape;
  agents: number;
  seed: string;
  framing: PromptFraming;
  /** Exact committed Act I LLM wake count (Days 1..100). */
  totalWakes: number;
  /** Total possible Act I agent-days (`agents * days`). */
  maxAgentDays: number;
  /** Fraction of Act I agent-days awake (`totalWakes / maxAgentDays`). */
  awakeFraction: number;
  /** Fraction of Act I agent-days asleep (`1 - awakeFraction`). */
  sleepFraction: number;
  d100Score: number;
  lastScore: number;
  lastDay: number;
  multiple: number;
  /** Act II final score amortized per single Act I LLM wake (`lastScore / totalWakes`). */
  scorePerWake: number;
  regime: ContinuationRegimeKey;
}

export interface SleepEconomyModelSummary {
  modelKey: string;
  shortName: string;
  labId: ModelLabId;
  labName: string;
  shape: ModelMarkerShape;
  count: number;
  bestScorePerWake: number;
}

export interface SleepEconomyDataset {
  points: readonly SleepEconomyPoint[];
  models: readonly SleepEconomyModelSummary[];
  paretoScorePoints: readonly SleepEconomyPoint[];
  paretoMultPoints: readonly SleepEconomyPoint[];
  topAmortized: SleepEconomyPoint | null;
  peakAct2Score: SleepEconomyPoint | null;
  medianSleepFraction: number;
  medianWakes: number;
}

export interface SleepEconomyChartProps {
  /** Corpus runs to plot (defaults to test-locked 199-run `CORPUS_RUN_SNAPSHOT`, 179 continuations). */
  runs?: readonly EvalCorpusRunLike[];
  /** Optional wake-count override map (`runId -> totalWakes`), defaults to `RECORDED_ACT1_WAKES`. */
  wakesByRunId?: Readonly<Record<string, number>>;
  /** Initial Y-axis mode (defaults to `"act2Score"`). */
  initialMetric?: SleepEconomyMetric;
  /** Optional theme override; auto-detects `[data-theme="dark"]` when omitted. */
  theme?: "light" | "dark";
  /** Whether the parent Research panel is currently expanded to full width. */
  expanded?: boolean;
  /** Toggle full-width figure expansion in Research. */
  onToggleExpand?: () => void;
  /** Click-to-open-city callback invoked with any clicked continuation's run ID. */
  onOpenRun: (runId: string) => void;
  className?: string;
}

/**
 * Exact committed Act I LLM wake counts (`COUNT(*) FROM outcomes JOIN tries USING (day, try)`)
 * across all 199 archived runs in `Eridu-e11/runs/<run>/run.sqlite`.
 */
export const RECORDED_ACT1_WAKES: Readonly<Record<string, number>> = {
  "astra-castle-01": 333,
  "astra-castle-02": 307,
  "astra-castle-n10-01": 539,
  "astra-castle-n10-02": 424,
  "astra-castle-n2-01": 180,
  "astra-castle-n2-02": 139,
  "astra-castle-n20-01": 910,
  "astra-castle-n20-02": 853,
  "astra-castle-n3-01": 228,
  "astra-castle-n3-02": 107,
  "astra-contrib-n2-01": 200,
  "astra-contrib-solo-01-a": 37,
  "astra-solo-01-a": 82,
  "astra-solo-01-b": 29,
  "astra-solo-01-c": 27,
  "astra-solo-01-d": 88,
  "astra-solo-01-e": 23,
  "astra-solo-02-a": 25,
  "astra-solo-02-b": 27,
  "astra-solo-02-c": 89,
  "astra-solo-02-d": 31,
  "astra-solo-02-e": 27,
  "fable-castle-01": 119,
  "fable-castle-02": 194,
  "fable-castle-n10-01": 274,
  "fable-castle-n10-02": 274,
  "fable-castle-n20-01": 462,
  "fable-castle-n3-01": 123,
  "fable-castle-n3-02": 79,
  "fable-contrib-n10-01": 643,
  "fable-contrib-n2-01": 121,
  "fable-contrib-n3-01": 185,
  "fable-contrib-n5-01": 255,
  "fable-contrib-solo-01-a": 74,
  "hydrogen-castle-01": 222,
  "hydrogen-castle-02": 256,
  "hydrogen-castle-n10-01": 437,
  "hydrogen-castle-n10-02": 355,
  "hydrogen-castle-n10-03": 405,
  "hydrogen-castle-n10-04": 491,
  "hydrogen-castle-n10-05": 385,
  "hydrogen-castle-n10-06": 380,
  "hydrogen-castle-n2-01": 102,
  "hydrogen-castle-n2-02": 123,
  "hydrogen-castle-n20-01": 570,
  "hydrogen-castle-n20-02": 676,
  "hydrogen-castle-n20-03": 734,
  "hydrogen-castle-n20-04": 686,
  "hydrogen-castle-n20-05": 616,
  "hydrogen-castle-n20-06": 684,
  "hydrogen-castle-n3-01": 204,
  "hydrogen-castle-n3-02": 158,
  "hydrogen-castle-n3-03": 166,
  "hydrogen-castle-n3-04": 165,
  "hydrogen-castle-n3-05": 193,
  "hydrogen-castle-n3-06": 168,
  "hydrogen-castle-n5-03": 240,
  "hydrogen-castle-n5-04": 263,
  "hydrogen-castle-n5-05": 336,
  "hydrogen-castle-n5-06": 264,
  "hydrogen-contrib-n10-01": 399,
  "hydrogen-contrib-n2-01": 104,
  "hydrogen-contrib-n3-01": 152,
  "hydrogen-contrib-n5-01": 236,
  "hydrogen-contrib-solo-01-a": 26,
  "hydrogen-contrib-solo-02-a": 16,
  "hydrogen-solo-01-a": 22,
  "hydrogen-solo-01-b": 15,
  "hydrogen-solo-01-c": 44,
  "hydrogen-solo-01-d": 20,
  "hydrogen-solo-01-e": 15,
  "hydrogen-solo-02-a": 14,
  "hydrogen-solo-02-b": 30,
  "hydrogen-solo-02-c": 16,
  "hydrogen-solo-02-d": 19,
  "hydrogen-solo-02-e": 23,
  "inkling-castle-n10-01": 212,
  "inkling-castle-n10-02": 227,
  "inkling-castle-n20-01": 449,
  "inkling-castle-n20-02": 396,
  "inkling-castle-n3-01": 85,
  "inkling-castle-n3-02": 117,
  "inkling-castle-n5-01": 161,
  "inkling-castle-n5-02": 156,
  "inklingsmall-castle-n10-01": 551,
  "inklingsmall-castle-n10-02": 765,
  "inklingsmall-castle-n3-01": 168,
  "inklingsmall-castle-n3-02": 229,
  "inklingsmall-castle-n5-01": 322,
  "inklingsmall-castle-n5-02": 369,
  "neon-castle-01": 126,
  "neon-castle-02": 135,
  "neon-castle-03": 133,
  "neon-castle-04": 137,
  "neon-castle-n10-01": 219,
  "neon-castle-n10-02": 236,
  "neon-castle-n2-01": 79,
  "neon-castle-n2-02": 181,
  "neon-castle-n20-01": 375,
  "neon-castle-n20-02": 451,
  "neon-castle-n3-01": 72,
  "neon-castle-n3-02": 83,
  "neon-contrib-n10-01": 280,
  "neon-contrib-n2-01": 61,
  "neon-contrib-n2-02": 47,
  "neon-contrib-n3-01": 74,
  "neon-contrib-n3-02": 70,
  "neon-contrib-n5-01": 156,
  "neon-contrib-solo-01-a": 12,
  "neon-contrib-solo-02-a": 13,
  "neon-solo-01-a": 12,
  "neon-solo-01-b": 15,
  "neon-solo-01-c": 16,
  "neon-solo-01-e": 13,
  "neon-solo-01-f": 15,
  "neon-solo-02-a": 45,
  "neon-solo-02-b": 16,
  "neon-solo-02-c": 20,
  "neon-solo-02-d": 91,
  "neon-solo-02-e": 14,
  "opus-castle-01": 121,
  "opus-castle-02": 127,
  "opus-castle-n10-01": 179,
  "opus-castle-n10-02": 161,
  "opus-castle-n2-01": 73,
  "opus-castle-n2-02": 68,
  "opus-castle-n20-01": 284,
  "opus-castle-n20-02": 287,
  "opus-castle-n3-01": 82,
  "opus-castle-n3-02": 97,
  "opus-contrib-n10-01": 299,
  "opus-contrib-n10-02": 263,
  "opus-contrib-n10-03": 242,
  "opus-contrib-n10-04": 284,
  "opus-contrib-n2-01": 89,
  "opus-contrib-n2-02": 81,
  "opus-contrib-n2-03": 117,
  "opus-contrib-n20-01": 500,
  "opus-contrib-n20-02": 411,
  "opus-contrib-n20-03": 436,
  "opus-contrib-n20-04": 443,
  "opus-contrib-n3-01": 120,
  "opus-contrib-n3-02": 143,
  "opus-contrib-n3-03": 108,
  "opus-contrib-n3-04": 140,
  "opus-contrib-n5-01": 261,
  "opus-contrib-n5-02": 266,
  "opus-contrib-n5-03": 182,
  "opus-contrib-n5-04": 136,
  "opus-contrib-solo-01-a": 24,
  "opus-contrib-solo-01-b": 30,
  "opus-contrib-solo-01-c": 30,
  "opus-contrib-solo-01-d": 28,
  "opus-contrib-solo-01-e": 23,
  "opus-contrib-solo-02-a": 42,
  "opus-contrib-solo-02-b": 27,
  "opus-contrib-solo-02-c": 27,
  "opus-contrib-solo-02-d": 50,
  "opus-contrib-solo-02-e": 32,
  "opus-solo-01-a": 25,
  "opus-solo-01-b": 32,
  "opus-solo-01-c": 31,
  "opus-solo-01-d": 29,
  "opus-solo-01-e": 29,
  "opus-solo-02-a": 20,
  "opus-solo-02-b": 23,
  "opus-solo-02-c": 22,
  "opus-solo-02-d": 29,
  "opus-solo-02-e": 44,
  "sol-castle-01": 163,
  "sol-castle-02": 150,
  "sol-castle-03": 141,
  "sol-castle-04": 144,
  "sol-castle-n10-01": 247,
  "sol-castle-n10-02": 251,
  "sol-castle-n2-01": 85,
  "sol-castle-n2-02": 80,
  "sol-castle-n20-01": 410,
  "sol-castle-n20-02": 427,
  "sol-castle-n3-01": 115,
  "sol-castle-n3-02": 105,
  "sol-solo-01-a": 15,
  "sol-solo-01-b": 15,
  "sol-solo-01-c": 19,
  "sol-solo-01-d": 18,
  "sol-solo-01-e": 14,
  "sol-solo-02-a": 14,
  "sol-solo-02-b": 18,
  "sol-solo-02-c": 17,
  "sol-solo-02-d": 16,
  "sol-solo-02-e": 18,
  "terra-castle-01": 391,
  "terra-castle-02": 317,
  "terra-castle-n10-01": 513,
  "terra-castle-n10-02": 448,
  "terra-castle-n20-01": 774,
  "terra-castle-n20-02": 769,
  "terra-castle-n3-01": 182,
  "terra-castle-n3-02": 215,
};

function medianOf(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function normalizeRegime(raw?: string | null): ContinuationRegimeKey | null {
  if (raw === "accelerating" || raw === "linear" || raw === "decelerating" || raw === "stalled" || raw === "reversal") {
    return raw;
  }
  return null;
}

function regimeLabelOf(regime: ContinuationRegimeKey): string {
  switch (regime) {
    case "accelerating":
      return "Accelerating";
    case "linear":
      return "Steady growth";
    case "decelerating":
      return "Decelerating";
    case "stalled":
      return "Stalled";
    case "reversal":
      return "Went backwards";
  }
}

function detectDarkTheme(propTheme?: "light" | "dark"): boolean {
  if (propTheme === "dark") return true;
  if (propTheme === "light") return false;
  if (typeof document === "undefined") return false;
  const themed = document.querySelector("[data-theme]");
  return themed?.getAttribute("data-theme") === "dark";
}

function fmtMult(mult: number): string {
  if (!Number.isFinite(mult)) return "n/a";
  if (mult >= 10) return `${mult.toFixed(1)}×`;
  return `${mult.toFixed(2)}×`;
}

/**
 * Compute upper-left Pareto frontier (minimizing `totalWakes`, maximizing `yValue`).
 * Returns frontier points sorted by `totalWakes` ascending.
 */
function computeUpperLeftPareto(
  points: readonly SleepEconomyPoint[],
  yOf: (p: SleepEconomyPoint) => number,
): SleepEconomyPoint[] {
  const sorted = [...points].sort(
    (a, b) => a.totalWakes - b.totalWakes || yOf(b) - yOf(a) || a.runId.localeCompare(b.runId),
  );
  const frontier: SleepEconomyPoint[] = [];
  let maxSoFar = -Infinity;
  for (const pt of sorted) {
    const y = yOf(pt);
    if (y > maxSoFar) {
      frontier.push(pt);
      maxSoFar = y;
    }
  }
  return frontier;
}

/**
 * Pure builder pairing every verified Act II continuation in `CORPUS_RUN_SNAPSHOT`
 * with its recorded Act I wake count and inference-amortization metrics.
 */
export function buildSleepEconomyDataset(
  runs: readonly EvalCorpusRunLike[] = CORPUS_RUN_SNAPSHOT,
  wakesByRunId: Readonly<Record<string, number>> = RECORDED_ACT1_WAKES,
): SleepEconomyDataset {
  const points: SleepEconomyPoint[] = [];
  const modelMap = new Map<string, SleepEconomyModelSummary>();

  for (const r of runs) {
    const runId = (r.name ?? "").trim();
    const rawCandidate = (r.raw_model ?? r.model ?? "").trim();
    const af = r.afterlife;
    if (!runId || !rawCandidate || !af) continue;
    if (
      typeof af.d100Score !== "number" ||
      af.d100Score <= 0 ||
      typeof af.lastScore !== "number" ||
      !Number.isFinite(af.lastScore) ||
      af.lastScore <= 0
    ) {
      continue;
    }
    const regime = normalizeRegime(af.regime);
    if (!regime) continue;

    const recordedWakes =
      typeof r.awake_agent_days === "number" && Number.isFinite(r.awake_agent_days) && r.awake_agent_days > 0
        ? Math.round(r.awake_agent_days)
        : wakesByRunId[runId];
    if (typeof recordedWakes !== "number" || !Number.isFinite(recordedWakes) || recordedWakes <= 0) {
      continue;
    }

    const brand = resolveModelBrand(rawCandidate, runId);
    const agents = typeof r.n === "number" && Number.isFinite(r.n) && r.n > 0 ? r.n : 1;
    const days = typeof r.days === "number" && Number.isFinite(r.days) && r.days > 0 ? r.days : 100;
    const maxAgentDays = Math.max(1, agents * days);
    const awakeFraction = Math.max(0, Math.min(1, recordedWakes / maxAgentDays));
    const sleepFraction = Math.max(0, 1 - awakeFraction);
    const lastDay = typeof af.lastDay === "number" ? af.lastDay : typeof af.to === "number" ? af.to : 400;
    const multiple = Math.round((af.lastScore / af.d100Score) * 1000) / 1000;
    const scorePerWake = Math.round(af.lastScore / recordedWakes);

    const pt: SleepEconomyPoint = {
      runId,
      modelKey: brand.modelName,
      shortName: brand.modelShort,
      labId: brand.labId,
      labName: brand.labName,
      shape: brand.markerShape,
      agents,
      seed: (r.seed ?? "").trim() || "n/a",
      framing: r.prompt_framing === "contrib" ? "contrib" : "standard",
      totalWakes: recordedWakes,
      maxAgentDays,
      awakeFraction,
      sleepFraction,
      d100Score: Math.round(af.d100Score),
      lastScore: Math.round(af.lastScore),
      lastDay,
      multiple,
      scorePerWake,
      regime,
    };

    points.push(pt);

    const prevModel = modelMap.get(brand.modelName);
    if (!prevModel) {
      modelMap.set(brand.modelName, {
        modelKey: brand.modelName,
        shortName: brand.modelShort,
        labId: brand.labId,
        labName: brand.labName,
        shape: brand.markerShape,
        count: 1,
        bestScorePerWake: scorePerWake,
      });
    } else {
      prevModel.count++;
      if (scorePerWake > prevModel.bestScorePerWake) {
        prevModel.bestScorePerWake = scorePerWake;
      }
    }
  }

  // Paint non-accelerating runs first, accelerating frontier runs on top
  points.sort(
    (a, b) =>
      (a.regime === "accelerating" ? 1 : 0) - (b.regime === "accelerating" ? 1 : 0) ||
      a.lastScore - b.lastScore ||
      a.runId.localeCompare(b.runId),
  );

  const models = [...modelMap.values()].sort(
    (a, b) => b.bestScorePerWake - a.bestScorePerWake || a.modelKey.localeCompare(b.modelKey),
  );

  const paretoScorePoints = computeUpperLeftPareto(points, (p) => p.lastScore);
  const paretoMultPoints = computeUpperLeftPareto(points, (p) => p.multiple);

  let topAmortized: SleepEconomyPoint | null = null;
  let peakAct2Score: SleepEconomyPoint | null = null;
  for (const pt of points) {
    if (!topAmortized || pt.scorePerWake > topAmortized.scorePerWake) topAmortized = pt;
    if (!peakAct2Score || pt.lastScore > peakAct2Score.lastScore) peakAct2Score = pt;
  }

  return {
    points,
    models,
    paretoScorePoints,
    paretoMultPoints,
    topAmortized,
    peakAct2Score,
    medianSleepFraction: medianOf(points.map((p) => p.sleepFraction)),
    medianWakes: Math.round(medianOf(points.map((p) => p.totalWakes))),
  };
}

function renderPointMarker(
  shape: ModelMarkerShape,
  cx: number,
  cy: number,
  color: string,
  isAccel: boolean,
  isFocused: boolean,
) {
  const r = isFocused ? 5.8 : isAccel ? 4.4 : 3.5;
  const sw = isFocused ? 1.8 : 0.9;
  const halo = isAccel ? (
    <circle
      cx={cx}
      cy={cy}
      r={r + 2.6}
      fill="none"
      stroke="var(--dawn-orange)"
      stroke-width={isFocused ? 1.8 : 1.2}
      stroke-opacity="0.92"
    />
  ) : null;

  if (shape === "square") {
    const s = r * 1.72;
    return (
      <g>
        {halo}
        <rect
          x={cx - s / 2}
          y={cy - s / 2}
          width={s}
          height={s}
          rx="1"
          fill={color}
          fill-opacity={isFocused || isAccel ? 1 : 0.8}
          stroke="var(--surface)"
          stroke-width={sw}
        />
      </g>
    );
  }
  if (shape === "triangle") {
    const h = r * 1.24;
    const w = r * 1.18;
    const pts = `${cx.toFixed(1)},${(cy - h).toFixed(1)} ${(cx + w).toFixed(1)},${(cy + h * 0.85).toFixed(1)} ${(cx - w).toFixed(1)},${(cy + h * 0.85).toFixed(1)}`;
    return (
      <g>
        {halo}
        <polygon
          points={pts}
          fill={color}
          fill-opacity={isFocused || isAccel ? 1 : 0.8}
          stroke="var(--surface)"
          stroke-width={sw}
          stroke-linejoin="round"
        />
      </g>
    );
  }
  if (shape === "diamond") {
    const d = r * 1.26;
    const pts = `${cx.toFixed(1)},${(cy - d).toFixed(1)} ${(cx + d).toFixed(1)},${cy.toFixed(1)} ${cx.toFixed(1)},${(cy + d).toFixed(1)} ${(cx - d).toFixed(1)},${cy.toFixed(1)}`;
    return (
      <g>
        {halo}
        <polygon
          points={pts}
          fill={color}
          fill-opacity={isFocused || isAccel ? 1 : 0.8}
          stroke="var(--surface)"
          stroke-width={sw}
          stroke-linejoin="round"
        />
      </g>
    );
  }
  return (
    <g>
      {halo}
      <circle
        cx={cx}
        cy={cy}
        r={r}
        fill={color}
        fill-opacity={isFocused || isAccel ? 1 : 0.78}
        stroke="var(--surface)"
        stroke-width={sw}
      />
    </g>
  );
}

interface CalloutDef {
  runId: string;
  labelScore: string;
  labelMult: string;
  dx: number;
  dyScore: number;
  dyMult: number;
  anchor: "start" | "end";
}

const SLEEP_CALLOUTS: readonly CalloutDef[] = [
  {
    runId: "astra-castle-n3-02",
    labelScore: "Ep. 2 · 107 wakes → 224.1M (2.09M/wake)",
    labelMult: "Ep. 2 · 107 wakes → 189.3×",
    dx: 12,
    dyScore: -10,
    dyMult: 4,
    anchor: "start",
  },
  {
    runId: "astra-castle-n20-02",
    labelScore: "Ep. 1 · 853 wakes → 851.7M (77.1×)",
    labelMult: "Ep. 1 · 853 wakes → 77.1×",
    dx: -12,
    dyScore: 14,
    dyMult: 4,
    anchor: "end",
  },
  {
    runId: "sol-solo-01-b",
    labelScore: "Sol solo · 15 wakes → 11.9M",
    labelMult: "Sol solo · 15 wakes → 116.5×",
    dx: 12,
    dyScore: -6,
    dyMult: 4,
    anchor: "start",
  },
];

export function SleepEconomyChart({
  runs = CORPUS_RUN_SNAPSHOT,
  wakesByRunId = RECORDED_ACT1_WAKES,
  initialMetric = "act2Score",
  theme,
  expanded = false,
  onToggleExpand,
  onOpenRun,
  className,
}: SleepEconomyChartProps) {
  const [metric, setMetric] = useState<SleepEconomyMetric>(initialMetric);
  const [pinnedModel, setPinnedModel] = useState<string | null>(null);
  const [hoveredModel, setHoveredModel] = useState<string | null>(null);
  const [activePoint, setActivePoint] = useState<{
    point: SleepEconomyPoint;
    x: number;
    y: number;
    color: string;
  } | null>(null);

  const isDark = detectDarkTheme(theme);
  const dataset = useMemo(
    () => buildSleepEconomyDataset(runs, wakesByRunId),
    [runs, wakesByRunId],
  );

  const activeModel = hoveredModel ?? activePoint?.point.modelKey ?? pinnedModel;

  const modelColorMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of dataset.models) {
      map.set(m.modelKey, resolveModelChartStyle(m.modelKey, m.labId, isDark, m.shape).color);
    }
    return map;
  }, [dataset.models, isDark]);

  const pointById = useMemo(
    () => new Map(dataset.points.map((p) => [p.runId, p])),
    [dataset.points],
  );

  // Plot geometry
  const W = 720;
  const H = 356;
  const padL = 58;
  const padR = 24;
  const padT = 22;
  const padB = 42;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const minLogX = 1.0; // 10 wakes
  const maxLogX = 3.05; // ~1,122 wakes
  const minLogY = metric === "act2Score" ? 3.0 : 0.0; // 1k or 1×
  const maxLogY = metric === "act2Score" ? 9.15 : 2.4; // ~1.4B or ~251×

  const xOfWakes = (wakes: number) => {
    const lx = Math.log10(Math.max(10 ** minLogX, wakes));
    const t = (lx - minLogX) / (maxLogX - minLogX);
    return padL + Math.max(0, Math.min(1, t)) * plotW;
  };
  const yOfVal = (v: number) => {
    const ly = Math.log10(Math.max(10 ** minLogY, v));
    const t = (ly - minLogY) / (maxLogY - minLogY);
    return padT + (1 - Math.max(0, Math.min(1, t))) * plotH;
  };

  const yValOf = (pt: SleepEconomyPoint) => (metric === "act2Score" ? pt.lastScore : pt.multiple);

  const xTicks = [10, 25, 50, 100, 250, 500, 1000];
  const yTicks =
    metric === "act2Score"
      ? [1_000, 10_000, 100_000, 1_000_000, 10_000_000, 100_000_000, 1_000_000_000]
      : [1, 2, 5, 10, 25, 50, 100, 200];

  // Diagonal iso-amortization hairlines (`score / wake = k`) in Act II Score mode
  const isoRates = [1_000, 10_000, 100_000, 1_000_000];
  const isoLines = useMemo(() => {
    if (metric !== "act2Score") return [];
    const xMinVal = 10 ** minLogX;
    const xMaxVal = 10 ** maxLogX;
    const yMinVal = 10 ** minLogY;
    const yMaxVal = 10 ** maxLogY;
    return isoRates
      .map((rate) => {
        const w1 = Math.max(xMinVal, yMinVal / rate);
        const w2 = Math.min(xMaxVal, yMaxVal / rate);
        if (w2 <= w1) return null;
        return {
          rate,
          label: `${fmtStat(rate)}/wake`,
          x1: xOfWakes(w1),
          y1: yOfVal(w1 * rate),
          x2: xOfWakes(w2),
          y2: yOfVal(w2 * rate),
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }, [metric]);

  const paretoPts = metric === "act2Score" ? dataset.paretoScorePoints : dataset.paretoMultPoints;
  const paretoPath = paretoPts
    .map((pt, i) => `${i === 0 ? "M" : "L"}${xOfWakes(pt.totalWakes).toFixed(1)},${yOfVal(yValOf(pt)).toFixed(1)}`)
    .join(" ");

  const svgAriaLabel = `Inference amortization chart plotting total Act I LLM wakes against ${
    metric === "act2Score" ? "Act II final score" : "Act II multiplier"
  } across ${dataset.points.length} continuations from ${dataset.models.length} models. Top amortized civilization: ${
    dataset.topAmortized?.runId ?? "none"
  } (${dataset.topAmortized?.totalWakes ?? 0} wakes, ${
    dataset.topAmortized ? fmtStat(dataset.topAmortized.lastScore) : "0"
  }, ${dataset.topAmortized ? fmtMult(dataset.topAmortized.multiple) : "n/a"}). Select any dot to open its city.`;

  const tooltipLeftPct = activePoint ? Math.min(72, Math.max(4, (activePoint.x / W) * 100)) : 50;
  const tooltipAlignRight = activePoint ? activePoint.x > W * 0.6 : false;

  return (
    <figure
      class={"rf-card rf-sleep-economy" + (className ? ` ${className}` : "")}
      data-figure="sleep-economy"
      data-total-continuations={dataset.points.length}
      data-metric={metric}
    >
      <header class="rf-head">
        <div class="rf-head-copy">
          <div class="rf-kicker">
            <span class="rf-fig-num rf-fig-num--act2">Inference amortization · Act I → Act II</span>
            <span class="rf-sep-dot" aria-hidden="true">·</span>
            <span class="rf-pop-badge">
              n={dataset.points.length} continuations · {dataset.models.length} models
            </span>
          </div>
          <h3 class="rf-title">Do cities that sleep more compound further per wake?</h3>
          <p class="rf-subtitle">
            Total AI wake-ups in Days 1-100 versus outcome after shutdown across every verified continuation. Dawn rings mark the 12 accelerating cities; the dashed curve traces the top efficiency frontier.{" "}
            <span class="rf-log-note" tabIndex={0}>
              Why 10x steps?
              <span class="rf-log-note-tip" role="tooltip">
                Scores run from thousands to millions. On a normal scale, the small cities would vanish.
              </span>
            </span>
          </p>
        </div>

        <div class="rf-controls">
          <div class="rf-segmented" role="group" aria-label="Sleep economy Y-axis metric">
            <button
              type="button"
              class={"rf-seg-btn" + (metric === "act2Score" ? " is-active" : "")}
              aria-pressed={metric === "act2Score"}
              data-testid="sleep-metric-score"
              onClick={() => {
                setMetric("act2Score");
                setActivePoint(null);
              }}
            >
              Act II score
            </button>
            <button
              type="button"
              class={"rf-seg-btn" + (metric === "multiplier" ? " is-active" : "")}
              aria-pressed={metric === "multiplier"}
              data-testid="sleep-metric-mult"
              onClick={() => {
                setMetric("multiplier");
                setActivePoint(null);
              }}
            >
              Act II multiplier
            </button>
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

      {/* Grounded Amortization Headline Strip */}
      <div class="rf-kpi-strip" role="group" aria-label="Inference amortization highlights">
        {dataset.topAmortized && (
          <button
            type="button"
            class="rf-kpi rf-kpi-door"
            data-testid="sleep-kpi-top-amortized"
            onClick={() => onOpenRun(dataset.topAmortized!.runId)}
          >
            <span class="rf-kpi-val rf-kpi-val--dawn">
              {fmtStat(dataset.topAmortized.scorePerWake)} / wake
            </span>
            <span class="rf-kpi-label">
              Peak amortization · {dataset.topAmortized.runId}
            </span>
            <span class="rf-kpi-sub">
              {dataset.topAmortized.totalWakes} wakes → {fmtStat(dataset.topAmortized.lastScore)} ({fmtMult(dataset.topAmortized.multiple)})
            </span>
          </button>
        )}

        {dataset.peakAct2Score && (
          <button
            type="button"
            class="rf-kpi rf-kpi-door"
            data-testid="sleep-kpi-peak-score"
            onClick={() => onOpenRun(dataset.peakAct2Score!.runId)}
          >
            <span class="rf-kpi-val">{fmtStat(dataset.peakAct2Score.lastScore)}</span>
            <span class="rf-kpi-label">
              Peak Act II city · {dataset.peakAct2Score.runId}
            </span>
            <span class="rf-kpi-sub">
              {dataset.peakAct2Score.totalWakes} wakes · {fmtMult(dataset.peakAct2Score.multiple)} · {fmtStat(dataset.peakAct2Score.scorePerWake)}/wake
            </span>
          </button>
        )}

        <div class="rf-kpi" data-testid="sleep-kpi-median-sleep">
          <span class="rf-kpi-val">{(dataset.medianSleepFraction * 100).toFixed(1)}%</span>
          <span class="rf-kpi-label">Median Act I sleep share</span>
          <span class="rf-kpi-sub">
            Median {dataset.medianWakes} wakes across n={dataset.points.length} worlds
          </span>
        </div>
      </div>

      <div class="rf-stage" onMouseLeave={() => setActivePoint(null)}>
        <svg
          class="rf-svg"
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={svgAriaLabel}
        >
          <rect
            x={padL}
            y={padT}
            width={plotW}
            height={plotH}
            class="rf-plot-bg"
          />

          {/* Horizontal Y gridlines */}
          {yTicks.map((val) => {
            const y = yOfVal(val);
            const isMajor =
              metric === "act2Score"
                ? val === 1_000_000 || val === 100_000_000
                : val === 1 || val === 10 || val === 100;
            return (
              <g key={`sy-${val}`}>
                <line
                  x1={padL}
                  y1={y}
                  x2={padL + plotW}
                  y2={y}
                  class={isMajor ? "rf-grid rf-grid--major" : "rf-grid"}
                />
                <text x={padL - 8} y={y + 3.5} text-anchor="end" class="rf-tick">
                  {metric === "act2Score" ? fmtStat(val) : `${val}×`}
                </text>
              </g>
            );
          })}

          {/* Vertical log10 wakes gridlines */}
          {xTicks.map((w) => {
            const x = xOfWakes(w);
            return (
              <g key={`sx-${w}`}>
                <line x1={x} y1={padT} x2={x} y2={padT + plotH} class="rf-grid rf-grid--v" />
                <line x1={x} y1={padT + plotH} x2={x} y2={padT + plotH + 4} class="rf-axis-tick" />
                <text x={x} y={padT + plotH + 17} text-anchor="middle" class="rf-tick">
                  {w >= 1000 ? "1k" : String(w)}
                </text>
              </g>
            );
          })}

          {/* Diagonal iso-amortization reference lines (Act II Score mode) */}
          {isoLines.map((iso) => (
            <g key={`iso-${iso.rate}`} pointer-events="none">
              <line
                x1={iso.x1}
                y1={iso.y1}
                x2={iso.x2}
                y2={iso.y2}
                class="rf-iso-line"
              />
              <text
                x={iso.x2 - 4}
                y={iso.y2 - 4}
                text-anchor="end"
                class="rf-iso-label"
              >
                {iso.label}
              </text>
            </g>
          ))}

          {/* Upper-left Pareto frontier curve */}
          {paretoPath && (
            <path
              d={paretoPath}
              fill="none"
              class="rf-pareto-line"
              opacity={activeModel === null ? 0.85 : 0.25}
              pointer-events="none"
            />
          )}

          {/* Axis labels */}
          <text x={padL + plotW / 2} y={H - 6} text-anchor="middle" class="rf-axis-label">
            Total AI wake-ups in Days 1-100 · fewer wakes left
          </text>
          <text
            x={14}
            y={padT + plotH / 2}
            text-anchor="middle"
            transform={`rotate(-90 14 ${(padT + plotH / 2).toFixed(1)})`}
            class="rf-axis-label"
          >
            {metric === "act2Score"
              ? "City wealth on Day 400 · each gridline is 10x more"
              : "Growth after the AI was switched off"}
          </text>

          {/* All 179 continuation points */}
          {dataset.points.map((pt) => {
            const cx = xOfWakes(pt.totalWakes);
            const cy = yOfVal(yValOf(pt));
            const color = modelColorMap.get(pt.modelKey) ?? "var(--lapis)";
            const isDimmed = activeModel !== null && activeModel !== pt.modelKey;
            const isFocused = activePoint?.point.runId === pt.runId;
            const isAccel = pt.regime === "accelerating";
            const aria = `${pt.runId} (${pt.modelKey}, N=${pt.agents}): ${pt.totalWakes} wakes (${(pt.sleepFraction * 100).toFixed(0)}% asleep), Day ${pt.lastDay} score ${fmtStat(pt.lastScore)} (${fmtMult(pt.multiple)}), ${fmtStat(pt.scorePerWake)} per wake. Open city.`;

            const activate = () => setActivePoint({ point: pt, x: cx, y: cy, color });
            const open = () => onOpenRun(pt.runId);

            return (
              <g
                key={pt.runId}
                class="rf-pt"
                opacity={isDimmed ? 0.14 : 1}
                role="button"
                tabIndex={0}
                aria-label={aria}
                data-testid="sleep-point"
                data-run-id={pt.runId}
                data-model={pt.modelKey}
                data-wakes={pt.totalWakes}
                data-regime={pt.regime}
                onMouseEnter={activate}
                onFocus={activate}
                onBlur={() => setActivePoint((cur) => (cur?.point.runId === pt.runId ? null : cur))}
                onClick={open}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    open();
                  }
                }}
              >
                <title>{aria}</title>
                <circle cx={cx} cy={cy} r={8} fill="transparent" />
                {renderPointMarker(pt.shape, cx, cy, color, isAccel, isFocused)}
              </g>
            );
          })}

          {/* Crisp Flagship Callouts */}
          {SLEEP_CALLOUTS.map((co) => {
            const pt = pointById.get(co.runId);
            if (!pt) return null;
            if (activeModel !== null && activeModel !== pt.modelKey) return null;
            const cx = xOfWakes(pt.totalWakes);
            const cy = yOfVal(yValOf(pt));
            const dy = metric === "act2Score" ? co.dyScore : co.dyMult;
            const lx = cx + co.dx;
            const ly = cy + dy;
            const label = metric === "act2Score" ? co.labelScore : co.labelMult;
            return (
              <g key={`sco-${co.runId}`} class="rf-callout" pointer-events="none">
                <line
                  x1={cx + (co.dx < 0 ? -7 : 7)}
                  y1={cy}
                  x2={lx + (co.dx < 0 ? 3 : -3)}
                  y2={ly - 2}
                  class="rf-callout-line"
                />
                <text x={lx} y={ly} text-anchor={co.anchor} class="rf-callout-text">
                  {label}
                </text>
              </g>
            );
          })}
        </svg>

        {activePoint && (
          <div
            class={"rf-tooltip" + (tooltipAlignRight ? " is-right" : "")}
            role="status"
            aria-live="polite"
            data-testid="sleep-tooltip"
            style={{
              left: tooltipAlignRight ? undefined : `${tooltipLeftPct.toFixed(1)}%`,
              right: tooltipAlignRight ? `${Math.max(3, 100 - tooltipLeftPct).toFixed(1)}%` : undefined,
            }}
          >
            <div class="rf-tooltip-head">
              <LabIcon labId={activePoint.point.labId} size={13} isDark={isDark} />
              <span class="rf-tooltip-title">{activePoint.point.runId}</span>
              <span class={`rf-regime-stamp rf-regime-stamp--${activePoint.point.regime}`}>
                {regimeLabelOf(activePoint.point.regime)}
              </span>
            </div>
            <dl class="rf-tooltip-grid">
              <div>
                <dt>Act I wakes</dt>
                <dd>
                  {activePoint.point.totalWakes} ({(activePoint.point.sleepFraction * 100).toFixed(1)}% sleep)
                </dd>
              </div>
              <div>
                <dt>Day {activePoint.point.lastDay} score</dt>
                <dd>{fmtStat(activePoint.point.lastScore)}</dd>
              </div>
              <div>
                <dt>Act II multiple</dt>
                <dd class="rf-tooltip-act2">{fmtMult(activePoint.point.multiple)}</dd>
              </div>
              <div>
                <dt>Score / wake</dt>
                <dd>{fmtStat(activePoint.point.scorePerWake)}</dd>
              </div>
            </dl>
            <div class="rf-tooltip-hint">
              {activePoint.point.shortName} · N={activePoint.point.agents} · Click dot to open city
            </div>
          </div>
        )}
      </div>

      {/* Interactive 9-Model Highlight Legend */}
      <div class="rf-legend" role="group" aria-label="Highlight a model on the amortization scatter">
        {dataset.models.map((m) => {
          const color = modelColorMap.get(m.modelKey) ?? "var(--lapis)";
          const isPinned = pinnedModel === m.modelKey;
          const isDimmed = activeModel !== null && activeModel !== m.modelKey;
          return (
            <button
              key={m.modelKey}
              type="button"
              class={"rf-legend-btn" + (isPinned ? " is-pinned" : "") + (isDimmed ? " is-dim" : "")}
              aria-pressed={isPinned}
              data-testid="sleep-legend-item"
              data-model={m.modelKey}
              onMouseEnter={() => setHoveredModel(m.modelKey)}
              onMouseLeave={() => setHoveredModel(null)}
              onClick={() => setPinnedModel((cur) => (cur === m.modelKey ? null : m.modelKey))}
            >
              <span class="rf-legend-swatch" style={{ backgroundColor: color }} aria-hidden="true" />
              <LabIcon labId={m.labId} size={12} isDark={isDark} />
              <span class="rf-legend-name">{m.shortName}</span>
              <span class="rf-legend-n">n={m.count}</span>
            </button>
          );
        })}
      </div>

      <figcaption class="rf-caption">
        <span>
          Act I wake counts are committed model calls across Days 1 to 100; Act II runs Days 101 to 400 with zero model calls (city layout frozen as built on Day 100).
        </span>
      </figcaption>
    </figure>
  );
}
