/**
 * OpenERiDU Sprint 3 — Pure Zero-Text Policy Circuit Layout Solver (`policy/policy-layout.ts`)
 *
 * ZERO DOM · ZERO Preact · ZERO Three.js · ZERO CSS imports.
 * Deterministic left-to-right layout engine converting any `PolicyCircuit` (and optional
 * `PolicyRecord` metadata) into crisp geometric primitives ready for SVG rendering in
 * `<CircuitPlate>` (compact 40px district strip) and `<PolicyTablet>` (full inspector).
 *
 * STRICT HONESTY RULES (Opus R2 + Astra R2 binding):
 * 1. Threshold vessels ALWAYS render the notch + hatched accepted region.
 *    A side pin appears ONLY when evaluation-time evidence (`evalValue`) is finite.
 *    End-of-day stock is NEVER substituted into trigger vessels (EOD belongs strictly
 *    in the Tablet's separate hollow "sunset" reference track).
 * 2. Hollow tracks represent static intent (`thenBranch` / `elseBranch`).
 *    Solid lit tracks appear ONLY when `ConfirmedEffect` records exist in `evidence`.
 * 3. `else` branch renders as a dimmer lower railway-switch track lit ONLY when
 *    evidence confirms `branch === "else"`.
 * 4. `fill` targets render as the peer Request Tray (`loc-request-tray` / `verb-fill`),
 *    NEVER as the Castle crown!
 */

import type {
  ConfirmedEffect,
  PolicyCircuit,
  PolicyCompareOp,
  PolicyExecutionEvidence,
  PolicyOpNode,
  PolicyRecord,
  PolicyRefusalReasonCode,
  PolicyTargetKind,
  PredicateNode,
} from "../types";
import {
  REASON_GLYPH_MAP,
  commodityGlyphId,
  gateGlyphId,
  verbGlyphId,
  type GateState,
  type PolicyGlyphId,
  type RefusalReasonKind,
} from "./policy-glyphs";

export const STRIP_HEIGHT = 64;
export const STRIP_WIDTH = 396;
export const STRIP_PADDING_X = 12;

export const TABLET_MIN_WIDTH = 520;
export const TABLET_PADDING_X = 16;
export const TABLET_PADDING_Y = 14;

export interface LayoutPoint {
  readonly x: number;
  readonly y: number;
}

export interface QuantityToken {
  readonly kind: "bead" | "bundle" | "crate" | "pip";
  readonly x: number;
  readonly y: number;
  readonly size: number;
  /** Hollow = static intent, filled = confirmed effect executed. */
  readonly filled: boolean;
}

export interface QuantityGlyphLayout {
  readonly count: number;
  readonly confirmed: boolean;
  readonly dynamic: boolean;
  readonly tokens: readonly QuantityToken[];
  readonly width: number;
  readonly height: number;
}

export interface ThresholdVesselLayout {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly op: PolicyCompareOp;
  readonly threshold: number;
  readonly upperThreshold?: number;
  /** Normalized notch Y in `[0..1]` inside vessel body (0 = top, 1 = bottom). */
  readonly notchNorm: number;
  /** Optional upper notch Y for `"between"`. */
  readonly upperNotchNorm?: number;
  /** Solid stop = inclusive (`>=`, `<=`, `between`), hollow = strict (`>`, `<`, `!=`), slot = `==`. */
  readonly stopStyle: "solid" | "hollow" | "slot" | "twin" | "split";
  /** Hatched accepted band in normalized vessel coordinates `[y0, y1]` (0 = top, 1 = bottom). */
  readonly acceptedBands: readonly (readonly [number, number])[];
  /** Evaluation-time side pin ONLY when `evalValue` is explicitly present in evidence! */
  readonly evalPinNorm: number | null;
  readonly evalSatisfied: boolean | null;
  /** Optional commodity/metric glyph rendered centered above or beside vessel. */
  readonly glyphId: PolicyGlyphId;
  /** Countable horizontal tick Y-positions (normalized `0..1`) representing the threshold units! */
  readonly tickNorms: readonly number[];
  readonly ariaLabel: string;
}

export interface TriggerNodeLayout {
  readonly id: string;
  readonly kind: PredicateNode["kind"];
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly glyphId?: PolicyGlyphId;
  readonly vessel?: ThresholdVesselLayout;
  readonly children: readonly TriggerNodeLayout[];
  /** Connection segments inside AND bus bar / OR parallel branch / NOT slash. */
  readonly wires: readonly { readonly d: string; readonly lit: boolean }[];
  /** `null` = unknown/no eval evidence (neutral styling, NEVER fake-lit!). */
  readonly lit: boolean | null;
  readonly ariaLabel: string;
}

export interface ActionNodeLayout {
  readonly stepIndex: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly verbGlyphId: PolicyGlyphId;
  readonly goodGlyphId?: PolicyGlyphId;
  readonly goodHex?: string;
  readonly quantity: QuantityGlyphLayout | null;
  readonly confirmed: boolean;
  readonly sealed: boolean;
  readonly targetKind: PolicyTargetKind;
  readonly ariaLabel: string;
}

export interface DestinationEmblemLayout {
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly kind: PolicyTargetKind;
  readonly seat?: string;
  readonly glyphId?: PolicyGlyphId;
  readonly confirmed: boolean;
  readonly ariaLabel: string;
}

export interface SparklineLayout {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly bars: readonly {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly count: number;
    readonly active: boolean;
  }[];
  readonly baselineY: number;
  readonly ariaLabel: string;
}

export interface PolicyTrackSegment {
  readonly id: string;
  readonly d: string;
  readonly branch: "do" | "else" | "main";
  /** Hollow dashed/thin track = static intent; solid glowing track = confirmed execution! */
  readonly confirmed: boolean;
}

export interface PolicyStripLayout {
  readonly ownerSeat: string;
  readonly policyId: string;
  readonly orderIndex: number;
  readonly width: number;
  readonly height: number;
  readonly gateState: GateState;
  readonly gateGlyphId: PolicyGlyphId;
  readonly reasonGlyphId: PolicyGlyphId | null;
  readonly imported: boolean;
  readonly importBroken: boolean;
  readonly isLoop: boolean;
  readonly incompleteStructure: boolean;
  readonly hasElseBranch: boolean;
  readonly doBranchLit: boolean;
  readonly elseBranchLit: boolean;
  readonly ownerEmblem: LayoutPoint & { readonly size: number };
  readonly trigger: TriggerNodeLayout;
  readonly gate: LayoutPoint & { readonly size: number };
  readonly action: ActionNodeLayout | null;
  readonly destination: DestinationEmblemLayout | null;
  readonly sparkline: SparklineLayout;
  readonly tracks: readonly PolicyTrackSegment[];
  readonly badges: readonly PolicyGlyphId[];
  readonly ariaLabel: string;
}

