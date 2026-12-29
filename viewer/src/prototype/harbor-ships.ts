import { coastGrowth, coastalWaveEdge, getActiveWorldPlan, type WorldPlan } from "./world-plan";
/**
 * Project Eridu — GTA-Style Merchant Trade Ships, Harbor Docking State Machine & Multi-Layer Water Trails
 *
 * Self-contained 3D river commerce system:
 *   - Authentic Mesopotamian / Mediterranean merchant ships (curved cedar planked hull with raised
 *     prow & sternpost, deck cabin + lantern, mast, yardarm, billowing curved canvas sail with
 *     colored guild stripe + flapping pennant, and visible stacked deck cargo tinted by REAL
 *     traded commodities from `frame.carts`).
 *   - Smooth 5-state Harbor docking cycle (`approaching` -> `docking` -> `docked_trading` ->
 *     `casting_off` -> `departing`): vessels sail the curved valley river (`riverCenterX`), bank into
 *     bends, ride `sampleRiverWave`, glide cleanly alongside the Harbor pier to a full stop, emit
 *     luminous trade-transfer cargo trace arcs between ship deck and Harbor crane/warehouse, then
 *     cast off and return to the river channel.
 *   - Multi-layer speed-reactive water trails:
 *       1. World-space history ribbon following the stern through turns,
 *       2. World-space curved churning stern foam trail stamps (ring buffer in one InstancedMesh),
 *       3. Cutwater bow spray foam collar at cruising speed,
 *       4. Soft expanding concentric idle ripples while moored at the Harbor pier.
 *   - ZERO day-to-day jitter or reset: `setFrame()` updates cargo colors & trade intensity smoothly
 *     without resetting ship positions, docking timers, or wake trails.
 */

import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4, LineSegments, LineBasicMaterial,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  QuadraticBezierCurve3, type Ray, Sphere,
  Quaternion,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
} from "three";
import { riverCenterX, riverHalfWidth } from "./grid";
import { sumerianCargoHexFor } from "./assets/leveled-carts";
import { createWakeFleet } from "./stern-trails";
import { sampleRiverWave } from "./materials";
import { COMMODITY_HEX, type MachineEraVisualState, type ResearchDayFrame } from "./types";
import { WORLD_NAMES } from "./walker-dialogue";

export const DEFAULT_HARBOR_WATER_Y = -0.58;

export interface HarborBerthAnchor {
  /** World X where a docked ship's centerline rests alongside the pier (in water). */
  x: number;
  /** World Z of the primary Harbor berth along the pier. */
  z: number;
  /** World X of the quay/warehouse crane deck where trade traces land. */
  bankX: number;
  /** World X of the outer edge of the timber wharf pier. */
  pierX: number;
  /** World X of the navigable mid-river channel opposite the Harbor. */
  channelX: number;
  /** +1 for East bank, -1 for West bank. */
  side: number;
  /** Yaw (radians, Three.js Y-rotation) parallel to the Harbor pier facing downstream/upstream. */
  yaw: number;
}

export type ShipClassId = "fishing_boat" | "grain_ship" | "wine_galley" | "imperial_flagship";

export interface ShipClassSpec {
  id: ShipClassId;
  label: string;
  origin: string;
  defaultGood: string;
  stripeHex: number;
  pennantHex: number;
  hullScaleX: number;
  hullScaleZ: number;
  sailScaleY: number;
  scaleMult: number;
}

export const SHIP_CLASSES: Record<ShipClassId, ShipClassSpec> = {
  fishing_boat: {
    id: "fishing_boat",
    label: WORLD_NAMES.ships.fishing_boat,
    origin: "Outer Bay",
    defaultGood: "fish",
    stripeHex: 0x7c4a32,
    pennantHex: 0x8d6c44,
    hullScaleX: 0.88,
    hullScaleZ: 0.92,
    sailScaleY: 0.88,
    scaleMult: 0.82,
  },
  grain_ship: {
    id: "grain_ship",
    label: WORLD_NAMES.ships.grain_ship,
    origin: "River Farms",
    defaultGood: "grain",
    stripeHex: 0xa8763c,
    pennantHex: 0xb8893c,
    hullScaleX: 1.10,
    hullScaleZ: 1.04,
    sailScaleY: 1.02,
    scaleMult: 1.04,
  },
  wine_galley: {
    id: "wine_galley",
    label: WORLD_NAMES.ships.wine_galley,
    origin: "Southern Coast",
    defaultGood: "wine",
    stripeHex: 0x8f2d28,
    pennantHex: 0x9e3428,
    hullScaleX: 0.94,
    hullScaleZ: 1.14,
    sailScaleY: 1.06,
    scaleMult: 1.06,
  },
  imperial_flagship: {
    id: "imperial_flagship",
    label: WORLD_NAMES.ships.imperial_flagship,
    origin: "Imperial Fleet",
    defaultGood: "gold",
    stripeHex: 0x9e2a2b,
    pennantHex: 0xc99a3b,
    hullScaleX: 1.12,
    hullScaleZ: 1.18,
    sailScaleY: 1.16,
    scaleMult: 1.22,
  },
};

export interface VesselObservation {
  id:number;
  x:number;
  z:number;
  state:string;
  tripId:string|null;
  shipClass?: ShipClassId;
  label?: string;
  origin?: string;
  cargoGood?: string;
}

export interface HarborShipsSystem {
  pick(ray:Ray):VesselObservation|null;
  pickShipAt(ray:Ray):VesselObservation|null;
  observe(id:number):VesselObservation|null;
  group: Group;
  setFrame(frame: ResearchDayFrame, berth?: HarborBerthAnchor, bridgeZs?: readonly number[]): void;
  /** Scales autonomous merchant ship cadence & turnaround with Act II `scoreMultiplier` (subdued if stalled). */
  setMachineEraVisual(visual: MachineEraVisualState): void;
  setVisible(visible: boolean): void;
  setLodAltitude(altitude: number, renderDistMult?: number): void;
  animate(elapsedSec: number, dt: number, paused?: boolean, waveTime?:number): void;
  getActiveShipCount(): number;
  getDockedShipCount(): number;
  dispose(): void;
}

type ShipState = "approaching" | "docking" | "docked_trading" | "casting_off" | "departing";

interface WakeStamp {
  active: boolean;
  x: number;
  z: number;
  yaw: number;
  age: number;
  maxAge: number;
  baseW: number;
  baseL: number;
  intensity: number;
}

interface TradeTraceVisual {
  group: Group;
  arcLine: Mesh;
  orbs: Mesh[];
  mat: MeshBasicMaterial;
  orbMat: MeshBasicMaterial;
}

interface MerchantShipActor {
  id: number;
  root: Group;
  hullPivot: Group;
  mastPivot: Group;
  sailMesh: Mesh;
  pennantMesh: Mesh;
  foreAndAft: Mesh;
  merchantRig: Mesh[];
  bowSprayMesh: Mesh;
  bowSprayMat: MeshBasicMaterial;
  cargoMeshes: Mesh[];
  cargoMats: MeshStandardMaterial[];
  stripeMat: MeshStandardMaterial;
  pennantMat: MeshStandardMaterial;
  trace: TradeTraceVisual;

  // Kinematics & GTA-style docking state
  state: ShipState;
  berthSlot: number; // -1 none, 0 primary, 1 secondary
  direction: 1 | -1; // +1 sailing south (+Z), -1 sailing north (-Z)
  laneFrac: number; // fraction of river half-width (-0.5..+0.5)
  x: number;
  z: number;
  yaw: number;
  speed: number;
  cruiseSpeed: number;
  turnRate: number;
  stateTimer: number;
  stateDuration: number;
  cargoSwapped: boolean;
  scale: number;
  phase: number;
  /** Smooth 0..1 tabernacle mast lowering & sail furling progress when passing under river bridges. */
  bridgeLowerT: number;

  // Smooth curve endpoints for docking & casting off
  curveStartX: number;
  curveStartZ: number;
  curveCtrlX: number;
  curveCtrlZ: number;
  curveEndX: number;
  curveEndZ: number;

  // Stern wake stamp timer & ring buffer offset
  wakeAccum: number;
  wakeCursor: number;
  tripId:string|null;
  cargoGood: string;
  shipClass: ShipClassId;
  /** True when recorded Harbor event flows harbor -> ship (export), false when ship -> harbor (import). */
  traceReverseDir: boolean;
  active: boolean;
}

const MAX_SHIPS = 7;
const STAMPS_PER_SHIP = 18;
const TOTAL_WAKE_STAMPS = MAX_SHIPS * STAMPS_PER_SHIP;
const IDLE_RINGS_PER_SHIP = 3;
const TOTAL_IDLE_RINGS = MAX_SHIPS * IDLE_RINGS_PER_SHIP;
const RIVER_WRAP_Z = 188;

const DEFAULT_CARGO_GOODS = ["grain", "wine", "cloth", "bread", "timber", "furniture", "bricks"] as const;
const GUILD_STRIPE_PALETTE = [
  0xb91c1c, // deep Sumerian crimson
  0x1d4ed8, // royal lapis cobalt
  0x0f766e, // Mediterranean teal
  0xb45309, // burnished amber
  0x6d28d9, // Tyrian purple
  0x15803d, // cedar emerald
  0xbe123c, // Phoenician rose
] as const;

// ---------------------------------------------------------------- Procedural Textures (Zero Bricks!)

