import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  ConeGeometry,
  DodecahedronGeometry,
  IcosahedronGeometry,
} from "three";
import { buildProduction } from "./workshops";
import { parcelSeed, type Masonry } from "../masonry";
import { MeshComposer, PALETTE, PORT, PortBuilding, type Point } from "./builder";
import type { AssetBundle, AssetRegistry } from "./types";

export type ExtractorAndWorldAssetKey =
  | "farmL1"
  | "farmL2"
  | "farmL3"
  | "flaxFieldL1"
  | "flaxFieldL2"
  | "flaxFieldL3"
  | "clayPitL1"
  | "clayPitL2"
  | "clayPitL3"
  | "woodlotL1"
  | "woodlotL2"
  | "woodlotL3"
  | "castle"
  | "harbor"
  | "monumentMarket"
  | "monumentTavern"
  | "monumentTownHall"
  | "monumentChurch"
  | "monumentTemple"
  | "monumentWatchtower"
  | "bridgeArch"
  | "cartWood"
  | "agentMeeple"
  | "treeCypress"
  | "treeBroadleaf"
  | "rockOutcrop"
  | "stockpileYard";

export type ExtractorAndWorldAssets = Pick<AssetRegistry, ExtractorAndWorldAssetKey>;

/** Curated natural accents harmonized with PALETTE (warm daylight Mediterranean, zero neon). */
const ACCENT = {
  woodCutEnd: 0xdcc498,
  soilFurrow: 0x5c4630,
  wheatTip: 0xe3c364,
  flaxBloomBright: 0x74a3cf,
  clayWet: 0x9f5935,
  stonePaver: 0xb2a898,
  waterShallow: 0x4b87bd,
  horseCoat: 0x8a512d,
  horseMuzzle: 0xa2724d,
  horseSock: 0x4b2a17,
  horseMane: 0x331d11,
  grassBase: 0x6f7f47,
  brickVivid: 0xc44e2d,
  wineBurgundy: 0x7a233d,
  breadCrust: 0xd9963c,
  breadBaked: 0xb56b26,
  clothPurple: 0x7b3b8c,
  clothCobalt: 0x2f64a8,
  clothSaffron: 0xe3a82c,
  lapisDeep: PORT.lapis,
  lapisMid: 0x2a5f9e,
  verdigris: 0x4c8c7e,
  turquoiseWater: 0x3b9aa6,
  waterFoam: 0xcbe8ec,
  flowerRose: 0xc84b52,
  flowerMarigold: 0xe6a82e,
  lawnBright: 0x6a7e46,
  hedgeDark: 0x2c5224,
  brassBright: 0xdfa944,
  skinWarm: 0xdca57c,
  hairDark: 0x3b2a1e,
  tunicLinen: 0xe8dcc2,
  leatherBrown: 0x6b4428,
  oliveLeaf: 0x6e8449,
  soilWarm: 0x8d6746,
  reedOchre: 0x9c8e4b,
  cattailBrown: 0x5c3820,
  riverPebble: 0x8f8a7d,
  clayAlluvial: 0x9c7b56,
  clayOchreWarm: 0xb98d59,
  claySand: 0xbc9665,
  claySiltDark: 0x7a5c3d,
  travertine: 0xe2d8c3,
  bronzeDark: 0xb08a42,
  awningTerracotta: 0xb85233,
} as const;

// ---------------------------------------------------------------- Geometry Sculpting Helpers

/** Centered cylinder at `(x, y, z)` so horizontal logs, wheels, barrels, and axles align exactly. */
function addCenteredCyl(
  c: MeshComposer,
  rTop: number,
  rBot: number,
  h: number,
  segs: number,
  hex: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): void {
  const g = new CylinderGeometry(rTop, rBot, h, segs);
  c.addGeometry(g, hex, { x, y, z, rx, ry, rz });
  g.dispose();
}

/** Centered box at `(x, y, z)` with optional rotation (convenient for angled struts, sails, booms). */
function addCenteredBox(
  c: MeshComposer,
  w: number,
  h: number,
  d: number,
  hex: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): void {
  const g = new BoxGeometry(w, h, d);
  c.addGeometry(g, hex, { x, y, z, rx, ry, rz });
  g.dispose();
}

/**
 * Ground-anchored wedge/ramp prism: bottom sits at `y`, height is `0` at `z = -d/2` and rises
 * linearly to `h` at `z = +d/2`. Rotate `ry` to orient the slope in any cardinal direction.
 */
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
  const hw = w / 2;
  const hd = d / 2;
  const verts = new Float32Array([
    // Sloped top
    -hw, 0, -hd, -hw, h, hd, hw, h, hd,
    -hw, 0, -hd, hw, h, hd, hw, 0, -hd,
    // Back vertical face (+Z)
    -hw, 0, hd, hw, 0, hd, hw, h, hd,
    -hw, 0, hd, hw, h, hd, -hw, h, hd,
    // Left side (-X)
    -hw, 0, -hd, -hw, 0, hd, -hw, h, hd,
    // Right side (+X)
    hw, 0, -hd, hw, h, hd, hw, 0, hd,
    // Bottom
    -hw, 0, -hd, hw, 0, -hd, hw, 0, hd,
    -hw, 0, -hd, hw, 0, hd, -hw, 0, hd,
  ]);
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(verts, 3));
  c.addGeometry(g, hex, { x, y, z, ry });
  g.dispose();
}

/**
 * True open Roman semicircular arch spandrel spanning along X (width = `spanW`, thickness = `depth` along Z).
 * Bottom sits at `y`, arch opening rises to `y + archH`, flat top cornice sits at `y + totalH`.
 */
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
  const hw = spanW / 2;
  const hd = depth / 2;
  const r = hw;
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

    // Front spandrel face (+Z)
    pushTri(x0, y0, hd, x1, y1, hd, x1, totalH, hd);
    pushTri(x0, y0, hd, x1, totalH, hd, x0, totalH, hd);
    // Back spandrel face (-Z)
    pushTri(x1, y1, -hd, x0, y0, -hd, x0, totalH, -hd);
    pushTri(x1, y1, -hd, x0, totalH, -hd, x1, totalH, -hd);
    // Arch underside soffit
    pushTri(x0, y0, -hd, x1, y1, -hd, x1, y1, hd);
    pushTri(x0, y0, -hd, x1, y1, hd, x0, y0, hd);
    // Top face
    pushTri(x0, totalH, hd, x1, totalH, hd, x1, totalH, -hd);
    pushTri(x0, totalH, hd, x1, totalH, -hd, x0, totalH, -hd);
  }

  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(verts), 3));
  c.addGeometry(g, hex, { x, y, z, ry });
  g.dispose();
}

/** Curved KayKit-style barrel-vault canvas canopy arch spanning along Z (bottom sits at `y`). */
function addBarrelVaultCanopy(
  c: MeshComposer,
  widthX: number,
  archH: number,
  lenZ: number,
  hex: number,
  x: number,
  y: number,
  z: number,
): void {
  const segs = 6;
  const rx = widthX / 2;
  const hz = lenZ / 2;
  const wall = 0.06;
  const verts: number[] = [];
  const pushQuad = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
  ) => {
    verts.push(ax, ay, az, bx, by, bz, cx, cy, cz, ax, ay, az, cx, cy, cz, dx, dy, dz);
  };

  for (let i = 0; i < segs; i++) {
    const a0 = Math.PI - (i / segs) * Math.PI;
    const a1 = Math.PI - ((i + 1) / segs) * Math.PI;
    const ox0 = Math.cos(a0) * rx;
    const oy0 = Math.sin(a0) * archH;
    const ox1 = Math.cos(a1) * rx;
    const oy1 = Math.sin(a1) * archH;
    const ix0 = Math.cos(a0) * (rx - wall);
    const iy0 = Math.sin(a0) * Math.max(0.04, archH - wall);
    const ix1 = Math.cos(a1) * (rx - wall);
    const iy1 = Math.sin(a1) * Math.max(0.04, archH - wall);

    // Outer curved canopy top
    pushQuad(ox0, oy0, hz, ox1, oy1, hz, ox1, oy1, -hz, ox0, oy0, -hz);
    // Inner canopy underside
    pushQuad(ix1, iy1, hz, ix0, iy0, hz, ix0, iy0, -hz, ix1, iy1, -hz);
    // Front & rear arch rims (+Z / -Z)
    pushQuad(ix0, iy0, hz, ix1, iy1, hz, ox1, oy1, hz, ox0, oy0, hz);
    pushQuad(ox0, oy0, -hz, ox1, oy1, -hz, ix1, iy1, -hz, ix0, iy0, -hz);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(verts), 3));
  c.addGeometry(g, hex, { x, y, z });
  g.dispose();
}

/**
 * Smooth closed lofted oval-ring tube for organic equine anatomy (barrel torso, arched neck,
 * tapered horse head/muzzle, and curved flowing tail). Each station specifies:
 * `[cx, cy, cz, rx, ry]`. Cross-section rings are automatically oriented perpendicular to the
 * centerline tangent in the YZ plane, with verified outward triangle winding!
 */
function addOrganicLoft(
  c: MeshComposer,
  stations: readonly (readonly [number, number, number, number, number])[],
  segs: number,
  hex: number,
  ox = 0,
  oy = 0,
  oz = 0,
): void {
  const n = stations.length;
  const rings: [number, number, number][][] = [];

  for (let i = 0; i < n; i++) {
    const prev = stations[Math.max(0, i - 1)]!;
    const next = stations[Math.min(n - 1, i + 1)]!;
    const cur = stations[i]!;
    const dy = next[1] - prev[1];
    const dz = next[2] - prev[2];
    const tLen = Math.hypot(dy, dz) || 1;
    // Unit tangent along tube centerline in YZ plane: T = (0, ty, tz)
    const ty = dy / tLen;
    const tz = dz / tLen;
    // Unit perpendicular "up" vector N in YZ plane such that X × N = T:
    // (1,0,0) × (0, ny, nz) = (0, -nz, ny) = (0, ty, tz) => ny = tz, nz = -ty!
    const ny = tz;
    const nz = -ty;

    const [cx, cy, cz, rx, ry] = cur;
    const pts: [number, number, number][] = [];
    for (let k = 0; k < segs; k++) {
      const a = (k / segs) * Math.PI * 2;
      const ca = Math.cos(a) * rx;
      const sa = Math.sin(a) * ry;
      pts.push([cx + ca, cy + sa * ny, cz + sa * nz]);
    }
    rings.push(pts);
  }

  const verts: number[] = [];
  const pushTri = (a: [number, number, number], b: [number, number, number], d: [number, number, number]) => {
    verts.push(a[0], a[1], a[2], b[0], b[1], b[2], d[0], d[1], d[2]);
  };

  // Side quads from ring i to i+1 along T:
  // Frame (X, N, T) is right-handed (X × N = T), so going CCW in (X, N) then +T means
  // (b - a) × (d - a) points OUTWARD (+radial)!
  for (let i = 0; i < n - 1; i++) {
    const r0 = rings[i]!;
    const r1 = rings[i + 1]!;
    for (let k = 0; k < segs; k++) {
      const kn = (k + 1) % segs;
      const a = r0[k]!;
      const b = r0[kn]!;
      const c1 = r1[kn]!;
      const d = r1[k]!;
      pushTri(a, b, c1);
      pushTri(a, c1, d);
    }
  }

  // Start cap (-T outward) & End cap (+T outward)
  const first = stations[0]!;
  const rFirst = rings[0]!;
  const cFirst: [number, number, number] = [first[0], first[1], first[2]];
  for (let k = 0; k < segs; k++) {
    const kn = (k + 1) % segs;
    pushTri(cFirst, rFirst[kn]!, rFirst[k]!);
  }
  const last = stations[n - 1]!;
  const rLast = rings[n - 1]!;
  const cLast: [number, number, number] = [last[0], last[1], last[2]];
  for (let k = 0; k < segs; k++) {
    const kn = (k + 1) % segs;
    pushTri(cLast, rLast[k]!, rLast[kn]!);
  }

  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(verts), 3));
  c.addGeometry(g, hex, { x: ox, y: oy, z: oz });
  g.dispose();
}

/**
 * Graceful, anatomically sculpted low-poly Draft Horse (studied directly against KayKit `horse_A.gltf`),
 * facing +Z, hooves planted cleanly at local `y = 0`, centered horizontally around `(x, y, z)`.
 */
function addSculptedDraftHorse(c: MeshComposer, x: number, y: number, z: number): void {
  // 1. Rounded 8-sided Barrel Torso: rounded croup -> full ribcage -> proud withers -> deep chest breast
  addOrganicLoft(
    c,
    [
      [0, 0.72, -0.45, 0.08, 0.09], // rounded rear rump cap
      [0, 0.74, -0.32, 0.20, 0.21], // full muscular hindquarters/croup
      [0, 0.72, -0.02, 0.19, 0.20], // smooth barrel belly & flat saddle back (ZERO camel hump!)
      [0, 0.76, 0.24, 0.21, 0.22],  // deep muscular draft chest & proud withers
      [0, 0.73, 0.39, 0.12, 0.14],  // rounded front breast cap
    ],
    8,
    ACCENT.horseCoat,
    x,
    y,
    z,
  );

  // 2. Proud Arched Tapered Muscular Neck rising forward-upward (~42°) from deep chest to fine poll
  addOrganicLoft(
    c,
    [
      [0, 0.76, 0.23, 0.165, 0.19], // deep muscular chest/withers anchor
      [0, 0.96, 0.34, 0.132, 0.155], // stout arched mid-neck
      [0, 1.13, 0.43, 0.105, 0.122], // graceful upper crest
      [0, 1.24, 0.48, 0.088, 0.100], // refined poll behind ears
    ],
    8,
    ACCENT.horseCoat,
    x,
    y,
    z,
  );

  // 3. Sleek Sculpted Dark Cresting Mane hugging the dorsal neck curve (withers -> forelock)
  addOrganicLoft(
    c,
    [
      [0, 0.93, 0.18, 0.036, 0.042],
      [0, 1.07, 0.27, 0.052, 0.068],
      [0, 1.21, 0.37, 0.048, 0.062],
      [0, 1.32, 0.47, 0.028, 0.036], // forelock crest between ears
    ],
    6,
    ACCENT.horseMane,
    x,
    y,
    z,
  );

  // 4. Anatomically Tapered Equine Head angled gracefully downward (~46° — unmistakable horse profile!)
  addOrganicLoft(
    c,
    [
      [0, 1.26, 0.45, 0.092, 0.108], // poll & rounded jowl/cheekbones
      [0, 1.16, 0.56, 0.082, 0.098], // sculpted cheek & sloped forehead
      [0, 1.05, 0.67, 0.064, 0.072], // refined mid-bridge
    ],
    7,
    ACCENT.horseCoat,
    x,
    y,
    z,
  );
  // Warm lighter sculpted muzzle tip (soft tapered equine nose!)
  addOrganicLoft(
    c,
    [
      [0, 1.06, 0.65, 0.064, 0.072],
      [0, 0.98, 0.73, 0.054, 0.058],
      [0, 0.95, 0.76, 0.032, 0.036],
    ],
    7,
    ACCENT.horseMuzzle,
    x,
    y,
    z,
  );
  // Crisp alert triangular horse ears perched cleanly atop the poll
  c.cone(0.038, 0.145, 4, ACCENT.horseCoat, x - 0.058, y + 1.31, z + 0.45, 0.3);
  c.cone(0.038, 0.145, 4, ACCENT.horseCoat, x + 0.058, y + 1.31, z + 0.45, -0.3);
  // Sleek dark leather bridle noseband & brass bit rings
  addOrganicLoft(
    c,
    [
      [0, 1.08, 0.63, 0.072, 0.079],
      [0, 1.04, 0.67, 0.069, 0.075],
    ],
    7,
    PALETTE.timberDark,
    x,
    y,
    z,
  );
  c.box(0.155, 0.034, 0.034, PALETTE.brass, x, y + 1.01, z + 0.65);

  // 5. Full Flowing Curved Dark Tail draping gracefully from the rounded croup!
  addOrganicLoft(
    c,
    [
      [0, 0.80, -0.40, 0.048, 0.052], // dock at top of rump
      [0, 0.72, -0.49, 0.072, 0.076], // full curving upper tail arch
      [0, 0.56, -0.53, 0.064, 0.068], // thick flowing mid-tail
      [0, 0.36, -0.50, 0.024, 0.026], // tapered tip
    ],
    6,
    ACCENT.horseMane,
    x,
    y,
    z,
  );

  // 6. 4 Anatomically Tapered Muscular Legs in Natural Diagonal Mid-Trot Stride (Hooves grounded at y = 0.0!)
  const addHorseLeg = (lx: number, lz: number, upperR: number, strideZ: number, isHind: boolean) => {
    const kneeY = 0.34;
    const kneeZ = lz + (isHind ? -0.03 : 0.01) + strideZ * 0.45;
    const hoofZ = lz + strideZ;

    const uDy = 0.64 - kneeY;
    const uDz = lz - kneeZ;
    const uLen = Math.hypot(uDy, uDz);
    const uPitch = Math.atan2(uDz, uDy);
    addCenteredCyl(
      c,
      upperR,
      0.054,
      uLen + 0.08,
      6,
      ACCENT.horseCoat,
      x + lx,
      y + (0.64 + kneeY) * 0.5,
      z + (lz + kneeZ) * 0.5,
      uPitch,
      0,
      0,
    );

    const lDy = kneeY - 0.06;
    const lDz = kneeZ - hoofZ;
    const lLen = Math.hypot(lDy, lDz);
    const lPitch = Math.atan2(lDz, lDy);
    addCenteredCyl(
      c,
      0.050,
      0.038,
      lLen + 0.04,
      6,
      ACCENT.horseSock,
      x + lx,
      y + (kneeY + 0.06) * 0.5,
      z + (kneeZ + hoofZ) * 0.5,
      lPitch,
      0,
      0,
    );

    c.cyl(0.040, 0.050, 0.07, 6, ACCENT.horseMane, x + lx, y, z + hoofZ);
  };

  addHorseLeg(-0.140, 0.24, 0.102, 0.06, false);   // Front-Left (reaching forward)
  addHorseLeg(0.140, 0.24, 0.102, -0.05, false);   // Front-Right (supporting back)
  addHorseLeg(-0.145, -0.26, 0.118, -0.06, true);  // Rear-Left (pushing off back)
  addHorseLeg(0.145, -0.26, 0.118, 0.05, true);    // Rear-Right (stepping forward)

  // 7. Sleek Flush Brass-Buckled Leather Draft Collar & Girth Strap (ZERO camel hump!)
  addOrganicLoft(
    c,
    [
      [0, 0.77, 0.25, 0.218, 0.232],
      [0, 0.81, 0.33, 0.205, 0.218],
    ],
    8,
    PALETTE.timberDark,
    x,
    y,
    z,
  );
  c.box(0.045, 0.18, 0.055, PALETTE.brass, x - 0.21, y + 0.80, z + 0.29, 0, 0.36, 0);
  c.box(0.045, 0.18, 0.055, PALETTE.brass, x + 0.21, y + 0.80, z + 0.29, 0, 0.36, 0);
  // Thin flush leather back-girth strap hugging the barrel ribs cleanly
  addOrganicLoft(
    c,
    [
      [0, 0.72, -0.08, 0.198, 0.208],
      [0, 0.72, 0.00, 0.198, 0.208],
    ],
    8,
    PALETTE.timberDark,
    x,
    y,
    z,
  );
}

/** Tapered timber-framed plaster/wood house or barn wall module with corner posts and top/sill beams. */
function addTimberFramedWall(
  c: MeshComposer,
  w: number,
  h: number,
  d: number,
  wallHex: number,
  timberHex: number,
  x: number,
  y: number,
  z: number,
  ry = 0,
): void {
  const cos = Math.cos(ry);
  const sin = Math.sin(ry);
  const wx = (lx: number, lz: number) => x + lx * cos + lz * sin;
  const wz = (lx: number, lz: number) => z - lx * sin + lz * cos;

  c.box(w, h, d, wallHex, x, y, z, ry);
  const post = 0.14;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const lx = sx * (w / 2 - 0.03);
      const lz = sz * (d / 2 - 0.03);
      c.box(post, h + 0.02, post, timberHex, wx(lx, lz), y, wz(lx, lz), ry);
    }
  }
  c.box(w + 0.08, 0.11, d + 0.08, timberHex, x, y + h - 0.06, z, ry);
}

/** Sculpted wooden cargo crate with darker structural frame rim. */
/** Wooden cargo crate with raised dark timber bands inset 0.025u from top/bottom lids (ZERO Z-fighting!). */
function addCrate(c: MeshComposer, s: number, x: number, y: number, z: number, ry = 0): void {
  c.box(s, s, s, PALETTE.timberLight, x, y, z, ry);
  c.box(s + 0.04, 0.07, s + 0.04, PALETTE.timberDark, x, y + 0.025, z, ry);
  c.box(s + 0.04, 0.07, s + 0.04, PALETTE.timberDark, x, y + s - 0.095, z, ry);
}

const EXTRACTOR_BOTANICAL_GREENS = [0x2d4a2b, 0x3b5e36, 0x4f7744, 0x668d54] as const;

/** Multi-tuft sculpted botanical hedgerow replacing flat green boxes across parks, monuments, castles & orchards. */
function addSculptedHedgeRow(
  c: MeshComposer,
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  h: number,
  opts: {
    curb?: boolean;
    bright?: boolean;
    maxTufts?: number;
    blossoms?: boolean;
    segs?: number;
  } = {},
): void {
  const alongX = w >= d;
  const span = alongX ? w : d;
  const cross = alongX ? d : w;
  let baseY = y;
  if (opts.curb) {
    const curbH = Math.min(0.14, h * 0.38);
    c.box(w, curbH, d, PALETTE.stoneLight, x, y, z);
    baseY = y + curbH;
  }
  const shrubH = Math.max(0.14, y + h - baseY);
  const maxT = opts.maxTufts ?? 4;
  const count = Math.max(1, Math.min(maxT, Math.round(span / Math.max(0.28, cross * 1.15))));
  const rCross = Math.max(0.08, cross * 0.44);
  const rAlong = Math.min(span * 0.45, Math.max(rCross, (span / Math.max(1, count)) * 0.50));
  const usable = Math.max(0, span - rAlong * 2.18);
  const segs = opts.segs ?? 5;
  for (let i = 0; i < count; i++) {
    const frac = count === 1 ? 0 : i / (count - 1) - 0.5;
    const alongOff = frac * usable;
    const latOff = ((i % 2) * 2 - 1) * Math.min(cross * 0.04, Math.max(0, cross * 0.5 - rCross * 1.09));
    const px = alongX ? x + alongOff : x + latOff;
    const pz = alongX ? z + latOff : z + alongOff;
    const seed = x * 1.9 + z * 2.3 + i * 1.41;
    const col = EXTRACTOR_BOTANICAL_GREENS[(i + (opts.bright ? 2 : 0)) % EXTRACTOR_BOTANICAL_GREENS.length]!;
    const hVar = shrubH * (0.88 + ((i * 5 + 1) % 3) * 0.06);
    addOrganicLeafCluster(c, alongX ? rAlong : rCross, hVar, alongX ? rCross : rAlong, segs, col, px, baseY, pz, seed, 0.66);
    if (opts.blossoms && i % 2 === 0) {
      const bCol = i % 4 === 0 ? ACCENT.flowerRose : ACCENT.flowerMarigold;
      addOrganicLeafCluster(c, Math.min(0.11, rCross * 0.42), Math.min(0.11, shrubH * 0.34), Math.min(0.11, rCross * 0.42), 4, bCol, px, baseY + hVar * 0.72, pz, seed + 0.8, 0.56);
    }
  }
}

/** Tied burlap grain/produce sack sitting cleanly at `y`. */
function addSack(c: MeshComposer, r: number, h: number, hex: number, x: number, y: number, z: number): void {
  c.cyl(r * 0.72, r, h * 0.72, 6, hex, x, y, z);
  c.cyl(r * 0.36, r * 0.72, h * 0.18, 6, PALETTE.timberMid, x, y + h * 0.70, z);
  c.cone(r * 0.42, h * 0.18, 5, hex, x, y + h * 0.86, z);
}

/** Iron-hooped oak cask/barrel (upright or horizontal along X when `lying = true`). */
function addBarrel(
  c: MeshComposer,
  r: number,
  h: number,
  x: number,
  y: number,
  z: number,
  lying = false,
  ry = 0,
): void {
  if (!lying) {
    c.cyl(r * 0.88, r * 0.96, h * 0.5, 7, PALETTE.timberMid, x, y, z);
    c.cyl(r * 0.82, r * 0.96, h * 0.5, 7, PALETTE.timberLight, x, y + h * 0.5, z);
    c.cyl(r * 0.98, r * 0.98, 0.06, 7, PALETTE.iron, x, y + h * 0.22, z);
    c.cyl(r * 0.98, r * 0.98, 0.06, 7, PALETTE.iron, x, y + h * 0.72, z);
  } else {
    const cy = y + r;
    addCenteredCyl(c, r * 0.88, r * 0.88, h, 7, PALETTE.timberMid, x, cy, z, 0, ry, Math.PI / 2);
    const cos = Math.cos(ry);
    const sin = Math.sin(ry);
    for (const off of [-h * 0.28, h * 0.28]) {
      addCenteredCyl(
        c,
        r * 0.94,
        r * 0.94,
        0.07,
        7,
        PALETTE.iron,
        x + off * cos,
        cy,
        z - off * sin,
        0,
        ry,
        Math.PI / 2,
      );
    }
  }
}

/** Round cut timber log lying horizontally along X (rotated by `ry`) with pale end-grain rings! */
function addCutLog(c: MeshComposer, r: number, len: number, x: number, y: number, z: number, ry = 0): void {
  const cy = y + r;
  addCenteredCyl(c, r, r, len, 7, PALETTE.timberDark, x, cy, z, 0, ry, Math.PI / 2);
  addCenteredCyl(c, r * 0.84, r * 0.84, len + 0.03, 7, ACCENT.woodCutEnd, x, cy, z, 0, ry, Math.PI / 2);
}

/** Stacked fired terracotta brick pallet resting cleanly on cedar skids. */
function addBrickPallet(c: MeshComposer, x: number, y: number, z: number, layers = 3, ry = 0): void {
  const cos = Math.cos(ry);
  const sin = Math.sin(ry);
  const wx = (lx: number, lz: number) => x + lx * cos + lz * sin;
  const wz = (lx: number, lz: number) => z - lx * sin + lz * cos;

  // Twin cedar skid runners + timber pallet deck
  c.box(1.16, 0.05, 0.12, PALETTE.timberDark, wx(0, -0.26), y, wz(0, -0.26), ry);
  c.box(1.16, 0.05, 0.12, PALETTE.timberDark, wx(0, 0.26), y, wz(0, 0.26), ry);
  c.box(1.18, 0.06, 0.78, PALETTE.timberMid, x, y + 0.04, z, ry);
  for (let l = 0; l < layers; l++) {
    const by = y + 0.10 + l * 0.145;
    const shrink = l * 0.07;
    c.box(1.02 - shrink, 0.125, 0.28, l % 2 === 0 ? PALETTE.brickWarm : PALETTE.terracotta, wx(0, -0.17), by, wz(0, -0.17), ry);
    c.box(1.02 - shrink, 0.125, 0.28, l % 2 === 0 ? PALETTE.terracotta : PALETTE.brickWarm, wx(0, 0.17), by, wz(0, 0.17), ry);
  }
}

/**
 * Sculpted organic domed foliage lobe (7-sided asymmetrically ruffled low-poly canopy cluster,
 * ONLY 42 tris!) — replaces monotonous dodecahedrons/cones with layered botanical volume whose
 * broad sunlit upper dome & gently tucked lower skirt catch painterly foliage brushwork cleanly!
 */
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
    const jitter = 0.88 + 0.20 * Math.abs(Math.sin(i * 2.3 + seed * 1.9));
    const jitterTop = 0.90 + 0.16 * Math.abs(Math.cos(i * 1.7 + seed * 2.4));
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    ringMid.push([ca * rx * jitter, h * 0.30, sa * rz * jitter]);
    ringTop.push([ca * rx * topRatio * jitterTop, h * 0.74, sa * rz * topRatio * jitterTop]);
  }
  const bot: [number, number, number] = [0, 0, 0];
  const apex: [number, number, number] = [Math.sin(seed) * rx * 0.06, h, Math.cos(seed) * rz * 0.06];
  for (let i = 0; i < segs; i++) {
    const n = (i + 1) % segs;
    const m0 = ringMid[i]!;
    const m1 = ringMid[n]!;
    const t0 = ringTop[i]!;
    const t1 = ringTop[n]!;
    // Underside skirt (outward normal points down-out)
    pushTri(bot, m0, m1);
    // Mid-crown ruffled foliage facet band (outward normal points out-up)
    pushTri(m0, t0, t1);
    pushTri(m0, t1, m1);
    // Sunlit upper dome cap (outward normal points up)
    pushTri(t0, apex, t1);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(verts), 3));
  c.addGeometry(g, hex, { x, y, z }, { bottom: 0.86, top: 1.12, jitter: 0.035 });
  g.dispose();
}

