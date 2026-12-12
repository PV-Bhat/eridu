/**
 * OpenEridu — 10-Gen Procedural Cyber-Sumer Skyscraper & Hardened ArchCode Engine (`blueprint-compiler.ts`)
 *
 * Compiles ANY valid `BlueprintSpec` into watertight, vertex-colored, 60-FPS-ready Three.js
 * geometry split cleanly into FIVE real per-material PBR mesh channels:
 *   1. `solidGeometry`    — matte Cyber-Sumer stone, travertine, terracotta, basalt & foliage (r=0.80, m=0.06)
 *   2. `metallicGeometry` — gleaming burnished bronze, verdigris copper & gilded brass (r=0.26, m=0.84)
 *   3. `glazedGeometry`   — glossy glazed lapis lazuli & kiln ceramic tile (r=0.22, m=0.12)
 *   4. `emissiveGeometry` — luminous amber lanterns, lapis strips, furnace slits, oculi & beacons
 *   5. `glassGeometry`    — translucent smoked obsidian glass, turquoise water cascades & crystal crowns
 *
 * Unified 1:1 parity with `openeridu/archcode.py` across:
 *   - Hardened sandbox limits (`MAX_CODE_BYTES=32768`, `MAX_OPS=50000`, `MAX_PRIMITIVES=6000`,
 *     `MAX_TRIANGLES_EST=60000`, `MAX_CALL_DEPTH=20`, `MAX_ABS_NUM=1e9`, `MAX_POW_BASE=1e4`,
 *     `MAX_POW_EXP=16`, `MAX_STR_LEN=4096`, `MAX_SEQ_LEN=4096`, strict `y >= 0.0`, no `while`,
 *     no bit-shifts, no `%` string formatting).
 *   - All 11 geometric primitives, all 25 sculpted constituent architectural kit models,
 *     transform-stack + numeric `radial`/`mirror_x`/`mirror_z`, `lambda`, list comps, and
 *     2-line `tower_default` / `ziggurat_default` defaults.
 */

import * as THREE from "three";
import { MeshComposer, PALETTE } from "./builder";
import {
  applySkyscraperChannelTextures,
  applySkyscraperUVs,
  createSkyscraperPbrTextures,
} from "./skyscraper-textures";
import { STARTER_MODULAR_PRESETS } from "./modular-catalog";
import {
  compileModularBuilding,
  computeModularStackMetrics,
} from "./modular-buildings";
import type {
  ArchMaterialSpec,
  ArchPrimitiveKind,
  ArchPrimitiveOp,
  BlueprintAppendage,
  BlueprintFacadeStyle,
  BlueprintPlanShape,
  BlueprintSection,
  BlueprintSpec,
  BlueprintWindowPattern,
  CyberSumerMaterialId,
} from "../types";

/** Cinematic vertical scale for declarative specs (~0.45 world units per meter). */
export const METERS_TO_WORLD_HEIGHT = 0.45;
/** Footprint scale for declarative specs converting base meters into district-proportioned world units. */
export const METERS_TO_WORLD_FOOTPRINT = 0.34;
/** Uniform world-unit scale for meter-space `ArchPrimitiveOp` IR (preserves exact spheres, arches, rotations). */
export const ARCH_PRIMITIVE_SCALE = 0.42;

/** Canonical certification compute costs per skyscraper tier (1:1 with `openeridu/economy.py`). */
export const TIER_COMPUTE_COSTS = {
  4: 35,
  5: 75,
  6: 140,
} as const;

/** Hardened crash-safety budgets matching `openeridu/archcode.py` 1:1 (camelCase aliases included for Studio UI). */
export const ARCH_BUDGETS = {
  MAX_CODE_BYTES: 32_768,
  MAX_OPS: 50_000,
  MAX_PRIMITIVES: 6_000,
  MAX_TRIANGLES_EST: 60_000,
  MAX_ABS_XZ_M: 40,
  MIN_Y_M: 0,
  MAX_Y_M: 320,
  MAX_CALL_DEPTH: 20,
  MAX_LOOP_ITERS: 2_000,
  MAX_ABS_NUM: 1e9,
  MAX_POW_BASE: 1e4,
  MAX_POW_EXP: 16,
  MAX_STR_LEN: 4_096,
  MAX_SEQ_LEN: 4_096,
  maxOps: 50_000,
  maxPrimitives: 6_000,
  maxTriangles: 60_000,
} as const;

/** All 25 named Cyber-Sumer & futuristic constituent architectural kit models. */
export const CONSTITUENT_MODEL_NAMES = [
  "ziggurat_tier",
  "colonnade_ring",
  "arch_portal",
  "lancet_window_bay",
  "diagrid_shell",
  "flying_buttress",
  "skybridge_span",
  "cantilever_deck",
  "hanging_garden_terrace",
  "water_cascade_basin",
  "wind_catcher_tower",
  "onion_dome",
  "geodesic_dome",
  "ribbed_spire",
  "obelisk_finial",
  "observatory_armillary",
  "courtyard_cloister",
  "helical_stair_ribbon",
  "lantern_crown",
  "palm_grove_planter",
  "statue_plinth",
  "aqueduct_arcade",
  "solar_vane_array",
  "crystalline_prism_crown",
  "stepped_pylon",
] as const;

export type ConstituentModelName = (typeof CONSTITUENT_MODEL_NAMES)[number];

export interface CyberSumerMaterialSpec {
  hex: number;
  dark: number;
  highlight: number;
  roughness: number;
  metalness: number;
  channel: "solid" | "metallic" | "glazed";
}

export const CYBER_SUMER_MATERIALS: Record<CyberSumerMaterialId, CyberSumerMaterialSpec> = {
  travertine: { hex: 0xdccdb3, dark: 0xb5a387, highlight: 0xefe3ce, roughness: 0.80, metalness: 0.04, channel: "solid" },
  fired_terracotta: { hex: 0xb85838, dark: 0x863820, highlight: 0xd27452, roughness: 0.82, metalness: 0.05, channel: "solid" },
  kiln_basalt: { hex: 0x3b3532, dark: 0x24201d, highlight: 0x564e49, roughness: 0.76, metalness: 0.12, channel: "solid" },
  glazed_lapis: { hex: 0x224a7a, dark: 0x152f52, highlight: 0x3a6ca8, roughness: 0.22, metalness: 0.14, channel: "glazed" },
  verdigris_copper: { hex: 0x4b8779, dark: 0x305e54, highlight: 0x6ba89a, roughness: 0.34, metalness: 0.62, channel: "metallic" },
  burnished_bronze: { hex: 0xc29248, dark: 0x8d6428, highlight: 0xe0b56d, roughness: 0.26, metalness: 0.86, channel: "metallic" },
  alabaster_gold: { hex: 0xe6d3a7, dark: 0xc1aa7a, highlight: 0xf7e9c7, roughness: 0.32, metalness: 0.52, channel: "metallic" },
  smoked_obsidian_glass: { hex: 0x232b34, dark: 0x13181f, highlight: 0x3a4756, roughness: 0.18, metalness: 0.22, channel: "glazed" },
  cedar_lattice: { hex: 0x6b4528, dark: 0x472c17, highlight: 0x8d5f3b, roughness: 0.84, metalness: 0.04, channel: "solid" },
  sandstone_ashlar: { hex: 0xc9ae82, dark: 0xa1865b, highlight: 0xe0c8a0, roughness: 0.84, metalness: 0.03, channel: "solid" },
};

const PALETTE_HEX_ALIASES: Record<string, string> = {
  travertine: "#dccdb3",
  fired_terracotta: "#b85838",
  terracotta: "#b85838",
  kiln_basalt: "#3b3532",
  basalt: "#3b3532",
  glazed_lapis: "#224a7a",
  lapis: "#224a7a",
  verdigris_copper: "#4b8779",
  verdigris: "#4b8779",
  burnished_bronze: "#c29248",
  bronze: "#c29248",
  gold: "#dfb46c",
  alabaster_gold: "#e6d3a7",
  alabaster: "#e6d3a7",
  smoked_obsidian_glass: "#232b34",
  obsidian: "#232b34",
  glass: "#395266",
  cedar_lattice: "#6b4528",
  cedar: "#6b4528",
  sandstone_ashlar: "#c9ae82",
  sandstone: "#c9ae82",
  amber: "#ffbc57",
  ember: "#ff7030",
  turquoise: "#38b4c8",
  water: "#38b4c8",
  emerald: "#487c44",
  foliage: "#4b7b3c",
  crimson: "#9f3636",
  ivory: "#f2eadb",
  cyan: "#63d2ff",
};

/** Reverse lookup from canonical TS & Python hex colors back to Cyber-Sumer PBR presets so `palette(...)` preserves metallic/glazed channels. */
const HEX_TO_PRESET: Record<string, CyberSumerMaterialId> = {
  "#c29248": "burnished_bronze",
  "#b8843b": "burnished_bronze",
  "#dfb46c": "burnished_bronze",
  "#d4a04a": "burnished_bronze",
  "#e2b466": "burnished_bronze",
  "#4b8779": "verdigris_copper",
  "#4b8e7d": "verdigris_copper",
  "#2e8b7d": "verdigris_copper",
  "#e6d3a7": "alabaster_gold",
  "#efe3c8": "alabaster_gold",
  "#224a7a": "glazed_lapis",
  "#245896": "glazed_lapis",
  "#232b34": "smoked_obsidian_glass",
  "#1f2937": "smoked_obsidian_glass",
};

const WINDOW_DEFAULT_EMISSIVE: Record<BlueprintWindowPattern, number> = {
  amber_lanterns: 0xffbc57,
  lapis_strips: 0x5cc4ff,
  furnace_slits: 0xff7030,
  grand_arch_bays: 0xffcf72,
  observatory_oculus: 0xffe291,
};

const WATER_TURQUOISE = 0x38b4c8;
const WATER_FOAM = 0x9cecf7;
const WINDOW_RECESS_DARK = 0x1b1c20;

/** Module-cached non-indexed unit cubes eliminating per-part BoxGeometry & toNonIndexed() allocations (~15× faster!). */
const UNIT_BOX_GEO: THREE.BufferGeometry = (() => {
  const raw = new THREE.BoxGeometry(1, 1, 1);
  const nonIdx = raw.toNonIndexed();
  raw.dispose();
  nonIdx.computeVertexNormals();
  return nonIdx;
})();
const GROUNDED_UNIT_BOX_GEO: THREE.BufferGeometry = (() => {
  const g = UNIT_BOX_GEO.clone();
  g.translate(0, 0.5, 0);
  return g;
})();

export interface CompiledBlueprintBounds {
  width: number;
  depth: number;
  height: number;
}

export interface CompiledBlueprintStats {
  primitiveCount: number;
  solidTris: number;
  metallicTris: number;
  glazedTris: number;
  emissiveTris: number;
  glassTris: number;
  capped: boolean;
  source: "modular" | "primitives" | "archCode" | "sections";
}

export interface CompiledBlueprintGeometry {
  /** Matte masonry, plaster, terracotta, sandstone, basalt & foliage (roughness ~0.80, metalness ~0.06). */
  solidGeometry: THREE.BufferGeometry;
  /** Gleaming burnished bronze, verdigris copper & gilded brass (roughness ~0.26, metalness ~0.84). */
  metallicGeometry?: THREE.BufferGeometry;
  /** Glossy glazed lapis lazuli & kiln ceramic tile (roughness ~0.22, metalness ~0.12). */
  glazedGeometry?: THREE.BufferGeometry;
  /** Self-illuminated lanterns, light strips, furnace slits, oculi & crown beacons. */
  emissiveGeometry: THREE.BufferGeometry;
  /** Translucent smoked obsidian glass, turquoise water cascades & crystal spires (opacity < 0.99). */
  glassGeometry?: THREE.BufferGeometry;
  bounds: CompiledBlueprintBounds;
  stats: CompiledBlueprintStats;
}

export interface ArchCodeCompileResult {
  valid: boolean;
  primitives: ArchPrimitiveOp[];
  opsUsed: number;
  trianglesEst: number;
  capped: boolean;
  constituentModels: string[];
  bounds: CompiledBlueprintBounds;
  errors: string[];
  warnings: string[];
}

interface PBRBuckets {
  solid: MeshComposer;
  metallic: MeshComposer;
  glazed: MeshComposer;
  emissive: MeshComposer;
  glass: MeshComposer;
}

interface FacadeSegment {
  mx: number;
  my: number;
  mz: number;
  nx: number;
  nz: number;
  width: number;
  height: number;
  yaw: number;
  tilt: number;
  botWidth: number;
  topWidth: number;
}

interface CompiledSectionMeta {
  index: number;
  y0: number;
  y1: number;
  h: number;
  cx: number;
  cz: number;
  w: number;
  d: number;
  topW: number;
  topD: number;
  ry: number;
  taper: number;
  primaryMat: CyberSumerMaterialSpec;
  trimMat: CyberSumerMaterialSpec;
  accentMat: CyberSumerMaterialSpec;
  emissiveHex: number;
  shafts: Array<{ cx: number; cz: number; w: number; d: number }>;
  facades: FacadeSegment[];
}

// ---------------------------------------------------------------- Color & Math Helpers

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : v > hi ? hi : v;
}

function parseHexColor(input: string | undefined, fallback: number): number {
  if (!input || typeof input !== "string") return fallback;
  const trimmed = input.trim();
  const alias = PALETTE_HEX_ALIASES[trimmed.toLowerCase()];
  const candidate = alias ?? trimmed;
  const match = /^#?([0-9a-fA-F]{6})$/.exec(candidate);
  if (!match) return fallback;
  const parsed = Number.parseInt(match[1]!, 16);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function hexToRgb(hex: number): [number, number, number] {
  return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
}

function rgbToHexNum(r: number, g: number, b: number): number {
  const ri = Math.round(clamp(r, 0, 255));
  const gi = Math.round(clamp(g, 0, 255));
  const bi = Math.round(clamp(b, 0, 255));
  return (ri << 16) | (gi << 8) | bi;
}

function hexNumToString(hex: number): string {
  return `#${(hex & 0xffffff).toString(16).padStart(6, "0")}`;
}

function shadeHex(hex: number, factor: number): number {
  const [r, g, b] = hexToRgb(hex);
  return rgbToHexNum(r * factor, g * factor, b * factor);
}

function lerpHexNum(c1: number, c2: number, t: number): number {
  const k = clamp(t, 0, 1);
  const [r1, g1, b1] = hexToRgb(c1);
  const [r2, g2, b2] = hexToRgb(c2);
  return rgbToHexNum(r1 + (r2 - r1) * k, g1 + (g2 - g1) * k, b1 + (b2 - b1) * k);
}

function getMat(
  id: CyberSumerMaterialId | undefined,
  fallback: CyberSumerMaterialId = "travertine",
  customColors?: Record<string, string>,
): CyberSumerMaterialSpec {
  const key = id && id in CYBER_SUMER_MATERIALS ? id : fallback;
  const base = CYBER_SUMER_MATERIALS[key];
  const overrideStr = customColors && (customColors[key] ?? (id ? customColors[id] : undefined));
  if (overrideStr) {
    const hex = parseHexColor(overrideStr, base.hex);
    return {
      hex,
      dark: shadeHex(hex, 0.74),
      highlight: lerpHexNum(hex, 0xffffff, 0.18),
      roughness: base.roughness,
      metalness: base.metalness,
      channel: base.channel,
    };
  }
  return base;
}

function pickBucket(buckets: PBRBuckets, mat: CyberSumerMaterialSpec): MeshComposer {
  if (mat.channel === "metallic") return buckets.metallic;
  if (mat.channel === "glazed") return buckets.glazed;
  return buckets.solid;
}

function rotXZ(ox: number, oz: number, lx: number, lz: number, ry: number): [number, number] {
  const c = Math.cos(ry);
  const s = Math.sin(ry);
  return [ox + lx * c + lz * s, oz - lx * s + lz * c];
}

// ---------------------------------------------------------------- Low-Level Geometry Primitives

function centeredBox(
  m: MeshComposer,
  w: number,
  h: number,
  d: number,
  colorHex: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  ao?: { bottom?: number; top?: number; jitter?: number },
): void {
  if (w <= 1e-4 || h <= 1e-4 || d <= 1e-4) return;
  m.addGeometry(UNIT_BOX_GEO, colorHex, { x, y, z, rx, ry, rz, sx: w, sy: h, sz: d }, ao);
}

function addStrut(
  m: MeshComposer,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  thickness: number,
  colorHex: number,
  ao?: { bottom?: number; top?: number; jitter?: number },
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-4) return;
  const horiz = Math.hypot(dx, dz);
  const rx = Math.atan2(horiz, dy);
  const ry = horiz > 1e-5 ? Math.atan2(dx, dz) : 0;
  centeredBox(m, thickness, len, thickness, colorHex, (x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5, rx, ry, 0, ao);
}

function addOcta(
  m: MeshComposer,
  r: number,
  colorHex: number,
  x: number,
  y: number,
  z: number,
  sx = 1,
  sy = 1,
  sz = 1,
  ry = 0,
  ao?: { bottom?: number; top?: number; jitter?: number },
): void {
  const g = new THREE.OctahedronGeometry(r, 0);
  m.addGeometry(g, colorHex, { x, y, z, sx, sy, sz, ry }, ao);
  g.dispose();
}

function signedAreaXZ(pts: readonly [number, number][]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, z0] = pts[i]!;
    const [x1, z1] = pts[(i + 1) % pts.length]!;
    area += x1 * z0 - x0 * z1;
  }
  return area * 0.5;
}

function ensureCCWXZ(pts: readonly [number, number][]): [number, number][] {
  const clean: [number, number][] = [];
  for (const p of pts) {
    if (Number.isFinite(p[0]) && Number.isFinite(p[1])) {
      const prev = clean[clean.length - 1];
      if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 1e-4) {
        clean.push([p[0], p[1]]);
      }
    }
  }
  if (clean.length >= 3) {
    const first = clean[0]!;
    const last = clean[clean.length - 1]!;
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) <= 1e-4) clean.pop();
  }
  if (clean.length < 3) return clean;
  if (signedAreaXZ(clean) < 0) clean.reverse();
  return clean;
}

function triangulateCCWXZ(pts: readonly [number, number][]): Array<[number, number, number]> {
  const n = pts.length;
  if (n < 3) return [];
  if (n === 3) return [[0, 1, 2]];

  const cross2D = (a: [number, number], b: [number, number], c: [number, number]): number =>
    (b[0] - a[0]) * -(c[1] - a[1]) - -(b[1] - a[1]) * (c[0] - a[0]);

  const pointInTri = (p: [number, number], a: [number, number], b: [number, number], c: [number, number]): boolean => {
    const c1 = cross2D(a, b, p);
    const c2 = cross2D(b, c, p);
    const c3 = cross2D(c, a, p);
    return c1 >= -1e-6 && c2 >= -1e-6 && c3 >= -1e-6;
  };

  const idx = pts.map((_, i) => i);
  const tris: Array<[number, number, number]> = [];
  let guard = n * n;

  while (idx.length > 3 && guard-- > 0) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const iPrev = idx[(i - 1 + idx.length) % idx.length]!;
      const iCurr = idx[i]!;
      const iNext = idx[(i + 1) % idx.length]!;
      const a = pts[iPrev]!;
      const b = pts[iCurr]!;
      const c = pts[iNext]!;
      if (cross2D(a, b, c) <= 1e-6) continue;

      let containsAny = false;
      for (let j = 0; j < idx.length; j++) {
        const k = idx[j]!;
        if (k === iPrev || k === iCurr || k === iNext) continue;
        if (pointInTri(pts[k]!, a, b, c)) {
          containsAny = true;
          break;
        }
      }
      if (!containsAny) {
        tris.push([iPrev, iCurr, iNext]);
        idx.splice(i, 1);
        clipped = true;
        break;
      }
    }
    if (!clipped) break;
  }

  if (idx.length === 3) {
    tris.push([idx[0]!, idx[1]!, idx[2]!]);
  } else if (tris.length === 0) {
    for (let i = 1; i < n - 1; i++) tris.push([0, i, i + 1]);
  }
  return tris;
}

function addTaperedPolygon(
  m: MeshComposer,
  pts: readonly [number, number][],
  h: number,
  taperTop: number,
  colorHex: number,
  cx: number,
  y0: number,
  cz: number,
  ry = 0,
  ao?: { bottom?: number; top?: number; jitter?: number },
  rx = 0,
  rz = 0,
  scale: [number, number, number] = [1, 1, 1],
): void {
  const ccw = ensureCCWXZ(pts);
  const n = ccw.length;
  if (n < 3 || h <= 1e-4) return;
  const t = clamp(taperTop, 0.12, 1.25);
  const verts: number[] = [];

  for (let i = 0; i < n; i++) {
    const [x0, z0] = ccw[i]!;
    const [x1, z1] = ccw[(i + 1) % n]!;
    const tx0 = x0 * t;
    const tz0 = z0 * t;
    const tx1 = x1 * t;
    const tz1 = z1 * t;

    verts.push(x0, 0, z0, x1, 0, z1, tx1, h, tz1);
    verts.push(x0, 0, z0, tx1, h, tz1, tx0, h, tz0);
  }

  const capTris = triangulateCCWXZ(ccw);
  for (const [a, b, c] of capTris) {
    const [ax, az] = ccw[a]!;
    const [bx, bz] = ccw[b]!;
    const [cx2, cz2] = ccw[c]!;
    verts.push(ax * t, h, az * t, bx * t, h, bz * t, cx2 * t, h, cz2 * t);
    verts.push(ax, 0, az, cx2, 0, cz2, bx, 0, bz);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(verts), 3));
  m.addGeometry(g, colorHex, { x: cx, y: y0, z: cz, rx, ry, rz, sx: scale[0], sy: scale[1], sz: scale[2] }, ao);
  g.dispose();
}

function addTaperedBox(
  m: MeshComposer,
  w: number,
  h: number,
  d: number,
  taperTop: number,
  colorHex: number,
  cx: number,
  y0: number,
  cz: number,
  ry = 0,
  ao?: { bottom?: number; top?: number; jitter?: number },
): void {
  const hw = w * 0.5;
  const hd = d * 0.5;
  addTaperedPolygon(
    m,
    [
      [-hw, hd],
      [hw, hd],
      [hw, -hd],
      [-hw, -hd],
    ],
    h,
    taperTop,
    colorHex,
    cx,
    y0,
    cz,
    ry,
    ao,
  );
}

function resampleRingXZ(pts: readonly [number, number][], targetCount: number): [number, number][] {
  const n = pts.length;
  if (n === targetCount) return pts.map(([x, z]) => [x, z]);
  const out: [number, number][] = [];
  for (let i = 0; i < targetCount; i++) {
    const f = (i / targetCount) * n;
    const i0 = Math.floor(f) % n;
    const i1 = (i0 + 1) % n;
    const frac = f - Math.floor(f);
    const [x0, z0] = pts[i0]!;
    const [x1, z1] = pts[i1]!;
    out.push([x0 + (x1 - x0) * frac, z0 + (z1 - z0) * frac]);
  }
  return out;
}

function addLoftSlices(
  m: MeshComposer,
  slices: Array<{ y: number; points: Array<[number, number]> }>,
  colorHex: number,
  t: { x: number; y: number; z: number; rx: number; ry: number; rz: number; sx: number; sy: number; sz: number },
  ao?: { bottom?: number; top?: number; jitter?: number },
): number {
  const cleanSlices = slices
    .filter((s) => Number.isFinite(s.y) && Array.isArray(s.points) && s.points.length >= 3)
    .map((s) => ({ y: s.y, points: ensureCCWXZ(s.points) }))
    .filter((s) => s.points.length >= 3)
    .sort((a, b) => a.y - b.y);
  if (cleanSlices.length < 2) return 0;

  const ringCount = clamp(Math.max(...cleanSlices.map((s) => s.points.length)), 3, 24);
  const rings = cleanSlices.map((s) => ({ y: s.y, pts: resampleRingXZ(s.points, ringCount) }));
  const verts: number[] = [];

  for (let s = 0; s < rings.length - 1; s++) {
    const r0 = rings[s]!;
    const r1 = rings[s + 1]!;
    for (let i = 0; i < ringCount; i++) {
      const iNext = (i + 1) % ringCount;
      const [ax, az] = r0.pts[i]!;
      const [bx, bz] = r0.pts[iNext]!;
      const [cx2, cz2] = r1.pts[iNext]!;
      const [dx2, dz2] = r1.pts[i]!;
      verts.push(ax, r0.y, az, bx, r0.y, bz, cx2, r1.y, cz2);
      verts.push(ax, r0.y, az, cx2, r1.y, cz2, dx2, r1.y, dz2);
    }
  }

  const botRing = rings[0]!;
  const topRing = rings[rings.length - 1]!;
  for (const [a, b, c] of triangulateCCWXZ(botRing.pts)) {
    const [ax, az] = botRing.pts[a]!;
    const [bx, bz] = botRing.pts[b]!;
    const [cx2, cz2] = botRing.pts[c]!;
    verts.push(ax, botRing.y, az, cx2, botRing.y, cz2, bx, botRing.y, bz);
  }
  for (const [a, b, c] of triangulateCCWXZ(topRing.pts)) {
    const [ax, az] = topRing.pts[a]!;
    const [bx, bz] = topRing.pts[b]!;
    const [cx2, cz2] = topRing.pts[c]!;
    verts.push(ax, topRing.y, az, bx, topRing.y, bz, cx2, topRing.y, cz2);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(verts), 3));
  m.addGeometry(g, colorHex, t, ao);
  g.dispose();
  return verts.length / 9;
}

function addTubePath(
  m: MeshComposer,
  rawPath: Array<[number, number, number]>,
  radius: number,
  sides: number,
  colorHex: number,
  t: { x: number; y: number; z: number; rx: number; ry: number; rz: number; sx: number; sy: number; sz: number },
  ao?: { bottom?: number; top?: number; jitter?: number },
): number {
  const pts: THREE.Vector3[] = [];
  for (const p of rawPath) {
    if (Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2])) {
      const v = new THREE.Vector3(p[0], p[1], p[2]);
      const prev = pts[pts.length - 1];
      if (!prev || prev.distanceTo(v) > 1e-4) pts.push(v);
    }
  }
  if (pts.length < 2) return 0;

  const segs = clamp(Math.round(sides), 4, 12);
  const r = Math.max(0.03, radius);

  const tangents: THREE.Vector3[] = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)]!;
    const next = pts[Math.min(pts.length - 1, i + 1)]!;
    const tan = new THREE.Vector3().subVectors(next, prev);
    if (tan.lengthSq() < 1e-8) tan.set(0, 1, 0);
    else tan.normalize();
    tangents.push(tan);
  }

  const t0 = tangents[0]!;
  const upRef = Math.abs(t0.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const normal = new THREE.Vector3().crossVectors(t0, upRef).normalize();
  const binormal = new THREE.Vector3().crossVectors(t0, normal).normalize();

  const rings: THREE.Vector3[][] = [];
  for (let i = 0; i < pts.length; i++) {
    const tan = tangents[i]!;
    if (i > 0) {
      const prevTan = tangents[i - 1]!;
      const axis = new THREE.Vector3().crossVectors(prevTan, tan);
      const sinA = axis.length();
      if (sinA > 1e-5) {
        const angle = Math.atan2(sinA, clamp(prevTan.dot(tan), -1, 1));
        axis.normalize();
        normal.applyAxisAngle(axis, angle).normalize();
        binormal.crossVectors(tan, normal).normalize();
      }
    }
    const center = pts[i]!;
    const ring: THREE.Vector3[] = [];
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const ca = Math.cos(a) * r;
      const sa = Math.sin(a) * r;
      ring.push(
        new THREE.Vector3(
          center.x + normal.x * ca + binormal.x * sa,
          center.y + normal.y * ca + binormal.y * sa,
          center.z + normal.z * ca + binormal.z * sa,
        ),
      );
    }
    rings.push(ring);
  }

  const verts: number[] = [];
  for (let i = 0; i < rings.length - 1; i++) {
    const r0 = rings[i]!;
    const r1 = rings[i + 1]!;
    for (let s = 0; s < segs; s++) {
      const sn = (s + 1) % segs;
      const a = r0[s]!;
      const b = r0[sn]!;
      const c = r1[sn]!;
      const d = r1[s]!;
      verts.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
      verts.push(a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z);
    }
  }
  const startC = pts[0]!;
  const endC = pts[pts.length - 1]!;
  const rStart = rings[0]!;
  const rEnd = rings[rings.length - 1]!;
  for (let s = 0; s < segs; s++) {
    const sn = (s + 1) % segs;
    const a0 = rStart[s]!;
    const b0 = rStart[sn]!;
    verts.push(startC.x, startC.y, startC.z, b0.x, b0.y, b0.z, a0.x, a0.y, a0.z);
    const a1 = rEnd[s]!;
    const b1 = rEnd[sn]!;
    verts.push(endC.x, endC.y, endC.z, a1.x, a1.y, a1.z, b1.x, b1.y, b1.z);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(verts), 3));
  m.addGeometry(g, colorHex, t, ao);
  g.dispose();
  return verts.length / 9;
}

