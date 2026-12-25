/**
 * Project ERiDU — Interactive Act II Autonomous Continuation Regime Map
 * (`research/figures/regime-scatter-svg.tsx`)
 *
 * Plots Day 100 score (log10 X) vs Act II multiplier (`lastScore / d100Score`, log10 Y) across
 * all 179 autonomous continuations from `CORPUS_RUN_SNAPSHOT`, highlighting every canonical regime:
 *   - 12 Accelerating (Dawn Orange)
 *   - 136 Near-linear (Lapis)
 *   - 26 Decelerating (Warm Ochre)
 *   - 4 Stalled (Kiln Vermilion — Act II semantic accent)
 *   - 1 Reversal (Ink + Kiln Vermilion ring)
 *
 * Every dot is keyboard-focusable, displays an archival hover tooltip, and opens its city
 * directly via `onOpenRun(runId)` ("every number is a door").
 */

import { useMemo, useState } from "preact/hooks";
import { fmtStat, resolveModelBrand, type ModelLabId } from "../../brand";
import { LabIcon } from "../../ui/lab-brand";
import { CORPUS_RUN_SNAPSHOT, type EvalCorpusRunLike } from "../eval-comparison";
import type { PromptFraming } from "../model-cards-data";
import "./research-figures.css";

export type ContinuationRegimeKey =
  | "accelerating"
  | "linear"
  | "decelerating"
  | "stalled"
  | "reversal";

export type RegimeFilterKey = "all" | ContinuationRegimeKey;

export interface RegimeScatterPoint {
  runId: string;
  modelKey: string;
  shortName: string;
  labId: ModelLabId;
  labName: string;
  agents: number;
  seed: string;
  framing: PromptFraming;
  d100Score: number;
  lastScore: number;
  lastDay: number;
  multiple: number;
  regime: ContinuationRegimeKey;
}

export interface RegimeCountsSummary {
  total: number;
  accelerating: number;
  linear: number;
  decelerating: number;
  stalled: number;
  reversal: number;
}

export interface RegimeScatterDataset {
  points: readonly RegimeScatterPoint[];
  counts: RegimeCountsSummary;
  peakPoint: RegimeScatterPoint | null;
}

export interface RegimeScatterSvgProps {
  /** Corpus runs to plot (defaults to test-locked 199-run `CORPUS_RUN_SNAPSHOT`, 179 continuations). */
  runs?: readonly EvalCorpusRunLike[];
  /** Initial active regime filter (defaults to `"all"`). */
  initialRegime?: RegimeFilterKey;
  /** Optional theme override; auto-detects `[data-theme="dark"]` when omitted. */
  theme?: "light" | "dark";
  /** Whether the parent Research panel is currently expanded to full width. */
  expanded?: boolean;
  /** Toggle full-width figure expansion in Research. */
  onToggleExpand?: () => void;
  /** Click-to-open-city callback invoked with the clicked continuation's run ID. */
  onOpenRun: (runId: string) => void;
  className?: string;
}

interface RegimeMeta {
  key: ContinuationRegimeKey;
  label: string;
  shortLabel: string;
  colorVar: string;
  swatchClass: string;
  zOrder: number;
}

export const REGIME_META_ORDER: readonly RegimeMeta[] = [
  {
    key: "accelerating",
    label: "Accelerating",
    shortLabel: "Accelerating",
    colorVar: "var(--dawn-orange)",
    swatchClass: "rf-reg-swatch--accel",
    zOrder: 4,
  },
  {
    key: "linear",
    label: "Steady growth",
    shortLabel: "Steady growth",
    colorVar: "var(--lapis)",
    swatchClass: "rf-reg-swatch--linear",
    zOrder: 1,
  },
  {
    key: "decelerating",
    label: "Decelerating",
    shortLabel: "Decelerating",
    colorVar: "var(--c-goods)",
    swatchClass: "rf-reg-swatch--decel",
    zOrder: 2,
  },
  {
    key: "stalled",
    label: "Stalled",
    shortLabel: "Stalled",
    colorVar: "var(--vermilion)",
    swatchClass: "rf-reg-swatch--stall",
    zOrder: 3,
  },
  {
    key: "reversal",
    label: "Went backwards",
    shortLabel: "Went backwards",
    colorVar: "var(--ink)",
    swatchClass: "rf-reg-swatch--rev",
    zOrder: 5,
  },
] as const;

