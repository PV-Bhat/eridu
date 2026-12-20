import {
  BufferAttribute,
  BufferGeometry,
  Mesh,
  MeshStandardMaterial,
  type Material,
} from "three";
import type { RoadAppearanceId } from "./types";

export type ConcreteRoadAppearanceId = Exclude<RoadAppearanceId, "auto">;

/**
 * Project Eridu — Round 8 Cities: Skylines Arbitrary-Angle Filleted Road, Curb & Dirt-Lane Mesh Builder
 *
 * Pure, unit-tested 3D geometry generator for ONE unified planar road graph (`RoadNode` + `RoadSegment`):
 *   - Supports 4 emergent road tiers:
 *       1. "highway" (`width 5.0`, `roadHighwayMat`, raised 0.56u limestone curbs)
 *       2. "avenue"  (`width 3.4`, `roadLocalMat`,   raised 0.42u limestone curbs)
 *       3. "street"  (`width 2.5`, `roadLocalMat`,   raised 0.36u limestone curbs)
 *       4. "lane"    (`width 2.0`, `roadDirtMat`,    flush rural farm track, no tall curb)
 *   - Supports ANY intersection degree (1 cul-de-sac, 2 bend, 3 T/Y, 4 X, 5+ star) at ANY angle.
 *   - Sorts incident arms radially, computes exact adjacent curb-line intersections, trims every
 *     road ribbon cleanly back to `trimU` / `trimV` (ZERO overlapping sticks, ZERO Z-fighting!),
 *     and generates a star-shaped continuous paved junction polygon with smooth quadratic Bézier
 *     filleted curb corners joining every pair of adjacent arms.
 *   - Merges the ENTIRE city road network into static `BufferGeometry` meshes (constant O(1) draw
 *     calls even at N = 100!).
 */

export type RoadTier = "highway" | "avenue" | "street" | "lane";

export interface RoadBridgeSpan {
  x: number;
  z: number;
  angle: number;
  span: number;
}

export interface UnifiedRoadNode {
  id: number;
  x: number;
  z: number;
  /** Incident UnifiedRoadSegment ids. */
  segments: number[];
  /** Adjacent UnifiedRoadNode ids. */
  neighbors: number[];
  /** Owning district node index (-1 for shared/extended arterial nodes). */
  districtIndex: number;
  /** True when at least one incident segment emerged as a major arterial highway. */
  isHighway: boolean;
}

export interface UnifiedRoadSegment {
  id: number;
  u: number;
  v: number;
  tier: RoadTier;
  width: number;
  length: number;
  angle: number;
  /** Owning district node index (-1 for extended / shared corridors). */
  districtIndex: number;
  /** Non-null when this segment spans the winding valley river on an arched bridge. */
  bridge: RoadBridgeSpan | null;
  /** Real pathfinding traffic centrality accumulated across settlement trade & supply routes! */
  trafficFlow?: number;
  /** Optional street zoning hint for automatic road-snapped ZoneBlock generation. */
  zoneHint?: "guild" | "residential" | "workshop" | "rural" | "none";
}

export interface AvenueLight {
  x: number;
  z: number;
  ux: number;
  uz: number;
  district: number;
}

export interface UnifiedRoadGeometries {
  avenueLights: AvenueLight[];
  /** All trimmed emergent arterial highway ribbons (tier === "highway"). */
  highway: BufferGeometry;
  /** All trimmed avenue & district street ribbons (tier === "avenue" | "street"). */
  local: BufferGeometry;
  /** All rural dirt farm lanes (tier === "lane"). */
  lane: BufferGeometry;
  /** All continuous arbitrary-angle filleted paved junction polygons + cul-de-sac caps. */
  junction: BufferGeometry;
  /** All extruded 3D raised limestone sidewalk curbs (straight edges + filleted corners). */
  curb: BufferGeometry;
  /** Dual-lane parallel 3D brass steam-tram rails & sleepers along highways & avenues (`ROAD_SURFACE_Y + 0.034`, zero Z-fighting). */
  rails: BufferGeometry;
  /** Style-matched 3D roadside avenue brass bollards along highway & avenue sidewalks. */
  roadsideAccents: BufferGeometry;
  /** Heavy chamfered basalt-and-bronze roadside parapet stones for `basalt_bastion` highways & avenues. */
  bastionAccents: BufferGeometry;
  /** Per-segment trimmed start/end distances `[trimU, trimV]` for downstream OBB pruning. */
  segmentTrims: readonly (readonly [number, number])[];
  /** Per-node effective junction radius for downstream OBB corner clearance. */
  nodeRadii: readonly number[];
}

export interface UnifiedRoadMeshes {
  highwayMesh: Mesh;
  localMesh: Mesh;
  laneMesh: Mesh;
  junctionMesh: Mesh;
  curbMesh: Mesh;
  railMesh: Mesh;
  accentMesh: Mesh;
  geometries: UnifiedRoadGeometries;
  setRoadAppearance: (appearance: ConcreteRoadAppearanceId) => void;
  getRoadAppearance: () => ConcreteRoadAppearanceId;
  dispose: () => void;
}

export const ROAD_SURFACE_Y = 0.095;
export const RAIL_TOP_Y = ROAD_SURFACE_Y + 0.034;
export const RAIL_BOTTOM_Y = ROAD_SURFACE_Y + 0.003;
export const RAIL_HALF_GAUGE = 0.58;
/** Dual-lane tramway track centerlines (`±0.85u`) on highways & avenues — matches L9/L10 right-hand rail lane! */
export const RAIL_LANE_CENTER = 0.85;
export const LANE_SURFACE_Y = 0.072;
export const CURB_TOP_Y = 0.21;
export const CURB_BOTTOM_Y = -0.02;
export const HIGHWAY_CURB_WIDTH = 0.86;
export const AVENUE_CURB_WIDTH = 0.72;
export const STREET_CURB_WIDTH = 0.60;
const JUNCTION_UV_SCALE = 0.22;
const FILLET_STEPS = 8;

export function curbWidthForTier(tier: RoadTier): number {
  if (tier === "highway") return HIGHWAY_CURB_WIDTH;
  if (tier === "avenue") return AVENUE_CURB_WIDTH;
  if (tier === "street") return STREET_CURB_WIDTH;
  return 0.0;
}

// ---------------------------------------------------------------- Fast Flat Geometry Accumulator

class MeshBuf {
  pos: number[] = [];
  norm: number[] = [];
  uv: number[] = [];

  tri(
    ax: number, ay: number, az: number, au: number, av: number,
    bx: number, by: number, bz: number, bu: number, bv: number,
    cx: number, cy: number, cz: number, cu: number, cv: number,
    nx: number, ny: number, nz: number,
  ) {
    this.pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    this.norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    this.uv.push(au, av, bu, bv, cu, cv);
  }

  upQuad(
    x0: number, z0: number, u0: number, v0: number,
    x1: number, z1: number, u1: number, v1: number,
    x2: number, z2: number, u2: number, v2: number,
    x3: number, z3: number, u3: number, v3: number,
    y: number,
  ) {
    const crossA = (z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0);
    if (Math.abs(crossA) >= 1e-7) {
      if (crossA >= 0) {
        this.tri(x0, y, z0, u0, v0, x1, y, z1, u1, v1, x2, y, z2, u2, v2, 0, 1, 0);
      } else {
        this.tri(x0, y, z0, u0, v0, x2, y, z2, u2, v2, x1, y, z1, u1, v1, 0, 1, 0);
      }
    }
    const crossB = (z2 - z0) * (x3 - x0) - (x2 - x0) * (z3 - z0);
    if (Math.abs(crossB) >= 1e-7) {
      if (crossB >= 0) {
        this.tri(x0, y, z0, u0, v0, x2, y, z2, u2, v2, x3, y, z3, u3, v3, 0, 1, 0);
      } else {
        this.tri(x0, y, z0, u0, v0, x3, y, z3, u3, v3, x2, y, z2, u2, v2, 0, 1, 0);
      }
    }
  }

  vertQuad(
    ax: number, az: number,
    bx: number, bz: number,
    yBot: number, yTop: number,
    nx: number, nz: number,
    uA: number, uB: number,
  ) {
    const cx = -(bz - az);
    const cz = bx - ax;
    const dot = cx * nx + cz * nz;
    if (dot >= 0) {
      this.tri(ax, yBot, az, uA, 0, bx, yBot, bz, uB, 0, bx, yTop, bz, uB, 1, nx, 0, nz);
      this.tri(ax, yBot, az, uA, 0, bx, yTop, bz, uB, 1, ax, yTop, az, uA, 1, nx, 0, nz);
    } else {
      this.tri(ax, yBot, az, uA, 0, bx, yTop, bz, uB, 1, bx, yBot, bz, uB, 0, nx, 0, nz);
      this.tri(ax, yBot, az, uA, 0, ax, yTop, az, uA, 1, bx, yTop, bz, uB, 1, nx, 0, nz);
    }
  }

  toGeometry(): BufferGeometry {
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(new Float32Array(this.pos), 3));
    geo.setAttribute("normal", new BufferAttribute(new Float32Array(this.norm), 3));
    geo.setAttribute("uv", new BufferAttribute(new Float32Array(this.uv), 2));
    geo.computeBoundingSphere();
    return geo;
  }
}

function pushCurbStrip(
  buf: MeshBuf,
  inner: readonly { x: number; z: number }[],
  outer: readonly { x: number; z: number }[],
) {
  // Emit ONLY the exact budgeted `inner -> outer` raised stone sidewalk (#957):
  // straight runs & curved junction corner arcs share exact `(outer[0], outer[n-1])` endpoints
  // (`0.000000u` seam — zero V-notches, zero pretzel overlaps, zero curbs crossing roads!).
  const toeW = 0.08;
  const toeBotY = CURB_BOTTOM_Y;
  let uAccum = 0;
  for (let k = 0; k + 1 < inner.length; k++) {
    const i0 = inner[k]!;
    const i1 = inner[k + 1]!;
    const o0 = outer[k]!;
    const o1 = outer[k + 1]!;
    const segLen = Math.hypot(i1.x - i0.x, i1.z - i0.z);
    const outLen = Math.hypot(o1.x - o0.x, o1.z - o0.z);
    if (segLen < 1e-4 && outLen < 1e-4) continue;
    const u0 = uAccum * 0.25;
    uAccum += Math.max(segLen, outLen);
    const u1 = uAccum * 0.25;

    buf.upQuad(
      i0.x, i0.z, u0, 0.08,
      i1.x, i1.z, u1, 0.08,
      o1.x, o1.z, u1, 0.92,
      o0.x, o0.z, u0, 0.92,
      CURB_TOP_Y,
    );

    const mx = ((o0.x - i0.x) + (o1.x - i1.x)) * 0.5;
    const mz = ((o0.z - i0.z) + (o1.z - i1.z)) * 0.5;
    const mLen = Math.hypot(mx, mz) || 1;
    const onx = mx / mLen;
    const onz = mz / mLen;

    if (segLen >= 1e-4) {
      buf.vertQuad(i0.x, i0.z, i1.x, i1.z, ROAD_SURFACE_Y - 0.02, CURB_TOP_Y, -onx, -onz, u0, u1);
    }
    if (outLen >= 1e-4) {
      buf.vertQuad(o0.x, o0.z, o1.x, o1.z, CURB_BOTTOM_Y, CURB_TOP_Y, onx, onz, u0, u1);
      // Tiny grounded 0.08m toe skirt sealing outer curbstone drop into meadow with zero overhang.
      const s0x = o0.x + onx * toeW;
      const s0z = o0.z + onz * toeW;
      const s1x = o1.x + onx * toeW;
      const s1z = o1.z + onz * toeW;
      const topY = 0.04;
      const nLen = Math.hypot(onx * (topY - toeBotY), toeW) || 1;
      const snx = (onx * (topY - toeBotY)) / nLen;
      const sny = toeW / nLen;
      const snz = (onz * (topY - toeBotY)) / nLen;
      const crossY = (o1.z - o0.z) * (s1x - o0.x) - (o1.x - o0.x) * (s1z - o0.z);
      if (crossY >= 0) {
        buf.tri(o0.x, topY, o0.z, u0, 0.92, o1.x, topY, o1.z, u1, 0.92, s1x, toeBotY, s1z, u1, 1.0, snx, sny, snz);
        buf.tri(o0.x, topY, o0.z, u0, 0.92, s1x, toeBotY, s1z, u1, 1.0, s0x, toeBotY, s0z, u0, 1.0, snx, sny, snz);
      } else {
        buf.tri(o0.x, topY, o0.z, u0, 0.92, s1x, toeBotY, s1z, u1, 1.0, o1.x, topY, o1.z, u1, 0.92, snx, sny, snz);
        buf.tri(o0.x, topY, o0.z, u0, 0.92, s0x, toeBotY, s0z, u0, 1.0, s1x, toeBotY, s1z, u1, 1.0, snx, sny, snz);
      }
    }
  }
}

