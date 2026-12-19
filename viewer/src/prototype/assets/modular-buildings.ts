/**
 * OpenEridu — Museum-Grade 32-Module Stackable Cyber-Sumer Building Compiler (`modular-buildings.ts`)
 *
 * Implements ALL 31 hand-crafted, Castle-L3-grade Three.js architectural modules (+ "none" wings)
 * matching `openeridu/modular_catalog.json` and `openeridu/modules.py` 1:1:
 *   - 6 Grounded Podiums (stairs, vaulted bazaar, bastion, cloister court, kiln foundry, Ishtar portico)
 *   - 10 Sculpted Body Tiers (lancet ashlar, overhanging terracotta loggia, Ishtar lapis gallery,
 *     hanging garden terrace, buttressed nave, cedar mashrabiya atrium, octagonal rotunda drum,
 *     smelter/forge tier, peristyle treasury hall, corbeled chancery hall)
 *   - 6 Setback Transitions (stepped ziggurat collar, belvedere colonnade, palm oasis terrace,
 *     aqueduct cascade ledge, tiled cloister collar, bronze sky-gallery collar)
 *   - 6 Architectural Crowns (terracotta hipped lantern, 8-ribbed lapis dome, gilded armillary
 *     observatory, bronze stepped spire, twin-axis badgir wind-catchers, hanging oasis sanctuary)
 *   - 4 Side Wing Accents (none, corner watch turrets, flying stone buttresses, brazier pylons)
 *
 * Every module is 100% socket-snapped and structurally grounded (zero floating boxes), split
 * cleanly into 5 PBR channels (`solid`, `metallic`, `glazed`, `emissive`, `glass`), and receives
 * distortion-free world-space box-projected UVs via `applySkyscraperUVs(compiled, 3.2)`.
 */

import * as THREE from "three";
import { MeshComposer } from "./builder";
import { applySkyscraperUVs } from "./skyscraper-textures";
import {
  maxHeightForCityScore,
  MODULAR_MODULES_BY_ID,
  MODULAR_PALETTES_BY_ID,
  type ModularModuleDef,
  type ModularPaletteDef,
} from "./modular-catalog";
import type { ModularStackSpec } from "../types";
import type { CompiledBlueprintGeometry } from "./blueprint-compiler";

/** Exact uniform scale aligning 1 meter in `modular_catalog.json` to 0.42 world units (1:1 with `ARCH_PRIMITIVE_SCALE`). */
export const MODULAR_METERS_TO_WORLD = 0.42;

/** Resource discount ratio granted to peers adopting an existing city combination (`-15%`). */
export const ADOPTION_RESOURCE_DISCOUNT = 0.15;

/** Canonical maximum stacked floor/setback count matching Python `openeridu/modules.py` 1:1. */
export const MAX_STACK_FLOORS = 45;

export interface CanonicalModularStack {
  accent: string;
  base: string;
  floors: string[];
  roof: string;
  style: string;
}

export interface ModularStackMetrics {
  totalHeightMeters: number;
  baseWidthMeters: number;
  topWidthMeters: number;
  computeCost: number;
  tierCount: number;
  inferredTier: number;
  craftScore: number;
  daylightScore: number;
  canonicalHash: string;
}

export interface ModularStackValidation {
  valid: boolean;
  errors: string[];
  warnings: string[];
  normalized: CanonicalModularStack;
  metrics: ModularStackMetrics;
  maxHeightAllowedMeters?: number;
}

// ---------------------------------------------------------------- Pure-TS Synchronous SHA-256 (Browser + Node + Vitest)

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256HexSync(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(off + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15]! >>> 7) | (w[i - 15]! << 25)) ^ ((w[i - 15]! >>> 18) | (w[i - 15]! << 14)) ^ (w[i - 15]! >>> 3);
      const s1 = ((w[i - 2]! >>> 17) | (w[i - 2]! << 15)) ^ ((w[i - 2]! >>> 19) | (w[i - 2]! << 13)) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + SHA256_K[i]! + w[i]!) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7].map((v) => v.toString(16).padStart(8, "0")).join("");
}

// ---------------------------------------------------------------- Canonical Normalization, Metrics, Validation & Hash

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

/**
 * Normalize any `ModularStackSpec` (including legacy `palette`/`podium`/`tiers`/`crown`/`wings` aliases)
 * into the canonical 5-key combination object `{ accent, base, floors, roof, style }`.
 */
export function normalizeModularStack(raw: Partial<ModularStackSpec> | null | undefined): CanonicalModularStack {
  const s = raw ?? {};
  const style = String(s.style ?? s.palette ?? s.paletteId ?? "sumerian_travertine").trim() || "sumerian_travertine";
  const base = String(s.base ?? s.podium ?? "grand_stair_plinth").trim() || "grand_stair_plinth";
  const rawFloors = Array.isArray(s.floors) ? s.floors : Array.isArray(s.tiers) ? s.tiers : [];
  const floors = rawFloors.map((f) => String(f ?? "").trim()).filter((f) => f.length > 0);
  const roof = String(s.roof ?? s.crown ?? "terracotta_hipped_lantern").trim() || "terracotta_hipped_lantern";
  const accent = String(s.accent ?? s.wings ?? "none").trim() || "none";
  return { accent, base, floors, roof, style };
}

/** Compact sorted-key JSON string (`{"accent":...,"base":...,"floors":[...],"roof":...,"style":...}`). */
export function canonicalModularSpecJson(stack: Partial<ModularStackSpec>): string {
  const norm = normalizeModularStack(stack);
  // Keys strictly sorted alphabetically: accent, base, floors, roof, style
  return JSON.stringify({
    accent: norm.accent,
    base: norm.base,
    floors: norm.floors,
    roof: norm.roof,
    style: norm.style,
  });
}

/** Exact SHA-256 hex digest matching Python `openeridu/modules.py:canonical_modular_spec_hash` BIT-FOR-BIT! */
export function canonicalModularSpecHash(stack: Partial<ModularStackSpec>): string {
  return sha256HexSync(canonicalModularSpecJson(stack));
}

/**
 * Compute exact deterministic height, base/top footprint widths, compute weight, and calibrated
 * architectural craft/daylight scores matching Python `openeridu/modules.py` 1:1.
 */
export function computeModularStackMetrics(stack: Partial<ModularStackSpec>): ModularStackMetrics {
  const norm = normalizeModularStack(stack);
  const baseDef = MODULAR_MODULES_BY_ID.get(norm.base) ?? MODULAR_MODULES_BY_ID.get("grand_stair_plinth")!;
  const roofDef = MODULAR_MODULES_BY_ID.get(norm.roof) ?? MODULAR_MODULES_BY_ID.get("terracotta_hipped_lantern")!;
  const accentDef = MODULAR_MODULES_BY_ID.get(norm.accent) ?? MODULAR_MODULES_BY_ID.get("none")!;

  let floorHeightSum = 0;
  let floorComputeSum = 0;
  let curW = baseDef.topSocketMeters;
  let setbackCount = 0;
  let gardenOrWaterCount = 0;
  const uniqueFloorIds = new Set<string>();

  for (const fid of norm.floors) {
    const fDef = MODULAR_MODULES_BY_ID.get(fid);
    if (!fDef) continue;
    floorHeightSum += fDef.heightMeters;
    floorComputeSum += fDef.computeWeight;
    curW = Math.max(3.6, curW * (fDef.taperFactor || 0.95));
    uniqueFloorIds.add(fid);
    if (fDef.slot === "setback") setbackCount++;
    if (fDef.tags.includes("garden") || fDef.tags.includes("water") || fDef.tags.includes("palms")) {
      gardenOrWaterCount++;
    }
  }

  const totalHeightMeters = round1(baseDef.heightMeters + floorHeightSum + roofDef.heightMeters);
  const baseWidthMeters = round1(Math.max(baseDef.baseWidthMeters, accentDef.baseWidthMeters));
  const topWidthMeters = round1(curW);
  const computeCost = baseDef.computeWeight + floorComputeSum + roofDef.computeWeight + accentDef.computeWeight;

  const inferredTier =
    totalHeightMeters >= 125 ? 6 : totalHeightMeters >= 68 ? 5 : totalHeightMeters >= 32 ? 4 : 3;

  // Calibrated realistic Craft & Daylight scores (58..95 — NEVER lazily pinned at 100/100!)
  const varietyScore = Math.min(20, uniqueFloorIds.size * 4.5);
  const setbackScore = Math.min(14, setbackCount * 6.5);
  const gardenBonus = Math.min(10, gardenOrWaterCount * 4.5);
  const accentBonus = norm.accent !== "none" ? 6 : 0;
  const heightBalance = totalHeightMeters >= 16 ? 8 : 3;
  const craftScore = Math.round(Math.max(54, Math.min(96, 46 + varietyScore + setbackScore + gardenBonus + accentBonus + heightBalance)));

  // Daylight rises with setbacks, taper ratio, and botanical/loggia openings; slender tall stacks stay realistic (64..93)
  const taperRatio = Math.max(0, Math.min(1, (baseWidthMeters - topWidthMeters) / Math.max(1, baseWidthMeters)));
  const rawDaylight = 62 + taperRatio * 26 + Math.min(12, setbackCount * 4.5) + Math.min(8, gardenOrWaterCount * 3.5) - Math.max(0, (norm.floors.length - 12) * 0.65);
  const daylightScore = Math.round(Math.max(55, Math.min(94, rawDaylight)));

  return {
    totalHeightMeters,
    baseWidthMeters,
    topWidthMeters,
    computeCost,
    tierCount: norm.floors.length,
    inferredTier,
    craftScore,
    daylightScore,
    canonicalHash: canonicalModularSpecHash(norm),
  };
}

/**
 * Validate a `ModularStackSpec` against catalog slots, structural limits, and optional `cityScore`
 * logarithmic height ceiling (`maxHeightForCityScore(cityScore)`).
 */
export function validateModularStack(
  stack: Partial<ModularStackSpec>,
  opts?: { cityScore?: number; maxFloors?: number },
): ModularStackValidation {
  const norm = normalizeModularStack(stack);
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!MODULAR_PALETTES_BY_ID.has(norm.style)) {
    errors.push(`Unknown modular style palette '${norm.style}'.`);
  }

  const baseDef = MODULAR_MODULES_BY_ID.get(norm.base);
  if (!baseDef || baseDef.slot !== "podium") {
    errors.push(`Invalid base podium module '${norm.base}'.`);
  }

  const maxFloors = opts?.maxFloors ?? MAX_STACK_FLOORS;
  if (norm.floors.length === 0) {
    errors.push("Modular building must include at least 1 floor module.");
  } else if (norm.floors.length > maxFloors) {
    errors.push(`Floor count (${norm.floors.length}) exceeds maximum ${maxFloors}.`);
  }

  for (let i = 0; i < norm.floors.length; i++) {
    const fid = norm.floors[i]!;
    const fDef = MODULAR_MODULES_BY_ID.get(fid);
    if (!fDef || (fDef.slot !== "body" && fDef.slot !== "setback")) {
      errors.push(`Invalid floor[${i}] module '${fid}' (must be a 'body' or 'setback' module).`);
    }
  }

  const roofDef = MODULAR_MODULES_BY_ID.get(norm.roof);
  if (!roofDef || roofDef.slot !== "crown") {
    errors.push(`Invalid roof crown module '${norm.roof}'.`);
  }

  const accentDef = MODULAR_MODULES_BY_ID.get(norm.accent);
  if (!accentDef || accentDef.slot !== "wings") {
    errors.push(`Invalid accent wing module '${norm.accent}'.`);
  }

  const metrics = computeModularStackMetrics(norm);
  let maxHeightAllowedMeters: number | undefined;
  if (opts?.cityScore !== undefined && Number.isFinite(opts.cityScore)) {
    maxHeightAllowedMeters = maxHeightForCityScore(opts.cityScore);
    if (metrics.totalHeightMeters > maxHeightAllowedMeters + 0.05) {
      errors.push(
        `Building height ${metrics.totalHeightMeters.toFixed(1)}m exceeds score-gated ceiling ${maxHeightAllowedMeters.toFixed(1)}m for city score ${Math.round(opts.cityScore).toLocaleString("en-US")}.`,
      );
    }
  }

  if (metrics.totalHeightMeters > 260.0) {
    errors.push(`Building height ${metrics.totalHeightMeters.toFixed(1)}m exceeds global maximum 260.0m.`);
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    normalized: norm,
    metrics,
    maxHeightAllowedMeters,
  };
}

// ---------------------------------------------------------------- Color & Sculpting Helpers (Castle-L3 Craft Grammar!)

interface PBRBuckets {
  solid: MeshComposer;
  metallic: MeshComposer;
  glazed: MeshComposer;
  emissive: MeshComposer;
  glass: MeshComposer;
}

interface ResolvedPaletteHex {
  wall: number;
  wallDark: number;
  wallLight: number;
  stone: number;
  stoneDark: number;
  stoneLight: number;
  roof: number;
  roofDark: number;
  roofLight: number;
  glazed: number;
  glazedDark: number;
  metal: number;
  metalDark: number;
  timber: number;
  timberLight: number;
  glass: number;
  foliage: number;
  foliageDark: number;
  foliageLight: number;
  water: number;
  waterFoam: number;
  emissive: number;
  recess: number;
}

function parseHex(hex: string, fallback: number): number {
  const s = hex.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{6}$/.test(s)) return parseInt(s, 16);
  return fallback;
}