/** Mortised diagonal cedar timber knee-brace tucked cleanly beneath an eaves beam or post cap. */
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
  // Brace runs diagonally from (post + dir*size, beamY) down to (post, beamY - size)
  const diagLen = size * Math.SQRT2;
  addCenteredBox(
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

/** Carved stone plinth + lathe-profiled terracotta urn pot holding a lush organic Mediterranean olive shrub. */
function addTerracottaOlivePlanter(c: MeshComposer, x: number, y: number, z: number, scale = 1.0): void {
  const s = scale;
  // Carved limestone square planter plinth
  c.box(0.46 * s, 0.09 * s, 0.46 * s, PALETTE.stoneLight, x, y, z);
  // Sculpted classical terracotta amphora planter pot with flared rim & burnished brass lip band
  c.cyl(0.16 * s, 0.12 * s, 0.10 * s, 8, PALETTE.terracotta, x, y + 0.09 * s, z);
  c.cyl(0.23 * s, 0.16 * s, 0.22 * s, 8, PALETTE.clayOchre, x, y + 0.19 * s, z);
  c.cyl(0.26 * s, 0.23 * s, 0.07 * s, 8, PALETTE.terracotta, x, y + 0.40 * s, z);
  c.cyl(0.27 * s, 0.27 * s, 0.04 * s, 8, PALETTE.brass, x, y + 0.45 * s, z);
  // Dark potting loam disc nestled inside rim
  c.cyl(0.22 * s, 0.22 * s, 0.03 * s, 8, PALETTE.soilDark, x, y + 0.47 * s, z);
  // Subtle olive woody stem + lush multi-lobe organic rounded olive foliage crown (ZERO spiky dodecahedra!)
  c.cyl(0.035 * s, 0.048 * s, 0.16 * s, 5, PALETTE.timberDark, x, y + 0.48 * s, z);
  addOrganicLeafCluster(c, 0.30 * s, 0.36 * s, 0.30 * s, 6, PALETTE.leafDark, x, y + 0.56 * s, z, x * 1.7 + z, 0.68);
  addOrganicLeafCluster(c, 0.23 * s, 0.28 * s, 0.23 * s, 6, ACCENT.oliveLeaf, x + 0.07 * s, y + 0.68 * s, z - 0.05 * s, x + z * 2.3, 0.64);
  addOrganicLeafCluster(c, 0.17 * s, 0.20 * s, 0.17 * s, 6, PALETTE.leafLight, x - 0.05 * s, y + 0.78 * s, z + 0.04 * s, x * 2.9 - z, 0.60);
}

/**
 * Sculpted layered Mediterranean Italian Cypress (`<= 240 tris` at full detail):
 * Tapered bark trunk with 3 flared roots (`minY = 0.000`) + 5 overlapping organically ruffled
 * foliage tiers forming a lush, continuous Italian Cypress flame silhouette!
 */
function addCypressTree(c: MeshComposer, x: number, y: number, z: number, scale = 1.0): void {
  const s = scale;
  // Tapered dark-bark trunk + 3 subtle flared surface roots grounded cleanly at y = 0.000
  c.cyl(0.11 * s, 0.19 * s, 1.12 * s, 6, PALETTE.timberDark, x, y, z);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    addCenteredBox(
      c,
      0.10 * s,
      0.30 * s,
      0.24 * s,
      PALETTE.timberDark,
      x + Math.cos(a) * 0.16 * s,
      y + 0.15 * s,
      z + Math.sin(a) * 0.16 * s,
      0,
      -a + Math.PI / 2,
      0,
    );
  }
  // 5 Generously Overlapping Ruffled Organic Cypress Foliage Tiers (continuous lush flame taper, `~176 tris`!)
  addOrganicLeafCluster(c, 0.74 * s, 1.85 * s, 0.72 * s, 6, PALETTE.leafDark, x, y + 0.72 * s, z, 0.3, 0.76);
  addOrganicLeafCluster(c, 0.68 * s, 1.92 * s, 0.68 * s, 6, PALETTE.leafMid, x + 0.04 * s, y + 1.48 * s, z - 0.03 * s, 1.4, 0.74);
  addOrganicLeafCluster(c, 0.58 * s, 1.88 * s, 0.56 * s, 6, PALETTE.leafDark, x - 0.03 * s, y + 2.26 * s, z + 0.03 * s, 2.5, 0.70);
  addOrganicLeafCluster(c, 0.45 * s, 1.72 * s, 0.44 * s, 6, ACCENT.oliveLeaf, x + 0.02 * s, y + 3.06 * s, z - 0.02 * s, 3.6, 0.64);
  addOrganicLeafCluster(c, 0.30 * s, 1.56 * s, 0.29 * s, 5, PALETTE.leafLight, x, y + 3.88 * s, z, 4.7, 0.52);
}

// ================================================================================
// 1. EXTRACTORS (12 Assets)
// ================================================================================

function buildFarmL1(): AssetBundle { return buildProduction("farmL1", 6.8, 6.8, 2.8); }
function buildFarmL2(): AssetBundle { return buildProduction("farmL2", 7.2, 7.2, 3.8); }
function buildFarmL3(): AssetBundle { return buildProduction("farmL3", 7.6, 7.6, 5); }
function buildFlaxFieldL1(): AssetBundle { return buildProduction("flaxFieldL1", 6.8, 6.8, 2.6); }
function buildFlaxFieldL2(): AssetBundle { return buildProduction("flaxFieldL2", 7.2, 7.2, 3.6); }
function buildFlaxFieldL3(): AssetBundle { return buildProduction("flaxFieldL3", 7.6, 7.6, 4.4); }
function buildClayPitL1(): AssetBundle { return buildProduction("clayPitL1", 6.8, 6.8, 3); }
function buildClayPitL2(): AssetBundle { return buildProduction("clayPitL2", 7.2, 7.2, 4.4, "bobY"); }
function buildClayPitL3(): AssetBundle { return buildProduction("clayPitL3", 7.6, 7.6, 5.2, "bobY"); }
function buildWoodlotL1(): AssetBundle { return buildProduction("woodlotL1", 6.8, 6.8, 4.8); }
function buildWoodlotL2(): AssetBundle { return buildProduction("woodlotL2", 7.2, 7.2, 5.2); }
function buildWoodlotL3(): AssetBundle { return buildProduction("woodlotL3", 7.6, 7.6, 5.6, "swayY"); }
function buildCastle(): AssetBundle { return buildCapitolium("castle", 14, 14, 11.6); }
function buildHarbor(): AssetBundle { return buildHorrea("harbor", 10, 8, 6); }
function buildMonumentMarket(): AssetBundle { return buildMacellum(); }

function buildMonumentTavern(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  // Warm stone courtyard plinth
  b.plinth(6.4, 6.4, 0.30, PALETTE.stoneMid, 0, 0, 0);
  b.box(5.9, 0.06, 5.9, ACCENT.stonePaver, 0, 0.28, 0);

  // Cozy Half-Timbered Mediterranean Inn (back half, z = -1.15)
  const iz = -1.15;
  b.box(4.65, 1.38, 2.85, PALETTE.stoneLight, 0, 0.30, iz);
  // Jettied (slightly overhanging) half-timbered cream upper story!
  addTimberFramedWall(b, 4.92, 1.42, 3.10, PALETTE.plasterCream, PALETTE.timberDark, 0, 1.68, iz);
  // Recessed arched oak tavern doorway + warm hearth-lit windows
  b.box(0.92, 1.18, 0.16, PALETTE.timberDark, -0.35, 0.30, iz + 1.42);
  b.box(0.68, 0.96, 0.18, PALETTE.hearthGlow, -0.35, 0.34, iz + 1.43);
  for (const wx of [-1.62, 1.15, 1.92]) {
    b.box(0.56, 0.62, 0.14, PALETTE.timberDark, wx, 0.72, iz + 1.42);
    b.box(0.42, 0.48, 0.16, PALETTE.hearthGlow, wx, 0.79, iz + 1.43);
  }
  for (const wx of [-1.65, -0.35, 0.95, 1.85]) {
    b.box(0.54, 0.56, 0.14, PALETTE.timberDark, wx, 2.15, iz + 1.54);
    b.box(0.40, 0.42, 0.16, PALETTE.hearthGlow, wx, 2.22, iz + 1.55);
  }
  // Hanging wooden tavern sign bracket
  b.box(0.10, 0.08, 0.65, PALETTE.iron, 0.42, 1.62, iz + 1.72);
  b.box(0.06, 0.42, 0.44, PALETTE.brass, 0.42, 1.18, iz + 1.94);

  // Steep pitched inn roof + brick chimney with stone smoke cap
  r.gableRoof(5.32, 1.52, 3.55, PALETTE.whiteRoofBase, 0, 3.08, iz);
  b.box(5.38, 0.10, 0.12, PALETTE.timberDark, 0, 4.58, iz);
  b.box(0.64, 1.75, 0.64, PALETTE.brickWarm, -1.78, 3.00, iz - 0.55);
  b.box(0.80, 0.16, 0.80, PALETTE.stoneLight, -1.78, 4.62, iz - 0.55);

  // Courtyard Vine Pergola with open timber rafters & organic sculpted leaf clusters!
  for (const px of [-2.45, 0.45]) {
    for (const pz of [0.85, 2.55]) {
      b.box(0.14, 1.68, 0.14, PALETTE.timberDark, px, 0.30, pz);
    }
  }
  b.box(3.15, 0.10, 0.14, PALETTE.timberDark, -1.0, 1.94, 0.85);
  b.box(3.15, 0.10, 0.14, PALETTE.timberDark, -1.0, 1.94, 2.55);
  for (const rx of [-2.30, -1.65, -1.00, -0.35, 0.30]) {
    b.box(0.10, 0.09, 1.98, PALETTE.timberLight, rx, 2.02, 1.70);
  }
  // Organic clustered grapevine canopy leaves draping across the open rafters
  addOrganicLeafCluster(b, 0.82, 0.38, 0.68, 6, EXTRACTOR_BOTANICAL_GREENS[0], -1.95, 2.08, 1.35, 0.3, 0.66);
  addOrganicLeafCluster(b, 0.88, 0.42, 0.72, 6, EXTRACTOR_BOTANICAL_GREENS[1], -1.05, 2.08, 1.85, 1.1, 0.66);
  addOrganicLeafCluster(b, 0.74, 0.36, 0.64, 6, EXTRACTOR_BOTANICAL_GREENS[2], -0.15, 2.08, 1.48, 2.0, 0.64);
  addOrganicLeafCluster(b, 0.64, 0.32, 0.54, 5, EXTRACTOR_BOTANICAL_GREENS[3], -1.62, 2.10, 2.15, 0.7, 0.62);
  // Hanging grape clusters under pergola
  for (const [gx, gz] of [[-1.85, 1.35], [-0.85, 2.05], [-0.15, 1.45]] as const) {
    b.dodeca(0.16, PALETTE.grapePurple, gx, 1.84, gz, 0.85, 1.2, 0.85);
  }
  // 2 Outdoor tavern tables + benches
  for (const tx of [-1.72, -0.28]) {
    b.box(0.95, 0.54, 0.58, PALETTE.timberMid, tx, 0.30, 1.70);
    b.box(0.92, 0.30, 0.22, PALETTE.timberLight, tx, 0.30, 1.24);
    b.box(0.92, 0.30, 0.22, PALETTE.timberLight, tx, 0.30, 2.16);
  }
  // Giant Stacked Oak Wine Casks (SE courtyard)
  addBarrel(b, 0.42, 0.92, 1.55, 0.30, 1.72, true, 0);
  addBarrel(b, 0.42, 0.92, 1.55, 0.30, 2.60, true, 0);
  addBarrel(b, 0.40, 0.88, 1.55, 1.02, 2.16, true, 0);
  addBarrel(b, 0.32, 0.72, 2.52, 0.30, 1.45, false);

  return {
    id: "monumentTavern",
    body: b.build(),
    roof: r.build(),
    bounds: { width: 6.6, depth: 6.6, height: 4.8 },
  };
}

function buildMonumentTownHall(): AssetBundle { return buildCuria(); }

function buildMonumentChurch(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  // Stepped dressed-stone sanctuary plinth + ceremonial front stairs
  b.plinth(6.2, 6.4, 0.40, PALETTE.stoneMid, 0, 0, 0);
  b.box(2.35, 0.24, 0.82, PALETTE.stoneLight, -0.68, 0, 2.76);
  b.box(2.05, 0.40, 0.48, PALETTE.stoneLight, -0.68, 0, 2.58);

  const baseY = 0.40;
  const nx = -0.68;
  // Tall stone Sanctuary Nave + stepped stone buttresses + arched lancet stained-glass windows!
  b.box(3.38, 3.45, 4.15, PALETTE.plasterCream, nx, baseY, 0.18);
  // Semicircular eastern/rear stone Sanctuary Apse (-Z, cleanly inside z >= -3.22!)
  b.cyl(1.26, 1.34, 2.55, 8, PALETTE.plasterWarm, nx, baseY, -1.76);
  r.cone(1.38, 0.98, 8, PALETTE.whiteRoofBase, nx, baseY + 2.55, -1.76);

  // Stepped exterior buttresses & warm lancet windows along nave flanks
  for (const bz of [-1.75, -0.45, 0.85, 2.05]) {
    b.box(0.42, 2.75, 0.42, PALETTE.stoneLight, nx - 1.82, baseY, bz);
    b.box(0.50, 0.16, 0.50, PALETTE.stoneMid, nx - 1.84, baseY + 2.72, bz);
    if (bz < 0.7) {
      b.box(0.42, 2.75, 0.42, PALETTE.stoneLight, nx + 1.82, baseY, bz);
    }
  }
  for (const wz of [-1.10, 0.20, 1.45]) {
    b.box(0.14, 1.38, 0.52, PALETTE.stoneMid, nx - 1.70, baseY + 1.15, wz);
    b.box(0.18, 1.16, 0.36, PALETTE.windowDark, nx - 1.71, baseY + 1.24, wz);
    b.box(0.20, 0.72, 0.22, PALETTE.hearthGlow, nx - 1.72, baseY + 1.42, wz);
  }

  // Grand arched portal surround with flanking stone columns & carved gable pediment
  b.box(1.52, 1.72, 0.26, PALETTE.stoneLight, nx, baseY, 2.30);
  b.box(0.92, 1.42, 0.30, PALETTE.timberDark, nx, baseY, 2.32);
  for (const cx of [-0.72, 0.72]) {
    b.cyl(0.11, 0.13, 1.65, 6, PALETTE.stoneLight, nx + cx, baseY, 2.44);
  }
  b.gableRoof(0.32, 0.56, 1.68, PALETTE.stoneLight, nx, baseY + 1.70, 2.34, Math.PI / 2);

  // Iconic Circular Rose Window with stone wheel tracery + stained-glass crimson & amber core!
  addCenteredCyl(b, 0.72, 0.72, 0.22, 12, PALETTE.stoneLight, nx, baseY + 2.72, 2.28, Math.PI / 2);
  addCenteredCyl(b, 0.56, 0.56, 0.26, 12, PALETTE.clothCrimson, nx, baseY + 2.72, 2.30, Math.PI / 2);
  addCenteredCyl(b, 0.30, 0.30, 0.30, 8, PALETTE.hearthGlow, nx, baseY + 2.72, 2.32, Math.PI / 2);
  b.box(1.16, 0.08, 0.32, PALETTE.stoneLight, nx, baseY + 2.68, 2.32);
  b.box(0.08, 1.16, 0.32, PALETTE.stoneLight, nx, baseY + 2.14, 2.32);

  // Tall pitched tiled sanctuary roof + stone gable coping & golden ridge cross
  r.gableRoof(4.78, 1.68, 3.84, PALETTE.whiteRoofBase, nx, baseY + 3.44, 0.05, Math.PI / 2);
  b.box(0.14, 0.12, 4.86, PALETTE.timberDark, nx, baseY + 5.10, 0.05);
  b.box(0.09, 0.78, 0.09, PALETTE.brass, nx, baseY + 5.12, 2.26);
  b.box(0.48, 0.09, 0.09, PALETTE.brass, nx, baseY + 5.62, 2.26);

  // Slender Square Stone Bell Tower (SE corner, with quoins, stringcourses, belfry arches & brass bell!)
  const tx = 1.78;
  const tz = 1.18;
  b.box(1.88, 1.20, 1.88, PALETTE.stoneDark, tx, baseY, tz);
  b.box(1.66, 3.74, 1.66, PALETTE.plasterWarm, tx, baseY + 1.20, tz);
  // Corner stone quoins & horizontal stringcourse moldings
  for (const sx of [-0.78, 0.78]) {
    for (const sz of [-0.78, 0.78]) {
      b.box(0.24, 3.80, 0.24, PALETTE.stoneLight, tx + sx, baseY + 1.18, tz + sz);
    }
  }
  b.box(1.86, 0.16, 1.86, PALETTE.stoneLight, tx, baseY + 2.48, tz);
  b.box(1.86, 0.16, 1.86, PALETTE.stoneLight, tx, baseY + 3.60, tz);
  // Open tall belfry arches revealing gleaming hanging brass bell
  b.box(0.84, 1.02, 1.74, PALETTE.windowDark, tx, baseY + 3.76, tz);
  b.box(1.74, 1.02, 0.84, PALETTE.windowDark, tx, baseY + 3.76, tz);
  b.cone(0.32, 0.52, 8, PALETTE.brass, tx, baseY + 3.92, tz);
  b.box(1.98, 0.24, 1.98, PALETTE.stoneLight, tx, baseY + 4.92, tz);
  // Steep pyramidal bell-tower spire + gleaming brass finial (top ~7.44 <= 7.5!)
  r.cone(1.44, 1.54, 4, PALETTE.whiteRoofBase, tx, baseY + 5.14, tz, Math.PI / 4);
  b.cyl(0.045, 0.065, 0.36, 6, PALETTE.brass, tx, baseY + 6.64, tz);

  return {
    id: "monumentChurch",
    body: b.build(),
    roof: r.build(),
    bounds: { width: 6.6, depth: 6.6, height: 7.5 },
  };
}

function buildMonumentTemple(): AssetBundle { return buildPeripteros(); }

function buildMonumentWatchtower(): AssetBundle {
  const p = new PortBuilding("monumentWatchtower",6,6,8.3), b=p.body, r=p.roof;

  // Guard yard stone base + supply crates + low entrance stair
  b.plinth(5.4, 5.4, 0.34, PALETTE.stoneDark, 0, 0, 0);
  b.box(1.55, 0.28, 0.72, PALETTE.stoneLight, 0, 0.34, 1.92);
  addCrate(b, 0.48, -1.85, 0.34, 1.55, 0.2);
  addBarrel(b, 0.24, 0.58, 1.85, 0.34, 1.48);

  // Heavy battered (flared) stone base plinth
  b.cyl(1.88, 2.38, 1.48, 4, PALETTE.stoneMid, 0, 0.34, 0, 0, Math.PI / 4);
  // Tall dressed-stone lookout tower shaft + corner stone quoins + arrow slits
  b.box(2.45, 3.15, 2.45, PALETTE.plasterWarm, 0, 1.78, 0);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.box(0.34, 3.22, 0.34, PALETTE.stoneLight, sx * 1.18, 1.76, sz * 1.18);
    }
  }
  p.door(0,0.62,1.58,0.83,1.48,true);
  b.box(2.77,0.16,2.77,PORT.cornice,0,1.83);
  b.box(2.71,0.105,2.71,PORT.lapis,0,4.32);
  for (const dir of [0, 1, 2, 3]) {
    const a = (dir * Math.PI) / 2;
    b.box(0.18, 0.82, 0.12, PALETTE.windowDark, Math.sin(a) * 1.24, 3.05, Math.cos(a) * 1.24, a);
  }

  // Overhanging cedar gallery supported on angled corbels.
  for (const sx of [-0.95, 0, 0.95]) {
    addCenteredBox(b, 0.16, 0.72, 0.16, PALETTE.timberDark, sx, 4.66, 1.38, -0.58, 0, 0);
    addCenteredBox(b, 0.16, 0.72, 0.16, PALETTE.timberDark, sx, 4.66, -1.38, 0.58, 0, 0);
    addCenteredBox(b, 0.16, 0.72, 0.16, PALETTE.timberDark, 1.38, 4.66, sx, 0, 0, 0.58);
    addCenteredBox(b, 0.16, 0.72, 0.16, PALETTE.timberDark, -1.38, 4.66, sx, 0, 0, -0.58);
  }
  b.box(3.25, 1.05, 3.25, PALETTE.timberMid, 0, 4.88, 0);
  // Shuttered lookout embrasures all 4 sides
  for (const s of [-0.72, 0.72]) {
    b.box(0.46, 0.42, 0.12, PALETTE.windowDark, s, 5.36, 1.62);
    b.box(0.46, 0.42, 0.12, PALETTE.windowDark, s, 5.36, -1.62);
    b.box(0.12, 0.42, 0.46, PALETTE.windowDark, 1.62, 5.36, s);
    b.box(0.12, 0.42, 0.46, PALETTE.windowDark, -1.62, 5.36, s);
  }

  // Projecting iron Signal Brazier glowing amber at corner!
  b.box(0.75, 0.10, 0.10, PALETTE.iron, 1.78, 5.15, 1.78, -Math.PI / 4);
  b.cyl(0.28, 0.16, 0.24, 6, PALETTE.iron, 2.08, 5.20, 2.08);
  b.cone(0.24, 0.48, 5, PALETTE.hearthGlow, 2.08, 5.42, 2.08);

  // Overhanging Pyramidal Tiled Roof + watch pennant
  r.cone(2.65, 1.78, 4, PALETTE.whiteRoofBase, 0, 5.92, 0, Math.PI / 4);
  b.cyl(0.05, 0.07, 0.65, 6, PALETTE.brass, 0, 7.62, 0);
  b.box(0.62, 0.28, 0.05, PALETTE.clothCrimson, 0.30, 7.92, 0);

  return p.finish();
}

// ================================================================================
// 3. INFRASTRUCTURE, CARTS, VISIBLE AGENT MEEPLE & NATURE (7 Assets)
// ================================================================================

/**
 * Authentic Roman-Sumerian Multi-Arch Dressed-Stone River Viaduct (`bridgeArch`):
 * - Spans along Z (`depth = 14.0`, `z in [-7.0, +7.0]`), `width = 6.0` (`x in [-3.0, +3.0]`).
 * - EXACT warm honey-travertine roadway deck surface at `y = 1.35` across the entire river span (`z in [-5.95, +5.95]`),
 *   with smooth approach ramps descending to `y = 0.04` at `z = ±7.0`!
 * - Proud dressed-stone arch-ring voussoirs & central travertine/brass keystones across all 3 open Roman arch spans,
 *   projecting travertine deck cornice + slim inlaid Babylonian royal-lapis spandrel stringcourse, chamfered starling
 *   cutwater piers, and antique wrought-iron/brass cutwater bridge lamp bollards + bridgehead urns cleanly outside
 *   the `|x| <= 2.2` roadway corridor!
 */
function buildBridgeArch(): AssetBundle {
  const b = new MeshComposer();
  const deckY = 1.35;
  const sandstoneWall = 0xd8c39d;
  const lanternParchment = 0xd8c394;

  // 1. 2 Sculpted Cutwater Stone River Piers at z = ±2.25 (grounded cleanly at y = 0.0, strictly x in [-3, +3])
  for (const pz of [-2.25, 2.25]) {
    b.box(5.24, 0.32, 1.08, PALETTE.stoneDark, 0, 0, pz);
    b.box(5.02, 0.94, 0.88, sandstoneWall, 0, 0.32, pz);
    // Pointed upstream & downstream triangular starling cutwater prows with stepped plinth & beveled travertine cap!
    for (const side of [-1, 1] as const) {
      const px = side * 2.50;
      const ry = side * (Math.PI / 2);
      b.cyl(0.41, 0.48, 0.34, 3, PALETTE.stoneDark, px, 0, pz, 0, ry);
      b.cyl(0.37, 0.42, 0.84, 3, sandstoneWall, px, 0.34, pz, 0, ry);
      b.cone(0.44, 0.24, 3, ACCENT.travertine, px, 1.18, pz, ry);
    }
    // Projecting travertine pier impost cap (`top = 1.32 <= 1.35`)
    b.box(5.36, 0.14, 1.00, ACCENT.travertine, 0, 1.18, pz);
  }

  // 2. 2 Solid Dressed-Stone End Abutment Piers at z = ±5.65 with carved limestone corner quoins
  for (const az of [-5.65, 5.65]) {
    b.box(5.48, 0.32, 0.88, PALETTE.stoneDark, 0, 0, az);
    b.box(5.30, 0.98, 0.74, sandstoneWall, 0, 0.32, az);
    for (const sx of [-2.56, 2.56]) {
      b.box(0.22, 0.98, 0.78, PALETTE.stoneLight, sx, 0.32, az);
    }
  }

  // 3. 3 True Open Curved Roman Stone Arches spanning along Z + Proud Dressed-Stone Voussoir Hood Moldings & Keystones!
  const arches: readonly { cz: number; spanW: number; archH: number; segs: number }[] = [
    { cz: 0, spanW: 3.70, archH: 0.92, segs: 8 },
    { cz: -3.95, spanW: 2.60, archH: 0.86, segs: 6 },
    { cz: 3.95, spanW: 2.60, archH: 0.86, segs: 6 },
  ];
  for (const arch of arches) {
    addRomanArch(b, arch.spanW, arch.archH, 1.15, 5.04, sandstoneWall, 0, 0.14, arch.cz, Math.PI / 2, arch.segs);
    const rZ = arch.spanW * 0.5;
    // Proud radial voussoir arch-ring molding blocks & central travertine/brass keystone on BOTH flanks (`x = ±2.54`)!
    for (let i = 0; i < arch.segs; i++) {
      const a0 = Math.PI - (i / arch.segs) * Math.PI;
      const a1 = Math.PI - ((i + 1) / arch.segs) * Math.PI;
      const z0 = arch.cz + Math.cos(a0) * rZ;
      const y0 = 0.14 + Math.sin(a0) * arch.archH;
      const z1 = arch.cz + Math.cos(a1) * rZ;
      const y1 = 0.14 + Math.sin(a1) * arch.archH;
      const dz = z1 - z0;
      const dy = y1 - y0;
      const segLen = Math.hypot(dz, dy) + 0.035;
      // Outward radial offset into the spandrel ring so the voussoirs frame the arch cleanly without intruding below intrados
      const nLen = segLen || 1;
      const nz = -dy / nLen;
      const ny = dz / nLen;
      const off = 0.065;
      const zm = (z0 + z1) * 0.5 + nz * off;
      const ym = Math.min(1.16, (y0 + y1) * 0.5 + ny * off);
      const pitchX = -Math.atan2(dy, dz);
      const vHex = i % 2 === 0 ? ACCENT.travertine : PALETTE.stoneLight;
      for (const side of [-1, 1] as const) {
        addCenteredBox(b, 0.14, 0.13, segLen, vHex, side * 2.54, ym, zm, pitchX, 0, 0);
      }
    }
    // Proud carved travertine keystone + gleaming burnished-brass boss stud crowning each arch apex (proud of stringcourse!)
    const keyY = Math.min(1.07, 0.14 + arch.archH + 0.02);
    for (const side of [-1, 1] as const) {
      addCenteredBox(b, 0.22, 0.24, 0.28, ACCENT.travertine, side * 2.65, keyY, arch.cz, 0, 0, 0);
      addCenteredBox(b, 0.24, 0.11, 0.13, ACCENT.brassBright, side * 2.67, keyY, arch.cz, 0, 0, 0);
    }
  }

  // 4. Crisp Flat Honey-Travertine Flagstone Roadway Deck: top surface at EXACTLY y = 1.35 across z in [-5.95, +5.95]!
  b.box(4.92, 0.12, 11.90, ACCENT.travertine, 0, deckY - 0.12, 0);
  // Raised warm-limestone pedestrian path, with a subtle ochre kerb nosing.
  const bridgeFootwayHex = 0xd3c4a7;
  for(const side of [-1,1]){
    b.box(.74,.122,11.90,bridgeFootwayHex,side*2.09,deckY,0);
    b.box(.067,.129,11.90,ACCENT.brassBright,side*1.754,deckY,0);
    for(const dir of [-1,1])addWedge(b,.74,deckY+.082,1.05,bridgeFootwayHex,
      side*2.09,.04,dir*6.475,dir>0?Math.PI:0);
  }

  // Smooth Honey-Travertine Approach Ramps sloping cleanly from y = 1.35 at z = ±5.95 to y = 0.04 at z = ±7.0
  addWedge(b, 4.96, deckY - 0.04, 1.05, ACCENT.travertine, 0, 0.04, -6.475, 0);
  addWedge(b, 4.96, deckY - 0.04, 1.05, ACCENT.travertine, 0, 0.04, 6.475, Math.PI);
  // Warm sandstone approach ramp wing-walls cleanly outside roadway (x = ±2.68)
  for (const sx of [-2.68, 2.68]) {
    addWedge(b, 0.42, deckY + 0.35, 1.08, sandstoneWall, sx, 0, -6.46, 0);
    addWedge(b, 0.42, deckY + 0.35, 1.08, sandstoneWall, sx, 0, 6.46, Math.PI);
  }

  // 5. Projecting Travertine Cornice, Inlaid Royal-Lapis Spandrel Stringcourse, Carved Parapets & Pier Lantern Bollards!
  //    Every part sits strictly outside |x| <= 2.38 (well clear of the |x| <= 2.2 roadway corridor!) and inside |x| <= 2.97!
  for (const side of [-1, 1] as const) {
    const sx = side * 2.68;
    // Slim inlaid Babylonian royal-lapis spandrel stringcourse (`y = 1.12..1.24`) + projecting travertine cornice (`y = 1.24..1.35`)
    b.box(0.24, 0.12, 11.90, ACCENT.lapisDeep, side * 2.60, 1.12, 0);
    b.box(0.48, 0.11, 12.00, ACCENT.travertine, side * 2.69, 1.24, 0);

    // Sculpted sandstone parapet balustrade + rhythmic carved limestone pilasters + beveled cream coping cap
    b.box(0.40, 0.48, 11.90, sandstoneWall, sx, deckY, 0);
    for (const pz of [-3.95, -0.95, 0.95, 3.95]) {
      b.box(0.46, 0.48, 0.24, PALETTE.stoneLight, sx, deckY, pz);
    }
    b.box(0.48, 0.11, 12.02, PALETTE.plasterCream, sx, deckY + 0.48, 0);

    // 4 Sculpted Cutwater Pier & Bridgehead Pedestals per side (`z = -5.75, -2.25, +2.25, +5.75`)
    for (const bz of [-5.75, -2.25, 2.25, 5.75]) {
      b.box(0.52, 0.68, 0.56, sandstoneWall, sx, deckY, bz);
      b.box(0.56, 0.10, 0.60, ACCENT.lapisDeep, sx, deckY + 0.54, bz);
      b.box(0.58, 0.10, 0.62, PALETTE.plasterCream, sx, deckY + 0.68, bz);

      const capTopY = deckY + 0.78; // 2.13
      // Squared lanterns on keyed stone sockets. Narrow the depth
      // along the bridge to compensate for the span stretch.
      b.box(.31,.117,.146,ACCENT.travertine,sx,capTopY,bz);
      b.box(.235,.287,.104,lanternParchment,sx,capTopY+.117,bz);
      for(const sign of [-1,1])b.box(.032,.306,.122,PALETTE.iron,sx+sign*.116,capTopY+.11,bz);
      b.box(.305,.069,.154,PALETTE.iron,sx,capTopY+.4,bz);
      b.hipRoof(.332,.132,.18,.088,.053,ACCENT.lapisDeep,sx,capTopY+.469,bz);
      b.box(.088,.073,.053,PALETTE.brass,sx,capTopY+.601,bz);
    }
  }

  return {
    id: "bridgeArch",
    body: b.build(),
    bounds: { width: 6.0, depth: 14.0, height: 2.95 },
  };
}

