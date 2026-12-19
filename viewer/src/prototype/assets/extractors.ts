import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
} from "three";
import { MeshComposer, PALETTE } from "./builder";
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
  lapisDeep: 0x1d467a,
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

/**
 * Lofted 5-station curved wooden medieval cog/caravel ship hull (bow toward -X, stern toward +X),
 * inspired by KayKit's chunky curved `ship.gltf`! Keel bottom sits at local `y = y`.
 */
function addCurvedShipHull(
  c: MeshComposer,
  x: number,
  y: number,
  z: number,
  ry = 0,
): void {
  // Stations: [x, yKeel, halfWKeel, yMid, halfWMid, yGunwale, halfWGunwale]
  const st: readonly (readonly [number, number, number, number, number, number, number])[] = [
    [-2.02, 0.34, 0.05, 0.62, 0.14, 1.08, 0.16], // sharp upturned bow prow (-X)
    [-1.18, 0.04, 0.34, 0.44, 0.72, 0.96, 0.84], // forward shoulder
    [-0.08, 0.00, 0.48, 0.42, 0.90, 0.92, 1.00], // full midship belly
    [1.02, 0.04, 0.42, 0.46, 0.82, 1.02, 0.92],  // aft quarter
    [1.68, 0.16, 0.28, 0.56, 0.64, 1.24, 0.76],  // raised flared stern transom (+X)
  ];

  const lowerVerts: number[] = [];
  const upperVerts: number[] = [];
  const pushQuad = (
    arr: number[],
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
  ) => {
    arr.push(ax, ay, az, bx, by, bz, cx, cy, cz, ax, ay, az, cx, cy, cz, dx, dy, dz);
  };

  for (let i = 0; i < st.length - 1; i++) {
    const a = st[i]!;
    const b = st[i + 1]!;
    // Lower hull strakes: starboard (+Z), port (-Z), and keel bottom (-Y)
    pushQuad(lowerVerts, a[0], a[1], a[2], b[0], b[1], b[2], b[0], b[3], b[4], a[0], a[3], a[4]);
    pushQuad(lowerVerts, a[0], a[1], -a[2], a[0], a[3], -a[4], b[0], b[3], -b[4], b[0], b[1], -b[2]);
    pushQuad(lowerVerts, a[0], a[1], -a[2], b[0], b[1], -b[2], b[0], b[1], b[2], a[0], a[1], a[2]);
    // Upper bulwark strakes: starboard (+Z) & port (-Z) + thick gunwale cap
    pushQuad(upperVerts, a[0], a[3], a[4], b[0], b[3], b[4], b[0], b[5], b[6], a[0], a[5], a[6]);
    pushQuad(upperVerts, a[0], a[3], -a[4], a[0], a[5], -a[6], b[0], b[5], -b[6], b[0], b[3], -b[4]);
    // Gunwale inward top rail (so deck walls have real chunky KayKit thickness!)
    const rim = 0.14;
    pushQuad(upperVerts, a[0], a[5], a[6], b[0], b[5], b[6], b[0], b[5], Math.max(0.04, b[6] - rim), a[0], a[5], Math.max(0.04, a[6] - rim));
    pushQuad(upperVerts, a[0], a[5], -a[6], a[0], a[5], -Math.max(0.04, a[6] - rim), b[0], b[5], -Math.max(0.04, b[6] - rim), b[0], b[5], -b[6]);
    // Inner bulwark walls facing inward
    pushQuad(upperVerts, a[0], a[5], Math.max(0.04, a[6] - rim), b[0], b[5], Math.max(0.04, b[6] - rim), b[0], 0.66, Math.max(0.04, b[6] - rim), a[0], 0.66, Math.max(0.04, a[6] - rim));
    pushQuad(upperVerts, a[0], a[5], -Math.max(0.04, a[6] - rim), a[0], 0.66, -Math.max(0.04, a[6] - rim), b[0], 0.66, -Math.max(0.04, b[6] - rim), b[0], b[5], -Math.max(0.04, b[6] - rim));
  }

  // Close bow stem (-X) & raised stern transom (+X)
  const bow = st[0]!;
  pushQuad(lowerVerts, bow[0], bow[1], -bow[2], bow[0], bow[1], bow[2], bow[0], bow[3], bow[4], bow[0], bow[3], -bow[4]);
  pushQuad(upperVerts, bow[0], bow[3], -bow[4], bow[0], bow[3], bow[4], bow[0], bow[5], bow[6], bow[0], bow[5], -bow[6]);
  const stern = st[st.length - 1]!;
  pushQuad(lowerVerts, stern[0], stern[1], stern[2], stern[0], stern[1], -stern[2], stern[0], stern[3], -stern[4], stern[0], stern[3], stern[4]);
  pushQuad(upperVerts, stern[0], stern[3], stern[4], stern[0], stern[3], -stern[4], stern[0], stern[5], -stern[6], stern[0], stern[5], stern[6]);

  const gLow = new BufferGeometry();
  gLow.setAttribute("position", new BufferAttribute(new Float32Array(lowerVerts), 3));
  c.addGeometry(gLow, PALETTE.timberDark, { x, y, z, ry });
  gLow.dispose();

  const gUp = new BufferGeometry();
  gUp.setAttribute("position", new BufferAttribute(new Float32Array(upperVerts), 3));
  c.addGeometry(gUp, PALETTE.timberMid, { x, y, z, ry });
  gUp.dispose();

  // Recessed planked main deck + forecastle step + raised stern quarterdeck cabin castle
  c.box(2.25, 0.14, 1.50, ACCENT.woodCutEnd, x - 0.12, y + 0.56, z, ry);
  c.box(0.86, 0.24, 1.16, PALETTE.timberLight, x - 1.24, y + 0.64, z, ry);
  // Stern quarterdeck cabin castle with warm glowing stern windows & dark roof railing
  c.box(0.92, 0.62, 1.38, PALETTE.timberLight, x + 1.08, y + 0.64, z, ry);
  c.box(0.98, 0.10, 1.44, PALETTE.timberDark, x + 1.08, y + 1.26, z, ry);
  c.box(0.08, 0.24, 0.28, PALETTE.hearthGlow, x + 1.56, y + 0.86, z - 0.30, ry);
  c.box(0.08, 0.24, 0.28, PALETTE.hearthGlow, x + 1.56, y + 0.86, z + 0.30, ry);
}

/** Curved billowing square sail (4 vertical segments bulging cleanly toward -X, double-sided with thickness). */
function addBillowingSail(
  c: MeshComposer,
  spanZ: number,
  height: number,
  bellyX: number,
  hex: number,
  x: number,
  y: number,
  z: number,
  ry = 0,
): void {
  const segs = 4;
  const hz = spanZ / 2;
  const thick = 0.055;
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
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    const y0 = (t0 - 0.5) * height;
    const y1 = (t1 - 0.5) * height;
    const bx0 = -Math.sin(t0 * Math.PI) * bellyX;
    const bx1 = -Math.sin(t1 * Math.PI) * bellyX;
    // Slight inward taper at bottom corners for classic nautical drape
    const w0 = hz * (0.94 + 0.06 * t0);
    const w1 = hz * (0.94 + 0.06 * t1);

    // Front billowing face (-X)
    pushQuad(bx0, y0, -w0, bx0, y0, w0, bx1, y1, w1, bx1, y1, -w1);
    // Back face (+X)
    pushQuad(bx0 + thick, y0, w0, bx0 + thick, y0, -w0, bx1 + thick, y1, -w1, bx1 + thick, y1, w1);
    // Left & right cloth edges
    pushQuad(bx0 + thick, y0, -w0, bx0, y0, -w0, bx1, y1, -w1, bx1 + thick, y1, -w1);
    pushQuad(bx0, y0, w0, bx0 + thick, y0, w0, bx1 + thick, y1, w1, bx1, y1, w1);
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

/** Rustic wooden split-rail farm fence segment from `(x1, z1)` to `(x2, z2)` sitting at ground `y`. */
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
    c.box(0.11, 0.56, 0.11, PALETTE.timberDark, x1 + dx * f, y, z1 + dz * f, ry);
  }
  c.box(len, 0.075, 0.065, PALETTE.timberMid, mx, y + 0.20, mz, ry);
  c.box(len, 0.075, 0.065, PALETTE.timberLight, mx, y + 0.42, mz, ry);
}

/** Tied golden haybale with dark twine straps. */
function addHaybale(c: MeshComposer, w: number, h: number, d: number, x: number, y: number, z: number, ry = 0): void {
  c.box(w, h, d, PALETTE.strawGold, x, y, z, ry);
  const cos = Math.cos(ry);
  const sin = Math.sin(ry);
  for (const s of [-0.26, 0.26]) {
    const lx = s * w;
    c.box(0.05, h + 0.02, d + 0.02, PALETTE.timberDark, x + lx * cos, y, z - lx * sin, ry);
  }
}

/** Sculpted wooden cargo crate with darker structural frame rim. */
/** Wooden cargo crate with raised dark timber bands inset 0.025u from top/bottom lids (ZERO Z-fighting!). */
function addCrate(c: MeshComposer, s: number, x: number, y: number, z: number, ry = 0): void {
  c.box(s, s, s, PALETTE.timberLight, x, y, z, ry);
  c.box(s + 0.04, 0.07, s + 0.04, PALETTE.timberDark, x, y + 0.025, z, ry);
  c.box(s + 0.04, 0.07, s + 0.04, PALETTE.timberDark, x, y + s - 0.095, z, ry);
}

