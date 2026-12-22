/**
 * Project ERiDU — Interactive 4-Layer Network Centrality Divergence Card
 * (`research/figures/layer-divergence-card.tsx`)
 *
 * Visualizes corpus-wide structural decoupling across the four interaction layers
 * mined across all 52 N=10/N=20 runs (board record #461):
 *   - 88.9% (24/27): #1 Talk hub != #1 Automated Trade hub
 *   - 92.6% (25/27): #1 Talk hub != #1 Policy Web hub
 *   - 42.4% (42/99): All 4 layers have completely distinct #1 hubs (Days 5–60 deep scan)
 *
 * Showcases two tie-free 4/4 distinct flagship days with an interactive 4-layer parallel-rank
 * SVG trajectory diagram, authentic per-agent house colour dots (`agent-palette.ts`), and
 * clickable "Inspect this day" doors:
 *   - `astra-castle-n20-02` · Day 13 (Episode 1 flagship, accelerating 77.1×)
 *   - `astra-castle-n20-01` · Day 17 (Sibling run, 13.78M Day 100 peak)
 */

import { useState } from "preact/hooks";
import { agentSeatNumber, getAgentColorIdentity } from "../../agent-palette";
import { CORPUS_FACTS } from "../../corpus-facts";
import "./research-figures.css";

export type NetworkLayerId = "talk" | "policy_web" | "direct_trade" | "auto_trade";

export interface LayerHubRecord {
  layerId: NetworkLayerId;
  layerLabel: string;
  shortLabel: string;
  seat: string;
  metricText: string;
  layerVolumeText: string;
  note?: string;
  /** Exact 1..20 centrality ranks for this hub across all four layers on this day. */
  ranksByLayer: Readonly<Record<NetworkLayerId, number>>;
}

export interface LayerShowcaseDay {
  id: "astra-castle-n20-02-d13" | "astra-castle-n20-01-d17";
  runId: string;
  day: number;
  agents: number;
  modelName: string;
  tagline: string;
  day100ScoreText: string;
  spearmanNote: string;
  hubs: readonly LayerHubRecord[];
}

export interface LayerInspectTarget {
  runId: string;
  day: number;
  lens: "agents" | "policies" | "trade";
  seat?: string;
}

export interface LayerDivergenceCardProps {
  /** Primary door callback invoked by "Inspect this day" buttons and agent hub rows. */
  onInspectDay?: (target: LayerInspectTarget) => void;
  /** Convenience callback compatible with `ResearchScreen`'s `onOpenRun(runId, day?)`. */
  onOpenRun?: (runId: string, day?: number) => void;
  /** Which showcase day's 4-layer rank diagram is expanded first (defaults to Ep. 1 Day 13). */
  initialShowcaseId?: LayerShowcaseDay["id"];
  className?: string;
}

export const LAYER_COLUMNS: ReadonlyArray<{
  id: NetworkLayerId;
  label: string;
  shortLabel: string;
  lens: "agents" | "policies" | "trade";
  accentVar: string;
}> = [
  { id: "talk", label: "Talk (DMs)", shortLabel: "Talk", lens: "agents", accentVar: "var(--c-talk)" },
  { id: "policy_web", label: "Policy web", shortLabel: "Policy web", lens: "policies", accentVar: "var(--c-fired)" },
  { id: "direct_trade", label: "Direct trade", shortLabel: "Direct trade", lens: "trade", accentVar: "var(--c-goods)" },
  { id: "auto_trade", label: "Auto trade", shortLabel: "Auto trade", lens: "trade", accentVar: "var(--dawn-orange)" },
] as const;

/**
 * Verified corpus-wide 4-layer network divergence figures mined across all 52 N=10/N=20 runs
 * (`network_centrality_stats.json`, board record #461).
 */
export const LAYER_DIVERGENCE_STATS = {
  runsAudited: CORPUS_FACTS.largeNetworkRunsAudited,
  expandedRunsAll4Active: 16,
  sampledRunDaysAll4Active: 27,
  expandedRunDaysAll4Active: 99,
  talkNeAutoPct: 92.9,
  talkNeAutoFraction: "92/99",
  talkNePolicyWebPct: 89.9,
  talkNePolicyWebFraction: "89/99",
  allFourDistinctPct: 42.4,
  allFourDistinctFraction: "42/99",
  threePlusDistinctPct: 86.9,
  threePlusDistinctFraction: "86/99",
  spearmanMedians: [
    { pair: "Talk ↔ Auto trade", rho: "+0.031", n: 68 },
    { pair: "Talk ↔ Policy web", rho: "+0.084", n: 74 },
    { pair: "Direct ↔ Auto trade", rho: "-0.054", n: 125 },
    { pair: "Policy web ↔ Auto trade", rho: "+0.670", n: 125 },
  ] as const,
} as const;

