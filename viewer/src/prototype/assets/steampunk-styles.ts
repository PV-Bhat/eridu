/**
 * ERiDU — Sumer-Steampunk 10-Level × 12-Role × 4-Style Modular 3D Architectural Compiler (`steampunk-styles.ts`)
 *
 * Implements 4 parallel, visually unmistakable, cross-stackable alternate-modern Sumer-Steampunk
 * architectural styles across 10 readable mid-rise levels (L1..L10, ~2.2u -> ~24.5u), all 12
 * economic BuildingRoles, 4 monumental L1..L10 Castles (~12u -> ~33u), and 4 styled river bridges:
 *
 *   1. `bastion_fort`          — Boxy fortified limestone/basalt keeps, chamfered corner bastions,
 *                                riveted bronze buttresses, crenelated merlons & clockwork ramparts.
 *   2. `rotunda_arcade`        — Round 10-sided travertine drums, semicircular colonnaded arcades,
 *                                circular brass oculus bays, copper pressure collars & ribbed lapis domes.
 *   3. `samarra_spiral`        — Malwiya-inspired progressively twisting stories (+10 deg/floor),
 *                                exterior wrapping stepped spiral ramp, coiled copper steam pipes & turbine crown.
 *   4. `aqueduct_conservatory` — Multi-bay arched stone viaduct base, cantilevered hanging cypress
 *                                terraces, copper Archimedean water-lift pipes & verdigris glass conservatories.
 *
 * Every mesh splits cleanly into 5 PBR channels (`solid`, `metallic`, `glazed`, `emissive`, `glass`),
 * receives distortion-free box-projected UVs via `applySkyscraperUVs`, grounds cleanly at `y = 0`,
 * and maintains strict physical clearance (`>= 0.025u` mortised seams & monotonic facade layering)
 * for ZERO Z-fighting across all zoom altitudes.
 */

import * as THREE from "three";
import { MeshComposer } from "./builder";
import { applySkyscraperUVs } from "./skyscraper-textures";
import {
  ARCHITECTURAL_STYLE_BY_ID,
  BUILDING_LEVEL_MILESTONES,
  MAX_BUILDING_LEVEL,
  type ArchitecturalStyleId,
  type BuildingRole,
} from "../types";

// ---------------------------------------------------------------- Public Types

export type BuildingVariant = 0 | 1 | 2;

export interface RoleLevelSpec {
  stories: number;
  maxStories: number;
  roleTitle: string;
  unlockHint: string;
}

export interface CompiledSteampunkMesh {
  solid: THREE.BufferGeometry;
  metallic?: THREE.BufferGeometry;
  glazed?: THREE.BufferGeometry;
  emissive: THREE.BufferGeometry;
  glass?: THREE.BufferGeometry;
  bounds: { width: number; height: number; depth: number };
  style: ArchitecturalStyleId;
  level: number;
  stories: number;
  role: BuildingRole | "castle" | "bridge" | "infill" | "harbor";
  stats: {
    solidTris: number;
    metallicTris: number;
    glazedTris: number;
    emissiveTris: number;
    glassTris: number;
    totalTris: number;
  };
  dispose: () => void;
}

export interface StyleVisualSignature {
  id: ArchitecturalStyleId;
  name: string;
  shortName: string;
  silhouette: string;
  castleName: string;
  primaryPlan: "boxy_bastion" | "round_drum" | "helical_twist" | "arched_viaduct";
  twistPerFloorDeg: number;
  crownArchetype: "clockwork_bastion" | "ribbed_lapis_dome" | "helical_turbine" | "verdigris_conservatory";
  palette: {
    wall: string;
    stone: string;
    metal: string;
    glazed: string;
    roof: string;
    glass: string;
    emissive: string;
  };
}

export interface StyledMeshCache {
  getBuilding: (role: BuildingRole, level: number, style: ArchitecturalStyleId, variant?: BuildingVariant) => CompiledSteampunkMesh;
  getCastle: (level: number, style: ArchitecturalStyleId) => CompiledSteampunkMesh;
  getBridge: (style: ArchitecturalStyleId, spanLength?: number) => CompiledSteampunkMesh;
  getPerimeterInfill: (style: ArchitecturalStyleId, level: number, variant?: BuildingVariant) => CompiledSteampunkMesh;
  getHarbor: (style: ArchitecturalStyleId, level: number) => CompiledSteampunkMesh;
  getCrossStyle: (
    baseStyle: ArchitecturalStyleId,
    bodyStyle: ArchitecturalStyleId,
    crownStyle: ArchitecturalStyleId,
    level: number,
    role: BuildingRole,
    variant?: BuildingVariant,
  ) => CompiledSteampunkMesh;
  size: () => number;
  dispose: () => void;
}

// ---------------------------------------------------------------- Style Palettes (Warm Alternate-Modern Sumer-Steampunk!)

interface StylePalette {
  wall: number;
  wallDark: number;
  wallLight: number;
  stone: number;
  stoneDark: number;
  stoneLight: number;
  roof: number;
  roofDark: number;
  glazed: number;
  glazedLight: number;
  metal: number;
  metalDark: number;
  metalCopper: number;
  timber: number;
  timberLight: number;
  glass: number;
  foliage: number;
  foliageDark: number;
  foliageLight: number;
  water: number;
  emissive: number;
  ember: number;
  recess: number;
}

const STYLE_PALETTES: Readonly<Record<ArchitecturalStyleId, StylePalette>> = {
  // Warm sunlit charcoal-bronze sandstone & terracotta-rust battlements (22% lighter, never grim/black!)
  bastion_fort: {
    wall: 0xd9ccb2,
    wallDark: 0xbba98e,
    wallLight: 0xe8dec8,
    stone: 0x867c6e,
    stoneDark: 0x675e53,
    stoneLight: 0xa89d8c,
    roof: 0xa65336,
    roofDark: 0x7e3d26,
    glazed: 0xb25838,
    glazedLight: 0xce6f4b,
    metal: 0xb28c50,
    metalDark: 0x7e653d,
    metalCopper: 0xc87a46,
    timber: 0x68482c,
    timberLight: 0x926843,
    glass: 0x4b5c64,
    foliage: 0x4f7340,
    foliageDark: 0x39562e,
    foliageLight: 0x729656,
    water: 0x458f9c,
    emissive: 0xffc062,
    ember: 0xff7a34,
    recess: 0x221d1a,
  },
  // Pure sculptural honey-ochre travertine drums, burnished hammered brass & Ishtar cobalt-lapis domes
  rotunda_arcade: {
    wall: 0xe3ce9f,
    wallDark: 0xc2ae84,
    wallLight: 0xf2e4c2,
    stone: 0xc0aa85,
    stoneDark: 0x928062,
    stoneLight: 0xdac8a7,
    roof: 0xa94f33,
    roofDark: 0x803a24,
    glazed: 0x245994,
    glazedLight: 0x3976b8,
    metal: 0xd09e46,
    metalDark: 0x9c732e,
    metalCopper: 0xca7c42,
    timber: 0x664428,
    timberLight: 0x926841,
    glass: 0x43677d,
    foliage: 0x4b7841,
    foliageDark: 0x34592f,
    foliageLight: 0x719e5a,
    water: 0x429eb0,
    emissive: 0xffcf70,
    ember: 0xff8036,
    recess: 0x1c1714,
  },
  // Warm burnt-amber sandstone, terracotta-gold & DEEP ROYAL COBALT glaze (ZERO teal — cleanly separated from Aqueduct!)
  samarra_spiral: {
    wall: 0xe3bb76,
    wallDark: 0xc29756,
    wallLight: 0xf2d398,
    stone: 0xc0995e,
    stoneDark: 0x917042,
    stoneLight: 0xd9b77f,
    roof: 0xba5e30,
    roofDark: 0x8e4421,
    glazed: 0x264b8c,
    glazedLight: 0x3b67b5,
    metal: 0xd99b38,
    metalDark: 0xa17026,
    metalCopper: 0xd17538,
    timber: 0x6e4827,
    timberLight: 0x9a6a3f,
    glass: 0x4b5a68,
    foliage: 0x527d42,
    foliageDark: 0x3b5d30,
    foliageLight: 0x78a35a,
    water: 0x3f7ca3,
    emissive: 0xffd676,
    ember: 0xff8238,
    recess: 0x1e1813,
  },
  // Warm sun-baked cream travertine sandstone & aged copper-verdigris botanical masonry (NEVER cold neon cyan glass!)
  aqueduct_conservatory: {
    wall: 0xe8ddc6,
    wallDark: 0xc9bca2,
    wallLight: 0xf3ead8,
    stone: 0xc7bba4,
    stoneDark: 0x9c907b,
    stoneLight: 0xe0d6c2,
    roof: 0x4e8673,
    roofDark: 0x386455,
    glazed: 0x3b7f70,
    glazedLight: 0x529b8a,
    metal: 0x588e7b,
    metalDark: 0x3e6a5b,
    metalCopper: 0xcd763f,
    timber: 0x694a2f,
    timberLight: 0x946e48,
    glass: 0x8aa695,
    foliage: 0x467943,
    foliageDark: 0x315930,
    foliageLight: 0x70a258,
    water: 0x4c9a9b,
    emissive: 0xffda86,
    ember: 0xff843c,
    recess: 0x201e1a,
  },
};

function toHexStr(hex: number): string {
  return `#${hex.toString(16).padStart(6, "0")}`;
}

export function getStyleVisualSignature(style: ArchitecturalStyleId): StyleVisualSignature {
  const meta = ARCHITECTURAL_STYLE_BY_ID[style];
  const p = STYLE_PALETTES[style];
  const primaryPlan =
    style === "bastion_fort"
      ? "boxy_bastion"
      : style === "rotunda_arcade"
        ? "round_drum"
        : style === "samarra_spiral"
          ? "helical_twist"
          : "arched_viaduct";
  const crownArchetype =
    style === "bastion_fort"
      ? "clockwork_bastion"
      : style === "rotunda_arcade"
        ? "ribbed_lapis_dome"
        : style === "samarra_spiral"
          ? "helical_turbine"
          : "verdigris_conservatory";
  return {
    id: style,
    name: meta.name,
    shortName: meta.shortName,
    silhouette: meta.silhouette,
    castleName: meta.castleName,
    primaryPlan,
    twistPerFloorDeg: style === "samarra_spiral" ? 18 : 0,
    crownArchetype,
    palette: {
      wall: toHexStr(p.wall),
      stone: toHexStr(p.stone),
      metal: toHexStr(p.metal),
      glazed: toHexStr(p.glazed),
      roof: toHexStr(p.roof),
      glass: toHexStr(p.glass),
      emissive: toHexStr(p.emissive),
    },
  };
}

// ---------------------------------------------------------------- Shared PBR Composer & Primitive Helpers

interface PBRBuckets {
  solid: MeshComposer;
  metallic: MeshComposer;
  glazed: MeshComposer;
  emissive: MeshComposer;
  glass: MeshComposer;
}

function makeBuckets(): PBRBuckets {
  return {
    solid: new MeshComposer(),
    metallic: new MeshComposer(),
    glazed: new MeshComposer(),
    emissive: new MeshComposer(),
    glass: new MeshComposer(),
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

const CYL_10_GEO: THREE.BufferGeometry = (() => {
  const raw = new THREE.CylinderGeometry(1, 1, 1, 10);
  raw.translate(0, 0.5, 0);
  const nonIdx = raw.toNonIndexed();
  raw.dispose();
  nonIdx.computeVertexNormals();
  return nonIdx;
})();

const OCTA_GEO: THREE.BufferGeometry = (() => {
  const raw = new THREE.OctahedronGeometry(1, 0);
  const nonIdx = raw.index ? raw.toNonIndexed() : raw;
  if (nonIdx !== raw) raw.dispose();
  nonIdx.computeVertexNormals();
  return nonIdx;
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

/** Grounded smooth 10-sided cylinder (or tapered frustum via CylinderGeometry) with crisp architectural facets. */
function drum(
  m: MeshComposer,
  rTop: number,
  rBot: number,
  h: number,
  segs: number,
  col: number,
  x: number,
  y: number,
  z: number,
  ry = 0,
  ao?: { bottom?: number; top?: number; jitter?: number },
): void {
  if (h <= 1e-4 || (rTop <= 1e-4 && rBot <= 1e-4)) return;
  if (segs === 10 && Math.abs(rTop - rBot) < 1e-4) {
    m.addGeometry(CYL_10_GEO, col, { x, y, z, ry, sx: rTop, sy: h, sz: rTop }, ao);
    return;
  }
  const g = new THREE.CylinderGeometry(rTop, rBot, h, segs);
  g.translate(0, h * 0.5, 0);
  m.addGeometry(g, col, { x, y, z, ry }, ao);
  g.dispose();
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
  if (h <= 1e-4) return;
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
    ...q(0, 1, 5, 4),
    ...q(1, 2, 6, 5),
    ...q(2, 3, 7, 6),
    ...q(3, 0, 4, 7),
    ...q(4, 5, 6, 7),
    ...q(3, 2, 1, 0),
  ]);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(verts, 3));
  m.addGeometry(g, col, { x, y, z, ry });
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
  m.addGeometry(OCTA_GEO, col, { x, y, z, ry, sx: r * sx, sy: r * sy, sz: r * sz }, ao);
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
  tubSegs = 12,
  arc = Math.PI * 2,
): void {
  const g = new THREE.TorusGeometry(r, tube, 5, tubSegs, arc);
  m.addGeometry(g, col, { x, y, z, rx, ry, rz });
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

function rotXZ(lx: number, lz: number, ry: number): [number, number] {
  const s = Math.sin(ry);
  const c = Math.cos(ry);
  return [lx * c + lz * s, -lx * s + lz * c];
}

/** Exact radial distance from origin to the perimeter of an axis-aligned square of half-width `halfW` rotated by `boxYaw`. */
function squareWallRadius(halfW: number, angle: number, boxYaw: number): number {
  const localA = angle - boxYaw;
  const denom = Math.max(Math.abs(Math.cos(localA)), Math.abs(Math.sin(localA)), 1e-4);
  return halfW / denom;
}

// ---------------------------------------------------------------- Zero-Z-Fighting Architectural Craft Helpers

/**
 * Strictly monotonic recessed architectural window bay (all back AND front depth planes staggered by >= 0.015u).
 * `cx, cz` sit on the outer face of the host wall; outward normal points along local `+Z` rotated by `ry`.
 */
function addWindowBay(
  b: PBRBuckets,
  pal: StylePalette,
  cx: number,
  y: number,
  cz: number,
  ry: number,
  winW: number,
  winH: number,
  mode: "emissive" | "glass" | "ember" = "emissive",
  withMullion = true,
): void {
  const sinR = Math.sin(ry);
  const cosR = Math.cos(ry);
  const p = (lx: number, ly: number, lz: number): [number, number, number] => [
    cx + lx * cosR + lz * sinR,
    y + ly,
    cz - lx * sinR + lz * cosR,
  ];
  const jambW = Math.max(0.06, winW * 0.15);

  // Sill [-0.075..+0.195]
  const [sx, sy, sz] = p(0, -0.055, 0.060);
  box(b.solid, winW + jambW * 2.0, 0.07, 0.27, pal.stoneLight, sx, sy, sz, ry);

  // Side jambs [-0.055..+0.125]
  for (const side of [-1, 1]) {
    const [jx, jy, jz] = p(side * (winW * 0.5 + jambW * 0.45), -0.005, 0.035);
    box(b.solid, jambW, winH * 0.84, 0.18, pal.stoneLight, jx, jy, jz, ry);
  }
  // Stepped arch hood [-0.095..+0.155]
  const [hx, hy, hz] = p(0, winH * 0.80, 0.030);
  box(b.solid, winW + jambW * 1.9, Math.max(0.07, winH * 0.14), 0.25, pal.stoneLight, hx, hy, hz, ry);

  // Dark recessed backing [-0.015..+0.045] (strictly proud of wall face at 0)
  const [rx, ry0, rz] = p(0, 0.016, 0.015);
  box(b.solid, winW * 0.94, winH * 0.80, 0.06, pal.recess, rx, ry0, rz, ry);

  if (mode === "glass") {
    // Emissive warm core [+0.056..+0.080], outer DoubleSide glass [+0.095..+0.117]
    const [ex, ey, ez] = p(0, 0.09, 0.068);
    box(b.emissive, winW * 0.66, winH * 0.60, 0.024, pal.emissive, ex, ey, ez, ry, { bottom: 0.94, top: 1.06, jitter: 0.02 });
    const [gx, gy, gz] = p(0, 0.045, 0.106);
    box(b.glass, winW * 0.82, winH * 0.74, 0.022, pal.glass, gx, gy, gz, ry);
  } else {
    // Glowing pane [+0.030..+0.082] (+0.037 proud of recess!)
    const [gx, gy, gz] = p(0, 0.045, 0.056);
    const col = mode === "ember" ? pal.ember : pal.emissive;
    box(b.emissive, winW * 0.78, winH * 0.73, 0.052, col, gx, gy, gz, ry, { bottom: 0.92, top: 1.08, jitter: 0.02 });
  }

  if (withMullion) {
    // Staggered bronze mullion [+0.129..+0.167] & transom [+0.139..+0.155]
    const [mx, my, mz] = p(0, 0.030, 0.148);
    box(b.metallic, Math.max(0.038, winW * 0.08), winH * 0.77, 0.038, pal.metal, mx, my, mz, ry);
    const [tx, ty, tz] = p(0, winH * 0.46, 0.147);
    box(b.metallic, winW * 0.84, Math.max(0.036, winH * 0.055), 0.016, pal.metal, tx, ty, tz, ry);
  }
}

function addFourSideWindowRow(
  b: PBRBuckets,
  pal: StylePalette,
  y: number,
  wallW: number,
  winH: number,
  count: number,
  yawOffset: number,
  mode: "emissive" | "glass" | "ember" = "emissive",
  withMullion = true,
): void {
  const usable = wallW * 0.68;
  const spacing = usable / Math.max(1, count);
  const winW = Math.min(spacing * 0.56, winH * 0.64);
  for (let side = 0; side < 4; side++) {
    const ry = yawOffset + side * Math.PI * 0.5;
    for (let i = 0; i < count; i++) {
      const lx = -usable * 0.5 + (i + 0.5) * spacing;
      const lz = wallW * 0.5;
      const [wx, wz] = rotXZ(lx, lz, ry);
      addWindowBay(b, pal, wx, y, wz, ry, winW, winH, mode, withMullion);
    }
  }
}

/** Mortised carved cornice sealing the top of any podium or floor at `yTop` with ZERO coplanar overlap. */
function addMortisedCornice(
  b: PBRBuckets,
  pal: StylePalette,
  yTop: number,
  w: number,
  yaw = 0,
  glazedBand = false,
  isRound = false,
): void {
  if (isRound) {
    const r = w * 0.5;
    if (glazedBand) {
      drum(b.glazed, r + 0.09, r + 0.09, 0.105, 10, pal.glazed, 0, yTop - 0.315, 0, yaw);
    }
    drum(b.solid, r + 0.14, r + 0.11, 0.115, 10, pal.stoneLight, 0, yTop - 0.225, 0, yaw);
    drum(b.solid, r + 0.21, r + 0.18, 0.095, 10, pal.stone, 0, yTop - 0.125, 0, yaw);
    drum(b.metallic, r + 0.25, r + 0.24, 0.048, 10, pal.metal, 0, yTop - 0.056, 0, yaw);
    return;
  }
  if (glazedBand) {
    box(b.glazed, w + 0.16, 0.105, w + 0.16, pal.glazed, 0, yTop - 0.315, 0, yaw);
  }
  box(b.solid, w + 0.24, 0.115, w + 0.24, pal.stoneLight, 0, yTop - 0.225, 0, yaw);
  box(b.solid, w + 0.36, 0.095, w + 0.36, pal.stone, 0, yTop - 0.125, 0, yaw);
  box(b.metallic, w + 0.42, 0.048, w + 0.42, pal.metal, 0, yTop - 0.056, 0, yaw);
}

/** Grounded classical fluted column with mortised base & metallic abacus (zero coplanar seams). */
function addColumn(
  b: PBRBuckets,
  pal: StylePalette,
  x: number,
  y: number,
  z: number,
  r: number,
  h: number,
  ry = 0,
): void {
  const baseH = Math.min(0.14, h * 0.12);
  const capH = Math.min(0.14, h * 0.12);
  box(b.solid, r * 2.4, baseH + 0.018, r * 2.4, pal.stoneLight, x, y - 0.018, z, ry);
  drum(b.solid, r * 0.88, r * 1.0, Math.max(0.12, h - baseH - capH + 0.032), 8, pal.wallLight, x, y + baseH - 0.016, z, ry);
  box(b.metallic, r * 2.55, capH + 0.016, r * 2.55, pal.metal, x, y + h - capH, z, ry);
}

/** Lean organic sculpted botanical foliage lobe (`5` radial segs = 20 tris). */
function addOrganicLobe(
  m: MeshComposer,
  rx: number,
  h: number,
  rz: number,
  hex: number,
  x: number,
  y: number,
  z: number,
  seed = 0,
  topRatio = 0.62,
): void {
  const segs = 5;
  const verts: number[] = [];
  const push = (a: [number, number, number], b: [number, number, number], d: [number, number, number]) => {
    verts.push(a[0], a[1], a[2], b[0], b[1], b[2], d[0], d[1], d[2]);
  };
  const mid: [number, number, number][] = [];
  const top: [number, number, number][] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2 + seed * 0.7;
    const j1 = 0.88 + 0.20 * Math.abs(Math.sin(i * 2.3 + seed * 1.9));
    const j2 = 0.90 + 0.16 * Math.abs(Math.cos(i * 1.7 + seed * 2.4));
    mid.push([Math.cos(a) * rx * j1, h * 0.32, Math.sin(a) * rz * j1]);
    top.push([Math.cos(a) * rx * topRatio * j2, h * 0.76, Math.sin(a) * rz * topRatio * j2]);
  }
  const bot: [number, number, number] = [0, 0, 0];
  const apex: [number, number, number] = [Math.sin(seed) * rx * 0.05, h, Math.cos(seed) * rz * 0.05];
  for (let i = 0; i < segs; i++) {
    const n = (i + 1) % segs;
    push(bot, mid[i]!, mid[n]!);
    push(mid[i]!, top[i]!, top[n]!);
    push(mid[i]!, top[n]!, mid[n]!);
    push(top[i]!, apex, top[n]!);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(verts), 3));
  m.addGeometry(g, hex, { x, y, z }, { bottom: 0.84, top: 1.12, jitter: 0.03 });
  g.dispose();
}