/** Emit an oriented 3D rectangular prism (top + 4 vertical walls) directly into a `MeshBuf`. */
function pushOrientedBox(
  buf: MeshBuf,
  cx: number,
  cz: number,
  ux: number,
  uz: number,
  rx: number,
  rz: number,
  halfLen: number,
  halfWidth: number,
  yBot: number,
  yTop: number,
  uvScale = 0.45,
): void {
  const fLx = cx + ux * halfLen - rx * halfWidth;
  const fLz = cz + uz * halfLen - rz * halfWidth;
  const fRx = cx + ux * halfLen + rx * halfWidth;
  const fRz = cz + uz * halfLen + rz * halfWidth;
  const bLx = cx - ux * halfLen - rx * halfWidth;
  const bLz = cz - uz * halfLen - rz * halfWidth;
  const bRx = cx - ux * halfLen + rx * halfWidth;
  const bRz = cz - uz * halfLen + rz * halfWidth;

  const uLen = halfLen * 2 * uvScale;
  const uWid = halfWidth * 2 * uvScale;

  buf.upQuad(bLx, bLz, 0, 0, bRx, bRz, 0, uWid, fRx, fRz, uLen, uWid, fLx, fLz, uLen, 0, yTop);
  buf.vertQuad(bLx, bLz, fLx, fLz, yBot, yTop, -rx, -rz, 0, uLen);
  buf.vertQuad(fRx, fRz, bRx, bRz, yBot, yTop, rx, rz, 0, uLen);
  buf.vertQuad(fLx, fLz, fRx, fRz, yBot, yTop, ux, uz, 0, uWid);
  buf.vertQuad(bRx, bRz, bLx, bLz, yBot, yTop, -ux, -uz, 0, uWid);
}

/**
 * Emit dual-lane gleaming 3D brass tramway rail bars + recessed bronze sleepers along a straight carriageway span.
 * Wide highways & avenues (`hw >= 1.95u`) receive TWO parallel tracks centered at `±RAIL_LANE_CENTER` (`±0.85u`)
 * straddling a crisp `~0.40u` cobalt-lapis central mosaic median so oncoming L9/L10 trams ride dead-center on BOTH tracks!
 */
function pushTramwayRailSpan(
  buf: MeshBuf,
  ax: number,
  az: number,
  ux: number,
  uz: number,
  rx: number,
  rz: number,
  spanLen: number,
  hw: number,
): void {
  if (spanLen < 1.2) return;
  const inset = 0;
  const railLen = spanLen - inset * 2;
  if (railLen < 0.6) return;
  const mid = inset + railLen * 0.5;
  const cx = ax + ux * mid;
  const cz = az + uz * mid;
  const halfLen = railLen * 0.5;
  const railHalfW = 0.072;

  const trackCenters: readonly number[] = hw >= 1.95 ? [-RAIL_LANE_CENTER, RAIL_LANE_CENTER] : [0];
  const tieStep = 2.5;
  const tieTopY = ROAD_SURFACE_Y + 0.015;
  const tieBotY = ROAD_SURFACE_Y + 0.003;
  const nTies = Math.floor(railLen / tieStep);
  const firstTie = inset + (railLen - Math.max(0, nTies - 1) * tieStep) * 0.5;

  for (let t = 0; t < trackCenters.length; t++) {
    const tc = trackCenters[t]!;
    // Twin parallel 3D raised brass rail bars (`y = ROAD_SURFACE_Y + 0.003 .. ROAD_SURFACE_Y + 0.034`)
    for (const side of [-1, 1] as const) {
      const off = tc + side * RAIL_HALF_GAUGE;
      pushOrientedBox(
        buf,
        cx + rx * off,
        cz + rz * off,
        ux,
        uz,
        rx,
        rz,
        halfLen,
        railHalfW,
        RAIL_BOTTOM_Y,
        RAIL_TOP_Y,
        0.35,
      );
    }

    // Crisp bronze tie-bar sleepers bridging each track's rails every ~2.5u (strictly below rail crown!)
    for (let i = 0; i < nTies; i++) {
      const d = firstTie + i * tieStep;
      pushOrientedBox(
        buf,
        ax + ux * d + rx * tc,
        az + uz * d + rz * tc,
        ux,
        uz,
        rx,
        rz,
        0.075,
        RAIL_HALF_GAUGE - railHalfW - 0.012,
        tieBotY,
        tieTopY,
        0.4,
      );
    }
  }
}

/** Emit style-matched roadside bollards (`travertine_avenue`/`lapis_tramway`) and bastion parapets (`basalt_bastion`) atop raised curbs. */
function pushRoadsideAccentsSpan(
  bollardBuf: MeshBuf,
  bastionBuf: MeshBuf,
  ax: number,
  az: number,
  ux: number,
  uz: number,
  rx: number,
  rz: number,
  spanLen: number,
  hw: number,
  cw: number,
): void {
  const margin = 1.65;
  if (spanLen <= margin * 2 + 0.5 || cw < 0.25) return;
  const usable = spanLen - margin * 2;
  const step = 6.8;
  const count = Math.max(1, Math.min(18, Math.floor(usable / step) + 1));
  const spacing = count === 1 ? 0 : usable / (count - 1);
  const curbOff = hw + cw * 0.54;
  const baseY = CURB_TOP_Y;

  for (let i = 0; i < count; i++) {
    const dist = count === 1 ? spanLen * 0.5 : margin + i * spacing;
    const px = ax + ux * dist;
    const pz = az + uz * dist;

    for (const side of [-1, 1] as const) {
      const bx = px + rx * (side * curbOff);
      const bz = pz + rz * (side * curbOff);

      // 1. Sleek Sumer-Steampunk turned brass/stone avenue bollard (plinth + shaft + finial cap)
      pushOrientedBox(bollardBuf, bx, bz, ux, uz, rx, rz, 0.11, 0.11, baseY, baseY + 0.11, 0.8);
      pushOrientedBox(bollardBuf, bx, bz, ux, uz, rx, rz, 0.072, 0.072, baseY + 0.11, baseY + 0.48, 0.8);
      pushOrientedBox(bollardBuf, bx, bz, ux, uz, rx, rz, 0.105, 0.105, baseY + 0.48, baseY + 0.57, 0.8);

      // 2. Heavy chamfered volcanic-basalt & bronze bastion parapet stone block
      pushOrientedBox(bastionBuf, bx, bz, ux, uz, rx, rz, 0.54, 0.15, baseY, baseY + 0.34, 0.5);
      pushOrientedBox(bastionBuf, bx, bz, ux, uz, rx, rz, 0.46, 0.175, baseY + 0.34, baseY + 0.43, 0.5);
    }
  }
}

// ---------------------------------------------------------------- Arbitrary-Angle Junction & Segment Builder

interface Pt2 {
  x: number;
  z: number;
}

interface Seg2D {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

interface IncidentArm {
  segId: number;
  isU: boolean;
  tier: RoadTier;
  ux: number;
  uz: number;
  lx: number;
  lz: number;
  rx: number;
  rz: number;
  theta: number;
  hw: number;
  cw: number;
  armLen: number;
  minTrim: number;
  desiredTrim: number;
  trim: number;
}

/**
 * Exact 2D ear-clipping triangulation of a simple XZ polygon.
 * Guarantees EVERY emitted triangle lies strictly inside the boundary loop (zero pavement spikes
 * outside curbs, zero folded/overlapping coplanar junction triangles, 100% upward-facing normals).
 */
function triangulatePolygon2D(rawPts: readonly Pt2[]): Array<[Pt2, Pt2, Pt2]> {
  const pts: Pt2[] = [];
  for (let i = 0; i < rawPts.length; i++) {
    const p = rawPts[i]!;
    const prev = pts[pts.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.z - prev.z) > 1e-4) {
      pts.push(p);
    }
  }
  while (pts.length > 2 && Math.hypot(pts[0]!.x - pts[pts.length - 1]!.x, pts[0]!.z - pts[pts.length - 1]!.z) <= 1e-4) {
    pts.pop();
  }
  if (pts.length < 3) return [];

