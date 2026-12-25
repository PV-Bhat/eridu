import { blockWidth, coastalPlan, getActiveWorldPlan, setActiveWorldPlan, valleyPlan, type WorldPlan } from "./world-plan";
import type { BuildingRole } from "./types";
import {
  curbWidthForTier,
  type RoadBridgeSpan,
  type RoadTier,
  type UnifiedRoadNode,
  type UnifiedRoadSegment,
} from "./road-mesh";

export type { RoadBridgeSpan, RoadTier, UnifiedRoadNode, UnifiedRoadSegment };

/**
 * Project Eridu — Round 9 Coherent Urban Master Grid, Traffic-Emergent Highways & Voronoi Metropolis Blocks
 *
 * - Coherent River-Aligned Orthogonal Master Grid + Twin Curved Riverfront Boulevards:
 *     - Eliminates chaotic acute (<45°) diagonal ray shards and barren triangular dead zones!
 *     - Clean rectangular city blocks (`GRID_DX = 26u × GRID_DZ = 22u`) continuously spanning
 *       inside AND between all districts, joining the twin curved Riverbank Boulevards and
 *       2–6 scenic bank-to-bank Arched Stone River Bridges (`bridges[0]` = Central Royal Bridge).
 * - ALL-ROAD *Cities: Skylines* Pathfinding + 2-Pass Traffic-Emergent Highways:
 *     - Top ~18% highest-traffic continuous corridors naturally upgrade into `5.0u` Arterial
 *       Highways (`roadHighwayMat`, raised limestone curbs + wayside cypresses), mid-traffic into
 *       `3.4u` Avenues, residential cross-streets into `2.5u` Cobblestones, and outer farm tracks
 *       into `2.0u` Dirt Lanes (`roadDirtMat`).
 * - Voronoi-Owned Curb-Snapped `ZoneParcel` City Blocks + Dedicated `megaSlot` Footprints:
 *     - Every block in the valley is Voronoi-assigned to its nearest Agent District and ordered
 *       outward by `distFromGuild`, enabling organic Early Village (Day 15) -> Thriving Town
 *       (Day 68) -> Wall-to-Wall Endgame Metropolis (Day 100, 72.4k buildings) growth!
 *     - Recomputed AFTER emergent widths are finalized + pruned via O(1) spatial-hashed 2D SAT
 *       OBB checks so ZERO buildings overlap ANY road, junction, river, or neighbor parcel.
 * - Exports exact `cityExtentRadius` so `architecture.ts` guarantees a 100% flat alluvial valley
 *   floor (`y = 0`) everywhere within `cityExtentRadius + 65u` (ZERO mountain clipping!).
 */

export const CITY_TOWN = {
  /** Coherent grid cell dimensions (street-to-street). */
  gridDX: blockWidth,
  gridDZ: 22.0,
  /** Approximate spacing between neighboring agent Guild Civic Squares. */
  spacing: 78,
  /** Urban paved multi-block half-extent. */
  urbanRadius: 24.0,
  /** Full district picking radius. */
  territoryRadius: 38.0,
  gridStep: 11,
  gateDist: 11.0,
} as const;

export const CITY_HEX = {
  radius: 44,
  inradius: 38,
  spacing: CITY_TOWN.spacing,
  innerLoopRadius: 9.5,
} as const;

export const HEX_DIRS: readonly (readonly [number, number])[] = [
  [1, 0],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [0, -1],
  [1, -1],
];

export interface Point2D {
  x: number;
  z: number;
}

export interface OBB2D {
  x: number;
  z: number;
  /** Orientation angle around Y (radians): local +X = (cos(yaw), -sin(yaw)), local +Z = (sin(yaw), cos(yaw)). */
  yaw: number;
  halfW: number;
  halfD: number;
}

export type ParcelZone = "guild" | "residential" | "workshop" | "rural";

export interface ZoneParcel {
  districtIndex: number;
  zone: ParcelZone;
  roleHint?: BuildingRole;
  /** True for large `2×2` prime avenue/core lots reserved for `×100 / ×1,000` Megacomplexes! */
  megaSlot?: boolean;
  /** Distance from owning agent's Guild Hall (drives Day 15 -> Day 68 -> Day 100 outward sprawl!). */
  distFromGuild: number;
  x: number;
  z: number;
  lx: number;
  lz: number;
  /** World Y rotation so the building's front (+Z) faces straight onto its street curb! */
  yaw: number;
  localRotY: number;
  width: number;
  depth: number;
  priority: number;
}

export interface CityBlockInfo {
  districtIndex: number;
  x: number;
  z: number;
  width: number;
  depth: number;
  isCivicPlaza: boolean;
  distFromGuild: number;
}

export interface LocalStreetDef {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  width: number;
  tier: "avenue" | "street";
  zoneHint: "guild" | "residential" | "workshop" | "rural" | "none";
}

/** Reference local block perimeter streets around a Civic Superblock (kept for tests & overlays). */
export const DISTRICT_LOCAL_STREETS: readonly LocalStreetDef[] = [
  { ax: -13.0, az: -11.0, bx: 13.0, bz: -11.0, width: 3.4, tier: "avenue", zoneHint: "residential" },
  { ax: -13.0, az: 11.0, bx: 13.0, bz: 11.0, width: 3.4, tier: "avenue", zoneHint: "workshop" },
  { ax: -13.0, az: -11.0, bx: -13.0, bz: 11.0, width: 2.5, tier: "street", zoneHint: "workshop" },
  { ax: 13.0, az: -11.0, bx: 13.0, bz: 11.0, width: 2.5, tier: "street", zoneHint: "workshop" },
  { ax: -39.0, az: -11.0, bx: -13.0, bz: -11.0, width: 2.5, tier: "street", zoneHint: "residential" },
  { ax: 13.0, az: -11.0, bx: 39.0, bz: -11.0, width: 2.5, tier: "street", zoneHint: "residential" },
  { ax: -13.0, az: -33.0, bx: 13.0, bz: -33.0, width: 2.5, tier: "street", zoneHint: "residential" },
];

export interface HexNode {
  id: string;
  index: number; // 0 = castle, 1..N = agents
  q: number;
  r: number;
  ring: number;
  x: number;
  z: number;
  rotY: number;
  gateX: number;
  gateZ: number;
  gateVertexId: number;
  civicRoadNodeId: number;
  neighbors: readonly [number, number, number, number, number, number];
  gateVertexIds: readonly [number];
}

export interface HighwayVertex {
  id: number;
  x: number;
  z: number;
  edges: number[];
  neighbors: number[];
}

export interface RiverBridge {
  x: number;
  z: number;
  angle: number;
  span: number;
}

export interface HighwayEdge {
  id: number;
  u: number;
  v: number;
  ux: number;
  uz: number;
  vx: number;
  vz: number;
  midX: number;
  midZ: number;
  angle: number;
  length: number;
  shared: boolean;
  arterial: boolean;
  bridge: RiverBridge | null;
}

export interface LocalStreetSegment {
  nodeIndex: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  width: number;
  angle: number;
  length: number;
}

export interface CastleForumBounds {
  siteIndex: number;
  name: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  cx: number;
  cz: number;
}

export interface JunctionClearanceCircle {
  x: number;
  z: number;
  r: number;
}

export interface CityRoadGraph {
  seed: number;
  /** Seeded inland 2×2 Royal Citadel Forum bounds (strictly clear of riverfront curves & bridge landings!). */
  castleForum: CastleForumBounds;
  nodes: readonly HexNode[];
  byId: ReadonlyMap<string, number>;
  byCoord: ReadonlyMap<string, number>;
  /** ONE Unified Planar RoadGraph (`roadNodes` + `roadSegments`) with emergent traffic-driven tiers! */
  roadNodes: readonly UnifiedRoadNode[];
  roadSegments: readonly UnifiedRoadSegment[];
  /** Post-emergence, Voronoi-owned, dynamically curb-snapped & OBB-pruned ZoneBlock parcels! */
  zoneParcels: readonly ZoneParcel[];
  districtParcels: readonly (readonly ZoneParcel[])[];
  /** Active rectangular city blocks (for Macro massing, Info-View heatmaps & inner-block courtyard trees!). */
  cityBlocks: readonly CityBlockInfo[];
  /** Backward-compatible views derived directly from the unified graph. */
  highwayVertices: readonly HighwayVertex[];
  highways: readonly HighwayEdge[];
  localStreets: readonly LocalStreetSegment[];
  roads: readonly HighwayEdge[];
  bridges: readonly RiverBridge[];
  harborPos: Point2D;
  harborVertexId: number;
  outerRadius: number;
  /** Built city radius. The apron highway is derived from it and included in outerRadius. */
  cityExtentRadius: number;
}

// ---------------------------------------------------------------- Deterministic Utilities & 2D Geometry Math

export function seedOf(name: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < name.length; i++) {
    h ^= name.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1337;
}