/** Refined multi-tier sculpted Mediterranean cypress tree grounded inside a planter or terrace (zero crude cones!). */
function addCypress(b: PBRBuckets, pal: StylePalette, x: number, y: number, z: number, scale = 1.0): void {
  const s = scale;
  const seed = x * 1.9 + z * 2.7;
  drum(b.solid, 0.055 * s, 0.085 * s, 0.34 * s, 5, pal.timber, x, y, z);
  addOrganicLobe(b.solid, 0.24 * s, 0.56 * s, 0.23 * s, pal.foliageDark, x, y + 0.20 * s, z, seed, 0.72);
  addOrganicLobe(b.solid, 0.21 * s, 0.56 * s, 0.20 * s, pal.foliage, x + 0.015 * s, y + 0.46 * s, z - 0.012 * s, seed + 1.2, 0.66);
  addOrganicLobe(b.solid, 0.16 * s, 0.50 * s, 0.15 * s, pal.foliageLight, x - 0.012 * s, y + 0.72 * s, z + 0.01 * s, seed + 2.4, 0.58);
  addOrganicLobe(b.solid, 0.10 * s, 0.40 * s, 0.10 * s, pal.foliageLight, x, y + 0.96 * s, z, seed + 3.6, 0.44);
}

/** Sculpted corner brazier pedestal + bronze tripod bowl + amber flame pod. */
function addBrazier(b: PBRBuckets, pal: StylePalette, x: number, y: number, z: number, scale = 1.0): void {
  const s = scale;
  box(b.solid, 0.30 * s, 0.38 * s + 0.016, 0.30 * s, pal.stone, x, y - 0.016, z);
  drum(b.metallic, 0.20 * s, 0.11 * s, 0.18 * s + 0.015, 8, pal.metal, x, y + 0.38 * s - 0.015, z);
  addOcta(b.emissive, 0.12 * s, pal.emissive, x, y + 0.64 * s, z, 0.85, 1.4, 0.85, 0, { bottom: 0.94, top: 1.08, jitter: 0.02 });
}

/** Vertical copper steam riser pipe with brass flange collars — iconic warm Sumer-Steampunk motif! */
function addSteamPipe(
  b: PBRBuckets,
  pal: StylePalette,
  x: number,
  y0: number,
  z: number,
  h: number,
  r = 0.065,
  flanges = 2,
): void {
  if (h <= 0.15) return;
  drum(b.metallic, r, r, h, 6, pal.metalCopper, x, y0, z);
  for (let i = 0; i < flanges; i++) {
    const fy = y0 + h * ((i + 1) / (flanges + 1));
    drum(b.metallic, r * 1.65, r * 1.65, 0.07, 6, pal.metal, x, fy, z);
  }
}

/** Non-overlapping 4-sided stone parapet balustrade (shortens ±X rails inside ±Z rails -> ZERO corner Z-fighting!). */
function addBalustrade(
  b: PBRBuckets,
  pal: StylePalette,
  y: number,
  outerW: number,
  h: number,
  thick: number,
  yaw = 0,
  col?: number,
): void {
  const c = col ?? pal.stoneLight;
  const off = outerW * 0.5 - thick * 0.5;
  const innerLen = Math.max(0.15, outerW - thick * 2 - 0.04);
  for (const sz of [-1, 1]) {
    const [rx, rz] = rotXZ(0, sz * off, yaw);
    box(b.solid, outerW, h, thick, c, rx, y, rz, yaw);
  }
  for (const sx of [-1, 1]) {
    const [rx, rz] = rotXZ(sx * off, 0, yaw);
    box(b.solid, thick, h, innerLen, c, rx, y, rz, yaw);
  }
}

/** Flush outward-facing circular brass oculus window on round drums (guaranteed radial clearance!). */
function addOculusWindow(
  b: PBRBuckets,
  pal: StylePalette,
  cx: number,
  cy: number,
  cz: number,
  ry: number,
  ocR: number,
  col?: number,
): void {
  const sinR = Math.sin(ry);
  const cosR = Math.cos(ry);
  const backG = new THREE.CylinderGeometry(ocR * 1.02, ocR * 1.02, 0.045, 8);
  backG.rotateX(Math.PI * 0.5);
  const discG = new THREE.CylinderGeometry(ocR * 0.80, ocR * 0.80, 0.042, 8);
  discG.rotateX(Math.PI * 0.5);

  b.solid.addGeometry(backG, pal.recess, { x: cx + sinR * 0.038, y: cy, z: cz + cosR * 0.038, ry });
  b.emissive.addGeometry(
    discG,
    col ?? pal.emissive,
    { x: cx + sinR * 0.070, y: cy, z: cz + cosR * 0.070, ry },
    { bottom: 0.94, top: 1.08, jitter: 0.02 },
  );
  addTorus(b.metallic, ocR, Math.max(0.038, ocR * 0.22), pal.metal, cx + sinR * 0.095, cy, cz + cosR * 0.095, 0, ry, 0, 10);

  backG.dispose();
  discG.dispose();
}

// ---------------------------------------------------------------- Role-Stratified Height & Footprint Scaling (L1..L10 Mid-Size City!)

interface BuildingPlanSpec {
  level: number;
  stories: number;
  /** Core tower/shaft podium base width. */
  baseW: number;
  /** Unified dressed-stone compound plinth dimensions (strictly <= 7.6u so total bounds <= 8.35u!). */
  compoundW: number;
  compoundD: number;
  podiumH: number;
  floorHeights: number[];
  floorWidths: number[];
  crownH: number;
  topW: number;
  tier: "civic" | "manor" | "residential" | "industrial" | "agrarian";
}

interface RoleMassingSpec {
  tier: "civic" | "manor" | "residential" | "industrial" | "agrarian";
  l1H: number;
  l10H: number;
  l10Stories: number;
  l1ShaftW: number;
  l10ShaftW: number;
  l1CompoundW: number;
  l10CompoundW: number;
  l1CompoundD: number;
  l10CompoundD: number;
}

const ROLE_MASSING: Readonly<Record<BuildingRole, RoleMassingSpec>> = {
  // Civic Landmark (9–10 stories, grand stepped twin-wing guild tower, ~20.4u at L10)
  "guild hall": {
    tier: "civic",
    l1H: 3.0,
    l10H: 20.4,
    l10Stories: 10,
    l1ShaftW: 4.1,
    l10ShaftW: 5.2,
    l1CompoundW: 5.8,
    l10CompoundW: 7.8,
    l1CompoundD: 4.6,
    l10CompoundD: 6.4,
  },
  // Aristocratic Mid-Rise (8–9 stories, broad terraced courtyard mansion, ~17.5u at L10)
  "great house": {
    tier: "manor",
    l1H: 2.7,
    l10H: 17.5,
    l10Stories: 9,
    l1ShaftW: 3.9,
    l10ShaftW: 5.1,
    l1CompoundW: 5.6,
    l10CompoundW: 7.6,
    l1CompoundD: 4.5,
    l10CompoundD: 6.3,
  },
  // Urban Residential Mid-Rise (7–8 stories, broad grounded courtyard apartment block H/W ~ 1.68:1 at L10!)
  house: {
    tier: "residential",
    l1H: 2.4,
    l10H: 13.4,
    l10Stories: 8,
    l1ShaftW: 3.9,
    l10ShaftW: 5.1,
    l1CompoundW: 5.6,
    l10CompoundW: 7.7,
    l1CompoundD: 4.6,
    l10CompoundD: 6.3,
  },
  // Sumer-Steampunk Industrial Ateliers & Foundries (broad 5–6 story twin-bay factory halls, ~11.6u–12.6u at L10)
  kiln: {
    tier: "industrial",
    l1H: 2.35,
    l10H: 12.6,
    l10Stories: 6,
    l1ShaftW: 3.5,
    l10ShaftW: 4.6,
    l1CompoundW: 5.6,
    l10CompoundW: 7.8,
    l1CompoundD: 4.5,
    l10CompoundD: 6.0,
  },
  weavery: {
    tier: "industrial",
    l1H: 2.3,
    l10H: 12.2,
    l10Stories: 6,
    l1ShaftW: 3.5,
    l10ShaftW: 4.6,
    l1CompoundW: 5.6,
    l10CompoundW: 7.8,
    l1CompoundD: 4.5,
    l10CompoundD: 6.0,
  },
  bakery: {
    tier: "industrial",
    l1H: 2.3,
    l10H: 12.0,
    l10Stories: 6,
    l1ShaftW: 3.5,
    l10ShaftW: 4.6,
    l1CompoundW: 5.6,
    l10CompoundW: 7.8,
    l1CompoundD: 4.5,
    l10CompoundD: 6.0,
  },
  joinery: {
    tier: "industrial",
    l1H: 2.25,
    l10H: 11.8,
    l10Stories: 6,
    l1ShaftW: 3.5,
    l10ShaftW: 4.6,
    l1CompoundW: 5.6,
    l10CompoundW: 7.8,
    l1CompoundD: 4.5,
    l10CompoundD: 6.0,
  },
  winery: {
    tier: "industrial",
    l1H: 2.25,
    l10H: 11.6,
    l10Stories: 6,
    l1ShaftW: 3.5,
    l10ShaftW: 4.6,
    l1CompoundW: 5.6,
    l10CompoundW: 7.8,
    l1CompoundD: 4.5,
    l10CompoundD: 6.0,
  },
  // Broad Stepped Urban-Agrarian Conservatories / Quarry Works / Steam Sawmills (3–4 stories, ~8.6u–9.0u at L10)
  "clay pit": {
    tier: "agrarian",
    l1H: 2.1,
    l10H: 9.0,
    l10Stories: 4,
    l1ShaftW: 3.4,
    l10ShaftW: 4.5,
    l1CompoundW: 5.6,
    l10CompoundW: 7.8,
    l1CompoundD: 4.5,
    l10CompoundD: 6.0,
  },
  farm: {
    tier: "agrarian",
    l1H: 2.0,
    l10H: 8.8,
    l10Stories: 4,
    l1ShaftW: 3.4,
    l10ShaftW: 4.5,
    l1CompoundW: 5.6,
    l10CompoundW: 7.8,
    l1CompoundD: 4.5,
    l10CompoundD: 6.0,
  },
  woodlot: {
    tier: "agrarian",
    l1H: 2.0,
    l10H: 8.8,
    l10Stories: 4,
    l1ShaftW: 3.4,
    l10ShaftW: 4.5,
    l1CompoundW: 5.6,
    l10CompoundW: 7.8,
    l1CompoundD: 4.5,
    l10CompoundD: 6.0,
  },
  "flax field": {
    tier: "agrarian",
    l1H: 2.0,
    l10H: 8.6,
    l10Stories: 4,
    l1ShaftW: 3.4,
    l10ShaftW: 4.5,
    l1CompoundW: 5.6,
    l10CompoundW: 7.8,
    l1CompoundD: 4.5,
    l10CompoundD: 6.0,
  },
};

// Legacy steampunk 10-step curve (0.0 -> 1.0); L11/L12 clamp cleanly at 1.0 until Classic Caesar V L11–L12 land.
const LEVEL_PROGRESS_CURVE: readonly number[] = [
  0.00, // L1
  0.09, // L2
  0.19, // L3
  0.30, // L4
  0.41, // L5
  0.53, // L6
  0.65, // L7
  0.77, // L8
  0.89, // L9
  1.00, // L10
  1.00, // L11 (legacy clamp)
  1.00, // L12 (legacy clamp)
];

const ROLE_TITLES: Readonly<Record<BuildingRole, string>> = {
  "guild hall": "Civic Guild Exchange",
  "great house": "Grand Terrace Manor",
  house: "Courtyard Apartment Block",
  kiln: "Foundry Kilnworks",
  weavery: "Jacquard Loom Hall",
  bakery: "Steam Mill & Bakery",
  joinery: "Timber Gantry Works",
  winery: "Steam Distillery",
  "clay pit": "Brick Quarry Works",
  farm: "Botanical Conservatory",
  woodlot: "Steam Sawmill Grove",
  "flax field": "Flax Retting Terraces",
};

function resolveRoleStories(role: BuildingRole, clampedLevel: number): number {
  const spec = ROLE_MASSING[role];
  const legLevel = Math.min(10, clampedLevel);
  const milestoneStories = BUILDING_LEVEL_MILESTONES[legLevel - 1]!.stories;
  const scaledStories = Math.round(1 + ((legLevel - 1) / 9) * (spec.l10Stories - 1));
  return Math.max(1, Math.min(spec.l10Stories, Math.min(milestoneStories, scaledStories)));
}

/**
 * Authoritative role-stratified floor/story specification matching `computeBuildingPlan` 1:1.
 * Used by inspectors & scene picking so L10 Wineries honestly report `6 / 6 floors · Steam Distillery`
 * and L10 Farms honestly report `4 / 4 floors · Botanical Conservatory`.
 */
export function getRoleLevelSpec(role: BuildingRole, rawLevel: number): RoleLevelSpec {
  const level = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(rawLevel)));
  const maxStories = ROLE_MASSING[role].l10Stories;
  const stories = resolveRoleStories(role, level);
  const roleTitle = ROLE_TITLES[role];
  if (level >= MAX_BUILDING_LEVEL) {
    return {
      stories,
      maxStories,
      roleTitle,
      unlockHint: `Apex L${MAX_BUILDING_LEVEL} ${roleTitle} complete (${maxStories}/${maxStories} floors, full style crown & filigree)`,
    };
  }
  const nextLevel = level + 1;
  const nextStories = resolveRoleStories(role, nextLevel);
  const nextMilestone = BUILDING_LEVEL_MILESTONES[nextLevel - 1]!;
  const storyDelta =
    nextStories > stories
      ? `+${nextStories - stories} floor (${nextStories}/${maxStories} floors) · `
      : `Tier L${nextLevel} craft · `;
  return {
    stories,
    maxStories,
    roleTitle,
    unlockHint: `${storyDelta}${nextMilestone.visualUnlock}`,
  };
}

function computeBuildingPlan(
  role: BuildingRole,
  rawLevel: number,
  bodyStyle: ArchitecturalStyleId = "rotunda_arcade",
  variant: BuildingVariant = 0,
): BuildingPlanSpec {
  const level = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(rawLevel)));
  const spec = ROLE_MASSING[role];
  const t = LEVEL_PROGRESS_CURVE[level - 1]!;
  const stories = resolveRoleStories(role, level);

  // Subtle variant massing diversity (variant 1 slightly taller stepped bay; variant 2 slightly broader loggia block)
  const varHMult = variant === 1 ? 1.03 : variant === 2 ? 0.945 : 1.0;
  const varWMult = variant === 2 ? 1.025 : variant === 1 ? 0.985 : 1.0;

  const targetH = (spec.l1H + (spec.l10H - spec.l1H) * t) * varHMult;
  const baseW = Math.min(5.9, (spec.l1ShaftW + (spec.l10ShaftW - spec.l1ShaftW) * t) * varWMult);
  const compoundW = Math.min(7.9, spec.l1CompoundW + (spec.l10CompoundW - spec.l1CompoundW) * t);
  const compoundD = Math.min(6.5, spec.l1CompoundD + (spec.l10CompoundD - spec.l1CompoundD) * t);

  const podiumFrac =
    spec.tier === "agrarian"
      ? level <= 2 ? 0.26 : 0.20
      : spec.tier === "industrial"
        ? level <= 2 ? 0.25 : 0.17
        : level === 1 ? 0.26 : level <= 3 ? 0.21 : level <= 6 ? 0.15 : 0.125;
  const crownFrac =
    spec.tier === "agrarian"
      ? 0.20
      : spec.tier === "industrial"
        ? 0.165
        : level === 1 ? 0.24 : level <= 3 ? 0.18 : level <= 6 ? 0.145 : 0.13;

  const podiumH = Math.max(0.55, Math.min(2.65, targetH * podiumFrac));
  const crownH = Math.max(0.55, Math.min(2.85, targetH * crownFrac));
  const shaftH = Math.max(0.85, targetH - podiumH - crownH);

  // Distribute shaft height across `stories` floors with style-distinct taper profiles (strong conical Malwiya taper on Samarra!)
  const floorHeights: number[] = [];
  const floorWidths: number[] = [];
  let curW = baseW * (bodyStyle === "samarra_spiral" ? 0.93 : 0.90);
  let sumWeights = 0;
  const weights: number[] = [];
  for (let i = 0; i < stories; i++) {
    const w = i === 0 ? 1.12 : i === stories - 1 ? 1.04 : 1.0;
    weights.push(w);
    sumWeights += w;
  }
  const perFloorTaper =
    bodyStyle === "samarra_spiral"
      ? 0.938 // Bold unmistakable Malwiya conical taper!
      : bodyStyle === "bastion_fort"
        ? 0.974
        : 0.986;
  for (let i = 0; i < stories; i++) {
    floorHeights.push((shaftH * weights[i]!) / sumWeights);
    if (i === 4 && stories >= 5) curW *= bodyStyle === "samarra_spiral" ? 0.90 : 0.88;
    else if (i === 7 && stories >= 8) curW *= bodyStyle === "samarra_spiral" ? 0.90 : 0.88;
    else if (i > 0) curW *= perFloorTaper;
    floorWidths.push(Math.max(bodyStyle === "samarra_spiral" ? 1.75 : 2.15, curW));
  }
  const topW = floorWidths[floorWidths.length - 1] ?? baseW * 0.86;
  return { level, stories, baseW, compoundW, compoundD, podiumH, floorHeights, floorWidths, crownH, topW, tier: spec.tier };
}

// ---------------------------------------------------------------- 4 STYLE PODIUM BUILDERS (Socket: y=0..podiumH -> topW)

