/**
 * Project ERiDU — Interactive 10-Good Supply Chain & Bottleneck Ledger View
 * (`research/economy-ledger/economy-ledger-view.tsx`, v12.3.0)
 *
 * Dawn-themed Archival Parchment / Nocturnal Folio inspector exposing the exact
 * 10-good production DAG (`grain -> bread`, `flax -> cloth`, `timber -> furniture`,
 * `clay -> bricks`, `grain + furniture -> wine`, household-sustained `coin`) with:
 *   - Verified Day 100 showcase selector (`neon-solo-01-b`, `astra-castle-n20-02`, `astra-castle-n3-02`)
 *   - Steady-state operations vs Day 99 construction-rate flow scope toggle
 *   - Interactive SVG supply-chain DAG reusing `<GoodIcon>` with hover/pin chain highlighting
 *   - Synchronized focused-good breakdown strip with clickable upstream/downstream chain links
 *   - Sortable, filterable 10-good tabular ledger in tabular IBM Plex Mono with bottleneck stamps
 */

import { useEffect, useMemo, useState } from "preact/hooks";
import { GoodGlyph, GoodIcon } from "../../assets/icons/goods-icons";
import {
  ECONOMY_SHOWCASE_SNAPSHOTS,
  SUPPLY_CHAIN_NODE_MAP,
  analyzeEconomySnapshot,
  formatBufferCover,
  formatCompactQty,
  formatRiskLabel,
  formatRunway,
  formatSignedFlow,
  formatTierLabel,
  getConnectedChain,
  riskSeverityRank,
  type AnalyzedEconomySnapshot,
  type EconomyShowcaseSnapshot,
  type EdgeFlowAnalysis,
  type GoodId,
  type GoodLedgerAnalysis,
  type StarvationRisk,
} from "./economy-ledger-model";
import "./economy-ledger-view.css";

export interface EconomyLedgerViewProps {
  /** Optional showcase list (defaults to verified `ECONOMY_SHOWCASE_SNAPSHOTS`). */
  showcases?: readonly EconomyShowcaseSnapshot[];
  /** Initial showcase id (defaults to `"neon-solo-01-b-d100"`). */
  initialShowcaseId?: string;
  /** Initial flow scope (`false` = steady-state operations, `true` = include Day 99 construction spend). */
  initialIncludeConstruction?: boolean;
  /** Optional door opening the live 3D observatory at a given run, day, lens, and optional good. */
  onOpenDayLens?: (
    runId: string,
    day: number,
    lens: "trade" | "policies" | "score",
    focusGood?: GoodId,
  ) => void;
  /** Optional close handler (binds Escape). */
  onClose?: () => void;
}

type TierFilter = "all" | "bottlenecks" | "raw" | "processed" | "treasury";
type SortColumn = "chain" | "stock" | "in" | "out" | "net" | "runway" | "risk";
type SortDir = "asc" | "desc";

