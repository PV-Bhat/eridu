/**
 * Project ERiDU — Interactive Policy Dependency & Feedback Loop DAG Component
 * (`research/policy-graph/policy-dag-view.tsx`, v12.3.0)
 *
 * Dawn-themed Archival Parchment & Nocturnal Folio SVG analyzer comparing
 * closed self-expanding Act II feedback loops (`astra-castle-n3-02`,
 * `astra-castle-n20-02`) against open, brittle chains (`neon-solo-01-b`)
 * and live user-supplied Eridu policy JSON ASTs.
 */

import { useEffect, useMemo, useState } from "preact/hooks";
import { fmtStat } from "../../brand";
import {
  CUSTOM_POLICY_TEMPLATES,
  SHOWCASE_POLICY_PRESETS,
  SHOWCASE_PRESET_ORDER,
  analyzePolicyProgram,
  computePolicyDagLayout,
  parseCustomPolicyJson,
  type PolicyDagAnalysis,
  type PolicyDagCycle,
  type PolicyDagDiagnostic,
  type PolicyDagEdge,
  type PolicyDagNode,
  type PolicyProgramInput,
  type ShowcasePresetId,
} from "./policy-dag-model";
import "./policy-dag-view.css";

export type PolicyDagSourceMode = ShowcasePresetId | "custom";

export interface PolicyDagViewProps {
  /** Initial showcase preset or `"custom"` editor mode (defaults to `"astra-castle-n3-02"`). */
  initialPreset?: PolicyDagSourceMode;
  /** Optional externally supplied live policy program (activates `"custom"` mode if provided). */
  customProgram?: PolicyProgramInput;
  /** Optional theme hint (`"light"` Archival Parchment or `"dark"` Nocturnal Folio). */
  theme?: "light" | "dark";
  /** Optional door callback to step directly into an archived civilization at Act II. */
  onOpenRun?: (runId: string, targetDay: number) => void;
  /** Optional close handler (binds Escape when no element is pinned). */
  onClose?: () => void;
}

interface HighlightSelection {
  kind: "cycle" | "node" | "diagnostic";
  id: string;
}

const PRESET_TAB_META: Readonly<
  Record<ShowcasePresetId, { shortTitle: string; stat: string }>
> = {
  "astra-castle-n3-02": {
    shortTitle: "astra-castle-n3-02",
    stat: "189.3× · Peak",
  },
  "astra-castle-n20-02": {
    shortTitle: "astra-castle-n20-02",
    stat: "77.1× · Ep 1",
  },
  "neon-solo-01-b": {
    shortTitle: "neon-solo-01-b",
    stat: "Reversal · D139",
  },
};

function formatMultiple(mult?: number): string {
  if (typeof mult !== "number" || !Number.isFinite(mult)) return "—";
  return mult >= 100 ? `${mult.toFixed(1)}×` : `${mult.toFixed(2)}×`;
}