  // Orient polygon in +theta order (signed area2 = sum(x_i * z_{i+1} - x_{i+1} * z_i) > 0)
  let area2 = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    area2 += a.x * b.z - b.x * a.z;
  }
  if (Math.abs(area2) < 1e-6) return [];
  const idx: number[] =
    area2 > 0
      ? Array.from({ length: pts.length }, (_, k) => k)
      : Array.from({ length: pts.length }, (_, k) => pts.length - 1 - k);

  const cross2 = (a: Pt2, b: Pt2, c: Pt2): number =>
    (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);

  const ptInTri = (p: Pt2, a: Pt2, b: Pt2, c: Pt2): boolean => {
    const c1 = cross2(a, b, p);
    const c2 = cross2(b, c, p);
    const c3 = cross2(c, a, p);
    return c1 >= -1e-6 && c2 >= -1e-6 && c3 >= -1e-6;
  };

  const tris: Array<[Pt2, Pt2, Pt2]> = [];
  let guard = idx.length * idx.length + 16;

  while (idx.length > 3 && guard-- > 0) {
    let clipped = false;
    const n = idx.length;
    for (let i = 0; i < n; i++) {
      const iPrev = idx[(i + n - 1) % n]!;
      const iCurr = idx[i]!;
      const iNext = idx[(i + 1) % n]!;
      const a = pts[iPrev]!;
      const b = pts[iCurr]!;
      const c = pts[iNext]!;
      const cr = cross2(a, b, c);
      if (cr <= 1e-6) continue;

      let containsOther = false;
      for (let k = 0; k < n; k++) {
        const ik = idx[k]!;
        if (ik === iPrev || ik === iCurr || ik === iNext) continue;
        const p = pts[ik]!;
        if (
          Math.hypot(p.x - a.x, p.z - a.z) <= 1e-4 ||
          Math.hypot(p.x - b.x, p.z - b.z) <= 1e-4 ||
          Math.hypot(p.x - c.x, p.z - c.z) <= 1e-4
        ) {
          continue;
        }
        if (ptInTri(p, a, b, c)) {
          containsOther = true;
          break;
        }
      }
      if (!containsOther) {
        // In +theta orientation, (a, c, b) has strictly positive upward crossY!
        tris.push([a, c, b]);
        idx.splice(i, 1);
        clipped = true;
        break;
      }
    }

    if (!clipped) {
      // Remove any near-collinear vertex first; otherwise clip the sharpest positive-area ear
      let droppedCollinear = false;
      for (let i = 0; i < idx.length; i++) {
        const a = pts[idx[(i + idx.length - 1) % idx.length]!]!;
        const b = pts[idx[i]!]!;
        const c = pts[idx[(i + 1) % idx.length]!]!;
        if (Math.abs(cross2(a, b, c)) <= 1e-5) {
          idx.splice(i, 1);
          droppedCollinear = true;
          break;
        }
      }
      if (!droppedCollinear) {
        let bestI = 0;
        let bestCr = -Infinity;
        for (let i = 0; i < idx.length; i++) {
          const a = pts[idx[(i + idx.length - 1) % idx.length]!]!;
          const b = pts[idx[i]!]!;
          const c = pts[idx[(i + 1) % idx.length]!]!;
          const cr = cross2(a, b, c);
          if (cr > bestCr) {
            bestCr = cr;
            bestI = i;
          }
        }
        const a = pts[idx[(bestI + idx.length - 1) % idx.length]!]!;
        const b = pts[idx[bestI]!]!;
        const c = pts[idx[(bestI + 1) % idx.length]!]!;
        if (bestCr > 1e-6) tris.push([a, c, b]);
        idx.splice(bestI, 1);
      }
    }
  }

  if (idx.length === 3) {
    const a = pts[idx[0]!]!;
    const b = pts[idx[1]!]!;
    const c = pts[idx[2]!]!;
    if (cross2(a, b, c) > 1e-6) {
      tris.push([a, c, b]);
    }
  }

  return tris;
}

/** Push a single upward-facing junction triangle into `buf` with world-space XZ UVs. */
function pushJunctionTri(buf: MeshBuf, a: Pt2, b: Pt2, c: Pt2, y: number): void {
  const crossY = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);
  if (Math.abs(crossY) < 1e-6) return;
  if (crossY >= 0) {
    buf.tri(
      a.x, y, a.z, a.x * JUNCTION_UV_SCALE, a.z * JUNCTION_UV_SCALE,
      b.x, y, b.z, b.x * JUNCTION_UV_SCALE, b.z * JUNCTION_UV_SCALE,
      c.x, y, c.z, c.x * JUNCTION_UV_SCALE, c.z * JUNCTION_UV_SCALE,
      0, 1, 0,
    );
  } else {
    buf.tri(
      a.x, y, a.z, a.x * JUNCTION_UV_SCALE, a.z * JUNCTION_UV_SCALE,
      c.x, y, c.z, c.x * JUNCTION_UV_SCALE, c.z * JUNCTION_UV_SCALE,
      b.x, y, b.z, b.x * JUNCTION_UV_SCALE, b.z * JUNCTION_UV_SCALE,
      0, 1, 0,
    );
  }
}

/**
 * Emit a smooth C1-tangent Cubic Hermite curb curve from `pRi` (tangent `-ai.u`, normal `ai.r`)
 * to `pLj` (tangent `+aj.u`, normal `aj.l`) for near-collinear transitions and tight short-arm fallbacks.
 */
function buildHermiteCorner(
  pRi: Pt2,
  pLj: Pt2,
  ai: IncidentArm,
  aj: IncidentArm,
  steps: number,
  innerOut: Pt2[],
  outerOut: Pt2[],
): void {
  const chord = Math.hypot(pLj.x - pRi.x, pLj.z - pRi.z);
  const h = Math.max(0.08, chord * 0.35);
  const c1x = pRi.x - ai.ux * h;
  const c1z = pRi.z - ai.uz * h;
  const c2x = pLj.x - aj.ux * h;
  const c2z = pLj.z - aj.uz * h;

  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const omt = 1 - t;
    const qx =
      omt * omt * omt * pRi.x +
      3 * omt * omt * t * c1x +
      3 * omt * t * t * c2x +
      t * t * t * pLj.x;
    const qz =
      omt * omt * omt * pRi.z +
      3 * omt * omt * t * c1z +
      3 * omt * t * t * c2z +
      t * t * t * pLj.z;

    let onx: number;
    let onz: number;
    if (s === 0) {
      onx = ai.rx;
      onz = ai.rz;
    } else if (s === steps) {
      onx = aj.lx;
      onz = aj.lz;
    } else {
      const tx =
        3 * omt * omt * (c1x - pRi.x) +
        6 * omt * t * (c2x - c1x) +
        3 * t * t * (pLj.x - c2x);
      const tz =
        3 * omt * omt * (c1z - pRi.z) +
        6 * omt * t * (c2z - c1z) +
        3 * t * t * (pLj.z - c2z);
      const tLen = Math.hypot(tx, tz);
      if (tLen > 1e-4) {
        onx = tz / tLen;
        onz = -tx / tLen;
      } else {
        const bx = ai.rx * omt + aj.lx * t;
        const bz = ai.rz * omt + aj.lz * t;
        const bLen = Math.hypot(bx, bz) || 1;
        onx = bx / bLen;
        onz = bz / bLen;
      }
    }
    const cw = ai.cw * omt + aj.cw * t;
    innerOut.push({ x: qx, z: qz });
    outerOut.push({ x: qx + onx * cw, z: qz + onz * cw });
  }
}

/**
 * Unified Cities: Skylines exact-geometry corner & outer-elbow curb arc generator for ANY angle `dTheta ∈ (0, 2π)`:
 *   1. Near-collinear (`172°..188°`): smooth C1 Cubic Hermite S-curve width transition.
 *   2. Reflex outer bend (`dTheta > 188°`, e.g., 90° L-corners `270°` & curved boulevard elbows):
 *      exact outer miter corner `M` + concentric tangent circular arc strictly enclosing the carriageway
 *      (ZERO curb chords cutting across pavement, ZERO inverted triangle fans!).
 *   3. Inner corner (`dTheta < 172°`): exact curb-line intersection `M` + tangent circular fillet arc
 *      with outer-curb non-inversion guard and straight tangent extensions when arm trims differ.
 */
