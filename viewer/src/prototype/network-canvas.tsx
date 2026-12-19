/**
 * ERiDU MMO Civilization Viewer — Volume-Scaled, Day-Scrubbable Network Visualizers
 *
 * Powers three live network screens synced to the bottom Day scrubber:
 *   1. Messages / Connections Network (Circle | Parallel Columns | Parallel Rows)
 *   2. Policies Network (Inter-Agent Circle View | Single-Agent Policy Inspector)
 *   3. Trade Network (Circle | Parallel Origin→Destination Columns + Castle & Harbor nodes)
 *
 * Design rules (Cyber-Sumer × Liquid Glass):
 *   - ZERO line animation. Chords are rock-steady; only opacity/width ease on focus.
 *   - Stroke width AND opacity encode volume (msgs / qty / firings) on a sqrt (or log for
 *     very wide ranges) curve: 1.1px @ min → 9.5px @ peak corridor, 0.22 → 0.90 opacity.
 *     Only high-volume arteries get a soft halo.
 *   - Hierarchical cubic chords pulled toward the centre (tension 0.42–0.55); A→B and B→A
 *     bow to opposite sides so reciprocal corridors never overlap.
 *   - Proportional tapered chevron tips + a luminous dot at 78% on focused / major chords.
 *   - Hover / click an agent or a chord → connected corridors rise to full luminosity with
 *     floating volume callouts, the rest recede to 0.07.
 */

import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { fmtStat, formatRunDisplay, resolveModelBrand } from "./brand";
import { COMMODITY_HEX, type AgentDistrictData, type CartTrip, type PolicyRecord, type ResearchDayFrame } from "./types";
import {
  SIGNAL_BROKEN_COLOR_CSS,
  SIGNAL_BROKEN_DASHARRAY,
  SIGNAL_CHANNEL_SPEC_BY_ID,
  SIGNAL_IMPORT_COLOR_CSS,
  resolveSignalChannelCss,
  resolveSignalChannelId,
} from "./trade-pipelines";
import {
  MannequinAvatarSvg,
  agentSeatNumber,
  buildAgentIdentityMap,
  type AgentColorIdentity,
} from "./avatar-mannequin";

export type NetworkMode = "messages" | "policies" | "trade";
export type NetworkLayout = "circle" | "columns" | "rows";
export type TradeScheme = "endpoints" | "commodity";

type PlateSide = "below" | "above" | "left" | "right";

interface GraphNode {
  id: string;
  label: string;
  sublabel: string;
  x: number;
  y: number;
  kind: "agent" | "castle" | "harbor";
  agent?: AgentDistrictData;
  identity?: AgentColorIdentity;
  roleBadge?: "origin" | "destination" | "both" | "none";
  degree: number;
  plate: PlateSide;
}

interface GraphEdge {
  id: string;
  from: string;
  to: string;
  /** Volume: message count, cart qty, or policy links + firings. Drives width & opacity. */
  weight: number;
  color: string;
  label: string;
  detail: string;
  /** Human volume callout, e.g. "142 grain", "18 msgs", "24 firings". */
  volumeLabel: string;
  dashed?: boolean;
  dashPattern?: string;
  kind?: string;
}

interface LayoutHeader {
  x: number;
  y: number;
  title: string;
  sub: string;
}

interface Pt {
  x: number;
  y: number;
}

/* Cyber-Sumer mineral palette for graph semantics (harmonized with carved-clay seal — zero neon green) */
const CS = {
  gold: "#e2b466",
  goldBright: "#f2cc85",
  terracotta: "#df6e45",
  jade: "#1e9c8c", // mineral teal — unified Origin / Net Exporter encoding across 3D Trade & Trade Web
  lapis: "#38bdf8",
  lapisDeep: "#3b82f6",
  violet: "#a78bfa",
  danger: "#f87171",
  slate: "#7a6d60",
} as const;

const ROLE_COLORS = {
  origin: CS.jade,
  destination: CS.terracotta,
  both: CS.gold,
  none: CS.slate,
} as const;

const POLICY_KIND_COLORS: Record<string, string> = {
  import: SIGNAL_IMPORT_COLOR_CSS,
  action: CS.terracotta,
  order: SIGNAL_CHANNEL_SPEC_BY_ID.order.colorCss,
  market: SIGNAL_CHANNEL_SPEC_BY_ID.market.colorCss,
  trader: SIGNAL_CHANNEL_SPEC_BY_ID.trader.colorCss,
  signal: SIGNAL_CHANNEL_SPEC_BY_ID.direct.colorCss,
  self: SIGNAL_CHANNEL_SPEC_BY_ID.self.colorCss,
};

/* Volume → stroke mapping */
const W_MIN = 1.1;
const W_MAX = 9.5;
const O_MIN = 0.22;
const O_MAX = 0.9;
const DIM_OPACITY = 0.07;
const HALO_T = 0.6;
const MAX_BADGES = 14;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function hexToCss(hex: number | undefined, fallback = "#0ea5e9"): string {
  if (hex === undefined || !Number.isFinite(hex)) return fallback;
  return `#${Math.max(0, Math.min(0xffffff, Math.round(hex))).toString(16).padStart(6, "0")}`;
}

function fmtCompact(v: number): string {
  return fmtStat(v);
}

export interface TradeCorridorSummary {
  key: string;
  from: string;
  to: string;
  qty: number;
  routeCount: number;
  legCount: number;
  policyCount: number;
  policyRoutes: number;
  primaryGood: string;
  goods: string[];
  detail: string;
  volumeLabel: string;
}

/**
 * Aggregate CartTrip routes into directed Trade Web corridors with exact unit hierarchy:
 * corridor -> routes (grouped by good & mode) -> ledger legs (`sum(eventCount ?? 1)`) -> distinct policies.
 */
export function summarizeTradeCorridors(
  carts: readonly CartTrip[],
  cartFilter: "all" | "policy" | "hand" = "all",
): TradeCorridorSummary[] {
  const pairMap = new Map<
    string,
    {
      from: string;
      to: string;
      qty: number;
      routeCount: number;
      legCount: number;
      policyRoutes: number;
      policyKeys: Set<string>;
      primaryGood: string;
      maxGoodQty: number;
      goods: Set<string>;
    }
  >();

  for (const c of carts) {
    if (cartFilter === "policy" && c.by !== "policy") continue;
    if (cartFilter === "hand" && c.by !== "hand") continue;
    if (c.fromSeat === c.toSeat) continue;
    const k = `${c.fromSeat}->${c.toSeat}`;
    const legs = Math.max(1, c.eventCount ?? 1);
    let rec = pairMap.get(k);
    if (!rec) {
      rec = {
        from: c.fromSeat,
        to: c.toSeat,
        qty: 0,
        routeCount: 0,
        legCount: 0,
        policyRoutes: 0,
        policyKeys: new Set<string>(),
        primaryGood: c.good,
        maxGoodQty: -1,
        goods: new Set<string>(),
      };
      pairMap.set(k, rec);
    }
    rec.qty += c.qty;
    rec.routeCount += 1;
    rec.legCount += legs;
    rec.goods.add(c.good);
    if (c.by === "policy") rec.policyRoutes += 1;
    if (c.policyRefs && c.policyRefs.length > 0) {
      for (const ref of c.policyRefs) {
        if (ref.policyId) rec.policyKeys.add(`${ref.seat}|${ref.policyId}`);
      }
    } else if (c.policyId) {
      rec.policyKeys.add(`${c.policySeat ?? c.fromSeat}|${c.policyId}`);
    }
    if (c.qty > rec.maxGoodQty) {
      rec.maxGoodQty = c.qty;
      rec.primaryGood = c.good;
    }
  }

  const out: TradeCorridorSummary[] = [];
  for (const [k, v] of pairMap.entries()) {
    const unit = v.goods.size === 1 ? v.primaryGood.toLowerCase() : "goods";
    const goodDesc = v.goods.size > 1 ? `goods (mostly ${v.primaryGood})` : v.primaryGood;
    const routeWord = v.routeCount === 1 ? "route" : "routes";
    const legWord = v.legCount === 1 ? "ledger leg" : "ledger legs";
    const policyCount = v.policyKeys.size;
    const polSuffix =
      policyCount > 0
        ? ` · ${policyCount} ${policyCount === 1 ? "policy" : "policies"}`
        : v.policyRoutes > 0
          ? ` · ${v.policyRoutes} policy-driven`
          : "";
    out.push({
      key: k,
      from: v.from,
      to: v.to,
      qty: v.qty,
      routeCount: v.routeCount,
      legCount: v.legCount,
      policyCount,
      policyRoutes: v.policyRoutes,
      primaryGood: v.primaryGood,
      goods: [...v.goods],
      detail: `${fmtStat(v.qty)} ${goodDesc} transferred today · ${v.routeCount} ${routeWord} (${v.legCount} ${legWord})${polSuffix}`,
      volumeLabel: `${fmtStat(v.qty)} ${unit}`,
    });
  }
  return out;
}