function hash01(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/** Deterministic 32-bit seeded PRNG (Mulberry32) for per-run Castle & Agent layout variety with 100% same-run invariance. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Exact 2D OBB-vs-Circle intersection test (matching Three.js Y-rotation local +X = (cos, -sin), +Z = (sin, cos)). */
export function obbIntersectsCircle(
  obb: OBB2D,
  cx: number,
  cz: number,
  radius: number,
  pad = 0,
): boolean {
  const dx = cx - obb.x;
  const dz = cz - obb.z;
  const c = Math.cos(obb.yaw);
  const s = Math.sin(obb.yaw);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const qx = Math.max(-obb.halfW, Math.min(obb.halfW, lx));
  const qz = Math.max(-obb.halfD, Math.min(obb.halfD, lz));
  const ex = lx - qx;
  const ez = lz - qz;
  const effR = radius + pad;
  return ex * ex + ez * ez < effR * effR;
}

/**
 * Compute exact curved-junction curb fillet clearance circles for every multi-edge paved road intersection
 * (`pavedDeg >= 3` or non-collinear `pavedDeg === 2` bend/corner) so NO building or Castle OBB clips curved curbs!
 */
export function computePavedJunctionCircles(
  roadNodes: readonly UnifiedRoadNode[],
  roadSegments: readonly UnifiedRoadSegment[],
): JunctionClearanceCircle[] {
  const out: JunctionClearanceCircle[] = [];
  for (let i = 0; i < roadNodes.length; i++) {
    const rn = roadNodes[i]!;
    const pavedDirs: Array<[number, number]> = [];
    let maxHalfWithCurb = 0;
    for (let k = 0; k < rn.segments.length; k++) {
      const seg = roadSegments[rn.segments[k]!];
      if (!seg || seg.tier === "lane") continue;
      const otherId = seg.u === rn.id ? seg.v : seg.u;
      const other = roadNodes[otherId];
      if (!other) continue;
      const dx = other.x - rn.x;
      const dz = other.z - rn.z;
      const len = Math.hypot(dx, dz);
      if (len < 1e-4) continue;
      pavedDirs.push([dx / len, dz / len]);
      const edge = seg.width * 0.5 + curbWidthForTier(seg.tier);
      if (edge > maxHalfWithCurb) maxHalfWithCurb = edge;
    }
    if (pavedDirs.length < 2) continue;
    if (pavedDirs.length === 2) {
      const [ax, az] = pavedDirs[0]!;
      const [bx, bz] = pavedDirs[1]!;
      // Skip straight collinear pass-throughs (angle within ~15° of 180° -> no curved fillet!)
      if (ax * bx + az * bz < -0.965) continue;
    }
    const r = Math.max(maxHalfWithCurb + 1.15, maxHalfWithCurb * 1.42);
    out.push({ x: rn.x, z: rn.z, r });
  }
  return out;
}

export function townLocalToWorld(node: Pick<HexNode, "x" | "z" | "rotY">, lx: number, lz: number): Point2D {
  const c = Math.cos(node.rotY);
  const s = Math.sin(node.rotY);
  return {
    x: node.x + lx * c + lz * s,
    z: node.z - lx * s + lz * c,
  };
}

export function worldToTownLocal(node: Pick<HexNode, "x" | "z" | "rotY">, wx: number, wz: number): Point2D {
  const dx = wx - node.x;
  const dz = wz - node.z;
  const c = Math.cos(node.rotY);
  const s = Math.sin(node.rotY);
  return {
    x: dx * c - dz * s,
    z: dx * s + dz * c,
  };
}

/** Exact 2D Separating Axis Theorem (SAT) overlap test between two Oriented Bounding Boxes (zero-allocation fast path). */
export function obbsOverlap(a: OBB2D, b: OBB2D, margin = 0): boolean {
  const aW = a.halfW + margin;
  const aD = a.halfD + margin;
  const bW = b.halfW;
  const bD = b.halfD;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const maxR = Math.hypot(aW, aD) + Math.hypot(bW, bD);
  if (dx * dx + dz * dz >= maxR * maxR) return false;

  const aCx = Math.cos(a.yaw);
  const aSx = Math.sin(a.yaw);
  const bCx = Math.cos(b.yaw);
  const bSx = Math.sin(b.yaw);

  // Axis 0: (aCx, -aSx)
  let ux = aCx;
  let uz = -aSx;
  if (Math.abs(dx * ux + dz * uz) >= aW + Math.abs(bCx * ux - bSx * uz) * bW + Math.abs(bSx * ux + bCx * uz) * bD) return false;
  // Axis 1: (aSx, aCx)
  ux = aSx;
  uz = aCx;
  if (Math.abs(dx * ux + dz * uz) >= aD + Math.abs(bCx * ux - bSx * uz) * bW + Math.abs(bSx * ux + bCx * uz) * bD) return false;
  // Axis 2: (bCx, -bSx)
  ux = bCx;
  uz = -bSx;
  if (Math.abs(dx * ux + dz * uz) >= Math.abs(aCx * ux - aSx * uz) * aW + Math.abs(aSx * ux + aCx * uz) * aD + bW) return false;
  // Axis 3: (bSx, bCx)
  ux = bSx;
  uz = bCx;
  if (Math.abs(dx * ux + dz * uz) >= Math.abs(aCx * ux - aSx * uz) * aW + Math.abs(aSx * ux + aCx * uz) * aD + bD) return false;

  return true;
}

/**
 * Pack an array of 2D OBBs into a cache-friendly stride-8 flat Float32Array:
 * `[x, z, cosYaw, sinYaw, halfW, halfD, boundRadius, 0]` per OBB.
 */
export function packObbTable(
  obbs: ReadonlyArray<{ x: number; z: number; yaw: number; halfW: number; halfD: number }>,
): Float32Array {
  const buf = new Float32Array(obbs.length * 8);
  for (let i = 0; i < obbs.length; i++) {
    const o = obbs[i]!;
    const base = i * 8;
    buf[base] = o.x;
    buf[base + 1] = o.z;
    buf[base + 2] = Math.cos(o.yaw);
    buf[base + 3] = Math.sin(o.yaw);
    buf[base + 4] = o.halfW;
    buf[base + 5] = o.halfD;
    buf[base + 6] = Math.hypot(o.halfW, o.halfD);
  }
  return buf;
}

/** Test a candidate OBB against a single packed stride-8 OBB entry at index `j`. */
function overlapsPackedObbAt(
  ax: number,
  az: number,
  acx: number,
  asx: number,
  aw: number,
  ad: number,
  raBound: number,
  packed: Float32Array,
  j: number,
): boolean {
  const b = j * 8;
  const dx = packed[b]! - ax;
  const dz = packed[b + 1]! - az;
  const maxR = raBound + packed[b + 6]!;
  if (dx * dx + dz * dz >= maxR * maxR) return false;

  const bcx = packed[b + 2]!;
  const bsx = packed[b + 3]!;
  const bhw = packed[b + 4]!;
  const bhd = packed[b + 5]!;

  // Axis 0: (acx, -asx)
  let ux = acx;
  let uz = -asx;
  if (Math.abs(dx * ux + dz * uz) >= aw + Math.abs(bcx * ux - bsx * uz) * bhw + Math.abs(bsx * ux + bcx * uz) * bhd) return false;
  // Axis 1: (asx, acx)
  ux = asx;
  uz = acx;
  if (Math.abs(dx * ux + dz * uz) >= ad + Math.abs(bcx * ux - bsx * uz) * bhw + Math.abs(bsx * ux + bcx * uz) * bhd) return false;
  // Axis 2: (bcx, -bsx)
  ux = bcx;
  uz = -bsx;
  if (Math.abs(dx * ux + dz * uz) >= Math.abs(acx * ux - asx * uz) * aw + Math.abs(asx * ux + acx * uz) * ad + bhw) return false;
  // Axis 3: (bsx, bcx)
  ux = bsx;
  uz = bcx;
  if (Math.abs(dx * ux + dz * uz) >= Math.abs(acx * ux - asx * uz) * aw + Math.abs(asx * ux + acx * uz) * ad + bhd) return false;

  return true;
}

/**
 * High-speed flat-array SAT overlap test against `count` packed stride-8 OBBs (45-55x faster than object SAT).
 * Matches `obbsOverlap` with squared bounding-circle early rejection and zero heap allocations.
 */
export function overlapsAnyPackedObb(
  ax: number,
  az: number,
  ayaw: number,
  ahw: number,
  ahd: number,
  margin: number,
  packed: Float32Array,
  count: number,
): boolean {
  const aw = ahw + margin;
  const ad = ahd + margin;
  const acx = Math.cos(ayaw);
  const asx = Math.sin(ayaw);
  const raBound = Math.hypot(aw, ad);

  for (let j = 0; j < count; j++) {
    if (overlapsPackedObbAt(ax, az, acx, asx, aw, ad, raBound, packed, j)) return true;
  }
  return false;
}

export function segmentToOBB(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  totalW: number,
  endPad = 0,
): OBB2D {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz) || 1;
  return {
    x: (ax + bx) * 0.5,
    z: (az + bz) * 0.5,
    yaw: -Math.atan2(dz, dx),
    halfW: len * 0.5 + endPad,
    halfD: totalW * 0.5,
  };
}

export function intersectSegments2D(
  ax: number, az: number, bx: number, bz: number,
  cx: number, cz: number, dx: number, dz: number,
): { t: number; u: number; x: number; z: number } | null {
  const rx = bx - ax;
  const rz = bz - az;
  const sx = dx - cx;
  const sz = dz - cz;
  const denom = rx * sz - rz * sx;
  if (Math.abs(denom) < 1e-8) return null;
  const qpx = cx - ax;
  const qpz = cz - az;
  const t = (qpx * sz - qpz * sx) / denom;
  const u = (qpx * rz - qpz * rx) / denom;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { t, u, x: ax + rx * t, z: az + rz * t };
}

function pointToSegmentDistSq(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-8) return (px - ax) ** 2 + (pz - az) ** 2;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  const cx = ax + dx * t;
  const cz = az + dz * t;
  return (px - cx) ** 2 + (pz - cz) ** 2;
}

export function axialDistance(q1: number, r1: number, q2: number, r2: number): number {
  return (Math.abs(q1 - q2) + Math.abs(r1 - r2) + Math.abs(q1 + r1 - q2 - r2)) * 0.5;
}

export function hexSpiral(index: number): [number, number] {
  if (index <= 0) return [0, 0];
  let ring = 1;
  let first = 1;
  while (index >= first + 6 * ring) {
    first += 6 * ring;
    ring++;
  }
  const k = index - first;
  const side = Math.floor(k / ring);
  const step = k % ring;
  const corner = HEX_DIRS[side]!;
  const along = HEX_DIRS[(side + 2) % 6]!;
  return [corner[0] * ring + along[0] * step, corner[1] * ring + along[1] * step];
}

export function axialToWorld(q: number, r: number): Point2D {
  const rad = CITY_TOWN.spacing / Math.sqrt(3);
  return {
    x: rad * Math.sqrt(3) * (q + r * 0.5),
    z: rad * 1.5 * r,
  };
}

export function worldToAxial(x: number, z: number): [number, number] {
  const rad = CITY_TOWN.spacing / Math.sqrt(3);
  const rf = z / (rad * 1.5);
  const qf = x / (rad * Math.sqrt(3)) - rf * 0.5;
  const sf = -qf - rf;
  let rq = Math.round(qf);
  let rr = Math.round(rf);
  const rs = Math.round(sf);
  const dq = Math.abs(rq - qf);
  const dr = Math.abs(rr - rf);
  const ds = Math.abs(rs - sf);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  return [rq || 0, rr || 0];
}

// ---------------------------------------------------------------- Winding Mediterranean Valley River

export function riverCenterX(z: number): number {
  return getActiveWorldPlan().canalCenterX(z);
}

export function riverHalfWidth(z: number): number {
  return getActiveWorldPlan().canalHalfWidth(z);
}

export function isInRiver(x: number, z: number, margin = 0): boolean {
  return getActiveWorldPlan().isWater(x, z, margin);
}

export function detectRiverBridge(ax: number, az: number, bx: number, bz: number): RiverBridge | null {
  const plan = getActiveWorldPlan();
  if (plan.kind === "coastal" && (Math.min(az,bz) < plan.canalRange[0] ||
      Math.max(az,bz) > plan.seafrontZ - 40 || Math.max(ax,bx) > plan.eastCoastX)) return null;
  const steps = 28;
  let firstT = -1;
  let lastT = -1;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = ax + (bx - ax) * t;
    const z = az + (bz - az) * t;
    if (isInRiver(x, z, 0.5)) {
      if (firstT < 0) firstT = t;
      lastT = t;
    }
  }
  if (firstT < 0 || lastT <= firstT) return null;
  const totalLen = Math.hypot(bx - ax, bz - az);
  const wetSpan = (lastT - firstT) * totalLen;
  if (wetSpan < 5.0) return null;
  const midT = (firstT + lastT) * 0.5;
  const span = Math.max(18, wetSpan + 6.5);
  return {
    x: ax + (bx - ax) * midT,
    z: az + (bz - az) * midT,
    angle: Math.atan2(bz - az, bx - ax),
    span,
  };
}

// ---------------------------------------------------------------- MinHeap & Zero-Allocation Spatial Grid

class MinHeap<T> {
  private a: [number, T][] = [];
  get size() {
    return this.a.length;
  }
  push(cost: number, v: T) {
    const a = this.a;
    a.push([cost, v]);
    for (let i = a.length - 1; i > 0; ) {
      const p = (i - 1) >> 1;
      if (a[p]![0] <= a[i]![0]) break;
      const tmp = a[p]!;
      a[p] = a[i]!;
      a[i] = tmp;
      i = p;
    }
  }
  pop(): [number, T] {
    const a = this.a;
    const top = a[0]!;
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      for (let i = 0; ; ) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l]![0] < a[m]![0]) m = l;
        if (r < a.length && a[r]![0] < a[m]![0]) m = r;
        if (m === i) break;
        const tmp = a[m]!;
        a[m] = a[i]!;
        a[i] = tmp;
        i = m;
      }
    }
    return top;
  }
}

class SegmentSpatialGrid {
  private cells = new Map<number, number[]>();
  private cellSize: number;
  private seenStamp = new Int32Array(256);
  private curStamp = 0;

  constructor(cellSize = 26) {
    this.cellSize = cellSize;
  }

  private key(gx: number, gz: number): number {
    return ((gx + 32768) << 16) | ((gz + 32768) & 0xffff);
  }

  insert(id: number, ax: number, az: number, bx: number, bz: number, pad = 2.0) {
    if (id >= this.seenStamp.length) {
      let next = this.seenStamp.length * 2;
      while (next <= id) next *= 2;
      const grown = new Int32Array(next);
      grown.set(this.seenStamp);
      this.seenStamp = grown;
    }
    const cs = this.cellSize;
    const minX = Math.floor((Math.min(ax, bx) - pad) / cs);
    const maxX = Math.floor((Math.max(ax, bx) + pad) / cs);
    const minZ = Math.floor((Math.min(az, bz) - pad) / cs);
    const maxZ = Math.floor((Math.max(az, bz) + pad) / cs);
    for (let gx = minX; gx <= maxX; gx++) {
      for (let gz = minZ; gz <= maxZ; gz++) {
        const k = this.key(gx, gz);
        let list = this.cells.get(k);
        if (!list) {
          list = [];
          this.cells.set(k, list);
        }
        list.push(id);
      }
    }
  }

  query(ax: number, az: number, bx: number, bz: number, pad = 2.0): number[] {
    const stamp = ++this.curStamp;
    const seen = this.seenStamp;
    const cs = this.cellSize;
    const minX = Math.floor((Math.min(ax, bx) - pad) / cs);
    const maxX = Math.floor((Math.max(ax, bx) + pad) / cs);
    const minZ = Math.floor((Math.min(az, bz) - pad) / cs);
    const maxZ = Math.floor((Math.max(az, bz) + pad) / cs);
    const out: number[] = [];
    for (let gx = minX; gx <= maxX; gx++) {
      for (let gz = minZ; gz <= maxZ; gz++) {
        const list = this.cells.get(this.key(gx, gz));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const id = list[i]!;
          if (seen[id] !== stamp) {
            seen[id] = stamp;
            out.push(id);
          }
        }
      }
    }
    return out;
  }
}

// ---------------------------------------------------------------- Round 9 Coherent Urban Master Grid Builder

const GRID_DX = CITY_TOWN.gridDX; // 26.0
const GRID_DZ = CITY_TOWN.gridDZ; // 22.0
// Do not serialize plan methods into worker messages.
const graphPlans = new WeakMap<CityRoadGraph, WorldPlan>();
export function worldPlanFor(graph: CityRoadGraph): WorldPlan {
  return graphPlans.get(graph) ?? getActiveWorldPlan();
}

/**
 * Four distinct clean INLAND 2×2 Royal Citadel Forum superblocks (`52u × 44u`):
 *   - Every site stays >= 13.5u inland from the curved Riverfront Boulevards and >= 22u clear of every bridge landing!
 *   - None straddles a bridge Z-line (`gz = 0, ±5`), giving a dedicated 4-sided orthogonal royal forum with ZERO road clipping.
 */