function buildJunctionCornerArc(
  node: Pt2,
  ai: IncidentArm,
  aj: IncidentArm,
  dTheta: number,
  steps: number,
): { inner: Pt2[]; outer: Pt2[] } {
  const pRi: Pt2 = { x: node.x + ai.ux * ai.trim + ai.rx * ai.hw, z: node.z + ai.uz * ai.trim + ai.rz * ai.hw };
  const pLj: Pt2 = { x: node.x + aj.ux * aj.trim + aj.lx * aj.hw, z: node.z + aj.uz * aj.trim + aj.lz * aj.hw };
  const inner: Pt2[] = [];
  const outer: Pt2[] = [];

  // Regime 1: Near-collinear straight pass-through or smooth S-curve width taper (`172° .. 188°`)
  if (Math.abs(dTheta - Math.PI) <= 0.14 || dTheta <= 0.12 || dTheta >= Math.PI * 2 - 0.12) {
    buildHermiteCorner(pRi, pLj, ai, aj, Math.max(4, steps), inner, outer);
    return { inner, outer };
  }

  // Regime 2: Reflex outer bend (`dTheta > 188°`, e.g., 270° outer elbow of a 90° bend!)
  if (dTheta > Math.PI + 0.14) {
    const alpha = Math.PI * 2 - dTheta; // interior bend angle ∈ (0.12, π - 0.14)
    const sinA = Math.sin(alpha);
    const cosA = Math.cos(alpha);
    const tOuter = -(aj.hw + ai.hw * cosA) / sinA;
    const sOuter = -(ai.hw + aj.hw * cosA) / sinA;
    const L_i = ai.trim - tOuter;
    const L_j = aj.trim - sOuter;

    if (L_i > 0.08 && L_j > 0.08) {
      const mx = node.x + ai.ux * tOuter + ai.rx * ai.hw;
      const mz = node.z + ai.uz * tOuter + ai.rz * ai.hw;
      const halfA = alpha * 0.5;
      const sinHalf = Math.max(0.12, Math.sin(halfA));
      const cosHalf = Math.max(0.05, Math.cos(halfA));
      const inwardFactor = (1 - sinHalf) / cosHalf;
      const hwMin = Math.min(ai.hw, aj.hw);
      // Cap circular-arc tangent distance so `(node.x, node.z)` ALWAYS stays strictly inside the rounded outer bend!
      const maxDSafe = (0.88 * (hwMin / sinHalf)) / Math.max(0.04, inwardFactor);
      const d = Math.min(L_i, L_j, maxDSafe);

      if (d > 0.08) {
        const fi: Pt2 = { x: mx + ai.ux * d, z: mz + ai.uz * d };
        const fj: Pt2 = { x: mx + aj.ux * d, z: mz + aj.uz * d };
        const R = d * Math.tan(halfA);
        // Center lies strictly inward from `fi` along `-ai.r`!
        const cx = fi.x - ai.rx * R;
        const cz = fi.z - ai.rz * R;
        const angStart = Math.atan2(fi.z - cz, fi.x - cx);
        let dAng = Math.atan2(fj.z - cz, fj.x - cx) - angStart;
        while (dAng <= 0) dAng += Math.PI * 2;
        if (dAng > Math.PI * 1.95) dAng -= Math.PI * 2;

        const stubI = Math.max(0, L_i - d);
        const stubJ = Math.max(0, L_j - d);
        const arcLen = Math.abs(dAng) * R;
        const totalLen = Math.max(1e-4, stubI + arcLen + stubJ);

        if (stubI > 0.04) {
          inner.push(pRi);
          outer.push({ x: pRi.x + ai.rx * ai.cw, z: pRi.z + ai.rz * ai.cw });
        }

        const arcSteps = Math.max(steps, Math.min(14, Math.ceil((Math.abs(dAng) / (Math.PI * 0.5)) * 8)));
        for (let s = 0; s <= arcSteps; s++) {
          const frac = s / arcSteps;
          const uTotal = (stubI + frac * arcLen) / totalLen;
          const cw = ai.cw * (1 - uTotal) + aj.cw * uTotal;
          let qx: number;
          let qz: number;
          let onx: number;
          let onz: number;
          if (s === 0) {
            qx = stubI > 0.04 ? fi.x : pRi.x;
            qz = stubI > 0.04 ? fi.z : pRi.z;
            onx = ai.rx;
            onz = ai.rz;
          } else if (s === arcSteps) {
            qx = stubJ > 0.04 ? fj.x : pLj.x;
            qz = stubJ > 0.04 ? fj.z : pLj.z;
            onx = aj.lx;
            onz = aj.lz;
          } else {
            const ang = angStart + frac * dAng;
            onx = Math.cos(ang);
            onz = Math.sin(ang);
            qx = cx + onx * R;
            qz = cz + onz * R;
          }
          inner.push({ x: qx, z: qz });
          outer.push({ x: qx + onx * cw, z: qz + onz * cw });
        }

        if (stubJ > 0.04) {
          inner.push(pLj);
          outer.push({ x: pLj.x + aj.lx * aj.cw, z: pLj.z + aj.lz * aj.cw });
        }
        return { inner, outer };
      }
    }

    buildHermiteCorner(pRi, pLj, ai, aj, Math.max(6, steps), inner, outer);
    return { inner, outer };
  }

  // Regime 3: Inner corner (`0.12 < dTheta < π - 0.14`)
  const sinD = Math.sin(dTheta);
  const cosD = Math.cos(dTheta);
  const tExactI = (aj.hw + ai.hw * cosD) / sinD;
  const tExactJ = (ai.hw + aj.hw * cosD) / sinD;
  const L_i = ai.trim - tExactI;
  const L_j = aj.trim - tExactJ;

  if (L_i > 0.06 && L_j > 0.06) {
    const mx = node.x + ai.ux * tExactI + ai.rx * ai.hw;
    const mz = node.z + ai.uz * tExactI + ai.rz * ai.hw;
    const halfD = dTheta * 0.5;
    const tanHalf = Math.tan(halfD);
    const maxFilletR = Math.min(2.6, Math.max(0.95, Math.min(ai.hw, aj.hw) * 1.15));
    const maxD = maxFilletR / Math.max(0.15, tanHalf);
    const d = Math.min(L_i, L_j, maxD);

    if (d > 0.06) {
      const fi: Pt2 = { x: mx + ai.ux * d, z: mz + ai.uz * d };
      const fj: Pt2 = { x: mx + aj.ux * d, z: mz + aj.uz * d };
      const R = d * tanHalf;
      // Inner fillet center lies outward from `fi` along `+ai.r` (into the corner block!)
      const cx = fi.x + ai.rx * R;
      const cz = fi.z + ai.rz * R;
      const angStart = Math.atan2(fi.z - cz, fi.x - cx);
      let dAng = Math.atan2(fj.z - cz, fj.x - cx) - angStart;
      // Inner fillet sweeps NEGATIVE (CCW from above, curving inward around the corner block!)
      while (dAng >= 0) dAng -= Math.PI * 2;
      if (dAng < -Math.PI * 1.95) dAng += Math.PI * 2;

      const stubI = Math.max(0, L_i - d);
      const stubJ = Math.max(0, L_j - d);
      const arcLen = Math.abs(dAng) * R;
      const totalLen = Math.max(1e-4, stubI + arcLen + stubJ);

      if (stubI > 0.04) {
        inner.push(pRi);
        outer.push({ x: pRi.x + ai.rx * ai.cw, z: pRi.z + ai.rz * ai.cw });
      }

      for (let s = 0; s <= steps; s++) {
        const frac = s / steps;
        const uTotal = (stubI + frac * arcLen) / totalLen;
        const cw = ai.cw * (1 - uTotal) + aj.cw * uTotal;
        let qx: number;
        let qz: number;
        let onx: number;
        let onz: number;
        if (s === 0) {
          qx = stubI > 0.04 ? fi.x : pRi.x;
          qz = stubI > 0.04 ? fi.z : pRi.z;
          onx = ai.rx;
          onz = ai.rz;
        } else if (s === steps) {
          qx = stubJ > 0.04 ? fj.x : pLj.x;
          qz = stubJ > 0.04 ? fj.z : pLj.z;
          onx = aj.lx;
          onz = aj.lz;
        } else {
          const ang = angStart + frac * dAng;
          const rx = Math.cos(ang);
          const rz = Math.sin(ang);
          qx = cx + rx * R;
          qz = cz + rz * R;
          // Outward from road points TOWARD the inner corner center `C`!
          onx = -rx;
          onz = -rz;
        }
        // Guard outer curb radius so tight acute inner fillets (`R < cw`) NEVER fold inside-out!
        const effCw = s > 0 && s < steps && cw > R - 0.03 ? Math.max(0, R - 0.03) : cw;
        inner.push({ x: qx, z: qz });
        outer.push({ x: qx + onx * effCw, z: qz + onz * effCw });
      }

      if (stubJ > 0.04) {
        inner.push(pLj);
        outer.push({ x: pLj.x + aj.lx * aj.cw, z: pLj.z + aj.lz * aj.cw });
      }
      return { inner, outer };
    }
  }

  // Ultra-short segment fallback (`L_i <= 0.06 || L_j <= 0.06`): straight bevel with outward edge normal
  const ex = pLj.x - pRi.x;
  const ez = pLj.z - pRi.z;
  const eLen = Math.hypot(ex, ez) || 1;
  const enx = ez / eLen;
  const enz = -ex / eLen;
  const midCw = (ai.cw + aj.cw) * 0.5;
  const midI: Pt2 = { x: (pRi.x + pLj.x) * 0.5, z: (pRi.z + pLj.z) * 0.5 };
  inner.push(pRi, midI, pLj);
  outer.push(
    { x: pRi.x + ai.rx * ai.cw, z: pRi.z + ai.rz * ai.cw },
    { x: midI.x + enx * midCw, z: midI.z + enz * midCw },
    { x: pLj.x + aj.lx * aj.cw, z: pLj.z + aj.lz * aj.cw },
  );
  return { inner, outer };
}

/** 2D ray `(ox, oz) + t * (dx, dz)` (`t >= 0`) vs segment `(ax, az) -> (bx, bz)` intersection distance `t`. */
function raySegmentHit2D(
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  seg: Seg2D,
): number | null {
  const sx = seg.bx - seg.ax;
  const sz = seg.bz - seg.az;
  const denom = dx * sz - dz * sx;
  if (Math.abs(denom) < 1e-8) return null;
  const qpx = seg.ax - ox;
  const qpz = seg.az - oz;
  const t = (qpx * sz - qpz * sx) / denom;
  const u = (qpx * dz - qpz * dx) / denom;
  if (t >= -0.05 && u >= -0.03 && u <= 1.03) return Math.max(0, t);
  return null;
}

// Rails used to terminate on both sides of the junction paving. Connect
// the opposing rails, then join unpaired branches through curved turnouts.
// The rail mesh already follows the city's L1–L10 surfacing and LOD rules.
function junctionTracks(buf: MeshBuf, x: number, z: number, arms: IncidentArm[]) {
  const tracks = arms.filter(a=>a.tier==="avenue" || a.tier==="highway");
  if (tracks.length < 2) return;
  const connected = new Set<IncidentArm>();
  const pairs = tracks.flatMap((a,i)=>tracks.slice(i+1).map(b=>({a,b,dot:a.ux*b.ux+a.uz*b.uz})));
  pairs.sort((a,b)=>a.dot-b.dot);
  let pairIdx = 0;
  for (const {a,b,dot} of pairs) {
    if (dot>0.38 || (connected.has(a) && connected.has(b))) continue;
    if (dot>-0.92 && (connected.has(a)||connected.has(b)) &&
        pairs.some(p=>!connected.has(p.a) && !connected.has(p.b) && p.dot<dot+0.001)) continue;
    connected.add(a);
    connected.add(b);
    const railY = RAIL_TOP_Y + 0.002 + pairIdx * 0.006;
    pairIdx++;
    const wide = a.hw>=1.95 || b.hw>=1.95;
    const steps = dot < -0.998 ? 1 : 10;
    for (const lane of wide ? [-RAIL_LANE_CENTER, RAIL_LANE_CENTER] : [0]) {
      for (const side of [-1,1]) {
        const offset = lane + side*RAIL_HALF_GAUGE;
        // The second arm points out of the junction, so its transverse
        // coordinate is reversed. Cubic handles parallel both approaches.
        const edge = (off: number,t: number) => {
          const s=1-t, A=s*s*(1+2*t), B=t*t*(1+2*s);
          const da=a.trim*s*s*(s+1.35*t), db=b.trim*t*t*(t+1.35*s);
          const wa=A*(a.hw>=1.95?off:off-lane), wb=B*(b.hw>=1.95?off:off-lane);
          return [x+a.ux*da+b.ux*db+a.rx*wa-b.rx*wb,
            z+a.uz*da+b.uz*db+a.rz*wa-b.rz*wb] as const;
        };
        let l=edge(offset-0.072,0), r=edge(offset+0.072,0);
        for(let i=1;i<=steps;i++) {
          const t=i/steps, nl=edge(offset-0.072,t), nr=edge(offset+0.072,t);
          buf.upQuad(...l,0,0,...r,1,0,...nr,1,1,...nl,0,1,railY);
          const lx = nl[0] - l[0], lz = nl[1] - l[1];
          const len = Math.hypot(lx, lz) || 1;
          const rnx = -lz / len, rnz = lx / len;
          buf.vertQuad(l[0], l[1], nl[0], nl[1], RAIL_BOTTOM_Y, railY, -rnx, -rnz, 0, len * 0.35);
          buf.vertQuad(nr[0], nr[1], r[0], r[1], RAIL_BOTTOM_Y, railY, rnx, rnz, 0, len * 0.35);
          l=nl; r=nr;
        }
      }
    }
  }
}

/**
 * Compute per-arm minimum (`minTrim`, exact curb intersection clearance) and desired (`desiredTrim`,
 * with smooth corner fillet) trim distances for a radially sorted set of arms at a degree >= 2 node.
 */
function computeArmTrimTargets(arms: IncidentArm[], isLane: boolean): void {
  const deg = arms.length;
  const minRight = new Float32Array(deg);
  const minLeft = new Float32Array(deg);
  const desRight = new Float32Array(deg);
  const desLeft = new Float32Array(deg);

  for (let i = 0; i < deg; i++) {
    const j = (i + 1) % deg;
    const ai = arms[i]!;
    const aj = arms[j]!;
    let dTheta = aj.theta - ai.theta;
    if (dTheta <= 0) dTheta += Math.PI * 2;

    if (Math.abs(dTheta - Math.PI) <= 0.14 || dTheta <= 0.12 || dTheta >= Math.PI * 2 - 0.12) {
      // Collinear pass-through or smooth tapered width transition
      const widthDiff = Math.abs(ai.hw - aj.hw);
      const taper = widthDiff > 0.12 ? Math.min(2.6, Math.max(0.85, widthDiff * 1.9)) : isLane ? 0.35 : 0.45;
      minRight[i] = taper;
      minLeft[j] = taper;
      desRight[i] = taper;
      desLeft[j] = taper;
      continue;
    }

    if (dTheta > Math.PI + 0.14) {
      // Reflex outer bend: outer curb wraps smoothly around `M` — only need modest tangent lead-in
      const lead = Math.max(0.45, Math.min(ai.hw, aj.hw) * 0.55);
      minRight[i] = lead;
      minLeft[j] = lead;
      desRight[i] = lead;
      desLeft[j] = lead;
      continue;
    }

    // Inner corner (`0.12 < dTheta < π - 0.14`)
    const sinD = Math.sin(dTheta);
    const cosD = Math.cos(dTheta);
    const safeSinD = Math.max(0.32, sinD);
    const tRoadI = Math.min(6.2, Math.max(0.35, (aj.hw + ai.hw * cosD) / safeSinD));
    const tRoadJ = Math.min(6.2, Math.max(0.35, (ai.hw + aj.hw * cosD) / safeSinD));
    const filletScale = isLane ? 0.72 : 0.90;
    const baseFillet = Math.min(isLane ? 1.35 : 2.25, Math.max(isLane ? 0.55 : 0.85, Math.min(ai.hw, aj.hw) * filletScale));
    const fillet = baseFillet * Math.min(1.0, sinD + 0.14);

    minRight[i] = Math.max(0.35, tRoadI + 0.12);
    minLeft[j] = Math.max(0.35, tRoadJ + 0.12);
    desRight[i] = Math.max(0.45, tRoadI + fillet);
    desLeft[j] = Math.max(0.45, tRoadJ + fillet);
  }

  for (let i = 0; i < deg; i++) {
    const a = arms[i]!;
    a.minTrim = Math.min(Math.max(minRight[i]!, minLeft[i]!, 0.35), Math.min(a.armLen * 0.75, 7.6));
    a.desiredTrim = Math.max(
      a.minTrim,
      Math.min(Math.max(desRight[i]!, desLeft[i]!, a.minTrim), Math.min(a.armLen * 0.75, 8.2)),
    );
    a.trim = a.desiredTrim;
  }
}