function makeWoodPlankCanvasTex(): CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#5c3921";
  ctx.fillRect(0, 0, 256, 256);
  const plankH = 32;
  for (let row = 0; row < 8; row++) {
    const y = row * plankH;
    const tone = 72 + ((row * 19) % 28);
    ctx.fillStyle = `rgb(${tone + 20}, ${Math.round(tone * 0.65)}, ${Math.round(tone * 0.36)})`;
    ctx.fillRect(0, y + 1, 256, plankH - 2);
    // Subtle wood grain streaks
    ctx.strokeStyle = "rgba(32, 16, 8, 0.28)";
    ctx.lineWidth = 1.2;
    for (let g = 0; g < 6; g++) {
      const gy = y + 4 + g * 4.5;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.bezierCurveTo(85, gy + ((row + g) % 2 ? 1.5 : -1.5), 170, gy - 1.2, 256, gy);
      ctx.stroke();
    }
    // Dark tarred caulk seam
    ctx.fillStyle = "rgba(24, 14, 8, 0.72)";
    ctx.fillRect(0, y, 256, 2);
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeFoamStampTex(): CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.clearRect(0, 0, 128, 128);

  // Airy lacy seafoam eddy wash (deliberately translucent so overlapping curved trail stamps never stack into opaque chalk!)
  const base = ctx.createRadialGradient(64, 64, 10, 64, 64, 58);
  base.addColorStop(0.0, "rgba(216, 244, 248, 0.28)");
  base.addColorStop(0.48, "rgba(204, 238, 245, 0.16)");
  base.addColorStop(0.80, "rgba(192, 232, 242, 0.05)");
  base.addColorStop(1.0, "rgba(182, 226, 238, 0.0)");
  ctx.fillStyle = base;
  ctx.beginPath();
  ctx.arc(64, 64, 58, 0, Math.PI * 2);
  ctx.fill();

  // Twin lacy hull-eddy foam wisps & broken crescent ripples
  ctx.lineCap = "round";
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + (i % 3) * 0.28;
    const r = 16 + ((i * 19) % 28);
    const bx = 64 + Math.cos(a) * r;
    const by = 64 + Math.sin(a) * r;
    const br = 5 + (i % 4) * 2.4;
    ctx.strokeStyle = i % 2 === 0 ? "rgba(232, 250, 253, 0.34)" : "rgba(210, 242, 248, 0.24)";
    ctx.lineWidth = 1.6 + (i % 3) * 0.7;
    ctx.beginPath();
    ctx.arc(bx, by, br, a - 0.9, a + 0.95);
    ctx.stroke();
  }

  // Subtle fine seafoam bubble flecks along twin longitudinal vortex lines
  for (let i = 0; i < 12; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const fx = 64 + side * (12 + ((i * 7) % 18));
    const fy = 26 + ((i * 13) % 76);
    const fr = 3.5 + (i % 3) * 1.8;
    const g = ctx.createRadialGradient(fx, fy, 0.5, fx, fy, fr);
    g.addColorStop(0, "rgba(238, 252, 255, 0.32)");
    g.addColorStop(1, "rgba(216, 244, 248, 0.0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(fx, fy, fr, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeBowSprayTex(): CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.clearRect(0, 0, 128, 128);

  // Feathered seafoam cutwater collar hugging the bow prow (soft mist + delicate lacy crest)
  ctx.lineCap = "round";
  const layers: readonly [number, string, number][] = [
    [13, "rgba(212, 244, 248, 0.26)", 0],
    [6.5, "rgba(228, 250, 253, 0.48)", 3],
    [2.8, "rgba(244, 253, 255, 0.68)", 5],
  ];
  for (const [lw, style, inset] of layers) {
    ctx.strokeStyle = style;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(24 + inset, 108);
    ctx.quadraticCurveTo(64, 18 + inset, 104 - inset, 108);
    ctx.stroke();
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeIdleRippleTex(): CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.clearRect(0, 0, 128, 128);

  // Soft radial-feathered concentric mooring ripple (replaces hard-edged geometric RingGeometry hoops!)
  const ring = ctx.createRadialGradient(64, 64, 34, 64, 64, 62);
  ring.addColorStop(0.0, "rgba(210, 242, 248, 0.0)");
  ring.addColorStop(0.28, "rgba(214, 244, 248, 0.16)");
  ring.addColorStop(0.56, "rgba(228, 250, 253, 0.56)");
  ring.addColorStop(0.76, "rgba(214, 244, 248, 0.24)");
  ring.addColorStop(1.0, "rgba(200, 236, 245, 0.0)");
  ctx.fillStyle = ring;
  ctx.beginPath();
  ctx.arc(64, 64, 62, 0, Math.PI * 2);
  ctx.fill();

  // Faint secondary inner lap-ripple echo
  const inner = ctx.createRadialGradient(64, 64, 22, 64, 64, 38);
  inner.addColorStop(0.0, "rgba(210, 242, 248, 0.0)");
  inner.addColorStop(0.50, "rgba(220, 246, 250, 0.24)");
  inner.addColorStop(1.0, "rgba(204, 238, 246, 0.0)");
  ctx.fillStyle = inner;
  ctx.beginPath();
  ctx.arc(64, 64, 38, 0, Math.PI * 2);
  ctx.fill();

  // Gentle organic wave-break feathering around the circumference so it feels like live river lap, not a stamped circle
  ctx.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 6; i++) {
    const a = i * (Math.PI / 3) + 0.35;
    const gx = 64 + Math.cos(a) * 50;
    const gy = 64 + Math.sin(a) * 50;
    const cut = ctx.createRadialGradient(gx, gy, 2, gx, gy, 15);
    cut.addColorStop(0.0, "rgba(0, 0, 0, 0.42)");
    cut.addColorStop(1.0, "rgba(0, 0, 0, 0.0)");
    ctx.fillStyle = cut;
    ctx.beginPath();
    ctx.arc(gx, gy, 15, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = "source-over";

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeLinenSailTex(): CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");
  if (!ctx) return null;

  // Warm sun-aged unbleached Mediterranean linen canvas base
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0.0, "#f2e7d0");
  grad.addColorStop(0.55, "#eadbc0");
  grad.addColorStop(1.0, "#dfd0b3");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  // Subtle woven linen warp & weft grain
  for (let i = 0; i < 128; i += 4) {
    ctx.fillStyle = i % 8 === 0 ? "rgba(138, 112, 78, 0.08)" : "rgba(255, 250, 238, 0.10)";
    ctx.fillRect(0, i, 128, 1);
    ctx.fillRect(i, 0, 1, 128);
  }

  // 4 stitched vertical sailcloth panel seams
  for (const sx of [32, 64, 96]) {
    ctx.fillStyle = "rgba(110, 86, 56, 0.24)";
    ctx.fillRect(sx, 0, 1.5, 128);
    ctx.fillStyle = "rgba(255, 249, 236, 0.28)";
    ctx.fillRect(sx + 1.5, 0, 1, 128);
    // Tiny hand-sewn stitch ticks along seam
    ctx.fillStyle = "rgba(96, 74, 48, 0.28)";
    for (let sy = 4; sy < 124; sy += 8) {
      ctx.fillRect(sx - 1, sy, 3, 1.2);
    }
  }

  // Horizontal reef-point seam & reinforced hem rope border
  ctx.fillStyle = "rgba(116, 90, 58, 0.20)";
  ctx.fillRect(0, 92, 128, 1.5);
  ctx.strokeStyle = "rgba(118, 92, 58, 0.38)";
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 124, 124);

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeShipWaterShadowTex(): CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.clearRect(0, 0, 128, 128);
  const g = ctx.createRadialGradient(64, 64, 10, 64, 64, 58);
  g.addColorStop(0.0, "rgba(8, 30, 40, 0.96)");
  g.addColorStop(0.52, "rgba(10, 38, 50, 0.62)");
  g.addColorStop(0.82, "rgba(12, 44, 56, 0.20)");
  g.addColorStop(1.0, "rgba(12, 44, 56, 0.0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(64, 64, 58, 0, Math.PI * 2);
  ctx.fill();
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------- Custom Sculpted Ship Geometries

/**
 * Lofted curved cedar merchant hull (`+Z` = bow, `-Z` = stern, `y = 0` = waterline).
 * Keel sits submerged at `y = -0.38` for authentic hull draft, gunwales rise cleanly to `y = +0.56`
 * with sweeping Mesopotamian raised prow & stern shear!
 */
export function buildCurvedMerchantHullGeo(): BufferGeometry {
  // Longitudinal stations along Z: [z, halfBeamDeck, halfBeamKeel, keelY, gunwaleY]
  const stations: readonly [number, number, number, number, number][] = [
    [-2.75, 0.14, 0.04, 0.02, 0.92],  // raised sternpost
    [-2.25, 0.72, 0.28, -0.28, 0.68], // aft quarter
    [-1.35, 1.04, 0.56, -0.38, 0.54], // aft midbody
    [0.0,   1.12, 0.64, -0.40, 0.50], // widest beam
    [1.30,  0.98, 0.52, -0.38, 0.54], // forward midbody
    [2.15,  0.58, 0.22, -0.26, 0.68], // bow shoulder
    [2.85,  0.08, 0.03, 0.06, 1.04],  // sweeping raised prow
  ];

  // Cross-section profile points per station: left-gunwale -> left-chine -> keel -> right-chine -> right-gunwale
  const ringPts = (st: readonly [number, number, number, number, number]): [number, number, number][] => {
    const [z, hbD, hbK, ky, gy] = st;
    const chineY = ky * 0.45 + gy * 0.15;
    const chineX = hbD * 0.88;
    return [
      [-hbD, gy, z],
      [-chineX, chineY, z],
      [-hbK, ky, z],
      [hbK, ky, z],
      [chineX, chineY, z],
      [hbD, gy, z],
    ];
  };

  const pos: number[] = [];
  const uv: number[] = [];
  const pushQuad = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
    u0: number, v0: number, u1: number, v1: number,
  ) => {
    pos.push(
      a[0], a[1], a[2],
      b[0], b[1], b[2],
      c[0], c[1], c[2],
      a[0], a[1], a[2],
      c[0], c[1], c[2],
      d[0], d[1], d[2],
    );
    uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
  };

  const rings = stations.map(ringPts);
  for (let s = 0; s < rings.length - 1; s++) {
    const r0 = rings[s]!;
    const r1 = rings[s + 1]!;
    const v0 = s / (rings.length - 1);
    const v1 = (s + 1) / (rings.length - 1);
    for (let k = 0; k < r0.length - 1; k++) {
      const u0 = k / (r0.length - 1);
      const u1 = (k + 1) / (r0.length - 1);
      // Outward-facing side/bottom hull strip
      pushQuad(r0[k]!, r0[k + 1]!, r1[k + 1]!, r1[k]!, u0, v0, u1, v1);
    }
    // Recessed inner deck floor closing the top cleanly
    const d0L: [number, number, number] = [r0[0]![0] * 0.88, r0[0]![1] - 0.16, r0[0]![2]];
    const d0R: [number, number, number] = [r0[5]![0] * 0.88, r0[5]![1] - 0.16, r0[5]![2]];
    const d1L: [number, number, number] = [r1[0]![0] * 0.88, r1[0]![1] - 0.16, r1[0]![2]];
    const d1R: [number, number, number] = [r1[5]![0] * 0.88, r1[5]![1] - 0.16, r1[5]![2]];
    // Upward-facing deck (+Y)
    pushQuad(d0L, d1L, d1R, d0R, 0, v0, 1, v1);
    // Gunwale cap ledges (left & right)
    pushQuad(r0[0]!, r1[0]!, d1L, d0L, 0, v0, 0.15, v1);
    pushQuad(d0R, d1R, r1[5]!, r0[5]!, 0.85, v0, 1, v1);
  }

  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/** Billowing curved square canvas sail (`PlaneGeometry` puffed gently forward along `+Z`). */
export function buildBillowingSailGeo(): BufferGeometry {
  const geo = new PlaneGeometry(2.35, 2.05, 8, 8);
  const pos = geo.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const nx = x / 1.175;
    const ny = y / 1.025;
    // Belly puffs outward toward +Z in center, tapers cleanly to yardarms top & bottom
    const puff = Math.cos(nx * Math.PI * 0.46) * Math.cos(ny * Math.PI * 0.48) * 0.56;
    pos.setZ(i, puff);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** Twin-sided curved guild band hugging `buildBillowingSailGeo()`'s exact belly contour (zero floating box seam!). */
export function buildContouredSailStripeGeo(): BufferGeometry {
  const segX = 8;
  const segY = 2;
  const w = 2.34;
  const h = 0.34;
  const pos: number[] = [];
  const uv: number[] = [];
  const evalPuff = (x: number, y: number) => {
    const nx = x / 1.175;
    const ny = y / 1.025;
    return Math.cos(nx * Math.PI * 0.46) * Math.cos(ny * Math.PI * 0.48) * 0.56;
  };
  const emitFace = (zOff: number, flip: boolean) => {
    for (let ix = 0; ix < segX; ix++) {
      const u0 = ix / segX;
      const u1 = (ix + 1) / segX;
      const x0 = (u0 - 0.5) * w;
      const x1 = (u1 - 0.5) * w;
      for (let iy = 0; iy < segY; iy++) {
        const v0 = iy / segY;
        const v1 = (iy + 1) / segY;
        const y0 = (v0 - 0.5) * h;
        const y1 = (v1 - 0.5) * h;
        const z00 = evalPuff(x0, y0) + zOff;
        const z10 = evalPuff(x1, y0) + zOff;
        const z11 = evalPuff(x1, y1) + zOff;
        const z01 = evalPuff(x0, y1) + zOff;
        if (!flip) {
          pos.push(
            x0, y0, z00, x1, y0, z10, x1, y1, z11,
            x0, y0, z00, x1, y1, z11, x0, y1, z01,
          );
          uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
        } else {
          pos.push(
            x0, y0, z00, x1, y1, z11, x1, y0, z10,
            x0, y0, z00, x0, y1, z01, x1, y1, z11,
          );
          uv.push(u0, v0, u1, v1, u1, v0, u0, v0, u0, v1, u1, v1);
        }
      }
    }
  };
  emitFace(0.016, false);
  emitFace(-0.016, true);
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function buildTradeArcTubeGeo(
  from: Vector3,
  to: Vector3,
  arcHeight: number,
): BufferGeometry {
  const mid = new Vector3(
    (from.x + to.x) * 0.5,
    Math.max(from.y, to.y) + arcHeight,
    (from.z + to.z) * 0.5,
  );
  const curve = new QuadraticBezierCurve3(from, mid, to);
  const segs = 16;
  const pts = curve.getPoints(segs);
  const pos: number[] = [];
  const ribbonHalfW = 0.085;
  for (let i = 0; i < segs; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    // Vertical ribbon + cross ribbon for readable 3D light trace from any camera angle
    pos.push(
      a.x, a.y - ribbonHalfW, a.z,
      b.x, b.y - ribbonHalfW, b.z,
      b.x, b.y + ribbonHalfW, b.z,
      a.x, a.y - ribbonHalfW, a.z,
      b.x, b.y + ribbonHalfW, b.z,
      a.x, a.y + ribbonHalfW, a.z,
    );
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  geo.computeBoundingSphere();
  return geo;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function wrapAngleDiff(target: number, current: number): number {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function riverTangentAngle(z: number, direction: 1 | -1): number {
  const dz = 2.5 * direction;
  const dx = riverCenterX(z + dz) - riverCenterX(z - dz);
  return Math.atan2(dx, dz * 2);
}

// ---------------------------------------------------------------- Main System Factory

export function createHarborShipsSystem(waterY = DEFAULT_HARBOR_WATER_Y): HarborShipsSystem {
  const group = new Group();
  group.name = "HarborTradeShipsGTA";

  // Shared procedural textures & reusable geometries (ZERO brick texture!)
  const plankTex = makeWoodPlankCanvasTex();
  const wakes = createWakeFleet(MAX_SHIPS, waterY);
  group.add(wakes.mesh);
  const foamStampTex = makeFoamStampTex();
  const bowSprayTex = makeBowSprayTex();
  const idleRippleTex = makeIdleRippleTex();
  const linenSailTex = makeLinenSailTex();
  const waterShadowTex = makeShipWaterShadowTex();

  const hullGeo = buildCurvedMerchantHullGeo();
  const cabinGeo = new BoxGeometry(1.18, 0.72, 1.05);
  const cabinRoofGeo = new BoxGeometry(1.30, 0.14, 1.18);
  const mastGeo = new CylinderGeometry(0.06, 0.085, 3.65, 8);
  const yardGeo = new CylinderGeometry(0.045, 0.045, 2.55, 6);
  yardGeo.rotateZ(Math.PI * 0.5);
  const sailGeo = buildBillowingSailGeo();
  // A cut triangular sail with camber between the luff and the free edge.
  const foreAndAftGeo = new PlaneGeometry(1,1,8,9);
  const cloth = foreAndAftGeo.getAttribute("position");
  for(let i=0;i<cloth.count;i++){
    const u=cloth.getX(i)+.5, v=cloth.getY(i)+.5;
    const belly=.44*Math.sin(Math.PI*u)*(1-v);
    cloth.setXYZ(i,belly,.35+2.7*v,-.04-2.28*u*(1-v));
  }
  foreAndAftGeo.computeVertexNormals();
  const stripeGeo = buildContouredSailStripeGeo();
  const pennantGeo = new ConeGeometry(0.14, 0.78, 4);
  pennantGeo.rotateX(-Math.PI * 0.5);
  const lanternGeo = new SphereGeometry(0.11, 8, 6);
  const crateGeo = new BoxGeometry(0.46, 0.40, 0.46);
  const amphoraGeo = new CylinderGeometry(0.11, 0.17, 0.44, 7);
  const rudderGeo = new BoxGeometry(0.08, 0.58, 0.72);

  const bowSprayGeo = new PlaneGeometry(2.35, 2.0);
  bowSprayGeo.rotateX(-Math.PI * 0.5);

  const stampGeo = new PlaneGeometry(1.0, 1.0);
  stampGeo.rotateX(-Math.PI * 0.5);

  const idleRingGeo = new PlaneGeometry(2.0, 2.0);
  idleRingGeo.rotateX(-Math.PI * 0.5);

  const waterShadowGeo = new CircleGeometry(1.0, 24);
  waterShadowGeo.rotateX(-Math.PI * 0.5);
  waterShadowGeo.scale(1.52, 1.0, 3.25);

  const traceOrbGeo = new SphereGeometry(0.16, 8, 6);

  // Shared base PBR materials (rich cedar, oak, warm cream canvas, brass lantern — zero brick seams!)
  const hullMat = new MeshStandardMaterial({
    color: 0xffffff,
    map: plankTex,
    roughness: 0.76,
    metalness: 0.05,
  });
  const cabinMat = new MeshStandardMaterial({
    color: 0x7b4c2a,
    map: plankTex,
    roughness: 0.78,
    metalness: 0.04,
  });
  const mastMat = new MeshStandardMaterial({
    color: 0x6b4423,
    roughness: 0.82,
    metalness: 0.02,
  });
  const sailMat = new MeshStandardMaterial({
    color: 0xf7efe0,
    map: linenSailTex,
    roughness: 0.92,
    metalness: 0.0,
    side: DoubleSide,
  });
  const lanternMat = new MeshBasicMaterial({
    color: 0xffd275,
  });
  // Soft dark-teal grounded water contact-shadow ellipse right beneath each vessel at waterline (replaces frozen shadow-map blobs!)
  const waterShadowMat = new MeshBasicMaterial({
    color: 0x0a2530,
    map: waterShadowTex,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  // Layer 2: World-space churning stern foam trail InstancedMesh (lacy translucent seafoam harmonizing with AT-1 turquoise water!)
  const foamStampMat = new MeshBasicMaterial({
    color: 0xd8f4f6,
    map: foamStampTex,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const wakeStampMesh = new InstancedMesh(stampGeo, foamStampMat, TOTAL_WAKE_STAMPS);
  wakeStampMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  wakeStampMesh.frustumCulled = false;
  wakeStampMesh.renderOrder = 3;
  group.add(wakeStampMesh);

  // Layer 4: Concentric radial-feathered expanding idle ripples around moored ships at the Harbor pier
  const idleRingMat = new MeshBasicMaterial({
    color: 0xd8f4f6,
    map: idleRippleTex,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    side: DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const idleRingMesh = new InstancedMesh(idleRingGeo, idleRingMat, TOTAL_IDLE_RINGS);
  idleRingMesh.instanceMatrix.setUsage(DynamicDrawUsage);
  idleRingMesh.frustumCulled = false;
  idleRingMesh.renderOrder = 2;
  group.add(idleRingMesh);

  // Wake stamps ring buffer
  const stamps: WakeStamp[] = Array.from({ length: TOTAL_WAKE_STAMPS }, () => ({
    active: false,
    x: 0,
    z: 0,
    yaw: 0,
    age: 0,
    maxAge: 4.2,
    baseW: 1.8,
    baseL: 2.0,
    intensity: 0,
  }));

  // Default Harbor berth on East Quay until `setFrame(frame, berth)` supplies the exact anchor
  const defaultBankX = riverCenterX(-15) + riverHalfWidth(-15);
  let currentBerth: HarborBerthAnchor = {
    x: defaultBankX + 1.45,
    z: -15,
    bankX: defaultBankX,
    pierX: defaultBankX - 3.85,
    channelX: riverCenterX(-15) + riverHalfWidth(-15) * 0.34,
    side: 1,
    yaw: riverTangentAngle(-15, 1),
  };

  /** Exact water-facing outer edge of the Harbor timber wharf & pilings at world `z`. */
  function computePierOuterEdgeX(z: number): number {
    const s = currentBerth.side >= 0 ? 1 : -1;
    const bankAtZ = riverCenterX(z) + s * riverHalfWidth(z);
    // Timber wharf + pilings project ~5.6u from `berth.x` (warehouse) / ~4.25u past `bankX` into the river!
    const pierAtBerth =
      s > 0
        ? Math.min(currentBerth.pierX, currentBerth.bankX - 4.35, currentBerth.x - 5.75)
        : Math.max(currentBerth.pierX, currentBerth.bankX + 4.35, currentBerth.x + 5.75);
    const pierInsetFromBank = Math.max(4.35, Math.abs(currentBerth.bankX - pierAtBerth));
    const localZ = z - currentBerth.z;
    const fromBerth = pierAtBerth + Math.sin(currentBerth.yaw) * localZ;
    const fromBank = bankAtZ - s * pierInsetFromBank;
    return s > 0 ? Math.min(fromBerth, fromBank) : Math.max(fromBerth, fromBank);
  }

  /** Safe mooring centerline strictly outboard of the outer pier fenders (`>= 2.3u` clear of pier edge -> ZERO hull/wharf overlap!). */
  function computeSafeDockX(z: number, shipScale: number): number {
    const s = currentBerth.side >= 0 ? 1 : -1;
    const cx = riverCenterX(z);
    const hw = riverHalfWidth(z);
    const pierEdge = computePierOuterEdgeX(z);
    const hullHalfBeam = 1.15 * shipScale;
    const fenderGap = 1.12; // hull side kisses outer bollards with clean ~1.1u breathing room
    const desired = pierEdge - s * (hullHalfBeam + fenderGap);
    const oppLimit = cx - s * Math.max(1.5, hw - hullHalfBeam - 2.2);
    return s > 0 ? Math.max(oppLimit, desired) : Math.min(oppLimit, desired);
  }

  /** Safe open-river channel centerline outboard of docked ships & wharf for clean passing & approach alignment. */
  function computeOpenChannelX(z: number, shipScale: number, extraOutboard = 0): number {
    const s = currentBerth.side >= 0 ? 1 : -1;
    const cx = riverCenterX(z);
    const hw = riverHalfWidth(z);
    const hullHalfBeam = 1.15 * shipScale;
    const dockX = computeSafeDockX(z, shipScale);
    const desired = dockX - s * (3.4 + extraOutboard);
    const oppLimit = cx - s * Math.max(1.0, hw - hullHalfBeam - 2.0);
    return s > 0 ? Math.max(oppLimit, desired) : Math.min(oppLimit, desired);
  }

  /** Hard geometric river-corridor safety clamp: guarantees NO ship hull EVER enters the wharf/pilings box, bridge piers, or either riverbank! */
  function clampShipToSafeWater(ship: MerchantShipActor) {
    const hw = riverHalfWidth(ship.z);
    const cx = riverCenterX(ship.z);
    const hullHalfBeam = 1.15 * ship.scale;
    const bankPad = hullHalfBeam + 1.35;
    let minX = cx - hw + bankPad;
    let maxX = cx + hw - bankPad;
    // Strict Harbor wharf & piling exclusion corridor along the full wharf length (`|z - berth.z| < 10.6`)
    if (Math.abs(ship.z - currentBerth.z) < 10.6) {
      const s = currentBerth.side >= 0 ? 1 : -1;
      const pierSafe = computePierOuterEdgeX(ship.z) - s * (hullHalfBeam + 0.92);
      if (s > 0) maxX = Math.min(maxX, pierSafe);
      else minX = Math.max(minX, pierSafe);
    }
    // Bridge central-arch clearance corridor (`|z - bz| < 4.8`): keep hull strictly clear of submerged stone bridge piers!
    for (let bi = 0; bi < cachedBridgeZs.length; bi++) {
      const bz = cachedBridgeZs[bi]!;
      if (Math.abs(ship.z - bz) < 4.8) {
        const archHalfClear = Math.max(1.8, Math.min(hw - bankPad, 2.8));
        minX = Math.max(minX, cx - archHalfClear);
        maxX = Math.min(maxX, cx + archHalfClear);
      }
    }
    if (minX > maxX) {
      ship.x = (minX + maxX) * 0.5;
    } else {
      ship.x = Math.max(minX, Math.min(maxX, ship.x));
    }
  }

  /** Compute bridge-crossing state: arch-centering weight (0..1) and tabernacle mast-lowering target (0..1). */
  function evaluateBridgeProximity(z: number, direction: 1 | -1): { centerWeight: number; lowerTarget: number } {
    let centerWeight = 0;
    let lowerTarget = 0;
    for (let bi = 0; bi < cachedBridgeZs.length; bi++) {
      const bz = cachedBridgeZs[bi]!;
      // Signed distance along travel direction: >0 = bridge is ahead, <0 = bridge is behind
      const ahead = (bz - z) * direction;
      const absD = Math.abs(ahead);
      if (absD < 18.0) {
        const cw = 1 - smoothstep01((absD - 5.5) / 12.5);
        if (cw > centerWeight) centerWeight = cw;
      }
      // Lower mast smoothly starting 16u ahead, fully folded by 7u, stay folded until 10u clear behind!
      let lt = 0;
      if (ahead >= 0) {
        if (ahead < 16.0) lt = 1 - smoothstep01((ahead - 7.0) / 9.0);
      } else {
        const behind = -ahead;
        if (behind < 11.0) lt = 1 - smoothstep01((behind - 5.5) / 5.5);
      }
      if (lt > lowerTarget) lowerTarget = lt;
    }
    return { centerWeight, lowerTarget };
  }

  function recomputeOpenMouthDirection() {
    if (cachedBridgeZs.length === 0) {
      openMouthApproachDir = 1;
      return;
    }
    let northCount = 0;
    let southCount = 0;
    let nearestNorth = Infinity;
    let nearestSouth = Infinity;
    for (let i = 0; i < cachedBridgeZs.length; i++) {
      const bz = cachedBridgeZs[i]!;
      const d = bz - currentBerth.z;
      if (d < 0) {
        northCount++;
        nearestNorth = Math.min(nearestNorth, -d);
      } else {
        southCount++;
        nearestSouth = Math.min(nearestSouth, d);
      }
    }
    // Prefer approaching from whichever side of the Harbor has fewer bridges (or farther nearest bridge = open river mouth!)
    if (northCount !== southCount) {
      openMouthApproachDir = northCount < southCount ? 1 : -1;
    } else {
      openMouthApproachDir = nearestNorth >= nearestSouth ? 1 : -1;
    }
  }

  interface RecordedHarborTransfer {
    tripId:string;
    good: string;
    /** true when recorded cart flows TO Harbor (harbor -> ship export); false when FROM Harbor (ship -> harbor import). */
    isExportFromHarbor: boolean;
  }
  const NEUTRAL_DECK_CARGO_HEX = [0x9e8260, 0xb09674, 0x8c7355] as const;
  let recordedHarborTransfers: RecordedHarborTransfer[] = [];
  let cachedBridgeZs: number[] = [];
  /** Preferred approach direction from the open river mouth toward Harbor (+1 = from north heading south, -1 = from south heading north). */
  let openMouthApproachDir: 1 | -1 = 1;
  let targetActiveShips = 6;
  let act1BaseShipCount = 6;
  let machineSpeedMult = 1.0;
  let machineDockDurationMult = 1.0;
  let machineEraState: MachineEraVisualState = { active: false, progress: 0, regime: "none", gainRatio: 1, scoreMultiplier: 1 };
  let visibleFlag = true;
  let lodVisible = true;
  let disposed = false;
  // The river berths below are placeholders. A coastal fleet stays hidden until `setFrame` resolves its world.
  let placed = getActiveWorldPlan().kind !== "coastal";

  // Track which ship currently holds Berth Slot 0 (primary south berth) or Slot 1 (secondary north berth)
  // Both slots sit cleanly alongside the 12.6u timber wharf (`[-6.3 .. +6.3]`) with 7.8u center spacing (>= 1.8u bow-to-stern gap!)
  const berthOccupants: [number, number] = [-1, -1];
  const BERTH_SLOT_Z_OFFSETS: readonly [number, number] = [3.4, -4.4];

  // Build 7 merchant trade ship actors
  const ships: MerchantShipActor[] = [];
  const ownedMaterials: (MeshStandardMaterial | MeshBasicMaterial)[] = [
    hullMat,
    cabinMat,
    mastMat,
    sailMat,
    lanternMat,
    waterShadowMat,
    foamStampMat,
    idleRingMat,
  ];
  const ownedGeometries: BufferGeometry[] = [
    hullGeo,
    cabinGeo,
    cabinRoofGeo,
    mastGeo,
    yardGeo,
    sailGeo,
    foreAndAftGeo,
    stripeGeo,
    pennantGeo,
    lanternGeo,
    crateGeo,
    amphoraGeo,
    rudderGeo,
    bowSprayGeo,
    stampGeo,
    idleRingGeo,
    waterShadowGeo,
    traceOrbGeo,
  ];

  for (let i = 0; i < MAX_SHIPS; i++) {
    const root = new Group();
    root.name = `MerchantShip_${i}`;

    // Grounded soft dark-teal contact-shadow ellipse flat on the waterline (ZERO frozen directional shadows on water!)
    const waterShadowMesh = new Mesh(waterShadowGeo, waterShadowMat);
    waterShadowMesh.position.set(0, 0.032, 0.05);
    waterShadowMesh.castShadow = false;
    waterShadowMesh.receiveShadow = false;
    waterShadowMesh.renderOrder = 1;
    root.add(waterShadowMesh);

    const hullPivot = new Group();
    root.add(hullPivot);

    // 1. Curved cedar planked hull + stern rudder sweep (castShadow = false so shadowMap.autoUpdate=false never leaves frozen water shadows!)
    const hullMesh = new Mesh(hullGeo, hullMat);
    hullMesh.castShadow = false;
    hullMesh.receiveShadow = true;
    hullPivot.add(hullMesh);

    const rudderMesh = new Mesh(rudderGeo, mastMat);
    rudderMesh.position.set(0, 0.08, -2.55);
    rudderMesh.castShadow = false;
    hullPivot.add(rudderMesh);

    // 2. Aft steering cabin + warm glowing brass lantern
    const cabinMesh = new Mesh(cabinGeo, cabinMat);
    cabinMesh.position.set(0, 0.72, -1.48);
    cabinMesh.castShadow = false;
    hullPivot.add(cabinMesh);

    const cabinRoof = new Mesh(cabinRoofGeo, hullMat);
    cabinRoof.position.set(0, 1.12, -1.48);
    cabinRoof.castShadow = false;
    hullPivot.add(cabinRoof);

    const lantern = new Mesh(lanternGeo, lanternMat);
    lantern.position.set(0, 1.24, -2.02);
    lantern.castShadow = false;
    hullPivot.add(lantern);

    // 3. Hinged Tabernacle Mast Group (folds smoothly aft ~79° when passing under stone river bridges!)
    const mastPivot = new Group();
    mastPivot.position.set(0, 0.52, 0.25);
    hullPivot.add(mastPivot);

    const mastMesh = new Mesh(mastGeo, mastMat);
    mastMesh.position.set(0, 1.53, 0);
    mastMesh.castShadow = false;
    mastPivot.add(mastMesh);

    const yardTop = new Mesh(yardGeo, mastMat);
    yardTop.position.set(0, 2.70, 0.05);
    yardTop.castShadow = false;
    mastPivot.add(yardTop);

    const yardBot = new Mesh(yardGeo, mastMat);
    yardBot.position.set(0, 0.72, 0.05);
    yardBot.castShadow = false;
    mastPivot.add(yardBot);

    const foreAndAft = new Mesh(foreAndAftGeo,sailMat);
    foreAndAft.visible=false;
    mastPivot.add(foreAndAft);
    const sailMesh = new Mesh(sailGeo, sailMat);
    sailMesh.position.set(0, 1.71, 0.07);
    sailMesh.castShadow = false;
    mastPivot.add(sailMesh);

    const stripeMat = new MeshStandardMaterial({
      color: GUILD_STRIPE_PALETTE[i % GUILD_STRIPE_PALETTE.length]!,
      map: linenSailTex,
      roughness: 0.86,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    ownedMaterials.push(stripeMat);
    const stripeMesh = new Mesh(stripeGeo, stripeMat);
    stripeMesh.position.set(0, 0.0, 0.0);
    stripeMesh.castShadow = false;
    sailMesh.add(stripeMesh);

    const pennantMat = new MeshStandardMaterial({
      color: GUILD_STRIPE_PALETTE[i % GUILD_STRIPE_PALETTE.length]!,
      roughness: 0.65,
      metalness: 0.05,
    });
    ownedMaterials.push(pennantMat);
    const pennantMesh = new Mesh(pennantGeo, pennantMat);
    pennantMesh.position.set(0, 3.36, -0.39);
    pennantMesh.castShadow = false;
    mastPivot.add(pennantMesh);

    // 4. Visible stacked trade cargo crates & clay amphorae on deck (neutral timber/canvas until recorded Harbor events arrive!)
    const cargoMeshes: Mesh[] = [];
    const cargoMats: MeshStandardMaterial[] = [];
    const cargoLayout: readonly [number, number, number, "crate" | "amphora", number][] = [
      [-0.36, 0.56, 0.92, "crate", 1.0],
      [0.34, 0.56, 0.98, "crate", 0.94],
      [-0.02, 0.56, 1.44, "crate", 0.90],
      [0.02, 0.94, 0.96, "crate", 0.84],
      [-0.44, 0.56, -0.32, "amphora", 1.0],
      [0.42, 0.56, -0.30, "amphora", 1.0],
      [0.0, 0.56, -0.42, "crate", 0.92],
    ];
    for (let ci = 0; ci < cargoLayout.length; ci++) {
      const [cx, cy, cz, kind, cs] = cargoLayout[ci]!;
      const cMat = new MeshStandardMaterial({
        color: NEUTRAL_DECK_CARGO_HEX[ci % NEUTRAL_DECK_CARGO_HEX.length]!,
        roughness: 0.78,
        metalness: 0.04,
      });
      ownedMaterials.push(cMat);
      const cm = new Mesh(kind === "crate" ? crateGeo : amphoraGeo, cMat);
      cm.position.set(cx, cy, cz);
      cm.scale.setScalar(cs);
      cm.rotation.y = (ci * 0.7) % 1.2;
      cm.castShadow = false;
      hullPivot.add(cm);
      cargoMeshes.push(cm);
      cargoMats.push(cMat);
    }

    // 6. Layer 3: Delicate feathered bow cutwater spray collar
    const bowSprayMat = new MeshBasicMaterial({
      color: 0xe2f7f9,
      map: bowSprayTex,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });
    ownedMaterials.push(bowSprayMat);
    const bowSprayMesh = new Mesh(bowSprayGeo, bowSprayMat);
    bowSprayMesh.position.set(0, 0.065, 2.32);
    bowSprayMesh.renderOrder = 4;
    root.add(bowSprayMesh);

    // 7. Layer 5: Luminous trade-transfer trace arc + traveling cargo orbs (visible ONLY when docked_trading!)
    const traceGroup = new Group();
    traceGroup.visible = false;
    const traceMat = new MeshBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.72,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
    });
    const orbMat = new MeshBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.95,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    ownedMaterials.push(traceMat, orbMat);
    const initialArcGeo = buildTradeArcTubeGeo(new Vector3(0, 0.8, 0), new Vector3(4, 1.5, 0), 2.8);
    const arcLine = new Mesh(initialArcGeo, traceMat);
    arcLine.renderOrder = 6;
    traceGroup.add(arcLine);
    const orbs: Mesh[] = [];
    for (let oi = 0; oi < 3; oi++) {
      const orb = new Mesh(traceOrbGeo, orbMat);
      orb.renderOrder = 7;
      traceGroup.add(orb);
      orbs.push(orb);
    }
    group.add(traceGroup);
    root.visible = placed && i < targetActiveShips;
    group.add(root);

    // Stagger initial positions & states so the river is immediately alive on frame 1 (including 1 ship already docked & trading!)
    const direction: 1 | -1 = i === 1 || i % 2 === 0 ? 1 : -1;
    // Keep cruising ships comfortably on the channel side away from the Harbor pier!
    const laneFrac = direction > 0 ? -0.32 : 0.24;
    const cruiseSpeed = 5.2 + (i % 3) * 0.8;
    const shipScale = 0.92 + (i % 3) * 0.08;
    let initState: ShipState = "approaching";
    let initBerthSlot = -1;
    let initZ = -135 + i * 44;
    let initX = riverCenterX(initZ) + riverHalfWidth(initZ) * laneFrac;
    let initSpeed = cruiseSpeed;
    let initYaw = riverTangentAngle(initZ, direction);

    if (i === 0) {
      // Ship 0 starts cleanly moored in open water right alongside the outer pier fenders (ZERO wharf overlap!)
      initState = "docked_trading";
      initBerthSlot = 0;
      berthOccupants[0] = 0;
      initZ = currentBerth.z + BERTH_SLOT_Z_OFFSETS[0];
      initX = computeSafeDockX(initZ, shipScale);
      initSpeed = 0;
      initYaw = currentBerth.yaw;
    } else if (i === 1) {
      // Ship 1 approaches right into Harbor view along the open channel
      initZ = currentBerth.z - 52;
      initX = computeOpenChannelX(initZ, shipScale, 0.8);
      initYaw = riverTangentAngle(initZ, 1);
    } else if (i === 2) {
      // Ship 2 departs cleanly south of Harbor in open channel
      initState = "departing";
      initZ = currentBerth.z + 36;
      initX = computeOpenChannelX(initZ, shipScale, 0.8);
      initYaw = riverTangentAngle(initZ, 1);
    }

    ships.push({
      id: i,
      root,
      hullPivot,
      mastPivot,
      sailMesh,
      pennantMesh,
      foreAndAft,
      merchantRig:[sailMesh,yardTop,yardBot,cabinMesh,cabinRoof,lantern,...cargoMeshes],
      bowSprayMesh,
      bowSprayMat,
      cargoMeshes,
      cargoMats,
      stripeMat,
      pennantMat,
      trace: { group: traceGroup, arcLine, orbs, mat: traceMat, orbMat },
      state: initState,
      berthSlot: initBerthSlot,
      direction,
      laneFrac,
      x: initX,
      z: initZ,
      yaw: initYaw,
      speed: initSpeed,
      cruiseSpeed,
      turnRate: 0,
      stateTimer: i === 0 ? 1.5 : 0,
      stateDuration: i === 0 ? 8.5 : 8.0,
      cargoSwapped: false,
      scale: shipScale,
      phase: i * 1.37,
      bridgeLowerT: 0,
      curveStartX: initX,
      curveStartZ: initZ,
      curveCtrlX: initX,
      curveCtrlZ: initZ,
      curveEndX: initX,
      curveEndZ: initZ,
      wakeAccum: 0,
      wakeCursor: 0,
      tripId:null,
      cargoGood: "",
      shipClass: i % 3 === 0 ? "grain_ship" : i % 3 === 1 ? "wine_galley" : "fishing_boat",
      traceReverseDir: false,
      active: i < targetActiveShips,
    });
  }

  const _tmpCol = new Color();
  const _mat4 = new Matrix4();
  const _pos = new Vector3();
  const _quat = new Quaternion();
  const _scale = new Vector3();
  const _up = new Vector3(0, 1, 0);
  const _arcFrom = new Vector3();
  const _arcTo = new Vector3();
  const _arcMid = new Vector3();
  const _orbPos = new Vector3();

  function applyShipNeutralDeckCargo(ship: MerchantShipActor) {
    ship.tripId=null;
    ship.cargoGood = "";
    ship.traceReverseDir = false;
    for (let ci = 0; ci < ship.cargoMats.length; ci++) {
      const m = ship.cargoMats[ci]!;
      m.color.setHex(NEUTRAL_DECK_CARGO_HEX[ci % NEUTRAL_DECK_CARGO_HEX.length]!);
    }
    ship.trace.group.visible = false;
  }

  function applyShipRecordedTransfer(ship: MerchantShipActor, transfer: RecordedHarborTransfer) {
    ship.tripId=transfer.tripId;
    ship.cargoGood = transfer.good;
    ship.traceReverseDir = transfer.isExportFromHarbor;
    // Warm authentic Sumerian pigments for physical 3D deck crates/amphorae (eliminates neon magenta wine crates!),
    // while keeping vivid data-viz `COMMODITY_HEX` strictly for luminous Harbor trade-transfer trace arcs.
    const deckHex = sumerianCargoHexFor(transfer.good, 0xd4a36a);
    const traceHex = COMMODITY_HEX[transfer.good] ?? deckHex;
    for (let ci = 0; ci < ship.cargoMats.length; ci++) {
      const m = ship.cargoMats[ci]!;
      _tmpCol.setHex(deckHex);
      // Slight natural variation between crates & amphorae so cargo stack reads richly sculpted
      if (ci % 3 === 1) _tmpCol.offsetHSL(0.02, -0.05, 0.08);
      else if (ci % 3 === 2) _tmpCol.offsetHSL(-0.02, 0.04, -0.07);
      m.color.copy(_tmpCol);
    }
    ship.trace.orbMat.color.setHex(traceHex);
    ship.trace.mat.color.setHex(traceHex);
  }

  function syncShipCargoFromRecordedHarbor(ship: MerchantShipActor, salt: number) {
    if ((marinePlan && ship.id!==0 && ship.id!==3) || machineEraState.active || recordedHarborTransfers.length === 0) {
      applyShipNeutralDeckCargo(ship);
      return;
    }
    const index=marinePlan && ship.id===3 ? 1 : ship.id;
    const transfer = recordedHarborTransfers[(index + salt) % recordedHarborTransfers.length]!;
    applyShipRecordedTransfer(ship, transfer);
  }

  function tradeEndpoint(s: MerchantShipActor, offset: number) {
    if (marinePlan && s.berthSlot>=0) {
      const m=marinePlan.moles[s.berthSlot]!;
      _arcTo.set(m.x,1.35,m.z+m.length*coastGrowth(marinePlan));
    } else _arcTo.set(currentBerth.bankX,1.35,currentBerth.z+offset*.45);
  }

  function syncDockedTradeArc(ship: MerchantShipActor) {
    const slotZOff = ship.berthSlot >= 0 ? BERTH_SLOT_Z_OFFSETS[ship.berthSlot]! : 0;
    _arcFrom.set(ship.x, waterY + 0.92, ship.z);
    tradeEndpoint(ship,slotZOff);
    const oldGeo = ship.trace.arcLine.geometry;
    ship.trace.arcLine.geometry = buildTradeArcTubeGeo(_arcFrom, _arcTo, 2.75);
    oldGeo.dispose();
  }

  function updateVisibility() {
    group.visible = visibleFlag && lodVisible;
  }

  function setFrame(frame: ResearchDayFrame, berth?: HarborBerthAnchor, bridgeZs?: readonly number[]) {
    if (disposed) return;

    const plan=getActiveWorldPlan();
    const next=plan.kind==="coastal" ? plan : undefined;
    if(next!==marinePlan){
      seaClock=0;
      for(const stamp of stamps)stamp.active=false;
      for(const s of ships){
        const sailboat=!!next && (s.id===2 || s.id>=5);
        for(const part of s.merchantRig)part.visible=!sailboat;
        s.foreAndAft.visible=sailboat;
        s.root.name=(sailboat?"BaySailboat":next && (s.id===1 || s.id===4)?"CanalBarge":"MerchantShip")+"_"+s.id;
        wakes.clear(s.id);
        s.scale=.92+(s.id%3)*.08;
        s.trace.arcLine.userData.tip=undefined;
      }
      marinePlan=next;
    }
    placed = true;
    if (bridgeZs) {
      cachedBridgeZs = [...bridgeZs];
      recomputeOpenMouthDirection();
    }

    // 1. Update Harbor berth anchor cleanly WITHOUT resetting moving ships!
    if (berth) {
      const berthChanged =
        Math.hypot(berth.x - currentBerth.x, berth.z - currentBerth.z) > 0.1 ||
        Math.abs(berth.pierX - currentBerth.pierX) > 0.1;
      currentBerth = { ...berth };
      if (bridgeZs || berthChanged) recomputeOpenMouthDirection();
      if (berthChanged && !marinePlan) {
        // Align any currently moored ship strictly outboard of the outer pier edge & refresh its trade trace arc
        for (const s of ships) {
          if (s.state === "docked_trading" && s.berthSlot >= 0) {
            const slotZOff = BERTH_SLOT_Z_OFFSETS[s.berthSlot]!;
            const targetZ = currentBerth.z + slotZOff;
            s.x = computeSafeDockX(targetZ, s.scale);
            s.z = targetZ;
            s.yaw = s.direction > 0 ? currentBerth.yaw : currentBerth.yaw + Math.PI;
            clampShipToSafeWater(s);
            syncDockedTradeArc(s);
          } else {
            clampShipToSafeWater(s);
          }
        }
      }
    }

    // 2. Sol P0-3a: Filter Harbor cargo & trace arcs STRICTLY from actual recorded Harbor events (NEVER borrow inter-agent trades!)
    const harborEvents: RecordedHarborTransfer[] = [];
    for (let i = 0; i < frame.carts.length; i++) {
      const c = frame.carts[i]!;
      const toHarbor = c.toKind === "harbor" || c.toSeat === "harbor";
      const fromHarbor = c.fromSeat === "harbor";
      if (!toHarbor && !fromHarbor) continue;
      const g = c.good.toLowerCase();
      if (!COMMODITY_HEX[g]) continue;
      harborEvents.push({
        tripId:c.id,
        good: g,
        isExportFromHarbor: toHarbor && !fromHarbor,
      });
    }
    recordedHarborTransfers = harborEvents.slice(0, 24);

    // 3. Scale active ship fleet count cleanly (`5..7`) from open traders, harbor traffic & metropolis size
    const openTraders = frame.castle.openTraders ?? 0;
    recordedCalls = Math.min(2,Math.max(openTraders,harborEvents.length));
    const harborTrips = harborEvents.length;
    const target =
      frame.totalBuildings >= 5000 || harborTrips >= 8 || openTraders >= 5
        ? 7
        : frame.totalBuildings >= 800 || harborTrips >= 3 || openTraders >= 3
          ? 6
          : 5;
    act1BaseShipCount = Math.max(5, Math.min(MAX_SHIPS, target));
    applyFleetActiveCount();

    // Sync ship classes (4 Mediterranean classes; Imperial Flagship unlocks at 1M+ score!), cargo colors & trace visibility
    const unlockFlagship = (frame.score ?? 0) >= 1_000_000;
    for (let i = 0; i < ships.length; i++) {
      const s = ships[i]!;
      if (!s.active) continue;
      const nextClass: ShipClassId =
        unlockFlagship && s.id === 0
          ? "imperial_flagship"
          : s.id % 3 === 0
            ? "grain_ship"
            : s.id % 3 === 1
              ? "wine_galley"
              : "fishing_boat";
      if (s.shipClass !== nextClass) {
        s.shipClass = nextClass;
        const spec = SHIP_CLASSES[nextClass];
        s.stripeMat.color.setHex(spec.stripeHex);
        s.pennantMat.color.setHex(spec.pennantHex);
        if (!marinePlan) s.scale = (0.92 + (s.id % 3) * 0.06) * spec.scaleMult;
      }
      syncShipCargoFromRecordedHarbor(s, 0);
      if (recordedHarborTransfers.length === 0) {
        s.trace.group.visible = false;
      }
    }
  }

  function applyFleetActiveCount() {
    let desired = act1BaseShipCount;
    if (machineEraState.active) {
      const isStalled =
        machineEraState.regime === "stalled" ||
        machineEraState.regime === "reversal" ||
        machineEraState.regime === "incomplete" ||
        machineEraState.regime === "undefined";
      if (isStalled) {
        desired = 3;
      } else {
        const mult = Math.max(1, machineEraState.scoreMultiplier ?? 1 + machineEraState.progress * 36);
        const surge = Math.max(0, Math.min(1, Math.log2(mult) / Math.log2(32)));
        desired = Math.min(MAX_SHIPS, Math.max(act1BaseShipCount, Math.round(5 + 2 * surge)));
      }
    }
    targetActiveShips = Math.max(3, Math.min(MAX_SHIPS, desired));
    for (let i = 0; i < ships.length; i++) {
      const s = ships[i]!;
      s.active = i < targetActiveShips;
      s.root.visible = placed && s.active;
      // `animate` skips a hidden fleet, so a hull takes its coastal position here and never shows at a stale one.
      if (placed && s.active && marinePlan) {
        sailCoast(s, marinePlan);
        s.root.position.set(s.x, waterY, s.z);
        s.root.rotation.set(0, s.yaw, 0);
        s.root.scale.setScalar(s.scale);
        s.root.visible = isAfloat(s, marinePlan);
      }
      if (!s.active) {
        wakes.clear(s.id);
        s.trace.group.visible = false;
        if (s.berthSlot >= 0 && berthOccupants[s.berthSlot] === s.id) {
          berthOccupants[s.berthSlot] = -1;
          s.berthSlot = -1;
        }
      }
    }
  }

  function setMachineEraVisual(visual: MachineEraVisualState) {
    const wasActive = machineEraState.active;
    machineEraState = { ...visual };
    if (!visual.active) {
      machineSpeedMult = 1.0;
      machineDockDurationMult = 1.0;
    } else {
      const isStalled =
        visual.regime === "stalled" ||
        visual.regime === "reversal" ||
        visual.regime === "incomplete" ||
        visual.regime === "undefined";
      if (isStalled) {
        machineSpeedMult = 0.45;
        machineDockDurationMult = 1.45;
      } else {
        const mult = Math.max(1, visual.scoreMultiplier ?? 1 + visual.progress * 36);
        const surge = Math.max(0, Math.min(1, Math.log2(mult) / Math.log2(32)));
        machineSpeedMult = 1.15 + 0.85 * surge; // 1.15x -> 2.00x autonomous cargo cadence at D400!
        machineDockDurationMult = 0.92 - 0.46 * surge; // faster autonomous loading turnaround!
      }
    }
    applyFleetActiveCount();
    // Sol R2: Act II (D101–400) has no recorded Harbor transfer events -> suppress event-colored Harbor trade-trace arcs & restore neutral cargo!
    if (wasActive !== machineEraState.active) {
      for (let i = 0; i < ships.length; i++) {
        const s = ships[i]!;
        if (!s.active) continue;
        syncShipCargoFromRecordedHarbor(s, 0);
        if (machineEraState.active) s.trace.group.visible = false;
      }
    }
  }

  function setVisible(visible: boolean) {
    visibleFlag = visible;
    updateVisibility();
  }

  function setLodAltitude(altitude: number, renderDistMult = 1.0) {
    // Keep merchant ships visible across Street, District, and Wide vistas; hide only at extreme orbital zoom
    lodVisible = altitude < 460 * Math.max(0.65, renderDistMult);
    updateVisibility();
  }

  function emitSternWakeStamp(ship: MerchantShipActor, speedNorm: number) {
    const idx = ship.id * STAMPS_PER_SHIP + ship.wakeCursor;
    ship.wakeCursor = (ship.wakeCursor + 1) % STAMPS_PER_SHIP;
    const st = stamps[idx]!;
    const sinY = Math.sin(ship.yaw);
    const cosY = Math.cos(ship.yaw);
    // Drop slightly behind the sternpost
    st.active = true;
    st.x = ship.x - sinY * (2.55 * ship.scale);
    st.z = ship.z - cosY * (2.55 * ship.scale);
    st.yaw = ship.yaw;
    st.age = 0;
    st.maxAge = 2.4 + speedNorm * 1.0;
    st.baseW = (1.32 + speedNorm * 0.68) * ship.scale;
    st.baseL = (1.72 + speedNorm * 0.85) * ship.scale;
    st.intensity = Math.min(1.0, speedNorm * 1.05);
  }

  // A turn across the near lane takes several seconds. Keep both berths
  // usable, but let oncoming through traffic clear before crossing its path.
  function canCrossLane(ship: MerchantShipActor, direction: 1 | -1) {
    for (const other of ships) {
      if (!other.active || other === ship || other.state === "docked_trading") continue;
      if (other.state === "docking" || other.state === "casting_off") return false;
      const gap = (other.z - ship.z) * direction;
      if (other.direction !== direction && gap > -8 && gap < 42 + other.cruiseSpeed*5.2) return false;
      if (other.direction === direction && Math.abs(gap)<12) return false;
    }
    return true;
  }

  function claimFreeBerthSlot(shipId: number): number {
    const ship = ships[shipId]!;
    if (!canCrossLane(ship, ship.direction)) return -1;
    if (berthOccupants[0] < 0) {
      berthOccupants[0] = shipId;
      return 0;
    }
    if (berthOccupants[1] < 0) {
      berthOccupants[1] = shipId;
      return 1;
    }
    return -1;
  }

  function beginDockingCurve(ship: MerchantShipActor, slot: number) {
    ship.state = "docking";
    ship.berthSlot = slot;
    ship.stateTimer = 0;
    ship.stateDuration = 6.2;
    const slotZOff = BERTH_SLOT_Z_OFFSETS[slot]!;
    const endZ = currentBerth.z + slotZOff;
    const endX = computeSafeDockX(endZ, ship.scale);
    // Waypoint sits strictly OUTBOARD in open water right opposite the berth (`curveCtrl`) so the ship
    // stays in the open channel until abreast of the slot, then slides smoothly & parallel into `endX`!
    ship.curveStartX = ship.x;
    ship.curveStartZ = ship.z;
    ship.curveCtrlX = computeOpenChannelX(endZ - ship.direction * 3.5, ship.scale, 0.2);
    ship.curveCtrlZ = endZ - ship.direction * 3.5;
    ship.curveEndX = endX;
    ship.curveEndZ = endZ;
  }

  function beginCastOffCurve(ship: MerchantShipActor) {
    ship.state = "casting_off";
    ship.stateTimer = 0;
    ship.stateDuration = 5.2;
    // Prefer returning back out toward the unobstructed open river mouth for most Harbor ships (`id < 5`),
    // while occasional through-river ships continue past the bridges (lowering their tabernacle masts cleanly!).
    const exitDir: 1 | -1 = ship.id < 5 ? (-openMouthApproachDir as 1 | -1) : ship.direction;
    ship.direction = exitDir;
    ship.laneFrac = exitDir > 0 ? -0.32 : 0.24;
    const outZ = ship.z + exitDir * 28.0;
    const outX = computeOpenChannelX(outZ, ship.scale, 1.0);
    // Push off LATERALLY into open channel FIRST (`curveCtrl`) before turning & accelerating away!
    ship.curveStartX = ship.x;
    ship.curveStartZ = ship.z;
    ship.curveCtrlX = computeOpenChannelX(ship.z + exitDir * 3.5, ship.scale, 0.6);
    ship.curveCtrlZ = ship.z + exitDir * 3.5;
    ship.curveEndX = outX;
    ship.curveEndZ = outZ;
  }

  // Two through lanes share the water outside a third, reserved maneuver
  // lane. Blend continuously into the narrower two-way arch at crossings.
  function channelX(s: MerchantShipActor, z: number, bridgeWeight: number) {
    const center = riverCenterX(z);
    const halfWidth = riverHalfWidth(z);
    const side = currentBerth.side;
    const nearQuay = 1 - smoothstep01((Math.abs(z-currentBerth.z)-19)/21);
    const channel = center + halfWidth*s.laneFrac;
    const inner = computeSafeDockX(z,s.scale) - side*7.9;
    const nearX = inner - (s.direction===side ? side*3.65 : 0);
    return lerp(lerp(channel,nearX,nearQuay),center-s.direction*1.98,bridgeWeight);
  }

  // Two slack breast lines at each occupied berth. Endpoints follow the
  // bobbing hull and release immediately when the ship casts off.
  const ropePoints=new BufferAttribute(new Float32Array(2*2*10*2*3),3).setUsage(DynamicDrawUsage);
  const ropes=new LineSegments(new BufferGeometry().setAttribute("position",ropePoints),
    new LineBasicMaterial({color:0xb08b52}));
  ropes.frustumCulled=false;
  ropes.geometry.setDrawRange(0,0);
  group.add(ropes);

  // Parametric closed paths have continuous headings at the turnarounds. The
  // deep-draft traders touch only the outboard side of their assigned mole.
  let seaClock = 0, recordedCalls = 0;
  let marinePlan: WorldPlan | undefined;
  /** The hull center lies in water, at least 1.5 units from the bank. */
  function isAfloat(s: MerchantShipActor, p: WorldPlan): boolean {
    return p.isWater(s.x, s.z, -1.5);
  }
  function sailCoast(s: MerchantShipActor, p: WorldPlan) {
    const {R, canalX: c, seafrontZ: f} = p;
    const prev=s.state;
    const tau=2*Math.PI;
    let dx=0, dz=0;
    s.berthSlot=-1;
    s.state="approaching";
    if(s.id===0 || s.id===3) {
      const index=s.id===0?1:0, mole=p.moles[index];
      const growth=coastGrowth(p);
      const ready=growth>=.12;
      const duration=tau*R*.32/2.5;
      // Reserve the east berth for recorded calls. The west trader continues its circuit.
      const called=!machineEraState.active && recordedCalls>0 && index===1;
      const phase=called && ready ? 0 : (seaClock/duration+(index===0?.48:0))%1;
      const hold=ready ? (recordedCalls>1 ? .16 : .09) : 0;
      const u=Math.max(0,(phase-hold)/(1-hold));
      const a=tau*(u-Math.sin(tau*u)*.94/tau);
      const rate=tau*(1-.94*Math.cos(tau*u))/(duration*(1-hold));
      const dir=index===0?-1:1;
      s.scale=1.48;
      const tip=mole.z+mole.length*growth;
      s.x=mole.x+dir*.39*R*Math.sin(a);
      s.z=tip+6+.27*R*(1-Math.cos(a));
      dx=dir*.39*R*Math.cos(a)*rate;
      dz=.27*R*Math.sin(a)*rate;
      if(ready && phase<=hold){
        s.state="docked_trading";
        s.berthSlot=index;
        s.yaw=dir*Math.PI/2;
        dx=dz=0;
        if(prev!==s.state || s.trace.arcLine.userData.tip!==tip){
          s.trace.arcLine.userData.tip=tip;
          syncDockedTradeArc(s);
        }
      } else s.state=u<.5?"departing":"approaching";
    } else if(s.id===1 || s.id===4) {
      // Parallel tow lanes and two semicircular turns, inside the head and mouth.
      const turn=2.65, start=p.canalRange[0]+turn, end=f-turn;
      const length=end-start, arc=Math.PI*turn, loop=2*(length+arc);
      const d=(seaClock*3.35+loop*(s.id===1?.22:.72))%loop;
      s.scale=.78;
      if(d<length) {
        s.x=c-turn; s.z=start+d; dz=3.35;
      } else if(d<length+arc) {
        const a=(d-length)/turn;
        s.x=c-turn*Math.cos(a); s.z=end+turn*Math.sin(a);
        dx=3.35*Math.sin(a); dz=3.35*Math.cos(a);
      } else if(d<2*length+arc){
        s.x=c+turn; s.z=end-(d-length-arc); dz=-3.35;
      } else {
        const a=(d-2*length-arc)/turn;
        s.x=c+turn*Math.cos(a); s.z=start-turn*Math.sin(a);
        dx=-3.35*Math.sin(a); dz=-3.35*Math.cos(a);
      }
    } else {
      const east=s.id===5;
      const side=s.id===6?-1:1;
      const rate=6/(.32*R), a=rate*seaClock+s.phase;
      const reach=.31*R*Math.sin(a), tack=R*(.071*Math.cos(a)+.016*Math.sin(3*a));
      const along=.31*R*Math.cos(a)*rate, across=R*(-.071*Math.sin(a)+.048*Math.cos(3*a))*rate;
      s.scale=.59;
      s.x=east?p.eastCoastX+.20*R+tack:c+side*(.57*R+reach);
      s.z=east?f-.26*R+reach:f+Math.max(.22*R,p.piers[0]!.length+.1*R)+tack;
      dx=east?across:side*along;
      dz=east?along:across;
    }
    s.speed=Math.hypot(dx,dz);
    if(s.speed>0)s.yaw=Math.atan2(dx,dz);
    s.direction=dz>=0?1:-1;
  }

  function animate(elapsedSec: number, dtRaw: number, paused = false, waveTime=elapsedSec) {
    if (disposed || !placed || !group.visible) return;
    const dt = paused ? 0 : Math.min(0.08, Math.max(0, dtRaw)) * machineSpeedMult;

    let idleRingIdx = 0, links=0;
    wakes.begin(dt,waveTime);
    if(marinePlan)seaClock+=dt;

    for (let si = 0; si < ships.length; si++) {
      const s = ships[si]!;
      if (!s.active) continue;

      const prevYaw = s.yaw;

      // ---- 1. Advance GTA-style Docking & Navigation State Machine ----
      if (marinePlan) {
        sailCoast(s,marinePlan);
        s.root.visible = isAfloat(s,marinePlan);
        if (!s.root.visible) {
          wakes.clear(s.id);
          s.trace.group.visible = false;
          continue;
        }
      } else if (dt > 0) {
        if (s.state === "approaching" || s.state === "departing") {
          // Cruise smoothly along the curved river channel
          // Keep the length of the leading hull clear, even when both
          // vessels turn towards the same berth or enter a narrow arch.
          let headway = Infinity;
          for (const other of ships) {
            if (other === s || !other.active || other.state === "docked_trading") continue;
            const ahead = s.direction*(other.z-s.z);
            if (ahead < 0 || ahead > 18 || other.direction !== s.direction) continue;
            if (ahead === 0 && s.id < other.id) continue;
            const clearance = 3.32*(s.scale+other.scale)+0.75;
            headway = Math.min(headway,Math.max(0,ahead-clearance));
          }
          const pace = Math.min(s.cruiseSpeed,headway*0.94);
          s.speed = Math.min(headway/dt,lerp(s.speed,pace,Math.min(1,dt*1.8)));
          s.z += s.direction * s.speed * dt;

          const bridgeProx = evaluateBridgeProximity(s.z, s.direction);
          const targetX = channelX(s,s.z,bridgeProx.centerWeight);
          const steerX = (targetX - s.x) * Math.min(1, dt * (3.0 + bridgeProx.centerWeight * 2.4));
          s.x += steerX;

          const aheadZ = s.z + s.direction * 4.5;
          const aheadBridge = evaluateBridgeProximity(aheadZ, s.direction);
          const aheadX = channelX(s,aheadZ,aheadBridge.centerWeight);
          const desiredYaw = Math.atan2(aheadX - s.x, s.direction * 4.5);
          s.yaw += wrapAngleDiff(desiredYaw, s.yaw) * Math.min(1, dt * 3.4);

          // Check if approaching ship entered the Harbor capture zone (`|z - slotZ| >= 11` cleanly upstream/downstream!) and a berth is free
          if (s.state === "approaching") {
            const distAheadOfBerth = (currentBerth.z - s.z) * s.direction;
            if (distAheadOfBerth >= 15 && distAheadOfBerth <= 34) {
              const slot = claimFreeBerthSlot(s.id);
              if (slot >= 0) {
                beginDockingCurve(s, slot);
              }
            }
          }

          // Wrap cleanly at valley horizon bounds: Harbor-bound ships (`id < 5`) re-enter from the unobstructed open river mouth!
          if (s.z > RIVER_WRAP_Z || s.z < -RIVER_WRAP_Z) {
            const isOpenMouthShip = s.id < 5;
            if (isOpenMouthShip) {
              s.direction = openMouthApproachDir;
              s.laneFrac = s.direction > 0 ? -0.32 : 0.24;
              s.z = openMouthApproachDir > 0 ? -RIVER_WRAP_Z : RIVER_WRAP_Z;
            } else {
              s.z = s.z > RIVER_WRAP_Z ? -RIVER_WRAP_Z : RIVER_WRAP_Z;
            }
            s.x = riverCenterX(s.z) + riverHalfWidth(s.z) * s.laneFrac;
            s.yaw = riverTangentAngle(s.z, s.direction);
            s.state = "approaching";
            syncShipCargoFromRecordedHarbor(s, Math.floor(elapsedSec));
          }
        } else if (s.state === "docking") {
          s.stateTimer += dt;
          const uRaw = Math.min(1, s.stateTimer / s.stateDuration);
          // 2-phase docking: (1) glide along open channel to waypoint parallel to berth, (2) decelerate & slide laterally into pier fenders!
          let nx: number;
          let nz: number;
          if (uRaw < 0.55) {
            const p = smoothstep01(uRaw / 0.55);
            nx = lerp(s.curveStartX, s.curveCtrlX, p);
            nz = lerp(s.curveStartZ, s.curveCtrlZ, p);
          } else {
            const p = 1 - Math.pow(1 - (uRaw - 0.55) / 0.45, 2.1);
            nx = lerp(s.curveCtrlX, s.curveEndX, p);
            nz = lerp(s.curveCtrlZ, s.curveEndZ, p);
          }
          const dx = nx - s.x;
          const dz = nz - s.z;
          s.speed = Math.hypot(dx, dz) / Math.max(1e-4, dt);
          s.x = nx;
          s.z = nz;

          // Straighten cleanly parallel to `berthYaw` BEFORE lateral slide-in so the bow NEVER points into the Harbor!
          const travelYaw = Math.hypot(dx, dz) > 0.002 ? Math.atan2(dx, dz) : currentBerth.yaw;
          const berthYaw = s.direction > 0 ? currentBerth.yaw : currentBerth.yaw + Math.PI;
          const alignT = smoothstep01((uRaw - 0.32) / 0.36);
          const blendedYaw = travelYaw + wrapAngleDiff(berthYaw, travelYaw) * alignT;
          s.yaw += wrapAngleDiff(blendedYaw, s.yaw) * Math.min(1, dt * 5.0);

          if (uRaw >= 1) {
            s.state = "docked_trading";
            s.x = s.curveEndX;
            s.z = s.curveEndZ;
            s.yaw = berthYaw;
            s.speed = 0;
            s.stateTimer = 0;
            s.stateDuration = (7.8 + (s.id % 3) * 1.1) * machineDockDurationMult;
            s.cargoSwapped = false;
            syncDockedTradeArc(s);
          }
        } else if (s.state === "docked_trading") {
          s.speed = 0;
          s.stateTimer += dt;
          const berthYaw = s.direction > 0 ? currentBerth.yaw : currentBerth.yaw + Math.PI;
          s.yaw += wrapAngleDiff(berthYaw, s.yaw) * Math.min(1, dt * 3.0);

          // Sol P0-3a: Never flip recorded cargo/direction on a synthetic timer — maintain true recorded Harbor event cargo!
          if (s.stateTimer >= s.stateDuration && canCrossLane(s,s.id < 5 ?
              (-openMouthApproachDir as 1 | -1) : s.direction)) {
            beginCastOffCurve(s);
          }
        } else if (s.state === "casting_off") {
          s.stateTimer += dt;
          const uRaw = Math.min(1, s.stateTimer / s.stateDuration);
          // 2-phase cast-off: (1) push off LATERALLY into open channel first, (2) turn cleanly onto river tangent & accelerate!
          let nx: number;
          let nz: number;
          if (uRaw < 0.42) {
            const p = smoothstep01(uRaw / 0.42);
            nx = lerp(s.curveStartX, s.curveCtrlX, p);
            nz = lerp(s.curveStartZ, s.curveCtrlZ, p);
          } else {
            const p = Math.pow((uRaw - 0.42) / 0.58, 1.55);
            nx = lerp(s.curveCtrlX, s.curveEndX, p);
            nz = lerp(s.curveCtrlZ, s.curveEndZ, p);
          }
          const dx = nx - s.x;
          const dz = nz - s.z;
          s.speed = Math.hypot(dx, dz) / Math.max(1e-4, dt);
          s.x = nx;
          s.z = nz;

          const berthYaw = s.direction > 0 ? currentBerth.yaw : currentBerth.yaw + Math.PI;
          if (uRaw < 0.35) {
            // Stay parallel to pier while pushing laterally clear (zero stern swing into wharf!)
            s.yaw += wrapAngleDiff(berthYaw, s.yaw) * Math.min(1, dt * 4.5);
          } else if (Math.hypot(dx, dz) > 0.002) {
            const travelYaw = Math.atan2(dx, dz);
            s.yaw += wrapAngleDiff(travelYaw, s.yaw) * Math.min(1, dt * 4.2);
          }

          // Free berth slot once ship has cleanly pushed out into the channel
          if (uRaw > 0.50 && s.berthSlot >= 0 && berthOccupants[s.berthSlot] === s.id) {
            berthOccupants[s.berthSlot] = -1;
            s.berthSlot = -1;
          }

          if (uRaw >= 1) {
            if (s.berthSlot >= 0 && berthOccupants[s.berthSlot] === s.id) {
              berthOccupants[s.berthSlot] = -1;
              s.berthSlot = -1;
            }
            s.state = "departing";
            s.speed = s.cruiseSpeed * 0.92;
          }
        }
      }

      // Hard geometric river-corridor safety clamp every frame (impossible to collide with wharf, pilings, or banks!)
      if (!marinePlan) clampShipToSafeWater(s);

      const rawTurnRate = dt > 1e-4 ? wrapAngleDiff(s.yaw, prevYaw) / dt : 0;
      const turnEase = dt > 0 ? 1 - Math.exp(-dt * 6.5) : 0;
      s.turnRate = lerp(s.turnRate, Math.max(-1.6, Math.min(1.6, rawTurnRate)), turnEase);

      // ---- 2. Physical Wave Riding (`sampleRiverWave`), Pitch, Roll & GTA Turn Banking ----
      const hwAtZ = riverHalfWidth(s.z);
      const bankFrac = Math.abs(s.x - riverCenterX(s.z)) / Math.max(1, hwAtZ);
      const edgeFactor = Math.max(0.25, 1.0 - bankFrac * 0.72);
      const wave = sampleRiverWave(s.x, s.z, waveTime, marinePlan ? coastalWaveEdge(marinePlan,s.x,s.z) : edgeFactor, marinePlan);

      const sinY = Math.sin(s.yaw);
      const cosY = Math.cos(s.yaw);
      // Slope along forward (+Z local -> world (sinY, cosY)) & beam (+X local -> world (cosY, -sinY))
      const slopeForward = wave.dx * sinY + wave.dz * cosY;
      const slopeSide = wave.dx * cosY - wave.dz * sinY;

      const speedNorm = Math.max(0, Math.min(1, s.speed / 6.8));
      // Bow lifts slightly at cruise speed like a live boat cutting water!
      const pitch = -Math.atan(slopeForward) * 1.45 - speedNorm * 0.048;
      // Subtle wave roll + GTA-style inward turn banking!
      const roll = Math.atan(slopeSide) * 1.65 - s.turnRate * speedNorm * 0.16 + Math.sin(elapsedSec * 1.6 + s.phase) * 0.025;

      s.root.position.set(s.x, waterY + wave.y, s.z);
      s.root.rotation.set(0, s.yaw, 0);
      if(s.state==="docked_trading" && s.berthSlot>=0 && links+40<=ropePoints.count) {
        for(let d=-1;d<=1;d+=2){
          const mole=marinePlan?.moles[s.berthSlot];
          const x=s.x+(mole ? d*1.52 : currentBerth.side*.74)*s.scale;
          const z=s.z+(mole ? -.74 : d*1.52)*s.scale;
          const tx=mole ? mole.x+d*1.55 : currentBerth.pierX+currentBerth.side*.27;
          const tz=mole ? s.z-4.2 : currentBerth.z+BERTH_SLOT_Z_OFFSETS[s.berthSlot]!+d*1.98;
          for(let j=0;j<20;j++){
            const t=Math.floor((j+1)/2)*.1;
            const y=lerp(s.root.position.y+.82*s.scale,.63,t)-t*(1-t)*.92;
            ropePoints.setXYZ(links++,lerp(x,tx,t),y,lerp(z,tz,t));
          }
        }
      }
      const cls = SHIP_CLASSES[s.shipClass];
      s.root.scale.setScalar(s.scale);
      if(s.foreAndAft.visible)s.foreAndAft.rotation.y=.56*Math.sin(s.yaw+.42);
      s.hullPivot.scale.set(
        s.foreAndAft.visible ? 0.72 : cls.hullScaleX,
        1.0,
        cls.hullScaleZ,
      );
      s.hullPivot.rotation.set(pitch, 0, roll);

      // Authentic river-barge tabernacle mast lowering & sail furling when passing underneath stone river bridges!
      const bridgeAnim = marinePlan && s.id!==1 && s.id!==4 ?
        {lowerTarget:0} : evaluateBridgeProximity(s.z, s.direction);
      const lowerStep = !marinePlan && dt > 0 ? Math.min(1, dt * 4.2) : 1;
      s.bridgeLowerT = lerp(s.bridgeLowerT, bridgeAnim.lowerTarget, lowerStep);
      const lowered = s.bridgeLowerT;
      // Hinge mast cleanly aft up to ~79° (`-1.38 rad`) so masthead drops well below the stone bridge arch underside!
      s.mastPivot.rotation.x = -lowered * 1.38;

      // Gentle sail billow (furls neatly tight against the yardarm while mast is lowered under a bridge!) & smooth masthead pennant flutter
      const baseSailH = (s.state === "docked_trading" ? 0.62 : 1.0) * cls.sailScaleY;
      const sailBillow = (0.72 + speedNorm * 0.42 + Math.sin(elapsedSec * 1.9 + s.phase) * 0.065) * (1 - lowered * 0.82);
      s.sailMesh.scale.set(1.0, lerp(baseSailH, 0.14, lowered), Math.max(0.16, sailBillow));
      s.pennantMesh.rotation.y =
        (Math.sin(elapsedSec * 4.4 + s.phase) * 0.19 + Math.sin(elapsedSec * 7.1 + s.phase * 1.7) * 0.05) *
        (1 - lowered * 0.75);

      wakes.track(s.id,s.x,s.z,s.yaw,s.scale,speedNorm);
      const bowVis = speedNorm > 0.22;
      s.bowSprayMesh.visible = bowVis;
      if (bowVis) {
        const bowT = (speedNorm - 0.22) / 0.78;
        s.bowSprayMat.opacity = Math.min(0.40, bowT * 0.42 * (0.86 + 0.14 * Math.sin(elapsedSec * 9.5 + s.phase)));
        const bs = 0.68 + bowT * 0.38;
        s.bowSprayMesh.scale.set(bs, 1.0, bs);
      }

      // ---- 4. Emit Layer 2 World-Space Curved Stern Foam Stamps ----
      if (dt > 0 && s.speed > 0.65) {
        s.wakeAccum += dt * (0.85 + speedNorm * 1.35);
        if (s.wakeAccum >= 0.34) {
          s.wakeAccum = 0;
          emitSternWakeStamp(s, speedNorm);
        }
      }

      // ---- 5. Update Layer 4 Concentric Expanding Idle Ripples When Moored / Slow ----
      const isIdleWater = s.state === "docked_trading" || s.speed < 1.35;
      for (let ri = 0; ri < IDLE_RINGS_PER_SHIP && idleRingIdx < TOTAL_IDLE_RINGS; ri++) {
        if (isIdleWater) {
          const p = ((elapsedSec * 0.34 + ri / IDLE_RINGS_PER_SHIP + s.phase * 0.19) % 1 + 1) % 1;
          const fade = Math.sin(p * Math.PI);
          const rx = (1.25 + p * 2.15) * s.scale;
          const rz = (2.65 + p * 2.65) * s.scale;
          _pos.set(s.x, waterY + wave.y + 0.04, s.z);
          _quat.setFromAxisAngle(_up, s.yaw);
          _scale.set(rx * (0.45 + 0.55 * fade), 1.0, rz * (0.45 + 0.55 * fade));
          _mat4.compose(_pos, _quat, _scale);
          idleRingMesh.setMatrixAt(idleRingIdx++, _mat4);
        } else {
          _scale.set(0, 0, 0);
          _mat4.compose(_pos.set(0, -100, 0), _quat.identity(), _scale);
          idleRingMesh.setMatrixAt(idleRingIdx++, _mat4);
        }
      }

      // ---- 6. Update Layer 5 Luminous Harbor Trade-Transfer Trace Arcs (STRICTLY gated on Act I days with recorded Harbor events!) ----
      const showTrace = !machineEraState.active && recordedHarborTransfers.length > 0 && s.state === "docked_trading";
      s.trace.group.visible = showTrace;
      if (showTrace) {
        const slotZOff = s.berthSlot >= 0 ? BERTH_SLOT_Z_OFFSETS[s.berthSlot]! : 0;
        _arcFrom.set(s.x, waterY + wave.y + 0.92, s.z);
        tradeEndpoint(s,slotZOff);
        _arcMid.set(
          (_arcFrom.x + _arcTo.x) * 0.5,
          Math.max(_arcFrom.y, _arcTo.y) + 2.75,
          (_arcFrom.z + _arcTo.z) * 0.5,
        );
        const pulse = 0.55 + 0.32 * Math.sin(elapsedSec * 3.8 + s.phase);
        s.trace.mat.opacity = pulse;

        // True recorded direction only (false = ship->harbor import; true = harbor->ship export; NEVER timer-flipped!)
        const reverseDir = s.traceReverseDir;
        for (let oi = 0; oi < s.trace.orbs.length; oi++) {
          const orb = s.trace.orbs[oi]!;
          let t = ((elapsedSec * 0.52 + oi / s.trace.orbs.length) % 1 + 1) % 1;
          if (reverseDir) t = 1 - t;
          const inv = 1 - t;
          _orbPos.set(
            inv * inv * _arcFrom.x + 2 * inv * t * _arcMid.x + t * t * _arcTo.x,
            inv * inv * _arcFrom.y + 2 * inv * t * _arcMid.y + t * t * _arcTo.y,
            inv * inv * _arcFrom.z + 2 * inv * t * _arcMid.z + t * t * _arcTo.z,
          );
          orb.position.copy(_orbPos);
          const os = 0.85 + 0.45 * Math.sin(t * Math.PI);
          orb.scale.setScalar(os);
        }
      }
    }

    idleRingMesh.count = idleRingIdx;
    idleRingMesh.instanceMatrix.needsUpdate = true;

    // ---- 7. Update All World-Space Curved Stern Foam Trail Stamps ----
    let stampDrawCount = 0;
    for (let i = 0; i < TOTAL_WAKE_STAMPS; i++) {
      const st = stamps[i]!;
      if (!st.active) continue;
      if (dt > 0) {
        st.age += dt;
        // Subtle downstream river current drift
        if(!marinePlan || st.z<marinePlan.seafrontZ)st.z += .55 * dt;
      }
      if (st.age >= st.maxAge || (marinePlan && !marinePlan.isWater(st.x,st.z))) {
        st.active = false;
        continue;
      }
      const u = st.age / st.maxAge;
      const expand = 1.0 + u * 1.35;
      const fade = Math.pow(1.0 - u, 1.55) * st.intensity;
      if (fade < 0.03) continue;
      const w = sampleRiverWave(st.x, st.z, waveTime, marinePlan ? coastalWaveEdge(marinePlan,st.x,st.z) : .7, marinePlan);
      _pos.set(st.x, waterY + w.y + 0.042, st.z);
      _quat.setFromAxisAngle(_up, st.yaw);
      _scale.set(st.baseW * expand * (0.18 + 0.82 * fade), 1.0, st.baseL * (1.0 + u * 0.65) * (0.18 + 0.82 * fade));
      _mat4.compose(_pos, _quat, _scale);
      wakeStampMesh.setMatrixAt(stampDrawCount++, _mat4);
    }
    ropes.geometry.setDrawRange(0,links);
    if(links)ropePoints.needsUpdate=true;
    wakes.finish();
    wakeStampMesh.count = stampDrawCount;
    wakeStampMesh.instanceMatrix.needsUpdate = true;
  }

  function getActiveShipCount(): number {
    let n = 0;
    for (const s of ships) if (s.active) n++;
    return n;
  }

  function getDockedShipCount(): number {
    let n = 0;
    for (const s of ships) if (s.active && s.state === "docked_trading") n++;
    return n;
  }

  function dispose() {
    disposed = true;
    ropes.geometry.dispose(); ropes.material.dispose();
    for (const s of ships) {
      s.trace.arcLine.geometry.dispose();
    }
    for (const g of ownedGeometries) g.dispose();
    for (const m of ownedMaterials) m.dispose();
    plankTex?.dispose();
    wakes.dispose();
    foamStampTex?.dispose();
    bowSprayTex?.dispose();
    idleRippleTex?.dispose();
    linenSailTex?.dispose();
    waterShadowTex?.dispose();
  }

  function observe(id:number): VesselObservation | null {
    const s=ships[id];
    if(!s?.active || !group.visible || !s.root.visible)return null;
    const spec = SHIP_CLASSES[s.shipClass];
    return {
      id,
      x:s.x,
      z:s.z,
      state:s.state.replaceAll("_"," "),
      tripId:machineEraState.active?null:s.tripId,
      shipClass: spec.id,
      label: spec.label,
      origin: spec.origin,
      cargoGood: s.cargoGood || spec.defaultGood,
    };
  }
  // Hull and mast targets track the actual articulated ship, even when
  // the source meshes are on the non-rendering layer for instancing.
  const sphere=new Sphere(), hit=new Vector3();
  function pick(ray:Ray) {
    let best=Infinity, id=-1;
    for(const s of ships) {
      if(!s.active || !s.root.visible)continue;
      for(let j=-1;j<=2;j++){
        const mast=j===2;
        sphere.radius=(mast?1.19:1.04)*s.scale;
        sphere.center.set(0,mast?2.36*(1-.78*s.bridgeLowerT):.54,mast ? .19:j*1.52).applyMatrix4(s.root.matrixWorld);
        if(!ray.intersectSphere(sphere,hit)) continue;
        const d=hit.distanceToSquared(ray.origin);
        if(d<best){best=d;id=s.id;}
      }
    }
    return observe(id);
  }

  return {
    group,pick,pickShipAt:pick,observe,
    setFrame,
    setMachineEraVisual,
    setVisible,
    setLodAltitude,
    animate,
    getActiveShipCount,
    getDockedShipCount,
    dispose,
  };
}