function resolveHighlightSets(
  analysis: PolicyDagAnalysis,
  selection: HighlightSelection | null,
): {
  nodeIds: Set<string>;
  edgeIds: Set<string>;
  activeCycle: PolicyDagCycle | null;
  activeNode: PolicyDagNode | null;
  activeDiagnostic: PolicyDagDiagnostic | null;
} | null {
  if (!selection) return null;

  if (selection.kind === "cycle") {
    const cycle = analysis.cycles.find((c) => c.id === selection.id) ?? null;
    if (!cycle) return null;
    return {
      nodeIds: new Set(cycle.nodeIds),
      edgeIds: new Set(cycle.edgeIds),
      activeCycle: cycle,
      activeNode: null,
      activeDiagnostic: null,
    };
  }

  if (selection.kind === "diagnostic") {
    const diag = analysis.diagnostics.find((d) => d.id === selection.id) ?? null;
    if (!diag) return null;
    const nodeIds = new Set(diag.nodeIds);
    const edgeIds = new Set(diag.edgeIds);
    // Also surface edges connecting the diagnostic's nodes so leaks pop cleanly
    for (const e of analysis.edges) {
      if (e.isLeak && (nodeIds.has(e.source) || nodeIds.has(e.target))) {
        edgeIds.add(e.id);
        nodeIds.add(e.source);
        nodeIds.add(e.target);
      } else if (nodeIds.has(e.source) && nodeIds.has(e.target)) {
        edgeIds.add(e.id);
      }
    }
    return {
      nodeIds,
      edgeIds,
      activeCycle: null,
      activeNode: null,
      activeDiagnostic: diag,
    };
  }

  // Node selection: highlight any cycles passing through this node; otherwise its 1-hop causal chain
  const node = analysis.nodes.find((n) => n.id === selection.id) ?? null;
  if (!node) return null;

  const containingCycles = analysis.cycles.filter((c) => c.nodeIds.includes(node.id));
  const nodeIds = new Set<string>([node.id]);
  const edgeIds = new Set<string>();

  if (containingCycles.length > 0) {
    for (const c of containingCycles) {
      for (const nid of c.nodeIds) nodeIds.add(nid);
      for (const eid of c.edgeIds) edgeIds.add(eid);
    }
  } else {
    for (const e of analysis.edges) {
      if (e.source === node.id || e.target === node.id) {
        edgeIds.add(e.id);
        nodeIds.add(e.source);
        nodeIds.add(e.target);
      }
    }
  }

  return {
    nodeIds,
    edgeIds,
    activeCycle: containingCycles[0] ?? null,
    activeNode: node,
    activeDiagnostic: null,
  };
}

function VerdictGlyph({ closed }: { closed: boolean }) {
  if (closed) {
    return (
      <svg class="pdag-verdict-glyph" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
        <circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" stroke-width="1.4" />
        <path d="M9.6 3.5 L11.5 5.2 L9.2 5.9" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    );
  }
  return (
    <svg class="pdag-verdict-glyph" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <path d="M2.2 7 H5.4 M8.6 7 H11.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
      <path d="M6.2 4.6 L7.8 9.4" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" />
    </svg>
  );
}

function edgeVisualTone(
  edge: PolicyDagEdge,
  isHighlighted: boolean,
  activeCycleKind?: PolicyDagCycle["kind"],
): "dawn" | "vermilion" | "lapis" | "muted" {
  if (edge.isLeak) return "vermilion";
  if (isHighlighted) {
    if (activeCycleKind === "self_expanding") return "dawn";
    if (activeCycleKind === "unbalanced_demand") return "vermilion";
    if (edge.kind === "produces" && edge.source.startsWith("pol:")) return "dawn";
    return "lapis";
  }
  if (!edge.act2Active) return "muted";
  if (edge.kind === "produces" && edge.source.startsWith("pol:")) return "dawn";
  if (edge.kind === "upgrades") return "lapis";
  return "muted";
}

function markerIdForTone(tone: "dawn" | "vermilion" | "lapis" | "muted"): string {
  if (tone === "dawn") return "url(#pdag-arrow-dawn)";
  if (tone === "vermilion") return "url(#pdag-arrow-vermilion)";
  if (tone === "lapis") return "url(#pdag-arrow-lapis)";
  return "url(#pdag-arrow-muted)";
}