function shade(hex: number, factor: number): number {
  const r = Math.min(255, Math.max(0, Math.round(((hex >> 16) & 255) * factor)));
  const g = Math.min(255, Math.max(0, Math.round(((hex >> 8) & 255) * factor)));
  const b = Math.min(255, Math.max(0, Math.round((hex & 255) * factor)));
  return (r << 16) | (g << 8) | b;
}

function mixHex(a: number, b: number, t: number): number {
  const k = Math.min(1, Math.max(0, t));
  const r = Math.round(((a >> 16) & 255) + (((b >> 16) & 255) - ((a >> 16) & 255)) * k);
  const g = Math.round(((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * k);
  const bl = Math.round((a & 255) + ((b & 255) - (a & 255)) * k);
  return (r << 16) | (g << 8) | bl;
}

function resolvePalette(def: ModularPaletteDef): ResolvedPaletteHex {
  const wall = parseHex(def.wall, 0xd6c6a8);
  const stone = parseHex(def.stone, 0xb5a07d);
  const roof = parseHex(def.roof, 0x9a4830);
  const glazed = parseHex(def.glazed, 0x214574);
  const metal = parseHex(def.metal, 0xb9883c);
  const timber = parseHex(def.timber, 0x5b3c24);
  const glass = parseHex(def.glass, 0x26374a);
  const foliage = parseHex(def.foliage, 0x49753c);
  const water = parseHex(def.water, 0x3ba2b2);
  const emissive = parseHex(def.emissive, 0xffca6b);
  return {
    wall,
    wallDark: shade(wall, 0.84),
    wallLight: mixHex(wall, 0xf8f0e2, 0.22),
    stone,
    stoneDark: shade(stone, 0.78),
    stoneLight: mixHex(stone, 0xf3e8d4, 0.24),
    roof,
    roofDark: shade(roof, 0.76),
    roofLight: mixHex(roof, 0xf2c29b, 0.16),
    glazed,
    glazedDark: shade(glazed, 0.78),
    metal,
    metalDark: shade(metal, 0.75),
    timber,
    timberLight: mixHex(timber, 0xc29864, 0.30),
    glass,
    foliage,
    foliageDark: shade(foliage, 0.76),
    foliageLight: mixHex(foliage, 0xa8cf68, 0.30),
    water,
    waterFoam: mixHex(water, 0xe8fbff, 0.52),
    emissive,
    recess: 0x1a1513,
  };
}

const UNIT_BOX_GEO: THREE.BufferGeometry = (() => {
  const raw = new THREE.BoxGeometry(1, 1, 1);
  const nonIdx = raw.toNonIndexed();
  raw.dispose();
  nonIdx.computeVertexNormals();
  return nonIdx;
})();

const GROUNDED_BOX_GEO: THREE.BufferGeometry = (() => {
  const g = UNIT_BOX_GEO.clone();
  g.translate(0, 0.5, 0);
  return g;
})();

function box(
  m: MeshComposer,
  w: number,
  h: number,
  d: number,
  col: number,
  x: number,
  y: number,
  z: number,
  ry = 0,
  ao?: { bottom?: number; top?: number; jitter?: number },
): void {
  if (w <= 1e-4 || h <= 1e-4 || d <= 1e-4) return;
  m.addGeometry(GROUNDED_BOX_GEO, col, { x, y, z, ry, sx: w, sy: h, sz: d }, ao);
}

function cbox(
  m: MeshComposer,
  w: number,
  h: number,
  d: number,
  col: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  ao?: { bottom?: number; top?: number; jitter?: number },
): void {
  if (w <= 1e-4 || h <= 1e-4 || d <= 1e-4) return;
  m.addGeometry(UNIT_BOX_GEO, col, { x, y, z, rx, ry, rz, sx: w, sy: h, sz: d }, ao);
}

function taperedBox(
  m: MeshComposer,
  botW: number,
  topW: number,
  h: number,
  botD: number,
  topD: number,
  col: number,
  x: number,
  y: number,
  z: number,
  ry = 0,
): void {
  const bw = botW * 0.5;
  const bd = botD * 0.5;
  const tw = topW * 0.5;
  const td = topD * 0.5;
  const p = [
    [-bw, 0, bd],
    [bw, 0, bd],
    [bw, 0, -bd],
    [-bw, 0, -bd],
    [-tw, h, td],
    [tw, h, td],
    [tw, h, -td],
    [-tw, h, -td],
  ] as const;
  const q = (a: number, b: number, c: number, d: number) => [
    ...p[a]!, ...p[b]!, ...p[c]!,
    ...p[a]!, ...p[c]!, ...p[d]!,
  ];
  const verts = new Float32Array([
    ...q(0, 1, 5, 4), // +Z
    ...q(1, 2, 6, 5), // +X
    ...q(2, 3, 7, 6), // -Z
    ...q(3, 0, 4, 7), // -X
    ...q(4, 5, 6, 7), // Top
    ...q(3, 2, 1, 0), // Bottom
  ]);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(verts, 3));
  m.addGeometry(g, col, { x, y, z, ry });
  g.dispose();
}

function addStrut(
  m: MeshComposer,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  thick: number,
  col: number,
  depthThick?: number,
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-4) return;
  const dir = new THREE.Vector3(dx / len, dy / len, dz / len);
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  const g = new THREE.BoxGeometry(thick, len, depthThick ?? thick);
  g.applyQuaternion(quat);
  m.addGeometry(g, col, { x: (x0 + x1) * 0.5, y: (y0 + y1) * 0.5, z: (z0 + z1) * 0.5 });
  g.dispose();
}

function addOcta(
  m: MeshComposer,
  r: number,
  col: number,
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
  m.addGeometry(g, col, { x, y, z, sx, sy, sz, ry }, ao);
  g.dispose();
}

function addTorus(
  m: MeshComposer,
  r: number,
  tube: number,
  col: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  tubSegs = 16,
): void {
  const g = new THREE.TorusGeometry(r, tube, 6, tubSegs);
  m.addGeometry(g, col, { x, y, z, rx, ry, rz });
  g.dispose();
}

/**
 * Overhanging pitched terracotta tiled eave skirt around a square perimeter:
 * crisp sloped tile collar overhanging `overhang` outside `outerW`, with dark cedar rafter tails underneath!
 */
function addTiledEaveSkirt(
  b: PBRBuckets,
  pal: ResolvedPaletteHex,
  yBase: number,
  innerW: number,
  outerW: number,
  skirtH: number,
  raftersPerSide = 5,
): void {
  // Sloped 4-sided pitched roof collar via tapered frustum (hollowed clean visually by walls above/below)
  taperedBox(b.solid, outerW, innerW, skirtH, outerW, innerW, pal.roof, 0, yBase, 0);
  // Dark terracotta eave fascia lip + warm highlight ridge (strictly offset from frustum bottom/top so zero planes coincide)
  const fasciaH = Math.max(0.065, skirtH * 0.15);
  box(b.solid, outerW + 0.08, fasciaH, outerW + 0.08, pal.roofDark, 0, yBase - 0.032, 0);
  const ridgeH = Math.max(0.07, skirtH * 0.16);
  box(b.solid, innerW + 0.18, ridgeH, innerW + 0.18, pal.roofLight, 0, yBase + skirtH - ridgeH + 0.024, 0);
  // Exposed dark cedar rafter tails projecting beneath the eaves on all 4 flanks (tucked inside fascia lip)
  const overhang = Math.max(0.12, (outerW - innerW) * 0.5);
  const rafterLen = Math.max(0.10, overhang * 0.82);
  for (let side = 0; side < 4; side++) {
    const ry = (side * Math.PI) * 0.5;
    const sinR = Math.sin(ry);
    const cosR = Math.cos(ry);
    for (let k = 0; k < raftersPerSide; k++) {
      const f = raftersPerSide <= 1 ? 0 : (k / (raftersPerSide - 1) - 0.5) * (innerW * 0.82);
      const localZ = innerW * 0.5 + overhang * 0.40;
      const rx = f * cosR + localZ * sinR;
      const rz = -f * sinR + localZ * cosR;
      box(b.solid, 0.085, 0.09, rafterLen, pal.timber, rx, yBase - 0.105, rz, ry);
    }
  }
}

/**
 * Hand-crafted recessed arched architectural window bay (Castle-L3 quality — NEVER flat painted rectangles!):
 * projecting carved stone sill, recessed dark shadow frame, arched hood voussoir, glowing warm sash
 * OR mullioned glazing pane, and vertical bronze/cedar mullion bar.
 * Every depth plane (back AND front) is strictly monotonic and separated by >= 0.012u -> ZERO Z-fighting!
 */
function addRecessedArchedWindow(
  b: PBRBuckets,
  pal: ResolvedPaletteHex,
  cx: number,
  y: number,
  cz: number,
  ry: number,
  winW: number,
  winH: number,
  mode: "emissive" | "glass" | "ember" = "emissive",
): void {
  const sinR = Math.sin(ry);
  const cosR = Math.cos(ry);
  const place = (lx: number, ly: number, lz: number): [number, number, number] => [
    cx + lx * cosR + lz * sinR,
    y + ly,
    cz - lx * sinR + lz * cosR,
  ];

  // Outer carved stone sill [-0.070..+0.210], side jambs [-0.050..+0.140], hood1 [-0.090..+0.170], hood2 [-0.030..+0.200]
  const jambW = Math.max(0.07, winW * 0.16);
  const [sx, sy, sz] = place(0, -0.07, 0.070);
  box(b.solid, winW + jambW * 2.1, 0.085, 0.28, pal.stoneLight, sx, sy, sz, ry);

  for (const side of [-1, 1]) {
    const [jx, jy, jz] = place(side * (winW * 0.5 + jambW * 0.45), -0.005, 0.045);
    box(b.solid, jambW, winH * 0.84, 0.19, pal.stoneLight, jx, jy, jz, ry);
  }
  // Pointed/stepped Sumerian arch hood crown over window
  const [hx1, hy1, hz1] = place(0, winH * 0.80, 0.040);
  box(b.solid, winW + jambW * 1.9, winH * 0.135, 0.26, pal.stoneLight, hx1, hy1, hz1, ry);
  const [hx2, hy2, hz2] = place(0, winH * 0.915, 0.085);
  box(b.solid, winW * 0.76, winH * 0.12, 0.23, pal.stone, hx2, hy2, hz2, ry);

  // Deep dark shadow recess backing [-0.015..+0.045] (proud +0.045 outside wall face)
  const [rx, ry0, rz] = place(0, 0.018, 0.015);
  box(b.solid, winW * 0.96, winH * 0.80, 0.06, pal.recess, rx, ry0, rz, ry);

  // Glowing warm sash or mullioned glass pane set strictly proud of recess backing
  if (mode === "glass") {
    // Inner warm glow [+0.057..+0.081], outer DoubleSide glass [+0.094..+0.116] (zero coplanar faces!)
    const [ex, ey, ez] = place(0, 0.10, 0.069);
    box(b.emissive, winW * 0.64, winH * 0.58, 0.024, pal.emissive, ex, ey, ez, ry, { bottom: 0.94, top: 1.06, jitter: 0.02 });
    const [gx, gy, gz] = place(0, 0.05, 0.105);
    box(b.glass, winW * 0.82, winH * 0.74, 0.022, pal.glass, gx, gy, gz, ry);
  } else {
    // Glowing pane [+0.032..+0.082] (back embedded inside recess, front +0.037 proud!)
    const [gx, gy, gz] = place(0, 0.05, 0.057);
    const col = mode === "ember" ? 0xff7632 : pal.emissive;
    box(b.emissive, winW * 0.78, winH * 0.73, 0.050, col, gx, gy, gz, ry, { bottom: 0.92, top: 1.08, jitter: 0.02 });
  }

  // Central bronze mullion [+0.128..+0.168] + horizontal transom [+0.138..+0.156] (staggered so crossing never Z-fights!)
  const [mx, my, mz] = place(0, 0.032, 0.148);
  box(b.metallic, Math.max(0.04, winW * 0.08), winH * 0.77, 0.040, pal.metal, mx, my, mz, ry);
  const [tx, ty, tz] = place(0, winH * 0.47, 0.147);
  box(b.metallic, winW * 0.86, Math.max(0.04, winH * 0.055), 0.018, pal.metal, tx, ty, tz, ry);
}

/** Add a row of `count` recessed arched windows evenly spaced across all 4 walls of a square chamber. */
function addFourSideWindows(
  b: PBRBuckets,
  pal: ResolvedPaletteHex,
  y: number,
  wallW: number,
  winH: number,
  count: number,
  mode: "emissive" | "glass" | "ember" = "emissive",
): void {
  const usable = wallW * 0.74;
  const spacing = usable / Math.max(1, count);
  const winW = Math.min(spacing * 0.56, winH * 0.62);
  for (let side = 0; side < 4; side++) {
    const ry = side * Math.PI * 0.5;
    const sinR = Math.sin(ry);
    const cosR = Math.cos(ry);
    for (let i = 0; i < count; i++) {
      const lx = -usable * 0.5 + (i + 0.5) * spacing;
      const lz = wallW * 0.5;
      const wx = lx * cosR + lz * sinR;
      const wz = -lx * sinR + lz * cosR;
      addRecessedArchedWindow(b, pal, wx, y, wz, ry, winW, winH, mode);
    }
  }
}