function addArchitecturalArch(
  m: MeshComposer,
  w: number,
  h: number,
  d: number,
  colorHex: number,
  t: { x: number; y: number; z: number; rx: number; ry: number; rz: number; sx: number; sy: number; sz: number },
  ao?: { bottom?: number; top?: number; jitter?: number },
  segs = 6,
): number {
  const pierW = Math.max(0.08, w * 0.22);
  const clearSpan = Math.max(0.12, w - pierW * 2);
  const archR = clearSpan * 0.5;
  const springY = Math.max(0.12, h - archR - pierW * 0.55);
  const local = new MeshComposer();
  local.box(pierW, springY, d, colorHex, -(w * 0.5 - pierW * 0.5), 0, 0);
  local.box(pierW, springY, d, colorHex, w * 0.5 - pierW * 0.5, 0, 0);
  const archSegs = clamp(Math.round(segs), 4, 8);
  const midR = archR + pierW * 0.45;
  const segLen = ((Math.PI * midR) / archSegs) * 1.12;
  for (let i = 0; i < archSegs; i++) {
    const a = ((i + 0.5) / archSegs) * Math.PI;
    const vx = Math.cos(a) * midR;
    const vy = springY + Math.sin(a) * midR;
    centeredBox(local, segLen, pierW * 0.92, d, colorHex, vx, vy, 0, 0, 0, a - Math.PI * 0.5);
  }
  centeredBox(local, pierW * 0.85, pierW * 1.15, d * 1.08, shadeHex(colorHex, 1.08), 0, springY + midR, 0);

  const built = local.build();
  m.addGeometry(built, colorHex, t, ao);
  const triCount = built.getAttribute("position").count / 3;
  built.dispose();
  return triCount;
}

// ---------------------------------------------------------------- Direct 5-Channel PBR `ArchPrimitiveOp[]` IR Compiler

function estimatePrimitiveTris(op: ArchPrimitiveOp, lowLod: boolean): number {
  const segs = lowLod ? 6 : clamp(Math.round(op.sides ?? 8), 4, 14);
  switch (op.kind) {
    case "box":
      return 12;
    case "cylinder":
    case "prism":
      return segs * 4;
    case "cone":
      return segs * 2;
    case "sphere":
      return lowLod ? 48 : 96;
    case "dome":
      return lowLod ? 32 : 64;
    case "torus":
      return lowLod ? 80 : 160;
    case "arch":
      return (lowLod ? 7 : 9) * 12;
    case "extrude_polygon":
      return Math.max(3, op.points?.length ?? 6) * 4;
    case "loft":
      return Math.max(2, (op.slices?.length ?? 2) - 1) * 18 + 20;
    case "tube_path":
      return Math.max(1, (op.path?.length ?? 2) - 1) * (lowLod ? 12 : 16) + 12;
  }
}

function classifyMaterialBucket(
  mat: ArchMaterialSpec,
  buckets: PBRBuckets,
): { target: MeshComposer; isEmissive: boolean; isGlass: boolean } {
  const opacity = clamp(mat.opacity ?? 1, 0.08, 1);
  const hasEmissiveStr = typeof mat.emissive === "string" && mat.emissive.trim().length > 0;
  const emIntensity = clamp(mat.emissiveIntensity ?? (hasEmissiveStr ? 1.0 : 0), 0, 4);
  const isEmissive = hasEmissiveStr && emIntensity > 0.05;
  const isGlass = opacity < 0.99;

  if (isEmissive && !isGlass) return { target: buckets.emissive, isEmissive: true, isGlass: false };
  if (isGlass) return { target: buckets.glass, isEmissive, isGlass: true };

  const rawHex = typeof mat.color === "string" ? mat.color.trim().toLowerCase() : "";
  const inferredPreset: CyberSumerMaterialId | undefined =
    mat.preset && mat.preset in CYBER_SUMER_MATERIALS ? mat.preset : HEX_TO_PRESET[rawHex];
  const presetSpec = inferredPreset ? CYBER_SUMER_MATERIALS[inferredPreset] : undefined;
  const metalness = mat.metalness ?? presetSpec?.metalness ?? 0.08;
  const roughness = mat.roughness ?? presetSpec?.roughness ?? 0.76;

  if (inferredPreset === "smoked_obsidian_glass" || (presetSpec?.channel === "glazed" && mat.metalness === undefined)) {
    return { target: buckets.glazed, isEmissive: false, isGlass: false };
  }
  if (metalness >= 0.32 || (presetSpec?.channel === "metallic" && metalness >= 0.22)) {
    return { target: buckets.metallic, isEmissive: false, isGlass: false };
  }
  if (presetSpec?.channel === "glazed" || roughness <= 0.40) {
    return { target: buckets.glazed, isEmissive: false, isGlass: false };
  }
  return { target: buckets.solid, isEmissive: false, isGlass: false };
}

function compilePrimitivesIR(
  rawOps: readonly ArchPrimitiveOp[],
  source: "primitives" | "archCode",
  preCapped = false,
): CompiledBlueprintGeometry {
  const buckets: PBRBuckets = {
    solid: new MeshComposer(),
    metallic: new MeshComposer(),
    glazed: new MeshComposer(),
    emissive: new MeshComposer(),
    glass: new MeshComposer(),
  };

  const S = ARCH_PRIMITIVE_SCALE;
  const opCount = Math.min(rawOps.length, ARCH_BUDGETS.MAX_PRIMITIVES);
  const lowLod = opCount > 1200;
  let capped = preCapped || rawOps.length > ARCH_BUDGETS.MAX_PRIMITIVES;
  let trisAcc = 0;
  let processed = 0;

  for (let i = 0; i < opCount; i++) {
    const op = rawOps[i]!;
    const est = estimatePrimitiveTris(op, lowLod);
    if (trisAcc + est > ARCH_BUDGETS.MAX_TRIANGLES_EST) {
      capped = true;
      break;
    }

    const px = clamp(op.pos?.[0] ?? 0, -ARCH_BUDGETS.MAX_ABS_XZ_M, ARCH_BUDGETS.MAX_ABS_XZ_M) * S;
    const py = clamp(op.pos?.[1] ?? 0, ARCH_BUDGETS.MIN_Y_M, ARCH_BUDGETS.MAX_Y_M) * S;
    const pz = clamp(op.pos?.[2] ?? 0, -ARCH_BUDGETS.MAX_ABS_XZ_M, ARCH_BUDGETS.MAX_ABS_XZ_M) * S;
    const rx = Number.isFinite(op.rot?.[0]) ? op.rot![0] : 0;
    const ry = Number.isFinite(op.rot?.[1]) ? op.rot![1] : 0;
    const rz = Number.isFinite(op.rot?.[2]) ? op.rot![2] : 0;
    const sx = clamp(op.scale?.[0] ?? 1, 0.05, 8);
    const sy = clamp(op.scale?.[1] ?? 1, 0.05, 8);
    const sz = clamp(op.scale?.[2] ?? 1, 0.05, 8);

    const mat: ArchMaterialSpec = op.material ?? { color: "#dccdb3" };
    const fallbackHex = getMat(mat.preset, "travertine").hex;
    const baseHex = parseHexColor(mat.color, fallbackHex);
    const emIntensity = clamp(mat.emissiveIntensity ?? (mat.emissive ? 1.0 : 0), 0, 4);
    const { target, isEmissive, isGlass } = classifyMaterialBucket(mat, buckets);

    const drawHex =
      isEmissive && !isGlass
        ? lerpHexNum(parseHexColor(mat.emissive, baseHex), 0xffffff, clamp((emIntensity - 1) * 0.16, 0, 0.42))
        : baseHex;
    const ao = isEmissive
      ? { bottom: 0.94, top: 1.08, jitter: 0.02 }
      : isGlass
        ? { bottom: 0.88, top: 1.06, jitter: 0.015 }
        : { bottom: 0.84, top: 1.06, jitter: 0.022 };

    const t = { x: px, y: py, z: pz, rx, ry, rz, sx, sy, sz };
    const segs = lowLod ? 6 : clamp(Math.round(op.sides ?? 8), 3, 14);

    switch (op.kind) {
      case "box": {
        const w = clamp(op.w ?? 2, 0.05, 80) * S;
        const h = clamp(op.h ?? 2, 0.05, 240) * S;
        const d = clamp(op.d ?? op.w ?? 2, 0.05, 80) * S;
        target.addGeometry(GROUNDED_UNIT_BOX_GEO, drawHex, { ...t, sx: sx * w, sy: sy * h, sz: sz * d }, ao);
        trisAcc += 12;
        break;
      }
      case "cylinder":
      case "prism": {
        const rBot = clamp(op.rBot ?? op.r ?? (op.w ? op.w * 0.5 : 1.5), 0.03, 40) * S;
        const rTop = clamp(op.rTop ?? op.rBot ?? op.r ?? (op.w ? op.w * 0.5 : 1.5), 0.02, 40) * S;
        const h = clamp(op.h ?? 4, 0.05, 240) * S;
        const pSegs = op.kind === "prism" ? clamp(Math.round(op.sides ?? 6), 3, 12) : segs;
        const g = new THREE.CylinderGeometry(rTop, rBot, h, pSegs);
        g.translate(0, h * 0.5, 0);
        target.addGeometry(g, drawHex, t, ao);
        g.dispose();
        trisAcc += pSegs * 4;
        break;
      }
      case "cone": {
        const r = clamp(op.r ?? op.rBot ?? (op.w ? op.w * 0.5 : 1.5), 0.04, 40) * S;
        const h = clamp(op.h ?? 4, 0.05, 160) * S;
        const g = new THREE.ConeGeometry(r, h, segs);
        g.translate(0, h * 0.5, 0);
        target.addGeometry(g, drawHex, t, ao);
        g.dispose();
        trisAcc += segs * 2;
        break;
      }
      case "sphere": {
        const r = clamp(op.r ?? (op.w ? op.w * 0.5 : 1.2), 0.04, 30) * S;
        const ws = lowLod ? 6 : 8;
        const hs = lowLod ? 4 : 6;
        const g = new THREE.SphereGeometry(r, ws, hs);
        target.addGeometry(g, drawHex, t, ao);
        g.dispose();
        trisAcc += ws * hs * 2;
        break;
      }
      case "dome": {
        const r = clamp(op.r ?? (op.w ? op.w * 0.5 : 2.5), 0.05, 36) * S;
        const h = clamp(op.h ?? (r / S) * 0.85, 0.05, 80) * S;
        const ws = lowLod ? 6 : 10;
        const hs = lowLod ? 3 : 5;
        const g = new THREE.SphereGeometry(r, ws, hs, 0, Math.PI * 2, 0, Math.PI * 0.52);
        target.addGeometry(g, drawHex, { ...t, sy: sy * (h / r) }, ao);
        g.dispose();
        trisAcc += ws * hs * 2;
        break;
      }
      case "torus": {
        const r = clamp(op.r ?? 2.2, 0.08, 36) * S;
        const tube = clamp(op.tube ?? (op.r ? op.r * 0.14 : 0.3), 0.02, 8) * S;
        const rs = lowLod ? 5 : 6;
        const ts = lowLod ? 10 : 16;
        const g = new THREE.TorusGeometry(r, tube, rs, ts);
        target.addGeometry(g, drawHex, t, ao);
        g.dispose();
        trisAcc += rs * ts * 2;
        break;
      }
      case "arch": {
        const w = clamp(op.w ?? 4, 0.2, 50) * S;
        const h = clamp(op.h ?? 5, 0.3, 80) * S;
        const d = clamp(op.d ?? 1.2, 0.08, 30) * S;
        trisAcc += addArchitecturalArch(target, w, h, d, drawHex, t, ao, lowLod ? 4 : 6);
        break;
      }
      case "extrude_polygon": {
        const pts = (
          op.points ?? [
            [-2, 2],
            [2, 2],
            [2, -2],
            [-2, -2],
          ]
        ).map(([x, z]): [number, number] => [clamp(x, -40, 40) * S, clamp(z, -40, 40) * S]);
        const h = clamp(op.h ?? 4, 0.05, 220) * S;
        const taper = op.rTop && op.rBot && op.rBot > 1e-3 ? clamp(op.rTop / op.rBot, 0.15, 1.2) : 1.0;
        addTaperedPolygon(target, pts, h, taper, drawHex, px, py, pz, ry, ao, rx, rz, [sx, sy, sz]);
        trisAcc += pts.length * 4;
        break;
      }
      case "loft": {
        const scaledSlices = (op.slices ?? []).map((sl) => ({
          y: clamp(sl.y, 0, 320) * S,
          points: (sl.points ?? []).map(([x, z]): [number, number] => [clamp(x, -40, 40) * S, clamp(z, -40, 40) * S]),
        }));
        trisAcc += addLoftSlices(target, scaledSlices, drawHex, t, ao);
        break;
      }
      case "tube_path": {
        const scaledPath = (op.path ?? []).map(([x, y, z]): [number, number, number] => [
          clamp(x, -40, 40) * S,
          clamp(y, -40, 320) * S,
          clamp(z, -40, 40) * S,
        ]);
        const r = clamp(op.r ?? op.tube ?? 0.35, 0.03, 10) * S;
        trisAcc += addTubePath(target, scaledPath, r, lowLod ? 5 : clamp(Math.round(op.sides ?? 6), 4, 10), drawHex, t, ao);
        break;
      }
    }

    // Translucent glass/water with subtle emissive crest adds a crisp interior highlight strip
    if (isGlass && isEmissive && op.kind === "box") {
      const w = clamp(op.w ?? 2, 0.05, 80) * S * 0.72;
      const h = clamp(op.h ?? 2, 0.05, 240) * S * 0.94;
      const d = clamp(op.d ?? op.w ?? 2, 0.05, 80) * S * 0.42;
      buckets.emissive.addGeometry(
        GROUNDED_UNIT_BOX_GEO,
        parseHexColor(mat.emissive, baseHex),
        { ...t, sx: sx * w, sy: sy * h, sz: sz * d },
        { bottom: 0.94, top: 1.06, jitter: 0.02 },
      );
      trisAcc += 12;
    }

    processed++;
  }

  return finalizeCompiledGeometries(buckets, processed, capped, source);
}

function finalizeCompiledGeometries(
  buckets: PBRBuckets,
  primitiveCount: number,
  capped: boolean,
  source: "primitives" | "archCode" | "sections",
): CompiledBlueprintGeometry {
  const solidGeometry = buckets.solid.build();
  const emissiveGeometry = buckets.emissive.build();

  const buildOptional = (c: MeshComposer): { geo?: THREE.BufferGeometry; tris: number } => {
    const built = c.build();
    const verts = built.getAttribute("position").count;
    if (verts > 0) return { geo: built, tris: Math.round(verts / 3) };
    built.dispose();
    return { tris: 0 };
  };

  const metallic = buildOptional(buckets.metallic);
  const glazed = buildOptional(buckets.glazed);
  const glass = buildOptional(buckets.glass);

  // Distortion-free world-space box-projected UVs across all 4 PBR textured channels
  applySkyscraperUVs(
    {
      solidGeometry,
      metallicGeometry: metallic.geo,
      glazedGeometry: glazed.geo,
      glassGeometry: glass.geo,
    },
    3.2,
  );

  const combinedBox = new THREE.Box3();
  const geos = [solidGeometry, metallic.geo, glazed.geo, emissiveGeometry, glass.geo];
  for (const g of geos) {
    if (g?.boundingBox && !g.boundingBox.isEmpty()) combinedBox.union(g.boundingBox);
  }

  const size = new THREE.Vector3();
  combinedBox.getSize(size);
  const maxHalfX = Math.max(Math.abs(combinedBox.min.x), Math.abs(combinedBox.max.x), size.x * 0.5);
  const maxHalfZ = Math.max(Math.abs(combinedBox.min.z), Math.abs(combinedBox.max.z), size.z * 0.5);

  return {
    solidGeometry,
    ...(metallic.geo ? { metallicGeometry: metallic.geo } : {}),
    ...(glazed.geo ? { glazedGeometry: glazed.geo } : {}),
    emissiveGeometry,
    ...(glass.geo ? { glassGeometry: glass.geo } : {}),
    bounds: {
      width: Math.max(1, Number((maxHalfX * 2).toFixed(3))),
      depth: Math.max(1, Number((maxHalfZ * 2).toFixed(3))),
      height: Math.max(1, Number(Math.max(combinedBox.max.y, size.y).toFixed(3))),
    },
    stats: {
      primitiveCount,
      solidTris: Math.round(solidGeometry.getAttribute("position").count / 3),
      metallicTris: metallic.tris,
      glazedTris: glazed.tris,
      emissiveTris: Math.round(emissiveGeometry.getAttribute("position").count / 3),
      glassTris: glass.tris,
      capped,
      source,
    },
  };
}

// ---------------------------------------------------------------- Declarative Plan / Facade / Window / Appendage Engine (5-Channel PBR!)

function polygonFacades(
  pts: readonly [number, number][],
  h: number,
  taperTop: number,
  cx: number,
  y0: number,
  cz: number,
  ry: number,
  minWidth = 0.75,
): FacadeSegment[] {
  const n = pts.length;
  const t = clamp(taperTop, 0.15, 1.15);
  const midScale = (1 + t) * 0.5;
  const out: FacadeSegment[] = [];

  for (let i = 0; i < n; i++) {
    const [bx0, bz0] = pts[i]!;
    const [bx1, bz1] = pts[(i + 1) % n]!;
    const botWidth = Math.hypot(bx1 - bx0, bz1 - bz0);
    if (botWidth < minWidth) continue;

    const bmx = (bx0 + bx1) * 0.5;
    const bmz = (bz0 + bz1) * 0.5;
    const tmx = bmx * t;
    const tmz = bmz * t;

    const lnxRaw = -(bz1 - bz0);
    const lnzRaw = bx1 - bx0;
    const nLen = Math.hypot(lnxRaw, lnzRaw);
    if (nLen < 1e-5) continue;
    const lnx = lnxRaw / nLen;
    const lnz = lnzRaw / nLen;

    const setback = -((tmx - bmx) * lnx + (tmz - bmz) * lnz);
    const tilt = -Math.atan2(setback, h);
    const slopeH = Math.hypot(h, setback);

    const [mx, mz] = rotXZ(cx, cz, bmx * midScale, bmz * midScale, ry);
    const [wnx, wnz] = rotXZ(0, 0, lnx, lnz, ry);
    const yaw = Math.atan2(wnx, wnz);

    out.push({
      mx,
      my: y0 + h * 0.5,
      mz,
      nx: wnx,
      nz: wnz,
      width: botWidth * midScale,
      height: slopeH,
      yaw,
      tilt,
      botWidth,
      topWidth: botWidth * t,
    });
  }
  return out;
}

function placeOnFacade(
  m: MeshComposer,
  f: FacadeSegment,
  w: number,
  h: number,
  d: number,
  colorHex: number,
  u: number,
  v: number,
  out: number,
  ao?: { bottom?: number; top?: number; jitter?: number },
): void {
  const tx = f.nz;
  const tz = -f.nx;
  const cosT = Math.cos(f.tilt);
  const sinT = Math.sin(f.tilt);
  const wy = f.my + v * cosT - out * sinT;
  const radial = v * sinT + out * cosT;
  const wx = f.mx + tx * u + f.nx * radial;
  const wz = f.mz + tz * u + f.nz * radial;
  centeredBox(m, w, h, d, colorHex, wx, wy, wz, f.tilt, f.yaw, 0, ao);
}

function facadeToWorld(f: FacadeSegment, u: number, v: number, out: number): [number, number, number] {
  const tx = f.nz;
  const tz = -f.nx;
  const cosT = Math.cos(f.tilt);
  const sinT = Math.sin(f.tilt);
  const wy = f.my + v * cosT - out * sinT;
  const radial = v * sinT + out * cosT;
  return [f.mx + tx * u + f.nx * radial, wy, f.mz + tz * u + f.nz * radial];
}

function buildRegularPolygonPts(rx: number, rz: number, sides: number, angleOffset = 0): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 + angleOffset;
    pts.push([Math.cos(a) * rx, -Math.sin(a) * rz]);
  }
  return pts;
}

function buildChamferedOctPts(w: number, d: number, chamferFrac = 0.25): [number, number][] {
  const hw = w * 0.5;
  const hd = d * 0.5;
  const c = Math.min(hw, hd) * chamferFrac * 2;
  return [
    [-hw + c, hd],
    [hw - c, hd],
    [hw, hd - c],
    [hw, -hd + c],
    [hw - c, -hd],
    [-hw + c, -hd],
    [-hw, -hd + c],
    [-hw, hd - c],
  ];
}

function buildPlanSection(
  buckets: PBRBuckets,
  plan: BlueprintPlanShape,
  w: number,
  h: number,
  d: number,
  taper: number,
  cx: number,
  y0: number,
  cz: number,
  ry: number,
  primary: CyberSumerMaterialSpec,
  trim: CyberSumerMaterialSpec,
  accent: CyberSumerMaterialSpec,
  sectionIndex: number,
): { facades: FacadeSegment[]; shafts: Array<{ cx: number; cz: number; w: number; d: number }> } {
  const facades: FacadeSegment[] = [];
  const shafts: Array<{ cx: number; cz: number; w: number; d: number }> = [];
  const pBuf = pickBucket(buckets, primary);
  const tBuf = pickBucket(buckets, trim);
  const aBuf = pickBucket(buckets, accent);
  const corniceH = Math.min(0.32, Math.max(0.12, h * 0.045));

  if (plan === "chamfered_oct") {
    const pts = buildChamferedOctPts(w, d, 0.24);
    addTaperedPolygon(pBuf, pts, h, taper, primary.hex, cx, y0, cz, ry);
    const topPts = buildChamferedOctPts(w * taper + 0.22, d * taper + 0.22, 0.24);
    addTaperedPolygon(tBuf, topPts, corniceH, 1.02, trim.hex, cx, y0 + h - corniceH * 0.5, cz, ry);
    facades.push(...polygonFacades(pts, h, taper, cx, y0, cz, ry, Math.max(0.85, Math.min(w, d) * 0.36)));
    shafts.push({ cx, cz, w, d });
  } else if (plan === "hex_prism") {
    const pts = buildRegularPolygonPts(w * 0.52, d * 0.52, 6, Math.PI / 6);
    addTaperedPolygon(pBuf, pts, h, taper, primary.hex, cx, y0, cz, ry);
    const topPts = buildRegularPolygonPts(w * 0.52 * taper + 0.14, d * 0.52 * taper + 0.14, 6, Math.PI / 6);
    addTaperedPolygon(tBuf, topPts, corniceH, 1.03, trim.hex, cx, y0 + h - corniceH * 0.5, cz, ry);
    facades.push(...polygonFacades(pts, h, taper, cx, y0, cz, ry, 0.55));
    shafts.push({ cx, cz, w, d });
  } else if (plan === "battered_ziggurat") {
    const zigTaper = Math.min(taper, 0.84);
    const pts: [number, number][] = [[-w * 0.5, d * 0.5], [w * 0.5, d * 0.5], [w * 0.5, -d * 0.5], [-w * 0.5, -d * 0.5]];
    addTaperedPolygon(pBuf, pts, h, zigTaper, primary.hex, cx, y0, cz, ry);
    const tw = w * zigTaper;
    const td = d * zigTaper;
    tBuf.box(tw + 0.28, corniceH * 1.1, td + 0.28, trim.hex, cx, y0 + h - corniceH * 0.4, cz, ry);
    aBuf.box(tw + 0.16, corniceH * 0.55, td + 0.16, accent.hex, cx, y0 + h + corniceH * 0.65, cz, ry);
    const pw = Math.max(0.26, Math.min(w, d) * 0.085);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const [bx, bz] = rotXZ(cx, cz, sx * (w * 0.5 - pw * 0.2), sz * (d * 0.5 - pw * 0.2), ry);
        const [tx, tz] = rotXZ(cx, cz, sx * (tw * 0.5 - pw * 0.2), sz * (td * 0.5 - pw * 0.2), ry);
        addStrut(tBuf, bx, y0, bz, tx, y0 + h, tz, pw, trim.hex);
      }
    }
    facades.push(...polygonFacades(pts, h, zigTaper, cx, y0, cz, ry, 0.7));
    shafts.push({ cx, cz, w, d });
  } else if (plan === "cruciform") {
    const armW = w * 0.46;
    const armD = d * 0.46;
    addTaperedBox(pBuf, w, h, armD, taper, primary.hex, cx, y0, cz, ry);
    addTaperedBox(pBuf, armW, h, d, taper, primary.hex, cx, y0, cz, ry);
    addTaperedBox(tBuf, armW * 1.18, h * 0.99, armD * 1.18, taper, trim.hex, cx, y0, cz, ry);
    tBuf.box(w * taper + 0.18, corniceH, armD * taper + 0.18, trim.hex, cx, y0 + h - corniceH * 0.5, cz, ry);
    tBuf.box(armW * taper + 0.18, corniceH, d * taper + 0.18, trim.hex, cx, y0 + h - corniceH * 0.5, cz, ry);
    const hw = w * 0.5;
    const hd = d * 0.5;
    const haw = armW * 0.5;
    const had = armD * 0.5;
    const crossOutline: [number, number][] = [
      [-haw, hd], [haw, hd], [haw, had], [hw, had], [hw, -had], [haw, -had],
      [haw, -hd], [-haw, -hd], [-haw, -had], [-hw, -had], [-hw, had], [-haw, had],
    ];
    facades.push(...polygonFacades(crossOutline, h, taper, cx, y0, cz, ry, 0.7));
    shafts.push({ cx, cz, w, d });
  } else if (plan === "u_courtyard") {
    const spineD = d * 0.40;
    const wingW = w * 0.34;
    const [sx, sz] = rotXZ(cx, cz, 0, -d * 0.5 + spineD * 0.5, ry);
    addTaperedBox(pBuf, w, h, spineD, taper, primary.hex, sx, y0, sz, ry);
    tBuf.box(w * taper + 0.14, corniceH, spineD * taper + 0.14, trim.hex, sx, y0 + h - corniceH * 0.5, sz, ry);
    for (const side of [-1, 1]) {
      const [wx, wz] = rotXZ(cx, cz, side * (w * 0.5 - wingW * 0.5), 0, ry);
      addTaperedBox(pBuf, wingW, h, d, taper, primary.hex, wx, y0, wz, ry);
      tBuf.box(wingW * taper + 0.14, corniceH, d * taper + 0.14, trim.hex, wx, y0 + h - corniceH * 0.5, wz, ry);
    }
    const [dx, dz] = rotXZ(cx, cz, 0, d * 0.16, ry);
    tBuf.box(w * 0.44, Math.min(0.24, h * 0.08), d * 0.54, trim.hex, dx, y0, dz, ry);
    const hw = w * 0.5;
    const hd = d * 0.5;
    const uOutline: [number, number][] = [
      [-hw, hd], [-(hw - wingW), hd], [-(hw - wingW), -hd + spineD], [hw - wingW, -hd + spineD],
      [hw - wingW, hd], [hw, hd], [hw, -hd], [-hw, -hd],
    ];
    facades.push(...polygonFacades(uOutline, h, taper, cx, y0, cz, ry, 0.7));
    shafts.push({ cx, cz, w, d });
  } else if (plan === "o_atrium") {
    const bar = Math.max(0.55, Math.min(w, d) * 0.26);
    const hw = w * 0.5;
    const hd = d * 0.5;
    for (const sz of [-1, 1]) {
      const [px, pz] = rotXZ(cx, cz, 0, sz * (hd - bar * 0.5), ry);
      addTaperedBox(pBuf, w, h, bar, taper, primary.hex, px, y0, pz, ry);
      const [cx0, cz0] = rotXZ(cx, cz, 0, sz * (hd - bar * 0.5) * taper, ry);
      tBuf.box(w * taper + 0.18, corniceH, bar * taper + 0.16, trim.hex, cx0, y0 + h - corniceH * 0.5, cz0, ry);
    }
    for (const sx of [-1, 1]) {
      const [px, pz] = rotXZ(cx, cz, sx * (hw - bar * 0.5), 0, ry);
      addTaperedBox(pBuf, bar, h, Math.max(0.4, d - bar * 1.9), taper, primary.hex, px, y0, pz, ry);
      const [cx0, cz0] = rotXZ(cx, cz, sx * (hw - bar * 0.5) * taper, 0, ry);
      tBuf.box(bar * taper + 0.16, corniceH, d * taper + 0.18, trim.hex, cx0, y0 + h - corniceH * 0.5, cz0, ry);
    }
    const innerW = Math.max(0.4, (w - bar * 2) * taper);
    const innerD = Math.max(0.4, (d - bar * 2) * taper);
    for (const frac of [-0.25, 0, 0.25]) {
      const [lx, lz] = rotXZ(cx, cz, 0, frac * innerD, ry);
      aBuf.box(innerW + 0.12, 0.12, 0.14, accent.hex, lx, y0 + h - 0.16, lz, ry);
    }
    facades.push(...polygonFacades([[-hw, hd], [hw, hd], [hw, -hd], [-hw, -hd]], h, taper, cx, y0, cz, ry, 0.7));
    shafts.push({ cx, cz, w, d });
  } else if (plan === "twin_tower") {
    const shaftW = w * 0.37;
    const shaftD = d * 0.84;
    const sepX = w * 0.30;
    if (sectionIndex === 0) {
      addTaperedBox(tBuf, w * 0.96, h * 0.42, shaftD * 0.92, 0.96, trim.hex, cx, y0, cz, ry);
    }
    for (const side of [-1, 1]) {
      const [tx, tz] = rotXZ(cx, cz, side * sepX, 0, ry);
      const pts = buildChamferedOctPts(shaftW, shaftD, 0.18);
      addTaperedPolygon(pBuf, pts, h, taper, primary.hex, tx, y0, tz, ry);
      const topPts = buildChamferedOctPts(shaftW * taper + 0.16, shaftD * taper + 0.16, 0.18);
      addTaperedPolygon(tBuf, topPts, corniceH, 1.02, trim.hex, tx, y0 + h - corniceH * 0.5, tz, ry);
      facades.push(...polygonFacades(pts, h, taper, tx, y0, tz, ry, Math.max(0.95, Math.min(shaftW, shaftD) * 0.42)));
      shafts.push({ cx: tx, cz: tz, w: shaftW, d: shaftD });
    }
  } else if (plan === "tri_wing") {
    const hubR = Math.min(w, d) * 0.28;
    addTaperedPolygon(tBuf, buildRegularPolygonPts(hubR, hubR, 6, 0), h, taper, trim.hex, cx, y0, cz, ry);
    const wingLen = Math.max(w, d) * 0.52;
    const wingW = Math.min(w, d) * 0.30;
    for (let k = 0; k < 3; k++) {
      const wyaw = ry + (k * Math.PI * 2) / 3;
      const [wx, wz] = rotXZ(cx, cz, 0, wingLen * 0.44, wyaw);
      const wPts: [number, number][] = [
        [-wingW * 0.5, wingLen * 0.48],
        [wingW * 0.5, wingLen * 0.48],
        [wingW * 0.5, -wingLen * 0.48],
        [-wingW * 0.5, -wingLen * 0.48],
      ];
      addTaperedPolygon(pBuf, wPts, h, taper, primary.hex, wx, y0, wz, wyaw);
      tBuf.box(wingW * taper + 0.14, corniceH, wingLen * 0.96 * taper + 0.14, trim.hex, wx, y0 + h - corniceH * 0.5, wz, wyaw);
      const allWingFaces = polygonFacades(wPts, h, taper, wx, y0, wz, wyaw, 0.55);
      for (let fi = 0; fi < allWingFaces.length; fi++) {
        if (fi !== 2) facades.push(allWingFaces[fi]!);
      }
    }
    shafts.push({ cx, cz, w, d });
  } else {
    const pts: [number, number][] = [[-w * 0.5, d * 0.5], [w * 0.5, d * 0.5], [w * 0.5, -d * 0.5], [-w * 0.5, -d * 0.5]];
    addTaperedPolygon(pBuf, pts, h, taper, primary.hex, cx, y0, cz, ry);
    tBuf.box(w * taper + 0.22, corniceH, d * taper + 0.22, trim.hex, cx, y0 + h - corniceH * 0.5, cz, ry);
    facades.push(...polygonFacades(pts, h, taper, cx, y0, cz, ry, 0.65));
    shafts.push({ cx, cz, w, d });
  }

  return { facades, shafts };
}

