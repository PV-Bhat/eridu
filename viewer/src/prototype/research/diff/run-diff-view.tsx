/**
 * Project ERiDU — Interactive Trajectory Crossover & Diff Card (`research/diff/run-diff-view.tsx`, v12.3.0)
 *
 * Dawn-themed Archival Parchment / Nocturnal Folio side-by-side trajectory explorer:
 *   - Curated sibling & peer showcase presets + arbitrary selector across all 199 corpus worlds
 *   - Dual-line log / linear SVG chart marking the Day 100 "Minds go quiet" vertical line
 *     plus exact clickable crossover, reversal, and verified stall markers
 *   - Tabular IBM Plex Mono delta ledger where every milestone is a door
 *   - 1-click "Step inside crossover day" primary CTA calling `onOpenComparison(runA, runB, day)`
 */

import { useEffect, useMemo, useState } from "preact/hooks";
import { fmtStat } from "../../brand";
import { LabIcon } from "../../ui/lab-brand";
import {
  CURATED_DIFF_PAIRS,
  analyzeRunDiff,
  formatDiffMultiple,
  formatDiffRatio,
  formatDiffScore,
  formatRegimeLabel,
  listDiffableRuns,
  sampleScoreAtDay,
  type CuratedDiffPairId,
  type DiffCorpusLike,
  type RunDiffAnalysis,
  type TrajectoryPoint,
} from "./run-diff-model";
import "./run-diff-view.css";

export type DiffChartScale = "log" | "linear";

export interface RunDiffViewProps {
  /** Optional corpus document (defaults to `CORPUS_RUN_SNAPSHOT` + `CURATED_ARCHIVE_SERIES`). */
  corpus?: DiffCorpusLike;
  /** Optional curated showcase preset ID (takes precedence over `initialRunA`/`initialRunB`). */
  initialPairId?: CuratedDiffPairId;
  /** Initial Run A identifier (defaults to `"astra-castle-n20-02"`). */
  initialRunA?: string;
  /** Initial Run B identifier (defaults to `"astra-castle-n20-01"`). */
  initialRunB?: string;
  /** Initial Y-axis scale mode (defaults to `"log"`). */
  initialScale?: DiffChartScale;
  /** Theme hint for lab emblems (auto-detects `[data-theme="dark"]` when omitted). */
  theme?: "light" | "dark";
  /** 1-click door opening side-by-side comparison at `(runA, runB, day)`. */
  onOpenComparison: (runA: string, runB: string, day: number) => void;
  /** Optional close handler (renders close button and binds Escape). */
  onClose?: () => void;
}

function detectDarkTheme(propTheme?: "light" | "dark"): boolean {
  if (propTheme === "dark") return true;
  if (propTheme === "light") return false;
  if (typeof document === "undefined") return false;
  const themed = document.querySelector("[data-theme]");
  return themed?.getAttribute("data-theme") === "dark";
}

function fmtSignedDiff(diff: number): string {
  if (!Number.isFinite(diff)) return "n/a";
  if (diff === 0) return "0";
  return `${diff > 0 ? "+" : "-"}${formatDiffScore(Math.abs(diff))}`;
}

function fmtSignedCredits(diff: number | null): string {
  if (diff === null || !Number.isFinite(diff)) return "n/a";
  const sign = diff > 0 ? "+" : "";
  return `${sign}${diff.toFixed(1)} cr`;
}

function computeNiceLinearTicks(maxVal: number): { maxY: number; ticks: number[] } {
  const safeMax = Math.max(10, maxVal);
  const rawStep = safeMax / 4;
  const mag = 10 ** Math.floor(Math.log10(rawStep));
  const norm = rawStep / mag;
  const niceNorm = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  const step = niceNorm * mag;
  const maxY = Math.ceil(safeMax / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= maxY + step * 0.01; v += step) {
    ticks.push(Math.round(v));
  }
  return { maxY, ticks };
}

function buildPolylinePath(
  points: readonly TrajectoryPoint[],
  xOfDay: (d: number) => number,
  yOfScore: (s: number) => number,
): string {
  if (points.length === 0) return "";
  // Downsample dense 400-point arrays only lightly (step 1 stays fast for <=401 SVG points)
  return points
    .map((p, i) => `${i === 0 ? "M" : "L"}${xOfDay(p.day).toFixed(1)},${yOfScore(p.score).toFixed(1)}`)
    .join(" ");
}