function buildStylePodium(
  style: ArchitecturalStyleId,
  b: PBRBuckets,
  pal: StylePalette,
  baseW: number,
  topW: number,
  h: number,
  level: number,
): void {
  const apronH = Math.min(0.28, Math.max(0.18, h * 0.28));
  // Every podium grounds solidly at y = 0 with style-authentic dressed stone foundation apron
  if (style === "rotunda_arcade") {
    drum(b.solid, baseW * 0.51, baseW * 0.53, apronH, 10, pal.stoneDark, 0, 0, 0);
  } else {
    box(b.solid, baseW, apronH, baseW, pal.stoneDark, 0, 0, 0);
  }

  const bodyH = Math.max(0.25, h - apronH);
  const coreY = apronH - 0.045;
  const coreH = Math.max(0.18, bodyH - 0.04);

  switch (style) {
    case "bastion_fort": {
      // Heavy battered sunlit sandstone-and-basalt fortress plinth + protruding square corner watch-turrets + crenellated merlons!
      taperedBox(b.solid, baseW * 0.98, topW * 0.98, coreH, baseW * 0.98, topW * 0.98, pal.stone, 0, coreY, 0);
      const bastW = Math.max(0.46, baseW * 0.165);
      const bastOff = topW * 0.52;
      const bastH = level >= 4 && bodyH >= 0.65
        ? Math.min(bodyH + 0.52, bodyH * 1.28) // Protruding corner watch-turrets rising proudly above podium parapet on L4+!
        : Math.min(bodyH * 0.66, Math.max(0.14, bodyH - 0.36));
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          taperedBox(b.solid, bastW * 1.15, bastW * 0.94, bastH, bastW * 1.15, bastW * 0.94, pal.stoneLight, sx * bastOff, apronH - 0.018, sz * bastOff);
          if (level >= 4 && bastH >= 0.45) {
            // Riveted bronze corner armor collar & miniature terracotta watch-turret cap!
            box(b.metallic, bastW * 1.14, 0.08, bastW * 1.14, pal.metal, sx * bastOff, apronH + bastH * 0.58, sz * bastOff);
            if (bodyH >= 0.65) {
              b.solid.hipRoof(bastW + 0.12, 0.32, bastW + 0.12, 0.08, 0.08, pal.roof, sx * bastOff, apronH - 0.018 + bastH - 0.015, sz * bastOff);
            }
          }
        }
      }
      // Crenellated Babylonian merlon battlements crowning the ±Z podium parapet on L4+!
      if (level >= 4 && bodyH >= 0.58) {
        for (const sz of [-1, 1]) {
          const ry = sz > 0 ? 0 : Math.PI;
          for (const frac of [-0.26, 0, 0.26]) {
            const mx = frac * topW;
            const mz = sz * (topW * 0.50 + 0.12);
            box(b.solid, 0.24, 0.26, 0.14, pal.stoneLight, mx, h - 0.042, mz, ry);
            box(b.metallic, 0.18, 0.05, 0.18, pal.metal, mx, h + 0.20, mz, ry);
          }
        }
      }
      // Recessed arched fortress portal on +Z and -Z (strictly above apronH and below cornice, monotonic depth!)
      const portalH = Math.min(bodyH * 0.66, Math.max(0.20, bodyH - 0.38));
      if (bodyH >= 0.52 && portalH >= 0.24) {
        const wAtPortal = baseW * 0.98 * 0.7 + topW * 0.98 * 0.3;
        for (const sz of [-1, 1]) {
          const ry = sz > 0 ? 0 : Math.PI;
          const pz = sz * (wAtPortal * 0.5 + 0.07);
          const pY = apronH + 0.020;
          box(b.solid, topW * 0.34, portalH, 0.22, pal.stoneLight, 0, pY, pz, ry);
          box(b.solid, topW * 0.20, portalH * 0.78, 0.10, pal.recess, 0, pY + 0.025, pz + sz * 0.085, ry);
          box(b.emissive, topW * 0.14, Math.min(0.22, portalH * 0.26), 0.06, pal.emissive, 0, pY + portalH * 0.48, pz + sz * 0.135, ry);
          if (level >= 3) {
            box(b.metallic, topW * 0.28, 0.065, 0.10, pal.metal, 0, pY + portalH * 0.80, pz + sz * 0.125, ry);
          }
        }
      }
      addMortisedCornice(b, pal, h, topW + 0.10, 0, level >= 4, false);
      break;
    }

    case "rotunda_arcade": {
      // Smooth 10-sided travertine drum encircled by freestanding fluted arcade columns & continuous architrave ring!
      const rCore = topW * 0.46;
      const rCol = topW * 0.53;
      drum(b.solid, rCore, rCore * 1.03, coreH, 10, pal.wall, 0, coreY, 0);
      const hasDado = level >= 3 && bodyH >= 0.56;
      const dadoH = hasDado ? Math.min(0.28, Math.max(0.14, bodyH * 0.24)) : 0;
      if (hasDado) {
        drum(b.glazed, rCore * 1.03 + 0.075, rCore * 1.03 + 0.095, dadoH, 10, pal.glazed, 0, apronH + 0.018, 0);
      }
      // 8 freestanding perimeter arcade columns encircling the rotunda base + continuous bronze-trimmed arcade architrave!
      if (bodyH >= 0.45) {
        const colCount = 8;
        const colR = Math.max(0.08, topW * 0.032);
        const colH = Math.max(0.24, bodyH - 0.34);
        for (let k = 0; k < colCount; k++) {
          const a = (k / colCount) * Math.PI * 2 + Math.PI / 8;
          addColumn(b, pal, Math.sin(a) * rCol, apronH, Math.cos(a) * rCol, colR, colH, a);
        }
        // 4 cardinal glowing arched portico bays (strictly above dado & proud of 10-gon vertex radius!)
        const bayY = apronH + dadoH + 0.095;
        const bayH = Math.min(0.82, h - 0.38 - bayY);
        if (bayH >= 0.24) {
          const bayR = rCore * 1.03 + 0.035;
          for (let side = 0; side < 4; side++) {
            const a = side * Math.PI * 0.5;
            const [wx, wz] = rotXZ(0, bayR, a);
            addWindowBay(b, pal, wx, bayY, wz, a, Math.min(0.56, topW * 0.18), bayH, "emissive", level >= 3);
          }
        }
      }
      addMortisedCornice(b, pal, h, topW + 0.14, 0, level >= 3, true);
      break;
    }

    case "samarra_spiral": {
      // Malwiya-inspired battered SQUARE helical plinth (NO disguising round collar!) + sweeping sandstone-and-copper spiral ramp!
      taperedBox(b.solid, baseW * 0.96, topW * 0.98, coreH, baseW * 0.96, topW * 0.98, pal.wall, 0, coreY, 0);
      if (level >= 4 && bodyH >= 0.56) {
        const bandW = Math.max(baseW * 0.96, topW * 0.98) + 0.10;
        box(b.glazed, bandW, Math.min(0.18, bodyH * 0.22), bandW, pal.glazed, 0, apronH + bodyH * 0.42, 0);
      }
      // Solid grounded spiral entry stair hugging the square plinth perimeter with continuous copper handrail!
      const rampSteps = 6;
      const stepDepth = Math.max(0.48, baseW * 0.14);
      const maxRampTop = Math.max(apronH + 0.08, h - 0.355);
      const railPts: Array<[number, number, number]> = [];
      for (let s = 0; s < rampSteps; s++) {
        const t = (s + 1) / rampSteps;
        const ang = (s / rampSteps) * Math.PI * 0.58 + 0.16;
        const stepTop = apronH + 0.055 + Math.max(0.05, maxRampTop - (apronH + 0.055)) * t;
        const wallR = squareWallRadius(baseW * 0.48, ang, 0);
        const rCenter = wallR + stepDepth * 0.24;
        const sx = Math.sin(ang) * rCenter;
        const sz = Math.cos(ang) * rCenter;
        box(b.solid, 0.52, stepTop, stepDepth, pal.stoneLight, sx, 0.012 + s * 0.004, sz, ang);
        if (level >= 3) {
          const ox = Math.sin(ang) * (rCenter + stepDepth * 0.42);
          const oz = Math.cos(ang) * (rCenter + stepDepth * 0.42);
          drum(b.metallic, 0.032, 0.038, 0.22, 6, pal.metal, ox, stepTop - 0.02, oz);
          railPts.push([ox, stepTop + 0.18, oz]);
        }
      }
      for (let s = 0; s + 1 < railPts.length; s++) {
        const p0 = railPts[s]!;
        const p1 = railPts[s + 1]!;
        addStrut(b.metallic, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], 0.044, pal.metalCopper);
      }
      // Square stepped sandstone cornice (NO disguising round collar!)
      addMortisedCornice(b, pal, h, topW * 0.98 + 0.08, 0, level >= 4, false);
      break;
    }

    case "aqueduct_conservatory": {
      // Multi-bay arched stone aqueduct viaduct base with turquoise canal rim & copper pressure manifold!
      const innerW = topW * 0.78;
      box(b.solid, innerW, coreH, innerW, pal.wallDark, 0, coreY, 0);
      const colSpan = topW * 0.48;
      const pierW = Math.max(0.22, topW * 0.075);
      const hasSpandrel = bodyH >= 0.48;
      const spandrelH = hasSpandrel ? Math.min(0.22, bodyH * 0.24) : 0;
      const spandrelY = h - 0.35 - spandrelH;
      // 4 corner aqueduct piers + mid-flank piers creating rhythmic open viaduct arches
      const pierH = hasSpandrel
        ? Math.max(0.18, spandrelY - apronH + 0.045)
        : Math.max(0.18, bodyH - 0.36);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          box(b.solid, pierW, pierH, pierW, pal.stoneLight, sx * colSpan, apronH - 0.018, sz * colSpan);
        }
      }
      if (topW >= 3.2) {
        for (let side = 0; side < 4; side++) {
          const a = side * Math.PI * 0.5;
          const [px, pz] = rotXZ(0, colSpan, a);
          box(b.solid, pierW * 0.85, pierH, pierW * 0.85, pal.stoneLight, px, apronH - 0.018, pz, a);
        }
      }
      // Elevated aqueduct arch lintel & turquoise water channel glazing (strictly proud of piers!)
      if (hasSpandrel) {
        addBalustrade(b, pal, spandrelY, topW + pierW + 0.14, spandrelH, 0.20, 0, pal.wall);
        // Glowing conservatory ground portal windows inside inner core (clear of spandrel & apron!)
        const pWinY = apronH + 0.09;
        const pWinH = Math.min(0.72, spandrelY - 0.05 - pWinY);
        if (pWinH >= 0.22) {
          addFourSideWindowRow(b, pal, pWinY, innerW, pWinH, 2, 0, "glass", level >= 3);
        }
      }
      // Corner copper water-lift pipes
      if (level >= 3) {
        const pipeH = Math.max(0.20, h - apronH - 0.36);
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            addSteamPipe(b, pal, sx * (colSpan + pierW * 0.58), apronH + 0.015, sz * (colSpan + pierW * 0.58), pipeH, 0.052, 2);
          }
        }
      }
      addMortisedCornice(b, pal, h, topW + 0.14, 0, level >= 2, false);
      break;
    }
  }
}

// ---------------------------------------------------------------- 4 STYLE BODY FLOOR BUILDERS (Socket: y0..y0+h)

function buildStyleFloor(
  style: ArchitecturalStyleId,
  b: PBRBuckets,
  pal: StylePalette,
  y0: number,
  botW: number,
  topW: number,
  h: number,
  floorIdx: number,
  totalStories: number,
  level: number,
  isSetbackFloor: boolean,
): number {
  const midW = (botW + topW) * 0.5;
  const winCount = midW >= 4.0 ? 3 : 2;
  const wallY = y0 + 0.065;
  const wallH = Math.max(0.32, h - 0.155);
  const winH = Math.min(wallH * 0.64, Math.max(0.45, wallH * 0.56));
  const winY = wallY + Math.max(0.08, (wallH - winH) * 0.48);

  switch (style) {
    case "bastion_fort": {
      // Boxy battered fortified keep tier: mortised sill + visibly battered ashlar walls + heavy corner bastions + merlons!
      box(b.solid, botW + 0.08, 0.115, botW + 0.08, pal.stone, 0, y0 - 0.028, 0);
      const wallCol = floorIdx % 2 === 0 ? pal.wall : pal.wallLight;
      taperedBox(b.solid, botW * 1.02, topW * 0.96, wallH, botW * 1.02, topW * 0.96, wallCol, 0, wallY, 0);

      // 4 protruding square fortified corner bastion pilasters running proudly outside corners (strictly clear of sill & cornice!)
      const pilW = Math.max(0.32, midW * 0.12);
      const pilOff = midW * 0.50 - pilW * 0.12;
      const pilH = Math.max(0.18, h - 0.460);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          box(b.solid, pilW, pilH, pilW, pal.stoneLight, sx * pilOff, y0 + 0.112, sz * pilOff);
          if (level >= 4) {
            // Riveted bronze corner strap collar
            box(b.metallic, pilW * 1.18, 0.068, pilW * 1.18, pal.metal, sx * pilOff, y0 + h * 0.50, sz * pilOff);
          }
        }
      }

      // Deep recessed narrow fortified lancet windows
      const frac = Math.max(0, Math.min(1, (winY - wallY) / wallH));
      const wAtWin = botW * 1.02 + (topW * 0.96 - botW * 1.02) * frac;
      const winMode = level >= 5 && floorIdx % 3 === 1 ? "glass" : "emissive";
      addFourSideWindowRow(b, pal, winY, wAtWin + 0.015, winH, winCount, 0, winMode, level >= 3);

      // Vertical riveted copper steam-draft risers off-center along flanks (clear of center window on winCount=2 & 3!)
      if (level >= 5 && floorIdx % 2 === 0) {
        const pipeH = Math.max(0.18, h - 0.465);
        for (const sx of [-1, 1]) {
          addSteamPipe(b, pal, sx * (midW * 0.5 + 0.12), y0 + 0.115, midW * 0.34, pipeH, 0.058, 1);
        }
      }

      // Fortified Babylonian merlon crenelations on L4+ setback & alternating upper floors!
      if ((isSetbackFloor && level >= 4) || (level >= 6 && floorIdx > 0 && floorIdx % 3 === 0)) {
        const merlons = 4;
        for (let side = 0; side < 4; side++) {
          const ry = side * Math.PI * 0.5;
          for (let k = 0; k < merlons; k++) {
            const lx = ((k / (merlons - 1)) - 0.5) * (botW * 0.70);
            const lz = botW * 0.50 + 0.12;
            const [mx, mz] = rotXZ(lx, lz, ry);
            box(b.solid, 0.24, 0.25, 0.14, pal.stoneLight, mx, y0 + 0.060, mz, ry);
            box(b.metallic, 0.18, 0.055, 0.18, pal.metal, mx, y0 + 0.290, mz, ry);
          }
        }
      }

      addMortisedCornice(b, pal, y0 + h, topW + 0.08, 0, level >= 4 && floorIdx % 2 === 1, false);
      return 0;
    }

    case "rotunda_arcade": {
      // Smooth 10-sided travertine drum + hammered brass pressure band + circular brass oculus windows + curved apse bays!
      const rBot = botW * 0.51;
      const rTop = topW * 0.51;
      const rMid = (rBot + rTop) * 0.5;
      drum(b.solid, rBot + 0.06, rBot + 0.06, 0.115, 10, pal.stone, 0, y0 - 0.028, 0);
      const wallCol = floorIdx % 2 === 0 ? pal.wall : pal.wallLight;
      drum(b.solid, rTop, rBot, wallH, 10, wallCol, 0, wallY, 0);

      // Hammered brass pressure collar band (strict >= +0.08 radial clearance!)
      if (level >= 3) {
        const bandR = Math.max(rBot * 1.055, rBot + 0.085);
        drum(b.metallic, bandR, bandR, 0.075, 10, pal.metal, 0, y0 + 0.105, 0);
      }

      // Setback terrace cobalt-lapis balustrade ring (strictly proud of pressure band!)
      if (isSetbackFloor && level >= 5) {
        drum(b.glazed, rBot + 0.22, rBot + 0.22, 0.14, 10, pal.glazed, 0, y0 + 0.095, 0);
      }

      // Alternating arched colonnade galleries & circular brass oculus window drums!
      const apothemSafe = Math.max(rBot, rTop) * Math.cos(Math.PI / 10) + 0.015;
      const useOculi = floorIdx % 2 === 1 || level <= 2;
      if (useOculi) {
        const ocR = Math.min(0.24, winH * 0.32, apothemSafe * 0.24);
        const ocCount = 5; // Every other facet of the 10-sided drum -> bold rhythmic silhouette!
        for (let k = 0; k < ocCount; k++) {
          const a = (k / ocCount) * Math.PI * 2 + Math.PI / 10;
          addOculusWindow(b, pal, Math.sin(a) * apothemSafe, y0 + h * 0.50, Math.cos(a) * apothemSafe, a, ocR);
        }
      } else {
        // 4 cardinal glazed arched bay projections strictly proud of 10-gon vertex radius & clear of collars/cornice!
        const rotWinY = Math.max(winY, y0 + 0.30);
        const rotWinH = Math.min(winH, y0 + h - 0.37 - rotWinY);
        if (rotWinH >= 0.24) {
          const bayR = Math.max(rBot, rTop) + 0.032;
          for (let side = 0; side < 4; side++) {
            const a = side * Math.PI * 0.5;
            const [wx, wz] = rotXZ(0, bayR, a);
            const mode = level >= 5 && floorIdx % 3 === 2 ? "glass" : "emissive";
            addWindowBay(b, pal, wx, rotWinY, wz, a, Math.min(0.62, midW * 0.22), rotWinH, mode, level >= 3);
          }
        }
      }

      // Slender vertical brass-capped drum pilasters at non-window angles (never intersecting oculi or cardinal bays!)
      if (level >= 4) {
        const pilH = Math.max(0.16, h - 0.60);
        const pilR = Math.max(rBot, rTop) + 0.05;
        if (useOculi) {
          for (let k = 0; k < 5; k++) {
            const a = (k / 5) * Math.PI * 2 + (3 * Math.PI) / 10;
            box(b.solid, 0.16, pilH, 0.16, pal.stoneLight, Math.sin(a) * pilR, y0 + 0.255, Math.cos(a) * pilR, a);
          }
        } else {
          for (let k = 0; k < 4; k++) {
            const a = (k + 0.5) * Math.PI * 0.5;
            box(b.solid, 0.16, pilH, 0.16, pal.stoneLight, Math.sin(a) * pilR, y0 + 0.255, Math.cos(a) * pilR, a);
          }
        }
      }

      addMortisedCornice(b, pal, y0 + h, topW + 0.06, 0, level >= 4 && floorIdx % 2 === 0, true);
      return 0;
    }

    case "samarra_spiral": {
      // Unmistakable Malwiya helical tower: DRAMATIC +18 deg/floor square twist + twisted square ledges (ZERO disguising round collars!) + bold sweeping exterior ramp!
      const twistStepRad = (18 * Math.PI) / 180;
      const yaw = (floorIdx + 1) * twistStepRad;
      // Twisted square mortised transition ledge (shows dramatic helical star-steps from wide aerial zoom!)
      box(b.solid, botW * 0.98, 0.105, botW * 0.98, pal.stone, 0, y0 - 0.020, 0, yaw);
      const wallCol = floorIdx % 2 === 0 ? pal.wall : pal.wallLight;
      taperedBox(b.solid, botW * 0.94, topW * 0.90, wallH, botW * 0.94, topW * 0.90, wallCol, 0, wallY, 0, yaw);

      // Recessed golden lancet windows rotated with the floor's 18° twist!
      const frac = Math.max(0, Math.min(1, (winY - wallY) / wallH));
      const wAtWin = botW * 0.94 + (topW * 0.90 - botW * 0.94) * frac;
      addFourSideWindowRow(b, pal, winY, wAtWin + 0.015, winH, Math.max(2, winCount - 1), yaw, "emissive", level >= 3);

      // Bold SWEEPING EXTERIOR MALWIYA SPIRAL RAMP (physically anchored into the twisted wall + copper handrail!)
      const rampBaseAng = floorIdx * (Math.PI * 0.5) + 0.21;
      const wedges = h < 1.25 ? 3 : 5;
      const wedgeH = Math.min(0.20, Math.max(0.13, h * 0.16));
      const minWy = y0 + 0.135; // Strictly above base collar top y0 + 0.085 & wallY y0 + 0.065!
      const maxWy = Math.max(minWy + 0.04, y0 + h - 0.365 - wedgeH);
      const halfShaftW = (botW * 0.94 + topW * 0.90) * 0.25;
      const stepRadial = Math.max(0.58, midW * 0.155);
      const stepTang = Math.max(0.48, (midW * 0.96) / wedges);
      const hoodH = Math.max(0.07, winH * 0.14);
      const avoidPlanes = [
        y0 - 0.020,
        y0 + 0.065,
        y0 + 0.085,
        winY - 0.055,
        winY - 0.005,
        winY + 0.015,
        winY + 0.016,
        winY + 0.030,
        winY + 0.045,
        winY + winH * 0.46,
        winY + winH * 0.46 + Math.max(0.036, winH * 0.055),
        winY + 0.045 + winH * 0.73,
        winY + 0.030 + winH * 0.77,
        winY + winH * 0.80,
        winY + 0.016 + winH * 0.80,
        winY - 0.005 + winH * 0.84,
        winY + winH * 0.80 + hoodH,
        y0 + h - 0.315,
        y0 + h - 0.225,
        y0 + h - 0.210,
      ];
      const stepPlanes = (y: number): readonly number[] => [y, y + wedgeH];
      const hasPlaneConflict = (candY: number): boolean => {
        for (const cy of stepPlanes(candY)) {
          for (const pY of avoidPlanes) {
            if (Math.abs(cy - pY) < 0.014) return true;
          }
        }
        return false;
      };
      const usedPlanes: number[] = [];
      const railPts: Array<[number, number, number]> = [];
      for (let w = 0; w < wedges; w++) {
        const f = wedges > 1 ? w / (wedges - 1) : 0;
        const a = rampBaseAng + (w / wedges) * (Math.PI * 0.5);
        let wy = minWy + f * (maxWy - minWy);
        for (let step = 0; step <= 45; step++) {
          let found = false;
          for (const dir of step === 0 ? [0] : [1, -1]) {
            const cand = wy + dir * step * 0.010;
            if (cand < y0 + 0.120 || cand + wedgeH > y0 + h - 0.335) continue;
            const cPlanes = stepPlanes(cand);
            const dupStep = usedPlanes.some((up) => cPlanes.some((cp) => Math.abs(up - cp) < 0.014));
            if (!dupStep && !hasPlaneConflict(cand)) {
              wy = cand;
              found = true;
              break;
            }
          }
          if (found) break;
        }
        usedPlanes.push(...stepPlanes(wy));
        const wallR = squareWallRadius(halfShaftW, a, yaw);
        const rCenter = wallR + stepRadial * 0.24;
        const rx = Math.sin(a) * rCenter;
        const rz = Math.cos(a) * rCenter;
        box(b.solid, stepTang, wedgeH, stepRadial, pal.stoneLight, rx, wy, rz, a);
        const rOuter = rCenter + stepRadial * 0.42;
        const bx = Math.sin(a) * rOuter;
        const bz = Math.cos(a) * rOuter;
        drum(b.metallic, 0.032, 0.038, 0.18, 6, pal.metal, bx, wy + wedgeH - 0.02, bz);
        railPts.push([bx, wy + wedgeH + 0.145, bz]);
      }
      // Continuous gleaming copper spiral handrail uniting every ramp flight!
      for (let w = 0; w + 1 < railPts.length; w++) {
        const p0 = railPts[w]!;
        const p1 = railPts[w + 1]!;
        addStrut(b.metallic, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], 0.052, pal.metalCopper);
      }

      // Helical coiled copper steam-pipe rib hugging the opposite wall perimeter tightly (L4+)!
      if (level >= 4) {
        const pipeA0 = rampBaseAng + Math.PI;
        const pipeAMid = pipeA0 + 0.56;
        const pipeA1 = pipeA0 + 1.12;
        const r0 = squareWallRadius(halfShaftW, pipeA0, yaw) + 0.12;
        const rM = squareWallRadius(halfShaftW, pipeAMid, yaw) + 0.12;
        const r1 = squareWallRadius(halfShaftW, pipeA1, yaw) + 0.12;
        const yBotP = y0 + 0.13;
        const yMidP = y0 + h * 0.48;
        const yTopP = y0 + h - 0.36;
        addStrut(b.metallic, Math.sin(pipeA0) * r0, yBotP, Math.cos(pipeA0) * r0, Math.sin(pipeAMid) * rM, yMidP, Math.cos(pipeAMid) * rM, 0.075, pal.metalCopper);
        addStrut(b.metallic, Math.sin(pipeAMid) * rM, yMidP, Math.cos(pipeAMid) * rM, Math.sin(pipeA1) * r1, yTopP, Math.cos(pipeA1) * r1, 0.075, pal.metalCopper);
      }

      // TWISTED SQUARE royal-cobalt glazed band + stepped sandstone cornice (NO disguising round collar!)
      addMortisedCornice(b, pal, y0 + h, topW * 0.90 + 0.08, yaw, level >= 3, false);
      return yaw;
    }

    case "aqueduct_conservatory": {
      // Cantilevered hanging garden terraces alternating with tall arched verdigris-iron & bright conservatory glass bays!
      box(b.solid, botW + 0.10, 0.115, botW + 0.10, pal.stone, 0, y0 - 0.028, 0);
      const isGardenTier = isSetbackFloor || (level >= 4 && floorIdx % 2 === 1);

      if (isGardenTier) {
        // Hanging botanical terrace: recessed warm chamber + projecting stone planter trough + sculpted cypresses!
        const coreW = topW * 0.80;
        const troughW = botW + 0.38;
        box(b.solid, troughW, 0.24, troughW, pal.stoneLight, 0, y0 + 0.045, 0);
        box(b.solid, troughW - 0.22, 0.09, troughW - 0.22, pal.foliageDark, 0, y0 + 0.260, 0);
        box(b.solid, coreW, Math.max(0.22, h - 0.240), coreW, pal.wall, 0, wallY + 0.045, 0);
        const gWinY = Math.max(winY, y0 + 0.43);
        const gWinH = Math.min(winH, y0 + h - 0.37 - gWinY);
        if (gWinH >= 0.24) {
          addFourSideWindowRow(b, pal, gWinY, coreW + 0.015, gWinH, 2, 0, "glass", true);
        }

        // 4 corner Mediterranean cypresses & lush overflowing botanical clusters on the planter rim
        const rim = troughW * 0.43;
        const treeScale = Math.min(0.76, Math.max(0.45, h * 0.32));
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            addCypress(b, pal, sx * rim, y0 + 0.335, sz * rim, treeScale);
          }
        }
        // CONNECTING ARCHITECTURE: Cantilevered arched sandstone-and-verdigris hanging-garden skywalk stubs along ±Z!
        const hasSkywalkStub = level >= 4 && (floorIdx === 1 || isSetbackFloor) && troughW <= 6.2;
        if (hasSkywalkStub) {
          const stubLen = Math.min(1.02, Math.max(0.52, (7.7 - troughW) * 0.42));
          const stubW = Math.min(1.28, troughW * 0.34);
          for (const sz of [-1, 1]) {
            const zInner = troughW * 0.5 - 0.12;
            const zMid = sz * (zInner + stubLen * 0.5);
            const zTip = sz * (zInner + stubLen - 0.08);
            // Cantilevered sandstone viaduct deck strictly between trough bottom (y0+0.045) & top (y0+0.285)!
            box(b.solid, stubW, 0.16, stubLen, pal.stoneLight, 0, y0 + 0.085, zMid);
            // Twin arched diagonal sandstone corbel viaduct brackets underneath
            for (const bx of [-stubW * 0.38, stubW * 0.38]) {
              addStrut(b.solid, bx, y0 - 0.38, sz * (coreW * 0.48), bx, y0 + 0.10, zTip, 0.11, pal.stone);
              // Warm aged-verdigris bronze balustrade handrail & glowing lantern post on tip
              box(b.metallic, 0.065, 0.24, stubLen - 0.10, pal.metal, bx, y0 + 0.225, zMid);
              addOcta(b.emissive, 0.075, pal.emissive, bx, y0 + 0.52, zTip);
            }
          }
        } else if (level >= 5) {
          // Aged-verdigris water spout & cascading drain on ±Z
          for (const sz of [-1, 1]) {
            const spZ = troughW * 0.5 + 0.08;
            box(b.metallic, 0.15, 0.10, 0.22, pal.metalCopper, 0, y0 + 0.135, sz * spZ);
            box(b.glass, 0.12, 0.28, 0.05, pal.water, 0, y0 - 0.12, sz * (spZ + 0.165));
          }
        }
      } else {
        // Arched verdigris-iron & luminous conservatory glass chamber framed by pale aqueduct stone piers!
        const glassW = midW * 0.90;
        const coreY = wallY + 0.045;
        const coreH = Math.max(0.20, h - 0.270);
        box(b.solid, midW * 0.74, coreH, midW * 0.74, pal.wall, 0, coreY, 0);
        if (level >= 3) {
          const glassY = wallY + 0.075;
          const glassH = Math.max(0.18, h - 0.390);
          box(b.glass, glassW, glassH, glassW, pal.glass, 0, glassY, 0);
          box(b.emissive, midW * 0.79, Math.max(0.12, h - 0.480), midW * 0.79, pal.emissive, 0, wallY + 0.120, 0);
        } else {
          addFourSideWindowRow(b, pal, winY, midW * 0.74 + 0.015, winH, 2, 0, "emissive", true);
        }
        // 4 stone corner piers + verdigris bronze vertical conservatory ribs proudly outside glass!
        const pierOff = midW * 0.46;
        const pierH = Math.max(0.18, h - 0.460);
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            box(b.solid, 0.24, pierH, 0.24, pal.stoneLight, sx * pierOff, y0 + 0.112, sz * pierOff);
          }
        }
        const ribH = Math.max(0.16, h - 0.500);
        for (let side = 0; side < 4; side++) {
          const ry = side * Math.PI * 0.5;
          for (const off of [-0.20, 0, 0.20]) {
            const [mx, mz] = rotXZ(off * midW, glassW * 0.5 + 0.055, ry);
            box(b.metallic, 0.065, ribH, 0.065, pal.metal, mx, y0 + 0.135, mz, ry);
          }
        }
      }

      // Twin gleaming copper Archimedean water-lift pipes running vertically off-center along ±X flanks (L4+)
      if (level >= 4 && floorIdx < totalStories) {
        const pipeOff = Math.max(botW, topW) * 0.5 + 0.13;
        const pipeZ = midW * 0.34;
        const pipeH = Math.max(0.18, h - 0.460);
        for (const sx of [-1, 1]) {
          addSteamPipe(b, pal, sx * pipeOff, y0 + 0.115, pipeZ, pipeH, 0.058, 2);
          if (level >= 6 && floorIdx % 3 === 0) {
            // Spherical bronze water-pressure expansion vessel
            addOcta(b.metallic, 0.14, pal.metalCopper, sx * (pipeOff + 0.04), y0 + h * 0.52, pipeZ, 1.0, 1.15, 1.0);
          }
        }
      }

      addMortisedCornice(b, pal, y0 + h, topW + 0.10, 0, level >= 3 && floorIdx % 2 === 0, false);
      return 0;
    }
  }
}