/**
 * Shared chunky KayKit-inspired 4-wheel spoked wagon chassis + anatomically sculpted bay draft horse (+Z).
 * Used across `cartWood` and all 6 commodity-specific open cargo carts so every vehicle shares identical
 * footprint (`1.5 × 3.0`), wheel grounding (`y = 0`), hitch shafts, and noble equine silhouette!
 */
function addWagonChassisAndHorse(
  b: MeshComposer,
  sideStyle: "fullRibbed" | "flatbed" | "lowWall" | "slattedRack" | "market",
): void {
  const addSpokedWheel = (sx: number, sz: number, rad: number) => {
    addCenteredCyl(b, rad, rad, 0.11, 10, PALETTE.iron, sx, rad, sz, 0, 0, Math.PI / 2);
    addCenteredCyl(b, rad * 0.85, rad * 0.85, 0.13, 10, PALETTE.timberMid, sx, rad, sz, 0, 0, Math.PI / 2);
    addCenteredCyl(b, rad * 0.28, rad * 0.28, 0.19, 6, PALETTE.timberDark, sx, rad, sz, 0, 0, Math.PI / 2);
    addCenteredCyl(b, rad * 0.14, rad * 0.14, 0.22, 6, PALETTE.iron, sx, rad, sz, 0, 0, Math.PI / 2);
    for (let k = 0; k < 4; k++) {
      addCenteredBox(b, 0.135, rad * 1.66, 0.06, PALETTE.timberLight, sx, rad, sz, (k * Math.PI) / 4, 0, 0);
    }
  };

  // Twin solid timber axles + undercarriage beams
  addCenteredCyl(b, 0.065, 0.065, 1.30, 6, PALETTE.timberDark, 0, 0.34, -1.02, 0, 0, Math.PI / 2);
  addCenteredCyl(b, 0.055, 0.055, 1.24, 6, PALETTE.timberDark, 0, 0.26, -0.24, 0, 0, Math.PI / 2);
  b.box(0.14, 0.10, 1.05, PALETTE.timberDark, -0.34, 0.30, -0.64);
  b.box(0.14, 0.10, 1.05, PALETTE.timberDark, 0.34, 0.30, -0.64);

  // 4 Chunky Iron-Rimmed Wooden Spoked Wheels (grounded cleanly at y = 0.0!)
  addSpokedWheel(-0.60, -1.02, 0.34);
  addSpokedWheel(0.60, -1.02, 0.34);
  addSpokedWheel(-0.58, -0.24, 0.26);
  addSpokedWheel(0.58, -0.24, 0.26);

  // Planked oak wagon deck (z = -1.40..+0.02, top surface at y = 0.51)
  b.box(1.06, 0.13, 1.42, PALETTE.timberMid, 0, 0.38, -0.69);

  if (sideStyle === "fullRibbed") {
    for (const sx of [-0.50, 0.50]) {
      b.box(0.09, 0.44, 1.40, PALETTE.timberLight, sx, 0.48, -0.69);
      b.box(0.12, 0.09, 1.44, PALETTE.timberDark, sx, 0.86, -0.69);
      for (const sz of [-1.34, -0.92, -0.48, -0.04]) {
        b.box(0.12, 0.50, 0.09, PALETTE.timberDark, sx, 0.46, sz);
      }
      b.box(0.13, 0.14, 0.14, PALETTE.iron, sx, 0.48, -1.35);
      b.box(0.13, 0.14, 0.14, PALETTE.iron, sx, 0.48, -0.03);
    }
    b.box(1.04, 0.42, 0.09, PALETTE.timberDark, 0, 0.48, -1.36);
  } else if (sideStyle === "flatbed") {
    // Open timber dray: side bolster rails + 6 iron-capped vertical stanchion stakes framing the logs!
    for (const sx of [-0.51, 0.51]) {
      b.box(0.09, 0.12, 1.42, PALETTE.timberDark, sx, 0.46, -0.69);
      for (const sz of [-1.26, -0.78, -0.30]) {
        b.box(0.08, 0.72, 0.08, PALETTE.timberDark, sx, 0.50, sz);
        b.box(0.10, 0.08, 0.10, PALETTE.iron, sx, 1.18, sz);
      }
    }
  } else if (sideStyle === "lowWall") {
    // Low heavy oak curb rails (h = 0.24) so 80%+ of bricks/barrels/cloth bolts tower cleanly above!
    for (const sx of [-0.51, 0.51]) {
      b.box(0.08, 0.24, 1.42, PALETTE.timberLight, sx, 0.48, -0.69);
      b.box(0.10, 0.07, 1.44, PALETTE.timberDark, sx, 0.68, -0.69);
      for (const sz of [-1.34, -0.70, -0.04]) {
        b.box(0.11, 0.30, 0.09, PALETTE.timberDark, sx, 0.46, sz);
      }
      b.box(0.12, 0.12, 0.12, PALETTE.iron, sx, 0.48, -1.35);
    }
    b.box(1.04, 0.24, 0.08, PALETTE.timberDark, 0, 0.48, -1.36);
  } else if (sideStyle === "slattedRack") {
    // Splayed open-slatted wooden harvest harvest-wain racks overflowing with golden wheat!
    for (const sx of [-1, 1]) {
      for (const sz of [-1.28, -0.82, -0.36]) {
        addCenteredBox(b, 0.07, 0.72, 0.07, PALETTE.timberDark, sx * 0.54, 0.80, sz, 0, 0, -sx * 0.22);
      }
      addCenteredBox(b, 0.065, 0.08, 1.12, PALETTE.timberLight, sx * 0.53, 0.74, -0.82, 0, 0, -sx * 0.22);
      addCenteredBox(b, 0.065, 0.08, 1.16, PALETTE.timberMid, sx * 0.58, 1.02, -0.82, 0, 0, -sx * 0.22);
    }
    b.box(1.04, 0.30, 0.08, PALETTE.timberDark, 0, 0.48, -1.36);
  } else {
    // Baker's open market stall wagon: low side rails + 4 slender canopy corner posts
    for (const sx of [-0.50, 0.50]) {
      b.box(0.08, 0.26, 1.42, PALETTE.timberLight, sx, 0.48, -0.69);
      b.box(0.10, 0.07, 1.44, PALETTE.timberDark, sx, 0.70, -0.69);
    }
    b.box(1.04, 0.26, 0.08, PALETTE.timberDark, 0, 0.48, -1.36);
  }

  // Front driver dashboard & elevated wooden seat bench
  b.box(1.00, 0.28, 0.09, PALETTE.timberDark, 0, 0.50, 0.00);
  b.box(0.96, 0.12, 0.26, PALETTE.timberLight, 0, 0.76, -0.10);
  b.box(0.96, 0.18, 0.07, PALETTE.timberDark, 0, 0.86, -0.22);

  // Twin Sturdy Timber Hitch Shafts + Swingle-Tree Yoke reaching cleanly forward to the Draft Horse collar!
  for (const sx of [-0.25, 0.25]) {
    addCenteredBox(b, 0.055, 0.065, 1.06, PALETTE.timberDark, sx, 0.64, 0.50, -0.18, 0, 0);
  }
  b.box(0.62, 0.075, 0.085, PALETTE.timberMid, 0, 0.53, 0.14);

  // Anatomically Sculpted Bay Draft Horse in front (z = +0.20..+1.46, grounded cleanly at y = 0.0!)
  addSculptedDraftHorse(b, 0, 0, 0.70);
}

/**
 * Master-Craft KayKit-Inspired Covered Medieval Merchant Supply Wagon + Sculpted Draft Horse (+Z).
 * Classic covered fallback (`cartWood`).
 */
function buildCartWood(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();
  addWagonChassisAndHorse(b, "fullRibbed");

  // GENEROUS SHAPED COMMODITY CARGO BED (`roof` = `whiteRoofBase` -> tinted per commodity color!):
  addBarrelVaultCanopy(r, 1.06, 0.58, 0.86, PALETTE.whiteRoofBase, 0, 0.90, -0.92);
  addBarrelVaultCanopy(b, 1.10, 0.60, 0.08, PALETTE.timberDark, 0, 0.90, -1.32);
  addBarrelVaultCanopy(b, 1.10, 0.60, 0.08, PALETTE.timberDark, 0, 0.90, -0.52);
  r.box(0.76, 0.50, 0.72, PALETTE.whiteRoofBase, 0, 0.50, -0.94);
  r.box(0.46, 0.42, 0.36, PALETTE.whiteRoofBase, -0.18, 0.50, -0.36, 0.08);
  r.dodeca(0.24, PALETTE.whiteRoofBase, 0.22, 0.76, -0.36, 1.0, 0.85, 0.95);
  addCenteredCyl(r, 0.18, 0.18, 0.44, 8, PALETTE.whiteRoofBase, 0, 1.60, -0.92, 0, 0, Math.PI / 2);
  addCenteredCyl(b, 0.195, 0.195, 0.05, 8, PALETTE.iron, -0.12, 1.60, -0.92, 0, 0, Math.PI / 2);
  addCenteredCyl(b, 0.195, 0.195, 0.05, 8, PALETTE.iron, 0.12, 1.60, -0.92, 0, 0, Math.PI / 2);

  return {
    id: "cartWood",
    body: b.build(),
    roof: r.build(),
    bounds: { width: 1.5, depth: 3.0, height: 1.85 },
  };
}

/**
 * 1. Open Timber Log Dray (`cartTimber`): flatbed with stanchion stakes carrying a towering
 *    4-tier strapped pyramid of debarked logs with bright pale circular cut ends!
 */
export function buildCartTimber(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();
  addWagonChassisAndHorse(b, "flatbed");

  // 4-tier pyramid stack of 10 round logs aligned along Z (distinct pale cut circular ends front & back!)
  const logLen = 1.24;
  const logZ = -0.82;
  const logR = 0.128;
  const rows: readonly { y: number; xs: readonly number[] }[] = [
    { y: 0.64, xs: [-0.36, -0.12, 0.12, 0.36] },
    { y: 0.86, xs: [-0.24, 0.0, 0.24] },
    { y: 1.08, xs: [-0.12, 0.12] },
    { y: 1.30, xs: [0.0] },
  ];
  for (let rowIdx = 0; rowIdx < rows.length; rowIdx++) {
    const row = rows[rowIdx]!;
    for (let i = 0; i < row.xs.length; i++) {
      const lx = row.xs[i]!;
      const barkHex = (rowIdx + i) % 2 === 0 ? PALETTE.timberMid : PALETTE.timberDark;
      const lenVar = logLen + ((i + rowIdx) % 2) * 0.06;
      addCenteredCyl(b, logR, logR, lenVar, 7, barkHex, lx, row.y, logZ, Math.PI / 2, 0, 0);
      addCenteredCyl(b, logR * 0.82, logR * 0.82, lenVar + 0.03, 7, ACCENT.woodCutEnd, lx, row.y, logZ, Math.PI / 2, 0, 0);
    }
  }

  // Twin dark iron lashing chains wrapping around the log pyramid
  for (const cz of [-1.14, -0.52]) {
    b.box(0.98, 0.055, 0.055, PALETTE.iron, 0, 0.72, cz);
    b.box(0.76, 0.055, 0.055, PALETTE.iron, 0, 0.96, cz);
    b.box(0.46, 0.055, 0.055, PALETTE.iron, 0, 1.20, cz);
    b.box(0.26, 0.055, 0.055, PALETTE.iron, 0, 1.42, cz);
  }

  // Clean trade-view tintable timber-guild pennant on front corner stanchion (keeps log pyramid top 100% crisp!)
  b.cyl(0.025, 0.03, 0.56, 5, PALETTE.timberDark, 0.48, 1.06, -0.26);
  r.box(0.05, 0.24, 0.38, PALETTE.whiteRoofBase, 0.48, 1.38, -0.44);

  return {
    id: "cartTimber",
    body: b.build(),
    roof: r.build(),
    bounds: { width: 1.5, depth: 3.0, height: 1.85 },
  };
}

/**
 * 2. Heavy Masonry Brick Wagon (`cartBricks`): low-walled dray stacked high with neat staggered
 *    courses of vivid terracotta-red & kiln-ochre clay bricks with dark recessed course lines!
 */
export function buildCartBricks(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();
  addWagonChassisAndHorse(b, "lowWall");

  // Wooden masonry pallet base sitting cleanly on the deck
  b.box(0.94, 0.07, 1.12, PALETTE.timberLight, 0, 0.51, -0.80);

  // 5 neat staggered courses of vivid terracotta-red clay bricks rising prominently to y = 1.48!
  const brickW = 0.26;
  const brickH = 0.145;
  const brickD = 0.30;
  const paletteCycle = [ACCENT.brickVivid, PALETTE.terracotta, PALETTE.brickWarm, PALETTE.clayOchre];

  for (let layer = 0; layer < 5; layer++) {
    const by = 0.58 + layer * 0.165;
    // Recessed dark mortar/shadow core between brick courses
    if (layer > 0) {
      b.box(0.84 - layer * 0.02, 0.03, 0.98 - layer * 0.02, PALETTE.brickDark, 0, by - 0.02, -0.80);
    }
    const cols = layer < 4 ? 3 : 2;
    const rows = layer < 4 ? 3 : 2;
    for (let ix = 0; ix < cols; ix++) {
      for (let iz = 0; iz < rows; iz++) {
        // Leave 1 brick off the top corner so the stepped masonry bond reads unmistakably!
        if (layer === 4 && ix === 1 && iz === 1) continue;
        const bx = (ix - (cols - 1) / 2) * 0.295 + (layer % 2 === 1 ? 0.02 : -0.02);
        const bz = -0.80 + (iz - (rows - 1) / 2) * 0.33;
        const hex = paletteCycle[(layer * 3 + ix + iz) % paletteCycle.length]!;
        b.box(brickW, brickH, brickD, hex, bx, by, bz);
      }
    }
  }

  // Clean trade-view tintable masonry pennant on front corner stake (keeps brick courses 100% crisp!)
  b.cyl(0.025, 0.03, 0.72, 5, PALETTE.timberDark, -0.48, 0.74, -0.26);
  r.box(0.05, 0.24, 0.36, PALETTE.whiteRoofBase, -0.48, 1.22, -0.42);

  return {
    id: "cartBricks",
    body: b.build(),
    roof: r.build(),
    bounds: { width: 1.5, depth: 3.0, height: 1.85 },
  };
}

/**
 * 3. Golden Harvest Grain Wagon (`cartGrain`): splayed slatted wooden harvest rack-wagon overflowing
 *    with a voluminous mounded golden-ochre wheat sheaf pile & plump tied burlap grain sacks!
 */
export function buildCartGrain(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();
  addWagonChassisAndHorse(b, "slattedRack");

  // Voluminous golden-ochre wheat sheaf mound bulging generously above the splayed harvest racks!
  b.box(0.96, 0.44, 1.06, PALETTE.wheatRich, 0, 0.51, -0.82);
  b.gableRoof(1.12, 0.48, 1.08, PALETTE.strawGold, 0, 0.94, -0.82, Math.PI / 2);
  // Sculpted protruding golden wheat sheaf bundles & sunlit crests
  b.dodeca(0.36, PALETTE.strawGold, -0.24, 1.18, -1.04, 1.15, 0.82, 1.05, 0.25);
  b.dodeca(0.38, ACCENT.wheatTip, 0.20, 1.24, -0.78, 1.12, 0.86, 1.15, -0.35);
  b.dodeca(0.34, PALETTE.wheatRich, -0.06, 1.38, -0.88, 1.20, 0.76, 1.10, 0.5);
  // Dark hemp rope bands cinching the wheat mound down to the harvest rack
  b.box(1.06, 0.05, 0.06, PALETTE.timberDark, 0, 1.18, -1.04);
  b.box(1.06, 0.05, 0.06, PALETTE.timberDark, 0, 1.18, -0.60);

  // 2 plump tied burlap grain sacks tucked behind the driver bench & at the rear
  addSack(b, 0.20, 0.54, PALETTE.clothCream, -0.24, 0.51, -0.34);
  addSack(b, 0.20, 0.52, PALETTE.thatch, 0.24, 0.51, -0.36);

  // Trade-view tintable crowning harvest sheaf + grain guild pennant on `roof`
  r.dodeca(0.28, PALETTE.whiteRoofBase, 0.0, 1.48, -0.84, 1.25, 0.70, 1.10, 0.15);
  b.cyl(0.025, 0.03, 0.68, 5, PALETTE.timberDark, 0.48, 0.96, -0.28);
  r.box(0.05, 0.24, 0.36, PALETTE.whiteRoofBase, 0.48, 1.38, -0.44);

  return {
    id: "cartGrain",
    body: b.build(),
    roof: r.build(),
    bounds: { width: 1.5, depth: 3.0, height: 1.85 },
  };
}

/**
 * 4. Vineyard Wine Cask Dray (`cartWine`): open wooden cradle dray carrying 4 banded oak wine barrels
 *    with dark iron hoops, bulging oak staves, rich burgundy painted cask heads & brass bung taps!
 */
export function buildCartWine(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();
  addWagonChassisAndHorse(b, "lowWall");

  // Helper: high-craft wine cask with bulging oak staves, iron hoops, burgundy painted ends & brass bung!
  const addWineCask = (x: number, y: number, z: number, rad: number, len: number, upright: boolean) => {
    if (!upright) {
      // Horizontal cask lying along Z so burgundy circular heads face front & rear (and oak staves face sides!)
      const cy = y + rad;
      addCenteredCyl(b, rad * 0.88, rad * 0.98, len * 0.52, 9, PALETTE.timberMid, x, cy, z - len * 0.24, Math.PI / 2, 0, 0);
      addCenteredCyl(b, rad * 0.98, rad * 0.88, len * 0.52, 9, PALETTE.timberLight, x, cy, z + len * 0.24, Math.PI / 2, 0, 0);
      // Bold dark iron barrel hoops
      for (const hz of [-len * 0.34, 0, len * 0.34]) {
        const hr = hz === 0 ? rad * 1.01 : rad * 0.96;
        addCenteredCyl(b, hr, hr, 0.06, 9, PALETTE.iron, x, cy, z + hz, Math.PI / 2, 0, 0);
      }
      // Deep burgundy painted circular wine cask heads + gleaming brass spigot bung!
      addCenteredCyl(b, rad * 0.78, rad * 0.78, len + 0.03, 9, ACCENT.wineBurgundy, x, cy, z, Math.PI / 2, 0, 0);
      addCenteredCyl(b, 0.045, 0.045, len + 0.07, 6, PALETTE.brass, x, cy - rad * 0.25, z, Math.PI / 2, 0, 0);
    } else {
      b.cyl(rad * 0.88, rad * 0.98, len * 0.5, 9, PALETTE.timberMid, x, y, z);
      b.cyl(rad * 0.84, rad * 0.98, len * 0.5, 9, PALETTE.timberLight, x, y + len * 0.5, z);
      b.cyl(rad * 1.00, rad * 1.00, 0.055, 9, PALETTE.iron, x, y + len * 0.22, z);
      b.cyl(rad * 1.00, rad * 1.00, 0.055, 9, PALETTE.iron, x, y + len * 0.74, z);
      b.cyl(rad * 0.76, rad * 0.76, 0.03, 9, ACCENT.wineBurgundy, x, y + len - 0.01, z);
    }
  };

  // Wooden cradle chocks under the lower casks
  b.box(0.92, 0.12, 0.12, PALETTE.timberDark, 0, 0.51, -1.16);
  b.box(0.92, 0.12, 0.12, PALETTE.timberDark, 0, 0.51, -0.66);

  // 4 Prominent Wine Barrels: 2 wide lower horizontal casks + 1 towering top pyramid cask + 1 upright cask!
  addWineCask(-0.26, 0.53, -0.92, 0.24, 0.74, false);
  addWineCask(0.26, 0.53, -0.92, 0.24, 0.74, false);
  addWineCask(0.0, 0.96, -0.92, 0.25, 0.76, false); // proud top wine cask reaching y = 1.46!
  addWineCask(-0.22, 0.51, -0.38, 0.21, 0.58, true);
  addWineCask(0.22, 0.51, -0.38, 0.21, 0.58, true);

  // Clean trade-view tintable vintner pennant on front corner stake (keeps top oak wine cask silhouette pure!)
  b.cyl(0.025, 0.03, 0.78, 5, PALETTE.timberDark, -0.48, 0.74, -0.26);
  r.box(0.05, 0.26, 0.38, PALETTE.whiteRoofBase, -0.48, 1.26, -0.44);

  return {
    id: "cartWine",
    body: b.build(),
    roof: r.build(),
    bounds: { width: 1.5, depth: 3.0, height: 1.85 },
  };
}

/**
 * 5. Baker's Market Bread Cart (`cartBread`): open-sided market wagon topped with a cheerful
 *    cream-and-terracotta striped sun canopy over woven baskets brimming with golden bread loaves!
 */
export function buildCartBread(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();
  addWagonChassisAndHorse(b, "market");

  // 4 slender wooden sun-canopy corner posts rising from the cart corners
  for (const sx of [-0.47, 0.47]) {
    for (const sz of [-1.30, -0.32]) {
      b.box(0.065, 1.00, 0.065, PALETTE.timberDark, sx, 0.54, sz);
    }
  }
  b.box(1.02, 0.06, 0.06, PALETTE.timberMid, 0, 1.48, -1.30);
  b.box(1.02, 0.06, 0.06, PALETTE.timberMid, 0, 1.48, -0.32);

  // Cheerful Cream-and-Terracotta Striped Pitched Sun Canopy (top at y = 1.83 <= 1.85!)
  // Alternating cream stripes in `body` + tintable warm terracotta/gold stripes in `roof`!
  const stripeZs = [-1.22, -1.01, -0.80, -0.59, -0.38];
  for (let i = 0; i < stripeZs.length; i++) {
    const sz = stripeZs[i]!;
    if (i % 2 === 0) {
      r.gableRoof(0.22, 0.31, 1.18, PALETTE.whiteRoofBase, 0, 1.48, sz, Math.PI / 2);
    } else {
      b.gableRoof(0.22, 0.31, 1.18, PALETTE.clothCream, 0, 1.48, sz, Math.PI / 2);
    }
  }
  b.box(0.07, 0.055, 1.16, PALETTE.timberDark, 0, 1.775, -0.80);

  // Raised wooden baker's display table inside the open cart so the bread baskets pop vividly!
  b.box(0.92, 0.24, 0.96, PALETTE.timberLight, 0, 0.51, -0.84);

  // 4 Woven Wicker Baskets brimming over with golden-brown crusted bread loaves!
  const basketCoords: readonly [number, number][] = [
    [-0.24, -1.06],
    [0.24, -1.06],
    [-0.24, -0.62],
    [0.24, -0.62],
  ];
  for (let bi = 0; bi < basketCoords.length; bi++) {
    const [bx, bz] = basketCoords[bi]!;
    // Flared woven wicker basket rim
    b.cyl(0.21, 0.16, 0.22, 8, PALETTE.thatch, bx, 0.74, bz);
    b.cyl(0.22, 0.22, 0.045, 8, PALETTE.timberMid, bx, 0.93, bz);
    // 3 plump golden-brown crusted artisan bread loaves piled proudly above the basket rim!
    b.dodeca(0.115, ACCENT.breadCrust, bx - 0.06, 1.00, bz - 0.04, 1.25, 0.72, 0.88, 0.2 + bi);
    b.dodeca(0.115, ACCENT.breadBaked, bx + 0.07, 1.01, bz + 0.05, 1.22, 0.74, 0.86, -0.4 + bi);
    b.dodeca(0.11, ACCENT.breadCrust, bx, 1.10, bz, 1.28, 0.70, 0.82, 0.6 * bi);
  }
  // Small flour sack tucked right behind driver seat
  addSack(b, 0.15, 0.38, PALETTE.clothCream, 0.26, 0.51, -0.26);

  return {
    id: "cartBread",
    body: b.build(),
    roof: r.build(),
    bounds: { width: 1.5, depth: 3.0, height: 1.85 },
  };
}

/**
 * 6. Dyed-Textile Bolt Merchant Wagon (`cartCloth`): open drapery wagon stacked high with vivid
 *    cylindrical rolled bolts of royal-purple, deep cobalt, saffron, crimson & teal dyed cloth!
 */
export function buildCartCloth(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();
  addWagonChassisAndHorse(b, "lowWall");

  // Helper: crisp cylindrical rolled fabric bolt with lighter inner core spiral ring on both ends!
  const addClothBolt = (x: number, y: number, z: number, rad: number, len: number, hex: number, alongX: boolean) => {
    if (alongX) {
      addCenteredCyl(b, rad, rad, len, 9, hex, x, y, z, 0, 0, Math.PI / 2);
      addCenteredCyl(b, rad * 0.45, rad * 0.45, len + 0.03, 7, PALETTE.clothCream, x, y, z, 0, 0, Math.PI / 2);
    } else {
      addCenteredCyl(b, rad, rad, len, 9, hex, x, y, z, Math.PI / 2, 0, 0);
      addCenteredCyl(b, rad * 0.45, rad * 0.45, len + 0.03, 7, PALETTE.clothCream, x, y, z, Math.PI / 2, 0, 0);
    }
  };

  // Wooden end-stanchions holding the towering pyramid of vivid cloth rolls
  for (const sx of [-0.46, 0.46]) {
    b.box(0.07, 0.62, 0.07, PALETTE.timberDark, sx, 0.68, -1.30);
    b.box(0.07, 0.62, 0.07, PALETTE.timberDark, sx, 0.68, -0.34);
  }

  // Towering 3-tier pyramid of colorful dyed fabric bolts (royal purple, cobalt blue, saffron, crimson, teal)!
  // Bottom tier (3 bolts along Z)
  addClothBolt(-0.29, 0.69, -0.82, 0.165, 0.96, ACCENT.clothPurple, false);
  addClothBolt(0.0, 0.69, -0.82, 0.165, 0.98, ACCENT.clothCobalt, false);
  addClothBolt(0.29, 0.69, -0.82, 0.165, 0.96, ACCENT.clothSaffron, false);
  // Middle tier (3 bolts stacked crosswise along X so the colorful roll-ends shine from the sides!)
  addClothBolt(0.0, 0.99, -1.08, 0.155, 0.96, PALETTE.clothCrimson, true);
  addClothBolt(0.0, 0.99, -0.78, 0.155, 0.98, ACCENT.clothPurple, true);
  addClothBolt(0.0, 0.99, -0.48, 0.155, 0.96, PALETTE.clothTeal, true);
  // Top tier (2 vivid bolts + crowning trade-tintable bolt in `roof` reaching y = 1.56!)
  addClothBolt(-0.16, 1.26, -0.82, 0.15, 0.96, ACCENT.clothSaffron, false);
  addClothBolt(0.16, 1.26, -0.82, 0.15, 0.96, ACCENT.clothCobalt, false);

  // Taut cream hemp lashing ropes crisscrossing the textile bolts
  b.box(0.96, 0.045, 0.045, PALETTE.clothCream, 0, 1.15, -1.08);
  b.box(0.96, 0.045, 0.045, PALETTE.clothCream, 0, 1.15, -0.54);

  // Crowning merchant-tinted top cloth bolt (with cream inner spiral core!) & drapery pennant on `roof`
  addCenteredCyl(r, 0.145, 0.145, 0.94, 9, PALETTE.whiteRoofBase, 0, 1.49, -0.82, Math.PI / 2, 0, 0);
  addCenteredCyl(b, 0.065, 0.065, 0.97, 7, PALETTE.clothCream, 0, 1.49, -0.82, Math.PI / 2, 0, 0);
  b.cyl(0.025, 0.03, 0.78, 5, PALETTE.timberDark, 0.48, 0.74, -0.26);
  r.box(0.05, 0.28, 0.38, PALETTE.whiteRoofBase, 0.48, 1.28, -0.42);

  return {
    id: "cartCloth",
    body: b.build(),
    roof: r.build(),
    bounds: { width: 1.5, depth: 3.0, height: 1.85 },
  };
}

/**
 * Charismatic Floating Tabletop Agent Avatar Pawn (`agentMeeple`, `1.8 × 1.8 × 3.6`, `body + roof + animated: bobY`):
 * Designed cleanly WITHOUT a chunky stone pedestal slab so it floats gracefully above its detached
 * luminous ground halo ring (`minY = 0.000` at the sleek beveled gilded cloak hem rim!):
 * - `body`: beveled gilded brass cloak hem collar, angled front ceremonial sash, glowing chest medallion,
 *   rolled policy scroll & brass neck ring.
 * - `roof`: sleek sculpted cloaked Tabletop Meeple avatar with heroic mantle shoulders & faceted head
 *   (`whiteRoofBase` -> exact dynamic agent faction color!).
 * - `animated` (`mode: "bobY"`): gently floating 4-point gilded geometric crown & radiant diamond crest!
 */