function TrajectoryDiffChart({
  analysis,
  scale,
  onOpenComparison,
}: {
  analysis: RunDiffAnalysis;
  scale: DiffChartScale;
  onOpenComparison: (runA: string, runB: string, day: number) => void;
}) {
  const W = 600;
  const H = 252;
  const padL = 56;
  const padR = 26;
  const padT = 28;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const { runA, runB } = analysis;
  const domainMinDay = analysis.minDay;
  const domainMaxDay = Math.max(analysis.maxDay, domainMinDay + 10);

  const allScores = [...runA.points, ...runB.points]
    .map((p) => p.score)
    .filter((v) => Number.isFinite(v) && v > 0);
  const minRaw = allScores.length > 0 ? Math.min(...allScores) : 1;
  const maxRaw = allScores.length > 0 ? Math.max(...allScores) : 100;

  const minPow = Math.floor(Math.log10(Math.max(1, minRaw)));
  const maxPow = Math.ceil(Math.log10(Math.max(10, maxRaw)));
  const spanPow = Math.max(1, maxPow - minPow);

  const linearSpec = computeNiceLinearTicks(maxRaw);

  const xOfDay = (day: number) => {
    const t = (day - domainMinDay) / Math.max(1, domainMaxDay - domainMinDay);
    return padL + Math.max(0, Math.min(1, t)) * plotW;
  };

  const yOfScore = (score: number) => {
    if (scale === "log") {
      const lp = Math.log10(Math.max(10 ** minPow, Math.max(1, score)));
      const t = (lp - minPow) / spanPow;
      return padT + (1 - Math.max(0, Math.min(1, t))) * plotH;
    }
    const t = Math.max(0, score) / Math.max(1, linearSpec.maxY);
    return padT + (1 - Math.max(0, Math.min(1, t))) * plotH;
  };

  // Y-axis grid ticks
  const yTicks: Array<{ val: number; y: number; showLabel: boolean }> = [];
  if (scale === "log") {
    const labelStride = spanPow > 6 ? 2 : 1;
    for (let p = minPow; p <= maxPow; p++) {
      const val = 10 ** p;
      const showLabel = p === minPow || p === maxPow || (p - minPow) % labelStride === 0;
      yTicks.push({ val, y: yOfScore(val), showLabel });
    }
  } else {
    for (const val of linearSpec.ticks) {
      yTicks.push({ val, y: yOfScore(val), showLabel: true });
    }
  }

  // X-axis day ticks (always include Day 100)
  const rawXTicks =
    domainMinDay < 100
      ? domainMaxDay > 100
        ? [1, 50, 100, 200, 300, 400]
        : [1, 25, 50, 75, 100]
      : domainMaxDay > 100
        ? [100, 150, 200, 250, 300, 350, 400]
        : [100];
  const xTicks = rawXTicks.filter((d) => d >= domainMinDay && d <= domainMaxDay);
  if (!xTicks.includes(domainMaxDay) && domainMaxDay - (xTicks[xTicks.length - 1] ?? 0) >= 25) {
    xTicks.push(domainMaxDay);
  }

  const quietX = xOfDay(100);
  const quietLabelAnchor: "start" | "middle" | "end" =
    quietX < padL + 75 ? "start" : quietX > W - padR - 75 ? "end" : "middle";
  const quietLabelX =
    quietLabelAnchor === "start" ? Math.max(padL, quietX) : quietLabelAnchor === "end" ? Math.min(W - padR, quietX) : quietX;

  const pathA = buildPolylinePath(runA.points, xOfDay, yOfScore);
  const pathB = buildPolylinePath(runB.points, xOfDay, yOfScore);
  const isIllustrativeA = runA.provenance === "corpus_endpoints";
  const isIllustrativeB = runB.provenance === "corpus_endpoints";

  const endA = runA.points[runA.points.length - 1]!;
  const endB = runB.points[runB.points.length - 1]!;

  // Reversal decline highlight path(s) in Kiln Vermilion
  const reversalSegments = analysis.reversals.map((rev) => {
    const src = rev.side === "A" ? runA.act2Points : runB.act2Points;
    const segPts = src.filter((p) => p.day >= rev.peakDay && p.day <= rev.endDay);
    return {
      rev,
      path: buildPolylinePath(segPts, xOfDay, yOfScore),
    };
  });

  // Compute callout tag placements with simple collision avoidance
  interface PlacedTag {
    x: number;
    y: number;
    w: number;
  }
  const placedTags: PlacedTag[] = [];
  const placeCallout = (anchorX: number, anchorY: number, text: string, preferAbove: boolean) => {
    const w = Math.max(46, text.length * 6.1 + 10);
    const h = 16;
    let tx = anchorX - w / 2;
    if (tx < padL + 2) tx = padL + 2;
    if (tx + w > W - padR - 2) tx = W - padR - w - 2;

    const candidates = preferAbove
      ? [anchorY - 24, anchorY + 10, anchorY - 42, anchorY + 28, padT + 4]
      : [anchorY + 10, anchorY - 24, anchorY + 28, anchorY - 42, padT + 4];

    let chosenY = candidates[0]!;
    for (const cy of candidates) {
      const clampedY = Math.max(padT + 2, Math.min(padT + plotH - h - 2, cy));
      const collides = placedTags.some(
        (t) =>
          tx < t.x + t.w + 4 &&
          tx + w + 4 > t.x &&
          Math.abs(clampedY - t.y) < h + 3,
      );
      if (!collides) {
        chosenY = clampedY;
        break;
      }
      chosenY = clampedY;
    }

    placedTags.push({ x: tx, y: chosenY, w });
    return { x: tx, y: chosenY, w, h };
  };

  const handleMarkerKeyDown = (e: KeyboardEvent, day: number) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onOpenComparison(runA.runId, runB.runId, day);
    }
  };

  const primaryCross = analysis.primaryCrossover;

  return (
    <svg
      class="rdv-svg"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      data-chart-scale={scale}
      aria-label={`${scale === "log" ? "Log-scale" : "Linear-scale"} trajectory comparison of ${runA.runId} and ${runB.runId} from Day ${domainMinDay} to Day ${domainMaxDay}, marking Day 100 when minds go quiet`}
    >
      {/* Subtle Act II Kiln Vermilion zone (Days 100..maxDay) */}
      {domainMaxDay > 100 && (
        <rect
          x={quietX}
          y={padT}
          width={Math.max(0, W - padR - quietX)}
          height={plotH}
          class="rdv-act2-zone"
        />
      )}

      {/* Horizontal gridlines & Y ticks */}
      {yTicks.map((t) => (
        <g key={`y-${t.val}`}>
          <line x1={padL} y1={t.y} x2={W - padR} y2={t.y} class="rdv-grid" />
          {t.showLabel && (
            <text x={padL - 7} y={t.y + 3.5} text-anchor="end" class="rdv-tick">
              {t.val === 0 ? "0" : fmtStat(t.val)}
            </text>
          )}
        </g>
      ))}

      {/* X axis baseline & day ticks */}
      <line x1={padL} y1={padT + plotH} x2={W - padR} y2={padT + plotH} class="rdv-axis" />
      {xTicks.map((d) => {
        const x = xOfDay(d);
        return (
          <g key={`x-${d}`}>
            <line x1={x} y1={padT + plotH} x2={x} y2={padT + plotH + 4} class="rdv-axis" />
            <text x={x} y={H - 8} text-anchor="middle" class="rdv-tick">
              D{d}
            </text>
          </g>
        );
      })}

      {/* Day 100 "Minds go quiet" vertical reference line */}
      <g
        class="rdv-marker-group"
        role="button"
        tabIndex={0}
        data-marker-kind="quiet"
        data-marker-day="100"
        aria-label={`Day 100: Minds go quiet. ${runA.runId}: ${formatDiffScore(analysis.day100.scoreA)}, ${runB.runId}: ${formatDiffScore(analysis.day100.scoreB)}. Click to step inside Day 100.`}
        onClick={() => onOpenComparison(runA.runId, runB.runId, 100)}
        onKeyDown={(e) => handleMarkerKeyDown(e as unknown as KeyboardEvent, 100)}
      >
        <title>
          {`Day 100 · Minds go quiet · ${runA.runId} ${formatDiffScore(analysis.day100.scoreA, { exact: true })} vs ${runB.runId} ${formatDiffScore(analysis.day100.scoreB, { exact: true })} · click to compare Day 100`}
        </title>
        <line x1={quietX} y1={padT - 2} x2={quietX} y2={padT + plotH} class="rdv-quiet-line" />
        <text x={quietLabelX} y={padT - 9} text-anchor={quietLabelAnchor} class="rdv-quiet-label">
          Day 100 · Minds go quiet
        </text>
      </g>

      {/* Run B trajectory (Lapis dashed) */}
      {pathB && (
        <path
          d={pathB}
          class={"rdv-line rdv-line--b" + (isIllustrativeB ? " rdv-line--illustrative" : "")}
          data-series-path="B"
        />
      )}

      {/* Run A trajectory (Dawn Orange solid) */}
      {pathA && (
        <path
          d={pathA}
          class={"rdv-line rdv-line--a" + (isIllustrativeA ? " rdv-line--illustrative" : "")}
          data-series-path="A"
        />
      )}

      {/* Reversal terminal decline highlights in Kiln Vermilion */}
      {reversalSegments.map(({ rev, path }) =>
        path ? (
          <path
            key={`rev-seg-${rev.side}-${rev.endDay}`}
            d={path}
            class="rdv-line rdv-line--reversal-drop"
            data-reversal-segment={rev.runId}
          />
        ) : null,
      )}

      {/* Terminal endpoint dots */}
      <circle
        cx={xOfDay(endB.day)}
        cy={yOfScore(endB.score)}
        r={3.5}
        class="rdv-end-dot rdv-end-dot--b"
      >
        <title>{`${runB.runId} · Day ${endB.day}: ${formatDiffScore(endB.score, { exact: true })}`}</title>
      </circle>
      <circle
        cx={xOfDay(endA.day)}
        cy={yOfScore(endA.score)}
        r={3.8}
        class="rdv-end-dot rdv-end-dot--a"
      >
        <title>{`${runA.runId} · Day ${endA.day}: ${formatDiffScore(endA.score, { exact: true })}`}</title>
      </circle>

      {/* Primary Crossover Marker */}
      {primaryCross && (() => {
        const cx = xOfDay(primaryCross.day);
        const cy = yOfScore((primaryCross.scoreA + primaryCross.scoreB) / 2);
        const tagLabel = primaryCross.isEstimated
          ? `~D${primaryCross.day} cross`
          : `D${primaryCross.day} overtake`;
        const box = placeCallout(cx, cy, tagLabel, true);
        return (
          <g
            key={`cross-${primaryCross.day}`}
            class="rdv-marker-group"
            role="button"
            tabIndex={0}
            data-marker-kind="crossover"
            data-marker-day={primaryCross.day}
            aria-label={`Crossover on Day ${primaryCross.day}: ${primaryCross.overtakingRunId} overtakes (${formatDiffScore(primaryCross.scoreA)} vs ${formatDiffScore(primaryCross.scoreB)}). Click to step inside.`}
            onClick={() => onOpenComparison(runA.runId, runB.runId, primaryCross.day)}
            onKeyDown={(e) => handleMarkerKeyDown(e as unknown as KeyboardEvent, primaryCross.day)}
          >
            <title>
              {`Day ${primaryCross.day} crossover (${primaryCross.overtakingRunId} overtakes): ${runA.runId} ${formatDiffScore(primaryCross.scoreA, { exact: true })} vs ${runB.runId} ${formatDiffScore(primaryCross.scoreB, { exact: true })} · click to step inside`}
            </title>
            <line x1={cx} y1={padT} x2={cx} y2={padT + plotH} class="rdv-marker-guide" />
            <polygon
              points={`${cx},${cy - 5.5} ${cx + 5.5},${cy} ${cx},${cy + 5.5} ${cx - 5.5},${cy}`}
              class="rdv-marker-diamond"
            />
            <rect
              x={box.x}
              y={box.y}
              width={box.w}
              height={box.h}
              rx={2}
              class="rdv-marker-tag-bg"
            />
            <text
              x={box.x + box.w / 2}
              y={box.y + 11.2}
              text-anchor="middle"
              class="rdv-marker-tag-text"
            >
              {tagLabel}
            </text>
          </g>
        );
      })()}

      {/* Reversal Peak & Terminal Stop Markers (Kiln Vermilion — Act II only) */}
      {analysis.reversals.map((rev) => {
        const px = xOfDay(rev.peakDay);
        const py = yOfScore(rev.peakScore);
        const sx = xOfDay(rev.endDay);
        const sy = yOfScore(rev.endScore);
        const revLabel = `D${rev.peakDay}→${rev.endDay} rev`;
        const box = placeCallout(sx + 18, Math.max(py, sy), revLabel, false);
        return (
          <g key={`rev-${rev.side}-${rev.endDay}`}>
            <g
              class="rdv-marker-group"
              role="button"
              tabIndex={0}
              data-marker-kind="reversal_peak"
              data-marker-day={rev.peakDay}
              aria-label={`Reversal peak on Day ${rev.peakDay}: ${rev.runId} reaches ${formatDiffScore(rev.peakScore)} before declining. Click to step inside.`}
              onClick={() => onOpenComparison(runA.runId, runB.runId, rev.peakDay)}
              onKeyDown={(e) => handleMarkerKeyDown(e as unknown as KeyboardEvent, rev.peakDay)}
            >
              <title>
                {`${rev.runId} peaks on Day ${rev.peakDay} at ${formatDiffScore(rev.peakScore, { exact: true })}, then declines to ${formatDiffScore(rev.endScore, { exact: true })} by Day ${rev.endDay} · click to step inside`}
              </title>
              <circle cx={px} cy={py} r={4.2} class="rdv-marker-peak" />
            </g>

            <g
              class="rdv-marker-group"
              role="button"
              tabIndex={0}
              data-marker-kind="reversal_stop"
              data-marker-day={rev.endDay}
              aria-label={`Reversal early stop on Day ${rev.endDay}: ${rev.runId} ends at ${formatDiffScore(rev.endScore)}. Click to step inside.`}
              onClick={() => onOpenComparison(runA.runId, runB.runId, rev.endDay)}
              onKeyDown={(e) => handleMarkerKeyDown(e as unknown as KeyboardEvent, rev.endDay)}
            >
              <title>
                {`${rev.runId} reversal stop on Day ${rev.endDay}: ${formatDiffScore(rev.peakScore)} -> ${formatDiffScore(rev.endScore)} (-${(rev.dropPct * 100).toFixed(1)}%) · click to step inside`}
              </title>
              <line x1={sx} y1={padT} x2={sx} y2={padT + plotH} class="rdv-marker-guide rdv-marker-guide--act2" />
              <rect x={sx - 4} y={sy - 4} width={8} height={8} rx={1} class="rdv-marker-stop" />
              <rect
                x={box.x}
                y={box.y}
                width={box.w}
                height={box.h}
                rx={2}
                class="rdv-marker-tag-bg rdv-marker-tag-bg--act2"
              />
              <text
                x={box.x + box.w / 2}
                y={box.y + 11.2}
                text-anchor="middle"
                class="rdv-marker-tag-text rdv-marker-tag-text--act2"
              >
                {revLabel}
              </text>
            </g>
          </g>
        );
      })}

      {/* Verified Stall Markers (excluding reversals already stamped above) */}
      {analysis.stalls
        .filter((st) => !(st.isReversal && analysis.reversals.some((r) => r.side === st.side && r.endDay === st.stallDay)))
        .map((st) => {
          const sx = xOfDay(st.stallDay);
          const sy = yOfScore(st.stallScore);
          const stallLabel = `D${st.stallDay} stall · ${formatDiffMultiple(st.multipleAtStall)}`;
          const box = placeCallout(sx, sy, stallLabel, false);
          return (
            <g
              key={`stall-${st.side}-${st.stallDay}`}
              class="rdv-marker-group"
              role="button"
              tabIndex={0}
              data-marker-kind="stall"
              data-marker-day={st.stallDay}
              aria-label={`Verified stall on Day ${st.stallDay}: ${st.runId} halts at ${formatDiffScore(st.stallScore)} (${formatDiffMultiple(st.multipleAtStall)}). Click to step inside.`}
              onClick={() => onOpenComparison(runA.runId, runB.runId, st.stallDay)}
              onKeyDown={(e) => handleMarkerKeyDown(e as unknown as KeyboardEvent, st.stallDay)}
            >
              <title>
                {`${st.runId} verified stall on Day ${st.stallDay}: ${formatDiffScore(st.stallScore, { exact: true })} (${formatDiffMultiple(st.multipleAtStall)}) after ${st.flatStreakDays} days <0.1%/day · click to step inside`}
              </title>
              <line x1={sx} y1={padT} x2={sx} y2={padT + plotH} class="rdv-marker-guide rdv-marker-guide--act2" />
              <rect x={sx - 4} y={sy - 4} width={8} height={8} rx={1} class="rdv-marker-stop" />
              <rect
                x={box.x}
                y={box.y}
                width={box.w}
                height={box.h}
                rx={2}
                class="rdv-marker-tag-bg rdv-marker-tag-bg--act2"
              />
              <text
                x={box.x + box.w / 2}
                y={box.y + 11.2}
                text-anchor="middle"
                class="rdv-marker-tag-text rdv-marker-tag-text--act2"
              >
                {stallLabel}
              </text>
            </g>
          );
        })}
    </svg>
  );
}