// ---------------------------------------------------------------- 4 STYLE CROWN BUILDERS (Socket: y0..y0+h)

function buildStyleCrown(
  style: ArchitecturalStyleId,
  b: PBRBuckets,
  pal: StylePalette,
  y0: number,
  w: number,
  h: number,
  level: number,
  yaw = 0,
): void {
  // Universal mortised crown parapet collar snapping cleanly onto ANY lower floor! (Round ONLY on rotunda_arcade!)
  if (style === "rotunda_arcade") {
    drum(b.solid, w * 0.53, w * 0.54, 0.14, 10, pal.stoneLight, 0, y0 - 0.020, 0, yaw);
  } else if (style === "samarra_spiral") {
    box(b.solid, w * 0.94, 0.14, w * 0.94, pal.stoneLight, 0, y0 - 0.020, 0, yaw);
  } else {
    box(b.solid, w + 0.10, 0.14, w + 0.10, pal.stoneLight, 0, y0 - 0.020, 0, yaw);
  }

  const baseY = y0 + 0.095;
  const remH = Math.max(0.42, h - 0.095);

  switch (style) {
    case "bastion_fort": {
      // Fortified crenelated parapet + 4 corner watch-block turrets + armored clockwork drum with brass gear-dials!
      addBalustrade(b, pal, baseY, w + 0.04, Math.min(0.28, remH * 0.24), 0.14, yaw, pal.stone);
      const tW = Math.max(0.26, w * 0.20);
      const tH = Math.min(remH * 0.58, 1.45);
      const tOff = w * 0.45;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const [tx, tz] = rotXZ(sx * tOff, sz * tOff, yaw);
          box(b.solid, tW, tH + 0.025, tW, pal.stoneLight, tx, baseY - 0.010, tz, yaw);
          b.solid.hipRoof(tW + 0.14, Math.min(0.36, remH * 0.22), tW + 0.14, 0.08, 0.08, pal.roof, tx, baseY + tH, tz, yaw);
        }
      }
      // Central armored clockwork lantern tower + brass gear-dial bezels on all 4 flanks!
      const coreW = w * 0.56;
      const coreH = remH * 0.62;
      box(b.solid, coreW, coreH + 0.025, coreW, pal.stone, 0, baseY - 0.010, 0, yaw);
      // Glowing amber clerestory slit band (proud +0.05 outside coreW!)
      box(b.emissive, coreW * 0.72, coreH * 0.28, coreW + 0.09, pal.emissive, 0, baseY + coreH * 0.58, 0, yaw);
      box(b.emissive, coreW + 0.09, coreH * 0.22, coreW * 0.72, pal.emissive, 0, baseY + coreH * 0.61, 0, yaw);
      if (level >= 4) {
        const dialR = Math.min(0.24, coreW * 0.26, coreH * 0.28);
        for (let side = 0; side < 4; side++) {
          const a = yaw + side * Math.PI * 0.5;
          const [dx, dz] = rotXZ(0, coreW * 0.5 + 0.075, a);
          addTorus(b.metallic, dialR, 0.036, pal.metal, dx, baseY + coreH * 0.34, dz, 0, a, 0, 10);
        }
      }
      // Stepped armored roof cap & bronze spire finial reaching y0 + h
      const capY = baseY + coreH - 0.015;
      const capH = Math.max(0.20, y0 + h - capY);
      b.solid.hipRoof(coreW + 0.26, capH * 0.56, coreW + 0.26, coreW * 0.24, coreW * 0.24, pal.roof, 0, capY, 0, yaw);
      b.metallic.cone(Math.max(0.08, coreW * 0.14), capH * 0.48, 4, pal.metal, 0, capY + capH * 0.52, 0, yaw + Math.PI * 0.25);
      break;
    }

    case "rotunda_arcade": {
      // Windowed circular tholobate drum + glossy ribbed cobalt-lapis dome + brass meridian ribs + gilded lantern orb!
      const r = w * 0.44;
      const drumH = remH * 0.34;
      const domeH = remH * 0.46;
      const finialH = Math.max(0.18, remH - drumH - domeH);

      drum(b.solid, r * 0.96, r * 1.02, drumH, 10, pal.wall, 0, baseY, 0, yaw);
      // Emissive lantern band strictly proud by >= +0.065 radially!
      const emR = Math.max(r * 1.06, r * 1.02 + 0.06);
      drum(b.emissive, emR, emR, drumH * 0.44, 10, pal.emissive, 0, baseY + drumH * 0.28, 0, yaw);
      drum(b.metallic, emR + 0.06, emR + 0.02, 0.10, 10, pal.metal, 0, baseY + drumH - 0.08, 0, yaw);

      // Glossy cobalt-lapis dome + 4 arched hammered-brass meridian ribs
      const domeY = baseY + drumH;
      b.glazed.dome(r * 0.98, 10, pal.glazed, 0, domeY, 0, domeH / Math.max(0.18, r * 0.98));
      for (let k = 0; k < 4; k++) {
        const a = yaw + (k / 4) * Math.PI;
        const ribR = r * 1.03;
        const g = new THREE.TorusGeometry(ribR, Math.max(0.04, r * 0.048), 5, 12, Math.PI);
        b.metallic.addGeometry(g, pal.metal, { x: 0, y: domeY, z: 0, ry: a, sy: domeH / Math.max(0.18, ribR) });
        g.dispose();
      }

      // Gilded bronze lantern finial reaching exact y0 + h
      const tipY = domeY + domeH - 0.04;
      drum(b.metallic, 0.09, 0.16, finialH * 0.44, 8, pal.metal, 0, tipY, 0);
      b.metallic.cone(0.08, finialH * 0.58, 6, pal.metal, 0, tipY + finialH * 0.42, 0);
      addOcta(b.emissive, Math.min(0.14, finialH * 0.24), pal.emissive, 0, y0 + h - Math.min(0.14, finialH * 0.24), 0, 0.9, 1.3, 0.9);
      break;
    }

    case "samarra_spiral": {
      // Rapidly tapering twisted Malwiya helical sanctuary + vertical-axis brass steam/wind turbine crown!
      const stepCount = 3;
      const stepH = (remH * 0.56) / stepCount;
      let curW = w * 0.82;
      let curY = baseY;
      let curYaw = yaw;
      for (let s = 0; s < stepCount; s++) {
        curYaw += 0.34;
        box(b.solid, curW, stepH * 0.72, curW, s % 2 === 0 ? pal.wallLight : pal.stoneLight, 0, curY, 0, curYaw);
        box(b.glazed, curW * 0.92, stepH * 0.42, curW * 0.92, pal.glazed, 0, curY + stepH * 0.64, 0, curYaw + 0.16);
        curY += stepH;
        curW *= 0.74;
      }
      // Glowing golden lantern core surrounded by 4 angled copper vertical-axis turbine blades!
      const turbH = Math.max(0.28, remH * 0.28);
      const turbR = Math.max(0.28, curW * 0.58);
      drum(b.emissive, turbR * 0.52, turbR * 0.56, turbH * 0.76, 8, pal.emissive, 0, curY + 0.02, 0);
      addTorus(b.metallic, turbR, 0.042, pal.metal, 0, curY + 0.08, 0, Math.PI * 0.5, 0, 0, 12);
      addTorus(b.metallic, turbR, 0.042, pal.metal, 0, curY + turbH - 0.04, 0, Math.PI * 0.5, 0, 0, 12);
      for (let k = 0; k < 4; k++) {
        const a = curYaw + (k / 4) * Math.PI * 2;
        box(b.metallic, 0.06, turbH * 0.88, 0.20, pal.metalCopper, Math.sin(a) * turbR, curY + 0.05, Math.cos(a) * turbR, a + 0.48);
      }
      const spireY = curY + turbH;
      const spireH = Math.max(0.18, y0 + h - spireY);
      b.metallic.cone(Math.max(0.07, turbR * 0.34), spireH, 6, pal.metal, 0, spireY, 0, curYaw);
      break;
    }

    case "aqueduct_conservatory": {
      // Vaulted verdigris-iron & sunlit glass conservatory skylight pavilion + 4 rooftop cypress planters + copper condenser spire!
      box(b.solid, w * 0.96, 0.14, w * 0.96, pal.stone, 0, baseY + 0.015, 0, yaw);
      const planterOff = w * 0.39;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const [px, pz] = rotXZ(sx * planterOff, sz * planterOff, yaw);
          box(b.solid, 0.34, 0.18, 0.34, pal.stoneLight, px, baseY + 0.14, pz, yaw);
          addCypress(b, pal, px, baseY + 0.28, pz, Math.min(0.68, remH * 0.32));
        }
      }
      // Central vaulted glass botanical conservatory pavilion mortised cleanly into deck (zero DoubleSide grazing!)
      const pavW = w * 0.62;
      const pavH = remH * 0.44;
      const pavY = baseY + 0.125;
      box(b.glass, pavW, pavH + 0.04, pavW, pal.glass, 0, pavY, 0, yaw);
      box(b.emissive, pavW * 0.72, Math.max(0.12, pavH * 0.66), pavW * 0.72, pal.emissive, 0, baseY + 0.185, 0, yaw);
      // 4 verdigris corner conservatory ribs proudly outside glass
      const ribOff = pavW * 0.50 + 0.04;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const [rx, rz] = rotXZ(sx * ribOff, sz * ribOff, yaw);
          box(b.metallic, 0.075, pavH + 0.06, 0.075, pal.metal, rx, pavY + 0.005, rz, yaw);
        }
      }
      // Vaulted verdigris-framed skylight dome & copper steam-condenser finial reaching y0 + h
      const domeY = pavY + pavH + 0.012;
      const domeR = pavW * 0.48;
      const domeH = Math.max(0.24, remH * 0.28);
      b.glass.dome(domeR, 8, pal.glass, 0, domeY, 0, domeH / Math.max(0.16, domeR));
      for (let k = 0; k < 2; k++) {
        const a = yaw + k * Math.PI * 0.5;
        const g = new THREE.TorusGeometry(domeR * 1.06, 0.04, 5, 10, Math.PI);
        b.metallic.addGeometry(g, pal.metal, { x: 0, y: domeY, z: 0, ry: a, sy: domeH / Math.max(0.16, domeR * 1.06) });
        g.dispose();
      }
      const spireY = domeY + domeH - 0.03;
      const spireH = Math.max(0.16, y0 + h - spireY);
      b.metallic.cone(0.08, spireH, 6, pal.metalCopper, 0, spireY, 0);
      break;
    }
  }
}

// ---------------------------------------------------------------- Role-Stratified Compound Plinth, Wings & Industrial Machinery (ALL 12 Roles, <= 8.35u!)

/** Helper: build a style-harmonized vaulted/hipped architectural side wing anchored solidly onto the compound terrace. */
function addCompoundWing(
  b: PBRBuckets,
  pal: StylePalette,
  style: ArchitecturalStyleId,
  cx: number,
  y0: number,
  cz: number,
  w: number,
  h: number,
  d: number,
  roofType: "hip" | "gable" | "barrel_glass" | "terrace" | "dome",
  withWindows: boolean,
): void {
  if (w < 0.45 || h < 0.35 || d < 0.45) return;
  // Grounded stone base course + plastered ashlar wall body
  const baseH = Math.min(0.24, h * 0.18);
  box(b.solid, w + 0.06, baseH, d + 0.06, pal.stone, cx, y0, cz);
  box(b.solid, w, h, d, pal.wall, cx, y0 + 0.015, cz);
  // Glazed frieze & bronze cornice collar just under wing roofline
  if (h >= 1.15) {
    box(b.glazed, w + 0.08, 0.12, d + 0.08, pal.glazed, cx, y0 + h - 0.26, cz);
    box(b.metallic, w + 0.14, 0.06, d + 0.14, pal.metal, cx, y0 + h - 0.11, cz);
  }
  // Outward-facing recessed architectural windows on +X/-X and ±Z flanks
  if (withWindows && h >= 0.95) {
    const outSign = cx >= 0 ? 1 : -1;
    const outRy = outSign > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
    const winH = Math.min(0.86, h * 0.44);
    const winW = Math.min(0.54, d * 0.26);
    const winY = y0 + baseH + Math.max(0.14, (h - baseH - 0.30 - winH) * 0.46);
    const mode = style === "aqueduct_conservatory" ? "glass" : "emissive";
    if (d >= 2.0) {
      for (const zOff of [-d * 0.24, d * 0.24]) {
        addWindowBay(b, pal, cx + outSign * (w * 0.5 + 0.012), winY, cz + zOff, outRy, winW, winH, mode, true);
      }
    } else {
      addWindowBay(b, pal, cx + outSign * (w * 0.5 + 0.012), winY, cz, outRy, winW, winH, mode, true);
    }
    // Front & rear ±Z facade windows
    for (const sz of [-1, 1]) {
      const zRy = sz > 0 ? 0 : Math.PI;
      addWindowBay(b, pal, cx, winY, cz + sz * (d * 0.5 + 0.012), zRy, Math.min(0.48, w * 0.36), winH, mode, true);
    }
  }

  const roofY = y0 + h - 0.015;
  if (roofType === "hip") {
    const rH = Math.min(1.15, Math.max(0.38, Math.min(w, d) * 0.44));
    b.solid.hipRoof(w + 0.18, rH, d + 0.18, w * 0.24, d * 0.24, pal.roof, cx, roofY, cz, 0);
  } else if (roofType === "gable") {
    const rH = Math.min(1.05, Math.max(0.36, w * 0.42));
    b.metallic.gableRoof(w + 0.14, rH, d + 0.12, pal.metal, cx, roofY, cz, 0);
  } else if (roofType === "barrel_glass") {
    // Vaulted verdigris-and-glass botanical conservatory skylight running along Z!
    const rH = Math.min(0.95, Math.max(0.42, w * 0.48));
    box(b.glass, w * 0.86, rH * 0.72, d * 0.88, pal.glass, cx, roofY - 0.015, cz);
    box(b.emissive, w * 0.62, rH * 0.42, d * 0.68, pal.emissive, cx, roofY + 0.08, cz);
    b.metallic.gableRoof(w * 0.94, rH * 0.50, d * 0.92, pal.metal, cx, roofY + rH * 0.58, cz, 0);
  } else if (roofType === "dome") {
    const rD = Math.min(w, d) * 0.42;
    b.glazed.dome(rD, 8, pal.glazed, cx, roofY, cz, 0.92);
    b.metallic.cone(0.08, 0.45, 6, pal.metal, cx, roofY + rD * 0.88, cz);
  } else {
    // Rooftop cypress garden terrace with stone parapet & twin cypress trees!
    box(b.solid, w - 0.12, 0.12, d - 0.12, pal.foliageDark, cx, roofY + 0.015, cz);
    addCypress(b, pal, cx, roofY + 0.11, cz - d * 0.26, 0.72);
    addCypress(b, pal, cx, roofY + 0.11, cz + d * 0.26, 0.66);
  }
}