function humanizeName(s: string): string {
  return s.replace(/[_-]+/g, " ").replace(/\b\w/g, (m) => m.toUpperCase()).trim();
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${fmtCompact(n)} ${n === 1 ? one : many}`;
}

interface VolumeScale {
  min: number;
  max: number;
  /** Normalised 0..1 position of a volume on the perceptual curve. */
  t: (v: number) => number;
  /** Inverse: volume at a normalised position (for legends). */
  valueAt: (t: number) => number;
}

/** sqrt curve by default; log when the dynamic range is extreme (e.g. trade qty 1 → 5,000). */
function makeVolumeScale(values: readonly number[]): VolumeScale {
  if (values.length === 0) {
    return { min: 0, max: 0, t: () => 0, valueAt: () => 0 };
  }
  let min = Infinity;
  let max = -Infinity;
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  min = Math.max(0, min);
  const useLog = max / Math.max(1e-6, min) > 60;
  const f = (v: number) => (useLog ? Math.log1p(Math.max(0, v)) : Math.sqrt(Math.max(0, v)));
  const fInv = (u: number) => (useLog ? Math.expm1(u) : u * u);
  const lo = f(min);
  const hi = f(max);
  const span = hi - lo;
  return {
    min,
    max,
    t: (v) => (span < 1e-9 ? (max <= 1 ? 0 : 0.55) : clamp((f(v) - lo) / span, 0, 1)),
    valueAt: (t) => (span < 1e-9 ? max : fInv(lo + clamp(t, 0, 1) * span)),
  };
}

const widthAt = (t: number) => W_MIN + t * (W_MAX - W_MIN);
const opacityAt = (t: number) => O_MIN + t * (O_MAX - O_MIN);

function cubicAt(p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt {
  const mt = 1 - t;
  const a = mt * mt * mt;
  const b = 3 * mt * mt * t;
  const c = 3 * mt * t * t;
  const d = t * t * t;
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
  };
}

function norm(x: number, y: number, fx = 1, fy = 0): Pt {
  const l = Math.hypot(x, y);
  return l < 1e-6 ? { x: fx, y: fy } : { x: x / l, y: y / l };
}

const f1 = (v: number) => v.toFixed(1);

interface ChordGeom {
  d: string;
  tip: string;
  start: Pt;
  end: Pt;
  mid: Pt;
  dot: Pt;
}

interface ChordOpts {
  layout: NetworkLayout;
  pad: number;
  w: number;
  /** +1 / -1 when a reciprocal edge exists (opposite sides), 0 otherwise. */
  sideSign: number;
  center: Pt;
  ringR: number;
  W: number;
  H: number;
}

/** Hierarchical cubic chord with asymmetric reciprocal offset and a proportional tapered tip. */
function chordGeometry(a: Pt, b: Pt, o: ChordOpts): ChordGeom {
  const { w, pad, sideSign } = o;
  const off = sideSign !== 0 ? (2.6 + w * 0.55) * sideSign : 0;
  let s: Pt;
  let e: Pt;
  let c1: Pt;
  let c2: Pt;

  if (o.layout === "circle") {
    const u = norm(b.x - a.x, b.y - a.y);
    const n = { x: -u.y, y: u.x };
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const tension = 0.42 + 0.13 * clamp(dist / (2 * o.ringR), 0, 1);
    const bow = sideSign !== 0 ? 10 + w * 0.9 : 0;
    c1 = { x: a.x + (o.center.x - a.x) * tension + n.x * bow, y: a.y + (o.center.y - a.y) * tension + n.y * bow };
    c2 = { x: b.x + (o.center.x - b.x) * tension + n.x * bow, y: b.y + (o.center.y - b.y) * tension + n.y * bow };
    const da = norm(c1.x - a.x, c1.y - a.y, u.x, u.y);
    const db = norm(c2.x - b.x, c2.y - b.y, -u.x, -u.y);
    s = { x: a.x + da.x * pad + n.x * off, y: a.y + da.y * pad + n.y * off };
    e = { x: b.x + db.x * pad + n.x * off, y: b.y + db.y * pad + n.y * off };
  } else if (o.layout === "columns") {
    if (Math.abs(a.x - b.x) < 2) {
      const side = a.x < o.W * 0.5 ? 1 : -1; // bulge inward (plates sit outward)
      const bulge = 34 + Math.abs(b.y - a.y) * 0.22 + w;
      s = { x: a.x + side * pad, y: a.y + off };
      e = { x: b.x + side * pad, y: b.y + off };
      c1 = { x: s.x + side * bulge, y: s.y };
      c2 = { x: e.x + side * bulge, y: e.y };
    } else {
      const dir = Math.sign(b.x - a.x) || 1;
      s = { x: a.x + dir * pad, y: a.y + off };
      e = { x: b.x - dir * pad, y: b.y + off };
      const k = (e.x - s.x) * 0.5;
      c1 = { x: s.x + k, y: s.y };
      c2 = { x: e.x - k, y: e.y };
    }
  } else {
    if (Math.abs(a.y - b.y) < 2) {
      const side = a.y < o.H * 0.5 ? 1 : -1; // bulge toward the middle band
      const bulge = 34 + Math.abs(b.x - a.x) * 0.18 + w;
      s = { x: a.x + off, y: a.y + side * pad };
      e = { x: b.x + off, y: b.y + side * pad };
      c1 = { x: s.x, y: s.y + side * bulge };
      c2 = { x: e.x, y: e.y + side * bulge };
    } else {
      const dir = Math.sign(b.y - a.y) || 1;
      s = { x: a.x + off, y: a.y + dir * pad };
      e = { x: b.x + off, y: b.y - dir * pad };
      const k = (e.y - s.y) * 0.5;
      c1 = { x: s.x, y: s.y + k };
      c2 = { x: e.x, y: e.y - k };
    }
  }

  // Proportional tapered chevron tip, oriented along the end tangent
  const tan = norm(e.x - c2.x, e.y - c2.y, 1, 0);
  const perp = { x: -tan.y, y: tan.x };
  const tipLen = 4.4 + w * 1.05;
  const hw = 1.8 + w * 0.62;
  const shaftEnd = { x: e.x - tan.x * tipLen * 0.62, y: e.y - tan.y * tipLen * 0.62 };
  const base = { x: e.x - tan.x * tipLen, y: e.y - tan.y * tipLen };
  const notch = { x: e.x - tan.x * tipLen * 0.74, y: e.y - tan.y * tipLen * 0.74 };
  const tip =
    `M ${f1(e.x)} ${f1(e.y)} L ${f1(base.x + perp.x * hw)} ${f1(base.y + perp.y * hw)} ` +
    `L ${f1(notch.x)} ${f1(notch.y)} L ${f1(base.x - perp.x * hw)} ${f1(base.y - perp.y * hw)} Z`;

  return {
    d: `M ${f1(s.x)} ${f1(s.y)} C ${f1(c1.x)} ${f1(c1.y)}, ${f1(c2.x)} ${f1(c2.y)}, ${f1(shaftEnd.x)} ${f1(shaftEnd.y)}`,
    tip,
    start: s,
    end: shaftEnd,
    mid: cubicAt(s, c1, c2, shaftEnd, 0.5),
    dot: cubicAt(s, c1, c2, shaftEnd, 0.78),
  };
}

/** Order `list` by the volume-weighted mean index of its neighbours in `anchor` (crossing reduction). */
function barycenterSort<T extends { id: string }>(
  list: T[],
  anchorIndex: Map<string, number>,
  links: readonly GraphEdge[],
): T[] {
  const score = new Map<string, number>();
  list.forEach((n, i) => {
    let num = 0;
    let den = 0;
    for (const e of links) {
      const other = e.from === n.id ? e.to : e.to === n.id ? e.from : null;
      if (other === null) continue;
      const idx = anchorIndex.get(other);
      if (idx === undefined) continue;
      num += idx * e.weight;
      den += e.weight;
    }
    score.set(n.id, den > 0 ? num / den : 1e6 + i);
  });
  return [...list].sort((p, q) => (score.get(p.id) ?? 0) - (score.get(q.id) ?? 0));
}

export interface NetworkTopologyStats {
  /** Automation Share (%) — Policy-driven trade share (Trade), Active firing share (Policies), or Policy-sent share (Messages). */
  automationPct: number | null;
  automationLabel: string;
  automationTooltip: string;
  /** Reciprocity (%) — % of unordered active node pairs (A, B) with BOTH A→B and B→A corridors. */
  reciprocityPct: number | null;
  reciprocalPairs: number;
  totalPairs: number;
  /** Flow Concentration (%) — Share of total agent throughput handled by the top 2 agents. */
  top2ConcentrationPct: number | null;
  /** Primary Hub / Bottleneck agent (highest combined in+out flow among agents). */
  primaryHub: {
    seat: string;
    totalVolume: number;
    sharePct: number;
    outVolume: number;
    inVolume: number;
    isBottleneck: boolean;
  } | null;
  /** Short empirical coordination regime tag derived purely from concentration & reciprocity. */
  regimeTag: string;
}

/**
 * Pure O(E) Strategic-Gap Topology Telemetry computed strictly over ALL logged corridors (`edges`)
 * BEFORE any N>36 display cap or Top-Corridors density slider.
 */
export function computeNetworkTopologyStats(
  mode: NetworkMode,
  frame: ResearchDayFrame,
  edges: readonly GraphEdge[],
  trafficMap: ReadonlyMap<string, { out: number; in: number }>,
): NetworkTopologyStats {
  // 1. Automation Share (%)
  let automationPct: number | null = null;
  let automationLabel = "Policy-Driven";
  let automationTooltip = "";
  if (mode === "trade") {
    let polVol = 0;
    let totalVol = 0;
    for (let i = 0; i < frame.carts.length; i++) {
      const c = frame.carts[i]!;
      const q = Math.max(0, c.qty || 0);
      totalVol += q;
      if (c.by === "policy") polVol += q;
    }
    automationLabel = "Policy-Driven";
    if (totalVol > 0) {
      automationPct = Math.round((polVol / totalVol) * 100);
      automationTooltip = `Share of Day ${frame.day} transfer volume executed autonomously by compiled policies (${fmtCompact(polVol)} / ${fmtCompact(totalVol)} units)`;
    } else {
      automationTooltip = `No recorded trade transfers on Day ${frame.day}`;
    }
  } else if (mode === "policies") {
    let activeW = 0;
    let totalW = 0;
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i]!;
      totalW += e.weight;
      if (!e.dashed) activeW += e.weight;
    }
    automationLabel = "Active Firing";
    if (totalW > 0) {
      automationPct = Math.round((activeW / totalW) * 100);
      automationTooltip = `Share of inter-agent policy & signal link weight actively firing on Day ${frame.day}`;
    } else {
      automationTooltip = `No inter-agent policy links on Day ${frame.day}`;
    }
  } else {
    let polMsgW = 0;
    let totalW = 0;
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i]!;
      totalW += e.weight;
      if (e.kind === "policy-msg") polMsgW += e.weight;
    }
    automationLabel = "Policy-Sent";
    if (totalW > 0) {
      automationPct = Math.round((polMsgW / totalW) * 100);
      automationTooltip = `Share of message volume sent automatically by compiled policies`;
    } else {
      automationTooltip = `No recorded messages in the active window`;
    }
  }

  // 2. Reciprocity (%) — bidirectional pairs (A → B AND B → A)
  const directed = new Set<string>();
  const unordered = new Set<string>();
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i]!;
    if (!e.from || !e.to || e.from === e.to) continue;
    directed.add(`${e.from}->${e.to}`);
    const pairKey = e.from < e.to ? `${e.from}|${e.to}` : `${e.to}|${e.from}`;
    unordered.add(pairKey);
  }
  let reciprocalPairs = 0;
  for (const pairKey of unordered) {
    const sep = pairKey.indexOf("|");
    if (sep < 0) continue;
    const a = pairKey.slice(0, sep);
    const b = pairKey.slice(sep + 1);
    if (directed.has(`${a}->${b}`) && directed.has(`${b}->${a}`)) {
      reciprocalPairs++;
    }
  }
  const totalPairs = unordered.size;
  const reciprocityPct = totalPairs > 0 ? Math.round((reciprocalPairs / totalPairs) * 100) : null;

  // 3. Flow Concentration (Top-2 Agent Hub Share %) & 4. Primary Hub / Bottleneck Agent
  const agentFlows: Array<{ seat: string; total: number; out: number; inn: number }> = [];
  let sumAgentFlow = 0;
  for (const [seat, st] of trafficMap.entries()) {
    if (seat === "castle" || seat === "harbor") continue;
    const tot = st.out + st.in;
    if (tot <= 0) continue;
    sumAgentFlow += tot;
    agentFlows.push({ seat, total: tot, out: st.out, inn: st.in });
  }
  agentFlows.sort((a, b) => b.total - a.total || a.seat.localeCompare(b.seat));

  let top2ConcentrationPct: number | null = null;
  let primaryHub: NetworkTopologyStats["primaryHub"] = null;
  if (agentFlows.length > 0 && sumAgentFlow > 0) {
    const first = agentFlows[0]!;
    const second = agentFlows[1];
    const top2Sum = first.total + (second ? second.total : 0);
    top2ConcentrationPct = Math.min(100, Math.round((top2Sum / sumAgentFlow) * 100));
    const sharePct = Math.round((first.total / sumAgentFlow) * 100);
    primaryHub = {
      seat: first.seat,
      totalVolume: first.total,
      sharePct,
      outVolume: first.out,
      inVolume: first.inn,
      isBottleneck: agentFlows.length >= 3 && sharePct >= 34,
    };
  }

  let regimeTag = "Idle";
  if (totalPairs > 0 && top2ConcentrationPct !== null) {
    if (agentFlows.length <= 1) regimeTag = "Solo";
    else if (top2ConcentrationPct >= 62) regimeTag = "Hub-Concentrated";
    else if ((reciprocityPct ?? 0) >= 35 && top2ConcentrationPct <= 42) regimeTag = "Distributed Mesh";
    else if ((automationPct ?? 0) >= 60) regimeTag = "Automated Web";
    else regimeTag = "Balanced Swarm";
  }

  return {
    automationPct,
    automationLabel,
    automationTooltip,
    reciprocityPct,
    reciprocalPairs,
    totalPairs,
    top2ConcentrationPct,
    primaryHub,
    regimeTag,
  };
}

function escapeXmlText(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Wrap the live network SVG markup into a self-contained, publication-ready `.svg` document
 * with resolved light/dark colors and stamped model/scale/day/telemetry provenance.
 */
export function buildPublicationNetworkSvg(params: {
  innerSvgMarkup: string;
  graphWidth: number;
  graphHeight: number;
  title: string;
  labName: string;
  accentHex: string;
  agentCount: number;
  day: number;
  modeLabel: string;
  runName: string;
  telemetryLine: string;
  lightTheme: boolean;
}): string {
  const {
    innerSvgMarkup,
    graphWidth,
    graphHeight,
    title,
    labName,
    accentHex,
    agentCount,
    day,
    modeLabel,
    runName,
    telemetryLine,
    lightTheme,
  } = params;
  const headerH = 58;
  const footerH = 34;
  const totalW = graphWidth;
  const totalH = headerH + graphHeight + footerH;

  const pal = lightTheme
    ? {
        bg: "#faf6ef",
        stageBg: "#f5eee3",
        hairline: "rgba(118, 86, 52, 0.20)",
        guide: "rgba(118, 86, 52, 0.16)",
        goldInk: "#935f14",
        goldBorder: "rgba(156, 104, 24, 0.36)",
        text1: "#1f1812",
        text2: "#4d3e30",
        text3: "#756352",
        nodeCore: "#f7f1e7",
        plateBg: "rgba(252, 248, 241, 0.94)",
        plateStroke: "rgba(128, 92, 54, 0.26)",
        badgeBg: "rgba(252, 248, 241, 0.96)",
        haloStroke: "#faf6ef",
        lapis: "#0284c7",
      }
    : {
        bg: "#14100d",
        stageBg: "#17120f",
        hairline: "rgba(226, 186, 144, 0.14)",
        guide: "rgba(226, 186, 144, 0.13)",
        goldInk: "#ecc374",
        goldBorder: "rgba(226, 180, 102, 0.34)",
        text1: "#f6efe4",
        text2: "#d6c8b6",
        text3: "#9f907e",
        nodeCore: "#1c1612",
        plateBg: "rgba(24, 19, 15, 0.92)",
        plateStroke: "rgba(226, 186, 144, 0.24)",
        badgeBg: "rgba(22, 17, 13, 0.95)",
        haloStroke: "#14100d",
        lapis: "#38bdf8",
      };

  const headline = `${title} · ${labName} · ${agentCount} agents · Day ${day} · ${modeLabel}`;
  const footerLeft = `Project ERiDU — Open-Source Multi-Agent Strategic Gap Observatory · Run: ${runName}`;
  const footerRight = `Non-spatial E2 empirical snapshot · Day ${day}`;

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Roboto, Helvetica, Arial, sans-serif">`,
    `<style>`,
    `.eridu-net-guide { fill: none; stroke: ${pal.guide}; }`,
    `.eridu-col-header { font-weight: 800; font-size: 10.5px; letter-spacing: 2px; fill: ${pal.goldInk}; }`,
    `.eridu-col-sub { font-weight: 600; font-size: 10px; fill: ${pal.text3}; }`,
    `.eridu-col-rule { stroke: ${pal.goldBorder}; stroke-width: 1; fill: none; }`,
    `.eridu-net-edge .e-hit { fill: none; stroke: transparent; }`,
    `.eridu-net-edge .e-dot { stroke: ${pal.haloStroke}; stroke-width: 1; }`,
    `.eridu-net-badge rect { fill: ${pal.badgeBg}; stroke-width: 1; }`,
    `.eridu-net-badge text { font-weight: 700; font-size: 12px; fill: ${pal.text1}; }`,
    `.eridu-net-badge .nb-unit { font-weight: 600; fill: ${pal.text3}; }`,
    `.eridu-net-node.is-dim { opacity: 0.28; }`,
    `.eridu-net-node .nn-core { fill: ${pal.nodeCore}; stroke: ${pal.plateStroke}; stroke-width: 1; }`,
    `.eridu-net-node.is-selected .nn-core { stroke: ${pal.lapis}; stroke-width: 2.2; }`,
    `.eridu-net-node .nn-ring-bg { fill: none; stroke: ${pal.hairline}; }`,
    `.eridu-net-node .nn-sel-halo { fill: none; stroke: ${pal.lapis}; stroke-opacity: 0.35; stroke-width: 6; }`,
    `.eridu-net-node .nn-plate { fill: ${pal.plateBg}; stroke: ${pal.plateStroke}; stroke-width: 1; }`,
    `.eridu-net-node .nn-label { font-weight: 700; font-size: 13.5px; fill: ${pal.text1}; paint-order: stroke; stroke: ${pal.haloStroke}; stroke-width: 3px; stroke-linejoin: round; }`,
    `.eridu-net-node .nn-canon { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-weight: 600; font-size: 11px; fill: ${pal.text2}; stroke-width: 2.5px; }`,
    `.eridu-net-node .nn-vol { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-weight: 700; font-size: 11.5px; fill: ${pal.goldInk}; stroke-width: 2.5px; }`,
    `</style>`,
    `<rect x="0" y="0" width="${totalW}" height="${totalH}" fill="${pal.bg}" />`,
    `<rect x="0" y="0" width="${totalW}" height="3.5" fill="${escapeXmlText(accentHex)}" />`,
    `<rect x="0" y="${headerH}" width="${totalW}" height="${graphHeight}" fill="${pal.stageBg}" />`,
    `<g id="eridu-export-header">`,
    `  <rect x="20" y="16" width="52" height="22" rx="6" fill="${escapeXmlText(accentHex)}" fill-opacity="0.18" stroke="${escapeXmlText(accentHex)}" stroke-opacity="0.55" stroke-width="1" />`,
    `  <text x="46" y="31" text-anchor="middle" font-size="11" font-weight="800" letter-spacing="1.4" fill="${pal.goldInk}">ERiDU</text>`,
    `  <text x="84" y="25" font-size="13.5" font-weight="700" fill="${pal.text1}">${escapeXmlText(headline)}</text>`,
    `  <text x="84" y="42" font-size="11" font-weight="600" fill="${pal.text3}">${escapeXmlText(telemetryLine)}</text>`,
    `  <line x1="0" y1="${headerH}" x2="${totalW}" y2="${headerH}" stroke="${pal.hairline}" stroke-width="1" />`,
    `</g>`,
    `<g id="eridu-network-graph" transform="translate(0, ${headerH})">${innerSvgMarkup}</g>`,
    `<g id="eridu-export-footer">`,
    `  <line x1="0" y1="${headerH + graphHeight}" x2="${totalW}" y2="${headerH + graphHeight}" stroke="${pal.hairline}" stroke-width="1" />`,
    `  <text x="20" y="${headerH + graphHeight + 21}" font-size="10.5" font-weight="600" fill="${pal.text3}">${escapeXmlText(footerLeft)}</text>`,
    `  <text x="${totalW - 20}" y="${headerH + graphHeight + 21}" text-anchor="end" font-size="10.5" font-weight="600" fill="${pal.text3}">${escapeXmlText(footerRight)}</text>`,
    `</g>`,
    `</svg>`,
  ].join("\n");
}

