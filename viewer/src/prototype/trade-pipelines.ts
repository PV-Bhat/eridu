import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  ShaderMaterial,
  Vector3,
} from "three";
import { findUnifiedRoadNodePath, isInRiver, type CityRoadGraph, type Point2D } from "./grid";
import {
  StageFlowFlag,
  type CartTrip,
  type ConfirmedEffect,
  type PolicyRecord,
  type SignalEdgeKind,
  type StageFlowConfig,
} from "./types";

/**
 * Project Eridu — Cities: Skylines DLC Road-Hugging Broad Trade Pipelines
 *
 * Renders active Trade corridors as unmistakable transit-grade flat pipelines sitting directly
 * on the real road network (including arched river bridges), while keeping elevated 3D parabolic
 * arcs exclusively for Policies & Signals.
 *
 * Key engineering guarantees:
 *  1. Broad volume-scaled ribbon (`0.65u..1.45u` core + `+0.22u` dark obsidian border casing via
 *     screen-space AA UV shader in a single continuous triangle strip — zero joint seams!).
 *  2. Deterministic symmetric parallel lane bundling on shared undirected road edges (same-direction
 *     AND opposite-direction flows), with smooth C1 cubic-Bézier lane shifts & corner fillets at
 *     junctions and strict carriageway width clamping.
 *  3. Conflict-graph vertical micro-layering (`y = roadElevationAt(x, z) + 0.14 + layerIndex * 0.032`)
 *     with hardware `depthWrite: true` so crossing, merging, and splitting pipelines pass cleanly
 *     over/under each other with ZERO depth-buffer Z-fighting.
 *  4. Broad destination arrowheads aligned strictly to the final road tangent, crisp origin anchor
 *     rings/dots, and animated high-contrast directional flow chevrons gliding from start -> destination.
 */

export const PIPELINE_BASE_Y_OFFSET = 0.14;
export const PIPELINE_LAYER_STEP = 0.032;
export const PIPELINE_ORIGIN_LIFT = 0.005;
export const PIPELINE_ARROWHEAD_LIFT = 0.007;
export const PIPELINE_CHEVRON_LIFT = 0.009;
export const PIPELINE_HOVER_LIFT = 0.28;

export const PIPELINE_MIN_WIDTH = 0.65;
export const PIPELINE_MAX_WIDTH = 1.45;
export const PIPELINE_BORDER_WIDTH = 0.11;

const OBSIDIAN_R = 0.082;
const OBSIDIAN_G = 0.102;
const OBSIDIAN_B = 0.145;

const MAX_PIPELINE_CHEVRONS = 1400;

export interface TradePipelinePolicyRef {
  seat: string;
  policyId: string;
  name?: string;
  firedToday?: number;
  refusedToday?: number;
}

export interface TradePipelineInput {
  id: string;
  fromSeat: string;
  toSeat: string;
  good: string;
  colorHex: number;
  qty: number;
  /** "primary" renders full broad pipeline + arrowhead + origin dot + chevrons; "background" renders muted context ribbon. */
  prominence?: "primary" | "background";
  /** Multiple contributing policy references preserved across aggregated corridors (Astra §3). */
  policyRefs?: readonly TradePipelinePolicyRef[];
  /** Owner seat of the executing policy when distinct from order origin (`fromSeat`). */
  policyOwnerSeat?: string;
  /** Destination class (`agent | castle | harbor`) — Harbor sales MUST NEVER classify as Castle! */
  toKind?: "agent" | "castle" | "harbor";
  /** Confirmed ledger `cause_eid` strings backing this corridor (honest evidence join). */
  causeEids?: readonly string[];
}

export interface EdgeLaneAssignment {
  edgeKey: string;
  u: number;
  v: number;
  roadWidth: number;
  bundleSize: number;
  laneIndex: number;
  /** Signed lateral offset along the edge's geometric canonical right normal. */
  lateralOffset: number;
  /** Commodity core width on this road edge (automatically scaled when `bundleSize >= 3` or clamped to fit carriageway). */
  coreWidth: number;
  /** Total ribbon width including obsidian outer border casing. */
  totalWidth: number;
  /** World-space lateral offset vector `(offsetX, offsetZ)` applied on this edge. */
  offsetX: number;
  offsetZ: number;
  /** True when the underlying road segment spans a river bridge. */
  isBridge: boolean;
}

export interface PipelineSample {
  x: number;
  y: number;
  roadY: number;
  z: number;
  coreWidth: number;
  totalWidth: number;
  cumDist: number;
  tx: number;
  ty: number;
  tz: number;
  overWater: boolean;
}

export interface PipelineArrowheadSpec {
  tipX: number;
  tipY: number;
  tipZ: number;
  baseX: number;
  baseY: number;
  baseZ: number;
  dirX: number;
  dirY: number;
  dirZ: number;
  width: number;
  length: number;
  colorHex: number;
  layerIndex: number;
  corridorId: string;
}

export interface PipelineOriginSpec {
  x: number;
  y: number;
  z: number;
  radius: number;
  colorHex: number;
  layerIndex: number;
  corridorId: string;
}

export interface PipelinePickGeometry {
  points: readonly { x: number; y: number; z: number }[];
  worldAnchor: { x: number; y: number; z: number };
  hitRadius: number;
  boundCenterX: number;
  boundCenterY: number;
  boundCenterZ: number;
  boundRadiusSq: number;
}

export interface ComputedTradePipeline {
  id: string;
  fromSeat: string;
  toSeat: string;
  good: string;
  colorHex: number;
  qty: number;
  prominence: "primary" | "background";
  /** Preserved contributing policy references for aggregated corridors. */
  policyRefs?: readonly TradePipelinePolicyRef[];
  /** Owner seat of the executing policy when distinct from order origin (`fromSeat`). */
  policyOwnerSeat?: string;
  /** Destination class (`agent | castle | harbor`). */
  toKind?: "agent" | "castle" | "harbor";
  /** Confirmed ledger `cause_eid` strings backing this corridor. */
  causeEids?: readonly string[];
  nodePath: readonly number[];
  edgeAssignments: readonly EdgeLaneAssignment[];
  layerIndex: number;
  yOffset: number;
  baseWidth: number;
  samples: readonly PipelineSample[];
  shaftSamples: readonly PipelineSample[];
  totalLength: number;
  arrowhead: PipelineArrowheadSpec | null;
  origin: PipelineOriginSpec | null;
  pickGeometry: PipelinePickGeometry;
  flowSpeed: number;
  chevronSpacing: number;
}

/** Canonical undirected road edge key independent of travel direction. */
export function canonicalEdgeKey(u: number, v: number): string {
  return u < v ? `${u}:${v}` : `${v}:${u}`;
}

/** Generous volume-scaled pipeline core width (`0.65u..1.45u`). */
export function computeBasePipelineWidth(qty: number): number {
  const norm = Math.min(1, Math.log10(1 + Math.max(0, qty)) / 4.3);
  return PIPELINE_MIN_WIDTH + (PIPELINE_MAX_WIDTH - PIPELINE_MIN_WIDTH) * norm;
}

/** Resolve a seat ID (`"castle"`, `"harbor"`, or agent seat) to its unified road node index. */
export function resolveSeatRoadNodeId(graph: CityRoadGraph, seatId: string): number {
  if (seatId === "harbor") return graph.harborVertexId;
  const idx = graph.byId.get(seatId);
  if (idx === undefined) return -1;
  return graph.nodes[idx]?.civicRoadNodeId ?? -1;
}

interface EdgeMeta {
  key: string;
  /** Geometrically canonicalized start/end node IDs (tangent always points into East/South half-plane). */
  canonA: number;
  canonB: number;
  /** Canonical unit tangent `(tx, tz)` from `canonA -> canonB`. */
  tx: number;
  tz: number;
  /** Canonical right normal `(-tz, tx)` consistent across consecutive aligned edges (prevents lane braiding!). */
  nx: number;
  nz: number;
  roadWidth: number;
  isBridge: boolean;
}

function buildEdgeMetaLookup(graph: CityRoadGraph): Map<string, EdgeMeta> {
  const lookup = new Map<string, EdgeMeta>();
  for (let i = 0; i < graph.roadSegments.length; i++) {
    const seg = graph.roadSegments[i]!;
    const key = canonicalEdgeKey(seg.u, seg.v);
    if (lookup.has(key)) continue;
    const nu = graph.roadNodes[seg.u];
    const nv = graph.roadNodes[seg.v];
    if (!nu || !nv) continue;
    const rawDx = nv.x - nu.x;
    const rawDz = nv.z - nu.z;
    const flip = rawDx < -1e-4 || (Math.abs(rawDx) <= 1e-4 && rawDz < 0);
    const canonA = flip ? seg.v : seg.u;
    const canonB = flip ? seg.u : seg.v;
    const dx = flip ? -rawDx : rawDx;
    const dz = flip ? -rawDz : rawDz;
    const len = Math.hypot(dx, dz) || 1;
    const tx = dx / len;
    const tz = dz / len;
    lookup.set(key, {
      key,
      canonA,
      canonB,
      tx,
      tz,
      nx: -tz,
      nz: tx,
      roadWidth: seg.width,
      isBridge: seg.bridge !== null,
    });
  }
  return lookup;
}

function getOrCreateEdgeMeta(
  lookup: Map<string, EdgeMeta>,
  graph: CityRoadGraph,
  u: number,
  v: number,
): EdgeMeta {
  const key = canonicalEdgeKey(u, v);
  const existing = lookup.get(key);
  if (existing) return existing;
  const nu = graph.roadNodes[u]!;
  const nv = graph.roadNodes[v]!;
  const rawDx = nv.x - nu.x;
  const rawDz = nv.z - nu.z;
  const flip = rawDx < -1e-4 || (Math.abs(rawDx) <= 1e-4 && rawDz < 0);
  const canonA = flip ? v : u;
  const canonB = flip ? u : v;
  const dx = flip ? -rawDx : rawDx;
  const dz = flip ? -rawDz : rawDz;
  const len = Math.hypot(dx, dz) || 1;
  const tx = dx / len;
  const tz = dz / len;
  const meta: EdgeMeta = {
    key,
    canonA,
    canonB,
    tx,
    tz,
    nx: -tz,
    nz: tx,
    roadWidth: 3.4,
    isBridge: false,
  };
  lookup.set(key, meta);
  return meta;
}

interface RawRoute {
  input: TradePipelineInput;
  prominence: "primary" | "background";
  nodePath: number[];
  baseWidth: number;
}

interface RawBundleEntry {
  routeIdx: number;
  stepIdx: number;
  dirSign: 1 | -1;
  id: string;
  baseWidth: number;
  prominence: "primary" | "background";
}

interface Poly2DSample {
  x: number;
  z: number;
  coreWidth: number;
  totalWidth: number;
}