/**
 * Reconcile `(trimU, trimV)` across every segment BEFORE emitting any junction or ribbon geometry:
 * preserves geometric `minTrim` clearance first, then distributes remaining length proportionally
 * to corner fillets so Pass 1 (junctions) and Pass 2 (straight ribbons) match to `0.000000u`!
 */
function reconcileSegmentTrims(
  nodes: readonly UnifiedRoadNode[],
  segments: readonly UnifiedRoadSegment[],
  armsByNode: readonly (IncidentArm[] | null)[],
  segTrimU: Float32Array,
  segTrimV: Float32Array,
  onlyLane: boolean,
): void {
  const segArmU: (IncidentArm | null)[] = new Array(segments.length).fill(null);
  const segArmV: (IncidentArm | null)[] = new Array(segments.length).fill(null);
  for (let nIdx = 0; nIdx < armsByNode.length; nIdx++) {
    const arms = armsByNode[nIdx];
    if (!arms) continue;
    for (let k = 0; k < arms.length; k++) {
      const a = arms[k]!;
      if (a.isU) segArmU[a.segId] = a;
      else segArmV[a.segId] = a;
    }
  }

  for (let sIdx = 0; sIdx < segments.length; sIdx++) {
    const seg = segments[sIdx]!;
    if (onlyLane ? seg.tier !== "lane" : seg.tier === "lane") continue;
    const nu = nodes[seg.u];
    const nv = nodes[seg.v];
    if (!nu || !nv) continue;
    const len = Math.hypot(nv.x - nu.x, nv.z - nu.z);
    if (len < 0.25) continue;

    const armU = segArmU[sIdx];
    const armV = segArmV[sIdx];
    const minU = armU ? armU.minTrim : segTrimU[sIdx]!;
    const minV = armV ? armV.minTrim : segTrimV[sIdx]!;
    const desU = armU ? armU.desiredTrim : segTrimU[sIdx]!;
    const desV = armV ? armV.desiredTrim : segTrimV[sIdx]!;

    const avail = Math.max(0.04, len - Math.min(0.14, len * 0.15));
    let tU = desU;
    let tV = desV;

    if (tU + tV > avail) {
      if (minU + minV <= avail) {
        const slack = avail - (minU + minV);
        const extraU = Math.max(0, desU - minU);
        const extraV = Math.max(0, desV - minV);
        const extraSum = extraU + extraV;
        if (extraSum > 1e-5) {
          const f = slack / extraSum;
          tU = minU + extraU * f;
          tV = minV + extraV * f;
        } else {
          tU = minU;
          tV = minV;
        }
      } else {
        // Kissing ultra-short segment: share full `len - 0.004` directly between the two junctions
        // (strictly `< len`, no degenerate `0.14u` straight curb sliver colliding between junctions!)
        const kissAvail = Math.max(0.02, len - 0.004);
        const scale = kissAvail / Math.max(1e-4, minU + minV);
        tU = minU * scale;
        tV = minV * scale;
      }
    }

    segTrimU[sIdx] = tU;
    segTrimV[sIdx] = tV;
    if (armU) armU.trim = tU;
    if (armV) armV.trim = tV;
  }
}