/** Dressed ashlar corner quoins & pilasters anchoring all 4 vertical corners of a masonry tier. */
function addCornerPilasters(
  b: PBRBuckets,
  pal: ResolvedPaletteHex,
  y: number,
  w: number,
  h: number,
  pilW: number,
  col?: number,
): void {
  const c = col ?? pal.stoneLight;
  const off = w * 0.5 - pilW * 0.24;
  const baseH = Math.min(0.18, h * 0.12);
  const capH = Math.min(0.14, h * 0.09);
  const shaftH = Math.max(0.08, h - baseH - capH + 0.016);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      // Strictly non-coplanar mortised stacking: base -> embedded shaft -> capital
      box(b.solid, pilW * 1.24, baseH, pilW * 1.24, pal.stone, sx * off, y + 0.016, sz * off);
      box(b.solid, pilW, shaftH, pilW, c, sx * off, y + baseH, sz * off);
      box(b.metallic, pilW * 1.26, capH, pilW * 1.26, pal.metal, sx * off, y + h - capH - 0.016, sz * off);
    }
  }
}

/** Auto-fitted carved stone dentil cornice & transition collar sealing every socket seam cleanly with zero coplanar overlap! */
function addCarvedCornice(
  b: PBRBuckets,
  pal: ResolvedPaletteHex,
  yTop: number,
  w: number,
  accentGlazed = false,
): void {
  if (accentGlazed) {
    box(b.glazed, w + 0.15, 0.115, w + 0.15, pal.glazed, 0, yTop - 0.355, 0);
  }
  box(b.solid, w + 0.25, 0.125, w + 0.25, pal.stoneLight, 0, yTop - 0.255, 0);
  box(b.solid, w + 0.38, 0.100, w + 0.38, pal.stone, 0, yTop - 0.145, 0);
  // Subtle bronze fillet crowning the cornice edge cleanly below yTop (upper floor base embeds inside it!)
  box(b.metallic, w + 0.44, 0.052, w + 0.44, pal.metal, 0, yTop - 0.060, 0);
}

/** Refined multi-tier sculpted Mediterranean Cypress tree (grounded at `y` inside a planter or courtyard, zero crude cones!). */
function addCypressTree(b: PBRBuckets, pal: ResolvedPaletteHex, x: number, y: number, z: number, scale = 1.0): void {
  const s = scale;
  b.solid.cyl(0.06 * s, 0.09 * s, 0.38 * s, 5, pal.timber, x, y, z);
  const addTier = (r: number, h: number, hex: number, ox: number, ty: number, oz: number, seed: number, topRatio: number) => {
    const segs = 5;
    const verts: number[] = [];
    const push = (a: [number, number, number], c: [number, number, number], d: [number, number, number]) => {
      verts.push(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2]);
    };
    const mid: [number, number, number][] = [];
    const top: [number, number, number][] = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2 + seed * 0.7;
      const j1 = 0.88 + 0.18 * Math.abs(Math.sin(i * 2.3 + seed * 1.9));
      const j2 = 0.90 + 0.15 * Math.abs(Math.cos(i * 1.7 + seed * 2.4));
      mid.push([Math.cos(a) * r * j1, h * 0.32, Math.sin(a) * r * j1]);
      top.push([Math.cos(a) * r * topRatio * j2, h * 0.76, Math.sin(a) * r * topRatio * j2]);
    }
    const bot: [number, number, number] = [0, 0, 0];
    const apex: [number, number, number] = [0, h, 0];
    for (let i = 0; i < segs; i++) {
      const n = (i + 1) % segs;
      push(bot, mid[i]!, mid[n]!);
      push(mid[i]!, top[i]!, top[n]!);
      push(mid[i]!, top[n]!, mid[n]!);
      push(top[i]!, apex, top[n]!);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(verts), 3));
    b.solid.addGeometry(g, hex, { x: x + ox, y: ty, z: z + oz }, { bottom: 0.84, top: 1.12, jitter: 0.03 });
    g.dispose();
  };
  const seed = x * 1.9 + z * 2.7;
  addTier(0.28 * s, 0.64 * s, pal.foliageDark, 0, y + 0.24 * s, 0, seed, 0.72);
  addTier(0.24 * s, 0.64 * s, pal.foliage, 0.015 * s, y + 0.56 * s, -0.012 * s, seed + 1.2, 0.66);
  addTier(0.18 * s, 0.56 * s, pal.foliageLight, -0.01 * s, y + 0.88 * s, 0.01 * s, seed + 2.4, 0.56);
  addTier(0.12 * s, 0.44 * s, pal.foliageLight, 0, y + 1.18 * s, 0, seed + 3.6, 0.44);
}

/** Sculpted Mesopotamian Date Palm (curved segmented trunk + 6 graceful frond blades). */
function addDatePalm(b: PBRBuckets, pal: ResolvedPaletteHex, x: number, y: number, z: number, scale = 1.0, yaw = 0): void {
  const s = scale;
  const leanX = Math.cos(yaw) * 0.14 * s;
  const leanZ = Math.sin(yaw) * 0.14 * s;
  addStrut(b.solid, x, y, z, x + leanX * 0.5, y + 0.65 * s, z + leanZ * 0.5, 0.14 * s, pal.timber);
  addStrut(b.solid, x + leanX * 0.5, y + 0.65 * s, z + leanZ * 0.5, x + leanX, y + 1.30 * s, z + leanZ, 0.11 * s, pal.timberLight);
  const cx = x + leanX;
  const cy = y + 1.30 * s;
  const cz = z + leanZ;
  for (let k = 0; k < 6; k++) {
    const a = yaw + (k / 6) * Math.PI * 2;
    const tipX = cx + Math.cos(a) * 0.68 * s;
    const tipZ = cz + Math.sin(a) * 0.68 * s;
    addStrut(b.solid, cx, cy, cz, (cx + tipX) * 0.5, cy + 0.22 * s, (cz + tipZ) * 0.5, 0.13 * s, pal.foliageDark, 0.05 * s);
    addStrut(b.solid, (cx + tipX) * 0.5, cy + 0.22 * s, (cz + tipZ) * 0.5, tipX, cy - 0.04 * s, tipZ, 0.11 * s, k % 2 === 0 ? pal.foliage : pal.foliageLight, 0.04 * s);
  }
}

/** Sculpted corner brazier pedestal + bronze tripod bowl + glowing amber-ember flame pod. */
function addCornerBrazier(b: PBRBuckets, pal: ResolvedPaletteHex, x: number, y: number, z: number, scale = 1.0): void {
  const s = scale;
  box(b.solid, 0.34 * s, 0.44 * s + 0.015, 0.34 * s, pal.stone, x, y - 0.015, z);
  b.metallic.cyl(0.22 * s, 0.12 * s, 0.20 * s + 0.015, 8, pal.metal, x, y + 0.44 * s - 0.015, z);
  addOcta(b.emissive, 0.13 * s, pal.emissive, x, y + 0.72 * s, z, 0.85, 1.45, 0.85, 0, { bottom: 0.94, top: 1.08, jitter: 0.02 });
}

/** Classical fluted column with mortised stone plinth base + bronze capital abacus (zero coplanar seams!). */
function addFlutedColumn(b: PBRBuckets, pal: ResolvedPaletteHex, x: number, y: number, z: number, r: number, h: number): void {
  const baseH = Math.min(0.16, h * 0.12);
  const capH = Math.min(0.16, h * 0.12);
  box(b.solid, r * 2.5, baseH + 0.018, r * 2.5, pal.stoneLight, x, y - 0.018, z);
  b.solid.cyl(r * 0.88, r * 1.02, Math.max(0.16, h - baseH - capH + 0.032), 8, pal.wallLight, x, y + baseH - 0.016, z);
  box(b.metallic, r * 2.6, capH + 0.014, r * 2.6, pal.metal, x, y + h - capH, z);
}

// ---------------------------------------------------------------- 6 PODIUM MODULES (slot: "podium")