const CASTLE_FORUM_SITES: readonly { name: string; cBx: number; cBz: number }[] = [
  { name: "East Royal Forum", cBx: 1, cBz: -3 },          // x in [+29, +81], z in [-48, -4],  center (+55, -26)
  { name: "North Acropolis Terrace", cBx: 0, cBz: -4 },   // x in [+3,  +55], z in [-70, -26], center (+29, -48)
  { name: "South-West Sovereign Plaza", cBx: -4, cBz: 1 }, // x in [-101,-49], z in [+40, +84], center (-75, +62)
  { name: "South-East Imperial Citadel", cBx: 2, cBz: 1 }, // x in [+55,+107], z in [+40, +84], center (+81, +62)
];

function selectCastleForumSite(seed: number): { siteIndex: number; name: string; cBx: number; cBz: number } {
  const mixed = Math.imul((seed ^ (seed >>> 16)) >>> 0, 0x45d9f3b) >>> 0;
  const siteIndex = mixed % CASTLE_FORUM_SITES.length;
  const site = CASTLE_FORUM_SITES[siteIndex]!;
  return { siteIndex, ...site };
}

export function buildCityRoadGraph(seats: readonly string[], seed = 1337): CityRoadGraph {
  const active = getActiveWorldPlan();
  // Honor a run-specific radius supplied before solving, including recordings
  // with unusually large districts. Never inherit another seed's plate.
  const floor = active.seed === seed && active.nSeats === seats.length ? active.R : 0;
  const plan = active.kind === "valley" ? valleyPlan(seed) : coastalPlan(seats.length, CITY_TOWN.territoryRadius, seed, floor);
  return solveGraph(seats, seed, plan);
}

