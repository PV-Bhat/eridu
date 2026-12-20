/**
 * Project ERiDU — Interactive Continuous Swarm Wake Curves Explorer
 * (`research/wake-curves/wake-curves-chart.tsx`)
 *
 * Dawn-themed continuous SVG line chart plotting real daily `% of swarm awake`
 * (Days 1..100) extracted from `Eridu-e11/runs/<run>/run.sqlite` across 7 contrasting
 * frontier and small models:
 *   - Archival Parchment (#f5efe3 / #faf6ee) & Nocturnal Folio (#121826 / #182033)
 *   - Dawn Orange (#f08a45) active underlines & setup tint, Lapis (#24476e / #7ea6cf)
 *     crosshair/focus, Kiln Vermilion (#994226 / #d47652) strictly for the Day 100
 *     "Minds go quiet" Act II shutdown cliff
 *   - Hover & keyboard crosshair scrubbing exact day percentages across all visible models
 *   - N-group filter tabs (`All N`, `N=3`, `N=10`, `N=20`) + `Smoothed (5d)` / `Raw daily`
 *   - Click-to-highlight model legend + grounded summary stats (`meanWakePct`, `zeroWakeDays`,
 *     `final10DayWakePct`)
 */

import { useMemo, useState } from "preact/hooks";
import { LabIcon } from "../../ui/lab-brand";
import {
  WAKE_DAYS,
  WAKE_N_GROUPS,
  getWakeCurvesForGroup,
  getWakeDayReadout,
  resolveWakeStrokeColor,
  type WakeCurveSeries,
  type WakeModelId,
  type WakeNGroup,
  type WakeSmoothingMode,
} from "./wake-curves-model";
import "./wake-curves-chart.css";

export interface WakeCurvesChartProps {
  /** Initial swarm-size filter group (defaults to `"all"`). */
  initialNGroup?: WakeNGroup;
  /** Initial smoothing mode (defaults to `"smoothed"`, 5-day Gaussian kernel). */
  initialSmoothing?: WakeSmoothingMode;
  /** Optional model pinned on initial render. */
  initialHighlightedModel?: WakeModelId | null;
  /** Optional theme override; auto-detects `[data-theme="dark"]` when omitted. */
  theme?: "light" | "dark";
  /** Optional "every number is a door" callback to open a representative city at a given day. */
  onOpenRun?: (runId: string, day?: number) => void;
  className?: string;
}

function detectDarkTheme(propTheme?: "light" | "dark"): boolean {
  if (propTheme === "dark") return true;
  if (propTheme === "light") return false;
  if (typeof document === "undefined") return false;
  const themed = document.querySelector("[data-theme]");
  return themed?.getAttribute("data-theme") === "dark";
}

function fmtPct(v: number): string {
  if (!Number.isFinite(v)) return "0.0%";
  return `${v.toFixed(1)}%`;
}

interface EndLabelItem {
  readonly modelId: WakeModelId;
  readonly shortName: string;
  readonly rawY: number;
  y: number;
  readonly color: string;
}

function resolveEndLabelCollisions(
  items: readonly EndLabelItem[],
  minY: number,
  maxY: number,
  minGap = 13,
): EndLabelItem[] {
  const sorted = items.map((it) => ({ ...it })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]!;
    const cur = sorted[i]!;
    if (cur.y - prev.y < minGap) {
      cur.y = prev.y + minGap;
    }
  }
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

function LineSwatch({ color, dashArray }: { color: string; dashArray: string }) {
  return (
    <svg
      width="16"
      height="8"
      viewBox="0 0 16 8"
      class="wc-legend-swatch"
      aria-hidden="true"
    >
      <line
        x1="0"
        y1="4"
        x2="16"
        y2="4"
        stroke={color}
        stroke-width="2.2"
        stroke-dasharray={dashArray || undefined}
        stroke-linecap="round"
      />
    </svg>
  );
}