/** Recessed stone-coped water basin/canal (`>= 0.08u` strict water clearance above basin floor, zero corner Z-fighting!). */
function addRecessedWaterBasin(
  c: MeshComposer,
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  h: number,
  copingHex: number = PALETTE.stoneLight,
  rimW = 0.14,
): void {
  const rim = Math.min(rimW, w * 0.24, d * 0.24);
  const innerW = Math.max(0.12, w - rim * 2);
  const innerD = Math.max(0.12, d - rim * 2);
  const floorH = Math.max(0.04, h - 0.13);
  const wallTopY = y + h - 0.01;
  const wallH = Math.max(0.07, wallTopY - (y + floorH));

  c.box(w, floorH, d, PALETTE.stoneDark, x, y, z);
  c.box(w, wallH, rim, PALETTE.stoneMid, x, y + floorH, z - (d * 0.5 - rim * 0.5));
  c.box(w, wallH, rim, PALETTE.stoneMid, x, y + floorH, z + (d * 0.5 - rim * 0.5));
  c.box(rim, wallH, innerD, PALETTE.stoneMid, x - (w * 0.5 - rim * 0.5), y + floorH, z);
  c.box(rim, wallH, innerD, PALETTE.stoneMid, x + (w * 0.5 - rim * 0.5), y + floorH, z);

  const capW = rim + 0.02;
  c.box(w + 0.04, 0.05, capW, copingHex, x, wallTopY, z - (d * 0.5 - rim * 0.5 + 0.01));
  c.box(w + 0.04, 0.05, capW, copingHex, x, wallTopY, z + (d * 0.5 - rim * 0.5 + 0.01));
  c.box(capW, 0.05, Math.max(0.06, innerD - 0.01), copingHex, x - (w * 0.5 - rim * 0.5 + 0.01), wallTopY, z);
  c.box(capW, 0.05, Math.max(0.06, innerD - 0.01), copingHex, x + (w * 0.5 - rim * 0.5 + 0.01), wallTopY, z);

  const waterBotY = y + floorH + 0.02;
  const waterTopY = y + h - 0.03;
  const waterH = Math.max(0.07, waterTopY - waterBotY);
  c.box(Math.max(0.08, innerW - 0.02), waterH, Math.max(0.08, innerD - 0.02), ACCENT.turquoiseWater, x, waterBotY, z);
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

/** Sculpted wooden wheelbarrow loaded with ochre clay or grain. */
function addWheelbarrow(
  c: MeshComposer,
  x: number,
  y: number,
  z: number,
  ry: number,
  loadHex: number,
): void {
  const cos = Math.cos(ry);
  const sin = Math.sin(ry);
  const wx = (lx: number, lz: number) => x + lx * cos + lz * sin;
  const wz = (lx: number, lz: number) => z - lx * sin + lz * cos;

  // Front wheel
  addCenteredCyl(c, 0.20, 0.20, 0.08, 7, PALETTE.timberDark, wx(0, 0.44), y + 0.20, wz(0, 0.44), 0, ry, Math.PI / 2);
  // Hopper tray & clay load
  c.box(0.48, 0.28, 0.62, PALETTE.timberMid, wx(0, 0.02), y + 0.24, wz(0, 0.02), ry);
  c.dodeca(0.24, loadHex, wx(0, 0.02), y + 0.52, wz(0, 0.02), 0.95, 0.65, 1.1, ry);
  // Twin rear handles & legs
  for (const sx of [-0.20, 0.20]) {
    c.box(0.06, 0.06, 1.05, PALETTE.timberDark, wx(sx, -0.05), y + 0.34, wz(sx, -0.05), ry);
    c.box(0.06, 0.32, 0.06, PALETTE.timberDark, wx(sx, -0.26), y, wz(sx, -0.26), ry);
  }
}

/** A-frame wooden flax-drying rack draped with blue-gold flax sheaves. */
function addFlaxDryingRack(c: MeshComposer, x: number, y: number, z: number, ry = 0): void {
  const cos = Math.cos(ry);
  const sin = Math.sin(ry);
  const wx = (lx: number, lz: number) => x + lx * cos + lz * sin;
  const wz = (lx: number, lz: number) => z - lx * sin + lz * cos;

  const rackLen = 1.65;
  const rackH = 1.15;
  for (const sx of [-rackLen * 0.46, rackLen * 0.46]) {
    addCenteredBox(c, 0.08, rackH, 0.08, PALETTE.timberDark, wx(sx, -0.22), y + rackH * 0.48, wz(sx, -0.22), 0.32, ry, 0);
    addCenteredBox(c, 0.08, rackH, 0.08, PALETTE.timberDark, wx(sx, 0.22), y + rackH * 0.48, wz(sx, 0.22), -0.32, ry, 0);
  }
  c.box(rackLen + 0.16, 0.08, 0.08, PALETTE.timberMid, x, y + rackH - 0.10, z, ry);

  // Draped golden-blue sheaves hanging across both sides of the ridge pole
  for (let i = -2; i <= 2; i++) {
    const lx = i * 0.30;
    const hVar = 0.56 + ((i + 5) % 2) * 0.08;
    addCenteredBox(c, 0.24, hVar, 0.11, PALETTE.strawGold, wx(lx, 0.16), y + 0.72, wz(lx, 0.16), -0.26, ry, 0);
    addCenteredBox(c, 0.24, hVar, 0.11, PALETTE.strawGold, wx(lx, -0.16), y + 0.72, wz(lx, -0.16), 0.26, ry, 0);
    addCenteredBox(c, 0.22, 0.16, 0.12, PALETTE.flaxBlue, wx(lx, 0.24), y + 0.46, wz(lx, 0.24), -0.26, ry, 0);
    addCenteredBox(c, 0.22, 0.16, 0.12, PALETTE.flaxBlue, wx(lx, -0.24), y + 0.46, wz(lx, -0.24), 0.26, ry, 0);
  }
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

/** Warm dressed-limestone dry-stone estate wall with weathered coping stones & corner anchor piers. */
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

  // Main dry-stone course + battered stone footing + proud limestone coping cap
  c.box(len, Math.max(0.08, h * 0.28), thick + 0.05, PALETTE.stoneDark, mx, y, mz, ry);
  c.box(len - 0.04, Math.max(0.10, h - 0.08), thick, PALETTE.stoneMid, mx, y + 0.04, mz, ry);
  c.box(len + 0.02, 0.075, thick + 0.06, PALETTE.stoneLight, mx, y + h - 0.05, mz, ry);
  // Subtle end anchor piers for clean architectural termination
  const pierS = thick + 0.08;
  c.box(pierS, h + 0.09, pierS, PALETTE.stoneLight, x1, y, z1, ry);
  c.box(pierS, h + 0.09, pierS, PALETTE.stoneLight, x2, y, z2, ry);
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

/** Open cedar timber drying shelf rack stacked with rows of freshly molded raw alluvial clay loaves. */
function addRawClayLoafRack(c: MeshComposer, x: number, y: number, z: number, ry = 0): void {
  const cos = Math.cos(ry);
  const sin = Math.sin(ry);
  const wx = (lx: number, lz: number) => x + lx * cos + lz * sin;
  const wz = (lx: number, lz: number) => z - lx * sin + lz * cos;

  // 4 cedar uprights
  for (const sx of [-0.56, 0.56]) {
    for (const sz of [-0.26, 0.26]) {
      c.box(0.075, 0.96, 0.075, PALETTE.timberDark, wx(sx, sz), y, wz(sx, sz), ry);
    }
  }
  // 3 timber plank drying shelves loaded with pale golden-ochre raw sun-drying clay loaves
  for (const [sy, loafHex] of [
    [0.14, ACCENT.clayOchreWarm],
    [0.48, ACCENT.claySand],
    [0.82, ACCENT.clayOchreWarm],
  ] as const) {
    c.box(1.22, 0.055, 0.60, PALETTE.timberMid, x, y + sy, z, ry);
    for (const lx of [-0.36, 0, 0.36]) {
      c.box(0.28, 0.11, 0.20, loafHex, wx(lx, -0.14), y + sy + 0.055, wz(lx, -0.14), ry);
      c.box(0.28, 0.11, 0.20, ACCENT.claySand, wx(lx, 0.14), y + sy + 0.055, wz(lx, 0.14), ry);
    }
  }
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
 * Re-project seamless cylindrical/spherical botanical UVs onto standalone tree geometry so
 * `@art-textures`'s painterly leaf-cluster texture wraps cleanly around curved boughs without seams.
 */
function applyBotanicalTreeUVs(geo: BufferGeometry, uRepeat = 2.4, vScale = 0.68): BufferGeometry {
  const pos = geo.getAttribute("position");
  const uv = geo.getAttribute("uv");
  if (!pos || !uv) return geo;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const ang = Math.atan2(px, pz); // [-PI, PI]
    const rad = Math.hypot(px, pz);
    const u = (ang / (Math.PI * 2) + 0.5) * uRepeat + rad * 0.14;
    const v = py * vScale + rad * 0.18;
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
  return geo;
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

/**
 * Sculpted Mediterranean Olive / Oak Broadleaf Tree (`<= 240 tris` at full detail):
 * Tapered gnarled bark trunk + 3 root flares (`minY = 0.000`) + twin angled boughs + 5 layered
 * organic multi-toned leaf clusters! Grounded cleanly at `y`, peaking at `y + 4.60 * scale`.
 */
function addBroadleafTree(c: MeshComposer, x: number, y: number, z: number, scale = 1.0): void {
  const s = scale;
  // Gnarled tapered trunk + 3 flared roots (`minY = 0.000`) + twin sturdy angled limb boughs
  c.cyl(0.18 * s, 0.30 * s, 1.68 * s, 6, PALETTE.timberDark, x, y, z);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.25;
    addCenteredBox(
      c,
      0.14 * s,
      0.30 * s,
      0.32 * s,
      PALETTE.timberDark,
      x + Math.cos(a) * 0.24 * s,
      y + 0.15 * s,
      z + Math.sin(a) * 0.24 * s,
      0,
      -a + Math.PI / 2,
      0,
    );
  }
  addCenteredCyl(c, 0.09 * s, 0.14 * s, 0.96 * s, 5, PALETTE.timberMid, x - 0.28 * s, y + 1.64 * s, z + 0.12 * s, 0.16, 0, 0.54);
  addCenteredCyl(c, 0.09 * s, 0.14 * s, 0.96 * s, 5, PALETTE.timberMid, x + 0.26 * s, y + 1.68 * s, z - 0.14 * s, -0.20, 0, -0.52);

  // 5 Layered sculpted organic bough-cluster crowns (compact radial reach <= 1.48 * s -> woodlot bounds safe!)
  addOrganicLeafCluster(c, 0.94 * s, 1.46 * s, 0.90 * s, 6, PALETTE.leafDark, x - 0.44 * s, y + 1.88 * s, z + 0.28 * s, 0.4, 0.68);
  addOrganicLeafCluster(c, 0.96 * s, 1.52 * s, 0.92 * s, 6, PALETTE.leafMid, x + 0.46 * s, y + 1.98 * s, z - 0.24 * s, 1.6, 0.68);
  addOrganicLeafCluster(c, 0.88 * s, 1.40 * s, 0.86 * s, 6, ACCENT.oliveLeaf, x - 0.12 * s, y + 2.02 * s, z - 0.48 * s, 2.7, 0.66);
  addOrganicLeafCluster(c, 0.86 * s, 1.38 * s, 0.84 * s, 6, PALETTE.leafMid, x + 0.20 * s, y + 2.10 * s, z + 0.46 * s, 3.8, 0.66);
  addOrganicLeafCluster(c, 0.96 * s, 1.56 * s, 0.94 * s, 6, PALETTE.leafLight, x + 0.02 * s, y + 3.02 * s, z + 0.04 * s, 4.9, 0.64);
}

/**
 * Sculpted golden wheat bed strip: plowed dark soil furrow + rippled peaked golden grain ridge
 * + staggered organic tapered wheat-sheaf tufts (crisp, natural, low-poly — never blocky cuboids!).
 */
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
  // Plowed dark furrow bed
  c.box(len, 0.11, width * 0.92, ACCENT.soilFurrow, x, y, z, ry);
  // Continuous tapered golden wheat ridge (triangular gable prism catches angled sunlight cleanly!)
  c.gableRoof(len * 0.98, 0.34, width * 0.84, PALETTE.wheatRich, x, y + 0.09, z, ry);

  // Staggered organic golden stalk tufts & sunlit grain crests along the furrow
  const tufts = Math.max(4, Math.round(len / 0.72));
  const step = (len - 0.36) / Math.max(1, tufts - 1);
  for (let i = 0; i < tufts; i++) {
    const f = -len * 0.5 + 0.18 + i * step;
    const h = 0.32 + (((i * 7 + seed * 13) % 5) / 4) * 0.18;
    const lat = (((i * 11 + seed * 3) % 3) - 1) * width * 0.16;
    const px = alongZ ? x + lat : x + f;
    const pz = alongZ ? z + f : z + lat;
    const col = (i + seed) % 2 === 0 ? PALETTE.strawGold : ACCENT.wheatTip;
    c.cone(width * 0.28, h, 4, col, px, y + 0.18, pz, ((i + seed) * 0.7) % Math.PI);
  }
}

/**
 * Sculpted blooming cerulean flax row: dark earth furrow + lush peaked green foliage stem ridge
 * studded with delicate faceted cerulean-blue wildflower blooms (organic & airy — zero blocky slabs!).
 */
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
  // Dark soil furrow + lush peaked green flax-stem foliage bed
  c.box(len, 0.10, width * 0.90, ACCENT.soilFurrow, x, y, z, ry);
  c.gableRoof(len * 0.98, 0.30, width * 0.82, PALETTE.flaxStem, x, y + 0.08, z, ry);

  // Staggered lush cerulean-blue wildflower clusters perched atop green flax stems
  const blooms = Math.max(5, Math.round(len / 0.58));
  const step = (len - 0.30) / Math.max(1, blooms - 1);
  for (let i = 0; i < blooms; i++) {
    const f = -len * 0.5 + 0.15 + i * step;
    const lat = (((i * 7 + seed * 5) % 5) - 2) * width * 0.13;
    const stemH = 0.22 + (((i * 5 + seed * 11) % 4) / 3) * 0.13;
    const px = alongZ ? x + lat : x + f;
    const pz = alongZ ? z + f : z + lat;
    c.cone(width * 0.19, stemH, 4, PALETTE.flaxStem, px, y + 0.16, pz, i * 0.6);
    const bloomHex = (i + seed) % 2 === 0 ? PALETTE.flaxBlue : ACCENT.flaxBloomBright;
    // Twin clustered cerulean flower blooms so the beds read richly blue from street & district zoom
    c.cone(width * 0.27, 0.20, 5, bloomHex, px, y + 0.14 + stemH * 0.65, pz, i * 0.9);
    const offLat = lat >= 0 ? -width * 0.18 : width * 0.18;
    const ox = alongZ ? x + offLat : px;
    const oz = alongZ ? pz : z + offLat;
    c.cone(width * 0.21, 0.16, 4, (i + seed) % 2 === 0 ? ACCENT.flaxBloomBright : PALETTE.flaxBlue, ox, y + 0.18, oz, i * 1.3);
  }
}

// ================================================================================
// 1. EXTRACTORS (12 Assets)
// ================================================================================

function buildFarmL1(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  // Rural soil base + recessed stone-coped irrigation channel (`>= 0.08u` strict water clearance!)
  b.box(6.5, 0.08, 6.5, PALETTE.soilDark, 0, 0, 0);
  addRecessedWaterBasin(b, 0, 0.06, 2.74, 6.3, 0.64, 0.18, PALETTE.stoneLight, 0.12);

  // Split-rail wooden fences anchored by low warm limestone corner piers
  addSplitRailFence(b, -3.14, -3.14, -3.14, 2.25, 0.06, 5);
  addSplitRailFence(b, -3.14, -3.14, 3.14, -3.14, 0.06, 5);
  addSplitRailFence(b, 3.14, -3.14, 3.14, 2.25, 0.06, 4);
  for (const [px, pz] of [[-3.14, -3.14], [3.14, -3.14], [-3.14, 2.25], [3.14, 2.25]] as const) {
    b.box(0.24, 0.62, 0.24, PALETTE.stoneLight, px, 0.06, pz);
  }

  // Lush furrowed golden wheat rows occupying East & South field quarters
  addWheatRow(b, 2.9, 0.68, 1.35, 0.08, -2.15, 1);
  addWheatRow(b, 2.9, 0.68, 1.35, 0.08, -1.20, 2);
  addWheatRow(b, 2.9, 0.68, 1.35, 0.08, -0.25, 3);
  addWheatRow(b, 5.5, 0.70, 0.0, 0.08, 0.78, 4);
  addWheatRow(b, 5.5, 0.70, 0.0, 0.08, 1.72, 5);

  // NW Corner: Cozy thatched/tiled timber tool shack with crisp framed lintel & eaves purlins
  b.plinth(2.15, 1.85, 0.16, PALETTE.stoneMid, -1.75, 0.06, -1.80);
  addTimberFramedWall(b, 1.85, 1.22, 1.55, PALETTE.plasterWarm, PALETTE.timberMid, -1.75, 0.22, -1.80);
  // Framed doorway jambs, lintel & battened ajar wooden door
  b.box(0.54, 0.86, 0.08, PALETTE.windowDark, -1.75, 0.22, -1.01);
  b.box(0.72, 0.09, 0.11, PALETTE.timberDark, -1.75, 1.06, -1.01);
  b.box(0.08, 0.86, 0.10, PALETTE.timberDark, -2.04, 0.22, -1.01);
  b.box(0.08, 0.86, 0.10, PALETTE.timberDark, -1.46, 0.22, -1.01);
  b.box(0.20, 0.84, 0.06, PALETTE.timberDark, -1.41, 0.22, -0.95, 0.55);
  // Protruding eaves purlins beneath gable roof
  b.box(2.26, 0.07, 0.08, PALETTE.timberDark, -1.75, 1.40, -0.96);
  b.box(2.26, 0.07, 0.08, PALETTE.timberDark, -1.75, 1.40, -2.64);
  r.gableRoof(2.20, 0.84, 1.86, PALETTE.whiteRoofBase, -1.75, 1.44, -1.80);
  b.box(2.26, 0.08, 0.10, PALETTE.timberDark, -1.75, 2.26, -1.80);

  // Yard storytelling: 2 tied golden haybales + grain sack + wooden crate
  addHaybale(b, 0.84, 0.48, 0.52, -2.35, 0.08, -0.35, 0.18);
  addHaybale(b, 0.78, 0.46, 0.50, -1.42, 0.08, -0.42, -0.22);
  addSack(b, 0.22, 0.48, PALETTE.clothCream, -0.68, 0.08, -1.55);
  addCrate(b, 0.44, -0.62, 0.08, -2.20, 0.12);

  return {
    id: "farmL1",
    body: b.build(),
    roof: r.build(),
    bounds: { width: 6.8, depth: 6.8, height: 2.8 },
  };
}

function buildFarmL2(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  // Two-level terraced golden wheat field base + stone-coped irrigation rill
  b.box(6.9, 0.08, 6.9, PALETTE.soilDark, 0, 0, 0);
  b.box(3.4, 0.18, 3.2, PALETTE.stoneMid, 1.65, 0.06, -1.65); // raised NE wheat terrace curb
  b.box(3.46, 0.05, 3.26, PALETTE.stoneLight, 1.65, 0.21, -1.65);
  b.box(3.15, 0.12, 2.95, PALETTE.soilDark, 1.65, 0.17, -1.65);
  addRecessedWaterBasin(b, 0, 0.06, 2.94, 6.6, 0.66, 0.20, PALETTE.stoneLight, 0.12);

  // Warm limestone dry-stone North boundary wall + rustic split-rail side fences
  addDryStoneWall(b, -3.32, -3.32, 3.32, -3.32, 0.06, 0.42, 0.22);
  addSplitRailFence(b, -3.34, -3.22, -3.34, 2.45, 0.06, 5);
  addSplitRailFence(b, 3.34, -3.22, 3.34, 2.45, 0.06, 5);

  // Expanded golden wheat terraces (6 sculpted rows)
  addWheatRow(b, 2.75, 0.64, 1.65, 0.28, -2.55, 1);
  addWheatRow(b, 2.75, 0.64, 1.65, 0.28, -1.65, 2);
  addWheatRow(b, 2.75, 0.64, 1.65, 0.28, -0.75, 3);
  addWheatRow(b, 5.9, 0.68, 0.0, 0.08, 0.35, 4);
  addWheatRow(b, 5.9, 0.68, 0.0, 0.08, 1.22, 5);
  addWheatRow(b, 5.9, 0.68, 0.0, 0.08, 2.08, 6);

  // Timber-framed Harvest Barn (NW quarter) with sharp mortised joinery, framed doors & loft hoist knee-brace!
  b.plinth(3.15, 2.55, 0.22, PALETTE.stoneMid, -1.62, 0.06, -1.85);
  addTimberFramedWall(b, 2.86, 1.78, 2.26, PALETTE.plasterWarm, PALETTE.timberMid, -1.62, 0.28, -1.85);
  // Framed double barn doorway (lintel + jambs + battened open timber doors)
  b.box(1.06, 1.18, 0.12, PALETTE.windowDark, -1.62, 0.28, -0.74);
  b.box(1.26, 0.10, 0.14, PALETTE.timberDark, -1.62, 1.44, -0.73);
  b.box(0.09, 1.18, 0.12, PALETTE.timberDark, -2.18, 0.28, -0.73);
  b.box(0.09, 1.18, 0.12, PALETTE.timberDark, -1.06, 0.28, -0.73);
  b.box(0.50, 1.14, 0.07, PALETTE.timberMid, -2.28, 0.28, -0.58, 0.52);
  b.box(0.52, 0.07, 0.09, PALETTE.timberDark, -2.28, 0.56, -0.58, 0.52);
  b.box(0.52, 0.07, 0.09, PALETTE.timberDark, -2.28, 1.08, -0.58, 0.52);
  b.box(0.50, 1.14, 0.07, PALETTE.timberMid, -0.96, 0.28, -0.58, -0.52);
  b.box(0.52, 0.07, 0.09, PALETTE.timberDark, -0.96, 0.56, -0.58, -0.52);
  b.box(0.52, 0.07, 0.09, PALETTE.timberDark, -0.96, 1.08, -0.58, -0.52);
  // Framed hayloft opening, protruding timber hoist beam & diagonal knee-brace
  b.box(0.52, 0.44, 0.10, PALETTE.windowDark, -1.62, 1.56, -0.73);
  b.box(0.64, 0.06, 0.12, PALETTE.timberDark, -1.62, 1.52, -0.72);
  b.box(0.12, 0.12, 0.68, PALETTE.timberDark, -1.62, 2.02, -0.62);
  addKneeBrace(b, -1.62, 2.02, -0.70, 0, 1, 0.26, 0.065);
  // Protruding eaves purlins + pitched roof + chestnut ridge beam
  b.box(3.30, 0.08, 0.09, PALETTE.timberDark, -1.62, 2.01, -0.62);
  b.box(3.30, 0.08, 0.09, PALETTE.timberDark, -1.62, 2.01, -3.08);
  r.gableRoof(3.26, 1.24, 2.66, PALETTE.whiteRoofBase, -1.62, 2.06, -1.85);
  b.box(3.32, 0.10, 0.12, PALETTE.timberDark, -1.62, 3.28, -1.85);

  // Yard storytelling: miniature haycart + stacked haybales + stone water trough (`turquoiseWater`)
  b.box(0.98, 0.22, 0.66, PALETTE.timberMid, -2.42, 0.24, -0.15, 0.22);
  addCenteredCyl(b, 0.22, 0.22, 0.08, 7, PALETTE.timberDark, -2.42, 0.22, 0.22, Math.PI / 2, 0.22, 0);
  addCenteredCyl(b, 0.22, 0.22, 0.08, 7, PALETTE.timberDark, -2.42, 0.22, -0.52, Math.PI / 2, 0.22, 0);
  b.dodeca(0.42, PALETTE.strawGold, -2.42, 0.66, -0.15, 1.15, 0.72, 0.82, 0.22);
  addHaybale(b, 0.82, 0.46, 0.50, -0.55, 0.08, -0.18, -0.1);
  addHaybale(b, 0.76, 0.44, 0.48, -0.55, 0.54, -0.18, 0.15);
  addRecessedWaterBasin(b, 0.10, 0.08, -2.65, 0.98, 0.48, 0.28, PALETTE.stoneLight, 0.09);

  return {
    id: "farmL2",
    body: b.build(),
    roof: r.build(),
    bounds: { width: 7.2, depth: 7.2, height: 3.8 },
  };
}

function buildFarmL3(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  // Grand Grain Estate: warm dressed-limestone dry-stone estate walls + recessed stone-coped irrigation canal
  b.box(7.3, 0.08, 7.3, PALETTE.soilDark, 0, 0, 0);
  addRecessedWaterBasin(b, 0, 0.06, 3.10, 7.1, 0.72, 0.23, PALETTE.stoneLight, 0.13);
  // Crisp timber footbridge with low side kerbs crossing the irrigation canal
  b.box(1.15, 0.08, 0.94, PALETTE.timberLight, -0.65, 0.33, 3.10);
  b.box(0.08, 0.10, 0.96, PALETTE.timberDark, -1.18, 0.37, 3.10);
  b.box(0.08, 0.10, 0.96, PALETTE.timberDark, -0.12, 0.37, 3.10);

  addDryStoneWall(b, -3.52, -3.52, 3.52, -3.52, 0.06, 0.44, 0.24);
  addDryStoneWall(b, -3.52, -3.52, -3.52, 2.58, 0.06, 0.42, 0.22);
  addSplitRailFence(b, 3.54, -3.38, 3.54, 2.62, 0.06, 6);

  // Full terraced wheat beds along front & middle
  addWheatRow(b, 6.2, 0.66, 0.0, 0.08, 0.18, 1);
  addWheatRow(b, 6.2, 0.66, 0.0, 0.08, 1.02, 2);
  addWheatRow(b, 6.2, 0.66, 0.0, 0.08, 1.88, 3);
  addWheatRow(b, 2.2, 0.64, 0.12, 0.08, -2.75, 4);

  // Grand Timber-Framed Harvest Barn (NW) with sharp mortised joinery & loft hoist knee-brace
  b.plinth(3.25, 2.55, 0.26, PALETTE.stoneLight, -1.80, 0.06, -1.85);
  addTimberFramedWall(b, 2.95, 1.92, 2.28, PALETTE.plasterCream, PALETTE.timberDark, -1.80, 0.32, -1.85);
  b.box(1.12, 1.24, 0.12, PALETTE.windowDark, -1.80, 0.32, -0.72);
  b.box(1.32, 0.10, 0.14, PALETTE.timberDark, -1.80, 1.54, -0.71);
  b.box(0.09, 1.24, 0.12, PALETTE.timberDark, -2.40, 0.32, -0.71);
  b.box(0.09, 1.24, 0.12, PALETTE.timberDark, -1.20, 0.32, -0.71);
  b.box(0.52, 1.20, 0.07, PALETTE.timberMid, -2.48, 0.32, -0.56, 0.48);
  b.box(0.54, 0.07, 0.09, PALETTE.timberDark, -2.48, 0.62, -0.56, 0.48);
  b.box(0.54, 0.07, 0.09, PALETTE.timberDark, -2.48, 1.16, -0.56, 0.48);
  b.box(0.52, 1.20, 0.07, PALETTE.timberMid, -1.12, 0.32, -0.56, -0.48);
  b.box(0.54, 0.07, 0.09, PALETTE.timberDark, -1.12, 0.62, -0.56, -0.48);
  b.box(0.54, 0.07, 0.09, PALETTE.timberDark, -1.12, 1.16, -0.56, -0.48);
  b.box(0.56, 0.48, 0.10, PALETTE.windowDark, -1.80, 1.66, -0.71);
  b.box(0.68, 0.06, 0.12, PALETTE.timberDark, -1.80, 1.62, -0.70);
  b.box(0.14, 0.14, 0.74, PALETTE.timberDark, -1.80, 2.18, -0.60);
  addKneeBrace(b, -1.80, 2.18, -0.68, 0, 1, 0.28, 0.07);
  b.box(3.42, 0.08, 0.10, PALETTE.timberDark, -1.80, 2.19, -0.60);
  b.box(3.42, 0.08, 0.10, PALETTE.timberDark, -1.80, 2.19, -3.10);
  r.gableRoof(3.38, 1.32, 2.68, PALETTE.whiteRoofBase, -1.80, 2.24, -1.85);
  b.box(3.44, 0.11, 0.12, PALETTE.timberDark, -1.80, 3.54, -1.85);

  // Iconic Caesar III Cylindrical Timber-Banded Stone Granary Silo (NE) with carved travertine cornice collar
  const sx = 2.08;
  const sz = -1.85;
  b.cyl(1.18, 1.30, 0.52, 10, PALETTE.stoneDark, sx, 0.06, sz);
  b.cyl(1.06, 1.12, 2.65, 10, PALETTE.plasterWarm, sx, 0.58, sz);
  for (const by of [1.22, 2.05, 2.86]) {
    b.cyl(1.14, 1.14, 0.14, 10, PALETTE.timberDark, sx, by, sz);
  }
  b.cyl(1.18, 1.10, 0.10, 10, ACCENT.travertine, sx, 3.14, sz);
  b.box(0.56, 0.86, 0.24, PALETTE.timberDark, sx, 0.58, sz + 1.04);
  b.box(0.42, 0.70, 0.26, PALETTE.windowDark, sx, 0.62, sz + 1.06);
  r.cone(1.38, 1.38, 10, PALETTE.whiteRoofBase, sx, 3.22, sz);
  b.cyl(0.05, 0.07, 0.32, 6, PALETTE.brass, sx, 4.56, sz);

  // Haystacks, tied haybales, sacks & stone irrigation water trough
  b.cyl(0.68, 0.74, 0.38, 8, PALETTE.strawGold, 0.32, 0.08, -1.62);
  b.cone(0.76, 0.78, 8, PALETTE.wheatRich, 0.32, 0.44, -1.62);
  addHaybale(b, 0.80, 0.44, 0.48, 0.30, 0.08, -0.68, 0.15);
  addSack(b, 0.22, 0.46, PALETTE.clothCream, 1.15, 0.08, -0.72);
  addSack(b, 0.22, 0.44, PALETTE.thatch, 1.54, 0.08, -0.65);
  addRecessedWaterBasin(b, 2.45, 0.08, -0.45, 1.08, 0.50, 0.30, PALETTE.stoneLight, 0.09);

  return {
    id: "farmL3",
    body: b.build(),
    roof: r.build(),
    bounds: { width: 7.6, depth: 7.6, height: 5.0 },
  };
}

function buildFlaxFieldL1(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  // Cultivated field base + warm limestone dry-stone field borders (N/W) & rustic split-rail fence (E)
  b.box(6.5, 0.08, 6.5, PALETTE.soilDark, 0, 0, 0);
  addDryStoneWall(b, -3.14, -3.14, 3.14, -3.14, 0.06, 0.30, 0.20);
  addDryStoneWall(b, -3.14, -3.14, -3.14, 3.14, 0.06, 0.30, 0.20);
  addSplitRailFence(b, 3.15, -3.02, 3.15, 3.12, 0.06, 5);
  b.box(6.4, 0.14, 0.14, PALETTE.timberMid, 0, 0.06, 3.16);

  // 5 lush sculpted flowering blue flax rows (green stems + cerulean flower tufts!)
  addFlaxRow(b, 3.3, 0.68, -1.25, 0.08, -2.25, 1);
  addFlaxRow(b, 3.3, 0.68, -1.25, 0.08, -1.28, 2);
  addFlaxRow(b, 3.3, 0.68, -1.25, 0.08, -0.32, 3);
  addFlaxRow(b, 5.6, 0.70, 0.0, 0.08, 0.85, 4);
  addFlaxRow(b, 5.6, 0.70, 0.0, 0.08, 1.92, 5);

  // NE corner: timber field shelter with framed doorway & eaves purlins
  b.plinth(2.0, 1.75, 0.14, PALETTE.stoneMid, 1.85, 0.06, -1.85);
  addTimberFramedWall(b, 1.72, 1.15, 1.48, PALETTE.plasterWarm, PALETTE.timberMid, 1.85, 0.20, -1.85);
  b.box(0.50, 0.78, 0.08, PALETTE.windowDark, 1.85, 0.20, -1.09);
  b.box(0.66, 0.08, 0.10, PALETTE.timberDark, 1.85, 0.96, -1.08);
  b.box(0.075, 0.78, 0.10, PALETTE.timberDark, 1.56, 0.20, -1.08);
  b.box(0.075, 0.78, 0.10, PALETTE.timberDark, 2.14, 0.20, -1.08);
  b.box(2.12, 0.07, 0.08, PALETTE.timberDark, 1.85, 1.31, -1.04);
  b.box(2.12, 0.07, 0.08, PALETTE.timberDark, 1.85, 1.31, -2.66);
  r.gableRoof(2.08, 0.78, 1.80, PALETTE.whiteRoofBase, 1.85, 1.35, -1.85);
  b.box(2.12, 0.07, 0.09, PALETTE.timberDark, 1.85, 2.11, -1.85);

  // 1 Timber A-frame flax-drying rack + tied sheaf bundles
  addFlaxDryingRack(b, 1.82, 0.08, -0.25, 0.12);
  addSack(b, 0.24, 0.46, PALETTE.flaxBlue, 0.70, 0.08, -2.20);
  addCrate(b, 0.48, 0.65, 0.08, -1.42, -0.15);

  return {
    id: "flaxFieldL1",
    body: b.build(),
    roof: r.build(),
    bounds: { width: 6.8, depth: 6.8, height: 2.6 },
  };
}

function buildFlaxFieldL2(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  // Cultivated field base + warm dry-stone North boundary wall & rustic West fence
  b.box(6.9, 0.08, 6.9, PALETTE.soilDark, 0, 0, 0);
  addDryStoneWall(b, -3.32, -3.32, 3.32, -3.32, 0.06, 0.40, 0.22);
  addSplitRailFence(b, -3.34, -3.20, -3.34, 3.32, 0.06, 5);

  // Lush blooming cerulean flax rows
  addFlaxRow(b, 5.8, 0.66, 0.0, 0.08, 0.55, 1);
  addFlaxRow(b, 5.8, 0.66, 0.0, 0.08, 1.48, 2);
  addFlaxRow(b, 5.8, 0.66, 0.0, 0.08, 2.40, 3);
  addFlaxRow(b, 2.6, 0.62, 1.85, 0.08, -2.55, 4);

  // Recessed stone-coped retting trough basin (center-east) filled with crisp turquoise water & soaked flax bundles
  addRecessedWaterBasin(b, 1.92, 0.08, -1.25, 2.26, 1.36, 0.34, PALETTE.stoneLight, 0.15);
  b.box(0.68, 0.11, 0.24, PALETTE.strawGold, 1.55, 0.36, -1.22, 0.14);
  b.box(0.66, 0.11, 0.24, PALETTE.flaxBlue, 2.28, 0.36, -1.30, -0.12);

  // Timber Flax-Drying Barn (NW) with framed doorway, slatted vents & eaves purlins
  b.plinth(3.0, 2.35, 0.22, PALETTE.stoneMid, -1.65, 0.06, -1.80);
  addTimberFramedWall(b, 2.72, 1.72, 2.08, PALETTE.plasterCream, PALETTE.timberMid, -1.65, 0.28, -1.80);
  b.box(0.76, 1.05, 0.10, PALETTE.windowDark, -1.65, 0.28, -0.74);
  b.box(0.94, 0.09, 0.12, PALETTE.timberDark, -1.65, 1.31, -0.73);
  b.box(0.08, 1.05, 0.11, PALETTE.timberDark, -2.07, 0.28, -0.73);
  b.box(0.08, 1.05, 0.11, PALETTE.timberDark, -1.23, 0.28, -0.73);
  // Slatted timber drying vents along upper front facade
  for (const lx of [-2.45, -1.65, -0.85]) {
    b.box(0.46, 0.32, 0.10, PALETTE.timberDark, lx, 1.48, -0.74);
    b.box(0.38, 0.045, 0.12, PALETTE.timberLight, lx, 1.58, -0.73);
    b.box(0.38, 0.045, 0.12, PALETTE.timberLight, lx, 1.69, -0.73);
  }
  b.box(3.16, 0.08, 0.09, PALETTE.timberDark, -1.65, 1.95, -0.66);
  b.box(3.16, 0.08, 0.09, PALETTE.timberDark, -1.65, 1.95, -2.94);
  r.gableRoof(3.12, 1.18, 2.46, PALETTE.whiteRoofBase, -1.65, 2.00, -1.80);
  b.box(3.18, 0.09, 0.11, PALETTE.timberDark, -1.65, 3.16, -1.80);

  // 2 A-frame flax drying racks + bundled fiber crates
  addFlaxDryingRack(b, -1.65, 0.08, -0.20, 0.0);
  addFlaxDryingRack(b, 1.85, 0.08, -0.18, 0.05);
  addCrate(b, 0.48, 0.25, 0.08, -1.90, 0.15);
  addCrate(b, 0.44, 0.25, 0.56, -1.90, -0.20);

  return {
    id: "flaxFieldL2",
    body: b.build(),
    roof: r.build(),
    bounds: { width: 7.2, depth: 7.2, height: 3.6 },
  };
}

function buildFlaxFieldL3(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  // Grand Flax Estate: dressed limestone dry-stone estate walls + terraced fields + retting pool + covered rack gallery
  b.box(7.3, 0.08, 7.3, PALETTE.soilDark, 0, 0, 0);
  addDryStoneWall(b, -3.52, -3.52, 3.52, -3.52, 0.06, 0.42, 0.22);
  addDryStoneWall(b, -3.52, -3.52, -3.52, 3.52, 0.06, 0.42, 0.22);
  addSplitRailFence(b, 3.54, -3.38, 3.54, 3.45, 0.06, 5);

  // Terraced blooming flax beds with stone coping rim
  b.box(6.7, 0.16, 2.46, PALETTE.stoneMid, 0, 0.06, 2.12);
  b.box(6.74, 0.04, 2.50, PALETTE.stoneLight, 0, 0.20, 2.12);
  b.box(6.45, 0.10, 2.22, PALETTE.soilDark, 0, 0.15, 2.12);
  addFlaxRow(b, 6.0, 0.60, 0.0, 0.23, 1.56, 1);
  addFlaxRow(b, 6.0, 0.60, 0.0, 0.23, 2.42, 2);
  addFlaxRow(b, 3.4, 0.60, -1.55, 0.08, 0.42, 3);
  addFlaxRow(b, 3.4, 0.60, -1.55, 0.08, -0.35, 4);

  // Recessed Stone-Coped Retting Pool (NE) + irrigation feeder rill (`>= 0.08u` strict water clearance!)
  addRecessedWaterBasin(b, 2.02, 0.08, -2.25, 2.56, 1.76, 0.36, ACCENT.travertine, 0.16);
  b.box(0.75, 0.12, 0.28, PALETTE.strawGold, 1.60, 0.38, -2.18, 0.18);
  b.box(0.72, 0.12, 0.26, PALETTE.flaxBlue, 2.42, 0.38, -2.35, -0.15);
  addRecessedWaterBasin(b, 0.22, 0.08, -2.25, 0.56, 1.75, 0.19, PALETTE.stoneLight, 0.10);

  // Grand Flax Drying Barn (NW) with belt-course timber sill, framed doorway, louvered vents & eaves purlins
  b.plinth(3.15, 2.45, 0.26, PALETTE.stoneLight, -1.78, 0.06, -1.98);
  b.box(2.88, 0.96, 2.18, PALETTE.stoneMid, -1.78, 0.32, -1.98);
  b.box(2.96, 0.09, 2.26, PALETTE.timberDark, -1.78, 1.24, -1.98);
  addTimberFramedWall(b, 2.86, 1.15, 2.16, PALETTE.plasterCream, PALETTE.timberDark, -1.78, 1.28, -1.98);
  b.box(0.84, 1.04, 0.12, PALETTE.windowDark, -1.78, 0.32, -0.88);
  b.box(1.02, 0.09, 0.14, PALETTE.timberDark, -1.78, 1.34, -0.87);
  b.box(0.085, 1.04, 0.12, PALETTE.timberDark, -2.24, 0.32, -0.87);
  b.box(0.085, 1.04, 0.12, PALETTE.timberDark, -1.32, 0.32, -0.87);
  for (const lx of [-2.62, -1.78, -0.94]) {
    b.box(0.50, 0.44, 0.12, PALETTE.timberDark, lx, 1.66, -0.88);
    b.box(0.42, 0.05, 0.14, PALETTE.timberLight, lx, 1.79, -0.87);
    b.box(0.42, 0.05, 0.14, PALETTE.timberLight, lx, 1.94, -0.87);
  }
  b.box(3.34, 0.08, 0.10, PALETTE.timberDark, -1.78, 2.38, -0.78);
  b.box(3.34, 0.08, 0.10, PALETTE.timberDark, -1.78, 2.38, -3.18);
  r.gableRoof(3.30, 1.28, 2.56, PALETTE.whiteRoofBase, -1.78, 2.43, -1.98);
  b.box(3.36, 0.10, 0.12, PALETTE.timberDark, -1.78, 3.69, -1.98);

  // Covered Open-Air Sheaf Rack Gallery (East-Center) with mortised knee braces & eaves tie-beams!
  const gx = 1.95;
  const gz = 0.02;
  for (const px of [-1.25, 1.25]) {
    for (const pz of [-0.72, 0.72]) {
      b.box(0.14, 1.56, 0.14, PALETTE.timberDark, gx + px, 0.08, gz + pz);
      addKneeBrace(b, gx + px, 1.58, gz + pz, -Math.sign(px), 0, 0.24, 0.065);
      addKneeBrace(b, gx + px, 1.58, gz + pz, 0, -Math.sign(pz), 0.22, 0.065);
    }
  }
  b.box(2.68, 0.10, 0.11, PALETTE.timberMid, gx, 1.56, gz - 0.72);
  b.box(2.68, 0.10, 0.11, PALETTE.timberMid, gx, 1.56, gz + 0.72);
  r.gableRoof(2.88, 0.68, 1.82, PALETTE.whiteRoofBase, gx, 1.62, gz);
  b.box(2.92, 0.08, 0.10, PALETTE.timberDark, gx, 2.28, gz);
  addFlaxDryingRack(b, gx - 0.56, 0.08, gz, Math.PI / 2);
  addFlaxDryingRack(b, gx + 0.56, 0.08, gz, Math.PI / 2);

  // Bundled linen crates & sacks
  addCrate(b, 0.50, 0.18, 0.08, -0.68, 0.12);
  addCrate(b, 0.48, 0.18, 0.58, -0.68, -0.18);
  addSack(b, 0.24, 0.48, PALETTE.flaxBlue, 0.18, 0.08, 0.08);
  addSack(b, 0.22, 0.44, PALETTE.clothCream, 0.18, 0.08, 0.54);

  return {
    id: "flaxFieldL3",
    body: b.build(),
    roof: r.build(),
    bounds: { width: 7.6, depth: 7.6, height: 4.4 },
  };
}

function buildClayPitL1(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  // Warm alluvial river-clay excavation floor (raw earth ochre-umber — NEVER red brick!)
  b.box(6.5, 0.08, 6.5, ACCENT.clayAlluvial, 0, 0, 0);

  // Recessed natural seepage pool at pit bottom: wet dark silt margin + clean turquoise water (`0.08u` clearance!)
  b.cyl(1.16, 1.32, 0.03, 9, ACCENT.claySiltDark, -0.58, 0.08, 0.34);
  b.cyl(0.92, 0.98, 0.08, 9, ACCENT.turquoiseWater, -0.58, 0.11, 0.34);
  for (const [rx, rz, rh] of [[-1.44, 0.56, 0.34], [-1.32, 0.86, 0.28], [0.18, 0.88, 0.30]] as const) {
    b.cone(0.06, rh, 4, PALETTE.flaxStem, rx, 0.09, rz, rx * 2);
  }

  // Sculpted 2-tier stepped alluvial clay excavation banks (ochre lower cut -> sandy upper stratum -> limestone curb!)
  b.box(6.16, 0.34, 1.42, ACCENT.clayOchreWarm, 0, 0.08, -2.50);
  b.box(1.36, 0.34, 5.10, ACCENT.clayOchreWarm, -2.54, 0.08, -0.45);
  b.box(1.36, 0.34, 3.45, ACCENT.clayOchreWarm, 2.54, 0.08, -1.42);
  // Upper sun-baked sandy-clay bank
  b.box(6.32, 0.30, 0.88, ACCENT.claySand, 0, 0.42, -2.80);
  b.box(0.88, 0.30, 4.45, ACCENT.claySand, -2.80, 0.42, -0.68);
  b.box(0.92, 0.30, 2.75, ACCENT.claySand, 2.78, 0.42, -1.78);
  // Rough-dressed limestone retaining curbs crowning the outer excavation rim
  addDryStoneWall(b, -3.10, -3.10, 3.10, -3.10, 0.72, 0.28, 0.22);
  addDryStoneWall(b, -3.10, -3.10, -3.10, 1.48, 0.72, 0.28, 0.22);
  // Cedar shoring posts & horizontal plank lagging bracing the active West, North & East clay faces
  for (const lz of [-1.45, -0.55, 0.35, 1.25]) {
    b.box(0.11, 0.68, 0.11, PALETTE.timberDark, -1.85, 0.08, lz);
  }
  b.box(0.07, 0.20, 2.86, PALETTE.timberMid, -1.89, 0.16, -0.10);
  b.box(0.07, 0.18, 2.86, PALETTE.timberMid, -1.89, 0.42, -0.10);
  for (const lx of [-1.40, -0.42]) {
    b.box(0.11, 0.68, 0.11, PALETTE.timberDark, lx, 0.08, -1.78);
  }
  b.box(1.16, 0.18, 0.07, PALETTE.timberMid, -0.91, 0.18, -1.81);
  for (const lz of [-1.20, -0.25]) {
    b.box(0.11, 0.68, 0.11, PALETTE.timberDark, 1.85, 0.08, lz);
  }
  b.box(0.07, 0.20, 1.22, PALETTE.timberMid, 1.89, 0.18, -0.72);
  b.box(0.07, 0.18, 1.22, PALETTE.timberMid, 1.89, 0.44, -0.72);

  // Wooden plank access ramp descending from North-Center rim into pit floor with foot-cleats & handrail!
  addWedge(b, 1.08, 0.64, 2.32, PALETTE.timberLight, 0.82, 0.08, -1.18, Math.PI);
  for (let i = 0; i < 5; i++) {
    const lz = -0.22 - i * 0.46;
    const ly = 0.16 + i * 0.125;
    b.box(1.12, 0.045, 0.09, PALETTE.timberDark, 0.82, ly, lz);
  }
  // Pit-side sloped cedar handrail & upright stanchions along west edge of ramp (rising cleanly toward -Z!)
  for (let i = 0; i < 3; i++) {
    const lz = -0.16 - i * 0.92;
    const ly = 0.12 + i * 0.25;
    b.box(0.08, 0.56, 0.08, PALETTE.timberDark, 0.26, ly, lz);
  }
  addCenteredBox(b, 0.075, 0.075, 2.08, PALETTE.timberMid, 0.26, 0.92, -1.08, 0.266, 0, 0);

  // Freshly excavated raw ochre clay heaps in the pit + leaning digging spade
  b.cyl(0.42, 0.78, 0.30, 7, ACCENT.clayOchreWarm, -1.10, 0.08, -0.82);
  b.cone(0.46, 0.26, 6, ACCENT.claySiltDark, -1.08, 0.36, -0.80);
  b.cyl(0.30, 0.58, 0.24, 6, ACCENT.claySiltDark, 0.62, 0.08, 0.92);
  b.cone(0.34, 0.20, 6, ACCENT.clayOchreWarm, 0.64, 0.30, 0.92);
  addCenteredBox(b, 0.05, 0.92, 0.05, PALETTE.timberLight, -0.54, 0.52, -1.16, 0.28, 0.2, 0.18);
  addCenteredBox(b, 0.16, 0.22, 0.04, PALETTE.iron, -0.48, 0.16, -1.02, 0.28, 0.2, 0.18);

  // NE rim: Crisp Open-Timber Raw-Clay Drying Shelter with knee braces, purlins & raw clay loaf rack!
  const sx = 2.20;
  const sz = -2.26;
  b.box(1.76, 0.08, 1.48, ACCENT.stonePaver, sx, 0.70, sz);
  for (const px of [-0.72, 0.72]) {
    for (const pz of [-0.56, 0.56]) {
      b.box(0.11, 1.24, 0.11, PALETTE.timberDark, sx + px, 0.76, sz + pz);
      addKneeBrace(b, sx + px, 1.94, sz + pz, -Math.sign(px), 0, 0.22, 0.06);
      addKneeBrace(b, sx + px, 1.94, sz + pz, 0, -Math.sign(pz), 0.20, 0.06);
    }
  }
  b.box(1.58, 0.09, 0.10, PALETTE.timberMid, sx, 1.92, sz - 0.56);
  b.box(1.58, 0.09, 0.10, PALETTE.timberMid, sx, 1.92, sz + 0.56);
  r.gableRoof(1.86, 0.56, 1.56, PALETTE.whiteRoofBase, sx, 1.98, sz);
  b.box(1.90, 0.07, 0.09, PALETTE.timberDark, sx, 2.52, sz);
  addRawClayLoafRack(b, sx, 0.78, sz, 0);

  // Dry Limestone Loading Apron at South-West edge cleanly separating fired brick pallet from pit mud!
  b.box(2.75, 0.10, 1.52, ACCENT.stonePaver, -1.72, 0.08, 2.40);
  b.box(2.85, 0.06, 0.10, PALETTE.stoneLight, -1.72, 0.14, 1.66);
  addBrickPallet(b, -1.92, 0.18, 2.45, 2, 0.08);
  addWheelbarrow(b, 0.55, 0.08, 2.38, 0.42, ACCENT.clayOchreWarm);

  return {
    id: "clayPitL1",
    body: b.build(),
    roof: r.build(),
    bounds: { width: 6.8, depth: 6.8, height: 3.0 },
  };
}

function buildClayPitL2(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  // Deeper 3-tier alluvial river-clay excavation pit (warm alluvial ochre/sand — NEVER red brick!)
  b.box(6.9, 0.08, 6.9, ACCENT.clayAlluvial, 0, 0, 0);

  // Natural recessed seepage pool at pit bottom (`0.08u` clearance above silt bed!)
  b.cyl(1.30, 1.46, 0.03, 10, ACCENT.claySiltDark, -0.70, 0.08, 0.44);
  b.cyl(1.04, 1.12, 0.08, 10, ACCENT.turquoiseWater, -0.70, 0.11, 0.44);
  b.box(0.38, 0.08, 0.30, PALETTE.stoneMid, 0.32, 0.07, 0.62, 0.24);
  b.box(0.32, 0.08, 0.26, PALETTE.stoneLight, 0.16, 0.07, 1.02, -0.18);
  for (const [rx, rz, rh] of [[-1.72, 0.66, 0.36], [-1.58, 0.96, 0.30], [-0.45, 1.48, 0.32]] as const) {
    b.cone(0.06, rh, 4, PALETTE.flaxStem, rx, 0.09, rz, rx * 1.9);
  }

  // Step 1: Lower damp ochre clay terrace
  b.box(6.58, 0.36, 1.66, ACCENT.clayOchreWarm, 0, 0.08, -2.58);
  b.box(1.56, 0.36, 5.45, ACCENT.clayOchreWarm, -2.64, 0.08, -0.35);
  b.box(1.56, 0.36, 4.10, ACCENT.clayOchreWarm, 2.64, 0.08, -1.05);
  // Step 2: Mid sun-baked sandy clay stratum + cedar timber shoring posts & lagging planks
  b.box(6.70, 0.36, 1.16, ACCENT.claySand, 0, 0.44, -2.84);
  b.box(1.12, 0.36, 4.82, ACCENT.claySand, -2.86, 0.44, -0.58);
  b.box(1.16, 0.36, 3.35, ACCENT.claySand, 2.84, 0.44, -1.45);
  for (const lz of [-1.72, -0.78, 0.18, 1.15]) {
    b.box(0.12, 0.80, 0.12, PALETTE.timberDark, -1.86, 0.08, lz);
  }
  b.box(0.07, 0.22, 3.05, PALETTE.timberMid, -1.91, 0.18, -0.28);
  b.box(0.07, 0.20, 3.05, PALETTE.timberMid, -1.91, 0.48, -0.28);
  // Step 3: Rough-dressed limestone retaining walls crowning North & West quarry rims
  addDryStoneWall(b, -3.28, -3.28, 3.28, -3.28, 0.80, 0.34, 0.24);
  addDryStoneWall(b, -3.28, -3.28, -3.28, 1.68, 0.80, 0.34, 0.24);

  // Wooden plank access ramp descending cleanly from East terrace (+X) into pit floor with foot-cleats & rail!
  addWedge(b, 1.12, 0.72, 2.32, PALETTE.timberLight, 1.04, 0.08, 0.46, Math.PI / 2);
  for (let i = 0; i < 5; i++) {
    const lx = 0.06 + i * 0.46;
    const ly = 0.16 + i * 0.14;
    b.box(0.09, 0.045, 1.16, PALETTE.timberDark, lx, ly, 0.46);
  }
  // Protective timber handrail along south (+Z) edge of ramp
  for (let i = 0; i < 3; i++) {
    const lx = 0.08 + i * 0.90;
    const ly = 0.14 + i * 0.28;
    b.box(0.08, 0.56, 0.08, PALETTE.timberDark, lx, ly, 1.04);
  }
  addCenteredBox(b, 2.15, 0.07, 0.07, PALETTE.timberMid, 0.98, 0.96, 1.04, 0, 0, 0.29);

  // REFINED CEDAR A-FRAME PITHEAD HOIST CRANE with stone footings, X-braces & spoked iron pulley!
  const hx = -0.35;
  const hz = -1.65;
  // Limestone footing blocks on the rim
  for (const sx of [-1.05, 1.05]) {
    b.box(0.36, 0.18, 0.36, PALETTE.stoneLight, hx + sx, 0.78, hz - 0.12);
    b.box(0.32, 0.18, 0.32, PALETTE.stoneMid, hx + sx, 0.78, hz - 0.86);
  }
  // 4 stout angled cedar A-frame derrick legs
  addCenteredBox(b, 0.15, 2.95, 0.15, PALETTE.timberDark, hx - 0.80, 2.26, hz - 0.12, 0, 0, -0.24);
  addCenteredBox(b, 0.15, 2.95, 0.15, PALETTE.timberDark, hx + 0.80, 2.26, hz - 0.12, 0, 0, 0.24);
  addCenteredBox(b, 0.13, 2.78, 0.13, PALETTE.timberMid, hx - 0.80, 2.16, hz - 0.80, 0.22, 0, -0.22);
  addCenteredBox(b, 0.13, 2.78, 0.13, PALETTE.timberMid, hx + 0.80, 2.16, hz - 0.80, 0.22, 0, 0.22);
  // Horizontal collar tie-beam + diagonal cross-bracing struts
  b.box(1.74, 0.11, 0.11, PALETTE.timberMid, hx, 2.28, hz - 0.12);
  addCenteredBox(b, 0.08, 1.18, 0.08, PALETTE.timberLight, hx - 0.38, 2.86, hz - 0.12, 0, 0, -0.48);
  addCenteredBox(b, 0.08, 1.18, 0.08, PALETTE.timberLight, hx + 0.38, 2.86, hz - 0.12, 0, 0, 0.48);
  // Mortised projecting crown beam + iron cheek brackets + spoked iron pulley wheel (`y = 3.74`)
  b.box(1.56, 0.18, 0.24, PALETTE.timberDark, hx, 3.52, hz - 0.14);
  b.box(0.24, 0.16, 0.84, PALETTE.timberMid, hx, 3.54, hz - 0.04);
  b.box(0.05, 0.34, 0.18, PALETTE.iron, hx - 0.11, 3.56, hz + 0.24);
  b.box(0.05, 0.34, 0.18, PALETTE.iron, hx + 0.11, 3.56, hz + 0.24);
  addCenteredCyl(b, 0.30, 0.30, 0.09, 10, PALETTE.iron, hx, 3.74, hz + 0.24, 0, 0, Math.PI / 2);
  addCenteredCyl(b, 0.10, 0.10, 0.15, 8, PALETTE.brass, hx, 3.74, hz + 0.24, 0, 0, Math.PI / 2);
  // Static upper hemp rope hanging from pulley (`y = 2.38..3.74`, seamlessly overlaps animated rope across full stroke!)
  b.cyl(0.038, 0.038, 1.36, 5, PALETTE.clothCream, hx, 2.38, hz + 0.28);

  const anim = new MeshComposer();
  const bucketPivot: readonly [number, number, number] = [hx, 1.62, hz + 0.28];
  // Lower rope (`local y = 0.08..1.58` -> world top `3.20`; stroke `[-0.189, +0.351]` stays in `[3.01, 3.55] <= 3.74`!)
  anim.cyl(0.036, 0.036, 1.50, 5, PALETTE.clothCream, 0, 0.08, 0);
  // Forged iron bail yoke + tapered iron-hooped cedar stave bucket brimming with wet ochre clay
  anim.box(0.58, 0.05, 0.06, PALETTE.iron, 0, 0.06, 0);
  anim.box(0.055, 0.22, 0.055, PALETTE.iron, -0.27, -0.12, 0);
  anim.box(0.055, 0.22, 0.055, PALETTE.iron, 0.27, -0.12, 0);
  anim.cyl(0.32, 0.24, 0.45, 8, PALETTE.timberMid, 0, -0.46, 0);
  anim.cyl(0.335, 0.335, 0.055, 8, PALETTE.iron, 0, -0.16, 0);
  anim.cyl(0.275, 0.275, 0.05, 8, PALETTE.iron, 0, -0.37, 0);
  anim.dodeca(0.24, ACCENT.clayOchreWarm, 0, 0.01, 0, 1.0, 0.62, 1.0);

  // Freshly dug alluvial clay heaps in the pit
  b.cyl(0.46, 0.84, 0.32, 7, ACCENT.clayOchreWarm, -1.08, 0.08, -0.40);
  b.cone(0.50, 0.28, 6, ACCENT.claySiltDark, -1.06, 0.38, -0.38);

  // East Terrace: Open-Timber Raw-Clay Drying Shed with knee braces, purlins & raw clay loaf rack!
  const dx = 2.48;
  const dz = -1.62;
  b.box(1.48, 0.08, 2.24, ACCENT.stonePaver, dx, 0.78, dz);
  for (const px of [-0.56, 0.56]) {
    for (const pz of [-0.94, 0.94]) {
      b.box(0.11, 1.32, 0.11, PALETTE.timberDark, dx + px, 0.82, dz + pz);
      addKneeBrace(b, dx + px, 2.08, dz + pz, -Math.sign(px), 0, 0.22, 0.06);
      addKneeBrace(b, dx + px, 2.08, dz + pz, 0, -Math.sign(pz), 0.24, 0.06);
    }
  }
  b.box(0.10, 0.09, 2.06, PALETTE.timberMid, dx - 0.56, 2.06, dz);
  b.box(0.10, 0.09, 2.06, PALETTE.timberMid, dx + 0.56, 2.06, dz);
  r.gableRoof(2.26, 0.58, 1.54, PALETTE.whiteRoofBase, dx, 2.12, dz, Math.PI / 2);
  b.box(0.10, 0.08, 2.30, PALETTE.timberDark, dx, 2.68, dz);
  addRawClayLoafRack(b, dx, 0.86, dz, Math.PI / 2);

  // Dry Limestone Loading Apron along South edge cleanly separating fired brick pallets from pit mud!
  b.box(5.85, 0.10, 1.48, ACCENT.stonePaver, 0.0, 0.08, 2.58);
  b.box(5.95, 0.06, 0.10, PALETTE.stoneLight, 0.0, 0.14, 1.85);
  addBrickPallet(b, -2.05, 0.18, 2.60, 3, 0.04);
  addBrickPallet(b, 2.05, 0.18, 2.60, 3, -0.05);
  addWheelbarrow(b, -0.18, 0.18, 2.55, -0.32, ACCENT.clayOchreWarm);
  addWheelbarrow(b, 0.88, 0.08, 1.48, 0.45, ACCENT.claySiltDark);

  return {
    id: "clayPitL2",
    body: b.build(),
    roof: r.build(),
    animated: {
      geometry: anim.build(),
      pivot: bucketPivot,
      mode: "bobY",
    },
    bounds: { width: 7.2, depth: 7.2, height: 4.4 },
  };
}

function buildClayPitL3(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  // Grand Mesopotamian Alluvial Clay Excavation Yard (warm raw alluvial loam — ZERO dark red brick floor!)
  b.box(7.3, 0.08, 7.3, ACCENT.clayAlluvial, 0, 0, 0);

  // Natural recessed seepage lagoon at pit bottom (`0.08u` clearance above silt bed!)
  b.cyl(1.36, 1.54, 0.03, 10, ACCENT.claySiltDark, -1.08, 0.08, 0.46);
  b.cyl(1.10, 1.20, 0.08, 10, ACCENT.turquoiseWater, -1.08, 0.11, 0.46);
  b.box(0.82, 0.07, 0.34, PALETTE.timberMid, -0.05, 0.09, 0.56, 0.12);
  for (const [rx, rz, rh] of [[-2.14, 0.72, 0.38], [-1.96, 1.06, 0.32], [-0.42, 1.48, 0.34]] as const) {
    b.cone(0.065, rh, 4, PALETTE.flaxStem, rx, 0.09, rz, rx * 2.1);
  }

  // 3-Tier Terraced Alluvial Clay Cutaway Banks & Masonry-Shored Retaining Walls (North & West)
  b.box(6.92, 0.38, 1.84, ACCENT.clayOchreWarm, 0, 0.08, -2.64);
  b.box(1.82, 0.38, 5.65, ACCENT.clayOchreWarm, -2.72, 0.08, -0.35);
  b.box(6.96, 0.40, 1.24, ACCENT.claySand, 0, 0.46, -2.94);
  b.box(1.24, 0.40, 5.05, ACCENT.claySand, -3.00, 0.46, -0.60);
  // Rough-dressed limestone retaining walls crowning the upper rim + stepped stone shoring buttresses
  addDryStoneWall(b, -3.48, -3.48, 3.48, -3.48, 0.86, 0.38, 0.26);
  addDryStoneWall(b, -3.48, -3.48, -3.48, 1.90, 0.86, 0.38, 0.26);
  for (const lx of [-2.42, -0.82, 0.76]) {
    b.box(0.38, 1.18, 0.38, PALETTE.stoneLight, lx, 0.08, -1.94);
    b.box(0.44, 0.09, 0.44, ACCENT.travertine, lx, 1.24, -1.94);
  }
  for (const lz of [-1.22, 0.18, 1.56]) {
    b.box(0.38, 1.12, 0.38, PALETTE.stoneLight, -1.96, 0.08, lz);
    b.box(0.44, 0.09, 0.44, ACCENT.travertine, -1.96, 1.18, lz);
  }
  // Cedar shoring plank lagging tucked between stone buttresses
  b.box(0.08, 0.22, 2.70, PALETTE.timberMid, -1.92, 0.22, 0.18);
  b.box(0.08, 0.20, 2.70, PALETTE.timberMid, -1.92, 0.56, 0.18);

  // Wooden plank access ramp descending into quarry floor with cedar foot-cleats & sloped handrail!
  addWedge(b, 1.10, 0.80, 2.40, PALETTE.timberLight, -0.32, 0.08, -1.04, Math.PI);
  for (let i = 0; i < 5; i++) {
    const lz = -0.06 - i * 0.48;
    const ly = 0.17 + i * 0.155;
    b.box(1.14, 0.05, 0.09, PALETTE.timberDark, -0.32, ly, lz);
  }
  for (let i = 0; i < 3; i++) {
    const lz = -0.02 - i * 0.96;
    const ly = 0.14 + i * 0.31;
    b.box(0.085, 0.58, 0.085, PALETTE.timberDark, 0.24, ly, lz);
  }
  addCenteredBox(b, 0.075, 0.075, 2.18, PALETTE.timberMid, 0.24, 1.02, -0.98, 0.312, 0, 0);

  // HEAVY CEDAR PITHEAD DERRICK HOIST CRANE with X-braces, windlass drum & spoked iron pulley!
  const hx = -1.24;
  const hz = -1.80;
  for (const sx of [-1.14, 1.14]) {
    b.box(0.40, 0.22, 0.40, PALETTE.stoneLight, hx + sx, 0.84, hz - 0.02);
    b.box(0.36, 0.22, 0.36, PALETTE.stoneMid, hx + sx, 0.84, hz - 0.94);
  }
  addCenteredBox(b, 0.18, 3.32, 0.18, PALETTE.timberDark, hx - 0.94, 2.54, hz - 0.02, 0, 0, -0.25);
  addCenteredBox(b, 0.18, 3.32, 0.18, PALETTE.timberDark, hx + 0.94, 2.54, hz - 0.02, 0, 0, 0.25);
  addCenteredBox(b, 0.15, 3.12, 0.15, PALETTE.timberMid, hx - 0.94, 2.44, hz - 0.88, 0.23, 0, -0.23);
  addCenteredBox(b, 0.15, 3.12, 0.15, PALETTE.timberMid, hx + 0.94, 2.44, hz - 0.88, 0.23, 0, 0.23);
  // Collar tie-beam + diagonal cross-braces
  b.box(2.02, 0.13, 0.13, PALETTE.timberMid, hx, 2.56, hz - 0.02);
  addCenteredBox(b, 0.09, 1.38, 0.09, PALETTE.timberLight, hx - 0.44, 3.24, hz - 0.02, 0, 0, -0.46);
  addCenteredBox(b, 0.09, 1.38, 0.09, PALETTE.timberLight, hx + 0.44, 3.24, hz - 0.02, 0, 0, 0.46);
  // Heavy mortised crown beam + iron cheek brackets + spoked iron pulley (`y = 4.24`)
  b.box(1.88, 0.22, 0.28, PALETTE.timberDark, hx, 3.98, hz - 0.06);
  b.box(0.28, 0.19, 0.98, PALETTE.timberMid, hx, 4.00, hz + 0.06);
  b.box(0.06, 0.40, 0.20, PALETTE.iron, hx - 0.13, 4.02, hz + 0.36);
  b.box(0.06, 0.40, 0.20, PALETTE.iron, hx + 0.13, 4.02, hz + 0.36);
  addCenteredCyl(b, 0.36, 0.36, 0.11, 10, PALETTE.iron, hx, 4.24, hz + 0.36, 0, 0, Math.PI / 2);
  addCenteredCyl(b, 0.12, 0.12, 0.18, 8, PALETTE.brass, hx, 4.24, hz + 0.36, 0, 0, Math.PI / 2);
  // Windlass winch drum + coiled hemp rope + iron crank at pit edge
  addCenteredCyl(b, 0.22, 0.22, 1.24, 8, PALETTE.timberLight, hx, 1.88, hz - 0.84, 0, 0, Math.PI / 2);
  addCenteredCyl(b, 0.245, 0.245, 0.52, 8, PALETTE.clothCream, hx, 1.88, hz - 0.84, 0, 0, Math.PI / 2);
  b.box(0.08, 0.34, 0.06, PALETTE.iron, hx + 0.72, 1.82, hz - 0.84);
  // Static upper rope (`y = 2.60..4.24`, overlaps animated rope cleanly across entire 4-phase hoist cycle!)
  b.cyl(0.042, 0.042, 1.64, 5, PALETTE.clothCream, hx, 2.60, hz + 0.36);

  const anim = new MeshComposer();
  const bucketPivot: readonly [number, number, number] = [hx, 1.72, hz + 0.36];
  // Lower rope (`local y = 0.10..1.88` -> world top `3.60`; stroke `[-0.189, +0.351]` stays in `[3.41, 3.95] <= 4.24`!)
  anim.cyl(0.040, 0.040, 1.78, 5, PALETTE.clothCream, 0, 0.10, 0);
  anim.box(0.66, 0.055, 0.07, PALETTE.iron, 0, 0.08, 0);
  anim.box(0.06, 0.25, 0.06, PALETTE.iron, -0.31, -0.13, 0);
  anim.box(0.06, 0.25, 0.06, PALETTE.iron, 0.31, -0.13, 0);
  anim.cyl(0.36, 0.28, 0.48, 8, PALETTE.timberMid, 0, -0.48, 0);
  anim.cyl(0.38, 0.38, 0.065, 8, PALETTE.iron, 0, -0.18, 0);
  anim.cyl(0.31, 0.31, 0.055, 8, PALETTE.iron, 0, -0.40, 0);
  anim.dodeca(0.28, ACCENT.clayOchreWarm, 0, 0.02, 0, 1.0, 0.62, 1.0);

  // East Dressed-Stone Terrace: Open-Timber Clay-Washing & Raw-Clay Drying Shed with knee braces & purlins!
  const sx = 2.08;
  const sz = -1.52;
  b.plinth(2.76, 2.56, 0.30, PALETTE.stoneLight, sx, 0.08, sz);
  for (const px of [-1.14, 0, 1.14]) {
    for (const pz of [-1.02, 1.02]) {
      b.box(0.15, 1.78, 0.15, PALETTE.timberDark, sx + px, 0.38, sz + pz);
      if (px !== 0) {
        addKneeBrace(b, sx + px, 2.08, sz + pz, -Math.sign(px), 0, 0.26, 0.07);
        addKneeBrace(b, sx + px, 2.08, sz + pz, 0, -Math.sign(pz), 0.24, 0.07);
      }
    }
  }
  // Eaves tie-beams & half-timbered plaster back windbreak wall
  b.box(2.50, 0.11, 0.12, PALETTE.timberMid, sx, 2.06, sz + 1.02);
  b.box(2.50, 0.11, 0.12, PALETTE.timberMid, sx, 2.06, sz - 1.02);
  b.box(2.44, 1.56, 0.16, PALETTE.plasterWarm, sx, 0.38, sz - 1.04);
  b.box(2.48, 0.10, 0.20, PALETTE.timberDark, sx, 1.14, sz - 1.04);
  // Two-chamber recessed clay-washing basin (ochre clay slip + clean turquoise rinse water, >= 0.08u clearance!)
  b.box(1.52, 0.24, 0.88, PALETTE.stoneDark, sx - 0.28, 0.38, sz + 0.16);
  b.box(1.52, 0.16, 0.12, PALETTE.stoneMid, sx - 0.28, 0.62, sz + 0.16 - 0.38);
  b.box(1.52, 0.16, 0.12, PALETTE.stoneMid, sx - 0.28, 0.62, sz + 0.16 + 0.38);
  b.box(0.12, 0.16, 0.64, PALETTE.stoneMid, sx - 0.98, 0.62, sz + 0.16);
  b.box(0.12, 0.16, 0.64, PALETTE.stoneMid, sx + 0.42, 0.62, sz + 0.16);
  b.box(0.08, 0.16, 0.64, PALETTE.stoneMid, sx - 0.28, 0.62, sz + 0.16);
  b.box(0.58, 0.09, 0.60, ACCENT.clayOchreWarm, sx - 0.62, 0.64, sz + 0.16);
  b.box(0.58, 0.09, 0.60, ACCENT.turquoiseWater, sx + 0.06, 0.64, sz + 0.16);
  addRawClayLoafRack(b, sx + 0.32, 0.38, sz - 0.64, 0);
  r.gableRoof(3.06, 0.98, 2.86, PALETTE.whiteRoofBase, sx, 2.14, sz);
  b.box(3.12, 0.10, 0.12, PALETTE.timberDark, sx, 3.10, sz);

  // Foreground Pit Floor: dug ochre clay heap + wheelbarrows; South-East Dry Stone Apron: 3 fired brick pallets!
  b.cyl(0.42, 0.78, 0.32, 7, ACCENT.clayOchreWarm, -1.52, 0.08, 1.72);
  b.cone(0.46, 0.26, 6, ACCENT.claySiltDark, -1.50, 0.38, 1.70);
  addWheelbarrow(b, -1.78, 0.08, 2.88, 0.42, ACCENT.clayOchreWarm);

  b.box(3.86, 0.10, 2.52, ACCENT.stonePaver, 1.46, 0.08, 2.02);
  b.box(3.92, 0.06, 0.10, PALETTE.stoneLight, 1.46, 0.14, 0.78);
  b.box(0.10, 0.06, 2.54, PALETTE.stoneLight, -0.46, 0.14, 2.02);
  addBrickPallet(b, 2.15, 0.18, 1.38, 3, 0);
  addBrickPallet(b, 2.15, 0.18, 2.54, 4, 0);
  addBrickPallet(b, 0.56, 0.18, 2.54, 3, 0.05);
  addWheelbarrow(b, 0.56, 0.18, 1.35, -0.58, ACCENT.claySiltDark);

  return {
    id: "clayPitL3",
    body: b.build(),
    roof: r.build(),
    animated: {
      geometry: anim.build(),
      pivot: bucketPivot,
      mode: "bobY",
    },
    bounds: { width: 7.6, depth: 7.6, height: 5.2 },
  };
}

function buildWoodlotL1(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  // Earthy forest floor + grassy clearing pad
  b.box(6.5, 0.08, 6.5, PALETTE.soilDark, 0, 0, 0);
  b.box(4.2, 0.05, 3.6, ACCENT.grassBase, -0.95, 0.06, -1.15);

  // Sculpted Timber Grove (2 cypresses + 2 multi-lobe broadleaf oaks)
  addCypressTree(b, -2.45, 0.08, -2.35, 0.84);
  addBroadleafTree(b, -0.95, 0.08, -1.95, 0.82);
  addBroadleafTree(b, -2.15, 0.08, 0.45, 0.78);
  addCypressTree(b, 1.35, 0.08, -2.45, 0.80);

  // 2 Freshly Cut Tree Stumps with pale wood-end rings
  for (const [sx, sz] of [[-0.45, 0.85], [-1.55, 2.15]] as const) {
    b.cyl(0.28, 0.38, 0.36, 7, PALETTE.timberDark, sx, 0.08, sz);
    b.cyl(0.25, 0.25, 0.04, 7, ACCENT.woodCutEnd, sx, 0.43, sz);
  }

  // Rustic Open Log-Splitting Shelter (East clearing) with mortised knee braces & eaves tie-beams
  for (const px of [-0.78, 0.78]) {
    for (const pz of [-0.62, 0.62]) {
      b.box(0.12, 1.38, 0.12, PALETTE.timberDark, 1.85 + px, 0.08, -0.45 + pz);
      addKneeBrace(b, 1.85 + px, 1.40, -0.45 + pz, -Math.sign(px), 0, 0.22, 0.06);
      addKneeBrace(b, 1.85 + px, 1.40, -0.45 + pz, 0, -Math.sign(pz), 0.20, 0.06);
    }
  }
  b.box(1.74, 0.09, 0.10, PALETTE.timberMid, 1.85, 1.38, -1.07);
  b.box(1.74, 0.09, 0.10, PALETTE.timberMid, 1.85, 1.38, 0.17);
  r.gableRoof(2.05, 0.64, 1.72, PALETTE.whiteRoofBase, 1.85, 1.44, -0.45);
  b.box(2.08, 0.08, 0.09, PALETTE.timberDark, 1.85, 2.06, -0.45);
  // Low rustic dry-stone corner wall edging the SE log yard
  addDryStoneWall(b, 0.22, 3.05, 3.05, 3.05, 0.06, 0.30, 0.20);
  addDryStoneWall(b, 3.05, 3.05, 3.05, 0.85, 0.06, 0.30, 0.20);
  // Chopping stump inside shelter
  b.cyl(0.24, 0.28, 0.44, 6, PALETTE.timberMid, 1.85, 0.08, -0.45);
  b.cyl(0.21, 0.21, 0.04, 6, ACCENT.woodCutEnd, 1.85, 0.51, -0.45);

  // Neatly stacked cut timber log pile with pale wood-end rings!
  const lx = 1.45;
  const lz = 1.78;
  for (const sx of [-0.92, 0.92]) {
    b.box(0.09, 0.72, 0.09, PALETTE.timberMid, lx + sx, 0.08, lz - 0.54);
    b.box(0.09, 0.72, 0.09, PALETTE.timberMid, lx + sx, 0.08, lz + 0.54);
  }
  addCutLog(b, 0.17, 1.95, lx, 0.08, lz - 0.34);
  addCutLog(b, 0.17, 1.95, lx, 0.08, lz);
  addCutLog(b, 0.17, 1.95, lx, 0.08, lz + 0.34);
  addCutLog(b, 0.17, 1.95, lx, 0.37, lz - 0.17);
  addCutLog(b, 0.17, 1.95, lx, 0.37, lz + 0.17);
  addCutLog(b, 0.16, 1.92, lx, 0.66, lz);

  return {
    id: "woodlotL1",
    body: b.build(),
    roof: r.build(),
    bounds: { width: 6.8, depth: 6.8, height: 4.8 },
  };
}

function buildWoodlotL2(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  // Forest floor + sawdust clearing
  b.box(6.9, 0.08, 6.9, PALETTE.soilDark, 0, 0, 0);
  b.box(4.6, 0.05, 4.2, ACCENT.grassBase, -1.05, 0.06, -1.15);

  // Managed timber grove (2 cypresses + 3 broadleaf trees)
  addCypressTree(b, -2.65, 0.08, -2.55, 0.90);
  addBroadleafTree(b, -1.25, 0.08, -2.10, 0.85);
  addBroadleafTree(b, -2.35, 0.08, -0.15, 0.80);
  addCypressTree(b, -2.65, 0.08, 1.85, 0.82);
  addBroadleafTree(b, 1.85, 0.08, -2.35, 0.78);

  // Cut tree stumps
  for (const [sx, sz] of [[-1.15, 1.15], [-0.85, 2.35]] as const) {
    b.cyl(0.28, 0.38, 0.38, 7, PALETTE.timberDark, sx, 0.08, sz);
    b.cyl(0.25, 0.25, 0.04, 7, ACCENT.woodCutEnd, sx, 0.45, sz);
  }

  // Open Timber Sawmill Cabin (East-Center) with mortised knee braces, purlins & lumber saw-trestle
  const mx = 1.48;
  const mz = -0.35;
  addDryStoneWall(b, 0.25, -3.28, 3.28, -3.28, 0.06, 0.36, 0.22);
  b.plinth(2.95, 2.35, 0.20, PALETTE.stoneMid, mx, 0.06, mz);
  for (const px of [-1.28, 0, 1.28]) {
    for (const pz of [-0.95, 0.95]) {
      b.box(0.15, 1.72, 0.15, PALETTE.timberDark, mx + px, 0.26, mz + pz);
      if (px !== 0) {
        addKneeBrace(b, mx + px, 1.92, mz + pz, -Math.sign(px), 0, 0.26, 0.065);
        addKneeBrace(b, mx + px, 1.92, mz + pz, 0, -Math.sign(pz), 0.24, 0.065);
      }
    }
  }
  b.box(2.74, 0.10, 0.12, PALETTE.timberMid, mx, 1.90, mz + 0.95);
  b.box(2.74, 0.10, 0.12, PALETTE.timberMid, mx, 1.90, mz - 0.95);
  b.box(2.72, 1.48, 0.18, PALETTE.timberMid, mx, 0.26, mz - 0.98); // closed back wall
  b.box(2.76, 0.10, 0.22, PALETTE.timberDark, mx, 1.02, mz - 0.98); // mid horizontal timber brace rail
  // Saw-trestle workbench + half-sawn pale timber beam
  b.box(1.95, 0.56, 0.42, PALETTE.timberDark, mx, 0.26, mz + 0.10);
  b.box(2.35, 0.24, 0.30, ACCENT.woodCutEnd, mx, 0.82, mz + 0.10);
  b.box(0.05, 0.65, 0.22, PALETTE.iron, mx + 0.15, 0.74, mz + 0.10); // saw blade
  r.gableRoof(3.25, 0.96, 2.65, PALETTE.whiteRoofBase, mx, 1.96, mz);
  b.box(3.30, 0.09, 0.11, PALETTE.timberDark, mx, 2.90, mz);

  // Large staked cut timber log pile + sawn plank pallet
  const lx = 1.55;
  const lz = 2.05;
  for (const sx of [-1.05, 1.05]) {
    b.box(0.10, 0.85, 0.10, PALETTE.timberDark, lx + sx, 0.08, lz - 0.60);
    b.box(0.10, 0.85, 0.10, PALETTE.timberDark, lx + sx, 0.08, lz + 0.60);
  }
  for (let row = 0; row < 3; row++) {
    const count = 4 - row;
    for (let i = 0; i < count; i++) {
      const zOff = (i - (count - 1) / 2) * 0.34;
      addCutLog(b, 0.17, 2.20, lx, 0.08 + row * 0.29, lz + zOff);
    }
  }
  // Stacked sawn lumber planks
  for (let i = 0; i < 4; i++) {
    b.box(1.45, 0.09, 0.62, i % 2 === 0 ? PALETTE.timberLight : ACCENT.woodCutEnd, -0.52, 0.08 + i * 0.11, 2.48, 0.08);
  }

  return {
    id: "woodlotL2",
    body: b.build(),
    roof: r.build(),
    bounds: { width: 7.2, depth: 7.2, height: 5.2 },
  };
}

function buildWoodlotL3(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  // Grand Logging Camp ground
  b.box(7.3, 0.08, 7.3, PALETTE.soilDark, 0, 0, 0);
  b.box(5.0, 0.05, 3.8, ACCENT.grassBase, -1.0, 0.06, -1.65);

  // Dense lush backdrop trees (3 cypresses + 3 broadleaf oaks) + cut stumps
  addCypressTree(b, -2.92, 0.08, -2.85, 0.94);
  addBroadleafTree(b, -1.48, 0.08, -2.25, 0.84);
  addCypressTree(b, 0.25, 0.08, -2.88, 0.90);
  addBroadleafTree(b, 2.02, 0.08, -2.25, 0.82);
  addBroadleafTree(b, -2.32, 0.08, -0.35, 0.78);
  addCypressTree(b, -2.92, 0.08, 1.45, 0.85);
  for (const [sx, sz] of [[-1.65, 1.05], [-2.25, 2.55]] as const) {
    b.cyl(0.28, 0.38, 0.38, 7, PALETTE.timberDark, sx, 0.08, sz);
    b.cyl(0.24, 0.24, 0.04, 7, ACCENT.woodCutEnd, sx, 0.45, sz);
  }

  // Full Timber Sawmill Hall (East) with mortised knee braces, eaves tie-beams & rustic East dry-stone wall
  const mx = 1.68;
  const mz = -0.35;
  addDryStoneWall(b, 3.46, -3.38, 3.46, 0.88, 0.06, 0.38, 0.22);
  b.plinth(3.15, 2.45, 0.24, PALETTE.stoneLight, mx, 0.06, mz);
  for (const px of [-1.36, 0, 1.36]) {
    for (const pz of [-1.02, 1.02]) {
      b.box(0.16, 1.92, 0.16, PALETTE.timberDark, mx + px, 0.30, mz + pz);
      if (px !== 0) {
        addKneeBrace(b, mx + px, 2.16, mz + pz, -Math.sign(px), 0, 0.28, 0.07);
        addKneeBrace(b, mx + px, 2.16, mz + pz, 0, -Math.sign(pz), 0.24, 0.07);
      }
    }
  }
  b.box(2.92, 0.11, 0.12, PALETTE.timberMid, mx, 2.14, mz + 1.02);
  b.box(2.92, 0.11, 0.12, PALETTE.timberMid, mx, 2.14, mz - 1.02);
  b.box(2.90, 1.72, 0.20, PALETTE.plasterWarm, mx, 0.30, mz - 1.04);
  b.box(2.94, 0.10, 0.24, PALETTE.timberDark, mx, 1.16, mz - 1.04);
  b.box(2.15, 0.56, 0.48, PALETTE.timberDark, mx, 0.30, mz + 0.12);
  b.box(2.55, 0.28, 0.34, ACCENT.woodCutEnd, mx, 0.86, mz + 0.12);
  b.box(0.06, 0.72, 0.24, PALETTE.iron, mx + 0.18, 0.78, mz + 0.12);
  r.gableRoof(3.48, 1.08, 2.82, PALETTE.whiteRoofBase, mx, 2.20, mz);
  b.box(3.52, 0.10, 0.12, PALETTE.timberDark, mx, 3.26, mz);

  // Small Timber Storage Barn (Center-West) with framed doorway lintel & eaves purlins
  b.plinth(1.85, 1.75, 0.18, PALETTE.stoneMid, -1.05, 0.06, -0.35);
  addTimberFramedWall(b, 1.62, 1.35, 1.52, PALETTE.timberLight, PALETTE.timberDark, -1.05, 0.24, -0.35);
  b.box(0.68, 0.92, 0.10, PALETTE.windowDark, -1.05, 0.24, 0.42);
  b.box(0.84, 0.08, 0.12, PALETTE.timberDark, -1.05, 1.14, 0.43);
  b.box(0.08, 0.92, 0.11, PALETTE.timberDark, -1.42, 0.24, 0.43);
  b.box(0.08, 0.92, 0.11, PALETTE.timberDark, -0.68, 0.24, 0.43);
  r.gableRoof(1.92, 0.72, 1.78, PALETTE.whiteRoofBase, -1.05, 1.59, -0.35);
  b.box(1.96, 0.08, 0.10, PALETTE.timberDark, -1.05, 2.29, -0.35);

  // Wooden Jib Log-Crane: stone counterweight base + travertine cap + timber king-post in `body`,
  // swiveling diagonal jib boom + iron pulley + hanging round timber log in `animated` (`swayY`)!
  const cx = -0.45;
  const cz = 1.18;
  b.box(0.88, 0.42, 0.88, PALETTE.stoneDark, cx, 0.08, cz);
  b.box(0.94, 0.08, 0.94, ACCENT.travertine, cx, 0.46, cz);
  b.box(0.24, 3.45, 0.24, PALETTE.timberDark, cx, 0.48, cz);
  b.cyl(0.22, 0.22, 0.16, 6, PALETTE.iron, cx, 3.85, cz);

  const anim = new MeshComposer();
  const cranePivot: readonly [number, number, number] = [cx, 3.18, cz];
  // Swiveling iron collar + diagonal boom + lower brace strut + pulley + hoisted cut log!
  anim.box(0.32, 0.42, 0.32, PALETTE.iron, 0, -0.22, 0);
  addCenteredBox(anim, 0.16, 2.25, 0.16, PALETTE.timberMid, 0.72, 0.18, 0, 0, 0, -0.94);
  addCenteredBox(anim, 0.12, 1.25, 0.12, PALETTE.timberLight, 0.38, -0.62, 0, 0, 0, -0.68);
  addCenteredCyl(anim, 0.18, 0.18, 0.08, 8, PALETTE.iron, 1.56, 0.84, 0, Math.PI / 2, 0, 0);
  anim.cyl(0.035, 0.035, 1.38, 5, PALETTE.clothCream, 1.56, -0.62, 0);
  addCutLog(anim, 0.17, 1.45, 1.56, -0.92, 0, Math.PI / 2);

  // Dual Stacked Cut Timber Log Yards in foreground!
  for (const [lx, lz] of [[-0.55, 2.55], [2.05, 2.25]] as const) {
    for (const sx of [-0.98, 0.98]) {
      b.box(0.09, 0.85, 0.09, PALETTE.timberDark, lx + sx, 0.08, lz - 0.54);
      b.box(0.09, 0.85, 0.09, PALETTE.timberDark, lx + sx, 0.08, lz + 0.54);
    }
    for (let row = 0; row < 3; row++) {
      const count = 3 - row;
      for (let i = 0; i < count; i++) {
        const zOff = (i - (count - 1) / 2) * 0.35;
        addCutLog(b, 0.17, 2.05, lx, 0.08 + row * 0.29, lz + zOff);
      }
    }
  }

  return {
    id: "woodlotL3",
    body: b.build(),
    roof: r.build(),
    animated: {
      geometry: anim.build(),
      pivot: cranePivot,
      mode: "swayY",
    },
    bounds: { width: 7.6, depth: 7.6, height: 5.6 },
  };
}

// ================================================================================
// 2. SETTLEMENT CORE (8 Assets: Castle, Harbor, 6 Civic Monuments)
// ================================================================================

/**
 * Early-Era Sunlit Sovereign Settlement Castle (`castle` / `ERIDU CITADEL · L1`, `14.0 × 14.0 × 11.6`, `animated: swayY`):
 * Authentic Mesopotamian-Mediterranean ancestor of `castleL3..L10`:
 *   - Warm dressed sandstone (`0xd8c39d`) curtain bastions & corner towers with carved `PALETTE.stoneLight` quoins,
 *     rhythmic Sumerian buttresses, inlaid Babylonian royal-lapis cornice friezes & burnished-brass cresting.
 *   - Carved travertine Roman-arched South Gatehouse & bronze-studded twin gates.
 *   - Two-story sunlit Sovereign Keep with 360° travertine-framed dark mullioned windows, royal-lapis frieze,
 *     terracotta hipped roof (`roof`), ribbed terracotta corner spires, and fluttering animated standard (`swayY`).
 *   - Living courtyard with paired travertine olive-and-cypress garden planters, timber stables & supply yard.
 */
function buildCastle(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();
  const sandstoneWall = 0xd8c39d;

  // Compact staggered dark mullioned window helper (ZERO daytime neon yellow, ZERO Z-fighting!)
  const addCastleWindowL1 = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    facing: "+z" | "-z" | "+x" | "-x",
    mullion = true,
    frameHex: number = ACCENT.travertine,
  ) => {
    const ry = facing === "+z" ? 0 : facing === "-z" ? Math.PI : facing === "+x" ? Math.PI * 0.5 : -Math.PI * 0.5;
    const cos = Math.cos(ry);
    const sin = Math.sin(ry);
    const put = (bw: number, bh: number, bd: number, col: number, ly: number, lz: number) => {
      b.box(bw, bh, bd, col, x + lz * sin, y + ly, z + lz * cos, ry);
    };
    put(w + 0.18, h + 0.18, 0.08, frameHex, -0.08, 0.02);
    put(w, h, 0.08, PALETTE.windowDark, 0, 0.052);
    if (mullion) {
      put(0.055, h - 0.04, 0.06, PALETTE.brass, 0.02, 0.084);
    }
  };

  // Sculpted botanical hanging-garden planter helper (zero flat green boxes!)
  const addL1GardenBed = (w: number, d: number, x: number, y: number, z: number, bright = false) => {
    addSculptedHedgeRow(b, x, y, z, w, d, 0.38, { bright, maxTufts: 3 });
  };

  // 1. Stepped Dressed-Limestone Acropolis Plinth + Warm Travertine Courtyard + Ceremonial South Stairs (+Z)
  b.plinth(13.6, 13.6, 0.34, PALETTE.stoneDark, 0, 0, 0);
  b.box(13.0, 0.22, 13.0, PALETTE.stoneMid, 0, 0.34, 0);
  b.box(12.2, 0.08, 12.2, ACCENT.travertine, 0, 0.52, 0);
  // Central processional stone runner from South Gate straight to Keep portal (+0.02u proud of courtyard!)
  b.box(2.10, 0.04, 5.10, ACCENT.stonePaver, 0, 0.58, 2.75);
  // Wide 3-step ceremonial front approach stairs (strictly maxZ = 6.96 <= 7.00!)
  b.box(3.55, 0.20, 0.72, PALETTE.stoneLight, 0, 0, 6.60);
  b.box(3.15, 0.38, 0.48, PALETTE.plasterWarm, 0, 0, 6.42);
  b.box(2.75, 0.55, 0.34, PALETTE.plasterCream, 0, 0, 6.24);
  for (const sx of [-1.76, 1.76]) {
    b.box(0.26, 0.54, 0.86, PALETTE.stoneLight, sx, 0, 6.50);
    b.box(0.30, 0.08, 0.90, PALETTE.brass, sx, 0.54, 6.50);
  }

  const wallY = 0.56;
  const wallH = 2.86;
  const wallR = 5.45;
  const topY = wallY + wallH; // 3.42

  // 2. Sunlit Dressed-Sandstone Outer Curtain Bastion Walls + Rhythmic Buttresses + Inlaid Royal-Lapis Frieze!
  b.box(9.6, wallH, 0.94, sandstoneWall, 0, wallY, -wallR);
  b.box(0.94, wallH, 9.6, sandstoneWall, -wallR, wallY, 0);
  b.box(0.94, wallH, 9.6, sandstoneWall, wallR, wallY, 0);
  b.box(3.15, wallH, 0.94, sandstoneWall, -3.55, wallY, wallR);
  b.box(3.15, wallH, 0.94, sandstoneWall, 3.55, wallY, wallR);

  // Rhythmic exterior Sumerian limestone buttress piers stopping cleanly beneath the royal-lapis frieze
  for (const p of [-2.6, 0, 2.6]) {
    b.box(0.42, wallH - 0.38, 0.24, PALETTE.stoneLight, p, wallY, -wallR - 0.52);
    b.box(0.24, wallH - 0.38, 0.42, PALETTE.stoneLight, -wallR - 0.52, wallY, p);
    b.box(0.24, wallH - 0.38, 0.42, PALETTE.stoneLight, wallR + 0.52, wallY, p);
  }
  for (const sx of [-3.55, 3.55]) {
    b.box(0.42, wallH - 0.38, 0.24, PALETTE.stoneLight, sx, wallY, wallR + 0.52);
  }

  // Refined Babylonian Inlaid Royal-Lapis Cornice Frieze (`0.36u`) + Cream Travertine & Burnished-Brass Cresting!
  b.box(9.66, 0.36, 1.04, ACCENT.lapisDeep, 0, topY - 0.36, -wallR);
  b.box(1.04, 0.36, 9.66, ACCENT.lapisDeep, -wallR, topY - 0.36, 0);
  b.box(1.04, 0.36, 9.66, ACCENT.lapisDeep, wallR, topY - 0.36, 0);
  b.box(3.22, 0.36, 1.04, ACCENT.lapisDeep, -3.55, topY - 0.36, wallR);
  b.box(3.22, 0.36, 1.04, ACCENT.lapisDeep, 3.55, topY - 0.36, wallR);

  b.box(9.72, 0.20, 1.18, PALETTE.plasterCream, 0, topY, -wallR);
  b.box(1.18, 0.20, 9.72, PALETTE.plasterCream, -wallR, topY, 0);
  b.box(1.18, 0.20, 9.72, PALETTE.plasterCream, wallR, topY, 0);
  b.box(3.26, 0.20, 1.18, PALETTE.plasterCream, -3.55, topY, wallR);
  b.box(3.26, 0.20, 1.18, PALETTE.plasterCream, 3.55, topY, wallR);

  b.box(9.78, 0.10, 1.24, PALETTE.brass, 0, topY + 0.20, -wallR);
  b.box(1.24, 0.10, 9.78, PALETTE.brass, -wallR, topY + 0.20, 0);
  b.box(1.24, 0.10, 9.78, PALETTE.brass, wallR, topY + 0.20, 0);
  b.box(3.32, 0.10, 1.24, PALETTE.brass, -3.55, topY + 0.20, wallR);
  b.box(3.32, 0.10, 1.24, PALETTE.brass, 3.55, topY + 0.20, wallR);

  // Dressed-limestone parapet merlons + lush early-era emerald hanging-garden planters tucked behind the battlements!
  for (let i = -3; i <= 3; i++) {
    const p = i * 1.25;
    b.box(0.58, 0.44, 0.30, PALETTE.plasterCream, p, topY + 0.30, -wallR - 0.42);
    b.box(0.30, 0.44, 0.58, PALETTE.plasterCream, -wallR - 0.42, topY + 0.30, p);
    b.box(0.30, 0.44, 0.58, PALETTE.plasterCream, wallR + 0.42, topY + 0.30, p);
  }
  for (const sx of [-4.05, -2.85, 2.85, 4.05]) {
    b.box(0.58, 0.44, 0.30, PALETTE.plasterCream, sx, topY + 0.30, wallR + 0.42);
  }
  for (const seg of [-2.25, 2.25]) {
    addL1GardenBed(2.45, 0.56, seg, topY + 0.28, -wallR + 0.16, seg > 0);
    addL1GardenBed(0.56, 2.45, -wallR + 0.16, topY + 0.28, seg, seg < 0);
    addL1GardenBed(0.56, 2.45, wallR - 0.16, topY + 0.28, seg, seg > 0);
  }
  for (const sx of [-3.48, 3.48]) {
    addL1GardenBed(2.05, 0.56, sx, topY + 0.28, wallR - 0.16, true);
  }

  // 3. Sunlit Sandstone, Travertine-Arched & Royal-Lapis-Frieze South Gatehouse (`z = +5.60`)
  for (const sx of [-1.45, 1.45]) {
    b.box(1.18, 3.82, 1.78, sandstoneWall, sx, wallY, wallR + 0.15);
    // Carved limestone outer corner quoins stopping cleanly below the continuous royal-lapis frieze
    for (const qx of [-0.52, 0.52]) {
      b.box(0.20, 3.44, 0.22, PALETTE.stoneLight, sx + qx, wallY, wallR + 0.96);
    }
    addCastleWindowL1(sx, wallY + 1.85, wallR + 1.04, 0.36, 0.84, "+z", false);
  }
  addRomanArch(b, 1.85, 1.35, 2.35, 1.56, ACCENT.travertine, 0, wallY + 1.40, wallR + 0.15, 0, 6);
  // Bronze-studded monumental oak twin gates + wrought-iron portcullis teeth
  b.box(1.85, 1.88, 0.22, PALETTE.timberDark, 0, wallY, wallR - 0.18);
  for (const gx of [-0.48, 0.48]) {
    for (const gy of [0.64, 1.30]) {
      b.box(0.16, 0.16, 0.28, ACCENT.brassBright, gx, wallY + gy, wallR - 0.16);
    }
  }
  for (const gx of [-0.62, -0.22, 0.22, 0.62]) {
    b.box(0.08, 0.62, 0.08, PALETTE.iron, gx, wallY + 1.52, wallR + 0.42);
  }
  // Continuous inlaid royal-lapis gatehouse entablature frieze cleanly beneath the cream cornice + brass crest!
  b.box(4.12, 0.36, 1.86, ACCENT.lapisDeep, 0, wallY + 3.46, wallR + 0.15);
  b.box(4.28, 0.24, 1.98, PALETTE.plasterCream, 0, wallY + 3.82, wallR + 0.15);
  b.box(4.34, 0.10, 2.04, ACCENT.brassBright, 0, wallY + 4.06, wallR + 0.15);
  for (const mx of [-1.72, -0.62, 0.62, 1.72]) {
    b.box(0.56, 0.46, 0.32, PALETTE.plasterCream, mx, wallY + 4.16, wallR + 0.94);
  }
  addL1GardenBed(1.12, 0.68, -1.45, wallY + 4.14, wallR - 0.02, true);
  addL1GardenBed(1.12, 0.68, 1.45, wallY + 4.14, wallR - 0.02, true);

  // 4. 4 Sunlit Sandstone & Travertine-Quoined Corner Bastion Towers with Brass-Ribbed Terracotta Spires!
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const tx = sx * 5.45;
      const tz = sz * 5.45;
      // Battered stone tower plinth (outer reach 5.45 + 1.28 = 6.73 <= 7.00)
      b.box(2.56, 1.16, 2.56, PALETTE.stoneDark, tx, wallY, tz);
      // Sunlit dressed-sandstone tower shaft + carved limestone corner quoins + brass mid-stringcourse + royal-lapis frieze!
      b.box(2.28, 4.30, 2.28, sandstoneWall, tx, wallY + 1.16, tz);
      for (const cx of [-1.08, 1.08]) {
        for (const cz of [-1.08, 1.08]) {
          b.box(0.26, 3.92, 0.26, PALETTE.stoneLight, tx + cx, wallY + 1.14, tz + cz);
        }
      }
      b.box(2.36, 0.11, 2.36, PALETTE.brass, tx, wallY + 2.46, tz);
      b.box(2.36, 0.38, 2.36, ACCENT.lapisDeep, tx, wallY + 5.08, tz);
      // Carved travertine-framed dark mullioned lancet windows on both outer tower faces!
      addCastleWindowL1(tx, wallY + 3.22, tz + sz * 1.14, 0.38, 1.08, sz > 0 ? "+z" : "-z", false);
      addCastleWindowL1(tx + sx * 1.14, wallY + 3.22, tz, 0.38, 1.08, sx > 0 ? "+x" : "-x", false);
      // Corbelled cream-travertine parapet crown + brass trim + corner merlons
      b.box(2.68, 0.28, 2.68, PALETTE.plasterCream, tx, wallY + 5.46, tz);
      b.box(2.74, 0.10, 2.74, ACCENT.brassBright, tx, wallY + 5.74, tz);
      for (const cx of [-1.12, 1.12]) {
        for (const cz of [-1.12, 1.12]) {
          b.box(0.44, 0.44, 0.44, PALETTE.plasterCream, tx + cx, wallY + 5.84, tz + cz);
        }
      }
      // Steep terracotta roof spire (`roof`) + 4 exact ridge-hugging angled brass hip ribs + gilded finial!
      r.cone(1.88, 2.55, 4, PALETTE.whiteRoofBase, tx, wallY + 5.82, tz, Math.PI / 4);
      const ribLen = Math.hypot(1.88, 2.55) * 0.97;
      const ribTilt = Math.atan2(1.88, 2.55);
      for (const ang of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
        const rx = Math.cos(ang + Math.PI / 4) * 0.95;
        const rz = Math.sin(ang + Math.PI / 4) * 0.95;
        addCenteredBox(b, 0.085, ribLen, 0.085, ACCENT.brassBright, tx + rx, wallY + 7.11, tz + rz, 0, -(ang + Math.PI / 4), ribTilt);
      }
      b.cyl(0.05, 0.08, 0.48, 6, ACCENT.brassBright, tx, wallY + 8.32, tz);
    }
  }

  // 5. Inner Elevated Two-Story Sunlit Sovereign Keep (`kz = -0.95`, 360° travertine-framed mullioned arches!)
  const kz = -0.95;
  b.plinth(5.85, 5.25, 0.56, PALETTE.stoneDark, 0, wallY, kz);
  b.box(5.55, 0.12, 4.95, PALETTE.stoneMid, 0, wallY + 0.56, kz);
  // Ceremonial Keep entry steps (+Z)
  b.box(2.14, 0.30, 0.58, PALETTE.stoneLight, 0, wallY, kz + 2.60);
  b.box(1.84, 0.62, 0.34, PALETTE.plasterWarm, 0, wallY, kz + 2.42);
  // Lower Keep story (`PALETTE.plasterWarm`) + mid-height travertine & brass belt cornice + upper story (`PALETTE.plasterCream`)
  b.box(5.18, 2.42, 4.58, PALETTE.plasterWarm, 0, wallY + 0.66, kz);
  b.box(5.44, 0.16, 4.84, ACCENT.travertine, 0, wallY + 3.04, kz);
  b.box(5.50, 0.08, 4.90, PALETTE.brass, 0, wallY + 3.20, kz);
  b.box(5.08, 3.22, 4.48, PALETTE.plasterCream, 0, wallY + 3.28, kz);
  // Carved limestone corner buttress quoins stopping cleanly beneath the Keep's inlaid royal-lapis frieze!
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.box(0.62, 5.44, 0.62, PALETTE.stoneLight, sx * 2.50, wallY + 0.66, kz + sz * 2.20);
    }
  }
  // Inlaid Babylonian royal-lapis frieze directly beneath the Keep parapet cornice
  b.box(5.22, 0.40, 4.62, ACCENT.lapisDeep, 0, wallY + 6.10, kz);
  // Grand Travertine-Arched Keep Entrance Portal (+Z) with bronze-studded dark oak double doors
  for (const sx of [-0.66, 0.66]) {
    b.box(0.24, 1.38, 0.24, ACCENT.travertine, sx, wallY + 0.66, kz + 2.34);
  }
  addRomanArch(b, 1.12, 0.56, 0.88, 0.26, ACCENT.travertine, 0, wallY + 1.98, kz + 2.34, 0, 6);
  b.box(1.12, 1.62, 0.16, PALETTE.timberDark, 0, wallY + 0.66, kz + 2.26);
  for (const gx of [-0.30, 0.30]) {
    b.box(0.12, 0.12, 0.20, ACCENT.brassBright, gx, wallY + 1.32, kz + 2.27);
  }
  // 360° Travertine-Framed Dark Mullioned Royal Windows (front +Z, rear -Z, and both flanks ±X!)
  for (const wx of [-1.36, 0, 1.36]) {
    addCastleWindowL1(wx, wallY + 4.24, kz + 2.24, 0.56, 1.12, "+z", true, PALETTE.stoneLight);
    addCastleWindowL1(wx, wallY + 4.24, kz - 2.24, 0.56, 1.12, "-z", true, PALETTE.stoneLight);
  }
  for (const wz of [-0.95, 0.95]) {
    addCastleWindowL1(-2.54, wallY + 4.24, kz + wz, 0.56, 1.12, "-x", true, PALETTE.stoneLight);
    addCastleWindowL1(2.54, wallY + 4.24, kz + wz, 0.56, 1.12, "+x", true, PALETTE.stoneLight);
  }
  // Keep machicolated cream-travertine parapet + brass rim + grand hipped terracotta Keep roof (`roof`)
  b.box(5.65, 0.34, 5.05, PALETTE.plasterCream, 0, wallY + 6.50, kz);
  b.box(5.74, 0.12, 5.14, ACCENT.brassBright, 0, wallY + 6.84, kz);
  r.hipRoof(5.45, 2.40, 4.85, 2.35, 1.65, PALETTE.whiteRoofBase, 0, wallY + 6.94, kz);
  b.box(2.48, 0.14, 0.16, ACCENT.brassBright, 0, wallY + 9.34, kz);

  // 4 Corner Royal Banner Standards seated cleanly on the Keep parapet corners + Central Animated Standard (`swayY`)!
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const bx = sx * 2.66;
      const bz = kz + sz * 2.36;
      b.cyl(0.05, 0.06, 2.30, 5, ACCENT.brassBright, bx, wallY + 6.94, bz);
      b.box(0.92, 0.54, 0.06, PALETTE.clothCrimson, bx + sx * 0.44, wallY + 8.58, bz);
      b.box(0.42, 0.42, 0.06, ACCENT.brassBright, bx + sx * 0.92, wallY + 8.64, bz);
    }
  }
  // Tall central brass Keep Spire Mast with fluttering crimson-and-gold double pennant in `animated`!
  b.cyl(0.06, 0.09, 1.38, 6, ACCENT.brassBright, 0, wallY + 9.38, kz);
  b.dodeca(0.14, ACCENT.brassBright, 0, wallY + 10.82, kz);
  const anim = new MeshComposer();
  const flagPivot: readonly [number, number, number] = [0, wallY + 9.95, kz];
  anim.box(1.18, 0.66, 0.07, PALETTE.clothCrimson, 0.64, 0.06, 0);
  anim.box(0.58, 0.50, 0.07, PALETTE.clothCrimson, 1.36, 0.14, 0.06, 0.14);
  anim.box(1.14, 0.12, 0.09, ACCENT.brassBright, 0.62, 0.34, 0);
  anim.box(0.18, 0.18, 0.09, ACCENT.brassBright, 0.54, 0.30, 0);

  // 6. Living Sunlit Courtyard: Paired Travertine Olive/Cypress Garden Planters, Timber Stables & Supply Yard!
  for (const sx of [-1.72, 1.72]) {
    // Low carved travertine courtyard planter framing the processional runner
    b.box(1.18, 0.28, 0.98, ACCENT.travertine, sx, wallY, 2.30);
    addL1GardenBed(0.96, 0.78, sx, wallY + 0.24, 2.30, sx > 0);
    // Refined multi-tier Mediterranean courtyard cypress sprouting cleanly inside each royal planter
    addCypressTree(b, sx, wallY + 0.26, 2.30, 0.40);
  }
  // SW Courtyard Stables Lean-To (warm timber-framed plaster wall + terracotta roof + golden haybale)
  b.box(2.25, 1.24, 1.48, PALETTE.plasterWarm, -3.45, wallY, 3.42);
  b.box(2.32, 0.12, 1.54, PALETTE.timberDark, -3.45, wallY + 1.14, 3.42);
  b.box(1.62, 0.90, 0.14, PALETTE.windowDark, -3.45, wallY, 2.68);
  r.gableRoof(2.50, 0.62, 1.76, PALETTE.whiteRoofBase, -3.45, wallY + 1.24, 3.42);
  addHaybale(b, 0.68, 0.40, 0.44, -2.02, wallY, 3.72, 0.2);

  // SE Courtyard Royal Commission Crate & Barrel Yard
  addCrate(b, 0.56, 2.82, wallY, 3.40, 0.15);
  addCrate(b, 0.52, 3.48, wallY, 3.48, -0.2);
  addCrate(b, 0.46, 3.12, wallY + 0.56, 3.44, 0.35);
  addBarrel(b, 0.25, 0.58, 3.92, wallY, 2.72);
  addSack(b, 0.24, 0.48, PALETTE.clothCream, 2.26, wallY, 3.68);

  return {
    id: "castle",
    body: b.build(),
    roof: r.build(),
    animated: {
      geometry: anim.build(),
      pivot: flagPivot,
      mode: "swayY",
    },
    bounds: { width: 14.0, depth: 14.0, height: 11.6 },
  };
}