/** Pick a safe wing height cleanly separated from central podium/floor horizontal planes (ZERO Z-fighting!). */
function resolveSafeWingHeight(desiredTopY: number, floorYMarks: readonly number[], minY: number): number {
  let y = Math.max(minY, desiredTopY);
  const bad = (cand: number): boolean => {
    const probes = [cand, cand - 0.015, cand - 0.05, cand - 0.11, cand - 0.14, cand - 0.26];
    for (const fy of floorYMarks) {
      for (const py of probes) {
        if (Math.abs(py - fy) < 0.032) return true;
      }
    }
    return false;
  };
  for (let step = 0; step <= 26; step++) {
    for (const dir of step === 0 ? [0] : [1, -1]) {
      const cand = y + dir * step * 0.025;
      if (cand >= minY && !bad(cand)) return cand;
    }
  }
  return y;
}

function addRoleSignatureProps(
  role: BuildingRole,
  style: ArchitecturalStyleId,
  b: PBRBuckets,
  pal: StylePalette,
  plan: BuildingPlanSpec,
  floorYMarks: readonly number[],
  totalH: number,
  variant: BuildingVariant = 0,
): void {
  const { level, baseW, compoundW, compoundD, podiumH, topW } = plan;
  const apronH = Math.min(0.28, Math.max(0.18, podiumH * 0.28));
  // Unified dressed stone compound plinth strictly 0.072u below central podium apronH -> ZERO coplanar seam with apron or coreY!
  const terraceH = Math.max(0.095, apronH - 0.072);
  box(b.solid, compoundW, terraceH, compoundD, pal.stone, 0, 0, 0);

  const groundY = terraceH - 0.015;
  const halfS = baseW * 0.5;
  const halfCW = compoundW * 0.5;
  const halfCD = compoundD * 0.5;
  // Seat flanking architectural wings strictly clear of central podium cornices, windows & spiral ramps in XZ,
  // linked seamlessly to the central building by a solid ground-floor covered stone arcade passage!
  const wingInnerX = Math.max(halfS + 0.24, baseW * 0.45 + 0.44);
  const wingW = Math.max(0.68, halfCW - wingInnerX - 0.06);
  const wingX = wingInnerX + wingW * 0.5;
  const wingD = Math.min(compoundD - 1.05, Math.max(1.45, baseW * 0.52));
  const safeTop = (targetTop: number) => resolveSafeWingHeight(targetTop, floorYMarks, groundY + 0.55);

  // Variant multipliers for genuine 3-way urban silhouette variety:
  // variant 0 = balanced courtyard U-block; variant 1 = taller asymmetric twin-bay; variant 2 = broad corner-turret/loggia!
  const wingHBoost = variant === 1 ? 1.22 : variant === 2 ? 0.90 : 1.0;

  // Helper: emit wing + grounded stone arcade passage linking wing seamlessly into central podium (ZERO overlap with upper floors!)
  const addLinkedWing = (
    sx: 1 | -1,
    cz: number,
    h: number,
    d: number,
    roofType: "hip" | "gable" | "barrel_glass" | "terrace" | "dome",
    withWindows: boolean,
  ): void => {
    addCompoundWing(b, pal, style, sx * wingX, groundY, cz, wingW, h, d, roofType, withWindows);
    // Low stone arcade connector gallery seated cleanly ABOVE apronH & coreY, and strictly below podium cornice!
    const connBottom = apronH + 0.018;
    const wingBaseTop = groundY + Math.min(0.24, h * 0.18);
    let connTop = Math.max(connBottom + 0.24, Math.min(podiumH - 0.36, groundY + h * 0.55));
    if (Math.abs(connTop - wingBaseTop) < 0.025) connTop += 0.045;
    if (podiumH - 0.34 < connBottom + 0.14) {
      // On very short L1 podiums, ground a low stone threshold walkway strictly between apronH (0.18) and wingBaseTop (0.258)
      const connSpan = wingInnerX - (halfS - 0.16) + 0.16;
      const connCx = sx * (halfS - 0.16 + connSpan * 0.5);
      box(b.solid, connSpan, 0.105, Math.max(0.56, d * 0.46), pal.stoneLight, connCx, groundY + 0.024, cz);
      return;
    }
    const connSpan = wingInnerX - (halfS - 0.16) + 0.16;
    const connCx = sx * (halfS - 0.16 + connSpan * 0.5);
    box(b.solid, connSpan, connTop - connBottom, Math.max(0.56, d * 0.46), pal.stoneLight, connCx, connBottom, cz);
  };

  // Variant 2 corner lookout turret / covered courtyard pergola accent seated cleanly on -X/+Z compound corner!
  const addVariant2CornerTurret = (maxH: number): void => {
    if (variant !== 2 || level < 3) return;
    const tx = -Math.min(halfCW - 0.52, wingX);
    const tz = Math.min(halfCD - 0.52, wingD * 0.5 + 0.48);
    const tH = Math.min(maxH, podiumH + 1.15 + level * 0.18);
    if (style === "rotunda_arcade") {
      drum(b.solid, 0.40, 0.46, tH, 8, pal.wallLight, tx, groundY, tz);
      b.glazed.dome(0.42, 8, pal.glazed, tx, groundY + tH - 0.02, tz, 1.0);
      b.metallic.cone(0.08, 0.42, 6, pal.metal, tx, groundY + tH + 0.38, tz);
    } else if (style === "samarra_spiral") {
      box(b.solid, 0.78, tH * 0.55, 0.78, pal.wall, tx, groundY, tz, 0.22);
      box(b.solid, 0.62, tH * 0.48, 0.62, pal.wallLight, tx, groundY + tH * 0.52, tz, 0.52);
      b.metallic.cone(0.38, 0.54, 6, pal.metalCopper, tx, groundY + tH - 0.02, tz, 0.52);
    } else {
      box(b.solid, 0.80, tH, 0.80, pal.stoneLight, tx, groundY, tz);
      box(b.metallic, 0.88, 0.08, 0.88, pal.metal, tx, groundY + tH - 0.14, tz);
      b.solid.hipRoof(0.96, 0.48, 0.96, 0.16, 0.16, pal.roof, tx, groundY + tH - 0.015, tz);
    }
  };

  const styleWingRoof: "hip" | "gable" | "barrel_glass" | "terrace" | "dome" =
    style === "rotunda_arcade"
      ? "dome"
      : style === "aqueduct_conservatory"
        ? "terrace"
        : style === "samarra_spiral"
          ? "terrace"
          : "hip";

  switch (role) {
    case "guild hall": {
      // Grand stepped twin civic portico wings on ±X + variant asymmetry + front ceremonial braziers + rooftop gilded ring!
      if (level >= 2) {
        const wTopPos = safeTop(Math.min(totalH * 0.42, (podiumH + 1.15 + level * 0.36) * wingHBoost));
        const wTopNeg = variant === 1 ? safeTop(Math.min(totalH * 0.32, podiumH + 0.95 + level * 0.24)) : wTopPos;
        addLinkedWing(1, 0, wTopPos - groundY, wingD, styleWingRoof, level >= 3);
        addLinkedWing(-1, 0, wTopNeg - groundY, wingD, variant === 2 ? "terrace" : styleWingRoof, level >= 3);
      }
      addVariant2CornerTurret(totalH * 0.36);
      // Twin ceremonial bronze braziers flanking front entrance strictly inside compound depth
      const brZ = Math.min(halfCD - 0.28, halfS + 0.44);
      for (const sx of [-1, 1]) {
        addBrazier(b, pal, sx * Math.min(halfCW - 0.36, halfS * 0.62), terraceH, brZ, 0.78);
      }
      if (topW >= 1.9) {
        addTorus(b.metallic, Math.min(0.68, topW * 0.28), 0.04, pal.metal, 0, totalH - 0.32, 0, Math.PI * 0.5, 0, 0, 12);
      }
      break;
    }

    case "great house": {
      // Broad aristocrat courtyard manor with cantilevered garden terrace wings on ±X + turquoise reflecting pool!
      if (level >= 2) {
        const wTopPos = safeTop(Math.min(totalH * 0.38, (podiumH + 0.88 + level * 0.28) * wingHBoost));
        const wTopNeg = variant === 1 ? safeTop(Math.min(totalH * 0.28, podiumH + 0.65 + level * 0.18)) : wTopPos;
        addLinkedWing(1, 0, wTopPos - groundY, wingD, variant === 1 ? styleWingRoof : "terrace", level >= 3);
        addLinkedWing(-1, 0, wTopNeg - groundY, wingD, "terrace", level >= 3);
      }
      addVariant2CornerTurret(totalH * 0.38);
      // Front recessed framed reflecting basin (`0.14u` water clearance above floor, strictly clear of central apronH & steps!)
      const poolZ = Math.min(halfCD - 0.34, halfS + 0.38);
      const poolW = Math.min(1.75, baseW * 0.40);
      const poolInW = Math.max(0.32, poolW - 0.24);
      box(b.solid, poolW, 0.25, 0.11, pal.stoneLight, 0, groundY, poolZ - 0.255);
      box(b.solid, poolW, 0.25, 0.11, pal.stoneLight, 0, groundY, poolZ + 0.255);
      box(b.solid, 0.11, 0.25, 0.40, pal.stoneLight, -(poolW * 0.5 - 0.055), groundY, poolZ);
      box(b.solid, 0.11, 0.25, 0.40, pal.stoneLight, poolW * 0.5 - 0.055, groundY, poolZ);
      box(b.glass, poolInW, 0.06, 0.38, pal.water, 0, groundY + 0.155, poolZ);
      for (const sx of [-1, 1]) {
        const cx = sx * Math.min(halfCW - 0.36, halfS * 0.58);
        box(b.solid, 0.40, 0.22, 0.40, pal.stoneLight, cx, groundY, poolZ);
        addCypress(b, pal, cx, groundY + 0.20, poolZ, 0.74);
      }
      break;
    }

    case "house": {
      // Broad urban residential courtyard apartment block (H/W ~ 1.65:1!) with 3 distinct wing/loggia variants!
      if (level >= 2) {
        const wTopPos = safeTop(Math.min(totalH * 0.42, (podiumH + 0.85 + level * 0.26) * wingHBoost));
        addLinkedWing(1, 0, wTopPos - groundY, wingD, variant === 1 ? styleWingRoof : "terrace", level >= 3);
        if (variant === 0 || variant === 2) {
          const wTopNeg = safeTop(Math.min(totalH * 0.32, podiumH + 0.62 + level * 0.18));
          addLinkedWing(-1, 0, wTopNeg - groundY, wingD * 0.88, variant === 2 ? styleWingRoof : "terrace", level >= 4);
        }
      }
      addVariant2CornerTurret(totalH * 0.40);
      // Warm residential brass streetlamps & cypress planters on compound terrace corners
      const lx = -Math.min(halfCW - 0.34, halfS * 0.64);
      const lz = Math.min(halfCD - 0.34, halfS + 0.38);
      box(b.solid, 0.42, 0.22, 0.48, pal.stoneLight, -lx, groundY, lz);
      addCypress(b, pal, -lx, groundY + 0.20, lz, 0.68);
      if (level >= 2) {
        drum(b.metallic, 0.04, 0.052, 1.18, 6, pal.metal, lx, groundY, lz);
        addOcta(b.emissive, 0.12, pal.emissive, lx, groundY + 1.28, lz);
      }
      break;
    }

    case "kiln": {
      // Broad Industrial Steam Foundry: wide twin-bay/sawtooth furnace wing (+X), HUGE riveted copper boiler & twin tall wide-zoom-legible chimneys (-X)!
      const hallTop = safeTop(Math.min(totalH * 0.54, (podiumH + 0.88 + level * 0.30) * wingHBoost));
      addLinkedWing(1, -0.18, hallTop - groundY, wingD * 0.86, variant === 1 ? "gable" : "hip", true);
      // Massive riveted horizontal copper pressure boiler & glowing ember firebox right on +X front apron
      const boilerX = Math.min(halfCW - 0.48, wingX);
      const boilerZ = wingD * 0.43 + 0.56;
      box(b.solid, 0.84, 0.38, 1.06, pal.stoneDark, boilerX, groundY, boilerZ);
      const cylG = new THREE.CylinderGeometry(0.38, 0.38, 0.96, 10);
      cylG.rotateX(Math.PI * 0.5);
      b.metallic.addGeometry(cylG, pal.metalCopper, { x: boilerX, y: groundY + 0.72, z: boilerZ });
      cylG.dispose();
      box(b.emissive, 0.14, 0.26, 0.54, pal.ember, boilerX + 0.40, groundY + 0.09, boilerZ);
      // Twin bold tapered brick-and-brass foundry chimneys (1.25x wider for wide-zoom aerial legibility!)
      const chX = -Math.min(halfCW - 0.52, wingX);
      const chH = Math.min(totalH * 0.92, podiumH + 3.0 + level * 0.64);
      for (const [cz, mult, rBot] of [
        [-0.72, 1.0, 0.42],
        [0.72, 0.86, 0.35],
      ] as const) {
        const thisH = chH * mult;
        box(b.solid, rBot * 2.4, 0.52, rBot * 2.4, pal.stoneDark, chX, groundY, cz);
        drum(b.solid, rBot * 0.64, rBot, thisH - 0.38, 8, pal.roof, chX, groundY + 0.48, cz);
        drum(b.metallic, rBot * 0.90, rBot * 0.90, 0.15, 8, pal.metal, chX, groundY + thisH * 0.52, cz);
        drum(b.metallic, rBot * 0.88, rBot * 0.70, 0.26, 8, pal.metalCopper, chX, groundY + thisH - 0.08, cz);
      }
      addVariant2CornerTurret(totalH * 0.46);
      break;
    }

    case "bakery": {
      // Broad Steam Mill & Bakehouse: vaulted stone bread-oven hall (+X) + tall bold riveted brass grain silo (-X)!
      const hallTop = safeTop(Math.min(totalH * 0.50, (podiumH + 0.80 + level * 0.28) * wingHBoost));
      addLinkedWing(1, 0, hallTop - groundY, wingD, variant === 1 ? "gable" : "hip", true);
      // Glowing arched stone bread oven dome on +X front yard
      const ovX = Math.min(halfCW - 0.48, wingX);
      const ovZ = wingD * 0.5 + 0.52;
      drum(b.solid, 0.46, 0.52, 0.62, 8, pal.stone, ovX, groundY, ovZ);
      b.solid.dome(0.50, 8, pal.roof, ovX, groundY + 0.60, ovZ, 0.94);
      box(b.emissive, 0.16, 0.28, 0.30, pal.ember, ovX + 0.48, groundY + 0.14, ovZ);
      // Bold tall riveted brass grain silo tower & copper flour pipe on -X terrace!
      const siloX = -Math.min(halfCW - 0.58, wingX);
      const siloH = Math.min(totalH * 0.72, 1.8 + level * 0.50);
      box(b.solid, 1.18, 0.32, 1.18, pal.stoneDark, siloX, groundY, -0.24);
      drum(b.metallic, 0.54, 0.58, siloH, 10, pal.metal, siloX, groundY + 0.28, -0.24);
      drum(b.metallic, 0.64, 0.64, 0.11, 10, pal.metalCopper, siloX, groundY + 0.28 + siloH * 0.46, -0.24);
      b.metallic.cone(0.64, 0.62, 10, pal.metalCopper, siloX, groundY + 0.26 + siloH, -0.24);
      addSteamPipe(b, pal, siloX, groundY, 0.78, Math.min(totalH * 0.80, siloH + 1.35), 0.10, 2);
      addVariant2CornerTurret(totalH * 0.45);
      break;
    }

    case "weavery": {
      // Broad Jacquard Textile Manufactory: wide glowing clerestory loom gallery hall (+X) + tall draped cobalt & crimson textile racks (-X)!
      const hallTop = safeTop(Math.min(totalH * 0.52, (podiumH + 0.84 + level * 0.28) * wingHBoost));
      addLinkedWing(1, 0, hallTop - groundY, wingD, "barrel_glass", true);
      if (variant === 1 && level >= 4) {
        // Asymmetric second stepped sawtooth dye-shed on -X rear
        const subTop = safeTop(Math.min(totalH * 0.36, podiumH + 0.55 + level * 0.18));
        addLinkedWing(-1, -0.52, subTop - groundY, wingD * 0.62, "gable", false);
      }
      // Covered copper-framed textile drying yard on -X terrace with bold glazed cloth banners & dye vat!
      const rackX = -Math.min(halfCW - 0.50, wingX);
      const rackZs = variant === 1 ? [0.88] : [-0.88, 0.88];
      for (const rz of rackZs) {
        const col = rz < 0 ? pal.glazed : pal.roof;
        box(b.metallic, 0.09, 1.56, 0.09, pal.metal, rackX - 0.38, groundY, rz);
        box(b.metallic, 0.09, 1.56, 0.09, pal.metal, rackX + 0.38, groundY, rz);
        box(b.metallic, 0.94, 0.11, 0.12, pal.metalCopper, rackX, groundY + 1.48, rz);
        box(b.glazed, 0.68, 1.08, 0.08, col, rackX, groundY + 0.34, rz);
      }
      const vatZ = variant === 1 ? 0.42 : 0.22;
      drum(b.solid, 0.40, 0.42, 0.36, 8, pal.stone, rackX, groundY + 0.022, vatZ);
      drum(b.glazed, 0.32, 0.32, 0.10, 8, pal.glazedLight, rackX, groundY + 0.33, vatZ);
      addVariant2CornerTurret(totalH * 0.44);
      break;
    }

    case "joinery": {
      // Broad Master Carpentry & Timber Works: open pitched-roof sawhouse hall (+X) + tall wide-zoom-legible brass jib lumber crane (-X)!
      const hallTop = safeTop(Math.min(totalH * 0.50, (podiumH + 0.80 + level * 0.28) * wingHBoost));
      addLinkedWing(1, 0, hallTop - groundY, wingD, "gable", true);
      // Tall stone-pedestal brass-geared jib lumber crane on -X compound terrace!
      const cx = -Math.min(halfCW - 0.54, wingX);
      const mastH = Math.min(totalH * 0.78, 2.4 + level * 0.44);
      box(b.solid, 0.96, 0.54, 0.96, pal.stoneDark, cx, groundY, 0);
      box(b.solid, 0.26, mastH, 0.26, pal.timber, cx, groundY + 0.50, 0);
      addTorus(b.metallic, 0.34, 0.065, pal.metal, cx, groundY + mastH * 0.56, 0, Math.PI * 0.5, 0, 0, 10);
      const tipX = Math.max(-halfCW + 0.18, cx - 0.66);
      const tipZ = Math.min(halfCD - 0.42, 1.08);
      addStrut(b.metallic, cx, groundY + mastH * 0.72, 0, tipX, groundY + mastH + 0.85, tipZ, 0.13, pal.metal);
      addStrut(b.metallic, cx, groundY + mastH + 0.42, 0, tipX, groundY + mastH + 0.80, tipZ, 0.055, pal.metalCopper);
      box(b.solid, 0.24, 0.20, 1.02, pal.timberLight, tipX, groundY + mastH - 0.18, tipZ);
      for (let k = 0; k < 3; k++) {
        box(b.solid, 0.22, 0.18, 1.06, k % 2 === 0 ? pal.timber : pal.timberLight, cx - 0.24 + k * 0.24, groundY, -1.12);
      }
      addVariant2CornerTurret(totalH * 0.44);
      break;
    }

    case "winery": {
      // Broad Steam Distillery & Press-House: vaulted cellar hall (+X) + HUGE gleaming bulbous copper alembic dome still (-X) + oak casks!
      const hallTop = safeTop(Math.min(totalH * 0.48, (podiumH + 0.76 + level * 0.26) * wingHBoost));
      addLinkedWing(1, 0, hallTop - groundY, wingD, variant === 1 ? "dome" : "hip", true);
      // Bold gleaming bulbous copper alembic distillation still & overhead swan-neck condenser on -X terrace!
      const ax = -Math.min(halfCW - 0.56, wingX);
      box(b.solid, 1.08, 0.38, 1.08, pal.stone, ax, groundY, -0.36);
      drum(b.metallic, 0.42, 0.52, 0.94, 10, pal.metalCopper, ax, groundY + 0.34, -0.36);
      b.metallic.dome(0.48, 10, pal.metal, ax, groundY + 1.24, -0.36, 1.18);
      addStrut(b.metallic, ax, groundY + 1.76, -0.36, ax, groundY + 2.04, 0.52, 0.08, pal.metalCopper);
      drum(b.metallic, 0.32, 0.34, 1.16, 8, pal.metal, ax, groundY + 0.34, 0.52);
      // Banded oak wine casks on front/rear -X apron
      for (const bz of [1.26, -1.26]) {
        drum(b.solid, 0.25, 0.25, 0.60, 8, pal.timberLight, ax, groundY, bz);
        drum(b.metallic, 0.27, 0.27, 0.06, 8, pal.metalDark, ax, groundY + 0.16, bz);
        drum(b.metallic, 0.27, 0.27, 0.06, 8, pal.metalDark, ax, groundY + 0.40, bz);
      }
      addVariant2CornerTurret(totalH * 0.42);
      break;
    }

    case "farm": {
      // Broad Stepped Botanical Conservatory: curved verdigris-glass greenhouse wing (+X) + bold elevated copper cistern water tower (-X)!
      const ghTop = safeTop(Math.min(totalH * 0.56, (podiumH + 0.72 + level * 0.20) * wingHBoost));
      addLinkedWing(1, 0, ghTop - groundY, wingD, "barrel_glass", true);
      const wtX = -Math.min(halfCW - 0.58, wingX);
      const legH = Math.min(totalH * 0.46, 1.10 + level * 0.26);
      box(b.solid, 1.10, 0.28, 1.10, pal.stoneDark, wtX, groundY, 0);
      for (const sx of [-0.36, 0.36]) {
        for (const sz of [-0.36, 0.36]) {
          box(b.metallic, 0.10, legH, 0.10, pal.metalDark, wtX + sx, groundY + 0.24, sz);
        }
      }
      drum(b.metallic, 0.54, 0.56, 1.12, 10, pal.metalCopper, wtX, groundY + 0.22 + legH, 0);
      b.metallic.cone(0.60, 0.48, 10, pal.metal, wtX, groundY + 1.30 + legH, 0);
      for (const sz of [-1, 1]) {
        const pz = sz * (halfCD - 0.36);
        box(b.solid, 1.75, 0.22, 0.54, pal.stoneLight, 0, groundY, pz);
        for (const ox of [-0.52, 0, 0.52]) {
          addOrganicLobe(b.solid, 0.30, 0.24, 0.22, ox === 0 ? pal.foliageLight : pal.foliage, ox, groundY + 0.20, pz, ox * 2.1 + sz, 0.65);
        }
      }
      addVariant2CornerTurret(totalH * 0.50);
      break;
    }

    case "flax field": {
      // Broad Botanical Flax Conservatory: arched glass cold-frame wing (+X) + framed retting basin & draped flax drying terrace (-X)!
      const ghTop = safeTop(Math.min(totalH * 0.54, (podiumH + 0.68 + level * 0.19) * wingHBoost));
      addLinkedWing(1, 0, ghTop - groundY, wingD, "barrel_glass", true);
      const fx = -Math.min(halfCW - 0.52, wingX);
      // Recessed stone retting basin (`0.15u` water clearance above terrace floor, strictly clear of central apronH!)
      box(b.solid, 1.04, 0.27, 0.12, pal.stoneLight, fx, groundY, -0.60);
      box(b.solid, 1.04, 0.27, 0.12, pal.stoneLight, fx, groundY, 0.60);
      box(b.solid, 0.12, 0.27, 1.08, pal.stoneLight, fx - 0.46, groundY, 0);
      box(b.solid, 0.12, 0.27, 1.08, pal.stoneLight, fx + 0.46, groundY, 0);
      box(b.glass, 0.78, 0.06, 1.06, pal.water, fx, groundY + 0.16, 0);
      for (const rz of [-1.08, 1.08]) {
        box(b.solid, 0.09, 1.28, 0.09, pal.timber, fx - 0.34, groundY, rz);
        box(b.solid, 0.09, 1.28, 0.09, pal.timber, fx + 0.34, groundY, rz);
        box(b.solid, 0.84, 0.09, 0.10, pal.timberLight, fx, groundY + 1.20, rz);
        box(b.glazed, 0.62, 0.82, 0.07, pal.glazedLight, fx, groundY + 0.30, rz);
      }
      addVariant2CornerTurret(totalH * 0.48);
      break;
    }

    case "clay pit": {
      // Broad Stepped Quarry Works & Clay Mill: stepped retaining masonry terrace + ochre clay bins (+X) + bold brass-geared dredge gantry (-X)!
      const qTop = safeTop(Math.min(totalH * 0.50, (podiumH + 0.64 + level * 0.18) * wingHBoost));
      addLinkedWing(1, 0, qTop - groundY, wingD, variant === 1 ? "gable" : "terrace", true);
      const bx = Math.min(halfCW - 0.50, wingX);
      const bz = wingD * 0.5 + 0.48;
      box(b.solid, 0.96, 0.34, 0.74, pal.stoneDark, bx, groundY, bz);
      box(b.solid, 0.78, 0.26, 0.56, pal.roof, bx, groundY + 0.32, bz);
      const gx = -Math.min(halfCW - 0.54, wingX);
      const gH = Math.min(totalH * 0.60, 1.85 + level * 0.26);
      box(b.metallic, 0.13, gH, 0.13, pal.metal, gx, groundY, -0.56);
      box(b.metallic, 0.13, gH, 0.13, pal.metal, gx, groundY, 0.56);
      box(b.metallic, 0.18, 0.18, 1.32, pal.metalCopper, gx, groundY + gH - 0.12, 0);
      addTorus(b.metallic, 0.34, 0.056, pal.metal, gx, groundY + gH * 0.64, 0, 0, Math.PI * 0.5, 0, 10);
      box(b.solid, 0.92, 0.28, 0.92, pal.stoneDark, gx, groundY, 0);
      addVariant2CornerTurret(totalH * 0.48);
      break;
    }

    case "woodlot": {
      // Broad Steam Sawmill & Forester's Complex: pitched copper-roofed sawmill hall (+X) + sculpted cypress grove terrace (-X)!
      const millTop = safeTop(Math.min(totalH * 0.52, (podiumH + 0.68 + level * 0.18) * wingHBoost));
      addLinkedWing(1, 0, millTop - groundY, wingD, "gable", true);
      addSteamPipe(b, pal, Math.min(halfCW - 0.36, wingX), groundY, wingD * 0.5 + 0.38, millTop - groundY + 1.25, 0.09, 2);
      const tx = -Math.min(halfCW - 0.54, wingX);
      box(b.solid, 1.00, 0.26, 2.26, pal.stoneLight, tx, groundY, 0);
      box(b.solid, 0.80, 0.10, 2.02, pal.foliageDark, tx, groundY + 0.23, 0);
      addCypress(b, pal, tx, groundY + 0.30, -0.74, 1.12);
      addCypress(b, pal, tx + 0.06, groundY + 0.30, 0.04, 0.98);
      addCypress(b, pal, tx - 0.04, groundY + 0.30, 0.78, 1.06);
      addVariant2CornerTurret(totalH * 0.48);
      break;
    }
  }
}