function applyFacadeStyle(
  buckets: PBRBuckets,
  f: FacadeSegment,
  style: BlueprintFacadeStyle,
  primary: CyberSumerMaterialSpec,
  trim: CyberSumerMaterialSpec,
  accent: CyberSumerMaterialSpec,
): void {
  const usableW = f.width * 0.88;
  const usableH = f.height * 0.92;
  if (usableW < 0.5 || usableH < 0.5) return;
  const pBuf = pickBucket(buckets, primary);
  const tBuf = pickBucket(buckets, trim);
  const aBuf = pickBucket(buckets, accent);

  if (style === "fluted_ribs") {
    const count = Math.max(2, Math.min(7, Math.round(usableW / 0.85)));
    const ribW = Math.min(0.18, usableW / (count * 3.2));
    for (let i = 0; i < count; i++) {
      const u = count === 1 ? 0 : -usableW * 0.5 + (i / (count - 1)) * usableW;
      placeOnFacade(tBuf, f, ribW, usableH, 0.14, trim.hex, u, 0, 0.06);
    }
    placeOnFacade(aBuf, f, f.width * 0.96, 0.16, 0.18, accent.hex, 0, usableH * 0.48, 0.08);
    placeOnFacade(tBuf, f, f.width * 0.96, 0.14, 0.16, trim.dark, 0, -usableH * 0.46, 0.07);
  } else if (style === "colonnade_arcade") {
    const colCount = Math.max(2, Math.min(6, Math.round(usableW / 1.05)));
    const colW = Math.min(0.22, usableW / (colCount * 2.8));
    placeOnFacade(buckets.solid, f, usableW * 0.94, usableH * 0.78, 0.05, WINDOW_RECESS_DARK, 0, -usableH * 0.04, 0.015);
    for (let i = 0; i < colCount; i++) {
      const u = colCount === 1 ? 0 : -usableW * 0.5 + (i / (colCount - 1)) * usableW;
      placeOnFacade(tBuf, f, colW, usableH * 0.82, 0.22, trim.highlight, u, -usableH * 0.04, 0.11);
      placeOnFacade(aBuf, f, colW * 1.45, 0.14, 0.26, accent.hex, u, usableH * 0.36, 0.13);
      placeOnFacade(tBuf, f, colW * 1.38, 0.14, 0.26, trim.dark, u, -usableH * 0.44, 0.12);
    }
    placeOnFacade(tBuf, f, f.width * 0.98, 0.24, 0.28, trim.hex, 0, usableH * 0.46, 0.14);
  } else if (style === "recessed_lancet") {
    const bays = Math.max(2, Math.min(6, Math.round(usableW / 0.95)));
    const finW = Math.min(0.16, usableW / (bays * 3.4));
    for (let i = 0; i <= bays; i++) {
      const u = -usableW * 0.5 + (i / bays) * usableW;
      placeOnFacade(tBuf, f, finW, usableH * 0.94, 0.22, trim.hex, u, 0, 0.10);
    }
    const baySpan = usableW / bays;
    for (let i = 0; i < bays; i++) {
      const bu = -usableW * 0.5 + (i + 0.5) * baySpan;
      placeOnFacade(aBuf, f, baySpan * 0.72, 0.18, 0.16, accent.hex, bu, usableH * 0.42, 0.08);
      placeOnFacade(tBuf, f, baySpan * 0.42, 0.16, 0.18, trim.highlight, bu, usableH * 0.34, 0.09);
    }
  } else if (style === "bronze_diagrid") {
    const cols = Math.max(1, Math.min(4, Math.round(usableW / 1.65)));
    const rows = Math.max(1, Math.min(5, Math.round(usableH / 2.2)));
    const cellW = usableW / cols;
    const cellH = usableH / rows;
    const strutT = Math.min(0.11, Math.max(0.06, usableW * 0.024));
    for (let r = 0; r < rows; r++) {
      const v0 = -usableH * 0.5 + r * cellH;
      const v1 = v0 + cellH;
      for (let c = 0; c < cols; c++) {
        const u0 = -usableW * 0.5 + c * cellW;
        const u1 = u0 + cellW;
        const [ax, ay, az] = facadeToWorld(f, u0, v0, 0.10);
        const [bx, by, bz] = facadeToWorld(f, u1, v1, 0.10);
        const [cx2, cy2, cz2] = facadeToWorld(f, u1, v0, 0.10);
        const [dx2, dy2, dz2] = facadeToWorld(f, u0, v1, 0.10);
        addStrut(buckets.metallic, ax, ay, az, bx, by, bz, strutT, accent.hex);
        addStrut(buckets.metallic, cx2, cy2, cz2, dx2, dy2, dz2, strutT, accent.hex);
      }
      placeOnFacade(buckets.metallic, f, usableW, strutT * 1.15, 0.14, trim.hex, 0, v1, 0.09);
    }
  } else if (style === "stepped_curtain") {
    const bands = Math.max(2, Math.min(6, Math.round(usableH / 1.45)));
    const step = usableH / bands;
    for (let b = 0; b <= bands; b++) {
      const v = -usableH * 0.5 + b * step;
      const ledgeD = b === bands ? 0.24 : 0.16;
      placeOnFacade(b % 2 === 0 ? tBuf : aBuf, f, f.width * 0.96, 0.14, ledgeD, b % 2 === 0 ? trim.hex : accent.hex, 0, v, ledgeD * 0.5);
    }
    const mullions = Math.max(2, Math.min(6, Math.round(usableW / 1.1)));
    for (let i = 0; i < mullions; i++) {
      const u = -usableW * 0.5 + (i / Math.max(1, mullions - 1)) * usableW;
      placeOnFacade(pBuf, f, 0.075, usableH, 0.10, primary.dark, u, 0, 0.045);
    }
  } else if (style === "hanging_terrace") {
    const ledges = usableH > 3.6 ? [-usableH * 0.12, usableH * 0.42] : [usableH * 0.36];
    for (const lv of ledges) {
      placeOnFacade(buckets.solid, f, f.width * 0.98, 0.20, 0.62, trim.highlight, 0, lv, 0.30);
      placeOnFacade(tBuf, f, f.width * 0.96, 0.24, 0.10, trim.hex, 0, lv + 0.16, 0.56);
      const tufts = Math.max(2, Math.min(5, Math.round(usableW / 1.05)));
      for (let i = 0; i < tufts; i++) {
        const u = tufts === 1 ? 0 : -usableW * 0.44 + (i / (tufts - 1)) * usableW * 0.88;
        const [gx, gy, gz] = facadeToWorld(f, u, lv + 0.36, 0.34);
        addOcta(buckets.solid, 0.32, i % 2 === 0 ? PALETTE.leafDark : PALETTE.leafMid, gx, gy, gz, 1.35, 0.78, 1.12, i * 0.7);
        addOcta(buckets.solid, 0.22, PALETTE.leafLight, gx, gy + 0.24, gz, 1.15, 0.72, 1.05, i * 1.1);
      }
    }
  } else if (style === "vertical_fins") {
    const fins = Math.max(3, Math.min(9, Math.round(usableW / 0.62)));
    for (let i = 0; i < fins; i++) {
      const u = -usableW * 0.5 + (i / (fins - 1)) * usableW;
      placeOnFacade(tBuf, f, 0.08, usableH * 0.96, 0.28, trim.hex, u, 0, 0.14);
      placeOnFacade(aBuf, f, 0.11, 0.14, 0.32, accent.hex, u, usableH * 0.48, 0.15);
    }
  } else if (style === "carved_relief") {
    const bandVs = usableH > 3.2 ? [-usableH * 0.38, 0, usableH * 0.40] : [-usableH * 0.34, usableH * 0.36];
    const blocks = Math.max(3, Math.min(7, Math.round(usableW / 0.72)));
    const bw = (usableW / blocks) * 0.56;
    for (const bv of bandVs) {
      placeOnFacade(tBuf, f, f.width * 0.97, 0.12, 0.14, trim.dark, 0, bv - 0.10, 0.07);
      placeOnFacade(aBuf, f, f.width * 0.97, 0.12, 0.14, accent.hex, 0, bv + 0.16, 0.07);
      for (let i = 0; i < blocks; i++) {
        const u = -usableW * 0.5 + ((i + 0.5) / blocks) * usableW;
        placeOnFacade(tBuf, f, bw, 0.18, 0.18, trim.highlight, u, bv + 0.03, 0.09);
      }
    }
  }
}

function applyWindowPattern(
  buckets: PBRBuckets,
  f: FacadeSegment,
  pattern: BlueprintWindowPattern,
  emissiveHex: number,
  trim: CyberSumerMaterialSpec,
  sectionIndex: number,
): void {
  const usableW = f.width * 0.78;
  const usableH = f.height * 0.80;
  if (usableW < 0.42 || usableH < 0.42) return;

  const tBuf = pickBucket(buckets, trim);
  const emAo = { bottom: 0.92, top: 1.08, jitter: 0.04 };

  if (pattern === "amber_lanterns") {
    const cols = Math.max(2, Math.min(5, Math.round(usableW / 0.92)));
    const rows = Math.max(1, Math.min(6, Math.round(usableH / 1.35)));
    const cw = usableW / cols;
    const rh = usableH / rows;
    const pw = Math.min(0.42, cw * 0.52);
    const ph = Math.min(0.76, rh * 0.56);
    for (let r = 0; r < rows; r++) {
      const v = -usableH * 0.5 + (r + 0.5) * rh;
      for (let c = 0; c < cols; c++) {
        const u = -usableW * 0.5 + (c + 0.5) * cw;
        placeOnFacade(buckets.solid, f, pw + 0.08, ph + 0.08, 0.04, WINDOW_RECESS_DARK, u, v, 0.02);
        if ((r * 7 + c * 3 + sectionIndex * 5) % 9 !== 0) {
          placeOnFacade(buckets.emissive, f, pw, ph, 0.045, emissiveHex, u, v, 0.045, emAo);
        }
      }
    }
  } else if (pattern === "lapis_strips") {
    const strips = Math.max(2, Math.min(4, Math.round(usableW / 1.15)));
    const sw = Math.min(0.16, Math.max(0.08, usableW * 0.055));
    for (let i = 0; i < strips; i++) {
      const u = strips === 1 ? 0 : -usableW * 0.44 + (i / (strips - 1)) * usableW * 0.88;
      placeOnFacade(buckets.glazed, f, sw + 0.12, usableH * 0.96, 0.04, CYBER_SUMER_MATERIALS.glazed_lapis.hex, u, 0, 0.02);
      placeOnFacade(buckets.emissive, f, sw, usableH * 0.92, 0.05, emissiveHex, u, 0, 0.05, emAo);
    }
  } else if (pattern === "furnace_slits") {
    const rows = Math.max(2, Math.min(6, Math.round(usableH / 1.15)));
    const rh = usableH / rows;
    const sh = Math.min(0.24, rh * 0.30);
    for (let r = 0; r < rows; r++) {
      const v = -usableH * 0.5 + (r + 0.5) * rh;
      placeOnFacade(buckets.solid, f, usableW * 0.96, sh + 0.10, 0.04, WINDOW_RECESS_DARK, 0, v, 0.02);
      placeOnFacade(buckets.emissive, f, usableW * 0.88, sh, 0.05, emissiveHex, 0, v, 0.05, emAo);
    }
  } else if (pattern === "grand_arch_bays") {
    const bays = Math.max(1, Math.min(3, Math.round(usableW / 1.45)));
    const bw = usableW / bays;
    const aw = Math.min(0.76, bw * 0.62);
    const ah = Math.min(usableH * 0.78, Math.max(0.85, usableH * 0.68));
    for (let b = 0; b < bays; b++) {
      const u = -usableW * 0.5 + (b + 0.5) * bw;
      placeOnFacade(tBuf, f, aw + 0.16, ah + 0.14, 0.06, trim.dark, u, -0.04, 0.025);
      placeOnFacade(buckets.emissive, f, aw, ah * 0.80, 0.05, emissiveHex, u, -ah * 0.10, 0.052, emAo);
      placeOnFacade(buckets.emissive, f, aw * 0.66, ah * 0.24, 0.05, emissiveHex, u, ah * 0.36, 0.052, emAo);
      placeOnFacade(tBuf, f, aw + 0.22, 0.10, 0.14, trim.highlight, u, -ah * 0.50 - 0.04, 0.07);
    }
  } else if (pattern === "observatory_oculus") {
    const r = Math.min(usableW * 0.34, usableH * 0.34, 1.15);
    const [ox, oy, oz] = facadeToWorld(f, 0, 0, 0.05);
    const frameG = new THREE.CylinderGeometry(r + 0.16, r + 0.16, 0.10, 8);
    buckets.metallic.addGeometry(frameG, CYBER_SUMER_MATERIALS.burnished_bronze.hex, { x: ox, y: oy, z: oz, rx: Math.PI * 0.5 + f.tilt, ry: f.yaw });
    frameG.dispose();

    const [ex, ey, ez] = facadeToWorld(f, 0, 0, 0.08);
    const glowG = new THREE.CylinderGeometry(r * 0.82, r * 0.82, 0.06, 8);
    buckets.emissive.addGeometry(glowG, emissiveHex, { x: ex, y: ey, z: ez, rx: Math.PI * 0.5 + f.tilt, ry: f.yaw }, emAo);
    glowG.dispose();

    if (usableW > r * 2.6) {
      for (const side of [-1, 1]) {
        placeOnFacade(buckets.emissive, f, 0.11, usableH * 0.58, 0.045, emissiveHex, side * (usableW * 0.42), 0, 0.048, emAo);
      }
    }
  }
}

function applyAppendage(
  buckets: PBRBuckets,
  app: BlueprintAppendage,
  sections: CompiledSectionMeta[],
  plan: BlueprintPlanShape,
  customColors?: Record<string, string>,
): void {
  if (sections.length === 0) return;
  const idx = clamp(Math.floor(app.atSection ?? sections.length - 1), 0, sections.length - 1);
  const sec = sections[idx]!;
  const topSec = sections[sections.length - 1]!;
  const scale = clamp(app.scale ?? 1.0, 0.5, 1.8);
  const mat = app.material ? getMat(app.material, "burnished_bronze", customColors) : sec.accentMat;
  const trim = sec.trimMat;
  const mBuf = pickBucket(buckets, mat);
  const tBuf = pickBucket(buckets, trim);
  const emAo = { bottom: 0.94, top: 1.08, jitter: 0.03 };

  switch (app.kind) {
    case "skybridge": {
      const yMid = sec.y0 + sec.h * 0.56;
      const bridgeH = Math.max(0.85, Math.min(2.0, sec.h * 0.26)) * scale;
      if (plan === "twin_tower" && sec.shafts.length >= 2) {
        const s0 = sec.shafts[0]!;
        const s1 = sec.shafts[1]!;
        const span = Math.hypot(s1.cx - s0.cx, s1.cz - s0.cz);
        const mx = (s0.cx + s1.cx) * 0.5;
        const mz = (s0.cz + s1.cz) * 0.5;
        const bridgeD = Math.min(s0.d, s1.d) * 0.50 * scale;
        buckets.metallic.box(span, bridgeH * 0.24, bridgeD + 0.22, mat.hex, mx, yMid, mz, sec.ry);
        buckets.glass.box(span, bridgeH * 0.58, bridgeD * 0.86, CYBER_SUMER_MATERIALS.smoked_obsidian_glass.hex, mx, yMid + bridgeH * 0.22, mz, sec.ry);
        buckets.metallic.box(span, bridgeH * 0.22, bridgeD + 0.26, trim.hex, mx, yMid + bridgeH * 0.78, mz, sec.ry);
        buckets.emissive.box(span * 0.84, bridgeH * 0.26, bridgeD * 0.92, sec.emissiveHex, mx, yMid + bridgeH * 0.36, mz, sec.ry);
        const dropY = Math.max(sec.y0 + 0.15, yMid - bridgeH * 1.2);
        for (const sz of [-bridgeD * 0.44, bridgeD * 0.44]) {
          const [lx0, lz0] = rotXZ(s0.cx, s0.cz, s0.w * 0.38, sz, sec.ry);
          const [rx0, rz0] = rotXZ(s1.cx, s1.cz, -s1.w * 0.38, sz, sec.ry);
          const [cxm, czm] = rotXZ(mx, mz, 0, sz, sec.ry);
          addStrut(buckets.metallic, lx0, dropY, lz0, cxm, yMid + 0.08, czm, 0.16, mat.hex);
          addStrut(buckets.metallic, rx0, dropY, rz0, cxm, yMid + 0.08, czm, 0.16, mat.hex);
        }
      } else {
        const spanW = sec.w * (1.32 + 0.18 * scale);
        const galD = Math.max(0.95, sec.d * 0.32 * scale);
        buckets.metallic.box(spanW, bridgeH * 0.24, galD + 0.18, mat.hex, sec.cx, yMid, sec.cz, sec.ry);
        buckets.glass.box(spanW * 0.96, bridgeH * 0.52, galD * 0.86, CYBER_SUMER_MATERIALS.smoked_obsidian_glass.hex, sec.cx, yMid + bridgeH * 0.22, sec.cz, sec.ry);
        buckets.metallic.box(spanW + 0.14, bridgeH * 0.20, galD + 0.22, trim.hex, sec.cx, yMid + bridgeH * 0.74, sec.cz, sec.ry);
        buckets.emissive.box(spanW * 0.92, bridgeH * 0.24, galD * 0.92, sec.emissiveHex, sec.cx, yMid + bridgeH * 0.36, sec.cz, sec.ry);
        const dropY = Math.max(sec.y0 + 0.2, yMid - bridgeH * 1.15);
        for (const side of [-1, 1]) {
          const [ax, az] = rotXZ(sec.cx, sec.cz, side * sec.w * 0.44, 0, sec.ry);
          const [bx, bz] = rotXZ(sec.cx, sec.cz, side * spanW * 0.46, 0, sec.ry);
          addStrut(buckets.metallic, ax, dropY, az, bx, yMid + 0.08, bz, 0.18, mat.hex);
        }
      }
      break;
    }
    case "buttresses": {
      const reach = Math.max(0.75, Math.min(sec.w, sec.d) * 0.25) * scale;
      const bw = Math.max(0.30, Math.min(sec.w, sec.d) * 0.10) * scale;
      const yTop = sec.y0 + sec.h * 0.90;
      const yBase = Math.max(0, sec.y0 - Math.min(1.6, sec.h * 0.22));
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const [ox, oz] = rotXZ(sec.cx, sec.cz, sx * (sec.w * 0.5 + reach), sz * (sec.d * 0.5 + reach), sec.ry);
          const [ix, iz] = rotXZ(sec.cx, sec.cz, sx * (sec.topW * 0.48), sz * (sec.topD * 0.48), sec.ry);
          const pierH = Math.max(0.75, (yTop - yBase) * 0.44);
          tBuf.box(bw * 1.5, pierH, bw * 1.5, trim.hex, ox, yBase, oz, sec.ry);
          addStrut(mBuf, ox, yBase + pierH * 0.84, oz, ix, yTop, iz, bw * 1.15, mat.hex);
          addStrut(tBuf, ox, yBase + pierH * 0.38, oz, ix, yBase + (yTop - yBase) * 0.58, iz, bw * 0.82, trim.dark);
          addOcta(buckets.metallic, bw * 0.78, CYBER_SUMER_MATERIALS.burnished_bronze.hex, ox, yBase + pierH + bw * 0.68, oz, 0.85, 1.45, 0.85);
        }
      }
      break;
    }
    case "cantilever_balcony": {
      const yDeck = sec.y0 + sec.h * 0.68;
      const over = Math.max(0.60, Math.min(sec.w, sec.d) * 0.18) * scale;
      const bw = sec.w * (1 - (1 - sec.taper) * 0.68) + over * 2;
      const bd = sec.d * (1 - (1 - sec.taper) * 0.68) + over * 2;
      tBuf.box(bw, 0.22, bd, trim.highlight, sec.cx, yDeck, sec.cz, sec.ry);
      for (const sz of [-1, 1]) {
        const [rx0, rz0] = rotXZ(sec.cx, sec.cz, 0, sz * bd * 0.48, sec.ry);
        buckets.metallic.box(bw + 0.06, 0.28, 0.10, mat.hex, rx0, yDeck + 0.22, rz0, sec.ry);
      }
      for (const sx of [-1, 1]) {
        const [rx0, rz0] = rotXZ(sec.cx, sec.cz, sx * bw * 0.48, 0, sec.ry);
        buckets.metallic.box(0.10, 0.28, bd + 0.06, mat.hex, rx0, yDeck + 0.22, rz0, sec.ry);
      }
      buckets.emissive.box(bw - 0.10, 0.10, bd - 0.10, sec.emissiveHex, sec.cx, yDeck - 0.07, sec.cz, sec.ry);
      const dropY = Math.max(sec.y0 + 0.15, yDeck - over * 1.15);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const [ix, iz] = rotXZ(sec.cx, sec.cz, sx * (sec.w * 0.42), sz * (sec.d * 0.42), sec.ry);
          const [ox, oz] = rotXZ(sec.cx, sec.cz, sx * (bw * 0.46), sz * (bd * 0.46), sec.ry);
          addStrut(buckets.metallic, ix, dropY, iz, ox, yDeck + 0.04, oz, 0.12, mat.hex);
        }
      }
      break;
    }
    case "corner_turrets": {
      const r = Math.max(0.34, Math.min(sec.w, sec.d) * 0.115) * scale;
      const th = Math.max(1.9, sec.h * 0.86);
      const yBase = sec.y0 + sec.h * 0.22;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const [tx, tz] = rotXZ(sec.cx, sec.cz, sx * (sec.topW * 0.50 + r * 0.24), sz * (sec.topD * 0.50 + r * 0.24), sec.ry);
          tBuf.cyl(r * 1.02, r * 0.34, r * 1.15, 8, trim.dark, tx, yBase - r * 1.12, tz);
          pickBucket(buckets, sec.primaryMat).cyl(r * 0.92, r, th, 8, sec.primaryMat.hex, tx, yBase, tz);
          buckets.metallic.cyl(r * 1.14, r * 0.98, 0.20, 8, mat.hex, tx, yBase + th - 0.08, tz);
          buckets.emissive.cyl(r * 0.96, r * 0.96, 0.28, 8, sec.emissiveHex, tx, yBase + th * 0.72, tz);
          buckets.metallic.cone(r * 1.08, r * 2.35, 8, mat.hex, tx, yBase + th + 0.08, tz);
          addOcta(buckets.emissive, r * 0.28, sec.emissiveHex, tx, yBase + th + r * 2.52, tz, 0.9, 1.4, 0.9, 0, emAo);
        }
      }
      break;
    }
    case "hanging_garden": {
      const yDeck = sec.y1;
      const padW = sec.topW + 0.68 * scale;
      const padD = sec.topD + 0.68 * scale;
      buckets.solid.box(padW, 0.26, padD, trim.highlight, sec.cx, yDeck - 0.04, sec.cz, sec.ry);
      buckets.solid.box(padW - 0.26, 0.14, padD - 0.26, PALETTE.leafDark, sec.cx, yDeck + 0.20, sec.cz, sec.ry);
      const edgeOffsets: Array<[number, number]> = [
        [-padW * 0.42, padD * 0.42], [-padW * 0.14, padD * 0.44], [padW * 0.14, padD * 0.44], [padW * 0.42, padD * 0.42],
        [-padW * 0.42, -padD * 0.42], [-padW * 0.14, -padD * 0.44], [padW * 0.14, -padD * 0.44], [padW * 0.42, -padD * 0.42],
        [padW * 0.44, -padD * 0.16], [padW * 0.44, padD * 0.16], [-padW * 0.44, -padD * 0.16], [-padW * 0.44, padD * 0.16],
      ];
      edgeOffsets.forEach(([lx, lz], k) => {
        const [wx, wz] = rotXZ(sec.cx, sec.cz, lx, lz, sec.ry);
        const foliageR = (0.40 + (k % 3) * 0.09) * scale;
        buckets.solid.box(foliageR * 1.35, 0.28, foliageR * 1.35, PALETTE.stoneLight, wx, yDeck + 0.18, wz, sec.ry);
        addOcta(buckets.solid, foliageR, k % 2 === 0 ? PALETTE.leafDark : PALETTE.leafMid, wx, yDeck + 0.64, wz, 1.32, 1.05, 1.32, k * 0.6);
        addOcta(buckets.solid, foliageR * 0.78, PALETTE.leafLight, wx, yDeck + 1.02, wz, 1.22, 0.98, 1.22, k * 1.1);
        if (k % 3 === 0) {
          buckets.solid.box(0.09, 1.05, 0.09, CYBER_SUMER_MATERIALS.cedar_lattice.hex, wx, yDeck + 0.18, wz);
        }
      });
      buckets.emissive.box(padW - 0.08, 0.09, padD - 0.08, 0xffd07a, sec.cx, yDeck + 0.05, sec.cz, sec.ry);
      break;
    }
    case "water_cascade": {
      const fallW = Math.max(0.68, sec.topW * 0.28) * scale;
      const [topX, topZ] = rotXZ(sec.cx, sec.cz, 0, sec.topD * 0.50 + 0.14, sec.ry);
      const [botX, botZ] = rotXZ(sec.cx, sec.cz, 0, sec.d * 0.50 + 0.26, sec.ry);
      buckets.glazed.box(fallW + 0.42, 0.34, 0.52, CYBER_SUMER_MATERIALS.glazed_lapis.hex, topX, sec.y1 - 0.24, topZ, sec.ry);
      const midX = (topX + botX) * 0.5;
      const midZ = (topZ + botZ) * 0.5;
      const runZ = Math.hypot(botX - topX, botZ - topZ);
      const slopeLen = Math.hypot(sec.h, runZ);
      const pitch = -Math.atan2(runZ, sec.h);
      centeredBox(buckets.glass, fallW, slopeLen, 0.18, WATER_TURQUOISE, midX, sec.y0 + sec.h * 0.5, midZ, pitch, sec.ry, 0);
      const [foamX, foamZ] = rotXZ(midX, midZ, 0, 0.08, sec.ry);
      centeredBox(buckets.emissive, fallW * 0.50, slopeLen * 0.94, 0.08, WATER_FOAM, foamX, sec.y0 + sec.h * 0.5, foamZ, pitch, sec.ry, 0, emAo);
      buckets.glazed.box(fallW + 0.68, 0.38, 0.84, CYBER_SUMER_MATERIALS.glazed_lapis.hex, botX, sec.y0, botZ, sec.ry);
      buckets.glass.box(fallW + 0.38, 0.18, 0.58, WATER_TURQUOISE, botX, sec.y0 + 0.26, botZ, sec.ry);
      break;
    }
    case "wind_catcher": {
      const towerW = Math.max(0.48, Math.min(sec.topW, sec.topD) * 0.20) * scale;
      const towerH = Math.max(1.8, Math.min(4.2, sec.h * 0.56)) * scale;
      for (const [lx, lz] of [[-sec.topW * 0.34, -sec.topD * 0.34], [sec.topW * 0.34, -sec.topD * 0.34]] as const) {
        const [wx, wz] = rotXZ(sec.cx, sec.cz, lx, lz, sec.ry);
        pickBucket(buckets, sec.primaryMat).box(towerW, towerH, towerW, sec.primaryMat.hex, wx, sec.y1 - 0.15, wz, sec.ry);
        for (const k of [0.58, 0.72, 0.86]) {
          buckets.solid.box(towerW + 0.12, 0.09, towerW + 0.12, CYBER_SUMER_MATERIALS.cedar_lattice.hex, wx, sec.y1 - 0.15 + towerH * k, wz, sec.ry);
        }
        buckets.metallic.box(towerW + 0.24, 0.18, towerW + 0.24, mat.hex, wx, sec.y1 - 0.15 + towerH, wz, sec.ry);
        buckets.metallic.hipRoof(towerW + 0.30, 0.42, towerW + 0.30, towerW * 0.35, towerW * 0.35, mat.highlight, wx, sec.y1 + towerH, wz, sec.ry);
      }
      break;
    }
    case "astronomical_dome": {
      const host = idx >= sections.length - 2 ? topSec : sec;
      const r = Math.max(1.05, Math.min(host.topW, host.topD) * 0.48) * scale;
      const drumH = r * 0.78;
      const yBase = host.y1;
      tBuf.cyl(r * 0.96, r * 1.06, drumH, 8, trim.hex, host.cx, yBase, host.cz);
      buckets.emissive.cyl(r * 1.00, r * 1.00, drumH * 0.38, 8, sec.emissiveHex, host.cx, yBase + drumH * 0.32, host.cz);
      buckets.metallic.cyl(r * 1.16, r * 1.06, 0.22, 8, CYBER_SUMER_MATERIALS.burnished_bronze.hex, host.cx, yBase + drumH - 0.06, host.cz);
      buckets.glass.dome(r * 0.98, 10, mat.hex, host.cx, yBase + drumH + 0.08, host.cz, 1.02);
      // Bold intersecting bronze meridian dome ribs + tilted celestial armillary halo
      for (let k = 0; k < 3; k++) {
        centeredBox(buckets.metallic, r * 0.14, r * 1.24, r * 2.12, CYBER_SUMER_MATERIALS.burnished_bronze.hex, host.cx, yBase + drumH + r * 0.52, host.cz, 0, host.ry + (k * Math.PI) / 3, 0);
      }
      const ringG = new THREE.TorusGeometry(r * 1.34, Math.max(0.08, r * 0.075), 6, 16);
      buckets.metallic.addGeometry(ringG, CYBER_SUMER_MATERIALS.burnished_bronze.hex, {
        x: host.cx,
        y: yBase + drumH + r * 0.62,
        z: host.cz,
        rx: 0.44,
        ry: host.ry + 0.35,
      });
      ringG.dispose();
      buckets.metallic.cyl(0.06, 0.12, r * 0.92, 6, CYBER_SUMER_MATERIALS.burnished_bronze.hex, host.cx, yBase + drumH + r * 0.98, host.cz);
      addOcta(buckets.emissive, r * 0.26, 0xffe494, host.cx, yBase + drumH + r * 1.94, host.cz, 0.9, 1.4, 0.9, 0, emAo);
      break;
    }
    case "obelisk_spire": {
      const host = idx >= sections.length - 2 ? topSec : sec;
      const targets =
        plan === "twin_tower" && host.shafts.length >= 2
          ? host.shafts.map((s) => ({ cx: s.cx, cz: s.cz, span: Math.min(s.w, s.d) * host.taper }))
          : [{ cx: host.cx, cz: host.cz, span: Math.min(host.topW, host.topD) }];
      const spireH = Math.max(3.4, Math.min(11.5, host.h * 1.32)) * scale;
      for (const t of targets) {
        const baseW = Math.max(0.58, t.span * 0.46);
        tBuf.box(baseW * 1.38, 0.52, baseW * 1.38, trim.hex, t.cx, host.y1, t.cz, host.ry);
        addTaperedBox(buckets.metallic, baseW, spireH * 0.78, baseW, 0.22, mat.hex, t.cx, host.y1 + 0.48, t.cz, host.ry);
        for (const frac of [0.28, 0.56]) {
          const ringW = baseW * (1 - 0.78 * frac) + 0.16;
          buckets.metallic.box(ringW, 0.18, ringW, CYBER_SUMER_MATERIALS.burnished_bronze.hex, t.cx, host.y1 + 0.48 + spireH * 0.78 * frac, t.cz, host.ry);
        }
        const tipY = host.y1 + 0.48 + spireH * 0.78;
        buckets.metallic.cone(baseW * 0.24, spireH * 0.22, 4, CYBER_SUMER_MATERIALS.burnished_bronze.hex, t.cx, tipY, t.cz, host.ry + Math.PI * 0.25);
        addOcta(buckets.emissive, Math.max(0.20, baseW * 0.24), sec.emissiveHex, t.cx, tipY + spireH * 0.25, t.cz, 0.85, 1.55, 0.85, 0, emAo);
      }
      break;
    }
    case "bronze_beacon": {
      const host = idx >= sections.length - 2 ? topSec : sec;
      const span = Math.max(0.85, Math.min(host.topW, host.topD) * 0.56) * scale;
      const beaconH = Math.max(2.6, span * 1.72);
      const yBase = host.y1;
      buckets.metallic.cyl(span * 0.60, span * 0.76, 0.50, 8, CYBER_SUMER_MATERIALS.burnished_bronze.hex, host.cx, yBase, host.cz);
      for (let k = 0; k < 4; k++) {
        const a = host.ry + k * Math.PI * 0.5 + Math.PI * 0.25;
        const bx = host.cx + Math.cos(a) * span * 0.56;
        const bz = host.cz + Math.sin(a) * span * 0.56;
        const mx = host.cx + Math.cos(a) * span * 0.84;
        const mz = host.cz + Math.sin(a) * span * 0.84;
        const tx = host.cx + Math.cos(a) * span * 0.30;
        const tz = host.cz + Math.sin(a) * span * 0.30;
        addStrut(buckets.metallic, bx, yBase + 0.38, bz, mx, yBase + beaconH * 0.55, mz, 0.16, CYBER_SUMER_MATERIALS.burnished_bronze.hex);
        addStrut(buckets.metallic, mx, yBase + beaconH * 0.55, mz, tx, yBase + beaconH * 1.04, tz, 0.12, CYBER_SUMER_MATERIALS.alabaster_gold.hex);
      }
      const coreY = yBase + beaconH * 0.66;
      addOcta(buckets.emissive, span * 0.42, 0xffd56e, host.cx, coreY, host.cz, 0.85, 1.55, 0.85, 0, emAo);
      const haloG = new THREE.TorusGeometry(span * 0.62, Math.max(0.065, span * 0.075), 6, 12);
      buckets.emissive.addGeometry(haloG, sec.emissiveHex, { x: host.cx, y: coreY, z: host.cz, rx: Math.PI * 0.5 }, emAo);
      haloG.dispose();
      break;
    }
  }
}