const REGIME_META_MAP: Readonly<Record<ContinuationRegimeKey, RegimeMeta>> = {
  accelerating: REGIME_META_ORDER[0]!,
  linear: REGIME_META_ORDER[1]!,
  decelerating: REGIME_META_ORDER[2]!,
  stalled: REGIME_META_ORDER[3]!,
  reversal: REGIME_META_ORDER[4]!,
};

function normalizeRegime(raw?: string | null): ContinuationRegimeKey | null {
  if (raw === "accelerating" || raw === "linear" || raw === "decelerating" || raw === "stalled" || raw === "reversal") {
    return raw;
  }
  return null;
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
  if (mult >= 100) return `${mult.toFixed(1)}×`;
  if (mult >= 10) return `${mult.toFixed(1)}×`;
  return `${mult.toFixed(2)}×`;
}

/**
 * Pure builder extracting every verified Act II continuation from the corpus snapshot
 * with exact counts across all 5 dynamical regimes.
 */
export function buildRegimeScatterDataset(
  runs: readonly EvalCorpusRunLike[] = CORPUS_RUN_SNAPSHOT,
): RegimeScatterDataset {
  const counts: RegimeCountsSummary = {
    total: 0,
    accelerating: 0,
    linear: 0,
    decelerating: 0,
    stalled: 0,
    reversal: 0,
  };
  const points: RegimeScatterPoint[] = [];
  let peakPoint: RegimeScatterPoint | null = null;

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

    const brand = resolveModelBrand(rawCandidate, runId);
    const agents = typeof r.n === "number" && Number.isFinite(r.n) && r.n > 0 ? r.n : 1;
    const lastDay = typeof af.lastDay === "number" ? af.lastDay : typeof af.to === "number" ? af.to : 400;
    const multiple = Math.round((af.lastScore / af.d100Score) * 1000) / 1000;

    const pt: RegimeScatterPoint = {
      runId,
      modelKey: brand.modelName,
      shortName: brand.modelShort,
      labId: brand.labId,
      labName: brand.labName,
      agents,
      seed: (r.seed ?? "").trim() || "n/a",
      framing: r.prompt_framing === "contrib" ? "contrib" : "standard",
      d100Score: Math.round(af.d100Score),
      lastScore: Math.round(af.lastScore),
      lastDay,
      multiple,
      regime,
    };

    points.push(pt);
    counts.total++;
    counts[regime]++;

    if (!peakPoint || pt.multiple > peakPoint.multiple) {
      peakPoint = pt;
    }
  }

  // Paint near-linear base layer first, then decelerating, stalled, accelerating, and reversal on top
  points.sort(
    (a, b) =>
      REGIME_META_MAP[a.regime].zOrder - REGIME_META_MAP[b.regime].zOrder ||
      a.d100Score - b.d100Score ||
      a.runId.localeCompare(b.runId),
  );

  return { points, counts, peakPoint };
}

function renderRegimeGlyph(
  regime: ContinuationRegimeKey,
  cx: number,
  cy: number,
  isFocused: boolean,
) {
  if (regime === "accelerating") {
    const r = isFocused ? 6.4 : 4.9;
    const pts = `${cx.toFixed(1)},${(cy - r).toFixed(1)} ${(cx + r).toFixed(1)},${cy.toFixed(1)} ${cx.toFixed(1)},${(cy + r).toFixed(1)} ${(cx - r).toFixed(1)},${cy.toFixed(1)}`;
    return (
      <polygon
        points={pts}
        fill="var(--dawn-orange)"
        stroke="var(--ink)"
        stroke-width={isFocused ? 1.7 : 0.95}
        stroke-opacity={isFocused ? 1 : 0.65}
      />
    );
  }
  if (regime === "decelerating") {
    const r = isFocused ? 5.6 : 4.2;
    const pts = `${(cx - r).toFixed(1)},${(cy - r * 0.72).toFixed(1)} ${(cx + r).toFixed(1)},${(cy - r * 0.72).toFixed(1)} ${cx.toFixed(1)},${(cy + r * 1.02).toFixed(1)}`;
    return (
      <polygon
        points={pts}
        fill="var(--c-goods)"
        fill-opacity={isFocused ? 1 : 0.88}
        stroke="var(--surface)"
        stroke-width={isFocused ? 1.6 : 0.9}
      />
    );
  }
  if (regime === "stalled") {
    const s = isFocused ? 10 : 7.6;
    return (
      <rect
        x={cx - s / 2}
        y={cy - s / 2}
        width={s}
        height={s}
        rx="1"
        fill="var(--vermilion)"
        stroke="var(--surface)"
        stroke-width={isFocused ? 1.8 : 1.1}
      />
    );
  }
  if (regime === "reversal") {
    const r = isFocused ? 6.6 : 5.4;
    return (
      <g>
        <circle
          cx={cx}
          cy={cy}
          r={r + 2.2}
          fill="none"
          stroke="var(--vermilion)"
          stroke-width="1.5"
        />
        <circle
          cx={cx}
          cy={cy}
          r={r * 0.78}
          fill="var(--ink)"
          stroke="var(--surface)"
          stroke-width="1"
        />
      </g>
    );
  }
  // Near-linear default circle
  return (
    <circle
      cx={cx}
      cy={cy}
      r={isFocused ? 5.2 : 3.4}
      fill="var(--lapis)"
      fill-opacity={isFocused ? 1 : 0.74}
      stroke="var(--surface)"
      stroke-width={isFocused ? 1.6 : 0.75}
    />
  );
}