function buildPodiumModule(
  id: string,
  b: PBRBuckets,
  pal: ResolvedPaletteHex,
  baseW: number,
  topW: number,
  h: number,
): void {
  // Every podium grounds solidly at y = 0 with a broad dressed ashlar foundation apron
  const apronH = Math.min(0.28, h * 0.14);
  box(b.solid, baseW, apronH, baseW, pal.stoneDark, 0, 0, 0);

  switch (id) {
    case "bazaar_arcade_base": {
      const innerW = topW * 0.86;
      const bodyH = h - apronH;
      // Shadowed interior core behind open vaulted market arcades (mortised cleanly into apron & cornice)
      box(b.solid, innerW, bodyH - 0.04, innerW, pal.wallDark, 0, apronH - 0.045, 0);
      const colW = topW * 0.98;
      // 4-sided vaulted stone arcade piers + arched lintels + glowing market lanterns + overhanging cedar shop awnings
      for (let side = 0; side < 4; side++) {
        const ry = side * Math.PI * 0.5;
        const sinR = Math.sin(ry);
        const cosR = Math.cos(ry);
        const place = (lx: number, ly: number, lz: number): [number, number, number] => [
          lx * cosR + lz * sinR,
          ly,
          -lx * sinR + lz * cosR,
        ];
        const bays = 3;
        const span = colW * 0.86;
        const step = span / bays;
        // Interior arcade piers ONLY (recessed 0.03 inside entablature depth -> zero coplanar face!)
        for (let i = 1; i < bays; i++) {
          const lx = -span * 0.5 + i * step;
          const [px, py, pz] = place(lx, apronH - 0.015, colW * 0.5);
          box(b.solid, 0.28, bodyH * 0.74, 0.28, pal.stoneLight, px, py, pz, ry);
        }
        // Arcade entablature spandrel (proud of piers; ±X beams shortened inside ±Z beams -> zero corner overlap!)
        const spandrelLen = side % 2 === 0 ? colW + 0.10 : Math.max(0.4, colW - 0.42);
        const [ex, ey, ez] = place(0, apronH + bodyH * 0.70, colW * 0.5);
        box(b.solid, spandrelLen, bodyH * 0.18, 0.36, pal.wall, ex, ey, ez, ry);
        for (let i = 0; i < bays; i++) {
          const lx = -span * 0.5 + (i + 0.5) * step;
          const [gx, gy, gz] = place(lx, apronH + bodyH * 0.12, innerW * 0.5 + 0.02);
          box(b.solid, step * 0.62, bodyH * 0.54, 0.08, pal.recess, gx, gy, gz, ry);
          const [lx0, ly0, lz0] = place(lx, apronH + bodyH * 0.44, innerW * 0.5 + 0.14);
          box(b.emissive, step * 0.22, 0.22, 0.10, pal.emissive, lx0, ly0, lz0, ry);
        }
        // Sloped terracotta-and-cedar bazaar shop awning projecting out over the market walk
        const [ax, ay, az] = place(0, apronH + bodyH * 0.64, colW * 0.5 + 0.39);
        cbox(b.solid, span * 0.88, 0.09, 0.72, side % 2 === 0 ? pal.roof : pal.timberLight, ax, ay, az, 0.34, ry, 0);
      }
      addCornerPilasters(b, pal, apronH, colW + 0.22, bodyH - 0.38, 0.42);
      addCarvedCornice(b, pal, h, topW + 0.18, true);
      break;
    }

    case "fortified_bastion_base": {
      const bodyH = h - apronH;
      // Battered stone fortress plinth tapering strongly from apron to top socket (deep-mortised at apronH - 0.045)
      taperedBox(b.solid, baseW * 0.94, topW, bodyH - 0.035, baseW * 0.94, topW, pal.stone, 0, apronH - 0.045, 0);
      // Chamfered corner bastion quoins (staggered bottom at apronH - 0.015, clear of core & braziers!)
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          taperedBox(b.solid, 0.88, 0.66, bodyH * 0.90, 0.88, 0.66, pal.stoneLight, sx * (topW * 0.50), apronH - 0.015, sz * (topW * 0.50));
          addCornerBrazier(b, pal, sx * (baseW * 0.44), apronH - 0.014, sz * (baseW * 0.44), 0.78);
        }
      }
      // Recessed arched fortress gatehouse on +Z and -Z with dark portcullis & bronze studs (monotonic depth offsets)
      for (const sz of [-1, 1]) {
        const ry = sz > 0 ? 0 : Math.PI;
        const gz = sz * (topW * 0.5 + 0.18);
        box(b.solid, topW * 0.36, bodyH * 0.84, 0.42, pal.stoneLight, 0, apronH - 0.028, gz, ry);
        box(b.solid, topW * 0.22, bodyH * 0.62, 0.20, pal.recess, 0, apronH + 0.016, gz + sz * 0.145, ry);
        box(b.metallic, topW * 0.20, 0.10, 0.10, pal.metal, 0, apronH + bodyH * 0.52, gz + sz * 0.235, ry);
        for (const sx of [-1, 1]) {
          box(b.emissive, 0.12, 0.26, 0.10, pal.emissive, sx * (topW * 0.15), apronH + bodyH * 0.48, gz + sz * 0.28);
        }
      }
      // Projecting machicolation corbel brackets & crenellated parapet along upper rim
      const corbels = 6;
      for (let side = 0; side < 4; side++) {
        const ry = side * Math.PI * 0.5;
        const sinR = Math.sin(ry);
        const cosR = Math.cos(ry);
        for (let i = 0; i < corbels; i++) {
          const lx = ((i / (corbels - 1)) - 0.5) * (topW * 0.82);
          const lz = topW * 0.5 + 0.08;
          box(b.solid, 0.18, 0.22, 0.24, pal.stoneDark, lx * cosR + lz * sinR, h - 0.40, -lx * sinR + lz * cosR, ry);
        }
      }
      addCarvedCornice(b, pal, h, topW + 0.14, false);
      break;
    }

    case "courtyard_cloister_base": {
      const bodyH = h - apronH;
      const coreW = topW * 0.82;
      box(b.solid, coreW, bodyH - 0.06, coreW, pal.wall, 0, apronH - 0.02, 0);
      addFourSideWindows(b, pal, apronH + bodyH * 0.22, coreW, bodyH * 0.50, 2, "emissive");

      // Broad stone terrace apron holding turquoise reflecting pools on all 4 flanks (strictly clear of corner planters!)
      const ringHalf = (topW * 0.5 + baseW * 0.45) * 0.5;
      const poolLen = Math.max(0.6, Math.min(ringHalf * 1.10, baseW * 0.84 - 1.10));
      for (let side = 0; side < 4; side++) {
        const ry = side * Math.PI * 0.5;
        const sinR = Math.sin(ry);
        const cosR = Math.cos(ry);
        const pz = baseW * 0.43;
        box(b.glazed, poolLen + 0.16, 0.16, 0.56, pal.glazed, pz * sinR, apronH - 0.015, pz * cosR, ry);
        box(b.glass, poolLen, 0.065, 0.40, pal.water, pz * sinR, apronH + 0.115, pz * cosR, ry);
      }
      // 12 fluted peristyle columns inset cleanly clear of the glazed cornice frieze
      const colSpan = topW * 0.475;
      const offsets = [-colSpan, -colSpan * 0.35, colSpan * 0.35, colSpan];
      for (const ox of offsets) {
        for (const oz of offsets) {
          if (Math.abs(ox) < colSpan - 0.01 && Math.abs(oz) < colSpan - 0.01) continue;
          addFlutedColumn(b, pal, ox, apronH, oz, 0.15, bodyH - 0.30);
        }
      }
      // 4 sculpted cypress planters on the outer apron corners
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const cx = sx * (baseW * 0.42);
          const cz = sz * (baseW * 0.42);
          box(b.solid, 0.64, 0.28, 0.64, pal.stoneLight, cx, apronH - 0.012, cz);
          addCypressTree(b, pal, cx, apronH + 0.23, cz, 0.92);
        }
      }
      addCarvedCornice(b, pal, h, topW + 0.26, true);
      break;
    }

    case "kiln_foundry_plinth": {
      const bodyH = h - apronH;
      const botPlinthW = baseW * 0.90;
      taperedBox(b.solid, botPlinthW, topW, bodyH - 0.035, botPlinthW, topW, pal.stone, 0, apronH - 0.045, 0);
      // Heavy riveted bronze tie-bands wrapping cleanly outside the battered plinth
      const wAt52 = botPlinthW * 0.48 + topW * 0.52;
      box(b.metallic, wAt52 + 0.28, 0.14, wAt52 + 0.28, pal.metal, 0, apronH + bodyH * 0.52, 0);
      // Recessed glowing vaulted furnace grates set proud of exact battered wall width at window base
      const wAtWin = botPlinthW * 0.86 + topW * 0.14;
      addFourSideWindows(b, pal, apronH + bodyH * 0.14, wAtWin + 0.02, bodyH * 0.54, 2, "ember");
      // 4 corner vertical riveted copper-bronze foundry flues with iron collars (staggered bottom clearly above core bottom!)
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const fx = sx * (topW * 0.52);
          const fz = sz * (topW * 0.52);
          b.metallic.cyl(0.24, 0.28, bodyH - 0.14, 8, pal.metal, fx, apronH - 0.015, fz);
          b.solid.cyl(0.32, 0.32, 0.12, 8, pal.stoneDark, fx, apronH + bodyH * 0.45, fz);
          b.solid.cyl(0.32, 0.32, 0.12, 8, pal.stoneDark, fx, apronH + bodyH * 0.78, fz);
        }
      }
      addCarvedCornice(b, pal, h, topW + 0.18, false);
      break;
    }

    case "canal_colonnade_base": {
      const bodyH = h - apronH;
      const coreW = topW * 0.86;
      // Double-height Ishtar-Gate glazed lapis dado + burnished bronze belt + warm dressed ashlar upper portico
      box(b.glazed, coreW + 0.08, bodyH * 0.42 + 0.015, coreW + 0.08, pal.glazed, 0, apronH - 0.015, 0);
      box(b.metallic, coreW + 0.18, 0.12, coreW + 0.18, pal.metal, 0, apronH + bodyH * 0.405, 0);
      box(b.solid, coreW, bodyH * 0.56 - 0.08, coreW, pal.wall, 0, apronH + bodyH * 0.44, 0);
      addFourSideWindows(b, pal, apronH + bodyH * 0.48, coreW, bodyH * 0.38, 3, "emissive");
      // Perimeter tall Sumerian columns (4 corners placed ONCE + 3 interior per flank -> zero corner overlap!)
      const colSpan = topW * 0.51;
      const colH = bodyH - 0.30;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addFlutedColumn(b, pal, sx * colSpan, apronH, sz * colSpan, 0.15, colH);
        }
      }
      for (let side = 0; side < 4; side++) {
        const ry = side * Math.PI * 0.5;
        const sinR = Math.sin(ry);
        const cosR = Math.cos(ry);
        for (const k of [-1, 0, 1]) {
          const lx = k * (colSpan * 0.50);
          const lz = colSpan;
          addFlutedColumn(b, pal, lx * cosR + lz * sinR, apronH, -lx * sinR + lz * cosR, 0.15, colH);
        }
      }
      // Twin axial ceremonial stepped ramps on ±Z (proud outside apron edge at ALL megaFlare scales!)
      for (const sz of [-1, 1]) {
        const rampW = topW * 0.34;
        for (let st = 0; st < 4; st++) {
          const sh = apronH + (bodyH * 0.26) * ((st + 1) / 4);
          const rz = sz * (baseW * 0.50 + 0.045 - st * 0.235);
          box(b.solid, rampW - st * 0.028, sh, 0.215, pal.stoneLight, 0, 0, rz);
        }
        for (const sx of [-1, 1]) {
          addCornerBrazier(b, pal, sx * (rampW * 0.56), apronH, sz * (baseW * 0.46), 0.80);
        }
      }
      addCarvedCornice(b, pal, h, topW + 0.30, true);
      break;
    }

    case "grand_stair_plinth":
    default: {
      const bodyH = h - apronH;
      // Stepped 2-tier ceremonial ashlar podium (mortised bottom cleanly separated from cheek walls & braziers!)
      box(b.solid, baseW * 0.90, bodyH * 0.36 + 0.045, baseW * 0.90, pal.stone, 0, apronH - 0.045, 0);
      box(b.glazed, topW + 0.16, 0.16, topW + 0.16, pal.glazed, 0, apronH + bodyH * 0.32, 0);
      box(b.solid, topW, bodyH * 0.64 - 0.08, topW, pal.wall, 0, apronH + bodyH * 0.36, 0);
      addCornerPilasters(b, pal, apronH + bodyH * 0.36, topW, bodyH * 0.64 - 0.38, 0.40);
      // Axial grand 4-step staircases on ±Z (proud outside apron at ALL scales, top tread 0.03 below terrace!) + ceremonial bronze portal
      for (const sz of [-1, 1]) {
        const ry = sz > 0 ? 0 : Math.PI;
        const stairW = topW * 0.42;
        for (let st = 0; st < 4; st++) {
          const stepY = apronH + (bodyH * 0.36 - 0.03) * ((st + 1) / 4);
          const rz = sz * (baseW * 0.50 + 0.055 - st * 0.215);
          box(b.solid, stairW - st * 0.028, stepY, 0.20, pal.stoneLight, 0, 0, rz);
        }
        // Cheek walls flanking staircase (staggered bottom clearly between core -0.045 and braziers -0.015)
        for (const sx of [-1, 1]) {
          box(b.solid, 0.22, bodyH * 0.44, baseW * 0.18, pal.stone, sx * (stairW * 0.54), apronH - 0.028, sz * (baseW * 0.42));
        }
        // Ceremonial bronze-framed portal doorway (strictly proud of glazed cornice frieze +0.145 & staggered back/front!)
        const wallZ = topW * 0.5;
        box(b.metallic, topW * 0.28, bodyH * 0.48, 0.22, pal.metal, 0, apronH + bodyH * 0.345, sz * (wallZ + 0.080), ry);
        box(b.solid, topW * 0.20, bodyH * 0.41, 0.14, pal.recess, 0, apronH + bodyH * 0.365, sz * (wallZ + 0.160), ry);
        box(b.emissive, topW * 0.14, bodyH * 0.14, 0.06, pal.emissive, 0, apronH + bodyH * 0.62, sz * (wallZ + 0.235), ry);
      }
      // Side recessed windows on ±X
      for (const sx of [-1, 1]) {
        const ry = sx > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
        addRecessedArchedWindow(b, pal, sx * (topW * 0.5), apronH + bodyH * 0.42, -topW * 0.18, ry, topW * 0.16, bodyH * 0.40, "emissive");
        addRecessedArchedWindow(b, pal, sx * (topW * 0.5), apronH + bodyH * 0.42, topW * 0.18, ry, topW * 0.16, bodyH * 0.40, "emissive");
      }
      // 4 corner ceremonial braziers
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addCornerBrazier(b, pal, sx * (baseW * 0.43), apronH, sz * (baseW * 0.43), 0.85);
        }
      }
      addCarvedCornice(b, pal, h, topW + 0.14, true);
      break;
    }
  }
}

// ---------------------------------------------------------------- 10 BODY TIER MODULES (slot: "body")