export interface SunsetStockRef {
  readonly good: string;
  readonly glyphId: PolicyGlyphId;
  /** End-of-day stock value displayed strictly as a separate hollow "sunset" marker in Tablet. */
  readonly eodValue: number;
  readonly norm: number;
  readonly ariaLabel: string;
}

export interface PolicyTabletLayout {
  readonly ownerSeat: string;
  readonly policyId: string;
  readonly orderIndex: number;
  readonly version: number;
  readonly width: number;
  readonly height: number;
  readonly gateState: GateState;
  readonly gateGlyphId: PolicyGlyphId;
  readonly reasonGlyphId: PolicyGlyphId | null;
  readonly imported: boolean;
  readonly importBroken: boolean;
  readonly isLoop: boolean;
  readonly incompleteStructure: boolean;
  readonly doBranchLit: boolean;
  readonly elseBranchLit: boolean;
  readonly ownerEmblem: LayoutPoint & { readonly size: number };
  readonly trigger: TriggerNodeLayout;
  readonly gate: LayoutPoint & { readonly size: number };
  readonly thenActions: readonly ActionNodeLayout[];
  readonly elseActions: readonly ActionNodeLayout[];
  readonly thenDestination: DestinationEmblemLayout | null;
  readonly elseDestination: DestinationEmblemLayout | null;
  readonly sparkline: SparklineLayout;
  readonly tracks: readonly PolicyTrackSegment[];
  readonly badges: readonly PolicyGlyphId[];
  readonly confirmedEffectCount: number;
  readonly sunsetStockRefs: readonly SunsetStockRef[];
  readonly ariaLabel: string;
}

const COMMODITY_COLOR_CSS: Readonly<Record<string, string>> = {
  grain: "#d9a441",
  bread: "#c97a3a",
  timber: "#8c5b32",
  wood: "#8c5b32",
  furniture: "#a66c3e",
  clay: "#b96145",
  bricks: "#a64532",
  brick: "#a64532",
  flax: "#6c8c64",
  cloth: "#5e7ca6",
  wine: "#7c3252",
  coin: "#d4af37",
};

const REFUSAL_CODE_TO_KIND: Readonly<Record<PolicyRefusalReasonCode, RefusalReasonKind>> = {
  insufficient_stock: "shortage",
  quota_or_capacity: "capacity",
  insufficient_coin: "insufficient_coin",
  no_open_order: "no_order",
  broken_import: "broken_link",
  other: "blocked",
};

const DEFAULT_VESSEL_CEIL = 20;

/** Normalize a numeric threshold/value cleanly into `[0.12..0.88]` inside a vessel body (0 = top, 1 = bottom). */
function normalizeVesselValue(value: number, scaleMax: number): number {
  const safeMax = Math.max(1, scaleMax);
  const clamped = Math.max(0, Math.min(safeMax, value));
  // Higher values sit higher in the vessel (smaller Y).
  return 0.88 - (clamped / safeMax) * 0.76;
}

function chooseVesselScaleMax(threshold: number, upperThreshold?: number, evalValue?: number | null): number {
  const peak = Math.max(
    Math.abs(threshold),
    upperThreshold !== undefined ? Math.abs(upperThreshold) : 0,
    typeof evalValue === "number" && Number.isFinite(evalValue) ? Math.abs(evalValue) : 0,
  );
  if (peak <= 10) return 12;
  if (peak <= 20) return 24;
  if (peak <= 50) return 60;
  if (peak <= 100) return 120;
  return Math.max(DEFAULT_VESSEL_CEIL, Math.ceil(peak * 1.25));
}

function evaluateComparison(
  op: PolicyCompareOp,
  evalValue: number,
  threshold: number,
  upperThreshold?: number,
): boolean {
  switch (op) {
    case ">":
      return evalValue > threshold;
    case ">=":
      return evalValue >= threshold;
    case "<":
      return evalValue < threshold;
    case "<=":
      return evalValue <= threshold;
    case "==":
      return evalValue === threshold;
    case "!=":
      return evalValue !== threshold;
    case "between": {
      const hi = upperThreshold ?? threshold;
      const lo = Math.min(threshold, hi);
      const max = Math.max(threshold, hi);
      return evalValue >= lo && evalValue <= max;
    }
  }
}

/** Build pure Threshold Vessel layout — strictly honoring evaluation-time evidence rule. */
export function buildThresholdVessel(
  x: number,
  y: number,
  width: number,
  height: number,
  op: PolicyCompareOp,
  threshold: number,
  upperThreshold: number | undefined,
  evalValue: number | null | undefined,
  glyphId: PolicyGlyphId,
  ariaLabel: string,
): ThresholdVesselLayout {
  const hasEval = typeof evalValue === "number" && Number.isFinite(evalValue);
  const scaleMax = chooseVesselScaleMax(threshold, upperThreshold, hasEval ? evalValue : null);
  const notchNorm = normalizeVesselValue(threshold, scaleMax);
  const upperNotchNorm =
    op === "between" && upperThreshold !== undefined
      ? normalizeVesselValue(upperThreshold, scaleMax)
      : undefined;

  let stopStyle: ThresholdVesselLayout["stopStyle"] = "solid";
  let acceptedBands: (readonly [number, number])[] = [];

  switch (op) {
    case ">":
      stopStyle = "hollow";
      acceptedBands = [[0.06, notchNorm]];
      break;
    case ">=":
      stopStyle = "solid";
      acceptedBands = [[0.06, notchNorm]];
      break;
    case "<":
      stopStyle = "hollow";
      acceptedBands = [[notchNorm, 0.94]];
      break;
    case "<=":
      stopStyle = "solid";
      acceptedBands = [[notchNorm, 0.94]];
      break;
    case "==":
      stopStyle = "slot";
      acceptedBands = [[Math.max(0.06, notchNorm - 0.05), Math.min(0.94, notchNorm + 0.05)]];
      break;
    case "!=":
      stopStyle = "split";
      acceptedBands = [
        [0.06, Math.max(0.06, notchNorm - 0.06)],
        [Math.min(0.94, notchNorm + 0.06), 0.94],
      ];
      break;
    case "between": {
      stopStyle = "twin";
      const hiY = Math.min(notchNorm, upperNotchNorm ?? notchNorm);
      const loY = Math.max(notchNorm, upperNotchNorm ?? notchNorm);
      acceptedBands = [[hiY, loY]];
      break;
    }
  }

  // Compute countable horizontal ticks representing threshold magnitude (2px ticks, >=4px gaps;
  // larger thresholds show grouped ticks capped at 6 so gaps always stay legible at 1080p!).
  const tickNorms: number[] = [];
  if (Number.isFinite(threshold) && threshold > 0) {
    const absT = Math.round(Math.abs(threshold));
    const maxVisible = absT <= 6 ? absT : 6;
    const spanTop = Math.min(notchNorm, 0.94 - (maxVisible - 1) * (4.4 / Math.max(24, height)));
    const spanBot = 0.94;
    for (let i = 0; i < maxVisible; i++) {
      const frac = maxVisible === 1 ? 0.5 : i / (maxVisible - 1);
      tickNorms.push(spanBot - frac * (spanBot - spanTop));
    }
  }

  return {
    x,
    y,
    width,
    height,
    op,
    threshold,
    upperThreshold,
    notchNorm,
    upperNotchNorm,
    stopStyle,
    acceptedBands,
    evalPinNorm: hasEval ? normalizeVesselValue(evalValue, scaleMax) : null,
    evalSatisfied: hasEval ? evaluateComparison(op, evalValue, threshold, upperThreshold) : null,
    glyphId,
    tickNorms,
    ariaLabel,
  };
}