function buildOffsetPolyline2D(
  nodePath: readonly number[],
  edgeAssignments: readonly EdgeLaneAssignment[],
  graph: CityRoadGraph,
): Poly2DSample[] {
  const m = edgeAssignments.length;
  if (m === 0 || nodePath.length < 2) return [];

  const out: Poly2DSample[] = [];
  const pushPt = (x: number, z: number, coreWidth: number, totalWidth: number) => {
    const prev = out[out.length - 1];
    if (prev && Math.hypot(x - prev.x, z - prev.z) < 0.08) return;
    out.push({ x, z, coreWidth, totalWidth });
  };

  const pushSubdivided = (
    ax: number,
    az: number,
    bx: number,
    bz: number,
    coreWidth: number,
    totalWidth: number,
    maxStep: number,
  ) => {
    const dist = Math.hypot(bx - ax, bz - az);
    if (dist < 0.08) return;
    const steps = Math.max(1, Math.ceil(dist / maxStep));
    for (let s = 1; s <= steps; s++) {
      const f = s / steps;
      pushPt(ax + (bx - ax) * f, az + (bz - az) * f, coreWidth, totalWidth);
    }
  };

  // Precompute edge directions and lengths
  const dirX = new Float64Array(m);
  const dirZ = new Float64Array(m);
  const edgeLen = new Float64Array(m);
  for (let k = 0; k < m; k++) {
    const nu = graph.roadNodes[nodePath[k]!]!;
    const nv = graph.roadNodes[nodePath[k + 1]!]!;
    const dx = nv.x - nu.x;
    const dz = nv.z - nu.z;
    const len = Math.hypot(dx, dz) || 1;
    dirX[k] = dx / len;
    dirZ[k] = dz / len;
    edgeLen[k] = len;
  }

  const firstNode = graph.roadNodes[nodePath[0]!]!;
  const firstEa = edgeAssignments[0]!;
  let curX = firstNode.x + firstEa.offsetX;
  let curZ = firstNode.z + firstEa.offsetZ;
  pushPt(curX, curZ, firstEa.coreWidth, firstEa.totalWidth);

  for (let k = 0; k < m - 1; k++) {
    const prevEa = edgeAssignments[k]!;
    const nextEa = edgeAssignments[k + 1]!;
    const vNode = graph.roadNodes[nodePath[k + 1]!]!;
    const trim = Math.min(3.4, edgeLen[k]! * 0.36, edgeLen[k + 1]! * 0.36);

    const enterX = vNode.x - dirX[k]! * trim + prevEa.offsetX;
    const enterZ = vNode.z - dirZ[k]! * trim + prevEa.offsetZ;
    const exitX = vNode.x + dirX[k + 1]! * trim + nextEa.offsetX;
    const exitZ = vNode.z + dirZ[k + 1]! * trim + nextEa.offsetZ;

    const maxStep = prevEa.isBridge ? 1.4 : 2.3;
    pushSubdivided(curX, curZ, enterX, enterZ, prevEa.coreWidth, prevEa.totalWidth, maxStep);

    // Smooth C1 cubic Bézier transition across junction (handles both 90° turns AND straight lane-count shifts!)
    const handle = trim * 0.65;
    const c1x = enterX + dirX[k]! * handle;
    const c1z = enterZ + dirZ[k]! * handle;
    const c2x = exitX - dirX[k + 1]! * handle;
    const c2z = exitZ - dirZ[k + 1]! * handle;
    const SUBDIVS = 5;
    for (let s = 1; s <= SUBDIVS; s++) {
      const t = s / SUBDIVS;
      const mt = 1 - t;
      const mt2 = mt * mt;
      const t2 = t * t;
      const bx = mt2 * mt * enterX + 3 * mt2 * t * c1x + 3 * mt * t2 * c2x + t2 * t * exitX;
      const bz = mt2 * mt * enterZ + 3 * mt2 * t * c1z + 3 * mt * t2 * c2z + t2 * t * exitZ;
      const sm = t * t * (3 - 2 * t);
      const cw = prevEa.coreWidth + (nextEa.coreWidth - prevEa.coreWidth) * sm;
      const tw = prevEa.totalWidth + (nextEa.totalWidth - prevEa.totalWidth) * sm;
      pushPt(bx, bz, cw, tw);
    }

    curX = exitX;
    curZ = exitZ;
  }

  const lastNode = graph.roadNodes[nodePath[m]!]!;
  const lastEa = edgeAssignments[m - 1]!;
  const endX = lastNode.x + lastEa.offsetX;
  const endZ = lastNode.z + lastEa.offsetZ;
  pushSubdivided(curX, curZ, endX, endZ, lastEa.coreWidth, lastEa.totalWidth, lastEa.isBridge ? 1.4 : 2.3);

  // Guarantee exact final endpoint
  const tail = out[out.length - 1];
  if (!tail || Math.hypot(endX - tail.x, endZ - tail.z) > 1e-4) {
    out.push({ x: endX, z: endZ, coreWidth: lastEa.coreWidth, totalWidth: lastEa.totalWidth });
  }

  return out;
}

function pointToSegDistSq2D(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-8) {
    const ex = px - ax;
    const ez = pz - az;
    return ex * ex + ez * ez;
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  const cx = ax + dx * t;
  const cz = az + dz * t;
  const ex = px - cx;
  const ez = pz - cz;
  return ex * ex + ez * ez;
}

function segmentsIntersectOrClose2D(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  dx: number,
  dz: number,
  minDistSq: number,
): boolean {
  // Fast AABB reject
  const pad = Math.sqrt(minDistSq);
  if (
    Math.max(ax, bx) + pad < Math.min(cx, dx) ||
    Math.max(cx, dx) + pad < Math.min(ax, bx) ||
    Math.max(az, bz) + pad < Math.min(cz, dz) ||
    Math.max(cz, dz) + pad < Math.min(az, bz)
  ) {
    return false;
  }

  // Exact proper/touching segment intersection check
  const orient = (px: number, pz: number, qx: number, qz: number, rx: number, rz: number) =>
    (qx - px) * (rz - pz) - (qz - pz) * (rx - px);
  const o1 = orient(ax, az, bx, bz, cx, cz);
  const o2 = orient(ax, az, bx, bz, dx, dz);
  const o3 = orient(cx, cz, dx, dz, ax, az);
  const o4 = orient(cx, cz, dx, dz, bx, bz);
  if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) {
    return true;
  }

  // Endpoint-to-segment minimum distance check (catches near-touching merges/crossings)
  return (
    pointToSegDistSq2D(ax, az, cx, cz, dx, dz) <= minDistSq ||
    pointToSegDistSq2D(bx, bz, cx, cz, dx, dz) <= minDistSq ||
    pointToSegDistSq2D(cx, cz, ax, az, bx, bz) <= minDistSq ||
    pointToSegDistSq2D(dx, dz, ax, az, bx, bz) <= minDistSq
  );
}

