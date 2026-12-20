/**
 * Project ERiDU — 4-Layer Network Centrality Divergence Inspector
 * (`research/network-lens/network-divergence-view.tsx`, v12.3.0)
 *
 * Interactive Dawn-themed Archival Parchment / Nocturnal Folio inspector showing
 * why "the most important agent" depends on which coordination layer you read:
 *   - Corpus-wide breakthrough strip (88.9% #1 Talk != #1 Auto trade, 92.6% #1 Talk != #1 Policy web,
 *     42.4% 4 distinct #1 hubs across expanded all-4-active days)
 *   - Showcase day selector (astra-castle-n20-02 Day 13 with sleeping #1 Auto trade hub Agent-20,
 *     astra-castle-n20-01 Day 17 with negative cross-layer inversion, astra-castle-n10-01 Day 26)
 *   - Inline SVG cross-layer rank-flow slope ribbon + 4 side-by-side ranked hub columns with
 *     synchronized hover/pin highlighting across all 4 layers
 *   - 4x4 Spearman rank correlation matrix (This day live vs 52-run corpus median)
 */

import { useEffect, useMemo, useState } from "preact/hooks";
import {
  CORPUS_DIVERGENCE_BENCHMARK,
  NETWORK_LAYERS,
  NETWORK_SHOWCASE_DAYS,
  analyzeShowcaseDay,
  buildCorpusSpearmanMatrix,
  type AnalyzedShowcaseDay,
  type CorpusDivergenceSummary,
  type NetworkLayerId,
  type NetworkShowcaseDay,
  type SeatCrossLayerProfile,
} from "./network-divergence-model";
import "./network-divergence-view.css";

export interface NetworkDivergenceViewProps {
  /** Optional showcase days list (defaults to verified NETWORK_SHOWCASE_DAYS). */
  showcases?: readonly NetworkShowcaseDay[];
  /** Initial showcase id (defaults to "astra-n20-02-d13"). */
  initialShowcaseId?: string;
  /** Optional corpus-wide benchmark summary (defaults to CORPUS_DIVERGENCE_BENCHMARK). */
  benchmark?: CorpusDivergenceSummary;
  /** Optional door opening the live 3D observatory on a specific run, day, lens, and optional seat. */
  onOpenDayLens?: (
    runId: string,
    day: number,
    lens: "agents" | "trade" | "policies",
    seat?: string,
  ) => void;
  /** Optional close handler (binds Escape). */
  onClose?: () => void;
}

type MatrixMode = "day" | "corpus";

function formatRank(avgRank: number): string {
  return Number.isInteger(avgRank) ? `#${avgRank}` : `#${avgRank.toFixed(1)}`;
}

function formatRho(rho: number | null): string {
  if (rho === null || !Number.isFinite(rho)) return "—";
  const sign = rho > 0 ? "+" : "";
  return `${sign}${rho.toFixed(3)}`;
}

function formatMetricValue(value: number, layerId: NetworkLayerId, secondaryCount?: number): string {
  if (layerId === "talk") return `${value} dm`;
  if (layerId === "policyWeb") return `${value} deps`;
  if (secondaryCount !== undefined && secondaryCount > 0) {
    return `${value}u · ${secondaryCount}×`;
  }
  return `${value}u`;
}

function spearmanCellTone(rho: number | null, isDiagonal: boolean): string {
  if (isDiagonal) return "nd-mat-cell--diag";
  if (rho === null) return "nd-mat-cell--neutral";
  if (rho >= 0.45) return "nd-mat-cell--pos-strong";
  if (rho >= 0.2) return "nd-mat-cell--pos-mild";
  if (rho <= -0.3) return "nd-mat-cell--neg-strong";
  if (rho <= -0.1) return "nd-mat-cell--neg-mild";
  return "nd-mat-cell--neutral";
}