// ---------------------------------------------------------------- Finalizer (5-Channel PBR + Box-Projected UVs)

function finalizeSteampunkMesh(
  buckets: PBRBuckets,
  style: ArchitecturalStyleId,
  level: number,
  stories: number,
  role: BuildingRole | "castle" | "bridge" | "infill" | "harbor",
): CompiledSteampunkMesh {
  const solid = buckets.solid.build();
  const emissive = buckets.emissive.build();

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

  applySkyscraperUVs(
    {
      solidGeometry: solid,
      metallicGeometry: metallic.geo,
      glazedGeometry: glazed.geo,
      glassGeometry: glass.geo,
    },
    3.2,
  );

  const combinedBox = new THREE.Box3();
  for (const g of [solid, metallic.geo, glazed.geo, emissive, glass.geo]) {
    if (g?.boundingBox && !g.boundingBox.isEmpty()) combinedBox.union(g.boundingBox);
  }
  const size = new THREE.Vector3();
  if (!combinedBox.isEmpty()) combinedBox.getSize(size);

  const solidTris = Math.round(solid.getAttribute("position").count / 3);
  const emissiveTris = Math.round(emissive.getAttribute("position").count / 3);
  const totalTris = solidTris + metallic.tris + glazed.tris + emissiveTris + glass.tris;

  return {
    solid,
    ...(metallic.geo ? { metallic: metallic.geo } : {}),
    ...(glazed.geo ? { glazed: glazed.geo } : {}),
    emissive,
    ...(glass.geo ? { glass: glass.geo } : {}),
    bounds: {
      width: Math.max(0.5, size.x),
      height: Math.max(0.5, size.y),
      depth: Math.max(0.5, size.z),
    },
    style,
    level,
    stories,
    role,
    stats: {
      solidTris,
      metallicTris: metallic.tris,
      glazedTris: glazed.tris,
      emissiveTris,
      glassTris: glass.tris,
      totalTris,
    },
    dispose: () => {
      solid.dispose();
      metallic.geo?.dispose();
      glazed.geo?.dispose();
      emissive.dispose();
      glass.geo?.dispose();
    },
  };
}

// ---------------------------------------------------------------- Public Builders: Buildings & Cross-Style Composition

/**
 * Compose a truly socket-snapped modular Sumer-Steampunk building mixing ANY `baseStyle`,
 * `bodyStyle`, and `crownStyle` at any level `1..10` and any of the 12 `BuildingRole`s!
 */
export function composeCrossStyleStack(
  baseStyle: ArchitecturalStyleId,
  bodyStyle: ArchitecturalStyleId,
  crownStyle: ArchitecturalStyleId,
  rawLevel: number,
  role: BuildingRole,
  variant: BuildingVariant = 0,
): CompiledSteampunkMesh {
  const plan = computeBuildingPlan(role, rawLevel, bodyStyle, variant);
  const buckets = makeBuckets();

  const basePal = STYLE_PALETTES[baseStyle];
  const bodyPal = STYLE_PALETTES[bodyStyle];
  const crownPal = STYLE_PALETTES[crownStyle];

  // 1. Podium grounded at y = 0
  const firstFloorW = plan.floorWidths[0] ?? plan.baseW * 0.90;
  buildStylePodium(baseStyle, buckets, basePal, plan.baseW, firstFloorW, plan.podiumH, plan.level);

  // 2. Socket-snapped body stack (role-stratified readable stories!)
  let curY = plan.podiumH;
  let lastYaw = 0;
  const floorYMarks: number[] = [
    plan.podiumH - 0.315,
    plan.podiumH - 0.225,
    plan.podiumH - 0.210,
    plan.podiumH - 0.125,
    plan.podiumH - 0.110,
    plan.podiumH - 0.056,
    plan.podiumH - 0.030,
    plan.podiumH - 0.008,
    plan.podiumH,
  ];
  for (let i = 0; i < plan.stories; i++) {
    const fH = plan.floorHeights[i]!;
    const botW = plan.floorWidths[i]!;
    const topW = i + 1 < plan.stories ? plan.floorWidths[i + 1]! : botW * 0.96;
    const isSetback = (i === 4 && plan.stories >= 5) || (i === 7 && plan.stories >= 8);
    lastYaw = buildStyleFloor(bodyStyle, buckets, bodyPal, curY, botW, topW, fH, i, plan.stories, plan.level, isSetback);
    curY += fH;
    floorYMarks.push(curY - 0.315, curY - 0.225, curY - 0.210, curY - 0.125, curY - 0.110, curY - 0.056, curY - 0.030, curY - 0.008, curY, curY + 0.087);
  }

  // 3. Crown snapped cleanly onto top socket
  const crownYaw = bodyStyle === "samarra_spiral" ? lastYaw : 0;
  buildStyleCrown(crownStyle, buckets, crownPal, curY, plan.topW, plan.crownH, plan.level, crownYaw);

  const totalH = curY + plan.crownH;

  // 4. Unified role compound plinth, 3-variant architectural wings & industrial machinery (strictly <= 8.45u!)
  addRoleSignatureProps(role, bodyStyle, buckets, bodyPal, plan, floorYMarks, totalH, variant);

  return finalizeSteampunkMesh(buckets, bodyStyle, plan.level, plan.stories, role);
}

/** Build a single-style Sumer-Steampunk building for any of the 12 `BuildingRole`s at level `1..10` with 3 architectural variants. */
export function buildStyledBuilding(
  role: BuildingRole,
  level: number,
  style: ArchitecturalStyleId,
  variant: BuildingVariant = 0,
): CompiledSteampunkMesh {
  return composeCrossStyleStack(style, style, style, level, role, variant);
}

// ---------------------------------------------------------------- Public Builder: 4 Monumental Styled Castles (L1..L10)

/**
 * Build a commanding Sumer-Steampunk Centerpiece Castle (`L1..L10`) in any of the 4 styles!
 * Grand `~16u–19.6u` terrace footprint rising monotonically from `~12.2u` (L1) to `~32.8u` (L10),
 * always unmistakably commanding the surrounding mid-rise skyline.
 */