function buildCeremonialPlinth(
  buckets: PBRBuckets,
  w: number,
  d: number,
  plinthH: number,
  trim: CyberSumerMaterialSpec,
  accent: CyberSumerMaterialSpec,
  emissiveHex: number,
): void {
  const step1H = plinthH * 0.52;
  const step2H = plinthH - step1H;
  buckets.solid.box(w + 1.15, step1H, d + 1.15, trim.dark, 0, 0, 0);
  buckets.solid.box(w + 0.62, step2H, d + 0.62, trim.hex, 0, step1H, 0);
  pickBucket(buckets, accent).box(w + 0.70, 0.10, d + 0.70, accent.hex, 0, plinthH - 0.08, 0);
  const stepW = Math.max(1.4, w * 0.42);
  for (const sz of [-1, 1]) {
    buckets.solid.box(stepW, step1H * 0.92, 0.52, trim.highlight, 0, 0, sz * (d * 0.5 + 0.62));
    for (const sx of [-1, 1]) {
      const bx = sx * (stepW * 0.54);
      const bz = sz * (d * 0.5 + 0.48);
      buckets.metallic.box(0.26, plinthH * 0.92, 0.26, accent.hex, bx, step1H, bz);
      addOcta(buckets.emissive, 0.13, emissiveHex, bx, step1H + plinthH * 1.04, bz, 0.9, 1.35, 0.9);
    }
  }
}

function compileDeclarativeSpec(spec: BlueprintSpec): CompiledBlueprintGeometry {
  const buckets: PBRBuckets = {
    solid: new MeshComposer(),
    metallic: new MeshComposer(),
    glazed: new MeshComposer(),
    emissive: new MeshComposer(),
    glass: new MeshComposer(),
  };
  const customColors = spec.customColors;

  const tier = clamp(Math.round(spec.tier || 4), 1, 6);
  const rawBaseW = clamp(spec.baseWidth || 22, 10, 60);
  const rawBaseD = clamp(spec.baseDepth || 22, 10, 60);
  const baseW = clamp(rawBaseW * METERS_TO_WORLD_FOOTPRINT, 4.4, 15.2);
  const baseD = clamp(rawBaseD * METERS_TO_WORLD_FOOTPRINT, 4.4, 15.2);

  const rawSections: BlueprintSection[] =
    Array.isArray(spec.sections) && spec.sections.length > 0
      ? spec.sections.slice(0, 12)
      : [
          {
            widthRatio: 1,
            depthRatio: 1,
            height: 16,
            facade: "colonnade_arcade",
            windowPattern: "grand_arch_bays",
            materialPrimary: "travertine",
            materialTrim: "sandstone_ashlar",
            materialAccent: "burnished_bronze",
          },
          {
            widthRatio: 0.78,
            depthRatio: 0.78,
            height: 16,
            facade: "fluted_ribs",
            windowPattern: "amber_lanterns",
            materialPrimary: "travertine",
            materialTrim: "burnished_bronze",
            materialAccent: "glazed_lapis",
          },
          {
            widthRatio: 0.56,
            depthRatio: 0.56,
            height: 12,
            facade: "carved_relief",
            windowPattern: "observatory_oculus",
            materialPrimary: "alabaster_gold",
            materialTrim: "burnished_bronze",
            materialAccent: "verdigris_copper",
          },
        ];

  const firstSec = rawSections[0]!;
  const plinthH = clamp(0.62 + tier * 0.14, 0.72, 1.48);
  const firstTrim = getMat(firstSec.materialTrim, "sandstone_ashlar", customColors);
  const firstAccent = getMat(firstSec.materialAccent, "burnished_bronze", customColors);
  const firstEmissive = parseHexColor(
    firstSec.emissiveColor ?? customColors?.emissive,
    WINDOW_DEFAULT_EMISSIVE[firstSec.windowPattern] ?? 0xffbc57,
  );

  buildCeremonialPlinth(
    buckets,
    baseW * clamp(firstSec.widthRatio || 1, 0.35, 1.15),
    baseD * clamp(firstSec.depthRatio || 1, 0.35, 1.15),
    plinthH,
    firstTrim,
    firstAccent,
    firstEmissive,
  );

  const compiledSections: CompiledSectionMeta[] = [];
  let curY = plinthH;
  let accumYaw = 0;

  for (let i = 0; i < rawSections.length; i++) {
    const s = rawSections[i]!;
    const wRatio = clamp(s.widthRatio ?? 1 - i * 0.08, 0.22, 1.15);
    const dRatio = clamp(s.depthRatio ?? 1 - i * 0.08, 0.22, 1.15);
    const hMeters = clamp(s.height ?? 14, 3, 48);
    const h = hMeters * METERS_TO_WORLD_HEIGHT;
    const w = Math.max(1.3, baseW * wRatio);
    const d = Math.max(1.3, baseD * dRatio);
    const cx = clamp((s.offsetX ?? 0) * METERS_TO_WORLD_FOOTPRINT, -baseW * 0.32, baseW * 0.32);
    const cz = clamp((s.offsetZ ?? 0) * METERS_TO_WORLD_FOOTPRINT, -baseD * 0.32, baseD * 0.32);
    accumYaw += (clamp(s.twistDeg ?? 0, -45, 45) * Math.PI) / 180;
    const taper = clamp(s.taperTop ?? 0.96, 0.45, 1.05);

    const primaryMat = getMat(s.materialPrimary, "travertine", customColors);
    const trimMat = getMat(s.materialTrim, "sandstone_ashlar", customColors);
    const accentMat = getMat(s.materialAccent, "burnished_bronze", customColors);
    const emissiveHex = parseHexColor(
      s.emissiveColor ?? customColors?.emissive,
      WINDOW_DEFAULT_EMISSIVE[s.windowPattern] ?? 0xffbc57,
    );

    const sectionY0 = i === 0 ? curY : curY - 0.04;
    const sectionH = i === 0 ? h : h + 0.04;

    const { facades, shafts } = buildPlanSection(
      buckets,
      spec.plan ?? "rect",
      w,
      sectionH,
      d,
      taper,
      cx,
      sectionY0,
      cz,
      accumYaw,
      primaryMat,
      trimMat,
      accentMat,
      i,
    );

    for (const f of facades) {
      applyFacadeStyle(buckets, f, s.facade ?? "fluted_ribs", primaryMat, trimMat, accentMat);
      applyWindowPattern(buckets, f, s.windowPattern ?? "amber_lanterns", emissiveHex, trimMat, i);
    }

    if (i > 0 && i === rawSections.length - 1) {
      pickBucket(buckets, accentMat).box(Math.max(0.8, w * taper * 0.72), 0.18, Math.max(0.8, d * taper * 0.72), accentMat.hex, cx, curY + h, cz, accumYaw);
    }

    const effTaper = spec.plan === "battered_ziggurat" ? Math.min(taper, 0.84) : taper;
    compiledSections.push({
      index: i,
      y0: curY,
      y1: curY + h,
      h,
      cx,
      cz,
      w,
      d,
      topW: w * effTaper,
      topD: d * effTaper,
      ry: accumYaw,
      taper: effTaper,
      primaryMat,
      trimMat,
      accentMat,
      emissiveHex,
      shafts,
      facades,
    });

    curY += h;
  }

  const apps = Array.isArray(spec.appendages) ? spec.appendages.slice(0, 10) : [];
  for (const app of apps) {
    applyAppendage(buckets, app, compiledSections, spec.plan ?? "rect", customColors);
  }

  return finalizeCompiledGeometries(buckets, rawSections.length + apps.length, false, "sections");
}

// ---------------------------------------------------------------- Hardened Sandboxed ArchCode Interpreter (1:1 Python Parity)

interface ArchFnVal {
  __fn: true;
  params: Array<{ name: string; defaultExpr?: ExprNode }>;
  body: StmtNode[];
  exprBody?: ExprNode;
  closure: Env;
}

type ArchVal = number | string | boolean | null | ArchVal[] | { [key: string]: ArchVal } | ArchFnVal;

function isArchFn(v: ArchVal | undefined): v is ArchFnVal {
  return Boolean(v && typeof v === "object" && !Array.isArray(v) && (v as ArchFnVal).__fn === true);
}

interface Env {
  vars: Map<string, ArchVal>;
  parent?: Env;
}

type TokenKind = "NUMBER" | "STRING" | "IDENT" | "OP" | "PUNC" | "NEWLINE" | "INDENT" | "DEDENT" | "EOF";

interface Token {
  kind: TokenKind;
  value: string;
  line: number;
}

type ExprNode =
  | { kind: "num"; v: number }
  | { kind: "str"; v: string }
  | { kind: "bool"; v: boolean }
  | { kind: "none" }
  | { kind: "ident"; name: string }
  | { kind: "list"; items: ExprNode[] }
  | { kind: "listcomp"; elt: ExprNode; targets: string[]; iter: ExprNode; cond?: ExprNode }
  | { kind: "dict"; entries: Array<[ExprNode, ExprNode]> }
  | { kind: "lambda"; params: Array<{ name: string; defaultExpr?: ExprNode }>; body: ExprNode }
  | { kind: "unary"; op: string; arg: ExprNode }
  | { kind: "bin"; op: string; left: ExprNode; right: ExprNode }
  | { kind: "ternary"; cond: ExprNode; thenExpr: ExprNode; elseExpr: ExprNode }
  | { kind: "index"; obj: ExprNode; idx: ExprNode }
  | { kind: "slice"; obj: ExprNode; lo?: ExprNode; hi?: ExprNode }
  | { kind: "call"; callee: string; posArgs: ExprNode[]; kwArgs: Array<[string, ExprNode]> };

type StmtNode =
  | { kind: "expr"; expr: ExprNode }
  | { kind: "assign"; targets: string[]; op: string; expr: ExprNode }
  | { kind: "for"; targets: string[]; iter: ExprNode; body: StmtNode[] }
  | { kind: "if"; branches: Array<{ cond: ExprNode; body: StmtNode[] }>; elseBody?: StmtNode[] }
  | { kind: "def"; name: string; params: Array<{ name: string; defaultExpr?: ExprNode }>; body: StmtNode[] }
  | { kind: "return"; expr?: ExprNode }
  | { kind: "break" }
  | { kind: "continue" }
  | { kind: "pass" };

const ARCH_KEYWORDS = new Set([
  "for", "in", "if", "elif", "else", "while", "def", "return", "break", "continue", "pass",
  "and", "or", "not", "True", "False", "None", "lambda", "import", "from", "class", "try", "with", "global",
]);

function tokenizeArchCode(code: string): Token[] {
  const tokens: Token[] = [];
  const indentStack: number[] = [0];
  const lines = code.replace(/\r\n/g, "\n").split("\n");
  let parenDepth = 0;

  for (let li = 0; li < lines.length; li++) {
    const raw = lines[li]!;
    const lineNo = li + 1;
    let i = 0;
    let indent = 0;
    while (i < raw.length && (raw[i] === " " || raw[i] === "\t")) {
      indent += raw[i] === "\t" ? 4 : 1;
      i++;
    }
    if (i >= raw.length || raw[i] === "#") continue;

    if (parenDepth === 0) {
      const top = indentStack[indentStack.length - 1]!;
      if (indent > top) {
        indentStack.push(indent);
        tokens.push({ kind: "INDENT", value: "", line: lineNo });
      } else {
        while (indent < indentStack[indentStack.length - 1]!) {
          indentStack.pop();
          tokens.push({ kind: "DEDENT", value: "", line: lineNo });
        }
      }
    }

    while (i < raw.length) {
      const ch = raw[i]!;
      if (ch === " " || ch === "\t") {
        i++;
        continue;
      }
      if (ch === "#") break;

      if (ch === '"' || ch === "'") {
        const quote = ch;
        i++;
        let s = "";
        while (i < raw.length && raw[i] !== quote) {
          if (raw[i] === "\\" && i + 1 < raw.length) {
            i++;
            s += raw[i] === "n" ? "\n" : raw[i] === "t" ? "\t" : raw[i]!;
          } else {
            s += raw[i]!;
          }
          if (s.length > ARCH_BUDGETS.MAX_STR_LEN) {
            throw new Error(`Line ${lineNo}: string literal exceeds max length (${ARCH_BUDGETS.MAX_STR_LEN}).`);
          }
          i++;
        }
        i++;
        tokens.push({ kind: "STRING", value: s, line: lineNo });
        continue;
      }

      if ((ch >= "0" && ch <= "9") || (ch === "." && i + 1 < raw.length && raw[i + 1]! >= "0" && raw[i + 1]! <= "9")) {
        const start = i;
        while (i < raw.length && ((raw[i]! >= "0" && raw[i]! <= "9") || raw[i] === ".")) i++;
        if (i < raw.length && (raw[i] === "e" || raw[i] === "E")) {
          i++;
          if (i < raw.length && (raw[i] === "+" || raw[i] === "-")) i++;
          while (i < raw.length && raw[i]! >= "0" && raw[i]! <= "9") i++;
        }
        tokens.push({ kind: "NUMBER", value: raw.slice(start, i), line: lineNo });
        continue;
      }

      if ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_") {
        const start = i;
        while (
          i < raw.length &&
          ((raw[i]! >= "a" && raw[i]! <= "z") ||
            (raw[i]! >= "A" && raw[i]! <= "Z") ||
            (raw[i]! >= "0" && raw[i]! <= "9") ||
            raw[i] === "_")
        ) {
          i++;
        }
        tokens.push({ kind: "IDENT", value: raw.slice(start, i), line: lineNo });
        continue;
      }

      const two = raw.slice(i, i + 2);
      if (two === "<<" || two === ">>") {
        throw new Error(`Line ${lineNo}: bit-shift operator '${two}' is disallowed in ArchCode sandbox.`);
      }
      if (["==", "!=", "<=", ">=", "**", "//", "+=", "-=", "*=", "/="].includes(two)) {
        tokens.push({ kind: "OP", value: two, line: lineNo });
        i += 2;
        continue;
      }

      if ("()[]{}:,.".includes(ch)) {
        if (ch === ".") {
          throw new Error(`Line ${lineNo}: attribute access '.' is disallowed in ArchCode sandbox.`);
        }
        if ("([{".includes(ch)) parenDepth++;
        else if (")]}".includes(ch)) parenDepth = Math.max(0, parenDepth - 1);
        tokens.push({ kind: "PUNC", value: ch, line: lineNo });
        i++;
        continue;
      }
      if ("+-*/%<>=!".includes(ch)) {
        tokens.push({ kind: "OP", value: ch, line: lineNo });
        i++;
        continue;
      }
      if (ch === ";") {
        tokens.push({ kind: "NEWLINE", value: ";", line: lineNo });
        i++;
        continue;
      }

      throw new Error(`Line ${lineNo}: unexpected character '${ch}'`);
    }

    if (parenDepth === 0) {
      tokens.push({ kind: "NEWLINE", value: "\n", line: lineNo });
    }
  }

  while (indentStack.length > 1) {
    indentStack.pop();
    tokens.push({ kind: "DEDENT", value: "", line: lines.length });
  }
  tokens.push({ kind: "EOF", value: "", line: lines.length });
  return tokens;
}

class ArchCodeParser {
  private pos = 0;
  constructor(private readonly tokens: Token[]) {}