function buildHarbor(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  // Eastern Dressed-Stone Seawall Quay Embankment (+X) with coping & stone landing steps
  b.box(4.65, 0.72, 7.6, PALETTE.stoneMid, 2.58, 0, 0);
  b.box(4.76, 0.14, 7.72, PALETTE.stoneLight, 2.58, 0.66, 0);
  b.box(0.55, 0.38, 1.35, PALETTE.stoneDark, 0.22, 0, 2.85);

  // KayKit `building_docks`-inspired Individual-Plank Timber Wharf Decking jutting into River (-X)!
  // Heavy longitudinal timber stringer beams beneath the pier planks (stopping cleanly at seawall edge +0.20)
  for (const sz of [-3.15, -1.75, -0.35]) {
    b.box(4.92, 0.16, 0.22, PALETTE.timberDark, -2.24, 0.52, sz);
  }
  // Rhythmic transverse oak deck planks across the main pier (stopping cleanly before seawall edge +0.20!)
  for (let i = 0; i < 11; i++) {
    const px = -4.52 + i * 0.44;
    const shade = i % 3 === 0 ? PALETTE.timberLight : i % 3 === 1 ? PALETTE.timberMid : ACCENT.woodCutEnd;
    b.box(0.36, 0.12, 3.38 + (i % 2) * 0.08, shade, px, 0.68, -1.75);
  }
  // South quay apron boardwalk starting cleanly SOUTH of main pier (`z >= 0.20`) and flush at seawall edge (`x <= +0.20`, zero Z-fighting!)
  b.box(0.18, 0.16, 3.64, PALETTE.timberDark, -0.56, 0.52, 1.94);
  b.box(0.18, 0.16, 3.64, PALETTE.timberDark, 0.04, 0.52, 1.94);
  for (let i = 0; i < 8; i++) {
    const pz = 0.22 + i * 0.47;
    b.box(0.94 + (i % 2) * 0.04, 0.12, 0.38, i % 2 === 0 ? PALETTE.timberLight : PALETTE.timberMid, -0.26, 0.68, pz);
  }

  // Sturdy cylindrical timber pilings seated cleanly beneath the plank deck (`h = 0.68`, zero deck pokethrough!)
  for (const px of [-4.45, -3.05, -1.65, -0.35]) {
    for (const pz of [-3.22, -1.75, -0.28]) {
      b.cyl(0.15, 0.17, 0.68, 6, PALETTE.timberDark, px, 0, pz);
    }
  }
  for (const pz of [0.85, 2.25, 3.55]) {
    b.cyl(0.15, 0.17, 0.68, 6, PALETTE.timberDark, -0.58, 0, pz);
  }
  // Iron-capped mooring bollards with coiled hemp dock ropes!
  for (const [bx, bz] of [[-4.35, -0.32], [-2.55, -0.32], [-0.52, 1.15], [-0.52, 3.25]] as const) {
    b.cyl(0.12, 0.14, 0.44, 6, PALETTE.iron, bx, 0.80, bz);
    b.cyl(0.22, 0.24, 0.09, 7, PALETTE.clothCream, bx, 0.80, bz); // coiled mooring rope
  }
  // Harbor signal flagstaff at the pier tip
  b.cyl(0.05, 0.07, 2.15, 6, PALETTE.timberDark, -4.42, 0.80, -3.18);
  b.box(0.68, 0.34, 0.05, PALETTE.clothCrimson, -4.08, 2.52, -3.18);

  // Harbor Customs Warehouse (East embankment) with half-timbering, shutters & tiled eaves!
  b.plinth(3.38, 4.48, 0.20, PALETTE.stoneDark, 2.84, 0.78, -0.85);
  addTimberFramedWall(b, 3.06, 2.18, 4.16, PALETTE.plasterCream, PALETTE.timberDark, 2.84, 0.98, -0.85);
  // Wide west-facing arched cargo portal + upper loft hoist + framed shuttered south window
  b.box(0.16, 1.48, 1.38, PALETTE.windowDark, 1.30, 0.98, -0.85);
  b.box(0.18, 0.14, 1.56, PALETTE.timberDark, 1.29, 2.46, -0.85);
  b.box(0.76, 0.14, 0.14, PALETTE.timberDark, 1.12, 2.88, -0.85);
  b.box(0.72, 0.62, 0.14, PALETTE.windowDark, 2.84, 1.72, 1.24);
  b.box(0.86, 0.12, 0.18, PALETTE.timberDark, 2.84, 2.34, 1.25);
  r.gableRoof(4.62, 1.38, 3.62, PALETTE.whiteRoofBase, 2.84, 3.14, -0.85, Math.PI / 2);
  b.box(0.14, 0.11, 4.68, PALETTE.timberDark, 2.84, 4.50, -0.85);

  // Wooden Pier Loading Crane mounted firmly on the main plank pier
  const cx = -1.78;
  const cz = -1.78;
  b.box(0.96, 0.44, 0.96, PALETTE.stoneDark, cx, 0.80, cz);
  b.box(0.22, 3.08, 0.22, PALETTE.timberDark, cx, 1.20, cz);
  addCenteredBox(b, 0.16, 2.35, 0.16, PALETTE.timberMid, cx - 0.72, 3.74, cz + 0.42, 0.35, 0, 0.78);
  addCenteredBox(b, 0.12, 1.25, 0.12, PALETTE.timberLight, cx - 0.40, 2.90, cz + 0.24, 0.25, 0, 0.62);
  b.cyl(0.035, 0.035, 1.55, 5, PALETTE.clothCream, cx - 1.52, 2.75, cz + 0.88);
  addCrate(b, 0.56, cx - 1.52, 2.22, cz + 0.88, 0.3);

  // Dock Cargo Crates, Banded Barrels & Burlap Grain Sacks
  addCrate(b, 0.58, 1.95, 0.80, 2.35, 0.18);
  addCrate(b, 0.52, 2.65, 0.80, 2.55, -0.22);
  addCrate(b, 0.48, 2.25, 1.38, 2.45, 0.32);
  addBarrel(b, 0.26, 0.62, 0.85, 0.80, 2.15);
  addBarrel(b, 0.26, 0.62, 0.85, 0.80, 2.85);
  addBarrel(b, 0.25, 0.58, 1.38, 0.80, 2.55, true, 0.25);
  addSack(b, 0.24, 0.50, PALETTE.clothCream, -3.55, 0.80, -2.35);
  addSack(b, 0.24, 0.48, PALETTE.thatch, -3.05, 0.80, -2.55);

  // CHUNKY KAYKIT-INSPIRED WOODEN COG / CARAVEL MERCHANT SHIP in `animated` (`mode: "bobY"`)!
  // Gently bobs & softly rolls on the river beside the timber quay!
  const ship = new MeshComposer();
  const shipPivot: readonly [number, number, number] = [-2.55, 0.36, 1.95];
  // Curved lofted 5-station planked hull + raised stern cabin castle (local keel at y = -0.30 -> world y = 0.06!)
  addCurvedShipHull(ship, 0, -0.30, 0, 0);
  // Deck cargo crates & barrel lashed amidships
  addCrate(ship, 0.42, -0.45, 0.40, 0.18, 0.12);
  addBarrel(ship, 0.20, 0.44, 0.35, 0.40, -0.22);
  addSack(ship, 0.19, 0.38, PALETTE.clothCream, -0.05, 0.40, 0.28);

  // Angled bowsprit protruding over the sharp prow (-X)
  addCenteredBox(ship, 0.11, 1.12, 0.11, PALETTE.timberMid, -2.18, 0.92, 0, 0, 0, 1.06);

  // Main Mast (tallest, with KayKit's iconic octagonal Crow's-Nest Basket!) + Secondary Fore Mast
  // Angle yardarms (`sailRy = -0.36`) so all 3 curved cream sails catch broad daylight in 3/4 views!
  const sailRy = -0.36;
  ship.cyl(0.08, 0.13, 4.45, 7, PALETTE.timberDark, 0.06, 0.38, 0);
  // Octagonal Crow's-Nest lookout basket near masthead
  ship.cyl(0.32, 0.26, 0.34, 8, PALETTE.timberMid, 0.06, 4.02, 0);
  ship.cyl(0.34, 0.34, 0.07, 8, PALETTE.timberDark, 0.06, 4.32, 0);
  // Main lower & upper yardarms + curved billowing cream sails!
  ship.box(0.11, 0.11, 2.36, PALETTE.timberMid, 0.06, 2.95, 0, sailRy);
  ship.box(0.09, 0.09, 1.72, PALETTE.timberMid, 0.06, 3.82, 0, sailRy);
  addBillowingSail(ship, 2.24, 1.50, 0.44, PALETTE.clothCream, -0.02, 2.20, 0.04, sailRy);
  addBillowingSail(ship, 1.62, 0.88, 0.30, PALETTE.clothCream, -0.02, 3.38, 0.04, sailRy);
  // Crimson masthead pennant flying atop the main mast
  ship.box(0.76, 0.28, 0.05, PALETTE.clothCrimson, 0.44, 4.60, 0);

  // Secondary Fore Mast with curved billowing foresail (just like KayKit `ship.gltf`!)
  ship.cyl(0.065, 0.095, 2.95, 6, PALETTE.timberDark, -1.16, 0.56, 0);
  ship.box(0.09, 0.09, 1.58, PALETTE.timberMid, -1.16, 2.86, 0, sailRy);
  addBillowingSail(ship, 1.48, 1.20, 0.34, PALETTE.clothCream, -1.22, 2.24, 0.04, sailRy);
  // Dark forestays & backstays tying masts to prow & stern castle
  addCenteredBox(ship, 0.035, 3.05, 0.035, PALETTE.timberDark, -1.66, 2.15, 0, 0, 0, -0.34);
  addCenteredBox(ship, 0.035, 3.65, 0.035, PALETTE.timberDark, 0.68, 2.65, 0, 0, 0, 0.34);

  return {
    id: "harbor",
    body: b.build(),
    roof: r.build(),
    animated: {
      geometry: ship.build(),
      pivot: shipPivot,
      mode: "bobY",
    },
    bounds: { width: 10.0, depth: 8.0, height: 6.0 },
  };
}

