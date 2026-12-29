import {workerChannel} from "./worker-channel";
import {unpackRoads,type RoadJob,type RoadPacket} from "./road-stream";
import { settlementStage } from "./riverfront";
import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  Quaternion,
  Ray,
  RingGeometry,
  ShaderMaterial,
  SRGBColorSpace,
  UniformsLib,
  UniformsUtils,
  Vector3,
  type Material,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { GOOD_COLOR } from "../good-colors";
import { distantModel } from "./city-visibility";
import { FOOTWAY, followFootway } from "./bridge-section";
import { makeFreight, makeDistantCourier, makeRailMetal, makeWheel, freightFor, cargoMount, type Freight } from "./assets/freight";
import { defaults } from "./score-columns";
import { applyDraftGaitShader, createMonumentWalkers, createPorters, MONUMENT_WALKERS, WALKER_ROLE_NAMES, type MonumentWalkerRole, type PickedWalkerInfo } from "./street-life";
import { buildClassicRomanConvoy, buildRomanChariot } from "./assets/kit/convoys";
import { continuesJourney } from "./playback";
import { buildLeveledCartSet, type LeveledCartSet } from "./assets/leveled-carts";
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
import {
  RAIL_LANE_CENTER,
  buildUnifiedRoadMeshes,
  type ConcreteRoadAppearanceId,
  type UnifiedRoadMeshes,
} from "./road-mesh";
import {
  SIGNAL_BROKEN_COLOR_HEX,
  SIGNAL_CHANNEL_SPEC_BY_ID,
  classifyTradeDestination,
  collectConfirmedPolicyEffectTrips,
  collectConfirmedPolicyEffects,
  createTradePipelineRenderer,
  matchesSignalChannelFilter,
  matchesStageTradeFlow,
  resolveSignalChannelColor,
  resolveSignalChannelId,
  type PolicyFirePulseOptions,
  type PolicyFirePulseTarget,
  type SignalCadenceKind,
  type SignalChannelFilterMap,
  type SignalFilterMode,
  type SignalPacketKind,
  type TradePipelineInput,
  type TradePipelinePolicyRef,
} from "./trade-pipelines";
import {
  CART_LEVEL_MILESTONES,
  COMMODITY_HEX,
  DEFAULT_ARCHITECTURAL_STYLE,
  DEFAULT_STAGE_FLOW_CONFIG,
  MAX_CART_LEVEL,
  StageFlowFlag,
  type ActiveWalkerSnapshot,
  type ArchitecturalStyleId,
  type BuildingRole,
  type CartTrip,
  type EconomicBuildingAnchor,
  type InfoView,
  type MachineEraVisualState,
  type ObservatoryState,
  type PolicyRecord,
  type ResearchDayFrame,
  type RoadAppearanceId,
  type StageFlowConfig,
  type WalkerMissionKind,
} from "./types";

/**
 * Trade from a wide overview: corridors 15% wider above `TRADE_OVERVIEW_ON` units of camera altitude, back below
 * `TRADE_OVERVIEW_OFF`, and greyed at most as at `TRADE_DECLUTTER_CEILING` (33% instead of 42%).
 */
const TRADE_OVERVIEW_WIDTH = 1.15;
const TRADE_OVERVIEW_ON = 260;
const TRADE_OVERVIEW_OFF = 220;
const TRADE_DECLUTTER_CEILING = 313;

export interface StageFlowOpacities {
  messagesBoard: number;
  sleepWake: number;
  agentTrade: number;
  castleDeliveries: number;
  signals: number;
  meDials: number;
  harborSales: number;
}

export function stageFlowOpacitiesFromConfig(flows: StageFlowConfig): StageFlowOpacities {
  const m = flows.mask;
  return {
    messagesBoard: (m & StageFlowFlag.MESSAGES_BOARD) !== 0 ? 1 : 0,
    sleepWake: (m & StageFlowFlag.SLEEP_WAKE) !== 0 ? 1 : 0,
    agentTrade: (m & StageFlowFlag.AGENT_TRADE) !== 0 ? 1 : 0,
    castleDeliveries: (m & StageFlowFlag.CASTLE_DELIVERIES) !== 0 ? 1 : 0,
    signals: (m & StageFlowFlag.SIGNALS) !== 0 ? 1 : 0,
    meDials: (m & StageFlowFlag.ME_DIALS) !== 0 ? 1 : 0,
    harborSales: flows.harborSales ? 1 : 0,
  };
}

