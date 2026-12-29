/**
 * Project ERiDU — Interactive Civilization Milestone & Citadel Race Timeline
 * (`research/milestones/citadel-timeline-view.tsx`, v12.3.0)
 *
 * Dawn-themed horizontal swimlane SVG timeline comparing flagship civilizations across:
 *   - Act I (Days 1–100): Citadel L1 / L2 / L3 unlocks & Monument completions from `run.sqlite`
 *   - Day 100 vertical "Minds go quiet" gate (Kiln Vermilion Act II boundary)
 *   - Act II (Days 101–400): Silent score-doubling milestones (2×..128×), stalls, and reversals
 *
 * Every plotted milestone, headline record, and swimlane header is a clickable door
 * invoking `onJumpToMoment(runId, day)` ("every number is a door", Blueprint §0).
 */

import { useMemo, useState } from "preact/hooks";
import { fmtStat, type ModelLabId } from "../../brand";
import { LAB_IDENTITIES, LabIcon, SvgLabGlyph } from "../../ui/lab-brand";
import {
  CITADEL_FLAGSHIP_RUNS,
  buildSwimlaneEvents,
  computeCitadelRaceMetrics,
  computeTimelineX,
  filterCitadelRuns,
  formatAct2RegimeLabel,
  formatMonumentKind,
  getCitadelUnlock,
  getTimelineAxisTicks,
  sortCitadelRuns,
  type CitadelCohortFilter,
  type CitadelRunRecord,
  type CitadelSortKey,
  type SwimlaneMilestoneEvent,
  type TimelineScope,
} from "./citadel-timeline-model";
import "./citadel-timeline-view.css";

export interface CitadelTimelineViewProps {
  /** Verified flagship run records (defaults to `CITADEL_FLAGSHIP_RUNS`, 13 runs from `run.sqlite`). */
  runs?: readonly CitadelRunRecord[];
  /** Initial timeline horizontal span (defaults to `"both"`, split Days 1–100 & 101–400). */
  initialScope?: TimelineScope;
  /** Initial swimlane ordering (defaults to `"curated"`). */
  initialSort?: CitadelSortKey;
  /** Initial frontier lab filter (defaults to `"all"`). */
  initialLab?: ModelLabId | "all";
  /** Initial team-size cohort filter (defaults to `"all"`). */
  initialCohort?: CitadelCohortFilter;
  /** Theme hint for lab emblems (auto-detects `[data-theme="dark"]` when omitted). */
  theme?: "light" | "dark";
  /** Invoked whenever the user clicks or activates any milestone, record, or CTA ("every number is a door"). */
  onJumpToMoment: (runId: string, day: number) => void;
  className?: string;
}

interface ActiveHoverState {
  event: SwimlaneMilestoneEvent;
  run: CitadelRunRecord;
  x: number;
  y: number;
}

const SVG_W = 980;
const PLOT_START_X = 216;
const PLOT_END_X = 876;
const PLOT_W = PLOT_END_X - PLOT_START_X;
const TOP_BAND_H = 44;
const LANE_H = 48;
const BOTTOM_AXIS_H = 30;
const RIGHT_SUMMARY_X = 968;

function detectDarkTheme(propTheme?: "light" | "dark"): boolean {
  if (propTheme === "dark") return true;
  if (propTheme === "light") return false;
  if (typeof document === "undefined") return false;
  const themed = document.querySelector("[data-theme]");
  return themed?.getAttribute("data-theme") === "dark";
}

function defaultEventForRun(run: CitadelRunRecord): SwimlaneMilestoneEvent {
  const events = buildSwimlaneEvents(run);
  return (
    events.find((e) => e.kind === "citadel_l3") ??
    events.find((e) => e.day === run.signatureDay) ??
    events[0]!
  );
}

/** Pick non-overlapping doubling factor labels (always retaining first & highest factor). */
function pickDoublingLabelFactors(
  doublings: readonly { factor: number; day: number }[],
  scope: TimelineScope,
  minGapPx = 22,
): Set<number> {
  const shown = new Set<number>();
  if (doublings.length === 0) return shown;

  const first = doublings[0]!;
  const last = doublings[doublings.length - 1]!;
  shown.add(first.factor);
  shown.add(last.factor);

  const lastX = computeTimelineX(last.day, scope, PLOT_START_X, PLOT_W);
  let prevKeptX = computeTimelineX(first.day, scope, PLOT_START_X, PLOT_W);

  for (let i = 1; i < doublings.length - 1; i++) {
    const cur = doublings[i]!;
    const cx = computeTimelineX(cur.day, scope, PLOT_START_X, PLOT_W);
    if (cx - prevKeptX >= minGapPx && lastX - cx >= minGapPx) {
      shown.add(cur.factor);
      prevKeptX = cx;
    }
  }
  return shown;
}

