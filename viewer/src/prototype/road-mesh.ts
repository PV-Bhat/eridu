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
export const HIGHWAY_CURB_WIDTH = 0.56;
export const AVENUE_CURB_WIDTH = 0.42;
export const STREET_CURB_WIDTH = 0.36;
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
    const crossY = (z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0);
    if (crossY >= 0) {
      this.tri(x0, y, z0, u0, v0, x1, y, z1, u1, v1, x2, y, z2, u2, v2, 0, 1, 0);
      this.tri(x0, y, z0, u0, v0, x2, y, z2, u2, v2, x3, y, z3, u3, v3, 0, 1, 0);
    } else {
      this.tri(x0, y, z0, u0, v0, x2, y, z2, u2, v2, x1, y, z1, u1, v1, 0, 1, 0);
      this.tri(x0, y, z0, u0, v0, x3, y, z3, u3, v3, x2, y, z2, u2, v2, 0, 1, 0);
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
  let uAccum = 0;
  for (let k = 0; k + 1 < inner.length; k++) {
    const i0 = inner[k]!;
    const i1 = inner[k + 1]!;
    const o0 = outer[k]!;
    const o1 = outer[k + 1]!;
    const segLen = Math.hypot(i1.x - i0.x, i1.z - i0.z);
    if (segLen < 1e-4) continue;
    const u0 = uAccum * 0.25;
    uAccum += segLen;
    const u1 = uAccum * 0.25;

    buf.upQuad(
      i0.x, i0.z, u0, 0.1,
      i1.x, i1.z, u1, 0.1,
      o1.x, o1.z, u1, 0.9,
      o0.x, o0.z, u0, 0.9,
      CURB_TOP_Y,
    );

    const mx = ((o0.x - i0.x) + (o1.x - i1.x)) * 0.5;
    const mz = ((o0.z - i0.z) + (o1.z - i1.z)) * 0.5;
    const mLen = Math.hypot(mx, mz) || 1;
    const onx = mx / mLen;
    const onz = mz / mLen;

    buf.vertQuad(i0.x, i0.z, i1.x, i1.z, ROAD_SURFACE_Y - 0.02, CURB_TOP_Y, -onx, -onz, u0, u1);
    buf.vertQuad(o0.x, o0.z, o1.x, o1.z, CURB_BOTTOM_Y, CURB_TOP_Y, onx, onz, u0, u1);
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
  trim: number;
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
  for (const {a,b,dot} of pairs) {
    if (dot>0.38 || (connected.has(a) && connected.has(b))) continue;
    if (dot>-0.92 && (connected.has(a)||connected.has(b)) &&
        pairs.some(p=>!connected.has(p.a) && !connected.has(p.b) && p.dot<dot+0.001)) continue;
    connected.add(a);
    connected.add(b);
    const wide = a.hw>=1.95 || b.hw>=1.95;
    const steps = dot < -0.998 ? 1 : 7;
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
          buf.upQuad(...l,0,0,...r,1,0,...nr,1,1,...nl,0,1,RAIL_TOP_Y);
          l=nl; r=nr;
        }
      }
    }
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
  const nodeIncident: number[][] = Array.from({ length: nodes.length }, () => []);
  for (let sIdx = 0; sIdx < segments.length; sIdx++) {
    const seg = segments[sIdx]!;
    if (seg.tier === "lane") continue;
    if (seg.u >= 0 && seg.u < nodes.length) nodeIncident[seg.u]!.push(sIdx);
    if (seg.v >= 0 && seg.v < nodes.length) nodeIncident[seg.v]!.push(sIdx);
  }

  // 1. Build every paved RoadNode's exact trimmed arms, filleted junction polygon & curved raised curbs!
  for (let nIdx = 0; nIdx < nodes.length; nIdx++) {
    const node = nodes[nIdx]!;
    const incident = nodeIncident[nIdx]!;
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
        trim: 0,
      });
    }

    const deg = arms.length;
    if (deg === 0) continue;

    arms.sort((a, b) => a.theta - b.theta);

    // Case A: Degree-1 dead-end / cul-de-sac rounded sandstone cap + wrap-around curb
    if (deg === 1) {
      const a = arms[0]!;
      const trim = Math.min(0.25, a.armLen * 0.15);
      a.trim = trim;
      if (a.isU) segTrimU[a.segId] = trim;
      else segTrimV[a.segId] = trim;
      nodeRadii[nIdx] = a.hw + a.cw;

      const capSteps = 8;
      const innerPts: { x: number; z: number }[] = [];
      const outerPts: { x: number; z: number }[] = [];
      for (let k = 0; k <= capSteps; k++) {
        const ang = a.theta + Math.PI * 0.5 + (k / capSteps) * Math.PI;
        const cx = Math.cos(ang);
        const cz = Math.sin(ang);
        innerPts.push({ x: node.x + cx * a.hw, z: node.z + cz * a.hw });
        outerPts.push({ x: node.x + cx * (a.hw + a.cw), z: node.z + cz * (a.hw + a.cw) });
      }
      const pL = { x: node.x + a.ux * trim + a.lx * a.hw, z: node.z + a.uz * trim + a.lz * a.hw };
      const pR = { x: node.x + a.ux * trim + a.rx * a.hw, z: node.z + a.uz * trim + a.rz * a.hw };
      const poly = [pL, pR, ...innerPts];
      for (let m = 0; m < poly.length; m++) {
        const p0 = poly[m]!;
        const p1 = poly[(m + 1) % poly.length]!;
        junctionBuf.tri(
          node.x, ROAD_SURFACE_Y, node.z, node.x * JUNCTION_UV_SCALE, node.z * JUNCTION_UV_SCALE,
          p1.x, ROAD_SURFACE_Y, p1.z, p1.x * JUNCTION_UV_SCALE, p1.z * JUNCTION_UV_SCALE,
          p0.x, ROAD_SURFACE_Y, p0.z, p0.x * JUNCTION_UV_SCALE, p0.z * JUNCTION_UV_SCALE,
          0, 1, 0,
        );
      }
      if (a.cw > 0) pushCurbStrip(curbBuf, innerPts, outerPts);
      continue;
    }

    // Case B: Degree >= 2 arbitrary-angle filleted junction!
    const tRight = new Float32Array(deg);
    const tLeft = new Float32Array(deg);
    const wedgeCtrl: ({ x: number; z: number } | null)[] = new Array(deg).fill(null);
    const wedgeStraight = new Uint8Array(deg);

    for (let i = 0; i < deg; i++) {
      const j = (i + 1) % deg;
      const ai = arms[i]!;
      const aj = arms[j]!;
      let dTheta = aj.theta - ai.theta;
      if (dTheta <= 0) dTheta += Math.PI * 2;

      if (dTheta >= Math.PI - 0.21 || dTheta <= 0.14) {
        // Smooth tapered width transition on collinear junctions (e.g. highway 5.0 <-> street 2.5) — zero sudden step!
        const widthDiff = Math.abs(ai.hw - aj.hw);
        const taper = widthDiff > 0.15 ? Math.min(2.6, Math.max(0.85, widthDiff * 1.9)) : 0.45;
        tRight[i] = taper;
        tLeft[j] = taper;
        wedgeStraight[i] = 1;
        wedgeCtrl[i] = null;
        continue;
      }

      const sinD = Math.sin(dTheta);
      const cosD = Math.cos(dTheta);
      // Guard acute angles defensively so curb fillets NEVER explode or loop across carriageways!
      const safeSinD = Math.max(0.42, sinD);
      const tRoadI = Math.min(5.2, Math.max(0.45, (aj.hw + ai.hw * cosD) / safeSinD));
      const tRoadJ = Math.min(5.2, Math.max(0.45, (ai.hw + aj.hw * cosD) / safeSinD));
      const baseFillet = Math.min(2.25, Math.max(0.85, Math.min(ai.hw, aj.hw) * 0.90));
      const fillet = baseFillet * Math.min(1.0, sinD + 0.14);

      tRight[i] = Math.max(0.45, tRoadI + fillet);
      tLeft[j] = Math.max(0.45, tRoadJ + fillet);

      wedgeCtrl[i] =
        dTheta >= 0.45
          ? {
              x: node.x + ai.ux * tRoadI + ai.rx * ai.hw,
              z: node.z + ai.uz * tRoadI + ai.rz * ai.hw,
            }
          : null;
    }

    let maxNodeRad = 0;
    for (let i = 0; i < deg; i++) {
      const a = arms[i]!;
      const desired = Math.max(tRight[i]!, tLeft[i]!, 0.45);
      const maxAllowed = Math.min(a.armLen * 0.38, 8.2);
      a.trim = Math.min(desired, maxAllowed);
      if (a.isU) segTrimU[a.segId] = a.trim;
      else segTrimV[a.segId] = a.trim;
      maxNodeRad = Math.max(maxNodeRad, Math.hypot(a.trim, a.hw + a.cw));
    }
    nodeRadii[nIdx] = maxNodeRad;
    junctionTracks(railBuf,node.x,node.z,arms);

    const polyPts: { x: number; z: number }[] = [];

    for (let i = 0; i < deg; i++) {
      const j = (i + 1) % deg;
      const ai = arms[i]!;
      const aj = arms[j]!;

      const pLi = {
        x: node.x + ai.ux * ai.trim + ai.lx * ai.hw,
        z: node.z + ai.uz * ai.trim + ai.lz * ai.hw,
      };
      const pRi = {
        x: node.x + ai.ux * ai.trim + ai.rx * ai.hw,
        z: node.z + ai.uz * ai.trim + ai.rz * ai.hw,
      };
      const pLj = {
        x: node.x + aj.ux * aj.trim + aj.lx * aj.hw,
        z: node.z + aj.uz * aj.trim + aj.lz * aj.hw,
      };

      polyPts.push(pLi, pRi);

      let ctrl = wedgeCtrl[i];
      if (wedgeStraight[i] || !ctrl) {
        ctrl = { x: (pRi.x + pLj.x) * 0.5, z: (pRi.z + pLj.z) * 0.5 };
      } else {
        const dA = (ctrl.x - pRi.x) * (-ai.ux) + (ctrl.z - pRi.z) * (-ai.uz);
        const dB = (ctrl.x - pLj.x) * (-aj.ux) + (ctrl.z - pLj.z) * (-aj.uz);
        const distCtrl = Math.hypot(ctrl.x - node.x, ctrl.z - node.z);
        // Ensure ctrl sits strictly inside the convex outer wedge between pRi and pLj (zero inward curb inversions!)
        const cross1 = (pRi.x - node.x) * (ctrl.z - node.z) - (pRi.z - node.z) * (ctrl.x - node.x);
        const cross2 = (ctrl.x - node.x) * (pLj.z - node.z) - (ctrl.z - node.z) * (pLj.x - node.x);
        if (dA < 0.05 || dB < 0.05 || distCtrl > maxNodeRad * 1.10 || cross1 < -0.05 || cross2 < -0.05) {
          const mx = (pRi.x + pLj.x) * 0.5;
          const mz = (pRi.z + pLj.z) * 0.5;
          ctrl = {
            x: mx * 0.78 + node.x * 0.22,
            z: mz * 0.78 + node.z * 0.22,
          };
        }
      }

      const innerArc: { x: number; z: number }[] = [];
      const outerArc: { x: number; z: number }[] = [];

      for (let step = 0; step <= FILLET_STEPS; step++) {
        const tau = step / FILLET_STEPS;
        const omt = 1 - tau;
        const qx = omt * omt * pRi.x + 2 * omt * tau * ctrl.x + tau * tau * pLj.x;
        const qz = omt * omt * pRi.z + 2 * omt * tau * ctrl.z + tau * tau * pLj.z;

        let onx: number;
        let onz: number;
        if (step === 0) {
          onx = ai.rx;
          onz = ai.rz;
        } else if (step === FILLET_STEPS) {
          onx = aj.lx;
          onz = aj.lz;
        } else {
          let tx = 2 * omt * (ctrl.x - pRi.x) + 2 * tau * (pLj.x - ctrl.x);
          let tz = 2 * omt * (ctrl.z - pRi.z) + 2 * tau * (pLj.z - ctrl.z);
          const tLen = Math.hypot(tx, tz);
          if (tLen > 1e-4) {
            tx /= tLen;
            tz /= tLen;
            onx = tz;
            onz = -tx;
          } else {
            const ox = qx - node.x;
            const oz = qz - node.z;
            const oLen = Math.hypot(ox, oz) || 1;
            onx = ox / oLen;
            onz = oz / oLen;
          }
        }

        const cw = ai.cw * omt + aj.cw * tau;
        innerArc.push({ x: qx, z: qz });
        outerArc.push({ x: qx + onx * cw, z: qz + onz * cw });

        if (step > 0 && step < FILLET_STEPS) {
          polyPts.push({ x: qx, z: qz });
        }
      }

      if (ai.cw > 0 || aj.cw > 0) pushCurbStrip(curbBuf, innerArc, outerArc);
    }

    for (let m = 0; m < polyPts.length; m++) {
      const p0 = polyPts[m]!;
      const p1 = polyPts[(m + 1) % polyPts.length]!;
      const areaY = (p1.z - node.z) * (p0.x - node.x) - (p1.x - node.x) * (p0.z - node.z);
      if (Math.abs(areaY) < 1e-5) continue;
      if (areaY > 0) {
        junctionBuf.tri(
          node.x, ROAD_SURFACE_Y, node.z, node.x * JUNCTION_UV_SCALE, node.z * JUNCTION_UV_SCALE,
          p1.x, ROAD_SURFACE_Y, p1.z, p1.x * JUNCTION_UV_SCALE, p1.z * JUNCTION_UV_SCALE,
          p0.x, ROAD_SURFACE_Y, p0.z, p0.x * JUNCTION_UV_SCALE, p0.z * JUNCTION_UV_SCALE,
          0, 1, 0,
        );
      } else {
        junctionBuf.tri(
          node.x, ROAD_SURFACE_Y, node.z, node.x * JUNCTION_UV_SCALE, node.z * JUNCTION_UV_SCALE,
          p0.x, ROAD_SURFACE_Y, p0.z, p0.x * JUNCTION_UV_SCALE, p0.z * JUNCTION_UV_SCALE,
          p1.x, ROAD_SURFACE_Y, p1.z, p1.x * JUNCTION_UV_SCALE, p1.z * JUNCTION_UV_SCALE,
          0, 1, 0,
        );
      }
    }
  }

  // 2. Emit every trimmed straight road ribbon + paired left/right raised limestone curbs + rural dirt lanes!
  for (let sIdx = 0; sIdx < segments.length; sIdx++) {
    const seg = segments[sIdx]!;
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

    // Rural dirt lane: simple grounded packed-earth track running cleanly from street edge to rural lot!
    if (seg.tier === "lane") {
      const uLen = len * 0.22;
      laneBuf.upQuad(
        nu.x + lx * hw, nu.z + lz * hw, 0, 0,
        nu.x + rx * hw, nu.z + rz * hw, 0, 1,
        nv.x + rx * hw, nv.z + rz * hw, uLen, 1,
        nv.x + lx * hw, nv.z + lz * hw, uLen, 0,
        LANE_SURFACE_Y,
      );
      continue;
    }

    let tU = segTrimU[sIdx]!;
    let tV = segTrimV[sIdx]!;
    if (tU + tV > len - 0.12) {
      const scale = Math.max(0, (len - 0.12) / Math.max(1e-4, tU + tV));
      tU *= scale;
      tV *= scale;
      segTrimU[sIdx] = tU;
      segTrimV[sIdx] = tV;
    }
    const startDist = tU;
    const endDist = len - tV;
    if (endDist <= startDist + 0.08) continue;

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
      if (spanLen < 0.08) continue;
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
): UnifiedRoadMeshes {
  const geometries = buildUnifiedRoadGeometries(nodes, segments);

  const ownedFallbackMats: Material[] = [];
  let railMat = mats.roadRailMat;
  if (!railMat) {
    railMat = new MeshStandardMaterial({
      color: 0xe6bc58,
      roughness: 0.24,
      metalness: 0.76,
      emissive: 0x3b2608,
      emissiveIntensity: 0.28,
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

  const curbMesh = new Mesh(geometries.curb, mats.roadCurbMat ?? mats.roadJunctionMat ?? mats.roadLocalMat);
  curbMesh.name = "UnifiedLimestoneCurbs";
  curbMesh.receiveShadow = true;
  curbMesh.castShadow = false;
  curbMesh.frustumCulled = false;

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
