/**
 * Project ERiDU — Side-by-Side Model Eval Comparator Drawer (`research/model-eval-drawer.tsx`, v12.3.0)
 *
 * Dawn-themed Archival Parchment / Nocturnal Folio side-by-side model comparator:
 *   - Selectable Model A vs Model B across all 9 corpus models + Standard/Cooperative/All framing
 *   - Matched-seed win rate & geometric mean score ratio
 *   - Inline SVG log-scale scaling comparison sparkline across N ∈ {1, 2, 3, 5, 10, 20}
 *   - Tabular IBM Plex Mono comparison ledger with clickable doors to best, median, peak, and matched runs
 */

import { useEffect, useMemo, useState } from "preact/hooks";
import { fmtStat } from "../brand";
import { LabIcon } from "../ui/lab-brand";
import {
  CORPUS_RUN_SNAPSHOT,
  EVAL_SCALING_NS,
  compareModels,
  listComparableModels,
  type EvalCorpusLike,
  type EvalFramingFilter,
  type EvalModelProfile,
  type EvalRunRef,
} from "./eval-comparison";
import type { ModelRegimeMix } from "./model-cards-data";
import "./model-eval-drawer.css";

export interface ModelEvalDrawerProps {
  /** Optional corpus document (defaults to the test-locked 199-run CORPUS_RUN_SNAPSHOT). */
  corpus?: EvalCorpusLike;
  /** Initial Model A key (defaults to "GPT-6.2 Astra"). */
  initialModelA?: string;
  /** Initial Model B key (defaults to "GPT-6.2 Sol"). */
  initialModelB?: string;
  /** Initial framing filter (defaults to "standard"). */
  initialFraming?: EvalFramingFilter;
  /** Theme hint for lab emblems (auto-detects [data-theme="dark"] when omitted). */
  theme?: "light" | "dark";
  /** Click handler opening any referenced run ID directly in the 3D viewer. */
  onOpenRun: (runId: string) => void;
  /** Optional handler opening Atlas filtered to a model's cities. */
  onOpenModelCities?: (modelKey: string) => void;
  /** Optional close handler (renders close button and binds Escape). */
  onClose?: () => void;
}

type SparkMetric = "perAgent" | "total";

function detectDarkTheme(propTheme?: "light" | "dark"): boolean {
  if (propTheme === "dark") return true;
  if (propTheme === "light") return false;
  if (typeof document === "undefined") return false;
  const themed = document.querySelector("[data-theme]");
  return themed?.getAttribute("data-theme") === "dark";
}

function fmtRatio(ratio: number | null): string {
  if (ratio === null || !Number.isFinite(ratio)) return "—";
  if (ratio >= 10) return `${ratio.toFixed(1)}×`;
  return `${ratio.toFixed(2)}×`;
}

function fmtSignedPp(diff: number | null): string {
  if (diff === null || !Number.isFinite(diff)) return "—";
  const pp = diff * 100;
  const sign = pp > 0 ? "+" : "";
  return `${sign}${pp.toFixed(1)} pp`;
}

function fmtSignedCredits(diff: number | null): string {
  if (diff === null || !Number.isFinite(diff)) return "—";
  const sign = diff > 0 ? "+" : "";
  return `${sign}${diff.toFixed(1)} cr`;
}

function fmtPct(ratio: number | null): string {
  if (ratio === null || !Number.isFinite(ratio)) return "—";
  return `${(ratio * 100).toFixed(1)}%`;
}

function RegimeMiniBar({ regimes }: { regimes: ModelRegimeMix }) {
  const segs = [
    { key: "accel", label: "accelerating", short: "accel", count: regimes.accelerating, cls: "med-reg--accel" },
    { key: "linear", label: "near-linear", short: "linear", count: regimes.nearLinear, cls: "med-reg--linear" },
    { key: "decel", label: "decelerating", short: "decel", count: regimes.decelerating, cls: "med-reg--decel" },
    { key: "stall", label: "stalled", short: "stall", count: regimes.stalled, cls: "med-reg--stall" },
    { key: "rev", label: "reversal", short: "rev", count: regimes.reversal, cls: "med-reg--rev" },
  ].filter((s) => s.count > 0);

  const aria =
    regimes.total > 0
      ? `Act II regimes (n=${regimes.total}): ${segs.map((s) => `${s.count} ${s.label}`).join(", ")}`
      : "No Act II continuations (n=0)";

  return (
    <div class="med-regime-cell">
      <div class="med-regime-bar" role="img" aria-label={aria} title={aria}>
        {regimes.total > 0 ? (
          segs.map((s) => (
            <span key={s.key} class={`med-reg-seg ${s.cls}`} style={{ flexGrow: s.count }} />
          ))
        ) : (
          <span class="med-reg-seg med-reg--empty" style={{ flexGrow: 1 }} />
        )}
      </div>
      <span class="med-regime-sub">
        {segs.length > 0 ? segs.map((s) => `${s.count} ${s.short}`).join(" · ") : "n=0"}
      </span>
    </div>
  );
}