export function buildStyledCastle(rawLevel: number, style: ArchitecturalStyleId): CompiledSteampunkMesh {
  const level = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(rawLevel)));
  const pal = STYLE_PALETTES[style];
  const buckets = makeBuckets();

  // Grand terrace (~16.0u -> ~19.6u) and strictly monotonic height (~12.4u at L1 -> ~32.8u at L10)
  const terraceW = 16.0 + (level - 1) * 0.40;
  const targetH = 12.4 + (level - 1) * 2.26; // L1=12.4, L5=21.44, L10=32.74 (inside [26, 36]!)
  const stories = Math.min(10, Math.max(3, Math.round(2.4 + Math.min(10, level) * 0.76)));

  const terraceH = 1.35 + (level - 1) * 0.07;
  const plinthH = 0.36;

  // 1. Monumental Grand Citadel Terrace grounded cleanly at y = 0
  if (style === "rotunda_arcade" || style === "samarra_spiral") {
    drum(buckets.solid, terraceW * 0.52, terraceW * 0.54, plinthH, 10, pal.stoneDark, 0, 0, 0);
    drum(buckets.solid, terraceW * 0.47, terraceW * 0.50, terraceH - plinthH - 0.04, 10, pal.stone, 0, plinthH - 0.04, 0);
    addMortisedCornice(buckets, pal, terraceH, terraceW * 0.94, 0, true, true);
  } else {
    box(buckets.solid, terraceW, plinthH, terraceW, pal.stoneDark, 0, 0, 0);
    taperedBox(buckets.solid, terraceW * 0.94, terraceW * 0.88, terraceH - plinthH - 0.04, terraceW * 0.94, terraceW * 0.88, pal.stone, 0, plinthH - 0.04, 0);
    addMortisedCornice(buckets, pal, terraceH, terraceW * 0.88, 0, true, false);
  }

  // Grand ceremonial entry stair on +Z leading from city plaza up onto the terrace
  const stairW = 3.2;
  for (let st = 0; st < 4; st++) {
    const sy = plinthH + (terraceH - plinthH - 0.12) * ((st + 1) / 4);
    const sz = terraceW * 0.54 + 0.12 - st * 0.34;
    box(buckets.solid, stairW - st * 0.10, sy, 0.36, pal.stoneLight, 0, 0, sz);
  }

  // 2. Style-Distinct Flanking Citadel Complex (4 corner keeps / rotundas / spiral bastions / viaduct pavilions!)
  const flankOff = terraceW * 0.34;
  const flankH = 4.2 + level * 0.96;

  if (style === "bastion_fort") {
    // Ur-Kish Star Bastion: 4 heavy chamfered corner fortress keeps + connecting crenelated curtain walls + flank boilers!
    const keepW = 3.1 + level * 0.08;
    const curtainH = Math.min(flankH * 0.58, 5.2);
    // Connecting curtain walls strictly between the 4 keeps (zero overlap!)
    const wallSpan = Math.max(1.2, flankOff * 2 - keepW - 0.16);
    for (const sz of [-1, 1]) {
      box(buckets.solid, wallSpan, curtainH, 1.05, pal.wallDark, 0, terraceH - 0.025, sz * flankOff);
      box(buckets.metallic, wallSpan * 0.94, 0.12, 1.18, pal.metal, 0, terraceH + curtainH - 0.18, sz * flankOff);
    }
    for (const sx of [-1, 1]) {
      box(buckets.solid, 1.05, curtainH, wallSpan, pal.wallDark, sx * flankOff, terraceH - 0.025, 0);
      box(buckets.metallic, 1.18, 0.12, wallSpan * 0.94, pal.metal, sx * flankOff, terraceH + curtainH - 0.18, 0);
    }
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const kx = sx * flankOff;
        const kz = sz * flankOff;
        taperedBox(buckets.solid, keepW, keepW * 0.86, flankH, keepW, keepW * 0.86, pal.stone, kx, terraceH - 0.028, kz);
        // 4 riveted vertical corner pilasters + mid-height bronze armor straps
        const pilOff = keepW * 0.43;
        const pilH = Math.max(0.8, flankH - 0.56);
        for (const px of [-1, 1]) {
          for (const pz of [-1, 1]) {
            box(buckets.solid, 0.28, pilH, 0.28, pal.stoneLight, kx + px * pilOff, terraceH + 0.08, kz + pz * pilOff);
            box(buckets.metallic, 0.34, 0.10, 0.34, pal.metal, kx + px * pilOff, terraceH + flankH * 0.50, kz + pz * pilOff);
          }
        }
        // Sculpted recessed arched embrasure window bays (NO flat bars! Outward flanks below curtainH, all 4 flanks above!)
        const tiers: Array<{ frac: number; allFour: boolean }> =
          flankH >= 6.8
            ? [
                { frac: 0.26, allFour: false },
                { frac: 0.60, allFour: true },
              ]
            : [{ frac: 0.44, allFour: false }];
        const winH = Math.min(1.48, Math.max(0.72, flankH * 0.18));
        const winW = Math.min(0.76, keepW * 0.24);
        const outSides = [sx > 0 ? 1 : 3, sz > 0 ? 0 : 2];
        for (const tier of tiers) {
          const wy = terraceH + flankH * tier.frac;
          const wAtY = keepW * (1 - 0.14 * tier.frac);
          const sides = tier.allFour && wy > terraceH + curtainH + 0.35 ? [0, 1, 2, 3] : outSides;
          for (const side of sides) {
            const ry = side * Math.PI * 0.5;
            const [ox, oz] = rotXZ(0, wAtY * 0.5 + 0.02, ry);
            addWindowBay(buckets, pal, kx + ox, wy, kz + oz, ry, winW, winH, "emissive", true);
          }
        }
        // Machicolation corbel frieze + bronze cornice collar cleanly supporting the hip roof
        box(buckets.solid, keepW * 0.96, 0.20, keepW * 0.96, pal.stoneLight, kx, terraceH + flankH - 0.40, kz);
        box(buckets.metallic, keepW * 1.04, 0.11, keepW * 1.04, pal.metal, kx, terraceH + flankH - 0.17, kz);
        buckets.solid.hipRoof(keepW + 0.32, 1.48, keepW + 0.32, 0.55, 0.55, pal.roof, kx, terraceH + flankH - 0.04, kz);
        addBrazier(buckets, pal, kx, terraceH + flankH + 1.44, kz, 0.92);
      }
    }
  } else if (style === "rotunda_arcade") {
    // Eridu Grand Rotunda: 4 domed satellite rotundas with dual oculus galleries & ribbed domes + peristyle colonnade ring!
    const satR = 1.45 + level * 0.04;
    const rotH = flankH * 0.78;
    const satApothem = satR * 1.04 * Math.cos(Math.PI / 10) + 0.02;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const rx = sx * flankOff;
        const rz = sz * flankOff;
        drum(buckets.solid, satR * 0.92, satR * 1.04, rotH, 10, pal.wall, rx, terraceH - 0.028, rz);
        // Hammered brass mid-drum pressure band & top cornice collar
        drum(buckets.metallic, satR * 1.08, satR * 1.06, 0.13, 10, pal.metal, rx, terraceH + rotH * 0.46, rz);
        drum(buckets.solid, satR * 1.04, satR * 0.98, 0.18, 10, pal.stoneLight, rx, terraceH + rotH - 0.28, rz);
        drum(buckets.metallic, satR * 1.08, satR * 1.06, 0.09, 10, pal.metal, rx, terraceH + rotH - 0.10, rz);
        // 5 slender vertical travertine-and-bronze pilasters framing the drum
        const pilH = Math.max(0.6, rotH - 0.46);
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * Math.PI * 2 + (3 * Math.PI) / 10;
          box(buckets.solid, 0.18, pilH, 0.18, pal.stoneLight, rx + Math.sin(a) * (satR * 1.02), terraceH + 0.12, rz + Math.cos(a) * (satR * 1.02), a);
        }
        // Dual rhythmic rings of sculpted recessed brass oculus portholes on the 5 alternate facets (NO flat band!)
        const oculusRings: Array<[number, number]> =
          rotH >= 4.2
            ? [
                [0.28, 0.25],
                [0.68, 0.23],
              ]
            : [[0.52, 0.24]];
        for (const [frac, ocR] of oculusRings) {
          for (let k = 0; k < 5; k++) {
            const a = (k / 5) * Math.PI * 2 + Math.PI / 10;
            addOculusWindow(buckets, pal, rx + Math.sin(a) * satApothem, terraceH + rotH * frac, rz + Math.cos(a) * satApothem, a, ocR);
          }
        }
        // Glossy ribbed cobalt-lapis dome with crossed brass meridian arches & gilded spire
        const domeY = terraceH + rotH - 0.02;
        buckets.glazed.dome(satR * 0.96, 10, pal.glazed, rx, domeY, rz, 1.05);
        for (let m = 0; m < 2; m++) {
          const ribG = new THREE.TorusGeometry(satR * 1.01, 0.05, 5, 10, Math.PI);
          buckets.metallic.addGeometry(ribG, pal.metal, { x: rx, y: domeY, z: rz, ry: m * Math.PI * 0.5, sy: 1.05 });
          ribG.dispose();
        }
        buckets.metallic.cone(0.16, 0.95, 6, pal.metal, rx, domeY + satR * 1.00, rz);
      }
    }
    // 12 grand colonnade columns ringing the terrace courtyard united by a staggered travertine-and-brass peristyle architrave!
    const ringR = terraceW * 0.41;
    const colH = 2.65;
    for (let k = 0; k < 12; k++) {
      const a0 = (k / 12) * Math.PI * 2;
      const a1 = ((k + 1) / 12) * Math.PI * 2;
      const x0 = Math.sin(a0) * ringR;
      const z0 = Math.cos(a0) * ringR;
      const x1 = Math.sin(a1) * ringR;
      const z1 = Math.cos(a1) * ringR;
      addColumn(buckets, pal, x0, terraceH, z0, 0.20, colH, a0);
      // Stagger endpoints along chord so stone architrave & brass crown rail NEVER share coplanar end-caps!
      const sx0 = x0 + (x1 - x0) * 0.05;
      const sz0 = z0 + (z1 - z0) * 0.05;
      const sx1 = x0 + (x1 - x0) * 0.95;
      const sz1 = z0 + (z1 - z0) * 0.95;
      const mx0 = x0 + (x1 - x0) * 0.02;
      const mz0 = z0 + (z1 - z0) * 0.02;
      const mx1 = x0 + (x1 - x0) * 0.98;
      const mz1 = z0 + (z1 - z0) * 0.98;
      addStrut(buckets.solid, sx0, terraceH + colH + 0.15, sz0, sx1, terraceH + colH + 0.15, sz1, 0.30, pal.stoneLight, 0.34);
      addStrut(buckets.metallic, mx0, terraceH + colH + 0.38, mz0, mx1, terraceH + colH + 0.38, mz1, 0.11, pal.metal, 0.42);
    }
  } else if (style === "samarra_spiral") {
    // Malwiya Helical Citadel: monumental solid 3-tier STEPPED circular Malwiya ziggurat base + continuous attached spiral ramp!
    const zigTiers = 3;
    const zigTotalH = Math.min(6.4, 2.2 + level * 0.42);
    const tierH = zigTotalH / zigTiers;
    const rOuterBase = terraceW * 0.37;
    const tierStepR = terraceW * 0.042;
    const tierTops: number[] = [];
    for (let t = 0; t < zigTiers; t++) {
      // Crisp stepped terrace setback between tiers (never coplanar slopes!)
      const rB = rOuterBase - t * tierStepR;
      const rT = rB - 0.20;
      const ty = terraceH - 0.030 + t * tierH;
      const hThis = tierH + (t === zigTiers - 1 ? 0.01 : 0.04);
      drum(buckets.solid, rT, rB, hThis, 10, t % 2 === 0 ? pal.wall : pal.wallLight, 0, ty, 0);
      drum(buckets.glazed, rT + 0.09, rT + 0.09, 0.16, 10, pal.glazed, 0, ty + tierH - 0.24, 0);
      tierTops.push(ty + hThis);
    }
    // Continuous solid spiral ceremonial walkway tightly anchored INTO the Malwiya ziggurat tiers (ZERO floating!)
    const rampTurns = 1.35;
    const steps = 26;
    const stepH = 0.38;
    const rampPts: Array<[number, number, number]> = [];
    for (let s = 0; s < steps; s++) {
      const f = s / (steps - 1);
      const a = f * Math.PI * 2 * rampTurns + 0.25;
      const tierIdx = Math.min(zigTiers - 1, Math.floor(f * zigTiers));
      const drumR = rOuterBase - tierIdx * tierStepR - 0.10;
      let yRamp = terraceH + 0.16 + f * (zigTotalH - 0.62);
      // Avoid accidental coplanar match with any ziggurat tier top plane
      for (const topY of tierTops) {
        if (Math.abs(yRamp - topY) < 0.025 || Math.abs(yRamp + stepH - topY) < 0.025) {
          yRamp += 0.04;
        }
      }
      const radialD = 1.48;
      const rCenter = drumR + radialD * 0.22; // Embeds solidly into Malwiya ziggurat wall!
      const rx = Math.sin(a) * rCenter;
      const rz = Math.cos(a) * rCenter;
      box(buckets.solid, 1.18, stepH, radialD, pal.stoneLight, rx, yRamp, rz, a);
      // Glazed turquoise outer parapet lip & brass rail node
      const rLip = rCenter + radialD * 0.42;
      box(buckets.glazed, 1.04, 0.24, 0.16, pal.glazed, Math.sin(a) * rLip, yRamp + 0.30, Math.cos(a) * rLip, a);
      rampPts.push([Math.sin(a) * rLip, yRamp + 0.56, Math.cos(a) * rLip]);
    }
    // Continuous gleaming copper spiral handrail uniting the entire ceremonial ramp!
    for (let s = 0; s + 1 < rampPts.length; s++) {
      const p0 = rampPts[s]!;
      const p1 = rampPts[s + 1]!;
      addStrut(buckets.metallic, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], 0.075, pal.metalCopper);
    }
    // 4 grounded corner helical observation turrets flanking the outer terrace
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const tx = sx * (terraceW * 0.38);
        const tz = sz * (terraceW * 0.38);
        drum(buckets.solid, 0.88, 1.08, flankH * 0.62, 8, pal.wall, tx, terraceH - 0.028, tz);
        addTorus(buckets.metallic, 1.00, 0.08, pal.metalCopper, tx, terraceH + flankH * 0.42, tz, Math.PI * 0.5, 0, 0, 12);
        buckets.metallic.cone(0.98, 1.45, 8, pal.metal, tx, terraceH + flankH * 0.60, tz);
      }
    }
  } else {
    // Enki Viaduct Palace: 4 framed travertine-curbed reflecting aqueduct basins with arched stone walkways + 4 botanical conservatory pavilions!
    for (let side = 0; side < 4; side++) {
      const ry = side * Math.PI * 0.5;
      const distR = terraceW * 0.37;
      const bW = 3.85;
      const bD = 1.56;
      const curbT = 0.24;
      const curbH = 0.34;
      // Non-overlapping 4-sided dressed travertine basin curb walls enclosing the sunlit water!
      for (const lz of [-bD * 0.5 + curbT * 0.5, bD * 0.5 - curbT * 0.5]) {
        const [cx, cz] = rotXZ(0, distR + lz, ry);
        box(buckets.solid, bW, curbH, curbT, pal.stoneLight, cx, terraceH - 0.018, cz, ry);
      }
      const sideLen = bD - curbT * 2 - 0.04;
      for (const lx of [-bW * 0.5 + curbT * 0.5, bW * 0.5 - curbT * 0.5]) {
        const [cx, cz] = rotXZ(lx, distR, ry);
        box(buckets.solid, curbT, curbH, sideLen, pal.stoneLight, cx, terraceH - 0.018, cz, ry);
      }
      // Recessed glazed basin tile floor & sunlit calm water strictly inside the travertine curb walls!
      const [px, pz] = rotXZ(0, distR, ry);
      box(buckets.glazed, bW - curbT * 2 - 0.06, 0.10, sideLen - 0.04, pal.glazed, px, terraceH - 0.014, pz, ry);
      box(buckets.glass, bW - curbT * 2 - 0.10, 0.09, sideLen - 0.08, pal.water, px, terraceH + 0.14, pz, ry);
      // Arched dressed sandstone footbridge walkway spanning cleanly across the reflecting pool + bronze rails & bollards!
      box(buckets.solid, 0.84, 0.16, bD + 0.32, pal.wallLight, px, terraceH + 0.32, pz, ry);
      for (const bx of [-0.36, 0.36]) {
        const [rx, rz] = rotXZ(bx, distR, ry);
        box(buckets.metallic, 0.07, 0.26, bD + 0.16, pal.metal, rx, terraceH + 0.46, rz, ry);
        for (const bz of [-bD * 0.5 - 0.06, bD * 0.5 + 0.06]) {
          const [lx, lz] = rotXZ(bx, distR + bz, ry);
          addOcta(buckets.emissive, 0.09, pal.emissive, lx, terraceH + 0.80, lz);
        }
      }
    }
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const gx = sx * flankOff;
        const gz = sz * flankOff;
        box(buckets.solid, 2.8, flankH * 0.52, 2.8, pal.wall, gx, terraceH - 0.028, gz);
        box(buckets.glass, 2.55, flankH * 0.36, 2.55, pal.glass, gx, terraceH + flankH * 0.50, gz);
        box(buckets.emissive, 2.05, flankH * 0.26, 2.05, pal.emissive, gx, terraceH + flankH * 0.54, gz);
        buckets.glass.dome(1.36, 8, pal.glass, gx, terraceH + flankH * 0.86 - 0.03, gz, 0.95);
        addTorus(buckets.metallic, 1.48, 0.075, pal.metal, gx, terraceH + flankH * 0.86, gz, Math.PI * 0.5, 0, 0, 12);
        addCypress(buckets, pal, gx + sx * 1.45, terraceH + 0.02, gz + sz * 1.45, 1.35);
      }
    }
  }

  // 3. Central Monumental Command Citadel Keep rising to `targetH` using our exact style grammar!
  const crownH = Math.min(5.2, 2.6 + level * 0.26);
  const keepBaseY = style === "samarra_spiral" ? terraceH + Math.min(6.4, 2.2 + level * 0.42) : terraceH;
  const centralShaftH = Math.max(4.8, targetH - keepBaseY - crownH);
  const keepStories = style === "samarra_spiral" ? Math.max(2, stories - 2) : stories;
  let curY = keepBaseY;
  let curW = style === "samarra_spiral" ? 6.8 + level * 0.12 : 7.4 + level * 0.14;
  let lastYaw = 0;

  for (let i = 0; i < keepStories; i++) {
    const fH = centralShaftH / keepStories;
    const nextW = i === Math.floor(keepStories * 0.45) || i === Math.floor(keepStories * 0.78) ? curW * 0.84 : curW * 0.96;
    const isSetback = i === Math.floor(keepStories * 0.45) || i === Math.floor(keepStories * 0.78);
    lastYaw = buildStyleFloor(style, buckets, pal, curY, curW, Math.max(3.2, nextW), fH, i, keepStories, level, isSetback);
    curY += fH;
    curW = Math.max(3.2, nextW);
  }

  // 4. Grand Commanding Apex Crown reaching exact `targetH`
  buildStyleCrown(style, buckets, pal, curY, curW, crownH, level, style === "samarra_spiral" ? lastYaw : 0);

  return finalizeSteampunkMesh(buckets, style, level, stories, "castle");
}

// ---------------------------------------------------------------- Public Builder: 4 Styled River Bridges

/**
 * Build a grounded Sumer-Steampunk twin-arch stone-and-brass river bridge in any of the 4 styles!
 * Spans `spanLength` along X (centered at `x = 0`), width `4.8u` along Z, piers grounded cleanly at `y = 0`.
 */
export function buildStyledBridge(style: ArchitecturalStyleId, spanLength = 12.0): CompiledSteampunkMesh {
  const pal = STYLE_PALETTES[style];
  const buckets = makeBuckets();
  const L = Math.max(6.0, spanLength);
  const W = 4.9;
  const deckY = 2.02;
  const halfL = L * 0.5;
  const halfW = W * 0.5;

  // 1. Deep grounded bank abutments + central twin-arch river pier with bronze-capped cutwater prows!
  for (const sx of [-1, 1]) {
    const ax = sx * (halfL - 0.95);
    box(buckets.solid, 1.90, deckY - 0.048, W + 0.68, pal.stoneDark, ax, 0, 0);
    box(buckets.solid, 1.62, 0.18, W + 0.86, pal.stoneLight, ax, deckY - 0.36, 0);
    for (const sz of [-1, 1]) {
      buckets.solid.cone(0.62, deckY * 0.88, 4, pal.stone, ax, 0.02, sz * (halfW + 0.40), Math.PI * 0.25);
      buckets.metallic.cone(0.36, 0.32, 4, pal.metal, ax, deckY * 0.86, sz * (halfW + 0.40), Math.PI * 0.25);
    }
  }

  const hasTwinArch = L >= 9.5;
  if (hasTwinArch) {
    // Grounded central river cutwater pier (mortised cleanly below deck, staggered clear of abutment & arch tops!)
    box(buckets.solid, 1.36, deckY - 0.036, W + 0.76, pal.stoneDark, 0, 0, 0);
    box(buckets.solid, 1.52, 0.16, W + 0.92, pal.stoneLight, 0, deckY - 0.34, 0);
    for (const sz of [-1, 1]) {
      buckets.solid.cone(0.66, deckY * 0.92, 4, pal.stone, 0, 0.02, sz * (halfW + 0.46), Math.PI * 0.25);
      buckets.metallic.cone(0.38, 0.34, 4, pal.metal, 0, deckY * 0.90, sz * (halfW + 0.46), Math.PI * 0.25);
    }
    // Twin soaring masonry arch vaults + gleaming bronze underside arch fascia ribs legible from wide District zoom!
    const segsPerArch = 5;
    const archSpan = halfL - 1.35;
    for (const side of [-1, 1]) {
      const archCenterX = side * (0.58 + archSpan * 0.5);
      for (let i = 0; i < segsPerArch; i++) {
        const f = (i + 0.5) / segsPerArch;
        const x = archCenterX + (f - 0.5) * archSpan;
        const archH = Math.sin(f * Math.PI) * 1.28;
        const segW = archSpan / segsPerArch + 0.03;
        const segTop = i % 2 === 0 ? deckY - 0.012 : deckY - 0.024;
        const segZ = i % 2 === 0 ? W - 0.04 : W - 0.12;
        const thick = Math.max(0.24, segTop - archH);
        box(buckets.solid, segW, thick, segZ, i % 2 === 0 ? pal.wall : pal.wallLight, x, archH, 0);
      }
      // Sculpted bronze arch ring moldings on upstream & downstream faces (±Z) so twin arches gleam from wide zoom!
      for (const sz of [-1, 1]) {
        const ribR = archSpan * 0.48;
        const ribG = new THREE.TorusGeometry(ribR, 0.105, 5, 14, Math.PI);
        buckets.metallic.addGeometry(ribG, pal.metal, {
          x: archCenterX,
          y: 0.12,
          z: sz * (halfW + 0.08),
          sy: 1.25 / Math.max(0.5, ribR),
        });
        ribG.dispose();
      }
    }
  } else {
    const archSegs = 7;
    const clearSpan = L - 2.4;
    for (let i = 0; i < archSegs; i++) {
      const f = (i + 0.5) / archSegs;
      const x = (f - 0.5) * clearSpan;
      const archH = Math.sin(f * Math.PI) * 1.18;
      const segW = clearSpan / archSegs + 0.02;
      const segTop = i % 2 === 0 ? deckY - 0.012 : deckY - 0.024;
      const segZ = i % 2 === 0 ? W - 0.04 : W - 0.12;
      const thick = Math.max(0.24, segTop - archH);
      box(buckets.solid, segW, thick, segZ, i % 2 === 0 ? pal.wall : pal.wallLight, x, archH, 0);
    }
  }

  // Crown roadway deck slab cleanly sealing arch spandrels & piers + bold gleaming bronze cornice fascia
  box(buckets.solid, L + 0.22, 0.22, W + 0.34, pal.stoneLight, 0, deckY - 0.065, 0);
  box(buckets.metallic, L + 0.28, 0.09, W + 0.44, pal.metal, 0, deckY + 0.015, 0);

  // 3. Unmistakable Sumer-Steampunk bridge parapets, portal pavilions, arches & warm amber bridge lanterns!
  const paraY = deckY + 0.14;
  for (const sz of [-1, 1]) {
    const pz = sz * (halfW - 0.10);
    if (style === "bastion_fort") {
      // Crenelated basalt battlements + riveted bronze tie-beam + 4 hip-roofed watch-turret pylons + mid-bridge beacon!
      box(buckets.solid, L, 0.48, 0.30, pal.stone, 0, paraY, pz);
      box(buckets.metallic, L + 0.10, 0.08, 0.38, pal.metal, 0, paraY + 0.18, pz);
      for (const px of [-halfL + 0.65, halfL - 0.65]) {
        box(buckets.solid, 0.58, 1.38, 0.58, pal.stoneLight, px, paraY - 0.018, pz);
        box(buckets.metallic, 0.66, 0.09, 0.66, pal.metal, px, paraY + 0.85, pz);
        buckets.solid.hipRoof(0.76, 0.44, 0.76, 0.14, 0.14, pal.roof, px, paraY + 1.35, pz);
        addOcta(buckets.emissive, 0.14, pal.emissive, px, paraY + 1.12, pz - sz * 0.30, 0.9, 1.3, 0.9);
      }
      for (const px of [-halfL * 0.34, 0, halfL * 0.34]) {
        box(buckets.solid, 0.44, 0.98, 0.44, pal.stoneLight, px, paraY - 0.018, pz);
        drum(buckets.metallic, 0.055, 0.075, 0.36, 6, pal.metal, px, paraY + 0.94, pz);
        addOcta(buckets.emissive, 0.14, pal.emissive, px, paraY + 1.40, pz, 0.9, 1.35, 0.9);
      }
    } else if (style === "rotunda_arcade") {
      // Glazed cobalt-lapis spandrel balustrade + twin mid-bridge domed portal pavilions + brass globe streetlamps!
      box(buckets.glazed, L - 0.4, 0.40, 0.22, pal.glazed, 0, paraY, pz);
      box(buckets.metallic, L - 0.2, 0.08, 0.30, pal.metal, 0, paraY + 0.38, pz);
      // Central mid-bridge arched travertine & cobalt-lapis domed portal pavilion pier
      drum(buckets.solid, 0.32, 0.36, 1.55, 8, pal.wallLight, 0, paraY - 0.018, pz);
      drum(buckets.metallic, 0.40, 0.38, 0.10, 8, pal.metal, 0, paraY + 1.48, pz);
      buckets.glazed.dome(0.38, 8, pal.glazed, 0, paraY + 1.56, pz, 1.05);
      buckets.metallic.cone(0.08, 0.42, 6, pal.metal, 0, paraY + 1.94, pz);
      addOcta(buckets.emissive, 0.15, pal.emissive, 0, paraY + 1.18, pz - sz * 0.34);
      // Rhythmic brass globe bridge streetlamps
      for (const px of [-halfL + 0.72, -halfL * 0.38, halfL * 0.38, halfL - 0.72]) {
        box(buckets.solid, 0.38, 0.56, 0.38, pal.stoneLight, px, paraY - 0.018, pz);
        drum(buckets.metallic, 0.065, 0.09, 0.96, 8, pal.metal, px, paraY + 0.52, pz);
        addOcta(buckets.emissive, 0.15, pal.emissive, px, paraY + 1.58, pz);
      }
    } else if (style === "samarra_spiral") {
      // Sandstone stepped parapets + coiled copper pipe railings + twin diagonal copper tension arches + turquoise beacon towers!
      box(buckets.solid, L - 0.3, 0.38, 0.24, pal.wallLight, 0, paraY, pz);
      // Continuous raised copper pressure-pipe rail along parapet
      const railG = new THREE.CylinderGeometry(0.055, 0.055, L - 0.5, 8);
      railG.rotateZ(Math.PI * 0.5);
      buckets.metallic.addGeometry(railG, pal.metalCopper, { x: 0, y: paraY + 0.54, z: pz });
      railG.dispose();
      addStrut(buckets.metallic, -halfL + 0.85, paraY + 0.30, pz, 0, paraY + 2.05, pz, 0.11, pal.metalCopper);
      addStrut(buckets.metallic, halfL - 0.85, paraY + 0.30, pz, 0, paraY + 2.05, pz, 0.11, pal.metalCopper);
      // Central stepped turquoise-lapis beacon tower
      box(buckets.solid, 0.56, 1.72, 0.44, pal.stoneLight, 0, paraY - 0.018, pz);
      box(buckets.glazed, 0.48, 0.46, 0.38, pal.glazed, 0, paraY + 1.68, pz);
      addOcta(buckets.emissive, 0.18, pal.emissive, 0, paraY + 2.30, pz, 0.9, 1.4, 0.9);
      // Flanking brass lantern stanchions
      for (const px of [-halfL + 0.72, -halfL * 0.42, halfL * 0.42, halfL - 0.72]) {
        drum(buckets.metallic, 0.05, 0.07, 1.05, 6, pal.metal, px, paraY - 0.018, pz);
        addOcta(buckets.emissive, 0.13, pal.emissive, px, paraY + 1.14, pz, 0.9, 1.3, 0.9);
      }
    } else {
      // Aqueduct conservatory bridge: soaring verdigris parabolic arch + slung copper water-conduit + turquoise water-chutes + 4 cypress planters!
      box(buckets.solid, L - 0.3, 0.36, 0.24, pal.stoneLight, 0, paraY, pz);
      box(buckets.glazed, L - 0.5, 0.13, 0.30, pal.glazed, 0, deckY - 0.22, sz * (halfW + 0.08));
      // Horizontal copper water-delivery conduit slung cleanly beside the bridge deck
      const pipeG = new THREE.CylinderGeometry(0.10, 0.10, L - 0.3, 8);
      pipeG.rotateZ(Math.PI * 0.5);
      buckets.metallic.addGeometry(pipeG, pal.metalCopper, { x: 0, y: deckY - 0.06, z: sz * (halfW + 0.24) });
      pipeG.dispose();
      // Soaring verdigris overhead parabolic arch rib + apex conservatory lantern
      const archR = halfL - 0.85;
      const archG = new THREE.TorusGeometry(archR, 0.095, 5, 16, Math.PI);
      buckets.metallic.addGeometry(archG, pal.metal, { x: 0, y: paraY + 0.26, z: pz, sy: 0.46 });
      archG.dispose();
      addOcta(buckets.emissive, 0.16, pal.emissive, 0, paraY + 0.26 + archR * 0.46 + 0.18, pz);
      // 4 sculpted cypress planter boxes & intermediate brass bridge lanterns
      for (const px of [-halfL + 0.68, halfL - 0.68]) {
        box(buckets.solid, 0.62, 0.42, 0.62, pal.stoneLight, px, paraY - 0.018, pz);
        addCypress(buckets, pal, px, paraY + 0.38, pz, 0.88);
      }
      for (const px of [-halfL * 0.36, halfL * 0.36]) {
        drum(buckets.metallic, 0.055, 0.075, 1.05, 6, pal.metal, px, paraY - 0.018, pz);
        addOcta(buckets.emissive, 0.13, pal.emissive, px, paraY + 1.14, pz);
      }
    }
  }

  return finalizeSteampunkMesh(buckets, style, 10, 1, "bridge");
}