  private peek(offset = 0): Token {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)]!;
  }
  private next(): Token {
    const t = this.peek();
    if (this.pos < this.tokens.length - 1) this.pos++;
    return t;
  }
  private expect(kind: TokenKind, value?: string): Token {
    const t = this.peek();
    if (t.kind !== kind || (value !== undefined && t.value !== value)) {
      throw new Error(`Line ${t.line}: expected ${value ?? kind}, got '${t.value || t.kind}'`);
    }
    return this.next();
  }
  private skipNewlines(): void {
    while (this.peek().kind === "NEWLINE") this.next();
  }

  parseProgram(): StmtNode[] {
    const stmts: StmtNode[] = [];
    this.skipNewlines();
    while (this.peek().kind !== "EOF") {
      stmts.push(this.parseStmt());
      this.skipNewlines();
    }
    return stmts;
  }

  private parseBlock(): StmtNode[] {
    this.expect("PUNC", ":");
    if (this.peek().kind !== "NEWLINE") {
      return [this.parseStmt()];
    }
    this.skipNewlines();
    this.expect("INDENT");
    const stmts: StmtNode[] = [];
    this.skipNewlines();
    while (this.peek().kind !== "DEDENT" && this.peek().kind !== "EOF") {
      stmts.push(this.parseStmt());
      this.skipNewlines();
    }
    if (this.peek().kind === "DEDENT") this.next();
    return stmts;
  }

  private parseStmt(): StmtNode {
    const t = this.peek();
    if (t.kind === "IDENT") {
      if (["while", "import", "from", "class", "try", "with", "global"].includes(t.value)) {
        throw new Error(`Line ${t.line}: disallowed statement '${t.value}' in ArchCode sandbox.`);
      }
      if (t.value === "pass") {
        this.next();
        return { kind: "pass" };
      }
      if (t.value === "break") {
        this.next();
        return { kind: "break" };
      }
      if (t.value === "continue") {
        this.next();
        return { kind: "continue" };
      }
      if (t.value === "return") {
        this.next();
        if (this.peek().kind === "NEWLINE" || this.peek().kind === "DEDENT" || this.peek().kind === "EOF") {
          return { kind: "return" };
        }
        return { kind: "return", expr: this.parseExpr() };
      }
      if (t.value === "for") {
        this.next();
        const targets: string[] = [this.expect("IDENT").value];
        while (this.peek().kind === "PUNC" && this.peek().value === ",") {
          this.next();
          targets.push(this.expect("IDENT").value);
        }
        this.expect("IDENT", "in");
        const iter = this.parseExpr();
        const body = this.parseBlock();
        return { kind: "for", targets, iter, body };
      }
      if (t.value === "if") {
        this.next();
        const branches: Array<{ cond: ExprNode; body: StmtNode[] }> = [];
        const cond0 = this.parseExpr();
        branches.push({ cond: cond0, body: this.parseBlock() });
        this.skipNewlines();
        while (this.peek().kind === "IDENT" && this.peek().value === "elif") {
          this.next();
          const c = this.parseExpr();
          branches.push({ cond: c, body: this.parseBlock() });
          this.skipNewlines();
        }
        let elseBody: StmtNode[] | undefined;
        if (this.peek().kind === "IDENT" && this.peek().value === "else") {
          this.next();
          elseBody = this.parseBlock();
        }
        return { kind: "if", branches, elseBody };
      }
      if (t.value === "def") {
        this.next();
        const name = this.expect("IDENT").value;
        if (name.startsWith("_")) throw new Error(`Line ${t.line}: underscore-prefixed function '${name}' is forbidden.`);
        this.expect("PUNC", "(");
        const params: Array<{ name: string; defaultExpr?: ExprNode }> = [];
        while (!(this.peek().kind === "PUNC" && this.peek().value === ")")) {
          const pName = this.expect("IDENT").value;
          if (pName.startsWith("_")) throw new Error(`Line ${t.line}: underscore-prefixed parameter '${pName}' is forbidden.`);
          let defaultExpr: ExprNode | undefined;
          if (this.peek().kind === "OP" && this.peek().value === "=") {
            this.next();
            defaultExpr = this.parseSingleExpr();
          }
          params.push({ name: pName, defaultExpr });
          if (this.peek().kind === "PUNC" && this.peek().value === ",") this.next();
          else break;
        }
        this.expect("PUNC", ")");
        const body = this.parseBlock();
        return { kind: "def", name, params, body };
      }

      if (!ARCH_KEYWORDS.has(t.value)) {
        const saved = this.pos;
        const targets: string[] = [this.next().value];
        while (this.peek().kind === "PUNC" && this.peek().value === ",") {
          this.next();
          if (this.peek().kind === "IDENT" && !ARCH_KEYWORDS.has(this.peek().value)) {
            targets.push(this.next().value);
          } else {
            this.pos = saved;
            break;
          }
        }
        if (this.pos !== saved && this.peek().kind === "OP" && ["=", "+=", "-=", "*=", "/="].includes(this.peek().value)) {
          const op = this.next().value;
          for (const tgt of targets) {
            if (tgt.startsWith("_")) throw new Error(`Line ${t.line}: underscore-prefixed variable '${tgt}' is forbidden.`);
          }
          const expr = this.parseExpr();
          return { kind: "assign", targets, op, expr };
        }
        this.pos = saved;
      }
    }

    return { kind: "expr", expr: this.parseExpr() };
  }

  private parseExpr(): ExprNode {
    const first = this.parseSingleExpr();
    if (this.peek().kind === "PUNC" && this.peek().value === ",") {
      const items: ExprNode[] = [first];
      while (this.peek().kind === "PUNC" && this.peek().value === ",") {
        this.next();
        if (this.peek().kind === "NEWLINE" || this.peek().kind === "EOF" || this.peek().kind === "DEDENT") break;
        items.push(this.parseSingleExpr());
      }
      return { kind: "list", items };
    }
    return first;
  }

  private parseSingleExpr(): ExprNode {
    if (this.peek().kind === "IDENT" && this.peek().value === "lambda") {
      const lt = this.next();
      const params: Array<{ name: string; defaultExpr?: ExprNode }> = [];
      while (!(this.peek().kind === "PUNC" && this.peek().value === ":")) {
        const pName = this.expect("IDENT").value;
        if (pName.startsWith("_")) throw new Error(`Line ${lt.line}: forbidden lambda parameter '${pName}'.`);
        let defaultExpr: ExprNode | undefined;
        if (this.peek().kind === "OP" && this.peek().value === "=") {
          this.next();
          defaultExpr = this.parseOr();
        }
        params.push({ name: pName, defaultExpr });
        if (this.peek().kind === "PUNC" && this.peek().value === ",") this.next();
        else break;
      }
      this.expect("PUNC", ":");
      const body = this.parseSingleExpr();
      return { kind: "lambda", params, body };
    }
    const first = this.parseOr();
    if (this.peek().kind === "IDENT" && this.peek().value === "if") {
      this.next();
      const cond = this.parseOr();
      this.expect("IDENT", "else");
      const elseExpr = this.parseSingleExpr();
      return { kind: "ternary", cond, thenExpr: first, elseExpr };
    }
    return first;
  }

  private parseOr(): ExprNode {
    let left = this.parseAnd();
    while (this.peek().kind === "IDENT" && this.peek().value === "or") {
      this.next();
      left = { kind: "bin", op: "or", left, right: this.parseAnd() };
    }
    return left;
  }

  private parseAnd(): ExprNode {
    let left = this.parseNot();
    while (this.peek().kind === "IDENT" && this.peek().value === "and") {
      this.next();
      left = { kind: "bin", op: "and", left, right: this.parseNot() };
    }
    return left;
  }

  private parseNot(): ExprNode {
    if (this.peek().kind === "IDENT" && this.peek().value === "not") {
      this.next();
      return { kind: "unary", op: "not", arg: this.parseNot() };
    }
    return this.parseCompare();
  }

  private parseCompare(): ExprNode {
    let left = this.parseAdd();
    while (
      (this.peek().kind === "OP" && ["<", "<=", ">", ">=", "==", "!="].includes(this.peek().value)) ||
      (this.peek().kind === "IDENT" && this.peek().value === "in") ||
      (this.peek().kind === "IDENT" && this.peek().value === "not" && this.peek(1).kind === "IDENT" && this.peek(1).value === "in")
    ) {
      let op: string;
      if (this.peek().kind === "IDENT" && this.peek().value === "not") {
        this.next();
        this.next();
        op = "not in";
      } else {
        op = this.next().value;
      }
      left = { kind: "bin", op, left, right: this.parseAdd() };
    }
    return left;
  }

  private parseAdd(): ExprNode {
    let left = this.parseMul();
    while (this.peek().kind === "OP" && (this.peek().value === "+" || this.peek().value === "-")) {
      const op = this.next().value;
      left = { kind: "bin", op, left, right: this.parseMul() };
    }
    return left;
  }

  private parseMul(): ExprNode {
    let left = this.parseUnary();
    while (this.peek().kind === "OP" && ["*", "/", "//", "%"].includes(this.peek().value)) {
      const op = this.next().value;
      left = { kind: "bin", op, left, right: this.parseUnary() };
    }
    return left;
  }

  private parseUnary(): ExprNode {
    if (this.peek().kind === "OP" && (this.peek().value === "-" || this.peek().value === "+")) {
      const op = this.next().value;
      return { kind: "unary", op, arg: this.parseUnary() };
    }
    return this.parsePow();
  }

  private parsePow(): ExprNode {
    const left = this.parsePostfix();
    if (this.peek().kind === "OP" && this.peek().value === "**") {
      this.next();
      return { kind: "bin", op: "**", left, right: this.parseUnary() };
    }
    return left;
  }

  private parsePostfix(): ExprNode {
    let expr = this.parsePrimary();
    while (this.peek().kind === "PUNC" && this.peek().value === "[") {
      this.next();
      if (this.peek().kind === "PUNC" && this.peek().value === ":") {
        this.next();
        const hi = this.peek().kind === "PUNC" && this.peek().value === "]" ? undefined : this.parseSingleExpr();
        this.expect("PUNC", "]");
        expr = { kind: "slice", obj: expr, hi };
      } else {
        const first = this.parseSingleExpr();
        if (this.peek().kind === "PUNC" && this.peek().value === ":") {
          this.next();
          const hi = this.peek().kind === "PUNC" && this.peek().value === "]" ? undefined : this.parseSingleExpr();
          this.expect("PUNC", "]");
          expr = { kind: "slice", obj: expr, lo: first, hi };
        } else {
          this.expect("PUNC", "]");
          expr = { kind: "index", obj: expr, idx: first };
        }
      }
    }
    return expr;
  }

  private parsePrimary(): ExprNode {
    const t = this.peek();
    if (t.kind === "NUMBER") {
      this.next();
      return { kind: "num", v: Number.parseFloat(t.value) };
    }
    if (t.kind === "STRING") {
      this.next();
      return { kind: "str", v: t.value };
    }
    if (t.kind === "IDENT") {
      this.next();
      if (t.value === "True") return { kind: "bool", v: true };
      if (t.value === "False") return { kind: "bool", v: false };
      if (t.value === "None") return { kind: "none" };
      if (t.value.startsWith("_")) throw new Error(`Line ${t.line}: forbidden identifier '${t.value}'.`);
      if (this.peek().kind === "PUNC" && this.peek().value === "(") {
        this.next();
        const posArgs: ExprNode[] = [];
        const kwArgs: Array<[string, ExprNode]> = [];
        while (!(this.peek().kind === "PUNC" && this.peek().value === ")")) {
          if (this.peek().kind === "IDENT" && this.peek(1).kind === "OP" && this.peek(1).value === "=") {
            const kw = this.next().value;
            this.next();
            kwArgs.push([kw, this.parseSingleExpr()]);
          } else {
            posArgs.push(this.parseSingleExpr());
          }
          if (this.peek().kind === "PUNC" && this.peek().value === ",") this.next();
          else break;
        }
        this.expect("PUNC", ")");
        return { kind: "call", callee: t.value, posArgs, kwArgs };
      }
      return { kind: "ident", name: t.value };
    }
    if (t.kind === "PUNC" && t.value === "(") {
      this.next();
      if (this.peek().kind === "PUNC" && this.peek().value === ")") {
        this.next();
        return { kind: "list", items: [] };
      }
      const first = this.parseSingleExpr();
      if (this.peek().kind === "PUNC" && this.peek().value === ",") {
        const items: ExprNode[] = [first];
        while (this.peek().kind === "PUNC" && this.peek().value === ",") {
          this.next();
          if (this.peek().kind === "PUNC" && this.peek().value === ")") break;
          items.push(this.parseSingleExpr());
        }
        this.expect("PUNC", ")");
        return { kind: "list", items };
      }
      this.expect("PUNC", ")");
      return first;
    }
    if (t.kind === "PUNC" && t.value === "[") {
      this.next();
      if (this.peek().kind === "PUNC" && this.peek().value === "]") {
        this.next();
        return { kind: "list", items: [] };
      }
      const first = this.parseSingleExpr();
      // Simple Python list comprehension `[elt for x in iter if cond]`
      if (this.peek().kind === "IDENT" && this.peek().value === "for") {
        this.next();
        const targets: string[] = [this.expect("IDENT").value];
        while (this.peek().kind === "PUNC" && this.peek().value === ",") {
          this.next();
          targets.push(this.expect("IDENT").value);
        }
        this.expect("IDENT", "in");
        const iter = this.parseOr();
        let cond: ExprNode | undefined;
        if (this.peek().kind === "IDENT" && this.peek().value === "if") {
          this.next();
          cond = this.parseOr();
        }
        this.expect("PUNC", "]");
        return { kind: "listcomp", elt: first, targets, iter, cond };
      }
      const items: ExprNode[] = [first];
      while (this.peek().kind === "PUNC" && this.peek().value === ",") {
        this.next();
        if (this.peek().kind === "PUNC" && this.peek().value === "]") break;
        items.push(this.parseSingleExpr());
      }
      this.expect("PUNC", "]");
      return { kind: "list", items };
    }
    if (t.kind === "PUNC" && t.value === "{") {
      this.next();
      const entries: Array<[ExprNode, ExprNode]> = [];
      while (!(this.peek().kind === "PUNC" && this.peek().value === "}")) {
        const k = this.parseSingleExpr();
        this.expect("PUNC", ":");
        const v = this.parseSingleExpr();
        entries.push([k, v]);
        if (this.peek().kind === "PUNC" && this.peek().value === ",") this.next();
        else break;
      }
      this.expect("PUNC", "}");
      return { kind: "dict", entries };
    }

    throw new Error(`Line ${t.line}: unexpected token '${t.value || t.kind}'`);
  }
}

class SandboxSafetyError extends Error {
  constructor(msg: string, public readonly isCap = false) {
    super(msg);
  }
}

class ControlFlowSignal {
  constructor(public readonly type: "return" | "break" | "continue", public readonly value: ArchVal = null) {}
}

/**
 * Execute safe, deterministic OpenEridu `ArchCode` directly in the browser (ZERO `eval`/`Function`)
 * with 1:1 security, spatial bounds, PBR material & kit signature parity with `openeridu/archcode.py`.
 */