interface BBox2D {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

function computePolyBBox(pts: readonly Poly2DSample[]): BBox2D {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  return { minX, maxX, minZ, maxZ };
}

function polylinesConflict2D(
  aPts: readonly Poly2DSample[],
  aBox: BBox2D,
  aHalfW: number,
  bPts: readonly Poly2DSample[],
  bBox: BBox2D,
  bHalfW: number,
): boolean {
  const clearance = aHalfW + bHalfW + 0.35;
  if (
    aBox.maxX + clearance < bBox.minX ||
    bBox.maxX + clearance < aBox.minX ||
    aBox.maxZ + clearance < bBox.minZ ||
    bBox.maxZ + clearance < aBox.minZ
  ) {
    return false;
  }
  const minDistSq = clearance * clearance;
  // Subsample long smooth curves slightly when checking crossing to keep O(N^2) super fast
  const strideA = aPts.length > 48 ? 2 : 1;
  const strideB = bPts.length > 48 ? 2 : 1;
  for (let i = 0; i < aPts.length - 1; i += strideA) {
    const a0 = aPts[i]!;
    const a1 = aPts[Math.min(aPts.length - 1, i + strideA)]!;
    for (let j = 0; j < bPts.length - 1; j += strideB) {
      const b0 = bPts[j]!;
      const b1 = bPts[Math.min(bPts.length - 1, j + strideB)]!;
      if (segmentsIntersectOrClose2D(a0.x, a0.z, a1.x, a1.z, b0.x, b0.z, b1.x, b1.z, minDistSq)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Compute all road-hugging Trade Pipelines with:
 *  - Real unified road-graph routing (`findUnifiedRoadNodePath`)
 *  - Deterministic symmetric per-edge parallel lane bundling (same + opposite direction)
 *  - Smooth C1 Bézier junction/lane-change transitions
 *  - Conflict-graph greedy micro-layering (`y = roadElev + 0.14 + layerIndex * 0.032`)
 *  - Trimmed shafts + final-tangent-aligned broad destination arrowheads + origin anchor specs
 */
export function computeTradePipelines(
  graph: CityRoadGraph,
  inputs: readonly TradePipelineInput[],
  roadElevationAt: (x: number, z: number) => number,
): ComputedTradePipeline[] {
  if (inputs.length === 0) return [];

  const edgeMetaLookup = buildEdgeMetaLookup(graph);

  // 1. Resolve real road-graph node paths
  const rawRoutes: RawRoute[] = [];
  for (let i = 0; i < inputs.length; i++) {
    const inp = inputs[i]!;
    if (!inp.fromSeat || !inp.toSeat || inp.fromSeat === inp.toSeat) continue;
    const startRoadId = resolveSeatRoadNodeId(graph, inp.fromSeat);
    const goalRoadId = resolveSeatRoadNodeId(graph, inp.toSeat);
    if (startRoadId < 0 || goalRoadId < 0 || startRoadId === goalRoadId) continue;
    const nodePath = findUnifiedRoadNodePath(graph, startRoadId, goalRoadId);
    if (nodePath.length < 2) continue;
    const prominence = inp.prominence ?? "primary";
    const baseWidth = prominence === "background" ? 0.34 : computeBasePipelineWidth(inp.qty);
    rawRoutes.push({ input: inp, prominence, nodePath, baseWidth });
  }

  if (rawRoutes.length === 0) return [];

  // 2. Collect undirected road-edge bundles across all active routes
  const edgeBundles = new Map<string, RawBundleEntry[]>();
  const edgeMetas = new Map<string, EdgeMeta>();

  for (let rIdx = 0; rIdx < rawRoutes.length; rIdx++) {
    const route = rawRoutes[rIdx]!;
    const np = route.nodePath;
    for (let s = 0; s < np.length - 1; s++) {
      const u = np[s]!;
      const v = np[s + 1]!;
      const meta = getOrCreateEdgeMeta(edgeMetaLookup, graph, u, v);
      edgeMetas.set(meta.key, meta);
      const dirSign: 1 | -1 = u === meta.canonA ? 1 : -1;
      let list = edgeBundles.get(meta.key);
      if (!list) {
        list = [];
        edgeBundles.set(meta.key, list);
      }
      list.push({
        routeIdx: rIdx,
        stepIdx: s,
        dirSign,
        id: route.input.id,
        baseWidth: route.baseWidth,
        prominence: route.prominence,
      });
    }
  }

  // 3. Assign deterministic symmetric lateral lanes on every shared edge
  const routeEdgeAssignments: EdgeLaneAssignment[][] = rawRoutes.map((r) =>
    new Array<EdgeLaneAssignment>(r.nodePath.length - 1),
  );

  for (const [edgeKey, entries] of edgeBundles.entries()) {
    const meta = edgeMetas.get(edgeKey)!;
    const K = entries.length;
    const usableW = Math.max(2.1, meta.roadWidth * 0.92);

    // Separate opposite-direction flows onto opposite halves of the road (right-hand drive),
    // and sort consistently by corridor ID within each direction to eliminate braiding across consecutive edges!
    entries.sort((a, b) => {
      if (a.dirSign !== b.dirSign) return a.dirSign - b.dirSign; // -1 on -N side, +1 on +N side
      return a.dirSign === 1 ? a.id.localeCompare(b.id) : b.id.localeCompare(a.id);
    });

    const densityScale =
      K === 1 ? 1.0 : K === 2 ? 0.9 : K === 3 ? 0.76 : Math.max(0.46, 0.94 / Math.sqrt(K - 0.5));
    const rawBorder = PIPELINE_BORDER_WIDTH * (K >= 4 ? 0.82 : 1.0);
    const rawGap = K <= 1 ? 0 : K <= 3 ? 0.08 : 0.05;

    const rawCores = new Float64Array(K);
    const rawTotals = new Float64Array(K);
    let rawSpan = Math.max(0, K - 1) * rawGap;
    for (let j = 0; j < K; j++) {
      const e = entries[j]!;
      const borderW = e.prominence === "background" ? 0.05 : rawBorder;
      const cW = e.baseWidth * densityScale;
      const tW = cW + borderW * 2;
      rawCores[j] = cW;
      rawTotals[j] = tW;
      rawSpan += tW;
    }

    const fitScale = rawSpan > usableW ? usableW / rawSpan : 1.0;
    const effGap = rawGap * fitScale;
    const actualSpan = Math.min(usableW, rawSpan);

    let cursor = -actualSpan * 0.5;
    for (let j = 0; j < K; j++) {
      const e = entries[j]!;
      const coreW = rawCores[j]! * fitScale;
      const totalW = rawTotals[j]! * fitScale;
      const latOffset = K === 1 ? 0 : cursor + totalW * 0.5;
      cursor += totalW + effGap;

      const np = rawRoutes[e.routeIdx]!.nodePath;
      routeEdgeAssignments[e.routeIdx]![e.stepIdx] = {
        edgeKey,
        u: np[e.stepIdx]!,
        v: np[e.stepIdx + 1]!,
        roadWidth: meta.roadWidth,
        bundleSize: K,
        laneIndex: j,
        lateralOffset: latOffset,
        coreWidth: coreW,
        totalWidth: totalW,
        offsetX: meta.nx * latOffset,
        offsetZ: meta.nz * latOffset,
        isBridge: meta.isBridge,
      };
    }
  }

  // 4. Build smooth offset 2D polylines & conflict-graph vertical micro-layers
  const poly2Ds: Poly2DSample[][] = [];
  const bboxes: BBox2D[] = [];
  const nodeSets: Set<number>[] = [];
  const maxHalfWidths: number[] = [];

  for (let i = 0; i < rawRoutes.length; i++) {
    const r = rawRoutes[i]!;
    const pts = buildOffsetPolyline2D(r.nodePath, routeEdgeAssignments[i]!, graph);
    poly2Ds.push(pts);
    bboxes.push(computePolyBBox(pts));
    nodeSets.push(new Set<number>(r.nodePath));
    let maxW = r.baseWidth;
    for (const ea of routeEdgeAssignments[i]!) {
      if (ea.totalWidth > maxW) maxW = ea.totalWidth;
    }
    maxHalfWidths.push(maxW * 0.5);
  }

  // Color background routes first so primary pipelines always layer cleanly above muted context routes!
  const colorOrder = rawRoutes.map((_, i) => i);
  colorOrder.sort((a, b) => {
    const pa = rawRoutes[a]!.prominence === "background" ? 0 : 1;
    const pb = rawRoutes[b]!.prominence === "background" ? 0 : 1;
    if (pa !== pb) return pa - pb;
    // Higher volume gets lower (ground-hugging) base trunk layer; thinner crossing routes bridge cleanly over it!
    const qDiff = rawRoutes[b]!.input.qty - rawRoutes[a]!.input.qty;
    if (qDiff !== 0) return qDiff;
    return rawRoutes[a]!.input.id.localeCompare(rawRoutes[b]!.input.id);
  });

  const layers = new Int32Array(rawRoutes.length).fill(-1);
  for (let oi = 0; oi < colorOrder.length; oi++) {
    const i = colorOrder[oi]!;
    const used = new Set<number>();
    const setI = nodeSets[i]!;
    const ptsI = poly2Ds[i]!;
    const boxI = bboxes[i]!;
    const hwI = maxHalfWidths[i]!;

    for (let oj = 0; oj < oi; oj++) {
      const j = colorOrder[oj]!;
      const layerJ = layers[j]!;
      if (layerJ < 0 || used.has(layerJ)) continue;

      let conflicts = false;
      // Fast shared road node check (covers shared edges, junctions, merges, splits & shared endpoints)
      const setJ = nodeSets[j]!;
      for (const nid of setI) {
        if (setJ.has(nid)) {
          conflicts = true;
          break;
        }
      }
      if (!conflicts) {
        conflicts = polylinesConflict2D(ptsI, boxI, hwI, poly2Ds[j]!, bboxes[j]!, maxHalfWidths[j]!);
      }
      if (conflicts) {
        used.add(layerJ);
      }
    }

    let chosen = 0;
    while (used.has(chosen)) chosen++;
    layers[i] = chosen;
  }

  // Track destination-node arrivals to slightly pull back arrowhead tips when multiple routes converge on a plaza
  const destNodeCounts = new Map<number, number>();
  for (let i = 0; i < rawRoutes.length; i++) {
    if (rawRoutes[i]!.prominence === "background") continue;
    const np = rawRoutes[i]!.nodePath;
    const goalId = np[np.length - 1]!;
    destNodeCounts.set(goalId, (destNodeCounts.get(goalId) ?? 0) + 1);
  }

  // 5. Assemble final 3D elevated samples, trimmed shafts, arrowheads, origins & picking bounds
  const results: ComputedTradePipeline[] = [];
  const isOverOpenRiver = (x: number, z: number, roadY: number) => isInRiver(x, z, 0.8) && roadY < 0.45;

  for (let i = 0; i < rawRoutes.length; i++) {
    const r = rawRoutes[i]!;
    const pts = poly2Ds[i]!;
    if (pts.length < 2) continue;

    const layerIndex = layers[i]!;
    const yOffset = PIPELINE_BASE_Y_OFFSET + layerIndex * PIPELINE_LAYER_STEP;

    const samples: PipelineSample[] = [];
    let cumDist = 0;
    for (let s = 0; s < pts.length; s++) {
      const p = pts[s]!;
      const roadY = roadElevationAt(p.x, p.z);
      const y = roadY + yOffset;
      if (s > 0) {
        const prev = samples[s - 1]!;
        cumDist += Math.hypot(p.x - prev.x, y - prev.y, p.z - prev.z);
      }
      samples.push({
        x: p.x,
        y,
        roadY,
        z: p.z,
        coreWidth: p.coreWidth,
        totalWidth: p.totalWidth,
        cumDist,
        tx: 1,
        ty: 0,
        tz: 0,
        overWater: isOverOpenRiver(p.x, p.z, roadY),
      });
    }

    // Compute smooth unit 3D forward tangents
    for (let s = 0; s < samples.length; s++) {
      const prev = samples[Math.max(0, s - 1)]!;
      const next = samples[Math.min(samples.length - 1, s + 1)]!;
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      const dz = next.z - prev.z;
      const len = Math.hypot(dx, dy, dz) || 1;
      samples[s]!.tx = dx / len;
      samples[s]!.ty = dy / len;
      samples[s]!.tz = dz / len;
    }

    const totalLength = samples[samples.length - 1]!.cumDist;
    if (totalLength < 0.5) continue;

    const eas = routeEdgeAssignments[i]!;
    const lastEa = eas[eas.length - 1]!;
    const firstEa = eas[0]!;
    const goalId = r.nodePath[r.nodePath.length - 1]!;

    let arrowhead: PipelineArrowheadSpec | null = null;
    let origin: PipelineOriginSpec | null = null;
    let shaftSamples: PipelineSample[] = samples;

    if (r.prominence === "primary") {
      // Destination arrowhead aligned strictly to the final road edge tangent!
      const endCoreW = lastEa.coreWidth;
      const endTotalW = lastEa.totalWidth;
      const headWidth = Math.min(
        Math.max(endCoreW * 2.05, 1.32),
        Math.max(1.32, endTotalW * 2.15),
      );
      const headLength = Math.min(Math.max(endCoreW * 2.2, 1.65), totalLength * 0.36);

      // Pull tip back slightly by 0.45u when multiple routes converge on the same destination node
      // so opposing arrowheads point cleanly INTO the destination without tip-to-tip collision.
      const multiDest = (destNodeCounts.get(goalId) ?? 1) > 1;
      const tipSetback = multiDest ? Math.min(0.45, totalLength * 0.08) : 0;
      const tipDist = Math.max(headLength, totalLength - tipSetback);
      const neckDist = Math.max(0.25, tipDist - headLength * 0.72);

      const tipPt = samplePipelineAtDist(samples, tipDist);
      const neckPt = samplePipelineAtDist(samples, neckDist);

      // Final road edge tangent in 3D (follows the straight terminal approach cleanly)
      let fdx = tipPt.x - neckPt.x;
      let fdy = tipPt.y - neckPt.y;
      let fdz = tipPt.z - neckPt.z;
      let fLen = Math.hypot(fdx, fdy, fdz);
      if (fLen < 1e-4) {
        const lastSample = samples[samples.length - 1]!;
        fdx = lastSample.tx;
        fdy = lastSample.ty;
        fdz = lastSample.tz;
        fLen = 1;
      }
      const dirX = fdx / fLen;
      const dirY = fdy / fLen;
      const dirZ = fdz / fLen;

      arrowhead = {
        tipX: tipPt.x,
        tipY: tipPt.roadY + yOffset + PIPELINE_ARROWHEAD_LIFT,
        tipZ: tipPt.z,
        baseX: neckPt.x,
        baseY: neckPt.roadY + yOffset + PIPELINE_ARROWHEAD_LIFT,
        baseZ: neckPt.z,
        dirX,
        dirY,
        dirZ,
        width: headWidth,
        length: headLength,
        colorHex: r.input.colorHex,
        layerIndex,
        corridorId: r.input.id,
      };

      const startS = samples[0]!;
      origin = {
        x: startS.x,
        y: startS.roadY + yOffset + PIPELINE_ORIGIN_LIFT,
        z: startS.z,
        radius: Math.max(0.55, firstEa.coreWidth * 0.74 + 0.14),
        colorHex: r.input.colorHex,
        layerIndex,
        corridorId: r.input.id,
      };

      // Trim shaft samples cleanly at `neckDist` so shaft joins seamlessly into the arrowhead notch
      shaftSamples = trimSamplesAtDist(samples, neckDist);
    }

    // Build downsampled 3D picking centerline + bounding sphere + midpoint anchor
    const pickPts: { x: number; y: number; z: number }[] = [];
    const pickStride = Math.max(1, Math.floor(samples.length / 26));
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let s = 0; s < samples.length; s++) {
      const pt = samples[s]!;
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
      if (pt.z < minZ) minZ = pt.z;
      if (pt.z > maxZ) maxZ = pt.z;
      if (s === 0 || s === samples.length - 1 || s % pickStride === 0) {
        pickPts.push({ x: pt.x, y: pt.y, z: pt.z });
      }
    }
    const bcx = (minX + maxX) * 0.5;
    const bcy = (minY + maxY) * 0.5;
    const bcz = (minZ + maxZ) * 0.5;
    const hitRadius = Math.max(0.55, r.baseWidth * 0.72);
    const boundRadius =
      Math.hypot(maxX - bcx, maxY - bcy, maxZ - bcz) + Math.max(3.5, hitRadius * 3.0);
    const midPt = samplePipelineAtDist(samples, totalLength * 0.5);

    const volNorm = Math.min(1, Math.log10(1 + Math.max(0, r.input.qty)) / 4.3);
    const flowSpeed = r.prominence === "background" ? 0 : 4.2 + volNorm * 4.4;
    const chevronSpacing = Math.max(9.5, 14.5 - volNorm * 3.5);

    results.push({
      id: r.input.id,
      fromSeat: r.input.fromSeat,
      toSeat: r.input.toSeat,
      good: r.input.good,
      colorHex: r.input.colorHex,
      qty: r.input.qty,
      prominence: r.prominence,
      policyRefs: r.input.policyRefs ? r.input.policyRefs.slice() : undefined,
      policyOwnerSeat: r.input.policyOwnerSeat,
      toKind: r.input.toKind ?? classifyTradeDestination(r.input.toSeat),
      causeEids: r.input.causeEids ? r.input.causeEids.slice() : undefined,
      nodePath: r.nodePath,
      edgeAssignments: eas,
      layerIndex,
      yOffset,
      baseWidth: r.baseWidth,
      samples,
      shaftSamples,
      totalLength,
      arrowhead,
      origin,
      pickGeometry: {
        points: pickPts,
        worldAnchor: { x: midPt.x, y: midPt.y + 1.4, z: midPt.z },
        hitRadius,
        boundCenterX: bcx,
        boundCenterY: bcy,
        boundCenterZ: bcz,
        boundRadiusSq: boundRadius * boundRadius,
      },
      flowSpeed,
      chevronSpacing,
    });
  }

  return results;
}

export function samplePipelineAtDist(
  samples: readonly PipelineSample[],
  dist: number,
): PipelineSample {
  const n = samples.length;
  if (n === 0) {
    return {
      x: 0,
      y: 0,
      roadY: 0,
      z: 0,
      coreWidth: PIPELINE_MIN_WIDTH,
      totalWidth: PIPELINE_MIN_WIDTH + PIPELINE_BORDER_WIDTH * 2,
      cumDist: 0,
      tx: 1,
      ty: 0,
      tz: 0,
      overWater: false,
    };
  }
  if (n === 1 || dist <= 0) return samples[0]!;
  const last = samples[n - 1]!;
  if (dist >= last.cumDist) return last;

  let lo = 0;
  let hi = n - 2;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid + 1]!.cumDist < dist) lo = mid + 1;
    else hi = mid;
  }
  const a = samples[lo]!;
  const b = samples[lo + 1]!;
  const span = Math.max(1e-5, b.cumDist - a.cumDist);
  const f = Math.max(0, Math.min(1, (dist - a.cumDist) / span));

  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const dLen = Math.hypot(dx, dy, dz) || 1;
  return {
    x: a.x + dx * f,
    y: a.y + dy * f,
    roadY: a.roadY + (b.roadY - a.roadY) * f,
    z: a.z + dz * f,
    coreWidth: a.coreWidth + (b.coreWidth - a.coreWidth) * f,
    totalWidth: a.totalWidth + (b.totalWidth - a.totalWidth) * f,
    cumDist: dist,
    tx: dx / dLen,
    ty: dy / dLen,
    tz: dz / dLen,
    overWater: f < 0.5 ? a.overWater : b.overWater,
  };
}

function trimSamplesAtDist(samples: readonly PipelineSample[], maxDist: number): PipelineSample[] {
  if (samples.length < 2) return [...samples];
  const out: PipelineSample[] = [];
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]!;
    if (s.cumDist < maxDist - 0.05) {
      out.push(s);
    } else {
      break;
    }
  }
  const endSample = samplePipelineAtDist(samples, maxDist);
  if (out.length === 0) {
    out.push(samples[0]!);
  }
  const tail = out[out.length - 1]!;
  if (Math.hypot(endSample.x - tail.x, endSample.z - tail.z) > 0.04) {
    out.push(endSample);
  }
  return out;
}