function renderMilestoneGlyph(
  ev: SwimlaneMilestoneEvent,
  cx: number,
  cy: number,
  isFocused: boolean,
) {
  const ringR = isFocused ? 9.5 : 8;

  if (ev.kind === "citadel_l1") {
    const s = isFocused ? 8.6 : 7.4;
    return (
      <>
        <circle cx={cx} cy={cy} r={ringR} class="ct-glyph-ring" />
        <rect
          x={cx - s / 2}
          y={cy - s / 2}
          width={s}
          height={s}
          rx={1}
          class="ct-citadel-l1"
        />
      </>
    );
  }

  if (ev.kind === "citadel_l2") {
    const s = isFocused ? 9.2 : 8;
    return (
      <>
        <circle cx={cx} cy={cy} r={ringR} class="ct-glyph-ring" />
        <rect
          x={cx - s / 2}
          y={cy - s / 2}
          width={s}
          height={s}
          rx={1}
          class="ct-citadel-l2"
        />
      </>
    );
  }

  if (ev.kind === "citadel_l3") {
    const d = isFocused ? 6.8 : 5.8;
    const pts = `${cx.toFixed(1)},${(cy - d).toFixed(1)} ${(cx + d * 0.92).toFixed(1)},${cy.toFixed(1)} ${cx.toFixed(1)},${(cy + d).toFixed(1)} ${(cx - d * 0.92).toFixed(1)},${cy.toFixed(1)}`;
    return (
      <>
        <circle cx={cx} cy={cy} r={ringR + 0.5} class="ct-glyph-ring" />
        <polygon points={pts} class="ct-citadel-l3" stroke-linejoin="round" />
      </>
    );
  }

  if (ev.kind === "monument") {
    const isMulti = (ev.monumentCluster?.items.length ?? 1) > 1;
    const d = isFocused ? 4.4 : isMulti ? 4 : 3.2;
    const pts = `${cx.toFixed(1)},${(cy - d).toFixed(1)} ${(cx + d).toFixed(1)},${cy.toFixed(1)} ${cx.toFixed(1)},${(cy + d).toFixed(1)} ${(cx - d).toFixed(1)},${cy.toFixed(1)}`;
    return (
      <>
        <line x1={cx} y1={cy + d} x2={cx} y2={cy + 13} class="ct-monument-stem" />
        <circle cx={cx} cy={cy} r={isFocused ? 7.5 : 6.5} class="ct-glyph-ring" />
        <polygon
          points={pts}
          class={isMulti ? "ct-monument-pip--multi" : "ct-monument-pip"}
        />
      </>
    );
  }

  if (ev.kind === "quiet_gate") {
    return (
      <>
        <circle cx={cx} cy={cy} r={ringR - 0.5} class="ct-glyph-ring" />
        <circle cx={cx} cy={cy} r={isFocused ? 4.4 : 3.6} class="ct-gate-node" />
      </>
    );
  }

  if (ev.kind === "doubling") {
    const factor = ev.doublingFactor ?? 2;
    const logStep = Math.max(1, Math.round(Math.log2(factor)));
    const baseR = Math.min(5.2, 2.9 + logStep * 0.34);
    const r = isFocused ? baseR + 1.2 : baseR;
    return (
      <>
        <circle cx={cx} cy={cy} r={ringR} class="ct-glyph-ring" />
        <circle cx={cx} cy={cy} r={r} class="ct-dbl-dot" />
      </>
    );
  }

  if (ev.kind === "reversal_peak") {
    return (
      <>
        <circle cx={cx} cy={cy} r={ringR} class="ct-glyph-ring" />
        <circle cx={cx} cy={cy} r={isFocused ? 4.8 : 4} class="ct-warn-peak" />
      </>
    );
  }

  // reversal_stop or stall (Kiln Vermilion solid square)
  const s = isFocused ? 9.4 : 8.2;
  return (
    <>
      <circle cx={cx} cy={cy} r={ringR} class="ct-glyph-ring" />
      <rect
        x={cx - s / 2}
        y={cy - s / 2}
        width={s}
        height={s}
        rx={1}
        class="ct-warn-stop"
      />
    </>
  );
}

