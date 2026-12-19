import { BufferAttribute, BufferGeometry } from "three";
import { MeshComposer, PALETTE } from "../builder";
import type { AnimatedSubPart, AssetBundle } from "../types";
import {
  ACCENT as WS_ACCENT,
  SUMER,
  archedDoorway,
  brassRing,
  brickPallet,
  buildAnimatedWaterwheel,
  buildJibCraneBoom,
  buildRooftopPennant,
  buildWindmillSails,
  buildWindmillTower,
  cedarPergola,
  centeredBox,
  centeredCyl,
  classicalColumn,
  collaredKilnFlue,
  corbelledChimney,
  cornerQuoins,
  courtyardFountain,
  cypressTree,
  finalizeClassicBundle,
  flourSack,
  framedWindow,
  hangingGardenRing,
  hippedRoofWithEaves,
  lumberStack,
  oakBarrel,
  octa,
  overhangingGableRoof,
  rotXZ,
  sculptedHedgeStrip,
  stripedAwning,
  terracottaAwning,
  terracottaPot,
  timberFramedBox,
  wheelbarrow,
  woodenCrate,
  type FaceDir,
} from "../workshops";

/**
 * Project Eridu — Classic ERiDU Artisan Craft Tiers (`L4 → L10`):
 *   - 4 Countryside & Extraction Estates (`farmL4..L10`, `flaxFieldL4..L10`, `clayPitL4..L10`, `woodlotL4..L10`)
 *   - Sovereign Imperial Citadel Evolution (`castleL4..L10`, continuing `buildCastleL3()` DNA up to `34.5u`!)
 *   - Sunlit Mediterranean River Harbors (`harborL4`, `harborL7`, `harborL10`, continuing `buildHarbor()` DNA!)
 *
 * Strictly follows Original ERiDU artisan visual DNA:
 *   - 2-channel `AssetBundle` (`body` vertex colors + `roof` `PALETTE.whiteRoofBase` + optional `animated`)
 *   - ZERO daytime bright-yellow emissive window blocks (recessed `PALETTE.windowDark` + carved sills/shutters/mullions!)
 *   - Grounded cleanly at `y = 0.000`, strictly within declared `bounds`, >= 0.03u trim clearance (zero Z-fighting!).
 */

export type ClassicExtractorCastleKey =
  | "farmL4"
  | "farmL5"
  | "farmL6"
  | "farmL7"
  | "farmL8"
  | "farmL9"
  | "farmL10"
  | "flaxFieldL4"
  | "flaxFieldL5"
  | "flaxFieldL6"
  | "flaxFieldL7"
  | "flaxFieldL8"
  | "flaxFieldL9"
  | "flaxFieldL10"
  | "clayPitL4"
  | "clayPitL5"
  | "clayPitL6"
  | "clayPitL7"
  | "clayPitL8"
  | "clayPitL9"
  | "clayPitL10"
  | "woodlotL4"
  | "woodlotL5"
  | "woodlotL6"
  | "woodlotL7"
  | "woodlotL8"
  | "woodlotL9"
  | "woodlotL10"
  | "castleL4"
  | "castleL5"
  | "castleL6"
  | "castleL7"
  | "castleL8"
  | "castleL9"
  | "castleL10"
  | "harborL4"
  | "harborL7"
  | "harborL10";

/** Natural daylight Mediterranean-Mesopotamian countryside accents harmonized with `PALETTE` & `SUMER`. */
const RURAL = {
  woodCutEnd: 0xdcc498,
  soilFurrow: 0x5c4630,
  wheatTip: 0xe3c364,
  flaxBloomBright: 0x74a3cf,
  stonePaver: 0xb2a898,
  grassBase: 0x6c8948,
  lapisDeep: 0x1c385e,
  lapisMid: 0x2a5f9e,
  turquoiseWater: 0x3b9aa6,
  hedgeDark: 0x2c5224,
  oliveLeaf: 0x6e8449,
  clayAlluvial: 0x9c7b56,
  clayOchreWarm: 0xb98d59,
  claySand: 0xbc9665,
  claySiltDark: 0x7a5c3d,
  travertine: 0xe2d8c3,
  brassBright: 0xdfa944,
  bronzeDark: 0x8f6b36,
  verdigris: 0x4c8c7e,
} as const;

// ================================================================================
// Shared Artisan Sculpting Helpers (Grounded at y = 0, Zero Z-Fighting)
// ================================================================================

/** Ground-anchored wedge/ramp prism: bottom at `y`, height `0` at `-d/2` rising linearly to `h` at `+d/2`. */
function addWedge(
  c: MeshComposer,
  w: number,
  h: number,
  d: number,
  hex: number,
  x = 0,
  y = 0,
  z = 0,
  ry = 0,
): void {
  const hw = w * 0.5;
  const hd = d * 0.5;
  const verts = new Float32Array([
    -hw, 0, -hd, -hw, h, hd, hw, h, hd,
    -hw, 0, -hd, hw, h, hd, hw, 0, -hd,
    -hw, 0, hd, hw, 0, hd, hw, h, hd,
    -hw, 0, hd, hw, h, hd, -hw, h, hd,
    -hw, 0, -hd, -hw, 0, hd, -hw, h, hd,
    hw, 0, -hd, hw, h, hd, hw, 0, hd,
    -hw, 0, -hd, hw, 0, -hd, hw, 0, hd,
    -hw, 0, -hd, hw, 0, hd, -hw, 0, hd,
  ]);
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(verts, 3));
  c.addGeometry(g, hex, { x, y, z, ry });
  g.dispose();
}

/** Open semicircular Roman stone arch spandrel spanning along X (bottom at `y`, crown at `y + totalH`). */
function addRomanArch(
  c: MeshComposer,
  spanW: number,
  archH: number,
  totalH: number,
  depth: number,
  hex: number,
  x = 0,
  y = 0,
  z = 0,
  ry = 0,
  segs = 6,
): void {
  const r = spanW * 0.5;
  const hd = depth * 0.5;
  const verts: number[] = [];
  const pushTri = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
  ) => {
    verts.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  };
  for (let i = 0; i < segs; i++) {
    const a0 = Math.PI - (i / segs) * Math.PI;
    const a1 = Math.PI - ((i + 1) / segs) * Math.PI;
    const x0 = Math.cos(a0) * r;
    const y0 = Math.sin(a0) * archH;
    const x1 = Math.cos(a1) * r;
    const y1 = Math.sin(a1) * archH;
    pushTri(x0, y0, hd, x1, y1, hd, x1, totalH, hd);
    pushTri(x0, y0, hd, x1, totalH, hd, x0, totalH, hd);
    pushTri(x1, y1, -hd, x0, y0, -hd, x0, totalH, -hd);
    pushTri(x1, y1, -hd, x0, totalH, -hd, x1, totalH, -hd);
    pushTri(x0, y0, -hd, x1, y1, -hd, x1, y1, hd);
    pushTri(x0, y0, -hd, x1, y1, hd, x0, y0, hd);
    pushTri(x0, totalH, hd, x1, totalH, hd, x1, totalH, -hd);
    pushTri(x0, totalH, hd, x1, totalH, -hd, x0, totalH, -hd);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(verts), 3));
  c.addGeometry(g, hex, { x, y, z, ry });
  g.dispose();
}

/** Warm dressed-limestone dry-stone estate wall with coping stones & corner anchor piers. */
function addDryStoneWall(
  c: MeshComposer,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  y = 0,
  h = 0.42,
  thick = 0.24,
): void {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  if (len < 0.25) return;
  const ry = -Math.atan2(dz, dx);
  const mx = (x1 + x2) * 0.5;
  const mz = (z1 + z2) * 0.5;
  c.box(len, Math.max(0.08, h * 0.28), thick + 0.05, PALETTE.stoneDark, mx, y, mz, ry);
  c.box(len - 0.04, Math.max(0.10, h - 0.08), thick, PALETTE.stoneMid, mx, y + 0.04, mz, ry);
  c.box(len + 0.02, 0.075, thick + 0.06, PALETTE.stoneLight, mx, y + h - 0.05, mz, ry);
  const pierS = thick + 0.08;
  c.box(pierS, h + 0.09, pierS, PALETTE.stoneLight, x1, y, z1, ry);
  c.box(pierS, h + 0.09, pierS, PALETTE.stoneLight, x2, y, z2, ry);
}

/** Rustic wooden split-rail farm fence segment. */
function addSplitRailFence(
  c: MeshComposer,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  y = 0,
  posts = 4,
): void {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  if (len < 0.2) return;
  const ry = -Math.atan2(dz, dx);
  const mx = (x1 + x2) * 0.5;
  const mz = (z1 + z2) * 0.5;
  for (let i = 0; i < posts; i++) {
    const f = posts === 1 ? 0.5 : i / (posts - 1);
    c.box(0.10, 0.56, 0.10, PALETTE.timberDark, x1 + dx * f, y, z1 + dz * f, ry);
  }
  c.box(len, 0.07, 0.06, PALETTE.timberMid, mx, y + 0.20, mz, ry);
  c.box(len, 0.07, 0.06, PALETTE.timberLight, mx, y + 0.42, mz, ry);
}

/** Mortised diagonal cedar knee-brace tucked cleanly beneath an eaves tie-beam. */
function addKneeBrace(
  c: MeshComposer,
  postX: number,
  beamY: number,
  postZ: number,
  dirX: number,
  dirZ: number,
  size = 0.26,
  thick = 0.07,
  hex: number = PALETTE.timberDark,
): void {
  const len = Math.hypot(dirX, dirZ) || 1;
  const ux = dirX / len;
  const uz = dirZ / len;
  const ry = -Math.atan2(uz, ux);
  const diagLen = size * Math.SQRT2;
  centeredBox(
    c,
    diagLen,
    thick,
    thick,
    hex,
    postX + ux * (size * 0.5),
    beamY - size * 0.5,
    postZ + uz * (size * 0.5),
    0,
    ry,
    Math.PI / 4,
  );
}

/** Sculpted organic domed foliage lobe for lush broadleaf & cypress trees. */
function addOrganicLeafCluster(
  c: MeshComposer,
  rx: number,
  h: number,
  rz: number,
  segs: number,
  hex: number,
  x: number,
  y: number,
  z: number,
  seed = 0,
  topRatio = 0.64,
): void {
  const verts: number[] = [];
  const pushTri = (a: [number, number, number], b: [number, number, number], d: [number, number, number]) => {
    verts.push(a[0], a[1], a[2], b[0], b[1], b[2], d[0], d[1], d[2]);
  };
  const ringMid: [number, number, number][] = [];
  const ringTop: [number, number, number][] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2 + seed * 0.7;
    const j1 = 0.88 + 0.20 * Math.abs(Math.sin(i * 2.3 + seed * 1.9));
    const j2 = 0.90 + 0.16 * Math.abs(Math.cos(i * 1.7 + seed * 2.4));
    ringMid.push([Math.cos(a) * rx * j1, h * 0.30, Math.sin(a) * rz * j1]);
    ringTop.push([Math.cos(a) * rx * topRatio * j2, h * 0.74, Math.sin(a) * rz * topRatio * j2]);
  }
  const bot: [number, number, number] = [0, 0, 0];
  const apex: [number, number, number] = [Math.sin(seed) * rx * 0.05, h, Math.cos(seed) * rz * 0.05];
  for (let i = 0; i < segs; i++) {
    const n = (i + 1) % segs;
    pushTri(bot, ringMid[i]!, ringMid[n]!);
    pushTri(ringMid[i]!, ringTop[i]!, ringTop[n]!);
    pushTri(ringMid[i]!, ringTop[n]!, ringMid[n]!);
    pushTri(ringTop[i]!, apex, ringTop[n]!);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(verts), 3));
  c.addGeometry(g, hex, { x, y, z }, { bottom: 0.86, top: 1.12, jitter: 0.03 });
  g.dispose();
}

/** Lush multi-tier Mediterranean Italian Cypress (peaks at `y + 5.4 * scale`). */
function addRichCypress(c: MeshComposer, x: number, y: number, z: number, scale = 1.0): void {
  const s = scale;
  c.cyl(0.10 * s, 0.17 * s, 1.08 * s, 6, PALETTE.timberDark, x, y, z);
  addOrganicLeafCluster(c, 0.68 * s, 1.80 * s, 0.66 * s, 6, PALETTE.leafDark, x, y + 0.68 * s, z, x + 0.3, 0.75);
  addOrganicLeafCluster(c, 0.60 * s, 1.85 * s, 0.58 * s, 6, PALETTE.leafMid, x + 0.03 * s, y + 1.46 * s, z - 0.02 * s, z + 1.4, 0.72);
  addOrganicLeafCluster(c, 0.48 * s, 1.78 * s, 0.46 * s, 6, RURAL.oliveLeaf, x - 0.02 * s, y + 2.34 * s, z + 0.02 * s, x + 2.5, 0.66);
  addOrganicLeafCluster(c, 0.31 * s, 1.56 * s, 0.30 * s, 5, PALETTE.leafLight, x, y + 3.28 * s, z, z + 3.6, 0.52);
}

/** Lush Mediterranean Olive / Oak Broadleaf Tree (peaks at `y + 4.4 * scale`). */
function addRichBroadleaf(c: MeshComposer, x: number, y: number, z: number, scale = 1.0): void {
  const s = scale;
  c.cyl(0.16 * s, 0.26 * s, 1.58 * s, 6, PALETTE.timberDark, x, y, z);
  centeredCyl(c, 0.08 * s, 0.13 * s, 0.88 * s, 5, PALETTE.timberMid, x - 0.24 * s, y + 1.54 * s, z + 0.10 * s, 0.16, 0, 0.52);
  centeredCyl(c, 0.08 * s, 0.13 * s, 0.88 * s, 5, PALETTE.timberMid, x + 0.22 * s, y + 1.58 * s, z - 0.12 * s, -0.18, 0, -0.50);
  addOrganicLeafCluster(c, 0.88 * s, 1.38 * s, 0.84 * s, 6, PALETTE.leafDark, x - 0.38 * s, y + 1.76 * s, z + 0.22 * s, x + 0.4, 0.68);
  addOrganicLeafCluster(c, 0.90 * s, 1.44 * s, 0.86 * s, 6, PALETTE.leafMid, x + 0.40 * s, y + 1.86 * s, z - 0.20 * s, z + 1.6, 0.68);
  addOrganicLeafCluster(c, 0.82 * s, 1.34 * s, 0.80 * s, 6, RURAL.oliveLeaf, x - 0.08 * s, y + 1.92 * s, z - 0.38 * s, x + 2.7, 0.66);
  addOrganicLeafCluster(c, 0.90 * s, 1.48 * s, 0.88 * s, 6, PALETTE.leafLight, x + 0.02 * s, y + 2.76 * s, z + 0.04 * s, z + 4.5, 0.62);
}

/** Sculpted golden wheat bed strip (dark soil furrow + peaked golden ridge + organic stalk tufts). */
function addWheatRow(
  c: MeshComposer,
  len: number,
  width: number,
  x: number,
  y: number,
  z: number,
  seed: number,
  alongZ = false,
): void {
  const ry = alongZ ? Math.PI / 2 : 0;
  c.box(len, 0.11, width * 0.92, RURAL.soilFurrow, x, y, z, ry);
  c.gableRoof(len * 0.98, 0.34, width * 0.84, PALETTE.wheatRich, x, y + 0.09, z, ry);
  const tufts = Math.max(4, Math.round(len / 0.78));
  const step = (len - 0.36) / Math.max(1, tufts - 1);
  for (let i = 0; i < tufts; i++) {
    const f = -len * 0.5 + 0.18 + i * step;
    const h = 0.32 + (((i * 7 + seed * 13) % 5) / 4) * 0.18;
    const lat = (((i * 11 + seed * 3) % 3) - 1) * width * 0.15;
    const px = alongZ ? x + lat : x + f;
    const pz = alongZ ? z + f : z + lat;
    const col = (i + seed) % 2 === 0 ? PALETTE.strawGold : RURAL.wheatTip;
    c.cone(width * 0.27, h, 4, col, px, y + 0.18, pz, ((i + seed) * 0.7) % Math.PI);
  }
}

/** Tied golden haybale with twine straps. */
function addHaybale(c: MeshComposer, w: number, h: number, d: number, x: number, y: number, z: number, ry = 0): void {
  c.box(w, h, d, PALETTE.strawGold, x, y, z, ry);
  const cos = Math.cos(ry);
  const sin = Math.sin(ry);
  for (const s of [-0.26, 0.26]) {
    const lx = s * w;
    c.box(0.05, h + 0.02, d + 0.02, PALETTE.timberDark, x + lx * cos, y, z - lx * sin, ry);
  }
}

/** Sculpted blooming cerulean flax row (green stems + twin cerulean wildflower tufts). */
function addFlaxRow(
  c: MeshComposer,
  len: number,
  width: number,
  x: number,
  y: number,
  z: number,
  seed: number,
  alongZ = false,
): void {
  const ry = alongZ ? Math.PI / 2 : 0;
  c.box(len, 0.10, width * 0.90, RURAL.soilFurrow, x, y, z, ry);
  c.gableRoof(len * 0.98, 0.30, width * 0.82, PALETTE.flaxStem, x, y + 0.08, z, ry);
  const blooms = Math.max(5, Math.round(len / 0.64));
  const step = (len - 0.30) / Math.max(1, blooms - 1);
  for (let i = 0; i < blooms; i++) {
    const f = -len * 0.5 + 0.15 + i * step;
    const lat = (((i * 7 + seed * 5) % 5) - 2) * width * 0.13;
    const stemH = 0.22 + (((i * 5 + seed * 11) % 4) / 3) * 0.12;
    const px = alongZ ? x + lat : x + f;
    const pz = alongZ ? z + f : z + lat;
    c.cone(width * 0.18, stemH, 4, PALETTE.flaxStem, px, y + 0.16, pz, i * 0.6);
    const bloomHex = (i + seed) % 2 === 0 ? PALETTE.flaxBlue : RURAL.flaxBloomBright;
    c.cone(width * 0.26, 0.20, 5, bloomHex, px, y + 0.14 + stemH * 0.65, pz, i * 0.9);
  }
}

/** A-frame wooden flax-drying rack draped with blue-gold flax sheaves. */
function addFlaxDryingRack(c: MeshComposer, x: number, y: number, z: number, ry = 0): void {
  const rackLen = 1.56;
  const rackH = 1.12;
  for (const sx of [-rackLen * 0.45, rackLen * 0.45]) {
    const [p1x, p1z] = rotXZ(x, z, sx, -0.22, ry);
    const [p2x, p2z] = rotXZ(x, z, sx, 0.22, ry);
    centeredBox(c, 0.08, rackH, 0.08, PALETTE.timberDark, p1x, y + rackH * 0.48, p1z, 0.32, ry, 0);
    centeredBox(c, 0.08, rackH, 0.08, PALETTE.timberDark, p2x, y + rackH * 0.48, p2z, -0.32, ry, 0);
  }
  c.box(rackLen + 0.14, 0.08, 0.08, PALETTE.timberMid, x, y + rackH - 0.10, z, ry);
  for (let i = -2; i <= 2; i++) {
    const lx = i * 0.29;
    const [a1x, a1z] = rotXZ(x, z, lx, 0.16, ry);
    const [a2x, a2z] = rotXZ(x, z, lx, -0.16, ry);
    centeredBox(c, 0.23, 0.56, 0.10, PALETTE.strawGold, a1x, y + 0.70, a1z, -0.26, ry, 0);
    centeredBox(c, 0.23, 0.56, 0.10, PALETTE.strawGold, a2x, y + 0.70, a2z, 0.26, ry, 0);
    const [b1x, b1z] = rotXZ(x, z, lx, 0.23, ry);
    const [b2x, b2z] = rotXZ(x, z, lx, -0.23, ry);
    centeredBox(c, 0.21, 0.16, 0.11, PALETTE.flaxBlue, b1x, y + 0.46, b1z, -0.26, ry, 0);
    centeredBox(c, 0.21, 0.16, 0.11, PALETTE.flaxBlue, b2x, y + 0.46, b2z, 0.26, ry, 0);
  }
}

/** Open cedar timber drying shelf rack stacked with raw sun-drying alluvial clay loaves. */
function addRawClayLoafRack(c: MeshComposer, x: number, y: number, z: number, ry = 0): void {
  for (const sx of [-0.54, 0.54]) {
    for (const sz of [-0.24, 0.24]) {
      const [wx, wz] = rotXZ(x, z, sx, sz, ry);
      c.box(0.075, 0.94, 0.075, PALETTE.timberDark, wx, y, wz, ry);
    }
  }
  for (const [sy, loafHex] of [
    [0.14, RURAL.clayOchreWarm],
    [0.46, RURAL.claySand],
    [0.78, RURAL.clayOchreWarm],
  ] as const) {
    c.box(1.18, 0.055, 0.56, PALETTE.timberMid, x, y + sy, z, ry);
    for (const lx of [-0.34, 0, 0.34]) {
      const [p1x, p1z] = rotXZ(x, z, lx, -0.13, ry);
      const [p2x, p2z] = rotXZ(x, z, lx, 0.13, ry);
      c.box(0.26, 0.11, 0.19, loafHex, p1x, y + sy + 0.055, p1z, ry);
      c.box(0.26, 0.11, 0.19, RURAL.claySand, p2x, y + sy + 0.055, p2z, ry);
    }
  }
}

/** Round cut timber log lying horizontally with bright pale cut wood-end rings! */
function addCutLog(c: MeshComposer, r: number, len: number, x: number, y: number, z: number, ry = 0): void {
  const cy = y + r;
  centeredCyl(c, r, r, len, 7, PALETTE.timberDark, x, cy, z, 0, ry, Math.PI / 2);
  centeredCyl(c, r * 0.83, r * 0.83, len + 0.03, 7, RURAL.woodCutEnd, x, cy, z, 0, ry, Math.PI / 2);
}

/** Staked 3-row pyramid pile of cut cedar logs with pale wood-end rings. */
function addLogYardPile(c: MeshComposer, x: number, y: number, z: number, len = 2.0, ry = 0): void {
  for (const sx of [-len * 0.44, len * 0.44]) {
    for (const sz of [-0.52, 0.52]) {
      const [wx, wz] = rotXZ(x, z, sx, sz, ry);
      c.box(0.09, 0.84, 0.09, PALETTE.timberDark, wx, y, wz, ry);
    }
  }
  for (let row = 0; row < 3; row++) {
    const count = 3 - row;
    for (let i = 0; i < count; i++) {
      const zOff = (i - (count - 1) * 0.5) * 0.34;
      const [wx, wz] = rotXZ(x, z, 0, zOff, ry);
      addCutLog(c, 0.165, len, wx, y + row * 0.28, wz, ry);
    }
  }
}

/**
 * Recessed stone-coped irrigation/retting water basin with strict vertical clearance:
 *   - Recessed stone basin floor (`floorH = max(0.05, h - 0.14)`)
 *   - 4 non-overlapping stone perimeter walls & travertine coping caps (zero corner Z-fighting!)
 *   - Turquoise water top strictly `>= 0.08u–0.10u` ABOVE the basin floor & recessed `0.08u` BELOW the coping rim!
 */
function addStoneWaterBasin(
  c: MeshComposer,
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  h = 0.34,
  copingHex: number = RURAL.travertine,
): void {
  const rim = Math.min(0.16, w * 0.22, d * 0.22);
  const innerW = Math.max(0.14, w - rim * 2);
  const innerD = Math.max(0.14, d - rim * 2);
  const floorH = Math.max(0.05, h - 0.14);
  const wallTopY = y + h - 0.02;
  const wallH = Math.max(0.08, wallTopY - (y + floorH));

  // Recessed dark-stone basin floor (well below water surface -> zero Z-fighting at any altitude!)
  c.box(w, floorH, d, PALETTE.stoneDark, x, y, z);

  // 4 non-overlapping perimeter basin walls
  c.box(w, wallH, rim, PALETTE.stoneMid, x, y + floorH, z - (d * 0.5 - rim * 0.5));
  c.box(w, wallH, rim, PALETTE.stoneMid, x, y + floorH, z + (d * 0.5 - rim * 0.5));
  c.box(rim, wallH, innerD, PALETTE.stoneMid, x - (w * 0.5 - rim * 0.5), y + floorH, z);
  c.box(rim, wallH, innerD, PALETTE.stoneMid, x + (w * 0.5 - rim * 0.5), y + floorH, z);

  // 4 non-overlapping dressed coping caps (top at y + h + 0.04, zero corner face overlap!)
  const capW = rim + 0.03;
  c.box(w + 0.06, 0.06, capW, copingHex, x, wallTopY, z - (d * 0.5 - rim * 0.5 + 0.015));
  c.box(w + 0.06, 0.06, capW, copingHex, x, wallTopY, z + (d * 0.5 - rim * 0.5 + 0.015));
  c.box(capW, 0.06, Math.max(0.08, innerD - 0.01), copingHex, x - (w * 0.5 - rim * 0.5 + 0.015), wallTopY, z);
  c.box(capW, 0.06, Math.max(0.08, innerD - 0.01), copingHex, x + (w * 0.5 - rim * 0.5 + 0.015), wallTopY, z);

  // Clean turquoise water surface strictly `>= 0.08u–0.10u` above basin floor and recessed `0.08u` below coping top
  const waterBotY = y + floorH + 0.02;
  const waterTopY = y + h - 0.04;
  const waterH = Math.max(0.07, waterTopY - waterBotY);
  c.box(Math.max(0.10, innerW - 0.025), waterH, Math.max(0.10, innerD - 0.025), RURAL.turquoiseWater, x, waterBotY, z);
}

/** Recessed overhead timber water launder flume (`>= 0.07u` water clearance above timber bed, zero Z-fighting). */
function addRecessedTimberFlume(
  c: MeshComposer,
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
): void {
  const side = Math.min(0.07, w * 0.18);
  c.box(w, 0.08, d, PALETTE.timberDark, x, y, z);
  c.box(side, 0.18, d, PALETTE.timberDark, x - (w * 0.5 - side * 0.5), y + 0.08, z);
  c.box(side, 0.18, d, PALETTE.timberDark, x + (w * 0.5 - side * 0.5), y + 0.08, z);
  c.box(Math.max(0.12, w - side * 2 - 0.02), 0.10, Math.max(0.12, d - 0.04), RURAL.turquoiseWater, x, y + 0.10, z);
}

/** Cylindrical timber-or-brass-banded stone granary silo crowned by an agent-tinted conical roof. */
function addGranarySilo(
  body: MeshComposer,
  roof: MeshComposer,
  x: number,
  y: number,
  z: number,
  r: number,
  shaftH: number,
  roofH: number,
  opts: {
    brassBands?: boolean;
    lapisFrieze?: boolean;
    finial?: boolean;
  } = {},
): void {
  const baseH = 0.52;
  body.cyl(r * 1.08, r * 1.18, baseH, 10, PALETTE.stoneDark, x, y, z);
  body.cyl(r * 0.96, r * 1.02, shaftH, 10, PALETTE.plasterWarm, x, y + baseH, z);
  const bandCol = opts.brassBands ? PALETTE.brass : PALETTE.timberDark;
  const nBands = shaftH > 3.2 ? 4 : 3;
  for (let i = 1; i <= nBands; i++) {
    const by = y + baseH + (i / (nBands + 0.4)) * shaftH;
    body.cyl(r * 1.045, r * 1.045, 0.12, 10, bandCol, x, by, z);
  }
  const topY = y + baseH + shaftH;
  if (opts.lapisFrieze) {
    body.cyl(r * 1.03, r * 1.03, 0.28, 10, RURAL.lapisDeep, x, topY - 0.34, z);
  }
  body.cyl(r * 1.12, r * 1.02, 0.12, 10, RURAL.travertine, x, topY - 0.06, z);
  archedDoorway(body, x, y + baseH, z + r * 0.96, 0.50, 0.84, "+z", {
    frameColor: PALETTE.timberDark,
    doorColor: PALETTE.windowDark,
    step: false,
  });
  roof.cone(r * 1.26, roofH, 10, PALETTE.whiteRoofBase, x, topY + 0.04, z);
  if (opts.finial !== false) {
    body.cyl(0.045, 0.07, 0.36, 6, PALETTE.brass, x, topY + roofH + 0.02, z);
    octa(body, 0.10, RURAL.brassBright, x, topY + roofH + 0.40, z, 0.9, 1.3, 0.9);
  }
}

/** Recessed dark arched/lancet castle window with dressed limestone sill & optional brass mullions (ZERO yellow daytime glass!). */
function addDarkCastleWindow(
  b: MeshComposer,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  facing: FaceDir,
  opts: {
    mullions?: boolean;
    frameHex?: number;
    archCap?: boolean;
  } = {},
): void {
  const ry = facing === "+z" ? 0 : facing === "-z" ? Math.PI : facing === "+x" ? Math.PI * 0.5 : -Math.PI * 0.5;
  const frameHex = opts.frameHex ?? PALETTE.stoneLight;
  const put = (bw: number, bh: number, bd: number, col: number, lx: number, ly: number, lz: number) => {
    const [wx, wz] = rotXZ(x, z, lx, lz, ry);
    b.box(bw, bh, bd, col, wx, y + ly, wz, ry);
  };
  // Deep recessed obsidian-dark window glass (`PALETTE.windowDark` — NEVER yellow!)
  put(w, h, 0.08, PALETTE.windowDark, 0, 0, 0.03);
  // Carved limestone sill & crown lintel/arch hood
  put(w + 0.26, 0.12, 0.22, frameHex, 0, -0.12, 0.09);
  put(w + 0.28, 0.13, 0.22, frameHex, 0, h, 0.09);
  // Flanking stone jambs
  put(0.11, h + 0.04, 0.13, frameHex, -(w * 0.5 + 0.05), -0.02, 0.05);
  put(0.11, h + 0.04, 0.13, frameHex, w * 0.5 + 0.05, -0.02, 0.05);
  if (opts.archCap) {
    const [ax, az] = rotXZ(x, z, 0, 0.08, ry);
    centeredCyl(b, w * 0.46, w * 0.46, 0.08, 6, PALETTE.windowDark, ax, y + h * 0.94, az, Math.PI * 0.5, ry, 0);
  }
  if (opts.mullions) {
    put(0.06, h - 0.04, 0.11, PALETTE.brass, 0, 0.02, 0.065);
    put(w - 0.06, 0.065, 0.15, RURAL.bronzeDark, 0, h * 0.52, 0.095);
  }
}

