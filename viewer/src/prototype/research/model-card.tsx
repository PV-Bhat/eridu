/**
 * Project ERiDU — Grounded Model Card Component (`research/model-card.tsx`, v12.3.0)
 *
 * Displays one frontier model from the 199-run corpus with:
 *   - Theme-aware lab emblem (`ui/lab-brand.tsx`) + model display name
 *   - Exact run count `n` (with standard / cooperative breakdown)
 *   - Best Day 100 score + run ID door
 *   - Per-agent retention at N=20 with exact `n` (or honest null readout)
 *   - Compact Act II continuation regime mix bar + Peak Act II multiple
 *   - "Open its cities" action calling `onOpenModelCities(modelKey)`
 */

import { fmtStat } from "../brand";
import { LabIcon } from "../ui/lab-brand";
import type { ModelCardData, ModelRegimeMix } from "./model-cards-data";

export interface ModelCardProps {
  card: ModelCardData;
  isDark?: boolean;
  onOpenModelCities: (modelKey: string) => void;
  onOpenRun?: (runId: string) => void;
}

interface RegimeSegment {
  key: keyof Omit<ModelRegimeMix, "total">;
  label: string;
  shortLabel: string;
  count: number;
  className: string;
}

function buildRegimeSegments(regimes: ModelRegimeMix): RegimeSegment[] {
  return [
    { key: "accelerating", label: "accelerating", shortLabel: "accel", count: regimes.accelerating, className: "rs-reg--accel" },
    { key: "nearLinear", label: "near-linear", shortLabel: "linear", count: regimes.nearLinear, className: "rs-reg--linear" },
    { key: "decelerating", label: "decelerating", shortLabel: "decel", count: regimes.decelerating, className: "rs-reg--decel" },
    { key: "stalled", label: "stalled", shortLabel: "stall", count: regimes.stalled, className: "rs-reg--stall" },
    { key: "reversal", label: "reversal", shortLabel: "rev", count: regimes.reversal, className: "rs-reg--rev" },
  ];
}

function formatRetentionPct(ratio: number): string {
  return `${(ratio * 100).toFixed(1)}%`;
}

function formatAct2Multiple(multiple: number): string {
  return multiple >= 100 ? `${multiple.toFixed(1)}×` : `${multiple.toFixed(2)}×`;
}