function CrossLayerSlopeRibbon({
  analyzed,
  activeSeat,
  onSelectSeat,
}: {
  analyzed: AnalyzedShowcaseDay;
  activeSeat: string | null;
  onSelectSeat: (seat: string) => void;
}) {
  const W = 640;
  const H = 132;
  const padL = 56;
  const padR = 56;
  const padT = 22;
  const padB = 22;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const maxRank = Math.max(2, analyzed.showcase.agents);

  const xOfCol = (idx: number) =>
    padL + (NETWORK_LAYERS.length > 1 ? (idx / (NETWORK_LAYERS.length - 1)) * plotW : plotW / 2);
  const yOfRank = (avgRank: number) =>
    padT + ((Math.max(1, Math.min(maxRank, avgRank)) - 1) / (maxRank - 1)) * plotH;

  // Draw the 4 #1 hub trajectories in the background + activeSeat on top
  const hubSeats = useMemo(() => {
    const unique: string[] = [];
    for (const col of analyzed.columns) {
      if (!unique.includes(col.topHubSeat)) unique.push(col.topHubSeat);
    }
    if (activeSeat && !unique.includes(activeSeat)) unique.push(activeSeat);
    return unique;
  }, [analyzed, activeSeat]);

  const buildPath = (profile: SeatCrossLayerProfile): string =>
    NETWORK_LAYERS.map((layer, idx) => {
      const pt = profile.byLayer[layer.id];
      return `${idx === 0 ? "M" : "L"}${xOfCol(idx).toFixed(1)},${yOfRank(pt.avgRank).toFixed(1)}`;
    }).join(" ");

  return (
    <svg
      class="nd-ribbon-svg"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Cross-layer rank trajectories for the four #1 hubs on ${analyzed.showcase.runId} Day ${analyzed.showcase.day}`}
    >
      {/* Top #1 and bottom #N reference rules */}
      <line x1={padL} y1={yOfRank(1)} x2={W - padR} y2={yOfRank(1)} class="nd-ribbon-rule" />
      <line x1={padL} y1={yOfRank(maxRank)} x2={W - padR} y2={yOfRank(maxRank)} class="nd-ribbon-rule" />
      <text x={padL - 8} y={yOfRank(1) + 3.5} text-anchor="end" class="nd-ribbon-axis">#1</text>
      <text x={padL - 8} y={yOfRank(maxRank) + 3.5} text-anchor="end" class="nd-ribbon-axis">#{maxRank}</text>

      {/* Vertical layer axes & labels */}
      {NETWORK_LAYERS.map((layer, idx) => {
        const x = xOfCol(idx);
        return (
          <g key={layer.id}>
            <line x1={x} y1={padT} x2={x} y2={H - padB} class="nd-ribbon-col-axis" />
            <text x={x} y={13} text-anchor="middle" class="nd-ribbon-col-label">
              {layer.label}
            </text>
          </g>
        );
      })}

      {/* Trajectories for the 4 #1 hubs (and active seat) */}
      {hubSeats.map((seat) => {
        const profile = analyzed.seatProfiles.get(seat);
        if (!profile) return null;
        const isActive = activeSeat === seat;
        const d = buildPath(profile);
        return (
          <g
            key={seat}
            class={"nd-ribbon-series" + (isActive ? " is-active" : "")}
            onClick={() => onSelectSeat(seat)}
          >
            <title>
              {`${seat}${profile.awake ? "" : " (Asleep)"} — Talk ${formatRank(profile.byLayer.talk.avgRank)}, Direct ${formatRank(profile.byLayer.directTrade.avgRank)}, Auto ${formatRank(profile.byLayer.autoTrade.avgRank)}, Policy web ${formatRank(profile.byLayer.policyWeb.avgRank)}`}
            </title>
            <path
              d={d}
              fill="none"
              stroke={isActive ? "var(--dawn-orange)" : profile.houseColor}
              stroke-width={isActive ? 2.6 : 1.5}
              stroke-opacity={isActive ? 1 : activeSeat ? 0.28 : 0.65}
              stroke-dasharray={profile.awake ? undefined : "4 2.5"}
            />
            {NETWORK_LAYERS.map((layer, idx) => {
              const pt = profile.byLayer[layer.id];
              const cx = xOfCol(idx);
              const cy = yOfRank(pt.avgRank);
              return (
                <circle
                  key={`${seat}-${layer.id}`}
                  cx={cx}
                  cy={cy}
                  r={isActive ? 4.2 : pt.isTopHub ? 3.2 : 2.3}
                  fill={isActive ? "var(--dawn-orange)" : profile.houseColor}
                  fill-opacity={isActive ? 1 : activeSeat ? 0.35 : 0.85}
                  stroke="var(--surface)"
                  stroke-width={1.2}
                />
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}

export function NetworkDivergenceView({
  showcases = NETWORK_SHOWCASE_DAYS,
  initialShowcaseId = "astra-n20-02-d13",
  benchmark = CORPUS_DIVERGENCE_BENCHMARK,
  onOpenDayLens,
  onClose,
}: NetworkDivergenceViewProps) {
  const [selectedId, setSelectedId] = useState<string>(() =>
    showcases.some((s) => s.id === initialShowcaseId) ? initialShowcaseId : (showcases[0]?.id ?? initialShowcaseId),
  );
  const [hoveredSeat, setHoveredSeat] = useState<string | null>(null);
  const [pinnedSeat, setPinnedSeat] = useState<string | null>(null);
  const [showAllSeats, setShowAllSeats] = useState<boolean>(false);
  const [matrixMode, setMatrixMode] = useState<MatrixMode>("day");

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

  const activeShowcase = useMemo(
    () => showcases.find((s) => s.id === selectedId) ?? showcases[0]!,
    [showcases, selectedId],
  );

  const analyzed = useMemo(() => analyzeShowcaseDay(activeShowcase), [activeShowcase]);
  const corpusMatrix = useMemo(() => buildCorpusSpearmanMatrix(benchmark), [benchmark]);

  // Clear seat pin when changing showcase day so no stale seat id carries over
  const handleSelectShowcase = (id: string) => {
    setSelectedId(id);
    setHoveredSeat(null);
    setPinnedSeat(null);
  };

  // Active highlighted seat: live hover takes priority, then pinned seat, else null (for column dimming)
  const highlightedSeat = hoveredSeat ?? pinnedSeat;
  // Focused seat in the summary ribbon/strip falls back to #1 Auto trade hub (e.g. sleeping Agent-20 on Day 13)
  const defaultFocusSeat = analyzed.columns.find((c) => c.layer.id === "autoTrade")?.topHubSeat ?? null;
  const focusedSeat = highlightedSeat ?? defaultFocusSeat;
  const focusedProfile = focusedSeat ? (analyzed.seatProfiles.get(focusedSeat) ?? null) : null;

  const visibleLimit = showAllSeats ? analyzed.showcase.agents : Math.min(8, analyzed.showcase.agents);

  const handleTogglePin = (seat: string) => {
    setPinnedSeat((prev) => (prev === seat ? null : seat));
  };

  return (
    <section class="nd-panel" aria-label="4-layer network centrality divergence">
      <header class="nd-head">
        <div class="nd-head-copy">
          <h2 class="nd-title">Four-layer network divergence</h2>
          <p class="nd-subtitle">
            Same civilization, same day: Talk, Direct trade, Auto trade, and Policy web name different #1 hubs across all {benchmark.totalLargeRuns} large runs (N=10 and N=20).
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            class="nd-close-btn"
            onClick={onClose}
            aria-label="Close network divergence inspector"
            title="Close inspector (Esc)"
          >
            ×
          </button>
        )}
      </header>

      {/* Corpus-Wide Breakthrough Strip */}
      <div class="nd-kpis" aria-label="Corpus-wide hub divergence rates">
        <div class="nd-kpi">
          <span class="nd-kpi-val nd-kpi-val--dawn">{benchmark.sampledAll4Active.talkNeqAutoPct.toFixed(1)}%</span>
          <span class="nd-kpi-label">#1 Talk ≠ #1 Auto trade</span>
          <span class="nd-kpi-sub">
            {benchmark.sampledAll4Active.talkNeqAutoFrac[0]}/{benchmark.sampledAll4Active.talkNeqAutoFrac[1]} sampled · {benchmark.expandedAll4Active.talkNeqAutoPct.toFixed(1)}% expanded
          </span>
        </div>
        <div class="nd-kpi">
          <span class="nd-kpi-val">{benchmark.sampledAll4Active.talkNeqPolicyPct.toFixed(1)}%</span>
          <span class="nd-kpi-label">#1 Talk ≠ #1 Policy web</span>
          <span class="nd-kpi-sub">
            {benchmark.sampledAll4Active.talkNeqPolicyFrac[0]}/{benchmark.sampledAll4Active.talkNeqPolicyFrac[1]} sampled · {benchmark.expandedAll4Active.talkNeqPolicyPct.toFixed(1)}% expanded
          </span>
        </div>
        <div class="nd-kpi">
          <span class="nd-kpi-val">{benchmark.expandedAll4Active.allFourDistinctPct.toFixed(1)}%</span>
          <span class="nd-kpi-label">4 distinct #1 hubs</span>
          <span class="nd-kpi-sub">
            {benchmark.expandedAll4Active.allFourDistinctFrac[0]}/{benchmark.expandedAll4Active.allFourDistinctFrac[1]} expanded · {benchmark.sampledAll4Active.allFourDistinctPct.toFixed(1)}% sampled
          </span>
        </div>
      </div>

      {/* Showcase Day Switcher */}
      <div class="nd-controls">
        <div class="nd-showcase-tabs" role="tablist" aria-label="Showcase civilization days">
          {showcases.map((sc) => (
            <button
              key={sc.id}
              type="button"
              role="tab"
              aria-selected={sc.id === activeShowcase.id}
              data-showcase-tab={sc.id}
              class={"nd-tab" + (sc.id === activeShowcase.id ? " is-active" : "")}
              onClick={() => handleSelectShowcase(sc.id)}
            >
              <span class="nd-tab-run">{sc.runId}</span>
              <span class="nd-tab-meta">Day {sc.day} · N={sc.agents}</span>
            </button>
          ))}
        </div>

        <div class="nd-controls-right">
          {analyzed.showcase.agents > 8 && (
            <button
              type="button"
              class="nd-toggle-seats"
              aria-pressed={showAllSeats}
              onClick={() => setShowAllSeats((v) => !v)}
            >
              {showAllSeats ? "Show top 8" : `Show all ${analyzed.showcase.agents}`}
            </button>
          )}
          {onOpenDayLens && (
            <button
              type="button"
              class="nd-open-3d-btn"
              onClick={() => onOpenDayLens(activeShowcase.runId, activeShowcase.day, "trade", focusedSeat ?? undefined)}
            >
              Inspect Day {activeShowcase.day} in 3D →
            </button>
          )}
        </div>
      </div>

      {/* Showcase Narrative & Activity Strip */}
      <div class="nd-case-banner">
        <div class="nd-case-head">
          <h3 class="nd-case-title">{activeShowcase.headline}</h3>
          <span class="nd-case-stats">
            {analyzed.distinctTopHubCount}/4 distinct hubs{analyzed.allTieFree ? " (tie-free)" : ""} · {activeShowcase.awakeCount}/{activeShowcase.agents} awake · {activeShowcase.regimeLabel}
          </span>
        </div>
        <p class="nd-case-summary">{activeShowcase.summary}</p>
      </div>

      {/* Focused Agent Cross-Layer Profile + Slope Ribbon */}
      <div class="nd-ribbon-block">
        {focusedProfile && (
          <div class="nd-focus-strip" data-focused-seat={focusedProfile.seat}>
            <div class="nd-focus-id">
              <span class="nd-house-dot" style={{ backgroundColor: focusedProfile.houseColor }} aria-hidden="true" />
              <span class="nd-focus-seat">{focusedProfile.seat}</span>
              <span class={"nd-wake-stamp" + (focusedProfile.awake ? "" : " is-asleep")}>
                {focusedProfile.awake ? "Awake" : "Asleep"}
              </span>
              {pinnedSeat && (
                <button type="button" class="nd-unpin-btn" onClick={() => setPinnedSeat(null)}>
                  Clear pin
                </button>
              )}
            </div>
            <div class="nd-focus-ranks">
              {NETWORK_LAYERS.map((layer) => {
                const pt = focusedProfile.byLayer[layer.id];
                return (
                  <span key={layer.id} class={"nd-focus-rank" + (pt.isTopHub ? " is-top" : "")}>
                    <span class="nd-focus-rank-lbl">{layer.shortLabel}</span>
                    <span class="nd-focus-rank-val">
                      {formatRank(pt.avgRank)} ({pt.value}{layer.unitLabel === "u" ? "u" : ""})
                    </span>
                  </span>
                );
              })}
            </div>
          </div>
        )}

        <CrossLayerSlopeRibbon
          analyzed={analyzed}
          activeSeat={focusedSeat}
          onSelectSeat={handleTogglePin}
        />
      </div>

      {/* 4 Side-by-Side Ranked Hub Columns */}
      <div class="nd-columns" aria-label="Ranked hub columns across four layers">
        {analyzed.columns.map((col) => (
          <div key={col.layer.id} class="nd-col" data-layer-col={col.layer.id}>
            <div class="nd-col-head">
              <div class="nd-col-title-row">
                <h4 class="nd-col-title">{col.layer.label}</h4>
                {onOpenDayLens && (
                  <button
                    type="button"
                    class="nd-col-lens-btn"
                    title={`Open ${activeShowcase.runId} Day ${activeShowcase.day} in ${col.layer.label} lens`}
                    onClick={() =>
                      onOpenDayLens(activeShowcase.runId, activeShowcase.day, col.layer.lensTarget, col.topHubSeat)
                    }
                  >
                    Lens ›
                  </button>
                )}
              </div>
              <span class="nd-col-sub">{col.layer.description}</span>
            </div>

            <ol class="nd-col-list">
              {col.ranked.slice(0, visibleLimit).map((entry) => {
                const isHighlighted = highlightedSeat === entry.seat;
                const isDimmed = highlightedSeat !== null && highlightedSeat !== entry.seat;
                return (
                  <li key={entry.seat} class="nd-col-item">
                    <button
                      type="button"
                      data-seat-row={entry.seat}
                      data-layer={col.layer.id}
                      aria-pressed={pinnedSeat === entry.seat}
                      class={
                        "nd-seat-row" +
                        (entry.isTopHub ? " is-hub" : "") +
                        (isHighlighted ? " is-highlighted" : "") +
                        (isDimmed ? " is-dimmed" : "")
                      }
                      onMouseEnter={() => setHoveredSeat(entry.seat)}
                      onMouseLeave={() => setHoveredSeat((cur) => (cur === entry.seat ? null : cur))}
                      onFocus={() => setHoveredSeat(entry.seat)}
                      onBlur={() => setHoveredSeat((cur) => (cur === entry.seat ? null : cur))}
                      onClick={() => handleTogglePin(entry.seat)}
                    >
                      <span
                        class="nd-seat-bar"
                        style={{ width: `${Math.round(entry.relShare * 100)}%` }}
                        aria-hidden="true"
                      />
                      <span class="nd-seat-rank">#{entry.position}</span>
                      <span
                        class="nd-house-dot"
                        style={{ backgroundColor: entry.houseColor }}
                        aria-hidden="true"
                      />
                      <span class="nd-seat-name">{entry.seat}</span>
                      {!entry.awake && (
                        <span class="nd-asleep-tag" title="Zero wakes on this day">
                          Asleep
                        </span>
                      )}
                      <span class="nd-seat-val">
                        {formatMetricValue(entry.value, col.layer.id, entry.secondaryCount)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
        ))}
      </div>

      {/* 4x4 Spearman Rank Correlation Matrix */}
      <div class="nd-matrix-section" aria-label="Spearman rank correlation matrix">
        <div class="nd-matrix-head">
          <div>
            <h3 class="nd-matrix-title">Spearman rank correlation matrix (ρ)</h3>
            <p class="nd-matrix-note">
              {matrixMode === "day"
                ? `Exact cross-layer rank correlation across all ${activeShowcase.agents} seats on ${activeShowcase.runId} Day ${activeShowcase.day}.`
                : `Median pairwise Spearman ρ across all ${benchmark.totalLargeRuns} N=10/N=20 civilizations (>= 3 active edges).`}
            </p>
          </div>
          <div class="nd-matrix-toggle" role="group" aria-label="Correlation scope">
            <button
              type="button"
              aria-pressed={matrixMode === "day"}
              data-matrix-mode="day"
              class={"nd-toggle-btn" + (matrixMode === "day" ? " is-active" : "")}
              onClick={() => setMatrixMode("day")}
            >
              This day
            </button>
            <button
              type="button"
              aria-pressed={matrixMode === "corpus"}
              data-matrix-mode="corpus"
              class={"nd-toggle-btn" + (matrixMode === "corpus" ? " is-active" : "")}
              onClick={() => setMatrixMode("corpus")}
            >
              52-run median
            </button>
          </div>
        </div>

        <div class="nd-matrix-wrap">
          <table class="nd-matrix-table">
            <thead>
              <tr>
                <th scope="col">Layer</th>
                {NETWORK_LAYERS.map((colLayer) => (
                  <th key={colLayer.id} scope="col" class="is-right">
                    {colLayer.shortLabel}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {NETWORK_LAYERS.map((rowLayer) => (
                <tr key={rowLayer.id}>
                  <th scope="row">{rowLayer.label}</th>
                  {NETWORK_LAYERS.map((colLayer) => {
                    const isDiag = rowLayer.id === colLayer.id;
                    const dayRho = analyzed.spearmanMatrix[rowLayer.id][colLayer.id];
                    const corpusPair = corpusMatrix[rowLayer.id][colLayer.id];
                    const rho = matrixMode === "day" ? dayRho : (corpusPair?.rho ?? null);
                    const tone = spearmanCellTone(rho, isDiag);
                    const tooltip =
                      isDiag
                        ? `${rowLayer.label} self-correlation (1.000)`
                        : matrixMode === "day"
                          ? `${rowLayer.label} vs ${colLayer.label} on Day ${activeShowcase.day}: ρ = ${formatRho(rho)} (N=${activeShowcase.agents} seats)`
                          : corpusPair && corpusPair.iqr
                            ? `${rowLayer.label} vs ${colLayer.label} corpus median: ρ = ${formatRho(rho)}, IQR [${formatRho(corpusPair.iqr[0])}, ${formatRho(corpusPair.iqr[1])}] (n=${corpusPair.n} run-days)`
                            : `${rowLayer.label} vs ${colLayer.label}: ρ = ${formatRho(rho)}`;

                    return (
                      <td
                        key={`${rowLayer.id}-${colLayer.id}`}
                        class={`nd-mat-cell ${tone}`}
                        data-corr-pair={`${rowLayer.id}-${colLayer.id}`}
                        title={tooltip}
                      >
                        <span class="nd-mat-val">{isDiag ? "1.000" : formatRho(rho)}</span>
                        {matrixMode === "corpus" && !isDiag && corpusPair?.n && (
                          <span class="nd-mat-sub">n={corpusPair.n}</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