/** Articulated limestone/travertine-framed recessed dark clerestory window on an octagonal drum face at azimuth `faceA`. */
function addOctagonalDrumWindow(
  b: MeshComposer,
  faceA: number,
  faceRadius: number,
  y: number,
  w: number,
  h: number,
  frameHex: number = RURAL.travertine,
): void {
  const ry = -faceA + Math.PI * 0.5;
  const ca = Math.cos(faceA);
  const sa = Math.sin(faceA);
  const tx = -sa;
  const tz = ca;
  const put = (bw: number, bh: number, bd: number, col: number, along: number, dy: number, radialOff: number) => {
    const rPos = faceRadius + radialOff;
    b.box(bw, bh, bd, col, ca * rPos + tx * along, y + dy, sa * rPos + tz * along, ry);
  };
  put(w, h, 0.12, PALETTE.windowDark, 0, 0, 0.02);
  put(w + 0.20, 0.10, 0.17, frameHex, 0, -0.06, 0.05);
  put(w + 0.22, 0.11, 0.17, frameHex, 0, h - 0.01, 0.05);
  put(0.10, h + 0.04, 0.14, frameHex, -(w * 0.5 + 0.05), -0.02, 0.04);
  put(0.10, h + 0.04, 0.14, frameHex, w * 0.5 + 0.05, -0.02, 0.04);
  put(0.07, h - 0.04, 0.16, RURAL.bronzeDark, 0, 0.02, 0.085);
}

/** Smooth 4-segment ellipsoid-hugging geodesic brass meridian dome ribs (eliminates kinked 2-segment dome bars!). */
function addGeodesicDomeRibs(
  b: MeshComposer,
  cx: number,
  domeBaseY: number,
  cz: number,
  domeRadius: number,
  scaleY: number,
  ribCount: number,
  ribDepth: number,
  ribWidth: number,
  proud: number,
  thetas: readonly number[],
  phaseOffset = 0,
): void {
  for (let i = 0; i < ribCount; i++) {
    const a = (i / ribCount) * Math.PI * 2 + phaseOffset;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    for (let k = 0; k < thetas.length - 1; k++) {
      const th0 = thetas[k]!;
      const th1 = thetas[k + 1]!;
      const s0 = Math.sin(th0);
      const c0 = Math.cos(th0);
      const n0Len = Math.hypot(scaleY * s0, c0) || 1;
      const r0 = domeRadius * s0 + proud * ((scaleY * s0) / n0Len);
      const y0 = domeBaseY + domeRadius * scaleY * c0 + proud * (c0 / n0Len);

      const s1 = Math.sin(th1);
      const c1 = Math.cos(th1);
      const n1Len = Math.hypot(scaleY * s1, c1) || 1;
      const r1 = domeRadius * s1 + proud * ((scaleY * s1) / n1Len);
      const y1 = domeBaseY + domeRadius * scaleY * c1 + proud * (c1 / n1Len);

      const rMid = (r0 + r1) * 0.5;
      const yMid = (y0 + y1) * 0.5;
      const segLen = Math.hypot(r0 - r1, y1 - y0) + ribDepth * 0.42;
      const tiltZ = Math.atan2(r0 - r1, y1 - y0);
      centeredBox(b, ribDepth, segLen, ribWidth, RURAL.brassBright, cx + ca * rMid, yMid, cz + sa * rMid, 0, -a, tiltZ);
    }
  }
}

/** Sculpted multi-tuft botanical hanging-garden bed for Castle & Royal Terrace parapets (zero flat green boxes!). */
function addCastleGardenBed(b: MeshComposer, w: number, d: number, x: number, y: number, z: number, bright = false): void {
  sculptedHedgeStrip(b, x, y, z, w, d, 0.54, {
    curb: true,
    curbColor: PALETTE.stoneLight,
    bright,
    maxTufts: Math.max(2, Math.min(5, Math.round(Math.max(w, d) / 1.1))),
  });
}

/** Animated bobbing clay hoist bucket sub-assembly (`mode: "bobY"`). */
function buildClayHoistBucketAnim(
  pivot: readonly [number, number, number],
  ropeLen = 1.78,
  brassBands = false,
): AnimatedSubPart {
  const anim = new MeshComposer();
  const bandCol = brassBands ? PALETTE.brass : PALETTE.iron;
  anim.cyl(0.040, 0.040, ropeLen, 5, PALETTE.clothCream, 0, 0.10, 0);
  anim.box(0.66, 0.06, 0.07, bandCol, 0, 0.08, 0);
  anim.box(0.06, 0.26, 0.06, bandCol, -0.31, -0.14, 0);
  anim.box(0.06, 0.26, 0.06, bandCol, 0.31, -0.14, 0);
  anim.cyl(0.36, 0.28, 0.50, 8, PALETTE.timberMid, 0, -0.49, 0);
  anim.cyl(0.38, 0.38, 0.065, 8, bandCol, 0, -0.18, 0);
  anim.cyl(0.31, 0.31, 0.06, 8, bandCol, 0, -0.40, 0);
  anim.dodeca(0.28, RURAL.clayOchreWarm, 0, 0.02, 0, 1.0, 0.62, 1.0);
  return {
    geometry: anim.build(),
    pivot,
    mode: "bobY",
  };
}

// ================================================================================
// 1. FARMS (L4 → L10) — Lush Grounded Mediterranean Grain Estates (NEVER Skinny Towers!)
// ================================================================================

/** Farm L4: Stone-Walled Manor Farm — 2-story half-timbered harvest barn, taller granary silo, arched canal bridge & wheat terraces. */
function buildFarmL4(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  // Warm arable soil estate base + stone-coped turquoise irrigation canal along South (+Z)
  b.box(7.5, 0.08, 7.5, PALETTE.soilDark, 0, 0, 0);
  addStoneWaterBasin(b, 0, 0.06, 3.16, 7.26, 0.78, 0.26, PALETTE.stoneLight);
  // Arched dressed-stone footbridge spanning the irrigation canal
  b.box(1.36, 0.10, 1.12, PALETTE.stoneLight, -0.60, 0.34, 3.16);
  b.box(0.11, 0.18, 1.16, PALETTE.stoneMid, -1.24, 0.36, 3.16);
  b.box(0.11, 0.18, 1.16, PALETTE.stoneMid, 0.04, 0.36, 3.16);

  // Dressed limestone dry-stone estate walls (North & West) + split-rail East fence
  addDryStoneWall(b, -3.62, -3.62, 3.62, -3.62, 0.06, 0.48, 0.24);
  addDryStoneWall(b, -3.62, -3.62, -3.62, 2.66, 0.06, 0.46, 0.24);
  addSplitRailFence(b, 3.62, -3.48, 3.62, 2.68, 0.06, 6);

  // Lush golden wheat beds along foreground & raised center terrace
  addWheatRow(b, 6.4, 0.68, 0.0, 0.08, 0.28, 1);
  addWheatRow(b, 6.4, 0.68, 0.0, 0.08, 1.14, 2);
  addWheatRow(b, 6.4, 0.68, 0.0, 0.08, 2.00, 3);

  // NW: 2-Story Half-Timbered Farmhouse & Harvest Barn (stone lower floor + plastered timber loft!)
  b.plinth(3.55, 2.75, 0.28, PALETTE.stoneLight, -1.78, 0.06, -1.96);
  timberFramedBox(b, 3.24, 2.52, 2.44, -1.78, 0.34, -1.96, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.18,
    lowerColor: PALETTE.stoneMid,
    midBeamY: 1.24,
    quoins: true,
  });
  archedDoorway(b, -2.32, 0.34, -0.74, 0.84, 1.06, "+z", { frameColor: PALETTE.timberDark });
  framedWindow(b, -0.96, 0.66, -0.74, 0.54, 0.56, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterGreen });
  framedWindow(b, -2.42, 1.82, -0.74, 0.48, 0.52, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterGreen });
  framedWindow(b, -1.16, 1.82, -0.74, 0.48, 0.52, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterGreen });
  // Loft hoist beam projecting proudly beneath front gable
  b.box(0.14, 0.14, 0.72, PALETTE.timberDark, -1.78, 2.66, -0.58);
  addKneeBrace(b, -1.78, 2.66, -0.74, 0, 1, 0.26, 0.065);
  overhangingGableRoof(b, r, 3.28, 2.86, 2.48, 1.38, -1.78, -1.96, 0, { wallColor: PALETTE.plasterCream });
  corbelledChimney(b, -2.86, 2.90, -2.56, 0.44, 1.65, PALETTE.brickWarm);

  // NE: Taller Timber-Banded Stone Granary Silo (top ~5.25u)
  addGranarySilo(b, r, 2.18, 0.06, -1.96, 1.16, 2.88, 1.46, { finial: true });

  // Courtyard storytelling: stacked haybales, grain sacks, olive tree & stone trough
  addHaybale(b, 0.82, 0.46, 0.50, 0.34, 0.08, -1.62, 0.12);
  addHaybale(b, 0.76, 0.44, 0.48, 0.34, 0.54, -1.62, -0.14);
  flourSack(b, 0.36, 0.08, -0.78, 1.05);
  flourSack(b, 0.82, 0.08, -0.74, 0.98);
  addStoneWaterBasin(b, 2.38, 0.08, -0.46, 1.18, 0.58, 0.32, PALETTE.stoneLight);
  cypressTree(b, 0.26, 0.08, -2.88, 2.2, true);

  return finalizeClassicBundle("farmL4", b, r, { width: 7.8, depth: 7.8, height: 5.5 });
}

/** Farm L5: Windmill Grain Estate — charming octagonal stone windmill with animated spinning lattice sails + tiled harvest barn & wheat terraces. */
function buildFarmL5(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  b.box(7.7, 0.08, 7.7, PALETTE.soilDark, 0, 0, 0);
  addStoneWaterBasin(b, 0, 0.06, 3.24, 7.46, 0.80, 0.28, RURAL.travertine);
  b.box(1.42, 0.10, 1.16, PALETTE.stoneLight, -0.85, 0.35, 3.24);
  addDryStoneWall(b, -3.74, -3.74, 3.74, -3.74, 0.06, 0.50, 0.24);
  addDryStoneWall(b, -3.74, -3.74, -3.74, 2.74, 0.06, 0.48, 0.24);
  addDryStoneWall(b, 3.74, -3.74, 3.74, 2.74, 0.06, 0.48, 0.24);

  // Two-tier golden wheat beds
  addWheatRow(b, 6.6, 0.66, 0.0, 0.08, 0.48, 1);
  addWheatRow(b, 6.6, 0.66, 0.0, 0.08, 1.32, 2);
  addWheatRow(b, 6.6, 0.66, 0.0, 0.08, 2.16, 3);

  // NW: Cozy 2-story Stone & Plaster Harvest Barn with overhanging hipped tiled roof + cedar pergola
  b.plinth(3.62, 2.86, 0.28, PALETTE.stoneLight, -1.78, 0.06, -1.92);
  timberFramedBox(b, 3.30, 2.58, 2.56, -1.78, 0.34, -1.92, {
    wallColor: PALETTE.plasterWarm,
    lowerStoneH: 1.20,
    midBeamY: 1.26,
    quoins: true,
  });
  archedDoorway(b, -2.36, 0.34, -0.64, 0.88, 1.08, "+z");
  framedWindow(b, -1.02, 0.68, -0.64, 0.54, 0.56, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterGreen });
  framedWindow(b, -2.38, 1.86, -0.64, 0.48, 0.52, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterGreen });
  framedWindow(b, -1.10, 1.86, -0.64, 0.48, 0.52, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterGreen });
  hippedRoofWithEaves(b, r, 3.34, 2.92, 2.60, 1.32, -1.78, -1.92, { overhang: 0.42 });
  corbelledChimney(b, -2.92, 3.00, -2.55, 0.46, 1.68, PALETTE.brickWarm);
  cedarPergola(b, -1.78, 0.08, -0.18, 2.45, 0.92, 1.18, true);

  // NE: Sculpted Octagonal Stone Grist Windmill Tower (`y = 0.08..6.04`) + Spinning Canvas Lattice Sails!
  const { axleY, axleZ } = buildWindmillTower(b, r, 2.02, 0.08, -1.82, {
    rBase: 1.36,
    rMid: 1.06,
    rTop: 0.86,
    baseH: 1.48,
    shaftH: 2.38,
    capH: 1.34,
    finial: true,
  });
  const animated = buildWindmillSails(1.62, [2.02, axleY, axleZ]);

  // Yard storytelling: harvest haystacks, flour sacks, crates & cypress
  addHaybale(b, 0.84, 0.46, 0.50, 0.22, 0.08, -1.52, 0.14);
  addHaybale(b, 0.78, 0.44, 0.48, 0.22, 0.54, -1.52, -0.12);
  flourSack(b, 0.48, 0.08, -0.58, 1.1);
  flourSack(b, 0.94, 0.08, -0.54, 1.0);
  woodenCrate(b, 0.14, 0.08, -2.55, 0.54, 0.18);
  cypressTree(b, 0.18, 0.08, -3.12, 2.5, true);

  return finalizeClassicBundle("farmL5", b, r, { width: 8.0, depth: 8.0, height: 6.4 }, animated);
}

/** Farm L6: Irrigated Waterwheel & Granary Estate — stone mill-race driving an animated wooden waterwheel, 2-story millhouse barn & silo. */
function buildFarmL6(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  b.box(7.7, 0.08, 7.7, PALETTE.soilDark, 0, 0, 0);
  addDryStoneWall(b, -3.74, -3.74, 3.74, -3.74, 0.06, 0.52, 0.24);
  addDryStoneWall(b, -3.74, -3.74, -3.74, 3.68, 0.06, 0.50, 0.24);
  addDryStoneWall(b, 3.74, -3.74, 3.74, 3.68, 0.06, 0.50, 0.24);

  // Broad Stone Mill-Race Canal along South + X-aligned stone wheel basin sized cleanly for the spinning waterwheel!
  addStoneWaterBasin(b, 0, 0.06, 3.22, 7.46, 0.88, 0.30, RURAL.travertine);
  addStoneWaterBasin(b, 0.72, 0.06, 0.38, 2.08, 1.30, 0.28, PALETTE.stoneLight);
  b.box(1.38, 0.10, 1.24, PALETTE.stoneLight, -1.45, 0.38, 3.22);

  // Split lush terraced golden wheat plots (West & SE)
  addWheatRow(b, 3.0, 0.64, -1.96, 0.08, 0.72, 1);
  addWheatRow(b, 3.0, 0.64, -1.96, 0.08, 1.52, 2);
  addWheatRow(b, 3.0, 0.64, -1.96, 0.08, 2.30, 3);
  addWheatRow(b, 2.3, 0.64, 2.26, 0.08, 1.56, 4);
  addWheatRow(b, 2.3, 0.64, 2.26, 0.08, 2.32, 5);

  // NW-Center: 2-Story Dressed-Stone & Plaster Water-Millhouse Barn with overhanging gable roof + stone sluice chute
  b.plinth(3.85, 2.95, 0.32, PALETTE.stoneLight, -1.55, 0.06, -1.88);
  timberFramedBox(b, 3.54, 2.95, 2.64, -1.55, 0.38, -1.88, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.38,
    midBeamY: 1.44,
    quoins: true,
  });
  archedDoorway(b, -2.28, 0.38, -0.56, 0.92, 1.14, "+z");
  framedWindow(b, -0.86, 0.76, -0.56, 0.56, 0.58, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterGreen });
  framedWindow(b, -2.30, 2.12, -0.56, 0.52, 0.56, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterGreen });
  framedWindow(b, -0.86, 2.12, -0.56, 0.52, 0.56, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterGreen });
  overhangingGableRoof(b, r, 3.60, 3.33, 2.68, 1.56, -1.55, -1.88, 0, { wallColor: PALETTE.plasterCream });
  corbelledChimney(b, -2.84, 3.40, -2.62, 0.48, 1.75, PALETTE.brickWarm);

  // Recessed timber elevated mill-race flume & stone bearing pier behind the wheel basin (zero wall/rim clipping!)
  b.box(0.42, 1.66, 0.42, PALETTE.stoneMid, 0.72, 0.08, -1.78);
  b.box(0.32, 1.02, 0.32, PALETTE.stoneDark, 0.72, 0.08, -0.44);
  b.box(0.24, 0.24, 0.76, PALETTE.timberDark, 0.72, 0.88, -0.10);
  addRecessedTimberFlume(b, 0.72, 1.72, -0.96, 0.44, 1.72);
  const animated = buildAnimatedWaterwheel(0.74, [0.72, 0.98, 0.38]);

  // NE: Tall Brass-Banded Stone Granary Silo (peaks at ~6.45u)
  addGranarySilo(b, r, 2.34, 0.06, -1.88, 1.20, 3.55, 1.64, { brassBands: true, finial: true });

  // Courtyard storytelling: stacked haybales, grain sacks, olive trees
  addHaybale(b, 0.86, 0.48, 0.52, 2.38, 0.08, -0.22, 0.10);
  flourSack(b, 1.58, 0.08, -0.35, 1.1);
  flourSack(b, 1.98, 0.08, -0.18, 1.0);
  addRichBroadleaf(b, -3.10, 0.08, 0.16, 0.62);
  cypressTree(b, 3.24, 0.08, 2.46, 2.4, true);

  return finalizeClassicBundle("farmL6", b, r, { width: 8.0, depth: 8.0, height: 6.7 }, animated);
}

/** Farm L7: Grand Terraced Granary Villa — L-shaped 2-story Mediterranean villa barn, colonnaded porch, tall Windmill Granary Tower & wheat terraces. */
function buildFarmL7(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  b.box(7.9, 0.08, 7.9, PALETTE.soilDark, 0, 0, 0);
  addDryStoneWall(b, -3.84, -3.84, 3.84, -3.84, 0.06, 0.54, 0.26);
  addDryStoneWall(b, -3.84, -3.84, -3.84, 3.74, 0.06, 0.52, 0.24);
  addDryStoneWall(b, 3.84, -3.84, 3.84, 3.74, 0.06, 0.52, 0.24);

  // Dressed travertine irrigation canal + arched stone footbridge
  addStoneWaterBasin(b, 0, 0.06, 3.30, 7.62, 0.84, 0.30, RURAL.travertine);
  b.box(1.52, 0.12, 1.24, PALETTE.stoneLight, 0.0, 0.38, 3.30);

  // Raised terraced golden wheat plots along South & West foreground
  b.box(7.16, 0.16, 2.28, PALETTE.stoneMid, 0, 0.06, 1.62);
  b.box(6.92, 0.10, 2.04, PALETTE.soilDark, 0, 0.14, 1.62);
  addWheatRow(b, 6.45, 0.64, 0.0, 0.22, 1.10, 1);
  addWheatRow(b, 6.45, 0.64, 0.0, 0.22, 1.98, 2);
  addWheatRow(b, 3.10, 0.64, -1.96, 0.08, -0.08, 3);

  // NW: Grand 2-Story Limestone & Cream-Plaster Granary Villa with open ground-floor arched threshing loggia!
  b.plinth(4.05, 3.05, 0.34, PALETTE.stoneLight, -1.65, 0.06, -1.98);
  timberFramedBox(b, 3.74, 3.25, 2.74, -1.65, 0.40, -1.98, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.48,
    midBeamY: 1.54,
    quoins: true,
  });
  // Colonnaded front porch overhang along +Z face
  for (const cx of [-3.12, -1.65, -0.18]) {
    classicalColumn(b, cx, 0.40, -0.34, 0.14, 1.42);
  }
  b.box(3.38, 0.12, 0.56, PALETTE.timberDark, -1.65, 1.82, -0.48);
  archedDoorway(b, -2.35, 0.40, -0.61, 0.88, 1.18, "+z");
  framedWindow(b, -0.88, 0.78, -0.61, 0.56, 0.58, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterGreen });
  for (const wx of [-2.75, -1.65, -0.55]) {
    framedWindow(b, wx, 2.30, -0.61, 0.50, 0.58, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterGreen });
  }
  hippedRoofWithEaves(b, r, 3.80, 3.65, 2.80, 1.56, -1.65, -1.98, { overhang: 0.46 });
  corbelledChimney(b, -3.02, 3.70, -2.68, 0.50, 1.85, PALETTE.brickWarm);

  // NE: Tall Brass-Trimmed Octagonal Stone Windmill Granary Tower (`~7.15u`!) + Animated Lattice Sails!
  const { axleY, axleZ } = buildWindmillTower(b, r, 2.18, 0.08, -1.86, {
    rBase: 1.46,
    rMid: 1.14,
    rTop: 0.92,
    baseH: 1.72,
    shaftH: 2.95,
    capH: 1.54,
    finial: true,
  });
  // Subtle burnished-brass cornice band honoring High-Guild craft
  b.cyl(1.18, 1.18, 0.14, 8, PALETTE.brass, 2.18, 4.52, -1.86, 0, Math.PI / 8);
  const animated = buildWindmillSails(1.66, [2.18, axleY, axleZ]);

  // Courtyard harvest storytelling: haybales, grain sacks, cypresses & stone water basin
  addHaybale(b, 0.86, 0.48, 0.52, 0.58, 0.08, -0.18, 0.15);
  addHaybale(b, 0.80, 0.44, 0.48, 0.58, 0.56, -0.18, -0.18);
  flourSack(b, 1.48, 0.08, -0.08, 1.12);
  flourSack(b, 1.94, 0.08, 0.04, 1.05);
  cypressTree(b, 3.28, 0.08, -0.18, 2.7, true);
  cypressTree(b, -3.32, 0.08, 0.12, 2.5, true);

  return finalizeClassicBundle("farmL7", b, r, { width: 8.2, depth: 8.2, height: 7.4 }, animated);
}

/** Farm L8: Twin-Silo Imperial Agrarian Estate — 2-story agrarian manor + twin bridged stone silos + spinning windmill & aqueduct irrigation channel. */
function buildFarmL8(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  b.box(7.9, 0.08, 7.9, PALETTE.soilDark, 0, 0, 0);
  addDryStoneWall(b, -3.86, -3.86, 3.86, -3.86, 0.06, 0.56, 0.26);
  addDryStoneWall(b, -3.86, -3.86, -3.86, 3.76, 0.06, 0.54, 0.26);
  addDryStoneWall(b, 3.86, -3.86, 3.86, 3.76, 0.06, 0.54, 0.26);

  // Stone-coped irrigation canal & raised arched stone feeder aqueduct on West wall!
  addStoneWaterBasin(b, 0, 0.06, 3.30, 7.66, 0.86, 0.30, RURAL.travertine);
  b.box(1.56, 0.12, 1.24, RURAL.travertine, -0.35, 0.38, 3.30);
  // Elevated West feeder aqueduct channel (2 arches running from z = -0.2 to +2.8!)
  for (const az of [0.25, 1.65, 2.95]) {
    b.box(0.46, 1.56, 0.46, PALETTE.stoneLight, -3.44, 0.08, az);
  }
  addRomanArch(b, 1.15, 0.52, 0.72, 0.42, PALETTE.stoneLight, -3.44, 0.92, 0.95, Math.PI / 2, 5);
  addRomanArch(b, 1.15, 0.52, 0.72, 0.42, PALETTE.stoneLight, -3.44, 0.92, 2.30, Math.PI / 2, 5);
  b.box(0.46, 0.09, 2.86, PALETTE.stoneDark, -3.44, 1.56, 1.60);
  b.box(0.08, 0.16, 2.86, PALETTE.stoneLight, -3.63, 1.65, 1.60);
  b.box(0.08, 0.16, 2.86, PALETTE.stoneLight, -3.25, 1.65, 1.60);
  b.box(0.28, 0.09, 2.80, RURAL.turquoiseWater, -3.44, 1.67, 1.60);

  // Two-tier stepped golden wheat terraces
  b.box(6.42, 0.18, 2.32, PALETTE.stoneMid, 0.36, 0.06, 1.62);
  b.box(6.18, 0.10, 2.08, PALETTE.soilDark, 0.36, 0.16, 1.62);
  addWheatRow(b, 5.75, 0.64, 0.36, 0.25, 1.12, 1);
  addWheatRow(b, 5.75, 0.64, 0.36, 0.25, 1.98, 2);

  // NW: 2.5-Story Agrarian Manor Barn with tiled hipped roof, stone arches, shuttered windows & brass-banded granary silo!
  b.plinth(3.85, 3.05, 0.36, PALETTE.stoneLight, -1.78, 0.06, -1.96);
  timberFramedBox(b, 3.54, 3.55, 2.74, -1.78, 0.42, -1.96, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.56,
    midBeamY: 1.62,
    quoins: true,
  });
  archedDoorway(b, -2.42, 0.42, -0.59, 0.90, 1.20, "+z");
  framedWindow(b, -1.04, 0.80, -0.59, 0.56, 0.58, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterGreen });
  for (const wx of [-2.72, -1.78, -0.84]) {
    framedWindow(b, wx, 2.42, -0.59, 0.50, 0.62, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterGreen });
  }
  // Subtle lapis-and-brass frieze below overhanging eaves
  b.box(3.62, 0.22, 2.82, RURAL.lapisDeep, -1.78, 3.68, -1.96);
  hippedRoofWithEaves(b, r, 3.62, 3.97, 2.82, 1.66, -1.78, -1.96, { overhang: 0.48 });
  corbelledChimney(b, -3.05, 4.00, -2.68, 0.52, 2.05, PALETTE.brickWarm);

  // Center-South Granary Silo linked cleanly to the NE Windmill Tower by a covered elevated timber grain bridge!
  addGranarySilo(b, r, 0.40, 0.06, -2.58, 0.94, 3.62, 1.38, { brassBands: true, lapisFrieze: true });
  b.box(1.52, 0.68, 0.68, PALETTE.timberMid, 1.22, 3.12, -2.18);
  r.gableRoof(1.60, 0.36, 0.86, PALETTE.whiteRoofBase, 1.22, 3.80, -2.18);

  // NE: Grand Octagonal Stone Windmill Granary Tower (`~7.75u`!) + Animated Sails!
  const { axleY, axleZ } = buildWindmillTower(b, r, 2.18, 0.08, -1.78, {
    rBase: 1.44,
    rMid: 1.16,
    rTop: 0.92,
    baseH: 1.88,
    shaftH: 3.25,
    capH: 1.62,
    finial: true,
  });
  b.cyl(1.20, 1.20, 0.16, 8, PALETTE.brass, 2.18, 5.02, -1.78, 0, Math.PI / 8);
  const animated = buildWindmillSails(1.62, [2.18, axleY, axleZ]);

  // Courtyard storytelling: haybales, sacks, cypresses & olive tree
  addHaybale(b, 0.88, 0.48, 0.52, -1.72, 0.08, -0.06, 0.08);
  addHaybale(b, 0.82, 0.44, 0.48, -1.72, 0.56, -0.06, -0.10);
  flourSack(b, -0.45, 0.08, -0.22, 1.15);
  flourSack(b, 0.04, 0.08, -0.14, 1.05);
  addRichBroadleaf(b, 2.86, 0.08, 0.02, 0.58);
  cypressTree(b, -3.32, 0.08, -0.22, 2.8, true);

  return finalizeClassicBundle("farmL8", b, r, { width: 8.2, depth: 8.2, height: 8.0 }, animated);
}