export function RunDiffView({
  corpus,
  initialPairId,
  initialRunA = "astra-castle-n20-02",
  initialRunB = "astra-castle-n20-01",
  initialScale = "log",
  theme,
  onOpenComparison,
  onClose,
}: RunDiffViewProps) {
  const initialPreset = initialPairId
    ? CURATED_DIFF_PAIRS.find((p) => p.id === initialPairId)
    : undefined;

  const [runIdA, setRunIdA] = useState<string>(() => initialPreset?.runIdA ?? initialRunA);
  const [runIdB, setRunIdB] = useState<string>(() => initialPreset?.runIdB ?? initialRunB);
  const [scale, setScale] = useState<DiffChartScale>(initialScale);

  const isDark = detectDarkTheme(theme);

  useEffect(() => {
    if (!onClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const runOptions = useMemo(() => listDiffableRuns(corpus), [corpus]);
  const analysis = useMemo(
    () => analyzeRunDiff(runIdA, runIdB, { corpus }),
    [runIdA, runIdB, corpus],
  );

  const activePreset = useMemo(
    () => (analysis?.curatedPairId ? CURATED_DIFF_PAIRS.find((p) => p.id === analysis.curatedPairId) : undefined),
    [analysis?.curatedPairId],
  );

  const handleSelectPreset = (pairId: CuratedDiffPairId) => {
    const pair = CURATED_DIFF_PAIRS.find((p) => p.id === pairId);
    if (!pair) return;
    setRunIdA(pair.runIdA);
    setRunIdB(pair.runIdB);
  };

  const handleSwap = () => {
    setRunIdA(runIdB);
    setRunIdB(runIdA);
  };

  const primaryRev = analysis?.reversals[0] ?? null;
  const primaryStall =
    analysis?.stalls.find(
      (s) => !(s.isReversal && analysis.reversals.some((r) => r.side === s.side && r.endDay === s.stallDay)),
    ) ?? null;

  // Build ordered quick-jump milestone buttons
  const milestoneButtons = useMemo(() => {
    if (!analysis) return [];
    const seen = new Set<number>();
    const out: Array<{ day: number; label: string; isAct2: boolean; kind: string }> = [];
    const push = (day: number, label: string, isAct2: boolean, kind: string) => {
      if (seen.has(day)) return;
      seen.add(day);
      out.push({ day, label, isAct2, kind });
    };

    push(100, "Minds go quiet", true, "quiet");
    if (analysis.primaryCrossover) {
      push(
        analysis.primaryCrossover.day,
        analysis.primaryCrossover.isEstimated ? "Est. crossover" : "Crossover overtake",
        analysis.primaryCrossover.era === "act2",
        "crossover",
      );
    }
    for (const rev of analysis.reversals) {
      push(rev.peakDay, "Reversal peak", true, "reversal_peak");
      push(rev.endDay, "Reversal stop", true, "reversal_stop");
    }
    for (const st of analysis.stalls) {
      push(st.stallDay, st.isReversal ? "Reversal stop" : "Verified stall", true, "stall");
    }
    if (analysis.maxDay > 100) {
      push(analysis.maxDay, `Day ${analysis.maxDay} finale`, true, "finale");
    }
    out.sort((a, b) => a.day - b.day);
    return out;
  }, [analysis]);

  return (
    <section class="rdv-card" aria-label="Trajectory crossover explorer">
      <header class="rdv-head">
        <div class="rdv-head-copy">
          <h2 class="rdv-title">Trajectory crossover</h2>
          <p class="rdv-subtitle">
            Compare sibling seeds or any two civilizations across Act I and 300 silent Act II days
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            class="rdv-close-btn"
            onClick={onClose}
            aria-label="Close trajectory crossover"
            title="Close (Esc)"
          >
            ×
          </button>
        )}
      </header>

      {/* Curated Showcase Presets + Arbitrary Pair Pickers */}
      <div class="rdv-controls">
        <div class="rdv-preset-tabs" role="tablist" aria-label="Curated trajectory pairs">
          {CURATED_DIFF_PAIRS.map((pair) => {
            const active = analysis?.curatedPairId === pair.id;
            return (
              <button
                key={pair.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-pair-preset={pair.id}
                class={"rdv-preset-tab" + (active ? " is-active" : "")}
                onClick={() => handleSelectPreset(pair.id)}
              >
                {pair.shortLabel}
              </button>
            );
          })}
        </div>

        <div class="rdv-selectors">
          <label class="rdv-select-wrap">
            <span class="rdv-select-label">
              <span class="rdv-series-swatch rdv-series-swatch--a" aria-hidden="true" />
              Civilization A
            </span>
            <div class="rdv-select-field">
              {analysis && <LabIcon labId={analysis.runA.labId} size={14} isDark={isDark} />}
              <select
                class="rdv-select"
                aria-label="Select Civilization A"
                data-run-select="A"
                value={runIdA}
                onChange={(e) => setRunIdA((e.currentTarget as HTMLSelectElement).value)}
              >
                {runOptions.map((opt) => (
                  <option key={opt.runId} value={opt.runId}>
                    {opt.runId} (N={opt.agents}, {opt.modelShort})
                  </option>
                ))}
              </select>
            </div>
          </label>

          <button
            type="button"
            class="rdv-swap-btn"
            data-action="swap-runs"
            onClick={handleSwap}
            aria-label="Swap Civilization A and Civilization B"
            title="Swap runs"
          >
            ⇄
          </button>

          <label class="rdv-select-wrap">
            <span class="rdv-select-label">
              <span class="rdv-series-swatch rdv-series-swatch--b" aria-hidden="true" />
              Civilization B
            </span>
            <div class="rdv-select-field">
              {analysis && <LabIcon labId={analysis.runB.labId} size={14} isDark={isDark} />}
              <select
                class="rdv-select"
                aria-label="Select Civilization B"
                data-run-select="B"
                value={runIdB}
                onChange={(e) => setRunIdB((e.currentTarget as HTMLSelectElement).value)}
              >
                {runOptions.map((opt) => (
                  <option key={opt.runId} value={opt.runId}>
                    {opt.runId} (N={opt.agents}, {opt.modelShort})
                  </option>
                ))}
              </select>
            </div>
          </label>
        </div>
      </div>

      {analysis && (
        <div class="rdv-body">
          {/* Headline Verdict & 1-Click Primary Door */}
          <div class="rdv-verdict" aria-label="Crossover summary">
            <div class="rdv-verdict-cell">
              <span class="rdv-verdict-key">
                {analysis.act2Crossovers.length > 0
                  ? "Act II crossover"
                  : primaryStall
                    ? "Verified stall"
                    : analysis.primaryCrossover
                      ? "Act I crossover"
                      : "Lead trajectory"}
              </span>
              {analysis.act2Crossovers.length > 0 ? (
                <>
                  <span class="rdv-verdict-val rdv-verdict-val--dawn" data-verdict-headline>
                    Day {analysis.act2Crossovers[0]!.day} overtake
                  </span>
                  <span class="rdv-verdict-sub">
                    {formatDiffScore(analysis.act2Crossovers[0]!.scoreA)} vs{" "}
                    {formatDiffScore(analysis.act2Crossovers[0]!.scoreB)}
                  </span>
                </>
              ) : primaryStall ? (
                <>
                  <span class="rdv-verdict-val rdv-verdict-val--act2" data-verdict-headline>
                    Day {primaryStall.stallDay} stall · {formatDiffMultiple(primaryStall.multipleAtStall)}
                  </span>
                  <span class="rdv-verdict-sub">
                    {primaryStall.runId} stops at {formatDiffScore(primaryStall.stallScore)}
                  </span>
                </>
              ) : analysis.primaryCrossover ? (
                <>
                  <span class="rdv-verdict-val rdv-verdict-val--dawn" data-verdict-headline>
                    Day {analysis.primaryCrossover.day} overtake
                  </span>
                  <span class="rdv-verdict-sub">
                    {formatDiffScore(analysis.primaryCrossover.scoreA)} vs{" "}
                    {formatDiffScore(analysis.primaryCrossover.scoreB)}
                  </span>
                </>
              ) : (
                <>
                  <span class="rdv-verdict-val" data-verdict-headline>
                    No crossover
                  </span>
                  <span class="rdv-verdict-sub">
                    Final gap {formatDiffRatio(analysis.terminal.divergenceFactor)}
                  </span>
                </>
              )}
            </div>

            <div class="rdv-verdict-cell">
              <span class="rdv-verdict-key">
                {primaryRev ? "Act II reversal" : "Act II persistence"}
              </span>
              {primaryRev ? (
                <>
                  <span class="rdv-verdict-val rdv-verdict-val--act2">
                    Day {primaryRev.peakDay} → {primaryRev.endDay}
                  </span>
                  <span class="rdv-verdict-sub">
                    {formatDiffScore(primaryRev.peakScore)} → {formatDiffScore(primaryRev.endScore)} (-{(primaryRev.dropPct * 100).toFixed(1)}%)
                  </span>
                </>
              ) : (
                <>
                  <span class="rdv-verdict-val">
                    {formatDiffMultiple(analysis.runA.act2Multiple)} vs{" "}
                    {formatDiffMultiple(analysis.runB.act2Multiple)}
                  </span>
                  <span class="rdv-verdict-sub">
                    {formatRegimeLabel(analysis.runA.act2Regime)} vs{" "}
                    {formatRegimeLabel(analysis.runB.act2Regime)}
                  </span>
                </>
              )}
            </div>

            <div class="rdv-verdict-action">
              <button
                type="button"
                class="rdv-primary-cta"
                data-action="step-inside-primary"
                data-step-day={analysis.recommendedStepDay}
                onClick={() =>
                  onOpenComparison(
                    analysis.runA.runId,
                    analysis.runB.runId,
                    analysis.recommendedStepDay,
                  )
                }
              >
                <span>{analysis.recommendedStepLabel}</span>
                <span class="rdv-primary-cta-sub">
                  Day {analysis.recommendedStepDay} · {analysis.runA.runId} vs {analysis.runB.runId}
                </span>
              </button>
            </div>
          </div>

          {activePreset && <p class="rdv-narrative">{activePreset.narrativeNote}</p>}

          {/* Dual-Line Log/Linear SVG Chart */}
          <div class="rdv-chart-section">
            <div class="rdv-chart-head">
              <div class="rdv-legend">
                <span class="rdv-legend-item">
                  <span class="rdv-legend-line rdv-legend-line--a" aria-hidden="true" />
                  <span class="rdv-legend-run">{analysis.runA.runId}</span>
                </span>
                <span class="rdv-legend-item">
                  <span class="rdv-legend-line rdv-legend-line--b" aria-hidden="true" />
                  <span class="rdv-legend-run">{analysis.runB.runId}</span>
                </span>
                <span class="rdv-legend-item">
                  <span class="rdv-legend-line rdv-legend-line--quiet" aria-hidden="true" />
                  <span>Day 100 · Minds go quiet</span>
                </span>
              </div>

              <div class="rdv-scale-toggle" role="group" aria-label="Score axis scale">
                <button
                  type="button"
                  aria-pressed={scale === "log"}
                  data-scale-btn="log"
                  class={"rdv-scale-btn" + (scale === "log" ? " is-active" : "")}
                  onClick={() => setScale("log")}
                >
                  Log
                </button>
                <button
                  type="button"
                  aria-pressed={scale === "linear"}
                  data-scale-btn="linear"
                  class={"rdv-scale-btn" + (scale === "linear" ? " is-active" : "")}
                  onClick={() => setScale("linear")}
                >
                  Linear
                </button>
              </div>
            </div>

            <div class="rdv-chart-canvas">
              <TrajectoryDiffChart
                analysis={analysis}
                scale={scale}
                onOpenComparison={onOpenComparison}
              />
            </div>

            <div class="rdv-provenance-bar">
              <span>{analysis.provenanceNote}</span>
              <span
                class={
                  "rdv-provenance-stamp" +
                  (analysis.usesIllustrativeEnvelope ? " rdv-provenance-stamp--est" : "")
                }
              >
                {analysis.hasRecordedAct1
                  ? "Recorded daily Act I & II"
                  : analysis.hasRecordedAct2Daily
                    ? "Recorded daily Act II"
                    : "Corpus endpoints"}
              </span>
            </div>
          </div>

          {/* Quick-Jump Milestone Doors */}
          <div class="rdv-milestones" aria-label="Step inside milestone days">
            {milestoneButtons.map((m) => (
              <button
                key={`${m.kind}-${m.day}`}
                type="button"
                data-milestone-day={m.day}
                data-milestone-kind={m.kind}
                class={"rdv-milestone-btn" + (m.isAct2 ? " rdv-milestone-btn--act2" : "")}
                onClick={() => onOpenComparison(analysis.runA.runId, analysis.runB.runId, m.day)}
              >
                <span>{m.label}</span>
                <span class="rdv-milestone-day">D{m.day} →</span>
              </button>
            ))}
          </div>

          {/* Tabular IBM Plex Mono Delta Ledger */}
          <div class="rdv-table-section">
            <table class="rdv-table" aria-label="Trajectory comparison table">
              <thead>
                <tr>
                  <th scope="col">Milestone</th>
                  <th scope="col">{analysis.runA.runId}</th>
                  <th scope="col">{analysis.runB.runId}</th>
                  <th scope="col" class="is-right">Delta (A vs B)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">Model &amp; setup</th>
                  <td class="rdv-mono">
                    {analysis.runA.modelShort} · N={analysis.runA.agents} · s{analysis.runA.seed}
                  </td>
                  <td class="rdv-mono">
                    {analysis.runB.modelShort} · N={analysis.runB.agents} · s{analysis.runB.seed}
                  </td>
                  <td class="rdv-mono is-right rdv-muted">
                    {analysis.isSiblingPair ? "Sibling seeds" : analysis.sameTeamSize ? `Matched N=${analysis.runA.agents}` : `N=${analysis.runA.agents} vs ${analysis.runB.agents}`}
                  </td>
                </tr>

                <tr>
                  <th scope="row">
                    <button
                      type="button"
                      class="rdv-row-door rdv-row-door--act2"
                      onClick={() => onOpenComparison(analysis.runA.runId, analysis.runB.runId, 100)}
                    >
                      Day 100 · Minds go quiet →
                    </button>
                  </th>
                  <td
                    class={"rdv-mono" + (analysis.day100.leader === "A" ? " rdv-dawn-ink" : "")}
                    title={formatDiffScore(analysis.day100.scoreA, { exact: true })}
                  >
                    {formatDiffScore(analysis.day100.scoreA)}
                    <span class="rdv-cell-sub">{formatDiffScore(analysis.runA.day100PerAgent)}/agent</span>
                  </td>
                  <td
                    class={"rdv-mono" + (analysis.day100.leader === "B" ? " rdv-lapis-ink" : "")}
                    title={formatDiffScore(analysis.day100.scoreB, { exact: true })}
                  >
                    {formatDiffScore(analysis.day100.scoreB)}
                    <span class="rdv-cell-sub">{formatDiffScore(analysis.runB.day100PerAgent)}/agent</span>
                  </td>
                  <td class="rdv-mono is-right">
                    {fmtSignedDiff(analysis.day100.diffAB)}
                    <span class="rdv-cell-sub">{formatDiffRatio(analysis.day100.ratioAB)}</span>
                  </td>
                </tr>

                {analysis.primaryCrossover && (
                  <tr>
                    <th scope="row">
                      <button
                        type="button"
                        class="rdv-row-door"
                        onClick={() =>
                          onOpenComparison(
                            analysis.runA.runId,
                            analysis.runB.runId,
                            analysis.primaryCrossover!.day,
                          )
                        }
                      >
                        {analysis.primaryCrossover.isEstimated
                          ? `Est. crossover · Day ${analysis.primaryCrossover.day} →`
                          : `Crossover · Day ${analysis.primaryCrossover.day} →`}
                      </button>
                    </th>
                    <td
                      class={"rdv-mono" + (analysis.primaryCrossover.overtakingSide === "A" ? " rdv-dawn-ink" : "")}
                      title={formatDiffScore(analysis.primaryCrossover.scoreA, { exact: true })}
                    >
                      {formatDiffScore(analysis.primaryCrossover.scoreA)}
                    </td>
                    <td
                      class={"rdv-mono" + (analysis.primaryCrossover.overtakingSide === "B" ? " rdv-lapis-ink" : "")}
                      title={formatDiffScore(analysis.primaryCrossover.scoreB, { exact: true })}
                    >
                      {formatDiffScore(analysis.primaryCrossover.scoreB)}
                    </td>
                    <td class="rdv-mono is-right">
                      {fmtSignedDiff(analysis.primaryCrossover.scoreA - analysis.primaryCrossover.scoreB)}
                      <span class="rdv-cell-sub">
                        {analysis.primaryCrossover.overtakingSide === "A" ? "A overtakes" : "B overtakes"}
                      </span>
                    </td>
                  </tr>
                )}

                {primaryRev && (
                  <tr>
                    <th scope="row">
                      <button
                        type="button"
                        class="rdv-row-door rdv-row-door--act2"
                        onClick={() =>
                          onOpenComparison(analysis.runA.runId, analysis.runB.runId, primaryRev.peakDay)
                        }
                      >
                        Reversal · Day {primaryRev.peakDay} → {primaryRev.endDay} →
                      </button>
                    </th>
                    <td class={"rdv-mono" + (primaryRev.side === "A" ? " rdv-act2-ink" : "")}>
                      {primaryRev.side === "A"
                        ? `${formatDiffScore(primaryRev.peakScore)} → ${formatDiffScore(primaryRev.endScore)}`
                        : formatDiffScore(sampleScoreAtDay(analysis.runA.points, primaryRev.peakDay)?.score)}
                    </td>
                    <td class={"rdv-mono" + (primaryRev.side === "B" ? " rdv-act2-ink" : "")}>
                      {primaryRev.side === "B"
                        ? `${formatDiffScore(primaryRev.peakScore)} → ${formatDiffScore(primaryRev.endScore)}`
                        : formatDiffScore(sampleScoreAtDay(analysis.runB.points, primaryRev.peakDay)?.score)}
                    </td>
                    <td class="rdv-mono is-right rdv-act2-ink">
                      -{formatDiffScore(primaryRev.dropAbs)}
                      <span class="rdv-cell-sub">-{(primaryRev.dropPct * 100).toFixed(2)}% pullback</span>
                    </td>
                  </tr>
                )}

                {primaryStall && (
                  <tr>
                    <th scope="row">
                      <button
                        type="button"
                        class="rdv-row-door rdv-row-door--act2"
                        onClick={() =>
                          onOpenComparison(analysis.runA.runId, analysis.runB.runId, primaryStall.stallDay)
                        }
                      >
                        Verified stall · Day {primaryStall.stallDay} →
                      </button>
                    </th>
                    <td class={"rdv-mono" + (primaryStall.side === "A" ? " rdv-act2-ink" : "")}>
                      {primaryStall.side === "A"
                        ? `${formatDiffScore(primaryStall.stallScore)} (${formatDiffMultiple(primaryStall.multipleAtStall)})`
                        : formatDiffScore(sampleScoreAtDay(analysis.runA.points, primaryStall.stallDay)?.score)}
                    </td>
                    <td class={"rdv-mono" + (primaryStall.side === "B" ? " rdv-act2-ink" : "")}>
                      {primaryStall.side === "B"
                        ? `${formatDiffScore(primaryStall.stallScore)} (${formatDiffMultiple(primaryStall.multipleAtStall)})`
                        : formatDiffScore(sampleScoreAtDay(analysis.runB.points, primaryStall.stallDay)?.score)}
                    </td>
                    <td class="rdv-mono is-right">
                      {formatDiffRatio(analysis.sharedEndDay.ratioAB)}
                      <span class="rdv-cell-sub">at Day {primaryStall.stallDay}</span>
                    </td>
                  </tr>
                )}

                <tr>
                  <th scope="row">
                    <button
                      type="button"
                      class="rdv-row-door"
                      onClick={() =>
                        onOpenComparison(analysis.runA.runId, analysis.runB.runId, analysis.maxDay)
                      }
                    >
                      Final recorded score →
                    </button>
                  </th>
                  <td
                    class={"rdv-mono" + (analysis.terminal.leader === "A" ? " rdv-dawn-ink" : "")}
                    title={formatDiffScore(analysis.terminal.endScoreA, { exact: true })}
                  >
                    {formatDiffScore(analysis.terminal.endScoreA)}
                    <span class="rdv-cell-sub">Day {analysis.terminal.endDayA}</span>
                  </td>
                  <td
                    class={"rdv-mono" + (analysis.terminal.leader === "B" ? " rdv-lapis-ink" : "")}
                    title={formatDiffScore(analysis.terminal.endScoreB, { exact: true })}
                  >
                    {formatDiffScore(analysis.terminal.endScoreB)}
                    <span class="rdv-cell-sub">Day {analysis.terminal.endDayB}</span>
                  </td>
                  <td class="rdv-mono is-right">
                    {fmtSignedDiff(analysis.terminal.diffAB)}
                    <span class="rdv-cell-sub">{formatDiffRatio(analysis.terminal.ratioAB)}</span>
                  </td>
                </tr>

                <tr>
                  <th scope="row">Act II multiple &amp; regime</th>
                  <td class="rdv-mono">
                    {formatDiffMultiple(analysis.runA.act2Multiple)}
                    <span class="rdv-cell-sub">
                      {formatRegimeLabel(analysis.runA.act2Regime)}
                      {analysis.runA.act2AccelRatio !== null ? ` · ${analysis.runA.act2AccelRatio.toFixed(2)}×` : ""}
                    </span>
                  </td>
                  <td class="rdv-mono">
                    {formatDiffMultiple(analysis.runB.act2Multiple)}
                    <span class="rdv-cell-sub">
                      {formatRegimeLabel(analysis.runB.act2Regime)}
                      {analysis.runB.act2AccelRatio !== null ? ` · ${analysis.runB.act2AccelRatio.toFixed(2)}×` : ""}
                    </span>
                  </td>
                  <td class="rdv-mono is-right">
                    {formatDiffRatio(analysis.terminal.multipleRatioAB)}
                    <span class="rdv-cell-sub">multiple ratio</span>
                  </td>
                </tr>

                <tr>
                  <th scope="row">Compute surplus / agent</th>
                  <td class="rdv-mono">
                    {analysis.runA.computeSurplusPerAgent !== null
                      ? `${analysis.runA.computeSurplusPerAgent.toFixed(1)} cr`
                      : "n/a"}
                  </td>
                  <td class="rdv-mono">
                    {analysis.runB.computeSurplusPerAgent !== null
                      ? `${analysis.runB.computeSurplusPerAgent.toFixed(1)} cr`
                      : "n/a"}
                  </td>
                  <td class="rdv-mono is-right">
                    {fmtSignedCredits(
                      analysis.runA.computeSurplusPerAgent !== null &&
                        analysis.runB.computeSurplusPerAgent !== null
                        ? analysis.runA.computeSurplusPerAgent - analysis.runB.computeSurplusPerAgent
                        : null,
                    )}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