function buildAgentMeeple(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  // Sleek Beveled Gilded Cloak Hem Rim grounded cleanly at y = 0.000 (ZERO chunky stone disc underneath!)
  b.cyl(0.62, 0.56, 0.14, 12, ACCENT.brassBright, 0, 0, 0);
  b.cyl(0.60, 0.63, 0.08, 12, ACCENT.lapisDeep, 0, 0.14, 0);

  // Charismatic Sculpted Cloaked Tabletop Meeple Avatar (`roof` = dynamic agent faction color!)
  r.cyl(0.32, 0.60, 1.66, 10, PALETTE.whiteRoofBase, 0, 0.22, 0);
  r.cyl(0.58, 0.36, 0.36, 10, PALETTE.whiteRoofBase, 0, 1.84, 0);
  r.cyl(0.24, 0.54, 0.20, 10, PALETTE.whiteRoofBase, 0, 2.18, 0);
  // Sweeping sculpted tabletop meeple mantle arms at flanks (crisp iconic silhouette from Street & District!)
  addCenteredBox(r, 0.20, 0.68, 0.24, PALETTE.whiteRoofBase, -0.45, 1.72, 0.02, 0, 0, 0.26);
  addCenteredBox(r, 0.20, 0.68, 0.24, PALETTE.whiteRoofBase, 0.45, 1.72, 0.02, 0, 0, -0.26);

  // Gilded ceremonial front sash (angled to hug the tapered cloak flush, +0.03u proud!) & carried policy scroll
  addCenteredBox(b, 0.16, 1.05, 0.06, ACCENT.brassBright, 0, 1.12, 0.48, -0.17, 0, 0);
  b.box(0.24, 0.16, 0.10, PALETTE.hearthGlow, 0, 1.68, 0.43);
  addCenteredCyl(b, 0.068, 0.068, 0.44, 6, PALETTE.clothCream, 0.48, 1.48, 0.22, 0.32, 0.2, 0.45);
  addCenteredCyl(b, 0.086, 0.086, 0.07, 6, ACCENT.brassBright, 0.48, 1.48, 0.22, 0.32, 0.2, 0.45);

  // Gleaming brass collar ring + sculpted Tabletop Meeple Head (`roof`)
  b.cyl(0.23, 0.29, 0.10, 8, ACCENT.brassBright, 0, 2.36, 0);
  r.dodeca(0.33, PALETTE.whiteRoofBase, 0, 2.74, 0, 0.96, 1.04, 0.96);

  // Animated Floating Gilded Geometric Crown & Radiant Crest Crystal (`mode: "bobY"`, peaks at `3.52u <= 3.60u`!)
  const anim = new MeshComposer();
  const crownPivot: readonly [number, number, number] = [0, 3.24, 0];
  addSelectionMarker(anim, 0.32, 0.055, 8, ACCENT.brassBright, 0, -0.02, 0, 0, 0);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    anim.cone(0.07, 0.18, 4, ACCENT.brassBright, Math.cos(a) * 0.32, 0.01, Math.sin(a) * 0.32, -a);
  }
  anim.cone(0.11, 0.18, 4, PALETTE.hearthGlow, 0, 0.10, 0, Math.PI / 4);
  anim.cyl(0.11, 0.02, 0.14, 4, ACCENT.brassBright, 0, -0.04, 0, 0, Math.PI / 4);

  return {
    id: "agentMeeple",
    body: b.build(),
    roof: r.build(),
    animated: {
      geometry: anim.build(),
      pivot: crownPivot,
      mode: "bobY",
    },
    bounds: { width: 1.8, depth: 1.8, height: 3.6 },
  };
}

/** Open-ended tapered bark trunk/bough segment (ONLY 10 tris for 5-sided cylinder — zero hidden interior end caps!). */
function addBarkLimb(
  c: MeshComposer,
  rTop: number,
  rBot: number,
  h: number,
  segs: number,
  colorHex: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  centered = false,
): void {
  const g = new CylinderGeometry(rTop, rBot, h, segs, 1, true);
  if (!centered) g.translate(0, h / 2, 0);
  c.addGeometry(g, colorHex, { x, y, z, rx, ry, rz }, { bottom: 0.78, top: 1.02, jitter: 0.03 });
  g.dispose();
}


/** Position-based displacement keeps duplicated edges of flat-shaded facets welded. */
function weather(src: BufferGeometry, seed: number, strength: number) {
  const pos=src.getAttribute("position");
  for(let i=0;i<pos.count;i++) {
    const x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i);
    const value = Math.sin(17*x+37*y+11*z+seed*3.1)*0.56 + Math.cos(7*x-9*y+19*z+seed)*0.44;
    const k=1+strength*value;
    pos.setXYZ(i,x*k,y*(1+strength*value*0.68),z*k);
  }
  return src;
}

function lobe(c:MeshComposer, seed:number, x:number,y:number,z:number, rx:number,ry:number,rz:number, hex:number) {
  const g=weather(new IcosahedronGeometry(1,0),seed,0.17);
  c.addGeometry(g,hex,{x,y,z,sx:rx,sy:ry,sz:rz,ry:seed*1.72},{bottom:0.72,top:1.13,jitter:0.063});
  g.dispose();
}

/** The inner branches receive less skylight, while the top faces pick up warm sun. */
function canopy(c: MeshComposer, bottom: number, top: number, radius: number): BufferGeometry {
  const geo=c.build(), pos=geo.getAttribute("position"), color=geo.getAttribute("color");
  for(let i=0;i<pos.count;i++) {
    const t=Math.max(0,Math.min(1,(pos.getY(i)-bottom)/(top-bottom)));
    const edge=Math.min(1,Math.hypot(pos.getX(i),pos.getZ(i))/radius);
    const light=0.59+0.29*edge+0.37*t;
    color.setXYZ(i,color.getX(i)*light*(0.95+0.23*t),color.getY(i)*light,color.getZ(i)*light*(1.09-0.18*t));
  }
  return geo;
}

// Cedar board grain runs along U. Project the trunk length onto that axis.
function trunk(b: MeshComposer): BufferGeometry {
  const geo=b.build(), uv=geo.getAttribute("uv"), pos=geo.getAttribute("position");
  for (let i=0;i<uv.count;i++) uv.setXY(i,pos.getY(i)*0.23,uv.getX(i)*0.42+0.43);
  return geo;
}

function buildTreeCypress(): AssetBundle {
  const b=new MeshComposer(), c=new MeshComposer();
  addBarkLimb(b,0.11,0.22,0.83,5,0x76513a,0,0,0);
  addBarkLimb(b,0.049,0.12,2.38,5,0x714832,0,0.81,0);
  // Two overlapping, unevenly waisted cones. Pull the bottom ring inward
  // so neither skirt presents a hard horizontal ledge against the sky.
  for(let k=0;k<2;k++) {
    const g=new ConeGeometry(1,2,8,3);
    const pos=g.getAttribute("position");
    for(let i=0;i<pos.count;i++) {
      const t=(pos.getY(i)+1)*0.5;
      const a=pos.getX(i), z=pos.getZ(i);
      const waist=t<0.1?0.48:t<0.5?1.32:(k===0?2.16:1.62);
      pos.setXYZ(i,a*waist+0.07*t, t*2-1+(a*z)*0.11,z*waist-0.04*t);
    }
    weather(g,7+k,0.105);
    c.addGeometry(g,k===0?0x405737:0x435f3b,{
      x:k*0.035,y:k===0?2.54:3.85,z:0,sx:k===0?0.79:0.607,sy:k===0?1.76:1.59,sz:k===0?0.73:0.57,ry:0.46*k,
    });
    g.dispose();
  }
  return {id:"treeCypress",body:trunk(b),roof:canopy(c,0.7,5.6,0.82),bounds:{width:1.8,depth:1.8,height:5.6}};
}

/** A broken dry-stone return, herbs and a pair of low terrace beds.
 * The orchard trees beside it are supplied by the existing species pools. */
export function pastureEdge(m: Masonry,x:number,z:number,yaw:number,ground:(x:number,z:number)=>number,size=1) {
  const c=Math.cos(yaw),s=Math.sin(yaw);
  const bed=(u:number,v:number,w:number,h:number,d:number,tint:number,rise=0)=>{
    const px=x+(c*u+s*v)*size,pz=z+(-s*u+c*v)*size;
    m.box(px,ground(px,pz)+rise-.035,pz,w*size,h+.035,d*size,tint,yaw);
  };
  const seed=parcelSeed(x,z);
  for(let i=0;i<7;i++) {
    const u=(i-3)*.84, t=parcelSeed(x+i,z-i);
    bed(u,.89+t*.08,.84,.29+t*.11,.32,i%2 ? 0xb59b78 : 0xa69073);
    if(t>.18)bed(u,.93,.8,.092,.35,0xc3ac8b,.29+t*.11);
    if(t>.52)bed(u,.54,.58,.29,.45,t>.81 ? 0x7d8c46 : 0x556532);
  }
  bed(-2.78,-.31,.29,.33,2.2,0xa18a6b);
  if(seed<.58) {
    for(let i=0;i<3;i++) {
      const u=-1.85+i*1.1;
      bed(u,-.52,.94,.096,1.52,0x765039);
      for (const dir of [-1,1]) bed(u+dir*.21,-.52,.32,.18+i*.033,1.38,i===1 ? 0x94a356 : 0x6a863d,.096);
    }
  } else {
    for(const dir of [-1,1])bed(dir*1.8,-.52,.12,.87,.13,PORT.cedar);
    for(const h of [.31,.65])bed(0,-.52,3.72,.092,.09,0x996036,h);
  }
}

export function buildStonePine(): AssetBundle {
  const b=new MeshComposer(), c=new MeshComposer();
  addBarkLimb(b,0.105,0.212,3.98,5,0x815438,0,0,0,0.02,0,0.028);
  for(let j=0;j<3;j++) {
    const a=j*2*Math.PI/3;
    addBarkLimb(b,0.043,0.109,1.22,4,0x85563c,-0.09,3.12,0.07,0.86,a);
    lobe(c,j+2,Math.sin(a)*0.89,4.24+j*0.084,Math.cos(a)*0.85,1.37,0.69,1.31,0x56683f);
  }
  lobe(c,9,-0.12,4.7,0.08,1.57,0.76,1.56,0x637b44);
  lobe(c,15,-0.71,4.48,0.66,1.16,0.65,1.18,0x617b48);
  return {id:"treeStonePine",body:trunk(b),roof:canopy(c,3.56,5.6,2.1),bounds:{width:4.8,depth:4.8,height:5.6}};
}

function buildTreeBroadleaf(): AssetBundle {
  const b=new MeshComposer(), c=new MeshComposer();
  addBarkLimb(b,0.19,0.31,0.94,5,0x74513c,0,0,0,0,0,0.14);
  addBarkLimb(b,0.136,0.21,1.12,5,0x84634c,-0.126,0.86,0,0.08,0,-0.25);
  for(let j=0;j<3;j++) {
    const a=0.36+j*Math.PI*2/3;
    addBarkLimb(b,0.063,0.134,1.27,5,0x79604a,0.1,1.76,0.07,0.74,a);
    lobe(c,j+21,0.04+Math.sin(a)*0.84,2.89+j*0.11,Math.cos(a)*0.81,1.024,1.09,1.03,0x7e8b5a);
  }
  lobe(c,29,0.1,3.71,0.04,1.19,1.034,1.13,0x909e70);
  return {id:"treeBroadleaf",body:trunk(b),roof:canopy(c,1.88,4.8,1.78),bounds:{width:3.8,depth:3.8,height:4.8}};
}

function buildRockOutcrop(): AssetBundle {
  const b=new MeshComposer();
  // Each rock has its own bearing and fracture pattern. Seat the actual lowest
  // displaced point, not the centre of its undeformed bounding sphere.
  for(const [x,z,r,flat,seed] of [[-0.63,-0.26,1.78,0.77,3],[1.08,-0.27,1.19,0.69,8],[0.48,1.07,0.89,0.63,13]] as const) {
    const g=weather(new DodecahedronGeometry(1,0),seed,0.168);
    g.rotateZ(seed*0.35).rotateY(seed*0.77);
    g.scale(r,r*flat,r*0.88);
    g.computeBoundingBox();
    b.addGeometry(g,0xb9ae98,{x,y:-0.15-g.boundingBox!.min.y,z},{bottom:0.6,top:1.12,jitter:0.07});
    g.dispose();
  }
  const geo=b.build(), pos=geo.getAttribute("position"), color=geo.getAttribute("color");
  for(let i=0;i<pos.count;i++) {
    const y=pos.getY(i), x=pos.getX(i), z=pos.getZ(i);
    const crevice=Math.exp(-((x-0.49)**2*4+(z+0.16)**2*0.53));
    const k=1-0.36*crevice*Math.max(0,1-y/2.1);
    color.setXYZ(i,color.getX(i)*k,color.getY(i)*k,color.getZ(i)*k);
  }
  // Tufts at the foot of the coast-facing fractures share the foliage batch.
  const skirt=new MeshComposer();
  for(const [x,z] of [[-1.42,0.87],[-1.27,0.89],[-0.58,1.1],[1.39,0.68],[1.7,0.51],[0.83,1.45]] as const) {
    for(let i=0;i<5;i++) {
      const t=i*2.4+x, dx=Math.sin(t), dz=Math.cos(t);
      const tx=x+dx*0.1, tz=z+dz*0.074, color=i%2 ? 0x92964d : 0x788143;
      const a:Point=[tx-dz*0.065,-0.05,tz+dx*0.065], b:Point=[tx+dz*0.065,-0.05,tz-dx*0.065];
      const tip:Point=[tx+dx*0.19,0.19+0.12*Math.sin(5.2*t)+i*0.021,tz+dz*0.19];
      skirt.face(color,a,b,tip).face(color,tip,b,a);
    }
  }
  return {id:"rockOutcrop",body:geo,roof:skirt.build(),bounds:{width:5.2,depth:4.4,height:2.8}};
}

function buildStockpileYard(): AssetBundle {
  const b = new MeshComposer();

  // Stone-curbed timber pallet yard deck
  b.box(4.2, 0.12, 4.2, PALETTE.stoneMid, 0, 0, 0);
  b.box(3.85, 0.08, 3.85, PALETTE.timberMid, 0, 0.12, 0);
  for (const lz of [-1.25, 0, 1.25]) {
    b.box(3.75, 0.04, 0.22, PALETTE.timberLight, 0, 0.18, lz);
  }

  const py = 0.22;
  // NW Quarter: Stacked Wooden Cargo Crates
  addCrate(b, 0.72, -1.15, py, -1.05, 0.08);
  addCrate(b, 0.68, -0.35, py, -1.12, -0.12);
  addCrate(b, 0.62, -0.78, py + 0.72, -1.08, 0.22);

  // NE Quarter: Tied Grain & Flour Sacks
  addSack(b, 0.32, 0.64, PALETTE.clothCream, 0.82, py, -1.18);
  addSack(b, 0.30, 0.60, PALETTE.thatch, 1.38, py, -1.05);
  addSack(b, 0.30, 0.58, PALETTE.clothCream, 1.08, py, -0.62);
  addSack(b, 0.26, 0.52, PALETTE.strawGold, 1.05, py + 0.54, -0.98);

  // SW Quarter: Stacked Terracotta Clay Bricks
  addBrickPallet(b, -0.95, py, 0.95, 4, 0.05);

  // SE Quarter: Banded Oak Barrels & Cut Timber Planks
  addBarrel(b, 0.30, 0.68, 0.85, py, 0.72, false);
  addBarrel(b, 0.30, 0.68, 1.48, py, 0.82, false);
  addBarrel(b, 0.28, 0.66, 1.12, py, 1.42, true, 0.18);
  addCutLog(b, 0.14, 1.35, -0.95, py, 0.02, 0.04);
  addCutLog(b, 0.14, 1.35, -0.95, py, -0.30, -0.04);

  return {
    id: "stockpileYard",
    body: b.build(),
    bounds: { width: 4.4, depth: 4.4, height: 1.8 },
  };
}

/**
 * Roman-Sumerpunk Two-Story Logistics Warehouse / Granary-Depot (`warehouse`, `4.6 × 3.8 × 3.4`, `body + roof`):
 * Unmistakable masonry-and-timber gable freight depot (`minY = 0.000`, `<= 1,550 tris`, ZERO Z-fighting!):
 * - Raised stepped dressed-limestone loading dock apron (`y = 0.00 -> 0.32`) with front freight steps.
 * - Tall two-story dressed-stone & half-timbered gable hall with **large dark-recessed arched double
 *   freight doors (`w=1.40, h=1.45`)** flanked by swung-open iron-strapped oak door leaves!
 * - Overhanging upper **loft loading hatch with projecting oak hoist gantry beam, iron pulley & hanging
 *   crate sling**, steeped faction-tinted gable clay roof (`roof`) & 360° buttressed/shuttered facades!
 * - Busy loading dock piled with wooden freight crates, banded barrels, tied grain sacks & a parked
 *   2-wheeled wooden hand-cart right in the loading bay!
 */
export function buildWarehouse(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  // 1. Raised Stepped Dressed-Limestone Loading Dock & Freight Apron (`y = 0.00 -> 0.32`, zero coplanar planes!)
  b.box(4.48, 0.16, 3.66, PALETTE.stoneDark, 0, 0, 0);
  b.box(4.28, 0.16, 3.46, PALETTE.stoneLight, 0, 0.16, -0.02);
  // Wide front street loading step on +Z (`z = 1.62..1.86`, below upper dock `y = 0.32`)
  b.box(1.86, 0.16, 0.24, PALETTE.plasterWarm, 0, 0, 1.74);

  const deckY = 0.32;

  // 2. Two-Story Stone & Half-Timbered Gable Warehouse Hall (`3.84 × 1.98 × 2.34`, centered at `z = -0.44`)
  const hz = -0.44;
  // Ground Story: Heavy Dressed Ashlar Limestone (`y = 0.32 -> 1.50`) with corner stone quoins
  b.box(3.84, 1.18, 2.34, PALETTE.stoneMid, 0, deckY, hz);
  for (const sx of [-1.86, 1.86]) {
    for (const sz of [-1.55, 0.67]) {
      b.box(0.28, 1.20, 0.28, PALETTE.stoneLight, sx, deckY, sz);
    }
  }
  // Sturdy oak girder stringcourse (`y = 1.50 -> 1.62`) + Babylonian glazed-lapis civic band (`y = 1.62 -> 1.78`)
  b.box(4.02, 0.12, 2.52, PALETTE.timberDark, 0, deckY + 1.18, hz);
  b.box(3.92, 0.16, 2.42, ACCENT.lapisMid, 0, deckY + 1.30, hz);

  // Upper Loft Story: Warm Cream Plaster & Heavy Dark-Oak Half-Timber Framing (`y = 1.78 -> 2.30`)
  const loftY = deckY + 1.46; // 1.78
  b.box(3.80, 0.52, 2.30, PALETTE.plasterCream, 0, loftY, hz);
  for (const px of [-1.84, -0.78, 0.78, 1.84]) {
    b.box(0.14, 0.56, 2.40, PALETTE.timberDark, px, loftY - 0.02, hz);
  }
  b.box(3.98, 0.10, 2.48, PALETTE.timberDark, 0, loftY + 0.48, hz);

  // Front & Rear Solid Cream-Plaster Triangular Gable Pediment Walls (`y = 2.28 -> 3.24`, ridge along Z!)
  b.gableRoof(2.30, 0.96, 3.80, PALETTE.plasterCream, 0, loftY + 0.50, hz, Math.PI / 2);
  b.box(0.14, 0.86, 0.08, PALETTE.timberDark, 0, loftY + 0.54, hz + 1.17); // front gable king-post truss
  b.box(0.14, 0.86, 0.08, PALETTE.timberDark, 0, loftY + 0.54, hz - 1.17); // rear gable king-post truss

  // 360° Side & Rear Architectural Detail (recessed shuttered loft windows & stone buttresses!)
  for (const sx of [-1.94, 1.94]) {
    for (const wz of [-0.96, 0.08]) {
      b.box(0.10, 0.42, 0.56, PALETTE.windowDark, sx, loftY + 0.06, wz);
      b.box(0.14, 0.08, 0.66, PALETTE.timberDark, sx, loftY + 0.46, wz);
    }
    b.box(0.16, 1.16, 0.34, PALETTE.stoneLight, sx, deckY, hz);
  }
  for (const rx of [-1.06, 0.0, 1.06]) {
    b.box(0.54, 0.42, 0.10, PALETTE.windowDark, rx, loftY + 0.06, hz - 1.18);
    b.box(0.64, 0.08, 0.14, PALETTE.timberDark, rx, loftY + 0.46, hz - 1.19);
    b.box(0.24, 1.16, 0.16, PALETTE.stoneLight, rx, deckY, hz - 1.20);
  }

  // 3. Large Dark-Recessed Arched Double Freight Doors (`w = 1.40, h = 1.45` on +Z facade, z = +0.75!)
  b.box(1.42, 1.42, 0.16, PALETTE.windowDark, 0, deckY, 0.72); // deep dark warehouse interior bay
  // Stone portal jamb piers + curved semicircular Roman stone arch crown & brass keystone!
  for (const sx of [-0.84, 0.84]) {
    b.box(0.28, 1.12, 0.30, PALETTE.plasterCream, sx, deckY, 0.76);
  }
  addRomanArch(b, 1.42, 0.52, 0.68, 0.28, PALETTE.plasterCream, 0, deckY + 1.02, 0.77, 0, 6);
  b.box(0.20, 0.24, 0.32, ACCENT.brassBright, 0, deckY + 1.52, 0.78);
  // Heavy iron-strapped oak double freight door leaves swung invitingly open flanking the bay!
  for (const s of [-1, 1]) {
    b.box(0.56, 1.14, 0.08, PALETTE.timberMid, s * 0.94, deckY + 0.02, 0.96, s * 0.58);
    b.box(0.58, 0.08, 0.11, PALETTE.iron, s * 0.94, deckY + 0.30, 0.96, s * 0.58);
    b.box(0.58, 0.08, 0.11, PALETTE.iron, s * 0.94, deckY + 0.86, 0.96, s * 0.58);
  }

  // 4. Overhanging Upper Loft Loading Hatch + Projecting Timber Hoist Gantry Beam & Hanging Cargo Sling!
  b.box(0.92, 0.68, 0.14, PALETTE.windowDark, 0, loftY + 0.08, 0.72); // open dark loft loading hatch
  b.box(1.06, 0.10, 0.18, PALETTE.timberDark, 0, loftY + 0.76, 0.74); // heavy timber lintel
  b.box(1.06, 0.10, 0.22, PALETTE.timberMid, 0, loftY + 0.02, 0.76);  // projecting loading sill
  // Open loft shutters flanking hatch
  for (const s of [-1, 1]) {
    b.box(0.32, 0.64, 0.07, PALETTE.timberLight, s * 0.64, loftY + 0.10, 0.78, s * 0.28);
  }
  // Projecting Oak Hoist Gantry Beam jutting cleanly from the front gable peak + Iron Pulley + Suspended Crate!
  b.box(0.16, 0.16, 1.18, PALETTE.timberDark, 0, loftY + 1.04, 1.08); // main cantilevered hoist beam (`z = 0.49..1.67`)
  addCenteredBox(b, 0.10, 0.56, 0.10, PALETTE.timberMid, 0, loftY + 0.86, 1.06, 0.78, 0, 0); // diagonal support strut
  addCenteredCyl(b, 0.12, 0.12, 0.08, 7, PALETTE.iron, 0, loftY + 0.96, 1.54, 0, Math.PI / 2, 0); // pulley wheel
  b.cyl(0.024, 0.024, 0.54, 5, PALETTE.clothCream, 0, loftY + 0.42, 1.54); // taut hoist rope
  addCrate(b, 0.34, 0, loftY + 0.08, 1.54, 0.18); // hoisted cargo crate suspended cleanly mid-lift!

  // 5. Overhanging Faction-Tinted Pitched Gable Clay Roof (`roof` mesh, true overhanging eaves over cream gable pediment!)
  addCenteredBox(r, 2.38, 0.11, 2.74, PALETTE.whiteRoofBase, -1.06, loftY + 0.99, hz, 0, 0, 0.448);
  addCenteredBox(r, 2.38, 0.11, 2.74, PALETTE.whiteRoofBase, 1.06, loftY + 0.99, hz, 0, 0, -0.448);
  b.box(0.18, 0.12, 2.78, PALETTE.timberDark, 0, loftY + 1.47, hz); // stout oak ridge beam (maxY = 3.37 <= 3.40!)

  // 6. Busy Raised Stone Loading Dock Apron: Crates, Barrels, Grain Sacks & Parked Wooden Hand-Cart!
  // West Loading Dock (-X): Stacked wooden freight crates & bulging tied grain sacks
  addCrate(b, 0.48, -1.66, deckY, 1.18, 0.08);
  addCrate(b, 0.44, -1.14, deckY, 1.24, -0.10);
  addCrate(b, 0.40, -1.42, deckY + 0.48, 1.20, 0.22);
  addSack(b, 0.20, 0.46, PALETTE.clothCream, -1.78, deckY, 1.50);
  addSack(b, 0.19, 0.42, PALETTE.thatch, -1.42, deckY, 1.54);

  // East Loading Dock (+X): Iron-hooped oak wine barrels
  addBarrel(b, 0.22, 0.54, 1.66, deckY, 1.16, false);
  addBarrel(b, 0.22, 0.54, 1.22, deckY, 1.12, false);
  addBarrel(b, 0.20, 0.50, 1.56, deckY, 1.50, true, 0.25);

  // Parked 2-Wheeled Wooden Hand-Cart loaded with sacks & bricks cleanly inside Z <= 1.90!
  const cx = 0.48;
  const cz = 1.22;
  for (const sx of [-0.28, 0.28]) {
    addCenteredCyl(b, 0.17, 0.17, 0.06, 7, PALETTE.timberDark, cx + sx, deckY + 0.17, cz, 0, 0, Math.PI / 2);
  }
  b.box(0.50, 0.18, 0.62, PALETTE.timberMid, cx, deckY + 0.18, cz, -0.10); // cart bed
  for (const sx of [-0.18, 0.18]) {
    b.box(0.05, 0.05, 0.36, PALETTE.timberDark, cx + sx, deckY + 0.22, cz + 0.38, -0.10); // push handles (maxZ = 1.78 <= 1.90!)
  }
  addSack(b, 0.16, 0.34, PALETTE.strawGold, cx - 0.08, deckY + 0.36, cz - 0.04);
  b.box(0.24, 0.16, 0.22, PALETTE.terracotta, cx + 0.12, deckY + 0.36, cz + 0.06, -0.10); // stacked clay bricks

  return {
    id: "warehouse",
    body: b.build(),
    roof: r.build(),
    bounds: { width: 4.6, depth: 3.8, height: 3.4 },
  };
}

// ================================================================================
// 4. ROUND 10 — CAESAR IV PARKS, PLAZAS, AQUEDUCTS, STREET DECOR, BARGE & CASTLE L3
// ================================================================================

/** Ground-level selection marker. */
function addSelectionMarker(
  c: MeshComposer,
  radius: number,
  thickness: number,
  segs: number,
  hex: number,
  cx: number,
  cy: number,
  cz: number,
  tiltX = 0,
  tiltZ = 0,
): void {
  const segLen = (2 * Math.PI * radius) / segs + thickness * 0.35;
  const cxT = Math.cos(tiltX);
  const sxT = Math.sin(tiltX);
  const czT = Math.cos(tiltZ);
  const szT = Math.sin(tiltZ);

  for (let i = 0; i < segs; i++) {
    const a = ((i + 0.5) / segs) * Math.PI * 2;
    // Point on horizontal XZ circle
    const px = Math.cos(a) * radius;
    const pz = Math.sin(a) * radius;
    // Apply tiltX then tiltZ
    const y1 = -pz * sxT;
    const z1 = pz * cxT;
    const x2 = px * czT - y1 * szT;
    const y2 = px * szT + y1 * czT;
    // Tangent along circle rotated similarly -> orient short bar cleanly via addGeometry on rotated box
    const g = new BoxGeometry(thickness, thickness, segLen);
    g.rotateY(-a);
    g.translate(px, 0, pz);
    if (tiltX !== 0) g.rotateX(tiltX);
    if (tiltZ !== 0) g.rotateZ(tiltZ);
    c.addGeometry(g, hex, { x: cx, y: cy, z: cz });
    g.dispose();
    void x2;
    void y2;
    void z1;
  }
}

/**
 * 1. Caesar IV Manicured Courtyard Park (`decorParkGarden`, 3.8 × 3.8 × 2.4):
 *    Honed travertine & limestone curb with 4-way cardinal gate bollards, clipped boxwood hedges,
 *    lush emerald lawn, warm stone cross-paths, 4 stone-edged organic rose & marigold beds,
 *    central carved travertine & burnished-bronze sundial urn, and 4 slender Italian cypresses!
 */
export function buildDecorParkGarden(): AssetBundle {
  const b = new MeshComposer();

  // Honed travertine & limestone perimeter curb + lush manicured emerald lawn
  b.box(3.72, 0.14, 3.72, PALETTE.stoneLight, 0, 0, 0);
  b.box(3.48, 0.08, 3.48, ACCENT.lawnBright, 0, 0.10, 0);

  // Warm travertine cross-paths (split E/W wings so cross-paths never Z-fight at center!) + central octagonal court
  b.box(0.68, 0.05, 3.56, ACCENT.travertine, 0, 0.16, 0);
  b.box(1.44, 0.05, 0.68, ACCENT.travertine, -1.06, 0.16, 0);
  b.box(1.44, 0.05, 0.68, ACCENT.travertine, 1.06, 0.16, 0);
  b.cyl(0.76, 0.80, 0.07, 8, PALETTE.stoneLight, 0, 0.16, 0, 0, Math.PI / 8);
  b.cyl(0.62, 0.64, 0.04, 8, ACCENT.travertine, 0, 0.23, 0, 0, Math.PI / 8);

  // Sculpted multi-tuft boxwood hedgerow perimeter with 4 crisp cardinal openings & limestone gate bollards!
  const hY = 0.18;
  for (const s of [-1, 1]) {
    for (const seg of [-1.06, 1.06]) {
      addSculptedHedgeRow(b, seg, hY, s * 1.60, 1.14, 0.28, 0.40, { maxTufts: 3, bright: s > 0 });
      addSculptedHedgeRow(b, s * 1.60, hY, seg, 0.28, 1.14, 0.40, { maxTufts: 3, bright: seg > 0 });
    }
    // Carved limestone gate bollards with beveled travertine caps on N/S AND E/W entries!
    for (const [bx, bz] of [
      [s * 0.44, 1.62],
      [s * 0.44, -1.62],
      [1.62, s * 0.44],
      [-1.62, s * 0.44],
    ] as const) {
      b.box(0.17, 0.42, 0.17, PALETTE.stoneLight, bx, 0.14, bz);
      b.box(0.21, 0.06, 0.21, ACCENT.travertine, bx, 0.54, bz);
    }
  }

  // 4 Quadrant Stone-Edged Organic Flower Beds (soft olive foliage + rounded rose & marigold blooms!) + 4 Corner Cypresses
  const quads: readonly [number, number, number][] = [
    [-0.96, -0.96, 0],
    [0.96, -0.96, 1],
    [-0.96, 0.96, 2],
    [0.96, 0.96, 3],
  ];
  for (const [qx, qz, idx] of quads) {
    // Low limestone flowerbed edging + rich garden loam
    b.box(0.92, 0.09, 0.92, PALETTE.stoneLight, qx, 0.14, qz);
    b.box(0.78, 0.08, 0.78, PALETTE.soilDark, qx, 0.17, qz);
    const colA = idx % 2 === 0 ? ACCENT.flowerRose : ACCENT.flowerMarigold;
    const colB = idx % 2 === 0 ? ACCENT.flowerMarigold : ACCENT.flowerRose;
    // Soft rounded botanical foliage cushion crowned with delicate organic floral clusters (ZERO spiky dodecas!)
    addOrganicLeafCluster(b, 0.34, 0.20, 0.34, 6, ACCENT.oliveLeaf, qx, 0.23, qz, idx * 1.3, 0.72);
    addOrganicLeafCluster(b, 0.16, 0.15, 0.16, 5, colA, qx - 0.16, 0.28, qz - 0.14, idx + 0.4, 0.62);
    addOrganicLeafCluster(b, 0.15, 0.14, 0.15, 5, colB, qx + 0.16, 0.28, qz + 0.14, idx + 1.1, 0.62);
    addOrganicLeafCluster(b, 0.14, 0.13, 0.14, 5, colA, qx + 0.15, 0.27, qz - 0.15, idx + 1.8, 0.60);
    addOrganicLeafCluster(b, 0.14, 0.13, 0.14, 5, colB, qx - 0.15, 0.27, qz + 0.15, idx + 2.5, 0.60);

    // Tall slender Italian cypress tucked cleanly into each outer garden corner (maxY ~2.30 <= 2.4!)
    addCypressTree(b, qx * 1.24, 0.16, qz * 1.24, 0.40);
  }

  // Central Classical Travertine & Burnished-Bronze Garden Sundial Urn (harmonized with decorFountainPlaza!)
  b.cyl(0.32, 0.40, 0.16, 8, PALETTE.stoneLight, 0, 0.23, 0);
  b.cyl(0.16, 0.22, 0.46, 10, ACCENT.travertine, 0, 0.39, 0);
  b.cyl(0.22, 0.18, 0.07, 10, ACCENT.bronzeDark, 0, 0.84, 0);
  b.cyl(0.36, 0.20, 0.20, 10, PALETTE.brass, 0, 0.90, 0);
  b.cyl(0.38, 0.36, 0.04, 10, ACCENT.brassBright, 0, 1.09, 0);
  // Horizontal bronze sundial dial plate & crisp triangular gnomon fin
  b.cyl(0.28, 0.28, 0.035, 10, ACCENT.bronzeDark, 0, 1.12, 0);
  addWedge(b, 0.04, 0.24, 0.26, ACCENT.brassBright, 0, 1.15, 0, 0);

  return {
    id: "decorParkGarden",
    body: b.build(),
    bounds: { width: 3.8, depth: 3.8, height: 2.4 },
  };
}