function buildMonumentMarket(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  // Dressed-stone market plaza with stepped border
  b.plinth(6.4, 6.4, 0.28, PALETTE.stoneMid, 0, 0, 0);
  b.box(5.8, 0.06, 5.8, ACCENT.stonePaver, 0, 0.26, 0);

  // Central Recessed Octagonal Limestone & Brass Fountain (`0.10u` strict water clearance above stone floor!)
  b.cyl(1.12, 1.22, 0.30, 8, PALETTE.stoneDark, 0, 0.28, 0);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    b.box(0.18, 0.20, 0.90, PALETTE.stoneLight, Math.cos(a) * 1.04, 0.58, Math.sin(a) * 1.04, -a);
  }
  b.cyl(0.94, 0.94, 0.10, 8, PALETTE.waterBlue, 0, 0.60, 0);
  b.cyl(0.24, 0.34, 1.00, 8, PALETTE.stoneLight, 0, 0.58, 0);
  b.cyl(0.56, 0.22, 0.24, 8, PALETTE.brass, 0, 1.56, 0);
  b.cyl(0.10, 0.14, 0.56, 6, PALETTE.brass, 0, 1.80, 0);
  b.cone(0.20, 0.32, 6, ACCENT.waterShallow, 0, 2.34, 0);

  // 4 Vibrant Striped Merchant Stalls framing the 4 corners!
  const stalls: readonly [number, number, number, number][] = [
    [-1.88, -1.88, Math.PI * 0.25, PALETTE.clothCrimson],
    [1.88, -1.88, -Math.PI * 0.25, PALETTE.clothTeal],
    [-1.88, 1.88, Math.PI * 0.75, PALETTE.clothOchre],
    [1.88, 1.88, -Math.PI * 0.75, PALETTE.clothCrimson],
  ];

  for (const [sx, sz, ry, stripeHex] of stalls) {
    const cos = Math.cos(ry);
    const sin = Math.sin(ry);
    const wx = (lx: number, lz: number) => sx + lx * cos + lz * sin;
    const wz = (lx: number, lz: number) => sz - lx * sin + lz * cos;

    // Wooden stall frame & plank counter
    for (const px of [-0.76, 0.76]) {
      b.box(0.10, 1.72, 0.10, PALETTE.timberDark, wx(px, -0.48), 0.28, wz(px, -0.48), ry);
      b.box(0.10, 1.44, 0.10, PALETTE.timberDark, wx(px, 0.48), 0.28, wz(px, 0.48), ry);
    }
    b.box(1.62, 0.66, 0.78, PALETTE.timberMid, sx, 0.28, sz, ry);
    // Overflowing colorful produce baskets/crates atop counter
    b.box(0.44, 0.28, 0.42, PALETTE.strawGold, wx(-0.46, 0.05), 0.94, wz(-0.46, 0.05), ry);
    b.box(0.44, 0.32, 0.42, PALETTE.terracotta, wx(0.02, 0.02), 0.94, wz(0.02, 0.02), ry);
    b.box(0.42, 0.26, 0.40, PALETTE.grapePurple, wx(0.48, 0.06), 0.94, wz(0.48, 0.06), ry);

    // Non-overlapping 5-stripe sloped canopy awning (zero coplanar top/underside Z-fighting!)
    const stripXs = [-0.72, -0.36, 0, 0.36, 0.72];
    for (let si = 0; si < stripXs.length; si++) {
      const lx = stripXs[si]!;
      const isColor = si % 2 === 0;
      addCenteredBox(
        isColor ? b : r,
        0.354,
        0.10,
        1.32,
        isColor ? stripeHex : PALETTE.whiteRoofBase,
        wx(lx, 0),
        1.76,
        wz(lx, 0),
        0.26,
        ry,
        0,
      );
    }
  }

  // Extra produce sacks & barrels around the plaza edges
  addSack(b, 0.24, 0.50, PALETTE.clothCream, 0, 0.28, -2.55);
  addSack(b, 0.22, 0.46, PALETTE.thatch, 0.44, 0.28, -2.48);
  addBarrel(b, 0.24, 0.58, -2.58, 0.28, 0);
  addCrate(b, 0.48, 2.55, 0.28, 0, 0.25);

  return {
    id: "monumentMarket",
    body: b.build(),
    roof: r.build(),
    bounds: { width: 6.6, depth: 6.6, height: 3.6 },
  };
}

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

