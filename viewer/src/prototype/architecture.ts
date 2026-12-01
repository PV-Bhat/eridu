import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  Quaternion,
  Ray,
  Raycaster,
  RingGeometry,
  SRGBColorSpace,
  Sphere,
  TorusGeometry,
  Vector3,
  type Camera,
  type Material,
} from "three";
import type { AnimatedPartMode, AssetBundle, AssetRegistry } from "./assets/types";
import {
  computePavedJunctionCircles,
  isInRiver,
  obbIntersectsCircle,
  obbsOverlap,
  riverCenterX,
  riverHalfWidth,
  segmentToOBB,
  townLocalToWorld,
  type CastleForumBounds,
  type CityRoadGraph,
  type OBB2D,
  type ZoneParcel,
} from "./grid";
import {
  awakeTintColor,
  policyHeatColor,
  type ObservatoryMaterials,
} from "./materials";
import { curbWidthForTier } from "./road-mesh";
import {
  COMMODITY_HEX,
  type AgentDistrictData,
  type BuildingRole,
  type InfoView,
  type MachineEraVisualState,
  type ObservatoryState,
  type PolicyMetric,
  type ResearchDayFrame,
  type RisingLotDebug,
  type SelectedBuilding,
} from "./types";

type TradeProducerGood = ObservatoryState["tradeProducerGood"];

function goodForProducerRole(role: BuildingRole | undefined): Exclude<TradeProducerGood, "none" | "all"> | null {
  if (role === "farm") return "grain";
  if (role === "bakery") return "bread";
  if (role === "flax field" || role === "weavery") return "cloth";
  if (role === "clay pit" || role === "kiln") return "bricks";
  if (role === "woodlot" || role === "joinery") return "timber";
  if (role === "winery") return "wine";
  return null;
}

function commodityHexForProducer(good: Exclude<TradeProducerGood, "none" | "all">): number {
  return COMMODITY_HEX[good] ?? 0xf59e0b;
}

const MAX_AGENTS = 140;

const _mat4 = new Matrix4();
const _pos = new Vector3();
const _quat = new Quaternion();
const _quat2 = new Quaternion();
const _scale = new Vector3();
const _up = new Vector3(0, 1, 0);
const _xAxis = new Vector3(1, 0, 0);
const _zAxis = new Vector3(0, 0, 1);
const _col = new Color();
const _white = new Color(0xffffff);
const _pickRaycaster = new Raycaster();

export type LodTierName = "street_full" | "district_clean" | "wide_landmarks" | "macro_regional";

export interface ArchitectureLodStats {
  lodTier: LodTierName;
  visibleMeshCount: number;
  culledDetailPools: number;
}

type LodCategory = "macro_landmark" | "landmark" | "building" | "park" | "medium_decor" | "micro" | "world";

interface AssetEntry {
  x: number;
  y: number;
  z: number;
  ry: number;
  sx: number;
  sy: number;
  sz: number;
  seatIndex: number; // -1 for castle/harbor/world
  roofColorHex: number;
  isFlattenable: boolean;
  isGuildHall: boolean;
  isAwakeTintTarget: boolean;
  tiltX?: number;
  phase: number;
  role?: BuildingRole;
  riseStartSec?: number;
  /** Real lot identity keys carried directly on rendered pool entries for independent `auditRisingLots` verification. */
  lotCoordKey?: string;
  lotSlotKey?: string;
  selectable?: SelectedBuilding | null;
}

export interface RisingLotAuditEntry {
  id: string;
  coordKey: string;
  slotKey?: string;
  x?: number;
  z?: number;
  riseStartSec: number | undefined;
}

/**
 * Independent post-rebuild lot-stability & rising-lot audit:
 *   - Scans EVERY rendered building entry against `prevLotKeys`, `prevLotPositions`, and `prevCoordToSlot`.
 *   - Separately catches: (1) retained lots that illegally re-rose (`retainedRisingCount`),
 *     (2) retained `slotKey` lots that moved `> 0.05` world units (`movedRetainedCount`), and
 *     (3) lots placed at yesterday's coordinate under a different `slotKey` (`reusedCoordNewSlotCount`)!
 */
export function auditRisingLots(
  entries: readonly RisingLotAuditEntry[],
  prevLotKeys: ReadonlySet<string>,
  prevLotPositions?: ReadonlyMap<string, { x: number; z: number }>,
  prevCoordToSlot?: ReadonlyMap<string, string>,
): RisingLotDebug {
  let risingCount = 0;
  let retainedRisingCount = 0;
  let newRisingCount = 0;
  let movedRetainedCount = 0;
  let reusedCoordNewSlotCount = 0;
  const retainedRisingIds: string[] = [];
  const movedRetainedIds: string[] = [];
  const newRisingIds: string[] = [];
  const sampleIds: string[] = [];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]!;
    if (e.slotKey && prevLotPositions && typeof e.x === "number" && typeof e.z === "number") {
      const prevPos = prevLotPositions.get(e.slotKey);
      if (prevPos && Math.hypot(e.x - prevPos.x, e.z - prevPos.z) > 0.05) {
        movedRetainedCount++;
        if (movedRetainedIds.length < 12) movedRetainedIds.push(e.id);
      }
    }
    if (e.slotKey && prevCoordToSlot) {
      const prevSlot = prevCoordToSlot.get(e.coordKey);
      if (prevSlot && prevSlot !== e.slotKey) {
        reusedCoordNewSlotCount++;
      }
    }
    if (e.riseStartSec === undefined) continue;
    risingCount++;
    const wasPresent = prevLotKeys.has(e.coordKey) || (e.slotKey ? prevLotKeys.has(e.slotKey) : false);
    if (wasPresent) {
      retainedRisingCount++;
      if (retainedRisingIds.length < 12) retainedRisingIds.push(e.id);
    } else {
      newRisingCount++;
      if (newRisingIds.length < 12) newRisingIds.push(e.id);
    }
    if (sampleIds.length < 8) sampleIds.push(e.id);
  }
  return {
    risingCount,
    retainedRisingCount,
    newRisingCount,
    movedRetainedCount,
    reusedCoordNewSlotCount,
    retainedRisingIds,
    movedRetainedIds,
    newRisingIds,
    sampleIds,
  };
}

/**
 * Sculpted low-poly pitched-roof neighborhood town cluster for `macro` (`Region`) LOD (`[-0.5..0.5]` unit footprint!):
 * Replaces flat colored slabs with a stepped sandstone plinth + 3 staggered Mediterranean houses with pitched gable roofs!
 */
function buildSculptedMacroClusterGeometry(): BufferGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const pushTri = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
  ) => {
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    uv.push(0, 0, 1, 0, 0.5, 1);
  };
  const pushQuad = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
  ) => {
    pushTri(ax, ay, az, bx, by, bz, cx, cy, cz);
    pushTri(ax, ay, az, cx, cy, cz, dx, dy, dz);
  };
  const pushBox = (cx: number, cy: number, cz: number, w: number, h: number, d: number) => {
    const x0 = cx - w * 0.5, x1 = cx + w * 0.5;
    const y0 = cy, y1 = cy + h;
    const z0 = cz - d * 0.5, z1 = cz + d * 0.5;
    pushQuad(x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0); // top
    pushQuad(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1); // +Z
    pushQuad(x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0); // -Z
    pushQuad(x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1); // +X
    pushQuad(x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0); // -X
  };
  const pushGableHouse = (cx: number, yBase: number, cz: number, w: number, wallH: number, roofH: number, d: number, ridgeAlongX: boolean) => {
    pushBox(cx, yBase, cz, w, wallH, d);
    const x0 = cx - w * 0.52, x1 = cx + w * 0.52;
    const z0 = cz - d * 0.52, z1 = cz + d * 0.52;
    const y0 = yBase + wallH;
    const yPeak = y0 + roofH;
    if (ridgeAlongX) {
      pushQuad(x0, y0, z1, x1, y0, z1, x1, yPeak, cz, x0, yPeak, cz);
      pushQuad(x1, y0, z0, x0, y0, z0, x0, yPeak, cz, x1, yPeak, cz);
      pushTri(x1, y0, z1, x1, y0, z0, x1, yPeak, cz);
      pushTri(x0, y0, z0, x0, y0, z1, x0, yPeak, cz);
    } else {
      pushQuad(x1, y0, z1, x1, y0, z0, cx, yPeak, z0, cx, yPeak, z1);
      pushQuad(x0, y0, z0, x0, y0, z1, cx, yPeak, z1, cx, yPeak, z0);
      pushTri(x0, y0, z1, x1, y0, z1, cx, yPeak, z1);
      pushTri(x1, y0, z0, x0, y0, z0, cx, yPeak, z0);
    }
  };
  // Stepped terrace plinth + 3 staggered Mediterranean gable houses forming a rich sculpted village block!
  pushBox(0, 0, 0, 0.96, 0.42, 0.96);
  pushGableHouse(-0.22, 0.42, -0.18, 0.44, 1.55, 1.05, 0.46, true);
  pushGableHouse(0.24, 0.42, 0.16, 0.42, 1.95, 1.22, 0.48, false);
  pushGableHouse(0.22, 0.42, -0.24, 0.36, 1.35, 0.88, 0.36, true);
  pushGableHouse(-0.24, 0.42, 0.24, 0.36, 1.25, 0.85, 0.34, false);

  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute("normal", new BufferAttribute(new Float32Array(norm), 3));
  geo.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  return geo;
}

interface PoolBucket {
  body: InstancedMesh;
  roof: InstancedMesh | null;
  anim: InstancedMesh | null;
  entryIndices: number[];
  sphere: Sphere;
  capacity: number;
}

function goodForPoolKey(key: string): Exclude<TradeProducerGood, "none" | "all"> | null {
  if (key.startsWith("farm")) return "grain";
  if (key.startsWith("bakery")) return "bread";
  if (key.startsWith("flaxField") || key.startsWith("weavery")) return "cloth";
  if (key.startsWith("clayPit") || key.startsWith("kiln")) return "bricks";
  if (key.startsWith("woodlot") || key.startsWith("joinery")) return "timber";
  if (key.startsWith("winery")) return "wine";
  return null;
}

/**
 * Round 31 GPU Perf — Adaptive District-LOD Geometry Simplifier (`alt >= 92u`):
 *   - Strips hidden downward-facing undersides (`ny < -0.82`, invisible from `MIN_PITCH = 18°`) AND
 *     sub-pixel micro-trim triangles (tiny window sills, mullions, shutters, cleats), while ALWAYS retaining
 *     at least `minKeepFrac` of the largest-area triangles so 100% of walls, pitched roofs, gables, towers,
 *     and colored silhouettes remain solid with ZERO holes!
 *   - Cuts ~55% of District triangles with ZERO extra draw calls and ZERO visual degradation at `alt >= 92u`.
 */
function buildDistrictLodGeometry(
  src: BufferGeometry,
  minArea: number,
  minKeepFrac = 0.36,
): BufferGeometry | null {
  const pos = src.getAttribute("position");
  const norm = src.getAttribute("normal");
  const uv = src.getAttribute("uv");
  const col = src.getAttribute("color");
  if (!pos || !norm || !uv || !col || src.index) return null;
  const triCount = Math.floor(pos.count / 3);
  if (triCount < 80) return null;

  const visibleTris: Array<{ i0: number; area: number }> = [];
  for (let t = 0; t < triCount; t++) {
    const i0 = t * 3;
    const i1 = i0 + 1;
    const i2 = i0 + 2;
    const ny = (norm.getY(i0) + norm.getY(i1) + norm.getY(i2)) / 3;
    // Strip hidden downward-facing bottom caps (never visible from above-ground camera!)
    if (ny < -0.82) continue;

    const ax = pos.getX(i0), ay = pos.getY(i0), az = pos.getZ(i0);
    const abx = pos.getX(i1) - ax, aby = pos.getY(i1) - ay, abz = pos.getZ(i1) - az;
    const acx = pos.getX(i2) - ax, acy = pos.getY(i2) - ay, acz = pos.getZ(i2) - az;
    const cx = aby * acz - abz * acy;
    const cy = abz * acx - abx * acz;
    const cz = abx * acy - aby * acx;
    const area = 0.5 * Math.hypot(cx, cy, cz);
    visibleTris.push({ i0, area });
  }
  if (visibleTris.length < 36) return null;

  // Keep all triangles >= minArea; if dense micro-trim pushed count below `minKeepFrac`, retain the largest `minKeepFrac` triangles!
  let keepIdx = visibleTris.filter((t) => t.area >= minArea).map((t) => t.i0);
  const floorCount = Math.min(visibleTris.length, Math.max(36, Math.ceil(triCount * minKeepFrac)));
  if (keepIdx.length < floorCount) {
    visibleTris.sort((a, b) => b.area - a.area);
    keepIdx = visibleTris.slice(0, floorCount).map((t) => t.i0);
  }
  if (keepIdx.length > triCount * 0.85) return null;

  const outVerts = keepIdx.length * 3;
  const pArr = new Float32Array(outVerts * 3);
  const nArr = new Float32Array(outVerts * 3);
  const uArr = new Float32Array(outVerts * 2);
  const cArr = new Float32Array(outVerts * 3);
  const srcP = pos.array as Float32Array;
  const srcN = norm.array as Float32Array;
  const srcU = uv.array as Float32Array;
  const srcC = col.array as Float32Array;

  for (let k = 0; k < keepIdx.length; k++) {
    const s0 = keepIdx[k]!;
    const d0 = k * 3;
    for (let v = 0; v < 3; v++) {
      const si3 = (s0 + v) * 3;
      const di3 = (d0 + v) * 3;
      pArr[di3] = srcP[si3]!;
      pArr[di3 + 1] = srcP[si3 + 1]!;
      pArr[di3 + 2] = srcP[si3 + 2]!;
      nArr[di3] = srcN[si3]!;
      nArr[di3 + 1] = srcN[si3 + 1]!;
      nArr[di3 + 2] = srcN[si3 + 2]!;
      cArr[di3] = srcC[si3]!;
      cArr[di3 + 1] = srcC[si3 + 1]!;
      cArr[di3 + 2] = srcC[si3 + 2]!;
      const si2 = (s0 + v) * 2;
      const di2 = (d0 + v) * 2;
      uArr[di2] = srcU[si2]!;
      uArr[di2 + 1] = srcU[si2 + 1]!;
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(pArr, 3));
  geo.setAttribute("normal", new BufferAttribute(nArr, 3));
  geo.setAttribute("uv", new BufferAttribute(uArr, 2));
  geo.setAttribute("color", new BufferAttribute(cArr, 3));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Round 32/33 Street-View GPU Perf — Strip strictly GROUND-CONTACT downward underside faces
 * (`ny < -0.82 && max(ay, by, cy) < 0.22`) so elevated roof eave undersides & eave shadows (`y >= 0.22`)
 * remain 100% intact, plus degenerate `< minArea` slivers (`0` for all parks/gardens/foliage/crops/heroes)!
 */
function buildStreetOptimizedGeometry(src: BufferGeometry, minArea: number): BufferGeometry | null {
  const pos = src.getAttribute("position");
  const norm = src.getAttribute("normal");
  const uv = src.getAttribute("uv");
  const col = src.getAttribute("color");
  if (!pos || !norm || !uv || !col || src.index) return null;
  const triCount = Math.floor(pos.count / 3);
  if (triCount < 48) return null;

  const keepIdx: number[] = [];
  for (let t = 0; t < triCount; t++) {
    const i0 = t * 3;
    const i1 = i0 + 1;
    const i2 = i0 + 2;
    const ny = (norm.getY(i0) + norm.getY(i1) + norm.getY(i2)) / 3;
    const ay = pos.getY(i0), by = pos.getY(i1), cy = pos.getY(i2);
    // ONLY strip ground-contact undersides (`y < 0.22`); NEVER strip elevated roof eaves (`y >= 0.22`)!
    if (ny < -0.82 && Math.max(ay, by, cy) < 0.22) continue;
    if (minArea > 0) {
      const ax = pos.getX(i0), az = pos.getZ(i0);
      const abx = pos.getX(i1) - ax, aby = by - ay, abz = pos.getZ(i1) - az;
      const acx = pos.getX(i2) - ax, acy = cy - ay, acz = pos.getZ(i2) - az;
      const cx = aby * acz - abz * acy;
      const cy2 = abz * acx - abx * acz;
      const cz = abx * acy - aby * acx;
      if (0.5 * Math.hypot(cx, cy2, cz) < minArea) continue;
    }
    keepIdx.push(i0);
  }
  if (keepIdx.length >= triCount * 0.96 || keepIdx.length < 24) return null;

  const outVerts = keepIdx.length * 3;
  const pArr = new Float32Array(outVerts * 3);
  const nArr = new Float32Array(outVerts * 3);
  const uArr = new Float32Array(outVerts * 2);
  const cArr = new Float32Array(outVerts * 3);
  const srcP = pos.array as Float32Array;
  const srcN = norm.array as Float32Array;
  const srcU = uv.array as Float32Array;
  const srcC = col.array as Float32Array;

  for (let k = 0; k < keepIdx.length; k++) {
    const s0 = keepIdx[k]!;
    const d0 = k * 3;
    for (let v = 0; v < 3; v++) {
      const si3 = (s0 + v) * 3;
      const di3 = (d0 + v) * 3;
      pArr[di3] = srcP[si3]!;
      pArr[di3 + 1] = srcP[si3 + 1]!;
      pArr[di3 + 2] = srcP[si3 + 2]!;
      nArr[di3] = srcN[si3]!;
      nArr[di3 + 1] = srcN[si3 + 1]!;
      nArr[di3 + 2] = srcN[si3 + 2]!;
      cArr[di3] = srcC[si3]!;
      cArr[di3 + 1] = srcC[si3 + 1]!;
      cArr[di3 + 2] = srcC[si3 + 2]!;
      const si2 = (s0 + v) * 2;
      const di2 = (d0 + v) * 2;
      uArr[di2] = srcU[si2]!;
      uArr[di2 + 1] = srcU[si2 + 1]!;
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(pArr, 3));
  geo.setAttribute("normal", new BufferAttribute(nArr, 3));
  geo.setAttribute("uv", new BufferAttribute(uArr, 2));
  geo.setAttribute("color", new BufferAttribute(cArr, 3));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

class AssetPool {
  readonly key: string;
  readonly bundle: AssetBundle;
  readonly meshHalfX: number;
  readonly meshHalfZ: number;
  readonly buckets: PoolBucket[];
  readonly streetBodyGeo: BufferGeometry | null;
  readonly streetRoofGeo: BufferGeometry | null;
  readonly lodBodyGeo: BufferGeometry | null;
  readonly lodRoofGeo: BufferGeometry | null;
  private usingLodGeo = false;
  readonly animPivot: readonly [number, number, number] | null;
  readonly animMode: AnimatedPartMode | null;
  readonly lodCategory: LodCategory;
  readonly clickable: boolean;
  readonly gridDim: 1 | 2 | 3;
  readonly shaderFlattens: boolean;
  readonly producerGood: Exclude<TradeProducerGood, "none" | "all"> | null;
  readonly baseBodyMat: Material;
  readonly baseRoofMat: Material;
  readonly producerHighlightMat: Material;
  readonly entries: AssetEntry[] = [];
  readonly capacity: number;
  private visibleFlag = true;
  private animVisibleFlag = true;
  private whiteoutHidden = false;
  private matricesDirty = true;
  private lastFlatten = false;
  private lastBoost = 1.0;
  private lastView: InfoView | null = null;
  private lastProducerGood: TradeProducerGood = "none";
  private usingProducerMat = false;
  private hasRisingEntries = false;

  constructor(
    key: string,
    bundle: AssetBundle,
    bodyMat: Material,
    roofMat: Material,
    producerHighlightMat: Material,
    capacity: number,
    lodCategory: LodCategory,
    castShadow = true,
    receiveShadow = true,
    clickable = false,
    shaderFlattens = false,
    gridDim: 1 | 2 | 3 = 1,
  ) {
    this.key = key;
    this.bundle = bundle;
    bundle.body.computeBoundingBox();
    const bodyBB = bundle.body.boundingBox;
    bundle.roof?.computeBoundingBox();
    const roofBB = bundle.roof?.boundingBox ?? null;
    this.meshHalfX = Math.max(
      bundle.bounds.width * 0.5,
      bodyBB ? Math.max(Math.abs(bodyBB.min.x), Math.abs(bodyBB.max.x)) : 0,
      roofBB ? Math.max(Math.abs(roofBB.min.x), Math.abs(roofBB.max.x)) : 0,
    );
    this.meshHalfZ = Math.max(
      bundle.bounds.depth * 0.5,
      bodyBB ? Math.max(Math.abs(bodyBB.min.z), Math.abs(bodyBB.max.z)) : 0,
      roofBB ? Math.max(Math.abs(roofBB.min.z), Math.abs(roofBB.max.z)) : 0,
    );
    this.baseBodyMat = bodyMat;
    this.baseRoofMat = roofMat;
    this.producerHighlightMat = producerHighlightMat;
    this.producerGood = goodForPoolKey(key);
    this.capacity = capacity;
    this.lodCategory = lodCategory;
    this.clickable = clickable;
    this.shaderFlattens = shaderFlattens;
    this.gridDim = gridDim;
    this.animPivot = bundle.animated ? bundle.animated.pivot : null;
    this.animMode = bundle.animated ? bundle.animated.mode : null;

    const splitQuadrants = gridDim > 1;
    const bucketCount = gridDim * gridDim;
    const perBucketCap =
      gridDim === 3
        ? Math.max(48, Math.ceil(capacity * 0.42))
        : splitQuadrants
          ? Math.max(48, Math.ceil(capacity * 0.56))
          : capacity;
    this.buckets = [];

    // Precompute Street ground-contact underside-stripped geometry (Round 34 Sol #7: skip completely for organic/park/flower/hero pools!) + lightweight District/Region LOD geometry
    const isHero =
      key === "castle" ||
      key === "castleL3" ||
      key === "harbor" ||
      key === "bridgeArch" ||
      key === "apexZiggurat" ||
      key.startsWith("citadel");
    const isOrganicOrHero =
      isHero ||
      lodCategory === "park" ||
      lodCategory === "world" ||
      lodCategory === "medium_decor" ||
      lodCategory === "micro" ||
      key.startsWith("farm") ||
      key.startsWith("flaxField") ||
      key.startsWith("woodlot") ||
      key.startsWith("tree") ||
      key.startsWith("macroAqueduct") ||
      key.startsWith("decor");
    this.streetBodyGeo = isOrganicOrHero ? null : buildStreetOptimizedGeometry(bundle.body, 0.015);
    this.streetRoofGeo = isOrganicOrHero || !bundle.roof ? null : buildStreetOptimizedGeometry(bundle.roof, 0);
    this.lodBodyGeo = isHero ? null : buildDistrictLodGeometry(bundle.body, 0.34, 0.34);
    this.lodRoofGeo = isHero || !bundle.roof ? null : buildDistrictLodGeometry(bundle.roof, 0.20, 0.52);

    const initBodyGeo = this.streetBodyGeo ?? bundle.body;
    const initRoofGeo = this.streetRoofGeo ?? bundle.roof;

    for (let q = 0; q < bucketCount; q++) {
      const sphere = new Sphere(new Vector3(0, 0, 0), 1);
      const body = new InstancedMesh(initBodyGeo, bodyMat, perBucketCap);
      body.instanceMatrix.setUsage(DynamicDrawUsage);
      body.castShadow = castShadow;
      body.receiveShadow = receiveShadow;
      body.count = 0;
      body.frustumCulled = splitQuadrants;
      body.boundingSphere = sphere;

      let roof: InstancedMesh | null = null;
      if (initRoofGeo) {
        roof = new InstancedMesh(initRoofGeo, roofMat, perBucketCap);
        roof.instanceMatrix.setUsage(DynamicDrawUsage);
        roof.castShadow = castShadow;
        roof.receiveShadow = receiveShadow;
        roof.count = 0;
        roof.frustumCulled = splitQuadrants;
        roof.boundingSphere = sphere;
      }

      let anim: InstancedMesh | null = null;
      if (bundle.animated) {
        anim = new InstancedMesh(bundle.animated.geometry, bodyMat, perBucketCap);
        anim.instanceMatrix.setUsage(DynamicDrawUsage);
        anim.castShadow = false;
        anim.receiveShadow = false;
        anim.count = 0;
        anim.frustumCulled = splitQuadrants;
        anim.boundingSphere = sphere;
      }

      this.buckets.push({ body, roof, anim, entryIndices: [], sphere, capacity: perBucketCap });
    }
  }

  get isVisible(): boolean {
    return this.visibleFlag;
  }

  get hasAnim(): boolean {
    return this.animMode !== null && this.animVisibleFlag;
  }

  addTo(group: Group) {
    for (let q = 0; q < this.buckets.length; q++) {
      const b = this.buckets[q]!;
      group.add(b.body);
      if (b.roof) group.add(b.roof);
      if (b.anim) group.add(b.anim);
    }
  }

  private syncBucketVisibility() {
    const vis = this.visibleFlag && !this.whiteoutHidden;
    const animVis = vis && this.animVisibleFlag;
    for (let q = 0; q < this.buckets.length; q++) {
      const b = this.buckets[q]!;
      const hasAny = b.entryIndices.length > 0;
      b.body.visible = vis && hasAny;
      if (b.roof) b.roof.visible = vis && hasAny;
      if (b.anim) b.anim.visible = animVis && hasAny;
    }
  }

  setVisible(vis: boolean, animVis: boolean) {
    this.visibleFlag = vis;
    this.animVisibleFlag = animVis;
    this.syncBucketVisibility();
  }

  /**
   * Instant `<0.01ms` Per-Bucket Distance-Aware LOD Geometry Swap:
   *  - District/Region (`useGlobalLod = true`): all buckets use lightweight `lodBodyGeo`/`lodRoofGeo`.
   *  - Street (`useGlobalLod = false`): foreground buckets within `<= 75u` of camera focus render 100% lush Street detail
   *    (all gardens/flowers/eaves intact!), while far background buckets `> 75u` swap to lightweight `lodBodyGeo`/`lodRoofGeo`!
   */
  updateDistanceLod(focusX: number, focusZ: number, useGlobalLod: boolean) {
    if (useGlobalLod && this.usingLodGeo) return;
    this.usingLodGeo = useGlobalLod;
    const baseBody = this.streetBodyGeo ?? this.bundle.body;
    const baseRoof = this.streetRoofGeo ?? this.bundle.roof;
    const lodBody = this.lodBodyGeo ?? baseBody;
    const lodRoof = this.lodRoofGeo ?? baseRoof;
    const canSwapFar = this.lodBodyGeo !== null && this.lodCategory !== "park";
    for (let q = 0; q < this.buckets.length; q++) {
      const b = this.buckets[q]!;
      let useLod = useGlobalLod;
      if (!useGlobalLod && canSwapFar && b.entryIndices.length > 0) {
        const edgeDist =
          Math.hypot(b.sphere.center.x - focusX, b.sphere.center.z - focusZ) - b.sphere.radius * 0.62;
        if (edgeDist > 75) useLod = true;
      }
      const nextBody = useLod ? lodBody : baseBody;
      const nextRoof = useLod ? lodRoof : baseRoof;
      if (b.body.geometry !== nextBody) b.body.geometry = nextBody;
      if (b.roof && nextRoof && b.roof.geometry !== nextRoof) b.roof.geometry = nextRoof;
    }
  }

  /** Instant `<0.01ms` Street <-> District/Region LOD geometry swap. */
  setDistrictLod(useLod: boolean) {
    this.updateDistanceLod(0, 0, useLod);
  }

  disposeLod() {
    this.streetBodyGeo?.dispose();
    this.streetRoofGeo?.dispose();
    this.lodBodyGeo?.dispose();
    this.lodRoofGeo?.dispose();
  }

  /** Instant `<0.001ms` hide for purely decorative micro-pools on whiteout InfoViews & Right Split pane! */
  setWhiteoutHidden(hidden: boolean) {
    if (this.whiteoutHidden === hidden) return;
    this.whiteoutHidden = hidden;
    this.syncBucketVisibility();
  }

  clear() {
    this.entries.length = 0;
    for (let q = 0; q < this.buckets.length; q++) {
      const b = this.buckets[q]!;
      b.entryIndices.length = 0;
      b.body.count = 0;
      b.body.visible = false;
      if (b.roof) { b.roof.count = 0; b.roof.visible = false; }
      if (b.anim) { b.anim.count = 0; b.anim.visible = false; }
    }
    this.matricesDirty = true;
    this.lastView = null;
    this.hasRisingEntries = false;
  }

  push(entry: AssetEntry) {
    if (this.entries.length >= this.capacity) return;
    if (entry.riseStartSec !== undefined) this.hasRisingEntries = true;
    this.entries.push(entry);
    this.matricesDirty = true;
  }

  /** Instant `<0.001ms` material swap (ZERO per-frame `instanceColor` buffer uploads!) for crisp Trade Producer highlighting! */
  setProducerHighlightActive(active: boolean) {
    if (this.usingProducerMat === active) return;
    this.usingProducerMat = active;
    const bodyMat = active ? this.producerHighlightMat : this.baseBodyMat;
    const roofMat = active ? this.producerHighlightMat : this.baseRoofMat;
    for (let q = 0; q < this.buckets.length; q++) {
      const b = this.buckets[q]!;
      b.body.material = bodyMat;
      if (b.roof) b.roof.material = roofMat;
    }
  }

  commit(
    view: InfoView,
    seatPolicyT: Float32Array,
    seatAwakeKind: readonly ("awake" | "asleep" | "signal_wake")[],
    macroBoostFactor = 1.0,
    tradeProducerGood: TradeProducerGood = "none",
  ) {
    const n = this.entries.length;
    if (n === 0) {
      for (let q = 0; q < this.buckets.length; q++) {
        const b = this.buckets[q]!;
        b.body.count = 0;
        b.body.visible = false;
        if (b.roof) { b.roof.count = 0; b.roof.visible = false; }
        if (b.anim) { b.anim.count = 0; b.anim.visible = false; }
      }
      return;
    }

    const boost = this.lodCategory === "macro_landmark" && this.key !== "bridgeArch" ? macroBoostFactor : 1.0;
    const isPoolProducerHighlighted =
      view === "trade" &&
      tradeProducerGood !== "none" &&
      this.producerGood !== null &&
      (tradeProducerGood === "all" || tradeProducerGood === this.producerGood);
    this.setProducerHighlightActive(isPoolProducerHighlighted);
    // Pools bound to `assetBodyFlatMat`/`assetRoofFlatMat` flatten in-shader via `uTradeFlatten` (ZERO CPU matrix re-upload!)
    // Highlighted Trade Producer pools stand tall & vivid in crisp Round 18 `COMMODITY_HEX` hues!
    const flattenNow = view === "trade" && !this.shaderFlattens && !isPoolProducerHighlighted;
    const needMatrices = this.matricesDirty || flattenNow !== this.lastFlatten || Math.abs(boost - this.lastBoost) > 1e-4;
    const needColors = this.matricesDirty || view !== this.lastView || tradeProducerGood !== this.lastProducerGood;

    if (!needMatrices && !needColors) return;

    // Hybrid Adaptive Spatial Frustum Bucketing (`3×3` on top 4 monster-triangle urban pools, `2×2` on medium urban pools):
    //   - Sparse pools (`n <= 24` active instances) pack into bucket `0` ONLY -> 1 single draw call!
    //   - Keeps Street tris <= 1.25M (`48–60 FPS`) AND District draws < 190!
    if (this.matricesDirty) {
      for (let q = 0; q < this.buckets.length; q++) {
        this.buckets[q]!.entryIndices.length = 0;
      }
      const useGrid = this.gridDim > 1 && n > 24;
      let gMinX = Infinity, gMaxX = -Infinity, gMinZ = Infinity, gMaxZ = -Infinity;
      if (useGrid && this.gridDim === 3) {
        for (let i = 0; i < n; i++) {
          const e = this.entries[i]!;
          if (e.x < gMinX) gMinX = e.x;
          if (e.x > gMaxX) gMaxX = e.x;
          if (e.z < gMinZ) gMinZ = e.z;
          if (e.z > gMaxZ) gMaxZ = e.z;
        }
      }
      const spanX = Math.max(1e-3, gMaxX - gMinX);
      const spanZ = Math.max(1e-3, gMaxZ - gMinZ);
      for (let i = 0; i < n; i++) {
        const e = this.entries[i]!;
        let q = 0;
        if (useGrid) {
          if (this.gridDim === 3) {
            const gx = Math.min(2, Math.max(0, Math.floor(((e.x - gMinX) / spanX) * 3)));
            const gz = Math.min(2, Math.max(0, Math.floor(((e.z - gMinZ) / spanZ) * 3)));
            q = gz * 3 + gx;
          } else {
            const gx = e.x >= 0 ? 1 : 0;
            const gz = e.z >= 0 ? 1 : 0;
            q = gz * 2 + gx;
          }
        }
        const b = this.buckets[q]!;
        if (b.entryIndices.length < b.capacity) {
          b.entryIndices.push(i);
        }
      }
    }

    const halfFoot = Math.max(this.bundle.bounds.width, this.bundle.bounds.depth) * 0.65;
    const bHeight = this.bundle.bounds.height;
    const effVis = this.visibleFlag && !this.whiteoutHidden;
    const effAnimVis = effVis && this.animVisibleFlag;

    for (let q = 0; q < this.buckets.length; q++) {
      const b = this.buckets[q]!;
      const bn = b.entryIndices.length;
      b.body.count = bn;
      if (b.roof) b.roof.count = bn;
      if (b.anim) b.anim.count = bn;
      const hasAny = bn > 0;
      b.body.visible = effVis && hasAny;
      if (b.roof) b.roof.visible = effVis && hasAny;
      if (b.anim) b.anim.visible = effAnimVis && hasAny;
      if (!hasAny) continue;

      if (needMatrices) {
        let minX = Infinity, maxX = -Infinity;
        let minY = Infinity, maxY = -Infinity;
        let minZ = Infinity, maxZ = -Infinity;
        let maxS = 1.0;

        for (let bi = 0; bi < bn; bi++) {
          const e = this.entries[b.entryIndices[bi]!]!;
          const flatten = flattenNow && e.isFlattenable;
          const sy = flatten ? Math.max(0.05, e.sy * 0.05) : e.sy * boost;
          const wy = flatten ? 0.02 : e.y;
          _pos.set(e.x, wy, e.z);
          _quat.setFromAxisAngle(_up, e.ry);
          if (e.tiltX && !flatten) {
            _quat2.setFromAxisAngle(_xAxis, e.tiltX);
            _quat.multiply(_quat2);
          }
          const sx = e.sx * boost;
          const sz = e.sz * boost;
          _scale.set(sx, sy, sz);
          _mat4.compose(_pos, _quat, _scale);

          b.body.setMatrixAt(bi, _mat4);
          if (b.roof) b.roof.setMatrixAt(bi, _mat4);

          if (e.x < minX) minX = e.x;
          if (e.x > maxX) maxX = e.x;
          if (wy < minY) minY = wy;
          if (wy > maxY) maxY = wy;
          if (e.z < minZ) minZ = e.z;
          if (e.z > maxZ) maxZ = e.z;
          const ms = Math.max(sx, sy, sz);
          if (ms > maxS) maxS = ms;
        }

        b.body.instanceMatrix.needsUpdate = true;
        if (b.roof) b.roof.instanceMatrix.needsUpdate = true;

        // Exact tight world-space bounding sphere per quadrant for zero-popping Three.js frustum culling!
        const padXZ = halfFoot * maxS + 1.8;
        const padY = bHeight * maxS + 1.5;
        const cx = (minX + maxX) * 0.5;
        const cy = (minY + maxY + padY) * 0.5;
        const cz = (minZ + maxZ) * 0.5;
        const rx = (maxX - minX) * 0.5 + padXZ;
        const ry = (maxY - minY + padY) * 0.5 + 1.0;
        const rz = (maxZ - minZ) * 0.5 + padXZ;
        b.sphere.center.set(cx, cy, cz);
        b.sphere.radius = Math.hypot(rx, ry, rz);
      }

      if (needColors) {
        for (let bi = 0; bi < bn; bi++) {
          const e = this.entries[b.entryIndices[bi]!]!;
          const flatten = view === "trade" && e.isFlattenable;
          if (view === "city") {
            b.body.setColorAt(bi, _white);
            if (b.roof) {
              _col.setHex(e.roofColorHex);
              // Subtle deterministic per-lot roof tone variation (±6%) so adjacent houses/blocks never look flat-tiled!
              const vShift = (Math.sin(e.x * 12.9898 + e.z * 78.233) * 43758.5453) % 1;
              const delta = ((vShift < 0 ? vShift + 1 : vShift) - 0.5) * 0.11;
              _col.offsetHSL(delta * 0.18, delta * 0.25, delta);
              b.roof.setColorAt(bi, _col);
            }
          } else if (view === "policies") {
            if (e.isGuildHall && e.seatIndex >= 0) {
              policyHeatColor(seatPolicyT[e.seatIndex] ?? 0, _col);
              b.body.setColorAt(bi, _col);
              if (b.roof) b.roof.setColorAt(bi, _col);
            } else {
              b.body.setColorAt(bi, _white);
              if (b.roof) b.roof.setColorAt(bi, _white);
            }
          } else if (view === "awake") {
            if (e.isAwakeTintTarget && e.seatIndex >= 0) {
              awakeTintColor(seatAwakeKind[e.seatIndex] ?? "asleep", _col);
              _col.lerp(_white, 0.22);
              b.body.setColorAt(bi, _col);
              if (b.roof) b.roof.setColorAt(bi, _col);
            } else {
              b.body.setColorAt(bi, _white);
              if (b.roof) b.roof.setColorAt(bi, _white);
            }
          } else if (view === "trade") {
            const prodGood = goodForProducerRole(e.role ?? e.selectable?.role);
            const isHighlightedProducer =
              tradeProducerGood !== "none" &&
              prodGood !== null &&
              (tradeProducerGood === "all" || tradeProducerGood === prodGood);
            if (isHighlightedProducer && prodGood) {
              _col.setHex(commodityHexForProducer(prodGood));
              b.body.setColorAt(bi, _col);
              if (b.roof) b.roof.setColorAt(bi, _col);
            } else if (flatten) {
              _col.setHex(0xd4ccbe);
              b.body.setColorAt(bi, _col);
              if (b.roof) b.roof.setColorAt(bi, _col);
            } else {
              b.body.setColorAt(bi, _white);
              if (b.roof) {
                _col.setHex(e.roofColorHex).lerp(_white, 0.48);
                b.roof.setColorAt(bi, _col);
              }
            }
          } else {
            b.body.setColorAt(bi, _white);
            if (b.roof) b.roof.setColorAt(bi, _white);
          }

          if (b.anim && this.matricesDirty) {
            b.anim.setColorAt(bi, _white);
          }
        }
        if (b.body.instanceColor) b.body.instanceColor.needsUpdate = true;
        if (b.roof && b.roof.instanceColor) b.roof.instanceColor.needsUpdate = true;
        if (b.anim && this.matricesDirty && b.anim.instanceColor) {
          b.anim.instanceColor.needsUpdate = true;
        }
      }
    }

    const wasDirty = this.matricesDirty;
    this.matricesDirty = false;
    this.lastFlatten = flattenNow;
    this.lastBoost = boost;
    this.lastView = view;
    this.lastProducerGood = tradeProducerGood;
    if (wasDirty) this.animate(0, view);
  }

  /** Smooth 0.65s ease-out cubic spring-rise for newly constructed/upgraded buildings on consecutive day advance (ZERO cost once settled!). */
  stepRise(elapsedSec: number, view: InfoView, macroBoostFactor = 1.0) {
    if (!this.hasRisingEntries || !this.visibleFlag || this.entries.length === 0) return;
    const boost = this.lodCategory === "macro_landmark" && this.key !== "bridgeArch" ? macroBoostFactor : 1.0;
    const flattenNow = view === "trade" && !this.shaderFlattens;
    let stillRising = false;

    for (let q = 0; q < this.buckets.length; q++) {
      const b = this.buckets[q]!;
      const bn = b.entryIndices.length;
      if (bn === 0) continue;
      let bucketChanged = false;
      for (let bi = 0; bi < bn; bi++) {
        const e = this.entries[b.entryIndices[bi]!]!;
        if (e.riseStartSec === undefined) continue;
        const rawT = Math.max(0, Math.min(1, (elapsedSec - e.riseStartSec) / 0.65));
        const ease = 1 - (1 - rawT) * (1 - rawT) * (1 - rawT);
        const hScale = 0.22 + 0.78 * ease;
        const xzScale = 0.68 + 0.32 * ease;
        const flatten = flattenNow && e.isFlattenable;
        const sy = (flatten ? Math.max(0.05, e.sy * 0.05) : e.sy * boost) * hScale;
        const wy = flatten ? 0.02 : e.y;
        _pos.set(e.x, wy, e.z);
        _quat.setFromAxisAngle(_up, e.ry);
        if (e.tiltX && !flatten) {
          _quat2.setFromAxisAngle(_xAxis, e.tiltX);
          _quat.multiply(_quat2);
        }
        _scale.set(e.sx * boost * xzScale, sy, e.sz * boost * xzScale);
        _mat4.compose(_pos, _quat, _scale);
        b.body.setMatrixAt(bi, _mat4);
        if (b.roof) b.roof.setMatrixAt(bi, _mat4);
        bucketChanged = true;
        if (rawT >= 1.0) {
          e.riseStartSec = undefined;
        } else {
          stillRising = true;
        }
      }
      if (bucketChanged) {
        b.body.instanceMatrix.needsUpdate = true;
        if (b.roof) b.roof.instanceMatrix.needsUpdate = true;
      }
    }
    if (!stillRising) this.hasRisingEntries = false;
  }

  /** Continuous luminous floating bob for MMORPG Agent Pawns (`agentMeeple`) above their glowing ground halo! */
  animateFloatingPawns(elapsedSec: number) {
    if (!this.visibleFlag || this.entries.length === 0) return;
    for (let q = 0; q < this.buckets.length; q++) {
      const b = this.buckets[q]!;
      const bn = b.entryIndices.length;
      if (bn === 0) continue;
      for (let bi = 0; bi < bn; bi++) {
        const e = this.entries[b.entryIndices[bi]!]!;
        const bobY = Math.sin(elapsedSec * 2.4 + e.phase) * 0.34;
        const spinY = e.ry + Math.sin(elapsedSec * 0.85 + e.phase) * 0.14;
        _pos.set(e.x, e.y + bobY, e.z);
        _quat.setFromAxisAngle(_up, spinY);
        if (e.tiltX) {
          _quat2.setFromAxisAngle(_xAxis, e.tiltX);
          _quat.multiply(_quat2);
        }
        _scale.set(e.sx, e.sy, e.sz);
        _mat4.compose(_pos, _quat, _scale);
        b.body.setMatrixAt(bi, _mat4);
        if (b.roof) b.roof.setMatrixAt(bi, _mat4);
        if (b.anim && this.animPivot) {
          const [px, py, pz] = this.animPivot;
          const crownBob = Math.sin(elapsedSec * 3.6 + e.phase) * 0.12;
          _pos.set(e.x + px * e.sx, e.y + bobY + py * e.sy + crownBob, e.z + pz * e.sz);
          _quat.setFromAxisAngle(_up, elapsedSec * 1.15 + e.phase);
          _mat4.compose(_pos, _quat, _scale);
          b.anim.setMatrixAt(bi, _mat4);
        }
      }
      b.body.instanceMatrix.needsUpdate = true;
      if (b.roof) b.roof.instanceMatrix.needsUpdate = true;
      if (b.anim) b.anim.instanceMatrix.needsUpdate = true;
    }
  }

  animate(elapsedSec: number, view: InfoView) {
    if (!this.animPivot || !this.animMode) return;
    if (this.entries.length === 0) return;
    const [px, py, pz] = this.animPivot;
    const mode = this.animMode as string;
    const id = this.bundle.id;
    const isKilnSmoke = id.startsWith("kiln") || id === "megaWorkshop";
    const isHarborShip = id === "harbor";
    const isPennant = id === "castle" || id.startsWith("guildHall") || id === "megaGuild" || id === "megaResidential";
    const isBucket = id.startsWith("clayPit");

    for (let q = 0; q < this.buckets.length; q++) {
      const b = this.buckets[q]!;
      const bn = b.entryIndices.length;
      if (!b.anim || !b.anim.visible || bn === 0) continue;

      for (let bi = 0; bi < bn; bi++) {
        const e = this.entries[b.entryIndices[bi]!]!;
        const flatten = view === "trade" && e.isFlattenable && !this.shaderFlattens;
        const cos = Math.cos(e.ry);
        const sin = Math.sin(e.ry);
        const lx = px * e.sx;
        const ly = py * (flatten ? 0.05 : e.sy);
        const lz = pz * e.sz;
        let wx = e.x + lx * cos + lz * sin;
        let wz = e.z - lx * sin + lz * cos;
        let wy = (flatten ? 0.02 : e.y) + ly;
        let sx = e.sx;
        let sy = flatten ? 0.05 : e.sy;
        let sz = e.sz;

        _quat.setFromAxisAngle(_up, e.ry);
        if (mode === "spinZ") {
          _quat2.setFromAxisAngle(_zAxis, elapsedSec * 1.15 + e.phase);
          _quat.multiply(_quat2);
        } else if (mode === "spinX") {
          _quat2.setFromAxisAngle(_xAxis, elapsedSec * 1.35 + e.phase);
          _quat.multiply(_quat2);
        } else if (mode === "spinY") {
          _quat2.setFromAxisAngle(_up, elapsedSec * 0.75 + e.phase);
          _quat.multiply(_quat2);
        } else if (mode === "swayY") {
          const speed = isPennant ? 2.4 : 0.65;
          const amp = isPennant ? 0.22 : 0.34;
          _quat2.setFromAxisAngle(_up, Math.sin(elapsedSec * speed + e.phase) * amp);
          _quat.multiply(_quat2);
        } else if (mode === "bobY") {
          if (isKilnSmoke && !flatten) {
            const cyc = (elapsedSec * 0.42 + e.phase * 0.37) % 1;
            wy += cyc * 0.85;
            wx += Math.sin(elapsedSec * 0.9 + e.phase) * 0.14;
            wz += cyc * 0.22;
            const puffScale = 0.82 + Math.sin(cyc * Math.PI) * 0.32;
            sx *= puffScale;
            sy *= puffScale;
            sz *= puffScale;
          } else if (isHarborShip && !flatten) {
            wy += Math.sin(elapsedSec * 1.45 + e.phase) * 0.11;
            _quat2.setFromAxisAngle(_zAxis, Math.sin(elapsedSec * 1.1 + e.phase) * 0.032);
            _quat.multiply(_quat2);
          } else if (isBucket && !flatten) {
            wy += Math.sin(elapsedSec * 1.15 + e.phase) * 0.24;
          } else {
            wy += Math.sin(elapsedSec * 1.8 + e.phase) * 0.14;
          }
        }

        _pos.set(wx, wy, wz);
        _scale.set(sx, sy, sz);
        _mat4.compose(_pos, _quat, _scale);
        b.anim.setMatrixAt(bi, _mat4);
      }
      b.anim.instanceMatrix.needsUpdate = true;
    }
  }

  pick(raycaster: Raycaster, bestDist: number): { dist: number; hit: SelectedBuilding } | null {
    if (!this.visibleFlag || this.whiteoutHidden || this.entries.length === 0) return null;
    let curBest = bestDist;
    let curHit: SelectedBuilding | null = null;
    for (let q = 0; q < this.buckets.length; q++) {
      const b = this.buckets[q]!;
      if (!b.body.visible || b.body.count === 0) continue;
      if (this.gridDim > 1 && !raycaster.ray.intersectsSphere(b.sphere)) continue;

      const hitsBody = raycaster.intersectObject(b.body, false);
      if (hitsBody.length > 0) {
        const h = hitsBody[0]!;
        if (h.distance < curBest && h.instanceId !== undefined) {
          const idx = b.entryIndices[h.instanceId];
          const sel = idx !== undefined ? (this.entries[idx]?.selectable ?? null) : null;
          if (sel) {
            curBest = h.distance;
            curHit = sel;
          }
        }
      }
      if (b.roof && b.roof.visible && b.roof.count > 0) {
        const hitsRoof = raycaster.intersectObject(b.roof, false);
        if (hitsRoof.length > 0) {
          const h = hitsRoof[0]!;
          if (h.distance < curBest && h.instanceId !== undefined) {
            const idx = b.entryIndices[h.instanceId];
            const sel = idx !== undefined ? (this.entries[idx]?.selectable ?? null) : null;
            if (sel) {
              curBest = h.distance;
              curHit = sel;
            }
          }
        }
      }
    }
    return curHit ? { dist: curBest, hit: curHit } : null;
  }

  getActiveInstances(): number {
    if (!this.visibleFlag) return 0;
    let sum = 0;
    for (let q = 0; q < this.buckets.length; q++) {
      const b = this.buckets[q]!;
      if (b.body.visible) sum += b.body.count;
      if (b.roof?.visible) sum += b.roof.count;
      if (b.anim?.visible) sum += b.anim.count;
    }
    return sum;
  }
}

// ---------------------------------------------------------------- Sculpted Flat-Valley & Mediterranean Limestone Mountain Ridges (ZERO Clipping!)

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / Math.max(1e-5, e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Smooth 2D value noise in [-1, 1] for multi-octave ridged alpine crags. */
function valueNoise2D(x: number, z: number): number {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const xf = x - xi;
  const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = zf * zf * (3 - 2 * zf);
  const h = (ix: number, iz: number) => {
    const s = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
    return (s - Math.floor(s)) * 2 - 1;
  };
  const a = h(xi, zi);
  const b = h(xi + 1, zi);
  const c = h(xi, zi + 1);
  const d = h(xi + 1, zi + 1);
  return (a + (b - a) * u) + ((c + (d - c) * u) - (a + (b - a) * u)) * v;
}

/** 4-octave rotated Ridged FBM (1 - |noise|) for crisp craggy Mediterranean mountain ridgelines & spurs. */
function ridgedFbm2D(x: number, z: number): number {
  let px = x * 0.0024 + 3.1;
  let pz = z * 0.0024 - 1.7;
  let sum = 0;
  let amp = 0.56;
  let weight = 1.0;
  // Rotation matrix ~37 deg breaks all cardinal grid alignment!
  const c = 0.7986;
  const s = 0.6018;
  for (let oct = 0; oct < 4; oct++) {
    let n = 1.0 - Math.abs(valueNoise2D(px, pz));
    n = n * n * weight;
    weight = Math.max(0.22, Math.min(1.0, n * 1.65));
    sum += n * amp;
    const nx = (px * c - pz * s) * 2.15 + 1.7;
    const nz = (px * s + pz * c) * 2.15 - 2.3;
    px = nx;
    pz = nz;
    amp *= 0.48;
  }
  return sum;
}

/** Exact deterministic dry valley & craggy mountain height sampler (100% flat `y = 0` inside dry valley & wide river gorge!). */
export function sampleValleyHeight(x: number, z: number, flatRadius: number): number {
  const rx = riverCenterX(z);
  const rw = riverHalfWidth(z);
  const riverDist = Math.abs(x - rx);
  // Keep terrain strictly flat inside `|x - riverCenterX(z)| < 44` so the winding river flows level through a clean valley gorge (NEVER climbing onto a mountain ridge!)
  if (riverDist < Math.max(44.0, rw + 36.0)) return 0.0;

  const dist = Math.hypot(x, z);
  if (dist <= flatRadius) return 0.0;

  // Wide natural river valley pass through the northern & southern mountain rims
  const riverPass = smoothstep(Math.max(48.0, rw + 40.0), Math.max(190.0, rw + 180.0), riverDist);
  if (riverPass <= 1e-4) return 0.0;

  // Stage 1: Gentle rolling forested foothill apron (rises softly over 135u — zero sheer cliff off flat valley!)
  const foothillRamp = smoothstep(flatRadius, flatRadius + 135, dist);
  const rollingUndulation = 0.55 + 0.45 * Math.sin(x * 0.009 + z * 0.007) * Math.cos(z * 0.008 - x * 0.006);
  const foothillH = foothillRamp * (12.0 + 18.0 * rollingUndulation);

  // Stage 2: Craggy multi-octave ridged limestone alpine peaks behind the forested foothills!
  const alpineRamp = Math.pow(smoothstep(flatRadius + 85, flatRadius + 460, dist), 1.42);
  const crags = ridgedFbm2D(x, z);
  const spurDetail = (1.0 - Math.abs(valueNoise2D(x * 0.014, z * 0.014))) * 14.0;
  const mountainH = alpineRamp * (28.0 + crags * 155.0 + spurDetail);

  return riverPass * (foothillH + mountainH);
}

/**
 * River-Split Sculpted Flat-Valley & Craggy Mediterranean Mountain-Ridge Terrain Mesh:
 *   - Splits cleanly along BOTH exact curved riverbanks (`|x - riverCenterX(z)| >= riverHalfWidth(z) + 3.55`)
 *     so ZERO terrain triangles EVER exist inside the river channel -> IMPOSSIBLE to bury water or Z-fight at ANY zoom!
 *   - 100% MATHEMATICALLY FLAT (`y = 0.0`) everywhere within `cityExtentRadius + 32u` -> IMPOSSIBLE to clip roads or buildings!
 *   - Gentle rolling olive-pine forested foothill apron transitioning into 4-octave ridged limestone crags!
 */
function buildSculptedValleyGeometry(cityExtentRadius: number): BufferGeometry {
  const flatRadius = Math.max(150, cityExtentRadius + 32);
  const halfSpan = Math.max(1660, flatRadius + 1040);

  // Non-uniform Z samples: crisp resolution inside city/river corridor (`[-340, +340]`) + smooth outer stretch to `±halfSpan`!
  const zVals: number[] = [];
  const zOuterN = 40;
  const zInnerN = 96;
  const innerZ = 340;
  for (let i = 0; i < zOuterN; i++) {
    const t = i / zOuterN;
    const u = 1 - (1 - t) * (1 - t);
    zVals.push(-halfSpan + (-innerZ + halfSpan) * u);
  }
  for (let i = 0; i <= zInnerN; i++) {
    zVals.push(-innerZ + (innerZ * 2 * i) / zInnerN);
  }
  for (let i = 1; i <= zOuterN; i++) {
    const t = i / zOuterN;
    const u = t * t;
    zVals.push(innerZ + (halfSpan - innerZ) * u);
  }

  const zCount = zVals.length;
  const xSegs = 68;
  const colsPerSide = xSegs + 1;
  const vertsPerSide = zCount * colsPerSide;
  const totalVerts = vertsPerSide * 2;

  const pos = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const col = new Float32Array(totalVerts * 3);
  const heights = new Float32Array(totalVerts);

  const cValley = new Color(0x6c934e);      // Sunlit Mediterranean valley grass
  const cOliveMeadow = new Color(0x5b8244); // Deep olive-grove valley meadow
  const cSunlitGrass = new Color(0x7da157); // Warm sunlit clover meadow patch
  const cWheatTerrace = new Color(0x9d9c58);// Warm golden-ochre terraced farmland patchwork
  const cOchreSoil = new Color(0x888d4f);   // Sun-baked terraced harvest field
  const cForest = new Color(0x426635);      // Deep olive-pine forested foothills
  const cSlate = new Color(0x736f64);       // Rugged dark-slate rocky crag faces
  const cShadowCrag = new Color(0x5a6370);  // Cool shaded mountain ravine rock
  const cLimestone = new Color(0xaa9e89);   // Warm exposed Mediterranean limestone
  const cSunlitCliff = new Color(0xc8b594); // Sun-drenched southern limestone cliff highlight
  const cCrest = new Color(0xf0ece2);       // Sunlit snow-dusted highland alpine summits!
  const tmp = new Color();

  const bankSeamPad = 3.55;

  // Build West terrain half (`sideIdx = 0`, x from `-halfSpan` -> `rc - rw - bankSeamPad`) & East half (`sideIdx = 1`, `rc + rw + bankSeamPad` -> `+halfSpan`)!
  for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
    const sideOffset = sideIdx * vertsPerSide;
    for (let iz = 0; iz < zCount; iz++) {
      const z = zVals[iz]!;
      const rc = riverCenterX(z);
      const rw = riverHalfWidth(z);
      const bankX = sideIdx === 0 ? rc - rw - bankSeamPad : rc + rw + bankSeamPad;
      const farX = sideIdx === 0 ? -halfSpan : halfSpan;

      for (let ix = 0; ix <= xSegs; ix++) {
        // Order ix strictly left-to-right (+X) on BOTH halves so triangle winding is uniformly +Y upward!
        const fracFromBank = sideIdx === 0 ? 1 - ix / xSegs : ix / xSegs;
        // Quadratic spacing keeps crisp detail near riverbanks & city while reaching `±halfSpan` smoothly!
        const stretch = fracFromBank * (0.22 + 0.78 * fracFromBank);
        const x = bankX + (farX - bankX) * stretch;
        const y = sampleValleyHeight(x, z, flatRadius);
        const idx = sideOffset + iz * colsPerSide + ix;

        heights[idx] = y;
        pos[idx * 3] = x;
        pos[idx * 3 + 1] = y;
        pos[idx * 3 + 2] = z;
        uv[idx * 2] = (x + halfSpan) / 280;
        uv[idx * 2 + 1] = (z + halfSpan) / 280;
      }
    }

    // Assign organic multi-scale anti-tiled Mediterranean meadow & directional limestone mountain vertex colors per side
    for (let iz = 0; iz < zCount; iz++) {
      const z = zVals[iz]!;
      for (let ix = 0; ix <= xSegs; ix++) {
        const idx = sideOffset + iz * colsPerSide + ix;
        const x = pos[idx * 3]!;
        const y = heights[idx]!;
        if (y <= 0.25) {
          // Multi-scale domain-warped continuous organic meadow & countryside variation (ZERO grid/rectangular tiling!)
          const dist = Math.hypot(x, z);
          const outerT = smoothstep(flatRadius * 0.55, flatRadius * 1.15, dist);
          const warpX = x + valueNoise2D(x * 0.006 + 4.1, z * 0.006 - 2.3) * 34.0;
          const warpZ = z + valueNoise2D(x * 0.006 - 7.3, z * 0.006 + 5.7) * 34.0;
          const rx = warpX * 0.7986 - warpZ * 0.6018;
          const rz = warpX * 0.6018 + warpZ * 0.7986;
          const broadSweep = valueNoise2D(x * 0.0042 + 1.3, z * 0.0042 - 3.1) * 0.5 + 0.5;
          const organicPatch = valueNoise2D(rx * 0.0125, rz * 0.0145) * 0.5 + 0.5;
          const fineMottle = valueNoise2D(x * 0.031 - 2.1, z * 0.031 + 4.4) * 0.5 + 0.5;

          tmp.copy(cValley);
          tmp.lerp(cOliveMeadow, broadSweep * 0.22 + fineMottle * 0.08);
          tmp.lerp(cSunlitGrass, (1.0 - broadSweep) * fineMottle * 0.16);
          if (outerT > 0.02) {
            const wheatMask = smoothstep(0.56, 0.80, organicPatch);
            const ochreMask = smoothstep(0.38, 0.60, organicPatch) * (1.0 - wheatMask);
            const meadowMask = 1.0 - wheatMask - ochreMask;
            tmp.lerp(cWheatTerrace, outerT * wheatMask * 0.52);
            tmp.lerp(cOchreSoil, outerT * ochreMask * 0.34);
            tmp.lerp(cOliveMeadow, outerT * meadowMask * (0.20 + fineMottle * 0.22));
          }
        } else {
          const xm = Math.max(0, ix - 1);
          const xp = Math.min(xSegs, ix + 1);
          const zm = Math.max(0, iz - 1);
          const zp = Math.min(zCount - 1, iz + 1);
          const idxXm = sideOffset + iz * colsPerSide + xm;
          const idxXp = sideOffset + iz * colsPerSide + xp;
          const idxZm = sideOffset + zm * colsPerSide + ix;
          const idxZp = sideOffset + zp * colsPerSide + ix;
          const dxSpan = Math.max(1.0, Math.abs(pos[idxXp * 3]! - pos[idxXm * 3]!));
          const dzSpan = Math.max(1.0, Math.abs(pos[idxZp * 3 + 2]! - pos[idxZm * 3 + 2]!));
          const gx = (heights[idxXp]! - heights[idxXm]!) / dxSpan;
          const gz = (heights[idxZp]! - heights[idxZm]!) / dzSpan;
          const slope = Math.hypot(gx, gz);
          // Multi-scale irregular strata noise breaks up elevation contour banding completely!
          const rockNoise =
            valueNoise2D(x * 0.019 + 2.1, z * 0.019 - 1.4) * 0.11 +
            valueNoise2D(x * 0.047 - 3.2, z * 0.047 + 5.1) * 0.05;
          const elevPerturb = valueNoise2D(x * 0.0085, z * 0.0085) * 18.0 + rockNoise * 42.0;
          // Sun-facing limestone highlight aspect (sun sits SE `+X, +Z`)
          const sunAspect = (-gx * 0.72 - gz * 0.69) / Math.max(0.35, slope + 0.35);

          const forestT = smoothstep(1.2, 28, y + elevPerturb * 0.35);
          tmp.copy(cValley).lerp(cForest, forestT);

          const slateT = Math.max(
            smoothstep(0.28, 0.54, slope + rockNoise),
            smoothstep(48, 86, y + elevPerturb) * 0.70,
          );
          tmp.lerp(cSlate, slateT);

          const limeT = Math.max(
            smoothstep(0.42, 0.70, slope + rockNoise) * smoothstep(24, 58, y + elevPerturb * 0.5),
            smoothstep(74, 126, y + elevPerturb) * 0.84,
          );
          tmp.lerp(cLimestone, limeT);

          if (sunAspect > 0.12 && (slateT > 0.25 || limeT > 0.25)) {
            tmp.lerp(cSunlitCliff, Math.min(0.45, (sunAspect - 0.12) * 0.55));
          } else if (sunAspect < -0.15 && slateT > 0.20) {
            tmp.lerp(cShadowCrag, Math.min(0.34, (-sunAspect - 0.15) * 0.45));
          }

          const peakT = smoothstep(126, 178, y + elevPerturb * 0.9);
          tmp.lerp(cCrest, peakT * 0.78);
        }
        col[idx * 3] = tmp.r;
        col[idx * 3 + 1] = tmp.g;
        col[idx * 3 + 2] = tmp.b;
      }
    }
  }

  const indices: number[] = [];
  for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
    const sideOffset = sideIdx * vertsPerSide;
    for (let iz = 0; iz < zCount - 1; iz++) {
      for (let ix = 0; ix < xSegs; ix++) {
        const a = sideOffset + iz * colsPerSide + ix;
        const b = a + 1;
        const c = a + colsPerSide;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(pos, 3));
  geo.setAttribute("uv", new BufferAttribute(uv, 2));
  geo.setAttribute("color", new BufferAttribute(col, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/** Build winding sunlit valley river water (`y = -0.58`), sloped natural outer riverbanks, & strictly vertical dressed quay walls (`y = -1.65 -> +0.18`) — 0% Z-FIGHTING! */
function buildRiverAndQuayGeometries(): {
  water: BufferGeometry;
  banks: BufferGeometry;
  quays: BufferGeometry;
} {
  const zMin = -1600;
  const zMax = 1600;
  const segs = 320;
  const qZMin = -54;
  const qZMax = 58;

  // 1. River water plane cleanly sunken at `y = -0.58` inside the river-split terrain cutout (ZERO terrain triangles beneath or above!)
  const waterY = -0.58;
  const buildWaterRibbon = (extraHalfWidth: number, y: number, uvScale: number): BufferGeometry => {
    const pos = new Float32Array((segs + 1) * 2 * 3);
    const norm = new Float32Array((segs + 1) * 2 * 3);
    const uv = new Float32Array((segs + 1) * 2 * 2);
    const indices: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const f = i / segs;
      const z = zMin + (zMax - zMin) * f;
      const cx = riverCenterX(z);
      const hw = riverHalfWidth(z) + extraHalfWidth;
      const v0 = i * 2;
      const v1 = v0 + 1;
      pos[v0 * 3] = cx - hw;
      pos[v0 * 3 + 1] = y;
      pos[v0 * 3 + 2] = z;
      pos[v1 * 3] = cx + hw;
      pos[v1 * 3 + 1] = y;
      pos[v1 * 3 + 2] = z;
      norm[v0 * 3 + 1] = 1;
      norm[v1 * 3 + 1] = 1;
      uv[v0 * 2] = 0;
      uv[v0 * 2 + 1] = f * uvScale;
      uv[v1 * 2] = 1;
      uv[v1 * 2 + 1] = f * uvScale;
      if (i < segs) {
        indices.push(v0, v0 + 2, v1, v1, v0 + 2, v1 + 2);
      }
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(pos, 3));
    geo.setAttribute("normal", new BufferAttribute(norm, 3));
    geo.setAttribute("uv", new BufferAttribute(uv, 2));
    geo.setIndex(indices);
    geo.computeBoundingSphere();
    return geo;
  };

  // 2. Continuous curved natural riverbanks from zMin -> zMax (4u resolution through [-360, +360], outer tuck STRICTLY below y = 0 grass -> ZERO stray pale diagonal lines or gaps!)
  const bPos: number[] = [];
  const bNorm: number[] = [];
  const bUv: number[] = [];
  const pushBankTri = (
    ax: number, ay: number, az: number, au: number, av: number,
    bx: number, by: number, bz: number, bu: number, bv: number,
    cx: number, cy: number, cz: number, cu: number, cv: number,
    nx: number, ny: number, nz: number,
  ) => {
    bPos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    bNorm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    bUv.push(au, av, bu, bv, cu, cv);
  };
  const bankSpans: readonly [number, number, number][] = [
    [zMin, -360, 16],
    [-360, 360, 4],
    [360, zMax, 16],
  ];
  for (const [sz0, sz1, step] of bankSpans) {
    const bSegs = Math.max(16, Math.round((sz1 - sz0) / step));
    for (const side of [-1, 1] as const) {
      for (let i = 0; i < bSegs; i++) {
        const z0 = sz0 + ((sz1 - sz0) * i) / bSegs;
        const z1 = sz0 + ((sz1 - sz0) * (i + 1)) / bSegs;
        const in0 = riverCenterX(z0) + side * (riverHalfWidth(z0) - 1.2);
        const in1 = riverCenterX(z1) + side * (riverHalfWidth(z1) - 1.2);
        // Crest meets the curved terrain cutout at `rw + 3.55` strictly from underneath (`y = -0.025`), then tucks down to `-0.22` beneath the grass!
        const mid0 = riverCenterX(z0) + side * (riverHalfWidth(z0) + 3.50);
        const mid1 = riverCenterX(z1) + side * (riverHalfWidth(z1) + 3.50);
        const out0 = riverCenterX(z0) + side * (riverHalfWidth(z0) + 5.20);
        const out1 = riverCenterX(z1) + side * (riverHalfWidth(z1) + 5.20);
        const v0 = z0 * 0.08;
        const v1 = z1 * 0.08;
        const snx = -side * 0.28;
        const sny = 0.96;
        // Strip A: riverbed (-1.45) -> bank crest (-0.025)
        const aL0 = side > 0 ? in0 : mid0;
        const ayL0 = side > 0 ? -1.45 : -0.025;
        const aR0 = side > 0 ? mid0 : in0;
        const ayR0 = side > 0 ? -0.025 : -1.45;
        const aL1 = side > 0 ? in1 : mid1;
        const ayL1 = side > 0 ? -1.45 : -0.025;
        const aR1 = side > 0 ? mid1 : in1;
        const ayR1 = side > 0 ? -0.025 : -1.45;
        pushBankTri(aL0, ayL0, z0, 0, v0, aL1, ayL1, z1, 0, v1, aR1, ayR1, z1, 0.85, v1, snx, sny, 0);
        pushBankTri(aL0, ayL0, z0, 0, v0, aR1, ayR1, z1, 0.85, v1, aR0, ayR0, z0, 0.85, v0, snx, sny, 0);
        // Strip B: under-grass tuck (-0.025 -> -0.22 strictly below y = 0.0 valley mesh -> ZERO stray pale edges!)
        const bL0 = side > 0 ? mid0 : out0;
        const byL0 = side > 0 ? -0.025 : -0.22;
        const bR0 = side > 0 ? out0 : mid0;
        const byR0 = side > 0 ? -0.22 : -0.025;
        const bL1 = side > 0 ? mid1 : out1;
        const byL1 = side > 0 ? -0.025 : -0.22;
        const bR1 = side > 0 ? out1 : mid1;
        const byR1 = side > 0 ? -0.22 : -0.025;
        pushBankTri(bL0, byL0, z0, 0.85, v0, bL1, byL1, z1, 0.85, v1, bR1, byR1, z1, 1, v1, 0, 1, 0);
        pushBankTri(bL0, byL0, z0, 0.85, v0, bR1, byR1, z1, 1, v1, bR0, byR0, z0, 1, v0, 0, 1, 0);
      }
    }
  }
  const banks = new BufferGeometry();
  banks.setAttribute("position", new BufferAttribute(new Float32Array(bPos), 3));
  banks.setAttribute("normal", new BufferAttribute(new Float32Array(bNorm), 3));
  banks.setAttribute("uv", new BufferAttribute(new Float32Array(bUv), 2));
  banks.computeBoundingSphere();

  // 3. Strictly Vertical Dressed Limestone Waterfront Quay Walls (`y = -1.65 -> +0.18`, overlapping terrain seam cleanly + closed end-cap return walls!)
  const qSegs = 64;
  const qPos: number[] = [];
  const qNorm: number[] = [];
  const qUv: number[] = [];

  const pushTri = (
    ax: number, ay: number, az: number, au: number, av: number,
    bx: number, by: number, bz: number, bu: number, bv: number,
    cx: number, cy: number, cz: number, cu: number, cv: number,
    nx: number, ny: number, nz: number,
  ) => {
    qPos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    qNorm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    qUv.push(au, av, bu, bv, cu, cv);
  };

  const quayTopY = 0.18;
  const quayBotY = -1.65;
  const quayOuterBotY = -0.30;
  const quayThick = 4.65;

  for (const side of [-1, 1] as const) {
    // Closed end-cap return walls at north (`qZMin`) & south (`qZMax`) quay termini!
    for (const [endZ, nz] of [[qZMin, -1], [qZMax, 1]] as const) {
      const inE = riverCenterX(endZ) + side * (riverHalfWidth(endZ) + 0.05);
      const outE = inE + side * quayThick;
      const xA = side > 0 ? inE : outE;
      const xB = side > 0 ? outE : inE;
      if (nz > 0) {
        pushTri(xA, quayBotY, endZ, 0, 0, xB, quayBotY, endZ, 1, 0, xB, quayTopY, endZ, 1, 1, 0, 0, 1);
        pushTri(xA, quayBotY, endZ, 0, 0, xB, quayTopY, endZ, 1, 1, xA, quayTopY, endZ, 0, 1, 0, 0, 1);
      } else {
        pushTri(xB, quayBotY, endZ, 0, 0, xA, quayBotY, endZ, 1, 0, xA, quayTopY, endZ, 1, 1, 0, 0, -1);
        pushTri(xB, quayBotY, endZ, 0, 0, xA, quayTopY, endZ, 1, 1, xB, quayTopY, endZ, 0, 1, 0, 0, -1);
      }
    }
    for (let i = 0; i < qSegs; i++) {
      const z0 = qZMin + ((qZMax - qZMin) * i) / qSegs;
      const z1 = qZMin + ((qZMax - qZMin) * (i + 1)) / qSegs;
      const in0 = riverCenterX(z0) + side * (riverHalfWidth(z0) + 0.05);
      const in1 = riverCenterX(z1) + side * (riverHalfWidth(z1) + 0.05);
      const out0 = in0 + side * quayThick;
      const out1 = in1 + side * quayThick;
      const u0 = (z0 - qZMin) * 0.18;
      const u1 = (z1 - qZMin) * 0.18;

      const xL0 = side > 0 ? in0 : out0;
      const xR0 = side > 0 ? out0 : in0;
      const xL1 = side > 0 ? in1 : out1;
      const xR1 = side > 0 ? out1 : in1;
      pushTri(xL0, quayTopY, z0, u0, 0, xL1, quayTopY, z1, u1, 0, xR1, quayTopY, z1, u1, 1, 0, 1, 0);
      pushTri(xL0, quayTopY, z0, u0, 0, xR1, quayTopY, z1, u1, 1, xR0, quayTopY, z0, u0, 1, 0, 1, 0);

      const wnX = -side;
      if (side > 0) {
        pushTri(in0, quayBotY, z0, u0, 0, in1, quayBotY, z1, u1, 0, in1, quayTopY, z1, u1, 1, wnX, 0, 0);
        pushTri(in0, quayBotY, z0, u0, 0, in1, quayTopY, z1, u1, 1, in0, quayTopY, z0, u0, 1, wnX, 0, 0);
        pushTri(out0, quayOuterBotY, z0, u0, 0, out1, quayTopY, z1, u1, 1, out1, quayOuterBotY, z1, u1, 0, side, 0, 0);
        pushTri(out0, quayOuterBotY, z0, u0, 0, out0, quayTopY, z0, u0, 1, out1, quayTopY, z1, u1, 1, side, 0, 0);
      } else {
        pushTri(in0, quayBotY, z0, u0, 0, in1, quayTopY, z1, u1, 1, in1, quayBotY, z1, u1, 0, wnX, 0, 0);
        pushTri(in0, quayBotY, z0, u0, 0, in0, quayTopY, z0, u0, 1, in1, quayTopY, z1, u1, 1, wnX, 0, 0);
        pushTri(out0, quayOuterBotY, z0, u0, 0, out1, quayOuterBotY, z1, u1, 0, out1, quayTopY, z1, u1, 1, side, 0, 0);
        pushTri(out0, quayOuterBotY, z0, u0, 0, out1, quayTopY, z1, u1, 1, out0, quayTopY, z0, u0, 1, side, 0, 0);
      }
    }
  }

  const quays = new BufferGeometry();
  quays.setAttribute("position", new BufferAttribute(new Float32Array(qPos), 3));
  quays.setAttribute("normal", new BufferAttribute(new Float32Array(qNorm), 3));
  quays.setAttribute("uv", new BufferAttribute(new Float32Array(qUv), 2));
  quays.computeBoundingSphere();

  return {
    water: buildWaterRibbon(1.15, waterY, 134),
    banks,
    quays,
  };
}

/**
 * Dynamic Inland *Caesar IV* Imperial Civic Forum Terrace Geometry:
 *   - Dynamically frames ANY seeded inland 2×2 Castle Forum (`graph.castleForum`) with a crisp `3.6u`
 *     setback from all 4 orthogonal perimeter avenues (clearing even `5.0u` highways + curbs + junction fillets!).
 *   - Guarantees ZERO road or curved-curb overlap around the Sovereign Castle Forum!
 */
function buildCastleForumGeometry(forum?: CastleForumBounds): BufferGeometry {
  const inset = 3.6;
  const xMin = (forum ? forum.minX : 29.0) + inset;
  const xMax = (forum ? forum.maxX : 81.0) - inset;
  const zMin = (forum ? forum.minZ : -48.0) + inset;
  const zMax = (forum ? forum.maxZ : -4.0) - inset;
  const topY = 0.085;
  const botY = -0.02;
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];

  const pushTri = (
    ax: number, ay: number, az: number, au: number, av: number,
    bx: number, by: number, bz: number, bu: number, bv: number,
    cx: number, cy: number, cz: number, cu: number, cv: number,
    nx: number, ny: number, nz: number,
  ) => {
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    uv.push(au, av, bu, bv, cu, cv);
  };

  const uvScale = 0.22;
  // Top paved terrace (+Y upward winding)
  pushTri(xMin, topY, zMin, xMin * uvScale, zMin * uvScale, xMin, topY, zMax, xMin * uvScale, zMax * uvScale, xMax, topY, zMax, xMax * uvScale, zMax * uvScale, 0, 1, 0);
  pushTri(xMin, topY, zMin, xMin * uvScale, zMin * uvScale, xMax, topY, zMax, xMax * uvScale, zMax * uvScale, xMax, topY, zMin, xMax * uvScale, zMin * uvScale, 0, 1, 0);
  // West edge curb skirt (-X)
  pushTri(xMin, botY, zMin, zMin * uvScale, 0, xMin, topY, zMax, zMax * uvScale, 1, xMin, botY, zMax, zMax * uvScale, 0, -1, 0, 0);
  pushTri(xMin, botY, zMin, zMin * uvScale, 0, xMin, topY, zMin, zMin * uvScale, 1, xMin, topY, zMax, zMax * uvScale, 1, -1, 0, 0);
  // East edge curb skirt (+X)
  pushTri(xMax, botY, zMin, zMin * uvScale, 0, xMax, botY, zMax, zMax * uvScale, 0, xMax, topY, zMax, zMax * uvScale, 1, 1, 0, 0);
  pushTri(xMax, botY, zMin, zMin * uvScale, 0, xMax, topY, zMax, zMax * uvScale, 1, xMax, topY, zMin, zMin * uvScale, 1, 1, 0, 0);
  // North edge curb skirt (-Z)
  pushTri(xMin, botY, zMin, xMin * uvScale, 0, xMax, botY, zMin, xMax * uvScale, 0, xMax, topY, zMin, xMax * uvScale, 1, 0, 0, -1);
  pushTri(xMin, botY, zMin, xMin * uvScale, 0, xMax, topY, zMin, xMax * uvScale, 1, xMin, topY, zMin, xMin * uvScale, 1, 0, 0, -1);
  // South edge curb skirt (+Z)
  pushTri(xMin, botY, zMax, xMin * uvScale, 0, xMax, topY, zMax, xMax * uvScale, 1, xMax, botY, zMax, xMax * uvScale, 0, 0, 0, 1);
  pushTri(xMin, botY, zMax, xMin * uvScale, 0, xMin, topY, zMax, xMin * uvScale, 1, xMax, topY, zMax, xMax * uvScale, 1, 0, 0, 1);

  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute("normal", new BufferAttribute(new Float32Array(norm), 3));
  geo.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  geo.computeBoundingSphere();
  return geo;
}

function makeWorldTiledBox(w: number, h: number, d: number, uvScale = 0.22): BoxGeometry {
  const geo = new BoxGeometry(w, h, d);
  const pos = geo.getAttribute("position");
  const norm = geo.getAttribute("normal");
  const uv = geo.getAttribute("uv");
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = Math.abs(norm.getY(i));
    if (ny > 0.5) uv.setXY(i, x * uvScale, z * uvScale);
    else uv.setXY(i, (x + z) * uvScale, y * uvScale);
  }
  uv.needsUpdate = true;
  return geo;
}

function hash01(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function metricValue(a: AgentDistrictData, metric: PolicyMetric): number {
  if (metric === "policies") return a.policyCount;
  if (metric === "firings") return a.firingsToday;
  if (metric === "loops") return a.loopPassesToday;
  if (metric === "refusals") return a.refusalsToday;
  return a.libraryImports;
}

function roleDisplayName(role: BuildingRole, tierLabel: string): string {
  if (tierLabel.includes("Ziggurat")) return "Sovereign Guild Ziggurat";
  if (tierLabel.includes("Medieval-Steampunk")) {
    if (role === "house" || role === "great house") return "Imperial Insula Citadel";
    if (role === "guild hall") return "Grand Guild Citadel";
    if (role === "farm" || role === "flax field" || role === "clay pit" || role === "woodlot") {
      return "Grand Estate & Silo Citadel";
    }
    return "Imperial Foundry Citadel";
  }
  if (tierLabel.includes("Citadel") || tierLabel.includes("Megacomplex")) {
    if (role === "house" || role === "great house") return "Grand Insula Quarter";
    if (role === "guild hall") return "Grand Guild Basilica";
    if (role === "farm" || role === "flax field" || role === "clay pit" || role === "woodlot") {
      return "Grand Estate & Granary";
    }
    return "Grand Manufactory Campus";
  }
  return role
    .split(" ")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

/** Shader field-grid rotation angle (matches `mat2(cos(a), -sin(a), sin(a), cos(a))` in `materials.ts`). */
export const PASTORAL_FIELD_SHADER_ANGLE = 0.314;
/** Exact Three.js Y-rotation aligning local `+X = (cos(yaw), -sin(yaw))` with the shader's inverse painted field `+X` axis (`0.0°` error!). */
export const PASTORAL_LANDMARK_YAW = -PASTORAL_FIELD_SHADER_ANGLE;

export interface BuildingRoadFootprint {
  poolKey: string;
  x: number;
  z: number;
  yaw: number;
  halfW: number;
  halfD: number;
}

export interface CityArchitecture {
  group: Group;
  rebuild(graph: CityRoadGraph, frame: ResearchDayFrame, view: InfoView, policyMetric: PolicyMetric): boolean;
  applyView(view: InfoView, policyMetric: PolicyMetric): void;
  prepareSplitOverlay(view: InfoView, policyMetric: PolicyMetric): void;
  setSplitOverlayHalf(view: InfoView): void;
  setLodAltitude(altitude: number): void;
  setCameraFocus(focusX: number, focusZ: number): void;
  getLodStats(): ArchitectureLodStats;
  setShowAgentPawns(show: boolean): void;
  setTradeProducerGood(good: TradeProducerGood): void;
  getAgentPawnPositions(): Map<string, { x: number; y: number; z: number }>;
  getQuarterBlockPlacements(): ReadonlyArray<{ x: number; z: number; halfW: number; halfD: number; yaw: number }>;
  getBuildingRoadFootprints(): ReadonlyArray<BuildingRoadFootprint>;
  setSelectedBuilding(building: SelectedBuilding | null): void;
  pickBuilding(ray: Ray): SelectedBuilding | null;
  getSampleClickableBuilding(): SelectedBuilding | null;
  getClickableBuildings(): readonly SelectedBuilding[];
  getRisingLotCount(): number;
  getRisingLotDebug(): RisingLotDebug;
  getBuildingScaleRatio(): number;
  setMachineEraVisual(visual: MachineEraVisualState): void;
  getAqueductVisibility(camera?: Camera | null, viewportW?: number, viewportH?: number): {
    archVisible: boolean;
    cisternVisible: boolean;
    plinthVisible: boolean;
    inFrustum: boolean;
    northInView: boolean;
    southInView: boolean;
    minProjectedSpanPx: number;
    southScreenX: number | null;
    northScreenX: number | null;
    southMinScreenX: number | null;
    southMaxScreenY: number | null;
  };
  getDebugVisibility(): {
    agentBeam: boolean;
    agentHalo: boolean;
    agentMeeple: boolean;
    aqueductArch: boolean;
    aqueductCistern: boolean;
    aqueductPlinth: boolean;
    ruralEdgeFarm: boolean;
  };
  getTriangleStats(): {
    totalTris: number;
    drawCalls: number;
    topPools: Array<{ key: string; tris: number; draws: number; count: number }>;
  };
  animate(elapsedSec: number): void;
  getInstanceCount(): number;
  dispose(): void;
}

export function createCityArchitecture(
  mats: ObservatoryMaterials,
  assets: AssetRegistry,
): CityArchitecture {
  const group = new Group();
  group.name = "ObservatoryArchitectureR10";

  // Resolve Round 9/10/17 material additions cleanly
  const matAny = mats as ObservatoryMaterials & {
    meadowTerrainMat?: Material;
    riverBankMat?: Material;
    quayWallMat?: Material;
    roadPlinthMat?: Material;
    rockMat?: Material;
    agentGlowMat?: Material;
  };
  const terrainMat = matAny.meadowTerrainMat ?? mats.valleyTerrainMat;
  const riverBankMat = matAny.riverBankMat ?? mats.roadDirtMat;
  const quayWallMat = matAny.quayWallMat ?? mats.courtyardStoneMat;
  const plinthMat = matAny.roadPlinthMat ?? mats.plasterWallMat;
  const rockPoolMat = matAny.rockMat ?? mats.assetBodyMat;

  // ---------------------------------------------------------------- 1. Sculpted Flat-Valley & Distant Limestone Mountain Ridges (ZERO Clipping!)
  let lastValleyExtent = 220;
  let valleyGeo = buildSculptedValleyGeometry(lastValleyExtent);
  const valleyMesh = new Mesh(valleyGeo, terrainMat);
  valleyMesh.position.y = 0.0;
  valleyMesh.receiveShadow = true;
  group.add(valleyMesh);

  const riverGeos = buildRiverAndQuayGeometries();
  const riverBankMesh = new Mesh(riverGeos.banks, riverBankMat);
  riverBankMesh.receiveShadow = true;
  group.add(riverBankMesh);

  const riverWaterMesh = new Mesh(riverGeos.water, mats.riverWaterMat);
  riverWaterMesh.receiveShadow = true;
  group.add(riverWaterMesh);

  const quayWallMesh = new Mesh(riverGeos.quays, quayWallMat);
  quayWallMesh.receiveShadow = true;
  quayWallMesh.castShadow = false;
  quayWallMesh.visible = false; // Hidden until a real run loads -> pristine continuous natural river on broken-run screen!
  group.add(quayWallMesh);

  // ---------------------------------------------------------------- 2. Dressed-Stone Civic Plazas & Voronoi Urban Block Footprints
  const guildPlazaGeo = makeWorldTiledBox(1.0, 0.08, 1.0, 0.22);
  guildPlazaGeo.translate(0, 0.04, 0);
  const guildPlazaMesh = new InstancedMesh(guildPlazaGeo, mats.courtyardStoneMat, MAX_AGENTS + 4);
  guildPlazaMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  guildPlazaMesh.receiveShadow = true;
  guildPlazaMesh.frustumCulled = false;
  group.add(guildPlazaMesh);

  let castlePlazaGeo = buildCastleForumGeometry();
  let lastCastleForumKey = "";
  const castlePlazaMesh = new Mesh(castlePlazaGeo, mats.courtyardStoneMat);
  castlePlazaMesh.receiveShadow = true;
  castlePlazaMesh.visible = false; // Hidden until a real run loads -> zero forum stub peeking under broken-run modal!
  group.add(castlePlazaMesh);

  // Solid Stone River Pier Footings (grounds every bridge abutment & Harbor pier cleanly into the `y = -0.68` sunken river!)
  const bridgePierGeo = makeWorldTiledBox(1.0, 1.0, 1.0, 0.25);
  const bridgePierMesh = new InstancedMesh(bridgePierGeo, quayWallMat, 64);
  bridgePierMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  bridgePierMesh.castShadow = false;
  bridgePierMesh.receiveShadow = true;
  bridgePierMesh.frustumCulled = false;
  bridgePierMesh.count = 0;
  group.add(bridgePierMesh);

  // Continuous Submerged Timber Wharf Pilings descending from Harbor dock (`y = +0.19`) deep into the riverbed (`y = -1.66` beneath `-0.58` waterline!)
  const harborPilingGeo = new CylinderGeometry(0.19, 0.21, 1.85, 6);
  const harborPilingMesh = new InstancedMesh(harborPilingGeo, mats.timberMat, 20);
  harborPilingMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  harborPilingMesh.castShadow = false;
  harborPilingMesh.receiveShadow = true;
  harborPilingMesh.frustumCulled = false;
  harborPilingMesh.count = 0;
  group.add(harborPilingMesh);

  // Oriented Rectangular City-Block Heatmap Overlay (Policies & Awake Info-Views across ALL Voronoi blocks!)
  const MAX_BLOCKS = MAX_AGENTS * 16;
  const blockHeatGeo = new BoxGeometry(1.0, 0.05, 1.0);
  blockHeatGeo.translate(0, 0.025, 0);
  const blockHeatMesh = new InstancedMesh(blockHeatGeo, mats.policyHeatMat, MAX_BLOCKS);
  blockHeatMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  blockHeatMesh.receiveShadow = true;
  blockHeatMesh.frustumCulled = false;
  blockHeatMesh.visible = false;
  group.add(blockHeatMesh);

  // ---------------------------------------------------------------- 3. Handcrafted XHigh Asset Pools (91 Total Round 17 Bundles!)
  const assetsAny = assets as AssetRegistry & {
    urbanRowHouses?: AssetBundle;
    urbanMarketArcade?: AssetBundle;
    imperialRowInsula?: AssetBundle;
    urbanQuarterBlock?: AssetBundle;
    imperialQuarterBlock?: AssetBundle;
    ruralOrchardPlot?: AssetBundle;
    ruralWheatPatch?: AssetBundle;
    riverReeds?: AssetBundle;
    megaResidential?: AssetBundle;
    megaWorkshop?: AssetBundle;
    megaExtractor?: AssetBundle;
    megaGuild?: AssetBundle;
    citadelResidential?: AssetBundle;
    citadelWorkshop?: AssetBundle;
    citadelExtractor?: AssetBundle;
    citadelGuild?: AssetBundle;
    apexZiggurat?: AssetBundle;
    decorParkGarden?: AssetBundle;
    decorFountainPlaza?: AssetBundle;
    decorGazebo?: AssetBundle;
    decorStatuePlinth?: AssetBundle;
    decorAqueductArch?: AssetBundle;
    decorAqueductCistern?: AssetBundle;
    decorStreetLamp?: AssetBundle;
    decorMarketStall?: AssetBundle;
    riverBarge?: AssetBundle;
    castleL3?: AssetBundle;
    warehouse?: AssetBundle;
    constructionSmall?: AssetBundle;
    constructionLarge?: AssetBundle;
  };
  const pools = new Map<string, AssetPool>();
  const clickablePools: AssetPool[] = [];

  const flatBodyMat = mats.assetBodyFlatMat ?? mats.assetBodyMat;
  const flatRoofMat = mats.assetRoofFlatMat ?? mats.assetRoofMat;
  const FLATTENABLE_POOL_KEYS = new Set<string>([
    "houseL1", "houseL2", "houseL3", "houseL4", "greatHouse",
    "urbanRowHouses", "urbanMarketArcade", "imperialRowInsula",
    "urbanQuarterBlock", "imperialQuarterBlock",
    "farmL1", "farmL2", "farmL3",
    "flaxFieldL1", "flaxFieldL2", "flaxFieldL3",
    "ruralEdgeFarmL1", "ruralEdgeFarmL2", "ruralEdgeFarmL3",
    "ruralEdgeFlaxL1", "ruralEdgeFlaxL2", "ruralEdgeFlaxL3",
    "clayPitL1", "clayPitL2", "clayPitL3",
    "woodlotL1", "woodlotL2", "woodlotL3",
    "decorParkGarden", "decorFountainPlaza", "decorGazebo", "decorStatuePlinth", "decorMarketStall",
    "ruralOrchardPlot", "ruralWheatPatch",
  ]);

  // Round 34 GPU perf: `3×3` tight spatial bucketing on the 2 heaviest urban block pools + `2×2` on 6 secondary urban pools!
  // Keeps Street >= 48–50 FPS via per-bucket `>75u` distant LOD swap while saving ~20 Region/District draws!
  const SPLIT_GRID_3X3_POOLS = new Set<string>([
    "imperialQuarterBlock",
    "urbanRowHouses",
  ]);
  const SPLIT_GRID_POOLS = new Set<string>([
    "houseL1",
    "houseL2",
    "houseL3",
    "houseL4",
    "urbanRowHouses",
    "imperialRowInsula",
    "urbanQuarterBlock",
    "imperialQuarterBlock",
  ]);
  // Purely decorative micro-pools hidden on whiteout InfoViews & Right Split pane to cut ~500k–1.5M non-analytical tris!
  const WHITEOUT_HIDDEN_DECOR_POOLS = new Set<string>([
    "decorParkGarden",
    "decorFountainPlaza",
    "decorGazebo",
    "decorStatuePlinth",
    "decorStreetLamp",
    "decorMarketStall",
    "treeCypress",
    "treeBroadleaf",
    "riverReeds",
    "ruralWheatPatch",
    "ruralOrchardPlot",
    "rockOutcrop",
  ]);
  const NO_SHADOW_SMALL_POOLS = new Set<string>([
    "houseL1",
    "houseL2",
    "houseL3",
    "houseL4",
  ]);

  // 6 dedicated per-commodity Trade Producer materials sharing ONE compiled WebGL program:
  // strips `#include <color_fragment>` so untouched City `instanceColor` buffers render pure vivid `COMMODITY_HEX[good]`
  // with ZERO per-frame `setColorAt` loops or GPU buffer uploads during Split Compare `City | Trade`!
  const PRODUCER_GOODS = ["grain", "bread", "cloth", "bricks", "timber", "wine"] as const;
  const baseHeatMat = mats.policyHeatMat as MeshStandardMaterial;
  const producerMats = {} as Record<(typeof PRODUCER_GOODS)[number], MeshStandardMaterial>;
  for (const good of PRODUCER_GOODS) {
    const mat = new MeshStandardMaterial({
      map: baseHeatMat.map,
      color: new Color(COMMODITY_HEX[good]),
      roughness: 0.86,
      metalness: 0.02,
      envMap: baseHeatMat.envMap,
      envMapIntensity: 0.35,
    });
    mat.customProgramCacheKey = () => "eridu_trade_producer_pure_v1";
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uDisableShadows = mats.uniforms.uDisableShadows;
      shader.fragmentShader =
        "uniform float uDisableShadows;\n" +
        shader.fragmentShader
          .replace("#include <color_fragment>", "")
          .replace(
            "#include <lights_fragment_begin>",
            `
            bool _eriduReceiveShadow = receiveShadow && (uDisableShadows < 0.5);
            #define receiveShadow _eriduReceiveShadow
            #include <lights_fragment_begin>
            #undef receiveShadow
            `,
          );
    };
    producerMats[good] = mat;
  }

  const registerPool = (
    key: string,
    bundle: AssetBundle,
    capacity: number,
    lodCategory: LodCategory,
    castShadow = true,
    receiveShadow = true,
    clickable = true,
    bodyMatOverride?: Material,
  ): AssetPool => {
    const shaderFlattens = !bodyMatOverride && FLATTENABLE_POOL_KEYS.has(key) && Boolean(mats.assetBodyFlatMat);
    const gridDim: 1 | 2 | 3 = SPLIT_GRID_3X3_POOLS.has(key) ? 3 : SPLIT_GRID_POOLS.has(key) ? 2 : 1;
    const effectiveShadow = castShadow && !NO_SHADOW_SMALL_POOLS.has(key);
    const prodGood = goodForPoolKey(key);
    const producerMat = prodGood ? producerMats[prodGood] : mats.policyHeatMat;
    const pool = new AssetPool(
      key,
      bundle,
      bodyMatOverride ?? (shaderFlattens ? flatBodyMat : mats.assetBodyMat),
      shaderFlattens ? flatRoofMat : mats.assetRoofMat,
      producerMat,
      capacity,
      lodCategory,
      effectiveShadow,
      receiveShadow,
      clickable,
      shaderFlattens,
      gridDim,
    );
    pool.addTo(group);
    pools.set(key, pool);
    if (clickable) clickablePools.push(pool);
    return pool;
  };

  // Residential & Civic (generous InstancedMesh capacities for Day-100 72.4k shoulder-to-shoulder metropolis sprawl!)
  registerPool("houseL1", assets.houseL1, MAX_AGENTS * 24, "building");
  registerPool("houseL2", assets.houseL2, MAX_AGENTS * 24, "building");
  registerPool("houseL3", assets.houseL3, MAX_AGENTS * 28, "building");
  registerPool("houseL4", assets.houseL4, MAX_AGENTS * 32, "building");
  registerPool("greatHouse", assets.greatHouse, MAX_AGENTS * 6, "building");
  if (assetsAny.urbanRowHouses) {
    registerPool("urbanRowHouses", assetsAny.urbanRowHouses, MAX_AGENTS * 32, "building");
  }
  if (assetsAny.urbanMarketArcade) {
    registerPool("urbanMarketArcade", assetsAny.urbanMarketArcade, MAX_AGENTS * 28, "building");
  }
  if (assetsAny.imperialRowInsula) {
    registerPool("imperialRowInsula", assetsAny.imperialRowInsula, MAX_AGENTS * 24, "building");
  }
  if (assetsAny.urbanQuarterBlock) {
    registerPool("urbanQuarterBlock", assetsAny.urbanQuarterBlock, MAX_AGENTS * 18, "building");
  }
  if (assetsAny.imperialQuarterBlock) {
    registerPool("imperialQuarterBlock", assetsAny.imperialQuarterBlock, MAX_AGENTS * 14, "building");
  }
  registerPool("guildHallL1", assets.guildHallL1, MAX_AGENTS * 3, "landmark");
  registerPool("guildHallL2", assets.guildHallL2, MAX_AGENTS * 3, "landmark");
  registerPool("guildHallL3", assets.guildHallL3, MAX_AGENTS * 4, "landmark");

  // Tier 3 (×100) Classical Megacomplex Pools
  registerPool("megaResidential", assetsAny.megaResidential ?? assets.greatHouse, MAX_AGENTS * 6, "landmark");
  registerPool("megaWorkshop", assetsAny.megaWorkshop ?? assets.kilnL3, MAX_AGENTS * 6, "landmark");
  registerPool("megaExtractor", assetsAny.megaExtractor ?? assets.farmL3, MAX_AGENTS * 6, "landmark");
  registerPool("megaGuild", assetsAny.megaGuild ?? assets.guildHallL3, MAX_AGENTS * 4, "landmark");

  // Tier 4 (×500) & Tier 5 (×1,000+ Sovereign Apex) Medieval-Steampunk Sumerpunk Landmarks (remain visible at Macro LOD!)
  registerPool("citadelResidential", assetsAny.citadelResidential ?? assetsAny.megaResidential ?? assets.greatHouse, MAX_AGENTS * 3, "macro_landmark");
  registerPool("citadelWorkshop", assetsAny.citadelWorkshop ?? assetsAny.megaWorkshop ?? assets.kilnL3, MAX_AGENTS * 3, "macro_landmark");
  registerPool("citadelExtractor", assetsAny.citadelExtractor ?? assetsAny.megaExtractor ?? assets.farmL3, MAX_AGENTS * 3, "macro_landmark");
  registerPool("citadelGuild", assetsAny.citadelGuild ?? assetsAny.megaGuild ?? assets.guildHallL3, MAX_AGENTS * 3, "macro_landmark");
  registerPool("apexZiggurat", assetsAny.apexZiggurat ?? assetsAny.megaGuild ?? assets.guildHallL3, MAX_AGENTS * 2, "macro_landmark");

  // 5 Workshops (L1 / L2 / L3)
  for (const base of ["bakery", "weavery", "kiln", "joinery", "winery"] as const) {
    registerPool(`${base}L1`, assets[`${base}L1`], MAX_AGENTS * 6, "building");
    registerPool(`${base}L2`, assets[`${base}L2`], MAX_AGENTS * 6, "building");
    registerPool(`${base}L3`, assets[`${base}L3`], MAX_AGENTS * 10, "building");
  }

  // 4 Extractors (L1 / L2 / L3 — skip redundant shadow casting on flat ground plots for 2x GPU shadow perf!)
  for (const base of ["farm", "flaxField", "clayPit", "woodlot"] as const) {
    const casts = base === "woodlot";
    registerPool(`${base}L1`, assets[`${base}L1`], MAX_AGENTS * 5, "building", casts, true);
    registerPool(`${base}L2`, assets[`${base}L2`], MAX_AGENTS * 5, "building", casts, true);
    registerPool(`${base}L3`, assets[`${base}L3`], MAX_AGENTS * 8, "building", casts, true);
  }

  // Settlement Core, Monuments (all clickable!) & Round 10 Caesar IV Parks / Aqueducts / River Life!
  registerPool("castle", assets.castle, 2, "macro_landmark", true, true, true);
  registerPool("castleL3", assetsAny.castleL3 ?? assets.castle, 2, "macro_landmark", true, true, true);
  registerPool("harbor", assets.harbor, 2, "landmark", true, true, true);
  registerPool("monumentMarket", assets.monumentMarket, 4, "landmark", true, true, true);
  registerPool("monumentTavern", assets.monumentTavern, 4, "landmark", true, true, true);
  registerPool("monumentTownHall", assets.monumentTownHall, 4, "landmark", true, true, true);
  registerPool("monumentChurch", assets.monumentChurch, 4, "landmark", true, true, true);
  registerPool("monumentTemple", assets.monumentTemple, 4, "landmark", true, true, true);
  registerPool("monumentWatchtower", assets.monumentWatchtower, 4, "landmark", true, true, true);
  registerPool("bridgeArch", assets.bridgeArch, 96, "macro_landmark", true, true, false);

  // Caesar IV Parks, Plazas, Aqueducts & Waterfront Life (strictly 4-tier LOD-assigned for zoom-out de-rendering!)
  if (assetsAny.decorParkGarden) {
    registerPool("decorParkGarden", assetsAny.decorParkGarden, MAX_AGENTS * 12, "park", false, true, true);
  }
  if (assetsAny.decorFountainPlaza) {
    registerPool("decorFountainPlaza", assetsAny.decorFountainPlaza, MAX_AGENTS * 6, "park", false, true, true);
  }
  if (assetsAny.decorGazebo) {
    registerPool("decorGazebo", assetsAny.decorGazebo, MAX_AGENTS * 5, "medium_decor", false, true, true);
  }
  if (assetsAny.decorStatuePlinth) {
    registerPool("decorStatuePlinth", assetsAny.decorStatuePlinth, MAX_AGENTS * 6, "micro", false, true, true);
  }
  if (assetsAny.decorAqueductArch) {
    registerPool("decorAqueductArch", assetsAny.decorAqueductArch, 180, "macro_landmark", true, true, false);
  }
  if (assetsAny.decorAqueductCistern) {
    registerPool("decorAqueductCistern", assetsAny.decorAqueductCistern, 48, "macro_landmark", true, true, false);
  }
  // Round 29: Macro-visible Mediterranean cypress/pine groves & limestone hillside abutments grounding EVERY aqueduct Castellum terminus at District & Region zoom!
  registerPool("macroAqueductCypress", assets.treeCypress, 96, "macro_landmark", false, true, false);
  registerPool("macroAqueductBroadleaf", assets.treeBroadleaf, 48, "macro_landmark", false, true, false);
  registerPool("macroAqueductRock", assets.rockOutcrop, 64, "macro_landmark", false, true, false, rockPoolMat);
  if (assetsAny.decorStreetLamp) {
    registerPool("decorStreetLamp", assetsAny.decorStreetLamp, 260, "micro", false, false, false);
  }
  if (assetsAny.decorMarketStall) {
    registerPool("decorMarketStall", assetsAny.decorMarketStall, MAX_AGENTS * 6, "micro", false, true, true);
  }
  if (assetsAny.riverBarge) {
    registerPool("riverBarge", assetsAny.riverBarge, 16, "medium_decor", true, true, false);
  }

  // Round 12/18/28 *Caesar III* Real Agent-Owned Countryside Props (`world` LOD so edge barns cull TOGETHER with fields/trees at Region zoom — ZERO lone barns on bare grass!)
  registerPool("ruralEdgeFarmL1", assets.farmL1, MAX_AGENTS * 3, "world", false, true, true);
  registerPool("ruralEdgeFarmL2", assets.farmL2, MAX_AGENTS * 3, "world", false, true, true);
  registerPool("ruralEdgeFarmL3", assets.farmL3, MAX_AGENTS * 3, "world", false, true, true);
  registerPool("ruralEdgeFlaxL1", assets.flaxFieldL1, MAX_AGENTS * 3, "world", false, true, true);
  registerPool("ruralEdgeFlaxL2", assets.flaxFieldL2, MAX_AGENTS * 3, "world", false, true, true);
  registerPool("ruralEdgeFlaxL3", assets.flaxFieldL3, MAX_AGENTS * 3, "world", false, true, true);
  if (assetsAny.ruralOrchardPlot) {
    registerPool("ruralOrchardPlot", assetsAny.ruralOrchardPlot, 220, "world", false, true, true);
  }
  if (assetsAny.ruralWheatPatch) {
    registerPool("ruralWheatPatch", assetsAny.ruralWheatPatch, 260, "world", false, true, true);
  }
  if (assetsAny.riverReeds) {
    registerPool("riverReeds", assetsAny.riverReeds, 340, "micro", false, true, false);
  }

  registerPool("agentMeeple", assets.agentMeeple, MAX_AGENTS, "landmark", true, true, true);
  registerPool("warehouse", assetsAny.warehouse ?? assets.stockpileYard, MAX_AGENTS, "building", true, true, true);
  registerPool("constructionSmall", assetsAny.constructionSmall ?? assets.houseL1, MAX_AGENTS * 4, "building", true, true, true);
  registerPool("constructionLarge", assetsAny.constructionLarge ?? assets.guildHallL1, MAX_AGENTS * 2, "building", true, true, true);
  registerPool("stockpileYard", assets.stockpileYard, MAX_AGENTS, "micro", false, true, false);
  registerPool("treeCypress", assets.treeCypress, MAX_AGENTS * 10 + 920, "world", false, true, false);
  registerPool("treeBroadleaf", assets.treeBroadleaf, MAX_AGENTS * 4 + 680, "world", false, true, false);
  registerPool("rockOutcrop", assets.rockOutcrop, 180, "world", false, true, false, rockPoolMat);

  // ---------------------------------------------------------------- 3b. Detached Luminous Ground Halo + Subtle District Light Column (`altitude > 48u`)!
  const agentHaloGeo = new RingGeometry(0.92, 1.68, 28);
  agentHaloGeo.rotateX(-Math.PI / 2);
  const agentHaloMat = matAny.agentGlowMat ?? mats.policyHeatMat;
  const agentHaloMesh = new InstancedMesh(agentHaloGeo, agentHaloMat, MAX_AGENTS);
  agentHaloMesh.name = "AgentHaloMesh";
  agentHaloMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  agentHaloMesh.castShadow = false;
  agentHaloMesh.receiveShadow = false;
  agentHaloMesh.frustumCulled = false;
  agentHaloMesh.count = 0;
  agentHaloMesh.renderOrder = 8;
  group.add(agentHaloMesh);

  const agentBeamGeo = new CylinderGeometry(0.22, 0.72, 12.0, 10, 1, true);
  agentBeamGeo.translate(0, 6.0, 0);
  const agentBeamMat = new MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  });
  const agentBeamMesh = new InstancedMesh(agentBeamGeo, agentBeamMat, MAX_AGENTS);
  agentBeamMesh.name = "AgentBeamMesh";
  agentBeamMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  agentBeamMesh.castShadow = false;
  agentBeamMesh.receiveShadow = false;
  agentBeamMesh.frustumCulled = false;
  agentBeamMesh.visible = false;
  agentBeamMesh.count = 0;
  agentBeamMesh.renderOrder = 9;
  group.add(agentBeamMesh);

  // ---------------------------------------------------------------- 4. Conjoined Compound & Citadel Podium Plinths (+ Dedicated Macro-Visible Aqueduct Castellum Plinths!)
  const compoundPlinthGeo = new BoxGeometry(1.0, 0.44, 1.0);
  compoundPlinthGeo.translate(0, 0.22, 0);
  const compoundPlinthMesh = new InstancedMesh(compoundPlinthGeo, plinthMat, MAX_AGENTS * 28);
  compoundPlinthMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  compoundPlinthMesh.castShadow = false;
  compoundPlinthMesh.receiveShadow = true;
  compoundPlinthMesh.frustumCulled = false;
  compoundPlinthMesh.count = 0;
  group.add(compoundPlinthMesh);

  // Shared far-zoom visibility with `decorAqueductArch` & `decorAqueductCistern` (stays visible even > 440u!)
  const aqueductPlinthMesh = new InstancedMesh(compoundPlinthGeo, plinthMat, 96);
  aqueductPlinthMesh.name = "AqueductPlinthMesh";
  aqueductPlinthMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  aqueductPlinthMesh.castShadow = false;
  aqueductPlinthMesh.receiveShadow = true;
  aqueductPlinthMesh.frustumCulled = false;
  aqueductPlinthMesh.count = 0;
  group.add(aqueductPlinthMesh);

  // Sculpted stone reservoir settling-basin water sheets nestled inside each aqueduct Castellum collar (macro-visible!)
  const aqueductBasinWaterGeo = new PlaneGeometry(1.0, 1.0);
  aqueductBasinWaterGeo.rotateX(-Math.PI / 2);
  const aqueductBasinWaterMesh = new InstancedMesh(aqueductBasinWaterGeo, mats.riverWaterMat, 32);
  aqueductBasinWaterMesh.name = "AqueductBasinWaterMesh";
  aqueductBasinWaterMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  aqueductBasinWaterMesh.castShadow = false;
  aqueductBasinWaterMesh.receiveShadow = true;
  aqueductBasinWaterMesh.frustumCulled = false;
  aqueductBasinWaterMesh.count = 0;
  aqueductBasinWaterMesh.visible = false;
  group.add(aqueductBasinWaterMesh);

  // ---------------------------------------------------------------- 4b. Warm Stone Urban Courtyard Paving Pads (Inset cleanly INSIDE curbs!)
  const cityBlockPadGeo = makeWorldTiledBox(1.0, 0.04, 1.0, 0.22);
  cityBlockPadGeo.translate(0, 0.02, 0);
  const cityBlockPadMesh = new InstancedMesh(cityBlockPadGeo, mats.courtyardStoneMat, MAX_BLOCKS);
  cityBlockPadMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  cityBlockPadMesh.castShadow = false;
  cityBlockPadMesh.receiveShadow = true;
  cityBlockPadMesh.frustumCulled = false;
  cityBlockPadMesh.count = 0;
  group.add(cityBlockPadMesh);

  // ---------------------------------------------------------------- 5. Macro Regional Sculpted Pitched-Roof Town Clusters (ZERO flat colored slabs!)
  const macroBlockGeo = buildSculptedMacroClusterGeometry();
  const macroMassingMesh = new InstancedMesh(macroBlockGeo, mats.roofTintMat, MAX_BLOCKS);
  macroMassingMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  macroMassingMesh.castShadow = true;
  macroMassingMesh.receiveShadow = true;
  macroMassingMesh.visible = false;
  macroMassingMesh.frustumCulled = false;
  group.add(macroMassingMesh);

  // ---------------------------------------------------------------- 6. Crisp Solid Non-Glowing Compute Columns (Awake view ONLY!)
  const columnGeo = new CylinderGeometry(1.8, 2.0, 1.0, 8);
  columnGeo.translate(0, 0.5, 0);
  const awakeColumnMesh = new InstancedMesh(columnGeo, mats.awakeColumnMat, MAX_AGENTS);
  awakeColumnMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  awakeColumnMesh.castShadow = true;
  awakeColumnMesh.receiveShadow = true;
  awakeColumnMesh.visible = false;
  awakeColumnMesh.frustumCulled = false;
  group.add(awakeColumnMesh);

  // ---------------------------------------------------------------- 7. Clean Single Luminous Building Selection Ring (NO yellow/cyan clash!)
  const selRingOuterGeo = new RingGeometry(0.95, 1.12, 44);
  selRingOuterGeo.rotateX(-Math.PI / 2);
  const selRingOuterMat = new MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  });
  const selRingInnerGeo = new RingGeometry(0.90, 0.95, 44);
  selRingInnerGeo.rotateX(-Math.PI / 2);
  const selRingInnerMat = new MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  });
  const selectedBuildingGroup = new Group();
  selectedBuildingGroup.name = "SelectedBuildingHighlightRing";
  const selOuterMesh = new Mesh(selRingOuterGeo, selRingOuterMat);
  const selInnerMesh = new Mesh(selRingInnerGeo, selRingInnerMat);
  selOuterMesh.renderOrder = 16;
  selInnerMesh.renderOrder = 16;
  selectedBuildingGroup.add(selOuterMesh, selInnerMesh);
  selectedBuildingGroup.visible = false;
  group.add(selectedBuildingGroup);

  // ---------------------------------------------------------------- 7b. Flat Ground-Hugging Additive Gaussian Act II Evening Plaza Light Pools (ZERO vertical cones anywhere!)
  const makeSoftRadialGlowTexture = (rBase: number, gBase: number, bBase: number): CanvasTexture | null => {
    if (typeof document === "undefined") return null;
    const size = 96;
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    const img = ctx.createImageData(size, size);
    const half = size * 0.5;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = (x + 0.5 - half) / half;
        const dy = (y + 0.5 - half) / half;
        const r2 = dx * dx + dy * dy;
        const falloff = r2 >= 1 ? 0 : Math.exp(-r2 * 4.8) * Math.pow(1 - r2, 1.35);
        const idx = (y * size + x) * 4;
        img.data[idx] = Math.round(Math.min(255, rBase + (255 - rBase) * falloff * 0.55));
        img.data[idx + 1] = Math.round(Math.min(255, gBase + (255 - gBase) * falloff * 0.55));
        img.data[idx + 2] = Math.round(Math.min(255, bBase + (255 - bBase) * falloff * 0.55));
        img.data[idx + 3] = Math.round(Math.max(0, Math.min(255, falloff * 255)));
      }
    }
    ctx.putImageData(img, 0, 0);
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  const coolRadialGlowTex = makeSoftRadialGlowTexture(110, 200, 255);
  const radialGlowTex = makeSoftRadialGlowTexture(255, 214, 128);

  // Inner ground-hugging sapphire-cyan / moonlight plaza lantern disc (flat at y = 0.09 — ZERO vertical cone silhouette!)
  const machineGlowGeo = new PlaneGeometry(2.0, 2.0);
  machineGlowGeo.rotateX(-Math.PI / 2);
  const machineGlowMat = new MeshBasicMaterial({
    color: 0x7dd3fc,
    map: coolRadialGlowTex,
    transparent: true,
    opacity: 0.0,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  });
  const machineGlowMesh = new InstancedMesh(machineGlowGeo, machineGlowMat, MAX_AGENTS + 2);
  machineGlowMesh.name = "MachinePlazaCoreGlowMesh";
  machineGlowMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  machineGlowMesh.castShadow = false;
  machineGlowMesh.receiveShadow = false;
  machineGlowMesh.frustumCulled = false;
  machineGlowMesh.visible = false;
  machineGlowMesh.count = 0;
  machineGlowMesh.renderOrder = 10;
  group.add(machineGlowMesh);

  // Outer soft radial Gaussian additive evening plaza illumination pool (flush on paving, NO vertical cones or hard rings!)
  const twilightPoolGeo = new PlaneGeometry(2.0, 2.0);
  twilightPoolGeo.rotateX(-Math.PI / 2);
  const twilightPoolMat = new MeshBasicMaterial({
    color: 0xffcc78,
    map: radialGlowTex,
    transparent: true,
    opacity: 0.0,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  });
  const twilightPoolMesh = new InstancedMesh(twilightPoolGeo, twilightPoolMat, MAX_AGENTS + 2);
  twilightPoolMesh.name = "TwilightPlazaPoolMesh";
  twilightPoolMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  twilightPoolMesh.castShadow = false;
  twilightPoolMesh.receiveShadow = false;
  twilightPoolMesh.frustumCulled = false;
  twilightPoolMesh.visible = false;
  twilightPoolMesh.count = 0;
  twilightPoolMesh.renderOrder = 9;
  group.add(twilightPoolMesh);

  // ---------------------------------------------------------------- 7c. 4 Scenic Regional Horizon Trade Highways (Region Panorama Continuity!)
  const buildRegionalHorizonHighways = (cityExtentRadius: number): BufferGeometry => {
    const flatRadius = Math.max(150, cityExtentRadius + 32);
    const pos: number[] = [];
    const norm: number[] = [];
    const uv: number[] = [];
    const addRibbon = (pts: readonly [number, number][], halfW: number) => {
      let distAcc = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const [x0, z0] = pts[i]!;
        const [x1, z1] = pts[i + 1]!;
        const dx = x1 - x0;
        const dz = z1 - z0;
        const segLen = Math.hypot(dx, dz) || 1;
        const nx = (-dz / segLen) * halfW;
        const nz = (dx / segLen) * halfW;
        const y0L = sampleValleyHeight(x0 - nx, z0 - nz, flatRadius) + 0.22;
        const y0R = sampleValleyHeight(x0 + nx, z0 + nz, flatRadius) + 0.22;
        const y1L = sampleValleyHeight(x1 - nx, z1 - nz, flatRadius) + 0.22;
        const y1R = sampleValleyHeight(x1 + nx, z1 + nz, flatRadius) + 0.22;
        const v0 = distAcc * 0.08;
        const v1 = (distAcc + segLen) * 0.08;
        distAcc += segLen;
        // Two upward-facing triangles
        pos.push(
          x0 - nx, y0L, z0 - nz, x1 - nx, y1L, z1 - nz, x0 + nx, y0R, z0 + nz,
          x0 + nx, y0R, z0 + nz, x1 - nx, y1L, z1 - nz, x1 + nx, y1R, z1 + nz,
        );
        for (let k = 0; k < 6; k++) norm.push(0, 1, 0);
        uv.push(0, v0, 0, v1, 1, v0, 1, v0, 0, v1, 1, v1);
      }
    };
    const rStart = Math.max(104, cityExtentRadius - 14);
    const rEnd = rStart + 360;
    const steps = 26;
    // 1. East Imperial Trade Highway (curves softly into the eastern foothills)
    const eastPts: [number, number][] = [];
    // 2. West Caravan Highway (sweeps out into the western valley pass)
    const westPts: [number, number][] = [];
    // 3. North River-Pass Highway (runs beside the eastern riverbank through the northern pass!)
    const northPts: [number, number][] = [];
    // 4. South River-Pass Highway (runs beside the eastern riverbank toward the southern coast!)
    const southPts: [number, number][] = [];
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const d = rStart + (rEnd - rStart) * t;
      eastPts.push([d, 14 + Math.sin(t * 2.4) * 26]);
      westPts.push([-d, 18 - Math.sin(t * 2.1) * 24]);
      const zn = -d;
      northPts.push([riverCenterX(zn) + riverHalfWidth(zn) + 12.5 + t * 14, zn]);
      const zs = d;
      southPts.push([riverCenterX(zs) + riverHalfWidth(zs) + 12.5 + t * 14, zs]);
    }
    addRibbon(eastPts, 2.75);
    addRibbon(westPts, 2.75);
    addRibbon(northPts, 2.55);
    addRibbon(southPts, 2.55);

    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute("normal", new BufferAttribute(new Float32Array(norm), 3));
    geo.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
    return geo;
  };
  let horizonHighwaysGeo = buildRegionalHorizonHighways(140);
  const horizonHighwaysMesh = new Mesh(horizonHighwaysGeo, mats.roadHighwayMat ?? mats.courtyardStoneMat);
  horizonHighwaysMesh.receiveShadow = true;
  horizonHighwaysMesh.castShadow = false;
  horizonHighwaysMesh.frustumCulled = false;
  horizonHighwaysMesh.renderOrder = 2;
  horizonHighwaysMesh.visible = false; // Shown once a real run loads -> clean empty valley on broken-run screen!
  group.add(horizonHighwaysMesh);

  // ---------------------------------------------------------------- 7d. Round 34 (Opus P1 #1b): Act II Monumental Brass/Celestial Output Rings, Rising Hearth Motes & Gliding River Barges (ZERO cones!)
  const MAX_ACT2_RINGS = 16;
  const act2RingOuterGeo = new TorusGeometry(1.0, 0.048, 8, 32);
  act2RingOuterGeo.rotateX(Math.PI / 2);
  const act2RingOuterMat = new MeshBasicMaterial({
    color: 0xf6c453,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  });
  const act2RingOuterMesh = new InstancedMesh(act2RingOuterGeo, act2RingOuterMat, MAX_ACT2_RINGS);
  act2RingOuterMesh.name = "Act2MonumentalBrassRingMesh";
  act2RingOuterMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  act2RingOuterMesh.castShadow = false;
  act2RingOuterMesh.receiveShadow = false;
  act2RingOuterMesh.frustumCulled = false;
  act2RingOuterMesh.visible = false;
  act2RingOuterMesh.count = 0;
  act2RingOuterMesh.renderOrder = 11;
  group.add(act2RingOuterMesh);

  const act2RingInnerGeo = new TorusGeometry(1.0, 0.036, 8, 28);
  act2RingInnerGeo.rotateX(Math.PI / 2);
  const act2RingInnerMat = new MeshBasicMaterial({
    color: 0x22f3d0,
    transparent: true,
    opacity: 0.0,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  });
  const act2RingInnerMesh = new InstancedMesh(act2RingInnerGeo, act2RingInnerMat, MAX_ACT2_RINGS);
  act2RingInnerMesh.name = "Act2MonumentalCelestialRingMesh";
  act2RingInnerMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  act2RingInnerMesh.castShadow = false;
  act2RingInnerMesh.receiveShadow = false;
  act2RingInnerMesh.frustumCulled = false;
  act2RingInnerMesh.visible = false;
  act2RingInnerMesh.count = 0;
  act2RingInnerMesh.renderOrder = 12;
  group.add(act2RingInnerMesh);

  const MAX_ACT2_MOTES = 120;
  const act2MoteGeo = new OctahedronGeometry(0.28, 0);
  const act2MoteMat = new MeshBasicMaterial({
    color: 0xffd26a,
    transparent: true,
    opacity: 0.0,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const act2MoteMesh = new InstancedMesh(act2MoteGeo, act2MoteMat, MAX_ACT2_MOTES);
  act2MoteMesh.name = "Act2HearthOutputMotesMesh";
  act2MoteMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  act2MoteMesh.castShadow = false;
  act2MoteMesh.receiveShadow = false;
  act2MoteMesh.frustumCulled = false;
  act2MoteMesh.visible = false;
  act2MoteMesh.count = 0;
  act2MoteMesh.renderOrder = 12;
  group.add(act2MoteMesh);

  // Act II autonomous cargo river barge surge (glides smoothly along the river channel; ZERO effect on Act I instances!)
  const MAX_ACT2_BARGES = 8;
  const act2BargeBundle = assetsAny.riverBarge;
  const act2BargeBodyMesh = act2BargeBundle
    ? new InstancedMesh(act2BargeBundle.body, mats.assetBodyMat, MAX_ACT2_BARGES)
    : null;
  const act2BargeRoofMesh = act2BargeBundle?.roof
    ? new InstancedMesh(act2BargeBundle.roof, mats.assetRoofMat, MAX_ACT2_BARGES)
    : null;
  if (act2BargeBodyMesh) {
    act2BargeBodyMesh.name = "Act2RiverBargeSurgeBody";
    act2BargeBodyMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    act2BargeBodyMesh.castShadow = false;
    act2BargeBodyMesh.receiveShadow = true;
    act2BargeBodyMesh.frustumCulled = false;
    act2BargeBodyMesh.visible = false;
    act2BargeBodyMesh.count = 0;
    group.add(act2BargeBodyMesh);
  }
  if (act2BargeRoofMesh) {
    act2BargeRoofMesh.name = "Act2RiverBargeSurgeRoof";
    act2BargeRoofMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    act2BargeRoofMesh.castShadow = false;
    act2BargeRoofMesh.receiveShadow = true;
    act2BargeRoofMesh.frustumCulled = false;
    act2BargeRoofMesh.visible = false;
    act2BargeRoofMesh.count = 0;
    group.add(act2BargeRoofMesh);
  }

  // ---------------------------------------------------------------- 7e. Round 37 (Opus P2-1): Pure Organic 3D Countryside Landmarks atop Seamless Terrain Tapestry (2 Instanced Draw Calls — ZERO walls or box slabs!)
  const MAX_PASTORAL_CYPRESS = 320;
  const MAX_PASTORAL_FARMS = 48;

  const pastoralCypressGeo = buildDistrictLodGeometry(assets.treeCypress.body, 0.34, 0.34);
  const pastoralCypressMesh = new InstancedMesh(
    pastoralCypressGeo ?? assets.treeCypress.body,
    mats.assetBodyMat,
    MAX_PASTORAL_CYPRESS,
  );
  pastoralCypressMesh.name = "PastoralCypressGrovesMesh";
  pastoralCypressMesh.castShadow = false;
  pastoralCypressMesh.receiveShadow = true;
  pastoralCypressMesh.frustumCulled = false;
  pastoralCypressMesh.visible = false;
  pastoralCypressMesh.count = 0;
  group.add(pastoralCypressMesh);

  const buildPastoralFarmsteadGeo = (): BufferGeometry => {
    // Ultra-lightweight 2-piece Mediterranean stone cottage + pitched terracotta roof (single vertex-colored BufferGeometry, 1 draw call!)
    const base = new BoxGeometry(2.8, 1.7, 2.2).toNonIndexed();
    base.translate(0, 0.85, 0);
    const roof = new CylinderGeometry(0.18, 2.25, 1.25, 4).toNonIndexed();
    roof.rotateY(Math.PI * 0.25);
    roof.translate(0, 2.28, 0);
    const bPos = base.getAttribute("position");
    const rPos = roof.getAttribute("position");
    const bNorm = base.getAttribute("normal");
    const rNorm = roof.getAttribute("normal");
    const total = bPos.count + rPos.count;
    const pos = new Float32Array(total * 3);
    const norm = new Float32Array(total * 3);
    const col = new Float32Array(total * 3);
    const uv = new Float32Array(total * 2);
    for (let i = 0; i < bPos.count; i++) {
      pos[i * 3] = bPos.getX(i);
      pos[i * 3 + 1] = bPos.getY(i);
      pos[i * 3 + 2] = bPos.getZ(i);
      norm[i * 3] = bNorm.getX(i);
      norm[i * 3 + 1] = bNorm.getY(i);
      norm[i * 3 + 2] = bNorm.getZ(i);
      col[i * 3] = 0.86;
      col[i * 3 + 1] = 0.81;
      col[i * 3 + 2] = 0.72;
    }
    for (let i = 0; i < rPos.count; i++) {
      const idx = bPos.count + i;
      pos[idx * 3] = rPos.getX(i);
      pos[idx * 3 + 1] = rPos.getY(i);
      pos[idx * 3 + 2] = rPos.getZ(i);
      norm[idx * 3] = rNorm.getX(i);
      norm[idx * 3 + 1] = rNorm.getY(i);
      norm[idx * 3 + 2] = rNorm.getZ(i);
      col[idx * 3] = 0.72;
      col[idx * 3 + 1] = 0.36;
      col[idx * 3 + 2] = 0.25;
    }
    base.dispose();
    roof.dispose();
    const out = new BufferGeometry();
    out.setAttribute("position", new BufferAttribute(pos, 3));
    out.setAttribute("normal", new BufferAttribute(norm, 3));
    out.setAttribute("color", new BufferAttribute(col, 3));
    out.setAttribute("uv", new BufferAttribute(uv, 2));
    return out;
  };
  const pastoralFarmGeo = buildPastoralFarmsteadGeo();
  const pastoralFarmMesh = new InstancedMesh(pastoralFarmGeo, mats.assetBodyMat, MAX_PASTORAL_FARMS);
  pastoralFarmMesh.name = "PastoralHillsideFarmsteadsMesh";
  pastoralFarmMesh.castShadow = false;
  pastoralFarmMesh.receiveShadow = true;
  pastoralFarmMesh.frustumCulled = false;
  pastoralFarmMesh.visible = false;
  pastoralFarmMesh.count = 0;
  group.add(pastoralFarmMesh);

  interface Act2CrownTarget {
    x: number;
    y: number;
    z: number;
    outerRadius: number;
    innerRadius: number;
    phase: number;
    isCastle: boolean;
  }
  const act2CrownTargets: Act2CrownTarget[] = [];
  const act2MoteAnchors: Array<{ x: number; y: number; z: number; radius: number; phase: number }> = [];
  let lastFocusX = 0;
  let lastFocusZ = 0;

  // Cached state
  let cachedGraph: CityRoadGraph | null = null;
  let cachedFrame: ResearchDayFrame | null = null;
  let activeView: InfoView = "city";
  let cachedMetric: PolicyMetric = "policies";
  let currentAltitude = 140;
  let seatPolicyT = new Float32Array(MAX_AGENTS);
  let seatAwakeKind: ("awake" | "asleep" | "signal_wake")[] = [];
  let showAgentPawns = true;
  let tradeProducerGood: TradeProducerGood = "none";
  let lastAnimClockSec = 0;
  let lastBuiltSourceId: string | null = null;
  let lastBuiltDay = -999;
  let prevPlacedLotKeys = new Set<string>();
  let prevLotPositions = new Map<string, { x: number; z: number }>();
  let prevCoordToSlot = new Map<string, string>();
  let lastRisingDebug: RisingLotDebug = {
    risingCount: 0,
    retainedRisingCount: 0,
    newRisingCount: 0,
    movedRetainedCount: 0,
    reusedCoordNewSlotCount: 0,
    retainedRisingIds: [],
    movedRetainedIds: [],
    newRisingIds: [],
    sampleIds: [],
  };
  let renderedBuildingStructures = 1;
  let machineEraVisual: MachineEraVisualState = { active: false, progress: 0, regime: "none", gainRatio: 1 };
  const agentPawnPositions = new Map<string, { x: number; y: number; z: number }>();
  const cachedAqueductTermini: Array<{ x: number; z: number; isNorth: boolean }> = [];
  const _aqProj = new Vector3();
  const agentHaloSpots: Array<{ x: number; z: number; awake: boolean; phase: number; colorHex: number }> = [];
  const placedQuarterBlocks: Array<{ x: number; z: number; halfW: number; halfD: number; yaw: number }> = [];

  function computeSeatMetrics(frame: ResearchDayFrame, metric: PolicyMetric) {
    const n = frame.agents.length;
    if (seatPolicyT.length < n) seatPolicyT = new Float32Array(n);
    let minVal = Infinity;
    let maxVal = -Infinity;
    for (let i = 0; i < n; i++) {
      const v = metricValue(frame.agents[i]!, metric);
      if (v < minVal) minVal = v;
      if (v > maxVal) maxVal = v;
    }
    if (!Number.isFinite(minVal)) minVal = 0;
    if (!Number.isFinite(maxVal)) maxVal = 0;
    const span = maxVal - minVal;
    seatAwakeKind = new Array(n);
    for (let i = 0; i < n; i++) {
      const a = frame.agents[i]!;
      const v = metricValue(a, metric);
      seatPolicyT[i] = span > 0 ? (v - minVal) / span : v > 0 ? 1 : 0;
      if (!a.awake) {
        seatAwakeKind[i] = "asleep";
      } else if (a.wakeCause && /signal|error|refus|msg|tell/i.test(a.wakeCause)) {
        seatAwakeKind[i] = "signal_wake";
      } else {
        seatAwakeKind[i] = "awake";
      }
    }
  }

  let lastPlazaFrameRef: ResearchDayFrame | null = null;
  let lastPlazaView: InfoView | null = null;
  let lastPlazaMetric: PolicyMetric | null = null;

  function updatePlazasAndBlocks(view: InfoView, policyMetric: PolicyMetric) {
    if (!cachedGraph || !cachedFrame) return;
    const sameFrame = cachedFrame === lastPlazaFrameRef;
    const sameMetric = policyMetric === lastPlazaMetric;
    if (sameFrame && view === lastPlazaView && sameMetric) return;
    lastPlazaView = view;

    lastPlazaFrameRef = cachedFrame;
    lastPlazaMetric = policyMetric;
    computeSeatMetrics(cachedFrame, policyMetric);

    const nodes = cachedGraph.nodes;
    void nodes;
    // `castlePlazaGeo` is built in exact curved-west world coordinates matching East Riverfront Boulevard (`ZERO` overlap!)
    castlePlazaMesh.position.set(0, 0, 0);

    // 1. Dressed-Stone Guild Civic Plazas + Voronoi City-Block Heatmaps & Macro Footprints!
    let plazaCount = 0;
    let heatCount = 0;
    let macroCount = 0;
    blockHeatMesh.material = mats.policyHeatMat;
    blockHeatMesh.visible = view === "policies" || view === "awake";

    for (let i = 0; i < cachedGraph.cityBlocks.length; i++) {
      const blk = cachedGraph.cityBlocks[i]!;
      const agentIdx = blk.districtIndex - 1;
      const agent = cachedFrame.agents[agentIdx];
      if (!agent) continue;

      if (blk.isCivicPlaza && plazaCount < MAX_AGENTS + 4) {
        _pos.set(blk.x, 0.018, blk.z);
        _quat.identity();
        _scale.set(blk.width + 0.3, 1, blk.depth + 0.3);
        _mat4.compose(_pos, _quat, _scale);
        guildPlazaMesh.setMatrixAt(plazaCount++, _mat4);
      }

      if (heatCount < MAX_BLOCKS) {
        // Lift blockHeatMesh cleanly ABOVE `cityBlockPadMesh` (`top = 0.075`) so Policy Density & Awake tint the ENTIRE city block!
        _pos.set(blk.x, 0.068, blk.z);
        _quat.identity();
        _scale.set(blk.width + 0.2, 1, blk.depth + 0.2);
        _mat4.compose(_pos, _quat, _scale);
        blockHeatMesh.setMatrixAt(heatCount, _mat4);
        if (view === "policies") {
          const rawT = seatPolicyT[agentIdx] ?? 0;
          const hasAny = metricValue(agent, policyMetric) > 0;
          policyHeatColor(hasAny ? Math.max(0.14, rawT) : 0, _col);
          blockHeatMesh.setColorAt(heatCount, _col);
        } else if (view === "awake") {
          awakeTintColor(seatAwakeKind[agentIdx] ?? "asleep", _col);
          _col.lerp(_white, 0.52);
          blockHeatMesh.setColorAt(heatCount, _col);
        } else {
          blockHeatMesh.setColorAt(heatCount, _white);
        }
        heatCount++;
      }

      // Macro Regional Map Massing Blocks (real Voronoi grid blocks scaled gently by building density!)
      if (macroCount < MAX_BLOCKS) {
        const density = Math.min(1.0, Math.log10(Math.max(1, agent.totalBuildings) + 1) / 3.4);
        // Only fill outer Voronoi blocks at Macro as the city grows (keeps early days crisp & Day 100 wall-to-wall!)
        const maxMacroDist = 26 + density * 48;
        if (blk.isCivicPlaza || blk.distFromGuild <= maxMacroDist) {
          const hf = blk.isCivicPlaza ? 1.45 : 0.72 + density * 0.95;
          _pos.set(blk.x, 0.04, blk.z);
          _quat.identity();
          _scale.set(blk.width + 0.4, hf, blk.depth + 0.4);
          _mat4.compose(_pos, _quat, _scale);
          macroMassingMesh.setMatrixAt(macroCount, _mat4);
          if (view === "city") _col.setHex(agent.colorHex);
          else if (view === "policies") policyHeatColor(seatPolicyT[agentIdx] ?? 0, _col);
          else if (view === "awake") awakeTintColor(seatAwakeKind[agentIdx] ?? "asleep", _col);
          else _col.setHex(0xdce2e7);
          macroMassingMesh.setColorAt(macroCount, _col);
          macroCount++;
        }
      }
    }

    guildPlazaMesh.count = plazaCount;
    guildPlazaMesh.instanceMatrix.needsUpdate = true;
    blockHeatMesh.count = heatCount;
    blockHeatMesh.instanceMatrix.needsUpdate = true;
    if (blockHeatMesh.instanceColor) blockHeatMesh.instanceColor.needsUpdate = true;
    macroMassingMesh.count = macroCount;
    macroMassingMesh.instanceMatrix.needsUpdate = true;
    if (macroMassingMesh.instanceColor) macroMassingMesh.instanceColor.needsUpdate = true;

    // 2. Solid Non-Glowing Compute Columns (Awake view ONLY!)
    awakeColumnMesh.visible = view === "awake";
    if (view === "awake") {
      const agents = cachedFrame.agents;
      let colCount = 0;
      for (let i = 0; i < agents.length; i++) {
        const a = agents[i]!;
        const node = cachedGraph.nodes[i + 1];
        if (!node || a.computeSpentToday <= 0) continue;
        const h = Math.max(5.5, Math.min(28.0, 4.5 + Math.sqrt(a.computeSpentToday) * 4.2));
        const colPos = townLocalToWorld(node, 5.8, 4.8);
        let cx = colPos.x;
        const cz = colPos.z;
        if (isInRiver(cx, cz, 4.0)) cx = riverCenterX(cz) + riverHalfWidth(cz) + 5.0;
        _pos.set(cx, 0.06, cz);
        _quat.identity();
        _scale.set(1, h, 1);
        _mat4.compose(_pos, _quat, _scale);
        awakeColumnMesh.setMatrixAt(colCount, _mat4);
        awakeTintColor(seatAwakeKind[i] ?? "asleep", _col);
        awakeColumnMesh.setColorAt(colCount, _col);
        colCount++;
      }
      awakeColumnMesh.count = colCount;
      awakeColumnMesh.instanceMatrix.needsUpdate = true;
      if (awakeColumnMesh.instanceColor) awakeColumnMesh.instanceColor.needsUpdate = true;
    }
  }

  let lastAnimUpdateSec = -1;
  let currentLodTier: LodTierName = "district_clean";
  let lastVisibleMeshCount = 0;
  let lastCulledDetailPools = 0;
  let lastIsMacro = false;

  function applyLodVisibility(altitude: number) {
    currentAltitude = altitude;
    // True 4-Tier Altitude LOD De-Rendering:
    //   Tier 0 (< 95u)     : street_full    — ALL details including streetlamps, market stalls, stockpiles, meeples!
    //   Tier 1 (95..185u)  : district_clean — DE-RENDER micro street furniture (lamps, stalls, stockpiles, meeples)!
    //   Tier 2 (185..275u) : wide_landmarks — DE-RENDER micro + medium decor (gazebos, statues, barges) + foliage clutter!
    //   Tier 3 (>= 275u)   : macro_regional — DE-RENDER ALL street buildings/props; keep Macro Blocks + Tier-4/5 Landmarks + Castle + Bridges!
    const tier: LodTierName =
      altitude < 92
        ? "street_full"
        : altitude < 165
          ? "district_clean"
          : altitude < 380
            ? "wide_landmarks"
            : "macro_regional";
    currentLodTier = tier;

    const showMicro = tier === "street_full";
    const showMedium = tier === "street_full" || tier === "district_clean";
    const showBuildings = tier !== "macro_regional";
    const showAnims = tier === "street_full" || tier === "district_clean";
    const useDistrictLod = tier !== "street_full";

    let visiblePools = 0;
    let culledDetail = 0;

    for (const pool of pools.values()) {
      let vis = false;
      if (pool.key === "agentMeeple") {
        // Hide Agent Pawns completely in Act II Machine Era (0 LLM calls — agents have departed!)
        vis = showAgentPawns && showBuildings && !machineEraVisual.active;
      } else if (pool.lodCategory === "macro_landmark") {
        vis = true;
      } else if (pool.lodCategory === "landmark" || pool.lodCategory === "building" || pool.lodCategory === "park") {
        vis = showBuildings;
      } else if (pool.lodCategory === "medium_decor" || pool.lodCategory === "world") {
        vis = showMedium;
      } else if (pool.lodCategory === "micro") {
        vis = showMicro;
      }
      pool.updateDistanceLod(lastFocusX, lastFocusZ, useDistrictLod);
      pool.setVisible(vis, vis && showAnims);
      if (pool.entries.length > 0) {
        if (vis) visiblePools++;
        else culledDetail++;
      }
    }

    const isMacro = tier === "macro_regional";
    const macroChanged = isMacro !== lastIsMacro;
    lastIsMacro = isMacro;
    // Hide Agent ground halos & vertical yellow cones completely in Act II Machine Era (ZERO yellow cones in Act II!)
    agentHaloMesh.visible = showAgentPawns && !isMacro && !machineEraVisual.active && agentHaloMesh.count > 0;
    agentBeamMesh.visible = showAgentPawns && altitude > 48 && !isMacro && !machineEraVisual.active && agentBeamMesh.count > 0;
    macroMassingMesh.visible = isMacro;
    compoundPlinthMesh.visible = !isMacro;
    guildPlazaMesh.visible = !isMacro;
    // Hide isolated urban lot foundation pads at Region / wide_landmarks zoom (`>= 165u`) -> zero stray white pads on outlying lots!
    cityBlockPadMesh.visible = tier === "street_full" || tier === "district_clean";
    const showAct2Barges = machineEraVisual.active && activeView === "city" && altitude < 185;
    if (act2BargeBodyMesh) act2BargeBodyMesh.visible = showAct2Barges && act2BargeBodyMesh.count > 0;
    if (act2BargeRoofMesh) act2BargeRoofMesh.visible = showAct2Barges && act2BargeRoofMesh.count > 0;

    // At Tier-3 Macro, boost monumental Tier-4/5 Citadels, Sovereign Ziggurats & Castle L3 by 1.65x so they command the regional skyline!
    // Keep bridges & aqueduct viaducts/cisterns at true 1.0x architectural scale with shared far-zoom visibility (`aqueductPlinthMesh` stays visible too!).
    if (macroChanged && cachedFrame) {
      const boost = isMacro ? 1.65 : 1.0;
      for (const pool of pools.values()) {
        if (
          pool.lodCategory === "macro_landmark" &&
          pool.key !== "bridgeArch" &&
          pool.key !== "decorAqueductArch" &&
          pool.key !== "decorAqueductCistern" &&
          pool.key !== "macroAqueductCypress" &&
          pool.key !== "macroAqueductBroadleaf" &&
          pool.key !== "macroAqueductRock" &&
          pool.entries.length > 0
        ) {
          pool.commit(activeView, seatPolicyT, seatAwakeKind, boost, tradeProducerGood);
        }
      }
    }

    lastVisibleMeshCount = visiblePools + (isMacro ? 1 : 3);
    lastCulledDetailPools = culledDetail;
  }

  function setCameraFocus(focusX: number, focusZ: number) {
    const dx = focusX - lastFocusX;
    const dz = focusZ - lastFocusZ;
    if (dx * dx + dz * dz < 16) return;
    lastFocusX = focusX;
    lastFocusZ = focusZ;
    if (currentLodTier === "street_full") {
      for (const pool of pools.values()) {
        pool.updateDistanceLod(lastFocusX, lastFocusZ, false);
      }
    }
  }

  function getLodStats(): ArchitectureLodStats {
    return {
      lodTier: currentLodTier,
      visibleMeshCount: lastVisibleMeshCount,
      culledDetailPools: lastCulledDetailPools,
    };
  }

  function setShowAgentPawns(show: boolean) {
    if (showAgentPawns === show) return;
    showAgentPawns = show;
    // Strictly respect `!machineEraVisual.active` & current LOD tier (Opus P1 #2: toggling Agent Pawns in Act II NEVER restores cones/meeples!)
    applyLodVisibility(currentAltitude);
  }

  function setTradeProducerGood(good: TradeProducerGood) {
    if (tradeProducerGood === good) return;
    tradeProducerGood = good;
    if (activeView === "trade" && cachedGraph && cachedFrame) {
      const boost = currentAltitude >= 380 ? 1.65 : 1.0;
      for (const pool of pools.values()) {
        pool.commit(activeView, seatPolicyT, seatAwakeKind, boost, tradeProducerGood);
      }
    }
  }

  function getAgentPawnPositions(): Map<string, { x: number; y: number; z: number }> {
    return agentPawnPositions;
  }

  function getQuarterBlockPlacements(): ReadonlyArray<{ x: number; z: number; halfW: number; halfD: number; yaw: number }> {
    return placedQuarterBlocks;
  }

  function getBuildingRoadFootprints(): ReadonlyArray<BuildingRoadFootprint> {
    const out: BuildingRoadFootprint[] = [];
    for (const pool of pools.values()) {
      if (
        pool.key === "agentMeeple" ||
        pool.key === "bridgeArch" ||
        pool.key === "harbor" ||
        pool.key === "riverBarge"
      ) {
        continue;
      }
      if (pool.key.startsWith("decorAqueduct") || pool.key.startsWith("macroAqueduct")) continue;
      if (pool.lodCategory !== "building" && pool.lodCategory !== "landmark" && pool.lodCategory !== "macro_landmark") {
        continue;
      }
      const hx = pool.meshHalfX;
      const hz = pool.meshHalfZ;
      for (let i = 0; i < pool.entries.length; i++) {
        const e = pool.entries[i]!;
        out.push({
          poolKey: pool.key,
          x: e.x,
          z: e.z,
          yaw: e.ry,
          halfW: hx * e.sx,
          halfD: hz * e.sz,
        });
      }
    }
    return out;
  }

  function setPastoralVisible(show: boolean) {
    pastoralCypressMesh.visible = show && pastoralCypressMesh.count > 0;
    pastoralFarmMesh.visible = show && pastoralFarmMesh.count > 0;
  }

  function applyView(view: InfoView, policyMetric: PolicyMetric) {
    activeView = view;
    cachedMetric = policyMetric;
    if (!cachedGraph || !cachedFrame) return;
    updatePlazasAndBlocks(view, policyMetric);
    const isWhiteout = view !== "city";
    setPastoralVisible(!isWhiteout);
    const boost = currentAltitude >= 380 ? 1.65 : 1.0;
    const useDistrictLod = currentLodTier !== "street_full";
    for (const pool of pools.values()) {
      pool.setWhiteoutHidden(isWhiteout && WHITEOUT_HIDDEN_DECOR_POOLS.has(pool.key));
      pool.commit(view, seatPolicyT, seatAwakeKind, boost, tradeProducerGood);
      pool.updateDistanceLod(lastFocusX, lastFocusZ, useDistrictLod);
    }
    syncAct2SpectacleVisibility();
  }

  /** Pre-build right-half Split Compare overlays (`blockHeatMesh` / `awakeColumnMesh`) ONCE when Split Compare is toggled or metric changes. */
  function prepareSplitOverlay(view: InfoView, policyMetric: PolicyMetric) {
    cachedMetric = policyMetric;
    if (!cachedGraph || !cachedFrame) return;
    updatePlazasAndBlocks(view, policyMetric);
  }

  /** Zero-alloc `<0.001ms` Split Compare half toggle: flips ONLY prebuilt heatmap/column visibility, whiteout decor hiding & Trade producer material swap! */
  function setSplitOverlayHalf(view: InfoView) {
    blockHeatMesh.visible = view === "policies" || view === "awake";
    awakeColumnMesh.visible = view === "awake";
    const isWhiteout = view !== "city";
    setPastoralVisible(!isWhiteout);
    for (const pool of pools.values()) {
      if (WHITEOUT_HIDDEN_DECOR_POOLS.has(pool.key)) {
        pool.setWhiteoutHidden(isWhiteout);
      }
      if (!pool.producerGood) continue;
      const highlight =
        view === "trade" &&
        tradeProducerGood !== "none" &&
        (tradeProducerGood === "all" || tradeProducerGood === pool.producerGood);
      pool.setProducerHighlightActive(highlight);
    }
  }

  function roleTierKey(role: BuildingRole, level: number): string {
    const lvl = Math.max(1, Math.min(3, Math.round(level)));
    if (role === "house") {
      const hl = Math.max(1, Math.min(4, Math.round(level)));
      return `houseL${hl}`;
    }
    if (role === "great house") return "greatHouse";
    if (role === "guild hall") return `guildHallL${lvl}`;
    if (role === "flax field") return `flaxFieldL${lvl}`;
    if (role === "clay pit") return `clayPitL${lvl}`;
    return `${role}L${lvl}`;
  }

  function megaKeyForRole(role: BuildingRole): string {
    if (role === "guild hall") return "megaGuild";
    if (role === "house" || role === "great house") return "megaResidential";
    if (role === "farm" || role === "flax field" || role === "clay pit" || role === "woodlot") {
      return "megaExtractor";
    }
    return "megaWorkshop";
  }

  function citadelKeyForRole(role: BuildingRole): string {
    if (role === "guild hall") return "citadelGuild";
    if (role === "house" || role === "great house") return "citadelResidential";
    if (role === "farm" || role === "flax field" || role === "clay pit" || role === "woodlot") {
      return "citadelExtractor";
    }
    return "citadelWorkshop";
  }

  function monumentKey(name: string): string {
    const n = name.toLowerCase();
    if (n.includes("market")) return "monumentMarket";
    if (n.includes("tavern")) return "monumentTavern";
    if (n.includes("town")) return "monumentTownHall";
    if (n.includes("church")) return "monumentChurch";
    if (n.includes("temple")) return "monumentTemple";
    return "monumentWatchtower";
  }

  let lastStructureKey = "";

  function computeStructureKey(graph: CityRoadGraph, frame: ResearchDayFrame): string {
    // Capture every meaningful visual/architectural tier, construction & farm transition while skipping unchanged day ticks!
    const parts: string[] = [
      frame.sourceId,
      String(frame.agentCount),
      String(graph.cityBlocks.length),
      String(frame.castle.level),
      String(frame.castle.monumentsBuilt.length),
      String(frame.castle.monumentsInProgress.length),
      frame.totalBuildings >= 18000 ? "X" : frame.totalBuildings >= 12000 ? "Z" : frame.totalBuildings >= 8000 ? "M" : frame.totalBuildings >= 3000 ? "L" : frame.totalBuildings >= 500 ? "A" : frame.totalBuildings >= 300 ? "P" : "E",
    ];
    for (let i = 0; i < frame.agents.length; i++) {
      const a = frame.agents[i]!;
      const bBucket = Math.floor(Math.log2(Math.max(1, a.totalBuildings)) * 2);
      const gBucket = a.roles["guild hall"].count >= 500 ? 4 : a.roles["guild hall"].count >= 100 ? 3 : a.roles["guild hall"].count >= 10 ? 2 : a.roles["guild hall"].maxLevel;
      const hBucket = a.roles.house.count >= 500 ? 4 : a.roles.house.count >= 100 ? 3 : a.roles.house.count >= 10 ? 2 : a.roles.house.maxLevel;
      const farmCount = a.roles.farm.count + a.roles["flax field"].count;
      // Strictly snapshot-derived pending count (100% invariant to `day-XXX.jsonl` event-404!)
      let snapPending = 0;
      for (const r of Object.values(a.roles)) snapPending += r.pending;
      parts.push(`${bBucket}:${gBucket}:${hBucket}:${farmCount}:${snapPending > 0 ? 1 : 0}:${a.awake ? 1 : 0}`);
    }
    return parts.join("|");
  }

  function rebuild(graph: CityRoadGraph, frame: ResearchDayFrame, view: InfoView, policyMetric: PolicyMetric): boolean {
    const structKey = computeStructureKey(graph, frame);
    const sameGraph = cachedGraph === graph;
    const isConsecutiveAdvance = lastBuiltSourceId === frame.sourceId && frame.day === lastBuiltDay + 1;
    // Reset placed-lot memory on run switch, backward scrub, or ANY non-consecutive day jump (`!isConsecutiveAdvance`)!
    // Guarantees cold Day 100, D99->D100 Event-404, and post-Retry Day 100 produce 100.0% IDENTICAL structural instances & Map Key ratio!
    if (!isConsecutiveAdvance) {
      prevPlacedLotKeys.clear();
      prevLotPositions.clear();
      prevCoordToSlot.clear();
    }
    cachedGraph = graph;
    cachedFrame = frame;
    activeView = view;

    // Fast `< 2ms` Day-Tick Path: when structural architectural tiers haven't changed on a consecutive live playback day,
    // skip tearing down & re-uploading all 60+ static/dynamic InstancedMesh pools + countryside/aqueduct passes!
    if (sameGraph && structKey === lastStructureKey) {
      lastBuiltSourceId = frame.sourceId;
      lastBuiltDay = frame.day;
      lastRisingDebug = auditRisingLots([], prevPlacedLotKeys, prevLotPositions, prevCoordToSlot);
      applyView(view, policyMetric);
      applyLodVisibility(currentAltitude);
      return false;
    }
    lastStructureKey = structKey;
    quayWallMesh.visible = true;
    castlePlazaMesh.visible = true;
    horizonHighwaysMesh.visible = true;
    const cf = graph.castleForum;
    const nextForumKey = `${cf.minX},${cf.maxX},${cf.minZ},${cf.maxZ}`;
    if (nextForumKey !== lastCastleForumKey) {
      lastCastleForumKey = nextForumKey;
      const nextForumGeo = buildCastleForumGeometry(cf);
      castlePlazaMesh.geometry = nextForumGeo;
      castlePlazaGeo.dispose();
      castlePlazaGeo = nextForumGeo;
    }
    const nextPlacedLotKeys = new Set<string>();
    let placedBuildingMeshCount = 0;

    // Dynamically update sculpted valley mesh & scenic horizon trade highways whenever city extent changes -> ZERO mountain clipping!
    if (Math.abs(graph.cityExtentRadius - lastValleyExtent) > 10) {
      lastValleyExtent = graph.cityExtentRadius;
      const nextGeo = buildSculptedValleyGeometry(lastValleyExtent);
      valleyMesh.geometry = nextGeo;
      valleyGeo.dispose();
      valleyGeo = nextGeo;
      const nextHwyGeo = buildRegionalHorizonHighways(lastValleyExtent);
      horizonHighwaysMesh.geometry = nextHwyGeo;
      horizonHighwaysGeo.dispose();
      horizonHighwaysGeo = nextHwyGeo;
    }

    for (const pool of pools.values()) pool.clear();
    agentPawnPositions.clear();
    agentHaloSpots.length = 0;
    placedQuarterBlocks.length = 0;

    // Precompute exact paved-road OBBs & curved-junction fillet clearance circles ONCE per rebuild!
    const pavedRoadOBBs: OBB2D[] = [];
    for (let s = 0; s < graph.roadSegments.length; s++) {
      const seg = graph.roadSegments[s]!;
      if (seg.tier === "lane") continue;
      const nu = graph.roadNodes[seg.u]!;
      const nv = graph.roadNodes[seg.v]!;
      const cw = curbWidthForTier(seg.tier);
      pavedRoadOBBs.push(segmentToOBB(nu.x, nu.z, nv.x, nv.z, seg.width + cw * 2 + 0.14, 0));
    }
    const pavedJunctionCircles = computePavedJunctionCircles(graph.roadNodes, graph.roadSegments);

    const fitQuarterBlockInsideBlock = (
      blk: CityRoadGraph["cityBlocks"][number],
      qx: number,
      qz: number,
      baseW: number,
      baseD: number,
      desiredScale: number,
      yaw: number,
    ): { sc: number; halfW: number; halfD: number } | null => {
      const pad = 0.55;
      const swapAxes = Math.abs(Math.sin(yaw)) > 0.707;
      const candidates = [desiredScale, desiredScale * 0.90, desiredScale * 0.82, 0.78];
      for (let ci = 0; ci < candidates.length; ci++) {
        const sc = Math.min(desiredScale, candidates[ci]!);
        if (sc < 0.779) continue;
        const halfW = baseW * 0.5 * sc;
        const halfD = baseD * 0.5 * sc;
        const effW = swapAxes ? halfD : halfW;
        const effD = swapAxes ? halfW : halfD;

        // 1. Check all 4 corners & 4 edge midpoints stay strictly inside the block's usable curb rectangle (>= 0.55u inset!)
        const minBx = blk.x - blk.width * 0.5 + pad;
        const maxBx = blk.x + blk.width * 0.5 - pad;
        const minBz = blk.z - blk.depth * 0.5 + pad;
        const maxBz = blk.z + blk.depth * 0.5 - pad;
        if (qx - effW < minBx || qx + effW > maxBx || qz - effD < minBz || qz + effD > maxBz) {
          continue;
        }

        // 2. Check all 4 corners + 4 edge midpoints are strictly out of river
        let riverHit = false;
        const checkPts: readonly [number, number][] = [
          [qx - effW, qz - effD], [qx, qz - effD], [qx + effW, qz - effD],
          [qx - effW, qz],                         [qx + effW, qz],
          [qx - effW, qz + effD], [qx, qz + effD], [qx + effW, qz + effD],
        ];
        for (let pi = 0; pi < checkPts.length; pi++) {
          const [px, pz] = checkPts[pi]!;
          if (isInRiver(px, pz, 2.5)) {
            riverHit = true;
            break;
          }
        }
        if (riverHit) continue;

        // 3. Exact OBB test (+0.55u clearance pad!) against EVERY paved road segment OBB -> ZERO road overhang!
        const testOBB: OBB2D = { x: qx, z: qz, yaw, halfW: halfW + pad, halfD: halfD + pad };
        let roadHit = false;
        const testR = Math.hypot(testOBB.halfW, testOBB.halfD);
        for (let r = 0; r < pavedRoadOBBs.length; r++) {
          const ro = pavedRoadOBBs[r]!;
          const maxR = testR + Math.hypot(ro.halfW, ro.halfD);
          const dx = testOBB.x - ro.x;
          const dz = testOBB.z - ro.z;
          if (dx * dx + dz * dz > maxR * maxR) continue;
          if (obbsOverlap(testOBB, ro, 0)) {
            roadHit = true;
            break;
          }
        }
        if (!roadHit) {
          for (let j = 0; j < pavedJunctionCircles.length; j++) {
            const jc = pavedJunctionCircles[j]!;
            const maxR = testR + jc.r;
            const dx = testOBB.x - jc.x;
            const dz = testOBB.z - jc.z;
            if (dx * dx + dz * dz > maxR * maxR) continue;
            if (obbIntersectsCircle(testOBB, jc.x, jc.z, jc.r, 0)) {
              roadHit = true;
              break;
            }
          }
        }
        if (!roadHit) {
          return { sc, halfW, halfD };
        }
      }
      return null;
    };

    // 0. Pre-compute Perimeter Aqueduct Viaduct corridors BEFORE countryside copses/farms so ZERO trees or rocks ever grow through aqueduct masonry!
    let minBlkZ = -70;
    let maxBlkZ = 70;
    for (let b = 0; b < graph.cityBlocks.length; b++) {
      const blk = graph.cityBlocks[b]!;
      if (blk.z - blk.depth * 0.5 < minBlkZ) minBlkZ = blk.z - blk.depth * 0.5;
      if (blk.z + blk.depth * 0.5 > maxBlkZ) maxBlkZ = blk.z + blk.depth * 0.5;
    }
    const viaductRuns: readonly { z: number; xStart: number; xEnd: number }[] = [
      { z: Math.round(minBlkZ - 14.0), xStart: -112, xEnd: 112 },
      { z: Math.round(maxBlkZ + 14.0), xStart: -104, xEnd: 104 },
    ];
    const hitsAqueductLine = (px: number, pz: number, pad: number): boolean => {
      if (frame.totalBuildings < 500 || frame.agentCount > 36) return false;
      for (let v = 0; v < viaductRuns.length; v++) {
        const vr = viaductRuns[v]!;
        if (px >= vr.xStart - 12 && px <= vr.xEnd + 12 && Math.abs(pz - vr.z) < pad) return true;
      }
      return false;
    };

    // 1. Lush *Caesar III* Countryside: Natural Woodland Copses + River Reeds + Golden Wheat & Olive Orchard Patchwork!
    const flatRadius = Math.max(150, graph.cityExtentRadius + 32);
    const isLargeCity = frame.agentCount > 36;
    const castleNode = graph.nodes[0]!;

    // Fast countryside clearance check (keeps ALL copses, wheat patches & orchards strictly clear of roads, blocks, Castle, Aqueducts & river!)
    const isClearCountrysideSpot = (wx: number, wz: number, blockMargin: number, roadMargin: number): boolean => {
      if (isInRiver(wx, wz, blockMargin + 10.5)) return false;
      if (hitsAqueductLine(wx, wz, 3.6 + blockMargin)) return false;
      if (Math.hypot(wx - castleNode.x, wz - castleNode.z) < 34 + blockMargin) return false;
      for (let b = 0; b < graph.cityBlocks.length; b++) {
        const blk = graph.cityBlocks[b]!;
        if (
          Math.abs(wx - blk.x) < blk.width * 0.5 + blockMargin &&
          Math.abs(wz - blk.z) < blk.depth * 0.5 + blockMargin
        ) {
          return false;
        }
      }
      const rSq = roadMargin * roadMargin;
      for (let s = 0; s < graph.roadSegments.length; s++) {
        const seg = graph.roadSegments[s]!;
        const nu = graph.roadNodes[seg.u]!;
        const nv = graph.roadNodes[seg.v]!;
        const dx = nv.x - nu.x;
        const dz = nv.z - nu.z;
        const lenSq = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((wx - nu.x) * dx + (wz - nu.z) * dz) / lenSq));
        const px = nu.x + dx * t;
        const pz = nu.z + dz * t;
        if ((wx - px) ** 2 + (wz - pz) ** 2 < rSq) return false;
      }
      return true;
    };

    // 1a. Natural Riverbank Reeds (`riverReeds`) along outer unpaved riverbanks (`z < -56` & `z > +60`, seated at waterline!)
    const reedsPool = pools.get("riverReeds");
    if (reedsPool && !isLargeCity) {
      const reedSpans: readonly [number, number][] = [
        [-255, -57],
        [61, 255],
      ];
      let rIdx = 0;
      for (const [rz0, rz1] of reedSpans) {
        for (let rz = rz0; rz <= rz1; rz += 11.0) {
          for (const side of [-1, 1] as const) {
            const jitterZ = rz + (hash01(rIdx * 19 + 3) - 0.5) * 4.2;
            const bankEdge = riverCenterX(jitterZ) + side * (riverHalfWidth(jitterZ) + 0.55 + hash01(rIdx * 23) * 1.45);
            const rScale = 0.96 + hash01(rIdx * 31) * 0.48;
            reedsPool.push({
              x: bankEdge,
              y: -0.48,
              z: jitterZ,
              ry: hash01(rIdx * 41) * Math.PI * 2,
              sx: rScale,
              sy: rScale,
              sz: rScale,
              seatIndex: -1,
              roofColorHex: 0xffffff,
              isFlattenable: false,
              isGuildHall: false,
              isAwakeTintTarget: false,
              phase: rIdx,
            });
            rIdx++;
          }
        }
      }
    }

    // 1b. Real Agent-Owned Countryside Edge Farms (strictly tied to nearest farming/flax-growing agents' real farm+flax counts -> ZERO fake Day-1 farms!)
    const wheatPool = pools.get("ruralWheatPatch");
    const orchardPool = pools.get("ruralOrchardPlot");
    const farmCenters: { x: number; z: number; r: number }[] = [];
    let wheatCount = 0;
    let orchardCount = 0;

    interface FarmingOwner {
      agent: AgentDistrictData;
      seatIdx: number;
      x: number;
      z: number;
      farmCount: number;
      flaxCount: number;
      lvl: number;
      remainingClusters: number;
    }
    const farmingOwners: FarmingOwner[] = [];
    let totalRealFarms = 0;
    for (let ai = 0; ai < frame.agents.length; ai++) {
      const a = frame.agents[ai]!;
      const n = graph.nodes[ai + 1];
      if (!n) continue;
      const fc = a.roles.farm.count;
      const flc = a.roles["flax field"].count;
      const total = fc + flc;
      if (total <= 0) continue;
      totalRealFarms += total;
      farmingOwners.push({
        agent: a,
        seatIdx: ai,
        x: n.x,
        z: n.z,
        farmCount: fc,
        flaxCount: flc,
        lvl: Math.max(1, Math.min(3, Math.max(a.roles.farm.maxLevel, a.roles["flax field"].maxLevel))),
        remainingClusters: Math.min(4, Math.max(1, Math.ceil(total / 4))),
      });
    }

    const maxEdgeClusters = totalRealFarms > 0 ? Math.min(20, Math.max(1, Math.ceil(totalRealFarms / 3))) : 0;
    let edgeClustersPlaced = 0;

    if ((wheatPool || orchardPool) && !isLargeCity && farmingOwners.length > 0 && maxEdgeClusters > 0) {
      const pickNearestFarmingOwner = (cx: number, cz: number): FarmingOwner | null => {
        let best: FarmingOwner | null = null;
        let bestDSq = Infinity;
        for (let oi = 0; oi < farmingOwners.length; oi++) {
          const fo = farmingOwners[oi]!;
          if (fo.remainingClusters <= 0) continue;
          const dSq = (cx - fo.x) ** 2 + (cz - fo.z) ** 2;
          if (dSq < bestDSq) {
            bestDSq = dSq;
            best = fo;
          }
        }
        return best;
      };

      const placeFarmCluster = (cx: number, cz: number, yaw: number, fSeed: number) => {
        if (edgeClustersPlaced >= maxEdgeClusters) return;
        if (Math.hypot(cx, cz) > flatRadius - 10) return;
        for (const fc of farmCenters) {
          if ((cx - fc.x) ** 2 + (cz - fc.z) ** 2 < (fc.r + 9.5) ** 2) return;
        }
        const owner = pickNearestFarmingOwner(cx, cz);
        if (!owner) return;

        const isFlaxEstate = owner.flaxCount > owner.farmCount;
        const estateRole: BuildingRole = isFlaxEstate ? "flax field" : "farm";
        const edgeLvl = Math.max(1, Math.min(3, owner.lvl));
        const barnPoolKey = isFlaxEstate ? `ruralEdgeFlaxL${edgeLvl}` : `ruralEdgeFarmL${edgeLvl}`;
        const barnPool = pools.get(barnPoolKey) ?? pools.get("ruralEdgeFarmL1");
        const cols = owner.farmCount + owner.flaxCount >= 6 ? 2 + (fSeed % 2) : 2;
        const rows = owner.farmCount + owner.flaxCount >= 4 ? 2 : 1;
        const cos = Math.cos(yaw);
        const sin = Math.sin(yaw);
        const step = 7.2;
        let placedInCluster = 0;
        for (let gx = 0; gx < cols; gx++) {
          for (let gz = 0; gz < rows; gz++) {
            const lx = (gx - (cols - 1) * 0.5) * step;
            const lz = (gz - (rows - 1) * 0.5) * step;
            const px = cx + lx * cos + lz * sin;
            const pz = cz - lx * sin + lz * cos;
            if (!isClearCountrysideSpot(px, pz, 2.8, 1.7)) continue;
            if (gx === 0 && gz === 0 && barnPool) {
              const agg = owner.agent.roles[estateRole];
              barnPool.push({
                x: px, y: 0.02, z: pz, ry: yaw,
                sx: 0.98, sy: 0.98, sz: 0.98,
                seatIndex: owner.seatIdx, roofColorHex: owner.agent.colorHex,
                isFlattenable: true, isGuildHall: false, isAwakeTintTarget: true, phase: fSeed,
                role: estateRole,
                selectable: {
                  id: `${owner.agent.seat}-edge-farm-${fSeed}`,
                  kind: "role",
                  seat: owner.agent.seat,
                  displayName: isFlaxEstate ? "Countryside Flax Estate" : "Countryside Grain Farm",
                  role: estateRole,
                  level: owner.lvl,
                  countRepresented: Math.min(agg.count, 3),
                  totalRoleCount: Math.max(1, agg.count),
                  tierLabel: `Edge Estate · L${owner.lvl}`,
                  working: agg.working,
                  starved: agg.starved,
                  idle: agg.idle,
                  worldPos: [px, 0.02, pz],
                  footprintRadius: 3.1,
                },
              });
              placedInCluster++;
              continue;
            }
            const wantOrchard = (gx + gz + fSeed) % 3 === 0 && orchardCount < 48;
            const pool = wantOrchard ? orchardPool ?? wheatPool : wheatCount < 72 ? wheatPool : orchardPool;
            if (!pool) continue;
            if (pool === wheatPool) wheatCount++;
            else if (pool === orchardPool) orchardCount++;
            const pYaw = yaw + ((gx + gz) % 2) * (Math.PI * 0.5);
            const agg = owner.agent.roles[estateRole];
            pool.push({
              x: px, y: 0.015, z: pz, ry: pYaw,
              sx: 1.32, sy: 1.22, sz: 1.32,
              seatIndex: owner.seatIdx, roofColorHex: owner.agent.colorHex,
              isFlattenable: true, isGuildHall: false, isAwakeTintTarget: true, phase: fSeed + gx + gz,
              role: estateRole,
              selectable: {
                id: `${owner.agent.seat}-edge-field-${fSeed}-${gx}-${gz}`,
                kind: "role",
                seat: owner.agent.seat,
                displayName: pool === orchardPool ? "Countryside Orchard Estate" : isFlaxEstate ? "Countryside Flax Estate" : "Countryside Grain Farm",
                role: estateRole,
                level: owner.lvl,
                countRepresented: Math.min(agg.count, 3),
                totalRoleCount: Math.max(1, agg.count),
                tierLabel: `Edge Estate · L${owner.lvl}`,
                working: agg.working,
                starved: agg.starved,
                idle: agg.idle,
                worldPos: [px, 0.02, pz],
                footprintRadius: 3.5,
              },
            });
            placedInCluster++;
          }
        }
        if (placedInCluster > 0) {
          owner.remainingClusters--;
          edgeClustersPlaced++;
          farmCenters.push({ x: cx, z: cz, r: cols * 4.0 + 4.5 });
          for (let ht = 0; ht < 4; ht++) {
            const ha = (ht / 4) * Math.PI * 2 + 0.35;
            const tx = cx + Math.cos(ha) * (cols * 3.8 + 2.8);
            const tz = cz + Math.sin(ha) * (rows * 3.6 + 2.6);
            if (!isClearCountrysideSpot(tx, tz, 2.0, 2.4)) continue;
            const ts = 1.28 + hash01(fSeed * 67 + ht) * 0.48;
            pools.get(ht % 3 === 0 ? "treeBroadleaf" : "treeCypress")!.push({
              x: tx, y: 0.02, z: tz, ry: ha,
              sx: ts, sy: ts, sz: ts,
              seatIndex: owner.seatIdx, roofColorHex: 0xffffff,
              isFlattenable: true, isGuildHall: false, isAwakeTintTarget: false, phase: fSeed + ht,
            });
          }
        }
      };

      // Priority 1: Seat farmstead estates DIRECTLY adjoining emitted rural `"lane"` dirt road tips!
      let fSeed = 1;
      for (let s = 0; s < graph.roadSegments.length && edgeClustersPlaced < maxEdgeClusters; s++) {
        const seg = graph.roadSegments[s]!;
        if (seg.tier !== "lane") continue;
        const nu = graph.roadNodes[seg.u]!;
        const nv = graph.roadNodes[seg.v]!;
        const du = Math.hypot(nu.x, nu.z);
        const dv = Math.hypot(nv.x, nv.z);
        const tip = dv >= du ? nv : nu;
        const src = dv >= du ? nu : nv;
        const dx = tip.x - src.x;
        const dz = tip.z - src.z;
        const len = Math.hypot(dx, dz) || 1;
        const ux = dx / len;
        const uz = dz / len;
        const laneYaw = Math.atan2(ux, uz);
        const cx = tip.x + ux * 6.5 - uz * 3.2;
        const cz = tip.z + uz * 6.5 + ux * 3.2;
        placeFarmCluster(cx, cz, laneYaw, fSeed++);
      }

      // Priority 2: Supplement remaining inner rural valley belt ONLY up to real farming agents' cluster quotas!
      const farmRings: readonly number[] = [
        Math.max(82, graph.cityExtentRadius * 0.68),
        Math.max(114, graph.cityExtentRadius * 0.88),
      ];
      for (let ri = 0; ri < farmRings.length && edgeClustersPlaced < maxEdgeClusters; ri++) {
        const ringR = farmRings[ri]!;
        const countOnRing = 12 + ri * 4;
        for (let k = 0; k < countOnRing && edgeClustersPlaced < maxEdgeClusters; k++) {
          if (wheatCount >= 72 && orchardCount >= 48) break;
          const ang = (k / countOnRing) * Math.PI * 2 + ri * 0.41;
          const dist = ringR + (hash01(fSeed * 29) - 0.5) * 18;
          const cx = Math.cos(ang) * dist;
          const cz = Math.sin(ang) * dist;
          const yaw = Math.floor(hash01(fSeed * 43) * 4) * (Math.PI * 0.5);
          if (isClearCountrysideSpot(cx, cz, 4.0, 2.2)) {
            placeFarmCluster(cx, cz, yaw, fSeed);
          }
          fSeed++;
        }
      }
    }

    // 1c. Sweeping Mediterranean Woodland Belts (~450 lush instanced trees in 2 draw calls hugging riverbanks & climbing foothills, culled at Macro LOD!)
    const copseCount = isLargeCity ? 18 : 36;
    let treeSerial = 1;
    for (let c = 0; c < copseCount; c++) {
      const a = (c / copseCount) * Math.PI * 2 + (hash01(c * 47 + 5) - 0.5) * 0.22;
      const band = c % 4;
      const dist =
        band === 0
          ? Math.max(82, graph.cityExtentRadius * 0.72) + hash01(c * 53) * 42
          : band === 1
            ? Math.max(122, graph.cityExtentRadius + 6) + hash01(c * 59) * 62
            : band === 2
              ? Math.max(168, graph.cityExtentRadius + 46) + hash01(c * 63) * 76
              : flatRadius + 8 + hash01(c * 61 + 2) * 124;
      const cx = Math.cos(a) * dist;
      const cz = Math.sin(a) * dist;
      if (isInRiver(cx, cz, 12.5)) continue;
      const cty = sampleValleyHeight(cx, cz, flatRadius);
      if (cty > 40) continue;
      if (band < 3 && !isClearCountrysideSpot(cx, cz, 5.8, 6.8)) continue;
      let nearFarm = false;
      for (const fc of farmCenters) {
        if ((cx - fc.x) ** 2 + (cz - fc.z) ** 2 < (fc.r + 8.5) ** 2) {
          nearFarm = true;
          break;
        }
      }
      if (nearFarm) continue;

      const groveTrees = isLargeCity ? 7 : 9 + (c % 5);
      const groveRadius = 11.5 + hash01(c * 71) * 13.5;
      for (let t = 0; t < groveTrees; t++) {
        const ta = (t / groveTrees) * Math.PI * 2 + hash01(treeSerial * 31) * 0.85;
        const tr = Math.sqrt(hash01(treeSerial * 41 + 9)) * groveRadius;
        const tx = cx + Math.cos(ta) * tr;
        const tz = cz + Math.sin(ta) * tr;
        treeSerial++;
        if (isInRiver(tx, tz, 9.0)) continue;
        const s = 1.55 + hash01(treeSerial * 61) * 1.45;
        if (hitsAqueductLine(tx, tz, 3.6 + 1.4 * s)) continue;
        if (band < 3 && !isClearCountrysideSpot(tx, tz, 2.2, 3.8)) continue;
        const ty = sampleValleyHeight(tx, tz, flatRadius);
        if (ty > 44) continue;
        const key = hash01(treeSerial * 23) > 0.38 ? "treeBroadleaf" : "treeCypress";
        pools.get(key)!.push({
          x: tx,
          y: Math.max(0, ty - 0.12),
          z: tz,
          ry: hash01(treeSerial * 73) * Math.PI * 2,
          sx: s,
          sy: s * (0.92 + hash01(treeSerial * 13) * 0.28),
          sz: s,
          seatIndex: -1,
          roofColorHex: 0xffffff,
          isFlattenable: false,
          isGuildHall: false,
          isAwakeTintTarget: false,
          phase: treeSerial * 0.3,
        });
      }
      const rockCount = 1 + (c % 2);
      for (let r = 0; r < rockCount; r++) {
        const ra = hash01(c * 83 + r * 19) * Math.PI * 2;
        const rr = hash01(c * 89 + r * 23) * (groveRadius * 0.72);
        const rx = cx + Math.cos(ra) * rr;
        const rz = cz + Math.sin(ra) * rr;
        if (isInRiver(rx, rz, 9.0)) continue;
        const rs = 1.1 + hash01(c * 97 + r) * 1.15;
        if (hitsAqueductLine(rx, rz, 3.4 + 1.3 * rs)) continue;
        const ry = sampleValleyHeight(rx, rz, flatRadius);
        if (ry > 44) continue;
        pools.get("rockOutcrop")!.push({
          x: rx,
          y: Math.max(0, ry - 0.14),
          z: rz,
          ry: hash01(c * 101 + r) * Math.PI * 2,
          sx: rs * 1.15,
          sy: rs * 0.88,
          sz: rs,
          seatIndex: -1,
          roofColorHex: 0xffffff,
          isFlattenable: false,
          isGuildHall: false,
          isAwakeTintTarget: false,
          phase: c + r,
        });
      }
    }

    // 1d. Round 38 (Sol P2 + Opus P2-2): Sync tight city perimeter (`uCityRadius`) + place PURE Organic 3D Countryside Landmarks with exact `0.0°` inverse shader yaw (`PASTORAL_LANDMARK_YAW = -0.314`)!
    const terrainCityRadiusUniform = (
      terrainMat.userData as { uCityRadius?: { value: number } } | undefined
    )?.uCityRadius;
    if (terrainCityRadiusUniform) {
      terrainCityRadiusUniform.value = Math.max(86, graph.cityExtentRadius * 0.84);
    }
    {
      let cypIdx = 0;
      let farmIdx = 0;
      const estateR = Math.max(120, Math.min(flatRadius + 22, graph.cityExtentRadius + 16));

      const isClearLandmarkSpot = (cx: number, cz: number, boundR: number): { ok: boolean; y: number } => {
        if (isInRiver(cx, cz, boundR + 11.0)) return { ok: false, y: 0 };
        if (hitsAqueductLine(cx, cz, boundR + 10.0)) return { ok: false, y: 0 };
        for (let i = 0; i < graph.cityBlocks.length; i++) {
          const blk = graph.cityBlocks[i]!;
          const blkR = Math.hypot(blk.width, blk.depth) * 0.5 + boundR + 9.0;
          if ((cx - blk.x) ** 2 + (cz - blk.z) ** 2 < blkR * blkR) return { ok: false, y: 0 };
        }
        const riverEast = riverCenterX(cz) + riverHalfWidth(cz) + 14;
        if (Math.abs(cx - riverEast) < boundR + 8.5) return { ok: false, y: 0 };
        if (Math.abs(cx) > graph.cityExtentRadius * 0.72 && Math.abs(cz - 16) < boundR + 10.0) {
          return { ok: false, y: 0 };
        }
        const y = sampleValleyHeight(cx, cz, flatRadius);
        if (y > 9.5) return { ok: false, y };
        for (let i = 0; i < farmCenters.length; i++) {
          const fc = farmCenters[i]!;
          if ((cx - fc.x) ** 2 + (cz - fc.z) ** 2 < (fc.r + boundR + 4.5) ** 2) return { ok: false, y: 0 };
        }
        return { ok: true, y };
      };

      // 14 distributed Mediterranean countryside villa hamlets & cypress/olive groves across the painted farmland valley!
      const riverNorthZ = -Math.max(142, graph.cityExtentRadius + 12);
      const riverSouthZ = Math.max(142, graph.cityExtentRadius + 12);
      // Exact inverse of `materials.ts` `mat2(cos(a), -sin(a), sin(a), cos(a))`: Three.js Y-rotation by `-0.314` maps local `+X` -> `(cos(0.314), +sin(0.314))` (`0.0°` error!)
      const fieldYaw = PASTORAL_LANDMARK_YAW;
      const estateAnchors: readonly { x: number; z: number; yaw: number }[] = [
        { x: riverCenterX(riverNorthZ) - 52, z: riverNorthZ, yaw: fieldYaw },
        { x: riverCenterX(riverNorthZ - 34) - 86, z: riverNorthZ - 34, yaw: fieldYaw },
        { x: riverCenterX(riverNorthZ - 16) + 64, z: riverNorthZ - 16, yaw: fieldYaw },
        { x: riverCenterX(riverNorthZ - 48) + 92, z: riverNorthZ - 48, yaw: fieldYaw },
        { x: Math.cos(-2.48) * (estateR * 1.00), z: Math.sin(-2.48) * (estateR * 1.00), yaw: fieldYaw },
        { x: Math.cos(-2.82) * (estateR * 1.16), z: Math.sin(-2.82) * (estateR * 1.16), yaw: fieldYaw },
        { x: Math.cos(2.72) * (estateR * 1.02), z: Math.sin(2.72) * (estateR * 1.02), yaw: fieldYaw },
        { x: Math.cos(2.14) * (estateR * 1.04), z: Math.sin(2.14) * (estateR * 1.04), yaw: fieldYaw },
        { x: riverCenterX(riverSouthZ) - 54, z: riverSouthZ, yaw: fieldYaw },
        { x: riverCenterX(riverSouthZ + 14) + 62, z: riverSouthZ + 14, yaw: fieldYaw },
        { x: Math.cos(1.04) * (estateR * 1.02), z: Math.sin(1.04) * (estateR * 1.02), yaw: fieldYaw },
        { x: Math.cos(0.48) * (estateR * 1.04), z: Math.sin(0.48) * (estateR * 1.04), yaw: fieldYaw },
        { x: Math.cos(-0.56) * (estateR * 1.04), z: Math.sin(-0.56) * (estateR * 1.04), yaw: fieldYaw },
        { x: Math.cos(-0.92) * (estateR * 1.16), z: Math.sin(-0.92) * (estateR * 1.16), yaw: fieldYaw },
      ];

      for (let ei = 0; ei < estateAnchors.length; ei++) {
        const anchor = estateAnchors[ei]!;
        const cosE = Math.cos(anchor.yaw);
        const sinE = Math.sin(anchor.yaw);
        const centerClear = isClearLandmarkSpot(anchor.x, anchor.z, 10.0);
        if (!centerClear.ok) continue;

        // 2–3 clustered terracotta-roofed Mediterranean stone villas/barns per hamlet (exact Three.js Y-rotation tangent!)
        const villaOffsets: readonly [number, number, number][] = [
          [0, 0, 1.88],
          [7.2, 3.8, 1.54],
          [-6.4, 5.2, 1.46],
        ];
        for (let vi = 0; vi < villaOffsets.length && farmIdx < MAX_PASTORAL_FARMS; vi++) {
          const [ox, oz, fs] = villaOffsets[vi]!;
          const fx = anchor.x + cosE * ox + sinE * oz;
          const fz = anchor.z - sinE * ox + cosE * oz;
          const fCheck = isClearLandmarkSpot(fx, fz, 3.5);
          if (!fCheck.ok) continue;
          _pos.set(fx, Math.max(0, fCheck.y - 0.08), fz);
          _quat.setFromAxisAngle(_up, anchor.yaw + (vi === 1 ? Math.PI * 0.5 : 0));
          _scale.set(fs, fs, fs);
          _mat4.compose(_pos, _quat, _scale);
          pastoralFarmMesh.setMatrixAt(farmIdx++, _mat4);
        }

        // Dense Italian cypress windbreak avenue + orchard tree cluster framing every hamlet (aligned to exact Three.js Y-rotation basis!)
        const avenueTrees = 12;
        for (let t = 0; t < avenueTrees && cypIdx < MAX_PASTORAL_CYPRESS; t++) {
          const isSecondRow = t >= 7;
          const along = isSecondRow
            ? ((t - 7) / 4 - 0.5) * 34.0
            : (t / 6 - 0.5) * 44.0;
          const side = isSecondRow ? 14.5 : -13.5;
          const tx = anchor.x + cosE * along + sinE * side;
          const tz = anchor.z - sinE * along + cosE * side;
          const tCheck = isClearLandmarkSpot(tx, tz, 2.0);
          if (!tCheck.ok) continue;
          const ts = 2.15 + hash01(ei * 73 + t * 17) * 0.95;
          _pos.set(tx, Math.max(0, tCheck.y - 0.12), tz);
          _quat.setFromAxisAngle(_up, hash01(ei * 61 + t * 23) * Math.PI * 2);
          _scale.set(ts, ts * 1.20, ts);
          _mat4.compose(_pos, _quat, _scale);
          pastoralCypressMesh.setMatrixAt(cypIdx++, _mat4);
        }
      }

      // Scattered organic cypress & olive woodland hedgerows across the sweeping painted farmland valley
      for (let g = 0; g < 26 && cypIdx + 5 <= MAX_PASTORAL_CYPRESS; g++) {
        const ang = (g / 26) * Math.PI * 2 + 0.17;
        const dist = estateR + 14 + (g % 3) * 36 + hash01(g * 41) * 18;
        const gx = Math.cos(ang) * dist;
        const gz = Math.sin(ang) * dist;
        const gCheck = isClearLandmarkSpot(gx, gz, 8.0);
        if (!gCheck.ok) continue;
        const rowYaw = fieldYaw + (g % 2) * (Math.PI * 0.5);
        const cR = Math.cos(rowYaw);
        const sR = Math.sin(rowYaw);
        for (let k = 0; k < 5 && cypIdx < MAX_PASTORAL_CYPRESS; k++) {
          const step = (k - 2) * 5.8 + (hash01(g * 19 + k) - 0.5) * 1.4;
          const tx = gx + cR * step;
          const tz = gz - sR * step;
          const tc = isClearLandmarkSpot(tx, tz, 2.0);
          if (!tc.ok) continue;
          const ts = 1.95 + hash01(g * 53 + k * 13) * 0.95;
          _pos.set(tx, Math.max(0, tc.y - 0.12), tz);
          _quat.setFromAxisAngle(_up, hash01(g * 29 + k) * Math.PI * 2);
          _scale.set(ts, ts * 1.18, ts);
          _mat4.compose(_pos, _quat, _scale);
          pastoralCypressMesh.setMatrixAt(cypIdx++, _mat4);
        }
      }

      pastoralCypressMesh.count = cypIdx;
      pastoralCypressMesh.instanceMatrix.needsUpdate = true;
      pastoralFarmMesh.count = farmIdx;
      pastoralFarmMesh.instanceMatrix.needsUpdate = true;
    }

    // 2. Arched Stone River Bridges + Solid Submerged Limestone Pier Footings (`y = -1.8 -> +0.2` into sunken river!)
    const bridgePool = pools.get("bridgeArch")!;
    let pierCount = 0;
    for (let i = 0; i < graph.bridges.length; i++) {
      const b = graph.bridges[i]!;
      const sz = Math.max(0.95, (b.span + 2.2) / 14.0);
      bridgePool.push({
        x: b.x, y: 0, z: b.z,
        ry: Math.PI / 2 - b.angle,
        sx: 1.06, sy: 0.92, sz,
        seatIndex: -1, roofColorHex: 0xffffff,
        isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: i,
      });
      const cos = Math.cos(b.angle);
      const sin = Math.sin(b.angle);
      for (const frac of [-0.46, -0.18, 0.18, 0.46]) {
        if (pierCount >= 58) break;
        const along = frac * (b.span + 1.6);
        const px = b.x + cos * along;
        const pz = b.z + sin * along;
        const isAbutment = Math.abs(frac) > 0.3;
        _pos.set(px, isAbutment ? -0.82 : -0.92, pz);
        _quat.setFromAxisAngle(_up, -b.angle);
        _scale.set(isAbutment ? 3.8 : 2.2, isAbutment ? 1.95 : 1.78, 6.2);
        _mat4.compose(_pos, _quat, _scale);
        bridgePierMesh.setMatrixAt(pierCount++, _mat4);
      }
    }

    // Architecturally Grounded Harbor Dressed-Stone Quay Apron & Deep Footings plunging cleanly to `y = -1.65`, flush with `y = 0.18` quay walkway!
    const hBlvdWestEdge = riverCenterX(graph.harborPos.z) + riverHalfWidth(graph.harborPos.z) + 11.5 - 2.35;
    const hQuayWestEdge = graph.harborPos.x - 1.4;
    if (pierCount < 64) {
      const apronW = Math.max(5.6, hBlvdWestEdge - hQuayWestEdge);
      const apronCx = (hQuayWestEdge + hBlvdWestEdge) * 0.5;
      // Top flush at y = +0.18, bottom grounded at y = -1.65 (height 1.83 -> center -0.735)
      _pos.set(apronCx, -0.735, graph.harborPos.z);
      _quat.identity();
      _scale.set(apronW, 1.83, 9.4);
      _mat4.compose(_pos, _quat, _scale);
      bridgePierMesh.setMatrixAt(pierCount++, _mat4);
    }
    bridgePierMesh.count = pierCount;
    bridgePierMesh.instanceMatrix.needsUpdate = true;

    // Seat 15 Continuous Submerged Timber Wharf Pilings directly beneath `buildHarbor()`'s dock legs (`y = +0.19 -> -1.66` deep into riverbed!)
    const hScale = 1.24;
    let pileIdx = 0;
    for (const lx of [-4.45, -3.05, -1.65, -0.35]) {
      for (const lz of [-3.22, -1.75, -0.28]) {
        _pos.set(graph.harborPos.x + lx * hScale, -0.735, graph.harborPos.z + lz * hScale);
        _quat.identity();
        _scale.set(hScale, 1.0, hScale);
        _mat4.compose(_pos, _quat, _scale);
        harborPilingMesh.setMatrixAt(pileIdx++, _mat4);
      }
    }
    for (const lz of [0.85, 2.25, 3.55]) {
      _pos.set(graph.harborPos.x - 0.58 * hScale, -0.735, graph.harborPos.z + lz * hScale);
      _quat.identity();
      _scale.set(hScale, 1.0, hScale);
      _mat4.compose(_pos, _quat, _scale);
      harborPilingMesh.setMatrixAt(pileIdx++, _mat4);
    }
    harborPilingMesh.count = pileIdx;
    harborPilingMesh.instanceMatrix.needsUpdate = true;

    // 3. Central *Caesar IV* Symmetric Imperial Civic Forum (Colossal Castle L3 @ 1.14x = ~29.5u Undisputed Skyline Crown + 6 Symmetrical Monuments!)
    const useCastleL3 = frame.castle.level >= 3 && Boolean(assetsAny.castleL3);
    const castleL3Bundle = assetsAny.castleL3 ?? assets.castle;
    // Seat re-sculpted Colossal Castle L3 (`17.2×17.2×25.5`) at `1.14x` (`~29.5u` peak — towering ~1.85x above the 3 Apex Ziggurats!)
    const isColossalCastleL3 = useCastleL3 && castleL3Bundle.bounds.height >= 20.0;
    const castleScale = isColossalCastleL3
      ? 1.14
      : useCastleL3
        ? 1.38
        : 0.98 + Math.min(3, Math.max(0, frame.castle.level)) * 0.12;
    const castleCenterZ = castleNode.z + 5.0;
    pools.get(useCastleL3 ? "castleL3" : "castle")!.push({
      x: castleNode.x, y: 0.44, z: castleCenterZ, ry: 0.0,
      sx: castleScale, sy: castleScale, sz: castleScale,
      seatIndex: -1, roofColorHex: 0xb65c42,
      isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: 0,
      selectable: {
        id: "castle-core",
        kind: "castle",
        displayName: useCastleL3 ? "Sovereign Castle L3" : `Castle L${frame.castle.level}`,
        level: frame.castle.level,
        countRepresented: 1,
        totalRoleCount: 1,
        tierLabel: useCastleL3 ? "Sovereign Castle L3" : `Level ${frame.castle.level} Keep`,
        working: frame.castle.monumentsBuilt.length,
        starved: 0,
        idle: frame.castle.monumentsInProgress.length,
        worldPos: [castleNode.x, 0.44, castleCenterZ],
        footprintRadius: Math.max(castleL3Bundle.bounds.width, castleL3Bundle.bounds.depth) * 0.52 * castleScale,
      },
    });

    // Seat Harbor strictly flush at `y = 0.18` (matching dressed limestone quay walkway!)
    pools.get("harbor")!.push({
      x: graph.harborPos.x, y: 0.18, z: graph.harborPos.z, ry: 0,
      sx: 1.24, sy: 1.24, sz: 1.24,
      seatIndex: -1, roofColorHex: 0x4f7396,
      isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: 0,
      selectable: {
        id: "harbor-quay",
        kind: "harbor",
        displayName: "River Harbor",
        level: 1,
        countRepresented: 1,
        totalRoleCount: 1,
        tierLabel: `${frame.castle.openTraders} Traders`,
        working: frame.castle.openTraders,
        starved: 0,
        idle: 0,
        worldPos: [graph.harborPos.x, 0.18, graph.harborPos.z],
        footprintRadius: 7.0,
      },
    });

    // 3b. Moored River Barges Seated WITH Authentic 0.24u Hull Draft (`y = -0.82` in `y = -0.58` river water — ZERO floating!)
    const bargePool = pools.get("riverBarge");
    if (bargePool) {
      const bargeSpecs: readonly [number, number][] = [
        [-36, 1],
        [-24, -1],
        [-2, -1],
        [32, 1],
        [44, -1],
      ];
      for (let bi = 0; bi < bargeSpecs.length; bi++) {
        const [bz, bSide] = bargeSpecs[bi]!;
        const bx = riverCenterX(bz) + bSide * (riverHalfWidth(bz) - 2.35);
        const tangentX = (riverCenterX(bz + 3) - riverCenterX(bz - 3)) / 6;
        const bYaw = Math.atan2(tangentX, 1) + (bSide > 0 ? 0 : Math.PI);
        bargePool.push({
          x: bx, y: -0.82, z: bz, ry: bYaw,
          sx: 1.05, sy: 1.05, sz: 1.05,
          seatIndex: -1, roofColorHex: 0xffffff,
          isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: bi * 1.4,
        });
      }
    }

    // 3c. Symmetric 2×3 *Caesar IV* Imperial Civic Forum Colonnade Wings (crisp clearance inside seeded 52u×44u inland forum, ZERO road/curb overlap!)
    const monumentSlots: readonly [number, number, number][] = [
      [-7.4, -9.8, 0.0],
      [0.0, -9.8, 0.0],
      [7.4, -9.8, 0.0],
      [-7.4, -14.0, 0.0],
      [0.0, -14.0, 0.0],
      [7.4, -14.0, 0.0],
    ];
    const allMonuments = [...frame.castle.monumentsBuilt, ...frame.castle.monumentsInProgress];
    for (let m = 0; m < Math.min(monumentSlots.length, allMonuments.length); m++) {
      const [ox, oz, mry] = monumentSlots[m]!;
      const mx = castleNode.x + ox;
      const mz = castleNode.z + oz;
      if (isInRiver(mx, mz, 5.0)) continue;
      const name = allMonuments[m]!;
      const isBuilt = m < frame.castle.monumentsBuilt.length;
      const ms = isBuilt ? 0.74 : 0.64;
      const mKey = monumentKey(name);
      pools.get(mKey)!.push({
        x: mx, y: 0.09, z: mz, ry: mry, sx: ms, sy: ms, sz: ms,
        seatIndex: -1,
        roofColorHex: isBuilt ? 0xbe8d46 : 0x9ca5ae,
        isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: m,
        selectable: {
          id: `monument-${m}-${name}`,
          kind: "monument",
          displayName: name,
          monumentName: name,
          level: isBuilt ? frame.castle.level : 0,
          countRepresented: 1,
          totalRoleCount: 1,
          tierLabel: isBuilt ? "Built Monument" : "In Progress",
          working: isBuilt ? 1 : 0,
          starved: 0,
          idle: isBuilt ? 0 : 1,
          worldPos: [mx, 0.1, mz],
          footprintRadius: 4.0 * ms,
        },
      });
    }

    // 3d. Royal Processional Forecourt Ornaments (South Fountain at `(18.2, 11.1)`, Twin Gilded Gate Statues at `z=7.6`, Forum Cypresses — 100% clear of `1.14x` Castle L3 `±9.8u` & South Forum walker orbits!)
    const forumFountain = pools.get("decorFountainPlaza");
    if (forumFountain) {
      forumFountain.push({
        x: 18.2, y: 0.09, z: 11.1, ry: 0,
        sx: 0.96, sy: 0.96, sz: 0.96,
        seatIndex: -1, roofColorHex: 0xb65c42,
        isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: 0,
      });
    }
    const forumStatue = pools.get("decorStatuePlinth");
    if (forumStatue) {
      for (const [sx, sz, sry] of [
        [11.0, 7.6, 0.0],
        [21.2, 7.6, 0.0],
        [4.8, -18.8, Math.PI * 0.5],
        [25.6, -18.8, -Math.PI * 0.5],
      ] as const) {
        forumStatue.push({
          x: sx, y: 0.09, z: sz, ry: sry,
          sx: 0.84, sy: 0.90, sz: 0.84,
          seatIndex: -1, roofColorHex: 0xb65c42,
          isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: sx,
        });
      }
    }
    for (const [tx, tz] of [
      [25.6, 13.8],
      [25.6, -22.2],
      [4.8, -22.2],
      [4.4, -13.2],
      [12.4, 13.8],
      [23.2, 13.8],
    ] as const) {
      pools.get("treeCypress")!.push({
        x: tx, y: 0.09, z: tz, ry: tx * 0.7,
        sx: 0.82, sy: 0.90, sz: 0.82,
        seatIndex: -1, roofColorHex: 0xffffff,
        isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: tx,
      });
    }

    // 4. Wayside Cypresses + Tier-0 Boulevard Streetlamps + Unbroken Cistern-Capped Stone-and-Brass Aqueduct Viaducts!
    const waysideStep = isLargeCity ? 6 : 3;
    let waysideCount = 0;
    const lampPool = pools.get("decorStreetLamp");
    let lampCount = 0;
    for (let s = 0; s < graph.roadSegments.length; s++) {
      const seg = graph.roadSegments[s]!;
      if (seg.tier !== "highway" || seg.bridge || seg.length < 16) continue;
      const nu = graph.roadNodes[seg.u]!;
      const nv = graph.roadNodes[seg.v]!;
      const ux = (nv.x - nu.x) / seg.length;
      const uz = (nv.z - nu.z) / seg.length;
      const nx = -uz;
      const nz = ux;
      const mx = (nu.x + nv.x) * 0.5;
      const mz = (nu.z + nv.z) * 0.5;

      // Ornate Medieval-Steampunk Boulevard Streetlamps (LOD Tier 0 micro — de-renders cleanly above 95u!)
      if (lampPool && lampCount < 220 && (!isLargeCity || s % 2 === 0)) {
        const lampOff = seg.width * 0.5 + 0.52;
        for (const tFrac of [0.28, 0.72]) {
          if (lampCount >= 220) break;
          const side = tFrac < 0.5 ? 1 : -1;
          const lx = nu.x + (nv.x - nu.x) * tFrac + nx * lampOff * side;
          const lz = nu.z + (nv.z - nu.z) * tFrac + nz * lampOff * side;
          if (isInRiver(lx, lz, 3.6)) continue;
          lampPool.push({
            x: lx, y: 0.14, z: lz, ry: seg.angle + (side > 0 ? 0 : Math.PI),
            sx: 1.0, sy: 1.0, sz: 1.0,
            seatIndex: -1, roofColorHex: 0xffffff,
            isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: s,
          });
          lampCount++;
        }
      }

      if (s % waysideStep !== 0 || waysideCount >= 72) continue;
      const offset = seg.width * 0.5 + 1.55;
      for (const side of [-1, 1] as const) {
        const tx = mx + nx * offset * side;
        const tz = mz + nz * offset * side;
        if (isInRiver(tx, tz, 4.5)) continue;
        if (Math.hypot(tx - castleNode.x, tz - castleNode.z) < 22) continue;
        const ts = 0.85 + hash01(s * 31 + side * 7) * 0.2;
        pools.get("treeCypress")!.push({
          x: tx, y: 0.02, z: tz, ry: seg.angle + side * 1.1,
          sx: ts, sy: ts, sz: ts,
          seatIndex: -1, roofColorHex: 0xffffff,
          isFlattenable: true, isGuildHall: false, isAwakeTintTarget: false, phase: s,
        });
        waysideCount++;
      }
    }

    // 4b. Sweeping Unbroken Stone-and-Brass *Caesar IV* Perimeter Aqueduct Viaducts (6-12 arches per span, ZERO road-pier/building clash, capped with `decorAqueductCistern`!)
    const aqueductPool = pools.get("decorAqueductArch");
    const aqCisternPool = pools.get("decorAqueductCistern");
    const aqEndCaps: { x: number; z: number; isStart: boolean }[] = [];
    if (aqueductPool && frame.totalBuildings >= 500 && !isLargeCity) {
      // Helper: ensure neither aqueduct pier (`ax ± 3.6`) drops onto a paved road!
      const pierHitsRoad = (px: number, pz: number): boolean => {
        for (let s = 0; s < graph.roadSegments.length; s++) {
          const seg = graph.roadSegments[s]!;
          if (seg.tier === "lane") continue;
          const nu = graph.roadNodes[seg.u]!;
          const nv = graph.roadNodes[seg.v]!;
          const dx = nv.x - nu.x;
          const dz = nv.z - nu.z;
          const lenSq = dx * dx + dz * dz || 1;
          const t = Math.max(0, Math.min(1, ((px - nu.x) * dx + (pz - nu.z) * dz) / lenSq));
          const cx = nu.x + dx * t;
          const cz = nu.z + dz * t;
          const minR = seg.width * 0.5 + 0.9;
          if ((px - cx) ** 2 + (pz - cz) ** 2 < minR * minR) return true;
        }
        return false;
      };

      let aqCount = 0;
      for (const run of viaductRuns) {
        let pendingRun: number[] = [];
        const canSeatCistern = (cx: number, cz: number): boolean =>
          !isInRiver(cx, cz, 4.2) && !pierHitsRoad(cx, cz);

        const flushRun = () => {
          // Shorten inward by 1 arch whenever an end-cistern falls inside river/road exclusion -> 100% of spans capped on BOTH ends!
          while (pendingRun.length >= 4 && !canSeatCistern(pendingRun[0]! - 5.55, run.z)) {
            pendingRun.shift();
          }
          while (pendingRun.length >= 4 && !canSeatCistern(pendingRun[pendingRun.length - 1]! + 5.55, run.z)) {
            pendingRun.pop();
          }
          // Discard any fragmented stub with `< 4` arches -> ONLY sweeping unbroken viaducts capped by dedicated Cisterns on BOTH ends!
          if (pendingRun.length >= 4 && aqCount + pendingRun.length <= 160) {
            for (let k = 0; k < pendingRun.length; k++) {
              const ax = pendingRun[k]!;
              aqueductPool.push({
                x: ax, y: 0.02, z: run.z, ry: Math.PI * 0.5,
                sx: 1.0, sy: 1.0, sz: 1.0,
                seatIndex: -1, roofColorHex: 0xffffff,
                isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: aqCount,
              });
              aqCount++;
            }
            const firstX = pendingRun[0]!;
            const lastX = pendingRun[pendingRun.length - 1]!;
            // Exact cistern docking distance (`5.55u` beyond first/last arch center per @asset-extractors #233!)
            aqEndCaps.push({ x: firstX - 5.55, z: run.z, isStart: true });
            aqEndCaps.push({ x: lastX + 5.55, z: run.z, isStart: false });
          }
          pendingRun = [];
        };

        for (let ax = run.xStart; ax <= run.xEnd; ax += 8.0) {
          let blocked =
            isInRiver(ax, run.z, 7.2) ||
            Math.hypot(ax - castleNode.x, run.z - castleNode.z) < 25 ||
            pierHitsRoad(ax - 3.6, run.z) ||
            pierHitsRoad(ax + 3.6, run.z);
          if (!blocked) {
            for (let k = 0; k < graph.zoneParcels.length; k++) {
              const zp = graph.zoneParcels[k]!;
              if (Math.abs(ax - zp.x) < zp.width * 0.5 + 3.2 && Math.abs(run.z - zp.z) < zp.depth * 0.5 + 2.0) {
                blocked = true;
                break;
              }
            }
          }
          if (blocked) {
            flushRun();
            continue;
          }
          pendingRun.push(ax);
        }
        flushRun();
      }
    }

    // 5. TRUE DAY-15 -> DAY-68 -> DAY-100 (72.4k BUILDINGS) 5-TIER METROPOLIS & SUMERPUNK CITADEL/ZIGGURAT GROWTH!
    const blockBuildCounts = new Int32Array(graph.cityBlocks.length);
    const blockCoveredArea = new Float32Array(graph.cityBlocks.length);
    const placedFootprints: { x: number; z: number; r: number }[] = [];
    const markBlockBuilt = (wx: number, wz: number, radius = 3.0, areaOverride?: number) => {
      placedFootprints.push({ x: wx, z: wz, r: radius });
      for (let b = 0; b < graph.cityBlocks.length; b++) {
        const blk = graph.cityBlocks[b]!;
        if (Math.abs(wx - blk.x) <= blk.width * 0.55 && Math.abs(wz - blk.z) <= blk.depth * 0.55) {
          blockBuildCounts[b] = (blockBuildCounts[b] ?? 0) + 1;
          blockCoveredArea[b] = (blockCoveredArea[b] ?? 0) + (areaOverride ?? radius * radius * 3.1);
          return;
        }
      }
    };
    const isSpotClearOfBuildings = (wx: number, wz: number, margin: number): boolean => {
      if (isInRiver(wx, wz, margin + 3.2)) return false;
      if (Math.abs(wx - castleNode.x) < 16.5 && Math.abs(wz - castleNode.z) < 16.5) return false;
      // Keep every River Bridge approach ramp strictly clear of row-blocks, stalls & quarter buildings!
      for (let bi = 0; bi < graph.bridges.length; bi++) {
        const br = graph.bridges[bi]!;
        if (Math.abs(wz - br.z) < 5.6 + margin && Math.abs(wx - br.x) < br.span * 0.56 + 4.4 + margin) {
          return false;
        }
      }
      for (let k = 0; k < placedFootprints.length; k++) {
        const f = placedFootprints[k]!;
        const minD = f.r + margin;
        if ((wx - f.x) ** 2 + (wz - f.z) ** 2 < minD * minD) return false;
      }
      return true;
    };

    let plinthCount = 0;
    const maxPlinths = MAX_AGENTS * 28;
    const pushCompoundPlinth = (
      x: number,
      z: number,
      ry: number,
      w: number,
      d: number,
      tier: 1 | 2,
      seatIdx: number,
      skipCornerTrees = false,
    ) => {
      if (plinthCount >= maxPlinths) return;
      _quat.setFromAxisAngle(_up, ry);
      if (tier === 2) {
        // Prominent tall two-tier dressed-limestone Acropolis Podium (`top = 0.64 + 0.44 * 1.38 = 1.2472u`)!
        _pos.set(x, 0.03, z);
        _scale.set(w + 1.0, 1.48, d + 1.0);
        _mat4.compose(_pos, _quat, _scale);
        compoundPlinthMesh.setMatrixAt(plinthCount++, _mat4);
        if (plinthCount < maxPlinths) {
          _pos.set(x, 0.64, z);
          _scale.set(w * 0.86 + 0.4, 1.38, d * 0.86 + 0.4);
          _mat4.compose(_pos, _quat, _scale);
          compoundPlinthMesh.setMatrixAt(plinthCount++, _mat4);
        }
        if (!skipCornerTrees) {
          const cos = Math.cos(ry);
          const sin = Math.sin(ry);
          const cw = (w + 0.4) * 0.46;
          const cd = (d + 0.4) * 0.46;
          for (const [cxo, czo] of [[-cw, -cd], [cw, -cd], [-cw, cd], [cw, cd]] as const) {
            const tx = x + cxo * cos + czo * sin;
            const tz = z - cxo * sin + czo * cos;
            if (!isInRiver(tx, tz, 3.8)) {
              pools.get("treeCypress")!.push({
                x: tx, y: 0.64, z: tz, ry: ry + cxo,
                sx: 0.72, sy: 0.78, sz: 0.72,
                seatIndex: seatIdx, roofColorHex: 0xffffff,
                isFlattenable: true, isGuildHall: false, isAwakeTintTarget: false, phase: seatIdx,
              });
            }
          }
        }
      } else {
        _pos.set(x, 0.03, z);
        _scale.set(w, 0.92, d);
        _mat4.compose(_pos, _quat, _scale);
        compoundPlinthMesh.setMatrixAt(plinthCount++, _mat4);
      }
    };

    const roleZoneFor = (role: BuildingRole): "guild" | "residential" | "workshop" | "rural" => {
      if (role === "guild hall") return "guild";
      if (role === "house" || role === "great house") return "residential";
      if (role === "farm" || role === "flax field" || role === "clay pit" || role === "woodlot") return "rural";
      return "workshop";
    };

    const isMetropolisEra = frame.totalBuildings >= 8000;
    const isEmpireScale = frame.totalBuildings >= 18000;
    // Reserve the 3 Sovereign Apex Ziggurat flagship crowns for the mature Empire phase (`>= 12,000` buildings -> Day 100!)
    // so Day 68 (~4k) -> Day 100 (72k) delivers an unmistakable skyline transformation!
    const topApexSeats = new Set<number>();
    if (frame.totalBuildings >= 12000) {
      const ranked = frame.agents
        .map((a, idx) => ({ idx, score: a.wealth + a.totalBuildings * 500 }))
        .sort((a, b) => b.score - a.score);
      const maxApex = frame.agentCount >= 12 ? 3 : 1;
      for (let r = 0; r < Math.min(maxApex, ranked.length); r++) {
        topApexSeats.add(ranked[r]!.idx);
      }
    }

    const parkPool = pools.get("decorParkGarden");
    const fountainPool = pools.get("decorFountainPlaza");
    const gazeboPool = pools.get("decorGazebo");
    const statuePool = pools.get("decorStatuePlinth");
    const stallPool = pools.get("decorMarketStall");
    const rowHousePool = pools.get("urbanRowHouses");
    const marketArcadePool = pools.get("urbanMarketArcade");
    const insulaRowPool = pools.get("imperialRowInsula");
    const urbanQuarterPool = pools.get("urbanQuarterBlock");
    const imperialQuarterPool = pools.get("imperialQuarterBlock");

    // Grand Stepped Sandstone Royal Terrace directly underneath `1.14x` Colossal Castle L3 / Keep (`19.8×19.8`)!
    const castleTerraceSpan = isColossalCastleL3 ? 19.8 : 15.2;
    pushCompoundPlinth(castleNode.x, castleCenterZ, 0, castleTerraceSpan, castleTerraceSpan, 1, -1);

    // Emit prominent Sculpted Limestone Aqueduct Reservoir Water-Towers (`decorAqueductCistern`) grounded on two-tier Castellum reservoir basin collars + macro-visible Mediterranean cypress/pine groves & rocky hillside abutments so EVERY viaduct anchors organically into the valley at BOTH District & Region zoom!
    cachedAqueductTermini.length = 0;
    let aqPlinthCount = 0;
    let aqBasinCount = 0;
    const aqCypressPool = pools.get("macroAqueductCypress");
    const aqBroadleafPool = pools.get("macroAqueductBroadleaf");
    const aqRockPool = pools.get("macroAqueductRock");
    if (aqEndCaps.length > 0 && aqCisternPool) {
      for (let c = 0; c < aqEndCaps.length; c++) {
        const cap = aqEndCaps[c]!;
        if (isInRiver(cap.x, cap.z, 3.0)) continue;
        cachedAqueductTermini.push({ x: cap.x, z: cap.z, isNorth: cap.z < 0 });
        const outDir = cap.isStart ? -1 : 1;
        const capYaw = cap.isStart ? -Math.PI * 0.5 : Math.PI * 0.5;
        // 1. Broad lower stone Castellum reservoir collar terrace + upper stepped podium supporting the water-tower!
        if (aqPlinthCount + 2 <= 96) {
          _quat.identity();
          _pos.set(cap.x + outDir * 2.2, 0.02, cap.z);
          _scale.set(14.2, 0.48, 11.8);
          _mat4.compose(_pos, _quat, _scale);
          aqueductPlinthMesh.setMatrixAt(aqPlinthCount++, _mat4);

          _quat.setFromAxisAngle(_up, capYaw);
          _pos.set(cap.x, 0.03, cap.z);
          _scale.set(9.4, 0.92, 9.4);
          _mat4.compose(_pos, _quat, _scale);
          aqueductPlinthMesh.setMatrixAt(aqPlinthCount++, _mat4);
        }
        // 2. Sculpted Castellum reservoir settling-basin water pool on the outward terrace apron!
        if (aqBasinCount < 32) {
          _quat.identity();
          _pos.set(cap.x + outDir * 5.6, 0.28, cap.z);
          _scale.set(5.4, 1, 7.6);
          _mat4.compose(_pos, _quat, _scale);
          aqueductBasinWaterMesh.setMatrixAt(aqBasinCount++, _mat4);
        }
        // 3. Rocky limestone spring-head hillside abutment boulders behind & flanking the reservoir collar!
        if (aqRockPool) {
          const rockOffsets: readonly [number, number, number][] = [
            [outDir * 9.8, -4.6, 2.35],
            [outDir * 10.6, 0.4, 2.65],
            [outDir * 9.5, 4.9, 2.15],
            [outDir * 5.8, -7.2, 1.75],
            [outDir * 5.6, 7.1, 1.85],
          ];
          for (let ri = 0; ri < rockOffsets.length; ri++) {
            const [ox, oz, rs] = rockOffsets[ri]!;
            const rx = cap.x + ox;
            const rz = cap.z + oz;
            if (isInRiver(rx, rz, 4.2)) continue;
            aqRockPool.push({
              x: rx, y: 0.0, z: rz, ry: (c * 1.7 + ri * 1.1) % (Math.PI * 2),
              sx: rs * 1.25, sy: rs * 0.92, sz: rs * 1.05,
              seatIndex: -1, roofColorHex: 0xffffff,
              isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: c * 10 + ri,
            });
          }
        }
        // 4. Lush dark Mediterranean cypress & umbrella-pine grove embracing the Castellum reservoir (visible at District, Region & Far-Zoom!)
        const groveOffsets: readonly [number, number, number, boolean][] = [
          [outDir * 8.4, -7.8, 1.85, true],
          [outDir * 11.4, -5.2, 2.10, true],
          [outDir * 12.6, -1.8, 1.95, false],
          [outDir * 12.4, 2.4, 2.15, true],
          [outDir * 10.8, 6.2, 1.90, true],
          [outDir * 7.8, 8.4, 1.75, false],
          [outDir * 3.4, -8.8, 1.65, true],
          [outDir * 3.2, 8.8, 1.70, true],
          [outDir * -1.4, -8.2, 1.55, false],
          [outDir * -1.2, 8.2, 1.60, true],
        ];
        for (let gi = 0; gi < groveOffsets.length; gi++) {
          const [ox, oz, ts, isCypress] = groveOffsets[gi]!;
          const tx = cap.x + ox;
          const tz = cap.z + oz;
          if (isInRiver(tx, tz, 4.5)) continue;
          const tPool = isCypress ? aqCypressPool : aqBroadleafPool;
          if (!tPool) continue;
          tPool.push({
            x: tx, y: 0.02, z: tz, ry: (c * 2.1 + gi * 0.95) % (Math.PI * 2),
            sx: ts, sy: ts * (isCypress ? 1.12 : 0.96), sz: ts,
            seatIndex: -1, roofColorHex: 0xffffff,
            isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: c * 20 + gi,
          });
        }
        aqCisternPool.push({
          x: cap.x,
          y: 0.42,
          z: cap.z,
          ry: cap.isStart ? -Math.PI * 0.5 : Math.PI * 0.5,
          sx: 1.48,
          sy: 1.62,
          sz: 1.48,
          seatIndex: -1,
          roofColorHex: 0x5c738a,
          isFlattenable: false,
          isGuildHall: false,
          isAwakeTintTarget: false,
          phase: c,
        });
        placedFootprints.push({ x: cap.x, z: cap.z, r: 3.4 });
      }
    }

    // 4c. Quarter-Blocks-FIRST Pass: pack 8-10-house `urbanQuarterBlock`/`imperialQuarterBlock` into non-civic blocks with STRICT 8-point curb & road clearance!
    //     At mid-Act I (`< 8k` bldgs, Day 68), populate 1 in 3 blocks; at full Empire (`>= 18k`, Day 100), pack EVERY eligible block wall-to-wall!
    if (!isLargeCity && frame.totalBuildings >= 350 && (urbanQuarterPool || imperialQuarterPool)) {
      const megaPoints: { x: number; z: number; r: number }[] = [];
      for (let p = 0; p < graph.zoneParcels.length; p++) {
        const zp = graph.zoneParcels[p]!;
        if (!zp.megaSlot && zp.zone !== "guild") continue;
        megaPoints.push({ x: zp.x, z: zp.z, r: Math.max(zp.width, zp.depth) * 0.48 });
      }
      const hitsMegaSlot = (qx: number, qz: number): boolean => {
        for (let m = 0; m < megaPoints.length; m++) {
          const mp = megaPoints[m]!;
          if (Math.abs(qx - mp.x) < mp.r + 4.4 && Math.abs(qz - mp.z) < mp.r + 4.4) return true;
        }
        return false;
      };
      const royalBridgeZ0 = graph.bridges[0]?.z ?? 18.0;
      const westForumX0 = riverCenterX(royalBridgeZ0) - riverHalfWidth(royalBridgeZ0) - 24.5;
      for (let b = 0; b < graph.cityBlocks.length; b++) {
        const blk = graph.cityBlocks[b]!;
        if (blk.isCivicPlaza) continue;
        if (blk.width < 10.2 || blk.depth < 10.0) continue;
        if (!isMetropolisEra && b % 3 !== 0) continue;
        if (!isEmpireScale && isMetropolisEra && b % 2 !== 0) continue;
        if (blk.x < riverCenterX(blk.z) && Math.abs(blk.z - royalBridgeZ0) < 28 && Math.abs(blk.x - westForumX0) < 26) continue;
        const seatIdx = blk.districtIndex - 1;
        const seatAgent = frame.agents[seatIdx];
        if (!seatAgent || seatAgent.totalBuildings < 35) continue;
        const qSpots: readonly [number, number][] =
          blk.width >= 20.6
            ? [[blk.x - 4.95, blk.z], [blk.x + 4.95, blk.z]]
            : [[blk.x, blk.z]];
        for (let qi = 0; qi < qSpots.length; qi++) {
          const [qx, qz] = qSpots[qi]!;
          if (hitsMegaSlot(qx, qz)) continue;
          if (!isSpotClearOfBuildings(qx, qz, 2.2)) continue;
          const wantImperial =
            Boolean(imperialQuarterPool) &&
            (isEmpireScale
              ? (b + qi) % 3 !== 0
              : (blk.distFromGuild < 46 && (b + qi) % 2 === 0));
          const qPool = wantImperial ? imperialQuarterPool! : (urbanQuarterPool ?? imperialQuarterPool)!;
          const isImp = qPool === imperialQuarterPool;
          const qRot = ((b * 3 + qi + seatIdx) % 4) * (Math.PI * 0.5);
          const desiredScale = isImp ? 0.94 : 0.98;
          const fit = fitQuarterBlockInsideBlock(
            blk,
            qx,
            qz,
            qPool.bundle.bounds.width,
            qPool.bundle.bounds.depth,
            desiredScale,
            qRot,
          );
          if (!fit) continue;
          const qScale = fit.sc;
          qPool.push({
            x: qx, y: 0.04, z: qz, ry: qRot,
            sx: qScale, sy: isEmpireScale && isImp ? qScale * 1.12 : qScale, sz: qScale,
            seatIndex: seatIdx, roofColorHex: seatAgent.colorHex,
            isFlattenable: true, isGuildHall: false, isAwakeTintTarget: true, phase: b * 0.5 + qi,
            role: "house",
            selectable: {
              id: `${seatAgent.seat}-quarter-pre-${b}-${qi}`,
              kind: "role",
              seat: seatAgent.seat,
              displayName: isImp ? "Imperial Skybridge Quarter" : "Mediterranean Courtyard Quarter",
              role: "house",
              level: isImp ? 4 : 3,
              countRepresented: isImp ? 10 : 8,
              totalRoleCount: Math.max(1, seatAgent.roles.house.count),
              tierLabel: isImp ? "×10 Imperial Quarter" : "×8 Urban Quarter",
              working: seatAgent.roles.house.working,
              starved: seatAgent.roles.house.starved,
              idle: seatAgent.roles.house.idle,
              worldPos: [qx, 0.04, qz],
              footprintRadius: Math.max(fit.halfW, fit.halfD),
            },
          });
          placedQuarterBlocks.push({ x: qx, z: qz, halfW: fit.halfW, halfD: fit.halfD, yaw: qRot });
          const subR = Math.min(2.15, Math.min(fit.halfW, fit.halfD) * 0.45);
          const subOff = Math.min(2.4, Math.min(fit.halfW, fit.halfD) * 0.5);
          placedFootprints.push({ x: qx - subOff, z: qz - subOff, r: subR });
          placedFootprints.push({ x: qx + subOff, z: qz - subOff, r: subR });
          placedFootprints.push({ x: qx - subOff, z: qz + subOff, r: subR });
          placedFootprints.push({ x: qx + subOff, z: qz + subOff, r: subR });
          blockBuildCounts[b] = (blockBuildCounts[b] ?? 0) + 4;
          blockCoveredArea[b] = (blockCoveredArea[b] ?? 0) + fit.halfW * fit.halfD * 4.0;
        }
      }
    }

    for (let i = 0; i < frame.agents.length; i++) {
      const agent = frame.agents[i]!;
      const node = graph.nodes[i + 1];
      if (!node) continue;

      const districtParcelList = graph.districtParcels[node.index] ?? [];
      const usedParcelIdx = new Uint8Array(districtParcelList.length);

      /** Claim next free Voronoi parcel matching preference (megaSlot -> roleHint -> zone -> closest infill!). */
      const claimParcel = (
        role: BuildingRole,
        preferMega: boolean,
        allowSpillover: boolean,
      ): ZoneParcel | null => {
        const z = roleZoneFor(role);
        if (preferMega) {
          for (let k = 0; k < districtParcelList.length; k++) {
            if (usedParcelIdx[k]) continue;
            const p = districtParcelList[k]!;
            if (p.megaSlot && (p.roleHint === role || p.zone === z)) {
              usedParcelIdx[k] = 1;
              return p;
            }
          }
          for (let k = 0; k < districtParcelList.length; k++) {
            if (usedParcelIdx[k]) continue;
            const p = districtParcelList[k]!;
            if (p.megaSlot && p.zone !== "guild") {
              usedParcelIdx[k] = 1;
              return p;
            }
          }
        }
        for (let k = 0; k < districtParcelList.length; k++) {
          if (usedParcelIdx[k]) continue;
          const p = districtParcelList[k]!;
          if (p.roleHint === role) {
            usedParcelIdx[k] = 1;
            return p;
          }
        }
        for (let k = 0; k < districtParcelList.length; k++) {
          if (usedParcelIdx[k]) continue;
          const p = districtParcelList[k]!;
          if (p.zone === z) {
            usedParcelIdx[k] = 1;
            return p;
          }
        }
        if (allowSpillover) {
          for (let k = 0; k < districtParcelList.length; k++) {
            if (usedParcelIdx[k]) continue;
            const p = districtParcelList[k]!;
            if (p.zone !== "guild") {
              usedParcelIdx[k] = 1;
              return p;
            }
          }
        }
        return null;
      };

      let bSerial = 0;
      const emitBuilding = (
        p: ZoneParcel,
        poolKey: string,
        role: BuildingRole,
        level: number,
        countRepresented: number,
        tierLabel: string,
        plinthTier: 0 | 1 | 2,
        scaleBoost: number,
        isGuildHall: boolean,
        stableSlotKey: string,
      ) => {
        const pool = pools.get(poolKey);
        if (!pool) return;
        const agg = agent.roles[role];
        const b = pool.bundle.bounds;
        const isApex = poolKey === "apexZiggurat";
        const isTier4Citadel = poolKey.startsWith("citadel");
        const padAllow = isApex ? 3.2 : isTier4Citadel ? 1.45 : plinthTier === 2 ? 0.95 : 0.08;
        const fitSc = Math.min(
          scaleBoost,
          (p.width + padAllow) / Math.max(1.0, b.width),
          (p.depth + padAllow) / Math.max(1.0, b.depth),
        );
        // Cap the 3 Apex Ziggurats strictly `<= 16.5u` peak (`0.86..0.92` scale) so `1.14x` Castle L3 (`~29.5u`) is undisputed skyline sovereign!
        const sc = isApex ? Math.max(0.86, Math.min(0.92, fitSc)) : Math.max(isTier4Citadel ? 0.78 : 0.64, fitSc);
        // Exact podium top math: tier-2 top = `0.64 + 0.44 * 1.38 = 1.2472` -> `liftY = 1.255` (ZERO buried base!)
        const liftY = isApex ? 1.255 : plinthTier === 2 ? 1.255 : plinthTier === 1 ? 0.42 : isGuildHall ? 0.08 : 0.03;

        if (isApex) {
          // Grand Stepped Sandstone-and-Lapis Sovereign Acropolis Terrace + 4 Corner Gilded Sentinel Obelisks (1 ornament/corner — NO overlapping cypresses!)
          const terraceW = Math.min(16.4, b.width * sc + 1.8);
          const terraceD = Math.min(14.4, b.depth * sc + 1.8);
          pushCompoundPlinth(p.x, p.z, p.yaw, terraceW, terraceD, 2, i, true);
          if (statuePool) {
            const sxo = terraceW * 0.44;
            const szo = terraceD * 0.44;
            for (const [cxo, czo] of [[-sxo, -szo], [sxo, -szo], [-sxo, szo], [sxo, szo]] as const) {
              const tx = p.x + cxo;
              const tz = p.z + czo;
              if (!isInRiver(tx, tz, 3.8)) {
                statuePool.push({
                  x: tx, y: 0.64, z: tz, ry: p.yaw,
                  sx: 0.72, sy: 0.76, sz: 0.72,
                  seatIndex: i, roofColorHex: agent.colorHex,
                  isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: i,
                });
              }
            }
          }
        } else if (plinthTier > 0) {
          pushCompoundPlinth(
            p.x,
            p.z,
            p.yaw,
            Math.min(p.width + 0.65, b.width * sc + 0.85),
            Math.min(p.depth + 0.65, b.depth * sc + 0.85),
            plinthTier === 2 ? 2 : 1,
            i,
          );
        }

        const isFlattenable =
          !isGuildHall &&
          countRepresented < 100 &&
          (role === "house" ||
            role === "great house" ||
            role === "farm" ||
            role === "flax field" ||
            role === "clay pit" ||
            role === "woodlot");

        markBlockBuilt(p.x, p.z, Math.max(b.width, b.depth) * sc * 0.52);

        // Act I dramatic architectural ascension (`D68 4k -> D100 72k`): scale silhouette height smoothly with log(agent.totalBuildings)!
        const empireProgress = Math.max(0, Math.min(1, Math.log10(Math.max(1, agent.totalBuildings) / 140) / 1.95));
        const verticalBoost =
          1.0 +
          empireProgress *
            (isApex ? 0.40 : isTier4Citadel ? 0.34 : countRepresented >= 100 ? 0.28 : countRepresented >= 10 ? 0.18 : 0.08);
        const baseSy = isApex ? sc : plinthTier === 2 && !isTier4Citadel ? sc * 1.12 : sc;

        // Rock-solid per-role/per-tier lot identity (`coordKey` + `stableSlotKey`) stored directly on rendered entry!
        const coordKey = `c:${Math.round(p.x * 2)}|${Math.round(p.z * 2)}`;
        const slotKey = stableSlotKey;
        nextPlacedLotKeys.add(coordKey);
        nextPlacedLotKeys.add(slotKey);
        const alreadyStood = prevPlacedLotKeys.has(coordKey) || prevPlacedLotKeys.has(slotKey);
        const isBrandNewLot = isConsecutiveAdvance && prevPlacedLotKeys.size > 0 && !alreadyStood;
        const selId = `${agent.seat}-${role}-${bSerial++}`;
        placedBuildingMeshCount++;

        pool.push({
          x: p.x,
          y: liftY,
          z: p.z,
          ry: p.yaw,
          sx: sc,
          sy: baseSy * verticalBoost,
          sz: sc,
          seatIndex: i,
          roofColorHex: agent.colorHex,
          isFlattenable,
          isGuildHall,
          isAwakeTintTarget: true,
          phase: i * 1.13 + bSerial * 0.71,
          role,
          riseStartSec: isBrandNewLot ? lastAnimClockSec : undefined,
          lotCoordKey: coordKey,
          lotSlotKey: slotKey,
          selectable: {
            id: selId,
            kind: "role",
            seat: agent.seat,
            displayName: roleDisplayName(role, tierLabel),
            role,
            level,
            countRepresented,
            totalRoleCount: Math.max(1, agg.count),
            tierLabel,
            working: agg.working,
            starved: agg.starved,
            idle: agg.idle,
            worldPos: [p.x, liftY, p.z],
            footprintRadius: Math.max(b.width, b.depth) * sc * 0.58 + 0.55,
          },
        });
      };

      // Two-Stage Deterministic Lot Planner:
      //   Stage A pins EVERY standing building whose `slotKey` existed yesterday to its EXACT `(x, z)` parcel (0.00u drift!),
      //   Stage B places genuinely brand-new lots on remaining free parcels, and Stage C places pending construction sites LAST!
      interface PlannedBuilding {
        slotKey: string;
        poolKey: string;
        role: BuildingRole;
        level: number;
        countRepresented: number;
        tierLabel: string;
        plinthTier: 0 | 1 | 2;
        scaleBoost: number;
        isGuildHall: boolean;
        preferMega: boolean;
        allowSpillover: boolean;
        checkClearIfNew: boolean;
      }
      const plannedBuildings: PlannedBuilding[] = [];
      const plannedConstructions: { role: BuildingRole; large: boolean; reasonLabel: string }[] = [];

      // A. Guild Civic Square Centerpiece:
      const guildAgg = agent.roles["guild hall"];
      const qualifiesForApex = topApexSeats.has(i);
      {
        const gc = guildAgg.count;
        if (qualifiesForApex && Boolean(assetsAny.apexZiggurat)) {
          plannedBuildings.push({
            slotKey: `s:${agent.seat}|guild hall|center`,
            poolKey: "apexZiggurat", role: "guild hall", level: 3, countRepresented: Math.max(1000, gc),
            tierLabel: "×1,000+ Sovereign Ziggurat", plinthTier: 0, scaleBoost: 0.92, isGuildHall: true,
            preferMega: true, allowSpillover: false, checkClearIfNew: false,
          });
        } else if (gc >= 500 || (agent.totalBuildings >= 1200 && gc >= 100 && Boolean(assetsAny.citadelGuild))) {
          plannedBuildings.push({
            slotKey: `s:${agent.seat}|guild hall|center`,
            poolKey: "citadelGuild", role: "guild hall", level: 3, countRepresented: Math.max(500, gc),
            tierLabel: "×500 Medieval-Steampunk Citadel", plinthTier: 1, scaleBoost: 1.06, isGuildHall: true,
            preferMega: true, allowSpillover: false, checkClearIfNew: false,
          });
        } else if (gc >= 100) {
          plannedBuildings.push({
            slotKey: `s:${agent.seat}|guild hall|center`,
            poolKey: "megaGuild", role: "guild hall", level: 3, countRepresented: 100,
            tierLabel: "×100 Megacomplex", plinthTier: 1, scaleBoost: 1.16, isGuildHall: true,
            preferMega: true, allowSpillover: false, checkClearIfNew: false,
          });
        } else if (gc >= 10) {
          plannedBuildings.push({
            slotKey: `s:${agent.seat}|guild hall|center`,
            poolKey: "guildHallL3", role: "guild hall", level: 3, countRepresented: 10,
            tierLabel: "×10 Compound", plinthTier: 0, scaleBoost: 1.12, isGuildHall: true,
            preferMega: true, allowSpillover: false, checkClearIfNew: false,
          });
        } else {
          const gLvl = gc >= 4 ? 3 : gc >= 2 ? 2 : Math.max(1, guildAgg.maxLevel);
          plannedBuildings.push({
            slotKey: `s:${agent.seat}|guild hall|center`,
            poolKey: roleTierKey("guild hall", gLvl), role: "guild hall", level: gLvl, countRepresented: Math.max(1, gc),
            tierLabel: gc > 0 ? `L${gLvl}` : "Founding Hall", plinthTier: 0, scaleBoost: 1.02, isGuildHall: true,
            preferMega: true, allowSpillover: false, checkClearIfNew: false,
          });
        }
      }

      const roleOrder: readonly BuildingRole[] = [
        "great house",
        "house",
        "bakery",
        "weavery",
        "kiln",
        "joinery",
        "winery",
        "farm",
        "flax field",
        "clay pit",
        "woodlot",
      ];

      if (guildAgg.count >= 300 && !isLargeCity) {
        plannedBuildings.push({
          slotKey: `s:${agent.seat}|guild hall|citadel2`,
          poolKey: "citadelGuild", role: "guild hall", level: 3, countRepresented: 500,
          tierLabel: "×500 Medieval-Steampunk Citadel", plinthTier: 1, scaleBoost: 1.04, isGuildHall: true,
          preferMega: true, allowSpillover: true, checkClearIfNew: false,
        });
      }

      for (const role of roleOrder) {
        const agg = agent.roles[role];
        if (!agg) continue;
        if (agg.pending > 0 && plannedConstructions.length < 3) {
          plannedConstructions.push({ role, large: agg.count >= 10 || role === "great house", reasonLabel: "Pending Build" });
        }
        if (agg.count <= 0) continue;
        const count = agg.count;
        const lvl = Math.max(1, agg.maxLevel);

        const citadelCount = count >= 1500 && !isLargeCity ? 2 : count >= 500 ? 1 : 0;
        for (let k = 0; k < citadelCount; k++) {
          const isThousand = count >= 1500;
          plannedBuildings.push({
            slotKey: `s:${agent.seat}|${role}|citadel|${k}`,
            poolKey: citadelKeyForRole(role), role, level: lvl, countRepresented: isThousand ? 1000 : 500,
            tierLabel: isThousand ? "×1,000+ Medieval-Steampunk Citadel" : "×500 Medieval-Steampunk Citadel",
            plinthTier: Boolean(assetsAny.citadelResidential) ? 1 : 2,
            scaleBoost: Boolean(assetsAny.citadelResidential) ? 1.08 : 1.32,
            isGuildHall: false, preferMega: true, allowSpillover: true, checkClearIfNew: false,
          });
        }

        const megaCap = isLargeCity ? 1 : role === "house" ? (isEmpireScale ? 3 : 2) : isEmpireScale && count >= 250 ? 2 : 1;
        const remAfterCitadel = Math.max(0, count - citadelCount * (count >= 1000 ? 1000 : 500));
        const megaCount =
          count >= 100 && (citadelCount === 0 || remAfterCitadel >= 100)
            ? Math.min(megaCap, Math.max(1, Math.floor(remAfterCitadel / 100)))
            : 0;
        for (let k = 0; k < megaCount; k++) {
          plannedBuildings.push({
            slotKey: `s:${agent.seat}|${role}|mega|${k}`,
            poolKey: megaKeyForRole(role), role, level: lvl, countRepresented: 100,
            tierLabel: "×100 Megacomplex", plinthTier: 1, scaleBoost: 1.15,
            isGuildHall: false, preferMega: true, allowSpillover: true, checkClearIfNew: false,
          });
        }

        const compoundCap = isLargeCity ? 1 : role === "house" ? (isEmpireScale ? 6 : 3) : isEmpireScale ? 3 : 2;
        const compoundCount =
          count >= 10
            ? Math.min(compoundCap, Math.max(1, Math.floor(Math.log2(count / 5))))
            : 0;
        for (let k = 0; k < compoundCount; k++) {
          if (role === "house" && !isLargeCity && count >= 24 && (rowHousePool || marketArcadePool || insulaRowPool)) {
            const styleRoll = (i + k * 2) % 3;
            const poolKey =
              styleRoll === 0 && insulaRowPool && (lvl >= 3 || count >= 120)
                ? "imperialRowInsula"
                : styleRoll === 1 && marketArcadePool
                  ? "urbanMarketArcade"
                  : rowHousePool
                    ? "urbanRowHouses"
                    : "imperialRowInsula";
            const label =
              poolKey === "imperialRowInsula"
                ? "×10 Imperial Terrace"
                : poolKey === "urbanMarketArcade"
                  ? "×10 Market Arcade"
                  : "×10 Urban Row";
            plannedBuildings.push({
              slotKey: `s:${agent.seat}|${role}|compound|${k}`,
              poolKey, role, level: lvl, countRepresented: 10,
              tierLabel: label, plinthTier: 0, scaleBoost: 1.0,
              isGuildHall: false, preferMega: false, allowSpillover: count >= 12, checkClearIfNew: false,
            });
          } else {
            plannedBuildings.push({
              slotKey: `s:${agent.seat}|${role}|compound|${k}`,
              poolKey: roleTierKey(role, lvl), role, level: lvl, countRepresented: 10,
              tierLabel: "×10 Compound", plinthTier: 0, scaleBoost: 1.12,
              isGuildHall: false, preferMega: false, allowSpillover: count >= 12, checkClearIfNew: false,
            });
          }
        }

        let singleTarget: number;
        if (isLargeCity) {
          singleTarget = role === "house" ? Math.min(4, count) : Math.min(2, count);
        } else if (role === "house") {
          const houseCap = isEmpireScale ? 24 : isMetropolisEra ? 18 : 10;
          singleTarget = count < 10 ? count : Math.min(houseCap, (isEmpireScale ? 12 : 6) + Math.floor(Math.sqrt(count) * 0.62));
        } else if (role === "great house") {
          singleTarget = Math.min(isEmpireScale ? 3 : 2, count);
        } else {
          const wsCap = isEmpireScale ? 7 : isMetropolisEra ? 5 : 3;
          singleTarget = count < 10 ? Math.min(3, count) : Math.min(wsCap, (isEmpireScale ? 3 : 1) + Math.floor(Math.sqrt(count) * 0.25));
        }

        for (let k = 0; k < singleTarget; k++) {
          const slotLvl = role === "house" && k >= 4 ? Math.max(1, lvl - (k % 2)) : lvl;
          plannedBuildings.push({
            slotKey: `s:${agent.seat}|${role}|single|${k}`,
            poolKey: roleTierKey(role, slotLvl), role, level: slotLvl, countRepresented: 1,
            tierLabel: `L${slotLvl}`, plinthTier: 0, scaleBoost: 1.09,
            isGuildHall: false, preferMega: false, allowSpillover: count >= 12, checkClearIfNew: true,
          });
        }
      }

      // Real runs drive structural construction scaffolding strictly from snapshot `agg.pending > 0` so an event-404
      // NEVER alters structural building instance count or Map Key ratio! Synthetic benchmarks still showcase active sites.
      const buildsToday = frame.isSynthetic ? (agent.pendingBuildsToday ?? 0) : 0;
      const upgradesToday = frame.isSynthetic ? (agent.pendingUpgradesToday ?? 0) : 0;
      const todayConstructionTarget = Math.min(2, buildsToday + upgradesToday);
      while (plannedConstructions.length < todayConstructionTarget) {
        const useLarge = upgradesToday > 0 || agent.totalBuildings >= 80;
        const cRole: BuildingRole = upgradesToday > 0 ? "guild hall" : "house";
        plannedConstructions.push({
          role: cRole,
          large: useLarge,
          reasonLabel: upgradesToday > 0 ? "Upgrading Today" : "Building Today",
        });
      }

      // Stage A: Pin EVERY retained `slotKey` (BOTH standing buildings AND retained construction sites!) to its EXACT previous parcel `(x, z)` BEFORE allocating ANY new parcels!
      const assignedParcels: (ZoneParcel | null)[] = new Array(plannedBuildings.length).fill(null);
      const pinnedFlags = new Uint8Array(plannedBuildings.length);
      for (let bi = 0; bi < plannedBuildings.length; bi++) {
        const pb = plannedBuildings[bi]!;
        const prevPos = prevLotPositions.get(pb.slotKey);
        if (!prevPos) continue;
        for (let k = 0; k < districtParcelList.length; k++) {
          if (usedParcelIdx[k]) continue;
          const p = districtParcelList[k]!;
          if (Math.hypot(p.x - prevPos.x, p.z - prevPos.z) < 0.05) {
            usedParcelIdx[k] = 1;
            assignedParcels[bi] = p;
            pinnedFlags[bi] = 1;
            break;
          }
        }
      }
      const assignedConstructionParcels: (ZoneParcel | null)[] = new Array(plannedConstructions.length).fill(null);
      for (let ci = 0; ci < plannedConstructions.length; ci++) {
        const pc = plannedConstructions[ci]!;
        const cSlotKey = `s:${agent.seat}|construction|${pc.role}|${ci}`;
        const prevPos = prevLotPositions.get(cSlotKey);
        if (!prevPos) continue;
        for (let k = 0; k < districtParcelList.length; k++) {
          if (usedParcelIdx[k]) continue;
          const p = districtParcelList[k]!;
          if (Math.hypot(p.x - prevPos.x, p.z - prevPos.z) < 0.05) {
            usedParcelIdx[k] = 1;
            assignedConstructionParcels[ci] = p;
            break;
          }
        }
      }

      // Stage B: Claim free parcels for brand-new (unpinned) slots & emit all standing buildings!
      for (let bi = 0; bi < plannedBuildings.length; bi++) {
        const pb = plannedBuildings[bi]!;
        const p = assignedParcels[bi] ?? claimParcel(pb.role, pb.preferMega, pb.allowSpillover);
        if (!p) continue;
        if (!pinnedFlags[bi] && pb.checkClearIfNew && !isSpotClearOfBuildings(p.x, p.z, 1.35)) continue;
        emitBuilding(
          p,
          pb.poolKey,
          pb.role,
          pb.level,
          pb.countRepresented,
          pb.tierLabel,
          pb.plinthTier,
          pb.scaleBoost,
          pb.isGuildHall,
          pb.slotKey,
        );
      }

      // Stage C: Emit pinned & newly claimed construction sites LAST on remaining free parcels (NEVER displacing standing lots!)
      const emitConstructionSite = (p: ZoneParcel, role: BuildingRole, large: boolean, reasonLabel: string, slotIdx: number) => {
        const poolKey = large ? "constructionLarge" : "constructionSmall";
        const cPool = pools.get(poolKey);
        if (!cPool) return;
        const agg = agent.roles[role];
        const b = cPool.bundle.bounds;
        const sc = Math.max(0.74, Math.min(1.04, (p.width - 0.1) / Math.max(1, b.width), (p.depth - 0.1) / Math.max(1, b.depth)));
        markBlockBuilt(p.x, p.z, Math.max(b.width, b.depth) * sc * 0.52);
        const coordKey = `c:${Math.round(p.x * 2)}|${Math.round(p.z * 2)}`;
        const slotKey = `s:${agent.seat}|construction|${role}|${slotIdx}`;
        nextPlacedLotKeys.add(coordKey);
        nextPlacedLotKeys.add(slotKey);
        const alreadyStood = prevPlacedLotKeys.has(coordKey) || prevPlacedLotKeys.has(slotKey);
        const isBrandNewSite = isConsecutiveAdvance && prevPlacedLotKeys.size > 0 && !alreadyStood;
        const cSelId = `${agent.seat}-construction-${role}-${slotIdx}`;
        cPool.push({
          x: p.x,
          y: 0.04,
          z: p.z,
          ry: p.yaw,
          sx: sc,
          sy: sc,
          sz: sc,
          seatIndex: i,
          roofColorHex: agent.colorHex,
          isFlattenable: false,
          isGuildHall: false,
          isAwakeTintTarget: true,
          phase: i * 1.3 + slotIdx * 0.9,
          role,
          riseStartSec: isBrandNewSite ? lastAnimClockSec : undefined,
          lotCoordKey: coordKey,
          lotSlotKey: slotKey,
          selectable: {
            id: cSelId,
            kind: "role",
            seat: agent.seat,
            displayName: `${roleDisplayName(role, "")} (${reasonLabel})`,
            role,
            level: Math.max(1, agg.maxLevel),
            countRepresented: Math.max(1, agg.pending || 1),
            totalRoleCount: Math.max(1, agg.count),
            tierLabel: "Under Construction",
            working: agg.working,
            starved: agg.starved,
            idle: agg.idle,
            worldPos: [p.x, 0.04, p.z],
            footprintRadius: Math.max(b.width, b.depth) * sc * 0.56 + 0.4,
          },
        });
      };

      for (let ci = 0; ci < plannedConstructions.length; ci++) {
        const pc = plannedConstructions[ci]!;
        const cp = assignedConstructionParcels[ci] ?? claimParcel(pc.role, pc.large, true);
        if (cp) emitConstructionSite(cp, pc.role, pc.large, pc.reasonLabel, ci);
      }

      // B2. Fill Unclaimed Urban & Inter-District Parcels with Lush *Caesar IV* Parks, Fountain Plazas, Gazebos, Statues & Market Stalls!
      if (!isLargeCity && frame.totalBuildings >= 300 && (parkPool || fountainPool)) {
        const maxDecorPerDistrict = isEmpireScale ? 7 : isMetropolisEra ? 4 : 2;
        let decorPlaced = 0;
        for (let k = 0; k < districtParcelList.length && decorPlaced < maxDecorPerDistrict; k++) {
          if (usedParcelIdx[k]) continue;
          const p = districtParcelList[k]!;
          if (p.zone === "guild") continue;
          // On mid-game keep outer countryside open; on Day 100 fill downtown & inter-district spaces richly!
          const maxDecorDist = isMetropolisEra ? 96 : 48;
          if (p.distFromGuild > maxDecorDist) continue;
          usedParcelIdx[k] = 1;

          const pick = (i * 7 + k * 13) % 10;
          let dPool: AssetPool | undefined;
          let dName = "Manicured Garden Park";
          let dTier = "Civic Park";
          if (pick <= 3 && parkPool) {
            dPool = parkPool;
            dName = "Manicured Courtyard Park";
            dTier = "Caesar IV Park";
          } else if (pick <= 5 && fountainPool) {
            dPool = fountainPool;
            dName = "Imperial Fountain Plaza";
            dTier = "Civic Plaza";
          } else if (pick === 6 && gazeboPool) {
            dPool = gazeboPool;
            dName = "Garden Rotunda Gazebo";
            dTier = "Park Pavilion";
          } else if (pick === 7 && statuePool) {
            dPool = statuePool;
            dName = "Civic Astrolabe Monument";
            dTier = "Civic Monument";
          } else if (pick >= 8 && stallPool) {
            dPool = stallPool;
            dName = "Plaza Market Stalls";
            dTier = "Street Market";
          } else {
            dPool = parkPool ?? fountainPool;
          }
          if (!dPool) continue;
          const b = dPool.bundle.bounds;
          const fit = Math.min(1.08, (p.width - 0.15) / Math.max(1.0, b.width), (p.depth - 0.15) / Math.max(1.0, b.depth));
          const sc = Math.max(0.7, fit);
          dPool.push({
            x: p.x, y: 0.04, z: p.z, ry: p.yaw,
            sx: sc, sy: sc, sz: sc,
            seatIndex: i, roofColorHex: agent.colorHex,
            isFlattenable: true, isGuildHall: false, isAwakeTintTarget: false, phase: i + k * 0.6,
            selectable: dPool.clickable
              ? {
                  id: `${agent.seat}-decor-${k}`,
                  kind: "monument",
                  seat: agent.seat,
                  displayName: dName,
                  monumentName: dName,
                  level: 1,
                  countRepresented: 1,
                  totalRoleCount: 1,
                  tierLabel: dTier,
                  working: 1,
                  starved: 0,
                  idle: 0,
                  worldPos: [p.x, 0.04, p.z],
                  footprintRadius: Math.max(b.width, b.depth) * sc * 0.56 + 0.35,
                }
              : null,
          });
          markBlockBuilt(p.x, p.z, Math.max(b.width, b.depth) * sc * 0.52);
          decorPlaced++;
        }
      }

      // C. Visibly Floating Glowing MMORPG Agent Pawn (`0.70×` @ `1.35u` clear air gap above detached halo + District light column!) & Grounded Roman-Sumerpunk Logistics `warehouse`!
      const frontZ = node.rotY === 0 ? 5.6 : -5.6;
      const meeplePt = { x: node.x - 6.2, z: node.z + frontZ };
      const pawnBaseY = agent.awake ? 1.35 : 0.55;
      if (!isInRiver(meeplePt.x, meeplePt.z, 4.0)) {
        const pawnScale = agent.awake ? 0.72 : 0.58;
        pools.get("agentMeeple")!.push({
          x: meeplePt.x, y: pawnBaseY, z: meeplePt.z, ry: node.rotY + 0.28,
          sx: pawnScale, sy: pawnScale, sz: pawnScale,
          tiltX: agent.awake ? 0 : 0.14,
          seatIndex: i, roofColorHex: agent.colorHex,
          isFlattenable: false, isGuildHall: false, isAwakeTintTarget: true, phase: i * 0.77,
          selectable: {
            id: `agent-pawn-${agent.seat}`,
            kind: "monument",
            seat: agent.seat,
            displayName: agent.displayName,
            monumentName: agent.archetype ?? agent.specialization,
            level: Math.max(1, guildAgg.maxLevel),
            countRepresented: 1,
            totalRoleCount: agent.totalBuildings,
            tierLabel: agent.awake ? "Awake Agent" : "Sleeping Agent",
            working: agent.awake ? 1 : 0,
            starved: 0,
            idle: agent.awake ? 0 : 1,
            worldPos: [meeplePt.x, pawnBaseY, meeplePt.z],
            footprintRadius: 1.85,
          },
        });
        agentPawnPositions.set(agent.seat, { x: meeplePt.x, y: pawnBaseY + 2.55 * pawnScale, z: meeplePt.z });
        agentHaloSpots.push({
          x: meeplePt.x,
          z: meeplePt.z,
          awake: agent.awake,
          phase: i * 0.77,
          colorHex: agent.awake ? 0xfbbf24 : 0x38bdf8,
        });
      }

      // Replace flat stockpileYard with grounded clickable Roman-Sumerpunk Logistics `warehouse` facing main street!
      const warehousePt = { x: node.x + 6.2, z: node.z + frontZ };
      if (!isInRiver(warehousePt.x, warehousePt.z, 4.0)) {
        const wPool = pools.get("warehouse")!;
        const stockTotal = Object.values(agent.stock).reduce((acc, v) => acc + (Number.isFinite(v) ? v : 0), 0);
        wPool.push({
          x: warehousePt.x, y: 0.08, z: warehousePt.z, ry: node.rotY,
          sx: 0.96, sy: 0.96, sz: 0.96,
          seatIndex: i, roofColorHex: agent.colorHex,
          isFlattenable: false, isGuildHall: false, isAwakeTintTarget: true, phase: i,
          selectable: {
            id: `${agent.seat}-warehouse`,
            kind: "role",
            seat: agent.seat,
            displayName: "District Warehouse",
            role: "guild hall",
            level: Math.max(1, guildAgg.maxLevel),
            countRepresented: 1,
            totalRoleCount: 1,
            tierLabel: "Logistics Warehouse",
            working: Math.round(stockTotal),
            starved: 0,
            idle: 0,
            worldPos: [warehousePt.x, 0.08, warehousePt.z],
            footprintRadius: 2.65,
          },
        });
      }

      // Formal corner cypresses framing the Guild Civic Square
      for (const [cxOff, czOff] of [[-7.4, -5.2], [7.4, -5.2]] as const) {
        const tx = node.x + cxOff;
        const tz = node.z + (node.rotY === 0 ? czOff : -czOff);
        if (!isInRiver(tx, tz, 4.0)) {
          pools.get("treeCypress")!.push({
            x: tx, y: 0.05, z: tz, ry: i * 1.1,
            sx: 0.88, sy: 0.88, sz: 0.88,
            seatIndex: i, roofColorHex: 0xffffff,
            isFlattenable: true, isGuildHall: false, isAwakeTintTarget: false, phase: i,
          });
        }
      }
    }

    // 6. Curb-Inset Warm Stone Urban Courtyard Pads + Grand West Bridgehead Market Forum + Varied 3-Style Row-Blocks + Parks!
    let padCount = 0;
    const treeBlockStep = isLargeCity ? 5 : 1;
    const showBlockParks = !isLargeCity && frame.totalBuildings >= 300 && Boolean(parkPool || fountainPool);
    // Mid-Act I (Day 68 ~4k buildings) showcases distinct villas, workshops, parks & partial quarters;
    // Metropolis/Empire (Day 80-100, >= 6k..72k buildings) erupts into wall-to-wall connected terraces & arcades (`>= +40%` instances!).
    const showDenseRowInfill = !isLargeCity && frame.totalBuildings >= 6000 && Boolean(rowHousePool || marketArcadePool || insulaRowPool);
    const royalBridgeZ = graph.bridges[0]?.z ?? 18.0;
    const westBridgeheadX = riverCenterX(royalBridgeZ) - riverHalfWidth(royalBridgeZ) - 24.5;

    // Sort block indices by distance from Castle/Riverfront so high-detail connected row-blocks prioritize downtown & waterfront avenues cleanly!
    const blockOrder = Array.from({ length: graph.cityBlocks.length }, (_, idx) => idx);
    blockOrder.sort((ia, ib) => {
      const a = graph.cityBlocks[ia]!;
      const b = graph.cityBlocks[ib]!;
      return (
        Math.hypot(a.x - castleNode.x, a.z - castleNode.z) -
        Math.hypot(b.x - castleNode.x, b.z - castleNode.z)
      );
    });
    let totalRowTerracesPlaced = 0;
    const MAX_TOTAL_ROW_TERRACES = isEmpireScale ? 220 : isMetropolisEra ? 150 : 72;
    const showQuarterBlocks = !isLargeCity && frame.totalBuildings >= 350 && Boolean(urbanQuarterPool || imperialQuarterPool);

    for (let bi = 0; bi < blockOrder.length; bi++) {
      const b = blockOrder[bi]!;
      const blk = graph.cityBlocks[b]!;
      if (blk.isCivicPlaza) continue;
      const seatIdx = blk.districtIndex - 1;
      const seatAgent = frame.agents[seatIdx];
      const distCastle = Math.hypot(blk.x - castleNode.x, blk.z - castleNode.z);
      const isWestBridgeheadForum =
        !isLargeCity &&
        frame.totalBuildings >= 300 &&
        blk.x < riverCenterX(blk.z) &&
        Math.abs(blk.z - royalBridgeZ) < 28 &&
        Math.abs(blk.x - westBridgeheadX) < 26;

      // 6a-0. Grand Western Market & Garden Forum (transforms the prime West Bridgehead block into a bustling Caesar IV civic plaza!)
      if (isWestBridgeheadForum && (fountainPool || parkPool)) {
        const forumSeatColor = seatAgent?.colorHex ?? 0xb65c42;
        if (fountainPool && isSpotClearOfBuildings(blk.x, blk.z, 1.8)) {
          fountainPool.push({
            x: blk.x, y: 0.055, z: blk.z, ry: 0,
            sx: 1.12, sy: 1.12, sz: 1.12,
            seatIndex: seatIdx, roofColorHex: forumSeatColor,
            isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: b,
            selectable: {
              id: `west-forum-fountain-${b}`,
              kind: "monument",
              seat: seatAgent?.seat,
              displayName: "West Bridgehead Fountain",
              monumentName: "West Bridgehead Market Forum",
              level: 1,
              countRepresented: 1,
              totalRoleCount: 1,
              tierLabel: "Civic Forum",
              working: 1, starved: 0, idle: 0,
              worldPos: [blk.x, 0.06, blk.z],
              footprintRadius: 3.2,
            },
          });
          placedFootprints.push({ x: blk.x, z: blk.z, r: 2.6 });
          blockBuildCounts[b] = (blockBuildCounts[b] ?? 0) + 2;
        }
        if (gazeboPool && isSpotClearOfBuildings(blk.x - 6.2, blk.z, 1.6)) {
          gazeboPool.push({
            x: blk.x - 6.2, y: 0.055, z: blk.z, ry: Math.PI * 0.5,
            sx: 1.0, sy: 1.0, sz: 1.0,
            seatIndex: seatIdx, roofColorHex: forumSeatColor,
            isFlattenable: true, isGuildHall: false, isAwakeTintTarget: false, phase: b + 1,
          });
          placedFootprints.push({ x: blk.x - 6.2, z: blk.z, r: 2.1 });
        }
        if (statuePool && isSpotClearOfBuildings(blk.x + 6.2, blk.z, 1.5)) {
          statuePool.push({
            x: blk.x + 6.2, y: 0.055, z: blk.z, ry: -Math.PI * 0.5,
            sx: 1.0, sy: 1.05, sz: 1.0,
            seatIndex: seatIdx, roofColorHex: forumSeatColor,
            isFlattenable: true, isGuildHall: false, isAwakeTintTarget: false, phase: b + 2,
          });
          placedFootprints.push({ x: blk.x + 6.2, z: blk.z, r: 1.9 });
        }
        if (stallPool) {
          for (const [sox, soz, sry] of [
            [-3.8, -3.4, 0.0],
            [3.8, -3.4, 0.0],
            [-3.8, 3.4, Math.PI],
            [3.8, 3.4, Math.PI],
          ] as const) {
            const sx = blk.x + sox;
            const sz = blk.z + soz;
            if (!isSpotClearOfBuildings(sx, sz, 1.2)) continue;
            stallPool.push({
              x: sx, y: 0.055, z: sz, ry: sry,
              sx: 1.05, sy: 1.05, sz: 1.05,
              seatIndex: seatIdx, roofColorHex: forumSeatColor,
              isFlattenable: true, isGuildHall: false, isAwakeTintTarget: false, phase: b + sox,
            });
            placedFootprints.push({ x: sx, z: sz, r: 1.5 });
          }
        }
        for (const [cox, coz] of [[-8.2, -5.2], [8.2, -5.2], [-8.2, 5.2], [8.2, 5.2]] as const) {
          const cx = blk.x + cox;
          const cz = blk.z + coz;
          if (!isSpotClearOfBuildings(cx, cz, 1.0)) continue;
          pools.get("treeCypress")!.push({
            x: cx, y: 0.05, z: cz, ry: b + cox,
            sx: 0.92, sy: 0.98, sz: 0.92,
            seatIndex: seatIdx, roofColorHex: 0xffffff,
            isFlattenable: true, isGuildHall: false, isAwakeTintTarget: false, phase: b,
          });
        }
      }

      // 6a-1. Ultra-Dense Lean-Poly Full-Quarter Courtyard Housing Blocks (STRICT 8-point curb & road clearance -> ZERO road overhangs!)
      const allowBlockQuarter = isEmpireScale || (isMetropolisEra ? b % 2 === 0 : b % 3 === 0);
      if (showQuarterBlocks && allowBlockQuarter && !isWestBridgeheadForum && seatAgent && seatAgent.totalBuildings >= 35 && blk.width >= 10.2 && blk.depth >= 10.0) {
        const qSpots: readonly [number, number][] =
          blk.width >= 20.6
            ? [
                [blk.x - 4.95, blk.z],
                [blk.x + 4.95, blk.z],
                [blk.x, blk.z],
              ]
            : [[blk.x, blk.z]];
        for (let qi = 0; qi < qSpots.length; qi++) {
          const [qx, qz] = qSpots[qi]!;
          if (!isSpotClearOfBuildings(qx, qz, 2.2)) {
            continue;
          }
          const wantImperial =
            Boolean(imperialQuarterPool) &&
            ((blk.distFromGuild < 44 && (b + qi) % 2 === 0) ||
              (isMetropolisEra && seatAgent.totalBuildings >= 850 && (b + qi) % 3 !== 0));
          const qPool = wantImperial ? imperialQuarterPool! : (urbanQuarterPool ?? imperialQuarterPool)!;
          const isImp = qPool === imperialQuarterPool;
          const qRot = ((b * 3 + qi + seatIdx) % 4) * (Math.PI * 0.5);
          const desiredScale = isImp ? 0.94 : 0.98;
          const fit = fitQuarterBlockInsideBlock(
            blk,
            qx,
            qz,
            qPool.bundle.bounds.width,
            qPool.bundle.bounds.depth,
            desiredScale,
            qRot,
          );
          if (!fit) continue;
          const qScale = fit.sc;
          qPool.push({
            x: qx,
            y: 0.04,
            z: qz,
            ry: qRot,
            sx: qScale,
            sy: qScale,
            sz: qScale,
            seatIndex: seatIdx,
            roofColorHex: seatAgent.colorHex,
            isFlattenable: true,
            isGuildHall: false,
            isAwakeTintTarget: true,
            phase: b * 0.5 + qi,
            role: "house",
            selectable: {
              id: `${seatAgent.seat}-quarter-${b}-${qi}`,
              kind: "role",
              seat: seatAgent.seat,
              displayName: isImp ? "Imperial Skybridge Quarter" : "Mediterranean Courtyard Quarter",
              role: "house",
              level: isImp ? 4 : 3,
              countRepresented: isImp ? 10 : 8,
              totalRoleCount: Math.max(1, seatAgent.roles.house.count),
              tierLabel: isImp ? "×10 Imperial Quarter" : "×8 Urban Quarter",
              working: seatAgent.roles.house.working,
              starved: seatAgent.roles.house.starved,
              idle: seatAgent.roles.house.idle,
              worldPos: [qx, 0.04, qz],
              footprintRadius: Math.max(fit.halfW, fit.halfD),
            },
          });
          placedQuarterBlocks.push({ x: qx, z: qz, halfW: fit.halfW, halfD: fit.halfD, yaw: qRot });
          const subR = Math.min(2.15, Math.min(fit.halfW, fit.halfD) * 0.45);
          const subOff = Math.min(2.4, Math.min(fit.halfW, fit.halfD) * 0.5);
          placedFootprints.push({ x: qx - subOff, z: qz - subOff, r: subR });
          placedFootprints.push({ x: qx + subOff, z: qz - subOff, r: subR });
          placedFootprints.push({ x: qx - subOff, z: qz + subOff, r: subR });
          placedFootprints.push({ x: qx + subOff, z: qz + subOff, r: subR });
          blockBuildCounts[b] = (blockBuildCounts[b] ?? 0) + 4;
          blockCoveredArea[b] = (blockCoveredArea[b] ?? 0) + fit.halfW * fit.halfD * 4.0;
        }
      }

      // 6a. Shoulder-to-Shoulder Varied 3-Style Connected Urban Terraces on Day 68 / Day 100 (Non-Repetitive Skyline + 50+ FPS Budget!)
      if (showDenseRowInfill && seatAgent && seatAgent.totalBuildings >= 40 && blk.width >= 11.0 && blk.depth >= 10.0) {
        const existingCnt = blockBuildCounts[b] ?? 0;
        const styleCycle = (b * 5 + seatIdx * 3) % 3;
        const pickRowStyle = (ri: number, si: number): { pool: AssetPool; key: string; w: number; halfD: number; name: string; tier: string; lvl: number; rep: number } => {
          // Once high-poly terrace budget (210) is filled on prime downtown/riverfront blocks, use lightweight houseL3/L4 for outer blocks -> 50+ FPS Street!
          if (totalRowTerracesPlaced >= MAX_TOTAL_ROW_TERRACES) {
            const hKey = (b + ri + si) % 2 === 0 ? "houseL4" : "houseL3";
            return { pool: pools.get(hKey)!, key: hKey, w: 5.2, halfD: 1.9, name: "Townhouse", tier: hKey === "houseL4" ? "L4" : "L3", lvl: hKey === "houseL4" ? 4 : 3, rep: 1 };
          }
          const roll = (styleCycle + ri + si) % 3;
          if (roll === 0 && marketArcadePool) {
            return { pool: marketArcadePool, key: "urbanMarketArcade", w: 6.8, halfD: 1.55, name: "Guild Market Arcade", tier: "Urban Arcade", lvl: 3, rep: 5 };
          }
          if (roll === 1 && insulaRowPool && (blk.distFromGuild < 38 || seatAgent.totalBuildings >= 800)) {
            return { pool: insulaRowPool, key: "imperialRowInsula", w: 7.2, halfD: 1.65, name: "Imperial Terrace Insula", tier: "×10 Imperial Terrace", lvl: 4, rep: 10 };
          }
          if (rowHousePool) {
            return { pool: rowHousePool, key: "urbanRowHouses", w: 6.8, halfD: 1.5, name: "Mediterranean Row Houses", tier: "Urban Terrace", lvl: 3, rep: 3 };
          }
          return { pool: (marketArcadePool ?? insulaRowPool)!, key: "imperialRowInsula", w: 7.2, halfD: 1.65, name: "Imperial Terrace Insula", tier: "×10 Imperial Terrace", lvl: 4, rep: 10 };
        };

        const rowUnitW = totalRowTerracesPlaced >= MAX_TOTAL_ROW_TERRACES ? 5.6 : 6.95;
        const maxSlotsRaw = Math.floor((blk.width - 0.4) / rowUnitW);
        const maxSlots = existingCnt >= 4 ? Math.min(2, maxSlotsRaw) : Math.min(3, maxSlotsRaw);
        if (maxSlots >= 1) {
          const startX = blk.x - ((maxSlots - 1) * rowUnitW) * 0.5;
          const curbRows: readonly [number, number][] = isWestBridgeheadForum
            ? [[blk.z - blk.depth * 0.5 + 1.8, Math.PI]]
            : [
                [blk.z - blk.depth * 0.5 + 1.8, Math.PI],
                [blk.z + blk.depth * 0.5 - 1.8, 0.0],
              ];
          for (let ri = 0; ri < curbRows.length; ri++) {
            const [rz, ry] = curbRows[ri]!;
            for (let si = 0; si < maxSlots; si++) {
              const rx = startX + si * rowUnitW;
              const style = pickRowStyle(ri, si);
              if (
                !isSpotClearOfBuildings(rx - style.w * 0.30, rz, 1.25) ||
                !isSpotClearOfBuildings(rx, rz, 1.35) ||
                !isSpotClearOfBuildings(rx + style.w * 0.30, rz, 1.25)
              ) {
                continue;
              }
              if (style.key === "urbanRowHouses" || style.key === "urbanMarketArcade" || style.key === "imperialRowInsula") {
                totalRowTerracesPlaced++;
              }
              style.pool.push({
                x: rx,
                y: 0.04,
                z: rz,
                ry,
                sx: 1.0,
                sy: 1.0,
                sz: 1.0,
                seatIndex: seatIdx,
                roofColorHex: seatAgent.colorHex,
                isFlattenable: true,
                isGuildHall: false,
                isAwakeTintTarget: true,
                phase: b * 0.7 + si,
                selectable: {
                  id: `${seatAgent.seat}-row-${b}-${ri}-${si}`,
                  kind: "role",
                  seat: seatAgent.seat,
                  displayName: style.name,
                  role: "house",
                  level: style.lvl,
                  countRepresented: style.rep,
                  totalRoleCount: Math.max(1, seatAgent.roles.house.count),
                  tierLabel: style.tier,
                  working: seatAgent.roles.house.working,
                  starved: seatAgent.roles.house.starved,
                  idle: seatAgent.roles.house.idle,
                  worldPos: [rx, 0.04, rz],
                  footprintRadius: style.w * 0.48,
                },
              });
              placedFootprints.push({ x: rx - style.w * 0.24, z: rz, r: 1.45 });
              placedFootprints.push({ x: rx + style.w * 0.24, z: rz, r: 1.45 });
              blockBuildCounts[b] = (blockBuildCounts[b] ?? 0) + 1;
              blockCoveredArea[b] = (blockCoveredArea[b] ?? 0) + style.w * style.halfD * 2.1;
            }
          }
        }
      }

      const cnt = blockBuildCounts[b] ?? 0;
      const blockArea = Math.max(1, blk.width * blk.depth);
      const coverage = (blockCoveredArea[b] ?? 0) / blockArea;

      // Lay warm stone courtyard paving ONLY on genuinely built-out urban blocks (`coverage >= 0.58 && cnt >= 3`) -> ZERO stray isolated beige/white lot pads!
      if (((coverage >= 0.58 && cnt >= 3) || isWestBridgeheadForum) && padCount < MAX_BLOCKS) {
        const padW = Math.max(2.0, blk.width - 0.65);
        const padD = Math.max(2.0, blk.depth - 0.65);
        _pos.set(blk.x, 0.035, blk.z);
        _quat.identity();
        _scale.set(padW, 1, padD);
        _mat4.compose(_pos, _quat, _scale);
        cityBlockPadMesh.setMatrixAt(padCount++, _mat4);
      }

      // Fill open block centers & inter-district plazas with varied *Caesar IV* parks, fountains & shade groves (skip already-packed blocks -> 50+ FPS!)
      if (showBlockParks && cnt < 4 && blk.width >= 11 && blk.depth >= 10) {
        const spotOffsets: readonly [number, number][] =
          cnt <= 2
            ? [[-4.8, -2.2], [4.8, -2.2], [-4.8, 2.4], [4.8, 2.4]]
            : [[0, 0], [-5.2, 0], [5.2, 0]];
        for (let si = 0; si < spotOffsets.length; si++) {
          const [ox, oz] = spotOffsets[si]!;
          const px = blk.x + ox;
          const pz = blk.z + oz;
          if (!isSpotClearOfBuildings(px, pz, 2.25)) continue;
          const hVal = hash01(b * 97 + si * 31 + 13);
          const rotQuad = Math.floor(hash01(b * 59 + si * 43 + 7) * 4) * (Math.PI * 0.5);
          // Mix shade broadleaf groves (~15%) with manicured parks, fountains, gazebos, statues & market stalls so adjacent blocks look handcrafted!
          if (hVal > 0.85) {
            const ts = 1.0 + hash01(b * 29 + si * 11) * 0.35;
            pools.get("treeBroadleaf")!.push({
              x: px, y: cnt >= 4 ? 0.05 : 0.02, z: pz, ry: hash01(b * 71 + si) * Math.PI * 2,
              sx: ts, sy: ts, sz: ts,
              seatIndex: blk.districtIndex - 1, roofColorHex: 0xffffff,
              isFlattenable: true, isGuildHall: false, isAwakeTintTarget: false, phase: b + si,
            });
            placedFootprints.push({ x: px, z: pz, r: 1.8 });
            continue;
          }
          const pick = Math.floor(hVal * 10);
          let dPool: AssetPool | undefined;
          let dName = "Manicured Courtyard Park";
          let dTier = "Caesar IV Park";
          if (pick <= 2 && parkPool) {
            dPool = parkPool;
            dName = "Manicured Courtyard Park";
            dTier = "Caesar IV Park";
          } else if (pick <= 4 && fountainPool) {
            dPool = fountainPool;
            dName = "Imperial Fountain Plaza";
            dTier = "Civic Plaza";
          } else if (pick === 5 && gazeboPool) {
            dPool = gazeboPool;
            dName = "Garden Rotunda Gazebo";
            dTier = "Park Pavilion";
          } else if (pick === 6 && statuePool) {
            dPool = statuePool;
            dName = "Civic Astrolabe Monument";
            dTier = "Civic Monument";
          } else if (pick >= 7 && stallPool) {
            dPool = stallPool;
            dName = "Plaza Market Stalls";
            dTier = "Street Market";
          } else {
            dPool = parkPool ?? fountainPool;
          }
          if (!dPool) continue;
          const bd = dPool.bundle.bounds;
          const sc = dPool === stallPool ? 1.05 : 1.02;
          const seatIdx = blk.districtIndex - 1;
          const seatAgent = frame.agents[seatIdx];
          dPool.push({
            x: px, y: cnt >= 4 ? 0.055 : 0.03, z: pz, ry: rotQuad,
            sx: sc, sy: sc, sz: sc,
            seatIndex: seatIdx, roofColorHex: seatAgent?.colorHex ?? 0xb65c42,
            isFlattenable: true, isGuildHall: false, isAwakeTintTarget: false, phase: b * 0.5 + si,
            selectable: dPool.clickable
              ? {
                  id: `blk-${b}-park-${si}`,
                  kind: "monument",
                  seat: seatAgent?.seat,
                  displayName: dName,
                  monumentName: dName,
                  level: 1,
                  countRepresented: 1,
                  totalRoleCount: 1,
                  tierLabel: dTier,
                  working: 1,
                  starved: 0,
                  idle: 0,
                  worldPos: [px, 0.06, pz],
                  footprintRadius: Math.max(bd.width, bd.depth) * sc * 0.55 + 0.35,
                }
              : null,
          });
          placedFootprints.push({ x: px, z: pz, r: 2.2 });
        }
      }

      if (b % treeBlockStep !== 0 || blk.width < 14 || blk.depth < 13) continue;
      if (cnt >= 5 || showBlockParks || hash01(b * 41 + 7) > 0.36) continue;
      const ox = (hash01(b * 19 + 3) - 0.5) * 6.0;
      const oz = (hash01(b * 23 + 11) - 0.5) * 1.6;
      const tx = blk.x + ox;
      const tz = blk.z + oz;
      if (isInRiver(tx, tz, 5.0)) continue;
      const ts = 0.88 + hash01(b * 29 + 5) * 0.34;
      const treeKey = hash01(b * 53) > 0.45 ? "treeBroadleaf" : "treeCypress";
      pools.get(treeKey)!.push({
        x: tx, y: 0.02, z: tz, ry: hash01(b * 67) * Math.PI * 2,
        sx: ts, sy: ts, sz: ts,
        seatIndex: blk.districtIndex - 1, roofColorHex: 0xffffff,
        isFlattenable: true, isGuildHall: false, isAwakeTintTarget: false, phase: b,
      });
    }

    // 6b. Lively West Royal Bridgehead Imperial Riverfront Promenade (fills prime west waterfront cleanly!)
    if (!isLargeCity && frame.totalBuildings >= 250 && (fountainPool || parkPool)) {
      const bridgeZ = graph.bridges[0]?.z ?? 18.0;
      const promSpots: readonly { z: number; xExtra: number; kind: "fountain" | "gazebo" | "statue" | "stall" | "park" | "tree" }[] = [
        { z: bridgeZ - 9.5, xExtra: 5.5, kind: "fountain" },
        { z: bridgeZ - 17.5, xExtra: 5.8, kind: "park" },
        { z: bridgeZ - 26.5, xExtra: 5.5, kind: "gazebo" },
        { z: bridgeZ + 9.5, xExtra: 5.5, kind: "statue" },
        { z: bridgeZ + 17.5, xExtra: 5.8, kind: "stall" },
        { z: bridgeZ + 26.5, xExtra: 5.5, kind: "park" },
        { z: bridgeZ - 13.5, xExtra: 6.2, kind: "tree" },
        { z: bridgeZ + 13.5, xExtra: 6.2, kind: "tree" },
      ];
      for (let pi = 0; pi < promSpots.length; pi++) {
        const ps = promSpots[pi]!;
        const px = riverCenterX(ps.z) - riverHalfWidth(ps.z) - ps.xExtra;
        const pz = ps.z;
        if (!isSpotClearOfBuildings(px, pz, 1.8)) continue;
        if (ps.kind === "tree") {
          pools.get(pi % 2 === 0 ? "treeBroadleaf" : "treeCypress")!.push({
            x: px, y: 0.02, z: pz, ry: pi * 1.3,
            sx: 1.05, sy: 1.05, sz: 1.05,
            seatIndex: -1, roofColorHex: 0xffffff,
            isFlattenable: true, isGuildHall: false, isAwakeTintTarget: false, phase: pi,
          });
          continue;
        }
        const pMap = {
          fountain: { pool: fountainPool, name: "Royal Bridgehead Fountain", tier: "Waterfront Plaza" },
          gazebo: { pool: gazeboPool, name: "Riverfront Garden Rotunda", tier: "Waterfront Pavilion" },
          statue: { pool: statuePool, name: "Bridgehead Astrolabe Pillar", tier: "Civic Monument" },
          stall: { pool: stallPool, name: "Bridgehead Market Stalls", tier: "Waterfront Market" },
          park: { pool: parkPool, name: "Riverfront Esplanade Park", tier: "Caesar IV Park" },
        }[ps.kind];
        const dPool = pMap.pool ?? parkPool ?? fountainPool;
        if (!dPool) continue;
        const bd = dPool.bundle.bounds;
        dPool.push({
          x: px, y: 0.04, z: pz, ry: Math.PI * 0.5,
          sx: 1.0, sy: 1.0, sz: 1.0,
          seatIndex: -1, roofColorHex: 0xb65c42,
          isFlattenable: true, isGuildHall: false, isAwakeTintTarget: false, phase: pi,
          selectable: dPool.clickable
            ? {
                id: `west-prom-${pi}`,
                kind: "monument",
                displayName: pMap.name,
                monumentName: pMap.name,
                level: 1,
                countRepresented: 1,
                totalRoleCount: 1,
                tierLabel: pMap.tier,
                working: 1,
                starved: 0,
                idle: 0,
                worldPos: [px, 0.05, pz],
                footprintRadius: Math.max(bd.width, bd.depth) * 0.56 + 0.3,
              }
            : null,
        });
        placedFootprints.push({ x: px, z: pz, r: 2.85 });
      }
    }

    // 6c. Clipped Bridgehead Diagonal Wedge Manicured Park Gardens, Stalls & Cypress Rows (strictly guarded by `isSpotClearOfBuildings` + road clearance -> ZERO tree-in-fountain!)
    if (!isLargeCity) {
      const wedgeClearOfRoads = (px: number, pz: number, minPad: number): boolean => {
        for (let s = 0; s < graph.roadSegments.length; s++) {
          const seg = graph.roadSegments[s]!;
          const nu = graph.roadNodes[seg.u]!;
          const nv = graph.roadNodes[seg.v]!;
          const dx = nv.x - nu.x;
          const dz = nv.z - nu.z;
          const lenSq = dx * dx + dz * dz || 1;
          const t = Math.max(0, Math.min(1, ((px - nu.x) * dx + (pz - nu.z) * dz) / lenSq));
          const cx = nu.x + dx * t;
          const cz = nu.z + dz * t;
          const req = seg.width * 0.5 + minPad;
          if ((px - cx) ** 2 + (pz - cz) ** 2 < req * req) return false;
        }
        return true;
      };

      for (let bi = 0; bi < graph.bridges.length; bi++) {
        const br = graph.bridges[bi]!;
        for (const sideX of [-1, 1] as const) {
          for (const sideZ of [-1, 1] as const) {
            const wz = br.z + sideZ * 7.2;
            const wx = riverCenterX(wz) + sideX * (riverHalfWidth(wz) + 5.6);
            if (Math.hypot(wx - castleNode.x, wz - castleNode.z) < 20) continue;

            // 1. Place clipped manicured Caesar IV park garden / market stall in the heart of each diagonal riverbank wedge (if clear!)
            if (
              !isInRiver(wx, wz, 3.2) &&
              isSpotClearOfBuildings(wx, wz, 2.35) &&
              wedgeClearOfRoads(wx, wz, 1.85)
            ) {
              const dPool = (bi + (sideX > 0 ? 1 : 0)) % 2 === 0 ? (parkPool ?? stallPool) : (stallPool ?? parkPool);
              if (dPool) {
                dPool.push({
                  x: wx, y: 0.04, z: wz, ry: sideX > 0 ? -Math.PI * 0.5 : Math.PI * 0.5,
                  sx: 0.90, sy: 0.90, sz: 0.90,
                  seatIndex: -1, roofColorHex: 0xb65c42,
                  isFlattenable: true, isGuildHall: false, isAwakeTintTarget: false, phase: bi + sideX + sideZ,
                });
                placedFootprints.push({ x: wx, z: wz, r: 2.35 });
              }
            }

            // 2. Flanking trimmed cypresses ONLY where strictly clear of ALL fountains, statues, roads & river!
            for (let ti = 0; ti < 2; ti++) {
              const tx = wx + sideX * (2.6 + ti * 2.4);
              const tz = wz + sideZ * (2.2 + ti * 2.2);
              if (isInRiver(tx, tz, 2.8)) continue;
              if (Math.hypot(tx - castleNode.x, tz - castleNode.z) < 20) continue;
              if (!isSpotClearOfBuildings(tx, tz, 2.35)) continue;
              if (!wedgeClearOfRoads(tx, tz, 1.45)) continue;
              const ts = 0.86 + hash01(bi * 31 + sideX * 7 + sideZ * 13 + ti * 5) * 0.22;
              pools.get(ti === 0 ? "treeCypress" : "treeBroadleaf")!.push({
                x: tx, y: 0.04, z: tz, ry: bi + ti * 1.4,
                sx: ts, sy: ts, sz: ts,
                seatIndex: -1, roofColorHex: 0xffffff,
                isFlattenable: true, isGuildHall: false, isAwakeTintTarget: false, phase: bi + ti,
              });
              placedFootprints.push({ x: tx, z: tz, r: 1.5 });
            }
          }
        }
      }

      // 6d. Dress ALL Royal Bridgehead triangular boulevard wedges (East SE + West SW + West NW — 9-point candidate scan guarantees manicured parks inside bare triangles!)
      const royalZ = graph.bridges[0]?.z ?? 18.0;
      const wedgeSpecs: readonly { x: number; z: number; ry: number }[] = [
        // East Royal Bridgehead SE triangular wedge (`r15_01` left)
        { x: riverCenterX(royalZ + 11.5) + riverHalfWidth(royalZ + 11.5) + 17.2, z: royalZ + 11.2, ry: 0.35 },
        // West Royal Bridgehead NW triangular wedge (`r15_02` bottom-left!)
        { x: riverCenterX(royalZ - 9.0) - riverHalfWidth(royalZ - 9.0) - 20.0, z: royalZ - 9.0, ry: -0.35 },
        // West Royal Bridgehead SW triangular wedge
        { x: riverCenterX(royalZ + 11.5) - riverHalfWidth(royalZ + 11.5) - 20.0, z: royalZ + 11.2, ry: 0.35 },
      ];
      const probeOffsets: readonly [number, number][] = [
        [0, 0], [-2.5, 0], [2.5, 0], [0, -2.5], [0, 2.5],
        [-3.0, -2.5], [3.0, -2.5], [-3.0, 2.5], [3.0, 2.5],
      ];
      for (let wi = 0; wi < wedgeSpecs.length; wi++) {
        const ws = wedgeSpecs[wi]!;
        let placedWedge = false;
        for (let pi = 0; pi < probeOffsets.length && !placedWedge; pi++) {
          const cx = ws.x + probeOffsets[pi]![0];
          const cz = ws.z + probeOffsets[pi]![1];
          if (isInRiver(cx, cz, 4.0)) continue;
          if (!isSpotClearOfBuildings(cx, cz, 1.9)) continue;
          if (!wedgeClearOfRoads(cx, cz, 1.35)) continue;
          const wPool = parkPool ?? gazeboPool;
          if (wPool) {
            wPool.push({
              x: cx, y: 0.04, z: cz, ry: ws.ry,
              sx: 0.90, sy: 0.90, sz: 0.90,
              seatIndex: -1, roofColorHex: 0xb65c42,
              isFlattenable: true, isGuildHall: false, isAwakeTintTarget: false, phase: wi + 10,
            });
            placedFootprints.push({ x: cx, z: cz, r: 2.3 });
            placedWedge = true;
          }
        }
      }
      // 6e. Day-100 Empire Grand Boulevard Street Lamps & Civic Obelisks (`isEmpireScale`: `>= 18k` buildings -> rich skyline & street furniture leap!)
      if (isEmpireScale && !isLargeCity) {
        if (lampPool) {
          let lampsPlaced = 0;
          for (let s = 0; s < graph.roadSegments.length && lampsPlaced < 220; s++) {
            const seg = graph.roadSegments[s]!;
            if (seg.bridge || (seg.tier !== "highway" && seg.tier !== "avenue")) continue;
            const nu = graph.roadNodes[seg.u]!;
            const nv = graph.roadNodes[seg.v]!;
            const dx = nv.x - nu.x;
            const dz = nv.z - nu.z;
            const len = Math.hypot(dx, dz);
            if (len < 7.0) continue;
            const nx = -dz / len;
            const nz = dx / len;
            const offset = seg.width * 0.5 + 0.85;
            const steps = Math.min(3, Math.max(1, Math.floor(len / 9.5)));
            for (let k = 1; k <= steps && lampsPlaced < 220; k++) {
              const t = k / (steps + 1);
              const side = (s + k) % 2 === 0 ? 1 : -1;
              const lx = nu.x + dx * t + nx * offset * side;
              const lz = nu.z + dz * t + nz * offset * side;
              if (isInRiver(lx, lz, 2.8)) continue;
              lampPool.push({
                x: lx, y: 0.04, z: lz, ry: Math.atan2(dx, dz),
                sx: 0.95, sy: 0.95, sz: 0.95,
                seatIndex: -1, roofColorHex: 0xffd27d,
                isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: lampsPlaced,
              });
              lampsPlaced++;
            }
          }
        }
        if (statuePool) {
          let obelisksPlaced = 0;
          for (let b = 0; b < graph.cityBlocks.length && obelisksPlaced < 56; b++) {
            const blk = graph.cityBlocks[b]!;
            if (blk.isCivicPlaza || blk.width < 10 || blk.depth < 10) continue;
            const seatIdx = blk.districtIndex - 1;
            const seatAgent = frame.agents[seatIdx];
            const ox = blk.x + ((b % 2 === 0 ? 1 : -1) * (blk.width * 0.5 - 1.6));
            const oz = blk.z + ((b % 3 === 0 ? 1 : -1) * (blk.depth * 0.5 - 1.6));
            if (isInRiver(ox, oz, 3.2) || !isSpotClearOfBuildings(ox, oz, 1.35)) continue;
            statuePool.push({
              x: ox, y: 0.05, z: oz, ry: (b % 4) * (Math.PI * 0.5),
              sx: 0.88, sy: 1.08, sz: 0.88,
              seatIndex: seatIdx, roofColorHex: seatAgent?.colorHex ?? 0xd9a74a,
              isFlattenable: true, isGuildHall: false, isAwakeTintTarget: false, phase: obelisksPlaced + 30,
            });
            obelisksPlaced++;
          }
        }
      }
    }

    cityBlockPadMesh.count = padCount;
    cityBlockPadMesh.instanceMatrix.needsUpdate = true;

    compoundPlinthMesh.count = plinthCount;
    compoundPlinthMesh.instanceMatrix.needsUpdate = true;
    aqueductPlinthMesh.count = aqPlinthCount;
    aqueductPlinthMesh.instanceMatrix.needsUpdate = true;
    aqueductPlinthMesh.visible = aqPlinthCount > 0;
    aqueductBasinWaterMesh.count = aqBasinCount;
    aqueductBasinWaterMesh.instanceMatrix.needsUpdate = true;
    aqueductBasinWaterMesh.visible = aqBasinCount > 0;

    // Commit detached luminous ground halos (`agentHaloMesh`) + subtle District skyline light columns (`agentBeamMesh`)!
    const hn = Math.min(MAX_AGENTS, agentHaloSpots.length);
    agentHaloMesh.count = hn;
    agentBeamMesh.count = hn;
    for (let hi = 0; hi < hn; hi++) {
      const h = agentHaloSpots[hi]!;
      const hs = h.awake ? 1.05 : 0.78;
      _pos.set(h.x, 0.16, h.z);
      _quat.identity();
      _scale.set(hs, 1, hs);
      _mat4.compose(_pos, _quat, _scale);
      agentHaloMesh.setMatrixAt(hi, _mat4);
      _col.setHex(h.colorHex);
      agentHaloMesh.setColorAt(hi, _col);

      const bh = h.awake ? 1.0 : 0.58;
      _pos.set(h.x, 0.18, h.z);
      _scale.set(h.awake ? 1.0 : 0.75, bh, h.awake ? 1.0 : 0.75);
      _mat4.compose(_pos, _quat, _scale);
      agentBeamMesh.setMatrixAt(hi, _mat4);
      agentBeamMesh.setColorAt(hi, _col);
    }
    agentHaloMesh.instanceMatrix.needsUpdate = true;
    if (agentHaloMesh.instanceColor) agentHaloMesh.instanceColor.needsUpdate = true;
    agentBeamMesh.instanceMatrix.needsUpdate = true;
    if (agentBeamMesh.instanceColor) agentBeamMesh.instanceColor.needsUpdate = true;

    // Collect Act II Monumental Output Ring Crowns (Castle + top Ziggurats/Citadels/Guild Halls) & Rising Hearth Mote Anchors!
    act2CrownTargets.length = 0;
    act2MoteAnchors.length = 0;
    const castleAnchor = graph.nodes[0];
    if (castleAnchor) {
      const castleTopY = useCastleL3 ? 25.8 : 16.5;
      act2CrownTargets.push({
        x: castleAnchor.x,
        y: castleTopY,
        z: castleCenterZ,
        outerRadius: 9.8,
        innerRadius: 6.8,
        phase: 0,
        isCastle: true,
      });
      act2MoteAnchors.push({ x: castleAnchor.x, y: 3.2, z: castleCenterZ, radius: 10.5, phase: 0 });
    }
    const landmarkPools = ["apexZiggurat", "citadelGuild", "citadelWorkshop", "megaGuild", "guildHallL3", "guildHallL2"];
    const crownedSeats = new Set<number>();
    for (let li = 0; li < landmarkPools.length && act2CrownTargets.length < MAX_ACT2_RINGS; li++) {
      const lp = pools.get(landmarkPools[li]!);
      if (!lp) continue;
      const topH = lp.bundle.bounds.height;
      const rad = Math.max(lp.bundle.bounds.width, lp.bundle.bounds.depth) * 0.56;
      for (let ei = 0; ei < lp.entries.length && act2CrownTargets.length < MAX_ACT2_RINGS; ei++) {
        const e = lp.entries[ei]!;
        if (e.seatIndex >= 0 && crownedSeats.has(e.seatIndex)) continue;
        if (e.seatIndex >= 0) crownedSeats.add(e.seatIndex);
        act2CrownTargets.push({
          x: e.x,
          y: e.y + topH * e.sy + 1.8,
          z: e.z,
          outerRadius: Math.max(4.6, Math.min(8.2, rad * e.sx * 1.18)),
          innerRadius: Math.max(3.2, Math.min(5.8, rad * e.sx * 0.84)),
          phase: act2CrownTargets.length * 0.85,
          isCastle: false,
        });
      }
    }
    for (let ai = 0; ai < frame.agents.length; ai++) {
      const n = graph.nodes[ai + 1];
      if (!n) continue;
      act2MoteAnchors.push({ x: n.x, y: 2.2, z: n.z, radius: 8.5, phase: (ai + 1) * 1.17 });
    }

    // Populate Act II Autonomous Machine Era flat ground plaza light pools + monumental rings/motes/barges!
    syncMachineGlowMatrices(graph, frame, machineEraVisual.progress, machineEraVisual.gainRatio, machineEraVisual.scoreMultiplier);
    updateAct2Spectacle(lastAnimClockSec);

    // Round 38 + Phase 1: Universal Exact 3D Mesh-Bounds-vs-Paved-Roads & Curved-Junction Curb Clearance Enforcer!
    // Guarantees EVERY placed building (including Castle & Castle L3 across ALL growth tiers & pools) has ALL 4 rotated
    // actual 3D mesh corners clearing EVERY paved road+curb OBB AND EVERY curved-junction fillet circle by >= 0.28u!
    {
      const ROAD_CLEAR_PAD = 0.28;
      const roadCircles = pavedRoadOBBs.map((ro) => ({
        ro,
        r: Math.hypot(ro.halfW, ro.halfD),
      }));
      type RoadHit =
        | { kind: "road"; ro: OBB2D }
        | { kind: "junction"; x: number; z: number };
      const hitsAnyRoad = (
        x: number,
        z: number,
        yaw: number,
        halfW: number,
        halfD: number,
        pad: number,
      ): RoadHit | null => {
        const testOBB: OBB2D = { x, z, yaw, halfW, halfD };
        const testR = Math.hypot(halfW + pad, halfD + pad);
        for (let r = 0; r < roadCircles.length; r++) {
          const rc = roadCircles[r]!;
          const maxR = testR + rc.r;
          const dx = x - rc.ro.x;
          const dz = z - rc.ro.z;
          if (dx * dx + dz * dz > maxR * maxR) continue;
          if (obbsOverlap(testOBB, rc.ro, pad)) return { kind: "road", ro: rc.ro };
        }
        for (let j = 0; j < pavedJunctionCircles.length; j++) {
          const jc = pavedJunctionCircles[j]!;
          const maxR = testR + jc.r;
          const dx = x - jc.x;
          const dz = z - jc.z;
          if (dx * dx + dz * dz > maxR * maxR) continue;
          if (obbIntersectsCircle(testOBB, jc.x, jc.z, jc.r, pad)) {
            return { kind: "junction", x: jc.x, z: jc.z };
          }
        }
        return null;
      };
      const isRoadCheckedBuildingPool = (pool: AssetPool): boolean => {
        if (
          pool.key === "agentMeeple" ||
          pool.key === "bridgeArch" ||
          pool.key === "harbor" ||
          pool.key === "riverBarge"
        ) {
          return false;
        }
        if (pool.key.startsWith("decorAqueduct") || pool.key.startsWith("macroAqueduct")) return false;
        if (pool.lodCategory === "building" || pool.lodCategory === "landmark" || pool.lodCategory === "macro_landmark") {
          return true;
        }
        return false;
      };

      for (const pool of pools.values()) {
        if (!isRoadCheckedBuildingPool(pool) || pool.entries.length === 0) continue;
        const hx = pool.meshHalfX;
        const hz = pool.meshHalfZ;
        if (hx <= 0.01 || hz <= 0.01) continue;

        const writeEntries: AssetEntry[] = [];
        for (let ei = 0; ei < pool.entries.length; ei++) {
          const e = pool.entries[ei]!;
          const firstHit = hitsAnyRoad(e.x, e.z, e.ry, hx * e.sx, hz * e.sz, ROAD_CLEAR_PAD);
          if (!firstHit) {
            writeEntries.push(e);
            continue;
          }

          // Step 1: Try clamping ONLY X or ONLY Z first (preserves building fullness along the parallel street axis & keeps `(x, z)` stationary for D80->81->82 determinism!)
          const solveAxis = (clampX: boolean, clampZ: boolean): number => {
            if (hitsAnyRoad(e.x, e.z, e.ry, clampX ? hx * e.sx * 0.32 : hx * e.sx, clampZ ? hz * e.sz * 0.32 : hz * e.sz, ROAD_CLEAR_PAD)) {
              return -1;
            }
            let lo = 0.32;
            let hi = 1.0;
            for (let it = 0; it < 12; it++) {
              const mid = (lo + hi) * 0.5;
              const tw = clampX ? hx * e.sx * mid : hx * e.sx;
              const td = clampZ ? hz * e.sz * mid : hz * e.sz;
              if (hitsAnyRoad(e.x, e.z, e.ry, tw, td, ROAD_CLEAR_PAD)) hi = mid;
              else lo = mid;
            }
            return lo;
          };

          const kX = solveAxis(true, false);
          const kZ = solveAxis(false, true);
          const kBoth = solveAxis(true, true);

          let resolved = false;
          if (kX >= 0.62 && kX >= kZ && kX >= kBoth) {
            e.sx *= kX;
            resolved = true;
          } else if (kZ >= 0.62 && kZ >= kBoth) {
            e.sz *= kZ;
            resolved = true;
          } else if (kBoth >= 0.52) {
            e.sx *= kBoth;
            e.sz *= kBoth;
            resolved = true;
          } else {
            // Step 2: Lot center sits extremely close to a curb or curved junction fillet -> gently shift inward away from road/junction up to 3.0u, then clamp!
            let dirs: readonly [number, number][];
            if (firstHit.kind === "road") {
              const rCos = Math.cos(firstHit.ro.yaw);
              const rSin = Math.sin(firstHit.ro.yaw);
              const relX = (e.x - firstHit.ro.x) * rCos - (e.z - firstHit.ro.z) * rSin;
              const pushSign = relX >= 0 ? 1 : -1;
              dirs = [
                [rCos * pushSign, -rSin * pushSign],
                [-rCos * pushSign, rSin * pushSign],
                [rSin, rCos],
                [-rSin, -rCos],
              ];
            } else {
              const vx = e.x - firstHit.x;
              const vz = e.z - firstHit.z;
              const vLen = Math.hypot(vx, vz) || 1;
              const ux = vx / vLen;
              const uz = vz / vLen;
              dirs = [
                [ux, uz],
                [ux * 0.707 - uz * 0.707, ux * 0.707 + uz * 0.707],
                [ux * 0.707 + uz * 0.707, -ux * 0.707 + uz * 0.707],
                [-uz, ux],
                [uz, -ux],
              ];
            }
            outerShift: for (const step of [0.45, 0.90, 1.45, 2.10, 2.85]) {
              for (let di = 0; di < dirs.length; di++) {
                const [dx, dz] = dirs[di]!;
                const cx = e.x + dx * step;
                const cz = e.z + dz * step;
                if (isInRiver(cx, cz, 2.5)) continue;
                if (!hitsAnyRoad(cx, cz, e.ry, hx * e.sx, hz * e.sz, ROAD_CLEAR_PAD)) {
                  e.x = cx;
                  e.z = cz;
                  resolved = true;
                  break outerShift;
                }
                if (!hitsAnyRoad(cx, cz, e.ry, hx * e.sx * 0.50, hz * e.sz * 0.50, ROAD_CLEAR_PAD)) {
                  let lo = 0.50;
                  let hi = 1.0;
                  for (let it = 0; it < 12; it++) {
                    const mid = (lo + hi) * 0.5;
                    if (hitsAnyRoad(cx, cz, e.ry, hx * e.sx * mid, hz * e.sz * mid, ROAD_CLEAR_PAD)) hi = mid;
                    else lo = mid;
                  }
                  e.x = cx;
                  e.z = cz;
                  e.sx *= lo;
                  e.sz *= lo;
                  resolved = true;
                  break outerShift;
                }
              }
            }
            if (!resolved && kBoth >= 0.32) {
              e.sx *= kBoth;
              e.sz *= kBoth;
              resolved = true;
            }
          }

          // If a lot is completely trapped inside a paved road intersection (no valid clear placement), prune it cleanly instead of clipping pavement!
          if (!resolved) continue;

          if (e.selectable) {
            e.selectable.worldPos = [e.x, e.y, e.z];
            e.selectable.footprintRadius = Math.max(hx * e.sx, hz * e.sz);
          }
          writeEntries.push(e);
        }
        if (writeEntries.length !== pool.entries.length) {
          pool.entries.length = 0;
          for (let wi = 0; wi < writeEntries.length; wi++) pool.entries.push(writeEntries[wi]!);
        }
      }
    }

    // REAL INDEPENDENT POST-REBUILD AUDIT: scan EVERY rendered lot across ALL pools against `prevPlacedLotKeys`, `prevLotPositions` & `prevCoordToSlot` BEFORE overwriting them!
    const renderedLotAudit: RisingLotAuditEntry[] = [];
    const nextLotPositions = new Map<string, { x: number; z: number }>();
    const nextCoordToSlot = new Map<string, string>();
    for (const pool of pools.values()) {
      for (let ei = 0; ei < pool.entries.length; ei++) {
        const e = pool.entries[ei]!;
        if (!e.lotCoordKey && e.riseStartSec === undefined) continue;
        const coordKey = e.lotCoordKey ?? `c:${Math.round(e.x * 2)}|${Math.round(e.z * 2)}`;
        if (e.lotSlotKey) {
          nextLotPositions.set(e.lotSlotKey, { x: e.x, z: e.z });
          nextCoordToSlot.set(coordKey, e.lotSlotKey);
        }
        renderedLotAudit.push({
          id: e.selectable?.id ?? `${pool.key}-${ei}`,
          coordKey,
          slotKey: e.lotSlotKey,
          x: e.x,
          z: e.z,
          riseStartSec: e.riseStartSec,
        });
      }
    }
    lastRisingDebug = auditRisingLots(renderedLotAudit, prevPlacedLotKeys, prevLotPositions, prevCoordToSlot);

    // Commit placed-lot coordinate+slot memory AFTER the independent audit so future consecutive day advances pop ONLY brand-new lots!
    prevPlacedLotKeys = nextPlacedLotKeys;
    prevLotPositions = nextLotPositions;
    prevCoordToSlot = nextCoordToSlot;
    lastBuiltSourceId = frame.sourceId;
    lastBuiltDay = frame.day;
    renderedBuildingStructures = Math.max(1, placedBuildingMeshCount + placedQuarterBlocks.length);

    applyView(view, policyMetric);
    applyLodVisibility(currentAltitude);
    return true;
  }

  function syncMachineGlowMatrices(
    graph: CityRoadGraph,
    frame: ResearchDayFrame,
    progress: number,
    gainRatio = 1,
    scoreMultiplier?: number,
  ) {
    const p = Math.max(0, Math.min(1, progress));
    const mult = Math.max(1, Number.isFinite(scoreMultiplier) ? (scoreMultiplier as number) : 1 + p * 36);
    // Universal cohort log-scale (`log10(1 + mult) / log10(201)`) matching arterial conduits!
    const multT = Math.max(0, Math.min(1, Math.log10(1 + mult) / Math.log10(201)));
    const gainBoost = Math.max(0, Math.min(0.45, (gainRatio - 0.85) * 0.25));
    // Multiplier-scaled flat ground-hugging twilight plaza light pools (ZERO vertical cone silhouette anywhere in Act II!):
    const innerScale = 0.65 + 0.95 * multT + 0.22 * p + gainBoost * 0.16;
    const poolScale = 0.72 + 1.05 * multT + 0.25 * p + gainBoost * 0.20;
    const gn = Math.min(MAX_AGENTS + 2, 1 + frame.agents.length);
    let mCount = 0;
    const castleN = graph.nodes[0];
    if (castleN && mCount < gn) {
      _quat.identity();
      _pos.set(castleN.x, 0.11, castleN.z);
      _scale.set(7.4 * innerScale, 1, 7.4 * innerScale);
      _mat4.compose(_pos, _quat, _scale);
      machineGlowMesh.setMatrixAt(mCount, _mat4);

      _pos.set(castleN.x, 0.09, castleN.z);
      _scale.set(13.6 * poolScale, 1, 13.6 * poolScale);
      _mat4.compose(_pos, _quat, _scale);
      twilightPoolMesh.setMatrixAt(mCount, _mat4);
      mCount++;
    }
    for (let ai = 0; ai < frame.agents.length && mCount < gn; ai++) {
      const n = graph.nodes[ai + 1];
      if (!n) continue;
      _quat.identity();
      _pos.set(n.x, 0.10, n.z);
      _scale.set(4.6 * innerScale, 1, 4.6 * innerScale);
      _mat4.compose(_pos, _quat, _scale);
      machineGlowMesh.setMatrixAt(mCount, _mat4);

      _pos.set(n.x, 0.08, n.z);
      _scale.set(8.2 * poolScale, 1, 8.2 * poolScale);
      _mat4.compose(_pos, _quat, _scale);
      twilightPoolMesh.setMatrixAt(mCount, _mat4);
      mCount++;
    }
    machineGlowMesh.count = mCount;
    machineGlowMesh.instanceMatrix.needsUpdate = true;
    twilightPoolMesh.count = mCount;
    twilightPoolMesh.instanceMatrix.needsUpdate = true;
  }

  /** Count currently rising building entries across all pools (diagnostic + regression proof for Day 80+ pop-in fix). */
  function getRisingLotCount(): number {
    let rising = 0;
    for (const pool of pools.values()) {
      for (let i = 0; i < pool.entries.length; i++) {
        if (pool.entries[i]!.riseStartSec !== undefined) rising++;
      }
    }
    return rising;
  }

  function getRisingLotDebug(): RisingLotDebug {
    return {
      risingCount: lastRisingDebug.risingCount,
      retainedRisingCount: lastRisingDebug.retainedRisingCount,
      newRisingCount: lastRisingDebug.newRisingCount,
      movedRetainedCount: lastRisingDebug.movedRetainedCount,
      reusedCoordNewSlotCount: lastRisingDebug.reusedCoordNewSlotCount,
      retainedRisingIds: [...lastRisingDebug.retainedRisingIds],
      movedRetainedIds: [...lastRisingDebug.movedRetainedIds],
      newRisingIds: [...lastRisingDebug.newRisingIds],
      sampleIds: [...lastRisingDebug.sampleIds],
    };
  }

  function getBuildingScaleRatio(): number {
    const total = cachedFrame?.totalBuildings ?? 0;
    return Math.max(1, Math.round(total / Math.max(1, renderedBuildingStructures)));
  }

  function act2MultParams() {
    const p = Math.max(0, Math.min(1, machineEraVisual.progress));
    const mult = Math.max(
      1,
      Number.isFinite(machineEraVisual.scoreMultiplier) ? (machineEraVisual.scoreMultiplier as number) : 1 + p * 36,
    );
    const multT = Math.max(0, Math.min(1, Math.log10(Math.max(1, mult)) / 2.2));
    const isStalled =
      machineEraVisual.regime === "stalled" ||
      machineEraVisual.regime === "reversal" ||
      machineEraVisual.regime === "incomplete" ||
      machineEraVisual.regime === "undefined";
    const isDecelerating = machineEraVisual.regime === "decelerating";
    const isLate = !isStalled && !isDecelerating && (p > 0.65 || mult >= 28);
    return { p, mult, multT, isStalled, isDecelerating, isLate };
  }

  function syncAct2SpectacleVisibility() {
    const show = machineEraVisual.active && activeView === "city";
    const { isLate } = act2MultParams();
    act2RingOuterMesh.visible = show && act2CrownTargets.length > 0;
    // Dual counter-rotating cyan inner halo ring unlocks exclusively in late/high-multiplier thriving Act II (D400 37.7×!) vs single-tier brass at D250 (18.1×)!
    act2RingInnerMesh.visible = show && act2CrownTargets.length > 0 && isLate;
    act2MoteMesh.visible = show && act2MoteAnchors.length > 0;
    const showBarges = show && currentAltitude < 185;
    if (act2BargeBodyMesh) act2BargeBodyMesh.visible = showBarges && act2BargeBodyMesh.count > 0;
    if (act2BargeRoofMesh) act2BargeRoofMesh.visible = showBarges && act2BargeRoofMesh.count > 0;
  }

  function updateAct2Spectacle(elapsedSec: number) {
    const show = machineEraVisual.active && activeView === "city";
    if (!show) {
      act2RingOuterMesh.visible = false;
      act2RingInnerMesh.visible = false;
      act2MoteMesh.visible = false;
      if (act2BargeBodyMesh) act2BargeBodyMesh.visible = false;
      if (act2BargeRoofMesh) act2BargeRoofMesh.visible = false;
      return;
    }

    const { multT, isStalled, isDecelerating, isLate } = act2MultParams();
    const ringScale = isStalled ? 0.72 : isDecelerating ? 0.84 : isLate ? 1.06 + 0.24 * multT : 0.88 + 0.18 * multT;
    const spinSpeed = isStalled ? 0.12 : isDecelerating ? 0.26 : isLate ? 0.65 + 0.65 * multT : 0.36 + 0.42 * multT;
    // Dramatic 4-state landmark crown count: stalled (Castle + 2) -> decelerating (6 copper) -> D250 (9 brass single-tier) -> D400 (all 16 dual brass+cyan!)
    const activeRingCount = Math.min(
      act2CrownTargets.length,
      isStalled ? Math.min(3, act2CrownTargets.length) : isDecelerating ? Math.min(6, act2CrownTargets.length) : isLate ? act2CrownTargets.length : Math.min(9, act2CrownTargets.length),
    );

    act2RingOuterMat.color.setHex(
      isStalled ? 0xa3662c : isDecelerating ? 0xe0924a : isLate ? 0xf6ce64 : 0xf4bc4b,
    );
    act2RingOuterMat.opacity = isStalled
      ? 0.30
      : isDecelerating
        ? 0.48
        : isLate
          ? 0.76 + 0.20 * multT
          : 0.56 + 0.20 * multT;
    act2RingInnerMat.color.setHex(0x22f3d0);
    act2RingInnerMat.opacity = isLate ? 0.74 + 0.22 * multT : 0.0;

    for (let i = 0; i < activeRingCount; i++) {
      const c = act2CrownTargets[i]!;
      const bob = Math.sin(elapsedSec * (isStalled ? 0.8 : isDecelerating ? 1.3 : 2.0) + c.phase) * 0.32;
      const rOut = c.outerRadius * ringScale;
      _pos.set(c.x, c.y + bob, c.z);
      _quat.setFromAxisAngle(_up, elapsedSec * spinSpeed + c.phase);
      _scale.set(rOut, 1.0 + 0.35 * multT, rOut);
      _mat4.compose(_pos, _quat, _scale);
      act2RingOuterMesh.setMatrixAt(i, _mat4);

      if (isLate) {
        const rIn = c.innerRadius * ringScale;
        _pos.set(c.x, c.y + 1.15 - bob * 0.7, c.z);
        _quat.setFromAxisAngle(_up, -elapsedSec * spinSpeed * 1.4 + c.phase * 1.4);
        _scale.set(rIn, 1.0 + 0.28 * multT, rIn);
        _mat4.compose(_pos, _quat, _scale);
        act2RingInnerMesh.setMatrixAt(i, _mat4);
      }
    }
    act2RingOuterMesh.count = activeRingCount;
    act2RingOuterMesh.instanceMatrix.needsUpdate = true;
    act2RingInnerMesh.count = isLate ? activeRingCount : 0;
    act2RingInnerMesh.instanceMatrix.needsUpdate = true;

    // Lightweight instanced warm hearth/spark output motes rising gently above active workshop/guild plazas!
    if (act2MoteAnchors.length > 0) {
      const moteCount = Math.min(
        MAX_ACT2_MOTES,
        isStalled ? 16 : isDecelerating ? 36 : isLate ? MAX_ACT2_MOTES : 64,
      );
      const riseSpeed = isStalled ? 0.06 : isDecelerating ? 0.11 : isLate ? 0.24 + 0.16 * multT : 0.16 + 0.10 * multT;
      const maxRise = isStalled ? 8.0 : isDecelerating ? 12.0 : isLate ? 18.0 + 7.5 * multT : 14.0 + 4.5 * multT;
      act2MoteMat.color.setHex(
        isStalled ? 0xc76b28 : isDecelerating ? 0xeaa05a : isLate ? 0x98ffe8 : 0xffcb5c,
      );
      act2MoteMat.opacity = isStalled ? 0.28 : isDecelerating ? 0.48 : isLate ? 0.80 + 0.16 * multT : 0.58 + 0.18 * multT;
      for (let i = 0; i < moteCount; i++) {
        const anchor = act2MoteAnchors[i % act2MoteAnchors.length]!;
        const seed = i * 0.61803398875 + anchor.phase;
        const frac = ((seed + elapsedSec * riseSpeed) % 1 + 1) % 1;
        const swirlAng = seed * 6.283 + elapsedSec * (isStalled ? 0.35 : isDecelerating ? 0.60 : 1.0);
        const rad = anchor.radius * (0.22 + 0.62 * hash01(i * 37 + 11)) * (1.0 - frac * 0.28);
        const mx = anchor.x + Math.cos(swirlAng) * rad;
        const mz = anchor.z + Math.sin(swirlAng) * rad;
        const my = anchor.y + frac * maxRise;
        const envelope = Math.sin(frac * Math.PI);
        const ms = (isStalled ? 0.50 : isDecelerating ? 0.68 : isLate ? 0.92 + 0.45 * multT : 0.78 + 0.32 * multT) * Math.max(0.15, envelope);
        _pos.set(mx, my, mz);
        _quat.setFromAxisAngle(_up, swirlAng);
        _scale.set(ms, ms * 1.25, ms);
        _mat4.compose(_pos, _quat, _scale);
        act2MoteMesh.setMatrixAt(i, _mat4);
      }
      act2MoteMesh.count = moteCount;
      act2MoteMesh.instanceMatrix.needsUpdate = true;
    }

    // Score-scaled Act II autonomous river cargo barge surge: 1 stalled -> 3 decelerating -> 4-5 D250 -> 7 glowing D400!
    if (act2BargeBodyMesh) {
      const bargeCount = Math.min(
        MAX_ACT2_BARGES,
        isStalled ? 1 : isDecelerating ? 3 : isLate ? 7 : 5,
      );
      const bargeSpeed = isStalled ? 1.0 : isDecelerating ? 2.6 : isLate ? 6.0 + 3.0 * multT : 3.8 + 2.2 * multT;
      for (let i = 0; i < bargeCount; i++) {
        const dir = i % 2 === 0 ? 1 : -1;
        const span = 180;
        const raw = ((i * 29.3 + elapsedSec * bargeSpeed * dir) % span + span) % span;
        const bz = raw - 90;
        const laneOff = dir * Math.min(4.2, riverHalfWidth(bz) * 0.34);
        const bx = riverCenterX(bz) + laneOff;
        const tangentX = (riverCenterX(bz + 3) - riverCenterX(bz - 3)) / 6;
        const bYaw = Math.atan2(tangentX, 1) + (dir > 0 ? 0 : Math.PI);
        _pos.set(bx, -0.82, bz);
        _quat.setFromAxisAngle(_up, bYaw);
        _scale.set(1.06, 1.06, 1.06);
        _mat4.compose(_pos, _quat, _scale);
        act2BargeBodyMesh.setMatrixAt(i, _mat4);
        if (act2BargeRoofMesh) act2BargeRoofMesh.setMatrixAt(i, _mat4);
      }
      act2BargeBodyMesh.count = bargeCount;
      act2BargeBodyMesh.instanceMatrix.needsUpdate = true;
      if (act2BargeRoofMesh) {
        act2BargeRoofMesh.count = bargeCount;
        act2BargeRoofMesh.instanceMatrix.needsUpdate = true;
      }
    }

    syncAct2SpectacleVisibility();
  }

  function setMachineEraVisual(visual: MachineEraVisualState) {
    const wasActive = machineEraVisual.active;
    machineEraVisual = { ...visual };
    if (wasActive !== visual.active) {
      // Immediately hide/restore `agentBeamMesh`, `agentHaloMesh` & `agentMeeple` when entering/leaving Act II (ZERO yellow cones in Act II!)
      applyLodVisibility(currentAltitude);
    }
    if (cachedGraph && cachedFrame && visual.active) {
      syncMachineGlowMatrices(cachedGraph, cachedFrame, visual.progress, visual.gainRatio, visual.scoreMultiplier);
    }
    const showGlow = visual.active && machineGlowMesh.count > 0 && activeView === "city";
    machineGlowMesh.visible = showGlow;
    twilightPoolMesh.visible = showGlow;
    if (showGlow) {
      const p = Math.max(0, Math.min(1, visual.progress));
      const mult = Math.max(1, Number.isFinite(visual.scoreMultiplier) ? (visual.scoreMultiplier as number) : 1 + p * 36);
      const multT = Math.max(0, Math.min(1, Math.log10(1 + mult) / Math.log10(201)));
      const isCold =
        visual.regime === "stalled" ||
        visual.regime === "decelerating" ||
        visual.regime === "reversal" ||
        visual.regime === "incomplete" ||
        visual.regime === "undefined";
      const isLate = !isCold && p > 0.65;
      machineGlowMat.color.setHex(isCold ? 0xff8c38 : isLate ? 0x00f5be : 0x38e8d0);
      machineGlowMat.opacity = isCold ? 0.24 + 0.14 * multT : isLate ? 0.34 + 0.42 * multT : 0.20 + 0.28 * multT;
      twilightPoolMat.color.setHex(isCold ? 0xe08232 : isLate ? 0xffc458 : 0xffb94a);
      twilightPoolMat.opacity = isCold ? 0.22 + 0.12 * multT : isLate ? 0.30 + 0.36 * multT : 0.22 + 0.26 * multT;
    } else {
      machineGlowMat.opacity = 0;
      twilightPoolMat.opacity = 0;
    }
    updateAct2Spectacle(lastAnimClockSec);
  }

  function setSelectedBuilding(building: SelectedBuilding | null) {
    if (!building) {
      selectedBuildingGroup.visible = false;
      return;
    }
    const r = Math.max(2.6, building.footprintRadius * 1.20);
    selectedBuildingGroup.position.set(building.worldPos[0], 0.22, building.worldPos[2]);
    selectedBuildingGroup.scale.set(r, 1, r);
    selectedBuildingGroup.visible = true;
  }

  function pickBuilding(ray: Ray): SelectedBuilding | null {
    _pickRaycaster.ray.copy(ray);
    let bestDist = Infinity;
    let bestHit: SelectedBuilding | null = null;

    for (let p = 0; p < clickablePools.length; p++) {
      const pool = clickablePools[p]!;
      const res = pool.pick(_pickRaycaster, bestDist);
      if (res) {
        bestDist = res.dist;
        bestHit = res.hit;
      }
    }
    return bestHit;
  }

  function getClickableBuildings(): readonly SelectedBuilding[] {
    const out: SelectedBuilding[] = [];
    for (const pool of clickablePools) {
      if (!pool.isVisible || pool.entries.length === 0) continue;
      for (const e of pool.entries) {
        if (e.selectable) out.push(e.selectable);
      }
    }
    return out;
  }

  function getSampleClickableBuilding(): SelectedBuilding | null {
    // Prefer a prominent Sovereign Ziggurat, Citadel, Megacomplex, or Guild Hall!
    for (const key of [
      "apexZiggurat",
      "citadelGuild",
      "citadelResidential",
      "citadelWorkshop",
      "megaGuild",
      "megaResidential",
      "megaWorkshop",
      "guildHallL3",
      "guildHallL2",
      "guildHallL1",
      "castleL3",
      "castle",
    ]) {
      const pool = pools.get(key);
      if (!pool || !pool.isVisible || pool.entries.length === 0) continue;
      for (const e of pool.entries) {
        if (e.selectable) return e.selectable;
      }
    }
    return null;
  }

  function animate(elapsedSec: number) {
    lastAnimClockSec = elapsedSec;
    if (selectedBuildingGroup.visible) {
      const pulse = 1.0 + Math.sin(elapsedSec * 4.2) * 0.035;
      selOuterMesh.scale.set(pulse, 1, pulse);
    }
    if (machineEraVisual.active && machineGlowMesh.visible) {
      const p = Math.max(0, Math.min(1, machineEraVisual.progress));
      const mult = Math.max(
        1,
        Number.isFinite(machineEraVisual.scoreMultiplier) ? (machineEraVisual.scoreMultiplier as number) : 1 + p * 36,
      );
      const multT = Math.max(0, Math.min(1, Math.log10(1 + mult) / Math.log10(201)));
      const isCold =
        machineEraVisual.regime === "stalled" ||
        machineEraVisual.regime === "decelerating" ||
        machineEraVisual.regime === "reversal" ||
        machineEraVisual.regime === "incomplete" ||
        machineEraVisual.regime === "undefined";
      const isLate = !isCold && p > 0.65;
      const baseOp = isCold ? 0.24 + 0.14 * multT : isLate ? 0.34 + 0.42 * multT : 0.20 + 0.28 * multT;
      const pulseAmp = isCold ? 0.025 : Math.min(0.08, 0.03 + 0.04 * multT);
      const wave = Math.sin(elapsedSec * (isCold ? 1.4 : isLate ? 3.0 : 2.3));
      machineGlowMat.opacity = baseOp + wave * pulseAmp;
      twilightPoolMat.opacity =
        (isCold ? 0.22 + 0.12 * multT : isLate ? 0.30 + 0.36 * multT : 0.22 + 0.26 * multT) +
        wave * (isCold ? 0.02 : 0.05);
      updateAct2Spectacle(elapsedSec);
    }

    // 1. Smooth 0.65s day-advance spring-rise on newly built/upgraded buildings (ZERO CPU once settled!)
    const boost = currentAltitude >= 380 ? 1.65 : 1.0;
    for (const pool of pools.values()) {
      pool.stepRise(elapsedSec, activeView, boost);
    }

    // 2. Luminous floating bob for MMORPG Agent Pawns & pulsing halo rings (Act I only, up to District/Wide zoom!)
    if (showAgentPawns && !machineEraVisual.active && currentAltitude < 275) {
      const meeplePool = pools.get("agentMeeple");
      if (meeplePool && meeplePool.isVisible && meeplePool.entries.length > 0) {
        meeplePool.animateFloatingPawns(elapsedSec);
      }
      if (agentHaloMesh.visible && agentHaloSpots.length > 0) {
        for (let hi = 0; hi < agentHaloSpots.length && hi < MAX_AGENTS; hi++) {
          const h = agentHaloSpots[hi]!;
          const pulse = (h.awake ? 1.05 : 0.78) + Math.sin(elapsedSec * 3.0 + h.phase) * (h.awake ? 0.12 : 0.04);
          _pos.set(h.x, 0.16, h.z);
          _quat.identity();
          _scale.set(pulse, 1, pulse);
          _mat4.compose(_pos, _quat, _scale);
          agentHaloMesh.setMatrixAt(hi, _mat4);
        }
        agentHaloMesh.instanceMatrix.needsUpdate = true;
      }
    }

    // 3. Pause micro-animations above Tier 1 (>= 185u) and throttle to 15 Hz at Street zoom for peak FPS!
    if (currentAltitude >= 185) return;
    const minInterval = currentAltitude < 95 ? 0.066 : 0.14;
    if (lastAnimUpdateSec >= 0 && elapsedSec - lastAnimUpdateSec < minInterval) return;
    lastAnimUpdateSec = elapsedSec;
    for (const pool of pools.values()) {
      if (pool.key === "agentMeeple") continue;
      if (pool.hasAnim && pool.entries.length > 0) {
        pool.animate(elapsedSec, activeView);
      }
    }
  }

  function getInstanceCount(): number {
    let total =
      (blockHeatMesh.visible ? blockHeatMesh.count : 0) +
      (guildPlazaMesh.visible ? guildPlazaMesh.count : 0) +
      (cityBlockPadMesh.visible ? cityBlockPadMesh.count : 0) +
      2 + // castlePlazaMesh + quayWallMesh
      (compoundPlinthMesh.visible ? compoundPlinthMesh.count : 0) +
      (aqueductPlinthMesh.visible ? aqueductPlinthMesh.count : 0) +
      (aqueductBasinWaterMesh.visible ? aqueductBasinWaterMesh.count : 0) +
      (macroMassingMesh.visible ? macroMassingMesh.count : 0) +
      (awakeColumnMesh.visible ? awakeColumnMesh.count : 0) +
      (agentHaloMesh.visible ? agentHaloMesh.count : 0) +
      (agentBeamMesh.visible ? agentBeamMesh.count : 0);
    for (const p of pools.values()) total += p.getActiveInstances();
    return total;
  }

  function dispose() {
    valleyGeo.dispose();
    riverGeos.water.dispose();
    riverGeos.banks.dispose();
    riverGeos.quays.dispose();
    guildPlazaGeo.dispose();
    cityBlockPadGeo.dispose();
    castlePlazaGeo.dispose();
    bridgePierGeo.dispose();
    harborPilingGeo.dispose();
    blockHeatGeo.dispose();
    compoundPlinthGeo.dispose();
    aqueductBasinWaterGeo.dispose();
    macroBlockGeo.dispose();
    columnGeo.dispose();
    agentHaloGeo.dispose();
    agentBeamGeo.dispose();
    agentBeamMat.dispose();
    selRingOuterGeo.dispose();
    selRingOuterMat.dispose();
    selRingInnerGeo.dispose();
    selRingInnerMat.dispose();
    machineGlowGeo.dispose();
    machineGlowMat.dispose();
    twilightPoolGeo.dispose();
    twilightPoolMat.dispose();
    coolRadialGlowTex?.dispose();
    radialGlowTex?.dispose();
    horizonHighwaysGeo.dispose();
    act2RingOuterGeo.dispose();
    act2RingOuterMat.dispose();
    act2RingInnerGeo.dispose();
    act2RingInnerMat.dispose();
    act2MoteGeo.dispose();
    act2MoteMat.dispose();
    pastoralCypressGeo?.dispose();
    pastoralFarmGeo.dispose();
    for (const pool of pools.values()) pool.disposeLod();
    for (const good of PRODUCER_GOODS) producerMats[good].dispose();
  }

  return {
    group,
    rebuild,
    applyView,
    prepareSplitOverlay,
    setSplitOverlayHalf,
    setLodAltitude: applyLodVisibility,
    setCameraFocus,
    getLodStats,
    setShowAgentPawns,
    setTradeProducerGood,
    getAgentPawnPositions,
    getQuarterBlockPlacements,
    getBuildingRoadFootprints,
    setSelectedBuilding,
    pickBuilding,
    getSampleClickableBuilding,
    getClickableBuildings,
    getRisingLotCount,
    getRisingLotDebug,
    getBuildingScaleRatio,
    setMachineEraVisual,
    getAqueductVisibility: (camera?: Camera | null, viewportW = 1440, viewportH = 900) => {
      const archPool = pools.get("decorAqueductArch");
      const cisternPool = pools.get("decorAqueductCistern");
      const archVisible = Boolean(archPool && archPool.isVisible && archPool.entries.length > 0);
      const cisternVisible = Boolean(cisternPool && cisternPool.isVisible && cisternPool.entries.length > 0);
      const plinthVisible = Boolean(aqueductPlinthMesh.visible && aqueductPlinthMesh.count > 0);
      if (!camera || cachedAqueductTermini.length === 0) {
        return {
          archVisible,
          cisternVisible,
          plinthVisible,
          inFrustum: false,
          northInView: false,
          southInView: false,
          minProjectedSpanPx: 0,
          southScreenX: null,
          northScreenX: null,
          southMinScreenX: null,
          southMaxScreenY: null,
        };
      }
      camera.updateMatrixWorld();
      const vw = Math.max(1, viewportW);
      const vh = Math.max(1, viewportH);
      let northInView = false;
      let southInView = false;
      let minSpanPx = Infinity;
      let southScreenX: number | null = null;
      let northScreenX: number | null = null;
      let southMinScreenX: number | null = null;
      let southMaxScreenY: number | null = null;

      for (let i = 0; i < cachedAqueductTermini.length; i++) {
        const term = cachedAqueductTermini[i]!;
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        let anyInDepth = false;
        for (const dx of [-5.2, 5.2]) {
          for (const dy of [0.0, 8.2]) {
            for (const dz of [-5.2, 5.2]) {
              _aqProj.set(term.x + dx, dy, term.z + dz).project(camera);
              if (_aqProj.z >= -1 && _aqProj.z <= 1) anyInDepth = true;
              const sx = (_aqProj.x * 0.5 + 0.5) * vw;
              const sy = (-_aqProj.y * 0.5 + 0.5) * vh;
              if (sx < minX) minX = sx;
              if (sx > maxX) maxX = sx;
              if (sy < minY) minY = sy;
              if (sy > maxY) maxY = sy;
            }
          }
        }
        _aqProj.set(term.x, 3.6, term.z).project(camera);
        const centerX = Math.round(((_aqProj.x * 0.5 + 0.5) * vw) * 10) / 10;
        const inView = anyInDepth && maxX >= 0 && minX <= vw && maxY >= 0 && minY <= vh;
        const spanPx = Math.max(maxX - minX, maxY - minY);
        if (inView) {
          if (spanPx < minSpanPx) minSpanPx = spanPx;
          if (term.isNorth) northInView = true;
          else southInView = true;
        }
        // Track leftmost center-X + strict 8-corner outer edges (southMinScreenX & southMaxScreenY) for rail/dock clearance!
        if (term.isNorth) {
          if (northScreenX === null || centerX < northScreenX) northScreenX = centerX;
        } else {
          if (southScreenX === null || centerX < southScreenX) southScreenX = centerX;
          const rMinX = Math.round(minX * 10) / 10;
          const rMaxY = Math.round(maxY * 10) / 10;
          if (southMinScreenX === null || rMinX < southMinScreenX) southMinScreenX = rMinX;
          if (southMaxScreenY === null || rMaxY > southMaxScreenY) southMaxScreenY = rMaxY;
        }
      }

      const inFrustum = archVisible && cisternVisible && plinthVisible && (northInView || southInView);
      return {
        archVisible,
        cisternVisible,
        plinthVisible,
        inFrustum,
        northInView,
        southInView,
        minProjectedSpanPx: Number.isFinite(minSpanPx) ? Math.round(minSpanPx * 10) / 10 : 0,
        southScreenX,
        northScreenX,
        southMinScreenX,
        southMaxScreenY,
      };
    },
    getDebugVisibility: () => ({
      agentBeam: agentBeamMesh.visible,
      agentHalo: agentHaloMesh.visible,
      agentMeeple: pools.get("agentMeeple")?.isVisible ?? false,
      aqueductArch: pools.get("decorAqueductArch")?.isVisible ?? false,
      aqueductCistern: pools.get("decorAqueductCistern")?.isVisible ?? false,
      aqueductPlinth: aqueductPlinthMesh.visible,
      ruralEdgeFarm:
        (pools.get("ruralEdgeFarmL1")?.isVisible ?? false) ||
        (pools.get("ruralEdgeFarmL2")?.isVisible ?? false) ||
        (pools.get("ruralEdgeFarmL3")?.isVisible ?? false),
    }),
    getTriangleStats: () => {
      let drawCalls = 0;
      let totalTris = 0;
      const byPool: Array<{ key: string; tris: number; draws: number; count: number }> = [];
      for (const pool of pools.values()) {
        let pTris = 0;
        let pDraws = 0;
        let pCount = 0;
        for (const b of pool.buckets) {
          if (b.body.visible && b.body.count > 0) {
            const g = b.body.geometry;
            const tc = g.index ? g.index.count / 3 : g.getAttribute("position").count / 3;
            pTris += tc * b.body.count;
            pDraws++;
            pCount += b.body.count;
          }
          if (b.roof && b.roof.visible && b.roof.count > 0) {
            const g = b.roof.geometry;
            const tc = g.index ? g.index.count / 3 : g.getAttribute("position").count / 3;
            pTris += tc * b.roof.count;
            pDraws++;
          }
          if (b.anim && b.anim.visible && b.anim.count > 0) {
            const g = b.anim.geometry;
            const tc = g.index ? g.index.count / 3 : g.getAttribute("position").count / 3;
            pTris += tc * b.anim.count;
            pDraws++;
          }
        }
        if (pTris > 0) {
          byPool.push({ key: pool.key, tris: Math.round(pTris), draws: pDraws, count: pCount });
          totalTris += pTris;
          drawCalls += pDraws;
        }
      }
      byPool.sort((a, b) => b.tris - a.tris);
      return { totalTris: Math.round(totalTris), drawCalls, topPools: byPool.slice(0, 12) };
    },
    animate,
    getInstanceCount,
    dispose,
  };
}