/**
 * Lay out sculpted quantity glyphs:
 * - 1–10: raised beads (rows of 5)
 * - 11–99: tied bundles of 10 + remainder beads
 * - >=100: crates per hundred (max 9) + magnitude pips
 * Hollow = static intent, filled = confirmed effect!
 */
export function buildQuantityGlyphLayout(
  qty: number | undefined,
  confirmed: boolean,
  dynamic = false,
  originX = 0,
  originY = 0,
  compact = false,
): QuantityGlyphLayout | null {
  if (dynamic && (qty === undefined || !Number.isFinite(qty) || qty <= 0)) {
    const size = compact ? 5 : 6;
    return {
      count: 0,
      confirmed,
      dynamic: true,
      tokens: [
        { kind: "pip", x: originX, y: originY, size, filled: confirmed },
        { kind: "pip", x: originX + size + 3, y: originY, size, filled: confirmed },
        { kind: "pip", x: originX + (size + 3) * 2, y: originY, size, filled: confirmed },
      ],
      width: (size + 3) * 3 - 3,
      height: size,
    };
  }
  if (qty === undefined || !Number.isFinite(qty) || qty <= 0) return null;

  const count = Math.round(qty);
  const tokens: QuantityToken[] = [];
  const gap = compact ? 2 : 3;

  if (count <= 10) {
    const size = compact ? 8.5 : 8;
    const perRow = 5;
    for (let i = 0; i < count; i++) {
      const col = i % perRow;
      const row = Math.floor(i / perRow);
      tokens.push({
        kind: "bead",
        x: originX + col * (size + gap),
        y: originY + row * (size + gap),
        size,
        filled: confirmed,
      });
    }
    const cols = Math.min(count, perRow);
    const rows = Math.ceil(count / perRow);
    return {
      count,
      confirmed,
      dynamic,
      tokens,
      width: cols * size + (cols - 1) * gap,
      height: rows * size + (rows - 1) * gap,
    };
  }

  if (count < 100) {
    const bundleCount = Math.min(compact ? 3 : 5, Math.floor(count / 10));
    const remainder = Math.min(compact ? 4 : 9, count % 10);
    const bw = compact ? 8 : 10;
    const bh = compact ? 10 : 12;
    let cx = originX;
    for (let i = 0; i < bundleCount; i++) {
      tokens.push({ kind: "bundle", x: cx, y: originY, size: bw, filled: confirmed });
      cx += bw + gap;
    }
    const beadSize = compact ? 4 : 5;
    for (let i = 0; i < remainder; i++) {
      const col = i % 5;
      const row = Math.floor(i / 5);
      tokens.push({
        kind: "bead",
        x: cx + col * (beadSize + 2),
        y: originY + row * (beadSize + 2) + (bh - beadSize * (remainder > 5 ? 2 : 1)) * 0.5,
        size: beadSize,
        filled: confirmed,
      });
    }
    const remCols = Math.min(remainder, 5);
    const totalW = cx - originX + (remCols > 0 ? remCols * (beadSize + 2) - 2 : -gap);
    return { count, confirmed, dynamic, tokens, width: Math.max(bw, totalW), height: bh };
  }

  // >= 100: crates per hundred (max 9) + overflow magnitude pips
  const rawCrates = Math.floor(count / 100);
  const cratesShown = Math.min(compact ? 3 : 9, rawCrates);
  const overflowPips = rawCrates > 9 ? Math.min(3, Math.floor(Math.log10(count))) : 0;
  const cw = compact ? 9 : 11;
  let cx = originX;
  for (let i = 0; i < cratesShown; i++) {
    tokens.push({ kind: "crate", x: cx, y: originY, size: cw, filled: confirmed });
    cx += cw + gap;
  }
  const pipSize = compact ? 3.5 : 4.5;
  for (let i = 0; i < overflowPips; i++) {
    tokens.push({ kind: "pip", x: cx + i * (pipSize + 2), y: originY + (cw - pipSize) * 0.5, size: pipSize, filled: confirmed });
  }
  const width = cx - originX + (overflowPips > 0 ? overflowPips * (pipSize + 2) - 2 : -gap);
  return { count, confirmed, dynamic, tokens, width: Math.max(cw, width), height: cw };
}

/** Resolve the authoritative Mechanical Sunrise Gate state from circuit + evidence. */
export function resolveGateState(circuit: PolicyCircuit): GateState {
  if (circuit.incompleteStructure) return "incomplete";
  if (circuit.paused) return "paused";
  if (circuit.evidence.length === 0) return "idle";

  const hasApplied = circuit.evidence.some((e) => e.outcome === "applied");
  const hasPartial = circuit.evidence.some((e) => e.outcome === "partial");
  const hasRefused = circuit.evidence.some((e) => e.outcome === "refused");

  if (hasApplied) return "applied";
  if (hasPartial) return "partial";
  if (hasRefused) return "refused";
  return "unknown";
}

function resolveRefusalReasonGlyph(circuit: PolicyCircuit): PolicyGlyphId | null {
  for (const ev of circuit.evidence) {
    if (ev.outcome === "refused" || ev.outcome === "partial") {
      if (ev.reasonCode) {
        return REASON_GLYPH_MAP[REFUSAL_CODE_TO_KIND[ev.reasonCode]];
      }
      if (ev.reason) return REASON_GLYPH_MAP.blocked;
    }
  }
  return null;
}