function buildMonumentTownHall(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  // Grand 3-stepped classical limestone podium + front entrance stairs
  b.box(6.4, 0.22, 6.4, PALETTE.stoneDark, 0, 0, 0);
  b.box(5.95, 0.20, 5.95, PALETTE.stoneMid, 0, 0.22, 0);
  b.box(5.55, 0.18, 5.55, PALETTE.stoneLight, 0, 0.42, 0);
  b.box(3.2, 0.42, 0.95, PALETTE.plasterWarm, 0, 0, 2.72);
  b.box(2.9, 0.22, 1.15, PALETTE.stoneLight, 0, 0, 2.65);

  const baseY = 0.60;
  // Main classical pillared civic basilica hall
  b.box(4.75, 2.55, 3.65, PALETTE.plasterCream, 0, baseY, -0.45);
  // Side pilasters & tall arched civic windows
  for (const sx of [-1, 1]) {
    for (const wz of [-1.45, -0.45, 0.55]) {
      b.box(0.14, 1.25, 0.52, PALETTE.windowDark, sx * 2.38, baseY + 0.78, wz);
      b.box(0.24, 2.55, 0.24, PALETTE.stoneLight, sx * 2.38, baseY, wz - 0.48);
    }
  }
  // Grand 6-column classical portico across the front (+Z)
  for (const cx of [-2.10, -1.26, -0.42, 0.42, 1.26, 2.10]) {
    b.cyl(0.18, 0.22, 2.45, 8, PALETTE.stoneLight, cx, baseY, 2.08);
    b.box(0.46, 0.14, 0.46, PALETTE.plasterWarm, cx, baseY + 2.42, 2.08);
  }
  // Recessed bronze-trimmed civic portal
  b.box(1.18, 1.65, 0.16, PALETTE.timberDark, 0, baseY, 1.38);
  b.box(1.36, 0.18, 0.24, PALETTE.brass, 0, baseY + 1.65, 1.40);

  // Classical stone entablature cornice + TRUE front-facing triangular classical pediment!
  b.box(5.15, 0.34, 4.95, PALETTE.stoneLight, 0, baseY + 2.55, 0.05);
  b.gableRoof(1.12, 0.96, 5.02, PALETTE.plasterWarm, 0, baseY + 2.88, 1.94, Math.PI / 2);
  addCenteredCyl(b, 0.28, 0.28, 0.12, 8, PALETTE.brass, 0, baseY + 3.24, 2.52, Math.PI / 2);

  // Basilica wing roofs + central octagonal domed civic rotunda + clock/bell cupola!
  r.hipRoof(5.15, 0.92, 4.25, 3.05, 2.15, PALETTE.whiteRoofBase, 0, baseY + 2.88, -0.35);
  b.cyl(1.42, 1.52, 0.92, 8, PALETTE.stoneLight, 0, baseY + 3.45, -0.25);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    b.box(0.32, 0.48, 0.14, PALETTE.windowDark, Math.sin(a) * 1.42, baseY + 3.68, -0.25 + Math.cos(a) * 1.42, a);
  }
  r.dome(1.48, 10, PALETTE.whiteRoofBase, 0, baseY + 4.35, -0.25, 0.72);
  // Central clock/bell cupola lantern + brass finial
  b.cyl(0.44, 0.48, 0.56, 6, PALETTE.stoneLight, 0, baseY + 5.15, -0.25);
  b.cyl(0.22, 0.26, 0.34, 6, PALETTE.brass, 0, baseY + 5.24, -0.25);
  r.cone(0.58, 0.52, 6, PALETTE.whiteRoofBase, 0, baseY + 5.68, -0.25);

  return {
    id: "monumentTownHall",
    body: b.build(),
    roof: r.build(),
    bounds: { width: 6.6, depth: 6.6, height: 6.8 },
  };
}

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