export function buildUnifiedRoadGeometries(
  nodes: readonly UnifiedRoadNode[],
  segments: readonly UnifiedRoadSegment[],
): UnifiedRoadGeometries {
  const highwayBuf = new MeshBuf();
  const localBuf = new MeshBuf();
  const laneBuf = new MeshBuf();
  const junctionBuf = new MeshBuf();
  const curbBuf = new MeshBuf();
  const railBuf = new MeshBuf();
  const bollardBuf = new MeshBuf();
  const avenueLights: AvenueLight[] = [];
  const bastionBuf = new MeshBuf();

  const segTrimU = new Float32Array(segments.length);
  const segTrimV = new Float32Array(segments.length);
  const nodeRadii = new Float32Array(nodes.length);

  // Build fresh per-node adjacency directly from the passed `segments` array (`0..segments.length - 1`)
  // so filtered era subgraphs NEVER mismatch indices against `node.segments`!
  const pavedIncident: number[][] = Array.from({ length: nodes.length }, () => []);
  const laneIncident: number[][] = Array.from({ length: nodes.length }, () => []);
  for (let sIdx = 0; sIdx < segments.length; sIdx++) {
    const seg = segments[sIdx]!;
    const target = seg.tier === "lane" ? laneIncident : pavedIncident;
    if (seg.u >= 0 && seg.u < nodes.length) target[seg.u]!.push(sIdx);
    if (seg.v >= 0 && seg.v < nodes.length) target[seg.v]!.push(sIdx);
  }

  // -------------------------------- Pass 0: Collect & Reconcile All Paved Arm Trims
  const pavedArmsByNode: (IncidentArm[] | null)[] = new Array(nodes.length).fill(null);

  for (let nIdx = 0; nIdx < nodes.length; nIdx++) {
    const node = nodes[nIdx]!;
    const incident = pavedIncident[nIdx]!;
    if (incident.length === 0) continue;
    const arms: IncidentArm[] = [];

    for (let k = 0; k < incident.length; k++) {
      const sIdx = incident[k]!;
      const seg = segments[sIdx]!;
      const isU = seg.u === node.id;
      const other = nodes[isU ? seg.v : seg.u];
      if (!other) continue;
      const dx = other.x - node.x;
      const dz = other.z - node.z;
      const armLen = Math.hypot(dx, dz);
      if (armLen < 0.2) continue;
      const ux = dx / armLen;
      const uz = dz / armLen;
      const hw = seg.width * 0.5;
      const cw = curbWidthForTier(seg.tier);
      arms.push({
        segId: sIdx,
        isU,
        tier: seg.tier,
        ux,
        uz,
        lx: uz,
        lz: -ux,
        rx: -uz,
        rz: ux,
        theta: Math.atan2(dz, dx),
        hw,
        cw,
        armLen,
        minTrim: 0,
        desiredTrim: 0,
        trim: 0,
      });
    }

    if (arms.length === 0) continue;
    arms.sort((a, b) => a.theta - b.theta);

    if (arms.length === 1) {
      // Degree-1 cul-de-sac: `trim = 0` so the straight curbs & carriageway meet the semicircular cap
      // at the EXACT diameter endpoints `(node ± r * hw)` with 0.000000u gap and ZERO overlap!
      const a = arms[0]!;
      a.minTrim = 0;
      a.desiredTrim = 0;
      a.trim = 0;
    } else {
      computeArmTrimTargets(arms, false);
    }
    pavedArmsByNode[nIdx] = arms;
  }

  reconcileSegmentTrims(nodes, segments, pavedArmsByNode, segTrimU, segTrimV, false);

  // -------------------------------- Pass 1: Emit Paved Junction Polygons, Curved Raised Curbs & Tram Rails
  const nodeOuterCurbs: Seg2D[][] = Array.from({ length: nodes.length }, () => []);

  for (let nIdx = 0; nIdx < nodes.length; nIdx++) {
    const node = nodes[nIdx]!;
    const arms = pavedArmsByNode[nIdx];
    if (!arms || arms.length === 0) continue;
    const deg = arms.length;
    const outerEdges = nodeOuterCurbs[nIdx]!;

    // Case A: Degree-1 dead-end / cul-de-sac rounded cap + seamless wrap-around curb (`0.000u` split gap!)
    if (deg === 1) {
      const a = arms[0]!;
      const trim = a.trim;
      nodeRadii[nIdx] = a.hw + a.cw;

      const capSteps = 12;
      const innerPts: Pt2[] = [];
      const outerPts: Pt2[] = [];
      const pR: Pt2 = { x: node.x + a.ux * trim + a.rx * a.hw, z: node.z + a.uz * trim + a.rz * a.hw };
      const pROut: Pt2 = { x: node.x + a.ux * trim + a.rx * (a.hw + a.cw), z: node.z + a.uz * trim + a.rz * (a.hw + a.cw) };
      const pL: Pt2 = { x: node.x + a.ux * trim + a.lx * a.hw, z: node.z + a.uz * trim + a.lz * a.hw };
      const pLOut: Pt2 = { x: node.x + a.ux * trim + a.lx * (a.hw + a.cw), z: node.z + a.uz * trim + a.lz * (a.hw + a.cw) };

      if (trim > 1e-4) {
        innerPts.push(pR);
        outerPts.push(pROut);
      }

      for (let k = 0; k <= capSteps; k++) {
        let cx: number;
        let cz: number;
        if (k === 0) {
          cx = a.rx;
          cz = a.rz;
        } else if (k === capSteps) {
          cx = a.lx;
          cz = a.lz;
        } else {
          const ang = a.theta + Math.PI * 0.5 + (k / capSteps) * Math.PI;
          cx = Math.cos(ang);
          cz = Math.sin(ang);
        }
        innerPts.push({ x: node.x + cx * a.hw, z: node.z + cz * a.hw });
        outerPts.push({ x: node.x + cx * (a.hw + a.cw), z: node.z + cz * (a.hw + a.cw) });
      }

      if (trim > 1e-4) {
        innerPts.push(pL);
        outerPts.push(pLOut);
      }

      // Emit exact upward-facing semicircle fan (and trim strip if any) — zero degenerate diameter tris!
      for (let m = 0; m + 1 < innerPts.length; m++) {
        pushJunctionTri(junctionBuf, node, innerPts[m + 1]!, innerPts[m]!, ROAD_SURFACE_Y);
      }
      if (trim > 1e-4) {
        pushJunctionTri(junctionBuf, node, pR, pL, ROAD_SURFACE_Y);
      }

      if (a.cw > 0) {
        pushCurbStrip(curbBuf, innerPts, outerPts);
        for (let k = 0; k + 1 < outerPts.length; k++) {
          outerEdges.push({ ax: outerPts[k]!.x, az: outerPts[k]!.z, bx: outerPts[k + 1]!.x, bz: outerPts[k + 1]!.z });
        }
      }
      // Record straight arm outer curbs near the node for dirt-lane apron ray-clipping
      const ext = Math.min(a.armLen, trim + 6.0);
      const off = a.hw + a.cw;
      outerEdges.push(
        { ax: node.x + a.ux * trim + a.lx * off, az: node.z + a.uz * trim + a.lz * off, bx: node.x + a.ux * ext + a.lx * off, bz: node.z + a.uz * ext + a.lz * off },
        { ax: node.x + a.ux * trim + a.rx * off, az: node.z + a.uz * trim + a.rz * off, bx: node.x + a.ux * ext + a.rx * off, bz: node.z + a.uz * ext + a.rz * off },
      );
      continue;
    }

    // Case B: Degree >= 2 arbitrary-angle filleted junction + concentric outer bends!
    let maxNodeRad = 0;
    for (let i = 0; i < deg; i++) {
      const a = arms[i]!;
      maxNodeRad = Math.max(maxNodeRad, Math.hypot(a.trim, a.hw + a.cw));
    }
    nodeRadii[nIdx] = maxNodeRad;
    junctionTracks(railBuf, node.x, node.z, arms);

    const polyPts: Pt2[] = [];

    for (let i = 0; i < deg; i++) {
      const j = (i + 1) % deg;
      const ai = arms[i]!;
      const aj = arms[j]!;
      let dTheta = aj.theta - ai.theta;
      if (dTheta <= 0) dTheta += Math.PI * 2;

      const pLi: Pt2 = {
        x: node.x + ai.ux * ai.trim + ai.lx * ai.hw,
        z: node.z + ai.uz * ai.trim + ai.lz * ai.hw,
      };
      const pRi: Pt2 = {
        x: node.x + ai.ux * ai.trim + ai.rx * ai.hw,
        z: node.z + ai.uz * ai.trim + ai.rz * ai.hw,
      };

      const { inner: innerArc, outer: outerArc } = buildJunctionCornerArc(node, ai, aj, dTheta, FILLET_STEPS);

      polyPts.push(pLi, pRi);
      for (let k = 1; k + 1 < innerArc.length; k++) {
        polyPts.push(innerArc[k]!);
      }

      if (ai.cw > 0 || aj.cw > 0) {
        pushCurbStrip(curbBuf, innerArc, outerArc);
        for (let k = 0; k + 1 < outerArc.length; k++) {
          outerEdges.push({
            ax: outerArc[k]!.x,
            az: outerArc[k]!.z,
            bx: outerArc[k + 1]!.x,
            bz: outerArc[k + 1]!.z,
          });
        }
      }

      // Also include nearby straight-arm outer curb walls for dirt-lane bevel clipping
      const ext = Math.min(ai.armLen, ai.trim + 6.0);
      const off = ai.hw + ai.cw;
      outerEdges.push(
        { ax: node.x + ai.ux * ai.trim + ai.lx * off, az: node.z + ai.uz * ai.trim + ai.lz * off, bx: node.x + ai.ux * ext + ai.lx * off, bz: node.z + ai.uz * ext + ai.lz * off },
        { ax: node.x + ai.ux * ai.trim + ai.rx * off, az: node.z + ai.uz * ai.trim + ai.rz * off, bx: node.x + ai.ux * ext + ai.rx * off, bz: node.z + ai.uz * ext + ai.rz * off },
      );
    }

    // Exact 2D ear-clipping triangulation: 100% strictly inside the curb perimeter, ZERO spikes, ZERO overlaps!
    const tris = triangulatePolygon2D(polyPts);
    for (let t = 0; t < tris.length; t++) {
      const [ta, tb, tc] = tris[t]!;
      pushJunctionTri(junctionBuf, ta, tb, tc, ROAD_SURFACE_Y);
    }
  }

  // -------------------------------- Pass 2: Emit Every Trimmed Straight Paved Road Ribbon, Curbs, Rails & Accents
  for (let sIdx = 0; sIdx < segments.length; sIdx++) {
    const seg = segments[sIdx]!;
    if (seg.tier === "lane") continue;
    const nu = nodes[seg.u];
    const nv = nodes[seg.v];
    if (!nu || !nv) continue;
    const dx = nv.x - nu.x;
    const dz = nv.z - nu.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.25) continue;

    const ux = dx / len;
    const uz = dz / len;
    const lx = uz;
    const lz = -ux;
    const rx = -uz;
    const rz = ux;
    const hw = seg.width * 0.5;
    const cw = curbWidthForTier(seg.tier);

    const tU = segTrimU[sIdx]!;
    const tV = segTrimV[sIdx]!;
    const startDist = tU;
    const endDist = len - tV;
    if (endDist <= startDist + 0.04) continue;

    const spans: [number, number][] = [];
    if (seg.bridge) {
      const bMid = (seg.bridge.x - nu.x) * ux + (seg.bridge.z - nu.z) * uz;
      const halfBridge = seg.bridge.span * 0.44;
      const bStart = bMid - halfBridge;
      const bEnd = bMid + halfBridge;
      if (bStart > startDist + 0.35) spans.push([startDist, Math.min(endDist, bStart)]);
      if (endDist > bEnd + 0.35) spans.push([Math.max(startDist, bEnd), endDist]);
    } else {
      spans.push([startDist, endDist]);
    }

    const isHighwayBase = seg.tier === "highway" && len >= 9.5;
    const uvLenScale = 1 / 12.0;

    for (const [s0, s1] of spans) {
      const spanLen = s1 - s0;
      if (spanLen < 0.04) continue;
      // Route very short highway bridge/junction connector spans (< 9.5u) onto seamless sandstone flagstones so no lonely dark basalt dashes appear!
      const isHighway = isHighwayBase && spanLen >= 9.5;
      const surfaceBuf = isHighway ? highwayBuf : localBuf;
      const ax = nu.x + ux * s0;
      const az = nu.z + uz * s0;
      const bx = nu.x + ux * s1;
      const bz = nu.z + uz * s1;

      const aLx = ax + lx * hw;
      const aLz = az + lz * hw;
      const aRx = ax + rx * hw;
      const aRz = az + rz * hw;
      const bLx = bx + lx * hw;
      const bLz = bz + lz * hw;
      const bRx = bx + rx * hw;
      const bRz = bz + rz * hw;

      if (isHighway) {
        // Imperial highway keeps ribbon-aligned UVs so bronze border strips & wheel tracks align along carriageway!
        const u0 = s0 * uvLenScale;
        const u1 = s1 * uvLenScale;
        surfaceBuf.upQuad(
          aLx, aLz, u0, 0.04,
          aRx, aRz, u0, 0.96,
          bRx, bRz, u1, 0.96,
          bLx, bLz, u1, 0.04,
          ROAD_SURFACE_Y,
        );
      } else {
        // Local streets & avenues share IDENTICAL world-space XZ UVs with `junctionBuf` -> ZERO intersection texture seam!
        surfaceBuf.upQuad(
          aLx, aLz, aLx * JUNCTION_UV_SCALE, aLz * JUNCTION_UV_SCALE,
          aRx, aRz, aRx * JUNCTION_UV_SCALE, aRz * JUNCTION_UV_SCALE,
          bRx, bRz, bRx * JUNCTION_UV_SCALE, bRz * JUNCTION_UV_SCALE,
          bLx, bLz, bLx * JUNCTION_UV_SCALE, bLz * JUNCTION_UV_SCALE,
          ROAD_SURFACE_Y,
        );
      }

      if (cw > 0) {
        pushCurbStrip(
          curbBuf,
          [{ x: aLx, z: aLz }, { x: bLx, z: bLz }],
          [{ x: ax + lx * (hw + cw), z: az + lz * (hw + cw) }, { x: bx + lx * (hw + cw), z: bz + lz * (hw + cw) }],
        );
        pushCurbStrip(
          curbBuf,
          [{ x: aRx, z: aRz }, { x: bRx, z: bRz }],
          [{ x: ax + rx * (hw + cw), z: az + rz * (hw + cw) }, { x: bx + rx * (hw + cw), z: bz + rz * (hw + cw) }],
        );
      }

      // Dual-lane 3D brass tramway rail bars & roadside bollards/parapets on all highways & avenues!
      if (seg.tier === "highway" || seg.tier === "avenue") {
        pushTramwayRailSpan(railBuf, ax, az, ux, uz, rx, rz, spanLen, hw);
        if (cw > 0) {
          pushRoadsideAccentsSpan(bollardBuf, bastionBuf, ax, az, ux, uz, rx, rz, spanLen, hw, cw);
          // Extend selected curb posts into lamps, after the junction and
          // bridge cuts. Never add a separate pole inside a carriageway.
          if (spanLen >= 8.5 && (seg.tier === "highway" || spanLen >= 13)) {
            const stations = Math.min(18,Math.floor((spanLen-3.3)/6.8)+1);
            for(let i=0; i<stations; i+=3) {
              const along = stations === 1 ? spanLen/2 : 1.65 + i*(spanLen-3.3)/(stations-1);
              const offset = (hw+cw*0.54)*((i+seg.id)%2 ? 1 : -1);
              avenueLights.push({x:ax+ux*along+rx*offset,z:az+uz*along+rz*offset,ux,uz,district:seg.districtIndex});
            }
          }
        }
      }
    }
  }

  // -------------------------------- Pass 3: Rural Dirt Lanes (Zero Z-Fighting, Rounded Caps, Shared Dirt Junctions & Beveled Curb Aprons!)
  const laneArmsByNode: (IncidentArm[] | null)[] = new Array(nodes.length).fill(null);

  // Per-segment paved-end bevel trim triples `[dLeft, dCenter, dRight]` (null when endpoint is a dirt-only node)
  const laneBevelU: (readonly [number, number, number] | null)[] = new Array(segments.length).fill(null);
  const laneBevelV: (readonly [number, number, number] | null)[] = new Array(segments.length).fill(null);

  const castCurbExit = (ox: number, oz: number, ux: number, uz: number, edges: readonly Seg2D[], maxD: number, fallback: number): number => {
    let best = -1;
    for (let e = 0; e < edges.length; e++) {
      const t = raySegmentHit2D(ox, oz, ux, uz, edges[e]!);
      if (t !== null && t <= maxD && t > best) best = t;
    }
    return best >= 0 ? best : fallback;
  };

  for (let nIdx = 0; nIdx < nodes.length; nIdx++) {
    const node = nodes[nIdx]!;
    const incident = laneIncident[nIdx]!;
    if (incident.length === 0) continue;

    const isPavedNode = pavedIncident[nIdx]!.length > 0;
    const arms: IncidentArm[] = [];
    for (let k = 0; k < incident.length; k++) {
      const sIdx = incident[k]!;
      const seg = segments[sIdx]!;
      const isU = seg.u === node.id;
      const other = nodes[isU ? seg.v : seg.u];
      if (!other) continue;
      const dx = other.x - node.x;
      const dz = other.z - node.z;
      const armLen = Math.hypot(dx, dz);
      if (armLen < 0.25) continue;
      const ux = dx / armLen;
      const uz = dz / armLen;
      arms.push({
        segId: sIdx,
        isU,
        tier: "lane",
        ux,
        uz,
        lx: uz,
        lz: -ux,
        rx: -uz,
        rz: ux,
        theta: Math.atan2(dz, dx),
        hw: seg.width * 0.5,
        cw: 0,
        armLen,
        minTrim: 0,
        desiredTrim: 0,
        trim: 0,
      });
    }

    if (arms.length === 0) continue;
    arms.sort((a, b) => a.theta - b.theta);

    if (isPavedNode) {
      // Dirt lane(s) joining a paved road node: clip flush against the outer stone curb face
      // (tucked `0.15u` beneath the opaque curb stone at `LANE_SURFACE_Y = 0.072` — zero gap, zero white wedges!)
      const outerEdges = nodeOuterCurbs[nIdx]!;
      const fallbackR = Math.max(1.4, Math.min(nodeRadii[nIdx] || 2.2, 4.2));
      for (let k = 0; k < arms.length; k++) {
        const a = arms[k]!;
        const maxSearch = Math.min(a.armLen * 0.55, Math.max(fallbackR + 3.5, 7.5));
        const hitC = castCurbExit(node.x, node.z, a.ux, a.uz, outerEdges, maxSearch, fallbackR);
        const hitL = castCurbExit(node.x + a.lx * a.hw, node.z + a.lz * a.hw, a.ux, a.uz, outerEdges, maxSearch, hitC);
        const hitR = castCurbExit(node.x + a.rx * a.hw, node.z + a.rz * a.hw, a.ux, a.uz, outerEdges, maxSearch, hitC);
        // Guard oblique outliers so bevel angle stays natural and never shoots wildly far down the lane
        const clampEdge = (h: number) => Math.max(0.25, Math.min(hitC + a.hw * 1.35, Math.max(hitC - a.hw * 1.15, h)));
        const dC = Math.max(0.25, hitC - 0.15);
        const dL = Math.max(0.25, clampEdge(hitL) - 0.15);
        const dR = Math.max(0.25, clampEdge(hitR) - 0.15);
        const flatTrim = Math.min(a.armLen * 0.45, Math.max(dL, dC, dR) + 0.85);
        a.minTrim = Math.min(a.armLen * 0.45, Math.max(dL, dC, dR));
        a.desiredTrim = flatTrim;
        a.trim = flatTrim;
        if (a.isU) laneBevelU[a.segId] = [dL, dC, dR];
        else laneBevelV[a.segId] = [dL, dC, dR];
      }
      // If 2+ dirt lanes leave the same paved node at close angles, clip their bevels cleanly past
      // their lane-to-lane intersection so two adjacent dirt aprons NEVER overlap or Z-fight!
      if (arms.length >= 2) {
        const extraClear = new Float32Array(arms.length);
        for (let i = 0; i < arms.length; i++) {
          const j = (i + 1) % arms.length;
          const ai = arms[i]!;
          const aj = arms[j]!;
          let dTheta = aj.theta - ai.theta;
          if (dTheta <= 0) dTheta += Math.PI * 2;
          if (dTheta < Math.PI - 0.14 && dTheta > 0.12) {
            const sinD = Math.max(0.32, Math.sin(dTheta));
            const cosD = Math.cos(dTheta);
            const flarePad = 0.28;
            const tI = Math.min(5.2, Math.max(0.3, (aj.hw + flarePad + (ai.hw + flarePad) * cosD) / sinD));
            const tJ = Math.min(5.2, Math.max(0.3, (ai.hw + flarePad + (aj.hw + flarePad) * cosD) / sinD));
            if (tI > extraClear[i]!) extraClear[i] = tI;
            if (tJ > extraClear[j]!) extraClear[j] = tJ;
          }
        }
        for (let i = 0; i < arms.length; i++) {
          const c = extraClear[i]!;
          if (c <= 0) continue;
          const a = arms[i]!;
          const clampedC = Math.min(a.armLen * 0.45, c + 0.06);
          const prev = a.isU ? laneBevelU[a.segId] : laneBevelV[a.segId];
          if (prev) {
            const nextBev: readonly [number, number, number] = [
              Math.max(prev[0], clampedC),
              Math.max(prev[1], clampedC),
              Math.max(prev[2], clampedC),
            ];
            if (a.isU) laneBevelU[a.segId] = nextBev;
            else laneBevelV[a.segId] = nextBev;
          }
          a.minTrim = Math.max(a.minTrim, clampedC);
          a.desiredTrim = Math.max(a.desiredTrim, Math.min(a.armLen * 0.45, clampedC + 0.55));
          a.trim = a.desiredTrim;
        }
      }
      laneArmsByNode[nIdx] = arms;
      continue;
    }

    if (arms.length === 1) {
      // Free dirt lane end: rounded turnaround cap at `trim = 0`!
      const a = arms[0]!;
      a.minTrim = 0;
      a.desiredTrim = 0;
      a.trim = 0;
    } else {
      computeArmTrimTargets(arms, true);
    }
    laneArmsByNode[nIdx] = arms;
  }

  reconcileSegmentTrims(nodes, segments, laneArmsByNode, segTrimU, segTrimV, true);

  // Pass 3b: Emit dirt-only rounded caps & shared non-overlapping dirt junctions (`LANE_SURFACE_Y`)
  const DIRT_UV_SCALE = 0.22;
  const pushDirtTri = (
    ax: number, az: number, au: number, av: number,
    bx: number, bz: number, bu: number, bv: number,
    cx: number, cz: number, cu: number, cv: number,
  ) => {
    const crossY = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    if (Math.abs(crossY) < 1e-6) return;
    if (crossY >= 0) {
      laneBuf.tri(ax, LANE_SURFACE_Y, az, au, av, bx, LANE_SURFACE_Y, bz, bu, bv, cx, LANE_SURFACE_Y, cz, cu, cv, 0, 1, 0);
    } else {
      laneBuf.tri(ax, LANE_SURFACE_Y, az, au, av, cx, LANE_SURFACE_Y, cz, cu, cv, bx, LANE_SURFACE_Y, bz, bu, bv, 0, 1, 0);
    }
  };

  for (let nIdx = 0; nIdx < nodes.length; nIdx++) {
    if (pavedIncident[nIdx]!.length > 0) continue;
    const arms = laneArmsByNode[nIdx];
    if (!arms || arms.length === 0) continue;
    const node = nodes[nIdx]!;
    const deg = arms.length;

    if (deg === 1) {
      // Rounded grassy-verge dirt turnaround cap behind `node` (`trim = 0`, zero overlap with straight arm!)
      const a = arms[0]!;
      const capSteps = 10;
      const capPts: Pt2[] = [];
      for (let k = 0; k <= capSteps; k++) {
        let cx: number;
        let cz: number;
        if (k === 0) {
          cx = a.rx;
          cz = a.rz;
        } else if (k === capSteps) {
          cx = a.lx;
          cz = a.lz;
        } else {
          const ang = a.theta + Math.PI * 0.5 + (k / capSteps) * Math.PI;
          cx = Math.cos(ang);
          cz = Math.sin(ang);
        }
        capPts.push({ x: node.x + cx * a.hw, z: node.z + cz * a.hw });
      }
      const uBase = (a.isU ? 0 : a.armLen) * DIRT_UV_SCALE;
      for (let m = 0; m < capSteps; m++) {
        const p0 = capPts[m]!;
        const p1 = capPts[m + 1]!;
        // Center packed earth (`v = 0.30`) fading cleanly to grassy outer rim (`v = 0.0`)!
        pushDirtTri(
          node.x, node.z, uBase, 0.30,
          p1.x, p1.z, uBase + (m + 1) * 0.08, 0.0,
          p0.x, p0.z, uBase + m * 0.08, 0.0,
        );
      }
      continue;
    }

    // Degree >= 2 dirt-only intersection (L-bend, T/Y, 4-way, or star): ONE shared non-overlapping polygon!
    const polyPts: Pt2[] = [];
    const armSeams: Array<{ pL: Pt2; pM: Pt2; pR: Pt2; uSeam: number }> = [];
    const vergeArcs: Pt2[][] = [];

    for (let i = 0; i < deg; i++) {
      const j = (i + 1) % deg;
      const ai = arms[i]!;
      const aj = arms[j]!;
      let dTheta = aj.theta - ai.theta;
      if (dTheta <= 0) dTheta += Math.PI * 2;

      const pLi: Pt2 = { x: node.x + ai.ux * ai.trim + ai.lx * ai.hw, z: node.z + ai.uz * ai.trim + ai.lz * ai.hw };
      const pMi: Pt2 = { x: node.x + ai.ux * ai.trim, z: node.z + ai.uz * ai.trim };
      const pRi: Pt2 = { x: node.x + ai.ux * ai.trim + ai.rx * ai.hw, z: node.z + ai.uz * ai.trim + ai.rz * ai.hw };
      const uSeam = (ai.isU ? ai.trim : ai.armLen - ai.trim) * DIRT_UV_SCALE;
      armSeams.push({ pL: pLi, pM: pMi, pR: pRi, uSeam });

      const { inner: arc } = buildJunctionCornerArc(node, ai, aj, dTheta, 6);
      vergeArcs.push(arc);

      polyPts.push(pLi, pMi, pRi);
      for (let k = 1; k + 1 < arc.length; k++) {
        polyPts.push(arc[k]!);
      }
    }

    // Check if polygon is strictly star-shaped from `node` (true for all normal bends/T/X junctions!)
    let starShaped = true;
    for (let m = 0; m < polyPts.length; m++) {
      const p0 = polyPts[m]!;
      const p1 = polyPts[(m + 1) % polyPts.length]!;
      const cross = (p0.x - node.x) * (p1.z - node.z) - (p0.z - node.z) * (p1.x - node.x);
      if (cross < -1e-4) {
        starShaped = false;
        break;
      }
    }

    if (starShaped) {
      // Seamless UV-matched fan: arm seams match straight wheel ruts `[0, 0.5, 1]`, curved verges feather to grass `v = 0`!
      const uHub = (node.x + node.z) * 0.05;
      for (let i = 0; i < deg; i++) {
        const seam = armSeams[i]!;
        pushDirtTri(
          node.x, node.z, uHub, 0.30,
          seam.pM.x, seam.pM.z, seam.uSeam, 0.5,
          seam.pL.x, seam.pL.z, seam.uSeam, 0.0,
        );
        pushDirtTri(
          node.x, node.z, uHub, 0.70,
          seam.pR.x, seam.pR.z, seam.uSeam, 1.0,
          seam.pM.x, seam.pM.z, seam.uSeam, 0.5,
        );
        const arc = vergeArcs[i]!;
        for (let k = 0; k + 1 < arc.length; k++) {
          const q0 = arc[k]!;
          const q1 = arc[k + 1]!;
          pushDirtTri(
            node.x, node.z, uHub, 0.30,
            q1.x, q1.z, uHub + (k + 1) * 0.08, 0.0,
            q0.x, q0.z, uHub + k * 0.08, 0.0,
          );
        }
      }
    } else {
      // Ear-clipped fallback for ultra-tight irregular dirt junctions (100% zero overlap, zero spikes!)
      const tris = triangulatePolygon2D(polyPts);
      const vergeSet = new Set<Pt2>();
      for (const arc of vergeArcs) {
        for (const pt of arc) vergeSet.add(pt);
      }
      const uvFor = (p: Pt2) => (vergeSet.has(p) ? 0.0 : 0.32);
      for (let t = 0; t < tris.length; t++) {
        const [a, b, c] = tris[t]!;
        pushDirtTri(
          a.x, a.z, (a.x + a.z) * 0.11, uvFor(a),
          b.x, b.z, (b.x + b.z) * 0.11, uvFor(b),
          c.x, c.z, (c.x + c.z) * 0.11, uvFor(c),
        );
      }
    }
  }

  // Pass 3c: Emit trimmed straight dirt ribbons + beveled paved-curb aprons (ZERO overlap with dirt junctions or paved curbs!)
  for (let sIdx = 0; sIdx < segments.length; sIdx++) {
    const seg = segments[sIdx]!;
    if (seg.tier !== "lane") continue;
    const nu = nodes[seg.u];
    const nv = nodes[seg.v];
    if (!nu || !nv) continue;
    const dx = nv.x - nu.x;
    const dz = nv.z - nu.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.25) continue;

    const ux = dx / len;
    const uz = dz / len;
    const lx = uz;
    const lz = -ux;
    const rx = -uz;
    const rz = ux;
    const hw = seg.width * 0.5;

    const tU = segTrimU[sIdx]!;
    const tV = segTrimV[sIdx]!;
    const startDist = tU;
    const endDist = len - tV;

    // Emit beveled packed-earth turn-off apron where the U end joins a paved curb!
    const bevU = laneBevelU[sIdx];
    if (bevU && startDist > 0.2) {
      const [rawDL, rawDC, rawDR] = bevU;
      const dL = Math.min(rawDL, startDist - 0.04);
      const dC = Math.min(rawDC, startDist - 0.04);
      const dR = Math.min(rawDR, startDist - 0.04);
      if (startDist - Math.min(dL, dC, dR) > 0.06) {
        const flareHw = hw + 0.24;
        const u1 = startDist * DIRT_UV_SCALE;
        const l0x = nu.x + ux * dL + lx * flareHw, l0z = nu.z + uz * dL + lz * flareHw;
        const c0x = nu.x + ux * dC, c0z = nu.z + uz * dC;
        const r0x = nu.x + ux * dR + rx * flareHw, r0z = nu.z + uz * dR + rz * flareHw;
        const l1x = nu.x + ux * startDist + lx * hw, l1z = nu.z + uz * startDist + lz * hw;
        const c1x = nu.x + ux * startDist, c1z = nu.z + uz * startDist;
        const r1x = nu.x + ux * startDist + rx * hw, r1z = nu.z + uz * startDist + rz * hw;
        laneBuf.upQuad(l0x, l0z, dL * DIRT_UV_SCALE, 0.0, c0x, c0z, dC * DIRT_UV_SCALE, 0.5, c1x, c1z, u1, 0.5, l1x, l1z, u1, 0.0, LANE_SURFACE_Y);
        laneBuf.upQuad(c0x, c0z, dC * DIRT_UV_SCALE, 0.5, r0x, r0z, dR * DIRT_UV_SCALE, 1.0, r1x, r1z, u1, 1.0, c1x, c1z, u1, 0.5, LANE_SURFACE_Y);
      }
    }

    // Emit beveled packed-earth turn-off apron where the V end joins a paved curb!
    const bevV = laneBevelV[sIdx];
    if (bevV && tV > 0.2) {
      // Note: at node V, arm points along `-u`, so arm's left is `r` and arm's right is `l`!
      const [rawDL_v, rawDC_v, rawDR_v] = bevV;
      const dR_fromV = Math.min(rawDL_v, tV - 0.04); // V-arm's left == segment's right
      const dC_fromV = Math.min(rawDC_v, tV - 0.04);
      const dL_fromV = Math.min(rawDR_v, tV - 0.04); // V-arm's right == segment's left
      if (tV - Math.min(dL_fromV, dC_fromV, dR_fromV) > 0.06) {
        const flareHw = hw + 0.24;
        const eL = len - dL_fromV;
        const eC = len - dC_fromV;
        const eR = len - dR_fromV;
        const u0 = endDist * DIRT_UV_SCALE;
        const l0x = nu.x + ux * endDist + lx * hw, l0z = nu.z + uz * endDist + lz * hw;
        const c0x = nu.x + ux * endDist, c0z = nu.z + uz * endDist;
        const r0x = nu.x + ux * endDist + rx * hw, r0z = nu.z + uz * endDist + rz * hw;
        const l1x = nu.x + ux * eL + lx * flareHw, l1z = nu.z + uz * eL + lz * flareHw;
        const c1x = nu.x + ux * eC, c1z = nu.z + uz * eC;
        const r1x = nu.x + ux * eR + rx * flareHw, r1z = nu.z + uz * eR + rz * flareHw;
        laneBuf.upQuad(l0x, l0z, u0, 0.0, c0x, c0z, u0, 0.5, c1x, c1z, eC * DIRT_UV_SCALE, 0.5, l1x, l1z, eL * DIRT_UV_SCALE, 0.0, LANE_SURFACE_Y);
        laneBuf.upQuad(c0x, c0z, u0, 0.5, r0x, r0z, u0, 1.0, r1x, r1z, eR * DIRT_UV_SCALE, 1.0, c1x, c1z, eC * DIRT_UV_SCALE, 0.5, LANE_SURFACE_Y);
      }
    }

    if (endDist <= startDist + 0.04) continue;

    // Straight trimmed dirt ribbon (strictly [startDist, endDist], zero overlap with junctions, caps, or aprons!)
    const ax = nu.x + ux * startDist;
    const az = nu.z + uz * startDist;
    const bx = nu.x + ux * endDist;
    const bz = nu.z + uz * endDist;
    const u0 = startDist * DIRT_UV_SCALE;
    const u1 = endDist * DIRT_UV_SCALE;

    laneBuf.upQuad(
      ax + lx * hw, az + lz * hw, u0, 0,
      ax + rx * hw, az + rz * hw, u0, 1,
      bx + rx * hw, bz + rz * hw, u1, 1,
      bx + lx * hw, bz + lz * hw, u1, 0,
      LANE_SURFACE_Y,
    );
  }

  const segmentTrims: (readonly [number, number])[] = [];
  for (let i = 0; i < segments.length; i++) {
    segmentTrims.push([segTrimU[i]!, segTrimV[i]!]);
  }

  return {
    highway: highwayBuf.toGeometry(),
    local: localBuf.toGeometry(),
    lane: laneBuf.toGeometry(),
    junction: junctionBuf.toGeometry(),
    curb: curbBuf.toGeometry(),
    rails: railBuf.toGeometry(),
    roadsideAccents: bollardBuf.toGeometry(),
    avenueLights,
    bastionAccents: bastionBuf.toGeometry(),
    segmentTrims,
    nodeRadii: Array.from(nodeRadii),
  };
}