interface CalloutSpec {
  runId: string;
  label: string;
  dx: number;
  dy: number;
  anchor: "start" | "end";
}

const FLAGSHIP_CALLOUTS: readonly CalloutSpec[] = [
  { runId: "astra-castle-n3-02", label: "Peak 189.3× (Astra N=3)", dx: -12, dy: 4, anchor: "end" },
  { runId: "astra-castle-n20-02", label: "Ep. 1 · 77.1× (Astra N=20)", dx: -12, dy: 4, anchor: "end" },
  { runId: "neon-solo-01-b", label: "Sole reversal (D139)", dx: 12, dy: 3, anchor: "start" },
];

export function RegimeScatterSvg({
  runs = CORPUS_RUN_SNAPSHOT,
  initialRegime = "all",
  theme,
  expanded = false,
  onToggleExpand,
  onOpenRun,
  className,
}: RegimeScatterSvgProps) {
  const [regimeFilter, setRegimeFilter] = useState<RegimeFilterKey>(initialRegime);
  const [activePoint, setActivePoint] = useState<{
    point: RegimeScatterPoint;
    x: number;
    y: number;
  } | null>(null);

  const isDark = detectDarkTheme(theme);
  const dataset = useMemo(() => buildRegimeScatterDataset(runs), [runs]);

  const W = 720;
  const H = 350;
  const padL = 56;
  const padR = 24;
  const padT = 22;
  const padB = 42;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  // Fixed clean log domains covering all 179 continuations (848..13.78M and 1.09×..189.3×)
  const minLogX = 2.75; // ~560
  const maxLogX = 7.35; // ~22.4M
  const minLogY = 0; // 1×
  const maxLogY = 2.4; // ~251×

  const xOfScore = (score: number) => {
    const lx = Math.log10(Math.max(10 ** minLogX, score));
    const t = (lx - minLogX) / (maxLogX - minLogX);
    return padL + Math.max(0, Math.min(1, t)) * plotW;
  };
  const yOfMult = (mult: number) => {
    const ly = Math.log10(Math.max(1, mult));
    const t = (ly - minLogY) / (maxLogY - minLogY);
    return padT + (1 - Math.max(0, Math.min(1, t))) * plotH;
  };

  const xDecades = [3, 4, 5, 6, 7];
  const yTicks = [1, 2, 5, 10, 25, 50, 100, 200];

  const pointById = useMemo(
    () => new Map(dataset.points.map((p) => [p.runId, p])),
    [dataset.points],
  );

  const visibleCount =
    regimeFilter === "all" ? dataset.counts.total : dataset.counts[regimeFilter];

  const svgAriaLabel = `Act II autonomous continuation regime map plotting City wealth on Day 100 against Growth after the AI was switched off across ${dataset.counts.total} continuations: ${dataset.counts.accelerating} accelerating, ${dataset.counts.linear} steady growth, ${dataset.counts.decelerating} decelerating, ${dataset.counts.stalled} stalled, and ${dataset.counts.reversal} went backwards. Select any point to open its city.`;

  const tooltipLeftPct = activePoint ? Math.min(72, Math.max(4, (activePoint.x / W) * 100)) : 50;
  const tooltipAlignRight = activePoint ? activePoint.x > W * 0.6 : false;

  return (
    <figure
      class={"rf-card rf-regime" + (className ? ` ${className}` : "")}
      data-figure="regime-scatter"
      data-total-continuations={dataset.counts.total}
    >
      <header class="rf-head">
        <div class="rf-head-copy">
          <div class="rf-kicker">
            <span class="rf-fig-num rf-fig-num--act2">Act II · Days 100 → 400</span>
            <span class="rf-sep-dot" aria-hidden="true">·</span>
            <span class="rf-pop-badge">
              n={dataset.counts.total} continuations · 0 LLM calls
            </span>
          </div>
          <h3 class="rf-title">Which cities accelerate, coast, or stall?</h3>
          <p class="rf-subtitle">
            Day 100 wealth versus growth after the AI was switched off across every verified continuation. Filter by outcome or click any dot to open the world.{" "}
            <span class="rf-log-note" tabIndex={0}>
              Why 10x steps?
              <span class="rf-log-note-tip" role="tooltip">
                Scores run from thousands to millions. On a normal scale, the small cities would vanish.
              </span>
            </span>
          </p>
        </div>

        <div class="rf-act2-summary" aria-label="Regime totals">
          <span class="rf-act2-chip">
            Showing <strong>{visibleCount}</strong> of {dataset.counts.total}
          </span>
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

      {/* Interactive Regime Filter Strip */}
      <div class="rf-regime-filters" role="tablist" aria-label="Filter Act II continuations by regime">
        <button
          type="button"
          role="tab"
          aria-selected={regimeFilter === "all"}
          class={"rf-regime-tab" + (regimeFilter === "all" ? " is-active" : "")}
          data-testid="regime-filter-all"
          onClick={() => {
            setRegimeFilter("all");
            setActivePoint(null);
          }}
        >
          <span>All regimes</span>
          <span class="rf-tab-count">{dataset.counts.total}</span>
        </button>

        {REGIME_META_ORDER.map((meta) => {
          const count = dataset.counts[meta.key];
          const isSelected = regimeFilter === meta.key;
          return (
            <button
              key={meta.key}
              type="button"
              role="tab"
              aria-selected={isSelected}
              class={"rf-regime-tab" + (isSelected ? " is-active" : "")}
              data-testid={`regime-filter-${meta.key}`}
              onClick={() => {
                setRegimeFilter((cur) => (cur === meta.key ? "all" : meta.key));
                setActivePoint(null);
              }}
            >
              <span class={`rf-reg-swatch ${meta.swatchClass}`} aria-hidden="true" />
              <span>{meta.label}</span>
              <span class="rf-tab-count">{count}</span>
            </button>
          );
        })}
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

          {/* Horizontal multiplier log ticks */}
          {yTicks.map((m) => {
            const y = yOfMult(m);
            const isMajor = m === 1 || m === 10 || m === 100;
            return (
              <g key={`ym-${m}`}>
                <line
                  x1={padL}
                  y1={y}
                  x2={padL + plotW}
                  y2={y}
                  class={isMajor ? "rf-grid rf-grid--major" : "rf-grid"}
                />
                <text x={padL - 8} y={y + 3.5} text-anchor="end" class="rf-tick">
                  {m}×
                </text>
              </g>
            );
          })}

          {/* Vertical Day 100 score decades */}
          {xDecades.map((p) => {
            const x = xOfScore(10 ** p);
            return (
              <g key={`xd-${p}`}>
                <line x1={x} y1={padT} x2={x} y2={padT + plotH} class="rf-grid rf-grid--v" />
                <line x1={x} y1={padT + plotH} x2={x} y2={padT + plotH + 4} class="rf-axis-tick" />
                <text x={x} y={padT + plotH + 17} text-anchor="middle" class="rf-tick">
                  {fmtStat(10 ** p)}
                </text>
              </g>
            );
          })}

          {/* Axis labels */}
          <text x={padL + plotW / 2} y={H - 6} text-anchor="middle" class="rf-axis-label">
            City wealth on Day 100 · each gridline is 10x more
          </text>
          <text
            x={14}
            y={padT + plotH / 2}
            text-anchor="middle"
            transform={`rotate(-90 14 ${(padT + plotH / 2).toFixed(1)})`}
            class="rf-axis-label"
          >
            Growth after the AI was switched off
          </text>

          {/* All 179 continuation points */}
          {dataset.points.map((pt) => {
            const cx = xOfScore(pt.d100Score);
            const cy = yOfMult(pt.multiple);
            const matchesFilter = regimeFilter === "all" || pt.regime === regimeFilter;
            const isFocused = activePoint?.point.runId === pt.runId;
            const regimeLabel = REGIME_META_MAP[pt.regime].label;
            const dayNote = pt.lastDay < 400 ? `halted Day ${pt.lastDay}` : "Day 400";
            const aria = `${pt.runId} (${pt.modelKey}, N=${pt.agents}): ${regimeLabel}, Day 100 ${fmtStat(pt.d100Score)}, ${fmtMult(pt.multiple)} (${dayNote}). Open city.`;

            const activate = () => setActivePoint({ point: pt, x: cx, y: cy });
            const open = () => onOpenRun(pt.runId);

            return (
              <g
                key={pt.runId}
                class={"rf-pt" + (matchesFilter ? "" : " is-ghost")}
                opacity={matchesFilter ? 1 : 0.13}
                role="button"
                tabIndex={matchesFilter ? 0 : -1}
                aria-label={aria}
                data-testid="regime-point"
                data-run-id={pt.runId}
                data-regime={pt.regime}
                data-model={pt.modelKey}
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
                {renderRegimeGlyph(pt.regime, cx, cy, isFocused)}
              </g>
            );
          })}

          {/* Crisp flagship callout hairlines */}
          {FLAGSHIP_CALLOUTS.map((co) => {
            const pt = pointById.get(co.runId);
            if (!pt) return null;
            if (regimeFilter !== "all" && pt.regime !== regimeFilter) return null;
            const cx = xOfScore(pt.d100Score);
            const cy = yOfMult(pt.multiple);
            const lx = cx + co.dx;
            const ly = cy + co.dy;
            return (
              <g key={`co-${co.runId}`} class="rf-callout" pointer-events="none">
                <line
                  x1={cx + (co.dx < 0 ? -6 : 6)}
                  y1={cy}
                  x2={lx + (co.dx < 0 ? 3 : -3)}
                  y2={ly - 2}
                  class="rf-callout-line"
                />
                <text x={lx} y={ly} text-anchor={co.anchor} class="rf-callout-text">
                  {co.label}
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
            data-testid="regime-tooltip"
            style={{
              left: tooltipAlignRight ? undefined : `${tooltipLeftPct.toFixed(1)}%`,
              right: tooltipAlignRight ? `${Math.max(3, 100 - tooltipLeftPct).toFixed(1)}%` : undefined,
            }}
          >
            <div class="rf-tooltip-head">
              <LabIcon labId={activePoint.point.labId} size={13} isDark={isDark} />
              <span class="rf-tooltip-title">{activePoint.point.runId}</span>
              <span class={`rf-regime-stamp rf-regime-stamp--${activePoint.point.regime}`}>
                {REGIME_META_MAP[activePoint.point.regime].label}
              </span>
            </div>
            <dl class="rf-tooltip-grid">
              <div>
                <dt>Model · team</dt>
                <dd>{activePoint.point.shortName} · N={activePoint.point.agents}</dd>
              </div>
              <div>
                <dt>Day 100 score</dt>
                <dd>{fmtStat(activePoint.point.d100Score)}</dd>
              </div>
              <div>
                <dt>Day {activePoint.point.lastDay} score</dt>
                <dd>{fmtStat(activePoint.point.lastScore)}</dd>
              </div>
              <div>
                <dt>Act II multiple</dt>
                <dd class="rf-tooltip-act2">{fmtMult(activePoint.point.multiple)}</dd>
              </div>
            </dl>
            <div class="rf-tooltip-hint">Click dot to open city</div>
          </div>
        )}
      </div>

      <figcaption class="rf-caption">
        <span>
          Act II runs Days 101 to 400 with zero model calls; stalled (n={dataset.counts.stalled}) and reversal (n={dataset.counts.reversal}) cities halt early after 10 days below 0.1%/day. City layout stays frozen as built on Day 100.
        </span>
      </figcaption>
    </figure>
  );
}