function buildMonumentTemple(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

  // Classic Caesar III Columned Sandstone Temple on 3-stepped podium!
  b.box(6.2, 0.24, 6.4, PALETTE.stoneDark, 0, 0, 0);
  b.box(5.72, 0.24, 5.92, PALETTE.stoneMid, 0, 0.24, 0);
  b.box(5.24, 0.24, 5.44, PALETTE.plasterWarm, 0, 0.48, 0);
  // Full-width ceremonial front steps (+Z)
  b.box(4.2, 0.46, 0.78, PALETTE.stoneLight, 0, 0, 2.80);
  b.box(4.4, 0.24, 0.96, PALETTE.stoneLight, 0, 0, 2.72);

  const baseY = 0.72;
  // Inner sanctuary cella
  b.box(2.95, 2.38, 3.05, PALETTE.plasterCream, 0, baseY, -0.35);
  b.box(1.02, 1.68, 0.16, PALETTE.windowDark, 0, baseY, 1.18);
  b.box(1.24, 0.18, 0.24, PALETTE.brass, 0, baseY + 1.66, 1.20);

  // Peripteral Fluted Sandstone Columns (front, back, and sides)
  const colPositions: readonly [number, number][] = [
    [-2.05, 1.85], [-0.70, 1.85], [0.70, 1.85], [2.05, 1.85],
    [-2.05, -2.15], [-0.70, -2.15], [0.70, -2.15], [2.05, -2.15],
    [-2.05, 0.52], [-2.05, -0.82],
    [2.05, 0.52], [2.05, -0.82],
  ];
  for (const [cx, cz] of colPositions) {
    b.box(0.46, 0.14, 0.46, PALETTE.stoneMid, cx, baseY, cz);
    b.cyl(0.18, 0.22, 2.24, 8, PALETTE.stoneLight, cx, baseY + 0.14, cz);
    b.box(0.48, 0.16, 0.48, PALETTE.plasterWarm, cx, baseY + 2.36, cz);
  }

  // Classical entablature frieze + TRUE front & rear triangular sandstone pediments!
  b.box(4.88, 0.34, 4.78, PALETTE.plasterWarm, 0, baseY + 2.52, -0.15);
  b.gableRoof(0.44, 1.08, 4.96, PALETTE.stoneLight, 0, baseY + 2.84, 2.08, Math.PI / 2);
  b.gableRoof(0.44, 1.08, 4.96, PALETTE.stoneLight, 0, baseY + 2.84, -2.38, Math.PI / 2);

  // Classical low-pitched tiled temple roof seated cleanly between the front & rear pediments
  r.gableRoof(4.32, 1.04, 4.92, PALETTE.whiteRoofBase, 0, baseY + 2.84, -0.15, Math.PI / 2);
  b.cyl(0.12, 0.14, 0.30, 6, PALETTE.brass, 0, baseY + 3.88, 2.08);
  b.cyl(0.12, 0.14, 0.30, 6, PALETTE.brass, 0, baseY + 3.88, -2.38);

  // Front Ceremonial Brazier Altar glowing warmly!
  b.box(0.86, 0.58, 0.68, PALETTE.stoneLight, 0, baseY, 2.52);
  b.cyl(0.32, 0.18, 0.24, 8, PALETTE.brass, 0, baseY + 0.58, 2.52);
  b.cone(0.24, 0.42, 6, PALETTE.hearthGlow, 0, baseY + 0.80, 2.52);

  return {
    id: "monumentTemple",
    body: b.build(),
    roof: r.build(),
    bounds: { width: 6.6, depth: 6.6, height: 5.0 },
  };
}