function buildBodyModule(
  id: string,
  b: PBRBuckets,
  pal: ResolvedPaletteHex,
  y0: number,
  botW: number,
  topW: number,
  h: number,
  tierIndex: number,
): void {
  const midW = (botW + topW) * 0.5;
  const winCount = botW >= 3.8 ? 3 : 2;

  // Every body tier opens with a clean beveled stone base sill mortised 0.025u inside the cornice below (zero seam Z-fighting!)
  box(b.solid, botW + 0.10, 0.12, botW + 0.10, pal.stone, 0, y0 - 0.025, 0);

  switch (id) {
    case "terracotta_loggia_tier": {
      const coreW = Math.min(topW * 0.80, botW * 0.76);
      const eaveH = Math.min(0.62, h * 0.28);
      const colH = h - eaveH;
      // Recessed shadowed chamber + arched loggia colonnade + stone balustrade
      box(b.solid, coreW, h - 0.18, coreW, pal.wallDark, 0, y0 + 0.075, 0);
      addFourSideWindows(b, pal, y0 + 0.28, coreW, colH * 0.62, winCount, "emissive");
      // Low carved stone balcony balustrade wrapping perimeter (±X rails shortened cleanly inside ±Z rails!)
      for (const sz of [-1, 1]) {
        box(b.solid, botW * 0.96, 0.34, 0.12, pal.stoneLight, 0, y0 + 0.08, sz * (botW * 0.47));
      }
      for (const sx of [-1, 1]) {
        box(b.solid, 0.12, 0.34, Math.max(0.2, botW * 0.96 - 0.28), pal.stoneLight, sx * (botW * 0.47), y0 + 0.08, 0);
      }
      // Perimeter arcade columns
      const span = botW * 0.47;
      for (let side = 0; side < 4; side++) {
        const ry = side * Math.PI * 0.5;
        const sinR = Math.sin(ry);
        const cosR = Math.cos(ry);
        for (let k = -1; k <= 1; k++) {
          const lx = k * (span * 0.66);
          addFlutedColumn(b, pal, lx * cosR + span * sinR, y0 + 0.095, -lx * sinR + span * cosR, 0.12, colH - 0.15);
        }
      }
      // Signature overhanging pitched terracotta tiled eave skirt ending cleanly at y0 + h - 0.016!
      addTiledEaveSkirt(b, pal, y0 + colH - 0.06, topW, botW + 0.64, eaveH + 0.02, 5);
      break;
    }

    case "ishtar_lapis_gallery": {
      // Glossy Ishtar-Gate glazed ceramic tile chamber framed by burnished bronze relief bands
      const wallH = h - 0.16;
      taperedBox(b.glazed, botW, topW, wallH, botW, topW, pal.glazed, 0, y0 + 0.07, 0);
      // Bronze bands kept strictly inside pilaster base/cap outer plane & clear of pilaster capital bottom!
      box(b.metallic, botW + 0.15, 0.11, botW + 0.15, pal.metal, 0, y0 + 0.14, 0);
      box(b.metallic, topW + 0.16, 0.11, topW + 0.16, pal.metal, 0, y0 + h - 0.49, 0);
      addCornerPilasters(b, pal, y0 + 0.08, midW + 0.12, h - 0.36, 0.32, pal.stoneLight);
      const winY = y0 + h * 0.18;
      const winFrac = Math.max(0, Math.min(1, (winY - (y0 + 0.07)) / wallH));
      const wAtWin = botW + (topW - botW) * winFrac;
      addFourSideWindows(b, pal, winY, wAtWin + 0.015, h * 0.54, winCount, "emissive");
      // Stepped Babylonian merlon crenellations crowning the lapis parapet (bottom & top cleanly staggered from cornice!)
      const merlons = 5;
      for (let side = 0; side < 4; side++) {
        const ry = side * Math.PI * 0.5;
        const sinR = Math.sin(ry);
        const cosR = Math.cos(ry);
        for (let k = 0; k < merlons; k++) {
          const lx = ((k / (merlons - 1)) - 0.5) * (topW * 0.80);
          const lz = topW * 0.50 + 0.04;
          box(b.glazed, 0.24, 0.155, 0.14, pal.glazed, lx * cosR + lz * sinR, y0 + h - 0.340, -lx * sinR + lz * cosR, ry);
          box(b.metallic, 0.17, 0.036, 0.19, pal.metal, lx * cosR + lz * sinR, y0 + h - 0.195, -lx * sinR + lz * cosR, ry);
        }
      }
      addCarvedCornice(b, pal, y0 + h, topW + 0.08, false);
      break;
    }

    case "hanging_garden_terrace": {
      // Recessed botanical chamber wrapped in lush stone planter troughs, cypresses, cedar pergolas & water spouts!
      const coreW = topW * 0.86;
      const troughW = botW + 0.54;
      box(b.solid, troughW, 0.34, troughW, pal.stoneLight, 0, y0 + 0.04, 0);
      box(b.solid, troughW - 0.24, 0.13, troughW - 0.24, pal.foliageDark, 0, y0 + 0.35, 0);
      box(b.solid, coreW, h - 0.16, coreW, pal.wall, 0, y0 + 0.08, 0);
      addFourSideWindows(b, pal, y0 + h * 0.22, coreW, h * 0.50, Math.max(2, winCount - 1), "emissive");

      // 4 corner cypresses + 8 lush overflowing botanical shrub canopies along planter rim
      const rim = troughW * 0.44;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addCypressTree(b, pal, sx * rim, y0 + 0.44, sz * rim, 0.82);
          // Cedar trellis corner post supporting overhead pergola beams
          box(b.solid, 0.10, h * 0.54, 0.10, pal.timber, sx * (rim * 0.86), y0 + 0.34, sz * (rim * 0.86));
        }
      }
      for (let side = 0; side < 4; side++) {
        const ry = side * Math.PI * 0.5;
        const sinR = Math.sin(ry);
        const cosR = Math.cos(ry);
        for (const off of [-0.28, 0.28]) {
          const lx = off * troughW;
          const fx = lx * cosR + rim * sinR;
          const fz = -lx * sinR + rim * cosR;
          addOcta(b.solid, 0.28, pal.foliage, fx, y0 + 0.58, fz, 1.25, 0.92, 1.25, side + off * 4);
          addOcta(b.solid, 0.20, pal.foliageLight, fx, y0 + 0.78, fz, 1.15, 0.88, 1.15, side + 0.7);
        }
        // Bronze water-spout + turquoise droplet streak projecting clearly outside the lower floor cornice!
        const spDist = troughW * 0.5 + 0.08;
        box(b.metallic, 0.16, 0.12, 0.24, pal.metal, spDist * sinR, y0 + 0.19, spDist * cosR, ry);
        box(b.glass, 0.14, 0.34, 0.07, pal.water, (spDist + 0.12) * sinR, y0 - 0.12, (spDist + 0.12) * cosR, ry);
        // Overhead cedar shade pergola beam (±X shortened so zero corner overlap!)
        const beamLen = side % 2 === 0 ? troughW * 0.78 : Math.max(0.3, troughW * 0.78 - 0.30);
        box(b.solid, beamLen, 0.10, 0.12, pal.timberLight, rim * 0.86 * sinR, y0 + h * 0.82, rim * 0.86 * cosR, ry);
      }
      addCarvedCornice(b, pal, y0 + h, topW + 0.16, false);
      break;
    }

    case "buttressed_nave_tier": {
      // Tall ribbed cathedral masonry chamber braced by projecting tapered stone piers + tall mullioned glass lancets!
      const wallBotW = botW * 0.94;
      const wallTopW = topW * 0.96;
      const wallH = h - 0.16;
      taperedBox(b.solid, wallBotW, wallTopW, wallH, wallBotW, wallTopW, pal.wall, 0, y0 + 0.07, 0);
      const winY = y0 + h * 0.14;
      const winFrac = Math.max(0, Math.min(1, (winY - (y0 + 0.07)) / wallH));
      const wAtWin = wallBotW + (wallTopW - wallBotW) * winFrac;
      addFourSideWindows(b, pal, winY, wAtWin + 0.015, h * 0.66, winCount, "glass");
      // Projecting tapered stone corner & mid-flank buttress ribs with bronze pinnacle caps
      const half = botW * 0.52;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          taperedBox(b.solid, 0.44, 0.28, h - 0.21, 0.44, 0.28, pal.stoneLight, sx * half, y0 + 0.03, sz * half);
          b.metallic.cone(0.18, 0.36, 4, pal.metal, sx * half, y0 + h - 0.195, sz * half, Math.PI * 0.25);
        }
      }
      for (let side = 0; side < 4; side++) {
        const ry = side * Math.PI * 0.5;
        const sinR = Math.sin(ry);
        const cosR = Math.cos(ry);
        for (const off of [-0.22, 0.22]) {
          const lx = off * botW;
          const bx = lx * cosR + (midW * 0.50) * sinR;
          const bz = -lx * sinR + (midW * 0.50) * cosR;
          taperedBox(b.solid, 0.20, 0.14, h - 0.24, 0.30, 0.18, pal.stone, bx, y0 + 0.04, bz, ry);
        }
      }
      addCarvedCornice(b, pal, y0 + h, topW + 0.16, true);
      break;
    }

    case "cedar_lattice_atrium": {
      // Mercantile guild floor with corbeled cedar mashrabiya bay windows + overhanging tiled eave hood
      taperedBox(b.solid, botW * 0.96, topW, h - 0.22, botW * 0.96, topW, pal.wall, 0, y0 + 0.07, 0);
      addCornerPilasters(b, pal, y0 + 0.08, midW + 0.06, h - 0.40, 0.32, pal.timber);
      const bayW = midW * 0.54;
      const bayH = h * 0.56;
      const wallRef = (botW * 0.96 * 0.76 + topW * 0.24) * 0.5;
      for (let side = 0; side < 4; side++) {
        const ry = side * Math.PI * 0.5;
        const sinR = Math.sin(ry);
        const cosR = Math.cos(ry);
        const place = (lx: number, ly: number, lz: number): [number, number, number] => [
          lx * cosR + lz * sinR,
          y0 + ly,
          -lx * sinR + lz * cosR,
        ];
        // Wooden corbel brackets under protruding bay window
        for (const ox of [-bayW * 0.38, 0, bayW * 0.38]) {
          const [cx, cy, cz] = place(ox, h * 0.13, wallRef + 0.14);
          box(b.solid, 0.12, 0.19, 0.32, pal.timber, cx, cy, cz, ry);
        }
        // Protruding cedar mashrabiya bay box [wallRef..wallRef+0.32] + glowing sash [+0.305..+0.365] + slats [+0.350..+0.405]
        const [bx, by, bz] = place(0, h * 0.24, wallRef + 0.16);
        box(b.solid, bayW, bayH, 0.32, pal.timber, bx, by, bz, ry);
        const [ex, ey, ez] = place(0, h * 0.295, wallRef + 0.335);
        box(b.emissive, bayW * 0.86, bayH * 0.72, 0.06, pal.emissive, ex, ey, ez, ry);
        for (let m = -2; m <= 2; m++) {
          const [mx, my, mz] = place(m * (bayW * 0.18), h * 0.275, wallRef + 0.378);
          box(b.solid, 0.055, bayH * 0.80, 0.055, pal.timberLight, mx, my, mz, ry);
        }
        // Little pitched roof cap over the bay window
        const [rx, ry1, rz] = place(0, h * 0.24 + bayH, wallRef + 0.18);
        cbox(b.solid, bayW + 0.18, 0.08, 0.44, pal.roof, rx, ry1 + 0.06, rz, 0.26, ry, 0);
      }
      addTiledEaveSkirt(b, pal, y0 + h - 0.38, topW, topW + 0.44, 0.34, 4);
      break;
    }

    case "octagonal_rotunda_drum": {
      // True 8-sided chamfered octagonal stone drum with twin bronze astragal rings & recessed glowing oculi!
      const rBot = botW * 0.54;
      const rTop = topW * 0.54;
      // Square-to-octagon chamfered squinch base transition sealing cleanly onto any square lower floor!
      taperedBox(b.solid, botW, topW * 0.98, 0.26, botW, topW * 0.98, pal.stone, 0, y0 + 0.06, 0);
      b.solid.cyl(rTop, rBot, h - 0.24, 8, pal.wall, 0, y0 + 0.10, 0, 0, Math.PI / 8);
      // Twin gleaming burnished bronze astragal collar rings (>= +0.08 radial clearance!)
      const rRingBot = Math.max(rBot * 1.07, rBot + 0.085);
      const rRingTop = Math.max(rTop * 1.07, rTop + 0.085);
      b.metallic.cyl(rRingBot * 0.99, rRingBot, 0.13, 8, pal.metal, 0, y0 + 0.26, 0, 0, Math.PI / 8);
      b.metallic.cyl(rRingTop, rRingTop * 0.99, 0.13, 8, pal.metal, 0, y0 + h - 0.44, 0, 0, Math.PI / 8);
      // 8 blind arch pilasters & glowing circular bronze-framed oculi oriented flush on all 8 flat facets!
      const rMid = (rBot + rTop) * 0.5;
      const apothem = rMid * Math.cos(Math.PI / 8);
      const ocR = Math.min(0.28, h * 0.17, apothem * 0.24);
      const ocBackG = new THREE.CylinderGeometry(ocR * 1.02, ocR * 1.02, 0.045, 10);
      ocBackG.rotateX(Math.PI * 0.5);
      const ocDiscG = new THREE.CylinderGeometry(ocR * 0.84, ocR * 0.84, 0.044, 10);
      ocDiscG.rotateX(Math.PI * 0.5);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const ox = Math.sin(a) * (apothem + 0.035);
        const oz = Math.cos(a) * (apothem + 0.035);
        // Pilaster on octagon vertices (stops cleanly below dentil lip)
        const va = a + Math.PI / 8;
        box(b.solid, 0.22, h - 0.42, 0.22, pal.stoneLight, Math.sin(va) * rMid, y0 + 0.14, Math.cos(va) * rMid, va);
        // Dark recessed circular backing [+0.012..+0.058] + glowing golden oculus disc [+0.045..+0.089] + bronze torus [+0.098]
        b.solid.addGeometry(ocBackG, pal.recess, { x: ox, y: y0 + h * 0.50, z: oz, ry: a });
        b.emissive.addGeometry(ocDiscG, pal.emissive, { x: Math.sin(a) * (apothem + 0.067), y: y0 + h * 0.50, z: Math.cos(a) * (apothem + 0.067), ry: a }, { bottom: 0.94, top: 1.08, jitter: 0.02 });
        addTorus(b.metallic, ocR, Math.max(0.045, ocR * 0.20), pal.metal, Math.sin(a) * (apothem + 0.095), y0 + h * 0.50, Math.cos(a) * (apothem + 0.095), 0, a, 0, 12);
        // Stepped stone octagonal dentil lip positioned cleanly BELOW the octagonal cornice cap (zero coplanar rim!)
        box(b.solid, rTop * 0.72, 0.11, 0.22, pal.stoneLight, Math.sin(a) * (rTop * 0.94), y0 + h - 0.285, Math.cos(a) * (rTop * 0.94), a);
      }
      ocDiscG.dispose();
      ocBackG.dispose();
      b.solid.cyl(rTop * 1.08, rTop * 1.02, 0.17, 8, pal.stone, 0, y0 + h - 0.18, 0, 0, Math.PI / 8);
      break;
    }

    case "kiln_furnace_tier": {
      // Artisan masonry forge floor with glowing ember hearth slits, riveted bronze exhaust ducts & timber gallery
      const wallH = h - 0.16;
      taperedBox(b.solid, botW, topW, wallH, botW, topW, pal.stone, 0, y0 + 0.07, 0);
      const winY = y0 + h * 0.16;
      const winFrac = Math.max(0, Math.min(1, (winY - (y0 + 0.07)) / wallH));
      const wAtWin = botW + (topW - botW) * winFrac;
      addFourSideWindows(b, pal, winY, wAtWin + 0.015, h * 0.54, winCount, "ember");
      // Riveted bronze band + corner copper-bronze vertical exhaust pipes
      const wAt72 = botW * 0.28 + topW * 0.72;
      box(b.metallic, wAt72 + 0.28, 0.13, wAt72 + 0.28, pal.metal, 0, y0 + h * 0.70, 0);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const fx = sx * (midW * 0.50);
          const fz = sz * (midW * 0.50);
          b.metallic.cyl(0.18, 0.20, h - 0.24, 8, pal.metal, fx, y0 + 0.05, fz);
          b.solid.cyl(0.25, 0.25, 0.10, 8, pal.stoneDark, fx, y0 + h * 0.45, fz);
        }
      }
      // Cantilevered dark timber forge inspection gallery cleanly below cornice dentil
      box(b.solid, topW + 0.34, 0.11, topW + 0.34, pal.timber, 0, y0 + h - 0.38, 0);
      addCarvedCornice(b, pal, y0 + h, topW + 0.12, false);
      break;
    }

    case "colonnaded_treasury_tier": {
      // Peripteral hall encircled by 16 fluted stone columns + dark recessed treasury vaults + gilded bronze architrave!
      const coreW = topW * 0.80;
      box(b.solid, coreW, h - 0.16, coreW, pal.wallDark, 0, y0 + 0.07, 0);
      addFourSideWindows(b, pal, y0 + h * 0.18, coreW, h * 0.56, winCount, "emissive");
      // 16 freestanding fluted perimeter columns (4 corners placed ONCE + 3 interior per flank -> zero corner overlap!)
      const colSpan = botW * 0.47;
      const colH = h - 0.52;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addFlutedColumn(b, pal, sx * colSpan, y0 + 0.095, sz * colSpan, 0.11, colH);
        }
      }
      for (let side = 0; side < 4; side++) {
        const ry = side * Math.PI * 0.5;
        const sinR = Math.sin(ry);
        const cosR = Math.cos(ry);
        for (const k of [-1, 0, 1]) {
          const lx = k * (colSpan * 0.50);
          addFlutedColumn(b, pal, lx * cosR + colSpan * sinR, y0 + 0.095, -lx * sinR + colSpan * cosR, 0.11, colH);
        }
      }
      // Gilded burnished-bronze architrave & glazed frieze stacking mortised cleanly into cornice
      box(b.metallic, botW + 0.16, 0.15, botW + 0.16, pal.metal, 0, y0 + h - 0.49, 0);
      box(b.glazed, topW + 0.24, 0.12, topW + 0.24, pal.glazed, 0, y0 + h - 0.355, 0);
      addCarvedCornice(b, pal, y0 + h, topW + 0.14, false);
      break;
    }

    case "cantilever_chancery_hall": {
      // Stone-corbeled overhanging council chamber with broad bronze-mullioned clerestory bays & corner lanterns
      const underW = botW * 0.92;
      const deckW = botW + 0.36;
      const corbelH = h * 0.24;
      taperedBox(b.solid, underW, deckW, corbelH, underW, deckW, pal.stone, 0, y0 + 0.06, 0);
      // Rhythmic projecting stone corbel brackets under the cantilever (offset above frustum bottom!)
      for (let side = 0; side < 4; side++) {
        const ry = side * Math.PI * 0.5;
        const sinR = Math.sin(ry);
        const cosR = Math.cos(ry);
        for (let k = -2; k <= 2; k++) {
          const lx = k * (underW * 0.20);
          box(b.solid, 0.14, corbelH * 0.84, 0.28, pal.stoneLight, lx * cosR + (underW * 0.50) * sinR, y0 + 0.082, -lx * sinR + (underW * 0.50) * cosR, ry);
        }
      }
      // Upper glazed mullioned clerestory chamber + corner bronze piers
      box(b.glass, deckW * 0.90, h - corbelH - 0.36, deckW * 0.90, pal.glass, 0, y0 + corbelH + 0.04, 0);
      box(b.emissive, deckW * 0.78, (h - corbelH - 0.46) * 0.72, deckW * 0.78, pal.emissive, 0, y0 + corbelH + 0.18, 0);
      addCornerPilasters(b, pal, y0 + corbelH + 0.005, deckW * 0.96, h - corbelH - 0.38, 0.34, pal.stoneLight);
      // Bronze vertical mullions framing clerestory (cleanly proud of glass & clear of glass top/bottom!)
      for (let side = 0; side < 4; side++) {
        const ry = side * Math.PI * 0.5;
        const sinR = Math.sin(ry);
        const cosR = Math.cos(ry);
        for (const ox of [-0.20, 0, 0.20]) {
          const lx = ox * deckW;
          box(b.metallic, 0.09, h - corbelH - 0.42, 0.10, pal.metal, lx * cosR + (deckW * 0.475) * sinR, y0 + corbelH + 0.065, -lx * sinR + (deckW * 0.475) * cosR, ry);
        }
      }
      addTiledEaveSkirt(b, pal, y0 + h - 0.38, topW, deckW + 0.24, 0.34, 5);
      // 4 glowing corner lantern finials
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addOcta(b.emissive, 0.11, pal.emissive, sx * (deckW * 0.48), y0 + h - 0.30, sz * (deckW * 0.48), 0.9, 1.4, 0.9);
        }
      }
      break;
    }

    case "lancet_ashlar_hall":
    default: {
      // Classic Castle-L3 dressed-stone civic chamber with deep recessed arched windows, corner pilasters & dentil cornice
      const wallCol = tierIndex % 2 === 0 ? pal.wall : pal.wallLight;
      const wallH = h - 0.16;
      taperedBox(b.solid, botW, topW, wallH, botW, topW, wallCol, 0, y0 + 0.07, 0);
      addCornerPilasters(b, pal, y0 + 0.08, midW + 0.06, h - 0.38, 0.34);
      const winY = y0 + h * 0.18;
      const winFrac = Math.max(0, Math.min(1, (winY - (y0 + 0.07)) / wallH));
      const wAtWin = botW + (topW - botW) * winFrac;
      addFourSideWindows(b, pal, winY, wAtWin + 0.015, h * 0.54, winCount, "emissive");
      // Subtle mid-height carved stone stringcourse + glazed frieze + dentil cornice
      const wAt12 = botW * 0.88 + topW * 0.12;
      box(b.solid, wAt12 + 0.18, 0.09, wAt12 + 0.18, pal.stoneLight, 0, y0 + h * 0.115, 0);
      addCarvedCornice(b, pal, y0 + h, topW + 0.10, tierIndex % 2 === 1);
      break;
    }
  }
}