function metricGlyphId(metric: string): PolicyGlyphId {
  switch (metric) {
    case "coin":
    case "wealth":
    case "score":
      return "metric-coin";
    case "debt":
      return "metric-debt";
    case "workers":
      return "metric-workers";
    case "free_workers":
      return "metric-free_workers";
    case "compute":
      return "metric-compute";
    case "castle_level":
    case "castle_need":
    case "monument_need":
      return "metric-castle";
    default:
      return "metric-buildings";
  }
}

function signalGlyphId(node: Extract<PredicateNode, { kind: "signal" }>): PolicyGlyphId {
  if (node.broken || node.mode === "broken") return "sig-broken";
  if (node.mode === "prev") return "sig-prev";
  if (node.mode === "rose") return "sig-rose";
  if (node.mode === "exists") return "sig-exists";
  return "sig-on";
}

function targetKindGlyphId(kind: PolicyTargetKind): PolicyGlyphId | undefined {
  switch (kind) {
    case "castle":
      return "loc-castle";
    case "harbor":
      return "loc-harbor";
    case "market":
      return "loc-market";
    case "request_tray":
      return "verb-fill";
    case "board":
      return "verb-post";
    case "broadcast":
      return "verb-broadcast";
    default:
      return undefined;
  }
}

function resolveOpTargetKind(op: PolicyOpNode): PolicyTargetKind {
  if (op.targetKind) return op.targetKind;
  // Honesty rule: `fill` resolves a peer request tray — NEVER Castle!
  if (op.verb === "fill") return "request_tray";
  if (op.verb === "deliver" || op.targetSeat === "castle") return "castle";
  if (op.verb === "sell" || op.targetSeat === "harbor") return "harbor";
  if (op.verb === "list") return "market";
  if (op.verb === "post") return "board";
  if (op.verb === "broadcast" || op.verb === "group_message") return "broadcast";
  if (op.targetSeat && op.targetSeat !== "self") return "seat";
  return "self";
}

function matchEffectForOp(op: PolicyOpNode, effects: readonly ConfirmedEffect[]): ConfirmedEffect | undefined {
  if (effects.length === 0) return undefined;
  return effects.find((ef) => {
    const verbMatch =
      ef.kind === op.verb ||
      (op.verb === "send" && ef.kind === "tell") ||
      (op.verb === "group_message" && ef.kind === "broadcast") ||
      ((op.verb === "set_signal" || op.verb === "add_signal" || op.verb === "clear_signal") && ef.kind === "signal") ||
      ((op.verb === "raise_flag" || op.verb === "clear_flag") && ef.kind === "flag");
    if (!verbMatch) return false;
    if (op.good && ef.good && op.good !== ef.good) return false;
    if (op.targetSeat && ef.toSeat && op.targetSeat !== ef.toSeat) return false;
    if (op.signalName && ef.signalName && op.signalName !== ef.signalName) return false;
    return true;
  });
}

function collectBranchEffects(evidence: readonly PolicyExecutionEvidence[], branch: "do" | "else"): ConfirmedEffect[] {
  const out: ConfirmedEffect[] = [];
  for (const ev of evidence) {
    if (ev.branch === branch || (branch === "do" && ev.branch === "unknown" && ev.effects.length > 0)) {
      for (const ef of ev.effects) out.push(ef);
    }
  }
  return out;
}

function buildSparkline(
  history: readonly number[],
  x: number,
  y: number,
  width: number,
  height: number,
): SparklineLayout {
  const days = 14;
  const padded = new Array<number>(days).fill(0);
  const offset = Math.max(0, days - history.length);
  for (let i = 0; i < Math.min(days, history.length); i++) {
    padded[offset + i] = Math.max(0, history[history.length - Math.min(days, history.length) + i] ?? 0);
  }
  const peak = Math.max(1, ...padded);
  const gap = 1.5;
  const barW = Math.max(1.5, (width - gap * (days - 1)) / days);
  const baselineY = y + height - 1;
  const bars = padded.map((count, i) => {
    const h = count > 0 ? Math.max(3, (count / peak) * (height - 2)) : 1.5;
    return {
      x: x + i * (barW + gap),
      y: baselineY - h,
      width: barW,
      height: h,
      count,
      active: count > 0,
    };
  });
  const total = padded.reduce((a, b) => a + b, 0);
  return {
    x,
    y,
    width,
    height,
    bars,
    baselineY,
    ariaLabel: `14-day firing history (${total} firings)`,
  };
}

function predicateEvalLit(node: PredicateNode): boolean | null {
  if ("evalValue" in node) {
    const v = node.evalValue;
    if (typeof v === "boolean") return v;
    if (typeof v === "number" && Number.isFinite(v) && node.op && node.threshold !== undefined) {
      return evaluateComparison(node.op, v, node.threshold, node.upperThreshold);
    }
    return null;
  }
  if (node.kind === "always") return true;
  if (node.kind === "never") return false;
  return null;
}