function buildMonumentWatchtower(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();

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
  b.box(0.76, 1.15, 0.14, PALETTE.timberDark, 0, 0.62, 1.54); // guard entry door
  for (const dir of [0, 1, 2, 3]) {
    const a = (dir * Math.PI) / 2;
    b.box(0.18, 0.82, 0.12, PALETTE.windowDark, Math.sin(a) * 1.24, 3.05, Math.cos(a) * 1.24, a);
  }

  // Overhanging Timber Hoarding Gallery supported on angled wooden corbels!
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

  return {
    id: "monumentWatchtower",
    body: b.build(),
    roof: r.build(),
    bounds: { width: 6.0, depth: 6.0, height: 8.3 },
  };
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
  addArmillaryRing(anim, 0.32, 0.055, 8, ACCENT.brassBright, 0, -0.02, 0, 0, 0);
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

/**
 * GTA Vice City-style Curved Alpha-Cutout Leaf-Cluster Canopy Card Builder:
 *   - Each card is a gently bowed 2×1 or 2×2 curved leaf-cluster quad (ONLY 4 tris!) with exact `[0..1]` UVs,
 *     dome-smoothed spherical vertex normals (for lush volumetric sunlight modeling instead of flat crossed cards),
 *     and baked canopy AO vertex colors strictly clamped to `[0, 1]`.
 */
interface AlphaCanopyCardSpec {
  cx: number;
  cy: number;
  cz: number;
  width: number;
  height: number;
  /** Optional top-edge width taper ratio (`1.0` = rectangular oak bough, `0.42` = tapered cypress flame!). */
  topTaper?: number;
  /** Gentle outward bow along card local +Z so silhouettes never flatten paper-thin! */
  bow?: number;
  rx?: number;
  ry?: number;
  rz?: number;
  /** Vertical AO shade range `[bottomMul, topMul]` strictly in `[0.55, 1.0]`. */
  aoBot?: number;
  aoTop?: number;
}

function buildAlphaCanopyCardsGeo(
  cards: readonly AlphaCanopyCardSpec[],
  crownCenterY: number,
): BufferGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];

  const transformLocal = (
    lx: number,
    ly: number,
    lz: number,
    rx: number,
    ry: number,
    rz: number,
    cx: number,
    cy: number,
    cz: number,
  ): [number, number, number] => {
    // Rotate Z -> X -> Y (matching Euler YXZ clean pitch/yaw/roll)
    const cz0 = Math.cos(rz);
    const sz0 = Math.sin(rz);
    const x1 = lx * cz0 - ly * sz0;
    const y1 = lx * sz0 + ly * cz0;
    const z1 = lz;

    const cx0 = Math.cos(rx);
    const sx0 = Math.sin(rx);
    const x2 = x1;
    const y2 = y1 * cx0 - z1 * sx0;
    const z2 = y1 * sx0 + z1 * cx0;

    const cy0 = Math.cos(ry);
    const sy0 = Math.sin(ry);
    const x3 = x2 * cy0 + z2 * sy0;
    const y3 = y2;
    const z3 = -x2 * sy0 + z2 * cy0;

    return [x3 + cx, y3 + cy, z3 + cz];
  };

  for (let ci = 0; ci < cards.length; ci++) {
    const c = cards[ci]!;
    const hw = c.width * 0.5;
    const hh = c.height * 0.5;
    const topTaper = c.topTaper ?? 1.0;
    const bow = c.bow ?? 0.22;
    const rx = c.rx ?? 0;
    const ry = c.ry ?? 0;
    const rz = c.rz ?? 0;
    const aoBot = c.aoBot ?? 0.78;
    const aoTop = c.aoTop ?? 1.0;

    // 3×2 curved arched card grid (2 columns × 1 row = 4 triangles per card, arched across width!)
    // Rows: v = 0 (bottom, -hh), v = 1 (top, +hh)
    // Cols: u = 0 (-hw), u = 0.5 (0, bowed +bow), u = 1 (+hw)
    const cols = [0, 0.5, 1] as const;
    const rows = [0, 1] as const;
    const gridPts: [number, number, number][][] = [];
    const gridNrm: [number, number, number][][] = [];
    const gridCol: [number, number, number][][] = [];

    for (let r = 0; r < 2; r++) {
      const v = rows[r]!;
      const widthScale = 1.0 + (topTaper - 1.0) * v;
      const ly = (v - 0.5) * c.height;
      const rowPts: [number, number, number][] = [];
      const rowNrm: [number, number, number][] = [];
      const rowCol: [number, number, number][] = [];
      for (let k = 0; k < 3; k++) {
        const u = cols[k]!;
        const lx = (u - 0.5) * 2 * hw * widthScale;
        // Center column bows gently forward (+bow) and slightly upward on upper arch for lush volumetric drape
        const isCenter = k === 1 ? 1 : 0;
        const lz = isCenter * bow;
        const wp = transformLocal(lx, ly, lz, rx, ry, rz, c.cx, c.cy, c.cz);
        rowPts.push(wp);

        // SpeedTree / Vice City spherical dome-smoothed normal radiating from crown center!
        const dx = wp[0];
        const dy = (wp[1] - crownCenterY) * 0.85 + 0.55;
        const dz = wp[2];
        const len = Math.hypot(dx, dy, dz) || 1;
        rowNrm.push([dx / len, dy / len, dz / len]);

        // Subtle warm sunlit top -> cool shaded underside AO (strictly within [0, 1])
        const shade = Math.max(0.55, Math.min(1.0, aoBot + (aoTop - aoBot) * v));
        const warmSun = v * 0.04;
        rowCol.push([
          Math.min(1.0, shade * (1.0 + warmSun)),
          Math.min(1.0, shade * (1.0 + warmSun * 0.6)),
          Math.min(1.0, shade * (1.0 - warmSun * 0.7)),
        ]);
      }
      gridPts.push(rowPts);
      gridNrm.push(rowNrm);
      gridCol.push(rowCol);
    }

    const pushVert = (r: number, k: number) => {
      const p = gridPts[r]![k]!;
      const n = gridNrm[r]![k]!;
      const cl = gridCol[r]![k]!;
      pos.push(p[0], p[1], p[2]);
      norm.push(n[0], n[1], n[2]);
      uv.push(cols[k]!, rows[r]!);
      col.push(cl[0], cl[1], cl[2]);
    };

    // Left half quad (k=0..1) + Right half quad (k=1..2) = 4 tris total
    for (let k = 0; k < 2; k++) {
      pushVert(0, k);
      pushVert(0, k + 1);
      pushVert(1, k + 1);

      pushVert(0, k);
      pushVert(1, k + 1);
      pushVert(1, k);
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute("normal", new BufferAttribute(new Float32Array(norm), 3));
  geo.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  geo.setAttribute("color", new BufferAttribute(new Float32Array(col), 3));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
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

/**
 * GTA Vice City-style Low-Poly Mediterranean Cypress (`52 tris` TOTAL!):
 *   - `body` (20 tris): Slender tapered bark trunk with flared root base (`assetTimberMat`, grounded at `y = 0.000`).
 *   - `roof` (32 tris): 8 intersecting & tapered curved alpha-cutout cypress frond cards (`treeCanopyCypressMat`)
 *     with feathery organic silhouette + overhead umbrella fullness!
 */
function buildTreeCypress(): AssetBundle {
  const b = new MeshComposer();
  // Grounded flared root collar + slender upright tapered bark trunk (2 × 10 = 20 tris!)
  addBarkLimb(b, 0.13, 0.23, 0.72, 5, PALETTE.timberDark, 0, 0, 0);
  addBarkLimb(b, 0.05, 0.13, 3.15, 5, PALETTE.timberDark, 0, 0.65, 0);

  const cards: AlphaCanopyCardSpec[] = [
    // 3 tall radial-star crossed vertical tapered cypress frond cards (0°, 60°, 120°)
    { cx: 0, cy: 3.16, cz: 0, width: 1.62, height: 4.62, topTaper: 0.42, bow: 0.14, ry: 0.0, aoBot: 0.76, aoTop: 1.0 },
    { cx: 0, cy: 3.16, cz: 0, width: 1.60, height: 4.58, topTaper: 0.42, bow: 0.14, ry: Math.PI / 3, aoBot: 0.76, aoTop: 1.0 },
    { cx: 0, cy: 3.16, cz: 0, width: 1.60, height: 4.55, topTaper: 0.42, bow: 0.14, ry: (Math.PI * 2) / 3, aoBot: 0.76, aoTop: 1.0 },
    // 3 secondary offset angled mid-crown frond cards (30°, 90°, 150°) for lush organic volume
    { cx: 0.05, cy: 2.68, cz: 0.04, width: 1.48, height: 3.40, topTaper: 0.56, bow: 0.16, rx: 0.16, ry: Math.PI / 6, aoBot: 0.74, aoTop: 0.96 },
    { cx: -0.05, cy: 2.74, cz: 0.04, width: 1.48, height: 3.35, topTaper: 0.56, bow: 0.16, rx: 0.16, ry: Math.PI / 2, aoBot: 0.74, aoTop: 0.96 },
    { cx: 0.0, cy: 2.62, cz: -0.05, width: 1.46, height: 3.32, topTaper: 0.56, bow: 0.16, rx: 0.16, ry: (Math.PI * 5) / 6, aoBot: 0.74, aoTop: 0.96 },
    // 2 overhead tilted frond-tuft umbrella cards so District/Region overhead cameras see full rich emerald crowns!
    { cx: 0, cy: 2.25, cz: 0, width: 1.42, height: 1.42, topTaper: 0.92, bow: 0.24, rx: -Math.PI * 0.44, ry: 0.35, aoBot: 0.80, aoTop: 0.98 },
    { cx: 0, cy: 3.72, cz: 0, width: 1.08, height: 1.08, topTaper: 0.86, bow: 0.22, rx: -Math.PI * 0.44, ry: 1.92, aoBot: 0.86, aoTop: 1.0 },
  ];

  return {
    id: "treeCypress",
    body: b.build(),
    roof: buildAlphaCanopyCardsGeo(cards, 2.9),
    bounds: { width: 1.8, depth: 1.8, height: 5.6 },
  };
}

/**
 * GTA Vice City-style Low-Poly Mediterranean Broadleaf Oak / Olive Tree (`86 tris` TOTAL!):
 *   - `body` (50 tris): Gnarled leaning bark trunk with flared root base splitting into 3 sturdy
 *     spreading primary wooden boughs (`assetTimberMat`, grounded cleanly at `y = 0.000`).
 *   - `roof` (36 tris): 9 intersecting & umbrella-arched curved alpha-cutout leaf-cluster cards
 *     (`treeCanopyBroadleafMat`) perched over the forked limbs with organic sunlit sky gaps!
 */
function buildTreeBroadleaf(): AssetBundle {
  const b = new MeshComposer();
  // 1. Flared root base + gnarled leaning trunk (2 × 10 = 20 tris)
  addBarkLimb(b, 0.22, 0.36, 0.92, 5, PALETTE.timberDark, 0, 0, 0, 0.04, 0, 0.05);
  addBarkLimb(b, 0.15, 0.23, 1.04, 5, PALETTE.timberDark, -0.04, 0.86, 0.03, -0.05, 0.4, -0.06);
  // 2. Three sturdy spreading forked primary wooden boughs (3 × 10 = 30 tris) visible beneath & between leaf clusters!
  addBarkLimb(b, 0.07, 0.14, 1.24, 5, PALETTE.timberMid, -0.44, 2.24, 0.24, 0.32, 0, 0.66, true);
  addBarkLimb(b, 0.07, 0.14, 1.28, 5, PALETTE.timberMid, 0.46, 2.30, -0.20, -0.26, 0, -0.68, true);
  addBarkLimb(b, 0.065, 0.13, 1.18, 5, PALETTE.timberMid, -0.04, 2.26, -0.46, -0.64, 0.2, 0.12, true);

  // 3. Billowing Vice City alpha-cutout oak/olive crown (9 curved 4-tri cards = 36 tris!)
  //    All vertex extents strictly stay inside `[-1.82, +1.82]` XZ and `[1.45, 4.72]` Y (`bounds: 3.8×3.8×4.8`)!
  const cards: AlphaCanopyCardSpec[] = [
    // 3 broad lower umbrella-arched bough canopies draped directly over the 3 spreading wooden boughs
    { cx: -0.66, cy: 2.74, cz: 0.38, width: 1.98, height: 1.82, bow: 0.34, rx: -Math.PI * 0.32, ry: -0.58, aoBot: 0.74, aoTop: 0.96 },
    { cx: 0.68, cy: 2.82, cz: -0.32, width: 2.02, height: 1.84, bow: 0.34, rx: -Math.PI * 0.32, ry: 2.15, aoBot: 0.74, aoTop: 0.96 },
    { cx: -0.06, cy: 2.78, cz: -0.66, width: 1.94, height: 1.78, bow: 0.34, rx: -Math.PI * 0.32, ry: 3.22, aoBot: 0.74, aoTop: 0.96 },
    // 4 crossed vertical/angled mid-crown foliage cards (organic feathery volume from street level!)
    { cx: 0.0, cy: 3.16, cz: 0.04, width: 3.18, height: 2.28, bow: 0.28, rx: 0.10, ry: 0.25, aoBot: 0.76, aoTop: 0.98 },
    { cx: 0.02, cy: 3.20, cz: -0.02, width: 3.14, height: 2.26, bow: 0.28, rx: -0.10, ry: 1.82, aoBot: 0.76, aoTop: 0.98 },
    { cx: 0.28, cy: 3.12, cz: 0.36, width: 2.28, height: 1.96, bow: 0.26, rx: 0.16, ry: 0.98, aoBot: 0.75, aoTop: 0.97 },
    { cx: -0.30, cy: 3.14, cz: -0.28, width: 2.24, height: 1.94, bow: 0.26, rx: 0.14, ry: -2.18, aoBot: 0.75, aoTop: 0.97 },
    // 2 sunlit domed upper-crown crest cards crowning the tree top (luscious from overhead District cameras!)
    { cx: 0.04, cy: 3.88, cz: 0.06, width: 2.48, height: 2.22, bow: 0.42, rx: -Math.PI * 0.42, ry: 0.55, aoBot: 0.84, aoTop: 1.0 },
    { cx: -0.04, cy: 3.96, cz: -0.04, width: 2.32, height: 2.12, bow: 0.40, rx: -Math.PI * 0.40, ry: 2.12, aoBot: 0.86, aoTop: 1.0 },
  ];

  return {
    id: "treeBroadleaf",
    body: b.build(),
    roof: buildAlphaCanopyCardsGeo(cards, 3.05),
    bounds: { width: 3.8, depth: 3.8, height: 4.8 },
  };
}

function buildRockOutcrop(): AssetBundle {
  const b = new MeshComposer();

  // Stratified warm limestone hillside boulder cluster (grounded flat at y = 0!)
  b.cyl(1.48, 2.08, 1.05, 7, PALETTE.stoneDark, -0.35, 0, 0.05, 0, 0.35);
  b.cyl(1.02, 1.56, 1.25, 6, PALETTE.stoneMid, -0.42, 0.92, -0.05, 0, 0.82);
  b.cyl(0.54, 1.08, 0.72, 6, PALETTE.stoneLight, -0.48, 2.02, -0.10, 0, 1.15);

  // Secondary flanking limestone crag ledge
  b.cyl(1.02, 1.48, 0.95, 6, PALETTE.stoneDark, 0.98, 0, -0.35, 0, 0.22);
  b.cyl(0.64, 1.05, 0.82, 5, PALETTE.stoneLight, 0.95, 0.85, -0.38, 0, 0.95);

  // Low foreground scree boulder + tiny Mediterranean hillside scrub tuft
  b.cyl(0.62, 0.88, 0.56, 5, PALETTE.stoneMid, 0.86, 0, 0.98, 0, 0.60);
  b.dodeca(0.34, PALETTE.leafDark, -1.25, 0.36, 1.05, 1.15, 0.72, 0.95, 0.4);

  return {
    id: "rockOutcrop",
    body: b.build(),
    bounds: { width: 5.2, depth: 4.4, height: 2.8 },
  };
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

/** Helper: crisp faceted metallic astrolabe/armillary ring built around local center `(cx, cy, cz)`. */
function addArmillaryRing(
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

/**
 * 4. Gilded Civic Statue & Brass Obelisk Plinth (`decorStatuePlinth`, 2.8 × 2.8 × 4.6):
 *    Stepped sandstone & glazed-lapis pedestal topped with a gleaming gilded bronze obelisk
 *    & interlocking brass armillary rings, flanked by 4 glowing warm-amber tripod braziers!
 */
export function buildDecorStatuePlinth(): AssetBundle {
  const b = new MeshComposer();

  // Courtyard base + sculpted botanical corner hedgerows
  b.plinth(2.70, 2.70, 0.18, PALETTE.stoneMid, 0, 0, 0);
  for (const s of [-1, 1]) {
    addSculptedHedgeRow(b, 0, 0.18, s * 1.18, 0.82, 0.24, 0.32, { maxTufts: 3, bright: s > 0 });
    addSculptedHedgeRow(b, s * 1.18, 0.18, 0, 0.24, 0.82, 0.32, { maxTufts: 3, bright: s < 0 });
  }

  // Stepped Sandstone & Deep Glazed-Lapis Ceremonial Pedestal
  b.box(1.56, 0.34, 1.56, PALETTE.stoneLight, 0, 0.18, 0);
  b.box(1.18, 0.98, 1.18, ACCENT.lapisDeep, 0, 0.52, 0);
  for (const sx of [-0.56, 0.56]) {
    for (const sz of [-0.56, 0.56]) {
      b.box(0.18, 1.04, 0.18, PALETTE.plasterCream, sx, 0.50, sz);
    }
  }
  b.box(1.38, 0.16, 1.38, PALETTE.plasterCream, 0, 1.50, 0);
  b.box(1.14, 0.12, 1.14, PALETTE.brass, 0, 1.66, 0);

  // Gleaming Gilded Bronze Obelisk + Twin Interlocking Brass Armillary Rings!
  b.cyl(0.28, 0.42, 2.15, 4, ACCENT.brassBright, 0, 1.78, 0, 0, Math.PI / 4);
  b.cone(0.28, 0.54, 4, PALETTE.hearthGlow, 0, 3.93, 0, Math.PI / 4);
  // Interlocking inclined armillary rings encircling the upper monument
  addArmillaryRing(b, 0.62, 0.065, 12, ACCENT.brassBright, 0, 3.38, 0, 0.62, 0.28);
  addArmillaryRing(b, 0.54, 0.055, 12, PALETTE.brass, 0, 3.38, 0, -0.58, -0.36);

  // 4 Glowing Warm-Amber Tripod Braziers flanking pedestal corners!
  for (const sx of [-0.94, 0.94]) {
    for (const sz of [-0.94, 0.94]) {
      b.cyl(0.10, 0.16, 0.58, 6, PALETTE.iron, sx, 0.18, sz);
      b.cyl(0.20, 0.11, 0.18, 6, PALETTE.brass, sx, 0.76, sz);
      b.cone(0.16, 0.34, 5, PALETTE.hearthGlow, sx, 0.92, sz);
    }
  }

  return {
    id: "decorStatuePlinth",
    body: b.build(),
    bounds: { width: 2.8, depth: 2.8, height: 4.6 },
  };
}

/**
 * 5. Modular Stone-and-Brass Aqueduct Span (`decorAqueductArch`, 2.2 × 8.0 × 5.0):
 *    Spans EXACTLY `8.0u` along Z (`z in [-4.0, +4.0]`) so spans snap seamlessly end-to-end into
 *    soaring Caesar IV / Sumerpunk aqueducts carrying a continuous turquoise water trough!
 */
export function buildDecorAqueductArch(): AssetBundle {
  const b = new MeshComposer();

  // Center full pier at z = 0.0 + flush end half-piers clamped millimeter-exact to z in [-4.00, +4.00]!
  // Center pier (z = 0)
  b.box(1.88, 0.68, 1.16, PALETTE.stoneDark, 0, 0, 0);
  b.box(1.56, 3.38, 1.12, PALETTE.stoneLight, 0, 0.68, 0);
  b.box(1.74, 0.16, 1.20, PALETTE.brass, 0, 2.46, 0);
  b.box(1.70, 0.16, 1.18, PALETTE.stoneMid, 0, 3.88, 0);
  // End half-piers (outer face flush at exact z = ±4.00 so spans weld end-to-end with zero Z-fighting!)
  for (const s of [-1, 1]) {
    b.box(1.88, 0.68, 1.00, PALETTE.stoneDark, 0, 0, s * 3.50);
    b.box(1.56, 3.38, 0.96, PALETTE.stoneLight, 0, 0.68, s * 3.52);
    b.box(1.74, 0.16, 1.04, PALETTE.brass, 0, 2.46, s * 3.48);
    b.box(1.70, 0.16, 1.02, PALETTE.stoneMid, 0, 3.88, s * 3.49);
  }

  // Twin Soaring Curved Roman Stone Arches opening cleanly along Z (rotated ry = PI/2!)
  addRomanArch(b, 2.52, 1.24, 1.56, 1.50, PALETTE.plasterWarm, 0, 2.52, -1.80, Math.PI / 2, 8);
  addRomanArch(b, 2.52, 1.24, 1.56, 1.50, PALETTE.plasterWarm, 0, 2.52, 1.80, Math.PI / 2, 8);
  // Burnished-brass arch keystone medallions on both faces
  for (const az of [-1.80, 1.80]) {
    b.box(1.64, 0.28, 0.24, ACCENT.brassBright, 0, 3.70, az);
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

/**
 * 9. Colossal Sovereign Imperial Castle L3 (`castleL3`, `17.2 × 17.2 × 25.5`, `animated: spinY`):
 *    The undisputed tallest, grandest crown jewel of the entire Empire — sunlit Mediterranean-Mesopotamian
 *    dressed sandstone & cream travertine harmonized across the entire city skyline, accented by inlaid
 *    Babylonian glazed royal-lapis cornice friezes, carved limestone quoins, burnished-brass pilasters &
 *    geodesic meridian ribs, emerald hanging gardens, terracotta dome/spires (`roof`), and rotating
 *    3-ring celestial brass astrolabe crown (`spinY`, pivot `[0, 22.8, 0]`)!
 */
export function buildCastleL3(): AssetBundle {
  const b = new MeshComposer();
  const r = new MeshComposer();
  const sandstoneWall = 0xd8c39d;

  // Open-ended vertical cylinder for fully capped shafts/columns/friezes (zero buried interior cap tris!)
  const addOpenCylL3 = (
    rTop: number,
    rBot: number,
    h: number,
    segs: number,
    hex: number,
    x: number,
    y: number,
    z: number,
    ry = 0,
  ) => {
    const g = new CylinderGeometry(rTop, rBot, h, segs, 1, true);
    g.translate(0, h * 0.5, 0);
    b.addGeometry(g, hex, { x, y, z, ry });
    g.dispose();
  };

  // Sculpted terraced hanging-garden planter helper (lean multi-tuft organic foliage, zero flat green boxes, <= 6200 tri budget!)
  const addGardenBed = (w: number, d: number, x: number, y: number, z: number, bright = false) => {
    addSculptedHedgeRow(b, x, y, z, w, d, 0.52, {
      curb: false,
      bright,
      maxTufts: Math.max(w, d) > 3.0 ? 2 : 1,
      segs: 4,
    });
  };

  // Lean staggered dark mullioned limestone window (24–36 tris/window, ZERO Z-fighting, ZERO daytime neon yellow!)
  const addDarkCastleWindowL3 = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    facing: "+z" | "-z" | "+x" | "-x",
    mullion = true,
    frameHex: number = ACCENT.travertine,
  ) => {
    const ry = facing === "+z" ? 0 : facing === "-z" ? Math.PI : facing === "+x" ? Math.PI * 0.5 : -Math.PI * 0.5;
    const cos = Math.cos(ry);
    const sin = Math.sin(ry);
    const put = (bw: number, bh: number, bd: number, col: number, ly: number, lz: number) => {
      b.box(bw, bh, bd, col, x + lz * sin, y + ly, z + lz * cos, ry);
    };
    put(w + 0.22, h + 0.20, 0.08, frameHex, -0.09, 0.02);
    put(w, h, 0.08, PALETTE.windowDark, 0, 0.055);
    if (mullion) {
      put(0.06, h - 0.04, 0.06, PALETTE.brass, 0.02, 0.088);
    }
  };

  // Lean staggered 3-box opposing through-window pair (36 tris for BOTH opposite facades -> 50% lighter!)
  const addDarkCastleThroughWindowL3 = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    spanDepth: number,
    alongX: boolean,
    frameHex: number = ACCENT.travertine,
  ) => {
    const bwF = alongX ? spanDepth + 0.08 : w + 0.22;
    const bdF = alongX ? w + 0.22 : spanDepth + 0.08;
    const bwG = alongX ? spanDepth + 0.14 : w;
    const bdG = alongX ? w : spanDepth + 0.14;
    const bwM = alongX ? spanDepth + 0.19 : 0.06;
    const bdM = alongX ? 0.06 : spanDepth + 0.19;
    b.box(bwF, h + 0.20, bdF, frameHex, x, y - 0.09, z);
    b.box(bwG, h, bdG, PALETTE.windowDark, x, y, z);
    b.box(bwM, h - 0.04, bdM, PALETTE.brass, x, y + 0.02, z);
  };

  // Lean articulated limestone-framed dark clerestory window centered on an octagonal drum face (36 tris/face!)
  const addOctagonalDrumWindowL3 = (
    faceA: number,
    faceRadius: number,
    y: number,
    w: number,
    h: number,
    frameHex: number = PALETTE.stoneLight,
  ) => {
    const ry = -faceA + Math.PI * 0.5;
    const ca = Math.cos(faceA);
    const sa = Math.sin(faceA);
    const put = (bw: number, bh: number, bd: number, col: number, dy: number, radialOff: number) => {
      const rPos = faceRadius + radialOff;
      b.box(bw, bh, bd, col, ca * rPos, y + dy, sa * rPos, ry);
    };
    put(w + 0.22, h + 0.20, 0.10, frameHex, -0.09, 0.01);
    put(w, h, 0.10, PALETTE.windowDark, 0, 0.045);
    put(0.06, h - 0.04, 0.08, PALETTE.brass, 0.02, 0.075);
  };

  // Smooth 4-segment ellipsoid-hugging geodesic brass meridian dome ribs (ZERO kinked corners!)
  const addGeodesicDomeRibsL3 = (
    domeRadius: number,
    domeBaseY: number,
    scaleY: number,
    ribCount: number,
    ribDepth: number,
    ribWidth: number,
    proud: number,
    thetas: readonly number[],
  ) => {
    for (let i = 0; i < ribCount; i++) {
      const a = (i / ribCount) * Math.PI * 2;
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
        addCenteredBox(b, ribDepth, segLen, ribWidth, ACCENT.brassBright, ca * rMid, yMid, sa * rMid, 0, -a, tiltZ);
      }
    }
  };

  // =========================================================================
  // TIER 1: MASSIVE FORTIFIED BASTION WALL, GRAND GATEHOUSE & HANGING GARDENS
  // =========================================================================
  // Stepped Dressed-Limestone Acropolis Plinth Terrace (`16.8 × 16.8`, `y = 0.00 -> 1.34`, outer reach ±8.40 <= 8.60)
  b.box(16.8, 0.64, 16.8, PALETTE.stoneDark, 0, 0, 0);
  b.box(16.2, 0.56, 16.2, PALETTE.stoneMid, 0, 0.64, 0);
  b.box(15.6, 0.16, 15.6, ACCENT.stonePaver, 0, 1.18, 0);

  // Grand Sweeping Ceremonial South Approach Staircase (+Z, reaching z = +8.52 <= 8.60)
  b.box(5.4, 0.34, 0.64, PALETTE.stoneLight, 0, 0, 8.20);
  b.box(5.0, 0.68, 0.54, PALETTE.plasterWarm, 0, 0, 7.82);
  b.box(4.6, 1.02, 0.48, PALETTE.plasterCream, 0, 0, 7.46);
  b.box(4.2, 1.34, 0.42, PALETTE.plasterCream, 0, 0, 7.12);
  // Flanking brass-capped stepped ceremonial stair balustrades
  for (const sx of [-2.48, 2.48]) {
    b.box(0.36, 0.92, 1.56, PALETTE.stoneLight, sx, 0, 7.72);
    b.box(0.42, 0.14, 1.62, ACCENT.brassBright, sx, 0.92, 7.72);
  }

  const wallY = 1.34;
  const wallH = 4.24;
  const wallR = 6.72;
  const topY = wallY + wallH; // 5.58

  // Fortified Dressed-Sandstone Curtain Bastion Walls (N/E/W + split South flanking gatehouse)
  b.box(11.4, wallH, 1.34, PALETTE.plasterWarm, 0, wallY, -wallR);
  b.box(1.34, wallH, 11.4, PALETTE.plasterWarm, -wallR, wallY, 0);
  b.box(1.34, wallH, 11.4, PALETTE.plasterWarm, wallR, wallY, 0);
  b.box(3.55, wallH, 1.34, PALETTE.plasterWarm, -4.22, wallY, wallR);
  b.box(3.55, wallH, 1.34, PALETTE.plasterWarm, 4.22, wallY, wallR);

  // Rhythmic exterior Sumerian bastion buttress piers along all 4 outer curtain faces
  for (const p of [-3.6, -1.2, 1.2, 3.6]) {
    b.box(0.56, wallH + 0.10, 0.34, PALETTE.stoneLight, p, wallY, -wallR - 0.72);
    b.box(0.34, wallH + 0.10, 0.56, PALETTE.stoneLight, -wallR - 0.72, wallY, p);
    b.box(0.34, wallH + 0.10, 0.56, PALETTE.stoneLight, wallR + 0.72, wallY, p);
  }
  for (const sx of [-4.22, 4.22]) {
    b.box(0.56, wallH + 0.10, 0.34, PALETTE.stoneLight, sx, wallY, wallR + 0.72);
  }

  // Refined Babylonian Inlaid Glazed-Lapis Frieze (`0.46u`) & Gleaming Burnished-Brass Cornice along all curtain walls
  b.box(11.5, 0.46, 1.44, ACCENT.lapisDeep, 0, topY - 0.54, -wallR);
  b.box(1.44, 0.46, 11.5, ACCENT.lapisDeep, -wallR, topY - 0.54, 0);
  b.box(1.44, 0.46, 11.5, ACCENT.lapisDeep, wallR, topY - 0.54, 0);
  b.box(3.64, 0.46, 1.44, ACCENT.lapisDeep, -4.22, topY - 0.54, wallR);
  b.box(3.64, 0.46, 1.44, ACCENT.lapisDeep, 4.22, topY - 0.54, wallR);

  b.box(11.6, 0.28, 1.60, PALETTE.brass, 0, topY, -wallR);
  b.box(1.60, 0.28, 11.6, PALETTE.brass, -wallR, topY, 0);
  b.box(1.60, 0.28, 11.6, PALETTE.brass, wallR, topY, 0);
  b.box(3.72, 0.28, 1.60, PALETTE.brass, -4.22, topY, wallR);
  b.box(3.72, 0.28, 1.60, PALETTE.brass, 4.22, topY, wallR);

  // Lush Continuous Emerald Hanging-Garden Battlements draping along all 4 curtain walls (`y = 5.86 -> 6.42`)
  for (const seg of [-3.35, 0.0, 3.35]) {
    addGardenBed(2.85, 1.12, seg, topY + 0.26, -wallR, seg === 0);
    addGardenBed(1.12, 2.85, -wallR, topY + 0.26, seg, seg !== 0);
    addGardenBed(1.12, 2.85, wallR, topY + 0.26, seg, seg === 0);
  }
  for (const sx of [-4.22, 4.22]) {
    addGardenBed(2.85, 1.12, sx, topY + 0.26, wallR, true);
  }

  // Monumental Sunlit Dressed-Sandstone & Continuous Royal-Lapis-Frieze South Gatehouse (`z = +6.82`, rising to `y = 9.05u`)
  b.box(1.68, 6.20, 2.34, sandstoneWall, -1.94, wallY, wallR + 0.14);
  b.box(1.68, 6.20, 2.34, sandstoneWall, 1.94, wallY, wallR + 0.14);
  b.box(5.66, 0.44, 2.42, ACCENT.lapisDeep, 0, wallY + 5.48, wallR + 0.14);
  b.box(1.86, 0.28, 2.50, ACCENT.brassBright, -1.94, wallY + 6.20, wallR + 0.14);
  b.box(1.86, 0.28, 2.50, ACCENT.brassBright, 1.94, wallY + 6.20, wallR + 0.14);
  // Crisp dark arched guardhouse windows on both South Gatehouse piers (ZERO daytime neon yellow!)
  for (const sx of [-1.94, 1.94]) {
    addDarkCastleWindowL3(sx, wallY + 3.18, wallR + 1.31, 0.54, 1.24, "+z");
  }
  addRomanArch(b, 2.26, 1.72, 3.35, 2.06, ACCENT.travertine, 0, wallY + 2.02, wallR + 0.14, 0, 6);
  // Bronze-studded monumental dark oak twin gates
  b.box(2.26, 2.56, 0.28, PALETTE.timberDark, 0, wallY, wallR - 0.16);
  for (const gx of [-0.62, 0.62]) {
    for (const gy of [0.85, 1.75]) {
      b.box(0.22, 0.22, 0.34, ACCENT.brassBright, gx, wallY + gy, wallR - 0.14);
    }
  }
  b.box(5.76, 0.38, 2.52, PALETTE.plasterCream, 0, wallY + 5.92, wallR + 0.14);
  addGardenBed(1.28, 1.24, -1.94, wallY + 6.46, wallR + 0.14, true);
  addGardenBed(1.28, 1.24, 1.94, wallY + 6.46, wallR + 0.14, true);
  for (const sx of [-0.88, 0.88]) {
    b.cyl(0.06, 0.09, 0.88, 6, ACCENT.brassBright, sx, wallY + 6.28, wallR + 1.04);
    b.cone(0.15, 0.32, 4, ACCENT.brassBright, sx, wallY + 7.16, wallR + 1.04, Math.PI / 4);
  }

  // 4 Commanding Sunlit Sandstone & Travertine-Quoined Corner Bastion Towers (`tx = ±6.65, tz = ±6.65`, peak `14.6u`!)
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const tx = sx * 6.65;
      const tz = sz * 6.65;
      // Battered stone tower plinth (y = 1.34..2.98, outer reach 6.65 + 1.775 = 8.425 <= 8.60)
      b.box(3.55, 1.64, 3.55, PALETTE.stoneDark, tx, wallY, tz);
      // Lower sunlit dressed-sandstone tower shaft (y = 2.98..8.18) with carved travertine corner quoins, brass stringcourse & royal-lapis frieze!
      b.box(3.16, 5.20, 3.16, sandstoneWall, tx, wallY + 1.64, tz);
      for (const cx of [-1.52, 1.52]) {
        for (const cz of [-1.52, 1.52]) {
          b.box(0.32, 4.74, 0.32, PALETTE.stoneLight, tx + cx, wallY + 1.62, tz + cz);
        }
      }
      b.box(3.26, 0.14, 3.26, PALETTE.brass, tx, wallY + 3.08, tz);
      b.box(3.26, 0.46, 3.26, ACCENT.lapisDeep, tx, wallY + 6.38, tz);
      // Crisp recessed dark travertine-framed lancet slits on both outer tower faces (ZERO neon yellow!)
      addDarkCastleWindowL3(tx, wallY + 3.62, tz + sz * 1.58, 0.48, 1.72, sz > 0 ? "+z" : "-z", false);
      addDarkCastleWindowL3(tx + sx * 1.58, wallY + 3.62, tz, 0.48, 1.72, sx > 0 ? "+x" : "-x", false);
      // Mid-tower corbelled limestone balcony & lush emerald hanging-garden collar (y = 8.18..9.08)
      b.box(3.56, 0.42, 3.56, PALETTE.plasterCream, tx, wallY + 6.84, tz);
      b.box(3.64, 0.16, 3.64, ACCENT.brassBright, tx, wallY + 7.26, tz);
      addGardenBed(0.94, 0.94, tx + sx * 1.30, wallY + 7.40, tz + sz * 1.30, true);
      // Upper stepped sunlit cream-travertine belfry lantern stage (y = 8.76..10.88) + inlaid royal-lapis collar!
      b.box(2.44, 2.12, 2.44, PALETTE.plasterCream, tx, wallY + 7.42, tz);
      b.box(2.54, 0.34, 2.54, ACCENT.lapisDeep, tx, wallY + 9.20, tz);
      addDarkCastleThroughWindowL3(tx, wallY + 7.82, tz, 0.62, 1.14, 2.44, false, PALETTE.stoneLight);
      addDarkCastleThroughWindowL3(tx, wallY + 7.82, tz, 0.62, 1.14, 2.44, true, PALETTE.stoneLight);
      b.box(2.78, 0.28, 2.78, PALETTE.plasterCream, tx, wallY + 9.54, tz);
      b.box(2.86, 0.14, 2.86, ACCENT.brassBright, tx, wallY + 9.82, tz);
      // Steep agent/royal terracotta ribbed spire (`roof`, y = 11.30 -> 14.02) + gilded spear finial (`14.68u`!)
      r.cone(2.12, 2.72, 4, PALETTE.whiteRoofBase, tx, wallY + 9.96, tz, Math.PI / 4);
      const spireRibLen = Math.hypot(1.50, 2.72) * 0.96;
      const spireRibTilt = Math.atan2(1.50, 2.72);
      for (const ang of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
        const rx = Math.cos(ang + Math.PI / 4) * 0.76;
        const rz = Math.sin(ang + Math.PI / 4) * 0.76;
        addCenteredBox(b, 0.11, spireRibLen, 0.11, ACCENT.brassBright, tx + rx, wallY + 11.28, tz + rz, 0, -(ang + Math.PI / 4), spireRibTilt);
      }
      b.cyl(0.06, 0.10, 0.54, 6, ACCENT.brassBright, tx, wallY + 12.66, tz);
      b.cone(0.18, 0.36, 4, ACCENT.brassBright, tx, wallY + 13.18, tz, Math.PI / 4);
    }
  }

  // =========================================================================
  // TIER 2: STEPPED IMPERIAL PALACE DRUM, COLONNADED TERRACES & 4 BELVEDERES
  // =========================================================================
  // Tier 2A: Broad Sunlit Dressed-Sandstone, Brass-Ribbed & Royal-Lapis-Frieze Palace Base (`11.2 × 11.2`, `y = 1.34 -> 6.80u`)
  b.box(11.1, 5.12, 11.1, sandstoneWall, 0, wallY, 0);
  // Rhythmic exterior vertical brass pilasters (stopping cleanly below frieze!) + inlaid royal-lapis upper frieze + limestone deck
  for (const p of [-3.4, 0, 3.4]) {
    b.box(0.34, 4.64, 11.34, PALETTE.brass, p, wallY, 0);
    b.box(11.34, 4.64, 0.34, PALETTE.brass, 0, wallY, p);
  }
  b.box(11.26, 0.48, 11.26, ACCENT.lapisDeep, 0, wallY + 4.64, 0);
  b.box(11.48, 0.36, 11.48, PALETTE.plasterCream, 0, wallY + 5.12, 0);
  // Monumental Grand Processional Ziggurat Stair Ramp rising from courtyard straight up to Tier 2 (+Z)!
  addWedge(b, 2.50, 5.38, 2.85, PALETTE.plasterWarm, 0, wallY, 4.95, Math.PI);
  for (const sx of [-1.32, 1.32]) {
    b.box(0.30, 5.42, 0.42, PALETTE.brass, sx, wallY, 4.35);
  }
  // Lush emerald hanging gardens & 4 lean sculpted guardian cypresses crowning Tier 2A terrace (`y = 6.82`)
  const t2Y = wallY + 5.48; // 6.82
  for (const sx of [-3.35, 3.35]) {
    addGardenBed(3.6, 0.86, sx, t2Y, 5.20, true);
    addGardenBed(3.6, 0.86, sx, t2Y, -5.20, false);
  }
  for (const s of [-1, 1]) {
    addGardenBed(0.86, 7.6, s * 5.20, t2Y, 0, s > 0);
  }
  for (const sx of [-4.72, 4.72]) {
    for (const sz of [-4.72, 4.72]) {
      b.cyl(0.09, 0.13, 0.50, 5, PALETTE.timberDark, sx, t2Y, sz);
      addOrganicLeafCluster(b, 0.42, 0.96, 0.40, 4, EXTRACTOR_BOTANICAL_GREENS[0], sx, t2Y + 0.38, sz, sx + sz, 0.72);
      addOrganicLeafCluster(b, 0.32, 0.94, 0.31, 4, EXTRACTOR_BOTANICAL_GREENS[1], sx, t2Y + 0.94, sz, sx * 2 - sz, 0.64);
      addOrganicLeafCluster(b, 0.20, 0.78, 0.20, 4, EXTRACTOR_BOTANICAL_GREENS[3], sx, t2Y + 1.56, sz, sz * 2, 0.48);
    }
  }

  // Tier 2B: Imperial Palace Hall with Grand Recessed Colonnade Gallery (`9.0 × 9.0`, `y = 6.82 -> 11.34u`)
  b.box(7.45, 4.10, 7.45, PALETTE.plasterCream, 0, t2Y, 0);
  // Crisp recessed dark arched palace windows wrapping all 4 recessed colonnade walls (ZERO neon yellow!)
  for (const p of [-2.1, 0, 2.1]) {
    addDarkCastleThroughWindowL3(p, t2Y + 0.90, 0, 0.82, 2.34, 7.45, false);
    addDarkCastleThroughWindowL3(0, t2Y + 0.90, p, 0.82, 2.34, 7.45, true);
  }
  // 12 Grand Classical Limestone-and-Brass Perimeter Columns (`4` per side around `±4.26`)
  const colCoords: readonly [number, number][] = [
    [-4.26, -4.26], [-1.42, -4.26], [1.42, -4.26], [4.26, -4.26],
    [-4.26, 4.26],  [-1.42, 4.26],  [1.42, 4.26],  [4.26, 4.26],
    [-4.26, -1.42], [-4.26, 1.42],
    [4.26, -1.42],  [4.26, 1.42],
  ];
  for (const [cx, cz] of colCoords) {
    addOpenCylL3(0.24, 0.27, 3.84, 5, PALETTE.stoneLight, cx, t2Y + 0.14, cz);
    b.box(0.60, 0.22, 0.60, ACCENT.brassBright, cx, t2Y + 3.90, cz);
  }
  // Projecting Imperial Colonnade Entablature Cornice + Hanging-Garden Parapet Ring (`y = 10.92 -> 11.98`)
  b.box(9.35, 0.42, 9.35, PALETTE.plasterCream, 0, t2Y + 4.10, 0);
  b.box(9.50, 0.18, 9.50, ACCENT.brassBright, 0, t2Y + 4.52, 0);
  const t2bY = t2Y + 4.70; // 11.52
  for (const s of [-1, 1]) {
    addGardenBed(4.8, 0.78, 0, t2bY, s * 4.24, true);
    addGardenBed(0.78, 4.8, s * 4.24, t2bY, 0, false);
  }

  // 4 Inner Sunlit Travertine Corner Belvederes with inlaid royal-lapis frieze collars (`±3.78, ±3.78`, peak `16.45u`!)
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const bx = sx * 3.78;
      const bz = sz * 3.78;
      b.box(1.74, 2.95, 1.74, PALETTE.plasterWarm, bx, t2bY, bz);
      b.box(1.84, 0.36, 1.84, ACCENT.lapisDeep, bx, t2bY + 2.59, bz);
      addDarkCastleWindowL3(bx, t2bY + 0.72, bz + sz * 0.87, 0.54, 1.38, sz > 0 ? "+z" : "-z", false, PALETTE.stoneLight);
      addDarkCastleWindowL3(bx + sx * 0.87, t2bY + 0.72, bz, 0.54, 1.38, sx > 0 ? "+x" : "-x", false, PALETTE.stoneLight);
      b.box(1.98, 0.24, 1.98, PALETTE.plasterCream, bx, t2bY + 2.95, bz);
      b.box(2.04, 0.12, 2.04, ACCENT.brassBright, bx, t2bY + 3.19, bz);
      r.cone(1.42, 1.48, 4, PALETTE.whiteRoofBase, bx, t2bY + 3.31, bz, Math.PI / 4);
      b.cyl(0.05, 0.08, 0.44, 5, ACCENT.brassBright, bx, t2bY + 4.76, bz);
    }
  }

  // Tier 2C: Upper Honey-Sandstone, Brass-Ribbed & Royal-Lapis-Frieze Sovereign Sanctuary (`6.6 × 6.6`, `y = 11.52 -> 14.55u`)
  b.box(6.60, 2.70, 6.60, PALETTE.plasterWarm, 0, t2bY, 0);
  for (const p of [-2.1, 0, 2.1]) {
    b.box(0.28, 2.34, 6.82, ACCENT.brassBright, p, t2bY, 0);
    b.box(6.82, 2.34, 0.28, ACCENT.brassBright, 0, t2bY, p);
  }
  b.box(6.72, 0.36, 6.72, ACCENT.lapisDeep, 0, t2bY + 2.34, 0);
  for (const p of [-1.05, 1.05]) {
    addDarkCastleThroughWindowL3(p, t2bY + 0.58, 0, 0.72, 1.44, 6.60, false, PALETTE.stoneLight);
    addDarkCastleThroughWindowL3(0, t2bY + 0.58, p, 0.72, 1.44, 6.60, true, PALETTE.stoneLight);
  }
  b.box(7.05, 0.34, 7.05, PALETTE.plasterCream, 0, t2bY + 2.70, 0);
  b.box(7.16, 0.14, 7.16, ACCENT.brassBright, 0, t2bY + 3.04, 0);

  // =========================================================================
  // TIER 3: SOARING OCTAGONAL DRUM, COLOSSAL RIBBED DOME & ASTROLABE CROWN
  // =========================================================================
  const t3Y = t2bY + 3.18; // 14.70
  // Soaring Octagonal Sunlit Cream-Travertine, Royal-Lapis-Frieze & Brass-Columned Clerestory Drum (`y = 14.70 -> 17.64u`)
  // Note: `cyl(..., 8, ..., ry = PI/8)` places flat faces at `i * PI/4` (apothem `r * cos(PI/8)`) and corners at `i * PI/4 + PI/8`!
  addOpenCylL3(3.16, 3.26, 2.66, 8, PALETTE.plasterCream, 0, t3Y, 0, Math.PI / 8);
  addOpenCylL3(3.22, 3.24, 0.38, 8, ACCENT.lapisDeep, 0, t3Y + 2.28, 0, Math.PI / 8);
  const drumApothem = 3.21 * Math.cos(Math.PI / 8);
  for (let i = 0; i < 8; i++) {
    const faceA = (i / 8) * Math.PI * 2;
    const cornerA = faceA + Math.PI / 8;
    // Engaged gilded brass columns standing cleanly on all 8 octagonal corners!
    addOpenCylL3(0.15, 0.18, 2.70, 5, ACCENT.brassBright, Math.cos(cornerA) * 3.22, t3Y, Math.sin(cornerA) * 3.22);
    // Articulated recessed dark clerestory lancets framed by carved limestone architraves on all 8 octagonal faces!
    addOctagonalDrumWindowL3(faceA, drumApothem, t3Y + 0.52, 0.88, 1.46, PALETTE.stoneLight);
  }
  b.cyl(3.48, 3.28, 0.32, 8, PALETTE.plasterCream, 0, t3Y + 2.66, 0, 0, Math.PI / 8);
  b.cyl(3.56, 3.50, 0.14, 8, ACCENT.brassBright, 0, t3Y + 2.98, 0, 0, Math.PI / 8);

  // Colossal Ribbed Imperial Grand Dome (`roof`, 16-seg -> 8 meridians aligned directly to 8 smooth 4-segment curved brass ribs!)
  const domeY = t3Y + 3.08; // 17.78
  r.dome(3.32, 16, PALETTE.whiteRoofBase, 0, domeY, 0, 1.02);
  addGeodesicDomeRibsL3(
    3.32,
    domeY,
    1.02,
    8,
    0.14,
    0.15,
    0.04,
    [Math.PI * 0.505, Math.PI * 0.405, Math.PI * 0.270, Math.PI * 0.175, Math.PI * 0.105],
  );

  // Pillared Burnished-Brass & Limestone Lantern Cupola (`PALETTE.windowDark` recessed glass — crisp in daylight!)
  b.cyl(0.92, 1.22, 0.64, 8, ACCENT.brassBright, 0, domeY + 3.02, 0);
  addOpenCylL3(0.68, 0.68, 0.78, 8, PALETTE.windowDark, 0, domeY + 3.64, 0);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    b.box(0.11, 0.84, 0.11, ACCENT.brassBright, Math.cos(a) * 0.72, domeY + 3.62, Math.sin(a) * 0.72, -a);
  }
  b.cyl(0.86, 0.86, 0.16, 8, ACCENT.brassBright, 0, domeY + 4.42, 0);

  // Breathtaking Slowly Rotating 3-Ring Gilded Brass Celestial Halo / Astrolabe Crown (`animated: spinY`)!
  // Pivots cleanly at `[0, 22.8, 0]` — outer solar halo peaks at `y = 25.12u <= 25.5u`!
  const anim = new MeshComposer();
  const astroPivot: readonly [number, number, number] = [0, 22.8, 0];
  addArmillaryRing(anim, 2.18, 0.14, 12, ACCENT.brassBright, 0, 0, 0, 0.50, 0.16);
  addArmillaryRing(anim, 1.72, 0.12, 10, PALETTE.brass, 0, 0, 0, -0.60, -0.32);
  addArmillaryRing(anim, 1.22, 0.10, 8, ACCENT.brassBright, 0, 0, 0, 0.14, 0.90);
  // Sculpted Burnished-Gold Sovereign Solar Core & Gilded Celestial Axis Finial Needle (ZERO neon yellow!)
  anim.dodeca(0.46, ACCENT.brassBright, 0, 0, 0, 0.95, 1.38, 0.95);
  anim.cyl(0.055, 0.085, 3.25, 6, ACCENT.brassBright, 0, -0.82, 0);
  anim.cone(0.18, 0.42, 4, ACCENT.brassBright, 0, 2.24, 0, Math.PI / 4);

  return {
    id: "castleL3",
    body: b.build(),
    roof: r.build(),
    animated: {
      geometry: anim.build(),
      pivot: astroPivot,
      mode: "spinY",
    },
    bounds: { width: 17.2, depth: 17.2, height: 25.5 },
  };
}

// ================================================================================
// 5. ROUND 12 — LIVING CITY POPULATION (GIFT RIDERS + 4 WALKERS) & CAESAR III COUNTRYSIDE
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
