/**
 * Project ERiDU — Interactive Seed Variance & Sibling Divergence Matrix View
 * (`research/diff/seed-variance-view.tsx`, v12.3.0)
 *
 * Dawn-themed Archival Parchment / Nocturnal Folio matrix showing within-model
 * seed spread across identical team sizes N in `CORPUS_RUN_SNAPSHOT`:
 *   - Model x N heatmap cells displaying Max/Min spread ratio, CV, or IQR
 *   - Interactive cell inspector with horizontal Q1..Q3 whisker SVG & seed chips
 *   - Ranked sibling divergence ledger highlighting Act II rank inversions
 *   - 1-click `onOpenPair(runA, runB)` doors opening any sibling pair in `RunDiffView`
 */

import { useEffect, useMemo, useState } from "preact/hooks";
import { LabIcon } from "../../ui/lab-brand";
import {
  CORPUS_RUN_SNAPSHOT,
  type EvalCorpusLike,
  type EvalFramingFilter,
} from "../eval-comparison";
import { formatRegimeLabel } from "./run-diff-model";
import {
  buildSeedVarianceMatrix,
  formatCvPercent,
  formatSpreadRatio,
  formatVarianceValue,
  type SeedVarianceCell,
  type SeedVarianceMetric,
} from "./seed-variance-matrix";
import "./seed-variance-view.css";

export type CellStatMode = "spreadRatio" | "cv" | "iqr";

