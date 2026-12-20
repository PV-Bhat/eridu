import { getAgentColorIdentity } from "./agent-palette";
import { ORDER_OF_MAGNITUDE_WONDERS, type PlacedWonderInfo } from "./ui/achievements/milestones";
import { TEX_LAYER } from "./assets/builder";
import { buildRomanTheatre, buildTriumphalArch, pastureEdge } from "./assets/extractors";
import { buildCharterBoard, granary as buildGranary, STOCKPILE_BUILDERS } from "./assets/kit/storage-kit";
import { buildStonePine } from "./assets/mediterranean-trees";
import { buildResidence, hasResidentialStyles, type ResidenceStyle } from "./assets/workshops";
import { connectPlot, dressPlot, frontages, planPlot, sharedFrontages, yards, type Access, type Plot } from "./assets/classic-tiers/plots";
import { coastalWaterU, getActiveWorldPlan, setActiveWorldPlan, updateCoastGrowth, type WorldPlan } from "./world-plan";
import { Masonry } from "./masonry";
import { worldPlanFor } from "./grid";
import { neighborhood } from "./neighborhood";
import { selectEraActiveRoadSegments } from "./motion";
import { settlementStage } from "./riverfront";
import type { Site } from "./score-columns";
import { continuesJourney } from "./playback";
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
  Euler,
  Frustum,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  Ray,
  Raycaster,
  RingGeometry,
  SRGBColorSpace,
  Sphere,
  Vector3,
  type Camera,
  type Material,
} from "three";
import type { ClassicHighTierKey, ClassicHighTierRegistry } from "./assets/classic-tiers";
import { BRIDGE_WIDTH_SCALE, bridgeFitsCanal } from "./bridge-section";
import type { woodlandShade } from "./woodland";
import { valleySurface } from "./valley-surface";
import type { AnimatedPartMode, AssetBundle, AssetRegistry } from "./assets/types";
import type { compileBlueprintGeometry as CompileBlueprintGeometryFn } from "./assets/blueprint-compiler";
import type {
  applySkyscraperUVs as ApplySkyscraperUVsFn,
  createSkyscraperPbrTextures as CreateSkyscraperPbrTexturesFn,
} from "./assets/skyscraper-textures";
import type {
  BuildingVariant,
  CompiledSteampunkMesh,
  createStyledMeshCache as CreateStyledMeshCacheFn,
  getRoleLevelSpec as GetRoleLevelSpecFn,
} from "./assets/steampunk-styles";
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
  sampleRiverWave,
  type ObservatoryMaterials,
} from "./materials";
import { curbWidthForTier } from "./road-mesh";
import { isInsideRiverfrontPromenadeBand, RIVERFRONT_FOUNTAIN_CLEARANCE } from "./riverfront";
import {
  ARCHITECTURAL_STYLE_BY_ID,
  BUILDING_LEVEL_MILESTONES,
  COMMODITY_HEX,
  DEFAULT_ARCHITECTURAL_STYLE,
  MAX_BUILDING_LEVEL,
  type AgentDistrictData,
  type ArchitecturalStyleId,
  type BlueprintRecord,
  type BuildingRole,
  type CityTowerPlacement,
  type CrossStyleStack,
  type EconomicBuildingAnchor,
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
const _sunClay = new Color(0xe2b890);
const _kilnTiles = [new Color(0xb45c3c), new Color(0xd09e68), new Color(0x6f685c)];
function frontage(x:number, z:number) {
  const phase = Math.sin(x * 13.787 + z * 48.119) * 33927.382;
  return phase - Math.floor(phase);
}
const _roofHsl = { h: 0, s: 0, l: 0 };

/**
 * C2-SK-1: Sun-Baked Mediterranean Roof Luminance Floor & Per-Lot Tile Micro-Variation.
 * Prevents dark/cool district colors (`Teal`, `Copper`, `Sage`, `Slate`) from collapsing to
 * near-black charcoal when multiplied against terracotta roof vertex colors, while preserving
 * clear district hue identity and deterministic per-lot sun-bleach variety (`city` view only).
 */
function applySunBakedRoofColor(out: Color, hex: number, x: number, z: number, isDistrict: boolean) {
  out.setHex(hex);
  if (isDistrict && hex !== 0xffffff) {
    out.getHSL(_roofHsl);
    if (_roofHsl.l < 0.58) {
      out.setHSL(_roofHsl.h, Math.min(0.28, _roofHsl.s), 0.58 + (_roofHsl.l / 0.58) * 0.10);
    } else if (_roofHsl.s > 0.28) {
      out.setHSL(_roofHsl.h, 0.28, _roofHsl.l);
    }
    out.lerp(_sunClay, 0.48);
    const kiln = frontage(x, z);
    out.lerp(_kilnTiles[Math.floor(kiln * 3)]!, 0.30 + 0.38 * frontage(z, x));
  }
  const h1 = (Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;
  const h2 = (Math.sin(x * 39.3468 + z * 11.135) * 24634.6345) % 1;
  const u1 = (h1 < 0 ? h1 + 1 : h1) - 0.5;
  const u2 = (h2 < 0 ? h2 + 1 : h2) - 0.5;
  if (hex !== 0xffffff) {
    // Deterministic per-lot sun-bleach variation (±0.03 H, ±0.08 S, ±0.09 L)
    out.offsetHSL(u1 * 0.06, u2 * 0.16, u1 * 0.14 + u2 * 0.04);
  } else {
    out.offsetHSL(0, 0, u1 * 0.06);
  }
}
const _pickRaycaster = new Raycaster();

import { parcelBand, type BuildingQuality } from "./graphics";

export type LodTierName = "street_full" | "district_clean" | "wide_landmarks" | "macro_regional";

export interface ArchitectureLodStats {
  lodTier: LodTierName;
  visibleMeshCount: number;
  culledDetailPools: number;
}

type LodCategory = "macro_landmark" | "landmark" | "building" | "park" | "medium_decor" | "micro" | "world";

interface AssetEntry {
  plot?: Plot;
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
  /** Original un-nudged parcel `(x, z)` so Stage A parcel-pinning stays 100% locked even after road-clearance nudging! */
  lotParcelX?: number;
  lotParcelZ?: number;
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

export type SilhouetteKind =
  | "building_body"
  | "building_roof"
  | "tree_cypress"
  | "tree_broadleaf"
  | "field_park"
  | "prop";

/**
 * Resolution-Not-Presence Clean Watertight Boxy Architectural Silhouette LOD (`alt >= 92u` & far Street buckets):
 *   - Replaces Swiss-cheese triangle deletion with solid, crisp, watertight low-poly architectural prisms,
 *     pitched hip roofs, tapered cypress spires, and faceted broadleaf canopies (10–24 triangles per asset:
 *     95–98% GPU triangle reduction with ZERO holes, ZERO broken silhouettes, and 100% preserved city massing!).
 */
export function computeSilhouetteEaveY(roofMinY: number, roofMaxY: number): number {
  const span = Math.max(0.2, roofMaxY - roofMinY);
  // Crisp Mediterranean hip-roof pitch (clamped to 0.65..1.55u unless roof span itself is shallower)
  const pitch = Math.min(span, Math.max(0.65, Math.min(1.55, span * 0.44)));
  return Math.max(roofMinY, roofMaxY - pitch);
}

export function buildBoxySilhouetteGeometry(
  src: BufferGeometry,
  kind: SilhouetteKind,
  roofBounds?: { minY: number; maxY: number },
): BufferGeometry | null {
  const posAttr = src.getAttribute("position");
  const colAttr = src.getAttribute("color");
  if (!posAttr || posAttr.count < 12) return null;

  src.computeBoundingBox();
  const bb = src.boundingBox;
  if (!bb) return null;
  const minX = bb.min.x, maxX = bb.max.x;
  const minY = bb.min.y, maxY = bb.max.y;
  const minZ = bb.min.z, maxZ = bb.max.z;
  const w = maxX - minX;
  const h = maxY - minY;
  const d = maxZ - minZ;
  if (w < 0.05 || h < 0.04 || d < 0.05) return null;

  // Sample clean dominant facade & roof slope colors WITHOUT letting dark windows, shadows, or undersides muddy the palette!
  const midY = minY + h * 0.62;
  let lr = 0, lg = 0, lb = 0, lw = 0;
  let ur = 0, ug = 0, ub = 0, uw = 0;
  let wallR = 0, wallG = 0, wallB = 0, wallW = 0;
  let roofSlopeR = 0, roofSlopeG = 0, roofSlopeB = 0, roofSlopeW = 0;
  const triCount = Math.floor(posAttr.count / 3);
  if (colAttr) {
    for (let t = 0; t < triCount; t++) {
      const i0 = t * 3, i1 = i0 + 1, i2 = i0 + 2;
      const ax = posAttr.getX(i0), ay = posAttr.getY(i0), az = posAttr.getZ(i0);
      const abx = posAttr.getX(i1) - ax, aby = posAttr.getY(i1) - ay, abz = posAttr.getZ(i1) - az;
      const acx = posAttr.getX(i2) - ax, acy = posAttr.getY(i2) - ay, acz = posAttr.getZ(i2) - az;
      const cx = aby * acz - abz * acy;
      const cy = abz * acx - abx * acz;
      const cz = abx * acy - aby * acx;
      const crossLen = Math.hypot(cx, cy, cz);
      const area = Math.max(1e-4, 0.5 * crossLen);
      const ny = crossLen > 1e-6 ? cy / crossLen : 0;
      const r = (colAttr.getX(i0) + colAttr.getX(i1) + colAttr.getX(i2)) / 3;
      const g = (colAttr.getY(i0) + colAttr.getY(i1) + colAttr.getY(i2)) / 3;
      const b = (colAttr.getZ(i0) + colAttr.getZ(i1) + colAttr.getZ(i2)) / 3;
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      const cyAvg = (ay + posAttr.getY(i1) + posAttr.getY(i2)) / 3;
      if (cyAvg < midY) {
        lr += r * area; lg += g * area; lb += b * area; lw += area;
      } else {
        ur += r * area; ug += g * area; ub += b * area; uw += area;
      }
      // Bright exterior plaster/stone vertical facades (excludes dark recessed windows & undersides!)
      if (Math.abs(ny) < 0.45 && luma > 0.28) {
        wallR += r * area; wallG += g * area; wallB += b * area; wallW += area;
      }
      // Upward-facing roof slopes (excludes dark eaves, soffits & underside caps!)
      if (ny > 0.25 && luma > 0.22) {
        roofSlopeR += r * area; roofSlopeG += g * area; roofSlopeB += b * area; roofSlopeW += area;
      }
    }
  }
  const lowR = lw > 0 ? lr / lw : (uw > 0 ? ur / uw : 0.84);
  const lowG = lw > 0 ? lg / lw : (uw > 0 ? ug / uw : 0.78);
  const lowB = lw > 0 ? lb / lw : (uw > 0 ? ub / uw : 0.68);
  const upR = uw > 0 ? ur / uw : lowR;
  const upG = uw > 0 ? ug / uw : lowG;
  const upB = uw > 0 ? ub / uw : lowB;

  // Clean sunlit plaster color for architectural walls (bright warm limestone, never dark window-averaged mud!)
  const facadeR = wallW > 0 ? Math.min(0.95, Math.max(0.45, (wallR / wallW) * 1.12)) : Math.min(0.92, Math.max(0.55, lowR * 1.15));
  const facadeG = wallW > 0 ? Math.min(0.92, Math.max(0.42, (wallG / wallW) * 1.12)) : Math.min(0.88, Math.max(0.50, lowG * 1.15));
  const facadeB = wallW > 0 ? Math.min(0.86, Math.max(0.36, (wallB / wallW) * 1.10)) : Math.min(0.80, Math.max(0.42, lowB * 1.12));

  // Crisp roof slope vertex color (preserve high luminance ~0.95 on tintable white roofs so `instanceColor` stays vibrant!)
  let roofR = roofSlopeW > 0 ? roofSlopeR / roofSlopeW : upR;
  let roofG = roofSlopeW > 0 ? roofSlopeG / roofSlopeW : upG;
  let roofB = roofSlopeW > 0 ? roofSlopeB / roofSlopeW : upB;
  const roofLuma = 0.299 * roofR + 0.587 * roofG + 0.114 * roofB;
  if (kind === "building_roof" && roofLuma > 0.48) {
    const lift = Math.min(1.38, 0.94 / Math.max(0.48, roofLuma));
    roofR = Math.min(1.0, roofR * lift);
    roofG = Math.min(1.0, roofG * lift);
    roofB = Math.min(1.0, roofB * lift);
  }

  const outPos: number[] = [];
  const outNorm: number[] = [];
  const outUv: number[] = [];
  const outCol: number[] = [];

  const pushTri = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    r: number, g: number, b: number,
  ) => {
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    outPos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    outNorm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    outUv.push(0.25, 0.25, 0.75, 0.25, 0.5, 0.75);
    outCol.push(r, g, b, r, g, b, r, g, b);
  };

  const pushQuad = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
    r: number, g: number, b: number,
  ) => {
    pushTri(ax, ay, az, bx, by, bz, cx, cy, cz, r, g, b);
    pushTri(ax, ay, az, cx, cy, cz, dx, dy, dz, r, g, b);
  };

  const pushSolidBox = (
    x0: number, x1: number, y0: number, y1: number, z0: number, z1: number,
    r: number, g: number, b: number,
    topR = Math.min(1, r * 1.04), topG = Math.min(1, g * 1.04), topB = Math.min(1, b * 1.04),
  ) => {
    // 5 visible faces (top + 4 sides; ground underside omitted)
    pushQuad(x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0, topR, topG, topB); // +Y top
    pushQuad(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, r, g, b);          // +Z
    pushQuad(x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0, r * 0.94, g * 0.94, b * 0.94); // -Z
    pushQuad(x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1, r * 0.97, g * 0.97, b * 0.97); // +X
    pushQuad(x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0, r * 0.91, g * 0.91, b * 0.91); // -X
  };

  const pushHipRoof = (
    x0: number, x1: number, y0: number, y1: number, z0: number, z1: number,
    r: number, g: number, b: number,
    ridgeAxis?: "x" | "z",
  ) => {
    const rcx = (x0 + x1) * 0.5;
    const rcz = (z0 + z1) * 0.5;
    const rx = (x1 - x0) * 0.28;
    const rz = (z1 - z0) * 0.28;
    const alongX = ridgeAxis ? ridgeAxis === "x" : x1 - x0 >= z1 - z0;
    // Flat-topped hipped Mediterranean roof ridge matching true silhouette profile without spikiness
    if (alongX) {
      const p0x = rcx - rx, p1x = rcx + rx;
      pushQuad(x0, y0, z1, x1, y0, z1, p1x, y1, rcz, p0x, y1, rcz, r, g, b);
      pushQuad(x1, y0, z0, x0, y0, z0, p0x, y1, rcz, p1x, y1, rcz, r * 0.94, g * 0.94, b * 0.94);
      pushTri(x1, y0, z1, x1, y0, z0, p1x, y1, rcz, r * 0.97, g * 0.97, b * 0.97);
      pushTri(x0, y0, z0, x0, y0, z1, p0x, y1, rcz, r * 0.91, g * 0.91, b * 0.91);
    } else {
      const p0z = rcz - rz, p1z = rcz + rz;
      pushQuad(x1, y0, z1, x1, y0, z0, rcx, y1, p0z, rcx, y1, p1z, r, g, b);
      pushQuad(x0, y0, z0, x0, y0, z1, rcx, y1, p1z, rcx, y1, p0z, r * 0.94, g * 0.94, b * 0.94);
      pushTri(x0, y0, z1, x1, y0, z1, rcx, y1, p1z, r * 0.97, g * 0.97, b * 0.97);
      pushTri(x1, y0, z0, x0, y0, z0, rcx, y1, p0z, r * 0.91, g * 0.91, b * 0.91);
    }
  };

  // Watertight outward-facing horizontal wall band helper (zero coplanar Z-fighting at any altitude)
  const pushWallBand = (
    face: "+z" | "-z" | "+x" | "-x",
    a0: number, a1: number, yb: number, yt: number, plane: number,
    r: number, g: number, b: number,
  ) => {
    if (face === "+z") {
      pushQuad(a0, yb, plane, a1, yb, plane, a1, yt, plane, a0, yt, plane, r, g, b);
    } else if (face === "-z") {
      pushQuad(a1, yb, plane, a0, yb, plane, a0, yt, plane, a1, yt, plane, r * 0.94, g * 0.94, b * 0.94);
    } else if (face === "+x") {
      pushQuad(plane, yb, a1, plane, yb, a0, plane, yt, a0, plane, yt, a1, r * 0.97, g * 0.97, b * 0.97);
    } else {
      pushQuad(plane, yb, a0, plane, yb, a1, plane, yt, a1, plane, yt, a0, r * 0.91, g * 0.91, b * 0.91);
    }
  };

  // Articulated watertight Mediterranean townhouse wing: sunlit plaster piers framing recessed dark
  // ground-arcade shopfronts & upper shuttered window courses on exterior street faces, plus clean
  // AO-shaded inner courtyard faces (zero Z-fighting, strictly watertight closed hull).
  const pushArticulatedWing = (
    x0: number, x1: number, y0: number, y1: number, z0: number, z1: number,
    r: number, g: number, b: number,
    extFaces: readonly ("+z" | "-z" | "+x" | "-x")[],
    twinBays: boolean,
    twoWindowCourses: boolean,
  ) => {
    const wh = Math.max(0.4, y1 - y0);
    // Top roof-seat cap
    pushQuad(x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0, Math.min(1, r * 1.04), Math.min(1, g * 1.04), Math.min(1, b * 1.04));

    const allFaces: readonly ("+z" | "-z" | "+x" | "-x")[] = ["+z", "-z", "+x", "-x"];
    for (const face of allFaces) {
      const a0 = face === "+z" || face === "-z" ? x0 : z0;
      const a1 = face === "+z" || face === "-z" ? x1 : z1;
      const plane = face === "+z" ? z1 : face === "-z" ? z0 : face === "+x" ? x1 : x0;
      if (!extFaces.includes(face)) {
        // Inner courtyard / party-wall face: single clean AO-shaded plaster quad
        pushWallBand(face, a0, a1, y0, y1, plane, r * 0.86, g * 0.85, b * 0.83);
        continue;
      }
      // UV 96+ stores a whole number of bays and courses per exterior.
      // Resolve arcades in the material without hundreds of subpixel piers.
      pushWallBand(face, a0, a1, y0, y1, plane, r, g, b);
      const end = 96 + Math.max(twinBays ? 2 : 1, Math.round((a1 - a0) / 1.95));
      const floors = Math.max(twoWindowCourses ? 3 : 2, Math.min(7, Math.round(wh / 2.6)));
      outUv.splice(outUv.length-12, 12, 96,0, end,0, end,floors, 96,0, end,floors, 96,floors);
    }
  };

  // Shared organic staggered height ratios & alternating ridge axes between `building_body` and `building_roof`
  const QUARTER_HEIGHT_SCALES = [1.0, 0.86, 0.93, 0.78] as const;
  const ROW_HEIGHT_SCALES = [1.0, 0.89] as const;

  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;

  if (kind === "building_roof") {
    // Sit roof eaves cleanly at `eaveY` with proud Mediterranean eaves (NEVER 4m-tall tents!)
    const eaveY = computeSilhouetteEaveY(minY, maxY);
    const rPeak = Math.max(maxY, eaveY + 0.55);
    const rise = Math.max(0.58, rPeak - eaveY);
    const overX = Math.min(0.22, w * 0.026);
    const overZ = Math.min(0.22, d * 0.026);
    if (w > 6.2 && d > 6.2) {
      // C4-AW-1: Multi-house courtyard quarter (urbanQuarterBlock / imperialQuarterBlock):
      // 4 staggered Mediterranean roofs with alternating X/Z ridges, proud eaves & subtle tile shade variety (24 tris!)
      const gapX = w * 0.032;
      const gapZ = d * 0.032;
      const quarterRoofs: readonly [number, number, number, number, "x" | "z", number][] = [
        [minX - overX, cx - gapX, minZ - overZ, cz - gapZ, "x", 1.00], // NW (tallest)
        [cx + gapX, maxX + overX, minZ - overZ, cz - gapZ, "z", 0.95], // NE
        [minX - overX, cx - gapX, cz + gapZ, maxZ + overZ, "z", 1.03], // SW
        [cx + gapX, maxX + overX, cz + gapZ, maxZ + overZ, "x", 0.97], // SE
      ];
      for (let i = 0; i < 4; i++) {
        const [rx0, rx1, rz0, rz1, axis, shade] = quarterRoofs[i]!;
        const s = QUARTER_HEIGHT_SCALES[i]!;
        const wy0 = Math.max(0.73, eaveY * s);
        const wy1 = Math.min(rPeak, wy0 + rise * (0.88 + 0.12 * s));
        pushHipRoof(
          rx0, rx1, wy0, wy1, rz0, rz1,
          Math.min(1, roofR * shade),
          Math.min(1, roofG * shade),
          Math.min(1, roofB * shade),
          axis,
        );
      }
    } else if (w > 5.8 && w > d * 1.45) {
      // Elongated row-house block along X: 2 staggered side-by-side hipped roofs (12 tris!)
      const gapX = w * 0.018;
      const wy0A = Math.max(0.73, eaveY * ROW_HEIGHT_SCALES[0]);
      const wy0B = Math.max(0.73, eaveY * ROW_HEIGHT_SCALES[1]);
      pushHipRoof(minX - overX, cx - gapX, wy0A, Math.min(rPeak, wy0A + rise), minZ - overZ, maxZ + overZ, roofR, roofG, roofB, "x");
      pushHipRoof(cx + gapX, maxX + overX, wy0B, Math.min(rPeak, wy0B + rise * 0.93), minZ - overZ, maxZ + overZ, roofR * 0.96, roofG * 0.96, roofB * 0.96, "x");
    } else if (d > 5.8 && d > w * 1.45) {
      // Elongated row-house block along Z: 2 staggered side-by-side hipped roofs (12 tris!)
      const gapZ = d * 0.018;
      const wy0A = Math.max(0.73, eaveY * ROW_HEIGHT_SCALES[0]);
      const wy0B = Math.max(0.73, eaveY * ROW_HEIGHT_SCALES[1]);
      pushHipRoof(minX - overX, maxX + overX, wy0A, Math.min(rPeak, wy0A + rise), minZ - overZ, cz - gapZ, roofR, roofG, roofB, "z");
      pushHipRoof(minX - overX, maxX + overX, wy0B, Math.min(rPeak, wy0B + rise * 0.93), cz + gapZ, maxZ + overZ, roofR * 0.96, roofG * 0.96, roofB * 0.96, "z");
    } else if (h < 0.25) {
      pushSolidBox(minX - overX, maxX + overX, eaveY, Math.max(maxY, eaveY + 0.26), minZ - overZ, maxZ + overZ, roofR, roofG, roofB);
    } else {
      pushHipRoof(minX - overX, maxX + overX, eaveY, rPeak, minZ - overZ, maxZ + overZ, roofR, roofG, roofB);
    }
  } else if (kind === "tree_cypress") {
    // Crisp 4-sided tapered cypress obelisk spire + slender trunk
    const tw = Math.min(w, d) * 0.14;
    const trunkTop = minY + h * 0.18;
    pushSolidBox(cx - tw, cx + tw, Math.max(0, minY), trunkTop, cz - tw, cz + tw, 0.36, 0.25, 0.16);
    const hw = w * 0.36;
    const hd = d * 0.36;
    const mid = minY + h * 0.52;
    pushQuad(cx - hw, trunkTop, cz + hd, cx + hw, trunkTop, cz + hd, cx + hw * 0.85, mid, cz + hd * 0.85, cx - hw * 0.85, mid, cz + hd * 0.85, upR, upG, upB);
    pushQuad(cx + hw, trunkTop, cz - hd, cx - hw, trunkTop, cz - hd, cx - hw * 0.85, mid, cz - hd * 0.85, cx + hw * 0.85, mid, cz - hd * 0.85, upR * 0.92, upG * 0.92, upB * 0.92);
    pushQuad(cx + hw, trunkTop, cz + hd, cx + hw, trunkTop, cz - hd, cx + hw * 0.85, mid, cz - hd * 0.85, cx + hw * 0.85, mid, cz + hd * 0.85, upR * 0.96, upG * 0.96, upB * 0.96);
    pushQuad(cx - hw, trunkTop, cz - hd, cx - hw, trunkTop, cz + hd, cx - hw * 0.85, mid, cz + hd * 0.85, cx - hw * 0.85, mid, cz - hd * 0.85, upR * 0.88, upG * 0.88, upB * 0.88);
    pushHipRoof(cx - hw * 0.85, cx + hw * 0.85, mid, maxY, cz - hd * 0.85, cz + hd * 0.85, upR * 1.04, upG * 1.04, upB * 1.04);
  } else if (kind === "tree_broadleaf") {
    // Lean 24-tri domed broadleaf silhouette (10-tri trunk + 8-tri lower crown + 6-tri hipped sunlit dome cap!)
    const tw = Math.min(w, d) * 0.12;
    const crownBot = minY + h * 0.34;
    const crownMid = minY + h * 0.72;
    const cw = w * 0.42;
    const cd = d * 0.42;
    pushSolidBox(cx - tw, cx + tw, Math.max(0, minY), crownBot + 0.1, cz - tw, cz + tw, 0.38, 0.27, 0.18);
    pushQuad(cx - cw, crownBot, cz + cd, cx + cw, crownBot, cz + cd, cx + cw, crownMid, cz + cd, cx - cw, crownMid, cz + cd, upR, upG, upB);
    pushQuad(cx + cw, crownBot, cz - cd, cx - cw, crownBot, cz - cd, cx - cw, crownMid, cz - cd, cx + cw, crownMid, cz - cd, upR * 0.92, upG * 0.92, upB * 0.92);
    pushQuad(cx + cw, crownBot, cz + cd, cx + cw, crownBot, cz - cd, cx + cw, crownMid, cz - cd, cx + cw, crownMid, cz + cd, upR * 0.96, upG * 0.96, upB * 0.96);
    pushQuad(cx - cw, crownBot, cz - cd, cx - cw, crownBot, cz + cd, cx - cw, crownMid, cz + cd, cx - cw, crownMid, cz - cd, upR * 0.88, upG * 0.88, upB * 0.88);
    pushHipRoof(cx - cw, cx + cw, crownMid, maxY, cz - cd, cz + cd, upR * 1.05, upG * 1.05, upB * 1.05);
  } else if (kind === "field_park") {
    const baseTop = Math.min(maxY, Math.max(0.22, minY + 0.28));
    pushSolidBox(minX + w * 0.02, maxX - w * 0.02, Math.max(0, minY), baseTop, minZ + d * 0.02, maxZ - d * 0.02, lowR, lowG, lowB);
    if (h > 1.25) {
      const bw = Math.min(w * 0.34, 2.2);
      const bd = Math.min(d * 0.34, 2.2);
      pushSolidBox(cx - bw * 0.5, cx + bw * 0.5, baseTop, minY + h * 0.72, cz - bd * 0.5, cz + bd * 0.5, facadeR, facadeG, facadeB);
      pushHipRoof(cx - bw * 0.54, cx + bw * 0.54, minY + h * 0.72, maxY, cz - bd * 0.54, cz + bd * 0.54, Math.min(1, upR * 1.05), upG * 0.95, upB * 0.90);
    }
  } else if (kind === "building_body") {
    const insetX = w * 0.04;
    const insetZ = d * 0.04;
    const yBase = Math.max(0, minY);
    // CRITICAL: Match exact shared `eaveY` so walls meet roof eaves cleanly and NEVER swallow the colored `building_roof`!
    const refEaveY =
      roofBounds && Number.isFinite(roofBounds.minY) && Number.isFinite(roofBounds.maxY)
        ? computeSilhouetteEaveY(roofBounds.minY, roofBounds.maxY)
        : maxY;
    const yTop =
      roofBounds && Number.isFinite(roofBounds.minY) && Number.isFinite(roofBounds.maxY)
        ? Math.min(maxY, Math.max(yBase + 0.85, refEaveY + 0.03))
        : maxY;
    const bodyH = yTop - yBase;
    if (w > 6.2 && d > 6.2) {
      // C4-AW-1: Multi-house courtyard quarter — dressed stone plinth + emerald courtyard center +
      // 4 staggered Mediterranean townhouse wings with sunlit warm plaster variety & recessed story/arcade bays!
      const plinthTop = Math.min(yTop, yBase + 0.28);
      pushSolidBox(minX + w * 0.02, maxX - w * 0.02, yBase, plinthTop, minZ + d * 0.02, maxZ - d * 0.02, facadeR * 0.72, facadeG * 0.69, facadeB * 0.64);
      const gapX = w * 0.06;
      const gapZ = d * 0.06;
      // Subtle courtyard foliage patch nestled in the center alley intersection (2 tris, >= 0.05u above plinth)
      pushQuad(
        cx - gapX * 0.92, plinthTop + 0.05, cz + gapZ * 0.92,
        cx + gapX * 0.92, plinthTop + 0.05, cz + gapZ * 0.92,
        cx + gapX * 0.92, plinthTop + 0.05, cz - gapZ * 0.92,
        cx - gapX * 0.92, plinthTop + 0.05, cz - gapZ * 0.92,
        0.34, 0.48, 0.27,
      );

      // Adaptive triangle guard guarantees >= 75% reduction (<= 25% of src tris) on every registry asset
      const useTwinBays = triCount >= 960;
      const allowTwoStories = triCount >= 1400;
      const quarterSpecs: readonly [number, number, number, number, readonly ("+z" | "-z" | "+x" | "-x")[], readonly [number, number, number]][] = [
        [minX + insetX, cx - gapX, minZ + insetZ, cz - gapZ, ["-x", "-z"], [1.02, 1.01, 0.99]], // NW: sunlit cream travertine
        [cx + gapX, maxX - insetX, minZ + insetZ, cz - gapZ, ["+x", "-z"], [0.99, 0.94, 0.85]], // NE: warm honey sandstone
        [minX + insetX, cx - gapX, cz + gapZ, maxZ - insetZ, ["-x", "+z"], [1.03, 0.92, 0.84]], // SW: Venetian terracotta-blush
        [cx + gapX, maxX - insetX, cz + gapZ, maxZ - insetZ, ["+x", "+z"], [0.96, 0.95, 0.90]], // SE: pale ochre limestone
      ];
      for (let i = 0; i < 4; i++) {
        const [wx0, wx1, wz0, wz1, ext, [tr, tg, tb]] = quarterSpecs[i]!;
        const s = QUARTER_HEIGHT_SCALES[i]!;
        const wingEaveY = Math.min(yTop, Math.max(plinthTop + 0.45, refEaveY * s));
        const wingTop = Math.min(yTop, wingEaveY + 0.03);
        const wingH = wingTop - plinthTop;
        pushArticulatedWing(
          wx0, wx1, plinthTop, wingTop, wz0, wz1,
          Math.min(1, facadeR * tr),
          Math.min(1, facadeG * tg),
          Math.min(1, facadeB * tb),
          ext,
          useTwinBays,
          allowTwoStories && wingH >= 3.45,
        );
      }
    } else if (w > 5.8 && w > d * 1.45 && triCount >= 640) {
      // Elongated row-house block along X: 2 staggered articulated townhouses with street arcades & windows
      const plinthTop = Math.min(yTop, yBase + 0.24);
      pushSolidBox(minX + w * 0.015, maxX - w * 0.015, yBase, plinthTop, minZ + d * 0.02, maxZ - d * 0.02, facadeR * 0.86, facadeG * 0.84, facadeB * 0.79);
      const gapX = w * 0.015;
      const topA = Math.min(yTop, Math.max(plinthTop + 0.45, refEaveY * ROW_HEIGHT_SCALES[0]) + 0.03);
      const topB = Math.min(yTop, Math.max(plinthTop + 0.45, refEaveY * ROW_HEIGHT_SCALES[1]) + 0.03);
      const tallRow = triCount >= 1200 && topA - plinthTop >= 3.45;
      pushArticulatedWing(minX + insetX, cx - gapX, plinthTop, topA, minZ + insetZ, maxZ - insetZ, Math.min(1, facadeR * 1.01), facadeG, facadeB * 0.98, ["+z", "-z"], true, tallRow);
      pushArticulatedWing(cx + gapX, maxX - insetX, plinthTop, topB, minZ + insetZ, maxZ - insetZ, facadeR * 0.98, facadeG * 0.93, facadeB * 0.85, ["+z", "-z"], true, tallRow && topB - plinthTop >= 3.45);
    } else if (d > 5.8 && d > w * 1.45 && triCount >= 640) {
      // Elongated row-house block along Z: 2 staggered articulated townhouses with street arcades & windows
      const plinthTop = Math.min(yTop, yBase + 0.24);
      pushSolidBox(minX + w * 0.02, maxX - w * 0.02, yBase, plinthTop, minZ + d * 0.015, maxZ - d * 0.015, facadeR * 0.86, facadeG * 0.84, facadeB * 0.79);
      const gapZ = d * 0.015;
      const topA = Math.min(yTop, Math.max(plinthTop + 0.45, refEaveY * ROW_HEIGHT_SCALES[0]) + 0.03);
      const topB = Math.min(yTop, Math.max(plinthTop + 0.45, refEaveY * ROW_HEIGHT_SCALES[1]) + 0.03);
      const tallRow = triCount >= 1200 && topA - plinthTop >= 3.45;
      pushArticulatedWing(minX + insetX, maxX - insetX, plinthTop, topA, minZ + insetZ, cz - gapZ, Math.min(1, facadeR * 1.01), facadeG, facadeB * 0.98, ["+x", "-x"], true, tallRow);
      pushArticulatedWing(minX + insetX, maxX - insetX, plinthTop, topB, cz + gapZ, maxZ - insetZ, facadeR * 0.98, facadeG * 0.93, facadeB * 0.85, ["+x", "-x"], true, tallRow && topB - plinthTop >= 3.45);
    } else if (w > 3.2 && d > 3.2 && triCount >= 400) {
      // C5-AW-1: Mid-size single-lot buildings (houseL1..L3, mega*, workshops): dressed limestone plinth +
      // articulated Mediterranean facade on all 4 street-visible walls (eliminates last blank overview boxes!)
      const plinthTop = Math.min(yTop, yBase + 0.24);
      pushSolidBox(minX + w * 0.02, maxX - w * 0.02, yBase, plinthTop, minZ + d * 0.02, maxZ - d * 0.02, facadeR * 0.85, facadeG * 0.83, facadeB * 0.78);
      const wingH = Math.max(0.45, yTop - plinthTop);
      const singleTwin = w >= 4.4 && d >= 4.4 && triCount >= 1200;
      const singleTwoStories = wingH >= 3.45 && triCount >= (singleTwin ? 1750 : 1200);
      pushArticulatedWing(
        minX + insetX, maxX - insetX, plinthTop, yTop, minZ + insetZ, maxZ - insetZ,
        facadeR, facadeG, facadeB,
        ["+z", "-z", "+x", "-x"],
        singleTwin,
        singleTwoStories,
      );
    } else if (bodyH > 3.2 && !roofBounds) {
      const splitY = yBase + bodyH * 0.68;
      pushSolidBox(minX + insetX, maxX - insetX, yBase, splitY, minZ + insetZ, maxZ - insetZ, facadeR, facadeG, facadeB);
      const upperInsetX = w * 0.12;
      const upperInsetZ = d * 0.12;
      pushSolidBox(minX + upperInsetX, maxX - upperInsetX, splitY, yTop, minZ + upperInsetZ, maxZ - upperInsetZ, facadeR * 0.96, facadeG * 0.96, facadeB * 0.95);
    } else {
      pushSolidBox(minX + insetX, maxX - insetX, yBase, yTop, minZ + insetZ, maxZ - insetZ, facadeR, facadeG, facadeB);
    }
  } else {
    pushSolidBox(minX + w * 0.05, maxX - w * 0.05, Math.max(0, minY), maxY, minZ + d * 0.05, maxZ - d * 0.05, facadeR, facadeG, facadeB);
  }

  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(new Float32Array(outPos), 3));
  geo.setAttribute("normal", new BufferAttribute(new Float32Array(outNorm), 3));
  geo.setAttribute("uv", new BufferAttribute(new Float32Array(outUv), 2));
  geo.setAttribute("color", new BufferAttribute(new Float32Array(outCol), 3));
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
    const pane=uv.getX(i0)>=64;
    const valley=minArea>=.12;
    if(valley && ny<-.985)continue;
    if (minArea > 0 && (!pane || valley)) {
      const ax = pos.getX(i0), az = pos.getZ(i0);
      const abx = pos.getX(i1) - ax, aby = by - ay, abz = pos.getZ(i1) - az;
      const acx = pos.getX(i2) - ax, acy = cy - ay, acz = pos.getZ(i2) - az;
      const cx = aby * acz - abz * acy;
      const cy2 = abz * acx - abx * acz;
      const cz = abx * acy - aby * acx;
      // Window returns are thin strips. Preserve the actual front pane
      // and its UVs at every distance, even on the smallest buildings.
      if (0.5 * Math.hypot(cx, cy2, cz) < (pane ? .036 : minArea)) continue;
    }
    keepIdx.push(i0);
  }
  if (keepIdx.length >= triCount * 0.96 || keepIdx.length < 24) return null;

  const outVerts = keepIdx.length * 3;
  const pArr = new Float32Array(outVerts * 3);
  const nArr = new Float32Array(outVerts * 3);
  const uArr = new Float32Array(outVerts * 2);
  const cArr = new Float32Array(outVerts * 3);
  const texLayerAttr = src.getAttribute("aTexLayer");
  const tArr = texLayerAttr ? new Float32Array(outVerts) : null;
  const srcP = pos.array as Float32Array;
  const srcN = norm.array as Float32Array;
  const srcU = uv.array as Float32Array;
  const srcC = col.array as Float32Array;
  const srcT = texLayerAttr ? (texLayerAttr.array as Float32Array) : null;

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
      if (tArr && srcT) tArr[d0 + v] = srcT[s0 + v]!;
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(pArr, 3));
  geo.setAttribute("normal", new BufferAttribute(nArr, 3));
  geo.setAttribute("uv", new BufferAttribute(uArr, 2));
  geo.setAttribute("color", new BufferAttribute(cArr, 3));
  if (tArr) geo.setAttribute("aTexLayer", new BufferAttribute(tArr, 1));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

// Run once on private render geometries, after the triangle-based asset
// analysis. Adjacent faces reuse vertices only when every attribute agrees.
// In particular, keep the UV seams and flat normals of the roof ridges.
export function indexDrawSurface(geo: BufferGeometry | null) {
  if (!geo || geo.index) return;
  const attrs = Object.entries(geo.attributes);
  const count = geo.getAttribute("position").count;
  if (attrs.some(([, a]) => !(a instanceof BufferAttribute) ||
      !(a.array instanceof Float32Array) || a.count !== count)) return;
  const indices = count < 65535 ? new Uint16Array(count) : new Uint32Array(count);
  const representatives = new Uint32Array(count);
  let size = 0;
  outer: for (let i = 0; i < count; i++) {
    // A shared corner of two triangles is at most five vertices away.
    candidate: for (let j = i - 1; j >= 0 && j >= i - 5; j--) {
      for (let k = 0; k < attrs.length; k++) {
        const { itemSize: n, array } = attrs[k]![1];
        for (let c = 0; c < n; c++) {
          if (array[i * n + c] !== array[j * n + c]) continue candidate;
        }
      }
      indices[i] = indices[j]!;
      continue outer;
    }
    representatives[size] = i;
    indices[i] = size++;
  }
  if (size >= count * 0.94) return;
  for (const [name, a] of attrs) {
    const n = a.itemSize;
    const packed = new Float32Array(size * n);
    for (let i = 0; i < size; i++) {
      const off = representatives[i]! * n;
      for (let j = 0; j < n; j++) packed[i * n + j] = a.array[off + j]!;
    }
    geo.setAttribute(name, new BufferAttribute(packed, n, a.normalized));
  }
  geo.setIndex(new BufferAttribute(indices, 1));
}

// The immutable pool slots are the source of truth for scrubbing, animation
// and lens colours. Build tight view lists without permuting those slots.
interface ViewList {
  mesh: InstancedMesh;
  isRoof: boolean;
  slots: number[];
  source: InstancedMesh[];
  matrixVersion: number[];
  colorVersion: number[];
  firstDirty: number;
  lastDirty: number;
}
const viewSphere = new Sphere();
const viewProjection = new Matrix4();
const viewFrustum = new Frustum();

class TransformPage {
  private readonly data:Float32Array;
  count=0;
  constructor(private readonly target:InstancedMesh){
    this.data=new Float32Array(target.instanceMatrix.array.length);
  }
  setMatrixAt(index:number,matrix:Matrix4){
    matrix.toArray(this.data,index*16);
  }
  publish(){
    this.target.count=this.count;
    this.target.visible=this.count>0;
    this.target.instanceMatrix.array.set(this.data.subarray(0,this.count*16));
    this.target.instanceMatrix.needsUpdate=true;
  }
}

class LotBatch {
  readonly entries:AssetEntry[]=[];
  constructor(readonly source:AssetPool){}
  get key(){return this.source.key}
  get bundle(){return this.source.bundle}
  get meshHalfX(){return this.source.meshHalfX}
  get meshHalfZ(){return this.source.meshHalfZ}
  get capacity(){return this.source.capacity}
  get clickable(){return this.source.clickable}
  get lodCategory(){return this.source.lodCategory}
  push(entry: AssetEntry) {
    if (this.entries.length >= this.capacity) return;
    if (entry.selectable) {
      if (entry.selectable.footprintShape === undefined) {
        entry.selectable.footprintShape =
          this.key === "decorFountainPlaza" || this.key === "decorGazebo" || this.key === "agentMeeple"
            ? "circle"
            : "rect";
      }
      if (entry.selectable.footprintHalfW === undefined) {
        entry.selectable.footprintHalfW = Math.max(0.65, this.meshHalfX * entry.sx);
      }
      if (entry.selectable.footprintHalfD === undefined) {
        entry.selectable.footprintHalfD = Math.max(0.65, this.meshHalfZ * entry.sz);
      }
      if (entry.selectable.footprintYaw === undefined) {
        entry.selectable.footprintYaw = entry.ry;
      }
    }
    this.entries.push(entry);
  }
}

function ensureWhiteInstanceColor(mesh: InstancedMesh, capacity?: number): void {
  if (mesh.instanceColor) return;
  const count = Math.max(1, capacity ?? mesh.instanceMatrix.count);
  const colors = new Float32Array(count * 3);
  colors.fill(1);
  mesh.instanceColor = new InstancedBufferAttribute(colors, 3);
  mesh.instanceColor.setUsage(DynamicDrawUsage);
}

class AssetPool {
  private readonly elevations = new Map<ResidenceStyle,AssetBundle>();
  private readonly residential: boolean;

  // Only materialize the extra elevations when one actually enters street
  // range. Reuse the pool's transforms, instance colors and moving parts.
  private registerGeoAttrsAndPbr(geo: BufferGeometry | null | undefined) {
    if (!geo) return;
    const posAttr = geo.getAttribute("position");
    if (posAttr) {
      const vCount = posAttr.count;
      if (!geo.getAttribute("uv")) geo.setAttribute("uv", new BufferAttribute(new Float32Array(vCount * 2), 2));
      if (!geo.getAttribute("color")) geo.setAttribute("color", new BufferAttribute(new Float32Array(vCount * 3).fill(1), 3));
      if (!geo.getAttribute("aTexLayer")) geo.setAttribute("aTexLayer", new BufferAttribute(new Float32Array(vCount), 1));
    }
    const attr = geo.getAttribute("aTexLayer");
    if (!attr) return;
    const arr = attr.array as ArrayLike<number>;
    for (let i = 0; i < arr.length; i++) {
      if ((arr[i] ?? 0) >= 1) {
        this.pbrGeos.add(geo);
        break;
      }
    }
  }
  private elevation(style: ResidenceStyle) {
    let bundle=this.elevations.get(style);
    if (!bundle) {
      const {width,depth,height}=this.bundle.bounds;
      bundle=buildResidence(this.bundle.id,width,depth,height,style);
      const ext = bundle as AssetBundle & { lod1?: { body: BufferGeometry; roof?: BufferGeometry } };
      indexDrawSurface(bundle.body);
      indexDrawSurface(bundle.roof ?? null);
      indexDrawSurface(ext.lod1?.body ?? null);
      indexDrawSurface(ext.lod1?.roof ?? null);
      this.registerGeoAttrsAndPbr(bundle.body);
      this.registerGeoAttrsAndPbr(bundle.roof ?? null);
      this.registerGeoAttrsAndPbr(ext.lod1?.body ?? null);
      this.registerGeoAttrsAndPbr(ext.lod1?.roof ?? null);
      this.elevations.set(style,bundle);
    }
    return bundle;
  }
  private readonly distantBody:BufferGeometry|null;
  private readonly distantRoof:BufferGeometry|null;
  private readonly bands:Uint8Array;
  private readonly styleFlags:Uint8Array;
  private overviewLatched=false;
  private midFarLatched=false;
  private readonly architectural:boolean;
  quality:BuildingQuality="adaptive";
  private readonly middleBody: BufferGeometry | null;
  private viewLists = new Map<BufferGeometry,ViewList>();
  private drawingLists = false;
  private readonly pbrGeos = new Set<BufferGeometry>();
  districtMasonry?: {wall:Material;roof:Material};
  private drawList(geometry: BufferGeometry, source: InstancedMesh, isRoof = false) {
    let list=this.viewLists.get(geometry);
    if (!list) {
      const mesh=new InstancedMesh(geometry,source.material,this.capacity);
      mesh.name="Parcels · "+this.key;
      // Sprint 6 R2 Program Diet: pre-allocate white instanceColor so viewLists never compile a
      // duplicate `USE_INSTANCING_COLOR=false` program before first color copy.
      ensureWhiteInstanceColor(mesh, this.capacity);
      // Give nearer masonry the first depth write, ahead of the land and
      // distant hulls. Leave transparent painter order alone.
      if (!(source.material as Material).transparent) {
        mesh.renderOrder = geometry===this.lodBodyGeo || geometry===this.lodRoofGeo ? -1
          : geometry===this.middleBody ? -2 : -3;
      }
      mesh.count=0; // Constructor capacity is not the first frame's visible count.
      mesh.frustumCulled=false;
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.castShadow=source.castShadow;
      mesh.customDepthMaterial=source.customDepthMaterial;
      mesh.receiveShadow=source.receiveShadow;
      source.parent!.add(mesh);
      list={mesh,isRoof,slots:[],source:[],matrixVersion:[],colorVersion:[],firstDirty:Infinity,lastDirty:-1};
      this.viewLists.set(geometry,list);
    }
    // Legacy districtMasonry ignores aTexLayer/uPbrAlbedoArray, turning PBR-authored distant LODs solid white!
    const useDistrictMat = Boolean(this.districtMasonry) && !this.pbrGeos.has(geometry);
    list.mesh.material=(geometry===this.lodBodyGeo || geometry===this.distantBody) && useDistrictMat ? this.districtMasonry!.wall
      : (geometry===this.lodRoofGeo || geometry===this.distantRoof) && useDistrictMat ? this.districtMasonry!.roof : source.material;
    return list;
  }

  prepareView(camera: Camera, frustum: Frustum | null, shadow: boolean, range: number, excluded?:Map<PoolBucket,Set<number>>) {
    for (const {mesh} of this.viewLists.values()) {
      mesh.visible=false;
      mesh.count=0;
    }
    const compact=!!frustum && (this.architectural || this.entries.length>=2) &&
      (!!this.lodBodyGeo || this.key.startsWith("tree") || this.key.startsWith("macroAqueduct") || this.lodCategory==="landmark" || this.lodCategory==="macro_landmark");
    if (compact!==this.drawingLists) {
      for (const b of this.buckets) {
        for (const m of [b.body,b.roof]) if (m) {
          if (compact) m.layers.disable(0);
          else m.layers.enable(0);
        }
      }
      this.drawingLists=compact;
    }
    if (!compact || !frustum || !this.visibleFlag || this.whiteoutHidden) return;
    const full=this.streetBodyGeo ?? this.bundle.body;
    const roof=this.streetRoofGeo ?? this.bundle.roof;
    const halfHeight=this.bundle.bounds.height/2;
    const radius=Math.hypot(this.meshHalfX,this.meshHalfZ,halfHeight)+1;
    const add=(list: ViewList,source: InstancedMesh,i: number,slot: number)=>{
      const dst=list.mesh, index=dst.count++;
      // A bucket is contiguous in each list. Its conservative sphere
      // already encloses every rotated lot, including the roof.
      const sphere=dst.boundingSphere??=new Sphere();
      if(index===0)sphere.copy(source.boundingSphere!);
      else if(list.source[index-1]!==source)sphere.union(source.boundingSphere!);
      const mv=source.instanceMatrix.version, cv=source.instanceColor?.version??-1;
      if(list.slots[index]===slot && list.source[index]===source &&
        list.matrixVersion[index]===mv && list.colorVersion[index]===cv)return;
      list.source[index]=source;
      list.slots[index]=slot;
      list.matrixVersion[index]=mv;
      list.colorVersion[index]=cv;
      // The buffer survives camera motion. A stationary block that stays
      // in its slot needs neither a CPU copy nor another GPU upload.
      const offset=index*16, values=dst.instanceMatrix.array;
      let dirty=false;
      for(let j=0;j<16;j++)if(values[offset+j]!==_mat4.elements[j]){
        dst.setMatrixAt(index,_mat4);
        dirty=true;
        break;
      }
      if(source.instanceColor) {
        const c=dst.instanceColor?.array, rgb=3*index;
        source.getColorAt(i,_col);
        if(!c || c[rgb]!==_col.r || c[rgb+1]!==_col.g || c[rgb+2]!==_col.b) {
          dst.setColorAt(index,_col);
          dirty=true;
        }
      }
      if(dirty) {
        list.firstDirty=Math.min(list.firstDirty,index);
        list.lastDirty=index;
      }
    };
    const isBuildingPool=this.lodCategory==="building";
    if (!shadow && isBuildingPool) {
      // ±10% altitude hysteresis on overview & far-band camera switches (#988)
      if (!this.overviewLatched && camera.position.y > 176) this.overviewLatched = true;
      else if (this.overviewLatched && camera.position.y < 154) this.overviewLatched = false;
      if (!this.midFarLatched && camera.position.y > 128) this.midFarLatched = true;
      else if (this.midFarLatched && camera.position.y < 110) this.midFarLatched = false;
    }
    const isOverview=this.overviewLatched && isBuildingPool;
    const farDist=this.midFarLatched ? 158 : 195;
    const farDistInSq=farDist*farDist;
    const farDistOutSq=(farDist*1.15)*(farDist*1.15);
    for (const b of this.buckets) {
      if (!b.body.visible || !b.body.count) continue;
      if(!shadow && !frustum.intersectsSphere(b.sphere))continue;
      const hide=excluded?.get(b);
      for (let i=0;i<b.body.count;i++) {
        if(hide?.has(i))continue;
        const slot=b.entryIndices[i]!;
        b.body.getMatrixAt(i,_mat4);
        viewSphere.center.set(0,halfHeight,0).applyMatrix4(_mat4);
        viewSphere.radius=radius*_mat4.getMaxScaleOnAxis();
        const inView=frustum.intersectsSphere(viewSphere);
        // Keep off-screen casters when updating the cached sun map, but NEVER swap on-screen visible buildings to proxy meshes on shadow-bake frames (#988)!
        if (!shadow && !inView) continue;
        const offscreenShadowProxy=shadow && !inView && isBuildingPool;
        const distance=camera.position.distanceToSquared(viewSphere.center);
        const prevBand=this.bands[slot]!;
        let band:number;
        if (offscreenShadowProxy) {
          band=prevBand;
        } else if (this.architectural && this.quality==="full") {
          band=0;
        } else if (this.architectural && this.quality==="light") {
          band=4;
        } else if (isOverview) {
          band=3;
        } else if (isBuildingPool) {
          // ±15% per-building distance hysteresis deadband eliminates boundary LOD flashing (#988)
          const d01 = prevBand===0 ? 27.6*27.6 : 24*24;
          const d12 = prevBand<=1 ? 64.4*64.4 : 56*56;
          const d23 = prevBand<=2 ? farDistOutSq : farDistInSq;
          band = distance<=d01 ? 0 : distance<=d12 ? 1 : distance<=d23 ? 2 : 3;
        } else {
          band = distance<=24*24 ? 0 : parcelBand(distance,range,viewSphere.radius,slot,prevBand);
        }
        if (!offscreenShadowProxy) this.bands[slot]=band;
        // These compounds have dozens of individual tiled eaves. At survey
        // scale their paired wing/roof hulls still resolve the alleys and bays.
        const surveyBlock=band===3 && isOverview && (this.surveyBlock || isBuildingPool);
        const proxy=offscreenShadowProxy || band===4 || (!this.architectural && band===3) || surveyBlock || (isBuildingPool && band>=3);
        // Keep all 3 residential variants (style 0/1/2) crisp in the street foreground with ±15% hysteresis (64m in / 73.6m out),
        // collapsing mid/far bands to style 0 (lod1) so street/district draws stay <= 265 dc (#873/#874/#988).
        let useStyle = this.styleFlags[slot] === 1;
        if (!offscreenShadowProxy && this.residential) {
          if (band > 2) useStyle = false;
          else if (!useStyle && distance <= 64*64) useStyle = true;
          else if (useStyle && distance > 73.6*73.6) useStyle = false;
          this.styleFlags[slot] = useStyle ? 1 : 0;
        }
        const style=this.residential && useStyle && band<=2 ? this.entries[slot]!.plot?.style : 0;
        const elevation=style ? this.elevation(style) : undefined;
        const elevExt = elevation as (AssetBundle & { lod1?: { body: BufferGeometry; roof?: BufferGeometry } }) | undefined;
        const elevBody = band >= 2 ? (elevExt?.lod1?.body ?? elevExt?.body) : elevExt?.body;
        const elevRoof = band >= 2 ? (elevExt?.lod1?.roof ?? elevExt?.roof) : elevExt?.roof;
        // Unify band 0 & band 1 onto `full` / `roof` (identical visible geometry w/ ground-underside stripped) -> saves ~35-45 street draw calls!
        const surface=!offscreenShadowProxy && elevBody ? elevBody : proxy ? this.lodBodyGeo ?? this.distantBody ?? this.middleBody ?? full
          : band<=1 ? full
          : band===3 ? this.distantBody ?? this.middleBody ?? full : this.middleBody ?? full;
        add(this.drawList(surface,b.body,false),b.body,i,slot);
        if (b.roof && roof && b.roof.count>0 && (this.bundle.roof?.getAttribute("position")?.count ?? 0)>0) {
          const tiles=(!offscreenShadowProxy && elevRoof) || (proxy ? this.lodRoofGeo ?? this.distantRoof ?? roof : band<=1 ? roof
            : band>=2 ? this.distantRoof ?? roof : roof);
          add(this.drawList(tiles,b.roof,true),b.roof,i,slot);
        }
      }
    }
    const visStage = this.visibleFlag && !this.whiteoutHidden && !this.stageHidden;
    const roofVisStage = visStage && !this.stageHideRoofs;
    for (const list of this.viewLists.values()) {
      const {mesh,firstDirty,lastDirty}=list;
      if (!mesh.count) continue;
      // The walls still cast the block's shadow. A second shadow pass for
      // every subpixel roof overhang and orchard trunk adds no legible detail.
      const wide=camera.position.y>180 && this.quality==="adaptive";
      mesh.castShadow=!!list.source[0]?.castShadow && !(wide && (
        (list.isRoof && this.lodCategory==="building") ||
        (!list.isRoof && this.key.startsWith("tree"))));
      mesh.visible = list.isRoof ? roofVisStage : visStage;
      if(firstDirty<=lastDirty) {
        const length=lastDirty-firstDirty+1;
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(firstDirty*16,length*16);
        mesh.instanceMatrix.needsUpdate=true;
        if(mesh.instanceColor) {
          mesh.instanceColor.clearUpdateRanges();
          mesh.instanceColor.addUpdateRange(firstDirty*3,length*3);
          mesh.instanceColor.needsUpdate=true;
        }
        list.firstDirty=Infinity;
        list.lastDirty=-1;
      }
    }
  }

  readonly key: string;
  private readonly surveyBlock: boolean;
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
  entries: AssetEntry[] = [];
  private prior?:AssetEntry[];
  readonly capacity: number;
  private visibleFlag = true;
  private animVisibleFlag = true;
  private whiteoutHidden = false;
  private stageHidden = false;
  private stageHideRoofs = false;
  private matricesDirty = true;
  private lastFlatten = false;
  private lastBoost = 1.0;
  private lastView: InfoView | null = null;
  private lastProducerGood: TradeProducerGood = "none";
  private lastRouteRevision = -1;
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
    roofDepthMat?: Material,
  ) {
    this.key = key;
    // Urban midrise blocks are already 4-facade composite blocks; keep 3-style elevation variants on single-lot houses & great houses (saves 6+ street draws!).
    this.residential=!key.startsWith("urbanMidriseBlock") && hasResidentialStyles(bundle.id);
    this.surveyBlock = /^(urbanQuarterBlock|imperialQuarterBlock|urbanRowHouses|imperialRowInsula|urbanMarketArcade)$/.test(key);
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
    this.bands=new Uint8Array(capacity);
    this.styleFlags=new Uint8Array(capacity);
    this.architectural=lodCategory==="building" || lodCategory==="landmark" || lodCategory==="macro_landmark";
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
      key.startsWith("castle") ||
      key.startsWith("harbor") ||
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
    this.streetBodyGeo = isOrganicOrHero ? null : buildStreetOptimizedGeometry(bundle.body, 0.008);
    this.streetRoofGeo = isOrganicOrHero || !bundle.roof ? null : buildStreetOptimizedGeometry(bundle.roof, 0);
    const silBodyKind: SilhouetteKind =
      key === "treeCypress" || key === "macroAqueductCypress"
        ? "tree_cypress"
        : key === "treeBroadleaf" || key === "treeStonePine" || key === "macroAqueductBroadleaf" || key.startsWith("woodlot")
          ? "tree_broadleaf"
          : key.startsWith("farm") ||
              key.startsWith("flaxField") ||
              key.startsWith("clayPit") ||
              key.startsWith("rural") ||
              lodCategory === "park"
            ? "field_park"
            : lodCategory === "micro" || lodCategory === "medium_decor"
              ? "prop"
              : "building_body";
    const retainNaturalMesh =
      key === "rockOutcrop" || key === "macroAqueductRock" ||
      key === "treeCypress" ||
      key === "treeBroadleaf" || key === "treeStonePine" ||
      key === "macroAqueductCypress" ||
      key === "macroAqueductBroadleaf";
    // Support authored `bundle.lod1` / `bundle.lod2` automatically when present (Set A–E bundles).
    const bundleExt = bundle as AssetBundle & {
      lod1?: { body: BufferGeometry; roof?: BufferGeometry };
      lod2?: { body: BufferGeometry; roof?: BufferGeometry };
    };
    const authoredLod1Body = bundleExt.lod1?.body ?? null;
    const authoredLod1Roof = bundleExt.lod1?.roof ?? null;
    const authoredLod2Body = bundleExt.lod2?.body ?? null;
    const authoredLod2Roof = bundleExt.lod2?.roof ?? null;
    const roofBounds = roofBB ? { minY: roofBB.min.y, maxY: roofBB.max.y } : undefined;
    // Keep low-cost crowns intact at distance so the species silhouette survives.
    this.lodBodyGeo = authoredLod2Body
      ? authoredLod2Body
      : isHero || retainNaturalMesh || key === "agentMeeple" || key === "riverBarge"
        ? null
        : buildBoxySilhouetteGeometry(bundle.body, silBodyKind, roofBounds);
    this.lodRoofGeo = authoredLod2Roof
      ? authoredLod2Roof
      : isHero || retainNaturalMesh || key === "agentMeeple" || !bundle.roof
        ? null
        : buildBoxySilhouetteGeometry(bundle.roof, "building_roof");

    // Retain full building contours, glazing and roof textures through the
    // middle distance. Thin trim stops contributing before whole wings do.
    this.middleBody = authoredLod1Body
      ? authoredLod1Body
      : this.streetBodyGeo && this.lodBodyGeo
        ? buildStreetOptimizedGeometry(bundle.body,.3)
        : isHero && key!=="bridgeArch" ? buildStreetOptimizedGeometry(bundle.body,.024) : null;
    // Retire finer trim on the same authored mesh, keeping the real
    // roof pitch, UV-encoded windows and material at valley scale.
    this.distantBody = authoredLod1Body
      ? authoredLod1Body
      : this.architectural && this.middleBody
        ? buildStreetOptimizedGeometry(bundle.body,isHero ? .12 : 1.32) : null;
    // The survey roof uses the same authored tile UVs, colors and pitch.
    // Avoid microfacet shading on sub-pixel ridges. Retain the detailed
    // surface when the source has no detachable underside or trim.
    this.distantRoof = authoredLod1Roof
      ? authoredLod1Roof
      : lodCategory==="building" && this.middleBody && bundle.roof
        ? buildStreetOptimizedGeometry(bundle.roof,.12) : null;
    indexDrawSurface(this.distantRoof);
    indexDrawSurface(this.distantBody);
    indexDrawSurface(this.middleBody);
    indexDrawSurface(this.streetBodyGeo);
    indexDrawSurface(this.streetRoofGeo);
    indexDrawSurface(this.lodBodyGeo);
    indexDrawSurface(this.lodRoofGeo);
    // Ensure consistent uv, color & aTexLayer attributes across all LOD0/1/2 meshes (zero duplicate USE_UV/USE_COLOR programs!)
    for (const geo of [
      bundle.body, bundle.roof,
      this.streetBodyGeo, this.streetRoofGeo,
      this.middleBody, this.distantBody, this.distantRoof,
      this.lodBodyGeo, this.lodRoofGeo,
    ]) {
      if (!geo) continue;
      const posAttr = geo.getAttribute("position");
      if (!posAttr) continue;
      const vCount = posAttr.count;
      if (!geo.getAttribute("uv")) geo.setAttribute("uv", new BufferAttribute(new Float32Array(vCount * 2), 2));
      if (!geo.getAttribute("color")) geo.setAttribute("color", new BufferAttribute(new Float32Array(vCount * 3).fill(1), 3));
      if (!geo.getAttribute("aTexLayer")) geo.setAttribute("aTexLayer", new BufferAttribute(new Float32Array(vCount), 1));
    }
    // Record once per pool which LOD geometries carry PBR aTexLayer slices (>= 1).
    for (const geo of [this.lodBodyGeo, this.lodRoofGeo, this.distantBody, this.distantRoof]) {
      if (!geo) continue;
      const attr = geo.getAttribute("aTexLayer");
      if (!attr) continue;
      const arr = attr.array as ArrayLike<number>;
      for (let i = 0; i < arr.length; i++) {
        if ((arr[i] ?? 0) >= 1) {
          this.pbrGeos.add(geo);
          break;
        }
      }
    }
    const initBodyGeo = this.streetBodyGeo ?? bundle.body;
    const initRoofGeo = this.streetRoofGeo ?? bundle.roof;

    for (let q = 0; q < bucketCount; q++) {
      const sphere = new Sphere(new Vector3(0, 0, 0), 1);
      const body = new InstancedMesh(initBodyGeo, bodyMat, perBucketCap);
      body.name="Lot · "+key;
      body.instanceMatrix.setUsage(DynamicDrawUsage);
      // Sprint 6 R2 Program Diet: pre-allocate white instanceColor so early-compiled empty pools
      // share the exact `USE_INSTANCING_COLOR` program used once `commit()` populates colors!
      ensureWhiteInstanceColor(body, perBucketCap);
      body.castShadow = castShadow;
      body.receiveShadow = receiveShadow;
      body.count = 0;
      body.frustumCulled = true;
      body.boundingSphere = sphere;

      let roof: InstancedMesh | null = null;
      if (initRoofGeo) {
        roof = new InstancedMesh(initRoofGeo, roofMat, perBucketCap);
        roof.name="Lot roof · "+key;
        roof.instanceMatrix.setUsage(DynamicDrawUsage);
        ensureWhiteInstanceColor(roof, perBucketCap);
        roof.castShadow = castShadow;
        roof.receiveShadow = receiveShadow;
        if (roofDepthMat) roof.customDepthMaterial = roofDepthMat;
        roof.count = 0;
        roof.frustumCulled = true;
        roof.boundingSphere = sphere;
      }

      let anim: InstancedMesh | null = null;
      if (bundle.animated) {
        anim = new InstancedMesh(bundle.animated.geometry, bodyMat, perBucketCap);
        anim.name="Lot motion · "+key;
        anim.instanceMatrix.setUsage(DynamicDrawUsage);
        ensureWhiteInstanceColor(anim, perBucketCap);
        anim.castShadow = false;
        // Match `body.receiveShadow` so animated sub-parts never split a duplicate `receiveShadow=false` program!
        anim.receiveShadow = receiveShadow;
        anim.count = 0;
        anim.frustumCulled = true;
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
      b.body.matrixAutoUpdate = false;
      b.body.updateMatrix();
      group.add(b.body);
      if (b.roof) {
        b.roof.matrixAutoUpdate = false;
        b.roof.updateMatrix();
        group.add(b.roof);
      }
      if (b.anim) {
        b.anim.matrixAutoUpdate = false;
        b.anim.updateMatrix();
        group.add(b.anim);
      }
    }
  }

  private syncBucketVisibility() {
    const vis = this.visibleFlag && !this.whiteoutHidden && !this.stageHidden;
    const roofVis = vis && !this.stageHideRoofs;
    const animVis = vis && this.animVisibleFlag && !this.stageHideRoofs;
    for (let q = 0; q < this.buckets.length; q++) {
      const b = this.buckets[q]!;
      const hasAny = b.entryIndices.length > 0;
      b.body.visible = vis && hasAny;
      if (b.roof) b.roof.visible = roofVis && hasAny;
      if (b.anim) b.anim.visible = animVis && hasAny;
    }
    for (const list of this.viewLists.values()) {
      list.mesh.visible = (list.isRoof ? roofVis : vis) && list.mesh.count > 0;
    }
  }

  setVisible(vis: boolean, animVis: boolean) {
    this.visibleFlag = vis;
    this.animVisibleFlag = animVis;
    this.syncBucketVisibility();
  }

  /** Keep the chosen architecture on unbatched, split and morph frames too. */
  updateDistanceLod(focusX:number,focusZ:number,global:boolean,detailRadius=92){
    const useProxy=this.architectural?this.quality==="light":global;
    if(useProxy && this.usingLodGeo)return;
    this.usingLodGeo=useProxy;
    const exact=this.architectural && this.quality==="full";
    const baseBody=exact?this.bundle.body:this.streetBodyGeo??this.bundle.body;
    const baseRoof=exact?this.bundle.roof:this.streetRoofGeo??this.bundle.roof;
    for(const b of this.buckets){
      const distant=!this.architectural && !!this.lodBodyGeo && b.entryIndices.length>0 &&
        Math.hypot(b.sphere.center.x-focusX,b.sphere.center.z-focusZ)-b.sphere.radius*.62>detailRadius;
      const light=useProxy || distant;
      b.body.geometry=light ? this.lodBodyGeo??this.middleBody??baseBody : baseBody;
      if(b.roof && baseRoof)b.roof.geometry=light?this.lodRoofGeo??baseRoof:baseRoof;
    }
  }

  /** Instant `<0.01ms` Street <-> District/Region LOD geometry swap. */
  setDistrictLod(useLod: boolean) {
    this.updateDistanceLod(0, 0, useLod);
  }

  disposeLod() {
    for (const bundle of this.elevations.values()) {
      bundle.body.dispose();
      bundle.roof?.dispose();
      bundle.animated?.geometry.dispose();
    }
    this.elevations.clear();
    for (const {mesh} of this.viewLists.values()) mesh.dispose();
    this.viewLists.clear();
    this.distantBody?.dispose();
    this.distantRoof?.dispose();
    this.middleBody?.dispose();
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

  /** Instant `<0.001ms` UKKIN Stage visibility gate (`uStage >= 0.6` hides decor pools + ordinary roofs/crowns; restored per Curtain Wipe pass!). */
  setStageVisibility(hideAll: boolean, hideRoofs: boolean) {
    if (this.stageHidden === hideAll && this.stageHideRoofs === hideRoofs) return;
    this.stageHidden = hideAll;
    this.stageHideRoofs = hideRoofs;
    this.syncBucketVisibility();
  }

  adopt(entries:AssetEntry[],clock:number) {
    this.prior=this.entries;
    this.entries=entries;
    this.matricesDirty=true;
    this.hasRisingEntries=false;
    for(const entry of entries)if(entry.riseStartSec!==undefined){
      entry.riseStartSec=clock;
      this.hasRisingEntries=true;
    }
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
    seatRouteHex?: Uint32Array,
    castleRouteHex = 0,
    harborRouteHex = 0,
    routeRevision = 0,
    selectedSeatIdx = -1,
    selectedSeatHex = 0,
  ) {
    const n = this.entries.length;
    const before=this.prior;
    if(before){
      this.prior=undefined;
      const unchanged=view==="city" && this.lastView==="city" &&
        this.key!=="agentMeeple" && !this.hasRisingEntries &&
        before.length===n && this.entries.every((e,i)=>{
          const p=before[i]!;
          return p.riseStartSec===undefined && p.x===e.x && p.y===e.y && p.z===e.z &&
            p.sx===e.sx && p.sy===e.sy && p.sz===e.sz && p.ry===e.ry &&
            p.tiltX===e.tiltX && p.seatIndex===e.seatIndex && p.roofColorHex===e.roofColorHex &&
            p.phase===e.phase && p.isFlattenable===e.isFlattenable;
        });
      if(unchanged){
        this.matricesDirty=false;
        this.lastRouteRevision=routeRevision;
      }else this.bands.fill(0);
    }
    if (n === 0) {
      for (let q = 0; q < this.buckets.length; q++) {
        const b = this.buckets[q]!;
        b.entryIndices.length=0;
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
    const needColors =
      this.matricesDirty ||
      view !== this.lastView ||
      tradeProducerGood !== this.lastProducerGood ||
      routeRevision !== this.lastRouteRevision;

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
        // A single district can contain most of an industry. Spill into
        // another bucket with room before computing bounds and pick IDs.
        let b = this.buckets[q]!;
        if (b.entryIndices.length === b.capacity) {
          b = this.buckets.find(other => other.entryIndices.length < other.capacity)!;
        }
        b.entryIndices.push(i);
      }
    }

    const halfFoot = Math.max(this.bundle.bounds.width, this.bundle.bounds.depth) * 0.65;
    const bHeight = this.bundle.bounds.height;
    const effVis = this.visibleFlag && !this.whiteoutHidden && !this.stageHidden;
    const effRoofVis = effVis && !this.stageHideRoofs;
    const effAnimVis = effVis && this.animVisibleFlag && !this.stageHideRoofs;

    for (let q = 0; q < this.buckets.length; q++) {
      const b = this.buckets[q]!;
      const bn = b.entryIndices.length;
      b.body.count = bn;
      if (b.roof) b.roof.count = bn;
      if (b.anim) b.anim.count = bn;
      const hasAny = bn > 0;
      b.body.visible = effVis && hasAny;
      if (b.roof) b.roof.visible = effRoofVis && hasAny;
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
          const pose=e.plot?.pose ?? e;
          const sy = flatten ? Math.max(0.05, pose.sy * 0.05) : pose.sy * boost;
          const wy = flatten ? 0.02 : e.y;
          _pos.set(pose.x, wy, pose.z);
          _quat.setFromAxisAngle(_up, pose.ry);
          if (e.tiltX && !flatten) {
            _quat2.setFromAxisAngle(_xAxis, e.tiltX);
            _quat.multiply(_quat2);
          }
          const sx = pose.sx * boost;
          const sz = pose.sz * boost;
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
          if (view === "city" || view === "agents" || view === "signals" || view === "score" || view === "custom") {
            const isSel = view !== "city" && selectedSeatIdx >= 0 && selectedSeatHex > 0 && e.seatIndex === selectedSeatIdx;
            if (isSel) {
              _col.setHex(selectedSeatHex);
              b.body.setColorAt(bi, _col);
              if (b.roof) b.roof.setColorAt(bi, _col);
            } else {
              if (view === "city" && this.architectural) {
                // Subtle deterministic per-building sun-age/patina variance (±4%) so adjacent buildings feel organically varied
                const ageH = Math.sin(e.x * 0.73 + e.z * 1.19) * 43758.5453;
                const ageU = (ageH - Math.floor(ageH)) * 2 - 1; // -1..+1
                const tone = 0.96 + ageU * 0.04;
                const warmShift = ageU * 0.018;
                _col.setRGB(
                  Math.min(1, Math.max(0.88, tone + warmShift)),
                  Math.min(1, Math.max(0.88, tone + warmShift * 0.35)),
                  Math.min(1, Math.max(0.86, tone - warmShift * 0.75)),
                );
                b.body.setColorAt(bi, _col);
              } else {
                b.body.setColorAt(bi, _white);
              }
              if (b.roof) {
                applySunBakedRoofColor(_col, e.roofColorHex, e.x, e.z, e.seatIndex >= 0);
                b.roof.setColorAt(bi, _col);
              }
            }
          } else if (view === "policies") {
            const isSel = selectedSeatIdx >= 0 && selectedSeatHex > 0 && e.seatIndex === selectedSeatIdx;
            if (isSel) {
              _col.setHex(selectedSeatHex);
              b.body.setColorAt(bi, _col);
              if (b.roof) b.roof.setColorAt(bi, _col);
            } else {
              // §4.4 Policies district shade: brass tercile by policies fired today (mixed <= 60% into plate colour in shader).
              const rHex = e.seatIndex >= 0 ? (seatRouteHex?.[e.seatIndex] ?? 0) : 0;
              if (rHex > 0) {
                _col.setHex(rHex);
                b.body.setColorAt(bi, _col);
              } else {
                b.body.setColorAt(bi, _white);
              }
              if (b.roof) {
                applySunBakedRoofColor(_col, e.roofColorHex, e.x, e.z, e.seatIndex >= 0);
                b.roof.setColorAt(bi, _col);
              }
            }
          } else if (view === "awake") {
            const isSel = selectedSeatIdx >= 0 && selectedSeatHex > 0 && e.seatIndex === selectedSeatIdx;
            if (isSel) {
              _col.setHex(selectedSeatHex);
              b.body.setColorAt(bi, _col);
              if (b.roof) b.roof.setColorAt(bi, _col);
            } else if (e.isAwakeTintTarget && e.seatIndex >= 0) {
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
            const rHex =
              e.seatIndex >= 0
                ? (seatRouteHex?.[e.seatIndex] ?? 0)
                : this.key.startsWith("castle")
                  ? castleRouteHex
                  : this.key.startsWith("harbor")
                    ? harborRouteHex
                    : 0;
            if (isHighlightedProducer && prodGood) {
              _col.setHex(commodityHexForProducer(prodGood));
              b.body.setColorAt(bi, _col);
              if (b.roof) b.roof.setColorAt(bi, _col);
            } else if (rHex > 0) {
              _col.setHex(rHex);
              b.body.setColorAt(bi, _col);
              if (b.roof) b.roof.setColorAt(bi, _col);
            } else {
              // Inactive non-trading district in Trade view: crisp neutral Stone Grey (#8d877f) matching legend 1:1 (zero stray city/mauve roofs!)
              _col.setHex(0x8d877f);
              b.body.setColorAt(bi, _col);
              if (b.roof) b.roof.setColorAt(bi, _col);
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
    this.lastRouteRevision = routeRevision;
    if (wasDirty) this.animate(0, view);
  }

  /** Fast `<0.15ms` color-only swap for Split Compare halves (Left `city` vs Right `trade`/`policies`/`signals`/`awake`) with zero matrix churn! */
  applySplitViewColors(
    view: InfoView,
    seatPolicyT: Float32Array,
    seatAwakeKind: readonly ("awake" | "asleep" | "signal_wake")[],
    tradeProducerGood: TradeProducerGood = "none",
    seatRouteHex?: Uint32Array,
    castleRouteHex = 0,
    harborRouteHex = 0,
    routeRevision = 0,
    selectedSeatIdx = -1,
    selectedSeatHex = 0,
  ) {
    if (this.entries.length === 0) return;
    if (
      view === this.lastView &&
      tradeProducerGood === this.lastProducerGood &&
      routeRevision === this.lastRouteRevision
    ) {
      return;
    }
    for (let q = 0; q < this.buckets.length; q++) {
      const b = this.buckets[q]!;
      const bn = b.entryIndices.length;
      if (bn === 0) continue;
      for (let bi = 0; bi < bn; bi++) {
        const e = this.entries[b.entryIndices[bi]!]!;
        if (view === "city") {
          b.body.setColorAt(bi, _white);
          if (b.roof) {
            applySunBakedRoofColor(_col, e.roofColorHex, e.x, e.z, e.seatIndex >= 0);
            b.roof.setColorAt(bi, _col);
          }
        } else if (view === "policies") {
          const isSel = selectedSeatIdx >= 0 && selectedSeatHex > 0 && e.seatIndex === selectedSeatIdx;
          if (isSel) {
            _col.setHex(selectedSeatHex);
            b.body.setColorAt(bi, _col);
            if (b.roof) b.roof.setColorAt(bi, _col);
          } else {
            const rHex = e.seatIndex >= 0 ? (seatRouteHex?.[e.seatIndex] ?? 0) : 0;
            if (rHex > 0) {
              _col.setHex(rHex);
              b.body.setColorAt(bi, _col);
            } else {
              b.body.setColorAt(bi, _white);
            }
            if (b.roof) {
              applySunBakedRoofColor(_col, e.roofColorHex, e.x, e.z, e.seatIndex >= 0);
              b.roof.setColorAt(bi, _col);
            }
          }
        } else if (view === "signals" || view === "agents" || view === "score" || view === "custom") {
          const isSel = selectedSeatIdx >= 0 && selectedSeatHex > 0 && e.seatIndex === selectedSeatIdx;
          if (isSel) {
            _col.setHex(selectedSeatHex);
            b.body.setColorAt(bi, _col);
            if (b.roof) b.roof.setColorAt(bi, _col);
          } else {
            b.body.setColorAt(bi, _white);
            if (b.roof) {
              applySunBakedRoofColor(_col, e.roofColorHex, e.x, e.z, e.seatIndex >= 0);
              b.roof.setColorAt(bi, _col);
            }
          }
        } else if (view === "awake") {
          const isSel = selectedSeatIdx >= 0 && selectedSeatHex > 0 && e.seatIndex === selectedSeatIdx;
          if (isSel) {
            _col.setHex(selectedSeatHex);
            b.body.setColorAt(bi, _col);
            if (b.roof) b.roof.setColorAt(bi, _col);
          } else if (e.isAwakeTintTarget && e.seatIndex >= 0) {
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
          const rHex =
            e.seatIndex >= 0
              ? (seatRouteHex?.[e.seatIndex] ?? 0)
              : this.key.startsWith("castle")
                ? castleRouteHex
                : this.key.startsWith("harbor")
                  ? harborRouteHex
                  : 0;
          if (isHighlightedProducer && prodGood) {
            _col.setHex(commodityHexForProducer(prodGood));
            b.body.setColorAt(bi, _col);
            if (b.roof) b.roof.setColorAt(bi, _col);
          } else if (rHex > 0) {
            _col.setHex(rHex);
            b.body.setColorAt(bi, _col);
            if (b.roof) b.roof.setColorAt(bi, _col);
          } else {
            _col.setHex(0x8d877f);
            b.body.setColorAt(bi, _col);
            if (b.roof) b.roof.setColorAt(bi, _col);
          }
        } else {
          b.body.setColorAt(bi, _white);
          if (b.roof) b.roof.setColorAt(bi, _white);
        }
      }
      if (b.body.instanceColor) b.body.instanceColor.needsUpdate = true;
      if (b.roof && b.roof.instanceColor) b.roof.instanceColor.needsUpdate = true;
    }
    this.lastView = view;
    this.lastProducerGood = tradeProducerGood;
    this.lastRouteRevision = routeRevision;
  }

  /** Smooth 0.65s ease-out cubic spring-rise for newly constructed/upgraded buildings on consecutive day advance (returns true if any lot settled this frame!). */
  stepRise(elapsedSec: number, view: InfoView, macroBoostFactor = 1.0): boolean {
    if (!this.hasRisingEntries || !this.visibleFlag || this.entries.length === 0) return false;
    const boost = this.lodCategory === "macro_landmark" && this.key !== "bridgeArch" ? macroBoostFactor : 1.0;
    const flattenNow = view === "trade" && !this.shaderFlattens;
    let stillRising = false;
    let anySettled = false;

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
        const pose=e.plot?.pose ?? e;
        const sy = (flatten ? Math.max(0.05, pose.sy * 0.05) : pose.sy * boost) * hScale;
        const wy = flatten ? 0.02 : e.y;
        _pos.set(pose.x, wy, pose.z);
        _quat.setFromAxisAngle(_up, pose.ry);
        if (e.tiltX && !flatten) {
          _quat2.setFromAxisAngle(_xAxis, e.tiltX);
          _quat.multiply(_quat2);
        }
        _scale.set(pose.sx * boost * xzScale, sy, pose.sz * boost * xzScale);
        _mat4.compose(_pos, _quat, _scale);
        b.body.setMatrixAt(bi, _mat4);
        if (b.roof) b.roof.setMatrixAt(bi, _mat4);
        bucketChanged = true;
        if (rawT >= 1.0) {
          e.riseStartSec = undefined;
          anySettled = true;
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
    return anySettled;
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
    const isHarborShip = id === "harbor";
    const isPennant =
      id === "castle" ||
      id.startsWith("guildHall") ||
      id.startsWith("greatHouse") ||
      id.startsWith("flaxField") ||
      id === "megaGuild" ||
      id === "megaResidential";
    const isBucket = id.startsWith("clayPit");

    for (let q = 0; q < this.buckets.length; q++) {
      const b = this.buckets[q]!;
      const bn = b.entryIndices.length;
      if (!b.anim || !b.anim.visible || bn === 0) continue;

      for (let bi = 0; bi < bn; bi++) {
        const e = this.entries[b.entryIndices[bi]!]!;
        const flatten = view === "trade" && e.isFlattenable && !this.shaderFlattens;
        const pose=e.plot?.pose ?? e;
        const cos = Math.cos(pose.ry);
        const sin = Math.sin(pose.ry);
        const lx = px * pose.sx;
        const ly = py * (flatten ? 0.05 : pose.sy);
        const lz = pz * pose.sz;
        let wx = pose.x + lx * cos + lz * sin;
        let wz = pose.z - lx * sin + lz * cos;
        let wy = (flatten ? 0.02 : e.y) + ly;
        let sx = pose.sx;
        let sy = flatten ? 0.05 : pose.sy;
        let sz = pose.sz;

        _quat.setFromAxisAngle(_up, pose.ry);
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
          if ((isHarborShip || id === "riverBarge") && !flatten) {
            const wave = sampleRiverWave(wx, wz, elapsedSec, id === "riverBarge" ? 0.60 : 0.45);
            wy += wave.y;
            // Transform world wave slope into vessel's local forward (+Z) & starboard (+X) axes for natural pitch & roll
            const fwdSlope = wave.dx * sin + wave.dz * cos;
            const sideSlope = wave.dx * cos - wave.dz * sin;
            _quat2.setFromAxisAngle(_xAxis, Math.max(-0.08, Math.min(0.08, -fwdSlope * 0.65)));
            _quat.multiply(_quat2);
            _quat2.setFromAxisAngle(_zAxis, Math.max(-0.09, Math.min(0.09, sideSlope * 0.72)));
            _quat.multiply(_quat2);
          } else if (isBucket && !flatten) {
            // Realistic 4-phase clay-pit crane hoist: smooth haul-up -> brief dump pause at top -> smooth lower -> brief dig pause at pit floor!
            const cyc = ((elapsedSec / 9.0 + e.phase * 0.17) % 1 + 1) % 1;
            let lift = 0;
            let swingAmp = 0.008;
            if (cyc < 0.32) {
              const u = cyc / 0.32;
              lift = u * u * (3 - 2 * u);
              swingAmp = 0.035 * Math.sin(u * Math.PI);
            } else if (cyc < 0.48) {
              lift = 1.0;
              swingAmp = 0.015;
            } else if (cyc < 0.80) {
              const u = (cyc - 0.48) / 0.32;
              lift = 1.0 - u * u * (3 - 2 * u);
              swingAmp = 0.032 * Math.sin(u * Math.PI);
            } else {
              lift = 0.0;
              swingAmp = 0.006;
            }
            wy += (lift - 0.35) * 0.54;
            _quat2.setFromAxisAngle(_zAxis, Math.sin(elapsedSec * 2.1 + e.phase) * swingAmp);
            _quat.multiply(_quat2);
          } else {
            wy += Math.sin(elapsedSec * 1.4 + e.phase) * 0.08;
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

  isDrawingLists(): boolean {
    return this.drawingLists;
  }

  getViewListStats(): { tris: number; draws: number; count: number } {
    let tris = 0;
    let draws = 0;
    let count = 0;
    for (const list of this.viewLists.values()) {
      const m = list.mesh;
      if (!m.visible || m.count <= 0) continue;
      const g = m.geometry;
      const tc = g.index ? g.index.count / 3 : g.getAttribute("position").count / 3;
      tris += tc * m.count;
      draws++;
      if (!list.isRoof) count += m.count;
    }
    return { tris, draws, count };
  }

  pick(raycaster: Raycaster, bestDist: number): { dist: number; hit: SelectedBuilding } | null {
    if (!this.visibleFlag || this.whiteoutHidden || this.entries.length === 0) return null;
    let curBest = bestDist;
    let curHit: SelectedBuilding | null = null;
    if (this.drawingLists) {
      for (const {mesh,slots} of this.viewLists.values()) {
        if (!mesh.visible) continue;
        const hit=raycaster.intersectObject(mesh,false)[0];
        if (!hit || hit.instanceId===undefined || hit.distance>=curBest) continue;
        const sel=this.entries[slots[hit.instanceId]!]!.selectable;
        if (sel) { curBest=hit.distance; curHit=sel; }
      }
      return curHit ? {dist:curBest,hit:curHit} : null;
    }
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

/** 5-octave domain-warped rotated Sharp Ridged Multifractal for craggy Zagros / Mediterranean arêtes & spurs. */
function ridgedFbm2D(x: number, z: number, baseFreq = 0.0026): number {
  const warpX = valueNoise2D(x * 0.0014 + 4.3, z * 0.0014 - 2.9) * 145.0;
  const warpZ = valueNoise2D(x * 0.0014 - 6.1, z * 0.0014 + 3.7) * 145.0;
  let px = (x + warpX) * baseFreq + 3.1;
  let pz = (z + warpZ) * baseFreq - 1.7;
  let sum = 0;
  let amp = 0.54;
  let weight = 1.0;
  // Rotation matrix ~37 deg breaks all cardinal grid alignment!
  const c = 0.7986;
  const s = 0.6018;
  for (let oct = 0; oct < 5; oct++) {
    const raw = Math.max(0.0, 1.0 - Math.abs(valueNoise2D(px, pz)));
    const ridge = Math.pow(raw, 1.65) * weight;
    weight = Math.max(0.24, Math.min(1.0, ridge * 1.75));
    sum += ridge * amp;
    const nx = (px * c - pz * s) * 2.08 + 1.73;
    const nz = (px * s + pz * c) * 2.08 - 2.31;
    px = nx;
    pz = nz;
    amp *= 0.50;
  }
  return sum;
}

/** Exact deterministic dry valley & 3-tier sculpted Zagros/Mediterranean mountain height sampler (100% flat `y = 0` inside dry valley & wide river gorge!). */
/** Terrain grade is independent of the playback date. The apron and the ring road stay level. */
export function samplePlainHeight(x: number, z: number, plan = getActiveWorldPlan()): number {
  const { R, eastCoastX: east, seafrontZ: front, seafrontHalfWidth: chord } = plan;
  // Gentle organic coastal cove warp strictly outside the urban seawall chord (never alters canal/harbor/pier geometry).
  const warpMask = smoothstep(chord + 24, chord + 180, Math.abs(x)) * smoothstep(front - 40, front + 40, z + 60);
  const coveWarp = warpMask * (18 * (valueNoise2D(x * 0.0045 + 11.3, z * 0.0045 + 3.7) - 0.5));
  const south = z - front + coveWarp, shore = Math.max(south, x - east);
  const beach = smoothstep(chord, chord + 8, Math.abs(x));
  if (shore > 0) {
    // Distant hazy Mediterranean sea promontories far offshore (clear of harbor mouth, moles, piers & offshore camera).
    if (z > front + 1.45 * R) {
      const p1 = Math.exp(-(((x + 1.25 * R) ** 2) / ((0.75 * R) ** 2) + ((z - (front + 2.6 * R)) ** 2) / ((0.45 * R) ** 2)));
      const p2 = Math.exp(-(((x - 1.55 * R) ** 2) / ((0.90 * R) ** 2) + ((z - (front + 3.2 * R)) ** 2) / ((0.52 * R) ** 2)));
      const p3 = Math.exp(-(((x + 0.15 * R) ** 2) / ((0.62 * R) ** 2) + ((z - (front + 4.4 * R)) ** 2) / ((0.38 * R) ** 2)));
      const islandMask = p1 + p2 + p3;
      if (islandMask > 0.08) {
        const crag = 0.65 + 0.35 * ridgedFbm2D(x * 0.45, z * 0.45);
        return -1.45 + smoothstep(0.08, 0.38, islandMask) * (12 + 28 * crag * Math.min(1, islandMask * 1.4));
      }
    }
    return -1.45 * (south > 0 ? 1 - beach + beach * Math.min(1, shore / 14) : Math.min(1, shore / 14));
  }
  const waves = Math.min(1,Math.max(0,.5 + .5 * valueNoise2D(x * .016 + plan.seed % 97, z * .016)));
  if (shore > -45) {
    const dunes = 2.5 * waves * smoothstep(0, 7, -shore) * (1 - smoothstep(9, 45, -shore));
    const shoulder = Math.min(Math.abs(x - (east-14)), Math.abs(z - (front-9)));
    return dunes * beach * smoothstep(5,12,shoulder) * smoothstep(east + 4, east + 55, Math.hypot(x, z));
  }
  // Dramatic sculpted Mediterranean coastal ridges far outside city perimeter (85..135u, kills flat tabletop horizon!).
  const ridge = smoothstep(2.1 * R + 380, 2.8 * R + 820, Math.max(-x, -z));
  const meadow = 7 * waves * smoothstep(east, east + 140, Math.hypot(x, z)) * smoothstep(45, 85, -shore);
  const ridgeElev = ridge * (85 + 50 * ridgedFbm2D(x * 0.65, z * 0.65));
  return Math.min(140, meadow + ridgeElev);
}

// Insert exact bank and basin boundaries before triangulating. No triangle spans a water corner.
function gradedAxis(stops: number[], spacing: (middle: number) => number) {
  const sorted = [...new Set(stops)].sort((a,b) => a-b);
  const axis = [sorted[0]!];
  for (let i=1; i<sorted.length; i++) {
    const a=sorted[i-1]!, b=sorted[i]!, steps=Math.ceil((b-a)/spacing((a+b)/2));
    for (let j=1; j<steps; j++) axis.push(a+(b-a)*j/steps);
    axis.push(b);
  }
  return axis;
}

function coastalSurface(p: WorldPlan, sea: boolean) {
  const { R, canalX: c, eastCoastX: e, seafrontZ: f, seafrontHalfWidth: l } = p;
  const h=p.canalHalfWidth(f), head=p.canalRange[0], far=Math.max(12500, 5*R+2000);
  const near=3*R+1600;
  const spacing=(v:number) => Math.abs(v)>near ? 600 : Math.abs(v)>e+100 ? 48 : 16;
  // Keep the canal grid and exact shoreline breakpoints. Open water has no
  // banks to resolve, and its fine ripples already come from the water map.
  const xs=gradedAxis([-far,-near,-e,-l-8,-l,c-2*h,c-h,c,c+h,c+2*h,l,l+8,e-45,e-19,e-9,e,e+7,e+14,
    ...(sea?[e+.65*R,far]:[])], v=>sea ? (v < -e || v > e+.65*R ? 550 : Math.abs(v-c)<2*h ? 1.8 : v>e+14 ? 14 : 8) : spacing(v));
  const zs=gradedAxis([-far,-near,-e,head-2*h,head+2*h,f-45,f-14,f-4,f,f+7,f+14,...(sea?[f+.85*R,far]:[])],
    v=>sea ? (v < -e || v > f+.85*R ? 550 : v < head-2*h || v>f+14 ? 14 : v < f ? 2 : 4) : spacing(v));
  const cols=xs.length, size=cols*zs.length;
  const pos=new Float32Array(size*3), uv=new Float32Array(size*2), colors=new Float32Array(sea ? 0 : size*3);
  const indices:number[]=[];
  const meadow=new Color(0x879856), dry=new Color(0xb7ad6c), sand=new Color(0xe4c38f), haze=new Color(0x94a298), color=new Color();
  for(let j=0;j<zs.length;j++) for(let i=0;i<cols;i++){
    const x=xs[i]!, z=zs[j]!, k=j*cols+i;
    const y=sea?p.seaLevel:samplePlainHeight(x,z,p);
    pos[k*3]=x; pos[k*3+1]=y; pos[k*3+2]=z;
    if (sea) {
      uv[2*k]=coastalWaterU(p,x,z);
      uv[2*k+1]=z;
    } else {
      uv[k*2]=x*.024; uv[k*2+1]=z*.024;
      color.copy(meadow).lerp(dry,.36+.28*valueNoise2D(x*.025,z*.025))
        .lerp(sand,smoothstep(-7,1,Math.max(x-e,Math.abs(x)>l?z-f:-10)))
        .lerp(haze,smoothstep(2.1*R+420,2.8*R+860,Math.max(-x,-z)));
      if (z > f + 1.35 * R && y > 0.5) {
        color.lerp(haze, smoothstep(0.5, 16, y) * 0.72);
      }
      color.toArray(colors,3*k);
    }
    if(!i || !j) continue;
    const mx=(xs[i-1]!+x)/2, mz=(zs[j-1]!+z)/2;
    const wet=p.isWater(mx,mz);
    if(sea ? !wet : wet && mx<e && (mz<f || Math.abs(mx)<l)) continue;
    indices.push(k-cols-1,k-1,k-cols,k-cols,k-1,k);
  }
  const geo=new BufferGeometry();
  geo.setAttribute("position",new BufferAttribute(pos,3));
  geo.setAttribute("uv",new BufferAttribute(uv,2));
  if(!sea){
    geo.setAttribute("color",new BufferAttribute(colors,3));
    const lookup=valleySurface(pos,cols,zs.length);
    geo.userData.surface=(x:number,z:number)=>p.isWater(x,z)?-1.45:lookup(x,z);
  }
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function coastalWaterfront(p:WorldPlan) {
  const {canalX:x,seafrontZ:f}=p, h=p.canalHalfWidth(f), head=p.canalRange[0];
  const walls=new Masonry(), banks=new Masonry();
  function wall(cx:number,cz:number,w:number,d:number) {
    walls.box(cx,-1.7,cz,w,1.88,d,0xd4b488);
  }
  for(const s of [-1,1]){
    const north=head+2*h;
    wall(x+s*(h+2.7),(north+f)/2,5.4,f-north);
    wall(x+s*(2*h+1.6),head,3.2,4*h);
    wall(x+s*(h*1.5+4.3),north+1.6,h-2.2,3.2);
    banks.box(x+s*(h+.12),-.98,(north+f)/2,.48,.68,f-north,0x776a51);
    // Exposed limestone under the urban chord before construction reaches it.
    const edge=s*p.seafrontHalfWidth, inner=x+s*h;
    banks.box((edge+inner)/2,-1.7,f-.18,Math.abs(edge-inner),1.69,.36,0xc0a575);
  }
  wall(x,head-2*h-1.6,4*h+6.4,3.2);
  const tiled = (part:Masonry) => {
    const geo=part.geometry(), vertices=geo.getAttribute("position"), normals=geo.getAttribute("normal");
    const uv=new BufferAttribute(new Float32Array(vertices.count*2),2);
    for(let i=0;i<vertices.count;i++){
      const u=Math.abs(normals.getX(i))>.5 ? vertices.getZ(i) : vertices.getX(i);
      const v=Math.abs(normals.getY(i))>.5 ? vertices.getZ(i) : vertices.getY(i);
      uv.setXY(i,u*.22,v*.22);
    }
    return geo.setAttribute("uv",uv);
  };
  return { water:coastalSurface(p,true), banks:tiled(banks), quays:tiled(walls) };
}

export function sampleValleyHeight(x: number, z: number, flatRadius: number): number {
  if (getActiveWorldPlan().kind === "coastal") return samplePlainHeight(x,z);
  const rx = riverCenterX(z);
  const rw = riverHalfWidth(z);
  const riverDist = Math.abs(x - rx);
  // Keep terrain strictly flat inside `|x - riverCenterX(z)| < 44` so the winding river flows level through a clean valley gorge (NEVER climbing onto a mountain ridge!)
  if (riverDist < Math.max(44.0, rw + 36.0)) return 0.0;

  const dist = Math.hypot(x, z);
  if (dist <= flatRadius) return 0.0;

  // Wide natural river valley pass through the northern & southern mountain rims
  const riverPass = smoothstep(Math.max(48.0, rw + 40.0), Math.max(195.0, rw + 185.0), riverDist);
  if (riverPass <= 1e-4) return 0.0;

  // Shared subtle tectonic domain warp for cliff escarpments & incised V-shaped ravines
  const wx = x + valueNoise2D(x * 0.0017 - 1.9, z * 0.0017 + 3.4) * 90.0;
  const wz = z + valueNoise2D(x * 0.0017 + 5.2, z * 0.0017 - 4.1) * 90.0;

  // Tier A: Olive-pine terraced foothills gently rising from the valley rim (soft sedimentary benching, zero sheer cliff off valley!)
  const foothillRamp = smoothstep(flatRadius, flatRadius + 150, dist);
  const foothillNoise = 0.5 + 0.5 * valueNoise2D(wx * 0.0068 + 1.9, wz * 0.0068 - 2.4);
  const terracedFoothill = foothillNoise * 17.0 + Math.sin(foothillNoise * 8.5) * 1.25;
  const foothillH = foothillRamp * (8.5 + terracedFoothill);

  // Tier B: Angular craggy limestone mid-range ridges with directional cliff escarpments & incised shadowed ravines!
  const midRamp = Math.pow(smoothstep(flatRadius + 70, flatRadius + 440, dist), 1.28);
  const midCrags = ridgedFbm2D(x, z, 0.0029);
  // Tectonic limestone strike escarpments (asymmetric stepped cliff faces along Zagros fold axis)
  const strikePhase = (wx * 0.62 + wz * 0.78) * 0.0115;
  const escarpment = Math.pow(0.5 + 0.5 * Math.sin(strikePhase), 2.2) * 18.0;
  // Incised V-shaped ravines carving deep cool gullies across mid-range slopes
  const ravineField = Math.abs(valueNoise2D(wx * 0.0064 + 3.1, wz * 0.0064 - 5.2));
  const ravineCut = Math.pow(Math.max(0.0, 1.0 - ravineField * 1.38), 2.4) * 28.0;
  const midH = midRamp * Math.max(6.0, 20.0 + midCrags * 112.0 + escarpment - ravineCut);

  // Tier C: Dramatic distant alpine Zagros silhouettes rising behind mid-range ridges for true multi-layer parallax!
  const farRamp = Math.pow(smoothstep(flatRadius + 280, flatRadius + 960, dist), 1.32);
  const farCrags = ridgedFbm2D(x + 340, z - 260, 0.00185);
  const hornSpur =
    Math.pow(Math.max(0.0, 1.0 - Math.abs(valueNoise2D(wx * 0.0048 - 2.3, wz * 0.0048 + 4.7))), 2.4) * 46.0;
  const farH = farRamp * (24.0 + farCrags * 138.0 + hornSpur);

  return riverPass * (foothillH + midH + farH);
}

/**
 * River-Split Sculpted Flat-Valley & 3-Tier Zagros / Mediterranean Mountain-Ridge Terrain Mesh:
 *   - Splits cleanly along BOTH exact curved riverbanks (`|x - riverCenterX(z)| >= riverHalfWidth(z) + 3.55`)
 *     so ZERO terrain triangles EVER exist inside the river channel -> IMPOSSIBLE to bury water or Z-fight at ANY zoom!
 *   - 100% MATHEMATICALLY FLAT (`y = 0.0`) everywhere within `cityExtentRadius + 32u` -> IMPOSSIBLE to clip roads or buildings!
 *   - High-resolution outer ridge triangulation (`xSegs = 104`, `zOuterN = 64`) sculpting 3 distinct tiers:
 *     olive-pine terraced foothills -> angular craggy limestone mid-range ridges -> distant alpine Zagros peaks!
 */
function buildSculptedValleyGeometry(cityExtentRadius: number): BufferGeometry {
  const plan = getActiveWorldPlan();
  if (plan.kind === "coastal") return coastalSurface(plan,false);
  const flatRadius = Math.max(150, cityExtentRadius + 32);
  const halfSpan = Math.max(1660, flatRadius + 1040);

  // Non-uniform Z samples: crisp resolution inside city/river corridor (`[-340, +340]`) + dense outer ridge triangulation (`zOuterN = 64`)!
  const zVals: number[] = [];
  const zOuterN = 64;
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
  const xSegs = 104;
  const colsPerSide = xSegs + 1;
  const vertsPerSide = zCount * colsPerSide;
  const totalVerts = vertsPerSide * 2;

  const pos = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const col = new Float32Array(totalVerts * 3);
  const heights = new Float32Array(totalVerts);

  const cValley = new Color(0x748e4c);      // Sunlit Mediterranean olive-meadow valley grass
  const cOliveMeadow = new Color(0x617a42); // Deep olive-grove valley meadow
  const cSunlitGrass = new Color(0x889b52); // Warm sunlit dry-clover meadow patch
  const cWheatTerrace = new Color(0xa99e56);// Warm golden-ochre terraced farmland patchwork
  const cOchreSoil = new Color(0x918a4d);   // Sun-baked terraced harvest field
  const cForest = new Color(0x38572d);      // Deep olive-cypress lower mountain slopes
  const cUpperForest = new Color(0x4b6539); // Sunlit Mediterranean pine-maquis upper foothills
  const cScree = new Color(0x94795c);       // Warm weathered sandstone / ochre talus scree
  const cLimestone = new Color(0x83715d);   // Sculpted mid-tone Zagros limestone rock
  const cBasaltCliff = new Color(0x4d5460); // Rugged dark slate-basalt steep cliff faces
  const cShadowCrag = new Color(0x475368);  // Cool shadow-ravine indigo-slate gullies
  const cSunlitCliff = new Color(0xa88f70); // Restrained warm sunlit ochre-limestone ridge catch-light
  const cCrest = new Color(0xe8e4db);       // Restrained crisp snow accents strictly on highest crests (y > 165)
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
        // Balanced quadratic spacing preserves crisp bank/city edge while giving dense vertex detail on mid & far ridges!
        const stretch = fracFromBank * (0.28 + 0.72 * fracFromBank);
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

    // Assign organic multi-scale anti-tiled Mediterranean meadow & geological Zagros mountain vertex colors per side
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
          const hXm = heights[idxXm]!;
          const hXp = heights[idxXp]!;
          const hZm = heights[idxZm]!;
          const hZp = heights[idxZp]!;
          const dxSpan = Math.max(1.0, Math.abs(pos[idxXp * 3]! - pos[idxXm * 3]!));
          const dzSpan = Math.max(1.0, Math.abs(pos[idxZp * 3 + 2]! - pos[idxZm * 3 + 2]!));
          const gx = (hXp - hXm) / dxSpan;
          const gz = (hZp - hZm) / dzSpan;
          const slope = Math.hypot(gx, gz);
          // 4-neighbor concavity: positive inside shadowed V-ravines/gullies, negative on sharp exposed arêtes!
          const concavity = 0.25 * (hXm + hXp + hZm + hZp) - y;
          // Multi-scale irregular strata noise + sedimentary bedding bands
          const rockNoise =
            valueNoise2D(x * 0.018 + 2.1, z * 0.018 - 1.4) * 0.12 +
            valueNoise2D(x * 0.045 - 3.2, z * 0.045 + 5.1) * 0.06;
          const elevPerturb = valueNoise2D(x * 0.0082, z * 0.0082) * 16.0 + rockNoise * 36.0;
          const strataBand = 0.5 + 0.5 * Math.sin((y + elevPerturb * 0.55) * 0.22);
          // Sun-facing directional aspect (sun sits SE `+X, +Z`)
          const sunAspect = (-gx * 0.72 - gz * 0.69) / Math.max(0.32, slope + 0.32);

          // 1. Deep olive-cypress lower slopes -> sunlit Mediterranean pine-maquis upper foothills
          const forestT = smoothstep(0.8, 22, y + elevPerturb * 0.25);
          tmp.copy(cValley).lerp(cForest, forestT);
          tmp.lerp(cUpperForest, smoothstep(14, 38, y + elevPerturb * 0.3) * (0.45 + 0.35 * strataBand));

          // 2. Warm weathered sandstone / ochre talus scree & sculpted mid-tone Zagros limestone
          const screeT = Math.max(
            smoothstep(0.24, 0.46, slope + rockNoise) * smoothstep(10, 32, y + elevPerturb * 0.4),
            smoothstep(28, 68, y + elevPerturb * 0.85) * 0.88,
          );
          tmp.lerp(cScree, screeT);

          const limeT = smoothstep(56, 118, y + elevPerturb * 0.8) * (0.55 + 0.35 * strataBand);
          tmp.lerp(cLimestone, limeT);

          // 3. Rugged dark slate-basalt steep cliff faces & sedimentary stratification bands
          const cliffT = Math.max(
            smoothstep(0.36, 0.64, slope + rockNoise * 1.15) * smoothstep(18, 46, y + elevPerturb * 0.35),
            smoothstep(84, 148, y + elevPerturb * 0.7) * (0.28 + 0.34 * (1.0 - strataBand)),
          );
          tmp.lerp(cBasaltCliff, Math.min(0.86, cliffT));

          // 4. Cool shadow-ravine indigo-slate crevices (incised gullies + shadow-facing back-slopes)
          const ravineT = smoothstep(0.35, 3.8, concavity) * smoothstep(16, 48, y);
          const shadowSideT = sunAspect < -0.06 ? Math.min(0.52, (-sunAspect - 0.06) * 0.72) : 0.0;
          tmp.lerp(cShadowCrag, Math.min(0.74, ravineT * 0.68 + shadowSideT * (0.35 + 0.65 * Math.max(screeT, cliffT))));

          // 5. Restrained warm sunlit ridge catch-light on sharp exposed SE-facing limestone arêtes (NEVER washed-out cream!)
          const ridgeCatch = smoothstep(-0.2, -2.6, concavity) * 0.32;
          if (sunAspect > 0.14 && (screeT > 0.25 || limeT > 0.25)) {
            tmp.lerp(cSunlitCliff, Math.min(0.36, (sunAspect - 0.14) * 0.42 + ridgeCatch * 0.5));
          }

          // 6. Restrained crisp alpine snow accents STRICTLY on the very highest crests (`y > 165`, never bleaching lower flanks or vertical cliffs!)
          if (y > 160) {
            const snowElevT = smoothstep(165, 206, y + elevPerturb * 0.28);
            const snowSlopeMask = 1.0 - smoothstep(0.55, 0.88, slope);
            const snowCreviceBoost = Math.max(0.0, Math.min(0.28, concavity * 0.12));
            tmp.lerp(cCrest, Math.min(0.76, snowElevT * (snowSlopeMask * 0.72 + snowCreviceBoost)));
          }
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
  geo.userData.surface=valleySurface(pos,colsPerSide,zCount);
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
  const plan = getActiveWorldPlan();
  if (plan.kind === "coastal") return coastalWaterfront(plan);
  const zMin = -1600;
  const zMax = 1600;
  const segs = 320;
  const qZMin = -54;
  const qZMax = 58;

  // 1. 3D tessellated fluid river water surface (`y = -0.58`) with 10 vertices across width & dense valley sampling for genuine 3D vertex wave swells!
  const waterY = -0.58;
  const buildWaterRibbon = (extraHalfWidth: number, y: number, uvScale: number): BufferGeometry => {
    const zSamples: number[] = [];
    for (let z = zMin; z < -420; z += 24) zSamples.push(z);
    for (let z = -420; z < 420; z += 4) zSamples.push(z);
    for (let z = 420; z <= zMax; z += 24) zSamples.push(z);
    if (zSamples[zSamples.length - 1] !== zMax) zSamples.push(zMax);

    const rows = zSamples.length;
    const uSteps = 9; // 10 vertices across channel width for smooth 3D multi-directional wave swells
    const cols = uSteps + 1;
    const vertCount = rows * cols;
    const pos = new Float32Array(vertCount * 3);
    const norm = new Float32Array(vertCount * 3);
    const uv = new Float32Array(vertCount * 2);
    const indices: number[] = [];

    for (let i = 0; i < rows; i++) {
      const z = zSamples[i]!;
      const f = (z - zMin) / (zMax - zMin);
      const cx = riverCenterX(z);
      const hw = riverHalfWidth(z) + extraHalfWidth;
      const vCoord = f * uvScale;
      for (let j = 0; j < cols; j++) {
        const u = j / uSteps;
        const vIdx = i * cols + j;
        pos[vIdx * 3] = cx + (u * 2 - 1) * hw;
        pos[vIdx * 3 + 1] = y;
        pos[vIdx * 3 + 2] = z;
        norm[vIdx * 3 + 1] = 1;
        uv[vIdx * 2] = u;
        uv[vIdx * 2 + 1] = vCoord;
      }
      if (i < rows - 1) {
        const rowA = i * cols;
        const rowB = (i + 1) * cols;
        for (let j = 0; j < uSteps; j++) {
          const a0 = rowA + j;
          const a1 = rowA + j + 1;
          const b0 = rowB + j;
          const b1 = rowB + j + 1;
          indices.push(a0, b0, a1, a1, b0, b1);
        }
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

function classicRoleStorySpec(role: BuildingRole, level: number): {
  stories: number;
  maxStories: number;
  roleTitle: string;
} {
  const lvl = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(level)));
  switch (role) {
    case "house": {
      const stories = Math.min(9, Math.max(1, lvl <= 2 ? lvl : lvl - 1));
      const roleTitle =
        lvl >= 10 ? "Grand Mid-Rise Mansion"
          : lvl >= 8 ? "Stepped Arcade Residence"
            : lvl >= 6 ? "Courtyard Apartment House"
              : lvl >= 4 ? "Atrium Insula"
                : lvl >= 2 ? "Townhouse"
                  : "Mudbrick Cottage";
      return { stories, maxStories: 9, roleTitle };
    }
    case "great house": {
      const stories = Math.min(9, Math.max(2, lvl <= 3 ? 2 : lvl - 1));
      const roleTitle =
        lvl >= 9 ? "Palatial Hanging-Garden Estate"
          : lvl >= 6 ? "Aristocratic Terraced Manor"
            : lvl >= 4 ? "Patrician Courtyard Villa"
              : "Great House";
      return { stories, maxStories: 9, roleTitle };
    }
    case "guild hall": {
      const stories = Math.min(10, Math.max(2, lvl));
      const roleTitle =
        lvl >= 9 ? "Grand Celestial Guild Exchange"
          : lvl >= 6 ? "Monumental Civic Basilica"
            : lvl >= 4 ? "Colonnaded Guild Hall"
              : "Guild Hall";
      return { stories, maxStories: 10, roleTitle };
    }
    case "bakery": {
      const stories = Math.min(6, Math.max(1, Math.ceil(lvl * 0.6)));
      const roleTitle = lvl >= 8 ? "Grand Windmill Bakehouse" : lvl >= 4 ? "Artisan Mill & Bakery" : "Bakery";
      return { stories, maxStories: 6, roleTitle };
    }
    case "weavery": {
      const stories = Math.min(6, Math.max(1, Math.ceil(lvl * 0.6)));
      const roleTitle = lvl >= 8 ? "Clerestory Silk Weavery" : lvl >= 4 ? "Watermill Loom Hall" : "Weavery";
      return { stories, maxStories: 6, roleTitle };
    }
    case "kiln": {
      const stories = Math.min(6, Math.max(1, Math.ceil(lvl * 0.6)));
      const roleTitle = lvl >= 8 ? "Master Ceramic Brickworks" : lvl >= 4 ? "Vaulted Brick Kiln" : "Kiln";
      return { stories, maxStories: 6, roleTitle };
    }
    case "joinery": {
      const stories = Math.min(6, Math.max(1, Math.ceil(lvl * 0.6)));
      const roleTitle = lvl >= 8 ? "Shipwright & Joinery Hall" : lvl >= 4 ? "Half-Timbered Joinery" : "Joinery";
      return { stories, maxStories: 6, roleTitle };
    }
    case "winery": {
      const stories = Math.min(6, Math.max(1, Math.ceil(lvl * 0.6)));
      const roleTitle = lvl >= 8 ? "Vineyard Palazzo & Alembic" : lvl >= 4 ? "Terraced Vineyard Cellar" : "Winery";
      return { stories, maxStories: 6, roleTitle };
    }
    case "farm": {
      const stories = Math.min(4, Math.max(1, Math.ceil(lvl * 0.4)));
      const roleTitle = lvl >= 7 ? "Grand Granary Harvest Estate" : lvl >= 4 ? "Terraced Grain Estate" : "Farm";
      return { stories, maxStories: 4, roleTitle };
    }
    case "flax field": {
      const stories = Math.min(4, Math.max(1, Math.ceil(lvl * 0.4)));
      const roleTitle = lvl >= 7 ? "Royal Linen Conservatory" : lvl >= 4 ? "Retting-Pool Flax Estate" : "Flax Field";
      return { stories, maxStories: 4, roleTitle };
    }
    case "clay pit": {
      const stories = Math.min(4, Math.max(1, Math.ceil(lvl * 0.4)));
      const roleTitle = lvl >= 7 ? "Terracotta Quarry Works" : lvl >= 4 ? "Terraced Clay Quarry" : "Clay Pit";
      return { stories, maxStories: 4, roleTitle };
    }
    case "woodlot": {
      const stories = Math.min(4, Math.max(1, Math.ceil(lvl * 0.4)));
      const roleTitle = lvl >= 7 ? "Timber Sawmill Manor" : lvl >= 4 ? "Cypress Grove & Sawmill" : "Woodlot";
      return { stories, maxStories: 4, roleTitle };
    }
  }
}

/** Shader field-grid rotation angle (matches `mat2(cos(a), -sin(a), sin(a), cos(a))` in `materials.ts`). */
export const PASTORAL_FIELD_SHADER_ANGLE = 0.314;
/** Exact Three.js Y-rotation aligning local `+X = (cos(yaw), -sin(yaw))` with the shader's inverse painted field `+X` axis (`0.0°` error!). */
export const PASTORAL_LANDMARK_YAW = -PASTORAL_FIELD_SHADER_ANGLE;

// Sample an upward roof triangle once per template. A parcel's bounding
// box can be centered over an open courtyard or over a gap between wings.
const roofSites = new WeakMap<BufferGeometry,{x:number;y:number;z:number;flat:boolean}|null>();
function roofSite(geo:BufferGeometry) {
  if(roofSites.has(geo))return roofSites.get(geo);
  const a=new Vector3(), b=new Vector3(), c=new Vector3(), n=new Vector3(), e=new Vector3();
  const positions=geo.getAttribute("position");
  let best=0, selected=null;
  for(let i=0;i<(geo.index?.count??positions.count);i+=3){
    a.fromBufferAttribute(positions,geo.index?.getX(i)??i);
    b.fromBufferAttribute(positions,geo.index?.getX(i+1)??i+1);
    c.fromBufferAttribute(positions,geo.index?.getX(i+2)??i+2);
    n.subVectors(b,a).cross(e.subVectors(c,a));
    // Strictly require a flat horizontal roof terrace (`normal.y >= 0.99`) with generous deck area (`>= 4.0` -> `|n| >= 8.0`).
    const nLen=n.length();
    if(nLen<8.0 || n.y<nLen*0.99)continue;
    const y=(a.y+b.y+c.y)/3, merit=n.y*Math.max(0,y);
    if(merit<=best)continue;
    best=merit;
    selected={x:(a.x+b.x+c.x)/3,y,z:(a.z+b.z+c.z)/3,flat:true};
  }
  roofSites.set(geo,selected);
  return selected;
}

export interface BuildingRoadFootprint {
  roofSite?: {x:number;y:number;z:number;flat:boolean};
  height?: number;
  guild?: {seat:number; top:number; tile:number};
  poolKey: string;
  x: number;
  z: number;
  yaw: number;
  halfW: number;
  halfD: number;
}

export interface HarborBerthAnchor {
  x: number;
  z: number;
  bankX: number;
  pierX: number;
  channelX: number;
  side: 1 | -1;
  yaw: number;
}

export interface HarborPharosAnchor {
  enabled: boolean;
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
  tier: number;
  poolKey: string;
}

export interface DistrictPlazaAnchor {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface CityArchitecture {
  group: Group;
  prepareLots(graph:CityRoadGraph,next:ResearchDayFrame,view:InfoView,metric:PolicyMetric):void;
  rebuild(graph: CityRoadGraph, frame: ResearchDayFrame, view: InfoView, policyMetric: PolicyMetric): boolean;
  applyView(view: InfoView, policyMetric: PolicyMetric): void;
  prepareSplitOverlay(view: InfoView, policyMetric: PolicyMetric): void;
  setSplitOverlayHalf(view: InfoView): void;
  /**
   * Survey plate visibility gate: keeps roofs, crowns, trees, Citadel and Harbor intact;
   * hides only street decor, barges, harbor props and Act-II glow rings.
   */
  setStageVisibility(hideDecor: boolean, uStage: number): void;
  /** Switches Policies brass district shade between Light and Dark survey plate palettes (§4.4). */
  setPlateTheme?(theme: "light" | "dark"): void;
  /** Pure structural signature for a day frame so scrub preview can skip `rebuild()` when structure is unchanged (§6.2). */
  getStructureSignature?(graph: CityRoadGraph, frame: ResearchDayFrame): string;
  setBuildingQuality(quality:BuildingQuality):void;
  setLodAltitude(altitude: number): void;
  /** Forces full street-level LOD with zero downgrade/silhouette pop (e.g. `cinema_4k` tier). */
  setLodForceMax?(forceMax: boolean): void;
  getLodForceMax?(): boolean;
  /** Optional focus-dimming hook for Custom Filter & Agent Dossier spotlighting. */
  setFocusSeats?(seats: ReadonlySet<string> | null, dim?: number): void;
  setCameraFocus(focusX: number, focusZ: number): void;
  prepareParcels(camera: Camera, enabled: boolean, shadow: boolean, columns?:ReadonlyMap<string,unknown>): void;
  getLodStats(): ArchitectureLodStats;
  /** Lazy-boot proof stats: materialized pools vs registered specs + compiled L4–L10 high-tier bundles. */
  getMaterializedPoolStats?(): { materializedPools: number; registeredSpecs: number; materializedHighTiers: number };
  /** Dynamically loads the Classic L4–L10 high-tier asset chunk on demand (keeps boot chunk lean). */
  ensureHighTiersReady?(): Promise<void>;
  isHighTiersLoading?(): boolean;
  setOnHighTiersLoaded?(cb: () => void): void;
  setShowAgentPawns(show: boolean): void;
  setTradeProducerGood(good: TradeProducerGood): void;
  setRouteContext(next: {
    tradeGood?: string;
    selectedSeat: string | null;
    cartFilter: "all" | "policy" | "hand";
    signalFilter: "all" | "direct" | "market";
  }): void;
  getAgentPawnPositions(): Map<string, { x: number; y: number; z: number }>;
  getQuarterBlockPlacements(): ReadonlyArray<{ x: number; z: number; halfW: number; halfD: number; yaw: number }>;
  scoreSites():Map<string,Site>;
  drawWithColumns(seats:ReadonlyMap<string,unknown>,draw:()=>void):void;
  districtPigment(seat:number,view:InfoView):number;
  getBuildingRoadFootprints(): ReadonlyArray<BuildingRoadFootprint>;
  getEconomicBuildingAnchors(): ReadonlyArray<EconomicBuildingAnchor>;
  setSelectedBuilding(building: SelectedBuilding | null): void;
  /** Returns the latest re-resolved `SelectedBuilding` after a rebuild / level-preview change (or `null` if gone). */
  getResolvedSelectedBuilding(): SelectedBuilding | null;
  /** Suppresses selection & hover ground outlines cleanly in Photo Mode while preserving underlying selection state. */
  setHighlightsHidden(hidden: boolean): void;
  /** Returns true (once) when newly risen buildings or morph animations settled to full height and directional shadows should refresh. */
  consumeShadowRefresh(): boolean;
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
  /** Viewer render-distance multiplier (`near=0.65`, `balanced=1.0`, `far=1.55`, `ultra=2.45`; default `1.0`). Scales LOD altitude thresholds & street detail radius. */
  setRenderDistanceMultiplier(mult: number): void;
  getRenderDistanceMultiplier(): number;
  /** Live world positions of civic fountains & market stalls (living-city fountain mist & festival pennants). */
  getDecorAnchors(): {
    fountains: ReadonlyArray<{ x: number; y: number; z: number }>;
    markets: ReadonlyArray<{ x: number; y: number; z: number; yaw: number }>;
  };
  /** Clean bridge-clear river-tangent Harbor berth anchor for GTA-style docking trade ships (`harbor-ships.ts`). */
  getHarborBerthAnchor(): HarborBerthAnchor;
  /** Lockstep world position of the Harbor Pharos lantern chamber (`enabled=false` below `harborL7`). */
  getHarborPharosWorldPos(): HarborPharosAnchor;
  /** Read-only list of Order-of-Magnitude Wonders currently standing in the 3D city (Sprint 8 Phase 0 seam). */
  getPlacedWonders(): readonly PlacedWonderInfo[];
  /** Developed urban perimeter bounding box & radius (encompassing city blocks & integrated civic Wonders, ready for Roman City Walls). */
  getUrbanBounds(): { minX: number; maxX: number; minZ: number; maxZ: number; centerX: number; centerZ: number; radius: number };
  /** True when the grand civic Roman Theatre occupies the East Royal Forum esplanade (clears East wing pool/beds in `riverfront.ts`). */
  hasForumTheatre(): boolean;
  /** Per-seat district plaza anchors for real 3D programmatic robot characters + sleeping beds (`agent-characters-3d.ts`). */
  getDistrictPlazaAnchors(): Map<string, DistrictPlazaAnchor>;
  /** Active Act II compounding kiln smokestack world tips for surging living-city smoke plumes. */
  getAct2StackAnchors(): ReadonlyArray<{ x: number; y: number; z: number }>;
  /** Diagnostic summary of active Act II industrial annex count, discovered slots & mean stack vertical scale. */
  getAct2AnnexStats(): { activeCount: number; totalSlots: number; meanStackScaleY: number };
  /** Aggregate bounds of constructed OpenEridu procedural skyscrapers (for Skyline camera preset & shadow/far auto-expansion). */
  getSkylineBounds(): {
    towerCount: number;
    maxHeight: number;
    centerX: number;
    centerZ: number;
    spanRadius: number;
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
  };
  /** Suppresses legacy `agentMeeple` cone and/or legacy `act2BargeBodyMesh` when upgraded external 3D systems are mounted. */
  setExternalSystems(opts: { agentCharacters?: boolean; harborShips?: boolean }): void;
  /** Switch active Sumer-Steampunk modular architectural style (`bastion_fort` | `rotunda_arcade` | `samarra_spiral` | `aqueduct_conservatory`). */
  setArchitecturalStyle(style: ArchitecturalStyleId): void;
  /** Interactive L1..L10 progression explorer override (`null` = live run levels). */
  setLevelPreviewOverride(level: number | null): void;
  /** Interactive cross-style modular stacker (`null` = uniform style across base/body/crown). */
  setCrossStyleStack(stack: CrossStyleStack | null): void;
  /** Tactile warm brass hover ground-halo snapped cleanly beneath hovered buildings/castles. */
  setHoveredBuilding(building: SelectedBuilding | null): void;
  getActiveArchitecturalStyle(): ArchitecturalStyleId;
  getCrossStyleStack(): CrossStyleStack | null;
  getLevelPreviewOverride(): number | null;
  /** World-space Y height of the central Castle crown (for unclipped floating nameplate positioning). */
  getCastleCrownY(): number;
  /** World-space Y height of the Harbor Pharos lighthouse crown (for unclipped Harbor beacon nameplate). */
  getHarborCrownY(): number;
  /** Rooftop steam-vent world anchors on L4+ kilns/bakeries & L7+ Sumer-Steampunk mid-rises. */
  getSteampunkSteamAnchors(): ReadonlyArray<{ x: number; y: number; z: number }>;
  dispose(): void;
}

export function createCityArchitecture(
  mats: ObservatoryMaterials,
  assets: AssetRegistry,
): CityArchitecture {
  const group = new Group();
  group.name = "ObservatoryArchitectureR10";
  // §6.2: Static container sits permanently at world origin; disable per-frame matrix recomputation.
  group.matrixAutoUpdate = false;
  group.updateMatrix();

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
  // Compose with the shared terrain program. Fade cultivation independently of
  // the city-radius uniform so the apron never migrates as the timeline moves.
  const ploughed = {value:1};
  const terrainCompile = terrainMat.onBeforeCompile;
  terrainMat.onBeforeCompile = function(shader,renderer) {
    terrainCompile.call(this,shader,renderer);
    shader.uniforms.uPloughed = ploughed;
    shader.fragmentShader = "uniform float uPloughed;\n" + shader.fragmentShader.replace(
      "float agroMask = agroRadial", "float agroMask = uPloughed * agroRadial");
  };
  const riverBankMat = matAny.riverBankMat ?? mats.roadDirtMat;
  const quayWallMat = matAny.quayWallMat ?? mats.courtyardStoneMat;
  const plinthMat = matAny.roadPlinthMat ?? mats.plasterWallMat;
  const rockPoolMat = matAny.rockMat ?? mats.assetBodyMat;
  // Both outcrop pools carry baked crevice shading. Configure their shared
  // limestone material once, before the first draw, including the aqueduct rocks.
  if (matAny.rockMat && matAny.rockMat !== mats.assetBodyMat) {
    matAny.rockMat.vertexColors = true;
  }

  // ---------------------------------------------------------------- 1. Sculpted Flat-Valley & Distant Limestone Mountain Ridges (ZERO Clipping!)
  let plate = getActiveWorldPlan();
  if (plate.kind === "coastal") mats.setCoastalWater?.(plate);
  let lastValleyExtent = plate.kind === "coastal" ? plate.R : 220;
  let builtFootprint = 0;
  let valleyGeo = buildSculptedValleyGeometry(lastValleyExtent);
  const valleyMesh = new Mesh(valleyGeo, terrainMat);
  valleyMesh.name = "ValleyFloor";
  valleyMesh.position.y = 0.0;
  // The layered meadow shader is expensive. Shade only visible ground.
  valleyMesh.renderOrder = 90;
  valleyMesh.receiveShadow = true;
  valleyMesh.matrixAutoUpdate = false;
  valleyMesh.updateMatrix();
  group.add(valleyMesh);

  let riverGeos = buildRiverAndQuayGeometries();
  const riverBankMesh = new Mesh(riverGeos.banks, riverBankMat);
  riverBankMesh.receiveShadow = true;
  riverBankMesh.matrixAutoUpdate = false;
  riverBankMesh.updateMatrix();
  group.add(riverBankMesh);

  const riverWaterMesh = new Mesh(riverGeos.water, mats.riverWaterMat);
  riverWaterMesh.receiveShadow = true;
  riverWaterMesh.matrixAutoUpdate = false;
  riverWaterMesh.updateMatrix();
  group.add(riverWaterMesh);

  const quayWallMesh = new Mesh(riverGeos.quays, quayWallMat);
  quayWallMesh.receiveShadow = true;
  quayWallMesh.castShadow = false;
  quayWallMesh.matrixAutoUpdate = false;
  quayWallMesh.updateMatrix();
  quayWallMesh.visible = false; // Hidden until a real run loads -> pristine continuous natural river on broken-run screen!
  group.add(quayWallMesh);

  // ---------------------------------------------------------------- 2. Dressed-Stone Civic Plazas & Voronoi Urban Block Footprints
  const guildPlazaGeo = makeWorldTiledBox(1.0, 0.08, 1.0, 0.22);
  guildPlazaGeo.translate(0, 0.04, 0);
  const guildPlazaMesh = new InstancedMesh(guildPlazaGeo, mats.courtyardStoneMat, MAX_AGENTS + 4);
  guildPlazaMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  guildPlazaMesh.receiveShadow = true;
  guildPlazaMesh.frustumCulled = false;
  guildPlazaMesh.count = 0;
  guildPlazaMesh.visible = false;
  group.add(guildPlazaMesh);

  let castlePlazaGeo = buildCastleForumGeometry();
  let lastCastleForumKey = "";
  const castlePlazaMesh = new Mesh(castlePlazaGeo, mats.courtyardStoneMat);
  castlePlazaMesh.receiveShadow = true;
  castlePlazaMesh.visible = false; // Hidden until a real run loads -> zero forum stub peeking under broken-run modal!
  group.add(castlePlazaMesh);

  // Solid Stone River Pier Footings (grounds every bridge abutment & Harbor pier cleanly into the `y = -0.68` sunken river!)
  const bridgePierGeo = makeWorldTiledBox(1.0, 1.0, 1.0, 0.25);
  // Four supports per crossing, plus the single harbor apron.
  const bridgePierCapacity = 4 * 64 + 1;
  const bridgePierMesh = new InstancedMesh(bridgePierGeo, quayWallMat, bridgePierCapacity);
  bridgePierMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  bridgePierMesh.castShadow = false;
  bridgePierMesh.receiveShadow = true;
  bridgePierMesh.frustumCulled = false;
  bridgePierMesh.count = 0;
  bridgePierMesh.visible = false;
  group.add(bridgePierMesh);

  // Continuous Submerged Timber Wharf Pilings descending from Harbor dock (`y = +0.19`) deep into the riverbed (`y = -1.66` beneath `-0.58` waterline!)
  const harborPilingGeo = new CylinderGeometry(0.19, 0.21, 1.85, 6);
  const harborPilingCapacity = 256;
  const harborPilingMesh = new InstancedMesh(harborPilingGeo, mats.timberMat, harborPilingCapacity);
  harborPilingMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  harborPilingMesh.castShadow = false;
  harborPilingMesh.receiveShadow = true;
  harborPilingMesh.frustumCulled = false;
  harborPilingMesh.count = 0;
  harborPilingMesh.visible = false;
  group.add(harborPilingMesh);

  // Extended Timber Wharf Deck, Mooring Bollards, Timber Cargo Crane & Dockside Amphora/Crate Dressing
  const harborDeckGeo = new BoxGeometry(1, 0.22, 1);
  const harborDeckMesh = new InstancedMesh(harborDeckGeo, mats.timberMat, 32);
  harborDeckMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  harborDeckMesh.castShadow = true;
  harborDeckMesh.receiveShadow = true;
  harborDeckMesh.frustumCulled = false;
  harborDeckMesh.count = 0;
  harborDeckMesh.visible = false;
  group.add(harborDeckMesh);

  const harborBollardGeo = new CylinderGeometry(0.16, 0.22, 0.62, 8);
  const harborBollardCapacity = 96;
  const harborBollardMesh = new InstancedMesh(harborBollardGeo, mats.dressedStoneMat ?? mats.rockMat, harborBollardCapacity);
  harborBollardMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  harborBollardMesh.castShadow = true;
  harborBollardMesh.receiveShadow = true;
  harborBollardMesh.frustumCulled = false;
  harborBollardMesh.count = 0;
  harborBollardMesh.visible = false;
  group.add(harborBollardMesh);

  const harborCraneGeo = new BoxGeometry(1, 1, 1);
  const harborCraneMesh = new InstancedMesh(harborCraneGeo, mats.timberMat, 14);
  harborCraneMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  harborCraneMesh.castShadow = true;
  harborCraneMesh.receiveShadow = true;
  harborCraneMesh.frustumCulled = false;
  harborCraneMesh.count = 0;
  harborCraneMesh.visible = false;
  group.add(harborCraneMesh);

  const harborAmphoraGeo = new CylinderGeometry(0.14, 0.24, 0.72, 7);
  const harborAmphoraMesh = new InstancedMesh(harborAmphoraGeo, mats.weatheredBrickMat ?? mats.brickStoneMat, 18);
  harborAmphoraMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  harborAmphoraMesh.castShadow = false;
  harborAmphoraMesh.receiveShadow = true;
  harborAmphoraMesh.frustumCulled = false;
  harborAmphoraMesh.count = 0;
  harborAmphoraMesh.visible = false;
  group.add(harborAmphoraMesh);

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
  let activeBuildingQuality: BuildingQuality | undefined;
  let classicHighTiers: ClassicHighTierRegistry | null = null;
  let classicHighTierMod: typeof import("./assets/classic-tiers") | null = null;
  let classicHighTiersPromise: Promise<void> | null = null;
  let classicHighTiersLoading = false;
  let onHighTiersLoadedCb: (() => void) | null = null;
  const ensureClassicHighTiersLoaded = (): Promise<void> => {
    if (classicHighTiers) return Promise.resolve();
    if (classicHighTiersPromise) return classicHighTiersPromise;
    classicHighTiersLoading = true;
    classicHighTiersPromise = import("./assets/classic-tiers")
      .then((mod) => {
        classicHighTierMod = mod;
        classicHighTiers = mod.createClassicHighTierRegistry();
        classicHighTiersLoading = false;
        lastStructureKey = "";
        if (cachedGraph && cachedFrame) {
          rebuild(cachedGraph, cachedFrame, activeView, cachedMetric);
          if (stageHideDecorActive) {
            setStageVisibility(true, stageLastU);
          }
        }
        onHighTiersLoadedCb?.();
      })
      .catch(() => {
        classicHighTiersLoading = false;
        classicHighTiersPromise = null;
      });
    return classicHighTiersPromise;
  };
  const buildingMorphGroup = new Group();
  buildingMorphGroup.name = "ClassicBuildingMorphGroup";
  group.add(buildingMorphGroup);

  const flatBodyMat = mats.assetBodyFlatMat ?? mats.assetBodyMat;
  const flatRoofMat = mats.assetRoofFlatMat ?? mats.assetRoofMat;
  const FLATTENABLE_POOL_KEYS = new Set<string>([
    "houseL1", "houseL2", "houseL3", "houseL4",
    "houseL5", "houseL6", "houseL7", "houseL8", "houseL9", "houseL10", "houseL11", "houseL12",
    "greatHouse",
    "greatHouseL4", "greatHouseL5", "greatHouseL6", "greatHouseL7", "greatHouseL8", "greatHouseL9", "greatHouseL10", "greatHouseL11", "greatHouseL12",
    "urbanRowHouses", "urbanMarketArcade", "imperialRowInsula",
    "urbanQuarterBlock", "imperialQuarterBlock",
    "urbanMidriseBlockL6", "urbanMidriseBlockL8", "urbanMidriseBlockL10",
    "farmL1", "farmL2", "farmL3", "farmL4", "farmL5", "farmL6", "farmL7", "farmL8", "farmL9", "farmL10",
    "flaxFieldL1", "flaxFieldL2", "flaxFieldL3", "flaxFieldL4", "flaxFieldL5", "flaxFieldL6", "flaxFieldL7", "flaxFieldL8", "flaxFieldL9", "flaxFieldL10",
    "ruralEdgeFarmL1", "ruralEdgeFarmL2", "ruralEdgeFarmL3",
    "ruralEdgeFlaxL1", "ruralEdgeFlaxL2", "ruralEdgeFlaxL3",
    "clayPitL1", "clayPitL2", "clayPitL3", "clayPitL4", "clayPitL5", "clayPitL6", "clayPitL7", "clayPitL8", "clayPitL9", "clayPitL10",
    "woodlotL1", "woodlotL2", "woodlotL3", "woodlotL4", "woodlotL5", "woodlotL6", "woodlotL7", "woodlotL8", "woodlotL9", "woodlotL10",
    "decorParkGarden", "decorFountainPlaza", "decorGazebo", "decorStatuePlinth", "decorMarketStall",
    "ruralOrchardPlot", "ruralWheatPatch",
  ]);

  // Round 34 GPU perf: `3×3` tight spatial bucketing on the 2 heaviest urban block pools + `2×2` on secondary urban pools!
  // Keeps Street >= 48–50 FPS via per-bucket `>75u` distant LOD swap while saving ~20 Region/District draws!
  const SPLIT_GRID_3X3_POOLS = new Set<string>([
    "imperialQuarterBlock",
    "urbanRowHouses",
    "houseL4",
    "imperialRowInsula",
  ]);
  const SPLIT_GRID_POOLS = new Set<string>([
    "houseL4",
    "houseL5",
    "houseL6",
    "houseL7",
    "houseL8",
    "houseL9",
    "houseL10",
    "houseL11",
    "houseL12",
    "urbanRowHouses",
    "urbanMarketArcade",
    "imperialRowInsula",
    "urbanQuarterBlock",
    "imperialQuarterBlock",
    "urbanMidriseBlockL6",
    "urbanMidriseBlockL8",
    "urbanMidriseBlockL10",
  ]);
  // Purely decorative micro-pools hidden on survey plate lenses & Right Split pane (trees stay visible per §1.2!)
  const WHITEOUT_HIDDEN_DECOR_POOLS = new Set<string>([
    "decorParkGarden",
    "decorFountainPlaza",
    "decorGazebo",
    "decorStatuePlinth",
    "decorStreetLamp",
    "decorMarketStall",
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
    mats.registerEnvMaterial?.(mat);
    producerMats[good] = mat;
  }

  // Unique per-surface PBR material routing (ZERO bricks on trees, wood, plaster, stone, carts, or roofs!)
  type PoolSurfaceKind = "universal" | "foliage" | "reeds" | "plaster" | "timber" | "stone" | "brick" | "rock";
  const resolvePoolSurfaceMat = (surface: PoolSurfaceKind, flatten: boolean): Material => {
    const m = mats as ObservatoryMaterials & {
      assetFoliageMat?: Material;
      assetFoliageFlatMat?: Material;
      assetReedsSwayMat?: Material;
      assetPlasterMat?: Material;
      assetPlasterFlatMat?: Material;
      assetTimberMat?: Material;
      assetTimberFlatMat?: Material;
      assetStoneMat?: Material;
      assetStoneFlatMat?: Material;
      assetBrickMat?: Material;
      assetBrickFlatMat?: Material;
    };
    switch (surface) {
      case "reeds":
        return m.assetReedsSwayMat ?? m.assetFoliageMat ?? mats.assetBodyMat;
      case "foliage":
        return flatten ? (m.assetFoliageFlatMat ?? flatBodyMat) : (m.assetFoliageMat ?? mats.assetBodyMat);
      case "plaster":
        return flatten ? (m.assetPlasterFlatMat ?? flatBodyMat) : (m.assetPlasterMat ?? mats.assetBodyMat);
      case "timber":
        return flatten ? (m.assetTimberFlatMat ?? flatBodyMat) : (m.assetTimberMat ?? mats.assetBodyMat);
      case "stone":
        return flatten ? (m.assetStoneFlatMat ?? flatBodyMat) : (m.assetStoneMat ?? mats.assetBodyMat);
      case "brick":
        return flatten ? (m.assetBrickFlatMat ?? flatBodyMat) : (m.assetBrickMat ?? mats.assetBodyMat);
      case "rock":
        return rockPoolMat;
      default:
        return flatten ? flatBodyMat : mats.assetBodyMat;
    }
  };

  interface PoolSpec {
    key: string;
    getBundle: () => AssetBundle;
    capacity: number;
    lodCategory: LodCategory;
    castShadow: boolean;
    receiveShadow: boolean;
    clickable: boolean;
    surface: PoolSurfaceKind;
    roofMatOverride?: Material;
    roofDepthMatOverride?: Material;
    isHighTier?: boolean;
  }
  const poolSpecs = new Map<string, PoolSpec>();

  const registerPoolSpec = (
    key: string,
    getBundle: () => AssetBundle,
    capacity: number,
    lodCategory: LodCategory,
    castShadow = true,
    receiveShadow = true,
    clickable = true,
    surface: PoolSurfaceKind = "universal",
    roofMatOverride?: Material,
    roofDepthMatOverride?: Material,
    isHighTier = false,
  ): void => {
    poolSpecs.set(key, {
      key,
      getBundle,
      capacity,
      lodCategory,
      castShadow,
      receiveShadow,
      clickable,
      surface,
      roofMatOverride,
      roofDepthMatOverride,
      isHighTier,
    });
  };

  const CLASSIC_HIGH_TIER_FALLBACK = (key: string): string => {
    if (key.startsWith("houseL")) return "houseL4";
    if (key.startsWith("greatHouseL")) return "greatHouse";
    if (key.startsWith("guildHallL")) return "guildHallL3";
    if (key.startsWith("castleL")) return "castleL3";
    if (key.startsWith("urbanMidriseBlock")) return "urbanQuarterBlock";
    if (key.startsWith("harborL")) return "harbor";
    const m = /^([a-zA-Z]+)L\d+$/.exec(key);
    if (m) return `${m[1]}L3`;
    return "houseL4";
  };

  const ensurePool = (key: string): AssetPool | undefined => {
    const existing = pools.get(key);
    if (existing) return existing;
    const spec = poolSpecs.get(key);
    if (!spec) return undefined;
    if (spec.isHighTier && !classicHighTiers) {
      void ensureClassicHighTiersLoaded();
      const fbKey = CLASSIC_HIGH_TIER_FALLBACK(key);
      if (fbKey !== key) return ensurePool(fbKey);
      return undefined;
    }
    const bundle = spec.getBundle();
    const shaderFlattens = spec.surface !== "rock" && FLATTENABLE_POOL_KEYS.has(key) && Boolean(mats.assetBodyFlatMat);
    const gridDim: 1 | 2 | 3 = SPLIT_GRID_3X3_POOLS.has(key) ? 3 : SPLIT_GRID_POOLS.has(key) ? 2 : 1;
    const effectiveShadow = spec.castShadow && !NO_SHADOW_SMALL_POOLS.has(key);
    const prodGood = goodForPoolKey(key);
    const producerMat = prodGood ? producerMats[prodGood] : mats.policyHeatMat;
    const pool = new AssetPool(
      key,
      bundle,
      resolvePoolSurfaceMat(spec.surface, shaderFlattens),
      spec.roofMatOverride ?? (shaderFlattens ? flatRoofMat : mats.assetRoofMat),
      producerMat,
      spec.capacity,
      spec.lodCategory,
      effectiveShadow,
      spec.receiveShadow,
      spec.clickable,
      shaderFlattens,
      gridDim,
      spec.roofDepthMatOverride,
    );
    if (activeBuildingQuality) pool.quality = activeBuildingQuality;
    const isMorphableBuildingPool =
      (spec.lodCategory === "building" || spec.lodCategory === "landmark" || spec.lodCategory === "macro_landmark") &&
      key !== "bridgeArch" &&
      !key.startsWith("decorAqueduct") &&
      !key.startsWith("macroAqueduct");
    if (spec.lodCategory === "building" && !spec.roofMatOverride) pool.districtMasonry = mats.districtMasonry;
    pool.addTo(isMorphableBuildingPool ? buildingMorphGroup : group);
    pools.set(key, pool);
    if (stageHideDecorActive) {
      applyStageVisibilityToPool(pool, true);
    }
    if (spec.clickable) clickablePools.push(pool);
    return pool;
  };

  // Residential & Civic — hand-troweled Mediterranean lime stucco (`plaster`), ZERO brick grid seams!
  registerPoolSpec("houseL1", () => assets.houseL1, MAX_AGENTS * 24, "building", true, true, true, "plaster");
  registerPoolSpec("houseL2", () => assets.houseL2, MAX_AGENTS * 24, "building", true, true, true, "plaster");
  registerPoolSpec("houseL3", () => assets.houseL3, MAX_AGENTS * 28, "building", true, true, true, "plaster");
  registerPoolSpec("houseL4", () => assets.houseL4, MAX_AGENTS * 32, "building", true, true, true, "plaster");
  registerPoolSpec("greatHouse", () => assets.greatHouse, MAX_AGENTS * 6, "building", true, true, true, "plaster");
  if ("urbanRowHouses" in assetsAny) {
    registerPoolSpec("urbanRowHouses", () => assetsAny.urbanRowHouses!, MAX_AGENTS * 32, "building", true, true, true, "plaster");
  }
  if ("urbanMarketArcade" in assetsAny) {
    registerPoolSpec("urbanMarketArcade", () => assetsAny.urbanMarketArcade!, MAX_AGENTS * 28, "building", true, true, true, "plaster");
  }
  if ("imperialRowInsula" in assetsAny) {
    registerPoolSpec("imperialRowInsula", () => assetsAny.imperialRowInsula!, MAX_AGENTS * 24, "building", true, true, true, "plaster");
  }
  if ("urbanQuarterBlock" in assetsAny) {
    registerPoolSpec("urbanQuarterBlock", () => assetsAny.urbanQuarterBlock!, MAX_AGENTS * 18, "building", true, true, true, "plaster");
  }
  if ("imperialQuarterBlock" in assetsAny) {
    registerPoolSpec("imperialQuarterBlock", () => assetsAny.imperialQuarterBlock!, MAX_AGENTS * 14, "building", true, true, true, "plaster");
  }
  registerPoolSpec("guildHallL1", () => assets.guildHallL1, MAX_AGENTS * 3, "landmark", true, true, true, "stone");
  registerPoolSpec("guildHallL2", () => assets.guildHallL2, MAX_AGENTS * 3, "landmark", true, true, true, "stone");
  registerPoolSpec("guildHallL3", () => assets.guildHallL3, MAX_AGENTS * 4, "landmark", true, true, true, "stone");

  // Tier 3 (×100) Classical Megacomplex Pools
  registerPoolSpec("megaResidential", () => assetsAny.megaResidential ?? assets.greatHouse, MAX_AGENTS * 6, "landmark", true, true, true, "plaster");
  registerPoolSpec("megaWorkshop", () => assetsAny.megaWorkshop ?? assets.kilnL3, MAX_AGENTS * 6, "landmark", true, true, true, "brick");
  registerPoolSpec("megaExtractor", () => assetsAny.megaExtractor ?? assets.farmL3, MAX_AGENTS * 6, "landmark", true, true, true, "universal");
  registerPoolSpec("megaGuild", () => assetsAny.megaGuild ?? assets.guildHallL3, MAX_AGENTS * 4, "landmark", true, true, true, "stone");

  // Tier 4 (×500) & Tier 5 (×1,000+ Sovereign Apex) Sumerpunk Landmarks (carved dressed stone / weathered kiln brick!)
  registerPoolSpec("citadelResidential", () => assetsAny.citadelResidential ?? assetsAny.megaResidential ?? assets.greatHouse, MAX_AGENTS * 3, "macro_landmark", true, true, true, "plaster");
  registerPoolSpec("citadelWorkshop", () => assetsAny.citadelWorkshop ?? assetsAny.megaWorkshop ?? assets.kilnL3, MAX_AGENTS * 3, "macro_landmark", true, true, true, "brick");
  registerPoolSpec("citadelExtractor", () => assetsAny.citadelExtractor ?? assetsAny.megaExtractor ?? assets.farmL3, MAX_AGENTS * 3, "macro_landmark", true, true, true, "universal");
  registerPoolSpec("citadelGuild", () => assetsAny.citadelGuild ?? assetsAny.megaGuild ?? assets.guildHallL3, MAX_AGENTS * 3, "macro_landmark", true, true, true, "stone");
  registerPoolSpec("apexZiggurat", () => assetsAny.apexZiggurat ?? assetsAny.megaGuild ?? assets.guildHallL3, MAX_AGENTS * 2, "macro_landmark", true, true, true, "stone");

  // 5 Workshops (L1 / L2 / L3) — brick EXCLUSIVELY on kilns & bakeries, cedar timber on joineries, lime plaster on weaveries & wineries!
  for (const base of ["bakery", "weavery", "kiln", "joinery", "winery"] as const) {
    const surf: PoolSurfaceKind =
      base === "kiln" || base === "bakery" ? "brick" : base === "joinery" ? "timber" : "plaster";
    registerPoolSpec(`${base}L1`, () => assets[`${base}L1`], MAX_AGENTS * 6, "building", true, true, true, surf);
    registerPoolSpec(`${base}L2`, () => assets[`${base}L2`], MAX_AGENTS * 6, "building", true, true, true, surf);
    registerPoolSpec(`${base}L3`, () => assets[`${base}L3`], MAX_AGENTS * 10, "building", true, true, true, surf);
  }

  // 4 Extractors (L1 / L2 / L3) — timber on woodlots, weathered clay brick on clay pits, clean universal earth on farms & flax!
  for (const base of ["farm", "flaxField", "clayPit", "woodlot"] as const) {
    const casts = base === "woodlot";
    const surf: PoolSurfaceKind = base === "woodlot" ? "timber" : base === "clayPit" ? "brick" : "universal";
    registerPoolSpec(`${base}L1`, () => assets[`${base}L1`], MAX_AGENTS * 5, "building", casts, true, true, surf);
    registerPoolSpec(`${base}L2`, () => assets[`${base}L2`], MAX_AGENTS * 5, "building", casts, true, true, surf);
    registerPoolSpec(`${base}L3`, () => assets[`${base}L3`], MAX_AGENTS * 8, "building", casts, true, true, surf);
  }

  // Settlement Core & Monuments — carved Mesopotamian dressed stone on Castle/monuments/bridges/aqueducts, cedar timber on Harbor!
  registerPoolSpec("castle", () => assets.castle, 2, "macro_landmark", true, true, true, "stone");
  registerPoolSpec("castleL3", () => assetsAny.castleL3 ?? assets.castle, 2, "macro_landmark", true, true, true, "stone");
  registerPoolSpec("harbor", () => assets.harbor, 2, "landmark", true, true, true, "stone");

  // 96 Individually Handcrafted Classic ERiDU L4–L10 High-Tier Asset Pools (100% lazy async chunk — ZERO boot JS!)
  for (const lvl of [5, 6, 7, 8, 9, 10] as const) {
    const k = `houseL${lvl}` as ClassicHighTierKey;
    registerPoolSpec(k, () => classicHighTiers![k], MAX_AGENTS * 18, "building", true, true, true, "plaster", undefined, undefined, true);
  }
  for (const lvl of [4, 5, 6, 7, 8, 9, 10] as const) {
    const ghKey = `greatHouseL${lvl}` as ClassicHighTierKey;
    registerPoolSpec(ghKey, () => classicHighTiers![ghKey], MAX_AGENTS * 5, "building", true, true, true, "plaster", undefined, undefined, true);
    const guildKey = `guildHallL${lvl}` as ClassicHighTierKey;
    registerPoolSpec(guildKey, () => classicHighTiers![guildKey], MAX_AGENTS * 4, "landmark", true, true, true, "stone", undefined, undefined, true);
    const castleKey = `castleL${lvl}` as ClassicHighTierKey;
    registerPoolSpec(castleKey, () => classicHighTiers![castleKey], 2, "macro_landmark", true, true, true, "stone", undefined, undefined, true);
  }
  for (const blockKey of ["urbanMidriseBlockL6", "urbanMidriseBlockL8", "urbanMidriseBlockL10"] as const) {
    registerPoolSpec(blockKey, () => classicHighTiers![blockKey], MAX_AGENTS * 16, "building", true, true, true, "plaster", undefined, undefined, true);
  }
  for (const base of ["bakery", "weavery", "kiln", "joinery", "winery"] as const) {
    const surf: PoolSurfaceKind =
      base === "kiln" || base === "bakery" ? "brick" : base === "joinery" ? "timber" : "plaster";
    for (const lvl of [4, 5, 6, 7, 8, 9, 10] as const) {
      const k = `${base}L${lvl}` as ClassicHighTierKey;
      registerPoolSpec(k, () => classicHighTiers![k], MAX_AGENTS * 8, "building", true, true, true, surf, undefined, undefined, true);
    }
  }
  for (const base of ["farm", "flaxField", "clayPit", "woodlot"] as const) {
    const surf: PoolSurfaceKind = base === "woodlot" ? "timber" : base === "clayPit" ? "brick" : "universal";
    for (const lvl of [4, 5, 6, 7, 8, 9, 10] as const) {
      const k = `${base}L${lvl}` as ClassicHighTierKey;
      registerPoolSpec(k, () => classicHighTiers![k], MAX_AGENTS * 6, "building", true, true, true, surf, undefined, undefined, true);
    }
  }
  for (const harborKey of ["harborL4", "harborL7", "harborL10"] as const) {
    registerPoolSpec(harborKey, () => classicHighTiers![harborKey], 2, "macro_landmark", true, true, true, "stone", undefined, undefined, true);
  }
  // Phase 0 L11–L12 fallback pool specs (cleanly alias to L10 until Set A–D ship dedicated L11–L12 bundles)
  const optTier = (key: string, fallbackKey: ClassicHighTierKey) =>
    (classicHighTiers as Record<string, AssetBundle>)[key] ?? classicHighTiers![fallbackKey];
  for (const lvl of [11, 12] as const) {
    registerPoolSpec(`houseL${lvl}`, () => optTier(`houseL${lvl}`, "houseL10"), MAX_AGENTS * 18, "building", true, true, true, "plaster", undefined, undefined, true);
    registerPoolSpec(`greatHouseL${lvl}`, () => optTier(`greatHouseL${lvl}`, "greatHouseL10"), MAX_AGENTS * 5, "building", true, true, true, "plaster", undefined, undefined, true);
    registerPoolSpec(`guildHallL${lvl}`, () => optTier(`guildHallL${lvl}`, "guildHallL10"), MAX_AGENTS * 4, "landmark", true, true, true, "stone", undefined, undefined, true);
    registerPoolSpec(`castleL${lvl}`, () => optTier(`castleL${lvl}`, "castleL10"), 2, "macro_landmark", true, true, true, "stone", undefined, undefined, true);
    for (const base of ["bakery", "weavery", "kiln", "joinery", "winery"] as const) {
      const surf: PoolSurfaceKind = base === "kiln" || base === "bakery" ? "brick" : base === "joinery" ? "timber" : "plaster";
      registerPoolSpec(`${base}L${lvl}`, () => optTier(`${base}L${lvl}`, `${base}L10` as ClassicHighTierKey), MAX_AGENTS * 8, "building", true, true, true, surf, undefined, undefined, true);
    }
    for (const base of ["farm", "flaxField", "clayPit", "woodlot"] as const) {
      const surf: PoolSurfaceKind = base === "woodlot" ? "timber" : base === "clayPit" ? "brick" : "universal";
      registerPoolSpec(`${base}L${lvl}`, () => optTier(`${base}L${lvl}`, `${base}L10` as ClassicHighTierKey), MAX_AGENTS * 6, "building", true, true, true, surf, undefined, undefined, true);
    }
  }
  registerPoolSpec("harborL12", () => optTier("harborL12", "harborL10"), 2, "macro_landmark", true, true, true, "stone", undefined, undefined, true);
  registerPoolSpec("urbanMidriseBlockL12", () => optTier("urbanMidriseBlockL12", "urbanMidriseBlockL10"), MAX_AGENTS * 16, "building", true, true, true, "plaster", undefined, undefined, true);
  // These local props do not occupy saved simulation registry slots.
  const localBundles = new Map<string, AssetBundle>();
  function localAsset(key: string, factory: () => AssetBundle) {
    const cached = localBundles.get(key);
    if (cached) return cached;
    const bundle = factory();
    localBundles.set(key, bundle);
    return bundle;
  }
  registerPoolSpec("bridgeheadArch", () => localAsset("bridgeheadArch", buildTriumphalArch), 12, "landmark", true, true, true, "stone");
  registerPoolSpec("monumentTheatre", () => localAsset("monumentTheatre", buildRomanTheatre), 4, "landmark", true, true, true, "stone");
  registerPoolSpec("monumentMarket", () => assets.monumentMarket, 4, "landmark", true, true, true, "stone");
  registerPoolSpec("monumentTavern", () => assets.monumentTavern, 4, "landmark", true, true, true, "plaster");
  registerPoolSpec("monumentTownHall", () => assets.monumentTownHall, 4, "landmark", true, true, true, "stone");
  registerPoolSpec("monumentChurch", () => assets.monumentChurch, 4, "landmark", true, true, true, "stone");
  registerPoolSpec("monumentTemple", () => assets.monumentTemple, 4, "landmark", true, true, true, "stone");
  registerPoolSpec("monumentWatchtower", () => assets.monumentWatchtower, 4, "landmark", true, true, true, "stone");
  for (const wonderKey of [
    "wonderColosseum",
    "wonderCircusMaximus",
    "wonderImperialBaths",
    "wonderPalatineForum",
    "wonderGrandPortus",
  ] as const) {
    registerPoolSpec(wonderKey, () => classicHighTiers![wonderKey], 2, "macro_landmark", true, true, true, "stone", undefined, undefined, true);
  }
  registerPoolSpec("bridgeArch", () => assets.bridgeArch, 96, "macro_landmark", true, true, false, "stone");

  // Caesar IV Parks, Plazas, Aqueducts & Waterfront Life (botanical foliage on parks/trees, dressed stone on fountains/aqueducts!)
  if ("decorParkGarden" in assetsAny) {
    registerPoolSpec("decorParkGarden", () => assetsAny.decorParkGarden!, MAX_AGENTS * 12, "park", false, true, true, "foliage");
  }
  if ("decorFountainPlaza" in assetsAny) {
    registerPoolSpec("decorFountainPlaza", () => assetsAny.decorFountainPlaza!, MAX_AGENTS * 6, "park", false, true, true, "stone");
  }
  if ("decorGazebo" in assetsAny) {
    registerPoolSpec("decorGazebo", () => assetsAny.decorGazebo!, MAX_AGENTS * 5, "medium_decor", false, true, true, "stone");
  }
  if ("decorStatuePlinth" in assetsAny) {
    registerPoolSpec("decorStatuePlinth", () => assetsAny.decorStatuePlinth!, MAX_AGENTS * 6, "micro", false, true, true, "stone");
  }
  if ("decorAqueductArch" in assetsAny) {
    registerPoolSpec("decorAqueductArch", () => assetsAny.decorAqueductArch!, 180, "macro_landmark", true, true, false, "stone");
  }
  if ("decorAqueductCistern" in assetsAny) {
    registerPoolSpec("decorAqueductCistern", () => assetsAny.decorAqueductCistern!, 48, "macro_landmark", true, true, false, "stone");
  }
  // The shared opaque foliage batch accepts the crowns? baked vertex colours.
  const crownMaterial = mats.assetFoliageMat ?? mats.assetBodyMat;
  registerPoolSpec("treeStonePine", () => localAsset("treeStonePine", buildStonePine), MAX_AGENTS*4+980, "world", true, true, false, "timber", crownMaterial);
  registerPoolSpec("macroAqueductCypress", () => assets.treeCypress, 96, "macro_landmark", false, true, false, "timber", crownMaterial);
  registerPoolSpec("macroAqueductBroadleaf", () => assets.treeBroadleaf, 48, "macro_landmark", false, true, false, "timber", crownMaterial);
  registerPoolSpec("macroAqueductRock", () => assets.rockOutcrop, 64, "macro_landmark", false, true, false, "rock", crownMaterial);
  if ("decorStreetLamp" in assetsAny) {
    // Match `receiveShadow = true` with all other stone pools so lamps never split a duplicate shader program!
    // Up to 252 wayside and plaza lamps plus 220 empire boulevard lamps.
    registerPoolSpec("decorStreetLamp", () => assetsAny.decorStreetLamp!, 512, "micro", false, true, false, "stone");
  }
  if ("decorMarketStall" in assetsAny) {
    registerPoolSpec("decorMarketStall", () => assetsAny.decorMarketStall!, MAX_AGENTS * 6, "micro", false, true, true, "timber");
  }
  if ("riverBarge" in assetsAny) {
    registerPoolSpec("riverBarge", () => assetsAny.riverBarge!, 16, "medium_decor", true, true, false, "timber");
  }

  // Round 12/18/28 *Caesar III* Real Agent-Owned Countryside Props
  registerPoolSpec("ruralEdgeFarmL1", () => assets.farmL1, MAX_AGENTS * 3, "world", false, true, true, "universal");
  registerPoolSpec("ruralEdgeFarmL2", () => assets.farmL2, MAX_AGENTS * 3, "world", false, true, true, "universal");
  registerPoolSpec("ruralEdgeFarmL3", () => assets.farmL3, MAX_AGENTS * 3, "world", false, true, true, "universal");
  registerPoolSpec("ruralEdgeFlaxL1", () => assets.flaxFieldL1, MAX_AGENTS * 3, "world", false, true, true, "universal");
  registerPoolSpec("ruralEdgeFlaxL2", () => assets.flaxFieldL2, MAX_AGENTS * 3, "world", false, true, true, "universal");
  registerPoolSpec("ruralEdgeFlaxL3", () => assets.flaxFieldL3, MAX_AGENTS * 3, "world", false, true, true, "universal");
  if ("ruralOrchardPlot" in assetsAny) {
    registerPoolSpec("ruralOrchardPlot", () => assetsAny.ruralOrchardPlot!, 220, "world", false, true, true, "foliage");
  }
  if ("ruralWheatPatch" in assetsAny) {
    registerPoolSpec("ruralWheatPatch", () => assetsAny.ruralWheatPatch!, 260, "world", false, true, true, "universal");
  }
  if ("riverReeds" in assetsAny) {
    registerPoolSpec("riverReeds", () => assetsAny.riverReeds!, 960, "micro", false, true, false, "reeds");
  }

  registerPoolSpec("agentMeeple", () => assets.agentMeeple, MAX_AGENTS, "landmark", true, true, true, "universal");
  registerPoolSpec("warehouse", () => assetsAny.warehouse ?? assets.stockpileYard, MAX_AGENTS, "building", true, true, true, "timber");
  registerPoolSpec("granary", () => localAsset("granary", buildGranary), MAX_AGENTS, "building", true, true, true, "stone");
  registerPoolSpec("charterBoard", () => localAsset("charterBoard", buildCharterBoard), MAX_AGENTS, "building", true, true, true, "timber");
  for (const [good, builder] of Object.entries(STOCKPILE_BUILDERS)) {
    const poolKey =
      good === "grain" ? "stockpileGrainSacks" :
      good === "bricks" ? "stockpileBrickPallets" :
      good === "timber" ? "stockpileCedarLumber" :
      good === "wine" ? "stockpileWineAmphorae" :
      good === "cloth" ? "stockpileClothBolts" :
      "stockpileBreadBaskets";
    registerPoolSpec(poolKey, () => localAsset(poolKey, builder), MAX_AGENTS * 8, "micro", false, true, false, "universal");
  }
  registerPoolSpec("constructionSmall", () => assetsAny.constructionSmall ?? assets.houseL1, MAX_AGENTS * 4, "building", true, true, true, "timber");
  registerPoolSpec("constructionLarge", () => assetsAny.constructionLarge ?? assets.guildHallL1, MAX_AGENTS * 2, "building", true, true, true, "timber");
  registerPoolSpec("stockpileYard", () => assets.stockpileYard, MAX_AGENTS, "micro", false, true, false, "timber");
  registerPoolSpec("treeCypress", () => assets.treeCypress, MAX_AGENTS * 10 + 1080, "world", true, true, false, "timber", crownMaterial);
  registerPoolSpec("treeBroadleaf", () => assets.treeBroadleaf, MAX_AGENTS * 4 + 980, "world", true, true, false, "timber", crownMaterial);
  registerPoolSpec("rockOutcrop", () => assets.rockOutcrop, 320, "world", false, true, false, "rock", crownMaterial);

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
  agentHaloMesh.visible = false;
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
  compoundPlinthMesh.visible = false;
  group.add(compoundPlinthMesh);

  // Shared far-zoom visibility with `decorAqueductArch` & `decorAqueductCistern` (stays visible even > 440u!)
  const aqueductPlinthMesh = new InstancedMesh(compoundPlinthGeo, plinthMat, 96);
  aqueductPlinthMesh.name = "AqueductPlinthMesh";
  aqueductPlinthMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  aqueductPlinthMesh.castShadow = false;
  aqueductPlinthMesh.receiveShadow = true;
  aqueductPlinthMesh.frustumCulled = false;
  aqueductPlinthMesh.count = 0;
  aqueductPlinthMesh.visible = false;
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

  // ---------------------------------------------------------------- 4b. Warm Stone Urban Courtyard Paving Pads (Inset cleanly INSIDE curbs + Wonder Approach Plazas!)
  const MAX_PAD_INSTANCES = MAX_BLOCKS + 224;
  const cityBlockPadGeo = makeWorldTiledBox(1.0, 0.04, 1.0, 0.22);
  cityBlockPadGeo.translate(0, 0.02, 0);
  const cityBlockPadMesh = new InstancedMesh(cityBlockPadGeo, mats.courtyardStoneMat, MAX_PAD_INSTANCES);
  cityBlockPadMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  cityBlockPadMesh.castShadow = false;
  cityBlockPadMesh.receiveShadow = true;
  cityBlockPadMesh.frustumCulled = false;
  cityBlockPadMesh.count = 0;
  cityBlockPadMesh.visible = false;
  group.add(cityBlockPadMesh);

  // Keep the same instanced, vertex-coloured masonry program as the parcel
  // renderer. Each occupied cell owns a single merged surface. Bake it on
  // approach so an overview or a prefetched day never builds street props.
  const plotSpan=44;
  type CourtCell = { center:Sphere; plots:Plot[]; edges:OBB2D[]; mesh?:InstancedMesh };
  const courts=new Map<number,CourtCell>();
  function courtCell(x:number,z:number) {
    const i=Math.floor(x/plotSpan),j=Math.floor(z/plotSpan),id=i*65536+j;
    let cell=courts.get(id);
    if (!cell) {
      const center=new Sphere(new Vector3((i+.5)*plotSpan,1,(j+.5)*plotSpan),plotSpan*.71+13);
      courts.set(id,cell={center,plots:[],edges:[]});
    }
    return cell;
  }
  let approach: ((plot:Plot)=>Access|undefined) | undefined;
  function clearCourts() {
    for (const {mesh} of courts.values()) if (mesh) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.dispose();
    }
    courts.clear();
    approach=undefined;
  }
  function prepareCourts(camera:Camera) {
    const enabled=activeView==="city" && !stageHideDecorActive && morphAnimStartSec<0 && activeBuildingQuality!=="light";
    const radius=(cachedFrame?.totalBuildings ?? 0)<1200 ? 160 : 96;
    for (const cell of courts.values()) {
      const visible=enabled && viewFrustum.intersectsSphere(cell.center) &&
        cell.center.distanceToPoint(camera.position)<radius;
      if (visible && !cell.mesh && approach) {
        const m=new Masonry();
        let paths=0;
        const signatures: Record<string,number>={};
        for (const plot of cell.plots) {
          const access=approach(plot);
          if (access) paths++;
          const name=plot.warehouse ? "warehouse" : yards[plot.role];
          signatures[name]=(signatures[name] ?? 0)+1;
          dressPlot(m,plot,access,ground);
        }
        for(const e of cell.edges)pastureEdge(m,e.x,e.z,e.yaw,ground,e.halfW/3);
        const geo=m.geometry();
        const posAttr=geo.getAttribute("position")!;
        const normAttr=geo.getAttribute("normal");
        const colAttr=geo.getAttribute("color");
        const uvArr=new Float32Array(posAttr.count*2);
        const texArr=new Float32Array(posAttr.count);
        // Cell-local UVs keep `vRawUv.x` safely away from the `[63.5, 65.5]` architectural glass range
        // while matching Roman flagstone paving scale & tagging water/cloth/foliage/stone accurately (#985 #2).
        const cxCell=cell.center.center.x, czCell=cell.center.center.z;
        for (let vi=0;vi<posAttr.count;vi++) {
          const px=posAttr.getX(vi), py=posAttr.getY(vi), pz=posAttr.getZ(vi);
          const lx=px-cxCell, lz=pz-czCell;
          const nx=normAttr ? Math.abs(normAttr.getX(vi)) : 0;
          const ny=normAttr ? Math.abs(normAttr.getY(vi)) : 1;
          const nz=normAttr ? Math.abs(normAttr.getZ(vi)) : 0;
          const sr=colAttr ? Math.sqrt(Math.max(0,colAttr.getX(vi))) : 0.8;
          const sg=colAttr ? Math.sqrt(Math.max(0,colAttr.getY(vi))) : 0.78;
          const sb=colAttr ? Math.sqrt(Math.max(0,colAttr.getZ(vi))) : 0.72;
          const slum=0.299*sr+0.587*sg+0.114*sb;
          const isWater=sb-sr>0.12 && sb>0.38 && ny>0.60;
          const isFoliage=!isWater && sg-sr>0.035 && sg-sb>0.065;
          const isCloth=!isWater && !isFoliage && ny<0.85 && ((sb>sr+0.14 && sb>0.35) || (sr>sg+0.24 && sr>sb+0.28));
          const isGilt=!isWater && !isFoliage && sr>0.62 && sg>0.46 && sb<0.36 && sr-sg<0.26;
          const isTimber=!isWater && !isFoliage && !isGilt && !isCloth && (ny<0.72 || py>=0.34) && sr>sg+0.045 && sg>sb+0.04 && slum<0.54;
          const isGroundSlab=!isWater && !isFoliage && !isTimber && !isCloth && !isGilt && ny>=0.72 && py<0.44;
          const uvScale=isGroundSlab ? 0.42 : 0.55;
          if (ny >= nx && ny >= nz) { uvArr[vi*2]=lx*uvScale; uvArr[vi*2+1]=lz*uvScale; }
          else if (nx >= nz) { uvArr[vi*2]=lz*uvScale; uvArr[vi*2+1]=py*uvScale; }
          else { uvArr[vi*2]=lx*uvScale; uvArr[vi*2+1]=py*uvScale; }
          texArr[vi]=isWater ? TEX_LAYER.NONE
            : isFoliage ? TEX_LAYER.FOLIAGE
            : isCloth ? TEX_LAYER.LINEN_AWNING
            : isGilt ? TEX_LAYER.NONE
            : isTimber ? TEX_LAYER.TIMBER
            : isGroundSlab ? TEX_LAYER.FLAGSTONE
            : TEX_LAYER.TRAVERTINE_TRIM;
        }
        geo.setAttribute("uv",new BufferAttribute(uvArr,2));
        geo.setAttribute("aTexLayer",new BufferAttribute(texArr,1));
        indexDrawSurface(geo);
        const mesh=new InstancedMesh(geo,mats.assetStoneMat ?? mats.assetBodyMat,1);
        mesh.name="Street courts";
        mesh.userData={paths,plots:cell.plots.length,edges:cell.edges.length,signatures};
        mesh.receiveShadow=true;
        ensureWhiteInstanceColor(mesh,1);
        mesh.computeBoundingSphere();
        group.add(mesh);
        cell.mesh=mesh;
      }
      if (cell.mesh) cell.mesh.visible=visible;
    }
  }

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

  // ---------------------------------------------------------------- 7. Cities: Skylines Exact Oriented Building Base-Perimeter Outlines
  // Crisp rectangular base-perimeter frames (inner edge + soft outer halo + 4 architectural L-corner brackets) rotated by `footprintYaw`
  // with `polygonOffset` (ZERO z-fighting!) and automatic circular fallback ONLY for circular fountains/gazebos/pawns!
  const footprintStripGeo = new PlaneGeometry(1, 1);
  footprintStripGeo.rotateX(-Math.PI / 2);

  interface FootprintHighlightRig {
    root: Group;
    rectGroup: Group;
    circleGroup: Group;
    circleOuterMesh: Mesh;
    outerMat: MeshBasicMaterial;
    innerMat: MeshBasicMaterial;
    cornerMat: MeshBasicMaterial;
    xrayMat: MeshBasicMaterial;
    circleOuterGeo: RingGeometry;
    circleInnerGeo: RingGeometry;
    apply: (building: SelectedBuilding, baseYOffset: number, pad: number) => void;
    dispose: () => void;
  }

  const createFootprintHighlightRig = (
    name: string,
    outerHex: number,
    outerOpacity: number,
    innerHex: number,
    innerOpacity: number,
    cornerHex: number,
    cornerOpacity: number,
    xrayOpacity: number,
    renderOrderBase: number,
  ): FootprintHighlightRig => {
    const root = new Group();
    root.name = name;
    root.visible = false;

    const outerMat = new MeshBasicMaterial({
      color: outerHex,
      transparent: true,
      opacity: outerOpacity,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const innerMat = new MeshBasicMaterial({
      color: innerHex,
      transparent: true,
      opacity: innerOpacity,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const cornerMat = new MeshBasicMaterial({
      color: cornerHex,
      transparent: true,
      opacity: cornerOpacity,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    // X-ray bleed-through disabled so selection & hover footprints hug the ground plinth cleanly instead of floating over roofs.
    const xrayMat = new MeshBasicMaterial({
      color: cornerHex,
      transparent: true,
      opacity: 0,
      depthTest: true,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });

    const rectGroup = new Group();
    const makeBar = (mat: MeshBasicMaterial, ro: number) => {
      const m = new Mesh(footprintStripGeo, mat);
      m.renderOrder = ro;
      m.frustumCulled = false;
      rectGroup.add(m);
      return m;
    };
    // 4 soft outer halo edges (N, S, E, W)
    const outN = makeBar(outerMat, renderOrderBase);
    const outS = makeBar(outerMat, renderOrderBase);
    const outE = makeBar(outerMat, renderOrderBase);
    const outW = makeBar(outerMat, renderOrderBase);
    // 4 crisp inner perimeter edges (N, S, E, W)
    const inN = makeBar(innerMat, renderOrderBase + 1);
    const inS = makeBar(innerMat, renderOrderBase + 1);
    const inE = makeBar(innerMat, renderOrderBase + 1);
    const inW = makeBar(innerMat, renderOrderBase + 1);
    // 8 crisp architectural corner-bracket L-ticks (2 legs × 4 corners) + subtle X-ray back-edge silhouette pass
    const cX: Mesh[] = [];
    const cZ: Mesh[] = [];
    const xN = makeBar(xrayMat, renderOrderBase + 3);
    const xS = makeBar(xrayMat, renderOrderBase + 3);
    const xE = makeBar(xrayMat, renderOrderBase + 3);
    const xW = makeBar(xrayMat, renderOrderBase + 3);
    xN.visible = xS.visible = xE.visible = xW.visible = false;
    const xCX: Mesh[] = [];
    const xCZ: Mesh[] = [];
    for (let ci = 0; ci < 4; ci++) {
      cX.push(makeBar(cornerMat, renderOrderBase + 2));
      cZ.push(makeBar(cornerMat, renderOrderBase + 2));
      const xc = makeBar(xrayMat, renderOrderBase + 3);
      const zc = makeBar(xrayMat, renderOrderBase + 3);
      xc.visible = zc.visible = false;
      xCX.push(xc);
      xCZ.push(zc);
    }

    const circleGroup = new Group();
    const circleOuterGeo = new RingGeometry(0.92, 1.08, 44);
    circleOuterGeo.rotateX(-Math.PI / 2);
    const circleInnerGeo = new RingGeometry(0.84, 0.92, 44);
    circleInnerGeo.rotateX(-Math.PI / 2);
    const circleOuterMesh = new Mesh(circleOuterGeo, innerMat);
    const circleInnerMesh = new Mesh(circleInnerGeo, cornerMat);
    const circleXrayMesh = new Mesh(circleOuterGeo, xrayMat);
    circleXrayMesh.visible = false;
    circleOuterMesh.renderOrder = renderOrderBase + 1;
    circleInnerMesh.renderOrder = renderOrderBase + 2;
    circleXrayMesh.renderOrder = renderOrderBase + 3;
    circleGroup.add(circleOuterMesh, circleInnerMesh, circleXrayMesh);
    circleGroup.visible = false;

    root.add(rectGroup, circleGroup);
    group.add(root);

    const setBar = (m: Mesh, cx: number, cy: number, cz: number, sx: number, sz: number) => {
      m.position.set(cx, cy, cz);
      m.scale.set(sx, 1, sz);
    };

    const apply = (building: SelectedBuilding, _baseYOffset: number, pad: number) => {
      const baseY = Math.min(0.45, Math.max(0.02, building.worldPos[1]));
      root.position.set(building.worldPos[0], baseY + 0.08, building.worldPos[2]);
      const useRect =
        building.footprintShape !== "circle" &&
        typeof building.footprintHalfW === "number" &&
        typeof building.footprintHalfD === "number" &&
        building.footprintHalfW > 0.1 &&
        building.footprintHalfD > 0.1;
      if (useRect) {
        rectGroup.visible = true;
        circleGroup.visible = false;
        root.rotation.set(0, building.footprintYaw ?? 0, 0);
        const hw = Math.max(0.85, building.footprintHalfW! + pad);
        const hd = Math.max(0.85, building.footprintHalfD! + pad);
        const minSide = Math.min(hw, hd);
        const tIn = Math.max(0.22, Math.min(0.46, minSide * 0.095));
        const tOut = tIn * 2.25;
        const cLen = Math.max(1.05, Math.min(3.4, minSide * 0.50));
        const cThick = tIn * 1.48;
        const tXray = tIn * 0.78;

        // Soft outer halo hugging outside the perimeter frame
        const outHw = hw + tIn * 0.55 + tOut * 0.42;
        const outHd = hd + tIn * 0.55 + tOut * 0.42;
        setBar(outN, 0, 0.0, -outHd, outHw * 2 + tOut, tOut);
        setBar(outS, 0, 0.0, outHd, outHw * 2 + tOut, tOut);
        setBar(outE, outHw, 0.0, 0, tOut, Math.max(0.1, outHd * 2 - tOut));
        setBar(outW, -outHw, 0.0, 0, tOut, Math.max(0.1, outHd * 2 - tOut));

        // Crisp glowing inner perimeter frame + subtle X-ray back-edge pass
        setBar(inN, 0, 0.008, -hd, hw * 2 + tIn, tIn);
        setBar(inS, 0, 0.008, hd, hw * 2 + tIn, tIn);
        setBar(inE, hw, 0.008, 0, tIn, Math.max(0.1, hd * 2 - tIn));
        setBar(inW, -hw, 0.008, 0, tIn, Math.max(0.1, hd * 2 - tIn));

        setBar(xN, 0, 0.012, -hd, hw * 2 + tXray, tXray);
        setBar(xS, 0, 0.012, hd, hw * 2 + tXray, tXray);
        setBar(xE, hw, 0.012, 0, tXray, Math.max(0.1, hd * 2 - tXray));
        setBar(xW, -hw, 0.012, 0, tXray, Math.max(0.1, hd * 2 - tXray));

        // 4 subtle architectural L-corner brackets + X-ray brackets
        const corners: readonly [number, number][] = [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ];
        for (let ci = 0; ci < 4; ci++) {
          const [sx, sz] = corners[ci]!;
          const ex = sx * (hw + cThick * 0.12);
          const ez = sz * (hd + cThick * 0.12);
          setBar(cX[ci]!, ex - sx * (cLen * 0.5), 0.016, ez, cLen, cThick);
          setBar(cZ[ci]!, ex, 0.016, ez - sz * (cLen * 0.5), cThick, cLen);
          setBar(xCX[ci]!, ex - sx * (cLen * 0.5), 0.018, ez, cLen, tIn);
          setBar(xCZ[ci]!, ex, 0.018, ez - sz * (cLen * 0.5), tIn, cLen);
        }
      } else {
        rectGroup.visible = false;
        circleGroup.visible = true;
        root.rotation.set(0, 0, 0);
        const r = Math.max(2.1, building.footprintRadius + pad * 0.85);
        circleGroup.scale.set(r, 1, r);
      }
      root.visible = true;
    };

    const dispose = () => {
      circleOuterGeo.dispose();
      circleInnerGeo.dispose();
      outerMat.dispose();
      innerMat.dispose();
      cornerMat.dispose();
      xrayMat.dispose();
    };

    return {
      root,
      rectGroup,
      circleGroup,
      circleOuterMesh,
      outerMat,
      innerMat,
      cornerMat,
      xrayMat,
      circleOuterGeo,
      circleInnerGeo,
      apply,
      dispose,
    };
  };

  const selectedHighlight = createFootprintHighlightRig(
    "SelectedBuildingFootprintOutline",
    0x38bdf8,
    0.48,
    0x38bdf8,
    0.98,
    0xe0f2fe,
    0.96,
    0.24,
    16,
  );
  const selectedBuildingGroup = selectedHighlight.root;

  const hoverHighlight = createFootprintHighlightRig(
    "HoveredBuildingFootprintOutline",
    0xf0c46c,
    0.28,
    0xf0c46c,
    0.82,
    0xfff1c4,
    0.92,
    0.16,
    14,
  );
  const hoverBuildingGroup = hoverHighlight.root;

  // Tactile Style-Switch / Level-Up Golden-Brass Shockwave Ring Pulse (radiates outward smoothly for 0.72s!)
  const morphShockwaveGeo = new RingGeometry(0.86, 1.0, 64);
  morphShockwaveGeo.rotateX(-Math.PI / 2);
  const morphShockwaveMat = new MeshBasicMaterial({
    color: 0xf4c468,
    transparent: true,
    opacity: 0.0,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  });
  const morphShockwaveMesh = new Mesh(morphShockwaveGeo, morphShockwaveMat);
  morphShockwaveMesh.name = "StyleMorphShockwaveRing";
  morphShockwaveMesh.position.set(0, 0.32, 0);
  morphShockwaveMesh.visible = false;
  morphShockwaveMesh.renderOrder = 17;
  group.add(morphShockwaveMesh);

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

  const coolRadialGlowTex = makeSoftRadialGlowTexture(242, 168, 96);
  const radialGlowTex = makeSoftRadialGlowTexture(255, 214, 128);

  // Inner ground-hugging warm kiln-terracotta / burnished gold plaza lantern disc (flat at y = 0.09 — ZERO vertical cone silhouette!)
  const machineGlowGeo = new PlaneGeometry(2.0, 2.0);
  machineGlowGeo.rotateX(-Math.PI / 2);
  const machineGlowMat = new MeshBasicMaterial({
    color: 0xe2875c,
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

  // Act II Autonomous Compounding Urban Expansion: REAL hand-crafted ERiDU building assets
  // (`kilnL3`, `guildHallL3`, `greatHouse`, `houseL4` — authentic sculpted bodies + pitched terracotta tiled roofs, ZERO primitive boxes or yellow-tipped matchstick chimneys!)
  const MAX_ACT2_ANNEXES = 156;
  const _act2RoofColor = new Color();
  const ACT2_ROOF_PALETTE = [0xb85838, 0xc66b43, 0xc97b42, 0xba5e3e, 0xae4f32, 0xc26740] as const;
  interface Act2AssetBucket {
    key: "kilnL3" | "guildHallL3" | "greatHouse" | "houseL4";
    bodyMesh: InstancedMesh;
    roofMesh: InstancedMesh | null;
    normScale: number;
    topY: number;
    emitsSmoke: boolean;
  }
  const makeAct2AssetBucket = (
    key: Act2AssetBucket["key"],
    bundle: AssetBundle,
    surface: PoolSurfaceKind,
    emitsSmoke: boolean,
  ): Act2AssetBucket => {
    if (!bundle.body.boundingBox) bundle.body.computeBoundingBox();
    const bb = bundle.body.boundingBox;
    const bw = bb ? Math.max(1.2, bb.max.x - bb.min.x) : 2.8;
    const bd = bb ? Math.max(1.2, bb.max.z - bb.min.z) : 2.8;
    const maxSpan = Math.max(bw, bd);
    const normScale = Math.min(1.02, 3.25 / Math.max(2.2, maxSpan));
    const topY = bb ? Math.max(2.6, bb.max.y) : 3.8;
    const bodyMesh = new InstancedMesh(bundle.body, resolvePoolSurfaceMat(surface, false), MAX_ACT2_ANNEXES);
    bodyMesh.name = `Act2Expansion_${key}_Body`;
    bodyMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    ensureWhiteInstanceColor(bodyMesh, MAX_ACT2_ANNEXES);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    bodyMesh.frustumCulled = false;
    bodyMesh.visible = false;
    bodyMesh.count = 0;
    group.add(bodyMesh);

    let roofMesh: InstancedMesh | null = null;
    if (bundle.roof) {
      roofMesh = new InstancedMesh(bundle.roof, mats.assetRoofMat, MAX_ACT2_ANNEXES);
      roofMesh.name = `Act2Expansion_${key}_Roof`;
      roofMesh.instanceMatrix.setUsage(DynamicDrawUsage);
      ensureWhiteInstanceColor(roofMesh, MAX_ACT2_ANNEXES);
      roofMesh.castShadow = true;
      roofMesh.receiveShadow = true;
      roofMesh.frustumCulled = false;
      roofMesh.visible = false;
      roofMesh.count = 0;
      group.add(roofMesh);
    }
    return { key, bodyMesh, roofMesh, normScale, topY, emitsSmoke };
  };
  const act2AssetBuckets: readonly Act2AssetBucket[] = [
    makeAct2AssetBucket("kilnL3", assets.kilnL3, "brick", true),
    makeAct2AssetBucket("guildHallL3", assets.guildHallL3, "stone", false),
    makeAct2AssetBucket("greatHouse", assets.greatHouse, "plaster", false),
    makeAct2AssetBucket("houseL4", assets.houseL4, "plaster", false),
  ];
  const setAct2ExpansionVisible = (visible: boolean) => {
    for (let i = 0; i < act2AssetBuckets.length; i++) {
      const b = act2AssetBuckets[i]!;
      const show = visible && b.bodyMesh.count > 0;
      b.bodyMesh.visible = show;
      if (b.roofMesh) b.roofMesh.visible = show;
    }
  };

  // Legacy Act II floating yellow diamond embers (`Act2HearthOutputMotesMesh`) removed per user direction.

  // Sailing river cargo barge fleet (Act I & Act II): uses the REAL curved wooden & brass boat hull (`riverBarge.animated.geometry`),
  // NEVER `riverBarge.body` (which holds the stationary twin mooring pilings!). Gently lowers upper rig above local y=1.05 so
  // sailing barges glide cleanly underneath every arched stone bridge (`deckY=1.35`) with animated V-shaped foamy stern wakes!
  const MAX_SAILING_BARGES = 8;
  const act2BargeBundle = assetsAny.riverBarge;
  const sailingBargeGeo = (() => {
    const src = act2BargeBundle?.animated?.geometry;
    if (!src) return null;
    const g = src.clone();
    const posAttr = g.getAttribute("position");
    if (posAttr) {
      const arr = posAttr.array as Float32Array;
      for (let i = 1; i < arr.length; i += 3) {
        const y = arr[i]!;
        if (y > 1.05) {
          arr[i] = 1.05 + (y - 1.05) * 0.30;
        }
      }
      posAttr.needsUpdate = true;
      g.computeBoundingBox();
      g.computeBoundingSphere();
    }
    return g;
  })();
  const act2BargeBodyMesh = sailingBargeGeo
    ? new InstancedMesh(sailingBargeGeo, mats.assetBodyMat, MAX_SAILING_BARGES)
    : null;
  const act2BargeRoofMesh: InstancedMesh | null = null;
  if (act2BargeBodyMesh) {
    act2BargeBodyMesh.name = "SailingRiverCargoBargeMesh";
    act2BargeBodyMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    ensureWhiteInstanceColor(act2BargeBodyMesh, MAX_SAILING_BARGES);
    act2BargeBodyMesh.castShadow = false;
    act2BargeBodyMesh.receiveShadow = true;
    act2BargeBodyMesh.frustumCulled = false;
    act2BargeBodyMesh.visible = false;
    act2BargeBodyMesh.count = 0;
    group.add(act2BargeBodyMesh);
  }

  // Animated translucent V-shaped foamy stern wake trailing behind every sailing river barge
  const bargeWakeTex = (() => {
    if (typeof document === "undefined") return null;
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    ctx.clearRect(0, 0, 128, 128);
    // Soft V-wake chevron spreading aft (-Z = bottom of plane) from bow/stern (+Z = top)
    for (let row = 0; row < 128; row++) {
      const t = row / 127; // 0 = near stern, 1 = far aft tail
      const spread = 14 + t * 44;
      const alpha = Math.sin(Math.min(1, t * 4.5) * Math.PI * 0.5) * Math.pow(1 - t, 1.35);
      const wBand = 6 + t * 10;
      const gL = ctx.createRadialGradient(64 - spread, row, 1, 64 - spread, row, wBand);
      gL.addColorStop(0, `rgba(225, 242, 244, ${(alpha * 0.58).toFixed(3)})`);
      gL.addColorStop(1, "rgba(225, 242, 244, 0)");
      ctx.fillStyle = gL;
      ctx.fillRect(0, row - 1, 128, 3);
      const gR = ctx.createRadialGradient(64 + spread, row, 1, 64 + spread, row, wBand);
      gR.addColorStop(0, `rgba(225, 242, 244, ${(alpha * 0.58).toFixed(3)})`);
      gR.addColorStop(1, "rgba(225, 242, 244, 0)");
      ctx.fillStyle = gR;
      ctx.fillRect(0, row - 1, 128, 3);
      // Soft frothy center stern trail
      const gC = ctx.createRadialGradient(64, row, 1, 64, row, 10 + t * 14);
      gC.addColorStop(0, `rgba(210, 236, 238, ${(alpha * 0.26).toFixed(3)})`);
      gC.addColorStop(1, "rgba(210, 236, 238, 0)");
      ctx.fillStyle = gC;
      ctx.fillRect(32, row - 1, 64, 3);
    }
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  })();
  const bargeWakeGeo = new PlaneGeometry(4.4, 9.2);
  bargeWakeGeo.rotateX(-Math.PI / 2);
  const bargeWakeMat = new MeshBasicMaterial({
    map: bargeWakeTex,
    color: 0xe6f4f5,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
    toneMapped: true,
  });
  const bargeWakeMesh = new InstancedMesh(bargeWakeGeo, bargeWakeMat, MAX_SAILING_BARGES);
  bargeWakeMesh.name = "SailingRiverBargeWakeMesh";
  bargeWakeMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  bargeWakeMesh.castShadow = false;
  bargeWakeMesh.receiveShadow = false;
  bargeWakeMesh.frustumCulled = false;
  bargeWakeMesh.visible = false;
  bargeWakeMesh.count = 0;
  bargeWakeMesh.renderOrder = 3;
  group.add(bargeWakeMesh);

  // ---------------------------------------------------------------- 7e. Round 37 (Opus P2-1) + Zagros Foothill Forests: Pure Organic 3D Countryside & Foothill Forest Skirts!
  const MAX_PASTORAL_CYPRESS = 680;
  const MAX_PASTORAL_OLIVE = 280;
  const MAX_PASTORAL_FARMS = 48;

  // Reuse ultra-light 32-tri Vice City alpha-cutout cypress canopy cards directly for valley hedgerows & grounded foothill forests (1 draw call!)
  const pastoralCypressGeo: BufferGeometry | null = assets.treeCypress.roof
    ? null
    : buildBoxySilhouetteGeometry(assets.treeCypress.body, "tree_cypress");
  const pastoralCypressMesh = new InstancedMesh(
    assets.treeCypress.roof ?? pastoralCypressGeo ?? assets.treeCypress.body,
    crownMaterial,
    MAX_PASTORAL_CYPRESS,
  );
  pastoralCypressMesh.name = "PastoralCypressGrovesMesh";
  ensureWhiteInstanceColor(pastoralCypressMesh, MAX_PASTORAL_CYPRESS);
  pastoralCypressMesh.castShadow = false;
  pastoralCypressMesh.receiveShadow = true;
  pastoralCypressMesh.frustumCulled = false;
  pastoralCypressMesh.visible = false;
  pastoralCypressMesh.count = 0;
  group.add(pastoralCypressMesh);

  // Companion ultra-light olive/broadleaf canopy mesh for lush grounded Mediterranean foothill forest skirts (1 draw call!)
  const pastoralOliveGeo: BufferGeometry | null = assets.treeBroadleaf.roof
    ? null
    : buildBoxySilhouetteGeometry(assets.treeBroadleaf.body, "tree_broadleaf");
  const pastoralOliveMesh = new InstancedMesh(
    assets.treeBroadleaf.roof ?? pastoralOliveGeo ?? assets.treeBroadleaf.body,
    crownMaterial,
    MAX_PASTORAL_OLIVE,
  );
  pastoralOliveMesh.name = "PastoralOliveFoothillMesh";
  ensureWhiteInstanceColor(pastoralOliveMesh, MAX_PASTORAL_OLIVE);
  pastoralOliveMesh.castShadow = false;
  pastoralOliveMesh.receiveShadow = true;
  pastoralOliveMesh.frustumCulled = false;
  pastoralOliveMesh.visible = false;
  pastoralOliveMesh.count = 0;
  group.add(pastoralOliveMesh);

  // The canopy cards begin above the root. Give every orchard its own
  // bark pass, including the groves above the last terrace.
  function trunks(canopy:InstancedMesh,body:BufferGeometry){
    const stems=new InstancedMesh(body,mats.assetTimberMat,canopy.instanceMatrix.count);
    stems.name=canopy.name+" · bark";
    // Match `treeCypress`/`treeBroadleaf` pools (`receiveShadow=true` + `USE_INSTANCING_COLOR`) -> 0 extra programs!
    stems.receiveShadow=true;
    ensureWhiteInstanceColor(stems, canopy.instanceMatrix.count);
    stems.visible=false;
    stems.frustumCulled=false;
    group.add(stems);
    return stems;
  }
  const cypressTrunks=trunks(pastoralCypressMesh,assets.treeCypress.body);
  const oliveTrunks=trunks(pastoralOliveMesh,assets.treeBroadleaf.body);
  function rootTrees(canopy:InstancedMesh,stems:InstancedMesh){
    const a=canopy.instanceMatrix.array;
    for(let i=12;i<16*canopy.count;i+=16)a[i+1]=ground(a[i]!,a[i+2]!)-.06;
    stems.count=canopy.count;
    stems.instanceMatrix.array.set(a.subarray(0,16*canopy.count));
    stems.instanceMatrix.needsUpdate=true;
  }

  const buildPastoralFarmsteadGeo = (): BufferGeometry => {
    // Refined low-poly Mediterranean limestone farmhouse: weathered plinth, sun-baked warm travertine walls
    // with shuttered windows & timber door, proud low-pitched burnt-terracotta hip roof & chimney (1 draw call!).
    const pos: number[] = [];
    const norm: number[] = [];
    const col: number[] = [];
    const uv: number[] = [];

    const pushTri = (
      ax: number, ay: number, az: number, au: number, av: number,
      bx: number, by: number, bz: number, bu: number, bv: number,
      cx: number, cy: number, cz: number, cu: number, cv: number,
      r: number, g: number, b: number,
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
      uv.push(au, av, bu, bv, cu, cv);
      col.push(r, g, b, r, g, b, r, g, b);
    };

    const pushQuad = (
      ax: number, ay: number, az: number, au: number, av: number,
      bx: number, by: number, bz: number, bu: number, bv: number,
      cx: number, cy: number, cz: number, cu: number, cv: number,
      dx: number, dy: number, dz: number, du: number, dv: number,
      r: number, g: number, b: number,
    ) => {
      pushTri(ax, ay, az, au, av, bx, by, bz, bu, bv, cx, cy, cz, cu, cv, r, g, b);
      pushTri(ax, ay, az, au, av, cx, cy, cz, cu, cv, dx, dy, dz, du, dv, r, g, b);
    };

    const pushBox = (
      cx: number, y0: number, cz: number, w: number, h: number, d: number,
      r: number, g: number, b: number,
    ) => {
      const x0 = cx - w * 0.5, x1 = cx + w * 0.5;
      const y1 = y0 + h;
      const z0 = cz - d * 0.5, z1 = cz + d * 0.5;
      const uS = w * 0.35, vS = h * 0.35, dS = d * 0.35;
      pushQuad(x0, y1, z1, 0, 0, x1, y1, z1, uS, 0, x1, y1, z0, uS, dS, x0, y1, z0, 0, dS, r * 1.03, g * 1.03, b * 1.02);
      pushQuad(x0, y0, z1, 0, 0, x1, y0, z1, uS, 0, x1, y1, z1, uS, vS, x0, y1, z1, 0, vS, r, g, b);
      pushQuad(x1, y0, z0, 0, 0, x0, y0, z0, uS, 0, x0, y1, z0, uS, vS, x1, y1, z0, 0, vS, r * 0.93, g * 0.93, b * 0.92);
      pushQuad(x1, y0, z1, 0, 0, x1, y0, z0, dS, 0, x1, y1, z0, dS, vS, x1, y1, z1, 0, vS, r * 0.97, g * 0.96, b * 0.95);
      pushQuad(x0, y0, z0, 0, 0, x0, y0, z1, dS, 0, x0, y1, z1, dS, vS, x0, y1, z0, 0, vS, r * 0.90, g * 0.90, b * 0.89);
    };

    // 1. Dressed warm sandstone plinth & sun-baked travertine plaster walls (warm ochre-cream, never stark white)
    pushBox(0, 0.0, 0, 3.06, 0.26, 2.46, 0.63, 0.56, 0.45);
    pushBox(0, 0.26, 0, 2.86, 1.56, 2.26, 0.81, 0.72, 0.58);
    // Warm cedar timber eave fascia cornice
    pushBox(0, 1.76, 0, 2.98, 0.09, 2.38, 0.46, 0.32, 0.22);

    // 2. Cedar doorway & shuttered Mediterranean windows on both front (+Z) and rear (-Z) facades
    pushBox(0, 0.26, 1.15, 0.52, 0.94, 0.08, 0.36, 0.23, 0.15);
    for (const side of [-1, 1] as const) {
      for (const wx of [-0.84, 0.84]) {
        pushBox(wx, 1.02, side * 1.15, 0.42, 0.46, 0.07, 0.30, 0.38, 0.36);
      }
    }
    // Side gable window + terracotta chimney stack
    pushBox(1.45, 1.02, 0, 0.07, 0.46, 0.44, 0.30, 0.38, 0.36);
    pushBox(-0.78, 1.85, -0.45, 0.34, 1.08, 0.34, 0.68, 0.54, 0.42);
    pushBox(-0.78, 2.93, -0.45, 0.42, 0.08, 0.42, 0.56, 0.30, 0.20);

    // 3. Low-pitched hipped Mediterranean terracotta tile roof with proud eaves (rich burnt terracotta, not pastel pink!)
    const rx0 = -1.68, rx1 = 1.68;
    const rz0 = -1.36, rz1 = 1.36;
    const ry0 = 1.84, ry1 = 2.66;
    const ridgeX0 = -0.82, ridgeX1 = 0.82;
    const tr = 0.59, tg = 0.27, tb = 0.17;
    pushQuad(rx0, ry0, rz1, 0, 0, rx1, ry0, rz1, 1.4, 0, ridgeX1, ry1, 0, 1.1, 0.7, ridgeX0, ry1, 0, 0.3, 0.7, tr, tg, tb);
    pushQuad(rx1, ry0, rz0, 0, 0, rx0, ry0, rz0, 1.4, 0, ridgeX0, ry1, 0, 1.1, 0.7, ridgeX1, ry1, 0, 0.3, 0.7, tr * 0.90, tg * 0.90, tb * 0.90);
    pushTri(rx1, ry0, rz1, 0, 0, rx1, ry0, rz0, 1.0, 0, ridgeX1, ry1, 0, 0.5, 0.7, tr * 0.95, tg * 0.95, tb * 0.95);
    pushTri(rx0, ry0, rz0, 0, 0, rx0, ry0, rz1, 1.0, 0, ridgeX0, ry1, 0, 0.5, 0.7, tr * 0.86, tg * 0.86, tb * 0.86);
    // Terracotta ridge cap tile beam
    pushBox(0, ry1 - 0.02, 0, ridgeX1 - ridgeX0 + 0.16, 0.11, 0.16, 0.52, 0.23, 0.14);

    const out = new BufferGeometry();
    out.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
    out.setAttribute("normal", new BufferAttribute(new Float32Array(norm), 3));
    out.setAttribute("color", new BufferAttribute(new Float32Array(col), 3));
    out.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
    out.computeBoundingSphere();
    return out;
  };
  const pastoralFarmGeo = buildPastoralFarmsteadGeo();
  const pastoralFarmMesh = new InstancedMesh(pastoralFarmGeo, mats.assetBodyMat, MAX_PASTORAL_FARMS);
  pastoralFarmMesh.name = "PastoralHillsideFarmsteadsMesh";
  ensureWhiteInstanceColor(pastoralFarmMesh, MAX_PASTORAL_FARMS);
  pastoralFarmMesh.castShadow = false;
  pastoralFarmMesh.receiveShadow = true;
  pastoralFarmMesh.frustumCulled = false;
  pastoralFarmMesh.visible = false;
  pastoralFarmMesh.count = 0;
  group.add(pastoralFarmMesh);

  interface Act2AnnexSpot {
    x: number;
    z: number;
    yaw: number;
    sx: number;
    sy: number;
    sz: number;
    seatIndex: number;
    variant: 0 | 1 | 2 | 3;
    roofHex: number;
  }
  const act2AnnexSpots: Act2AnnexSpot[] = [];
  const activeAct2StackAnchors: Array<{ x: number; y: number; z: number }> = [];
  let lastAct2ActiveCount = 0;
  let lastAct2MeanStackScaleY = 0;

  // OpenEridu Procedural Cyber-Sumer Skyscraper Rendering System (5 dedicated PBR channels with procedural 512×512 PBR textures + box-projected UVs, cached by `blueprintHash`, clickable with full provenance!)
  const skyscraperGroup = new Group();
  skyscraperGroup.name = "OpenEriduSkyscrapers";
  group.add(skyscraperGroup);
  let skyscraperEngine: {
    compileBlueprintGeometry: typeof CompileBlueprintGeometryFn;
    applySkyscraperUVs: typeof ApplySkyscraperUVsFn;
    pbr: ReturnType<typeof CreateSkyscraperPbrTexturesFn>;
  } | null = null;
  let skyscraperEnginePromise: Promise<void> | null = null;
  const ensureSkyscraperEngine = (): void => {
    if (skyscraperEngine || skyscraperEnginePromise) return;
    skyscraperEnginePromise = Promise.all([
      import("./assets/blueprint-compiler"),
      import("./assets/skyscraper-textures"),
    ])
      .then(([bpMod, texMod]) => {
        const pbr = texMod.createSkyscraperPbrTextures(8);
        texMod.applySkyscraperChannelTextures(skyscraperSolidMat, pbr.solid);
        texMod.applySkyscraperChannelTextures(skyscraperMetallicMat, pbr.metallic);
        texMod.applySkyscraperChannelTextures(skyscraperGlazedMat, pbr.glazed);
        texMod.applySkyscraperChannelTextures(skyscraperGlassMat, pbr.glass);
        texMod.applySkyscraperChannelTextures(citadelBasaltApronMat, pbr.solid);
        texMod.applySkyscraperChannelTextures(citadelBasaltPodiumMat, pbr.solid);
        texMod.applySkyscraperChannelTextures(citadelTravertinePodiumMat, pbr.solid);
        skyscraperEngine = {
          compileBlueprintGeometry: bpMod.compileBlueprintGeometry,
          applySkyscraperUVs: texMod.applySkyscraperUVs,
          pbr,
        };
        lastStructureKey = "";
        if (cachedGraph && cachedFrame) {
          rebuild(cachedGraph, cachedFrame, activeView, cachedMetric);
        }
      })
      .catch(() => {
        skyscraperEnginePromise = null;
      });
  };
  const skyscraperSolidMat = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 1.0,
    metalness: 0.06,
    ...(mats.envMap ? { envMap: mats.envMap } : {}),
    envMapIntensity: 0.52,
  });
  mats.applyStageMaterialHook?.(skyscraperSolidMat, { landmark: true, infoHex: 0xe2e6ea, infoRoughness: 0.92 });
  mats.registerEnvMaterial?.(skyscraperSolidMat);
  const skyscraperMetallicMat = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 1.0,
    metalness: 0.84,
    ...(mats.envMap ? { envMap: mats.envMap } : {}),
    envMapIntensity: 1.18,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  mats.applyStageMaterialHook?.(skyscraperMetallicMat, { landmark: true, infoHex: 0xdce1e6, infoRoughness: 0.90 });
  mats.registerEnvMaterial?.(skyscraperMetallicMat);
  const skyscraperGlazedMat = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 1.0,
    metalness: 0.14,
    ...(mats.envMap ? { envMap: mats.envMap } : {}),
    envMapIntensity: 0.96,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  mats.applyStageMaterialHook?.(skyscraperGlazedMat, { landmark: true, infoHex: 0xdfe4e9, infoRoughness: 0.90 });
  mats.registerEnvMaterial?.(skyscraperGlazedMat);
  const skyscraperWhiteoutMat = new MeshStandardMaterial({
    color: 0xe2e6ea,
    roughness: 0.92,
    metalness: 0.0,
  });
  const skyscraperEmissiveMat = new MeshBasicMaterial({
    vertexColors: true,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const skyscraperGlassMat = new MeshStandardMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.62,
    roughness: 1.0,
    metalness: 0.44,
    ...(mats.envMap ? { envMap: mats.envMap } : {}),
    envMapIntensity: 1.18,
    depthWrite: false,
    side: DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1.5,
    polygonOffsetUnits: -1.5,
  });
  mats.registerEnvMaterial?.(skyscraperGlassMat);
  // Sculpted Cyber-Sumer Citadel Plaza & Stepped Stone Plinth kit (carved ashlar PBR textures loaded lazily with towers!)
  const citadelApronGeo = makeWorldTiledBox(1.0, 0.24, 1.0, 0.20);
  citadelApronGeo.translate(0, 0.12, 0);
  const citadelPlinthGeo = makeWorldTiledBox(1.0, 0.56, 1.0, 0.24);
  citadelPlinthGeo.translate(0, 0.44, 0);
  const citadelCurbGeo = makeWorldTiledBox(1.0, 0.34, 1.0, 0.22);
  citadelCurbGeo.translate(0, 0.17, 0);
  const citadelBollardGeo = new CylinderGeometry(0.15, 0.22, 1.15, 6);
  citadelBollardGeo.translate(0, 0.78, 0);
  const citadelLampGeo = new BoxGeometry(0.24, 0.24, 0.24);
  citadelLampGeo.translate(0, 1.44, 0);
  const citadelBasaltApronMat = new MeshStandardMaterial({
    color: 0x524640,
    roughness: 1.0,
    metalness: 0.08,
    ...(mats.envMap ? { envMap: mats.envMap } : {}),
    envMapIntensity: 0.42,
  });
  citadelBasaltApronMat.bumpScale = 0.22;
  mats.applyStageMaterialHook?.(citadelBasaltApronMat, { surfaceKind: "ground", infoHex: 0xe2e6ea, infoRoughness: 0.94 });
  mats.registerEnvMaterial?.(citadelBasaltApronMat);
  const citadelBasaltPodiumMat = new MeshStandardMaterial({
    color: 0x3b312d,
    roughness: 1.0,
    metalness: 0.14,
    ...(mats.envMap ? { envMap: mats.envMap } : {}),
    envMapIntensity: 0.48,
  });
  citadelBasaltPodiumMat.bumpScale = 0.26;
  mats.applyStageMaterialHook?.(citadelBasaltPodiumMat, { landmark: true, infoHex: 0xdfe4e8, infoRoughness: 0.93 });
  mats.registerEnvMaterial?.(citadelBasaltPodiumMat);
  const citadelTravertinePodiumMat = new MeshStandardMaterial({
    color: 0xcab698,
    roughness: 1.0,
    metalness: 0.06,
    ...(mats.envMap ? { envMap: mats.envMap } : {}),
    envMapIntensity: 0.46,
  });
  citadelTravertinePodiumMat.bumpScale = 0.26;
  mats.applyStageMaterialHook?.(citadelTravertinePodiumMat, { landmark: true, infoHex: 0xe2e6ea, infoRoughness: 0.93 });
  mats.registerEnvMaterial?.(citadelTravertinePodiumMat);
  const citadelLampMat = new MeshBasicMaterial({
    color: 0xffc66e,
    toneMapped: false,
  });
  // 5 shared InstancedMeshes for all skyscraper courtyards (cuts ~650 non-instanced Mesh draws on dense skylines!)
  const citadelApronInst = new InstancedMesh(citadelApronGeo, citadelBasaltApronMat, 128);
  citadelApronInst.receiveShadow = true;
  citadelApronInst.castShadow = false;
  citadelApronInst.frustumCulled = false;
  citadelApronInst.count = 0;
  citadelApronInst.visible = false;

  const citadelPlinthInst = new InstancedMesh(citadelPlinthGeo, citadelBasaltPodiumMat, 128);
  citadelPlinthInst.receiveShadow = true;
  citadelPlinthInst.castShadow = true;
  citadelPlinthInst.frustumCulled = false;
  citadelPlinthInst.count = 0;
  citadelPlinthInst.visible = false;

  const citadelCurbInst = new InstancedMesh(citadelCurbGeo, citadelBasaltPodiumMat, 1024);
  citadelCurbInst.receiveShadow = true;
  citadelCurbInst.castShadow = false;
  citadelCurbInst.frustumCulled = false;
  citadelCurbInst.count = 0;
  citadelCurbInst.visible = false;

  const citadelBollardInst = new InstancedMesh(citadelBollardGeo, citadelBasaltPodiumMat, 1024);
  citadelBollardInst.receiveShadow = true;
  citadelBollardInst.castShadow = false;
  citadelBollardInst.frustumCulled = false;
  citadelBollardInst.count = 0;
  citadelBollardInst.visible = false;

  const citadelLampInst = new InstancedMesh(citadelLampGeo, citadelLampMat, 1024);
  citadelLampInst.receiveShadow = false;
  citadelLampInst.castShadow = false;
  citadelLampInst.frustumCulled = false;
  citadelLampInst.count = 0;
  citadelLampInst.visible = false;

  const _ctMat4 = new Matrix4();
  const _ctPos = new Vector3();
  const _ctQuat = new Quaternion();
  const _ctScale = new Vector3();
  const _ctEuler = new Euler();
  const setCourtyardInstance = (
    inst: InstancedMesh,
    idx: number,
    baseX: number,
    baseY: number,
    baseZ: number,
    yaw: number,
    lx: number,
    ly: number,
    lz: number,
    sx: number,
    sy: number,
    sz: number,
  ): void => {
    if (idx >= inst.instanceMatrix.count) return;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    _ctPos.set(baseX + lx * c + lz * s, baseY + ly, baseZ - lx * s + lz * c);
    _ctEuler.set(0, yaw, 0);
    _ctQuat.setFromEuler(_ctEuler);
    _ctScale.set(sx, sy, sz);
    _ctMat4.compose(_ctPos, _ctQuat, _ctScale);
    inst.setMatrixAt(idx, _ctMat4);
  };
  interface CompiledBlueprintCacheEntry {
    solidGeometry: BufferGeometry;
    metallicGeometry?: BufferGeometry | null;
    glazedGeometry?: BufferGeometry | null;
    emissiveGeometry: BufferGeometry;
    glassGeometry?: BufferGeometry | null;
    bounds: { width: number; depth: number; height: number };
  }
  const compiledBlueprintCache = new Map<string, CompiledBlueprintCacheEntry>();
  interface PlacedSkyscraper {
    id: string;
    blueprint: BlueprintRecord;
    tower: CityTowerPlacement;
    root: Group;
    solidMesh: Mesh;
    metallicMesh: Mesh | null;
    glazedMesh: Mesh | null;
    emissiveMesh: Mesh;
    glassMesh: Mesh | null;
    apronMesh?: Mesh;
    plinthMeshes?: Mesh[];
    lampMeshes?: Mesh[];
    isBasaltTheme: boolean;
    x: number;
    z: number;
    yaw: number;
    height: number;
    halfW: number;
    halfD: number;
    riseStartSec?: number;
    selectable: SelectedBuilding;
  }
  const placedSkyscrapers: PlacedSkyscraper[] = [];
  let skylineBounds = {
    towerCount: 0,
    maxHeight: 0,
    centerX: 0,
    centerZ: 0,
    spanRadius: 0,
    minX: 0,
    maxX: 0,
    minZ: 0,
    maxZ: 0,
  };

  // Sumer-Steampunk 10-Level × 4-Style Instanced Architecture System (dead at boot while `useStyledMode = false`)
  const styledMeshCache = null as unknown as ReturnType<typeof CreateStyledMeshCacheFn>;
  const getRoleLevelSpec = null as unknown as typeof GetRoleLevelSpecFn;
  const styledCityGroup = new Group();
  styledCityGroup.name = "SumerSteampunkStyledCity";
  group.add(styledCityGroup);
  let activeArchitecturalStyle: ArchitecturalStyleId = DEFAULT_ARCHITECTURAL_STYLE;
  let architecturalStyleExplicit = false;
  let activeCrossStyleStack: CrossStyleStack | null = null;
  let levelPreviewOverride: number | null = null;
  let lastEffectiveCityTier = -1;
  let lastStyledCastleCrownY = 14.5;
  let lastHarborCrownY = 10.5;
  let morphAnimStartSec = -1;
  const wallClockNowSec = () => (typeof performance !== "undefined" ? performance.now() : Date.now()) * 0.001;
  let morphOriginX = 0;
  let morphOriginZ = 0;
  let selectedBuildingId: string | null = null;
  let hoveredBuildingId: string | null = null;

  interface StyledChannelEntry {
    mesh: Mesh;
    channel: "solid" | "metallic" | "glazed" | "emissive" | "glass";
    style: ArchitecturalStyleId;
  }
  interface StyledPickBucket {
    mesh: InstancedMesh | Mesh;
    isInstanced: boolean;
    selectables: SelectedBuilding[];
    height: number;
  }
  const styledChannelMeshes: StyledChannelEntry[] = [];
  const styledPickBuckets: StyledPickBucket[] = [];
  const styledEconomicAnchors: EconomicBuildingAnchor[] = [];
  const steampunkSteamAnchors: Array<{ x: number; y: number; z: number }> = [];

  const resolveSteampunkChannelMat = (
    style: ArchitecturalStyleId,
    channel: "solid" | "metallic" | "glazed" | "emissive" | "glass",
    _isWhiteout: boolean,
  ): Material => {
    // Cold Dawn #3: NEVER swap to skyscraperWhiteoutMat (`Δprograms = 0`) — all channels compile permanent uWhiteout + uStageWhiteout shaders!
    const set = mats.steampunkStyles?.[style];
    if (set) {
      if (channel === "solid") return set.solid;
      if (channel === "metallic") return set.metallic;
      if (channel === "glazed") return set.glazed;
      if (channel === "emissive") return set.emissive;
      return set.glass;
    }
    if (channel === "solid") return skyscraperSolidMat;
    if (channel === "metallic") return skyscraperMetallicMat;
    if (channel === "glazed") return skyscraperGlazedMat;
    if (channel === "emissive") return skyscraperEmissiveMat;
    return skyscraperGlassMat;
  };

  const syncStyledCityMaterials = (isWhiteout: boolean, isMacro: boolean) => {
    const showGlass = !isWhiteout && !isMacro;
    for (let i = 0; i < styledChannelMeshes.length; i++) {
      const entry = styledChannelMeshes[i]!;
      if (entry.channel === "emissive") {
        entry.mesh.visible = !isWhiteout;
      } else if (entry.channel === "glass") {
        entry.mesh.visible = showGlass;
      }
      // Zero `.material =` swaps (`Δprograms = 0`): solid/metallic/glazed shade via shared uWhiteout & uStageWhiteout uniforms!
    }
  };

  const formatNextMilestone = (level: number): string => {
    const clamped = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(level)));
    if (clamped >= MAX_BUILDING_LEVEL) {
      return "Apex L12 Reached — Full Classic Roman-Eridu Imperial silhouette";
    }
    const next = BUILDING_LEVEL_MILESTONES[clamped];
    return next ? `L${next.level} ${next.title} — ${next.visualUnlock}` : `Level ${clamped + 1}`;
  };

  const pushCompiledMeshToStyledGroup = (
    compiled: CompiledSteampunkMesh,
    x: number,
    y: number,
    z: number,
    ry: number,
    sx: number,
    sy: number,
    sz: number,
    style: ArchitecturalStyleId,
    isWhiteout: boolean,
    isMacro: boolean,
    selectable: SelectedBuilding | null,
  ) => {
    const holder = new Group();
    holder.position.set(x, y, z);
    holder.rotation.y = ry;
    holder.scale.set(sx, sy, sz);

    const addPart = (
      geo: BufferGeometry | undefined,
      channel: "solid" | "metallic" | "glazed" | "emissive" | "glass",
      castShadow: boolean,
      receiveShadow: boolean,
    ): Mesh | null => {
      if (!geo) return null;
      const posAttr = geo.getAttribute("position");
      if (!posAttr || posAttr.count === 0) return null;
      const m = new Mesh(geo, resolveSteampunkChannelMat(style, channel, isWhiteout));
      m.castShadow = castShadow;
      m.receiveShadow = receiveShadow;
      m.frustumCulled = false;
      if (channel === "emissive") m.visible = !isWhiteout;
      if (channel === "glass") {
        m.renderOrder = 4;
        m.visible = !isWhiteout && !isMacro;
      }
      holder.add(m);
      styledChannelMeshes.push({ mesh: m, channel, style });
      return m;
    };

    const solidMesh = addPart(compiled.solid, "solid", true, true);
    addPart(compiled.metallic, "metallic", true, true);
    addPart(compiled.glazed, "glazed", true, true);
    addPart(compiled.emissive, "emissive", false, false);
    addPart(compiled.glass, "glass", false, false);
    styledCityGroup.add(holder);

    if (solidMesh && selectable) {
      styledPickBuckets.push({
        mesh: solidMesh,
        isInstanced: false,
        selectables: [selectable],
        height: compiled.bounds.height * sy,
      });
    }
  };
  let lastFocusX = 0;
  let lastFocusZ = 0;

  // Cached state
  let cachedGraph: CityRoadGraph | null = null;
  let cachedFrame: ResearchDayFrame | null = null;
  let activeView: InfoView = "city";
  let cachedMetric: PolicyMetric = "policies";
  let currentAltitude = 140;
  let seatPolicyT = new Float32Array(MAX_AGENTS);
  let seatRouteHex = new Uint32Array(MAX_AGENTS);
  let castleRouteHex = 0;
  let harborRouteHex = 0;
  let selectedSeatIdx = -1;
  let selectedSeatHex = 0;
  let routeRevision = 0;
  let routeContext: {
    tradeGood?: string;
    selectedSeat: string | null;
    cartFilter: "all" | "policy" | "hand";
    signalFilter: "all" | "direct" | "market";
  } = { selectedSeat: null, cartFilter: "all", signalFilter: "all" };
  let seatAwakeKind: ("awake" | "asleep" | "signal_wake")[] = [];
  let showAgentPawns = true;
  let tradeProducerGood: TradeProducerGood = "none";
  let lastAnimClockSec = 0;
  let lastBuiltSourceId: string | null = null;
  let lastBuiltDay = -999;
  let prevPlacedLotKeys = new Set<string>();
  let prevLotPositions = new Map<string, { x: number; z: number }>();
  let prevLotParcelCoords = new Map<string, { x: number; z: number }>();
  let prevCoordToSlot = new Map<string, string>();
  let prevApexSeats = new Set<number>();
  let externalAgentCharacters = false;
  let externalHarborShips = false;
  let cachedHarborBerth: HarborBerthAnchor = {
    x: riverCenterX(-15) + riverHalfWidth(-15) + 1.35,
    z: -15,
    bankX: riverCenterX(-15) + riverHalfWidth(-15),
    pierX: riverCenterX(-15) + riverHalfWidth(-15) - 3.6,
    channelX: riverCenterX(-15) + riverHalfWidth(-15) * 0.34,
    side: 1,
    yaw: 0,
  };
  let cachedHarborPharos: HarborPharosAnchor = {
    enabled: false,
    x: cachedHarborBerth.x,
    y: 0.24,
    z: cachedHarborBerth.z,
    radius: 0.7,
    height: 1.13,
    tier: 1,
    poolKey: "harbor",
  };
  let cachedUrbanBounds = {
    minX: -64,
    maxX: 64,
    minZ: -64,
    maxZ: 64,
    centerX: 0,
    centerZ: 0,
    radius: 64,
  };
  let cachedHasForumTheatre = false;
  const districtPlazaAnchors = new Map<string, DistrictPlazaAnchor>();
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
    // Sprint 3 Wave 2: Kill the old red Policy Density heat-tint carpet in Policy Lens & Agent Stage!
    blockHeatMesh.visible = view === "awake";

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
    guildPlazaMesh.visible = plazaCount > 0;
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

  // Viewer render distance: thresholds are evaluated against an EFFECTIVE altitude (`raw / mult`) so `far`/`ultra`
  // keep crisp full street-level architecture, props & trees across vast sweeping vistas. Default `1.0` = legacy.
  let renderDistMult = 1.0;
  let rawLodAltitude = currentAltitude;
  let lodForceMax = false;
  const detailRadius = () => (lodForceMax ? Infinity : 108 * renderDistMult);

  function setLodAltitude(altitude: number) {
    rawLodAltitude = altitude;
    applyLodVisibility(lodForceMax ? 0 : altitude / renderDistMult);
  }

  function setLodForceMax(forceMax: boolean) {
    if (lodForceMax === forceMax) return;
    lodForceMax = forceMax;
    applyLodVisibility(lodForceMax ? 0 : rawLodAltitude / renderDistMult);
  }

  function setRenderDistanceMultiplier(mult: number) {
    const next = Math.max(0.4, Math.min(3.0, Number.isFinite(mult) ? mult : 1));
    if (Math.abs(next - renderDistMult) < 1e-4) return;
    renderDistMult = next;
    // Re-evaluates tiers AND the per-bucket street detail radius in one pass.
    applyLodVisibility(lodForceMax ? 0 : rawLodAltitude / renderDistMult);
  }

  function getDecorAnchors() {
    const fountains: Array<{ x: number; y: number; z: number }> = [];
    const markets: Array<{ x: number; y: number; z: number; yaw: number }> = [];
    const fountainPool = pools.get("decorFountainPlaza");
    if (fountainPool) {
      for (const e of fountainPool.entries) fountains.push({ x: e.x, y: e.y, z: e.z });
    }
    const stallPool = pools.get("decorMarketStall");
    if (stallPool) {
      const treePools = [pools.get("treeBroadleaf"), pools.get("treeCypress"), pools.get("treeStonePine")];
      const clearSq = 4.2 * 4.2;
      const castleCenterZ0 = (cachedGraph?.nodes[0]?.z ?? 0) + 5.0;
      const castleCenterX0 = cachedGraph?.nodes[0]?.x ?? 0;
      for (const e of stallPool.entries) {
        if (Math.hypot(e.x - castleCenterX0, e.z - castleCenterZ0) < 16.5) continue;
        let hitsTree = false;
        for (const tp of treePools) {
          if (!tp) continue;
          for (const t of tp.entries) {
            const dx = e.x - t.x;
            const dz = e.z - t.z;
            if (dx * dx + dz * dz < clearSq) {
              hitsTree = true;
              break;
            }
          }
          if (hitsTree) break;
        }
        if (!hitsTree) markets.push({ x: e.x, y: e.y, z: e.z, yaw: e.ry });
      }
    }
    return { fountains, markets };
  }

  let lodMicroLatched = true;
  let lodMediumLatched = true;

  function applyLodVisibility(altitude: number) {
    if (lodForceMax) altitude = 0;
    // Retain individual city lots even at regional altitude. Reserve the
    // aggregated massing overlay for analytical maps at their furthest zoom.
    if(activeView==="city")altitude=Math.min(379,altitude);
    currentAltitude = altitude;
    // ±10% altitude hysteresis on LOD tier transitions so stationary/gentle zoom never chatters (#988)
    let tier: LodTierName = currentLodTier;
    if (tier === "street_full") {
      if (altitude >= 126) tier = altitude < 165 ? "district_clean" : altitude < 380 ? "wide_landmarks" : "macro_regional";
    } else if (tier === "district_clean") {
      if (altitude < 104) tier = "street_full";
      else if (altitude >= 180) tier = altitude < 380 ? "wide_landmarks" : "macro_regional";
    } else if (tier === "wide_landmarks") {
      if (altitude < 104) tier = "street_full";
      else if (altitude < 150) tier = "district_clean";
      else if (altitude >= 395) tier = "macro_regional";
    } else {
      if (altitude < 104) tier = "street_full";
      else if (altitude < 150) tier = "district_clean";
      else if (altitude < 360) tier = "wide_landmarks";
    }
    currentLodTier = tier;

    if (lodMicroLatched && altitude >= 128) lodMicroLatched = false;
    else if (!lodMicroLatched && altitude < 108) lodMicroLatched = true;
    if (lodMediumLatched && altitude >= 198) lodMediumLatched = false;
    else if (!lodMediumLatched && altitude < 170) lodMediumLatched = true;
    const showMicro = lodMicroLatched;
    const showMedium = lodMediumLatched;
    const showBuildings = tier !== "macro_regional";
    const showAnims = tier === "street_full" || tier === "district_clean";
    const useDistrictLod = tier !== "street_full";

    let visiblePools = 0;
    let culledDetail = 0;

    for (const pool of pools.values()) {
      let vis = false;
      if (pool.key === "agentMeeple") {
        // Keep oversized legacy agent pawn mascot hidden in Classic city view so 1.68m Roman walkers own the street scale;
        // full markers remain visible in the dedicated "agents" lens (#894 #7).
        vis = !externalAgentCharacters && showAgentPawns && activeView === "agents" && showBuildings && !machineEraVisual.active;
      } else if (pool.lodCategory === "macro_landmark") {
        vis = true;
      } else if (pool.lodCategory === "landmark" || pool.lodCategory === "building" || pool.lodCategory === "park") {
        vis = showBuildings;
      } else if (pool.lodCategory === "world") {
        // Keep trees, orchards & fields PRESENT alongside buildings as ultra-cheap boxy silhouettes through wide_landmarks (`< 380u`),
        // culling cleanly with buildings at `macro_regional` (`>= 380u`) -> ZERO jarring tree/farm pop-outs at District/Region zoom!
        vis = showBuildings;
      } else if (pool.lodCategory === "medium_decor") {
        vis = showMedium;
      } else if (pool.lodCategory === "micro") {
        vis = pool.key === "riverReeds" ? altitude < 220 : showMicro;
      }
      pool.updateDistanceLod(lastFocusX, lastFocusZ, useDistrictLod, detailRadius());
      pool.setVisible(vis, vis && showAnims);
      if (pool.entries.length > 0) {
        if (vis) visiblePools++;
        else culledDetail++;
      }
    }

    const isMacro = tier === "macro_regional";
    const macroChanged = isMacro !== lastIsMacro;
    lastIsMacro = isMacro;
    // Hide legacy Agent ground halos & vertical yellow cones when external 3D robot characters are active OR in Act II Machine Era!
    agentHaloMesh.visible = !externalAgentCharacters && showAgentPawns && activeView === "agents" && !isMacro && !machineEraVisual.active && agentHaloMesh.count > 0;
    agentBeamMesh.visible = !externalAgentCharacters && showAgentPawns && activeView === "agents" && altitude > 48 && !isMacro && !machineEraVisual.active && agentBeamMesh.count > 0;
    macroMassingMesh.visible = isMacro;
    compoundPlinthMesh.visible = !isMacro && compoundPlinthMesh.count > 0;
    guildPlazaMesh.visible = !isMacro && guildPlazaMesh.count > 0;
    // Keep urban lot foundation pads cohesive with boxy silhouette buildings through Region zoom, hiding only at Macro (`>= 380u`)!
    cityBlockPadMesh.visible = !isMacro && cityBlockPadMesh.count > 0;
    const showHarborDetails = !isMacro;
    harborDeckMesh.visible = showHarborDetails && harborDeckMesh.count > 0;
    harborBollardMesh.visible = showHarborDetails && altitude < 185 && harborBollardMesh.count > 0;
    harborCraneMesh.visible = showHarborDetails && harborCraneMesh.count > 0;
    harborAmphoraMesh.visible = showHarborDetails && altitude < 165 && harborAmphoraMesh.count > 0;
    const showSailingBarges = !externalHarborShips && activeView === "city" && altitude < 240;
    if (act2BargeBodyMesh) act2BargeBodyMesh.visible = showSailingBarges && act2BargeBodyMesh.count > 0;
    bargeWakeMesh.visible = showSailingBarges && bargeWakeMesh.count > 0;
    const showAct2Annexes = !isMacro && machineEraVisual.active && activeView === "city" && lastAct2ActiveCount > 0;
    setAct2ExpansionVisible(showAct2Annexes);
    // LOD-cull translucent skyscraper & styled-city glass sheets only at extreme macro altitude while keeping solid towers & beacons crisp across the valley
    const showTowerGlass = activeView === "city" && !isMacro;
    for (let si = 0; si < placedSkyscrapers.length; si++) {
      const sk = placedSkyscrapers[si]!;
      if (sk.glassMesh) sk.glassMesh.visible = showTowerGlass;
    }
    syncStyledCityMaterials(activeView !== "city", isMacro);
    if (machineEraVisual.active && activeView === "city") {
      updateAct2Spectacle(lastAnimClockSec);
    }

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
        pool.updateDistanceLod(lastFocusX, lastFocusZ, false, detailRadius());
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
        pool.commit(
          activeView,
          seatPolicyT,
          seatAwakeKind,
          boost,
          tradeProducerGood,
          seatRouteHex,
          castleRouteHex,
          harborRouteHex,
          routeRevision,
          selectedSeatIdx,
          selectedSeatHex,
        );
      }
    }
  }

  function getAgentPawnPositions(): Map<string, { x: number; y: number; z: number }> {
    return agentPawnPositions;
  }

  function getQuarterBlockPlacements(): ReadonlyArray<{ x: number; z: number; halfW: number; halfD: number; yaw: number }> {
    return placedQuarterBlocks;
  }

  // Bind the data mark to the exact authored lot, even when a guild
  // occupies an overflow parcel away from the nominal district centre.
  type Target = { bucket:PoolBucket; index:number; rank:number; x:number; z:number; width:number };
  const sites=new Map<string,Target>();
  function scoreSites() {
    sites.clear();
    for(const pool of pools.values())for(const bucket of pool.buckets){
      for(let index=0; index<bucket.entryIndices.length;index++){
        const e=pool.entries[bucket.entryIndices[index]!]!;
        const castle=e.selectable?.id==="castle-core";
        if(!castle && (e.seatIndex<0 || e.selectable?.kind!=="role"))continue;
        const seat=castle?"castle":cachedFrame?.agents[e.seatIndex]?.seat;
        const n=cachedGraph?.nodes[e.seatIndex+1];
        if(!seat || !n)continue;
        const rank=(e.isGuildHall?1e6:0)-Math.hypot(n.x-e.x,n.z-e.z);
        if((sites.get(seat)?.rank??-Infinity)>=rank)continue;
        sites.set(seat,{bucket,index,rank,x:e.x,z:e.z,width:castle?12:6.4});
      }
    }
    const result=new Map<string,Site>(sites);
    cachedFrame?.agents.forEach((a,i)=>{
      const n=cachedGraph?.nodes[i+1];
      if(n && !result.has(a.seat))result.set(a.seat,{x:n.x,z:n.z,width:6.4});
    });
    return result;
  }

  // Scores and analytical views use the original unbatched slots. Mask
  // only during the score pass and restore before picking or the next
  // left-hand draw. Growth and inspection retain the original transforms.
  const hiddenSlots:{mesh:InstancedMesh; index:number; matrix:Matrix4}[]=[];
  const emptySlot=new Matrix4().makeScale(0,0,0);
  function drawWithColumns(seats:ReadonlyMap<string,unknown>,draw:()=>void){
    let count=0;
    try{
      for(const [seat,{bucket,index}] of sites){
        if(!seats.has(seat))continue;
        for(const mesh of [bucket.body,bucket.roof,bucket.anim]){
          if(!mesh || index>=mesh.count)continue;
          const slot=hiddenSlots[count++]??={mesh,index,matrix:new Matrix4()};
          slot.mesh=mesh;slot.index=index;
          mesh.getMatrixAt(index,slot.matrix);
          mesh.setMatrixAt(index,emptySlot);
          mesh.instanceMatrix.needsUpdate=true;
        }
      }
      draw();
    } finally {
      for(let i=0;i<count;i++){
        const {mesh,index,matrix}=hiddenSlots[i]!;
        mesh.setMatrixAt(index,matrix);
        mesh.instanceMatrix.needsUpdate=true;
      }
    }
  }

  let cachedRoadFootprints: BuildingRoadFootprint[] = [];
  let roadFootprintsDirty = true;

  function getBuildingRoadFootprints(): ReadonlyArray<BuildingRoadFootprint> {
    if (!roadFootprintsDirty) return cachedRoadFootprints;
    roadFootprintsDirty = false;
    const out: BuildingRoadFootprint[] = [];
    for (const pool of pools.values()) {
      if (
        pool.key === "agentMeeple" ||
        pool.key === "bridgeArch" ||
        pool.key.startsWith("harbor") ||
        pool.key === "riverBarge"
      ) {
        continue;
      }
      const isCivicDecor =
        pool.key === "decorFountainPlaza" ||
        pool.key === "decorParkGarden" ||
        pool.key === "decorGazebo" ||
        pool.key === "decorStatuePlinth" ||
        pool.key === "decorMarketStall";
      const isRockObstacle = pool.key === "rockOutcrop" || pool.key === "macroAqueductRock";
      if (!isRockObstacle && (pool.key.startsWith("decorAqueduct") || pool.key.startsWith("macroAqueduct"))) continue;
      if (
        !isCivicDecor &&
        !isRockObstacle &&
        pool.lodCategory !== "building" &&
        pool.lodCategory !== "landmark" &&
        pool.lodCategory !== "macro_landmark"
      ) {
        continue;
      }
      const hx = pool.meshHalfX;
      const hz = pool.meshHalfZ;
      const site =
        !isCivicDecor && !isRockObstacle && pool.bundle.roof && pool.lodCategory === "building" && !/farm|field|tree/i.test(pool.key)
          ? roofSite(pool.bundle.roof)
          : null;
      for (let i = 0; i < pool.entries.length; i++) {
        const e = pool.entries[i]!;
        const pose=e.plot?.pose ?? e;
        const c=Math.cos(pose.ry),s=Math.sin(pose.ry);
        out.push({
          // A common dormer cannot straddle two different roof profiles.
          roofSite:site && site.y*pose.sy>2.6 && !(e.plot?.style && yards[e.plot.role]==="residence") ? {
            x:pose.x+site.x*pose.sx*c+site.z*pose.sz*s,
            y:e.y+site.y*pose.sy,
            z:pose.z+site.z*pose.sz*c-site.x*pose.sx*s,
            flat:site.flat,
          }:undefined,
          poolKey: pool.key,
          x: e.x,
          z: e.z,
          yaw: e.ry,
          halfW: hx * e.sx,
          halfD: hz * e.sz,
          height: e.y + pool.bundle.bounds.height * pose.sy,
          guild: e.isGuildHall && e.seatIndex >= 0
            ? {seat:e.seatIndex, top:e.y+pool.bundle.bounds.height*e.sy, tile:e.roofColorHex}
            : undefined,
        });
      }
    }
    cachedRoadFootprints = out;
    return cachedRoadFootprints;
  }

  let cachedEconomicAnchors: EconomicBuildingAnchor[] = [];
  let economicAnchorsDirty = true;

  function getEconomicBuildingAnchors(): ReadonlyArray<EconomicBuildingAnchor> {
    if (!economicAnchorsDirty) return cachedEconomicAnchors;
    economicAnchorsDirty = false;
    const out: EconomicBuildingAnchor[] = [];
    const seenIds = new Set<string>();
    const agents = cachedFrame?.agents ?? [];

    for (const pool of pools.values()) {
      const k = pool.key;
      if (
        k === "agentMeeple" ||
        k === "bridgeArch" ||
        k === "riverBarge" ||
        k.startsWith("decor") ||
        k.startsWith("macroAqueduct") ||
        k.startsWith("ruralEdgeFarm") ||
        k.startsWith("tree") ||
        k.startsWith("park")
      ) {
        continue;
      }
      const isHarbor = k.startsWith("harbor");
      const isCastle = k.startsWith("castle");
      const isWarehouse = k === "warehouse";
      const isMonument = k.startsWith("monument");
      if (
        !isHarbor &&
        !isCastle &&
        !isWarehouse &&
        !isMonument &&
        pool.lodCategory !== "building" &&
        pool.lodCategory !== "landmark" &&
        pool.lodCategory !== "macro_landmark"
      ) {
        continue;
      }

      const hx = pool.meshHalfX;
      const hz = pool.meshHalfZ;
      for (let i = 0; i < pool.entries.length; i++) {
        const e = pool.entries[i]!;
        const sel = e.selectable ?? null;
        const role = sel?.role ?? e.role;
        const kind: EconomicBuildingAnchor["kind"] = isHarbor
          ? "harbor"
          : isCastle
            ? "castle"
            : isWarehouse
              ? "warehouse"
              : isMonument || sel?.kind === "monument"
                ? "monument"
                : "role";
        if (kind === "role" && !role) continue;

        const baseId = sel?.id ?? `${k}-${e.seatIndex}-${i}`;
        const id = seenIds.has(baseId) ? `${baseId}#${i}` : baseId;
        seenIds.add(id);

        const seat =
          sel?.seat ??
          (e.seatIndex >= 0 && e.seatIndex < agents.length ? agents[e.seatIndex]!.seat : null);
        out.push({
          id,
          seat,
          kind,
          role,
          monumentName: sel?.monumentName,
          poolKey: k,
          x: e.x,
          z: e.z,
          yaw: e.ry,
          halfW: Math.max(0.9, hx * e.sx),
          halfD: Math.max(0.9, hz * e.sz),
          working: sel?.working ?? (isWarehouse || isHarbor || isCastle ? 1 : 0),
          starved: sel?.starved ?? 0,
          level: sel?.level ?? 1,
        });
      }
    }
    for (let si = 0; si < styledEconomicAnchors.length; si++) {
      const sa = styledEconomicAnchors[si]!;
      const id = seenIds.has(sa.id) ? `${sa.id}#s${si}` : sa.id;
      seenIds.add(id);
      out.push(id === sa.id ? sa : { ...sa, id });
    }
    cachedEconomicAnchors = out;
    return cachedEconomicAnchors;
  }

  function setPastoralVisible(show: boolean) {
    // §1.2: keep trees visible in survey plate lenses (shaded via uStageTreeCol); hide rural farmhouses/decor.
    cypressTrunks.visible = cypressTrunks.count > 0;
    oliveTrunks.visible = oliveTrunks.count > 0;
    pastoralCypressMesh.visible = pastoralCypressMesh.count > 0;
    pastoralOliveMesh.visible = pastoralOliveMesh.count > 0;
    const effShow = show && !stageHideDecorActive;
    pastoralFarmMesh.visible = effShow && pastoralFarmMesh.count > 0;
  }

  const ROUTE_ORIGIN_HEX = 0x1e9c8c; // Mineral Teal — Net Exporter / Start (1:1 with Trade legend)
  const ROUTE_DEST_HEX = 0xd66238;   // Fired Terracotta — Net Importer / Reader (1:1 with Trade legend)
  const ROUTE_BOTH_HEX = 0x7a7ab8;   // Slate-Lavender — Balanced Hub (1:1 with Trade legend)
  const ROUTE_SELECTED_HEX = 0x0ea5e9; // Sky Cyan — Focused Agent
  // §4.4 Policies brass tercile district shade (Light & Dark survey plate palettes)
  const POLICY_SHADE_LIGHT: readonly [number, number, number] = [0xe3c88f, 0xd2a85c, 0xb98636];
  const POLICY_SHADE_DARK: readonly [number, number, number] = [0x3b3a33, 0x5e4d2a, 0x8f6e2c];
  let archPlateTheme: "light" | "dark" = "light";

  function computeSeatRouteColors(frame: ResearchDayFrame, view: InfoView) {
    const n = frame.agents.length;
    if (seatRouteHex.length < n) seatRouteHex = new Uint32Array(n);
    seatRouteHex.fill(0);
    castleRouteHex = 0;
    harborRouteHex = 0;

    // Track the selected agent's signature house color across all non-city lenses so their 3D buildings highlight unmistakably.
    const sel = routeContext.selectedSeat;
    if (sel) {
      const idx = frame.agents.findIndex((a) => a.seat === sel);
      selectedSeatIdx = idx;
      const parsedHex = idx >= 0 ? parseInt(getAgentColorIdentity(frame.agents[idx]!.seat, frame.agents[idx]!.index).baseHex.replace(/^#/, ""), 16) : 0;
      selectedSeatHex = Number.isFinite(parsedHex) && parsedHex > 0 ? parsedHex : 0;
    } else {
      selectedSeatIdx = -1;
      selectedSeatHex = 0;
    }

    // §1.2 & §5: Signals lens has NO district role tint on buildings (bright orange/gold/blue/slate removed).
    if (view === "policies") {
      // §4.4: Each seat's buildings take a brass tint by how many of its policies fired today, in terciles across seats.
      const firedCounts = new Int32Array(n);
      const positive: number[] = [];
      for (let i = 0; i < n; i++) {
        const a = frame.agents[i]!;
        let fired = 0;
        if (a.policies && a.policies.length > 0) {
          for (let pi = 0; pi < a.policies.length; pi++) {
            const p = a.policies[pi]!;
            if ((p.firedToday ?? 0) > 0 || p.outcomeToday === "applied" || p.outcomeToday === "partial") {
              fired++;
            }
          }
        } else {
          fired = Math.max(0, Math.round(a.firingsToday ?? 0));
        }
        firedCounts[i] = fired;
        if (fired > 0) positive.push(fired);
      }
      if (positive.length > 0) {
        positive.sort((a, b) => a - b);
        const palette = archPlateTheme === "dark" ? POLICY_SHADE_DARK : POLICY_SHADE_LIGHT;
        const minPos = positive[0]!;
        const maxPos = positive[positive.length - 1]!;
        for (let i = 0; i < n; i++) {
          const c = firedCounts[i]!;
          if (c <= 0) {
            seatRouteHex[i] = 0;
          } else if (minPos === maxPos) {
            seatRouteHex[i] = palette[1];
          } else {
            // Strictly monotonic percentile rank so seats with equal counts share the exact same tercile band.
            let lessCount = 0;
            for (let j = 0; j < positive.length; j++) {
              if (positive[j]! < c) lessCount++;
              else break;
            }
            const rank = lessCount / positive.length;
            seatRouteHex[i] = rank < 1 / 3 ? palette[0] : rank < 2 / 3 ? palette[1] : palette[2];
          }
        }
      }
      routeRevision++;
      return;
    }

    if (view !== "trade") {
      routeRevision++;
      return;
    }

    const outWeight = new Map<string, number>();
    const inWeight = new Map<string, number>();
    const addEdge = (from: string, to: string, w = 1) => {
      if (!from || !to || from === to || w <= 0) return;
      outWeight.set(from, (outWeight.get(from) ?? 0) + w);
      inWeight.set(to, (inWeight.get(to) ?? 0) + w);
    };
    const cf = routeContext.cartFilter;
    for (const c of frame.carts) {
      if (routeContext.tradeGood && c.good !== routeContext.tradeGood) continue;
      if (cf === "policy" && c.by !== "policy") continue;
      if (cf === "hand" && c.by !== "hand") continue;
      if (sel && c.fromSeat !== sel && c.toSeat !== sel) continue;
      addEdge(c.fromSeat, c.toSeat, Math.max(0, c.qty));
    }

    const roleHex = (id: string): number => {
      if (sel && id === sel) return ROUTE_SELECTED_HEX;
      const o = outWeight.get(id) ?? 0;
      const d = inWeight.get(id) ?? 0;
      if (o <= 0 && d <= 0) return 0;
      if (o > 0 && d <= 0) return ROUTE_ORIGIN_HEX;
      if (d > 0 && o <= 0) return ROUTE_DEST_HEX;
      if (sel) return ROUTE_BOTH_HEX;
      const outShare = o / (o + d);
      if (outShare >= 0.56) return ROUTE_ORIGIN_HEX;
      if (outShare <= 0.44) return ROUTE_DEST_HEX;
      return ROUTE_BOTH_HEX;
    };

    for (let i = 0; i < n; i++) {
      const a = frame.agents[i]!;
      seatRouteHex[i] = roleHex(a.seat);
    }
    castleRouteHex = roleHex("castle");
    harborRouteHex = roleHex("harbor");
    routeRevision++;
  }

  function setPlateTheme(theme: "light" | "dark"): void {
    const next: "light" | "dark" = theme === "dark" ? "dark" : "light";
    if (next === archPlateTheme) return;
    archPlateTheme = next;
    if (cachedFrame && activeView === "policies") {
      computeSeatRouteColors(cachedFrame, activeView);
      const boost = currentAltitude >= 380 ? 1.65 : 1.0;
      for (const pool of pools.values()) {
        pool.commit(
          activeView,
          seatPolicyT,
          seatAwakeKind,
          boost,
          tradeProducerGood,
          seatRouteHex,
          castleRouteHex,
          harborRouteHex,
          routeRevision,
          selectedSeatIdx,
          selectedSeatHex,
        );
      }
    }
  }

  function setRouteContext(next: {
    tradeGood?: string;
    selectedSeat: string | null;
    cartFilter: "all" | "policy" | "hand";
    signalFilter: "all" | "direct" | "market";
  }) {
    const changed =
      routeContext.selectedSeat !== next.selectedSeat ||
      routeContext.cartFilter !== next.cartFilter ||
      routeContext.tradeGood !== next.tradeGood ||
      routeContext.signalFilter !== next.signalFilter;
    routeContext = { ...next };
    if (changed && cachedFrame && activeView !== "city") {
      computeSeatRouteColors(cachedFrame, activeView);
      const boost = currentAltitude >= 380 ? 1.65 : 1.0;
      for (const pool of pools.values()) {
        pool.commit(
          activeView,
          seatPolicyT,
          seatAwakeKind,
          boost,
          tradeProducerGood,
          seatRouteHex,
          castleRouteHex,
          harborRouteHex,
          routeRevision,
          selectedSeatIdx,
          selectedSeatHex,
        );
      }
    }
  }

  function applyView(view: InfoView, policyMetric: PolicyMetric) {
    activeView = view;
    cachedMetric = policyMetric;
    if (!cachedGraph || !cachedFrame) return;
    computeSeatRouteColors(cachedFrame, view);
    updatePlazasAndBlocks(view, policyMetric);
    const isWhiteout = view !== "city";
    setPastoralVisible(!isWhiteout);
    const showAct2Annexes = !isWhiteout && currentLodTier !== "macro_regional" && machineEraVisual.active && lastAct2ActiveCount > 0;
    setAct2ExpansionVisible(showAct2Annexes);
    const boost = currentAltitude >= 380 ? 1.65 : 1.0;
    const useDistrictLod = currentLodTier !== "street_full";
    const isStageView = view === "agents" || view === "policies";
    const isLegacyWhiteout = view !== "city" && !isStageView;
    for (const pool of pools.values()) {
      pool.setWhiteoutHidden(isLegacyWhiteout && WHITEOUT_HIDDEN_DECOR_POOLS.has(pool.key));
      pool.commit(
        view,
        seatPolicyT,
        seatAwakeKind,
        boost,
        tradeProducerGood,
        seatRouteHex,
        castleRouteHex,
        harborRouteHex,
        routeRevision,
        selectedSeatIdx,
        selectedSeatHex,
      );
      pool.updateDistanceLod(lastFocusX, lastFocusZ, useDistrictLod, detailRadius());
    }
    updateSailingRiverBarges(lastAnimClockSec);
    syncAct2SpectacleVisibility();
    // Cold Dawn #3: ZERO whiteout material swaps (`Δprograms = 0`)!
    // Permanent shader paths handle uWhiteout + uStageWhiteout + uStageFlatten; only toggle visibility on lamps/emissives/glass!
    const hideLightDetails = isLegacyWhiteout || stageHideDecorActive;
    const showTowerGlass = !hideLightDetails && currentLodTier !== "macro_regional";
    citadelLampInst.visible = !hideLightDetails && citadelLampInst.count > 0;
    for (let si = 0; si < placedSkyscrapers.length; si++) {
      const sk = placedSkyscrapers[si]!;
      sk.emissiveMesh.visible = !hideLightDetails;
      if (sk.glassMesh) sk.glassMesh.visible = showTowerGlass;
    }
    syncStyledCityMaterials(hideLightDetails, currentLodTier === "macro_regional");
  }

  let stageHideDecorActive = false;
  let stageLastU = 0;
  const isStageLandmarkPool = (key: string): boolean =>
    key.startsWith("castle") || key.startsWith("harbor") || key.startsWith("bridge") || key === "civicMonument";
  const isStageDecorPool = (key: string): boolean =>
    WHITEOUT_HIDDEN_DECOR_POOLS.has(key) ||
    key === "macroAqueductRock" ||
    key === "decorAqueductArch" ||
    key === "decorAqueductCistern" ||
    key === "riverBarge" ||
    key === "stockpileYard" ||
    key.startsWith("ruralEdgeFarm") ||
    key.startsWith("ruralEdgeFlax");

  const applyStageVisibilityToPool = (pool: AssetPool, hideDecor: boolean): void => {
    if (isStageDecorPool(pool.key)) {
      pool.setStageVisibility(hideDecor, false);
    } else if (isStageLandmarkPool(pool.key)) {
      // Keep Castle, Harbor and bridges intact as clean survey plate landmarks.
      pool.setStageVisibility(false, false);
    } else {
      // §1.2: Roofs and crowns stay visible on the survey plate so building silhouettes survive.
      pool.setStageVisibility(false, false);
    }
  };

  /**
   * Survey plate visibility gate: hides only street decor, harbor props, barges and Act-II glow rings
   * while keeping roofs, crowns, trees, Citadel and Harbor intact with zero material swaps (`Δprograms = 0`).
   */
  function setStageVisibility(hideDecor: boolean, uStage: number): void {
    stageHideDecorActive = hideDecor;
    stageLastU = uStage;
    const isLegacyWhiteout = activeView !== "city" && activeView !== "agents" && activeView !== "policies";
    const hideDetails = hideDecor || isLegacyWhiteout;
    if (hideDetails) for (const {mesh} of courts.values()) if (mesh) mesh.visible=false;
    for (const pool of pools.values()) {
      applyStageVisibilityToPool(pool, hideDecor);
    }
    setPastoralVisible(!hideDetails && !isLegacyWhiteout);
    aqueductPlinthMesh.visible = !hideDecor && aqueductPlinthMesh.count > 0;
    aqueductBasinWaterMesh.visible = !hideDecor && aqueductBasinWaterMesh.count > 0;
    harborBollardMesh.visible = !hideDecor && harborBollardMesh.count > 0;
    harborCraneMesh.visible = !hideDecor && harborCraneMesh.count > 0;
    harborAmphoraMesh.visible = !hideDecor && harborAmphoraMesh.count > 0;
    if (act2BargeBodyMesh) act2BargeBodyMesh.visible = !hideDecor && act2BargeBodyMesh.count > 0;
    bargeWakeMesh.visible = !hideDecor && bargeWakeMesh.count > 0;
    if (hideDecor) {
      machineGlowMesh.visible = false;
      twilightPoolMesh.visible = false;
      agentBeamMesh.visible = false;
      agentHaloMesh.visible = false;
      blockHeatMesh.visible = false;
    } else {
      syncAct2SpectacleVisibility();
    }
    citadelLampInst.visible = !hideDetails && citadelLampInst.count > 0;
    const showTowerGlass = !hideDetails && currentLodTier !== "macro_regional";
    for (let si = 0; si < placedSkyscrapers.length; si++) {
      const sk = placedSkyscrapers[si]!;
      sk.emissiveMesh.visible = !hideDetails;
      if (sk.glassMesh) sk.glassMesh.visible = showTowerGlass;
    }
    syncStyledCityMaterials(hideDetails, currentLodTier === "macro_regional");
  }

  /** Pre-build right-half Split Compare overlays (`blockHeatMesh` / `awakeColumnMesh` / route colors) ONCE when Split Compare is toggled or metric changes. */
  function prepareSplitOverlay(view: InfoView, policyMetric: PolicyMetric) {
    cachedMetric = policyMetric;
    if (!cachedGraph || !cachedFrame) return;
    computeSeatRouteColors(cachedFrame, view);
    updatePlazasAndBlocks(view, policyMetric);
  }

  /** Zero-alloc `<0.15ms` Split Compare half toggle: flips prebuilt heatmap/column visibility, exact per-half roof/body colors, whiteout decor hiding & Trade producer highlight with ZERO material swaps (`Δprograms = 0`)! */
  function setSplitOverlayHalf(view: InfoView) {
    blockHeatMesh.visible = view === "awake";
    awakeColumnMesh.visible = view === "awake";
    const isWhiteout = view !== "city";
    // Cold Dawn #3: ZERO `.material =` swaps during split passes (`Δprograms = 0`)!
    const showTowerGlassSplit = !isWhiteout && currentLodTier !== "macro_regional";
    citadelLampInst.visible = !isWhiteout && citadelLampInst.count > 0;
    for (let si = 0; si < placedSkyscrapers.length; si++) {
      const sk = placedSkyscrapers[si]!;
      sk.emissiveMesh.visible = !isWhiteout;
      if (sk.glassMesh) sk.glassMesh.visible = showTowerGlassSplit;
    }
    syncStyledCityMaterials(isWhiteout, currentLodTier === "macro_regional");
    for (const pool of pools.values()) {
      pool.applySplitViewColors(
        view,
        seatPolicyT,
        seatAwakeKind,
        tradeProducerGood,
        seatRouteHex,
        castleRouteHex,
        harborRouteHex,
        routeRevision,
        selectedSeatIdx,
        selectedSeatHex,
      );
      if (!pool.producerGood) continue;
      const highlight =
        view === "trade" &&
        tradeProducerGood !== "none" &&
        (tradeProducerGood === "all" || tradeProducerGood === pool.producerGood);
      pool.setProducerHighlightActive(highlight);
    }
  }

  function roleTierKey(role: BuildingRole, level: number): string {
    const lvl = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(level)));
    if (role === "house") return `houseL${lvl}`;
    if (role === "great house") return lvl <= 3 ? "greatHouse" : `greatHouseL${lvl}`;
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
    if (/theat(er|re)/.test(n)) return "monumentTheatre";
    if (n.includes("market")) return "monumentMarket";
    if (n.includes("tavern")) return "monumentTavern";
    if (n.includes("town")) return "monumentTownHall";
    if (n.includes("church")) return "monumentChurch";
    if (n.includes("temple")) return "monumentTemple";
    return "monumentWatchtower";
  }

  let lastStructureKey = "";
  // Static road constraints are owned by the graph. Retain the last
  // solution at each parcel, including failed fits. Re-evaluate only
  // after a change of position, orientation or authored mesh envelope.
  type Fit = {x:number;z:number;ry:number;sx:number;sz:number;hx:number;hz:number;
    result:Pick<AssetEntry,"x"|"z"|"sx"|"sz">|null};
  const fits=new Map<number,Fit>();
  function survey(graph:CityRoadGraph){
    const roads:OBB2D[]=[];
    for(const seg of graph.roadSegments){
      if(seg.tier==="lane")continue;
      const a=graph.roadNodes[seg.u]!,b=graph.roadNodes[seg.v]!;
      roads.push(segmentToOBB(a.x,a.z,b.x,b.z,seg.width+curbWidthForTier(seg.tier)*2+.14,0));
    }
    const circles=computePavedJunctionCircles(graph.roadNodes,graph.roadSegments);
    const lookup=neighborhood(roads.map(ro=>({ro,r:Math.hypot(ro.halfW,ro.halfD)})),c=>({x:c.ro.x,z:c.ro.z,r:c.r}));
    const junctions=neighborhood(circles,c=>c);
    const blocks=neighborhood(graph.cityBlocks,b=>({x:b.x,z:b.z,r:Math.hypot(b.width,b.depth)*.5+9}));
    return {graph,lookup,junctions,blocks};
  }
  let surveyCache:ReturnType<typeof survey>|undefined;
  function ground(x:number,z:number,_radius?:number):number {
    return valleyGeo.userData.surface(x,z);
  }

  function computeStructureKey(graph: CityRoadGraph, frame: ResearchDayFrame): string {
    // Capture every meaningful visual/architectural tier, construction & farm transition while skipping unchanged day ticks!
    const parts: string[] = [
      frame.sourceId,
      String(frame.agentCount),
      String(graph.cityBlocks.length),
      String(settlementStage(frame.totalBuildings)),
      frame.day>=frame.totalDays || machineEraVisual.active ? 'annex' : 'founding',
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
      // These match the visible farm estate decisions below. Extra units past
      // six clusters change the ledger but cannot add another model.
      const farm = a.roles.farm, flax = a.roles["flax field"];
      const farmCount = `${Math.min(16,farm.count+flax.count)}:${flax.count>farm.count}:${Math.min(3,Math.max(farm.maxLevel,flax.maxLevel))}`;
      // Strictly snapshot-derived pending count (100% invariant to `day-XXX.jsonl` event-404!)
      let snapPending = 0;
      for (const r of Object.values(a.roles)) snapPending += r.pending;
      // Note: `a.awake` is intentionally EXCLUDED from structural key — awake/sleep state updates smoothly without tearing down the city!
      parts.push(`${bBucket}:${gBucket}:${hBucket}:${farmCount}:${snapPending > 0 ? 1 : 0}`);
    }
    parts.push("estates:"+Math.min(36,Math.ceil(frame.agents.reduce((n,a)=>n+a.roles.farm.count+a.roles["flax field"].count,0)/2)));
    if (frame.towers && frame.towers.length > 0) {
      const builtTowers = frame.towers
        .filter((t) => t.builtDay <= frame.day)
        .map((t) => `${t.id}@${t.blueprintId}@${t.level}`)
        .sort();
      parts.push(`T:${builtTowers.join(",")}`);
    }
    const crossKey = activeCrossStyleStack
      ? `${activeCrossStyleStack.base}+${activeCrossStyleStack.body}+${activeCrossStyleStack.crown}`
      : "uniform";
    parts.push(
      `S:${frame.architecturalStyle ?? activeArchitecturalStyle}:${architecturalStyleExplicit ? 1 : 0}:${crossKey}:${levelPreviewOverride ?? "live"}:${frame.cityTierLevel ?? 0}`,
    );
    return parts.join("|");
  }

  /** Choose a clean, bridge-clear, straight river-bank berth near `graph.harborPos` aligned to the exact river tangent. */
  function computeHarborBerth(graph: CityRoadGraph): HarborBerthAnchor {
    const world = worldPlanFor(graph);
    const baseZ = graph.harborPos.z;
    const minBridgeClearZ = 22.0;
    const isBridgeClear = (z: number): boolean => {
      for (let i = 0; i < graph.bridges.length; i++) {
        if (Math.abs(z - graph.bridges[i]!.z) < minBridgeClearZ) return false;
      }
      return true;
    };
    let bestZ = baseZ;
    let bestScore = Infinity;
    const candidates = [0, -6, 6, -12, 12, -18, 18, -26, 26, -34, 34, -44, 44];
    for (let i = 0; i < candidates.length; i++) {
      const z = baseZ + candidates[i]!;
      if (!isBridgeClear(z) || (world.kind === "coastal" &&
          (z > world.seafrontZ - 8 || z < world.seafrontZ - world.harbor.depth))) continue;
      // Prefer gentle curvature + wide navigable channel close to the original harbor road node
      const curv = Math.abs(riverCenterX(z + 10) - 2 * riverCenterX(z) + riverCenterX(z - 10));
      const score = Math.abs(z - baseZ) * 0.45 + curv * 6.0 - riverHalfWidth(z) * 0.5;
      if (score < bestScore) {
        bestScore = score;
        bestZ = z;
      }
    }
    const cx = riverCenterX(bestZ);
    const hw = riverHalfWidth(bestZ);
    const side: 1 | -1 = 1;
    const bankX = cx + side * hw;
    const tx = (riverCenterX(bestZ + 5) - riverCenterX(bestZ - 5)) / 10;
    const yaw = Math.atan2(tx, 1);
    const x = bankX + side * 1.45;
    const pierX = bankX - side * 3.85;
    const channelX = cx + side * (hw * 0.34);
    return { x, z: bestZ, bankX, pierX, channelX, side, yaw };
  }

  // Planning writes to isolated lists and matrix pages. Picking, animation
  // and rendering continue to use the previous committed city until the
  // scheduler presents the corresponding recorded frame.
  const live={pools,agentPawnPositions,districtPlazaAnchors,agentHaloSpots,
    placedQuarterBlocks,steampunkSteamAnchors,cachedAqueductTermini,
    bridgePierMesh,harborPilingMesh,harborDeckMesh,harborBollardMesh,harborCraneMesh,
    harborAmphoraMesh,compoundPlinthMesh,aqueductPlinthMesh,aqueductBasinWaterMesh,
    cityBlockPadMesh,pastoralCypressMesh,pastoralOliveMesh,pastoralFarmMesh};
  type Plan=Generator<"slice"|"ready",boolean>;
  let pending:{frame:ResearchDayFrame;key:string;plan:Plan;view:InfoView;metric:PolicyMetric}|undefined;

  function prepareLots(graph:CityRoadGraph,next:ResearchDayFrame,view:InfoView,metric:PolicyMetric){
    if(cachedGraph!==graph || !cachedFrame || next.sourceId!==lastBuiltSourceId ||
      next.day<=lastBuiltDay || !continuesJourney(lastBuiltDay,next.day) ||
      next.isSynthetic || machineEraVisual.active || pending?.frame===next)return;
    const key=computeStructureKey(graph,next);
    if(key===lastStructureKey)return;
    const plan=planLots(graph,next,view,metric,true);
    const job={frame:next,key,plan,view,metric};
    pending=job;
    function advance(){
      if(pending!==job)return;
      const until=performance.now()+4;
      try{
        do {
          const step=plan.next();
          if(step.done || step.value==="ready")return;
        }while(performance.now()<until);
        requestAnimationFrame(advance);
      }catch{
        // A foreground request can still use the synchronous path and
        // report a persistent error through the regular load boundary.
        pending=undefined;
      }
    }
    requestAnimationFrame(advance);
  }

  function syncCoast(graph: CityRoadGraph, frame: ResearchDayFrame) {
    const world = worldPlanFor(graph);
    if (world.kind === "valley") {
      ploughed.value = 1;
      mats.setCoastalWater?.(null);
      return;
    }
    const progress = updateCoastGrowth(world, frame.sourceId, frame.day, builtFootprint);
    ploughed.value = progress;
    const tip = (m: WorldPlan["moles"][number]): [number, number] =>
      progress < .12 ? [1e6,1e6] : [m.x, m.z + m.length * progress];
    mats.setCoastalWater?.({R:world.R, seafrontZ:world.seafrontZ, eastCoastX:world.eastCoastX,
      moleTips:[tip(world.moles[0]),tip(world.moles[1])]});
    const radius = terrainMat.userData.uCityRadius;
    if (radius) radius.value = world.R;
  }

  function rebuild(graph: CityRoadGraph, frame: ResearchDayFrame, view: InfoView, policyMetric: PolicyMetric): boolean {
    const world = worldPlanFor(graph);
    setActiveWorldPlan(world);
    if (cachedGraph !== graph) builtFootprint = 0;
    const queued=pending;
    pending=undefined;
    const structKey = computeStructureKey(graph, frame);
    if(fits.size>16384)fits.clear();
    const sameGraph = cachedGraph === graph;
    const isConsecutiveAdvance = lastBuiltSourceId === frame.sourceId && frame.day > lastBuiltDay && continuesJourney(lastBuiltDay, frame.day);
    // Reset placed-lot memory on run switch, backward scrub, or ANY non-consecutive day jump (`!isConsecutiveAdvance`)!
    // Guarantees cold Day 100, D99->D100 Event-404, and post-Retry Day 100 produce 100.0% IDENTICAL structural instances & Map Key ratio!
    if (!isConsecutiveAdvance) {
      prevPlacedLotKeys.clear();
      prevLotPositions.clear();
      prevLotParcelCoords.clear();
      prevCoordToSlot.clear();
      prevApexSeats.clear();
    }
    cachedGraph = graph;
    cachedFrame = frame;
    activeView = view;

    // Fast `< 2ms` Day-Tick Path: when structural architectural tiers haven't changed on a consecutive live playback day,
    // skip tearing down & re-uploading all 60+ static/dynamic InstancedMesh pools + countryside/aqueduct passes!
    if (sameGraph && structKey === lastStructureKey) {
      lastBuiltSourceId = frame.sourceId;
      lastBuiltDay = frame.day;
      syncCoast(graph, frame);
      lastRisingDebug = auditRisingLots([], prevPlacedLotKeys, prevLotPositions, prevCoordToSlot);
      applyView(view, policyMetric);
      applyLodVisibility(currentAltitude);
      return false;
    }
    lastStructureKey = structKey;
    economicAnchorsDirty = true;
    roadFootprintsDirty = true;
    quayWallMesh.visible = true;
    castlePlazaMesh.visible = true;
    horizonHighwaysMesh.visible = world.kind === "valley";
    const cf = graph.castleForum;
    const nextForumKey = `${cf.minX},${cf.maxX},${cf.minZ},${cf.maxZ}`;
    if (nextForumKey !== lastCastleForumKey) {
      lastCastleForumKey = nextForumKey;
      const nextForumGeo = buildCastleForumGeometry(cf);
      castlePlazaMesh.geometry = nextForumGeo;
      castlePlazaGeo.dispose();
      castlePlazaGeo = nextForumGeo;
    }

    // A cached graph can return after another run. Swap all four surfaces together.
    const changed = world.kind !== plate.kind || (world.kind === "coastal"
      ? world.R !== plate.R || world.canalX !== plate.canalX || world.nSeats !== plate.nSeats || world.seed !== plate.seed
      : Math.abs(graph.cityExtentRadius - lastValleyExtent) > 10);
    if (changed) {
      lastValleyExtent = world.kind === "coastal" ? world.R : graph.cityExtentRadius;
      const nextGeo = buildSculptedValleyGeometry(lastValleyExtent);
      const nextRiver = buildRiverAndQuayGeometries();
      valleyMesh.geometry = nextGeo;
      riverWaterMesh.geometry = nextRiver.water;
      riverBankMesh.geometry = nextRiver.banks;
      quayWallMesh.geometry = nextRiver.quays;
      valleyGeo.dispose();
      for (const geo of Object.values(riverGeos)) geo.dispose();
      valleyGeo = nextGeo;
      riverGeos = nextRiver;
      if (world.kind === "valley") {
        horizonHighwaysGeo.dispose();
        horizonHighwaysMesh.geometry = horizonHighwaysGeo = buildRegionalHorizonHighways(lastValleyExtent);
      }
    }
    plate = world;

    const plan=queued && sameGraph && isConsecutiveAdvance && queued.frame===frame &&
      queued.key===structKey && queued.view===view && queued.metric===policyMetric
      ? queued.plan : planLots(graph,frame,view,policyMetric,isConsecutiveAdvance);
    let step=plan.next();
    while(!step.done)step=plan.next();
    return step.value;
  }

  function* planLots(graph:CityRoadGraph,frame:ResearchDayFrame,view:InfoView,policyMetric:PolicyMetric,isConsecutiveAdvance:boolean):Plan {
    const nextPlacedLotKeys = new Set<string>();
    let placedBuildingMeshCount = 0;
    const pools = new Map<string, LotBatch>();
    const origGetBatch = pools.get.bind(pools);
    const origHasBatch = pools.has.bind(pools);
    pools.get = (key: string): LotBatch | undefined => {
      const existing = origGetBatch(key);
      if (existing) return existing;
      const pool = ensurePool(key);
      if (!pool) return undefined;
      const batch = new LotBatch(pool);
      pools.set(key, batch);
      return batch;
    };
    const agentPawnPositions:typeof live.agentPawnPositions=new Map();
    const districtPlazaAnchors:typeof live.districtPlazaAnchors=new Map();
    const agentHaloSpots:typeof live.agentHaloSpots=[];
    const placedQuarterBlocks:typeof live.placedQuarterBlocks=[];
    const cachedAqueductTermini:typeof live.cachedAqueductTermini=[];
    const steampunkSteamAnchors:typeof live.steampunkSteamAnchors=[];
    const pages:TransformPage[]=[];
    const stage=(mesh:InstancedMesh)=>{
      const page=new TransformPage(mesh);
      pages.push(page);
      return page;
    };
    const bridgePierMesh=stage(live.bridgePierMesh),harborPilingMesh=stage(live.harborPilingMesh);
    const harborDeckMesh=stage(live.harborDeckMesh),harborBollardMesh=stage(live.harborBollardMesh);
    const harborCraneMesh=stage(live.harborCraneMesh),harborAmphoraMesh=stage(live.harborAmphoraMesh);
    const compoundPlinthMesh=stage(live.compoundPlinthMesh),cityBlockPadMesh=stage(live.cityBlockPadMesh);
    const aqueductPlinthMesh=stage(live.aqueductPlinthMesh),aqueductBasinWaterMesh=stage(live.aqueductBasinWaterMesh);
    const pastoralCypressMesh=stage(live.pastoralCypressMesh),pastoralOliveMesh=stage(live.pastoralOliveMesh);
    const pastoralFarmMesh=stage(live.pastoralFarmMesh);
    let windbreaks=0,castleTop=0,harborTop=0;
    let builtForumTheatre = false;
    let harborPharos: HarborPharosAnchor = {
      enabled: false,
      x: 0,
      y: 0.24,
      z: 0,
      radius: 0.7,
      height: 1.13,
      tier: 1,
      poolKey: "harbor",
    };

    // 100% Handcrafted Classic ERiDU L1–L10 Architecture Engine (procedural 4-style tower override retired cleanly!).
    const isMaxedStyleCity = Boolean(frame.sourceId.startsWith("synthetic:max-")) || Boolean(frame.architecturalStyle);
    const effStyle: ArchitecturalStyleId = frame.architecturalStyle && !architecturalStyleExplicit
      ? frame.architecturalStyle
      : activeArchitecturalStyle;
    const useStyledMode = false;
    const effCityTier = Math.max(
      1,
      Math.min(
        MAX_BUILDING_LEVEL,
        Math.round(
          levelPreviewOverride !== null
            ? levelPreviewOverride
            : isMaxedStyleCity
              ? (frame.cityTierLevel ?? frame.castle.level ?? MAX_BUILDING_LEVEL)
              : (frame.cityTierLevel ?? Math.min(MAX_BUILDING_LEVEL, Math.max(1, frame.castle.level))),
        ),
      ),
    );
    const styledIsWhiteout = view !== "city";
    const styledIsMacro = currentLodTier === "macro_regional";
    interface StyledLotPlacement {
      role: BuildingRole;
      level: number;
      variant: BuildingVariant;
      x: number;
      y: number;
      z: number;
      ry: number;
      sx: number;
      sy: number;
      sz: number;
      halfW: number;
      halfD: number;
      height: number;
      selectable: SelectedBuilding;
    }
    const styledPlacements: StyledLotPlacement[] = [];

    if(surveyCache?.graph!==graph){
      surveyCache=survey(graph);
      fits.clear();
    }
    const {lookup:roadLookup,junctions:junctionLookup,blocks:landmarkBlocks}=surveyCache;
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
        for (const {ro} of roadLookup(qx,qz,testR)) {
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
          for (const jc of junctionLookup(qx,qz,testR)) {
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
      if ((frame.totalBuildings < 500 && !(isMaxedStyleCity && effCityTier >= 5)) || frame.agentCount > 36) return false;
      for (let v = 0; v < viaductRuns.length; v++) {
        const vr = viaductRuns[v]!;
        if (px >= vr.xStart - 12 && px <= vr.xEnd + 12 && Math.abs(pz - vr.z) < pad) return true;
      }
      return false;
    };

    // 1. Lush *Caesar III* Countryside: Natural Woodland Copses + River Reeds + Suburban Cottage Skirt + Golden Wheat & Olive Orchard Patchwork!
    const flatRadius = Math.max(150, graph.cityExtentRadius + 32);
    const isLargeCity = frame.agentCount > 36;
    const castleNode = graph.nodes[0]!;

    // Compute true outer urban radius & perimeter bounding box from actual placed city blocks (used for tight Monument integration & future City Walls!).
    let actualUrbanR = 64;
    let ubMinX = Infinity, ubMaxX = -Infinity, ubMinZ = Infinity, ubMaxZ = -Infinity;
    for (let b = 0; b < graph.cityBlocks.length; b++) {
      const blk = graph.cityBlocks[b]!;
      const outer = Math.hypot(blk.x, blk.z) + Math.hypot(blk.width, blk.depth) * 0.5;
      if (outer > actualUrbanR) actualUrbanR = outer;
      if (blk.x - blk.width * 0.5 < ubMinX) ubMinX = blk.x - blk.width * 0.5;
      if (blk.x + blk.width * 0.5 > ubMaxX) ubMaxX = blk.x + blk.width * 0.5;
      if (blk.z - blk.depth * 0.5 < ubMinZ) ubMinZ = blk.z - blk.depth * 0.5;
      if (blk.z + blk.depth * 0.5 > ubMaxZ) ubMaxZ = blk.z + blk.depth * 0.5;
    }
    if (!Number.isFinite(ubMinX)) {
      ubMinX = -actualUrbanR; ubMaxX = actualUrbanR; ubMinZ = -actualUrbanR; ubMaxZ = actualUrbanR;
    }
    const eastHarborCoreX = riverCenterX(0) + 34;
    const coreScaleR = Math.max(46, actualUrbanR * 0.72);
    /** Normalized distance from the twin Civic & Riverfront Downtown Core (0 = Citadel/Harbor core, >= 0.78 = outer city perimeter). */
    const computeCoreDistanceT = (wx: number, wz: number): number => {
      const dWest = Math.hypot(wx - castleNode.x, wz - castleNode.z);
      const dEast = Math.hypot(wx - eastHarborCoreX, wz);
      return Math.min(dWest, dEast) / coreScaleR;
    };

    /**
     * Natural Concentric Urban -> Mid-Rise -> Suburban Skyline Taper (for L4+ cities & Level Preview):
     *   - Inner Core (`tCore <= 0.48`): Full apex L9–L10
     *   - Mid-Ring (`0.48 < tCore <= 0.78`): Step-down to L5–L8 (district guild hall stays proud at `max(base - 2, 4)`)
     *   - Outer City Perimeter (`tCore > 0.78`): Warm human-scale L2–L4 Mediterranean villas & workshops
     *   - Level Preview (`levelPreviewOverride !== null`): Inner + Mid-Ring (`tCore <= 0.76`) hold exact preview level;
     *     only the outermost perimeter (`tCore > 0.76`) tapers `-1..-3` levels (clamped >= 1).
     *   - Legacy `level <= 3` runs (`!isMaxedStyleCity && levelPreviewOverride === null && effCityTier <= 3`): 100% untouched!
     */
    const taperBuildingLevel = (
      rawLvl: number,
      wx: number,
      wz: number,
      role: BuildingRole,
      lotHash: number,
    ): number => {
      const base = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(rawLvl)));
      if (!isMaxedStyleCity && levelPreviewOverride === null && effCityTier <= 3 && base <= 3) {
        return base;
      }
      if (base <= 2) return base;
      const tCore = computeCoreDistanceT(wx, wz);
      if (levelPreviewOverride !== null) {
        if (tCore <= 0.76) return base;
        const drop = tCore > 0.96 ? 3 : tCore > 0.86 ? 2 : 1;
        return Math.max(1, base - drop);
      }
      if (tCore <= 0.48) {
        return base;
      }
      if (tCore <= 0.78) {
        if (role === "guild hall") {
          return Math.max(Math.min(base, 4), base - 2);
        }
        const frac = (tCore - 0.48) / 0.30;
        const targetCap = Math.round(8 - frac * 3); // 8 -> 5
        const jitter = lotHash % 3 === 0 ? -1 : 0;
        return Math.max(2, Math.min(base, Math.max(5, targetCap + jitter)));
      }
      // Outer City Perimeter (`tCore > 0.78`): warm L2–L4 terracotta villas & workshops stepping cleanly to the countryside!
      if (role === "guild hall") {
        return Math.max(2, Math.min(base, 4));
      }
      const outerCap = tCore > 0.95 ? 2 + (lotHash % 2) : 3 + (lotHash % 2);
      return Math.max(1, Math.min(base, outerCap));
    };

    // Fast countryside clearance check (keeps ALL copses, wheat patches & orchards strictly clear of roads, blocks, Castle, Aqueducts & river!)
    const candidateBlocks=neighborhood(graph.cityBlocks,b=>({x:b.x,z:b.z,r:Math.max(b.width,b.depth)/2}));
    const candidateRoads=neighborhood(graph.roadSegments,s=>{
      const a=graph.roadNodes[s.u]!,b=graph.roadNodes[s.v]!;
      return {x:(a.x+b.x)/2,z:(a.z+b.z)/2,r:Math.max(Math.abs(a.x-b.x),Math.abs(a.z-b.z))/2};
    });
    // Precompute harbor berth & Order-of-Magnitude Wonder sites BEFORE countryside placement
    // so perimeter wheat furrows, orchards, rural barns & stray trees NEVER brush into any Wonder steps!
    const berth = computeHarborBerth(graph);
    const wonderCityScore = Number.isFinite(frame.score) ? Math.max(0, frame.score) : 0;
    const previewAllWonders =
      Boolean((globalThis as Record<string, unknown>).__ERIDU_PREVIEW_ALL_WONDERS__) ||
      (typeof location !== "undefined" && /[?&]wonderPreview=all\b/.test(location.search));
    const plannedWonders: Array<{
      key: (typeof ORDER_OF_MAGNITUDE_WONDERS)[number]["key"];
      fallbackKey: string;
      wx: number;
      wz: number;
      ry: number;
      scale: number;
      halfW: number;
      halfD: number;
      roadX: number;
      roadZ: number;
      roadDist: number;
      meta: (typeof ORDER_OF_MAGNITUDE_WONDERS)[number];
    }> = [];
    const placedWonderSites: Array<{ x: number; z: number; r: number }> = [];
    if (!useStyledMode) {
      const extR = Math.max(54, Math.min(actualUrbanR, (graph.cityExtentRadius || 90) * 0.88));
      const wonderSlots: ReadonlyArray<{
        key: (typeof ORDER_OF_MAGNITUDE_WONDERS)[number]["key"];
        fallbackKey: string;
        ox: number;
        oz: number;
        ry: number;
        scale: number;
        pad: number;
        nomW: number;
        nomD: number;
      }> = [
        { key: "wonderImperialBaths", fallbackKey: "monumentTemple", ox: -extR * 0.58, oz: extR * 0.34, ry: Math.PI * 0.45, scale: 1.70, pad: 10.5, nomW: 16.4, nomD: 14.8 },
        { key: "wonderColosseum", fallbackKey: "monumentTheatre", ox: extR * 0.62, oz: extR * 0.44, ry: -Math.PI * 0.35, scale: 2.20, pad: 13.0, nomW: 16.0, nomD: 13.6 },
        { key: "wonderPalatineForum", fallbackKey: "monumentChurch", ox: -extR * 0.58, oz: -extR * 0.52, ry: 0.0, scale: 1.75, pad: 11.0, nomW: 16.8, nomD: 15.6 },
        { key: "wonderGrandPortus", fallbackKey: "monumentWatchtower", ox: berth.side * Math.max(46, extR * 0.62), oz: berth.z - 26, ry: berth.yaw, scale: 1.75, pad: 11.0, nomW: 16.0, nomD: 14.0 },
        { key: "wonderCircusMaximus", fallbackKey: "monumentTownHall", ox: extR * 0.66, oz: -extR * 0.54, ry: Math.PI * 0.12, scale: 1.95, pad: 16.0, nomW: 37.44, nomD: 10.4 },
      ];
      const findNearestRoadPoint = (wx: number, wz: number): { px: number; pz: number; dist: number; segYaw: number } => {
        let bestDistSq = Infinity;
        let bestX = castleNode.x;
        let bestZ = castleNode.z;
        let bestSegYaw = 0;
        for (let si = 0; si < graph.roadSegments.length; si++) {
          const seg = graph.roadSegments[si]!;
          const nu = graph.roadNodes[seg.u];
          const nv = graph.roadNodes[seg.v];
          if (!nu || !nv) continue;
          const dx = nv.x - nu.x;
          const dz = nv.z - nu.z;
          const lenSq = dx * dx + dz * dz || 1;
          const t = Math.max(0, Math.min(1, ((wx - nu.x) * dx + (wz - nu.z) * dz) / lenSq));
          const px = nu.x + dx * t;
          const pz = nu.z + dz * t;
          const dSq = (wx - px) ** 2 + (wz - pz) ** 2;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestX = px;
            bestZ = pz;
            bestSegYaw = Math.atan2(dx, dz);
          }
        }
        return { px: bestX, pz: bestZ, dist: Math.sqrt(bestDistSq), segYaw: bestSegYaw };
      };
      const nearestBlockEdgeGap = (wx: number, wz: number, aabbX: number, aabbZ: number): number => {
        let best = 48;
        for (const blk of candidateBlocks(wx, wz, Math.max(aabbX, aabbZ) + 46)) {
          const gx = Math.max(0, Math.abs(wx - blk.x) - blk.width * 0.5 - aabbX);
          const gz = Math.max(0, Math.abs(wz - blk.z) - blk.depth * 0.5 - aabbZ);
          const g = Math.hypot(gx, gz);
          if (g < best) best = g;
        }
        return best;
      };
      const isClearWonderSite = (
        wx: number,
        wz: number,
        ry: number,
        halfW: number,
        halfD: number,
        roadPad: number,
      ): boolean => {
        const cosR = Math.cos(ry);
        const sinR = Math.sin(ry);
        const aabbX = Math.abs(cosR) * halfW + Math.abs(sinR) * halfD;
        const aabbZ = Math.abs(sinR) * halfW + Math.abs(cosR) * halfD;
        const diagR = Math.hypot(halfW, halfD);
        // Check river clearance along 5 points of the Wonder's long axis (supports 3.6:1 elongated Hippodrome cleanly!).
        const longHalf = Math.max(halfW, halfD);
        const shortHalf = Math.min(halfW, halfD);
        const axisX = halfW >= halfD ? cosR : sinR;
        const axisZ = halfW >= halfD ? -sinR : cosR;
        for (const frac of [-0.92, -0.46, 0, 0.46, 0.92]) {
          if (isInRiver(wx + axisX * longHalf * frac, wz + axisZ * longHalf * frac, shortHalf + 2.8)) return false;
        }
        if (plate.kind === "coastal" && wz + aabbZ > plate.seafrontZ - 2.0) return false;
        for (const ws of placedWonderSites) {
          if ((wx - ws.x) ** 2 + (wz - ws.z) ** 2 < (ws.r + diagR + 3.5) ** 2) return false;
        }
        for (const blk of candidateBlocks(wx, wz, Math.max(aabbX, aabbZ) + 3.0)) {
          if (
            Math.abs(wx - blk.x) < blk.width * 0.5 + aabbX + 1.35 &&
            Math.abs(wz - blk.z) < blk.depth * 0.5 + aabbZ + 1.35
          ) {
            return false;
          }
        }
        const wObb: OBB2D = { x: wx, z: wz, yaw: ry, halfW, halfD };
        const lookupR = diagR + roadPad + 2.5;
        for (const { ro } of roadLookup(wx, wz, lookupR)) {
          if (obbsOverlap(wObb, ro, roadPad)) return false;
        }
        for (const jc of junctionLookup(wx, wz, lookupR)) {
          if (obbIntersectsCircle(wObb, jc.x, jc.z, jc.r, roadPad)) return false;
        }
        return true;
      };
      const angOffsets = [
        0, 0.12, -0.12, 0.25, -0.25, 0.40, -0.40, 0.58, -0.58, 0.78, -0.78,
        1.02, -1.02, 1.30, -1.30, 1.62, -1.62, 1.98, -1.98, 2.38, -2.38, 2.78, -2.78, Math.PI,
      ];
      for (const slot of wonderSlots) {
        const meta = ORDER_OF_MAGNITUDE_WONDERS.find((w) => w.key === slot.key);
        if (!meta || (!previewAllWonders && wonderCityScore < meta.threshold)) continue;
        const wPool = pools.get(slot.key) ?? pools.get(slot.fallbackKey);
        if (!wPool) continue;
        const wb = wPool.key === slot.key ? wPool.bundle?.bounds : undefined;
        const halfW = (wb ? wb.width * 0.5 : slot.nomW * 0.5) * slot.scale;
        const halfD = (wb ? wb.depth * 0.5 : slot.nomD * 0.5) * slot.scale;
        const isHippodrome = slot.key === "wonderCircusMaximus";
        const baseAng = Math.atan2(slot.oz, slot.ox);
        const startR = Math.max(26, actualUrbanR * 0.32);

        // Search tightly tucked urban-edge civic sites first (hugging outer paved avenues & adjacent urban blocks — ZERO marooned monuments in open grass!).
        let bestCandidate: {
          wx: number;
          wz: number;
          ry: number;
          roadX: number;
          roadZ: number;
          roadDist: number;
          score: number;
        } | null = null;
        for (let step = 0; step <= 44; step++) {
          const rr = startR + step * 4.0;
          for (const da of angOffsets) {
            const tx = Math.cos(baseAng + da) * rr;
            const tz = Math.sin(baseAng + da) * rr;
            const nr = findNearestRoadPoint(tx, tz);
            // Compute road-facing orientation (+Z entrance faces the nearest road; Hippodrome runs parallel to avenue!).
            const toRoadYaw = Math.atan2(nr.px - tx, nr.pz - tz);
            const candidateYaws = isHippodrome
              ? [nr.segYaw + Math.PI * 0.5, nr.segYaw, toRoadYaw + Math.PI * 0.5, slot.ry]
              : [toRoadYaw, nr.segYaw, slot.ry];
            let chosenYaw: number | null = null;
            for (const cy of candidateYaws) {
              if (isClearWonderSite(tx, tz, cy, halfW, halfD, 1.20)) {
                chosenYaw = cy;
                break;
              }
            }
            if (chosenYaw === null) continue;
            const cosC = Math.cos(chosenYaw), sinC = Math.sin(chosenYaw);
            const aabbX = Math.abs(cosC) * halfW + Math.abs(sinC) * halfD;
            const aabbZ = Math.abs(sinC) * halfW + Math.abs(cosC) * halfD;
            // Heavily reward hugging BOTH the paved city avenue AND adjacent urban blocks (`edgeGap ~ 1..12m`)!
            const edgeGap = Math.max(0, nr.dist - halfD);
            const roadPenalty = edgeGap <= 10 ? edgeGap * 1.8 : 18.0 + (edgeGap - 10) * 4.8;
            const blockGap = nearestBlockEdgeGap(tx, tz, aabbX, aabbZ);
            const urbanHugPenalty = blockGap <= 12 ? blockGap * 1.4 : 16.8 + (blockGap - 12) * 3.2;
            const sectorPenalty = Math.abs(da) * 8.0;
            const distPenalty = Math.max(0, rr - actualUrbanR * 0.92) * 0.65;
            const totalPenalty = roadPenalty + urbanHugPenalty + sectorPenalty + distPenalty;
            if (!bestCandidate || totalPenalty < bestCandidate.score) {
              bestCandidate = {
                wx: tx,
                wz: tz,
                ry: chosenYaw,
                roadX: nr.px,
                roadZ: nr.pz,
                roadDist: nr.dist,
                score: totalPenalty,
              };
            }
          }
          // Stop early once we find a tightly road-hugged urban-edge precinct in the target quadrant.
          if (bestCandidate && bestCandidate.score < 22 && step >= 8) break;
        }
        if (!bestCandidate) continue;
        const clearR = Math.hypot(halfW, halfD) + 3.6;
        placedWonderSites.push({ x: bestCandidate.wx, z: bestCandidate.wz, r: clearR });
        const cosB = Math.cos(bestCandidate.ry), sinB = Math.sin(bestCandidate.ry);
        const wSpanX = Math.abs(cosB) * halfW + Math.abs(sinB) * halfD + 4.5;
        const wSpanZ = Math.abs(sinB) * halfW + Math.abs(cosB) * halfD + 4.5;
        if (bestCandidate.wx - wSpanX < ubMinX) ubMinX = bestCandidate.wx - wSpanX;
        if (bestCandidate.wx + wSpanX > ubMaxX) ubMaxX = bestCandidate.wx + wSpanX;
        if (bestCandidate.wz - wSpanZ < ubMinZ) ubMinZ = bestCandidate.wz - wSpanZ;
        if (bestCandidate.wz + wSpanZ > ubMaxZ) ubMaxZ = bestCandidate.wz + wSpanZ;
        plannedWonders.push({
          key: slot.key,
          fallbackKey: slot.fallbackKey,
          wx: bestCandidate.wx,
          wz: bestCandidate.wz,
          ry: bestCandidate.ry,
          scale: slot.scale,
          halfW,
          halfD,
          roadX: bestCandidate.roadX,
          roadZ: bestCandidate.roadZ,
          roadDist: bestCandidate.roadDist,
          meta,
        });
      }
    }
    const nextUrbanBounds = {
      minX: ubMinX,
      maxX: ubMaxX,
      minZ: ubMinZ,
      maxZ: ubMaxZ,
      centerX: (ubMinX + ubMaxX) * 0.5,
      centerZ: (ubMinZ + ubMaxZ) * 0.5,
      radius: Math.max(actualUrbanR, Math.hypot((ubMaxX - ubMinX) * 0.5, (ubMaxZ - ubMinZ) * 0.5)),
    };

    const isClearCountrysideSpot = (wx: number, wz: number, blockMargin: number, roadMargin: number): boolean => {
      if (isInRiver(wx, wz, blockMargin + 10.5)) return false;
      if (hitsAqueductLine(wx, wz, 3.6 + blockMargin)) return false;
      if (Math.hypot(wx - castleNode.x, wz - castleNode.z) < 34 + blockMargin) return false;
      for (const ws of placedWonderSites) {
        if ((wx - ws.x) ** 2 + (wz - ws.z) ** 2 < (ws.r + blockMargin) ** 2) return false;
      }
      for (const blk of candidateBlocks(wx,wz,blockMargin)) {
        if (
          Math.abs(wx - blk.x) < blk.width * 0.5 + blockMargin &&
          Math.abs(wz - blk.z) < blk.depth * 0.5 + blockMargin
        ) {
          return false;
        }
      }
      const rSq = roadMargin * roadMargin;
      for (const seg of candidateRoads(wx,wz,roadMargin)) {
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

    // 1a. Layered Natural Mesopotamian Riparian Ecosystem along both unpaved riverbanks (`z < -56` & `z > +60`):
    //     Waterline wind-swaying foxtail reed beds + wet riverbank cobble outcrops + low waterside willow/tamarisk shrubs
    //     + upper gallery trees framing the river bends (always strictly clear of bridges, roads, aqueducts & blocks!).
    const reedsPool = pools.get("riverReeds");
    const bankBroadleafPool = pools.get("treeBroadleaf");
    const bankCypressPool = pools.get("treeCypress");
    const bankRockPool = pools.get("rockOutcrop");
    const isClearRiparianSpot = (wx: number, wz: number, margin: number): boolean => {
      if (hitsAqueductLine(wx, wz, 3.8 + margin)) return false;
      for (const br of graph.bridges) {
        if (Math.abs(wz - br.z) < 7.2 + margin) return false;
      }
      for (const blk of candidateBlocks(wx, wz, margin)) {
        if (
          Math.abs(wx - blk.x) < blk.width * 0.5 + margin &&
          Math.abs(wz - blk.z) < blk.depth * 0.5 + margin
        ) {
          return false;
        }
      }
      const rSq = (margin + 2.2) ** 2;
      for (const seg of candidateRoads(wx, wz, margin + 2.2)) {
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

    if (reedsPool && getActiveWorldPlan().kind === "valley") {
      const reedSpans: readonly [number, number][] = [
        [-252, -57],
        [61, 252],
      ];
      let rIdx = 0;
      for (const [rz0, rz1] of reedSpans) {
        for (let rz = rz0; rz <= rz1; rz += 6.2) {
          for (const side of [-1, 1] as const) {
            // Smooth natural patchiness: lush clustered reed coves alternating with breathing gravel bars
            const patchDensity = 0.5 + 0.5 * Math.sin(rz * 0.062 + side * 1.65) * Math.cos(rz * 0.027 - side * 0.8);
            if (patchDensity < 0.24 && hash01(rIdx * 17 + 5) < 0.72) {
              rIdx++;
              continue;
            }
            const clusterCount = patchDensity > 0.68 ? 3 : patchDensity > 0.42 ? 2 : 1;
            for (let c = 0; c < clusterCount; c++) {
              const seedK = rIdx * 37 + c * 13;
              const jitterZ = rz + (hash01(seedK + 3) - 0.5) * 4.4;
              if (jitterZ > -56.5 && jitterZ < 60.5) continue;
              const bankOffset = 0.30 + hash01(seedK + 7) * 1.55 + (c === 2 ? 0.55 : 0);
              const bankEdge = riverCenterX(jitterZ) + side * (riverHalfWidth(jitterZ) + bankOffset);
              if (!isClearRiparianSpot(bankEdge, jitterZ, 0.8)) continue;
              const rScale = 0.92 + hash01(seedK + 11) * 0.56;
              reedsPool.push({
                x: bankEdge,
                y: -0.46 + bankOffset * 0.09,
                z: jitterZ,
                ry: hash01(seedK + 19) * Math.PI * 2,
                sx: rScale,
                sy: rScale * (0.94 + hash01(seedK + 23) * 0.22),
                sz: rScale,
                seatIndex: -1,
                roofColorHex: 0xffffff,
                isFlattenable: false,
                isGuildHall: false,
                isAwakeTintTarget: false,
                phase: seedK,
              });
            }

            // Zone 2: Wet riverbank stones & low outcrops tucked naturally into reed coves
            if (bankRockPool && hash01(rIdx * 29 + 4) < 0.34) {
              const rockZ = rz + (hash01(rIdx * 43 + 1) - 0.5) * 3.8;
              const rockOff = 0.65 + hash01(rIdx * 47 + 2) * 1.65;
              const rockX = riverCenterX(rockZ) + side * (riverHalfWidth(rockZ) + rockOff);
              if (isClearRiparianSpot(rockX, rockZ, 1.0)) {
                const rs = 0.26 + hash01(rIdx * 53 + 9) * 0.26;
                bankRockPool.push({
                  x: rockX,
                  y: -0.34 + rockOff * 0.12,
                  z: rockZ,
                  ry: hash01(rIdx * 59) * Math.PI * 2,
                  sx: rs * 1.25,
                  sy: rs * 0.62,
                  sz: rs * 1.10,
                  seatIndex: -1,
                  roofColorHex: 0xffffff,
                  isFlattenable: false,
                  isGuildHall: false,
                  isAwakeTintTarget: false,
                  phase: rIdx,
                });
              }
            }

            // Zone 3: Low riparian willow / tamarisk shrubs right behind the foxtail reed beds (2.1u..4.6u from water)
            if (bankBroadleafPool && patchDensity > 0.38 && hash01(rIdx * 61 + 7) < 0.52) {
              const shrubZ = rz + (hash01(rIdx * 67 + 2) - 0.5) * 4.5;
              const shrubOff = 2.15 + hash01(rIdx * 71 + 3) * 2.45;
              const shrubX = riverCenterX(shrubZ) + side * (riverHalfWidth(shrubZ) + shrubOff);
              if (isClearRiparianSpot(shrubX, shrubZ, 1.6)) {
                const sw = 0.54 + hash01(rIdx * 73 + 5) * 0.36;
                const sh = 0.40 + hash01(rIdx * 79 + 8) * 0.28;
                bankBroadleafPool.push({
                  x: shrubX,
                  y: -0.14,
                  z: shrubZ,
                  ry: hash01(rIdx * 83) * Math.PI * 2,
                  sx: sw,
                  sy: sh,
                  sz: sw * (0.92 + hash01(rIdx * 89) * 0.18),
                  seatIndex: -1,
                  roofColorHex: 0xffffff,
                  isFlattenable: false,
                  isGuildHall: false,
                  isAwakeTintTarget: false,
                  phase: rIdx,
                });
              }
            }

            // Zone 4: Upper riverbank gallery trees (clustered river willows/broadleafs + occasional cypress accents, 4.6u..9.2u)
            if (patchDensity > 0.50 && hash01(rIdx * 97 + 11) < 0.38) {
              const treeZ = rz + (hash01(rIdx * 101 + 3) - 0.5) * 5.0;
              const treeOff = 4.65 + hash01(rIdx * 103 + 7) * 4.55;
              const treeX = riverCenterX(treeZ) + side * (riverHalfWidth(treeZ) + treeOff);
              if (isClearRiparianSpot(treeX, treeZ, 2.4)) {
                const useCypress = hash01(rIdx * 107 + 13) < 0.28;
                const tPool = useCypress ? bankCypressPool : bankBroadleafPool;
                if (tPool) {
                  const ts = useCypress
                    ? 0.78 + hash01(rIdx * 109) * 0.38
                    : 0.84 + hash01(rIdx * 109) * 0.42;
                  tPool.push({
                    x: treeX,
                    y: 0,
                    z: treeZ,
                    ry: hash01(rIdx * 113) * Math.PI * 2,
                    sx: ts,
                    sy: ts * (0.92 + hash01(rIdx * 127) * 0.20),
                    sz: ts,
                    seatIndex: -1,
                    roofColorHex: 0xffffff,
                    isFlattenable: false,
                    isGuildHall: false,
                    isAwakeTintTarget: false,
                    phase: rIdx,
                  });
                }
              }
            }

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
        remainingClusters: Math.min(6, Math.max(1, Math.ceil(total / 3))),
      });
    }

    const maxEdgeClusters = totalRealFarms > 0 ? Math.min(36, Math.max(1, Math.ceil(totalRealFarms / 2))) : 0;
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
            const wantOrchard = (gx + gz + fSeed) % 3 === 0 && orchardCount < 84;
            const pool = wantOrchard ? orchardPool ?? wheatPool : wheatCount < 120 ? wheatPool : orchardPool;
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

      // Priority 2: Supplement remaining inner rural valley belt tightly around `actualUrbanR` (ONLY up to real farming agents' cluster quotas!)
      const farmRings: readonly number[] = [
        Math.max(64, actualUrbanR * 0.86),
        Math.max(88, actualUrbanR * 1.08),
        Math.max(114, actualUrbanR * 1.30),
      ];
      for (let ri = 0; ri < farmRings.length && edgeClustersPlaced < maxEdgeClusters; ri++) {
        const ringR = farmRings[ri]!;
        const countOnRing = 14 + ri * 4;
        for (let k = 0; k < countOnRing && edgeClustersPlaced < maxEdgeClusters; k++) {
          if (wheatCount >= 120 && orchardCount >= 84) break;
          const ang = (k / countOnRing) * Math.PI * 2 + ri * 0.41;
          const dist = ringR + (hash01(fSeed * 29) - 0.5) * 16;
          const cx = Math.cos(ang) * dist;
          const cz = Math.sin(ang) * dist;
          const yaw = Math.floor(hash01(fSeed * 43) * 4) * (Math.PI * 0.5);
          if (isClearCountrysideSpot(cx, cz, 3.6, 2.6)) {
            placeFarmCluster(cx, cz, yaw, fSeed);
          }
          fSeed++;
        }
      }
    }

    yield "slice";
    // 1b-suburb. Lush Suburban Fringe Cottage & Garden Villa Skirt (feathers the outer city edge organically into farms & meadows!)
    const suburbanSpots: { x: number; z: number; r: number }[] = [];
    if (!isLargeCity && frame.agents.length > 0 && (frame.totalBuildings >= 200 || (isMaxedStyleCity && effCityTier >= 3))) {
      const maxSuburbanCottages = isMaxedStyleCity
        ? Math.min(72, Math.max(24, Math.round(22 + effCityTier * 5.0)))
        : frame.totalBuildings >= 18000
          ? 64
          : frame.totalBuildings >= 3000
            ? 48
            : 32;
      const isClearSuburbanSpot = (cx: number, cz: number, yaw: number): boolean => {
        if (Math.hypot(cx, cz) > flatRadius - 8) return false;
        if (isInRiver(cx, cz, 11.5)) return false;
        if (hitsAqueductLine(cx, cz, 8.5)) return false;
        if (!isClearCountrysideSpot(cx, cz, 3.4, 5.8)) return false;
        if (ground(cx, cz, flatRadius) > 3.2) return false;
        // Strict OBB check against EVERY paved road + junction fillet circle (guarantees 100% Round 38 zero road clipping!)
        const testOBB: OBB2D = { x: cx, z: cz, yaw, halfW: 3.1, halfD: 3.1 };
        const testR = 4.4;
        for (const {ro} of roadLookup(cx,cz,7)) {
          const maxR = testR + Math.hypot(ro.halfW, ro.halfD) + 1.65;
          const dx = cx - ro.x;
          const dz = cz - ro.z;
          if (dx * dx + dz * dz > maxR * maxR) continue;
          if (obbsOverlap(testOBB, ro, 1.65)) return false;
        }
        for (const jc of junctionLookup(cx,cz,7)) {
          const maxR = testR + jc.r + 1.65;
          const dx = cx - jc.x;
          const dz = cz - jc.z;
          if (dx * dx + dz * dz > maxR * maxR) continue;
          if (obbIntersectsCircle(testOBB, jc.x, jc.z, jc.r, 1.65)) return false;
        }
        for (let fi = 0; fi < farmCenters.length; fi++) {
          const fc = farmCenters[fi]!;
          if ((cx - fc.x) ** 2 + (cz - fc.z) ** 2 < (fc.r + 3.2) ** 2) return false;
        }
        for (let si = 0; si < suburbanSpots.length; si++) {
          const sp = suburbanSpots[si]!;
          if ((cx - sp.x) ** 2 + (cz - sp.z) ** 2 < 4.9 * 4.9) return false;
        }
        return true;
      };

      const findNearestSeat = (cx: number, cz: number): { idx: number; agent: AgentDistrictData } => {
        let bestIdx = 0;
        let bestDSq = Infinity;
        for (let ai = 0; ai < frame.agents.length; ai++) {
          const n = graph.nodes[ai + 1];
          if (!n) continue;
          const dSq = (cx - n.x) ** 2 + (cz - n.z) ** 2;
          if (dSq < bestDSq) {
            bestDSq = dSq;
            bestIdx = ai;
          }
        }
        return { idx: bestIdx, agent: frame.agents[bestIdx]! };
      };

      let subPlaced = 0;
      let subSerial = 1;
      const tryPlaceSuburbanCottage = (cx: number, cz: number, yaw: number, allowL3: boolean) => {
        if (subPlaced >= maxSuburbanCottages) return;
        if (!isClearSuburbanSpot(cx, cz, yaw)) return;
        const h = hash01(subSerial * 71 + 19);
        const tierKey = allowL3 && h > 0.84 ? "houseL3" : h > 0.44 ? "houseL2" : "houseL1";
        const cPool = pools.get(tierKey);
        if (!cPool) return;
        const near = findNearestSeat(cx, cz);
        const sc = 0.86 + hash01(subSerial * 43 + 7) * 0.16;
        const lvlNum = tierKey === "houseL3" ? 3 : tierKey === "houseL2" ? 2 : 1;
        const agg = near.agent.roles.house;
        const storySpec = classicRoleStorySpec("house", lvlNum);
        cPool.push({
          x: cx,
          y: 0.02,
          z: cz,
          ry: yaw,
          sx: sc,
          sy: sc,
          sz: sc,
          seatIndex: near.idx,
          roofColorHex: near.agent.colorHex,
          isFlattenable: true,
          isGuildHall: false,
          isAwakeTintTarget: true,
          phase: subSerial * 0.61,
          role: "house",
          selectable: {
            id: `${near.agent.seat}-suburb-${subSerial}`,
            kind: "role",
            seat: near.agent.seat,
            displayName: tierKey === "houseL3" ? "Suburban Garden Villa" : "Suburban Homestead",
            role: "house",
            level: lvlNum,
            maxLevel: MAX_BUILDING_LEVEL,
            stories: storySpec.stories,
            maxStories: storySpec.maxStories,
            roleTierTitle: tierKey === "houseL3" ? "Suburban Garden Villa" : "Suburban Cottage",
            levelReason: `Peri-urban garden cottage on the outskirts of ${near.agent.displayName}'s district`,
            nextMilestone: formatNextMilestone(lvlNum),
            countRepresented: 1,
            totalRoleCount: Math.max(1, agg.count),
            tierLabel: `L${lvlNum} · Suburban Fringe`,
            working: agg.working,
            starved: agg.starved,
            idle: agg.idle,
            worldPos: [cx, 0.02, cz],
            footprintRadius: 2.6 * sc,
          },
        });
        suburbanSpots.push({ x: cx, z: cz, r: 3.4 });
        subPlaced++;
        // Cozy yard cypress or broadleaf shade tree tucked beside the cottage!
        const treeAng = yaw + (subSerial % 2 === 0 ? 1.15 : -1.15);
        const tx = cx + Math.cos(treeAng) * 3.1;
        const tz = cz + Math.sin(treeAng) * 3.1;
        if (isClearCountrysideSpot(tx, tz, 1.8, 3.2) && !hitsAqueductLine(tx, tz, 6.2)) {
          const ts = 0.88 + hash01(subSerial * 59) * 0.34;
          pools.get(subSerial % 3 === 0 ? "treeBroadleaf" : "treeCypress")!.push({
            x: tx,
            y: 0.02,
            z: tz,
            ry: treeAng,
            sx: ts,
            sy: ts,
            sz: ts,
            seatIndex: near.idx,
            roofColorHex: 0xffffff,
            isFlattenable: true,
            isGuildHall: false,
            isAwakeTintTarget: false,
            phase: subSerial * 0.8,
          });
        }
        subSerial++;
      };

      // Priority A: Cluster cozy cottages along rural dirt `"lane"` shoulders leading out of town!
      for (let s = 0; s < graph.roadSegments.length && subPlaced < Math.floor(maxSuburbanCottages * 0.45); s++) {
        const seg = graph.roadSegments[s]!;
        if (seg.tier !== "lane" || seg.length < 10) continue;
        const nu = graph.roadNodes[seg.u]!;
        const nv = graph.roadNodes[seg.v]!;
        const dx = nv.x - nu.x;
        const dz = nv.z - nu.z;
        const len = Math.hypot(dx, dz) || 1;
        const ux = dx / len;
        const uz = dz / len;
        const nx = -uz;
        const nz = ux;
        const laneYaw = Math.atan2(ux, uz);
        for (const tFrac of [0.35, 0.72]) {
          for (const side of [-1, 1] as const) {
            const off = 6.8 + hash01(s * 17 + side * 7 + tFrac * 31) * 2.4;
            const cx = nu.x + dx * tFrac + nx * off * side;
            const cz = nu.z + dz * tFrac + nz * off * side;
            tryPlaceSuburbanCottage(cx, cz, laneYaw + (side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5), false);
          }
        }
      }

      // Priority B: Organic feathering ring `4u..28u` outside outer city blocks (including NE pasture below aqueduct & outer riverbanks!)
      const outerBlockCandidates = [...graph.cityBlocks]
        .filter((blk) => !blk.isCivicPlaza)
        .sort((a, b) => Math.hypot(b.x, b.z) - Math.hypot(a.x, a.z));
      const blockProbeCap = Math.min(outerBlockCandidates.length, 36);
      for (let bi = 0; bi < blockProbeCap && subPlaced < maxSuburbanCottages; bi++) {
        const blk = outerBlockCandidates[bi]!;
        const rLen = Math.hypot(blk.x, blk.z) || 1;
        const outX = blk.x / rLen;
        const outZ = blk.z / rLen;
        const tanX = -outZ;
        const tanZ = outX;
        const baseStep = Math.max(blk.width, blk.depth) * 0.5 + 6.5;
        const offsets: readonly [number, number][] = [
          [baseStep + 2.0, -4.5],
          [baseStep + 3.5, 4.5],
          [baseStep + 10.5, 0.0],
          [baseStep + 16.0, -6.5],
          [baseStep + 17.5, 6.5],
        ];
        for (let oi = 0; oi < offsets.length && subPlaced < maxSuburbanCottages; oi++) {
          const [radOff, tanOff] = offsets[oi]!;
          const cx = blk.x + outX * radOff + tanX * tanOff;
          const cz = blk.z + outZ * radOff + tanZ * tanOff;
          const yaw = Math.atan2(-outX, -outZ) + (hash01(bi * 29 + oi * 13) - 0.5) * 0.55;
          tryPlaceSuburbanCottage(cx, cz, yaw, oi < 2);
        }
      }

      // Priority C: Sweep a gentle peri-urban compass ring filling any remaining open pockets between `actualUrbanR * 0.78` and `actualUrbanR + 24`!
      const ringSlots = 36;
      for (let k = 0; k < ringSlots && subPlaced < maxSuburbanCottages; k++) {
        const ang = (k / ringSlots) * Math.PI * 2 + 0.17;
        for (const rMult of [0.84, 1.02, 1.18]) {
          if (subPlaced >= maxSuburbanCottages) break;
          const dist = Math.max(58, actualUrbanR * rMult) + (hash01(k * 37 + rMult * 19) - 0.5) * 10;
          const cx = Math.cos(ang) * dist;
          const cz = Math.sin(ang) * dist;
          const yaw = Math.floor(hash01(k * 53 + rMult * 11) * 4) * (Math.PI * 0.5);
          tryPlaceSuburbanCottage(cx, cz, yaw, rMult < 0.95);
        }
      }
    }

    yield "slice";
    // 1c. Sweeping Mediterranean Woodland Belts (lush instanced olive/broadleaf & cypress groves hugging outer town skirt, riverbanks & foothills!)
    const copseCount = isLargeCity ? 18 : 44;
    let treeSerial = 1;
    for (let c = 0; c < copseCount; c++) {
      const a = (c / copseCount) * Math.PI * 2 + (hash01(c * 47 + 5) - 0.5) * 0.22;
      const band = c % 4;
      const dist =
        band === 0
          ? Math.max(68, actualUrbanR * 0.88) + hash01(c * 53) * 26
          : band === 1
            ? Math.max(96, actualUrbanR * 1.12) + hash01(c * 59) * 44
            : band === 2
              ? Math.max(146, actualUrbanR + 40) + hash01(c * 63) * 68
              : flatRadius + 4 + hash01(c * 61 + 2) * 68;
      const cx = Math.cos(a) * dist;
      const cz = Math.sin(a) * dist;
      if (isInRiver(cx, cz, 12.5)) continue;
      const cty = ground(cx, cz, flatRadius);
      // Keep 1c pool copses on lower valley rim so isolated solitary clumps never perch on steep upper bare slopes!
      if (cty > 22) continue;
      if (band < 3 && !isClearCountrysideSpot(cx, cz, 5.2, 6.4)) continue;
      let nearFarm = false;
      for (const fc of farmCenters) {
        if ((cx - fc.x) ** 2 + (cz - fc.z) ** 2 < (fc.r + 5.5) ** 2) {
          nearFarm = true;
          break;
        }
      }
      if (nearFarm) continue;
      let nearSuburb = false;
      for (const sp of suburbanSpots) {
        if ((cx - sp.x) ** 2 + (cz - sp.z) ** 2 < 6.4 * 6.4) {
          nearSuburb = true;
          break;
        }
      }
      if (nearSuburb) continue;

      const groveTrees = isLargeCity ? 7 : 9 + (c % 5);
      const groveRadius = 11.5 + hash01(c * 71) * 13.5;
      for (let t = 0; t < groveTrees; t++) {
        const ta = (t / groveTrees) * Math.PI * 2 + hash01(treeSerial * 31) * 0.85;
        const tr = Math.sqrt(hash01(treeSerial * 41 + 9)) * groveRadius;
        const tx = cx + Math.cos(ta) * tr;
        const tz = cz + Math.sin(ta) * tr;
        treeSerial++;
        if (isInRiver(tx, tz, 9.0)) continue;
        const s = (1.55 + hash01(treeSerial * 61) * 1.45) * (band===3 ? .78 : 1);
        if (hitsAqueductLine(tx, tz, 3.6 + 1.4 * s)) continue;
        if (band < 3 && !isClearCountrysideSpot(tx, tz, 2.2, 3.8)) continue;
        let treeHitsSuburb = false;
        for (let si = 0; si < suburbanSpots.length; si++) {
          const sp = suburbanSpots[si]!;
          if ((tx - sp.x) ** 2 + (tz - sp.z) ** 2 < 4.2 * 4.2) {
            treeHitsSuburb = true;
            break;
          }
        }
        if (treeHitsSuburb) continue;
        const ty = ground(tx, tz, flatRadius);
        if (ty > 24) continue;
        // Seat trunks firmly into rising valley-rim slopes so zero trees ever float on tilted terrain triangles!
        const groundSink = ty > 0.4 ? 0.42 : 0.12;
        const species = hash01(treeSerial * 23);
        const key = species > 0.72 ? "treeStonePine" : species > 0.38 ? "treeBroadleaf" : "treeCypress";
        pools.get(key)!.push({
          x: tx,
          y: Math.max(0, ty - groundSink),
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
        if (band < 3 && !isClearCountrysideSpot(rx, rz, 3.2, 4.8)) continue;
        let rockHitsSuburb = false;
        for (let si = 0; si < suburbanSpots.length; si++) {
          const sp = suburbanSpots[si]!;
          if ((rx - sp.x) ** 2 + (rz - sp.z) ** 2 < (sp.r + 3.6 * rs) ** 2) {
            rockHitsSuburb = true;
            break;
          }
        }
        if (rockHitsSuburb) continue;
        const ry = ground(rx, rz, flatRadius);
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

    {
      let cypIdx = 0;
      let oliveIdx = 0;
      let farmIdx = 0;
      // Keep pastoral background hamlets strictly in the distant countryside valley skirt,
      // never crowded right behind close-up inner-woodland boulders & detailed foliage.
      const estateR = Math.max(152, Math.min(flatRadius + 36, graph.cityExtentRadius + 32));
      const placedRockEntries = pools.get("rockOutcrop")?.entries ?? [];
      const rockHalfX = pools.get("rockOutcrop")?.meshHalfX ?? 2.6;
      const rockHalfZ = pools.get("rockOutcrop")?.meshHalfZ ?? 2.2;
      const hitsPlacedRock = (px: number, pz: number, extraMargin: number): boolean => {
        for (let ri = 0; ri < placedRockEntries.length; ri++) {
          const rk = placedRockEntries[ri]!;
          const rkR = Math.hypot(rockHalfX * rk.sx, rockHalfZ * rk.sz) + extraMargin;
          if ((px - rk.x) ** 2 + (pz - rk.z) ** 2 < rkR * rkR) return true;
        }
        return false;
      };

      const isClearLandmarkSpot = (cx: number, cz: number, boundR: number): { ok: boolean; y: number } => {
        if (isInRiver(cx, cz, boundR + 11.0)) return { ok: false, y: 0 };
        if (hitsAqueductLine(cx, cz, boundR + 10.0)) return { ok: false, y: 0 };
        if (hitsPlacedRock(cx, cz, boundR + 0.85)) return { ok: false, y: 0 };
        for (const blk of landmarkBlocks(cx,cz,boundR)) {
          const blkR = Math.hypot(blk.width, blk.depth) * 0.5 + boundR + 9.0;
          if ((cx - blk.x) ** 2 + (cz - blk.z) ** 2 < blkR * blkR) return { ok: false, y: 0 };
        }
        const riverEast = riverCenterX(cz) + riverHalfWidth(cz) + 14;
        if (Math.abs(cx - riverEast) < boundR + 8.5) return { ok: false, y: 0 };
        if (Math.abs(cx) > graph.cityExtentRadius * 0.72 && Math.abs(cz - 16) < boundR + 10.0) {
          return { ok: false, y: 0 };
        }
        const y = ground(cx, cz, flatRadius);
        if (y > 9.5) return { ok: false, y };
        for (let i = 0; i < farmCenters.length; i++) {
          const fc = farmCenters[i]!;
          if ((cx - fc.x) ** 2 + (cz - fc.z) ** 2 < (fc.r + boundR + 4.5) ** 2) return { ok: false, y: 0 };
        }
        return { ok: true, y };
      };

      // 14 distributed Mediterranean countryside villa hamlets & cypress/olive groves across the painted farmland valley!
      const riverNorthZ = -Math.max(166, graph.cityExtentRadius + 30);
      const riverSouthZ = Math.max(166, graph.cityExtentRadius + 30);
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

      // Grounded Mediterranean Foothill Forest Skirts (lush olive-pine & cypress belts hugging rising foothills 360° around the valley rim — ZERO isolated floating hill trees!)
      windbreaks = cypIdx;
      const foothillGroves = 60;
      for (let fg = 0; fg < foothillGroves && (cypIdx < MAX_PASTORAL_CYPRESS || oliveIdx < MAX_PASTORAL_OLIVE); fg++) {
        const angle = fg<52 ? fg/52 : (fg-52+.5)/8;
        const baseAng = angle * Math.PI * 2 + (hash01(fg * 37 + 11) - 0.5) * 0.09;
        const bandT = (fg % 3) / 2; // staggered 3-tier skirt climbing gently from flatRadius+6 to flatRadius+108
        const baseDist = flatRadius + 5 + bandT * 52 + hash01(fg * 59 + 3) * 15;
        const gx = Math.cos(baseAng) * baseDist;
        const gz = Math.sin(baseAng) * baseDist;
        const riverGap = Math.abs(gx - riverCenterX(gz));
        if (isInRiver(gx,gz,10)) continue;
        if (riverGap < Math.max(54.0, riverHalfWidth(gz) + 46.0)) continue;
        if (hitsAqueductLine(gx, gz, 10.0)) continue;
        const gy = ground(gx, gz, flatRadius);
        if (gy < 0.8 || gy > 34.0) continue;

        const treesInGrove = 7 + (fg % 4);
        const groveSpread = 22.0 + hash01(fg * 71 + 5) * 17.0;
        for (let k = 0; k < treesInGrove; k++) {
          const seed = fg * 97 + k * 19 + 7;
          const ta = hash01(seed) * Math.PI * 2;
          const tr = Math.sqrt(hash01(seed + 31)) * groveSpread;
          const tx = gx + Math.cos(ta) * tr;
          const tz = gz + Math.sin(ta) * tr;
          if (isInRiver(tx,tz,3)) continue;
          if (Math.abs(tx - riverCenterX(tz)) < Math.max(50.0, riverHalfWidth(tz) + 42.0)) continue;
          if (hitsPlacedRock(tx, tz, 0.85)) continue;
          const ty = ground(tx, tz, flatRadius);
          if (ty < 0.6 || ty > 36.0) continue;
          // Reject sheer cliff scarps so every tree stands cleanly on forested foothill slopes
          const sxSlope = (ground(tx + 4, tz, flatRadius) - ground(tx - 4, tz, flatRadius)) / 8;
          const szSlope = (ground(tx, tz + 4, flatRadius) - ground(tx, tz - 4, flatRadius)) / 8;
          const localSlope = Math.hypot(sxSlope, szSlope);
          if (localSlope > 0.52) continue;

          // Gradually lower the canopy as the soil thins up the ridge.
          const stature=1-.46*smoothstep(3,19,ty);
          const preferOlive = hash01(seed + 53) > 0.56 && oliveIdx < MAX_PASTORAL_OLIVE;
          if (preferOlive) {
            const os = (1.9 + hash01(seed + 71) * 1.34)*stature;
            _pos.set(tx, ty, tz);
            _quat.setFromAxisAngle(_up, hash01(seed + 83) * Math.PI * 2);
            _scale.set(os * 1.12, os * (0.90 + hash01(seed + 97) * 0.25), os * 1.12);
            _mat4.compose(_pos, _quat, _scale);
            pastoralOliveMesh.setMatrixAt(oliveIdx++, _mat4);
          } else if (cypIdx < MAX_PASTORAL_CYPRESS) {
            const cs = (1.96 + hash01(seed + 71) * 1.28)*stature;
            _pos.set(tx, ty, tz);
            _quat.setFromAxisAngle(_up, hash01(seed + 83) * Math.PI * 2);
            _scale.set(cs, cs * (1.12 + hash01(seed + 97) * 0.24), cs);
            _mat4.compose(_pos, _quat, _scale);
            pastoralCypressMesh.setMatrixAt(cypIdx++, _mat4);
          }
        }
      }

      pastoralCypressMesh.count = cypIdx;

      pastoralOliveMesh.count = oliveIdx;

      pastoralFarmMesh.count = farmIdx;

    }

    yield "slice";
    // 2. Arched Stone River Bridges (Sumer-Steampunk Styled Bridges when active, legacy Caesar arches otherwise!) + Solid Submerged Limestone Pier Footings
    const bridgePool = pools.get("bridgeArch")!;
    let pierCount = 0;
    for (let i = 0; i < graph.bridges.length; i++) {
      const b = graph.bridges[i]!;
      if (!bridgeFitsCanal(b)) continue;
      if (useStyledMode) {
        const compiledBridge = styledMeshCache.getBridge(effStyle, Math.max(10.0, b.span + 2.2));
        pushCompiledMeshToStyledGroup(
          compiledBridge,
          b.x,
          -0.25,
          b.z,
          -b.angle,
          1.0,
          1.0,
          1.0,
          effStyle,
          styledIsWhiteout,
          styledIsMacro,
          null,
        );
      } else {
        const sz = Math.max(0.95, (b.span + 2.2) / 14.0);
        bridgePool.push({
          x: b.x, y: 0, z: b.z,
          ry: Math.PI / 2 - b.angle,
          sx: BRIDGE_WIDTH_SCALE, sy: 0.92, sz,
          seatIndex: -1, roofColorHex: 0xffffff,
          isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: i,
        });
      }
      const cos = Math.cos(b.angle);
      const sin = Math.sin(b.angle);
      for (const frac of [-0.46, -0.18, 0.18, 0.46]) {
        if (pierCount >= bridgePierCapacity - 1) break;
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

    // Architecturally Grounded Harbor — cleanly aligned FLUSH along an unobstructed straight river quay bank (well clear of all bridges!)
    // (`berth` precomputed earlier alongside Wonder site reservations.)

    const hCos = Math.cos(berth.yaw);
    const hSin = Math.sin(berth.yaw);
    // Helper: transform harbor-local (lx: +east/inland, -west/over-water, lz: along-bank) into world (x, z)
    const harborWorld = (lx: number, lz: number): [number, number] => [
      berth.x + lx * hCos + lz * hSin,
      berth.z - lx * hSin + lz * hCos,
    ];
    const hQuat = new Quaternion().setFromAxisAngle(_up, berth.yaw);

    const hBlvdWestEdge = (plate.kind === "coastal" ? graph.harborPos.x : berth.bankX + 11.5) - 2.35;
    const hQuayWestEdge = berth.x - 1.45;
    if (pierCount < bridgePierCapacity) {
      const apronW = Math.max(6.2, hBlvdWestEdge - hQuayWestEdge);
      const apronLocalX = (hQuayWestEdge + hBlvdWestEdge) * 0.5 - berth.x;
      const [apronCx, apronCz] = harborWorld(apronLocalX, 0);
      // Raised dressed-stone Harbor wharf plinth: top cleanly stepped at y = +0.24 (+0.06u above quayTopY = +0.18
      // with solid vertical stone riser skirts down to y = -1.65 -> height 1.89, center -0.705, ZERO Z-fighting!)
      _pos.set(apronCx, -0.705, apronCz);
      _scale.set(apronW, 1.89, 13.6);
      _mat4.compose(_pos, hQuat, _scale);
      bridgePierMesh.setMatrixAt(pierCount++, _mat4);
    }
    bridgePierMesh.count = pierCount;


    // Set A self-contained Harbor bundles (`harbor`/`harborL4`/`L7`/`L10`/`L12`) author their own stone wharf,
    // pilings, bollards, treadwheel crane, cargo crates & amphorae — suppress all 5 legacy overlapping meshes!
    harborPilingMesh.count = 0;
    harborDeckMesh.count = 0;
    harborBollardMesh.count = 0;
    harborCraneMesh.count = 0;
    harborAmphoraMesh.count = 0;


    // 3. Central Imperial Civic Forum — 100% Handcrafted Classic ERiDU Sovereign Citadel (L1–L2 Keep -> L4..L12 Pantheon Capitolium scaling cleanly with prosperity!)
    const scoreCitadelVisualTier =
      frame.castle.level >= 3
        ? frame.score >= 10_000_000
          ? 12
          : frame.score >= 1_000_000
            ? 10
            : frame.score >= 250_000
              ? 8
              : frame.score >= 50_000
                ? 6
                : frame.score >= 10_000
                  ? 4
                  : 3
        : Math.max(1, frame.castle.level);
    const effCastleLvl = Math.max(
      1,
      Math.min(
        MAX_BUILDING_LEVEL,
        Math.round(levelPreviewOverride !== null ? levelPreviewOverride : Math.max(frame.castle.level, scoreCitadelVisualTier)),
      ),
    );
    if (effCastleLvl >= 4 && !classicHighTiers) ensureClassicHighTiersLoaded();
    const castlePoolKey =
      effCastleLvl >= 4
        ? `castleL${effCastleLvl}`
        : effCastleLvl >= 3 && Boolean(assetsAny.castleL3)
          ? "castleL3"
          : "castle";
    const activeCastlePool =
      pools.get(castlePoolKey) ??
      (effCastleLvl >= 11 ? pools.get("castleL10") : undefined) ??
      pools.get("castleL3") ??
      pools.get("castle")!;
    const useCastleL3 = effCastleLvl >= 3 && Boolean(assetsAny.castleL3);
    const castleL3Bundle = assetsAny.castleL3 ?? assets.castle;
    // Seat Colossal Castle L3 (`17.2×17.2×25.5`) at `1.14x` (`~29.5u`) and handcrafted `castleL4..L10` (`<=17.6×17.6`, `26.5..34.0u`) at `1.04x`!
    const isColossalCastleL3 = effCastleLvl >= 4 || (useCastleL3 && castleL3Bundle.bounds.height >= 20.0);
    const castleScale =
      effCastleLvl >= 4
        ? 1.04
        : isColossalCastleL3
          ? 1.14
          : useCastleL3
            ? 1.38
            : 0.98 + Math.min(3, Math.max(0, effCastleLvl)) * 0.12;
    const castleCenterZ = castleNode.z + 5.0;

    {
      const cBounds = activeCastlePool.bundle.bounds;
      const cap = activeCastlePool.bundle;
      const peak = Math.max(cap.body.boundingBox?.max.y ?? 0, cap.roof?.boundingBox?.max.y ?? 0);
      const castleCrownY = 0.44 + (peak || cBounds.height) * castleScale;
      castleTop = castleCrownY;
      const castleStories = Math.min(MAX_BUILDING_LEVEL, Math.max(2, effCastleLvl));
      const castleRoleTitle =
        effCastleLvl >= 11 ? "Grand Caesar V Imperial Capitol"
          : effCastleLvl >= 9 ? "Sovereign Imperial Citadel"
            : effCastleLvl >= 6 ? "Grand Royal Citadel"
              : effCastleLvl >= 4 ? "Terraced Royal Citadel"
                : useCastleL3 ? "Sovereign Castle"
                  : "Civic Citadel Keep";
      const castleReason =
        levelPreviewOverride !== null
          ? `Previewing Classic Eridu L${effCastleLvl}`
          : isMaxedStyleCity
            ? `Day ${frame.day} era tier (L${effCastleLvl}/${MAX_BUILDING_LEVEL}) · ${castleStories}/${MAX_BUILDING_LEVEL} floors`
            : `Sovereign Citadel Level ${effCastleLvl} · ${frame.castle.monumentsBuilt.length} monuments`;
      activeCastlePool.push({
        x: castleNode.x, y: 0.44, z: castleCenterZ, ry: 0.0,
        sx: castleScale, sy: castleScale, sz: castleScale,
        seatIndex: -1, roofColorHex: 0xb65c42,
        isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: 0,
        selectable: {
          id: "castle-core",
          kind: "castle",
          displayName: effCastleLvl >= 4 ? `Eridu Citadel (L${effCastleLvl})` : useCastleL3 ? "Sovereign Castle L3" : `Castle L${effCastleLvl}`,
          level: effCastleLvl,
          maxLevel: MAX_BUILDING_LEVEL,
          stories: castleStories,
          maxStories: MAX_BUILDING_LEVEL,
          roleTierTitle: castleRoleTitle,
          levelReason: castleReason,
          nextMilestone: formatNextMilestone(effCastleLvl),
          countRepresented: 1,
          totalRoleCount: 1,
          tierLabel: `L${effCastleLvl} · ${castleRoleTitle}`,
          working: frame.castle.monumentsBuilt.length,
          starved: 0,
          idle: frame.castle.monumentsInProgress.length,
          worldPos: [castleNode.x, 0.44, castleCenterZ],
          footprintRadius: Math.max(cBounds.width, cBounds.depth) * 0.52 * castleScale,
        },
      });
    }

    // Seat Handcrafted Classic ERiDU Harbor strictly flush at `y = 0.18` aligned to the exact unobstructed river-bank tangent!
    // Smoothly evolves `harbor` (L1–L3) -> `harborL4` (L4–L6) -> `harborL7` (L7–L9) -> `harborL10` (L10)!
    {
      const effHarborTier = effCityTier;
      const harborPoolKey =
        effHarborTier >= 12
          ? "harborL12"
          : effHarborTier >= 10
            ? "harborL10"
            : effHarborTier >= 7
              ? "harborL7"
              : effHarborTier >= 4
                ? "harborL4"
                : "harbor";
      const activeHarborPool = pools.get(harborPoolKey) ?? pools.get("harbor")!;
      const resolvedHarborPoolKey = activeHarborPool.key;
      const harborScale = resolvedHarborPoolKey === "harbor" ? 1.24 : 1.12;
      {
        const authoredAnchor = (activeHarborPool.bundle as AssetBundle & {
          anchors?: { pharosLantern?: { x: number; y: number; z: number; radius?: number; height?: number } };
        }).anchors?.pharosLantern;
        const hasPharosTower =
          Boolean(authoredAnchor) ||
          resolvedHarborPoolKey === "harborL7" ||
          resolvedHarborPoolKey === "harborL10" ||
          resolvedHarborPoolKey === "harborL12";
        const isGrandPharos = resolvedHarborPoolKey === "harborL10" || resolvedHarborPoolKey === "harborL12";
        const lx = authoredAnchor ? authoredAnchor.x : (isGrandPharos ? -4.22 : -4.18);
        const ly = authoredAnchor ? authoredAnchor.y : (isGrandPharos ? 7.84 : 6.40);
        const lz = authoredAnchor ? authoredAnchor.z : (isGrandPharos ? -2.48 : -2.42);
        const c = Math.cos(berth.yaw);
        const s = Math.sin(berth.yaw);
        // Owner design lock (#817): the inland river harbor is a pure Roman River Emporium & Customs Horrea
        // (zero duplicate lighthouse tower/beam — the real monumental Pharos stands on the coastal cape at plan.lighthouse).
        harborPharos = {
          enabled: false,
          x: berth.x + lx * harborScale * c + lz * harborScale * s,
          y: 0.24 + ly * harborScale,
          z: berth.z - lx * harborScale * s + lz * harborScale * c,
          radius: authoredAnchor?.radius ?? (isGrandPharos ? 0.764 : 0.70),
          height: authoredAnchor?.height ?? (isGrandPharos ? 1.34 : 1.13),
          tier: effHarborTier,
          poolKey: resolvedHarborPoolKey,
        };
      }
      const hBounds = activeHarborPool.bundle.bounds;
      harborTop = Math.max(8.0, 0.24 + hBounds.height * harborScale);
      const harborStories = effHarborTier >= 10 ? 3 : effHarborTier >= 7 ? 2 : effHarborTier >= 4 ? 2 : 1;
      const harborTitle =
        effHarborTier >= 10 ? "Grand Customs Emporium"
          : effHarborTier >= 7 ? "River Customs Emporium"
            : effHarborTier >= 4 ? "Stone Customs Harbor"
              : "River Harbor";
      activeHarborPool.push({
        x: berth.x, y: 0.24, z: berth.z, ry: berth.yaw,
        sx: harborScale, sy: harborScale, sz: harborScale,
        seatIndex: -1, roofColorHex: 0xdc9a72,
        isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: 0,
        selectable: {
          id: "harbor-quay",
          kind: "harbor",
          displayName: harborTitle,
          level: effHarborTier,
          maxLevel: MAX_BUILDING_LEVEL,
          stories: harborStories,
          maxStories: 4,
          roleTierTitle: harborTitle,
          levelReason:
            levelPreviewOverride !== null
              ? `Previewing Classic Eridu L${effHarborTier}`
              : `River quay customs house & cargo wharf · ${frame.castle.openTraders} traders`,
          nextMilestone: formatNextMilestone(effHarborTier),
          countRepresented: 1,
          totalRoleCount: 1,
          tierLabel: `L${effHarborTier} · ${frame.castle.openTraders} Traders`,
          working: frame.castle.openTraders,
          starved: 0,
          idle: 0,
          worldPos: [berth.x, 0.24, berth.z],
          footprintRadius: Math.max(7.4, Math.max(hBounds.width, hBounds.depth) * 0.54 * harborScale),
        },
      });
    }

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
        if (plate.kind === "coastal" && (bz < plate.canalRange[0] + 2 * riverHalfWidth(bz) + 4 ||
            bz > plate.seafrontZ - 16 || graph.bridges.some(b => Math.abs(b.z-bz)<9))) continue;
        const bx = riverCenterX(bz) + bSide * (riverHalfWidth(bz) - 2.35);
        const tangentX = (riverCenterX(bz + 3) - riverCenterX(bz - 3)) / 6;
        const bYaw = Math.atan2(tangentX, 1) + (bSide > 0 ? 0 : Math.PI);
        bargePool.push({
          x: bx, y: -0.80, z: bz, ry: bYaw,
          sx: 1.05, sy: 1.05, sz: 1.05,
          seatIndex: -1, roofColorHex: 0xffffff,
          isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: bi * 1.4,
        });
      }
    }

    // 3c. Symmetric 2×3 *Caesar IV* Imperial Civic Forum Colonnade Wings (legacy runs only — omitted in Sumer-Steampunk Styled Mode so Greco-Roman temples NEVER clip the styled Castle terrace!)
    if (!useStyledMode) {
      const monumentSlots: readonly [number, number, number][] = [
        [-9.6, -7.6, 0.0],
        [0.0, -7.6, 0.0],
        [9.6, -7.6, 0.0],
        [-9.6, -14.5, 0.0],
        [0.0, -14.5, 0.0],
        [9.6, -14.5, 0.0],
      ];
      const allMonuments = [...frame.castle.monumentsBuilt, ...frame.castle.monumentsInProgress];
      for (let m = 0; m < Math.min(monumentSlots.length, allMonuments.length); m++) {
        const [ox, oz, mry] = monumentSlots[m]!;
        const mx = castleNode.x + ox;
        const mz = castleNode.z + oz;
        if (isInRiver(mx, mz, 5.0)) continue;
        const name = allMonuments[m]!;
        const isBuilt = m < frame.castle.monumentsBuilt.length;
        const mKey = monumentKey(name);
        const ms = mKey === "monumentTheatre"
          ? (isBuilt ? 0.68 : 0.58)
          : (isBuilt ? 0.96 : 0.82);
        const mPool = pools.get(mKey)!;
        const mBounds = mPool.bundle.bounds;
        mPool.push({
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
            footprintRadius: Math.max(mBounds.width, mBounds.depth) * 0.52 * ms,
          },
        });
      }
    }

    // 3d. Royal Processional Forecourt Ornaments & Dedicated East Esplanade Roman Theatre
    // Set C R2 natively builds the Roman Theatre at monumental civic scale (16.5×13.5×7.8m);
    // keep scale at 1.0× on the unobstructed East Royal Forum esplanade (`f.cx + 18.2, f.cz + 2.2`,
    // rotated to face inward toward the Castle; `riverfront.ts` clears the East wing basin & beds when active!).
    const forum = graph.castleForum;
    const cityScore = Number.isFinite(frame.score) ? Math.max(0, frame.score) : 0;
    const theatre =
      (cityScore >= 100_000 || (frame.agentCount >= 20 && (frame.day >= frame.totalDays || machineEraVisual.active))) &&
      ![...frame.castle.monumentsBuilt,...frame.castle.monumentsInProgress].some(name => monumentKey(name) === "monumentTheatre");
    builtForumTheatre = theatre;
    const theatreX = forum.cx + 18.2;
    const theatreZ = forum.cz + 2.2;
    // Astra Set C R2 upgraded Roman Theatre to true monumental 16.5 x 13.5 x 7.8m natively — remove legacy 1.60x double-scale!
    const theatreScale = 1.0;
    const isClearOfForumTheatre = (px: number, pz: number, pad: number): boolean =>
      !theatre || Math.abs(px - theatreX) >= 6.8 + pad || Math.abs(pz - theatreZ) >= 8.3 + pad;
    if (theatre) {
      const theatrePool = pools.get("monumentTheatre");
      const tBounds = theatrePool?.bundle.bounds ?? { width: 8.0, depth: 6.6, height: 4.8 };
      theatrePool?.push({
        x: theatreX, y: 0.09, z: theatreZ, ry: -Math.PI * 0.5,
        sx: theatreScale, sy: theatreScale, sz: theatreScale,
        seatIndex: -1, roofColorHex: 0xb65c42,
        isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: 0,
        selectable: {
          id: "forum-theatre", kind: "monument", displayName: "Roman Theatre", monumentName: "Roman Theatre",
          level: frame.castle.level, countRepresented: 1, totalRoleCount: 1, tierLabel: "Civic Square",
          working: 1, starved: 0, idle: 0, worldPos: [theatreX, 0.09, theatreZ],
          footprintRadius: Math.max(tBounds.width, tBounds.depth) * 0.52 * theatreScale,
        },
      });
    } else {
      pools.get("decorFountainPlaza")?.push({
        x: forum.cx - 12.6, y: 0.09, z: forum.cz + 14.5, ry: 0,
        sx: 0.96, sy: 0.96, sz: 0.96,
        seatIndex: -1, roofColorHex: 0xb65c42,
        isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: 0,
      });
    }

    // 3d-w. Order-of-Magnitude Roman Wonder Ladder (`10^6` Colosseum -> `10^10` Grand Portus)
    // Sites are precomputed above before countryside placement so farms & orchards stay clear of Wonder steps.
    for (const pw of plannedWonders) {
      const wPool = pools.get(pw.key) ?? pools.get(pw.fallbackKey);
      if (!wPool) continue;
      const wb = wPool.bundle.bounds;
      const wy = Math.max(0.08, ground(pw.wx, pw.wz));
      wPool.push({
        x: pw.wx, y: wy, z: pw.wz, ry: pw.ry,
        sx: pw.scale, sy: pw.scale, sz: pw.scale,
        seatIndex: -1, roofColorHex: 0xc29248,
        isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: pw.meta.order,
        selectable: {
          id: `wonder-${pw.meta.key}`,
          kind: "monument",
          displayName: pw.meta.name,
          monumentName: pw.meta.name,
          level: Math.min(MAX_BUILDING_LEVEL, pw.meta.order + 2),
          countRepresented: 1,
          totalRoleCount: 1,
          tierLabel: `Score Milestone · ${pw.meta.shortThreshold}`,
          working: 1,
          starved: 0,
          idle: 0,
          worldPos: [pw.wx, wy, pw.wz],
          footprintRadius: Math.max(wb.width, wb.depth) * 0.54 * pw.scale,
        },
      });
    }
    const forumStatue = pools.get("decorStatuePlinth");
    if (forumStatue) {
      for (const [ox, oz, sry] of [
        [-5.2, 16.4, 0.0],
        [5.2, 16.4, 0.0],
        [-13.4, -4.6, Math.PI * 0.5],
        [13.4, -4.6, -Math.PI * 0.5],
      ] as const) {
        const sx = forum.cx + ox;
        const sz = forum.cz + oz;
        if (!isClearOfForumTheatre(sx, sz, 1.4)) continue;
        forumStatue.push({
          x: sx, y: 0.09, z: sz, ry: sry,
          sx: 0.84, sy: 0.90, sz: 0.84,
          seatIndex: -1, roofColorHex: 0xb65c42,
          isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: sx,
        });
      }
    }
    for (const [ox, oz] of [
      [-13.4, 15.8],
      [13.4, 15.8],
      [-14.2, -16.2],
      [14.2, -16.2],
      [-7.6, 17.6],
      [7.6, 17.6],
    ] as const) {
      const tx = forum.cx + ox;
      const tz = forum.cz + oz;
      if (!isClearOfForumTheatre(tx, tz, 1.8)) continue;
      pools.get("treeCypress")!.push({
        x: tx, y: 0.09, z: tz, ry: tx * 0.7,
        sx: 0.82, sy: 0.90, sz: 0.82,
        seatIndex: -1, roofColorHex: 0xffffff,
        isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: tx,
      });
    }

    // 3d-2. Enrich wide outer corners of the Sovereign Citadel's Forum with formal paired tall cypresses, warm market stalls & statuary (strictly road- & terrace-clear!)
    if (!isLargeCity && (frame.totalBuildings >= 250 || (isMaxedStyleCity && effCityTier >= 3))) {
      const forumTerraceSpan = isColossalCastleL3 ? 19.8 : 15.2;
      const forumClearOfRoads = (fx: number, fz: number, pad: number): boolean => {
        if (isInRiver(fx, fz, pad + 2.5)) return false;
        if (Math.abs(fx - castleNode.x) < forumTerraceSpan * 0.5 + 1.4 && Math.abs(fz - castleCenterZ) < forumTerraceSpan * 0.5 + 1.4) {
          return false;
        }
        const testOBB: OBB2D = { x: fx, z: fz, yaw: 0, halfW: pad, halfD: pad };
        for (const {ro} of roadLookup(fx,fz,(pad+.45)*Math.SQRT2)) {
          if (obbsOverlap(testOBB, ro, 0.45)) return false;
        }
        for (const jc of junctionLookup(fx,fz,(pad+.45)*Math.SQRT2)) {
          if (obbIntersectsCircle(testOBB, jc.x, jc.z, jc.r, 0.45)) return false;
        }
        return true;
      };
      const forumStallPool = pools.get("decorMarketStall");
      const cornerRadX = forumTerraceSpan * 0.5 + 3.2;
      const cornerRadZ = forumTerraceSpan * 0.5 + 3.2;
      for (const sx of [-1, 1] as const) {
        for (const sz of [-1, 1] as const) {
          const bx = castleNode.x + sx * cornerRadX;
          const bz = castleCenterZ + sz * cornerRadZ;
          // Warm civic market stalls on south corners & statuary on north corners of the royal piazza
          const ax = castleNode.x + sx * (cornerRadX - 1.0);
          const az = castleCenterZ + sz * (cornerRadZ - 3.6);
          const isClearOfForumStall = (tx: number, tz: number) =>
            !(sz > 0 && forumStallPool && (tx - ax) ** 2 + (tz - az) ** 2 < 4.0 * 4.0);
          // Formal pair of tall Mediterranean cypresses framing each outer piazza corner (clear of market stall bunting)
          for (const [dx, dz] of [[0, 0], [sx * -2.2, sz * 1.1]] as const) {
            const tx = bx + dx;
            const tz = bz + dz;
            if (!forumClearOfRoads(tx, tz, 1.0) || !isClearOfForumStall(tx, tz) || !isClearOfForumTheatre(tx, tz, 1.8)) continue;
            pools.get("treeCypress")!.push({
              x: tx, y: 0.09, z: tz, ry: (sx * 1.3 + sz * 0.9),
              sx: 0.96, sy: 1.12, sz: 0.96,
              seatIndex: -1, roofColorHex: 0xffffff,
              isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: tx + tz,
            });
          }
          if (sz > 0 && forumStallPool && Math.hypot(ax - castleNode.x, az - castleCenterZ) >= 16.5 && forumClearOfRoads(ax, az, 1.8) && isClearOfForumTheatre(ax, az, 2.2)) {
            forumStallPool.push({
              x: ax, y: 0.09, z: az, ry: sx > 0 ? -Math.PI * 0.5 : Math.PI * 0.5,
              sx: 1.04, sy: 1.04, sz: 1.04,
              seatIndex: -1, roofColorHex: 0xc26a3d,
              isFlattenable: true, isGuildHall: false, isAwakeTintTarget: false, phase: ax,
            });
          } else if (sz < 0 && forumStatue && forumClearOfRoads(ax, az, 1.4)) {
            forumStatue.push({
              x: ax, y: 0.09, z: az, ry: sx > 0 ? -Math.PI * 0.5 : Math.PI * 0.5,
              sx: 0.92, sy: 0.98, sz: 0.92,
              seatIndex: -1, roofColorHex: 0xc47b3e,
              isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: ax,
            });
          }
        }
      }
    }

    yield "slice";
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
    if (aqueductPool && (frame.totalBuildings >= 500 || (isMaxedStyleCity && effCityTier >= 5)) && !isLargeCity) {
      // Helper: ensure neither aqueduct pier (`ax ± 3.6`) drops onto a paved road!
      const pierHitsRoad = (px: number, pz: number): boolean => {
        for (const seg of candidateRoads(px,pz,7)) {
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
    const nearbyFootprints=neighborhood(placedFootprints,p=>p);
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
      for (const f of nearbyFootprints(wx,wz,margin)) {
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
    // +15% incumbency hysteresis on consecutive day advances prevents Apex Ziggurats from flickering between #3 and #4 on daily coin swings!
    const topApexSeats = new Set<number>();
    if (frame.totalBuildings >= 12000) {
      const ranked = frame.agents
        .map((a, idx) => {
          const rawScore = a.wealth + a.totalBuildings * 500;
          const hyst = isConsecutiveAdvance && prevApexSeats.has(idx) ? 1.15 : 1.0;
          return { idx, score: rawScore * hyst };
        })
        .sort((a, b) => b.score - a.score || a.idx - b.idx);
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
    const urbanMidriseL6Pool = pools.get("urbanMidriseBlockL6");
    const urbanMidriseL8Pool = pools.get("urbanMidriseBlockL8");
    const urbanMidriseL10Pool = pools.get("urbanMidriseBlockL10");
    const pickQuarterPoolForTier = (
      bIdx: number,
      qIdx: number,
      wantImperial: boolean,
      blk?: { x: number; z: number },
    ): { pool: LotBatch; name: string; tier: string; lvl: number; rep: number; scale: number } => {
      // Concentric Urban -> Mid-Rise -> Suburban skyline taper on connected city blocks!
      // On 72k mega-runs (`!isMaxedStyleCity && levelPreviewOverride === null`), keep Street triangles under 2.45M by
      // limiting high-poly `urbanMidriseBlock` to the inner downtown core (`tCore <= 0.48`); on `max-eridu` & Level Preview,
      // taper smoothly across Inner Core (`L9–10`) -> Mid-Ring (`L6–8`) -> Outer Perimeter (`L3–4`)!
      const tCore = blk ? computeCoreDistanceT(blk.x, blk.z) : 0;
      let blockTier = effCityTier;
      if (levelPreviewOverride !== null) {
        if (tCore > 0.76) {
          blockTier = Math.max(3, effCityTier - (tCore > 0.94 ? 3 : 2));
        }
      } else if (isMaxedStyleCity) {
        if (tCore > 0.78) {
          blockTier = Math.min(effCityTier, 4);
        } else if (tCore > 0.48) {
          blockTier = Math.min(effCityTier, tCore > 0.65 ? 6 : 8);
        }
      } else {
        // Real runs: promote inner downtown core blocks (`tCore <= 0.48`) cleanly while preserving lean outer blocks for 60 FPS!
        if (tCore > 0.48) {
          blockTier = Math.min(effCityTier, 4);
        }
      }
      if (blockTier >= 10 && urbanMidriseL10Pool) {
        const useAlt = levelPreviewOverride === null && urbanMidriseL8Pool && (bIdx + qIdx) % 4 === 0;
        const p = useAlt ? urbanMidriseL8Pool! : urbanMidriseL10Pool;
        return {
          pool: p,
          name: useAlt ? "Grand Stepped Mid-Rise Block" : "Apex Mediterranean Mid-Rise Block",
          tier: useAlt ? "L8 · Mid-Rise Block" : "L10 · Apex Mid-Rise Block",
          lvl: useAlt ? 8 : 10,
          rep: useAlt ? 10 : 12,
          scale: 0.96,
        };
      }
      if (blockTier >= 8 && urbanMidriseL8Pool) {
        const useAlt = levelPreviewOverride === null && urbanMidriseL6Pool && (bIdx + qIdx) % 4 === 0;
        const p = useAlt ? urbanMidriseL6Pool! : urbanMidriseL8Pool;
        return {
          pool: p,
          name: useAlt ? "Courtyard Mid-Rise Block" : "Grand Stepped Mid-Rise Block",
          tier: useAlt ? "L6 · Mid-Rise Block" : "L8 · Mid-Rise Block",
          lvl: useAlt ? 6 : 8,
          rep: useAlt ? 8 : 10,
          scale: 0.96,
        };
      }
      if (blockTier >= 6 && urbanMidriseL6Pool) {
        return {
          pool: urbanMidriseL6Pool,
          name: "Courtyard Mid-Rise Block",
          tier: "L6 · Mid-Rise Block",
          lvl: Math.min(7, blockTier),
          rep: 8,
          scale: 0.96,
        };
      }
      const qPool = wantImperial && tCore <= 0.78 ? imperialQuarterPool! : (urbanQuarterPool ?? imperialQuarterPool)!;
      const isImp = qPool === imperialQuarterPool;
      return {
        pool: qPool,
        name: isImp ? "Imperial Skybridge Quarter" : "Mediterranean Courtyard Quarter",
        tier: isImp ? "×10 Imperial Quarter" : "×8 Urban Quarter",
        lvl: isImp ? 4 : 3,
        rep: isImp ? 10 : 8,
        scale: isImp ? 0.94 : 0.98,
      };
    };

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
        // 4. Lush dark Mediterranean cypress & umbrella-pine grove framing the Castellum reservoir
        // cleanly OUTSIDE the hillside boulder crescent (>= rockRadius + 0.85u clear of every boulder!)
        const groveOffsets: readonly [number, number, number, boolean][] = [
          [outDir * 14.8, -12.6, 1.85, true],
          [outDir * 18.8, -9.2, 2.05, true],
          [outDir * 21.4, -3.4, 1.95, false],
          [outDir * 21.2, 3.8, 2.10, true],
          [outDir * 18.4, 10.2, 1.90, true],
          [outDir * 13.8, 13.4, 1.75, false],
          [outDir * 3.0, -13.6, 1.65, true],
          [outDir * 2.8, 13.6, 1.70, true],
          [outDir * -2.2, -10.4, 1.55, false],
          [outDir * -2.0, 10.4, 1.60, true],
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

    yield "slice";
    // 4c. Quarter-Blocks-FIRST Pass: pack 8-12-house connected Mediterranean courtyard & mid-rise blocks with STRICT 8-point curb & road clearance!
    const allowQuarterPass =
      !isLargeCity &&
      !(levelPreviewOverride !== null && levelPreviewOverride <= 3) &&
      (frame.totalBuildings >= 350 || (isMaxedStyleCity && effCityTier >= 5)) &&
      Boolean(urbanQuarterPool || imperialQuarterPool || urbanMidriseL6Pool);
    if (allowQuarterPass) {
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
        if (!isMetropolisEra && !isMaxedStyleCity && b % 3 !== 0) continue;
        if (!isEmpireScale && !(isMaxedStyleCity && effCityTier >= 6) && (isMetropolisEra || isMaxedStyleCity) && b % 2 !== 0) continue;
        if (blk.x < riverCenterX(blk.z) && Math.abs(blk.z - royalBridgeZ0) < 28 && Math.abs(blk.x - westForumX0) < 26) continue;
        const seatIdx = blk.districtIndex - 1;
        const seatAgent = frame.agents[seatIdx];
        if (!seatAgent || (seatAgent.totalBuildings < 35 && !(isMaxedStyleCity && effCityTier >= 5))) continue;
        const qSpots: readonly [number, number][] =
          blk.width >= 20.6
            ? [[blk.x - 4.95, blk.z], [blk.x + 4.95, blk.z]]
            : [[blk.x, blk.z]];
        for (let qi = 0; qi < qSpots.length; qi++) {
          const [qx, qz] = qSpots[qi]!;
          if (hitsMegaSlot(qx, qz)) continue;
          if (!isSpotClearOfBuildings(qx, qz, 2.2)) continue;
          // Strictly monotonic upgrade: once a block earns Imperial Quarter status it NEVER downgrades when crossing 18,000 buildings!
          const wantImperial =
            Boolean(imperialQuarterPool) &&
            ((blk.distFromGuild < 46 && (b + qi) % 2 === 0) ||
              (isEmpireScale && (b + qi) % 3 !== 0));
          const qPick = pickQuarterPoolForTier(b, qi, wantImperial, blk);
          const qPool = qPick.pool;
          const isImp = qPool === imperialQuarterPool;
          const grain = frontage(qx, qz);
          const qRot = Math.floor(grain * 4) * (Math.PI * 0.5);
          const fit = fitQuarterBlockInsideBlock(
            blk,
            qx,
            qz,
            qPool.bundle.bounds.width,
            qPool.bundle.bounds.depth,
            qPick.scale,
            qRot,
          );
          if (!fit) continue;
          // Inset a few lots for pocket orchards. Never widen a validated
          // footprint or change the tier, ownership or economic count.
          const qScale = fit.sc * (frontage(qz, qx) < .17 ? .74 : 1);
          const height = qScale * (.8 + .44 * frontage(qx + 23, qz - 64));
          const qStorySpec = classicRoleStorySpec("house", qPick.lvl);
          qPool.push({
            x: qx, y: 0.04, z: qz, ry: qRot,
            sx: qScale, sy: isEmpireScale && isImp ? height * 1.12 : height, sz: qScale,
            seatIndex: seatIdx, roofColorHex: seatAgent.colorHex,
            isFlattenable: true, isGuildHall: false, isAwakeTintTarget: true, phase: b * 0.5 + qi,
            role: "house",
            selectable: {
              id: `${seatAgent.seat}-quarter-pre-${b}-${qi}`,
              kind: "role",
              seat: seatAgent.seat,
              displayName: qPick.name,
              role: "house",
              level: qPick.lvl,
              maxLevel: MAX_BUILDING_LEVEL,
              stories: qStorySpec.stories,
              maxStories: qStorySpec.maxStories,
              roleTierTitle: qPick.name,
              levelReason:
                levelPreviewOverride !== null
                  ? `Previewing Classic Eridu L${effCityTier}`
                  : `Connected residential urban block (${qPick.rep} residences)`,
              nextMilestone: formatNextMilestone(qPick.lvl),
              countRepresented: qPick.rep,
              totalRoleCount: Math.max(1, seatAgent.roles.house.count),
              tierLabel: qPick.tier,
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
      if(i%4===0)yield "slice";
      const node = graph.nodes[i + 1];
      if (!node) continue;

      const districtParcelList = graph.districtParcels[node.index] ?? [];
      const usedParcelIdx = new Uint8Array(districtParcelList.length);

      // Programmatic District Sub-Zoning: partition each agent's city blocks into 4 coherent
      // functional quarters (`civic`, `residential`, `artisan`, `agricultural`) and cluster
      // related supply chains (`clay`, `grain`, `cloth`, `timber`, `wine`) onto dedicated
      // blocks so kilns/factories never drop next to calm residential insulae.
      type SubQuarter = "civic" | "residential" | "artisan" | "agricultural";
      type SupplyChain = "clay" | "grain" | "cloth" | "timber" | "wine" | "none";
      const chainForRole = (role: BuildingRole): SupplyChain => {
        if (role === "kiln" || role === "clay pit") return "clay";
        if (role === "bakery" || role === "farm") return "grain";
        if (role === "weavery" || role === "flax field") return "cloth";
        if (role === "joinery" || role === "woodlot") return "timber";
        if (role === "winery") return "wine";
        return "none";
      };
      const quarterOrderForRole = (role: BuildingRole): readonly [SubQuarter, SubQuarter, SubQuarter, SubQuarter] => {
        if (role === "guild hall") return ["civic", "residential", "artisan", "agricultural"];
        if (role === "great house") return ["civic", "residential", "agricultural", "artisan"];
        if (role === "house") return ["residential", "civic", "agricultural", "artisan"];
        if (role === "farm" || role === "flax field" || role === "clay pit" || role === "woodlot") {
          return ["agricultural", "artisan", "residential", "civic"];
        }
        return ["artisan", "agricultural", "civic", "residential"];
      };
      const blockStats = new Map<
        string,
        { sumDist: number; sumX: number; sumZ: number; count: number; hasGuild: boolean; rural: number; workshop: number; res: number }
      >();
      const parcelBlockKeys: string[] = new Array(districtParcelList.length);
      for (let k = 0; k < districtParcelList.length; k++) {
        const p = districtParcelList[k]!;
        const bk = `${Math.floor((p.x + 13) / 26)}|${Math.floor((p.z + 11) / 22)}`;
        parcelBlockKeys[k] = bk;
        let st = blockStats.get(bk);
        if (!st) {
          st = { sumDist: 0, sumX: 0, sumZ: 0, count: 0, hasGuild: false, rural: 0, workshop: 0, res: 0 };
          blockStats.set(bk, st);
        }
        st.sumDist += p.distFromGuild;
        st.sumX += p.x;
        st.sumZ += p.z;
        st.count++;
        if (p.zone === "guild") st.hasGuild = true;
        else if (p.zone === "rural") st.rural++;
        else if (p.zone === "workshop") st.workshop++;
        else st.res++;
      }
      const blockMeta = [...blockStats.entries()].map(([bk, st]) => ({
        bk,
        meanDist: st.sumDist / Math.max(1, st.count),
        cx: st.sumX / Math.max(1, st.count),
        cz: st.sumZ / Math.max(1, st.count),
        hasGuild: st.hasGuild,
        rural: st.rural,
        workshop: st.workshop,
        res: st.res,
      }));
      blockMeta.sort((a, b) => a.meanDist - b.meanDist);
      const blockQuarter = new Map<string, SubQuarter>();
      const blockChain = new Map<string, SupplyChain>();
      const SUPPLY_CHAINS: readonly SupplyChain[] = ["clay", "grain", "cloth", "timber", "wine"];
      const nonGuildBlocks = blockMeta.filter((b) => !b.hasGuild);
      // Reserve proportional industrial & agricultural quarters based on the agent's real building mix.
      const totalArtisanRoles =
        (agent.roles.bakery?.count ?? 0) +
        (agent.roles.weavery?.count ?? 0) +
        (agent.roles.kiln?.count ?? 0) +
        (agent.roles.joinery?.count ?? 0) +
        (agent.roles.winery?.count ?? 0);
      const totalAgRoles =
        (agent.roles.farm?.count ?? 0) +
        (agent.roles["flax field"]?.count ?? 0) +
        (agent.roles["clay pit"]?.count ?? 0) +
        (agent.roles.woodlot?.count ?? 0);
      const totalResRoles =
        (agent.roles.house?.count ?? 0) +
        (agent.roles["great house"]?.count ?? 0);
      const activeTotal = Math.max(1, totalArtisanRoles + totalAgRoles + totalResRoles);
      const targetAgCount =
        nonGuildBlocks.length >= 4 && totalAgRoles > 0
          ? Math.max(1, Math.min(Math.floor(nonGuildBlocks.length * 0.45), Math.round((totalAgRoles / activeTotal) * nonGuildBlocks.length)))
          : 0;
      const targetArtisanCount =
        nonGuildBlocks.length >= 3 && totalArtisanRoles > 0
          ? Math.max(1, Math.min(Math.floor(nonGuildBlocks.length * 0.4), Math.round((totalArtisanRoles / activeTotal) * nonGuildBlocks.length)))
          : 0;
      for (const b of blockMeta) {
        if (b.hasGuild) {
          blockQuarter.set(b.bk, "civic");
          blockChain.set(b.bk, "none");
        }
      }
      let assignedAg = 0;
      for (let bi = nonGuildBlocks.length - 1; bi >= 0; bi--) {
        const b = nonGuildBlocks[bi]!;
        if (assignedAg < targetAgCount || b.rural > b.res + b.workshop) {
          blockQuarter.set(b.bk, "agricultural");
          assignedAg++;
        }
      }
      // Assign civic core block immediately adjacent to the Guild Hall if there's headroom.
      let assignedCivicCore = false;
      for (let bi = 0; bi < nonGuildBlocks.length; bi++) {
        const b = nonGuildBlocks[bi]!;
        if (blockQuarter.has(b.bk)) continue;
        if (!assignedCivicCore && nonGuildBlocks.length >= 4) {
          blockQuarter.set(b.bk, "civic");
          blockChain.set(b.bk, "none");
          assignedCivicCore = true;
        }
      }
      // Group Artisan / Industrial blocks into a contiguous angular wing separated from calm residential blocks.
      const unassignedMid = nonGuildBlocks
        .filter((b) => !blockQuarter.has(b.bk))
        .map((b) => ({
          b,
          ang: Math.atan2(b.cz - node.z, b.cx - node.x),
        }));
      const workshopAngleBias = unassignedMid.sort((u, v) => {
        const wu = u.b.workshop > u.b.res ? -1 : 0;
        const wv = v.b.workshop > v.b.res ? -1 : 0;
        if (wu !== wv) return wu - wv;
        // Prefer downwind-east/south wing so industrial clusters sit cohesively on one flank.
        const targetAng = Math.PI * 0.25 + ((i % 4) * Math.PI * 0.5);
        const du = Math.abs(Math.atan2(Math.sin(u.ang - targetAng), Math.cos(u.ang - targetAng)));
        const dv = Math.abs(Math.atan2(Math.sin(v.ang - targetAng), Math.cos(v.ang - targetAng)));
        return du - dv;
      });
      let assignedArtisan = 0;
      for (const item of workshopAngleBias) {
        if (assignedArtisan < targetArtisanCount || item.b.workshop > item.b.res) {
          blockQuarter.set(item.b.bk, "artisan");
          assignedArtisan++;
        } else {
          blockQuarter.set(item.b.bk, "residential");
          blockChain.set(item.b.bk, "none");
        }
      }
      // Assign matching supply-chain sector affinity across artisan & agricultural blocks.
      for (const b of nonGuildBlocks) {
        const q = blockQuarter.get(b.bk);
        if (q !== "artisan" && q !== "agricultural") continue;
        const ang = Math.atan2(b.cz - node.z, b.cx - node.x);
        const norm = (ang + Math.PI) / (Math.PI * 2);
        const cIdx = Math.min(SUPPLY_CHAINS.length - 1, Math.floor(norm * SUPPLY_CHAINS.length));
        blockChain.set(b.bk, SUPPLY_CHAINS[cIdx]!);
      }
      const parcelQuarter: SubQuarter[] = new Array(districtParcelList.length);
      const parcelChain: SupplyChain[] = new Array(districtParcelList.length);
      for (let k = 0; k < districtParcelList.length; k++) {
        const bk = parcelBlockKeys[k]!;
        parcelQuarter[k] = blockQuarter.get(bk) ?? "residential";
        parcelChain[k] = blockChain.get(bk) ?? "none";
      }

      /** Claim next free Voronoi parcel strictly preferring the role's functional quarter & supply-chain block (100% preserving emitted counts!). */
      const claimParcel = (
        role: BuildingRole,
        preferMega: boolean,
        allowSpillover: boolean,
      ): ZoneParcel | null => {
        const z = roleZoneFor(role);
        const qOrder = quarterOrderForRole(role);
        const wantChain = chainForRole(role);
        const preferOuter = qOrder[0] === "agricultural";
        let bestK = -1;
        let bestScore = -1e9;
        for (let k = 0; k < districtParcelList.length; k++) {
          if (usedParcelIdx[k]) continue;
          const p = districtParcelList[k]!;
          if (role !== "guild hall" && p.zone === "guild") continue;
          const exactRoleMatch = p.roleHint === role;
          const exactZoneMatch = p.zone === z;
          if (!allowSpillover && !exactRoleMatch && !exactZoneMatch && !(preferMega && p.megaSlot)) {
            continue;
          }
          const pq = parcelQuarter[k]!;
          const qRank =
            pq === qOrder[0] ? 0 : pq === qOrder[1] ? 1 : pq === qOrder[2] ? 2 : 3;
          let score = (3 - qRank) * 1000;
          if (preferMega && p.megaSlot) score += 2400;
          if (wantChain !== "none" && parcelChain[k] === wantChain) score += 360;
          if (exactRoleMatch) score += 180;
          if (exactZoneMatch) score += 90;
          // Tie-break by distance: inner for civic/residential/artisan, outer for agricultural outskirts.
          const dTerm = Math.min(200, p.distFromGuild);
          score += preferOuter ? dTerm * 0.25 : (200 - dTerm) * 0.25;
          if (score > bestScore) {
            bestScore = score;
            bestK = k;
          }
        }
        if (bestK >= 0) {
          usedParcelIdx[bestK] = 1;
          return districtParcelList[bestK]!;
        }
        // Final non-dropping guard if `role === "guild hall"` needs a guild slot when none matched.
        if (role === "guild hall") {
          for (let k = 0; k < districtParcelList.length; k++) {
            if (usedParcelIdx[k]) continue;
            usedParcelIdx[k] = 1;
            return districtParcelList[k]!;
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
        const agg = agent.roles[role];
        const isApex = poolKey === "apexZiggurat";
        const isTier4Citadel = poolKey.startsWith("citadel");

        if (useStyledMode) {
          // Real Day 1 -> Day 100 evolution: never force MAX_BUILDING_LEVEL when frame.day < 96!
          const effLevel = Math.max(
            1,
            Math.min(
              MAX_BUILDING_LEVEL,
              Math.round(
                levelPreviewOverride !== null
                  ? levelPreviewOverride
                  : isMaxedStyleCity
                    ? Math.max(1, level)
                    : isApex
                      ? 10
                      : isTier4Citadel
                        ? 9
                        : countRepresented >= 100
                          ? 7
                          : countRepresented >= 10
                            ? 5
                            : level,
              ),
            ),
          );
          const lotSeed =
            Math.imul(bSerial + 1, 73) ^
            Math.imul(Math.round(p.x * 2), 37) ^
            Math.imul(Math.round(p.z * 2), 19) ^
            Math.imul(i + 1, 53);
          const variant = ((lotSeed >>> 0) % 3) as BuildingVariant;
          const compiled = activeCrossStyleStack
            ? styledMeshCache.getCrossStyle(
                activeCrossStyleStack.base,
                activeCrossStyleStack.body,
                activeCrossStyleStack.crown,
                effLevel,
                role,
                variant,
              )
            : styledMeshCache.getBuilding(role, effLevel, effStyle, variant);
          const roleSpec = getRoleLevelSpec(role, effLevel);
          // Preserve broad mid-rise architectural proportions (`6.2u–7.8u` bases) without shrinking into skinny needles!
          const fitXZ = Math.min(
            1.04,
            (p.width + 0.85) / Math.max(1.4, compiled.bounds.width),
            (p.depth + 0.85) / Math.max(1.4, compiled.bounds.depth),
          );
          const scXZ = Math.max(0.82, fitXZ);
          const hw = compiled.bounds.width * 0.5 * scXZ;
          const hd = compiled.bounds.depth * 0.5 * scXZ;
          const scY = Math.max(0.92, Math.min(1.04, scXZ * 1.02));
          const liftY = isGuildHall || plinthTier > 0 ? 0.08 : 0.03;
          // Subtle deterministic quarter-turn yaw variety (`0`, `PI/2`, `PI`, `3*PI/2`) keyed to lot hash!
          const yawQuarter = Math.floor(hash01(bSerial * 37 + Math.round(p.x * 3) * 17 + Math.round(p.z * 3) * 13 + i * 53) * 4);
          const styledYaw = p.yaw + yawQuarter * (Math.PI * 0.5);
          markBlockBuilt(p.x, p.z, Math.max(hw, hd) + 0.45);
          const coordKey = `c:${Math.round(p.x * 2)}|${Math.round(p.z * 2)}`;
          nextPlacedLotKeys.add(coordKey);
          nextPlacedLotKeys.add(stableSlotKey);
          const selId = `${agent.seat}-${role}-${bSerial++}`;
          placedBuildingMeshCount++;
          const buildingHeight = compiled.bounds.height * scY;
          const totalRoleCnt = Math.max(1, agg.count);
          const levelReason =
            levelPreviewOverride !== null
              ? `Visual preview override at L${effLevel}`
              : isMaxedStyleCity
                ? `Day ${frame.day} era tier (${effLevel}/10) · ${compiled.stories}/${roleSpec.maxStories} floors`
                : `Driven by ${totalRoleCnt} ${role}${totalRoleCnt === 1 ? "" : "s"} in ${agent.displayName}'s district`;
          const selectable: SelectedBuilding = {
            id: selId,
            kind: "role",
            seat: agent.seat,
            displayName: `L${effLevel} ${roleSpec.roleTitle}`,
            role,
            level: effLevel,
            maxLevel: MAX_BUILDING_LEVEL,
            stories: compiled.stories,
            maxStories: roleSpec.maxStories,
            roleTierTitle: roleSpec.roleTitle,
            levelReason,
            styleId: effStyle,
            nextMilestone: roleSpec.unlockHint,
            countRepresented,
            totalRoleCount: totalRoleCnt,
            tierLabel: `L${effLevel} · ${compiled.stories}F ${roleSpec.roleTitle}`,
            working: agg.working,
            starved: agg.starved,
            idle: agg.idle,
            worldPos: [p.x, liftY, p.z],
            footprintRadius: Math.max(hw, hd) + 0.55,
          };
          styledPlacements.push({
            role,
            level: effLevel,
            variant,
            x: p.x,
            y: liftY,
            z: p.z,
            ry: styledYaw,
            sx: scXZ,
            sy: scY,
            sz: scXZ,
            halfW: hw,
            halfD: hd,
            height: buildingHeight,
            selectable,
          });
          styledEconomicAnchors.push({
            id: selId,
            seat: agent.seat,
            kind: "role",
            role,
            poolKey: `styled_${effStyle}_${role}_L${effLevel}`,
            x: p.x,
            z: p.z,
            yaw: styledYaw,
            halfW: Math.max(0.9, hw),
            halfD: Math.max(0.9, hd),
            working: agg.working,
            starved: agg.starved,
            level: effLevel,
          });
          // Register rooftop steam-vent wisps for L4+ kilns & bakeries AND L7+ Sumer-Steampunk mid-rise rooftops!
          if ((effLevel >= 4 && (role === "kiln" || role === "bakery")) || effLevel >= 7) {
            const cosY = Math.cos(styledYaw);
            const sinY = Math.sin(styledYaw);
            const offX = hw * 0.32;
            const offZ = -hd * 0.25;
            steampunkSteamAnchors.push({
              x: p.x + offX * cosY + offZ * sinY,
              y: liftY + buildingHeight * 0.94,
              z: p.z - offX * sinY + offZ * cosY,
            });
          }
          return;
        }

        // Seamless L1–L10 Classic ERiDU Pool Resolution with Natural Concentric Urban -> Mid-Rise -> Suburban Skyline Taper:
        // - Live legacy runs (`levelPreviewOverride === null && effCityTier <= 3 && level <= 3`): 100% untouched!
        // - Handcrafted L4–L10 tiers (`level >= 4` or `levelPreviewOverride !== null`): tapers smoothly from L9–10 Downtown Core -> L5–8 Mid-Ring -> L2–4 Outer Perimeter!
        const rawEffLvl = Math.max(
          1,
          Math.min(MAX_BUILDING_LEVEL, Math.round(levelPreviewOverride !== null ? levelPreviewOverride : level)),
        );
        const lotHash =
          (Math.imul(bSerial + 1, 73) ^
            Math.imul(Math.round(p.x * 2), 37) ^
            Math.imul(Math.round(p.z * 2), 19) ^
            Math.imul(i + 1, 53)) >>>
          0;
        const effLvl = taperBuildingLevel(rawEffLvl, p.x, p.z, role, lotHash);
        // Charming organic roofline variety on dense L6+ houses (`~35%` L-1 in live play; `~18%` L-1 when scrubbing preview so every step visibly pops!)
        const variedLvl =
          role === "house" && effLvl >= 6 && (levelPreviewOverride !== null ? lotHash % 5 === 0 : lotHash % 3 === 0)
            ? effLvl - 1
            : effLvl;
        let resolvedPoolKey = poolKey;
        if (levelPreviewOverride !== null) {
          resolvedPoolKey = roleTierKey(role, variedLvl);
        } else if (
          !isApex &&
          !isTier4Citadel &&
          !poolKey.startsWith("mega") &&
          (variedLvl >= 4 || isMaxedStyleCity)
        ) {
          resolvedPoolKey = roleTierKey(role, variedLvl);
        }
        const pool = pools.get(resolvedPoolKey) ?? pools.get(poolKey);
        if (!pool) return;
        const b = pool.bundle.bounds;
        const padAllow = isApex ? 3.2 : isTier4Citadel ? 1.45 : plinthTier === 2 ? 0.95 : variedLvl >= 4 ? 0.65 : 0.08;
        const fitSc = Math.min(
          scaleBoost,
          (p.width + padAllow) / Math.max(1.0, b.width),
          (p.depth + padAllow) / Math.max(1.0, b.depth),
        );
        // Fable Phase 0 placement-scale floor (`>= 0.90` on non-apex buildings so doors never shrink to toy scale!).
        const sc = isApex
          ? Math.max(0.90, Math.min(0.96, fitSc))
          : Math.max(0.90, fitSc);
        // Exact podium top math: Classic Roman Guild Halls & Citadels already include built-in stepped travertine bases & fountains (#944 #3).
        const useLegacyPlinth = useStyledMode || !isGuildHall;
        const effPlinthTier = useLegacyPlinth ? plinthTier : 0;
        const liftY = isApex && useLegacyPlinth
          ? 1.255
          : effPlinthTier === 2
            ? 1.255
            : effPlinthTier === 1
              ? 0.42
              : isGuildHall
                ? 0.08
                : 0.03;

        if (isApex && useLegacyPlinth) {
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
        } else if (effPlinthTier > 0) {
          pushCompoundPlinth(
            p.x,
            p.z,
            p.yaw,
            Math.min(p.width + 0.65, b.width * sc + 0.85),
            Math.min(p.depth + 0.65, b.depth * sc + 0.85),
            effPlinthTier === 2 ? 2 : 1,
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

        // Act I dramatic architectural ascension (`D68 4k -> D100 72k`): quantized into 5 clean architectural milestones (eliminates day-to-day vertical jitter!)
        const rawEmpireProgress = Math.max(0, Math.min(1, Math.log10(Math.max(1, agent.totalBuildings) / 140) / 1.95));
        const empireProgress = Math.round(rawEmpireProgress * 5) / 5;
        const verticalBoost =
          1.0 +
          empireProgress *
            (isApex ? 0.40 : isTier4Citadel ? 0.34 : countRepresented >= 100 ? 0.28 : countRepresented >= 10 ? 0.18 : 0.08);
        const baseSy = isApex ? sc : plinthTier === 2 && !isTier4Citadel ? sc * 1.12 : sc;
        // Preserve authentic 1:1:1 classical Roman proportions on ALL Classic Eridu assets (L1-L12 — zero vertical Y stretch!).
        const lockUniformRomanScale = !useStyledMode;
        const effSy = lockUniformRomanScale ? sc : baseSy * verticalBoost;

        // Rock-solid per-role/per-tier lot identity (`coordKey` + `stableSlotKey`) stored directly on rendered entry!
        const coordKey = `c:${Math.round(p.x * 2)}|${Math.round(p.z * 2)}`;
        const slotKey = stableSlotKey;
        nextPlacedLotKeys.add(coordKey);
        nextPlacedLotKeys.add(slotKey);
        const alreadyStood = prevPlacedLotKeys.has(coordKey) || prevPlacedLotKeys.has(slotKey);
        const isBrandNewLot = isConsecutiveAdvance && prevPlacedLotKeys.size > 0 && !alreadyStood;
        const selId = `${agent.seat}-${role}-${bSerial++}`;
        placedBuildingMeshCount++;
        const storySpec = classicRoleStorySpec(role, effLvl);
        const totalRoleCnt = Math.max(1, agg.count);
        const displayTierLabel =
          levelPreviewOverride !== null || effLvl >= 4
            ? `L${effLvl} · ${storySpec.stories}F ${storySpec.roleTitle}`
            : tierLabel;
        const levelReason =
          levelPreviewOverride !== null
            ? `Previewing Classic Eridu L${effLvl}`
            : isMaxedStyleCity
              ? `Day ${frame.day} era tier (L${effLvl}/10) · ${storySpec.stories}/${storySpec.maxStories} floors`
              : `Level ${effLvl} ${role} (${totalRoleCnt} in ${agent.displayName}'s district)`;

        // Subtle warm artisan chimney smoke wisps on active kilns & bakeries (`living-city.ts`)!
        if ((role === "kiln" || role === "bakery") && effLvl >= 2 && agg.starved < Math.max(1, agg.count)) {
          steampunkSteamAnchors.push({
            x: p.x,
            y: liftY + b.height * effSy * 0.92,
            z: p.z,
          });
        }

        pool.push({
          x: p.x,
          y: liftY,
          z: p.z,
          ry: p.yaw,
          sx: sc,
          sy: effSy,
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
          lotParcelX: p.x,
          lotParcelZ: p.z,
          selectable: {
            id: selId,
            kind: "role",
            seat: agent.seat,
            displayName: effLvl >= 4 ? `L${effLvl} ${storySpec.roleTitle}` : roleDisplayName(role, tierLabel),
            role,
            level: effLvl,
            maxLevel: MAX_BUILDING_LEVEL,
            stories: storySpec.stories,
            maxStories: storySpec.maxStories,
            roleTierTitle: storySpec.roleTitle,
            levelReason,
            nextMilestone: formatNextMilestone(effLvl),
            countRepresented,
            totalRoleCount: totalRoleCnt,
            tierLabel: displayTierLabel,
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
          const gLvl = Math.max(3, guildAgg.maxLevel);
          plannedBuildings.push({
            slotKey: `s:${agent.seat}|guild hall|center`,
            poolKey: roleTierKey("guild hall", gLvl), role: "guild hall", level: gLvl, countRepresented: 10,
            tierLabel: gLvl >= 4 ? `L${gLvl} Guild Hall` : "×10 Compound", plinthTier: 0, scaleBoost: gLvl >= 4 ? 1.04 : 1.12, isGuildHall: true,
            preferMega: true, allowSpillover: false, checkClearIfNew: false,
          });
        } else {
          const gLvl = Math.max(gc >= 4 ? 3 : gc >= 2 ? 2 : 1, guildAgg.maxLevel);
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
          if (role === "house" && lvl <= 4 && levelPreviewOverride === null && !isLargeCity && count >= 24 && (rowHousePool || marketArcadePool || insulaRowPool)) {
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
      // Uses `prevLotParcelCoords` (original un-nudged parcel coords) so road-nudged retained lots NEVER lose their pin on Day d+1!
      const assignedParcels: (ZoneParcel | null)[] = new Array(plannedBuildings.length).fill(null);
      const pinnedFlags = new Uint8Array(plannedBuildings.length);
      for (let bi = 0; bi < plannedBuildings.length; bi++) {
        const pb = plannedBuildings[bi]!;
        const prevPos = prevLotParcelCoords.get(pb.slotKey) ?? prevLotPositions.get(pb.slotKey);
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
        const prevPos = prevLotParcelCoords.get(cSlotKey) ?? prevLotPositions.get(cSlotKey);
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
          lotParcelX: p.x,
          lotParcelZ: p.z,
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
          let dPool: LotBatch | undefined;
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
            dName = "Honorific Column";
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

      // C. District Plaza Anchor for Programmatic 3D Agent Character + Sleeping Bed (`agent-characters-3d.ts`) & Click Hitbox!
      // Keep the entire Guildmaster patrol loop & rest pavilion strictly clear of river water AND every bridge/parapet!
      const isClearOfBridges = (px: number, pz: number, margin: number): boolean => {
        for (const br of graph.bridges) {
          const dx = px - br.x;
          const dz = pz - br.z;
          const c = Math.cos(br.angle);
          const s = Math.sin(br.angle);
          const halfAlong = 7.0 * Math.max(0.95, (br.span + 2.2) / 14.0) + margin;
          const along = Math.abs(dx * c + dz * s);
          const sideDist = Math.abs(dz * c - dx * s);
          if (along <= halfAlong && sideDist <= 4.1 + margin) return false;
        }
        return true;
      };
      const frontZ = node.rotY === 0 ? 5.6 : -5.6;
      const candidates = [
        { x: node.x - 6.2, z: node.z + frontZ },
        { x: node.x + 6.2, z: node.z + frontZ },
        { x: node.x - 6.2, z: node.z - frontZ },
        { x: node.x + 6.2, z: node.z - frontZ },
        { x: node.x, z: node.z + frontZ * 1.45 },
        { x: node.x, z: node.z - frontZ * 1.45 },
      ];
      let meeplePt = candidates.find((pt) => !isInRiver(pt.x, pt.z, 4.0) && isClearOfBridges(pt.x, pt.z, 3.2))
        ?? candidates.find((pt) => !isInRiver(pt.x, pt.z, 4.0) && isClearOfBridges(pt.x, pt.z, 1.4))
        ?? candidates[0]!;
      const pawnBaseY = agent.awake ? 1.35 : 0.55;
      if (!isInRiver(meeplePt.x, meeplePt.z, 4.0) && isClearOfBridges(meeplePt.x, meeplePt.z, 1.2)) {
        const pawnScale = agent.awake ? 0.72 : 0.58;
        districtPlazaAnchors.set(agent.seat, {
          x: meeplePt.x,
          y: 0.08,
          z: meeplePt.z,
          yaw: node.rotY + 0.22,
        });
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
            worldPos: [meeplePt.x, externalAgentCharacters ? 1.6 : pawnBaseY, meeplePt.z],
            footprintRadius: externalAgentCharacters ? 2.2 : 1.85,
          },
        });
        agentPawnPositions.set(agent.seat, {
          x: meeplePt.x,
          y: externalAgentCharacters ? 3.2 : pawnBaseY + 2.55 * pawnScale,
          z: meeplePt.z,
        });
        agentHaloSpots.push({
          x: meeplePt.x,
          z: meeplePt.z,
          awake: agent.awake,
          phase: i * 0.77,
          colorHex: agent.awake ? 0xfbbf24 : 0x38bdf8,
        });
      }

      // Replace flat stockpileYard with grounded clickable Roman Logistics `warehouse` facing main street!
      const warehousePt = { x: node.x + 6.2, z: node.z + frontZ };
      if (!isInRiver(warehousePt.x, warehousePt.z, 4.0)) {
        const wPool = pools.get("warehouse")!;
        const stockTotal = Object.values(agent.stock).reduce((acc, v) => acc + (Number.isFinite(v) ? v : 0), 0);
        const ws = 0.96;
        wPool.push({
          x: warehousePt.x, y: 0.08, z: warehousePt.z, ry: node.rotY,
          sx: ws, sy: ws, sz: ws,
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
        // Populate the 6 live stockpile fullness prop pools inside the Warehouse's 4 front + 4 recessed open bays!
        const bayPitch = (4.02 - 0.16) / 4;
        const cosW = Math.cos(node.rotY);
        const sinW = Math.sin(node.rotY);
        const goodsOrder = [
          ["grain", "stockpileGrainSacks"],
          ["bricks", "stockpileBrickPallets"],
          ["timber", "stockpileCedarLumber"],
          ["wine", "stockpileWineAmphorae"],
          ["cloth", "stockpileClothBolts"],
          ["bread", "stockpileBreadBaskets"],
        ] as const;
        let slot = 0;
        for (let row = 0; row < 4 && slot < 8; row++) {
          const threshold = row === 0 ? 0 : row * 100;
          for (const [good, poolKey] of goodsOrder) {
            const amount = agent.stock[good] ?? 0;
            if (!Number.isFinite(amount) || amount <= threshold) continue;
            const lx = ((slot % 4) - 1.5) * bayPitch;
            const ly = 0.12;
            const lz = slot < 4 ? 0.69 : -0.45;
            const sxW = warehousePt.x + (lx * cosW + lz * sinW) * ws;
            const syW = 0.08 + ly * ws;
            const szW = warehousePt.z + (-lx * sinW + lz * cosW) * ws;
            pools.get(poolKey)?.push({
              x: sxW, y: syW, z: szW, ry: node.rotY,
              sx: ws, sy: ws, sz: ws,
              seatIndex: i, roofColorHex: 0xffffff,
              isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: i * 1.1 + slot,
            });
            if (++slot >= 8) break;
          }
        }
      }

      // Grounded clickable Roman `granary` per district (plays real `granary.mp3` SFX & shows live grain/bread stock!)
      const cypressBackA = { x: node.x - 7.4, z: node.z + (node.rotY === 0 ? -5.2 : 5.2) };
      const cypressBackB = { x: node.x + 7.4, z: node.z + (node.rotY === 0 ? -5.2 : 5.2) };
      const isGranaryRoadClear = (gx: number, gz: number): boolean => {
        const gObb: OBB2D = { x: gx, z: gz, yaw: node.rotY, halfW: 3.1, halfD: 3.1 };
        for (const { ro } of roadLookup(gx, gz, 5.2)) {
          if (obbsOverlap(gObb, ro, 0.6)) return false;
        }
        for (const jc of junctionLookup(gx, gz, 5.2)) {
          if (obbIntersectsCircle(gObb, jc.x, jc.z, jc.r, 0.6)) return false;
        }
        return true;
      };
      const isValidGranarySpot = (pt: { x: number; z: number }, checkCypress: boolean): boolean => {
        if (isInRiver(pt.x, pt.z, 4.0) || !isClearOfBridges(pt.x, pt.z, 1.8)) return false;
        if (!isGranaryRoadClear(pt.x, pt.z)) return false;
        // Keep Granary clear of the Guild Hall's U-shaped peristyle colonnade wing (#935 #4)!
        if (Math.hypot(pt.x - node.x, pt.z - node.z) < 13.0) return false;
        if (Math.abs(pt.x - node.x) < 9.5 && Math.abs(pt.z - node.z) < 10.5) return false;
        if (Math.hypot(pt.x - warehousePt.x, pt.z - warehousePt.z) < 6.4) return false;
        if (Math.hypot(pt.x - meeplePt.x, pt.z - meeplePt.z) < 4.8) return false;
        if (checkCypress && (
          Math.hypot(pt.x - cypressBackA.x, pt.z - cypressBackA.z) < 3.4 ||
          Math.hypot(pt.x - cypressBackB.x, pt.z - cypressBackB.z) < 3.4
        )) return false;
        for (const ws of placedWonderSites) {
          if (Math.hypot(pt.x - ws.x, pt.z - ws.z) < ws.r + 3.0) return false;
        }
        return true;
      };
      const granaryCandidates: Array<{ x: number; z: number }> = [
        { x: node.x + 12.2, z: node.z + frontZ },
        { x: node.x - 12.2, z: node.z + frontZ },
        { x: node.x, z: node.z + frontZ * 2.25 },
        { x: node.x - 10.5, z: node.z - frontZ * 1.9 },
        { x: node.x + 10.5, z: node.z - frontZ * 1.9 },
      ];
      let granaryPt = granaryCandidates.find((pt) => isValidGranarySpot(pt, true));
      if (!granaryPt) {
        // Fallback radial spiral around district node so dense Day-100 districts always place a road- & portico-clear Granary (#925/#935).
        const rings = [14, 17, 20, 24, 28, 34, 40, 48];
        outerGranary: for (const rr of rings) {
          for (let k = 0; k < 12; k++) {
            const ang = (k / 12) * Math.PI * 2 + (i * 0.35);
            const pt = { x: node.x + Math.cos(ang) * rr, z: node.z + Math.sin(ang) * rr };
            if (isValidGranarySpot(pt, false)) {
              granaryPt = pt;
              break outerGranary;
            }
          }
        }
      }
      if (granaryPt) {
        const gPool = pools.get("granary");
        const foodTotal = Math.max(0, Math.round((agent.stock.grain ?? 0) + (agent.stock.bread ?? 0)));
        const gs = 0.86;
        gPool?.push({
          x: granaryPt.x, y: 0.08, z: granaryPt.z, ry: node.rotY,
          sx: gs, sy: gs, sz: gs,
          seatIndex: i, roofColorHex: agent.colorHex,
          isFlattenable: false, isGuildHall: false, isAwakeTintTarget: true, phase: i,
          selectable: {
            id: `${agent.seat}-granary`,
            kind: "monument",
            seat: agent.seat,
            displayName: "Granary",
            monumentName: "Granary",
            level: Math.max(1, guildAgg.maxLevel),
            countRepresented: 1,
            totalRoleCount: 1,
            tierLabel: "District Granary",
            working: foodTotal,
            starved: 0,
            idle: foodTotal > 0 ? 0 : 1,
            worldPos: [granaryPt.x, 0.08, granaryPt.z],
            footprintRadius: 3.1,
          },
        });
      }

      // Clickable Roman `Charter Board` kiosk per Governor plaza -> opens Policies & Automations (#952)!
      // Strictly clear of Guild Hall colonnade (`>= 10.5m` from node), Governor / sleep baldachin (`>= 5.8m` from meeplePt), Warehouse, Granary & roads (#958)!
      const cbCandidates: Array<{ x: number; z: number }> = [
        { x: node.x + 11.4, z: node.z + frontZ + 0.8 },
        { x: node.x - 11.4, z: node.z + frontZ + 0.8 },
        { x: node.x + 10.8, z: node.z - frontZ * 1.4 },
        { x: node.x - 10.8, z: node.z - frontZ * 1.4 },
      ];
      const isValidCharterSpot = (pt: { x: number; z: number }): boolean => {
        if (isInRiver(pt.x, pt.z, 3.2) || !isClearOfBridges(pt.x, pt.z, 1.4)) return false;
        if (Math.hypot(pt.x - node.x, pt.z - node.z) < 10.5) return false;
        if (Math.hypot(pt.x - meeplePt.x, pt.z - meeplePt.z) < 5.8) return false;
        if (Math.hypot(pt.x - warehousePt.x, pt.z - warehousePt.z) < 4.5) return false;
        if (granaryPt && Math.hypot(pt.x - granaryPt.x, pt.z - granaryPt.z) < 4.8) return false;
        const cObb: OBB2D = { x: pt.x, z: pt.z, yaw: node.rotY, halfW: 1.45, halfD: 1.15 };
        for (const { ro } of roadLookup(pt.x, pt.z, 3.2)) {
          if (obbsOverlap(cObb, ro, 0.4)) return false;
        }
        return true;
      };
      let charterPt = cbCandidates.find(isValidCharterSpot);
      if (!charterPt) {
        for (const rr of [11.5, 14, 17, 21, 25]) {
          for (let k = 0; k < 12 && !charterPt; k++) {
            const ang = (k / 12) * Math.PI * 2 + i * 0.4;
            const pt = { x: node.x + Math.cos(ang) * rr, z: node.z + Math.sin(ang) * rr };
            if (isValidCharterSpot(pt)) charterPt = pt;
          }
        }
      }
      if (charterPt) {
        pools.get("charterBoard")?.push({
          x: charterPt.x, y: 0.08, z: charterPt.z, ry: node.rotY,
          sx: 1.0, sy: 1.0, sz: 1.0,
          seatIndex: i, roofColorHex: agent.colorHex,
          isFlattenable: false, isGuildHall: false, isAwakeTintTarget: true, phase: i,
          selectable: {
            id: `${agent.seat}-charter-board`,
            kind: "monument",
            seat: agent.seat,
            displayName: `${agent.displayName} Charter Board`,
            monumentName: "Charter Board",
            level: Math.max(1, guildAgg.maxLevel),
            countRepresented: 1,
            totalRoleCount: agent.policies.length,
            tierLabel: "Policies & Standing Orders",
            working: agent.firingsToday,
            starved: agent.refusalsToday,
            idle: Math.max(0, agent.policies.length - agent.firingsToday),
            worldPos: [charterPt.x, 0.08, charterPt.z],
            footprintRadius: 1.65,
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
    const showBlockParks =
      !isLargeCity &&
      (frame.totalBuildings >= 300 || (isMaxedStyleCity && effCityTier >= 5)) &&
      Boolean(parkPool || fountainPool);
    // Mid-Act I (Day 68 ~4k buildings) showcases distinct villas, workshops, parks & partial quarters;
    // Metropolis/Empire (Day 80-100, >= 6k..72k buildings) erupts into wall-to-wall connected terraces & arcades (`>= +40%` instances!).
    const showDenseRowInfill =
      !isLargeCity &&
      !(levelPreviewOverride !== null && levelPreviewOverride <= 3) &&
      (frame.totalBuildings >= 6000 || (isMaxedStyleCity && effCityTier >= 4)) &&
      Boolean(rowHousePool || marketArcadePool || insulaRowPool);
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
    const showQuarterBlocks =
      !isLargeCity &&
      !(levelPreviewOverride !== null && levelPreviewOverride <= 3) &&
      (frame.totalBuildings >= 350 || (isMaxedStyleCity && effCityTier >= 5)) &&
      Boolean(urbanQuarterPool || imperialQuarterPool || urbanMidriseL6Pool);

    for (let bi = 0; bi < blockOrder.length; bi++) {
      if(bi%36===0)yield "slice";
      const b = blockOrder[bi]!;
      const blk = graph.cityBlocks[b]!;
      if (blk.isCivicPlaza) continue;
      const seatIdx = blk.districtIndex - 1;
      const seatAgent = frame.agents[seatIdx];
      const distCastle = Math.hypot(blk.x - castleNode.x, blk.z - castleNode.z);
      const isWestBridgeheadForum =
        !isLargeCity &&
        (frame.totalBuildings >= 300 || (isMaxedStyleCity && effCityTier >= 5)) &&
        blk.x < riverCenterX(blk.z) &&
        Math.abs(blk.z - royalBridgeZ) < 28 &&
        Math.abs(blk.x - westBridgeheadX) < 26;

      // 6a-0. Grand Western Market & Garden Forum (transforms the prime West Bridgehead block into a bustling Caesar IV civic plaza!)
      if (isWestBridgeheadForum && (fountainPool || parkPool)) {
        const forumSeatColor = seatAgent?.colorHex ?? 0xb65c42;
        if (
          fountainPool &&
          !isInsideRiverfrontPromenadeBand(blk.x, blk.z, RIVERFRONT_FOUNTAIN_CLEARANCE) &&
          isSpotClearOfBuildings(blk.x, blk.z, 1.8)
        ) {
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

      // 6a-1. Ultra-Dense Lean-Poly Full-Quarter Courtyard & Mid-Rise Housing Blocks (STRICT 8-point curb & road clearance -> ZERO road overhangs!)
      const allowBlockQuarter =
        isEmpireScale ||
        (isMaxedStyleCity && effCityTier >= 6) ||
        ((isMetropolisEra || isMaxedStyleCity) ? b % 2 === 0 : b % 3 === 0);
      if (showQuarterBlocks && allowBlockQuarter && !isWestBridgeheadForum && seatAgent && (seatAgent.totalBuildings >= 35 || (isMaxedStyleCity && effCityTier >= 5)) && blk.width >= 10.2 && blk.depth >= 10.0) {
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
          const qPick = pickQuarterPoolForTier(b, qi, wantImperial, blk);
          const qPool = qPick.pool;
          const grain = frontage(qx, qz);
          const qRot = Math.floor(grain * 4) * (Math.PI * 0.5);
          const fit = fitQuarterBlockInsideBlock(
            blk,
            qx,
            qz,
            qPool.bundle.bounds.width,
            qPool.bundle.bounds.depth,
            qPick.scale,
            qRot,
          );
          if (!fit) continue;
          // Inset a few lots for pocket orchards. Never widen a validated
          // footprint or change the tier, ownership or economic count.
          const qScale = fit.sc * (frontage(qz, qx) < .17 ? .74 : 1);
          const height = qScale * (.8 + .44 * frontage(qx + 23, qz - 64));
          const qStorySpec = classicRoleStorySpec("house", qPick.lvl);
          qPool.push({
            x: qx,
            y: 0.04,
            z: qz,
            ry: qRot,
            sx: qScale,
            sy: height,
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
              displayName: qPick.name,
              role: "house",
              level: qPick.lvl,
              maxLevel: MAX_BUILDING_LEVEL,
              stories: qStorySpec.stories,
              maxStories: qStorySpec.maxStories,
              roleTierTitle: qPick.name,
              levelReason:
                levelPreviewOverride !== null
                  ? `Previewing Classic Eridu L${effCityTier}`
                  : `Connected residential urban block (${qPick.rep} residences)`,
              nextMilestone: formatNextMilestone(qPick.lvl),
              countRepresented: qPick.rep,
              totalRoleCount: Math.max(1, seatAgent.roles.house.count),
              tierLabel: qPick.tier,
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

      // 6a. Shoulder-to-Shoulder Varied 3-Style Connected Urban Terraces on Day 68 / Day 100 & Maxed Metropolis (tapered by `tCore`!)
      const minRowSeatBuildings = isMaxedStyleCity ? 18 : 40;
      if (showDenseRowInfill && seatAgent && seatAgent.totalBuildings >= minRowSeatBuildings && blk.width >= 11.0 && blk.depth >= 10.0) {
        const existingCnt = blockBuildCounts[b] ?? 0;
        const styleCycle = (b * 5 + seatIdx * 3) % 3;
        const blockTCore = computeCoreDistanceT(blk.x, blk.z);
        const pickRowStyle = (ri: number, si: number): { pool: LotBatch; key: string; w: number; halfD: number; name: string; tier: string; lvl: number; rep: number } => {
          // Once high-poly terrace budget is filled on prime downtown/riverfront blocks, use lightweight tapered houses -> 50+ FPS Street!
          if (totalRowTerracesPlaced >= MAX_TOTAL_ROW_TERRACES) {
            const hKey = (b + ri + si) % 2 === 0 ? "houseL4" : "houseL3";
            return { pool: pools.get(hKey)!, key: hKey, w: 5.2, halfD: 1.9, name: "Townhouse", tier: hKey === "houseL4" ? "L4" : "L3", lvl: hKey === "houseL4" ? 4 : 3, rep: 1 };
          }
          // Outer city perimeter (`blockTCore > 0.78`): warm low-rise Mediterranean row houses & villas stepping smoothly to countryside!
          if (blockTCore > 0.78 && rowHousePool) {
            return { pool: rowHousePool, key: "urbanRowHouses", w: 6.8, halfD: 1.5, name: "Mediterranean Row Houses", tier: "Urban Terrace", lvl: 3, rep: 3 };
          }
          const roll = (styleCycle + ri + si) % 3;
          if (roll === 0 && marketArcadePool) {
            return { pool: marketArcadePool, key: "urbanMarketArcade", w: 6.8, halfD: 1.55, name: "Guild Market Arcade", tier: "Urban Arcade", lvl: 3, rep: 5 };
          }
          if (roll === 1 && insulaRowPool && (blockTCore <= 0.56 || blk.distFromGuild < 38 || seatAgent.totalBuildings >= 800)) {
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

      // 6a-2. ZERO Empty Parking-Lot Slabs: any inner/riverfront block (`distCastle <= 78` or West Bridgehead) still under-occupied (`cnt <= 2`)
      // is richly dressed as a cohesive Mediterranean Civic Garden & Market Square BEFORE deciding courtyard paving!
      if (
        !isLargeCity &&
        (frame.totalBuildings >= 250 || (isMaxedStyleCity && effCityTier >= 3)) &&
        (distCastle <= 78 || isWestBridgeheadForum) &&
        (blockBuildCounts[b] ?? 0) <= 2 &&
        blk.width >= 9.2 &&
        blk.depth >= 8.8 &&
        (parkPool || fountainPool || stallPool)
      ) {
        const plazaColor = seatAgent?.colorHex ?? 0xb65c42;
        const spotClearOfRoads = (px: number, pz: number, pad: number): boolean => {
          if (isInRiver(px, pz, pad + 2.0)) return false;
          if (isInsideRiverfrontPromenadeBand(px, pz, RIVERFRONT_FOUNTAIN_CLEARANCE)) return false;
          const tOBB: OBB2D = { x: px, z: pz, yaw: 0, halfW: pad, halfD: pad };
          for (const {ro} of roadLookup(px,pz,(pad+.35)*Math.SQRT2)) {
            if (obbsOverlap(tOBB,ro,0.35)) return false;
          }
          for (const jc of junctionLookup(px,pz,(pad+.35)*Math.SQRT2)) {
            if (obbIntersectsCircle(tOBB, jc.x, jc.z, jc.r, 0.35)) return false;
          }
          return true;
        };
        let dressedItems = 0;
        const centerPool = b % 2 === 0 ? (fountainPool ?? parkPool) : (parkPool ?? fountainPool);
        if (centerPool && isSpotClearOfBuildings(blk.x, blk.z, 2.0) && spotClearOfRoads(blk.x, blk.z, 2.0)) {
          centerPool.push({
            x: blk.x, y: 0.055, z: blk.z, ry: ((b % 4) * Math.PI) * 0.5,
            sx: 1.08, sy: 1.08, sz: 1.08,
            seatIndex: seatIdx, roofColorHex: plazaColor,
            isFlattenable: centerPool !== fountainPool, isGuildHall: false, isAwakeTintTarget: false, phase: b + 0.3,
            selectable: {
              id: `civic-square-${b}`,
              kind: "monument",
              seat: seatAgent?.seat,
              displayName: centerPool === fountainPool ? "Civic Fountain Piazza" : "Mediterranean Civic Garden",
              monumentName: centerPool === fountainPool ? "Civic Fountain Piazza" : "Mediterranean Civic Garden",
              level: 1,
              countRepresented: 1,
              totalRoleCount: 1,
              tierLabel: "Civic Square",
              working: 1, starved: 0, idle: 0,
              worldPos: [blk.x, 0.06, blk.z],
              footprintRadius: 3.1,
            },
          });
          placedFootprints.push({ x: blk.x, z: blk.z, r: 2.5 });
          dressedItems++;
        }
        // Flanking pavilion gazebo & colorful market awnings
        const sideSpanX = Math.min(5.2, blk.width * 0.30);
        const sideSpanZ = Math.min(3.6, blk.depth * 0.28);
        if (gazeboPool && isSpotClearOfBuildings(blk.x - sideSpanX, blk.z, 1.6) && spotClearOfRoads(blk.x - sideSpanX, blk.z, 1.5)) {
          gazeboPool.push({
            x: blk.x - sideSpanX, y: 0.055, z: blk.z, ry: Math.PI * 0.5,
            sx: 0.96, sy: 0.96, sz: 0.96,
            seatIndex: seatIdx, roofColorHex: plazaColor,
            isFlattenable: true, isGuildHall: false, isAwakeTintTarget: false, phase: b + 1.1,
          });
          placedFootprints.push({ x: blk.x - sideSpanX, z: blk.z, r: 1.9 });
          dressedItems++;
        }
        if (stallPool) {
          for (const [sox, soz, sry] of [
            [sideSpanX, -sideSpanZ * 0.6, -Math.PI * 0.5],
            [sideSpanX, sideSpanZ * 0.6, -Math.PI * 0.5],
            [0, -sideSpanZ, 0.0],
          ] as const) {
            const sx = blk.x + sox;
            const sz = blk.z + soz;
            if (!isSpotClearOfBuildings(sx, sz, 1.4) || !spotClearOfRoads(sx, sz, 1.3)) continue;
            stallPool.push({
              x: sx, y: 0.055, z: sz, ry: sry,
              sx: 1.02, sy: 1.02, sz: 1.02,
              seatIndex: seatIdx, roofColorHex: plazaColor,
              isFlattenable: true, isGuildHall: false, isAwakeTintTarget: false, phase: b + sox,
            });
            placedFootprints.push({ x: sx, z: sz, r: 1.5 });
            dressedItems++;
          }
        }
        // Generous shade canopy framing all 4 corners of the civic square
        const treeOffX = Math.max(2.4, blk.width * 0.36);
        const treeOffZ = Math.max(2.2, blk.depth * 0.34);
        for (const [cox, coz] of [
          [-treeOffX, -treeOffZ], [treeOffX, -treeOffZ],
          [-treeOffX, treeOffZ], [treeOffX, treeOffZ],
        ] as const) {
          const tx = blk.x + cox;
          const tz = blk.z + coz;
          if (!isSpotClearOfBuildings(tx, tz, 1.2) || !spotClearOfRoads(tx, tz, 1.0)) continue;
          const tKey = (b + (cox > 0 ? 1 : 0) + (coz > 0 ? 1 : 0)) % 2 === 0 ? "treeBroadleaf" : "treeCypress";
          const ts = 0.94 + hash01(b * 37 + cox * 7 + coz * 13) * 0.28;
          pools.get(tKey)!.push({
            x: tx, y: 0.05, z: tz, ry: hash01(b * 19 + cox) * Math.PI * 2,
            sx: ts, sy: ts, sz: ts,
            seatIndex: seatIdx, roofColorHex: 0xffffff,
            isFlattenable: true, isGuildHall: false, isAwakeTintTarget: false, phase: b + cox,
          });
          placedFootprints.push({ x: tx, z: tz, r: 1.4 });
        }
        if (dressedItems > 0) {
          blockBuildCounts[b] = (blockBuildCounts[b] ?? 0) + dressedItems;
        }
      }

      const cnt = blockBuildCounts[b] ?? 0;
      const blockArea = Math.max(1, blk.width * blk.depth);
      const coverage = (blockCoveredArea[b] ?? 0) / blockArea;

      // Lay warm dressed stone urban courtyard paving ONLY beneath genuinely occupied/dressed urban blocks (ZERO bare empty gray slabs!):
      //   - L1–L2 Village Softness: keep village grass soft (NO stone slabs!).
      //   - L3+ dense urban blocks: pave warm travertine courtyards strictly where `cnt >= 1`!
      const blockDistR = Math.hypot(blk.x, blk.z);
      const isPavedStyledBlock =
        isMaxedStyleCity &&
        effCityTier >= 3 &&
        cnt >= 1 &&
        blockDistR <= Math.max(78, graph.cityExtentRadius * 0.88);
      const allowLegacyPad = !isMaxedStyleCity && ((coverage >= 0.58 && cnt >= 3) || (isWestBridgeheadForum && cnt >= 1));
      if ((allowLegacyPad || isPavedStyledBlock || (isMaxedStyleCity && effCityTier >= 3 && isWestBridgeheadForum && cnt >= 1)) && padCount < MAX_BLOCKS) {
        const padW = Math.max(2.0, blk.width - 0.65);
        const padD = Math.max(2.0, blk.depth - 0.65);
        _pos.set(blk.x, 0.035, blk.z);
        _quat.identity();
        _scale.set(padW, 1, padD);
        _mat4.compose(_pos, _quat, _scale);
        cityBlockPadMesh.setMatrixAt(padCount++, _mat4);
        // Add tasteful courtyard cypresses & warm brass streetlamps in open courtyard pockets of styled urban blocks!
        if (isPavedStyledBlock && blk.width >= 9.5 && blk.depth >= 9.0) {
          const pocketOffsets: readonly [number, number][] = [
            [-blk.width * 0.28, -blk.depth * 0.26],
            [blk.width * 0.28, blk.depth * 0.26],
            [0, 0],
          ];
          for (let pi = 0; pi < pocketOffsets.length; pi++) {
            const [ox, oz] = pocketOffsets[pi]!;
            const px = blk.x + ox;
            const pz = blk.z + oz;
            if (!isSpotClearOfBuildings(px, pz, 2.2) || isInRiver(px, pz, 4.0)) continue;
            if (pi === 2 && lampPool && lampCount < 252) {
              lampPool.push({
                x: px, y: 0.08, z: pz, ry: hash01(b * 43 + pi) * Math.PI * 2,
                sx: 1.0, sy: 1.0, sz: 1.0,
                seatIndex: blk.districtIndex - 1, roofColorHex: 0xffffff,
                isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: b + pi,
              });
              lampCount++;
            } else {
              const treeKey = hash01(b * 31 + pi * 17) > 0.45 ? "treeCypress" : "treeBroadleaf";
              const ts = 0.86 + hash01(b * 19 + pi * 23) * 0.28;
              pools.get(treeKey)!.push({
                x: px, y: 0.06, z: pz, ry: hash01(b * 71 + pi) * Math.PI * 2,
                sx: ts, sy: ts, sz: ts,
                seatIndex: blk.districtIndex - 1, roofColorHex: 0xffffff,
                isFlattenable: true, isGuildHall: false, isAwakeTintTarget: false, phase: b + pi,
              });
              placedFootprints.push({ x: px, z: pz, r: 1.6 });
            }
          }
        }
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
          if (isInsideRiverfrontPromenadeBand(px, pz, RIVERFRONT_FOUNTAIN_CLEARANCE)) continue;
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
          let dPool: LotBatch | undefined;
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
            dName = "Honorific Column";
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

    yield "slice";
    // 6b. West Royal Bridgehead Triumphal Arch (Wonder #1):
    // Keep the riverfront quay promenade band (`outward < 5.48 + 4.8m`) 100% owned by `riverfront.ts`
    // so NO fountain, park, gazebo, stall, or tree ever collides with the waterfront retaining wall,
    // parapet coping, cypresses, planters, or terracotta amphorae (`#1019 #3`).
    if (!isLargeCity && frame.totalBuildings >= 250) {
      const archPool = pools.get("bridgeheadArch");
      if (archPool) {
        const bridgeZ = graph.bridges[0]?.z ?? 18.0;
        const archClearOfRoads = (px: number, pz: number, pad: number): boolean => {
          const tOBB: OBB2D = { x: px, z: pz, yaw: Math.PI * 0.5, halfW: pad, halfD: pad };
          for (const { ro } of roadLookup(px, pz, (pad + 0.35) * Math.SQRT2)) {
            if (obbsOverlap(tOBB, ro, 0.35)) return false;
          }
          for (const jc of junctionLookup(px, pz, (pad + 0.35) * Math.SQRT2)) {
            if (obbIntersectsCircle(tOBB, jc.x, jc.z, jc.r, 0.35)) return false;
          }
          return true;
        };
        const xExtras = [17.2, 19.4, 21.6, 15.8, 24.5, 27.0] as const;
        const zOffs = [0, -6.5, 6.5, -10.5, 10.5, -14.5, 14.5] as const;
        let placedArch = false;
        for (let xi = 0; xi < xExtras.length && !placedArch; xi++) {
          for (let zi = 0; zi < zOffs.length && !placedArch; zi++) {
            const pz = bridgeZ + zOffs[zi]!;
            const px = riverCenterX(pz) - riverHalfWidth(pz) - xExtras[xi]!;
            if (isInRiver(px, pz, 4.0)) continue;
            if (isInsideRiverfrontPromenadeBand(px, pz, RIVERFRONT_FOUNTAIN_CLEARANCE)) continue;
            if (!isSpotClearOfBuildings(px, pz, 2.0)) continue;
            if (!archClearOfRoads(px, pz, 1.5)) continue;
            const bd = archPool.bundle.bounds;
            archPool.push({
              x: px, y: 0.04, z: pz, ry: Math.PI * 0.5,
              sx: 1.0, sy: 1.0, sz: 1.0,
              seatIndex: -1, roofColorHex: 0xb65c42,
              isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: 3,
              selectable: archPool.clickable
                ? {
                    id: "west-prom-3",
                    kind: "monument",
                    displayName: "Bridgehead Triumphal Arch",
                    monumentName: "Bridgehead Triumphal Arch",
                    level: 1,
                    countRepresented: 1,
                    totalRoleCount: 1,
                    tierLabel: "Civic Monument",
                    working: 1,
                    starved: 0,
                    idle: 0,
                    worldPos: [px, 0.05, pz],
                    footprintRadius: Math.max(bd.width, bd.depth) * 0.56 + 0.3,
                  }
                : null,
            });
            placedFootprints.push({ x: px, z: pz, r: 2.85 });
            placedArch = true;
          }
        }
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

            // 1. Place clipped manicured Caesar IV park garden / market stall in the heart of each diagonal riverbank wedge (strictly outside riverfront promenade band!)
            if (
              !isInRiver(wx, wz, 3.2) &&
              !isInsideRiverfrontPromenadeBand(wx, wz, RIVERFRONT_FOUNTAIN_CLEARANCE) &&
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
              if (isInsideRiverfrontPromenadeBand(tx, tz, 2.5)) continue;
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

    // Lay generous paved travertine civic precincts, wide 6.8m entrance boulevards & corner Roman gardens integrating Wonders into the urban grid (#969/#985)!
    if (plannedWonders.length > 0 && !useStyledMode) {
      const wonderCypressPool = pools.get("treeCypress");
      const wonderLampPool = pools.get("decorStreetLamp");
      const wonderGardenPool = pools.get("decorParkGarden");
      for (let pwi = 0; pwi < plannedWonders.length; pwi++) {
        const pw = plannedWonders[pwi]!;
        const cosW = Math.cos(pw.ry);
        const sinW = Math.sin(pw.ry);
        // 1. Paved travertine precinct apron extending +3.4m beyond the Wonder podium (tiled in <= 9.5m slabs for crisp un-stretched stone UVs!)
        const apronW = pw.halfW * 2 + 6.8;
        const apronD = pw.halfD * 2 + 7.2;
        const nx = Math.max(1, Math.min(5, Math.ceil(apronW / 9.5)));
        const nz = Math.max(1, Math.min(5, Math.ceil(apronD / 9.5)));
        const tileW = apronW / nx;
        const tileD = apronD / nz;
        _quat.setFromAxisAngle(_up, pw.ry);
        for (let ix = 0; ix < nx; ix++) {
          for (let iz = 0; iz < nz; iz++) {
            if (padCount >= MAX_PAD_INSTANCES) break;
            const lx = -apronW * 0.5 + (ix + 0.5) * tileW;
            const lz = -apronD * 0.5 + (iz + 0.5) * tileD;
            const px = pw.wx + lx * cosW + lz * sinW;
            const pz = pw.wz - lx * sinW + lz * cosW;
            if (isInRiver(px, pz, 2.2)) continue;
            _pos.set(px, 0.032, pz);
            _scale.set(tileW + 0.08, 1, tileD + 0.08);
            _mat4.compose(_pos, _quat, _scale);
            cityBlockPadMesh.setMatrixAt(padCount++, _mat4);
          }
        }
        // 1b. Manicured Roman corner gardens & cypresses framing the 4 corners of the Wonder precinct apron!
        for (const sxC of [-1, 1] as const) {
          for (const szC of [-1, 1] as const) {
            const lx = sxC * (pw.halfW + 2.3);
            const lz = szC * (pw.halfD + 2.4);
            const gx = pw.wx + lx * cosW + lz * sinW;
            const gz = pw.wz - lx * sinW + lz * cosW;
            if (isInRiver(gx, gz, 3.0)) continue;
            const gObb: OBB2D = { x: gx, z: gz, yaw: pw.ry, halfW: 1.75, halfD: 1.75 };
            let hitsR = false;
            for (const { ro } of roadLookup(gx, gz, 4.2)) {
              if (obbsOverlap(gObb, ro, 0.5)) { hitsR = true; break; }
            }
            if (hitsR) continue;
            if (wonderGardenPool && szC > 0) {
              wonderGardenPool.push({
                x: gx, y: 0.05, z: gz, ry: pw.ry,
                sx: 0.88, sy: 0.88, sz: 0.88,
                seatIndex: -1, roofColorHex: 0xb65c42,
                isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: -777,
              });
            } else {
              wonderCypressPool?.push({
                x: gx, y: 0.05, z: gz, ry: pw.ry + sxC * 0.7,
                sx: 0.92, sy: 0.96, sz: 0.92,
                seatIndex: -1, roofColorHex: 0xffffff,
                isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: -777,
              });
            }
          }
        }
        // 2. Wide 6.8m paved travertine civic entrance boulevard connecting the Wonder's front edge (+Z local) straight into the nearest road curb!
        const startDist = pw.halfD + 2.6;
        const sxB = pw.wx + sinW * startDist;
        const szB = pw.wz + cosW * startDist;
        const bdx = pw.roadX - sxB;
        const bdz = pw.roadZ - szB;
        const bLen = Math.hypot(bdx, bdz);
        if (bLen >= 1.2 && bLen <= 68 && !isInRiver((sxB + pw.roadX) * 0.5, (szB + pw.roadZ) * 0.5, 2.5)) {
          const bYaw = Math.atan2(bdx, bdz);
          const bxDir = bdx / bLen;
          const bzDir = bdz / bLen;
          const perpX = bzDir;
          const perpZ = -bxDir;
          const segs = Math.max(1, Math.min(10, Math.ceil(bLen / 7.5)));
          const segLen = bLen / segs;
          _quat.setFromAxisAngle(_up, bYaw);
          for (let si = 0; si < segs; si++) {
            if (padCount >= MAX_PAD_INSTANCES) break;
            const dMid = (si + 0.5) * segLen;
            const mx = sxB + bxDir * dMid;
            const mz = szB + bzDir * dMid;
            if (isInRiver(mx, mz, 2.0)) continue;
            _pos.set(mx, 0.034, mz);
            _scale.set(6.8, 1, segLen + 0.40);
            _mat4.compose(_pos, _quat, _scale);
            cityBlockPadMesh.setMatrixAt(padCount++, _mat4);
          }
          // Flanking Tuscan cypresses & gateway lamps lining both sides of the entrance boulevard (`phase = -777` exempts from random-meadow Wonder eviction!)
          const treeStep = 7.2;
          const nPairs = Math.max(1, Math.min(6, Math.floor((bLen - 1.2) / treeStep) + 1));
          for (let ti = 0; ti < nPairs; ti++) {
            const dAlong = Math.min(bLen - 2.0, 1.6 + ti * treeStep);
            if (dAlong < 0.8) continue;
            for (const side of [-1, 1] as const) {
              const tx = sxB + bxDir * dAlong + perpX * side * 4.45;
              const tz = szB + bzDir * dAlong + perpZ * side * 4.45;
              if (isInRiver(tx, tz, 3.0)) continue;
              const tObb: OBB2D = { x: tx, z: tz, yaw: 0, halfW: 0.9, halfD: 0.9 };
              let hitsR = false;
              for (const { ro } of roadLookup(tx, tz, 3.2)) {
                if (obbsOverlap(tObb, ro, 0.5)) { hitsR = true; break; }
              }
              if (hitsR) continue;
              if (ti === 0 && wonderLampPool) {
                const lx = sxB + bxDir * 0.9 + perpX * side * 3.85;
                const lz = szB + bzDir * 0.9 + perpZ * side * 3.85;
                wonderLampPool.push({
                  x: lx, y: 0.08, z: lz, ry: bYaw,
                  sx: 1.0, sy: 1.0, sz: 1.0,
                  seatIndex: -1, roofColorHex: 0xffffff,
                  isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: -777,
                });
              }
              wonderCypressPool?.push({
                x: tx, y: 0.05, z: tz, ry: bYaw + side * 0.8 + ti,
                sx: 0.90, sy: 0.94, sz: 0.90,
                seatIndex: -1, roofColorHex: 0xffffff,
                isFlattenable: false, isGuildHall: false, isAwakeTintTarget: false, phase: -777,
              });
            }
          }
        }
      }
    }

    cityBlockPadMesh.count = padCount;
    compoundPlinthMesh.count = plinthCount;
    aqueductPlinthMesh.count = aqPlinthCount;
    aqueductBasinWaterMesh.count = aqBasinCount;
    function publish(){
      for(const page of pages)page.publish();
      for(const batch of pools.values())batch.source.adopt(batch.entries,lastAnimClockSec);
      for(const [key,pool] of live.pools){
        if(!origHasBatch(key) && pool.entries.length>0)pool.adopt([],lastAnimClockSec);
      }
      live.agentPawnPositions.clear();
      for(const [k,v] of agentPawnPositions)live.agentPawnPositions.set(k,v);
      live.districtPlazaAnchors.clear();
      for(const [k,v] of districtPlazaAnchors)live.districtPlazaAnchors.set(k,v);
      live.agentHaloSpots.splice(0,live.agentHaloSpots.length,...agentHaloSpots);
      live.placedQuarterBlocks.splice(0,live.placedQuarterBlocks.length,...placedQuarterBlocks);
      live.cachedAqueductTermini.splice(0,live.cachedAqueductTermini.length,...cachedAqueductTermini);
      live.steampunkSteamAnchors.splice(0,live.steampunkSteamAnchors.length,...steampunkSteamAnchors);
      cachedHarborBerth=berth;
      cachedHarborPharos=harborPharos;
      cachedUrbanBounds=nextUrbanBounds;
      cachedHasForumTheatre=builtForumTheatre;
      morphOriginX=castleNode.x;
      morphOriginZ=castleCenterZ;
      lastStyledCastleCrownY=castleTop;
      lastHarborCrownY=harborTop;
      prevApexSeats=new Set(topApexSeats);
      if (
        (isMaxedStyleCity || levelPreviewOverride !== null) &&
        lastBuiltSourceId === frame.sourceId &&
        lastEffectiveCityTier > 0 &&
        effCityTier > lastEffectiveCityTier
      ) {
        triggerStyleMorphFeedback();
      }
      lastEffectiveCityTier = effCityTier;
      // Keep Original ERiDU's warm circular sandstone Castle forecourt plaza visible!
      castlePlazaMesh.visible = true;
      styledCityGroup.clear();
      styledChannelMeshes.length = 0;
      styledPickBuckets.length = 0;
      styledEconomicAnchors.length = 0;
      // 1d. Round 38 (Sol P2 + Opus P2-2): Sync tight city perimeter (`uCityRadius`) + place PURE Organic 3D Countryside Landmarks with exact `0.0°` inverse shader yaw (`PASTORAL_LANDMARK_YAW = -0.314`)!
      const terrainCityRadiusUniform = (
        terrainMat.userData as { uCityRadius?: { value: number } } | undefined
      )?.uCityRadius;
      if (terrainCityRadiusUniform) {
        terrainCityRadiusUniform.value = plate.kind === "coastal" ? plate.R : Math.max(62, Math.min(graph.cityExtentRadius * 0.76, actualUrbanR * 0.94));
      }
      {
        rootTrees(live.pastoralCypressMesh,cypressTrunks);
        rootTrees(live.pastoralOliveMesh,oliveTrunks);
        const shade=terrainMat.userData.woodland as ReturnType<typeof woodlandShade>|undefined;
        shade?.paint(graph,flatRadius,plant=>{
          // Slope stands belong to the valley. Exclude the changing farm
          // windbreaks so the texture stays invariant as the town grows.
          for(const mesh of [live.pastoralCypressMesh,live.pastoralOliveMesh]){
            const a=mesh.instanceMatrix.array;
            const first=mesh===live.pastoralCypressMesh ? windbreaks : 0;
            for(let i=12+16*first;i<16*mesh.count;i+=16){
              plant(a[i]!,a[i+2]!,11+a[i-7]!*4);
            }
          }
        });
      }
      live.aqueductPlinthMesh.visible = aqPlinthCount > 0;
      live.aqueductBasinWaterMesh.visible = aqBasinCount > 0;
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

      // Populate Act II Autonomous Machine Era flat ground plaza light pools and barges!
      syncMachineGlowMatrices(graph, frame, machineEraVisual.progress, machineEraVisual.gainRatio, machineEraVisual.scoreMultiplier);
      updateAct2Spectacle(lastAnimClockSec);

    }

    // Round 38 + Phase 1: Universal Exact 3D Mesh-Bounds-vs-Paved-Roads & Curved-Junction Curb Clearance Enforcer!
    // Guarantees EVERY placed building (including Castle & Castle L3 across ALL growth tiers & pools) has ALL 4 rotated
    // actual 3D mesh corners clearing EVERY paved road+curb OBB AND EVERY curved-junction fillet circle by >= 0.28u!
    {
      const ROAD_CLEAR_PAD = 0.28;
      function syncFootprint(e:AssetEntry,hx:number,hz:number){
        if(!e.selectable)return;
        e.selectable.worldPos=[e.x,e.y,e.z];
        e.selectable.footprintRadius=Math.max(hx*e.sx,hz*e.sz);
        e.selectable.footprintHalfW=Math.max(.65,hx*e.sx);
        e.selectable.footprintHalfD=Math.max(.65,hz*e.sz);
        e.selectable.footprintYaw=e.ry;
      }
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
        for (const rc of roadLookup(x,z,testR)) {
          const maxR = testR + rc.r;
          const dx = x - rc.ro.x;
          const dz = z - rc.ro.z;
          if (dx * dx + dz * dz > maxR * maxR) continue;
          if (obbsOverlap(testOBB, rc.ro, pad)) return { kind: "road", ro: rc.ro };
        }
        for (const jc of junctionLookup(x,z,testR)) {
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
      const isRoadCheckedBuildingPool = (pool: LotBatch): boolean => {
        if (
          pool.key === "agentMeeple" ||
          pool.key === "bridgeArch" ||
          pool.key.startsWith("harbor") ||
          pool.key.startsWith("wonder") ||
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

      let processed=0;
      yield "slice";
      for (const pool of pools.values()) {
        if(++processed%32===0)yield "slice";
        if (!isRoadCheckedBuildingPool(pool) || pool.entries.length === 0) continue;
        const hx = pool.meshHalfX;
        const hz = pool.meshHalfZ;
        if (hx <= 0.01 || hz <= 0.01) continue;

        const writeEntries: AssetEntry[] = [];
        for (let ei = 0; ei < pool.entries.length; ei++) {
          const e = pool.entries[ei]!;
          const address=e.x*8192+e.z;
          const previous=fits.get(address);
          if(previous && previous.x===e.x && previous.z===e.z && previous.ry===e.ry
            && previous.hx===hx && previous.hz===hz && previous.sx===e.sx && previous.sz===e.sz){
            if(previous.result){
              const {x,z,sx,sz}=previous.result;
              if(x!==e.x || z!==e.z || sx!==e.sx || sz!==e.sz){
                e.x=x;e.z=z;e.sx=sx;e.sz=sz;
                syncFootprint(e,hx,hz);
              }
              writeEntries.push(e);
            }
            continue;
          }
          const fit:Fit={x:e.x,z:e.z,sx:e.sx,sz:e.sz,ry:e.ry,hx,hz,result:null};
          fits.set(address,fit);
          const firstHit = hitsAnyRoad(e.x, e.z, e.ry, hx * e.sx, hz * e.sz, ROAD_CLEAR_PAD);
          if (!firstHit) {
            fit.result={x:e.x,z:e.z,sx:e.sx,sz:e.sz};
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
          fit.result={x:e.x,z:e.z,sx:e.sx,sz:e.sz};
          syncFootprint(e,hx,hz);
          writeEntries.push(e);
        }
        if (writeEntries.length !== pool.entries.length) {
          pool.entries.length = 0;
          for (let wi = 0; wi < writeEntries.length; wi++) pool.entries.push(writeEntries[wi]!);
        }
      }

      // Strict Exact 2D OBB Placed-Footprint Overlap Enforcer (#583):
      // Guarantees ZERO decorative plazas (`decorFountainPlaza`, `decorParkGarden`, `decorGazebo`, `decorStatuePlinth`, `decorMarketStall`)
      // and ZERO city trees (`treeCypress`, `treeBroadleaf`) overlap ANY placed building (extractor, workshop, house, guild hall, warehouse, Castle, Harbor) with >= 0.80u margin!
      const placedBuildingOBBs: Array<{ obb: OBB2D; r: number }> = [];
      for (const pool of pools.values()) {
        const isBuildingOrHarbor =
          isRoadCheckedBuildingPool(pool) ||
          pool.key.startsWith("harbor") ||
          pool.key.startsWith("wonder");
        if (!isBuildingOrHarbor || pool.entries.length === 0) continue;
        const hx = Math.max(0.6, pool.meshHalfX);
        const hz = Math.max(0.6, pool.meshHalfZ);
        for (let ei = 0; ei < pool.entries.length; ei++) {
          const e = pool.entries[ei]!;
          const hw = hx * e.sx;
          const hd = hz * e.sz;
          placedBuildingOBBs.push({
            obb: { x: e.x, z: e.z, yaw: e.ry, halfW: hw, halfD: hd },
            r: Math.hypot(hw, hd),
          });
        }
      }

      // Relocate (rather than drop!) any standalone Granary whose loading ramp clips a Guild Hall portico or adjacent building (#935 #4 / #969 #1).
      const granaryPoolPost = pools.get("granary");
      if (granaryPoolPost && granaryPoolPost.entries.length > 0 && placedBuildingOBBs.length > 0) {
        const ghx = Math.max(2.75, granaryPoolPost.meshHalfX);
        const ghz = Math.max(2.75, granaryPoolPost.meshHalfZ);
        const granaryOverlapsPlaced = (gx: number, gz: number, yaw: number, sx: number, sz: number, skipSelfX?: number, skipSelfZ?: number): boolean => {
          const gObb: OBB2D = { x: gx, z: gz, yaw, halfW: ghx * sx, halfD: ghz * sz };
          const gr = Math.hypot(gObb.halfW, gObb.halfD);
          for (let bi = 0; bi < placedBuildingOBBs.length; bi++) {
            const b = placedBuildingOBBs[bi]!;
            if (skipSelfX !== undefined && skipSelfZ !== undefined && Math.abs(b.obb.x - skipSelfX) < 0.05 && Math.abs(b.obb.z - skipSelfZ) < 0.05) continue;
            const maxD = gr + b.r + 1.0;
            if ((gx - b.obb.x) ** 2 + (gz - b.obb.z) ** 2 > maxD * maxD) continue;
            if (obbsOverlap(gObb, b.obb, 0.72)) return true;
          }
          return false;
        };
        const isBridgeClearPost = (px: number, pz: number, margin: number): boolean => {
          for (const br of graph.bridges) {
            const dx = px - br.x;
            const dz = pz - br.z;
            const c = Math.cos(br.angle);
            const s = Math.sin(br.angle);
            const halfAlong = 7.0 * Math.max(0.95, (br.span + 2.2) / 14.0) + margin;
            const along = Math.abs(dx * c + dz * s);
            const sideDist = Math.abs(dz * c - dx * s);
            if (along <= halfAlong && sideDist <= 4.1 + margin) return false;
          }
          return true;
        };
        let gWrite = 0;
        for (let gi = 0; gi < granaryPoolPost.entries.length; gi++) {
          const ge = granaryPoolPost.entries[gi]!;
          if (!granaryOverlapsPlaced(ge.x, ge.z, ge.ry, ge.sx, ge.sz, ge.x, ge.z)) {
            granaryPoolPost.entries[gWrite++] = ge;
            continue;
          }
          // Rescue spiral around the district node to find a 100% road- & building-clear open lot!
          const anchorNode = graph.nodes[ge.seatIndex + 1];
          const cx = anchorNode?.x ?? ge.x;
          const cz = anchorNode?.z ?? ge.z;
          let rescued = false;
          const rescueRings = [14, 18, 22, 27, 33, 40, 48, 56];
          outerRescue: for (const rr of rescueRings) {
            for (let k = 0; k < 16; k++) {
              const ang = (k / 16) * Math.PI * 2 + ge.seatIndex * 0.41;
              const rx = cx + Math.cos(ang) * rr;
              const rz = cz + Math.sin(ang) * rr;
              if (isInRiver(rx, rz, 4.0) || !isBridgeClearPost(rx, rz, 2.0)) continue;
              if (plate.kind === "coastal" && rz > plate.seafrontZ - 6.0) continue;
              if (hitsAnyRoad(rx, rz, ge.ry, ghx * ge.sx, ghz * ge.sz, 0.55)) continue;
              let nearWonder = false;
              for (const ws of placedWonderSites) {
                if ((rx - ws.x) ** 2 + (rz - ws.z) ** 2 < (ws.r + 3.5) ** 2) { nearWonder = true; break; }
              }
              if (nearWonder) continue;
              if (granaryOverlapsPlaced(rx, rz, ge.ry, ge.sx, ge.sz, ge.x, ge.z)) continue;
              ge.x = rx;
              ge.z = rz;
              syncFootprint(ge, ghx, ghz);
              placedBuildingOBBs.push({
                obb: { x: rx, z: rz, yaw: ge.ry, halfW: ghx * ge.sx, halfD: ghz * ge.sz },
                r: Math.hypot(ghx * ge.sx, ghz * ge.sz),
              });
              rescued = true;
              break outerRescue;
            }
          }
          if (rescued) granaryPoolPost.entries[gWrite++] = ge;
        }
        granaryPoolPost.entries.length = gWrite;
      }

      // Suppress legacy outer pedestal fountains directly in front of Guild Halls & Citadels (#944 #3).
      const fPoolPost = pools.get("decorFountainPlaza");
      if (fPoolPost && fPoolPost.entries.length > 0) {
        const civicCenters: Array<{ x: number; z: number }> = [{ x: castleNode.x, z: castleCenterZ }];
        for (const pool of pools.values()) {
          if (
            pool.key.startsWith("guildHall") ||
            pool.key === "citadelGuild" ||
            pool.key === "apexZiggurat" ||
            pool.key === "megaGuild" ||
            pool.key.startsWith("castle")
          ) {
            for (const ce of pool.entries) civicCenters.push({ x: ce.x, z: ce.z });
          }
        }
        let fWrite = 0;
        for (let fi = 0; fi < fPoolPost.entries.length; fi++) {
          const fe = fPoolPost.entries[fi]!;
          let nearCivic = false;
          for (let ci = 0; ci < civicCenters.length; ci++) {
            const cc = civicCenters[ci]!;
            if ((fe.x - cc.x) ** 2 + (fe.z - cc.z) ** 2 < 9.5 * 9.5) {
              nearCivic = true;
              break;
            }
          }
          if (!nearCivic) fPoolPost.entries[fWrite++] = fe;
        }
        fPoolPost.entries.length = fWrite;
      }

      // Evict any rural farm/windmill, wheat strip, orchard, tree, rock, or street decor inside a placed Wonder precinct (#910).
      if (placedWonderSites.length > 0) {
        for (const pool of pools.values()) {
          const k = pool.key;
          const evictable =
            k.startsWith("farm") ||
            k.startsWith("flaxField") ||
            k.startsWith("rural") ||
            k.startsWith("tree") ||
            k === "rockOutcrop" ||
            k.startsWith("decor");
          if (!evictable || pool.entries.length === 0) continue;
          let wIdx = 0;
          for (let ei = 0; ei < pool.entries.length; ei++) {
            const e = pool.entries[ei]!;
            // Preserve intentional Wonder entrance boulevard cypresses & gateway lamps (`phase === -777`).
            if (e.phase === -777) {
              pool.entries[wIdx++] = e;
              continue;
            }
            let inside = false;
            for (let wi = 0; wi < placedWonderSites.length; wi++) {
              const ws = placedWonderSites[wi]!;
              const dx = e.x - ws.x;
              const dz = e.z - ws.z;
              if (dx * dx + dz * dz < ws.r * ws.r) {
                inside = true;
                break;
              }
            }
            if (!inside) pool.entries[wIdx++] = e;
          }
          pool.entries.length = wIdx;
        }
      }

      // Register the styled Castle terrace footprint so ZERO statues, fountains, or trees clip the Citadel walls!
      if (useStyledMode) {
        const cAnchor = styledEconomicAnchors.find((a) => a.kind === "castle");
        if (cAnchor) {
          const chw = cAnchor.halfW + 1.2;
          const chd = cAnchor.halfD + 1.2;
          placedBuildingOBBs.push({
            obb: { x: cAnchor.x, z: cAnchor.z, yaw: 0, halfW: chw, halfD: chd },
            r: Math.hypot(chw, chd),
          });
        }
      }
      // Establish small, irregular windbreaks *inside* the early street
      // grid, where the distant woodland generator deliberately never goes.
      // Retire individual groups as the corresponding blocks fill in.
      const terraces:OBB2D[]=[];
      if (frame.totalBuildings<3200) {
        const nearby=neighborhood(placedBuildingOBBs,p=>({x:p.obb.x,z:p.obb.z,r:p.r}));
        for (const block of graph.cityBlocks) {
          if (block.isCivicPlaza || block.distFromGuild>78 || block.districtIndex<1 ||
              block.width<11 || block.depth<10 || terraces.length>=64) continue;
          const seed=frontage(block.x,block.z);
          if(Math.hypot(block.x-castleNode.x,block.z-castleCenterZ)<28) continue;
          let planted=0;
          for(let k=0;k<8;k++){
            // Leave room for a small herb garden even in occupied blocks.
            if(k===4 && planted)break;
            const size=k<4 ? 1 : .53;
            const yaw=(Math.floor(seed*4)+k)*Math.PI*.5;
            const c=Math.cos(yaw),s=Math.sin(yaw);
            const across=k<4 ? (seed-.5)*.29 : (seed<.5 ? -.26 : .26);
            const x=block.x+across*block.width*c+s*block.width*.21;
            const z=block.z-across*block.depth*s+c*block.depth*.21;
            const edge={x,z,yaw,halfW:4.7*size,halfD:3.35*size};
            if (isInRiver(x,z,7*size) || hitsAqueductLine(x,z,6*size) || ground(x,z)>.2 ||
                hitsAnyRoad(x,z,yaw,edge.halfW,edge.halfD,.4) ||
                terraces.some(t=>obbsOverlap(edge,t,2.4*size)) ||
                nearby(x,z,7*size).some(p=>obbsOverlap(edge,p.obb,.75))) continue;
            terraces.push({x:x-.85*s*size,z:z-.85*c*size,yaw,halfW:3*size,halfD:1.55*size});
            for(let t=0;t<4;t++){
              if(k>=4 && t===0)continue;
              const variation=frontage(x+t,z+5*t);
              const key=t===3 ? "rockOutcrop" : t===1 ? "treeCypress" :
                t===0 && seed>.53 ? "treeStonePine" : "treeBroadleaf";
              const u=[-2.85,.18,2.76,3.58][t]!+(variation-.5)*.49;
              const v=t===3 ? -.55 : 1.24+.84*variation;
              const px=x+(c*u+s*v)*size,pz=z+(-s*u+c*v)*size;
              const scale=(t===3 ? .39 : .64+.39*variation)*Math.sqrt(size);
              pools.get(key)!.push({
                x:px,z:pz,y:ground(px,pz)-.02,ry:variation*6.28,sx:scale,sy:scale*(t===3 ? .57 : 1),sz:scale,
                seatIndex:-1,roofColorHex:0xffffff,isFlattenable:false,isGuildHall:false,isAwakeTintTarget:false,phase:variation,
              });
            }
            if(++planted>=2 || k>=4 || terraces.length>=64 || seed<.35) break;
          }
        }
      }
      // Commit only after the fit and curb passes. Picking, lot rise
      // and the crown positions now all use the corrected footprints.
      yield "ready";
      publish();

      // Materialize batched 5-channel Sumer-Steampunk styled buildings (`styledPlacements`) into 60 FPS InstancedMeshes
      // after enforcing strict paved-road OBB clearance (nudging gently inward FIRST so wide `6.2u–7.8u` buildings stay bold, never shrinking into skinny needles!)
      // & registering every footprint OBB so trees/fountains never clip styled plazas!
      if (styledPlacements.length > 0) {
        const byRoleLevel = new Map<string, StyledLotPlacement[]>();
        for (let si = 0; si < styledPlacements.length; si++) {
          const sp = styledPlacements[si]!;
          const firstHit = hitsAnyRoad(sp.x, sp.z, sp.ry, sp.halfW, sp.halfD, ROAD_CLEAR_PAD);
          if (firstHit) {
            const baseW = sp.halfW / Math.max(0.01, sp.sx);
            const baseD = sp.halfD / Math.max(0.01, sp.sz);
            let cleared = false;
            // Step 1: Try nudging gently inward away from the road/junction up to 2.2u at FULL width first!
            const dirs: readonly [number, number][] =
              firstHit.kind === "road"
                ? (() => {
                    const rCos = Math.cos(firstHit.ro.yaw);
                    const rSin = Math.sin(firstHit.ro.yaw);
                    const relX = (sp.x - firstHit.ro.x) * rCos - (sp.z - firstHit.ro.z) * rSin;
                    const pushSign = relX >= 0 ? 1 : -1;
                    return [
                      [rCos * pushSign, -rSin * pushSign],
                      [-rCos * pushSign, rSin * pushSign],
                      [rSin, rCos],
                      [-rSin, -rCos],
                    ];
                  })()
                : (() => {
                    const vx = sp.x - firstHit.x;
                    const vz = sp.z - firstHit.z;
                    const vLen = Math.hypot(vx, vz) || 1;
                    return [
                      [vx / vLen, vz / vLen],
                      [-vz / vLen, vx / vLen],
                      [vz / vLen, -vx / vLen],
                    ];
                  })();
            nudgeStyled: for (const step of [0.55, 1.15, 1.75, 2.35]) {
              for (let di = 0; di < dirs.length; di++) {
                const [dx, dz] = dirs[di]!;
                const nx = sp.x + dx * step;
                const nz = sp.z + dz * step;
                if (isInRiver(nx, nz, 3.0)) continue;
                if (!hitsAnyRoad(nx, nz, sp.ry, sp.halfW, sp.halfD, ROAD_CLEAR_PAD)) {
                  sp.x = nx;
                  sp.z = nz;
                  sp.selectable.worldPos = [nx, sp.y, nz];
                  cleared = true;
                  break nudgeStyled;
                }
              }
            }
            // Step 2: If still clipping a tight corner, trim footprint smoothly (floor `0.68` so buildings stay substantial!)
            if (!cleared) {
              let lo = 0.68;
              let hi = sp.sx;
              if (!hitsAnyRoad(sp.x, sp.z, sp.ry, baseW * lo, baseD * lo, ROAD_CLEAR_PAD)) {
                for (let it = 0; it < 10; it++) {
                  const mid = (lo + hi) * 0.5;
                  if (hitsAnyRoad(sp.x, sp.z, sp.ry, baseW * mid, baseD * mid, ROAD_CLEAR_PAD)) hi = mid;
                  else lo = mid;
                }
                sp.sx = lo;
                sp.sz = lo;
                sp.halfW = baseW * lo;
                sp.halfD = baseD * lo;
                sp.selectable.footprintRadius = Math.max(sp.halfW, sp.halfD) + 0.55;
                cleared = true;
              }
            }
            if (!cleared) continue;
          }
          placedBuildingOBBs.push({
            obb: { x: sp.x, z: sp.z, yaw: sp.ry, halfW: sp.halfW, halfD: sp.halfD },
            r: Math.hypot(sp.halfW, sp.halfD),
          });
          const key = `${sp.role}|${sp.level}|${sp.variant}`;
          let arr = byRoleLevel.get(key);
          if (!arr) {
            arr = [];
            byRoleLevel.set(key, arr);
          }
          arr.push(sp);
        }

        for (const list of byRoleLevel.values()) {
          const first = list[0]!;
          const compiled = activeCrossStyleStack
            ? styledMeshCache.getCrossStyle(
                activeCrossStyleStack.base,
                activeCrossStyleStack.body,
                activeCrossStyleStack.crown,
                first.level,
                first.role,
                first.variant,
              )
            : styledMeshCache.getBuilding(first.role, first.level, effStyle, first.variant);
          const count = list.length;
          const createChannelInstanced = (
            geo: BufferGeometry | undefined,
            channel: "solid" | "metallic" | "glazed" | "emissive" | "glass",
            castShadow: boolean,
            receiveShadow: boolean,
          ): InstancedMesh | null => {
            if (!geo) return null;
            const posAttr = geo.getAttribute("position");
            if (!posAttr || posAttr.count === 0) return null;
            const im = new InstancedMesh(geo, resolveSteampunkChannelMat(effStyle, channel, styledIsWhiteout), count);
            im.name = `Styled_${effStyle}_${first.role}_L${first.level}_v${first.variant}_${channel}`;
            im.castShadow = castShadow;
            im.receiveShadow = receiveShadow;
            im.frustumCulled = false;
            if (channel === "emissive") im.visible = !styledIsWhiteout;
            if (channel === "glass") {
              im.renderOrder = 4;
              im.visible = !styledIsWhiteout && !styledIsMacro;
            }
            for (let idx = 0; idx < count; idx++) {
              const sp = list[idx]!;
              _pos.set(sp.x, sp.y, sp.z);
              _quat.setFromAxisAngle(_up, sp.ry);
              _scale.set(sp.sx, sp.sy, sp.sz);
              _mat4.compose(_pos, _quat, _scale);
              im.setMatrixAt(idx, _mat4);
            }
            im.instanceMatrix.needsUpdate = true;
            styledCityGroup.add(im);
            styledChannelMeshes.push({ mesh: im, channel, style: effStyle });
            return im;
          };

          const solidIm = createChannelInstanced(compiled.solid, "solid", true, true);
          createChannelInstanced(compiled.metallic, "metallic", true, true);
          createChannelInstanced(compiled.glazed, "glazed", true, true);
          createChannelInstanced(compiled.emissive, "emissive", false, false);
          createChannelInstanced(compiled.glass, "glass", false, false);

          if (solidIm) {
            styledPickBuckets.push({
              mesh: solidIm,
              isInstanced: true,
              selectables: list.map((sp) => sp.selectable),
              height: compiled.bounds.height,
            });
          }
        }
      }

      // Dense Urban Perimeter Street-Wall Infill Pass (`Fable #1` — `useStyledMode && effCityTier >= 3`):
      // Lines occupied urban blocks & inner-ring downtown blocks near the Castle with cohesive 2–4 storey Sumer-Steampunk
      // perimeter infill blocks (`getPerimeterInfill`, 3 variants, strict road + building OBB clearance, 60 FPS instanced!).
      if (useStyledMode && effCityTier >= 3 && !isLargeCity) {
        interface InfillInst {
          x: number;
          z: number;
          ry: number;
          sx: number;
          sy: number;
          sz: number;
          variant: BuildingVariant;
        }
        const infillByVariant: [InfillInst[], InfillInst[], InfillInst[]] = [[], [], []];
        const infillTemplates = [
          styledMeshCache.getPerimeterInfill(effStyle, effCityTier, 0),
          styledMeshCache.getPerimeterInfill(effStyle, effCityTier, 1),
          styledMeshCache.getPerimeterInfill(effStyle, effCityTier, 2),
        ] as const;
        const maxInfillR = Math.max(76, graph.cityExtentRadius * 0.80);
        const cForum = graph.castleForum;
        let totalInfillPlaced = 0;
        const MAX_PERIMETER_INFILL = effCityTier >= 7 ? 140 : 88;

        for (let bi = 0; bi < blockOrder.length && totalInfillPlaced < MAX_PERIMETER_INFILL; bi++) {
          const b = blockOrder[bi]!;
          const blk = graph.cityBlocks[b]!;
          if (blk.isCivicPlaza || blk.width < 8.4 || blk.depth < 8.4) continue;
          const distR = Math.hypot(blk.x, blk.z);
          if (distR > maxInfillR) continue;
          const cnt = blockBuildCounts[b] ?? 0;
          const distC = Math.hypot(blk.x - castleNode.x, blk.z - castleNode.z);
          if (cnt === 0 && distC > Math.max(66, graph.cityExtentRadius * 0.54)) continue;

          // Candidate edge-aligned street-wall slots along all 4 perimeter faces of the urban block
          const halfBx = blk.width * 0.5;
          const halfBz = blk.depth * 0.5;
          const edgeOffsetZ = Math.max(1.8, halfBz - 2.35);
          const edgeOffsetX = Math.max(1.8, halfBx - 2.35);
          const edgeCandidates: Array<[number, number, number]> = [
            [blk.x, blk.z - edgeOffsetZ, 0],
            [blk.x, blk.z + edgeOffsetZ, Math.PI],
            [blk.x - edgeOffsetX, blk.z, Math.PI * 0.5],
            [blk.x + edgeOffsetX, blk.z, -Math.PI * 0.5],
          ];
          if (blk.width >= 17.5) {
            edgeCandidates.push(
              [blk.x - blk.width * 0.24, blk.z - edgeOffsetZ, 0],
              [blk.x + blk.width * 0.24, blk.z + edgeOffsetZ, Math.PI],
            );
          }
          if (blk.depth >= 17.5) {
            edgeCandidates.push(
              [blk.x - edgeOffsetX, blk.z - blk.depth * 0.24, Math.PI * 0.5],
              [blk.x + edgeOffsetX, blk.z + blk.depth * 0.24, -Math.PI * 0.5],
            );
          }

          for (let ei = 0; ei < edgeCandidates.length && totalInfillPlaced < MAX_PERIMETER_INFILL; ei++) {
            const [ix, iz, iry] = edgeCandidates[ei]!;
            if (isInRiver(ix, iz, 4.0)) continue;
            if (
              ix >= cForum.minX - 3.6 &&
              ix <= cForum.maxX + 3.6 &&
              iz >= cForum.minZ - 3.6 &&
              iz <= cForum.maxZ + 3.6
            ) {
              continue;
            }
            const variant = (((b * 29 + ei * 17) >>> 0) % 3) as BuildingVariant;
            const tpl = infillTemplates[variant]!;
            const sx = 0.88 + hash01(b * 37 + ei * 13) * 0.14;
            const sy = 0.90 + hash01(b * 53 + ei * 19) * 0.16;
            const sz = 0.88 + hash01(b * 41 + ei * 23) * 0.12;
            const hw = tpl.bounds.width * 0.5 * sx;
            const hd = tpl.bounds.depth * 0.5 * sz;
            if (hitsAnyRoad(ix, iz, iry, hw, hd, ROAD_CLEAR_PAD + 0.15)) continue;
            const candOBB: OBB2D = { x: ix, z: iz, yaw: iry, halfW: hw, halfD: hd };
            const candR = Math.hypot(hw, hd);
            let overlaps = false;
            for (let pi = 0; pi < placedBuildingOBBs.length; pi++) {
              const existing = placedBuildingOBBs[pi]!;
              const maxR = candR + existing.r + 0.42;
              const dx = ix - existing.obb.x;
              const dz = iz - existing.obb.z;
              if (dx * dx + dz * dz > maxR * maxR) continue;
              if (obbsOverlap(candOBB, existing.obb, 0.42)) {
                overlaps = true;
                break;
              }
            }
            if (overlaps) continue;
            placedBuildingOBBs.push({ obb: candOBB, r: candR });
            infillByVariant[variant]!.push({ x: ix, z: iz, ry: iry, sx, sy, sz, variant });
            totalInfillPlaced++;
          }
        }

        for (let v = 0; v < 3; v++) {
          const list = infillByVariant[v]!;
          if (list.length === 0) continue;
          const tpl = infillTemplates[v as BuildingVariant]!;
          const cnt = list.length;
          const makeInfillIm = (
            geo: BufferGeometry | undefined,
            channel: "solid" | "metallic" | "glazed" | "emissive" | "glass",
            castShadow: boolean,
            receiveShadow: boolean,
          ) => {
            if (!geo) return;
            const posAttr = geo.getAttribute("position");
            if (!posAttr || posAttr.count === 0) return;
            const im = new InstancedMesh(geo, resolveSteampunkChannelMat(effStyle, channel, styledIsWhiteout), cnt);
            im.name = `StyledInfill_${effStyle}_L${effCityTier}_v${v}_${channel}`;
            im.castShadow = castShadow;
            im.receiveShadow = receiveShadow;
            im.frustumCulled = false;
            if (channel === "emissive") im.visible = !styledIsWhiteout;
            if (channel === "glass") {
              im.renderOrder = 4;
              im.visible = !styledIsWhiteout && !styledIsMacro;
            }
            for (let idx = 0; idx < cnt; idx++) {
              const item = list[idx]!;
              _pos.set(item.x, 0.04, item.z);
              _quat.setFromAxisAngle(_up, item.ry);
              _scale.set(item.sx, item.sy, item.sz);
              _mat4.compose(_pos, _quat, _scale);
              im.setMatrixAt(idx, _mat4);
            }
            im.instanceMatrix.needsUpdate = true;
            styledCityGroup.add(im);
            styledChannelMeshes.push({ mesh: im, channel, style: effStyle });
          };
          makeInfillIm(tpl.solid, "solid", true, true);
          makeInfillIm(tpl.metallic, "metallic", true, true);
          makeInfillIm(tpl.glazed, "glazed", true, true);
          makeInfillIm(tpl.emissive, "emissive", false, false);
          makeInfillIm(tpl.glass, "glass", false, false);
        }
      }
      type Obstacle={obb:OBB2D;r:number};
      const obstacles=new WeakMap<readonly Obstacle[],ReturnType<typeof neighborhood<Obstacle>>>();
      const overlapsAnyOBB = (
        cand: OBB2D,
        candR: number,
        list: ReadonlyArray<{ obb: OBB2D; r: number }>,
        margin: number,
      ): boolean => {
        let nearby=obstacles.get(list);
        if(!nearby){
          nearby=neighborhood(list,p=>({x:p.obb.x,z:p.obb.z,r:p.r}));
          obstacles.set(list,nearby);
        }
        for(const b of nearby(cand.x,cand.z,candR+margin)){
          const maxR = candR + b.r + margin;
          const dx = cand.x - b.obb.x;
          const dz = cand.z - b.obb.z;
          if (dx * dx + dz * dz > maxR * maxR) continue;
          if (obbsOverlap(cand, b.obb, margin)) return true;
        }
        return false;
      };

      // OpenEridu Procedural Cyber-Sumer Skyscrapers: place every tower built on or before `frame.day`
      // strictly anchored inside the built urban district core on sculpted stone citadel plazas (ZERO farmland floaters!)
      // BEFORE decor/tree/annex passes so nothing clips their courtyards or plinths.
      skyscraperGroup.clear();
      citadelApronInst.count = 0;
      citadelApronInst.visible = false;
      citadelPlinthInst.count = 0;
      citadelPlinthInst.visible = false;
      citadelCurbInst.count = 0;
      citadelCurbInst.visible = false;
      citadelBollardInst.count = 0;
      citadelBollardInst.visible = false;
      citadelLampInst.count = 0;
      citadelLampInst.visible = false;
      skyscraperGroup.add(citadelApronInst, citadelPlinthInst, citadelCurbInst, citadelBollardInst, citadelLampInst);
      let ctApronIdx = 0;
      let ctPlinthIdx = 0;
      let ctCurbIdx = 0;
      let ctBollardIdx = 0;
      let ctLampIdx = 0;
      placedSkyscrapers.length = 0;
      skylineBounds = {
        towerCount: 0,
        maxHeight: 0,
        centerX: 0,
        centerZ: 0,
        spanRadius: 0,
        minX: 0,
        maxX: 0,
        minZ: 0,
        maxZ: 0,
      };
      if (frame.towers && frame.towers.length > 0 && frame.blueprints && frame.blueprints.length > 0) {
        const bpById = new Map<string, BlueprintRecord>();
        for (let bi = 0; bi < frame.blueprints.length; bi++) {
          const bp = frame.blueprints[bi]!;
          bpById.set(bp.spec.id, bp);
        }
        const activeTowers = frame.towers
          .filter((t) => t.builtDay <= frame.day && bpById.has(t.blueprintId))
          .sort((a, b) => a.builtDay - b.builtDay || a.id.localeCompare(b.id));
        const seatIdxById = new Map<string, number>();
        for (let ai = 0; ai < frame.agents.length; ai++) {
          seatIdxById.set(frame.agents[ai]!.seat, ai);
        }
        const towerOBBs: Array<{ obb: OBB2D; r: number }> = [];
        const isBasaltTheme = frame.cityTheme?.mood === "kiln_twilight";
        const urbanCoreMaxR = Math.max(44, Math.min(graph.cityExtentRadius * 0.66, 86));
        const urbanBeltMaxR = Math.max(54, Math.min(graph.cityExtentRadius * 0.76, 98));
        const cForum = graph.castleForum;

        const isValidTowerSpot = (
          cx: number,
          cz: number,
          cyaw: number,
          halfW: number,
          halfD: number,
          towerR: number,
          maxCityR: number,
          bldgMargin: number,
        ): boolean => {
          if (Math.hypot(cx, cz) > maxCityR) return false;
          if (isInRiver(cx, cz, towerR + 3.2)) return false;
          if (
            cx >= cForum.minX - halfW - 2.4 &&
            cx <= cForum.maxX + halfW + 2.4 &&
            cz >= cForum.minZ - halfD - 2.4 &&
            cz <= cForum.maxZ + halfD + 2.4
          ) {
            return false;
          }
          if (hitsAnyRoad(cx, cz, cyaw, halfW, halfD, ROAD_CLEAR_PAD + 0.35)) return false;
          const candOBB: OBB2D = { x: cx, z: cz, yaw: cyaw, halfW, halfD };
          if (overlapsAnyOBB(candOBB, towerR, placedBuildingOBBs, bldgMargin)) return false;
          if (overlapsAnyOBB(candOBB, towerR, towerOBBs, 1.85)) return false;
          return true;
        };

        for (let ti = 0; ti < activeTowers.length; ti++) {
          if (!skyscraperEngine) {
            ensureSkyscraperEngine();
            break;
          }
          const tower = activeTowers[ti]!;
          const bp = bpById.get(tower.blueprintId)!;
          const cacheKey = bp.blueprintHash || bp.spec.id;
          let compiled = compiledBlueprintCache.get(cacheKey);
          if (!compiled) {
            compiled = skyscraperEngine.compileBlueprintGeometry(bp.spec);
            // Always project distortion-free world-space box-projected architectural UVs (`3.2u` tile ~ 2-story 3.6m floor rhythm at 0.42 scale)
            // across all 4 textured PBR channels (`MeshComposer` emits raw per-primitive UVs that stretch on scaled walls!).
            skyscraperEngine.applySkyscraperUVs(compiled, 3.2);
            compiledBlueprintCache.set(cacheKey, compiled);
          }

          const halfW = Math.max(2.2, compiled.bounds.width * 0.5);
          const halfD = Math.max(2.2, compiled.bounds.depth * 0.5);
          const towerR = Math.hypot(halfW, halfD);
          const ownerIdx = seatIdxById.get(tower.ownerSeat) ?? (ti % Math.max(1, frame.agents.length));
          const anchorNode = graph.nodes[ownerIdx + 1] ?? graph.nodes[0] ?? { x: 0, z: 0, rotY: 0 };
          const inwardAngle = Math.atan2(-anchorNode.z, -anchorNode.x);
          const idSeed = (() => {
            let h = 2166136261;
            for (let ci = 0; ci < tower.id.length; ci++) {
              h ^= tower.id.charCodeAt(ci);
              h = Math.imul(h, 16777619);
            }
            return (h >>> 0) % 997;
          })();

          let chosenX = anchorNode.x;
          let chosenZ = anchorNode.z;
          let chosenYaw = anchorNode.rotY ?? 0;
          let foundSpot = false;

          // Pass 1: Tight urban district core rings biased INWARD toward city fabric (ZERO farmland floaters!)
          const radii = [5.5, 8.5, 11.5, 15, 18.5, 22, 26, 30];
          searchTowerSpot: for (let ri = 0; ri < radii.length; ri++) {
            const rad = radii[ri]!;
            for (let k = 0; k < 18; k++) {
              // Alternate angles outward from the inward-facing urban axis so towers stay tightly nested inside built districts!
              const stepIdx = k % 2 === 0 ? k / 2 : -((k + 1) / 2);
              const ang = inwardAngle + (stepIdx / 18) * Math.PI * 2 + (idSeed % 17) * 0.04;
              const cx = anchorNode.x + Math.cos(ang) * rad;
              const cz = anchorNode.z + Math.sin(ang) * rad;
              const cyaw = Math.round(((ang + Math.PI * 0.5) / (Math.PI * 0.5))) * (Math.PI * 0.5);
              if (!isValidTowerSpot(cx, cz, cyaw, halfW, halfD, towerR, urbanCoreMaxR, 0.60)) continue;
              chosenX = cx;
              chosenZ = cz;
              chosenYaw = cyaw;
              foundSpot = true;
              break searchTowerSpot;
            }
          }

          // Pass 2: Urban Voronoi city blocks (owner's district first, then closest inner blocks inside urbanBeltMaxR)
          if (!foundSpot && graph.cityBlocks.length > 0) {
            const sortedBlocks = graph.cityBlocks
              .filter((blk) => !blk.isCivicPlaza && Math.hypot(blk.x, blk.z) <= urbanBeltMaxR)
              .sort((a, b) => {
                const aOwner = a.districtIndex === ownerIdx + 1 ? 0 : 1;
                const bOwner = b.districtIndex === ownerIdx + 1 ? 0 : 1;
                if (aOwner !== bOwner) return aOwner - bOwner;
                const da = Math.hypot(a.x - anchorNode.x, a.z - anchorNode.z);
                const db = Math.hypot(b.x - anchorNode.x, b.z - anchorNode.z);
                return da - db;
              });
            searchUrbanBlocks: for (let bi = 0; bi < sortedBlocks.length; bi++) {
              const blk = sortedBlocks[bi]!;
              const offsets: readonly [number, number][] = [
                [0, 0],
                [-blk.width * 0.22, -blk.depth * 0.22],
                [blk.width * 0.22, -blk.depth * 0.22],
                [-blk.width * 0.22, blk.depth * 0.22],
                [blk.width * 0.22, blk.depth * 0.22],
              ];
              for (let oi = 0; oi < offsets.length; oi++) {
                const [ox, oz] = offsets[oi]!;
                const cx = blk.x + ox;
                const cz = blk.z + oz;
                if (!isValidTowerSpot(cx, cz, 0, halfW, halfD, towerR, urbanBeltMaxR, 0.40)) continue;
                chosenX = cx;
                chosenZ = cz;
                chosenYaw = 0;
                foundSpot = true;
                break searchUrbanBlocks;
              }
            }
          }

          // Pass 3: Tight inner-urban concentric ring fallback (strictly <= urbanBeltMaxR, never outer farmland!)
          if (!foundSpot) {
            const innerRings = [22, 28, 34, 40, 46, 52, Math.min(62, urbanBeltMaxR - 2)];
            searchInnerFallback: for (let ri = 0; ri < innerRings.length; ri++) {
              const rad = Math.min(urbanBeltMaxR, innerRings[ri]!);
              for (let k = 0; k < 24; k++) {
                const ang = (k / 24) * Math.PI * 2 + idSeed * 0.13 + ri * 0.27;
                const cx = Math.cos(ang) * rad;
                const cz = Math.sin(ang) * rad;
                if (!isValidTowerSpot(cx, cz, 0, halfW, halfD, towerR, urbanBeltMaxR, 0.25)) continue;
                chosenX = cx;
                chosenZ = cz;
                chosenYaw = 0;
                foundSpot = true;
                break searchInnerFallback;
              }
            }
          }
          if (!foundSpot) continue;

          const towerRoot = new Group();
          towerRoot.name = `Skyscraper_${tower.id}`;
          towerRoot.position.set(chosenX, 0.04, chosenZ);
          towerRoot.rotation.y = chosenYaw;

          // Ground every T4–T6 skyscraper on shared instanced 2-step Cyber-Sumer Citadel Plazas & Plinths + warm amber lantern bollards!
          const apronW = halfW * 2 + 5.2;
          const apronD = halfD * 2 + 5.2;
          const podiumW = halfW * 2 + 2.2;
          const podiumD = halfD * 2 + 2.2;
          const apronMat = isBasaltTheme ? citadelBasaltApronMat : mats.courtyardStoneMat;
          const podiumMat = isBasaltTheme ? citadelBasaltPodiumMat : citadelTravertinePodiumMat;
          if (ctApronIdx === 0) {
            citadelApronInst.material = apronMat;
            citadelPlinthInst.material = podiumMat;
            citadelCurbInst.material = podiumMat;
            citadelBollardInst.material = podiumMat;
          }
          setCourtyardInstance(citadelApronInst, ctApronIdx++, chosenX, 0.04, chosenZ, chosenYaw, 0, 0, 0, apronW, 1, apronD);
          setCourtyardInstance(citadelPlinthInst, ctPlinthIdx++, chosenX, 0.04, chosenZ, chosenYaw, 0, 0, 0, podiumW, 1, podiumD);

          // Low sculpted perimeter balustrade curb along the four courtyard edges (with entry gap on each face)
          const curbHalfX = apronW * 0.5 - 0.24;
          const curbHalfZ = apronD * 0.5 - 0.24;
          const curbSegX = Math.max(0.8, apronW * 0.28);
          const curbSegZ = Math.max(0.8, apronD * 0.28);
          const curbSpecs: readonly [number, number, number, number][] = [
            [-curbHalfX + curbSegX * 0.5, -curbHalfZ, curbSegX, 0.36],
            [curbHalfX - curbSegX * 0.5, -curbHalfZ, curbSegX, 0.36],
            [-curbHalfX + curbSegX * 0.5, curbHalfZ, curbSegX, 0.36],
            [curbHalfX - curbSegX * 0.5, curbHalfZ, curbSegX, 0.36],
            [-curbHalfX, -curbHalfZ + curbSegZ * 0.5, 0.36, curbSegZ],
            [-curbHalfX, curbHalfZ - curbSegZ * 0.5, 0.36, curbSegZ],
            [curbHalfX, -curbHalfZ + curbSegZ * 0.5, 0.36, curbSegZ],
            [curbHalfX, curbHalfZ - curbSegZ * 0.5, 0.36, curbSegZ],
          ];
          for (let ci = 0; ci < curbSpecs.length; ci++) {
            const [cx0, cz0, sx0, sz0] = curbSpecs[ci]!;
            setCourtyardInstance(citadelCurbInst, ctCurbIdx++, chosenX, 0.04, chosenZ, chosenYaw, cx0, 0.14, cz0, sx0, 1, sz0);
          }

          // 8 sculpted corner & entry stone lantern bollards framing the citadel courtyard
          const bX = apronW * 0.5 - 0.42;
          const bZ = apronD * 0.5 - 0.42;
          const bollardCoords: readonly [number, number][] = [
            [-bX, -bZ],
            [bX, -bZ],
            [-bX, bZ],
            [bX, bZ],
            [0, -bZ],
            [0, bZ],
            [-bX, 0],
            [bX, 0],
          ];
          for (let bi = 0; bi < bollardCoords.length; bi++) {
            const [bx, bz] = bollardCoords[bi]!;
            setCourtyardInstance(citadelBollardInst, ctBollardIdx++, chosenX, 0.04, chosenZ, chosenYaw, bx, 0, bz, 1, 1, 1);
            setCourtyardInstance(citadelLampInst, ctLampIdx++, chosenX, 0.04, chosenZ, chosenYaw, bx, 0, bz, 1, 1, 1);
          }
          citadelApronInst.count = Math.min(128, ctApronIdx);
          citadelApronInst.visible = citadelApronInst.count > 0;
          citadelPlinthInst.count = Math.min(128, ctPlinthIdx);
          citadelPlinthInst.visible = citadelPlinthInst.count > 0;
          citadelCurbInst.count = Math.min(1024, ctCurbIdx);
          citadelCurbInst.visible = citadelCurbInst.count > 0;
          citadelBollardInst.count = Math.min(1024, ctBollardIdx);
          citadelBollardInst.visible = citadelBollardInst.count > 0;
          citadelLampInst.count = Math.min(1024, ctLampIdx);
          citadelApronInst.instanceMatrix.needsUpdate = true;
          citadelPlinthInst.instanceMatrix.needsUpdate = true;
          citadelCurbInst.instanceMatrix.needsUpdate = true;
          citadelBollardInst.instanceMatrix.needsUpdate = true;
          citadelLampInst.instanceMatrix.needsUpdate = true;
          citadelLampInst.visible = activeView === "city" && citadelLampInst.count > 0;

          // Seat all 5 skyscraper PBR geometry channels flush atop the stepped stone citadel podium (`y = 0.68`)!
          const podiumTopY = 0.68;
          if (!compiled.solidGeometry.boundingSphere) compiled.solidGeometry.computeBoundingSphere();
          const solidMesh = new Mesh(compiled.solidGeometry, skyscraperSolidMat);
          solidMesh.position.y = podiumTopY;
          solidMesh.castShadow = true;
          solidMesh.receiveShadow = true;
          solidMesh.frustumCulled = true;
          towerRoot.add(solidMesh);

          let metallicMesh: Mesh | null = null;
          const metalPosAttr = compiled.metallicGeometry?.getAttribute("position");
          if (compiled.metallicGeometry && metalPosAttr && metalPosAttr.count > 0) {
            if (!compiled.metallicGeometry.boundingSphere) compiled.metallicGeometry.computeBoundingSphere();
            metallicMesh = new Mesh(compiled.metallicGeometry, skyscraperMetallicMat);
            metallicMesh.position.y = podiumTopY;
            metallicMesh.castShadow = true;
            metallicMesh.receiveShadow = true;
            metallicMesh.frustumCulled = true;
            towerRoot.add(metallicMesh);
          }

          let glazedMesh: Mesh | null = null;
          const glazedPosAttr = compiled.glazedGeometry?.getAttribute("position");
          if (compiled.glazedGeometry && glazedPosAttr && glazedPosAttr.count > 0) {
            if (!compiled.glazedGeometry.boundingSphere) compiled.glazedGeometry.computeBoundingSphere();
            glazedMesh = new Mesh(compiled.glazedGeometry, skyscraperGlazedMat);
            glazedMesh.position.y = podiumTopY;
            glazedMesh.castShadow = true;
            glazedMesh.receiveShadow = true;
            glazedMesh.frustumCulled = true;
            towerRoot.add(glazedMesh);
          }

          if (!compiled.emissiveGeometry.boundingSphere) compiled.emissiveGeometry.computeBoundingSphere();
          const emissiveMesh = new Mesh(compiled.emissiveGeometry, skyscraperEmissiveMat);
          emissiveMesh.position.y = podiumTopY;
          emissiveMesh.castShadow = false;
          emissiveMesh.receiveShadow = false;
          emissiveMesh.frustumCulled = true;
          emissiveMesh.visible = activeView === "city";
          towerRoot.add(emissiveMesh);

          let glassMesh: Mesh | null = null;
          const glassPosAttr = compiled.glassGeometry?.getAttribute("position");
          if (compiled.glassGeometry && glassPosAttr && glassPosAttr.count > 0) {
            if (!compiled.glassGeometry.boundingSphere) compiled.glassGeometry.computeBoundingSphere();
            glassMesh = new Mesh(compiled.glassGeometry, skyscraperGlassMat);
            glassMesh.position.y = podiumTopY;
            glassMesh.castShadow = false;
            glassMesh.receiveShadow = false;
            glassMesh.frustumCulled = true;
            glassMesh.renderOrder = 4;
            glassMesh.visible = activeView === "city" && currentLodTier !== "macro_regional";
            towerRoot.add(glassMesh);
          }

          const shouldRise = isConsecutiveAdvance && tower.builtDay === frame.day;
          if (shouldRise) {
            towerRoot.scale.set(0.76, 0.12, 0.76);
          }
          skyscraperGroup.add(towerRoot);

          const h = compiled.bounds.height + podiumTopY;
          const selectable: SelectedBuilding = {
            id: `skyscraper:${tower.id}`,
            kind: "skyscraper",
            seat: tower.ownerSeat,
            displayName: bp.spec.name,
            level: tower.tier,
            countRepresented: 1,
            totalRoleCount: activeTowers.length,
            tierLabel: `Tier ${tower.tier} Skyscraper`,
            working: 1,
            starved: 0,
            idle: 0,
            worldPos: [chosenX, 0.04, chosenZ],
            footprintRadius: Math.max(halfW, halfD) + 1.8,
            footprintHalfW: halfW + 0.65,
            footprintHalfD: halfD + 0.65,
            footprintYaw: chosenYaw,
            footprintShape: "rect",
            blueprint: bp,
            tower,
          };

          const plazaHalfW = halfW + 1.6;
          const plazaHalfD = halfD + 1.6;
          const placedOBB = {
            obb: { x: chosenX, z: chosenZ, yaw: chosenYaw, halfW: plazaHalfW, halfD: plazaHalfD },
            r: Math.hypot(plazaHalfW, plazaHalfD),
          };
          towerOBBs.push(placedOBB);
          placedBuildingOBBs.push(placedOBB);
          placedSkyscrapers.push({
            id: tower.id,
            blueprint: bp,
            tower,
            root: towerRoot,
            solidMesh,
            metallicMesh,
            glazedMesh,
            emissiveMesh,
            glassMesh,
            isBasaltTheme,
            x: chosenX,
            z: chosenZ,
            yaw: chosenYaw,
            height: h,
            halfW,
            halfD,
            riseStartSec: shouldRise ? lastAnimClockSec : undefined,
            selectable,
          });
        }
        if (placedSkyscrapers.length > 0) {
          let minX = Infinity;
          let maxX = -Infinity;
          let minZ = Infinity;
          let maxZ = -Infinity;
          let maxH = 0;
          for (let i = 0; i < placedSkyscrapers.length; i++) {
            const sk = placedSkyscrapers[i]!;
            const padR = Math.hypot(sk.halfW + 2.6, sk.halfD + 2.6);
            if (sk.x - padR < minX) minX = sk.x - padR;
            if (sk.x + padR > maxX) maxX = sk.x + padR;
            if (sk.z - padR < minZ) minZ = sk.z - padR;
            if (sk.z + padR > maxZ) maxZ = sk.z + padR;
            if (sk.height > maxH) maxH = sk.height;
          }
          const centerX = (minX + maxX) * 0.5;
          const centerZ = (minZ + maxZ) * 0.5;
          let spanRadius = 0;
          for (let i = 0; i < placedSkyscrapers.length; i++) {
            const sk = placedSkyscrapers[i]!;
            const padR = Math.hypot(sk.halfW + 2.6, sk.halfD + 2.6);
            const distFromMid = Math.hypot(sk.x - centerX, sk.z - centerZ) + padR;
            if (distFromMid > spanRadius) spanRadius = distFromMid;
          }
          skylineBounds = {
            towerCount: placedSkyscrapers.length,
            maxHeight: maxH,
            centerX,
            centerZ,
            spanRadius,
            minX,
            maxX,
            minZ,
            maxZ,
          };
        }
      }
      if (skylineBounds.towerCount === 0 && styledPlacements.length > 0) {
        let minX = castleNode.x - 10;
        let maxX = castleNode.x + 10;
        let minZ = castleCenterZ - 10;
        let maxZ = castleCenterZ + 10;
        let maxH = 26;
        for (let si = 0; si < styledPlacements.length; si++) {
          const sp = styledPlacements[si]!;
          const r = Math.hypot(sp.halfW, sp.halfD);
          if (sp.x - r < minX) minX = sp.x - r;
          if (sp.x + r > maxX) maxX = sp.x + r;
          if (sp.z - r < minZ) minZ = sp.z - r;
          if (sp.z + r > maxZ) maxZ = sp.z + r;
          if (sp.height > maxH) maxH = sp.height;
        }
        const centerX = (minX + maxX) * 0.5;
        const centerZ = (minZ + maxZ) * 0.5;
        const spanRadius = Math.hypot((maxX - minX) * 0.5, (maxZ - minZ) * 0.5);
        skylineBounds = {
          towerCount: styledPlacements.length,
          maxHeight: maxH,
          centerX,
          centerZ,
          spanRadius,
          minX,
          maxX,
          minZ,
          maxZ,
        };
      }
      const acceptedDecorOBBs: Array<{ obb: OBB2D; r: number }> = [];
      const DECOR_PLAZA_KEYS = [
        "decorFountainPlaza",
        "decorParkGarden",
        "decorGazebo",
        "decorStatuePlinth",
        "decorMarketStall",
      ] as const;
      for (let dk = 0; dk < DECOR_PLAZA_KEYS.length; dk++) {
        const dPool = origGetBatch(DECOR_PLAZA_KEYS[dk]!);
        if (!dPool || dPool.entries.length === 0) continue;
        const hx = Math.max(0.75, dPool.meshHalfX);
        const hz = Math.max(0.75, dPool.meshHalfZ);
        const kept: AssetEntry[] = [];
        for (let ei = 0; ei < dPool.entries.length; ei++) {
          const e = dPool.entries[ei]!;
          const hw = hx * e.sx;
          const hd = hz * e.sz;
          const cand: OBB2D = { x: e.x, z: e.z, yaw: e.ry, halfW: hw, halfD: hd };
          const candR = Math.hypot(hw, hd);
          if (isInsideRiverfrontPromenadeBand(e.x, e.z, RIVERFRONT_FOUNTAIN_CLEARANCE)) continue;
          if (overlapsAnyOBB(cand, candR, placedBuildingOBBs, 0.80)) continue;
          if (overlapsAnyOBB(cand, candR, acceptedDecorOBBs, 0.45)) continue;
          if (hitsAnyRoad(e.x, e.z, e.ry, hw, hd, 0.25)) continue;
          acceptedDecorOBBs.push({ obb: cand, r: candR });
          kept.push(e);
        }
        if (kept.length !== dPool.entries.length) {
          dPool.entries.length = 0;
          for (let ki = 0; ki < kept.length; ki++) dPool.entries.push(kept[ki]!);
        }
      }
      const acceptedRockOBBs: Array<{ obb: OBB2D; r: number }> = [];
      const ROCK_POOL_KEYS = ["rockOutcrop", "macroAqueductRock"] as const;
      for (let rk = 0; rk < ROCK_POOL_KEYS.length; rk++) {
        const rPool = origGetBatch(ROCK_POOL_KEYS[rk]!);
        if (!rPool || rPool.entries.length === 0) continue;
        const hx = Math.max(0.8, rPool.meshHalfX);
        const hz = Math.max(0.8, rPool.meshHalfZ);
        const kept: AssetEntry[] = [];
        for (let ei = 0; ei < rPool.entries.length; ei++) {
          const e = rPool.entries[ei]!;
          const hw = hx * e.sx;
          const hd = hz * e.sz;
          const cand: OBB2D = { x: e.x, z: e.z, yaw: e.ry, halfW: hw, halfD: hd };
          const candR = Math.hypot(hw, hd);
          if (hitsAnyRoad(e.x, e.z, e.ry, hw, hd, 0.45)) continue;
          if (overlapsAnyOBB(cand, candR, placedBuildingOBBs, 0.65)) continue;
          if (overlapsAnyOBB(cand, candR, acceptedDecorOBBs, 0.90)) continue;
          acceptedRockOBBs.push({ obb: cand, r: candR });
          kept.push(e);
        }
        if (kept.length !== rPool.entries.length) {
          rPool.entries.length = 0;
          for (let ki = 0; ki < kept.length; ki++) rPool.entries.push(kept[ki]!);
        }
      }
      const acceptedTreeOBBs: Array<{ obb: OBB2D; r: number }> = [];
      const CITY_TREE_KEYS = [
        "treeCypress",
        "treeBroadleaf",
        "treeStonePine",
        "macroAqueductCypress",
        "macroAqueductBroadleaf",
      ] as const;
      for (let tk = 0; tk < CITY_TREE_KEYS.length; tk++) {
        const tPool = origGetBatch(CITY_TREE_KEYS[tk]!);
        if (!tPool || tPool.entries.length === 0) continue;
        const hx = Math.max(0.65, tPool.meshHalfX);
        const hz = Math.max(0.65, tPool.meshHalfZ);
        const kept: AssetEntry[] = [];
        for (let ei = 0; ei < tPool.entries.length; ei++) {
          const e = tPool.entries[ei]!;
          const hw = Math.min(1.6, hx * e.sx);
          const hd = Math.min(1.6, hz * e.sz);
          const cand: OBB2D = { x: e.x, z: e.z, yaw: e.ry, halfW: hw, halfD: hd };
          const candR = Math.hypot(hw, hd);
          if (isInsideRiverfrontPromenadeBand(e.x, e.z, 2.5)) continue;
          if (overlapsAnyOBB(cand, candR, placedBuildingOBBs, 0.80)) continue;
          // Generous clearance (>= footprintRadius + 1.35u) around every park, fountain & monument
          // so NO tree trunk or canopy ever pierces a fountain rim or park bench.
          if (overlapsAnyOBB(cand, candR, acceptedDecorOBBs, 1.35)) continue;
          let hitsDecorHalo = false;
          for (let di = 0; di < acceptedDecorOBBs.length; di++) {
            const d = acceptedDecorOBBs[di]!;
            const minD = d.r + 1.35;
            if ((e.x - d.obb.x) ** 2 + (e.z - d.obb.z) ** 2 < minD * minD) {
              hitsDecorHalo = true;
              break;
            }
          }
          if (hitsDecorHalo) continue;
          // Strict rock-to-tree exclusion (>= rockRadius + 0.85u) so ZERO trees ever sprout out of rocks!
          if (overlapsAnyOBB(cand, candR, acceptedRockOBBs, 0.85)) continue;
          let hitsRockHalo = false;
          for (let ri = 0; ri < acceptedRockOBBs.length; ri++) {
            const rk = acceptedRockOBBs[ri]!;
            const minR = rk.r + 0.85;
            if ((e.x - rk.obb.x) ** 2 + (e.z - rk.obb.z) ** 2 < minR * minR) {
              hitsRockHalo = true;
              break;
            }
          }
          if (hitsRockHalo) continue;
          if (hitsAnyRoad(e.x, e.z, e.ry, hw, hd, 0.25)) continue;
          acceptedTreeOBBs.push({ obb: cand, r: candR });
          kept.push(e);
        }
        if (kept.length !== tPool.entries.length) {
          tPool.entries.length = 0;
          for (let ki = 0; ki < kept.length; ki++) tPool.entries.push(kept[ki]!);
        }
      }

      // Sol R3 P1-3 + #619: Collect deterministic, strictly road/riverbank/Castle/OBB-building/decor/tree-clear interior urban parcels
      // across ALL active agent districts (strict >= 10.5u river setback so real ERiDU expansion buildings NEVER line narrow riverbank strips!).
      act2AnnexSpots.length = 0;
      // Only the terminal layout can host the second act. Clear stale
      // annexes on a rewind, but defer the parcel search until then.
      if (frame.day>=frame.totalDays || machineEraVisual.active) {
      const maxAnnexCityR = Math.max(120, graph.cityExtentRadius + 18);
      const isClearForAnnex = (cx: number, cz: number, yaw: number): boolean => {
        if (cx * cx + cz * cz > maxAnnexCityR * maxAnnexCityR) return false;
        if (isInRiver(cx, cz, 10.5)) return false;
        const cf = graph.castleForum;
        if (
          cx >= cf.minX - 2.8 &&
          cx <= cf.maxX + 2.8 &&
          cz >= cf.minZ - 2.8 &&
          cz <= cf.maxZ + 2.8
        ) {
          return false;
        }
        const annexHalfW = 1.62;
        const annexHalfD = 1.42;
        const annexR = Math.hypot(annexHalfW, annexHalfD);
        if (hitsAnyRoad(cx, cz, yaw, annexHalfW, annexHalfD, ROAD_CLEAR_PAD + 0.25)) return false;
        const candOBB: OBB2D = { x: cx, z: cz, yaw, halfW: annexHalfW, halfD: annexHalfD };
        if (overlapsAnyOBB(candOBB, annexR, placedBuildingOBBs, 0.40)) return false;
        if (overlapsAnyOBB(candOBB, annexR, acceptedDecorOBBs, 0.30)) return false;
        if (overlapsAnyOBB(candOBB, annexR, acceptedTreeOBBs, 0.20)) return false;
        for (let ai = 0; ai < act2AnnexSpots.length; ai++) {
          const prev = act2AnnexSpots[ai]!;
          const dx = cx - prev.x;
          const dz = cz - prev.z;
          if (dx * dx + dz * dz < 3.8 * 3.8) return false;
        }
        return true;
      };
      // Bucket candidates per active seat so real ERiDU Act II expansion spreads evenly across interior urban districts!
      const perSeatCandidates = new Map<number, Act2AnnexSpot[]>();
      const pushCandidate = (seatIdx: number, cx: number, cz: number, yaw: number, seed: number) => {
        if (!isClearForAnnex(cx, cz, yaw)) return;
        const sx = 0.88 + hash01(seed * 17 + 3) * 0.16;
        const sy = 0.90 + hash01(seed * 31 + 7) * 0.20;
        const sz = 0.88 + hash01(seed * 47 + 11) * 0.16;
        const vr = hash01(seed * 73 + 19);
        const variant: 0 | 1 | 2 | 3 = vr < 0.40 ? 0 : vr < 0.62 ? 1 : vr < 0.81 ? 2 : 3;
        const roofHex = ACT2_ROOF_PALETTE[Math.floor(hash01(seed * 89 + 5) * ACT2_ROOF_PALETTE.length) % ACT2_ROOF_PALETTE.length]!;
        const spot: Act2AnnexSpot = { x: cx, z: cz, yaw, sx, sy, sz, seatIndex: seatIdx, variant, roofHex };
        let list = perSeatCandidates.get(seatIdx);
        if (!list) {
          list = [];
          perSeatCandidates.set(seatIdx, list);
        }
        list.push(spot);
        act2AnnexSpots.push(spot);
      };
      // Pass 1: Primary open interior courtyard parcels inside Voronoi city blocks
      for (let bi = 0; bi < graph.cityBlocks.length && act2AnnexSpots.length < MAX_ACT2_ANNEXES * 2; bi++) {
        const blk = graph.cityBlocks[bi]!;
        if (blk.isCivicPlaza || blk.districtIndex < 1 || blk.width < 5.0 || blk.depth < 5.0) continue;
        const seatIdx = blk.districtIndex - 1;
        if (seatIdx < 0 || seatIdx >= frame.agents.length) continue;
        const cols = Math.max(2, Math.min(6, Math.floor(blk.width / 3.6)));
        const rows = Math.max(2, Math.min(6, Math.floor(blk.depth / 3.6)));
        for (let ci = 0; ci < cols; ci++) {
          for (let ri = 0; ri < rows; ri++) {
            const u = ((ci + 0.5) / cols - 0.5) * Math.max(2, blk.width - 2.6);
            const v = ((ri + 0.5) / rows - 0.5) * Math.max(2, blk.depth - 2.6);
            const cx = blk.x + u;
            const cz = blk.z + v;
            const annexYaw = ((bi + ci + ri) % 4) * (Math.PI * 0.5);
            pushCandidate(seatIdx, cx, cz, annexYaw, bi * 37 + ci * 13 + ri * 7);
          }
        }
      }
      // Pass 2: Interior district courtyard rings (`10..44u`, strictly clear of riverbanks)
      if (act2AnnexSpots.length < MAX_ACT2_ANNEXES) {
        const radii = [10, 15, 20, 26, 32, 38, 44];
        for (let ri = 0; ri < radii.length && act2AnnexSpots.length < MAX_ACT2_ANNEXES; ri++) {
          const rad = radii[ri]!;
          for (let ai = 0; ai < frame.agents.length && act2AnnexSpots.length < MAX_ACT2_ANNEXES; ai++) {
            const node = graph.nodes[ai + 1];
            if (!node) continue;
            for (let k = 0; k < 16 && act2AnnexSpots.length < MAX_ACT2_ANNEXES; k++) {
              const ang = (k / 16) * Math.PI * 2 + ai * 0.61 + ri * 0.37;
              const cx = node.x + Math.cos(ang) * rad;
              const cz = node.z + Math.sin(ang) * rad;
              pushCandidate(ai, cx, cz, Math.round((ang + Math.PI * 0.5) / (Math.PI * 0.5)) * (Math.PI * 0.5), ai * 101 + ri * 29 + k * 11);
            }
          }
        }
      }
      // Interleave candidates round-robin across seats (ordered by agent wealth/output!) so growth spreads visibly across the entire city!
      const orderedSeats = Array.from(perSeatCandidates.keys()).sort((a, b) => {
        const wa = frame.agents[a]?.wealth ?? 0;
        const wb = frame.agents[b]?.wealth ?? 0;
        return wb - wa || a - b;
      });
      act2AnnexSpots.length = 0;
      let layer = 0;
      while (act2AnnexSpots.length < MAX_ACT2_ANNEXES) {
        let addedAny = false;
        for (let si = 0; si < orderedSeats.length && act2AnnexSpots.length < MAX_ACT2_ANNEXES; si++) {
          const list = perSeatCandidates.get(orderedSeats[si]!);
          if (list && layer < list.length) {
            act2AnnexSpots.push(list[layer]!);
            addedAny = true;
          }
        }
        if (!addedAny) break;
        layer++;
      }
      }
      syncAct2Annexes();

      // Register only committed, road-fitted lots. Crops are fields, not
      // additional buildings. Their edges remain available for the farm path.
      clearCourts();
      const roadEdges=frontages({
        roadNodes:graph.roadNodes,castleForum:graph.castleForum,
        roadSegments:selectEraActiveRoadSegments(graph,frame).segments,
      },frame.isSynthetic ? 3 : settlementStage(frame.totalBuildings));
      const occupied:OBB2D[]=[];
      const addresses:{e:AssetEntry;role:BuildingRole;pool:LotBatch;lot:OBB2D}[]=[];
      for (const pool of pools.values()) {
        // Keep paths out of planted rows, leaving the grassy field verge
        // available to the carts and the track to the farmhouse.
        if(pool.key==="ruralOrchardPlot" || pool.key==="ruralWheatPatch") {
          for(const e of pool.entries)occupied.push({
            x:e.x,z:e.z,yaw:e.ry,halfW:2.24*e.sx,halfD:2.24*e.sz,
          });
          continue;
        }
        const building=isRoadCheckedBuildingPool(pool) || pool.key.startsWith("ruralEdge");
        if (!building) continue;
        for (const e of pool.entries) {
          const role=e.role ?? e.selectable?.role;
          const lot={x:e.x,z:e.z,yaw:e.ry,halfW:pool.meshHalfX*e.sx,halfD:pool.meshHalfZ*e.sz};
          if (!role || pool.key.startsWith("construction") || pool.key==="apexZiggurat") {
            occupied.push(lot);
            continue;
          }
          addresses.push({e,role,pool,lot});
        }
      }
      const envelopes=sharedFrontages(addresses.map(a=>a.lot));
      for (const [i,{e,pool,role}] of addresses.entries()) {
        const plot=planPlot(e,pool.meshHalfX,pool.meshHalfZ,role,pool.key,envelopes[i]!);
        e.plot=plot;
        occupied.push(plot.lot);
        courtCell(plot.lot.x,plot.lot.z).plots.push(plot);
      }
      for(const list of [acceptedDecorOBBs,acceptedRockOBBs]) {
        for (const item of list) occupied.push(item.obb);
      }
      // The paving can pass below the canopy. Clear the trunk and roots.
      for(const {obb} of acceptedTreeOBBs)occupied.push({...obb,halfW:.39,halfD:.39});
      for(const edge of terraces) {
        if(overlapsAnyOBB(edge,3.4,acceptedDecorOBBs,.4))continue;
        courtCell(edge.x,edge.z).edges.push(edge);
        occupied.push(edge);
      }
      const adjacent=neighborhood(occupied,o=>({x:o.x,z:o.z,r:Math.hypot(o.halfW,o.halfD)}));
      const blocked=(strip:OBB2D,own:OBB2D)=>{
        const radius=Math.hypot(strip.halfW,strip.halfD);
        const c=Math.cos(strip.yaw),s=Math.sin(strip.yaw);
        const samples=Math.ceil(strip.halfW*1.35);
        for(let i=0;i<=samples;i++) {
          const t=strip.halfW*(2*i/samples-1);
          if(isInRiver(strip.x+t*c,strip.z-t*s,.45))return true;
        }
        return adjacent(strip.x,strip.z,radius).some(other=>other!==own && obbsOverlap(strip,other));
      };
      const sparse=frame.totalBuildings<1200;
      approach=plot=>connectPlot(plot,roadEdges,blocked,adjacent,sparse);
    }

    // REAL INDEPENDENT POST-REBUILD AUDIT: scan EVERY rendered lot across ALL pools against `prevPlacedLotKeys`, `prevLotPositions` & `prevCoordToSlot` BEFORE overwriting them!
    const renderedLotAudit: RisingLotAuditEntry[] = [];
    const nextLotPositions = new Map<string, { x: number; z: number }>();
    const nextLotParcelCoords = new Map<string, { x: number; z: number }>();
    const nextCoordToSlot = new Map<string, string>();
    for(const key of ["treeCypress","treeBroadleaf","treeStonePine","macroAqueductCypress","macroAqueductBroadleaf"]){
      for(const tree of origGetBatch(key)?.entries??[])tree.y=ground(tree.x,tree.z)-.04;
    }
    for (const pool of pools.values()) {
      for (let ei = 0; ei < pool.entries.length; ei++) {
        const e = pool.entries[ei]!;
        if (!e.lotCoordKey && e.riseStartSec === undefined) continue;
        const coordKey = e.lotCoordKey ?? `c:${Math.round(e.x * 2)}|${Math.round(e.z * 2)}`;
        if (e.lotSlotKey) {
          nextLotPositions.set(e.lotSlotKey, { x: e.x, z: e.z });
          nextLotParcelCoords.set(e.lotSlotKey, { x: e.lotParcelX ?? e.x, z: e.lotParcelZ ?? e.z });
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
    prevLotParcelCoords = nextLotParcelCoords;
    prevCoordToSlot = nextCoordToSlot;
    lastBuiltSourceId = frame.sourceId;
    lastBuiltDay = frame.day;
    if (plate.kind === "coastal") {
      // Only committed, seat-owned lots contribute. Never let a prefetched frame advance the shore.
      builtFootprint = 0;
      for (const pool of live.pools.values()) for (const entry of pool.entries) {
        if (entry.seatIndex < 0 || !entry.selectable || entry.selectable.kind !== "role") continue;
        const node = graph.nodes[entry.seatIndex + 1];
        if (!node) continue;
        const radius = Math.hypot(entry.x-node.x, entry.z-node.z) + entry.selectable.footprintRadius;
        builtFootprint = Math.max(builtFootprint, Math.hypot(node.x,node.z) + radius);
      }
    }
    syncCoast(graph, frame);
    renderedBuildingStructures = Math.max(1, placedBuildingMeshCount + placedQuarterBlocks.length);

    applyView(view, policyMetric);
    applyLodVisibility(currentAltitude);
    reResolveSelectedBuilding();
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

  function updateSailingRiverBarges(elapsedSec: number) {
    const show = !externalHarborShips && activeView === "city" && currentAltitude < 240;
    if (!act2BargeBodyMesh) {
      bargeWakeMesh.visible = false;
      return;
    }
    if (!show) {
      act2BargeBodyMesh.visible = false;
      bargeWakeMesh.visible = false;
      return;
    }

    const { multT, isStalled, isDecelerating, isLate } = act2MultParams();
    const isAct2 = machineEraVisual.active;
    const traderBoost = cachedFrame ? Math.min(2, Math.floor((cachedFrame.castle.openTraders + 1) / 2)) : 0;
    const bargeCount = Math.min(
      MAX_SAILING_BARGES,
      isAct2
        ? (isStalled ? 1 : isDecelerating ? 3 : isLate ? 7 : 5)
        : Math.max(3, Math.min(5, 3 + traderBoost)),
    );
    const bargeSpeed = isAct2
      ? (isStalled ? 1.0 : isDecelerating ? 2.6 : isLate ? 5.6 + 2.6 * multT : 3.6 + 2.0 * multT)
      : 2.35;
    const scale = 1.06;
    const span = plate.kind === "coastal" ? plate.seafrontZ - plate.canalRange[0] - 14 : 210;
    const waterY = -0.58;
    // Exact keel grounding: local keel is at y0 = -0.28 -> boatOriginY = waterY + waveY - draft(0.16) + 0.28 * scale
    const baseHullY = waterY - 0.16 + 0.28 * scale;

    for (let i = 0; i < bargeCount; i++) {
      const dir = i % 2 === 0 ? 1 : -1;
      const raw = ((i * 33.7 + elapsedSec * bargeSpeed * dir) % span + span) % span;
      const bz = plate.kind === "coastal" ? plate.canalRange[0] + 7 + raw : raw - span * 0.5;
      const hw = riverHalfWidth(bz);
      const laneOff = dir * Math.min(4.2, hw * 0.34);
      const bx = riverCenterX(bz) + laneOff;
      const tangentX = (riverCenterX(bz + 3) - riverCenterX(bz - 3)) / 6;
      const bYaw = Math.atan2(tangentX, 1) + (dir > 0 ? 0 : Math.PI);
      const cosY = Math.cos(bYaw);
      const sinY = Math.sin(bYaw);

      const wave = sampleRiverWave(bx, bz, elapsedSec, plate.kind === "coastal" ? 1 : .9, plate.kind === "coastal" ? plate : undefined);
      const fwdSlope = wave.dx * sinY + wave.dz * cosY;
      const sideSlope = wave.dx * cosY - wave.dz * sinY;

      _pos.set(bx, baseHullY + wave.y, bz);
      _quat.setFromAxisAngle(_up, bYaw);
      _quat2.setFromAxisAngle(_xAxis, Math.max(-0.085, Math.min(0.085, -fwdSlope * 0.72)));
      _quat.multiply(_quat2);
      _quat2.setFromAxisAngle(_zAxis, Math.max(-0.095, Math.min(0.095, sideSlope * 0.78)));
      _quat.multiply(_quat2);
      _scale.set(scale, scale, scale);
      _mat4.compose(_pos, _quat, _scale);
      act2BargeBodyMesh.setMatrixAt(i, _mat4);

      // Trailing foamy V-shaped stern wake seated softly right on the live 3D wave surface aft of the transom!
      const wakeBack = 4.65;
      const wx = bx - sinY * wakeBack;
      const wz = bz - cosY * wakeBack;
      const wakeWave = sampleRiverWave(wx, wz, elapsedSec, plate.kind === "coastal" ? 1 : .85, plate.kind === "coastal" ? plate : undefined);
      const wakePulse = 0.92 + 0.08 * Math.sin(elapsedSec * 2.8 + i * 1.9);
      _pos.set(wx, waterY + wakeWave.y + 0.045, wz);
      _quat.setFromAxisAngle(_up, bYaw);
      _scale.set(scale * wakePulse, 1, scale * (0.95 + Math.min(0.45, bargeSpeed * 0.06)));
      _mat4.compose(_pos, _quat, _scale);
      bargeWakeMesh.setMatrixAt(i, _mat4);
    }
    act2BargeBodyMesh.count = bargeCount;
    act2BargeBodyMesh.instanceMatrix.needsUpdate = true;
    act2BargeBodyMesh.visible = bargeCount > 0;

    bargeWakeMesh.count = bargeCount;
    bargeWakeMesh.instanceMatrix.needsUpdate = true;
    bargeWakeMesh.visible = bargeCount > 0;
  }

  function syncAct2Annexes() {
    activeAct2StackAnchors.length = 0;
    const { p, mult, isStalled } = act2MultParams();
    // Sol R3 P0-1: Pure deterministic causal high-water mark from `peakScoreMultiplier` (ZERO session state / ZERO future leak on rewind!)
    const causalPeak = Number.isFinite(machineEraVisual.peakScoreMultiplier)
      ? (machineEraVisual.peakScoreMultiplier as number)
      : Number.isFinite(machineEraVisual.scoreMultiplier)
        ? (machineEraVisual.scoreMultiplier as number)
        : 1 + p * 36;
    const effectiveMult = machineEraVisual.active ? Math.max(1, causalPeak, mult) : 1;
    if (
      !machineEraVisual.active ||
      activeView !== "city" ||
      effectiveMult <= 1.05 ||
      act2AnnexSpots.length === 0
    ) {
      for (let bi = 0; bi < act2AssetBuckets.length; bi++) {
        const b = act2AssetBuckets[bi]!;
        b.bodyMesh.count = 0;
        b.bodyMesh.visible = false;
        if (b.roofMesh) {
          b.roofMesh.count = 0;
          b.roofMesh.visible = false;
        }
      }
      lastAct2ActiveCount = 0;
      lastAct2MeanStackScaleY = 0;
      return;
    }

    // Sol R3 P1-3: Non-saturating progression across D100 -> D200 (~47% of slots) -> D300 (~76%) -> D400 (100% of slots; >= 2x denser at D400 vs D200!)
    const logNorm = Math.max(0, Math.min(1, Math.log2(Math.max(1, effectiveMult)) / Math.log2(38)));
    const stageRatio = Math.pow(logNorm, 2.0);
    const targetFloat = Math.min(act2AnnexSpots.length, stageRatio * act2AnnexSpots.length);
    const activeCount = Math.min(MAX_ACT2_ANNEXES, Math.ceil(targetFloat));
    const statureBoost = 0.92 + 0.30 * stageRatio;
    const bucketCounts = [0, 0, 0, 0];
    let statureScaleYSum = 0;

    for (let i = 0; i < activeCount; i++) {
      const spot = act2AnnexSpots[i]!;
      const bucket = act2AssetBuckets[spot.variant]!;
      const slot = bucketCounts[spot.variant]!;
      if (slot >= MAX_ACT2_ANNEXES) continue;
      bucketCounts[spot.variant] = slot + 1;

      const rawFrac = Math.max(0, Math.min(1, targetFloat - i));
      const ease = 1 - (1 - rawFrac) * (1 - rawFrac) * (1 - rawFrac);
      const xzScale = (0.78 + 0.22 * ease) * bucket.normScale;
      const yScale = (0.30 + 0.70 * ease) * bucket.normScale * statureBoost;
      const sx = spot.sx * xzScale;
      const sy = spot.sy * yScale;
      const sz = spot.sz * xzScale;
      statureScaleYSum += sy;

      _pos.set(spot.x, 0.02, spot.z);
      _quat.setFromAxisAngle(_up, spot.yaw);
      _scale.set(sx, sy, sz);
      _mat4.compose(_pos, _quat, _scale);
      bucket.bodyMesh.setMatrixAt(slot, _mat4);
      if (bucket.roofMesh) {
        bucket.roofMesh.setMatrixAt(slot, _mat4);
        _act2RoofColor.setHex(spot.roofHex);
        bucket.roofMesh.setColorAt(slot, _act2RoofColor);
      }

      // Feed gentle lazy smoke cleanly from the REAL sculpted `kilnL3` chimney tops!
      if (bucket.emitsSmoke && !isStalled && ease >= 0.45) {
        activeAct2StackAnchors.push({
          x: spot.x,
          y: (bucket.topY + 0.15) * sy,
          z: spot.z,
        });
      }
    }

    lastAct2ActiveCount = activeCount;
    lastAct2MeanStackScaleY = activeCount > 0 ? statureScaleYSum / activeCount : 0;
    const showMesh = currentLodTier !== "macro_regional" && activeCount > 0;
    for (let bi = 0; bi < act2AssetBuckets.length; bi++) {
      const b = act2AssetBuckets[bi]!;
      const cnt = bucketCounts[bi]!;
      b.bodyMesh.count = cnt;
      b.bodyMesh.instanceMatrix.needsUpdate = true;
      b.bodyMesh.visible = showMesh && cnt > 0;
      if (b.roofMesh) {
        b.roofMesh.count = cnt;
        b.roofMesh.instanceMatrix.needsUpdate = true;
        if (b.roofMesh.instanceColor) b.roofMesh.instanceColor.needsUpdate = true;
        b.roofMesh.visible = showMesh && cnt > 0;
      }
    }
  }

  function syncAct2SpectacleVisibility() {
    const showBarges = !externalHarborShips && activeView === "city" && currentAltitude < 240;
    if (act2BargeBodyMesh) act2BargeBodyMesh.visible = showBarges && act2BargeBodyMesh.count > 0;
    bargeWakeMesh.visible = showBarges && bargeWakeMesh.count > 0;
    syncAct2Annexes();
  }

  function updateAct2Spectacle(elapsedSec: number) {
    const show = machineEraVisual.active && activeView === "city";
    if (!show) return;

    updateSailingRiverBarges(elapsedSec);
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
      machineGlowMat.color.setHex(isCold ? 0xc46b32 : isLate ? 0xf5c868 : 0xe89258);
      machineGlowMat.opacity = isCold ? 0.28 + 0.16 * multT : isLate ? Math.min(0.84, 0.42 + 0.40 * multT) : 0.28 + 0.30 * multT;
      twilightPoolMat.color.setHex(isCold ? 0xc46b32 : isLate ? 0xffd478 : 0xeeb85e);
      twilightPoolMat.opacity = isCold ? 0.24 + 0.14 * multT : isLate ? Math.min(0.76, 0.38 + 0.36 * multT) : 0.26 + 0.28 * multT;
    } else {
      machineGlowMat.opacity = 0;
      twilightPoolMat.opacity = 0;
    }
    updateAct2Spectacle(lastAnimClockSec);
  }

  let selectedBuildingSnapshot: SelectedBuilding | null = null;
  let resolvedSelectedBuilding: SelectedBuilding | null = null;
  let highlightsHidden = false;
  let riseShadowPending = false;

  function reResolveSelectedBuilding() {
    const prev = selectedBuildingSnapshot;
    if (!prev) {
      resolvedSelectedBuilding = null;
      selectedBuildingGroup.visible = false;
      return;
    }
    let matched: SelectedBuilding | null = null;
    // 1. Exact ID match across skyscrapers & clickable pools
    for (let i = 0; i < placedSkyscrapers.length; i++) {
      if (placedSkyscrapers[i]!.selectable.id === prev.id) {
        matched = placedSkyscrapers[i]!.selectable;
        break;
      }
    }
    if (!matched) {
      for (const pool of clickablePools) {
        for (let i = 0; i < pool.entries.length; i++) {
          const sel = pool.entries[i]!.selectable;
          if (sel && sel.id === prev.id) {
            matched = sel;
            break;
          }
        }
        if (matched) break;
      }
    }
    // 2. Fallback for Castle / Harbor kind or closest matching seat + role within 6u
    if (!matched && (prev.kind === "castle" || prev.kind === "harbor")) {
      for (const pool of clickablePools) {
        for (let i = 0; i < pool.entries.length; i++) {
          const sel = pool.entries[i]!.selectable;
          if (sel && sel.kind === prev.kind) {
            matched = sel;
            break;
          }
        }
        if (matched) break;
      }
    }
    if (!matched && prev.seat && prev.role) {
      let bestDSq = 36.0; // <= 6.0u
      for (const pool of clickablePools) {
        for (let i = 0; i < pool.entries.length; i++) {
          const sel = pool.entries[i]!.selectable;
          if (!sel || sel.seat !== prev.seat || sel.role !== prev.role) continue;
          const dx = sel.worldPos[0] - prev.worldPos[0];
          const dz = sel.worldPos[2] - prev.worldPos[2];
          const dSq = dx * dx + dz * dz;
          if (dSq < bestDSq) {
            bestDSq = dSq;
            matched = sel;
          }
        }
      }
    }
    resolvedSelectedBuilding = matched;
    selectedBuildingId = matched?.id ?? null;
    if (matched) {
      selectedBuildingSnapshot = matched;
      if (highlightsHidden) {
        selectedBuildingGroup.visible = false;
      } else {
        selectedHighlight.apply(matched, 0.14, 0.88);
      }
    } else {
      selectedBuildingGroup.visible = false;
    }
  }

  function setSelectedBuilding(building: SelectedBuilding | null) {
    selectedBuildingSnapshot = building;
    resolvedSelectedBuilding = building;
    selectedBuildingId = building?.id ?? null;
    if (!building || highlightsHidden) {
      selectedBuildingGroup.visible = false;
      return;
    }
    if (hoveredBuildingId === building.id) {
      hoverBuildingGroup.visible = false;
    }
    selectedHighlight.apply(building, 0.14, 0.88);
  }

  function setHoveredBuilding(building: SelectedBuilding | null) {
    hoveredBuildingId = building?.id ?? null;
    if (!building || building.id === selectedBuildingId || activeView !== "city" || highlightsHidden) {
      hoverBuildingGroup.visible = false;
      return;
    }
    hoverHighlight.apply(building, 0.16, 0.72);
  }

  function setHighlightsHidden(hidden: boolean) {
    const next = Boolean(hidden);
    if (highlightsHidden === next) return;
    highlightsHidden = next;
    if (next) {
      selectedBuildingGroup.visible = false;
      hoverBuildingGroup.visible = false;
    } else if (resolvedSelectedBuilding ?? selectedBuildingSnapshot) {
      selectedHighlight.apply((resolvedSelectedBuilding ?? selectedBuildingSnapshot)!, 0.14, 0.88);
    }
  }

  function consumeShadowRefresh(): boolean {
    if (!riseShadowPending) return false;
    riseShadowPending = false;
    return true;
  }

  function triggerStyleMorphFeedback() {
    morphAnimStartSec = wallClockNowSec();
    morphShockwaveMesh.position.set(morphOriginX, 0.34, morphOriginZ);
    morphShockwaveMesh.scale.set(6, 1, 6);
    morphShockwaveMat.opacity = 0.56;
    morphShockwaveMesh.visible = activeView === "city";
  }

  function setArchitecturalStyle(style: ArchitecturalStyleId) {
    const changed = activeArchitecturalStyle !== style || !architecturalStyleExplicit;
    activeArchitecturalStyle = style;
    architecturalStyleExplicit = true;
    if (!changed) return;
    triggerStyleMorphFeedback();
    if (cachedGraph && cachedFrame) {
      rebuild(cachedGraph, cachedFrame, activeView, cachedMetric);
    }
  }

  function setCrossStyleStack(stack: CrossStyleStack | null) {
    const prev = activeCrossStyleStack;
    const same =
      (prev === null && stack === null) ||
      (prev !== null &&
        stack !== null &&
        prev.base === stack.base &&
        prev.body === stack.body &&
        prev.crown === stack.crown);
    if (same) return;
    activeCrossStyleStack = stack ? { base: stack.base, body: stack.body, crown: stack.crown } : null;
    triggerStyleMorphFeedback();
    if (cachedGraph && cachedFrame) {
      rebuild(cachedGraph, cachedFrame, activeView, cachedMetric);
    }
  }

  function setLevelPreviewOverride(level: number | null) {
    const next =
      typeof level === "number" && Number.isFinite(level)
        ? Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(level)))
        : null;
    if (next === levelPreviewOverride) return;
    levelPreviewOverride = next;
    if (next !== null && next >= 4 && !classicHighTiers) {
      ensureClassicHighTiersLoaded();
    }
    triggerStyleMorphFeedback();
    if (cachedGraph && cachedFrame) {
      rebuild(cachedGraph, cachedFrame, activeView, cachedMetric);
    }
  }

  function pickBuilding(ray: Ray): SelectedBuilding | null {
    _pickRaycaster.ray.copy(ray);
    let bestDist = Infinity;
    let bestHit: SelectedBuilding | null = null;

    // 1. Check OpenEridu procedural skyscrapers first (solid + metallic + glazed crowns all clickable!)
    if (placedSkyscrapers.length > 0 && skyscraperGroup.visible) {
      for (let i = 0; i < placedSkyscrapers.length; i++) {
        const sk = placedSkyscrapers[i]!;
        const pickTargets: Mesh[] = [sk.solidMesh];
        if (sk.metallicMesh) pickTargets.push(sk.metallicMesh);
        if (sk.glazedMesh) pickTargets.push(sk.glazedMesh);
        for (let pi = 0; pi < pickTargets.length; pi++) {
          const m = pickTargets[pi]!;
          m.updateMatrixWorld();
          const hits = _pickRaycaster.intersectObject(m, false);
          if (hits.length > 0 && hits[0]!.distance < bestDist) {
            bestDist = hits[0]!.distance;
            bestHit = sk.selectable;
          }
        }
      }
    }

    // 2. Check Sumer-Steampunk Styled Buildings & Styled Castle (`styledPickBuckets`)!
    if (styledPickBuckets.length > 0 && styledCityGroup.visible) {
      for (let i = 0; i < styledPickBuckets.length; i++) {
        const bucket = styledPickBuckets[i]!;
        bucket.mesh.updateMatrixWorld();
        const hits = _pickRaycaster.intersectObject(bucket.mesh, false);
        if (hits.length === 0) continue;
        const first = hits[0]!;
        if (first.distance >= bestDist) continue;
        const sel = bucket.isInstanced
          ? (first.instanceId !== undefined ? bucket.selectables[first.instanceId] ?? null : null)
          : (bucket.selectables[0] ?? null);
        if (sel) {
          bestDist = first.distance;
          bestHit = sel;
        }
      }
    }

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
    for (let i = 0; i < placedSkyscrapers.length; i++) {
      out.push(placedSkyscrapers[i]!.selectable);
    }
    for (let i = 0; i < styledPickBuckets.length; i++) {
      const sels = styledPickBuckets[i]!.selectables;
      for (let j = 0; j < sels.length; j++) out.push(sels[j]!);
    }
    for (const pool of clickablePools) {
      const keepAgentMeta = pool.key === "agentMeeple" && showAgentPawns && !machineEraVisual.active;
      if ((!pool.isVisible && !keepAgentMeta) || pool.entries.length === 0) continue;
      for (const e of pool.entries) {
        if (e.selectable) out.push(e.selectable);
      }
    }
    return out;
  }

  function getSampleClickableBuilding(): SelectedBuilding | null {
    if (placedSkyscrapers.length > 0) {
      let tallest = placedSkyscrapers[0]!;
      for (let i = 1; i < placedSkyscrapers.length; i++) {
        if (placedSkyscrapers[i]!.height > tallest.height) tallest = placedSkyscrapers[i]!;
      }
      return tallest.selectable;
    }
    if (styledPickBuckets.length > 0) {
      let best: SelectedBuilding | null = null;
      let bestH = -1;
      for (let i = 0; i < styledPickBuckets.length; i++) {
        const b = styledPickBuckets[i]!;
        if (b.height > bestH && b.selectables.length > 0) {
          bestH = b.height;
          best = b.selectables[0]!;
        }
      }
      if (best) return best;
    }
    // Prefer a prominent Sovereign Ziggurat, Citadel, Megacomplex, or Guild Hall!
    for (const key of [
      "apexZiggurat",
      "citadelGuild",
      "citadelResidential",
      "citadelWorkshop",
      "megaGuild",
      "megaResidential",
      "megaWorkshop",
      "guildHallL12",
      "guildHallL11",
      "guildHallL10",
      "guildHallL9",
      "guildHallL8",
      "guildHallL7",
      "guildHallL6",
      "guildHallL5",
      "guildHallL4",
      "guildHallL3",
      "guildHallL2",
      "guildHallL1",
      "castleL12",
      "castleL11",
      "castleL10",
      "castleL9",
      "castleL8",
      "castleL7",
      "castleL6",
      "castleL5",
      "castleL4",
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
      const wave = Math.sin(elapsedSec * 4.0);
      selectedHighlight.outerMat.opacity = 0.30 + wave * 0.08;
      selectedHighlight.innerMat.opacity = 0.88 + wave * 0.08;
      if (selectedHighlight.circleGroup.visible) {
        const pulse = 1.0 + wave * 0.025;
        selectedHighlight.circleOuterMesh.scale.set(pulse, 1, pulse);
      }
    }
    if (hoverBuildingGroup.visible) {
      const wave = Math.sin(elapsedSec * 5.0);
      hoverHighlight.outerMat.opacity = 0.24 + wave * 0.08;
      hoverHighlight.innerMat.opacity = 0.74 + wave * 0.12;
      if (hoverHighlight.circleGroup.visible) {
        const hp = 1.0 + wave * 0.03;
        hoverHighlight.circleOuterMesh.scale.set(hp, 1, hp);
      }
    }
    // Crisp spring scale-pop (`0.86 -> 1.04 -> 1.0` over 360ms) + golden-brass shockwave ring pulse on style/level change!
    if (morphAnimStartSec >= 0) {
      const dtMorph = Math.max(0, wallClockNowSec() - morphAnimStartSec);
      const springT = Math.min(1, dtMorph / 0.36);
      if (springT < 1) {
        // Under-damped spring overshoot curve peaking smoothly at ~1.04 around t=0.62
        const sy =
          springT < 0.62
            ? 0.90 + (1.035 - 0.90) * (1 - Math.pow(1 - springT / 0.62, 2.4))
            : 1.035 - 0.035 * ((springT - 0.62) / 0.38);
        buildingMorphGroup.scale.set(1, sy, 1);
        styledCityGroup.scale.set(1, sy, 1);
      } else {
        buildingMorphGroup.scale.set(1, 1, 1);
        styledCityGroup.scale.set(1, 1, 1);
      }
      const waveT = Math.min(1, dtMorph / 0.72);
      if (waveT < 1 && activeView === "city") {
        const easeOut = 1 - Math.pow(1 - waveT, 2.6);
        const rad = 6 + easeOut * 150;
        morphShockwaveMesh.scale.set(rad, 1, rad);
        morphShockwaveMat.opacity = (1 - waveT) * (1 - waveT) * 0.56;
        morphShockwaveMesh.visible = true;
      } else {
        morphShockwaveMesh.visible = false;
        morphShockwaveMat.opacity = 0;
        if (springT >= 1) {
          morphAnimStartSec = -1;
          riseShadowPending = true;
        }
      }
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

    // 0. Smooth sailing river cargo barges + foamy stern wakes riding live 3D waves in BOTH Act I & Act II!
    updateSailingRiverBarges(elapsedSec);

    // 1. Smooth 0.65s day-advance spring-rise on newly built/upgraded buildings & 0.85s skyscraper rise (refreshes shadows once settled!)
    const boost = currentAltitude >= 380 ? 1.65 : 1.0;
    for (const pool of pools.values()) {
      if (pool.stepRise(elapsedSec, activeView, boost)) {
        riseShadowPending = true;
      }
    }
    for (let si = 0; si < placedSkyscrapers.length; si++) {
      const sk = placedSkyscrapers[si]!;
      if (sk.riseStartSec === undefined) continue;
      const rawT = Math.max(0, Math.min(1, (elapsedSec - sk.riseStartSec) / 0.85));
      const ease = 1 - (1 - rawT) * (1 - rawT) * (1 - rawT);
      const xz = 0.76 + 0.24 * ease;
      const y = 0.12 + 0.88 * ease;
      sk.root.scale.set(xz, y, xz);
      if (rawT >= 1.0) {
        sk.riseStartSec = undefined;
        riseShadowPending = true;
      }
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
    pending=undefined;
    clearCourts();
    terrainMat.onBeforeCompile = terrainCompile;
    valleyGeo.dispose();
    riverGeos.water.dispose();
    riverGeos.banks.dispose();
    riverGeos.quays.dispose();
    guildPlazaGeo.dispose();
    cityBlockPadGeo.dispose();
    castlePlazaGeo.dispose();
    bridgePierGeo.dispose();
    harborPilingGeo.dispose();
    harborDeckGeo.dispose();
    harborBollardGeo.dispose();
    harborCraneGeo.dispose();
    harborAmphoraGeo.dispose();
    blockHeatGeo.dispose();
    compoundPlinthGeo.dispose();
    aqueductBasinWaterGeo.dispose();
    macroBlockGeo.dispose();
    columnGeo.dispose();
    agentHaloGeo.dispose();
    agentBeamGeo.dispose();
    agentBeamMat.dispose();
    selectedBuildingGroup.visible = false;
    hoverBuildingGroup.visible = false;
    selectedHighlight.dispose();
    hoverHighlight.dispose();
    footprintStripGeo.dispose();
    morphShockwaveGeo.dispose();
    morphShockwaveMat.dispose();
    styledCityGroup.clear();
    styledChannelMeshes.length = 0;
    styledPickBuckets.length = 0;
    styledEconomicAnchors.length = 0;
    steampunkSteamAnchors.length = 0;
    (styledMeshCache as ReturnType<typeof CreateStyledMeshCacheFn> | null)?.dispose();
    if (classicHighTiers && classicHighTierMod) {
      classicHighTierMod.disposeClassicHighTierRegistry(classicHighTiers);
      classicHighTiers = null;
    }
    machineGlowGeo.dispose();
    machineGlowMat.dispose();
    twilightPoolGeo.dispose();
    twilightPoolMat.dispose();
    coolRadialGlowTex?.dispose();
    radialGlowTex?.dispose();
    horizonHighwaysGeo.dispose();
    cypressTrunks.dispose();
    oliveTrunks.dispose();
    pastoralCypressGeo?.dispose();
    pastoralOliveGeo?.dispose();
    pastoralFarmGeo.dispose();
    sailingBargeGeo?.dispose();
    bargeWakeGeo.dispose();
    bargeWakeMat.dispose();
    bargeWakeTex?.dispose();
    skyscraperSolidMat.dispose();
    skyscraperMetallicMat.dispose();
    skyscraperGlazedMat.dispose();
    skyscraperWhiteoutMat.dispose();
    skyscraperEmissiveMat.dispose();
    skyscraperGlassMat.dispose();
    skyscraperEngine?.pbr.dispose();
    citadelApronGeo.dispose();
    citadelPlinthGeo.dispose();
    citadelCurbGeo.dispose();
    citadelBollardGeo.dispose();
    citadelLampGeo.dispose();
    citadelBasaltApronMat.dispose();
    citadelBasaltPodiumMat.dispose();
    citadelTravertinePodiumMat.dispose();
    citadelLampMat.dispose();
    for (const entry of compiledBlueprintCache.values()) {
      entry.solidGeometry.dispose();
      entry.metallicGeometry?.dispose();
      entry.glazedGeometry?.dispose();
      entry.emissiveGeometry.dispose();
      entry.glassGeometry?.dispose();
    }
    compiledBlueprintCache.clear();
    citadelApronInst.dispose();
    citadelPlinthInst.dispose();
    citadelCurbInst.dispose();
    citadelBollardInst.dispose();
    citadelLampInst.dispose();
    skyscraperGroup.clear();
    placedSkyscrapers.length = 0;
    for (const pool of pools.values()) pool.disposeLod();
    for (const asset of localBundles.values()) {
      asset.body.dispose();
      asset.roof?.dispose();
    }
    localBundles.clear();
    for (const good of PRODUCER_GOODS) producerMats[good].dispose();
  }

  return {
    group,
    rebuild,
    prepareLots,
    applyView,
    prepareSplitOverlay,
    setSplitOverlayHalf,
    setStageVisibility,
    setPlateTheme,
    getStructureSignature: (graph: CityRoadGraph, frame: ResearchDayFrame) => computeStructureKey(graph, frame),
    setBuildingQuality(quality){
      activeBuildingQuality = quality;
      for(const pool of pools.values())pool.quality=quality;
      applyLodVisibility(lodForceMax ? 0 : rawLodAltitude/renderDistMult);
    },
    setLodAltitude,
    setLodForceMax,
    getLodForceMax: () => lodForceMax,
    setFocusSeats: (_seats: ReadonlySet<string> | null, _dim?: number) => {
      // Reserved lightweight spotlight hook for Custom Filter & Agent Dossier integration.
    },
    setCameraFocus,
    setRenderDistanceMultiplier,
    getRenderDistanceMultiplier: () => renderDistMult,
    getDecorAnchors,
    getHarborBerthAnchor: () => ({ ...cachedHarborBerth }),
    getHarborPharosWorldPos: () => ({ ...cachedHarborPharos }),
    getPlacedWonders: (): readonly PlacedWonderInfo[] => {
      const placed: PlacedWonderInfo[] = [];
      for (const w of ORDER_OF_MAGNITUDE_WONDERS) {
        const pool = pools.get(w.key);
        const first = pool?.entries?.[0];
        if (first) {
          placed.push({ key: w.key, worldPos: [first.x, first.y, first.z] });
        }
      }
      return placed;
    },
    getUrbanBounds: () => ({ ...cachedUrbanBounds }),
    hasForumTheatre: () => cachedHasForumTheatre,
    getDistrictPlazaAnchors: () => districtPlazaAnchors,
    getAct2StackAnchors: () => activeAct2StackAnchors,
    getAct2AnnexStats: () => ({
      activeCount: lastAct2ActiveCount,
      totalSlots: act2AnnexSpots.length,
      meanStackScaleY: lastAct2MeanStackScaleY,
    }),
    getSkylineBounds: () => ({ ...skylineBounds }),
    setExternalSystems: (opts: { agentCharacters?: boolean; harborShips?: boolean }) => {
      if (typeof opts.agentCharacters === "boolean") externalAgentCharacters = opts.agentCharacters;
      if (typeof opts.harborShips === "boolean") externalHarborShips = opts.harborShips;
      if (externalHarborShips) {
        if (act2BargeBodyMesh) act2BargeBodyMesh.visible = false;
        bargeWakeMesh.visible = false;
      }
      applyLodVisibility(currentAltitude);
    },
    setArchitecturalStyle,
    setCrossStyleStack,
    setLevelPreviewOverride,
    setHoveredBuilding,
    getActiveArchitecturalStyle: () => activeArchitecturalStyle,
    getCrossStyleStack: () => (activeCrossStyleStack ? { ...activeCrossStyleStack } : null),
    getLevelPreviewOverride: () => levelPreviewOverride,
    getCastleCrownY: () => lastStyledCastleCrownY,
    getHarborCrownY: () => lastHarborCrownY,
    getSteampunkSteamAnchors: () => steampunkSteamAnchors,
    prepareParcels(camera,enabled,shadow,columns) {
      // Exclude the precise recorded slot before compacting it into a
      // view list, just as drawWithColumns masks the unbatched fallback.
      const hidden=columns?.size?new Map<PoolBucket,Set<number>>():undefined;
      if(hidden && columns)for(const seat of columns.keys()){
        const site=sites.get(seat);
        if(!site)continue;
        let slots=hidden.get(site.bucket);
        if(!slots)hidden.set(site.bucket,slots=new Set());
        slots.add(site.index);
      }
      viewProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
      viewFrustum.setFromProjectionMatrix(viewProjection);
      prepareCourts(camera);
      const sparse=(cachedFrame?.totalBuildings ?? 0)<1200;
      const range=(sparse ? 154 : 57)*Math.sqrt(renderDistMult);
      for (const pool of pools.values()) pool.prepareView(camera,
        enabled ? viewFrustum : null,shadow,range,hidden);
    },
    getLodStats,
    setShowAgentPawns,
    setTradeProducerGood,
    setRouteContext,
    getAgentPawnPositions,
    getQuarterBlockPlacements,
    scoreSites,drawWithColumns,
    districtPigment(seat,view) {
      if (view !== "city" && view !== "trade" && seat === selectedSeatIdx && selectedSeatHex > 0) {
        return selectedSeatHex;
      }
      if(view==="awake") {
        awakeTintColor(seatAwakeKind[seat]??"asleep",_col);
        return _col.lerp(_white,.22).getHex();
      }
      if(view==="policies") {
        return seatRouteHex[seat] || 0xffffff;
      }
      if(view==="signals") return 0xffffff;
      if(view==="trade") return seatRouteHex[seat] || 0x8d877f;
      return 0xffffff;
    },
    getBuildingRoadFootprints,
    getEconomicBuildingAnchors,
    setSelectedBuilding,
    getResolvedSelectedBuilding: () => resolvedSelectedBuilding,
    setHighlightsHidden,
    consumeShadowRefresh,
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
        if (pool.isDrawingLists()) {
          const vs = pool.getViewListStats();
          pTris += vs.tris;
          pDraws += vs.draws;
          pCount += vs.count;
          for (const b of pool.buckets) {
            if (b.anim && b.anim.visible && b.anim.count > 0) {
              const g = b.anim.geometry;
              const tc = g.index ? g.index.count / 3 : g.getAttribute("position").count / 3;
              pTris += tc * b.anim.count;
              pDraws++;
            }
          }
        } else {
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
    ensureHighTiersReady: ensureClassicHighTiersLoaded,
    isHighTiersLoading: () => classicHighTiersLoading,
    setOnHighTiersLoaded: (cb: () => void) => {
      onHighTiersLoadedCb = cb;
    },
    getMaterializedPoolStats: () => ({
      materializedPools: pools.size,
      registeredSpecs: poolSpecs.size,
      materializedHighTiers:
        classicHighTiers && classicHighTierMod
          ? classicHighTierMod.getMaterializedClassicHighTierCount(classicHighTiers)
          : 0,
    }),
    animate,
    getInstanceCount,
    dispose,
  };
}