export function CitadelTimelineView({
  runs = CITADEL_FLAGSHIP_RUNS,
  initialScope = "both",
  initialSort = "curated",
  initialLab = "all",
  initialCohort = "all",
  theme,
  onJumpToMoment,
  className,
}: CitadelTimelineViewProps) {
  const [scope, setScope] = useState<TimelineScope>(initialScope);
  const [sortBy, setSortBy] = useState<CitadelSortKey>(initialSort);
  const [labFilter, setLabFilter] = useState<ModelLabId | "all">(initialLab);
  const [cohortFilter, setCohortFilter] = useState<CitadelCohortFilter>(initialCohort);
  const [hovered, setHovered] = useState<ActiveHoverState | null>(null);
  const [hoveredLaneId, setHoveredLaneId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    const first = runs[0];
    return first ? defaultEventForRun(first).id : null;
  });

  const isDark = detectDarkTheme(theme);

  const labCounts = useMemo(() => {
    const map = new Map<ModelLabId, number>();
    for (const r of runs) {
      map.set(r.labId, (map.get(r.labId) ?? 0) + 1);
    }
    return [...map.entries()]
      .sort((a, b) => (LAB_IDENTITIES[a[0]]?.order ?? 99) - (LAB_IDENTITIES[b[0]]?.order ?? 99))
      .map(([labId, count]) => ({
        labId,
        label: LAB_IDENTITIES[labId]?.shortName ?? labId,
        count,
      }));
  }, [runs]);

  const visibleRuns = useMemo(() => {
    const filtered = filterCitadelRuns(runs, { lab: labFilter, cohort: cohortFilter });
    return sortCitadelRuns(filtered, sortBy);
  }, [runs, labFilter, cohortFilter, sortBy]);

  const metrics = useMemo(() => computeCitadelRaceMetrics(visibleRuns), [visibleRuns]);

  const laneEntries = useMemo(
    () =>
      visibleRuns.map((run) => ({
        run,
        events: buildSwimlaneEvents(run),
        doublingLabels: pickDoublingLabelFactors(run.doublings, scope),
      })),
    [visibleRuns, scope],
  );

  // Resolve the currently inspected milestone for the anchored inspector bar
  const activeSelection = useMemo<{ event: SwimlaneMilestoneEvent; run: CitadelRunRecord } | null>(() => {
    if (hovered) return { event: hovered.event, run: hovered.run };
    if (selectedId) {
      for (const entry of laneEntries) {
        const hit = entry.events.find((e) => e.id === selectedId);
        if (hit) return { event: hit, run: entry.run };
      }
    }
    const first = laneEntries[0];
    if (!first) return null;
    return { event: defaultEventForRun(first.run), run: first.run };
  }, [hovered, selectedId, laneEntries]);

  const svgH = TOP_BAND_H + Math.max(1, laneEntries.length) * LANE_H + BOTTOM_AXIS_H;
  const plotBottomY = TOP_BAND_H + Math.max(1, laneEntries.length) * LANE_H;
  const quietGateX = computeTimelineX(100, scope, PLOT_START_X, PLOT_W);
  const axisTicks = getTimelineAxisTicks(scope);

  const act1Width = scope === "act1" ? PLOT_W : scope === "both" ? quietGateX - PLOT_START_X : 0;
  const act2Width = scope === "act2" ? PLOT_W : scope === "both" ? PLOT_END_X - quietGateX : 0;

  const triggerJump = (event: SwimlaneMilestoneEvent, run: CitadelRunRecord) => {
    setSelectedId(event.id);
    onJumpToMoment(run.runId, event.day);
  };

  const scopeOptions: ReadonlyArray<{ id: TimelineScope; label: string }> = [
    { id: "both", label: "Both acts" },
    { id: "act1", label: "Act I (D1–100)" },
    { id: "act2", label: "Act II (D100–400)" },
  ];

  const sortOptions: ReadonlyArray<{ id: CitadelSortKey; label: string }> = [
    { id: "curated", label: "Showcase" },
    { id: "fastest_l3", label: "Fastest L3" },
    { id: "most_monuments", label: "Monuments" },
    { id: "act2_multiple", label: "Act II peak" },
    { id: "fastest_2x", label: "Fastest 2×" },
  ];

  const cohortOptions: ReadonlyArray<{ id: CitadelCohortFilter; label: string }> = [
    { id: "all", label: "All sizes" },
    { id: "swarm", label: "Swarms (N≥10)" },
    { id: "small", label: "N≤3 & solo" },
  ];

  const svgAriaLabel = `Interactive Citadel and civilization milestone swimlane timeline comparing ${visibleRuns.length} verified runs from Day 1 to Day 400 across Act I Citadel level 1 to 3 unlocks, ${metrics.totalMonuments} Monument completions, the Day 100 Minds go quiet boundary, and Act II silent score doublings. Select any marker to jump directly to that day.`;

  const tooltipAlignRight = hovered ? hovered.x > SVG_W * 0.56 : false;
  const tooltipLeftPct = hovered ? Math.min(72, Math.max(3, (hovered.x / SVG_W) * 100)) : 50;
  const tooltipTopPx = hovered ? Math.max(8, Math.min(svgH - 135, hovered.y - 24)) : 12;

  return (
    <figure
      class={"ct-card" + (className ? ` ${className}` : "")}
      data-figure="citadel-timeline"
      data-scope={scope}
      data-sort={sortBy}
      data-run-count={visibleRuns.length}
    >
      <header class="ct-head">
        <div class="ct-head-copy">
          <div class="ct-kicker">
            <span class="ct-kicker-accent">Citadel &amp; milestone race</span>
            <span class="ct-sep-dot" aria-hidden="true">·</span>
            <span>
              {visibleRuns.length} verified runs · {metrics.totalMonuments} monuments · {metrics.act2Count} Act II continuations
            </span>
          </div>
          <h3 class="ct-title">
            Who builds the Citadel fastest — and who compounds after minds go quiet?
          </h3>
          <p class="ct-subtitle">
            Act I Citadel unlocks (L1–L3) and Monument completions extracted from run.sqlite alongside silent Act II doublings. Hover any mark to inspect; click any mark to jump straight to that moment.
          </p>
        </div>

        <div class="ct-controls">
          <div class="ct-controls-row">
            <div class="ct-segmented" role="group" aria-label="Timeline act span">
              {scopeOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`scope-${opt.id}`}
                  class={"ct-seg-btn" + (scope === opt.id ? " is-active" : "")}
                  aria-pressed={scope === opt.id}
                  onClick={() => {
                    setScope(opt.id);
                    setHovered(null);
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div class="ct-controls-row">
            <div class="ct-segmented" role="group" aria-label="Sort civilizations">
              {sortOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`sort-${opt.id}`}
                  class={"ct-seg-btn" + (sortBy === opt.id ? " is-active" : "")}
                  aria-pressed={sortBy === opt.id}
                  onClick={() => setSortBy(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

      {/* Lab & Team-Size Filter Strip */}
      <div class="ct-filter-bar">
        <div class="ct-lab-tabs" role="tablist" aria-label="Filter by frontier lab">
          <button
            type="button"
            role="tab"
            data-testid="lab-filter-all"
            aria-selected={labFilter === "all"}
            class={"ct-lab-tab" + (labFilter === "all" ? " is-active" : "")}
            onClick={() => {
              setLabFilter("all");
              setHovered(null);
            }}
          >
            <span>All labs</span>
            <span class="ct-tab-count">{runs.length}</span>
          </button>
          {labCounts.map((item) => (
            <button
              key={item.labId}
              type="button"
              role="tab"
              data-testid={`lab-filter-${item.labId}`}
              aria-selected={labFilter === item.labId}
              class={"ct-lab-tab" + (labFilter === item.labId ? " is-active" : "")}
              onClick={() => {
                setLabFilter(item.labId);
                setHovered(null);
              }}
            >
              <LabIcon labId={item.labId} size={12} isDark={isDark} />
              <span>{item.label}</span>
              <span class="ct-tab-count">{item.count}</span>
            </button>
          ))}
        </div>

        <div class="ct-segmented" role="group" aria-label="Filter by team size">
          {cohortOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              data-testid={`cohort-${opt.id}`}
              class={"ct-seg-btn" + (cohortFilter === opt.id ? " is-active" : "")}
              aria-pressed={cohortFilter === opt.id}
              onClick={() => {
                setCohortFilter(opt.id);
                setHovered(null);
              }}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* 4-Column Clickable Empirical Race Record Strip */}
      <div class="ct-kpi-strip" aria-label="Verified race records">
        <button
          type="button"
          class="ct-kpi-door"
          data-testid="record-fastest-l1"
          disabled={!metrics.fastestL1}
          onClick={() =>
            metrics.fastestL1 && onJumpToMoment(metrics.fastestL1.runId, metrics.fastestL1.day)
          }
        >
          <span class="ct-kpi-key">Fastest Citadel L1</span>
          <span class="ct-kpi-val ct-kpi-val--lapis">
            {metrics.fastestL1 ? metrics.fastestL1.valueLabel : "—"}
          </span>
          <span class="ct-kpi-sub">
            {metrics.fastestL1 ? metrics.fastestL1.detail : "No Citadel unlocks"}
          </span>
        </button>

        <button
          type="button"
          class="ct-kpi-door"
          data-testid="record-fastest-l3"
          disabled={!metrics.fastestL3}
          onClick={() =>
            metrics.fastestL3 && onJumpToMoment(metrics.fastestL3.runId, metrics.fastestL3.day)
          }
        >
          <span class="ct-kpi-key">Fastest Citadel L3</span>
          <span class="ct-kpi-val ct-kpi-val--dawn">
            {metrics.fastestL3 ? metrics.fastestL3.valueLabel : "—"}
          </span>
          <span class="ct-kpi-sub">
            {metrics.fastestL3 ? metrics.fastestL3.detail : "No L3 completion"}
          </span>
        </button>

        <button
          type="button"
          class="ct-kpi-door"
          data-testid="record-most-monuments"
          disabled={!metrics.mostMonuments}
          onClick={() =>
            metrics.mostMonuments &&
            onJumpToMoment(metrics.mostMonuments.runId, metrics.mostMonuments.day)
          }
        >
          <span class="ct-kpi-key">Most monuments</span>
          <span class="ct-kpi-val">
            {metrics.mostMonuments ? metrics.mostMonuments.valueLabel : "—"}
          </span>
          <span class="ct-kpi-sub">
            {metrics.mostMonuments ? metrics.mostMonuments.detail : "None built"}
          </span>
        </button>

        <button
          type="button"
          class="ct-kpi-door"
          data-testid="record-deepest-act2"
          disabled={!metrics.deepestCompounding}
          onClick={() =>
            metrics.deepestCompounding &&
            onJumpToMoment(metrics.deepestCompounding.runId, metrics.deepestCompounding.day)
          }
        >
          <span class="ct-kpi-key">Deepest Act II compounding</span>
          <span class="ct-kpi-val ct-kpi-val--dawn">
            {metrics.deepestCompounding ? metrics.deepestCompounding.valueLabel : "—"}
          </span>
          <span class="ct-kpi-sub">
            {metrics.deepestCompounding ? metrics.deepestCompounding.detail : "No Act II runs"}
          </span>
        </button>
      </div>

      {/* Interactive Horizontal Swimlane SVG Timeline */}
      <div
        class="ct-stage"
        onMouseLeave={() => {
          setHovered(null);
          setHoveredLaneId(null);
        }}
      >
        <svg
          class="ct-svg"
          viewBox={`0 0 ${SVG_W} ${svgH}`}
          role="img"
          aria-label={svgAriaLabel}
        >
          {/* Subtle Kiln Vermilion wash strictly over Act II region (Days 100..400) */}
          {scope !== "act1" && act2Width > 0 && (
            <rect
              x={quietGateX}
              y={TOP_BAND_H}
              width={act2Width}
              height={plotBottomY - TOP_BAND_H}
              class="ct-act2-zone"
            />
          )}

          {/* Top Band Column Headers */}
          <text x={14} y={24} class="ct-band-label">
            Civilization
          </text>
          {scope !== "act2" && act1Width > 0 && (
            <text x={PLOT_START_X + 4} y={16} class="ct-band-label">
              Act I · Days 1–100 · Citadel &amp; monuments
            </text>
          )}
          {scope !== "act1" && act2Width > 0 && (
            <text
              x={scope === "act2" ? PLOT_START_X + 4 : quietGateX + 10}
              y={16}
              class="ct-band-label ct-band-label--act2"
            >
              Act II · Days 101–400 · Silent doublings
            </text>
          )}
          <text x={RIGHT_SUMMARY_X} y={24} text-anchor="end" class="ct-band-label">
            Mon · Act II
          </text>

          {/* Header Hairline */}
          <line x1={0} y1={TOP_BAND_H} x2={SVG_W} y2={TOP_BAND_H} class="ct-axis-line" />

          {/* Vertical Day Gridlines & Bottom Axis Ticks */}
          {axisTicks.map((day) => {
            const x = computeTimelineX(day, scope, PLOT_START_X, PLOT_W);
            const isGate = day === 100;
            return (
              <g key={`tick-${day}`}>
                {!isGate && (
                  <line
                    x1={x}
                    y1={TOP_BAND_H}
                    x2={x}
                    y2={plotBottomY}
                    class="ct-grid ct-grid--v"
                  />
                )}
                <line
                  x1={x}
                  y1={plotBottomY}
                  x2={x}
                  y2={plotBottomY + 4}
                  class="ct-axis-line"
                />
                <text
                  x={x}
                  y={plotBottomY + 17}
                  text-anchor={day === 1 ? "start" : day === 400 ? "end" : "middle"}
                  class={"ct-tick" + (isGate ? " ct-tick--gate" : "")}
                >
                  D{day}
                </text>
              </g>
            );
          })}

          {/* Bottom Axis Baseline */}
          <line
            x1={PLOT_START_X}
            y1={plotBottomY}
            x2={PLOT_END_X}
            y2={plotBottomY}
            class="ct-axis-line"
          />

          {/* Day 100 "Minds go quiet" Vertical Gate */}
          <g data-testid="quiet-gate-line">
            <line
              x1={quietGateX}
              y1={TOP_BAND_H - 12}
              x2={quietGateX}
              y2={plotBottomY}
              class="ct-quiet-line"
            />
            {(() => {
              const flagW = 138;
              const flagX = Math.max(
                PLOT_START_X,
                Math.min(PLOT_END_X - flagW, quietGateX - flagW / 2),
              );
              return (
                <>
                  <rect
                    x={flagX}
                    y={23}
                    width={flagW}
                    height={17}
                    rx={2}
                    class="ct-quiet-flag-bg"
                  />
                  <text
                    x={flagX + flagW / 2}
                    y={34.5}
                    text-anchor="middle"
                    class="ct-quiet-flag-text"
                  >
                    Day 100 · Minds go quiet
                  </text>
                </>
              );
            })()}
          </g>

          {/* Horizontal Swimlanes */}
          {laneEntries.map(({ run, events, doublingLabels }, rowIdx) => {
            const laneTop = TOP_BAND_H + rowIdx * LANE_H;
            const laneMidY = laneTop + LANE_H / 2;
            const mainTrackY = laneMidY + 5;
            const monTrackY = laneMidY - 12;
            const isLaneHovered = hoveredLaneId === run.runId;
            const isLaneSelected = activeSelection?.run.runId === run.runId;

            const l1 = getCitadelUnlock(run, 1);
            const l3 = getCitadelUnlock(run, 3);
            const act1EndX = computeTimelineX(100, scope, PLOT_START_X, PLOT_W);
            const act1StartX = computeTimelineX(1, scope, PLOT_START_X, PLOT_W);

            const act2EndX = run.act2
              ? computeTimelineX(run.act2.lastDay, scope, PLOT_START_X, PLOT_W)
              : quietGateX;
            const act2RailClass = !run.act2
              ? "ct-rail-act2--none"
              : run.act2.regime === "reversal" || run.act2.regime === "stalled"
                ? "ct-rail-act2--warning"
                : run.act2.regime === "accelerating"
                  ? "ct-rail-act2"
                  : run.act2.regime === "decelerating"
                    ? "ct-rail-act2--decel"
                    : "ct-rail-act2--linear";

            const isWarningTag =
              run.editorialTag === "Fastest L3 · Reversal" ||
              run.editorialTag === "Fastest L1 · Stall";

            const multClass = !run.act2
              ? "ct-margin-mult"
              : run.act2.regime === "reversal" || run.act2.regime === "stalled"
                ? "ct-margin-mult ct-margin-mult--warn"
                : run.act2.regime === "accelerating"
                  ? "ct-margin-mult ct-margin-mult--accel"
                  : "ct-margin-mult ct-margin-mult--linear";

            const visibleEvents = events.filter((ev) => {
              if (scope === "act1") return ev.era !== "act2";
              if (scope === "act2") return ev.era !== "act1";
              return true;
            });

            return (
              <g
                key={run.runId}
                class={
                  "ct-lane-row" +
                  (isLaneHovered ? " is-hovered" : "") +
                  (isLaneSelected ? " is-selected" : "")
                }
                data-testid="swimlane-row"
                data-run-id={run.runId}
                onMouseEnter={() => setHoveredLaneId(run.runId)}
              >
                {/* Hover/Selection Background Wash */}
                <rect
                  x={0}
                  y={laneTop}
                  width={SVG_W}
                  height={LANE_H}
                  class="ct-lane-bg"
                />

                {/* Bottom Lane Hairline */}
                <line
                  x1={0}
                  y1={laneTop + LANE_H}
                  x2={SVG_W}
                  y2={laneTop + LANE_H}
                  class="ct-lane-divider"
                />

                {/* Left Swimlane Run Header (clickable door to signature day) */}
                <g
                  class="ct-lane-head"
                  role="button"
                  tabIndex={0}
                  data-testid="swimlane-head"
                  data-run-id={run.runId}
                  aria-label={`${run.runId}, ${run.modelName}, N=${run.agents}, ${run.monumentsCount} monuments, ${run.act2 ? `${run.act2.multiple.toFixed(1)}× Act II (${formatAct2RegimeLabel(run.act2.regime)})` : "Act I only"}. Jump to Day ${run.signatureDay}.`}
                  onClick={() => onJumpToMoment(run.runId, run.signatureDay)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onJumpToMoment(run.runId, run.signatureDay);
                    }
                  }}
                >
                  <title>{`${run.runId} · ${run.modelName} (N=${run.agents}) · click to jump to Day ${run.signatureDay}`}</title>
                  <rect x={0} y={laneTop} width={PLOT_START_X - 8} height={LANE_H} fill="transparent" />
                  <SvgLabGlyph
                    labId={run.labId}
                    x={16}
                    y={laneMidY - 4}
                    size={11}
                    isDark={isDark}
                  />
                  <text x={28} y={laneMidY - 1} class="ct-lane-run">
                    {run.runId}
                  </text>
                  <text x={28} y={laneMidY + 12} class="ct-lane-meta">
                    {run.modelShort} · N={run.agents}
                    {run.framing === "contrib" ? " · coop" : ""}
                  </text>
                  {run.editorialTag && (
                    <text
                      x={PLOT_START_X - 12}
                      y={laneMidY + 12}
                      text-anchor="end"
                      class={"ct-lane-tag" + (isWarningTag ? " ct-lane-tag--act2" : "")}
                    >
                      {run.editorialTag}
                    </text>
                  )}
                </g>

                {/* Act I Baseline Rail + Citadel L1→L3 Ascent Bar */}
                {scope !== "act2" && (
                  <>
                    <line
                      x1={act1StartX}
                      y1={mainTrackY}
                      x2={act1EndX}
                      y2={mainTrackY}
                      class="ct-rail-act1"
                    />
                    {l1 && l3 && (
                      <line
                        x1={computeTimelineX(l1.day, scope, PLOT_START_X, PLOT_W)}
                        y1={mainTrackY}
                        x2={computeTimelineX(l3.day, scope, PLOT_START_X, PLOT_W)}
                        y2={mainTrackY}
                        class="ct-rail-citadel"
                      />
                    )}
                  </>
                )}

                {/* Act II Continuation Rail (or quiet Act I only indicator) */}
                {scope !== "act1" && (
                  run.act2 ? (
                    <line
                      x1={quietGateX}
                      y1={mainTrackY}
                      x2={act2EndX}
                      y2={mainTrackY}
                      class={act2RailClass}
                    />
                  ) : (
                    <>
                      <line
                        x1={quietGateX}
                        y1={mainTrackY}
                        x2={PLOT_END_X}
                        y2={mainTrackY}
                        class="ct-rail-act2--none"
                      />
                      <text
                        x={quietGateX + Math.min(82, act2Width / 2)}
                        y={mainTrackY - 6}
                        text-anchor="middle"
                        class="ct-no-act2-label"
                      >
                        Act I only · no continuation
                      </text>
                    </>
                  )
                )}

                {/* Interactive Milestone Nodes */}
                {visibleEvents.map((ev) => {
                  const cx = computeTimelineX(ev.day, scope, PLOT_START_X, PLOT_W);
                  const cy = ev.kind === "monument" ? monTrackY : mainTrackY;
                  const isFocused = activeSelection?.event.id === ev.id;
                  const showDblLabel =
                    ev.kind === "doubling" &&
                    ev.doublingFactor !== undefined &&
                    doublingLabels.has(ev.doublingFactor);
                  const showWarnLabel =
                    ev.kind === "reversal_stop" || ev.kind === "stall";

                  const aria = `${ev.runId}, ${ev.title} on Day ${ev.day}. ${ev.detail}. Click to jump to Day ${ev.day}.`;
                  const activate = () => setHovered({ event: ev, run, x: cx, y: cy });

                  return (
                    <g
                      key={ev.id}
                      class={"ct-node" + (isFocused ? " is-active" : "")}
                      role="button"
                      tabIndex={0}
                      aria-label={aria}
                      data-testid="milestone-marker"
                      data-run-id={run.runId}
                      data-milestone-kind={ev.kind}
                      data-day={ev.day}
                      data-eid={ev.eid ?? ""}
                      onMouseEnter={activate}
                      onFocus={activate}
                      onBlur={() => setHovered((cur) => (cur?.event.id === ev.id ? null : cur))}
                      onClick={() => triggerJump(ev, run)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          triggerJump(ev, run);
                        }
                      }}
                    >
                      <title>{aria}</title>
                      {/* Generous invisible hit target */}
                      <circle cx={cx} cy={cy} r={9} fill="transparent" />
                      {renderMilestoneGlyph(ev, cx, cy, isFocused)}
                      {showDblLabel && (
                        <text
                          x={cx}
                          y={cy - 9}
                          text-anchor="middle"
                          class="ct-dbl-label"
                        >
                          {ev.doublingFactor}×
                        </text>
                      )}
                      {showWarnLabel && (
                        <text
                          x={cx + 8}
                          y={cy + 3.5}
                          text-anchor="start"
                          class="ct-warn-label"
                        >
                          {ev.kind === "reversal_stop" ? `D${ev.day} rev` : `D${ev.day} stall`}
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* Right Margin Tabular Readout */}
                <text
                  x={RIGHT_SUMMARY_X}
                  y={laneMidY - 1}
                  text-anchor="end"
                  class={
                    "ct-margin-mon" + (run.monumentsCount === 0 ? " ct-margin-mon--zero" : "")
                  }
                >
                  {run.monumentsCount} mon
                </text>
                <text
                  x={RIGHT_SUMMARY_X}
                  y={laneMidY + 12}
                  text-anchor="end"
                  class={multClass}
                >
                  {run.act2
                    ? `${run.act2.multiple.toFixed(1)}×${run.act2.regime === "reversal" ? " rev" : run.act2.regime === "stalled" ? " stall" : ""}`
                    : "Act I only"}
                </text>
              </g>
            );
          })}
        </svg>

        {/* Crisp Archival Hover / Focus Milestone Tooltip */}
        {hovered && (
          <div
            class={
              "ct-tooltip" +
              (hovered.event.isAct2Warning ? " ct-tooltip--act2-warn" : "")
            }
            role="status"
            aria-live="polite"
            data-testid="milestone-tooltip"
            style={{
              top: `${tooltipTopPx}px`,
              left: tooltipAlignRight ? undefined : `${tooltipLeftPct.toFixed(1)}%`,
              right: tooltipAlignRight
                ? `${Math.max(3, 100 - tooltipLeftPct).toFixed(1)}%`
                : undefined,
            }}
          >
            <div class="ct-tooltip-head">
              <LabIcon labId={hovered.run.labId} size={12} isDark={isDark} />
              <span class="ct-tooltip-title">{hovered.event.title}</span>
              <span
                class={
                  "ct-tooltip-day" +
                  (hovered.event.isAct2Warning ? " ct-tooltip-day--act2" : "")
                }
              >
                Day {hovered.event.day}
              </span>
            </div>
            <div class="ct-tooltip-run">
              {hovered.run.runId} · {hovered.run.modelName} · N={hovered.run.agents}
            </div>
            <p class="ct-tooltip-detail">{hovered.event.detail}</p>
            {hovered.event.monumentCluster && hovered.event.monumentCluster.items.length > 1 && (
              <ul class="ct-tooltip-monlist">
                {hovered.event.monumentCluster.items.map((item) => (
                  <li key={item.eid}>
                    <span>{formatMonumentKind(item.kind)} ({item.eid})</span>
                    <span>{item.owner} · {fmtStat(item.bookValue, { exact: true })}</span>
                  </li>
                ))}
              </ul>
            )}
            <div class="ct-tooltip-hint">Click to jump to Day {hovered.event.day} →</div>
          </div>
        )}
      </div>

      {/* Anchored Active Moment Inspector Rail + Single Dawn Orange Primary CTA */}
      {activeSelection && (
        <div class="ct-inspector" data-testid="milestone-inspector">
          <div class="ct-inspector-copy">
            <div class="ct-inspector-top">
              <LabIcon labId={activeSelection.run.labId} size={13} isDark={isDark} />
              <span class="ct-inspector-run">{activeSelection.run.runId}</span>
              <span
                class={
                  "ct-inspector-badge" +
                  (activeSelection.event.isAct2Warning ? " ct-inspector-badge--act2" : "")
                }
              >
                {activeSelection.event.title} · Day {activeSelection.event.day}
              </span>
              {activeSelection.event.eid && (
                <span class="ct-inspector-badge">{activeSelection.event.eid}</span>
              )}
            </div>
            <div class="ct-inspector-detail">{activeSelection.event.detail}</div>
            <div class="ct-inspector-stats">
              <span>Day 100 score {fmtStat(activeSelection.run.day100Score)}</span>
              <span>·</span>
              <span>{fmtStat(activeSelection.run.buildingsDay100, { exact: true })} buildings</span>
              <span>·</span>
              <span>{activeSelection.run.policiesDay100} policies</span>
              <span>·</span>
              <span>{activeSelection.run.monumentsCount} monuments</span>
              <span>·</span>
              <span>
                {activeSelection.run.act2
                  ? `Act II ${activeSelection.run.act2.multiple.toFixed(1)}× (${formatAct2RegimeLabel(activeSelection.run.act2.regime)})`
                  : "Act I only"}
              </span>
            </div>
          </div>

          <button
            type="button"
            class="ct-jump-cta"
            data-testid="jump-to-moment-cta"
            onClick={() =>
              onJumpToMoment(activeSelection.run.runId, activeSelection.event.day)
            }
          >
            Jump to Day {activeSelection.event.day} →
          </button>
        </div>
      )}

      {/* Inline Glyph Legend */}
      <div class="ct-legend" aria-label="Timeline symbol legend">
        <span class="ct-legend-item">
          <span class="ct-legend-swatch ct-legend-swatch--l1" aria-hidden="true" />
          Citadel L1
        </span>
        <span class="ct-legend-item">
          <span class="ct-legend-swatch ct-legend-swatch--l2" aria-hidden="true" />
          Citadel L2
        </span>
        <span class="ct-legend-item">
          <span class="ct-legend-swatch ct-legend-swatch--l3" aria-hidden="true" />
          Citadel L3
        </span>
        <span class="ct-legend-item">
          <span class="ct-legend-swatch ct-legend-swatch--mon" aria-hidden="true" />
          Monument completed
        </span>
        <span class="ct-legend-item">
          <span class="ct-legend-swatch ct-legend-swatch--gate" aria-hidden="true" />
          Day 100 · Minds go quiet
        </span>
        <span class="ct-legend-item">
          <span class="ct-legend-swatch ct-legend-swatch--dbl" aria-hidden="true" />
          Act II doubling (2×–128×)
        </span>
        <span class="ct-legend-item">
          <span class="ct-legend-swatch ct-legend-swatch--warn" aria-hidden="true" />
          Act II stall / reversal
        </span>
      </div>

      {/* Archival Honesty & Provenance Caption */}
      <figcaption class="ct-caption">
        Citadel L1–L3 unlock days and Monument completions are extracted verbatim from each run&apos;s SQLite event log (Act I, Days 1–100). Act II doubling days, stalls, and reversals come from contiguous silent score continuations (Days 101–400, zero model calls; city layout shown as built on Day 100).
      </figcaption>
    </figure>
  );
}