// ---------------------------------------------------------------- GPU Ribbon, Arrowhead, Origin & Chevron Renderer

const _col = new Color();
const _hlWhite = new Color(0xffffff);
const _dimSlate = new Color(0x64748b);
const _ivoryTint = new Color(0xfffdf5);
const _pos = new Vector3();
const _quat = new Quaternion();
const _scale = new Vector3();
const _mat4 = new Matrix4();
const _basisMat = new Matrix4();
const _dir = new Vector3();
const _side = new Vector3();
const _norm = new Vector3();
const _xAxis = new Vector3(1, 0, 0);

function setSlopeAlignedBasisQuat(tx: number, ty: number, tz: number, outQuat: Quaternion): void {
  const len = Math.hypot(tx, ty, tz);
  if (len < 1e-6) {
    outQuat.identity();
    return;
  }
  _dir.set(tx / len, ty / len, tz / len);
  const sLen = Math.hypot(-_dir.z, _dir.x);
  if (sLen > 1e-5) {
    _side.set(-_dir.z / sLen, 0, _dir.x / sLen);
  } else {
    _side.set(0, 0, 1);
  }
  _norm.crossVectors(_side, _dir).normalize();
  if (_norm.y < 0) {
    _norm.negate();
    _side.negate();
  }
  _basisMat.makeBasis(_dir, _norm, _side);
  outQuat.setFromRotationMatrix(_basisMat);
}

/** Crisp bright chevron dart geometry pointing along `+X`, wings on `±Z`, normal `+Y`. */
function makePipelineChevronGeometry(): BufferGeometry {
  const g = new BufferGeometry();
  const verts = new Float32Array([
    0.72, 0.0, 0.0,
    -0.58, 0.0, -0.68,
    -0.16, 0.0, 0.0,
    0.72, 0.0, 0.0,
    -0.16, 0.0, 0.0,
    -0.58, 0.0, 0.68,
  ]);
  const norms = new Float32Array([
    0, 1, 0,
    0, 1, 0,
    0, 1, 0,
    0, 1, 0,
    0, 1, 0,
    0, 1, 0,
  ]);
  g.setAttribute("position", new BufferAttribute(verts, 3));
  g.setAttribute("normal", new BufferAttribute(norms, 3));
  return g;
}

interface RibbonVertexRange {
  corridorId: string;
  colorHex: number;
  prominence: "primary" | "background";
  startVert: number;
  vertCount: number;
}

interface MarkerVertexRange {
  corridorId: string;
  colorHex: number;
  /** Indices of fill (commodity-colored) vertices inside the merged marker geometry. */
  fillStart: number;
  fillCount: number;
  /** Full range `[allStart, allStart + allCount)` lifted when hovered. */
  allStart: number;
  allCount: number;
}

function createRibbonShaderMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uDuskBoost: { value: 0 },
      uMachineMode: { value: 0 },
      uDeclutter: { value: 0 },
      uOpacity: { value: 1 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute vec4 aMeta;
      attribute float aPulse;
      // aMeta.x = borderFrac, aMeta.y = totalLen, aMeta.z = hoverState (-1 dim, 0 normal, +1 hover), aMeta.w = flowSpeed
      // aPulse < 0 inactive; 0..1 one-shot traveling arc; 2..3 reduced-motion calm highlight fade
      varying vec2 vUv;
      varying vec3 vColor;
      varying vec4 vMeta;
      varying float vPulse;

      void main() {
        vUv = uv;
        vColor = aColor;
        vMeta = aMeta;
        vPulse = aPulse;
        vec3 pos = position;
        // Lift hovered or pulsing pipeline cleanly above all crossing layers!
        float pulseLift = aPulse >= 0.0 ? 0.14 : 0.0;
        pos.y += max(max(0.0, aMeta.z) * ${PIPELINE_HOVER_LIFT.toFixed(3)}, pulseLift);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uDuskBoost;
      uniform float uMachineMode;
      uniform float uDeclutter;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vColor;
      varying vec4 vMeta;
      varying float vPulse;

      void main() {
        float borderFrac = clamp(vMeta.x, 0.06, 0.28);
        float totalLen = max(0.5, vMeta.y);
        float hoverState = vMeta.z;
        float flowSpeed = vMeta.w;

        float across = vUv.y;
        float edgeDist = min(across, 1.0 - across);
        float aa = max(fwidth(across), 0.003);

        // Clean start cap dark casing border (u < 0.14 world units) and soft neck feather into arrowhead
        float startCap = smoothstep(0.07, 0.16, vUv.x);
        float endFeather = 1.0 - smoothstep(totalLen - 0.18, totalLen - 0.01, vUv.x) * 0.22;
        float sideCore = smoothstep(borderFrac - aa, borderFrac + aa, edgeDist);
        float coreMask = sideCore * startCap;

        // Cylindrical pipeline crown highlight + crisp engraved inner rail bevel
        float coreT = clamp((across - borderFrac) / max(0.02, 1.0 - 2.0 * borderFrac), 0.0, 1.0);
        float dome = pow(sin(coreT * 3.14159265), 1.45);
        float innerBevel = smoothstep(0.0, 0.08, coreT) * smoothstep(1.0, 0.92, coreT);
        vec3 baseCore = vColor * (0.86 + 0.18 * dome + 0.05 * uDuskBoost);
        // Cool machine-era tint when minds go quiet ("running on code alone")
        vec3 machineTint = mix(baseCore, vec3(0.36, 0.72, 0.82), 0.42);
        baseCore = mix(baseCore, machineTint, uMachineMode);
        vec3 coreCol = baseCore + vec3(0.11 * dome * dome * (0.85 + 0.35 * uDuskBoost)) * innerBevel;

        // Silky directional transit pulse along the pipe core (supplements crisp instanced chevrons)
        float hasFlow = step(0.01, flowSpeed);
        float pulsePhase = fract((vUv.x - uTime * flowSpeed * 0.58) / 8.0);
        float pulseBand = smoothstep(0.58, 0.82, pulsePhase) * (1.0 - smoothstep(0.82, 0.96, pulsePhase));
        float pulseAmp = hasFlow * (hoverState > 0.5 ? 0.22 : (hoverState < -0.5 ? 0.025 : (0.10 + 0.05 * uDuskBoost + 0.07 * uMachineMode)));
        coreCol += vec3(pulseBand * pulseAmp * (0.35 + 0.65 * dome)) * endFeather;

        // One-shot policy-firing arc (strictly non-looping, fades cleanly to zero)
        if (vPulse >= 0.0) {
          if (vPulse >= 2.0) {
            // Reduced-motion calm non-traveling highlight fade (t in 0..1)
            float rt = clamp(vPulse - 2.0, 0.0, 1.0);
            float calmEnv = sin(rt * 3.14159265);
            coreCol = mix(coreCol, vec3(0.99, 0.95, 0.82), calmEnv * 0.52);
          } else {
            // Eased traveling luminous head from origin -> destination
            float t = clamp(vPulse, 0.0, 1.0);
            float normPos = clamp(vUv.x / totalLen, 0.0, 1.0);
            float tail = smoothstep(t - 0.28, t, normPos);
            float head = 1.0 - smoothstep(t, t + 0.05, normPos);
            float fade = sin(t * 3.14159265);
            float wave = tail * head * fade;
            coreCol = mix(coreCol, vec3(1.0, 0.96, 0.82), wave * 0.85);
            coreCol += vec3(0.24, 0.22, 0.14) * wave * dome;
          }
        }

        // Crisp hairline center sheen for architectural transit legibility
        float railLine = smoothstep(0.06, 0.0, abs(coreT - 0.5));
        coreCol += vec3(railLine * (hoverState > 0.5 ? 0.12 : (0.04 + 0.04 * uMachineMode)));

        // Obsidian/ink outer border casing for unmistakable contrast on travertine, lapis & nocturnal roads
        vec3 borderCol = vec3(${OBSIDIAN_R.toFixed(3)}, ${OBSIDIAN_G.toFixed(3)}, ${OBSIDIAN_B.toFixed(3)});
        borderCol = mix(borderCol, vec3(0.045, 0.055, 0.085), uDuskBoost * 0.55);
        borderCol = mix(borderCol, vec3(0.09, 0.18, 0.24), uMachineMode * 0.55);
        if (hoverState > 0.5) {
          borderCol = mix(borderCol, vec3(0.99, 0.97, 0.91), 0.34);
          coreCol = mix(coreCol, vec3(1.0), 0.18);
        } else if (hoverState < -0.5) {
          borderCol = mix(borderCol, vec3(0.24, 0.28, 0.35), 0.48);
          coreCol = mix(coreCol, vec3(0.39, 0.45, 0.54), 0.58);
        } else if (uDeclutter > 0.01 && flowSpeed <= 0.01) {
          // Zoom-responsive overview declutter softens secondary/background routes cleanly at altitude
          float fadeAmt = uDeclutter * 0.42;
          borderCol = mix(borderCol, vec3(0.28, 0.30, 0.34), fadeAmt);
          coreCol = mix(coreCol, vec3(0.45, 0.47, 0.50), fadeAmt);
        }

        vec3 finalCol = mix(borderCol, coreCol, coreMask);
        if (uOpacity < 0.004) discard;
        gl_FragColor = vec4(finalCol, uOpacity);
      }
    `,
    side: DoubleSide,
    depthTest: true,
    depthWrite: true,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
}

function createMarkerShaderMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      uDuskBoost: { value: 0 },
      uMachineMode: { value: 0 },
      uOpacity: { value: 1 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aHover;
      varying vec3 vColor;
      varying float vHover;

      void main() {
        vColor = aColor;
        vHover = aHover;
        vec3 pos = position;
        pos.y += max(0.0, aHover) * ${PIPELINE_HOVER_LIFT.toFixed(3)};
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uDuskBoost;
      uniform float uMachineMode;
      uniform float uOpacity;
      varying vec3 vColor;
      varying float vHover;

      void main() {
        vec3 col = vColor * (1.0 + 0.08 * uDuskBoost);
        col = mix(col, mix(col, vec3(0.42, 0.78, 0.88), 0.36), uMachineMode);
        if (vHover > 0.5) {
          col = mix(col, vec3(1.0, 0.985, 0.94), 0.22);
        } else if (vHover < -0.5) {
          col = mix(col, vec3(0.39, 0.45, 0.54), 0.56);
        }
        if (uOpacity < 0.004) discard;
        gl_FragColor = vec4(col, uOpacity);
      }
    `,
    side: DoubleSide,
    depthTest: true,
    depthWrite: true,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

/**
 * Append a non-overlapping 2-zone bordered arrowhead (obsidian outer perimeter + vivid commodity fill)
 * strictly aligned to `(dirX, dirY, dirZ)` at `y = spec.tipY` (ZERO internal overlapping coplanar faces!).
 */
function appendArrowheadGeometry(
  spec: PipelineArrowheadSpec,
  positions: number[],
  colors: number[],
  hovers: number[],
  indices: number[],
): MarkerVertexRange {
  const allStart = positions.length / 3;
  const len = spec.length;
  const hw = spec.width * 0.5;
  const notch = len * 0.24; // subtle rear dart notch for crisp transit arrowhead silhouette
  const b = Math.min(0.15, hw * 0.24); // obsidian border thickness

  // Build right-handed slope-aligned basis: fwd = +dir, right = horizontal right, up = surface normal
  const fwdX = spec.dirX;
  const fwdY = spec.dirY;
  const fwdZ = spec.dirZ;
  const rLen = Math.hypot(-fwdZ, fwdX) || 1;
  const rightX = -fwdZ / rLen;
  const rightZ = fwdX / rLen;

  // Local 2D coords `(alongFromTip, across)` -> world 3D
  const toWorld = (along: number, across: number): [number, number, number] => [
    spec.tipX + fwdX * along + rightX * across,
    spec.tipY + fwdY * along,
    spec.tipZ + fwdZ * along + rightZ * across,
  ];

  // Outer perimeter (4 points: tip, left wing, rear notch, right wing)
  const o0 = toWorld(b * 1.15, 0);
  const o1 = toWorld(-len - b * 0.5, -(hw + b * 1.15));
  const o2 = toWorld(-(len - notch) - b * 0.5, 0);
  const o3 = toWorld(-len - b * 0.5, hw + b * 1.15);

  // Inner commodity-colored fill perimeter (inset cleanly inside outer border, sharing exact boundary -> ZERO Z-fighting!)
  const i0 = toWorld(-b * 0.55, 0);
  const i1 = toWorld(-(len - b * 0.55), -(hw - b * 0.42));
  const i2 = toWorld(-(len - notch) + b * 0.48, 0);
  const i3 = toWorld(-(len - b * 0.55), hw - b * 0.42);

  const pushVert = (p: [number, number, number], r: number, g: number, bl: number) => {
    positions.push(p[0], p[1], p[2]);
    colors.push(r, g, bl);
    hovers.push(0);
  };

  // 0..3 outer obsidian ring, 4..7 inner border-side seam (obsidian color -> razor-sharp hard edge!)
  pushVert(o0, OBSIDIAN_R, OBSIDIAN_G, OBSIDIAN_B);
  pushVert(o1, OBSIDIAN_R, OBSIDIAN_G, OBSIDIAN_B);
  pushVert(o2, OBSIDIAN_R, OBSIDIAN_G, OBSIDIAN_B);
  pushVert(o3, OBSIDIAN_R, OBSIDIAN_G, OBSIDIAN_B);
  pushVert(i0, OBSIDIAN_R, OBSIDIAN_G, OBSIDIAN_B);
  pushVert(i1, OBSIDIAN_R, OBSIDIAN_G, OBSIDIAN_B);
  pushVert(i2, OBSIDIAN_R, OBSIDIAN_G, OBSIDIAN_B);
  pushVert(i3, OBSIDIAN_R, OBSIDIAN_G, OBSIDIAN_B);

  // 4 border quads (8 triangles) connecting outer loop (0..3) to inner loop (4..7)
  for (let e = 0; e < 4; e++) {
    const en = (e + 1) % 4;
    const oe = allStart + e;
    const oen = allStart + en;
    const ie = allStart + 4 + e;
    const ien = allStart + 4 + en;
    indices.push(oe, oen, ien, oe, ien, ie);
  }

  // 8..11 inner commodity fill vertices (distinct vertices so color does NOT bleed across border edge!)
  const fillStart = positions.length / 3;
  _col.setHex(spec.colorHex);
  const cr = _col.r;
  const cg = _col.g;
  const cb = _col.b;
  pushVert(i0, cr, cg, cb);
  pushVert(i1, cr, cg, cb);
  pushVert(i2, cr, cg, cb);
  pushVert(i3, cr, cg, cb);

  // 2 inner fill triangles: (tip, leftWing, notch) + (tip, notch, rightWing)
  indices.push(fillStart, fillStart + 1, fillStart + 2);
  indices.push(fillStart, fillStart + 2, fillStart + 3);

  const allCount = positions.length / 3 - allStart;
  return {
    corridorId: spec.corridorId,
    colorHex: spec.colorHex,
    fillStart,
    fillCount: 4,
    allStart,
    allCount,
  };
}

/**
 * Append a crisp 3-zone concentric origin anchor node (outer obsidian ring, commodity ring, bright center pip)
 * with ZERO overlapping coplanar triangles!
 */
function appendOriginAnchorGeometry(
  spec: PipelineOriginSpec,
  positions: number[],
  colors: number[],
  hovers: number[],
  indices: number[],
): MarkerVertexRange {
  const allStart = positions.length / 3;
  const SEGMENTS = 16;
  const rOuter = spec.radius;
  const rMid = rOuter * 0.78;
  const rInner = rOuter * 0.38;

  const pushVert = (x: number, y: number, z: number, r: number, g: number, b: number) => {
    positions.push(x, y, z);
    colors.push(r, g, b);
    hovers.push(0);
  };

  const cos = new Float64Array(SEGMENTS);
  const sin = new Float64Array(SEGMENTS);
  for (let s = 0; s < SEGMENTS; s++) {
    const a = (s / SEGMENTS) * Math.PI * 2;
    cos[s] = Math.cos(a);
    sin[s] = Math.sin(a);
  }

  // Zone 1: Outer obsidian ring (rMid .. rOuter)
  const z1Start = positions.length / 3;
  for (let s = 0; s < SEGMENTS; s++) {
    pushVert(spec.x + cos[s]! * rOuter, spec.y, spec.z + sin[s]! * rOuter, OBSIDIAN_R, OBSIDIAN_G, OBSIDIAN_B);
    pushVert(spec.x + cos[s]! * rMid, spec.y, spec.z + sin[s]! * rMid, OBSIDIAN_R, OBSIDIAN_G, OBSIDIAN_B);
  }
  for (let s = 0; s < SEGMENTS; s++) {
    const sn = (s + 1) % SEGMENTS;
    const o0 = z1Start + s * 2;
    const i0 = o0 + 1;
    const o1 = z1Start + sn * 2;
    const i1 = o1 + 1;
    indices.push(o0, o1, i1, o0, i1, i0);
  }

  // Zone 2: Commodity-colored ring (rInner .. rMid)
  const fillStart = positions.length / 3;
  _col.setHex(spec.colorHex);
  const cr = _col.r;
  const cg = _col.g;
  const cb = _col.b;
  for (let s = 0; s < SEGMENTS; s++) {
    pushVert(spec.x + cos[s]! * rMid, spec.y, spec.z + sin[s]! * rMid, cr, cg, cb);
    pushVert(spec.x + cos[s]! * rInner, spec.y, spec.z + sin[s]! * rInner, cr, cg, cb);
  }
  const fillCount = SEGMENTS * 2;
  for (let s = 0; s < SEGMENTS; s++) {
    const sn = (s + 1) % SEGMENTS;
    const o0 = fillStart + s * 2;
    const i0 = o0 + 1;
    const o1 = fillStart + sn * 2;
    const i1 = o1 + 1;
    indices.push(o0, o1, i1, o0, i1, i0);
  }

  // Zone 3: Crisp bright ivory center pip (0 .. rInner)
  const centerIdx = positions.length / 3;
  pushVert(spec.x, spec.y, spec.z, 0.99, 0.98, 0.95);
  const pipRingStart = positions.length / 3;
  for (let s = 0; s < SEGMENTS; s++) {
    pushVert(spec.x + cos[s]! * rInner, spec.y, spec.z + sin[s]! * rInner, 0.99, 0.98, 0.95);
  }
  for (let s = 0; s < SEGMENTS; s++) {
    const sn = (s + 1) % SEGMENTS;
    indices.push(centerIdx, pipRingStart + s, pipRingStart + sn);
  }

  const allCount = positions.length / 3 - allStart;
  return {
    corridorId: spec.corridorId,
    colorHex: spec.colorHex,
    fillStart,
    fillCount,
    allStart,
    allCount,
  };
}

export interface PolicyFirePulseTarget {
  fromSeat: string;
  toSeat?: string;
  good?: string;
}

export interface PolicyFirePulseOptions {
  /** Pulse duration in milliseconds (default `2000`, or `400` when `reducedMotion: true`). */
  durationMs?: number;
  /** Calm non-traveling highlight fade instead of traveling arc. */
  reducedMotion?: boolean;
}

export interface TradePipelineFocusFilter {
  corridorId?: string | null;
  seat?: string | null;
}

export interface TradePipelineRenderer {
  group: Group;
  rebuild(
    graph: CityRoadGraph,
    inputs: readonly TradePipelineInput[],
    roadElevationAt: (x: number, z: number) => number,
  ): ComputedTradePipeline[];
  clear(): void;
  setHovered(corridorId: string | null): void;
  /** Focus priority filter: highlights matching corridor(s)/seat while gracefully dimming unrelated routes. */
  setFocusFilter(focus: TradePipelineFocusFilter | null): void;
  /** Zoom-responsive overview declutter: softens secondary/background clutter at high camera altitudes. */
  setOverviewDeclutter(cameraDistance: number): void;
  /** Optional dusk/nocturnal luminosity boost (`0` = daylight parchment, `1` = nocturnal dusk). */
  setDuskBoost?(amount: number): void;
  /** Optional corridor width multiplier (`1.0` interactive, `2.0` in `cinema_4k` so 4K corridors read boldly). */
  setWidthScale?(scale: number): void;
  /** Zero-rebuild uniform flow opacity (`0..1`) driven by StageFlowMask toggles. */
  setFlowOpacity?(opacity01: number): void;
  /** Trigger a one-shot non-looping luminous policy-firing arc along matching road-hugging ribbon(s). Returns count triggered. */
  triggerPolicyFirePulse(target: string | PolicyFirePulseTarget, opts?: PolicyFirePulseOptions): number;
  /** Toggle cool steady machine-era route glow after minds go quiet (Day 100+). */
  setMachineMode(active: boolean): void;
  /** Inspect count of currently active one-shot policy pulses (primarily for tests/telemetry). */
  getActivePulseCount?(): number;
  animate(dtSec: number, playing: boolean, speed: number): void;
  hasPipelines(): boolean;
  getCounts(): { segments: number; arrows: number };
  dispose(): void;
}

export function createTradePipelineRenderer(): TradePipelineRenderer {
  const group = new Group();
  group.name = "tradePipelines";

  const ribbonMat = createRibbonShaderMaterial();
  const ribbonGeo = new BufferGeometry();
  const ribbonMesh = new Mesh(ribbonGeo, ribbonMat);
  ribbonMesh.frustumCulled = false;
  ribbonMesh.renderOrder = 9;
  ribbonMesh.visible = false;
  group.add(ribbonMesh);

  const markerMat = createMarkerShaderMaterial();
  const markerGeo = new BufferGeometry();
  const markerMesh = new Mesh(markerGeo, markerMat);
  markerMesh.frustumCulled = false;
  markerMesh.renderOrder = 10;
  markerMesh.visible = false;
  group.add(markerMesh);

  const chevronGeo = makePipelineChevronGeometry();
  const chevronMat = new MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.95,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
    side: DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const chevronMesh = new InstancedMesh(chevronGeo, chevronMat, MAX_PIPELINE_CHEVRONS);
  chevronMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  chevronMesh.count = 0;
  chevronMesh.frustumCulled = false;
  chevronMesh.renderOrder = 12;
  chevronMesh.visible = false;
  group.add(chevronMesh);

  interface ActivePulse {
    elapsedMs: number;
    durationMs: number;
    reducedMotion: boolean;
  }

  let activePipelines: ComputedTradePipeline[] = [];
  let ribbonRanges: RibbonVertexRange[] = [];
  let markerRanges: MarkerVertexRange[] = [];
  const activePulses = new Map<string, ActivePulse>();
  let hoveredId: string | null = null;
  let focusFilter: TradePipelineFocusFilter | null = null;
  let overviewDeclutter = 0;
  let widthScale = 1.0;
  let clock = 0;
  let ribbonSegCount = 0;
  let arrowheadCount = 0;
  let pulseBufferDirty = false;

  function matchesFocusFilter(pipe: ComputedTradePipeline): boolean {
    if (!focusFilter) return true;
    if (focusFilter.corridorId) return pipe.id === focusFilter.corridorId;
    if (focusFilter.seat) {
      return (
        pipe.fromSeat === focusFilter.seat ||
        pipe.toSeat === focusFilter.seat ||
        pipe.policyOwnerSeat === focusFilter.seat
      );
    }
    return true;
  }

  function resolveVisualState(corridorId: string, pipeById: Map<string, ComputedTradePipeline>): number {
    const hasHover = hoveredId !== null;
    const hasFocus = Boolean(focusFilter && (focusFilter.corridorId || focusFilter.seat));
    if (hasHover) {
      if (corridorId === hoveredId) return 1;
      if (hasFocus) {
        const pipe = pipeById.get(corridorId);
        return pipe && matchesFocusFilter(pipe) ? 0 : -1;
      }
      return -1;
    }
    if (hasFocus) {
      const pipe = pipeById.get(corridorId);
      return pipe && matchesFocusFilter(pipe) ? 1 : -1;
    }
    return 0;
  }

  function syncPulseAttribute() {
    const attr = ribbonGeo.getAttribute("aPulse") as BufferAttribute | undefined;
    if (!attr || ribbonRanges.length === 0) return;
    const arr = attr.array as Float32Array;
    for (let r = 0; r < ribbonRanges.length; r++) {
      const rng = ribbonRanges[r]!;
      const p = activePulses.get(rng.corridorId);
      let val = -1;
      if (p) {
        const rawT = Math.max(0, Math.min(1, p.elapsedMs / Math.max(1, p.durationMs)));
        val = p.reducedMotion ? 2 + rawT : rawT;
      }
      const start = rng.startVert;
      const end = start + rng.vertCount;
      for (let v = start; v < end; v++) {
        arr[v] = val;
      }
    }
    attr.needsUpdate = true;
    pulseBufferDirty = false;
  }

  function syncChevrons() {
    if (activePipelines.length === 0) {
      chevronMesh.count = 0;
      chevronMesh.visible = false;
      return;
    }

    const hasHover = hoveredId !== null;
    let outIdx = 0;

    for (let i = 0; i < activePipelines.length && outIdx < MAX_PIPELINE_CHEVRONS; i++) {
      const pipe = activePipelines[i]!;
      if (pipe.prominence === "background" || !pipe.arrowhead) continue;

      const shaftLen = pipe.shaftSamples.length > 0
        ? pipe.shaftSamples[pipe.shaftSamples.length - 1]!.cumDist
        : 0;
      const startPad = (pipe.origin?.radius ?? 0.7) + 1.0;
      const endPad = 1.1;
      const usableSpan = shaftLen - startPad - endPad;
      if (usableSpan < 2.2) continue;

      const isHovered = hasHover && pipe.id === hoveredId;
      const isDimmed = hasHover && !isHovered;

      // High-contrast bright ivory chevron lightly tinted with the commodity color
      _col.setHex(pipe.colorHex).lerp(_ivoryTint, isHovered ? 0.88 : 0.78);
      if (isDimmed) _col.lerp(_dimSlate, 0.58);

      const spacing = pipe.chevronSpacing;
      const effSpeed = isHovered ? pipe.flowSpeed * 1.25 : pipe.flowSpeed;
      const phase = (clock * effSpeed) % spacing;
      const startDist = usableSpan < spacing
        ? startPad + ((clock * effSpeed) % usableSpan)
        : startPad + phase;
      const hoverLift = isHovered ? PIPELINE_HOVER_LIFT : 0;
      const scaleMult = isHovered ? 1.18 : isDimmed ? 0.84 : 1.0;

      for (let d = startDist; d < shaftLen - endPad && outIdx < MAX_PIPELINE_CHEVRONS; d += spacing) {
        const s = samplePipelineAtDist(pipe.shaftSamples, d);
        if (s.overWater) continue;

        const chevScale = Math.max(0.32, s.coreWidth * 0.56) * scaleMult * Math.sqrt(widthScale);
        _pos.set(s.x, s.y + PIPELINE_CHEVRON_LIFT + hoverLift, s.z);
        setSlopeAlignedBasisQuat(s.tx, s.ty, s.tz, _quat);
        _scale.set(chevScale, 1, chevScale);
        _mat4.compose(_pos, _quat, _scale);
        chevronMesh.setMatrixAt(outIdx, _mat4);
        chevronMesh.setColorAt(outIdx, _col);
        outIdx++;
      }
    }

    chevronMesh.count = outIdx;
    chevronMesh.visible = outIdx > 0;
    chevronMesh.instanceMatrix.needsUpdate = true;
    if (chevronMesh.instanceColor) chevronMesh.instanceColor.needsUpdate = true;
  }

  function applyHoverAttributes() {
    const pipeById = new Map<string, ComputedTradePipeline>();
    for (let i = 0; i < activePipelines.length; i++) {
      const p = activePipelines[i]!;
      pipeById.set(p.id, p);
    }

    // 1. Update ribbon vertex hover/focus flags in-place (< 0.08ms, zero geometry rebuild!)
    const rMetaAttr = ribbonGeo.getAttribute("aMeta") as BufferAttribute | undefined;
    if (rMetaAttr && ribbonRanges.length > 0) {
      const arr = rMetaAttr.array as Float32Array;
      for (let r = 0; r < ribbonRanges.length; r++) {
        const rng = ribbonRanges[r]!;
        const state = resolveVisualState(rng.corridorId, pipeById);
        for (let v = 0; v < rng.vertCount; v++) {
          arr[(rng.startVert + v) * 4 + 2] = state;
        }
      }
      rMetaAttr.needsUpdate = true;
    }

    // 2. Update arrowhead + origin anchor hover/focus flags in-place
    const mHoverAttr = markerGeo.getAttribute("aHover") as BufferAttribute | undefined;
    if (mHoverAttr && markerRanges.length > 0) {
      const arr = mHoverAttr.array as Float32Array;
      for (let m = 0; m < markerRanges.length; m++) {
        const rng = markerRanges[m]!;
        const state = resolveVisualState(rng.corridorId, pipeById);
        for (let v = 0; v < rng.allCount; v++) {
          arr[rng.allStart + v] = state;
        }
      }
      mHoverAttr.needsUpdate = true;
    }

    // 3. Re-sync chevrons to reflect hover lift, focus priority, speed boost & dimming
    syncChevrons();
  }

  function clear() {
    activePipelines = [];
    ribbonRanges = [];
    markerRanges = [];
    activePulses.clear();
    pulseBufferDirty = false;
    ribbonSegCount = 0;
    arrowheadCount = 0;
    ribbonGeo.setIndex(null);
    ribbonGeo.deleteAttribute("position");
    ribbonGeo.deleteAttribute("uv");
    ribbonGeo.deleteAttribute("aColor");
    ribbonGeo.deleteAttribute("aMeta");
    ribbonGeo.deleteAttribute("aPulse");
    ribbonMesh.visible = false;

    markerGeo.setIndex(null);
    markerGeo.deleteAttribute("position");
    markerGeo.deleteAttribute("aColor");
    markerGeo.deleteAttribute("aHover");
    markerMesh.visible = false;

    chevronMesh.count = 0;
    chevronMesh.visible = false;
  }

  function rebuild(
    graph: CityRoadGraph,
    inputs: readonly TradePipelineInput[],
    roadElevationAt: (x: number, z: number) => number,
  ): ComputedTradePipeline[] {
    const computed = computeTradePipelines(graph, inputs, roadElevationAt);
    activePipelines = computed;
    ribbonRanges = [];
    markerRanges = [];
    ribbonSegCount = 0;
    arrowheadCount = 0;

    if (computed.length === 0) {
      clear();
      return computed;
    }

    // Build continuous merged ribbon strip geometry
    const rPos: number[] = [];
    const rUv: number[] = [];
    const rCol: number[] = [];
    const rMeta: number[] = [];
    const rIdx: number[] = [];

    // Build merged arrowheads + origin anchor dots geometry
    const mPos: number[] = [];
    const mCol: number[] = [];
    const mHover: number[] = [];
    const mIdx: number[] = [];

    for (let i = 0; i < computed.length; i++) {
      const pipe = computed[i]!;
      const pts = pipe.shaftSamples;
      if (pts.length >= 2) {
        const startVert = rPos.length / 3;
        _col.setHex(pipe.colorHex);
        const cr = _col.r;
        const cg = _col.g;
        const cb = _col.b;
        const shaftTotalLen = pts[pts.length - 1]!.cumDist;

        for (let s = 0; s < pts.length; s++) {
          const cur = pts[s]!;
          const prev = pts[Math.max(0, s - 1)]!;
          const next = pts[Math.min(pts.length - 1, s + 1)]!;

          // Compute clean mitered horizontal right normal with spike clamping (`<= 1.45`)
          let d1x = cur.x - prev.x;
          let d1z = cur.z - prev.z;
          const l1 = Math.hypot(d1x, d1z);
          if (l1 > 1e-5) { d1x /= l1; d1z /= l1; }

          let d2x = next.x - cur.x;
          let d2z = next.z - cur.z;
          const l2 = Math.hypot(d2x, d2z);
          if (l2 > 1e-5) { d2x /= l2; d2z /= l2; }

          let rx: number;
          let rz: number;
          let miterScale = 1.0;

          if (l1 <= 1e-5 && l2 <= 1e-5) {
            rx = 0;
            rz = 1;
          } else if (l1 <= 1e-5) {
            rx = -d2z;
            rz = d2x;
          } else if (l2 <= 1e-5) {
            rx = -d1z;
            rz = d1x;
          } else {
            const n1x = -d1z;
            const n1z = d1x;
            const n2x = -d2z;
            const n2z = d2x;
            let mx = n1x + n2x;
            let mz = n1z + n2z;
            const mLen = Math.hypot(mx, mz);
            if (mLen < 1e-4) {
              rx = n2x;
              rz = n2z;
            } else {
              mx /= mLen;
              mz /= mLen;
              rx = mx;
              rz = mz;
              const denom = mx * n2x + mz * n2z;
              miterScale = Math.min(1.45, 1 / Math.max(0.55, denom));
            }
          }

          const halfW = cur.totalWidth * 0.5 * miterScale * widthScale;
          const borderFrac = Math.max(
            0.07,
            Math.min(0.26, (cur.totalWidth - cur.coreWidth) * 0.5 / Math.max(0.1, cur.totalWidth)),
          );

          // Left vertex (`v = 0`)
          rPos.push(cur.x - rx * halfW, cur.y, cur.z - rz * halfW);
          rUv.push(cur.cumDist, 0);
          rCol.push(cr, cg, cb);
          rMeta.push(borderFrac, shaftTotalLen, 0, pipe.flowSpeed);

          // Right vertex (`v = 1`)
          rPos.push(cur.x + rx * halfW, cur.y, cur.z + rz * halfW);
          rUv.push(cur.cumDist, 1);
          rCol.push(cr, cg, cb);
          rMeta.push(borderFrac, shaftTotalLen, 0, pipe.flowSpeed);

          if (s > 0) {
            const base = startVert + (s - 1) * 2;
            rIdx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
            ribbonSegCount++;
          }
        }

        ribbonRanges.push({
          corridorId: pipe.id,
          colorHex: pipe.colorHex,
          prominence: pipe.prominence,
          startVert,
          vertCount: pts.length * 2,
        });
      }

      if (pipe.arrowhead) {
        const arrowScaled =
          widthScale !== 1.0
            ? {
                ...pipe.arrowhead,
                width: pipe.arrowhead.width * Math.sqrt(widthScale),
                length: pipe.arrowhead.length * Math.sqrt(widthScale),
              }
            : pipe.arrowhead;
        markerRanges.push(appendArrowheadGeometry(arrowScaled, mPos, mCol, mHover, mIdx));
        arrowheadCount++;
      }
      if (pipe.origin) {
        const originScaled =
          widthScale !== 1.0
            ? { ...pipe.origin, radius: pipe.origin.radius * Math.sqrt(widthScale) }
            : pipe.origin;
        markerRanges.push(appendOriginAnchorGeometry(originScaled, mPos, mCol, mHover, mIdx));
      }
    }

    if (rPos.length > 0 && rIdx.length > 0) {
      const vertCount = rPos.length / 3;
      const pulseArr = new Float32Array(vertCount);
      pulseArr.fill(-1);
      ribbonGeo.setAttribute("position", new BufferAttribute(new Float32Array(rPos), 3));
      ribbonGeo.setAttribute("uv", new BufferAttribute(new Float32Array(rUv), 2));
      ribbonGeo.setAttribute("aColor", new BufferAttribute(new Float32Array(rCol), 3));
      const metaAttr = new BufferAttribute(new Float32Array(rMeta), 4);
      metaAttr.setUsage(DynamicDrawUsage);
      ribbonGeo.setAttribute("aMeta", metaAttr);
      const pulseAttr = new BufferAttribute(pulseArr, 1);
      pulseAttr.setUsage(DynamicDrawUsage);
      ribbonGeo.setAttribute("aPulse", pulseAttr);
      ribbonGeo.setIndex(rIdx);
      ribbonGeo.computeBoundingSphere();
      ribbonMesh.visible = true;
      pulseBufferDirty = true;
    } else {
      ribbonMesh.visible = false;
    }

    if (mPos.length > 0 && mIdx.length > 0) {
      markerGeo.setAttribute("position", new BufferAttribute(new Float32Array(mPos), 3));
      markerGeo.setAttribute("aColor", new BufferAttribute(new Float32Array(mCol), 3));
      const hoverAttr = new BufferAttribute(new Float32Array(mHover), 1);
      hoverAttr.setUsage(DynamicDrawUsage);
      markerGeo.setAttribute("aHover", hoverAttr);
      markerGeo.setIndex(mIdx);
      markerGeo.computeBoundingSphere();
      markerMesh.visible = true;
    } else {
      markerMesh.visible = false;
    }

    // Re-apply active hover if hovered corridor still exists
    if (hoveredId !== null && !computed.some((p) => p.id === hoveredId)) {
      hoveredId = null;
    }
    applyHoverAttributes();

    return computed;
  }

  function setHovered(corridorId: string | null) {
    if (hoveredId === corridorId) return;
    hoveredId = corridorId;
    applyHoverAttributes();
  }

  function setFocusFilter(focus: TradePipelineFocusFilter | null) {
    focusFilter = focus && (focus.corridorId || focus.seat) ? { ...focus } : null;
    applyHoverAttributes();
  }

  function setOverviewDeclutter(cameraDistance: number) {
    const d = Number.isFinite(cameraDistance) ? cameraDistance : 0;
    const t = Math.max(0, Math.min(1, (d - 140) / 220));
    overviewDeclutter = t;
    if (ribbonMat.uniforms["uDeclutter"]) {
      ribbonMat.uniforms["uDeclutter"].value = overviewDeclutter;
    }
  }

  function setDuskBoost(amount: number) {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(amount) ? amount : 0));
    if (ribbonMat.uniforms["uDuskBoost"]) {
      ribbonMat.uniforms["uDuskBoost"].value = clamped;
    }
    if (markerMat.uniforms["uDuskBoost"]) {
      markerMat.uniforms["uDuskBoost"].value = clamped;
    }
  }

  function setWidthScale(scale: number) {
    const next = Number.isFinite(scale) ? Math.max(0.5, Math.min(3.0, scale)) : 1.0;
    widthScale = next;
  }

  function setFlowOpacity(opacity01: number) {
    const clamped = Number.isFinite(opacity01) ? Math.max(0, Math.min(1, opacity01)) : 0;
    if (ribbonMat.uniforms["uOpacity"]) {
      ribbonMat.uniforms["uOpacity"].value = clamped;
    }
    if (markerMat.uniforms["uOpacity"]) {
      markerMat.uniforms["uOpacity"].value = clamped;
    }
    const isTranslucent = clamped < 0.995;
    ribbonMat.transparent = isTranslucent;
    ribbonMat.depthWrite = !isTranslucent;
    markerMat.transparent = isTranslucent;
    markerMat.depthWrite = !isTranslucent;
    chevronMat.opacity = 0.95 * clamped;
    group.visible = clamped > 0.004;
  }

  function setMachineMode(active: boolean) {
    const val = active ? 1 : 0;
    if (ribbonMat.uniforms["uMachineMode"]) {
      ribbonMat.uniforms["uMachineMode"].value = val;
    }
    if (markerMat.uniforms["uMachineMode"]) {
      markerMat.uniforms["uMachineMode"].value = val;
    }
  }

  function triggerPolicyFirePulse(
    target: string | PolicyFirePulseTarget,
    opts?: PolicyFirePulseOptions,
  ): number {
    if (activePipelines.length === 0) return 0;
    const reducedMotion = Boolean(opts?.reducedMotion);
    const durationMs = Math.max(
      120,
      Number.isFinite(opts?.durationMs) ? (opts!.durationMs as number) : reducedMotion ? 400 : 2000,
    );
    let matched = 0;
    for (let i = 0; i < activePipelines.length; i++) {
      const p = activePipelines[i]!;
      let isMatch = false;
      if (typeof target === "string") {
        isMatch = p.id === target;
      } else {
        isMatch =
          p.fromSeat === target.fromSeat &&
          (target.toSeat === undefined || p.toSeat === target.toSeat) &&
          (target.good === undefined || p.good === target.good);
      }
      if (!isMatch) continue;
      const existing = activePulses.get(p.id);
      if (existing) {
        existing.elapsedMs = 0;
        existing.durationMs = durationMs;
        existing.reducedMotion = reducedMotion;
      } else {
        activePulses.set(p.id, { elapsedMs: 0, durationMs, reducedMotion });
      }
      matched++;
    }
    if (matched > 0) {
      syncPulseAttribute();
    }
    return matched;
  }

  function getActivePulseCount(): number {
    return activePulses.size;
  }

  function animate(dtSec: number, playing: boolean, speed: number) {
    if (activePipelines.length === 0) return;
    const rate = playing ? Math.min(1.6, 0.9 + speed * 0.2) : 0.75;
    clock += dtSec * rate;
    ribbonMat.uniforms["uTime"]!.value = clock;

    if (activePulses.size > 0) {
      const dtMs = Math.max(0, dtSec * 1000);
      for (const [id, pulse] of activePulses) {
        pulse.elapsedMs += dtMs;
        if (pulse.elapsedMs >= pulse.durationMs) {
          activePulses.delete(id);
        }
      }
      syncPulseAttribute();
    } else if (pulseBufferDirty) {
      syncPulseAttribute();
    }

    syncChevrons();
  }

  function hasPipelines(): boolean {
    return activePipelines.length > 0;
  }

  function getCounts(): { segments: number; arrows: number } {
    return {
      segments: ribbonSegCount,
      arrows: arrowheadCount + chevronMesh.count,
    };
  }

  function dispose() {
    clear();
    ribbonGeo.dispose();
    ribbonMat.dispose();
    markerGeo.dispose();
    markerMat.dispose();
    chevronGeo.dispose();
    chevronMat.dispose();
  }

  void _hlWhite;
  void _xAxis;

  return {
    group,
    rebuild,
    clear,
    setHovered,
    setFocusFilter,
    setOverviewDeclutter,
    setDuskBoost,
    setWidthScale,
    setFlowOpacity,
    triggerPolicyFirePulse,
    setMachineMode,
    getActivePulseCount,
    animate,
    hasPipelines,
    getCounts,
    dispose,
  };
}