export function buildUnifiedRoadMeshes(
  nodes: readonly UnifiedRoadNode[],
  segments: readonly UnifiedRoadSegment[],
  mats: {
    roadHighwayMat: Material;
    roadLocalMat: Material;
    roadJunctionMat?: Material;
    roadCurbMat?: Material;
    roadDirtMat?: Material;
    roadRailMat?: Material;
    roadAccentMat?: Material;
    roadBastionAccentMat?: Material;
  },
  geometries=buildUnifiedRoadGeometries(nodes,segments),
): UnifiedRoadMeshes {

  const ownedFallbackMats: Material[] = [];
  let railMat = mats.roadRailMat;
  if (!railMat) {
    railMat = new MeshStandardMaterial({
      color: 0xb09664,
      roughness: 0.44,
      metalness: 0.56,
      emissive: 0x1a1205,
      emissiveIntensity: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    ownedFallbackMats.push(railMat);
  }
  const bollardMat = mats.roadAccentMat ?? railMat;
  let bastionMat = mats.roadBastionAccentMat;
  if (!bastionMat) {
    bastionMat = new MeshStandardMaterial({
      color: 0x52565e,
      roughness: 0.72,
      metalness: 0.24,
    });
    ownedFallbackMats.push(bastionMat);
  }

  const highwayMesh = new Mesh(geometries.highway, mats.roadHighwayMat);
  highwayMesh.name = "UnifiedHighways";
  highwayMesh.receiveShadow = true;
  highwayMesh.castShadow = false;
  highwayMesh.frustumCulled = false;

  const localMesh = new Mesh(geometries.local, mats.roadLocalMat);
  localMesh.name = "UnifiedLocalStreets";
  localMesh.receiveShadow = true;
  localMesh.castShadow = false;
  localMesh.frustumCulled = false;

  const laneMesh = new Mesh(geometries.lane, mats.roadDirtMat ?? mats.roadLocalMat);
  laneMesh.name = "UnifiedRuralDirtLanes";
  laneMesh.receiveShadow = true;
  laneMesh.castShadow = false;
  laneMesh.frustumCulled = false;

  const junctionMesh = new Mesh(geometries.junction, mats.roadJunctionMat ?? mats.roadLocalMat);
  junctionMesh.name = "UnifiedFilletedJunctions";
  junctionMesh.receiveShadow = true;
  junctionMesh.castShadow = false;
  junctionMesh.frustumCulled = false;
  junctionMesh.renderOrder = 1;

  const curbMesh = new Mesh(geometries.curb, mats.roadCurbMat ?? mats.roadJunctionMat ?? mats.roadLocalMat);
  curbMesh.name = "UnifiedLimestoneCurbs";
  curbMesh.receiveShadow = true;
  curbMesh.castShadow = false;
  curbMesh.frustumCulled = false;
  curbMesh.renderOrder = 2;

  const railMesh = new Mesh(geometries.rails, railMat);
  railMesh.name = "UnifiedBrassTramRails";
  railMesh.receiveShadow = true;
  railMesh.castShadow = false;
  railMesh.frustumCulled = false;
  railMesh.visible = false;

  const accentMesh = new Mesh(geometries.roadsideAccents, bollardMat);
  accentMesh.name = "UnifiedRoadsideAccents";
  accentMesh.receiveShadow = true;
  accentMesh.castShadow = false;
  accentMesh.frustumCulled = false;
  accentMesh.visible = true;

  let activeAppearance: ConcreteRoadAppearanceId = "travertine_avenue";
  const setRoadAppearance = (appearance: ConcreteRoadAppearanceId): void => {
    activeAppearance = appearance;
    if (appearance === "lapis_tramway") {
      railMesh.visible = true;
      accentMesh.geometry = geometries.roadsideAccents;
      accentMesh.material = bollardMat;
      accentMesh.visible = true;
    } else if (appearance === "basalt_bastion") {
      railMesh.visible = false;
      accentMesh.geometry = geometries.bastionAccents;
      accentMesh.material = bastionMat;
      accentMesh.visible = true;
    } else if (appearance === "travertine_avenue") {
      railMesh.visible = false;
      accentMesh.geometry = geometries.roadsideAccents;
      accentMesh.material = bollardMat;
      accentMesh.visible = true;
    } else {
      // "earth_cobble": clean rural village cobbles — hide 3D rails & avenue bollards!
      railMesh.visible = false;
      accentMesh.visible = false;
    }
  };
  setRoadAppearance(activeAppearance);

  return {
    highwayMesh,
    localMesh,
    laneMesh,
    junctionMesh,
    curbMesh,
    railMesh,
    accentMesh,
    geometries,
    setRoadAppearance,
    getRoadAppearance: () => activeAppearance,
    dispose: () => {
      geometries.highway.dispose();
      geometries.local.dispose();
      geometries.lane.dispose();
      geometries.junction.dispose();
      geometries.curb.dispose();
      geometries.rails.dispose();
      geometries.roadsideAccents.dispose();
      geometries.bastionAccents.dispose();
      for (const m of ownedFallbackMats) m.dispose();
    },
  };
}