interface NodeLayout {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

const SVG_W = 864;
const SVG_H = 352;
const NODE_W = 160;
const NODE_H = 56;

const NODE_LAYOUTS: Readonly<Record<GoodId, NodeLayout>> = {
  grain: { x: 16, y: 38, w: NODE_W, h: NODE_H },
  flax: { x: 16, y: 118, w: NODE_W, h: NODE_H },
  timber: { x: 16, y: 198, w: NODE_W, h: NODE_H },
  clay: { x: 16, y: 278, w: NODE_W, h: NODE_H },

  bread: { x: 256, y: 38, w: NODE_W, h: NODE_H },
  cloth: { x: 256, y: 118, w: NODE_W, h: NODE_H },
  furniture: { x: 256, y: 198, w: NODE_W, h: NODE_H },
  bricks: { x: 256, y: 278, w: NODE_W, h: NODE_H },

  wine: { x: 492, y: 158, w: NODE_W, h: NODE_H },
  coin: { x: 692, y: 158, w: NODE_W, h: NODE_H },
};

const TIER_COLUMNS = [
  { label: "Raw extractors", x: 96 },
  { label: "Primary processors", x: 336 },
  { label: "Luxury", x: 572 },
  { label: "Civic treasury", x: 772 },
] as const;

function buildEdgePath(edgeId: string): { path: string; labelX: number; labelY: number } {
  switch (edgeId) {
    case "grain->bread":
      return { path: "M 176 62 L 256 62", labelX: 216, labelY: 54 };
    case "flax->cloth":
      return { path: "M 176 146 L 256 146", labelX: 216, labelY: 138 };
    case "timber->furniture":
      return { path: "M 176 226 L 256 226", labelX: 216, labelY: 218 };
    case "clay->bricks":
      return { path: "M 176 306 L 256 306", labelX: 216, labelY: 298 };
    case "grain->wine":
      // Routes cleanly through the 24px open channel (y=106) between bread (<=94) and cloth (>=118)
      return {
        path: "M 176 76 C 202 106, 224 106, 250 106 L 422 106 C 456 106, 464 172, 492 172",
        labelX: 452,
        labelY: 100,
      };
    case "furniture->wine":
      return {
        path: "M 416 218 C 454 218, 454 198, 492 198",
        labelX: 454,
        labelY: 224,
      };
    case "bread->coin":
      return {
        path: "M 416 66 L 622 66 C 664 66, 666 168, 692 168",
        labelX: 572,
        labelY: 58,
      };
    case "cloth->coin":
      return {
        path: "M 416 140 L 634 140 C 664 140, 668 176, 692 176",
        labelX: 572,
        labelY: 133,
      };
    case "wine->coin":
      return {
        path: "M 652 186 L 692 186",
        labelX: 672,
        labelY: 179,
      };
    case "furniture->coin":
      return {
        path: "M 416 238 L 634 238 C 664 238, 668 202, 692 202",
        labelX: 572,
        labelY: 250,
      };
    default:
      return { path: "", labelX: 0, labelY: 0 };
  }
}

function edgeToneClass(edgeFlow: EdgeFlowAnalysis): string {
  if (edgeFlow.edge.kind === "household_tax") return "el-edge--tax";
  if (edgeFlow.sourceRisk === "critical") return "el-edge--critical";
  if (edgeFlow.sourceRisk === "warning") return "el-edge--warning";
  return "el-edge--healthy";
}

function riskClass(risk: StarvationRisk): string {
  return `el-risk--${risk}`;
}

function formatNodeTag(item: GoodLedgerAnalysis): string {
  if (item.daysOfRunway !== null) {
    return formatRunway(item.daysOfRunway);
  }
  if (item.starvationRisk === "warning" && item.bufferCoverDays !== null) {
    return `${formatBufferCover(item.bufferCoverDays)} cov`;
  }
  return formatRiskLabel(item.starvationRisk);
}

function SupplyChainGraphSvg({
  analyzed,
  focusedGood,
  pinnedGood,
  connectedSet,
  onHoverGood,
  onSelectGood,
}: {
  analyzed: AnalyzedEconomySnapshot;
  focusedGood: GoodId;
  pinnedGood: GoodId | null;
  connectedSet: ReadonlySet<GoodId> | null;
  onHoverGood: (good: GoodId | null) => void;
  onSelectGood: (good: GoodId) => void;
}) {
  return (
    <div class="el-graph-wrap">
      <svg
        class="el-graph-svg"
        viewBox={`0 0 ${SVG_W} ${SVG_H}`}
        role="img"
        aria-label={`Ten-good production chain graph for ${analyzed.snapshot.runId} Day ${analyzed.snapshot.day}`}
      >
        <defs>
          <marker
            id="el-arrow-neutral"
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="5.5"
            markerHeight="5.5"
            orient="auto"
          >
            <path d="M 0 1 L 7 4 L 0 7 z" class="el-arrow-fill el-arrow-fill--neutral" />
          </marker>
          <marker
            id="el-arrow-warning"
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="5.5"
            markerHeight="5.5"
            orient="auto"
          >
            <path d="M 0 1 L 7 4 L 0 7 z" class="el-arrow-fill el-arrow-fill--warning" />
          </marker>
          <marker
            id="el-arrow-critical"
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="5.5"
            markerHeight="5.5"
            orient="auto"
          >
            <path d="M 0 1 L 7 4 L 0 7 z" class="el-arrow-fill el-arrow-fill--critical" />
          </marker>
          <marker
            id="el-arrow-lapis"
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="5.5"
            markerHeight="5.5"
            orient="auto"
          >
            <path d="M 0 1 L 7 4 L 0 7 z" class="el-arrow-fill el-arrow-fill--lapis" />
          </marker>
        </defs>

        {/* Tier column headers */}
        {TIER_COLUMNS.map((col) => (
          <text key={col.label} x={col.x} y={20} text-anchor="middle" class="el-tier-heading">
            {col.label}
          </text>
        ))}

        {/* Vertical hairline tier guides */}
        <line x1={216} y1={32} x2={216} y2={340} class="el-tier-guide" />
        <line x1={454} y1={32} x2={454} y2={340} class="el-tier-guide" />
        <line x1={672} y1={32} x2={672} y2={340} class="el-tier-guide" />

        {/* Directed supply-chain edges */}
        <g class="el-edges-layer">
          {analyzed.edges.map((edgeFlow) => {
            const geom = buildEdgePath(edgeFlow.edge.id);
            const isConnected =
              connectedSet === null ||
              (connectedSet.has(edgeFlow.edge.from) && connectedSet.has(edgeFlow.edge.to));
            const isDirectToFocus =
              edgeFlow.edge.from === focusedGood || edgeFlow.edge.to === focusedGood;
            const strokeWidth =
              edgeFlow.edge.kind === "process"
                ? 1.4 + edgeFlow.relativeWeight * 2.2
                : 1.15;
            const markerId = isDirectToFocus
              ? edgeFlow.sourceRisk === "critical"
                ? "url(#el-arrow-critical)"
                : "url(#el-arrow-lapis)"
              : edgeFlow.edge.kind === "process" && edgeFlow.sourceRisk === "critical"
                ? "url(#el-arrow-critical)"
                : edgeFlow.edge.kind === "process" && edgeFlow.sourceRisk === "warning"
                  ? "url(#el-arrow-warning)"
                  : "url(#el-arrow-neutral)";

            return (
              <g
                key={edgeFlow.edge.id}
                data-chain-edge={edgeFlow.edge.id}
                class={
                  "el-edge " +
                  edgeToneClass(edgeFlow) +
                  (isDirectToFocus ? " is-emphasized" : "") +
                  (!isConnected ? " is-dimmed" : "")
                }
              >
                <title>
                  {`${SUPPLY_CHAIN_NODE_MAP[edgeFlow.edge.from].label} → ${SUPPLY_CHAIN_NODE_MAP[edgeFlow.edge.to].label} (${edgeFlow.edge.buildingLabel}): ${formatCompactQty(edgeFlow.volumePerDay)}/day`}
                </title>
                <path
                  d={geom.path}
                  fill="none"
                  stroke-width={isDirectToFocus ? strokeWidth + 0.5 : strokeWidth}
                  stroke-dasharray={edgeFlow.edge.kind === "household_tax" ? "3.5 3" : undefined}
                  marker-end={markerId}
                />
                {edgeFlow.edge.kind === "process" && (
                  <text
                    x={geom.labelX}
                    y={geom.labelY}
                    text-anchor="middle"
                    class="el-edge-vol"
                  >
                    {`${formatCompactQty(edgeFlow.volumePerDay)}/d`}
                  </text>
                )}
              </g>
            );
          })}
        </g>

        {/* Household tax caption */}
        <text x={572} y={266} text-anchor="middle" class="el-tax-note">
          Dashed links: house needs → tax
        </text>

        {/* 10 Interactive Good Nodes */}
        <g class="el-nodes-layer">
          {analyzed.goods.map((item) => {
            const pos = NODE_LAYOUTS[item.id];
            const isSelected = focusedGood === item.id;
            const isPinned = pinnedGood === item.id;
            const isDimmed = connectedSet !== null && !connectedSet.has(item.id);
            const flowTone =
              item.netFlowPerDay < 0
                ? " is-neg"
                : item.netFlowPerDay > 0
                  ? " is-pos"
                  : "";

            return (
              <g
                key={item.id}
                role="button"
                tabIndex={0}
                data-supply-node={item.id}
                data-risk={item.starvationRisk}
                aria-pressed={isPinned}
                aria-label={`${item.node.label}: stock ${item.stock.toLocaleString("en-US")}, net ${formatSignedFlow(item.netFlowPerDay)}, ${formatRiskLabel(item.starvationRisk)}`}
                class={
                  `el-node ${riskClass(item.starvationRisk)}` +
                  (isSelected ? " is-selected" : "") +
                  (isPinned ? " is-pinned" : "") +
                  (isDimmed ? " is-dimmed" : "")
                }
                onMouseEnter={() => onHoverGood(item.id)}
                onMouseLeave={() => onHoverGood(null)}
                onFocus={() => onHoverGood(item.id)}
                onBlur={() => onHoverGood(null)}
                onClick={() => onSelectGood(item.id)}
                onKeyDown={(ev: KeyboardEvent) => {
                  if (ev.key === "Enter" || ev.key === " ") {
                    ev.preventDefault();
                    onSelectGood(item.id);
                  }
                }}
              >
                <title>
                  {`${item.node.label} (${item.metrics.producerBuildings.toLocaleString("en-US")} ${item.node.producerPlural}) — Stock ${item.stock.toLocaleString("en-US")} · In +${item.grossInPerDay.toLocaleString("en-US")}/d · Out -${item.grossOutPerDay.toLocaleString("en-US")}/d · Net ${formatSignedFlow(item.netFlowPerDay)} · ${item.riskReason}`}
                </title>
                <rect
                  x={pos.x}
                  y={pos.y}
                  width={pos.w}
                  height={pos.h}
                  rx={4}
                  ry={4}
                  class="el-node-box"
                />
                {/* Left severity accent rail */}
                <rect
                  x={pos.x}
                  y={pos.y}
                  width={3}
                  height={pos.h}
                  rx={1.5}
                  class="el-node-rail"
                />
                {/* Monochrome <GoodGlyph> inside SVG supply graph (Law 5: line ink on maps/graphs) */}
                <g class="el-node-icon" transform={`translate(${pos.x + 11}, ${pos.y + 16})`}>
                  <GoodGlyph good={item.id} size={22} />
                </g>

                {/* Row 1: Good title + status/runway stamp */}
                <text x={pos.x + 39} y={pos.y + 19} class="el-node-name">
                  {item.node.label}
                </text>
                <text
                  x={pos.x + pos.w - 8}
                  y={pos.y + 19}
                  text-anchor="end"
                  class={`el-node-tag ${riskClass(item.starvationRisk)}`}
                >
                  {formatNodeTag(item)}
                </text>

                {/* Row 2: Closing stock + net flow/day */}
                <text x={pos.x + 39} y={pos.y + 36} class="el-node-stock">
                  {formatCompactQty(item.stock)}
                </text>
                <text
                  x={pos.x + pos.w - 8}
                  y={pos.y + 36}
                  text-anchor="end"
                  class={"el-node-flow" + flowTone}
                >
                  {formatSignedFlow(item.netFlowPerDay)}
                </text>

                {/* Row 3: Producer building count */}
                <text x={pos.x + 39} y={pos.y + 49} class="el-node-meta">
                  {`${item.metrics.producerBuildings.toLocaleString("en-US")} ${item.node.producerPlural}`}
                </text>
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}

export function EconomyLedgerView({
  showcases = ECONOMY_SHOWCASE_SNAPSHOTS,
  initialShowcaseId = "neon-solo-01-b-d100",
  initialIncludeConstruction = false,
  onOpenDayLens,
  onClose,
}: EconomyLedgerViewProps) {
  const [selectedId, setSelectedId] = useState<string>(() =>
    showcases.some((s) => s.id === initialShowcaseId)
      ? initialShowcaseId
      : (showcases[0]?.id ?? initialShowcaseId),
  );
  const [includeConstruction, setIncludeConstruction] = useState<boolean>(
    initialIncludeConstruction,
  );
  const [hoveredGood, setHoveredGood] = useState<GoodId | null>(null);
  const [pinnedGood, setPinnedGood] = useState<GoodId | null>(null);
  const [tierFilter, setTierFilter] = useState<TierFilter>("all");
  const [sortCol, setSortCol] = useState<SortColumn>("chain");
  const [sortDir, setSortDir] = useState<SortDir>("asc");

  useEffect(() => {
    if (!onClose || typeof window === "undefined") return;
    const win = window;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    win.addEventListener("keydown", onKeyDown);
    return () => win.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const activeShowcase = useMemo(
    () => showcases.find((s) => s.id === selectedId) ?? showcases[0]!,
    [showcases, selectedId],
  );

  const analyzed = useMemo(
    () => analyzeEconomySnapshot(activeShowcase, { includeConstruction }),
    [activeShowcase, includeConstruction],
  );

  const handleSelectShowcase = (id: string) => {
    setSelectedId(id);
    setHoveredGood(null);
    setPinnedGood(null);
  };

  const handleTogglePin = (good: GoodId) => {
    setPinnedGood((prev) => (prev === good ? null : good));
  };

  const handleSortClick = (col: SortColumn) => {
    if (sortCol === col) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortCol(col);
      setSortDir(col === "stock" || col === "in" || col === "out" ? "desc" : "asc");
    }
  };

  const activeHighlightGood = hoveredGood ?? pinnedGood;
  const focusedGood: GoodId = activeHighlightGood ?? analyzed.primaryBottleneck.id;
  const focusedAnalysis = analyzed.byGood[focusedGood];
  const connectedSet = useMemo(
    () => (activeHighlightGood ? getConnectedChain(activeHighlightGood) : null),
    [activeHighlightGood],
  );

  const visibleRows = useMemo(() => {
    const filtered = analyzed.goods.filter((item) => {
      if (tierFilter === "all") return true;
      if (tierFilter === "bottlenecks") {
        return item.starvationRisk === "critical" || item.starvationRisk === "warning";
      }
      if (tierFilter === "raw") return item.node.tier === "raw";
      if (tierFilter === "processed") {
        return item.node.tier === "processed" || item.node.tier === "luxury";
      }
      return item.node.tier === "treasury";
    });

    const sorted = [...filtered];
    if (sortCol === "chain") {
      if (sortDir === "desc") sorted.reverse();
      return sorted;
    }

    sorted.sort((a, b) => {
      let diff = 0;
      switch (sortCol) {
        case "stock":
          diff = a.stock - b.stock;
          break;
        case "in":
          diff = a.grossInPerDay - b.grossInPerDay;
          break;
        case "out":
          diff = a.grossOutPerDay - b.grossOutPerDay;
          break;
        case "net":
          diff = a.netFlowPerDay - b.netFlowPerDay;
          break;
        case "runway": {
          const ar = a.daysOfRunway ?? Number.POSITIVE_INFINITY;
          const br = b.daysOfRunway ?? Number.POSITIVE_INFINITY;
          diff = ar === br ? (a.bufferCoverDays ?? Infinity) - (b.bufferCoverDays ?? Infinity) : ar - br;
          break;
        }
        case "risk":
          diff =
            riskSeverityRank(a.starvationRisk) - riskSeverityRank(b.starvationRisk) ||
            (a.daysOfRunway ?? Infinity) - (b.daysOfRunway ?? Infinity);
          break;
      }
      return sortDir === "asc" ? diff : -diff;
    });
    return sorted;
  }, [analyzed.goods, tierFilter, sortCol, sortDir]);

  const bottleneckCount = analyzed.criticalCount + analyzed.warningCount;
  const isReversal = activeShowcase.regime === "reversal";

  return (
    <section class="el-panel" aria-label="Ten-good supply chain and bottleneck ledger">
      {/* Header */}
      <header class="el-head">
        <div class="el-head-copy">
          <h2 class="el-title">Ten-good supply chain ledger</h2>
          <p class="el-subtitle">
            Day 100 closing inventories, daily production and processing flows, and starvation runway across every production chain.
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            class="el-close-btn"
            onClick={onClose}
            aria-label="Close supply chain ledger"
            title="Close ledger (Esc)"
          >
            ×
          </button>
        )}
      </header>

      {/* Showcase Selector & Flow Scope Controls */}
      <div class="el-controls">
        <div class="el-showcase-tabs" role="tablist" aria-label="Day 100 showcase civilizations">
          {showcases.map((sc) => {
            const scIsReversal = sc.regime === "reversal";
            return (
              <button
                key={sc.id}
                type="button"
                role="tab"
                aria-selected={sc.id === activeShowcase.id}
                data-showcase-tab={sc.id}
                class={
                  "el-tab" +
                  (sc.id === activeShowcase.id ? " is-active" : "") +
                  (scIsReversal ? " is-reversal" : "")
                }
                onClick={() => handleSelectShowcase(sc.id)}
              >
                <span class="el-tab-top">
                  <span class="el-tab-run">{sc.runId}</span>
                  <span class={"el-tab-mult" + (scIsReversal ? " is-vermilion" : "")}>
                    {scIsReversal ? `Rev ${sc.afterlifeMultiple.toFixed(2)}×` : `${sc.afterlifeMultiple.toFixed(2)}×`}
                  </span>
                </span>
                <span class="el-tab-meta">
                  {sc.modelDisplay} · N={sc.agents} · Day {sc.day}
                </span>
              </button>
            );
          })}
        </div>

        <div class="el-controls-right">
          <div class="el-scope-toggle" role="group" aria-label="Outflow calculation basis">
            <button
              type="button"
              data-flow-scope="steady"
              aria-pressed={!includeConstruction}
              class={"el-scope-btn" + (!includeConstruction ? " is-active" : "")}
              onClick={() => setIncludeConstruction(false)}
            >
              Steady state
            </button>
            <button
              type="button"
              data-flow-scope="with-builds"
              aria-pressed={includeConstruction}
              class={"el-scope-btn" + (includeConstruction ? " is-active" : "")}
              onClick={() => setIncludeConstruction(true)}
            >
              With D99 builds
            </button>
          </div>

          {onOpenDayLens && (
            <button
              type="button"
              class="el-open-3d-btn"
              onClick={() =>
                onOpenDayLens(activeShowcase.runId, activeShowcase.day, "trade", focusedGood)
              }
            >
              Inspect Day {activeShowcase.day} in 3D →
            </button>
          )}
        </div>
      </div>

      {/* Headline KPI Strip */}
      <div class="el-kpis" aria-label="Supply chain health summary">
        <div class="el-kpi">
          <span class={"el-kpi-val" + (isReversal ? " is-vermilion" : " is-dawn")}>
            {activeShowcase.afterlifeMultiple.toFixed(2)}×
          </span>
          <span class="el-kpi-label">{activeShowcase.regimeLabel}</span>
          <span class="el-kpi-sub">
            D100 {formatCompactQty(activeShowcase.scoreD100)} → D{activeShowcase.afterlifeEndDay}{" "}
            {formatCompactQty(activeShowcase.scoreEnd)}
          </span>
        </div>

        <div class="el-kpi" data-kpi="bottlenecks">
          <span
            class={
              "el-kpi-val" +
              (analyzed.criticalCount > 0
                ? " is-vermilion"
                : analyzed.warningCount > 0
                  ? " is-dawn"
                  : "")
            }
          >
            {analyzed.rawStrainedCount}/4 raw
          </span>
          <span class="el-kpi-label">Raw chains strained</span>
          <span class="el-kpi-sub">
            {analyzed.criticalCount} critical · {analyzed.warningCount} warning
            {analyzed.tightCount > 0 ? ` · ${analyzed.tightCount} tight` : ""} ·{" "}
            {analyzed.healthyCount} healthy
          </span>
        </div>

        <div class="el-kpi" data-kpi="shortest-runway">
          <span
            class={
              "el-kpi-val" +
              (analyzed.shortestRunwayGood?.starvationRisk === "critical" ? " is-vermilion" : "")
            }
          >
            {analyzed.shortestRunwayGood
              ? `${analyzed.shortestRunwayGood.node.label} · ${formatRunway(analyzed.shortestRunwayGood.daysOfRunway)}`
              : "No deficit"}
          </span>
          <span class="el-kpi-label">Shortest net runway</span>
          <span class="el-kpi-sub">
            {analyzed.shortestRunwayGood
              ? `${formatCompactQty(analyzed.shortestRunwayGood.stock)} stock at ${formatSignedFlow(analyzed.shortestRunwayGood.netFlowPerDay)}`
              : "All ten goods non-negative"}
          </span>
        </div>

        <div class="el-kpi">
          <span class="el-kpi-val">{analyzed.rawStockValueSharePct.toFixed(1)}%</span>
          <span class="el-kpi-label">Raw reserve value share</span>
          <span class="el-kpi-sub">
            {activeShowcase.totalBuildings.toLocaleString("en-US")} buildings ·{" "}
            {activeShowcase.workers.toLocaleString("en-US")} workers
          </span>
        </div>
      </div>

      {/* Diagnostic Banner */}
      <div class={"el-case-banner" + (isReversal ? " is-reversal" : "")}>
        <div class="el-case-head">
          <h3 class="el-case-title">{activeShowcase.headline}</h3>
          <span class="el-case-meta">
            {activeShowcase.policies} policies · {activeShowcase.signals} signals ·{" "}
            {activeShowcase.monuments} monuments
          </span>
        </div>
        <p class="el-case-summary">{activeShowcase.summary}</p>
      </div>

      {/* Interactive 10-Good Supply Chain Graph */}
      <div class="el-graph-section">
        <div class="el-section-head">
          <div>
            <h3 class="el-section-title">Production chain graph</h3>
            <p class="el-section-note">
              Click or hover any good to trace its upstream suppliers, downstream processors, and bottleneck exposure.
            </p>
          </div>
          <div class="el-legend" aria-label="Bottleneck severity legend">
            <span class="el-legend-item">
              <span class="el-swatch el-swatch--critical" aria-hidden="true" />
              Critical (≤7d)
            </span>
            <span class="el-legend-item">
              <span class="el-swatch el-swatch--warning" aria-hidden="true" />
              Warning (thin / ≤30d)
            </span>
            <span class="el-legend-item">
              <span class="el-swatch el-swatch--healthy" aria-hidden="true" />
              Balanced / surplus
            </span>
          </div>
        </div>

        <SupplyChainGraphSvg
          analyzed={analyzed}
          focusedGood={focusedGood}
          pinnedGood={pinnedGood}
          connectedSet={connectedSet}
          onHoverGood={setHoveredGood}
          onSelectGood={handleTogglePin}
        />

        {/* Synchronized Focused Good Inspector Strip */}
        <div class="el-focus-bar" data-focused-good={focusedAnalysis.id}>
          <div class="el-focus-identity">
            <span class={`el-focus-icon ${riskClass(focusedAnalysis.starvationRisk)}`}>
              <GoodIcon good={focusedAnalysis.id} size={20} />
            </span>
            <div class="el-focus-title-block">
              <div class="el-focus-name-row">
                <span class="el-focus-name">{focusedAnalysis.node.label}</span>
                <span class={`el-risk-stamp ${riskClass(focusedAnalysis.starvationRisk)}`}>
                  {formatRiskLabel(focusedAnalysis.starvationRisk)}
                </span>
                <span class="el-focus-building">
                  {focusedAnalysis.metrics.producerBuildings.toLocaleString("en-US")}{" "}
                  {focusedAnalysis.node.producerPlural} ·{" "}
                  {focusedAnalysis.metrics.staffedWorkers.toLocaleString("en-US")} workers
                </span>
                {pinnedGood && (
                  <button
                    type="button"
                    class="el-clear-pin-btn"
                    onClick={() => setPinnedGood(null)}
                  >
                    Clear pin
                  </button>
                )}
              </div>
              <span class="el-focus-reason">{focusedAnalysis.riskReason}</span>
            </div>
          </div>

          <div class="el-focus-metrics">
            <span class="el-focus-stat">
              <span class="el-focus-stat-lbl">Stock</span>
              <span class="el-focus-stat-val">
                {focusedAnalysis.stock.toLocaleString("en-US")}
              </span>
            </span>
            <span class="el-focus-stat">
              <span class="el-focus-stat-lbl">In/d</span>
              <span class="el-focus-stat-val">
                +{focusedAnalysis.grossInPerDay.toLocaleString("en-US")}
              </span>
            </span>
            <span class="el-focus-stat">
              <span class="el-focus-stat-lbl">Out/d</span>
              <span class="el-focus-stat-val">
                -{focusedAnalysis.grossOutPerDay.toLocaleString("en-US")}
              </span>
            </span>
            <span class="el-focus-stat">
              <span class="el-focus-stat-lbl">Runway</span>
              <span
                class={
                  "el-focus-stat-val" +
                  (focusedAnalysis.starvationRisk === "critical" ? " is-vermilion" : "")
                }
              >
                {formatRunway(focusedAnalysis.daysOfRunway)}
              </span>
            </span>
            <span class="el-focus-stat">
              <span class="el-focus-stat-lbl">Cover</span>
              <span class="el-focus-stat-val">
                {formatBufferCover(focusedAnalysis.bufferCoverDays)}
              </span>
            </span>
          </div>

          {(focusedAnalysis.node.inputs.length > 0 ||
            focusedAnalysis.node.feedsInto.length > 0) && (
            <div class="el-focus-links">
              {focusedAnalysis.node.inputs.length > 0 && (
                <span class="el-link-group">
                  <span class="el-link-label">Requires:</span>
                  {focusedAnalysis.node.inputs.map((inId) => (
                    <button
                      key={inId}
                      type="button"
                      class="el-chain-jump-btn"
                      onClick={() => setPinnedGood(inId)}
                    >
                      {SUPPLY_CHAIN_NODE_MAP[inId].label}
                    </button>
                  ))}
                </span>
              )}
              {focusedAnalysis.node.feedsInto.length > 0 && (
                <span class="el-link-group">
                  <span class="el-link-label">Feeds:</span>
                  {focusedAnalysis.node.feedsInto.map((outId) => (
                    <button
                      key={outId}
                      type="button"
                      class="el-chain-jump-btn"
                      onClick={() => setPinnedGood(outId)}
                    >
                      {SUPPLY_CHAIN_NODE_MAP[outId].label}
                    </button>
                  ))}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Tabular 10-Good Stock & Flow Ledger */}
      <div class="el-table-section">
        <div class="el-table-head">
          <div>
            <h3 class="el-section-title">Ten-good stock and flow ledger</h3>
            <p class="el-section-note">
              {includeConstruction
                ? "Daily outflows include Day 100 processing, steady-state active-house consumption, trader sales, and Day 99 construction spend."
                : "Daily outflows reflect Day 100 processing, steady-state consumption from Day 100 active houses, and trader sales."}
            </p>
          </div>

          <div class="el-filter-group" role="group" aria-label="Filter goods by tier or risk">
            {(
              [
                ["all", `All (${analyzed.goods.length})`],
                ["bottlenecks", `Bottlenecks (${bottleneckCount})`],
                ["raw", "Raw (4)"],
                ["processed", "Processed (5)"],
                ["treasury", "Coin"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                data-tier-filter={key}
                aria-pressed={tierFilter === key}
                class={"el-filter-btn" + (tierFilter === key ? " is-active" : "")}
                onClick={() => setTierFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div class="el-table-wrap">
          <table class="el-table">
            <thead>
              <tr>
                <th scope="col">
                  <button
                    type="button"
                    class={"el-sort-btn" + (sortCol === "chain" ? " is-sorted" : "")}
                    data-sort-col="chain"
                    onClick={() => handleSortClick("chain")}
                  >
                    Good {sortCol === "chain" ? (sortDir === "asc" ? "↑" : "↓") : ""}
                  </button>
                </th>
                <th scope="col">Tier</th>
                <th scope="col" class="is-right">
                  <button
                    type="button"
                    class={"el-sort-btn is-right" + (sortCol === "stock" ? " is-sorted" : "")}
                    data-sort-col="stock"
                    onClick={() => handleSortClick("stock")}
                  >
                    Day 100 stock {sortCol === "stock" ? (sortDir === "asc" ? "↑" : "↓") : ""}
                  </button>
                </th>
                <th scope="col" class="is-right">
                  <button
                    type="button"
                    class={"el-sort-btn is-right" + (sortCol === "in" ? " is-sorted" : "")}
                    data-sort-col="in"
                    onClick={() => handleSortClick("in")}
                  >
                    In / day {sortCol === "in" ? (sortDir === "asc" ? "↑" : "↓") : ""}
                  </button>
                </th>
                <th scope="col" class="is-right">
                  <button
                    type="button"
                    class={"el-sort-btn is-right" + (sortCol === "out" ? " is-sorted" : "")}
                    data-sort-col="out"
                    onClick={() => handleSortClick("out")}
                  >
                    Out / day {sortCol === "out" ? (sortDir === "asc" ? "↑" : "↓") : ""}
                  </button>
                </th>
                <th scope="col" class="is-right">
                  <button
                    type="button"
                    class={"el-sort-btn is-right" + (sortCol === "net" ? " is-sorted" : "")}
                    data-sort-col="net"
                    onClick={() => handleSortClick("net")}
                  >
                    Net / day {sortCol === "net" ? (sortDir === "asc" ? "↑" : "↓") : ""}
                  </button>
                </th>
                <th scope="col" class="is-right">
                  <button
                    type="button"
                    class={"el-sort-btn is-right" + (sortCol === "runway" ? " is-sorted" : "")}
                    data-sort-col="runway"
                    onClick={() => handleSortClick("runway")}
                  >
                    Runway {sortCol === "runway" ? (sortDir === "asc" ? "↑" : "↓") : ""}
                  </button>
                </th>
                <th scope="col" class="is-right">
                  <button
                    type="button"
                    class={"el-sort-btn is-right" + (sortCol === "risk" ? " is-sorted" : "")}
                    data-sort-col="risk"
                    onClick={() => handleSortClick("risk")}
                  >
                    Status {sortCol === "risk" ? (sortDir === "asc" ? "↑" : "↓") : ""}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={8} class="el-empty-row">
                    No goods match this filter in {activeShowcase.runId}.
                  </td>
                </tr>
              ) : (
                visibleRows.map((item) => {
                  const isHighlighted = activeHighlightGood === item.id;
                  const isFocused = focusedGood === item.id;
                  const isDimmed = connectedSet !== null && !connectedSet.has(item.id);
                  const outBreakdown = [
                    item.metrics.processingOutPerDay > 0
                      ? `Processing -${item.metrics.processingOutPerDay.toLocaleString("en-US")}`
                      : null,
                    item.metrics.householdOutPerDay > 0
                      ? `${item.id === "coin" ? "Upkeep" : "Houses"} -${item.metrics.householdOutPerDay.toLocaleString("en-US")}`
                      : null,
                    item.metrics.tradeSalesOutPerDay > 0
                      ? `Sales -${item.metrics.tradeSalesOutPerDay.toLocaleString("en-US")}`
                      : null,
                    item.constructionIncludedPerDay > 0
                      ? `D99 build -${item.constructionIncludedPerDay.toLocaleString("en-US")}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ");

                  return (
                    <tr
                      key={item.id}
                      data-ledger-row={item.id}
                      data-risk={item.starvationRisk}
                      class={
                        `el-row ${riskClass(item.starvationRisk)}` +
                        (isHighlighted || isFocused ? " is-highlighted" : "") +
                        (isDimmed ? " is-dimmed" : "")
                      }
                      onMouseEnter={() => setHoveredGood(item.id)}
                      onMouseLeave={() => setHoveredGood((cur) => (cur === item.id ? null : cur))}
                      onClick={() => handleTogglePin(item.id)}
                    >
                      <th scope="row" class="el-cell-good">
                        <button
                          type="button"
                          class="el-good-btn"
                          aria-pressed={pinnedGood === item.id}
                          onFocus={() => setHoveredGood(item.id)}
                          onBlur={() => setHoveredGood((cur) => (cur === item.id ? null : cur))}
                        >
                          <span class="el-row-icon">
                            <GoodIcon good={item.id} size={18} />
                          </span>
                          <span class="el-row-name-wrap">
                            <span class="el-row-name">{item.node.label}</span>
                            <span class="el-row-sub">
                              {item.metrics.producerBuildings.toLocaleString("en-US")}{" "}
                              {item.node.producerPlural}
                            </span>
                          </span>
                        </button>
                      </th>
                      <td class="el-cell-tier">{formatTierLabel(item.node.tier)}</td>
                      <td class="el-cell-num">
                        <span class="el-num-main">{item.stock.toLocaleString("en-US")}</span>
                        {item.metrics.listedStock > 0 && (
                          <span class="el-num-sub">
                            {formatCompactQty(item.metrics.listedStock)} listed
                          </span>
                        )}
                      </td>
                      <td class="el-cell-num">
                        +{item.grossInPerDay.toLocaleString("en-US")}
                      </td>
                      <td class="el-cell-num" title={outBreakdown || "Zero daily outflow"}>
                        {item.grossOutPerDay > 0
                          ? `-${item.grossOutPerDay.toLocaleString("en-US")}`
                          : "0"}
                      </td>
                      <td
                        class={
                          "el-cell-num el-cell-net" +
                          (item.netFlowPerDay < 0
                            ? " is-neg"
                            : item.netFlowPerDay > 0
                              ? " is-pos"
                              : "")
                        }
                      >
                        {item.netFlowPerDay > 0
                          ? `+${item.netFlowPerDay.toLocaleString("en-US")}`
                          : item.netFlowPerDay.toLocaleString("en-US")}
                      </td>
                      <td class="el-cell-num">
                        <span
                          class={
                            "el-num-main" +
                            (item.starvationRisk === "critical" ? " is-vermilion" : "")
                          }
                        >
                          {formatRunway(item.daysOfRunway)}
                        </span>
                        {item.bufferCoverDays !== null && item.bufferCoverDays < 0.5 && (
                          <span class="el-num-sub">
                            {formatBufferCover(item.bufferCoverDays)} cover
                          </span>
                        )}
                      </td>
                      <td class="el-cell-status">
                        <span
                          class={`el-risk-stamp ${riskClass(item.starvationRisk)}`}
                          title={item.riskReason}
                        >
                          {formatRiskLabel(item.starvationRisk)}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <footer class="el-provenance">
          <span>{activeShowcase.provenanceNote}</span>
          <span>Act II records score only after Day 100.</span>
        </footer>
      </div>
    </section>
  );
}