/** Farm L9: Royal Hanging-Terrace Grain Hall — 3-story terraced harvest villa, arched stone arcade, stepped garden terraces & animated waterwheel! */
function buildFarmL9(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  b.box(8.1, 0.08, 8.1, PALETTE.soilDark, 0, 0, 0);
  addDryStoneWall(b, -3.96, -3.96, 3.96, -3.96, 0.06, 0.58, 0.26);
  addDryStoneWall(b, -3.96, -3.96, -3.96, 3.86, 0.06, 0.56, 0.26);
  addDryStoneWall(b, 3.96, -3.96, 3.96, 3.86, 0.06, 0.56, 0.26);

  // Broad Turquoise Mill-Race Canal + X-aligned Wheel Basin + Stepped Wheat Terraces
  addStoneWaterBasin(b, 0, 0.06, 3.38, 7.82, 0.92, 0.32, RURAL.travertine);
  b.box(1.64, 0.12, 1.32, RURAL.travertine, -1.35, 0.42, 3.38);
  addStoneWaterBasin(b, 0.78, 0.06, 0.42, 2.22, 1.38, 0.30, RURAL.travertine);

  addWheatRow(b, 3.35, 0.64, -1.96, 0.08, 0.62, 1);
  addWheatRow(b, 3.35, 0.64, -1.96, 0.08, 1.46, 2);
  addWheatRow(b, 3.35, 0.64, -1.96, 0.08, 2.30, 3);
  addWheatRow(b, 2.35, 0.64, 2.42, 0.08, 1.56, 4);
  addWheatRow(b, 2.35, 0.64, 2.42, 0.08, 2.34, 5);

  // NW: Grand 3-Story Stepped Mediterranean Harvest Villa with ground colonnaded porch + upper terrace wheat-garden deck!
  b.plinth(4.15, 3.25, 0.38, PALETTE.stoneLight, -1.68, 0.06, -1.96);
  // Lower 2 stories (`y = 0.44..3.72`)
  timberFramedBox(b, 3.84, 3.28, 2.94, -1.68, 0.44, -1.96, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.58,
    midBeamY: 1.64,
    quoins: true,
  });
  // Ground colonnade gallery along +Z
  for (const cx of [-3.22, -2.18, -1.14, -0.12]) {
    classicalColumn(b, cx, 0.44, -0.22, 0.14, 1.54);
  }
  b.box(3.56, 0.14, 0.58, PALETTE.stoneLight, -1.68, 1.98, -0.34);
  archedDoorway(b, -1.68, 0.44, -0.49, 0.96, 1.26, "+z");
  for (const wx of [-2.86, -1.68, -0.50]) {
    framedWindow(b, wx, 2.42, -0.49, 0.52, 0.62, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterGreen });
  }
  // Stepped terrace ledge with sculpted multi-tuft hanging-garden parapet planter + recessed 3rd-story harvest loft!
  b.box(4.06, 0.22, 3.16, RURAL.travertine, -1.68, 3.68, -1.96);
  sculptedHedgeStrip(b, -1.68, 3.90, -0.56, 3.68, 0.36, 0.34, {
    curb: true,
    curbColor: RURAL.travertine,
    blossoms: true,
    maxTufts: 6,
  });
  timberFramedBox(b, 2.96, 1.88, 2.18, -1.68, 3.90, -2.26, {
    wallColor: PALETTE.plasterWarm,
    quoins: true,
  });
  b.box(3.04, 0.22, 2.26, RURAL.lapisDeep, -1.68, 5.52, -2.26);
  framedWindow(b, -2.32, 4.48, -1.17, 0.48, 0.58, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  framedWindow(b, -1.04, 4.48, -1.17, 0.48, 0.58, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  hippedRoofWithEaves(b, r, 3.04, 5.78, 2.26, 1.52, -1.68, -2.26, { overhang: 0.48 });
  corbelledChimney(b, -2.86, 5.82, -2.88, 0.52, 1.96, PALETTE.brickWarm);

  // Elevated stone flume & Animated Brass-Hubbed Overshot Waterwheel (`spinZ`) seated cleanly inside X-aligned basin!
  b.box(0.46, 1.82, 0.46, PALETTE.stoneLight, 0.78, 0.08, -1.86);
  b.box(0.34, 1.10, 0.34, PALETTE.stoneDark, 0.78, 0.08, -0.44);
  b.box(0.24, 0.24, 0.80, PALETTE.timberDark, 0.78, 0.96, -0.06);
  addRecessedTimberFlume(b, 0.78, 1.88, -0.96, 0.48, 1.86);
  const animated = buildAnimatedWaterwheel(0.80, [0.78, 1.06, 0.42]);

  // NE: Grand Brass-Banded & Lapis-Frieze Domed Octagonal Grain Silo (`~8.20u`!)
  addGranarySilo(b, r, 2.48, 0.06, -1.88, 1.32, 4.68, 2.18, { brassBands: true, lapisFrieze: true, finial: true });

  // Cypresses, olive planters, haybales & flour sacks
  addHaybale(b, 0.88, 0.48, 0.52, 2.48, 0.08, -0.14, 0.12);
  flourSack(b, 1.64, 0.08, -0.28, 1.15);
  cypressTree(b, 3.44, 0.08, 2.52, 2.8, true);
  cypressTree(b, -3.44, 0.08, 2.52, 2.7, true);

  return finalizeClassicBundle("farmL9", b, r, { width: 8.4, depth: 8.4, height: 8.5 }, animated);
}

/** Farm L10: Apex Sovereign Harvest Conservatory & Mill — U-shaped 3-story grain villa, tall lapis-frieze windmill, granary silo & lush stepped wheat terraces! */
function buildFarmL10(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  b.box(8.1, 0.08, 8.1, PALETTE.soilDark, 0, 0, 0);
  addDryStoneWall(b, -3.98, -3.98, 3.98, -3.98, 0.06, 0.60, 0.26);
  addDryStoneWall(b, -3.98, -3.98, -3.98, 3.88, 0.06, 0.58, 0.26);
  addDryStoneWall(b, 3.98, -3.98, 3.98, 3.88, 0.06, 0.58, 0.26);

  // Grand Stone-Coped Turquoise Irrigation Canal + Arched Travertine Bridge
  addStoneWaterBasin(b, 0, 0.06, 3.38, 7.86, 0.90, 0.32, RURAL.travertine);
  b.box(1.72, 0.14, 1.34, RURAL.travertine, -0.42, 0.42, 3.38);
  b.box(0.12, 0.22, 1.36, PALETTE.stoneLight, -1.24, 0.44, 3.38);
  b.box(0.12, 0.22, 1.36, PALETTE.stoneLight, 0.40, 0.44, 3.38);

  // Raised 2-tier golden harvest wheat beds across foreground
  b.box(7.32, 0.20, 2.36, PALETTE.stoneLight, 0, 0.06, 1.62);
  b.box(7.04, 0.12, 2.10, PALETTE.soilDark, 0, 0.16, 1.62);
  addWheatRow(b, 6.56, 0.64, 0.0, 0.26, 1.12, 1);
  addWheatRow(b, 6.56, 0.64, 0.0, 0.26, 2.00, 2);
  addWheatRow(b, 3.12, 0.64, -2.06, 0.08, -0.02, 3);

  // NW: Grand 3-Story Sovereign Harvest Villa (limestone + cream plaster + arched colonnade + tiled hipped roof + lantern cupola!)
  b.plinth(3.96, 3.22, 0.40, PALETTE.stoneLight, -1.90, 0.06, -2.02);
  timberFramedBox(b, 3.70, 3.42, 2.90, -1.90, 0.46, -2.02, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.64,
    midBeamY: 1.70,
    quoins: true,
  });
  for (const cx of [-3.38, -2.40, -1.40, -0.42]) {
    classicalColumn(b, cx, 0.46, -0.28, 0.14, 1.58);
  }
  b.box(3.46, 0.14, 0.58, RURAL.travertine, -1.90, 2.04, -0.40);
  archedDoorway(b, -1.90, 0.46, -0.57, 0.96, 1.28, "+z", { frameColor: RURAL.travertine });
  for (const wx of [-3.04, -1.90, -0.76]) {
    framedWindow(b, wx, 2.48, -0.57, 0.52, 0.62, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterGreen });
  }
  // Upper stepped conservatory-loft pavilion with sculpted multi-tuft terrace greenery & overhanging tiled hipped roof
  b.box(3.94, 0.22, 3.12, RURAL.travertine, -1.90, 3.84, -2.02);
  sculptedHedgeStrip(b, -1.90, 4.06, -0.64, 3.58, 0.36, 0.34, {
    curb: true,
    curbColor: RURAL.travertine,
    blossoms: true,
    maxTufts: 6,
  });
  timberFramedBox(b, 2.86, 1.98, 2.14, -1.90, 4.06, -2.30, { wallColor: PALETTE.plasterCream, quoins: true });
  b.box(2.96, 0.24, 2.24, RURAL.lapisDeep, -1.90, 5.76, -2.30);
  b.box(3.02, 0.08, 2.30, PALETTE.brass, -1.90, 5.98, -2.30);
  framedWindow(b, -2.52, 4.66, -1.23, 0.50, 0.62, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  framedWindow(b, -1.28, 4.66, -1.23, 0.50, 0.62, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  hippedRoofWithEaves(b, r, 2.98, 6.06, 2.24, 1.48, -1.90, -2.30, { overhang: 0.46 });
  // Small sunlit timber-and-brass cupola skylight atop villa ridge (`y = 7.52..8.42`)
  b.cyl(0.46, 0.52, 0.48, 8, PALETTE.stoneLight, -1.90, 7.50, -2.30);
  r.cone(0.62, 0.52, 8, PALETTE.whiteRoofBase, -1.90, 7.96, -2.30);
  b.cyl(0.04, 0.06, 0.30, 6, RURAL.brassBright, -1.90, 8.46, -2.30);

  // Center-North Companion Stone & Brass Granary Silo
  addGranarySilo(b, r, 0.42, 0.06, -2.66, 0.88, 3.85, 1.42, { brassBands: true, lapisFrieze: true });

  // NE: Majestic Dressed-Stone & Lapis-Frieze Sovereign Windmill Tower (`~8.85u`!) + Animated Lattice Sails!
  const { axleY, axleZ } = buildWindmillTower(b, r, 2.22, 0.08, -1.76, {
    rBase: 1.46,
    rMid: 1.16,
    rTop: 0.92,
    baseH: 2.08,
    shaftH: 3.88,
    capH: 1.76,
    finial: true,
  });
  b.cyl(1.22, 1.22, 0.28, 8, RURAL.lapisDeep, 2.22, 5.60, -1.76, 0, Math.PI / 8);
  b.cyl(1.26, 1.26, 0.12, 8, RURAL.brassBright, 2.22, 5.88, -1.76, 0, Math.PI / 8);
  const animated = buildWindmillSails(1.60, [2.22, axleY, axleZ]);

  // Courtyard storytelling: haystacks, flour sacks, olive tree & framing cypresses
  addHaybale(b, 0.88, 0.48, 0.52, 0.54, 0.08, -0.04, 0.14);
  addHaybale(b, 0.80, 0.44, 0.48, 0.54, 0.56, -0.04, -0.14);
  flourSack(b, 1.44, 0.08, 0.02, 1.15);
  flourSack(b, 1.92, 0.08, 0.10, 1.05);
  cypressTree(b, -3.48, 0.08, 0.24, 2.9, true);
  cypressTree(b, 3.48, 0.08, 0.24, 2.9, true);

  return finalizeClassicBundle("farmL10", b, r, { width: 8.4, depth: 8.4, height: 9.0 }, animated);
}

// ================================================================================
// 2. FLAX FIELDS (L4 → L10) — Blooming Cerulean Flax Terraces, Turquoise Retting Pools & Linen Halls
// ================================================================================

/** Flax Field L4: Stone-Basin Flax Homestead — 2-story louvered drying barn, expanded turquoise retting pool & covered rack gallery. */
function buildFlaxFieldL4(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  b.box(7.5, 0.08, 7.5, PALETTE.soilDark, 0, 0, 0);
  addDryStoneWall(b, -3.62, -3.62, 3.62, -3.62, 0.06, 0.46, 0.24);
  addDryStoneWall(b, -3.62, -3.62, -3.62, 3.58, 0.06, 0.46, 0.24);
  addSplitRailFence(b, 3.62, -3.48, 3.62, 3.56, 0.06, 5);

  // Raised terraced cerulean-blue flax beds
  b.box(6.92, 0.16, 2.52, PALETTE.stoneMid, 0, 0.06, 2.18);
  b.box(6.66, 0.10, 2.26, PALETTE.soilDark, 0, 0.15, 2.18);
  addFlaxRow(b, 6.20, 0.62, 0.0, 0.24, 1.62, 1);
  addFlaxRow(b, 6.20, 0.62, 0.0, 0.24, 2.48, 2);
  addFlaxRow(b, 3.45, 0.62, -1.62, 0.08, 0.34, 3);
  addFlaxRow(b, 3.45, 0.62, -1.62, 0.08, -0.44, 4);

  // NE: Expanded Travertine-Coped Turquoise Retting Pool with soaking flax sheaves & timber foot-plank
  addStoneWaterBasin(b, 2.08, 0.08, -2.26, 2.74, 1.92, 0.40, RURAL.travertine);
  b.box(0.82, 0.11, 0.28, PALETTE.strawGold, 1.62, 0.45, -2.20, 0.14);
  b.box(0.76, 0.11, 0.26, PALETTE.flaxBlue, 2.48, 0.45, -2.38, -0.14);
  b.box(0.56, 0.07, 2.10, PALETTE.timberLight, 2.08, 0.48, -2.26);

  // NW: 2-Story Louvered Timber-and-Stone Flax Drying Barn
  b.plinth(3.38, 2.68, 0.28, PALETTE.stoneLight, -1.82, 0.06, -2.02);
  timberFramedBox(b, 3.08, 2.66, 2.38, -1.82, 0.34, -2.02, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.18,
    midBeamY: 1.24,
    quoins: true,
  });
  archedDoorway(b, -2.38, 0.34, -0.83, 0.80, 1.06, "+z");
  framedWindow(b, -1.06, 0.68, -0.83, 0.50, 0.52, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  // Upper slatted drying-loft louvers (dark vents with cedar slat louvers — zero bright yellow!)
  for (const lx of [-2.68, -1.82, -0.96]) {
    b.box(0.54, 0.56, 0.10, PALETTE.windowDark, lx, 1.94, -0.81);
    b.box(0.62, 0.06, 0.13, PALETTE.timberDark, lx, 2.50, -0.80);
    b.box(0.48, 0.05, 0.12, PALETTE.timberLight, lx, 2.12, -0.80);
    b.box(0.48, 0.05, 0.12, PALETTE.timberLight, lx, 2.30, -0.80);
  }
  overhangingGableRoof(b, r, 3.14, 3.00, 2.44, 1.42, -1.82, -2.02, 0, { wallColor: PALETTE.plasterCream });

  // East-Center: Covered Open-Air Sheaf-Drying Rack Gallery
  const gx = 2.02;
  const gz = 0.04;
  for (const px of [-1.28, 1.28]) {
    for (const pz of [-0.74, 0.74]) {
      b.box(0.14, 1.66, 0.14, PALETTE.timberDark, gx + px, 0.08, gz + pz);
      addKneeBrace(b, gx + px, 1.68, gz + pz, -Math.sign(px), 0, 0.24, 0.065);
    }
  }
  overhangingGableRoof(b, r, 2.74, 1.72, 1.64, 0.74, gx, gz, 0, { includePediment: false });
  addFlaxDryingRack(b, gx - 0.58, 0.08, gz, Math.PI / 2);
  addFlaxDryingRack(b, gx + 0.58, 0.08, gz, Math.PI / 2);

  woodenCrate(b, 0.18, 0.08, -1.45, 0.52, 0.12);
  woodenCrate(b, 0.18, 0.60, -1.45, 0.46, -0.18);
  cypressTree(b, 0.22, 0.08, -2.92, 2.4, true);

  return finalizeClassicBundle("flaxFieldL4", b, r, { width: 7.8, depth: 7.8, height: 5.0 });
}

/** Flax Field L5: Retting-Canal Flax Estate — twin turquoise retting basins, animated scutching waterwheel & L-shaped linen drying hall. */
function buildFlaxFieldL5(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  b.box(7.7, 0.08, 7.7, PALETTE.soilDark, 0, 0, 0);
  addDryStoneWall(b, -3.74, -3.74, 3.74, -3.74, 0.06, 0.48, 0.24);
  addDryStoneWall(b, -3.74, -3.74, -3.74, 3.66, 0.06, 0.48, 0.24);
  addDryStoneWall(b, 3.74, -3.74, 3.74, 3.66, 0.06, 0.48, 0.24);

  // Foreground raised cerulean-blue flax terrace
  b.box(7.06, 0.16, 2.52, PALETTE.stoneMid, 0, 0.06, 2.22);
  b.box(6.78, 0.10, 2.26, PALETTE.soilDark, 0, 0.15, 2.22);
  addFlaxRow(b, 6.32, 0.62, 0.0, 0.24, 1.66, 1);
  addFlaxRow(b, 6.32, 0.62, 0.0, 0.24, 2.54, 2);
  addFlaxRow(b, 3.25, 0.62, -1.85, 0.08, 0.28, 3);

  // East: Twin Stepped Turquoise Retting Basins connected by a recessed timber sluice turning an Animated Waterwheel in open water!
  addStoneWaterBasin(b, 2.15, 0.08, -2.35, 2.75, 1.88, 0.46, RURAL.travertine);
  addStoneWaterBasin(b, 2.15, 0.08, -0.02, 2.75, 1.56, 0.34, PALETTE.stoneLight);
  b.box(0.76, 0.10, 0.26, PALETTE.flaxBlue, 1.75, 0.46, -2.32, 0.18);
  b.box(0.70, 0.10, 0.24, PALETTE.strawGold, 2.96, 0.35, 0.24, -0.14);
  // Stone bearing pier + recessed overhead timber sluice feeding the wheel cleanly inside open water!
  b.box(0.36, 1.58, 0.36, PALETTE.stoneMid, 1.86, 0.08, -1.16);
  b.box(0.22, 0.22, 0.86, PALETTE.timberDark, 1.86, 0.94, -0.52);
  addRecessedTimberFlume(b, 1.86, 1.78, -0.96, 0.42, 1.52);
  const animated = buildAnimatedWaterwheel(0.74, [1.86, 1.04, -0.02]);

  // NW: 2-Story Stone & Half-Timbered Linen Scutching & Drying Hall with overhanging tiled hipped roof!
  b.plinth(3.72, 2.86, 0.30, PALETTE.stoneLight, -1.68, 0.06, -1.98);
  timberFramedBox(b, 3.40, 3.04, 2.56, -1.68, 0.36, -1.98, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.38,
    midBeamY: 1.44,
    quoins: true,
  });
  archedDoorway(b, -2.36, 0.36, -0.70, 0.84, 1.12, "+z");
  framedWindow(b, -0.96, 0.72, -0.70, 0.54, 0.54, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  // Cantilevered upper flax-drying timber veranda draped with blue & cream linen skeins!
  b.box(3.52, 0.10, 0.44, PALETTE.timberDark, -1.68, 1.96, -0.52);
  for (const [lx, col] of [[-2.68, PALETTE.flaxBlue], [-2.02, PALETTE.clothCream], [-1.34, WS_ACCENT.dyeIndigo], [-0.68, PALETTE.strawGold]] as const) {
    b.box(0.44, 0.62, 0.08, col, lx, 1.38, -0.32);
  }
  framedWindow(b, -2.32, 2.28, -0.70, 0.50, 0.54, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  framedWindow(b, -1.04, 2.28, -0.70, 0.50, 0.54, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  hippedRoofWithEaves(b, r, 3.46, 3.40, 2.62, 1.44, -1.68, -1.98, { overhang: 0.44 });
  corbelledChimney(b, -2.92, 3.46, -2.65, 0.46, 1.62, PALETTE.brickWarm);

  // Foreground A-frame drying rack & crates
  addFlaxDryingRack(b, -1.68, 0.08, -0.18, 0.0);
  woodenCrate(b, -3.02, 0.08, 0.22, 0.50, 0.14);
  cypressTree(b, 3.32, 0.08, -0.92, 2.6, true);

  return finalizeClassicBundle("flaxFieldL5", b, r, { width: 8.0, depth: 8.0, height: 5.7 }, animated);
}

/** Flax Field L6: Colonnaded Linen-Drying Villa — arched stone retting arcade, upper louvered loft, striped awning & cerulean flax terraces. */
function buildFlaxFieldL6(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  b.box(7.7, 0.08, 7.7, PALETTE.soilDark, 0, 0, 0);
  addDryStoneWall(b, -3.76, -3.76, 3.76, -3.76, 0.06, 0.52, 0.24);
  addDryStoneWall(b, -3.76, -3.76, -3.76, 3.68, 0.06, 0.50, 0.24);
  addDryStoneWall(b, 3.76, -3.76, 3.76, 3.68, 0.06, 0.50, 0.24);

  // Stepped cerulean-blue flax beds along South & SW
  b.box(7.12, 0.18, 2.52, PALETTE.stoneLight, 0, 0.06, 2.22);
  b.box(6.84, 0.10, 2.26, PALETTE.soilDark, 0, 0.16, 2.22);
  addFlaxRow(b, 6.38, 0.62, 0.0, 0.25, 1.68, 1);
  addFlaxRow(b, 6.38, 0.62, 0.0, 0.25, 2.56, 2);

  // Grand Center-East Travertine Retting Pool with carved fountain spout pedestal
  addStoneWaterBasin(b, 1.88, 0.08, -0.35, 3.05, 1.98, 0.42, RURAL.travertine);
  b.cyl(0.24, 0.32, 0.88, 8, PALETTE.stoneLight, 1.88, 0.36, -0.35);
  octa(b, 0.18, RURAL.turquoiseWater, 1.88, 1.32, -0.35, 0.9, 1.3, 0.9);
  b.box(0.74, 0.11, 0.26, PALETTE.flaxBlue, 0.98, 0.46, -0.25, 0.16);
  b.box(0.74, 0.11, 0.26, PALETTE.strawGold, 2.74, 0.46, -0.45, -0.18);

  // North-West & North-East L-Shaped 2-Story Linen-Drying Villa!
  b.plinth(6.88, 2.48, 0.32, PALETTE.stoneLight, 0, 0.06, -2.35);
  timberFramedBox(b, 4.18, 3.45, 2.26, -1.32, 0.38, -2.35, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.54,
    midBeamY: 1.60,
    quoins: true,
  });
  // East wing pavilion (lower step for authentic Mediterranean compound massing!)
  timberFramedBox(b, 2.46, 2.52, 2.12, 1.96, 0.38, -2.35, {
    wallColor: PALETTE.plasterWarm,
    lowerStoneH: 1.24,
    quoins: true,
  });
  // Arched stone ground porch & striped shop awning
  archedDoorway(b, -2.18, 0.38, -1.22, 0.88, 1.18, "+z");
  framedWindow(b, -0.68, 0.78, -1.22, 0.58, 0.58, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  stripedAwning(b, r, -0.68, 1.56, -0.78, 1.52, 0.84, 0.38, "+z");
  for (const wx of [-2.68, -1.32, 0.04]) {
    framedWindow(b, wx, 2.40, -1.22, 0.52, 0.62, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  }
  framedWindow(b, 1.96, 1.68, -1.29, 0.56, 0.54, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  // Overhanging pitched gable on main wing + perpendicular hipped roof on east wing!
  overhangingGableRoof(b, r, 4.24, 3.83, 2.34, 1.62, -1.32, -2.35, 0, { wallColor: PALETTE.plasterCream });
  hippedRoofWithEaves(b, r, 2.52, 2.90, 2.18, 1.18, 1.96, -2.35, { overhang: 0.42 });
  corbelledChimney(b, -2.92, 3.88, -2.96, 0.48, 1.88, PALETTE.brickWarm);

  // SW Courtyard: 2 A-frame flax drying racks, stacked crates & cypresses
  addFlaxDryingRack(b, -2.18, 0.08, -0.34, 0.06);
  addFlaxDryingRack(b, -0.42, 0.08, -0.34, -0.05);
  woodenCrate(b, -3.12, 0.08, 0.38, 0.52, 0.2);
  cypressTree(b, -3.32, 0.08, -0.88, 2.7, true);
  cypressTree(b, 3.34, 0.08, -1.10, 2.6, true);

  return finalizeClassicBundle("flaxFieldL6", b, r, { width: 8.0, depth: 8.0, height: 6.3 });
}

/** Flax Field L7: High-Guild Blue-Flax Cloister — L-shaped 2.5-story drying halls, sunken retting courtyard pool, brass ventilator turret & animated pennant! */
function buildFlaxFieldL7(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  b.box(7.9, 0.08, 7.9, PALETTE.soilDark, 0, 0, 0);
  addDryStoneWall(b, -3.86, -3.86, 3.86, -3.86, 0.06, 0.54, 0.26);
  addDryStoneWall(b, -3.86, -3.86, -3.86, 3.76, 0.06, 0.52, 0.24);
  addDryStoneWall(b, 3.86, -3.86, 3.86, 3.76, 0.06, 0.52, 0.24);

  // Lush stepped cerulean-blue flax beds along foreground
  b.box(7.24, 0.20, 2.38, PALETTE.stoneLight, 0, 0.06, 2.34);
  b.box(6.96, 0.12, 2.10, PALETTE.soilDark, 0, 0.16, 2.34);
  addFlaxRow(b, 6.46, 0.62, 0.0, 0.26, 1.82, 1);
  addFlaxRow(b, 6.46, 0.62, 0.0, 0.26, 2.68, 2);

  // Sunken Travertine-Coped Turquoise Courtyard Retting Pool (SE)
  addStoneWaterBasin(b, 1.78, 0.08, -0.02, 3.24, 2.08, 0.44, RURAL.travertine);
  courtyardFountain(b, 1.78, 0.36, -0.02, 0.88);
  b.box(0.76, 0.11, 0.26, PALETTE.flaxBlue, 0.72, 0.48, 0.36, 0.14);
  b.box(0.74, 0.11, 0.26, PALETTE.strawGold, 2.84, 0.48, -0.34, -0.14);

  // North-West Grand 2.5-Story Cloistered Linen Hall with stepped clerestory turret!
  b.plinth(6.98, 2.68, 0.36, PALETTE.stoneLight, 0, 0.06, -2.36);
  timberFramedBox(b, 4.38, 3.78, 2.40, -1.24, 0.42, -2.36, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.62,
    midBeamY: 1.68,
    quoins: true,
  });
  timberFramedBox(b, 2.48, 2.95, 2.28, 2.08, 0.42, -2.36, {
    wallColor: PALETTE.plasterWarm,
    lowerStoneH: 1.42,
    midBeamY: 1.48,
    quoins: true,
  });
  // Ground colonnaded cloister arcade along +Z
  for (const cx of [-3.12, -1.86, -0.60, 0.66]) {
    classicalColumn(b, cx, 0.42, -0.88, 0.14, 1.54);
  }
  b.box(4.24, 0.14, 0.56, RURAL.travertine, -1.24, 1.96, -0.98);
  archedDoorway(b, -1.86, 0.42, -1.16, 0.90, 1.22, "+z");
  for (const wx of [-2.76, -1.24, 0.28]) {
    framedWindow(b, wx, 2.56, -1.16, 0.52, 0.64, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  }
  framedWindow(b, 2.08, 2.06, -1.22, 0.56, 0.58, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  hippedRoofWithEaves(b, r, 4.44, 4.20, 2.48, 1.62, -1.24, -2.36, { overhang: 0.48 });
  overhangingGableRoof(b, r, 2.54, 3.37, 2.34, 1.24, 2.08, -2.36, 0, { wallColor: PALETTE.plasterWarm });

  // Louvered Octagonal Brass-Trimmed Drying Clerestory Turret + Animated Pennant!
  b.cyl(0.68, 0.74, 0.78, 8, PALETTE.plasterCream, -1.24, 5.72, -2.36);
  b.cyl(0.76, 0.76, 0.12, 8, PALETTE.brass, -1.24, 6.42, -2.36);
  r.cone(0.88, 0.72, 8, PALETTE.whiteRoofBase, -1.24, 6.50, -2.36);
  b.cyl(0.045, 0.06, 0.44, 6, RURAL.brassBright, -1.24, 7.18, -2.36);
  const animated = buildRooftopPennant([-1.24, 7.42, -2.36], 0.90);

  // SW Courtyard: draped drying racks, linen crates & cypresses
  addFlaxDryingRack(b, -2.18, 0.08, -0.10, 0.05);
  addFlaxDryingRack(b, -0.58, 0.08, 0.34, -0.08);
  woodenCrate(b, -3.18, 0.08, 0.42, 0.54, 0.15);
  cypressTree(b, -3.42, 0.08, -0.78, 2.8, true);
  cypressTree(b, 3.44, 0.08, -0.82, 2.8, true);

  return finalizeClassicBundle("flaxFieldL7", b, r, { width: 8.2, depth: 8.2, height: 7.8 }, animated);
}

/** Flax Field L8: Terraced Retting-Aqueduct Flax Manor — arched supply aqueduct feeding cascading turquoise basins + animated scutching waterwheel! */
function buildFlaxFieldL8(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  b.box(7.9, 0.08, 7.9, PALETTE.soilDark, 0, 0, 0);
  addDryStoneWall(b, -3.88, -3.88, 3.88, -3.88, 0.06, 0.56, 0.26);
  addDryStoneWall(b, -3.88, -3.88, -3.88, 3.78, 0.06, 0.54, 0.26);
  addDryStoneWall(b, 3.88, -3.88, 3.88, 3.78, 0.06, 0.54, 0.26);

  // Stepped cerulean-blue flowering flax terrace along South
  b.box(7.28, 0.20, 2.38, PALETTE.stoneLight, 0, 0.06, 2.36);
  b.box(7.00, 0.12, 2.12, PALETTE.soilDark, 0, 0.16, 2.36);
  addFlaxRow(b, 6.52, 0.62, 0.0, 0.26, 1.84, 1);
  addFlaxRow(b, 6.52, 0.62, 0.0, 0.26, 2.70, 2);

  // Arched Stone Aqueduct Feeder along East side feeding cascading turquoise retting basins + Animated Waterwheel!
  for (const az of [-2.45, -1.15, 0.15]) {
    b.box(0.48, 1.72, 0.48, PALETTE.stoneLight, 3.44, 0.08, az);
  }
  addRomanArch(b, 1.06, 0.52, 0.74, 0.44, PALETTE.stoneLight, 3.44, 1.04, -1.80, Math.PI / 2, 5);
  addRomanArch(b, 1.06, 0.52, 0.74, 0.44, PALETTE.stoneLight, 3.44, 1.04, -0.50, Math.PI / 2, 5);
  b.box(0.48, 0.09, 2.86, PALETTE.stoneDark, 3.44, 1.72, -1.15);
  b.box(0.08, 0.16, 2.86, PALETTE.stoneLight, 3.24, 1.81, -1.15);
  b.box(0.08, 0.16, 2.86, PALETTE.stoneLight, 3.64, 1.81, -1.15);
  b.box(0.28, 0.09, 2.80, RURAL.turquoiseWater, 3.44, 1.83, -1.15);

  addStoneWaterBasin(b, 1.82, 0.08, 0.02, 2.86, 1.98, 0.44, RURAL.travertine);
  b.box(0.66, 0.10, 0.24, PALETTE.flaxBlue, 2.66, 0.44, 0.44, 0.14);
  b.box(0.66, 0.10, 0.24, PALETTE.strawGold, 2.66, 0.44, -0.34, -0.14);
  // Stone axle bearing pier seated outside back basin rim supporting wheel strictly inside open water!
  b.box(0.34, 1.24, 0.34, PALETTE.stoneMid, 1.46, 0.08, -1.16);
  b.box(0.22, 0.22, 1.06, PALETTE.timberDark, 1.46, 1.08, -0.56);
  const animated = buildAnimatedWaterwheel(0.82, [1.46, 1.18, 0.02]);

  // NW: Grand 3-Story Linen Manor Hall with subtle royal-lapis cornice frieze & stepped clerestory gable roof!
  b.plinth(4.36, 3.16, 0.38, PALETTE.stoneLight, -1.62, 0.06, -2.02);
  timberFramedBox(b, 4.04, 4.08, 2.84, -1.62, 0.44, -2.02, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.66,
    midBeamY: 1.72,
    quoins: true,
  });
  // Cantilevered upper wooden drying veranda draped in rich indigo/cerulean/cream linen!
  b.box(4.14, 0.12, 0.48, PALETTE.timberDark, -1.62, 2.88, -0.44);
  for (const [lx, col] of [[-2.96, WS_ACCENT.dyeIndigo], [-2.12, PALETTE.flaxBlue], [-1.24, PALETTE.clothCream], [-0.38, WS_ACCENT.dyeOchre]] as const) {
    b.box(0.48, 0.68, 0.08, col, lx, 2.22, -0.22);
  }
  archedDoorway(b, -2.38, 0.44, -0.60, 0.90, 1.22, "+z");
  framedWindow(b, -0.86, 0.82, -0.60, 0.56, 0.58, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  for (const wx of [-2.82, -1.62, -0.42]) {
    framedWindow(b, wx, 3.36, -0.60, 0.52, 0.62, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  }
  b.box(4.12, 0.24, 2.92, RURAL.lapisDeep, -1.62, 4.24, -2.02);
  overhangingGableRoof(b, r, 4.14, 4.52, 2.92, 1.78, -1.62, -2.02, 0, { wallColor: PALETTE.plasterCream });
  // Deep-seated louvered drying clerestory ridge (`y = 5.56..7.94`, flush inside roof slope!)
  b.box(1.88, 1.22, 1.04, PALETTE.plasterWarm, -1.62, 5.56, -2.02);
  for (const lx of [-2.12, -1.62, -1.12]) {
    b.box(0.32, 0.42, 0.06, PALETTE.windowDark, lx, 6.26, -1.49);
  }
  r.hipRoof(2.20, 0.76, 1.38, 1.04, 0.42, PALETTE.whiteRoofBase, -1.62, 6.76, -2.02);
  b.cyl(0.04, 0.06, 0.44, 6, RURAL.brassBright, -1.62, 7.50, -2.02);

  // NE Companion Retting Pavilion
  b.plinth(2.24, 2.18, 0.30, PALETTE.stoneLight, 1.84, 0.06, -2.28);
  timberFramedBox(b, 1.98, 2.48, 1.92, 1.84, 0.36, -2.28, { wallColor: PALETTE.plasterWarm, lowerStoneH: 1.18 });
  hippedRoofWithEaves(b, r, 2.04, 2.84, 1.98, 1.08, 1.84, -2.28, { overhang: 0.38 });

  addFlaxDryingRack(b, -2.14, 0.08, 0.28, 0.06);
  cypressTree(b, -3.40, 0.08, 0.14, 2.8, true);

  return finalizeClassicBundle("flaxFieldL8", b, r, { width: 8.2, depth: 8.2, height: 8.1 }, animated);
}

/** Flax Field L9: Royal Lapis-Frieze Flax Conservatory — twin hipped drying pavilions, arched stone bridge over turquoise retting pool & animated pennant! */
function buildFlaxFieldL9(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  b.box(8.1, 0.08, 8.1, PALETTE.soilDark, 0, 0, 0);
  addDryStoneWall(b, -3.96, -3.96, 3.96, -3.96, 0.06, 0.58, 0.26);
  addDryStoneWall(b, -3.96, -3.96, -3.96, 3.86, 0.06, 0.56, 0.26);
  addDryStoneWall(b, 3.96, -3.96, 3.96, 3.86, 0.06, 0.56, 0.26);

  // Foreground raised cerulean flax beds + stone-coped courtyard retting lagoon with arched stone bridge!
  b.box(7.42, 0.20, 2.38, PALETTE.stoneLight, 0, 0.06, 2.44);
  b.box(7.14, 0.12, 2.12, PALETTE.soilDark, 0, 0.16, 2.44);
  addFlaxRow(b, 6.64, 0.62, 0.0, 0.26, 1.94, 1);
  addFlaxRow(b, 6.64, 0.62, 0.0, 0.26, 2.78, 2);

  addStoneWaterBasin(b, 0.0, 0.08, 0.12, 5.45, 1.72, 0.42, RURAL.travertine);
  // Charming arched limestone bridge spanning right over the central retting pool
  b.box(1.32, 0.12, 2.02, RURAL.travertine, 0, 0.52, 0.12);
  b.box(0.11, 0.24, 2.04, PALETTE.stoneLight, -0.62, 0.54, 0.12);
  b.box(0.11, 0.24, 2.04, PALETTE.stoneLight, 0.62, 0.54, 0.12);
  b.box(0.84, 0.11, 0.28, PALETTE.flaxBlue, -1.68, 0.46, 0.12, 0.12);
  b.box(0.84, 0.11, 0.28, PALETTE.strawGold, 1.68, 0.46, 0.12, -0.14);

  // Grand Twin-Wing Royal Linen Conservatory & Drying Hall (North)
  b.plinth(7.32, 2.86, 0.40, PALETTE.stoneLight, 0, 0.06, -2.28);
  // Central 3-story Grand Pavilion with royal-lapis & brass frieze
  timberFramedBox(b, 3.68, 4.46, 2.62, 0, 0.46, -2.28, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.72,
    midBeamY: 1.78,
    quoins: true,
  });
  for (const cx of [-1.42, -0.48, 0.48, 1.42]) {
    classicalColumn(b, cx, 0.46, -0.72, 0.14, 1.64);
  }
  b.box(3.56, 0.14, 0.56, RURAL.travertine, 0, 2.10, -0.82);
  archedDoorway(b, 0, 0.46, -0.97, 0.96, 1.28, "+z");
  for (const wx of [-1.18, 0, 1.18]) {
    framedWindow(b, wx, 2.66, -0.97, 0.52, 0.64, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
    framedWindow(b, wx, 3.82, -0.97, 0.48, 0.58, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  }
  b.box(3.78, 0.24, 2.70, RURAL.lapisDeep, 0, 4.62, -2.28);
  b.box(3.84, 0.08, 2.76, PALETTE.brass, 0, 4.86, -2.28);
  hippedRoofWithEaves(b, r, 3.82, 4.94, 2.72, 1.62, 0, -2.28, { overhang: 0.48 });

  // Flanking Symmetrical East & West 2-Story Drying Wings
  for (const sx of [-2.68, 2.68]) {
    timberFramedBox(b, 1.88, 3.12, 2.34, sx, 0.46, -2.28, {
      wallColor: PALETTE.plasterWarm,
      lowerStoneH: 1.48,
      quoins: true,
    });
    framedWindow(b, sx, 2.18, -1.11, 0.54, 0.60, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
    hippedRoofWithEaves(b, r, 1.94, 3.58, 2.40, 1.24, sx, -2.28, { overhang: 0.38 });
  }

  // Octagonal Louvered Brass Drying Lantern Cupola + Animated Guild Pennant (`y = 6.48..8.25`)
  b.cyl(0.72, 0.78, 0.84, 8, PALETTE.plasterCream, 0, 6.46, -2.28);
  b.cyl(0.82, 0.82, 0.12, 8, RURAL.brassBright, 0, 7.26, -2.28);
  r.cone(0.94, 0.72, 8, PALETTE.whiteRoofBase, 0, 7.36, -2.28);
  b.cyl(0.05, 0.07, 0.64, 6, RURAL.brassBright, 0, 8.04, -2.28);
  const animated = buildRooftopPennant([0, 8.32, -2.28], 1.0);

  // Flanking drying racks & guardian cypresses
  addFlaxDryingRack(b, -2.86, 0.08, 0.22, Math.PI / 2);
  addFlaxDryingRack(b, 2.86, 0.08, 0.22, Math.PI / 2);
  cypressTree(b, -3.48, 0.08, -0.78, 2.9, true);
  cypressTree(b, 3.48, 0.08, -0.78, 2.9, true);

  return finalizeClassicBundle("flaxFieldL9", b, r, { width: 8.4, depth: 8.4, height: 8.8 }, animated);
}

/** Flax Field L10: Apex Sovereign Botanical Flax Estate — U-shaped 3-story linen palace, grand retting lagoon, animated waterwheel & tiered blue flax gardens! */
function buildFlaxFieldL10(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  b.box(8.1, 0.08, 8.1, PALETTE.soilDark, 0, 0, 0);
  addDryStoneWall(b, -3.98, -3.98, 3.98, -3.98, 0.06, 0.60, 0.26);
  addDryStoneWall(b, -3.98, -3.98, -3.98, 3.88, 0.06, 0.58, 0.26);
  addDryStoneWall(b, 3.98, -3.98, 3.98, 3.88, 0.06, 0.58, 0.26);

  // Foreground 2-tier blooming cerulean-blue flax terraces
  b.box(7.44, 0.22, 2.42, RURAL.travertine, 0, 0.06, 2.44);
  b.box(7.14, 0.12, 2.12, PALETTE.soilDark, 0, 0.18, 2.44);
  addFlaxRow(b, 6.66, 0.62, 0.0, 0.28, 1.94, 1);
  addFlaxRow(b, 6.66, 0.62, 0.0, 0.28, 2.80, 2);

  // Grand Travertine-Coped Turquoise Retting Lagoon + Bearing Pier + Animated Waterwheel strictly inside open water!
  addStoneWaterBasin(b, 0.28, 0.08, 0.12, 4.92, 1.76, 0.44, RURAL.travertine);
  courtyardFountain(b, 1.56, 0.26, 0.12, 0.92);
  // Floating soaking sheaves placed cleanly in open water well clear of waterwheel spokes & fountain!
  b.box(0.72, 0.10, 0.24, PALETTE.flaxBlue, 0.46, 0.44, 0.48, 0.12);
  b.box(0.72, 0.10, 0.24, PALETTE.strawGold, 2.18, 0.44, -0.26, -0.12);
  // Sturdy stone-and-timber axle bearing pier seated outside back basin rim (`z = -0.96`) supporting the waterwheel!
  b.box(0.36, 1.32, 0.36, PALETTE.stoneLight, -0.94, 0.08, -0.96);
  b.box(0.22, 0.22, 1.00, PALETTE.timberDark, -0.94, 1.15, -0.42);
  const animated = buildAnimatedWaterwheel(0.88, [-0.94, 1.26, 0.12]);

  // Grand 3-Story U-Shaped Sovereign Flax & Linen Hall (North) with lapis-and-brass frieze & octagonal drying lantern!
  b.plinth(7.42, 2.94, 0.42, PALETTE.stoneLight, 0, 0.06, -2.26);
  // Central Sovereign Drying Keep (`y = 0.48..5.52`)
  timberFramedBox(b, 3.86, 5.04, 2.66, 0, 0.48, -2.26, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.78,
    midBeamY: 1.84,
    quoins: true,
  });
  for (const cx of [-1.52, -0.52, 0.52, 1.52]) {
    classicalColumn(b, cx, 0.48, -0.68, 0.14, 1.70);
  }
  b.box(3.74, 0.14, 0.58, RURAL.travertine, 0, 2.18, -0.78);
  archedDoorway(b, 0, 0.48, -0.93, 1.00, 1.34, "+z", { frameColor: RURAL.travertine });
  for (const wx of [-1.24, 0, 1.24]) {
    framedWindow(b, wx, 2.74, -0.93, 0.54, 0.66, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
    framedWindow(b, wx, 4.02, -0.93, 0.50, 0.62, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  }
  // Royal Babylonian lapis & gilded brass cornice frieze crowning central hall
  b.box(3.96, 0.28, 2.76, RURAL.lapisDeep, 0, 5.18, -2.26);
  b.box(4.02, 0.10, 2.82, RURAL.brassBright, 0, 5.46, -2.26);
  hippedRoofWithEaves(b, r, 3.98, 5.56, 2.78, 1.68, 0, -2.26, { overhang: 0.50 });

  // Flanking East & West 2.5-Story Stepped Drying Wings with draped linen balconies
  for (const sx of [-2.74, 2.74]) {
    timberFramedBox(b, 1.92, 3.58, 2.42, sx, 0.48, -2.26, {
      wallColor: PALETTE.plasterWarm,
      lowerStoneH: 1.56,
      midBeamY: 1.62,
      quoins: true,
    });
    framedWindow(b, sx, 2.48, -1.05, 0.54, 0.62, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
    b.box(1.98, 0.20, 2.48, RURAL.lapisDeep, sx, 3.82, -2.26);
    hippedRoofWithEaves(b, r, 1.98, 4.06, 2.48, 1.34, sx, -2.26, { overhang: 0.42 });
  }

  // Tall Octagonal Brass-Trimmed Botanical Ventilation Cupola (`y = 7.20..8.82`)
  b.cyl(0.76, 0.84, 0.92, 8, PALETTE.plasterCream, 0, 7.18, -2.26);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    b.box(0.32, 0.54, 0.12, PALETTE.windowDark, Math.sin(a) * 0.78, 7.36, -2.26 + Math.cos(a) * 0.78, a);
  }
  b.cyl(0.88, 0.88, 0.14, 8, RURAL.brassBright, 0, 8.08, -2.26);
  r.cone(1.02, 0.78, 8, PALETTE.whiteRoofBase, 0, 8.20, -2.26);
  b.cyl(0.05, 0.07, 0.36, 6, RURAL.brassBright, 0, 8.94, -2.26);

  // Courtyard storytelling: draped drying racks, stacked linen crates & framing cypresses
  addFlaxDryingRack(b, -2.92, 0.08, 0.24, Math.PI / 2);
  addFlaxDryingRack(b, 3.12, 0.08, 0.24, Math.PI / 2);
  woodenCrate(b, -2.98, 0.08, -0.76, 0.52, 0.15);
  cypressTree(b, -3.50, 0.08, -0.78, 3.0, true);
  cypressTree(b, 3.50, 0.08, -0.78, 3.0, true);

  return finalizeClassicBundle("flaxFieldL10", b, r, { width: 8.4, depth: 8.4, height: 9.4 }, animated);
}

// ================================================================================
// 3. CLAY PITS (L4 → L10) — Stepped Alluvial Quarries, Derricks, Waterwheels & Brick Halls
// ================================================================================

/** Shared stepped alluvial river-clay pit base + seepage lagoon + timber access ramp + limestone rim walls. */
function addClayQuarryBase(
  b: MeshComposer,
  size: number,
  opts: {
    deepen?: number;
    buttresses?: boolean;
    lapisBand?: boolean;
  } = {},
): void {
  const half = size * 0.5;
  const extraH = opts.deepen ?? 0;
  // Warm alluvial river-clay floor (raw earth ochre/sand — NEVER red brick floor!)
  b.box(size, 0.08, size, RURAL.clayAlluvial, 0, 0, 0);

  // Recessed natural seepage lagoon at pit bottom (`0.08u` strict water clearance above silt bed!) + reeds
  b.cyl(1.38, 1.56, 0.03, 10, RURAL.claySiltDark, -1.12, 0.08, 0.56);
  b.cyl(1.12, 1.22, 0.08, 10, RURAL.turquoiseWater, -1.12, 0.11, 0.56);
  b.box(0.84, 0.07, 0.34, PALETTE.timberMid, -0.05, 0.09, 0.64, 0.12);
  for (const [rx, rz, rh] of [[-2.20, 0.80, 0.38], [-2.00, 1.14, 0.32], [-0.46, 1.56, 0.34]] as const) {
    b.cone(0.065, rh, 4, PALETTE.flaxStem, rx, 0.09, rz, rx * 2.1);
  }

  // Stepped 3-tier alluvial excavation banks (North & West)
  const h1 = 0.40 + extraH * 0.4;
  const h2 = 0.42 + extraH * 0.6;
  b.box(size - 0.38, h1, 1.88, RURAL.clayOchreWarm, 0, 0.08, -(half - 1.08));
  b.box(1.84, h1, size - 1.65, RURAL.clayOchreWarm, -(half - 1.06), 0.08, -0.35);
  b.box(size - 0.34, h2, 1.26, RURAL.claySand, 0, 0.08 + h1, -(half - 0.78));
  b.box(1.26, h2, size - 2.25, RURAL.claySand, -(half - 0.78), 0.08 + h1, -0.60);

  const rimY = 0.08 + h1 + h2;
  addDryStoneWall(b, -(half - 0.18), -(half - 0.18), half - 0.18, -(half - 0.18), rimY, 0.40, 0.26);
  addDryStoneWall(b, -(half - 0.18), -(half - 0.18), -(half - 0.18), 1.98, rimY, 0.40, 0.26);

  if (opts.buttresses) {
    for (const lx of [-2.48, -0.84, 0.78]) {
      b.box(0.42, rimY + 0.34, 0.42, PALETTE.stoneLight, lx, 0.08, -(half - 1.72));
      b.box(0.48, 0.10, 0.48, RURAL.travertine, lx, rimY + 0.40, -(half - 1.72));
    }
    for (const lz of [-1.22, 0.22, 1.60]) {
      b.box(0.42, rimY + 0.30, 0.42, PALETTE.stoneLight, -(half - 1.72), 0.08, lz);
      b.box(0.48, 0.10, 0.48, RURAL.travertine, -(half - 1.72), rimY + 0.36, lz);
    }
  }
  if (opts.lapisBand) {
    b.box(size - 0.40, 0.16, 0.30, RURAL.lapisDeep, 0, rimY + 0.20, -(half - 0.18));
    b.box(0.30, 0.16, 5.20, RURAL.lapisDeep, -(half - 0.18), rimY + 0.20, -0.82);
  }

  // Timber shoring plank lagging + plank haulage ramp with cleats descending into quarry floor
  b.box(0.08, 0.24, 2.75, PALETTE.timberMid, -(half - 1.74), 0.22, 0.18);
  b.box(0.08, 0.22, 2.75, PALETTE.timberMid, -(half - 1.74), 0.58, 0.18);
  addWedge(b, 1.12, rimY - 0.08, 2.42, PALETTE.timberLight, -0.34, 0.08, -1.04, Math.PI);
  for (let i = 0; i < 5; i++) {
    const lz = -0.06 - i * 0.48;
    const ly = 0.16 + i * ((rimY - 0.10) / 5);
    b.box(1.16, 0.05, 0.09, PALETTE.timberDark, -0.34, ly, lz);
  }
  // Dug ochre clay heap + SE dry stone brick-loading apron
  b.cyl(0.44, 0.80, 0.32, 7, RURAL.clayOchreWarm, -1.56, 0.08, 1.82);
  b.cone(0.48, 0.28, 6, RURAL.claySiltDark, -1.54, 0.38, 1.80);
  b.box(3.96, 0.10, 2.58, RURAL.stonePaver, 1.54, 0.08, 2.10);
  b.box(4.02, 0.06, 0.10, PALETTE.stoneLight, 1.54, 0.14, 0.82);
}

/** Clay Pit L4: Buttressed Terracotta Quarry — roofed pithead hoist derrick (bobbing bucket) + 2-story washing & molding shed + brick pallets. */
function buildClayPitL4(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  addClayQuarryBase(b, 7.5, { deepen: 0.08, buttresses: true });

  // NW Pithead: Roofed Timber Derrick Hoist Tower with stone footings & animated bobbing clay bucket!
  const hx = -1.32;
  const hz = -1.86;
  for (const sx of [-1.08, 1.08]) {
    b.box(0.42, 0.26, 0.42, PALETTE.stoneLight, hx + sx, 0.90, hz - 0.04);
    b.box(0.38, 0.26, 0.38, PALETTE.stoneMid, hx + sx, 0.90, hz - 0.96);
  }
  centeredBox(b, 0.18, 3.45, 0.18, PALETTE.timberDark, hx - 0.92, 2.66, hz - 0.04, 0, 0, -0.22);
  centeredBox(b, 0.18, 3.45, 0.18, PALETTE.timberDark, hx + 0.92, 2.66, hz - 0.04, 0, 0, 0.22);
  centeredBox(b, 0.15, 3.25, 0.15, PALETTE.timberMid, hx - 0.92, 2.56, hz - 0.90, 0.22, 0, -0.20);
  centeredBox(b, 0.15, 3.25, 0.15, PALETTE.timberMid, hx + 0.92, 2.56, hz - 0.90, 0.22, 0, 0.20);
  b.box(1.98, 0.14, 0.14, PALETTE.timberMid, hx, 2.68, hz - 0.04);
  b.box(1.94, 0.22, 0.98, PALETTE.timberDark, hx, 4.14, hz - 0.34);
  // Charming pitched hoist shelter cap (`roof`) protecting the pulley & windlass (`y = 4.34..5.14`)
  r.gableRoof(2.26, 0.78, 1.38, PALETTE.whiteRoofBase, hx, 4.34, hz - 0.34);
  b.box(2.30, 0.09, 0.11, PALETTE.timberDark, hx, 5.10, hz - 0.34);
  centeredCyl(b, 0.34, 0.34, 0.11, 10, PALETTE.iron, hx, 4.24, hz + 0.36, 0, 0, Math.PI / 2);
  b.cyl(0.042, 0.042, 1.66, 5, PALETTE.clothCream, hx, 2.58, hz + 0.36);
  const animated = buildClayHoistBucketAnim([hx, 1.72, hz + 0.36], 1.78, false);

  // East Terrace: 2-Story Timber-and-Stone Clay-Washing & Molding Barn with overhanging gable roof!
  const sx = 2.12;
  const sz = -1.56;
  b.plinth(2.88, 2.74, 0.32, PALETTE.stoneLight, sx, 0.08, sz);
  timberFramedBox(b, 2.56, 2.62, 2.42, sx, 0.40, sz, {
    wallColor: PALETTE.plasterWarm,
    lowerStoneH: 1.24,
    midBeamY: 1.30,
    quoins: true,
  });
  archedDoorway(b, sx, 0.40, sz + 1.21, 0.86, 1.12, "+z");
  framedWindow(b, sx - 0.62, 1.98, sz + 1.21, 0.48, 0.52, "+z", { shutters: true, shutterColor: PALETTE.timberDark });
  framedWindow(b, sx + 0.62, 1.98, sz + 1.21, 0.48, 0.52, "+z", { shutters: true, shutterColor: PALETTE.timberDark });
  overhangingGableRoof(b, r, 2.64, 3.02, 2.48, 1.34, sx, sz, 0, { wallColor: PALETTE.plasterWarm });
  corbelledChimney(b, sx + 0.94, 3.06, sz - 0.72, 0.46, 1.74, PALETTE.brickWarm);

  // Settling wash trough + raw clay loaf rack + brick pallets + wheelbarrows
  addStoneWaterBasin(b, 2.18, 0.18, 0.36, 1.88, 0.88, 0.36, PALETTE.stoneLight);
  addRawClayLoafRack(b, 0.62, 0.18, 1.34, 0);
  brickPallet(b, 2.32, 0.18, 1.56, 3, 0);
  brickPallet(b, 2.32, 0.18, 2.68, 4, 0);
  brickPallet(b, 0.68, 0.18, 2.68, 3, 0.06);
  wheelbarrow(b, -1.72, 0.08, 2.86, RURAL.clayOchreWarm, 0.44);

  return finalizeClassicBundle("clayPitL4", b, r, { width: 7.8, depth: 7.8, height: 5.7 }, animated);
}

/** Clay Pit L5: Jib-Crane & Brick-Yard Quarry — stone crane pier with animated pivoting jib crane + 2-story clay-pressing barn & drying gallery. */
function buildClayPitL5(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  addClayQuarryBase(b, 7.7, { deepen: 0.16, buttresses: true });

  // NW Rim: Heavy Dressed-Stone Crane Bastion supporting an Animated Pivoting Quarry Jib Crane (`swayY`)!
  const cx = -1.68;
  const cz = -1.96;
  b.box(1.76, 1.34, 1.76, PALETTE.stoneDark, cx, 0.98, cz);
  b.box(1.90, 0.16, 1.90, RURAL.travertine, cx, 2.28, cz);
  b.box(0.28, 1.92, 0.28, PALETTE.timberDark, cx, 2.40, cz);
  const animated = buildJibCraneBoom(2.05, 1.24, 1.88, [cx, 4.30, cz]);

  // East Terrace: 2-Story Half-Timbered Clay-Pressing Barn + Covered Drying Lean-To!
  const sx = 2.08;
  const sz = -1.62;
  b.plinth(3.05, 2.94, 0.34, PALETTE.stoneLight, sx, 0.08, sz);
  timberFramedBox(b, 2.74, 2.98, 2.62, sx, 0.42, sz, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.36,
    midBeamY: 1.42,
    quoins: true,
  });
  archedDoorway(b, sx, 0.42, sz + 1.31, 0.92, 1.18, "+z");
  framedWindow(b, sx - 0.68, 2.18, sz + 1.31, 0.50, 0.54, "+z", { shutters: true, shutterColor: PALETTE.timberDark });
  framedWindow(b, sx + 0.68, 2.18, sz + 1.31, 0.50, 0.54, "+z", { shutters: true, shutterColor: PALETTE.timberDark });
  hippedRoofWithEaves(b, r, 2.82, 3.40, 2.68, 1.42, sx, sz, { overhang: 0.44 });
  corbelledChimney(b, sx + 1.02, 3.46, sz - 0.78, 0.50, 2.15, PALETTE.brickWarm);

  // Clay-washing settling troughs + raw loaf racks + brick pallets + wheelbarrows
  addStoneWaterBasin(b, 2.18, 0.18, 0.34, 2.10, 0.92, 0.38, RURAL.travertine);
  addRawClayLoafRack(b, 0.58, 0.18, 1.34, 0);
  brickPallet(b, 2.38, 0.18, 1.56, 4, 0);
  brickPallet(b, 2.38, 0.18, 2.72, 4, 0);
  brickPallet(b, 0.72, 0.18, 2.72, 3, 0.06);
  wheelbarrow(b, -1.64, 0.08, 2.96, RURAL.clayOchreWarm, 0.40);
  terracottaPot(b, 0.20, 0.18, 2.02, 1.25);

  return finalizeClassicBundle("clayPitL5", b, r, { width: 8.0, depth: 8.0, height: 6.3 }, animated);
}

/** Clay Pit L6: Water-Pumped Terraced Quarry Works — stone drainage flume + animated wooden pumping waterwheel + brick molding hall! */
function buildClayPitL6(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  addClayQuarryBase(b, 7.7, { deepen: 0.20, buttresses: true });

  // Recessed timber drainage flume & stone bearing pier aligned cleanly behind the Animated Pit-Pumping Waterwheel (`spinZ`)!
  b.box(0.48, 1.98, 0.48, PALETTE.stoneLight, -1.52, 0.08, -1.74);
  b.box(0.32, 1.20, 0.32, PALETTE.stoneDark, -1.52, 0.08, -0.66);
  b.box(0.22, 0.22, 0.44, PALETTE.timberDark, -1.52, 1.04, -0.42);
  addRecessedTimberFlume(b, -1.52, 2.04, -0.96, 0.46, 1.62);
  const animated = buildAnimatedWaterwheel(0.92, [-1.52, 1.14, -0.18]);

  // NE: 2-Story Dressed-Stone & Warm Brick Clay-Molding Hall with slender corbelled brick chimney!
  const sx = 1.92;
  const sz = -1.68;
  b.plinth(3.38, 3.04, 0.36, PALETTE.stoneLight, sx, 0.08, sz);
  timberFramedBox(b, 3.06, 3.36, 2.72, sx, 0.44, sz, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.48,
    lowerColor: PALETTE.brickWarm,
    midBeamY: 1.54,
    quoins: true,
  });
  archedDoorway(b, sx - 0.52, 0.44, sz + 1.36, 0.90, 1.20, "+z");
  framedWindow(b, sx + 0.72, 0.82, sz + 1.36, 0.52, 0.56, "+z", { shutters: true, shutterColor: PALETTE.timberDark });
  framedWindow(b, sx - 0.74, 2.38, sz + 1.36, 0.50, 0.58, "+z", { shutters: true, shutterColor: PALETTE.timberDark });
  framedWindow(b, sx + 0.74, 2.38, sz + 1.36, 0.50, 0.58, "+z", { shutters: true, shutterColor: PALETTE.timberDark });
  overhangingGableRoof(b, r, 3.12, 3.80, 2.78, 1.52, sx, sz, 0, { wallColor: PALETTE.plasterCream });
  collaredKilnFlue(b, sx + 1.26, 0.44, sz - 0.94, 5.95, 0.44, 0.24);

  // Open timber raw-brick drying arcade along South-East apron + brick pallets + terracotta pots
  addRawClayLoafRack(b, 0.56, 0.18, 1.38, 0);
  addRawClayLoafRack(b, 2.36, 0.18, 0.32, 0);
  brickPallet(b, 2.38, 0.18, 1.58, 4, 0);
  brickPallet(b, 2.38, 0.18, 2.76, 4, 0);
  brickPallet(b, 0.72, 0.18, 2.76, 3, 0.05);
  wheelbarrow(b, -1.68, 0.08, 2.94, RURAL.clayOchreWarm, 0.38);

  return finalizeClassicBundle("clayPitL6", b, r, { width: 8.0, depth: 8.0, height: 6.8 }, animated);
}

/** Clay Pit L7: High-Guild Masonry Quarry & Winch House — 2-story stone pithead winch tower (bobbing brass-hooped bucket) + clay-washing house! */
function buildClayPitL7(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  addClayQuarryBase(b, 7.9, { deepen: 0.24, buttresses: true });

  // NW Rim: Covered 2-Story Dressed-Stone & Timber Pithead Winch Tower with cantilevered brass-sheave hoist beam!
  const hx = -1.62;
  const hz = -2.14;
  b.box(2.14, 1.88, 2.02, PALETTE.stoneMid, hx, 0.96, hz);
  cornerQuoins(b, 2.14, 1.88, 2.02, hx, 0.96, hz);
  timberFramedBox(b, 2.02, 1.96, 1.90, hx, 2.84, hz, { wallColor: PALETTE.plasterWarm });
  framedWindow(b, hx, 3.48, hz + 0.95, 0.54, 0.56, "+z");
  hippedRoofWithEaves(b, r, 2.12, 4.80, 2.00, 1.24, hx, hz, { overhang: 0.42 });
  // Cantilevered heavy hoist beam & brass pulley projecting cleanly over the quarry pit!
  b.box(0.28, 0.24, 1.65, PALETTE.timberDark, hx, 4.46, hz + 1.38);
  addKneeBrace(b, hx, 4.46, hz + 0.96, 0, 1, 0.52, 0.10);
  centeredCyl(b, 0.34, 0.34, 0.12, 10, RURAL.brassBright, hx, 4.56, hz + 1.96, 0, 0, Math.PI / 2);
  b.cyl(0.042, 0.042, 1.88, 5, PALETTE.clothCream, hx, 2.66, hz + 1.96);
  const animated = buildClayHoistBucketAnim([hx, 1.72, hz + 1.96], 1.86, true);

  // NE: Grand 2.5-Story Brick & Limestone Clay-Washing & Molding Villa with tall tapered brick flue!
  const sx = 1.96;
  const sz = -1.78;
  b.plinth(3.52, 3.16, 0.38, PALETTE.stoneLight, sx, 0.08, sz);
  timberFramedBox(b, 3.22, 3.68, 2.86, sx, 0.46, sz, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.62,
    lowerColor: PALETTE.brickWarm,
    midBeamY: 1.68,
    quoins: true,
  });
  archedDoorway(b, sx - 0.56, 0.46, sz + 1.43, 0.94, 1.24, "+z");
  framedWindow(b, sx + 0.76, 0.86, sz + 1.43, 0.54, 0.58, "+z", { shutters: true, shutterColor: PALETTE.timberDark });
  for (const wx of [sx - 0.96, sx, sx + 0.96]) {
    framedWindow(b, wx, 2.56, sz + 1.43, 0.48, 0.60, "+z", { shutters: true, shutterColor: PALETTE.timberDark });
  }
  hippedRoofWithEaves(b, r, 3.30, 4.14, 2.94, 1.58, sx, sz, { overhang: 0.46 });
  collaredKilnFlue(b, sx + 1.32, 0.46, sz - 0.98, 6.65, 0.48, 0.26);

  // Two-chamber washing basin + brick pallets + terracotta amphorae + wheelbarrows
  addStoneWaterBasin(b, 2.18, 0.18, 0.28, 2.24, 0.94, 0.40, RURAL.travertine);
  addRawClayLoafRack(b, 0.52, 0.18, 1.38, 0);
  brickPallet(b, 2.42, 0.18, 1.62, 4, 0);
  brickPallet(b, 2.42, 0.18, 2.82, 4, 0);
  brickPallet(b, 0.78, 0.18, 2.82, 4, 0.05);
  wheelbarrow(b, -1.78, 0.08, 3.04, RURAL.clayOchreWarm, 0.42);

  return finalizeClassicBundle("clayPitL7", b, r, { width: 8.2, depth: 8.2, height: 7.4 }, animated);
}

/** Clay Pit L8: Twin-Terrace Steam-Assisted Quarry Works — tall stone crane bastion (animated jib crane) + 2.5-story brick drying hall & copper draft flue! */
function buildClayPitL8(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  addClayQuarryBase(b, 7.9, { deepen: 0.28, buttresses: true });

  // NW Rim: Tall Dressed-Stone & Brass Quarry Crane Bastion supporting an Animated Pivoting Jib Crane (`swayY`)!
  const cx = -1.72;
  const cz = -2.02;
  b.box(1.98, 2.24, 1.98, PALETTE.stoneDark, cx, 0.98, cz);
  cornerQuoins(b, 1.98, 2.24, 1.98, cx, 0.98, cz);
  b.box(2.14, 0.18, 2.14, RURAL.travertine, cx, 3.18, cz);
  b.box(2.18, 0.10, 2.18, PALETTE.brass, cx, 3.36, cz);
  b.box(0.30, 2.18, 0.30, PALETTE.timberDark, cx, 3.44, cz);
  const animated = buildJibCraneBoom(2.26, 1.38, 2.24, [cx, 5.58, cz]);

  // NE: Grand 2.5-Story Warm Brick & Limestone Drying Hall with clerestory tiled roof & copper-collared brick flue!
  const sx = 1.92;
  const sz = -1.76;
  b.plinth(3.64, 3.22, 0.40, PALETTE.stoneLight, sx, 0.08, sz);
  timberFramedBox(b, 3.34, 4.02, 2.92, sx, 0.48, sz, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.72,
    lowerColor: PALETTE.brickWarm,
    midBeamY: 1.78,
    quoins: true,
  });
  b.box(3.42, 0.22, 3.00, RURAL.lapisDeep, sx, 4.22, sz);
  archedDoorway(b, sx - 0.56, 0.48, sz + 1.46, 0.96, 1.26, "+z");
  framedWindow(b, sx + 0.78, 0.88, sz + 1.46, 0.56, 0.60, "+z", { shutters: true, shutterColor: PALETTE.timberDark });
  for (const wx of [sx - 1.02, sx, sx + 1.02]) {
    framedWindow(b, wx, 2.74, sz + 1.46, 0.50, 0.62, "+z", { shutters: true, shutterColor: PALETTE.timberDark });
  }
  overhangingGableRoof(b, r, 3.40, 4.50, 2.98, 1.66, sx, sz, 0, { wallColor: PALETTE.plasterCream });
  // Slender tapered brick flue + cleanly anchored riveted copper draft collar!
  collaredKilnFlue(b, sx + 1.36, 0.48, sz - 0.96, 7.25, 0.50, 0.28);
  b.cyl(0.42, 0.42, 0.24, 8, SUMER.copperRiveted, sx + 1.36, 4.20, sz - 0.96, 0, Math.PI / 8);

  // Settling wash basins, raw clay racks, terracotta brick pallets & cypress
  addStoneWaterBasin(b, 2.18, 0.18, 0.30, 2.34, 0.94, 0.42, RURAL.travertine);
  addRawClayLoafRack(b, 0.52, 0.18, 1.42, 0);
  brickPallet(b, 2.46, 0.18, 1.62, 4, 0);
  brickPallet(b, 2.46, 0.18, 2.82, 4, 0);
  brickPallet(b, 0.78, 0.18, 2.82, 4, 0.05);
  wheelbarrow(b, -1.78, 0.08, 3.06, RURAL.clayOchreWarm, 0.38);

  return finalizeClassicBundle("clayPitL8", b, r, { width: 8.2, depth: 8.2, height: 8.0 }, animated);
}

/** Clay Pit L9: Imperial Terracotta Excavation Complex — covered bridge gantry hoist (bobbing bucket) + grand 3-story clay-molding villa & brick yards! */
function buildClayPitL9(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  addClayQuarryBase(b, 8.1, { deepen: 0.32, buttresses: true, lapisBand: true });

  // NW-Center: Arched Dressed-Stone & Timber Bridge Gantry Hoist spanning the pit rim!
  const hx = -1.86;
  const hz = -1.96;
  b.box(0.86, 3.66, 0.86, PALETTE.stoneLight, hx - 1.04, 0.98, hz);
  b.box(0.86, 3.66, 0.86, PALETTE.stoneLight, hx + 1.04, 0.98, hz);
  cornerQuoins(b, 0.86, 3.66, 0.86, hx - 1.04, 0.98, hz);
  cornerQuoins(b, 0.86, 3.66, 0.86, hx + 1.04, 0.98, hz);
  b.box(0.98, 0.12, 0.98, RURAL.travertine, hx - 1.04, 4.54, hz);
  b.box(0.98, 0.12, 0.98, RURAL.travertine, hx + 1.04, 4.54, hz);
  addRomanArch(b, 1.24, 0.62, 0.90, 0.78, PALETTE.stoneLight, hx, 3.74, hz, 0, 6);
  // Covered timber hoist bridge gallery spanning cleanly across the arched piers (`y = 4.64..5.86`)
  timberFramedBox(b, 3.24, 1.22, 1.24, hx, 4.64, hz, { wallColor: PALETTE.plasterWarm });
  framedWindow(b, hx - 0.78, 5.02, hz + 0.62, 0.44, 0.48, "+z", { shutters: true, shutterColor: PALETTE.timberDark });
  framedWindow(b, hx + 0.78, 5.02, hz + 0.62, 0.44, 0.48, "+z", { shutters: true, shutterColor: PALETTE.timberDark });
  overhangingGableRoof(b, r, 3.30, 5.86, 1.30, 0.94, hx, hz, 0, { wallColor: PALETTE.plasterWarm });
  // Brass hoist pulley tucked directly beneath center gantry arch + animated bobbing bucket!
  centeredCyl(b, 0.34, 0.34, 0.14, 10, RURAL.brassBright, hx, 4.46, hz + 0.50, 0, 0, Math.PI / 2);
  b.cyl(0.044, 0.044, 1.88, 5, PALETTE.clothCream, hx, 2.58, hz + 0.50);
  const animated = buildClayHoistBucketAnim([hx, 1.72, hz + 0.50], 1.86, true);

  // NE: Grand 3-Story Arched Terracotta & Cream-Plaster Molding Villa with overhanging hipped tiled roof!
  const sx = 2.02;
  const sz = -1.82;
  b.plinth(3.68, 3.28, 0.42, PALETTE.stoneLight, sx, 0.08, sz);
  timberFramedBox(b, 3.38, 4.62, 2.98, sx, 0.50, sz, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.78,
    lowerColor: PALETTE.brickWarm,
    midBeamY: 1.84,
    quoins: true,
  });
  archedDoorway(b, sx - 0.58, 0.50, sz + 1.49, 0.98, 1.30, "+z", { frameColor: RURAL.travertine });
  framedWindow(b, sx + 0.78, 0.92, sz + 1.49, 0.56, 0.60, "+z", { shutters: true, shutterColor: PALETTE.timberDark });
  for (const wx of [sx - 1.02, sx, sx + 1.02]) {
    framedWindow(b, wx, 2.66, sz + 1.49, 0.50, 0.62, "+z", { shutters: true, shutterColor: PALETTE.timberDark });
    framedWindow(b, wx, 3.88, sz + 1.49, 0.48, 0.58, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  }
  b.box(3.48, 0.26, 3.08, RURAL.lapisDeep, sx, 4.82, sz);
  b.box(3.54, 0.09, 3.14, RURAL.brassBright, sx, 5.06, sz);
  hippedRoofWithEaves(b, r, 3.48, 5.16, 3.08, 1.66, sx, sz, { overhang: 0.48 });
  collaredKilnFlue(b, sx + 1.38, 0.50, sz - 0.98, 7.80, 0.52, 0.28);

  // Double settling basins, raw drying racks, stacked terracotta brick yards & cypresses
  addStoneWaterBasin(b, 2.22, 0.18, 0.34, 2.48, 0.96, 0.42, RURAL.travertine);
  addRawClayLoafRack(b, 0.48, 0.18, 1.46, 0);
  brickPallet(b, 2.52, 0.18, 1.66, 4, 0);
  brickPallet(b, 2.52, 0.18, 2.90, 4, 0);
  brickPallet(b, 0.80, 0.18, 2.90, 4, 0.04);
  wheelbarrow(b, -1.82, 0.08, 3.16, RURAL.clayOchreWarm, 0.40);
  cypressTree(b, -3.52, 0.08, 2.96, 2.7, true);

  return finalizeClassicBundle("clayPitL9", b, r, { width: 8.4, depth: 8.4, height: 8.6 }, animated);
}

/** Clay Pit L10: Apex Sovereign Quarry & Ceramic Works — monumental terraced quarry, grand 3-story quarry master's hall, tall brick flue & brass jib crane! */
function buildClayPitL10(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  addClayQuarryBase(b, 8.1, { deepen: 0.36, buttresses: true, lapisBand: true });

  // NW Rim: Commanding Dressed-Stone & Lapis-Frieze Sovereign Crane Bastion + Animated Pivoting Jib Crane!
  const cx = -1.78;
  const cz = -2.06;
  b.box(2.14, 2.76, 2.14, PALETTE.stoneDark, cx, 1.04, cz);
  cornerQuoins(b, 2.14, 2.76, 2.14, cx, 1.04, cz);
  b.box(2.22, 0.24, 2.22, RURAL.lapisDeep, cx, 3.52, cz);
  b.box(2.30, 0.16, 2.30, RURAL.travertine, cx, 3.76, cz);
  b.box(2.34, 0.10, 2.34, RURAL.brassBright, cx, 3.92, cz);
  b.box(0.32, 2.32, 0.32, PALETTE.timberDark, cx, 4.00, cz);
  const animated = buildJibCraneBoom(2.38, 1.48, 2.48, [cx, 6.28, cz]);

  // NE: Majestic 3-Story Sovereign Quarry Master's Hall (warm brick lower + cream plaster upper + lapis cornice + copper ventilator cupola!)
  const sx = 2.02;
  const sz = -1.82;
  b.plinth(3.74, 3.34, 0.44, PALETTE.stoneLight, sx, 0.08, sz);
  timberFramedBox(b, 3.44, 5.12, 3.04, sx, 0.52, sz, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.84,
    lowerColor: PALETTE.brickWarm,
    midBeamY: 1.90,
    quoins: true,
  });
  for (const colX of [sx - 1.32, sx - 0.44, sx + 0.44, sx + 1.32]) {
    classicalColumn(b, colX, 0.52, sz + 1.82, 0.13, 1.72);
  }
  b.box(3.32, 0.14, 0.58, RURAL.travertine, sx, 2.24, sz + 1.72);
  archedDoorway(b, sx, 0.52, sz + 1.52, 0.98, 1.32, "+z", { frameColor: RURAL.travertine });
  for (const wx of [sx - 1.04, sx, sx + 1.04]) {
    framedWindow(b, wx, 2.86, sz + 1.52, 0.52, 0.64, "+z", { shutters: true, shutterColor: PALETTE.timberDark });
    framedWindow(b, wx, 4.22, sz + 1.52, 0.50, 0.62, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  }
  b.box(3.56, 0.28, 3.16, RURAL.lapisDeep, sx, 5.30, sz);
  b.box(3.62, 0.10, 3.22, RURAL.brassBright, sx, 5.58, sz);
  hippedRoofWithEaves(b, r, 3.56, 5.68, 3.16, 1.72, sx, sz, { overhang: 0.50 });
  // Copper-trimmed octagonal ventilator cupola crowning the Quarry Master's Hall (`y = 7.36..8.72`)
  b.cyl(0.66, 0.72, 0.68, 8, PALETTE.stoneLight, sx, 7.34, sz);
  b.cyl(0.76, 0.76, 0.12, 8, SUMER.copperRiveted, sx, 8.00, sz);
  r.cone(0.86, 0.66, 8, PALETTE.whiteRoofBase, sx, 8.10, sz);
  b.cyl(0.05, 0.07, 0.30, 6, RURAL.brassBright, sx, 8.74, sz);

  // Slender tapered brick drying stack anchored cleanly at NE corner (`y = 0.52..8.78`)
  collaredKilnFlue(b, sx + 1.44, 0.52, sz - 1.06, 8.15, 0.52, 0.28);
  b.cyl(0.44, 0.44, 0.26, 8, SUMER.copperRiveted, sx + 1.44, 4.82, sz - 1.06, 0, Math.PI / 8);

  // Foreground settling pools, raw drying racks, brick yards, amphorae & framing cypresses
  addStoneWaterBasin(b, 2.26, 0.18, 0.42, 2.50, 0.96, 0.44, RURAL.travertine);
  addRawClayLoafRack(b, 0.48, 0.18, 1.48, 0);
  brickPallet(b, 2.54, 0.18, 1.70, 4, 0);
  brickPallet(b, 2.54, 0.18, 2.94, 4, 0);
  brickPallet(b, 0.80, 0.18, 2.94, 4, 0.04);
  terracottaPot(b, -0.42, 0.18, 2.86, 1.35);
  wheelbarrow(b, -1.84, 0.08, 3.18, RURAL.clayOchreWarm, 0.40);
  cypressTree(b, -3.52, 0.08, 3.04, 2.9, true);

  return finalizeClassicBundle("clayPitL10", b, r, { width: 8.4, depth: 8.4, height: 9.1 }, animated);
}

// ================================================================================
// 4. WOODLOTS (L4 → L10) — Lush Cypress & Oak Timber Groves, Stone Sawmills & Log Cranes
// ================================================================================

/** Woodlot L4: Stone-Plinth Sawmill Grove — 2-story half-timbered sawmill, dense backdrop timber grove, dual log piles & animated jib crane! */
function buildWoodlotL4(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  b.box(7.5, 0.08, 7.5, PALETTE.soilDark, 0, 0, 0);
  b.box(5.2, 0.05, 4.2, RURAL.grassBase, -1.0, 0.06, -1.55);
  addDryStoneWall(b, -3.64, -3.64, 3.64, -3.64, 0.06, 0.44, 0.24);
  addDryStoneWall(b, 3.64, -3.64, 3.64, 1.10, 0.06, 0.42, 0.22);

  // Lush backdrop cypress & broadleaf grove + cut stumps with pale rings
  addRichCypress(b, -3.02, 0.08, -2.92, 1.08);
  addRichBroadleaf(b, -1.52, 0.08, -2.32, 0.88);
  addRichCypress(b, 0.18, 0.08, -2.96, 1.02);
  addRichBroadleaf(b, -2.42, 0.08, -0.32, 0.80);
  addRichCypress(b, -3.04, 0.08, 1.56, 0.88);
  for (const [sx, sz] of [[-1.68, 1.08], [-2.32, 2.68]] as const) {
    b.cyl(0.28, 0.38, 0.38, 7, PALETTE.timberDark, sx, 0.08, sz);
    b.cyl(0.24, 0.24, 0.04, 7, RURAL.woodCutEnd, sx, 0.45, sz);
  }

  // East: 2-Story Stone-Plinth & Half-Timbered Sawmill Cabin with overhanging gable roof + saw-trestle!
  const mx = 1.82;
  const mz = -1.16;
  b.plinth(3.26, 2.74, 0.32, PALETTE.stoneLight, mx, 0.06, mz);
  timberFramedBox(b, 2.94, 2.72, 2.42, mx, 0.38, mz, {
    wallColor: PALETTE.plasterWarm,
    lowerStoneH: 1.24,
    midBeamY: 1.30,
    quoins: true,
  });
  archedDoorway(b, mx - 0.56, 0.38, mz + 1.21, 0.84, 1.10, "+z");
  framedWindow(b, mx + 0.68, 0.72, mz + 1.21, 0.50, 0.52, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterGreen });
  framedWindow(b, mx - 0.68, 2.04, mz + 1.21, 0.48, 0.52, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterGreen });
  framedWindow(b, mx + 0.68, 2.04, mz + 1.21, 0.48, 0.52, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterGreen });
  overhangingGableRoof(b, r, 3.00, 3.10, 2.48, 1.44, mx, mz, 0, { wallColor: PALETTE.plasterWarm });
  corbelledChimney(b, mx + 1.06, 3.14, mz - 0.76, 0.46, 1.62, PALETTE.brickWarm);

  // Foreground Open Timber Saw-Bench & Stone-Footed Pivoting Animated Jib Log-Crane (`swayY`)!
  const cx = -0.46;
  const cz = 0.86;
  b.box(1.12, 0.56, 1.12, PALETTE.stoneDark, cx, 0.08, cz);
  b.box(1.20, 0.10, 1.20, RURAL.travertine, cx, 0.62, cz);
  b.box(0.26, 3.12, 0.26, PALETTE.timberDark, cx, 0.68, cz);
  const animated = buildJibCraneBoom(1.92, 1.12, 1.72, [cx, 3.76, cz]);

  // Dual staked cedar log yards & stacked sawn planks
  addLogYardPile(b, -0.58, 0.08, 2.66, 2.08, 0);
  addLogYardPile(b, 2.18, 0.08, 2.38, 2.08, 0);
  lumberStack(b, 2.18, 0.08, 0.92, 1.65, 3, 0.06);

  return finalizeClassicBundle("woodlotL4", b, r, { width: 7.8, depth: 7.8, height: 6.2 }, animated);
}

/** Woodlot L5: Water-Powered Forest Sawmill — turquoise forest mill-stream driving an animated wooden waterwheel + 2-story timber millhouse & grove! */
function buildWoodlotL5(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  b.box(7.7, 0.08, 7.7, PALETTE.soilDark, 0, 0, 0);
  b.box(5.4, 0.05, 4.4, RURAL.grassBase, -1.0, 0.06, -1.55);
  addDryStoneWall(b, -3.74, -3.74, 3.74, -3.74, 0.06, 0.48, 0.24);
  addDryStoneWall(b, 3.74, -3.74, 3.74, 1.45, 0.06, 0.46, 0.24);

  // Dense lush forest grove (3 cypresses + 3 broadleaf oaks) + cut stumps
  addRichCypress(b, -3.08, 0.08, -2.98, 1.02);
  addRichBroadleaf(b, -1.54, 0.08, -2.38, 0.88);
  addRichCypress(b, 0.16, 0.08, -3.02, 0.96);
  addRichBroadleaf(b, -2.48, 0.08, -0.34, 0.84);
  addRichCypress(b, -3.12, 0.08, 1.64, 0.90);
  addRichBroadleaf(b, -1.96, 0.08, 0.68, 0.72);
  for (const [sx, sz] of [[-2.04, 2.74], [-1.72, 1.82]] as const) {
    b.cyl(0.28, 0.38, 0.38, 7, PALETTE.timberDark, sx, 0.08, sz);
    b.cyl(0.24, 0.24, 0.04, 7, RURAL.woodCutEnd, sx, 0.45, sz);
  }

  // Stone-Lined Forest Mill-Stream Canal & X-Aligned Wheel Basin feeding an Animated Overshot Waterwheel (zero clipping!)
  addStoneWaterBasin(b, 2.02, 0.06, 3.16, 3.36, 0.92, 0.30, RURAL.travertine);
  addStoneWaterBasin(b, -0.52, 0.06, 0.66, 2.04, 1.46, 0.30, PALETTE.stoneLight);
  b.box(0.44, 1.68, 0.44, PALETTE.stoneLight, -0.52, 0.08, -1.56);
  b.box(0.34, 1.00, 0.34, PALETTE.stoneDark, -0.52, 0.08, -0.28);
  b.box(0.22, 0.22, 0.84, PALETTE.timberDark, -0.52, 0.86, 0.18);
  addRecessedTimberFlume(b, -0.52, 1.74, -0.56, 0.46, 2.18);
  const animated = buildAnimatedWaterwheel(0.72, [-0.52, 0.96, 0.66]);

  // East: 2-Story Timber-and-Stone Water Sawmill Hall with overhanging hipped tiled roof & open log-sawing deck
  const mx = 2.04;
  const mz = -1.36;
  b.plinth(3.16, 3.04, 0.34, PALETTE.stoneLight, mx, 0.06, mz);
  timberFramedBox(b, 2.86, 3.16, 2.74, mx, 0.40, mz, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.42,
    midBeamY: 1.48,
    quoins: true,
  });
  archedDoorway(b, mx, 0.40, mz + 1.37, 0.90, 1.16, "+z");
  framedWindow(b, mx - 0.72, 2.26, mz + 1.37, 0.50, 0.56, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterGreen });
  framedWindow(b, mx + 0.72, 2.26, mz + 1.37, 0.50, 0.56, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterGreen });
  hippedRoofWithEaves(b, r, 2.94, 3.56, 2.82, 1.48, mx, mz, { overhang: 0.44 });
  corbelledChimney(b, mx + 1.02, 3.62, mz - 0.82, 0.48, 1.88, PALETTE.brickWarm);

  // Stacked cedar log yards & sawn plank stacks
  addLogYardPile(b, -0.72, 0.08, 2.74, 2.15, 0);
  addLogYardPile(b, 2.38, 0.08, 1.78, 1.95, 0);
  lumberStack(b, 2.32, 0.08, 0.62, 1.68, 3, 0);

  return finalizeClassicBundle("woodlotL5", b, r, { width: 8.0, depth: 8.0, height: 6.7 }, animated);
}