/**
 * 2. Classical Sumerian-Mediterranean Courtyard Fountain (`decorFountainPlaza`, 4.0 × 4.0 × 2.8, `animated: bobY`):
 *    Carved stepped travertine octagonal plaza with inlaid glazed-lapis collar, true hollowed stone basin
 *    with crisp recessed turquoise water, graceful multi-tier limestone & burnished-bronze classical amphora
 *    urn centerpiece with delicate shimmering water crest (`bobY`), travertine benches with bolster armrests,
 *    and 4 sculpted terracotta urn planters holding lush organic olive shrubs!
 */
export function buildDecorFountainPlaza(): AssetBundle {
  const b = new MeshComposer();

  // Stepped carved travertine courtyard plaza with non-overlapping cardinal paving bands & inlaid lapis octagonal collar
  b.plinth(3.92, 3.92, 0.16, PALETTE.stoneMid, 0, 0, 0);
  b.box(3.64, 0.05, 3.64, ACCENT.travertine, 0, 0.15, 0);
  // Crisp proud cardinal stone runner inlays (`+0.025u` proud, split E/W so zero center crossing Z-fight!)
  b.box(0.56, 0.03, 3.58, PALETTE.stoneLight, 0, 0.195, 0);
  b.box(1.50, 0.03, 0.56, PALETTE.stoneLight, -1.04, 0.195, 0);
  b.box(1.50, 0.03, 0.56, PALETTE.stoneLight, 1.04, 0.195, 0);
  // Inlaid glazed-lapis octagonal mosaic collar + raised cream travertine step (clean >= 0.025u vertical steps)
  b.cyl(1.48, 1.50, 0.03, 8, ACCENT.lapisMid, 0, 0.225, 0, 0, Math.PI / 8);
  b.cyl(1.26, 1.28, 0.03, 8, PALETTE.plasterCream, 0, 0.255, 0, 0, Math.PI / 8);

  // True hollowed carved-travertine octagonal water basin (`y = 0.28..0.74`)
  b.cyl(1.13, 1.23, 0.26, 8, PALETTE.stoneLight, 0, 0.28, 0, 0, Math.PI / 8);
  const basinR = 1.06;
  const sideLen = 2 * basinR * Math.tan(Math.PI / 8) + 0.04;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const rx = Math.cos(a) * basinR;
    const rz = Math.sin(a) * basinR;
    b.box(0.18, 0.19, sideLen, ACCENT.travertine, rx, 0.50, rz, -a);
    b.box(0.22, 0.055, sideLen + 0.04, PALETTE.plasterCream, rx, 0.675, rz, -a);
  }
  // Crisp recessed turquoise basin water surface (`y = 0.56..0.65`, `0.11u` strictly above floor!)
  b.cyl(1.00, 1.00, 0.09, 8, ACCENT.turquoiseWater, 0, 0.56, 0, 0, Math.PI / 8);
  b.cyl(0.44, 0.48, 0.03, 10, ACCENT.waterFoam, 0, 0.65, 0, 0, Math.PI / 10);

  // Graceful Multi-Tier Sculpted Limestone & Burnished-Bronze Classical Urn Centerpiece
  // 1. Stepped carved travertine pedestal rising from pool center (`y = 0.56..1.16`)
  b.cyl(0.32, 0.38, 0.14, 8, PALETTE.stoneLight, 0, 0.56, 0);
  b.cyl(0.20, 0.26, 0.46, 10, ACCENT.travertine, 0, 0.70, 0);
  b.cyl(0.25, 0.22, 0.06, 10, ACCENT.bronzeDark, 0, 1.12, 0);
  // 2. Wide 12-sided flared burnished-bronze catchment bowl brimming cleanly with turquoise water (`0.065u` above brass floor!)
  b.cyl(0.46, 0.20, 0.14, 12, ACCENT.bronzeDark, 0, 1.17, 0);
  b.cyl(0.59, 0.46, 0.09, 12, PALETTE.brass, 0, 1.30, 0);
  b.cyl(0.64, 0.58, 0.09, 12, ACCENT.brassBright, 0, 1.39, 0);
  b.cyl(0.54, 0.54, 0.065, 12, ACCENT.turquoiseWater, 0, 1.40, 0);
  b.cyl(0.27, 0.23, 0.025, 10, ACCENT.waterFoam, 0, 1.465, 0);
  // 3. Lathe-profiled Classical Burnished-Bronze Amphora Urn Finial (`y = 1.44..2.22`)
  b.cyl(0.11, 0.16, 0.14, 10, ACCENT.bronzeDark, 0, 1.44, 0);
  b.cyl(0.22, 0.11, 0.18, 10, PALETTE.brass, 0, 1.58, 0);
  b.cyl(0.13, 0.22, 0.18, 10, PALETTE.brass, 0, 1.76, 0);
  b.cyl(0.145, 0.145, 0.055, 10, ACCENT.bronzeDark, 0, 1.94, 0);
  b.cyl(0.095, 0.11, 0.14, 10, PALETTE.brass, 0, 1.99, 0);
  b.cyl(0.165, 0.095, 0.09, 10, ACCENT.brassBright, 0, 2.13, 0);
  // Twin curved classical bronze scroll handles flanking the amphora neck (clean urn profile — ZERO robot arms!)
  for (const sx of [-1, 1]) {
    addCenteredBox(b, 0.035, 0.16, 0.04, ACCENT.bronzeDark, sx * 0.21, 1.88, 0, 0, 0, -sx * 0.46);
    addCenteredBox(b, 0.035, 0.17, 0.04, ACCENT.bronzeDark, sx * 0.18, 2.02, 0, 0, 0, sx * 0.62);
  }

  // Subtle Refined Animated Shimmering Water Jet & Soft Aerated Foam Crest (`mode: "bobY"`, gentle ±0.08u surge!)
  const anim = new MeshComposer();
  const plumePivot: readonly [number, number, number] = [0, 2.18, 0];
  anim.cyl(0.026, 0.052, 0.24, 8, ACCENT.turquoiseWater, 0, -0.02, 0);
  // Soft rounded aerated white-foam water dome (organic fountain crest — zero geometric goblet or stick arms!)
  anim.cyl(0.088, 0.042, 0.065, 8, ACCENT.waterFoam, 0, 0.17, 0);
  anim.cyl(0.068, 0.088, 0.055, 8, ACCENT.waterFoam, 0, 0.23, 0);
  anim.cyl(0.022, 0.068, 0.042, 8, ACCENT.waterFoam, 0, 0.28, 0);

  // 4 Carved Travertine Courtyard Benches with pedestal feet & subtle rounded stone bolster armrests
  for (const [bx, bz, ry] of [
    [0, 1.62, 0],
    [0, -1.62, 0],
    [1.62, 0, Math.PI / 2],
    [-1.62, 0, Math.PI / 2],
  ] as const) {
    b.box(1.08, 0.09, 0.36, ACCENT.travertine, bx, 0.43, bz, ry);
    b.box(0.15, 0.25, 0.30, PALETTE.stoneMid, bx + (ry ? 0 : -0.37), 0.18, bz + (ry ? -0.37 : 0), ry);
    b.box(0.15, 0.25, 0.30, PALETTE.stoneMid, bx + (ry ? 0 : 0.37), 0.18, bz + (ry ? 0.37 : 0), ry);
    // Subtle stone bolster end-armrests
    b.box(0.10, 0.09, 0.34, PALETTE.stoneLight, bx + (ry ? 0 : -0.47), 0.51, bz + (ry ? -0.47 : 0), ry);
    b.box(0.10, 0.09, 0.34, PALETTE.stoneLight, bx + (ry ? 0 : 0.47), 0.51, bz + (ry ? 0.47 : 0), ry);
  }

  // 4 Corner Sculpted Terracotta Amphora Planters with soft organic Mediterranean olive shrubs (ZERO spiky dodecas!)
  for (const sx of [-1.50, 1.50]) {
    for (const sz of [-1.50, 1.50]) {
      addTerracottaOlivePlanter(b, sx, 0.20, sz, 0.94);
    }
  }

  return {
    id: "decorFountainPlaza",
    body: b.build(),
    animated: {
      geometry: anim.build(),
      pivot: plumePivot,
      mode: "bobY",
    },
    bounds: { width: 4.0, depth: 4.0, height: 2.8 },
  };
}

/**
 * 3. Caesar IV Classical Garden Rotunda / Gazebo (`decorGazebo`, 3.6 × 3.6 × 3.6):
 *    Hedged manicured square lawn + flower beds surrounding a stepped circular marble podium,
 *    6 fluted columns, classical entablature & verdigris-copper brass-ribbed cupola!
 */
export function buildDecorGazebo(): AssetBundle {
  const b = new MeshComposer();

  // Hedged manicured lawn base + non-overlapping gravel cardinal entries
  b.box(3.52, 0.12, 3.52, PALETTE.stoneMid, 0, 0, 0);
  b.box(3.32, 0.06, 3.32, ACCENT.lawnBright, 0, 0.10, 0);
  b.box(0.72, 0.04, 3.40, PALETTE.plasterWarm, 0, 0.15, 0);
  b.box(1.34, 0.04, 0.72, PALETTE.plasterWarm, -1.03, 0.15, 0);
  b.box(1.34, 0.04, 0.72, PALETTE.plasterWarm, 1.03, 0.15, 0);

  // Corner sculpted botanical hedges & organic floral clusters
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addSculptedHedgeRow(b, sx * 1.10, 0.16, sz * 1.48, 0.90, 0.24, 0.34, { maxTufts: 3, bright: sx > 0 });
      addSculptedHedgeRow(b, sx * 1.48, 0.16, sz * 1.10, 0.24, 0.90, 0.34, { maxTufts: 3, bright: sz > 0 });
      addOrganicLeafCluster(b, 0.18, 0.18, 0.18, 5, sx * sz > 0 ? ACCENT.flowerRose : ACCENT.flowerMarigold, sx * 1.16, 0.18, sz * 1.16, sx * 3 + sz, 0.60);
    }
  }

  // Circular 2-stepped classical marble podium
  b.cyl(1.22, 1.30, 0.18, 12, PALETTE.stoneLight, 0, 0.14, 0);
  b.cyl(1.06, 1.12, 0.16, 12, PALETTE.plasterCream, 0, 0.32, 0);
  const floorY = 0.48;

  // 6 Slender Fluted Marble Columns supporting the classical circular frieze
  const colR = 0.88;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const cx = Math.cos(a) * colR;
    const cz = Math.sin(a) * colR;
    b.cyl(0.12, 0.14, 0.10, 8, PALETTE.stoneLight, cx, floorY, cz);
    b.cyl(0.085, 0.10, 1.44, 8, PALETTE.plasterCream, cx, floorY + 0.10, cz);
    b.cyl(0.14, 0.10, 0.12, 8, PALETTE.stoneLight, cx, floorY + 1.54, cz);
  }
  // Small carved marble garden planter inside the rotunda with sculpted olive foliage
  b.cyl(0.26, 0.32, 0.34, 8, PALETTE.stoneLight, 0, floorY, 0);
  addOrganicLeafCluster(b, 0.24, 0.30, 0.24, 6, EXTRACTOR_BOTANICAL_GREENS[1], 0, floorY + 0.32, 0, 0.7, 0.66);
  addOrganicLeafCluster(b, 0.16, 0.20, 0.16, 5, EXTRACTOR_BOTANICAL_GREENS[3], 0.04, floorY + 0.44, -0.03, 1.9, 0.60);

  // Circular marble entablature frieze & brass trim cornice
  b.cyl(1.06, 1.04, 0.24, 12, PALETTE.plasterCream, 0, floorY + 1.66, 0);
  b.cyl(1.14, 1.06, 0.09, 12, PALETTE.brass, 0, floorY + 1.90, 0);

  // Gleaming Verdigris-Copper Dome ribbed with 6 Burnished-Brass Ribs + Brass Spire Finial!
  const domeY = floorY + 1.96;
  b.dome(1.02, 12, ACCENT.verdigris, 0, domeY, 0, 0.78);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const rx = Math.cos(a) * 0.56;
    const rz = Math.sin(a) * 0.56;
    addCenteredBox(b, 0.06, 0.92, 0.07, ACCENT.brassBright, rx, domeY + 0.44, rz, 0, -a, 0.86);
  }
  b.cyl(0.04, 0.07, 0.34, 6, ACCENT.brassBright, 0, domeY + 0.76, 0);
  b.dodeca(0.10, ACCENT.brassBright, 0, domeY + 1.04, 0);

  return {
    id: "decorGazebo",
    body: b.build(),
    bounds: { width: 3.6, depth: 3.6, height: 3.6 },
  };
}

/** Honorific column with a bronze eagle and a lapis dedication course. */
export function buildDecorStatuePlinth(): AssetBundle {
  const p=new PortBuilding("decorStatuePlinth",2.8,2.8,4.6), b=p.body;
  b.plinth(2.7,2.7,0.26,PORT.base);
  b.box(1.44,0.92,1.44,PORT.stone,0,0.26);
  b.box(1.46,0.09,1.46,PORT.lapis,0,1.08);
  b.box(1.66,0.14,1.66,PORT.cornice,0,1.17);
  p.panel(0,0.48,0.73,0.92,0.43,PORT.bronze);
  p.column(0,1.31,0,2.5,0.34,true);
  eagle(b,0,3.81,0,0.78);
  const body=b.build();
  // Wrap the existing stone course normal continuously around the shaft with
  // a one-course rise per turn. Keep the angular seam outside each triangle.
  const pos=body.getAttribute("position"), uv=body.getAttribute("uv");
  for(let i=0;i<pos.count;i+=3) {
    if (pos.getY(i)<1.51 || pos.getY(i)>3.42) continue;
    const seam = Math.atan2(pos.getX(i),pos.getZ(i))/(2*Math.PI);
    for(let j=i;j<i+3;j++) {
      const angle=Math.atan2(pos.getX(j),pos.getZ(j))/(2*Math.PI);
      const turn=angle+Math.round(seam-angle);
      uv.setXY(j,turn,pos.getY(j)*0.84-turn*0.25);
    }
  }
  return {id:p.id, body, bounds:{width:p.w,depth:p.d,height:p.h}};
}

/** Half piers at the ends join the neighbouring span at exactly +/-4 m. */
export function buildDecorAqueductArch(): AssetBundle {
  const p=new PortBuilding("decorAqueductArch",2.2,8,5), b=p.body;
  for (const s of [-1,0,1]) {
    const length=s===0?0.72:0.36;
    b.box(1.58,2.12,length,PORT.shade,0,0,s*(4-length/2));
    b.box(1.87,0.38,length*1.27,PORT.base,0,0,s*(4-length*0.635));
    b.box(1.83,0.16,length*1.22,PORT.cornice,0,1.96,s*(4-length*0.61));
    if (s) {
      p.arch(0,2.12,2*s,2/1.21,1.54,Math.PI/2,9);
      // Close the end return on the exposed first and last span.
      b.face(PORT.shade,[-s*0.77,2.12,4*s],[s*0.77,2.12,4*s],[s*0.77,4.06,4*s],[-s*0.77,4.06,4*s]);
      b.box(1.63,0.26,0.28,PORT.cornice,0,3.8,2*s);
    }
  }
  // Continuous Specus (Water Channel), Cornice Coping & Turquoise Water Trough (`z in [-4.00, +4.00]`)
  b.box(2.08, 0.22, 8.00, PALETTE.stoneLight, 0, 4.06, 0);
  // Subtle glazed-lapis side frieze band along the aqueduct cornice
  b.box(1.92, 0.14, 8.00, ACCENT.lapisMid, 0, 4.28, 0);
  // Twin stone channel parapet walls framing the shimmering turquoise water channel!
  b.box(0.34, 0.52, 8.00, PALETTE.plasterCream, -0.78, 4.42, 0);
  b.box(0.34, 0.52, 8.00, PALETTE.plasterCream, 0.78, 4.42, 0);
  // Continuous shimmering turquoise aqueduct water stream flush to both span ends!
  b.box(1.24, 0.38, 8.00, ACCENT.turquoiseWater, 0, 4.42, 0);
  b.box(0.38, 0.04, 8.00, ACCENT.waterFoam, 0, 4.79, 0);

  return {
    id: "decorAqueductArch",
    body: b.build(),
    bounds: { width: 2.2, depth: 8.0, height: 5.0 },
  };
}

/**
 * 5b. Modular Stone & Brass Aqueduct Cistern Water-Tower (`decorAqueductCistern`, `3.6 × 3.6 × 6.4`, `body + roof`):
 *     Authentic *Caesar IV* × Sumerpunk *Castellum Aquae* water reservoir tower designed to cap
 *     `decorAqueductArch` spans seamlessly from any cardinal direction (N/S/E/W): stepped dressed-limestone
 *     & glazed-lapis bastion with recessed arched alcoves, brass tie bands at `y = 2.46`, an open
 *     turquoise settling basin right at `y = 4.44–4.82` matching the aqueduct channel height, a low
 *     ground-level bronze outflow spout & catch trough, and a corner-pillared agent-tinted pavilion hood!
 */
export function buildDecorAqueductCistern(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  // Stepped battered dressed-limestone plinth base (`3.46 × 3.46`, `y = 0.00 -> 0.72`, outer reach ±1.73 <= 1.80)
  b.box(3.46, 0.44, 3.46, PALETTE.stoneDark, 0, 0, 0);
  b.box(3.16, 0.28, 3.16, PALETTE.stoneMid, 0, 0.44, 0);

  // Main dressed-limestone reservoir bastion shaft (`2.84 × 3.34 × 2.84`, `y = 0.72 -> 4.06`)
  b.box(2.84, 3.34, 2.84, PALETTE.stoneLight, 0, 0.72, 0);
  // 4 Sturdy corner sandstone buttress pilasters + vertical brass corner edge trims
  for (const sx of [-1.26, 1.26]) {
    for (const sz of [-1.26, 1.26]) {
      b.box(0.56, 3.38, 0.56, PALETTE.plasterWarm, sx, 0.70, sz);
      b.box(0.14, 3.36, 0.14, PALETTE.brass, sx * 1.18, 0.72, sz * 1.18);
    }
  }

  // Recessed glazed-lapis arched alcoves & burnished-brass keystones on ALL 4 sides (N/S/E/W)
  for (const s of [-1, 1]) {
    // North & South recessed arched niches
    b.box(1.32, 2.54, 0.14, ACCENT.lapisDeep, 0, 1.06, s * 1.38);
    addRomanArch(b, 1.32, 0.54, 0.72, 0.22, PALETTE.plasterCream, 0, 3.06, s * 1.42, 0, 5);
    b.box(0.24, 0.26, 0.26, ACCENT.brassBright, 0, 3.56, s * 1.44);
    // East & West recessed arched niches
    b.box(0.14, 2.54, 1.32, ACCENT.lapisDeep, s * 1.38, 1.06, 0);
    addRomanArch(b, 1.32, 0.54, 0.72, 0.22, PALETTE.plasterCream, s * 1.42, 3.06, 0, Math.PI / 2, 5);
    b.box(0.26, 0.26, 0.24, ACCENT.brassBright, s * 1.44, 3.56, 0);
  }

  // Exact-matched Burnished-Brass Mid-Height Tie Band (`y = 2.45 -> 2.63`, aligning with `decorAqueductArch`!)
  b.box(3.26, 0.18, 3.26, PALETTE.brass, 0, 2.45, 0);
  b.box(3.16, 0.16, 3.16, PALETTE.stoneMid, 0, 3.88, 0);

  // Low Ground-Level Bronze Outflow Spout, Trickling Water Jet & Hollowed Stone Catch-Trough on +Z (`maxZ = 1.76 <= 1.80`)!
  addCenteredCyl(b, 0.08, 0.11, 0.36, 6, ACCENT.brassBright, 0, 1.24, 1.54, Math.PI / 2, 0, 0);
  b.box(0.09, 0.80, 0.09, ACCENT.turquoiseWater, 0, 0.44, 1.60); // pouring water stream
  // Carved limestone ground catch-trough with crisp raised rim walls cradling turquoise water
  b.box(1.18, 0.36, 0.48, PALETTE.stoneLight, 0, 0, 1.52);
  b.box(1.18, 0.14, 0.09, PALETTE.plasterCream, 0, 0.34, 1.71);
  b.box(0.10, 0.14, 0.48, PALETTE.plasterCream, -0.54, 0.34, 1.52);
  b.box(0.10, 0.14, 0.48, PALETTE.plasterCream, 0.54, 0.34, 1.52);
  b.box(0.98, 0.08, 0.34, ACCENT.turquoiseWater, 0, 0.36, 1.51);
  b.box(0.32, 0.04, 0.16, ACCENT.waterFoam, 0, 0.43, 1.57);

  // Exact-Matched Aqueduct Cornice & Glazed-Lapis Frieze (`y = 4.06 -> 4.42`, millimeter-flush with `decorAqueductArch`!)
  b.box(3.38, 0.22, 3.38, PALETTE.stoneLight, 0, 4.06, 0);
  b.box(3.18, 0.14, 3.18, ACCENT.lapisMid, 0, 4.28, 0);

  // Open Turquoise Stone Settling Basin (`y = 4.42 -> 5.02`) enclosed cleanly by 4 dressed-stone retaining parapet walls!
  for (const sx of [-1.14, 1.14]) {
    for (const sz of [-1.14, 1.14]) {
      b.box(0.92, 0.60, 0.92, PALETTE.plasterCream, sx, 4.42, sz);
    }
  }
  // 4 Dressed-stone parapet retaining walls (`y = 4.42 -> 4.92`) with burnished-brass sluice sills so turquoise water stays
  // cleanly contained inside the reservoir on every exposed face while docking seamlessly onto `decorAqueductArch`!
  for (const s of [-1, 1]) {
    b.box(1.36, 0.50, 0.26, PALETTE.stoneLight, 0, 4.42, s * 1.47);
    b.box(1.36, 0.08, 0.30, PALETTE.brass, 0, 4.86, s * 1.47);
    b.box(0.26, 0.50, 1.36, PALETTE.stoneLight, s * 1.47, 4.42, 0);
    b.box(0.30, 0.08, 1.36, PALETTE.brass, s * 1.47, 4.86, 0);
  }
  // Wide shimmering open turquoise settling pool sitting cleanly INSIDE the stone parapet walls (`y = 4.42 -> 4.80`, zero foam Z-fighting!)
  b.box(2.74, 0.38, 2.74, ACCENT.turquoiseWater, 0, 4.42, 0);
  b.box(0.96, 0.035, 0.96, ACCENT.waterFoam, 0, 4.80, 0, Math.PI / 4);
  b.box(0.32, 0.03, 0.84, ACCENT.waterFoam, 0, 4.80, -0.84);
  b.box(0.32, 0.03, 0.84, ACCENT.waterFoam, 0, 4.80, 0.84);
  b.box(0.84, 0.03, 0.32, ACCENT.waterFoam, -0.84, 4.80, 0);
  b.box(0.84, 0.03, 0.32, ACCENT.waterFoam, 0.84, 4.80, 0);

  // Corner-Pillared Open Pavilion Hood (`y = 5.02 -> 6.35 <= 6.40`) keeping the glowing water basin visible!
  for (const sx of [-1.14, 1.14]) {
    for (const sz of [-1.14, 1.14]) {
      b.cyl(0.14, 0.16, 0.64, 6, PALETTE.stoneLight, sx, 5.02, sz);
      b.box(0.36, 0.09, 0.36, ACCENT.brassBright, sx, 5.62, sz);
    }
  }
  // Horizontal burnished-brass architrave frame supporting the agent-tinted pavilion hood (`roof`)
  b.box(2.68, 0.12, 0.18, PALETTE.brass, 0, 5.66, -1.14);
  b.box(2.68, 0.12, 0.18, PALETTE.brass, 0, 5.66, 1.14);
  b.box(0.18, 0.12, 2.68, PALETTE.brass, -1.14, 5.66, 0);
  b.box(0.18, 0.12, 2.68, PALETTE.brass, 1.14, 5.66, 0);

  // Sleek Pyramidal Copper / Agent-Tinted Pavilion Hood (`roof`, max radius 2.18 * cos(PI/4) = 1.54 <= 1.80) + Brass Finial!
  r.cone(2.18, 0.52, 4, PALETTE.whiteRoofBase, 0, 5.76, 0, Math.PI / 4);
  b.cyl(0.06, 0.10, 0.16, 6, ACCENT.brassBright, 0, 6.20, 0);
  b.cone(0.10, 0.12, 4, ACCENT.brassBright, 0, 6.26, 0, Math.PI / 4); // peaks at y = 6.38 <= 6.40!

  return {
    id: "decorAqueductCistern",
    body: b.build(),
    roof: r.build(),
    bounds: { width: 3.6, depth: 3.6, height: 6.4 },
  };
}

/**
 * 6. Medieval-Steampunk Boulevard Streetlamp (`decorStreetLamp`, 0.7 × 0.7 × 2.8):
 *    Stone plinth base, tapered dark wrought-iron & brass lamppost with curved scroll bracket
 *    and glowing warm-amber glass lantern globe!
 */
export function buildDecorStreetLamp(): AssetBundle {
  const b = new MeshComposer();

  // Octagonal carved stone plinth + dark wrought-iron flared socket
  b.cyl(0.20, 0.26, 0.36, 8, PALETTE.stoneMid, 0, 0, 0);
  b.cyl(0.14, 0.20, 0.12, 8, PALETTE.stoneLight, 0, 0.36, 0);
  b.cyl(0.08, 0.13, 0.26, 6, PALETTE.iron, 0, 0.48, 0);

  // Tapered wrought-iron lamppost shaft + burnished-brass collar bands
  b.cyl(0.045, 0.072, 1.72, 6, PALETTE.iron, 0, 0.72, 0);
  b.cyl(0.085, 0.085, 0.10, 6, PALETTE.brass, 0, 1.48, 0);
  b.cyl(0.075, 0.075, 0.09, 6, ACCENT.brassBright, 0, 2.38, 0);

  // Curved iron-and-brass scroll arm projecting forward (+Z, strictly inside depth/2 = 0.35!)
  b.box(0.05, 0.055, 0.23, PALETTE.iron, 0, 2.46, 0.085);
  addCenteredBox(b, 0.038, 0.24, 0.038, PALETTE.brass, 0, 2.34, 0.08, 0.68, 0, 0);

  // Glowing Warm-Amber Glass Lantern Globe framed with iron cap & brass finial (maxZ = 0.315 <= 0.35!)
  b.cyl(0.105, 0.08, 0.30, 6, PALETTE.hearthGlow, 0, 2.12, 0.17);
  b.cyl(0.12, 0.12, 0.045, 6, PALETTE.iron, 0, 2.10, 0.17);
  b.cone(0.145, 0.17, 6, PALETTE.iron, 0, 2.42, 0.17);
  b.cyl(0.026, 0.038, 0.15, 5, ACCENT.brassBright, 0, 2.58, 0.17);

  return {
    id: "decorStreetLamp",
    body: b.build(),
    bounds: { width: 0.7, depth: 0.7, height: 2.8 },
  };
}

/**
 * 7. Lively Plaza Market Booth (`decorMarketStall`, 2.6 × 2.2 × 2.2):
 *    Mortised oak timber frame with diagonal knee-braces, paneled counter front, rich woven
 *    terracotta-and-cream striped cloth awning with scalloped overhanging valance & brass spreader rod,
 *    piled with woven baskets, clay amphorae, golden bread loaves & colorful cloth bolts!
 */