// ---------------------------------------------------------------- 6 SETBACK TRANSITION MODULES (slot: "setback")

function buildSetbackModule(
  id: string,
  b: PBRBuckets,
  pal: ResolvedPaletteHex,
  y0: number,
  botW: number,
  topW: number,
  h: number,
): void {
  switch (id) {
    case "belvedere_colonnade_deck": {
      // Open panoramic observation deck with carved balustrade, tiled under-skirt, column ring & corner braziers
      const skirtH = Math.min(0.42, h * 0.34);
      addTiledEaveSkirt(b, pal, y0 + 0.02, botW * 0.94, botW + 0.42, skirtH - 0.02, 5);
      box(b.solid, topW * 0.88, h - skirtH - 0.06, topW * 0.88, pal.wall, 0, y0 + skirtH - 0.02, 0);
      // Perimeter balustrade (±X rails shortened cleanly inside ±Z rails!) & 12 slender belvedere columns
      const ledgeR = (botW * 0.94 + topW) * 0.25;
      for (let side = 0; side < 4; side++) {
        const ry = side * Math.PI * 0.5;
        const sinR = Math.sin(ry);
        const cosR = Math.cos(ry);
        const railLen = side % 2 === 0 ? botW * 0.92 : Math.max(0.2, botW * 0.92 - 0.24);
        box(b.solid, railLen, 0.24, 0.10, pal.stoneLight, (botW * 0.45) * sinR, y0 + skirtH + 0.028, (botW * 0.45) * cosR, ry);
        for (const off of [-0.30, 0, 0.30]) {
          const lx = off * botW;
          addFlutedColumn(b, pal, lx * cosR + ledgeR * sinR, y0 + skirtH + 0.028, -lx * sinR + ledgeR * cosR, 0.09, h - skirtH - 0.24);
        }
      }
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addCornerBrazier(b, pal, sx * (botW * 0.44), y0 + skirtH + 0.028, sz * (botW * 0.44), 0.56);
        }
      }
      addCarvedCornice(b, pal, y0 + h, topW + 0.14, true);
      break;
    }

    case "palm_oasis_setback": {
      // Wide terraced rooftop garden with stone planter curbs, 4 corner date palms & cypresses, cedar arbors
      box(b.solid, botW + 0.36, 0.385, botW + 0.36, pal.stoneLight, 0, y0 - 0.025, 0);
      box(b.solid, botW + 0.14, 0.13, botW + 0.14, pal.foliageDark, 0, y0 + 0.34, 0);
      taperedBox(b.solid, topW + 0.22, topW, h - 0.38, topW + 0.22, topW, pal.wall, 0, y0 + 0.30, 0);
      // 4 corner date palms + mid-side cypress shrubs rooted cleanly inside soil bed
      const cornerOff = botW * 0.46;
      for (let k = 0; k < 4; k++) {
        const sx = k % 2 === 0 ? -1 : 1;
        const sz = k < 2 ? -1 : 1;
        addDatePalm(b, pal, sx * cornerOff, y0 + 0.43, sz * cornerOff, 0.86, k * 1.57 + 0.78);
      }
      for (let side = 0; side < 4; side++) {
        const a = side * Math.PI * 0.5;
        addCypressTree(b, pal, Math.sin(a) * (botW * 0.45), y0 + 0.43, Math.cos(a) * (botW * 0.45), 0.70);
      }
      addCarvedCornice(b, pal, y0 + h, topW + 0.14, false);
      break;
    }

    case "water_cascade_ledge": {
      // Stepped glazed-lapis aqueduct terrace with turquoise overflow basins on all 4 flanks & bronze spouts
      box(b.solid, botW + 0.28, 0.365, botW + 0.28, pal.stone, 0, y0 - 0.025, 0);
      box(b.glazed, botW + 0.20, 0.26, botW + 0.20, pal.glazed, 0, y0 + 0.32, 0);
      box(b.glass, botW + 0.04, 0.09, botW + 0.04, pal.water, 0, y0 + 0.54, 0);
      taperedBox(b.solid, topW + 0.18, topW, h - 0.56, topW + 0.18, topW, pal.wall, 0, y0 + 0.48, 0);
      // Turquoise waterfall curtains spilling from bronze spouts (strictly clear of lower cornice & DoubleSide glass!)
      const fallW = Math.max(0.45, topW * 0.26);
      for (let side = 0; side < 4; side++) {
        const ry = side * Math.PI * 0.5;
        const sinR = Math.sin(ry);
        const cosR = Math.cos(ry);
        const ez = botW * 0.5 + 0.24;
        box(b.metallic, fallW + 0.18, 0.14, 0.26, pal.metal, ez * sinR, y0 + 0.42, ez * cosR, ry);
        box(b.glass, fallW, 0.76, 0.06, pal.water, (ez + 0.12) * sinR, y0 - 0.30, (ez + 0.12) * cosR, ry);
        box(b.emissive, fallW * 0.46, 0.68, 0.036, pal.waterFoam, (ez + 0.185) * sinR, y0 - 0.26, (ez + 0.185) * cosR, ry);
      }
      addCarvedCornice(b, pal, y0 + h, topW + 0.14, true);
      break;
    }

    case "arched_cloister_collar": {
      // Recessed arched masonry collar crowned by a deep overhanging pitched terracotta hipped skirt roof + pediments
      box(b.solid, topW + 0.16, h * 0.54, topW + 0.16, pal.wall, 0, y0 - 0.025, 0);
      addTiledEaveSkirt(b, pal, y0 + h * 0.24, topW, botW + 0.52, h * 0.56, 5);
      // 4 carved stone triangular pediments centered on the skirt flanks
      for (let side = 0; side < 4; side++) {
        const ry = side * Math.PI * 0.5;
        const sinR = Math.sin(ry);
        const cosR = Math.cos(ry);
        const pz = (botW + topW) * 0.25 + 0.10;
        b.solid.cone(0.32, 0.36, 4, pal.stoneLight, pz * sinR, y0 + h * 0.54, pz * cosR, ry + Math.PI * 0.25);
      }
      addCarvedCornice(b, pal, y0 + h, topW + 0.08, false);
      break;
    }

    case "skybridge_gallery_collar": {
      // Ornate upper sky-walk gallery with riveted bronze trusses, 4 protruding mullioned glass corner bays & beacon band
      box(b.metallic, botW + 0.26, 0.205, botW + 0.26, pal.metal, 0, y0 - 0.025, 0);
      box(b.glass, topW + 0.12, h - 0.32, topW + 0.12, pal.glass, 0, y0 + 0.16, 0);
      box(b.emissive, topW - 0.06, (h - 0.50) * 0.42, topW - 0.06, pal.emissive, 0, y0 + h * 0.38, 0);
      // 4 protruding corner glass-and-bronze observation oriels + diagonal bronze trusses (mortised cleanly into slabs!)
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const ox = sx * (botW * 0.46);
          const oz = sz * (botW * 0.46);
          box(b.glass, 0.52, h * 0.62, 0.52, pal.glass, ox, y0 + 0.135, oz);
          box(b.metallic, 0.58, 0.10, 0.58, pal.metal, ox, y0 + 0.12 + h * 0.62, oz);
          addOcta(b.emissive, 0.10, pal.emissive, ox, y0 + 0.30 + h * 0.62, oz, 0.9, 1.3, 0.9);
          addStrut(b.metallic, sx * (botW * 0.48), y0 + 0.14, sz * (botW * 0.48), sx * (topW * 0.48), y0 + h - 0.14, sz * (topW * 0.48), 0.10, pal.metal);
        }
      }
      box(b.metallic, topW + 0.24, 0.182, topW + 0.24, pal.metal, 0, y0 + h - 0.19, 0);
      break;
    }

    case "stepped_ziggurat_collar":
    default: {
      // Three-step monumental Sumerian ziggurat setback with mortised glazed lapis risers & 4 corner bronze obelisk finials!
      const usableH = h - 0.16;
      const sh = usableH / 3;
      for (let s = 0; s < 3; s++) {
        const f = s / 3;
        const wStep = botW + (topW - botW) * f;
        const yStep = y0 - 0.025 + s * sh;
        box(b.solid, wStep + 0.10, sh * 0.72 + 0.025, wStep + 0.10, pal.stone, 0, yStep, 0);
        box(b.glazed, wStep + 0.04, sh * 0.34, wStep + 0.04, pal.glazed, 0, yStep + sh * 0.68, 0);
      }
      // 4 corner obelisk finials resting cleanly inside stone step 0 (well below glazed riser bottom!)
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const fx = sx * (botW * 0.46);
          const fz = sz * (botW * 0.46);
          taperedBox(b.solid, 0.28, 0.14, h * 0.72, 0.28, 0.14, pal.stoneLight, fx, y0 + sh * 0.52, fz);
          b.metallic.cone(0.11, 0.24, 4, pal.metal, fx, y0 + sh * 0.505 + h * 0.72, fz, Math.PI * 0.25);
        }
      }
      addCarvedCornice(b, pal, y0 + h, topW + 0.12, false);
      break;
    }
  }
}