/** Woodlot L6: Forester's Lodge & Timber Yard — 2-story half-timbered lodge + covered saw gallery + stone-footed animated jib crane & lush grove! */
function buildWoodlotL6(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  b.box(7.7, 0.08, 7.7, PALETTE.soilDark, 0, 0, 0);
  b.box(5.4, 0.05, 4.6, RURAL.grassBase, -1.0, 0.06, -1.45);
  addDryStoneWall(b, -3.76, -3.76, 3.76, -3.76, 0.06, 0.50, 0.24);
  addDryStoneWall(b, -3.76, -3.76, -3.76, 3.64, 0.06, 0.48, 0.24);
  addDryStoneWall(b, 3.76, -3.76, 3.76, 1.65, 0.06, 0.48, 0.24);

  // Rich forest backdrop (3 tall cypresses + 3 broadleaf oaks) + cut stumps
  addRichCypress(b, -3.10, 0.08, -3.02, 1.06);
  addRichBroadleaf(b, -1.58, 0.08, -2.42, 0.90);
  addRichCypress(b, 0.08, 0.08, -3.04, 1.02);
  addRichBroadleaf(b, -2.54, 0.08, -0.34, 0.86);
  addRichCypress(b, -3.12, 0.08, 1.72, 0.94);
  for (const [sx, sz] of [[-1.78, 1.18], [-2.32, 2.86]] as const) {
    b.cyl(0.28, 0.38, 0.38, 7, PALETTE.timberDark, sx, 0.08, sz);
    b.cyl(0.24, 0.24, 0.04, 7, RURAL.woodCutEnd, sx, 0.45, sz);
  }

  // NE: 2-Story Half-Timbered Forester's Lodge & Timber Hall with cantilevered timber balcony & overhanging gable roof!
  const mx = 1.92;
  const mz = -1.56;
  b.plinth(3.42, 3.04, 0.36, PALETTE.stoneLight, mx, 0.06, mz);
  timberFramedBox(b, 3.12, 3.42, 2.74, mx, 0.42, mz, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.48,
    midBeamY: 1.54,
    quoins: true,
  });
  archedDoorway(b, mx - 0.56, 0.42, mz + 1.37, 0.88, 1.18, "+z");
  framedWindow(b, mx + 0.72, 0.82, mz + 1.37, 0.52, 0.56, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterGreen });
  // Cantilevered cedar timber balcony along upper facade
  b.box(3.24, 0.12, 0.52, PALETTE.timberDark, mx, 2.02, mz + 1.62);
  b.box(3.24, 0.08, 0.08, PALETTE.timberMid, mx, 2.48, mz + 1.84);
  for (const px of [-1.46, -0.48, 0.48, 1.46]) {
    b.box(0.08, 0.46, 0.08, PALETTE.timberDark, mx + px, 2.10, mz + 1.84);
  }
  framedWindow(b, mx - 0.74, 2.42, mz + 1.37, 0.50, 0.58, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterGreen });
  framedWindow(b, mx + 0.74, 2.42, mz + 1.37, 0.50, 0.58, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterGreen });
  overhangingGableRoof(b, r, 3.18, 3.84, 2.80, 1.58, mx, mz, 0, { wallColor: PALETTE.plasterCream });
  corbelledChimney(b, mx + 1.12, 3.88, mz - 0.84, 0.50, 2.05, PALETTE.brickWarm);

  // Center-West: Dressed-Stone Crane Pier + Animated Pivoting Jib Log-Crane (`swayY`)!
  const cx = -0.56;
  const cz = 0.72;
  b.box(1.24, 0.88, 1.24, PALETTE.stoneDark, cx, 0.08, cz);
  b.box(1.34, 0.12, 1.34, RURAL.travertine, cx, 0.94, cz);
  b.box(0.28, 3.55, 0.28, PALETTE.timberDark, cx, 1.02, cz);
  const animated = buildJibCraneBoom(2.08, 1.26, 1.98, [cx, 4.54, cz]);

  // Dual log yards + sawn cedar plank stacks
  addLogYardPile(b, -0.58, 0.08, 2.74, 2.15, 0);
  addLogYardPile(b, 2.24, 0.08, 2.46, 2.12, 0);
  lumberStack(b, 2.16, 0.08, 0.96, 1.75, 4, 0.05);

  return finalizeClassicBundle("woodlotL6", b, r, { width: 8.0, depth: 8.0, height: 7.1 }, animated);
}