/** The color of a good on its trade corridor. Research reads the same table for the key under its city. */
export function commodityHexFor(good: string, fallback = 0xf59e0b): number {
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
/** Figures shrink away between these two altitudes instead of popping out. */
const WALKER_SHRINK_ALT = 112;
const WALKER_CULL_ALT = 155;
/** Bob, gallop, banking and rider pennants keep full strength up to the first, and are gone at the second. */
const VEHICLE_MOTION_FULL_ALT = 110;
const VEHICLE_MOTION_END_ALT = 220;
const WHEEL_SIDES = [-1, 1] as const;
const WALKER_SLOTS = 1024;
const TRAFFIC_CELL = 7.0;

const cellKey = (gx: number, gz: number) => ((gx + 32768) << 16) | ((gz + 32768) & 0xffff);
const walkerSlot = (key: number) => Math.imul(key, 0x9e3779b1) >>> 22;

/** 1 at `full` altitude and below, 0 at `end` and above, smooth between. */
function altitudeFade(altitude: number, full: number, end: number): number {
  const t = Math.max(0, Math.min(1, (altitude - full) / (end - full)));
  return 1 - t * t * (3 - 2 * t);
}

/** Shrinks each figure about its own feet. The pool writes fresh matrices on every sync, so this never compounds. */
function scaleCrowd(crowd: Group, k: number) {
  if (k >= 1) return;
  for (let c = 0; c < crowd.children.length; c++) {
    const mesh = crowd.children[c] as InstancedMesh;
    const m = mesh.instanceMatrix.array;
    for (let o = 0; o < mesh.count * 16; o += 16) {
      for (let j = 0; j < 11; j++) if ((j & 3) !== 3) m[o + j]! *= k;
    }
  }
}
const MAX_OVERLAY_SEGS = 4800;
const MAX_OVERLAY_ARROWS = 800;
const MAX_COVERAGE = 140;
/** Strict 3D bumper-to-bumper caravan headway spacing along roads, bridges & junctions (eliminates Castle-gate conga jams!). */
const MIN_CART_HEADWAY = 6.2;

const _mat4 = new Matrix4();
const _basisMat = new Matrix4();
const _pos = new Vector3();
const _quat = new Quaternion();
const _scale = new Vector3();
const _up = new Vector3(0, 1, 0);
const _dir = new Vector3();
const _side = new Vector3();
const _norm = new Vector3();
const _arrowNorm = new Vector3();
const _xAxis = new Vector3(1, 0, 0);
const _col = new Color();
const _hlWhite = new Color(0xffffff);
const _dimSlate = new Color(0x94a3b8);
const _pickCenter = new Vector3();
const _pickCartPt = new Vector3();
const _pickA = new Vector3();
const _pickB = new Vector3();
const _pickRayPt = new Vector3();
const _pickSegPt = new Vector3();

/** Smooth cubic endpoint taper for elevated parabolic flow ribbons (`t < 0.14` / `t > 0.86`). */
function arcWidthTaper(t: number): number {
  const edge = 0.14;
  if (t < edge) {
    const u = Math.max(0, t / edge);
    return 0.24 + 0.76 * (u * u * (3 - 2 * u));
  }
  if (t > 1 - edge) {
    const u = Math.max(0, (1 - t) / edge);
    return 0.24 + 0.76 * (u * u * (3 - 2 * u));
  }
  return 1.0;
}

/**
 * Twist-free, right-handed 3D ribbon/chevron basis:
 *   - Local `+X` = unit 3D tangent `(tx, ty, tz)` (exact climbing/descending slope!)
 *   - Local `+Z` = strictly horizontal right vector (ZERO lateral bank/roll!)
 *   - Local `+Y` = upward-facing surface normal perpendicular to the arc
 */
function setRibbonBasisQuat(
  tx: number,
  ty: number,
  tz: number,
  outQuat: Quaternion,
  outNormal?: Vector3,
): void {
  const len = Math.hypot(tx, ty, tz);
  if (len < 1e-6) {
    outQuat.identity();
    if (outNormal) outNormal.set(0, 1, 0);
    return;
  }
  _dir.set(tx / len, ty / len, tz / len);
  const sLen = Math.hypot(-_dir.z, _dir.x);
  if (sLen > 1e-5) {
    _side.set(-_dir.z / sLen, 0, _dir.x / sLen);
  } else {
    _side.set(0, 0, 1);
  }
  _norm.crossVectors(_side, _dir);
  _basisMat.makeBasis(_dir, _norm, _side);
  outQuat.setFromRotationMatrix(_basisMat);
  if (outNormal) outNormal.copy(_norm);
}

function formatCompactCorridorValue(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return Math.round(n).toLocaleString("en-US");
}

function titleCaseToken(raw: string): string {
  if (!raw) return "";
  return raw
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function resolveSeatLabel(frame: ResearchDayFrame | null, seat: string): string {
  if (seat === "castle") return "Citadel";
  if (seat === "harbor") return "Harbor";
  const agent = frame?.agents.find((a) => a.seat === seat);
  if (agent?.displayName) return agent.displayName;
  return titleCaseToken(seat);
}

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

export const ERIDU_DAWN_GOLD_HEX = 0xf0a854;
export const ERIDU_DAWN_GOLD_SOFT_HEX = 0xf5c06b;
export const ERIDU_LAPIS_HEX = 0x2e4c8a;
export const MIN_MAJOR_SHIPMENT_QTY = 500;

export type CivicCompletionKind = "castle_upgrade" | "monument" | "great_house";

export interface CivicCompletionEvent {
  id: string;
  kind: CivicCompletionKind;
  day: number;
  label: string;
  targetName?: string;
  seat?: string;
  prevValue: number;
  nextValue: number;
  colorHex: number;
}

/**
 * Pure empirical detector comparing consecutive recorded frames on the same run.
 * Never fires on run switches (`sourceId` change), topology changes, backward seeks,
 * same-day updates, or direct jumps (`dayGap > 2`).
 */
export function detectCivicCompletionEvents(
  prevFrame: ResearchDayFrame | null | undefined,
  nextFrame: ResearchDayFrame | null | undefined,
): CivicCompletionEvent[] {
  if (!prevFrame || !nextFrame) return [];
  if (prevFrame.sourceId !== nextFrame.sourceId) return [];
  if (prevFrame.agentCount !== nextFrame.agentCount) return [];
  const dayGap = nextFrame.day - prevFrame.day;
  if (!(dayGap > 0 && dayGap <= 2)) return [];

  const events: CivicCompletionEvent[] = [];

  // 1. Citadel level upgrade
  const prevCastleLvl = Number(prevFrame.castle?.level ?? 0);
  const nextCastleLvl = Number(nextFrame.castle?.level ?? 0);
  if (Number.isFinite(prevCastleLvl) && Number.isFinite(nextCastleLvl) && nextCastleLvl > prevCastleLvl) {
    events.push({
      id: `castle-up-${nextFrame.day}-L${nextCastleLvl}`,
      kind: "castle_upgrade",
      day: nextFrame.day,
      label: `Citadel L${nextCastleLvl}`,
      targetName: "castle",
      prevValue: prevCastleLvl,
      nextValue: nextCastleLvl,
      colorHex: ERIDU_DAWN_GOLD_SOFT_HEX,
    });
  }

  // 2. Newly completed civic monuments (multiset diff so duplicate kinds are tracked accurately)
  const normKey = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_");
  const prevMonCounts = new Map<string, number>();
  const prevMon = prevFrame.castle?.monumentsBuilt ?? [];
  for (let i = 0; i < prevMon.length; i++) {
    const k = normKey(prevMon[i] ?? "");
    if (!k) continue;
    prevMonCounts.set(k, (prevMonCounts.get(k) ?? 0) + 1);
  }
  const seenNextMonCounts = new Map<string, number>();
  const nextMon = nextFrame.castle?.monumentsBuilt ?? [];
  for (let i = 0; i < nextMon.length; i++) {
    const raw = (nextMon[i] ?? "").trim();
    const k = normKey(raw);
    if (!k) continue;
    const prevCnt = prevMonCounts.get(k) ?? 0;
    const nextCnt = (seenNextMonCounts.get(k) ?? 0) + 1;
    seenNextMonCounts.set(k, nextCnt);
    if (nextCnt > prevCnt) {
      events.push({
        id: `monument-${nextFrame.day}-${k}-${nextCnt}`,
        kind: "monument",
        day: nextFrame.day,
        label: raw,
        targetName: raw,
        prevValue: prevCnt,
        nextValue: nextCnt,
        colorHex: ERIDU_DAWN_GOLD_HEX,
      });
    }
  }

  // 3. Newly completed Great Houses per district
  const prevGreatHouses = new Map<string, number>();
  const prevAgents = prevFrame.agents ?? [];
  for (let i = 0; i < prevAgents.length; i++) {
    const a = prevAgents[i]!;
    prevGreatHouses.set(a.seat, Number(a.roles?.["great house"]?.count ?? 0));
  }
  const nextAgents = nextFrame.agents ?? [];
  for (let i = 0; i < nextAgents.length; i++) {
    const a = nextAgents[i]!;
    const nextCnt = Number(a.roles?.["great house"]?.count ?? 0);
    const prevCnt = prevGreatHouses.get(a.seat) ?? 0;
    if (Number.isFinite(nextCnt) && Number.isFinite(prevCnt) && nextCnt > prevCnt) {
      events.push({
        id: `great-house-${nextFrame.day}-${a.seat}`,
        kind: "great_house",
        day: nextFrame.day,
        label: `Great House · ${a.displayName || a.seat}`,
        seat: a.seat,
        prevValue: prevCnt,
        nextValue: nextCnt,
        colorHex: ERIDU_DAWN_GOLD_SOFT_HEX,
      });
    }
  }

  return events;
}

export type ShipmentConvoyTier = "routine" | "major" | "monument";

export interface ShipmentConvoyStyle {
  tier: ShipmentConvoyTier;
  scaleMult: number;
  bodyTintHex: number;
  metalTintHex: number;
  emissiveTintHex: number;
  escortLantern: boolean;
  lanternColorHex: number;
  lanternScale: number;
}

export const SHIPMENT_CONVOY_STYLE: Readonly<Record<ShipmentConvoyTier, ShipmentConvoyStyle>> = {
  routine: {
    tier: "routine",
    scaleMult: 1.0,
    bodyTintHex: 0xffffff,
    metalTintHex: 0xffffff,
    emissiveTintHex: 0xffffff,
    escortLantern: false,
    lanternColorHex: ERIDU_DAWN_GOLD_SOFT_HEX,
    lanternScale: 0,
  },
  major: {
    tier: "major",
    scaleMult: 1.08,
    bodyTintHex: ERIDU_DAWN_GOLD_SOFT_HEX,
    metalTintHex: ERIDU_DAWN_GOLD_HEX,
    emissiveTintHex: 0xffe0a3,
    escortLantern: true,
    lanternColorHex: ERIDU_DAWN_GOLD_SOFT_HEX,
    lanternScale: 0.78,
  },
  monument: {
    tier: "monument",
    scaleMult: 1.15,
    bodyTintHex: ERIDU_LAPIS_HEX,
    metalTintHex: ERIDU_DAWN_GOLD_HEX,
    emissiveTintHex: 0xffd888,
    escortLantern: true,
    lanternColorHex: ERIDU_DAWN_GOLD_HEX,
    lanternScale: 1.02,
  },
};

const MONUMENT_TARGET_RE = /\b(castle|citadel|monument|watchtower|great[\s_-]?house|public[\s_-]?work|temple|town[\s_-]?hall|church)\b/i;

export type ClassifiableCartTrip = CartTrip & {
  isMonumentContribution?: boolean;
  kind?: string;
  to?: string;
  target?: string;
  reason?: string;
};

/**
 * Compute the top-15% recorded delivery threshold for the day (floored at 500 units
 * so sparse low-volume early days never falsely elevate routine carts).
 */
export function computeMajorShipmentThreshold(
  frame: Pick<ResearchDayFrame, "carts"> | null | undefined,
): number {
  const carts = frame?.carts;
  if (!carts || carts.length === 0) return MIN_MAJOR_SHIPMENT_QTY;
  const qtys: number[] = [];
  for (let i = 0; i < carts.length; i++) {
    const q = carts[i]?.qty;
    if (typeof q === "number" && Number.isFinite(q) && q > 0) qtys.push(q);
  }
  if (qtys.length === 0) return MIN_MAJOR_SHIPMENT_QTY;
  qtys.sort((a, b) => b - a);
  const cutoffIdx = Math.max(0, Math.ceil(qtys.length * 0.15) - 1);
  return Math.max(MIN_MAJOR_SHIPMENT_QTY, qtys[cutoffIdx]!);
}

/**
 * Pure classifier distinguishing monument/Citadel-bound convoys and high-volume
 * major economic deliveries from routine carts using strictly recorded frame data.
 */
export function classifyShipmentConvoy(
  cart: ClassifiableCartTrip,
  frame: Pick<ResearchDayFrame, "carts"> | null | undefined,
  majorThreshold?: number,
): ShipmentConvoyTier {
  if (cart.isMonumentContribution === true) return "monument";
  if (cart.toKind === "castle") return "monument";
  const targetStr = `${cart.toSeat ?? ""} ${cart.to ?? ""} ${cart.target ?? ""}`;
  if (MONUMENT_TARGET_RE.test(targetStr)) return "monument";
  const metaStr = `${cart.kind ?? ""} ${cart.reason ?? ""} ${cart.label ?? ""}`;
  if (
    cart.fromSeat !== "castle" &&
    MONUMENT_TARGET_RE.test(metaStr) &&
    !/\bfrom\s+(castle|citadel)\b/i.test(metaStr)
  ) {
    return "monument";
  }
  if (cart.legs) {
    for (let i = 0; i < cart.legs.length; i++) {
      const cause = cart.legs[i]?.cause;
      if (cause && MONUMENT_TARGET_RE.test(cause)) return "monument";
    }
  }

  const threshold =
    typeof majorThreshold === "number" && Number.isFinite(majorThreshold)
      ? majorThreshold
      : computeMajorShipmentThreshold(frame);
  if (typeof cart.qty === "number" && Number.isFinite(cart.qty) && cart.qty >= threshold) {
    return "major";
  }
  return "routine";
}

/**
 * Resolve a trade cart's Sumer-Steampunk evolution level (`1..10`) from:
 *   1. Explicit `levelPreviewOverride` (Level Progression Explorer),
 *   2. Explicit `trip.cartLevel`,
 *   3. Frame `cityTierLevel` (e.g., L10 maxed showcase cities), or
 *   4. Organic progression from sender agent's max building level, district scale, day & Act II surge.
 */
export function resolveCartLevel(
  trip: CartTrip,
  frame: ResearchDayFrame,
  levelOverride: number | null,
  machineEraActive = false,
  scoreMultiplier = 1,
): number {
  if (levelOverride !== null && Number.isFinite(levelOverride)) {
    return Math.max(1, Math.min(MAX_CART_LEVEL, Math.round(levelOverride)));
  }
  if (typeof trip.cartLevel === "number" && Number.isFinite(trip.cartLevel)) {
    return Math.max(1, Math.min(MAX_CART_LEVEL, Math.round(trip.cartLevel)));
  }
  if (typeof frame.cityTierLevel === "number" && Number.isFinite(frame.cityTierLevel) && frame.cityTierLevel >= 1) {
    return Math.max(1, Math.min(MAX_CART_LEVEL, Math.round(frame.cityTierLevel)));
  }

  let senderMaxRoleLvl = 1;
  let senderBuildings = 0;
  let senderGuildHalls = 0;
  for (let i = 0; i < frame.agents.length; i++) {
    const a = frame.agents[i]!;
    if (a.seat === trip.fromSeat || (trip.fromSeat === "castle" && a.seat === trip.toSeat)) {
      senderBuildings = a.totalBuildings;
      senderGuildHalls = a.guildHallCount;
      senderMaxRoleLvl = Math.max(senderMaxRoleLvl, a.maxHouseLevel || 1);
      for (const agg of Object.values(a.roles)) {
        if (agg && agg.maxLevel > senderMaxRoleLvl) senderMaxRoleLvl = agg.maxLevel;
      }
      break;
    }
  }
  // If the simulation frame itself already uses full 1..10 building levels, honor directly!
  if (senderMaxRoleLvl >= 4) {
    return Math.max(1, Math.min(MAX_CART_LEVEL, Math.round(senderMaxRoleLvl)));
  }

  // Smooth progression mapping for classic Eridu v11 runs (L1..L3 buildings -> L1..L10 cart fleet)
  const dayTier =
    frame.day <= 5
      ? 1
      : frame.day <= 12
        ? 2
        : frame.day <= 22
          ? 3
          : frame.day <= 36
            ? 4
            : frame.day <= 54
              ? 5
              : frame.day <= 74
                ? 6
                : 7;
  const senderBonus =
    (senderMaxRoleLvl >= 3 ? 1 : 0) +
    (senderBuildings >= 70 ? 1 : 0) +
    (senderGuildHalls >= 3 ? 1 : 0);
  const act2Bonus = machineEraActive ? (scoreMultiplier >= 12 ? 3 : scoreMultiplier >= 3 ? 2 : 1) : 0;
  const raw = Math.max(senderMaxRoleLvl, dayTier + Math.min(2, senderBonus) + act2Bonus);
  return Math.max(1, Math.min(MAX_CART_LEVEL, Math.round(raw)));
}

/**
 * Resolve the concrete Classic ERiDU road surfacing & 3D rail mode from `"auto"` or explicit choice.
 * When `roadPref === "auto"`, surfacing evolves smoothly across all 4 clean road levels as any city levels up (`L1 → L10`):
 *   - `L1–L3`  → `"earth_cobble"` (Sunlit Country Lane — warm sandy-buff packed limestone lane)
 *   - `L4–L6`  → `"travertine_avenue"` (Dressed Travertine Avenue & brass bollards)
 *   - `L7–L8`  → `"basalt_bastion"` (Basalt & Riveted Bronze)
 *   - `L9–L10` → `"lapis_tramway"` (Royal Lapis & Dual-Lane Brass Steam-Tramway)
 */
export function resolveConcreteRoadAppearance(
  roadPref: RoadAppearanceId,
  styleId: ArchitecturalStyleId,
  frame: ResearchDayFrame | null,
  levelOverride: number | null = null,
): ConcreteRoadAppearanceId {
  void styleId;
  if (roadPref !== "auto") return roadPref;
  if (frame && !frame.isSynthetic && settlementStage(frame.totalBuildings)<2) return "earth_cobble";

  let effectiveLevel: number;
  if (typeof levelOverride === "number" && Number.isFinite(levelOverride)) {
    effectiveLevel = Math.max(1, Math.min(MAX_CART_LEVEL, Math.round(levelOverride)));
  } else if (typeof frame?.cityTierLevel === "number" && Number.isFinite(frame.cityTierLevel) && frame.cityTierLevel >= 1) {
    effectiveLevel = Math.max(1, Math.min(MAX_CART_LEVEL, Math.round(frame.cityTierLevel)));
  } else if (frame) {
    let maxBldg = frame.castle?.level ?? 1;
    for (let i = 0; i < frame.agents.length; i++) {
      const a = frame.agents[i]!;
      if (a.maxHouseLevel > maxBldg) maxBldg = a.maxHouseLevel;
      for (const agg of Object.values(a.roles)) {
        if (agg && agg.maxLevel > maxBldg) maxBldg = agg.maxLevel;
      }
    }
    if (maxBldg >= 4) {
      effectiveLevel = Math.max(1, Math.min(MAX_CART_LEVEL, Math.round(maxBldg)));
    } else {
      const dayTier =
        frame.day <= 12
          ? 1
          : frame.day <= 24
            ? 2
            : frame.day <= 36
              ? 3
              : frame.day <= 52
                ? 4
                : frame.day <= 68
                  ? 5
                  : frame.day <= 82
                    ? 6
                    : frame.day <= 94
                      ? 7
                      : frame.day <= 110
                        ? 8
                        : frame.day <= 200
                          ? 9
                          : 10;
      effectiveLevel = Math.max(maxBldg, dayTier);
    }
  } else {
    effectiveLevel = 4;
  }

  if (effectiveLevel <= 3) return "earth_cobble";
  // Owner lock (#870/#913): keep riveted steel plates ("basalt_bastion") and brass tramway rails ("lapis_tramway")
  // strictly for explicit manual opt-in; default Classic Roman L4–L12 boulevards stay warm travertine stone!
  return "travertine_avenue";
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
  // Sleek 2-triangle notched chevron dart (`>` silhouette pointing along `+X`, wings on `±Z`, normal `+Y`).
  const g = new BufferGeometry();
  const verts = new Float32Array([
    1.18, 0.0, 0.0,
    -0.82, 0.0, -0.84,
    -0.28, 0.0, 0.0,
    1.18, 0.0, 0.0,
    -0.28, 0.0, 0.0,
    -0.82, 0.0, 0.84,
  ]);
  const norms = new Float32Array([
    0, 1, 0,
    0, 1, 0,
    0, 1, 0,
    0, 1, 0,
    0, 1, 0,
    0, 1, 0,
  ]);
  const uvs = new Float32Array([
    1, 0.5,
    0, 0,
    0.27, 0.5,
    1, 0.5,
    0.27, 0.5,
    0, 1,
  ]);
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
  /** Resolved Sumer-Steampunk cart evolution level (`1..10`). */
  cartLevel: number;
  path: Point2D[];
  pathLen: number;
  /** Base speed before level speed multiplier (`worldSpeed = baseWorldSpeed * milestone.speedMult`). */
  baseWorldSpeed: number;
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
  /** Right-hand road lane offset (`RAIL_LANE_CENTER = 0.85` for L9/L10 rail-trams). */
  laneOffset: number;
  /** Vivid data-viz Trade-lens route color (kept intact for Trade vector overlays). */
  goodColorHex: number;
  /** Shared by the chassis, contact shadow and picking capsule. */
  visualScale: number;
  /** Recorded convoy prominence tier (`routine` | `major` | `monument`). */
  convoyTier: ShipmentConvoyTier;
  worldX: number;
  worldY: number;
  worldZ: number;
  yaw: number;
  /** Cumulative road distance traveled (world units) for physically synced spoked wheel rotation. */
  distTraveled: number;
  /** Smoothed angular turning velocity (rad/s) for subtle curve-banking roll. */
  turnRate: number;
  /** Latest headway speed factor (`0..1`) gating wheel spin, piston chug & suspension bob when halted. */
  curSpeedFactor: number;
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
  /** Cumulative distance traveled for gallop cadence & pennant slipstream. */
  distTraveled: number;
  /** Smoothed angular turning velocity (rad/s) for inward corner banking. */
  turnRate: number;
  /** Latest headway speed factor (`0..1`). */
  curSpeedFactor: number;
  visible: boolean;
}

function wrapAngleDelta(target: number, current: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function lerpAngle(cur: number, target: number, alpha: number): number {
  return cur + wrapAngleDelta(target, cur) * Math.max(0, Math.min(1, alpha));
}

/** Soft radial-feathered warm-umber contact-shadow texture grounding carts, riders & walkers (SSR-safe). */
function makeCartContactShadowTex(): CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.clearRect(0, 0, 128, 128);
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 58);
  g.addColorStop(0.0, "rgba(26, 20, 16, 0.94)");
  g.addColorStop(0.45, "rgba(28, 22, 17, 0.62)");
  g.addColorStop(0.76, "rgba(32, 25, 20, 0.22)");
  g.addColorStop(1.0, "rgba(32, 25, 20, 0.0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(64, 64, 58, 0, Math.PI * 2);
  ctx.fill();
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Compact swallow-tail courier guidon hanging naturally downward-back (`-Z/-Y`). */
function buildCourierPennantGeo(): BufferGeometry {
  const verts = new Float32Array([
    0.0, 0.08, 0.0,
    0.0, -0.10, 0.0,
    0.0, -0.18, -0.34,
    0.0, -0.10, 0.0,
    0.0, 0.08, 0.0,
    0.0, -0.18, -0.34,
  ]);
  const norms = new Float32Array([
    1, 0, 0, 1, 0, 0, 1, 0, 0,
    -1, 0, 0, -1, 0, 0, -1, 0, 0,
  ]);
  const uvs = new Float32Array([
    0, 1, 0, 0, 1, 0.5,
    0, 0, 0, 1, 1, 0.5,
  ]);
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(verts, 3));
  g.setAttribute("normal", new BufferAttribute(norms, 3));
  g.setAttribute("uv", new BufferAttribute(uvs, 2));
  g.computeBoundingSphere();
  return g;
}

const STEAM_WISP_VERT = /* glsl */ `
  attribute vec3 aPuffPos;
  attribute vec4 aPuffParams; // x: age (0..1), y: size, z: seed, w: rot
  varying vec2 vUv;
  varying float vAge;
  varying float vSeed;
  varying float vDistFade;
  #ifdef USE_FOG
    varying float vFogDepth;
  #endif

  void main() {
    vec4 mv = modelViewMatrix * vec4(aPuffPos, 1.0);
    float cr = cos(aPuffParams.w);
    float sr = sin(aPuffParams.w);
    vec2 corner = vec2(position.x * cr - position.y * sr, position.x * sr + position.y * cr);
    mv.xy += corner * aPuffParams.y;
    float dist = length(mv.xyz);
    vDistFade = 1.0 - smoothstep(170.0, 275.0, dist);
    vUv = uv;
    vAge = aPuffParams.x;
    vSeed = aPuffParams.z;
    #ifdef USE_FOG
      vFogDepth = -mv.z;
    #endif
    gl_Position = projectionMatrix * mv;
  }
`;

const STEAM_WISP_FRAG = /* glsl */ `
  uniform vec3 uColorTop;
  uniform vec3 uColorShade;
  uniform vec3 fogColor;
  #ifdef USE_FOG
    varying float vFogDepth;
    #ifdef FOG_EXP2
      uniform float fogDensity;
    #else
      uniform float fogNear;
      uniform float fogFar;
    #endif
  #endif
  varying vec2 vUv;
  varying float vAge;
  varying float vSeed;
  varying float vDistFade;

  void main() {
    vec2 q = vUv * 2.0 - 1.0;
    vec2 qs = vec2(q.x * (1.0 - 0.16 * vAge), q.y * (1.0 + 0.14 * vAge));
    float r2 = dot(qs, qs);
    if (r2 > 1.0) discard;
    // Painterly 3-lobe swirling warm-ivory steam wisp (ZERO chunky snowballs or hard discs!)
    float ph = vSeed * 6.2831;
    vec2 o1 = vec2(cos(ph), sin(ph)) * 0.22;
    vec2 o2 = vec2(cos(ph + 2.2), sin(ph + 2.2)) * 0.25;
    vec2 o3 = vec2(cos(ph + 4.3), sin(ph + 4.3)) * 0.18;
    float lobes = clamp(
      exp(-dot(qs - o1, qs - o1) * 4.5) * 0.56 +
      exp(-dot(qs - o2, qs - o2) * 5.2) * 0.46 +
      exp(-dot(qs - o3, qs - o3) * 5.8) * 0.40,
      0.0,
      1.0
    );
    float swirl = 0.5 + 0.5 * sin(qs.x * 5.4 + cos(qs.y * 4.8 + ph) + vAge * 1.8);
    float edge = 1.0 - smoothstep(0.05, 0.98, max(r2,dot(q,q)));
    float lifeFade = smoothstep(0.0, 0.14, vAge) * pow(1.0 - smoothstep(0.24, 1.0, vAge), 1.45);
    float a = lobes * mix(0.62, 1.12, swirl) * edge * lifeFade * vDistFade * 0.43;
    if (a < 0.003) discard;
    vec3 col = mix(uColorShade, uColorTop, clamp(0.45 + qs.y * 0.38 + swirl * 0.20, 0.0, 1.0));
    #ifdef USE_FOG
      #ifdef FOG_EXP2
        float fogF = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
      #else
        float fogF = smoothstep(fogNear, fogFar, vFogDepth);
      #endif
      col = mix(col, fogColor, fogF);
    #endif
    gl_FragColor = vec4(col, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

interface IndexedBuildingAnchor {
  anchor: EconomicBuildingAnchor;
  roleLabel: string;
  doorX: number;
  doorZ: number;
  faceYaw: number;
  curbX: number;
  curbZ: number;
  segIdx: number;
  segU: number;
  segV: number;
  segWidth: number;
  sideSign: 1 | -1;
  nearestNodeId: number;
}

interface ActiveWalker {
  kind: WalkerTierKind;
  mission: WalkerMissionKind;
  seat: string | null;
  stops: IndexedBuildingAnchor[];
  stopIndex: number;
  fromBuildingId: string;
  toBuildingId: string;
  fromRole: string;
  toRole: string;
  /** True for closed promenade loops; false for economic door-to-door or open street routes. */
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
  doorFaceYaw: number | null;
  lateralBias: number;
  routeSeed: number;
  /** Natural pause duration at building doorways/plazas before walking the next economic leg. */
  pauseTimer: number;
}

export type OverlayCorridorKind = "trade" | "policies" | "signals";

export interface OverlayArcPickInfo {
  /** Stable deterministic corridor ID (e.g. `trade|agent_4|castle|bread`). */
  id: string;
  kind: OverlayCorridorKind;
  fromSeat: string;
  toSeat: string;
  fromName: string;
  toName: string;
  /** Commodity name for Trade corridors. */
  good?: string;
  /** Channel subtype for Policies (`action` | `import` | `signal`) or Signals (`signal` | `import` | `order` | `trader` | `market`). */
  channel?: string;
  /** Aggregate daily volume (Trade units) or edge weight (Policies/Signals). */
  volume: number;
  /** True when corridor is predominantly policy-driven or fired today. */
  policyDriven: boolean;
  policyVolume?: number;
  handVolume?: number;
  broken?: boolean;
  /** Number of trips / policies / links bundled into this corridor. */
  count: number;
  /** Corridor RGB hex (`0xRRGGBB`) for UI swatch styling. */
  colorHex: number;
  /** World-space apex anchor for steady callout projection. */
  worldAnchor: { x: number; y: number; z: number };
  /** Concise human-readable metric readout (e.g. `18.4k Bread · Policy-driven`). */
  summary: string;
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
  isArc?: boolean;
  corridorId?: string;
  secondary?: boolean;
  lumScale?: number;
  fromSeat?: string;
  toSeat?: string;
}

interface OverlayArrow {
  x: number;
  y: number;
  z: number;
  roadY: number;
  routeIdx: number;
  slot: number;
  isArc: boolean;
  angle: number;
  tanX?: number;
  tanY?: number;
  tanZ?: number;
  scale: number;
  colorHex: number;
  corridorId?: string;
}

export interface ActiveCartSnapshot {
  id: string;
  kind: "cart" | "rider";
  runtimeId: number;
  daySpawned: number;
  good: string;
  cartLevel?: number;
  t: number;
  fromSeat: string;
  toSeat: string;
  worldX: number;
  worldZ: number;
  waitSec: number;
}

/** Shared Follow-mode focus seat synced directly to active trade pipeline renderers (dims unrelated routes in Follow POV). */
let activeFollowFocusSeat: string | null = null;
const followFocusListeners = new Set<(seat: string | null) => void>();

export function setFollowFocusSeat(seat: string | null): void {
  const next = seat ?? null;
  if (activeFollowFocusSeat === next) return;
  activeFollowFocusSeat = next;
  for (const fn of followFocusListeners) {
    try {
      fn(next);
    } catch {
      /* ignore listener errors */
    }
  }
}

export interface MotionInkOverlayBridge {
  onOverlayState?: (
    state: ObservatoryState,
    view: InfoView,
    graph: CityRoadGraph | null,
    frame: ResearchDayFrame | null,
  ) => void;
  pickOverlayArc?: (ray: Ray) => OverlayArcPickInfo | null;
  setHoveredOverlayArc?: (id: string | null) => boolean;
  getHoveredOverlayArc?: () => OverlayArcPickInfo | null;
  getPickableOverlayArcCount?: () => number;
  getSignalsEdgeCounts?: () => { total: number; drawn: number };
}

export const CONVOY_NAMES = {
  packMule: "Handcart",
  oxCart: "Ox Cart",
  freightWagon: "Wagon",
  tradeConvoy: "Trade Convoy",
  imperialCaravan: "Imperial Caravan",
} as const;

export interface PickedCartInfo {
  id: string;
  kind: "cart" | "rider";
  role: string;
  label: string;
  homeRole: string;
  targetRole: string;
  cargoGood: string | null;
  agentSeat: string | null;
  worldPos: [number, number, number];
}

function inferTripRoles(good: string | null | undefined, fallbackHome: string, fallbackTarget: string): [string, string] {
  const g = (good ?? "").toLowerCase();
  if (g.includes("grain") || g.includes("wheat")) return ["farm", "granary"];
  if (g.includes("bread")) return ["bakery", "granary"];
  if (g.includes("brick") || g.includes("clay")) return ["kiln", "warehouse"];
  if (g.includes("timber") || g.includes("wood")) return ["woodlot", "warehouse"];
  if (g.includes("cloth") || g.includes("flax")) return ["weavery", "warehouse"];
  if (g.includes("wine") || g.includes("grape")) return ["winery", "market"];
  return [fallbackHome, fallbackTarget];
}

export interface CityMotionAndOverlays {
  prepareRoads(graph:CityRoadGraph,frame:ResearchDayFrame):Promise<void>;
  group: Group;
  getAvenueLights(): readonly import("./road-mesh").AvenueLight[] | undefined;
  setInkOverlayBridge?(bridge: MotionInkOverlayBridge | null): void;
  rebuild(
    graph: CityRoadGraph,
    frame: ResearchDayFrame,
    state: ObservatoryState,
    buildingAnchors?: readonly EconomicBuildingAnchor[],
    resetTraffic?: boolean,
  ): void;
  updateOverlay(state: ObservatoryState, viewOverride?: InfoView): void;
  setOverlayVisible(visible: boolean): void;
  setStageFlows?(flows: StageFlowConfig, opacities?: Partial<StageFlowOpacities>): void;
  setStageFlowOpacities?(opacities: Partial<StageFlowOpacities>): void;
  getStageFlowOpacities?(): Readonly<StageFlowOpacities>;
  setRenderTier?(tier: "interactive" | "studio" | "cinema_4k"): void;
  setFocusSeats?(seats: ReadonlySet<string> | null, dimOpacity?: number): void;
  setHideHud(hidden: boolean): void;
  setAnalysisTrafficHidden(hidden: boolean): void;
  setStreetActivity(walkers:boolean,carts:boolean):void;
  setHoveredHex(graph: CityRoadGraph | null, hexId: string | null): void;
  setLodAltitude(altitude: number): void;
  setMachineEraVisual(visual: MachineEraVisualState): void;
  setMachineMode?(active: boolean): void;
  setDuskBoost?(amount: number): void;
  triggerPolicyFirePulse?(target: string | PolicyFirePulseTarget, opts?: PolicyFirePulseOptions): number;
  setRoadAppearance(
    appearance: RoadAppearanceId,
    styleId?: ArchitecturalStyleId,
    levelOverride?: number | null,
  ): void;
  setLevelPreviewOverride(level: number | null): void;
  animate(dtSec: number, playing: boolean, speed: number): void;
  pickCart(ray: Ray): string | null;
  pickCartAt?(ray: Ray): { dist: number; hit: PickedCartInfo } | null;
  pickWalkerAt?(ray: Ray): { dist: number; hit: PickedWalkerInfo } | null;
  pickOverlayArc(ray: Ray): OverlayArcPickInfo | null;
  setHoveredOverlayArc(id: string | null): boolean;
  getHoveredOverlayArc(): OverlayArcPickInfo | null;
  getPickableOverlayArcCount(): number;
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
  journeyTarget(id: string, out?: { x: number; z: number; progress: number; queued: boolean }): { x: number; z: number; progress: number; queued: boolean } | null;
  getActiveWalkers(): ActiveWalkerSnapshot[];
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

  // ---------------------------------------------------------------- 2. 10-Level Evolving Sumer-Steampunk Cart Fleet (`L1 → L10`) + Rising Steam Puffs + Gift Couriers + 4 Tiered Walkers!
  const assetsAny = assets as
    | (AssetRegistry &
        Partial<Record<CartCargoKind, AssetBundle>> &
        Partial<Record<WalkerTierKind, AssetBundle>> & {
          walkerHorseRider?: AssetBundle;
        })
    | undefined;
  const matsExt = mats as ObservatoryMaterials & {
    roadRailMat?: Material;
    setRoadAppearance?: (appearance: ConcreteRoadAppearanceId) => void;
  };

  const leveledCartSet: LeveledCartSet = buildLeveledCartSet();
  const cartMetalMat = new MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.36,
    metalness: 0.58,
    ...(mats.envMap ? { envMap: mats.envMap } : {}),
    envMapIntensity: 0.85,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  mats.registerEnvMaterial?.(cartMetalMat);
  const cartCargoMat = new MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.04,
    ...(mats.envMap ? { envMap: mats.envMap } : {}),
    envMapIntensity: 0.40,
  });
  mats.registerEnvMaterial?.(cartCargoMat);
  const cartEmissiveMat = new MeshBasicMaterial({
    color: 0xffffff,
    vertexColors: true,
    toneMapped: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  interface RomanConvoyGeo {
  body: BufferGeometry;
  metal: BufferGeometry;
  wheelAxles: Array<{ z: number; halfTrack: number; radius: number; thick: number }>;
  cargoY: number;
  cargoZ: number;
}

function convoyLabelForLevel(level: number): string {
  if (level <= 2) return CONVOY_NAMES.packMule;
  if (level <= 4) return CONVOY_NAMES.oxCart;
  if (level <= 6) return CONVOY_NAMES.freightWagon;
  if (level <= 8) return CONVOY_NAMES.tradeConvoy;
  return CONVOY_NAMES.imperialCaravan;
}

interface LeveledCartPool {
    level: number;
    body: InstancedMesh;
    metal: InstancedMesh;
    mount: Matrix4;
    emissive: InstancedMesh | null;
    gait: InstancedBufferAttribute;
    steampunkBody: BufferGeometry | null;
    steampunkMetal: BufferGeometry | null;
    steampunkMount: Matrix4 | null;
    steampunkBuilt: boolean;
  }
  const CART_SHADOW_SCALES: readonly (readonly [number, number])[] = [
    [1.25, 2.25], [1.45, 2.75], [1.50, 2.95], [1.56, 3.05], [1.60, 3.15],
    [1.62, 3.20], [1.66, 3.35], [1.72, 3.45], [1.68, 3.60], [1.72, 3.85],
  ];

  const _white = new Color(0xffffff);
  const _fallbackLampOffset = new Vector3(0, 1.35, 0.85);
  const _convoyBodyCol = new Color();
  const _convoyMetalCol = new Color();
  const _convoyEmissiveCol = new Color();
  // Slightly lifted lapis tint for 3D albedo multiplication so cedar/linen textures stay luminous & readable.
  const _monumentBodyTint = new Color(0x6e90cf);
  const _majorBodyTint = new Color(ERIDU_DAWN_GOLD_SOFT_HEX);
  const _grandMetalTint = new Color(ERIDU_DAWN_GOLD_HEX);
  const _majorEmissiveTint = new Color(0xffe0a3);
  const _monumentEmissiveTint = new Color(0xffd888);

  const leveledCartPools: LeveledCartPool[] = [];
  const romanConvoys: RomanConvoyGeo[] = [];
  for (let lvl = 1; lvl <= MAX_CART_LEVEL; lvl++) romanConvoys.push(buildClassicRomanConvoy(lvl, "rolling"));
  const isClassicStyle = () => activeRoadAppearance !== "lapis_tramway";
  // Clean matte vertex-color materials for Classic Roman convoys & mounted couriers (#935 #1):
  // zero brick/ashlar PBR mortar maps bleeding onto oxen, horses, linen canopies, crates, or cloaks!
  const classicCartBodyMat = applyDraftGaitShader(new MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.84,
    metalness: 0.04,
  }));
  const classicRiderRoofMat = applyDraftGaitShader(new MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.02,
  }));
  const loads = new Map<Freight,InstancedMesh>();
  const loadMatrix = new Matrix4();
  // The imperial wagon has an exposed rear chest. Smaller Roman carts already
  // carry sculpted sacks and amphorae or have an enclosed linen canopy.
  const rearChest = new Matrix4().makeScale(0.94, 1, 0.94).setPosition(0, 0.98, -2.61);
  function loadFor(good:string) {
    const kind = freightFor(good);
    let load=loads.get(kind);
    if(!load) {
      load=new InstancedMesh(makeFreight(kind),cartCargoMat,MAX_CARTS);
      load.name="LeveledCart · "+kind;
      load.count=0;
      load.visible=false;
      load.instanceMatrix.setUsage(DynamicDrawUsage);
      load.frustumCulled=false;
      load.receiveShadow=true;
      group.add(load);
      loads.set(kind,load);
    }
    return load;
  }
  for (let lvl = 1; lvl <= MAX_CART_LEVEL; lvl++) {
    const rc = romanConvoys[lvl - 1]!;
    // GL-4: Boot directly with Classic Roman convoy meshes; Steampunk tiers construct lazily only on lapis_tramway.
    const bodyGait = new InstancedBufferAttribute(new Float32Array(MAX_CARTS * 2), 2);
    bodyGait.setUsage(DynamicDrawUsage);
    rc.body.setAttribute("aGait", bodyGait);
    const body = new InstancedMesh(rc.body, classicCartBodyMat, MAX_CARTS);
    body.name = `LeveledCartL${lvl}Body`;
    body.instanceMatrix.setUsage(DynamicDrawUsage);
    body.castShadow = false;
    body.receiveShadow = true;
    body.count = 0;
    body.visible = false;
    body.frustumCulled = false;
    for (let j = 0; j < MAX_CARTS; j++) body.setColorAt(j, _white);
    if (body.instanceColor) body.instanceColor.needsUpdate = true;
    group.add(body);

    const metal = new InstancedMesh(rc.metal, cartMetalMat, MAX_CARTS);
    metal.name = `LeveledCartL${lvl}Metal`;
    metal.instanceMatrix.setUsage(DynamicDrawUsage);
    metal.castShadow = false;
    metal.receiveShadow = true;
    metal.count = 0;
    metal.visible = false;
    metal.frustumCulled = false;
    for (let j = 0; j < MAX_CARTS; j++) metal.setColorAt(j, _white);
    if (metal.instanceColor) metal.instanceColor.needsUpdate = true;
    group.add(metal);

    const initMount = new Matrix4().makeTranslation(0, rc.cargoY, rc.cargoZ);
    leveledCartPools.push({
      level: lvl,
      body,
      metal,
      mount: initMount,
      emissive: null,
      gait: bodyGait,
      steampunkBody: null,
      steampunkMetal: null,
      steampunkMount: null,
      steampunkBuilt: false,
    });
  }
  const ensureSteampunkPool = (lvlIdx: number): LeveledCartPool => {
    const pool = leveledCartPools[lvlIdx]!;
    if (pool.steampunkBuilt) return pool;
    pool.steampunkBuilt = true;
    const asset = leveledCartSet.get(pool.level);
    pool.steampunkBody = asset.body;
    pool.steampunkMetal = asset.metal;
    pool.steampunkMount = cargoMount(asset.cargo);
    if (asset.emissive) {
      const emissive = new InstancedMesh(asset.emissive, cartEmissiveMat, MAX_CARTS);
      emissive.name = `LeveledCartL${pool.level}Emissive`;
      emissive.instanceMatrix.setUsage(DynamicDrawUsage);
      emissive.castShadow = false;
      emissive.receiveShadow = false;
      emissive.count = 0;
      emissive.visible = false;
      emissive.frustumCulled = false;
      for (let j = 0; j < MAX_CARTS; j++) emissive.setColorAt(j, _white);
      if (emissive.instanceColor) emissive.instanceColor.needsUpdate = true;
      group.add(emissive);
      pool.emissive = emissive;
    }
    return pool;
  };

  // 1-draw-call distance-synced spinning spoked wheels across ALL visible leveled carts AND racing chariots!
  const MAX_WHEEL_SPOKES = MAX_CARTS * 8 + 4 * 2;
  const wheelSpokeGeo = makeWheel();
  const wheelSpokeMat = new MeshStandardMaterial({
    vertexColors: true,
    color: 0xffffff,
    roughness: 0.44,
    metalness: 0.42,
    ...(mats.envMap ? { envMap: mats.envMap } : {}),
    envMapIntensity: 0.72,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  mats.registerEnvMaterial?.(wheelSpokeMat);
  const wheelSpokeMesh = new InstancedMesh(wheelSpokeGeo, wheelSpokeMat, MAX_WHEEL_SPOKES);
  distantModel(wheelSpokeMesh,makeWheel(true));
  wheelSpokeMesh.name = "LeveledCartSpinningWheels";
  wheelSpokeMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  wheelSpokeMesh.castShadow = false;
  wheelSpokeMesh.receiveShadow = true;
  wheelSpokeMesh.count = 0;
  wheelSpokeMesh.visible = false;
  wheelSpokeMesh.frustumCulled = false;
  for (let j = 0; j < MAX_WHEEL_SPOKES; j++) wheelSpokeMesh.setColorAt(j, _white);
  if (wheelSpokeMesh.instanceColor) wheelSpokeMesh.instanceColor.needsUpdate = true;
  group.add(wheelSpokeMesh);

  // Airy radial-feathered translucent warm-ivory steam wisp billboards trailing L6–L10 steam-carriages & trams (1 draw call, ZERO snowballs!)
  const MAX_STEAM_PUFFS = 420;
  const steamQuadGeo = new PlaneGeometry(1, 1);
  const steamPuffGeo = new InstancedBufferGeometry();
  steamPuffGeo.index = steamQuadGeo.index;
  steamPuffGeo.setAttribute("position", steamQuadGeo.getAttribute("position"));
  steamPuffGeo.setAttribute("uv", steamQuadGeo.getAttribute("uv"));
  const steamPuffPosAttr = new InstancedBufferAttribute(new Float32Array(MAX_STEAM_PUFFS * 3), 3);
  steamPuffPosAttr.setUsage(DynamicDrawUsage);
  const steamPuffParamAttr = new InstancedBufferAttribute(new Float32Array(MAX_STEAM_PUFFS * 4), 4);
  steamPuffParamAttr.setUsage(DynamicDrawUsage);
  steamPuffGeo.setAttribute("aPuffPos", steamPuffPosAttr);
  steamPuffGeo.setAttribute("aPuffParams", steamPuffParamAttr);
  steamPuffGeo.instanceCount = 0;
  const steamUniforms = UniformsUtils.merge([UniformsLib.fog]);
  steamUniforms.uColorTop = { value: new Color(0xfbf4e6) };
  steamUniforms.uColorShade = { value: new Color(0xded0bc) };
  const steamPuffMat = new ShaderMaterial({
    name: "LeveledCartSteamWisps",
    uniforms: steamUniforms,
    vertexShader: STEAM_WISP_VERT,
    fragmentShader: STEAM_WISP_FRAG,
    transparent: true,
    depthWrite: false,
    fog: true,
    side: DoubleSide,
  });
  const steamPuffMesh = new Mesh(steamPuffGeo, steamPuffMat);
  steamPuffMesh.name = "LeveledCartSteamPuffs";
  steamPuffMesh.castShadow = false;
  steamPuffMesh.receiveShadow = false;
  steamPuffMesh.frustumCulled = false;
  steamPuffMesh.matrixAutoUpdate = false;
  steamPuffMesh.renderOrder = 8;
  steamPuffMesh.visible = false;
  group.add(steamPuffMesh);
  void ALL_CART_KINDS;

  // Horseback Gift Courier Pool (`walkerHorseRider` — fast mounted peer-to-peer gift riders tinted per sender + fluttering pennant!)
  const riderBundle = assetsAny?.walkerHorseRider ?? assets?.agentMeeple;
  let giftRiderPool: { body: InstancedMesh; roof: InstancedMesh | null; gait: InstancedBufferAttribute; isDedicated: boolean } | null = null;
  if (riderBundle) {
    const riderGait = new InstancedBufferAttribute(new Float32Array(MAX_GIFT_RIDERS * 2), 2);
    riderGait.setUsage(DynamicDrawUsage);
    if (!riderBundle.body.getAttribute("limb")) {
      riderBundle.body.setAttribute("limb", new BufferAttribute(new Float32Array(riderBundle.body.getAttribute("position").count), 1));
    }
    if (!riderBundle.body.getAttribute("limbPivot")) {
      riderBundle.body.setAttribute("limbPivot", new BufferAttribute(new Float32Array(riderBundle.body.getAttribute("position").count * 2), 2));
    }
    riderBundle.body.setAttribute("aGait", riderGait);
    const rBody = new InstancedMesh(riderBundle.body, classicCartBodyMat, MAX_GIFT_RIDERS);
    if (assetsAny?.walkerHorseRider) {
      const distantCourierGeo = makeDistantCourier();
      distantCourierGeo.setAttribute("aGait", riderGait);
      distantModel(rBody, distantCourierGeo);
    }
    rBody.name="LeveledCart · courier";
    rBody.instanceMatrix.setUsage(DynamicDrawUsage);
    rBody.castShadow = false;
    rBody.receiveShadow = true;
    rBody.count = 0;
    rBody.visible = false;
    rBody.frustumCulled = false;
    // Initialize white body instanceColor ONCE at creation (zero per-frame body color GPU uploads!)
    for (let j = 0; j < MAX_GIFT_RIDERS; j++) rBody.setColorAt(j, _white);
    if (rBody.instanceColor) rBody.instanceColor.needsUpdate = true;
    group.add(rBody);
    let rRoof: InstancedMesh | null = null;
    if (riderBundle.roof) {
      if (!riderBundle.roof.getAttribute("limb")) {
        riderBundle.roof.setAttribute("limb", new BufferAttribute(new Float32Array(riderBundle.roof.getAttribute("position").count), 1));
      }
      if (!riderBundle.roof.getAttribute("limbPivot")) {
        riderBundle.roof.setAttribute("limbPivot", new BufferAttribute(new Float32Array(riderBundle.roof.getAttribute("position").count * 2), 2));
      }
      riderBundle.roof.setAttribute("aGait", riderGait);
      rRoof = new InstancedMesh(riderBundle.roof, classicRiderRoofMat, MAX_GIFT_RIDERS);
      rRoof.name="LeveledCart · pennant";
      rRoof.instanceMatrix.setUsage(DynamicDrawUsage);
      rRoof.castShadow = false;
      rRoof.receiveShadow = true;
      rRoof.count = 0;
      rRoof.visible = false;
      rRoof.frustumCulled = false;
      group.add(rRoof);
    }
    giftRiderPool = { body: rBody, roof: rRoof, gait: riderGait, isDedicated: Boolean(assetsAny?.walkerHorseRider) };
  }

  // Fluttering silk courier pennant pool (1 draw call tinted per sender agent!)
  const riderPennantGeo = buildCourierPennantGeo();
  const riderPennantMat = new MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.72,
    metalness: 0.04,
    side: DoubleSide,
  });
  const riderPennantMesh = new InstancedMesh(riderPennantGeo, riderPennantMat, MAX_GIFT_RIDERS);
  riderPennantMesh.name = "CourierFlutterPennants";
  riderPennantMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  riderPennantMesh.castShadow = false;
  riderPennantMesh.receiveShadow = true;
  riderPennantMesh.count = 0;
  riderPennantMesh.frustumCulled = false;
  for (let j = 0; j < MAX_GIFT_RIDERS; j++) riderPennantMesh.setColorAt(j, _white);
  if (riderPennantMesh.instanceColor) riderPennantMesh.instanceColor.needsUpdate = true;
  group.add(riderPennantMesh);

  // 1 Single Instanced Soft Radial-Feathered Warm-Umber Contact-Shadow Pool tracking cleanly beneath EVERY visible cart, rider & walker!
  const MAX_CONTACT_SHADOWS = MAX_CARTS * 9 + MAX_GIFT_RIDERS + MAX_WALKERS;
  const contactShadowTex = makeCartContactShadowTex();
  const contactShadowGeo = new PlaneGeometry(1.18, 1.18);
  contactShadowGeo.rotateX(-Math.PI * 0.5);
  const contactShadowMat = new MeshBasicMaterial({
    color: 0x261f1a,
    ...(contactShadowTex ? { map: contactShadowTex } : {}),
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const contactShadowMesh = new InstancedMesh(contactShadowGeo, contactShadowMat, MAX_CONTACT_SHADOWS);
  contactShadowMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  contactShadowMesh.count = 0;
  contactShadowMesh.frustumCulled = false;
  contactShadowMesh.renderOrder = 3;
  group.add(contactShadowMesh);

  // Match the quay rig while keeping the economic route and door stops.
  const pedestrians = createPorters();
  group.add(pedestrians.group);
  // Set E R2 (#952): 6 Monument Specialist Walkers orbiting live unlocked Monuments & Wonders
  const monumentWalkers = createMonumentWalkers();
  group.add(monumentWalkers.group);
  const MONUMENT_WALKER_LABELS: Record<MonumentWalkerRole, string> = {
    priest: "Priest",
    actor: "Actor",
    gladiator: "Gladiator",
    bath_attendant: "Bath Attendant",
    senator: "Senator",
    sea_captain: "Sea Captain",
  };
  interface MonumentOrbitSite {
    id: string;
    role: MonumentWalkerRole;
    name: string;
    x: number;
    z: number;
    rx: number;
    rz: number;
    halfW: number;
    halfD: number;
    y: number;
  }
  interface MonumentWalkerState {
    id: string;
    role: MonumentWalkerRole;
    label: string;
    siteName: string;
    targetName: string;
    x: number;
    y: number;
    z: number;
    yaw: number;
    speed: number;
    walkSpeed: number;
    phase: number;
    path: Point2D[];
    pathLen: number;
    t: number;
    dir: 1 | -1;
    pauseTimer: number;
    stepCount: number;
  }
  const monumentSites: MonumentOrbitSite[] = [];
  const monumentWalkerStates: MonumentWalkerState[] = [];
  let monumentClockSec = 0;

  function monumentHash(seed: string): number {
    let h = 2166136261;
    for (let i = 0; i < seed.length; i++) {
      h ^= seed.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  /**
   * Snap a monument/Citadel landmark strictly onto its closest paved road sidewalk and build a
   * real connected multi-block sidewalk patrol path (ZERO off-road chords, ZERO building clipping!).
   */
  function buildMonumentSidewalkPath(
    ms: MonumentOrbitSite,
    graph: CityRoadGraph,
    segments: CityRoadGraph["roadSegments"],
    seed: number,
  ): Point2D[] | null {
    if (segments.length === 0 || walkerAdj.size === 0) return null;
    let bestSegIdx = -1;
    let bestDistSq = 64 * 64;
    let bestPx = ms.x;
    let bestPz = ms.z;
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i]!;
      if (seg.tier === "lane" || seg.bridge !== null || seg.length < 3.0) continue;
      if (!walkerAdj.has(seg.u) || !walkerAdj.has(seg.v)) continue;
      const nu = graph.roadNodes[seg.u];
      const nv = graph.roadNodes[seg.v];
      if (!nu || !nv) continue;
      const dx = nv.x - nu.x;
      const dz = nv.z - nu.z;
      const lenSq = dx * dx + dz * dz;
      if (lenSq < 1e-4) continue;
      const t = Math.max(0.08, Math.min(0.92, ((ms.x - nu.x) * dx + (ms.z - nu.z) * dz) / lenSq));
      const px = nu.x + dx * t;
      const pz = nu.z + dz * t;
      const dSq = (ms.x - px) * (ms.x - px) + (ms.z - pz) * (ms.z - pz);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestSegIdx = i;
        bestPx = px;
        bestPz = pz;
      }
    }
    if (bestSegIdx < 0) return null;
    const seg = segments[bestSegIdx]!;
    const nu = graph.roadNodes[seg.u]!;
    const nv = graph.roadNodes[seg.v]!;
    const sdx = nv.x - nu.x;
    const sdz = nv.z - nu.z;
    const slen = Math.hypot(sdx, sdz) || 1;
    const nx = -sdz / slen;
    const nz = sdx / slen;
    const sideSign: 1 | -1 = (ms.x - bestPx) * nx + (ms.z - bestPz) * nz >= 0 ? 1 : -1;
    const curbOff = seg.width * 0.5 + (seg.tier === "highway" ? 0.43 : seg.tier === "avenue" ? 0.36 : 0.30);
    const curbX = bestPx + nx * curbOff * sideSign;
    const curbZ = bestPz + nz * curbOff * sideSign;

    const duSq = (curbX - nu.x) * (curbX - nu.x) + (curbZ - nu.z) * (curbZ - nu.z);
    const dvSq = (curbX - nv.x) * (curbX - nv.x) + (curbZ - nv.z) * (curbZ - nv.z);
    const startNodeId = (seed & 1) === 0 ? (duSq <= dvSq ? seg.u : seg.v) : (duSq <= dvSq ? seg.v : seg.u);
    const prevNodeId = startNodeId === seg.u ? seg.v : seg.u;
    const route = buildSidewalkWalkRoute(graph, startNodeId, prevNodeId, 3, sideSign, seed, { x: curbX, z: curbZ });
    if (route && route.path.length >= 2 && route.pathLen >= 4.0) {
      return route.path;
    }
    // Clean single-block sidewalk patrol along the monument's closest road segment.
    const ax = nu.x + (sdx / slen) * Math.min(1.0, slen * 0.12) + nx * curbOff * sideSign;
    const az = nu.z + (sdz / slen) * Math.min(1.0, slen * 0.12) + nz * curbOff * sideSign;
    const bx = nv.x - (sdx / slen) * Math.min(1.0, slen * 0.12) + nx * curbOff * sideSign;
    const bz = nv.z - (sdz / slen) * Math.min(1.0, slen * 0.12) + nz * curbOff * sideSign;
    return [{ x: ax, z: az }, { x: bx, z: bz }];
  }

  function rebuildMonumentWalkerStates(
    graph: CityRoadGraph,
    segments: CityRoadGraph["roadSegments"],
  ) {
    monumentWalkerStates.length = 0;
    const specCap = Math.min(monumentSites.length, 16);
    for (let si = 0; si < specCap; si++) {
      const ms = monumentSites[si]!;
      const label = MONUMENT_WALKER_LABELS[ms.role];
      const countHere = 2;
      for (let k = 0; k < countHere; k++) {
        const seed = monumentHash(`${ms.id}-${k}`);
        const path = buildMonumentSidewalkPath(ms, graph, segments, seed);
        if (!path || path.length < 2) continue;
        const pathLen = polylineLength(path);
        if (!Number.isFinite(pathLen) || pathLen < 2.0) continue;
        const initT = k === 0 ? 0.12 : 0.62;
        const dir: 1 | -1 = k === 0 ? 1 : -1;
        const sample = samplePolyline(path, initT);
        const startPause = k === 0 ? 0 : 1.0 + ((seed >> 4) % 18) * 0.1;
        monumentWalkerStates.push({
          id: `monument-walker-${ms.id}-${k}`,
          role: ms.role,
          label,
          siteName: ms.name,
          targetName: ms.name,
          x: sample.x,
          y: ms.y,
          z: sample.z,
          yaw: dir > 0 ? sample.yaw : sample.yaw + Math.PI,
          speed: startPause > 0 ? 0 : 1.0,
          walkSpeed: 1.12 + ((seed >> 8) % 7) * 0.05,
          phase: ((seed >> 3) % 100) * 0.1,
          path,
          pathLen,
          t: initT,
          dir,
          pauseTimer: startPause,
          stepCount: k,
        });
      }
    }
  }

  function stepMonumentWalkers(dt: number) {
    for (let i = 0; i < monumentWalkerStates.length; i++) {
      const st = monumentWalkerStates[i]!;
      if (st.path.length < 2 || st.pathLen <= 0.1) continue;
      if (st.pauseTimer > 0) {
        st.pauseTimer = Math.max(0, st.pauseTimer - dt);
        st.speed = 0;
        continue;
      }
      const stepDist = st.walkSpeed * dt;
      const dtParam = stepDist / st.pathLen;
      let nextT = st.t + dtParam * st.dir;
      if (nextT >= 1.0 || nextT <= 0.0) {
        nextT = nextT >= 1.0 ? 1.0 : 0.0;
        st.t = nextT;
        st.dir = st.dir === 1 ? -1 : 1;
        st.stepCount++;
        const h = (st.stepCount * 73 + i * 31) % 22;
        st.pauseTimer = 1.4 + h * 0.1;
        const endSample = samplePolyline(st.path, st.t);
        st.x = endSample.x;
        st.z = endSample.z;
        st.speed = 0;
        continue;
      }
      st.t = nextT;
      const sample = samplePolyline(st.path, st.t);
      st.x = sample.x;
      st.z = sample.z;
      st.yaw = st.dir > 0 ? sample.yaw : sample.yaw + Math.PI;
      st.phase += stepDist * 1.15;
      st.speed = 1.0;
    }
  }

  function streetWalkerPickMeta(w: ActiveWalker, i: number) {
    const roleIdx = w.kind === "walkerNoble" ? 2 : w.kind === "walkerScholar" ? 5 :
      w.kind === "walkerArtisan" ? 1 : i % 3 === 0 ? 3 : 0;
    const wRole: PickedWalkerInfo["role"] =
      w.kind === "walkerNoble" ? "rich_politician"
        : w.kind === "walkerScholar" ? "city_guard"
          : w.kind === "walkerArtisan" || i % 3 === 0 ? "porter"
            : "citizen";
    const wLabel = WALKER_ROLE_NAMES[wRole];
    const cargoGood = wRole === "porter"
      ? (w.fromRole === "kiln" || w.fromRole === "clayPit" ? "bricks" : w.fromRole === "farm" ? "grain" : w.fromRole === "bakery" ? "bread" : "goods")
      : null;
    return {
      roleIdx,
      id: `walker-${i}-${w.fromBuildingId}`,
      role: wRole,
      label: wLabel,
      homeRole: w.fromRole || "house",
      targetRole: w.toRole || "market",
      cargoGood,
      agentSeat: w.seat ?? null,
    };
  }
  // Set E R2 (#952): 2-Wheeled Racing Chariot circling Hippodrome (if unlocked) or Citadel Forum!
  const MAX_CHARIOTS = 4;
  const romanChariot = buildRomanChariot("rolling");
  const chariotGait = new InstancedBufferAttribute(new Float32Array(MAX_CHARIOTS * 2), 2);
  chariotGait.setUsage(DynamicDrawUsage);
  romanChariot.body.setAttribute("aGait", chariotGait);
  const chariotBodyMesh = new InstancedMesh(romanChariot.body, classicCartBodyMat, MAX_CHARIOTS);
  chariotBodyMesh.name = "RomanRacingChariotsBody";
  chariotBodyMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  chariotBodyMesh.castShadow = false;
  chariotBodyMesh.receiveShadow = true;
  chariotBodyMesh.frustumCulled = false;
  chariotBodyMesh.count = 0;
  chariotBodyMesh.visible = false;
  for (let j = 0; j < MAX_CHARIOTS; j++) chariotBodyMesh.setColorAt(j, _white);
  if (chariotBodyMesh.instanceColor) chariotBodyMesh.instanceColor.needsUpdate = true;
  group.add(chariotBodyMesh);
  const chariotMetalMesh = new InstancedMesh(romanChariot.metal, cartMetalMat, MAX_CHARIOTS);
  chariotMetalMesh.name = "RomanRacingChariotsMetal";
  chariotMetalMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  chariotMetalMesh.castShadow = false;
  chariotMetalMesh.receiveShadow = true;
  chariotMetalMesh.frustumCulled = false;
  chariotMetalMesh.count = 0;
  chariotMetalMesh.visible = false;
  for (let j = 0; j < MAX_CHARIOTS; j++) chariotMetalMesh.setColorAt(j, _white);
  if (chariotMetalMesh.instanceColor) chariotMetalMesh.instanceColor.needsUpdate = true;
  group.add(chariotMetalMesh);
  const chariotStates: Array<{ id: string; x: number; y: number; z: number; yaw: number; siteName: string; visible: boolean }> = [];
  let chariotTrackSite: { name: string; x: number; z: number; rx: number; rz: number; yaw: number } | null = null;
  let walkersEnabled = true, cartsEnabled = true;

  // ---------------------------------------------------------------- 3. Crisp Translucent Vector Overlays (C2-NP-1, 100% Zero Z-Fighting!)
  const vectorSegMat = new MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.84,
    depthWrite: false,
    toneMapped: false,
    side: DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const vectorArrowMat = new MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
    toneMapped: false,
    side: DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -5,
    polygonOffsetUnits: -5,
  });
  // Single-sheet flat ribbon plane in XZ (`+X` length, `±Z` tapered width, `+Y` normal) -> true 0.84 single-pass translucency!
  const segGeo = new PlaneGeometry(1.0, 1.0);
  segGeo.rotateX(-Math.PI / 2);
  const segMesh = new InstancedMesh(segGeo, vectorSegMat, MAX_OVERLAY_SEGS);
  segMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  let overlayDesiredVisible = false;
  segMesh.count = 0;
  segMesh.frustumCulled = false;
  segMesh.renderOrder = 10;
  group.add(segMesh);

  const arrowGeo = makeChevronGeo();
  const arrowMesh = new InstancedMesh(arrowGeo, vectorArrowMat, MAX_OVERLAY_ARROWS);
  arrowMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  arrowMesh.count = 0;
  arrowMesh.frustumCulled = false;
  arrowMesh.renderOrder = 13;
  group.add(arrowMesh);

  const tradePipelines = createTradePipelineRenderer();
  group.add(tradePipelines.group);

  const coverageGeo = new BoxGeometry(36.0, 0.04, 30.0);
  coverageGeo.translate(0, 0.02, 0);
  const coverageMesh = new InstancedMesh(coverageGeo, mats.signalCoverageMat, MAX_COVERAGE);
  coverageMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  coverageMesh.count = 0;
  coverageMesh.visible = false;
  coverageMesh.frustumCulled = false;
  coverageMesh.renderOrder = 6;

  const brokenGeo = new CylinderGeometry(0.0, 1.8, 4.2, 4).translate(0, 6.2, 0);
  const brokenMesh = new InstancedMesh(brokenGeo, mats.signalBrokenMat, MAX_COVERAGE);
  brokenMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  brokenMesh.count = 0;
  brokenMesh.visible = false;
  brokenMesh.frustumCulled = false;
  brokenMesh.renderOrder = 12;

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
  zoneRingMesh.renderOrder = 11;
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
  sourceDiscMesh.renderOrder = 11;
  group.add(sourceDiscMesh);

  // 3. Solid Vertical Emitter Pins (`FROM` / Source pins!)
  const MAX_BEACON_PINS = 160;
  const beaconPinGeo = new CylinderGeometry(0.36, 0.64, 1.0, 10);
  beaconPinGeo.translate(0, 0.5, 0);
  const matAny = mats as ObservatoryMaterials & { agentGlowMat?: Material };
  const beaconPinMat = matAny.agentGlowMat ?? vectorSegMat;
  const beaconPinMesh = new InstancedMesh(beaconPinGeo, beaconPinMat, MAX_BEACON_PINS);
  beaconPinMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  beaconPinMesh.count = 0;
  beaconPinMesh.frustumCulled = false;
  beaconPinMesh.renderOrder = 13;
  group.add(beaconPinMesh);

  // 4. Unified Architectural Obelisk Spire (`Self-Signal HQ Beacon`) — compound geometry (plinth + shaft + apex diamond) in 1 draw call!
  const MAX_SELF_DIAMONDS = 140;
  const selfDiamondGeo = new OctahedronGeometry(0.1, 0);
  const selfDiamondMesh = new InstancedMesh(selfDiamondGeo, beaconPinMat, 1);
  selfDiamondMesh.count = 0;
  selfDiamondMesh.visible = false;
  selfDiamondMesh.frustumCulled = false;

  // Build single merged compound obelisk geometry: square plinth + slender 4-sided shaft + crowned apex diamond
  // Proportioned so scaling Y to `totalH` (15..27u) keeps plinth & diamond crisp and towering ABOVE district rooftops!
  const ensureNonIndexed = (g: BufferGeometry): BufferGeometry => {
    const out = g.index ? g.toNonIndexed() : g.clone();
    g.dispose();
    return out;
  };
  const obPlinth = ensureNonIndexed(new BoxGeometry(2.4, 0.07, 2.4).translate(0, 0.035, 0));
  const obShaft = ensureNonIndexed(new CylinderGeometry(0.28, 0.56, 0.84, 4).translate(0, 0.48, 0).rotateY(Math.PI / 4));
  const obApex = ensureNonIndexed(new OctahedronGeometry(0.95, 0).scale(1.0, 0.14, 1.0).translate(0, 0.96, 0));
  const selfObeliskGeo = mergeGeometries([obPlinth, obShaft, obApex], false) ?? new CylinderGeometry(0.28, 0.58, 1.0, 4).translate(0, 0.5, 0);
  obPlinth.dispose();
  obShaft.dispose();
  obApex.dispose();
  const selfObeliskMat = new MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.86,
    depthWrite: false,
    toneMapped: false,
  });
  const selfObeliskMesh = new InstancedMesh(selfObeliskGeo, selfObeliskMat, MAX_SELF_DIAMONDS);
  selfObeliskMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  selfObeliskMesh.count = 0;
  selfObeliskMesh.visible = false;
  selfObeliskMesh.frustumCulled = false;
  selfObeliskMesh.renderOrder = 13;

  // Shared Ring InstancedMesh (deleted from scene — replaced by Canvas2D ink overlay §2.2)
  const MAX_SHARED_RINGS = 420;
  const selfCollarRingGeo = new RingGeometry(0.76, 1.24, 20);
  selfCollarRingGeo.rotateX(-Math.PI / 2);
  const selfCollarRingMat = new MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.90,
    depthWrite: false,
    toneMapped: false,
    side: DoubleSide,
  });
  const selfCollarRingMesh = new InstancedMesh(selfCollarRingGeo, selfCollarRingMat, MAX_SHARED_RINGS);
  selfCollarRingMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  selfCollarRingMesh.count = 0;
  selfCollarRingMesh.visible = false;
  selfCollarRingMesh.frustumCulled = false;
  selfCollarRingMesh.renderOrder = 14;

  // 5. Signal Channel Endpoint Markers (deleted from scene — replaced by Canvas2D ink overlay §2.2, §5)
  const MAX_SIGNAL_MARKERS = 160;
  const signalDiamondRingGeo = new RingGeometry(3.1, 4.2, 4);
  signalDiamondRingGeo.rotateX(-Math.PI / 2);
  signalDiamondRingGeo.rotateY(Math.PI / 4);
  const signalDiamondRingMesh = new InstancedMesh(signalDiamondRingGeo, zoneRingMat, MAX_SIGNAL_MARKERS);
  signalDiamondRingMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  signalDiamondRingMesh.count = 0;
  signalDiamondRingMesh.visible = false;
  signalDiamondRingMesh.frustumCulled = false;
  signalDiamondRingMesh.renderOrder = 12;

  const signalSquareMarkerGeo = new RingGeometry(2.6, 3.65, 4);
  signalSquareMarkerGeo.rotateX(-Math.PI / 2);
  const signalSquareMarkerMesh = new InstancedMesh(signalSquareMarkerGeo, zoneRingMat, MAX_SIGNAL_MARKERS);
  signalSquareMarkerMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  signalSquareMarkerMesh.count = 0;
  signalSquareMarkerMesh.visible = false;
  signalSquareMarkerMesh.frustumCulled = false;
  signalSquareMarkerMesh.renderOrder = 12;

  const blLeft = ensureNonIndexed(new BoxGeometry(0.45, 2.8, 0.55).translate(-1.35, 1.4, 0));
  const blRight = ensureNonIndexed(new BoxGeometry(0.45, 2.8, 0.55).translate(1.35, 1.4, 0));
  const blTop = ensureNonIndexed(new BoxGeometry(3.3, 0.48, 0.62).translate(0, 2.85, 0));
  const signalBerthBollardGeo = mergeGeometries([blLeft, blRight, blTop], false) ?? new BoxGeometry(3.0, 2.6, 0.6).translate(0, 1.3, 0);
  blLeft.dispose();
  blRight.dispose();
  blTop.dispose();
  const signalBerthBollardMesh = new InstancedMesh(signalBerthBollardGeo, selfObeliskMat, MAX_SIGNAL_MARKERS);
  signalBerthBollardMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  signalBerthBollardMesh.count = 0;
  signalBerthBollardMesh.visible = false;
  signalBerthBollardMesh.frustumCulled = false;
  signalBerthBollardMesh.renderOrder = 13;

  const MAX_SIGNAL_PACKETS = 240;
  const signalSquarePacketGeo = new PlaneGeometry(1.18, 1.18);
  signalSquarePacketGeo.rotateX(-Math.PI / 2);
  const signalSquarePacketMesh = new InstancedMesh(signalSquarePacketGeo, vectorArrowMat, MAX_SIGNAL_PACKETS);
  signalSquarePacketMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  signalSquarePacketMesh.count = 0;
  signalSquarePacketMesh.visible = false;
  signalSquarePacketMesh.frustumCulled = false;
  signalSquarePacketMesh.renderOrder = 14;
  let inkOverlayBridge: MotionInkOverlayBridge | null = null;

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

  // A fine enamel inlay between brass edges, with four compass marks.
  const cartRingMesh = new Mesh(new RingGeometry(2.06,2.38,80).rotateX(-Math.PI/2),new ShaderMaterial({
    transparent:true,depthWrite:false,side:DoubleSide,toneMapped:false,
    vertexShader:`
      varying vec2 plane;
      void main(){
        plane=position.xz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 plane;
      void main(){
        float r=length(plane);
        float spoke=1.-smoothstep(.06,.12,min(abs(plane.x),abs(plane.y)));
        float fillet=smoothstep(.04,.084,abs(r-2.22));
        float alpha=1.-smoothstep(.096,.14,abs(r-2.22));
        gl_FragColor=vec4(mix(vec3(.09,.2,.34),vec3(.99,.78,.39),max(fillet,spoke)),max(spoke,alpha));
      }`
  }));
  cartRingMesh.visible = false;
  cartRingMesh.renderOrder = 15;
  group.add(cartRingMesh);

  // Round 31/32/34/35 (Opus P1-2): Score-Multiplier-Driven Act II Arterial Trade-Flow Conduits & Illuminated Convoy Lanterns!
  const MAX_CONDUIT_SEGS = 360;
  const MAX_CONDUIT_PULSES = 420;
  // GL-4: Compute Steampunk lantern glint anchors lazily (only if lapis_tramway is enabled).
  const convoyLightCache: (Vector3 | null | undefined)[] = new Array(MAX_CART_LEVEL).fill(undefined);
  const getConvoyLight = (lvlIdx: number): Vector3 | null => {
    let cached = convoyLightCache[lvlIdx];
    if (cached !== undefined) return cached;
    const asset = leveledCartSet.get(lvlIdx + 1);
    const pos = asset.emissive?.getAttribute("position");
    if (!pos?.count) {
      convoyLightCache[lvlIdx] = null;
      return null;
    }
    let front = 0;
    for (let i = 1; i < pos.count; i++) if (pos.getZ(i) > pos.getZ(front)) front = i;
    cached = new Vector3().fromBufferAttribute(pos, front);
    convoyLightCache[lvlIdx] = cached;
    return cached;
  };
  const convoyLanternGeo = new PlaneGeometry(1.3,1.3);
  const convoyLanternMat = new MeshBasicMaterial({
    color: 0xffd66b,
    transparent: true,
    opacity: 0.88,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  convoyLanternMat.onBeforeCompile=shader=>{
    shader.vertexShader="varying vec2 vLamp;\n"+shader.vertexShader.replace("#include <project_vertex>",`
      vLamp=uv*2.-1.;
      vec4 mvPosition=modelViewMatrix*instanceMatrix*vec4(0.,0.,0.,1.);
      mvPosition.xy+=position.xy*length(instanceMatrix[0].xyz);
      gl_Position=projectionMatrix*mvPosition;
    `);
    shader.fragmentShader="varying vec2 vLamp;\n"+shader.fragmentShader.replace("#include <opaque_fragment>",`
      float r2=dot(vLamp,vLamp);
      diffuseColor.a*=(.45*exp(-5.*r2)+.55*exp(-44.*r2))*(1.-smoothstep(.2,1.,r2));
      #include <opaque_fragment>
    `);
  };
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
    color: 0xe2875c,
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
    color: 0xe8b85a,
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
  let syncedMotionFade = 1;
  let syncedCrowdScale = 1;
  /** The camera is in a wide overview of the city, where the corridors of Trade draw a little bolder. */
  let tradeOverview = false;
  /**
   * The altitude that softens background corridors. In Trade every corridor is the subject, so they keep two thirds of
   * their color at any height (the renderer greys them by up to 42% above 360 units, here by at most 33%).
   */
  const declutterAltitude = (altitude: number) => (conduitView === "trade" ? Math.min(altitude, TRADE_DECLUTTER_CEILING) : altitude);
  let lastWalkerMaskKey = "";
  let analysisHideTraffic = false;
  let lastVisVehicles: boolean | null = null;
  let lastVisWalkers: boolean | null = null;
  let lastVisMacroRoads: boolean | null = null;
  let lastVisRoadDetails: boolean | null = null;
  let lastVisRails: boolean | null = null;
  let activeRoadPref: RoadAppearanceId = "auto";
  let activeStyleId: ArchitecturalStyleId = DEFAULT_ARCHITECTURAL_STYLE;
  let activeRoadAppearance: ConcreteRoadAppearanceId = "travertine_avenue";
  let levelPreviewOverride: number | null = null;
  const _cartBobQuat = new Quaternion();
  const _cartRollQuat = new Quaternion();
  const _cartXAxis = new Vector3(1, 0, 0);
  const _cartZAxis = new Vector3(0, 0, 1);
  // Dirty flags to eliminate redundant per-frame GPU color/matrix uploads when paused or unchanged
  let giftRiderColorsDirty = true;
  let lastUploadedCartZoomLift = -1;
  let lastUploadedShadowZoomLift = -1;
  let lastUploadedShadowWalkers = false;
  let hudHidden = false;
  let selectedHexDesiredVisible = false;
  let hoveredHexDesiredVisible = false;
  let cartRingDesiredVisible = false;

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

  function syncCartStyleGeometries() {
    const classic = isClassicStyle();
    for (let i = 0; i < leveledCartPools.length; i++) {
      const pool = leveledCartPools[i]!;
      const rc = romanConvoys[i]!;
      if (classic) {
        pool.body.geometry = rc.body;
        pool.body.material = classicCartBodyMat;
        pool.metal.geometry = rc.metal;
        pool.mount.makeTranslation(0, rc.cargoY, rc.cargoZ);
        if (pool.emissive) pool.emissive.visible = false;
      } else {
        const sp = ensureSteampunkPool(i);
        pool.body.geometry = sp.steampunkBody!;
        pool.body.material = mats.assetBodyMat;
        pool.metal.geometry = sp.steampunkMetal!;
        pool.mount.copy(sp.steampunkMount!);
      }
    }
    // Natural timber-spoked Roman cart wheels in Classic mode (vs shiny golden brass train flywheels in Steampunk!)
    wheelSpokeMat.metalness = classic ? 0.08 : 0.42;
    wheelSpokeMat.roughness = classic ? 0.80 : 0.44;
    wheelSpokeMat.color.setHex(classic ? 0x9c7248 : 0xffffff);
  }

  let cachedRoadNodes: CityRoadGraph["roadNodes"] | null = null;
  let cachedStreetSegs: CityRoadGraph["roadSegments"] | null = null;
  let cachedMacroSegs: CityRoadGraph["roadSegments"] | null = null;
  let cachedStreetPacket: RoadPacket | null = null;
  let cachedMacroPacket: RoadPacket | null = null;
  const ensureRoadLodBuilt = (wantMacro: boolean) => {
    if (!cachedRoadNodes) return;
    if (wantMacro && !macroRoads && cachedMacroSegs) {
      macroRoads = buildUnifiedRoadMeshes(cachedRoadNodes, cachedMacroSegs, {
        roadHighwayMat: mats.roadHighwayMat,
        roadLocalMat: mats.roadLocalMat,
        roadJunctionMat: mats.roadJunctionMat,
        roadCurbMat: mats.roadCurbMat,
        roadDirtMat: mats.roadDirtMat,
        roadRailMat: matsExt.roadRailMat,
      }, cachedMacroPacket ? unpackRoads(cachedMacroPacket) : undefined);
      cachedMacroPacket = null;
      roadGroup.add(macroRoads.highwayMesh, macroRoads.localMesh, macroRoads.junctionMesh);
    } else if (!wantMacro && !unifiedRoads && cachedStreetSegs) {
      unifiedRoads = buildUnifiedRoadMeshes(cachedRoadNodes, cachedStreetSegs, {
        roadHighwayMat: mats.roadHighwayMat,
        roadLocalMat: mats.roadLocalMat,
        roadJunctionMat: mats.roadJunctionMat,
        roadCurbMat: mats.roadCurbMat,
        roadDirtMat: mats.roadDirtMat,
        roadRailMat: matsExt.roadRailMat,
      }, cachedStreetPacket ? unpackRoads(cachedStreetPacket) : undefined);
      cachedStreetPacket = null;
      roadGroup.add(
        unifiedRoads.highwayMesh,
        unifiedRoads.localMesh,
        unifiedRoads.laneMesh,
        unifiedRoads.junctionMesh,
        unifiedRoads.curbMesh,
        unifiedRoads.railMesh,
        unifiedRoads.accentMesh,
      );
    }
  };

  function applyRoadAppearanceAndLodVisibility() {
    syncCartStyleGeometries();
    const useMacroRoads = currentAltitude >= 340;
    ensureRoadLodBuilt(useMacroRoads);
    const isStagePorcelain = conduitView === "agents" || conduitView === "policies";
    const showRoadDetails = currentAltitude < 165 && !isStagePorcelain;
    const showRails = currentAltitude < 235 && !isStagePorcelain;
    lastVisMacroRoads = useMacroRoads;
    lastVisRoadDetails = showRoadDetails;
    lastVisRails = showRails;
    if (unifiedRoads) {
      unifiedRoads.setRoadAppearance(activeRoadAppearance);
      unifiedRoads.highwayMesh.visible = !useMacroRoads;
      unifiedRoads.localMesh.visible = !useMacroRoads;
      unifiedRoads.junctionMesh.visible = !useMacroRoads;
      unifiedRoads.laneMesh.visible = !useMacroRoads && showRoadDetails;
      unifiedRoads.curbMesh.visible = !useMacroRoads && showRoadDetails;
      unifiedRoads.railMesh.visible = unifiedRoads.railMesh.visible && !useMacroRoads && showRails;
      unifiedRoads.accentMesh.visible = unifiedRoads.accentMesh.visible && !useMacroRoads && showRoadDetails;
    }
    if (macroRoads) {
      macroRoads.setRoadAppearance(activeRoadAppearance);
      macroRoads.highwayMesh.visible = useMacroRoads;
      macroRoads.localMesh.visible = useMacroRoads;
      macroRoads.junctionMesh.visible = useMacroRoads;
      macroRoads.railMesh.visible = false;
      macroRoads.accentMesh.visible = false;
    }
  }

  function setRoadAppearance(
    appearance: RoadAppearanceId,
    styleId?: ArchitecturalStyleId,
    levelOverride?: number | null,
  ) {
    activeRoadPref = appearance;
    if (styleId !== undefined) activeStyleId = styleId;
    const effLevelOverride = levelOverride !== undefined ? levelOverride : levelPreviewOverride;
    const resolved = resolveConcreteRoadAppearance(activeRoadPref, activeStyleId, cachedFrame, effLevelOverride);
    activeRoadAppearance = resolved;
    matsExt.setRoadAppearance?.(resolved);
    applyRoadAppearanceAndLodVisibility();
  }

  function setLevelPreviewOverride(level: number | null) {
    const next = level === null ? null : Math.max(1, Math.min(MAX_CART_LEVEL, Math.round(level)));
    const changed = levelPreviewOverride !== next;
    levelPreviewOverride = next;
    // Refresh 4-level era-aware `"auto"` road surfacing & 3D brass rails immediately when Level Preview changes!
    if (activeRoadPref === "auto") {
      const nextRoad = resolveConcreteRoadAppearance("auto", activeStyleId, cachedFrame, levelPreviewOverride);
      if (nextRoad !== activeRoadAppearance) {
        activeRoadAppearance = nextRoad;
        matsExt.setRoadAppearance?.(nextRoad);
        applyRoadAppearanceAndLodVisibility();
      }
    }
    syncCartStyleGeometries();
    if (!changed) return;
    if (cachedFrame && activeCarts.length > 0) {
      for (let i = 0; i < activeCarts.length; i++) {
        const c = activeCarts[i]!;
        const resolved = resolveCartLevel(
          c.trip,
          cachedFrame,
          levelPreviewOverride,
          machineEraVisual.active,
          machineEraVisual.scoreMultiplier ?? 1,
        );
        c.cartLevel = resolved;
        const speedMult = CART_LEVEL_MILESTONES[resolved - 1]?.speedMult ?? 1.0;
        c.worldSpeed = c.baseWorldSpeed * speedMult;
        // Snap L9/L10 rail-coaches & articulated steam-trams squarely onto the `+0.85u` dual brass tramway track (Steampunk only!)
        if (!isClassicStyle() && leveledCartSet.get(resolved).isRail && Math.abs(c.laneOffset - RAIL_LANE_CENTER) > 0.01 && cachedGraph) {
          const railPath = findSeatRoadPath(cachedGraph, c.trip.fromSeat, c.trip.toSeat, RAIL_LANE_CENTER);
          if (railPath.length >= 2) {
            c.path = railPath;
            c.pathLen = polylineLength(railPath);
            c.laneOffset = RAIL_LANE_CENTER;
            const s = samplePolyline(railPath, Math.max(0, Math.min(1, c.t)));
            c.worldX = s.x;
            c.worldZ = s.z;
            c.yaw = s.yaw;
          }
        }
      }
      syncCartMeshes();
      syncContactShadows();
    }
  }

  function roadPlan(graph: CityRoadGraph, frame: ResearchDayFrame) {
    const active = selectEraActiveRoadSegments(graph, frame);
    const stage = frame.isSynthetic ? 3 : settlementStage(frame.totalBuildings);
    const maskKey=active.maskKey+"@"+stage;
    // Keep graph node IDs and bridge alignment intact while differentiating
    // country lanes from intensively paved civic streets.
    const segments = stage===3 ? active.segments : active.segments.map(seg=>{
      if(seg.bridge || seg.tier==="lane")return seg;
      const a=graph.roadNodes[seg.u]!, b=graph.roadNodes[seg.v]!;
      const dist=Math.hypot((a.x+b.x)*.5-graph.castleForum.cx,(a.z+b.z)*.5-graph.castleForum.cz);
      if(dist>34+stage*32 && (stage<2 || seg.tier!=="highway"))
        return {...seg,tier:"lane" as const,width:Math.min(seg.width,seg.tier==="highway"?3.34:2.24)};
      return {...seg,width:Math.max(2.4,seg.width*(.63+stage*.12))};
    });
    return {segments,maskKey};
  }

  // At most the next two distinct street masks and one current upload are
  // needed. A stream reuses the visible graph until its replacement is ready.
  const paving=workerChannel<RoadJob,[RoadPacket,RoadPacket]>(
    ()=>new Worker(new URL("./roads.worker.ts",import.meta.url),{type:"module"})
  );
  const pendingRoads=new Map<string,Promise<void>>();
  const prepared=new Map<string,[RoadPacket,RoadPacket]>();
  async function prepareRoads(graph:CityRoadGraph,frame:ResearchDayFrame) {
    if(graph!==lastGraphRef)return;
    const {segments,maskKey}=roadPlan(graph,frame);
    if(maskKey===lastRoadMaskKey || prepared.has(maskKey))return;
    if(pendingRoads.has(maskKey))return pendingRoads.get(maskKey);
    const job=paving.submit({nodes:graph.roadNodes,streets:segments,arteries:selectMacroRegionRoadSegments(segments,graph)})
      .then(result=>{
        if(lastGraphRef!==graph)return;
        pendingRoads.delete(maskKey);
        if(!result)return;
        if(prepared.size>=3)prepared.delete(prepared.keys().next().value!);
        prepared.set(maskKey,result);
      });
    pendingRoads.set(maskKey,job);
    return job;
  }

  function buildRoadNetwork(graph:CityRoadGraph,frame:ResearchDayFrame){
    const {maskKey,segments}=roadPlan(graph,frame);
    if ((unifiedRoads || macroRoads) && maskKey === lastRoadMaskKey) return;
    const ready=prepared.get(maskKey);
    prepared.delete(maskKey);
    lastRoadMaskKey = maskKey;

    if (unifiedRoads) {
      roadGroup.remove(
        unifiedRoads.highwayMesh,
        unifiedRoads.localMesh,
        unifiedRoads.laneMesh,
        unifiedRoads.junctionMesh,
        unifiedRoads.curbMesh,
        unifiedRoads.railMesh,
        unifiedRoads.accentMesh,
      );
      unifiedRoads.dispose();
      unifiedRoads = null;
    }
    if (macroRoads) {
      roadGroup.remove(macroRoads.highwayMesh, macroRoads.localMesh, macroRoads.junctionMesh);
      macroRoads.dispose();
      macroRoads = null;
    }

    // GL-3: Build only the active opening road LOD representation first; construct the secondary LOD lazily on crossing.
    const macroSegments = selectMacroRegionRoadSegments(segments, graph);
    cachedRoadNodes = graph.roadNodes;
    cachedStreetSegs = segments;
    cachedMacroSegs = macroSegments;
    cachedStreetPacket = ready ? ready[0] : null;
    cachedMacroPacket = ready ? ready[1] : null;
    ensureRoadLodBuilt(currentAltitude >= 340);
    applyRoadAppearanceAndLodVisibility();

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

  function syncMachineConduits(_rebuildRibbons: boolean) {
    // Moving road lights / arterial conduit ribbons & pulses intentionally disabled (clean handcrafted avenues).
    conduitRibbonMesh.visible = false;
    conduitRibbonMesh.count = 0;
    conduitPulseMesh.visible = false;
    conduitPulseMesh.count = 0;
    convoyLanternMesh.visible = false;
    convoyLanternMesh.count = 0;
  }

  let lastAppliedFreightCap = -1;
  let lastAppliedRegime = "none";

  function setMachineEraVisual(visual: MachineEraVisualState) {
    const wasActive = machineEraVisual.active;
    machineEraVisual = { ...visual };
    tradePipelines.setMachineMode(Boolean(visual.active));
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
    const isAdjacentAdvance =
      !forceRescale &&
      sameRun &&
      continuesJourney(lastDay, frame.day) &&
      (activeCarts.length > 0 || activeGiftRiders.length > 0);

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
    const majorShipmentThreshold = computeMajorShipmentThreshold(frame);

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
      const cartLevel = resolveCartLevel(
        trip,
        frame,
        levelPreviewOverride,
        machineEraVisual.active,
        machineEraVisual.scoreMultiplier ?? 1,
      );
      const isRailLevel = !isClassicStyle() && leveledCartSet.get(cartLevel).isRail;
      // L9/L10 rail-coaches & steam-trams lock dead-center onto the `+0.85u` 3D brass tramway track;
      // L1–L8 wheeled carts roll smoothly in the right-hand carriageway lane (`0.78..0.88`, ZERO curb overhang!).
      const lane = isRailLevel ? RAIL_LANE_CENTER : 0.78 + (idx % 2) * 0.10;
      const path = findSeatRoadPath(graph, trip.fromSeat, trip.toSeat, lane);
      if (path.length < 2) return null;
      const pathLen = polylineLength(path);
      let useT = initialT;
      let delay = spawnDelay;
      if (delay <= 0) {
        let clear = false;
        const maxTries = machineEraVisual.active ? 20 : 10;
        const initMinDist = MIN_CART_HEADWAY*(machineEraVisual.active ? .88 : 1.04 + .17*Math.sin(idx*3.79)**2);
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
      const baseWorldSpeed = 9.4 + (idx % 5) * 0.95;
      const speedMult = CART_LEVEL_MILESTONES[cartLevel - 1]?.speedMult ?? 1.0;
      return {
        runtimeId: nextRuntimeId++,
        daySpawned: frame.day,
        trip,
        cargoKind: cargoKindForGood(trip.good),
        cartLevel,
        path,
        pathLen,
        baseWorldSpeed,
        worldSpeed: baseWorldSpeed * speedMult,
        t: useT,
        spawnDelay: delay,
        waitSec: 0,
        escapeTimer: 0,
        laneOffset: lane,
        goodColorHex: commodityHexFor(trip.good, 0xf59e0b),
        visualScale: 1,
        convoyTier: classifyShipmentConvoy(trip, frame, majorShipmentThreshold),
        worldX: sample.x,
        worldY: roadElevationAt(sample.x, sample.z),
        worldZ: sample.z,
        yaw: sample.yaw,
        distTraveled: useT * pathLen,
        turnRate: 0,
        curSpeedFactor: 1.0,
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
        distTraveled: useT * pathLen,
        turnRate: 0,
        curSpeedFactor: 1.0,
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

    giftRiderColorsDirty = true;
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

  // Connected active sidewalk adjacency map built from `selectEraActiveRoadSegments` for TRUE multi-block & building-to-building walker pathfinding!
  let walkerAdj = new Map<number, Array<{ to: number; width: number; isBridge: boolean; len: number; districtIndex: number }>>();
  let walkerEdgeLookup = new Map<string, { width: number; isBridge: boolean; len: number }>();
  let walkerActiveNodes: number[] = [];
  let walkerPathCache = new Map<string, number[] | null>();
  let walkerLegRouteCache = new Map<string, { path: Point2D[]; pathLen: number } | null>();

  function buildWalkerSidewalkGraph(_graph: CityRoadGraph, segments: CityRoadGraph["roadSegments"]) {
    walkerAdj = new Map();
    walkerEdgeLookup = new Map();
    walkerPathCache.clear();
    walkerLegRouteCache.clear();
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
      const eInfo = { width: w, isBridge, len: seg.length };
      walkerEdgeLookup.set(`${seg.u}:${seg.v}`, eInfo);
      walkerEdgeLookup.set(`${seg.v}:${seg.u}`, eInfo);
    }
    walkerActiveNodes = [...walkerAdj.keys()];
  }

  /** Fast binary-heap Dijkstra shortest-path router on the active sidewalk graph (cached both directions!). */
  function findWalkerRoadPath(fromNodeId: number, toNodeId: number, maxDist = 260): number[] | null {
    if (fromNodeId === toNodeId) return [fromNodeId];
    const cacheKey = `${fromNodeId}>${toNodeId}`;
    const cached = walkerPathCache.get(cacheKey);
    if (cached !== undefined) return cached;
    if (!walkerAdj.has(fromNodeId) || !walkerAdj.has(toNodeId)) return null;

    const dist = new Map<number, number>();
    const prev = new Map<number, number>();
    const heapNode: number[] = [fromNodeId];
    const heapDist: number[] = [0];
    dist.set(fromNodeId, 0);

    const pushHeap = (n: number, d: number) => {
      let i = heapNode.length;
      heapNode.push(n);
      heapDist.push(d);
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heapDist[p]! <= d) break;
        heapNode[i] = heapNode[p]!;
        heapDist[i] = heapDist[p]!;
        i = p;
      }
      heapNode[i] = n;
      heapDist[i] = d;
    };

    const popHeap = (): [number, number] => {
      const topN = heapNode[0]!;
      const topD = heapDist[0]!;
      const lastN = heapNode.pop()!;
      const lastD = heapDist.pop()!;
      const len = heapNode.length;
      if (len > 0) {
        let i = 0;
        while (true) {
          const l = (i << 1) + 1;
          const r = l + 1;
          let smallest = i;
          if (l < len && heapDist[l]! < lastD) smallest = l;
          if (r < len && heapDist[r]! < (smallest === i ? lastD : heapDist[smallest]!)) smallest = r;
          if (smallest === i) break;
          heapNode[i] = heapNode[smallest]!;
          heapDist[i] = heapDist[smallest]!;
          i = smallest;
        }
        heapNode[i] = lastN;
        heapDist[i] = lastD;
      }
      return [topN, topD];
    };

    let found = false;
    while (heapNode.length > 0) {
      const [u, du] = popHeap();
      if (du > maxDist) break;
      if (du > (dist.get(u) ?? Infinity) + 1e-6) continue;
      if (u === toNodeId) {
        found = true;
        break;
      }
      const neighbors = walkerAdj.get(u);
      if (!neighbors) continue;
      for (let i = 0; i < neighbors.length; i++) {
        const edge = neighbors[i]!;
        const nd = du + edge.len;
        if (nd <= maxDist && nd < (dist.get(edge.to) ?? Infinity)) {
          dist.set(edge.to, nd);
          prev.set(edge.to, u);
          pushHeap(edge.to, nd);
        }
      }
    }

    if (!found) {
      if (walkerPathCache.size < 1600) walkerPathCache.set(cacheKey, null);
      return null;
    }

    const chain: number[] = [];
    let cur: number | undefined = toNodeId;
    while (cur !== undefined) {
      chain.push(cur);
      if (cur === fromNodeId) break;
      cur = prev.get(cur);
    }
    chain.reverse();
    if (walkerPathCache.size < 1600) {
      walkerPathCache.set(cacheKey, chain);
      walkerPathCache.set(`${toNodeId}>${fromNodeId}`, [...chain].reverse());
    }
    return chain;
  }

  /**
   * Snap every placed economic building to its street-facing doorway `(doorX, doorZ)`,
   * matching raised sidewalk curb `(curbX, curbZ)` on the SAME side of the road, and nearest connected road node!
   */
  function indexEconomicBuildingAnchors(
    graph: CityRoadGraph,
    segments: CityRoadGraph["roadSegments"],
    anchors: readonly EconomicBuildingAnchor[],
  ): IndexedBuildingAnchor[] {
    if (anchors.length === 0 || segments.length === 0) return [];

    // Build a fast 24u spatial grid over active non-lane, non-bridge street segments (O(1) snap per building!).
    const cellSz = 24;
    const segGrid = new Map<number, number[]>();
    const activeNonBridgeIdx: number[] = [];
    const gKey = (gx: number, gz: number) => ((gx + 32768) << 16) | ((gz + 32768) & 0xffff);

    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i]!;
      if (seg.tier === "lane" || seg.bridge !== null || seg.length < 3.0) continue;
      if (!walkerAdj.has(seg.u) || !walkerAdj.has(seg.v)) continue;
      const nu = graph.roadNodes[seg.u];
      const nv = graph.roadNodes[seg.v];
      if (!nu || !nv) continue;
      activeNonBridgeIdx.push(i);
      const minGx = Math.floor(Math.min(nu.x, nv.x) / cellSz) - 1;
      const maxGx = Math.floor(Math.max(nu.x, nv.x) / cellSz) + 1;
      const minGz = Math.floor(Math.min(nu.z, nv.z) / cellSz) - 1;
      const maxGz = Math.floor(Math.max(nu.z, nv.z) / cellSz) + 1;
      for (let gx = minGx; gx <= maxGx; gx++) {
        for (let gz = minGz; gz <= maxGz; gz++) {
          const k = gKey(gx, gz);
          let arr = segGrid.get(k);
          if (!arr) { arr = []; segGrid.set(k, arr); }
          arr.push(i);
        }
      }
    }
    if (activeNonBridgeIdx.length === 0) return [];

    const out: IndexedBuildingAnchor[] = [];
    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i]!;
      if (!Number.isFinite(a.x) || !Number.isFinite(a.z)) continue;
      const gx = Math.floor(a.x / cellSz);
      const gz = Math.floor(a.z / cellSz);
      const cand = segGrid.get(gKey(gx, gz)) ?? activeNonBridgeIdx;

      let bestSegIdx = -1;
      let bestDistSq = 28 * 28;
      let bestProjT = 0.5;
      let bestPx = a.x;
      let bestPz = a.z;

      const scanList = (list: number[]) => {
        for (let j = 0; j < list.length; j++) {
          const si = list[j]!;
          const seg = segments[si]!;
          const nu = graph.roadNodes[seg.u]!;
          const nv = graph.roadNodes[seg.v]!;
          const dx = nv.x - nu.x;
          const dz = nv.z - nu.z;
          const lenSq = dx * dx + dz * dz;
          if (lenSq < 1e-4) continue;
          const t = Math.max(0.06, Math.min(0.94, ((a.x - nu.x) * dx + (a.z - nu.z) * dz) / lenSq));
          const px = nu.x + dx * t;
          const pz = nu.z + dz * t;
          const dSq = (a.x - px) * (a.x - px) + (a.z - pz) * (a.z - pz);
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestSegIdx = si;
            bestProjT = t;
            bestPx = px;
            bestPz = pz;
          }
        }
      };

      scanList(cand);
      if (bestSegIdx < 0 && cand !== activeNonBridgeIdx) {
        scanList(activeNonBridgeIdx);
      }
      if (bestSegIdx < 0) continue;

      const seg = segments[bestSegIdx]!;
      const nu = graph.roadNodes[seg.u]!;
      const nv = graph.roadNodes[seg.v]!;
      const sdx = nv.x - nu.x;
      const sdz = nv.z - nu.z;
      const slen = Math.hypot(sdx, sdz) || 1;
      const nx = -sdz / slen;
      const nz = sdx / slen;

      // Pick the building perimeter doorway face closest to the street centerline (Three.js Y-rotation basis).
      const cosY = Math.cos(a.yaw);
      const sinY = Math.sin(a.yaw);
      const padW = Math.min(a.halfW + 0.55, 8.2);
      const padD = Math.min(a.halfD + 0.55, 8.2);
      const faces: readonly [number, number][] = [
        [a.x + padD * sinY, a.z + padD * cosY],
        [a.x - padD * sinY, a.z - padD * cosY],
        [a.x + padW * cosY, a.z - padW * sinY],
        [a.x - padW * cosY, a.z + padW * sinY],
      ];
      let doorX = faces[0]![0];
      let doorZ = faces[0]![1];
      let bestFaceDSq = Infinity;
      for (let f = 0; f < 4; f++) {
        const fx = faces[f]![0];
        const fz = faces[f]![1];
        if (isInRiver(fx, fz, 1.8)) continue;
        const dSq = (fx - bestPx) * (fx - bestPx) + (fz - bestPz) * (fz - bestPz);
        if (dSq < bestFaceDSq) {
          bestFaceDSq = dSq;
          doorX = fx;
          doorZ = fz;
        }
      }
      if (!Number.isFinite(bestFaceDSq)) continue;

      const sideDot = (doorX - bestPx) * nx + (doorZ - bestPz) * nz;
      const sideSign: 1 | -1 = sideDot >= 0 ? 1 : -1;
      const curbOff = seg.width * 0.5 + (seg.tier === "highway" ? 0.43 : seg.tier === "avenue" ? 0.36 : 0.30);
      const curbX = bestPx + nx * curbOff * sideSign;
      const curbZ = bestPz + nz * curbOff * sideSign;
      const roleLabel =
        a.kind === "role"
          ? (a.role ?? "building")
          : a.kind === "monument"
            ? (a.monumentName ?? "monument")
            : a.kind;

      out.push({
        anchor: a,
        roleLabel,
        doorX,
        doorZ,
        faceYaw: Math.atan2(a.x - doorX, a.z - doorZ),
        curbX,
        curbZ,
        segIdx: bestSegIdx,
        segU: seg.u,
        segV: seg.v,
        segWidth: seg.width,
        sideSign,
        nearestNodeId: bestProjT < 0.5 ? seg.u : seg.v,
      });
    }

    return out;
  }

  /**
   * Build a smooth, grounded, zero-teleport door-to-door sidewalk path from `origin` building doorway
   * onto raised curbs along the shortest connected street sequence directly to `dest` building doorway!
   */
  function buildEconomicDoorToDoorRoute(
    graph: CityRoadGraph,
    origin: IndexedBuildingAnchor,
    dest: IndexedBuildingAnchor,
    maxDist = 260,
  ): { path: Point2D[]; pathLen: number } | null {
    if (origin.anchor.id === dest.anchor.id) return null;
    const legKey = `${origin.anchor.id}->${dest.anchor.id}`;
    const cached = walkerLegRouteCache.get(legKey);
    if (cached !== undefined) return cached;

    // Spawn strictly on the paved road sidewalk curb closest to the origin building and end on the
    // paved road sidewalk curb closest to the destination building — ZERO off-road building clipping!
    const rawPts: Point2D[] = [{ x: origin.curbX, z: origin.curbZ }];
    const pushUnique = (x: number, z: number, minD = 0.3) => {
      const last = rawPts[rawPts.length - 1];
      if (!last || Math.hypot(x - last.x, z - last.z) > minD) {
        rawPts.push({ x, z });
      }
    };

    if (origin.segIdx === dest.segIdx) {
      // Neighbors along the same street block (or directly across the street!)
      pushUnique(dest.curbX, dest.curbZ, 0.35);
    } else {
      const fullChain = findWalkerRoadPath(origin.nearestNodeId, dest.nearestNodeId, maxDist);
      if (!fullChain || fullChain.length === 0) {
        if (walkerLegRouteCache.size < 2000) walkerLegRouteCache.set(legKey, null);
        return null;
      }

      // Trim redundant backtrack across origin's own block or overshoot past destination's block!
      let startIdx = 0;
      let endIdx = fullChain.length - 1;
      if (endIdx - startIdx >= 1) {
        const a0 = fullChain[startIdx]!;
        const a1 = fullChain[startIdx + 1]!;
        if ((a0 === origin.segU && a1 === origin.segV) || (a0 === origin.segV && a1 === origin.segU)) {
          startIdx++;
        }
      }
      if (endIdx - startIdx >= 1) {
        const b0 = fullChain[endIdx - 1]!;
        const b1 = fullChain[endIdx]!;
        if ((b0 === dest.segU && b1 === dest.segV) || (b0 === dest.segV && b1 === dest.segU)) {
          endIdx--;
        }
      }

      const chainLen = endIdx - startIdx + 1;
      if (chainLen >= 2) {
        // Choose sidewalk side matching the building's side of the departing street where possible.
        const firstA = graph.roadNodes[fullChain[startIdx]!]!;
        const firstB = graph.roadNodes[fullChain[startIdx + 1]!]!;
        const fdx = firstB.x - firstA.x;
        const fdz = firstB.z - firstA.z;
        const flen = Math.hypot(fdx, fdz) || 1;
        const fnx = -fdz / flen;
        const fnz = fdx / flen;
        const sideSign: 1 | -1 = (origin.curbX - firstA.x) * fnx + (origin.curbZ - firstA.z) * fnz >= 0 ? 1 : -1;

        for (let i = startIdx; i < endIdx; i++) {
          const uId = fullChain[i]!;
          const vId = fullChain[i + 1]!;
          const na = graph.roadNodes[uId]!;
          const nb = graph.roadNodes[vId]!;
          const edge = walkerEdgeLookup.get(`${uId}:${vId}`);
          const dx = nb.x - na.x;
          const dz = nb.z - na.z;
          const len = Math.hypot(dx, dz) || 1;
          const nx = -dz / len;
          const nz = dx / len;
          const off = (edge?.isBridge ? FOOTWAY : (edge?.width ?? 4.0) * 0.5 + 0.36) * sideSign;
          const trimA = i === startIdx ? 0.7 : Math.min(1.05, len * 0.16);
          const trimB = i === endIdx - 1 ? 0.7 : Math.min(1.05, len * 0.16);
          pushUnique(na.x + (dx / len) * trimA + nx * off, na.z + (dz / len) * trimA + nz * off, 0.45);
          pushUnique(nb.x - (dx / len) * trimB + nx * off, nb.z - (dz / len) * trimB + nz * off, 0.45);
        }
      } else if (chainLen === 1) {
        // Two buildings sharing an intersection corner: step cleanly around the corner curb!
        const cn = graph.roadNodes[fullChain[startIdx]!]!;
        const vx = origin.curbX + dest.curbX - 2 * cn.x;
        const vz = origin.curbZ + dest.curbZ - 2 * cn.z;
        const vl = Math.hypot(vx, vz);
        if (vl > 0.2) {
          const cOff = Math.min(origin.segWidth, dest.segWidth) * 0.5 + 0.38;
          pushUnique(cn.x + (vx / vl) * cOff, cn.z + (vz / vl) * cOff, 0.45);
        }
      }
      pushUnique(dest.curbX, dest.curbZ, 0.35);
    }

    if (rawPts.length < 2) {
      if (walkerLegRouteCache.size < 2000) walkerLegRouteCache.set(legKey, null);
      return null;
    }

    const curved = smoothRoadPolyline(rawPts, 0.72, 2);
    if (curved.length < 2) return null;
    // Guarantee exact sidewalk-curb start & end so chained multi-stop transitions stay strictly on paved roads!
    curved[0] = { x: origin.curbX, z: origin.curbZ };
    curved[curved.length - 1] = { x: dest.curbX, z: dest.curbZ };

    const pathLen = polylineLength(curved);
    if (!Number.isFinite(pathLen) || pathLen < 1.2) {
      if (walkerLegRouteCache.size < 2000) walkerLegRouteCache.set(legKey, null);
      return null;
    }
    const res = { path: curved, pathLen };
    if (walkerLegRouteCache.size < 2000) walkerLegRouteCache.set(legKey, res);
    return res;
  }

  /**
   * Build a smooth multi-block connected sidewalk route (`hops` consecutive road turns!) starting from `startPt`
   * (fallback ONLY when no building anchors are supplied in unit tests).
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
      const off = (edgeBridges[i] ? FOOTWAY : edgeWidths[i]! * 0.5 + 0.36) * curSide;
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

  /** Build a smoothly CLOSED rounded rectangular promenade loop (used ONLY as fallback when no building anchors exist). */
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
    if (smooth.length >= 2) {
      const first = smooth[0]!;
      const last = smooth[smooth.length - 1]!;
      if (Math.hypot(last.x - first.x, last.z - first.z) > 0.05) {
        smooth.push({ x: first.x, z: first.z });
      }
    }
    return smooth;
  }

  interface EconomicItinerarySpec {
    kind: WalkerTierKind;
    mission: WalkerMissionKind;
    seat: string | null;
    seatColorHex: number;
    stops: IndexedBuildingAnchor[];
    maxDist: number;
  }

  /**
   * Generate authentic ERiDU economic multi-stop itineraries from real placed buildings:
   *   1. Labor Commutes (`house` <-> staffed extractors & workshops)
   *   2. Production Supply-Chain Porters (`farm -> bakery`, `flax -> weavery`, `clay -> kiln`, `woodlot -> joinery`, `farm/joinery -> winery`, `workshop -> warehouse -> export`)
   *   3. Household & Market Errands (`house` <-> `bakery | weavery | joinery | winery | warehouse | market/tavern`)
   *   4. Guild Clerks & Envoys (`guild hall` <-> `castle | harbor | civic monuments` + cross-district `signalEdges` & `carts`)
   */
  function buildEconomicItineraries(
    frame: ResearchDayFrame,
    indexed: readonly IndexedBuildingAnchor[],
  ): EconomicItinerarySpec[] {
    if (indexed.length < 2) return [];

    const seatColorBySeat = new Map<string, number>();
    for (let i = 0; i < frame.agents.length; i++) {
      const a = frame.agents[i]!;
      seatColorBySeat.set(a.seat, a.colorHex);
    }

    const bySeat = new Map<
      string,
      {
        houses: IndexedBuildingAnchor[];
        extractors: IndexedBuildingAnchor[];
        workshops: IndexedBuildingAnchor[];
        byRole: Map<BuildingRole, IndexedBuildingAnchor[]>;
        guildHalls: IndexedBuildingAnchor[];
        warehouses: IndexedBuildingAnchor[];
        all: IndexedBuildingAnchor[];
      }
    >();

    const getBucket = (seat: string) => {
      let b = bySeat.get(seat);
      if (!b) {
        b = {
          houses: [],
          extractors: [],
          workshops: [],
          byRole: new Map(),
          guildHalls: [],
          warehouses: [],
          all: [],
        };
        bySeat.set(seat, b);
      }
      return b;
    };

    let castleAnchor: IndexedBuildingAnchor | null = null;
    let harborAnchor: IndexedBuildingAnchor | null = null;
    const marketMonuments: IndexedBuildingAnchor[] = [];
    const civicMonuments: IndexedBuildingAnchor[] = [];

    for (let i = 0; i < indexed.length; i++) {
      const item = indexed[i]!;
      const a = item.anchor;
      if (a.kind === "castle") {
        castleAnchor = item;
        continue;
      }
      if (a.kind === "harbor") {
        harborAnchor = item;
        continue;
      }
      if (a.kind === "monument") {
        const mn = (a.monumentName ?? "").toLowerCase();
        if (mn.includes("market") || mn.includes("tavern")) marketMonuments.push(item);
        else civicMonuments.push(item);
        continue;
      }
      if (!a.seat) continue;
      const b = getBucket(a.seat);
      b.all.push(item);
      if (a.kind === "warehouse") {
        b.warehouses.push(item);
      } else if (a.role) {
        let rl = b.byRole.get(a.role);
        if (!rl) { rl = []; b.byRole.set(a.role, rl); }
        rl.push(item);
        if (a.role === "house" || a.role === "great house") b.houses.push(item);
        else if (a.role === "guild hall") b.guildHalls.push(item);
        else if (a.role === "farm" || a.role === "flax field" || a.role === "clay pit" || a.role === "woodlot") {
          b.extractors.push(item);
        } else {
          b.workshops.push(item);
        }
      }
    }

    // Prefer actively staffed buildings (`working > 0`) first inside each list!
    const sortStaffedFirst = (arr: IndexedBuildingAnchor[]) => {
      arr.sort((u, v) => v.anchor.working - u.anchor.working || v.anchor.level - u.anchor.level);
    };
    for (const b of bySeat.values()) {
      sortStaffedFirst(b.houses);
      sortStaffedFirst(b.extractors);
      sortStaffedFirst(b.workshops);
      sortStaffedFirst(b.guildHalls);
      for (const rl of b.byRole.values()) sortStaffedFirst(rl);
    }

    const commutes: EconomicItinerarySpec[] = [];
    const supplies: EconomicItinerarySpec[] = [];
    const markets: EconomicItinerarySpec[] = [];
    const guilds: EconomicItinerarySpec[] = [];

    const nearestInList = (
      from: IndexedBuildingAnchor,
      list: readonly IndexedBuildingAnchor[],
      offset = 0,
    ): IndexedBuildingAnchor | null => {
      if (list.length === 0) return null;
      // Pick among nearest 3 candidates rotated by `offset` for organic multi-building spread!
      let best1: IndexedBuildingAnchor | null = null;
      let best2: IndexedBuildingAnchor | null = null;
      let best3: IndexedBuildingAnchor | null = null;
      let d1 = Infinity, d2 = Infinity, d3 = Infinity;
      for (let i = 0; i < list.length; i++) {
        const c = list[i]!;
        if (c.anchor.id === from.anchor.id) continue;
        const dSq = (c.doorX - from.doorX) ** 2 + (c.doorZ - from.doorZ) ** 2;
        if (dSq < d1) {
          best3 = best2; d3 = d2;
          best2 = best1; d2 = d1;
          best1 = c; d1 = dSq;
        } else if (dSq < d2) {
          best3 = best2; d3 = d2;
          best2 = c; d2 = dSq;
        } else if (dSq < d3) {
          best3 = c; d3 = dSq;
        }
      }
      const picks = [best1, best2, best3].filter((x): x is IndexedBuildingAnchor => x !== null);
      if (picks.length === 0) return null;
      return picks[offset % picks.length]!;
    };

    // Exact ERiDU supply-chain crafting recipes (raw extractor -> processor workshop)
    const RECIPE_LINKS: ReadonlyArray<readonly [BuildingRole, BuildingRole]> = [
      ["farm", "bakery"],
      ["flax field", "weavery"],
      ["clay pit", "kiln"],
      ["woodlot", "joinery"],
      ["farm", "winery"],
      ["joinery", "winery"],
    ];

    let serial = 0;
    for (const [seat, b] of bySeat.entries()) {
      const colorHex = seatColorBySeat.get(seat) ?? 0xb65c42;
      const wh = b.warehouses[0] ?? null;
      const gh = b.guildHalls[0] ?? null;

      // 1. Labor Commutes: Houses <-> Staffed Extractors & Workshops (up to 4 distinct workers per district)
      const workplaces = [...b.extractors, ...b.workshops];
      if (b.houses.length > 0 && workplaces.length > 0) {
        const nCommutes = Math.min(4, Math.max(b.houses.length, workplaces.length));
        for (let k = 0; k < nCommutes; k++) {
          const home = b.houses[k % b.houses.length]!;
          const job = nearestInList(home, workplaces, k) ?? workplaces[k % workplaces.length]!;
          const isWorkshop =
            job.anchor.role === "bakery" ||
            job.anchor.role === "weavery" ||
            job.anchor.role === "kiln" ||
            job.anchor.role === "joinery" ||
            job.anchor.role === "winery";
          const stops = wh && k % 3 === 2 && wh.anchor.id !== job.anchor.id ? [home, job, wh] : [home, job];
          commutes.push({
            kind: isWorkshop ? "walkerArtisan" : "walkerPeasant",
            mission: "commute",
            seat,
            seatColorHex: colorHex,
            stops,
            maxDist: 165,
          });
        }
      }

      // 2. Supply-Chain Porters: Exact ERiDU input -> processor (-> warehouse)
      for (let r = 0; r < RECIPE_LINKS.length; r++) {
        const [inRole, outRole] = RECIPE_LINKS[r]!;
        const ins = b.byRole.get(inRole);
        const outs = b.byRole.get(outRole);
        if (!ins || ins.length === 0 || !outs || outs.length === 0) continue;
        const src = ins[(serial + r) % ins.length]!;
        const dst = nearestInList(src, outs, r) ?? outs[0]!;
        const stops = wh && wh.anchor.id !== dst.anchor.id ? [src, dst, wh] : [src, dst];
        supplies.push({
          kind: inRole === "joinery" ? "walkerArtisan" : "walkerPeasant",
          mission: "supply",
          seat,
          seatColorHex: colorHex,
          stops,
          maxDist: 175,
        });
      }
      // Also haul finished goods from staffed workshops to district Warehouse / Harbor / Castle!
      if (wh && b.workshops.length > 0) {
        const shop = b.workshops[serial % b.workshops.length]!;
        const exportHub = harborAnchor ?? castleAnchor;
        const stops =
          exportHub && Math.hypot(wh.doorX - exportHub.doorX, wh.doorZ - exportHub.doorZ) < 165
            ? [shop, wh, exportHub]
            : [shop, wh];
        supplies.push({
          kind: "walkerArtisan",
          mission: "supply",
          seat,
          seatColorHex: colorHex,
          stops,
          maxDist: 210,
        });
      }

      // 3. Household & Market Errands: Houses <-> Bakery / Weavery / Joinery / Winery / Warehouse / Market Monument
      const shopPool: IndexedBuildingAnchor[] = [
        ...(b.byRole.get("bakery") ?? []),
        ...(b.byRole.get("weavery") ?? []),
        ...(b.byRole.get("winery") ?? []),
        ...(b.byRole.get("joinery") ?? []),
        ...b.warehouses,
        ...marketMonuments,
      ];
      if (b.houses.length > 0 && shopPool.length > 0) {
        const nMarket = Math.min(2, b.houses.length);
        for (let k = 0; k < nMarket; k++) {
          const home = b.houses[(k + 1) % b.houses.length]!;
          const shop = nearestInList(home, shopPool, k) ?? shopPool[0]!;
          const isNobleErrand = home.anchor.role === "great house" || shop.anchor.role === "winery" || shop.anchor.kind === "monument";
          markets.push({
            kind: isNobleErrand ? "walkerNoble" : "walkerPeasant",
            mission: "market",
            seat,
            seatColorHex: colorHex,
            stops: [home, shop],
            maxDist: 190,
          });
        }
      }

      // 4. Guild Clerks & Civic Envoys: Guild Hall <-> Warehouse / Castle / Harbor / Civic Monuments
      const civicOrigin = gh ?? wh ?? b.houses[0] ?? null;
      if (civicOrigin) {
        if (gh && wh && gh.anchor.id !== wh.anchor.id) {
          guilds.push({
            kind: "walkerScholar",
            mission: "guild",
            seat,
            seatColorHex: colorHex,
            stops: [gh, wh],
            maxDist: 140,
          });
        }
        const civicTarget =
          serial % 3 === 0 && harborAnchor
            ? harborAnchor
            : serial % 3 === 1 && civicMonuments.length > 0
              ? civicMonuments[serial % civicMonuments.length]!
              : castleAnchor ?? harborAnchor;
        if (civicTarget && civicTarget.anchor.id !== civicOrigin.anchor.id) {
          guilds.push({
            kind: serial % 2 === 0 ? "walkerScholar" : "walkerNoble",
            mission: "guild",
            seat,
            seatColorHex: colorHex,
            stops: [civicOrigin, civicTarget],
            maxDist: 250,
          });
        }
      }

      // Early-city / sparse-district fallback: pair any 2 distinct buildings inside the district (e.g. Day 1 house <-> farm)!
      if (b.all.length >= 2 && commutes.length === 0 && supplies.length === 0) {
        commutes.push({
          kind: "walkerPeasant",
          mission: "commute",
          seat,
          seatColorHex: colorHex,
          stops: [b.all[0]!, b.all[1]!],
          maxDist: 160,
        });
      }
      serial++;
    }

    // 4b. Live Cross-District Trade & Signal Couriers driven directly by `frame.signalEdges` & `frame.carts`!
    const seenCrossPairs = new Set<string>();
    const addCrossDistrictEnvoy = (fromSeat: string, toSeat: string, kind: WalkerTierKind) => {
      if (fromSeat === toSeat) return;
      const pairKey = fromSeat < toSeat ? `${fromSeat}|${toSeat}` : `${toSeat}|${fromSeat}`;
      if (seenCrossPairs.has(pairKey)) return;
      const bFrom = bySeat.get(fromSeat);
      const bTo = bySeat.get(toSeat);
      const origin = bFrom?.guildHalls[0] ?? bFrom?.warehouses[0] ?? bFrom?.houses[0] ?? null;
      const dest =
        toSeat === "castle"
          ? castleAnchor
          : toSeat === "harbor"
            ? harborAnchor
            : (bTo?.guildHalls[0] ?? bTo?.warehouses[0] ?? bTo?.houses[0] ?? null);
      if (!origin || !dest || origin.anchor.id === dest.anchor.id) return;
      if (Math.hypot(origin.doorX - dest.doorX, origin.doorZ - dest.doorZ) > 220) return;
      seenCrossPairs.add(pairKey);
      guilds.push({
        kind,
        mission: "guild",
        seat: fromSeat,
        seatColorHex: seatColorBySeat.get(fromSeat) ?? 0xb65c42,
        stops: [origin, dest],
        maxDist: 280,
      });
    };

    for (let i = 0; i < frame.signalEdges.length && seenCrossPairs.size < 24; i++) {
      const e = frame.signalEdges[i]!;
      addCrossDistrictEnvoy(e.fromSeat, e.toSeat, "walkerScholar");
    }
    for (let i = 0; i < frame.carts.length && seenCrossPairs.size < 36; i++) {
      const c = frame.carts[i]!;
      addCrossDistrictEnvoy(c.fromSeat, c.toSeat, "walkerArtisan");
    }

    // 4c. Imperial Forum Civic Traffic: Castle <-> Built Monuments <-> Harbor (replaces robotic oval promenade loops!)
    if (castleAnchor) {
      const forumHubs = [...marketMonuments, ...civicMonuments, ...(harborAnchor ? [harborAnchor] : [])];
      for (let i = 0; i < forumHubs.length; i++) {
        const hub = forumHubs[i]!;
        guilds.push({
          kind: i % 2 === 0 ? "walkerNoble" : "walkerScholar",
          mission: hub.anchor.kind === "monument" && marketMonuments.includes(hub) ? "market" : "guild",
          seat: null,
          seatColorHex: 0xb65c42,
          stops: [castleAnchor, hub],
          maxDist: 160,
        });
      }
    }

    // Interleave balanced economic mix (~35% commutes, ~30% supply chains, ~20% market errands, ~15% guild/civic envoys)
    const out: EconomicItinerarySpec[] = [];
    const queues: readonly EconomicItinerarySpec[][] = [commutes, supplies, markets, guilds];
    const weights = [4, 3, 2, 2];
    const cursors = [0, 0, 0, 0];
    let anyLeft = true;
    while (anyLeft && out.length < MAX_WALKERS * 2) {
      anyLeft = false;
      for (let q = 0; q < queues.length; q++) {
        const arr = queues[q]!;
        for (let w = 0; w < weights[q]!; w++) {
          if (cursors[q]! < arr.length) {
            out.push(arr[cursors[q]!]!);
            cursors[q]!++;
            anyLeft = true;
          }
        }
      }
    }
    return out;
  }

  let lastWalkerSourceId = "";
  let lastWalkerAgentCount = -1;
  let lastWalkerDay = -999;

  /**
   * Spawn 56–156 Living Citizens following REAL ERiDU economic building-to-building itineraries
   * (commuters, supply-chain porters, market errands, and guild/castle/harbor envoys walking door-to-door along shortest sidewalks!).
   * Smoothly preserves all in-flight walkers across consecutive playback days (ZERO day-to-day pedestrian teleport/reset!).
   */
  function syncWalkersForFrame(
    graph: CityRoadGraph,
    frame: ResearchDayFrame,
    buildingAnchors?: readonly EconomicBuildingAnchor[],
  ) {
    const walkerEraBucket =
      frame.totalBuildings < 120 ? 0 : frame.totalBuildings < 1000 ? 1 : frame.totalBuildings < 6000 ? 2 : 3;
    const sameRun = lastWalkerSourceId === frame.sourceId && lastWalkerAgentCount === frame.agentCount;
    const isSmoothDayAdvance =
      sameRun &&
      continuesJourney(lastWalkerDay, frame.day) &&
      activeWalkers.length > 0;
    const anchorSig =
      buildingAnchors && buildingAnchors.length > 0
        ? `${buildingAnchors.length}:${buildingAnchors[0]?.id ?? ""}:${buildingAnchors[buildingAnchors.length - 1]?.id ?? ""}`
        : "none";
    const key = `${frame.sourceId}:${frame.agentCount}:${walkerEraBucket}:${lastRoadMaskKey}:${anchorSig}`;
    lastWalkerSourceId = frame.sourceId;
    lastWalkerAgentCount = frame.agentCount;
    lastWalkerDay = frame.day;

    if (key === lastWalkerMaskKey && activeWalkers.length > 0) return;
    lastWalkerMaskKey = key;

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

    if (walkerActiveNodes.length === 0) {
      activeWalkers = [];
      if (cachedGraph && cachedGraph.bridges.length > 0) {
      for (let i = 0; i < activeWalkers.length; i++) {
        const w = activeWalkers[i]!;
        const kerb = followFootway(w, cachedGraph.bridges);
        w.worldY = roadElevationAt(w.worldX, w.worldZ) + 0.05 + kerb;
      }
    }

    syncWalkerMeshes();
      syncContactShadows();
      return;
    }

    if (isSmoothDayAdvance) {
      // Preserve every currently walking citizen smoothly along their sidewalk route!
      // Only trim gracefully if targetCount shrank materially, or top-up below if the city grew.
      if (activeWalkers.length > targetCount + 8) {
        activeWalkers.length = targetCount;
      }
      if (activeWalkers.length >= targetCount) {
        if (cachedGraph && cachedGraph.bridges.length > 0) {
      for (let i = 0; i < activeWalkers.length; i++) {
        const w = activeWalkers[i]!;
        const kerb = followFootway(w, cachedGraph.bridges);
        w.worldY = roadElevationAt(w.worldX, w.worldZ) + 0.05 + kerb;
      }
    }

    syncWalkerMeshes();
        syncContactShadows();
        return;
      }
    } else {
      activeWalkers = [];
    }

    // 1. Primary Mode: Economically Grounded Door-to-Door Building Walkers!
    // Collect live unlocked Monuments & Wonders for Monument Specialist Walkers + Racing Chariot (#952)!
    monumentSites.length = 0;
    chariotTrackSite = null;
    if (buildingAnchors) {
      let hippodromeAnchor: { x: number; z: number; halfW: number; halfD: number; yaw: number } | null = null;
      for (const a of buildingAnchors) {
        const pk = a.poolKey as keyof typeof MONUMENT_WALKERS;
        if (pk in MONUMENT_WALKERS) {
          const mRole = MONUMENT_WALKERS[pk];
          const label = a.monumentName || pk;
          monumentSites.push({
            id: a.id,
            role: mRole,
            name: label,
            x: a.x,
            z: a.z,
            rx: Math.min(18, Math.max(4.6, a.halfW + 2.4)),
            rz: Math.min(18, Math.max(4.6, a.halfD + 2.4)),
            halfW: a.halfW,
            halfD: a.halfD,
            y: 0.14,
          });
        }
        if (a.poolKey === "wonderCircusMaximus") {
          hippodromeAnchor = { x: a.x, z: a.z, halfW: a.halfW, halfD: a.halfD, yaw: a.yaw };
        }
      }
      if (hippodromeAnchor) {
        chariotTrackSite = {
          name: "Hippodrome",
          x: hippodromeAnchor.x,
          z: hippodromeAnchor.z,
          rx: Math.max(11.0, hippodromeAnchor.halfW * 0.68),
          rz: Math.max(4.0, hippodromeAnchor.halfD * 0.45),
          yaw: hippodromeAnchor.yaw,
        };
      }
      // Racing chariots belong strictly inside the Hippodrome arena (NEVER plowing through Citadel annex buildings!).
    }
    rebuildMonumentWalkerStates(graph, segments);
    const indexedAnchors =
      buildingAnchors && buildingAnchors.length >= 2
        ? indexEconomicBuildingAnchors(graph, segments, buildingAnchors)
        : [];
    const itineraries = indexedAnchors.length >= 2 ? buildEconomicItineraries(frame, indexedAnchors) : [];

    if (itineraries.length > 0) {
      let spawned = 0;
      for (let pass = 0; pass < 3 && activeWalkers.length < targetCount; pass++) {
        for (let i = 0; i < itineraries.length && activeWalkers.length < targetCount; i++) {
          const spec = itineraries[i]!;
          if (spec.stops.length < 2) continue;
          const startStopIdx = pass % spec.stops.length;
          const origin = spec.stops[startStopIdx]!;
          const dest = spec.stops[(startStopIdx + 1) % spec.stops.length]!;
          const route = buildEconomicDoorToDoorRoute(graph, origin, dest, spec.maxDist);
          if (!route) continue;

          // Distribute initial progress smoothly across each route (with small phase shift on multi-worker passes!)
          const initT = ((spawned * 0.381966 + pass * 0.31) % 0.90) + 0.04;
          const sample = samplePolyline(route.path, initT);
          activeWalkers.push({
            kind: spec.kind,
            mission: spec.mission,
            seat: spec.seat,
            stops: spec.stops,
            stopIndex: startStopIdx,
            fromBuildingId: origin.anchor.id,
            toBuildingId: dest.anchor.id,
            fromRole: origin.roleLabel,
            toRole: dest.roleLabel,
            isLoop: false,
            path: route.path,
            pathLen: route.pathLen,
            t: initT,
            curNodeId: dest.nearestNodeId,
            prevNodeId: origin.nearestNodeId,
            sideSign: origin.sideSign,
            speed: (spec.mission === "guild" ? 1.82 : spec.mission === "supply" ? 1.52 : 1.62) + (spawned % 5) * 0.14,
            phase: spawned * 1.19,
            seatColorHex: spec.seatColorHex,
            scale: 0.98 + (spawned % 3) * 0.06,
            worldX: sample.x,
            worldY: roadElevationAt(sample.x, sample.z) + 0.05,
            worldZ: sample.z,
            yaw: sample.yaw,
            doorFaceYaw: dest.faceYaw,
            lateralBias: 0,
            routeSeed: spawned * 97 + 31,
            pauseTimer: 0,
          });
          spawned++;
        }
      }

      if (activeWalkers.length > 0) {
        if (cachedGraph && cachedGraph.bridges.length > 0) {
      for (let i = 0; i < activeWalkers.length; i++) {
        const w = activeWalkers[i]!;
        const kerb = followFootway(w, cachedGraph.bridges);
        w.worldY = roadElevationAt(w.worldX, w.worldZ) + 0.05 + kerb;
      }
    }

    syncWalkerMeshes();
        syncContactShadows();
        return;
      }
    }

    // 2. Fallback Mode (ONLY when `buildingAnchors` is omitted in standalone synthetic unit tests)
    const forumLoops: ReadonlyArray<{ pts: Point2D[]; kind: WalkerTierKind; count: number }> = [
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
          mission: "promenade",
          seat: null,
          stops: [],
          stopIndex: 0,
          fromBuildingId: "castle-forum",
          toBuildingId: "castle-forum",
          fromRole: "forum",
          toRole: "forum",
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
          doorFaceYaw: null,
          lateralBias: 0,
          routeSeed: fSerial + 1,
          pauseTimer: 0,
        });
        fSerial++;
      }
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
        mission: "promenade",
        seat: agent?.seat ?? null,
        stops: [],
        stopIndex: 0,
        fromBuildingId: `node-${startNodeId}`,
        toBuildingId: `node-${route.endNodeId}`,
        fromRole: "street",
        toRole: "street",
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
        doorFaceYaw: null,
        lateralBias: 0,
        routeSeed: i * 97 + 31,
        pauseTimer: 0,
      });
    }

    if (cachedGraph && cachedGraph.bridges.length > 0) {
      for (let i = 0; i < activeWalkers.length; i++) {
        const w = activeWalkers[i]!;
        const kerb = followFootway(w, cachedGraph.bridges);
        w.worldY = roadElevationAt(w.worldX, w.worldZ) + 0.05 + kerb;
      }
    }

    syncWalkerMeshes();
    syncContactShadows();
  }

  // Walker neighbour grid in fixed arrays: each slot chains walker indices and is refilled every step.
  const _wHead = new Int32Array(WALKER_SLOTS);
  const _wNext = new Int32Array(MAX_WALKERS * 2);
  const _wCell = new Int32Array(MAX_WALKERS * 2);
  // A walker with no way home turns round on its own path, which is copied at most once.
  const reversedPaths = new WeakMap<Point2D[], Point2D[]>();
  function reversedPath(path: Point2D[]): Point2D[] {
    let back = reversedPaths.get(path);
    if (!back) {
      back = [...path].reverse();
      reversedPaths.set(path, back);
      reversedPaths.set(back, path);
    }
    return back;
  }

  // Pre-allocated reusable spatial buckets for carts and riders.
  const _cartBuckets = new Map<number, number[]>();
  const _riderBuckets = new Map<number, number[]>();

  function clearBuckets(map: Map<number, number[]>) {
    for (const arr of map.values()) arr.length = 0;
  }

  /** Advance all living walkers cleanly along door-to-door economic routes with realistic doorway pauses! */
  function stepWalkers(dt: number) {
    if (analysisHideTraffic || currentAltitude >= WALKER_CULL_ALT || activeWalkers.length === 0 || !cachedGraph) return;

    const wCell = 2.0;
    _wHead.fill(-1);
    // Filled from the back, so each chain reads in walker order.
    for (let i = Math.min(activeWalkers.length, _wNext.length) - 1; i >= 0; i--) {
      const w = activeWalkers[i]!;
      const k = cellKey(Math.floor(w.worldX / wCell), Math.floor(w.worldZ / wCell));
      const slot = walkerSlot(k);
      _wCell[i] = k;
      _wNext[i] = _wHead[slot]!;
      _wHead[slot] = i;
    }

    const yawSmooth = 1 - Math.exp(-9.5 * dt);
    for (let i = 0; i < activeWalkers.length; i++) {
      const w = activeWalkers[i]!;
      if (w.pauseTimer > 0) {
        w.pauseTimer = Math.max(0, w.pauseTimer - dt);
        if (w.doorFaceYaw !== null) {
          w.yaw = lerpAngle(w.yaw, w.doorFaceYaw, yawSmooth);
        }
        continue;
      }
      w.phase += w.speed * dt;
      w.t += (w.speed * dt) / Math.max(0.5, w.pathLen);

      if (w.t >= 1.0) {
        if (w.isLoop) {
          w.t = w.t % 1.0;
        } else if (w.stops.length >= 2) {
          // Arrived at building doorway: brief natural pause (0.9–1.7s, skip on tiny degenerate segments)
          const arrivedStop = w.stops[(w.stopIndex + 1) % w.stops.length]!;
          w.worldX = arrivedStop.doorX;
          w.worldZ = arrivedStop.doorZ;
          const arrivedKerb = cachedGraph ? followFootway(w, cachedGraph.bridges) : 0;
          w.worldY = roadElevationAt(w.worldX, w.worldZ) + 0.05 + arrivedKerb;
          w.doorFaceYaw = arrivedStop.faceYaw;
          w.lateralBias = 0;
          w.routeSeed = (w.routeSeed * 1664525 + 1013904223) >>> 0;
          w.pauseTimer = w.pathLen >= 1.5 ? 0.9 + ((w.routeSeed >>> 8) % 9) * 0.1 : 0;

          const nextStopIndex = (w.stopIndex + 1) % w.stops.length;
          const nextOrigin = w.stops[nextStopIndex]!;
          const nextDest = w.stops[(nextStopIndex + 1) % w.stops.length]!;
          const nextRoute = buildEconomicDoorToDoorRoute(cachedGraph, nextOrigin, nextDest, 280);
          if (nextRoute) {
            w.stopIndex = nextStopIndex;
            w.fromBuildingId = nextOrigin.anchor.id;
            w.toBuildingId = nextDest.anchor.id;
            w.fromRole = nextOrigin.roleLabel;
            w.toRole = nextDest.roleLabel;
            w.path = nextRoute.path;
            w.pathLen = nextRoute.pathLen;
            w.t = 0.0;
          } else {
            // Cleanly reverse current path in place if return path couldn't be re-solved
            w.path = reversedPath(w.path);
            const tmpId = w.fromBuildingId;
            w.fromBuildingId = w.toBuildingId;
            w.toBuildingId = tmpId;
            const tmpRole = w.fromRole;
            w.fromRole = w.toRole;
            w.toRole = tmpRole;
            w.t = 0.0;
          }
          continue;
        } else {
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

      const clampedT = Math.min(1, w.t);
      const sample = samplePolyline(w.path, clampedT);
      w.yaw = lerpAngle(w.yaw, sample.yaw, yawSmooth);

      // Gentle personal-space lateral nudge on open sidewalks, smoothly damped near doorways (`t < 0.08 || t > 0.92`)!
      let targetLat = 0;
      const doorDamp = clampedT < 0.08 ? clampedT / 0.08 : clampedT > 0.92 ? (1 - clampedT) / 0.08 : 1.0;
      const rX = Math.cos(w.yaw);
      const rZ = -Math.sin(w.yaw);
      if (doorDamp > 0.15) {
        const gx = Math.floor(sample.x / wCell);
        const gz = Math.floor(sample.z / wCell);
        for (let dx = -1; dx <= 1; dx++) {
          for (let dz = -1; dz <= 1; dz++) {
            const k = cellKey(gx + dx, gz + dz);
            for (let j = _wHead[walkerSlot(k)]!; j >= 0; j = _wNext[j]!) {
              if (j === i || _wCell[j] !== k) continue;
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
      }
      const maxLat = 0.16 * doorDamp;
      targetLat = Math.max(-maxLat, Math.min(maxLat, targetLat));
      w.lateralBias += (targetLat - w.lateralBias) * Math.min(1, dt * 6.0);

      w.worldX = sample.x + rX * w.lateralBias;
      w.worldZ = sample.z + rZ * w.lateralBias;
      const kerb=cachedGraph?followFootway(w,cachedGraph.bridges):0;
      w.worldY = roadElevationAt(w.worldX, w.worldZ) + 0.05+kerb;
    }

    if (cachedGraph && cachedGraph.bridges.length > 0) {
      for (let i = 0; i < activeWalkers.length; i++) {
        const w = activeWalkers[i]!;
        const kerb = followFootway(w, cachedGraph.bridges);
        w.worldY = roadElevationAt(w.worldX, w.worldZ) + 0.05 + kerb;
      }
    }

    syncWalkerMeshes();
  }

  function cartZoomScaleLift(): number {
    // Keep rail wheels aligned at street level. Trade needs readable wagons even
    // on the low approach to the bridge in the Day 45 shot.
    const wide = Math.max(0, Math.min(1, (currentAltitude - 20) / 100));
    if (conduitView === "trade") return 1.6 + 0.05 * wide;
    return 1 + wide * (isClassicStyle() ? 0.34 : 0.22);
  }

  /** Sync the single instanced soft contact-shadow pool beneath ALL visible carts, riders & walkers (ZERO ghost baked shadows!). */
  function syncContactShadows() {
    if (analysisHideTraffic || currentAltitude >= 275) {
      contactShadowMesh.visible = false;
      return;
    }
    contactShadowMesh.visible = true;
    const zoomLift = cartZoomScaleLift();
    let idx = 0;
    for (let i = 0; cartsEnabled && i < activeCarts.length && idx < MAX_CONTACT_SHADOWS; i++) {
      const c = activeCarts[i]!;
      if (!c.visible) continue;
      const classicShadow = isClassicStyle();
      const shadowScale = classicShadow
        ? CART_SHADOW_SCALES[Math.max(0, Math.min(MAX_CART_LEVEL - 1, c.cartLevel - 1))]!
        : leveledCartSet.get(c.cartLevel).shadowScale;
      _pos.set(c.worldX, roadElevationAt(c.worldX, c.worldZ) + 0.025, c.worldZ);
      _quat.setFromAxisAngle(_up, c.yaw);
      _scale.set(shadowScale[0]*c.visualScale*1.35,1,shadowScale[1]*c.visualScale*1.18);
      _mat4.compose(_pos, _quat, _scale);
      contactShadowMesh.setMatrixAt(idx++, _mat4);
      // The soft chassis penumbra is complemented by small, denser
      // contacts exactly where the wheel rims meet the relief.
      if(currentAltitude<48){
        const scale = c.visualScale;
        const axles = classicShadow ? romanConvoys[c.cartLevel - 1]!.wheelAxles : leveledCartSet.get(c.cartLevel).wheelAxles;
        for(const axle of axles)for(const side of WHEEL_SIDES){
          _wheelOffset.set(side*axle.halfTrack*scale,0,axle.z*scale).applyQuaternion(_quat);
          const x=c.worldX+_wheelOffset.x,z=c.worldZ+_wheelOffset.z;
          _pos.set(x,roadElevationAt(x,z)+.024,z);
          _scale.set(.38*scale,1,1.6*axle.radius*scale);
          _mat4.compose(_pos,_quat,_scale);
          contactShadowMesh.setMatrixAt(idx++,_mat4);
        }
      }
    }
    for (let i = 0; cartsEnabled && i < activeGiftRiders.length && idx < MAX_CONTACT_SHADOWS; i++) {
      const r = activeGiftRiders[i]!;
      if (!r.visible) continue;
      _pos.set(r.worldX, roadElevationAt(r.worldX, r.worldZ) + 0.025, r.worldZ);
      _quat.setFromAxisAngle(_up, r.yaw);
      _scale.set(0.95, 1, 2.05);
      _mat4.compose(_pos, _quat, _scale);
      contactShadowMesh.setMatrixAt(idx++, _mat4);
    }
    if (walkersEnabled && currentAltitude < WALKER_CULL_ALT) {
      for (let i = 0; i < activeWalkers.length && idx < MAX_CONTACT_SHADOWS; i++) {
        const w = activeWalkers[i]!;
        _pos.set(w.worldX, w.worldY - 0.015, w.worldZ);
        _quat.identity();
        _scale.setScalar(0.65 * altitudeFade(currentAltitude, WALKER_SHRINK_ALT, WALKER_CULL_ALT));
        _mat4.compose(_pos, _quat, _scale);
        contactShadowMesh.setMatrixAt(idx++, _mat4);
      }
    }
    contactShadowMesh.count = idx;
    contactShadowMesh.instanceMatrix.needsUpdate = true;
    lastUploadedShadowZoomLift = zoomLift;
    lastUploadedShadowWalkers = currentAltitude < WALKER_CULL_ALT;
  }

  const _levelCounts = new Int32Array(MAX_CART_LEVEL);
  const _wheelQuat = new Quaternion();
  const _wheelSpinQuat = new Quaternion();
  const _wheelOffset = new Vector3();
  const _pennantQuat = new Quaternion();
  const _pennantOffset = new Vector3();

  function sampleRoadSlopePitch(x: number, z: number, yaw: number): number {
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const aheadY = roadElevationAt(x + sinY * 1.15, z + cosY * 1.15);
    const behindY = roadElevationAt(x - sinY * 1.15, z - cosY * 1.15);
    const dzElev = aheadY - behindY;
    if (Math.abs(dzElev) < 0.005) return 0;
    // Right-hand +X rotation pitches +Z nose down, so negative angle lifts nose climbing a bridge ramp!
    return Math.max(-0.28, Math.min(0.28, -Math.atan2(dzElev, 2.3)));
  }

  const lastPoolColorDirtyCount = new Int32Array(MAX_CART_LEVEL);
  const lastPoolColorSig = new Int32Array(MAX_CART_LEVEL);
  const curPoolColorSig = new Int32Array(MAX_CART_LEVEL);
  let lastCartColorKey = "";
  function syncCartMeshes() {
    if (!cartsEnabled) return;
    let foundSelected = false;
    const motionFade = altitudeFade(currentAltitude, VEHICLE_MOTION_FULL_ALT, VEHICLE_MOTION_END_ALT);
    syncedMotionFade = motionFade;
    const showWheels = !analysisHideTraffic && currentAltitude < 245;
    const colorKey = `${isClassicStyle() ? 1 : 0}|${conduitView}|${selectedCartId ?? ""}|${activeCarts.length}`;
    const cartColorsChanged = colorKey !== lastCartColorKey;
    if (cartColorsChanged) {
      lastCartColorKey = colorKey;
      lastPoolColorDirtyCount.fill(0);
    }
    curPoolColorSig.fill(0);

    // Zero-alloc count reset across all 10 Sumer-Steampunk cart level pools (`L1 → L10`)
    _levelCounts.fill(0);
    // Warm Dawn-gold escort lanterns appear ONLY on recorded major & monument/Citadel-bound convoys (routine carts stay calm).
    const showLanterns = !analysisHideTraffic && currentAltitude < 225;
    const showSteam = !analysisHideTraffic && currentAltitude < 225;
    const zoomLift = cartZoomScaleLift();
    for (const load of loads.values()) load.count=0;
    const puffPosArr = steamPuffPosAttr.array as Float32Array;
    const puffParamArr = steamPuffParamAttr.array as Float32Array;
    let lanternIdx = 0;
    let puffIdx = 0;
    let wheelIdx = 0;

    for (let i = 0; i < activeCarts.length; i++) {
      const c = activeCarts[i]!;
      if (!c.visible) continue;
      const lvlIdx = Math.max(0, Math.min(MAX_CART_LEVEL - 1, c.cartLevel - 1));
      const pool = leveledCartPools[lvlIdx]!;
      const classic = isClassicStyle();
      const asset = classic ? null : leveledCartSet.get(lvlIdx + 1);
      const idx = _levelCounts[lvlIdx]!;
      if (idx >= MAX_CARTS) continue;

      const baseY = roadElevationAt(c.worldX, c.worldZ);
      const moveWeight = Math.max(0, Math.min(1, c.curSpeedFactor));
      let bobY = 0;
      let pitchRad = 0;
      let rollRad = 0;
      const isRailNow = !classic && Boolean(asset?.isRail);
      const isSteamNow = !classic && Boolean(asset?.isSteam);
      const activeAxles = classic ? romanConvoys[lvlIdx]!.wheelAxles : asset!.wheelAxles;
      if (motionFade > 0) {
        if (isRailNow) {
          // Smooth gliding rail-coach / steam-tram suspension (gentle rail-joint rhythmic cadence + sleek subtle inward rail cant!)
          const rp = c.distTraveled * 0.92 + c.runtimeId * 1.3;
          bobY = Math.abs(Math.sin(rp)) * 0.010 * moveWeight;
          pitchRad += Math.sin(rp) * 0.008 * moveWeight;
          rollRad = Math.max(-0.045, Math.min(0.045, -c.turnRate * 0.022 * moveWeight));
        } else if (isSteamNow) {
          // Rhythmic steam-piston chug cadence + subtle boiler micro-vibration + outward curve lean
          const sp = simClock * 13.0 * (0.25 + 0.75 * moveWeight) + c.runtimeId * 1.9;
          bobY = Math.abs(Math.sin(sp)) * (0.008 + 0.022 * moveWeight);
          pitchRad += Math.sin(sp) * 0.018 * (0.3 + 0.7 * moveWeight);
          rollRad = Math.sin(sp * 2.0) * 0.008 * moveWeight + Math.max(-0.075, Math.min(0.075, c.turnRate * 0.044 * moveWeight));
        } else {
          // Tactile timber/draft cart spring suspension bounce on stone cobbles + natural curve-banking roll!
          const cp = c.distTraveled * 1.45 + c.runtimeId * 1.7;
          bobY = Math.abs(Math.sin(cp)) * 0.044 * moveWeight;
          pitchRad += Math.sin(cp) * 0.024 * moveWeight;
          rollRad = Math.max(-0.085, Math.min(0.085, c.turnRate * 0.052 * moveWeight));
        }
        bobY *= motionFade;
        pitchRad *= motionFade;
        rollRad *= motionFade;
      }
      const railSeatLift = isRailNow && activeRoadAppearance === "lapis_tramway" ? 0.018 : 0;

      const isSel = selectedCartId === c.trip.id;
      const convoySpec = SHIPMENT_CONVOY_STYLE[c.convoyTier];
      const tierScale =
        isSel || c.convoyTier === "routine"
          ? 1.0
          : isRailNow
            ? 1 + (convoySpec.scaleMult - 1) * 0.35
            : baseY > 0.12
              ? 1 + (convoySpec.scaleMult - 1) * 0.5
              : convoySpec.scaleMult;
      const sc = (isSel ? 1.24 : 0.94) * zoomLift * tierScale;
      c.visualScale = sc;
      // The chassis rides the line between its end axles, so wheels stay under it over a bridge crest.
      let rearZ = 0, frontZ = 0;
      for (let ai = 0; ai < activeAxles.length; ai++) {
        const z = activeAxles[ai]!.z * sc;
        if (ai === 0 || z < rearZ) rearZ = z;
        if (ai === 0 || z > frontZ) frontZ = z;
      }
      let y: number;
      if (frontZ - rearZ > 0.5) {
        const sinY = Math.sin(c.yaw), cosY = Math.cos(c.yaw);
        const rearY = roadElevationAt(c.worldX + sinY * rearZ, c.worldZ + cosY * rearZ);
        const rise = roadElevationAt(c.worldX + sinY * frontZ, c.worldZ + cosY * frontZ) - rearY;
        y = rearY - (rise * rearZ) / (frontZ - rearZ);
        pitchRad -= Math.max(-0.28, Math.min(0.28, Math.atan2(rise, frontZ - rearZ)));
      } else {
        y = baseY;
        pitchRad += sampleRoadSlopePitch(c.worldX, c.worldZ, c.yaw);
      }
      y += railSeatLift + bobY;
      c.worldY = y;
      _pos.set(c.worldX, y, c.worldZ);
      _quat.setFromAxisAngle(_up, c.yaw);
      if (pitchRad !== 0) {
        _cartBobQuat.setFromAxisAngle(_cartXAxis, pitchRad);
        _quat.multiply(_cartBobQuat);
      }
      if (rollRad !== 0) {
        _cartRollQuat.setFromAxisAngle(_cartZAxis, rollRad);
        _quat.multiply(_cartRollQuat);
      }
      _scale.set(sc, sc, sc);
      _mat4.compose(_pos, _quat, _scale);

      pool.body.setMatrixAt(idx, _mat4);
      pool.metal.setMatrixAt(idx, _mat4);
      if (classic) {
        // Keep warm sunlit cedar, linen canopy & natural draft-animal colors (no cold blue-steel locomotive tint!).
        _convoyBodyCol.setHex(c.convoyTier === "monument" ? 0xfff0d4 : 0xffffff);
        _convoyMetalCol.setHex(c.convoyTier === "routine" ? 0xffffff : 0xffe6b8);
        if (conduitView === "trade") {
          _convoyBodyCol.multiplyScalar(1.34);
          _convoyMetalCol.multiplyScalar(1.18);
        }
        _convoyEmissiveCol.copy(_white);
      } else if (c.convoyTier === "monument") {
        _convoyBodyCol.copy(_monumentBodyTint);
        _convoyMetalCol.copy(_grandMetalTint);
        _convoyEmissiveCol.copy(_monumentEmissiveTint);
      } else if (c.convoyTier === "major") {
        _convoyBodyCol.copy(_majorBodyTint);
        _convoyMetalCol.copy(_grandMetalTint);
        _convoyEmissiveCol.copy(_majorEmissiveTint);
      } else {
        _convoyBodyCol.copy(_white);
        _convoyMetalCol.copy(_white);
        _convoyEmissiveCol.copy(_white);
      }
      pool.body.setColorAt(idx, _convoyBodyCol);
      pool.metal.setColorAt(idx, _convoyMetalCol);
      const tierCode = c.convoyTier === "monument" ? 3 : c.convoyTier === "major" ? 2 : 1;
      curPoolColorSig[lvlIdx] = (Math.imul(curPoolColorSig[lvlIdx]! ^ c.runtimeId, 2654435761) + tierCode) | 0;
      if (classic) {
        const gaitFreq = c.cartLevel <= 6 ? 2.4 : 3.0;
        pool.gait.setXY(idx, c.distTraveled * gaitFreq + c.runtimeId * 1.7, moveWeight);
      }
      if (!classic && convoySpec.escortLantern && showLanterns && lanternIdx < MAX_CARTS) {
        const lamp = getConvoyLight(lvlIdx) ?? _fallbackLampOffset;
        const pulse = sc * convoySpec.lanternScale * (0.94 + 0.08 * Math.sin(simClock * 2.8 + c.runtimeId * 1.3));
        _pos.copy(lamp).applyMatrix4(_mat4);
        loadMatrix.makeScale(pulse, pulse, pulse).setPosition(_pos);
        convoyLanternMesh.setMatrixAt(lanternIdx++, loadMatrix);
      }
      if (!classic || c.cartLevel >= 9) {
        const load = loadFor(c.trip.good);
        load.setMatrixAt(load.count++, loadMatrix.multiplyMatrices(_mat4, classic ? rearChest : pool.mount));
      }
      if (!classic && pool.emissive) {
        pool.emissive.setMatrixAt(idx, _mat4);
        pool.emissive.setColorAt(idx, _convoyEmissiveCol);
      }
      _levelCounts[lvlIdx] = idx + 1;

      // Physically distance-synced spinning spoked wheels across every axle of every visible cart!
      if (showWheels && activeAxles.length > 0) {
        const wheelYaw = c.yaw;
        for (let ai = 0; ai < activeAxles.length && wheelIdx + 1 < MAX_WHEEL_SPOKES; ai++) {
          const ax = activeAxles[ai]!;
          const spRad = ax.radius * sc;
          const spinRad = c.distTraveled / spRad;
          _wheelSpinQuat.setFromAxisAngle(_cartXAxis, spinRad);
          const steer = !isRailNow && ax.z > 0 ? Math.max(-.25, Math.min(.25, c.turnRate*.22)) : 0;
          _wheelQuat.setFromAxisAngle(_up,wheelYaw+steer).multiply(_wheelSpinQuat);
          const spThick = (ax.thick + 0.044) * sc;
          for (const side of WHEEL_SIDES) {
            // The deck rides on springs. Axles follow the pavement at
            // each tire independently, also on the bridge approaches.
            _wheelOffset.set(side*ax.halfTrack*sc,0,ax.z*sc).applyAxisAngle(_up,wheelYaw);
            const wx=c.worldX+_wheelOffset.x, wz=c.worldZ+_wheelOffset.z;
            _pos.set(wx, roadElevationAt(wx,wz)+railSeatLift+spRad,wz);
            _scale.set(spThick, spRad, spRad);
            _mat4.compose(_pos, _wheelQuat, _scale);
            wheelSpokeMesh.setMatrixAt(wheelIdx, _mat4);
            wheelIdx++;
          }
        }
      }

      // Airy radial-feathered warm-ivory steam wisp billboards curling gracefully aft behind L6–L10 stacks (ZERO snowballs!)
      if(!classic && showSteam && !isSteamNow && moveWeight>.14 && puffIdx<MAX_STEAM_PUFFS){
        const age=(simClock*1.52+c.runtimeId*.23)%1;
        const tail=(.8+age*1.35)*sc;
        puffPosArr[puffIdx*3]=c.worldX-Math.sin(c.yaw)*tail;
        puffPosArr[puffIdx*3+1]=baseY+.08+.46*age;
        puffPosArr[puffIdx*3+2]=c.worldZ-Math.cos(c.yaw)*tail;
        puffParamArr[puffIdx*4]=age;
        puffParamArr[puffIdx*4+1]=(.39+age*.53)*moveWeight;
        puffParamArr[puffIdx*4+2]=.34;
        puffParamArr[puffIdx*4+3]=age*3;
        puffIdx++;
      }
      if (!classic && showSteam && isSteamNow && asset && asset.steamVents.length > 0 && puffIdx < MAX_STEAM_PUFFS) {
        const sinY = Math.sin(c.yaw);
        const cosY = Math.cos(c.yaw);
        const puffsPerVent = asset.steamVents.length > 1 ? 4 : 5;
        const aftFactor = 0.25 + 0.75 * moveWeight;
        for (let v = 0; v < asset.steamVents.length; v++) {
          const [vx, vy, vz] = asset.steamVents[v]!;
          const worldVentX = c.worldX + (vx * cosY + vz * sinY) * sc;
          const worldVentY = y + vy * sc;
          const worldVentZ = c.worldZ + (-vx * sinY + vz * cosY) * sc;
          for (let p = 0; p < puffsPerVent && puffIdx < MAX_STEAM_PUFFS; p++) {
            const age = (((simClock * 0.56 + c.runtimeId * 0.23 + v * 0.37 + p / puffsPerVent) % 1) + 1) % 1;
            const rise = (0.10 + Math.pow(age, 0.88) * 2.15) * sc;
            const driftAft = Math.pow(age, 1.08) * 1.85 * aftFactor * sc;
            const sway = Math.sin(simClock * 2.1 + c.runtimeId + p * 2.1 + age * 2.4) * 0.22 * age * sc;
            const puffSize = (0.46 + Math.pow(age, 0.75) * 1.47) * sc;
            const seed = ((c.runtimeId * 0.371 + v * 0.217 + p * 0.618) % 1 + 1) % 1;
            const rot = seed * 6.2831 + age * (seed > 0.5 ? 1.4 : -1.4);
            puffPosArr[puffIdx * 3] = worldVentX - sinY * driftAft + cosY * sway;
            puffPosArr[puffIdx * 3 + 1] = worldVentY + rise;
            puffPosArr[puffIdx * 3 + 2] = worldVentZ - cosY * driftAft - sinY * sway;
            puffParamArr[puffIdx * 4] = age;
            puffParamArr[puffIdx * 4 + 1] = puffSize;
            puffParamArr[puffIdx * 4 + 2] = seed;
            puffParamArr[puffIdx * 4 + 3] = rot;
            puffIdx++;
          }
        }
      }



      if (isSel) {
        cartRingMesh.position.set(c.worldX, y + 0.14, c.worldZ);
        cartRingDesiredVisible = true;
        cartRingMesh.visible = !hudHidden;
        foundSelected = true;
      }
    }

    const classicNow = isClassicStyle();
    // Append distance-synced spinning spoked wheels for visible 2-wheeled Racing Chariots!
    if (showWheels && classicNow && chariotBodyMesh.visible && chariotStates.length > 0 && romanChariot.wheelAxles.length > 0) {
      const chSc = 0.95;
      const ax = romanChariot.wheelAxles[0]!;
      const spRad = ax.radius * chSc;
      const spThick = (ax.thick + 0.044) * chSc;
      const ts = chariotTrackSite;
      const avgR = ts ? (ts.rx + ts.rz) * 0.5 : 1;
      const chDist = monumentClockSec * 0.42 * avgR;
      for (let ci = 0; ci < chariotStates.length && wheelIdx + 1 < MAX_WHEEL_SPOKES; ci++) {
        const ch = chariotStates[ci]!;
        if (!ch.visible) continue;
        const spinRad = (chDist + ci * 1.7) / spRad;
        _wheelSpinQuat.setFromAxisAngle(_cartXAxis, spinRad);
        _wheelQuat.setFromAxisAngle(_up, ch.yaw).multiply(_wheelSpinQuat);
        for (const side of WHEEL_SIDES) {
          _wheelOffset.set(side * ax.halfTrack * chSc, 0, ax.z * chSc).applyAxisAngle(_up, ch.yaw);
          _pos.set(ch.x + _wheelOffset.x, ch.y + spRad, ch.z + _wheelOffset.z);
          _scale.set(spThick, spRad, spRad);
          _mat4.compose(_pos, _wheelQuat, _scale);
          wheelSpokeMesh.setMatrixAt(wheelIdx, _mat4);
          wheelIdx++;
        }
      }
    }
    for(const load of loads.values()){
      load.visible = vehiclesVisible() && load.count > 0;
      if (load.visible) load.instanceMatrix.needsUpdate=true;
    }
    wheelSpokeMesh.visible = showWheels && wheelIdx > 0;
    wheelSpokeMesh.count = wheelIdx;
    if (wheelIdx > 0) {
      // Wheel colors are initialized to white once; avoid redundant GPU color buffer uploads every frame.
      wheelSpokeMesh.instanceMatrix.needsUpdate = true;
    }

    steamPuffGeo.instanceCount = puffIdx;
    steamPuffMesh.visible = showSteam && puffIdx > 0;
    if (puffIdx > 0) {
      steamPuffPosAttr.needsUpdate = true;
      steamPuffParamAttr.needsUpdate = true;
    }

    convoyLanternMesh.visible = !classicNow && showLanterns && lanternIdx > 0;
    convoyLanternMesh.count = lanternIdx;
    if (lanternIdx > 0) convoyLanternMesh.instanceMatrix.needsUpdate = true;

    if (!foundSelected) {
      cartRingDesiredVisible = false;
      cartRingMesh.visible = false;
    }

    const showPoolVehicles = vehiclesVisible();
    for (let lvlIdx = 0; lvlIdx < MAX_CART_LEVEL; lvlIdx++) {
      const pool = leveledCartPools[lvlIdx]!;
      const cnt = _levelCounts[lvlIdx]!;
      const prevCnt = pool.body.count;
      pool.body.count = cnt;
      pool.body.visible = showPoolVehicles && cnt > 0;
      pool.metal.count = cnt;
      pool.metal.visible = showPoolVehicles && cnt > 0;
      if (pool.emissive) {
        pool.emissive.count = classicNow ? 0 : cnt;
        pool.emissive.visible = !classicNow && showPoolVehicles && cnt > 0;
      }
      if (cnt > 0 || prevCnt > 0) {
        pool.body.instanceMatrix.needsUpdate = true;
        pool.metal.instanceMatrix.needsUpdate = true;
        if (classicNow) pool.gait.needsUpdate = true;
        const sig = curPoolColorSig[lvlIdx]!;
        const needColorUpload = cartColorsChanged || cnt > lastPoolColorDirtyCount[lvlIdx]! || sig !== lastPoolColorSig[lvlIdx]!;
        if (needColorUpload) {
          lastPoolColorDirtyCount[lvlIdx] = cnt;
          lastPoolColorSig[lvlIdx] = sig;
          if (pool.body.instanceColor) pool.body.instanceColor.needsUpdate = true;
          if (pool.metal.instanceColor) pool.metal.instanceColor.needsUpdate = true;
          if (pool.emissive?.instanceColor) pool.emissive.instanceColor.needsUpdate = true;
        }
        if (pool.emissive) {
          pool.emissive.instanceMatrix.needsUpdate = true;
        }
      }
    }
    lastUploadedCartZoomLift = zoomLift;
  }

  function syncGiftRiderMeshes() {
    if (!cartsEnabled) return;
    if (!giftRiderPool) return;
    const motionFade = altitudeFade(currentAltitude, VEHICLE_MOTION_FULL_ALT, VEHICLE_MOTION_END_ALT);
    const showPennants = !analysisHideTraffic && motionFade > 0;
    const updateRoofColors = giftRiderColorsDirty;
    let cnt = 0;
    for (let i = 0; i < activeGiftRiders.length && cnt < MAX_GIFT_RIDERS; i++) {
      const r = activeGiftRiders[i]!;
      if (!r.visible) continue;
      const baseY = roadElevationAt(r.worldX, r.worldZ);
      const slopePitch = sampleRoadSlopePitch(r.worldX, r.worldZ, r.yaw);
      const moveWeight = Math.max(0, Math.min(1, r.curSpeedFactor));
      // Lively 3-beat galloping stride + saddle pitch + inward corner banking lean!
      const gallopPhase = r.distTraveled * 1.48 + r.runtimeId * 1.9;
      const bobY = Math.pow(Math.abs(Math.sin(gallopPhase)), 0.72) * 0.115 * moveWeight * motionFade;
      const gallopPitch = Math.sin(gallopPhase - 0.55) * 0.075 * moveWeight * motionFade;
      const bankRoll = Math.max(-0.14, Math.min(0.14, -r.turnRate * 0.085 * moveWeight)) * motionFade;
      r.worldY = baseY + bobY;

      const isSel = selectedCartId === r.trip.id;
      const sc = giftRiderPool.isDedicated ? (isSel ? 1.38 : 1.08) : 0.88;
      _pos.set(r.worldX, r.worldY, r.worldZ);
      _quat.setFromAxisAngle(_up, r.yaw);
      const totalPitch = slopePitch + gallopPitch;
      if (totalPitch !== 0) {
        _cartBobQuat.setFromAxisAngle(_cartXAxis, totalPitch);
        _quat.multiply(_cartBobQuat);
      }
      if (bankRoll !== 0) {
        _cartRollQuat.setFromAxisAngle(_cartZAxis, bankRoll);
        _quat.multiply(_cartRollQuat);
      }
      _scale.set(sc, sc, sc);
      _mat4.compose(_pos, _quat, _scale);

      giftRiderPool.body.setMatrixAt(cnt, _mat4);
      giftRiderPool.gait.setXY(cnt, r.distTraveled * 3.2 + r.runtimeId * 1.9, moveWeight);
      if (giftRiderPool.roof) {
        giftRiderPool.roof.setMatrixAt(cnt, _mat4);
        if (updateRoofColors) {
          _col.setHex(r.senderColorHex);
          giftRiderPool.roof.setColorAt(cnt, _col);
        }
      }
      if (showPennants) {
        const flutterYaw = Math.sin(simClock * 10.5 + r.runtimeId * 2.1) * (0.14 + 0.18 * moveWeight);
        const flutterPitch = Math.cos(simClock * 7.8 + r.runtimeId * 1.3) * 0.07;
        _pennantOffset.set(0.22 * sc, 1.36 * sc, -0.14 * sc).applyQuaternion(_quat);
        _pos.set(r.worldX + _pennantOffset.x, r.worldY + _pennantOffset.y, r.worldZ + _pennantOffset.z);
        _pennantQuat.copy(_quat);
        _cartBobQuat.setFromAxisAngle(_up, flutterYaw);
        _pennantQuat.multiply(_cartBobQuat);
        _cartRollQuat.setFromAxisAngle(_cartXAxis, flutterPitch);
        _pennantQuat.multiply(_cartRollQuat);
        // The silk furls with altitude before it leaves.
        _scale.set(sc * motionFade, sc * motionFade, sc * (0.85 + 0.25 * moveWeight) * motionFade);
        _mat4.compose(_pos, _pennantQuat, _scale);
        riderPennantMesh.setMatrixAt(cnt, _mat4);
        if (updateRoofColors) {
          _col.setHex(r.senderColorHex);
          riderPennantMesh.setColorAt(cnt, _col);
        }
      }
      cnt++;
      if (isSel) {
        cartRingMesh.position.set(r.worldX, r.worldY + 0.14, r.worldZ);
        cartRingDesiredVisible = true;
        cartRingMesh.visible = !hudHidden;
      }
    }
    const showRiderVehicles = vehiclesVisible();
    const prevCnt = giftRiderPool.body.count;
    giftRiderPool.body.count = cnt;
    giftRiderPool.body.visible = showRiderVehicles && cnt > 0;
    if (cnt > 0 || prevCnt > 0) {
      giftRiderPool.body.instanceMatrix.needsUpdate = true;
      giftRiderPool.gait.needsUpdate = true;
    }
    if (giftRiderPool.roof) {
      giftRiderPool.roof.count = cnt;
      giftRiderPool.roof.visible = showRiderVehicles && cnt > 0;
      if (cnt > 0 || prevCnt > 0) {
        giftRiderPool.roof.instanceMatrix.needsUpdate = true;
        if (updateRoofColors && giftRiderPool.roof.instanceColor) {
          giftRiderPool.roof.instanceColor.needsUpdate = true;
        }
      }
    }
    riderPennantMesh.visible = showPennants && cnt > 0;
    riderPennantMesh.count = showPennants ? cnt : 0;
    if (showPennants && (cnt > 0 || prevCnt > 0)) {
      riderPennantMesh.instanceMatrix.needsUpdate = true;
      if (updateRoofColors && riderPennantMesh.instanceColor) {
        riderPennantMesh.instanceColor.needsUpdate = true;
      }
    }
    giftRiderColorsDirty = false;
  }

  function syncWalkerMeshes() {
    pedestrians.begin();
    for (let i=0; i<activeWalkers.length; i++) {
      const w = activeWalkers[i]!;
      const meta = streetWalkerPickMeta(w, i);
      // Use the route odometer, including pauses. The motion system owns
      // the existing contact shadow at the pavement elevation.
      pedestrians.person(w.worldX,w.worldY-.045,w.worldZ,w.yaw,meta.roleIdx,w.phase,
        w.pauseTimer>0 ? 0 : 1,i,false,meta);
    }
    pedestrians.finish();
    const crowdScale = altitudeFade(currentAltitude, WALKER_SHRINK_ALT, WALKER_CULL_ALT);
    syncedCrowdScale = crowdScale;
    scaleCrowd(pedestrians.group, crowdScale);
    // Sync Monument Specialist Walkers strolling naturally between nearby buildings & plaza corners.
    monumentWalkers.begin();
    for (let i = 0; i < monumentWalkerStates.length; i++) {
      const st = monumentWalkerStates[i]!;
      monumentWalkers.person(st.x, st.y, st.z, st.yaw, st.role, st.phase, st.speed, i, true, {
        id: st.id,
        role: st.role as PickedWalkerInfo["role"],
        label: st.label,
        homeRole: st.siteName,
        targetRole: st.targetName,
        cargoGood: null,
        agentSeat: null,
      });
    }
    monumentWalkers.finish();
    scaleCrowd(monumentWalkers.group, crowdScale);
    // Sync 2-wheeled Racing Chariots circling Hippodrome / Citadel Forum (#952).
    chariotStates.length = 0;
    let cCnt = 0;
    if (chariotTrackSite && cartsEnabled && isClassicStyle()) {
      const ts = chariotTrackSite;
      const cosT = Math.cos(ts.yaw);
      const sinT = Math.sin(ts.yaw);
      const numChariots = ts.name === "Hippodrome" ? 4 : 2;
      for (let ci = 0; ci < numChariots && cCnt < MAX_CHARIOTS; ci++) {
        const ang = monumentClockSec * 0.42 + (ci / numChariots) * Math.PI * 2;
        const lx = Math.cos(ang) * ts.rx;
        const lz = Math.sin(ang) * ts.rz;
        const wx = ts.x + lx * cosT + lz * sinT;
        const wz = ts.z - lx * sinT + lz * cosT;
        const ldx = -Math.sin(ang) * ts.rx;
        const ldz = Math.cos(ang) * ts.rz;
        const wdx = ldx * cosT + ldz * sinT;
        const wdz = -ldx * sinT + ldz * cosT;
        const yaw = Math.atan2(wdx, wdz);
        const wy = 0.14;
        const chDist = monumentClockSec * 0.42 * ((ts.rx + ts.rz) * 0.5);
        const gallop = Math.abs(Math.sin(chDist * 1.48 + ci * 1.7));
        _pos.set(wx, wy + gallop * 0.07 * altitudeFade(currentAltitude, VEHICLE_MOTION_FULL_ALT, VEHICLE_MOTION_END_ALT), wz);
        _quat.setFromAxisAngle(_up, yaw);
        _scale.set(0.95, 0.95, 0.95);
        _mat4.compose(_pos, _quat, _scale);
        chariotBodyMesh.setMatrixAt(cCnt, _mat4);
        chariotMetalMesh.setMatrixAt(cCnt, _mat4);
        chariotGait.setXY(cCnt, chDist * 2.8 + ci * 1.7, 1.0);
        chariotStates.push({ id: `chariot-${ci}`, x: wx, y: wy, z: wz, yaw, siteName: ts.name, visible: true });
        cCnt++;
      }
      chariotBodyMesh.instanceMatrix.needsUpdate = true;
      chariotMetalMesh.instanceMatrix.needsUpdate = true;
      chariotGait.needsUpdate = true;
    }
    chariotBodyMesh.count = cCnt;
    chariotMetalMesh.count = cCnt;
    const showChariots = cCnt > 0 && cartsEnabled && isClassicStyle() && !analysisHideTraffic;
    chariotBodyMesh.visible = showChariots;
    chariotMetalMesh.visible = showChariots;
  }

  /** Whether a depot has room for the next departure. Reads the buckets of the current step. */
  function isOriginClearNow(x: number, z: number, minD: number): boolean {
    const dSqMin = minD * minD;
    const gx = Math.floor(x / TRAFFIC_CELL);
    const gz = Math.floor(z / TRAFFIC_CELL);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const bk = cellKey(gx + dx, gz + dz);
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
  }

  /**
   * Advance persistent carts, horseback gift riders & multi-block sidewalk walkers:
   *   - P0-1 FIX: Builds unified spatial buckets over stable arrays and DEFERS array compaction until AFTER BOTH passes finish!
   *   - P0-5 FIX: Per-origin departure clearance check, true `v = 0` headway stop + 1.2s deadlock breaker, ID tiebreak on `dSq < 1e-4`,
   *     and clean depot turnaround pause instead of `t % 1.0` teleportation!
   *   - P1-4 FIX: Analytic curve tangent `yaw` (zero sideways crabbing!).
   */
  function stepCarts(dtSec: number, speed: number, upload: boolean) {
    const dt = dtSec * Math.max(0.5, speed);
    monumentClockSec += dt;
    stepMonumentWalkers(dt);
    const headwaySq = MIN_CART_HEADWAY * MIN_CART_HEADWAY;

    // 1. Reusable spatial cell buckets over STABLE arrays (ZERO per-frame GC allocation & ZERO stale indices!)
    const cellSize = TRAFFIC_CELL;
    clearBuckets(_cartBuckets);
    clearBuckets(_riderBuckets);
    for (let i = 0; i < activeCarts.length; i++) {
      const c = activeCarts[i]!;
      if (!c.visible) continue;
      const k = cellKey(Math.floor(c.worldX / cellSize), Math.floor(c.worldZ / cellSize));
      let list = _cartBuckets.get(k);
      if (!list) { list = []; _cartBuckets.set(k, list); }
      list.push(i);
    }
    for (let i = 0; i < activeGiftRiders.length; i++) {
      const r = activeGiftRiders[i]!;
      if (!r.visible) continue;
      const k = cellKey(Math.floor(r.worldX / cellSize), Math.floor(r.worldZ / cellSize));
      let list = _riderBuckets.get(k);
      if (!list) { list = []; _riderBuckets.set(k, list); }
      list.push(i);
    }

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
            const bk = cellKey(Math.floor(c.worldX / cellSize), Math.floor(c.worldZ / cellSize));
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
      // Avoid advancing straight through the vehicle ahead when a depot
      // queue lasts longer than the junction tie-break timer.
      let behindConvoy = false;
      c.escapeTimer = Math.max(0, c.escapeTimer - dt);
      {
        const fwdX = Math.sin(c.yaw);
        const fwdZ = Math.cos(c.yaw);
        const gx = Math.floor(c.worldX / cellSize);
        const gz = Math.floor(c.worldZ / cellSize);

        outerCart: for (let dx = -1; dx <= 1; dx++) {
          for (let dz = -1; dz <= 1; dz++) {
            const bk = cellKey(gx + dx, gz + dz);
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
                  behindConvoy = true;
                  const stopGap=4.15+.52*(.5+.5*Math.sin(13.71*c.runtimeId));
                  const gap = Math.max(0, ahead - stopGap);
                  speedFactor = Math.min(speedFactor, gap / (MIN_CART_HEADWAY - stopGap),
                    gap / Math.max(0.001, c.worldSpeed * dt));
                  if (speedFactor === 0) break outerCart;
                } else if (headingDot > -0.35 && dSq < 20.25 && lat < 2.2) {
                  // Crossing junction: higher runtimeId yields unless already escaping
                  if (o.runtimeId < c.runtimeId && (c.escapeTimer <= 0 || o.escapeTimer > 0)) {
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
          if (!behindConvoy && c.waitSec >= 1.2) {
            c.escapeTimer = 1.65;
            c.waitSec = 0;
            speedFactor = 0.78;
          }
        } else {
          c.waitSec = 0;
        }
      }

      // Brake immediately, then roll back into motion without snapping
      // wheel rotation and body roll to cruising speed in a single frame.
      speedFactor = Math.min(speedFactor, c.curSpeedFactor + dt * 2.85);
      const pace = 0.94 + 0.06 * Math.sin(c.distTraveled * 0.11 + c.runtimeId * 2.4);
      const stepDist = c.worldSpeed * pace * speedFactor * dt;
      c.t += stepDist / c.pathLen;
      c.distTraveled += stepDist;
      c.curSpeedFactor = speedFactor;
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
          c.turnRate = 0;
          c.spawnDelay = 1.8 + (c.runtimeId % 5) * 0.35;
        }
      }

      if (c.visible) {
        const sample = samplePolyline(c.path, Math.min(1, c.t));
        c.worldX = sample.x;
        c.worldZ = sample.z;
        // Smooth look-ahead tangent yaw smoothing + tracked turn rate for curve-banking roll!
        const prevYaw = c.yaw;
        c.yaw = lerpAngle(c.yaw, sample.yaw, Math.min(1, dt * 11.5));
        const rawTurn = dt > 1e-4 ? wrapAngleDelta(c.yaw, prevYaw) / dt : 0;
        c.turnRate += (Math.max(-2.5, Math.min(2.5, rawTurn)) - c.turnRate) * Math.min(1, dt * 8.0);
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
            giftRiderColorsDirty = true;
            r.t = 0.0;
            r.waitSec = 0;
            r.escapeTimer = 0;
            const s0 = samplePolyline(r.path, 0);
            r.worldX = s0.x;
            r.worldZ = s0.z;
            r.yaw = s0.yaw;
            // Register newly departed rider into `_riderBuckets` on the exact same frame!
            const bk = cellKey(Math.floor(r.worldX / cellSize), Math.floor(r.worldZ / cellSize));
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
            const bk = cellKey(gx + dx, gz + dz);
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

      const rPace = 0.94 + 0.06 * Math.sin(r.distTraveled * 0.17 + r.runtimeId * 3.1);
      const rStepDist = r.worldSpeed * rPace * rSpeedFactor * dt;
      r.t += rStepDist / r.pathLen;
      r.distTraveled += rStepDist;
      r.curSpeedFactor = rSpeedFactor;
      if (r.t >= 1.0) {
        completedTripsCount++;
        giftRiderColorsDirty = true;
        if (r.daySpawned < lastDay) {
          r.visible = false;
        } else {
          r.visible = false;
          r.t = 0.0;
          r.waitSec = 0;
          r.escapeTimer = 0;
          r.turnRate = 0;
          r.spawnDelay = 1.6 + (r.runtimeId % 4) * 0.35;
        }
      }
      if (r.visible) {
        const sample = samplePolyline(r.path, Math.min(1, r.t));
        r.worldX = sample.x;
        r.worldZ = sample.z;
        const prevYaw = r.yaw;
        r.yaw = lerpAngle(r.yaw, sample.yaw, Math.min(1, dt * 12.5));
        const rawTurn = dt > 1e-4 ? wrapAngleDelta(r.yaw, prevYaw) / dt : 0;
        r.turnRate += (Math.max(-2.8, Math.min(2.8, rawTurn)) - r.turnRate) * Math.min(1, dt * 9.0);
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
    if (rWrite !== activeGiftRiders.length) giftRiderColorsDirty = true;
    activeGiftRiders.length = rWrite;

    // 5. Advance multi-block sidewalk & Forum walkers smoothly!
    if (!upload) return;

    syncCartMeshes();
    syncGiftRiderMeshes();
    syncContactShadows();
  }

  interface AnimatedPolylineSample {
    x: number;
    y: number;
    roadY: number;
    z: number;
    angle: number;
    cumDist: number;
    overWater: boolean;
  }

  interface AnimatedPolylineTrack {
    kind: "poly";
    samples: AnimatedPolylineSample[];
    routeIdx: number;
    totalLen: number;
    spacing: number;
    speed: number;
    scale: number;
    colorHex: number;
  }

  interface AnimatedArcTrack {
    kind: "arc";
    fromX: number;
    fromZ: number;
    dx: number;
    dz: number;
    perpX: number;
    perpZ: number;
    lateralBend: number;
    baseY: number;
    apexY: number;
    arcOffsetY: number;
    routeIdx: number;
    yaw: number;
    count: number;
    speed: number;
    scale: number;
    colorHex: number;
    corridorId?: string;
    packetKind?: SignalPacketKind;
    fromSeat?: string;
    toSeat?: string;
    dwellSec?: number;
  }

  interface PickableParabolicArc {
    kind: "arc";
    info: OverlayArcPickInfo;
    fromX: number;
    fromZ: number;
    dx: number;
    dz: number;
    perpX: number;
    perpZ: number;
    lateralBend: number;
    baseY: number;
    apexY: number;
    arcOffsetY: number;
    hitRadius: number;
    boundCenterX: number;
    boundCenterY: number;
    boundCenterZ: number;
    boundRadiusSq: number;
  }

  interface PickablePipelineTrack {
    kind: "pipeline";
    info: OverlayArcPickInfo;
    points: readonly { x: number; y: number; z: number }[];
    hitRadius: number;
    boundCenterX: number;
    boundCenterY: number;
    boundCenterZ: number;
    boundRadiusSq: number;
  }

  type PickableOverlayArc = PickableParabolicArc | PickablePipelineTrack;

  type AnimatedArrowTrack = AnimatedPolylineTrack | AnimatedArcTrack;
  const animatedArrowTracks: AnimatedArrowTrack[] = [];
  const pickableArcs: PickableOverlayArc[] = [];
  let hoveredOverlayArcId: string | null = null;
  let overlayArrowClock = 0;
  let overlayRouteCounter = 0;

  interface RingSpec {
    x: number;
    z: number;
    scale: number;
    colorHex: number;
    seatKey?: string;
  }

  let cachedOverlaySegs: OverlaySegment[] = [];
  let cachedOverlayArrows: OverlayArrow[] = [];
  let cachedOverlayRings: RingSpec[] = [];
  let cachedOverlayBeacons: BeaconPinSpec[] = [];
  let cachedOverlaySourceDiscs: SourceDiscSpec[] = [];
  let cachedOverlaySelfDiamonds: SelfDiamondSpec[] = [];
  let cachedOverlayDiamondRings: RingSpec[] = [];
  let cachedOverlaySquareMarkers: RingSpec[] = [];
  let cachedOverlayBerthBollards: RingSpec[] = [];
  let cachedOverlayOrderRings: RingSpec[] = [];
  let activeRenderTier: "interactive" | "studio" | "cinema_4k" = "interactive";
  let focusSeats: ReadonlySet<string> | null = null;
  let focusDimOpacity = 0.15;
  let lastOverlayState: ObservatoryState | null = null;
  const prefersReducedMotion =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function findHoveredArcInfo(): OverlayArcPickInfo | null {
    if (!hoveredOverlayArcId) return null;
    for (let i = 0; i < pickableArcs.length; i++) {
      const a = pickableArcs[i]!;
      if (a.info.id === hoveredOverlayArcId) return a.info;
    }
    return null;
  }

  let lastSharedRingPacketCount = 0;

  function isEdgeInFocus(fromSeat: string | undefined, toSeat: string | undefined): boolean {
    if (!focusSeats || focusSeats.size === 0) return true;
    return (
      (fromSeat !== undefined && focusSeats.has(fromSeat)) ||
      (toSeat !== undefined && focusSeats.has(toSeat))
    );
  }

  function syncSelfSpireCollars() {
    let rIdx = lastSharedRingPacketCount;
    const hasHover = hoveredOverlayArcId !== null;
    const hasFocusSeats = focusSeats !== null && focusSeats.size > 0;
    const dimMix = Math.max(0.45, Math.min(0.92, 1.0 - focusDimOpacity));

    // 1. Concentric double-ring beacons ◎ for `order` endpoints
    const orderRings = cachedOverlayOrderRings;
    for (let i = 0; i < orderRings.length && rIdx < MAX_SHARED_RINGS; i++) {
      const or = orderRings[i]!;
      const seatInFocus = !hasFocusSeats || (or.seatKey !== undefined && focusSeats!.has(or.seatKey));
      const rScale = or.scale * (hasHover ? 0.94 : 1.0);
      _pos.set(or.x, roadElevationAt(or.x, or.z) + 0.21 + (i % 8) * 0.014, or.z);
      _quat.identity();
      _scale.set(rScale, 1, rScale);
      _mat4.compose(_pos, _quat, _scale);
      selfCollarRingMesh.setMatrixAt(rIdx, _mat4);
      _col.setHex(or.colorHex);
      if (!seatInFocus) _col.lerp(_dimSlate, dimMix);
      selfCollarRingMesh.setColorAt(rIdx, _col);
      rIdx++;
    }

    // 2. Rising collar rings on `self` HQ obelisk spires (speed 0.5)
    const selfDiamonds = cachedOverlaySelfDiamonds;
    const sdn = Math.min(MAX_SELF_DIAMONDS, selfDiamonds.length);
    const baseLift = 0.25;
    for (let i = 0; i < sdn && rIdx < MAX_SHARED_RINGS; i++) {
      const sd = selfDiamonds[i]!;
      const groundY = roadElevationAt(sd.x, sd.z) + baseLift;
      const spireH = Math.max(15.0, sd.y - groundY + 9.0);
      const phase = ((overlayArrowClock * 0.5) + i * 0.17) % 1;
      const collarY = groundY + phase * spireH * 0.88;
      const collarScale = (1.35 + phase * 0.78) * Math.max(0.95, sd.scale * 1.0);
      _pos.set(sd.x, collarY, sd.z);
      _quat.setFromAxisAngle(_up, phase * Math.PI * 0.25);
      _scale.set(collarScale, 1, collarScale);
      _mat4.compose(_pos, _quat, _scale);
      selfCollarRingMesh.setMatrixAt(rIdx, _mat4);
      _col.setHex(sd.colorHex);
      if (phase > 0.65) _col.lerp(_dimSlate, (phase - 0.65) * 1.4);
      selfCollarRingMesh.setColorAt(rIdx, _col);
      rIdx++;
    }

    selfCollarRingMesh.count = rIdx;
    selfCollarRingMesh.visible = overlayDesiredVisible && rIdx > 0;
    selfCollarRingMesh.instanceMatrix.needsUpdate = true;
    if (selfCollarRingMesh.instanceColor) selfCollarRingMesh.instanceColor.needsUpdate = true;
  }

  function syncMarketPingMarkers() {
    const squareMarkers = cachedOverlaySquareMarkers;
    const smn = Math.min(MAX_SIGNAL_MARKERS, squareMarkers.length);
    signalSquareMarkerMesh.count = smn;
    signalSquareMarkerMesh.visible = overlayDesiredVisible && smn > 0;
    if (smn === 0) return;
    const hasHover = hoveredOverlayArcId !== null;
    const hasFocusSeats = focusSeats !== null && focusSeats.size > 0;
    const dimMix = Math.max(0.45, Math.min(0.92, 1.0 - focusDimOpacity));
    const hoverFrom = findHoveredArcInfo()?.fromSeat ?? null;
    const hoverTo = findHoveredArcInfo()?.toSeat ?? null;

    // Deterministic expansion pulse synced to market packet arrival (speed 0.6), ZERO allocations
    const arrivalPulse = (overlayArrowClock * 0.6) % 1;
    const pingExpand = arrivalPulse < 0.35 ? 1.0 + Math.sin((arrivalPulse / 0.35) * Math.PI) * 0.38 : 1.0;

    for (let i = 0; i < smn; i++) {
      const sm = squareMarkers[i]!;
      const isEndpoint = hasHover && sm.seatKey !== undefined && (sm.seatKey === hoverTo || sm.seatKey === hoverFrom);
      const seatInFocus = !hasFocusSeats || (sm.seatKey !== undefined && focusSeats!.has(sm.seatKey));
      const rScale = sm.scale * pingExpand * (isEndpoint ? 1.24 : hasHover || !seatInFocus ? 0.88 : 1.0);
      _pos.set(sm.x, roadElevationAt(sm.x, sm.z) + 0.195 + Math.min(24, i) * 0.015, sm.z);
      _quat.identity();
      _scale.set(rScale, 1, rScale);
      _mat4.compose(_pos, _quat, _scale);
      signalSquareMarkerMesh.setMatrixAt(i, _mat4);
      _col.setHex(sm.colorHex);
      if (isEndpoint) _col.lerp(_hlWhite, 0.22);
      else if (hasHover || !seatInFocus) _col.lerp(_dimSlate, dimMix);
      signalSquareMarkerMesh.setColorAt(i, _col);
    }
    signalSquareMarkerMesh.instanceMatrix.needsUpdate = true;
    if (signalSquareMarkerMesh.instanceColor) signalSquareMarkerMesh.instanceColor.needsUpdate = true;
  }

  function syncAnimatedOverlayArrows() {
    if (animatedArrowTracks.length === 0) {
      arrowMesh.count = 0;
      signalSquarePacketMesh.count = 0;
      lastSharedRingPacketCount = 0;
      return;
    }
    const hasHover = hoveredOverlayArcId !== null;
    const hasFocusSeats = focusSeats !== null && focusSeats.size > 0;
    const dimMix = Math.max(0.45, Math.min(0.92, 1.0 - focusDimOpacity));
    let outIdx = 0;
    let sqIdx = 0;
    let crIdx = 0;
    const emitArcPacketAt = (
      tr: AnimatedArcTrack,
      rawT: number,
      effScale: number,
      isHighlighted: boolean,
      slotIdx: number,
    ) => {
      const t = 0.07 + rawT * 0.86;
      const arch = 4 * t * (1 - t);
      const archSlope = 4 * (1 - 2 * t);
      const bend = tr.lateralBend * arch;
      const px = tr.fromX + tr.dx * t + tr.perpX * bend;
      const pz = tr.fromZ + tr.dz * t + tr.perpZ * bend;
      const ribbonY = tr.baseY + tr.arcOffsetY + tr.apexY * arch + (isHighlighted ? 0.38 : 0);
      const tanX = tr.dx + tr.perpX * tr.lateralBend * archSlope;
      const tanY = tr.apexY * archSlope;
      const tanZ = tr.dz + tr.perpZ * tr.lateralBend * archSlope;
      setRibbonBasisQuat(tanX, tanY, tanZ, _quat, _arrowNorm);
      const normalLift = 0.22 + Math.min(48, tr.routeIdx) * 0.012 + (slotIdx % 4) * 0.004;
      _pos.set(
        px + _arrowNorm.x * normalLift,
        ribbonY + _arrowNorm.y * normalLift,
        pz + _arrowNorm.z * normalLift,
      );
      const envScale = effScale * (0.72 + 0.28 * arcWidthTaper(t));
      _scale.set(envScale, 1, envScale);
      _mat4.compose(_pos, _quat, _scale);

      const pk = tr.packetKind;
      if (pk === "square") {
        if (sqIdx < MAX_SIGNAL_PACKETS) {
          signalSquarePacketMesh.setMatrixAt(sqIdx, _mat4);
          signalSquarePacketMesh.setColorAt(sqIdx, _col);
          sqIdx++;
        }
      } else if (pk === "crown-ring") {
        if (crIdx < MAX_SHARED_RINGS - MAX_SELF_DIAMONDS) {
          selfCollarRingMesh.setMatrixAt(crIdx, _mat4);
          selfCollarRingMesh.setColorAt(crIdx, _col);
          crIdx++;
        }
      } else if (outIdx < MAX_OVERLAY_ARROWS) {
        arrowMesh.setMatrixAt(outIdx, _mat4);
        arrowMesh.setColorAt(outIdx, _col);
        outIdx++;
      }
    };

    for (let ti = 0; ti < animatedArrowTracks.length; ti++) {
      const tr = animatedArrowTracks[ti]!;
      if (tr.kind === "poly") {
        if (outIdx >= MAX_OVERLAY_ARROWS) continue;
        _col.setHex(tr.colorHex);
        if (hasHover || hasFocusSeats) _col.lerp(_dimSlate, dimMix);
        const samples = tr.samples;
        const sCount = samples.length;
        if (sCount < 2 || tr.totalLen < 2.0) continue;
        const spacing = tr.spacing;
        const phase = (overlayArrowClock * tr.speed) % spacing;
        const startDist = tr.totalLen < spacing ? ((overlayArrowClock * tr.speed) % tr.totalLen) : phase;
        const effScale = hasHover || hasFocusSeats ? tr.scale * 0.80 : tr.scale;
        let sampleCursor = 1;
        let arrowSlot = 0;
        for (let d = startDist; d < tr.totalLen - 0.8 && outIdx < MAX_OVERLAY_ARROWS; d += spacing) {
          while (sampleCursor < sCount - 1 && samples[sampleCursor]!.cumDist < d) {
            sampleCursor++;
          }
          const b = samples[sampleCursor]!;
          const a = samples[sampleCursor - 1]!;
          if (b.overWater) continue;
          const span = Math.max(1e-4, b.cumDist - a.cumDist);
          const frac = Math.max(0, Math.min(1, (d - a.cumDist) / span));
          const roadElev = a.roadY + (b.roadY - a.roadY) * frac;
          const arrowY = roadElev + 0.94 + Math.min(48, tr.routeIdx) * 0.012 + (arrowSlot % 4) * 0.004;
          _pos.set(
            a.x + (b.x - a.x) * frac,
            arrowY,
            a.z + (b.z - a.z) * frac,
          );
          if (selectedCartId && cartRingMesh.visible &&
            Math.hypot(_pos.x-cartRingMesh.position.x,_pos.z-cartRingMesh.position.z)<3.15+effScale)continue;
          _quat.setFromAxisAngle(_up, b.angle);
          _scale.set(effScale, 1, effScale);
          _mat4.compose(_pos, _quat, _scale);
          arrowMesh.setMatrixAt(outIdx, _mat4);
          arrowMesh.setColorAt(outIdx, _col);
          arrowSlot++;
          outIdx++;
        }
      } else {
        const isHighlighted = hasHover && tr.corridorId !== undefined && tr.corridorId === hoveredOverlayArcId;
        const seatFocused = hasFocusSeats && isEdgeInFocus(tr.fromSeat, tr.toSeat);
        const isDimmed = (hasHover && !isHighlighted) || (hasFocusSeats && !seatFocused && !isHighlighted);
        _col.setHex(tr.colorHex);
        if (isHighlighted) _col.lerp(_hlWhite, 0.34);
        else if (isDimmed) _col.lerp(_dimSlate, dimMix);
        const count = tr.count;
        const effSpeed = isHighlighted ? tr.speed * 1.2 : tr.speed;
        const scaleMult = isHighlighted || seatFocused ? 1.25 : isDimmed ? 0.76 : 1.0;
        const effScale = tr.scale * scaleMult;
        const dwell = tr.dwellSec ?? 0;

        for (let k = 0; k < count; k++) {
          let rawT = (overlayArrowClock * effSpeed + k / count) % 1;
          // Rhythmic glide-then-dwell phase for `market` square ping packets (`0.25s` dwell per cycle)
          if (dwell > 0) {
            const cycleSec = 1 / Math.max(0.1, effSpeed);
            const glideFrac = Math.max(0.25, 1 - dwell / cycleSec);
            rawT = rawT < glideFrac ? rawT / glideFrac : 1.0;
          }
          emitArcPacketAt(tr, rawT, effScale, isHighlighted, k);
          // Paired chevrons ›› for Harbor Trader arcs
          if (tr.packetKind === "double-chevron") {
            const pairT = (rawT + 0.048) % 1;
            emitArcPacketAt(tr, pairT, effScale * 0.88, isHighlighted, k + 2);
          }
        }
      }
    }
    arrowMesh.count = outIdx;
    arrowMesh.visible = overlayDesiredVisible && outIdx > 0;
    arrowMesh.instanceMatrix.needsUpdate = true;
    if (arrowMesh.instanceColor) arrowMesh.instanceColor.needsUpdate = true;

    signalSquarePacketMesh.count = sqIdx;
    signalSquarePacketMesh.visible = overlayDesiredVisible && sqIdx > 0;
    signalSquarePacketMesh.instanceMatrix.needsUpdate = true;
    if (signalSquarePacketMesh.instanceColor) signalSquarePacketMesh.instanceColor.needsUpdate = true;

    lastSharedRingPacketCount = crIdx;
    syncSelfSpireCollars();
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
    pulseSpeed = 5.2,
  ) {
    if (path.length < 2) return;
    // Non-wrapping deterministic per-route height (`0.18..0.90u` above road surface) so all 28+ corridors sit on strictly distinct planes!
    const routeIdx = overlayRouteCounter++;
    const routeY = 0.18 + Math.min(48, routeIdx) * 0.015;
    const effYOffset = Math.max(yOffset, routeY);
    let accum = 0;
    const stepLen = 3.8;
    const arrowSpacing = 24.0;
    let emittedSegCount = 0;
    let emittedArrowSlot = 0;
    let lastVisibleMid: { x: number; y: number; roadY: number; z: number; angle: number } | null = null;
    const isOverOpenRiver = (x: number, z: number) =>
      isInRiver(x, z, 0.8) && roadElevationAt(x, z) < 0.45;

    const animSamples: AnimatedPolylineSample[] | null = includeArrows ? [] : null;
    let totalCumDist = 0;

    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]!;
      const b = path[i]!;
      const legLen = Math.hypot(b.x - a.x, b.z - a.z);
      if (legLen < 0.35) continue;
      const angle = Math.atan2(b.z - a.z, b.x - a.x);

      const subCount = Math.max(1, Math.ceil(legLen / stepLen));
      let prevX = a.x;
      let prevZ = a.z;
      let prevRoadY = roadElevationAt(prevX, prevZ);
      let prevY = prevRoadY + effYOffset;
      if (animSamples && animSamples.length === 0) {
        animSamples.push({
          x: prevX,
          y: prevY,
          roadY: prevRoadY,
          z: prevZ,
          angle: -angle,
          cumDist: 0,
          overWater: isOverOpenRiver(prevX, prevZ),
        });
      }

      for (let s = 1; s <= subCount; s++) {
        const f = s / subCount;
        const curX = a.x + (b.x - a.x) * f;
        const curZ = a.z + (b.z - a.z) * f;
        const curRoadY = roadElevationAt(curX, curZ);
        const curY = curRoadY + effYOffset;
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
        const my = (prevY + curY) * 0.5;
        const mRoadY = (prevRoadY + curRoadY) * 0.5;
        const overWater = isOverOpenRiver(mx, mz);
        if (!overWater) {
          lastVisibleMid = { x: mx, y: my, roadY: mRoadY, z: mz, angle: -angle };
        }
        totalCumDist += subLen;
        if (animSamples) {
          animSamples.push({
            x: curX,
            y: curY,
            roadY: curRoadY,
            z: curZ,
            angle: -angle,
            cumDist: totalCumDist,
            overWater,
          });
        }

        accum += subLen;
        if (includeArrows && accum >= arrowSpacing && subLen >= 1.4 && !overWater) {
          arrows.push({
            x: mx,
            y: my,
            z: mz,
            roadY: mRoadY,
            routeIdx,
            slot: emittedArrowSlot++,
            isArc: false,
            angle: -angle,
            scale: arrowScale,
            colorHex,
          });
          accum = 0;
        }
        prevX = curX;
        prevRoadY = curRoadY;
        prevY = curY;
        prevZ = curZ;
      }
    }

    if (animSamples && animSamples.length >= 2 && totalCumDist >= 2.5) {
      animatedArrowTracks.push({
        kind: "poly",
        samples: animSamples,
        routeIdx,
        totalLen: totalCumDist,
        spacing: arrowSpacing,
        speed: pulseSpeed,
        scale: arrowScale,
        colorHex,
      });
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
        y: lastVisibleMid.y,
        z: lastVisibleMid.z,
        roadY: lastVisibleMid.roadY,
        routeIdx,
        slot: emittedArrowSlot++,
        isArc: false,
        angle: lastVisibleMid.angle,
        scale: arrowScale * 1.05,
        colorHex,
      });
    }
  }

  interface ParabolicArcOptions {
    baseY?: number;
    minApex?: number;
    maxApex?: number;
    arrowCount?: number;
    lateralBend?: number;
    corridorMeta?: Omit<OverlayArcPickInfo, "worldAnchor" | "colorHex">;
    cadence?: SignalCadenceKind | "solid" | "dashed" | "broken";
    packetKind?: SignalPacketKind;
    secondary?: boolean;
    skipAnimatedPackets?: boolean;
    packetSpeed?: number;
    dwellSec?: number;
    fromSeat?: string;
    toSeat?: string;
  }

  /**
   * C2-NP-1 Tapered Translucent Elevated Parabolic Flow Arc connecting Source -> Destination:
   *   - Grayscale-separable across 4 independent variables: altitude, line pattern, packet shape/speed, endpoint glyph.
   *   - In `cinema_4k`: doubles ribbon tessellation AND doubles packet count.
   *   - Focused edges (`focusSeats`) receive +1 tessellation level & +25% packet scale.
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
    opts?: ParabolicArcOptions,
  ) {
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const horizDist = Math.hypot(dx, dz);
    if (horizDist < 2.0) return;
    const routeIdx = overlayRouteCounter++;
    const arcOffsetY = Math.min(48, routeIdx) * 0.036;
    const baseY = opts?.baseY ?? 1.6;
    const minApex = opts?.minApex ?? 7.5;
    const maxApex = opts?.maxApex ?? 26.0;
    const apexY = Math.min(maxApex, Math.max(minApex, 5.5 + horizDist * 0.145));
    const fromSeat = opts?.fromSeat ?? opts?.corridorMeta?.fromSeat;
    const toSeat = opts?.toSeat ?? opts?.corridorMeta?.toSeat;
    const isFocusedSeatEdge = focusSeats !== null && focusSeats.size > 0 && isEdgeInFocus(fromSeat, toSeat);
    const tierMult = activeRenderTier === "cinema_4k" ? 2.0 : activeRenderTier === "studio" ? 1.25 : 1.0;
    const baseSteps = Math.max(16, Math.min(32, Math.round(horizDist / 3.4)));
    const steps = Math.min(64, Math.round((baseSteps + (isFocusedSeatEdge ? 8 : 0)) * tierMult));
    const yawAngle = -Math.atan2(dz, dx);
    const perpX = -dz / horizDist;
    const perpZ = dx / horizDist;
    const lateralBend = opts?.lateralBend ?? 0;
    const baseArrowCount = opts?.arrowCount ?? 3;
    const arrowCount = activeRenderTier === "cinema_4k" ? baseArrowCount * 2 : baseArrowCount;
    const corridorId = opts?.corridorMeta?.id;
    const cadence = opts?.cadence ?? (dashed ? "dashed" : "solid");
    const packetKind = opts?.packetKind;
    const secondary = Boolean(opts?.secondary);

    if (opts?.corridorMeta) {
      const apexX = from.x + dx * 0.5 + perpX * lateralBend;
      const apexZ = from.z + dz * 0.5 + perpZ * lateralBend;
      const apexWorldY = baseY + arcOffsetY + apexY;
      const boundCenterX = from.x + dx * 0.5 + perpX * lateralBend * 0.5;
      const boundCenterY = baseY + arcOffsetY + apexY * 0.5;
      const boundCenterZ = from.z + dz * 0.5 + perpZ * lateralBend * 0.5;
      const boundRadius =
        Math.hypot(horizDist * 0.5, apexY * 0.5, Math.abs(lateralBend) * 0.5) +
        Math.max(4.5, width * 3.0);
      pickableArcs.push({
        kind: "arc",
        info: {
          ...opts.corridorMeta,
          colorHex,
          worldAnchor: { x: apexX, y: apexWorldY, z: apexZ },
        },
        fromX: from.x,
        fromZ: from.z,
        dx,
        dz,
        perpX,
        perpZ,
        lateralBend,
        baseY,
        apexY,
        arcOffsetY,
        hitRadius: Math.max(0.75, width),
        boundCenterX,
        boundCenterY,
        boundCenterZ,
        boundRadiusSq: boundRadius * boundRadius,
      });
    }

    // Broken signals emit 0 animated packets!
    if (!opts?.skipAnimatedPackets && cadence !== "broken") {
      animatedArrowTracks.push({
        kind: "arc",
        fromX: from.x,
        fromZ: from.z,
        dx,
        dz,
        perpX,
        perpZ,
        lateralBend,
        baseY,
        apexY,
        arcOffsetY,
        routeIdx,
        yaw: yawAngle,
        count: arrowCount,
        speed: opts?.packetSpeed ?? (cadence === "double-wave" ? 0.8 : cadence === "dotted" ? 0.6 : cadence === "crown" ? 0.35 : 1.0) * 0.14,
        scale: arrowScale * (activeRenderTier === "cinema_4k" ? 1.3 : 1.0),
        colorHex,
        corridorId,
        packetKind,
        fromSeat,
        toSeat,
        dwellSec: opts?.dwellSec,
      });
    }

    let arcArrowSlot = 0;
    const isTwinCrown = cadence === "crown" && !secondary;
    for (let s = 0; s < steps; s++) {
      let segFill = 1.0;
      let widthBoost = 1.0;
      let lumScale = 1.0;
      let zigOffset = 0.0;

      if (cadence === "broken") {
        // Broken zig-zag cadence in vermilion (0 packets)
        if (s % 4 === 2) continue;
        segFill = 0.72;
        widthBoost = 1.15;
        zigOffset = (s % 2 === 0 ? 1 : -1) * 0.55;
      } else if (cadence === "dotted") {
        // True round-dot cadence (`dot <= gap`, ~1:3 dot-to-gap) — unmistakable vs trader dashes!
        segFill = secondary ? 0.20 : 0.24;
        widthBoost = secondary ? 1.0 : 1.18;
      } else if (cadence === "stepped") {
        // Solid ribbon with stepped brightness bands (1.0 / 0.72) — separable even in grayscale!
        segFill = 1.0;
        lumScale = s % 4 < 2 ? 1.0 : 0.72;
      } else if (cadence === "crown") {
        // Unmistakable long-dash-dot (`— · —`) pattern + wide twin rails (`±0.72u`, >= 3px gap) — 100% distinct from Direct in grayscale!
        const mod = s % 4;
        if (mod === 1 || mod === 3) continue;
        const tApprox = s / steps;
        const apexFactor = Math.max(0, 1 - Math.abs(tApprox - 0.5) * 3.0);
        widthBoost = (isTwinCrown ? 0.86 : 1.05) + apexFactor * 0.24;
        segFill = mod === 0 ? 1.38 : 0.34;
      } else if (cadence === "double-wave") {
        // Crisp medium-dash waterfront pattern (`dash 0.66 / gap 0.34`)
        segFill = 0.66;
      } else if (cadence === "dashed" || dashed) {
        if (s % 2 === 1) continue;
        segFill = 0.72;
      }

      const t0 = s / steps;
      const t1 = (s + segFill) / steps;
      const tMid = (t0 + t1) * 0.5;
      const arch0 = 4 * t0 * (1 - t0);
      const arch1 = 4 * t1 * (1 - t1);
      const cinemaWidthBoost = activeRenderTier === "cinema_4k" ? 1.45 : 1.0;
      const taperedWidth = width * widthBoost * arcWidthTaper(tMid) * (conduitView === "custom" ? 1.65 : 1) * cinemaWidthBoost;

      const emitRail = (latShift: number) => {
        const ax = from.x + dx * t0 + perpX * (lateralBend * arch0 + latShift + zigOffset);
        const az = from.z + dz * t0 + perpZ * (lateralBend * arch0 + latShift + zigOffset);
        const ay = baseY + arcOffsetY + apexY * arch0 + (cadence === "broken" ? zigOffset * 0.5 : 0);
        const bx = from.x + dx * t1 + perpX * (lateralBend * arch1 + latShift - zigOffset);
        const bz = from.z + dz * t1 + perpZ * (lateralBend * arch1 + latShift - zigOffset);
        const by = baseY + arcOffsetY + apexY * arch1 - (cadence === "broken" ? zigOffset * 0.5 : 0);
        segs.push({ ax, ay, az, bx, by, bz, width: taperedWidth, colorHex, isArc: true, corridorId, secondary, lumScale, fromSeat, toSeat });
        return { ax, ay, az, bx, by, bz };
      };

      if (isTwinCrown) {
        emitRail(-0.72);
        const r2 = emitRail(0.72);
        if (!opts?.skipAnimatedPackets && (s === Math.floor(steps * 0.52) || s === Math.floor(steps * 0.78))) {
          const segYaw = lateralBend !== 0 ? -Math.atan2(r2.bz - r2.az, r2.bx - r2.ax) : yawAngle;
          arrows.push({
            x: (r2.ax + r2.bx) * 0.5,
            y: (r2.ay + r2.by) * 0.5,
            z: (r2.az + r2.bz) * 0.5,
            roadY: 0,
            routeIdx,
            slot: arcArrowSlot++,
            isArc: true,
            angle: segYaw,
            tanX: r2.bx - r2.ax,
            tanY: r2.by - r2.ay,
            tanZ: r2.bz - r2.az,
            scale: arrowScale,
            colorHex,
            corridorId,
          });
        }
      } else {
        const r1 = emitRail(0);
        if (!opts?.skipAnimatedPackets && cadence !== "broken" && (s === Math.floor(steps * 0.52) || s === Math.floor(steps * 0.78))) {
          const segYaw = lateralBend !== 0 ? -Math.atan2(r1.bz - r1.az, r1.bx - r1.ax) : yawAngle;
          arrows.push({
            x: (r1.ax + r1.bx) * 0.5,
            y: (r1.ay + r1.by) * 0.5,
            z: (r1.az + r1.bz) * 0.5,
            roadY: 0,
            routeIdx,
            slot: arcArrowSlot++,
            isArc: true,
            angle: segYaw,
            tanX: r1.bx - r1.ax,
            tanY: r1.by - r1.ay,
            tanZ: r1.bz - r1.az,
            scale: arrowScale,
            colorHex,
            corridorId,
          });
        }
      }
    }
  }

  interface BeaconPinSpec {
    x: number;
    z: number;
    height: number;
    radius: number;
    colorHex: number;
    seatKey?: string;
  }

  interface SourceDiscSpec {
    x: number;
    z: number;
    scale: number;
    colorHex: number;
    seatKey?: string;
  }

  interface SelfDiamondSpec {
    x: number;
    y: number;
    z: number;
    scale: number;
    colorHex: number;
  }

  function applyOverlayVisuals() {
    const hoveredInfo = findHoveredArcInfo();
    const hasHover = hoveredInfo !== null;
    const hoverFrom = hoveredInfo?.fromSeat ?? null;
    const hoverTo = hoveredInfo?.toSeat ?? null;
    const hasFocusSeats = focusSeats !== null && focusSeats.size > 0;
    const dimMix = Math.max(0.45, Math.min(0.92, 1.0 - focusDimOpacity));

    tradePipelines.setHovered(hoveredOverlayArcId);

    const segs = cachedOverlaySegs;
    const sn = Math.min(MAX_OVERLAY_SEGS, segs.length);
    segMesh.count = sn;
    for (let i = 0; i < sn; i++) {
      const s = segs[i]!;
      const dx = s.bx - s.ax;
      const dy = s.by - s.ay;
      const dz = s.bz - s.az;
      const len = Math.hypot(dx, dy, dz);
      if (len < 1e-4) continue;
      const isHighlighted = hasHover && s.corridorId !== undefined && s.corridorId === hoveredOverlayArcId;
      const seatFocused = hasFocusSeats && isEdgeInFocus(s.fromSeat, s.toSeat);
      const isDimmed = (hasHover && !isHighlighted) || (hasFocusSeats && !seatFocused && !isHighlighted);
      const liftY = isHighlighted ? 0.38 : 0;
      const widthScale = isHighlighted ? s.width * 1.46 : isDimmed ? s.width * 0.78 : s.width;
      const lenScale = s.isArc ? len * 1.014 : len + widthScale * 0.14;
      _pos.set((s.ax + s.bx) * 0.5, (s.ay + s.by) * 0.5 + liftY, (s.az + s.bz) * 0.5);
      setRibbonBasisQuat(dx, dy, dz, _quat);
      _scale.set(lenScale, 1, widthScale);
      _mat4.compose(_pos, _quat, _scale);
      segMesh.setMatrixAt(i, _mat4);
      _col.setHex(s.colorHex);
      if (s.lumScale !== undefined && s.lumScale < 0.999) _col.multiplyScalar(s.lumScale);
      if (s.secondary) _col.lerp(_dimSlate, 0.45);
      if (isHighlighted) _col.lerp(_hlWhite, 0.24);
      else if (isDimmed) _col.lerp(_dimSlate, dimMix);
      segMesh.setColorAt(i, _col);
    }
    segMesh.instanceMatrix.needsUpdate = true;
    if (segMesh.instanceColor) segMesh.instanceColor.needsUpdate = true;

    if (animatedArrowTracks.length > 0) {
      syncAnimatedOverlayArrows();
    } else {
      const arrows = cachedOverlayArrows;
      const an = Math.min(MAX_OVERLAY_ARROWS, arrows.length);
      arrowMesh.count = an;
      for (let i = 0; i < an; i++) {
        const a = arrows[i]!;
        const isHighlighted = hasHover && a.corridorId !== undefined && a.corridorId === hoveredOverlayArcId;
        const isDimmed = hasHover && !isHighlighted;
        const scaleMult = isHighlighted ? 1.28 : isDimmed ? 0.78 : 1.0;
        if (a.isArc && a.tanX !== undefined && a.tanY !== undefined && a.tanZ !== undefined) {
          setRibbonBasisQuat(a.tanX, a.tanY, a.tanZ, _quat, _arrowNorm);
          const lift = 0.20 + Math.min(48, a.routeIdx) * 0.012 + (a.slot % 4) * 0.004;
          _pos.set(
            a.x + _arrowNorm.x * lift,
            a.y + (isHighlighted ? 0.38 : 0) + _arrowNorm.y * lift,
            a.z + _arrowNorm.z * lift,
          );
        } else {
          const arrowY = a.isArc
            ? a.y + (isHighlighted ? 0.38 : 0) + 0.16 + Math.min(48, a.routeIdx) * 0.012 + (a.slot % 4) * 0.004
            : a.roadY + 0.94 + Math.min(48, a.routeIdx) * 0.012 + (a.slot % 4) * 0.004;
          _pos.set(a.x, arrowY, a.z);
          _quat.setFromAxisAngle(_up, a.angle);
        }
        _scale.set(a.scale * scaleMult, 1, a.scale * scaleMult);
        _mat4.compose(_pos, _quat, _scale);
        arrowMesh.setMatrixAt(i, _mat4);
        _col.setHex(a.colorHex);
        if (isHighlighted) _col.lerp(_hlWhite, 0.34);
        else if (isDimmed) _col.lerp(_dimSlate, 0.58);
        arrowMesh.setColorAt(i, _col);
      }
      arrowMesh.instanceMatrix.needsUpdate = true;
      if (arrowMesh.instanceColor) arrowMesh.instanceColor.needsUpdate = true;
    }

    const rings = cachedOverlayRings;
    const rn = Math.min(MAX_ZONE_RINGS, rings.length);
    zoneRingMesh.count = rn;
    for (let i = 0; i < rn; i++) {
      const r = rings[i]!;
      const isEndpoint = hasHover && r.seatKey !== undefined && (r.seatKey === hoverTo || r.seatKey === hoverFrom);
      const ringScale = isEndpoint ? r.scale * 1.24 : hasHover ? r.scale * 0.90 : r.scale;
      _pos.set(r.x, roadElevationAt(r.x, r.z) + 0.17 + Math.min(24, i) * 0.016, r.z);
      _quat.identity();
      _scale.set(ringScale, 1, ringScale);
      _mat4.compose(_pos, _quat, _scale);
      zoneRingMesh.setMatrixAt(i, _mat4);
      _col.setHex(r.colorHex);
      if (isEndpoint) _col.lerp(_hlWhite, 0.22);
      else if (hasHover) _col.lerp(_dimSlate, 0.48);
      zoneRingMesh.setColorAt(i, _col);
    }
    zoneRingMesh.instanceMatrix.needsUpdate = true;
    if (zoneRingMesh.instanceColor) zoneRingMesh.instanceColor.needsUpdate = true;

    const sourceDiscs = cachedOverlaySourceDiscs;
    const dn = Math.min(MAX_SOURCE_DISCS, sourceDiscs.length);
    sourceDiscMesh.count = dn;
    for (let i = 0; i < dn; i++) {
      const d = sourceDiscs[i]!;
      const isEndpoint = hasHover && d.seatKey !== undefined && (d.seatKey === hoverFrom || d.seatKey === hoverTo);
      const discScale = isEndpoint ? d.scale * 1.24 : hasHover ? d.scale * 0.90 : d.scale;
      _pos.set(d.x, roadElevationAt(d.x, d.z) + 0.195 + Math.min(24, i) * 0.016, d.z);
      _quat.identity();
      _scale.set(discScale, 1, discScale);
      _mat4.compose(_pos, _quat, _scale);
      sourceDiscMesh.setMatrixAt(i, _mat4);
      _col.setHex(d.colorHex);
      if (isEndpoint) _col.lerp(_hlWhite, 0.22);
      else if (hasHover) _col.lerp(_dimSlate, 0.48);
      sourceDiscMesh.setColorAt(i, _col);
    }
    sourceDiscMesh.instanceMatrix.needsUpdate = true;
    if (sourceDiscMesh.instanceColor) sourceDiscMesh.instanceColor.needsUpdate = true;

    const beacons = cachedOverlayBeacons;
    const bn = Math.min(MAX_BEACON_PINS, beacons.length);
    beaconPinMesh.count = bn;
    for (let i = 0; i < bn; i++) {
      const b = beacons[i]!;
      const isEndpoint = hasHover && b.seatKey !== undefined && (b.seatKey === hoverFrom || b.seatKey === hoverTo);
      const radScale = isEndpoint ? b.radius * 1.25 : hasHover ? b.radius * 0.85 : b.radius;
      const hScale = isEndpoint ? b.height * 1.18 : hasHover ? b.height * 0.85 : b.height;
      _pos.set(b.x, roadElevationAt(b.x, b.z) + 0.18, b.z);
      _quat.identity();
      _scale.set(radScale, hScale, radScale);
      _mat4.compose(_pos, _quat, _scale);
      beaconPinMesh.setMatrixAt(i, _mat4);
      _col.setHex(b.colorHex);
      if (isEndpoint) _col.lerp(_hlWhite, 0.25);
      else if (hasHover) _col.lerp(_dimSlate, 0.48);
      beaconPinMesh.setColorAt(i, _col);
    }
    beaconPinMesh.instanceMatrix.needsUpdate = true;
    if (beaconPinMesh.instanceColor) beaconPinMesh.instanceColor.needsUpdate = true;

    const selfDiamonds = cachedOverlaySelfDiamonds;
    const sdn = Math.min(MAX_SELF_DIAMONDS, selfDiamonds.length);
    selfDiamondMesh.count = 0;
    selfObeliskMesh.count = sdn;
    for (let i = 0; i < sdn; i++) {
      const sd = selfDiamonds[i]!;
      // Compound architectural obelisk (plinth square + 4-sided shaft + apex diamond) in 1 draw call, towering above rooftops!
      const groundY = roadElevationAt(sd.x, sd.z) + 0.18;
      const totalH = Math.max(15.0, sd.y - groundY + 9.0);
      _pos.set(sd.x, groundY, sd.z);
      _quat.identity();
      _scale.set(Math.max(0.95, sd.scale * 1.05), totalH, Math.max(0.95, sd.scale * 1.05));
      _mat4.compose(_pos, _quat, _scale);
      selfObeliskMesh.setMatrixAt(i, _mat4);
      _col.setHex(sd.colorHex);
      selfObeliskMesh.setColorAt(i, _col);
    }
    selfObeliskMesh.instanceMatrix.needsUpdate = true;
    if (selfObeliskMesh.instanceColor) selfObeliskMesh.instanceColor.needsUpdate = true;
    syncSelfSpireCollars();

    const diamondRings = cachedOverlayDiamondRings;
    const drn = Math.min(MAX_SIGNAL_MARKERS, diamondRings.length);
    signalDiamondRingMesh.count = drn;
    for (let i = 0; i < drn; i++) {
      const dr = diamondRings[i]!;
      const isEndpoint = hasHover && dr.seatKey !== undefined && (dr.seatKey === hoverTo || dr.seatKey === hoverFrom);
      const seatInFocus = !hasFocusSeats || (dr.seatKey !== undefined && focusSeats!.has(dr.seatKey));
      const rScale = isEndpoint ? dr.scale * 1.24 : hasHover || !seatInFocus ? dr.scale * 0.88 : dr.scale;
      _pos.set(dr.x, roadElevationAt(dr.x, dr.z) + 0.19 + Math.min(24, i) * 0.015, dr.z);
      _quat.identity();
      _scale.set(rScale, 1, rScale);
      _mat4.compose(_pos, _quat, _scale);
      signalDiamondRingMesh.setMatrixAt(i, _mat4);
      _col.setHex(dr.colorHex);
      if (isEndpoint) _col.lerp(_hlWhite, 0.22);
      else if (hasHover || !seatInFocus) _col.lerp(_dimSlate, dimMix);
      signalDiamondRingMesh.setColorAt(i, _col);
    }
    signalDiamondRingMesh.instanceMatrix.needsUpdate = true;
    if (signalDiamondRingMesh.instanceColor) signalDiamondRingMesh.instanceColor.needsUpdate = true;

    syncMarketPingMarkers();

    const berthBollards = cachedOverlayBerthBollards;
    const bbn = Math.min(MAX_SIGNAL_MARKERS, berthBollards.length);
    signalBerthBollardMesh.count = bbn;
    for (let i = 0; i < bbn; i++) {
      const bb = berthBollards[i]!;
      const seatInFocus = !hasFocusSeats || (bb.seatKey !== undefined && focusSeats!.has(bb.seatKey));
      const bScale = bb.scale * (seatInFocus ? 1.0 : 0.82);
      _pos.set(bb.x, roadElevationAt(bb.x, bb.z) + 0.18, bb.z);
      _quat.identity();
      _scale.set(bScale, bScale, bScale);
      _mat4.compose(_pos, _quat, _scale);
      signalBerthBollardMesh.setMatrixAt(i, _mat4);
      _col.setHex(bb.colorHex);
      if (!seatInFocus) _col.lerp(_dimSlate, dimMix);
      signalBerthBollardMesh.setColorAt(i, _col);
    }
    signalBerthBollardMesh.instanceMatrix.needsUpdate = true;
    if (signalBerthBollardMesh.instanceColor) signalBerthBollardMesh.instanceColor.needsUpdate = true;
    syncOverlayMeshVisibility();
  }

  function commitOverlayBuffers(
    segs: OverlaySegment[],
    arrows: OverlayArrow[],
    rings: RingSpec[],
    beacons: BeaconPinSpec[] = [],
    sourceDiscs: SourceDiscSpec[] = [],
    selfDiamonds: SelfDiamondSpec[] = [],
    diamondRings: RingSpec[] = [],
    squareMarkers: RingSpec[] = [],
    berthBollards: RingSpec[] = [],
    orderRings: RingSpec[] = [],
  ) {
    cachedOverlaySegs = segs;
    cachedOverlayArrows = arrows;
    cachedOverlayRings = rings;
    cachedOverlayBeacons = beacons;
    cachedOverlaySourceDiscs = sourceDiscs;
    cachedOverlaySelfDiamonds = selfDiamonds;
    cachedOverlayDiamondRings = diamondRings;
    cachedOverlaySquareMarkers = squareMarkers;
    cachedOverlayBerthBollards = berthBollards;
    cachedOverlayOrderRings = orderRings;
    // Drop stale hovered corridor if the active day/view/filter no longer contains it
    if (hoveredOverlayArcId !== null && !findHoveredArcInfo()) {
      hoveredOverlayArcId = null;
    }
    applyOverlayVisuals();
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
    rings: RingSpec[],
    beacons: BeaconPinSpec[],
    sourceDiscs: SourceDiscSpec[],
  ) {
    const ownerNodeIdx = graph.byId.get(policy.seat);
    if (ownerNodeIdx === undefined) return;
    const ownerNode = graph.nodes[ownerNodeIdx]!;
    const ownerName = resolveSeatLabel(cachedFrame, policy.seat);
    // In Sprint 3 Policy Lens, the 3D ME Floor Clock-Dial IS the owner focal instrument —
    // NEVER erect a legacy vertical blue/green beacon pillar over the dial!

    // Evidence-gated honesty (Sprint 3 Opus + Astra R2 ruling):
    //   - NEVER infer executed actions from `policy.firedToday > 0` or `act.executedToday`!
    //   - Light policy-driven trade/signal conduits ONLY from verified `ConfirmedEffect`s
    //     joined through `cause_eid` -> `CartLedgerLeg.causeEid`.
    //   - Confirmed goods ride their REAL ground channel (`tradePipelines`).
    const confirmedEffects = collectConfirmedPolicyEffects(policy);
    const confirmedGoods = cachedFrame
      ? collectConfirmedPolicyEffectTrips(policy, cachedFrame.carts)
      : { confirmedTrips: [] as CartTrip[], confirmedCauseEids: new Set<string>(), confirmedLegIds: new Set<string>() };

    const confirmedSignalTargets = new Set<string>();
    const confirmedActionTargets = new Set<string>();
    const confirmedBuildRoles = new Set<string>();
    for (let i = 0; i < confirmedEffects.length; i++) {
      const eff = confirmedEffects[i]!;
      if (eff.kind === "signal" || eff.kind === "pulse" || eff.kind === "flag" || eff.kind === "tell" || eff.kind === "broadcast") {
        if (eff.toSeat) confirmedSignalTargets.add(eff.toSeat);
      } else if (eff.kind === "build" || eff.kind === "upgrade" || eff.kind === "demolish") {
        if (eff.targetRole) confirmedBuildRoles.add(eff.targetRole);
      } else if (eff.toSeat) {
        confirmedActionTargets.add(eff.toSeat);
      }
    }
    for (let i = 0; i < confirmedGoods.confirmedTrips.length; i++) {
      confirmedActionTargets.add(confirmedGoods.confirmedTrips[i]!.toSeat);
    }

    let externalLegs = 0;

    // 1. Confirmed economic effects ride their REAL ground channel (`tradePipelines`)!
    //    Scene C (`openeridu-ziggurat-metro-01` D68): S04 wine policy lights ONLY `e470` (4 wine S04->S08)
    //    and leaves independent Harbor sale `e471` completely unlit!
    if (confirmedGoods.confirmedTrips.length > 0 && cachedFrame) {
      const policyTradeInputs: TradePipelineInput[] = [];
      const policyTradeMeta = new Map<string, Omit<OverlayArcPickInfo, "worldAnchor" | "colorHex">>();
      for (let i = 0; i < confirmedGoods.confirmedTrips.length; i++) {
        const trip = confirmedGoods.confirmedTrips[i]!;
        const col = commodityHexFor(trip.good, 0xf59e0b);
        const pipeId = `policy-confirmed|${policy.seat}|${policy.id}|${trip.fromSeat}|${trip.toSeat}|${trip.good}|${i}`;
        const causeEids = (trip.legs ?? [])
          .map((l) => l.causeEid ?? l.eventId)
          .filter((x): x is string => Boolean(x));
        policyTradeInputs.push({
          id: pipeId,
          fromSeat: trip.fromSeat,
          toSeat: trip.toSeat,
          good: trip.good,
          colorHex: col,
          qty: trip.qty,
          prominence: "primary",
          policyRefs: [{ seat: policy.seat, policyId: policy.id, name: policy.name }],
          policyOwnerSeat: policy.seat,
          toKind: classifyTradeDestination(trip.toSeat, trip.toKind),
          causeEids,
        });
        policyTradeMeta.set(pipeId, {
          id: pipeId,
          kind: "trade",
          fromSeat: trip.fromSeat,
          toSeat: trip.toSeat,
          fromName: resolveSeatLabel(cachedFrame, trip.fromSeat),
          toName: resolveSeatLabel(cachedFrame, trip.toSeat),
          good: trip.good,
          volume: trip.qty,
          policyDriven: true,
          policyVolume: trip.qty,
          handVolume: 0,
          count: trip.eventCount ?? 1,
          summary: `${formatCompactCorridorValue(trip.qty)} ${titleCaseToken(trip.good)} · Confirmed`,
        });
        const dstPt = seatWorldCenter(graph, trip.toSeat);
        if (dstPt) {
          rings.push({
            x: dstPt.x,
            z: dstPt.z,
            scale: trip.toSeat === "castle" ? 1.7 : 1.4,
            colorHex: col,
            seatKey: trip.toSeat,
          });
        }
        externalLegs++;
      }
      const computedPipes = tradePipelines.rebuild(graph, policyTradeInputs, roadElevationAt);
      tradePipelines.setFocusFilter?.(null);
      tradePipelines.setOverviewDeclutter?.(declutterAltitude(currentAltitude));
      for (let i = 0; i < computedPipes.length; i++) {
        const pipe = computedPipes[i]!;
        const meta = policyTradeMeta.get(pipe.id);
        if (!meta) continue;
        pickableArcs.push({
          kind: "pipeline",
          info: {
            ...meta,
            colorHex: pipe.colorHex,
            worldAnchor: pipe.pickGeometry.worldAnchor,
          },
          points: pipe.pickGeometry.points,
          hitRadius: pipe.pickGeometry.hitRadius,
          boundCenterX: pipe.pickGeometry.boundCenterX,
          boundCenterY: pipe.pickGeometry.boundCenterY,
          boundCenterZ: pipe.pickGeometry.boundCenterZ,
          boundRadiusSq: pipe.pickGeometry.boundRadiusSq,
        });
      }
    }

    // 2. Inward read signals
    const seenIn = new Set<string>();
    for (const sig of policy.inwardSignals) {
      if (sig.ownerSeat === policy.seat || seenIn.has(sig.ownerSeat)) continue;
      seenIn.add(sig.ownerSeat);
      const col = sig.broken ? 0xef4444 : 0x0ea5e9;
      const srcPt = seatWorldCenter(graph, sig.ownerSeat);
      if (srcPt) {
        addParabolicArcToOverlay(srcPt, ownerNode, col, 0.72, true, segs, arrows, 1.35, {
          corridorMeta: {
            id: `policies|${sig.ownerSeat}|${policy.seat}|inward`,
            kind: "policies",
            fromSeat: sig.ownerSeat,
            toSeat: policy.seat,
            fromName: resolveSeatLabel(cachedFrame, sig.ownerSeat),
            toName: ownerName,
            channel: "signal",
            volume: 1,
            policyDriven: !sig.broken,
            broken: sig.broken,
            count: 1,
            summary: sig.broken ? "Broken Input Signal" : "Policy Input Signal",
          },
        });
        sourceDiscs.push({ x: srcPt.x, z: srcPt.z, scale: 1.15, colorHex: col, seatKey: sig.ownerSeat });
        beacons.push({ x: srcPt.x, z: srcPt.z, height: 7.4, radius: 0.82, colorHex: col, seatKey: sig.ownerSeat });
        rings.push({ x: ownerNode.x, z: ownerNode.z, scale: 1.35, colorHex: col, seatKey: policy.seat });
        externalLegs++;
      }
    }

    // 3. Outward broadcasts / signals: solid active ONLY when backed by ConfirmedEffect;
    //    unconfirmed static intent renders as muted hollow/dotted armed wire (ZERO recipient cap).
    const seenOut = new Set<string>();
    for (const b of policy.outwardBroadcasts) {
      for (const target of b.targetSeats) {
        if (target === policy.seat || seenOut.has(target)) continue;
        seenOut.add(target);
        const dstPt = seatWorldCenter(graph, target);
        if (dstPt) {
          const isConfirmed = confirmedSignalTargets.has(target);
          const col = isConfirmed ? 0x10b981 : 0x94a3b8;
          addParabolicArcToOverlay(ownerNode, dstPt, col, isConfirmed ? 0.72 : 0.34, !isConfirmed, segs, arrows, isConfirmed ? 1.35 : 0.9, {
            cadence: isConfirmed ? "stepped" : "dotted",
            secondary: !isConfirmed,
            skipAnimatedPackets: !isConfirmed,
            corridorMeta: {
              id: `policies|${policy.seat}|${target}|broadcast`,
              kind: "policies",
              fromSeat: policy.seat,
              toSeat: target,
              fromName: ownerName,
              toName: resolveSeatLabel(cachedFrame, target),
              channel: "import",
              volume: 1,
              policyDriven: isConfirmed,
              count: 1,
              summary: isConfirmed ? "Policy Signal · Confirmed" : "Policy Signal · Armed",
            },
          });
          if (isConfirmed) {
            rings.push({ x: dstPt.x, z: dstPt.z, scale: 1.3, colorHex: 0x10b981, seatKey: target });
          }
          externalLegs++;
        }
      }
    }

    // 4. Local building-role highlights ONLY (economic transfer verbs ride ground `tradePipelines`
    //    strictly from `ConfirmedEffect`s — ZERO legacy high-altitude slate-blue action pillars!).
    let localRoleRings = 0;
    for (const act of policy.actions) {
      if (act.targetRole) {
        const slot = ROLE_SLOTS[act.targetRole]?.[0];
        if (slot) {
          const isConfirmedBuild = confirmedBuildRoles.has(act.targetRole);
          const roleCol = isConfirmedBuild ? 0xf59e0b : 0x94a3b8;
          const wp = townLocalToWorld(ownerNode, slot.lx, slot.lz);
          rings.push({ x: wp.x, z: wp.z, scale: isConfirmedBuild ? 1.25 : 0.95, colorHex: roleCol });
          if (isConfirmedBuild) {
            addPolylineToOverlay(
              [{ x: ownerNode.x, z: ownerNode.z }, { x: wp.x, z: wp.z }],
              roleCol,
              0.52,
              0.16,
              segs,
              arrows,
              1.05,
            );
          }
          localRoleRings++;
        }
      }
    }
    void confirmedActionTargets;
    void externalLegs;
    void localRoleRings;
  }

  let lastSignalsEdgesTotal = 0;
  let lastSignalsEdgesDrawn = 0;
  let stageFlowConfig: StageFlowConfig = { ...DEFAULT_STAGE_FLOW_CONFIG };
  let stageFlowOpacities: StageFlowOpacities = stageFlowOpacitiesFromConfig(stageFlowConfig);

  function applyStageFlowUniformOpacities(): void {
    const tradeOp = Math.max(
      stageFlowOpacities.agentTrade,
      stageFlowOpacities.castleDeliveries,
      stageFlowOpacities.harborSales,
    );
    const sigOp = stageFlowOpacities.signals;
    if (conduitView === "agents") {
      tradePipelines.setFlowOpacity?.(tradeOp);
      if (tradeOp <= 0.004 && !pulseOverlayOwned) {
        tradePipelines.group.visible = false;
      }
      vectorSegMat.opacity = 0.84 * sigOp;
      vectorArrowMat.opacity = 0.96 * sigOp;
      const showSigMeshes = sigOp > 0.004;
      segMesh.visible = showSigMeshes && segMesh.count > 0;
      arrowMesh.visible = showSigMeshes && arrowMesh.count > 0;
      coverageMesh.visible = showSigMeshes && coverageMesh.count > 0;
      brokenMesh.visible = showSigMeshes && brokenMesh.count > 0;
      zoneRingMesh.visible = showSigMeshes && zoneRingMesh.count > 0;
      sourceDiscMesh.visible = showSigMeshes && sourceDiscMesh.count > 0;
      beaconPinMesh.visible = showSigMeshes && beaconPinMesh.count > 0;
      selfObeliskMesh.visible = showSigMeshes && selfObeliskMesh.count > 0;
      selfCollarRingMesh.visible = showSigMeshes && selfCollarRingMesh.count > 0;
      signalDiamondRingMesh.visible = showSigMeshes && signalDiamondRingMesh.count > 0;
      signalSquareMarkerMesh.visible = showSigMeshes && signalSquareMarkerMesh.count > 0;
      signalBerthBollardMesh.visible = showSigMeshes && signalBerthBollardMesh.count > 0;
      signalSquarePacketMesh.visible = showSigMeshes && signalSquarePacketMesh.count > 0;
    } else {
      // Trade is about these corridors, so each good keeps its full color on its road.
      tradePipelines.setFlowOpacity?.(1);
      vectorSegMat.opacity = 0.84;
      vectorArrowMat.opacity = 0.96;
    }
  }

  function updateOverlay(state: ObservatoryState, viewOverride?: InfoView) {
    lastOverlayState = state;
    const cartSelChanged = selectedCartId !== state.selectedCartId;
    selectedCartId = state.selectedCartId;
    if (!cachedGraph || !cachedFrame) return;
    lastSignalsEdgesTotal = cachedFrame.signalEdges.length;
    lastSignalsEdgesDrawn = 0;
    overlayRouteCounter = 0;

    const view = viewOverride ?? state.view;
    const viewChanged = conduitView !== view;
    if (viewChanged) {
      conduitView = view;
      syncMachineConduits(false);
      applyRoadAppearanceAndLodVisibility();
    }
    if (viewChanged || cartSelChanged) {
      syncCartMeshes();
      syncGiftRiderMeshes();
      syncContactShadows();
    }
    // Only the rendered strip narrows. Pipeline pick geometry keeps its full road tolerance. From a wide overview the
    // corridors of Trade widen by 15%, so the color of every good still reads across a whole city of twenty agents.
    tradePipelines.setWidthScale?.(view === "trade" ? 0.8 * (tradeOverview ? TRADE_OVERVIEW_WIDTH : 1) : activeRenderTier === "cinema_4k" ? 2 : 1);
    const segs: OverlaySegment[] = [];
    const arrows: OverlayArrow[] = [];
    animatedArrowTracks.length = 0;
    pickableArcs.length = 0;
    tradePipelines.clear();
    const rings: RingSpec[] = [];
    const beacons: BeaconPinSpec[] = [];
    const sourceDiscs: SourceDiscSpec[] = [];
    const selfDiamonds: SelfDiamondSpec[] = [];
    const diamondRings: RingSpec[] = [];
    const squareMarkers: RingSpec[] = [];
    const berthBollards: RingSpec[] = [];
    const orderRings: RingSpec[] = [];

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
        sourceDiscs.push({ x: pt.x, z: pt.z, scale: seatKey === "castle" ? 1.45 : 1.12, colorHex, seatKey });
      }
      const offX = count === 0 ? -1.4 : 1.4;
      beacons.push({ x: pt.x + offX, z: pt.z, height: pinHeight, radius: 0.78, colorHex, seatKey });
    };

    const pushDestMarker = (seatKey: string, pt: Point2D | null, colorHex: number) => {
      if (!pt) return;
      let colors = destSeen.get(seatKey);
      if (!colors) { colors = []; destSeen.set(seatKey, colors); }
      if (colors.includes(colorHex) || colors.length >= 2) return;
      const idx = colors.length;
      colors.push(colorHex);
      const base = seatKey === "castle" ? 1.55 : 1.12;
      rings.push({ x: pt.x, z: pt.z, scale: base + idx * 0.34, colorHex, seatKey });
    };

    // In Agent Stage & Policy Lens, agents already carry crisp house contact discs + ME Clock-Dials:
    // tone down the district selection rectangle to subtle porcelain `#D5DCE0` (zero cyan saturation residue!).
    const isStagePorcelainView = view === "agents" || view === "policies";
    if (isStagePorcelainView) {
      selectedHexMat.color.setHex(0xd5dce0);
      selectedHexMat.opacity = 0.42;
    } else {
      selectedHexMat.color.setHex(0x38bdf8);
      selectedHexMat.opacity = 0.74;
    }

    if (state.selectedSeat) {
      const idx = cachedGraph.byId.get(state.selectedSeat);
      if (idx !== undefined) {
        const n = cachedGraph.nodes[idx]!;
        selectedHexOutline.position.set(n.x, 0.14, n.z);
        selectedHexOutline.rotation.set(0, n.rotY, 0);
        selectedHexDesiredVisible = !isStagePorcelainView;
        selectedHexOutline.visible = selectedHexDesiredVisible && !hudHidden;
      } else {
        selectedHexDesiredVisible = false;
        selectedHexOutline.visible = false;
      }
    } else {
      selectedHexDesiredVisible = false;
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
        addPolylineToOverlay(routePath, routeColor, 0.58, 0.12, segs, arrows, 1.0, true);
        const start = routePath[0]!;
        const end = routePath[routePath.length - 1]!;
        sourceDiscs.push({ x: start.x, z: start.z, scale: 1.25, colorHex: routeColor });
        beacons.push({ x: start.x, z: start.z, height: 7.4, radius: 0.85, colorHex: routeColor });
        rings.push({ x: end.x, z: end.z, scale: 1.45, colorHex: routeColor });
      }
      commitOverlayBuffers(segs, arrows, rings, beacons, sourceDiscs, selfDiamonds);
      return;
    }

    const layers=view==="custom" ? state.layers??defaults : null;
    syncInkOverlay(state, view);
    if (state.stageFlows) {
      stageFlowConfig = {
        mask: state.stageFlows.mask,
        harborSales: Boolean(state.stageFlows.harborSales),
        showAllRoutes: Boolean(state.stageFlows.showAllRoutes),
      };
      stageFlowOpacities = stageFlowOpacitiesFromConfig(stageFlowConfig);
    }
    const stageTradeActive =
      view === "agents" &&
      ((stageFlowConfig.mask & (StageFlowFlag.AGENT_TRADE | StageFlowFlag.CASTLE_DELIVERIES)) !== 0 ||
        stageFlowConfig.harborSales);

    if (view === "trade" || layers?.trade || stageTradeActive) {
      const cf = state.cartFilter ?? "all";
      const matchesFilter = (trip: CartTrip): boolean => {
        if (view === "agents" && !matchesStageTradeFlow(trip, stageFlowConfig)) return false;
        if (state.tradeGood && trip.good !== state.tradeGood) return false;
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
        policyQty: number;
        handQty: number;
        tripCount: number;
        path: readonly Point2D[];
        policyRefs: TradePipelinePolicyRef[];
        policyRefKeys: Set<string>;
        policyOwnerSeat?: string;
      }
      const bundleMap = new Map<string, BundledTrade>();
      const pushTrip = (trip: CartTrip, path: readonly Point2D[]) => {
        if (!matchesFilter(trip)) return;
        const col = commodityHexFor(trip.good, 0xf59e0b);
        const key = `${trip.fromSeat}|${trip.toSeat}|${trip.good}`;
        const prev = bundleMap.get(key);
        const isPol = trip.by === "policy";
        const ownerSeat = trip.policySeat || (isPol ? trip.fromSeat : undefined);
        const refPolicyId = trip.policyId || trip.policyName;
        const addRef = (target: BundledTrade) => {
          if (!isPol || !ownerSeat || !refPolicyId) return;
          const rk = `${ownerSeat}|${refPolicyId}`;
          if (target.policyRefKeys.has(rk)) return;
          target.policyRefKeys.add(rk);
          target.policyRefs.push({
            seat: ownerSeat,
            policyId: trip.policyId || refPolicyId,
            name: trip.policyName || trip.policyId,
          });
          if (!target.policyOwnerSeat) target.policyOwnerSeat = ownerSeat;
        };
        if (prev) {
          prev.qty += trip.qty;
          if (isPol) prev.policyQty += trip.qty;
          else prev.handQty += trip.qty;
          prev.tripCount++;
          addRef(prev);
        } else {
          const entry: BundledTrade = {
            fromSeat: trip.fromSeat,
            toSeat: trip.toSeat,
            good: trip.good,
            colorHex: col,
            qty: trip.qty,
            policyQty: isPol ? trip.qty : 0,
            handQty: isPol ? 0 : trip.qty,
            tripCount: 1,
            path,
            policyRefs: [],
            policyRefKeys: new Set<string>(),
            policyOwnerSeat: ownerSeat,
          };
          addRef(entry);
          bundleMap.set(key, entry);
        }
      };
      // Actor pools are capped and can contain earlier-day traffic finishing
      // a journey. Reconcile against today's recorded legs before bundling.
      const byTrip = new Map<string,readonly Point2D[]>();
      for (const actor of activeCarts) byTrip.set(actor.trip.id,actor.path);
      for (const actor of activeGiftRiders) byTrip.set(actor.trip.id,actor.path);
      for (const trip of cachedFrame.carts) {
        if (!matchesFilter(trip)) continue;
        const path = byTrip.get(trip.id) ?? findSeatRoadPath(cachedGraph, trip.fromSeat, trip.toSeat, RAIL_LANE_CENTER);
        pushTrip(trip,path);
      }

      const bundled = [...bundleMap.values()].sort((a, b) => b.qty - a.qty);
      const makeTradeCorridorMeta = (tr: BundledTrade): Omit<OverlayArcPickInfo, "worldAnchor" | "colorHex"> => {
        const goodLabel = titleCaseToken(tr.good);
        const policyPct = tr.qty > 0 ? Math.round((tr.policyQty / tr.qty) * 100) : 0;
        const policyDriven = tr.policyQty > 0 && tr.policyQty >= tr.handQty;
        const modeTag =
          tr.policyQty > 0 && tr.handQty === 0
            ? "Policy-driven"
            : tr.handQty > 0 && tr.policyQty === 0
              ? "Manual"
              : `${policyPct}% Policy`;
        return {
          id: `trade|${tr.fromSeat}|${tr.toSeat}|${tr.good}`,
          kind: "trade",
          fromSeat: tr.fromSeat,
          toSeat: tr.toSeat,
          fromName: resolveSeatLabel(cachedFrame, tr.fromSeat),
          toName: resolveSeatLabel(cachedFrame, tr.toSeat),
          good: tr.good,
          volume: tr.qty,
          policyDriven,
          policyVolume: tr.policyQty,
          handVolume: tr.handQty,
          count: tr.tripCount,
          summary: `${formatCompactCorridorValue(tr.qty)} ${goodLabel} · ${modeTag}`,
        };
      };

      const tradeInputs: TradePipelineInput[] = [];
      const tradeMetaById = new Map<string, Omit<OverlayArcPickInfo, "worldAnchor" | "colorHex">>();

      if (state.selectedSeat) {
        // Focused Selected-Agent Trade Mode: broad road-hugging pipelines for the selected seat,
        // with subtle muted context pipelines underneath for unrelated city routes (omitted in streets mode).
        let bgCount = 0;
        for (const tr of bundled) {
          const isOutgoing = tr.fromSeat === state.selectedSeat;
          const isIncoming = tr.toSeat === state.selectedSeat;
          const meta = makeTradeCorridorMeta(tr);
          if (!isOutgoing && !isIncoming) {
            if (state.tradePathMode !== "streets" && bgCount < 14) {
              tradeInputs.push({
                id: meta.id,
                fromSeat: tr.fromSeat,
                toSeat: tr.toSeat,
                good: tr.good,
                colorHex: 0x94a3b8,
                qty: tr.qty,
                prominence: "background",
              });
              bgCount++;
            }
            continue;
          }
          tradeInputs.push({
            id: meta.id,
            fromSeat: tr.fromSeat,
            toSeat: tr.toSeat,
            good: tr.good,
            colorHex: tr.colorHex,
            qty: tr.qty,
            prominence: "primary",
            policyRefs: tr.policyRefs.length > 0 ? tr.policyRefs : undefined,
            policyOwnerSeat: tr.policyOwnerSeat,
          });
          tradeMetaById.set(meta.id, meta);
        }
      } else {
        // Cities: Skylines Road-Hugging Broad Trade Pipelines with parallel lane bundling,
        // micro-layered crossings, obsidian border casings, destination arrowheads & animated chevrons.
        const maxRoutes = state.tradePathMode === "streets" ? 48 : 28;
        const topRoutes = bundled.slice(0, maxRoutes);
        for (let i = 0; i < topRoutes.length; i++) {
          const tr = topRoutes[i]!;
          const meta = makeTradeCorridorMeta(tr);
          tradeInputs.push({
            id: meta.id,
            fromSeat: tr.fromSeat,
            toSeat: tr.toSeat,
            good: tr.good,
            colorHex: tr.colorHex,
            qty: tr.qty,
            prominence: "primary",
            policyRefs: tr.policyRefs.length > 0 ? tr.policyRefs : undefined,
            policyOwnerSeat: tr.policyOwnerSeat,
          });
          tradeMetaById.set(meta.id, meta);
        }
      }

      const computedPipes = tradePipelines.rebuild(cachedGraph, tradeInputs, roadElevationAt);
      const focusSeat = activeFollowFocusSeat ?? state.selectedSeat ?? null;
      tradePipelines.setFocusFilter?.(focusSeat ? { seat: focusSeat } : null);
      tradePipelines.setOverviewDeclutter?.(declutterAltitude(currentAltitude));
      for (let i = 0; i < computedPipes.length; i++) {
        const pipe = computedPipes[i]!;
        const meta = tradeMetaById.get(pipe.id);
        if (!meta) continue;
        pickableArcs.push({
          kind: "pipeline",
          info: {
            ...meta,
            colorHex: pipe.colorHex,
            worldAnchor: pipe.pickGeometry.worldAnchor,
          },
          points: pipe.pickGeometry.points,
          hitRadius: pipe.pickGeometry.hitRadius,
          boundCenterX: pipe.pickGeometry.boundCenterX,
          boundCenterY: pipe.pickGeometry.boundCenterY,
          boundCenterZ: pipe.pickGeometry.boundCenterZ,
          boundRadiusSq: pipe.pickGeometry.boundRadiusSq,
        });
      }
    }
    // Policies & Signals 3D arcs, source pins, orange rings, road polylines, road braid, roof obelisks,
    // collar rings, source discs and coverage boxes are deleted (§2.2, §4.4, §5) and rendered cleanly on the
    // screen-space Canvas2D ink overlay owned by `stage/stage-controller.ts`.
    if (inkOverlayBridge?.getSignalsEdgeCounts) {
      const c = inkOverlayBridge.getSignalsEdgeCounts();
      lastSignalsEdgesTotal = c.total;
      lastSignalsEdgesDrawn = c.drawn;
    }

    commitOverlayBuffers(segs, arrows, rings, beacons, sourceDiscs, selfDiamonds, diamondRings, squareMarkers, berthBollards, orderRings);
    applyStageFlowUniformOpacities();
  }

  let lastGraphRef: CityRoadGraph | null = null;

  function rebuild(
    graph: CityRoadGraph,
    frame: ResearchDayFrame,
    state: ObservatoryState,
    buildingAnchors?: readonly EconomicBuildingAnchor[],
    resetTraffic = false,
  ) {
    const graphChanged = graph !== lastGraphRef;
    lastGraphRef = graph;
    cachedGraph = graph;
    cachedFrame = frame;
    if (graphChanged) {
      pendingRoads.clear();
      prepared.clear();
      lastRoadMaskKey = "";
      lastWalkerMaskKey = "";
    }
    if (state.levelPreviewOverride !== undefined) {
      levelPreviewOverride =
        state.levelPreviewOverride === null
          ? null
          : Math.max(1, Math.min(MAX_CART_LEVEL, Math.round(state.levelPreviewOverride)));
    }
    activeRoadPref = state.roadAppearance ?? "auto";
    activeStyleId = state.architecturalStyle ?? frame.architecturalStyle ?? DEFAULT_ARCHITECTURAL_STYLE;
    const nextRoadAppearance = resolveConcreteRoadAppearance(activeRoadPref, activeStyleId, frame, levelPreviewOverride);
    activeRoadAppearance = nextRoadAppearance;
    matsExt.setRoadAppearance?.(nextRoadAppearance);
    buildRoadNetwork(graph, frame);
    applyRoadAppearanceAndLodVisibility();
    syncCartsForFrame(graph, frame, resetTraffic);
    syncWalkersForFrame(graph, frame, buildingAnchors);
    updateOverlay(state);
  }

  function setHoveredHex(graph: CityRoadGraph | null, hexId: string | null) {
    if (!graph || !hexId || hexId === "castle") {
      hoveredHexDesiredVisible = false;
      hoveredHexOutline.visible = false;
      return;
    }
    const idx = graph.byId.get(hexId);
    if (idx === undefined) {
      hoveredHexDesiredVisible = false;
      hoveredHexOutline.visible = false;
      return;
    }
    const n = graph.nodes[idx]!;
    hoveredHexOutline.position.set(n.x, 0, n.z);
    hoveredHexOutline.rotation.set(0, n.rotY, 0);
    hoveredHexDesiredVisible = true;
    hoveredHexOutline.visible = !hudHidden;
  }

  function syncInkOverlay(state: ObservatoryState, view: InfoView) {
    inkOverlayBridge?.onOverlayState?.(hudHidden ? { ...state, hideHud: true } : state, view, cachedGraph, cachedFrame);
  }

  function setHideHud(hidden: boolean) {
    if (hudHidden === hidden) return;
    hudHidden = hidden;
    if (lastOverlayState) syncInkOverlay(lastOverlayState, conduitView);
    selectedHexOutline.visible = selectedHexDesiredVisible && !hudHidden;
    hoveredHexOutline.visible = hoveredHexDesiredVisible && !hudHidden;
    cartRingMesh.visible = cartRingDesiredVisible && !hudHidden;
  }

  function vehiclesVisible() {
    return cartsEnabled && !analysisHideTraffic && currentAltitude < 245;
  }

  function applyDynamicVisibility() {
    // Cohesive resolution transitions: walkers smooth out at `WALKER_CULL_ALT` (112u), carts stay visible across District/Wide (`< 245u`)!
    const showVehicles = vehiclesVisible();
    const showWalkers = !analysisHideTraffic && currentAltitude < WALKER_CULL_ALT;
    const changed = showVehicles !== lastVisVehicles || showWalkers !== lastVisWalkers;
    lastVisVehicles = showVehicles;
    lastVisWalkers = showWalkers;
    const classicNow = isClassicStyle();
    for (let i = 0; i < leveledCartPools.length; i++) {
      const pool = leveledCartPools[i]!;
      pool.body.visible = showVehicles && pool.body.count > 0;
      pool.metal.visible = showVehicles && pool.metal.count > 0;
      if (pool.emissive) pool.emissive.visible = !classicNow && showVehicles && pool.emissive.count > 0;
    }
    for (const load of loads.values()) load.visible = showVehicles && load.count > 0;
    if (!showVehicles) {
      steamPuffMesh.visible = false;
      wheelSpokeMesh.visible = false;
      riderPennantMesh.visible = false;
    }
    if (giftRiderPool) {
      giftRiderPool.body.visible = showVehicles && giftRiderPool.body.count > 0;
      if (giftRiderPool.roof) giftRiderPool.roof.visible = showVehicles && giftRiderPool.roof.count > 0;
    }
    pedestrians.group.visible = showWalkers && walkersEnabled;
    monumentWalkers.group.visible = showWalkers && walkersEnabled && monumentSites.length > 0;
    chariotBodyMesh.visible = showVehicles && isClassicStyle() && chariotBodyMesh.count > 0;
    chariotMetalMesh.visible = showVehicles && isClassicStyle() && chariotMetalMesh.count > 0;
    if (changed) {
      syncContactShadows();
    }
    if (!showVehicles || classicNow) {
      convoyLanternMesh.visible = false;
    }
    if (!showVehicles) {
      cartRingDesiredVisible = false;
      cartRingMesh.visible = false;
    } else {
      // Skip redundant GPU cart matrix re-uploads on every tiny orbit/zoom tick while paused unless visibility or zoom-lift meaningfully changed!
      const zoomLiftNow = cartZoomScaleLift();
      if (changed || Math.abs(zoomLiftNow - lastUploadedCartZoomLift) > 0.008) {
        syncCartMeshes();
      }
    }
  }

  function setAnalysisTrafficHidden(hidden: boolean) {
    if (analysisHideTraffic === hidden) return;
    analysisHideTraffic = hidden;
    lastVisVehicles = null;
    lastVisWalkers = null;
    applyDynamicVisibility();
    if (!hidden && currentAltitude < WALKER_CULL_ALT) {
      if (cachedGraph && cachedGraph.bridges.length > 0) {
      for (let i = 0; i < activeWalkers.length; i++) {
        const w = activeWalkers[i]!;
        const kerb = followFootway(w, cachedGraph.bridges);
        w.worldY = roadElevationAt(w.worldX, w.worldZ) + 0.05 + kerb;
      }
    }

    syncWalkerMeshes();
    }
  }

  function setLodAltitude(altitude: number) {
    const prevShowWalkers = currentAltitude < WALKER_CULL_ALT;
    currentAltitude = altitude;
    tradePipelines.setOverviewDeclutter?.(declutterAltitude(altitude));
    // The overview width of Trade switches with a margin, so a camera resting at the threshold never rebuilds each frame.
    const overview = tradeOverview ? altitude > TRADE_OVERVIEW_OFF : altitude >= TRADE_OVERVIEW_ON;
    if (overview !== tradeOverview) {
      tradeOverview = overview;
      if (conduitView === "trade" && lastOverlayState) updateOverlay(lastOverlayState, conduitView);
    }
    // Keep unified local/junction streets cohesive under boxy silhouette buildings through Region zoom (`< 340u`),
    // dropping only sub-pixel 3D curbs & dirt lanes above `165u`, keeping gleaming brass rails visible to `235u`, and switching to connected `macroRoads` at `>= 340u`!
    const useMacroRoads = altitude >= 340;
    const showRoadDetails = altitude < 165;
    const showRails = altitude < 235;
    const showWalkers = !analysisHideTraffic && altitude < WALKER_CULL_ALT;
    if (useMacroRoads !== lastVisMacroRoads || showRoadDetails !== lastVisRoadDetails || showRails !== lastVisRails) {
      applyRoadAppearanceAndLodVisibility();
    }
    applyDynamicVisibility();
    // A paused city rewrites no matrices on its own, so a change of fade does it here.
    if (vehiclesVisible() &&
      Math.abs(altitudeFade(altitude, VEHICLE_MOTION_FULL_ALT, VEHICLE_MOTION_END_ALT) - syncedMotionFade) > 0.04) {
      syncCartMeshes();
      syncGiftRiderMeshes();
    }
    if (showWalkers && prevShowWalkers &&
      Math.abs(altitudeFade(altitude, WALKER_SHRINK_ALT, WALKER_CULL_ALT) - syncedCrowdScale) > 0.04) {
      syncWalkerMeshes();
      syncContactShadows();
    }
    const zoomLiftNow = cartZoomScaleLift();
    if (
      Math.abs(zoomLiftNow - lastUploadedShadowZoomLift) > 0.008 ||
      showWalkers !== lastUploadedShadowWalkers
    ) {
      syncContactShadows();
    }
    if (showWalkers && !prevShowWalkers) {
      if (cachedGraph && cachedGraph.bridges.length > 0) {
      for (let i = 0; i < activeWalkers.length; i++) {
        const w = activeWalkers[i]!;
        const kerb = followFootway(w, cachedGraph.bridges);
        w.worldY = roadElevationAt(w.worldX, w.worldZ) + 0.05 + kerb;
      }
    }

    syncWalkerMeshes();
    }
  }

  let pulseOverlayOwned = false;

  const onFollowFocusChange = (seat: string | null) => {
    tradePipelines.setFocusFilter?.(seat ? { seat } : null);
  };
  followFocusListeners.add(onFollowFocusChange);

  function setMachineMode(active: boolean) {
    tradePipelines.setMachineMode(Boolean(active));
  }

  function setDuskBoost(amount: number) {
    tradePipelines.setDuskBoost?.(amount);
  }

  function triggerPolicyFirePulse(
    target: string | PolicyFirePulseTarget,
    opts?: PolicyFirePulseOptions,
  ): number {
    if (typeof target !== "string" && target.fromSeat) {
      tradePipelines.setFocusFilter?.({ seat: target.fromSeat });
    }
    // If trade pipelines are already built (e.g. Trade lens active), pulse directly.
    let fired = tradePipelines.triggerPolicyFirePulse(target, opts);
    if (fired > 0) return fired;
    // In City view (no trade overlay active), lazily build only the followed seat's policy-driven trade pipelines
    // for a single-shot 2s pulse, then hide automatically once expired.
    if (!cachedGraph || !cachedFrame || typeof target === "string") return 0;
    const seat = target.fromSeat;
    if (!seat) return 0;
    const inputs: TradePipelineInput[] = [];
    const seen = new Set<string>();
    for (const c of cachedFrame.carts) {
      if (c.fromSeat !== seat) continue;
      if (target.toSeat && c.toSeat !== target.toSeat) continue;
      if (target.good && c.good.toLowerCase() !== target.good.toLowerCase()) continue;
      const key = `pulse|${c.fromSeat}|${c.toSeat}|${c.good}`;
      if (seen.has(key)) continue;
      seen.add(key);
      inputs.push({
        id: key,
        fromSeat: c.fromSeat,
        toSeat: c.toSeat,
        good: c.good,
        colorHex: commodityHexFor(c.good),
        qty: Math.max(1, c.qty),
        prominence: "primary",
      });
      if (inputs.length >= 6) break;
    }
    if (inputs.length === 0) return 0;
    tradePipelines.rebuild(cachedGraph, inputs, roadElevationAt);
    fired = tradePipelines.triggerPolicyFirePulse(target, opts);
    if (fired > 0) {
      pulseOverlayOwned = true;
      tradePipelines.group.visible = true;
    }
    return fired;
  }

  function syncOverlayMeshVisibility() {
    const v = overlayDesiredVisible;
    segMesh.visible = v && segMesh.count > 0;
    arrowMesh.visible = v && arrowMesh.count > 0;
    tradePipelines.group.visible = v || (pulseOverlayOwned && (tradePipelines.getActivePulseCount?.() ?? 0) > 0);
    coverageMesh.visible = v && coverageMesh.count > 0;
    brokenMesh.visible = v && brokenMesh.count > 0;
    zoneRingMesh.visible = v && zoneRingMesh.count > 0;
    sourceDiscMesh.visible = v && sourceDiscMesh.count > 0;
    beaconPinMesh.visible = v && beaconPinMesh.count > 0;
    selfDiamondMesh.visible = false;
    selfObeliskMesh.visible = v && selfObeliskMesh.count > 0;
    selfCollarRingMesh.visible = v && selfCollarRingMesh.count > 0;
    signalDiamondRingMesh.visible = v && signalDiamondRingMesh.count > 0;
    signalSquareMarkerMesh.visible = v && signalSquareMarkerMesh.count > 0;
    signalBerthBollardMesh.visible = v && signalBerthBollardMesh.count > 0;
    signalSquarePacketMesh.visible = v && signalSquarePacketMesh.count > 0;
  }

  function setOverlayVisible(visible: boolean) {
    overlayDesiredVisible = visible;
    syncOverlayMeshVisibility();
    if (visible && conduitView === "agents") {
      applyStageFlowUniformOpacities();
    }
  }

  /**
   * Update the 6-bit UKKIN Stage flow bitmask + independent `harborSales` toggle.
   * Rebuilds trade/signal subsets ONLY when trade/signal bits actually change; opacity updates are uniform-only!
   */
  function setStageFlows(flows: StageFlowConfig, opacities?: Partial<StageFlowOpacities>) {
    const prevMask = stageFlowConfig.mask;
    const prevHarbor = stageFlowConfig.harborSales;
    stageFlowConfig = {
      mask: flows.mask,
      harborSales: Boolean(flows.harborSales),
    };
    const nextOp = stageFlowOpacitiesFromConfig(stageFlowConfig);
    if (opacities) {
      Object.assign(nextOp, opacities);
    }
    stageFlowOpacities = nextOp;

    const tradeSigMask =
      StageFlowFlag.AGENT_TRADE | StageFlowFlag.CASTLE_DELIVERIES | StageFlowFlag.SIGNALS;
    const topologyChanged =
      (prevMask & tradeSigMask) !== (stageFlowConfig.mask & tradeSigMask) ||
      prevHarbor !== stageFlowConfig.harborSales;

    if (topologyChanged && lastOverlayState && cachedGraph && cachedFrame && conduitView === "agents") {
      updateOverlay({ ...lastOverlayState, stageFlows: stageFlowConfig });
    } else {
      applyStageFlowUniformOpacities();
    }
  }

  /** Pure uniform-only opacity update (ZERO geometry rebuilds!). */
  function setStageFlowOpacities(opacities: Partial<StageFlowOpacities>) {
    stageFlowOpacities = { ...stageFlowOpacities, ...opacities };
    applyStageFlowUniformOpacities();
  }

  function getStageFlowOpacities(): Readonly<StageFlowOpacities> {
    return stageFlowOpacities;
  }

  function setRenderTier(tier: "interactive" | "studio" | "cinema_4k") {
    if (activeRenderTier === tier) return;
    activeRenderTier = tier;
    if (lastOverlayState && cachedGraph && cachedFrame) {
      updateOverlay(lastOverlayState);
    }
  }

  function setFocusSeats(seats: ReadonlySet<string> | null, dimOpacity?: number) {
    focusSeats = seats && seats.size > 0 ? new Set(seats) : null;
    if (dimOpacity !== undefined && Number.isFinite(dimOpacity)) {
      focusDimOpacity = Math.max(0.05, Math.min(0.85, dimOpacity));
    }
    if (lastOverlayState && cachedGraph && cachedFrame) {
      updateOverlay(lastOverlayState);
    } else {
      applyOverlayVisuals();
    }
  }

  function animate(dtSec: number, playing: boolean, speed: number) {
    // Pause packet animation cleanly when prefers-reduced-motion is active (unless driven by explicit cinema_4k fixed-step!)
    const allowPacketMotion = !prefersReducedMotion || activeRenderTier === "cinema_4k";
    const hasAnimatedOverlay =
      allowPacketMotion && (
        (arrowMesh.visible && animatedArrowTracks.length > 0) ||
        (selfCollarRingMesh.visible && (cachedOverlaySelfDiamonds.length > 0 || cachedOverlayOrderRings.length > 0)) ||
        (signalSquareMarkerMesh.visible && cachedOverlaySquareMarkers.length > 0)
      );
    if (hasAnimatedOverlay) {
      const arrowRate = playing ? Math.min(1.6, 0.9 + speed * 0.2) : 0.75;
      overlayArrowClock += dtSec * arrowRate;
      if (arrowMesh.visible && animatedArrowTracks.length > 0) {
        syncAnimatedOverlayArrows();
      } else if (selfCollarRingMesh.visible && (cachedOverlaySelfDiamonds.length > 0 || cachedOverlayOrderRings.length > 0)) {
        syncSelfSpireCollars();
      }
      if (signalSquareMarkerMesh.visible && cachedOverlaySquareMarkers.length > 0) {
        syncMarketPingMarkers();
      }
    }
    if (tradePipelines.group.visible && tradePipelines.hasPipelines()) {
      tradePipelines.animate(dtSec, playing, speed);
      if (pulseOverlayOwned && (tradePipelines.getActivePulseCount?.() ?? 0) === 0) {
        pulseOverlayOwned = false;
        if (!segMesh.visible) {
          tradePipelines.clear();
          tradePipelines.group.visible = false;
        }
      }
    }
    // P0-4 FIX: Unified Play/Pause semantics — when PAUSED, ALL actors (carts, gift riders AND walkers) pause cleanly together!
    if (machineEraVisual.active && conduitRibbonMesh.visible && playing) {
      conduitClock += dtSec * Math.max(0.5, speed);
      syncMachineConduits(false);
    }
    if (!playing) return;
    simClock += dtSec * Math.max(0.5, speed);
    if (analysisHideTraffic) return;
    // At 8×, a single large step could skip an entire junction before
    // rebuilding its spatial buckets. Keep the physical sampling interval
    // bounded while retaining the user's playback rate.
    const steps = Math.max(1, Math.ceil(dtSec * speed / 0.045));
    stepWalkers(dtSec * Math.max(0.5,speed));
    for (let i=0; i<steps; i++) stepCarts(dtSec/steps, speed, i === steps-1);
  }

  function cartDistanceSq(ray: Ray, c: ActiveCart): number {
    const sc = c.visualScale;
    _pickCartPt.set(c.worldX, c.worldY + 0.85 * sc, c.worldZ);
    if (!isClassicStyle() || c.cartLevel < 5) return ray.distanceSqToPoint(_pickCartPt);
    // Include the draft team and rear load without widening the hit area across lanes.
    const imperial = c.cartLevel >= 9;
    const dx = Math.sin(c.yaw) * sc, dz = Math.cos(c.yaw) * sc;
    const rear = imperial ? -2.61 : -1;
    const front = imperial ? 3.2 : 1.35;
    _pickA.set(c.worldX + dx * rear, _pickCartPt.y, c.worldZ + dz * rear);
    _pickB.set(c.worldX + dx * front, _pickCartPt.y, c.worldZ + dz * front);
    return ray.distanceSqToSegment(_pickA, _pickB);
  }

  function pickCart(ray: Ray): string | null {
    if (!vehiclesVisible()) return null;
    let bestId: string | null = null;
    let bestDistSq = 3.2 * 3.2;
    const p = _pickCartPt;
    for (const c of activeCarts) {
      if (!c.visible) continue;
      const dSq = cartDistanceSq(ray, c);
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

  function pickCartAt(ray: Ray): { dist: number; hit: PickedCartInfo } | null {
    if (!vehiclesVisible()) return null;
    let best: PickedCartInfo | null = null;
    let bestDistSq = 3.2 * 3.2;
    let bestCamDist = Infinity;
    const p = _pickCartPt;
    for (const c of activeCarts) {
      if (!c.visible) continue;
      const dSq = cartDistanceSq(ray, c);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestCamDist = p.distanceTo(ray.origin);
        const label = isClassicStyle() ? convoyLabelForLevel(c.cartLevel) : `Trade Cart L${c.cartLevel}`;
        const [homeRole, targetRole] = inferTripRoles(c.trip.good, "workshop", "warehouse");
        best = {
          id: c.trip.id,
          kind: "cart",
          role: isClassicStyle() ? "convoy" : "cart",
          label,
          homeRole,
          targetRole,
          cargoGood: c.trip.good ?? null,
          agentSeat: c.trip.fromSeat ?? null,
          worldPos: [c.worldX, c.worldY, c.worldZ],
        };
      }
    }
    for (const r of activeGiftRiders) {
      if (!r.visible) continue;
      p.set(r.worldX, r.worldY + 0.9, r.worldZ);
      const dSq = ray.distanceSqToPoint(p);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestCamDist = p.distanceTo(ray.origin);
        const [homeRole, targetRole] = inferTripRoles(r.trip.good, "castle", "market");
        best = {
          id: r.trip.id,
          kind: "rider",
          role: "rider",
          label: "Courier",
          homeRole,
          targetRole,
          cargoGood: r.trip.good ?? null,
          agentSeat: r.trip.fromSeat ?? null,
          worldPos: [r.worldX, r.worldY, r.worldZ],
        };
      }
    }
    for (const ch of chariotStates) {
      if (!ch.visible) continue;
      p.set(ch.x, ch.y + 0.85, ch.z);
      const dSq = ray.distanceSqToPoint(p);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestCamDist = p.distanceTo(ray.origin);
        best = {
          id: ch.id,
          kind: "cart",
          role: "charioteer",
          label: "Charioteer",
          homeRole: ch.siteName,
          targetRole: ch.siteName,
          cargoGood: null,
          agentSeat: null,
          worldPos: [ch.x, ch.y, ch.z],
        };
      }
    }
    return best ? { dist: bestCamDist, hit: best } : null;
  }

  function pickWalkerAt(ray: Ray): { dist: number; hit: PickedWalkerInfo } | null {
    if (analysisHideTraffic || !walkersEnabled || currentAltitude >= WALKER_CULL_ALT) return null;
    // Generous upright hit capsule (radius 1.65m, height 0..2.45m) prioritizing closest ray-to-centerline hit.
    const WALKER_PICK_RADIUS = 1.65;
    const WALKER_PICK_RADIUS_SQ = WALKER_PICK_RADIUS * WALKER_PICK_RADIUS;
    const WALKER_PICK_HEIGHT = 2.45;
    const MAX_DIST = 240;

    let best: PickedWalkerInfo | null = null;
    let bestDSq = WALKER_PICK_RADIUS_SQ;
    let bestCamDist = MAX_DIST;

    for (let i = 0; i < activeWalkers.length; i++) {
      const w = activeWalkers[i]!;
      _pickA.set(w.worldX, w.worldY, w.worldZ);
      _pickB.set(w.worldX, w.worldY + WALKER_PICK_HEIGHT, w.worldZ);
      const dSq = ray.distanceSqToSegment(_pickA, _pickB, _pickRayPt, _pickSegPt);
      if (dSq > WALKER_PICK_RADIUS_SQ) continue;
      const camDist = _pickRayPt.distanceTo(ray.origin);
      if (camDist > MAX_DIST) continue;
      if (dSq < bestDSq - 1e-4 || (Math.abs(dSq - bestDSq) <= 1e-4 && camDist < bestCamDist)) {
        bestDSq = dSq;
        bestCamDist = camDist;
        const meta = streetWalkerPickMeta(w, i);
        best = {
          id: meta.id,
          kind: "walker",
          role: meta.role,
          label: meta.label,
          homeRole: meta.homeRole,
          targetRole: meta.targetRole,
          cargoGood: meta.cargoGood,
          agentSeat: meta.agentSeat,
          worldPos: [w.worldX, w.worldY, w.worldZ],
        };
      }
    }

    for (let i = 0; i < monumentWalkerStates.length; i++) {
      const st = monumentWalkerStates[i]!;
      _pickA.set(st.x, st.y, st.z);
      _pickB.set(st.x, st.y + WALKER_PICK_HEIGHT, st.z);
      const dSq = ray.distanceSqToSegment(_pickA, _pickB, _pickRayPt, _pickSegPt);
      if (dSq > WALKER_PICK_RADIUS_SQ) continue;
      const camDist = _pickRayPt.distanceTo(ray.origin);
      if (camDist > MAX_DIST) continue;
      if (dSq < bestDSq - 1e-4 || (Math.abs(dSq - bestDSq) <= 1e-4 && camDist < bestCamDist)) {
        bestDSq = dSq;
        bestCamDist = camDist;
        best = {
          id: st.id,
          kind: "walker",
          role: st.role,
          label: st.label,
          homeRole: st.siteName,
          targetRole: st.targetName,
          cargoGood: null,
          agentSeat: null,
          worldPos: [st.x, st.y, st.z],
        };
      }
    }

    if (best) return { dist: bestCamDist, hit: best };

    const hA = pedestrians.pickWalkerAt(ray);
    const hB = monumentWalkers.pickWalkerAt(ray);
    if (hA && hB) return hA.dist <= hB.dist ? hA : hB;
    return hA ?? hB;
  }

  function pickOverlayArc(ray: Ray): OverlayArcPickInfo | null {
    const inkHit = inkOverlayBridge?.pickOverlayArc?.(ray) ?? null;
    if (inkHit) return inkHit;
    if (pickableArcs.length === 0) return null;
    let bestInfo: OverlayArcPickInfo | null = null;
    let bestScore = Infinity;
    let bestCamDist = Infinity;
    const SAMPLES = 16;

    for (let i = 0; i < pickableArcs.length; i++) {
      const arc = pickableArcs[i]!;
      _pickCenter.set(arc.boundCenterX, arc.boundCenterY, arc.boundCenterZ);
      if (ray.distanceSqToPoint(_pickCenter) > arc.boundRadiusSq) continue;

      if (arc.kind === "pipeline") {
        const pts = arc.points;
        if (pts.length < 2) continue;
        _pickA.set(pts[0]!.x, pts[0]!.y, pts[0]!.z);
        for (let s = 1; s < pts.length; s++) {
          const p = pts[s]!;
          _pickB.set(p.x, p.y, p.z);
          const dSq = ray.distanceSqToSegment(_pickA, _pickB, _pickRayPt, _pickSegPt);
          const camDist = _pickRayPt.distanceTo(ray.origin);
          const tol = Math.max(1.35, arc.hitRadius * 1.65 + camDist * 0.008);
          const tolSq = tol * tol;
          if (dSq <= tolSq) {
            const score = dSq / tolSq;
            if (score < bestScore - 0.06 || (Math.abs(score - bestScore) <= 0.06 && camDist < bestCamDist)) {
              bestScore = score;
              bestCamDist = camDist;
              bestInfo = arc.info;
            }
          }
          _pickA.copy(_pickB);
        }
        continue;
      }

      let prevT = 0.04;
      let prevArch = 4 * prevT * (1 - prevT);
      _pickA.set(
        arc.fromX + arc.dx * prevT + arc.perpX * arc.lateralBend * prevArch,
        arc.baseY + arc.arcOffsetY + arc.apexY * prevArch,
        arc.fromZ + arc.dz * prevT + arc.perpZ * arc.lateralBend * prevArch,
      );

      for (let s = 1; s <= SAMPLES; s++) {
        const t = 0.04 + (0.92 * s) / SAMPLES;
        const arch = 4 * t * (1 - t);
        _pickB.set(
          arc.fromX + arc.dx * t + arc.perpX * arc.lateralBend * arch,
          arc.baseY + arc.arcOffsetY + arc.apexY * arch,
          arc.fromZ + arc.dz * t + arc.perpZ * arc.lateralBend * arch,
        );
        const dSq = ray.distanceSqToSegment(_pickA, _pickB, _pickRayPt, _pickSegPt);
        const camDist = _pickRayPt.distanceTo(ray.origin);
        const tol = Math.max(2.1, arc.hitRadius * 2.6 + camDist * 0.013);
        const tolSq = tol * tol;
        if (dSq <= tolSq) {
          // Normalized ray-proximity score (0 = dead center on ribbon, 1 = edge of hit tube); tie-break closer to camera!
          const score = dSq / tolSq;
          if (score < bestScore - 0.08 || (Math.abs(score - bestScore) <= 0.08 && camDist < bestCamDist)) {
            bestScore = score;
            bestCamDist = camDist;
            bestInfo = arc.info;
          }
        }
        _pickA.copy(_pickB);
      }
    }
    return bestInfo;
  }

  function setHoveredOverlayArc(id: string | null): boolean {
    const inkChanged = inkOverlayBridge?.setHoveredOverlayArc?.(id) ?? false;
    let normalized: string | null = null;
    if (id !== null) {
      for (let i = 0; i < pickableArcs.length; i++) {
        if (pickableArcs[i]!.info.id === id) {
          normalized = id;
          break;
        }
      }
    }
    if (hoveredOverlayArcId === normalized) return inkChanged;
    hoveredOverlayArcId = normalized;
    applyOverlayVisuals();
    return true;
  }

  function getHoveredOverlayArc(): OverlayArcPickInfo | null {
    return inkOverlayBridge?.getHoveredOverlayArc?.() ?? findHoveredArcInfo();
  }

  function getPickableOverlayArcCount(): number {
    return pickableArcs.length + (inkOverlayBridge?.getPickableOverlayArcCount?.() ?? 0);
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
    return walkersEnabled && !analysisHideTraffic && currentAltitude < WALKER_CULL_ALT ? activeWalkers.length : 0;
  }

  function getActiveWalkers(): ActiveWalkerSnapshot[] {
    const out: ActiveWalkerSnapshot[] = [];
    for (let i = 0; i < activeWalkers.length; i++) {
      const w = activeWalkers[i]!;
      out.push({
        kind: w.kind,
        mission: w.mission,
        seat: w.seat,
        fromBuildingId: w.fromBuildingId,
        toBuildingId: w.toBuildingId,
        fromRole: w.fromRole,
        toRole: w.toRole,
        worldX: Math.round(w.worldX * 100) / 100,
        worldZ: Math.round(w.worldZ * 100) / 100,
        t: Math.round(w.t * 1000) / 1000,
        paused: w.pauseTimer > 0,
      });
    }
    return out;
  }

  function getOverlayCounts(): {
    segments: number;
    arrows: number;
    signalsEdgesTotal: number;
    signalsEdgesDrawn: number;
  } {
    const tp = tradePipelines.getCounts();
    const sigCounts = inkOverlayBridge?.getSignalsEdgeCounts?.();
    return {
      segments: segMesh.count + tp.segments,
      arrows: arrowMesh.count + tp.arrows,
      signalsEdgesTotal: sigCounts ? sigCounts.total : lastSignalsEdgesTotal,
      signalsEdgesDrawn: sigCounts ? sigCounts.drawn : lastSignalsEdgesDrawn,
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
        cartLevel: c.cartLevel,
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

  function journeyTarget(id: string, out = { x: 0, z: 0, progress: 0, queued: false }) {
    let actor: ActiveCart | ActiveGiftRider | undefined;
    for (let i = 0; i < activeCarts.length; i++) {
      if (activeCarts[i]!.trip.id === id) { actor = activeCarts[i]; break; }
    }
    if (!actor) for (let i = 0; i < activeGiftRiders.length; i++) {
      if (activeGiftRiders[i]!.trip.id === id) { actor = activeGiftRiders[i]; break; }
    }
    if (!actor || (!actor.visible && actor.spawnDelay <= 0)) return null;
    out.x = actor.visible ? actor.worldX : actor.path[0]!.x;
    out.z = actor.visible ? actor.worldZ : actor.path[0]!.z;
    out.progress = actor.t;
    out.queued = !actor.visible;
    return out;
  }

  function getCompletedCartTrips(): number {
    return completedTripsCount;
  }

  function getInstanceCount(): number {
    let dynamicUnits = 0;
    for (let i = 0; i < leveledCartPools.length; i++) {
      const p = leveledCartPools[i]!;
      if (p.body.visible) {
        dynamicUnits += p.body.count + p.metal.count + p.body.count + (p.emissive ? p.emissive.count : 0);
      }
    }
    if (wheelSpokeMesh.visible) dynamicUnits += wheelSpokeMesh.count;
    if (steamPuffMesh.visible) dynamicUnits += steamPuffGeo.instanceCount;
    if (riderPennantMesh.visible) dynamicUnits += riderPennantMesh.count;
    if (giftRiderPool && giftRiderPool.body.visible) {
      dynamicUnits += giftRiderPool.body.count + (giftRiderPool.roof ? giftRiderPool.roof.count : 0);
    }
    if (pedestrians.group.visible) dynamicUnits += activeWalkers.length;
    const roadMeshCount = unifiedRoads
      ? (unifiedRoads.curbMesh.visible ? 5 : 3) +
        (unifiedRoads.railMesh.visible ? 1 : 0) +
        (unifiedRoads.accentMesh.visible ? 1 : 0)
      : 0;
    return (
      roadMeshCount +
      dynamicUnits +
      (contactShadowMesh.visible ? contactShadowMesh.count : 0) +
      (segMesh.visible ? segMesh.count : 0) +
      (arrowMesh.visible ? arrowMesh.count : 0) +
      (tradePipelines.group.visible ? tradePipelines.getCounts().arrows : 0) +
      (coverageMesh.visible ? coverageMesh.count : 0) +
      (brokenMesh.visible ? brokenMesh.count : 0) +
      (zoneRingMesh.visible ? zoneRingMesh.count : 0) +
      (sourceDiscMesh.visible ? sourceDiscMesh.count : 0) +
      (beaconPinMesh.visible ? beaconPinMesh.count : 0) +
      (selfObeliskMesh.visible ? selfObeliskMesh.count : 0) +
      (selfCollarRingMesh.visible ? selfCollarRingMesh.count : 0) +
      (signalDiamondRingMesh.visible ? signalDiamondRingMesh.count : 0) +
      (signalSquareMarkerMesh.visible ? signalSquareMarkerMesh.count : 0) +
      (signalBerthBollardMesh.visible ? signalBerthBollardMesh.count : 0) +
      (signalSquarePacketMesh.visible ? signalSquarePacketMesh.count : 0)
    );
  }

  function dispose() {
    followFocusListeners.delete(onFollowFocusChange);
    paving.dispose();
    prepared.clear();
    if (unifiedRoads) {
      unifiedRoads.dispose();
      unifiedRoads = null;
    }
    if (macroRoads) {
      macroRoads.dispose();
      macroRoads = null;
    }
    pedestrians.dispose();
    monumentWalkers.dispose();
    romanChariot.body.dispose();
    romanChariot.metal.dispose();
    chariotBodyMesh.dispose();
    chariotMetalMesh.dispose();
    leveledCartSet.dispose();
    for (const rc of romanConvoys) {
      rc.body.dispose();
      rc.metal.dispose();
    }
    cartMetalMat.dispose();
    classicCartBodyMat.dispose();
    classicRiderRoofMat.dispose();
    for(const load of loads.values()){load.dispose(); load.geometry.dispose();}
    cartCargoMat.dispose();
    cartEmissiveMat.dispose();
    wheelSpokeGeo.dispose();
    wheelSpokeMat.dispose();
    steamQuadGeo.dispose();
    steamPuffGeo.dispose();
    steamPuffMat.dispose();
    riderPennantGeo.dispose();
    riderPennantMat.dispose();
    contactShadowGeo.dispose();
    contactShadowMat.dispose();
    contactShadowTex?.dispose();
    segGeo.dispose();
    arrowGeo.dispose();
    tradePipelines.dispose();
    coverageGeo.dispose();
    brokenGeo.dispose();
    ringGeo.dispose();
    zoneRingMat.dispose();
    sourceDiscGeo.dispose();
    sourceDiscMat.dispose();
    beaconPinGeo.dispose();
    selfDiamondGeo.dispose();
    selfObeliskGeo.dispose();
    selfObeliskMat.dispose();
    selfCollarRingGeo.dispose();
    selfCollarRingMat.dispose();
    signalDiamondRingGeo.dispose();
    signalSquareMarkerGeo.dispose();
    signalBerthBollardGeo.dispose();
    signalSquarePacketGeo.dispose();
    rectOutlineGeo.dispose();
    vectorSegMat.dispose();
    vectorArrowMat.dispose();
    selectedHexMat.dispose();
    hoveredHexMat.dispose();
    cartRingMesh.geometry.dispose();
    cartRingMesh.material.dispose();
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
    getAvenueLights: () => unifiedRoads?.geometries.avenueLights,
    setInkOverlayBridge(bridge: MotionInkOverlayBridge | null) {
      inkOverlayBridge = bridge;
    },
    prepareRoads,
    rebuild,
    updateOverlay,
    setOverlayVisible,
    setStageFlows,
    setStageFlowOpacities,
    getStageFlowOpacities,
    setRenderTier,
    setFocusSeats,
    setHideHud,
    setAnalysisTrafficHidden,
    setStreetActivity(walkers,carts) {
      if(walkers===walkersEnabled && carts===cartsEnabled)return;
      walkersEnabled=walkers;
      cartsEnabled=carts;
      lastVisVehicles=lastVisWalkers=null;
      applyDynamicVisibility();
      syncCartMeshes();
      syncGiftRiderMeshes();
      syncContactShadows();
    },
    setHoveredHex,
    setLodAltitude,
    setMachineEraVisual,
    setMachineMode,
    setDuskBoost,
    triggerPolicyFirePulse,
    setRoadAppearance,
    setLevelPreviewOverride,
    animate,
    pickCart,
    pickCartAt,
    pickWalkerAt,
    pickOverlayArc,
    setHoveredOverlayArc,
    getHoveredOverlayArc,
    getPickableOverlayArcCount,
    getActiveCartCount,
    getActiveGiftRidersCount,
    getActiveWalkersCount,
    getOverlayCounts,
    getActiveCarts,
    journeyTarget,
    getActiveWalkers,
    getCompletedCartTrips,
    getInstanceCount,
    dispose,
  };
}