function solveGraph(seats: readonly string[], seed: number, plan: WorldPlan): CityRoadGraph {
  setActiveWorldPlan(plan);
  const coastal = plan.kind === "coastal";
  const GRID_X0 = coastal ? 0 : 3, GRID_Z0 = coastal ? 0 : 18;
  const gridLineX = (i: number) => GRID_X0 + i * GRID_DX;
  const gridLineZ = (i: number) => GRID_Z0 + i * GRID_DZ;
  const blockCenterX = (i: number) => gridLineX(i + .5);
  const blockCenterZ = (i: number) => gridLineZ(i + .5);
  const [head, front] = plan.canalRange;
  const half = plan.canalHalfWidth(head), roadZ = front - 9;
  const byId = new Map<string, number>();
  const byCoord = new Map<string, number>();

  // 1. Seeded Inland 2×2 Royal Citadel Forum (away from bridge landings & riverside curves!) + River Harbor + Seeded Agent Anchors
  const castleSite = coastal ? { siteIndex: 0, name: "Royal Forum", cBx: -1, cBz: -1 } : selectCastleForumSite(seed);
  const cBx = castleSite.cBx;
  const cBz = castleSite.cBz;
  const isCastlePrecinctBlock = (bx: number, bz: number): boolean =>
    bx >= cBx && bx <= cBx + 1 && bz >= cBz && bz <= cBz + 1;

  const forumMinX = gridLineX(cBx);
  const forumMaxX = gridLineX(cBx + 2);
  const forumMinZ = gridLineZ(cBz);
  const forumMaxZ = gridLineZ(cBz + 2);
  const castleX = (forumMinX + forumMaxX) * 0.5;
  const castleZ = (forumMinZ + forumMaxZ) * 0.5;
  const castleForum: CastleForumBounds = {
    siteIndex: castleSite.siteIndex,
    name: castleSite.name,
    minX: forumMinX,
    maxX: forumMaxX,
    minZ: forumMinZ,
    maxZ: forumMaxZ,
    cx: castleX,
    cz: castleZ,
  };

  const { x: harborX, z: harborZ } = plan.harbor.quay;
  const bankOffset = coastal ? GRID_DX - half : 11.5;
  const blockIsWet = (x: number, z: number) => coastal
    ? z + GRID_DZ / 2 > roadZ - 6 || plan.isWater(x, z, GRID_DX / 2 + 4)
    : Math.abs(x - riverCenterX(z)) < riverHalfWidth(z) + bankOffset + 1.6;

  const placed: {
    id: string;
    q: number;
    r: number;
    bx: number;
    bz: number;
    x: number;
    z: number;
    rotY: number;
  }[] = [
    {
      id: "castle",
      q: 0,
      r: 0,
      bx: cBx,
      bz: cBz,
      x: castleX,
      z: castleZ,
      rotY: 0,
    },
  ];

  const usedCivicBlocks = new Set<string>([
    `${cBx},${cBz}`,
    `${cBx + 1},${cBz}`,
    `${cBx},${cBz + 1}`,
    `${cBx + 1},${cBz + 1}`,
  ]);
  const minDistrictDist = seats.length > 40 ? 64.0 : 62.0;

  // Deterministically seed agent starting anchor permutation & angular/quadrant orientation per run seed
  // (100% invariant across Days 1..100..400 of the same run; distinct organic layouts across different runs!)
  const anchorRng = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  const spiralSlots = Array.from({ length: seats.length }, (_, idx) => idx + 1);
  for (let idx = spiralSlots.length - 1; idx > 0; idx--) {
    const swapIdx = Math.floor(anchorRng() * (idx + 1));
    const tmp = spiralSlots[idx]!;
    spiralSlots[idx] = spiralSlots[swapIdx]!;
    spiralSlots[swapIdx] = tmp;
  }
  const layoutAngle = anchorRng() * Math.PI * 2;
  const layoutCos = Math.cos(layoutAngle);
  const layoutSin = Math.sin(layoutAngle);
  const layoutBiasX = castleX * 0.25;
  const layoutBiasZ = castleZ * 0.25;

  let nextSlot = seats.length + 1;
  for (let i = 0; i < seats.length;) {
    const [q, r] = hexSpiral(spiralSlots[i]!);
    const rawBase = axialToWorld(q, r);
    const rotX = rawBase.x * layoutCos - rawBase.z * layoutSin + layoutBiasX;
    const rotZ = rawBase.x * layoutSin + rawBase.z * layoutCos + layoutBiasZ;
    // Deterministic seeded offset so different runs pick distinct master-grid superblocks!
    const jx = (anchorRng() - 0.5) * 28;
    const jz = (anchorRng() - 0.5) * 24;
    const targetX = rotX + jx;
    const targetZ = rotZ + jz;

    if (coastal && (plan.isWater(targetX, targetZ, 28) || targetZ > roadZ - 24)) {
      spiralSlots[i] = nextSlot++;
      continue;
    }
    const baseBx = Math.round((targetX - GRID_X0) / GRID_DX - 0.5);
    const baseBz = Math.round((targetZ - GRID_Z0) / GRID_DZ - 0.5);

    // Search expanding ring of grid blocks for the nearest clean dry Civic Superblock!
    let bestBx = baseBx;
    let bestBz = baseBz;
    let found = false;

    for (let rad = 0; rad <= 12 && !found; rad++) {
      let bestScore = Infinity;
      for (let dbx = -rad; dbx <= rad; dbx++) {
        for (let dbz = -rad; dbz <= rad; dbz++) {
          if (rad > 0 && Math.abs(dbx) < rad && Math.abs(dbz) < rad) continue;
          const cbx = baseBx + dbx;
          const cbz = baseBz + dbz;
          const bk = `${cbx},${cbz}`;
          if (usedCivicBlocks.has(bk) || isCastlePrecinctBlock(cbx, cbz)) continue;
          const cx = blockCenterX(cbx);
          const cz = blockCenterZ(cbz);
          // Must stay completely clear of winding river + Riverbank Boulevard (`hw + bankOffset + halfBlockW + 4`)!
          const minRiverClear = riverHalfWidth(cz) + bankOffset + GRID_DX * 0.5 + 3.5;
          if (coastal ? blockIsWet(cx, cz) || plan.isWater(cx, cz, 28) : Math.abs(cx - riverCenterX(cz)) < minRiverClear) continue;

          // Respect clean spacing from Castle & already-placed agent Civic Squares
          let tooClose = false;
          for (let k = 0; k < placed.length; k++) {
            const o = placed[k]!;
            const req = k === 0 ? 58.0 : minDistrictDist;
            if ((cx - o.x) ** 2 + (cz - o.z) ** 2 < req * req) {
              tooClose = true;
              break;
            }
          }
          if (tooClose) continue;

          const score = (cx - targetX) ** 2 + (cz - targetZ) ** 2;
          if (score < bestScore) {
            bestScore = score;
            bestBx = cbx;
            bestBz = cbz;
            found = true;
          }
        }
      }
    }

    if (!found) {
      spiralSlots[i] = nextSlot++;
      continue;
    }
    usedCivicBlocks.add(`${bestBx},${bestBz}`);
    const cx = blockCenterX(bestBx);
    const cz = blockCenterZ(bestBz);
    // Consistent cardinal alignment (0 = Guild Hall faces South onto the front E-W avenue; PI = faces North when south of Castle!)
    const rotY = cz > castleZ + 28 ? Math.PI : 0;
    placed.push({ id: seats[i]!, q, r, bx: bestBx, bz: bestBz, x: cx, z: cz, rotY });
    i++;
  }

  // 2. Collect ALL Active Urban City Blocks (Inside & Continuously Filling ALL Spaces Between Districts!)
  let minBx = Math.min(-4, cBx - 2);
  let maxBx = Math.max(4, cBx + 3);
  let minBz = Math.min(-4, cBz - 2);
  let maxBz = Math.max(4, cBz + 3);
  for (const p of placed) {
    if (p.bx - 2 < minBx) minBx = p.bx - 2;
    if (p.bx + 2 > maxBx) maxBx = p.bx + 2;
    if (p.bz - 2 < minBz) minBz = p.bz - 2;
    if (p.bz + 2 > maxBz) maxBz = p.bz + 2;
  }

  // An organic settled footprint: every dry grid block within `blockReach` of any district or Castle!
  const blockReach = seats.length > 40 ? 52.0 : 44.0;
  const activeBlockMap = new Map<string, { bx: number; bz: number; ownerIdx: number; distFromGuild: number; isCivicPlaza: boolean }>();

  for (let bx = minBx; bx <= maxBx; bx++) {
    for (let bz = minBz; bz <= maxBz; bz++) {
      if (isCastlePrecinctBlock(bx, bz)) continue;
      const cx = blockCenterX(bx);
      const cz = blockCenterZ(bz);
      // Skip blocks overlapping the river channel (keep waterfront blocks right up to the Riverbank Boulevards!)
      if (!seats.length || blockIsWet(cx, cz)) continue;

      // Find nearest agent district (1..N) AND nearest settlement anchor (0..N)
      let nearestAgent = 1;
      let nearestAgentDistSq = Infinity;
      let nearestAnyDistSq = (cx - castleX) ** 2 + (cz - castleZ) ** 2;
      for (let i = 1; i < placed.length; i++) {
        const p = placed[i]!;
        const dSq = (cx - p.x) ** 2 + (cz - p.z) ** 2;
        if (dSq < nearestAgentDistSq) {
          nearestAgentDistSq = dSq;
          nearestAgent = i;
        }
        if (dSq < nearestAnyDistSq) nearestAnyDistSq = dSq;
      }

      if (nearestAnyDistSq > blockReach * blockReach) continue;

      const owner = placed[nearestAgent]!;
      const isCivicPlaza = owner.bx === bx && owner.bz === bz;
      activeBlockMap.set(`${bx},${bz}`, {
        bx,
        bz,
        ownerIdx: nearestAgent,
        distFromGuild: Math.sqrt(nearestAgentDistSq),
        isCivicPlaza,
      });
    }
  }

  // Ensure every district's own Civic Superblock + its 4 adjacent neighbor blocks (where dry) are always active!
  for (let i = 1; i < placed.length; i++) {
    const p = placed[i]!;
    const bk = `${p.bx},${p.bz}`;
    if (!activeBlockMap.has(bk)) {
      activeBlockMap.set(bk, { bx: p.bx, bz: p.bz, ownerIdx: i, distFromGuild: 0, isCivicPlaza: true });
    }
  }

  // Round 13 Topological Interior Hole-Filler: fill any dry interior downtown block bounded on >= 2 opposite or >= 3 cardinal sides
  // (eliminates the empty West Royal Bridgehead & East South-Bridge green squares so Day 100 has ZERO naked downtown holes!)
  for (let pass = 0; pass < 2; pass++) {
    const toAdd: Array<{ bx: number; bz: number; ownerIdx: number; distFromGuild: number }> = [];
    for (let bx = minBx; bx <= maxBx; bx++) {
      for (let bz = minBz; bz <= maxBz; bz++) {
        const bk = `${bx},${bz}`;
        if (activeBlockMap.has(bk) || isCastlePrecinctBlock(bx, bz)) continue;
        const cx = blockCenterX(bx);
        const cz = blockCenterZ(bz);
        if (!seats.length || blockIsWet(cx, cz)) continue;
        const hasN = activeBlockMap.has(`${bx},${bz - 1}`) || isCastlePrecinctBlock(bx, bz - 1);
        const hasS = activeBlockMap.has(`${bx},${bz + 1}`) || isCastlePrecinctBlock(bx, bz + 1);
        const hasW = activeBlockMap.has(`${bx - 1},${bz}`) || isCastlePrecinctBlock(bx - 1, bz);
        const hasE = activeBlockMap.has(`${bx + 1},${bz}`) || isCastlePrecinctBlock(bx + 1, bz);
        const adjCount = (hasN ? 1 : 0) + (hasS ? 1 : 0) + (hasW ? 1 : 0) + (hasE ? 1 : 0);
        const isRiverfrontPocket =
          Math.abs(cx - riverCenterX(cz)) < riverHalfWidth(cz) + bankOffset + GRID_DX * 1.15 &&
          ((hasN && hasS) || (adjCount >= 2 && Math.hypot(cx - castleX, cz - castleZ) < 92));
        if (adjCount >= 3 || isRiverfrontPocket) {
          let nearestAgent = 1;
          let nearestDistSq = Infinity;
          for (let i = 1; i < placed.length; i++) {
            const p = placed[i]!;
            const dSq = (cx - p.x) ** 2 + (cz - p.z) ** 2;
            if (dSq < nearestDistSq) {
              nearestDistSq = dSq;
              nearestAgent = i;
            }
          }
          toAdd.push({ bx, bz, ownerIdx: nearestAgent, distFromGuild: Math.sqrt(nearestDistSq) });
        }
      }
    }
    for (const item of toAdd) {
      activeBlockMap.set(`${item.bx},${item.bz}`, { ...item, isCivicPlaza: false });
    }
  }

  // 3. Build ONE Coherent Planar RoadGraph (`roadNodes` + `roadSegments`) Directly From the Orthogonal Master Grid + Riverfront Boulevards!
  const roadNodes: UnifiedRoadNode[] = [];
  const roadSegments: UnifiedRoadSegment[] = [];
  const segPairSet = new Set<string>();
  const weldCells = new Map<number, number[]>();
  const WELD_R = 2.6;
  const WELD_CELL = 6.0;

  const weldKey = (gx: number, gz: number) => ((gx + 32768) << 16) | ((gz + 32768) & 0xffff);

  const getOrAddNode = (x: number, z: number, districtIndex = -1): number => {
    const gx = Math.floor(x / WELD_CELL);
    const gz = Math.floor(z / WELD_CELL);
    let bestId = -1;
    let bestDSq = WELD_R * WELD_R;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = weldCells.get(weldKey(gx + dx, gz + dz));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const nid = list[i]!;
          const rn = roadNodes[nid]!;
          const dSq = (rn.x - x) ** 2 + (rn.z - z) ** 2;
          if (dSq < bestDSq) {
            bestDSq = dSq;
            bestId = nid;
          }
        }
      }
    }
    if (bestId >= 0) return bestId;
    const id = roadNodes.length;
    roadNodes.push({ id, x, z, segments: [], neighbors: [], districtIndex, isHighway: false });
    const k = weldKey(gx, gz);
    let list = weldCells.get(k);
    if (!list) { list = []; weldCells.set(k, list); }
    list.push(id);
    return id;
  };

  const addUnifiedSeg = (
    u: number,
    v: number,
    tier: RoadTier,
    width: number,
    districtIndex: number,
    bridge: RiverBridge | null = null,
    zoneHint: UnifiedRoadSegment["zoneHint"] = "none",
  ): number => {
    if (u === v) return -1;
    const lo = Math.min(u, v);
    const hi = Math.max(u, v);
    const pk = `${lo}|${hi}`;
    if (segPairSet.has(pk)) return -1;
    const nu = roadNodes[u]!;
    const nv = roadNodes[v]!;
    const len = Math.hypot(nv.x - nu.x, nv.z - nu.z);
    if (len < 1.2) return -1;
    segPairSet.add(pk);
    const id = roadSegments.length;
    roadSegments.push({
      id,
      u,
      v,
      tier,
      width,
      length: len,
      angle: Math.atan2(nv.z - nu.z, nv.x - nu.x),
      districtIndex,
      bridge,
      trafficFlow: 0,
      zoneHint,
    });
    nu.segments.push(id);
    nv.segments.push(id);
    nu.neighbors.push(v);
    nv.neighbors.push(u);
    return id;
  };

  // Track exact grid Z range spanned by active blocks & seeded inland Castle Forum
  let activeMinGz = Math.min(-2, cBz);
  let activeMaxGz = Math.max(1, cBz + 2);
  for (const blk of activeBlockMap.values()) {
    if (blk.bz < activeMinGz) activeMinGz = blk.bz;
    if (blk.bz + 1 > activeMaxGz) activeMaxGz = blk.bz + 1;
  }

  if (coastal) {
    activeMinGz = Math.ceil((head + 2 * half + 4) / GRID_DZ);
    activeMaxGz = Math.floor((roadZ - 5) / GRID_DZ);
  }

  // 3a. Smooth Subdivided Twin Curved Riverfront Boulevards (`segLen <= 11u` hugging BOTH banks!)
  const westPromNodes = new Map<number, number>();
  const eastPromNodes = new Map<number, number>();
  const eastPromMidNodes = new Map<number, number>();
  const westPromX = new Map<number, number>();
  const eastPromX = new Map<number, number>();

  for (let gz = activeMinGz; gz <= activeMaxGz; gz++) {
    const z = gridLineZ(gz);
    const wx = riverCenterX(z) - riverHalfWidth(z) - bankOffset;
    const ex = riverCenterX(z) + riverHalfWidth(z) + bankOffset;
    westPromX.set(gz, wx);
    eastPromX.set(gz, ex);
    westPromNodes.set(gz, getOrAddNode(wx, z, -1));
    eastPromNodes.set(gz, getOrAddNode(ex, z, -1));
  }
  for (let gz = activeMinGz; gz < activeMaxGz; gz++) {
    const zMid = (gridLineZ(gz) + gridLineZ(gz + 1)) * 0.5;
    const wxMid = riverCenterX(zMid) - riverHalfWidth(zMid) - bankOffset;
    const exMid = riverCenterX(zMid) + riverHalfWidth(zMid) + bankOffset;
    const wMidNode = getOrAddNode(wxMid, zMid, -1);
    const eMidNode = getOrAddNode(exMid, zMid, -1);
    eastPromMidNodes.set(gz, eMidNode);
    addUnifiedSeg(westPromNodes.get(gz)!, wMidNode, "avenue", 3.4, -1, null, "none");
    addUnifiedSeg(wMidNode, westPromNodes.get(gz + 1)!, "avenue", 3.4, -1, null, "none");
    addUnifiedSeg(eastPromNodes.get(gz)!, eMidNode, "avenue", 3.4, -1, null, "none");
    addUnifiedSeg(eMidNode, eastPromNodes.get(gz + 1)!, "avenue", 3.4, -1, null, "none");
  }

  // The Royal Bridge occupies the row nearest the forum.
  const bridgeGzsOrdered: number[] = [0];
  const bridgeStepGz = seats.length > 40 ? 6 : 5;
  const minRow = coastal ? activeMinGz : activeMinGz + 1;
  const maxRow = coastal ? Math.floor((front - 40) / GRID_DZ) : activeMaxGz - 1;
  for (let gz = -bridgeStepGz; gz >= minRow; gz -= bridgeStepGz) bridgeGzsOrdered.push(gz);
  for (let gz = bridgeStepGz; gz <= maxRow; gz += bridgeStepGz) bridgeGzsOrdered.push(gz);

  const bridges: RiverBridge[] = [];
  for (const gz of bridgeGzsOrdered) {
    const z = gridLineZ(gz);
    const wx = westPromX.get(gz)!;
    const ex = eastPromX.get(gz)!;
    const bridge: RiverBridge = {
      x: (wx + ex) * 0.5,
      z,
      angle: 0,
      span: Math.max(18, ex - wx - 6.0),
    };
    bridges.push(bridge);
    addUnifiedSeg(westPromNodes.get(gz)!, eastPromNodes.get(gz)!, "highway", 5.0, -1, bridge, "none");
  }

  // 3c. Emit ALL Orthogonal Master Grid Horizontal & Vertical Edges Bounding Active City Blocks (+ Castle Perimeter!)
  // Collect all dry orthogonal horizontal edges `(gx, gx+1, gz)` and vertical edges `(gx, gz, gz+1)`!
  const hEdges = new Map<string, { gx: number; gz: number; ownerIdx: number }>();
  const vEdges = new Map<string, { gx: number; gz: number; ownerIdx: number }>();

  const registerBlockEdges = (bx: number, bz: number, ownerIdx: number) => {
    const addH = (gx: number, gz: number) => {
      const k = `${gx},${gz}`;
      if (!hEdges.has(k)) hEdges.set(k, { gx, gz, ownerIdx });
    };
    const addV = (gx: number, gz: number) => {
      const k = `${gx},${gz}`;
      if (!vEdges.has(k)) vEdges.set(k, { gx, gz, ownerIdx });
    };
    addH(bx, bz);
    addH(bx, bz + 1);
    addV(bx, bz);
    addV(bx + 1, bz);
  };

  for (const blk of activeBlockMap.values()) {
    registerBlockEdges(blk.bx, blk.bz, blk.ownerIdx);
  }
  // Seeded Inland 2×2 Castle Royal Forum perimeter avenues (4-sided orthogonal boundary — ZERO interior roads cut through the Citadel!)
  hEdges.set(`${cBx},${cBz}`, { gx: cBx, gz: cBz, ownerIdx: 0 });
  hEdges.set(`${cBx + 1},${cBz}`, { gx: cBx + 1, gz: cBz, ownerIdx: 0 });
  hEdges.set(`${cBx},${cBz + 2}`, { gx: cBx, gz: cBz + 2, ownerIdx: 0 });
  hEdges.set(`${cBx + 1},${cBz + 2}`, { gx: cBx + 1, gz: cBz + 2, ownerIdx: 0 });
  vEdges.set(`${cBx},${cBz}`, { gx: cBx, gz: cBz, ownerIdx: 0 });
  vEdges.set(`${cBx},${cBz + 1}`, { gx: cBx, gz: cBz + 1, ownerIdx: 0 });
  vEdges.set(`${cBx + 2},${cBz}`, { gx: cBx + 2, gz: cBz, ownerIdx: 0 });
  vEdges.set(`${cBx + 2},${cBz + 1}`, { gx: cBx + 2, gz: cBz + 1, ownerIdx: 0 });

  // Helper: map a grid intersection `(gx, gz)` cleanly, rejecting points inside the river channel or too close to Riverbank Boulevards!
  // Keeps >= 9.5m clearance behind Riverfront Boulevards so blocks connect via crisp T-junctions instead of skinny paperclip loops (#957).
  const minBankClear = 9.5;
  const gridNodeAt = (gx: number, gz: number, ownerIdx: number): number | null => {
    const x = gridLineX(gx);
    const z = gridLineZ(gz);
    const wx = westPromX.get(gz) ?? (riverCenterX(z) - riverHalfWidth(z) - bankOffset);
    const ex = eastPromX.get(gz) ?? (riverCenterX(z) + riverHalfWidth(z) + bankOffset);
    if (coastal) return plan.isWater(x, z, 3) ? null : getOrAddNode(x, z, ownerIdx);
    if (x > wx - minBankClear && x < ex + minBankClear) return null;
    return getOrAddNode(x, z, ownerIdx);
  };

  // Emit dry horizontal E-W grid segments AND cleanly tie the innermost west/east grid nodes into the Riverfront Boulevards!
  const rowWestAttach = new Map<number, { gx: number; nid: number }>();
  const rowEastAttach = new Map<number, { gx: number; nid: number }>();

  for (const { gx, gz, ownerIdx } of hEdges.values()) {
    const z = gridLineZ(gz);
    const wx = westPromX.get(gz) ?? (riverCenterX(z) - riverHalfWidth(z) - bankOffset);
    const ex = eastPromX.get(gz) ?? (riverCenterX(z) + riverHalfWidth(z) + bankOffset);
    const x0 = gridLineX(gx);
    const x1 = gridLineX(gx + 1);
    const n0 = gridNodeAt(gx, gz, ownerIdx);
    const n1 = gridNodeAt(gx + 1, gz, ownerIdx);

    if (n0 !== null && n1 !== null) {
      // Never bridge across river directly via an hEdge (bridges are handled cleanly in 3b!)
      if ((x0 < wx && x1 > ex) || (x0 > ex && x1 < wx)) continue;
      addUnifiedSeg(n0, n1, "street", 3.4, ownerIdx, null, "residential");
    }
    if (coastal) continue; // Grid-lined boulevards already share block nodes.
    // Track closest dry node on the West side & East side of each E-W row to stitch cleanly to the Riverbank Boulevards!
    if (n0 !== null && x0 <= wx - minBankClear) {
      const cur = rowWestAttach.get(gz);
      if (!cur || gx > cur.gx) rowWestAttach.set(gz, { gx, nid: n0 });
    }
    if (n1 !== null && x1 <= wx - minBankClear) {
      const cur = rowWestAttach.get(gz);
      if (!cur || gx + 1 > cur.gx) rowWestAttach.set(gz, { gx: gx + 1, nid: n1 });
    }
    if (n0 !== null && x0 >= ex + minBankClear) {
      const cur = rowEastAttach.get(gz);
      if (!cur || gx < cur.gx) rowEastAttach.set(gz, { gx, nid: n0 });
    }
    if (n1 !== null && x1 >= ex + minBankClear) {
      const cur = rowEastAttach.get(gz);
      if (!cur || gx + 1 < cur.gx) rowEastAttach.set(gz, { gx: gx + 1, nid: n1 });
    }
  }

  // Emit dry vertical N-S grid segments (strictly outside river channel & Riverbank Boulevards -> ZERO crossing segments!)
  for (const { gx, gz, ownerIdx } of vEdges.values()) {
    const n0 = gridNodeAt(gx, gz, ownerIdx);
    const n1 = gridNodeAt(gx, gz + 1, ownerIdx);
    if (n0 === null || n1 === null) continue;
    const rn0 = roadNodes[n0]!;
    const rn1 = roadNodes[n1]!;
    if (coastal) {
      if (Math.abs(rn0.x - plan.canalX) === GRID_DX && gz >= activeMinGz && gz < activeMaxGz) continue;
      addUnifiedSeg(n0, n1, "street", 3.4, ownerIdx, null, "workshop");
      continue;
    }
    // Ensure both endpoints sit on the SAME side of the river AND mid-segment stays outside riverbanks!
    const z0 = rn0.z;
    const z1 = rn1.z;
    const wx0 = westPromX.get(gz) ?? (riverCenterX(z0) - riverHalfWidth(z0) - bankOffset);
    const ex0 = eastPromX.get(gz) ?? (riverCenterX(z0) + riverHalfWidth(z0) + bankOffset);
    const wx1 = westPromX.get(gz + 1) ?? (riverCenterX(z1) - riverHalfWidth(z1) - bankOffset);
    const ex1 = eastPromX.get(gz + 1) ?? (riverCenterX(z1) + riverHalfWidth(z1) + bankOffset);
    const bothWest = rn0.x < wx0 - 9.0 && rn1.x < wx1 - 9.0;
    const bothEast = rn0.x > ex0 + 9.0 && rn1.x > ex1 + 9.0;
    if (!bothWest && !bothEast) continue;
    // Also check midpoint against curved riverbank
    const midZ = (z0 + z1) * 0.5;
    const midX = (rn0.x + rn1.x) * 0.5;
    if (Math.abs(midX - riverCenterX(midZ)) < riverHalfWidth(midZ) + bankOffset + 8.5) continue;
    addUnifiedSeg(n0, n1, "street", 3.4, ownerIdx, null, "workshop");
  }

  // Stitch every active E-W row cleanly into the West Bank & East Bank Riverfront Boulevards at 90° T-junctions!
  for (const [gz, { nid }] of rowWestAttach) {
    const promNid = westPromNodes.get(gz);
    if (promNid !== undefined) {
      const d = Math.hypot(roadNodes[nid]!.x - roadNodes[promNid]!.x, roadNodes[nid]!.z - roadNodes[promNid]!.z);
      if (d < 46.0) addUnifiedSeg(nid, promNid, "avenue", 3.4, -1, null, "none");
    }
  }
  for (const [gz, { nid }] of rowEastAttach) {
    const promNid = eastPromNodes.get(gz);
    if (promNid !== undefined) {
      const d = Math.hypot(roadNodes[nid]!.x - roadNodes[promNid]!.x, roadNodes[nid]!.z - roadNodes[promNid]!.z);
      if (d < 46.0) addUnifiedSeg(nid, promNid, "avenue", 3.4, -1, null, "none");
    }
  }

  // Castle Gate sits cleanly ON the seeded Royal Forum's South Perimeter Avenue (`(cBx+1, cBz+2)` = `(castleX, forumMaxZ)`) — ZERO road spurs enter the Castle Forum!
  const castleGateNodeId = gridNodeAt(cBx + 1, cBz + 2, 0) ?? getOrAddNode(castleX, forumMaxZ, 0);
  const eastRoyalPromId = eastPromNodes.get(0)!;
  const urbanNodeCount = roadNodes.length;
  let harborVertexId = eastPromMidNodes.get(-2) ?? eastPromNodes.get(-1) ?? eastRoyalPromId;
  if (coastal) {
    // Split the seafront at the mouth. The Royal Bridge carries cross-canal traffic.
    for (const side of [-1, 1]) {
      const bank = side < 0 ? westPromNodes : eastPromNodes;
      const startX = plan.canalX + side * GRID_DX;
      let prev = bank.get(activeMaxGz)!;
      const link = (x: number, z: number) => {
        const node = getOrAddNode(x, z);
        addUnifiedSeg(prev, node, "highway", 5.6, -1);
        prev = node;
      };
      if (roadZ - gridLineZ(activeMaxGz) > 14) link(startX, (roadZ + gridLineZ(activeMaxGz)) / 2);
      link(startX, roadZ);
      if (side > 0) harborVertexId = prev;
      const endX = side < 0 ? -plan.seafrontHalfWidth : plan.eastCoastX - 14;
      const columns = new Map<number, number>();
      for (let i = 0; i < urbanNodeCount; i++) {
        const p = roadNodes[i]!;
        if ((p.x - startX) * side < 5 || (endX - p.x) * side < 5 || roadZ - p.z > GRID_DZ + 6) continue;
        const old = columns.get(p.x);
        if (old === undefined || roadNodes[old]!.z < p.z) columns.set(p.x, i);
      }
      for (const [x, id] of [...columns].sort(([a],[b]) => side * (a - b))) {
        link(x, roadZ);
        addUnifiedSeg(id, prev, "avenue", 3.4, 0);
      }
      link(endX, roadZ);
      if (side > 0) {
        const steps = Math.ceil((roadZ + plan.R) / 14);
        for (let i = 1; i <= steps; i++) link(endX, roadZ - (roadZ + plan.R) * i / steps);
      }
    }
  }

  // 3d. Guarantee 100% single connected component across all dry grid islands (never crossing river OR cutting through the Castle Forum!)
  const crossesCastleForum = (ax: number, az: number, bx: number, bz: number): boolean => {
    const pad = 1.0;
    const minX = forumMinX + pad;
    const maxX = forumMaxX - pad;
    const minZ = forumMinZ + pad;
    const maxZ = forumMaxZ - pad;
    for (let s = 1; s <= 7; s++) {
      const t = s / 8;
      const sx = ax + (bx - ax) * t;
      const sz = az + (bz - az) * t;
      if (sx > minX && sx < maxX && sz > minZ && sz < maxZ) return true;
    }
    return false;
  };
  // Clip connector candidates against both expanded rectangles, including grazing a basin corner.
  const dryCrossing = (a: Point2D, b: Point2D) => {
    const misses = (w: number, north: number, south: number) => {
      let lo = 0, hi = 1;
      const clip = (p: number, delta: number, min: number, max: number) => {
        if (!delta) return p >= min && p <= max;
        const u = (min - p) / delta, v = (max - p) / delta;
        lo = Math.max(lo, Math.min(u,v)); hi = Math.min(hi, Math.max(u,v));
        return lo <= hi;
      };
      return !clip(a.x, b.x - a.x, plan.canalX - w, plan.canalX + w) || !clip(a.z, b.z - a.z, north, south);
    };
    return misses(half + 3, head, front) && misses(2 * half + 3, head - 2 * half - 3, head + 2 * half + 3);
  };
  const ensureConnected = () => {
    for (let attempt = 0; attempt < roadNodes.length; attempt++) {
      const visited = new Uint8Array(roadNodes.length);
      const q: number[] = [castleGateNodeId];
      visited[castleGateNodeId] = 1;
      for (let h = 0; h < q.length; h++) {
        const cur = q[h]!;
        for (const nb of roadNodes[cur]!.neighbors) {
          if (!visited[nb]) { visited[nb] = 1; q.push(nb); }
        }
      }
      let bestU = -1;
      let bestV = -1;
      let bestDSq = Infinity;
      for (let i = 0; i < roadNodes.length; i++) {
        if (visited[i]) continue;
        const a = roadNodes[i]!;
        const aSide = Math.sign(a.x - riverCenterX(a.z));
        for (let j = 0; j < roadNodes.length; j++) {
          if (!visited[j]) continue;
          const b = roadNodes[j]!;
          if (!coastal && Math.sign(b.x - riverCenterX(b.z)) !== aSide) continue;
          const dSq = (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
          if (
            dSq < bestDSq &&
            (coastal ? dryCrossing(a, b) : !isInRiver((a.x + b.x) * 0.5, (a.z + b.z) * 0.5, 2.0)) &&
            !crossesCastleForum(a.x, a.z, b.x, b.z)
          ) {
            bestDSq = dSq;
            bestU = i;
            bestV = j;
          }
        }
      }
      if (bestU < 0 || bestV < 0) break;
      addUnifiedSeg(bestU, bestV, "avenue", 3.4, -1, null, "none");
    }
  };
  ensureConnected();

  // Finalize HexNode descriptors
  const findNearestNode = (wx: number, wz: number): number => {
    let bestId = 0;
    let bestD = Infinity;
    for (let i = 0; i < roadNodes.length; i++) {
      const rn = roadNodes[i]!;
      const d = (rn.x - wx) ** 2 + (rn.z - wz) ** 2;
      if (d < bestD) { bestD = d; bestId = i; }
    }
    return bestId;
  };

  placed.forEach((p, idx) => {
    byId.set(p.id, idx);
    byCoord.set(`${p.q},${p.r}`, idx);
  });

  const nodes: HexNode[] = placed.map((p, index) => {
    const neighbors = HEX_DIRS.map(([dq, dr]) => byCoord.get(`${p.q + dq},${p.r + dr}`) ?? -1) as [
      number, number, number, number, number, number,
    ];
    if (index === 0) {
      return {
        id: p.id,
        index: 0,
        q: p.q,
        r: p.r,
        ring: 0,
        x: p.x,
        z: p.z,
        rotY: p.rotY,
        gateX: castleX,
        gateZ: forumMaxZ,
        gateVertexId: castleGateNodeId,
        civicRoadNodeId: castleGateNodeId,
        neighbors,
        gateVertexIds: [castleGateNodeId],
      };
    }
    const frontW = townLocalToWorld(p, 0.0, GRID_DZ * 0.5);
    const civicId = findNearestNode(frontW.x, frontW.z);
    const gn = roadNodes[civicId]!;
    return {
      id: p.id,
      index,
      q: p.q,
      r: p.r,
      ring: axialDistance(0, 0, p.q, p.r),
      x: p.x,
      z: p.z,
      rotY: p.rotY,
      gateX: gn.x,
      gateZ: gn.z,
      gateVertexId: civicId,
      civicRoadNodeId: civicId,
      neighbors,
      gateVertexIds: [civicId],
    };
  });

  // 4. ALL-ROAD *CITIES: SKYLINES* PATHFINDING + 2-PASS TRAFFIC-EMERGENT HIGHWAYS!
  const runSingleSource = (
    srcNodeId: number,
    segCostFn: (seg: UnifiedRoadSegment) => number,
  ): { prevNode: Int32Array; prevSeg: Int32Array } => {
    const n = roadNodes.length;
    const dist = new Float64Array(n).fill(Infinity);
    const prevNode = new Int32Array(n).fill(-1);
    const prevSeg = new Int32Array(n).fill(-1);
    const heap = new MinHeap<number>();
    dist[srcNodeId] = 0;
    heap.push(0, srcNodeId);

    while (heap.size > 0) {
      const [c, cur] = heap.pop();
      if (c > dist[cur]!) continue;
      const rn = roadNodes[cur]!;
      for (let i = 0; i < rn.segments.length; i++) {
        const sid = rn.segments[i]!;
        const seg = roadSegments[sid]!;
        if (seg.tier === "lane") continue;
        const next = seg.u === cur ? seg.v : seg.u;
        const nc = c + segCostFn(seg);
        if (nc < dist[next]!) {
          dist[next] = nc;
          prevNode[next] = cur;
          prevSeg[next] = sid;
          heap.push(nc, next);
        }
      }
    }
    return { prevNode, prevSeg };
  };

  const traceBackFlow = (
    targetNodeId: number,
    prevNode: Int32Array,
    prevSeg: Int32Array,
    weight: number,
    flowOut: Float64Array,
  ) => {
    let cur = targetNodeId;
    let guard = 0;
    while (cur !== -1 && guard++ < roadNodes.length) {
      const sid = prevSeg[cur]!;
      if (sid >= 0) flowOut[sid] = (flowOut[sid] ?? 0) + weight;
      cur = prevNode[cur]!;
    }
  };

  const hubIndices: number[] = [];
  const hubStep = Math.max(1, Math.floor((nodes.length - 1) / 20));
  for (let i = 1; i < nodes.length; i += hubStep) hubIndices.push(i);

  const hubPeers = new Map<number, number[]>();
  for (const hi of hubIndices) {
    const hn = nodes[hi]!;
    const peers = nodes
      .slice(1)
      .filter((o) => o.index !== hi)
      .map((o) => ({
        idx: o.index,
        d: Math.hypot(o.x - hn.x, o.z - hn.z),
        opp: (!coastal || Math.min(o.z, hn.z) >= head) && Math.sign(o.x - riverCenterX(o.z)) !== Math.sign(hn.x - riverCenterX(hn.z)),
      }));
    peers.sort((a, b) => a.d - b.d);
    const chosen: number[] = [];
    for (let k = 0; k < Math.min(2, peers.length); k++) chosen.push(peers[k]!.idx);
    const opp = peers.find((p) => p.opp);
    if (opp && !chosen.includes(opp.idx)) chosen.push(opp.idx);
    hubPeers.set(hi, chosen);
  }

  const accumulateTraffic = (segCostFn: (seg: UnifiedRoadSegment) => number): Float64Array => {
    const flow = new Float64Array(roadSegments.length);
    const fromCastle = runSingleSource(castleGateNodeId, segCostFn);
    for (let i = 1; i < nodes.length; i++) {
      traceBackFlow(nodes[i]!.civicRoadNodeId, fromCastle.prevNode, fromCastle.prevSeg, 2.6, flow);
    }
    const fromHarbor = runSingleSource(harborVertexId, segCostFn);
    for (let i = 1; i < nodes.length; i++) {
      traceBackFlow(nodes[i]!.civicRoadNodeId, fromHarbor.prevNode, fromHarbor.prevSeg, 1.5, flow);
    }
    for (const hi of hubIndices) {
      const res = runSingleSource(nodes[hi]!.civicRoadNodeId, segCostFn);
      for (const peerIdx of hubPeers.get(hi) ?? []) {
        traceBackFlow(nodes[peerIdx]!.civicRoadNodeId, res.prevNode, res.prevSeg, 1.3, flow);
      }
    }
    return flow;
  };

  const flowPass1 = accumulateTraffic((seg) => seg.length);
  const nonZero1 = Array.from(flowPass1).filter((v) => v > 0).sort((a, b) => a - b);
  const p85 = nonZero1.length > 0 ? nonZero1[Math.floor(nonZero1.length * 0.85)]! : 1;

  const flowPass2 = accumulateTraffic((seg) => {
    const norm = Math.min(1.0, (flowPass1[seg.id] ?? 0) / Math.max(1e-3, p85));
    return seg.length / (1.0 + 0.65 * norm);
  });

  const positiveFlows = Array.from(flowPass2).filter((v) => v > 0).sort((a, b) => a - b);
  const highwayCutoff =
    positiveFlows.length > 0 ? positiveFlows[Math.floor(positiveFlows.length * 0.80)]! : Infinity;
  const avenueCutoff =
    positiveFlows.length > 0 ? positiveFlows[Math.floor(positiveFlows.length * 0.45)]! : Infinity;

  for (let i = 0; i < roadSegments.length; i++) {
    const seg = roadSegments[i]!;
    const f = flowPass2[i] ?? 0;
    seg.trafficFlow = Math.round(f * 10) / 10;
    if (seg.tier === "highway" || seg.bridge !== null || (f > 0 && f >= highwayCutoff)) {
      seg.tier = "highway";
      seg.width = 5.6;
    } else if ((f > 0 && f >= avenueCutoff) || seg.zoneHint === "guild") {
      seg.tier = "avenue";
      seg.width = 4.4;
    } else {
      seg.tier = "street";
      seg.width = 3.4;
    }
  }

  // Smooth 1-hop highway continuity
  const highwayDeg = new Int32Array(roadNodes.length);
  for (const seg of roadSegments) {
    if (seg.tier === "highway") {
      highwayDeg[seg.u]!++;
      highwayDeg[seg.v]!++;
    }
  }
  for (const seg of roadSegments) {
    if (
      seg.tier !== "highway" &&
      (seg.trafficFlow ?? 0) >= avenueCutoff * 0.85 &&
      highwayDeg[seg.u]! > 0 &&
      highwayDeg[seg.v]! > 0
    ) {
      seg.tier = "highway";
      seg.width = 5.6;
    }
  }

  // Emit authentic countryside packed-earth `"lane"` dirt tracks radiating cleanly from outer perimeter street nodes into the surrounding valley!
  const outerLaneNodes: number[] = [];
  for (let i = 0; i < roadNodes.length; i++) {
    const rn = roadNodes[i]!;
    if (coastal && i >= urbanNodeCount) continue;
    if (rn.segments.length !== 2 && rn.segments.length !== 3) continue;
    const d = Math.hypot(rn.x, rn.z);
    if (d < 56 || isInRiver(rn.x, rn.z, 18.0)) continue;
    // Outermost nodes along perimeter
    let hasFurtherOut = false;
    for (const nbId of rn.neighbors) {
      const nb = roadNodes[nbId]!;
      if (Math.hypot(nb.x, nb.z) > d + 8.0) { hasFurtherOut = true; break; }
    }
    if (!hasFurtherOut) outerLaneNodes.push(i);
  }
  const laneStep = Math.max(1, Math.floor(outerLaneNodes.length / 18));
  for (let k = 0; k < outerLaneNodes.length; k += laneStep) {
    const srcId = outerLaneNodes[k]!;
    const src = roadNodes[srcId]!;
    const dist = Math.hypot(src.x, src.z) || 1;
    const ox = src.x / dist;
    const oz = src.z / dist;
    const spurLen = 22.0 + hash01(srcId * 43 + 7) * 18.0;
    const tx = src.x + ox * spurLen;
    const tz = src.z + oz * spurLen;
    if (isInRiver(tx, tz, 14.0) || isInRiver((src.x + tx) * 0.5, (src.z + tz) * 0.5, 14.0)) continue;
    if (coastal && (!dryCrossing(src, { x: tx, z: tz }) || tz > roadZ - 8)) continue;
    const endId = getOrAddNode(tx, tz, -1);
    if (endId !== srcId) {
      addUnifiedSeg(srcId, endId, "lane", 2.1, -1, null, "rural");
    }
  }

  for (const rn of roadNodes) {
    rn.isHighway = rn.segments.some((sid) => roadSegments[sid]?.tier === "highway");
  }

  // 5. POST-EMERGENCE VORONOI-OWNED CURB-SNAPPED ZoneBlock PARCELS + DEDICATED `megaSlot` FOOTPRINTS!
  const roadOBBs: OBB2D[] = [];
  const roadSegGrid = new SegmentSpatialGrid(24);
  for (let i = 0; i < roadSegments.length; i++) {
    const seg = roadSegments[i]!;
    const nu = roadNodes[seg.u]!;
    const nv = roadNodes[seg.v]!;
    const cw = curbWidthForTier(seg.tier);
    const ro = segmentToOBB(nu.x, nu.z, nv.x, nv.z, seg.width + cw * 2 + 0.3, 0.2);
    roadOBBs.push(ro);
    roadSegGrid.insert(i, nu.x, nu.z, nv.x, nv.z, seg.width * 0.5 + cw + 1.0);
  }
  const packedRoadOBBs = packObbTable(roadOBBs);

  const junctionDiscs = computePavedJunctionCircles(roadNodes, roadSegments);
  const juncGrid = new SegmentSpatialGrid(24);
  for (let jid = 0; jid < junctionDiscs.length; jid++) {
    const jd = junctionDiscs[jid]!;
    juncGrid.insert(jid, jd.x, jd.z, jd.x, jd.z, jd.r + 1.0);
  }

  const maxClearNear = (wx: number, wz: number, fallbackHalf: number): number => {
    let maxC = fallbackHalf;
    const near = roadSegGrid.query(wx, wz, wx, wz, 4.5);
    for (let k = 0; k < near.length; k++) {
      const seg = roadSegments[near[k]!]!;
      const nu = roadNodes[seg.u]!;
      const nv = roadNodes[seg.v]!;
      if (pointToSegmentDistSq(wx, wz, nu.x, nu.z, nv.x, nv.z) < 4.2 * 4.2) {
        const c = seg.width * 0.5 + curbWidthForTier(seg.tier);
        if (c > maxC) maxC = c;
      }
    }
    return maxC;
  };

  const allParcels: ZoneParcel[] = [];
  const districtParcels: ZoneParcel[][] = nodes.map(() => []);
  let acceptedPacked = new Float32Array(256 * 8);
  let acceptedCount = 0;
  const parcelGrid = new SegmentSpatialGrid(24);
  const cityBlocks: CityBlockInfo[] = [];

  const tryPlaceParcel = (cand: ZoneParcel): boolean => {
    const maxHalf = Math.max(cand.width, cand.depth) * 0.5;
    if (isInRiver(cand.x, cand.z, maxHalf + 3.0)) return false;
    // Never encroach onto the seeded inland 2×2 Royal Citadel Forum courtyard!
    if (
      cand.x + maxHalf > forumMinX - 0.5 &&
      cand.x - maxHalf < forumMaxX + 0.5 &&
      cand.z + maxHalf > forumMinZ - 0.5 &&
      cand.z - maxHalf < forumMaxZ + 0.5
    ) {
      return false;
    }

    const halfW = cand.width * 0.5;
    const halfD = cand.depth * 0.5;
    const obbRad = Math.hypot(halfW, halfD);
    const acx = Math.cos(cand.yaw);
    const asx = Math.sin(cand.yaw);

    const roadAw = halfW + 0.04;
    const roadAd = halfD + 0.04;
    const roadRaBound = Math.hypot(roadAw, roadAd);
    const nearRoads = roadSegGrid.query(cand.x, cand.z, cand.x, cand.z, obbRad + 0.4);
    for (let k = 0; k < nearRoads.length; k++) {
      if (overlapsPackedObbAt(cand.x, cand.z, acx, asx, roadAw, roadAd, roadRaBound, packedRoadOBBs, nearRoads[k]!)) {
        return false;
      }
    }

    const obb: OBB2D = {
      x: cand.x,
      z: cand.z,
      yaw: cand.yaw,
      halfW,
      halfD,
    };
    const nearJuncs = juncGrid.query(cand.x, cand.z, cand.x, cand.z, obbRad + 0.4);
    for (let k = 0; k < nearJuncs.length; k++) {
      const jd = junctionDiscs[nearJuncs[k]!]!;
      if (obbIntersectsCircle(obb, jd.x, jd.z, jd.r, 0.04)) return false;
    }

    const parcelAw = halfW + 0.12;
    const parcelAd = halfD + 0.12;
    const parcelRaBound = Math.hypot(parcelAw, parcelAd);
    const nearParcels = parcelGrid.query(cand.x, cand.z, cand.x, cand.z, obbRad + 0.4);
    for (let k = 0; k < nearParcels.length; k++) {
      if (overlapsPackedObbAt(cand.x, cand.z, acx, asx, parcelAw, parcelAd, parcelRaBound, acceptedPacked, nearParcels[k]!)) {
        return false;
      }
    }

    const pid = acceptedCount++;
    if (acceptedCount * 8 > acceptedPacked.length) {
      const grown = new Float32Array(acceptedPacked.length * 2);
      grown.set(acceptedPacked);
      acceptedPacked = grown;
    }
    const base = pid * 8;
    acceptedPacked[base] = cand.x;
    acceptedPacked[base + 1] = cand.z;
    acceptedPacked[base + 2] = acx;
    acceptedPacked[base + 3] = asx;
    acceptedPacked[base + 4] = halfW;
    acceptedPacked[base + 5] = halfD;
    acceptedPacked[base + 6] = obbRad;
    parcelGrid.insert(pid, cand.x, cand.z, cand.x, cand.z, obbRad + 0.4);
    allParcels.push(cand);
    districtParcels[cand.districtIndex]!.push(cand);
    return true;
  };

  // Walk ALL active Voronoi city blocks (sorted closest to Guild Squares first so inner cores get highest priority!)
  const sortedBlocks = Array.from(activeBlockMap.values()).sort(
    (a, b) => a.distFromGuild - b.distFromGuild || a.bx - b.bx || a.bz - b.bz,
  );

  const WORKSHOP_ROLES: readonly BuildingRole[] = ["bakery", "weavery", "kiln", "joinery", "winery"];
  const EXTRACTOR_ROLES: readonly BuildingRole[] = ["farm", "flax field", "clay pit", "woodlot"];

  for (const blk of sortedBlocks) {
    const owner = nodes[blk.ownerIdx]!;
    const x0 = gridLineX(blk.bx);
    const x1 = gridLineX(blk.bx + 1);
    const z0 = gridLineZ(blk.bz);
    const z1 = gridLineZ(blk.bz + 1);
    const cx = (x0 + x1) * 0.5;
    const cz = (z0 + z1) * 0.5;

    // Query ACTUAL finalized curb offsets on all 4 bounding sides of this block!
    const clearN = maxClearNear(cx, z0, 1.61);
    const clearS = maxClearNear(cx, z1, 1.61);
    const clearW = maxClearNear(x0, cz, 1.61);
    const clearE = maxClearNear(x1, cz, 1.61);

    const innerMinX = x0 + clearW + 0.35;
    const innerMaxX = x1 - clearE - 0.35;
    const innerMinZ = z0 + clearN + 0.35;
    const innerMaxZ = z1 - clearS - 0.35;
    const innerW = innerMaxX - innerMinX;
    const innerD = innerMaxZ - innerMinZ;
    if (innerW < 10.0 || innerD < 9.0) continue;

    cityBlocks.push({
      districtIndex: blk.ownerIdx,
      x: (innerMinX + innerMaxX) * 0.5,
      z: (innerMinZ + innerMaxZ) * 0.5,
      width: innerW,
      depth: innerD,
      isCivicPlaza: blk.isCivicPlaza,
      distFromGuild: blk.distFromGuild,
    });

    const addWorldParcel = (
      zone: ParcelZone,
      roleHint: BuildingRole | undefined,
      wx: number,
      wz: number,
      yaw: number,
      width: number,
      depth: number,
      priority: number,
      megaSlot = false,
    ) => {
      const loc = worldToTownLocal(owner, wx, wz);
      tryPlaceParcel({
        districtIndex: blk.ownerIdx,
        zone,
        roleHint,
        megaSlot,
        distFromGuild: Math.hypot(wx - owner.x, wz - owner.z),
        x: wx,
        z: wz,
        lx: loc.x,
        lz: loc.z,
        yaw,
        localRotY: yaw - owner.rotY,
        width,
        depth,
        priority,
      });
    };

    // Case 1: Agent Guild Civic Superblock (Guild Hall centerpiece + flanking residential/workshop frontage!)
    if (blk.isCivicPlaza) {
      const guildW = Math.min(9.2, innerW - 3.0);
      const guildD = Math.min(8.2, innerD - 3.6);
      const shiftZ = owner.rotY === 0 ? -1.4 : 1.4;
      addWorldParcel("guild", "guild hall", cx, cz + shiftZ, owner.rotY, guildW, guildD, 100, true);
      continue;
    }

    // Relative block offset `(dbx, dbz)` from owner's Guild Civic Square determines coherent urban zoning!
    const dbx = blk.bx - placed[blk.ownerIdx]!.bx;
    const dbz = blk.bz - placed[blk.ownerIdx]!.bz;
    const manhattan = Math.abs(dbx) + Math.abs(dbz);

    // Block directly North (or South) of Civic Square -> Prime Residential + Great House + Residential MegaSlot!
    if (dbx === 0 && Math.abs(dbz) === 1) {
      // Great House or Mega Residential anchor in center-north of block, flanked by shoulder-to-shoulder houses!
      const megaZ = innerMinZ + 3.4;
      addWorldParcel("residential", "great house", cx, megaZ, Math.PI, 6.6, 6.2, 92, true);
      // Flanking houses on North curb
      const sideXOff = Math.min(7.2, innerW * 0.5 - 2.6);
      addWorldParcel("residential", "house", cx - sideXOff, innerMinZ + 2.45, Math.PI, 4.9, 4.5, 84, false);
      addWorldParcel("residential", "house", cx + sideXOff, innerMinZ + 2.45, Math.PI, 4.9, 4.5, 84, false);
      // Full shoulder-to-shoulder row of 3–4 houses along South curb facing the Guild Civic Square!
      const southZ = innerMaxZ - 2.45;
      for (const ox of [-7.6, -2.55, 2.55, 7.6]) {
        if (cx + ox - 2.45 >= innerMinX && cx + ox + 2.45 <= innerMaxX) {
          addWorldParcel("residential", "house", cx + ox, southZ, 0.0, 4.85, 4.5, 86, false);
        }
      }
      continue;
    }

    // Blocks directly East or West of Civic Square -> Prime Artisan Workshop Block + Workshop MegaSlot!
    if (Math.abs(dbx) === 1 && dbz === 0) {
      const rolesOrder = dbx > 0
        ? (["bakery", "kiln", "winery", "bakery"] as const)
        : (["weavery", "joinery", "winery", "weavery"] as const);
      // Prime 2×2 MegaSlot workshop lot on inner side nearest Guild Square + 2–3 standard workshops!
      const megaX = dbx > 0 ? innerMinX + 3.5 : innerMaxX - 3.5;
      const otherX = dbx > 0 ? innerMaxX - 3.3 : innerMinX + 3.3;
      const rowN = innerMinZ + 3.1;
      const rowS = innerMaxZ - 3.1;
      addWorldParcel("workshop", rolesOrder[0], megaX, rowS, 0.0, 6.5, 6.0, 82, true);
      addWorldParcel("workshop", rolesOrder[1], megaX, rowN, Math.PI, 6.2, 5.6, 80, false);
      addWorldParcel("workshop", rolesOrder[2], otherX, rowS, 0.0, 6.0, 5.6, 78, false);
      addWorldParcel("workshop", rolesOrder[3], otherX, rowN, Math.PI, 6.0, 5.6, 76, false);
      continue;
    }

    // Diagonal Corner Blocks (`|dbx| === 1 && |dbz| === 1`) -> Mixed MegaSlot + Dense Residential / Rural Extractor Frontage!
    if (Math.abs(dbx) === 1 && Math.abs(dbz) === 1) {
      const extRole = EXTRACTOR_ROLES[((dbx > 0 ? 0 : 1) + (dbz > 0 ? 0 : 2)) % 4]!;
      const wsRole = WORKSHOP_ROLES[(blk.ownerIdx + (dbx > 0 ? 0 : 2) + (dbz > 0 ? 1 : 0)) % 5]!;
      const nearX = dbx > 0 ? innerMinX + 3.5 : innerMaxX - 3.5;
      const farX = dbx > 0 ? innerMaxX - 3.5 : innerMinX + 3.5;
      const rowN = innerMinZ + 3.1;
      const rowS = innerMaxZ - 3.1;
      // Prime MegaSlot (extractor or residential!) on outer side + dense curb-snapped houses & workshop!
      addWorldParcel("rural", extRole, farX, dbz > 0 ? rowS : rowN, dbz > 0 ? 0.0 : Math.PI, 6.6, 6.0, 74, true);
      addWorldParcel("workshop", wsRole, nearX, dbz > 0 ? rowN : rowS, dbz > 0 ? Math.PI : 0.0, 6.0, 5.4, 72, false);
      // Fill opposite curb with shoulder-to-shoulder Mediterranean houses!
      const houseRowZ = dbz > 0 ? innerMaxZ - 2.4 : innerMinZ + 2.4;
      const houseYaw = dbz > 0 ? 0.0 : Math.PI;
      for (const ox of [-7.5, -2.5, 2.5, 7.5]) {
        if (cx + ox - 2.4 >= innerMinX && cx + ox + 2.4 <= innerMaxX) {
          addWorldParcel("residential", "house", cx + ox, houseRowZ, houseYaw, 4.8, 4.4, 68, false);
        }
      }
      continue;
    }

    // ALL Outer & Inter-District Infill Blocks (`manhattan >= 2`):
    // Pack BOTH North & South curbs shoulder-to-shoulder so Day 100 (`72.4k` buildings) fills the ENTIRE valley seamlessly!
    const blockHash = Math.abs(blk.bx * 31 + blk.bz * 73 + blk.ownerIdx * 17);
    const isRuralBand = manhattan >= 3 && blockHash % 3 === 0;
    const isWorkshopBand = !isRuralBand && blockHash % 4 === 1;

    if (isRuralBand) {
      const extA = EXTRACTOR_ROLES[blockHash % 4]!;
      const extB = EXTRACTOR_ROLES[(blockHash + 1) % 4]!;
      const rowN = innerMinZ + 3.3;
      const rowS = innerMaxZ - 3.3;
      const colW = innerMinX + 3.8;
      const colE = innerMaxX - 3.8;
      addWorldParcel("rural", extA, colW, rowS, 0.0, 6.6, 6.0, 58, true);
      addWorldParcel("rural", extB, colE, rowS, 0.0, 6.6, 6.0, 56, false);
      addWorldParcel("rural", EXTRACTOR_ROLES[(blockHash + 2) % 4]!, colW, rowN, Math.PI, 6.6, 6.0, 54, false);
      addWorldParcel("rural", EXTRACTOR_ROLES[(blockHash + 3) % 4]!, colE, rowN, Math.PI, 6.6, 6.0, 52, false);
    } else if (isWorkshopBand) {
      const rowN = innerMinZ + 3.0;
      const rowS = innerMaxZ - 3.0;
      const colW = innerMinX + 3.6;
      const colE = innerMaxX - 3.6;
      addWorldParcel("workshop", WORKSHOP_ROLES[blockHash % 5]!, colW, rowS, 0.0, 6.4, 5.8, 62, true);
      addWorldParcel("workshop", WORKSHOP_ROLES[(blockHash + 1) % 5]!, colE, rowS, 0.0, 6.0, 5.4, 60, false);
      addWorldParcel("workshop", WORKSHOP_ROLES[(blockHash + 2) % 5]!, colW, rowN, Math.PI, 6.0, 5.4, 58, false);
      addWorldParcel("workshop", WORKSHOP_ROLES[(blockHash + 3) % 5]!, colE, rowN, Math.PI, 6.0, 5.4, 56, false);
    } else {
      // Dense *Caesar IV* Residential City Block: optional corner MegaSlot + 2 full street rows + inner courtyard infill!
      const allowMega = blockHash % 2 === 0;
      const northZ = innerMinZ + 2.4;
      const southZ = innerMaxZ - 2.4;
      if (allowMega) {
        addWorldParcel("residential", "house", innerMinX + 3.5, innerMinZ + 3.2, Math.PI, 6.5, 6.0, 64, true);
      }
      for (const ox of [-7.6, -2.55, 2.55, 7.6]) {
        if (cx + ox - 2.4 >= innerMinX && cx + ox + 2.4 <= innerMaxX) {
          addWorldParcel("residential", "house", cx + ox, southZ, 0.0, 4.8, 4.4, 60, false);
          addWorldParcel("residential", "house", cx + ox, northZ, Math.PI, 4.8, 4.4, 58, false);
        }
      }
    }

    // Inner-block courtyard townhouse infill (lower priority = 42 -> fills ONLY after street curbs on Day 68-100 metropolis!)
    if (innerD >= 13.5 && innerW >= 14.0) {
      const midZ = (innerMinZ + innerMaxZ) * 0.5;
      for (const ox of [-6.8, -1.7, 3.4, 7.8]) {
        if (cx + ox - 2.2 >= innerMinX && cx + ox + 2.2 <= innerMaxX) {
          addWorldParcel("residential", "house", cx + ox, midZ, ox < 0 ? 0.0 : Math.PI, 4.4, 4.0, 42, false);
        }
      }
    }
  }

  // Sort every district's Voronoi parcels by concentric ring outward, filling street frontages BEFORE inner courtyards!
  for (let i = 1; i < districtParcels.length; i++) {
    districtParcels[i]!.sort(
      (a, b) =>
        Math.floor(a.distFromGuild / 26) - Math.floor(b.distFromGuild / 26) ||
        b.priority - a.priority ||
        a.distFromGuild - b.distFromGuild,
    );
  }

  // The coastal road and rural spurs belong to the outer extent. Counting the
  // east road in the input to R would require R >= 1.3 R + 46.
  let cityExtentRadius = 115;
  let outerRoadRadius = 0;
  for (const rn of roadNodes) {
    const d = Math.hypot(rn.x, rn.z) + 8.0;
    outerRoadRadius = Math.max(outerRoadRadius, d);
    if (coastal && rn.id >= urbanNodeCount) continue;
    if (d > cityExtentRadius) cityExtentRadius = d;
  }
  for (const p of allParcels) {
    const d = Math.hypot(p.x, p.z) + Math.hypot(p.width, p.depth) * 0.5 + 4.0;
    if (d > cityExtentRadius) cityExtentRadius = d;
  }
  for (const n of nodes) {
    const d = Math.hypot(n.x, n.z) + (coastal ? CITY_TOWN.territoryRadius : 26);
    if (d > cityExtentRadius) cityExtentRadius = d;
  }
  if (coastal && cityExtentRadius > plan.R) {
    return solveGraph(seats, seed, coastalPlan(seats.length, CITY_TOWN.territoryRadius, seed, cityExtentRadius));
  }
  const outerRadius = Math.max(cityExtentRadius, outerRoadRadius);

  // 7. Derive Backward-Compatible Views from the Unified Planar RoadGraph
  const highwayVertices: HighwayVertex[] = roadNodes.map((rn) => ({
    id: rn.id,
    x: rn.x,
    z: rn.z,
    edges: [...rn.segments],
    neighbors: [...rn.neighbors],
  }));

  const highways: HighwayEdge[] = [];
  const localStreets: LocalStreetSegment[] = [];

  for (const seg of roadSegments) {
    const nu = roadNodes[seg.u]!;
    const nv = roadNodes[seg.v]!;
    if (seg.tier === "highway") {
      highways.push({
        id: seg.id,
        u: seg.u,
        v: seg.v,
        ux: nu.x,
        uz: nu.z,
        vx: nv.x,
        vz: nv.z,
        midX: (nu.x + nv.x) * 0.5,
        midZ: (nu.z + nv.z) * 0.5,
        angle: seg.angle,
        length: seg.length,
        shared: true,
        arterial: true,
        bridge: seg.bridge,
      });
    } else if (seg.tier !== "lane") {
      localStreets.push({
        nodeIndex: seg.districtIndex,
        ax: nu.x,
        az: nu.z,
        bx: nv.x,
        bz: nv.z,
        width: seg.width,
        angle: seg.angle,
        length: seg.length,
      });
    }
  }

  const graph = {
    seed,
    castleForum,
    nodes,
    byId,
    byCoord,
    roadNodes,
    roadSegments,
    zoneParcels: allParcels,
    districtParcels,
    cityBlocks,
    highwayVertices,
    highways,
    localStreets,
    roads: highways,
    bridges,
    harborPos: { x: harborX, z: harborZ },
    harborVertexId,
    outerRadius,
    cityExtentRadius,
  };
  graphPlans.set(graph, plan);
  return graph;
}