/** Woodlot L7: High-Guild Cedar Lumber Mill — dense managed grove, stone mill-race + animated brass-hubbed waterwheel & grand L-shaped timber sawmill! */
function buildWoodlotL7(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  b.box(7.9, 0.08, 7.9, PALETTE.soilDark, 0, 0, 0);
  b.box(5.6, 0.05, 4.6, RURAL.grassBase, -1.0, 0.06, -1.55);
  addDryStoneWall(b, -3.86, -3.86, 3.86, -3.86, 0.06, 0.54, 0.26);
  addDryStoneWall(b, -3.86, -3.86, -3.86, 3.74, 0.06, 0.52, 0.24);
  addDryStoneWall(b, 3.86, -3.86, 3.86, 2.10, 0.06, 0.52, 0.24);

  // Towering managed Mediterranean cypress & broadleaf oak grove
  addRichCypress(b, -3.18, 0.08, -3.08, 1.12);
  addRichBroadleaf(b, -1.62, 0.08, -2.48, 0.94);
  addRichCypress(b, -0.02, 0.08, -3.10, 1.08);
  addRichBroadleaf(b, -2.62, 0.08, -0.34, 0.88);
  addRichCypress(b, -3.22, 0.08, 1.76, 0.98);
  for (const [sx, sz] of [[-2.24, 1.12], [-2.42, 2.94]] as const) {
    b.cyl(0.28, 0.38, 0.38, 7, PALETTE.timberDark, sx, 0.08, sz);
    b.cyl(0.24, 0.24, 0.04, 7, RURAL.woodCutEnd, sx, 0.45, sz);
  }

  // X-Aligned Stone-Coped Mill-Race Pond + Grounded Stone Flume Piers + Animated Overshot Waterwheel (zero clipping!)
  addStoneWaterBasin(b, -0.58, 0.06, 0.62, 2.16, 1.56, 0.34, RURAL.travertine);
  // Solid stone & timber bearing piers anchored firmly outside the rear rim of the water basin
  b.box(0.48, 1.78, 0.48, PALETTE.stoneLight, -0.58, 0.08, -1.68);
  b.box(0.36, 1.06, 0.36, PALETTE.stoneDark, -0.58, 0.08, -0.40);
  b.box(0.24, 0.24, 0.94, PALETTE.timberDark, -0.58, 0.92, 0.12);
  addRecessedTimberFlume(b, -0.58, 1.84, -0.62, 0.48, 2.28);
  const animated = buildAnimatedWaterwheel(0.76, [-0.58, 1.02, 0.62]);

  // NE: Grand 2.5-Story Stone & Heavy-Timber Sawmill Hall with open ground saw-arcade & overhanging hipped roof!
  const mx = 2.02;
  const mz = -1.62;
  b.plinth(3.52, 3.16, 0.38, PALETTE.stoneLight, mx, 0.06, mz);
  timberFramedBox(b, 3.22, 3.84, 2.86, mx, 0.44, mz, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.64,
    midBeamY: 1.70,
    quoins: true,
  });
  for (const cx of [mx - 1.24, mx, mx + 1.24]) {
    classicalColumn(b, cx, 0.44, mz + 1.72, 0.13, 1.56);
  }
  b.box(3.08, 0.14, 0.54, PALETTE.timberDark, mx, 2.00, mz + 1.62);
  archedDoorway(b, mx - 0.54, 0.44, mz + 1.43, 0.90, 1.22, "+z");
  for (const wx of [mx - 0.98, mx, mx + 0.98]) {
    framedWindow(b, wx, 2.66, mz + 1.43, 0.50, 0.60, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterGreen });
  }
  hippedRoofWithEaves(b, r, 3.30, 4.28, 2.94, 1.62, mx, mz, { overhang: 0.48 });
  corbelledChimney(b, mx + 1.18, 4.32, mz - 0.88, 0.52, 2.38, PALETTE.brickWarm);

  // Dual stacked log yards + sawn cedar plank stacks
  addLogYardPile(b, -0.78, 0.08, 2.84, 2.18, 0);
  addLogYardPile(b, 2.34, 0.08, 2.62, 2.14, 0);
  lumberStack(b, 2.28, 0.08, 1.06, 1.82, 4, 0.04);

  return finalizeClassicBundle("woodlotL7", b, r, { width: 8.2, depth: 8.2, height: 7.6 }, animated);
}