/** Deterministic recursive layout for nested PredicateNode trees (AND bus bar / OR branches / NOT slash). */
export function layoutTriggerTree(
  node: PredicateNode,
  x: number,
  y: number,
  compact: boolean,
  idPrefix = "t",
): TriggerNodeLayout {
  const leafW = compact ? 28 : 44;
  const leafH = compact ? 26 : 42;
  const gapX = compact ? 6 : 12;
  const gapY = compact ? 5 : 10;

  if (node.kind === "and" || node.kind === "or") {
    const rawChildren = node.children.slice(0, compact ? 3 : 8);
    if (rawChildren.length === 0) {
      return {
        id: idPrefix,
        kind: node.kind,
        x,
        y,
        width: leafW,
        height: leafH,
        glyphId: node.kind === "and" ? "logic-and" : "logic-or",
        children: [],
        wires: [],
        lit: null,
        ariaLabel: node.kind === "and" ? "Empty conjunction" : "Empty disjunction",
      };
    }

    const laid: TriggerNodeLayout[] = [];
    const innerX = x + (compact ? 6 : 14);
    if (node.kind === "and") {
      // Horizontal/compact bus bar
      let cx = innerX;
      let maxH = leafH;
      rawChildren.forEach((child, i) => {
        const sub = layoutTriggerTree(child, cx, y, compact, `${idPrefix}.${i}`);
        laid.push(sub);
        cx += sub.width + gapX;
        maxH = Math.max(maxH, sub.height);
      });
      const totalW = cx - gapX - x + (compact ? 4 : 8);
      // Center shorter children vertically along bus midline
      const busY = y + maxH * 0.5;
      const wires = [
        { d: `M ${x} ${busY} L ${x + totalW} ${busY}`, lit: laid.every((c) => c.lit === true) },
      ];
      const allKnown = laid.every((c) => c.lit !== null);
      return {
        id: idPrefix,
        kind: "and",
        x,
        y,
        width: totalW,
        height: maxH,
        glyphId: "logic-and",
        children: laid,
        wires,
        lit: allKnown ? laid.every((c) => c.lit === true) : null,
        ariaLabel: `All of ${laid.length} conditions`,
      };
    }

    // OR: parallel vertical branches with switch rails
    let cy = y;
    let maxW = 0;
    rawChildren.forEach((child, i) => {
      const sub = layoutTriggerTree(child, innerX, cy, compact, `${idPrefix}.${i}`);
      laid.push(sub);
      cy += sub.height + gapY;
      maxW = Math.max(maxW, sub.width);
    });
    const totalH = cy - gapY - y;
    const totalW = maxW + (compact ? 12 : 28);
    const midY = y + totalH * 0.5;
    const wires = laid.map((c) => {
      const cMidY = c.y + c.height * 0.5;
      return {
        d: `M ${x} ${midY} C ${x + 6} ${midY}, ${x + 6} ${cMidY}, ${c.x} ${cMidY} M ${c.x + c.width} ${cMidY} C ${x + totalW - 6} ${cMidY}, ${x + totalW - 6} ${midY}, ${x + totalW} ${midY}`,
        lit: c.lit === true,
      };
    });
    const anyTrue = laid.some((c) => c.lit === true);
    const allKnown = laid.every((c) => c.lit !== null);
    return {
      id: idPrefix,
      kind: "or",
      x,
      y,
      width: totalW,
      height: totalH,
      glyphId: "logic-or",
      children: laid,
      wires,
      lit: anyTrue ? true : allKnown ? false : null,
      ariaLabel: `Any of ${laid.length} conditions`,
    };
  }

  if (node.kind === "not") {
    const sub = layoutTriggerTree(node.child, x + (compact ? 8 : 14), y, compact, `${idPrefix}.n`);
    const lit = sub.lit === null ? null : !sub.lit;
    return {
      id: idPrefix,
      kind: "not",
      x,
      y,
      width: sub.width + (compact ? 10 : 18),
      height: sub.height,
      glyphId: "logic-not",
      children: [sub],
      wires: [{ d: `M ${x + 2} ${y + sub.height - 2} L ${x + 9} ${y + 2}`, lit: lit === true }],
      lit,
      ariaLabel: `Not (${sub.ariaLabel})`,
    };
  }

  // Leaf nodes
  if (node.kind === "stock") {
    const glyphId = commodityGlyphId(node.good) ?? "metric-buildings";
    const vessel = buildThresholdVessel(
      x,
      y,
      compact ? 36 : 42,
      compact ? 48 : 52,
      node.op,
      node.threshold,
      node.upperThreshold,
      node.evalValue,
      glyphId,
      `${node.good} ${node.op} ${node.threshold}${node.upperThreshold !== undefined ? `..${node.upperThreshold}` : ""}${typeof node.evalValue === "number" ? ` (evaluated at ${node.evalValue})` : " (eval stock unknown)"}`,
    );
    return {
      id: idPrefix,
      kind: "stock",
      x,
      y,
      width: vessel.width,
      height: vessel.height,
      glyphId,
      vessel,
      children: [],
      wires: [],
      lit: vessel.evalSatisfied,
      ariaLabel: vessel.ariaLabel,
    };
  }

  if (node.kind === "signal") {
    const gId = signalGlyphId(node);
    const hasNumVessel = node.op !== undefined && node.threshold !== undefined;
    const vessel = hasNumVessel
      ? buildThresholdVessel(
          x,
          y,
          compact ? 22 : 32,
          compact ? 26 : 40,
          node.op!,
          node.threshold!,
          node.upperThreshold,
          typeof node.evalValue === "number" ? node.evalValue : null,
          gId,
          `signal ${node.signalName} ${node.mode} ${node.op} ${node.threshold}`,
        )
      : undefined;
    return {
      id: idPrefix,
      kind: "signal",
      x,
      y,
      width: vessel ? vessel.width : compact ? 22 : 30,
      height: vessel ? vessel.height : compact ? 22 : 30,
      glyphId: gId,
      vessel,
      children: [],
      wires: [],
      lit: predicateEvalLit(node),
      ariaLabel: `signal ${node.signalName} (${node.mode}${node.broken ? ", broken" : ""})`,
    };
  }

  if (node.kind === "order") {
    const gId = node.good ? (commodityGlyphId(node.good) ?? "loc-castle") : "loc-castle";
    return {
      id: idPrefix,
      kind: "order",
      x,
      y,
      width: compact ? 22 : 32,
      height: compact ? 22 : 32,
      glyphId: gId,
      children: [],
      wires: [],
      lit: predicateEvalLit(node),
      ariaLabel: `castle order ${node.field}${node.good ? ` ${node.good}` : ""}`,
    };
  }

  if (node.kind === "trader") {
    const gId = node.good ? (commodityGlyphId(node.good) ?? "loc-harbor") : "loc-harbor";
    return {
      id: idPrefix,
      kind: "trader",
      x,
      y,
      width: compact ? 22 : 32,
      height: compact ? 22 : 32,
      glyphId: gId,
      children: [],
      wires: [],
      lit: predicateEvalLit(node),
      ariaLabel: `harbor trader ${node.field}${node.good ? ` ${node.good}` : ""}`,
    };
  }

  if (node.kind === "market") {
    const gId = node.good ? (commodityGlyphId(node.good) ?? "loc-market") : "loc-market";
    return {
      id: idPrefix,
      kind: "market",
      x,
      y,
      width: compact ? 22 : 32,
      height: compact ? 22 : 32,
      glyphId: gId,
      children: [],
      wires: [],
      lit: predicateEvalLit(node),
      ariaLabel: `market ${node.field}${node.good ? ` ${node.good}` : ""}`,
    };
  }

  if (node.kind === "clock") {
    return {
      id: idPrefix,
      kind: "clock",
      x,
      y,
      width: compact ? 22 : 32,
      height: compact ? 22 : 32,
      glyphId: "loc-clock",
      children: [],
      wires: [],
      lit: predicateEvalLit(node),
      ariaLabel: `clock ${node.field}${node.threshold !== undefined ? ` ${node.threshold}` : ""}`,
    };
  }

  if (node.kind === "metric") {
    const gId = metricGlyphId(node.metric);
    const vessel =
      node.op !== undefined && node.threshold !== undefined
        ? buildThresholdVessel(
            x,
            y,
            compact ? 22 : 32,
            compact ? 26 : 40,
            node.op,
            node.threshold,
            node.upperThreshold,
            typeof node.evalValue === "number" ? node.evalValue : null,
            gId,
            `${node.metric} ${node.op} ${node.threshold}`,
          )
        : undefined;
    return {
      id: idPrefix,
      kind: "metric",
      x,
      y,
      width: vessel ? vessel.width : compact ? 22 : 30,
      height: vessel ? vessel.height : compact ? 22 : 30,
      glyphId: gId,
      vessel,
      children: [],
      wires: [],
      lit: predicateEvalLit(node),
      ariaLabel: `${node.metric}${node.op ? ` ${node.op} ${node.threshold}` : ""}`,
    };
  }

  if (node.kind === "census") {
    return {
      id: idPrefix,
      kind: "census",
      x,
      y,
      width: compact ? 22 : 30,
      height: compact ? 22 : 30,
      glyphId: node.field === "workers" || node.field === "working" ? "metric-workers" : "metric-buildings",
      children: [],
      wires: [],
      lit: predicateEvalLit(node),
      ariaLabel: `census ${node.field}`,
    };
  }

  if (node.kind === "always") {
    return {
      id: idPrefix,
      kind: "always",
      x,
      y,
      width: compact ? 18 : 26,
      height: compact ? 18 : 26,
      glyphId: "gate-applied",
      children: [],
      wires: [],
      lit: true,
      ariaLabel: "always true",
    };
  }

  if (node.kind === "never") {
    return {
      id: idPrefix,
      kind: "never",
      x,
      y,
      width: compact ? 18 : 26,
      height: compact ? 18 : 26,
      glyphId: "gate-refused",
      children: [],
      wires: [],
      lit: false,
      ariaLabel: "never true",
    };
  }

  return {
    id: idPrefix,
    kind: "sealed",
    x,
    y,
    width: compact ? 22 : 30,
    height: compact ? 22 : 30,
    glyphId: "badge-sealed",
    children: [],
    wires: [],
    lit: null,
    ariaLabel: node.reason === "legacy" ? "legacy incomplete condition" : "sealed condition",
  };
}