// ---------------------------------------------------------------- 6 ARCHITECTURAL CROWN MODULES (slot: "crown")

function buildCrownModule(
  id: string,
  b: PBRBuckets,
  pal: ResolvedPaletteHex,
  y0: number,
  w: number,
  h: number,
): void {
  const r = w * 0.50;
  // Clean parapet curb mortised 0.025u inside the top socket cornice (zero seam Z-fighting!)
  box(b.solid, w + 0.14, 0.155, w + 0.14, pal.stoneLight, 0, y0 - 0.025, 0);

  switch (id) {
    case "ribbed_lapis_dome": {
      // Octagonal windowed tholobate drum + 8-ribbed glossy glazed lapis dome + gilded ribs + 4 corner cupolas + finial!
      const drumH = h * 0.34;
      const domeH = h * 0.46;
      const finialH = h - drumH - domeH;
      const drumR = r * 0.84;

      // 4 corner miniature cupolas sitting cleanly on the square roof corners
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const cx = sx * (w * 0.40);
          const cz = sz * (w * 0.40);
          b.solid.cyl(0.24, 0.26, drumH * 0.65, 8, pal.stoneLight, cx, y0 + 0.105, cz);
          b.glazed.dome(0.27, 8, pal.glazed, cx, y0 + 0.09 + drumH * 0.65, cz, 1.0);
          b.metallic.cone(0.06, 0.24, 6, pal.metal, cx, y0 + 0.08 + drumH * 0.65 + 0.26, cz);
        }
      }

      // Octagonal windowed tholobate drum (emissive band >= +0.055 outside max drum radius -> ZERO Z-fighting!)
      b.solid.cyl(drumR * 0.96, drumR * 1.04, drumH, 8, pal.wall, 0, y0 + 0.105, 0, 0, Math.PI / 8);
      const emR = Math.max(drumR * 1.06, drumR * 1.02 + 0.055);
      b.emissive.cyl(emR, emR, drumH * 0.42, 8, pal.emissive, 0, y0 + 0.105 + drumH * 0.29, 0, 0, Math.PI / 8);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
        box(b.solid, 0.16, drumH - 0.08, 0.16, pal.stoneLight, Math.sin(a) * (emR * 0.98), y0 + 0.135, Math.cos(a) * (emR * 0.98), a);
      }
      const corR = Math.max(drumR * 1.14, emR + 0.06);
      b.metallic.cyl(corR, corR * 0.94, 0.14, 8, pal.metal, 0, y0 + 0.105 + drumH - 0.10, 0, 0, Math.PI / 8);

      // Glossy glazed lapis dome + 8 gilded bronze meridian ribs!
      const domeY = y0 + 0.105 + drumH;
      b.glazed.dome(drumR * 0.98, 12, pal.glazed, 0, domeY, 0, domeH / Math.max(0.2, drumR * 0.98));
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI;
        const ribR = drumR * 1.02;
        const g = new THREE.TorusGeometry(ribR, Math.max(0.055, drumR * 0.055), 5, 16, Math.PI);
        b.metallic.addGeometry(g, pal.metal, { x: 0, y: domeY, z: 0, ry: a, sy: domeH / Math.max(0.2, ribR) });
        g.dispose();
      }

      // Gilded bronze lantern finial & luminous apex orb right at y0 + h
      const tipBaseY = domeY + domeH - 0.06;
      b.metallic.cyl(0.14, 0.26, finialH * 0.42, 8, pal.metal, 0, tipBaseY, 0);
      b.metallic.cone(0.12, finialH * 0.58, 6, pal.metal, 0, tipBaseY + finialH * 0.405, 0);
      addOcta(b.emissive, Math.min(0.18, finialH * 0.24), pal.emissive, 0, y0 + h - Math.min(0.18, finialH * 0.24), 0, 0.9, 1.3, 0.9);
      break;
    }

    case "gilded_armillary_observatory": {
      // Open 8-column Sumerian rotunda cradling 3 interlocked burnished-bronze celestial armillary rings + amber oculus!
      const rotH = h * 0.38;
      const rotR = r * 0.80;
      b.solid.cyl(rotR * 1.04, rotR * 1.10, 0.24, 8, pal.stone, 0, y0 + 0.10, 0);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        addFlutedColumn(b, pal, Math.cos(a) * rotR, y0 + 0.34, Math.sin(a) * rotR, 0.11, rotH - 0.22);
      }
      // Bronze entablature ring + inner glowing observatory pedestal
      addTorus(b.metallic, rotR * 1.02, 0.14, pal.metal, 0, y0 + 0.16 + rotH, 0, Math.PI * 0.5, 0, 0, 16);
      b.glazed.cyl(rotR * 0.44, rotR * 0.56, rotH * 0.72, 8, pal.glazed, 0, y0 + 0.31, 0);

      // Interlocked celestial armillary sphere centered cleanly inside the remaining height
      const armR = Math.min(rotR * 0.92, (h - rotH) * 0.44);
      const cy = y0 + rotH + armR * 1.06;
      addTorus(b.metallic, armR, Math.max(0.065, armR * 0.085), pal.metal, 0, cy, 0, 0.42, 0.25, 0, 18);
      addTorus(b.metallic, armR * 0.82, Math.max(0.055, armR * 0.075), pal.metal, 0, cy, 0, -0.68, 1.15, 0.2, 16);
      addTorus(b.metallic, armR * 0.64, Math.max(0.05, armR * 0.068), pal.metal, 0, cy, 0, Math.PI * 0.5, 0, 0, 14);
      // Radiant golden astral oculus core + top meridian needle reaching y0 + h
      addOcta(b.emissive, armR * 0.32, pal.emissive, 0, cy, 0, 1, 1.25, 1, 0, { bottom: 0.95, top: 1.08, jitter: 0.02 });
      const topRem = Math.max(0.15, y0 + h - (cy + armR * 0.82));
      b.metallic.cyl(0.03, 0.08, topRem, 6, pal.metal, 0, cy + armR * 0.82, 0);
      break;
    }

    case "bronze_stepped_spire": {
      // Monumental 4-step ziggurat pinnacle clad in fluted bronze & glossy lapis tapering to a gilded obelisk beacon!
      const stepH = (h * 0.54) / 3;
      let curW = w * 0.86;
      let curY = y0 + 0.105;
      for (let s = 0; s < 3; s++) {
        box(b.metallic, curW, stepH * 0.68, curW, pal.metal, 0, curY, 0);
        box(b.glazed, curW * 0.92, stepH * 0.36, curW * 0.92, pal.glazed, 0, curY + stepH * 0.66, 0);
        // Corner bronze buttress fins (offset cleanly above step bottom & below step top!)
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            box(b.solid, 0.16, stepH * 0.88, 0.16, pal.stoneLight, sx * (curW * 0.48), curY + 0.022, sz * (curW * 0.48));
          }
        }
        curY += stepH;
        curW *= 0.72;
      }
      // Glowing lantern ring + gilded pyramidion obelisk needle
      box(b.emissive, curW * 0.92, h * 0.08 + 0.02, curW * 0.92, pal.emissive, 0, curY - 0.015, 0);
      const needleH = Math.max(0.5, y0 + h - curY - 0.16);
      taperedBox(b.metallic, curW * 0.82, curW * 0.18, needleH * 0.72, curW * 0.82, curW * 0.18, pal.metal, 0, curY + h * 0.055, 0);
      b.metallic.cone(curW * 0.22, needleH * 0.28, 4, pal.metal, 0, curY + h * 0.04 + needleH * 0.72, 0, Math.PI * 0.25);
      addOcta(b.emissive, 0.14, pal.emissive, 0, y0 + h - 0.14, 0, 0.9, 1.4, 0.9);
      break;
    }

    case "wind_catcher_pavilion": {
      // Authentic twin-axis Mesopotamian badgir wind-catcher towers flanking a tiled rooftop sanctuary pavilion!
      const pavW = w * 0.56;
      const pavH = h * 0.48;
      box(b.solid, pavW, pavH + 0.03, pavW, pal.wall, 0, y0 + 0.105, 0);
      addFourSideWindows(b, pal, y0 + 0.24, pavW, pavH * 0.60, 1, "emissive");
      b.solid.hipRoof(pavW + 0.42, h * 0.28, pavW + 0.42, pavW * 0.28, pavW * 0.28, pal.roof, 0, y0 + 0.12 + pavH, 0);
      box(b.solid, pavW * 0.34, 0.09, 0.09, pal.timber, 0, y0 + 0.12 + pavH + h * 0.28 - 0.04, 0);

      // 4 iconic tall slender Sumerian badgir cooling chimneys at the 4 flanks with cedar wind-louvers & brass spires
      const towerW = Math.max(0.36, w * 0.18);
      const towerH = h * 0.76;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const tx = sx * (w * 0.36);
          const tz = sz * (w * 0.36);
          box(b.solid, towerW, towerH + 0.03, towerW, pal.stoneLight, tx, y0 + 0.105, tz);
          // Dark louvered cooling vents (staggered Y & proud +0.045 -> ZERO cross-box Z-fighting!)
          box(b.solid, towerW * 0.74, towerH * 0.32, towerW + 0.09, pal.recess, tx, y0 + 0.11 + towerH * 0.54, tz);
          box(b.solid, towerW + 0.09, towerH * 0.27, towerW * 0.74, pal.recess, tx, y0 + 0.11 + towerH * 0.565, tz);
          for (const lf of [0.58, 0.68, 0.78]) {
            box(b.solid, towerW + 0.14, 0.055, towerW + 0.14, pal.timber, tx, y0 + 0.11 + towerH * lf, tz);
          }
          // Terracotta cap + brass spire tip reaching y0 + h
          b.solid.hipRoof(towerW + 0.22, h * 0.12, towerW + 0.22, towerW * 0.2, towerW * 0.2, pal.roof, tx, y0 + 0.12 + towerH, tz);
          b.metallic.cone(0.06, Math.max(0.15, h * 0.10), 6, pal.metal, tx, y0 + 0.105 + towerH + h * 0.12, tz);
        }
      }
      break;
    }

    case "hanging_oasis_crown": {
      // Crowned rooftop garden sanctuary with arched stone pergolas, corner cypresses, turquoise fountain & gilded gazebo!
      box(b.solid, w + 0.10, 0.25, w + 0.10, pal.stone, 0, y0 + 0.105, 0);
      // Central octagonal turquoise fountain basin (mortised cleanly clear of gazebo column bases!)
      b.glazed.cyl(w * 0.30, w * 0.32, 0.255, 8, pal.glazed, 0, y0 + 0.320, 0);
      b.glass.cyl(w * 0.26, w * 0.26, 0.08, 8, pal.water, 0, y0 + 0.525, 0);
      // 4 sculpted corner cypresses + perimeter stone pergola arches
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const cx = sx * (w * 0.39);
          const cz = sz * (w * 0.39);
          box(b.solid, 0.50, 0.24, 0.50, pal.stoneLight, cx, y0 + 0.335, cz);
          addCypressTree(b, pal, cx, y0 + 0.54, cz, 0.88);
        }
      }
      // Open-columned gilded bronze sanctuary gazebo rising above the fountain
      const gazR = w * 0.26;
      const gazH = h * 0.54;
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        addFlutedColumn(b, pal, Math.cos(a) * gazR, y0 + 0.36, Math.sin(a) * gazR, 0.085, gazH);
      }
      b.metallic.cyl(gazR * 1.12, gazR * 1.06, 0.14, 8, pal.metal, 0, y0 + 0.36 + gazH - 0.06, 0);
      b.glazed.dome(gazR * 1.04, 10, pal.glazed, 0, y0 + 0.36 + gazH + 0.055, 0, 1.05);
      addOcta(b.emissive, 0.14, pal.emissive, 0, y0 + 0.36 + gazH * 0.65, 0, 0.9, 1.2, 0.9);
      const spireBase = y0 + 0.36 + gazH + 0.04 + gazR * 1.05;
      const spireH = Math.max(0.18, y0 + h - spireBase);
      b.metallic.cone(0.08, spireH, 6, pal.metal, 0, spireBase, 0);
      break;
    }

    case "terracotta_hipped_lantern":
    default: {
      // Classic Castle-L3/Caesar-III overhanging pitched terracotta hipped roof + timber ridge beam + louvered cupola lantern!
      const roofH = h * 0.42;
      const cupH = h * 0.27;
      const capH = Math.max(0.42, h - roofH - cupH - 0.12);
      const overW = w + 0.64;
      const topRidgeW = w * 0.44;

      // Exposed dark cedar rafter eaves under hipped roof
      box(b.solid, overW - 0.08, 0.08, overW - 0.08, pal.timber, 0, y0 + 0.075, 0);
      b.solid.hipRoof(overW, roofH, overW, topRidgeW, topRidgeW, pal.roof, 0, y0 + 0.135, 0);
      // Raised central louvered cupola lantern with proud corner posts & staggered glowing windows!
      const cupW = topRidgeW * 0.90;
      const cupY = y0 + 0.135 + roofH - 0.06;
      box(b.solid, cupW, cupH, cupW, pal.wallLight, 0, cupY, 0);
      box(b.emissive, cupW * 0.78, cupH * 0.62, cupW + 0.08, pal.emissive, 0, cupY + cupH * 0.16, 0);
      box(b.emissive, cupW + 0.08, cupH * 0.55, cupW * 0.78, pal.emissive, 0, cupY + cupH * 0.195, 0);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          // Placed proudly on outer corners (+0.065 clear of cupola wall at EVERY scale -> zero coplanar overlap!)
          box(b.solid, 0.13, cupH + 0.02, 0.13, pal.timber, sx * (cupW * 0.50), cupY + 0.02, sz * (cupW * 0.50));
        }
      }
      // Crisp pitched terracotta cupola pyramid cap + gilded bronze spire finial reaching y0 + h
      b.solid.hipRoof(cupW + 0.36, capH * 0.68, cupW + 0.36, 0.10, 0.10, pal.roof, 0, cupY + cupH - 0.018, 0);
      b.metallic.cone(0.09, Math.max(0.22, capH * 0.38), 6, pal.metal, 0, cupY + cupH + capH * 0.63, 0);
      break;
    }
  }
}