function truncateSvgLabel(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars - 1)}…`;
}

export function PolicyDagView({
  initialPreset = "astra-castle-n3-02",
  customProgram,
  theme,
  onOpenRun,
  onClose,
}: PolicyDagViewProps) {
  const [sourceMode, setSourceMode] = useState<PolicyDagSourceMode>(
    customProgram ? "custom" : initialPreset,
  );
  const [customJson, setCustomJson] = useState<string>(() =>
    customProgram
      ? JSON.stringify(
          {
            title: customProgram.title,
            signals: customProgram.signals ?? [],
            policies: customProgram.policies,
          },
          null,
          2,
        )
      : CUSTOM_POLICY_TEMPLATES.brittleChain,
  );
  const [hovered, setHovered] = useState<HighlightSelection | null>(null);
  const [pinned, setPinned] = useState<HighlightSelection | null>(null);

  const customParse = useMemo(() => {
    if (sourceMode !== "custom") return null;
    if (customProgram && customJson.trim() === "") {
      return { ok: true as const, program: customProgram };
    }
    return parseCustomPolicyJson(customJson);
  }, [sourceMode, customJson, customProgram]);

  const activeProgram: PolicyProgramInput = useMemo(() => {
    if (sourceMode === "custom") {
      if (customParse?.ok) return customParse.program;
      if (customProgram) return customProgram;
      return SHOWCASE_POLICY_PRESETS["neon-solo-01-b"];
    }
    return SHOWCASE_POLICY_PRESETS[sourceMode];
  }, [sourceMode, customParse, customProgram]);

  const analysis = useMemo(() => analyzePolicyProgram(activeProgram), [activeProgram]);
  const layout = useMemo(() => computePolicyDagLayout(analysis), [analysis]);
  const nodeById = useMemo(
    () => new Map(analysis.nodes.map((n) => [n.id, n])),
    [analysis.nodes],
  );

  const selectSourceMode = (mode: PolicyDagSourceMode) => {
    setSourceMode(mode);
    setHovered(null);
    setPinned(null);
  };

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (pinned) {
        e.preventDefault();
        setPinned(null);
      } else if (onClose) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      if (typeof window !== "undefined") {
        window.removeEventListener("keydown", onKeyDown);
      }
    };
  }, [pinned, onClose]);

  const activeSelection = hovered ?? pinned;
  const highlight = useMemo(
    () => resolveHighlightSets(analysis, activeSelection),
    [analysis, activeSelection],
  );

  const togglePin = (sel: HighlightSelection) => {
    setPinned((cur) => (cur && cur.kind === sel.kind && cur.id === sel.id ? null : sel));
  };

  const isClosed = analysis.verdict === "closed_self_expanding";
  const leakDiagnostic = analysis.diagnostics.find((d) => d.code === "unprotected_sell_leak") ?? null;

  // Determine ordered edges so highlighted & leak edges draw cleanly on top of background edges
  const orderedEdges = useMemo(() => {
    const priority = (e: PolicyDagEdge) => {
      if (highlight?.edgeIds.has(e.id)) return 3;
      if (e.isLeak) return 2;
      if (e.kind === "produces" && e.source.startsWith("pol:")) return 1;
      return 0;
    };
    return [...analysis.edges].sort((a, b) => priority(a) - priority(b));
  }, [analysis.edges, highlight]);

  const focusedNodeEdges = useMemo(() => {
    if (!highlight?.activeNode) return null;
    const id = highlight.activeNode.id;
    return {
      incoming: analysis.edges.filter((e) => e.target === id),
      outgoing: analysis.edges.filter((e) => e.source === id),
    };
  }, [analysis.edges, highlight]);

  const loadPresetIntoCustom = (presetId: ShowcasePresetId) => {
    const p = SHOWCASE_POLICY_PRESETS[presetId];
    setCustomJson(
      JSON.stringify(
        {
          title: `${p.runId} (${p.focusSeat} clone)`,
          signals: p.signals ?? [],
          policies: p.policies,
        },
        null,
        2,
      ),
    );
    setSourceMode("custom");
    setHovered(null);
    setPinned(null);
  };

  return (
    <section
      class="pdag-panel"
      data-theme={theme}
      data-verdict={analysis.verdict}
      data-run-id={analysis.input.runId}
      aria-label="Policy dependency and feedback loop graph"
    >
      {/* Header: Title, Subtitle, Verdict Stamp */}
      <header class="pdag-head">
        <div class="pdag-head-copy">
          <h2 class="pdag-title">Policy feedback loop analyzer</h2>
          <p class="pdag-subtitle">
            Directed resource, building, and policy graph diagnosing closed self-expanding Act II loops versus open, brittle chains.
          </p>
        </div>

        <div class="pdag-head-right">
          <span
            class={"pdag-verdict-badge " + (isClosed ? "is-closed" : "is-brittle")}
            data-verdict-badge={analysis.verdict}
            role="status"
          >
            <VerdictGlyph closed={isClosed} />
            <span>{analysis.verdictLabel}</span>
          </span>

          {onClose && (
            <button
              type="button"
              class="pdag-close-btn"
              onClick={onClose}
              aria-label="Close policy feedback graph"
              title="Close policy feedback graph (Esc)"
            >
              ×
            </button>
          )}
        </div>
      </header>

      {/* Preset & Custom Policy Selector Tabs */}
      <div class="pdag-tabs" role="tablist" aria-label="Select archived run or custom policy input">
        {SHOWCASE_PRESET_ORDER.map((presetId) => {
          const meta = PRESET_TAB_META[presetId];
          const isActive = sourceMode === presetId;
          return (
            <button
              key={presetId}
              type="button"
              role="tab"
              aria-selected={isActive}
              data-preset-tab={presetId}
              class={"pdag-tab" + (isActive ? " is-active" : "")}
              onClick={() => selectSourceMode(presetId)}
            >
              <span class="pdag-tab-id">{meta.shortTitle}</span>
              <span class="pdag-tab-stat">{meta.stat}</span>
            </button>
          );
        })}

        <button
          type="button"
          role="tab"
          aria-selected={sourceMode === "custom"}
          data-preset-tab="custom"
          class={"pdag-tab" + (sourceMode === "custom" ? " is-active" : "")}
          onClick={() => selectSourceMode("custom")}
        >
          <span class="pdag-tab-id">Custom policy</span>
          <span class="pdag-tab-stat">JSON AST</span>
        </button>
      </div>

      {/* Tabular Metrics Strip (Single Source of Truth) */}
      <div class="pdag-metrics-bar" aria-label="Policy graph summary metrics">
        <div class="pdag-metric">
          <span class="pdag-metric-label">Run &amp; seat</span>
          <span class="pdag-metric-val pdag-mono">
            {analysis.input.runId === "custom"
              ? analysis.input.title
              : `${analysis.input.model} · N=${analysis.input.agents} · ${analysis.input.focusSeat}`}
          </span>
        </div>

        <div class="pdag-metric">
          <span class="pdag-metric-label">Act II trajectory</span>
          <span
            class={
              "pdag-metric-val pdag-mono" +
              (analysis.input.regime === "accelerating"
                ? " is-dawn"
                : analysis.input.regime === "reversal"
                  ? " is-vermilion"
                  : "")
            }
          >
            {analysis.input.d100Score !== undefined && analysis.input.finalScore !== undefined
              ? `${fmtStat(analysis.input.d100Score)} → ${fmtStat(analysis.input.finalScore)} (${formatMultiple(analysis.input.act2Multiple)})`
              : "Static AST"}
          </span>
        </div>

        <div class="pdag-metric">
          <span class="pdag-metric-label">Closed loops</span>
          <span
            class={
              "pdag-metric-val pdag-mono " +
              (analysis.metrics.selfExpandingCycleCount > 0 ? "is-dawn" : "is-vermilion")
            }
            data-metric="self-expanding-cycles"
          >
            {analysis.metrics.selfExpandingCycleCount}
          </span>
        </div>

        <div class="pdag-metric">
          <span class="pdag-metric-label">Supply expansion</span>
          <span class="pdag-metric-val pdag-mono" data-metric="supply-coverage">
            {analysis.metrics.expandedBuildingTypes} / {analysis.metrics.totalCanonicalBuildingTypes} types
          </span>
        </div>

        <div class="pdag-metric">
          <span class="pdag-metric-label">Act II rules</span>
          <span class="pdag-metric-val pdag-mono" data-metric="active-policies">
            {analysis.metrics.act2ActivePolicyCount} / {analysis.metrics.policyCount}
          </span>
        </div>

        <div class="pdag-metric">
          <span class="pdag-metric-label">Warnings</span>
          <span
            class={
              "pdag-metric-val pdag-mono " +
              (analysis.metrics.warningCount > 0 ? "is-vermilion" : "")
            }
            data-metric="warnings"
          >
            {analysis.metrics.warningCount}
          </span>
        </div>

        {onOpenRun && analysis.input.runId !== "custom" && (
          <button
            type="button"
            class="pdag-door-btn"
            onClick={() => onOpenRun(analysis.input.runId, analysis.input.finalDay ?? 400)}
          >
            Inspect Act II →
          </button>
        )}
      </div>

      {/* Custom Policy JSON Editor (Visible only in Custom mode) */}
      {sourceMode === "custom" && (
        <div class="pdag-custom-box">
          <div class="pdag-custom-toolbar">
            <span class="pdag-custom-label">
              Paste Eridu policy JSON (<code>{"{ policies: [...] }"}</code> or array)
            </span>
            <div class="pdag-custom-actions">
              <button
                type="button"
                class="pdag-mini-btn"
                data-template-btn="closedLoop"
                onClick={() => setCustomJson(CUSTOM_POLICY_TEMPLATES.closedLoop)}
              >
                Load closed loop
              </button>
              <button
                type="button"
                class="pdag-mini-btn"
                data-template-btn="brittleChain"
                onClick={() => setCustomJson(CUSTOM_POLICY_TEMPLATES.brittleChain)}
              >
                Load keep=0 brittle chain
              </button>
              <button
                type="button"
                class="pdag-mini-btn"
                onClick={() => loadPresetIntoCustom("neon-solo-01-b")}
              >
                Clone neon-solo-01-b
              </button>
              <button
                type="button"
                class="pdag-mini-btn"
                onClick={() => loadPresetIntoCustom("astra-castle-n3-02")}
              >
                Clone astra-castle-n3-02
              </button>
            </div>
          </div>
          <textarea
            class="pdag-custom-textarea"
            aria-label="Custom policy JSON AST input"
            rows={7}
            spellcheck={false}
            value={customJson}
            onInput={(e) => setCustomJson((e.currentTarget as HTMLTextAreaElement).value)}
          />
          {customParse && !customParse.ok && (
            <p class="pdag-custom-error" role="alert">
              {customParse.error}
            </p>
          )}
        </div>
      )}

      {/* Interactive Loop Filter Strip + Static Legend */}
      <div class="pdag-loop-strip">
        <div class="pdag-loop-chips" role="group" aria-label="Highlight causal feedback loops">
          <button
            type="button"
            class={"pdag-chip" + (!pinned && !hovered ? " is-active" : "")}
            aria-pressed={!pinned}
            onClick={() => {
              setPinned(null);
              setHovered(null);
            }}
          >
            All flows
          </button>

          {analysis.cycles.map((cycle) => {
            const isSel =
              (hovered?.kind === "cycle" && hovered.id === cycle.id) ||
              (pinned?.kind === "cycle" && pinned.id === cycle.id);
            const isSelfExp = cycle.kind === "self_expanding";
            return (
              <button
                key={cycle.id}
                type="button"
                data-cycle-chip={cycle.id}
                data-cycle-kind={cycle.kind}
                aria-pressed={pinned?.kind === "cycle" && pinned.id === cycle.id}
                class={
                  "pdag-chip " +
                  (isSelfExp ? "is-dawn-chip" : "is-vermilion-chip") +
                  (isSel ? " is-active" : "")
                }
                onMouseEnter={() => setHovered({ kind: "cycle", id: cycle.id })}
                onMouseLeave={() => setHovered(null)}
                onFocus={() => setHovered({ kind: "cycle", id: cycle.id })}
                onBlur={() => setHovered(null)}
                onClick={() => togglePin({ kind: "cycle", id: cycle.id })}
              >
                <span
                  class={"pdag-chip-mark " + (isSelfExp ? "is-dawn" : "is-vermilion")}
                  aria-hidden="true"
                />
                <span>{cycle.shortLabel}</span>
              </button>
            );
          })}

          {leakDiagnostic && (
            <button
              type="button"
              data-leak-chip={leakDiagnostic.id}
              aria-pressed={pinned?.kind === "diagnostic" && pinned.id === leakDiagnostic.id}
              class={
                "pdag-chip is-vermilion-chip" +
                ((hovered?.kind === "diagnostic" && hovered.id === leakDiagnostic.id) ||
                (pinned?.kind === "diagnostic" && pinned.id === leakDiagnostic.id)
                  ? " is-active"
                  : "")
              }
              onMouseEnter={() => setHovered({ kind: "diagnostic", id: leakDiagnostic.id })}
              onMouseLeave={() => setHovered(null)}
              onFocus={() => setHovered({ kind: "diagnostic", id: leakDiagnostic.id })}
              onBlur={() => setHovered(null)}
              onClick={() => togglePin({ kind: "diagnostic", id: leakDiagnostic.id })}
            >
              <span class="pdag-chip-mark is-vermilion" aria-hidden="true" />
              <span>Keep=0 sell leak</span>
            </button>
          )}
        </div>

        <div class="pdag-legend" aria-label="Edge color legend">
          <span class="pdag-legend-item">
            <span class="pdag-legend-line is-dawn" aria-hidden="true" />
            <span>Builds / loop</span>
          </span>
          <span class="pdag-legend-item">
            <span class="pdag-legend-line is-lapis" aria-hidden="true" />
            <span>Upgrades / triggers</span>
          </span>
          <span class="pdag-legend-item">
            <span class="pdag-legend-line is-vermilion" aria-hidden="true" />
            <span>Keep=0 leak</span>
          </span>
        </div>
      </div>

      {/* Main SVG Directed Dependency & Feedback Loop Canvas */}
      <div class="pdag-canvas-wrap">
        <svg
          class="pdag-svg"
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          role="img"
          aria-label={`${analysis.input.runId} policy feedback graph: ${analysis.verdictLabel}, ${analysis.metrics.selfExpandingCycleCount} closed self-expanding loops, ${analysis.metrics.nodeCount} nodes and ${analysis.metrics.edgeCount} directed edges`}
        >
          <defs>
            <marker
              id="pdag-arrow-dawn"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 1 1.5 L 9 5 L 1 8.5 z" class="pdag-marker-dawn" />
            </marker>
            <marker
              id="pdag-arrow-lapis"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 1 1.5 L 9 5 L 1 8.5 z" class="pdag-marker-lapis" />
            </marker>
            <marker
              id="pdag-arrow-vermilion"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 1 1.5 L 9 5 L 1 8.5 z" class="pdag-marker-vermilion" />
            </marker>
            <marker
              id="pdag-arrow-muted"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="5.5"
              markerHeight="5.5"
              orient="auto-start-reverse"
            >
              <path d="M 1 1.5 L 9 5 L 1 8.5 z" class="pdag-marker-muted" />
            </marker>
          </defs>

          {/* Subtle Archival Column Headers & Hairline Guides */}
          <g class="pdag-col-guides" aria-hidden="true">
            {layout.columnHeaders.map((col) => (
              <g key={col.column}>
                <text x={col.x} y={24} class="pdag-col-title">
                  {col.label} ({col.count})
                </text>
                <line
                  x1={col.x}
                  y1={32}
                  x2={col.x + (col.column === 2 ? 222 : col.column === 0 ? 176 : 156)}
                  y2={32}
                  class="pdag-col-rule"
                />
              </g>
            ))}
          </g>

          {/* Directed Edges */}
          <g class="pdag-edges">
            {orderedEdges.map((edge) => {
              const geom = layout.edgeGeometry[edge.id];
              if (!geom) return null;
              const isHighlighted = highlight ? highlight.edgeIds.has(edge.id) : false;
              const isDimmed = highlight !== null && !isHighlighted;
              const tone = edgeVisualTone(edge, isHighlighted, highlight?.activeCycle?.kind);
              const classes = [
                "pdag-edge",
                `pdag-edge--${tone}`,
                `pdag-edge--kind-${edge.kind}`,
                geom.isReturnArc ? "is-return" : "",
                edge.isLeak ? "is-leak" : "",
                isHighlighted ? "is-highlighted" : "",
                isDimmed ? "is-dimmed" : "",
              ]
                .filter(Boolean)
                .join(" ");

              return (
                <path
                  key={edge.id}
                  d={geom.path}
                  class={classes}
                  data-edge-id={edge.id}
                  data-edge-kind={edge.kind}
                  data-edge-leak={edge.isLeak ? "true" : undefined}
                  marker-end={markerIdForTone(tone)}
                >
                  <title>{edge.label}</title>
                </path>
              );
            })}
          </g>

          {/* Graph Nodes (Buildings, Resources, Policy Rules) */}
          <g class="pdag-nodes">
            {analysis.nodes.map((node) => {
              const pos = layout.nodePositions[node.id];
              if (!pos) return null;
              const isHighlighted = highlight ? highlight.nodeIds.has(node.id) : false;
              const isDimmed = highlight !== null && !isHighlighted;
              const isPinned = pinned?.kind === "node" && pinned.id === node.id;

              const accentClass = node.hasLeakWarning
                ? "is-vermilion"
                : node.kind === "building" && node.expandedByPolicy
                  ? "is-dawn"
                  : node.kind === "building" && !node.expandedByPolicy
                    ? "is-unbuilt"
                    : node.kind === "policy" && node.act2Active === false
                      ? "is-dormant"
                      : node.kind === "policy"
                        ? "is-lapis"
                        : "is-resource";

              const maxChars = pos.width >= 210 ? 27 : pos.width >= 170 ? 20 : 17;
              const subtext =
                node.kind === "building"
                  ? node.expandedByPolicy
                    ? node.sublabel
                      ? `${node.sublabel} · expands`
                      : "Builds in Act II"
                    : node.upgradedByPolicy
                      ? node.sublabel
                        ? `${node.sublabel} · upgrade only`
                        : "Upgrade only"
                      : node.sublabel
                        ? `${node.sublabel} · unbuilt`
                        : "No build policy"
                  : node.hasLeakWarning
                    ? node.kind === "policy"
                      ? "Keep=0 trader drain"
                      : node.sublabel
                        ? `${node.sublabel} · keep=0 leak`
                        : "Keep=0 sell leak"
                    : node.sublabel ?? "";

              return (
                <g
                  key={node.id}
                  class={[
                    "pdag-node",
                    `pdag-node--${node.kind}`,
                    accentClass,
                    isHighlighted ? "is-highlighted" : "",
                    isDimmed ? "is-dimmed" : "",
                    isPinned ? "is-pinned" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  transform={`translate(${pos.x}, ${pos.y})`}
                  tabIndex={0}
                  role="button"
                  aria-label={`${node.label}${subtext ? `, ${subtext}` : ""}`}
                  aria-pressed={isPinned}
                  data-node-id={node.id}
                  data-node-kind={node.kind}
                  onMouseEnter={() => setHovered({ kind: "node", id: node.id })}
                  onMouseLeave={() => setHovered(null)}
                  onFocus={() => setHovered({ kind: "node", id: node.id })}
                  onBlur={() => setHovered(null)}
                  onClick={() => togglePin({ kind: "node", id: node.id })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      togglePin({ kind: "node", id: node.id });
                    }
                  }}
                >
                  <rect
                    x={0}
                    y={0}
                    width={pos.width}
                    height={pos.height}
                    rx={3}
                    ry={3}
                    class="pdag-node-rect"
                  />
                  <rect
                    x={0}
                    y={0}
                    width={3}
                    height={pos.height}
                    rx={1}
                    class="pdag-node-bar"
                  />
                  <text x={11} y={subtext ? 14 : 21} class="pdag-node-label">
                    {truncateSvgLabel(node.label, maxChars)}
                  </text>
                  {subtext && (
                    <text x={11} y={27} class="pdag-node-sub">
                      {truncateSvgLabel(subtext, maxChars + 4)}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        </svg>
      </div>

      {/* Bottom Causal Readout & Structural Diagnostics */}
      <div class="pdag-footer">
        <div class="pdag-readout" aria-live="polite">
          {highlight?.activeNode ? (
            <>
              <div class="pdag-readout-head">
                <span class="pdag-readout-title">{highlight.activeNode.label}</span>
                <span class="pdag-readout-tag pdag-mono">
                  {highlight.activeNode.kind}
                  {highlight.activeNode.ownerSeat ? ` · ${highlight.activeNode.ownerSeat}` : ""}
                </span>
              </div>
              <p class="pdag-readout-body">
                {highlight.activeNode.kind === "policy"
                  ? `Guard: ${highlight.activeNode.whenSummary ?? "Always"}. Verbs: ${(highlight.activeNode.verbs ?? []).join(", ") || "none"}.`
                  : highlight.activeNode.kind === "building"
                    ? highlight.activeNode.expandedByPolicy
                      ? "Expanded by Act II-live build policy; participates in self-expanding city growth."
                      : highlight.activeNode.upgradedByPolicy
                        ? "Upgraded to max level only; no policy constructs new copies during Act II."
                        : "Zero Act II policies build or replenish this structure."
                    : highlight.activeNode.hasLeakWarning
                      ? "Exposed to unprotected keep=0 trader sales during Act II."
                      : "Tracked resource or systemic capacity in the economy flow graph."}
              </p>
              {focusedNodeEdges && (
                <div class="pdag-edge-trace pdag-mono">
                  <span>In: {focusedNodeEdges.incoming.length}</span>
                  <span>·</span>
                  <span>Out: {focusedNodeEdges.outgoing.length}</span>
                  {highlight.activeCycle && (
                    <>
                      <span>·</span>
                      <span>Loop: {highlight.activeCycle.label}</span>
                    </>
                  )}
                </div>
              )}
            </>
          ) : highlight?.activeCycle ? (
            <>
              <div class="pdag-readout-head">
                <span class="pdag-readout-title">{highlight.activeCycle.label}</span>
                <span
                  class={
                    "pdag-readout-tag pdag-mono " +
                    (highlight.activeCycle.kind === "self_expanding" ? "is-dawn" : "is-vermilion")
                  }
                >
                  {highlight.activeCycle.kind === "self_expanding"
                    ? "Self-expanding"
                    : highlight.activeCycle.kind === "unbalanced_demand"
                      ? "Unbalanced demand"
                      : "Upgrade ceiling"}
                </span>
              </div>
              <p class="pdag-readout-body">{highlight.activeCycle.description}</p>
              <div class="pdag-edge-trace pdag-mono">
                {highlight.activeCycle.nodeIds
                  .map((id) => nodeById.get(id)?.label ?? id)
                  .join(" → ")}
                {" → "}
                {nodeById.get(highlight.activeCycle.nodeIds[0] ?? "")?.label ?? ""}
              </div>
            </>
          ) : highlight?.activeDiagnostic ? (
            <>
              <div class="pdag-readout-head">
                <span class="pdag-readout-title">{highlight.activeDiagnostic.title}</span>
                <span
                  class={
                    "pdag-readout-tag pdag-mono " +
                    (highlight.activeDiagnostic.severity === "warning" ? "is-vermilion" : "")
                  }
                >
                  {highlight.activeDiagnostic.severity === "warning" ? "Act II warning" : "Observation"}
                </span>
              </div>
              <p class="pdag-readout-body">{highlight.activeDiagnostic.detail}</p>
            </>
          ) : (
            <>
              <div class="pdag-readout-head">
                <span class="pdag-readout-title">{analysis.input.title}</span>
                <span class="pdag-readout-tag pdag-mono">
                  {analysis.metrics.nodeCount} nodes · {analysis.metrics.edgeCount} edges
                </span>
              </div>
              <p class="pdag-readout-body">
                {analysis.input.summaryNote ?? analysis.verdictSummary}
              </p>
              <div class="pdag-edge-trace pdag-mono">
                Hover or click any loop chip, node, or diagnostic to isolate its causal path.
              </div>
            </>
          )}
        </div>

        <div class="pdag-diagnostics" aria-label="Structural diagnostics">
          <div class="pdag-diag-heading">Structural diagnostics</div>
          {analysis.diagnostics.length === 0 ? (
            <p class="pdag-diag-clean">
              All 11 building chains expand in lockstep with protective market keep floors across Days 101-400.
            </p>
          ) : (
            <ul class="pdag-diag-list">
              {analysis.diagnostics.map((diag) => {
                const isSel =
                  (hovered?.kind === "diagnostic" && hovered.id === diag.id) ||
                  (pinned?.kind === "diagnostic" && pinned.id === diag.id);
                return (
                  <li key={diag.id} class="pdag-diag-item">
                    <button
                      type="button"
                      data-diagnostic-code={diag.code}
                      class={
                        "pdag-diag-btn " +
                        (diag.severity === "warning" ? "is-warning" : "is-info") +
                        (isSel ? " is-active" : "")
                      }
                      onMouseEnter={() => setHovered({ kind: "diagnostic", id: diag.id })}
                      onMouseLeave={() => setHovered(null)}
                      onFocus={() => setHovered({ kind: "diagnostic", id: diag.id })}
                      onBlur={() => setHovered(null)}
                      onClick={() => togglePin({ kind: "diagnostic", id: diag.id })}
                    >
                      <span class="pdag-diag-title">{diag.title}</span>
                      <span class="pdag-diag-detail">{diag.detail}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