function layoutActionNode(
  op: PolicyOpNode,
  x: number,
  y: number,
  compact: boolean,
  branchEffects: readonly ConfirmedEffect[],
): ActionNodeLayout {
  const matchedEffect = matchEffectForOp(op, branchEffects);
  const confirmed = Boolean(matchedEffect);
  const effQty = matchedEffect?.qty ?? op.qty;
  const verbGid = verbGlyphId(op.verb) ?? (op.sealed ? "badge-sealed" : "verb-compute");
  const goodGid = op.good ? commodityGlyphId(op.good) : undefined;
  const iconSize = compact ? 32 : 32;
  const goodSize = compact ? 26 : 26;
  const qtyLayout = buildQuantityGlyphLayout(
    effQty,
    confirmed,
    Boolean(op.dynamicQty && matchedEffect?.qty === undefined),
    x + iconSize + (goodGid ? goodSize + 8 : 6),
    y + (compact ? 12 : 8),
    compact,
  );
  const totalW =
    iconSize +
    (goodGid ? goodSize + 8 : 0) +
    (qtyLayout ? qtyLayout.width + 8 : 4);
  const targetKind = resolveOpTargetKind(op);

  return {
    stepIndex: op.stepIndex,
    x,
    y,
    width: totalW,
    height: compact ? 32 : 32,
    verbGlyphId: verbGid,
    goodGlyphId: goodGid,
    goodHex: op.good ? COMMODITY_COLOR_CSS[op.good] : undefined,
    quantity: qtyLayout,
    confirmed,
    sealed: Boolean(op.sealed),
    targetKind,
    ariaLabel: `${op.verb}${op.good ? ` ${op.good}` : ""}${effQty !== undefined ? ` (${effQty})` : ""}${confirmed ? ", confirmed" : ", static intent"}`,
  };
}

function layoutDestination(
  op: PolicyOpNode | undefined,
  effects: readonly ConfirmedEffect[],
  x: number,
  y: number,
  size: number,
): DestinationEmblemLayout | null {
  if (!op) return null;
  const targetKind = resolveOpTargetKind(op);
  const matched = matchEffectForOp(op, effects);
  const confirmed = Boolean(matched);
  const seat = matched?.toSeat ?? op.targetSeat;
  return {
    x,
    y,
    size,
    kind: targetKind,
    seat: targetKind === "seat" || targetKind === "self" ? seat : undefined,
    glyphId: targetKindGlyphId(targetKind),
    confirmed,
    ariaLabel: `destination ${targetKind}${seat ? ` (${seat})` : ""}${confirmed ? ", confirmed" : ""}`,
  };
}

function collectBadges(circuit: PolicyCircuit): PolicyGlyphId[] {
  const badges: PolicyGlyphId[] = [];
  if (circuit.importedFrom) {
    badges.push(circuit.importedFrom.broken ? "badge-broken-link" : "badge-imported");
  }
  if (circuit.isLoop) badges.push("badge-loop");
  if (circuit.incompleteStructure) badges.push("badge-sealed");
  return badges;
}

/**
 * Pure deterministic layout for a compact 56px district strip in `<CircuitPlate>` (`<= 380px`).
 * Tight zero-dead-line spacing with 40px Threshold Vessel & 40px Mechanical Sunrise Gate:
 * `[House] -> [40px Vessel/Trigger] -> [40px Sunrise Gate] -> [Action + Good + Qty] -> [Dest] -> [14d Spark]`
 */