/** Woodlot L8: Grand Timberworks & Crane Estate — 3-story timber-and-stone lumber hall, brick boiler stack, tall crane pier & triple log yards! */
function buildWoodlotL8(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  b.box(7.9, 0.08, 7.9, PALETTE.soilDark, 0, 0, 0);
  b.box(5.6, 0.05, 4.4, RURAL.grassBase, -1.0, 0.06, -1.62);
  addDryStoneWall(b, -3.88, -3.88, 3.88, -3.88, 0.06, 0.56, 0.26);
  addDryStoneWall(b, -3.88, -3.88, -3.88, 3.76, 0.06, 0.54, 0.26);
  addDryStoneWall(b, 3.88, -3.88, 3.88, 2.16, 0.06, 0.54, 0.26);

  // Lush towering timber grove + cut stumps
  addRichCypress(b, -3.22, 0.08, -3.10, 1.18);
  addRichBroadleaf(b, -1.66, 0.08, -2.52, 0.96);
  addRichCypress(b, -0.10, 0.08, -3.14, 1.12);
  addRichBroadleaf(b, -2.66, 0.08, -0.36, 0.90);
  addRichCypress(b, -3.22, 0.08, 1.78, 1.02);
  for (const [sx, sz] of [[-1.92, 1.16], [-2.44, 2.98]] as const) {
    b.cyl(0.28, 0.38, 0.38, 7, PALETTE.timberDark, sx, 0.08, sz);
    b.cyl(0.24, 0.24, 0.04, 7, RURAL.woodCutEnd, sx, 0.45, sz);
  }

  // NE: Grand 3-Story Half-Timbered & Dressed-Stone Lumber Hall with overhanging clerestory gable roof & slender brick flue!
  const mx = 1.96;
  const mz = -1.68;
  b.plinth(3.64, 3.24, 0.40, PALETTE.stoneLight, mx, 0.06, mz);
  timberFramedBox(b, 3.34, 4.26, 2.94, mx, 0.46, mz, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.72,
    midBeamY: 1.78,
    quoins: true,
  });
  archedDoorway(b, mx - 0.58, 0.46, mz + 1.47, 0.92, 1.24, "+z");
  framedWindow(b, mx + 0.78, 0.88, mz + 1.47, 0.54, 0.58, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterGreen });
  for (const wx of [mx - 1.02, mx, mx + 1.02]) {
    framedWindow(b, wx, 2.66, mz + 1.47, 0.50, 0.62, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterGreen });
  }
  b.box(3.42, 0.22, 3.02, RURAL.lapisDeep, mx, 4.44, mz);
  overhangingGableRoof(b, r, 3.40, 4.72, 3.00, 1.72, mx, mz, 0, { wallColor: PALETTE.plasterCream });
  // Deep-seated louvered seasoning clerestory dormer (`y = 5.74..7.50`, flush inside roof slope!) + slender copper-collared brick flue
  b.box(1.78, 1.12, 1.02, PALETTE.plasterWarm, mx, 5.74, mz);
  for (const lx of [mx - 0.46, mx, mx + 0.46]) {
    b.box(0.28, 0.38, 0.06, PALETTE.windowDark, lx, 6.40, mz + 0.51);
  }
  r.hipRoof(2.08, 0.64, 1.34, 0.98, 0.40, PALETTE.whiteRoofBase, mx, 6.84, mz);
  collaredKilnFlue(b, mx + 1.38, 0.46, mz - 0.98, 7.35, 0.48, 0.26);
  b.cyl(0.40, 0.40, 0.22, 8, SUMER.copperRiveted, mx + 1.38, 4.30, mz - 0.98, 0, Math.PI / 8);

  // Center-West: Tall Dressed-Stone & Brass Log-Crane Pier + Animated Pivoting Jib Crane (`swayY`)!
  const cx = -0.58;
  const cz = 0.68;
  b.box(1.42, 1.48, 1.42, PALETTE.stoneDark, cx, 0.08, cz);
  cornerQuoins(b, 1.42, 1.48, 1.42, cx, 0.08, cz);
  b.box(1.54, 0.14, 1.54, RURAL.travertine, cx, 1.54, cz);
  b.box(0.30, 3.68, 0.30, PALETTE.timberDark, cx, 1.64, cz);
  const animated = buildJibCraneBoom(2.24, 1.36, 2.26, [cx, 5.28, cz]);

  // Triple log & plank yards
  addLogYardPile(b, -0.78, 0.08, 2.86, 2.20, 0);
  addLogYardPile(b, 2.34, 0.08, 2.66, 2.16, 0);
  lumberStack(b, 2.26, 0.08, 1.04, 1.88, 4, 0.04);

  return finalizeClassicBundle("woodlotL8", b, r, { width: 8.2, depth: 8.2, height: 8.1 }, animated);
}

/** Woodlot L9: Royal Cedar Arboretum & Sawmill Villa — arched stone mill-flume + animated waterwheel + grand 3-story forestry manor & tall cypresses! */
function buildWoodlotL9(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  b.box(8.1, 0.08, 8.1, PALETTE.soilDark, 0, 0, 0);
  b.box(5.8, 0.05, 4.6, RURAL.grassBase, -1.0, 0.06, -1.62);
  addDryStoneWall(b, -3.96, -3.96, 3.96, -3.96, 0.06, 0.58, 0.26);
  addDryStoneWall(b, -3.96, -3.96, -3.96, 3.86, 0.06, 0.56, 0.26);
  addDryStoneWall(b, 3.96, -3.96, 3.96, 2.24, 0.06, 0.56, 0.26);

  // Towering Italian cypress & Mediterranean broadleaf arboretum grove
  addRichCypress(b, -3.26, 0.08, -3.14, 1.24);
  addRichBroadleaf(b, -1.68, 0.08, -2.56, 0.98);
  addRichCypress(b, -0.06, 0.08, -3.18, 1.18);
  addRichBroadleaf(b, -2.68, 0.08, -0.34, 0.92);
  addRichCypress(b, -3.28, 0.08, 1.82, 1.08);
  for (const [sx, sz] of [[-2.28, 1.22], [-2.52, 3.04]] as const) {
    b.cyl(0.28, 0.38, 0.38, 7, PALETTE.timberDark, sx, 0.08, sz);
    b.cyl(0.24, 0.24, 0.04, 7, RURAL.woodCutEnd, sx, 0.45, sz);
  }

  // Arched Stone Mill-Flume feeding X-Aligned turquoise mill-pond & Animated Overshot Waterwheel (zero clipping!)
  addStoneWaterBasin(b, -0.60, 0.06, 0.62, 2.24, 1.62, 0.36, RURAL.travertine);
  for (const az of [-1.76, -0.52]) {
    b.box(0.46, 1.92, 0.46, PALETTE.stoneLight, -0.60, 0.08, az);
  }
  addRomanArch(b, 0.96, 0.46, 0.68, 0.42, PALETTE.stoneLight, -0.60, 1.32, -1.14, Math.PI / 2, 5);
  b.box(0.24, 0.24, 0.98, PALETTE.timberDark, -0.60, 0.98, 0.06);
  addRecessedTimberFlume(b, -0.60, 1.98, -0.64, 0.48, 2.40);
  const animated = buildAnimatedWaterwheel(0.80, [-0.60, 1.08, 0.62]);

  // NE: Grand 3-Story Dressed-Limestone & Cedar Forestry Manor with overhanging tiled hipped roofs & lapis-and-brass frieze!
  const mx = 2.04;
  const mz = -1.72;
  b.plinth(3.72, 3.30, 0.42, PALETTE.stoneLight, mx, 0.06, mz);
  timberFramedBox(b, 3.42, 4.78, 3.00, mx, 0.48, mz, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.80,
    midBeamY: 1.86,
    quoins: true,
  });
  for (const cx of [mx - 1.32, mx - 0.44, mx + 0.44, mx + 1.32]) {
    classicalColumn(b, cx, 0.48, mz + 1.80, 0.14, 1.70);
  }
  b.box(3.32, 0.14, 0.58, RURAL.travertine, mx, 2.18, mz + 1.70);
  archedDoorway(b, mx, 0.48, mz + 1.50, 0.96, 1.30, "+z", { frameColor: RURAL.travertine });
  for (const wx of [mx - 1.04, mx, mx + 1.04]) {
    framedWindow(b, wx, 2.74, mz + 1.50, 0.50, 0.62, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterGreen });
    framedWindow(b, wx, 3.98, mz + 1.50, 0.48, 0.58, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterGreen });
  }
  b.box(3.52, 0.26, 3.10, RURAL.lapisDeep, mx, 4.96, mz);
  b.box(3.58, 0.09, 3.16, RURAL.brassBright, mx, 5.20, mz);
  hippedRoofWithEaves(b, r, 3.54, 5.30, 3.12, 1.72, mx, mz, { overhang: 0.48 });
  corbelledChimney(b, mx + 1.24, 5.36, mz - 0.94, 0.54, 2.68, PALETTE.brickWarm);

  // Dual stacked log yards & sawn cedar lumber
  addLogYardPile(b, -0.82, 0.08, 2.94, 2.24, 0);
  addLogYardPile(b, 2.40, 0.08, 2.74, 2.20, 0);
  lumberStack(b, 2.34, 0.08, 1.12, 1.92, 4, 0.04);

  return finalizeClassicBundle("woodlotL9", b, r, { width: 8.4, depth: 8.4, height: 8.7 }, animated);
}

/** Woodlot L10: Apex Sovereign Forestry & Mill Estate — lush towering cypress/oak grove, 3-story Sovereign Timber Hall with cupola & grand animated jib crane! */
function buildWoodlotL10(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  b.box(8.1, 0.08, 8.1, PALETTE.soilDark, 0, 0, 0);
  b.box(5.8, 0.05, 4.6, RURAL.grassBase, -1.0, 0.06, -1.64);
  addDryStoneWall(b, -3.98, -3.98, 3.98, -3.98, 0.06, 0.60, 0.26);
  addDryStoneWall(b, -3.98, -3.98, -3.98, 3.88, 0.06, 0.58, 0.26);
  addDryStoneWall(b, 3.98, -3.98, 3.98, 2.30, 0.06, 0.58, 0.26);

  // Majestic towering Mediterranean cypress & oak backdrop grove + cut stumps
  addRichCypress(b, -3.28, 0.08, -3.16, 1.28);
  addRichBroadleaf(b, -1.68, 0.08, -2.58, 1.02);
  addRichCypress(b, -0.06, 0.08, -3.20, 1.22);
  addRichBroadleaf(b, -2.70, 0.08, -0.34, 0.94);
  addRichCypress(b, -3.30, 0.08, 1.84, 1.12);
  for (const [sx, sz] of [[-1.98, 1.24], [-2.54, 3.08]] as const) {
    b.cyl(0.28, 0.38, 0.38, 7, PALETTE.timberDark, sx, 0.08, sz);
    b.cyl(0.24, 0.24, 0.04, 7, RURAL.woodCutEnd, sx, 0.45, sz);
  }

  // NE: Grand 3-Story Sovereign Timber Hall with colonnaded saw-gallery, overhanging tiled hipped roof & louvered seasoning cupola!
  const mx = 2.04;
  const mz = -1.72;
  b.plinth(3.78, 3.36, 0.44, PALETTE.stoneLight, mx, 0.06, mz);
  timberFramedBox(b, 3.48, 5.14, 3.06, mx, 0.50, mz, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.84,
    midBeamY: 1.90,
    quoins: true,
  });
  for (const cx of [mx - 1.34, mx - 0.45, mx + 0.45, mx + 1.34]) {
    classicalColumn(b, cx, 0.50, mz + 1.82, 0.14, 1.74);
  }
  b.box(3.36, 0.14, 0.58, RURAL.travertine, mx, 2.24, mz + 1.72);
  archedDoorway(b, mx, 0.50, mz + 1.53, 0.98, 1.32, "+z", { frameColor: RURAL.travertine });
  for (const wx of [mx - 1.04, mx, mx + 1.04]) {
    framedWindow(b, wx, 2.86, mz + 1.53, 0.52, 0.64, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterGreen });
    framedWindow(b, wx, 4.22, mz + 1.53, 0.50, 0.62, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterGreen });
  }
  b.box(3.58, 0.28, 3.16, RURAL.lapisDeep, mx, 5.30, mz);
  b.box(3.64, 0.10, 3.22, RURAL.brassBright, mx, 5.58, mz);
  hippedRoofWithEaves(b, r, 3.60, 5.68, 3.18, 1.74, mx, mz, { overhang: 0.52 });
  // Louvered octagonal timber-and-brass cupola skylight crowning the Timber Hall (`y = 7.38..8.92`)
  b.cyl(0.68, 0.74, 0.76, 8, PALETTE.plasterWarm, mx, 7.36, mz);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    b.box(0.30, 0.48, 0.12, PALETTE.windowDark, mx + Math.sin(a) * 0.70, 7.50, mz + Math.cos(a) * 0.70, a);
  }
  b.cyl(0.80, 0.80, 0.12, 8, RURAL.brassBright, mx, 8.10, mz);
  r.cone(0.92, 0.72, 8, PALETTE.whiteRoofBase, mx, 8.20, mz);
  b.cyl(0.05, 0.07, 0.34, 6, RURAL.brassBright, mx, 8.90, mz);
  corbelledChimney(b, mx + 1.30, 5.72, mz - 0.96, 0.52, 2.55, PALETTE.brickWarm);

  // Center-West: Commanding Dressed-Stone & Brass Sovereign Log-Crane Pier + Animated Pivoting Jib Crane (`swayY`)!
  const cx = -0.58;
  const cz = 0.62;
  b.box(1.56, 1.98, 1.56, PALETTE.stoneDark, cx, 0.08, cz);
  cornerQuoins(b, 1.56, 1.98, 1.56, cx, 0.08, cz);
  b.box(1.66, 0.20, 1.66, RURAL.lapisDeep, cx, 1.88, cz);
  b.box(1.74, 0.14, 1.74, RURAL.travertine, cx, 2.08, cz);
  b.box(0.32, 3.82, 0.32, PALETTE.timberDark, cx, 2.18, cz);
  const animated = buildJibCraneBoom(2.38, 1.46, 2.48, [cx, 5.96, cz]);

  // Dual stacked log yards & sawn cedar lumber stacks
  addLogYardPile(b, -0.82, 0.08, 2.98, 2.26, 0);
  addLogYardPile(b, 2.42, 0.08, 2.78, 2.24, 0);
  lumberStack(b, 2.34, 0.08, 1.12, 1.96, 4, 0.04);

  return finalizeClassicBundle("woodlotL10", b, r, { width: 8.4, depth: 8.4, height: 9.3 }, animated);
}

// ================================================================================
// 5. SOVEREIGN IMPERIAL CASTLES (L4 → L10) — Continuing Beloved `buildCastleL3()` DNA!
// ================================================================================

interface CastleTierSpec {
  id: ClassicExtractorCastleKey;
  plinthW: number;
  wallY: number;
  wallH: number;
  cornerTowerH: number;
  cornerBelfryH: number;
  cornerSpireH: number;
  t2aH: number;
  t2bH: number;
  t2cH: number;
  drumH: number;
  domeR: number;
  domeScaleY: number;
  cupolaH: number;
  astroR: number;
  boundsW: number;
  boundsH: number;
  hasBarbicanTurrets: boolean;
  hasCurtainArcades: boolean;
  hasRoyalWings: boolean;
  hasObservatoryTurrets: boolean;
  hasDomedBelvederes: boolean;
  hasDoubleDrum: boolean;
  hasFlyingButtresses: boolean;
  hasExtraAstrolabeRing: boolean;
}

/**
 * Shared artisan Sovereign Castle sculptor continuing Original ERiDU's beloved `buildCastleL3()` lineage:
 *   - Sunlit Mediterranean-Mesopotamian dressed sandstone (`0xd8c39d`) & cream travertine (`PALETTE.plasterCream`)
 *     bastion curtain walls, towers, belvederes & octagonal drums accented by refined inlaid Babylonian royal-lapis
 *     cornice friezes (`0x1c385e`), carved limestone quoins, burnished-brass pilasters & geodesic meridian ribs,
 *     emerald hanging gardens, ribbed terracotta spires & Grand Dome (`roof`), and rotating celestial brass astrolabe!
 *   - Strictly ZERO daytime bright-yellow painted window squares (`PALETTE.windowDark` + dressed limestone/brass frames!).
 *   - 100% anchored geometry: every pillar, stair, wing, turret, buttress & spire seats cleanly on solid masonry below!
 */