// ---------------------------------------------------------------- ALL-ROAD Cities: Skylines Pathfinding!

export function findUnifiedRoadNodePath(
  graph: CityRoadGraph,
  startNodeId: number,
  goalNodeId: number,
): number[] {
  const n = graph.roadNodes.length;
  if (n === 0 || startNodeId < 0 || startNodeId >= n || goalNodeId < 0 || goalNodeId >= n) return [];
  if (startNodeId === goalNodeId) return [startNodeId];

  const dist = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const heap = new MinHeap<number>();

  dist[startNodeId] = 0;
  heap.push(0, startNodeId);

  while (heap.size > 0) {
    const [cost, cur] = heap.pop();
    if (cost > dist[cur]!) continue;
    if (cur === goalNodeId) break;

    const rn = graph.roadNodes[cur]!;
    for (let i = 0; i < rn.segments.length; i++) {
      const seg = graph.roadSegments[rn.segments[i]!]!;
      if (seg.tier === "lane") continue;
      const next = seg.u === cur ? seg.v : seg.u;
      const tierMult = seg.tier === "highway" ? 0.60 : seg.tier === "avenue" ? 0.95 : 1.25;
      const nextCost = cost + seg.length * tierMult;
      if (nextCost < dist[next]!) {
        dist[next] = nextCost;
        prev[next] = cur;
        heap.push(nextCost, next);
      }
    }
  }

  if (prev[goalNodeId] === -1) return [];
  const path: number[] = [];
  let cur = goalNodeId;
  while (cur !== -1) {
    path.push(cur);
    cur = prev[cur]!;
  }
  path.reverse();
  return path;
}