export function compileArchCodeTS(code: string): ArchCodeCompileResult {
  const primitives: ArchPrimitiveOp[] = [];
  const constituentSet = new Set<string>();
  const errors: string[] = [];
  const warnings: string[] = [];
  let opsUsed = 0;
  let trianglesEst = 0;
  let capped = false;
  let callDepth = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let maxY = 0;
  let minZ = Infinity;
  let maxZ = -Infinity;

  // Spatial transform stack for Python-style `radial(count, fn, cx, cz)` / `mirror_x(fn, cx)` / `mirror_z(fn, cz)`
  const xformStack: Array<[number, number, number, number, number, number]> = [];

  const emptyResult = (err?: string): ArchCodeCompileResult => {
    if (err) errors.push(err);
    return {
      valid: false,
      primitives: [],
      opsUsed,
      trianglesEst,
      capped,
      constituentModels: Array.from(constituentSet).sort(),
      bounds: { width: 0, depth: 0, height: 0 },
      errors,
      warnings,
    };
  };

  if (!code || typeof code !== "string" || code.trim().length === 0) {
    return emptyResult();
  }
  const codeBytes = new TextEncoder().encode(code).length;
  if (codeBytes > ARCH_BUDGETS.MAX_CODE_BYTES) {
    return emptyResult(`ArchCode size (${codeBytes} bytes) exceeds max ${ARCH_BUDGETS.MAX_CODE_BYTES} bytes.`);
  }

  let ast: StmtNode[];
  try {
    ast = new ArchCodeParser(tokenizeArchCode(code)).parseProgram();
  } catch (err) {
    return emptyResult(err instanceof Error ? err.message : String(err));
  }

  const bumpOp = (n = 1): void => {
    opsUsed += n;
    if (opsUsed > ARCH_BUDGETS.MAX_OPS) {
      capped = true;
      throw new SandboxSafetyError(`Op budget exceeded (${ARCH_BUDGETS.MAX_OPS} ops).`, true);
    }
  };

  const checkNum = (v: number, label = "value"): number => {
    if (!Number.isFinite(v) || Math.abs(v) > ARCH_BUDGETS.MAX_ABS_NUM) {
      capped = true;
      throw new SandboxSafetyError(`Numeric overflow on ${label}: magnitude exceeds ${ARCH_BUDGETS.MAX_ABS_NUM}.`, false);
    }
    return v;
  };

  const asNum = (v: ArchVal | undefined, def: number): number =>
    typeof v === "number" && Number.isFinite(v) ? checkNum(v) : def;

  const asStr = (v: ArchVal | undefined, def: string): string =>
    typeof v === "string" && v.trim().length > 0 ? v.trim() : def;

  const isTruthy = (v: ArchVal): boolean => {
    if (v === null || v === false || v === 0 || v === "") return false;
    if (Array.isArray(v)) return v.length > 0;
    return true;
  };

  const resolveMatSpec = (raw: ArchVal | undefined, kw: Record<string, ArchVal>, defaultPresetOrHex = "#dccdb3"): ArchMaterialSpec => {
    const fromVal = raw ?? kw.material ?? kw.color ?? kw.primary ?? kw.frame ?? kw.stone ?? kw.planter ?? kw.foliage;
    if (fromVal && typeof fromVal === "object" && !Array.isArray(fromVal) && !isArchFn(fromVal)) {
      const md = fromVal as Record<string, ArchVal>;
      const presetKey = typeof md.preset === "string" && md.preset in CYBER_SUMER_MATERIALS ? (md.preset as CyberSumerMaterialId) : undefined;
      const presetDef = presetKey ? CYBER_SUMER_MATERIALS[presetKey] : undefined;
      const colStr = asStr(md.color, presetDef ? hexNumToString(presetDef.hex) : defaultPresetOrHex);
      const emStr = asStr(md.emissive ?? kw.emissive, "");
      const opVal = md.opacity ?? kw.opacity;
      return {
        color: hexNumToString(parseHexColor(colStr, parseHexColor(defaultPresetOrHex, 0xdccdb3))),
        roughness: clamp(asNum(md.roughness, presetDef?.roughness ?? 0.76), 0.04, 1),
        metalness: clamp(asNum(md.metalness, presetDef?.metalness ?? 0.08), 0, 1),
        ...(presetKey ? { preset: presetKey } : {}),
        ...(emStr ? { emissive: hexNumToString(parseHexColor(emStr, 0xffbc57)), emissiveIntensity: clamp(asNum(md.emissiveIntensity ?? md.emissive_intensity ?? kw.emissiveIntensity, 1.3), 0, 4) } : {}),
        ...(opVal !== undefined && asNum(opVal, 1) < 0.999 ? { opacity: clamp(asNum(opVal, 1), 0.1, 1) } : {}),
      };
    }

    const strVal = typeof fromVal === "string" && fromVal.trim().length > 0 ? fromVal.trim() : defaultPresetOrHex;
    const normalizedHex = hexNumToString(parseHexColor(strVal, parseHexColor(defaultPresetOrHex, 0xdccdb3)));
    const presetKey: CyberSumerMaterialId | undefined =
      strVal in CYBER_SUMER_MATERIALS
        ? (strVal as CyberSumerMaterialId)
        : HEX_TO_PRESET[normalizedHex];
    const presetDef = presetKey ? CYBER_SUMER_MATERIALS[presetKey] : undefined;
    const emStr = asStr(kw.emissive, "");
    const emInt = kw.emissiveIntensity ?? kw.emissive_intensity;
    const opacity = kw.opacity;

    return {
      color: normalizedHex,
      roughness: kw.roughness !== undefined ? clamp(asNum(kw.roughness, 0.76), 0.04, 1) : presetDef?.roughness ?? 0.76,
      metalness: kw.metalness !== undefined ? clamp(asNum(kw.metalness, 0.08), 0, 1) : presetDef?.metalness ?? 0.08,
      ...(presetKey ? { preset: presetKey } : {}),
      ...(emStr ? { emissive: hexNumToString(parseHexColor(emStr, 0xffbc57)), emissiveIntensity: clamp(asNum(emInt, 1.3), 0, 4) } : {}),
      ...(opacity !== undefined && asNum(opacity, 1) < 0.999 ? { opacity: clamp(asNum(opacity, 1), 0.1, 1) } : {}),
    };
  };

  const applyXform = (x: number, y: number, z: number, ry: number): [number, number, number, number] => {
    let px = x;
    let py = y;
    let pz = z;
    let outRy = ry;
    for (let i = xformStack.length - 1; i >= 0; i--) {
      const [cx, cz, cyCos, cySin, mx, mz] = xformStack[i]!;
      const dx = (px - cx) * mx;
      const dz = (pz - cz) * mz;
      px = cx + dx * cyCos + dz * cySin;
      pz = cz - dx * cySin + dz * cyCos;
      if (mx < 0) outRy = -outRy;
      if (mz < 0) outRy = Math.PI - outRy;
      outRy += Math.atan2(cySin, cyCos);
    }
    return [px, py, pz, outRy];
  };

  const emitOp = (op: ArchPrimitiveOp): void => {
    bumpOp(2);
    if (primitives.length >= ARCH_BUDGETS.MAX_PRIMITIVES) {
      capped = true;
      throw new SandboxSafetyError(`Primitive budget capped at ${ARCH_BUDGETS.MAX_PRIMITIVES} primitives.`, true);
    }
    const est = estimatePrimitiveTris(op, primitives.length > 1200);
    if (trianglesEst + est > ARCH_BUDGETS.MAX_TRIANGLES_EST) {
      capped = true;
      throw new SandboxSafetyError(`Triangle budget capped at ${ARCH_BUDGETS.MAX_TRIANGLES_EST} triangles.`, true);
    }

    const rx = op.rot?.[0] ?? 0;
    const ry = op.rot?.[1] ?? 0;
    const rz = op.rot?.[2] ?? 0;
    const [tx, ty, tz, newRy] = applyXform(op.pos[0], op.pos[1], op.pos[2], ry);

    // Strict spatial envelope (y >= 0.0 — zero negative ground loophole!)
    if (
      !Number.isFinite(tx) ||
      !Number.isFinite(ty) ||
      !Number.isFinite(tz) ||
      Math.abs(tx) > ARCH_BUDGETS.MAX_ABS_XZ_M ||
      Math.abs(tz) > ARCH_BUDGETS.MAX_ABS_XZ_M ||
      ty < ARCH_BUDGETS.MIN_Y_M ||
      ty > ARCH_BUDGETS.MAX_Y_M
    ) {
      throw new SandboxSafetyError(
        `Primitive '${op.kind}' at (${tx.toFixed(1)}, ${ty.toFixed(1)}, ${tz.toFixed(1)}) violates safe envelope (|x|,|z|<=${ARCH_BUDGETS.MAX_ABS_XZ_M}m, 0<=y<=${ARCH_BUDGETS.MAX_Y_M}m).`,
      );
    }

    op.pos = [Number(tx.toFixed(3)), Number(ty.toFixed(3)), Number(tz.toFixed(3))];
    if (Math.abs(rx) > 1e-4 || Math.abs(newRy) > 1e-4 || Math.abs(rz) > 1e-4) {
      op.rot = [Number(rx.toFixed(4)), Number(newRy.toFixed(4)), Number(rz.toFixed(4))];
    } else {
      delete op.rot;
    }

    const spanX = (op.w ?? (op.rBot ?? op.r ?? 1) * 2) * 0.5;
    const spanZ = (op.d ?? (op.rBot ?? op.r ?? 1) * 2) * 0.5;
    const hiY =
      op.kind === "sphere" || op.kind === "torus"
        ? ty + (op.r ?? 1)
        : op.kind === "loft" && op.slices && op.slices.length > 0
          ? ty + Math.max(...op.slices.map((s) => s.y))
          : op.kind === "tube_path" && op.path && op.path.length > 0
            ? ty + Math.max(...op.path.map((p) => p[1]))
            : ty + (op.h ?? 2);
    if (hiY > ARCH_BUDGETS.MAX_Y_M) {
      throw new SandboxSafetyError(`Primitive top ${hiY.toFixed(1)}m exceeds max height ${ARCH_BUDGETS.MAX_Y_M}m.`);
    }

    minX = Math.min(minX, tx - spanX);
    maxX = Math.max(maxX, tx + spanX);
    maxY = Math.max(maxY, hiY);
    minZ = Math.min(minZ, tz - spanZ);
    maxZ = Math.max(maxZ, tz + spanZ);

    primitives.push(op);
    trianglesEst += est;
  };

  const parseRot = (kw: Record<string, ArchVal>): [number, number, number] | undefined => {
    if (typeof kw.rot === "number" && Number.isFinite(kw.rot)) return [0, kw.rot, 0];
    if (Array.isArray(kw.rot) && kw.rot.length >= 3) {
      return [asNum(kw.rot[0], 0), asNum(kw.rot[1], 0), asNum(kw.rot[2], 0)];
    }
    const rx = asNum(kw.rx, 0);
    const ry = asNum(kw.ry, 0);
    const rz = asNum(kw.rz, 0);
    if (rx !== 0 || ry !== 0 || rz !== 0) return [rx, ry, rz];
    return undefined;
  };

  const parsePosXYZ = (pos: ArchVal[], kw: Record<string, ArchVal>, defaultZ = 0): [number, number, number] => {
    if (Array.isArray(kw.pos) && kw.pos.length >= 3) {
      return [asNum(kw.pos[0], 0), asNum(kw.pos[1], 0), asNum(kw.pos[2], defaultZ)];
    }
    if (kw.y !== undefined || kw.x !== undefined || kw.z !== undefined) {
      return [asNum(kw.x, 0), asNum(kw.y, 0), asNum(kw.z, defaultZ)];
    }
    return [asNum(pos[0], 0), asNum(pos[1], 0), asNum(pos[2], defaultZ)];
  };

  // Convenience emitters for constituent models
  const pBox = (x: number, y: number, z: number, w: number, h: number, d: number, mat: ArchMaterialSpec, ry = 0, tag?: string, rx = 0, rz = 0) =>
    emitOp({ kind: "box", pos: [x, y, z], w, h, d, ...(rx || ry || rz ? { rot: [rx, ry, rz] } : {}), material: mat, ...(tag ? { tag } : {}) });
  const pCyl = (x: number, y: number, z: number, rBot: number, rTop: number, h: number, mat: ArchMaterialSpec, sides = 8, tag?: string, rx = 0, ry = 0, rz = 0) =>
    emitOp({ kind: "cylinder", pos: [x, y, z], rBot, rTop, h, sides, ...(rx || ry || rz ? { rot: [rx, ry, rz] } : {}), material: mat, ...(tag ? { tag } : {}) });
  const pCone = (x: number, y: number, z: number, r: number, h: number, mat: ArchMaterialSpec, sides = 8, tag?: string, ry = 0) =>
    emitOp({ kind: "cone", pos: [x, y, z], r, h, sides, ...(ry ? { rot: [0, ry, 0] } : {}), material: mat, ...(tag ? { tag } : {}) });
  const pDome = (x: number, y: number, z: number, r: number, h: number, mat: ArchMaterialSpec, tag?: string) =>
    emitOp({ kind: "dome", pos: [x, y, z], r, h, material: mat, ...(tag ? { tag } : {}) });
  const pTorus = (x: number, y: number, z: number, r: number, tube: number, mat: ArchMaterialSpec, rx = 0, ry = 0, tag?: string) =>
    emitOp({ kind: "torus", pos: [x, y, z], r, tube, ...(rx || ry ? { rot: [rx, ry, 0] } : {}), material: mat, ...(tag ? { tag } : {}) });
  const pArch = (x: number, y: number, z: number, w: number, h: number, d: number, mat: ArchMaterialSpec, ry = 0, tag?: string) =>
    emitOp({ kind: "arch", pos: [x, y, z], w, h, d, ...(ry ? { rot: [0, ry, 0] } : {}), material: mat, ...(tag ? { tag } : {}) });
  const pStrut = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, thick: number, mat: ArchMaterialSpec, tag?: string) =>
    emitOp({ kind: "tube_path", pos: [0, 0, 0], path: [[x0, y0, z0], [x1, y1, z1]], r: thick * 0.5, sides: 5, material: mat, ...(tag ? { tag } : {}) });

  const resolveEnv = (env: Env, name: string): ArchVal | undefined => {
    let cur: Env | undefined = env;
    while (cur) {
      if (cur.vars.has(name)) return cur.vars.get(name);
      cur = cur.parent;
    }
    return undefined;
  };

  const evalUserFn = (fn: ArchFnVal, posVals: ArchVal[], kwVals: Record<string, ArchVal>): ArchVal => {
    if (callDepth >= ARCH_BUDGETS.MAX_CALL_DEPTH) {
      capped = true;
      throw new SandboxSafetyError(`Max function call depth (${ARCH_BUDGETS.MAX_CALL_DEPTH}) exceeded.`, true);
    }
    callDepth++;
    const localEnv: Env = { vars: new Map(), parent: fn.closure };
    for (let i = 0; i < fn.params.length; i++) {
      const p = fn.params[i]!;
      if (i < posVals.length) localEnv.vars.set(p.name, posVals[i]!);
      else if (p.name in kwVals) localEnv.vars.set(p.name, kwVals[p.name]!);
      else if (p.defaultExpr) localEnv.vars.set(p.name, evalExpr(p.defaultExpr, fn.closure));
      else localEnv.vars.set(p.name, null);
    }
    try {
      if (fn.exprBody) return evalExpr(fn.exprBody, localEnv);
      for (const s of fn.body) execStmt(s, localEnv);
      return null;
    } catch (sig) {
      if (sig instanceof ControlFlowSignal && sig.type === "return") return sig.value;
      throw sig;
    } finally {
      callDepth--;
    }
  };

  const callBuiltin = (name: string, pos: ArchVal[], kw: Record<string, ArchVal>): ArchVal => {
    bumpOp();
    const arg = (i: number, kwName: string, def: number): number =>
      kw[kwName] !== undefined ? asNum(kw[kwName], def) : pos[i] !== undefined ? asNum(pos[i], def) : def;
    const argStr = (i: number, kwName: string, def: string): string =>
      kw[kwName] !== undefined ? asStr(kw[kwName], def) : pos[i] !== undefined ? asStr(pos[i], def) : def;
    const glowMat = (col: string, intensity = 1.45): ArchMaterialSpec => ({
      color: hexNumToString(parseHexColor(col, 0xffbc57)),
      emissive: hexNumToString(parseHexColor(col, 0xffbc57)),
      emissiveIntensity: intensity,
      roughness: 0.2,
    });

    switch (name) {
      // ---- Math & Utilities ----
      case "sin": return Math.sin(asNum(pos[0], 0));
      case "cos": return Math.cos(asNum(pos[0], 0));
      case "tan": return checkNum(Math.tan(asNum(pos[0], 0)), "tan");
      case "asin": return Math.asin(clamp(asNum(pos[0], 0), -1, 1));
      case "acos": return Math.acos(clamp(asNum(pos[0], 0), -1, 1));
      case "atan": return Math.atan(asNum(pos[0], 0));
      case "atan2": return Math.atan2(asNum(pos[0], 0), asNum(pos[1], 1));
      case "sqrt": return Math.sqrt(Math.max(0, asNum(pos[0], 0)));
      case "exp": return checkNum(Math.exp(clamp(asNum(pos[0], 0), -20, 20)), "exp");
      case "log": return Math.log(Math.max(1e-9, asNum(pos[0], 1)));
      case "pow": {
        const base = asNum(pos[0], 0);
        const exp = asNum(pos[1], 1);
        if (Math.abs(base) > ARCH_BUDGETS.MAX_POW_BASE || Math.abs(exp) > ARCH_BUDGETS.MAX_POW_EXP) {
          capped = true;
          throw new SandboxSafetyError(`pow(${base}, ${exp}) exceeds safe bounds.`, false);
        }
        return checkNum(Math.pow(base, exp), "pow");
      }
      case "abs": return Math.abs(asNum(pos[0], 0));
      case "floor": return Math.floor(asNum(pos[0], 0));
      case "ceil": return Math.ceil(asNum(pos[0], 0));
      case "round": return Math.round(asNum(pos[0], 0));
      case "int": return Math.trunc(asNum(pos[0], 0));
      case "float": return asNum(pos[0], 0);
      case "radians": return (asNum(pos[0], 0) * Math.PI) / 180;
      case "degrees": return (asNum(pos[0], 0) * 180) / Math.PI;
      case "min": return Math.min(...pos.map((v) => asNum(v, 0)));
      case "max": return Math.max(...pos.map((v) => asNum(v, 0)));
      case "clamp": return clamp(asNum(pos[0], 0), asNum(pos[1], 0), asNum(pos[2], 1));
      case "lerp": {
        const a = asNum(pos[0], 0);
        const b = asNum(pos[1], 1);
        const t = asNum(pos[2], 0.5);
        return checkNum(a + (b - a) * t);
      }
      case "smoothstep": {
        const e0 = asNum(pos[0], 0);
        const e1 = asNum(pos[1], 1);
        const x = clamp((asNum(pos[2], 0.5) - e0) / Math.max(1e-6, e1 - e0), 0, 1);
        return x * x * (3 - 2 * x);
      }
      case "len": {
        const v = pos[0];
        return Array.isArray(v) || typeof v === "string" ? v.length : 0;
      }
      case "enumerate": {
        const arr = pos[0];
        if (!Array.isArray(arr)) return [];
        return arr.map((item, idx) => [idx, item]);
      }
      case "zip": {
        const arrs = pos.filter((a): a is ArchVal[] => Array.isArray(a));
        if (arrs.length === 0) return [];
        const minLen = Math.min(...arrs.map((a) => a.length));
        const out: ArchVal[] = [];
        for (let i = 0; i < minLen; i++) out.push(arrs.map((a) => a[i]!));
        return out;
      }
      case "range": {
        let start = 0;
        let stop = 0;
        let step = 1;
        if (pos.length === 1) stop = Math.trunc(asNum(pos[0], 0));
        else if (pos.length === 2) {
          start = Math.trunc(asNum(pos[0], 0));
          stop = Math.trunc(asNum(pos[1], 0));
        } else {
          start = Math.trunc(asNum(pos[0], 0));
          stop = Math.trunc(asNum(pos[1], 0));
          step = Math.trunc(asNum(pos[2], 1)) || 1;
        }
        const out: number[] = [];
        for (let v = start; step > 0 ? v < stop : v > stop; v += step) {
          bumpOp();
          if (out.length >= ARCH_BUDGETS.MAX_LOOP_ITERS) {
            capped = true;
            throw new SandboxSafetyError(`range() exceeds loop safety cap (${ARCH_BUDGETS.MAX_LOOP_ITERS}).`, true);
          }
          out.push(v);
        }
        return out;
      }

      // ---- Arbitrary Color Helpers ----
      case "rgb_hex": {
        let r = asNum(pos[0], 200);
        let g = asNum(pos[1], 180);
        let b = asNum(pos[2], 150);
        if (r <= 1 && g <= 1 && b <= 1) {
          r *= 255;
          g *= 255;
          b *= 255;
        }
        return hexNumToString(rgbToHexNum(r, g, b));
      }
      case "lerp_hex": {
        const c1 = parseHexColor(asStr(pos[0], "#dccdb3"), 0xdccdb3);
        const c2 = parseHexColor(asStr(pos[1], "#c29248"), 0xc29248);
        return hexNumToString(lerpHexNum(c1, c2, asNum(pos[2], 0.5)));
      }
      case "darken": {
        const c = parseHexColor(asStr(pos[0], "#dccdb3"), 0xdccdb3);
        return hexNumToString(lerpHexNum(c, 0x14110f, clamp(asNum(pos[1], 0.2), 0, 1)));
      }
      case "lighten": {
        const c = parseHexColor(asStr(pos[0], "#dccdb3"), 0xdccdb3);
        return hexNumToString(lerpHexNum(c, 0xfff8eb, clamp(asNum(pos[1], 0.2), 0, 1)));
      }
      case "palette": {
        const key = asStr(pos[0], "travertine").toLowerCase();
        return PALETTE_HEX_ALIASES[key] ?? "#dccdb3";
      }
      case "mat": {
        const col = argStr(0, "color", "#dccdb3");
        const preset = typeof kw.preset === "string" ? kw.preset : col in CYBER_SUMER_MATERIALS ? col : undefined;
        return {
          color: hexNumToString(parseHexColor(col, 0xdccdb3)),
          roughness: arg(1, "roughness", 0.74),
          metalness: arg(2, "metalness", 0.08),
          ...(preset ? { preset } : {}),
          ...(kw.emissive ? { emissive: asStr(kw.emissive, "#ffbc57") } : {}),
          ...(kw.emissiveIntensity !== undefined || kw.emissive_intensity !== undefined
            ? { emissiveIntensity: asNum(kw.emissiveIntensity ?? kw.emissive_intensity, 1.2) }
            : {}),
          ...(kw.opacity !== undefined ? { opacity: asNum(kw.opacity, 1.0) } : {}),
        };
      }

      // ---- Symmetries (BOTH Transform-Stack Callback AND Numeric/Angle Forms!) ----
      case "radial": {
        const count = clamp(Math.round(asNum(pos[0], 6)), 1, 36);
        const second = pos[1];
        if (isArchFn(second)) {
          const cx = arg(2, "cx", 0);
          const cz = arg(3, "cz", 0);
          for (let i = 0; i < count; i++) {
            const ang = (i / count) * Math.PI * 2;
            xformStack.push([cx, cz, Math.cos(ang), Math.sin(ang), 1, 1]);
            try {
              evalUserFn(second, [ang, i], {});
            } finally {
              xformStack.pop();
            }
          }
          return null;
        }
        if (typeof second === "number") {
          const r = second;
          const pts: ArchVal[] = [];
          for (let i = 0; i < count; i++) {
            const a = (i / count) * Math.PI * 2;
            pts.push([Math.cos(a) * r, Math.sin(a) * r, a]);
          }
          return pts;
        }
        const angles: number[] = [];
        for (let i = 0; i < count; i++) angles.push((i / count) * Math.PI * 2);
        return angles;
      }
      case "mirror_x": {
        const first = pos[0];
        if (isArchFn(first)) {
          const cx = arg(1, "cx", 0);
          for (const sign of [1, -1]) {
            xformStack.push([cx, 0, 1, 0, sign, 1]);
            try {
              evalUserFn(first, [sign], {});
            } finally {
              xformStack.pop();
            }
          }
          return null;
        }
        if (typeof first === "number") return [-first, first];
        return [-1, 1];
      }
      case "mirror_z": {
        const first = pos[0];
        if (isArchFn(first)) {
          const cz = arg(1, "cz", 0);
          for (const sign of [1, -1]) {
            xformStack.push([0, cz, 1, 0, 1, sign]);
            try {
              evalUserFn(first, [sign], {});
            } finally {
              xformStack.pop();
            }
          }
          return null;
        }
        if (typeof first === "number") return [-first, first];
        return [-1, 1];
      }

      // ---- All 11 Core Geometric Primitives (pos=[x,y,z] OR positional x,y,z!) ----
      case "box": {
        const [x, y, z] = parsePosXYZ(pos, kw);
        const w = kw.w !== undefined ? asNum(kw.w, 2) : pos[3] !== undefined ? asNum(pos[3], 2) : 2;
        const h = kw.h !== undefined ? asNum(kw.h, 2) : pos[4] !== undefined ? asNum(pos[4], 2) : 2;
        const d = kw.d !== undefined ? asNum(kw.d, w) : pos[5] !== undefined ? asNum(pos[5], w) : w;
        const mat = resolveMatSpec(pos[6], kw);
        const rot = parseRot(kw);
        emitOp({ kind: "box", pos: [x, y, z], w, h, d, ...(rot ? { rot } : {}), material: mat });
        return null;
      }
      case "cylinder": {
        const [x, y, z] = parsePosXYZ(pos, kw);
        const rBot = asNum(kw.rBot ?? kw.r_bot ?? kw.r ?? pos[3], 2);
        const rTop = asNum(kw.rTop ?? kw.r_top ?? pos[4], rBot);
        const h = asNum(kw.h ?? pos[5], 4);
        const mat = resolveMatSpec(typeof pos[6] === "string" || typeof pos[6] === "object" ? pos[6] : undefined, kw);
        const sides = Math.round(asNum(kw.sides ?? (typeof pos[6] === "number" ? pos[6] : pos[7]), 12));
        const rot = parseRot(kw);
        emitOp({ kind: "cylinder", pos: [x, y, z], rBot, rTop, h, sides, ...(rot ? { rot } : {}), material: mat });
        return null;
      }
      case "prism": {
        const [x, y, z] = parsePosXYZ(pos, kw);
        const hasPosKw = kw.pos !== undefined;
        const rBot = asNum(kw.rBot ?? kw.r_bot ?? kw.r ?? (hasPosKw ? undefined : pos[3]), 2);
        const rTop = asNum(kw.rTop ?? kw.r_top, rBot);
        const h = asNum(kw.h ?? (hasPosKw ? undefined : pos[4]), 6);
        const sides = Math.round(asNum(kw.sides ?? (hasPosKw ? undefined : pos[5]), 6));
        const mat = resolveMatSpec(hasPosKw ? undefined : pos[6], kw);
        const rot = parseRot(kw);
        emitOp({ kind: "prism", pos: [x, y, z], rBot, rTop, h, sides, ...(rot ? { rot } : {}), material: mat });
        return null;
      }
      case "cone": {
        const [x, y, z] = parsePosXYZ(pos, kw);
        const r = asNum(kw.r ?? kw.rBot ?? pos[3], 2);
        const h = asNum(kw.h ?? pos[4], 4);
        const mat = resolveMatSpec(typeof pos[5] === "string" || typeof pos[5] === "object" ? pos[5] : undefined, kw);
        const sides = Math.round(asNum(kw.sides ?? (typeof pos[5] === "number" ? pos[5] : pos[6]), 10));
        const rot = parseRot(kw);
        emitOp({ kind: "cone", pos: [x, y, z], r, h, sides, ...(rot ? { rot } : {}), material: mat });
        return null;
      }
      case "sphere": {
        const [x, y, z] = parsePosXYZ(pos, kw);
        const r = asNum(kw.r ?? pos[3], 1.5);
        const mat = resolveMatSpec(pos[4], kw);
        emitOp({ kind: "sphere", pos: [x, y, z], r, material: mat });
        return null;
      }
      case "dome": {
        const [x, y, z] = parsePosXYZ(pos, kw);
        const r = asNum(kw.r ?? pos[3], 3);
        const h = asNum(kw.h ?? pos[4], r * 0.85);
        const mat = resolveMatSpec(pos[5], kw);
        emitOp({ kind: "dome", pos: [x, y, z], r, h, material: mat });
        return null;
      }
      case "torus": {
        const [x, y, z] = parsePosXYZ(pos, kw);
        const r = asNum(kw.r ?? pos[3], 3);
        const tube = asNum(kw.tube ?? pos[4], r * 0.14);
        const mat = resolveMatSpec(pos[5], kw);
        const rot = parseRot(kw);
        emitOp({ kind: "torus", pos: [x, y, z], r, tube, ...(rot ? { rot } : {}), material: mat });
        return null;
      }
      case "arch": {
        const [x, y, z] = parsePosXYZ(pos, kw);
        const w = asNum(kw.w ?? pos[3], 5);
        const h = asNum(kw.h ?? pos[4], 6);
        const d = asNum(kw.d ?? pos[5], 1.4);
        const mat = resolveMatSpec(pos[6], kw);
        const rot = parseRot(kw);
        emitOp({ kind: "arch", pos: [x, y, z], w, h, d, ...(rot ? { rot } : {}), material: mat });
        return null;
      }
      case "extrude_polygon": {
        const [x, y, z] = parsePosXYZ(pos, kw);
        const rawPts = (kw.points ?? pos[3]) as ArchVal;
        const points: Array<[number, number]> = Array.isArray(rawPts)
          ? rawPts
              .filter((p): p is ArchVal[] => Array.isArray(p) && p.length >= 2)
              .map((p) => [asNum(p[0], 0), asNum(p[1], 0)])
          : [[-2, 2], [2, 2], [2, -2], [-2, -2]];
        const h = asNum(kw.h ?? pos[4], 6);
        const mat = resolveMatSpec(pos[5], kw);
        const rot = parseRot(kw);
        emitOp({ kind: "extrude_polygon", pos: [x, y, z], points, h, ...(rot ? { rot } : {}), material: mat });
        return null;
      }
      case "loft": {
        const [x, y, z] = parsePosXYZ(pos, kw);
        const rawSlices = (kw.slices ?? pos[3]) as ArchVal;
        const slices: Array<{ y: number; points: Array<[number, number]> }> = [];
        if (Array.isArray(rawSlices)) {
          for (const sl of rawSlices) {
            if (sl && typeof sl === "object" && !Array.isArray(sl) && !isArchFn(sl)) {
              const sObj = sl as Record<string, ArchVal>;
              const ptsRaw = sObj.points;
              if (Array.isArray(ptsRaw)) {
                const pts = ptsRaw
                  .filter((p): p is ArchVal[] => Array.isArray(p) && p.length >= 2)
                  .map((p) => [asNum(p[0], 0), asNum(p[1], 0)] as [number, number]);
                slices.push({ y: asNum(sObj.y, 0), points: pts });
              }
            } else if (Array.isArray(sl) && sl.length === 2 && Array.isArray(sl[1])) {
              const pts = sl[1]
                .filter((p): p is ArchVal[] => Array.isArray(p) && p.length >= 2)
                .map((p) => [asNum(p[0], 0), asNum(p[1], 0)] as [number, number]);
              slices.push({ y: asNum(sl[0], 0), points: pts });
            }
          }
        }
        const mat = resolveMatSpec(pos[4], kw);
        const rot = parseRot(kw);
        emitOp({ kind: "loft", pos: [x, y, z], slices, ...(rot ? { rot } : {}), material: mat });
        return null;
      }
      case "tube_path": {
        // Supports BOTH `tube_path(x, y, z, path, tube, material)` AND `tube_path(path, r, ...)`
        const isFirstPath = Array.isArray(pos[0]) || kw.path !== undefined;
        const [ox, oy, oz] = isFirstPath ? [asNum(kw.x, 0), asNum(kw.y, 0), asNum(kw.z, 0)] : [asNum(pos[0], 0), asNum(pos[1], 0), asNum(pos[2], 0)];
        const rawPath = (kw.path ?? (isFirstPath ? pos[0] : pos[3])) as ArchVal;
        const path: Array<[number, number, number]> = Array.isArray(rawPath)
          ? rawPath
              .filter((p): p is ArchVal[] => Array.isArray(p) && p.length >= 3)
              .map((p) => [asNum(p[0], 0), asNum(p[1], 0), asNum(p[2], 0)])
          : [[0, 0, 0], [0, 8, 0]];
        const r = asNum(kw.tube ?? kw.r ?? (isFirstPath ? pos[1] : pos[4]), 0.4);
        const mat = resolveMatSpec(isFirstPath ? undefined : pos[5], kw);
        const sides = Math.round(asNum(kw.sides ?? (isFirstPath ? pos[2] : pos[6]), 6));
        emitOp({ kind: "tube_path", pos: [ox, oy, oz], path, r, sides, material: mat });
        return null;
      }

      // ---- All 25 Constituent Architectural Kit Models (Flexible Keyword + Positional Parity!) ----
      case "ziggurat_tier": {
        constituentSet.add(name);
        const pyStyle = pos.length === 4 && kw.y === undefined && kw.x === undefined;
        const x = pyStyle ? 0 : asNum(kw.x ?? pos[0], 0);
        const y = pyStyle ? asNum(pos[0], 0) : asNum(kw.y ?? pos[1], 0);
        const z = pyStyle ? 0 : asNum(kw.z ?? pos[2], 0);
        const w = pyStyle ? asNum(pos[1], 22) : asNum(kw.w ?? pos[3], 22);
        const d = pyStyle ? asNum(pos[2], w) : asNum(kw.d ?? pos[5], w);
        const h = pyStyle ? asNum(pos[3], 14) : asNum(kw.h ?? pos[4], 14);
        const taper = clamp(asNum(kw.taper, 0.86), 0.55, 1.0);
        const primary = resolveMatSpec(kw.color ?? kw.primary, kw, "travertine");
        const trim = resolveMatSpec(kw.trim ?? kw.accent, {}, "burnished_bronze");
        const hw = w * 0.5;
        const hd = d * 0.5;
        emitOp({
          kind: "loft",
          pos: [x, y, z],
          slices: [
            { y: 0, points: [[-hw, hd], [hw, hd], [hw, -hd], [-hw, -hd]] },
            { y: h, points: [[-hw * taper, hd * taper], [hw * taper, hd * taper], [hw * taper, -hd * taper], [-hw * taper, -hd * taper]] },
          ],
          material: primary,
          tag: name,
        });
        pBox(x, y + h - 0.55, z, w * taper + 0.9, 0.72, d * taper + 0.9, trim, 0, name);
        return null;
      }
      case "colonnade_ring": {
        constituentSet.add(name);
        const [x, y, z] = kw.y !== undefined ? [asNum(kw.x, 0), asNum(kw.y, 0), asNum(kw.z, 0)] : [asNum(pos[0], 0), asNum(pos[1], 0), asNum(pos[2], 0)];
        const rx = asNum(kw.rx ?? kw.r ?? (kw.w ? asNum(kw.w, 18) * 0.5 : pos[3]), 9.5);
        const rz = asNum(kw.rz ?? kw.r ?? (kw.d ? asNum(kw.d, rx * 2) * 0.5 : rx), rx);
        const h = asNum(kw.h ?? pos[4], 9);
        const count = clamp(Math.round(asNum(kw.count ?? pos[5], 12)), 4, 24);
        const mat = resolveMatSpec(kw.color, kw, "travertine");
        const capMat = resolveMatSpec(kw.accent ?? kw.trim, {}, "burnished_bronze");
        const colR = clamp(Math.min(rx, rz) * 0.068, 0.28, 0.75);
        for (let i = 0; i < count; i++) {
          const a = (i / count) * Math.PI * 2;
          const cx = x + Math.cos(a) * rx;
          const cz = z + Math.sin(a) * rz;
          pCyl(cx, y, cz, colR * 1.1, colR * 0.92, h - 0.5, mat, 6, name);
          pBox(cx, y + h - 0.5, cz, colR * 2.5, 0.45, colR * 2.5, capMat, a, name);
        }
        pTorus(x, y + h - 0.15, z, (rx + rz) * 0.5, colR * 0.92, capMat, Math.PI * 0.5, 0, name);
        return null;
      }
      case "arch_portal": {
        constituentSet.add(name);
        const [x, y, z] = parsePosXYZ(pos, kw);
        const w = asNum(kw.w ?? pos[3], 7);
        const h = asNum(kw.h ?? pos[4], 9);
        const d = asNum(kw.d ?? pos[5], 2.4);
        const ry = asNum(kw.ry, 0);
        const mat = resolveMatSpec(kw.color, kw, "travertine");
        const glow = glowMat(asStr(kw.glow ?? kw.emissive, "#ffbc57"), 1.45);
        pArch(x, y, z, w, h, d, mat, ry, name);
        pBox(x, y + 0.4, z, w * 0.46, h * 0.58, d * 0.28, glow, ry, name);
        return null;
      }
      case "lancet_window_bay": {
        constituentSet.add(name);
        const [x, y, z] = parsePosXYZ(pos, kw);
        const w = asNum(kw.w ?? pos[3], 10);
        const h = asNum(kw.h ?? pos[4], 12);
        const bays = clamp(Math.round(asNum(kw.bays ?? pos[5], 4)), 2, 10);
        const ry = asNum(kw.ry, 0);
        const trim = resolveMatSpec(kw.frame ?? kw.color, {}, "burnished_bronze");
        const glow = glowMat(asStr(kw.glow ?? kw.emissive, "#ffbc57"), 1.4);
        const span = w / bays;
        for (let i = 0; i <= bays; i++) {
          const [fx, fz] = rotXZ(x, z, -w * 0.5 + i * span, 0, ry);
          pBox(fx, y, fz, 0.35, h, 0.55, trim, ry, name);
        }
        for (let i = 0; i < bays; i++) {
          const [bx, bz] = rotXZ(x, z, -w * 0.5 + (i + 0.5) * span, 0.08, ry);
          pBox(bx, y + h * 0.12, bz, span * 0.58, h * 0.72, 0.16, glow, ry, name);
        }
        return null;
      }
      case "diagrid_shell": {
        constituentSet.add(name);
        const [x, y, z] = kw.y !== undefined ? [asNum(kw.x, 0), asNum(kw.y, 0), asNum(kw.z, 0)] : [asNum(pos[0], 0), asNum(pos[1], 0), asNum(pos[2], 0)];
        const rBot = asNum(kw.rBot ?? kw.r_bot ?? kw.r ?? pos[3], 8);
        const rTop = asNum(kw.rTop ?? kw.r_top ?? rBot, rBot);
        const h = asNum(kw.h ?? pos[4], 24);
        const rings = clamp(Math.round(asNum(kw.rings ?? pos[5], 3)), 1, 6);
        const sides = clamp(Math.round(asNum(kw.sides ?? kw.ribs ?? pos[6], 8)), 4, 12);
        const mat = resolveMatSpec(kw.color, kw, "burnished_bronze");
        const glassMat: ArchMaterialSpec = { color: asStr(kw.glass, "#1e3244"), roughness: 0.14, metalness: 0.45, opacity: 0.52 };
        pCyl(x, y, z, rBot * 0.94, rTop * 0.94, h, glassMat, sides, name);
        const stepH = h / rings;
        for (let ri = 0; ri < rings; ri++) {
          const y0 = y + ri * stepH;
          const y1 = y0 + stepH;
          const rb = rBot + ((rTop - rBot) * ri) / rings;
          const rt = rBot + ((rTop - rBot) * (ri + 1)) / rings;
          for (let s = 0; s < sides; s++) {
            const a0 = (s / sides) * Math.PI * 2;
            const a1 = ((s + 1) / sides) * Math.PI * 2;
            pStrut(x + Math.cos(a0) * rb, y0, z + Math.sin(a0) * rb, x + Math.cos(a1) * rt, y1, z + Math.sin(a1) * rt, 0.40, mat, name);
            pStrut(x + Math.cos(a1) * rb, y0, z + Math.sin(a1) * rb, x + Math.cos(a0) * rt, y1, z + Math.sin(a0) * rt, 0.40, mat, name);
          }
        }
        return null;
      }
      case "flying_buttress": {
        constituentSet.add(name);
        const [x, y, z] = kw.y !== undefined ? [asNum(kw.x, 0), asNum(kw.y, 0), asNum(kw.z, 0)] : [asNum(pos[0], 0), asNum(pos[1], 0), asNum(pos[2], 0)];
        const rBase = asNum(kw.rInner ?? kw.r_inner ?? kw.rx ?? kw.r ?? pos[3], 10);
        const rOuter = asNum(kw.rOuter ?? kw.r_outer ?? (kw.r !== undefined || kw.rx !== undefined ? rBase + 5.5 : pos[4]), rBase + 5.5);
        const h = asNum(kw.h ?? pos[5], 24);
        const count = clamp(Math.round(asNum(kw.count ?? pos[6], 4)), 2, 8);
        const mat = resolveMatSpec(kw.color, kw, "sandstone_ashlar");
        const accent = resolveMatSpec(kw.accent ?? kw.trim, {}, "burnished_bronze");
        for (let i = 0; i < count; i++) {
          const a = (i / count) * Math.PI * 2 + Math.PI * 0.25;
          const ox = x + Math.cos(a) * rOuter;
          const oz = z + Math.sin(a) * rOuter;
          const ix = x + Math.cos(a) * rBase;
          const iz = z + Math.sin(a) * rBase;
          pBox(ox, y, oz, 2.0, h * 0.48, 2.0, mat, a, name);
          pStrut(ox, y + h * 0.44, oz, ix, y + h, iz, 1.15, accent, name);
          pStrut(ox, y + h * 0.22, oz, ix, y + h * 0.62, iz, 0.80, mat, name);
          pCone(ox, y + h * 0.48, oz, 1.25, 3.0, accent, 4, name, a);
        }
        return null;
      }
      case "skybridge_span": {
        constituentSet.add(name);
        const [x, y, z] = kw.y !== undefined ? [asNum(kw.x, 0), asNum(kw.y, 36), asNum(kw.z, 0)] : [asNum(pos[0], 0), asNum(pos[1], 36), asNum(pos[2], 0)];
        const span = asNum(kw.span ?? kw.len ?? pos[3], 18);
        const h = asNum(kw.h ?? pos[4], 4.8);
        const d = asNum(kw.d ?? kw.w ?? pos[5], 4.6);
        const ry = asNum(kw.ry, 0);
        const mat = resolveMatSpec(kw.color, kw, "burnished_bronze");
        const glassMat: ArchMaterialSpec = { color: asStr(kw.glass, "#263c50"), roughness: 0.14, metalness: 0.48, opacity: 0.54 };
        const glow = glowMat(asStr(kw.glow ?? kw.emissive, "#ffd26e"), 1.55);
        pBox(x, y, z, span, h * 0.24, d + 0.6, mat, ry, name);
        pBox(x, y + h * 0.24, z, span * 0.96, h * 0.54, d * 0.86, glassMat, ry, name);
        pBox(x, y + h * 0.78, z, span + 0.5, h * 0.22, d + 0.7, mat, ry, name);
        pBox(x, y + h * 0.42, z, span * 0.90, h * 0.20, d * 0.92, glow, ry, name);
        if (y >= 4.0) pArch(x, y - 3.6, z, span * 0.84, 3.8, d * 0.68, mat, ry, name);
        return null;
      }
      case "cantilever_deck": {
        constituentSet.add(name);
        const [x, y, z] = kw.y !== undefined ? [asNum(kw.x, 0), asNum(kw.y, 28), asNum(kw.z, 0)] : [asNum(pos[0], 0), asNum(pos[1], 28), asNum(pos[2], 0)];
        const w = asNum(kw.w ?? (kw.rx !== undefined ? asNum(kw.rx, 9) * 2 + 4 : kw.r !== undefined ? asNum(kw.r, 9) * 2 : pos[3]), 18);
        const d = asNum(kw.d ?? (kw.rz !== undefined ? asNum(kw.rz, 9) * 2 + 4 : pos[4]), w);
        const mat = resolveMatSpec(kw.color, kw, "travertine");
        const trim = resolveMatSpec(kw.accent ?? kw.trim, {}, "burnished_bronze");
        const glow = glowMat(asStr(kw.glow ?? kw.emissive, "#ffbc57"), 1.3);
        pBox(x, y, z, w, 0.95, d, mat, 0, name);
        if (y >= 0.4) pBox(x, y - 0.35, z, w - 0.6, 0.35, d - 0.6, glow, 0, name);
        pBox(x, y + 0.95, z + d * 0.48, w, 0.95, 0.28, trim, 0, name);
        pBox(x, y + 0.95, z - d * 0.48, w, 0.95, 0.28, trim, 0, name);
        return null;
      }
      case "hanging_garden_terrace": {
        constituentSet.add(name);
        const [x, y, z] = kw.y !== undefined ? [asNum(kw.x, 0), asNum(kw.y, 20), asNum(kw.z, 0)] : [asNum(pos[0], 0), asNum(pos[1], 20), asNum(pos[2], 0)];
        const w = asNum(kw.w ?? (kw.rx !== undefined ? asNum(kw.rx, 9) * 2 : kw.r !== undefined ? asNum(kw.r, 9) * 2 : pos[3]), 18);
        const d = asNum(kw.d ?? (kw.rz !== undefined ? asNum(kw.rz, 9) * 2 : kw.r !== undefined ? asNum(kw.r, 9) * 2 : pos[4]), w);
        const stone = resolveMatSpec(kw.planter ?? kw.stone, {}, "travertine");
        const folHex = parseHexColor(asStr(kw.foliage ?? kw.color, "#3f7b42"), 0x3f7b42);
        const leaf1: ArchMaterialSpec = { color: hexNumToString(shadeHex(folHex, 0.82)), roughness: 0.84, metalness: 0.02 };
        const leaf2: ArchMaterialSpec = { color: hexNumToString(lerpHexNum(folHex, 0x9cd16a, 0.28)), roughness: 0.80, metalness: 0.02 };
        const cedar = resolveMatSpec("cedar_lattice", {}, "cedar_lattice");
        pBox(x, y, z, w + 2.2, 1.0, d + 2.2, stone, 0, name);
        pBox(x, y + 0.95, z, w + 1.4, 0.45, d + 1.4, leaf1, 0, name);
        const pts: Array<[number, number]> = [
          [-w * 0.46, d * 0.46], [-w * 0.16, d * 0.48], [w * 0.16, d * 0.48], [w * 0.46, d * 0.46],
          [-w * 0.46, -d * 0.46], [-w * 0.16, -d * 0.48], [w * 0.16, -d * 0.48], [w * 0.46, -d * 0.46],
          [w * 0.48, -d * 0.18], [w * 0.48, d * 0.18], [-w * 0.48, -d * 0.18], [-w * 0.48, d * 0.18],
        ];
        pts.forEach(([lx, lz], k) => {
          pBox(x + lx, y + 1.0, z + lz, 1.9, 0.9, 1.9, stone, 0, name);
          const rad = 1.45 + (k % 3) * 0.28;
          emitOp({ kind: "sphere", pos: [x + lx, y + 2.75, z + lz], r: rad, scale: [1.15, 0.92, 1.15], material: k % 2 === 0 ? leaf1 : leaf2, tag: name });
          if (k % 3 === 0) pBox(x + lx, y + 1.0, z + lz, 0.35, 3.6, 0.35, cedar, 0, name);
        });
        return null;
      }
      case "water_cascade_basin": {
        constituentSet.add(name);
        const [x, y0, z] = parsePosXYZ(pos, kw, 10);
        const w = asNum(kw.w ?? (kw.rx !== undefined ? asNum(kw.rx, 4) * 1.1 : pos[3]), 5.2);
        const h = asNum(kw.h ?? pos[4], 20);
        const stone = resolveMatSpec(kw.stone ?? kw.color, {}, "glazed_lapis");
        const water: ArchMaterialSpec = {
          color: asStr(kw.water ?? kw.color, "#2cb8ca"),
          roughness: 0.10,
          metalness: 0.18,
          emissive: "#86ecf9",
          emissiveIntensity: 0.55,
          opacity: 0.66,
        };
        pBox(x, y0 + h - 0.9, z - 0.3, w + 1.6, 1.2, 1.9, stone, 0, name);
        pBox(x, y0, z, w, h, 0.58, water, 0, name);
        pBox(x, y0, z + 0.9, w + 2.8, 1.4, 3.4, stone, 0, name);
        pBox(x, y0 + 0.9, z + 0.9, w + 1.6, 0.65, 2.4, water, 0, name);
        return null;
      }
      case "wind_catcher_tower": {
        constituentSet.add(name);
        const [x, y, z] = parsePosXYZ(pos, kw);
        const w = asNum(kw.w ?? pos[3], 3.4);
        const h = asNum(kw.h ?? pos[4], 9.5);
        const mat = resolveMatSpec(kw.color, kw, "sandstone_ashlar");
        const cedar = resolveMatSpec(kw.trim, {}, "cedar_lattice");
        const cap = resolveMatSpec(kw.accent, {}, "verdigris_copper");
        pBox(x, y, z, w, h, w, mat, 0, name);
        for (const f of [0.55, 0.72, 0.86]) pBox(x, y + h * f, z, w + 0.45, 0.35, w + 0.45, cedar, 0, name);
        pBox(x, y + h, z, w + 0.9, 0.75, w + 0.9, cap, 0, name);
        return null;
      }
      case "onion_dome": {
        constituentSet.add(name);
        const [x, y, z] = kw.y !== undefined ? [asNum(kw.x, 0), asNum(kw.y, 40), asNum(kw.z, 0)] : [asNum(pos[0], 0), asNum(pos[1], 40), asNum(pos[2], 0)];
        const r = asNum(kw.r ?? pos[3], 5.5);
        const h = asNum(kw.h ?? pos[4], 9.5);
        const mat = resolveMatSpec(kw.color, kw, "verdigris_copper");
        const gold = resolveMatSpec(kw.accent ?? kw.trim, {}, "burnished_bronze");
        const glow = glowMat(asStr(kw.glow ?? kw.emissive, "#ffe088"), 1.8);
        const ringPts = (rad: number): Array<[number, number]> => buildRegularPolygonPts(rad, rad, 8, 0);
        pCyl(x, y, z, r * 0.88, r * 0.92, h * 0.22, gold, 10, name);
        emitOp({
          kind: "loft",
          pos: [x, y + h * 0.18, z],
          slices: [
            { y: 0, points: ringPts(r * 0.78) },
            { y: h * 0.28, points: ringPts(r * 1.12) },
            { y: h * 0.56, points: ringPts(r * 0.86) },
            { y: h * 0.80, points: ringPts(r * 0.32) },
            { y: h * 0.96, points: ringPts(r * 0.08) },
          ],
          material: mat,
          tag: name,
        });
        pCyl(x, y + h * 1.05, z, 0.28, 0.12, h * 0.34, gold, 6, name);
        emitOp({ kind: "sphere", pos: [x, y + h * 1.42, z], r: Math.max(0.5, r * 0.15), material: glow, tag: name });
        return null;
      }
      case "geodesic_dome": {
        constituentSet.add(name);
        const [x, y, z] = kw.y !== undefined ? [asNum(kw.x, 0), asNum(kw.y, 40), asNum(kw.z, 0)] : [asNum(pos[0], 0), asNum(pos[1], 40), asNum(pos[2], 0)];
        const r = asNum(kw.r ?? pos[3], 7.0);
        const h = asNum(kw.h, r * 0.98);
        const glassMat: ArchMaterialSpec = { color: asStr(kw.glass, "#2c5f82"), roughness: 0.10, metalness: 0.42, opacity: clamp(asNum(kw.opacity, 0.54), 0.2, 0.92) };
        const bronze = resolveMatSpec(kw.trim ?? kw.accent ?? kw.color, {}, "burnished_bronze");
        const glow = glowMat(asStr(kw.glow ?? kw.emissive, "#78d8ff"), 1.55);
        pDome(x, y, z, r, h, glassMat, name);
        pTorus(x, y + 0.35, z, r * 1.02, 0.34, glow, Math.PI * 0.5, 0, name);
        pTorus(x, y + h * 0.48, z, r * 0.80, 0.26, bronze, Math.PI * 0.5, 0, name);
        for (let k = 0; k < 5; k++) pTorus(x, y + 0.1, z, r * 1.02, 0.22, bronze, 0, (k * Math.PI) / 5, name);
        return null;
      }
      case "ribbed_spire": {
        constituentSet.add(name);
        const [x, y, z] = kw.y !== undefined ? [asNum(kw.x, 0), asNum(kw.y, 50), asNum(kw.z, 0)] : [asNum(pos[0], 0), asNum(pos[1], 50), asNum(pos[2], 0)];
        const r = asNum(kw.r ?? pos[3], 4.5);
        const h = asNum(kw.h ?? pos[4], 24);
        const mat = resolveMatSpec(kw.color, kw, "burnished_bronze");
        const glow = glowMat(asStr(kw.glow ?? kw.emissive, "#ffcf72"), 1.65);
        pCone(x, y, z, r, h, mat, 8, name);
        for (const f of [0.22, 0.48, 0.72]) pTorus(x, y + h * f, z, r * (1 - f) + 0.24, 0.26, glow, Math.PI * 0.5, 0, name);
        emitOp({ kind: "sphere", pos: [x, y + h + 0.6, z], r: Math.max(0.55, r * 0.22), material: glow, tag: name });
        return null;
      }
      case "obelisk_finial": {
        constituentSet.add(name);
        const [x, y, z] = kw.y !== undefined ? [asNum(kw.x, 0), asNum(kw.y, 50), asNum(kw.z, 0)] : [asNum(pos[0], 0), asNum(pos[1], 50), asNum(pos[2], 0)];
        const w = asNum(kw.w ?? (kw.r !== undefined ? asNum(kw.r, 2) * 2 : pos[3]), 4.0);
        const h = asNum(kw.h ?? pos[4], 18);
        const mat = resolveMatSpec(kw.color, kw, "alabaster_gold");
        const gold = glowMat(asStr(kw.glow ?? kw.emissive, "#ffe088"), 1.55);
        pCyl(x, y, z, w * 0.68, w * 0.24, h * 0.80, mat, 4, name, 0, Math.PI * 0.25);
        pCone(x, y + h * 0.80, z, w * 0.28, h * 0.20, gold, 4, name, Math.PI * 0.25);
        return null;
      }
      case "observatory_armillary": {
        constituentSet.add(name);
        const [x, y, z] = kw.y !== undefined ? [asNum(kw.x, 0), asNum(kw.y, 60), asNum(kw.z, 0)] : [asNum(pos[0], 0), asNum(pos[1], 60), asNum(pos[2], 0)];
        const r = asNum(kw.r ?? pos[3], 6.0);
        const bronze = resolveMatSpec(kw.color, kw, "burnished_bronze");
        const core = glowMat(asStr(kw.glow ?? kw.emissive, "#ffe28a"), 2.0);
        pCyl(x, y, z, r * 0.56, r * 0.38, r * 0.55, bronze, 8, name);
        const cy = y + r * 1.28;
        pTorus(x, cy, z, r * 1.04, r * 0.095, bronze, 0.42, 0.2, name);
        pTorus(x, cy, z, r * 0.84, r * 0.08, bronze, -0.68, 1.1, name);
        pTorus(x, cy, z, r * 0.64, r * 0.07, bronze, Math.PI * 0.5, 0, name);
        emitOp({ kind: "sphere", pos: [x, cy, z], r: r * 0.30, material: core, tag: name });
        pCyl(x, cy + r * 0.72, z, 0.16, 0.06, r * 0.45, bronze, 6, name);
        return null;
      }
      case "courtyard_cloister": {
        constituentSet.add(name);
        const [x, y, z] = kw.y !== undefined ? [asNum(kw.x, 0), asNum(kw.y, 0), asNum(kw.z, 0)] : [asNum(pos[0], 0), asNum(pos[1], 0), asNum(pos[2], 0)];
        const w = asNum(kw.w ?? pos[3], 16);
        const h = asNum(kw.h ?? pos[4], 6);
        const mat = resolveMatSpec(kw.color, kw, "travertine");
        const water: ArchMaterialSpec = { color: "#38b4c8", roughness: 0.10, opacity: 0.66 };
        for (const sz of [-1, 1]) pArch(x, y, z + sz * (w * 0.44), w * 0.72, h, 1.6, mat, 0, name);
        for (const sx of [-1, 1]) pArch(x + sx * (w * 0.44), y, z, w * 0.72, h, 1.6, mat, Math.PI * 0.5, name);
        pBox(x, y, z, w * 0.45, 0.55, w * 0.45, water, 0, name);
        return null;
      }
      case "helical_stair_ribbon": {
        constituentSet.add(name);
        const [x, y, z] = kw.y !== undefined ? [asNum(kw.x, 0), asNum(kw.y, 0), asNum(kw.z, 0)] : [asNum(pos[0], 0), asNum(pos[1], 0), asNum(pos[2], 0)];
        const r = asNum(kw.r ?? pos[3], 9);
        const h = asNum(kw.h ?? pos[4], 36);
        const turns = clamp(asNum(kw.turns ?? pos[5], 1.5), 0.25, 5);
        const mat = resolveMatSpec(kw.color, kw, "burnished_bronze");
        const steps = clamp(Math.round(turns * 16), 8, 44);
        const path: Array<[number, number, number]> = [];
        for (let i = 0; i <= steps; i++) {
          const f = i / steps;
          const a = f * turns * Math.PI * 2;
          path.push([x + Math.cos(a) * r, y + f * h, z + Math.sin(a) * r]);
        }
        emitOp({ kind: "tube_path", pos: [0, 0, 0], path, r: clamp(r * 0.085, 0.38, 1.15), sides: 6, material: mat, tag: name });
        return null;
      }
      case "lantern_crown": {
        constituentSet.add(name);
        const [x, y, z] = kw.y !== undefined ? [asNum(kw.x, 0), asNum(kw.y, 50), asNum(kw.z, 0)] : [asNum(pos[0], 0), asNum(pos[1], 50), asNum(pos[2], 0)];
        const r = asNum(kw.r ?? pos[3], 5.2);
        const h = asNum(kw.h ?? pos[4], 8.0);
        const mat = resolveMatSpec(kw.frame ?? kw.color, {}, "burnished_bronze");
        const glow = glowMat(asStr(kw.glow ?? kw.emissive, "#ffd26e"), 1.75);
        pCyl(x, y, z, r * 0.88, r * 0.84, h, glow, 10, name);
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          pBox(x + Math.cos(a) * r, y, z + Math.sin(a) * r, 0.60, h, 0.60, mat, a, name);
        }
        pTorus(x, y + h, z, r * 1.02, 0.32, mat, Math.PI * 0.5, 0, name);
        pDome(x, y + h, z, r * 1.06, h * 0.58, mat, name);
        return null;
      }
      case "palm_grove_planter": {
        constituentSet.add(name);
        const [x, y, z] = parsePosXYZ(pos, kw);
        const r = asNum(kw.r ?? pos[3], 3.2);
        const stone = resolveMatSpec(kw.stone, {}, "travertine");
        const trunk = resolveMatSpec("cedar_lattice", {}, "cedar_lattice");
        const leaf: ArchMaterialSpec = { color: asStr(kw.foliage ?? kw.color, "#4e7c38"), roughness: 0.82, metalness: 0.02 };
        pCyl(x, y, z, r, r * 1.05, 1.1, stone, 8, name);
        pCyl(x, y + 1.0, z, 0.42, 0.28, 5.2, trunk, 6, name);
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * Math.PI * 2;
          pStrut(x, y + 6.0, z, x + Math.cos(a) * 2.8, y + 6.6, z + Math.sin(a) * 2.8, 0.55, leaf, name);
        }
        return null;
      }
      case "statue_plinth": {
        constituentSet.add(name);
        const [x, y, z] = parsePosXYZ(pos, kw);
        const s = asNum(kw.scale ?? (kw.h ? asNum(kw.h, 6) / 6 : pos[3]), 1.0);
        const stone = resolveMatSpec(kw.stone, {}, "travertine");
        const bronze = resolveMatSpec(kw.bronze ?? kw.accent ?? kw.color, {}, "burnished_bronze");
        pBox(x, y, z, 3.2 * s, 2.2 * s, 3.2 * s, stone, 0, name);
        pCyl(x, y + 2.2 * s, z, 0.85 * s, 0.65 * s, 3.4 * s, bronze, 6, name);
        emitOp({ kind: "sphere", pos: [x, y + 6.2 * s, z], r: 0.72 * s, material: bronze, tag: name });
        return null;
      }
      case "aqueduct_arcade": {
        constituentSet.add(name);
        const [x, y, z] = kw.y !== undefined ? [asNum(kw.x, 0), asNum(kw.y, 0), asNum(kw.z, 0)] : [asNum(pos[0], 0), asNum(pos[1], 0), asNum(pos[2], 0)];
        const len = asNum(kw.span ?? kw.len ?? pos[3], 20);
        const h = asNum(kw.h ?? pos[4], 10);
        const arches = clamp(Math.round(asNum(kw.arches ?? pos[5], 4)), 2, 8);
        const ry = asNum(kw.ry, 0);
        const mat = resolveMatSpec(kw.stone ?? kw.color, kw, "travertine");
        const water: ArchMaterialSpec = { color: "#38b4c8", roughness: 0.10, opacity: 0.66 };
        const span = len / arches;
        for (let i = 0; i < arches; i++) {
          const [ax, az] = rotXZ(x, z, -len * 0.5 + (i + 0.5) * span, 0, ry);
          pArch(ax, y, az, span * 0.98, h, 2.0, mat, ry, name);
        }
        pBox(x, y + h, z, len, 0.7, 1.4, water, ry, name);
        return null;
      }
      case "solar_vane_array": {
        constituentSet.add(name);
        const [x, y, z] = kw.y !== undefined ? [asNum(kw.x, 0), asNum(kw.y, 45), asNum(kw.z, 0)] : [asNum(pos[0], 0), asNum(pos[1], 45), asNum(pos[2], 0)];
        const r = asNum(kw.r ?? pos[3], 7);
        const count = clamp(Math.round(asNum(kw.count ?? pos[4], 6)), 3, 12);
        const mat = resolveMatSpec(kw.color, kw, "glazed_lapis");
        const trim = resolveMatSpec(kw.accent ?? kw.trim, {}, "burnished_bronze");
        for (let i = 0; i < count; i++) {
          const a = (i / count) * Math.PI * 2;
          const vx = x + Math.cos(a) * r;
          const vz = z + Math.sin(a) * r;
          pBox(vx, y, vz, 0.28, 6.5, 2.2, mat, a, name, 0.22);
          pBox(vx, y + 6.4, vz, 0.36, 0.45, 2.4, trim, a, name, 0.22);
        }
        return null;
      }
      case "crystalline_prism_crown": {
        constituentSet.add(name);
        const [x, y, z] = kw.y !== undefined ? [asNum(kw.x, 0), asNum(kw.y, 60), asNum(kw.z, 0)] : [asNum(pos[0], 0), asNum(pos[1], 60), asNum(pos[2], 0)];
        const r = asNum(kw.r ?? pos[3], 5.5);
        const h = asNum(kw.h ?? pos[4], 18);
        const crystal: ArchMaterialSpec = { color: asStr(kw.color, "#68c7e8"), roughness: 0.08, metalness: 0.34, opacity: 0.58, emissive: asStr(kw.glow ?? kw.emissive, "#9be8ff"), emissiveIntensity: 1.0 };
        const gold = resolveMatSpec("burnished_bronze", {}, "burnished_bronze");
        pCone(x, y, z, r, h, crystal, 6, name);
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          pCone(x + Math.cos(a) * r * 0.58, y, z + Math.sin(a) * r * 0.58, r * 0.34, h * 0.62, crystal, 5, name, a);
        }
        pTorus(x, y + h * 0.35, z, r * 0.92, 0.26, gold, Math.PI * 0.5, 0, name);
        return null;
      }
      case "stepped_pylon": {
        constituentSet.add(name);
        const [x, y, z] = parsePosXYZ(pos, kw);
        const w = asNum(kw.w ?? pos[3], 5);
        const h = asNum(kw.h ?? pos[4], 16);
        const mat = resolveMatSpec(kw.color, kw, "kiln_basalt");
        const gold = resolveMatSpec(kw.accent ?? kw.trim, {}, "burnished_bronze");
        pBox(x, y, z, w, h * 0.55, w, mat, 0, name);
        pBox(x, y + h * 0.55, z, w * 0.78, h * 0.28, w * 0.78, mat, 0, name);
        pBox(x, y + h * 0.83, z, w * 0.56, h * 0.17, w * 0.56, gold, 0, name);
        return null;
      }

      // ---- 1-Line High-Level Defaults ----
      case "tower_default": {
        const totalH = clamp(arg(0, "height", 64), 20, 240);
        const baseW = clamp(arg(1, "width", 22), 10, 48);
        const col = argStr(2, "color", asStr(kw.primary, "#dccdb3"));
        const accent = argStr(3, "accent", asStr(kw.trim, "#c29248"));
        const glow = argStr(4, "glow", "#ffbc57");
        const tiers = totalH >= 120 ? 6 : totalH >= 75 ? 5 : 4;
        const secH = totalH / tiers;
        for (let i = 0; i < tiers; i++) {
          const frac = 1 - i * 0.12;
          const tw = baseW * frac;
          const y0 = i * secH;
          callBuiltin("ziggurat_tier", [], { y: y0, w: tw, d: tw, h: secH, color: col, trim: accent, taper: 0.92 });
          callBuiltin("lancet_window_bay", [], { x: 0, y: y0 + 1, z: tw * 0.48, w: tw * 0.76, h: secH * 0.76, bays: 4, color: accent, glow });
          callBuiltin("lancet_window_bay", [], { x: 0, y: y0 + 1, z: -tw * 0.48, w: tw * 0.76, h: secH * 0.76, bays: 4, color: accent, glow, ry: Math.PI });
        }
        callBuiltin("lantern_crown", [], { y: totalH, r: baseW * 0.22, h: Math.max(6, totalH * 0.10), color: accent, glow });
        return null;
      }
      case "ziggurat_default": {
        const tiers = clamp(Math.round(asNum(kw.tiers ?? pos[0], 5)), 3, 9);
        const baseW = clamp(asNum(kw.width ?? kw.base_width ?? pos[1], 32), 14, 54);
        const totalH = clamp(asNum(kw.height ?? pos[2], 96), 28, 250);
        const col = argStr(3, "color", asStr(kw.primary, "#c9ae82"));
        const trim = argStr(4, "trim", "#3b3532");
        const accent = argStr(5, "accent", "#c29248");
        const glow = argStr(6, "glow", "#ffaa44");
        const secH = totalH / tiers;
        for (let i = 0; i < tiers; i++) {
          const tw = baseW * (1 - i * (0.64 / tiers));
          const y0 = i * secH;
          callBuiltin("ziggurat_tier", [], { y: y0, w: tw, d: tw, h: secH, color: i % 2 === 0 ? col : trim, trim: accent, taper: 0.84 });
          if (i % 2 === 1) {
            callBuiltin("hanging_garden_terrace", [], { y: y0 + secH, w: tw * 0.84, d: tw * 0.84, planter: col });
          }
        }
        callBuiltin("flying_buttress", [], { y: 0, rInner: baseW * 0.48, rOuter: baseW * 0.68, h: secH * 1.35, count: 4, color: trim, accent });
        callBuiltin("observatory_armillary", [], { y: totalH, r: baseW * 0.16, color: accent, glow });
        return null;
      }
      default:
        throw new SandboxSafetyError(`Unknown ArchCode function '${name}'`);
    }
  };

  const applyBinOp = (op: string, l: ArchVal, r: ArchVal): ArchVal => {
    switch (op) {
      case "+": {
        if (typeof l === "string" || typeof r === "string") {
          const out = `${l ?? ""}${r ?? ""}`;
          if (out.length > ARCH_BUDGETS.MAX_STR_LEN) {
            capped = true;
            throw new SandboxSafetyError(`String length exceeds cap (${ARCH_BUDGETS.MAX_STR_LEN}).`, false);
          }
          return out;
        }
        if (Array.isArray(l) && Array.isArray(r)) {
          if (l.length + r.length > ARCH_BUDGETS.MAX_SEQ_LEN) {
            capped = true;
            throw new SandboxSafetyError(`Sequence length exceeds cap (${ARCH_BUDGETS.MAX_SEQ_LEN}).`, false);
          }
          return [...l, ...r];
        }
        return checkNum(asNum(l, 0) + asNum(r, 0), "+");
      }
      case "-": return checkNum(asNum(l, 0) - asNum(r, 0), "-");
      case "*": {
        // Hard-cap string & list repetition BEFORE allocating (blocks `"a" * 10**8` & `[0] * 10**8` DoS!)
        if (typeof l === "string" && typeof r === "number") {
          const n = Math.trunc(r);
          if (n <= 0) return "";
          if (l.length * n > ARCH_BUDGETS.MAX_STR_LEN) {
            capped = true;
            throw new SandboxSafetyError(`String repetition exceeds cap (${ARCH_BUDGETS.MAX_STR_LEN}).`, false);
          }
          return l.repeat(n);
        }
        if (typeof r === "string" && typeof l === "number") {
          const n = Math.trunc(l);
          if (n <= 0) return "";
          if (r.length * n > ARCH_BUDGETS.MAX_STR_LEN) {
            capped = true;
            throw new SandboxSafetyError(`String repetition exceeds cap (${ARCH_BUDGETS.MAX_STR_LEN}).`, false);
          }
          return r.repeat(n);
        }
        if (Array.isArray(l) && typeof r === "number") {
          const n = Math.trunc(r);
          if (n <= 0) return [];
          if (l.length * n > ARCH_BUDGETS.MAX_SEQ_LEN) {
            capped = true;
            throw new SandboxSafetyError(`Sequence repetition exceeds cap (${ARCH_BUDGETS.MAX_SEQ_LEN}).`, false);
          }
          const out: ArchVal[] = [];
          for (let k = 0; k < n; k++) out.push(...l);
          return out;
        }
        if (Array.isArray(r) && typeof l === "number") {
          const n = Math.trunc(l);
          if (n <= 0) return [];
          if (r.length * n > ARCH_BUDGETS.MAX_SEQ_LEN) {
            capped = true;
            throw new SandboxSafetyError(`Sequence repetition exceeds cap (${ARCH_BUDGETS.MAX_SEQ_LEN}).`, false);
          }
          const out: ArchVal[] = [];
          for (let k = 0; k < n; k++) out.push(...r);
          return out;
        }
        return checkNum(asNum(l, 0) * asNum(r, 0), "*");
      }
      case "/": {
        const denom = asNum(r, 0);
        if (Math.abs(denom) < 1e-12) throw new SandboxSafetyError("Division by zero in ArchCode.");
        return checkNum(asNum(l, 0) / denom, "/");
      }
      case "//": {
        const denom = asNum(r, 0);
        if (Math.abs(denom) < 1e-12) throw new SandboxSafetyError("Floor division by zero in ArchCode.");
        return checkNum(Math.floor(asNum(l, 0) / denom), "//");
      }
      case "%": {
        if (typeof l === "string" || typeof r === "string") {
          throw new SandboxSafetyError("String '%' formatting is disallowed in ArchCode sandbox.");
        }
        const denom = asNum(r, 0);
        if (Math.abs(denom) < 1e-12) throw new SandboxSafetyError("Modulo by zero in ArchCode.");
        return checkNum(asNum(l, 0) % denom, "%");
      }
      case "**": {
        const base = asNum(l, 0);
        const exp = asNum(r, 1);
        // Reject overflow BEFORE computing (blocks `x = x ** 16` exponential blowup!)
        if (Math.abs(base) > ARCH_BUDGETS.MAX_POW_BASE || Math.abs(exp) > ARCH_BUDGETS.MAX_POW_EXP) {
          capped = true;
          throw new SandboxSafetyError(`Exponentiation (${base} ** ${exp}) exceeds safety bounds.`, false);
        }
        const res = Math.pow(base, exp);
        return checkNum(res, "**");
      }
      case "<": return asNum(l, 0) < asNum(r, 0);
      case "<=": return asNum(l, 0) <= asNum(r, 0);
      case ">": return asNum(l, 0) > asNum(r, 0);
      case ">=": return asNum(l, 0) >= asNum(r, 0);
      case "==": return l === r;
      case "!=": return l !== r;
      case "in": return Array.isArray(r) ? r.includes(l) : typeof r === "string" ? r.includes(String(l)) : false;
      case "not in": return Array.isArray(r) ? !r.includes(l) : typeof r === "string" ? !r.includes(String(l)) : true;
      default: return 0;
    }
  };

  const evalExpr = (node: ExprNode, env: Env): ArchVal => {
    bumpOp();
    switch (node.kind) {
      case "num": return checkNum(node.v, "literal");
      case "str": return node.v;
      case "bool": return node.v;
      case "none": return null;
      case "ident": {
        const v = resolveEnv(env, node.name);
        if (v !== undefined) return v;
        if (node.name === "pi") return Math.PI;
        if (node.name === "tau") return Math.PI * 2;
        throw new SandboxSafetyError(`Undefined variable '${node.name}'`);
      }
      case "list": {
        if (node.items.length > ARCH_BUDGETS.MAX_SEQ_LEN) {
          capped = true;
          throw new SandboxSafetyError(`List length exceeds cap (${ARCH_BUDGETS.MAX_SEQ_LEN}).`, true);
        }
        return node.items.map((it) => evalExpr(it, env));
      }
      case "listcomp": {
        const iterVal = evalExpr(node.iter, env);
        if (!Array.isArray(iterVal)) return [];
        const out: ArchVal[] = [];
        for (const item of iterVal) {
          bumpOp();
          if (out.length >= ARCH_BUDGETS.MAX_LOOP_ITERS) {
            capped = true;
            throw new SandboxSafetyError("List comprehension exceeded cap.", true);
          }
          const subEnv: Env = { vars: new Map(), parent: env };
          if (node.targets.length > 1 && Array.isArray(item)) {
            for (let i = 0; i < node.targets.length; i++) subEnv.vars.set(node.targets[i]!, item[i] ?? null);
          } else {
            subEnv.vars.set(node.targets[0]!, item);
          }
          if (!node.cond || isTruthy(evalExpr(node.cond, subEnv))) {
            out.push(evalExpr(node.elt, subEnv));
          }
        }
        return out;
      }
      case "dict": {
        const obj: Record<string, ArchVal> = {};
        for (const [kNode, vNode] of node.entries) {
          obj[String(evalExpr(kNode, env))] = evalExpr(vNode, env);
        }
        return obj;
      }
      case "lambda": {
        return { __fn: true, params: node.params, body: [], exprBody: node.body, closure: env };
      }
      case "unary": {
        const val = evalExpr(node.arg, env);
        if (node.op === "-") return checkNum(-asNum(val, 0));
        if (node.op === "+") return checkNum(+asNum(val, 0));
        if (node.op === "not") return !isTruthy(val);
        return val;
      }
      case "ternary":
        return isTruthy(evalExpr(node.cond, env)) ? evalExpr(node.thenExpr, env) : evalExpr(node.elseExpr, env);
      case "index": {
        const obj = evalExpr(node.obj, env);
        const idx = evalExpr(node.idx, env);
        if (Array.isArray(obj) && typeof idx === "number") {
          const i = idx < 0 ? obj.length + idx : idx;
          return obj[Math.trunc(i)] ?? null;
        }
        if (typeof obj === "string" && typeof idx === "number") {
          const i = idx < 0 ? obj.length + idx : idx;
          return obj[Math.trunc(i)] ?? "";
        }
        if (obj && typeof obj === "object" && !Array.isArray(obj) && !isArchFn(obj)) {
          return (obj as Record<string, ArchVal>)[String(idx)] ?? null;
        }
        return null;
      }
      case "slice": {
        const obj = evalExpr(node.obj, env);
        const lo = node.lo ? Math.trunc(asNum(evalExpr(node.lo, env), 0)) : undefined;
        const hi = node.hi ? Math.trunc(asNum(evalExpr(node.hi, env), 0)) : undefined;
        if (Array.isArray(obj)) return obj.slice(lo, hi);
        if (typeof obj === "string") return obj.slice(lo, hi);
        return [];
      }
      case "bin": {
        if (node.op === "and") {
          const l = evalExpr(node.left, env);
          return isTruthy(l) ? evalExpr(node.right, env) : l;
        }
        if (node.op === "or") {
          const l = evalExpr(node.left, env);
          return isTruthy(l) ? l : evalExpr(node.right, env);
        }
        return applyBinOp(node.op, evalExpr(node.left, env), evalExpr(node.right, env));
      }
      case "call": {
        const posVals = node.posArgs.map((a) => evalExpr(a, env));
        const kwVals: Record<string, ArchVal> = {};
        for (const [k, vExpr] of node.kwArgs) kwVals[k] = evalExpr(vExpr, env);
        const localVal = resolveEnv(env, node.callee);
        if (isArchFn(localVal)) {
          return evalUserFn(localVal, posVals, kwVals);
        }
        return callBuiltin(node.callee, posVals, kwVals);
      }
    }
  };

  const execStmt = (stmt: StmtNode, env: Env): void => {
    bumpOp();
    switch (stmt.kind) {
      case "pass": return;
      case "break": throw new ControlFlowSignal("break");
      case "continue": throw new ControlFlowSignal("continue");
      case "return": throw new ControlFlowSignal("return", stmt.expr ? evalExpr(stmt.expr, env) : null);
      case "expr": {
        evalExpr(stmt.expr, env);
        return;
      }
      case "assign": {
        const val = evalExpr(stmt.expr, env);
        if (stmt.targets.length > 1 && Array.isArray(val)) {
          for (let i = 0; i < stmt.targets.length; i++) env.vars.set(stmt.targets[i]!, val[i] ?? null);
          return;
        }
        const name = stmt.targets[0]!;
        if (stmt.op === "=") {
          env.vars.set(name, val);
        } else {
          const prev = resolveEnv(env, name) ?? 0;
          const opChar = stmt.op[0]!;
          env.vars.set(name, applyBinOp(opChar, prev, val));
        }
        return;
      }
      case "for": {
        const iterVal = evalExpr(stmt.iter, env);
        if (!Array.isArray(iterVal)) return;
        let iterCount = 0;
        for (const item of iterVal) {
          iterCount++;
          if (iterCount > ARCH_BUDGETS.MAX_LOOP_ITERS) {
            capped = true;
            throw new SandboxSafetyError(`Loop exceeded safety cap (${ARCH_BUDGETS.MAX_LOOP_ITERS} iterations).`, true);
          }
          bumpOp();
          if (stmt.targets.length > 1 && Array.isArray(item)) {
            for (let i = 0; i < stmt.targets.length; i++) env.vars.set(stmt.targets[i]!, item[i] ?? null);
          } else {
            env.vars.set(stmt.targets[0]!, item);
          }
          try {
            for (const s of stmt.body) execStmt(s, env);
          } catch (sig) {
            if (sig instanceof ControlFlowSignal) {
              if (sig.type === "break") break;
              if (sig.type === "continue") continue;
            }
            throw sig;
          }
        }
        return;
      }
      case "if": {
        for (const b of stmt.branches) {
          if (isTruthy(evalExpr(b.cond, env))) {
            for (const s of b.body) execStmt(s, env);
            return;
          }
        }
        if (stmt.elseBody) {
          for (const s of stmt.elseBody) execStmt(s, env);
        }
        return;
      }
      case "def": {
        env.vars.set(stmt.name, { __fn: true, params: stmt.params, body: stmt.body, closure: env });
        return;
      }
    }
  };

  const rootEnv: Env = { vars: new Map() };
  try {
    for (const stmt of ast) execStmt(stmt, rootEnv);
  } catch (err) {
    if (err instanceof SandboxSafetyError) {
      if (err.isCap) warnings.push(err.message);
      else errors.push(err.message);
    } else if (!(err instanceof ControlFlowSignal)) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  const width = Number.isFinite(minX) && Number.isFinite(maxX) ? Number(Math.max(0.1, maxX - minX).toFixed(2)) : 0;
  const depth = Number.isFinite(minZ) && Number.isFinite(maxZ) ? Number(Math.max(0.1, maxZ - minZ).toFixed(2)) : 0;
  const height = Number(Math.max(0, maxY).toFixed(2));

  return {
    valid: errors.length === 0 && primitives.length > 0,
    primitives,
    opsUsed,
    trianglesEst,
    capped,
    constituentModels: Array.from(constituentSet).sort(),
    bounds: { width, depth, height },
    errors,
    warnings,
  };
}