/* -------------------------------------------------------------------------- */
/*  Single-Source-of-Truth Signal Channel Grammar (3D, 2D Network, HUD)       */
/* -------------------------------------------------------------------------- */

export type SignalChannelId = "direct" | "market" | "order" | "trader" | "self";

export type SignalCadenceKind = "stepped" | "dotted" | "crown" | "double-wave" | "spire";

export type SignalPacketKind = "chevron" | "square" | "crown-ring" | "double-chevron" | "collar-ring";

export type SignalEndpointMarkerKind =
  | "diamond-ring"
  | "square-ping"
  | "concentric-ring"
  | "berth-marker"
  | "obelisk-spire";

export interface SignalChannelSpec {
  id: SignalChannelId;
  label: string;
  shortLabel: string;
  description: string;
  /** Primary color for 3D geometry (hex number). */
  colorHex: number;
  /** Primary color for 2D NetworkCanvas & HUD legends (CSS hex). */
  colorCss: string;
  /** Optional secondary accent for sub-kinds (e.g. library `import` within `direct`). */
  accentHex?: number;
  accentCss?: string;
  /** Altitude envelope in 3D world units. */
  baseY: number;
  minApex: number;
  maxApex: number;
  /** Structural line cadence differentiating channels without relying on color alone. */
  cadence: SignalCadenceKind;
  /** Animated traveling packet / beacon silhouette. */
  packetKind: SignalPacketKind;
  /** Endpoint anchor geometry in 3D. */
  endpointMarker: SignalEndpointMarkerKind;
  /** Matching SVG `stroke-dasharray` signature for 2D NetworkCanvas & legend swatches. */
  strokeDasharray: string;
  /** Compact glyph icon for dense tables/chips. */
  icon: string;
  /** Crisp 16x16 SVG path (`d`) for Legend & Custom Filter controls. */
  iconPath: string;
  /** Raw `SignalEdgeKind` values mapped onto this channel. */
  edgeKinds: readonly (SignalEdgeKind | "self")[];
  /** Default bundling priority in overview mode. */
  priority: number;
  /** Default per-channel cap in overview mode. */
  overviewCap: number;
  /** Deterministic animation speed multiplier (grayscale-separable cadence). */
  packetSpeed: number;
  /** Optional dwell pause in seconds per packet cycle (e.g. market radar ping). */
  dwellSec?: number;
  /** Legend swatch signature matching 3D geometry (e.g. "solid+▶", "dotted+■"). */
  swatchLabel: string;
  /** Compact glyph rendered beside legend swatch line. */
  swatchGlyph: string;
}