/**
 * Round sharp polyline intersection corners with smooth quadratic Bézier fillets so carts,
 * horseback gift riders & sidewalk walkers glide smoothly around 90° corners with continuous
 * tangent yaw (ZERO instant 90° yaw snapping or inner-curb cutting!).
 */
export function smoothRoadPolyline(points: readonly Point2D[], cornerRadius = 2.6, subdivisions = 4): Point2D[] {
  if (points.length < 3) return points.map((p) => ({ x: p.x, z: p.z }));
  const out: Point2D[] = [{ x: points[0]!.x, z: points[0]!.z }];

  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1]!;
    const cur = points[i]!;
    const next = points[i + 1]!;
    const dx1 = cur.x - prev.x;
    const dz1 = cur.z - prev.z;
    const dx2 = next.x - cur.x;
    const dz2 = next.z - cur.z;
    const len1 = Math.hypot(dx1, dz1);
    const len2 = Math.hypot(dx2, dz2);
    if (len1 < 0.4 || len2 < 0.4) {
      out.push({ x: cur.x, z: cur.z });
      continue;
    }
    const ux1 = dx1 / len1;
    const uz1 = dz1 / len1;
    const ux2 = dx2 / len2;
    const uz2 = dz2 / len2;
    const dot = ux1 * ux2 + uz1 * uz2;
    if (dot > 0.978) {
      out.push({ x: cur.x, z: cur.z });
      continue;
    }
    const r = Math.min(cornerRadius, len1 * 0.38, len2 * 0.38);
    const p0x = cur.x - ux1 * r;
    const p0z = cur.z - uz1 * r;
    const p2x = cur.x + ux2 * r;
    const p2z = cur.z + uz2 * r;

    for (let s = 0; s <= subdivisions; s++) {
      const t = s / subdivisions;
      const mt = 1 - t;
      const bx = mt * mt * p0x + 2 * mt * t * cur.x + t * t * p2x;
      const bz = mt * mt * p0z + 2 * mt * t * cur.z + t * t * p2z;
      const last = out[out.length - 1]!;
      if (Math.hypot(bx - last.x, bz - last.z) > 0.15) {
        out.push({ x: bx, z: bz });
      }
    }
  }

  const end = points[points.length - 1]!;
  const last = out[out.length - 1]!;
  if (Math.hypot(end.x - last.x, end.z - last.z) > 0.15) {
    out.push({ x: end.x, z: end.z });
  }
  return out;
}