export interface NetworkCanvasProps {
  frame: ResearchDayFrame;
  mode: NetworkMode;
  selectedSeat: string | null;
  cartFilter: "all" | "policy" | "hand";
  onCartFilter: (f: "all" | "policy" | "hand") => void;
  onSelectSeat: (seat: string | null) => void;
  onOpenPlayerCard: (seat: string, openChats?: boolean) => void;
  onFocusIn3D: (seat: string) => void;
}

export function NetworkCanvas({
  frame,
  mode,
  selectedSeat,
  cartFilter,
  onCartFilter,
  onSelectSeat,
  onOpenPlayerCard,
  onFocusIn3D,
}: NetworkCanvasProps) {
  const [layout, setLayout] = useState<NetworkLayout>("circle");
  const [msgScope, setMsgScope] = useState<"today" | "uptoday">("uptoday");
  const [policySubMode, setPolicySubMode] = useState<"circle" | "single">("circle");
  const [tradeScheme, setTradeScheme] = useState<TradeScheme>("endpoints");
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [pinnedEdgeId, setPinnedEdgeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [expandedPolicyId, setExpandedPolicyId] = useState<string | null>(null);
  /** % of strongest corridors to draw (null = auto: dense graphs start on "Top Corridors"). */
  const [densityPct, setDensityPct] = useState<number | null>(null);
  const [svgExported, setSvgExported] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const exportTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (exportTimerRef.current !== null) window.clearTimeout(exportTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setPinnedEdgeId(null);
    setHoveredEdgeId(null);
    setHoveredNodeId(null);
  }, [mode, layout]);

  const identities = useMemo(() => buildAgentIdentityMap(frame.agents), [frame.agents]);
  const agentBySeat = useMemo(() => new Map(frame.agents.map((a) => [a.seat, a] as const)), [frame.agents]);

  const nameOf = (seat: string): string => {
    if (seat === "castle") return "Castle";
    if (seat === "harbor") return "Harbor";
    return identities.get(seat)?.nickname ?? seat;
  };

  const canonicalOf = (seat: string): string => {
    if (seat === "castle") return "Castle";
    if (seat === "harbor") return "Harbor";
    const a = agentBySeat.get(seat);
    return a?.displayName ?? `Agent-${agentSeatNumber(seat, 0)}`;
  };

  const nameWithCanonical = (seat: string): string => {
    const nick = nameOf(seat);
    const canon = canonicalOf(seat);
    return canon && canon !== nick ? `${nick} (${canon})` : nick;
  };

  // Build live edges for current Day & mode (updates immediately when the Day slider moves)
  const { edges, roleByNode, includeCastle, includeHarbor } = useMemo(() => {
    const outEdges: GraphEdge[] = [];
    const outSet = new Set<string>();
    const inSet = new Set<string>();
    let hasCastle = false;
    let hasHarbor = false;

    const markEndpoints = (u: string, v: string) => {
      if (u === v) return;
      outSet.add(u);
      inSet.add(v);
      if (u === "castle" || v === "castle") hasCastle = true;
      if (u === "harbor" || v === "harbor") hasHarbor = true;
    };

    if (mode === "messages") {
      const pairMap = new Map<string, { from: string; to: string; count: number; latestDay: number; latestText: string; byPolicy: boolean }>();
      for (const m of frame.messages ?? []) {
        if (m.day > frame.day) continue;
        if (msgScope === "today" && m.day !== frame.day) continue;
        const recipientSet = new Set<string>();
        for (const t of m.to ?? []) {
          if (t && t !== m.from) recipientSet.add(t);
        }
        for (const k of Object.keys(m.delivery ?? {})) {
          if (k && k !== m.from) recipientSet.add(k);
        }
        if (m.broadcast && recipientSet.size === 0) {
          for (const a of frame.agents) {
            if (a.seat && a.seat !== m.from) recipientSet.add(a.seat);
          }
        }
        for (const target of recipientSet) {
          const k = `${m.from}->${target}`;
          const prev = pairMap.get(k);
          if (prev) {
            prev.count += 1;
            if (m.day >= prev.latestDay) {
              prev.latestDay = m.day;
              prev.latestText = m.text;
              prev.byPolicy = m.byPolicy;
            }
          } else {
            pairMap.set(k, { from: m.from, to: target, count: 1, latestDay: m.day, latestText: m.text, byPolicy: m.byPolicy });
          }
        }
      }
      for (const [k, v] of pairMap.entries()) {
        markEndpoints(v.from, v.to);
        const col = v.byPolicy ? CS.lapis : (identities.get(v.from)?.baseHex ?? CS.lapisDeep);
        outEdges.push({
          id: `msg:${k}`,
          from: v.from,
          to: v.to,
          weight: v.count,
          color: col,
          label: `${nameWithCanonical(v.from)} → ${nameWithCanonical(v.to)}`,
          detail: `Day ${v.latestDay}: "${v.latestText.slice(0, 110)}${v.latestText.length > 110 ? "…" : ""}"`,
          volumeLabel: plural(v.count, "msg"),
          dashed: v.byPolicy,
          kind: v.byPolicy ? "policy-msg" : "direct",
        });
      }
    } else if (mode === "policies") {
      const pairMap = new Map<string, { from: string; to: string; links: number; firings: number; kinds: Set<string>; broken: boolean; active: boolean; labels: string[] }>();
      const pushLink = (from: string, to: string, kind: string, label: string, active: boolean, broken = false, firings = 0) => {
        if (!from || !to || from === to) return;
        const k = `${from}->${to}|${kind}`;
        const prev = pairMap.get(k);
        if (prev) {
          prev.links += 1;
          prev.firings += firings;
          prev.kinds.add(kind);
          if (active) prev.active = true;
          if (broken) prev.broken = true;
          if (prev.labels.length < 3 && !prev.labels.includes(label)) prev.labels.push(label);
        } else {
          pairMap.set(k, { from, to, links: 1, firings, kinds: new Set([kind]), broken, active, labels: [label] });
        }
      };

      // 1. Signal & library import edges
      for (const se of frame.signalEdges) {
        const k = se.kind ?? "signal";
        pushLink(se.fromSeat, se.toSeat, k, se.signals.slice(0, 2).join(", ") || k, se.activeToday, se.broken);
      }

      // 2. Policy cross-agent actions (give / deliver / tell …) — firings today add volume
      for (const a of frame.agents) {
        for (const p of a.policies) {
          for (const act of p.actions) {
            if (act.targetSeat && act.targetSeat !== a.seat) {
              pushLink(
                a.seat,
                act.targetSeat,
                "action",
                `${humanizeName(p.name)}: ${act.verb}`,
                act.executedToday || p.firedToday > 0,
                false,
                Math.max(0, p.firedToday),
              );
            }
          }
        }
      }

      for (const [k, v] of pairMap.entries()) {
        markEndpoints(v.from, v.to);
        const primaryKind = [...v.kinds][0] ?? "signal";
        const col =
          primaryKind === "action"
            ? (v.broken ? SIGNAL_BROKEN_COLOR_CSS : (POLICY_KIND_COLORS.action ?? CS.terracotta))
            : resolveSignalChannelCss(primaryKind, v.broken);
        const dashPattern = v.broken
          ? SIGNAL_BROKEN_DASHARRAY
          : primaryKind === "action"
            ? (v.active ? undefined : "6 4")
            : SIGNAL_CHANNEL_SPEC_BY_ID[resolveSignalChannelId(primaryKind)].strokeDasharray;
        outEdges.push({
          id: `pol:${k}`,
          from: v.from,
          to: v.to,
          weight: v.links + v.firings,
          color: col,
          label: `${nameWithCanonical(v.from)} → ${nameWithCanonical(v.to)} · ${primaryKind}`,
          detail: v.labels.join(" · ") || `${v.links} active link(s)`,
          volumeLabel: v.firings > 0 ? plural(v.firings, "firing") : plural(v.links, "link"),
          dashed: !v.active,
          dashPattern,
          kind: primaryKind,
        });
      }
    } else {
      // Trade mode — directed corridors with exact route, ledger-leg & multi-policy counts
      for (const v of summarizeTradeCorridors(frame.carts, cartFilter)) {
        markEndpoints(v.from, v.to);
        const col =
          tradeScheme === "commodity"
            ? hexToCss(COMMODITY_HEX[v.primaryGood.toLowerCase()], CS.gold)
            : CS.jade;
        outEdges.push({
          id: `trd:${v.key}`,
          from: v.from,
          to: v.to,
          weight: v.qty,
          color: col,
          label: `${nameWithCanonical(v.from)} → ${nameWithCanonical(v.to)}`,
          detail: v.detail,
          volumeLabel: v.volumeLabel,
          kind: v.primaryGood,
        });
      }
    }

    const roles = new Map<string, "origin" | "destination" | "both" | "none">();
    const allIds = new Set<string>([...frame.agents.map((a) => a.seat), "castle", "harbor"]);
    for (const id of allIds) {
      const o = outSet.has(id);
      const d = inSet.has(id);
      roles.set(id, o && d ? "both" : o ? "origin" : d ? "destination" : "none");
    }

    // Keep ALL corridors sorted by descending volume BEFORE applying the Top Corridors display slider
    // so edge volume, inbound/outbound traffic rings, and link counts reconcile 100% with the event log.
    outEdges.sort((a, b) => b.weight - a.weight);
    return {
      edges: outEdges,
      roleByNode: roles,
      includeCastle: hasCastle,
      includeHarbor: hasHarbor,
    };
  }, [frame, mode, msgScope, cartFilter, tradeScheme, identities]);

  const W = 1280;
  const H = 504;
  const activeLayout: NetworkLayout = mode === "policies" ? "circle" : layout;

  // Node positions + per-layout geometry metadata
  const { nodes, nodeR, headers, ring } = useMemo(() => {
    const deg = new Map<string, number>();
    const outV = new Map<string, number>();
    const inV = new Map<string, number>();
    for (const e of edges) {
      deg.set(e.from, (deg.get(e.from) ?? 0) + 1);
      deg.set(e.to, (deg.get(e.to) ?? 0) + 1);
      outV.set(e.from, (outV.get(e.from) ?? 0) + e.weight);
      inV.set(e.to, (inV.get(e.to) ?? 0) + e.weight);
    }

    // Cap rendered agents to 36 (prioritising connected + selected) so every headshot stays legible
    let agentsToDraw = [...frame.agents];
    if (agentsToDraw.length > 36) {
      agentsToDraw.sort((a, b) => {
        const sa = (a.seat === selectedSeat ? 10000 : 0) + (deg.get(a.seat) ?? 0) * 10 + a.policyCount;
        const sb = (b.seat === selectedSeat ? 10000 : 0) + (deg.get(b.seat) ?? 0) * 10 + b.policyCount;
        return sb - sa;
      });
      agentsToDraw = agentsToDraw.slice(0, 36).sort((a, b) => a.index - b.index);
    }

    type RawNode = Omit<GraphNode, "x" | "y" | "plate">;
    const rawList: RawNode[] = agentsToDraw.map((a) => {
      const id = identities.get(a.seat);
      return {
        id: a.seat,
        label: id?.nickname ?? a.displayName,
        sublabel: `#${agentSeatNumber(a.seat, a.index)}`,
        kind: "agent",
        agent: a,
        identity: id,
        roleBadge: roleByNode.get(a.seat) ?? "none",
        degree: deg.get(a.seat) ?? 0,
      };
    });
    if (includeCastle) {
      rawList.push({ id: "castle", label: "Castle", sublabel: `L${frame.castle.level}`, kind: "castle", roleBadge: roleByNode.get("castle") ?? "none", degree: deg.get("castle") ?? 0 });
    }
    if (includeHarbor) {
      rawList.push({ id: "harbor", label: "Harbor", sublabel: "Port", kind: "harbor", roleBadge: roleByNode.get("harbor") ?? "none", degree: deg.get("harbor") ?? 0 });
    }

    const total = Math.max(1, rawList.length);
    const unitShort = mode === "messages" ? "msgs" : mode === "trade" ? "units" : "links";

    if (activeLayout === "circle") {
      const cx = W * 0.5;
      const cy = H * 0.5;
      // C4-NP-1: Guaranteed >= 35px vertical buffer above/below 12 & 6 o'clock plates + 184px left/right plate wings
      // and flared 11/1/5/7 o'clock shoulders (`|cosT| > 0.28`) so ZERO nameplates clip or crowd across live view & Export SVG!
      const rx = 420;
      const ry = 166;
      const r = total > 24 ? 14 : total > 14 ? 16 : 20;
      return {
        nodes: rawList.map<GraphNode>((n, i) => {
          const theta = -Math.PI * 0.5 + (i / total) * Math.PI * 2;
          const cosT = Math.cos(theta);
          const sinT = Math.sin(theta);
          const plate: PlateSide =
            cosT > 0.28 ? "right" : cosT < -0.28 ? "left" : sinT < 0 ? "above" : "below";
          return { ...n, x: cx + cosT * rx, y: cy + sinT * ry, plate };
        }),
        nodeR: r,
        headers: [] as LayoutHeader[],
        ring: { cx, cy, rx, ry },
      };
    }

    // Parallel layouts: split into A (net senders / origins) and B (net receivers / destinations)
    let groupA: RawNode[] = [];
    let groupB: RawNode[] = [];
    if (mode === "trade" && activeLayout === "columns") {
      for (const n of rawList) {
        if (n.kind === "castle" || n.kind === "harbor" || n.roleBadge === "destination") groupB.push(n);
        else if (n.roleBadge === "origin") groupA.push(n);
        else if (n.roleBadge === "both") {
          const net = (outV.get(n.id) ?? 0) - (inV.get(n.id) ?? 0);
          (net >= 0 ? groupA : groupB).push(n);
        } else if (groupA.length <= groupB.length) groupA.push(n);
        else groupB.push(n);
      }
    } else {
      const byNet = [...rawList].sort(
        (p, q) => ((outV.get(q.id) ?? 0) - (inV.get(q.id) ?? 0)) - ((outV.get(p.id) ?? 0) - (inV.get(p.id) ?? 0)),
      );
      const half = Math.ceil(byNet.length / 2);
      groupA = byNet.slice(0, half);
      groupB = byNet.slice(half);
    }
    // Two-pass barycentric ordering keeps S-curves short and crossings low
    groupA.sort((p, q) => (outV.get(q.id) ?? 0) - (outV.get(p.id) ?? 0));
    groupB = barycenterSort(groupB, new Map(groupA.map((n, i) => [n.id, i] as const)), edges);
    groupA = barycenterSort(groupA, new Map(groupB.map((n, i) => [n.id, i] as const)), edges);

    const sumOut = groupA.reduce((acc, n) => acc + (outV.get(n.id) ?? 0), 0);
    const sumIn = groupB.reduce((acc, n) => acc + (inV.get(n.id) ?? 0), 0);
    const titleA = mode === "trade" ? "ORIGINS · EXPORTERS" : "NET SENDERS";
    const titleB = mode === "trade" ? "DESTINATIONS · IMPORTERS" : "NET RECEIVERS";
    const subA = `${groupA.length} nodes · ${fmtCompact(sumOut)} ${unitShort} out`;
    const subB = `${groupB.length} nodes · ${fmtCompact(sumIn)} ${unitShort} in`;
    const per = Math.max(1, groupA.length, groupB.length);

    if (activeLayout === "columns") {
      const top = 86;
      const bottom = H - 30;
      const spacing = per > 1 ? (bottom - top) / (per - 1) : 0;
      const r = per > 1 ? clamp(spacing * 0.3, 11, 19) : 19;
      const xA = 310;
      const xB = W - 310;
      const place = (arr: RawNode[], x: number, plate: PlateSide): GraphNode[] => {
        const offset = ((per - arr.length) * spacing) / 2;
        return arr.map((n, i) => ({ ...n, x, y: per > 1 ? top + offset + i * spacing : (top + bottom) / 2, plate }));
      };
      return {
        nodes: [...place(groupA, xA, "left"), ...place(groupB, xB, "right")],
        nodeR: r,
        headers: [
          { x: xA, y: 26, title: titleA, sub: subA },
          { x: xB, y: 26, title: titleB, sub: subB },
        ],
        ring: null,
      };
    }

    // Parallel Rows
    const left = 96;
    const right = W - 96;
    const spacing = per > 1 ? (right - left) / (per - 1) : 0;
    const r = per > 1 ? clamp(spacing * 0.26, 12, 19) : 19;
    const yA = 114;
    const yB = H - 108;
    const placeRow = (arr: RawNode[], y: number, plate: PlateSide): GraphNode[] => {
      const offset = ((per - arr.length) * spacing) / 2;
      return arr.map((n, i) => ({ ...n, x: per > 1 ? left + offset + i * spacing : W / 2, y, plate }));
    };
    return {
      nodes: [...placeRow(groupA, yA, "above"), ...placeRow(groupB, yB, "below")],
      nodeR: r,
      headers: [
        { x: W / 2, y: 22, title: titleA, sub: subA },
        { x: W / 2, y: H - 36, title: titleB, sub: subB },
      ],
      ring: null,
    };
  }, [frame, edges, activeLayout, mode, identities, roleByNode, includeCastle, includeHarbor, selectedSeat]);

  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n] as const)), [nodes]);

  /** Every corridor whose endpoints are currently on screen (subset when N>36 caps displayed nodes). */
  const drawableEdges = useMemo(
    () => edges.filter((e) => nodeById.has(e.from) && nodeById.has(e.to)),
    [edges, nodeById],
  );
  /** Volume scale computed across ALL logged corridors (before N>36 node cap and Top Corridors slider). */
  const volScale = useMemo(() => makeVolumeScale(edges.map((e) => e.weight)), [edges]);

  const autoDensity =
    drawableEdges.length > 60
      ? Math.max(10, Math.min(45, Math.round(((36 / drawableEdges.length) * 100) / 5) * 5))
      : drawableEdges.length > 36
        ? 45
        : 100;
  const effectiveDensity = densityPct ?? autoDensity;
  const visibleEdges = useMemo(() => {
    const keep = Math.max(1, Math.ceil((drawableEdges.length * effectiveDensity) / 100));
    return drawableEdges.filter(
      (e, i) =>
        i < keep ||
        (selectedSeat !== null && (e.from === selectedSeat || e.to === selectedSeat)) ||
        (hoveredNodeId !== null && (e.from === hoveredNodeId || e.to === hoveredNodeId)) ||
        e.id === pinnedEdgeId,
    );
  }, [drawableEdges, effectiveDensity, selectedSeat, hoveredNodeId, pinnedEdgeId]);

  /** Per-node traffic (in / out volume) computed across ALL logged corridors BEFORE the N>36 node display cap. */
  const traffic = useMemo(() => {
    const map = new Map<string, { out: number; in: number }>();
    for (const e of edges) {
      const a = map.get(e.from) ?? { out: 0, in: 0 };
      a.out += e.weight;
      map.set(e.from, a);
      const b = map.get(e.to) ?? { out: 0, in: 0 };
      b.in += e.weight;
      map.set(e.to, b);
    }
    let max = 0;
    for (const v of map.values()) max = Math.max(max, v.out + v.in);
    return { map, max };
  }, [edges]);

  /** C3-NP-1: O(E) Strategic-Gap Topology Telemetry across ALL logged corridors for the active day & lens. */
  const topology = useMemo(
    () => computeNetworkTopologyStats(mode, frame, edges, traffic.map),
    [mode, frame, edges, traffic.map],
  );

  const handleExportSvg = () => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    try {
      const serializer = new XMLSerializer();
      let innerMarkup = "";
      for (let i = 0; i < svgEl.childNodes.length; i++) {
        innerMarkup += serializer.serializeToString(svgEl.childNodes[i]!);
      }
      const brand = resolveModelBrand(undefined, frame.runName);
      const display = formatRunDisplay({ name: frame.runName, agents: frame.agentCount });
      const modeLabel =
        mode === "trade"
          ? `Trade Network (${cartFilter === "policy" ? "Policy" : cartFilter === "hand" ? "Direct" : "All"})`
          : mode === "policies"
            ? "Policies & Signals Web"
            : `Messages Network (${msgScope === "today" ? `Day ${frame.day}` : `D1–D${frame.day}`})`;
      const autoPart =
        topology.automationPct !== null ? `${topology.automationLabel} ${topology.automationPct}%` : `${topology.automationLabel} —`;
      const recipPart =
        topology.reciprocityPct !== null ? `Reciprocity ${topology.reciprocityPct}%` : "Reciprocity —";
      const concPart =
        topology.top2ConcentrationPct !== null ? `Top-2 Hub Share ${topology.top2ConcentrationPct}%` : "Top-2 Hub Share —";
      const hubPart = topology.primaryHub
        ? `Primary Hub: ${nameOf(topology.primaryHub.seat)} (${topology.primaryHub.sharePct}%)`
        : "No active hub";
      const lightTheme =
        Boolean(svgEl.closest('[data-theme="light"]')) ||
        document.documentElement.getAttribute("data-theme") === "light";

      const svgDoc = buildPublicationNetworkSvg({
        innerSvgMarkup: innerMarkup,
        graphWidth: W,
        graphHeight: H,
        title: display.title || brand.modelName,
        labName: brand.labName,
        accentHex: brand.accentHex || CS.gold,
        agentCount: frame.agentCount,
        day: frame.day,
        modeLabel,
        runName: frame.runName || frame.sourceId,
        telemetryLine: `${autoPart} · ${recipPart} · ${concPart} · ${hubPart}`,
        lightTheme,
      });

      const blob = new Blob([svgDoc], { type: "image/svg+xml;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const slug = (frame.runName || frame.sourceId || "eridu")
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 48);
      const a = document.createElement("a");
      a.href = url;
      a.download = `eridu-network-${slug || "run"}-d${frame.day}-${mode}.svg`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setSvgExported(true);
      if (exportTimerRef.current !== null) window.clearTimeout(exportTimerRef.current);
      exportTimerRef.current = window.setTimeout(() => setSvgExported(false), 1800);
    } catch {
      /* ignore browser download restrictions */
    }
  };

  const focusNode = hoveredNodeId ?? selectedSeat;
  const activeEdgeId = hoveredEdgeId ?? pinnedEdgeId;
  const activeEdge = activeEdgeId ? visibleEdges.find((e) => e.id === activeEdgeId) ?? null : null;

  const focusedAgent = useMemo(
    () => (selectedSeat ? frame.agents.find((a) => a.seat === selectedSeat) ?? null : frame.agents[0] ?? null),
    [frame.agents, selectedSeat],
  );

  // Single-Agent Policy Inspector view inside the Policies Network screen
  if (mode === "policies" && policySubMode === "single" && focusedAgent) {
    const id = identities.get(focusedAgent.seat);
    const activePolicies = focusedAgent.policies;
    const inboundPeers = new Set<string>();
    const outboundPeers = new Set<string>();
    for (const p of activePolicies) {
      for (const s of p.inwardSignals) if (s.ownerSeat !== focusedAgent.seat) inboundPeers.add(s.ownerSeat);
      for (const a of p.actions) if (a.targetSeat && a.targetSeat !== focusedAgent.seat) outboundPeers.add(a.targetSeat);
    }

    return (
      <div class="eridu-net-shell">
        <div class="eridu-net-toolbar">
          <div class="eridu-seg">
            <button type="button" class="eridu-seg-btn" onClick={() => setPolicySubMode("circle")}>
              Circle Interactions
            </button>
            <button type="button" class="eridu-seg-btn is-active" onClick={() => setPolicySubMode("single")}>
              Single Agent Policies
            </button>
          </div>
          <span class="eridu-net-day-pill">
            Day <b>{frame.day}</b> · {activePolicies.length} policies · <b>{focusedAgent.firingsToday}</b> fired
          </span>
        </div>

        {/* Agent selector strip with headshot avatars */}
        <div class="eridu-net-agent-strip" role="listbox" aria-label="Choose agent to inspect policies">
          {frame.agents.map((a) => {
            const aid = identities.get(a.seat);
            const active = a.seat === focusedAgent.seat;
            return (
              <button
                key={a.seat}
                type="button"
                role="option"
                aria-selected={active}
                class={`eridu-strip-chip${active ? " is-active" : ""}`}
                title={`${canonicalOf(a.seat)} (${aid?.nickname ?? a.displayName}) · canonical log ID`}
                onClick={() => onSelectSeat(a.seat)}
              >
                <MannequinAvatarSvg seat={a.seat} index={a.index} specialization={a.specialization} awake={a.awake} variant="avatar" size={28} />
                <span>{aid?.nickname ?? a.displayName}</span>
                <small>{a.policyCount}</small>
              </button>
            );
          })}
        </div>

        <div class="eridu-single-pol-grid">
          <aside class="eridu-single-pol-summary">
            <div class="eridu-single-pol-avatar" style={`--agent-accent:${id?.baseHex ?? CS.gold}`}>
              <MannequinAvatarSvg
                seat={focusedAgent.seat}
                index={focusedAgent.index}
                specialization={focusedAgent.specialization}
                awake={focusedAgent.awake}
                variant="card"
                size={104}
              />
            </div>
            <h3 title={`${canonicalOf(focusedAgent.seat)} (${id?.nickname ?? focusedAgent.displayName}) · canonical log ID`}>
              {id?.nickname ?? focusedAgent.displayName}
            </h3>
            <span class="eridu-canonical-id" title="Canonical agent ID in simulation logs">{canonicalOf(focusedAgent.seat)}</span>
            <p class="eridu-muted-sub">#{agentSeatNumber(focusedAgent.seat, focusedAgent.index)} · {focusedAgent.rankTitle || focusedAgent.archetype || focusedAgent.specialization}</p>
            <div class="eridu-mini-kpis">
              <div><small>Policies</small><b>{focusedAgent.policyCount}</b></div>
              <div><small>Fired</small><b>{focusedAgent.firingsToday}</b></div>
              <div><small>Refused</small><b>{focusedAgent.refusalsToday}</b></div>
            </div>
            {(inboundPeers.size > 0 || outboundPeers.size > 0) && (
              <div class="eridu-ego-links">
                {inboundPeers.size > 0 && (
                  <div>
                    <span class="eridu-ego-lbl origin">Reads From</span>
                    <div class="eridu-ego-chips">
                      {[...inboundPeers].map((s) => (
                        <button key={s} type="button" class="eridu-ego-btn" onClick={() => onSelectSeat(s)}>
                          {nameOf(s)}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {outboundPeers.size > 0 && (
                  <div>
                    <span class="eridu-ego-lbl dest">Acts Toward</span>
                    <div class="eridu-ego-chips">
                      {[...outboundPeers].map((s) => (
                        <button key={s} type="button" class="eridu-ego-btn" onClick={() => { if (s !== "castle" && s !== "harbor") onSelectSeat(s); }}>
                          {nameOf(s)}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
            <div class="eridu-single-pol-actions">
              <button type="button" class="eridu-pill-btn primary" onClick={() => onOpenPlayerCard(focusedAgent.seat, false)}>
                Open Player Card
              </button>
              <button type="button" class="eridu-pill-btn" onClick={() => onFocusIn3D(focusedAgent.seat)}>
                Locate in 3D
              </button>
            </div>
          </aside>

          <div class="eridu-single-pol-list">
            {activePolicies.length === 0 ? (
              <div class="eridu-empty-state">
                <b>No compiled policies yet on Day {frame.day}</b>
                <p>Scrub the bottom Day slider forward to see policies appear as {id?.nickname} automates their district.</p>
              </div>
            ) : (
              activePolicies.map((p: PolicyRecord) => {
                const isOpen = expandedPolicyId === p.id;
                return (
                  <article key={p.id} class={`eridu-pol-card st-${p.outcomeToday}${p.firedToday > 0 ? " is-fired" : ""}`}>
                    <header class="eridu-pol-card-head">
                      <span class="eridu-pol-num">#{p.orderIndex + 1}</span>
                      <b>{humanizeName(p.name)}</b>
                      <div class="eridu-pol-badges">
                        {p.firedToday > 0 && <span class="badge-run">Ran ×{p.firedToday}</span>}
                        {p.refusedToday > 0 && <span class="badge-ref">Refused ×{p.refusedToday}</span>}
                        {p.firedToday === 0 && p.refusedToday === 0 && (
                          <span class="badge-idle">{p.paused ? "Paused" : "Idle"}</span>
                        )}
                      </div>
                    </header>
                    <p class="eridu-pol-summary">
                      {p.actions.length > 0
                        ? p.actions.map((a) => a.summary).join(" · ")
                        : p.doText || "Automated rule"}
                    </p>
                    <div class="eridu-pol-foot">
                      {p.inwardSignals.length > 0 && (
                        <span class="eridu-io-pill in">Reads: {p.inwardSignals.map((s) => `${nameOf(s.ownerSeat)}/${s.signalName}`).slice(0, 2).join(", ")}</span>
                      )}
                      {p.importRef && <span class="eridu-io-pill imp">Import: {p.importRef}</span>}
                      <button type="button" class="eridu-text-btn" onClick={() => setExpandedPolicyId(isOpen ? null : p.id)}>
                        {isOpen ? "Hide rule" : "Inspect rule"}
                      </button>
                    </div>
                    {isOpen && (
                      <pre class="eridu-pol-dsl">
                        {p.whenText ? `when: ${p.whenText}\n` : ""}
                        {p.doText ? `do:   ${p.doText}` : ""}
                        {p.elseText ? `\nelse: ${p.elseText}` : ""}
                      </pre>
                    )}
                  </article>
                );
              })
            )}
          </div>
        </div>
      </div>
    );
  }

  /* ---------------------------------------------------------------------------
   * Graph geometry & focus states (pure render-time computation — no animation)
   * ------------------------------------------------------------------------- */
  const ringGap = 4.5;
  const edgeKeys = new Set(visibleEdges.map((e) => `${e.from}->${e.to}`));
  const center: Pt = ring ? { x: ring.cx, y: ring.cy } : { x: W / 2, y: H / 2 };
  const ringR = ring ? (ring.rx + ring.ry) / 2 : W / 2;

  const touches = (e: GraphEdge, id: string) => e.from === id || e.to === id;
  type EdgeState = "hot" | "warm" | "base" | "dim";
  const stateOf = (e: GraphEdge): EdgeState => {
    if (activeEdge) {
      if (e.id === activeEdge.id) return "hot";
      if (focusNode && touches(e, focusNode)) return "warm";
      return "dim";
    }
    if (focusNode) return touches(e, focusNode) ? "hot" : "dim";
    return "base";
  };
  const stateRank: Record<EdgeState, number> = { dim: 0, base: 1, warm: 2, hot: 3 };

  const nodeRingWidth = (id: string) => {
    const t = traffic.map.get(id);
    const tot = t ? t.out + t.in : 0;
    const tn = traffic.max > 0 ? Math.sqrt(tot / traffic.max) : 0;
    return { tn, w: tot > 0 ? 1.4 + tn * 4.6 : 1, tot, out: t?.out ?? 0, inn: t?.in ?? 0 };
  };

  const renderedEdges = visibleEdges
    .map((e) => {
      const a = nodeById.get(e.from);
      const b = nodeById.get(e.to);
      if (!a || !b) return null;
      const t = volScale.t(e.weight);
      const w = widthAt(t);
      const state = stateOf(e);
      const reverse = edgeKeys.has(`${e.to}->${e.from}`);
      const sideSign = reverse ? (e.from < e.to ? 1 : -1) : 0;
      const pad = nodeR + ringGap + nodeRingWidth(b.id).w * 0.5 + 3;
      const geom = chordGeometry(a, b, {
        layout: activeLayout,
        pad,
        w,
        sideSign: activeLayout === "circle" ? (reverse ? 1 : 0) : sideSign,
        center,
        ringR,
        W,
        H,
      });
      return { e, a, b, t, w, state, geom };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((p, q) => stateRank[p.state] - stateRank[q.state] || p.e.weight - q.e.weight);

  // Floating volume callouts on lit corridors (greedy de-overlap, clamped safely inside SVG viewport)
  const badgeCandidates = renderedEdges
    .filter((r) => r.state === "hot")
    .sort((p, q) => q.e.weight - p.e.weight)
    .slice(0, MAX_BADGES * 2);
  const placedBadges: Array<{ x: number; y: number; w: number; r: (typeof renderedEdges)[number] }> = [];
  for (const r of badgeCandidates) {
    if (placedBadges.length >= MAX_BADGES) break;
    const [num, ...rest] = r.e.volumeLabel.split(" ");
    const unit = rest.join(" ");
    const bw = Math.max(46, (num ?? "").length * 7.6 + unit.length * 6.8 + 24);
    const x = clamp(r.geom.mid.x, bw / 2 + 12, W - bw / 2 - 12);
    const y = clamp(r.geom.mid.y, 18, H - 18);
    const clash = placedBadges.some((p) => Math.abs(p.x - x) < (p.w + bw) / 2 + 5 && Math.abs(p.y - y) < 24);
    if (!clash) placedBadges.push({ x, y, w: bw, r });
  }

  const neighborOfFocus = new Set<string>();
  if (focusNode) {
    for (const e of visibleEdges) {
      if (e.from === focusNode) neighborOfFocus.add(e.to);
      if (e.to === focusNode) neighborOfFocus.add(e.from);
    }
  }

  const unitWord = mode === "messages" ? "msgs" : mode === "trade" ? "units" : "vol";
  const densityShown = visibleEdges.length;
  /** Full-civilization corridor total across ALL agents (never truncated by the 36-node display cap). */
  const densityTotal = edges.length;
  const totalAgents = frame.agents.length;
  const renderedAgentCount = Math.min(36, totalAgents);
  const isNodeCapped = totalAgents > 36;
  const tradeEndpoints = mode === "trade" && tradeScheme === "endpoints";
  const commodityLegend =
    mode === "trade" && tradeScheme === "commodity"
      ? [...new Map(visibleEdges.map((e) => [e.kind ?? "", e.color] as const)).entries()].filter(([k]) => k).slice(0, 6)
      : [];

  return (
    <div class="eridu-net-shell">
      {/* Controls bar */}
      <div class="eridu-net-toolbar">
        <div class="eridu-net-toolbar-left">
          {mode === "policies" ? (
            <div class="eridu-seg">
              <button type="button" class="eridu-seg-btn is-active" onClick={() => setPolicySubMode("circle")}>
                Circle Interactions
              </button>
              <button type="button" class="eridu-seg-btn" onClick={() => setPolicySubMode("single")}>
                Single Agent Policies
              </button>
            </div>
          ) : (
            <div class="eridu-seg" role="group" aria-label="Network layout">
              <button type="button" class={`eridu-seg-btn${layout === "circle" ? " is-active" : ""}`} onClick={() => setLayout("circle")}>
                Circle
              </button>
              <button type="button" class={`eridu-seg-btn${layout === "columns" ? " is-active" : ""}`} onClick={() => setLayout("columns")}>
                Parallel Columns
              </button>
              {mode === "messages" && (
                <button type="button" class={`eridu-seg-btn${layout === "rows" ? " is-active" : ""}`} onClick={() => setLayout("rows")}>
                  Parallel Rows
                </button>
              )}
            </div>
          )}

          {mode === "messages" && (
            <div class="eridu-seg">
              <button type="button" class={`eridu-seg-btn${msgScope === "today" ? " is-active" : ""}`} onClick={() => setMsgScope("today")}>
                Day {frame.day} Only
              </button>
              <button type="button" class={`eridu-seg-btn${msgScope === "uptoday" ? " is-active" : ""}`} onClick={() => setMsgScope("uptoday")}>
                Up to Day {frame.day}
              </button>
            </div>
          )}

          {mode === "trade" && (
            <>
              <div class="eridu-seg">
                {(["all", "policy", "hand"] as const).map((f) => (
                  <button key={f} type="button" class={`eridu-seg-btn${cartFilter === f ? " is-active" : ""}`} onClick={() => onCartFilter(f)}>
                    {f === "all" ? "Daily Transfers" : f === "policy" ? "Policy" : "Direct"}
                  </button>
                ))}
              </div>
              <div class="eridu-seg">
                <button type="button" class={`eridu-seg-btn${tradeScheme === "endpoints" ? " is-active" : ""}`} onClick={() => setTradeScheme("endpoints")}>
                  Origin / Dest
                </button>
                <button type="button" class={`eridu-seg-btn${tradeScheme === "commodity" ? " is-active" : ""}`} onClick={() => setTradeScheme("commodity")}>
                  By Good
                </button>
              </div>
            </>
          )}
        </div>

        <div class="eridu-net-toolbar-right">
          {isNodeCapped && (
            <span
              class="eridu-net-e2-note"
              title={`Showing top ${renderedAgentCount} of ${totalAgents} citizens by connectivity; node traffic rings and total corridor counts reconcile all ${densityTotal} recorded corridors`}
            >
              Top {renderedAgentCount} of {totalAgents} agents rendered · {densityTotal} total {mode === "trade" ? "trade corridors" : "corridors"}
            </span>
          )}
          {mode === "trade" && (
            <span
              class="eridu-net-e2-note"
              title="Transfers execute directly in the non-spatial E2 engine; graph positions are illustrative"
            >
              Illustrative transfer graph · Non-spatial engine (E2)
            </span>
          )}
          {selectedSeat && (
            <button
              type="button"
              class="eridu-pill-btn"
              title={`Clear focus on ${canonicalOf(selectedSeat)} (${nameOf(selectedSeat)})`}
              onClick={() => onSelectSeat(null)}
            >
              Clear Focus ({nameOf(selectedSeat)} · {canonicalOf(selectedSeat)}) ×
            </button>
          )}
          <span class="eridu-net-day-pill">
            Day <b>{frame.day}</b> · <b>{densityShown}</b>
            {densityShown !== densityTotal ? ` of ${densityTotal}` : ""} {mode === "trade" ? "corridors" : "links"}
          </span>
          <button
            type="button"
            class={`eridu-pill-btn sm eridu-net-export-btn${svgExported ? " is-saved" : ""}`}
            onClick={handleExportSvg}
            title="Download a self-contained publication-ready vector SVG of this network diagram"
            aria-label="Export network diagram as SVG"
          >
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M8 2.2v7.6M5 7.2L8 10.2l3-3M2.8 12.2v1.1c0 .5.4.9.9.9h8.6c.5 0 .9-.4.9-.9v-1.1" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
            <span>{svgExported ? "SVG Saved ✓" : "Export SVG"}</span>
          </button>
        </div>
      </div>

      {/* C3-NP-1: O(E) Strategic-Gap Topology Telemetry Strip */}
      <div class="eridu-net-telemetry-strip" role="region" aria-label="Network Strategic-Gap Telemetry">
        <div class="eridu-nt-kpi" title={topology.automationTooltip}>
          <span class="eridu-nt-lbl">{topology.automationLabel}</span>
          <div class="eridu-nt-val-row">
            <b class="eridu-nt-val">{topology.automationPct !== null ? `${topology.automationPct}%` : "—"}</b>
            {topology.automationPct !== null && (
              <span class="eridu-nt-bar" aria-hidden="true">
                <i style={`width:${topology.automationPct}%`} />
              </span>
            )}
          </div>
        </div>

        <div
          class="eridu-nt-kpi"
          title={
            topology.totalPairs > 0
              ? `${topology.reciprocalPairs} of ${topology.totalPairs} connected pairs exchange flow in both directions (A ↔ B)`
              : "No active pairs on this day"
          }
        >
          <span class="eridu-nt-lbl">Reciprocity</span>
          <div class="eridu-nt-val-row">
            <b class="eridu-nt-val">{topology.reciprocityPct !== null ? `${topology.reciprocityPct}%` : "—"}</b>
            <small class="eridu-nt-sub">
              {topology.totalPairs > 0 ? `${topology.reciprocalPairs}/${topology.totalPairs} pairs` : "0 pairs"}
            </small>
          </div>
        </div>

        <div
          class="eridu-nt-kpi"
          title="Share of total agent throughput handled by the top 2 agents (lower = distributed swarm, higher = hub-concentrated)"
        >
          <span class="eridu-nt-lbl">Flow Concentration</span>
          <div class="eridu-nt-val-row">
            <b class="eridu-nt-val">{topology.top2ConcentrationPct !== null ? `${topology.top2ConcentrationPct}%` : "—"}</b>
            <span class="eridu-nt-regime">{topology.regimeTag}</span>
          </div>
        </div>

        <div class="eridu-nt-hub-wrap">
          {topology.primaryHub ? (
            (() => {
              const hub = topology.primaryHub;
              const hubId = identities.get(hub.seat);
              const isHubSelected = selectedSeat === hub.seat;
              return (
                <button
                  type="button"
                  class={`eridu-net-hub-btn${isHubSelected ? " is-active" : ""}${hub.isBottleneck ? " is-bottleneck" : ""}`}
                  onClick={() => onSelectSeat(isHubSelected ? null : hub.seat)}
                  title={`${hub.isBottleneck ? "Bottleneck" : "Primary Hub"}: ${nameWithCanonical(hub.seat)} · Out ${fmtCompact(hub.outVolume)} / In ${fmtCompact(hub.inVolume)} (${hub.sharePct}% of agent flow) — click to ${isHubSelected ? "clear focus" : "focus on graph"}`}
                >
                  <i class="eridu-nt-hub-dot" style={`background:${hubId?.baseHex ?? CS.gold}`} aria-hidden="true" />
                  <span class="eridu-nt-hub-meta">
                    <small>{hub.isBottleneck ? "Bottleneck Hub" : "Primary Hub"}</small>
                    <b>
                      {nameOf(hub.seat)} <em>{canonicalOf(hub.seat)}</em>
                    </b>
                  </span>
                  <span class="eridu-nt-hub-share">{hub.sharePct}%</span>
                </button>
              );
            })()
          ) : (
            <span class="eridu-nt-empty">Primary Hub: —</span>
          )}
        </div>
      </div>

      {/* Static, volume-scaled SVG graph */}
      <div class="eridu-net-stage">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="xMidYMid meet"
          class="eridu-net-svg"
          role="img"
          aria-label={`${mode} interaction network for Day ${frame.day}; line thickness shows volume`}
          onMouseLeave={() => {
            setHoveredEdgeId(null);
            setHoveredNodeId(null);
          }}
        >
          <defs>
            <radialGradient id="eridu-net-clay" cx="40%" cy="35%" r="70%">
              <stop offset="0%" stop-color="#e9946a" />
              <stop offset="60%" stop-color="#b9592f" />
              <stop offset="100%" stop-color="#6e3018" />
            </radialGradient>
            <radialGradient id="eridu-net-lapis" cx="40%" cy="35%" r="70%">
              <stop offset="0%" stop-color="#7cc4ff" />
              <stop offset="60%" stop-color="#2f6fe6" />
              <stop offset="100%" stop-color="#173a8a" />
            </radialGradient>
          </defs>

          {/* Click-away surface clears a pinned corridor */}
          <rect x="0" y="0" width={W} height={H} fill="transparent" onClick={() => setPinnedEdgeId(null)} />

          {/* Static guides */}
          {ring && (
            <g aria-hidden="true">
              <ellipse class="eridu-net-guide" cx={ring.cx} cy={ring.cy} rx={ring.rx} ry={ring.ry} stroke-width="1" />
              <ellipse class="eridu-net-guide" cx={ring.cx} cy={ring.cy} rx={ring.rx * 0.5} ry={ring.ry * 0.5} stroke-width="1" stroke-dasharray="1 7" stroke-linecap="round" />
              <path
                class="eridu-col-rule"
                d={`M ${ring.cx - 26} ${ring.cy + 4} H ${ring.cx - 14} V ${ring.cy} H ${ring.cx - 6} V ${ring.cy - 4} H ${ring.cx + 6} V ${ring.cy} H ${ring.cx + 14} V ${ring.cy + 4} H ${ring.cx + 26}`}
                opacity="0.35"
              />
            </g>
          )}
          {headers.map((h) => (
            <g key={`${h.title}-${h.y}`} aria-hidden="true">
              <text x={h.x} y={h.y} text-anchor="middle" class="eridu-col-header">{h.title}</text>
              <path
                class="eridu-col-rule"
                d={`M ${h.x - 82} ${h.y + 11} H ${h.x - 16} V ${h.y + 8} H ${h.x - 8} V ${h.y + 5} H ${h.x + 8} V ${h.y + 8} H ${h.x + 16} V ${h.y + 11} H ${h.x + 82}`}
              />
              <text x={h.x} y={h.y + 25} text-anchor="middle" class="eridu-col-sub">{h.sub}</text>
            </g>
          ))}

          {/* Volume-scaled chords (rock-steady — no dash crawl) */}
          <g class="eridu-net-edges">
            {renderedEdges.map(({ e, t, w, state, geom }, i) => {
              const isHot = state === "hot";
              const isWarm = state === "warm";
              const gradId = `eridu-eg-${i}`;
              const stroke = tradeEndpoints ? `url(#${gradId})` : e.color;
              const tipFill = tradeEndpoints ? ROLE_COLORS.destination : e.color;
              const strokeOpacity = isHot ? 0.96 : isWarm ? Math.max(0.55, opacityAt(t)) : opacityAt(t);
              const drawW = isHot ? w + 0.8 : w;
              const showHalo = t >= HALO_T || isHot;
              const showDot = isHot || (state === "base" && t >= HALO_T + 0.05);
              return (
                <g
                  key={e.id}
                  class={`eridu-net-edge is-${state}`}
                  style={`opacity:${state === "dim" ? DIM_OPACITY : 1}`}
                  onMouseEnter={() => setHoveredEdgeId(e.id)}
                  onMouseLeave={() => setHoveredEdgeId((prev) => (prev === e.id ? null : prev))}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    setPinnedEdgeId((prev) => (prev === e.id ? null : e.id));
                  }}
                >
                  {tradeEndpoints && (
                    <defs>
                      <linearGradient id={gradId} gradientUnits="userSpaceOnUse" x1={geom.start.x} y1={geom.start.y} x2={geom.end.x} y2={geom.end.y}>
                        <stop offset="0%" stop-color={ROLE_COLORS.origin} />
                        <stop offset="100%" stop-color={ROLE_COLORS.destination} />
                      </linearGradient>
                    </defs>
                  )}
                  {showHalo && (
                    <path
                      class="e-halo"
                      d={geom.d}
                      fill="none"
                      stroke={stroke}
                      stroke-linecap="round"
                      style={`stroke-width:${(drawW + 6 + t * 6).toFixed(2)}px;stroke-opacity:${isHot ? 0.2 : 0.1}`}
                    />
                  )}
                  <path
                    class="e-main"
                    d={geom.d}
                    fill="none"
                    stroke={stroke}
                    stroke-linecap="round"
                    stroke-dasharray={
                      e.dashPattern
                        ? e.dashPattern
                        : e.dashed
                          ? `${(3 + w * 1.2).toFixed(1)} ${(3 + w * 0.9).toFixed(1)}`
                          : undefined
                    }
                    style={`stroke-width:${drawW.toFixed(2)}px;stroke-opacity:${strokeOpacity.toFixed(3)}`}
                  />
                  <path class="e-tip" d={geom.tip} fill={tipFill} style={`fill-opacity:${Math.min(1, strokeOpacity + 0.08).toFixed(3)}`} />
                  {showDot && (
                    <circle class="e-dot" cx={geom.dot.x} cy={geom.dot.y} r={(1.7 + w * 0.3).toFixed(2)} fill={isHot ? CS.goldBright : tipFill} />
                  )}
                  <path class="e-hit" d={geom.d} style={`stroke-width:${Math.max(11, w + 8)}px`}>
                    <title>{`${e.label} — ${e.volumeLabel}`}</title>
                  </path>
                </g>
              );
            })}
          </g>

          {/* Agent headshot & landmark nodes with traffic-volume rings (focused/selected painted last on top) */}
          <g class="eridu-net-nodes">
            {[...nodes]
              .sort((a, b) => {
                const ra = a.id === selectedSeat || a.id === focusNode ? 1 : 0;
                const rb = b.id === selectedSeat || b.id === focusNode ? 1 : 0;
                return ra - rb;
              })
              .map((n) => {
              const isSel = selectedSeat === n.id;
              const isFocus = focusNode === n.id;
              const dimmed =
                focusNode !== null
                  ? !isFocus && !neighborOfFocus.has(n.id)
                  : activeEdge !== null && n.id !== activeEdge.from && n.id !== activeEdge.to;
              const tr = nodeRingWidth(n.id);
              const ringRad = nodeR + ringGap;
              const C = 2 * Math.PI * ringRad;
              const outLen = tr.tot > 0 ? (tr.out / tr.tot) * C : 0;
              const inLen = tr.tot > 0 ? (tr.inn / tr.tot) * C : 0;
              const outer = ringRad + tr.w / 2;
              const volStr = tr.tot > 0 ? fmtCompact(tr.tot) : "";
              const canonStr = n.kind === "agent" ? canonicalOf(n.id) : "";
              const showCanon = Boolean(canonStr && canonStr !== n.label);
              const ringOutColor = mode === "trade" ? ROLE_COLORS.origin : CS.gold;
              const ringInColor = mode === "trade" ? ROLE_COLORS.destination : CS.lapis;
              const pw = Math.max(
                68,
                n.label.length * 7.6 +
                  (showCanon ? canonStr.length * 6.5 + 14 : 0) +
                  (volStr ? volStr.length * 6.6 + 10 : 0) +
                  20,
              );
              const ph = 22;
              const gap = 5;
              let px = -pw / 2;
              let py = outer + gap;
              if (n.plate === "above") py = -(outer + gap + ph);
              else if (n.plate === "left") { px = -(outer + gap + pw); py = -ph / 2; }
              else if (n.plate === "right") { px = outer + gap; py = -ph / 2; }
              // Keep all node nameplates strictly inside `[8, W-8] × [8, H-8]` across both live canvas and Export SVG
              px = clamp(px, 8 - n.x, W - 8 - pw - n.x);
              py = clamp(py, 8 - n.y, H - 8 - ph - n.y);
              const textX = px + (volStr || showCanon ? 10 : pw / 2);
              const anchor = volStr || showCanon ? "start" : "middle";
              const showRole = (mode === "trade" || mode === "policies") && n.roleBadge && n.roleBadge !== "none";
              return (
                <g
                  key={n.id}
                  transform={`translate(${n.x.toFixed(1)}, ${n.y.toFixed(1)})`}
                  class={`eridu-net-node${isSel ? " is-selected" : ""}${isFocus ? " is-focus" : ""}${dimmed ? " is-dim" : ""}`}
                  style={dimmed ? "opacity:0.68" : undefined}
                  role="button"
                  tabIndex={0}
                  aria-label={`${n.kind === "agent" ? `${canonicalOf(n.id)} (${n.label})` : n.label}${volStr ? `, ${volStr} ${unitWord} traffic` : ""}`}
                  aria-pressed={isSel}
                  onMouseEnter={() => setHoveredNodeId(n.id)}
                  onMouseLeave={() => setHoveredNodeId((prev) => (prev === n.id ? null : prev))}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    setPinnedEdgeId(null);
                    if (n.kind === "agent") onSelectSeat(isSel ? null : n.id);
                  }}
                  onDblClick={() => {
                    if (n.kind === "agent") onOpenPlayerCard(n.id, false);
                  }}
                  onKeyDown={(ev: KeyboardEvent) => {
                    if ((ev.key === "Enter" || ev.key === " ") && n.kind === "agent") {
                      ev.preventDefault();
                      onSelectSeat(isSel ? null : n.id);
                    }
                  }}
                >
                  {isSel && <circle class="nn-sel-halo" r={outer + 5} />}
                  <title>
                    {n.kind === "agent"
                      ? `${canonicalOf(n.id)} (${n.label}) · canonical log ID${volStr ? ` · ${volStr} ${unitWord}` : ""}`
                      : `${n.label}${volStr ? ` · ${volStr} ${unitWord}` : ""}`}
                  </title>
                  {tr.tn > 0.66 && (
                    <circle r={outer + 3.5} fill="none" stroke={ringOutColor} stroke-opacity={0.32} stroke-width={1} />
                  )}
                  {/* Traffic ring: unified Mineral Teal (Origin/Out) + Fired Terracotta (Dest/In) in Trade Web; Gold/Lapis in Messages & Policies */}
                  <circle class="nn-ring-bg" r={ringRad} style={`stroke-width:${tr.w.toFixed(2)}px`} />
                  {outLen > 0.5 && (
                    <circle
                      r={ringRad}
                      fill="none"
                      stroke={ringOutColor}
                      stroke-width={tr.w}
                      stroke-opacity={0.92}
                      stroke-dasharray={`${outLen.toFixed(2)} ${C.toFixed(2)}`}
                      transform="rotate(-90)"
                    />
                  )}
                  {inLen > 0.5 && (
                    <circle
                      r={ringRad}
                      fill="none"
                      stroke={ringInColor}
                      stroke-width={tr.w}
                      stroke-opacity={0.92}
                      stroke-dasharray={`${inLen.toFixed(2)} ${C.toFixed(2)}`}
                      stroke-dashoffset={(-outLen).toFixed(2)}
                      transform="rotate(-90)"
                    />
                  )}
                  <circle class="nn-core" r={nodeR + 1.5} />
                  {n.kind === "agent" && n.agent ? (
                    <g transform={`translate(${-nodeR}, ${-nodeR})`}>
                      <MannequinAvatarSvg
                        seat={n.agent.seat}
                        index={n.agent.index}
                        specialization={n.agent.specialization}
                        awake={n.agent.awake}
                        variant="avatar"
                        size={nodeR * 2}
                      />
                    </g>
                  ) : (
                    <g>
                      <circle r={nodeR} fill={n.kind === "castle" ? "url(#eridu-net-clay)" : "url(#eridu-net-lapis)"} />
                      <circle r={nodeR - 3} fill="none" stroke="rgba(255,236,200,0.35)" stroke-width="1" />
                      <text x="0" y={nodeR * 0.32} text-anchor="middle" font-size={nodeR * 0.9} fill="#fff7e6">
                        {n.kind === "castle" ? "🏰" : "⚓"}
                      </text>
                    </g>
                  )}
                  {showRole && (
                    <circle
                      cx={(nodeR + 1) * 0.72}
                      cy={-(nodeR + 1) * 0.72}
                      r={4}
                      fill={ROLE_COLORS[n.roleBadge ?? "none"]}
                      style="stroke: var(--cs-bg-1, #101117); stroke-width: 1.5px"
                    />
                  )}
                  {/* Glass nameplate with traffic volume (+ canonical Agent-N on focus/hover) */}
                  <rect class="nn-plate" x={px} y={py} width={pw} height={ph} rx={ph / 2} />
                  <text x={textX} y={py + 15.2} text-anchor={anchor} class="nn-label">
                    {n.label}
                    {showCanon && (
                      <tspan class="nn-canon" dx="5">· {canonStr}</tspan>
                    )}
                    {volStr && (
                      <tspan class="nn-vol" dx="6">{volStr}</tspan>
                    )}
                  </text>
                </g>
              );
            })}
          </g>

          {/* Floating volume callouts (top layer) */}
          <g class="eridu-net-badges">
            {placedBadges.map(({ x, y, w: bw, r }) => {
              const [num, ...rest] = r.e.volumeLabel.split(" ");
              const unit = rest.join(" ");
              const col = tradeEndpoints ? CS.gold : r.e.color;
              return (
                <g key={`b-${r.e.id}`} class="eridu-net-badge" transform={`translate(${x.toFixed(1)}, ${y.toFixed(1)})`}>
                  <rect x={-bw / 2} y={-11} width={bw} height={22} rx={11} stroke={col} stroke-opacity={0.65} />
                  <circle cx={-bw / 2 + 9} cy={0} r={3} fill={col} />
                  <text x={-bw / 2 + 16} y={4.2}>
                    {num}
                    <tspan class="nb-unit" dx="3.5">{unit}</tspan>
                  </text>
                </g>
              );
            })}
          </g>
        </svg>

        {visibleEdges.length === 0 && (
          <div class="eridu-net-empty-pill">
            No active {mode === "trade" ? "trade corridors" : `${mode} links`} on Day {frame.day}. Scrub the timeline below to watch connections form over time.
          </div>
        )}
      </div>

      {/* Footer: colour legend · volume legend · density · inspector */}
      <footer class="eridu-net-footer">
        <div class="eridu-net-footer-left">
          <div class="eridu-net-legend">
            {mode === "messages" && (
              <>
                <span class="eridu-leg-item"><i class="is-line" style={`background:linear-gradient(90deg, ${CS.terracotta}, ${CS.lapisDeep}, ${CS.jade})`} />Direct (sender colour)</span>
                <span class="eridu-leg-item"><i class="is-line" style={`background:repeating-linear-gradient(90deg, ${CS.lapis} 0 4px, transparent 4px 7px)`} />Policy-automated</span>
              </>
            )}
            {mode === "policies" && (
              <>
                <span class="eridu-leg-item" title={SIGNAL_CHANNEL_SPEC_BY_ID.direct.swatchLabel}>
                  <svg width="28" height="12" aria-hidden="true">
                    <line x1="1" y1="6" x2="20" y2="6" stroke={SIGNAL_CHANNEL_SPEC_BY_ID.direct.colorCss} stroke-width="2" />
                    <path d="M19 3l5 3-5 3z" fill={SIGNAL_CHANNEL_SPEC_BY_ID.direct.colorCss} />
                  </svg>
                  Direct
                </span>
                <span class="eridu-leg-item" title={`import · ${SIGNAL_CHANNEL_SPEC_BY_ID.direct.swatchLabel}`}>
                  <svg width="28" height="12" aria-hidden="true">
                    <line x1="1" y1="6" x2="20" y2="6" stroke={SIGNAL_IMPORT_COLOR_CSS} stroke-width="2" />
                    <path d="M19 3l5 3-5 3z" fill={SIGNAL_IMPORT_COLOR_CSS} />
                  </svg>
                  Import
                </span>
                <span class="eridu-leg-item" title={SIGNAL_CHANNEL_SPEC_BY_ID.order.swatchLabel}>
                  <svg width="28" height="12" aria-hidden="true">
                    <line x1="1" y1="4.2" x2="19" y2="4.2" stroke={SIGNAL_CHANNEL_SPEC_BY_ID.order.colorCss} stroke-width="1.4" stroke-dasharray={SIGNAL_CHANNEL_SPEC_BY_ID.order.strokeDasharray} />
                    <line x1="1" y1="7.8" x2="19" y2="7.8" stroke={SIGNAL_CHANNEL_SPEC_BY_ID.order.colorCss} stroke-width="1.4" stroke-dasharray={SIGNAL_CHANNEL_SPEC_BY_ID.order.strokeDasharray} />
                    <circle cx="22.5" cy="6" r="3" fill="none" stroke={SIGNAL_CHANNEL_SPEC_BY_ID.order.colorCss} stroke-width="1.4" />
                  </svg>
                  Order
                </span>
                <span class="eridu-leg-item" title={SIGNAL_CHANNEL_SPEC_BY_ID.market.swatchLabel}>
                  <svg width="28" height="12" aria-hidden="true">
                    <line x1="1" y1="6" x2="19" y2="6" stroke={SIGNAL_CHANNEL_SPEC_BY_ID.market.colorCss} stroke-width="2" stroke-linecap="round" stroke-dasharray={SIGNAL_CHANNEL_SPEC_BY_ID.market.strokeDasharray} />
                    <rect x="20" y="3.5" width="5" height="5" fill={SIGNAL_CHANNEL_SPEC_BY_ID.market.colorCss} />
                  </svg>
                  Market
                </span>
                <span class="eridu-leg-item" title={SIGNAL_CHANNEL_SPEC_BY_ID.trader.swatchLabel}>
                  <svg width="28" height="12" aria-hidden="true">
                    <line x1="1" y1="6" x2="17" y2="6" stroke={SIGNAL_CHANNEL_SPEC_BY_ID.trader.colorCss} stroke-width="2" stroke-dasharray={SIGNAL_CHANNEL_SPEC_BY_ID.trader.strokeDasharray} />
                    <path d="M18 3.2L21.5 6 18 8.8M22 3.2L25.5 6 22 8.8" fill="none" stroke={SIGNAL_CHANNEL_SPEC_BY_ID.trader.colorCss} stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
                  </svg>
                  Trader
                </span>
                <span class="eridu-leg-item" title={SIGNAL_CHANNEL_SPEC_BY_ID.self.swatchLabel}>
                  <svg width="16" height="12" aria-hidden="true">
                    <line x1="8" y1="4.5" x2="8" y2="11" stroke={SIGNAL_CHANNEL_SPEC_BY_ID.self.colorCss} stroke-width="2" />
                    <path d="M8 1l3 3-3 3-3-3z" fill={SIGNAL_CHANNEL_SPEC_BY_ID.self.colorCss} />
                  </svg>
                  HQ Self
                </span>
                <span class="eridu-leg-item"><i style={`background:${CS.terracotta};color:${CS.terracotta}`} />Action</span>
                <span class="eridu-leg-item" title="broken zig-zag">
                  <svg width="28" height="12" aria-hidden="true">
                    <path d="M1 8L5.5 3.5 10 8 14.5 3.5 19 8" fill="none" stroke={SIGNAL_BROKEN_COLOR_CSS} stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
                    <path d="M21.5 3.5l4.5 5M26 3.5l-4.5 5" fill="none" stroke={SIGNAL_BROKEN_COLOR_CSS} stroke-width="1.6" stroke-linecap="round" />
                  </svg>
                  Broken
                </span>
              </>
            )}
            {tradeEndpoints && (
              <span class="eridu-leg-item"><i class="is-line" style={`background:linear-gradient(90deg, ${ROLE_COLORS.origin}, ${ROLE_COLORS.destination})`} />Origin → Destination</span>
            )}
            {commodityLegend.map(([good, col]) => (
              <span key={good} class="eridu-leg-item"><i style={`background:${col};color:${col}`} />{humanizeName(good)}</span>
            ))}
            {mode === "trade" ? (
              <>
                <span class="eridu-leg-item"><i style={`background:${ROLE_COLORS.origin};color:${ROLE_COLORS.origin}`} />Origin / Net Out</span>
                <span class="eridu-leg-item"><i style={`background:${ROLE_COLORS.destination};color:${ROLE_COLORS.destination}`} />Destination / Net In</span>
              </>
            ) : (
              <>
                <span class="eridu-leg-item"><i style={`background:${CS.gold};color:${CS.gold}`} />Out</span>
                <span class="eridu-leg-item"><i style={`background:${CS.lapis};color:${CS.lapis}`} />In</span>
              </>
            )}
          </div>

          {/* Proportional stroke samples */}
          <div class="eridu-net-vol-legend" aria-label="Line thickness shows volume">
            <span class="cs-eyebrow">Volume</span>
            {([
              [0, "Low"],
              [0.5, "Medium"],
              [1, "High"],
            ] as const).map(([t, lbl]) => (
              <span key={lbl} class="eridu-vol-sample">
                <svg width="28" height="12" aria-hidden="true">
                  <line x1="2" y1="6" x2="26" y2="6" stroke={CS.gold} stroke-linecap="round" stroke-width={widthAt(t)} stroke-opacity={opacityAt(t)} />
                </svg>
                {lbl}
                {densityTotal > 0 && <small>{fmtCompact(volScale.valueAt(t))}</small>}
              </span>
            ))}
          </div>

          {/* Density: Top Corridors ↔ All Links */}
          <div class="eridu-density">
            <div class="eridu-seg sm" role="group" aria-label="Link density">
              <button
                type="button"
                class={`eridu-seg-btn${effectiveDensity < 100 ? " is-active" : ""}`}
                onClick={() => setDensityPct(effectiveDensity < 100 ? effectiveDensity : 30)}
              >
                Top Corridors
              </button>
              <button
                type="button"
                class={`eridu-seg-btn${effectiveDensity >= 100 ? " is-active" : ""}`}
                onClick={() => setDensityPct(100)}
              >
                All Links
              </button>
            </div>
            <input
              type="range"
              class="eridu-density-range"
              min={10}
              max={100}
              step={5}
              value={effectiveDensity}
              aria-label="Share of strongest corridors to show"
              style={`--fill:${(((effectiveDensity - 10) / 90) * 100).toFixed(1)}%`}
              onInput={(ev) => setDensityPct(Number((ev.currentTarget as HTMLInputElement).value))}
            />
            <span class="eridu-density-count">{densityShown}/{densityTotal}</span>
          </div>
        </div>

        <div class="eridu-net-inspector-pill" aria-live="polite">
          {activeEdge ? (
            <span>
              <b>{activeEdge.label}</b>
              <span class="nb-vol">{activeEdge.volumeLabel}</span> — {activeEdge.detail}
            </span>
          ) : selectedSeat ? (
            (() => {
              const st = traffic.map.get(selectedSeat);
              return (
                <div class="eridu-net-sel-actions">
                  <span>
                    Selected: <b>{nameOf(selectedSeat)}</b>{" "}
                    <span class="eridu-canonical-id sm" title="Canonical agent ID in simulation logs">{canonicalOf(selectedSeat)}</span>
                    {st && (st.out > 0 || st.in > 0) && (
                      <span class="nb-vol">Out {fmtCompact(st.out)} · In {fmtCompact(st.in)}</span>
                    )}
                  </span>
                  <button type="button" class="eridu-pill-btn sm primary" onClick={() => onOpenPlayerCard(selectedSeat, false)}>
                    Player Card
                  </button>
                  <button type="button" class="eridu-pill-btn sm" onClick={() => onOpenPlayerCard(selectedSeat, true)}>
                    Chats
                  </button>
                  {mode === "policies" && (
                    <button type="button" class="eridu-pill-btn sm" onClick={() => setPolicySubMode("single")}>
                      Inspect Policies
                    </button>
                  )}
                </div>
              );
            })()
          ) : (
            <span class="eridu-muted-sub">Hover or click a citizen or corridor to light it up · thickness = volume · double-click opens the Player Card</span>
          )}
        </div>
      </footer>
    </div>
  );
}