/** Accent color for library `import` edges grouped inside the `direct` channel. */
export const SIGNAL_IMPORT_COLOR_HEX = 0x0a5a54;
export const SIGNAL_IMPORT_COLOR_CSS = "#0a5a54";

/** Unmistakable red failure color for broken signal edges (matches Sprint 5 §3.4/§4.2 ink palette). */
export const SIGNAL_BROKEN_COLOR_HEX = 0xa63128;
export const SIGNAL_BROKEN_COLOR_CSS = "#a63128";
export const SIGNAL_BROKEN_DASHARRAY = "5 4 2 4";

export const SIGNAL_CHANNEL_SPECS: readonly SignalChannelSpec[] = [
  {
    id: "direct",
    label: "Direct Signals & Imports",
    shortLabel: "Direct",
    description: "Solid blue line for cross-agent signals and library imports",
    colorHex: 0x1a45c2,
    colorCss: "#1a45c2",
    accentHex: SIGNAL_IMPORT_COLOR_HEX,
    accentCss: SIGNAL_IMPORT_COLOR_CSS,
    baseY: 3.4,
    minApex: 19.0,
    maxApex: 34.0,
    cadence: "stepped",
    packetKind: "chevron",
    endpointMarker: "diamond-ring",
    strokeDasharray: "none",
    icon: "◆",
    iconPath: "M8 1.8L14.2 8 8 14.2 1.8 8 8 1.8z",
    edgeKinds: ["signal", "import"],
    priority: 90,
    overviewCap: 12,
    packetSpeed: 1.0,
    swatchLabel: "solid + ▶",
    swatchGlyph: "▶",
  },
  {
    id: "order",
    label: "Citadel Order Sensing",
    shortLabel: "Orders",
    description: "Regal amber-gold twin-rail long-dash-dot crown-arc converging on Citadel with concentric ring beacons",
    colorHex: 0x8a4900,
    colorCss: "#8a4900",
    baseY: 2.9,
    minApex: 15.5,
    maxApex: 27.0,
    cadence: "crown",
    packetKind: "crown-ring",
    endpointMarker: "concentric-ring",
    strokeDasharray: "10 3 2 3",
    icon: "◎",
    iconPath: "M8 2a6 6 0 100 12A6 6 0 008 2zm0 3a3 3 0 110 6 3 3 0 010-6z",
    edgeKinds: ["order"],
    priority: 65,
    overviewCap: 10,
    packetSpeed: 0.35,
    swatchLabel: "dash-dot — · — + ○",
    swatchGlyph: "○",
  },
  {
    id: "market",
    label: "Market & Request Reads",
    shortLabel: "Market",
    description: "Mid-altitude dotted radar-arc with dwelling square ping packets and expanding ping markers",
    colorHex: 0x1b2133,
    colorCss: "#1b2133",
    baseY: 2.2,
    minApex: 11.5,
    maxApex: 21.0,
    cadence: "dotted",
    packetKind: "square",
    endpointMarker: "square-ping",
    strokeDasharray: "1.6 4.4",
    icon: "▣",
    iconPath: "M3 3h10v10H3V3zm2.6 2.6v4.8h4.8V5.6H5.6z",
    edgeKinds: ["market"],
    priority: 45,
    overviewCap: 10,
    packetSpeed: 0.6,
    dwellSec: 0.25,
    swatchLabel: "round dots + ■",
    swatchGlyph: "■",
  },
  {
    id: "trader",
    label: "Harbor Trader Sensing",
    shortLabel: "Trader",
    description: "Waterfront dashed skim arc toward Harbor berth bollard with paired chevron pulses",
    colorHex: 0x0a5a54,
    colorCss: "#0a5a54",
    baseY: 1.8,
    minApex: 8.5,
    maxApex: 16.0,
    cadence: "double-wave",
    packetKind: "double-chevron",
    endpointMarker: "berth-marker",
    strokeDasharray: "6 3.5",
    icon: "»",
    iconPath: "M2.5 4.2L6.8 8l-4.3 3.8M8.2 4.2L12.5 8l-4.3 3.8",
    edgeKinds: ["trader"],
    priority: 55,
    overviewCap: 8,
    packetSpeed: 0.8,
    swatchLabel: "dashed + ››",
    swatchGlyph: "››",
  },
  {
    id: "self",
    label: "Self-Signal HQ Beacons",
    shortLabel: "HQ Self",
    description: "Architectural vertical obelisk spire with crowned diamond apex and rising collar ring",
    colorHex: 0x4a566e,
    colorCss: "#4a566e",
    baseY: 0,
    minApex: 6.2,
    maxApex: 13.5,
    cadence: "spire",
    packetKind: "collar-ring",
    endpointMarker: "obelisk-spire",
    strokeDasharray: "2 2",
    icon: "▲",
    iconPath: "M8 1.5l3.2 4.2L8 14.5 4.8 5.7 8 1.5z",
    edgeKinds: ["self"],
    priority: 80,
    overviewCap: 140,
    packetSpeed: 0.5,
    swatchLabel: "vertical bar+◆",
    swatchGlyph: "◆",
  },
] as const;