export function buildDecorMarketStall(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  // Warm honed flagstone ground paver mat
  b.box(2.48, 0.08, 2.08, ACCENT.travertine, 0, 0, 0);
  b.box(2.52, 0.04, 2.12, PALETTE.stoneMid, 0, 0, 0);

  // Sturdy mortised oak market booth posts with diagonal corner knee-braces & side eaves tie-rails!
  for (const sx of [-1.06, 1.06]) {
    b.box(0.11, 1.92, 0.11, PALETTE.timberDark, sx, 0.08, -0.78);
    b.box(0.11, 1.62, 0.11, PALETTE.timberDark, sx, 0.08, 0.74);
    addKneeBrace(b, sx, 1.92, -0.78, -Math.sign(sx), 0, 0.22, 0.06);
    addKneeBrace(b, sx, 1.62, 0.74, -Math.sign(sx), 0, 0.22, 0.06);
    // Sloped side eaves rafters connecting rear post to front post
    addCenteredBox(b, 0.085, 0.085, 1.72, PALETTE.timberMid, sx, 1.82, -0.02, 0.20, 0, 0);
  }
  b.box(2.26, 0.10, 0.10, PALETTE.timberMid, 0, 1.92, -0.78);
  b.box(2.26, 0.10, 0.10, PALETTE.timberMid, 0, 1.62, 0.74);
  // Front brass-tipped oak awning spreader bar tucked cleanly behind the valance
  addCenteredCyl(b, 0.032, 0.032, 2.38, 6, PALETTE.brass, 0, 1.66, 0.86, 0, 0, Math.PI / 2);

  // Paneled plank display counter (clean non-coplanar stile/rail depth separation!)
  b.box(2.14, 0.68, 0.90, PALETTE.timberMid, 0, 0.08, 0.14);
  b.box(2.18, 0.07, 0.92, PALETTE.timberDark, 0, 0.08, 0.14);
  for (const sx of [-1.04, 0, 1.04]) {
    b.box(0.09, 0.68, 0.05, PALETTE.timberDark, sx, 0.08, 0.605);
  }
  b.box(2.24, 0.09, 1.04, PALETTE.timberLight, 0, 0.76, 0.14);

  // Rich Woven Terracotta-and-Cream Striped Cloth Awning with clean >= 0.025u separation (ZERO Z-fighting!)
  const stripeXs = [-0.94, -0.47, 0.0, 0.47, 0.94];
  for (let i = 0; i < stripeXs.length; i++) {
    const sx = stripeXs[i]!;
    const isColor = i % 2 === 0;
    // Slight 0.008u seam gap between adjacent stripes eliminates coplanar side-face bleeding
    if (isColor) {
      addCenteredBox(r, 0.462, 0.082, 1.90, PALETTE.whiteRoofBase, sx, 1.875, -0.02, 0.20, 0, 0);
    } else {
      addCenteredBox(b, 0.462, 0.082, 1.90, PALETTE.clothCream, sx, 1.875, -0.02, 0.20, 0, 0);
    }
    // Crisp scalloped hanging cloth valance lappet seated strictly BELOW the sloped awning front lip (`top 1.63 < 1.644`!)
    // Lower tongue (`y = 1.42..1.49`) meets upper valance (`y = 1.49..1.63`) cleanly with ZERO Z-overlap!
    const valHex = isColor ? ACCENT.awningTerracotta : PALETTE.clothCream;
    b.box(0.44, 0.14, 0.045, valHex, sx, 1.49, 0.89);
    b.box(0.30, 0.07, 0.045, valHex, sx, 1.42, 0.89);
  }
  // Raised woven seam cord ribs proudly crowning the stripe seams (`+0.032u` proud of roof top!)
  for (const rx of [-0.705, -0.235, 0.235, 0.705]) {
    addCenteredBox(b, 0.028, 0.034, 1.88, PALETTE.timberDark, rx, 1.932, -0.02, 0.20, 0, 0);
  }
  // Side valances cleanly tucked BELOW the sloped outer awning edges (`y = 1.72, h = 0.11 -> top 1.775 < 1.832`!)
  for (const sx of [-1.145, 1.145]) {
    addCenteredBox(b, 0.04, 0.11, 1.72, ACCENT.awningTerracotta, sx, 1.72, -0.02, 0.20, 0, 0);
  }

  // Overflowing Goods atop Counter & Prominently Flanking the Front of the Stall!
  b.cyl(0.25, 0.18, 0.26, 7, PALETTE.thatch, -0.64, 0.85, 0.18);
  b.dodeca(0.18, ACCENT.breadCrust, -0.64, 1.15, 0.18, 1.28, 0.74, 1.05);
  b.cyl(0.25, 0.18, 0.26, 7, PALETTE.thatch, -0.05, 0.85, 0.20);
  b.dodeca(0.19, PALETTE.grapePurple, -0.05, 1.16, 0.20, 1.18, 0.82, 1.08);
  // Colorful stacked cloth bolts (cobalt, saffron & royal purple)
  addCenteredCyl(b, 0.12, 0.12, 0.62, 8, ACCENT.clothCobalt, 0.56, 0.97, 0.06, 0, 0.15, Math.PI / 2);
  addCenteredCyl(b, 0.12, 0.12, 0.62, 8, ACCENT.clothSaffron, 0.56, 0.97, 0.34, 0, -0.10, Math.PI / 2);
  addCenteredCyl(b, 0.11, 0.11, 0.58, 8, ACCENT.clothPurple, 0.56, 1.17, 0.20, 0, 0.05, Math.PI / 2);
  // Twin slender terracotta clay amphorae right at the front-left apron (+Z) for instant readability!
  for (const [ax, az] of [[-0.84, 0.78], [-0.52, 0.84]] as const) {
    b.cyl(0.15, 0.09, 0.34, 7, PALETTE.terracotta, ax, 0.08, az);
    b.cyl(0.075, 0.15, 0.18, 7, PALETTE.clayOchre, ax, 0.42, az);
    b.cyl(0.105, 0.075, 0.07, 7, PALETTE.terracotta, ax, 0.60, az);
  }
  // Bulging burlap grain sack & produce crate at front-right apron (+Z)!
  addSack(b, 0.22, 0.50, PALETTE.clothCream, 0.72, 0.08, 0.80);
  addCrate(b, 0.38, 0.26, 0.08, 0.80, 0.14);

  return {
    id: "decorMarketStall",
    body: b.build(),
    roof: r.build(),
    bounds: { width: 2.6, depth: 2.2, height: 2.2 },
  };
}

/**
 * 8. Waterfront Timber & Brass River Cargo Barge (`riverBarge`, 2.4 × 5.8 × 2.8, `animated: bobY`):
 *    Grounded twin river mooring pilings with coiled rope in `body`; sleek flat-bottomed merchant
 *    riverboat with brass-bound prow, furled cream sail boom & stacked wine barrels, lumber & crates
 *    in `animated` (`mode: "bobY"`) so it gently bobs on the sunlit river beside the stone quays!
 */
export function buildRiverBarge(): AssetBundle {
  const b = new MeshComposer();

  // Grounded twin dark timber river mooring pilings with coiled hemp ropes on starboard edge (+X)
  for (const pz of [-1.42, 1.42]) {
    b.cyl(0.11, 0.14, 1.18, 6, PALETTE.timberDark, 0.96, 0, pz);
    b.cyl(0.13, 0.13, 0.06, 6, PALETTE.iron, 0.96, 1.16, pz);
    b.cyl(0.17, 0.19, 0.10, 7, PALETTE.clothCream, 0.96, 0.72, pz); // coiled mooring rope
  }

  // Entire gently bobbing curved wooden & brass merchant river cargo barge in `animated` (`mode: "bobY"`)!
  const anim = new MeshComposer();
  const bargePivot: readonly [number, number, number] = [-0.14, 0.34, 0];

  // Sleek 5-station curved lofted merchant riverboat hull along Z (keel at local y = -0.28 -> world y = +0.06!)
  const y0 = -0.28;
  // Stations: [z, yKeel, halfWKeel, yMid, halfWMid, yGunwale, halfWGunwale]
  const st: readonly (readonly [number, number, number, number, number, number, number])[] = [
    [-2.46, y0 + 0.18, 0.30, y0 + 0.56, 0.56, y0 + 1.04, 0.64], // raised flared stern (-Z)
    [-1.48, y0 + 0.02, 0.54, y0 + 0.42, 0.76, y0 + 0.92, 0.84], // aft quarter
    [0.05,  y0 + 0.00, 0.58, y0 + 0.40, 0.80, y0 + 0.90, 0.88], // full flat-bottom cargo belly
    [1.56,  y0 + 0.03, 0.48, y0 + 0.44, 0.72, y0 + 0.96, 0.80], // forward shoulder
    [2.64,  y0 + 0.32, 0.06, y0 + 0.68, 0.14, y0 + 1.18, 0.18], // sharp upturned brass-bound bow prow (+Z)
  ];

  const lowerVerts: number[] = [];
  const upperVerts: number[] = [];
  const brassVerts: number[] = [];
  const pushQuad = (
    arr: number[],
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
  ) => {
    arr.push(ax, ay, az, bx, by, bz, cx, cy, cz, ax, ay, az, cx, cy, cz, dx, dy, dz);
  };

  const deckLocalY = y0 + 0.68;
  const rim = 0.12;
  for (let i = 0; i < st.length - 1; i++) {
    const a = st[i]!;
    const c = st[i + 1]!;
    // Lower hull strakes: starboard (+X), port (-X), and flat keel bottom (-Y)
    pushQuad(lowerVerts, a[2], a[1], a[0], a[4], a[3], a[0], c[4], c[3], c[0], c[2], c[1], c[0]);
    pushQuad(lowerVerts, -a[2], a[1], a[0], -c[2], c[1], c[0], -c[4], c[3], c[0], -a[4], a[3], a[0]);
    pushQuad(lowerVerts, -a[2], a[1], a[0], a[2], a[1], a[0], c[2], c[1], c[0], -c[2], c[1], c[0]);
    // Upper bulwark strakes: starboard (+X) & port (-X)
    pushQuad(upperVerts, a[4], a[3], a[0], a[6], a[5], a[0], c[6], c[5], c[0], c[4], c[3], c[0]);
    pushQuad(upperVerts, -a[4], a[3], a[0], -c[4], c[3], c[0], -c[6], c[5], c[0], -a[6], a[5], a[0]);
    // Burnished-brass gunwale top rub-rails (+Y) & inner bulwark walls
    const aIn = Math.max(0.04, a[6] - rim);
    const cIn = Math.max(0.04, c[6] - rim);
    pushQuad(brassVerts, a[6], a[5], a[0], aIn, a[5], a[0], cIn, c[5], c[0], c[6], c[5], c[0]);
    pushQuad(brassVerts, -a[6], a[5], a[0], -c[6], c[5], c[0], -cIn, c[5], c[0], -aIn, a[5], a[0]);
    pushQuad(upperVerts, aIn, a[5], a[0], aIn, deckLocalY, a[0], cIn, deckLocalY, c[0], cIn, c[5], c[0]);
    pushQuad(upperVerts, -aIn, a[5], a[0], -cIn, c[5], c[0], -cIn, deckLocalY, c[0], -aIn, deckLocalY, a[0]);
  }
  // Close stern transom (-Z) & brass-plated bow stem (+Z)
  const stern = st[0]!;
  pushQuad(lowerVerts, -stern[2], stern[1], stern[0], -stern[4], stern[3], stern[0], stern[4], stern[3], stern[0], stern[2], stern[1], stern[0]);
  pushQuad(upperVerts, -stern[4], stern[3], stern[0], -stern[6], stern[5], stern[0], stern[6], stern[5], stern[0], stern[4], stern[3], stern[0]);
  const bow = st[st.length - 1]!;
  pushQuad(brassVerts, -bow[2], bow[1], bow[0], bow[2], bow[1], bow[0], bow[4], bow[3], bow[0], -bow[4], bow[3], bow[0]);
  pushQuad(brassVerts, -bow[4], bow[3], bow[0], bow[4], bow[3], bow[0], bow[6], bow[5], bow[0], -bow[6], bow[5], bow[0]);

  const gLow = new BufferGeometry();
  gLow.setAttribute("position", new BufferAttribute(new Float32Array(lowerVerts), 3));
  anim.addGeometry(gLow, PALETTE.timberDark);
  gLow.dispose();

  const gUp = new BufferGeometry();
  gUp.setAttribute("position", new BufferAttribute(new Float32Array(upperVerts), 3));
  anim.addGeometry(gUp, PALETTE.timberMid);
  gUp.dispose();

  const gBrass = new BufferGeometry();
  gBrass.setAttribute("position", new BufferAttribute(new Float32Array(brassVerts), 3));
  anim.addGeometry(gBrass, PALETTE.brass);
  gBrass.dispose();

  // Recessed pale oak cargo deck + raised helm quarterdeck + sculpted wooden steering tiller
  anim.box(1.42, 0.12, 3.30, ACCENT.woodCutEnd, 0, y0 + 0.62, 0.04);
  anim.box(1.12, 0.24, 0.88, PALETTE.timberLight, 0, y0 + 0.72, -1.86);
  // Gleaming burnished-brass prow cutwater band & bow bollard
  addCenteredBox(anim, 0.12, 0.92, 0.16, ACCENT.brassBright, 0, y0 + 0.74, 2.66, 0.16, 0, 0);
  anim.cyl(0.08, 0.10, 0.24, 6, PALETTE.brass, 0, y0 + 0.96, 2.18);
  // Stern steering tiller & glowing brass stern navigation lantern
  addCenteredBox(anim, 0.08, 0.08, 0.88, PALETTE.timberDark, 0, y0 + 1.08, -2.14, 0.16, 0, 0);
  anim.cyl(0.032, 0.042, 0.84, 5, PALETTE.iron, -0.44, y0 + 0.96, -2.14);
  anim.cyl(0.095, 0.085, 0.22, 6, PALETTE.hearthGlow, -0.44, y0 + 1.76, -2.14);
  anim.cone(0.11, 0.10, 6, PALETTE.brass, -0.44, y0 + 1.98, -2.14);

  // Sturdy Timber Mast + Horizontal Rigged Yardarm with Lashed Furled Cream Sail & Rope Stays (maxY = 2.74 <= 2.8!)
  const deckY = y0 + 0.74;
  const mastZ = 0.98;
  anim.cyl(0.068, 0.10, 1.92, 7, PALETTE.timberDark, 0, deckY, mastZ);
  anim.cyl(0.11, 0.11, 0.10, 7, ACCENT.brassBright, 0, deckY + 1.38, mastZ); // brass mast collar
  // Crimson merchant guild masthead pennant
  anim.box(0.04, 0.22, 0.56, PALETTE.clothCrimson, 0, deckY + 1.72, mastZ - 0.30);
  // Transverse yardarm spar securely crossed right across the mast (`ry = 0.20` for clean 3/4 silhouette)
  const yardY = deckY + 1.42;
  const yardRy = 0.20;
  anim.box(1.62, 0.08, 0.08, PALETTE.timberDark, 0, yardY, mastZ + 0.08, yardRy);
  // Plump furled cream linen sail lashed cleanly right along the yardarm with 3 dark leather lashing bands!
  addCenteredCyl(anim, 0.135, 0.135, 1.48, 8, PALETTE.clothCream, 0, yardY - 0.08, mastZ + 0.11, 0, yardRy, Math.PI / 2);
  for (const lx of [-0.46, 0.0, 0.46]) {
    const wx = Math.cos(yardRy) * lx;
    const wz = mastZ + 0.11 - Math.sin(yardRy) * lx;
    addCenteredCyl(anim, 0.148, 0.148, 0.06, 8, PALETTE.timberDark, wx, yardY - 0.08, wz, 0, yardRy, Math.PI / 2);
  }
  // Taut forestay & backstay ropes running cleanly from masthead (z=0.98, y=y0+2.54) to bow bollard & stern deck!
  addCenteredBox(anim, 0.026, 1.90, 0.026, PALETTE.timberDark, 0, y0 + 1.83, 1.615, -0.73, 0, 0);
  addCenteredBox(anim, 0.026, 3.25, 0.026, PALETTE.timberDark, 0, y0 + 1.75, -0.44, 1.06, 0, 0);

  // Richly Stacked Deck Cargo: banded oak wine barrels, pale-ended timber logs, crates & grain sacks!
  // Aft wine barrel rack (3 iron-hooped oak barrels with burgundy ends)
  for (const [bx, bz] of [[-0.34, -0.96], [0.34, -0.96], [0.0, -0.96]] as const) {
    const by = bx === 0 ? deckY + 0.35 : deckY;
    addBarrel(anim, 0.21, 0.54, bx, by, bz, true, Math.PI / 2);
  }
  // Midship stacked sawn timber logs with bright pale cut ends
  addCutLog(anim, 0.115, 1.32, -0.34, deckY, 0.12, Math.PI / 2);
  addCutLog(anim, 0.115, 1.32, -0.09, deckY, 0.12, Math.PI / 2);
  addCutLog(anim, 0.115, 1.32, -0.22, deckY + 0.20, 0.12, Math.PI / 2);
  // Starboard merchant crates & foredeck burlap grain sacks
  addCrate(anim, 0.46, 0.34, deckY, 0.06, 0.10);
  addCrate(anim, 0.40, 0.34, deckY + 0.46, 0.06, -0.16);
  addSack(anim, 0.19, 0.44, PALETTE.clothCream, 0.32, deckY, 1.36);
  addSack(anim, 0.18, 0.42, PALETTE.thatch, -0.28, deckY, 1.48);

  return {
    id: "riverBarge",
    body: b.build(),
    animated: {
      geometry: anim.build(),
      pivot: bargePivot,
      mode: "bobY",
    },
    bounds: { width: 2.4, depth: 5.8, height: 2.8 },
  };
}

export function buildCastleL3(): AssetBundle { return buildCapitolium("castleL3", 17.2, 17.2, 25.5); }
// ================================================================================

/**
 * Sleek riding courser horse (reuses `addSculptedDraftHorse` organic loft anatomy with a livelier
 * extended stride pose, slender leather bridle, and gilded breastplate — NO heavy wagon collar!).
 * Faces `+Z`, grounded cleanly at `y = 0.000`.
 */
function addSculptedRidingHorse(c: MeshComposer, x: number, y: number, z: number): void {
  // 1. Sleek rounded 8-sided Barrel Torso (croup -> barrel -> proud withers -> deep chest)
  addOrganicLoft(
    c,
    [
      [0, 0.74, -0.46, 0.078, 0.088],
      [0, 0.76, -0.32, 0.192, 0.202],
      [0, 0.74, -0.02, 0.182, 0.192],
      [0, 0.78, 0.25, 0.200, 0.212],
      [0, 0.75, 0.40, 0.115, 0.132],
    ],
    8,
    ACCENT.horseCoat,
    x,
    y,
    z,
  );
  // 2. Proud Arched Courser Neck rising briskly to refined poll
  addOrganicLoft(
    c,
    [
      [0, 0.78, 0.24, 0.155, 0.180],
      [0, 0.99, 0.36, 0.124, 0.146],
      [0, 1.17, 0.45, 0.098, 0.115],
      [0, 1.29, 0.50, 0.082, 0.095],
    ],
    8,
    ACCENT.horseCoat,
    x,
    y,
    z,
  );
  // 3. Flowing Dark Cresting Mane
  addOrganicLoft(
    c,
    [
      [0, 0.95, 0.19, 0.034, 0.040],
      [0, 1.10, 0.29, 0.048, 0.064],
      [0, 1.25, 0.39, 0.044, 0.058],
      [0, 1.36, 0.49, 0.026, 0.034],
    ],
    6,
    ACCENT.horseMane,
    x,
    y,
    z,
  );
  // 4. Sculpted Equine Head & Lighter Muzzle + Alert Ears + Bridle
  addOrganicLoft(
    c,
    [
      [0, 1.30, 0.47, 0.086, 0.102],
      [0, 1.20, 0.58, 0.076, 0.092],
      [0, 1.09, 0.69, 0.060, 0.068],
    ],
    7,
    ACCENT.horseCoat,
    x,
    y,
    z,
  );
  addOrganicLoft(
    c,
    [
      [0, 1.10, 0.67, 0.060, 0.068],
      [0, 1.02, 0.75, 0.050, 0.054],
      [0, 0.99, 0.79, 0.030, 0.034],
    ],
    7,
    ACCENT.horseMuzzle,
    x,
    y,
    z,
  );
  c.cone(0.036, 0.14, 4, ACCENT.horseCoat, x - 0.054, y + 1.35, z + 0.47, 0.28);
  c.cone(0.036, 0.14, 4, ACCENT.horseCoat, x + 0.054, y + 1.35, z + 0.47, -0.28);
  addOrganicLoft(
    c,
    [
      [0, 1.12, 0.65, 0.068, 0.075],
      [0, 1.08, 0.69, 0.065, 0.071],
    ],
    7,
    PALETTE.timberDark,
    x,
    y,
    z,
  );
  c.box(0.15, 0.034, 0.034, ACCENT.brassBright, x, y + 1.05, z + 0.67);
  // Slim gilded leather breastplate strap across courser chest (distinct from heavy draft collar!)
  addOrganicLoft(
    c,
    [
      [0, 0.78, 0.26, 0.205, 0.218],
      [0, 0.77, 0.32, 0.194, 0.206],
    ],
    8,
    ACCENT.leatherBrown,
    x,
    y,
    z,
  );
  c.box(0.07, 0.07, 0.05, ACCENT.brassBright, x, y + 0.78, z + 0.40);

  // 5. Flowing Curved Dark Tail streaming back slightly with lively gallop motion
  addOrganicLoft(
    c,
    [
      [0, 0.82, -0.41, 0.045, 0.050],
      [0, 0.74, -0.52, 0.068, 0.072],
      [0, 0.58, -0.60, 0.060, 0.064],
      [0, 0.39, -0.62, 0.022, 0.026],
    ],
    6,
    ACCENT.horseMane,
    x,
    y,
    z,
  );

  // 6. 4 Lively Courser Legs in Brisk Canter/Trot Stride (3 grounded at y = 0.000, front-left lifted briskly!)
  const addCourserLeg = (lx: number, lz: number, upperR: number, strideZ: number, liftY: number, isHind: boolean) => {
    const hoofY = liftY;
    const kneeY = 0.36 + liftY * 0.55;
    const kneeZ = lz + (isHind ? -0.04 : 0.03) + strideZ * 0.48;
    const hoofZ = lz + strideZ;

    const uDy = 0.66 - kneeY;
    const uDz = lz - kneeZ;
    const uLen = Math.hypot(uDy, uDz);
    const uPitch = Math.atan2(uDz, uDy);
    addCenteredCyl(
      c,
      upperR,
      0.050,
      uLen + 0.07,
      6,
      ACCENT.horseCoat,
      x + lx,
      y + (0.66 + kneeY) * 0.5,
      z + (lz + kneeZ) * 0.5,
      uPitch,
      0,
      0,
    );
    const lDy = kneeY - (hoofY + 0.06);
    const lDz = kneeZ - hoofZ;
    const lLen = Math.hypot(lDy, lDz);
    const lPitch = Math.atan2(lDz, lDy);
    addCenteredCyl(
      c,
      0.046,
      0.036,
      lLen + 0.04,
      6,
      ACCENT.horseSock,
      x + lx,
      y + (kneeY + hoofY + 0.06) * 0.5,
      z + (kneeZ + hoofZ) * 0.5,
      lPitch,
      0,
      0,
    );
    c.cyl(0.038, 0.048, 0.068, 6, ACCENT.horseMane, x + lx, y + hoofY, z + hoofZ);
  };

  addCourserLeg(-0.136, 0.25, 0.095, 0.16, 0.10, false);  // Front-Left reaching forward briskly!
  addCourserLeg(0.136, 0.25, 0.095, -0.07, 0.00, false);  // Front-Right planted
  addCourserLeg(-0.140, -0.26, 0.112, -0.10, 0.00, true); // Rear-Left driving off
  addCourserLeg(0.140, -0.26, 0.112, 0.10, 0.00, true);   // Rear-Right stepping under
}

/**
 * 1. Horseback Gift Courier / Envoy (`walkerHorseRider`, bounds `1.0 × 2.3 × 2.0`, `body + roof`):
 *    Sleek sculpted bay riding courser (NO wagon!) ridden by an upright cloaked Eridu envoy seated
 *    cleanly in a high-cantle leather saddle, holding taut reins + a gleaming gilded gift casket!
 *    `roof` layer = flowing courier cloak, cap & draped saddlecloth (dynamically tinted per sender agent).
 */
export function buildWalkerHorseRider(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  // Sculpted lively courser horse facing +Z, hooves cleanly grounded at y = 0.000
  addSculptedRidingHorse(b, 0, 0, 0.04);

  // Draped Agent-Tinted Saddlecloth (`roof`) + Brass Trim Hem (`>= 0.02u` clearance!) + Carved Leather Saddle (`body`)
  r.box(0.42, 0.24, 0.52, PALETTE.whiteRoofBase, 0, 0.72, -0.01);
  b.box(0.46, 0.045, 0.56, ACCENT.brassBright, 0, 0.68, -0.01);
  // Leather saddle seat + raised front pommel & rear cantle cradling the rider cleanly
  b.box(0.32, 0.08, 0.40, ACCENT.leatherBrown, 0, 0.92, -0.01);
  b.box(0.30, 0.12, 0.08, ACCENT.leatherBrown, 0, 0.96, -0.18); // rear cantle
  b.box(0.24, 0.10, 0.08, ACCENT.brassBright, 0, 0.96, 0.16);   // brass pommel

  // Upright Cloaked Eridu Gift Courier seated solidly in saddle (seat y = 0.99, head peak y = 1.90 <= 2.0!)
  // Straddling booted legs hugging horse flanks + brass stirrups
  for (const sx of [-1, 1]) {
    addCenteredBox(b, 0.10, 0.26, 0.12, PALETTE.timberDark, sx * 0.20, 0.88, 0.04, 0.34, 0, 0);
    addCenteredBox(b, 0.09, 0.28, 0.10, ACCENT.leatherBrown, sx * 0.22, 0.68, 0.05, -0.22, 0, 0);
    b.box(0.095, 0.07, 0.15, PALETTE.timberDark, sx * 0.22, 0.52, 0.05); // riding boot
    b.box(0.03, 0.05, 0.09, ACCENT.brassBright, sx * 0.23, 0.50, 0.05);  // stirrup
  }
  // Envoy torso (warm cream-ivory tunic + lapis waist sash + proud front chest badge, >= 0.02u clearance!)
  b.box(0.29, 0.44, 0.20, PALETTE.plasterCream, 0, 1.00, -0.02);
  b.box(0.34, 0.08, 0.25, ACCENT.lapisDeep, 0, 1.04, -0.02);
  b.box(0.10, 0.10, 0.04, ACCENT.brassBright, 0, 1.26, 0.10);

  // Sweeping Agent-Tinted Courier Cloak (`roof`) billowing smoothly back over horse croup!
  r.box(0.38, 0.12, 0.26, PALETTE.whiteRoofBase, 0, 1.36, -0.02); // shoulder mantle (+0.03u proud on all sides)
  addCenteredBox(r, 0.38, 0.40, 0.055, PALETTE.whiteRoofBase, 0, 1.24, -0.20, 0.44, 0, 0); // upper flowing cape
  addCenteredBox(r, 0.44, 0.34, 0.05, PALETTE.whiteRoofBase, 0, 1.03, -0.37, 0.68, 0, 0);  // trailing lower hem

  // Sculpted Neck, Warm-Skin Head & Envoy Plumed Cap (`roof` + proud gold band)
  b.cyl(0.052, 0.062, 0.07, 6, ACCENT.skinWarm, 0, 1.44, 0.00);
  b.cyl(0.102, 0.096, 0.17, 6, ACCENT.skinWarm, 0, 1.50, 0.01);
  b.box(0.17, 0.12, 0.13, ACCENT.hairDark, 0, 1.53, -0.03);
  r.cyl(0.122, 0.132, 0.10, 6, PALETTE.whiteRoofBase, 0, 1.66, 0.00); // courier cap
  b.cyl(0.148, 0.148, 0.035, 6, ACCENT.brassBright, 0, 1.64, 0.00);  // gold cap band (+0.02u proud!)
  addCenteredBox(b, 0.042, 0.21, 0.068, ACCENT.brassBright, 0, 1.78, -0.05, -0.42, 0, 0); // envoy feather crest

  // Left Arm reaching forward holding twin taut dark leather reins to the horse's brass bridle bit!
  addCenteredBox(b, 0.09, 0.30, 0.09, PALETTE.plasterCream, -0.18, 1.26, 0.10, -0.78, 0, 0);
  b.box(0.08, 0.08, 0.08, ACCENT.skinWarm, -0.15, 1.14, 0.24);
  // Twin taut leather reins running straight from courier's left hand (-0.15, 1.18, 0.24) to horse bit (±0.075, 1.05, 0.71)!
  addCenteredBox(b, 0.022, 0.49, 0.022, PALETTE.timberDark, -0.11, 1.115, 0.475, -1.30, 0, 0.16);
  addCenteredBox(b, 0.022, 0.52, 0.022, PALETTE.timberDark, -0.035, 1.115, 0.475, -1.30, 0, -0.44);

  // Right Arm proudly cradling a Gleaming Gilded Gift Casket & Crimson Ribbon (`+X/+Z`, >= 0.02u ribbon clearance!)
  addCenteredBox(b, 0.09, 0.28, 0.09, PALETTE.plasterCream, 0.19, 1.27, 0.09, -0.68, 0, 0);
  b.box(0.08, 0.08, 0.08, ACCENT.skinWarm, 0.21, 1.18, 0.21);
  // Jeweled Burnished-Gold Gift Coffer + Proud Crimson Ribbons + Rolled Cream Dispatch Scroll!
  b.box(0.20, 0.15, 0.16, ACCENT.brassBright, 0.22, 1.20, 0.22, -0.14);
  b.box(0.245, 0.048, 0.205, PALETTE.clothCrimson, 0.22, 1.255, 0.22, -0.14);
  b.box(0.06, 0.19, 0.21, PALETTE.clothCrimson, 0.22, 1.18, 0.22, -0.14);
  b.box(0.07, 0.055, 0.06, PALETTE.hearthGlow, 0.22, 1.37, 0.22); // bright golden clasp gem
  addCenteredCyl(b, 0.032, 0.032, 0.22, 5, PALETTE.clothCream, 0.16, 1.40, 0.18, 0, 0.2, 0.95); // dispatch scroll

  return {
    id: "walkerHorseRider",
    body: b.build(),
    roof: r.build(),
    bounds: { width: 1.0, depth: 2.3, height: 2.0 },
  };
}

/**
 * 2. Rural / Tier 1–2 Citizen Walker (`walkerPeasant`, bounds `0.7 × 0.7 × 1.45`, `body + roof`):
 *    Warm natural linen tunic, agent-tinted rustic vest (`roof`), leather boots in brisk mid-stride,
 *    wide sunlit golden straw harvest hat, and a brimming woven produce basket! (~240 tris)
 */