// ---------------------------------------------------------------- 4 SIDE WING ACCENT MODULES (slot: "wings")

function buildWingsModule(
  id: string,
  b: PBRBuckets,
  pal: ResolvedPaletteHex,
  podiumW: number,
  podiumH: number,
  shaftH: number,
  firstFloorW: number,
): void {
  if (id === "none") return;

  switch (id) {
    case "corner_watch_turrets": {
      // Four grounded octagonal stone watch turrets rising from podium corners (y = 0) with pitched terracotta cones!
      const turretH = Math.min(podiumH + Math.max(2.4, shaftH * 0.46), podiumH + 5.8);
      const r = Math.max(0.46, podiumW * 0.115);
      const off = podiumW * 0.46;
      const upperStartY = podiumH * 0.48;
      const upperH = turretH - upperStartY;
      const emY = turretH - 0.74;
      const emFrac = Math.max(0, Math.min(1, (emY - upperStartY) / Math.max(0.2, upperH)));
      const shaftRAtEm = r * (1.04 + (0.94 - 1.04) * emFrac);
      const emBandR = Math.max(shaftRAtEm + 0.055, r * 1.05);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const tx = sx * off;
          const tz = sz * off;
          // Flared stone turret plinth grounded firmly at y = 0
          b.solid.cyl(r * 1.04, r * 1.24, podiumH * 0.52, 8, pal.stoneDark, tx, 0, tz);
          b.solid.cyl(r * 0.94, r * 1.04, upperH, 8, pal.wall, tx, upperStartY, tz);
          // Recessed glowing watch-room slit band (>= +0.055 radial clearance outside tapered shaft!)
          b.emissive.cyl(emBandR, emBandR, 0.34, 8, pal.emissive, tx, emY, tz);
          b.solid.cyl(Math.max(r * 1.20, emBandR + 0.08), r * 1.02, 0.26, 8, pal.stoneLight, tx, turretH - 0.24, tz);
          // Pitched overhanging terracotta conical roof + gilded bronze spire tip!
          b.solid.cone(Math.max(r * 1.28, emBandR + 0.14), r * 2.25, 8, pal.roof, tx, turretH - 0.005, tz);
          b.metallic.cone(0.08, 0.34, 6, pal.metal, tx, turretH + r * 2.18, tz);
        }
      }
      break;
    }

    case "flying_stone_buttresses": {
      // Four sweeping sloped ashlar buttress piers anchored on podium corners launching dual carved flyers into lower shaft!
      const reachH = Math.min(podiumH + Math.max(2.6, shaftH * 0.54), podiumH + 6.4);
      const outerOff = podiumW * 0.50;
      const innerOff = firstFloorW * 0.46;
      const pierW = Math.max(0.48, podiumW * 0.105);
      const pierH = podiumH + (reachH - podiumH) * 0.48;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const ox = sx * outerOff;
          const oz = sz * outerOff;
          const ix = sx * innerOff;
          const iz = sz * innerOff;
          // Grounded stepped buttress pier at y = 0 + mortised cap & gilded pinnacle
          taperedBox(b.solid, pierW * 1.26, pierW * 0.88, pierH, pierW * 1.26, pierW * 0.88, pal.stone, ox, 0, oz);
          box(b.solid, pierW * 1.08, 0.175, pierW * 1.08, pal.stoneLight, ox, pierH - 0.015, oz);
          b.metallic.cone(pierW * 0.42, 0.56, 4, pal.metal, ox, pierH + 0.145, oz, Math.PI * 0.25);
          // Upper & lower sloped masonry flying arches bracing cleanly into the tower shaft!
          addStrut(b.solid, ox, pierH * 0.88, oz, ix, reachH, iz, pierW * 0.56, pal.stoneLight, pierW * 0.46);
          addStrut(b.solid, ox, pierH * 0.54, oz, ix, podiumH + (reachH - podiumH) * 0.52, iz, pierW * 0.44, pal.stone, pierW * 0.38);
        }
      }
      break;
    }

    case "brazier_pylon_flanks":
    default: {
      // Four battered Sumerian corner pylons adorned with parallel tapered glossy lapis banners & glowing bronze fire-bowls!
      const pylonH = podiumH + Math.min(2.6, Math.max(1.2, shaftH * 0.28));
      const pW = Math.max(0.54, podiumW * 0.125);
      const off = podiumW * 0.48;
      const wAt = (frac: number) => pW * (1.18 + (0.84 - 1.18) * frac);
      const zBotW = wAt(0.22) + 0.12;
      const zTopW = wAt(0.78) + 0.12;
      const xBotW = wAt(0.25) + 0.12;
      const xTopW = wAt(0.75) + 0.12;
      const collarW = wAt(Math.max(0, (pylonH - 0.15) / pylonH)) + 0.16;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const px = sx * off;
          const pz = sz * off;
          taperedBox(b.solid, pW * 1.18, pW * 0.84, pylonH, pW * 1.18, pW * 0.84, pal.stone, px, 0, pz);
          // Parallel tapered glazed lapis banners (+0.06 proud on every battered slope, staggered Y -> zero Z-fighting!)
          taperedBox(b.glazed, pW * 0.42, pW * 0.32, pylonH * 0.56, zBotW, zTopW, pal.glazed, px, pylonH * 0.22, pz);
          taperedBox(b.glazed, xBotW, xTopW, pylonH * 0.50, pW * 0.42, pW * 0.32, pal.glazed, px, pylonH * 0.25, pz);
          box(b.metallic, collarW, 0.12, collarW, pal.metal, px, pylonH - 0.15, pz);
          // Bronze fire-bowl brazier & warm glowing flame pod
          b.metallic.cyl(pW * 0.48, pW * 0.26, 0.275, 8, pal.metal, px, pylonH - 0.015, pz);
          addOcta(b.emissive, pW * 0.30, pal.emissive, px, pylonH + 0.36, pz, 0.88, 1.48, 0.88, 0, { bottom: 0.94, top: 1.08, jitter: 0.02 });
        }
      }
      break;
    }
  }
}

// ---------------------------------------------------------------- Main 5-Channel PBR Modular Compiler

function finalizeModularBuckets(buckets: PBRBuckets, moduleCount: number): CompiledBlueprintGeometry {
  const solidGeometry = buckets.solid.build();
  const emissiveGeometry = buckets.emissive.build();

  const buildOpt = (c: MeshComposer): { geo?: THREE.BufferGeometry; tris: number } => {
    const built = c.build();
    const verts = built.getAttribute("position").count;
    if (verts > 0) return { geo: built, tris: Math.round(verts / 3) };
    built.dispose();
    return { tris: 0 };
  };

  const metallic = buildOpt(buckets.metallic);
  const glazed = buildOpt(buckets.glazed);
  const glass = buildOpt(buckets.glass);

  // Apply distortion-free world-space box-projected UVs across all 4 PBR textured channels!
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
  for (const g of [solidGeometry, metallic.geo, glazed.geo, emissiveGeometry, glass.geo]) {
    if (g?.boundingBox && !g.boundingBox.isEmpty()) combinedBox.union(g.boundingBox);
  }
  const size = new THREE.Vector3();
  if (!combinedBox.isEmpty()) combinedBox.getSize(size);

  const solidTris = Math.round(solidGeometry.getAttribute("position").count / 3);
  const emissiveTris = Math.round(emissiveGeometry.getAttribute("position").count / 3);

  return {
    solidGeometry,
    ...(metallic.geo ? { metallicGeometry: metallic.geo } : {}),
    ...(glazed.geo ? { glazedGeometry: glazed.geo } : {}),
    emissiveGeometry,
    ...(glass.geo ? { glassGeometry: glass.geo } : {}),
    bounds: {
      width: Math.max(0.5, size.x),
      depth: Math.max(0.5, size.z),
      height: Math.max(0.5, size.y),
    },
    stats: {
      primitiveCount: moduleCount,
      solidTris,
      metallicTris: metallic.tris,
      glazedTris: glazed.tris,
      emissiveTris,
      glassTris: glass.tris,
      capped: false,
      source: "modular",
    },
  };
}

/**
 * Compile any `ModularStackSpec` (`style / base / floors / roof / accent`) into a watertight,
 * socket-snapped, Castle-L3-grade 5-channel PBR Three.js `CompiledBlueprintGeometry` grounded at `y = 0`
 * with world-space box-projected UVs ready for `createSkyscraperPbrTextures()`.
 */
export function compileModularBuilding(stack: Partial<ModularStackSpec>): CompiledBlueprintGeometry {
  const norm = normalizeModularStack(stack);
  const palDef = MODULAR_PALETTES_BY_ID.get(norm.style) ?? MODULAR_PALETTES_BY_ID.get("sumerian_travertine")!;
  const pal = resolvePalette(palDef);

  const baseDef: ModularModuleDef =
    MODULAR_MODULES_BY_ID.get(norm.base) ?? MODULAR_MODULES_BY_ID.get("grand_stair_plinth")!;
  const roofDef: ModularModuleDef =
    MODULAR_MODULES_BY_ID.get(norm.roof) ?? MODULAR_MODULES_BY_ID.get("terracotta_hipped_lantern")!;
  const accentDef: ModularModuleDef =
    MODULAR_MODULES_BY_ID.get(norm.accent) ?? MODULAR_MODULES_BY_ID.get("none")!;

  const S = MODULAR_METERS_TO_WORLD;
  const buckets: PBRBuckets = {
    solid: new MeshComposer(),
    metallic: new MeshComposer(),
    glazed: new MeshComposer(),
    emissive: new MeshComposer(),
    glass: new MeshComposer(),
  };

  // Subtle architectural base flare ONLY for mega-arcologies (>54m, 10M–5B+ cities) so tall ziggurats keep a broad-shouldered monumental silhouette!
  const metrics = computeModularStackMetrics(norm);
  const megaFlare =
    metrics.totalHeightMeters > 54.0
      ? Math.min(1.95, 1.0 + ((metrics.totalHeightMeters - 54.0) / 135.0) * 0.95)
      : 1.0;

  // 1. Podium grounded at y = 0
  const podiumBaseW = baseDef.baseWidthMeters * S * megaFlare;
  const podiumTopW = baseDef.topSocketMeters * S * megaFlare;
  const podiumH = baseDef.heightMeters * S * Math.min(1.35, 1.0 + (megaFlare - 1.0) * 0.38);
  buildPodiumModule(baseDef.id, buckets, pal, podiumBaseW, podiumTopW, podiumH);

  // 2. Socket-snapped body & setback floor stack
  let curY = podiumH;
  let curW_m = baseDef.topSocketMeters * megaFlare;
  const firstFloorW = curW_m * S;
  const floorList = norm.floors.length > 0 ? norm.floors.slice(0, MAX_STACK_FLOORS) : ["lancet_ashlar_hall"];

  for (let i = 0; i < floorList.length; i++) {
    const fDef = MODULAR_MODULES_BY_ID.get(floorList[i]!) ?? MODULAR_MODULES_BY_ID.get("lancet_ashlar_hall")!;
    const botW = curW_m * S;
    const minTop_m = 3.6 + (megaFlare - 1.0) * 2.2;
    const nextW_m = Math.max(minTop_m, curW_m * (fDef.taperFactor || 0.95));
    const topW = nextW_m * S;
    const fH = fDef.heightMeters * S;

    if (fDef.slot === "setback") {
      buildSetbackModule(fDef.id, buckets, pal, curY, botW, topW, fH);
    } else {
      buildBodyModule(fDef.id, buckets, pal, curY, botW, topW, fH, i);
    }

    curY += fH;
    curW_m = nextW_m;
  }

  const shaftH = curY - podiumH;

  // 3. Crown snapped cleanly onto final socket width
  buildCrownModule(roofDef.id, buckets, pal, curY, curW_m * S, roofDef.heightMeters * S);

  // 4. Side wings anchored directly to y = 0 podium corners & lower shaft
  buildWingsModule(accentDef.id, buckets, pal, podiumBaseW, podiumH, shaftH, firstFloorW);

  const moduleCount = 2 + floorList.length + (accentDef.id !== "none" ? 1 : 0);
  return finalizeModularBuckets(buckets, moduleCount);
}