// ---------------------------------------------------------------- Public Builder: Styled Street-Wall Perimeter Infill (2-4 Storey Row Blocks!)

/**
 * Build grounded low-rise 2–4 storey Sumer-Steampunk street-wall perimeter infill blocks
 * (`~7.2u` street frontage × `~3.8u` depth, `~3.4u–6.0u` tall) in all 4 styles & 3 variants
 * so city block edges read as dense, cohesive urban street walls (ZERO Z-fighting!).
 */
export function buildStyledPerimeterInfill(
  style: ArchitecturalStyleId,
  rawLevel: number,
  variant: BuildingVariant = 0,
): CompiledSteampunkMesh {
  const level = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(rawLevel)));
  const pal = STYLE_PALETTES[style];
  const buckets = makeBuckets();

  const totalW = 7.1;
  const totalD = 3.7;
  const plinthH = 0.26;
  const stories = level <= 3 ? 2 : level <= 7 ? 3 : 4;
  const baseH = 2.85 + (level - 1) * 0.24; // ~2.85u (L1) -> ~5.01u (L10) + roofline -> ~3.5u..6.0u!

  // Grounded dressed stone sidewalk plinth at y = 0
  box(buckets.solid, totalW, plinthH, totalD, pal.stoneDark, 0, 0, 0);

  // 3 articulated row-house / shopfront bays along X with staggered depths & heights (ZERO coplanar side/top overlap!)
  const baySpecs: ReadonlyArray<{ x: number; w: number; d: number; hMult: number }> =
    variant === 1
      ? [
          { x: -2.28, w: 2.18, d: 3.32, hMult: 0.90 },
          { x: 0.0, w: 2.26, d: 3.48, hMult: 1.08 },
          { x: 2.28, w: 2.18, d: 3.24, hMult: 0.96 },
        ]
      : variant === 2
        ? [
            { x: -2.30, w: 2.16, d: 3.44, hMult: 1.04 },
            { x: 0.0, w: 2.28, d: 3.18, hMult: 0.84 },
            { x: 2.30, w: 2.16, d: 3.44, hMult: 1.04 },
          ]
        : [
            { x: -2.28, w: 2.16, d: 3.36, hMult: 0.96 },
            { x: 0.0, w: 2.26, d: 3.48, hMult: 1.04 },
            { x: 2.28, w: 2.16, d: 3.36, hMult: 0.92 },
          ];

  for (let bi = 0; bi < baySpecs.length; bi++) {
    const bay = baySpecs[bi]!;
    const bayH = baseH * bay.hMult;
    const bayY = plinthH - 0.022 - (bi % 2) * 0.024;
    const wallCol = bi % 2 === 0 ? pal.wall : pal.wallLight;
    // Slight twist on central bay for Samarra Spiral, round apse drum on center for Rotunda Dome!
    const bayYaw = style === "samarra_spiral" && bi === 1 ? 0.16 : 0;

    if (style === "rotunda_arcade" && bi === 1) {
      const r = bay.w * 0.54;
      drum(buckets.solid, r * 0.96, r, bayH, 10, wallCol, bay.x, bayY, 0);
      drum(buckets.glazed, r + 0.08, r + 0.08, 0.16, 10, pal.glazed, bay.x, bayY + bayH - 0.28, 0);
      drum(buckets.metallic, r + 0.14, r + 0.12, 0.08, 10, pal.metal, bay.x, bayY + bayH - 0.10, 0);
      buckets.glazed.dome(r * 0.92, 10, pal.glazed, bay.x, bayY + bayH - 0.02, 0, 0.88);
      // Warm oculus bay on front +Z
      addOculusWindow(buckets, pal, bay.x, bayY + bayH * 0.56, r * Math.cos(Math.PI / 10) + 0.03, 0, 0.24);
    } else {
      box(buckets.solid, bay.w, bayH, bay.d, wallCol, bay.x, bayY, 0, bayYaw);
      // Style cornice & glazed frieze at top of row-house bay
      box(buckets.glazed, bay.w + 0.08, 0.14, bay.d + 0.08, pal.glazed, bay.x, bayY + bayH - 0.28, 0, bayYaw);
      box(buckets.metallic, bay.w + 0.14, 0.07, bay.d + 0.14, pal.metal, bay.x, bayY + bayH - 0.11, 0, bayYaw);

      // Front & rear recessed shopfront / apartment windows (2 rows on taller bays!)
      const rows = bayH >= 3.2 ? [0.22, 0.58] : [0.36];
      const winH = Math.min(0.84, bayH * 0.26);
      const winW = Math.min(0.56, bay.w * 0.28);
      const mode = style === "aqueduct_conservatory" && bi === 1 ? "glass" : "emissive";
      for (const rf of rows) {
        const wy = bayY + bayH * rf;
        for (const sz of [-1, 1]) {
          const ry = bayYaw + (sz > 0 ? 0 : Math.PI);
          const [ox, oz] = rotXZ(0, bay.d * 0.5 + 0.014, ry);
          addWindowBay(buckets, pal, bay.x + ox, wy, oz, ry, winW, winH, mode, true);
        }
      }

      // Style-authentic roofline & street-front craft!
      const topY = bayY + bayH - 0.015;
      if (style === "bastion_fort") {
        // Crenellated merlons + terracotta hip roof on outer bays
        if (bi === 1 && variant !== 1) {
          for (const sz of [-1, 1]) {
            for (const mx of [-0.62, 0, 0.62]) {
              box(buckets.solid, 0.28, 0.28, 0.16, pal.stoneLight, bay.x + mx, topY - 0.02, sz * (bay.d * 0.5 - 0.12));
            }
          }
        } else {
          buckets.solid.hipRoof(bay.w + 0.18, 0.64, bay.d + 0.18, 0.42, 0.42, pal.roof, bay.x, topY, 0, bayYaw);
        }
      } else if (style === "rotunda_arcade") {
        buckets.solid.hipRoof(bay.w + 0.16, 0.56, bay.d + 0.16, 0.40, 0.40, pal.roof, bay.x, topY, 0, 0);
      } else if (style === "samarra_spiral") {
        // Stepped sandstone parapet + rotated rooftop lantern or copper vent
        box(buckets.solid, bay.w * 0.78, 0.36, bay.d * 0.78, pal.stoneLight, bay.x, topY, 0, bayYaw + 0.20);
        if (bi === 1) {
          buckets.metallic.cone(0.32, 0.62, 6, pal.metalCopper, bay.x, topY + 0.34, 0, bayYaw + 0.20);
        }
      } else {
        // Aqueduct Terrace: rooftop cypress planter garden or pitched verdigris skylight!
        if (bi === 1) {
          box(buckets.glass, bay.w * 0.78, 0.48, bay.d * 0.78, pal.glass, bay.x, topY - 0.015, 0);
          buckets.metallic.gableRoof(bay.w * 0.86, 0.36, bay.d * 0.84, pal.metal, bay.x, topY + 0.40, 0, 0);
        } else {
          box(buckets.solid, bay.w - 0.16, 0.12, bay.d - 0.16, pal.foliageDark, bay.x, topY + 0.015, 0);
          addCypress(buckets, pal, bay.x, topY + 0.11, 0, 0.78);
        }
      }
    }
  }

  // Ground-floor covered arcade portico awning / shopfront cornice + warm amber streetlamp on front +Z!
  const awningZ = totalD * 0.5 - 0.14;
  for (const sx of [-2.28, 2.28]) {
    drum(buckets.metallic, 0.036, 0.046, 1.15, 6, pal.metal, sx, plinthH - 0.015, awningZ);
    addOcta(buckets.emissive, 0.10, pal.emissive, sx, plinthH + 1.24, awningZ);
  }

  return finalizeSteampunkMesh(buckets, style, level, stories, "infill");
}

// ---------------------------------------------------------------- Public Builder: Styled River Customs House & Brass-Crane Harbor!

/**
 * Build a grand Sumer-Steampunk River Customs House & Brass-Crane Steam-Dock (`~9.4u × 6.4u`, `~6.5u–9.4u` tall)
 * tailored to each of the 4 architectural styles — replacing legacy medieval harbor cottages!
 */
export function buildStyledHarbor(style: ArchitecturalStyleId, rawLevel: number): CompiledSteampunkMesh {
  const level = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(rawLevel)));
  const pal = STYLE_PALETTES[style];
  const buckets = makeBuckets();

  const wharfW = 9.4;
  const wharfD = 6.2;
  const wharfH = 0.44;
  const stories = level <= 4 ? 2 : 3;
  const hallH = 3.8 + (level - 1) * 0.24; // ~3.8u (L1) -> ~5.96u (L10) + style crown -> ~6.5u..9.4u!

  // 1. Heavy dressed stone riverfront quay wharf grounded at y = 0 + waterfront bronze mooring bollards!
  box(buckets.solid, wharfW, wharfH, wharfD, pal.stoneDark, 0, 0, 0);
  box(buckets.solid, wharfW - 0.18, 0.10, wharfD - 0.18, pal.stoneLight, 0, wharfH - 0.04, 0);
  // 4 bronze mooring bollards along +Z waterfront slip edge
  for (const bx of [-3.8, -1.3, 1.3, 3.8]) {
    drum(buckets.metallic, 0.11, 0.14, 0.36, 8, pal.metalDark, bx, wharfH + 0.02, wharfD * 0.5 - 0.34);
    drum(buckets.metallic, 0.16, 0.14, 0.09, 8, pal.metal, bx, wharfH + 0.36, wharfD * 0.5 - 0.34);
  }

  const deckY = wharfH + 0.045;

  // 2. Multi-Story Style-Matched River Customs Warehouse & Arched Boat-Slip Portico (-X / -Z quadrant!)
  const hallX = -1.65;
  const hallZ = -0.65;
  const hallW = 5.2;
  const hallD = 3.9;
  box(buckets.solid, hallW, hallH, hallD, pal.wall, hallX, deckY, hallZ);
  // Corner pilasters & horizontal brass tie-band
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      box(buckets.solid, 0.34, hallH - 0.32, 0.34, pal.stoneLight, hallX + sx * (hallW * 0.5 - 0.08), deckY + 0.02, hallZ + sz * (hallD * 0.5 - 0.08));
    }
  }
  box(buckets.glazed, hallW + 0.14, 0.18, hallD + 0.14, pal.glazed, hallX, deckY + hallH - 0.34, hallZ);
  box(buckets.metallic, hallW + 0.24, 0.09, hallD + 0.24, pal.metal, hallX, deckY + hallH - 0.13, hallZ);

  // Arched waterfront loading bay portico (+Z face of customs house) + upper ledger office mullioned windows
  for (const wx of [-1.45, 0, 1.45]) {
    addWindowBay(buckets, pal, hallX + wx, deckY + hallH * 0.54, hallZ + hallD * 0.5 + 0.015, 0, 0.72, 1.05, style === "aqueduct_conservatory" ? "glass" : "emissive", true);
    addWindowBay(buckets, pal, hallX + wx, deckY + hallH * 0.54, hallZ - hallD * 0.5 - 0.015, Math.PI, 0.72, 1.05, "emissive", true);
  }
  // Recessed dark cargo slip doorway at ground floor on +Z waterfront
  box(buckets.solid, 1.85, 1.75, 0.20, pal.stoneLight, hallX, deckY + 0.02, hallZ + hallD * 0.5 + 0.04);
  box(buckets.solid, 1.38, 1.42, 0.12, pal.recess, hallX, deckY + 0.04, hallZ + hallD * 0.5 + 0.13);
  box(buckets.emissive, 1.10, 0.32, 0.06, pal.emissive, hallX, deckY + 1.08, hallZ + hallD * 0.5 + 0.19);
  // Flanking loading portico columns
  for (const sx of [-1.6, 1.6]) {
    addColumn(buckets, pal, hallX + sx, deckY + 0.02, hallZ + hallD * 0.5 + 0.55, 0.16, 1.95);
  }
  box(buckets.solid, 3.8, 0.24, 0.74, pal.stoneLight, hallX, deckY + 1.95, hallZ + hallD * 0.5 + 0.36);

  // Style-Distinct Customs House Crown Roofline!
  const roofY = deckY + hallH - 0.015;
  if (style === "bastion_fort") {
    // Fortified hip roof + corner watch-merlons + central bronze signal lantern!
    buckets.solid.hipRoof(hallW + 0.28, 1.35, hallD + 0.28, 1.4, 0.8, pal.roof, hallX, roofY, hallZ);
    box(buckets.solid, 1.35, 1.15, 1.35, pal.stone, hallX, roofY + 1.25, hallZ);
    box(buckets.emissive, 0.92, 0.42, 1.44, pal.emissive, hallX, roofY + 1.72, hallZ);
    buckets.solid.hipRoof(1.56, 0.58, 1.56, 0.22, 0.22, pal.roof, hallX, roofY + 2.38, hallZ);
  } else if (style === "rotunda_arcade") {
    // Sculpted travertine drum + ribbed cobalt-lapis harbor lighthouse dome!
    buckets.solid.hipRoof(hallW + 0.22, 0.65, hallD + 0.22, 2.8, 1.8, pal.roof, hallX, roofY, hallZ);
    drum(buckets.solid, 1.28, 1.36, 0.92, 10, pal.wallLight, hallX, roofY + 0.58, hallZ);
    drum(buckets.emissive, 1.40, 1.40, 0.34, 10, pal.emissive, hallX, roofY + 0.90, hallZ);
    buckets.glazed.dome(1.26, 10, pal.glazed, hallX, roofY + 1.48, hallZ, 0.95);
    buckets.metallic.cone(0.16, 0.72, 6, pal.metal, hallX, roofY + 2.65, hallZ);
  } else if (style === "samarra_spiral") {
    // Twisted 3-step Malwiya sandstone harbor beacon spire + copper turbine!
    box(buckets.solid, 2.8, 0.72, 2.8, pal.wallLight, hallX, roofY, hallZ, 0.20);
    box(buckets.glazed, 2.3, 0.32, 2.3, pal.glazed, hallX, roofY + 0.66, hallZ, 0.48);
    box(buckets.solid, 1.9, 0.76, 1.9, pal.stoneLight, hallX, roofY + 0.94, hallZ, 0.56);
    drum(buckets.emissive, 0.52, 0.56, 0.62, 8, pal.emissive, hallX, roofY + 1.68, hallZ);
    buckets.metallic.cone(0.46, 0.85, 6, pal.metalCopper, hallX, roofY + 2.28, hallZ, 0.56);
  } else {
    // Vaulted aged-verdigris glass customs skylight conservatory + cypress planters!
    box(buckets.glass, hallW * 0.76, 1.05, hallD * 0.74, pal.glass, hallX, roofY - 0.015, hallZ);
    box(buckets.emissive, hallW * 0.54, 0.66, hallD * 0.52, pal.emissive, hallX, roofY + 0.14, hallZ);
    buckets.metallic.gableRoof(hallW * 0.84, 0.88, hallD * 0.80, pal.metal, hallX, roofY + 0.92, hallZ, 0);
    buckets.metallic.cone(0.14, 0.68, 6, pal.metalCopper, hallX, roofY + 1.76, hallZ);
    for (const sx of [-1, 1]) {
      addCypress(buckets, pal, hallX + sx * (hallW * 0.44), roofY + 0.02, hallZ + hallD * 0.42, 0.76);
    }
  }

  // 3. Grand Pivoted Copper-and-Brass Steam Cargo Crane mounted on heavy stone pier turntable (+X wharf!)
  const craneX = 2.75;
  const craneZ = 0.75;
  box(buckets.solid, 1.75, 0.95, 1.75, pal.stone, craneX, deckY, craneZ);
  drum(buckets.metallic, 0.68, 0.74, 0.34, 10, pal.metalDark, craneX, deckY + 0.92, craneZ);
  // Riveted vertical copper steam engine boiler & operator cab (staggered bottom Y -> zero coplanar overlap!)
  box(buckets.solid, 0.92, 1.35, 1.15, pal.timber, craneX - 0.15, deckY + 1.24, craneZ - 0.20);
  drum(buckets.metallic, 0.34, 0.36, 1.51, 8, pal.metalCopper, craneX + 0.25, deckY + 1.20, craneZ - 0.42);
  addSteamPipe(buckets, pal, craneX + 0.25, deckY + 2.68, craneZ - 0.42, 1.15, 0.09, 2);
  // Tall angled latticed brass jib boom reaching out over the +Z river slip + hanging wooden cargo crate!
  const boomTipX = craneX + 0.35;
  const boomTipY = deckY + 4.95;
  const boomTipZ = craneZ + 2.15;
  addStrut(buckets.metallic, craneX - 0.22, deckY + 1.55, craneZ + 0.15, boomTipX - 0.12, boomTipY, boomTipZ, 0.12, pal.metal);
  addStrut(buckets.metallic, craneX + 0.22, deckY + 1.55, craneZ + 0.15, boomTipX + 0.12, boomTipY, boomTipZ, 0.12, pal.metal);
  addStrut(buckets.metallic, craneX, deckY + 2.65, craneZ - 0.25, boomTipX, boomTipY - 0.08, boomTipZ, 0.055, pal.metalCopper);
  // Hanging hoist cable & strapped wooden trade crate suspended above the slip
  addStrut(buckets.metallic, boomTipX, boomTipY - 0.05, boomTipZ, boomTipX, deckY + 2.15, boomTipZ, 0.04, pal.metalDark);
  box(buckets.solid, 0.78, 0.68, 0.78, pal.timberLight, boomTipX, deckY + 1.48, boomTipZ);
  box(buckets.metallic, 0.84, 0.08, 0.84, pal.metal, boomTipX, deckY + 1.78, boomTipZ);

  // 4. Stacked Trade Crates, Banded Barrels & Warm Amber Dockside Lantern Posts!
  box(buckets.solid, 0.72, 0.62, 0.72, pal.timber, 2.55, deckY, -1.65);
  box(buckets.solid, 0.66, 0.56, 0.66, pal.timberLight, 3.38, deckY, -1.52);
  box(buckets.solid, 0.58, 0.52, 0.58, pal.timberLight, 2.90, deckY + 0.60, -1.58);
  for (const [lx, lz] of [
    [-4.15, 2.45],
    [0.55, 2.45],
    [4.15, 2.45],
  ] as const) {
    drum(buckets.metallic, 0.055, 0.075, 1.85, 6, pal.metal, lx, deckY, lz);
    addOcta(buckets.emissive, 0.16, pal.emissive, lx, deckY + 1.98, lz, 0.9, 1.35, 0.9);
  }

  return finalizeSteampunkMesh(buckets, style, level, stories, "harbor");
}

// ---------------------------------------------------------------- Lazy Memoized Cache

export function createStyledMeshCache(): StyledMeshCache {
  const map = new Map<string, CompiledSteampunkMesh>();

  const getOrBuild = (key: string, factory: () => CompiledSteampunkMesh): CompiledSteampunkMesh => {
    const hit = map.get(key);
    if (hit) return hit;
    const built = factory();
    map.set(key, built);
    return built;
  };

  return {
    getBuilding: (role, level, style, variant = 0) => {
      const clamped = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(level)));
      return getOrBuild(`b:${style}:${role}:${clamped}:v${variant}`, () => buildStyledBuilding(role, clamped, style, variant));
    },
    getCastle: (level, style) => {
      const clamped = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(level)));
      return getOrBuild(`c:${style}:${clamped}`, () => buildStyledCastle(clamped, style));
    },
    getBridge: (style, spanLength = 12.0) => {
      const spanKey = Math.round(spanLength * 10);
      return getOrBuild(`br:${style}:${spanKey}`, () => buildStyledBridge(style, spanLength));
    },
    getPerimeterInfill: (style, level, variant = 0) => {
      const clamped = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(level)));
      return getOrBuild(`inf:${style}:${clamped}:v${variant}`, () => buildStyledPerimeterInfill(style, clamped, variant));
    },
    getHarbor: (style, level) => {
      const clamped = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(level)));
      return getOrBuild(`hb:${style}:${clamped}`, () => buildStyledHarbor(style, clamped));
    },
    getCrossStyle: (baseStyle, bodyStyle, crownStyle, level, role, variant = 0) => {
      const clamped = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(level)));
      return getOrBuild(`x:${baseStyle}:${bodyStyle}:${crownStyle}:${role}:${clamped}:v${variant}`, () =>
        composeCrossStyleStack(baseStyle, bodyStyle, crownStyle, clamped, role, variant),
      );
    },
    size: () => map.size,
    dispose: () => {
      for (const entry of map.values()) entry.dispose();
      map.clear();
    },
  };
}
