import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  Quaternion,
  Ray,
  RingGeometry,
  Vector3,
  type Material,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { GOOD_COLOR } from "../icons";
import type { AssetBundle, AssetRegistry } from "./assets/types";
import {
  ROLE_SLOTS,
  findSeatRoadPath,
  isInRiver,
  samplePolyline,
  smoothRoadPolyline,
  townLocalToWorld,
  type CityRoadGraph,
  type Point2D,
} from "./grid";
import type { ObservatoryMaterials } from "./materials";
import { buildUnifiedRoadMeshes, type UnifiedRoadMeshes } from "./road-mesh";
import {
  COMMODITY_HEX,
  type CartTrip,
  type InfoView,
  type MachineEraVisualState,
  type ObservatoryState,
  type PolicyRecord,
  type ResearchDayFrame,
} from "./types";

function commodityHexFor(good: string, fallback = 0xf59e0b): number {
  const key = good.toLowerCase();
  if (COMMODITY_HEX[key] !== undefined) return COMMODITY_HEX[key]!;
  const css = GOOD_COLOR[good];
  if (css && css.startsWith("#")) {
    const v = Number.parseInt(css.slice(1), 16);
    if (Number.isFinite(v)) return v;
  }
  return fallback;
}

const MAX_CARTS = 92;
const MAX_GIFT_RIDERS = 36;
const MAX_WALKERS = 160;
const MAX_OVERLAY_SEGS = 4800;
const MAX_OVERLAY_ARROWS = 800;
const MAX_COVERAGE = 140;
/** Strict 3D bumper-to-bumper caravan headway spacing along roads, bridges & junctions (eliminates Castle-gate conga jams!). */
const MIN_CART_HEADWAY = 6.2;

const _mat4 = new Matrix4();
const _pos = new Vector3();
const _quat = new Quaternion();
const _scale = new Vector3();
const _up = new Vector3(0, 1, 0);
const _dir = new Vector3();
const _xAxis = new Vector3(1, 0, 0);
const _col = new Color();

export type CartCargoKind =
  | "cartTimber"
  | "cartBricks"
  | "cartGrain"
  | "cartWine"
  | "cartBread"
  | "cartCloth"
  | "cartWood";

const ALL_CART_KINDS: readonly CartCargoKind[] = [
  "cartTimber",
  "cartBricks",
  "cartGrain",
  "cartWine",
  "cartBread",
  "cartCloth",
  "cartWood",
];

export function cargoKindForGood(good: string): CartCargoKind {
  const g = good.toLowerCase();
  if (g === "timber" || g === "wood" || g === "logs") return "cartTimber";
  if (g === "bricks" || g === "brick" || g === "clay" || g === "stone") return "cartBricks";
  if (g === "grain" || g === "wheat" || g === "flax") return "cartGrain";
  if (g === "wine" || g === "grapes") return "cartWine";
  if (g === "bread" || g === "food") return "cartBread";
  if (g === "cloth" || g === "linen" || g === "furniture") return "cartCloth";
  return "cartWood";
}

function normGeo(src: BufferGeometry): BufferGeometry {
  const g = src.index ? src.toNonIndexed() : src.clone();
  if (!g.getAttribute("normal")) g.computeVertexNormals();
  const count = g.getAttribute("position").count;
  if (!g.getAttribute("uv")) g.setAttribute("uv", new BufferAttribute(new Float32Array(count * 2), 2));
  for (const k of Object.keys(g.attributes)) {
    if (k !== "position" && k !== "normal" && k !== "uv") g.deleteAttribute(k);
  }
  src.dispose();
  return g;
}

function mergeParts(parts: BufferGeometry[]): BufferGeometry {
  const norm = parts.map(normGeo);
  const out = mergeGeometries(norm, false);
  for (const g of norm) g.dispose();
  if (!out) throw new Error("Failed to merge motion geometries");
  out.computeBoundingSphere();
  return out;
}

/** Crisp rectangular Civic Square + surrounding block selection outline. */
function makeRectOutlineGeometry(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  thickness: number,
): BufferGeometry {
  const w = maxX - minX;
  const d = maxZ - minZ;
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const y = 0.24;
  return mergeParts([
    new BoxGeometry(w + thickness, 0.1, thickness).translate(cx, y, minZ),
    new BoxGeometry(w + thickness, 0.1, thickness).translate(cx, y, maxZ),
    new BoxGeometry(thickness, 0.1, d + thickness).translate(minX, y, cz),
    new BoxGeometry(thickness, 0.1, d + thickness).translate(maxX, y, cz),
  ]);
}

function makeChevronGeo(): BufferGeometry {
  const g = new BufferGeometry();
  const verts = new Float32Array([
    1.15, 0.0, 0.0,
    -0.75, 0.0, -0.82,
    -0.75, 0.0, 0.82,
  ]);
  const norms = new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]);
  const uvs = new Float32Array([1, 0.5, 0, 0, 0, 1]);
  g.setAttribute("position", new BufferAttribute(verts, 3));
  g.setAttribute("normal", new BufferAttribute(norms, 3));
  g.setAttribute("uv", new BufferAttribute(uvs, 2));
  return g;
}

function polylineLength(points: readonly Point2D[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.z - points[i - 1]!.z);
  }
  return Math.max(1.0, total);
}

interface ActiveCart {
  runtimeId: number;
  daySpawned: number;
  trip: CartTrip;
  cargoKind: CartCargoKind;
  path: Point2D[];
  pathLen: number;
  /** World-units-per-second travel speed along the road polyline. */
  worldSpeed: number;
  /** Continuous progress `t ∈ [0, 1]` along the trip polyline. */
  t: number;
  /** Remaining stagger / depot turnaround delay before departing (`> 0` = queued smoothly at depot). */
  spawnDelay: number;
  /** Cumulative blocked time for clean cross-junction deadlock breaking. */
  waitSec: number;
  /** Persistent deadlock-escape timer (> 0 forces steady 0.78 speed until junction clears!). */
  escapeTimer: number;
  goodColorHex: number;
  worldX: number;
  worldY: number;
  worldZ: number;
  yaw: number;
  visible: boolean;
}

export type WalkerTierKind =
  | "walkerPeasant"
  | "walkerArtisan"
  | "walkerScholar"
  | "walkerNoble";

const ALL_WALKER_KINDS: readonly WalkerTierKind[] = [
  "walkerPeasant",
  "walkerArtisan",
  "walkerScholar",
  "walkerNoble",
];

interface ActiveGiftRider {
  runtimeId: number;
  daySpawned: number;
  trip: CartTrip;
  path: Point2D[];
  pathLen: number;
  worldSpeed: number;
  t: number;
  spawnDelay: number;
  waitSec: number;
  escapeTimer: number;
  senderColorHex: number;
  worldX: number;
  worldY: number;
  worldZ: number;
  yaw: number;
  visible: boolean;
}

function lerpAngle(cur: number, target: number, alpha: number): number {
  let diff = target - cur;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return cur + diff * Math.max(0, Math.min(1, alpha));
}

interface ActiveWalker {
  kind: WalkerTierKind;
  /** True for closed promenade loops (Castle Imperial Forum, West Forum); false for open multi-block street routes. */
  isLoop: boolean;
  path: Point2D[];
  pathLen: number;
  t: number;
  curNodeId: number;
  prevNodeId: number;
  sideSign: 1 | -1;
  speed: number;
  phase: number;
  seatColorHex: number;
  scale: number;
  worldX: number;
  worldY: number;
  worldZ: number;
  yaw: number;
  lateralBias: number;
  routeSeed: number;
  /** Natural pause duration at plazas/warehouses before strolling onward. */
  pauseTimer: number;
}

interface OverlaySegment {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  width: number;
  colorHex: number;
}

interface OverlayArrow {
  x: number;
  y: number;
  z: number;
  angle: number;
  scale: number;
  colorHex: number;
}

export interface ActiveCartSnapshot {
  id: string;
  kind: "cart" | "rider";
  runtimeId: number;
  daySpawned: number;
  good: string;
  t: number;
  fromSeat: string;
  toSeat: string;
  worldX: number;
  worldZ: number;
  waitSec: number;
}

export interface CityMotionAndOverlays {
  group: Group;
  rebuild(graph: CityRoadGraph, frame: ResearchDayFrame, state: ObservatoryState): void;
  updateOverlay(state: ObservatoryState, viewOverride?: InfoView): void;
  setOverlayVisible(visible: boolean): void;
  setAnalysisTrafficHidden(hidden: boolean): void;
  setHoveredHex(graph: CityRoadGraph | null, hexId: string | null): void;
  setLodAltitude(altitude: number): void;
  setMachineEraVisual(visual: MachineEraVisualState): void;
  animate(dtSec: number, playing: boolean, speed: number): void;
  pickCart(ray: Ray): string | null;
  getActiveCartCount(): number;
  getActiveGiftRidersCount(): number;
  getActiveWalkersCount(): number;
  getOverlayCounts(): {
    segments: number;
    arrows: number;
    signalsEdgesTotal: number;
    signalsEdgesDrawn: number;
  };
  getActiveCarts(): ActiveCartSnapshot[];
  getCompletedCartTrips(): number;
  getInstanceCount(): number;
  dispose(): void;
}

function hexFromCss(css: string | undefined, fallback: number): number {
  if (!css || !css.startsWith("#")) return fallback;
  const n = Number.parseInt(css.slice(1), 16);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Pure Round 10/11 Connected Era Road Subgraph Selector:
 *   - Guarantees ONE single connected paved road component rooted at the central river bridges & imperial highways.
 *   - Reconnects every active district back to the main spine via multi-source BFS (ZERO disconnected floating sticks!).
 *   - Iteratively prunes empty degree-1 dead-end street stubs outside civic squares & backbone corridors.
 */
export function selectEraActiveRoadSegments(
  graph: CityRoadGraph,
  frame: ResearchDayFrame,
): { segments: CityRoadGraph["roadSegments"]; maskKey: string } {
  // On macro N>40 or mature late-game metropolis (>8k buildings), reveal the full coherent road grid!
  if (frame.agentCount > 40 || frame.totalBuildings >= 8000) {
    return { segments: graph.roadSegments, maskKey: "FULL" };
  }

  const totalSegs = graph.roadSegments.length;
  const totalNodes = graph.roadNodes.length;
  const keep = new Uint8Array(totalSegs);

  // 1. Seed connected imperial backbone (bridges, Riverfront Boulevards, Castle perimeter, emergent arterial highways!)
  const backboneNodes = new Uint8Array(totalNodes);
  for (let i = 0; i < totalSegs; i++) {
    const seg = graph.roadSegments[i]!;
    if (seg.bridge !== null || seg.tier === "highway" || (seg.districtIndex <= 0 && seg.tier !== "lane")) {
      keep[i] = 1;
      backboneNodes[seg.u] = 1;
      backboneNodes[seg.v] = 1;
    }
  }

  // 2. Mark local/avenue streets within each district's active era reach + track active Civic Core nodes
  const protectedNodes = new Uint8Array(totalNodes);
  const activeSeedNodes: number[] = [];
  for (let i = 0; i < totalSegs; i++) {
    if (keep[i]) continue;
    const seg = graph.roadSegments[i]!;
    if (seg.districtIndex < 1) continue;
    const ownerNode = graph.nodes[seg.districtIndex];
    const ownerAgent = frame.agents[seg.districtIndex - 1];
    if (!ownerNode || !ownerAgent) continue;
    const nu = graph.roadNodes[seg.u]!;
    const nv = graph.roadNodes[seg.v]!;
    const midX = (nu.x + nv.x) * 0.5;
    const midZ = (nu.z + nv.z) * 0.5;
    const dist = Math.hypot(midX - ownerNode.x, midZ - ownerNode.z);
    // Progressive street expansion: Day 15 (~9 bldgs -> 26u inner civic square) -> Day 68 -> full town!
    const reach = 19.5 + Math.min(84, Math.sqrt(Math.max(1, ownerAgent.totalBuildings)) * 4.5);
    if (dist <= reach) {
      keep[i] = 1;
      if (dist <= 22) {
        protectedNodes[seg.u] = 1;
        protectedNodes[seg.v] = 1;
      }
      activeSeedNodes.push(seg.u, seg.v);
    }
  }

  // Build full graph adjacency for shortest-path backbone reconnection (ZERO disconnected floating islands!)
  const fullAdj: { to: number; segIdx: number }[][] = Array.from({ length: totalNodes }, () => []);
  for (let i = 0; i < totalSegs; i++) {
    const seg = graph.roadSegments[i]!;
    if (seg.tier === "lane") continue;
    fullAdj[seg.u]!.push({ to: seg.v, segIdx: i });
    fullAdj[seg.v]!.push({ to: seg.u, segIdx: i });
  }

  // Multi-source BFS from backbone along full graph so every active district connects cleanly to the spine!
  const distToBack = new Int32Array(totalNodes).fill(-1);
  const parentNode = new Int32Array(totalNodes).fill(-1);
  const parentSeg = new Int32Array(totalNodes).fill(-1);
  const q: number[] = [];
  for (let n = 0; n < totalNodes; n++) {
    if (backboneNodes[n]) {
      distToBack[n] = 0;
      q.push(n);
    }
  }
  let qHead = 0;
  while (qHead < q.length) {
    const cur = q[qHead++]!;
    const adj = fullAdj[cur]!;
    for (let k = 0; k < adj.length; k++) {
      const edge = adj[k]!;
      if (distToBack[edge.to] === -1) {
        distToBack[edge.to] = distToBack[cur]! + 1;
        parentNode[edge.to] = cur;
        parentSeg[edge.to] = edge.segIdx;
        q.push(edge.to);
      }
    }
  }

  // Trace every active kept node back to the main backbone so ZERO floating islands can ever exist!
  for (let s = 0; s < activeSeedNodes.length; s++) {
    let cur = activeSeedNodes[s]!;
    while (cur >= 0 && distToBack[cur]! > 0) {
      const ps = parentSeg[cur]!;
      if (ps < 0 || keep[ps]) break;
      keep[ps] = 1;
      cur = parentNode[cur]!;
    }
  }

  // 3. Iteratively prune any degree-1 dead-end street stub (NOT a bridge/highway/riverfront/civic corner)!
  const deg = new Int32Array(totalNodes);
  for (let i = 0; i < totalSegs; i++) {
    if (!keep[i]) continue;
    const seg = graph.roadSegments[i]!;
    deg[seg.u] = (deg[seg.u] ?? 0) + 1;
    deg[seg.v] = (deg[seg.v] ?? 0) + 1;
  }
  let pruned = true;
  while (pruned) {
    pruned = false;
    for (let i = 0; i < totalSegs; i++) {
      if (!keep[i]) continue;
      const seg = graph.roadSegments[i]!;
      if (seg.bridge !== null || seg.tier === "highway" || seg.districtIndex <= 0) continue;
      const uDead = deg[seg.u] === 1 && !protectedNodes[seg.u] && !backboneNodes[seg.u];
      const vDead = deg[seg.v] === 1 && !protectedNodes[seg.v] && !backboneNodes[seg.v];
      if (uDead || vDead) {
        keep[i] = 0;
        deg[seg.u] = (deg[seg.u] ?? 1) - 1;
        deg[seg.v] = (deg[seg.v] ?? 1) - 1;
        pruned = true;
      }
    }
  }

  const active: Array<CityRoadGraph["roadSegments"][number]> = [];
  let hash = 2166136261;
  for (let i = 0; i < totalSegs; i++) {
    if (!keep[i]) continue;
    active.push(graph.roadSegments[i]!);
    hash ^= i + 1;
    hash = Math.imul(hash, 16777619);
  }
  return { segments: active, maskKey: `${active.length}:${hash >>> 0}` };
}

/**
 * Round 28/29 Region/Macro Arterial Road Selector (`altitude >= 175u`):
 *   - Includes EVERY highway, EVERY bridge, EVERY imperial backbone road (`districtIndex <= 0 && tier !== "lane"` — twin riverfront boulevards + Castle Forum),
 *     AND 2-hop paved approach connectors off every bridge abutment so ZERO bridges EVER terminate in bare grass!
 *   - Iteratively prunes outer open-field degree-1 dead-end road stubs that poke into bare grass (`> 10u` from city blocks and not a bridge endpoint)
 *     while strictly keeping every bridge endpoint connected to `>= 1` non-bridge arterial!
 */
export function selectMacroRegionRoadSegments(
  segments: CityRoadGraph["roadSegments"],
  graph?: CityRoadGraph | null,
): CityRoadGraph["roadSegments"] {
  const keep = new Uint8Array(segments.length);
  const bridgeEndNodes = new Set<number>();

  for (let i = 0; i < segments.length; i++) {
    const s = segments[i]!;
    if (s.bridge !== null) {
      keep[i] = 1;
      bridgeEndNodes.add(s.u);
      bridgeEndNodes.add(s.v);
    } else if (s.tier === "highway" || (s.districtIndex <= 0 && s.tier !== "lane")) {
      keep[i] = 1;
    }
  }

  const adj = new Map<number, number[]>();
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i]!;
    if (s.tier === "lane") continue;
    let lu = adj.get(s.u);
    if (!lu) {
      lu = [];
      adj.set(s.u, lu);
    }
    lu.push(i);
    let lv = adj.get(s.v);
    if (!lv) {
      lv = [];
      adj.set(s.v, lv);
    }
    lv.push(i);
  }

  const frontier = new Set<number>(bridgeEndNodes);
  for (let hop = 0; hop < 2; hop++) {
    const nextFrontier = new Set<number>();
    for (const nodeId of frontier) {
      for (const si of adj.get(nodeId) ?? []) {
        const s = segments[si]!;
        if (s.tier === "lane") continue;
        if (hop === 0 || s.tier === "highway" || s.tier === "avenue" || s.districtIndex <= 0) {
          keep[si] = 1;
          nextFrontier.add(s.u === nodeId ? s.v : s.u);
        }
      }
    }
    frontier.clear();
    for (const n of nextFrontier) frontier.add(n);
  }

  // Round 29 (Opus P2 #5): Iteratively prune open-field degree-1 dead-end road stubs poking into bare grass!
  if (graph && graph.roadNodes.length > 0) {
    const deg = new Map<number, number>();
    const nonBridgeDeg = new Map<number, number>();
    for (let i = 0; i < segments.length; i++) {
      if (!keep[i]) continue;
      const s = segments[i]!;
      deg.set(s.u, (deg.get(s.u) ?? 0) + 1);
      deg.set(s.v, (deg.get(s.v) ?? 0) + 1);
      if (s.bridge === null) {
        nonBridgeDeg.set(s.u, (nonBridgeDeg.get(s.u) ?? 0) + 1);
        nonBridgeDeg.set(s.v, (nonBridgeDeg.get(s.v) ?? 0) + 1);
      }
    }

    const distToNearestBlock = (nodeId: number): number => {
      const rn = graph.roadNodes[nodeId];
      if (!rn || graph.cityBlocks.length === 0) return Infinity;
      let best = Infinity;
      for (let b = 0; b < graph.cityBlocks.length; b++) {
        const blk = graph.cityBlocks[b]!;
        const dx = Math.max(0, Math.abs(rn.x - blk.x) - blk.width * 0.5);
        const dz = Math.max(0, Math.abs(rn.z - blk.z) - blk.depth * 0.5);
        const d = Math.hypot(dx, dz);
        if (d < best) best = d;
      }
      return best;
    };

    let changed = true;
    while (changed) {
      changed = false;
      for (let i = 0; i < segments.length; i++) {
        if (!keep[i]) continue;
        const s = segments[i]!;
        if (s.bridge !== null) continue;
        const du = deg.get(s.u) ?? 0;
        const dv = deg.get(s.v) ?? 0;
        if (du !== 1 && dv !== 1) continue;
        const tip = du === 1 ? s.u : s.v;
        const other = du === 1 ? s.v : s.u;
        // Never disconnect a bridge endpoint from its last non-bridge arterial connector!
        if (bridgeEndNodes.has(tip)) continue;
        if (bridgeEndNodes.has(other) && (nonBridgeDeg.get(other) ?? 0) <= 1) continue;
        const blockDist = distToNearestBlock(tip);
        // Prune ALL non-highway dead-end stubs outside tight block curb adjacency (`> 5u`) AND any highway stub extending into bare open grass (`> 10u`)!
        const shouldPrune = s.tier !== "highway" ? blockDist > 5.0 || s.districtIndex > 0 : blockDist > 10.0;
        if (shouldPrune) {
          keep[i] = 0;
          deg.set(s.u, Math.max(0, du - 1));
          deg.set(s.v, Math.max(0, dv - 1));
          nonBridgeDeg.set(s.u, Math.max(0, (nonBridgeDeg.get(s.u) ?? 1) - 1));
          nonBridgeDeg.set(s.v, Math.max(0, (nonBridgeDeg.get(s.v) ?? 1) - 1));
          changed = true;
        }
      }
    }
  }

  return segments.filter((_, i) => keep[i] === 1);
}