export function layoutPolicyStrip(circuit: PolicyCircuit, width = STRIP_WIDTH): PolicyStripLayout {
  const hasElseBranch = circuit.elseBranch.length > 0;
  const height = hasElseBranch ? STRIP_HEIGHT + 12 : STRIP_HEIGHT;
  const midY = STRIP_HEIGHT * 0.5;
  const gateState = resolveGateState(circuit);
  const gateGid = gateGlyphId(gateState);
  const reasonGid = resolveRefusalReasonGlyph(circuit);
  const doEffects = collectBranchEffects(circuit.evidence, "do");
  const elseEffects = collectBranchEffects(circuit.evidence, "else");
  const doBranchLit = circuit.evidence.some((e) => e.branch === "do" && (e.outcome === "applied" || e.outcome === "partial")) || doEffects.length > 0;
  const elseBranchLit = circuit.evidence.some((e) => e.branch === "else" && (e.outcome === "applied" || e.outcome === "partial")) || elseEffects.length > 0;

  const ownerSize = 26;
  const ownerX = STRIP_PADDING_X;
  const ownerY = midY - ownerSize * 0.5;

  const triggerX = ownerX + ownerSize + 10;
  const rawTrigger = layoutTriggerTree(circuit.trigger, triggerX, 8, true, `${circuit.policyId}.t`);
  // Center shorter non-vessel trigger nodes vertically inside the 56px strip
  const triggerMaxW = 92;
  const triggerRight = Math.min(triggerX + triggerMaxW, triggerX + rawTrigger.width);

  const gateSize = 40;
  const gateX = triggerRight + 10;
  const gateY = midY - gateSize * 0.5;

  const primaryOp = circuit.thenBranch[0] ?? circuit.elseBranch[0];
  const primaryBranchEffects = circuit.thenBranch[0] ? doEffects : elseEffects;
  const actionX = gateX + gateSize + 10;
  const action = primaryOp
    ? layoutActionNode(primaryOp, actionX, midY - 16, true, primaryBranchEffects)
    : null;

  // Tightly pack destination immediately after action (NO dead horizontal line!)
  const destSize = 28;
  const destX = action
    ? Math.max(actionX + action.width + 10, actionX + 42)
    : gateX + gateSize + 18;
  const destY = midY - destSize * 0.5;
  const destination = layoutDestination(primaryOp, primaryBranchEffects, destX, destY, destSize);

  const sparkW = 54;
  const sparkH = 28;
  const sparkX = (destination ? destX + destSize : destX) + 12;
  const sparkY = midY - sparkH * 0.5;
  const sparkline = buildSparkline(circuit.firingHistory, sparkX, sparkY, sparkW, sparkH);

  // Shrink viewBox tightly to actual content width (capped at max 420px) so ZERO dead wire exists!
  const tightWidth = Math.max(Math.min(width, sparkX + sparkW + STRIP_PADDING_X), sparkX + sparkW + STRIP_PADDING_X);

  const tracks: PolicyTrackSegment[] = [
    {
      id: "owner-to-trigger",
      d: `M ${ownerX + ownerSize} ${midY} L ${triggerX} ${midY}`,
      branch: "main",
      confirmed: doBranchLit || elseBranchLit,
    },
    {
      id: "trigger-to-gate",
      d: `M ${triggerRight} ${midY} L ${gateX} ${midY}`,
      branch: "main",
      confirmed: doBranchLit || elseBranchLit,
    },
    {
      id: "gate-to-action",
      d: `M ${gateX + gateSize} ${midY} L ${actionX} ${midY}`,
      branch: circuit.thenBranch[0] ? "do" : "else",
      confirmed: Boolean(action?.confirmed),
    },
  ];

  if (action && destination) {
    tracks.push({
      id: "action-to-dest",
      d: `M ${Math.min(destX - 2, action.x + action.width + 2)} ${midY} L ${destination.x} ${midY}`,
      branch: circuit.thenBranch[0] ? "do" : "else",
      confirmed: destination.confirmed,
    });
  }

  // Dimmer lower railway-switch track for `else` branch — lit ONLY when evidence confirms branch === "else"!
  if (hasElseBranch) {
    const elseY = STRIP_HEIGHT + 4;
    tracks.push({
      id: "else-switch",
      d: `M ${gateX + gateSize * 0.5} ${gateY + gateSize} Q ${gateX + gateSize * 0.5} ${elseY}, ${gateX + gateSize + 12} ${elseY} L ${destX + destSize * 0.5} ${elseY}`,
      branch: "else",
      confirmed: elseBranchLit,
    });
  }

  return {
    ownerSeat: circuit.ownerSeat,
    policyId: circuit.policyId,
    orderIndex: circuit.orderIndex,
    width: tightWidth,
    height,
    gateState,
    gateGlyphId: gateGid,
    reasonGlyphId: reasonGid,
    imported: Boolean(circuit.importedFrom),
    importBroken: Boolean(circuit.importedFrom?.broken),
    isLoop: Boolean(circuit.isLoop),
    incompleteStructure: Boolean(circuit.incompleteStructure),
    hasElseBranch,
    doBranchLit,
    elseBranchLit,
    ownerEmblem: { x: ownerX, y: ownerY, size: ownerSize },
    trigger: rawTrigger,
    gate: { x: gateX, y: gateY, size: gateSize },
    action,
    destination,
    sparkline,
    tracks,
    badges: collectBadges(circuit),
    ariaLabel: `Policy ${circuit.orderIndex + 1} for ${circuit.ownerSeat}, status ${gateState}${circuit.importedFrom ? ", imported" : ""}`,
  };
}

/**
 * Pure deterministic layout for the full Inspector `<PolicyTablet>`.
 * Includes full nested trigger tree, all `then` & `else` steps, enlarged 14-day sparkline,
 * and separate hollow "sunset" EOD stock reference markers (NEVER mixed into trigger vessels!).
 */