const DAY_INDICES: readonly number[] = Array.from({ length: WAKE_DAYS }, (_, idx) => idx + 1);
const Y_TICKS: readonly number[] = [0, 25, 50, 75, 100];
const X_TICKS: readonly number[] = [1, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];

export function WakeCurvesChart({
  initialNGroup = "all",
  initialSmoothing = "smoothed",
  initialHighlightedModel = null,
  theme,
  onOpenRun,
  className,
}: WakeCurvesChartProps) {
  const [nGroup, setNGroup] = useState<WakeNGroup>(initialNGroup);
  const [smoothing, setSmoothing] = useState<WakeSmoothingMode>(initialSmoothing);
  const [pinnedModel, setPinnedModel] = useState<WakeModelId | null>(initialHighlightedModel);
  const [hoveredModel, setHoveredModel] = useState<WakeModelId | null>(null);
  const [scrubDay, setScrubDay] = useState<number | null>(null);

  const isDark = detectDarkTheme(theme);

  const groupView = useMemo(
    () => getWakeCurvesForGroup(nGroup, smoothing),
    [nGroup, smoothing],
  );

  // Clear pinned model automatically if switching to an N-group where that model has n=0
  const effectivePinned = useMemo(() => {
    if (!pinnedModel) return null;
    return groupView.series.some((s) => s.model.id === pinnedModel) ? pinnedModel : null;
  }, [groupView.series, pinnedModel]);

  const activeModel = hoveredModel ?? effectivePinned;

  const pinnedSeries: WakeCurveSeries | null = useMemo(() => {
    if (!effectivePinned) return null;
    return groupView.series.find((s) => s.model.id === effectivePinned) ?? null;
  }, [groupView.series, effectivePinned]);

  // SVG layout geometry (Day 1..100 + Act II Cliff Zone + Right Direct Labels)
  const W = 760;
  const H = 356;
  const padL = 52;
  const padT = 28;
  const padB = 44;
  const plotW = 540;
  const cliffW = 56;
  const plotH = H - padT - padB;
  const x100 = padL + plotW;
  const xAct2End = x100 + cliffW;
  const y0 = padT + plotH;

  const xOfDay = (day: number) =>
    padL + ((Math.max(1, Math.min(WAKE_DAYS, day)) - 1) / (WAKE_DAYS - 1)) * plotW;
  const yOfPct = (pct: number) =>
    padT + (1 - Math.max(0, Math.min(100, pct)) / 100) * plotH;

  const sliceStep = plotW / (WAKE_DAYS - 1);

  const styledSeries = useMemo(
    () =>
      groupView.series.map((series) => {
        const strokeHex = resolveWakeStrokeColor(series.model, isDark);
        const pathD = series.activeDailyWakePct
          .map((pct, i) => `${i === 0 ? "M" : "L"}${xOfDay(i + 1).toFixed(1)},${yOfPct(pct).toFixed(1)}`)
          .join(" ");
        const rawPathD = series.rawDailyWakePct
          .map((pct, i) => `${i === 0 ? "M" : "L"}${xOfDay(i + 1).toFixed(1)},${yOfPct(pct).toFixed(1)}`)
          .join(" ");
        return { series, strokeHex, pathD, rawPathD };
      }),
    [groupView.series, isDark],
  );

  const endLabels = useMemo(() => {
    const raw: EndLabelItem[] = styledSeries.map(({ series, strokeHex }) => {
      const endPct = series.activeDailyWakePct[WAKE_DAYS - 1] ?? 0;
      const y = yOfPct(endPct);
      return {
        modelId: series.model.id,
        shortName: series.model.modelShort,
        rawY: y,
        y,
        color: strokeHex,
      };
    });
    return resolveEndLabelCollisions(raw, padT + 10, y0 - 8, 13.5);
  }, [styledSeries]);

  const readout = useMemo(
    () => (scrubDay !== null ? getWakeDayReadout(groupView.series, scrubDay, smoothing, isDark) : null),
    [groupView.series, scrubDay, smoothing, isDark],
  );

  const togglePin = (modelId: WakeModelId) => {
    setPinnedModel((cur) => (cur === modelId ? null : modelId));
  };

  const handleStageKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      setScrubDay((cur) => (cur === null ? 1 : Math.min(WAKE_DAYS, cur + step)));
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      setScrubDay((cur) => (cur === null ? WAKE_DAYS : Math.max(1, cur - step)));
    } else if (e.key === "Home") {
      e.preventDefault();
      setScrubDay(1);
    } else if (e.key === "End") {
      e.preventDefault();
      setScrubDay(WAKE_DAYS);
    } else if (e.key === "Escape") {
      setScrubDay(null);
    }
  };

  const scrubX = scrubDay !== null ? xOfDay(scrubDay) : null;
  const tooltipAlignRight = scrubX !== null ? scrubX > W * 0.52 : false;
  const tooltipLeftPct = scrubX !== null ? Math.min(64, Math.max(6, ((scrubX + 14) / W) * 100)) : 50;
  const tooltipRightPct = scrubX !== null ? Math.min(64, Math.max(6, ((W - scrubX + 14) / W) * 100)) : 50;

  const hasInsomniaSeries =
    nGroup === "n10" && groupView.series.some((s) => s.model.id === "gpt-6.3-astra");
  const showEp1Day45Callout =
    nGroup === "n20" && (activeModel === null || activeModel === "gpt-6.2-astra");

  const svgAriaLabel = `Interactive continuous swarm wake curves across Days 1 to 100 (${groupView.groupMeta.label}, ${
    smoothing === "smoothed" ? "5-day Gaussian smoothed" : "raw daily percentages"
  }) for ${groupView.series.length} models (n=${groupView.totalRuns} complete 100-day runs). Includes the Day 100 Act II shutdown cliff where minds go quiet at 0% awake. Hover or use Left and Right arrow keys to inspect exact daily percentages.`;

  return (
    <figure
      class={"wc-card" + (className ? ` ${className}` : "")}
      data-figure="wake-curves"
      data-wc-theme={isDark ? "dark" : "light"}
      data-n-group={nGroup}
      data-smoothing={smoothing}
      data-model-count={groupView.series.length}
      data-run-count={groupView.totalRuns}
    >
      <header class="wc-head">
        <div class="wc-head-copy">
          <div class="wc-kicker">
            <span class="wc-fig-num">Wake curves</span>
            <span class="wc-sep-dot" aria-hidden="true">·</span>
            <span>
              {groupView.series.length} models · n={groupView.totalRuns} runs · {groupView.groupMeta.label} · Days 1–100
            </span>
          </div>
          <h3 class="wc-title">How often do swarm agents stay awake?</h3>
          <p class="wc-subtitle">
            Daily % of swarm waking across Days 1 to 100 extracted directly from run.sqlite logs. Most models write rules early and sleep through mid-run until Day 100, when the minds go quiet.
          </p>
        </div>

        <div class="wc-controls">
          <div class="wc-segmented" role="tablist" aria-label="Filter by swarm size N">
            {WAKE_N_GROUPS.map((grp) => (
              <button
                key={grp.id}
                type="button"
                role="tab"
                class={"wc-seg-btn" + (nGroup === grp.id ? " is-active" : "")}
                aria-selected={nGroup === grp.id}
                data-testid={`wake-ngroup-${grp.id}`}
                title={grp.description}
                onClick={() => {
                  setNGroup(grp.id);
                  setScrubDay(null);
                }}
              >
                {grp.label}
              </button>
            ))}
          </div>

          <div class="wc-segmented" role="group" aria-label="Curve smoothing mode">
            <button
              type="button"
              class={"wc-seg-btn" + (smoothing === "smoothed" ? " is-active" : "")}
              aria-pressed={smoothing === "smoothed"}
              data-testid="wake-mode-smoothed"
              onClick={() => setSmoothing("smoothed")}
            >
              Smoothed (5d)
            </button>
            <button
              type="button"
              class={"wc-seg-btn" + (smoothing === "raw" ? " is-active" : "")}
              aria-pressed={smoothing === "raw"}
              data-testid="wake-mode-raw"
              onClick={() => setSmoothing("raw")}
            >
              Raw daily
            </button>
          </div>
        </div>
      </header>

      <div class="wc-stage" onMouseLeave={() => setScrubDay(null)}>
        <div
          class="wc-stage-kbd"
          tabIndex={0}
          role="application"
          aria-label="Wake curves day scrubber. Press Left or Right arrow keys to step across Days 1 to 100."
          onKeyDown={handleStageKeyDown}
        >
          <svg
            class="wc-svg"
            viewBox={`0 0 ${W} ${H}`}
            role="img"
            aria-label={svgAriaLabel}
          >
            {/* Main Act I plot background (Days 1..100) */}
            <rect
              x={padL}
              y={padT}
              width={plotW}
              height={plotH}
              class="wc-plot-bg"
            />

            {/* Phase highlight bands: Setup (Days 1..10) & Final sprint (Days 91..100) */}
            <rect
              x={xOfDay(1)}
              y={padT}
              width={xOfDay(10) - xOfDay(1)}
              height={plotH}
              class="wc-band-setup"
            />
            <rect
              x={xOfDay(91)}
              y={padT}
              width={xOfDay(100) - xOfDay(91)}
              height={plotH}
              class="wc-band-sprint"
            />

            {/* Act II post-shutdown cliff zone (Kiln Vermilion strictly for Act II) */}
            <rect
              x={x100}
              y={padT}
              width={cliffW}
              height={plotH}
              class="wc-band-act2"
            />

            {/* Subtle phase labels along baseline */}
            <text
              x={(xOfDay(1) + xOfDay(10)) / 2}
              y={y0 - 7}
              text-anchor="middle"
              class="wc-phase-tag wc-phase-tag--setup"
            >
              Setup
            </text>
            <text
              x={(xOfDay(91) + xOfDay(100)) / 2}
              y={y0 - 7}
              text-anchor="middle"
              class="wc-phase-tag wc-phase-tag--sprint"
            >
              Sprint
            </text>

            {/* Horizontal Y-axis gridlines (0%..100%) */}
            {Y_TICKS.map((pct) => {
              const y = yOfPct(pct);
              return (
                <g key={`y-${pct}`}>
                  <line x1={padL} y1={y} x2={xAct2End} y2={y} class="wc-grid" />
                  <text x={padL - 8} y={y + 3.5} text-anchor="end" class="wc-tick">
                    {pct}%
                  </text>
                </g>
              );
            })}

            {/* Vertical day ticks (Days 1..100) */}
            {X_TICKS.map((d) => {
              const x = xOfDay(d);
              const isMajorGuide = d > 1 && d < 100 && d % 20 === 0;
              return (
                <g key={`x-${d}`}>
                  {isMajorGuide && (
                    <line x1={x} y1={padT} x2={x} y2={y0} class="wc-grid wc-grid--v" />
                  )}
                  <line x1={x} y1={y0} x2={x} y2={y0 + 4} class="wc-axis-tick" />
                  <text
                    x={x}
                    y={y0 + 17}
                    text-anchor="middle"
                    class={"wc-tick" + (d === 100 ? " wc-tick--d100" : "")}
                  >
                    {d}
                  </text>
                </g>
              );
            })}

            {/* Axis captions */}
            <text
              x={padL + plotW / 2}
              y={H - 7}
              text-anchor="middle"
              class="wc-axis-label"
            >
              Simulation day (Act I · Days 1–100)
            </text>
            <text
              x={14}
              y={padT + plotH / 2}
              text-anchor="middle"
              transform={`rotate(-90 14 ${(padT + plotH / 2).toFixed(1)})`}
              class="wc-axis-label"
            >
              % of swarm awake
            </text>

            {/* Day 100 Kiln Vermilion "Minds go quiet" shutdown cliff & Act II 0% horizon */}
            <g data-testid="wake-act2-cliff">
              <line
                x1={x100}
                y1={padT - 6}
                x2={x100}
                y2={y0}
                class="wc-cliff-line"
              />
              {/* Vertical drop indicator into 0% Act II */}
              <line
                x1={x100 + 8}
                y1={padT + 38}
                x2={x100 + 8}
                y2={y0 - 4}
                class="wc-cliff-drop"
              />
              <polygon
                points={`${(x100 + 8).toFixed(1)},${(y0 - 1).toFixed(1)} ${(x100 + 5).toFixed(1)},${(y0 - 7).toFixed(1)} ${(x100 + 11).toFixed(1)},${(y0 - 7).toFixed(1)}`}
                fill="var(--vermilion, #994226)"
              />
              {/* Flat 0% awake line across Act II */}
              <line
                x1={x100}
                y1={y0}
                x2={xAct2End}
                y2={y0}
                class="wc-cliff-floor"
              />
              <text
                x={x100 + 4}
                y={padT - 10}
                text-anchor="start"
                class="wc-cliff-title"
              >
                Minds go quiet
              </text>
              <text
                x={x100 + cliffW / 2 + 2}
                y={y0 - 20}
                text-anchor="middle"
                class="wc-cliff-sub"
              >
                Act II
              </text>
              <text
                x={x100 + cliffW / 2 + 2}
                y={y0 - 9}
                text-anchor="middle"
                class="wc-cliff-sub"
              >
                0% awake
              </text>
              <text
                x={x100 + cliffW / 2 + 2}
                y={y0 + 17}
                text-anchor="middle"
                class="wc-cliff-sub"
              >
                101–400
              </text>
            </g>

            {/* Continuous Model Curves */}
            {styledSeries.map(({ series, strokeHex, pathD, rawPathD }) => {
              const isDimmed = activeModel !== null && activeModel !== series.model.id;
              const isHighlighted = activeModel === series.model.id;
              const isPinnedThis = effectivePinned === series.model.id;

              return (
                <g
                  key={`series-${series.model.id}`}
                  class="wc-series-group"
                  data-testid="wake-series-path"
                  data-model-id={series.model.id}
                  opacity={isDimmed ? 0.16 : 1}
                >
                  {/* When smoothed & pinned, draw quiet raw daily silhouette behind the smoothed curve */}
                  {smoothing === "smoothed" && isPinnedThis && (
                    <path
                      d={rawPathD}
                      fill="none"
                      stroke={strokeHex}
                      stroke-width="1"
                      stroke-opacity="0.26"
                      stroke-linejoin="round"
                    />
                  )}
                  <path
                    d={pathD}
                    fill="none"
                    stroke={strokeHex}
                    stroke-width={isHighlighted ? 3 : 2.15}
                    stroke-dasharray={series.model.dashArray || undefined}
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </g>
              );
            })}

            {/* Context-specific grounded research callouts */}
            {hasInsomniaSeries && (activeModel === null || activeModel === "gpt-6.3-astra") && (
              <g data-testid="wake-insomnia-callout" pointer-events="none">
                <rect
                  x={xOfDay(38)}
                  y={yOfPct(94) - 10}
                  width={186}
                  height={18}
                  rx="2"
                  class="wc-note-box"
                />
                <text
                  x={xOfDay(38) + 93}
                  y={yOfPct(94) + 2}
                  text-anchor="middle"
                  class="wc-note-text"
                >
                  100% insomnia · 0 / 1,000 sleeps
                </text>
              </g>
            )}

            {showEp1Day45Callout && (
              <g data-testid="wake-ep1-d45-callout" pointer-events="none">
                <line
                  x1={xOfDay(45)}
                  y1={yOfPct(17.5)}
                  x2={xOfDay(45)}
                  y2={yOfPct(8)}
                  stroke="var(--dawn-ink, #b4541c)"
                  stroke-width="1"
                  stroke-dasharray="2 2"
                />
                <text
                  x={xOfDay(45) + 4}
                  y={yOfPct(6.5)}
                  text-anchor="start"
                  class="wc-phase-tag wc-phase-tag--setup"
                >
                  D45: Ep. 1 seed 02 = 0/20 awake
                </text>
              </g>
            )}

            {/* Direct Right-Edge Model Labels (collision-resolved, placed right of Act II cliff) */}
            {endLabels.map((lbl) => {
              const isDimmed = activeModel !== null && activeModel !== lbl.modelId;
              return (
                <g
                  key={`end-${lbl.modelId}`}
                  opacity={isDimmed ? 0.2 : 1}
                  onMouseEnter={() => setHoveredModel(lbl.modelId)}
                  onMouseLeave={() => setHoveredModel(null)}
                  onClick={() => togglePin(lbl.modelId)}
                >
                  <line
                    x1={x100 + 1}
                    y1={lbl.rawY}
                    x2={xAct2End + 5}
                    y2={lbl.y}
                    stroke={lbl.color}
                    class="wc-end-leader"
                  />
                  <text
                    x={xAct2End + 8}
                    y={lbl.y + 3}
                    class="wc-end-label"
                    fill={lbl.color}
                  >
                    {lbl.shortName}
                  </text>
                </g>
              );
            })}

            {/* Active Scrub Crosshair & Per-Model Dots */}
            {scrubDay !== null && scrubX !== null && (
              <g data-testid="wake-crosshair" pointer-events="none">
                <line
                  x1={scrubX}
                  y1={padT}
                  x2={scrubX}
                  y2={y0}
                  class={
                    "wc-crosshair-line" +
                    (scrubDay === WAKE_DAYS ? " wc-crosshair-line--d100" : "")
                  }
                />
                <rect
                  x={Math.max(padL, Math.min(x100 - 46, scrubX - 23))}
                  y={padT - 19}
                  width={46}
                  height={15}
                  rx="2"
                  class="wc-crosshair-badge-bg"
                />
                <text
                  x={Math.max(padL + 23, Math.min(x100 - 23, scrubX))}
                  y={padT - 8.5}
                  text-anchor="middle"
                  class="wc-crosshair-badge-text"
                >
                  Day {scrubDay}
                </text>

                {styledSeries.map(({ series, strokeHex }) => {
                  const pct = series.activeDailyWakePct[scrubDay - 1] ?? 0;
                  const cy = yOfPct(pct);
                  const isDimmed = activeModel !== null && activeModel !== series.model.id;
                  return (
                    <circle
                      key={`dot-${series.model.id}`}
                      cx={scrubX}
                      cy={cy}
                      r={isDimmed ? 3 : 4.2}
                      fill={strokeHex}
                      stroke="var(--surface, #faf6ee)"
                      stroke-width="1.6"
                      opacity={isDimmed ? 0.25 : 1}
                    />
                  );
                })}
              </g>
            )}

            {/* 100 Transparent Day Hit Slices (exact Day 1..100 scrubbing on hover & click) */}
            <g class="wc-hit-layer" aria-hidden="true">
              {DAY_INDICES.map((d) => {
                const cx = xOfDay(d);
                const left = d === 1 ? padL : cx - sliceStep / 2;
                const width = d === 1 || d === WAKE_DAYS ? sliceStep / 2 + 2 : sliceStep;
                return (
                  <rect
                    key={`hit-${d}`}
                    x={left}
                    y={padT}
                    width={width}
                    height={plotH}
                    class="wc-day-slice"
                    data-testid="wake-day-slice"
                    data-day={d}
                    onMouseEnter={() => setScrubDay(d)}
                    onClick={() => setScrubDay(d)}
                  />
                );
              })}
            </g>
          </svg>

          {/* Archival Folio Hover Crosshair Readout Tooltip */}
          {readout && (
            <div
              class="wc-tooltip"
              role="status"
              aria-live="polite"
              data-testid="wake-tooltip"
              data-day={readout.day}
              style={{
                left: tooltipAlignRight ? undefined : `${tooltipLeftPct.toFixed(1)}%`,
                right: tooltipAlignRight ? `${tooltipRightPct.toFixed(1)}%` : undefined,
              }}
            >
              <div class="wc-tooltip-head">
                <span
                  class={
                    "wc-tooltip-day" +
                    (readout.day === WAKE_DAYS ? " wc-tooltip-day--d100" : "")
                  }
                >
                  Day {readout.day}
                </span>
                <span class="wc-tooltip-phase">{readout.phaseLabel}</span>
              </div>
              <ul class="wc-tooltip-list">
                {readout.rows.map((row) => {
                  const isDim = activeModel !== null && activeModel !== row.modelId;
                  const showRawNote =
                    smoothing === "smoothed" && Math.abs(row.rawPct - row.smoothedPct) >= 0.5;
                  return (
                    <li
                      key={row.modelId}
                      class={"wc-tooltip-row" + (isDim ? " is-dim" : "")}
                      data-testid="wake-tooltip-row"
                      data-model-id={row.modelId}
                    >
                      <LineSwatch color={row.strokeHex} dashArray={row.dashArray} />
                      <span class="wc-tooltip-name">
                        {row.modelShort}
                        {row.framing === "contrib" ? " (coop)" : ""}
                      </span>
                      <span class="wc-tooltip-val">{fmtPct(row.displayPct)}</span>
                      {showRawNote && (
                        <span class="wc-tooltip-raw">raw {fmtPct(row.rawPct)}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
              <div class="wc-tooltip-foot">
                {readout.day === WAKE_DAYS
                  ? "After Day 100: Act II begins with 0 model calls (0.0% awake)."
                  : `${smoothing === "smoothed" ? "5-day Gaussian" : "Raw daily"} · ←/→ keys scrub days`}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Interactive Click-to-Highlight Model Legend */}
      <div class="wc-legend" role="group" aria-label="Click a model to highlight its wake curve">
        {styledSeries.map(({ series, strokeHex }) => {
          const isPinned = effectivePinned === series.model.id;
          const isDim = activeModel !== null && activeModel !== series.model.id;
          return (
            <button
              key={series.model.id}
              type="button"
              class={
                "wc-legend-btn" +
                (isPinned ? " is-pinned" : "") +
                (isDim ? " is-dim" : "")
              }
              aria-pressed={isPinned}
              data-testid="wake-legend-item"
              data-model-id={series.model.id}
              onMouseEnter={() => setHoveredModel(series.model.id)}
              onMouseLeave={() => setHoveredModel(null)}
              onClick={() => togglePin(series.model.id)}
            >
              <LineSwatch color={strokeHex} dashArray={series.model.dashArray} />
              <LabIcon labId={series.model.labId} size={12} isDark={isDark} />
              <span class="wc-legend-name">{series.model.modelName}</span>
              {series.model.framing === "contrib" && (
                <span class="wc-framing-tag" title="Cooperative prompting framing">
                  coop
                </span>
              )}
              <span class="wc-legend-mean">{fmtPct(series.stats.meanWakePct)}</span>
              <span class="wc-legend-n">n={series.runCount}</span>
            </button>
          );
        })}

        {groupView.unavailableModels.length > 0 && (
          <span class="wc-unavailable-note" data-testid="wake-unavailable-note">
            No {groupView.groupMeta.label} runs:{" "}
            {groupView.unavailableModels.map((m) => m.modelShort).join(", ")} (n=0)
          </span>
        )}
      </div>

      {/* Focused Model KPI Bar (when pinned) or Full Compact Summary Ledger */}
      {pinnedSeries ? (
        <div data-testid="wake-focused-stats">
          <div class="wc-focus-bar">
            <div class="wc-focus-cell">
              <span class="wc-focus-label">Mean awake (Days 1–100)</span>
              <span class="wc-focus-val">{fmtPct(pinnedSeries.stats.meanWakePct)}</span>
              <span class="wc-focus-sub">
                Setup D1–10: {fmtPct(pinnedSeries.stats.first10DayWakePct)}
              </span>
            </div>
            <div class="wc-focus-cell">
              <span class="wc-focus-label">Zero-wake days</span>
              <span class="wc-focus-val">{pinnedSeries.stats.zeroWakeDays}d</span>
              <span class="wc-focus-sub">
                {pinnedSeries.meanZeroWakeDaysPerRun.toFixed(1)}d avg / run
              </span>
            </div>
            <div class="wc-focus-cell">
              <span class="wc-focus-label">Final 10 days (D91–100)</span>
              <span class="wc-focus-val">{fmtPct(pinnedSeries.stats.final10DayWakePct)}</span>
              <span class="wc-focus-sub">
                Day 100: {fmtPct(pinnedSeries.stats.day100WakePct)}
              </span>
            </div>
            <div class="wc-focus-cell">
              <span class="wc-focus-label">Sample ({groupView.groupMeta.label})</span>
              <span class="wc-focus-val">n={pinnedSeries.runCount}</span>
              <span class="wc-focus-sub">
                N={pinnedSeries.teamSizes.join(", ")} · {pinnedSeries.model.framing === "contrib" ? "coop" : "standard"}
              </span>
            </div>
          </div>
          <div class="wc-focus-note-row">
            <span>{pinnedSeries.model.note}</span>
            {onOpenRun && (
              <button
                type="button"
                class="wc-open-btn"
                data-testid="wake-open-rep-run"
                onClick={() => onOpenRun(pinnedSeries.representativeRunId, scrubDay ?? 100)}
              >
                Open {pinnedSeries.representativeRunId}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div class="wc-ledger-wrap">
          <table class="wc-ledger" aria-label="Summary wake statistics by model">
            <thead>
              <tr>
                <th>Model</th>
                <th class="is-num">Runs</th>
                <th class="is-num">Mean awake</th>
                <th class="is-num">Zero-wake days</th>
                <th class="is-num">Final 10d</th>
                <th class="is-num">Day 100</th>
              </tr>
            </thead>
            <tbody>
              {styledSeries.map(({ series, strokeHex }) => (
                <tr
                  key={`row-${series.model.id}`}
                  class="wc-ledger-row"
                  tabIndex={0}
                  data-testid="wake-summary-row"
                  data-model-id={series.model.id}
                  onClick={() => togglePin(series.model.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      togglePin(series.model.id);
                    }
                  }}
                >
                  <td>
                    <span class="wc-ledger-model">
                      <LineSwatch color={strokeHex} dashArray={series.model.dashArray} />
                      <span>{series.model.modelName}</span>
                      {series.model.framing === "contrib" && (
                        <span class="wc-framing-tag">coop</span>
                      )}
                    </span>
                  </td>
                  <td class="is-num">{series.runCount}</td>
                  <td class="is-num">{fmtPct(series.stats.meanWakePct)}</td>
                  <td class="is-num">
                    {series.stats.zeroWakeDays}d ({series.meanZeroWakeDaysPerRun.toFixed(1)}/run)
                  </td>
                  <td class="is-num">{fmtPct(series.stats.final10DayWakePct)}</td>
                  <td class="is-num">{fmtPct(series.stats.day100WakePct)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <figcaption class="wc-caption">
        Source: Read-only extraction from Open Eridu run.sqlite logs ({groupView.totalRuns} complete 100-day runs in {groupView.groupMeta.label}). GPT-6.3 Astra was evaluated under cooperative framing only; all other curves use standard framing. After Day 100, Act II runs purely on installed policies with 0% agent wakes.
      </figcaption>
    </figure>
  );
}