export function createCityMotion(
  mats: ObservatoryMaterials,
  assets?: AssetRegistry,
): CityMotionAndOverlays {
  const group = new Group();
  group.name = "ObservatoryMotionAndOverlaysR9";

  // ---------------------------------------------------------------- 1. Unified Continuous Road & Filleted Junction Meshes
  const roadGroup = new Group();
  roadGroup.name = "UnifiedRoadMeshesGroup";
  group.add(roadGroup);
  let unifiedRoads: UnifiedRoadMeshes | null = null;

  // ---------------------------------------------------------------- 2. 7 Commodity-Specific Horse-Drawn Cargo Cart Pools + Horseback Gift Couriers + 4 Tiered Living Walkers!
  const assetsAny = assets as
    | (AssetRegistry &
        Partial<Record<CartCargoKind, AssetBundle>> &
        Partial<Record<WalkerTierKind, AssetBundle>> & {
          walkerHorseRider?: AssetBundle;
        })
    | undefined;
  const fallbackChassisGeo = assets?.cartWood
    ? null
    : mergeParts([
        new BoxGeometry(1.35, 0.28, 2.1).translate(0, 0.56, 0),
        new CylinderGeometry(0.48, 0.48, 0.16, 10).rotateZ(Math.PI / 2).translate(-0.76, 0.48, 0),
        new CylinderGeometry(0.48, 0.48, 0.16, 10).rotateZ(Math.PI / 2).translate(0.76, 0.48, 0),
      ]);
  const fallbackCargoGeo = assets?.cartWood
    ? null
    : new BoxGeometry(0.95, 0.68, 1.4).translate(0, 1.06, 0);

  interface CartPoolPair {
    body: InstancedMesh;
    roof: InstancedMesh | null;
    isDedicatedCommodity: boolean;
  }

  const cartPools = new Map<CartCargoKind, CartPoolPair>();
  for (const kind of ALL_CART_KINDS) {
    const dedicated = Boolean(assetsAny?.[kind]);
    const bundle = assetsAny?.[kind] ?? assets?.cartWood;
    const bodyGeo = bundle?.body ?? fallbackChassisGeo!;
    const roofGeo = bundle ? bundle.roof ?? null : fallbackCargoGeo!;
    const body = new InstancedMesh(bodyGeo, bundle ? mats.assetBodyMat : mats.timberMat, MAX_CARTS);
    body.instanceMatrix.setUsage(DynamicDrawUsage);
    // P0-7: NEVER cast baked directional shadow-map shadows from moving vehicles (prevents frozen ghost shadows on empty stone!)
    body.castShadow = false;
    body.receiveShadow = true;
    body.count = 0;
    body.frustumCulled = false;
    group.add(body);

    let roof: InstancedMesh | null = null;
    if (roofGeo) {
      roof = new InstancedMesh(roofGeo, bundle ? mats.assetRoofMat : mats.agentMeepleMat, MAX_CARTS);
      roof.instanceMatrix.setUsage(DynamicDrawUsage);
      roof.castShadow = false;
      roof.receiveShadow = true;
      roof.count = 0;
      roof.frustumCulled = false;
      group.add(roof);
    }
    cartPools.set(kind, { body, roof, isDedicatedCommodity: dedicated && kind !== "cartWood" });
  }

  // Horseback Gift Courier Pool (`walkerHorseRider` — fast mounted peer-to-peer gift riders tinted per sender!)
  const riderBundle = assetsAny?.walkerHorseRider ?? assets?.agentMeeple;
  let giftRiderPool: { body: InstancedMesh; roof: InstancedMesh | null; isDedicated: boolean } | null = null;
  if (riderBundle) {
    const rBody = new InstancedMesh(riderBundle.body, mats.assetBodyMat, MAX_GIFT_RIDERS);
    rBody.instanceMatrix.setUsage(DynamicDrawUsage);
    rBody.castShadow = false;
    rBody.receiveShadow = true;
    rBody.count = 0;
    rBody.frustumCulled = false;
    group.add(rBody);
    let rRoof: InstancedMesh | null = null;
    if (riderBundle.roof) {
      rRoof = new InstancedMesh(riderBundle.roof, mats.assetRoofMat, MAX_GIFT_RIDERS);
      rRoof.instanceMatrix.setUsage(DynamicDrawUsage);
      rRoof.castShadow = false;
      rRoof.receiveShadow = true;
      rRoof.count = 0;
      rRoof.frustumCulled = false;
      group.add(rRoof);
    }
    giftRiderPool = { body: rBody, roof: rRoof, isDedicated: Boolean(assetsAny?.walkerHorseRider) };
  }

  // 1 Single Instanced Soft Contact-Shadow Blob Pool tracking cleanly beneath EVERY visible cart, rider & walker (0 frozen ghost shadows!)
  const MAX_CONTACT_SHADOWS = MAX_CARTS + MAX_GIFT_RIDERS + MAX_WALKERS;
  const contactShadowGeo = new CylinderGeometry(0.5, 0.5, 0.01, 12);
  const contactShadowMat = new MeshBasicMaterial({
    color: 0x1a1c1e,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });
  const contactShadowMesh = new InstancedMesh(contactShadowGeo, contactShadowMat, MAX_CONTACT_SHADOWS);
  contactShadowMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  contactShadowMesh.count = 0;
  contactShadowMesh.frustumCulled = false;
  contactShadowMesh.renderOrder = 3;
  group.add(contactShadowMesh);

  // 4 Tiered Living Pedestrian Pools (Peasant, Artisan, Scholar, Noble — strictly culled at `altitude >= 145u` for 60 FPS!)
  const walkerPools = new Map<WalkerTierKind, { body: InstancedMesh; roof: InstancedMesh | null }>();
  const PER_TIER_WALKER_CAP = 72;
  for (const kind of ALL_WALKER_KINDS) {
    const bundle = assetsAny?.[kind] ?? assets?.agentMeeple;
    if (!bundle) continue;
    const wBody = new InstancedMesh(bundle.body, mats.assetBodyMat, PER_TIER_WALKER_CAP);
    wBody.instanceMatrix.setUsage(DynamicDrawUsage);
    wBody.castShadow = false;
    wBody.receiveShadow = true;
    wBody.count = 0;
    wBody.frustumCulled = false;
    group.add(wBody);
    let wRoof: InstancedMesh | null = null;
    if (bundle.roof) {
      wRoof = new InstancedMesh(bundle.roof, mats.assetRoofMat, PER_TIER_WALKER_CAP);
      wRoof.instanceMatrix.setUsage(DynamicDrawUsage);
      wRoof.castShadow = false;
      wRoof.receiveShadow = true;
      wRoof.count = 0;
      wRoof.frustumCulled = false;
      group.add(wRoof);
    }
    walkerPools.set(kind, { body: wBody, roof: wRoof });
  }

  // ---------------------------------------------------------------- 3. Crisp Non-Blooming Vector Overlays
  const vectorLineMat = new MeshBasicMaterial({
    color: 0xffffff,
    toneMapped: false,
    side: DoubleSide,
  });
  const segGeo = new BoxGeometry(1.0, 0.05, 1.0);
  const segMesh = new InstancedMesh(segGeo, vectorLineMat, MAX_OVERLAY_SEGS);
  segMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  segMesh.count = 0;
  segMesh.frustumCulled = false;
  segMesh.renderOrder = 10;
  group.add(segMesh);

  const arrowGeo = makeChevronGeo();
  const arrowMesh = new InstancedMesh(arrowGeo, vectorLineMat, MAX_OVERLAY_ARROWS);
  arrowMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  arrowMesh.count = 0;
  arrowMesh.frustumCulled = false;
  arrowMesh.renderOrder = 11;
  group.add(arrowMesh);

  const coverageGeo = new BoxGeometry(36.0, 0.04, 30.0);
  coverageGeo.translate(0, 0.02, 0);
  const coverageMesh = new InstancedMesh(coverageGeo, mats.signalCoverageMat, MAX_COVERAGE);
  coverageMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  coverageMesh.count = 0;
  coverageMesh.frustumCulled = false;
  coverageMesh.renderOrder = 6;
  group.add(coverageMesh);

  const brokenGeo = new CylinderGeometry(0.0, 1.8, 4.2, 4).translate(0, 6.2, 0);
  const brokenMesh = new InstancedMesh(brokenGeo, mats.signalBrokenMat, MAX_COVERAGE);
  brokenMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  brokenMesh.count = 0;
  brokenMesh.frustumCulled = false;
  brokenMesh.renderOrder = 12;
  group.add(brokenMesh);

  // 1. Hollow High-Contrast Target Halo (`TO` / Destination marker!)
  const MAX_ZONE_RINGS = 180;
  const ringGeo = new RingGeometry(3.8, 4.95, 28);
  ringGeo.rotateX(-Math.PI / 2);
  const zoneRingMat = new MeshBasicMaterial({
    color: 0xffffff,
    toneMapped: false,
    side: DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const zoneRingMesh = new InstancedMesh(ringGeo, zoneRingMat, MAX_ZONE_RINGS);
  zoneRingMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  zoneRingMesh.count = 0;
  zoneRingMesh.frustumCulled = false;
  zoneRingMesh.renderOrder = 13;
  group.add(zoneRingMesh);

  // 2. Solid Glowing Filled Disc (`FROM` / Source Emitter marker — visually unmistakable vs hollow TO ring!)
  const MAX_SOURCE_DISCS = 160;
  const sourceDiscGeo = new CircleGeometry(2.55, 24);
  sourceDiscGeo.rotateX(-Math.PI / 2);
  const sourceDiscMat = new MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    toneMapped: false,
    side: DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const sourceDiscMesh = new InstancedMesh(sourceDiscGeo, sourceDiscMat, MAX_SOURCE_DISCS);
  sourceDiscMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  sourceDiscMesh.count = 0;
  sourceDiscMesh.frustumCulled = false;
  sourceDiscMesh.renderOrder = 12;
  group.add(sourceDiscMesh);

  // 3. Solid Vertical Emitter Pins (`FROM` / Source pins!)
  const MAX_BEACON_PINS = 160;
  const beaconPinGeo = new CylinderGeometry(0.36, 0.64, 1.0, 10);
  beaconPinGeo.translate(0, 0.5, 0);
  const matAny = mats as ObservatoryMaterials & { agentGlowMat?: Material };
  const beaconPinMat = matAny.agentGlowMat ?? vectorLineMat;
  const beaconPinMesh = new InstancedMesh(beaconPinGeo, beaconPinMat, MAX_BEACON_PINS);
  beaconPinMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  beaconPinMesh.count = 0;
  beaconPinMesh.frustumCulled = false;
  beaconPinMesh.renderOrder = 13;
  group.add(beaconPinMesh);

  // 4. Crisp Faceted Diamond Spire (`Self-Signal HQ Beacon` — distinct silhouette from cross-agent FROM/TO!)
  const MAX_SELF_DIAMONDS = 140;
  const selfDiamondGeo = new OctahedronGeometry(1.15, 0);
  const selfDiamondMesh = new InstancedMesh(selfDiamondGeo, beaconPinMat, MAX_SELF_DIAMONDS);
  selfDiamondMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  selfDiamondMesh.count = 0;
  selfDiamondMesh.frustumCulled = false;
  selfDiamondMesh.renderOrder = 14;
  group.add(selfDiamondMesh);

  // Soft Glowing Architectural Plinth Selection Frame tucked strictly INSIDE the Guild Civic Plaza (ZERO sidewalk overlap!)
  const rectOutlineGeo = makeRectOutlineGeometry(-9.8, 9.8, -7.8, 7.8, 0.38);
  const selectedHexMat = new MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.74,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  });
  const hoveredHexMat = new MeshBasicMaterial({
    color: 0xf8fafc,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  });
  const selectedHexOutline = new Mesh(rectOutlineGeo, selectedHexMat);
  const hoveredHexOutline = new Mesh(rectOutlineGeo, hoveredHexMat);
  selectedHexOutline.visible = false;
  hoveredHexOutline.visible = false;
  selectedHexOutline.renderOrder = 14;
  hoveredHexOutline.renderOrder = 14;
  group.add(selectedHexOutline, hoveredHexOutline);

  const cartRingMesh = new Mesh(new RingGeometry(1.75, 2.4, 24).rotateX(-Math.PI / 2), mats.circuitActionMat);
  cartRingMesh.visible = false;
  cartRingMesh.renderOrder = 15;
  group.add(cartRingMesh);

  // Round 31/32/34/35 (Opus P1-2): Score-Multiplier-Driven Act II Arterial Trade-Flow Conduits & Illuminated Convoy Lanterns!
  const MAX_CONDUIT_SEGS = 360;
  const MAX_CONDUIT_PULSES = 420;
  const convoyLanternGeo = new OctahedronGeometry(0.42, 0);
  const convoyLanternMat = new MeshBasicMaterial({
    color: 0xffd66b,
    transparent: true,
    opacity: 0.88,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const convoyLanternMesh = new InstancedMesh(convoyLanternGeo, convoyLanternMat, MAX_CARTS);
  convoyLanternMesh.name = "Act2ConvoyLanterns";
  convoyLanternMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  convoyLanternMesh.castShadow = false;
  convoyLanternMesh.receiveShadow = false;
  convoyLanternMesh.frustumCulled = false;
  convoyLanternMesh.visible = false;
  convoyLanternMesh.count = 0;
  convoyLanternMesh.renderOrder = 13;
  group.add(convoyLanternMesh);

  const conduitRibbonGeo = new PlaneGeometry(1.0, 1.0);
  conduitRibbonGeo.rotateX(-Math.PI / 2);
  const conduitRibbonMat = new MeshBasicMaterial({
    color: 0x00f5be,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  });
  const conduitRibbonMesh = new InstancedMesh(conduitRibbonGeo, conduitRibbonMat, MAX_CONDUIT_SEGS);
  conduitRibbonMesh.name = "Act2ArterialConduitRibbons";
  conduitRibbonMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  conduitRibbonMesh.castShadow = false;
  conduitRibbonMesh.receiveShadow = false;
  conduitRibbonMesh.frustumCulled = false;
  conduitRibbonMesh.visible = false;
  conduitRibbonMesh.count = 0;
  conduitRibbonMesh.renderOrder = 11;
  group.add(conduitRibbonMesh);

  const conduitPulseGeo = new BoxGeometry(1.0, 0.12, 1.0);
  const conduitPulseMat = new MeshBasicMaterial({
    color: 0x10b981,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    toneMapped: false,
  });
  const conduitPulseMesh = new InstancedMesh(conduitPulseGeo, conduitPulseMat, MAX_CONDUIT_PULSES);
  conduitPulseMesh.name = "Act2ArterialConduitPulses";
  conduitPulseMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  conduitPulseMesh.castShadow = false;
  conduitPulseMesh.receiveShadow = false;
  conduitPulseMesh.frustumCulled = false;
  conduitPulseMesh.visible = false;
  conduitPulseMesh.count = 0;
  conduitPulseMesh.renderOrder = 12;
  group.add(conduitPulseMesh);

  interface ConduitSegData {
    ux: number;
    uz: number;
    vx: number;
    vz: number;
    len: number;
    angle: number;
    y: number;
  }
  const conduitSegs: ConduitSegData[] = [];
  let machineEraVisual: MachineEraVisualState = { active: false, progress: 0, regime: "none", gainRatio: 1, scoreMultiplier: 1 };
  let conduitView: InfoView = "city";
  let conduitClock = 0;

  // Cached persistent state
  let cachedGraph: CityRoadGraph | null = null;
  let cachedFrame: ResearchDayFrame | null = null;
  let lastSourceId: string | null = null;
  let lastAgentCount = -1;
  let lastDay = -999;
  let nextRuntimeId = 1;
  let completedTripsCount = 0;
  let lastRoadMaskKey = "";
  let macroRoads: UnifiedRoadMeshes | null = null;
  let activeCarts: ActiveCart[] = [];
  let activeGiftRiders: ActiveGiftRider[] = [];
  let activeWalkers: ActiveWalker[] = [];
  let selectedCartId: string | null = null;
  let simClock = 0;
  let currentAltitude = 140;
  let lastWalkerMaskKey = "";
  let analysisHideTraffic = false;
  const _cartBobQuat = new Quaternion();
  const _cartXAxis = new Vector3(1, 0, 0);
  const _cartZAxis = new Vector3(0, 0, 1);
  const _white = new Color(0xffffff);

  function roadElevationAt(x: number, z: number): number {
    if (!cachedGraph) return 0.11;
    for (const b of cachedGraph.bridges) {
      const dx = x - b.x;
      const dz = z - b.z;
      // Match exact `bridgeArch` world scale (`sz = max(0.95, (span + 2.2)/14)`, `sy = 0.92`, local deck z in [-5.95, +5.95] at y=1.35, ramps ±5.95 -> ±7.0)!
      const sz = Math.max(0.95, (b.span + 2.2) / 14.0);
      const deckHalf = 5.95 * sz;
      const rampEnd = 7.0 * sz;
      if (dx * dx + dz * dz > (rampEnd + 0.5) * (rampEnd + 0.5)) continue;
      const cos = Math.cos(-b.angle);
      const sin = Math.sin(-b.angle);
      const along = Math.abs(dx * cos - dz * sin);
      const across = Math.abs(dx * sin + dz * cos);
      if (along <= rampEnd && across <= 3.8) {
        const deckTopY = 1.35 * 0.92; // 1.242 exact bridgeArch deck top!
        if (along <= deckHalf) return deckTopY;
        const rampFrac = Math.max(0, 1 - (along - deckHalf) / Math.max(0.4, rampEnd - deckHalf));
        return Math.max(0.11, 0.0368 + rampFrac * (deckTopY - 0.0368));
      }
    }
    return 0.11;
  }

  function buildRoadNetwork(graph: CityRoadGraph, frame: ResearchDayFrame) {
    const { segments, maskKey } = selectEraActiveRoadSegments(graph, frame);
    if (unifiedRoads && maskKey === lastRoadMaskKey) return;
    lastRoadMaskKey = maskKey;

    if (unifiedRoads) {
      roadGroup.remove(
        unifiedRoads.highwayMesh,
        unifiedRoads.localMesh,
        unifiedRoads.laneMesh,
        unifiedRoads.junctionMesh,
        unifiedRoads.curbMesh,
      );
      unifiedRoads.dispose();
      unifiedRoads = null;
    }
    if (macroRoads) {
      roadGroup.remove(macroRoads.highwayMesh, macroRoads.localMesh, macroRoads.junctionMesh);
      macroRoads.dispose();
      macroRoads = null;
    }

    unifiedRoads = buildUnifiedRoadMeshes(graph.roadNodes, segments, {
      roadHighwayMat: mats.roadHighwayMat,
      roadLocalMat: mats.roadLocalMat,
      roadJunctionMat: mats.roadJunctionMat,
      roadCurbMat: mats.roadCurbMat,
      roadDirtMat: mats.roadDirtMat,
    });
    // Round 28/29 Region/Macro connected arterial + bridge + riverfront boulevard mesh (ZERO bridges terminating in bare grass, ZERO open-field dead-end stubs!)
    const macroSegments = selectMacroRegionRoadSegments(segments, graph);
    macroRoads = buildUnifiedRoadMeshes(graph.roadNodes, macroSegments, {
      roadHighwayMat: mats.roadHighwayMat,
      roadLocalMat: mats.roadLocalMat,
      roadJunctionMat: mats.roadJunctionMat,
      roadCurbMat: mats.roadCurbMat,
      roadDirtMat: mats.roadDirtMat,
    });

    roadGroup.add(
      unifiedRoads.highwayMesh,
      unifiedRoads.localMesh,
      unifiedRoads.laneMesh,
      unifiedRoads.junctionMesh,
      unifiedRoads.curbMesh,
      macroRoads.highwayMesh,
      macroRoads.localMesh,
      macroRoads.junctionMesh,
    );
    const isRegion = currentAltitude >= 175;
    unifiedRoads.highwayMesh.visible = !isRegion;
    unifiedRoads.laneMesh.visible = !isRegion;
    unifiedRoads.curbMesh.visible = !isRegion;
    unifiedRoads.localMesh.visible = !isRegion;
    unifiedRoads.junctionMesh.visible = !isRegion;
    macroRoads.highwayMesh.visible = isRegion;
    macroRoads.localMesh.visible = isRegion;
    macroRoads.junctionMesh.visible = isRegion;

    // Cache main arterial highway + riverfront boulevard + bridge segments for Act II Luminous Trade-Flow Conduits
    conduitSegs.length = 0;
    for (let i = 0; i < macroSegments.length && conduitSegs.length < MAX_CONDUIT_SEGS; i++) {
      const s = macroSegments[i]!;
      const nu = graph.roadNodes[s.u];
      const nv = graph.roadNodes[s.v];
      if (!nu || !nv) continue;
      const dx = nv.x - nu.x;
      const dz = nv.z - nu.z;
      const len = Math.hypot(dx, dz);
      if (len < 1.0) continue;
      const mx = (nu.x + nv.x) * 0.5;
      const mz = (nu.z + nv.z) * 0.5;
      const baseY = s.bridge !== null ? Math.max(1.26, roadElevationAt(mx, mz)) : roadElevationAt(mx, mz);
      conduitSegs.push({
        ux: nu.x,
        uz: nu.z,
        vx: nv.x,
        vz: nv.z,
        len,
        angle: Math.atan2(dx, dz),
        y: baseY + 0.14,
      });
    }
    syncMachineConduits(true);
  }

  function machineConduitParams() {
    const p = Math.max(0, Math.min(1, machineEraVisual.progress));
    const mult = Math.max(
      1,
      Number.isFinite(machineEraVisual.scoreMultiplier) ? (machineEraVisual.scoreMultiplier as number) : 1 + p * 36,
    );
    const multT = Math.max(0, Math.min(1, Math.log10(Math.max(1, mult)) / 2.2));
    const gainBoost = Math.max(0, Math.min(0.45, ((machineEraVisual.gainRatio ?? 1) - 0.85) * 0.32));
    const isStalled =
      machineEraVisual.regime === "stalled" ||
      machineEraVisual.regime === "reversal" ||
      machineEraVisual.regime === "incomplete" ||
      machineEraVisual.regime === "undefined";
    const isDecelerating = machineEraVisual.regime === "decelerating";
    return { p, mult, multT, gainBoost, isStalled, isDecelerating };
  }

  // Round 36 (Opus P3): Track each run's actual observed Day 100 visible freight cart count for honest Act II ratios!
  const observedD100CartsByRun = new Map<string, number>();

  function computeTargetFreightCap(frame: ResearchDayFrame): number {
    const fallbackBase = frame.totalBuildings < 120 ? 14 : frame.totalBuildings < 1000 ? 24 : 38;
    if (!machineEraVisual.active) return Math.min(MAX_CARTS, fallbackBase);
    const d100Base = observedD100CartsByRun.get(frame.sourceId) ?? fallbackBase;
    const { mult, isStalled, isDecelerating } = machineConduitParams();
    if (isStalled) {
      // Opus P1-2: Stalled Act II collapses active convoys to <= 25% of observed D100 baseline (`5–6` slow dim amber carts on Neon D163, <= 8 max!)
      return Math.max(4, Math.min(8, Math.round(d100Base * 0.22)));
    }
    if (isDecelerating) {
      // Opus P2-1: Decelerating has its own moderate steady convoy volume (~78% of observed D100 baseline)
      return Math.max(12, Math.min(MAX_CARTS - 4, Math.round(d100Base * 0.78)));
    }
    // Thriving (`linear` / `accelerating`): steep non-saturated scaling so 18.1× (D250 ~50) vs 37.7× (D400 ~78–83) separates by >= +45%!
    const surgeFactor = Math.min(
      1.20,
      Math.pow(Math.max(0, mult - 1) / 36, 1.85) * 1.06 + Math.min(0.10, Math.max(0, mult - 1) * 0.02),
    );
    return Math.min(MAX_CARTS - 4, Math.round(d100Base * (1.0 + surgeFactor)));
  }

  function syncMachineConduits(rebuildRibbons: boolean) {
    const show = machineEraVisual.active && conduitView === "city" && conduitSegs.length > 0;
    conduitRibbonMesh.visible = show;
    conduitPulseMesh.visible = show;
    if (!show) {
      convoyLanternMesh.visible = false;
      return;
    }

    const { p, mult, multT, gainBoost, isStalled, isDecelerating } = machineConduitParams();
    const isLateStage = !isStalled && !isDecelerating && (p > 0.65 || mult >= 28);
    // Round 37 (Opus P2-2 + Sol Visual Note): Sleek, narrow center-lane dark-emerald filament + refined jewel beads (NormalBlending — ZERO pale mint-white road blowout!)
    const ribbonW = isStalled
      ? 0.42
      : isDecelerating
        ? 0.48
        : isLateStage
          ? 0.50 + 0.08 * multT
          : 0.48 + 0.06 * multT;
    const wave = Math.sin(conduitClock * (isStalled ? 1.1 : isDecelerating ? 1.8 : isLateStage ? 3.4 : 2.4));
    // Distinct 4-state sleek filament coding: dim amber (stalled), warm copper (decelerating), emerald trace (D250), deep dark-emerald night filament (D400)!
    conduitRibbonMat.color.setHex(
      isStalled ? 0xb45309 : isDecelerating ? 0xc26d2d : isLateStage ? 0x047857 : 0x059669,
    );
    conduitRibbonMat.opacity =
      (isStalled
        ? 0.26
        : isDecelerating
          ? 0.36
          : isLateStage
            ? 0.34 + 0.04 * multT
            : 0.30 + 0.08 * multT) +
      wave * (isStalled ? 0.015 : 0.025);
    // Refined jewel-like freight beads (`NormalBlending`, warm gold / deep jewel-emerald — NEVER pale mint-white!)
    conduitPulseMat.color.setHex(
      isStalled ? 0xd97706 : isDecelerating ? 0xe59244 : isLateStage ? 0x10b981 : 0xf59e0b,
    );
    conduitPulseMat.opacity = isStalled
      ? 0.54
      : isDecelerating
        ? 0.70
        : isLateStage
          ? 0.78
          : 0.74;
    convoyLanternMat.color.setHex(
      isStalled ? 0xd97706 : isDecelerating ? 0xe89c54 : isLateStage ? 0xffcf5c : 0xffd066,
    );
    convoyLanternMat.opacity = isStalled ? 0.46 : isDecelerating ? 0.72 : isLateStage ? 0.94 : 0.80;

    if (rebuildRibbons) {
      const n = Math.min(MAX_CONDUIT_SEGS, conduitSegs.length);
      for (let i = 0; i < n; i++) {
        const s = conduitSegs[i]!;
        _pos.set((s.ux + s.vx) * 0.5, s.y, (s.uz + s.vz) * 0.5);
        _quat.setFromAxisAngle(_up, s.angle);
        _scale.set(ribbonW, 1, s.len + 0.25);
        _mat4.compose(_pos, _quat, _scale);
        conduitRibbonMesh.setMatrixAt(i, _mat4);
      }
      conduitRibbonMesh.count = n;
      conduitRibbonMesh.instanceMatrix.needsUpdate = true;
    }

    const pulseSpeed = isStalled
      ? 0.16
      : isDecelerating
        ? 0.32
        : isLateStage
          ? 0.72 + 1.05 * multT + 0.35 * gainBoost
          : 0.40 + 0.55 * multT + 0.20 * gainBoost;
    const pulseLen = isStalled ? 0.95 : isDecelerating ? 1.05 : isLateStage ? 1.18 : 1.10;
    const pulseW = isStalled ? 0.30 : isDecelerating ? 0.34 : isLateStage ? 0.38 : 0.35;
    // Dramatic pulse density escalation: stalled ~0.24x -> decelerating ~0.55x -> D250 ~1.00x -> D400 double-density ~2.15x!
    const densityMult = isStalled
      ? 0.24
      : isDecelerating
        ? 0.55
        : isLateStage
          ? 1.75 + 0.65 * multT
          : 0.72 + 0.48 * multT;
    const pulseCount = Math.min(
      MAX_CONDUIT_PULSES,
      Math.max(10, Math.round(conduitSegs.length * densityMult)),
    );
    for (let i = 0; i < pulseCount; i++) {
      const s = conduitSegs[i % conduitSegs.length]!;
      const lanePass = Math.floor(i / Math.max(1, conduitSegs.length));
      const phase =
        (((i * 0.61803398875 + lanePass * 0.37 + conduitClock * pulseSpeed * (22 / Math.max(8, s.len))) % 1) + 1) % 1;
      const px = s.ux + (s.vx - s.ux) * phase;
      const pz = s.uz + (s.vz - s.uz) * phase;
      _pos.set(px, s.y + 0.13, pz);
      _quat.setFromAxisAngle(_up, s.angle);
      _scale.set(pulseW, 1.0, Math.min(pulseLen, s.len * 0.68));
      _mat4.compose(_pos, _quat, _scale);
      conduitPulseMesh.setMatrixAt(i, _mat4);
    }
    conduitPulseMesh.count = pulseCount;
    conduitPulseMesh.instanceMatrix.needsUpdate = true;
  }

  let lastAppliedFreightCap = -1;
  let lastAppliedRegime = "none";

  function setMachineEraVisual(visual: MachineEraVisualState) {
    const wasActive = machineEraVisual.active;
    machineEraVisual = { ...visual };
    syncMachineConduits(true);
    if (cachedGraph && cachedFrame) {
      const nextCap = computeTargetFreightCap(cachedFrame);
      if (
        wasActive !== visual.active ||
        visual.regime !== lastAppliedRegime ||
        Math.abs(nextCap - lastAppliedFreightCap) >= 3
      ) {
        lastAppliedRegime = visual.regime ?? "none";
        syncCartsForFrame(cachedGraph, cachedFrame, true);
      } else {
        syncCartMeshes();
      }
    }
  }

  /**
   * Persistent Throttled Freight Cart & Horseback Gift Courier Spawner:
   *   - Consolidates & caps heavy freight wagons (`Day 9 <= 14`, `Mid <= 24`, `Day 68-100 <= 38`) so Castle Gate & Royal Bridge stay calm & flowing!
   *   - Routes peer-to-peer gift / inter-agent transfers (`fromSeat/toSeat` both agents) onto sleek `walkerHorseRider` couriers tinted per sender!
   *   - Guarantees load-time `>= MIN_CART_HEADWAY` spacing + 100% persistent in-flight completion across adjacent day ticks!
   */
  function syncCartsForFrame(graph: CityRoadGraph, frame: ResearchDayFrame, forceRescale = false) {
    const sameRun = lastSourceId === frame.sourceId && lastAgentCount === frame.agentCount;
    const isAdjacentAdvance = !forceRescale && sameRun && frame.day === lastDay + 1;

    lastSourceId = frame.sourceId;
    lastAgentCount = frame.agentCount;
    lastDay = frame.day;

    const agentColorBySeat = new Map<string, number>();
    for (let i = 0; i < frame.agents.length; i++) {
      const a = frame.agents[i]!;
      agentColorBySeat.set(a.seat, a.colorHex);
    }

    // Separate peer-to-peer gift/trade courier dispatches from Castle/Harbor freight wagons!
    const peerGiftTrips: CartTrip[] = [];
    const freightTrips: CartTrip[] = [];
    for (let i = 0; i < frame.carts.length; i++) {
      const trip = frame.carts[i]!;
      const isPeer =
        trip.fromSeat !== "castle" &&
        trip.fromSeat !== "harbor" &&
        trip.toSeat !== "castle" &&
        trip.toSeat !== "harbor" &&
        trip.fromSeat !== trip.toSeat;
      if (isPeer) peerGiftTrips.push(trip);
      else freightTrips.push(trip);
    }

    // Dynamic era-aware freight cap: Act I (`14..38`), Act II scaled by real `scoreMultiplier` (`~22` stalled, `~55` D250, `~64-68` D400)!
    const targetFreightCap = computeTargetFreightCap(frame);
    lastAppliedFreightCap = targetFreightCap;
    const targetRiderCap =
      frame.totalBuildings < 120 ? 10 : frame.totalBuildings < 1000 ? 18 : Math.min(MAX_GIFT_RIDERS, 28);

    // Consolidate redundant same-route freight trips via round-robin across routes so all active districts & goods stay represented!
    const selectBalancedTrips = (trips: readonly CartTrip[], cap: number, allowAct2Cycle = false): CartTrip[] => {
      if (trips.length === 0) return [];
      const byRoute = new Map<string, CartTrip[]>();
      for (const t of trips) {
        const rk = `${t.fromSeat}->${t.toSeat}`;
        let arr = byRoute.get(rk);
        if (!arr) { arr = []; byRoute.set(rk, arr); }
        arr.push(t);
      }
      const routeLists = [...byRoute.values()];
      const out: CartTrip[] = [];
      let round = 0;
      while (out.length < cap) {
        let added = false;
        for (let r = 0; r < routeLists.length && out.length < cap; r++) {
          const list = routeLists[r]!;
          const item = list[round];
          if (item) {
            out.push(item);
            added = true;
          } else if (allowAct2Cycle && list.length > 0) {
            const base = list[round % list.length]!;
            out.push({ ...base, id: `${base.id}-surge-${out.length}` });
            added = true;
          }
        }
        if (!added) break;
        round++;
      }
      return out;
    };

    const chosenFreight = selectBalancedTrips(freightTrips, targetFreightCap, machineEraVisual.active);
    const chosenRiders = selectBalancedTrips(peerGiftTrips, targetRiderCap, false);

    // Route real inter-agent signal couriers onto horseback riders when no peer gift carts fired today (100% real observer facts!)
    if (chosenRiders.length === 0 && frame.signalEdges.length > 0) {
      const edgeLimit = Math.min(targetRiderCap, frame.signalEdges.length);
      for (let s = 0; s < edgeLimit; s++) {
        const edge = frame.signalEdges[s]!;
        if (edge.fromSeat === edge.toSeat) continue;
        chosenRiders.push({
          id: `signal-rider-${frame.day}-${s}`,
          fromSeat: edge.fromSeat,
          toSeat: edge.toSeat,
          toKind: "agent",
          good: "signal",
          qty: edge.signals.length,
          by: "policy",
          label: `${edge.fromSeat} → ${edge.toSeat} (${edge.signals[0] ?? "signal"})`,
        });
      }
    }

    const isClearOfExistingVehicles = (x: number, z: number, minDist: number): boolean => {
      const dSqMin = minDist * minDist;
      for (let i = 0; i < activeCarts.length; i++) {
        const o = activeCarts[i]!;
        if (!o.visible) continue;
        const dx = o.worldX - x;
        const dz = o.worldZ - z;
        if (dx * dx + dz * dz < dSqMin) return false;
      }
      for (let i = 0; i < activeGiftRiders.length; i++) {
        const o = activeGiftRiders[i]!;
        if (!o.visible) continue;
        const dx = o.worldX - x;
        const dz = o.worldZ - z;
        if (dx * dx + dz * dz < dSqMin * 0.64) return false;
      }
      return true;
    };

    const makeCart = (trip: CartTrip, idx: number, initialT: number, spawnDelay: number): ActiveCart | null => {
      // Dedicated outer right-hand lane (`0.78..0.88`, clamped inside every street tier in grid.ts -> ZERO curb overhang!)
      const lane = 0.78 + (idx % 2) * 0.10;
      const path = findSeatRoadPath(graph, trip.fromSeat, trip.toSeat, lane);
      if (path.length < 2) return null;
      const pathLen = polylineLength(path);
      let useT = initialT;
      let delay = spawnDelay;
      if (delay <= 0) {
        let clear = false;
        const maxTries = machineEraVisual.active ? 20 : 10;
        const initMinDist = machineEraVisual.active ? MIN_CART_HEADWAY * 0.80 : MIN_CART_HEADWAY * 0.96;
        for (let tries = 0; tries < maxTries; tries++) {
          const cand = samplePolyline(path, useT);
          if (isClearOfExistingVehicles(cand.x, cand.z, initMinDist)) {
            clear = true;
            break;
          }
          useT = ((useT + 0.0618) % 0.88) + 0.04;
        }
        if (!clear) {
          useT = 0.0;
          delay = 0.6 + (idx % 6) * 0.45;
        }
      }
      const sample = samplePolyline(path, useT);
      return {
        runtimeId: nextRuntimeId++,
        daySpawned: frame.day,
        trip,
        cargoKind: cargoKindForGood(trip.good),
        path,
        pathLen,
        worldSpeed: 9.8 + (idx % 5) * 1.15,
        t: useT,
        spawnDelay: delay,
        waitSec: 0,
        escapeTimer: 0,
        goodColorHex: commodityHexFor(trip.good, 0xf59e0b),
        worldX: sample.x,
        worldY: roadElevationAt(sample.x, sample.z),
        worldZ: sample.z,
        yaw: sample.yaw,
        visible: delay <= 0,
      };
    };

    const makeGiftRider = (trip: CartTrip, idx: number, initialT: number, spawnDelay: number): ActiveGiftRider | null => {
      // Dedicated inner fast courier lane (`0.36..0.44`) with initial clearance check against ALL vehicles!
      const lane = 0.36 + (idx % 2) * 0.08;
      const path = findSeatRoadPath(graph, trip.fromSeat, trip.toSeat, lane);
      if (path.length < 2) return null;
      const pathLen = polylineLength(path);
      let useT = initialT;
      let delay = spawnDelay;
      if (delay <= 0) {
        let clear = false;
        for (let tries = 0; tries < 10; tries++) {
          const cand = samplePolyline(path, useT);
          if (isClearOfExistingVehicles(cand.x, cand.z, 4.4)) {
            clear = true;
            break;
          }
          useT = ((useT + 0.095) % 0.88) + 0.04;
        }
        if (!clear) {
          useT = 0.0;
          delay = 0.5 + (idx % 5) * 0.4;
        }
      }
      const sample = samplePolyline(path, useT);
      return {
        runtimeId: nextRuntimeId++,
        daySpawned: frame.day,
        trip,
        path,
        pathLen,
        worldSpeed: 13.8 + (idx % 4) * 1.25,
        t: useT,
        spawnDelay: delay,
        waitSec: 0,
        escapeTimer: 0,
        senderColorHex: agentColorBySeat.get(trip.fromSeat) ?? hexFromCss(GOOD_COLOR[trip.good], 0x0ea5e9),
        worldX: sample.x,
        worldY: roadElevationAt(sample.x, sample.z),
        worldZ: sample.z,
        yaw: sample.yaw,
        visible: delay <= 0,
      };
    };

    if (isAdjacentAdvance) {
      // 1. Preserve every in-flight freight cart & gift rider (`t < 1.0`) smoothly across the day boundary!
      activeCarts = activeCarts.filter((c) => c.t < 1.0);
      activeGiftRiders = activeGiftRiders.filter((r) => r.t < 1.0);

      // 2. Stagger-spawn today's new freight trips cleanly up to targetFreightCap!
      const slotsLeft = Math.max(0, targetFreightCap - activeCarts.length);
      const toSpawn = Math.min(slotsLeft, chosenFreight.length);
      const daySpreadSec = 4.6;
      for (let i = 0; i < toSpawn; i++) {
        const trip = chosenFreight[i]!;
        const delay = (i / Math.max(1, toSpawn)) * daySpreadSec + 0.2;
        const c = makeCart(trip, i, 0.0, delay);
        if (c) activeCarts.push(c);
      }

      const riderSlots = Math.max(0, targetRiderCap - activeGiftRiders.length);
      const rSpawn = Math.min(riderSlots, chosenRiders.length);
      for (let i = 0; i < rSpawn; i++) {
        const trip = chosenRiders[i]!;
        const delay = (i / Math.max(1, rSpawn)) * 3.8 + 0.15;
        const r = makeGiftRider(trip, i, 0.0, delay);
        if (r) activeGiftRiders.push(r);
      }
    } else {
      // Non-adjacent jump, scrub, or initial load: reset & distribute cleanly with strict headway spacing!
      activeCarts = [];
      activeGiftRiders = [];
      completedTripsCount = 0;
      for (let i = 0; i < chosenFreight.length; i++) {
        const trip = chosenFreight[i]!;
        const seedT = ((i * 0.61803398875 + frame.day * 0.13) % 0.86) + 0.05;
        const c = makeCart(trip, i, seedT, 0);
        if (c) activeCarts.push(c);
      }
      for (let i = 0; i < chosenRiders.length; i++) {
        const trip = chosenRiders[i]!;
        const seedT = ((i * 0.754877666 + frame.day * 0.19) % 0.86) + 0.05;
        const r = makeGiftRider(trip, i, seedT, 0);
        if (r) activeGiftRiders.push(r);
      }
    }

    syncCartMeshes();
    syncGiftRiderMeshes();
    syncContactShadows();
    // Record real observed Day 100 visible freight cart baseline per run for honest Act II ratios!
    if (!machineEraVisual.active && frame.day >= frame.totalDays) {
      let visFreight = 0;
      for (let i = 0; i < activeCarts.length; i++) if (activeCarts[i]!.visible) visFreight++;
      if (visFreight >= 8) {
        observedD100CartsByRun.set(frame.sourceId, visFreight);
      }
    }
  }

  // Connected active sidewalk adjacency map built from `selectEraActiveRoadSegments` for TRUE multi-block walker pathfinding!
  let walkerAdj = new Map<number, Array<{ to: number; width: number; isBridge: boolean; len: number; districtIndex: number }>>();
  let walkerActiveNodes: number[] = [];

  function buildWalkerSidewalkGraph(graph: CityRoadGraph, segments: CityRoadGraph["roadSegments"]) {
    walkerAdj = new Map();
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i]!;
      if (seg.tier === "lane") continue;
      if (seg.length < 3.0) continue;
      const isBridge = seg.bridge !== null;
      const w = seg.width;
      let lu = walkerAdj.get(seg.u);
      if (!lu) { lu = []; walkerAdj.set(seg.u, lu); }
      lu.push({ to: seg.v, width: w, isBridge, len: seg.length, districtIndex: seg.districtIndex });
      let lv = walkerAdj.get(seg.v);
      if (!lv) { lv = []; walkerAdj.set(seg.v, lv); }
      lv.push({ to: seg.u, width: w, isBridge, len: seg.length, districtIndex: seg.districtIndex });
    }
    walkerActiveNodes = [...walkerAdj.keys()];
  }

  /**
   * Build a smooth multi-block connected sidewalk route (`hops` consecutive road turns!) starting from `startPt`
   * (if chaining onward -> ZERO `3.1u` sideways junction jump!), staying strictly on outer raised sidewalks
   * (`hw + 0.55`, or `2.45` across bridges) and making an explicit crosswalk U-turn at dead-ends!
   */
  function buildSidewalkWalkRoute(
    graph: CityRoadGraph,
    startNodeId: number,
    prevNodeId: number,
    hops: number,
    sideSign: 1 | -1,
    seed: number,
    startPt?: Point2D,
  ): { path: Point2D[]; pathLen: number; endNodeId: number; prevEndNodeId: number; endSideSign: 1 | -1 } | null {
    const nodeChain: number[] = [startNodeId];
    const edgeWidths: number[] = [];
    const edgeBridges: boolean[] = [];
    let cur = startNodeId;
    let prev = prevNodeId;
    let curSide: 1 | -1 = sideSign;
    let rng = seed * 1664525 + 1013904223;

    for (let step = 0; step < hops; step++) {
      const neighbors = walkerAdj.get(cur);
      if (!neighbors || neighbors.length === 0) break;
      const onward = neighbors.filter((e) => e.to !== prev);
      const isDeadEnd = onward.length === 0;
      const pool = isDeadEnd ? neighbors : onward;
      if (isDeadEnd && step === 0) {
        // Explicit crosswalk U-turn onto opposite sidewalk when hitting a dead-end (ZERO mid-street teleport!)
        curSide = curSide === 1 ? -1 : 1;
      }
      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      const pick = pool[rng % pool.length]!;
      nodeChain.push(pick.to);
      edgeWidths.push(pick.width);
      edgeBridges.push(pick.isBridge);
      prev = cur;
      cur = pick.to;
    }

    if (nodeChain.length < 2) return null;

    const rawPts: Point2D[] = [];
    if (startPt) rawPts.push({ x: startPt.x, z: startPt.z });

    for (let i = 0; i < nodeChain.length - 1; i++) {
      const na = graph.roadNodes[nodeChain[i]!]!;
      const nb = graph.roadNodes[nodeChain[i + 1]!]!;
      const dx = nb.x - na.x;
      const dz = nb.z - na.z;
      const len = Math.hypot(dx, dz) || 1;
      const nx = -dz / len;
      const nz = dx / len;
      // Keep walkers cleanly INSET inside paved raised sidewalks (`edgeWidths[i] * 0.5 + 0.34`, NEVER dangling off grass edges!)
      const off = (edgeBridges[i] ? 2.25 : edgeWidths[i]! * 0.5 + 0.34) * curSide;
      // Keep sidewalk corner trims tight so walkers hug raised curbs instead of cutting diagonally across bridgehead roadways!
      const trimA = i === 0 ? 0.9 : Math.min(1.15, len * 0.16);
      const trimB = i === nodeChain.length - 2 ? 0.9 : Math.min(1.15, len * 0.16);
      const ax = na.x + (dx / len) * trimA + nx * off;
      const az = na.z + (dz / len) * trimA + nz * off;
      const bx = nb.x - (dx / len) * trimB + nx * off;
      const bz = nb.z - (dz / len) * trimB + nz * off;
      if (rawPts.length === 0 || Math.hypot(ax - rawPts[rawPts.length - 1]!.x, az - rawPts[rawPts.length - 1]!.z) > 0.35) {
        rawPts.push({ x: ax, z: az });
      }
      rawPts.push({ x: bx, z: bz });
    }

    const curved = smoothRoadPolyline(rawPts, 0.95, 3);
    if (curved.length < 2) return null;
    return {
      path: curved,
      pathLen: polylineLength(curved),
      endNodeId: cur,
      prevEndNodeId: prev,
      endSideSign: curSide,
    };
  }

  /** Build a smoothly CLOSED rounded rectangular promenade loop (`last === first` -> ZERO seam jump at `t=1 -> 0`!). */
  function makeRoundedRectLoop(minX: number, maxX: number, minZ: number, maxZ: number, ccw = true): Point2D[] {
    const midX = (minX + maxX) * 0.5;
    const corners: Point2D[] = ccw
      ? [
          { x: midX, z: minZ },
          { x: maxX, z: minZ },
          { x: maxX, z: maxZ },
          { x: minX, z: maxZ },
          { x: minX, z: minZ },
          { x: midX, z: minZ },
        ]
      : [
          { x: midX, z: minZ },
          { x: minX, z: minZ },
          { x: minX, z: maxZ },
          { x: maxX, z: maxZ },
          { x: maxX, z: minZ },
          { x: midX, z: minZ },
        ];
    const smooth = smoothRoadPolyline(corners, 1.8, 3);
    // Guarantee exact closed loop (`last === first`)
    if (smooth.length >= 2) {
      const first = smooth[0]!;
      const last = smooth[smooth.length - 1]!;
      if (Math.hypot(last.x - first.x, last.z - first.z) > 0.05) {
        smooth.push({ x: first.x, z: first.z });
      }
    }
    return smooth;
  }

  /**
   * Spawn 56–156 Role-Matched Living Citizens walking TRUE multi-block connected sidewalk routes (ZERO tight circular fountain-orbit loops!).
   */
  function syncWalkersForFrame(graph: CityRoadGraph, frame: ResearchDayFrame) {
    const walkerEraBucket =
      frame.totalBuildings < 120 ? 0 : frame.totalBuildings < 1000 ? 1 : frame.totalBuildings < 6000 ? 2 : 3;
    const key = `${frame.sourceId}:${frame.agentCount}:${walkerEraBucket}:${lastRoadMaskKey}`;
    if (key === lastWalkerMaskKey && activeWalkers.length > 0) return;
    lastWalkerMaskKey = key;

    activeWalkers = [];
    if (walkerPools.size === 0) return;

    const isLargeCity = frame.agentCount > 40;
    const targetCount = isLargeCity
      ? 60
      : walkerEraBucket === 0
        ? 56
        : walkerEraBucket === 1
          ? 104
          : walkerEraBucket === 2
            ? 136
            : Math.min(MAX_WALKERS, 156);

    const { segments } = selectEraActiveRoadSegments(graph, frame);
    buildWalkerSidewalkGraph(graph, segments);
    const castleNode = graph.nodes[0]!;

    // 1. Seed Wide Imperial Colonnade Stroll ONLY (removed tight `r=3.26u` circular fountain orbits that looked robotic!)
    const forumLoops: ReadonlyArray<{ pts: Point2D[]; kind: WalkerTierKind; count: number }> = [
      // Wide North Imperial Monument Colonnade Promenade (`18u × 8u` stately avenue stroll, >= 1.0u clear of corner cypresses!)
      { pts: makeRoundedRectLoop(castleNode.x - 9.2, castleNode.x + 8.5, castleNode.z - 17.8, castleNode.z - 10.0, true), kind: "walkerScholar", count: 3 },
      { pts: makeRoundedRectLoop(castleNode.x - 8.8, castleNode.x + 8.1, castleNode.z - 17.4, castleNode.z - 10.3, false), kind: "walkerNoble", count: 2 },
    ];

    let fSerial = 0;
    for (const fl of forumLoops) {
      if (fl.count <= 0 || fl.pts.length < 2) continue;
      const pLen = polylineLength(fl.pts);
      for (let k = 0; k < fl.count; k++) {
        const initT = (k / fl.count + fSerial * 0.13) % 1.0;
        const sample = samplePolyline(fl.pts, initT);
        const agent = frame.agents[fSerial % Math.max(1, frame.agents.length)];
        activeWalkers.push({
          kind: fl.kind,
          isLoop: true,
          path: fl.pts,
          pathLen: pLen,
          t: initT,
          curNodeId: -1,
          prevNodeId: -1,
          sideSign: 1,
          speed: 1.38 + (fSerial % 4) * 0.18,
          phase: fSerial * 1.37,
          seatColorHex: agent?.colorHex ?? 0xb65c42,
          scale: 1.02,
          worldX: sample.x,
          worldY: roadElevationAt(sample.x, sample.z) + 0.05,
          worldZ: sample.z,
          yaw: sample.yaw,
          lateralBias: 0,
          routeSeed: fSerial + 1,
          pauseTimer: 0,
        });
        fSerial++;
      }
    }

    // 2. Seed Multi-Block Connected Sidewalk Walkers across active streets, Guild Halls, Warehouses, Markets & Bridges!
    if (walkerActiveNodes.length === 0) {
      syncWalkerMeshes();
      syncContactShadows();
      return;
    }

    const pickDistrictKind = (districtIndex: number, serial: number): WalkerTierKind => {
      const agent = districtIndex >= 1 ? frame.agents[districtIndex - 1] : undefined;
      if (!agent) return ALL_WALKER_KINDS[serial % 4]!;
      const r = (serial * 37 + districtIndex * 13) % 100;
      const hasHighCivic = agent.totalBuildings >= 250 || agent.roles["great house"].count > 0;
      const hasHighPolicy = agent.policyCount >= 2 || agent.roles["guild hall"].count >= 2;
      const workshopRatio =
        (agent.roles.bakery.count +
          agent.roles.weavery.count +
          agent.roles.kiln.count +
          agent.roles.joinery.count +
          agent.roles.winery.count) /
        Math.max(1, agent.totalBuildings);

      if (hasHighCivic && r < 24) return "walkerNoble";
      if (hasHighPolicy && r < 48) return "walkerScholar";
      if (workshopRatio > 0.16 && r < 76) return "walkerArtisan";
      if (r < 34) return "walkerPeasant";
      if (r < 64) return "walkerArtisan";
      if (r < 84) return "walkerScholar";
      return "walkerNoble";
    };

    const remaining = targetCount - activeWalkers.length;
    for (let i = 0; i < remaining; i++) {
      const nIdx = Math.floor(((i * 0.61803398875) % 1.0) * walkerActiveNodes.length);
      const startNodeId = walkerActiveNodes[nIdx]!;
      const sideSign: 1 | -1 = i % 2 === 0 ? 1 : -1;
      const hops = 5 + (i % 4);
      const route = buildSidewalkWalkRoute(graph, startNodeId, -1, hops, sideSign, i * 131 + 17);
      if (!route) continue;

      const initT = ((i * 0.381966) % 0.88) + 0.04;
      const sample = samplePolyline(route.path, initT);
      const rn = graph.roadNodes[startNodeId]!;
      const distToCastle = Math.hypot(rn.x - castleNode.x, rn.z - castleNode.z);
      const agent =
        rn.districtIndex >= 1
          ? frame.agents[rn.districtIndex - 1]
          : frame.agents[i % Math.max(1, frame.agents.length)];
      const kind =
        distToCastle < 36 && i % 3 === 0
          ? i % 2 === 0
            ? "walkerNoble"
            : "walkerScholar"
          : pickDistrictKind(rn.districtIndex, i);

      activeWalkers.push({
        kind,
        isLoop: false,
        path: route.path,
        pathLen: route.pathLen,
        t: initT,
        curNodeId: route.endNodeId,
        prevNodeId: route.prevEndNodeId,
        sideSign: route.endSideSign,
        speed: 1.55 + (i % 5) * 0.22,
        phase: i * 1.19,
        seatColorHex: agent?.colorHex ?? 0xb65c42,
        scale: 0.98 + (i % 3) * 0.06,
        worldX: sample.x,
        worldY: roadElevationAt(sample.x, sample.z) + 0.05,
        worldZ: sample.z,
        yaw: sample.yaw,
        lateralBias: 0,
        routeSeed: i * 97 + 31,
        pauseTimer: 0,
      });
    }

    syncWalkerMeshes();
    syncContactShadows();
  }

  // Pre-allocated reusable spatial buckets (ZERO per-frame Map/Array GC churn!)
  const _wBuckets = new Map<number, number[]>();
  const _cartBuckets = new Map<number, number[]>();
  const _riderBuckets = new Map<number, number[]>();

  function clearBuckets(map: Map<number, number[]>) {
    for (const arr of map.values()) arr.length = 0;
  }

  /** Advance all living walkers cleanly along continuous multi-block sidewalk routes with natural 1.5-3s plaza pauses! */
  function stepWalkers(dt: number) {
    if (analysisHideTraffic || currentAltitude >= 118 || activeWalkers.length === 0 || !cachedGraph) return;

    const wCell = 2.0;
    clearBuckets(_wBuckets);
    const wKey = (gx: number, gz: number) => ((gx + 32768) << 16) | ((gz + 32768) & 0xffff);
    for (let i = 0; i < activeWalkers.length; i++) {
      const w = activeWalkers[i]!;
      const k = wKey(Math.floor(w.worldX / wCell), Math.floor(w.worldZ / wCell));
      let list = _wBuckets.get(k);
      if (!list) { list = []; _wBuckets.set(k, list); }
      list.push(i);
    }

    const yawSmooth = 1 - Math.exp(-9.5 * dt);
    for (let i = 0; i < activeWalkers.length; i++) {
      const w = activeWalkers[i]!;
      if (w.pauseTimer > 0) {
        w.pauseTimer = Math.max(0, w.pauseTimer - dt);
        continue;
      }
      w.t += (w.speed * dt) / w.pathLen;

      if (w.t >= 1.0) {
        if (w.isLoop) {
          w.t = w.t % 1.0;
        } else {
          // Natural 1.5-3.0s pause at plazas/warehouses before strolling seamlessly onto a new multi-block sidewalk route!
          w.routeSeed = (w.routeSeed * 1664525 + 1013904223) >>> 0;
          w.pauseTimer = 1.5 + ((w.routeSeed >>> 8) % 15) * 0.1;
          const nextRoute = buildSidewalkWalkRoute(
            cachedGraph,
            w.curNodeId,
            w.prevNodeId,
            6,
            w.sideSign,
            w.routeSeed,
            { x: w.worldX, z: w.worldZ },
          );
          if (nextRoute) {
            w.path = nextRoute.path;
            w.pathLen = nextRoute.pathLen;
            w.curNodeId = nextRoute.endNodeId;
            w.prevNodeId = nextRoute.prevEndNodeId;
            w.sideSign = nextRoute.endSideSign;
            w.t = 0.0;
          } else {
            w.t = 0.0;
          }
        }
      }

      const sample = samplePolyline(w.path, Math.min(1, w.t));
      w.yaw = lerpAngle(w.yaw, sample.yaw, yawSmooth);

      // Gentle personal-space lateral nudge (strictly clamped to keep feet ON paved sidewalks!)
      let targetLat = 0;
      const gx = Math.floor(sample.x / wCell);
      const gz = Math.floor(sample.z / wCell);
      const rX = Math.cos(w.yaw);
      const rZ = -Math.sin(w.yaw);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const list = _wBuckets.get(wKey(gx + dx, gz + dz));
          if (!list) continue;
          for (let k = 0; k < list.length; k++) {
            const j = list[k]!;
            if (j === i) continue;
            const o = activeWalkers[j]!;
            const ox = o.worldX - sample.x;
            const oz = o.worldZ - sample.z;
            const dSq = ox * ox + oz * oz;
            if (dSq < 1.44 && dSq > 1e-4) {
              const sideDot = ox * rX + oz * rZ;
              targetLat += sideDot >= 0 ? -0.16 : 0.16;
            }
          }
        }
      }
      const maxLat = 0.16;
      targetLat = Math.max(-maxLat, Math.min(maxLat, targetLat));
      w.lateralBias += (targetLat - w.lateralBias) * Math.min(1, dt * 6.0);

      w.worldX = sample.x + rX * w.lateralBias;
      w.worldZ = sample.z + rZ * w.lateralBias;
      w.worldY = roadElevationAt(w.worldX, w.worldZ) + 0.05;
    }

    syncWalkerMeshes();
  }

  /** Sync the single instanced soft contact-shadow pool beneath ALL visible carts, riders & walkers (ZERO ghost baked shadows!). */
  function syncContactShadows() {
    if (analysisHideTraffic || currentAltitude >= 275) {
      contactShadowMesh.visible = false;
      return;
    }
    contactShadowMesh.visible = true;
    let idx = 0;
    for (let i = 0; i < activeCarts.length && idx < MAX_CONTACT_SHADOWS; i++) {
      const c = activeCarts[i]!;
      if (!c.visible) continue;
      _pos.set(c.worldX, roadElevationAt(c.worldX, c.worldZ) + 0.025, c.worldZ);
      _quat.setFromAxisAngle(_up, c.yaw);
      _scale.set(1.55, 1, 2.95);
      _mat4.compose(_pos, _quat, _scale);
      contactShadowMesh.setMatrixAt(idx++, _mat4);
    }
    for (let i = 0; i < activeGiftRiders.length && idx < MAX_CONTACT_SHADOWS; i++) {
      const r = activeGiftRiders[i]!;
      if (!r.visible) continue;
      _pos.set(r.worldX, roadElevationAt(r.worldX, r.worldZ) + 0.025, r.worldZ);
      _quat.setFromAxisAngle(_up, r.yaw);
      _scale.set(0.95, 1, 2.05);
      _mat4.compose(_pos, _quat, _scale);
      contactShadowMesh.setMatrixAt(idx++, _mat4);
    }
    if (currentAltitude < 118) {
      for (let i = 0; i < activeWalkers.length && idx < MAX_CONTACT_SHADOWS; i++) {
        const w = activeWalkers[i]!;
        _pos.set(w.worldX, w.worldY - 0.015, w.worldZ);
        _quat.identity();
        _scale.set(0.65, 1, 0.65);
        _mat4.compose(_pos, _quat, _scale);
        contactShadowMesh.setMatrixAt(idx++, _mat4);
      }
    }
    contactShadowMesh.count = idx;
    contactShadowMesh.instanceMatrix.needsUpdate = true;
  }

  const _poolCounts = new Map<CartCargoKind, number>();
  const _cartPoolColorInited = new Set<CartCargoKind>();

  function syncCartMeshes() {
    let foundSelected = false;
    const closeBob = currentAltitude < 90;

    // Zero-alloc count reset across all 7 commodity pools
    for (const kind of ALL_CART_KINDS) _poolCounts.set(kind, 0);
    const showLanterns =
      machineEraVisual.active &&
      conduitView === "city" &&
      !analysisHideTraffic &&
      currentAltitude < 175;
    let lanternIdx = 0;

    for (let i = 0; i < activeCarts.length; i++) {
      const c = activeCarts[i]!;
      if (!c.visible) continue;
      const pool = cartPools.get(c.cargoKind)!;
      const idx = _poolCounts.get(c.cargoKind)!;
      if (idx >= MAX_CARTS) continue;

      const baseY = roadElevationAt(c.worldX, c.worldZ);
      const bobY = closeBob ? Math.abs(Math.sin(simClock * 9.5 + c.runtimeId * 1.7)) * 0.045 : 0;
      const y = baseY + bobY;
      c.worldY = y;

      const isSel = selectedCartId === c.trip.id;
      // P0-6: `0.94×` scale keeps heavy freight wagons (`1.41u` wide) strictly INSIDE `3.4u` local streets with zero curb overhang!
      const sc = isSel ? 1.28 : 0.94;
      _pos.set(c.worldX, y, c.worldZ);
      _quat.setFromAxisAngle(_up, c.yaw);
      if (closeBob) {
        _cartBobQuat.setFromAxisAngle(_cartXAxis, Math.sin(simClock * 9.5 + c.runtimeId * 1.7) * 0.02);
        _quat.multiply(_cartBobQuat);
      }
      _scale.set(sc, sc, sc);
      _mat4.compose(_pos, _quat, _scale);

      pool.body.setMatrixAt(idx, _mat4);
      if (!pool.isDedicatedCommodity) {
        pool.body.setColorAt(idx, _white);
        if (pool.roof) {
          pool.roof.setMatrixAt(idx, _mat4);
          _col.setHex(c.goodColorHex);
          pool.roof.setColorAt(idx, _col);
        }
      } else if (pool.roof) {
        pool.roof.setMatrixAt(idx, _mat4);
      }
      _poolCounts.set(c.cargoKind, idx + 1);

      if (showLanterns && lanternIdx < MAX_CARTS) {
        const lPulse = 0.88 + 0.16 * Math.sin(simClock * 6.0 + c.runtimeId * 1.3);
        _pos.set(c.worldX, y + 1.52, c.worldZ);
        _quat.identity();
        _scale.set(lPulse, lPulse, lPulse);
        _mat4.compose(_pos, _quat, _scale);
        convoyLanternMesh.setMatrixAt(lanternIdx++, _mat4);
      }

      if (isSel) {
        cartRingMesh.position.set(c.worldX, y + 0.14, c.worldZ);
        cartRingMesh.visible = true;
        foundSelected = true;
      }
    }

    convoyLanternMesh.visible = showLanterns && lanternIdx > 0;
    convoyLanternMesh.count = lanternIdx;
    if (lanternIdx > 0) convoyLanternMesh.instanceMatrix.needsUpdate = true;

    if (!foundSelected) cartRingMesh.visible = false;

    for (const kind of ALL_CART_KINDS) {
      const pool = cartPools.get(kind)!;
      const cnt = _poolCounts.get(kind)!;
      pool.body.count = cnt;
      pool.body.instanceMatrix.needsUpdate = true;
      if (pool.isDedicatedCommodity) {
        if (!_cartPoolColorInited.has(kind)) {
          for (let j = 0; j < MAX_CARTS; j++) {
            pool.body.setColorAt(j, _white);
            if (pool.roof) pool.roof.setColorAt(j, _white);
          }
          if (pool.body.instanceColor) pool.body.instanceColor.needsUpdate = true;
          if (pool.roof?.instanceColor) pool.roof.instanceColor.needsUpdate = true;
          _cartPoolColorInited.add(kind);
        }
      } else {
        if (pool.body.instanceColor) pool.body.instanceColor.needsUpdate = true;
        if (pool.roof?.instanceColor) pool.roof.instanceColor.needsUpdate = true;
      }
      if (pool.roof) {
        pool.roof.count = cnt;
        pool.roof.instanceMatrix.needsUpdate = true;
      }
    }
  }

  function syncGiftRiderMeshes() {
    if (!giftRiderPool) return;
    const closeBob = currentAltitude < 135;
    let cnt = 0;
    for (let i = 0; i < activeGiftRiders.length && cnt < MAX_GIFT_RIDERS; i++) {
      const r = activeGiftRiders[i]!;
      if (!r.visible) continue;
      const baseY = roadElevationAt(r.worldX, r.worldZ);
      const canterPhase = simClock * 11.5 + r.runtimeId * 1.9;
      const bobY = closeBob ? Math.abs(Math.sin(canterPhase)) * 0.08 : 0;
      r.worldY = baseY + bobY;

      const isSel = selectedCartId === r.trip.id;
      const sc = giftRiderPool.isDedicated ? (isSel ? 1.38 : 1.08) : 0.88;
      _pos.set(r.worldX, r.worldY, r.worldZ);
      _quat.setFromAxisAngle(_up, r.yaw);
      if (closeBob) {
        _cartBobQuat.setFromAxisAngle(_cartXAxis, Math.sin(canterPhase) * 0.045);
        _quat.multiply(_cartBobQuat);
      }
      _scale.set(sc, sc, sc);
      _mat4.compose(_pos, _quat, _scale);

      giftRiderPool.body.setMatrixAt(cnt, _mat4);
      giftRiderPool.body.setColorAt(cnt, _white);
      if (giftRiderPool.roof) {
        giftRiderPool.roof.setMatrixAt(cnt, _mat4);
        _col.setHex(r.senderColorHex);
        giftRiderPool.roof.setColorAt(cnt, _col);
      }
      cnt++;
      if (isSel) {
        cartRingMesh.position.set(r.worldX, r.worldY + 0.14, r.worldZ);
        cartRingMesh.visible = true;
      }
    }
    giftRiderPool.body.count = cnt;
    giftRiderPool.body.instanceMatrix.needsUpdate = true;
    if (giftRiderPool.body.instanceColor) giftRiderPool.body.instanceColor.needsUpdate = true;
    if (giftRiderPool.roof) {
      giftRiderPool.roof.count = cnt;
      giftRiderPool.roof.instanceMatrix.needsUpdate = true;
      if (giftRiderPool.roof.instanceColor) giftRiderPool.roof.instanceColor.needsUpdate = true;
    }
  }

  function syncWalkerMeshes() {
    if (walkerPools.size === 0) return;
    if (currentAltitude >= 118) return;

    const counts = new Map<WalkerTierKind, number>();
    for (const kind of ALL_WALKER_KINDS) counts.set(kind, 0);

    for (let i = 0; i < activeWalkers.length; i++) {
      const w = activeWalkers[i]!;
      const pool = walkerPools.get(w.kind);
      if (!pool) continue;
      const idx = counts.get(w.kind)!;
      if (idx >= PER_TIER_WALKER_CAP) continue;

      const stridePhase = simClock * 7.8 + w.phase;
      const bobY = Math.abs(Math.sin(stridePhase)) * 0.055;
      const rollZ = Math.sin(stridePhase) * 0.042;

      _pos.set(w.worldX, w.worldY + bobY, w.worldZ);
      _quat.setFromAxisAngle(_up, w.yaw);
      _cartBobQuat.setFromAxisAngle(_cartZAxis, rollZ);
      _quat.multiply(_cartBobQuat);
      _scale.set(w.scale, w.scale, w.scale);
      _mat4.compose(_pos, _quat, _scale);

      pool.body.setMatrixAt(idx, _mat4);
      pool.body.setColorAt(idx, _white);
      if (pool.roof) {
        pool.roof.setMatrixAt(idx, _mat4);
        _col.setHex(w.seatColorHex);
        pool.roof.setColorAt(idx, _col);
      }
      counts.set(w.kind, idx + 1);
    }

    for (const kind of ALL_WALKER_KINDS) {
      const pool = walkerPools.get(kind);
      if (!pool) continue;
      const cnt = counts.get(kind)!;
      pool.body.count = cnt;
      pool.body.instanceMatrix.needsUpdate = true;
      if (pool.body.instanceColor) pool.body.instanceColor.needsUpdate = true;
      if (pool.roof) {
        pool.roof.count = cnt;
        pool.roof.instanceMatrix.needsUpdate = true;
        if (pool.roof.instanceColor) pool.roof.instanceColor.needsUpdate = true;
      }
    }
  }

  /**
   * Advance persistent carts, horseback gift riders & multi-block sidewalk walkers:
   *   - P0-1 FIX: Builds unified spatial buckets over stable arrays and DEFERS array compaction until AFTER BOTH passes finish!
   *   - P0-5 FIX: Per-origin departure clearance check, true `v = 0` headway stop + 1.2s deadlock breaker, ID tiebreak on `dSq < 1e-4`,
   *     and clean depot turnaround pause instead of `t % 1.0` teleportation!
   *   - P1-4 FIX: Analytic curve tangent `yaw` (zero sideways crabbing!).
   */
  function stepCarts(dtSec: number, speed: number) {
    const dt = dtSec * Math.max(0.5, speed);
    const headwaySq = MIN_CART_HEADWAY * MIN_CART_HEADWAY;

    // 1. Reusable spatial cell buckets over STABLE arrays (ZERO per-frame GC allocation & ZERO stale indices!)
    const cellSize = 7.0;
    clearBuckets(_cartBuckets);
    clearBuckets(_riderBuckets);
    const bKey = (gx: number, gz: number) => ((gx + 32768) << 16) | ((gz + 32768) & 0xffff);
    for (let i = 0; i < activeCarts.length; i++) {
      const c = activeCarts[i]!;
      if (!c.visible) continue;
      const k = bKey(Math.floor(c.worldX / cellSize), Math.floor(c.worldZ / cellSize));
      let list = _cartBuckets.get(k);
      if (!list) { list = []; _cartBuckets.set(k, list); }
      list.push(i);
    }
    for (let i = 0; i < activeGiftRiders.length; i++) {
      const r = activeGiftRiders[i]!;
      if (!r.visible) continue;
      const k = bKey(Math.floor(r.worldX / cellSize), Math.floor(r.worldZ / cellSize));
      let list = _riderBuckets.get(k);
      if (!list) { list = []; _riderBuckets.set(k, list); }
      list.push(i);
    }

    const isOriginClearNow = (x: number, z: number, minD: number): boolean => {
      const dSqMin = minD * minD;
      const gx = Math.floor(x / cellSize);
      const gz = Math.floor(z / cellSize);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const bk = bKey(gx + dx, gz + dz);
          const cList = _cartBuckets.get(bk);
          if (cList) {
            for (let k = 0; k < cList.length; k++) {
              const o = activeCarts[cList[k]!]!;
              if (!o.visible) continue;
              const ox = o.worldX - x;
              const oz = o.worldZ - z;
              if (ox * ox + oz * oz < dSqMin) return false;
            }
          }
          const rList = _riderBuckets.get(bk);
          if (rList) {
            for (let k = 0; k < rList.length; k++) {
              const o = activeGiftRiders[rList[k]!]!;
              if (!o.visible) continue;
              const ox = o.worldX - x;
              const oz = o.worldZ - z;
              if (ox * ox + oz * oz < dSqMin * 0.65) return false;
            }
          }
        }
      }
      return true;
    };

    // 2. Advance every freight cart (WITHOUT compacting `activeCarts` yet!)
    for (let i = 0; i < activeCarts.length; i++) {
      const c = activeCarts[i]!;
      if (c.spawnDelay > 0) {
        c.spawnDelay -= dt;
        if (c.spawnDelay <= 0) {
          const p0 = c.path[0]!;
          if (isOriginClearNow(p0.x, p0.z, MIN_CART_HEADWAY + 1.2)) {
            c.visible = true;
            c.t = 0.0;
            c.waitSec = 0;
            c.escapeTimer = 0;
            const s0 = samplePolyline(c.path, 0);
            c.worldX = s0.x;
            c.worldZ = s0.z;
            c.yaw = s0.yaw;
            // Register into spatial bucket IMMEDIATELY on same frame so a 2nd depot vehicle sees it & queues cleanly!
            const bk = bKey(Math.floor(c.worldX / cellSize), Math.floor(c.worldZ / cellSize));
            let bList = _cartBuckets.get(bk);
            if (!bList) { bList = []; _cartBuckets.set(bk, bList); }
            bList.push(i);
          } else {
            // Per-origin departure queue hold until road clears!
            c.spawnDelay = 0.45;
          }
        }
        continue;
      }
      if (!c.visible) continue;

      let speedFactor = 1.0;
      if (c.escapeTimer > 0) {
        // Persistent deadlock escape: glide cleanly at 0.78 speed until junction clears (NEVER self-resets!)
        c.escapeTimer = Math.max(0, c.escapeTimer - dt);
        c.waitSec = 0;
        speedFactor = 0.78;
      } else {
        const fwdX = Math.sin(c.yaw);
        const fwdZ = Math.cos(c.yaw);
        const gx = Math.floor(c.worldX / cellSize);
        const gz = Math.floor(c.worldZ / cellSize);

        outerCart: for (let dx = -1; dx <= 1; dx++) {
          for (let dz = -1; dz <= 1; dz++) {
            const bk = bKey(gx + dx, gz + dz);
            const list = _cartBuckets.get(bk);
            if (list) {
              for (let k = 0; k < list.length; k++) {
                const j = list[k]!;
                if (j === i) continue;
                const o = activeCarts[j]!;
                if (!o.visible) continue;
                const ox = o.worldX - c.worldX;
                const oz = o.worldZ - c.worldZ;
                const dSq = ox * ox + oz * oz;
                if (dSq > headwaySq) continue;
                if (dSq < 1e-4) {
                  if (o.runtimeId < c.runtimeId) {
                    speedFactor = 0.0;
                    break outerCart;
                  }
                  continue;
                }
                const ahead = ox * fwdX + oz * fwdZ;
                if (ahead <= 0.2) continue;
                const lat = Math.abs(-ox * fwdZ + oz * fwdX);
                const oFwdX = Math.sin(o.yaw);
                const oFwdZ = Math.cos(o.yaw);
                const headingDot = fwdX * oFwdX + fwdZ * oFwdZ;
                const oSeesC = (-ox * oFwdX - oz * oFwdZ) > 0.2;

                if (headingDot > 0.45) {
                  // Same-heading convoy: filter parallel lanes (`lat < 1.15`) + deterministic mutual-block tiebreak!
                  if (lat >= 1.15) continue;
                  if (oSeesC && c.runtimeId < o.runtimeId) continue;
                  speedFactor = dSq < 20.25 ? 0.0 : 0.30;
                  break outerCart;
                } else if (headingDot > -0.35 && dSq < 20.25 && lat < 2.2) {
                  // Crossing junction: higher runtimeId yields unless already escaping
                  if (o.runtimeId < c.runtimeId) {
                    speedFactor = 0.0;
                    break outerCart;
                  }
                }
              }
            }
            // Unified cart -> same-lane rider check (prevents carts running through slower riders ahead!)
            const rList = _riderBuckets.get(bk);
            if (rList) {
              for (let k = 0; k < rList.length; k++) {
                const o = activeGiftRiders[rList[k]!]!;
                if (!o.visible) continue;
                const ox = o.worldX - c.worldX;
                const oz = o.worldZ - c.worldZ;
                const dSq = ox * ox + oz * oz;
                if (dSq > 16.0) continue;
                const ahead = ox * fwdX + oz * fwdZ;
                if (ahead <= 0.25) continue;
                const lat = Math.abs(-ox * fwdZ + oz * fwdX);
                if (lat >= 1.05) continue;
                const hDot = fwdX * Math.sin(o.yaw) + fwdZ * Math.cos(o.yaw);
                if (hDot > 0.35) {
                  speedFactor = Math.min(speedFactor, dSq < 7.5 ? 0.0 : 0.35);
                  if (speedFactor === 0.0) break outerCart;
                }
              }
            }
          }
        }

        if (speedFactor < 0.05) {
          c.waitSec += dt;
          if (c.waitSec >= 1.2) {
            c.escapeTimer = 1.65;
            c.waitSec = 0;
            speedFactor = 0.78;
          }
        } else {
          c.waitSec = 0;
        }
      }

      c.t += (c.worldSpeed * speedFactor * dt) / c.pathLen;
      if (c.t >= 1.0) {
        completedTripsCount++;
        if (c.daySpawned < lastDay) {
          c.visible = false;
        } else {
          // Clean depot unloading & turnaround pause (ZERO instantaneous `t % 1.0` teleportation!)
          c.visible = false;
          c.t = 0.0;
          c.waitSec = 0;
          c.escapeTimer = 0;
          c.spawnDelay = 1.8 + (c.runtimeId % 5) * 0.35;
        }
      }

      if (c.visible) {
        const sample = samplePolyline(c.path, Math.min(1, c.t));
        c.worldX = sample.x;
        c.worldZ = sample.z;
        // Smooth look-ahead tangent yaw smoothing (ZERO 22.5° corner jitter!)
        c.yaw = lerpAngle(c.yaw, sample.yaw, Math.min(1, dt * 11.5));
      }
    }

    // 3. Advance Horseback Gift Couriers against STABLE `_cartBuckets` & `_riderBuckets` (P0-1 FIXED — ZERO deadlock, ZERO oncoming halt!)
    const riderHeadwaySq = 4.2 * 4.2;
    const riderCartClearSq = 4.0 * 4.0;
    for (let i = 0; i < activeGiftRiders.length; i++) {
      const r = activeGiftRiders[i]!;
      if (r.spawnDelay > 0) {
        r.spawnDelay -= dt;
        if (r.spawnDelay <= 0) {
          const p0 = r.path[0]!;
          if (isOriginClearNow(p0.x, p0.z, 4.4)) {
            r.visible = true;
            r.t = 0.0;
            r.waitSec = 0;
            r.escapeTimer = 0;
            const s0 = samplePolyline(r.path, 0);
            r.worldX = s0.x;
            r.worldZ = s0.z;
            r.yaw = s0.yaw;
            // Register newly departed rider into `_riderBuckets` on the exact same frame!
            const bk = bKey(Math.floor(r.worldX / cellSize), Math.floor(r.worldZ / cellSize));
            let rList = _riderBuckets.get(bk);
            if (!rList) { rList = []; _riderBuckets.set(bk, rList); }
            rList.push(i);
          } else {
            r.spawnDelay = 0.4;
          }
        }
        continue;
      }
      if (!r.visible) continue;

      let rSpeedFactor = 1.0;
      if (r.escapeTimer > 0) {
        r.escapeTimer = Math.max(0, r.escapeTimer - dt);
        r.waitSec = 0;
        rSpeedFactor = 0.78;
      } else {
        const fwdX = Math.sin(r.yaw);
        const fwdZ = Math.cos(r.yaw);
        const gx = Math.floor(r.worldX / cellSize);
        const gz = Math.floor(r.worldZ / cellSize);

        outerRider: for (let dx = -1; dx <= 1; dx++) {
          for (let dz = -1; dz <= 1; dz++) {
            const bk = bKey(gx + dx, gz + dz);
            const rList = _riderBuckets.get(bk);
            if (rList) {
              for (let k = 0; k < rList.length; k++) {
                const j = rList[k]!;
                if (j === i) continue;
                const o = activeGiftRiders[j]!;
                if (!o.visible) continue;
                const ox = o.worldX - r.worldX;
                const oz = o.worldZ - r.worldZ;
                const dSq = ox * ox + oz * oz;
                if (dSq > riderHeadwaySq) continue;
                if (dSq < 1e-4) {
                  if (o.runtimeId < r.runtimeId) { rSpeedFactor = 0.0; break outerRider; }
                  continue;
                }
                const ahead = ox * fwdX + oz * fwdZ;
                if (ahead <= 0.2) continue;
                const lat = Math.abs(-ox * fwdZ + oz * fwdX);
                const oFwdX = Math.sin(o.yaw);
                const oFwdZ = Math.cos(o.yaw);
                const hDot = fwdX * oFwdX + fwdZ * oFwdZ;
                const oSeesR = (-ox * oFwdX - oz * oFwdZ) > 0.2;
                if (hDot > 0.45) {
                  if (lat >= 1.1) continue;
                  if (oSeesR && r.runtimeId < o.runtimeId) continue;
                  rSpeedFactor = dSq < 8.5 ? 0.0 : 0.30;
                  break outerRider;
                } else if (hDot > -0.35 && lat < 1.8 && o.runtimeId < r.runtimeId) {
                  rSpeedFactor = dSq < 8.5 ? 0.0 : 0.32;
                  break outerRider;
                }
              }
            }
            const cList = _cartBuckets.get(bk);
            if (cList) {
              for (let k = 0; k < cList.length; k++) {
                const o = activeCarts[cList[k]!]!;
                if (!o.visible) continue;
                const ox = o.worldX - r.worldX;
                const oz = o.worldZ - r.worldZ;
                const dSq = ox * ox + oz * oz;
                if (dSq > riderCartClearSq) continue;
                const ahead = ox * fwdX + oz * fwdZ;
                if (ahead <= 0.25) continue;
                const lat = Math.abs(-ox * fwdZ + oz * fwdX);
                if (lat >= 1.15) continue;
                // NEVER halt for an oncoming cart in the opposite lane (`hDot <= -0.35`)!
                const hDot = fwdX * Math.sin(o.yaw) + fwdZ * Math.cos(o.yaw);
                if (hDot > -0.35) {
                  rSpeedFactor = dSq < 7.5 ? 0.0 : 0.38;
                  break outerRider;
                }
              }
            }
          }
        }

        if (rSpeedFactor < 0.05) {
          r.waitSec += dt;
          if (r.waitSec >= 1.2) {
            r.escapeTimer = 1.65;
            r.waitSec = 0;
            rSpeedFactor = 0.78;
          }
        } else {
          r.waitSec = 0;
        }
      }

      r.t += (r.worldSpeed * rSpeedFactor * dt) / r.pathLen;
      if (r.t >= 1.0) {
        completedTripsCount++;
        if (r.daySpawned < lastDay) {
          r.visible = false;
        } else {
          r.visible = false;
          r.t = 0.0;
          r.waitSec = 0;
          r.escapeTimer = 0;
          r.spawnDelay = 1.6 + (r.runtimeId % 4) * 0.35;
        }
      }
      if (r.visible) {
        const sample = samplePolyline(r.path, Math.min(1, r.t));
        r.worldX = sample.x;
        r.worldZ = sample.z;
        r.yaw = lerpAngle(r.yaw, sample.yaw, Math.min(1, dt * 12.5));
      }
    }

    // 4. DEFERRED COMPACTION: safely prune completed earlier-day carts & riders ONLY AFTER both traffic passes complete!
    let write = 0;
    for (let i = 0; i < activeCarts.length; i++) {
      const c = activeCarts[i]!;
      if (!c.visible && c.daySpawned < lastDay) continue;
      activeCarts[write++] = c;
    }
    activeCarts.length = write;

    let rWrite = 0;
    for (let i = 0; i < activeGiftRiders.length; i++) {
      const r = activeGiftRiders[i]!;
      if (!r.visible && r.daySpawned < lastDay) continue;
      activeGiftRiders[rWrite++] = r;
    }
    activeGiftRiders.length = rWrite;

    // 5. Advance multi-block sidewalk & Forum walkers smoothly!
    stepWalkers(dt);

    syncCartMeshes();
    syncGiftRiderMeshes();
    syncContactShadows();
  }

  function addPolylineToOverlay(
    path: readonly Point2D[],
    colorHex: number,
    width: number,
    yOffset: number,
    segs: OverlaySegment[],
    arrows: OverlayArrow[],
    arrowScale = 1.0,
    includeArrows = true,
  ) {
    if (path.length < 2) return;
    // Keep ribbons strictly above raised stone quay walls (`0.20`) & guild/castle plazas (`0.18`) so ZERO ribbons bury leaving orphan arrowheads!
    const effYOffset = Math.max(yOffset, 0.25);
    let accum = 0;
    const stepLen = 3.8;
    const arrowSpacing = 26.0;
    let emittedSegCount = 0;
    let lastVisibleMid: { x: number; y: number; z: number; angle: number } | null = null;
    const isOverOpenRiver = (x: number, z: number) =>
      isInRiver(x, z, 0.8) && roadElevationAt(x, z) < 0.45;

    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]!;
      const b = path[i]!;
      const legLen = Math.hypot(b.x - a.x, b.z - a.z);
      if (legLen < 0.35) continue;
      const angle = Math.atan2(b.z - a.z, b.x - a.x);

      const subCount = Math.max(1, Math.ceil(legLen / stepLen));
      let prevX = a.x;
      let prevZ = a.z;
      let prevY = roadElevationAt(prevX, prevZ) + effYOffset;

      for (let s = 1; s <= subCount; s++) {
        const f = s / subCount;
        const curX = a.x + (b.x - a.x) * f;
        const curZ = a.z + (b.z - a.z) * f;
        const curY = roadElevationAt(curX, curZ) + effYOffset;
        const subLen = Math.hypot(curX - prevX, curZ - prevZ);
        if (subLen < 0.25) continue;

        segs.push({
          ax: prevX, ay: prevY, az: prevZ,
          bx: curX, by: curY, bz: curZ,
          width, colorHex,
        });
        emittedSegCount++;

        const mx = (prevX + curX) * 0.5;
        const mz = (prevZ + curZ) * 0.5;
        const my = (prevY + curY) * 0.5 + 0.045;
        const overWater = isOverOpenRiver(mx, mz);
        if (!overWater) {
          lastVisibleMid = { x: mx, y: my, z: mz, angle: -angle };
        }

        accum += subLen;
        if (includeArrows && accum >= arrowSpacing && subLen >= 1.4 && !overWater) {
          arrows.push({ x: mx, y: my, z: mz, angle: -angle, scale: arrowScale, colorHex });
          accum = 0;
        }
        prevX = curX;
        prevY = curY;
        prevZ = curZ;
      }
    }

    // Guarantee at least one crisp directional chevron strictly anchored to a dry emitted ribbon midpoint (ZERO stray water triangles!)
    if (
      includeArrows &&
      emittedSegCount > 0 &&
      lastVisibleMid &&
      accum > 8.0 &&
      !isOverOpenRiver(lastVisibleMid.x, lastVisibleMid.z)
    ) {
      arrows.push({
        x: lastVisibleMid.x,
        y: lastVisibleMid.y + 0.01,
        z: lastVisibleMid.z,
        angle: lastVisibleMid.angle,
        scale: arrowScale * 1.05,
        colorHex,
      });
    }
  }

  /**
   * Elevated parabolic arc connecting Source -> Destination for selected-agent focused inspection:
   *   - `dashed = false`: luminous SOLID arc (outgoing FROM selected agent!)
   *   - `dashed = true`: crisp DASHED arc (incoming TO selected agent!)
   */
  function addParabolicArcToOverlay(
    from: Point2D,
    to: Point2D,
    colorHex: number,
    width: number,
    dashed: boolean,
    segs: OverlaySegment[],
    arrows: OverlayArrow[],
    arrowScale = 1.35,
  ) {
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const horizDist = Math.hypot(dx, dz);
    if (horizDist < 2.0) return;
    const apexY = Math.min(26.0, Math.max(7.5, 5.5 + horizDist * 0.14));
    const steps = Math.max(12, Math.min(28, Math.round(horizDist / 4.2)));
    const yawAngle = -Math.atan2(dz, dx);

    for (let s = 0; s < steps; s++) {
      if (dashed && s % 2 === 1) continue;
      const t0 = s / steps;
      const t1 = (s + (dashed ? 0.72 : 1.0)) / steps;
      const ax = from.x + dx * t0;
      const az = from.z + dz * t0;
      const ay = 1.6 + 4 * apexY * t0 * (1 - t0);
      const bx = from.x + dx * t1;
      const bz = from.z + dz * t1;
      const by = 1.6 + 4 * apexY * t1 * (1 - t1);
      segs.push({ ax, ay, az, bx, by, bz, width, colorHex });

      if (s === Math.floor(steps * 0.52) || s === Math.floor(steps * 0.78)) {
        arrows.push({
          x: (ax + bx) * 0.5,
          y: (ay + by) * 0.5 + 0.12,
          z: (az + bz) * 0.5,
          angle: yawAngle,
          scale: arrowScale,
          colorHex,
        });
      }
    }
  }

  interface BeaconPinSpec {
    x: number;
    z: number;
    height: number;
    radius: number;
    colorHex: number;
  }

  interface SourceDiscSpec {
    x: number;
    z: number;
    scale: number;
    colorHex: number;
  }

  interface SelfDiamondSpec {
    x: number;
    y: number;
    z: number;
    scale: number;
    colorHex: number;
  }

  function commitOverlayBuffers(
    segs: readonly OverlaySegment[],
    arrows: readonly OverlayArrow[],
    rings: readonly { x: number; z: number; scale: number; colorHex: number }[],
    beacons: readonly BeaconPinSpec[] = [],
    sourceDiscs: readonly SourceDiscSpec[] = [],
    selfDiamonds: readonly SelfDiamondSpec[] = [],
  ) {
    const sn = Math.min(MAX_OVERLAY_SEGS, segs.length);
    segMesh.count = sn;
    for (let i = 0; i < sn; i++) {
      const s = segs[i]!;
      const dx = s.bx - s.ax;
      const dy = s.by - s.ay;
      const dz = s.bz - s.az;
      const len = Math.hypot(dx, dy, dz);
      if (len < 1e-4) continue;
      _pos.set((s.ax + s.bx) * 0.5, (s.ay + s.by) * 0.5, (s.az + s.bz) * 0.5);
      _dir.set(dx / len, dy / len, dz / len);
      _quat.setFromUnitVectors(_xAxis, _dir);
      _scale.set(len + s.width * 0.25, 1, s.width);
      _mat4.compose(_pos, _quat, _scale);
      segMesh.setMatrixAt(i, _mat4);
      _col.setHex(s.colorHex);
      segMesh.setColorAt(i, _col);
    }
    segMesh.instanceMatrix.needsUpdate = true;
    if (segMesh.instanceColor) segMesh.instanceColor.needsUpdate = true;

    const an = Math.min(MAX_OVERLAY_ARROWS, arrows.length);
    arrowMesh.count = an;
    for (let i = 0; i < an; i++) {
      const a = arrows[i]!;
      _pos.set(a.x, a.y, a.z);
      _quat.setFromAxisAngle(_up, a.angle);
      _scale.set(a.scale, 1, a.scale);
      _mat4.compose(_pos, _quat, _scale);
      arrowMesh.setMatrixAt(i, _mat4);
      _col.setHex(a.colorHex);
      arrowMesh.setColorAt(i, _col);
    }
    arrowMesh.instanceMatrix.needsUpdate = true;
    if (arrowMesh.instanceColor) arrowMesh.instanceColor.needsUpdate = true;

    const rn = Math.min(MAX_ZONE_RINGS, rings.length);
    zoneRingMesh.count = rn;
    for (let i = 0; i < rn; i++) {
      const r = rings[i]!;
      _pos.set(r.x, roadElevationAt(r.x, r.z) + 0.17, r.z);
      _quat.identity();
      _scale.set(r.scale, 1, r.scale);
      _mat4.compose(_pos, _quat, _scale);
      zoneRingMesh.setMatrixAt(i, _mat4);
      _col.setHex(r.colorHex);
      zoneRingMesh.setColorAt(i, _col);
    }
    zoneRingMesh.instanceMatrix.needsUpdate = true;
    if (zoneRingMesh.instanceColor) zoneRingMesh.instanceColor.needsUpdate = true;

    const dn = Math.min(MAX_SOURCE_DISCS, sourceDiscs.length);
    sourceDiscMesh.count = dn;
    for (let i = 0; i < dn; i++) {
      const d = sourceDiscs[i]!;
      _pos.set(d.x, roadElevationAt(d.x, d.z) + 0.19, d.z);
      _quat.identity();
      _scale.set(d.scale, 1, d.scale);
      _mat4.compose(_pos, _quat, _scale);
      sourceDiscMesh.setMatrixAt(i, _mat4);
      _col.setHex(d.colorHex);
      sourceDiscMesh.setColorAt(i, _col);
    }
    sourceDiscMesh.instanceMatrix.needsUpdate = true;
    if (sourceDiscMesh.instanceColor) sourceDiscMesh.instanceColor.needsUpdate = true;

    const bn = Math.min(MAX_BEACON_PINS, beacons.length);
    beaconPinMesh.count = bn;
    for (let i = 0; i < bn; i++) {
      const b = beacons[i]!;
      _pos.set(b.x, roadElevationAt(b.x, b.z) + 0.18, b.z);
      _quat.identity();
      _scale.set(b.radius, b.height, b.radius);
      _mat4.compose(_pos, _quat, _scale);
      beaconPinMesh.setMatrixAt(i, _mat4);
      _col.setHex(b.colorHex);
      beaconPinMesh.setColorAt(i, _col);
    }
    beaconPinMesh.instanceMatrix.needsUpdate = true;
    if (beaconPinMesh.instanceColor) beaconPinMesh.instanceColor.needsUpdate = true;

    const sdn = Math.min(MAX_SELF_DIAMONDS, selfDiamonds.length);
    selfDiamondMesh.count = sdn;
    for (let i = 0; i < sdn; i++) {
      const sd = selfDiamonds[i]!;
      _pos.set(sd.x, sd.y, sd.z);
      _quat.identity();
      _scale.set(sd.scale * 0.78, sd.scale * 1.45, sd.scale * 0.78);
      _mat4.compose(_pos, _quat, _scale);
      selfDiamondMesh.setMatrixAt(i, _mat4);
      _col.setHex(sd.colorHex);
      selfDiamondMesh.setColorAt(i, _col);
    }
    selfDiamondMesh.instanceMatrix.needsUpdate = true;
    if (selfDiamondMesh.instanceColor) selfDiamondMesh.instanceColor.needsUpdate = true;
  }

  function seatWorldCenter(graph: CityRoadGraph, seat: string): Point2D | null {
    if (seat === "castle") return { x: graph.nodes[0]!.x, z: graph.nodes[0]!.z };
    if (seat === "harbor") return { x: graph.harborPos.x, z: graph.harborPos.z };
    const idx = graph.byId.get(seat);
    if (idx === undefined) return null;
    const n = graph.nodes[idx]!;
    return { x: n.x, z: n.z };
  }

  function renderPolicyCircuit(
    graph: CityRoadGraph,
    policy: PolicyRecord,
    segs: OverlaySegment[],
    arrows: OverlayArrow[],
    rings: { x: number; z: number; scale: number; colorHex: number }[],
    beacons: BeaconPinSpec[],
    sourceDiscs: SourceDiscSpec[],
  ) {
    const ownerNodeIdx = graph.byId.get(policy.seat);
    if (ownerNodeIdx === undefined) return;
    const ownerNode = graph.nodes[ownerNodeIdx]!;
    sourceDiscs.push({ x: ownerNode.x, z: ownerNode.z, scale: 1.25, colorHex: 0x0ea5e9 });
    beacons.push({ x: ownerNode.x, z: ownerNode.z, height: 9.5, radius: 1.0, colorHex: 0x0ea5e9 });

    let externalLegs = 0;

    const seenIn = new Set<string>();
    for (const sig of policy.inwardSignals) {
      if (sig.ownerSeat === policy.seat || seenIn.has(sig.ownerSeat)) continue;
      seenIn.add(sig.ownerSeat);
      const col = sig.broken ? 0xef4444 : 0x0ea5e9;
      const srcPt = seatWorldCenter(graph, sig.ownerSeat);
      if (srcPt) {
        addParabolicArcToOverlay(srcPt, ownerNode, col, 0.72, true, segs, arrows, 1.35);
        sourceDiscs.push({ x: srcPt.x, z: srcPt.z, scale: 1.15, colorHex: col });
        beacons.push({ x: srcPt.x, z: srcPt.z, height: 7.4, radius: 0.82, colorHex: col });
        rings.push({ x: ownerNode.x, z: ownerNode.z, scale: 1.35, colorHex: col });
        externalLegs++;
      }
    }

    const seenOut = new Set<string>();
    for (const b of policy.outwardBroadcasts) {
      for (const target of b.targetSeats.slice(0, 10)) {
        if (target === policy.seat || seenOut.has(target)) continue;
        seenOut.add(target);
        const dstPt = seatWorldCenter(graph, target);
        if (dstPt) {
          addParabolicArcToOverlay(ownerNode, dstPt, 0x10b981, 0.72, false, segs, arrows, 1.35);
          rings.push({ x: dstPt.x, z: dstPt.z, scale: 1.3, colorHex: 0x10b981 });
          externalLegs++;
        }
      }
    }

    const seenAct = new Set<string>();
    let localRoleRings = 0;
    for (const act of policy.actions) {
      if (act.targetSeat && act.targetSeat !== policy.seat && !seenAct.has(act.targetSeat)) {
        seenAct.add(act.targetSeat);
        const dstPt = seatWorldCenter(graph, act.targetSeat);
        if (dstPt) {
          addParabolicArcToOverlay(ownerNode, dstPt, 0xf59e0b, 0.78, false, segs, arrows, 1.4);
          rings.push({ x: dstPt.x, z: dstPt.z, scale: act.targetSeat === "castle" ? 1.7 : 1.35, colorHex: 0xf59e0b });
          externalLegs++;
        }
      }
      if (act.targetRole) {
        const slot = ROLE_SLOTS[act.targetRole]?.[0];
        if (slot) {
          const wp = townLocalToWorld(ownerNode, slot.lx, slot.lz);
          rings.push({ x: wp.x, z: wp.z, scale: 1.2, colorHex: 0xf59e0b });
          addPolylineToOverlay(
            [{ x: ownerNode.x, z: ownerNode.z }, { x: wp.x, z: wp.z }],
            0xf59e0b, 0.65, 0.16, segs, arrows, 1.15,
          );
          localRoleRings++;
        }
      }
    }

    if (externalLegs === 0 && localRoleRings === 0) {
      rings.push({ x: ownerNode.x, z: ownerNode.z, scale: 1.85, colorHex: 0xf59e0b });
      const spokeTargets: readonly [number, number][] = [
        [0, -18.0],
        [20.0, 0.0],
        [-20.0, 0.0],
        [0, 18.0],
      ];
      for (const [lx, lz] of spokeTargets) {
        const wp = townLocalToWorld(ownerNode, lx, lz);
        addPolylineToOverlay(
          [{ x: ownerNode.x, z: ownerNode.z }, { x: wp.x, z: wp.z }],
          0xf59e0b, 0.56, 0.16, segs, arrows, 1.1,
        );
      }
    }
  }

  let lastSignalsEdgesTotal = 0;
  let lastSignalsEdgesDrawn = 0;

  function updateOverlay(state: ObservatoryState, viewOverride?: InfoView) {
    selectedCartId = state.selectedCartId;
    if (!cachedGraph || !cachedFrame) return;
    lastSignalsEdgesTotal = cachedFrame.signalEdges.length;
    lastSignalsEdgesDrawn = 0;

    const view = viewOverride ?? state.view;
    if (conduitView !== view) {
      conduitView = view;
      syncMachineConduits(false);
    }
    const segs: OverlaySegment[] = [];
    const arrows: OverlayArrow[] = [];
    const rings: { x: number; z: number; scale: number; colorHex: number }[] = [];
    const beacons: BeaconPinSpec[] = [];
    const sourceDiscs: SourceDiscSpec[] = [];
    const selfDiamonds: SelfDiamondSpec[] = [];

    // Distinct semantic endpoint markers (NO identical rainbow donuts!):
    //   - Source (`FROM`): SOLID glowing filled disc + solid vertical emitter pin!
    //   - Destination (`TO`): HOLLOW high-contrast outer target ring!
    const sourceSeen = new Map<string, number>();
    const destSeen = new Map<string, number[]>();

    const pushSourceMarker = (seatKey: string, pt: Point2D | null, colorHex: number, pinHeight = 7.4) => {
      if (!pt) return;
      const count = sourceSeen.get(seatKey) ?? 0;
      if (count >= 2) return;
      sourceSeen.set(seatKey, count + 1);
      if (count === 0) {
        sourceDiscs.push({ x: pt.x, z: pt.z, scale: seatKey === "castle" ? 1.45 : 1.12, colorHex });
      }
      const offX = count === 0 ? -1.4 : 1.4;
      beacons.push({ x: pt.x + offX, z: pt.z, height: pinHeight, radius: 0.78, colorHex });
    };

    const pushDestMarker = (seatKey: string, pt: Point2D | null, colorHex: number) => {
      if (!pt) return;
      let colors = destSeen.get(seatKey);
      if (!colors) { colors = []; destSeen.set(seatKey, colors); }
      if (colors.includes(colorHex) || colors.length >= 2) return;
      const idx = colors.length;
      colors.push(colorHex);
      const base = seatKey === "castle" ? 1.55 : 1.12;
      rings.push({ x: pt.x, z: pt.z, scale: base + idx * 0.34, colorHex });
    };

    if (state.selectedSeat) {
      const idx = cachedGraph.byId.get(state.selectedSeat);
      if (idx !== undefined) {
        const n = cachedGraph.nodes[idx]!;
        selectedHexOutline.position.set(n.x, 0.14, n.z);
        selectedHexOutline.rotation.set(0, n.rotY, 0);
        selectedHexOutline.visible = true;
      } else {
        selectedHexOutline.visible = false;
      }
    } else {
      selectedHexOutline.visible = false;
    }

    coverageMesh.count = 0;
    brokenMesh.count = 0;

    const selectedAgent = state.selectedSeat
      ? cachedFrame.agents.find((a) => a.seat === state.selectedSeat) ?? null
      : null;
    const selectedPolicy = selectedAgent && state.selectedPolicyId
      ? selectedAgent.policies.find((p) => p.id === state.selectedPolicyId) ?? null
      : null;

    if (selectedPolicy && viewOverride !== "city") {
      renderPolicyCircuit(cachedGraph, selectedPolicy, segs, arrows, rings, beacons, sourceDiscs);
      commitOverlayBuffers(segs, arrows, rings, beacons, sourceDiscs, selfDiamonds);
      return;
    }

    if (state.selectedCartId && viewOverride !== "city") {
      const cart = activeCarts.find((c) => c.trip.id === state.selectedCartId);
      const rider = !cart ? activeGiftRiders.find((r) => r.trip.id === state.selectedCartId) : undefined;
      let routePath: readonly Point2D[] | null = cart?.path ?? rider?.path ?? null;
      let routeColor = cart?.goodColorHex ?? (rider ? commodityHexFor(rider.trip.good, rider.senderColorHex) : 0xf59e0b);
      if (!routePath) {
        const frameTrip = cachedFrame.carts.find((t) => t.id === state.selectedCartId);
        if (frameTrip) {
          routePath = findSeatRoadPath(cachedGraph, frameTrip.fromSeat, frameTrip.toSeat, 0.85);
          routeColor = commodityHexFor(frameTrip.good, 0xf59e0b);
        }
      }
      if (routePath && routePath.length >= 2) {
        addPolylineToOverlay(routePath, routeColor, 0.96, 0.16, segs, arrows, 1.45, true);
        const start = routePath[0]!;
        const end = routePath[routePath.length - 1]!;
        sourceDiscs.push({ x: start.x, z: start.z, scale: 1.25, colorHex: routeColor });
        beacons.push({ x: start.x, z: start.z, height: 7.4, radius: 0.85, colorHex: routeColor });
        rings.push({ x: end.x, z: end.z, scale: 1.45, colorHex: routeColor });
      }
      commitOverlayBuffers(segs, arrows, rings, beacons, sourceDiscs, selfDiamonds);
      return;
    }

    if (view === "trade") {
      const cf = state.cartFilter ?? "all";
      const matchesFilter = (trip: CartTrip): boolean => {
        if (cf === "policy" && trip.by !== "policy") return false;
        if (cf === "hand" && trip.by !== "hand") return false;
        return true;
      };

      // Bundle identical `(fromSeat, toSeat, good)` trade corridors -> crisp width-scaled routes with ZERO stripe clutter!
      interface BundledTrade {
        fromSeat: string;
        toSeat: string;
        good: string;
        colorHex: number;
        qty: number;
        path: readonly Point2D[];
      }
      const bundleMap = new Map<string, BundledTrade>();
      const pushTrip = (trip: CartTrip, path: readonly Point2D[]) => {
        if (!matchesFilter(trip)) return;
        const col = commodityHexFor(trip.good, 0xf59e0b);
        const key = `${trip.fromSeat}|${trip.toSeat}|${trip.good}`;
        const prev = bundleMap.get(key);
        if (prev) {
          prev.qty += trip.qty;
        } else {
          bundleMap.set(key, { fromSeat: trip.fromSeat, toSeat: trip.toSeat, good: trip.good, colorHex: col, qty: trip.qty, path });
        }
      };
      for (let i = 0; i < activeCarts.length; i++) pushTrip(activeCarts[i]!.trip, activeCarts[i]!.path);
      for (let i = 0; i < activeGiftRiders.length; i++) pushTrip(activeGiftRiders[i]!.trip, activeGiftRiders[i]!.path);

      const bundled = [...bundleMap.values()].sort((a, b) => b.qty - a.qty);

      if (state.selectedSeat) {
        // Focused Selected-Agent Trade Mode: fade unrelated city routes to subtle 12% muted slate; elevate selected agent's outgoing SOLID & incoming DASHED arcs!
        let bgCount = 0;
        for (const tr of bundled) {
          const isOutgoing = tr.fromSeat === state.selectedSeat;
          const isIncoming = tr.toSeat === state.selectedSeat;
          if (!isOutgoing && !isIncoming) {
            if (bgCount < 18) {
              addPolylineToOverlay(tr.path, 0xcbd5e1, 0.28, 0.12, segs, arrows, 0.8, false);
              bgCount++;
            }
            continue;
          }
          const fromPt = seatWorldCenter(cachedGraph, tr.fromSeat);
          const toPt = seatWorldCenter(cachedGraph, tr.toSeat);
          if (fromPt && toPt) {
            addParabolicArcToOverlay(fromPt, toPt, tr.colorHex, 0.72, isIncoming, segs, arrows, 1.35);
            pushSourceMarker(tr.fromSeat, fromPt, tr.colorHex, 7.2);
            pushDestMarker(tr.toSeat, toPt, tr.colorHex);
          }
        }
      } else {
        // Overview Bundled Trade Corridors (max 28 clearest corridors + unambiguous FROM solid disc vs TO hollow ring!)
        const topRoutes = bundled.slice(0, 28);
        for (const tr of topRoutes) {
          const w = 0.54 + Math.min(0.46, Math.log10(Math.max(1, tr.qty)) * 0.16);
          addPolylineToOverlay(tr.path, tr.colorHex, w, 0.15, segs, arrows, 1.18, true);
          pushSourceMarker(tr.fromSeat, seatWorldCenter(cachedGraph, tr.fromSeat), tr.colorHex, 6.4);
          pushDestMarker(tr.toSeat, seatWorldCenter(cachedGraph, tr.toSeat), tr.colorHex);
        }
      }
    } else if (view === "signals") {
      // 1. Self-Signal HQ Beacons rendered as crisp Faceted Diamond Spires (`selfDiamondMesh`, clearly distinct from cross-agent FROM/TO!)
      for (let i = 0; i < cachedFrame.agents.length; i++) {
        const a = cachedFrame.agents[i]!;
        const node = cachedGraph.nodes[i + 1];
        if (!node) continue;
        const hasBroken = a.signals.some((s) => s.broken) || a.policies.some((p) => p.importBroken);
        if (a.signals.length > 0) {
          if (coverageMesh.count < MAX_COVERAGE) {
            _pos.set(node.x, 0.045, node.z);
            _quat.setFromAxisAngle(_up, node.rotY);
            _scale.set(1, 1, 1);
            _mat4.compose(_pos, _quat, _scale);
            coverageMesh.setMatrixAt(coverageMesh.count, _mat4);
            coverageMesh.count++;
          }
          const activeSelf = a.signals.filter((s) => s.on || s.rose).length || a.signals.length;
          const spireY = 6.2 + Math.min(6.5, Math.sqrt(activeSelf) * 1.45);
          selfDiamonds.push({
            x: node.x,
            y: spireY,
            z: node.z,
            scale: 0.95 + Math.min(0.65, activeSelf * 0.08),
            colorHex: hasBroken ? 0xef4444 : 0x38bdf8,
          });
        }
        if (hasBroken && brokenMesh.count < MAX_COVERAGE) {
          _pos.set(node.x, 0, node.z);
          _quat.identity();
          _scale.set(1, 1, 1);
          _mat4.compose(_pos, _quat, _scale);
          brokenMesh.setMatrixAt(brokenMesh.count, _mat4);
          brokenMesh.count++;
        }
      }
      coverageMesh.instanceMatrix.needsUpdate = true;
      brokenMesh.instanceMatrix.needsUpdate = true;

      // 2. ALL 5 Real Sensing Channels filtered by `state.signalFilter` ("all" | "direct" | "market")
      const sigFilter = state.signalFilter ?? "all";
      const matchesSigFilter = (kind: string | undefined): boolean => {
        const k = kind ?? "signal";
        if (sigFilter === "direct") return k === "signal" || k === "import";
        if (sigFilter === "market") return k === "market" || k === "order" || k === "trader";
        return true;
      };
      const channelColor = (kind: string | undefined, activeToday: boolean, broken: boolean): number => {
        if (broken) return 0xef4444;
        if (kind === "import") return 0x10b981;
        if (kind === "market") return 0x8b5cf6;
        if (kind === "order") return 0xf59e0b;
        if (kind === "trader") return 0x14b8a6;
        return activeToday ? 0x0ea5e9 : 0x38bdf8;
      };
      const channelPriority = (kind: string | undefined, broken: boolean, activeToday: boolean): number => {
        if (broken) return 100;
        if (kind === "signal" || !kind) return activeToday ? 90 : 75;
        if (kind === "import") return 85;
        if (kind === "order") return 60;
        if (kind === "trader") return 55;
        return 40; // market
      };

      const eligible = cachedFrame.signalEdges.filter((e) => matchesSigFilter(e.kind));
      lastSignalsEdgesTotal = eligible.length;

      if (state.selectedSeat) {
        // Focused Selected-Agent Signals Mode:
        //   - Outgoing (`fromSeat === selectedSeat`): luminous SOLID parabolic arcs -> TO hollow target rings
        //   - Incoming (`toSeat === selectedSeat`): crisp DASHED parabolic arcs <- FROM solid glowing discs
        //   - Unrelated city edges: subtle muted background filaments (0 arrowheads!)
        let bgDrawn = 0;
        let focusedDrawn = 0;
        for (let i = 0; i < eligible.length; i++) {
          const e = eligible[i]!;
          const isOut = e.fromSeat === state.selectedSeat;
          const isIn = e.toSeat === state.selectedSeat;
          if (!isOut && !isIn) {
            if (bgDrawn < 14) {
              const path = findSeatRoadPath(cachedGraph, e.fromSeat, e.toSeat, 0);
              addPolylineToOverlay(path, 0xcbd5e1, 0.24, 0.12, segs, arrows, 0.8, false);
              bgDrawn++;
            }
            continue;
          }
          const col = channelColor(e.kind, e.activeToday, e.broken);
          const fromPt = seatWorldCenter(cachedGraph, e.fromSeat);
          const toPt = seatWorldCenter(cachedGraph, e.toSeat);
          if (fromPt && toPt) {
            addParabolicArcToOverlay(fromPt, toPt, col, 0.76, isIn, segs, arrows, 1.38);
            pushSourceMarker(e.fromSeat, fromPt, col, 7.6);
            pushDestMarker(e.toSeat, toPt, col);
            focusedDrawn++;
          }
        }
        lastSignalsEdgesDrawn = focusedDrawn;
      } else {
        // Overview Clean Bundled Corridors (NO 86-ribbon stripe spaghetti! Bundle by `(fromSeat, toSeat, kind)` & cap top 28 highest-signal corridors!)
        interface BundledSig {
          fromSeat: string;
          toSeat: string;
          kind: string | undefined;
          activeToday: boolean;
          broken: boolean;
          weight: number;
          priority: number;
        }
        const sigBundles = new Map<string, BundledSig>();
        for (const e of eligible) {
          const k = `${e.fromSeat}|${e.toSeat}|${e.kind ?? "signal"}`;
          const prev = sigBundles.get(k);
          const pri = channelPriority(e.kind, e.broken, e.activeToday);
          if (prev) {
            prev.weight += e.count ?? e.signals.length ?? 1;
            if (e.activeToday) prev.activeToday = true;
            if (e.broken) prev.broken = true;
            if (pri > prev.priority) prev.priority = pri;
          } else {
            sigBundles.set(k, {
              fromSeat: e.fromSeat,
              toSeat: e.toSeat,
              kind: e.kind,
              activeToday: e.activeToday,
              broken: e.broken,
              weight: e.count ?? e.signals.length ?? 1,
              priority: pri,
            });
          }
        }

        // Balanced per-channel cap (all direct/import/broken + up to 10 order + 8 trader + 10 market = max ~30 crisp corridors, ZERO spaghetti!)
        const allBundles = [...sigBundles.values()].sort((a, b) => b.priority - a.priority || b.weight - a.weight);
        const ranked: BundledSig[] = [];
        const kindCounts = new Map<string, number>();
        const kindCaps: Record<string, number> =
          sigFilter === "all"
            ? { signal: 12, import: 8, order: 10, trader: 8, market: 10 }
            : { signal: 28, import: 28, order: 12, trader: 10, market: 12 };
        for (const b of allBundles) {
          if (ranked.length >= 30) break;
          const k = b.kind ?? "signal";
          const used = kindCounts.get(k) ?? 0;
          const cap = b.broken ? 12 : (kindCaps[k] ?? 10);
          if (used >= cap) continue;
          kindCounts.set(k, used + 1);
          ranked.push(b);
        }

        lastSignalsEdgesDrawn = ranked.length;
        for (let i = 0; i < ranked.length; i++) {
          const e = ranked[i]!;
          const lane = e.kind === "order" ? 0.65 : e.kind === "trader" ? -0.65 : e.kind === "market" ? 0.0 : ((i % 3) - 1) * 0.45;
          const path = findSeatRoadPath(cachedGraph, e.fromSeat, e.toSeat, lane);
          const col = channelColor(e.kind, e.activeToday, e.broken);
          const w = 0.56 + Math.min(0.42, Math.log2(e.weight + 1) * 0.14);
          addPolylineToOverlay(path, col, w, 0.16, segs, arrows, 1.24, true);
          pushSourceMarker(e.fromSeat, seatWorldCenter(cachedGraph, e.fromSeat), col, 6.8);
          pushDestMarker(e.toSeat, seatWorldCenter(cachedGraph, e.toSeat), col);
        }
      }
    }

    commitOverlayBuffers(segs, arrows, rings, beacons, sourceDiscs, selfDiamonds);
  }

  let lastGraphRef: CityRoadGraph | null = null;

  function rebuild(graph: CityRoadGraph, frame: ResearchDayFrame, state: ObservatoryState) {
    const graphChanged = graph !== lastGraphRef;
    lastGraphRef = graph;
    cachedGraph = graph;
    cachedFrame = frame;
    if (graphChanged) {
      lastRoadMaskKey = "";
      lastWalkerMaskKey = "";
    }
    buildRoadNetwork(graph, frame);
    syncCartsForFrame(graph, frame);
    syncWalkersForFrame(graph, frame);
    updateOverlay(state);
  }

  function setHoveredHex(graph: CityRoadGraph | null, hexId: string | null) {
    if (!graph || !hexId || hexId === "castle") {
      hoveredHexOutline.visible = false;
      return;
    }
    const idx = graph.byId.get(hexId);
    if (idx === undefined) {
      hoveredHexOutline.visible = false;
      return;
    }
    const n = graph.nodes[idx]!;
    hoveredHexOutline.position.set(n.x, 0, n.z);
    hoveredHexOutline.rotation.set(0, n.rotY, 0);
    hoveredHexOutline.visible = true;
  }

  function applyDynamicVisibility() {
    // Round 31 GPU perf: cull sub-pixel foot walkers at District altitude (`alt >= 92u`) & hide carts at Region (`>= 175u`)!
    const isRegion = currentAltitude >= 175;
    const showVehicles = !analysisHideTraffic && !isRegion;
    const showWalkers = !analysisHideTraffic && currentAltitude < 92;
    for (const pool of cartPools.values()) {
      pool.body.visible = showVehicles;
      if (pool.roof) pool.roof.visible = showVehicles;
    }
    if (giftRiderPool) {
      giftRiderPool.body.visible = showVehicles;
      if (giftRiderPool.roof) giftRiderPool.roof.visible = showVehicles;
    }
    for (const pool of walkerPools.values()) {
      pool.body.visible = showWalkers;
      if (pool.roof) pool.roof.visible = showWalkers;
    }
    syncContactShadows();
    if (!showVehicles) {
      cartRingMesh.visible = false;
      convoyLanternMesh.visible = false;
    } else if (machineEraVisual.active && conduitView === "city") {
      syncCartMeshes();
    }
  }

  function setAnalysisTrafficHidden(hidden: boolean) {
    if (analysisHideTraffic === hidden) return;
    analysisHideTraffic = hidden;
    applyDynamicVisibility();
    if (!hidden && currentAltitude < 92) {
      syncWalkerMeshes();
    }
  }

  function setLodAltitude(altitude: number) {
    const walkerCullAlt = 92;
    const prevShowWalkers = currentAltitude < walkerCullAlt;
    currentAltitude = altitude;
    const isRegion = altitude >= 175;
    const showWalkers = !analysisHideTraffic && altitude < walkerCullAlt;
    if (unifiedRoads) {
      // Region (>=175u): swap cleanly to connected `macroRoads` (all bridges + riverfront boulevards + arterial highways — ZERO grass dead-ends or stray local pads!)
      unifiedRoads.highwayMesh.visible = !isRegion;
      unifiedRoads.laneMesh.visible = !isRegion;
      unifiedRoads.curbMesh.visible = !isRegion;
      unifiedRoads.localMesh.visible = !isRegion;
      unifiedRoads.junctionMesh.visible = !isRegion;
    }
    if (macroRoads) {
      macroRoads.highwayMesh.visible = isRegion;
      macroRoads.localMesh.visible = isRegion;
      macroRoads.junctionMesh.visible = isRegion;
    }
    applyDynamicVisibility();
    if (showWalkers && !prevShowWalkers) {
      syncWalkerMeshes();
    }
  }

  function setOverlayVisible(visible: boolean) {
    segMesh.visible = visible;
    arrowMesh.visible = visible;
    coverageMesh.visible = visible;
    brokenMesh.visible = visible;
    zoneRingMesh.visible = visible;
    sourceDiscMesh.visible = visible;
    beaconPinMesh.visible = visible;
    selfDiamondMesh.visible = visible;
  }

  function animate(dtSec: number, playing: boolean, speed: number) {
    // P0-4 FIX: Unified Play/Pause semantics — when PAUSED, ALL actors (carts, gift riders AND walkers) pause cleanly together!
    if (machineEraVisual.active && conduitRibbonMesh.visible && playing) {
      conduitClock += dtSec * Math.max(0.5, speed);
      syncMachineConduits(false);
    }
    if (!playing) return;
    simClock += dtSec * Math.max(0.5, speed);
    if (analysisHideTraffic) return;
    stepCarts(dtSec, speed);
  }

  function pickCart(ray: Ray): string | null {
    if (analysisHideTraffic) return null;
    let bestId: string | null = null;
    let bestDistSq = 3.2 * 3.2;
    const p = new Vector3();
    for (const c of activeCarts) {
      if (!c.visible) continue;
      p.set(c.worldX, c.worldY + 0.85, c.worldZ);
      const dSq = ray.distanceSqToPoint(p);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestId = c.trip.id;
      }
    }
    for (const r of activeGiftRiders) {
      if (!r.visible) continue;
      p.set(r.worldX, r.worldY + 0.9, r.worldZ);
      const dSq = ray.distanceSqToPoint(p);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestId = r.trip.id;
      }
    }
    return bestId;
  }

  function getActiveCartCount(): number {
    if (analysisHideTraffic) return 0;
    let n = 0;
    for (const c of activeCarts) if (c.visible) n++;
    return n;
  }

  function getActiveGiftRidersCount(): number {
    if (analysisHideTraffic) return 0;
    let n = 0;
    for (const r of activeGiftRiders) if (r.visible) n++;
    return n;
  }

  function getActiveWalkersCount(): number {
    return !analysisHideTraffic && currentAltitude < 92 ? activeWalkers.length : 0;
  }

  function getOverlayCounts(): {
    segments: number;
    arrows: number;
    signalsEdgesTotal: number;
    signalsEdgesDrawn: number;
  } {
    return {
      segments: segMesh.count,
      arrows: arrowMesh.count,
      signalsEdgesTotal: lastSignalsEdgesTotal,
      signalsEdgesDrawn: lastSignalsEdgesDrawn,
    };
  }

  function getActiveCarts(): ActiveCartSnapshot[] {
    const out: ActiveCartSnapshot[] = [];
    for (let i = 0; i < activeCarts.length; i++) {
      const c = activeCarts[i]!;
      if (!c.visible) continue;
      out.push({
        id: c.trip.id,
        kind: "cart",
        runtimeId: c.runtimeId,
        daySpawned: c.daySpawned,
        good: c.trip.good,
        t: Math.round(c.t * 1000) / 1000,
        fromSeat: c.trip.fromSeat,
        toSeat: c.trip.toSeat,
        worldX: Math.round(c.worldX * 100) / 100,
        worldZ: Math.round(c.worldZ * 100) / 100,
        waitSec: Math.round(c.waitSec * 100) / 100,
      });
    }
    for (let i = 0; i < activeGiftRiders.length; i++) {
      const r = activeGiftRiders[i]!;
      if (!r.visible) continue;
      out.push({
        id: r.trip.id,
        kind: "rider",
        runtimeId: r.runtimeId,
        daySpawned: r.daySpawned,
        good: r.trip.good,
        t: Math.round(r.t * 1000) / 1000,
        fromSeat: r.trip.fromSeat,
        toSeat: r.trip.toSeat,
        worldX: Math.round(r.worldX * 100) / 100,
        worldZ: Math.round(r.worldZ * 100) / 100,
        waitSec: Math.round(r.waitSec * 100) / 100,
      });
    }
    return out;
  }

  function getCompletedCartTrips(): number {
    return completedTripsCount;
  }

  function getInstanceCount(): number {
    let dynamicUnits = 0;
    for (const p of cartPools.values()) {
      if (p.body.visible) dynamicUnits += p.body.count + (p.roof ? p.roof.count : 0);
    }
    if (giftRiderPool && giftRiderPool.body.visible) {
      dynamicUnits += giftRiderPool.body.count + (giftRiderPool.roof ? giftRiderPool.roof.count : 0);
    }
    for (const p of walkerPools.values()) {
      if (p.body.visible) dynamicUnits += p.body.count + (p.roof ? p.roof.count : 0);
    }
    return (
      (unifiedRoads ? (unifiedRoads.curbMesh.visible ? 5 : 3) : 0) +
      dynamicUnits +
      (contactShadowMesh.visible ? contactShadowMesh.count : 0) +
      (segMesh.visible ? segMesh.count : 0) +
      (arrowMesh.visible ? arrowMesh.count : 0) +
      (coverageMesh.visible ? coverageMesh.count : 0) +
      (brokenMesh.visible ? brokenMesh.count : 0) +
      (zoneRingMesh.visible ? zoneRingMesh.count : 0) +
      (sourceDiscMesh.visible ? sourceDiscMesh.count : 0) +
      (beaconPinMesh.visible ? beaconPinMesh.count : 0) +
      (selfDiamondMesh.visible ? selfDiamondMesh.count : 0)
    );
  }

  function dispose() {
    if (unifiedRoads) {
      unifiedRoads.dispose();
      unifiedRoads = null;
    }
    if (macroRoads) {
      macroRoads.dispose();
      macroRoads = null;
    }
    fallbackChassisGeo?.dispose();
    fallbackCargoGeo?.dispose();
    contactShadowGeo.dispose();
    contactShadowMat.dispose();
    segGeo.dispose();
    arrowGeo.dispose();
    coverageGeo.dispose();
    brokenGeo.dispose();
    ringGeo.dispose();
    zoneRingMat.dispose();
    sourceDiscGeo.dispose();
    sourceDiscMat.dispose();
    beaconPinGeo.dispose();
    selfDiamondGeo.dispose();
    rectOutlineGeo.dispose();
    vectorLineMat.dispose();
    selectedHexMat.dispose();
    hoveredHexMat.dispose();
    cartRingMesh.geometry.dispose();
    conduitRibbonGeo.dispose();
    conduitRibbonMat.dispose();
    conduitPulseGeo.dispose();
    conduitPulseMat.dispose();
    convoyLanternGeo.dispose();
    convoyLanternMat.dispose();
  }

  void (null as unknown as Material);

  return {
    group,
    rebuild,
    updateOverlay,
    setOverlayVisible,
    setAnalysisTrafficHidden,
    setHoveredHex,
    setLodAltitude,
    setMachineEraVisual,
    animate,
    pickCart,
    getActiveCartCount,
    getActiveGiftRidersCount,
    getActiveWalkersCount,
    getOverlayCounts,
    getActiveCarts,
    getCompletedCartTrips,
    getInstanceCount,
    dispose,
  };
}