export function findSeatRoadPath(
  graph: CityRoadGraph,
  fromId: string,
  toId: string,
  laneOffset = 0,
): Point2D[] {
  const resolveNode = (id: string) => (id === "harbor" ? 0 : graph.byId.get(id) ?? -1);
  const startIdx = resolveNode(fromId);
  const goalIdx = resolveNode(toId);
  if (startIdx < 0 || goalIdx < 0) return [];

  const startNode = graph.nodes[startIdx]!;
  const goalNode = graph.nodes[goalIdx]!;

  if (fromId === toId) return [{ x: startNode.gateX, z: startNode.gateZ }];

  const startRoadId = fromId === "harbor" ? graph.harborVertexId : startNode.civicRoadNodeId;
  const goalRoadId = toId === "harbor" ? graph.harborVertexId : goalNode.civicRoadNodeId;

  const nodePath = findUnifiedRoadNodePath(graph, startRoadId, goalRoadId);
  if (nodePath.length === 0) return [];

  // Start & end STRICTLY on road curb nodes (NEVER push `(node.x, node.z)` inside Guild Halls, Apex Ziggurats, Castle walls, or Harbor warehouse!)
  const raw: Point2D[] = [];
  if (fromId === "harbor") {
    const hStart = graph.roadNodes[startRoadId];
    if (hStart) raw.push({ x: hStart.x - 0.9, z: hStart.z });
  }

  for (const nid of nodePath) {
    const rn = graph.roadNodes[nid]!;
    const last = raw[raw.length - 1];
    if (!last || Math.hypot(rn.x - last.x, rn.z - last.z) > 0.35) {
      raw.push({ x: rn.x, z: rn.z });
    }
  }

  if (toId === "harbor") {
    const hRoad = graph.roadNodes[goalRoadId];
    if (hRoad) {
      const hx = hRoad.x - 0.9;
      const hz = hRoad.z;
      const last = raw[raw.length - 1];
      if (!last || Math.hypot(hx - last.x, hz - last.z) > 0.3) {
        raw.push({ x: hx, z: hz });
      }
    }
  }

  if (raw.length < 2) {
    const rn = graph.roadNodes[startRoadId];
    if (rn) raw.push({ x: rn.x + 1.5, z: rn.z });
  }

  // Compute per-segment lane offset clamped strictly inside each street's half-width BEFORE Bézier corner filleting!
  // Prevents curb overhang on 3.2u local streets (P0 #6) AND prevents inner left-turn self-intersection (P1 #4)!
  const segHalfWidthBetween = (uId: number, vId: number): number => {
    const rn = graph.roadNodes[uId];
    if (!rn) return 1.6;
    for (let k = 0; k < rn.segments.length; k++) {
      const seg = graph.roadSegments[rn.segments[k]!]!;
      if ((seg.u === uId && seg.v === vId) || (seg.u === vId && seg.v === uId)) {
        return seg.width * 0.5;
      }
    }
    return 1.6;
  };

  if (Math.abs(laneOffset) < 1e-4 || raw.length < 2) {
    return smoothRoadPolyline(raw, 2.75, 4);
  }

  const offsetSign = Math.sign(laneOffset);
  const absReqLane = Math.abs(laneOffset);
  const preOffset: Point2D[] = [];

  for (let i = 0; i < raw.length; i++) {
    const p = raw[i]!;
    const prev = raw[Math.max(0, i - 1)]!;
    const next = raw[Math.min(raw.length - 1, i + 1)]!;
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len;
    const nz = dx / len;
    // Clamp lane offset strictly inside carriageway (`segHw - 0.72` -> zero curb overhang on 3.2u local streets!)
    const nodeIdxA = Math.min(nodePath.length - 1, Math.max(0, i - (fromId === "harbor" ? 1 : 0)));
    const nodeIdxB = Math.min(nodePath.length - 1, nodeIdxA + 1);
    const segHw =
      nodeIdxA !== nodeIdxB ? segHalfWidthBetween(nodePath[nodeIdxA]!, nodePath[nodeIdxB]!) : 1.6;
    const effLane = Math.min(absReqLane, Math.max(0.32, segHw - 0.72)) * offsetSign;
    preOffset.push({ x: p.x + nx * effLane, z: p.z + nz * effLane });
  }

  return smoothRoadPolyline(preOffset, 2.85, 4);
}