export const SIGNAL_CHANNEL_SPEC_BY_ID: Readonly<Record<SignalChannelId, SignalChannelSpec>> = {
  direct: SIGNAL_CHANNEL_SPECS[0]!,
  order: SIGNAL_CHANNEL_SPECS[1]!,
  market: SIGNAL_CHANNEL_SPECS[2]!,
  trader: SIGNAL_CHANNEL_SPECS[3]!,
  self: SIGNAL_CHANNEL_SPECS[4]!,
};

/** Map any raw `SignalEdgeKind` (or `"self"`, `"castle"`, `"harbor"` aliases) to its canonical `SignalChannelId`. */
export function resolveSignalChannelId(kind: string | undefined): SignalChannelId {
  if (kind === "market") return "market";
  if (kind === "order" || kind === "castle") return "order";
  if (kind === "trader" || kind === "harbor") return "trader";
  if (kind === "self") return "self";
  return "direct";
}

/** Resolve the exact 3D hex color for a signal edge/beacon, honoring `import` accent & `broken` override. */
export function resolveSignalChannelColor(kind: string | undefined, broken = false): number {
  if (broken) return SIGNAL_BROKEN_COLOR_HEX;
  if (kind === "import") return SIGNAL_IMPORT_COLOR_HEX;
  return SIGNAL_CHANNEL_SPEC_BY_ID[resolveSignalChannelId(kind)].colorHex;
}

/** Resolve the exact CSS hex color for a signal edge/beacon, honoring `import` accent & `broken` override. */
export function resolveSignalChannelCss(kind: string | undefined, broken = false): string {
  if (broken) return SIGNAL_BROKEN_COLOR_CSS;
  if (kind === "import") return SIGNAL_IMPORT_COLOR_CSS;
  return SIGNAL_CHANNEL_SPEC_BY_ID[resolveSignalChannelId(kind)].colorCss;
}

export type SignalFilterMode = "all" | "direct" | "market" | SignalChannelId;

export type SignalChannelFilterMap = Partial<Record<SignalChannelId, boolean>>;

/**
 * Pure filter predicate supporting:
 *  - 2-arg form: `matchesSignalChannelFilter(kind, signalChannelsMapOrSet)`
 *  - 3-arg form: `matchesSignalChannelFilter(kind, signalFilter, customChannels?)`
 *  - Legacy `signalFilter` modes: `"all"`, `"direct"` (`signal` + `import`), `"market"` (`market` + `order` + `trader`)
 *  - Individual channel IDs: `"direct"`, `"market"`, `"order"`, `"trader"`, `"self"`
 */
export function matchesSignalChannelFilter(
  kind: string | undefined,
  signalFilterOrChannels: SignalFilterMode | SignalChannelFilterMap | ReadonlySet<SignalChannelId> | undefined = "all",
  customChannels?: SignalChannelFilterMap | ReadonlySet<SignalChannelId> | null,
): boolean {
  const channelId = resolveSignalChannelId(kind);

  const isMapOrSet =
    signalFilterOrChannels !== undefined &&
    signalFilterOrChannels !== null &&
    typeof signalFilterOrChannels === "object";

  const activeCustom = isMapOrSet ? signalFilterOrChannels : customChannels;
  const activeMode: SignalFilterMode = isMapOrSet ? "all" : (signalFilterOrChannels ?? "all");

  if (activeCustom) {
    if (typeof (activeCustom as ReadonlySet<SignalChannelId>).has === "function") {
      return (activeCustom as ReadonlySet<SignalChannelId>).has(channelId);
    }
    const explicit = (activeCustom as SignalChannelFilterMap)[channelId];
    if (explicit !== undefined) return Boolean(explicit);
  }

  if (activeMode === "all") return true;
  if (activeMode === "direct") return channelId === "direct";
  if (activeMode === "market") {
    return channelId === "market" || channelId === "order" || channelId === "trader";
  }
  return channelId === activeMode;
}

/* -------------------------------------------------------------------------- */
/*  Sprint 3 Honest Trade / Castle / Harbor Split & ConfirmedEffect Joins     */
/* -------------------------------------------------------------------------- */

/**
 * Strictly classify a trade trip destination (`"agent" | "castle" | "harbor"`).
 * Harbor sales MUST NEVER be classified as Castle deliveries!
 */
export function classifyTradeDestination(
  toSeat: string,
  toKind?: "agent" | "castle" | "harbor",
): "agent" | "castle" | "harbor" {
  const normSeat = toSeat.trim().toLowerCase();
  if (normSeat === "harbor" || toKind === "harbor") return "harbor";
  if (normSeat === "castle" || toKind === "castle") return "castle";
  return "agent";
}

/**
 * Evaluate whether a trade trip is visible under the 6-bit `StageFlowConfig`.
 *   - Agent-to-Agent Trade (`StageFlowFlag.AGENT_TRADE = 4`): peer seat transfers ONLY
 *   - Castle Deliveries (`StageFlowFlag.CASTLE_DELIVERIES = 8`): Castle deliveries ONLY (NEVER Harbor!)
 *   - Harbor Sales (`flows.harborSales`): independent toggle strictly for Harbor transactions!
 */
export function matchesStageTradeFlow(
  trip: Pick<CartTrip, "toSeat" | "toKind">,
  flows: StageFlowConfig,
): boolean {
  const dest = classifyTradeDestination(trip.toSeat, trip.toKind);
  if (dest === "castle") {
    return (flows.mask & StageFlowFlag.CASTLE_DELIVERIES) !== 0;
  }
  if (dest === "harbor") {
    return Boolean(flows.harborSales);
  }
  return (flows.mask & StageFlowFlag.AGENT_TRADE) !== 0;
}

/**
 * Collect all verified `ConfirmedEffect` records from a policy's `PolicyCircuit.evidence`.
 * NEVER infers execution from `policy.firedToday > 0` or `act.executedToday`.
 */
export function collectConfirmedPolicyEffects(policy: PolicyRecord): ConfirmedEffect[] {
  const evidence = policy.circuit?.evidence;
  if (!Array.isArray(evidence) || evidence.length === 0) return [];
  const out: ConfirmedEffect[] = [];
  for (let i = 0; i < evidence.length; i++) {
    const ev = evidence[i]!;
    if (!ev || !Array.isArray(ev.effects)) continue;
    for (let j = 0; j < ev.effects.length; j++) {
      const eff = ev.effects[j];
      if (eff) out.push(eff);
    }
  }
  return out;
}

export interface ConfirmedPolicyTripsResult {
  confirmedTrips: CartTrip[];
  confirmedCauseEids: Set<string>;
  confirmedLegIds: Set<string>;
}

/**
 * Join a policy's `ConfirmedEffect`s (`cause_eid` / `legId`) strictly against `CartTrip.legs`
 * (`CartLedgerLeg.causeEid` / `eventId`) — NEVER lighting unrelated Harbor sales or aggregate coincidence!
 *
 * Acceptance Scene C (`openeridu-ziggurat-metro-01` D68):
 *   Selecting S04's wine policy (`e469` -> `e470` 4 wine S04->S08) returns ONLY `e470`
 *   and excludes independent 35-wine Harbor sale `e471`.
 */
export function collectConfirmedPolicyEffectTrips(
  policy: PolicyRecord,
  carts: readonly CartTrip[],
): ConfirmedPolicyTripsResult {
  const confirmedCauseEids = new Set<string>();
  const confirmedLegIds = new Set<string>();
  const evidence = policy.circuit?.evidence;

  if (Array.isArray(evidence)) {
    for (let i = 0; i < evidence.length; i++) {
      const ev = evidence[i]!;
      if (!ev) continue;
      if (ev.eventId) confirmedCauseEids.add(ev.eventId);
      if (Array.isArray(ev.effects)) {
        for (let j = 0; j < ev.effects.length; j++) {
          const eff = ev.effects[j]!;
          if (eff.causeEid) confirmedCauseEids.add(eff.causeEid);
          if (eff.legId) confirmedLegIds.add(eff.legId);
        }
      }
    }
  }

  if (confirmedCauseEids.size === 0 && confirmedLegIds.size === 0) {
    return { confirmedTrips: [], confirmedCauseEids, confirmedLegIds };
  }

  const confirmedTrips: CartTrip[] = [];
  for (let i = 0; i < carts.length; i++) {
    const trip = carts[i]!;
    if (Array.isArray(trip.legs) && trip.legs.length > 0) {
      const matchedLegs = trip.legs.filter(
        (leg) =>
          (leg.causeEid !== undefined && confirmedCauseEids.has(leg.causeEid)) ||
          (leg.eventId !== undefined && confirmedLegIds.has(leg.eventId)),
      );
      if (matchedLegs.length === 0) continue;
      const confirmedQty = matchedLegs.reduce((sum, l) => sum + Math.max(0, l.qty), 0);
      if (confirmedQty <= 0) continue;
      confirmedTrips.push({
        ...trip,
        qty: confirmedQty,
        by: "policy",
        eventCount: matchedLegs.length,
        legs: matchedLegs,
      });
    } else if (Array.isArray(trip.policyRefs) && trip.policyRefs.length > 0) {
      // Legacy fallback strictly requires an explicit matching `eventId` (NEVER seat/good coincidence!)
      const matchedRefs = trip.policyRefs.filter(
        (ref) =>
          ref.eventId !== undefined &&
          (confirmedCauseEids.has(ref.eventId) || confirmedLegIds.has(ref.eventId)),
      );
      if (matchedRefs.length === 0) continue;
      const confirmedQty = matchedRefs.reduce((sum, r) => sum + Math.max(0, r.qty), 0);
      if (confirmedQty <= 0) continue;
      confirmedTrips.push({
        ...trip,
        qty: confirmedQty,
        by: "policy",
        policyRefs: matchedRefs,
      });
    }
  }

  return { confirmedTrips, confirmedCauseEids, confirmedLegIds };
}