// ---------------------------------------------------------------- Main 5-Channel PBR Compiler & Studio Turntable

/**
 * Compile ANY `BlueprintSpec` (`modularStack` primary path, direct `primitives[]` IR, live `archCode`,
 * or declarative `sections` + `appendages` + `customColors`) into watertight 5-channel PBR Three.js
 * geometry grounded at `y = 0` with box-projected UVs.
 */
export function compileBlueprintGeometry(spec: BlueprintSpec): CompiledBlueprintGeometry {
  if (spec.modularStack) {
    return compileModularBuilding(spec.modularStack);
  }
  if (Array.isArray(spec.primitives) && spec.primitives.length > 0) {
    return compilePrimitivesIR(spec.primitives, "primitives", false);
  }
  if (typeof spec.archCode === "string" && spec.archCode.trim().length > 0) {
    const res = compileArchCodeTS(spec.archCode);
    if (res.primitives.length > 0) {
      return compilePrimitivesIR(res.primitives, "archCode", res.capped);
    }
  }
  return compileDeclarativeSpec(spec);
}

/**
 * Build a ready-to-render 5-channel textured PBR `THREE.Group` (`solid + metallic + glazed + emissive + glass`)
 * using the shared procedural Cyber-Sumer PBR texture suite (`createSkyscraperPbrTextures`) for the 3D
 * Blueprint Studio turntable. Attaches `group.userData.{bounds, stats, compiled, disposeTextures}`.
 */