export const findRoadPath = findSeatRoadPath;

export function pickHexIdAt(graph: CityRoadGraph, x: number, z: number): string | null {
  let bestId: string | null = null;
  let bestDistSq = (CITY_TOWN.territoryRadius + 16) ** 2;
  for (const node of graph.nodes) {
    const dx = x - node.x;
    const dz = z - node.z;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestId = node.id;
    }
  }
  return bestId;
}

const _polylineCumCache = new WeakMap<readonly Point2D[], Float32Array>();

function getPolylineCumLengths(points: readonly Point2D[]): Float32Array {
  let cum = _polylineCumCache.get(points);
  if (cum && cum.length === points.length) return cum;
  cum = new Float32Array(points.length);
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    total += Math.hypot(b.x - a.x, b.z - a.z);
    cum[i] = total;
  }
  _polylineCumCache.set(points, cum);
  return cum;
}

function sampleAtDist(points: readonly Point2D[], cum: Float32Array, dist: number): { x: number; z: number; segIdx: number } {
  const n = points.length;
  const total = cum[n - 1] ?? 0;
  if (total <= 1e-6) return { x: points[0]!.x, z: points[0]!.z, segIdx: 0 };
  const d = Math.max(0, Math.min(total, dist));
  // Binary search for segment containing `d` (`O(log n)`)
  let lo = 0;
  let hi = n - 2;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid + 1]! < d) lo = mid + 1;
    else hi = mid;
  }
  const a = points[lo]!;
  const b = points[lo + 1]!;
  const leg = cum[lo + 1]! - cum[lo]!;
  const f = leg > 1e-6 ? Math.max(0, Math.min(1, (d - cum[lo]!) / leg)) : 0;
  return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, segIdx: lo };
}

export function samplePolyline(points: readonly Point2D[], t: number): { x: number; z: number; yaw: number } {
  if (points.length < 2) return { x: points[0]?.x ?? 0, z: points[0]?.z ?? 0, yaw: 0 };
  const cum = getPolylineCumLengths(points);
  const total = cum[points.length - 1] ?? 0;
  const clamped = Math.max(0, Math.min(1, t));
  const dist = clamped * total;
  const p = sampleAtDist(points, cum, dist);
  // Look-ahead tangent (`+1.1u` along arc, falling back to `-1.1u` near path end) for silky smooth corner yaw!
  const look = Math.min(1.1, total * 0.25);
  let dx = 0;
  let dz = 0;
  if (dist + look <= total) {
    const p2 = sampleAtDist(points, cum, dist + look);
    dx = p2.x - p.x;
    dz = p2.z - p.z;
  } else if (dist - look >= 0) {
    const p0 = sampleAtDist(points, cum, dist - look);
    dx = p.x - p0.x;
    dz = p.z - p0.z;
  }
  if (dx * dx + dz * dz < 1e-8) {
    const a = points[p.segIdx]!;
    const b = points[Math.min(points.length - 1, p.segIdx + 1)]!;
    dx = b.x - a.x;
    dz = b.z - a.z;
  }
  return { x: p.x, z: p.z, yaw: Math.atan2(dx, dz) };
}

// ---------------------------------------------------------------- Canonical Role Slot Reference

export interface RoleSlotSpec {
  lx: number;
  lz: number;
  rotY: number;
  radius: number;
}

export const ROLE_SLOTS: Record<BuildingRole, readonly RoleSlotSpec[]> = {
  "guild hall": [{ lx: 0.0, lz: -1.4, rotY: 0.0, radius: 4.5 }],
  "great house": [{ lx: 0.0, lz: -22.0, rotY: Math.PI, radius: 3.3 }],
  house: [
    { lx: -7.6, lz: -16.0, rotY: 0.0, radius: 2.4 },
    { lx: -2.55, lz: -16.0, rotY: 0.0, radius: 2.4 },
    { lx: 2.55, lz: -16.0, rotY: 0.0, radius: 2.4 },
    { lx: 7.6, lz: -16.0, rotY: 0.0, radius: 2.4 },
  ],
  bakery: [{ lx: 22.0, lz: 4.0, rotY: 0.0, radius: 3.0 }],
  kiln: [{ lx: 22.0, lz: -4.0, rotY: Math.PI, radius: 3.0 }],
  weavery: [{ lx: -22.0, lz: 4.0, rotY: 0.0, radius: 3.0 }],
  joinery: [{ lx: -22.0, lz: -4.0, rotY: Math.PI, radius: 3.0 }],
  winery: [{ lx: 28.0, lz: 4.0, rotY: 0.0, radius: 3.0 }],
  farm: [{ lx: 26.0, lz: 22.0, rotY: 0.0, radius: 3.3 }],
  "flax field": [{ lx: -26.0, lz: 22.0, rotY: 0.0, radius: 3.3 }],
  "clay pit": [{ lx: 26.0, lz: -22.0, rotY: Math.PI, radius: 3.3 }],
  woodlot: [{ lx: -26.0, lz: -22.0, rotY: Math.PI, radius: 3.3 }],
};