export interface SeedVarianceViewProps {
  /** Optional corpus document (defaults to the test-locked 199-run `CORPUS_RUN_SNAPSHOT`). */
  corpus?: EvalCorpusLike;
  /** Initial evaluated metric (defaults to `"act2Multiple"`). */
  initialMetric?: SeedVarianceMetric;
  /** Initial framing filter (defaults to `"standard"`). */
  initialFraming?: EvalFramingFilter;
  /** Initial cell statistic mode (defaults to `"spreadRatio"`). */
  initialStatMode?: CellStatMode;
  /** Theme hint for lab emblems (auto-detects `[data-theme="dark"]` when omitted). */
  theme?: "light" | "dark";
  /** 1-click door opening any sibling pair `(runA, runB)` inside `RunDiffView`. */
  onOpenPair: (runA: string, runB: string) => void;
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

function formatCellPrimary(cell: SeedVarianceCell, mode: CellStatMode): string {
  if (mode === "cv") return formatCvPercent(cell.cv);
  if (mode === "iqr") return formatVarianceValue(cell.iqr, cell.metric);
  return formatSpreadRatio(cell.spreadRatio);
}

function CellWhiskerStrip({ cell }: { cell: SeedVarianceCell }) {
  const W = 540;
  const H = 56;
  const padL = 16;
  const padR = 16;
  const trackY = 26;
  const plotW = W - padL - padR;

  const minVal = cell.minRun.value;
  const maxVal = cell.maxRun.value;
  const useLog = minVal > 0 && maxVal / Math.max(1e-6, minVal) >= 4;

  const xOf = (val: number) => {
    if (maxVal <= minVal) return padL + plotW / 2;
    const t = useLog
      ? (Math.log10(Math.max(minVal, val)) - Math.log10(minVal)) /
        Math.max(1e-9, Math.log10(maxVal) - Math.log10(minVal))
      : (val - minVal) / (maxVal - minVal);
    return padL + Math.max(0, Math.min(1, t)) * plotW;
  };

  const xMin = xOf(minVal);
  const xMax = xOf(maxVal);
  const xQ1 = cell.q1 !== null ? xOf(cell.q1) : xMin;
  const xQ3 = cell.q3 !== null ? xOf(cell.q3) : xMax;
  const xMed = xOf(cell.median);

  return (
    <svg
      class="svm-whisker-svg"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Sibling distribution for ${cell.modelKey} at N=${cell.n}: min ${formatVarianceValue(minVal, cell.metric)}, median ${formatVarianceValue(cell.median, cell.metric)}, max ${formatVarianceValue(maxVal, cell.metric)}`}
    >
      <line x1={padL} y1={trackY} x2={W - padR} y2={trackY} class="svm-whisker-track" />
      <line x1={xMin} y1={trackY} x2={xMax} y2={trackY} class="svm-whisker-line" />
      <line x1={xMin} y1={trackY - 6} x2={xMin} y2={trackY + 6} class="svm-whisker-line" />
      <line x1={xMax} y1={trackY - 6} x2={xMax} y2={trackY + 6} class="svm-whisker-line" />

      {cell.iqr !== null && (
        <rect
          x={Math.min(xQ1, xQ3)}
          y={trackY - 7}
          width={Math.max(3, Math.abs(xQ3 - xQ1))}
          height={14}
          rx={2}
          class="svm-whisker-iqr"
        />
      )}

      <line x1={xMed} y1={trackY - 9} x2={xMed} y2={trackY + 9} class="svm-whisker-median" />

      {cell.runs.map((run) => {
        const cx = xOf(run.value);
        const cls =
          run.runId === cell.maxRun.runId
            ? "svm-whisker-dot svm-whisker-dot--max"
            : run.runId === cell.minRun.runId
              ? "svm-whisker-dot svm-whisker-dot--min"
              : "svm-whisker-dot";
        return (
          <circle key={run.runId} cx={cx} cy={trackY} r={4} class={cls}>
            <title>
              {`${run.runId} (seed ${run.seed}): ${formatVarianceValue(run.value, cell.metric)}`}
            </title>
          </circle>
        );
      })}

      <text x={padL} y={H - 5} text-anchor="start" class="svm-whisker-label">
        Min {formatVarianceValue(minVal, cell.metric)} ({cell.minRun.runId})
      </text>
      <text x={W - padR} y={H - 5} text-anchor="end" class="svm-whisker-label">
        Max {formatVarianceValue(maxVal, cell.metric)} ({cell.maxRun.runId})
      </text>
    </svg>
  );
}

export function SeedVarianceView({
  corpus,
  initialMetric = "act2Multiple",
  initialFraming = "standard",
  initialStatMode = "spreadRatio",
  theme,
  onOpenPair,
  onClose,
}: SeedVarianceViewProps) {
  const [metric, setMetric] = useState<SeedVarianceMetric>(initialMetric);
  const [framing, setFraming] = useState<EvalFramingFilter>(initialFraming);
  const [statMode, setStatMode] = useState<CellStatMode>(initialStatMode);
  const [selectedCellKey, setSelectedCellKey] = useState<string>("GPT-6.2 Astra|3");
  const [onlyRankFlips, setOnlyRankFlips] = useState<boolean>(false);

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

  const effectiveCorpus = useMemo<EvalCorpusLike>(
    () => corpus ?? { runs: CORPUS_RUN_SNAPSHOT },
    [corpus],
  );

  const matrix = useMemo(
    () => buildSeedVarianceMatrix(effectiveCorpus, { metric, framing }),
    [effectiveCorpus, metric, framing],
  );

  const selectedCell = useMemo<SeedVarianceCell | null>(() => {
    const exact = matrix.pairedCells.find((c) => c.key === selectedCellKey);
    return exact ?? matrix.summary.maxSpreadCell ?? null;
  }, [matrix, selectedCellKey]);

  const visibleDivergences = useMemo(
    () =>
      onlyRankFlips
        ? matrix.topDivergences.filter((d) => d.rankFlippedInAct2)
        : matrix.topDivergences,
    [matrix.topDivergences, onlyRankFlips],
  );

  const isAct2Metric = metric !== "day100";

  const metricTabs: ReadonlyArray<{ id: SeedVarianceMetric; label: string }> = [
    { id: "act2Multiple", label: "Act II multiple" },
    { id: "day100", label: "Day 100 score" },
    { id: "act2Final", label: "Act II final" },
  ];

  const statModes: ReadonlyArray<{ id: CellStatMode; label: string }> = [
    { id: "spreadRatio", label: "Max/Min" },
    { id: "cv", label: "CV" },
    { id: "iqr", label: "IQR" },
  ];

  const framingTabs: ReadonlyArray<{ id: EvalFramingFilter; label: string }> = [
    { id: "standard", label: "Standard" },
    { id: "contrib", label: "Cooperative" },
    { id: "all", label: "All runs" },
  ];

  return (
    <section class="svm-panel" aria-label="Seed variance and sibling divergence matrix">
      <header class="svm-head">
        <div class="svm-head-copy">
          <h2 class="svm-title">Seed variance matrix</h2>
          <p class="svm-subtitle">
            Within-model sibling spread at identical team size N. Click any cell to inspect CV, IQR, and open its extreme pair
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            class="svm-close-btn"
            onClick={onClose}
            aria-label="Close seed variance matrix"
            title="Close (Esc)"
          >
            ×
          </button>
        )}
      </header>

      {/* Controls: Metric, Display Stat (Max/Min, CV, IQR), Framing */}
      <div class="svm-controls">
        <div class="svm-control-row">
          <div class="svm-tab-group" role="tablist" aria-label="Variance metric">
            {metricTabs.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={metric === t.id}
                data-metric-tab={t.id}
                class={"svm-tab" + (metric === t.id ? " is-active" : "")}
                onClick={() => setMetric(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div class="svm-seg-group" role="group" aria-label="Cell spread statistic">
            {statModes.map((m) => (
              <button
                key={m.id}
                type="button"
                aria-pressed={statMode === m.id}
                data-stat-mode={m.id}
                class={"svm-seg-btn" + (statMode === m.id ? " is-active" : "")}
                onClick={() => setStatMode(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div class="svm-tab-group" role="tablist" aria-label="Prompt framing filter">
          {framingTabs.map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={framing === f.id}
              data-framing-tab={f.id}
              class={"svm-tab" + (framing === f.id ? " is-active" : "")}
              onClick={() => setFraming(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div class="svm-body">
        {/* Matrix-Wide KPI Strip */}
        <div class="svm-summary" aria-label="Seed variance summary">
          <div class="svm-stat">
            <span class="svm-stat-key">Paired sibling cells</span>
            <span class="svm-stat-val" data-summary-paired-cells>
              {matrix.summary.pairedCellCount} cells
            </span>
            <span class="svm-stat-sub">
              {matrix.summary.totalRunsIncluded} runs · {matrix.summary.totalModels} models
            </span>
          </div>

          <div class="svm-stat">
            <span class="svm-stat-key">Median Max/Min</span>
            <span class="svm-stat-val svm-stat-val--dawn">
              {formatSpreadRatio(matrix.summary.medianSpreadRatio)}
            </span>
            <span class="svm-stat-sub">across paired (model, N)</span>
          </div>

          <div class="svm-stat">
            <span class="svm-stat-key">Median CV</span>
            <span class="svm-stat-val">{formatCvPercent(matrix.summary.medianCv)}</span>
            <span class="svm-stat-sub">sample SD ÷ mean</span>
          </div>

          <div class="svm-stat">
            <span class="svm-stat-key">Act II rank flips</span>
            <span class="svm-stat-val svm-stat-val--act2">
              {matrix.summary.rankFlipCellCount} cells
            </span>
            <span class="svm-stat-sub">
              {matrix.summary.maxSpreadCell
                ? `Peak ${formatSpreadRatio(matrix.summary.maxSpreadCell.spreadRatio)} (${matrix.summary.maxSpreadCell.modelShort} N=${matrix.summary.maxSpreadCell.n})`
                : "No paired cells"}
            </span>
          </div>
        </div>

        {/* Model x N Heatmap Matrix */}
        <div class="svm-matrix-wrap">
          <table class="svm-matrix" aria-label="Model by team size seed variance matrix">
            <thead>
              <tr>
                <th scope="col" class="svm-col-model">Model</th>
                {matrix.ns.map((n) => (
                  <th key={n} scope="col">N={n}</th>
                ))}
                <th scope="col" class="svm-col-summary">Row median</th>
              </tr>
            </thead>
            <tbody>
              {matrix.rows.map((row) => (
                <tr key={row.modelKey} data-model-row={row.modelKey}>
                  <th scope="row" class="svm-model-th">
                    <span class="svm-model-id">
                      <LabIcon labId={row.labId} size={14} isDark={isDark} />
                      <span class="svm-model-copy">
                        <span class="svm-model-name">{row.displayName}</span>
                        <span class="svm-model-meta">
                          n={row.totalRuns} · {row.pairedCellCount} paired
                        </span>
                      </span>
                    </span>
                  </th>

                  {matrix.ns.map((n) => {
                    const cell = row.cellsByN[n] ?? null;
                    if (!cell) {
                      return (
                        <td key={n} class="svm-cell-td">
                          <span class="svm-cell-empty" aria-label="No runs">·</span>
                        </td>
                      );
                    }
                    if (cell.count < 2 || !cell.extremePair) {
                      return (
                        <td key={n} class="svm-cell-td">
                          <span
                            class="svm-cell-single"
                            title={`${row.displayName} N=${n}: single recorded run (${cell.minRun.runId})`}
                          >
                            <span>{formatVarianceValue(cell.minRun.value, cell.metric)}</span>
                            <span>n=1</span>
                          </span>
                        </td>
                      );
                    }
                    const isSelected = selectedCell?.key === cell.key;
                    const tierCls = `svm-tier--${cell.intensityTier}` + (isAct2Metric ? " is-act2" : "");
                    return (
                      <td key={n} class="svm-cell-td">
                        <button
                          type="button"
                          data-cell-key={cell.key}
                          aria-pressed={isSelected}
                          class={"svm-cell-btn " + tierCls + (isSelected ? " is-selected" : "")}
                          title={`${row.displayName} N=${n} (n=${cell.count}): Max/Min ${formatSpreadRatio(cell.spreadRatio)}, CV ${formatCvPercent(cell.cv)}, IQR ${formatVarianceValue(cell.iqr, cell.metric)} · ${cell.extremePair.runIdA} vs ${cell.extremePair.runIdB}`}
                          onClick={() => setSelectedCellKey(cell.key)}
                        >
                          <span class="svm-cell-val">{formatCellPrimary(cell, statMode)}</span>
                          <span class="svm-cell-meta">
                            <span>n={cell.count}</span>
                            {cell.hasAct2RankFlip && (
                              <span class="svm-flip-mark" title="Act II sibling rank flip">⇄</span>
                            )}
                          </span>
                        </button>
                      </td>
                    );
                  })}

                  <td class="svm-row-summary">
                    <span>{formatSpreadRatio(row.medianSpreadRatio)}</span>
                    <span class="svm-row-summary-sub">CV {formatCvPercent(row.medianCv)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div class="svm-legend-bar">
            <div class="svm-legend-items">
              <span class="svm-legend-item">
                <span class="svm-swatch svm-tier--1" aria-hidden="true" />
                &lt;1.5×
              </span>
              <span class="svm-legend-item">
                <span class="svm-swatch svm-tier--2" aria-hidden="true" />
                1.5 to 2.5×
              </span>
              <span class="svm-legend-item">
                <span class="svm-swatch svm-tier--3" aria-hidden="true" />
                2.5 to 5×
              </span>
              <span class="svm-legend-item">
                <span class={"svm-swatch svm-tier--4" + (isAct2Metric ? " is-act2" : "")} aria-hidden="true" />
                ≥5×
              </span>
              <span class="svm-legend-item">
                <span class="svm-flip-mark" aria-hidden="true">⇄</span>
                Act II rank flip
              </span>
            </div>
            <span>n=1 cells shown honestly without variance</span>
          </div>
        </div>

        {/* Selected Cell Inspector + 1-Click Open Pair CTA */}
        {selectedCell && selectedCell.extremePair && (
          <div class="svm-inspector" data-selected-cell={selectedCell.key} aria-label="Selected cell detail">
            <div class="svm-inspector-head">
              <div class="svm-inspector-title-wrap">
                <h3 class="svm-inspector-title">
                  <LabIcon labId={selectedCell.labId} size={15} isDark={isDark} />
                  <span>
                    {selectedCell.modelKey} · N={selectedCell.n}
                  </span>
                </h3>
                <span class="svm-inspector-sub">
                  n={selectedCell.count} sibling runs ({selectedCell.distinctSeeds} world{" "}
                  {selectedCell.distinctSeeds === 1 ? "seed" : "seeds"})
                  {selectedCell.hasAct2RankFlip ? " · Act II rank flip detected" : ""}
                </span>
              </div>

              <button
                type="button"
                class="svm-open-pair-cta"
                data-action="open-selected-pair"
                onClick={() =>
                  onOpenPair(selectedCell.extremePair!.runIdA, selectedCell.extremePair!.runIdB)
                }
              >
                <span>Open pair in trajectory diff</span>
                <span class="svm-open-pair-cta-sub">
                  {selectedCell.extremePair.runIdA} vs {selectedCell.extremePair.runIdB}
                </span>
              </button>
            </div>

            <div class="svm-inspector-stats">
              <div class="svm-istat">
                <span class="svm-istat-k">Max / Min spread</span>
                <span class="svm-istat-v">{formatSpreadRatio(selectedCell.spreadRatio)}</span>
              </div>
              <div class="svm-istat">
                <span class="svm-istat-k">CV (sample SD ÷ mean)</span>
                <span class="svm-istat-v">{formatCvPercent(selectedCell.cv)}</span>
              </div>
              <div class="svm-istat">
                <span class="svm-istat-k">IQR (Q3 − Q1)</span>
                <span class="svm-istat-v">
                  {formatVarianceValue(selectedCell.iqr, selectedCell.metric)}
                </span>
              </div>
              <div class="svm-istat">
                <span class="svm-istat-k">Median</span>
                <span class="svm-istat-v">
                  {formatVarianceValue(selectedCell.median, selectedCell.metric)}
                </span>
              </div>
            </div>

            <div class="svm-whisker-wrap">
              <CellWhiskerStrip cell={selectedCell} />
            </div>

            <div class="svm-seed-list" aria-label="Individual sibling runs in cell">
              {selectedCell.runs.map((run) => {
                const isTop = run.runId === selectedCell.maxRun.runId;
                return (
                  <button
                    key={run.runId}
                    type="button"
                    class="svm-seed-chip"
                    disabled={isTop}
                    data-seed-run={run.runId}
                    title={
                      isTop
                        ? `${run.runId} is the highest sibling in this cell`
                        : `Compare ${selectedCell.maxRun.runId} vs ${run.runId} in trajectory diff`
                    }
                    onClick={() => onOpenPair(selectedCell.maxRun.runId, run.runId)}
                  >
                    <span>{run.runId}</span>
                    <span class="svm-seed-chip-val">
                      {formatVarianceValue(run.value, selectedCell.metric)}
                    </span>
                    {!isTop && <span aria-hidden="true">→</span>}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Top Sibling Divergences Ledger (1-Click Doors) */}
        <div class="svm-ledger-section">
          <div class="svm-ledger-head">
            <h3 class="svm-ledger-title">Matched-N sibling divergences</h3>
            <button
              type="button"
              aria-pressed={onlyRankFlips}
              data-action="toggle-rank-flips"
              class={"svm-flip-filter" + (onlyRankFlips ? " is-active" : "")}
              onClick={() => setOnlyRankFlips((v) => !v)}
            >
              Rank flips only ({matrix.summary.rankFlipCellCount})
            </button>
          </div>

          <div class="svm-ledger-wrap">
            <table class="svm-ledger" aria-label="Ranked sibling divergences">
              <thead>
                <tr>
                  <th scope="col">Model &amp; N</th>
                  <th scope="col">High sibling</th>
                  <th scope="col">Low sibling</th>
                  <th scope="col" class="is-right">Max/Min</th>
                  <th scope="col" class="is-right">CV</th>
                  <th scope="col" class="is-right">IQR</th>
                  <th scope="col" class="is-right">Compare</th>
                </tr>
              </thead>
              <tbody>
                {visibleDivergences.map((div) => (
                  <tr key={div.cellKey} data-divergence-row={div.cellKey}>
                    <td>
                      <span class="svm-model-id">
                        <LabIcon labId={div.labId} size={12} isDark={isDark} />
                        <span>
                          {div.modelShort} · N={div.agents}
                        </span>
                      </span>
                      <span class="svm-sub">
                        n={div.cellCount}
                        {div.rankFlippedInAct2 ? " · Act II flip" : ""}
                      </span>
                    </td>
                    <td class="svm-mono">
                      {div.runIdA}
                      <span class="svm-sub">
                        {formatVarianceValue(div.valueA, metric)} · {formatRegimeLabel(div.act2RegimeA)}
                      </span>
                    </td>
                    <td class="svm-mono">
                      {div.runIdB}
                      <span class="svm-sub">
                        {formatVarianceValue(div.valueB, metric)} · {formatRegimeLabel(div.act2RegimeB)}
                      </span>
                    </td>
                    <td
                      class={
                        "svm-mono is-right " +
                        (isAct2Metric && div.spreadRatio >= 5
                          ? "svm-spread-act2"
                          : "svm-spread-accent")
                      }
                    >
                      {formatSpreadRatio(div.spreadRatio)}
                    </td>
                    <td class="svm-mono is-right">{formatCvPercent(div.cv)}</td>
                    <td class="svm-mono is-right">{formatVarianceValue(div.iqr, metric)}</td>
                    <td class="is-right">
                      <button
                        type="button"
                        class="svm-diff-btn"
                        data-open-pair={`${div.runIdA}|${div.runIdB}`}
                        onClick={() => onOpenPair(div.runIdA, div.runIdB)}
                      >
                        Diff pair →
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <p class="svm-honesty-note">
          {isAct2Metric
            ? "Act II records score only across Days 100 to 400 (zero model calls); city layout stays as built on Day 100."
            : "Day 100 scores come directly from the 199-world archive; CV uses Bessel-corrected sample standard deviation (n−1)."}
        </p>
      </div>
    </section>
  );
}