export function buildBlueprintPreviewGroup(spec: BlueprintSpec, nightMode = false): THREE.Group {
  const compiled = compileBlueprintGeometry(spec);
  const pbr = createSkyscraperPbrTextures(8);
  const group = new THREE.Group();
  group.name = `blueprint-preview:${spec.id}`;

  // 1. Matte Carved Ashlar Masonry / Terracotta / Timber / Foliage (`roughnessMap` governs 0.72..0.92)
  const solidMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 1.0,
    metalness: 0.06,
  });
  applySkyscraperChannelTextures(solidMat, pbr.solid);
  const solidMesh = new THREE.Mesh(compiled.solidGeometry, solidMat);
  solidMesh.name = "blueprint-solid";
  solidMesh.castShadow = true;
  solidMesh.receiveShadow = true;
  group.add(solidMesh);

  // 2. Gleaming Fluted Hammered Metal (`roughnessMap` governs 0.22..0.46; balanced metalness preserves bronze/copper chroma)
  if (compiled.metallicGeometry) {
    const metalMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 1.0,
      metalness: 0.56,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    applySkyscraperChannelTextures(metalMat, pbr.metallic);
    const metalMesh = new THREE.Mesh(compiled.metallicGeometry, metalMat);
    metalMesh.name = "blueprint-metallic";
    metalMesh.castShadow = true;
    metalMesh.receiveShadow = true;
    group.add(metalMesh);
  }

  // 3. Glossy Ishtar-Gate Glazed Ceramic Tile (`roughnessMap` governs 0.14..0.34)
  if (compiled.glazedGeometry) {
    const glazedMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 1.0,
      metalness: 0.14,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    applySkyscraperChannelTextures(glazedMat, pbr.glazed);
    const glazedMesh = new THREE.Mesh(compiled.glazedGeometry, glazedMat);
    glazedMesh.name = "blueprint-glazed";
    glazedMesh.castShadow = true;
    glazedMesh.receiveShadow = true;
    group.add(glazedMesh);
  }

  // 4. Luminous self-illuminated windows, lanterns, hearth vents & beacons
  const emissiveMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    color: nightMode ? 0xffffff : 0xefe5d4,
    toneMapped: !nightMode,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const emissiveMesh = new THREE.Mesh(compiled.emissiveGeometry, emissiveMat);
  emissiveMesh.name = "blueprint-emissive";
  group.add(emissiveMesh);

  // 5. Bronze-Mullioned Architectural Glazing & Translucent Turquoise Water (`roughnessMap` governs 0.09..0.48)
  if (compiled.glassGeometry) {
    const glassMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      transparent: true,
      opacity: nightMode ? 0.64 : 0.58,
      roughness: 1.0,
      metalness: 0.32,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1.5,
      polygonOffsetUnits: -1.5,
    });
    applySkyscraperChannelTextures(glassMat, pbr.glass);
    const glassMesh = new THREE.Mesh(compiled.glassGeometry, glassMat);
    glassMesh.name = "blueprint-glass";
    group.add(glassMesh);
  }

  group.userData.bounds = compiled.bounds;
  group.userData.stats = compiled.stats;
  group.userData.compiled = compiled;
  group.userData.disposeTextures = () => pbr.dispose();
  return group;
}

/** Curated `modular_v1` Starter Blueprints built from the 32-module Cyber-Sumer kit (18m guildhalls -> 149m maxed-out arcologies). */
export const SAMPLE_MODULAR_BLUEPRINTS: BlueprintSpec[] = STARTER_MODULAR_PRESETS.map((preset) => {
  const metrics = computeModularStackMetrics(preset.stack);
  return {
    id: preset.id,
    name: preset.name,
    tier: preset.tier,
    format: "modular_v1",
    modularStack: preset.stack,
    plan: "battered_ziggurat",
    baseWidth: metrics.baseWidthMeters,
    baseDepth: metrics.baseWidthMeters,
    sections: [],
    appendages: [],
    constituentModels: [
      preset.stack.base,
      ...Array.from(new Set(preset.stack.floors)),
      preset.stack.roof,
      ...(preset.stack.accent && preset.stack.accent !== "none" ? [preset.stack.accent] : []),
    ],
    paletteSummary: preset.stack.style,
    architectNote: preset.architectNote,
  };
});

// ---------------------------------------------------------------- Curated Showcase Blueprints (1:1 Python + TS Parity!)

/** Three curated Cyber-Sumer skyscraper blueprints (T4: 54m, T5: 102m, T6: 171m) verified in BOTH Python & TS! */
export const SAMPLE_BLUEPRINTS: BlueprintSpec[] = [
  {
    id: "eridu-hanging-spire-t4",
    name: "Hanging Garden Terrace Tower",
    tier: 4,
    plan: "chamfered_oct",
    baseWidth: 22,
    baseDepth: 22,
    paletteSummary: "Sunlit travertine, fired terracotta, glazed lapis & verdigris copper gardens",
    architectNote: "Stepped octagonal guild tower terraced with lush hanging gardens, cooling wind-catchers, and a copper-framed lantern dome.",
    constituentModels: ["ziggurat_tier", "colonnade_ring", "lancet_window_bay", "hanging_garden_terrace", "wind_catcher_tower", "lantern_crown"],
    archCode: `# Hanging Garden Terrace Tower (Tier 4 · 54m)
stone = palette("travertine")
clay = palette("fired_terracotta")
copper = palette("verdigris_copper")
bronze = palette("burnished_bronze")
lapis = palette("glazed_lapis")
glow = "#ffbc57"

colonnade_ring(y=0, r=11.4, h=11, count=12, color=stone, trim=bronze)
ziggurat_tier(y=0, w=20, d=20, h=14, color=stone, trim=bronze)
hanging_garden_terrace(y=14, w=18, d=18, planter=stone)

ziggurat_tier(y=14, w=16.5, d=16.5, h=15, color=clay, trim=copper)
lancet_window_bay(x=0, y=15.5, z=7.8, w=11, h=11, bays=4, frame=bronze, glow=glow)
lancet_window_bay(x=0, y=15.5, z=-7.8, w=11, h=11, bays=4, ry=pi, frame=bronze, glow=glow)
lancet_window_bay(x=7.8, y=15.5, z=0, w=11, h=11, bays=4, ry=pi * 0.5, frame=bronze, glow=glow)
lancet_window_bay(x=-7.8, y=15.5, z=0, w=11, h=11, bays=4, ry=-pi * 0.5, frame=bronze, glow=glow)
hanging_garden_terrace(y=29, w=14.5, d=14.5, planter=stone)

ziggurat_tier(y=29, w=13, d=13, h=14, color=stone, trim=lapis)
lancet_window_bay(x=0, y=30.5, z=6.0, w=8.4, h=10, bays=3, frame=bronze, glow=glow)
lancet_window_bay(x=0, y=30.5, z=-6.0, w=8.4, h=10, bays=3, ry=pi, frame=bronze, glow=glow)
wind_catcher_tower(x=-4.2, y=43, z=-4.2, w=2.8, h=8, color=stone, trim=copper)
wind_catcher_tower(x=4.2, y=43, z=-4.2, w=2.8, h=8, color=stone, trim=copper)
lantern_crown(y=43, r=4.8, h=7.0, frame=copper, glow=glow)
`,
    sections: [
      {
        widthRatio: 1.0,
        depthRatio: 1.0,
        height: 14,
        taperTop: 0.96,
        facade: "colonnade_arcade",
        windowPattern: "grand_arch_bays",
        materialPrimary: "travertine",
        materialTrim: "sandstone_ashlar",
        materialAccent: "burnished_bronze",
      },
      {
        widthRatio: 0.84,
        depthRatio: 0.84,
        height: 15,
        taperTop: 0.95,
        facade: "hanging_terrace",
        windowPattern: "amber_lanterns",
        materialPrimary: "travertine",
        materialTrim: "fired_terracotta",
        materialAccent: "verdigris_copper",
      },
      {
        widthRatio: 0.68,
        depthRatio: 0.68,
        height: 14,
        taperTop: 0.94,
        facade: "fluted_ribs",
        windowPattern: "amber_lanterns",
        materialPrimary: "sandstone_ashlar",
        materialTrim: "burnished_bronze",
        materialAccent: "verdigris_copper",
      },
      {
        widthRatio: 0.50,
        depthRatio: 0.50,
        height: 11,
        taperTop: 0.90,
        facade: "carved_relief",
        windowPattern: "observatory_oculus",
        materialPrimary: "alabaster_gold",
        materialTrim: "verdigris_copper",
        materialAccent: "burnished_bronze",
      },
    ],
    appendages: [
      { kind: "hanging_garden", atSection: 1, scale: 1.05, material: "verdigris_copper" },
      { kind: "wind_catcher", atSection: 3, scale: 0.95, material: "verdigris_copper" },
    ],
  },
  {
    id: "ur-twin-skybridge-t5",
    name: "Twin-Spire Skybridge Citadel",
    tier: 5,
    plan: "twin_tower",
    baseWidth: 30,
    baseDepth: 22,
    paletteSummary: "Warm sandstone ashlar, glazed lapis & burnished bronze diagrid",
    architectNote: "Dual trade spires unified aloft by twin arched bronze-and-glass skybridges and crowned with gilded obelisk needles.",
    constituentModels: ["ziggurat_tier", "arch_portal", "lancet_window_bay", "diagrid_shell", "skybridge_span", "obelisk_finial"],
    archCode: `# Twin-Spire Skybridge Citadel (Tier 5 · 102m)
sand = palette("sandstone_ashlar")
lapis = palette("glazed_lapis")
bronze = palette("burnished_bronze")
glass = "#243b4f"
cyan = "#63c8ff"

ziggurat_tier(y=0, w=28, d=19, h=14, color=sand, trim=bronze)
arch_portal(x=0, y=0, z=9.6, w=8, h=10, d=2.6, color=sand, glow="#ffbc57")

for side in [-8.2, 8.2]:
  for i in range(5):
    y0 = 14 + i * 14
    w = 10.6 - i * 1.1
    col = lerp_hex(sand, "#e6d3a7", i / 4)
    ziggurat_tier(x=side, y=y0, z=0, w=w, d=w * 1.15, h=14, color=col, trim=bronze)
    lancet_window_bay(x=side, y=y0 + 1.5, z=w * 0.56, w=w * 0.72, h=10.5, bays=3, frame=lapis, glow=cyan)
  diagrid_shell(x=side, y=28, z=0, r=5.4, h=28, ribs=8, color=bronze)
  obelisk_finial(x=side, y=84, z=0, w=4.4, h=18, color="#e6d3a7", glow="#ffe494")

skybridge_span(y=42, span=17, w=4.8, h=5.5, color=bronze, glass=glass, glow=cyan)
skybridge_span(y=68, span=16, w=4.2, h=4.8, color=lapis, glass=glass, glow="#ffcf72")
`,
    sections: [
      {
        widthRatio: 1.0,
        depthRatio: 1.0,
        height: 18,
        taperTop: 0.97,
        facade: "colonnade_arcade",
        windowPattern: "grand_arch_bays",
        materialPrimary: "sandstone_ashlar",
        materialTrim: "travertine",
        materialAccent: "burnished_bronze",
      },
      {
        widthRatio: 0.92,
        depthRatio: 0.90,
        height: 18,
        taperTop: 0.96,
        facade: "bronze_diagrid",
        windowPattern: "amber_lanterns",
        materialPrimary: "travertine",
        materialTrim: "burnished_bronze",
        materialAccent: "glazed_lapis",
      },
      {
        widthRatio: 0.84,
        depthRatio: 0.82,
        height: 18,
        taperTop: 0.96,
        facade: "stepped_curtain",
        windowPattern: "lapis_strips",
        materialPrimary: "smoked_obsidian_glass",
        materialTrim: "burnished_bronze",
        materialAccent: "glazed_lapis",
        emissiveColor: "#63c8ff",
      },
      {
        widthRatio: 0.74,
        depthRatio: 0.72,
        height: 17,
        taperTop: 0.94,
        facade: "vertical_fins",
        windowPattern: "amber_lanterns",
        materialPrimary: "sandstone_ashlar",
        materialTrim: "glazed_lapis",
        materialAccent: "burnished_bronze",
      },
      {
        widthRatio: 0.62,
        depthRatio: 0.62,
        height: 16,
        taperTop: 0.92,
        facade: "recessed_lancet",
        windowPattern: "lapis_strips",
        materialPrimary: "alabaster_gold",
        materialTrim: "burnished_bronze",
        materialAccent: "glazed_lapis",
      },
      {
        widthRatio: 0.50,
        depthRatio: 0.50,
        height: 15,
        taperTop: 0.88,
        facade: "carved_relief",
        windowPattern: "observatory_oculus",
        materialPrimary: "alabaster_gold",
        materialTrim: "burnished_bronze",
        materialAccent: "glazed_lapis",
      },
    ],
    appendages: [
      { kind: "skybridge", atSection: 2, scale: 1.08, material: "burnished_bronze" },
      { kind: "skybridge", atSection: 4, scale: 0.94, material: "glazed_lapis" },
      { kind: "cantilever_balcony", atSection: 3, scale: 0.95, material: "burnished_bronze" },
      { kind: "obelisk_spire", atSection: 5, scale: 1.0, material: "burnished_bronze" },
    ],
  },
  {
    id: "babylon-ziggurat-arcology-t6",
    name: "Sovereign Ziggurat Observatory",
    tier: 6,
    plan: "battered_ziggurat",
    baseWidth: 38,
    baseDepth: 38,
    paletteSummary: "Kiln basalt, alabaster gold, glazed lapis & celestial bronze",
    architectNote: "Monumental battered Cyber-Sumer ziggurat featuring flying buttresses, turquoise cascade, hanging gardens, helical promenade, geodesic dome & celestial armillary.",
    constituentModels: [
      "ziggurat_tier",
      "lancet_window_bay",
      "flying_buttress",
      "water_cascade_basin",
      "hanging_garden_terrace",
      "helical_stair_ribbon",
      "geodesic_dome",
      "observatory_armillary",
    ],
    archCode: `# Sovereign Ziggurat Observatory (Tier 6 · 171m)
basalt = palette("kiln_basalt")
clay = palette("fired_terracotta")
gold = palette("alabaster_gold")
bronze = palette("burnished_bronze")
amber = "#ffbc57"

for i in range(7):
  y0 = i * 21
  w = 34 - i * 3.6
  col = basalt if i % 2 == 0 else lerp_hex(clay, gold, i / 6)
  ziggurat_tier(y=y0, w=w, d=w, h=21, color=col, trim=bronze)
  lancet_window_bay(x=0, y=y0 + 3, z=w * 0.46, w=w * 0.68, h=14, bays=4, frame=bronze, glow=amber)
  lancet_window_bay(x=0, y=y0 + 3, z=-w * 0.46, w=w * 0.68, h=14, bays=4, ry=pi, frame=bronze, glow=amber)
  lancet_window_bay(x=w * 0.46, y=y0 + 3, z=0, w=w * 0.68, h=14, bays=4, ry=pi * 0.5, frame=bronze, glow=amber)
  lancet_window_bay(x=-w * 0.46, y=y0 + 3, z=0, w=w * 0.68, h=14, bays=4, ry=-pi * 0.5, frame=bronze, glow=amber)
  if i == 2 or i == 4:
    hanging_garden_terrace(y=y0 + 21, w=w * 0.84, d=w * 0.84, planter="#dccdb3")

flying_buttress(y=0, rInner=16.8, rOuter=24.2, h=40, count=4, color=basalt, accent=bronze)
water_cascade_basin(x=0, y=0, z=16.5, w=5.8, h=42, stone="#224a7a", water="#38b4c8")
helical_stair_ribbon(y=42, r=12.5, h=63, turns=1.5, color=bronze)
geodesic_dome(y=147, r=7.8, h=8.0, color=bronze, glass="#2c5d82", glow="#78d8ff")
observatory_armillary(y=155, r=6.6, color=bronze, glow="#ffe494")
`,
    sections: [
      {
        widthRatio: 1.0,
        depthRatio: 1.0,
        height: 22,
        taperTop: 0.84,
        facade: "colonnade_arcade",
        windowPattern: "grand_arch_bays",
        materialPrimary: "kiln_basalt",
        materialTrim: "travertine",
        materialAccent: "burnished_bronze",
      },
      {
        widthRatio: 0.88,
        depthRatio: 0.88,
        height: 22,
        taperTop: 0.84,
        facade: "carved_relief",
        windowPattern: "furnace_slits",
        materialPrimary: "fired_terracotta",
        materialTrim: "kiln_basalt",
        materialAccent: "burnished_bronze",
      },
      {
        widthRatio: 0.78,
        depthRatio: 0.78,
        height: 22,
        taperTop: 0.84,
        facade: "hanging_terrace",
        windowPattern: "amber_lanterns",
        materialPrimary: "travertine",
        materialTrim: "verdigris_copper",
        materialAccent: "burnished_bronze",
      },
      {
        widthRatio: 0.68,
        depthRatio: 0.68,
        height: 22,
        taperTop: 0.84,
        facade: "bronze_diagrid",
        windowPattern: "lapis_strips",
        materialPrimary: "kiln_basalt",
        materialTrim: "burnished_bronze",
        materialAccent: "glazed_lapis",
      },
      {
        widthRatio: 0.58,
        depthRatio: 0.58,
        height: 22,
        taperTop: 0.84,
        facade: "recessed_lancet",
        windowPattern: "amber_lanterns",
        materialPrimary: "sandstone_ashlar",
        materialTrim: "burnished_bronze",
        materialAccent: "glazed_lapis",
      },
      {
        widthRatio: 0.48,
        depthRatio: 0.48,
        height: 22,
        taperTop: 0.84,
        facade: "stepped_curtain",
        windowPattern: "grand_arch_bays",
        materialPrimary: "alabaster_gold",
        materialTrim: "glazed_lapis",
        materialAccent: "burnished_bronze",
      },
      {
        widthRatio: 0.38,
        depthRatio: 0.38,
        height: 21,
        taperTop: 0.84,
        facade: "vertical_fins",
        windowPattern: "amber_lanterns",
        materialPrimary: "alabaster_gold",
        materialTrim: "burnished_bronze",
        materialAccent: "verdigris_copper",
      },
      {
        widthRatio: 0.30,
        depthRatio: 0.30,
        height: 21,
        taperTop: 0.82,
        facade: "carved_relief",
        windowPattern: "observatory_oculus",
        materialPrimary: "kiln_basalt",
        materialTrim: "burnished_bronze",
        materialAccent: "alabaster_gold",
      },
    ],
    appendages: [
      { kind: "buttresses", atSection: 0, scale: 1.12, material: "kiln_basalt" },
      { kind: "water_cascade", atSection: 2, scale: 1.18, material: "glazed_lapis" },
      { kind: "hanging_garden", atSection: 4, scale: 1.12, material: "verdigris_copper" },
      { kind: "corner_turrets", atSection: 5, scale: 0.98, material: "burnished_bronze" },
      { kind: "astronomical_dome", atSection: 7, scale: 1.12, material: "verdigris_copper" },
    ],
  },
];