export function layoutPolicyTablet(
  circuit: PolicyCircuit,
  eodStockByGood?: Readonly<Record<string, number>>,
  _record?: Pick<PolicyRecord, "whenText" | "doText" | "elseText">,
): PolicyTabletLayout {
  const gateState = resolveGateState(circuit);
  const gateGid = gateGlyphId(gateState);
  const reasonGid = resolveRefusalReasonGlyph(circuit);
  const doEffects = collectBranchEffects(circuit.evidence, "do");
  const elseEffects = collectBranchEffects(circuit.evidence, "else");
  const doBranchLit = circuit.evidence.some((e) => e.branch === "do" && (e.outcome === "applied" || e.outcome === "partial")) || doEffects.length > 0;
  const elseBranchLit = circuit.evidence.some((e) => e.branch === "else" && (e.outcome === "applied" || e.outcome === "partial")) || elseEffects.length > 0;

  const ownerSize = 28;
  const ownerX = TABLET_PADDING_X;
  const triggerX = ownerX + ownerSize + 20;
  const trigger = layoutTriggerTree(circuit.trigger, triggerX, TABLET_PADDING_Y + 12, false, `${circuit.policyId}.tab`);
  const triggerMidY = trigger.y + trigger.height * 0.5;
  const mainY = Math.max(triggerMidY, TABLET_PADDING_Y + 34);

  const gateSize = 36;
  const gateX = triggerX + trigger.width + 24;
  const gateY = mainY - gateSize * 0.5;

  const actionsStartX = gateX + gateSize + 24;
  const thenActions: ActionNodeLayout[] = [];
  let cyThen = TABLET_PADDING_Y + 16;
  let maxThenW = 0;
  for (const op of circuit.thenBranch) {
    const a = layoutActionNode(op, actionsStartX, cyThen, false, doEffects);
    thenActions.push(a);
    cyThen += a.height + 10;
    maxThenW = Math.max(maxThenW, a.width);
  }
  const thenBlockH = Math.max(36, cyThen - 10 - (TABLET_PADDING_Y + 16));

  const elseStartY = Math.max(mainY + 46, TABLET_PADDING_Y + 16 + thenBlockH + 22);
  const elseActions: ActionNodeLayout[] = [];
  let cyElse = elseStartY;
  let maxElseW = 0;
  for (const op of circuit.elseBranch) {
    const a = layoutActionNode(op, actionsStartX, cyElse, false, elseEffects);
    elseActions.push(a);
    cyElse += a.height + 10;
    maxElseW = Math.max(maxElseW, a.width);
  }

  const destSize = 26;
  const destX = actionsStartX + Math.max(64, maxThenW, maxElseW) + 24;
  const thenDestination = layoutDestination(
    circuit.thenBranch[0],
    doEffects,
    destX,
    mainY - destSize * 0.5,
    destSize,
  );
  const elseDestination = layoutDestination(
    circuit.elseBranch[0],
    elseEffects,
    destX,
    elseStartY + 1,
    destSize,
  );

  const sparkW = 140;
  const sparkH = 44;
  const width = Math.max(TABLET_MIN_WIDTH, destX + destSize + TABLET_PADDING_X);
  const contentBottom = Math.max(
    trigger.y + trigger.height,
    gateY + gateSize,
    thenActions.length > 0 ? cyThen : 0,
    elseActions.length > 0 ? cyElse : 0,
  );
  const sparkY = contentBottom + 18;
  const sparkline = buildSparkline(circuit.firingHistory, TABLET_PADDING_X, sparkY, sparkW, sparkH);
  const height = sparkY + sparkH + TABLET_PADDING_Y;

  const tracks: PolicyTrackSegment[] = [
    {
      id: "tab-owner-trigger",
      d: `M ${ownerX + ownerSize} ${mainY} L ${triggerX} ${mainY}`,
      branch: "main",
      confirmed: doBranchLit || elseBranchLit,
    },
    {
      id: "tab-trigger-gate",
      d: `M ${triggerX + trigger.width} ${mainY} L ${gateX} ${mainY}`,
      branch: "main",
      confirmed: doBranchLit || elseBranchLit,
    },
  ];

  if (thenActions.length > 0) {
    tracks.push({
      id: "tab-gate-then",
      d: `M ${gateX + gateSize} ${mainY} L ${actionsStartX} ${thenActions[0]!.y + thenActions[0]!.height * 0.5}`,
      branch: "do",
      confirmed: doBranchLit,
    });
    if (thenDestination) {
      const a0 = thenActions[0]!;
      tracks.push({
        id: "tab-then-dest",
        d: `M ${a0.x + a0.width + 2} ${a0.y + a0.height * 0.5} L ${thenDestination.x} ${thenDestination.y + thenDestination.size * 0.5}`,
        branch: "do",
        confirmed: thenDestination.confirmed,
      });
    }
  }

  if (elseActions.length > 0) {
    const e0 = elseActions[0]!;
    const eMidY = e0.y + e0.height * 0.5;
    tracks.push({
      id: "tab-gate-else",
      d: `M ${gateX + gateSize * 0.5} ${gateY + gateSize} C ${gateX + gateSize * 0.5} ${eMidY}, ${gateX + gateSize} ${eMidY}, ${actionsStartX} ${eMidY}`,
      branch: "else",
      confirmed: elseBranchLit,
    });
    if (elseDestination) {
      tracks.push({
        id: "tab-else-dest",
        d: `M ${e0.x + e0.width + 2} ${eMidY} L ${elseDestination.x} ${elseDestination.y + elseDestination.size * 0.5}`,
        branch: "else",
        confirmed: elseDestination.confirmed,
      });
    }
  }

  // Separate hollow "sunset" EOD stock reference markers — NEVER rendered inside trigger vessels!
  const sunsetStockRefs: SunsetStockRef[] = [];
  if (eodStockByGood) {
    const seen = new Set<string>();
    const collectGoods = (node: PredicateNode) => {
      if (node.kind === "stock" && node.good && !seen.has(node.good)) {
        seen.add(node.good);
        const eodVal = eodStockByGood[node.good];
        if (typeof eodVal === "number" && Number.isFinite(eodVal)) {
          const gId = commodityGlyphId(node.good) ?? "metric-buildings";
          const scale = chooseVesselScaleMax(node.threshold, node.upperThreshold, eodVal);
          sunsetStockRefs.push({
            good: node.good,
            glyphId: gId,
            eodValue: eodVal,
            norm: normalizeVesselValue(eodVal, scale),
            ariaLabel: `End-of-day ${node.good} reference (${eodVal}, separate from trigger evaluation)`,
          });
        }
      } else if (node.kind === "and" || node.kind === "or") {
        node.children.forEach(collectGoods);
      } else if (node.kind === "not") {
        collectGoods(node.child);
      }
    };
    collectGoods(circuit.trigger);
  }

  const confirmedEffectCount = circuit.evidence.reduce((acc, ev) => acc + ev.effects.length, 0);

  return {
    ownerSeat: circuit.ownerSeat,
    policyId: circuit.policyId,
    orderIndex: circuit.orderIndex,
    version: circuit.version,
    width,
    height,
    gateState,
    gateGlyphId: gateGid,
    reasonGlyphId: reasonGid,
    imported: Boolean(circuit.importedFrom),
    importBroken: Boolean(circuit.importedFrom?.broken),
    isLoop: Boolean(circuit.isLoop),
    incompleteStructure: Boolean(circuit.incompleteStructure),
    doBranchLit,
    elseBranchLit,
    ownerEmblem: { x: ownerX, y: mainY - ownerSize * 0.5, size: ownerSize },
    trigger,
    gate: { x: gateX, y: gateY, size: gateSize },
    thenActions,
    elseActions,
    thenDestination,
    elseDestination,
    sparkline,
    tracks,
    badges: collectBadges(circuit),
    confirmedEffectCount,
    sunsetStockRefs,
    ariaLabel: `Policy tablet ${circuit.orderIndex + 1} for ${circuit.ownerSeat}, status ${gateState}, ${confirmedEffectCount} confirmed effects`,
  };
}