export function buildWalkerPeasant(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  // Mid-stride leather boots & trousers grounded cleanly at y = 0.000 (+Z forward)
  b.box(0.11, 0.10, 0.16, ACCENT.leatherBrown, -0.09, 0.00, 0.09);  // left boot forward
  addCenteredBox(b, 0.10, 0.40, 0.10, PALETTE.timberDark, -0.09, 0.28, 0.05, -0.22, 0, 0);
  b.box(0.11, 0.10, 0.16, ACCENT.leatherBrown, 0.09, 0.00, -0.09);  // right boot trailing
  addCenteredBox(b, 0.10, 0.40, 0.10, PALETTE.timberDark, 0.09, 0.28, -0.05, 0.22, 0, 0);

  // Warm linen peasant tunic (`body`) + agent-tinted rustic vest (`roof`, +0.025u proud!) + rope belt (+0.02u proud!)
  b.box(0.28, 0.56, 0.18, ACCENT.tunicLinen, 0, 0.46, 0);
  r.box(0.33, 0.32, 0.23, PALETTE.whiteRoofBase, 0, 0.67, 0);
  b.box(0.37, 0.07, 0.27, PALETTE.timberDark, 0, 0.61, 0);

  // Swinging left arm & right arm cradling a brimming woven golden produce basket!
  addCenteredBox(b, 0.085, 0.34, 0.085, ACCENT.tunicLinen, -0.21, 0.80, -0.06, 0.34, 0, 0.08);
  b.box(0.075, 0.08, 0.08, ACCENT.skinWarm, -0.22, 0.59, -0.12);
  addCenteredBox(b, 0.085, 0.32, 0.085, ACCENT.tunicLinen, 0.21, 0.83, 0.08, -0.52, 0, -0.08);
  // Woven golden produce/wheat basket held cleanly at right hip (+X/+Z)
  b.cyl(0.14, 0.10, 0.19, 5, PALETTE.thatch, 0.20, 0.68, 0.16);
  b.cyl(0.12, 0.13, 0.09, 5, PALETTE.wheatRich, 0.20, 0.87, 0.16);

  // Warm-skin head + dark hair + signature wide sunlit golden straw harvest hat (maxY = 1.37 <= 1.45!)
  b.cyl(0.102, 0.096, 0.17, 5, ACCENT.skinWarm, 0, 1.04, 0.01);
  b.box(0.16, 0.11, 0.11, ACCENT.hairDark, 0, 1.07, -0.05);
  b.cyl(0.24, 0.26, 0.042, 6, PALETTE.strawGold, 0, 1.21, 0); // wide sun-hat brim
  b.cyl(0.102, 0.132, 0.105, 6, PALETTE.wheatRich, 0, 1.255, 0); // straw crown (+0.003u clear of brim top)

  return {
    id: "walkerPeasant",
    body: b.build(),
    roof: r.build(),
    bounds: { width: 0.7, depth: 0.7, height: 1.45 },
  };
}

/**
 * 3. Workshop / Market Craftsman Walker (`walkerArtisan`, bounds `0.7 × 0.7 × 1.50`, `body + roof`):
 *    Sturdy tunic + thick brown leather workshop apron, flat agent-tinted artisan beret (`roof`),
 *    hoisting a bright terracotta clay amphora on left shoulder & wooden mallet in right hand! (~284 tris)
 */
export function buildWalkerArtisan(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  // Brisk striding craftsman boots & sturdy work trousers (y = 0.000)
  b.box(0.11, 0.11, 0.17, PALETTE.timberDark, -0.09, 0.00, 0.10);
  addCenteredBox(b, 0.105, 0.42, 0.105, PALETTE.stoneDark, -0.09, 0.29, 0.05, -0.24, 0, 0);
  b.box(0.11, 0.11, 0.17, PALETTE.timberDark, 0.09, 0.00, -0.10);
  addCenteredBox(b, 0.105, 0.42, 0.105, PALETTE.stoneDark, 0.09, 0.29, -0.05, 0.24, 0, 0);

  // Sturdy cream work tunic + proud leather apron + tool belt + agent-tinted shoulder collar (>= 0.025u clearances!)
  b.box(0.29, 0.54, 0.19, PALETTE.plasterWarm, 0, 0.48, 0);
  b.box(0.24, 0.48, 0.045, ACCENT.leatherBrown, 0, 0.46, 0.12); // thick front craftsman apron (+0.025u proud of tunic)
  b.box(0.35, 0.07, 0.30, PALETTE.timberDark, 0, 0.65, 0.01);   // tool belt (+0.02u proud of apron & tunic!)
  r.box(0.35, 0.16, 0.25, PALETTE.whiteRoofBase, 0, 0.89, 0);   // agent-colored guild shoulder collar (+0.03u proud!)

  // Left arm raised hoisting a gleaming Terracotta Clay Amphora snugly on left shoulder!
  addCenteredBox(b, 0.09, 0.30, 0.09, ACCENT.skinWarm, -0.21, 0.96, 0.04, -0.42, 0, 0.22);
  b.cyl(0.112, 0.072, 0.25, 5, PALETTE.terracotta, -0.21, 0.99, 0.04);
  b.cyl(0.058, 0.108, 0.12, 5, PALETTE.clayOchre, -0.21, 1.24, 0.04);
  b.cyl(0.078, 0.058, 0.045, 5, PALETTE.terracotta, -0.21, 1.36, 0.04);

  // Right arm briskly carrying a wooden workshop mallet!
  addCenteredBox(b, 0.09, 0.34, 0.09, ACCENT.skinWarm, 0.22, 0.80, 0.06, -0.35, 0, -0.08);
  b.box(0.045, 0.22, 0.045, PALETTE.timberLight, 0.23, 0.56, 0.16, 0, 0.45, 0);
  b.box(0.11, 0.09, 0.14, PALETTE.timberDark, 0.23, 0.72, 0.21); // mallet head

  // Warm-skin head + dark hair + distinct flat agent-tinted Artisan Beret (`roof`, maxY = 1.40 <= 1.50!)
  b.cyl(0.102, 0.096, 0.175, 5, ACCENT.skinWarm, 0, 1.06, 0.01);
  b.box(0.16, 0.11, 0.12, ACCENT.hairDark, 0, 1.10, -0.05);
  r.cyl(0.162, 0.128, 0.105, 6, PALETTE.whiteRoofBase, 0.01, 1.24, 0); // jaunty flat craftsman beret
  b.cyl(0.150, 0.150, 0.032, 6, PALETTE.timberDark, 0.01, 1.21, 0);    // proud hatband (+0.022u clearance!)

  return {
    id: "walkerArtisan",
    body: b.build(),
    roof: r.build(),
    bounds: { width: 0.7, depth: 0.7, height: 1.50 },
  };
}

/**
 * 4. Guild / Citadel Scribe & Engineer Walker (`walkerScholar`, bounds `0.75 × 0.75 × 1.58`, `body + roof`):
 *    Flowing deep-lapis & cream scholar's robe with burnished-gold hem, agent-tinted academic stole (`roof`),
 *    square scholar's cap, unrolled policy scroll & open miniature brass astrolabe frame! (~316 tris)
 */
export function buildWalkerScholar(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  // Sandals grounded at y = 0.000 peeking beneath a graceful tapered deep-lapis scholar's robe (zero coplanar hem!)
  b.box(0.10, 0.07, 0.16, ACCENT.leatherBrown, -0.08, 0.00, 0.09);
  b.box(0.10, 0.07, 0.16, ACCENT.leatherBrown, 0.08, 0.00, -0.07);
  b.cyl(0.165, 0.222, 0.65, 6, ACCENT.lapisDeep, 0, 0.09, 0);      // flowing lower lapis robe (starts y = 0.09)
  b.cyl(0.244, 0.248, 0.065, 6, ACCENT.brassBright, 0, 0.04, 0);   // proud gilded hem band (+0.022u radial, zero coplanar bottom!)
  // Fitted cream-and-lapis upper robe + waist sash + agent-tinted academic shoulder stole (>= 0.02u clearances!)
  b.box(0.29, 0.44, 0.19, PALETTE.plasterCream, 0, 0.72, 0);
  b.box(0.35, 0.075, 0.25, ACCENT.brassBright, 0, 0.70, 0);        // proud golden waist sash
  r.box(0.37, 0.16, 0.27, PALETTE.whiteRoofBase, 0, 1.03, 0);      // academic shoulder stole (+0.03u proud!)
  r.box(0.09, 0.44, 0.04, PALETTE.whiteRoofBase, -0.09, 0.61, 0.145); // left front stole drape (+0.02u clear of sash!)
  r.box(0.09, 0.44, 0.04, PALETTE.whiteRoofBase, 0.09, 0.61, 0.145);  // right front stole drape

  // Left arm holding an unrolled cream policy scroll!
  addCenteredBox(b, 0.085, 0.30, 0.085, ACCENT.lapisMid, -0.21, 0.94, 0.08, -0.62, 0, 0.08);
  b.box(0.18, 0.18, 0.032, PALETTE.clothCream, -0.18, 0.79, 0.21, 0.15); // unrolled policy scroll
  b.box(0.22, 0.04, 0.06, PALETTE.timberDark, -0.18, 0.96, 0.21, 0.15);  // proud top scroll roller
  b.box(0.22, 0.04, 0.06, PALETTE.timberDark, -0.18, 0.75, 0.21, 0.15);  // proud bottom scroll roller

  // Right arm holding an open miniature Golden Brass Astrolabe Frame (crisply distinct astronomical prop!)
  addCenteredBox(b, 0.085, 0.30, 0.085, ACCENT.lapisMid, 0.21, 0.95, 0.09, -0.72, 0, -0.08);
  addCenteredBox(b, 0.026, 0.18, 0.026, ACCENT.brassBright, 0.22, 0.96, 0.22, 0, 0, 0.78);
  addCenteredBox(b, 0.026, 0.18, 0.026, ACCENT.brassBright, 0.22, 0.96, 0.22, 0, 0, -0.78);
  b.box(0.028, 0.22, 0.028, PALETTE.brass, 0.22, 0.85, 0.22);
  b.box(0.055, 0.055, 0.055, PALETTE.hearthGlow, 0.22, 0.93, 0.22); // glowing center astrolabe sun-gem

  // Warm-skin head + dark hair + square Lapis & Gold Scholar's Cap (maxY = 1.50 <= 1.58!)
  b.cyl(0.102, 0.096, 0.175, 5, ACCENT.skinWarm, 0, 1.18, 0.01);
  b.box(0.16, 0.11, 0.11, ACCENT.hairDark, 0, 1.21, -0.05);
  b.cyl(0.122, 0.116, 0.08, 5, ACCENT.lapisDeep, 0, 1.35, 0);
  b.box(0.26, 0.042, 0.26, ACCENT.lapisDeep, 0, 1.43, 0, Math.PI / 4); // square scholar mortarboard
  b.box(0.05, 0.055, 0.05, ACCENT.brassBright, 0, 1.475, 0);           // gilded tassel stud (cleanly atop mortarboard)

  return {
    id: "walkerScholar",
    body: b.build(),
    roof: r.build(),
    bounds: { width: 0.75, depth: 0.75, height: 1.58 },
  };
}

/**
 * 5. Patrician Noble Walker (`walkerNoble`, bounds `0.8 × 0.8 × 1.62`, `body + roof`):
 *    Stately warm-ivory pleated toga with gilded brass sash, sweeping long agent-tinted patrician
 *    cloak (`roof`), gleaming golden circlet crown & tall brass-topped walking staff! (~286 tris)
 */
export function buildWalkerNoble(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  // Grounded sandals (y = 0.000) + stately tall warm-ivory pleated patrician toga (zero coplanar hem!)
  b.box(0.10, 0.07, 0.16, PALETTE.timberDark, -0.08, 0.00, 0.09);
  b.box(0.10, 0.07, 0.16, PALETTE.timberDark, 0.08, 0.00, -0.08);
  b.cyl(0.17, 0.228, 0.69, 6, PALETTE.plasterCream, 0, 0.09, 0);   // flowing ivory toga skirt (starts y = 0.09)
  b.cyl(0.250, 0.254, 0.065, 6, ACCENT.lapisMid, 0, 0.04, 0);      // proud royal lapis hem stripe (+0.022u radial!)
  b.box(0.31, 0.46, 0.19, PALETTE.plasterCream, 0, 0.76, 0);       // tailored ivory doublet
  b.box(0.37, 0.075, 0.25, ACCENT.brassBright, 0, 0.75, 0);        // proud gilded waist belt (+0.03u!)
  addCenteredBox(b, 0.085, 0.44, 0.04, ACCENT.brassBright, 0, 1.00, 0.145, 0, 0, 0.56); // diagonal gold toga sash (+0.02u clear!)

  // Sweeping Long Agent-Tinted Patrician Cloak (`roof`) cascading seamlessly down the back!
  r.box(0.41, 0.15, 0.27, PALETTE.whiteRoofBase, 0, 1.11, -0.01);  // broad royal shoulder mantle (+0.03u proud!)
  addCenteredBox(r, 0.37, 0.54, 0.055, PALETTE.whiteRoofBase, 0, 0.89, -0.16, 0.16, 0, 0);
  addCenteredBox(r, 0.44, 0.50, 0.05, PALETTE.whiteRoofBase, 0, 0.44, -0.24, 0.18, 0, 0);

  // Left arm poised gracefully at hip; Right arm holding a tall Grounded Gilded Patrician Staff!
  addCenteredBox(b, 0.085, 0.32, 0.085, PALETTE.plasterCream, -0.22, 0.96, 0.04, -0.28, 0, 0.10);
  addCenteredBox(b, 0.085, 0.32, 0.085, PALETTE.plasterCream, 0.22, 0.98, 0.10, -0.58, 0, -0.10);
  // Tall gilded patrician walking staff grounded cleanly at y = 0.000!
  b.cyl(0.025, 0.028, 1.38, 5, PALETTE.timberDark, 0.27, 0.00, 0.18);
  b.cyl(0.065, 0.038, 0.11, 5, ACCENT.brassBright, 0.27, 1.38, 0.18);
  b.cone(0.052, 0.08, 5, PALETTE.hearthGlow, 0.27, 1.49, 0.18);

  // Warm-skin head + sculpted dark hair + gleaming proud Gilded Brass Circlet Crown (maxY = 1.54 <= 1.62!)
  b.cyl(0.104, 0.098, 0.18, 5, ACCENT.skinWarm, 0, 1.24, 0.01);
  b.cyl(0.114, 0.110, 0.09, 5, ACCENT.hairDark, 0, 1.35, -0.01);
  b.cyl(0.138, 0.136, 0.052, 5, ACCENT.brassBright, 0, 1.39, 0.01); // proud patrician golden circlet (+0.024u!)
  b.cone(0.045, 0.08, 4, ACCENT.brassBright, 0, 1.44, 0.13);        // front diadem peak

  return {
    id: "walkerNoble",
    body: b.build(),
    roof: r.build(),
    bounds: { width: 0.8, depth: 0.8, height: 1.62 },
  };
}

/**
 * 6. Caesar III Mediterranean Olive Grove & Vineyard Plot (`ruralOrchardPlot`, 5.4 × 5.4 × 2.4):
 *    Low rustic dry-stone field perimeter wall enclosing rich plowed terracotta-loam rows of gnarled
 *    silvery-green olive trees, sunlit grapevine trellises laden with purple clusters & harvest basket!
 */
export function buildRuralOrchardPlot(): AssetBundle {
  const b = new MeshComposer();

  // Rich plowed Mediterranean terracotta-loam earth parcel + sunlit grass shoulder
  b.box(5.26, 0.08, 5.26, ACCENT.soilWarm, 0, 0, 0);
  b.box(4.82, 0.05, 4.82, PALETTE.soilDark, 0, 0.06, 0);

  // Low rustic Mediterranean dry-stone perimeter wall with open rustic entry gate on +Z!
  const wH = 0.34;
  b.box(5.16, wH, 0.28, PALETTE.stoneMid, 0, 0.04, -2.48);
  b.box(0.28, wH, 5.16, PALETTE.stoneMid, -2.48, 0.04, 0);
  b.box(0.28, wH, 5.16, PALETTE.stoneMid, 2.48, 0.04, 0);
  b.box(1.88, wH, 0.28, PALETTE.stoneMid, -1.64, 0.04, 2.48);
  b.box(1.88, wH, 0.28, PALETTE.stoneMid, 1.64, 0.04, 2.48);
  // Warm limestone coping stones & rustic entry gate pillars
  b.box(5.20, 0.07, 0.32, PALETTE.stoneLight, 0, 0.36, -2.48);
  b.box(0.32, 0.07, 5.20, PALETTE.stoneLight, -2.48, 0.36, 0);
  b.box(0.32, 0.07, 5.20, PALETTE.stoneLight, 2.48, 0.36, 0);
  for (const sx of [-0.66, 0.66]) {
    b.box(0.34, 0.56, 0.34, PALETTE.stoneLight, sx, 0.04, 2.48);
  }

  // 4 Gnarled Mediterranean Olive Trees (silvery-green multi-lobe olive crowns, maxY ≈ 2.26 <= 2.4!)
  const oliveSpots: readonly [number, number, number][] = [
    [-1.42, -1.38, 0.96],
    [0.98, -1.42, 0.90],
    [-1.48, 0.82, 0.88],
    [-0.18, -0.32, 0.92],
  ];
  for (let i = 0; i < oliveSpots.length; i++) {
    const [ox, oz, s] = oliveSpots[i]!;
    // Gnarled slightly leaning dark-bark olive trunk + twin fork limbs
    addCenteredCyl(b, 0.11 * s, 0.17 * s, 0.96 * s, 6, PALETTE.timberDark, ox, 0.08 + 0.46 * s, oz, 0.12 * (i % 2 ? 1 : -1), 0, 0.10 * (i % 2 ? -1 : 1));
    // Airy Mediterranean silvery-olive sculpted organic foliage clusters (zero chunky dodecas!)
    addOrganicLeafCluster(b, 0.68 * s, 0.86 * s, 0.64 * s, 6, EXTRACTOR_BOTANICAL_GREENS[2], ox, 0.08 + 0.94 * s, oz, i * 1.1, 0.66);
    addOrganicLeafCluster(b, 0.48 * s, 0.62 * s, 0.46 * s, 5, EXTRACTOR_BOTANICAL_GREENS[1], ox - 0.34 * s, 0.08 + 0.92 * s, oz + 0.22 * s, i + 2, 0.64);
    addOrganicLeafCluster(b, 0.46 * s, 0.64 * s, 0.46 * s, 5, EXTRACTOR_BOTANICAL_GREENS[3], ox + 0.32 * s, 0.08 + 1.16 * s, oz - 0.18 * s, i + 4, 0.62);
  }

  // 3 Sunlit Grapevine Trellis Rows in the South-East quadrant laden with sculpted foliage & purple grape clusters!
  for (const vz of [0.22, 1.02, 1.80]) {
    // Low plowed furrow bed
    b.box(2.12, 0.12, 0.42, ACCENT.soilWarm, 1.12, 0.08, vz);
    // Wooden trellis posts + horizontal rail
    for (const px of [0.18, 1.12, 2.06]) {
      b.box(0.08, 0.92, 0.08, PALETTE.timberDark, px, 0.12, vz);
    }
    b.box(1.98, 0.06, 0.06, PALETTE.timberMid, 1.12, 0.86, vz);
    // Sculpted multi-tuft vine foliage + hanging purple grape clusters!
    addSculptedHedgeRow(b, 1.12, 0.56, vz, 1.88, 0.36, 0.56, { maxTufts: 4, bright: vz > 1.0 });
    for (const gx of [0.46, 0.96, 1.46, 1.84]) {
      b.box(0.14, 0.18, 0.38, PALETTE.grapePurple, gx, 0.58, vz);
    }
  }
  // Woven wicker grape-harvest basket resting beside the front entry gate
  b.cyl(0.24, 0.17, 0.28, 7, PALETTE.thatch, -0.32, 0.10, 1.88);
  b.dodeca(0.16, PALETTE.grapePurple, -0.32, 0.42, 1.88, 1.15, 0.65, 1.10);

  return {
    id: "ruralOrchardPlot",
    body: b.build(),
    bounds: { width: 5.4, depth: 5.4, height: 2.4 },
  };
}

/**
 * 7. Caesar III Sunlit Countryside Wheat & Meadow Field (`ruralWheatPatch`, 5.6 × 5.6 × 1.2):
 *    Patchwork golden ripe wheat rows, wildflower meadow verge, rustic L-shaped split-rail wooden
 *    fence corner & 2 stacked twine-bound golden hay bales — organic countryside quilt!
 */
export function buildRuralWheatPatch(): AssetBundle {
  const b = new MeshComposer();

  // Warm meadow earth base + dark plowed farmland soil on north-west 2/3 + sunlit meadow verge
  b.box(5.44, 0.08, 5.44, ACCENT.grassBase, 0, 0, 0);
  b.box(4.86, 0.06, 3.48, PALETTE.soilDark, -0.14, 0.06, -0.82);
  b.box(5.06, 0.05, 1.62, ACCENT.lawnBright, 0, 0.06, 1.76);

  // 6 Sculpted Raised Golden Ripe Wheat Furrow Ridges broken into rhythmic natural harvest tufts (maxY ≈ 0.72!)
  const rowZs = [-2.22, -1.66, -1.10, -0.54, 0.02, 0.58];
  for (let i = 0; i < rowZs.length; i++) {
    const rz = rowZs[i]!;
    for (let s = 0; s < 3; s++) {
      const sx = -1.64 + s * 1.50;
      const h = 0.42 + ((i + s) % 3) * 0.07;
      const baseCol = (i + s) % 2 === 0 ? PALETTE.wheatRich : PALETTE.strawGold;
      const tipCol = (i + s) % 2 === 0 ? ACCENT.wheatTip : PALETTE.strawGold;
      b.box(1.42, h, 0.34, baseCol, sx, 0.10, rz);
      b.box(1.30, 0.12, 0.23, tipCol, sx, 0.10 + h, rz);
    }
  }

  // Rustic Split-Rail Wooden Fence framing the south-west corner!
  for (const fx of [-2.42, -1.24, -0.06, 1.12]) {
    b.box(0.11, 0.78, 0.11, PALETTE.timberDark, fx, 0.06, 2.46);
  }
  b.box(3.64, 0.07, 0.07, PALETTE.timberMid, -0.65, 0.64, 2.46);
  b.box(3.64, 0.07, 0.07, PALETTE.timberMid, -0.65, 0.36, 2.46);
  for (const fz of [1.30, 0.14]) {
    b.box(0.11, 0.78, 0.11, PALETTE.timberDark, -2.42, 0.06, fz);
  }
  b.box(0.07, 0.07, 2.40, PALETTE.timberMid, -2.42, 0.64, 1.30);
  b.box(0.07, 0.07, 2.40, PALETTE.timberMid, -2.42, 0.36, 1.30);

  // Stacked Twine-Bound Cylindrical Golden Hay Bales resting cleanly inside height <= 1.2!
  const addHayBale = (hx: number, hy: number, hz: number, ry: number) => {
    addCenteredCyl(b, 0.28, 0.28, 0.78, 8, PALETTE.strawGold, hx, hy + 0.28, hz, 0, ry, Math.PI / 2);
    addCenteredCyl(b, 0.295, 0.295, 0.05, 8, PALETTE.timberDark, hx - Math.cos(ry) * 0.20, hy + 0.28, hz + Math.sin(ry) * 0.20, 0, ry, Math.PI / 2);
    addCenteredCyl(b, 0.295, 0.295, 0.05, 8, PALETTE.timberDark, hx + Math.cos(ry) * 0.20, hy + 0.28, hz - Math.sin(ry) * 0.20, 0, ry, Math.PI / 2);
  };
  addHayBale(1.52, 0.10, 1.62, 0.22);
  addHayBale(1.78, 0.10, 2.16, -0.18);
  addHayBale(1.66, 0.54, 1.88, 0.08); // upper 3rd bale peaking at y = 1.115 <= 1.2!

  // Scattered sunlit meadow wildflower tufts (marigold & poppy dots) along the open south verge
  for (const [wx, wz, col] of [
    [-1.65, 1.72, ACCENT.flowerMarigold],
    [-1.12, 1.98, ACCENT.flowerRose],
    [-0.45, 1.68, ACCENT.flowerMarigold],
    [0.24, 1.92, ACCENT.flowerMarigold],
    [0.68, 1.54, ACCENT.flowerRose],
  ] as const) {
    b.box(0.24, 0.14, 0.24, PALETTE.leafMid, wx, 0.10, wz);
    b.box(0.14, 0.09, 0.14, col, wx, 0.24, wz);
  }

  return {
    id: "ruralWheatPatch",
    body: b.build(),
    bounds: { width: 5.6, depth: 5.6, height: 1.2 },
  };
}

/**
 * 8. Natural Riverbank Foxtail Reed & Stone Cluster (`riverReeds`, bounds `2.0 × 2.0 × 1.4`):
 *    Smooth mossy grey river pebbles & sedge root tussocks anchoring arching basal grass blades
 *    and 10 curved multi-segment stalks topped with plush, nodding golden-cream foxtail plumes
 *    (swaying coherently in the river breeze via GPU vertex shader; maxY <= 1.38 <= 1.4!).
 */
export function buildRiverReeds(): AssetBundle {
  const b = new MeshComposer();

  // Smooth river cobblestones & low mossy riverbank turf grounded at y = 0.000 (pinned motionless in wind)
  b.cyl(0.24, 0.32, 0.20, 7, ACCENT.riverPebble, -0.34, 0, 0.24);
  b.cyl(0.18, 0.26, 0.16, 7, PALETTE.stoneMid, 0.28, 0, -0.26);
  b.cyl(0.15, 0.21, 0.14, 6, ACCENT.riverPebble, 0.42, 0, 0.30);
  b.cyl(0.17, 0.23, 0.13, 6, PALETTE.stoneDark, -0.18, 0, -0.36);
  // Layered dark-moss & sedge root tussocks nestled between wet stones
  b.cyl(0.32, 0.42, 0.13, 7, ACCENT.hedgeDark, -0.05, 0, 0.02);
  b.cyl(0.24, 0.34, 0.11, 7, PALETTE.leafDark, 0.16, 0, -0.08);
  b.cyl(0.20, 0.28, 0.10, 6, PALETTE.leafMid, -0.22, 0, 0.10);

  // Helper: place a tapered cylinder segment cleanly between two 3D points (p0 -> p1)
  const addSegment = (
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
    rBot: number, rTop: number,
    segs: number,
    col: number,
  ): void => {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) return;
    const horiz = Math.hypot(dx, dz);
    const ry = Math.atan2(dx, dz);
    const rx = Math.atan2(horiz, dy);
    b.cyl(rTop, rBot, len, segs, col, x0, y0, z0, rx, ry, 0);
  };

  // 12 Gracefully Arching Basal Sedge & Reed Grass Blades fanning around the tussock
  const bladeTints = [0x446432, 0x56773b, 0x6c8a45, 0x82954e] as const;
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2 + (i % 3) * 0.19;
    const baseR = 0.08 + (i % 4) * 0.075;
    const bx = Math.cos(ang) * baseR;
    const bz = Math.sin(ang) * baseR;
    const reach = 0.30 + (i % 3) * 0.11;
    const hPeak = 0.34 + (i % 4) * 0.10;
    const midX = bx + Math.cos(ang) * (reach * 0.56);
    const midY = 0.05 + hPeak * 0.72;
    const midZ = bz + Math.sin(ang) * (reach * 0.56);
    const tipX = bx + Math.cos(ang) * reach;
    const tipY = 0.05 + hPeak * 0.86;
    const tipZ = bz + Math.sin(ang) * reach;
    const bCol = bladeTints[i % bladeTints.length]!;
    addSegment(bx, 0.04, bz, midX, midY, midZ, 0.022, 0.015, 4, bCol);
    addSegment(midX, midY, midZ, tipX, tipY, tipZ, 0.015, 0.004, 4, ACCENT.reedOchre);
  }

  // 10 Multi-Segment Arching Foxtail Reeds: 7 tall feathery golden-buff nodding foxtails + 3 slender young culms
  // Tuple: [baseX, baseZ, height, azimuth, bendReach, stalkCol, hasFoxtail]
  const foxtails: readonly [number, number, number, number, number, number, boolean][] = [
    [-0.10,  0.04, 1.04,  0.42, 0.24, PALETTE.leafDark,  true],
    [ 0.06, -0.05, 1.08, -1.08, 0.26, ACCENT.reedOchre,  true],
    [-0.26, -0.10, 0.92,  2.25, 0.28, PALETTE.leafMid,   true],
    [ 0.22,  0.12, 0.96, -0.35, 0.27, ACCENT.reedOchre,  true],
    [-0.02,  0.20, 0.99,  1.45, 0.25, PALETTE.leafDark,  true],
    [ 0.14, -0.22, 0.88, -2.15, 0.26, PALETTE.leafMid,   true],
    [-0.22,  0.16, 0.84,  2.85, 0.25, ACCENT.reedOchre,  true],
    [ 0.32, -0.04, 0.76, -0.78, 0.24, PALETTE.leafLight, false],
    [-0.34,  0.02, 0.70,  3.05, 0.24, PALETTE.leafMid,   false],
    [ 0.04, -0.28, 0.74, -1.72, 0.23, PALETTE.leafDark,  false],
  ];

  // Plush sunlit Mesopotamian foxtail plume palette (ochre collar -> golden wheat -> silky buff -> pale cream tip)
  const PLUME_COLLAR = 0x9f9252;
  const PLUME_BELLY = 0xc8ae68;
  const PLUME_UPPER = 0xdcc586;
  const PLUME_TIP = 0xefe1b4;

  for (const [rx, rz, h, az, bend, stalkCol, hasFoxtail] of foxtails) {
    const dirX = Math.cos(az);
    const dirZ = Math.sin(az);
    // 3-segment gracefully arching stalk (vertical root -> gentle bow -> arching neck)
    const p0x = rx, p0y = 0.05, p0z = rz;
    const p1x = rx + dirX * (bend * 0.16), p1y = 0.05 + h * 0.36, p1z = rz + dirZ * (bend * 0.16);
    const p2x = rx + dirX * (bend * 0.50), p2y = 0.05 + h * 0.72, p2z = rz + dirZ * (bend * 0.50);
    const p3x = rx + dirX * (bend * 0.92), p3y = 0.05 + h * 0.98, p3z = rz + dirZ * (bend * 0.92);

    addSegment(p0x, p0y, p0z, p1x, p1y, p1z, 0.021, 0.017, 5, stalkCol);
    addSegment(p1x, p1y, p1z, p2x, p2y, p2z, 0.017, 0.013, 5, stalkCol);
    addSegment(p2x, p2y, p2z, p3x, p3y, p3z, 0.013, 0.010, 5, ACCENT.reedOchre);

    if (hasFoxtail) {
      // Plush 4-tier arching & nodding foxtail plume (total plume length ≈ 0.30u, gently drooping at tip)
      const q1x = p3x + dirX * 0.055, q1y = p3y + 0.055, q1z = p3z + dirZ * 0.055;
      const q2x = q1x + dirX * 0.080, q2y = q1y + 0.072, q2z = q1z + dirZ * 0.080;
      const q3x = q2x + dirX * 0.088, q3y = q2y + 0.052, q3z = q2z + dirZ * 0.088;
      const q4x = q3x + dirX * 0.075, q4y = q3y + 0.012, q4z = q3z + dirZ * 0.075;

      addSegment(p3x, p3y, p3z, q1x, q1y, q1z, 0.014, 0.044, 6, PLUME_COLLAR);
      addSegment(q1x, q1y, q1z, q2x, q2y, q2z, 0.044, 0.060, 6, PLUME_BELLY);
      addSegment(q2x, q2y, q2z, q3x, q3y, q3z, 0.060, 0.038, 6, PLUME_UPPER);
      addSegment(q3x, q3y, q3z, q4x, q4y, q4z, 0.038, 0.007, 6, PLUME_TIP);

      // Two delicate flared bristle tufts along the plume flank for feathery foxtail texture
      const perpX = -dirZ;
      const perpZ = dirX;
      addSegment(
        q1x + perpX * 0.014, q1y + 0.01, q1z + perpZ * 0.014,
        q2x + perpX * 0.046 + dirX * 0.02, q2y + 0.024, q2z + perpZ * 0.046 + dirZ * 0.02,
        0.022, 0.008, 4, PLUME_UPPER,
      );
      addSegment(
        q1x - perpX * 0.014, q1y + 0.01, q1z - perpZ * 0.014,
        q2x - perpX * 0.046 + dirX * 0.02, q2y + 0.024, q2z - perpZ * 0.046 + dirZ * 0.02,
        0.022, 0.008, 4, PLUME_TIP,
      );
    } else {
      // Young green-ochre culm seed tip
      const q1x = p3x + dirX * 0.075, q1y = p3y + 0.085, q1z = p3z + dirZ * 0.075;
      addSegment(p3x, p3y, p3z, q1x, q1y, q1z, 0.012, 0.024, 5, PLUME_COLLAR);
      addSegment(q1x, q1y, q1z, q1x + dirX * 0.06, q1y + 0.045, q1z + dirZ * 0.06, 0.024, 0.005, 5, PLUME_UPPER);
    }
  }

  return {
    id: "riverReeds",
    body: b.build(),
    bounds: { width: 2.0, depth: 2.0, height: 1.4 },
  };
}