function buildSovereignCastleTier(spec: CastleTierSpec): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();
  const sandstoneWall = 0xd8c39d;

  const {
    id,
    plinthW,
    wallY,
    wallH,
    cornerTowerH,
    cornerBelfryH,
    cornerSpireH,
    t2aH,
    t2bH,
    t2cH,
    drumH,
    domeR,
    domeScaleY,
    cupolaH,
    astroR,
    boundsW,
    boundsH,
  } = spec;

  const wallR = 6.72;
  const topY = wallY + wallH;

  // =========================================================================
  // TIER 1: STEPPED ACROPOLIS PLINTH, CEREMONIAL SOUTH STAIRS & CURTAIN WALLS
  // =========================================================================
  b.box(plinthW, wallY * 0.48, plinthW, PALETTE.stoneDark, 0, 0, 0);
  b.box(plinthW - 0.54, wallY * 0.42, plinthW - 0.54, PALETTE.stoneMid, 0, wallY * 0.48, 0);
  b.box(plinthW - 1.06, wallY * 0.14, plinthW - 1.06, RURAL.stonePaver, 0, wallY * 0.88, 0);

  // Grand Sweeping Ceremonial South Staircase (+Z, strictly inside `z <= boundsW * 0.5 - 0.08`)
  const stairMaxZ = plinthW * 0.5 + 0.04;
  for (let s = 0; s < 4; s++) {
    const frac = (s + 1) / 4;
    const sw = 5.5 - s * 0.38;
    const sz = stairMaxZ - 0.28 - s * 0.38;
    const col = s === 0 ? PALETTE.stoneLight : s === 1 ? PALETTE.plasterWarm : PALETTE.plasterCream;
    b.box(sw, wallY * frac, 0.54, col, 0, 0, sz);
  }
  for (const sx of [-2.56, 2.56]) {
    b.box(0.38, wallY * 0.72, 1.62, PALETTE.stoneLight, sx, 0, stairMaxZ - 0.78);
    b.box(0.44, 0.14, 1.68, RURAL.brassBright, sx, wallY * 0.72, stairMaxZ - 0.78);
  }

  // Dressed-Sandstone Fortified Curtain Bastion Walls (N/E/W + split South flanking gatehouse)
  b.box(11.4, wallH, 1.34, PALETTE.plasterWarm, 0, wallY, -wallR);
  b.box(1.34, wallH, 11.4, PALETTE.plasterWarm, -wallR, wallY, 0);
  b.box(1.34, wallH, 11.4, PALETTE.plasterWarm, wallR, wallY, 0);
  b.box(3.55, wallH, 1.34, PALETTE.plasterWarm, -4.22, wallY, wallR);
  b.box(3.55, wallH, 1.34, PALETTE.plasterWarm, 4.22, wallY, wallR);

  // Exterior Sumerian bastion buttresses along all 4 outer curtain faces
  for (const p of [-3.6, -1.2, 1.2, 3.6]) {
    b.box(0.56, wallH + 0.10, 0.36, PALETTE.stoneLight, p, wallY, -wallR - 0.72);
    b.box(0.36, wallH + 0.10, 0.56, PALETTE.stoneLight, -wallR - 0.72, wallY, p);
    b.box(0.36, wallH + 0.10, 0.56, PALETTE.stoneLight, wallR + 0.72, wallY, p);
  }
  for (const sx of [-4.22, 4.22]) {
    b.box(0.56, wallH + 0.10, 0.36, PALETTE.stoneLight, sx, wallY, wallR + 0.72);
  }

  // L5+: Arched Royal Gallery Niches recessed cleanly into outer East, West & North curtain bays!
  if (spec.hasCurtainArcades) {
    for (const p of [-2.4, 0.0, 2.4]) {
      addDarkCastleWindow(b, p, wallY + 1.12, -wallR - 0.67, 0.74, 1.56, "-z", { archCap: true, mullions: true });
      addDarkCastleWindow(b, -wallR - 0.67, wallY + 1.12, p, 0.74, 1.56, "-x", { archCap: true, mullions: true });
      addDarkCastleWindow(b, wallR + 0.67, wallY + 1.12, p, 0.74, 1.56, "+x", { archCap: true, mullions: true });
    }
  }

  // Refined Inlaid Babylonian Royal-Lapis Frieze (`0.48u`) & Burnished-Brass Cornice along all curtain walls
  b.box(11.5, 0.48, 1.44, RURAL.lapisDeep, 0, topY - 0.54, -wallR);
  b.box(1.44, 0.48, 11.5, RURAL.lapisDeep, -wallR, topY - 0.54, 0);
  b.box(1.44, 0.48, 11.5, RURAL.lapisDeep, wallR, topY - 0.54, 0);
  b.box(3.64, 0.48, 1.44, RURAL.lapisDeep, -4.22, topY - 0.54, wallR);
  b.box(3.64, 0.48, 1.44, RURAL.lapisDeep, 4.22, topY - 0.54, wallR);

  b.box(11.6, 0.28, 1.60, PALETTE.brass, 0, topY, -wallR);
  b.box(1.60, 0.28, 11.6, PALETTE.brass, -wallR, topY, 0);
  b.box(1.60, 0.28, 11.6, PALETTE.brass, wallR, topY, 0);
  b.box(3.72, 0.28, 1.60, PALETTE.brass, -4.22, topY, wallR);
  b.box(3.72, 0.28, 1.60, PALETTE.brass, 4.22, topY, wallR);

  // Align the taller merlons with the buttresses outside the garden beds.
  for (const u of [-3.6, -1.2, 1.2, 3.6]) {
    for (const side of [-1, 1]) {
      b.box(0.32, 0.68, 0.74, RURAL.travertine, side * (wallR + 0.76), topY + 0.28, u);
    }
    b.box(0.74, 0.68, 0.32, RURAL.travertine, u, topY + 0.28, -wallR - 0.76);
    if (Math.abs(u) > 3) b.box(0.74, 0.68, 0.32, RURAL.travertine, u, topY + 0.28, wallR + 0.76);
  }

  // Continuous Emerald Hanging-Garden Battlements crowning all 4 curtain walls
  for (const seg of [-3.35, 0.0, 3.35]) {
    addCastleGardenBed(b, 2.85, 1.12, seg, topY + 0.26, -wallR, seg === 0);
    addCastleGardenBed(b, 1.12, 2.85, -wallR, topY + 0.26, seg, seg !== 0);
    addCastleGardenBed(b, 1.12, 2.85, wallR, topY + 0.26, seg, seg === 0);
  }
  for (const sx of [-4.22, 4.22]) {
    addCastleGardenBed(b, 2.85, 1.12, sx, topY + 0.26, wallR, true);
  }

  // Monumental Sunlit Dressed-Sandstone & Continuous Royal-Lapis-Frieze South Gatehouse (evolves with Barbican Turrets on L5+!)
  const gatePierH = spec.hasBarbicanTurrets ? wallH + 2.65 : wallH + 1.98;
  for (const sx of [-1.94, 1.94]) {
    b.box(1.74, gatePierH, 2.38, sandstoneWall, sx, wallY, wallR + 0.14);
    // Carved limestone outer corner quoins stopping cleanly below the continuous royal-lapis entablature frieze
    for (const qx of [-0.79, 0.79]) {
      b.box(0.24, gatePierH - 0.76, 0.26, PALETTE.stoneLight, sx + qx, wallY, wallR + 1.24);
    }
    b.box(1.92, 0.28, 2.54, RURAL.brassBright, sx, wallY + gatePierH, wallR + 0.14);
  }
  b.box(5.68, 0.44, 2.46, RURAL.lapisDeep, 0, wallY + gatePierH - 0.74, wallR + 0.14);
  // Crisp dark arched guardhouse windows on both South Gatehouse piers (ZERO yellow squares!)
  for (const sx of [-1.94, 1.94]) {
    addDarkCastleWindow(b, sx, wallY + 3.25, wallR + 1.33, 0.54, 1.24, "+z", { archCap: true, mullions: true });
  }
  addRomanArch(b, 2.26, 1.76, 3.45, 2.08, RURAL.travertine, 0, wallY + 2.04, wallR + 0.14, 0, 6);
  // Bronze-studded monumental dark oak twin gates + iron portcullis teeth
  b.box(2.26, 2.58, 0.28, PALETTE.timberDark, 0, wallY, wallR - 0.16);
  for (const gx of [-0.62, 0.62]) {
    for (const gy of [0.85, 1.78]) {
      b.box(0.22, 0.22, 0.34, RURAL.brassBright, gx, wallY + gy, wallR - 0.14);
    }
  }
  for (const px of [-0.72, -0.24, 0.24, 0.72]) {
    b.box(0.08, 0.74, 0.08, PALETTE.iron, px, wallY + 2.02, wallR + 0.42);
  }
  b.box(5.82, 0.38, 2.56, PALETTE.plasterCream, 0, wallY + gatePierH - 0.30, wallR + 0.14);

  if (spec.hasBarbicanTurrets) {
    // Twin Barbican Gatehouse Turret Spires or Domes (`roof`!) flanking the ceremonial portal!
    for (const sx of [-1.94, 1.94]) {
      if (spec.hasDomedBelvederes) {
        b.cyl(0.86, 0.92, 1.15, 8, PALETTE.plasterCream, sx, wallY + gatePierH + 0.26, wallR + 0.14);
        b.cyl(0.90, 0.91, 0.22, 8, RURAL.lapisDeep, sx, wallY + gatePierH + 1.16, wallR + 0.14);
        b.cyl(0.98, 0.98, 0.14, 8, RURAL.brassBright, sx, wallY + gatePierH + 1.38, wallR + 0.14);
        const barbDomeY = wallY + gatePierH + 1.50;
        r.dome(0.94, 8, PALETTE.whiteRoofBase, sx, barbDomeY, wallR + 0.14, 0.96);
        addGeodesicDomeRibs(
          b,
          sx,
          barbDomeY,
          wallR + 0.14,
          0.94,
          0.96,
          4,
          0.075,
          0.075,
          0.025,
          [Math.PI * 0.495, Math.PI * 0.370, Math.PI * 0.245, Math.PI * 0.130, Math.PI * 0.040],
        );
        b.cyl(0.05, 0.08, 0.46, 6, RURAL.brassBright, sx, wallY + gatePierH + 2.38, wallR + 0.14);
      } else {
        r.cone(1.24, 1.72, 4, PALETTE.whiteRoofBase, sx, wallY + gatePierH + 0.28, wallR + 0.14, Math.PI / 4);
        b.cyl(0.05, 0.08, 0.44, 6, RURAL.brassBright, sx, wallY + gatePierH + 1.98, wallR + 0.14);
      }
    }
    addCastleGardenBed(b, 2.10, 1.32, 0, wallY + gatePierH + 0.06, wallR + 0.14, true);
  } else {
    addCastleGardenBed(b, 1.28, 1.24, -1.94, wallY + gatePierH + 0.26, wallR + 0.14, true);
    addCastleGardenBed(b, 1.28, 1.24, 1.94, wallY + gatePierH + 0.26, wallR + 0.14, true);
    for (const sx of [-0.88, 0.88]) {
      b.cyl(0.06, 0.09, 0.88, 6, RURAL.brassBright, sx, wallY + gatePierH + 0.08, wallR + 1.04);
      b.cone(0.15, 0.32, 4, RURAL.brassBright, sx, wallY + gatePierH + 0.96, wallR + 1.04, Math.PI / 4);
    }
  }

  // =========================================================================
  // 4 COMMANDING SUNLIT SANDSTONE & TRAVERTINE-QUOINED CORNER BASTION TOWERS (`±6.65, ±6.65`)
  // =========================================================================
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const tx = sx * 6.65;
      const tz = sz * 6.65;
      const plinthH = 1.66;
      // Grounded stone tower plinth (outer reach 6.65 + 1.775 = 8.425 <= 8.80)
      b.box(3.55, plinthH, 3.55, PALETTE.stoneDark, tx, wallY, tz);
      // Lower sunlit dressed-sandstone tower shaft with carved limestone corner quoins, brass mid-stringcourse & royal-lapis frieze!
      const shaftY = wallY + plinthH;
      b.box(3.18, cornerTowerH, 3.18, sandstoneWall, tx, shaftY, tz);
      for (const cx of [-1.52, 1.52]) {
        for (const cz of [-1.52, 1.52]) {
          b.box(0.32, cornerTowerH - 0.48, 0.32, PALETTE.stoneLight, tx + cx, shaftY - 0.02, tz + cz);
        }
      }
      b.box(3.28, 0.14, 3.28, PALETTE.brass, tx, shaftY + cornerTowerH * 0.28, tz);
      b.box(3.28, 0.48, 3.28, RURAL.lapisDeep, tx, shaftY + cornerTowerH - 0.48, tz);
      // Crisp dark arched lancet windows on BOTH outer tower faces (ZERO yellow rectangles!)
      const winY = shaftY + cornerTowerH * 0.42;
      addDarkCastleWindow(b, tx, winY, tz + sz * 1.59, 0.50, 1.72, sz > 0 ? "+z" : "-z", {
        archCap: true,
        mullions: true,
      });
      addDarkCastleWindow(b, tx + sx * 1.59, winY, tz, 0.50, 1.72, sx > 0 ? "+x" : "-x", {
        archCap: true,
        mullions: true,
      });

      // Mid-tower corbelled limestone balcony + emerald hanging-garden planter collar
      const balcY = shaftY + cornerTowerH;
      b.box(3.60, 0.42, 3.60, PALETTE.plasterCream, tx, balcY, tz);
      b.box(3.68, 0.16, 3.68, RURAL.brassBright, tx, balcY + 0.42, tz);
      addCastleGardenBed(b, 0.96, 0.96, tx + sx * 1.30, balcY + 0.56, tz + sz * 1.30, true);

      // Upper stepped sunlit cream-travertine belfry lantern stage + inlaid royal-lapis collar!
      const belfryY = balcY + 0.58;
      b.box(2.48, cornerBelfryH, 2.48, PALETTE.plasterCream, tx, belfryY, tz);
      b.box(2.58, 0.36, 2.58, RURAL.lapisDeep, tx, belfryY + cornerBelfryH - 0.36, tz);
      // Crisp recessed dark belfry arches on all 4 faces (stopping cleanly below royal-lapis collar)
      const bWinH = Math.min(1.42, cornerBelfryH * 0.52);
      const bWinY = belfryY + cornerBelfryH * 0.18;
      addDarkCastleWindow(b, tx, bWinY, tz + 1.24, 0.62, bWinH, "+z", { archCap: true, mullions: true });
      addDarkCastleWindow(b, tx, bWinY, tz - 1.24, 0.62, bWinH, "-z", { archCap: true, mullions: true });
      addDarkCastleWindow(b, tx + 1.24, bWinY, tz, 0.62, bWinH, "+x", { archCap: true, mullions: true });
      addDarkCastleWindow(b, tx - 1.24, bWinY, tz, 0.62, bWinH, "-x", { archCap: true, mullions: true });

      const spireBaseY = belfryY + cornerBelfryH;
      b.box(2.84, 0.28, 2.84, PALETTE.plasterCream, tx, spireBaseY, tz);
      b.box(2.92, 0.14, 2.92, RURAL.brassBright, tx, spireBaseY + 0.28, tz);

      // Steep royal terracotta ribbed spire (`roof`) + 4 angled brass corner ribs + gilded spear finial
      const coneY = spireBaseY + 0.42;
      r.cone(2.14, cornerSpireH, 4, PALETTE.whiteRoofBase, tx, coneY, tz, Math.PI / 4);
      const ribLen = Math.hypot(1.52, cornerSpireH);
      const ribTilt = Math.atan2(1.52, cornerSpireH);
      for (const ang of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
        const rx = Math.cos(ang + Math.PI / 4) * 0.78;
        const rz = Math.sin(ang + Math.PI / 4) * 0.78;
        centeredBox(b, 0.11, ribLen * 0.96, 0.11, RURAL.brassBright, tx + rx, coneY + cornerSpireH * 0.48, tz + rz, 0, -(ang + Math.PI / 4), ribTilt);
      }
      b.cyl(0.06, 0.10, 0.58, 6, RURAL.brassBright, tx, coneY + cornerSpireH - 0.02, tz);
      b.cone(0.18, 0.38, 4, RURAL.brassBright, tx, coneY + cornerSpireH + 0.54, tz, Math.PI / 4);
    }
  }

  // =========================================================================
  // TIER 2: STEPPED IMPERIAL PALACE CORE, ROYAL WINGS, COLONNADE & BELVEDERES
  // =========================================================================
  // Tier 2A: Broad Sunlit Dressed-Sandstone, Brass-Ribbed & Royal-Lapis-Frieze Palace Base (`11.2 × 11.2`, grounded at `wallY`)
  b.box(11.15, t2aH, 11.15, sandstoneWall, 0, wallY, 0);
  for (const p of [-3.4, 0, 3.4]) {
    b.box(0.34, t2aH - 0.48, 11.38, PALETTE.brass, p, wallY, 0);
    b.box(11.38, t2aH - 0.48, 0.34, PALETTE.brass, 0, wallY, p);
  }
  b.box(11.30, 0.48, 11.30, RURAL.lapisDeep, 0, wallY + t2aH - 0.48, 0);
  b.box(11.54, 0.38, 11.54, PALETTE.plasterCream, 0, wallY + t2aH, 0);
  const t2Y = wallY + t2aH + 0.38;

  // Monumental Grand Processional Stair Ramp grounded cleanly at `wallY` & climbing flush to Tier 2A!
  addWedge(b, 2.58, t2aH + 0.30, 2.86, PALETTE.plasterWarm, 0, wallY, 4.96, Math.PI);
  for (const sx of [-1.36, 1.36]) {
    b.box(0.30, t2aH + 0.36, 0.44, PALETTE.brass, sx, wallY, 4.35);
  }

  // Lush continuous emerald hanging gardens & 4 sculpted guardian cypresses crowning Tier 2A terrace!
  for (const sx of [-3.35, 3.35]) {
    addCastleGardenBed(b, 3.62, 0.88, sx, t2Y, 5.22, true);
    addCastleGardenBed(b, 3.62, 0.88, sx, t2Y, -5.22, false);
  }
  for (const s of [-1, 1]) {
    addCastleGardenBed(b, 0.88, 7.62, s * 5.22, t2Y, 0, s > 0);
  }
  for (const sx of [-4.72, 4.72]) {
    for (const sz of [-4.72, 4.72]) {
      cypressTree(b, sx, t2Y, sz, 2.55, false);
    }
  }

  // L6+: Twin Flanking East & West Tiled Royal Gallery Wings (anchored solidly on `wallY -> t2Y + 2.8`)!
  if (spec.hasRoyalWings) {
    for (const sx of [-1, 1]) {
      const wx = sx * 5.08;
      // Grounded stone supporting pier anchoring wing solidly to Tier 1 plinth (`wallY -> t2Y`)
      b.box(2.16, t2aH + 0.38, 4.24, PALETTE.plasterWarm, wx, wallY, 0);
      // Sunlit upper Royal Gallery Wing chamber seated squarely on `t2Y`
      b.box(1.96, 2.68, 3.96, PALETTE.plasterCream, wx, t2Y, 0);
      for (const wz of [-1.05, 0, 1.05]) {
        addDarkCastleWindow(b, wx + sx * 0.98, t2Y + 0.76, wz, 0.56, 1.24, sx > 0 ? "+x" : "-x", {
          archCap: true,
          mullions: true,
        });
      }
      hippedRoofWithEaves(b, r, 2.04, t2Y + 2.68, 4.04, 1.24, wx, 0, {
        overhang: 0.34,
        ridgeW: 0.34,
        ridgeD: 2.15,
      });
    }
  }

  // L7+: Twin Sunlit Travertine & Royal-Lapis-Frieze Clockwork Observatory Turrets rising cleanly on the Royal Wing shoulders!
  if (spec.hasObservatoryTurrets) {
    const obsBaseY = t2Y + 2.64;
    const obsH = spec.hasDoubleDrum ? 4.45 : 3.55;
    for (const sx of [-1, 1]) {
      const ox = sx * 4.86;
      b.cyl(1.02, 1.08, obsH, 8, PALETTE.plasterWarm, ox, obsBaseY, 0, 0, Math.PI / 8);
      b.cyl(1.10, 1.12, 0.14, 8, PALETTE.brass, ox, obsBaseY + obsH * 0.24, 0, 0, Math.PI / 8);
      b.cyl(1.07, 1.09, 0.38, 8, RURAL.lapisDeep, ox, obsBaseY + obsH - 0.38, 0, 0, Math.PI / 8);
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2;
        b.box(0.38, 1.18, 0.14, PALETTE.windowDark, ox + Math.sin(a) * 1.02, obsBaseY + obsH * 0.34, Math.cos(a) * 1.02, a);
      }
      b.cyl(1.18, 1.10, 0.24, 8, PALETTE.plasterCream, ox, obsBaseY + obsH, 0, 0, Math.PI / 8);
      b.cyl(1.24, 1.20, 0.12, 8, RURAL.brassBright, ox, obsBaseY + obsH + 0.24, 0, 0, Math.PI / 8);
      r.cone(1.24, 1.88, 8, PALETTE.whiteRoofBase, ox, obsBaseY + obsH + 0.36, 0, Math.PI / 8);
      // Miniature burnished brass observatory ring finial
      b.cyl(0.05, 0.08, 0.68, 6, RURAL.brassBright, ox, obsBaseY + obsH + 2.22, 0);
      brassRing(b, 0.34, 0.06, 10, RURAL.brassBright, ox, obsBaseY + obsH + 2.94, 0, 0.45, 0.2);
    }
  }

  // Tier 2B: Imperial Palace Hall with Grand 12-Column Limestone-and-Brass Recessed Colonnade (`y = t2Y..t2bY`)!
  b.box(7.50, t2bH, 7.50, PALETTE.plasterCream, 0, t2Y, 0);
  // Crisp dark arched colonnade palace windows on all 4 recessed walls (ZERO yellow blocks!)
  for (const p of [-2.12, 0, 2.12]) {
    addDarkCastleWindow(b, p, t2Y + 0.88, 3.75, 0.82, t2bH * 0.58, "+z", { archCap: true, mullions: true });
    addDarkCastleWindow(b, p, t2Y + 0.88, -3.75, 0.82, t2bH * 0.58, "-z", { archCap: true, mullions: true });
    addDarkCastleWindow(b, 3.75, t2Y + 0.88, p, 0.82, t2bH * 0.58, "+x", { archCap: true, mullions: true });
    addDarkCastleWindow(b, -3.75, t2Y + 0.88, p, 0.82, t2bH * 0.58, "-x", { archCap: true, mullions: true });
  }
  const colCoords: readonly [number, number][] = [
    [-4.26, -4.26], [-1.42, -4.26], [1.42, -4.26], [4.26, -4.26],
    [-4.26, 4.26],  [-1.42, 4.26],  [1.42, 4.26],  [4.26, 4.26],
    [-4.26, -1.42], [-4.26, 1.42],
    [4.26, -1.42],  [4.26, 1.42],
  ];
  for (const [cx, cz] of colCoords) {
    // Grounded column plinth + shaft + gilded brass capital reaching cleanly to entablature!
    b.box(0.58, 0.22, 0.58, PALETTE.stoneMid, cx, t2Y, cz);
    b.cyl(0.24, 0.27, t2bH - 0.42, 6, PALETTE.stoneLight, cx, t2Y + 0.22, cz);
    b.box(0.62, 0.24, 0.62, RURAL.brassBright, cx, t2Y + t2bH - 0.22, cz);
  }
  // Projecting Imperial Colonnade Entablature Cornice + Hanging-Garden Parapet Ring
  b.box(9.42, 0.44, 9.42, PALETTE.plasterCream, 0, t2Y + t2bH, 0);
  b.box(9.58, 0.18, 9.58, RURAL.brassBright, 0, t2Y + t2bH + 0.44, 0);
  const t2bY = t2Y + t2bH + 0.62;
  for (const s of [-1, 1]) {
    addCastleGardenBed(b, 4.82, 0.80, 0, t2bY, s * 4.26, true);
    addCastleGardenBed(b, 0.80, 4.82, s * 4.26, t2bY, 0, false);
  }

  // 4 Inner Sunlit Travertine Corner Belvedere Turrets with corner quoins & inlaid royal-lapis friezes (`±3.78, ±3.78`)!
  const belvH = spec.hasDomedBelvederes ? 3.55 : 2.98;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const bx = sx * 3.78;
      const bz = sz * 3.78;
      b.box(1.76, belvH, 1.76, PALETTE.plasterWarm, bx, t2bY, bz);
      for (const qx of [-0.82, 0.82]) {
        for (const qz of [-0.82, 0.82]) {
          b.box(0.24, belvH - 0.38, 0.24, PALETTE.stoneLight, bx + qx, t2bY, bz + qz);
        }
      }
      b.box(1.86, 0.36, 1.86, RURAL.lapisDeep, bx, t2bY + belvH - 0.36, bz);
      addDarkCastleWindow(b, bx, t2bY + 0.68, bz + sz * 0.88, 0.56, 1.32, sz > 0 ? "+z" : "-z", {
        archCap: true,
        mullions: true,
      });
      addDarkCastleWindow(b, bx + sx * 0.88, t2bY + 0.68, bz, 0.56, 1.32, sx > 0 ? "+x" : "-x", {
        archCap: true,
        mullions: true,
      });
      b.box(2.02, 0.26, 2.02, PALETTE.plasterCream, bx, t2bY + belvH, bz);
      b.box(2.08, 0.14, 2.08, RURAL.brassBright, bx, t2bY + belvH + 0.26, bz);
      if (spec.hasDomedBelvederes) {
        const belvDomeY = t2bY + belvH + 0.38;
        r.dome(1.02, 8, PALETTE.whiteRoofBase, bx, belvDomeY, bz, 1.02);
        addGeodesicDomeRibs(
          b,
          bx,
          belvDomeY,
          bz,
          1.02,
          1.02,
          4,
          0.08,
          0.08,
          0.025,
          [Math.PI * 0.495, Math.PI * 0.370, Math.PI * 0.245, Math.PI * 0.130, Math.PI * 0.040],
        );
        b.cyl(0.05, 0.08, 0.52, 6, RURAL.brassBright, bx, t2bY + belvH + 1.38, bz);
      } else {
        r.cone(1.44, 1.54, 4, PALETTE.whiteRoofBase, bx, t2bY + belvH + 0.38, bz, Math.PI / 4);
        const bRibLen = Math.hypot(1.02, 1.54) * 0.96;
        const bRibTilt = Math.atan2(1.02, 1.54);
        for (const ang of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
          const rx = Math.cos(ang + Math.PI / 4) * 0.52;
          const rz = Math.sin(ang + Math.PI / 4) * 0.52;
          centeredBox(b, 0.08, bRibLen, 0.08, RURAL.brassBright, bx + rx, t2bY + belvH + 1.12, bz + rz, 0, -(ang + Math.PI / 4), bRibTilt);
        }
        b.cyl(0.05, 0.08, 0.46, 5, RURAL.brassBright, bx, t2bY + belvH + 1.88, bz);
      }
    }
  }

  // Tier 2C: Upper Honey-Sandstone, Brass-Ribbed & Royal-Lapis-Frieze Sovereign Sanctuary (`6.65 × 6.65`)
  b.box(6.65, t2cH, 6.65, PALETTE.plasterWarm, 0, t2bY, 0);
  for (const p of [-2.12, 0, 2.12]) {
    b.box(0.28, t2cH - 0.38, 6.86, RURAL.brassBright, p, t2bY, 0);
    b.box(6.86, t2cH - 0.38, 0.28, RURAL.brassBright, 0, t2bY, p);
  }
  b.box(6.76, 0.38, 6.76, RURAL.lapisDeep, 0, t2bY + t2cH - 0.38, 0);
  for (const p of [-1.06, 1.06]) {
    addDarkCastleWindow(b, p, t2bY + 0.52, 3.33, 0.72, t2cH * 0.50, "+z", { archCap: true, mullions: true });
    addDarkCastleWindow(b, p, t2bY + 0.52, -3.33, 0.72, t2cH * 0.50, "-z", { archCap: true, mullions: true });
    addDarkCastleWindow(b, 3.33, t2bY + 0.52, p, 0.72, t2cH * 0.50, "+x", { archCap: true, mullions: true });
    addDarkCastleWindow(b, -3.33, t2bY + 0.52, p, 0.72, t2cH * 0.50, "-x", { archCap: true, mullions: true });
  }
  b.box(7.12, 0.36, 7.12, PALETTE.plasterCream, 0, t2bY + t2cH, 0);
  b.box(7.24, 0.16, 7.24, RURAL.brassBright, 0, t2bY + t2cH + 0.36, 0);

  // =========================================================================
  // TIER 3: SOARING OCTAGONAL GREAT DRUM, CURVED-RIB GRAND DOME & ASTROLABE CROWN
  // =========================================================================
  const t3Y = t2bY + t2cH + 0.52;
  if (spec.hasFlyingButtresses) {
    // Extra emerald hanging-garden ring crowning Tier 2C + 8 grounded stone-and-brass flying buttresses bracing the drum!
    hangingGardenRing(b, 0, t3Y, 0, 6.94, 6.94, 0.44, 0.36);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      // Outer buttress pier anchored cleanly on Tier 2C roof (`r = 3.56`)
      b.box(0.40, 1.56, 0.40, PALETTE.stoneLight, ca * 3.52, t3Y - 0.12, sa * 3.52, -a);
      // Diagonal stone-and-brass arch strut rising cleanly into the octagonal drum pier (`r = 3.16`)
      centeredBox(b, 0.24, 1.62, 0.28, RURAL.brassBright, ca * 3.24, t3Y + 1.52, sa * 3.24, 0, -a, 0.42);
    }
  }

  const drumR = domeR - 0.08;
  const octCos = Math.cos(Math.PI / 8);
  if (spec.hasDoubleDrum) {
    // L8–L10: Majestic Double-Story Stepped Sunlit Sandstone & Cream-Travertine Great Drum with royal-lapis friezes!
    const hLow = drumH * 0.52;
    const hUp = drumH * 0.48;
    b.cyl(drumR, drumR + 0.10, hLow, 8, sandstoneWall, 0, t3Y, 0, 0, Math.PI / 8);
    b.cyl(drumR + 0.05, drumR + 0.07, 0.34, 8, RURAL.lapisDeep, 0, t3Y + hLow - 0.34, 0, 0, Math.PI / 8);
    b.cyl(drumR + 0.24, drumR + 0.12, 0.24, 8, PALETTE.plasterCream, 0, t3Y + hLow, 0, 0, Math.PI / 8);
    b.cyl(drumR - 0.18, drumR - 0.12, hUp, 8, PALETTE.plasterCream, 0, t3Y + hLow + 0.24, 0, 0, Math.PI / 8);
    b.cyl(drumR - 0.12, drumR - 0.11, 0.30, 8, RURAL.lapisDeep, 0, t3Y + hLow + 0.24 + hUp - 0.30, 0, 0, Math.PI / 8);
    const lowApothem = (drumR + 0.05) * octCos;
    const upApothem = (drumR - 0.15) * octCos;
    for (let i = 0; i < 8; i++) {
      const faceA = (i / 8) * Math.PI * 2;
      const cornerA = faceA + Math.PI / 8;
      b.cyl(0.15, 0.18, hLow + 0.06, 5, RURAL.brassBright, Math.cos(cornerA) * (drumR + 0.08), t3Y, Math.sin(cornerA) * (drumR + 0.08));
      b.cyl(0.13, 0.16, hUp + 0.04, 5, RURAL.brassBright, Math.cos(cornerA) * (drumR - 0.10), t3Y + hLow + 0.24, Math.sin(cornerA) * (drumR - 0.10));
      // Articulated travertine/limestone-framed dark clerestory lancets on all 8 octagonal faces (ZERO yellow rectangles!)
      addOctagonalDrumWindow(b, faceA, lowApothem, t3Y + hLow * 0.17, 0.88, hLow * 0.52, RURAL.travertine);
      addOctagonalDrumWindow(b, faceA, upApothem, t3Y + hLow + 0.24 + hUp * 0.17, 0.74, hUp * 0.52, PALETTE.stoneLight);
    }
    b.cyl(drumR + 0.16, drumR - 0.04, 0.34, 8, PALETTE.plasterCream, 0, t3Y + drumH + 0.24, 0, 0, Math.PI / 8);
    b.cyl(drumR + 0.24, drumR + 0.18, 0.16, 8, RURAL.brassBright, 0, t3Y + drumH + 0.58, 0, 0, Math.PI / 8);
  } else {
    b.cyl(drumR, drumR + 0.10, drumH, 8, PALETTE.plasterCream, 0, t3Y, 0, 0, Math.PI / 8);
    b.cyl(drumR + 0.05, drumR + 0.07, 0.38, 8, RURAL.lapisDeep, 0, t3Y + drumH - 0.38, 0, 0, Math.PI / 8);
    const singleApothem = (drumR + 0.05) * octCos;
    for (let i = 0; i < 8; i++) {
      const faceA = (i / 8) * Math.PI * 2;
      const cornerA = faceA + Math.PI / 8;
      b.cyl(0.15, 0.18, drumH + 0.04, 5, RURAL.brassBright, Math.cos(cornerA) * (drumR + 0.08), t3Y, Math.sin(cornerA) * (drumR + 0.08));
      addOctagonalDrumWindow(b, faceA, singleApothem, t3Y + drumH * 0.19, 0.88, drumH * 0.54, PALETTE.stoneLight);
    }
    b.cyl(drumR + 0.32, drumR + 0.12, 0.34, 8, PALETTE.plasterCream, 0, t3Y + drumH, 0, 0, Math.PI / 8);
    b.cyl(drumR + 0.40, drumR + 0.34, 0.16, 8, RURAL.brassBright, 0, t3Y + drumH + 0.34, 0, 0, Math.PI / 8);
  }

  // Colossal 16-Facet Curved-Rib Imperial Grand Dome (`roof`) + 8 Smooth 4-Segment Geodesic Burnished-Brass Meridian Ribs!
  const domeY = t3Y + drumH + (spec.hasDoubleDrum ? 0.70 : 0.46);
  const effDomeR = spec.hasDoubleDrum ? domeR - 0.04 : domeR;
  r.dome(effDomeR, 16, PALETTE.whiteRoofBase, 0, domeY, 0, domeScaleY);
  const domePeakH = effDomeR * domeScaleY;
  addGeodesicDomeRibs(
    b,
    0,
    domeY,
    0,
    effDomeR,
    domeScaleY,
    8,
    0.14,
    0.15,
    0.04,
    [Math.PI * 0.505, Math.PI * 0.405, Math.PI * 0.270, Math.PI * 0.175, Math.PI * 0.105],
  );

  // Pillared Burnished-Brass & Limestone Lantern Cupola (`dark recessed glass` — crisp in daylight!)
  const cupBaseY = domeY + domePeakH - 0.32;
  b.cyl(0.96, 1.28, 0.66, 8, RURAL.brassBright, 0, cupBaseY, 0);
  b.cyl(0.68, 0.68, cupolaH, 8, PALETTE.windowDark, 0, cupBaseY + 0.64, 0);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    b.cyl(0.08, 0.09, cupolaH + 0.08, 5, RURAL.brassBright, Math.cos(a) * 0.76, cupBaseY + 0.62, Math.sin(a) * 0.76);
  }
  b.cyl(0.92, 0.92, 0.18, 8, RURAL.brassBright, 0, cupBaseY + 0.64 + cupolaH, 0);

  // Rotating Multi-Ring Gilded Brass Celestial Astrolabe Crown (`animated: spinY`)!
  const astroPivotY = cupBaseY + 0.64 + cupolaH + 0.54;
  const astroPivot: readonly [number, number, number] = [0, astroPivotY, 0];
  const anim = new MeshComposer();
  brassRing(anim, astroR, 0.15, 16, RURAL.brassBright, 0, 0, 0, 0.50, 0.16);
  brassRing(anim, astroR * 0.79, 0.13, 14, PALETTE.brass, 0, 0, 0, -0.60, -0.32);
  brassRing(anim, astroR * 0.56, 0.11, 12, RURAL.brassBright, 0, 0, 0, 0.14, 0.90);
  if (spec.hasExtraAstrolabeRing) {
    brassRing(anim, astroR * 1.08, 0.13, 18, RURAL.brassBright, 0, 0, 0, -0.34, 0.36);
  }
  // Sculpted Burnished-Gold Solar Core & Celestial Axis Finial Needle (ZERO bright neon yellow!)
  anim.dodeca(0.46, RURAL.brassBright, 0, 0, 0, 0.95, 1.38, 0.95);
  const needleH = Math.min(3.55, Math.max(2.6, (boundsH - astroPivotY) * 1.15));
  anim.cyl(0.055, 0.085, needleH, 6, RURAL.brassBright, 0, -0.78, 0);
  anim.cone(0.19, 0.44, 4, RURAL.brassBright, 0, needleH - 0.80, 0, Math.PI / 4);

  return finalizeClassicBundle(
    id,
    b,
    r,
    { width: boundsW, depth: boundsW, height: boundsH },
    {
      geometry: anim.build(),
      pivot: astroPivot,
      mode: "spinY",
    },
  );
}

const CASTLE_TIER_SPECS: readonly CastleTierSpec[] = [
  {
    id: "castleL4",
    plinthW: 16.8, wallY: 1.36, wallH: 4.30,
    cornerTowerH: 5.35, cornerBelfryH: 2.20, cornerSpireH: 2.80,
    t2aH: 5.20, t2bH: 4.18, t2cH: 2.80, drumH: 2.75,
    domeR: 3.34, domeScaleY: 1.03, cupolaH: 0.86, astroR: 2.18,
    boundsW: 17.2, boundsH: 26.6,
    hasBarbicanTurrets: false, hasCurtainArcades: false, hasRoyalWings: false,
    hasObservatoryTurrets: false, hasDomedBelvederes: false, hasDoubleDrum: false,
    hasFlyingButtresses: false, hasExtraAstrolabeRing: false,
  },
  {
    id: "castleL5",
    plinthW: 17.0, wallY: 1.40, wallH: 4.44,
    cornerTowerH: 5.65, cornerBelfryH: 2.38, cornerSpireH: 2.95,
    t2aH: 5.45, t2bH: 4.35, t2cH: 2.98, drumH: 3.05,
    domeR: 3.40, domeScaleY: 1.05, cupolaH: 0.94, astroR: 2.26,
    boundsW: 17.4, boundsH: 27.8,
    hasBarbicanTurrets: true, hasCurtainArcades: true, hasRoyalWings: false,
    hasObservatoryTurrets: false, hasDomedBelvederes: false, hasDoubleDrum: false,
    hasFlyingButtresses: false, hasExtraAstrolabeRing: false,
  },
  {
    id: "castleL6",
    plinthW: 17.0, wallY: 1.44, wallH: 4.56,
    cornerTowerH: 5.95, cornerBelfryH: 2.54, cornerSpireH: 3.12,
    t2aH: 5.72, t2bH: 4.54, t2cH: 3.18, drumH: 3.35,
    domeR: 3.46, domeScaleY: 1.08, cupolaH: 1.04, astroR: 2.34,
    boundsW: 17.4, boundsH: 29.2,
    hasBarbicanTurrets: true, hasCurtainArcades: true, hasRoyalWings: true,
    hasObservatoryTurrets: false, hasDomedBelvederes: false, hasDoubleDrum: false,
    hasFlyingButtresses: false, hasExtraAstrolabeRing: false,
  },
  {
    id: "castleL7",
    plinthW: 17.2, wallY: 1.48, wallH: 4.68,
    cornerTowerH: 6.28, cornerBelfryH: 2.72, cornerSpireH: 3.28,
    t2aH: 6.02, t2bH: 4.74, t2cH: 3.38, drumH: 3.65,
    domeR: 3.52, domeScaleY: 1.10, cupolaH: 1.14, astroR: 2.42,
    boundsW: 17.5, boundsH: 30.5,
    hasBarbicanTurrets: true, hasCurtainArcades: true, hasRoyalWings: true,
    hasObservatoryTurrets: true, hasDomedBelvederes: false, hasDoubleDrum: false,
    hasFlyingButtresses: false, hasExtraAstrolabeRing: false,
  },
  {
    id: "castleL8",
    plinthW: 17.2, wallY: 1.52, wallH: 4.78,
    cornerTowerH: 6.62, cornerBelfryH: 2.90, cornerSpireH: 3.45,
    t2aH: 6.26, t2bH: 4.92, t2cH: 3.52, drumH: 3.92,
    domeR: 3.56, domeScaleY: 1.12, cupolaH: 1.24, astroR: 2.48,
    boundsW: 17.5, boundsH: 32.0,
    hasBarbicanTurrets: true, hasCurtainArcades: true, hasRoyalWings: true,
    hasObservatoryTurrets: true, hasDomedBelvederes: true, hasDoubleDrum: true,
    hasFlyingButtresses: false, hasExtraAstrolabeRing: false,
  },
  {
    id: "castleL9",
    plinthW: 17.4, wallY: 1.56, wallH: 4.86,
    cornerTowerH: 6.96, cornerBelfryH: 3.08, cornerSpireH: 3.62,
    t2aH: 6.52, t2bH: 5.10, t2cH: 3.70, drumH: 4.24,
    domeR: 3.60, domeScaleY: 1.14, cupolaH: 1.34, astroR: 2.54,
    boundsW: 17.6, boundsH: 33.4,
    hasBarbicanTurrets: true, hasCurtainArcades: true, hasRoyalWings: true,
    hasObservatoryTurrets: true, hasDomedBelvederes: true, hasDoubleDrum: true,
    hasFlyingButtresses: true, hasExtraAstrolabeRing: false,
  },
  {
    id: "castleL10",
    plinthW: 17.4, wallY: 1.60, wallH: 4.96,
    cornerTowerH: 7.34, cornerBelfryH: 3.28, cornerSpireH: 3.82,
    t2aH: 6.76, t2bH: 5.30, t2cH: 3.88, drumH: 4.56,
    domeR: 3.64, domeScaleY: 1.16, cupolaH: 1.44, astroR: 2.62,
    boundsW: 17.6, boundsH: 34.8,
    hasBarbicanTurrets: true, hasCurtainArcades: true, hasRoyalWings: true,
    hasObservatoryTurrets: true, hasDomedBelvederes: true, hasDoubleDrum: true,
    hasFlyingButtresses: true, hasExtraAstrolabeRing: true,
  },
];