/**
 * Verified tie-free 4/4 distinct showcase days directly from `network_centrality_stats.json` (#461).
 */
export const LAYER_SHOWCASE_DAYS: readonly LayerShowcaseDay[] = [
  {
    id: "astra-castle-n20-02-d13",
    runId: "astra-castle-n20-02",
    day: 13,
    agents: 20,
    modelName: "GPT-6.2 Astra",
    tagline: "Episode 1 flagship · accelerating 77.1×",
    day100ScoreText: "11.05M",
    spearmanNote: "ρ(Talk, Auto) = -0.179 · ρ(Direct, Auto) = -0.151 · ρ(Talk, PW) = -0.023",
    hubs: [
      {
        layerId: "talk",
        layerLabel: "Talk (DMs)",
        shortLabel: "Talk",
        seat: "Agent-19",
        metricText: "4 DMs (4 in)",
        layerVolumeText: "7 DMs · 7 posts",
        ranksByLayer: { talk: 1, policy_web: 8, direct_trade: 2, auto_trade: 7 },
      },
      {
        layerId: "policy_web",
        layerLabel: "Policy web",
        shortLabel: "Policy",
        seat: "Agent-12",
        metricText: "12 edges (4 in / 8 out)",
        layerVolumeText: "57 edges (52 reads · 5 AST)",
        ranksByLayer: { talk: 3, policy_web: 1, direct_trade: 7, auto_trade: 10.5 },
      },
      {
        layerId: "direct_trade",
        layerLabel: "Direct trade",
        shortLabel: "Direct",
        seat: "Agent-11",
        metricText: "26 units · 2 transfers",
        layerVolumeText: "8 transfers · 67 units",
        ranksByLayer: { talk: 14.5, policy_web: 17.5, direct_trade: 1, auto_trade: 15 },
      },
      {
        layerId: "auto_trade",
        layerLabel: "Auto trade",
        shortLabel: "Auto",
        seat: "Agent-20",
        metricText: "17 units · 4 transfers",
        layerVolumeText: "20 transfers · 63 units",
        note: "Asleep all day",
        ranksByLayer: { talk: 14.5, policy_web: 3, direct_trade: 16.5, auto_trade: 1 },
      },
    ],
  },
  {
    id: "astra-castle-n20-01-d17",
    runId: "astra-castle-n20-01",
    day: 17,
    agents: 20,
    modelName: "GPT-6.2 Astra",
    tagline: "Sibling run · highest Day 100 score",
    day100ScoreText: "13.78M",
    spearmanNote: "ρ(Talk, Auto) = -0.413 · ρ(Direct, Auto) = -0.490 · ρ(Talk, PW) = -0.309",
    hubs: [
      {
        layerId: "talk",
        layerLabel: "Talk (DMs)",
        shortLabel: "Talk",
        seat: "Agent-20",
        metricText: "5 DMs (2 out / 3 in)",
        layerVolumeText: "14 DMs · 3 posts",
        ranksByLayer: { talk: 1, policy_web: 15, direct_trade: 10, auto_trade: 9 },
      },
      {
        layerId: "policy_web",
        layerLabel: "Policy web",
        shortLabel: "Policy",
        seat: "Agent-5",
        metricText: "11 edges (0 in / 11 out)",
        layerVolumeText: "44 edges (41 reads · 3 AST)",
        ranksByLayer: { talk: 17.5, policy_web: 1, direct_trade: 16.5, auto_trade: 10 },
      },
      {
        layerId: "direct_trade",
        layerLabel: "Direct trade",
        shortLabel: "Direct",
        seat: "Agent-12",
        metricText: "63 units · 4 transfers",
        layerVolumeText: "13 transfers · 163 units",
        ranksByLayer: { talk: 6.5, policy_web: 15, direct_trade: 1, auto_trade: 14 },
      },
      {
        layerId: "auto_trade",
        layerLabel: "Auto trade",
        shortLabel: "Auto",
        seat: "Agent-18",
        metricText: "24 units · 4 transfers",
        layerVolumeText: "14 transfers · 72 units",
        ranksByLayer: { talk: 6.5, policy_web: 2, direct_trade: 8, auto_trade: 1 },
      },
    ],
  },
] as const;

function houseColorForSeat(seat: string): string {
  const num = agentSeatNumber(seat, 0);
  return getAgentColorIdentity(seat, Math.max(0, num - 1)).baseHex;
}