export function ModelCard({ card, isDark = false, onOpenModelCities, onOpenRun }: ModelCardProps) {
  const segments = buildRegimeSegments(card.regimes);
  const nonZeroSegments = segments.filter((s) => s.count > 0);
  const totalRegimes = card.regimes.total;

  const regimeAriaLabel =
    totalRegimes > 0
      ? `Act II continuation regimes (n=${totalRegimes}): ${nonZeroSegments.map((s) => `${s.count} ${s.label}`).join(", ")}`
      : "No Act II continuations recorded (n=0)";

  const runSplitTitle =
    card.contribCount > 0
      ? `${card.standardCount} standard runs, ${card.contribCount} cooperative runs (total n=${card.runCount})`
      : `${card.standardCount} standard runs (total n=${card.runCount})`;

  const retentionTitle = card.n20Retention
    ? `Matched-seed per-agent retention at N=20 vs N=1 solo: ${(card.n20Retention.ratio * 100).toFixed(1)}% (${fmtStat(card.n20Retention.swarmPerAgent)}/agent vs ${fmtStat(card.n20Retention.soloBaseline)} solo across ${card.n20Retention.matchedSeeds} matched seeds; ${card.n20Retention.matchedN} of ${card.n20Retention.n} N=20 standard runs, ${card.n20Retention.soloCount} solo runs)`
    : card.n20StandardCount === 0
      ? "No standard N=20 runs recorded for this model (n=0)"
      : `No standard N=1 solo baseline recorded (${card.n20StandardCount} standard N=20 ${card.n20StandardCount === 1 ? "run" : "runs"} available)`;

  const retentionNLabel = card.n20Retention
    ? card.n20Retention.matchedN === card.n20Retention.n
      ? `n=${card.n20Retention.n}`
      : `n=${card.n20Retention.matchedN}/${card.n20Retention.n}`
    : card.n20StandardCount === 0
      ? "n=0 at N=20"
      : `no solo · n=${card.n20StandardCount}`;

  return (
    <article class="mc-card" data-lab={card.labId} data-model={card.modelKey}>
      <header class="mc-head">
        <div class="mc-identity">
          <span class="mc-lab-mark" title={card.labName}>
            <LabIcon labId={card.labId} size={16} isDark={isDark} />
          </span>
          <div class="mc-title-wrap">
            <h3 class="mc-name">{card.displayName}</h3>
            <span class="mc-lab-name">{card.labName}</span>
          </div>
        </div>
        <div class="mc-count" title={runSplitTitle}>
          <span class="mc-count-n">n={card.runCount}</span>
          <span class="mc-count-split">
            {card.contribCount > 0 ? (
              <>
                <span class="rs-mono">{card.standardCount}</span> std · <span class="rs-mono">{card.contribCount}</span> co-op
              </>
            ) : (
              <>
                <span class="rs-mono">{card.standardCount}</span> std
              </>
            )}
          </span>
        </div>
      </header>

      <div class="mc-metrics">
        <div class="mc-metric">
          <span class="mc-metric-label">Best Day 100</span>
          {onOpenRun && card.bestDay100.runId ? (
            <button
              type="button"
              class="mc-metric-door"
              title={`Open ${card.bestDay100.runId} (N=${card.bestDay100.agents}, ${card.bestDay100.framing === "contrib" ? "cooperative" : "standard"})`}
              onClick={() => onOpenRun(card.bestDay100.runId)}
            >
              <span class="mc-metric-val">{fmtStat(card.bestDay100.score)}</span>
              <span class="mc-metric-sub">
                N={card.bestDay100.agents} · {card.bestDay100.runId}
              </span>
            </button>
          ) : (
            <>
              <span class="mc-metric-val">{fmtStat(card.bestDay100.score)}</span>
              <span class="mc-metric-sub">
                N={card.bestDay100.agents} · {card.bestDay100.runId}
              </span>
            </>
          )}
        </div>

        <div class="mc-metric" title={retentionTitle}>
          <span class="mc-metric-label">N=20 retention</span>
          <span class={"mc-metric-val" + (card.n20Retention ? "" : " is-muted")}>
            {card.n20Retention ? formatRetentionPct(card.n20Retention.ratio) : "—"}
          </span>
          <span class="mc-metric-sub">{retentionNLabel}</span>
        </div>

        <div class="mc-metric">
          <span class="mc-metric-label">Peak Act II</span>
          {card.peakAct2 ? (
            onOpenRun ? (
              <button
                type="button"
                class="mc-metric-door"
                title={`Open ${card.peakAct2.runId} (Day 100 to Day ${card.peakAct2.lastDay}, ${formatAct2Multiple(card.peakAct2.multiple)})`}
                onClick={() => onOpenRun(card.peakAct2!.runId)}
              >
                <span class="mc-metric-val mc-metric-val--act2">
                  {formatAct2Multiple(card.peakAct2.multiple)}
                </span>
                <span class="mc-metric-sub">{card.peakAct2.runId}</span>
              </button>
            ) : (
              <>
                <span class="mc-metric-val mc-metric-val--act2">
                  {formatAct2Multiple(card.peakAct2.multiple)}
                </span>
                <span class="mc-metric-sub">{card.peakAct2.runId}</span>
              </>
            )
          ) : (
            <>
              <span class="mc-metric-val is-muted">—</span>
              <span class="mc-metric-sub">n=0</span>
            </>
          )}
        </div>
      </div>

      <div class="mc-regimes">
        <div class="mc-regimes-head">
          <span class="mc-regimes-label">Continuation regimes</span>
          <span class="mc-regimes-n">n={totalRegimes}</span>
        </div>
        <div class="mc-regimes-bar" role="img" aria-label={regimeAriaLabel} title={regimeAriaLabel}>
          {totalRegimes > 0 ? (
            nonZeroSegments.map((seg) => (
              <span
                key={seg.key}
                class={`mc-reg-seg ${seg.className}`}
                style={{ flexGrow: seg.count }}
                title={`${seg.count} ${seg.label} (${Math.round((seg.count / totalRegimes) * 100)}%)`}
              />
            ))
          ) : (
            <span class="mc-reg-seg mc-reg--empty" style={{ flexGrow: 1 }} />
          )}
        </div>
        <div class="mc-regimes-summary">
          {nonZeroSegments.length > 0
            ? nonZeroSegments.map((seg, i) => (
                <span key={seg.key}>
                  {i > 0 && " · "}
                  <span class="rs-mono">{seg.count}</span> {seg.shortLabel}
                </span>
              ))
            : "No Act II runs"}
        </div>
      </div>

      <button
        type="button"
        class="mc-open-btn"
        onClick={() => onOpenModelCities(card.modelKey)}
      >
        <span>Open its cities</span>
        <span class="mc-open-meta">n={card.runCount}</span>
        <span class="mc-open-arrow" aria-hidden="true">→</span>
      </button>
    </article>
  );
}