// ================================================================================
// 6. HARBORS (`harborL4`, `harborL7`, `harborL10`) — Continuing Beloved `buildHarbor()` DNA!
// ================================================================================

/** Compact sculpted moored wooden merchant trading cog resting cleanly beside the river pier. */
function addMooredMerchantCog(b: MeshComposer, x: number, y: number, z: number, withTallSail = false): void {
  // Stepped curved dark-oak & cedar hull grounded cleanly at y = 0.04
  b.box(2.96, 0.42, 1.38, PALETTE.timberDark, x + 0.08, y, z);
  b.box(3.26, 0.36, 1.62, PALETTE.timberMid, x + 0.06, y + 0.40, z);
  // Sculpted forward-tapering wooden prow (-X) with curved stempost & angled cedar bowsprit spar!
  b.box(0.46, 0.38, 0.98, PALETTE.timberDark, x - 1.56, y + 0.04, z);
  b.box(0.40, 0.34, 0.56, PALETTE.timberDark, x - 1.90, y + 0.08, z);
  b.box(0.50, 0.38, 1.18, PALETTE.timberMid, x - 1.72, y + 0.40, z);
  b.box(0.40, 0.40, 0.68, PALETTE.timberMid, x - 2.06, y + 0.44, z);
  centeredBox(b, 0.14, 0.72, 0.24, PALETTE.timberDark, x - 2.22, y + 0.76, z, 0, 0, 0.36);
  centeredCyl(b, 0.042, 0.062, 0.84, 6, PALETTE.timberLight, x - 2.22, y + 1.04, z, 0, 0, 1.12);
  // Port & starboard gunwale sheer rails framing recessed plank deck
  b.box(2.74, 0.14, 0.11, PALETTE.timberDark, x - 0.12, y + 0.76, z - 0.74);
  b.box(2.74, 0.14, 0.11, PALETTE.timberDark, x - 0.12, y + 0.76, z + 0.74);
  // Raised stern quarterdeck cabin (+X) with dark recessed portholes & overhanging rail
  b.box(1.04, 0.56, 1.46, PALETTE.timberLight, x + 1.12, y + 0.74, z);
  b.box(1.10, 0.10, 1.52, PALETTE.timberDark, x + 1.12, y + 1.28, z);
  for (const px of [x + 0.88, x + 1.32]) {
    b.box(0.20, 0.22, 0.05, PALETTE.windowDark, px, y + 0.94, z + 0.745);
    b.box(0.20, 0.22, 0.05, PALETTE.windowDark, px, y + 0.94, z - 0.745);
  }
  // Plank deck & amidships cargo crates/barrels
  b.box(2.15, 0.12, 1.34, RURAL.woodCutEnd, x - 0.32, y + 0.68, z);
  woodenCrate(b, x - 0.62, y + 0.80, z + 0.12, 0.44, 0.12);
  oakBarrel(b, x + 0.22, y + 0.80, z - 0.22, 0.92, false);
  // Central cedar mast, yardarm & furled or billowing cream linen sail + crimson pennant
  const mastH = withTallSail ? 4.25 : 3.45;
  b.cyl(0.08, 0.12, mastH, 7, PALETTE.timberDark, x - 0.10, y + 0.74, z);
  b.box(0.11, 0.11, 2.22, PALETTE.timberMid, x - 0.10, y + 2.86, z, -0.32);
  if (withTallSail) {
    centeredBox(b, 0.14, 1.58, 2.08, PALETTE.clothCream, x - 0.26, y + 2.12, z, 0, -0.32, 0.18);
    b.box(0.09, 0.09, 1.58, PALETTE.timberMid, x - 0.10, y + 3.74, z, -0.32);
    centeredBox(b, 0.12, 0.82, 1.48, PALETTE.clothCream, x - 0.24, y + 3.34, z, 0, -0.32, 0.14);
  } else {
    // Neatly furled cream canvas sail roll lashed beneath yardarm
    centeredCyl(b, 0.18, 0.18, 2.08, 7, PALETTE.clothCream, x - 0.10, y + 2.74, z, Math.PI / 2, -0.32, 0);
  }
  b.box(0.74, 0.26, 0.05, PALETTE.clothCrimson, x + 0.26, y + mastH + 0.52, z);
}

/** Shared dressed-stone seawall quay (`+X`) + planked timber wharf decking (`-X`) + pilings & coiled-rope bollards. */
function addHarborQuayAndPier(b: MeshComposer, widthScale = 1.0, hasLapisTrim = false): void {
  const quayD = 7.8 * widthScale;
  // Eastern dressed-stone seawall embankment (+X)
  b.box(4.78, 0.78, quayD, PALETTE.stoneMid, 2.66, 0, 0);
  b.box(4.88, 0.14, quayD + 0.12, RURAL.travertine, 2.66, 0.74, 0);
  if (hasLapisTrim) {
    b.box(4.84, 0.18, quayD + 0.06, RURAL.lapisDeep, 2.66, 0.54, 0);
  }
  b.box(0.58, 0.42, 1.42, PALETTE.stoneDark, 0.24, 0, 2.92);

  // Individual-plank oak timber wharf pier jutting into the river (-X), terminating cleanly at stone seawall edge (+0.22)!
  for (const sz of [-3.22, -1.78, -0.34]) {
    b.box(5.04, 0.16, 0.22, PALETTE.timberDark, -2.30, 0.56, sz);
  }
  for (let i = 0; i < 11; i++) {
    const px = -4.64 + i * 0.45;
    const shade = i % 3 === 0 ? PALETTE.timberLight : i % 3 === 1 ? PALETTE.timberMid : RURAL.woodCutEnd;
    b.box(0.37, 0.12, 3.46 + (i % 2) * 0.08, shade, px, 0.72, -1.78);
  }
  // South quay apron boardwalk starting cleanly SOUTH of main pier (`z >= 0.22`) and flush with seawall edge (`x <= +0.22`, zero plank Z-fighting!)
  b.box(0.18, 0.16, 3.74, PALETTE.timberDark, -0.58, 0.56, 1.98);
  b.box(0.18, 0.16, 3.74, PALETTE.timberDark, 0.04, 0.56, 1.98);
  for (let i = 0; i < 8; i++) {
    const pz = 0.22 + i * 0.48;
    b.box(0.96 + (i % 2) * 0.04, 0.12, 0.39, i % 2 === 0 ? PALETTE.timberLight : PALETTE.timberMid, -0.28, 0.72, pz);
  }
  // Sturdy timber pilings grounded cleanly at y = 0 and seated flush beneath the plank deck (`h = 0.72`, zero deck pokethrough!)
  for (const px of [-4.56, -3.12, -1.68, -0.34]) {
    for (const pz of [-3.28, -1.78, -0.28]) {
      b.cyl(0.15, 0.17, 0.72, 6, PALETTE.timberDark, px, 0, pz);
    }
  }
  for (const pz of [0.88, 2.30, 3.62]) {
    b.cyl(0.15, 0.17, 0.72, 6, PALETTE.timberDark, -0.58, 0, pz);
  }
  for (const [bx, bz] of [[-4.46, -0.34], [-2.58, -0.34], [-0.52, 1.22], [-0.52, 3.32]] as const) {
    b.cyl(0.12, 0.14, 0.46, 6, PALETTE.iron, bx, 0.84, bz);
    b.cyl(0.22, 0.24, 0.09, 7, PALETTE.clothCream, bx, 0.84, bz);
  }
}

/** Harbor L4: Sunlit Stone-and-Timber Customs Harbor — 2-story customs house, arched boat-slip portico, animated cargo jib crane & moored cog! */
function buildHarborL4(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  addHarborQuayAndPier(b, 1.0, false);

  // Eastern 2-Story Dressed-Stone & Half-Timbered Customs House with overhanging hipped tiled roof!
  const hx = 2.94;
  const hz = -0.82;
  b.plinth(3.62, 4.72, 0.22, PALETTE.stoneDark, hx, 0.86, hz);
  timberFramedBox(b, 3.30, 3.38, 4.40, hx, 1.08, hz, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.56,
    midBeamY: 1.62,
    quoins: true,
  });
  // West-facing & South-facing Customs Portals, dark shuttered windows, awnings & cargo hoist beam!
  archedDoorway(b, hx - 1.65, 1.08, hz - 0.68, 1.12, 1.42, "-x", { frameColor: PALETTE.stoneLight });
  framedWindow(b, hx - 1.65, 1.54, hz + 1.08, 0.56, 0.60, "-x", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  framedWindow(b, hx - 1.65, 3.04, hz - 1.02, 0.54, 0.62, "-x", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  framedWindow(b, hx - 1.65, 3.04, hz + 0.96, 0.54, 0.62, "-x", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  archedDoorway(b, hx - 0.58, 1.08, hz + 2.20, 0.92, 1.24, "+z", { frameColor: PALETTE.stoneLight });
  framedWindow(b, hx + 0.74, 1.48, hz + 2.20, 0.54, 0.58, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  framedWindow(b, hx - 0.72, 3.04, hz + 2.20, 0.52, 0.62, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  framedWindow(b, hx + 0.72, 3.04, hz + 2.20, 0.52, 0.62, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  terracottaAwning(b, hx - 1.98, 2.54, hz + 1.08, 1.12, 0.68, "-x");
  terracottaAwning(b, hx + 0.74, 2.46, hz + 2.52, 1.04, 0.64, "+z");
  b.box(0.14, 0.14, 0.88, PALETTE.timberDark, hx - 0.58, 4.16, hz + 2.56);
  b.cyl(0.11, 0.11, 0.08, 8, PALETTE.brass, hx - 0.58, 4.02, hz + 2.90);
  hippedRoofWithEaves(b, r, 3.38, 4.46, 4.48, 1.54, hx, hz, { overhang: 0.46, ridgeW: 0.52, ridgeD: 2.24 });
  corbelledChimney(b, hx + 0.96, 4.52, hz - 1.46, 0.48, 1.88, PALETTE.brickWarm);

  // Main Pier: Stone Crane Pedestal + Animated Pivoting Harbor Cargo Jib Crane (`swayY`)!
  const cx = -1.96;
  const cz = -1.78;
  b.box(1.16, 0.68, 1.16, PALETTE.stoneDark, cx, 0.84, cz);
  b.box(1.24, 0.12, 1.24, RURAL.travertine, cx, 1.50, cz);
  b.box(0.26, 2.76, 0.26, PALETTE.timberDark, cx, 1.58, cz);
  const animated = buildJibCraneBoom(1.98, 1.22, 1.78, [cx, 4.30, cz]);

  // Moored wooden trading cog beside South berth + dockside amphorae, barrels, crates & sacks!
  addMooredMerchantCog(b, -2.62, 0.04, 2.02, false);
  woodenCrate(b, 2.05, 0.88, 2.42, 0.58, 0.16);
  woodenCrate(b, 2.78, 0.88, 2.62, 0.52, -0.22);
  woodenCrate(b, 2.38, 1.46, 2.52, 0.48, 0.28);
  oakBarrel(b, 0.92, 0.88, 2.22, 1.05, false);
  oakBarrel(b, 0.92, 0.88, 2.92, 1.05, false);
  terracottaPot(b, 1.56, 0.88, 2.68, 1.25);
  flourSack(b, -3.68, 0.84, -2.42, 1.12);
  flourSack(b, -3.14, 0.84, -2.60, 1.05);

  return finalizeClassicBundle("harborL4", b, r, { width: 10.6, depth: 8.6, height: 7.2 }, animated);
}

/** Harbor L7: High-Guild River Port & Beacon Quay — grand customs exchange, warm octagonal stone harbor beacon tower & animated brass jib crane! */
function buildHarborL7(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  addHarborQuayAndPier(b, 1.04, false);

  // Eastern 2.5-Story Grand Guild Customs Exchange with arched waterfront arcade & overhanging hipped roof!
  const hx = 2.96;
  const hz = -0.68;
  b.plinth(3.78, 5.18, 0.26, PALETTE.stoneDark, hx, 0.86, hz);
  timberFramedBox(b, 3.46, 4.12, 4.86, hx, 1.12, hz, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.72,
    midBeamY: 1.78,
    quoins: true,
  });
  // Waterfront stone colonnade porch facing river (-X)
  for (const cz of [hz - 1.88, hz - 0.62, hz + 0.62, hz + 1.88]) {
    classicalColumn(b, hx - 2.02, 1.12, cz, 0.14, 1.62);
  }
  b.box(0.62, 0.14, 4.38, RURAL.travertine, hx - 1.92, 2.74, hz);
  archedDoorway(b, hx - 1.73, 1.12, hz - 0.62, 1.16, 1.48, "-x", { frameColor: RURAL.travertine });
  for (const wz of [hz - 1.42, hz, hz + 1.42]) {
    framedWindow(b, hx - 1.73, 3.36, wz, 0.56, 0.66, "-x", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  }
  // Rich South (+Z) dockside Customs Exchange facade (cargo portal, tally window, striped awning & hoist beam!)
  archedDoorway(b, hx - 0.58, 1.12, hz + 2.43, 0.96, 1.30, "+z", { frameColor: RURAL.travertine });
  framedWindow(b, hx + 0.78, 1.58, hz + 2.43, 0.56, 0.62, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  framedWindow(b, hx - 0.76, 3.36, hz + 2.43, 0.54, 0.66, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  framedWindow(b, hx + 0.76, 3.36, hz + 2.43, 0.54, 0.66, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  stripedAwning(b, r, hx - 2.04, 2.52, hz + 1.18, 1.48, 0.78, 0.88, "-x");
  stripedAwning(b, r, hx + 0.78, 2.62, hz + 2.74, 1.18, 0.68, 0.88, "+z");
  b.box(0.15, 0.15, 0.96, PALETTE.timberDark, hx - 0.58, 4.72, hz + 2.82);
  b.cyl(0.12, 0.12, 0.08, 8, RURAL.brassBright, hx - 0.58, 4.56, hz + 3.18);
  hippedRoofWithEaves(b, r, 3.54, 5.24, 4.94, 1.68, hx, hz, { overhang: 0.48, ridgeW: 0.56, ridgeD: 2.56 });
  corbelledChimney(b, hx + 1.04, 5.30, hz - 1.66, 0.52, 2.08, PALETTE.brickWarm);

  // NW Pier Head: Warm Octagonal Dressed-Stone Harbor Beacon Tower (`y = 0.84..8.48`, crisp dark lantern arches!)
  const bx = -4.18;
  const bz = -2.42;
  b.cyl(0.86, 1.02, 1.46, 8, PALETTE.stoneDark, bx, 0.84, bz, 0, Math.PI / 8);
  b.cyl(0.76, 0.84, 3.24, 8, PALETTE.plasterWarm, bx, 2.30, bz, 0, Math.PI / 8);
  b.cyl(0.96, 0.82, 0.24, 8, RURAL.travertine, bx, 5.52, bz, 0, Math.PI / 8);
  b.cyl(1.00, 1.00, 0.12, 8, PALETTE.brass, bx, 5.76, bz, 0, Math.PI / 8);
  b.cyl(0.60, 0.60, 1.04, 8, PALETTE.windowDark, bx, 5.88, bz);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    b.cyl(0.06, 0.07, 1.08, 5, PALETTE.stoneLight, bx + Math.cos(a) * 0.66, 5.86, bz + Math.sin(a) * 0.66);
  }
  r.cone(0.96, 1.24, 8, PALETTE.whiteRoofBase, bx, 6.92, bz, Math.PI / 8);
  b.cyl(0.05, 0.08, 0.54, 6, RURAL.brassBright, bx, 8.14, bz);

  // Central Pier: Dressed-Stone & Brass Crane Pedestal + Animated Pivoting Harbor Jib Crane (`swayY`)!
  const cx = -1.68;
  const cz = -1.68;
  b.box(1.28, 1.12, 1.28, PALETTE.stoneDark, cx, 0.84, cz);
  b.box(1.38, 0.14, 1.38, RURAL.travertine, cx, 1.94, cz);
  b.box(0.28, 3.04, 0.28, PALETTE.timberDark, cx, 2.04, cz);
  const animated = buildJibCraneBoom(2.14, 1.32, 2.02, [cx, 5.04, cz]);

  // Moored wooden merchant cog + dockside cargo yards
  addMooredMerchantCog(b, -2.66, 0.04, 2.12, true);
  woodenCrate(b, 2.10, 0.88, 2.74, 0.60, 0.14);
  woodenCrate(b, 2.86, 0.88, 2.94, 0.54, -0.18);
  woodenCrate(b, 2.46, 1.48, 2.84, 0.48, 0.28);
  oakBarrel(b, 0.92, 0.88, 2.44, 1.08, false);
  oakBarrel(b, 0.92, 0.88, 3.16, 1.08, false);
  terracottaPot(b, 1.56, 0.88, 2.98, 1.30);
  lumberStack(b, -2.72, 0.84, -2.86, 1.14, 3, 0.04);

  return finalizeClassicBundle("harborL7", b, r, { width: 10.8, depth: 8.8, height: 8.9 }, animated);
}

/** Harbor L10: Apex Sovereign River Port & Grand Pharos — 3-story Sovereign Customs Palace, tall stone & lapis Pharos Beacon Tower & animated brass jib crane! */
function buildHarborL10(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  addHarborQuayAndPier(b, 1.08, true);

  // Eastern 3-Story Sovereign Customs Palace with double-tier overhanging tiled hipped roofs & brass cupola!
  const hx = 2.98;
  const hz = -0.62;
  b.plinth(3.92, 5.56, 0.30, PALETTE.stoneDark, hx, 0.86, hz);
  timberFramedBox(b, 3.60, 5.14, 5.24, hx, 1.16, hz, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.84,
    midBeamY: 1.90,
    quoins: true,
  });
  // Monumental Waterfront Stone Colonnade Arcade facing river (-X)
  for (const cz of [hz - 2.04, hz - 0.68, hz + 0.68, hz + 2.04]) {
    classicalColumn(b, hx - 2.12, 1.16, cz, 0.15, 1.76);
  }
  b.box(0.66, 0.16, 4.78, RURAL.travertine, hx - 2.02, 2.92, hz);
  archedDoorway(b, hx - 1.80, 1.16, hz - 0.68, 1.22, 1.54, "-x", { frameColor: RURAL.travertine });
  for (const wz of [hz - 1.52, hz, hz + 1.52]) {
    framedWindow(b, hx - 1.80, 3.46, wz, 0.56, 0.66, "-x", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
    framedWindow(b, hx - 1.80, 4.78, wz, 0.54, 0.64, "-x", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  }
  // Monumental South (+Z) dockside Customs Palace facade (arched portal, twin balconies/windows & striped awning!)
  archedDoorway(b, hx - 0.62, 1.16, hz + 2.62, 1.02, 1.38, "+z", { frameColor: RURAL.travertine });
  framedWindow(b, hx + 0.82, 1.62, hz + 2.62, 0.56, 0.64, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  for (const wx of [hx - 0.80, hx + 0.80]) {
    framedWindow(b, wx, 3.46, hz + 2.62, 0.56, 0.66, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
    framedWindow(b, wx, 4.78, hz + 2.62, 0.54, 0.64, "+z", { shutters: true, shutterColor: WS_ACCENT.shutterBlue });
  }
  b.box(3.72, 0.14, 0.24, RURAL.travertine, hx, 4.38, hz + 2.70);
  stripedAwning(b, r, hx - 2.14, 2.66, hz + 1.28, 1.56, 0.82, 0.88, "-x");
  stripedAwning(b, r, hx + 0.82, 2.74, hz + 2.94, 1.24, 0.72, 0.88, "+z");
  // Subtle royal Babylonian lapis & gilded brass cornice crowning the Customs Palace
  b.box(3.72, 0.28, 5.36, RURAL.lapisDeep, hx, 5.98, hz);
  b.box(3.78, 0.10, 5.42, RURAL.brassBright, hx, 6.26, hz);
  hippedRoofWithEaves(b, r, 3.74, 6.36, 5.38, 1.78, hx, hz, { overhang: 0.52, ridgeW: 0.60, ridgeD: 2.78 });
  // Crown brass-trimmed octagonal Customs Lantern Cupola (`y = 8.10..9.88`)
  b.cyl(0.66, 0.72, 0.78, 8, PALETTE.plasterCream, hx, 8.08, hz);
  b.cyl(0.78, 0.78, 0.12, 8, RURAL.brassBright, hx, 8.84, hz);
  r.cone(0.88, 0.76, 8, PALETTE.whiteRoofBase, hx, 8.94, hz);
  b.cyl(0.05, 0.08, 0.42, 6, RURAL.brassBright, hx, 9.68, hz);

  // NW Pier Head: Commanding Stepped Stone & Lapis-Frieze Grand Harbor Pharos Beacon Tower (`y = 0.84..10.32`!)
  const bx = -4.22;
  const bz = -2.48;
  b.cyl(0.98, 1.14, 1.78, 8, PALETTE.stoneDark, bx, 0.84, bz, 0, Math.PI / 8);
  b.cyl(0.84, 0.94, 4.24, 8, PALETTE.plasterWarm, bx, 2.62, bz, 0, Math.PI / 8);
  b.cyl(0.90, 0.90, 0.34, 8, RURAL.lapisDeep, bx, 6.46, bz, 0, Math.PI / 8);
  b.cyl(1.12, 0.94, 0.28, 8, RURAL.travertine, bx, 6.80, bz, 0, Math.PI / 8);
  b.cyl(1.18, 1.18, 0.14, 8, RURAL.brassBright, bx, 7.08, bz, 0, Math.PI / 8);
  // Pillared brass-and-stone beacon gallery with crisp dark lantern interior
  b.cyl(0.66, 0.66, 1.24, 8, PALETTE.windowDark, bx, 7.22, bz);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    b.cyl(0.065, 0.075, 1.28, 5, RURAL.brassBright, bx + Math.cos(a) * 0.74, 7.20, bz + Math.sin(a) * 0.74);
  }
  r.cone(1.06, 1.38, 8, PALETTE.whiteRoofBase, bx, 8.46, bz, Math.PI / 8);
  b.cyl(0.055, 0.085, 0.56, 6, RURAL.brassBright, bx, 9.82, bz);
  octa(b, 0.16, RURAL.brassBright, bx, 10.42, bz, 0.9, 1.3, 0.9);

  // Central Pier: Monumental Dressed-Stone & Brass Crane Pedestal + Animated Pivoting Jib Crane (`swayY`)!
  const cx = -1.62;
  const cz = -1.68;
  b.box(1.42, 1.56, 1.42, PALETTE.stoneDark, cx, 0.84, cz);
  b.box(1.50, 0.20, 1.50, RURAL.lapisDeep, cx, 2.20, cz);
  b.box(1.56, 0.14, 1.56, RURAL.travertine, cx, 2.40, cz);
  b.box(0.30, 3.36, 0.30, PALETTE.timberDark, cx, 2.50, cz);
  const animated = buildJibCraneBoom(2.32, 1.44, 2.28, [cx, 5.82, cz]);

  // Moored wooden caravel trading ship + rich dockside amphorae, wine barrels, timber & crates
  addMooredMerchantCog(b, -2.72, 0.04, 2.22, true);
  woodenCrate(b, 2.14, 0.88, 2.94, 0.62, 0.14);
  woodenCrate(b, 2.92, 0.88, 3.12, 0.56, -0.18);
  woodenCrate(b, 2.52, 1.50, 3.04, 0.50, 0.26);
  oakBarrel(b, 0.92, 0.88, 2.64, 1.12, false);
  oakBarrel(b, 0.92, 0.88, 3.38, 1.12, false);
  terracottaPot(b, 1.58, 0.88, 3.18, 1.35);
  lumberStack(b, -2.68, 0.84, -2.86, 1.14, 3, 0.04);
  cypressTree(b, 4.42, 0.88, 3.24, 2.4, true);

  return finalizeClassicBundle("harborL10", b, r, { width: 11.2, depth: 9.2, height: 10.7 }, animated);
}

// ================================================================================
// Public Export — All 38 Hand-Crafted Classic ERiDU Countryside, Castle & Harbor Tiers
// ================================================================================

const CASTLE_BUILDER_MAP = Object.fromEntries(
  CASTLE_TIER_SPECS.map((spec) => [spec.id, () => buildSovereignCastleTier(spec)]),
) as Record<"castleL4" | "castleL5" | "castleL6" | "castleL7" | "castleL8" | "castleL9" | "castleL10", () => AssetBundle>;

export const CLASSIC_EXTRACTOR_CASTLE_BUILDERS: Record<ClassicExtractorCastleKey, () => AssetBundle> = {
  farmL4: buildFarmL4,
  farmL5: buildFarmL5,
  farmL6: buildFarmL6,
  farmL7: buildFarmL7,
  farmL8: buildFarmL8,
  farmL9: buildFarmL9,
  farmL10: buildFarmL10,
  flaxFieldL4: buildFlaxFieldL4,
  flaxFieldL5: buildFlaxFieldL5,
  flaxFieldL6: buildFlaxFieldL6,
  flaxFieldL7: buildFlaxFieldL7,
  flaxFieldL8: buildFlaxFieldL8,
  flaxFieldL9: buildFlaxFieldL9,
  flaxFieldL10: buildFlaxFieldL10,
  clayPitL4: buildClayPitL4,
  clayPitL5: buildClayPitL5,
  clayPitL6: buildClayPitL6,
  clayPitL7: buildClayPitL7,
  clayPitL8: buildClayPitL8,
  clayPitL9: buildClayPitL9,
  clayPitL10: buildClayPitL10,
  woodlotL4: buildWoodlotL4,
  woodlotL5: buildWoodlotL5,
  woodlotL6: buildWoodlotL6,
  woodlotL7: buildWoodlotL7,
  woodlotL8: buildWoodlotL8,
  woodlotL9: buildWoodlotL9,
  woodlotL10: buildWoodlotL10,
  ...CASTLE_BUILDER_MAP,
  harborL4: buildHarborL4,
  harborL7: buildHarborL7,
  harborL10: buildHarborL10,
};

export function buildClassicExtractorCastleTiers(): Record<ClassicExtractorCastleKey, AssetBundle> {
  const castles = {} as Record<
    "castleL4" | "castleL5" | "castleL6" | "castleL7" | "castleL8" | "castleL9" | "castleL10",
    AssetBundle
  >;
  for (const spec of CASTLE_TIER_SPECS) {
    castles[spec.id as keyof typeof castles] = buildSovereignCastleTier(spec);
  }

  return {
    farmL4: buildFarmL4(),
    farmL5: buildFarmL5(),
    farmL6: buildFarmL6(),
    farmL7: buildFarmL7(),
    farmL8: buildFarmL8(),
    farmL9: buildFarmL9(),
    farmL10: buildFarmL10(),
    flaxFieldL4: buildFlaxFieldL4(),
    flaxFieldL5: buildFlaxFieldL5(),
    flaxFieldL6: buildFlaxFieldL6(),
    flaxFieldL7: buildFlaxFieldL7(),
    flaxFieldL8: buildFlaxFieldL8(),
    flaxFieldL9: buildFlaxFieldL9(),
    flaxFieldL10: buildFlaxFieldL10(),
    clayPitL4: buildClayPitL4(),
    clayPitL5: buildClayPitL5(),
    clayPitL6: buildClayPitL6(),
    clayPitL7: buildClayPitL7(),
    clayPitL8: buildClayPitL8(),
    clayPitL9: buildClayPitL9(),
    clayPitL10: buildClayPitL10(),
    woodlotL4: buildWoodlotL4(),
    woodlotL5: buildWoodlotL5(),
    woodlotL6: buildWoodlotL6(),
    woodlotL7: buildWoodlotL7(),
    woodlotL8: buildWoodlotL8(),
    woodlotL9: buildWoodlotL9(),
    woodlotL10: buildWoodlotL10(),
    ...castles,
    harborL4: buildHarborL4(),
    harborL7: buildHarborL7(),
    harborL10: buildHarborL10(),
  };
}