function RunLinkCell({
  run,
  valueText,
  onOpenRun,
  accent,
}: {
  run: EvalRunRef | null;
  valueText?: string;
  onOpenRun: (runId: string) => void;
  accent?: "a" | "b";
}) {
  if (!run) return <span class="med-muted">—</span>;
  return (
    <button
      type="button"
      class={"med-run-door" + (accent ? ` med-run-door--${accent}` : "")}
      title={`Open ${run.runId} (N=${run.agents}, seed ${run.seed}, ${run.framing === "contrib" ? "cooperative" : "standard"})`}
      onClick={() => onOpenRun(run.runId)}
    >
      <span class="med-run-val">{valueText ?? fmtStat(run.score)}</span>
      <span class="med-run-id">
        N={run.agents} · {run.runId}
      </span>
    </button>
  );
}

function ScalingSparkline({
  modelA,
  modelB,
  metric,
  onOpenRun,
}: {
  modelA: EvalModelProfile;
  modelB: EvalModelProfile;
  metric: SparkMetric;
  onOpenRun: (runId: string) => void;
}) {
  const W = 540;
  const H = 166;
  const padL = 48;
  const padR = 18;
  const padT = 16;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const valOf = (pt: { medianPerAgent: number; medianScore: number }) =>
    metric === "perAgent" ? pt.medianPerAgent : pt.medianScore;

  const allVals = [
    ...modelA.scalingCurve.map(valOf),
    ...modelB.scalingCurve.map(valOf),
  ].filter((v) => v > 0 && Number.isFinite(v));

  if (allVals.length === 0) {
    return (
      <div class="med-spark-empty">
        No complete Day 100 runs in this framing to plot a scaling curve.
      </div>
    );
  }

  const minPow = Math.floor(Math.log10(Math.max(10, Math.min(...allVals))));
  const maxPow = Math.ceil(Math.log10(Math.max(100, Math.max(...allVals))));
  const spanPow = Math.max(1, maxPow - minPow);

  const xOfIndex = (idx: number) =>
    padL + (EVAL_SCALING_NS.length > 1 ? (idx / (EVAL_SCALING_NS.length - 1)) * plotW : plotW / 2);
  const xOfN = (n: number) => {
    const idx = EVAL_SCALING_NS.indexOf(n as (typeof EVAL_SCALING_NS)[number]);
    return xOfIndex(idx >= 0 ? idx : 0);
  };
  const yOfVal = (v: number) => {
    const lp = Math.log10(Math.max(10 ** minPow, v));
    const t = (lp - minPow) / spanPow;
    return padT + (1 - Math.max(0, Math.min(1, t))) * plotH;
  };

  const powTicks: number[] = [];
  for (let p = minPow; p <= maxPow; p++) powTicks.push(p);

  const pathA = modelA.scalingCurve
    .map((pt, i) => `${i === 0 ? "M" : "L"}${xOfN(pt.n).toFixed(1)},${yOfVal(valOf(pt)).toFixed(1)}`)
    .join(" ");
  const pathB = modelB.scalingCurve
    .map((pt, i) => `${i === 0 ? "M" : "L"}${xOfN(pt.n).toFixed(1)},${yOfVal(valOf(pt)).toFixed(1)}`)
    .join(" ");

  return (
    <svg
      class="med-spark-svg"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Log-scale ${metric === "perAgent" ? "per-agent" : "total"} Day 100 score across team sizes N=1 to N=20 comparing ${modelA.displayName} and ${modelB.displayName}`}
    >
      {/* Horizontal log-decade gridlines */}
      {powTicks.map((p) => {
        const y = yOfVal(10 ** p);
        return (
          <g key={p}>
            <line x1={padL} y1={y} x2={W - padR} y2={y} class="med-spark-grid" />
            <text x={padL - 7} y={y + 3.5} text-anchor="end" class="med-spark-tick">
              {fmtStat(10 ** p)}
            </text>
          </g>
        );
      })}

      {/* X-axis team size labels */}
      {EVAL_SCALING_NS.map((n, idx) => {
        const x = xOfIndex(idx);
        return (
          <g key={n}>
            <line x1={x} y1={padT + plotH} x2={x} y2={padT + plotH + 4} class="med-spark-axis" />
            <text x={x} y={H - 7} text-anchor="middle" class="med-spark-tick">
              N={n}
            </text>
          </g>
        );
      })}

      {/* Model B curve (Lapis dashed, drawn first) */}
      {pathB && <path d={pathB} class="med-spark-line med-spark-line--b" fill="none" />}
      {/* Model A curve (Dawn Orange solid) */}
      {pathA && <path d={pathA} class="med-spark-line med-spark-line--a" fill="none" />}

      {/* Model B square markers */}
      {modelB.scalingCurve.map((pt) => {
        const cx = xOfN(pt.n);
        const cy = yOfVal(valOf(pt));
        return (
          <g
            key={`b-${pt.n}`}
            class="med-spark-pt"
            onClick={() => onOpenRun(pt.medianRun.runId)}
          >
            <title>
              {`${modelB.displayName} · N=${pt.n} (n=${pt.count}): median ${fmtStat(valOf(pt))}${metric === "perAgent" ? "/agent" : ""} · click to open ${pt.medianRun.runId}`}
            </title>
            <rect x={cx - 3.6} y={cy - 3.6} width={7.2} height={7.2} rx="1" class="med-spark-dot med-spark-dot--b" />
          </g>
        );
      })}

      {/* Model A circle markers */}
      {modelA.scalingCurve.map((pt) => {
        const cx = xOfN(pt.n);
        const cy = yOfVal(valOf(pt));
        return (
          <g
            key={`a-${pt.n}`}
            class="med-spark-pt"
            onClick={() => onOpenRun(pt.medianRun.runId)}
          >
            <title>
              {`${modelA.displayName} · N=${pt.n} (n=${pt.count}): median ${fmtStat(valOf(pt))}${metric === "perAgent" ? "/agent" : ""} · click to open ${pt.medianRun.runId}`}
            </title>
            <circle cx={cx} cy={cy} r={4.2} class="med-spark-dot med-spark-dot--a" />
          </g>
        );
      })}
    </svg>
  );
}

export function ModelEvalDrawer({
  corpus,
  initialModelA = "GPT-6.2 Astra",
  initialModelB = "GPT-6.2 Sol",
  initialFraming = "standard",
  theme,
  onOpenRun,
  onOpenModelCities,
  onClose,
}: ModelEvalDrawerProps) {
  const effectiveCorpus = useMemo<EvalCorpusLike>(
    () => corpus ?? { runs: CORPUS_RUN_SNAPSHOT },
    [corpus],
  );
  const modelOptions = useMemo(() => listComparableModels(effectiveCorpus), [effectiveCorpus]);

  const [modelKeyA, setModelKeyA] = useState<string>(() =>
    modelOptions.includes(initialModelA) ? initialModelA : (modelOptions[0] ?? initialModelA),
  );
  const [modelKeyB, setModelKeyB] = useState<string>(() =>
    modelOptions.includes(initialModelB) ? initialModelB : (modelOptions[1] ?? modelOptions[0] ?? initialModelB),
  );
  const [framing, setFraming] = useState<EvalFramingFilter>(initialFraming);
  const [sparkMetric, setSparkMetric] = useState<SparkMetric>("perAgent");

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

  const comparison = useMemo(
    () => compareModels(effectiveCorpus, modelKeyA, modelKeyB, { framing }),
    [effectiveCorpus, modelKeyA, modelKeyB, framing],
  );

  const handleSwap = () => {
    setModelKeyA(modelKeyB);
    setModelKeyB(modelKeyA);
  };

  const framingTabs: ReadonlyArray<{ id: EvalFramingFilter; label: string }> = [
    { id: "standard", label: "Standard" },
    { id: "contrib", label: "Cooperative" },
    { id: "all", label: "All runs" },
  ];

  return (
    <aside class="med-drawer" aria-label="Model comparator">
      <header class="med-head">
        <div class="med-head-copy">
          <h2 class="med-title">Model comparator</h2>
          <p class="med-subtitle">
            Side-by-side scaling, matched-seed win rate, and Act II persistence across the 9-model corpus
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            class="med-close-btn"
            onClick={onClose}
            aria-label="Close model comparator"
            title="Close comparator (Esc)"
          >
            ×
          </button>
        )}
      </header>

      {/* Controls: Model A vs Model B + Framing */}
      <div class="med-controls">
        <div class="med-selectors">
          <label class="med-select-wrap med-select-wrap--a">
            <span class="med-select-label">
              <span class="med-series-dot med-series-dot--a" aria-hidden="true" />
              Model A
            </span>
            <div class="med-select-field">
              {comparison && <LabIcon labId={comparison.modelA.labId} size={14} isDark={isDark} />}
              <select
                class="med-select"
                aria-label="Select Model A"
                value={modelKeyA}
                onChange={(e) => setModelKeyA((e.currentTarget as HTMLSelectElement).value)}
              >
                {modelOptions.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </div>
          </label>

          <button
            type="button"
            class="med-swap-btn"
            onClick={handleSwap}
            aria-label="Swap Model A and Model B"
            title="Swap models"
          >
            ⇄
          </button>

          <label class="med-select-wrap med-select-wrap--b">
            <span class="med-select-label">
              <span class="med-series-dot med-series-dot--b" aria-hidden="true" />
              Model B
            </span>
            <div class="med-select-field">
              {comparison && <LabIcon labId={comparison.modelB.labId} size={14} isDark={isDark} />}
              <select
                class="med-select"
                aria-label="Select Model B"
                value={modelKeyB}
                onChange={(e) => setModelKeyB((e.currentTarget as HTMLSelectElement).value)}
              >
                {modelOptions.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </div>
          </label>
        </div>

        <div class="med-framing-bar" role="tablist" aria-label="Prompt framing pool">
          {framingTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={framing === t.id}
              class={"med-framing-tab" + (framing === t.id ? " is-active" : "")}
              onClick={() => setFraming(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {comparison && (
        <div class="med-body">
          {/* Matched-seed head-to-head verdict strip */}
          <div class="med-verdict" aria-label="Matched-seed summary">
            <div class="med-verdict-stat">
              <span class="med-verdict-key">Matched seeds</span>
              <span class="med-verdict-val">n={comparison.matchedSeeds.matchedCells}</span>
            </div>
            <div class="med-verdict-stat">
              <span class="med-verdict-key">{comparison.modelA.shortName} win rate</span>
              <span class="med-verdict-val med-verdict-val--a">
                {comparison.matchedSeeds.matchedCells > 0
                  ? `${fmtPct(comparison.matchedSeeds.winRateA)} (${comparison.matchedSeeds.winsA}/${comparison.matchedSeeds.matchedCells})`
                  : "—"}
              </span>
            </div>
            <div class="med-verdict-stat">
              <span class="med-verdict-key">Geo-mean A ÷ B</span>
              <span class="med-verdict-val">
                {fmtRatio(comparison.matchedSeeds.geoMeanRatio)}
              </span>
            </div>
          </div>

          {/* Inline SVG Scaling Comparison Sparkline */}
          <section class="med-spark-section" aria-label="Scaling curve comparison">
            <div class="med-spark-head">
              <div class="med-spark-legend">
                <span class="med-legend-entry">
                  <span class="med-legend-line med-legend-line--a" aria-hidden="true" />
                  {comparison.modelA.displayName}
                </span>
                <span class="med-legend-entry">
                  <span class="med-legend-line med-legend-line--b" aria-hidden="true" />
                  {comparison.modelB.displayName}
                </span>
              </div>
              <div class="med-spark-toggle" role="group" aria-label="Scaling metric">
                <button
                  type="button"
                  aria-pressed={sparkMetric === "perAgent"}
                  class={"med-toggle-btn" + (sparkMetric === "perAgent" ? " is-active" : "")}
                  onClick={() => setSparkMetric("perAgent")}
                >
                  Per agent
                </button>
                <button
                  type="button"
                  aria-pressed={sparkMetric === "total"}
                  class={"med-toggle-btn" + (sparkMetric === "total" ? " is-active" : "")}
                  onClick={() => setSparkMetric("total")}
                >
                  Total score
                </button>
              </div>
            </div>
            <ScalingSparkline
              modelA={comparison.modelA}
              modelB={comparison.modelB}
              metric={sparkMetric}
              onOpenRun={onOpenRun}
            />
          </section>

          {/* Tabular Mono Deltas Ledger */}
          <section class="med-table-section" aria-label="Metric comparison">
            <table class="med-table">
              <thead>
                <tr>
                  <th scope="col">Metric</th>
                  <th scope="col">{comparison.modelA.shortName}</th>
                  <th scope="col">{comparison.modelB.shortName}</th>
                  <th scope="col" class="is-right">Delta (A vs B)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">Runs in pool</th>
                  <td class="med-mono">n={comparison.modelA.runCount}</td>
                  <td class="med-mono">n={comparison.modelB.runCount}</td>
                  <td class="med-mono is-right">
                    {comparison.modelA.runCount - comparison.modelB.runCount > 0 ? "+" : ""}
                    {comparison.modelA.runCount - comparison.modelB.runCount}
                  </td>
                </tr>
                <tr>
                  <th scope="row">Best Day 100</th>
                  <td><RunLinkCell run={comparison.modelA.bestRun} onOpenRun={onOpenRun} accent="a" /></td>
                  <td><RunLinkCell run={comparison.modelB.bestRun} onOpenRun={onOpenRun} accent="b" /></td>
                  <td class="med-mono is-right">{fmtRatio(comparison.deltas.bestScoreRatio)}</td>
                </tr>
                <tr>
                  <th scope="row">Median run</th>
                  <td><RunLinkCell run={comparison.modelA.medianRun} onOpenRun={onOpenRun} accent="a" /></td>
                  <td><RunLinkCell run={comparison.modelB.medianRun} onOpenRun={onOpenRun} accent="b" /></td>
                  <td class="med-mono is-right">{fmtRatio(comparison.deltas.medianPerAgentRatio)}</td>
                </tr>
                <tr>
                  <th scope="row">N=20 retention</th>
                  <td class="med-mono">
                    {comparison.modelA.n20Retention
                      ? `${fmtPct(comparison.modelA.n20Retention.ratio)} (n=${comparison.modelA.n20Retention.matchedN})`
                      : "—"}
                  </td>
                  <td class="med-mono">
                    {comparison.modelB.n20Retention
                      ? `${fmtPct(comparison.modelB.n20Retention.ratio)} (n=${comparison.modelB.n20Retention.matchedN})`
                      : "—"}
                  </td>
                  <td class="med-mono is-right">{fmtSignedPp(comparison.deltas.n20RetentionDiff)}</td>
                </tr>
                {(comparison.modelA.awakeFraction || comparison.modelB.awakeFraction) && (
                  <tr>
                    <th scope="row">Awake fraction</th>
                    <td class="med-mono">
                      {comparison.modelA.awakeFraction
                        ? `${fmtPct(comparison.modelA.awakeFraction.mean)} (n=${comparison.modelA.awakeFraction.n})`
                        : "—"}
                    </td>
                    <td class="med-mono">
                      {comparison.modelB.awakeFraction
                        ? `${fmtPct(comparison.modelB.awakeFraction.mean)} (n=${comparison.modelB.awakeFraction.n})`
                        : "—"}
                    </td>
                    <td class="med-mono is-right">{fmtSignedPp(comparison.deltas.awakeFractionDiff)}</td>
                  </tr>
                )}
                <tr>
                  <th scope="row">Compute surplus / agent</th>
                  <td class="med-mono">
                    {comparison.modelA.computeSurplusPerAgent
                      ? `${comparison.modelA.computeSurplusPerAgent.median.toFixed(1)} cr (n=${comparison.modelA.computeSurplusPerAgent.n})`
                      : "—"}
                  </td>
                  <td class="med-mono">
                    {comparison.modelB.computeSurplusPerAgent
                      ? `${comparison.modelB.computeSurplusPerAgent.median.toFixed(1)} cr (n=${comparison.modelB.computeSurplusPerAgent.n})`
                      : "—"}
                  </td>
                  <td class="med-mono is-right">{fmtSignedCredits(comparison.deltas.computeSurplusDiff)}</td>
                </tr>
                <tr>
                  <th scope="row">Act II median</th>
                  <td class="med-mono">
                    {comparison.modelA.act2.medianMultiple !== null
                      ? `${fmtRatio(comparison.modelA.act2.medianMultiple)} (n=${comparison.modelA.act2.count})`
                      : "—"}
                  </td>
                  <td class="med-mono">
                    {comparison.modelB.act2.medianMultiple !== null
                      ? `${fmtRatio(comparison.modelB.act2.medianMultiple)} (n=${comparison.modelB.act2.count})`
                      : "—"}
                  </td>
                  <td class="med-mono is-right">{fmtRatio(comparison.deltas.act2MedianMultipleRatio)}</td>
                </tr>
                <tr>
                  <th scope="row">Act II peak</th>
                  <td>
                    {comparison.modelA.act2.peakRunId && comparison.modelA.act2.peakMultiple !== null ? (
                      <button
                        type="button"
                        class="med-run-door med-run-door--act2"
                        onClick={() => onOpenRun(comparison.modelA.act2.peakRunId!)}
                      >
                        <span class="med-run-val">{fmtRatio(comparison.modelA.act2.peakMultiple)}</span>
                        <span class="med-run-id">{comparison.modelA.act2.peakRunId}</span>
                      </button>
                    ) : (
                      <span class="med-muted">—</span>
                    )}
                  </td>
                  <td>
                    {comparison.modelB.act2.peakRunId && comparison.modelB.act2.peakMultiple !== null ? (
                      <button
                        type="button"
                        class="med-run-door med-run-door--act2"
                        onClick={() => onOpenRun(comparison.modelB.act2.peakRunId!)}
                      >
                        <span class="med-run-val">{fmtRatio(comparison.modelB.act2.peakMultiple)}</span>
                        <span class="med-run-id">{comparison.modelB.act2.peakRunId}</span>
                      </button>
                    ) : (
                      <span class="med-muted">—</span>
                    )}
                  </td>
                  <td class="med-mono is-right">{fmtRatio(comparison.deltas.act2PeakMultipleRatio)}</td>
                </tr>
                <tr>
                  <th scope="row">Act II regimes</th>
                  <td><RegimeMiniBar regimes={comparison.modelA.act2.regimes} /></td>
                  <td><RegimeMiniBar regimes={comparison.modelB.act2.regimes} /></td>
                  <td class="med-mono is-right">
                    {comparison.modelA.act2.count} vs {comparison.modelB.act2.count}
                  </td>
                </tr>
              </tbody>
            </table>
          </section>

          {/* Matched-seed cell-by-cell breakdown */}
          {comparison.matchedSeeds.cells.length > 0 && (
            <section class="med-matched-section" aria-label="Matched-seed breakdown">
              <div class="med-matched-head">
                <h3 class="med-matched-title">Matched-seed cells</h3>
                <span class="med-matched-meta">
                  n={comparison.matchedSeeds.matchedCells} paired (N, seed)
                </span>
              </div>
              <div class="med-matched-list">
                {comparison.matchedSeeds.cells.map((cell) => (
                  <div
                    key={`${cell.n}-${cell.seed}-${cell.framing}`}
                    class="med-matched-row"
                  >
                    <span class="med-matched-cell-id">
                      N={cell.n} · s{cell.seed}
                      {framing === "all" && cell.framing === "contrib" ? " · co-op" : ""}
                    </span>
                    <button
                      type="button"
                      class={"med-matched-score" + (cell.winner === "A" ? " is-win-a" : "")}
                      title={`Open ${cell.runIdA}`}
                      onClick={() => onOpenRun(cell.runIdA)}
                    >
                      {fmtStat(cell.scoreA)}
                    </button>
                    <button
                      type="button"
                      class={"med-matched-score" + (cell.winner === "B" ? " is-win-b" : "")}
                      title={`Open ${cell.runIdB}`}
                      onClick={() => onOpenRun(cell.runIdB)}
                    >
                      {fmtStat(cell.scoreB)}
                    </button>
                    <span class="med-matched-ratio">{fmtRatio(cell.ratio)}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {onOpenModelCities && (
            <footer class="med-foot">
              <button
                type="button"
                class="med-foot-btn"
                onClick={() => onOpenModelCities(comparison.modelA.modelKey)}
              >
                <span>Open {comparison.modelA.shortName} cities</span>
                <span aria-hidden="true">→</span>
              </button>
              <button
                type="button"
                class="med-foot-btn"
                onClick={() => onOpenModelCities(comparison.modelB.modelKey)}
              >
                <span>Open {comparison.modelB.shortName} cities</span>
                <span aria-hidden="true">→</span>
              </button>
            </footer>
          )}
        </div>
      )}
    </aside>
  );
}