// ================================================================================
// Public Export
// ================================================================================

export const EXTRACTOR_AND_WORLD_BUILDERS: Record<ExtractorAndWorldAssetKey, () => AssetBundle> = {
  farmL1: buildFarmL1,
  farmL2: buildFarmL2,
  farmL3: buildFarmL3,
  flaxFieldL1: buildFlaxFieldL1,
  flaxFieldL2: buildFlaxFieldL2,
  flaxFieldL3: buildFlaxFieldL3,
  clayPitL1: buildClayPitL1,
  clayPitL2: buildClayPitL2,
  clayPitL3: buildClayPitL3,
  woodlotL1: buildWoodlotL1,
  woodlotL2: buildWoodlotL2,
  woodlotL3: buildWoodlotL3,
  castle: buildCastle,
  harbor: buildHarbor,
  monumentMarket: buildMonumentMarket,
  monumentTavern: buildMonumentTavern,
  monumentTownHall: buildMonumentTownHall,
  monumentChurch: buildMonumentChurch,
  monumentTemple: buildMonumentTemple,
  monumentWatchtower: buildMonumentWatchtower,
  bridgeArch: buildBridgeArch,
  cartWood: buildCartWood,
  agentMeeple: buildAgentMeeple,
  treeCypress: buildTreeCypress,
  treeBroadleaf: buildTreeBroadleaf,
  rockOutcrop: buildRockOutcrop,
  stockpileYard: buildStockpileYard,
};

export function buildExtractorAndWorldAssets(): ExtractorAndWorldAssets {
  return {
    farmL1: buildFarmL1(),
    farmL2: buildFarmL2(),
    farmL3: buildFarmL3(),
    flaxFieldL1: buildFlaxFieldL1(),
    flaxFieldL2: buildFlaxFieldL2(),
    flaxFieldL3: buildFlaxFieldL3(),
    clayPitL1: buildClayPitL1(),
    clayPitL2: buildClayPitL2(),
    clayPitL3: buildClayPitL3(),
    woodlotL1: buildWoodlotL1(),
    woodlotL2: buildWoodlotL2(),
    woodlotL3: buildWoodlotL3(),
    castle: buildCastle(),
    harbor: buildHarbor(),
    monumentMarket: buildMonumentMarket(),
    monumentTavern: buildMonumentTavern(),
    monumentTownHall: buildMonumentTownHall(),
    monumentChurch: buildMonumentChurch(),
    monumentTemple: buildMonumentTemple(),
    monumentWatchtower: buildMonumentWatchtower(),
    bridgeArch: buildBridgeArch(),
    cartWood: buildCartWood(),
    agentMeeple: buildAgentMeeple(),
    treeCypress: buildTreeCypress(),
    treeBroadleaf: buildTreeBroadleaf(),
    rockOutcrop: buildRockOutcrop(),
    stockpileYard: buildStockpileYard(),
  };
}

/** A bronze eagle on a solid plinth. The wing planes are mirrored front and back. */
function eagle(b: MeshComposer, x: number, y: number, z: number, size: number) {
  b.box(size*0.68,size*0.17,size*0.56,PORT.bronze,x,y,z);
  b.dodeca(size*0.45,PORT.bronze,x,y+size*0.49,z,0.64,1.12,0.67);
  b.dodeca(size*0.21,PORT.gilt,x+size*0.08,y+size*0.84,z+size*0.07);
  b.box(size*0.24,size*0.095,size*0.13,PORT.bronze,x+size*0.25,y+size*0.8,z+size*0.09);
  for (const s of [-1,1]) {
    const pt = (u:number,v:number,t:number): Point => [x+s*u*size,y+v*size,z+t*size];
    for (let j=0;j<4;j++) {
      const a=pt(0.08,0.31+j*0.09,0), c=pt(0.62+j*0.105,0.41+j*0.18,-0.13);
      const d=pt(0.54+j*0.105,0.26+j*0.18,-0.13), e=pt(0.08,0.21+j*0.09,0);
      b.face(j%2 ? PORT.bronze : PORT.gilt,a,c,d,e).face(PORT.bronze,e,d,c,a);
    }
  }
}

/** Truncated meridians leave a real oculus. No pole triangles or buried hemisphere. */
function pantheon(p: PortBuilding, z: number, y: number, radius: number, rise: number, bronze: boolean) {
  const b = p.body, shell = bronze ? b : p.roof;
  const n = bronze ? 32 : 24, rows = 6;
  const point = (i:number,j:number,offset=0): Point => {
    const theta=i*2*Math.PI/n, phi=j*Math.acos(0.21)/rows;
    const r=(radius+offset)*Math.cos(phi);
    return [r*Math.sin(theta),y+(rise+offset)*Math.sin(phi),z+r*Math.cos(theta)];
  };
  for (let i=0;i<n;i++) {
    for(let j=0;j<rows;j++) {
      shell.face(bronze ? (i%2 ? 0x608574 : PORT.patina) : PORT.white,
        point(i,j),point(i+1,j),point(i+1,j+1),point(i,j+1));
      if (i%2===0) {
        const a=point(i-0.09,j,0.012), c=point(i,j,radius*0.037), e=point(i+0.09,j,0.012);
        const f=point(i-0.09,j+1,0.012), g=point(i,j+1,radius*0.037), k=point(i+0.09,j+1,0.012);
        b.face(PORT.bronze,a,c,g,f).face(PORT.gilt,c,e,k,g);
      }
    }
  }
  const capY = point(0,rows)[1], lamp = radius*0.235;
  // A true hollow curb joins the exposed opening and the lantern posts.
  for(let i=0;i<n;i++) {
    const rim = (k:number,dy:number,r:number):Point => [Math.sin(k*2*Math.PI/n)*r,capY+dy,z+Math.cos(k*2*Math.PI/n)*r];
    b.face(PORT.bronze,rim(i,-0.09,lamp*1.14),rim(i+1,-0.09,lamp*1.14),rim(i+1,0.14,lamp*1.14),rim(i,0.14,lamp*1.14));
    b.face(PORT.gilt,rim(i,0.14,lamp*1.14),rim(i+1,0.14,lamp*1.14),rim(i+1,0.14,lamp*0.76),rim(i,0.14,lamp*0.76));
  }
  for (let j=0;j<8;j++) {
    const a=j*Math.PI/4;
    b.box(lamp*0.145,lamp*1.08,lamp*0.145,PORT.bronze,Math.sin(a)*lamp,capY+0.1,z+Math.cos(a)*lamp,a);
  }
  b.cyl(lamp*1.19,lamp*1.19,0.15,8,PORT.gilt,0,capY+lamp*1.08,z);
  b.cyl(lamp*0.38,lamp*1.22,lamp*0.47,8,PORT.bronze,0,capY+lamp*1.08+0.15,z);
  return capY+lamp*1.55+0.15;
}

export function buildCapitolium(id: string, w: number, d: number, h: number): AssetBundle {
  const p = new PortBuilding(id,w,d,h), b = p.body;
  const level = Number(id.split("L")[1] ?? 2), early = level<=2;
  const high = level>=8, dome = high || level===3;
  const platform = h*(early ? 0.235 : 0.30), step = platform/3;
  for(let j=0;j<3;j++) {
    const width=w*(0.99-j*0.077), depth=d*(0.89-j*0.067), y=j*step;
    const z=-d*0.050, front=z+depth/2;
    b.box(width,step*0.85,depth, j===0 ? PORT.base : PORT.stone,0,y,z);
    b.box(width*1.003,step*0.055,depth+0.04,PORT.lapis,0,y+step*0.85,z);
    b.box(width*1.009,step*0.095,depth+0.1,PORT.cornice,0,y+step*0.905,z);
    if (!early) for (const s of [-1,1]) {
      for (let k=0;k<6;k++) {
        const tz=z+(k-2.5)*depth/6;
        p.panel(s*(width/2+0.012),y+step*0.16,tz,depth*0.091,step*0.52,0x897460,s*Math.PI/2);
        b.box(0.16,step*0.85,0.24,PORT.shade,s*width/2,y,tz-depth*0.066);
      }
      for (const t of [0.26,0.38]) {
        p.panel(s*width*t,y+step*0.16,front+0.018,width*0.06,step*0.54,0x897460);
        b.box(width*0.075,0.12,0.24,PORT.cornice,s*width*t,y+step*0.7,front+0.055);
      }
    }
  }
  // One flight per setback, clear of the podium risers.
  for (let j=0;j<3;j++) {
    const start = j===0 ? d*0.495 : d*(0.395-(j-1)*0.0335);
    const end = d*(0.395-j*0.0335);
    const count = early ? 3 : 5;
    for (let i=0;i<count;i++) {
      const run=(start-end)/count;
      b.box(w*(0.355-j*0.024),step*(j+(i+1)/count),run,PORT.shade,0,0,start-(i+0.5)*run);
    }
  }
  const front = d*0.302, rear = -d*0.38, inner = d*0.117;
  const mainW = w*0.693, top = early ? h*0.705 : h*(high ? 0.627 : 0.644);
  const height = top-platform, z = (inner+rear)/2;
  b.box(w*0.498,height,inner-rear,PORT.cream,0,platform,z);
  p.door(0,platform,inner,w*0.152,height*0.73,true);
  for(const s of [-1,1]) {
    b.box(w*0.049,height*0.64,0.13,PORT.red,s*w*0.177,platform+height*0.22,inner+0.07);
    for(let i=0;i<5;i++) {
      const tz=rear+(inner-rear)*(i+0.55)/5;
      p.column(s*w*0.291,platform,tz,height-w*0.052,w*0.017,true);
      p.panel(s*w*0.25,platform+height*0.19,tz,w*0.057,height*0.57,PALETTE.windowGlass,s*Math.PI/2);
    }
  }
  b.box(mainW*0.96,w*0.052,inner-rear+0.5,PORT.shade,0,top-w*0.052,z);
  b.box(mainW*0.98,w*0.013,inner-rear+0.52,PORT.lapis,0,top-w*0.039,z);
  const rise = mainW*(early?0.192:0.201);
  p.portico(0,platform,front,mainW,height,front-inner+0.15,6,true,rise);
  b.box(mainW,0.28,inner-rear+0.57,PORT.cornice,0,top,z);
  // Small bronze tripods and clipped laurels mark the processional ascent.
  for (const side of [-1,1]) {
    for(let j=0;j<3;j++) {
      const bx=side*w*(0.38-j*0.011), bz=d*(0.369-j*0.0335), by=step*(j+1);
      const size=w*0.022;
      b.box(size*1.6,size*0.76,size*1.6,PORT.shade,bx,by,bz);
      b.dodeca(size,0x657847,bx,by+size*1.34,bz,1.03,1.35,1.03);
    }
    const bx=side*w*0.194, bz=d*0.295;
    b.cyl(0.15,0.24,0.83,6,PORT.bronze,bx,platform,bz);
    b.cyl(0.39,0.16,0.26,8,PORT.gilt,bx,platform+0.83,bz);
    b.cone(0.2,0.41,6,0xc55d2d,bx,platform+1.09,bz);
  }
  const drumR = w*(high?0.299:0.264), drumZ = -d*0.118;
  const finial = high ? 1.53 : 1.12;
  if (dome) {
    const rise = drumR*0.83;
    const spring = h - finial - 0.19 - drumR*0.235*1.55 - rise*Math.sqrt(1-0.21**2);
    const drumH = spring-top;
    b.cyl(drumR,drumR,drumH,10,PORT.stone,0,top,drumZ);
    for (let i=0;i<10;i++) {
      const a=(i+0.5)*Math.PI/5, rad=drumR*0.954;
      p.panel(Math.sin(a)*rad,top+drumH*0.2,drumZ+Math.cos(a)*rad,drumR*0.25,drumH*0.6,PORT.recess,a);
      b.box(drumR*0.37,0.16,0.29,PORT.cornice,Math.sin(a)*rad,top+drumH*0.8,drumZ+Math.cos(a)*rad,a);
      b.box(0.25,drumH,0.23,PORT.shade,Math.sin(i*Math.PI/5)*drumR,top,drumZ+Math.cos(i*Math.PI/5)*drumR,i*Math.PI/5);
    }
    b.cyl(drumR*1.025,drumR*1.025,0.15,10,PORT.lapis,0,spring-0.37,drumZ);
    b.cyl(drumR*1.065,drumR*1.04,0.23,10,PORT.bronze,0,spring-0.22,drumZ);
    const apex = pantheon(p,drumZ,spring,drumR,rise,high);
    eagle(b,0,apex,drumZ,finial);
  } else if (early) {
    p.roof.hipRoof(mainW,rise,inner-rear+0.47,mainW*0.52,0.13,PORT.white,0,top+0.28,z);
    b.cyl(0.05,0.08,h-top-rise-0.15,6,PORT.bronze,0,top+rise+0.15,z);
    const flag = new MeshComposer();
    flag.box(1.46,0.58,0.06,PORT.red,0.73,-0.58);
    flag.box(0.21,0.58,0.07,PORT.gilt,1.39,-0.58);
    return p.finish({mode:"swayY",pivot:[0,h-0.04,z],geometry:flag.build()});
  } else {
    const atticW = w*0.477, atticH = h-top-3.63;
    b.box(atticW,atticH,atticW,PORT.cream,0,top,drumZ);
    for(let side=0;side<4;side++) {
      const a=side*Math.PI/2, c=Math.cos(a), s=Math.sin(a);
      for(let i=-2;i<=2;i++) {
        const off=i*atticW/5.5;
        p.panel(s*(atticW/2+0.015)+c*off,top+atticH*0.25,drumZ+c*(atticW/2+0.015)-s*off,
          atticW*0.086,atticH*0.55,PORT.recess,a);
        p.column(s*atticW*0.54+c*off,top+0.26,drumZ+c*atticW*0.54-s*off,atticH-0.26,0.19,level>=6);
      }
    }
    b.box(atticW*1.16,0.29,atticW*1.16,PORT.cornice,0,top+atticH,drumZ);
    p.roof.hipRoof(atticW*1.18,2.18,atticW*1.18,1.22,1.22,PORT.white,0,top+atticH+0.29,drumZ);
    eagle(b,0,h-1.16,drumZ,1.15);
  }
  return p.finish();
}

function buildPeripteros() {
  const p = new PortBuilding("monumentTemple",6.6,6.6,5), b = p.body;
  for(let i=0;i<3;i++) b.box(6.26-0.34*i,0.22,5.64-i*0.24,PORT.stone,0,i*0.22,-0.36);
  p.stairs(2.84,3.26,1.04,0.66,4);
  b.box(2.98,2.77,3.05,PORT.cream,0,0.66,-0.69);
  p.door(0,0.66,0.835,1.08,2.11,true);
  for (const s of [-1,1]) {
    for(let i=0;i<6;i++) p.column(s*2.08,0.66,-2.62+0.89*i,2.77,0.168,true);
    for(const x of [-0.71,0.71]) p.column(x,0.66,s>0?1.83:-2.62,2.77,0.168,true);
    for(const z of [-2.84,2.04]) {
      b.box(0.25,0.25,0.25,PORT.bronze,s*2.4,3.84,z);
      b.dodeca(0.21,PORT.gilt,s*2.4,4.18,z,0.88,1.27,0.88);
    }
  }
  b.box(4.91,0.29,4.94,PORT.shade,0,3.43,-0.39);
  b.box(4.96,0.084,4.98,PORT.lapis,0,3.51,-0.39);
  p.pediment(0,3.72,2.15,5.26,5.1,1.015,13);
  return p.finish();
}

function buildCuria() {
  const p=new PortBuilding("monumentTownHall",6.6,6.6,6.8), b=p.body;
  b.plinth(6.41,5.22,0.68,PORT.shade,0,0,-0.52);
  p.stairs(3.54,3.24,1.32,0.68,5);
  b.box(4.87,4.68,4.36,0xd18c66,0,0.68,-0.53);
  b.box(5.03,0.66,4.48,PORT.stone,0,0.68,-0.53);
  p.door(0,0.68,1.73,1.67,3.03,true);
  for (const s of [-1,1]) {
    for (let i=0;i<5;i++) {
      const z=-2.56+i*1.018;
      b.box(0.24,4.6,0.23,PORT.stone,s*2.46,0.68,z);
      if (i<4) p.panel(s*2.45,2.87,z+0.51,0.5,1.56,PORT.recess,s*Math.PI/2);
    }
    for (const x of [1.32,2.21]) p.column(x*s,0.68,1.85,4.28,0.18,true);
  }
  for(let j=-1;j<=1;j++) p.panel(j*0.69,4.02,1.662,0.38,0.67,PALETTE.windowGlass);
  b.box(5.35,0.4,4.97,PORT.stone,0,4.96,-0.43);
  b.box(5.39,0.11,5.02,PORT.lapis,0,5.11,-0.43);
  p.pediment(0,5.36,2.18,5.64,5.12,1.16,11);
  return p.finish();
}

function buildMacellum() {
  const p=new PortBuilding("monumentMarket",6.6,6.6,3.6), b=p.body, r=p.roof;
  b.box(6.44,0.2,6.44,PORT.shade);
  for (const s of [-1,1]) {
    b.box(0.12,1.96,5.5,PORT.ochre,3.02*s,0.2,0.12);
    r.gableRoof(5.97,0.54,1.43,PORT.white,s*2.45,2.16,0,Math.PI/2);
    for(let i=0;i<5;i++) {
      const z = -2.72+i*1.36;
      b.box(0.265,1.29,0.265,PORT.stone,s*1.89,0.2,z);
      if (i<4) {
        p.arch(1.89*s,1.49,z+0.68,0.56,0.26,Math.PI/2,7);
        b.box(0.51,0.68,1.08,PORT.cedar,s*2.12,0.2,z+0.68);
        b.box(0.61,0.08,1.14,PORT.cornice,s*2.12,0.88,z+0.68);
        b.box(0.44,0.095,0.84,[0x907039,0xad4f29,0x768843,0x744449][i]!,s*2.12,0.96,z+0.68);
      }
    }
  }
  b.box(3.68,1.98,1.03,PORT.cream,0,0.2,-2.56);
  r.gableRoof(3.92,0.52,1.39,PORT.white,0,2.18,-2.56);
  for(let i=-1;i<=1;i++) p.door(i*1.18,0.2,-2.045,0.78,1.58);
  for (const side of [-1,1]) {
    for(let i=0;i<5;i++) {
      const z=(i-2)*1.12;
      b.box(0.17,1.93,0.18,PORT.shade,side*3.073,0.2,z);
      if (i<4) p.panel(side*3.094,0.78,z+0.56,0.51,0.84,PORT.cedar,side*Math.PI/2);
    }
    b.box(0.21,0.16,5.63,PORT.stone,side*3.055,1.99,0.08);
  }
  b.cyl(0.42,0.55,0.62,8,PORT.shade,0,0.49,0.37);
  b.cyl(0.68,0.38,0.22,8,PORT.stone,0,1.11,0.37);
  b.cyl(0.61,0.61,0.018,8,0x559d9d,0,1.33,0.37);
  b.cyl(1.23,1.36,0.29,10,PORT.stone,0,0.2,0.37);
  for(let j=0;j<8;j++) p.column(Math.sin(j*Math.PI/4)*1.02,0.49,0.37+Math.cos(j*Math.PI/4)*1.02,1.82,0.09);
  b.cyl(1.32,1.22,0.21,8,PORT.cornice,0,2.31,0.37);
  r.cone(1.44,0.92,8,PORT.white,0,2.52,0.37);
  b.cyl(0.06,0.13,0.22,6,PORT.bronze,0,3.37,0.37);
  return p.finish();
}

/** The horrea face an open loading court. The working crane stands clear of both eaves. */
export function buildHorrea(id:string,w:number,d:number,h:number):AssetBundle {
  const p=new PortBuilding(id,w,d,h), b=p.body, r=p.roof;
  const high = id==="harborL10", base=0.36;
  b.box(w*0.985,base,d*0.985,PORT.base);
  const height=h*0.53;
  for(const s of [-1,1]) {
    const x=s*w*0.346, z=-d*0.076;
    b.box(w*0.224,height,d*0.64,0xd5a377,x,base,z);
    b.box(w*0.25,0.19,d*0.68,PORT.cornice,x,base+height,z);
    r.gableRoof(d*0.72,1.12,w*0.265,PORT.white,x,base+height+0.19,z,Math.PI/2);
    p.door(x,base,d*0.244,w*0.115,2.23);
    for(let i=0;i<3;i++) {
      const tz=z+(i-1)*d*0.193;
      p.panel(s*w*0.459,base+height*0.49,tz,0.69,0.95,PORT.recess,s*Math.PI/2);
      if(high) p.column(s*w*0.218,base,tz,height,0.15,true);
    }
  }
  const pitch=w*0.144;
  for(let i=0;i<4;i++) {
    b.box(0.29,1.72,0.36,PORT.stone,(i-1.5)*pitch,base,-d*0.19);
    if(i<3) p.arch((i-1)*pitch,base+1.72,-d*0.19,pitch/2.42,0.36,0,5);
  }
  b.box(w*0.48,height*0.7,d*0.143,PORT.ochre,0,base,-d*0.354);
  const top=base+1.72+pitch*0.52;
  b.box(w*0.49,0.18,d*0.305,PORT.shade,0,top,-d*0.307);
  r.gableRoof(w*0.49,0.82,d*0.34,PORT.white,0,top+0.18,-d*0.307);
  // Ashlar quoins, raised loading bays and mooring posts articulate the quay.
  for(const s of [-1,1]) {
    const x=s*w*0.346, front=d*0.144;
    b.box(w*0.242,0.24,d*0.659,PORT.shade,x,base,-d*0.076);
    b.box(w*0.242,0.154,d*0.67,PORT.stone,x,base+height*0.72,-d*0.076);
    for(const dir of [-1,1]) {
      b.box(0.17,height,0.24,PORT.stone,x+dir*w*0.104,base,front);
      b.cyl(0.124,0.155,0.33,6,PORT.bronze,s*w*0.408,base,d*(0.375+dir*0.064));
    }
    for (const dz of [-0.31,-0.12,0.07]) {
      b.box(0.21,height,0.19,PORT.shade,s*w*0.458,base,d*dz);
    }
    p.panel(x,base+height*0.79,front+0.013,0.96,0.47,PORT.recess);
    b.box(1.42,0.12,0.46,PORT.cedar,x,base+height*0.78,front+0.18);
    b.box(1.34,0.16,0.52,PORT.stone,x,base,front+0.26);
  }
  for (let i=0;i<5;i++) {
    const bx=-w*0.30+i%3*0.56, by=base+Math.floor(i/3)*0.49;
    b.box(0.52,0.48,0.53,0xab7248,bx,by,d*0.326);
    b.box(0.055,0.48,0.544,PORT.cedar,bx-0.104,by,d*0.326);
    b.box(0.055,0.48,0.544,PORT.cedar,bx+0.104,by,d*0.326);
  }
  const mast=h-0.45;
  b.cyl(0.135,0.21,mast-base,6,PORT.cedar,0,base,d*0.286);
  b.cyl(0.48,0.59,0.43,8,PORT.shade,0,base,d*0.286);
  b.cyl(0.27,0.27,0.19,8,PORT.bronze,0,mast-0.42,d*0.286);
  const arm=new MeshComposer();
  const crane=id!=="harbor";
  const jib=crane?arm:b, y=crane?0:mast, z=crane?0:d*0.286;
  addCenteredBox(jib,0.16,Math.hypot(w*0.17,1.55),0.17,PORT.cedar,w*0.085,y-0.86,z,0,0,-Math.atan2(w*0.17,1.55));
  jib.box(w*0.45,0.23,0.23,PORT.cedar,w*0.071,y-0.18,z);
  jib.box(0.055,mast*0.59,0.055,PORT.recess,w*0.26,y-mast*0.59,z);
  arm.box(0.78,0.66,0.69,PORT.cedar,crane?w*0.26:0,crane?-mast*0.59-0.62:-0.62);
  return p.finish({mode:crane?"swayY":"bobY",pivot:crane?[0,mast,d*0.286]:[w*0.26,mast*0.41,d*0.286],geometry:arm.build()});
}

/** A standalone gateway uses the same placement envelope as the old bridgehead plinth. */
export function buildTriumphalArch(): AssetBundle {
  const p = new PortBuilding("bridgeheadArch",2.8,2.8,4.6), b=p.body;
  for(const s of [-1,1]) {
    const x=s*1.012;
    b.box(0.75,0.27,1.51,PORT.base,x);
    b.box(0.68,2.89,1.13,PORT.stone,x,0.27);
    b.box(0.75,0.14,1.31,PORT.shade,x,1.96);
    for(const t of [-1,1]) p.column(x,0.27,t*0.609,2.87,0.106,true);
  }
  p.arch(0,2.1,0,0.78,1.15,0,11);
  b.box(2.78,0.17,1.6,PORT.cornice,0,3.05);
  b.box(2.54,0.58,1.28,PORT.shade,0,3.22);
  for (const s of [-1,1]) {
    p.panel(0,3.32,0.65*s,1.84,0.36,PORT.bronze,s>0 ? 0 : Math.PI);
    for(let i=-4;i<=4;i++) p.panel(i*0.18,3.41,0.66*s,0.065,0.18,PORT.gilt,s>0 ? 0 : Math.PI);
  }
  b.box(2.77,0.12,1.5,PORT.stone,0,3.8);
  eagle(b,0,3.92,0,0.66);
  return {id:p.id,body:b.build(),bounds:{width:p.w,depth:p.d,height:p.h}};
}

/** Eight curved seating rows, three radial stair aisles and a two-storey scaenae frons. */
export function buildRomanTheatre(): AssetBundle {
  const p=new PortBuilding("monumentTheatre",8,6.6,4.8), b=p.body;
  const n=20;
  const seat = (i:number,r:number,y:number):Point => [r*Math.cos(i*Math.PI/n),y,-0.83+r*Math.sin(i*Math.PI/n)];
  b.cyl(1.48,1.52,0.18,10,PORT.shade,0,0,-0.71);
  for(let i=0;i<n;i++) {
    for(let j=0;j<8;j++) {
      const r=1.28+j*0.33, y=0.18+j*0.244;
      const stone=(i===4||i===9||i===15) ? PORT.base : j%2 ? PORT.stone : 0xdbcaaa;
      b.face(PORT.base,seat(i,r,y),seat(i+1,r,y),seat(i+1,r,y+0.244),seat(i,r,y+0.244));
      b.face(stone,seat(i,r,y+0.244),seat(i+1,r,y+0.244),seat(i+1,r+0.33,y+0.244),seat(i,r+0.33,y+0.244));
    }
    b.face(PORT.shade,seat(i,3.92,0),seat(i,3.92,2.132),seat(i+1,3.92,2.132),seat(i+1,3.92,0));
    const a=(i+0.5)*Math.PI/n;
    b.box(0.12,2.12,0.12,PORT.stone,Math.cos(a)*3.91,0,-0.83+Math.sin(a)*3.91,-a);
  }
  b.box(7.84,0.39,2.04,PORT.shade,0,0,-1.84);
  b.box(7.62,3.29,1.34,0xbc7751,0,0.39,-2.33);
  for(let i=-2;i<=2;i++) {
    p.door(i*1.42,0.39,-1.66,0.76,1.57,true);
    p.panel(i*1.42,2.58,-1.65,0.61,0.77,PORT.recess);
  }
  for(const y of [0.39,2.19]) {
    for(let i=0;i<6;i++) p.column((i-2.5)*1.42,y,-1.43,y<1?1.62:1.31,0.103,y<1);
    b.box(7.74,0.18,1.96,PORT.cornice,0,y<1?2.01:3.5,-2.2);
  }
  p.roof.gableRoof(7.93,0.61,2.05,PORT.white,0,3.68,-2.2);
  p.pediment(0,3.68,-1.03,3.18,1.42,0.86);
  return p.finish();
}