function formatRank(r: number): string {
  return Number.isInteger(r) ? `#${r}` : `#${r.toFixed(1)}`;
}

export function LayerDivergenceCard({
  onInspectDay,
  onOpenRun,
  initialShowcaseId = "astra-castle-n20-02-d13",
  className,
}: LayerDivergenceCardProps) {
  const [selectedId, setSelectedId] = useState<LayerShowcaseDay["id"]>(initialShowcaseId);
  const [focusedSeat, setFocusedSeat] = useState<string | null>(null);

  const activeShowcase =
    LAYER_SHOWCASE_DAYS.find((d) => d.id === selectedId) ?? LAYER_SHOWCASE_DAYS[0]!;

  const handleInspect = (showcase: LayerShowcaseDay, lens: LayerInspectTarget["lens"] = "policies", seat?: string) => {
    onInspectDay?.({ runId: showcase.runId, day: showcase.day, lens, seat });
    onOpenRun?.(showcase.runId, showcase.day);
  };

  // Parallel-rank SVG geometry (4 columns × ranks 1..20)
  const W = 680;
  const H = 228;
  const padL = 52;
  const padR = 118;
  const padT = 32;
  const padB = 24;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const xOfCol = (idx: number) => padL + (idx / (LAYER_COLUMNS.length - 1)) * plotW;
  const yOfRank = (rank: number) => padT + ((Math.max(1, Math.min(20, rank)) - 1) / 19) * plotH;

  // Collision-resolved right-margin label Y coordinates (minimum 13px separation)
  const rightLabelY = (() => {
    const items = activeShowcase.hubs
      .map((hub) => ({ seat: hub.seat, y: yOfRank(hub.ranksByLayer.auto_trade) }))
      .sort((a, b) => a.y - b.y);
    const minGap = 13.5;
    for (let i = 1; i < items.length; i++) {
      if (items[i]!.y - items[i - 1]!.y < minGap) {
        items[i]!.y = items[i - 1]!.y + minGap;
      }
    }
    const maxY = padT + plotH;
    const last = items[items.length - 1];
    if (last && last.y > maxY) {
      last.y = maxY;
      for (let i = items.length - 2; i >= 0; i--) {
        if (items[i + 1]!.y - items[i]!.y < minGap) {
          items[i]!.y = items[i + 1]!.y - minGap;
        }
      }
    }
    return new Map(items.map((it) => [it.seat, it.y]));
  })();

  const rankTicks = [1, 5, 10, 15, 20];

  const svgAriaLabel = `Four-layer centrality rank trajectories for ${activeShowcase.runId} Day ${activeShowcase.day}. All four layers have distinct number-one hubs: Talk ${activeShowcase.hubs[0]?.seat}, Policy web ${activeShowcase.hubs[1]?.seat}, Direct trade ${activeShowcase.hubs[2]?.seat}, and Auto trade ${activeShowcase.hubs[3]?.seat}.`;

  return (
    <figure
      class={"rf-card rf-layers" + (className ? ` ${className}` : "")}
      data-figure="layer-divergence"
      data-showcase={activeShowcase.id}
    >
      <header class="rf-head">
        <div class="rf-head-copy">
          <div class="rf-kicker">
            <span class="rf-fig-num">Network divergence</span>
            <span class="rf-sep-dot" aria-hidden="true">·</span>
            <span class="rf-pop-badge">
              n={LAYER_DIVERGENCE_STATS.runsAudited} runs (N=10 &amp; N=20)
            </span>
          </div>
          <h3 class="rf-title">Who actually runs the city when talk goes quiet?</h3>
          <p class="rf-subtitle">
            Centrality splits cleanly across four layers. The loudest speaker rarely anchors the policy web or automated trade, and on Day 13 the top automated trader is asleep.
          </p>
        </div>
      </header>

      {/* Corpus-Wide Verified Headline Stat Strip (unified 99-run-day denominator across 16 large runs) */}
      <div class="rf-kpi-strip" role="list" aria-label="Corpus-wide 4-layer network divergence statistics">
        <div class="rf-kpi" role="listitem" data-testid="divergence-stat-talk-auto">
          <span class="rf-kpi-val">{LAYER_DIVERGENCE_STATS.talkNeAutoPct}%</span>
          <span class="rf-kpi-label">Talk #1 ≠ Auto trade #1</span>
          <span class="rf-kpi-sub">{LAYER_DIVERGENCE_STATS.talkNeAutoFraction} active run-days (16 runs)</span>
        </div>
        <div class="rf-kpi" role="listitem" data-testid="divergence-stat-talk-pw">
          <span class="rf-kpi-val">{LAYER_DIVERGENCE_STATS.talkNePolicyWebPct}%</span>
          <span class="rf-kpi-label">Talk #1 ≠ Policy web #1</span>
          <span class="rf-kpi-sub">{LAYER_DIVERGENCE_STATS.talkNePolicyWebFraction} active run-days (16 runs)</span>
        </div>
        <div class="rf-kpi" role="listitem" data-testid="divergence-stat-all4">
          <span class="rf-kpi-val rf-kpi-val--dawn">{LAYER_DIVERGENCE_STATS.allFourDistinctPct}%</span>
          <span class="rf-kpi-label">All 4 layers distinct #1 hubs</span>
          <span class="rf-kpi-sub">{LAYER_DIVERGENCE_STATS.allFourDistinctFraction} active run-days (16 runs)</span>
        </div>
      </div>

      {/* Interactive Parallel-Rank Trajectory SVG */}
      <div class="rf-layers-diagram-wrap">
        <div class="rf-layers-diagram-head">
          <div class="rf-segmented" role="tablist" aria-label="Select flagship divergence day">
            {LAYER_SHOWCASE_DAYS.map((sc) => (
              <button
                key={sc.id}
                type="button"
                role="tab"
                aria-selected={selectedId === sc.id}
                class={"rf-seg-btn" + (selectedId === sc.id ? " is-active" : "")}
                data-testid={`showcase-tab-${sc.id}`}
                onClick={() => {
                  setSelectedId(sc.id);
                  setFocusedSeat(null);
                }}
              >
                {sc.runId} · Day {sc.day}
              </button>
            ))}
          </div>
          <span class="rf-layers-spearman">{activeShowcase.spearmanNote}</span>
        </div>

        <svg
          class="rf-svg rf-svg--ranks"
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={svgAriaLabel}
        >
          {/* Horizontal rank guide hairlines */}
          {rankTicks.map((rk) => {
            const y = yOfRank(rk);
            return (
              <g key={`rk-${rk}`}>
                <line x1={padL} y1={y} x2={padL + plotW} y2={y} class="rf-grid" />
                <text x={padL - 10} y={y + 3.5} text-anchor="end" class="rf-tick">
                  #{rk}
                </text>
              </g>
            );
          })}

          {/* 4 vertical layer axes */}
          {LAYER_COLUMNS.map((col, idx) => {
            const x = xOfCol(idx);
            return (
              <g key={col.id}>
                <line x1={x} y1={padT} x2={x} y2={padT + plotH} class="rf-rank-axis" />
                <rect x={x - 16} y={padT - 19} width={32} height={2.5} rx="1" fill={col.accentVar} />
                <text x={x} y={padT - 8} text-anchor="middle" class="rf-rank-col-label">
                  {col.label}
                </text>
              </g>
            );
          })}

          {/* 4 trajectories for the four distinct #1 hub agents */}
          {activeShowcase.hubs.map((hub) => {
            const color = houseColorForSeat(hub.seat);
            const isDimmed = focusedSeat !== null && focusedSeat !== hub.seat;
            const isHighlighted = focusedSeat === hub.seat;
            const coords = LAYER_COLUMNS.map((col, idx) => ({
              col,
              x: xOfCol(idx),
              y: yOfRank(hub.ranksByLayer[col.id]),
              rank: hub.ranksByLayer[col.id],
              isCrown: col.id === hub.layerId,
            }));
            const pathD = coords
              .map((c, idx) => `${idx === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
              .join(" ");
            const lastCoord = coords[coords.length - 1]!;
            const colLens = LAYER_COLUMNS.find((c) => c.id === hub.layerId)?.lens ?? "policies";

            return (
              <g
                key={`${activeShowcase.id}-${hub.seat}`}
                class="rf-rank-series"
                opacity={isDimmed ? 0.18 : 1}
                onMouseEnter={() => setFocusedSeat(hub.seat)}
                onMouseLeave={() => setFocusedSeat(null)}
              >
                <path
                  d={pathD}
                  fill="none"
                  stroke={color}
                  stroke-width={isHighlighted ? 3.2 : 2.1}
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
                {coords.map((c) => (
                  <g
                    key={`${hub.seat}-${c.col.id}`}
                    class="rf-pt"
                    role="button"
                    tabIndex={0}
                    aria-label={`${hub.seat} (${hub.layerLabel} #1 hub): rank ${formatRank(c.rank)} in ${c.col.label} on ${activeShowcase.runId} Day ${activeShowcase.day}. Inspect this day.`}
                    onFocus={() => setFocusedSeat(hub.seat)}
                    onBlur={() => setFocusedSeat(null)}
                    onClick={() => handleInspect(activeShowcase, colLens, hub.seat)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleInspect(activeShowcase, colLens, hub.seat);
                      }
                    }}
                  >
                    <title>
                      {`${hub.seat} · ${c.col.label}: ${formatRank(c.rank)} of ${activeShowcase.agents}${c.isCrown ? ` (#1 hub · ${hub.metricText})` : ""}`}
                    </title>
                    <circle cx={c.x} cy={c.y} r={9} fill="transparent" />
                    <circle
                      cx={c.x}
                      cy={c.y}
                      r={c.isCrown ? 5.6 : 3.4}
                      fill={color}
                      stroke="var(--surface)"
                      stroke-width={c.isCrown ? 1.9 : 1.2}
                    />
                    {c.isCrown && (
                      <circle
                        cx={c.x}
                        cy={c.y}
                        r={8.4}
                        fill="none"
                        stroke={color}
                        stroke-width="1.2"
                        stroke-opacity="0.7"
                      />
                    )}
                  </g>
                ))}
                {/* Right-margin agent label */}
                <text
                  x={lastCoord.x + 11}
                  y={(rightLabelY.get(hub.seat) ?? lastCoord.y) + 3.5}
                  class="rf-end-label"
                  fill={color}
                >
                  {hub.seat} ({hub.shortLabel})
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Both Flagship Showcase Days side-by-side with explicit clickable "Inspect this day" doors */}
      <div class="rf-showcase-grid">
        {LAYER_SHOWCASE_DAYS.map((sc) => {
          const isCurrent = sc.id === activeShowcase.id;
          return (
            <section
              key={sc.id}
              class={"rf-showcase-panel" + (isCurrent ? " is-current" : "")}
              aria-label={`${sc.runId} Day ${sc.day} four-layer hub breakdown`}
              data-testid={`showcase-card-${sc.id}`}
            >
              <div class="rf-showcase-head">
                <div class="rf-showcase-id">
                  <button
                    type="button"
                    class="rf-showcase-select"
                    onClick={() => setSelectedId(sc.id)}
                    aria-pressed={isCurrent}
                  >
                    <span class="rf-showcase-run">{sc.runId}</span>
                    <span class="rf-showcase-day">Day {sc.day}</span>
                  </button>
                  <span class="rf-showcase-meta">
                    {sc.modelName} · N={sc.agents} · {sc.tagline}
                  </span>
                </div>
                <button
                  type="button"
                  class="rf-inspect-btn"
                  data-testid={`inspect-day-${sc.id}`}
                  data-run-id={sc.runId}
                  data-day={sc.day}
                  onClick={() => handleInspect(sc, "policies")}
                >
                  <span>Inspect this day</span>
                  <span aria-hidden="true">→</span>
                </button>
              </div>

              <div class="rf-hub-list">
                {sc.hubs.map((hub) => {
                  const seatHex = houseColorForSeat(hub.seat);
                  const col = LAYER_COLUMNS.find((c) => c.id === hub.layerId)!;
                  return (
                    <div
                      key={`${sc.id}-${hub.layerId}`}
                      class="rf-hub-row"
                      onMouseEnter={() => {
                        if (isCurrent) setFocusedSeat(hub.seat);
                      }}
                      onMouseLeave={() => setFocusedSeat(null)}
                    >
                      <span class="rf-hub-layer">
                        <span class="rf-hub-bar" style={{ backgroundColor: col.accentVar }} aria-hidden="true" />
                        {hub.layerLabel}
                      </span>
                      <span class="rf-hub-agent">
                        <span class="rf-house-dot" style={{ backgroundColor: seatHex }} aria-hidden="true" />
                        <span>{hub.seat}</span>
                        {hub.note && <span class="rf-hub-note">{hub.note}</span>}
                      </span>
                      <span class="rf-hub-metric">{hub.metricText}</span>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      {/* Pairwise Spearman Footer Strip */}
      <figcaption class="rf-caption rf-caption--layers">
        <span>
          Median Spearman rank correlation across all {LAYER_DIVERGENCE_STATS.runsAudited} N≥10 runs (active days ≥3 edges):{" "}
          {LAYER_DIVERGENCE_STATS.spearmanMedians.map((s, idx) => (
            <span key={s.pair} class="rf-rho-item">
              {idx > 0 ? " · " : ""}
              {s.pair} <strong>{s.rho}</strong> (n={s.n})
            </span>
          ))}
          .
        </span>
      </figcaption>
    </figure>
  );
}
