import { BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, OctahedronGeometry } from "three";
import { MeshComposer, PALETTE, PORT, PortBuilding, type Point } from "./builder";
import type { AnimatedSubPart, AssetBundle, AssetRegistry } from "./types";

export type WorkshopAndCivicAssetKey =
  | "houseL1"
  | "houseL2"
  | "houseL3"
  | "houseL4"
  | "greatHouse"
  | "guildHallL1"
  | "guildHallL2"
  | "guildHallL3"
  | "bakeryL1"
  | "bakeryL2"
  | "bakeryL3"
  | "weaveryL1"
  | "weaveryL2"
  | "weaveryL3"
  | "kilnL1"
  | "kilnL2"
  | "kilnL3"
  | "joineryL1"
  | "joineryL2"
  | "joineryL3"
  | "wineryL1"
  | "wineryL2"
  | "wineryL3";

export type WorkshopAndCivicAssets = Pick<AssetRegistry, WorkshopAndCivicAssetKey>;

type FaceDir = "+z" | "-z" | "+x" | "-x";

/** Cohesive daylight architectural accents extending PALETTE without breaking Caesar III harmony. */
const ACCENT = {
  waterTurquoise: 0x459ca8,
  bronzeDoor: 0x5d472e,
  timberPale: 0xc29a68,
  hearthCore: 0xf7b84b,
  clayPot: 0xc26a45,
  flourSack: 0xe3d7be,
  dyeIndigo: 0x2f638d,
  dyeCrimson: 0x8f3338,
  dyeOchre: 0xb88532,
  breadLoaf: 0xc98b3e,
  shutterGreen: 0x4b6b46,
  shutterBlue: 0x486982,
  grapeBright: 0x7e4680,
} as const;

/** Sumerpunk / Medieval-Steampunk palette channeled directly from our concept art keyframes. */
const SUMER = {
  sandstoneGold: 0xcfb482,
  lapisDeep: PORT.lapis,
  lapisGlaze: PORT.lapis,
  lapisObsidian: 0x253245,
  brassBright: 0xdfb458,
  bronzeBurnished: 0x8d6532,
  copperRiveted: 0xb8663b,
  amberGlass: 0xf4bd52,
  amberBright: 0xffe08a,
  gardenEmerald: 0x4c7c39,
} as const;

// ---------------------------------------------------------------- Low-Level Sculpting Primitives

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
): void {
  const g = new BoxGeometry(w, h, d);
  m.addGeometry(g, colorHex, { x, y, z, rx, ry, rz });
  g.dispose();
}

function centeredCyl(
  m: MeshComposer,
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
  openEnded = false,
): void {
  const g = new CylinderGeometry(rTop, rBot, h, segs, 1, openEnded);
  m.addGeometry(g, colorHex, { x, y, z, rx, ry, rz });
  g.dispose();
}

/** Ground-anchored open-ended cylinder (bottom at `y`) — halves tris for collars, bands & buried column shafts. */
function openCyl(
  m: MeshComposer,
  rTop: number,
  rBot: number,
  h: number,
  segs: number,
  colorHex: number,
  x: number,
  y: number,
  z: number,
  ry = 0,
): void {
  const g = new CylinderGeometry(rTop, rBot, h, segs, 1, true);
  g.translate(0, h * 0.5, 0);
  m.addGeometry(g, colorHex, { x, y, z, ry });
  g.dispose();
}

/** Lightweight 8-triangle faceted crystal/foliage/grape/finial pod centered at (x, y, z). */
function octa(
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
): void {
  const g = new OctahedronGeometry(r, 0);
  m.addGeometry(g, colorHex, { x, y, z, sx, sy, sz, ry });
  g.dispose();
}

/**
 * Triangular gable pediment prism extruded along X (length `len`, base span `span` along Z, peak `h` above `y`).
 * Seals underneath an overhanging pitched roof with crisp plaster/timber gable end walls.
 */
function gablePediment(
  m: MeshComposer,
  len: number,
  h: number,
  span: number,
  colorHex: number,
  x: number,
  y: number,
  z: number,
  ry = 0,
): void {
  const hl = len * 0.5;
  const hs = span * 0.5;
  const verts = new Float32Array([
    // Left gable (-X)
    -hl, 0, -hs, -hl, 0, hs, -hl, h, 0,
    // Right gable (+X)
    hl, 0, hs, hl, 0, -hs, hl, h, 0,
    // Slopes (tucked just inside the tiled roof overhang)
    -hl, 0, hs, hl, 0, hs, hl, h, 0,
    -hl, 0, hs, hl, h, 0, -hl, h, 0,
    hl, 0, -hs, -hl, 0, -hs, -hl, h, 0,
    hl, 0, -hs, -hl, h, 0, hl, h, 0,
  ]);
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(verts, 3));
  m.addGeometry(g, colorHex, { x, y, z, ry });
  g.dispose();
}

/** Rotate a local offset (lx, lz) around Y by `ry` and add anchor (x, z). */
function rotXZ(x: number, z: number, lx: number, lz: number, ry: number): readonly [number, number] {
  const c = Math.cos(ry);
  const s = Math.sin(ry);
  return [x + lx * c + lz * s, z - lx * s + lz * c];
}

// ---------------------------------------------------------------- Architectural Component Helpers

/**
 * Overhanging Mediterranean pitched gable roof:
 * - Two thick tiled roof slopes (`roof`, `whiteRoofBase`) overhanging walls on both eaves and gable ends
 * - Plaster/stone triangular gable end wall tucked cleanly beneath (`body`)
 * - Timber ridge cap beam & crisp gable bargeboards (`body`)
 */
function overhangingGableRoof(
  body: MeshComposer,
  roof: MeshComposer,
  w: number,
  wallTopY: number,
  d: number,
  roofH: number,
  x: number,
  z: number,
  ry = 0,
  opts: {
    wallColor?: number;
    trimColor?: number;
    eaveOver?: number;
    gableOver?: number;
    thickness?: number;
    ridgeBeam?: boolean;
    bargeboards?: boolean;
    includePediment?: boolean;
  } = {},
): void {
  const wallColor = opts.wallColor ?? PALETTE.plasterCream;
  const trimColor = opts.trimColor ?? PALETTE.timberDark;
  const eaveOver = opts.eaveOver ?? 0.22;
  const gableOver = opts.gableOver ?? 0.18;
  const slabT = opts.thickness ?? 0.12;
  const ridgeBeam = opts.ridgeBeam ?? true;
  const bargeboards = opts.bargeboards ?? true;
  const includePediment = opts.includePediment ?? true;

  if (includePediment) {
    gablePediment(body, w - 0.04, roofH - 0.02, d - 0.04, wallColor, x, wallTopY, z, ry);
  }

  const len = w + gableOver * 2;
  const halfRun = d * 0.5 + eaveOver;
  const theta = Math.atan2(roofH, d * 0.5);
  const dropEave = eaveOver * Math.tan(theta);
  const slopeLen = Math.hypot(halfRun, roofH + dropEave);
  const midY = wallTopY + (roofH - dropEave) * 0.5 + slabT * 0.5 * Math.cos(theta);
  const midZ = halfRun * 0.5 + slabT * 0.5 * Math.sin(theta);

  // +Z and -Z tiled roof slopes in `roof`
  const [px1, pz1] = rotXZ(x, z, 0, midZ, ry);
  centeredBox(roof, len, slabT, slopeLen, PALETTE.whiteRoofBase, px1, midY, pz1, theta, ry, 0);
  const [px2, pz2] = rotXZ(x, z, 0, -midZ, ry);
  centeredBox(roof, len, slabT, slopeLen, PALETTE.whiteRoofBase, px2, midY, pz2, -theta, ry, 0);

  // Timber ridge beam sealing the peak
  if (ridgeBeam) {
    body.box(len + 0.08, slabT * 1.45, 0.18, trimColor, x, wallTopY + roofH - 0.01, z, ry);
  }

  // Crisp timber gable bargeboards flanking the gable ends
  if (bargeboards) {
    const bOff = len * 0.5 - 0.02;
    for (const sx of [-1, 1]) {
      const [bx1, bz1] = rotXZ(x, z, sx * bOff, midZ - 0.01, ry);
      centeredBox(body, 0.07, slabT * 1.15, slopeLen + 0.02, trimColor, bx1, midY - 0.02, bz1, theta, ry, 0);
      const [bx2, bz2] = rotXZ(x, z, sx * bOff, -midZ + 0.01, ry);
      centeredBox(body, 0.07, slabT * 1.15, slopeLen + 0.02, trimColor, bx2, midY - 0.02, bz2, -theta, ry, 0);
    }
  }
}

/**
 * Overhanging 4-sided Mediterranean hipped roof with timber/stone eave cornice & ridge cap.
 */
function hippedRoofWithEaves(
  body: MeshComposer,
  roof: MeshComposer,
  w: number,
  wallTopY: number,
  d: number,
  roofH: number,
  x: number,
  z: number,
  opts: {
    ridgeW?: number;
    ridgeD?: number;
    overhang?: number;
    corniceColor?: number;
    ridgeColor?: number;
    ry?: number;
  } = {},
): void {
  const over = opts.overhang ?? 0.34;
  const ridgeW = opts.ridgeW ?? Math.max(0.18, w * 0.42);
  const ridgeD = opts.ridgeD ?? Math.max(0.18, d * 0.18);
  const ry = opts.ry ?? 0;

  // Molded cornice collar beneath the overhanging hip roof
  body.box(w + 0.16, 0.10, d + 0.16, opts.corniceColor ?? PALETTE.timberMid, x, wallTopY - 0.04, z, ry);
  roof.hipRoof(w + over, roofH, d + over, ridgeW, ridgeD, PALETTE.whiteRoofBase, x, wallTopY + 0.04, z, ry);
  // Crisp ridge cap along the flat top of the hip
  body.box(ridgeW + 0.10, 0.09, ridgeD + 0.08, opts.ridgeColor ?? PALETTE.timberDark, x, wallTopY + roofH + 0.02, z, ry);
}

/**
 * Articulated plastered/stone wall mass with chestnut timber corner posts, top wall-plate,
 * optional stone lower wainscoting with carved limestone cap molding, optional mid-story
 * timber belt course, and optional buttressed dressed-limestone corner quoins.
 */
function timberFramedBox(
  body: MeshComposer,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  opts: {
    wallColor?: number;
    lowerStoneH?: number;
    lowerColor?: number;
    timberColor?: number;
    postSize?: number;
    midBeamY?: number;
    cornerPosts?: boolean;
    quoins?: boolean;
  } = {},
): void {
  const wallColor = opts.wallColor ?? PALETTE.plasterCream;
  const timberColor = opts.timberColor ?? PALETTE.timberDark;
  const post = opts.postSize ?? 0.13;
  const lowerH = opts.lowerStoneH ?? 0;

  if (lowerH > 0 && lowerH < h) {
    body.box(w + 0.04, lowerH, d + 0.04, opts.lowerColor ?? PALETTE.stoneMid, x, y, z);
    // Carved dressed-limestone wainscot cap ledge separating lower stonework from lime plaster
    body.box(w + 0.08, 0.06, d + 0.08, PALETTE.stoneLight, x, y + lowerH - 0.03, z);
    body.box(w, h - lowerH, d, wallColor, x, y + lowerH, z);
  } else {
    body.box(w, h, d, wallColor, x, y, z);
  }

  if (opts.cornerPosts !== false) {
    const px = w * 0.5 - post * 0.35;
    const pz = d * 0.5 - post * 0.35;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        body.box(post, h + 0.02, post, timberColor, x + sx * px, y, z + sz * pz);
      }
    }
  }

  if (opts.quoins) {
    cornerQuoins(body, w, h, d, x, y, z);
  }

  // Top wall-plate fascia
  body.box(w + 0.08, 0.09, d + 0.08, timberColor, x, y + h - 0.07, z);

  // Optional mid-story belt course
  if (opts.midBeamY !== undefined) {
    body.box(w + 0.09, 0.09, d + 0.09, timberColor, x, y + opts.midBeamY, z);
  }
}

/** Alternating buttressed dressed-limestone corner quoins wrapping all 4 corners of a masonry/plaster wing. */
function cornerQuoins(
  body: MeshComposer,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  colLight: number = PALETTE.stoneLight,
  colMid: number = PALETTE.stoneMid,
): void {
  const tiers = h >= 2.3 ? 3 : 2;
  const qh = Math.min(0.28, (h * 0.62) / tiers);
  const stepY = (h * 0.72) / tiers;
  for (let i = 0; i < tiers; i++) {
    const qy = y + 0.12 + i * stepY;
    const col = i % 2 === 0 ? colLight : colMid;
    const qw = i % 2 === 0 ? 0.26 : 0.18;
    const qd = i % 2 === 0 ? 0.18 : 0.26;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        body.box(qw, qh, qd, col, x + sx * (w * 0.5 - qw * 0.26), qy, z + sz * (d * 0.5 - qd * 0.26));
      }
    }
  }
}

/** Varied Mediterranean botanical leaf palette (deep cypress shadow -> sunlit sage highlight). */
const BOTANICAL_GREENS = [0x2d4a2b, 0x3b5e36, 0x4f7744, 0x668d54] as const;

/**
 * Lean sculpted organic foliage cushion/lobe (`5–6` radial segments = 20–24 tris).
 * Replaces flat green boxes, crude single cones, and chunky faceted dodeca/octa blobs.
 */
function addFoliageTuft(
  body: MeshComposer,
  rx: number,
  h: number,
  rz: number,
  segs: number,
  hex: number,
  x: number,
  y: number,
  z: number,
  seed = 0,
  topRatio = 0.62,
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
    ringMid.push([Math.cos(a) * rx * j1, h * 0.32, Math.sin(a) * rz * j1]);
    ringTop.push([Math.cos(a) * rx * topRatio * j2, h * 0.76, Math.sin(a) * rz * topRatio * j2]);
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
  body.addGeometry(g, hex, { x, y, z }, { bottom: 0.84, top: 1.12, jitter: 0.03 });
  g.dispose();
}

/**
 * Multi-tuft organic hedgerow / botanical planter bed replacing flat solid-green box strips.
 * Places an optional stone curb + recessed dark loam soil + staggered sculpted shrub cushions
 * in varied botanical greens (`#2d4a2b`, `#3b5e36`, `#4f7744`, `#668d54`) with optional blossoms.
 */
function sculptedHedgeStrip(
  body: MeshComposer,
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  h: number,
  opts: {
    curb?: boolean;
    curbColor?: number;
    blossoms?: boolean;
    blossomColor?: number;
    maxTufts?: number;
    bright?: boolean;
    segs?: number;
  } = {},
): void {
  const alongX = w >= d;
  const span = alongX ? w : d;
  const cross = alongX ? d : w;
  let shrubBaseY = y;
  if (opts.curb) {
    const curbH = Math.min(0.18, h * 0.42);
    body.box(w, curbH, d, opts.curbColor ?? PALETTE.stoneLight, x, y, z);
    body.box(Math.max(0.08, w - 0.10), 0.05, Math.max(0.08, d - 0.10), PALETTE.soilDark, x, y + curbH - 0.02, z);
    shrubBaseY = y + curbH;
  }
  const shrubH = Math.max(0.12, y + h - shrubBaseY);
  const maxT = opts.maxTufts ?? 5;
  const count = Math.max(1, Math.min(maxT, Math.round(span / Math.max(0.28, cross * 1.15))));
  // Strictly clamp lobe radii & spacing inside [w, d] footprint (accounting for 1.08x organic radial jitter!)
  const rCross = Math.max(0.055, cross * 0.44);
  const rAlong = Math.min(span * 0.45, Math.max(rCross, (span / Math.max(1, count)) * 0.50));
  const usable = Math.max(0, span - rAlong * 2.18);
  const segs = opts.segs ?? 5;
  for (let i = 0; i < count; i++) {
    const frac = count === 1 ? 0 : i / (count - 1) - 0.5;
    const alongOff = frac * usable;
    const latOff = ((i % 2) * 2 - 1) * Math.min(cross * 0.04, Math.max(0, cross * 0.5 - rCross * 1.09));
    const px = alongX ? x + alongOff : x + latOff;
    const pz = alongX ? z + latOff : z + alongOff;
    const seed = x * 1.7 + z * 2.3 + i * 1.37;
    const colIdx = (i + (opts.bright ? 2 : 0)) % BOTANICAL_GREENS.length;
    const hVar = shrubH * (0.86 + ((i * 7 + 3) % 4) * 0.055);
    addFoliageTuft(
      body,
      alongX ? rAlong : rCross,
      hVar,
      alongX ? rCross : rAlong,
      segs,
      BOTANICAL_GREENS[colIdx]!,
      px,
      shrubBaseY,
      pz,
      seed,
      0.66,
    );
    if (opts.blossoms && (i % 2 === 0 || count <= 2)) {
      const bCol = opts.blossomColor ?? (i % 4 === 0 ? PALETTE.clothCrimson : PALETTE.clothOchre);
      addFoliageTuft(
        body,
        Math.min(0.11, rCross * 0.42),
        Math.min(0.11, shrubH * 0.34),
        Math.min(0.11, rCross * 0.42),
        4,
        bCol,
        px + (alongX ? 0 : latOff * 0.4),
        shrubBaseY + hVar * 0.72,
        pz + (alongX ? latOff * 0.4 : 0),
        seed + 0.9,
        0.55,
      );
    }
  }
}

/** Warm cedar pergola trellis with overhanging rafters & subtle olive greenery for terraces/courtyards. */
function cedarPergola(
  body: MeshComposer,
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  h = 0.92,
  hasGreens = true,
): void {
  const px = w * 0.44;
  const pz = d * 0.44;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      body.box(0.08, h, 0.08, PALETTE.timberDark, x + sx * px, y, z + sz * pz);
    }
  }
  body.box(w + 0.16, 0.07, 0.08, PALETTE.timberMid, x, y + h - 0.05, z - pz);
  body.box(w + 0.16, 0.07, 0.08, PALETTE.timberMid, x, y + h - 0.05, z + pz);
  for (const rx of [-px, 0, px]) {
    body.box(0.065, 0.06, d + 0.18, PALETTE.timberLight, x + rx, y + h + 0.02, z);
  }
  if (hasGreens) {
    const r = Math.min(w, d) * 0.32;
    addFoliageTuft(body, r * 1.15, 0.22, r, 5, BOTANICAL_GREENS[0], x - w * 0.18, y + h + 0.06, z - d * 0.10, x + 0.3, 0.68);
    addFoliageTuft(body, r * 1.10, 0.24, r * 0.96, 5, BOTANICAL_GREENS[1], x + w * 0.16, y + h + 0.06, z + d * 0.08, z + 1.1, 0.66);
    addFoliageTuft(body, r * 0.90, 0.20, r * 0.88, 5, BOTANICAL_GREENS[3], x - w * 0.02, y + h + 0.10, z + d * 0.10, x + z, 0.62);
  }
}

/** Stepped Sumerian mudbrick/limestone parapet cornice crowning a roof terrace or gable wall. */
function steppedParapet(
  body: MeshComposer,
  x: number,
  y: number,
  z: number,
  w: number,
  depth = 0.16,
  axis: "x" | "z" = "x",
  wallCol: number = PALETTE.plasterWarm,
  capCol: number = PALETTE.stoneLight,
): void {
  if (axis === "x") {
    body.box(w, 0.20, depth, wallCol, x, y, z);
    body.box(w + 0.06, 0.06, depth + 0.05, capCol, x, y + 0.20, z);
    body.box(w * 0.54, 0.16, depth, wallCol, x, y + 0.26, z);
    body.box(w * 0.58, 0.06, depth + 0.05, capCol, x, y + 0.42, z);
  } else {
    body.box(depth, 0.20, w, wallCol, x, y, z);
    body.box(depth + 0.05, 0.06, w + 0.06, capCol, x, y + 0.20, z);
    body.box(depth, 0.16, w * 0.54, wallCol, x, y + 0.26, z);
    body.box(depth + 0.05, 0.06, w * 0.58, capCol, x, y + 0.42, z);
  }
}

/** Subtle street-level terracotta-and-cream shop/doorway awning with dark cedar side brackets (zero coplanar stripe overlap). */
function terracottaAwning(
  body: MeshComposer,
  x: number,
  topY: number,
  z: number,
  w: number,
  d: number,
  facing: FaceDir = "+z",
): void {
  const ry = facing === "+z" ? 0 : facing === "-z" ? Math.PI : facing === "+x" ? Math.PI * 0.5 : -Math.PI * 0.5;
  const slope = 0.34;
  // 3 non-overlapping side-by-side canopy panels (terracotta | cream | terracotta) with crisp 0.004u seam clearance
  const bands: readonly [number, number, number][] = [
    [-0.31, 0.376, PALETTE.terracotta],
    [0, 0.240, PALETTE.clothCream],
    [0.31, 0.376, PALETTE.terracotta],
  ];
  for (const [cxFrac, wFrac, col] of bands) {
    const [sx, sz] = rotXZ(x, z, cxFrac * w, 0, ry);
    centeredBox(body, Math.max(0.04, w * wFrac - 0.004), 0.07, d, col, sx, topY, sz, slope, ry, 0);
  }
  for (const sx of [-1, 1]) {
    const [bx, bz] = rotXZ(x, z, sx * (w * 0.42), -d * 0.16, ry);
    body.box(0.065, 0.22, d * 0.62, PALETTE.timberDark, bx, topY - 0.26, bz, ry);
  }
}

/** Place a recessed arched doorway flush onto any cardinal wall face with surround jambs, lintel & doorstep. */
function archedDoorway(
  body: MeshComposer,
  x: number,
  y: number,
  z: number,
  doorW: number,
  doorH: number,
  facing: FaceDir,
  opts: {
    frameColor?: number;
    doorColor?: number;
    step?: boolean;
  } = {},
): void {
  const frame = opts.frameColor ?? PALETTE.stoneLight;
  const door = opts.doorColor ?? PALETTE.timberDark;
  const ry = facing === "+z" ? 0 : facing === "-z" ? Math.PI : facing === "+x" ? Math.PI * 0.5 : -Math.PI * 0.5;
  const jw = Math.max(0.09, doorW * 0.16);
  const archR = doorW * 0.48;
  const rectH = Math.max(0.2, doorH - archR * 0.65);

  const putBox = (w: number, h: number, d: number, col: number, lx: number, ly: number, lz: number) => {
    const [wx, wz] = rotXZ(x, z, lx, lz, ry);
    body.box(w, h, d, col, wx, y + ly, wz, ry);
  };

  // Recessed dark door leaf + arched lunette
  putBox(doorW, rectH, 0.06, door, 0, 0, 0.025);
  const [ax, az] = rotXZ(x, z, 0, 0.025, ry);
  centeredCyl(body, archR, archR, 0.06, 6, door, ax, y + rectH, az, Math.PI * 0.5, ry, 0);

  // Side stone/timber jambs + lintel keystone hood
  putBox(jw, rectH + archR * 0.6, 0.11, frame, -(doorW * 0.5 + jw * 0.42), 0, 0.045);
  putBox(jw, rectH + archR * 0.6, 0.11, frame, doorW * 0.5 + jw * 0.42, 0, 0.045);
  putBox(doorW + jw * 2.2, 0.11, 0.14, frame, 0, rectH + archR * 0.58, 0.055);

  // Ground threshold step
  if (opts.step !== false) {
    putBox(doorW + jw * 2.4, 0.09, 0.24, PALETTE.stoneLight, 0, 0, 0.14);
  }
}

/** Recessed dark window with carved limestone sill, projecting dark cedar lintel, and optional hinged shutters. */
function framedWindow(
  body: MeshComposer,
  x: number,
  y: number,
  z: number,
  winW: number,
  winH: number,
  facing: FaceDir,
  opts: {
    shutterColor?: number;
    sillColor?: number;
    shutters?: boolean;
  } = {},
): void {
  const ry = facing === "+z" ? 0 : facing === "-z" ? Math.PI : facing === "+x" ? Math.PI * 0.5 : -Math.PI * 0.5;
  const sillCol = opts.sillColor ?? PALETTE.stoneLight;
  const putBox = (w: number, h: number, d: number, col: number, lx: number, ly: number, lz: number) => {
    const [wx, wz] = rotXZ(x, z, lx, lz, ry);
    body.box(w, h, d, col, wx, y + ly, wz, ry);
  };

  putBox(winW, winH, 0.05, PALETTE.windowGlass, 0, 0, 0.02);
  putBox(winW + 0.16, 0.075, 0.11, sillCol, 0, -0.055, 0.048);
  putBox(winW + 0.20, 0.08, 0.12, PALETTE.timberDark, 0, winH - 0.01, 0.052);

  if (opts.shutters) {
    const sw = Math.max(0.09, winW * 0.32);
    const col = opts.shutterColor ?? PALETTE.timberDark;
    putBox(sw, winH, 0.06, col, -(winW * 0.5 + sw * 0.52), 0, 0.036);
    putBox(sw, winH, 0.06, col, winW * 0.5 + sw * 0.52, 0, 0.036);
  }
}

/** Masonry chimney with stepped stone corbel collar & dark flue cap (never a plain cube or tube!). */
function corbelledChimney(
  body: MeshComposer,
  x: number,
  baseY: number,
  z: number,
  w: number,
  h: number,
  brickColor: number = PALETTE.brickWarm,
): void {
  body.box(w, h, w, brickColor, x, baseY, z);
  body.box(w + 0.12, 0.10, w + 0.12, PALETTE.stoneLight, x, baseY + h - 0.08, z);
  body.box(w + 0.18, 0.09, w + 0.18, PALETTE.stoneMid, x, baseY + h + 0.02, z);
  body.box(w * 0.68, 0.12, w * 0.68, PALETTE.windowDark, x, baseY + h + 0.11, z);
}

/**
 * Striped Mediterranean storefront/market awning:
 * Two wooden support posts + sloped agent-colored canopy (`roof`) interleaved with crisp cream stripes (`body`).
 */
function stripedAwning(
  body: MeshComposer,
  roof: MeshComposer,
  x: number,
  topY: number,
  z: number,
  w: number,
  d: number,
  postBaseY: number,
  facing: FaceDir = "+z",
): void {
  const ry = facing === "+z" ? 0 : facing === "-z" ? Math.PI : facing === "+x" ? Math.PI * 0.5 : -Math.PI * 0.5;
  const slope = 0.30;
  const drop = Math.sin(slope) * d * 0.5;
  const postH = Math.max(0.4, topY - drop - postBaseY);

  // Front wooden support poles
  for (const sx of [-1, 1]) {
    const [px, pz] = rotXZ(x, z, sx * (w * 0.44), d * 0.44, ry);
    body.box(0.08, postH, 0.08, PALETTE.timberMid, px, postBaseY, pz, ry);
  }
  // Horizontal front header rail
  const [rx0, rz0] = rotXZ(x, z, 0, d * 0.44, ry);
  body.box(w, 0.07, 0.07, PALETTE.timberDark, rx0, postBaseY + postH - 0.04, rz0, ry);

  // 5 crisp non-overlapping side-by-side sloped canopy panels (ZERO double-layer Z-fighting on top or underside!)
  const edges = [-0.5, -0.335, -0.145, 0.145, 0.335, 0.5];
  for (let i = 0; i < edges.length - 1; i++) {
    const a = edges[i]!;
    const b = edges[i + 1]!;
    const panelW = Math.max(0.04, (b - a) * w - 0.005);
    const [sxPos, szPos] = rotXZ(x, z, (a + b) * w * 0.5, 0, ry);
    const isCream = i % 2 === 1;
    centeredBox(
      isCream ? body : roof,
      panelW,
      0.072,
      d,
      isCream ? PALETTE.clothCream : PALETTE.whiteRoofBase,
      sxPos,
      topY,
      szPos,
      slope,
      ry,
      0,
    );
    // Crisp scalloped hanging valance lappets tucked cleanly beneath the front canopy lip (zero face overlap)
    const [u, v] = rotXZ(x, z, (a + b) * w * 0.5, Math.cos(slope) * d * 0.5 + 0.025, ry);
    const height = 0.145 + (i % 2) * 0.038;
    (isCream ? body : roof).box(
      panelW,
      height,
      0.04,
      isCream ? PALETTE.clothCream : PALETTE.whiteRoofBase,
      u,
      topY - drop - height - 0.01,
      v,
      ry,
    );
  }
}

/** Classical fluted-style stone column with square plinth base and flared abacus capital. */
function classicalColumn(body: MeshComposer, x: number, y: number, z: number, r: number, h: number): void {
  const baseH = 0.14;
  const capH = 0.15;
  const shaftH = Math.max(0.3, h - baseH - capH);
  body.box(r * 2.5, baseH, r * 2.5, PALETTE.stoneMid, x, y, z);
  openCyl(body, r * 0.86, r, shaftH, 6, PALETTE.stoneLight, x, y + baseH, z);
  body.box(r * 2.6, capH, r * 2.6, PALETTE.stoneLight, x, y + baseH + shaftH, z);
}

/** Refined multi-tier sculpted Mediterranean cypress tree with visible bark trunk & layered organic foliage crowns. */
function cypressTree(body: MeshComposer, x: number, y: number, z: number, h = 1.9, planter = true): void {
  let trunkY = y;
  if (planter) {
    body.box(0.46, 0.20, 0.46, PALETTE.stoneLight, x, y, z);
    body.box(0.36, 0.04, 0.36, PALETTE.soilDark, x, y + 0.18, z);
    trunkY = y + 0.20;
  }
  const crownH = h;
  body.cyl(0.055, 0.085, crownH * 0.26, 5, PALETTE.timberDark, x, trunkY, z);
  const seed = x * 1.9 + z * 2.7;
  addFoliageTuft(body, crownH * 0.17, crownH * 0.36, crownH * 0.165, 5, BOTANICAL_GREENS[0], x, trunkY + crownH * 0.16, z, seed, 0.72);
  addFoliageTuft(body, crownH * 0.155, crownH * 0.38, crownH * 0.15, 5, BOTANICAL_GREENS[1], x + crownH * 0.012, trunkY + crownH * 0.34, z - crownH * 0.01, seed + 1.1, 0.68);
  addFoliageTuft(body, crownH * 0.125, crownH * 0.36, crownH * 0.12, 5, BOTANICAL_GREENS[2], x - crownH * 0.01, trunkY + crownH * 0.52, z + crownH * 0.01, seed + 2.3, 0.60);
  addFoliageTuft(body, crownH * 0.082, crownH * 0.30, crownH * 0.08, 5, BOTANICAL_GREENS[3], x, trunkY + crownH * 0.72, z, seed + 3.5, 0.46);
}

/** Stepped Mediterranean turquoise reflecting fountain with recessed stone basin (`>= 0.09u` water clearance, zero Z-fighting). */
function courtyardFountain(body: MeshComposer, x: number, y: number, z: number, size: number): void {
  const rim = Math.min(0.14, size * 0.16);
  const inner = Math.max(0.24, size - rim * 2);
  // Recessed stone basin floor (`y .. y + 0.11`)
  body.box(size, 0.11, size, PALETTE.stoneDark, x, y, z);
  // 4 non-overlapping stone rim walls (`y + 0.11 .. y + 0.28`)
  body.box(size, 0.17, rim, PALETTE.stoneLight, x, y + 0.11, z - (size * 0.5 - rim * 0.5));
  body.box(size, 0.17, rim, PALETTE.stoneLight, x, y + 0.11, z + (size * 0.5 - rim * 0.5));
  body.box(rim, 0.17, inner, PALETTE.stoneLight, x - (size * 0.5 - rim * 0.5), y + 0.11, z);
  body.box(rim, 0.17, inner, PALETTE.stoneLight, x + (size * 0.5 - rim * 0.5), y + 0.11, z);
  // Cleanly recessed turquoise water surface (`y + 0.13 .. y + 0.21` = 0.10u strictly above stone floor, 0.07u below rim!)
  body.box(inner - 0.02, 0.08, inner - 0.02, ACCENT.waterTurquoise, x, y + 0.13, z);
  body.cyl(0.11, 0.16, 0.52, 6, PALETTE.stoneLight, x, y + 0.11, z);
  octa(body, 0.12, PALETTE.brass, x, y + 0.69, z, 0.9, 1.3, 0.9);
}

// ---------------------------------------------------------------- Signature Workshop Yard Props

function flourSack(body: MeshComposer, x: number, y: number, z: number, s = 1.0): void {
  body.cyl(0.16 * s, 0.22 * s, 0.36 * s, 6, ACCENT.flourSack, x, y, z);
  body.cyl(0.17 * s, 0.17 * s, 0.04 * s, 6, PALETTE.timberMid, x, y + 0.32 * s, z);
  body.cone(0.14 * s, 0.12 * s, 6, ACCENT.flourSack, x, y + 0.35 * s, z);
}

function terracottaPot(body: MeshComposer, x: number, y: number, z: number, s = 1.0): void {
  body.cyl(0.15 * s, 0.10 * s, 0.24 * s, 6, ACCENT.clayPot, x, y, z);
  body.cyl(0.11 * s, 0.15 * s, 0.16 * s, 6, PALETTE.terracotta, x, y + 0.24 * s, z);
  body.cyl(0.13 * s, 0.13 * s, 0.05 * s, 6, ACCENT.clayPot, x, y + 0.38 * s, z);
}

function oakBarrel(body: MeshComposer, x: number, y: number, z: number, s = 1.0, horizontal = false, ry = 0): void {
  const r = 0.22 * s;
  const h = 0.56 * s;
  if (!horizontal) {
    body.cyl(r * 0.92, r * 0.92, h, 6, PALETTE.timberMid, x, y, z);
    openCyl(body, r * 1.02, r * 1.02, h * 0.12, 6, PALETTE.iron, x, y + h * 0.16, z);
    openCyl(body, r * 1.02, r * 1.02, h * 0.12, 6, PALETTE.iron, x, y + h * 0.72, z);
  } else {
    const cy = y + r * 0.96;
    centeredCyl(body, r * 0.92, r * 0.92, h, 6, PALETTE.timberMid, x, cy, z, Math.PI * 0.5, ry, 0);
    const [hx1, hz1] = rotXZ(x, z, 0, -h * 0.26, ry);
    const [hx2, hz2] = rotXZ(x, z, 0, h * 0.26, ry);
    centeredCyl(body, r * 1.02, r * 1.02, h * 0.12, 6, PALETTE.iron, hx1, cy, hz1, Math.PI * 0.5, ry, 0, true);
    centeredCyl(body, r * 1.02, r * 1.02, h * 0.12, 6, PALETTE.iron, hx2, cy, hz2, Math.PI * 0.5, ry, 0, true);
  }
}

function woodenCrate(body: MeshComposer, x: number, y: number, z: number, s = 0.52, ry = 0): void {
  body.box(s, s, s, PALETTE.timberLight, x, y, z, ry);
  // Inset bottom & top framing bands by 0.025u from crate base/lid so top/bottom faces NEVER Z-fight!
  body.box(s + 0.04, 0.065, s + 0.04, PALETTE.timberDark, x, y + 0.025, z, ry);
  body.box(s + 0.04, 0.065, s + 0.04, PALETTE.timberDark, x, y + s - 0.09, z, ry);
}

function woodpile(body: MeshComposer, x: number, y: number, z: number, ry = 0): void {
  const len = 0.72;
  const r = 0.095;
  const offsets: readonly [number, number][] = [
    [-0.18, r],
    [0.0, r],
    [0.18, r],
    [-0.09, r * 2.7],
    [0.09, r * 2.7],
  ];
  for (const [ox, oy] of offsets) {
    const [lx, lz] = rotXZ(x, z, ox, 0, ry);
    centeredCyl(body, r, r, len, 6, PALETTE.timberMid, lx, y + oy, lz, Math.PI * 0.5, ry, 0);
  }
}

function brickPallet(body: MeshComposer, x: number, y: number, z: number, layers = 3, ry = 0): void {
  body.box(0.95, 0.08, 0.72, PALETTE.timberDark, x, y, z, ry);
  for (let i = 0; i < layers; i++) {
    const shrink = i * 0.10;
    const col = i % 2 === 0 ? PALETTE.terracotta : PALETTE.brickWarm;
    body.box(0.84 - shrink, 0.17, 0.62 - shrink * 0.6, col, x, y + 0.08 + i * 0.17, z, ry);
  }
}

function lumberStack(body: MeshComposer, x: number, y: number, z: number, len = 1.55, tiers = 3, ry = 0): void {
  // Ground timber skids
  for (const sx of [-len * 0.34, len * 0.34]) {
    const [kx, kz] = rotXZ(x, z, sx, 0, ry);
    body.box(0.10, 0.09, 0.66, PALETTE.timberDark, kx, y, kz, ry);
  }
  for (let t = 0; t < tiers; t++) {
    const ty = y + 0.09 + t * 0.14;
    const col = t % 2 === 0 ? ACCENT.timberPale : PALETTE.timberLight;
    const w = len - t * 0.10;
    for (const sz of [-0.17, 0.17]) {
      const [px, pz] = rotXZ(x, z, 0, sz, ry);
      body.box(w, 0.11, 0.26, col, px, ty, pz, ry);
    }
  }
}

/** Timber drying/weaving frame draped with crisp hanging colorful woven cloth sheets. */
function clothDryingRack(
  body: MeshComposer,
  x: number,
  y: number,
  z: number,
  len: number,
  h: number,
  ry: number,
  clothColors: readonly number[],
): void {
  const half = len * 0.46;
  for (const sx of [-1, 1]) {
    const [px, pz] = rotXZ(x, z, sx * half, 0, ry);
    body.box(0.09, h, 0.09, PALETTE.timberDark, px, y, pz, ry);
    body.box(0.09, 0.09, 0.46, PALETTE.timberMid, px, y, pz, ry);
  }
  body.box(len + 0.10, 0.09, 0.09, PALETTE.timberMid, x, y + h - 0.08, z, ry);
  body.box(len - 0.12, 0.06, 0.06, PALETTE.timberMid, x, y + h * 0.28, z, ry);

  const count = clothColors.length;
  const usable = len * 0.78;
  const panelW = (usable / count) * 0.80;
  for (let i = 0; i < count; i++) {
    const lx = -usable * 0.5 + (i + 0.5) * (usable / count);
    const panelH = h * (0.58 + (i % 2) * 0.10);
    const [cx, cz] = rotXZ(x, z, lx, 0, ry);
    body.box(panelW, panelH, 0.10, clothColors[i]!, cx, y + h - 0.08 - panelH, cz, ry);
  }
}

/** Timber grapevine arbor/pergola covered in exposed rafters, layered vine foliage & sunlit burgundy grape clusters. */
function vineArbor(
  body: MeshComposer,
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  h: number,
  grapeCount = 5,
): void {
  const px = w * 0.43;
  const pz = d * 0.43;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      body.box(0.09, h, 0.09, PALETTE.timberDark, x + sx * px, y, z + sz * pz);
    }
  }
  // Exposed overhanging wooden pergola rafters & crossbeams
  body.box(w + 0.24, 0.08, 0.09, PALETTE.timberMid, x, y + h - 0.06, z - pz);
  body.box(w + 0.24, 0.08, 0.09, PALETTE.timberMid, x, y + h - 0.06, z + pz);
  for (const rx of [-px, 0, px]) {
    body.box(0.08, 0.07, d + 0.24, PALETTE.timberLight, x + rx, y + h, z);
  }

  // Organic multi-tuft sculpted grapevine canopy foliage draped across the trellis (zero flat green slab!)
  const clumps: readonly [number, number, number, number, number][] = [
    [-w * 0.28, -d * 0.24, 0.36, BOTANICAL_GREENS[0], 0.2],
    [w * 0.26, -d * 0.20, 0.34, BOTANICAL_GREENS[1], 0.7],
    [-w * 0.22, d * 0.24, 0.35, BOTANICAL_GREENS[2], 1.2],
    [w * 0.26, d * 0.24, 0.33, BOTANICAL_GREENS[1], 0.4],
    [0, 0, 0.42, BOTANICAL_GREENS[3], 0.9],
  ];
  for (const [cx, cz, r, col, seed] of clumps) {
    addFoliageTuft(body, r * 1.18, 0.26, r * 1.12, 5, col, x + cx, y + h + 0.04, z + cz, seed, 0.68);
  }

  // Sunlit clusters of deep burgundy wine grapes hanging clearly along the OUTER front & east pergola beams!
  for (let i = 0; i < grapeCount; i++) {
    const t = grapeCount > 1 ? i / (grapeCount - 1) - 0.5 : 0;
    const onFront = i < 2;
    const gx = onFront ? x + (i === 0 ? -w * 0.22 : w * 0.22) : x + w * 0.46;
    const gz = onFront ? z + d * 0.46 : z + t * d * 0.76;
    const col = i % 2 === 0 ? PALETTE.grapePurple : ACCENT.grapeBright;
    octa(body, 0.16, col, gx, y + h - 0.15, gz, 0.92, 1.42, 0.92, i * 0.7);
  }
}

/** Wooden beam grape screw-press with iron screw spindle & oak must tub. */
function wineScrewPress(body: MeshComposer, x: number, y: number, z: number): void {
  // Twin upright timber press cheeks
  body.box(0.11, 1.25, 0.11, PALETTE.timberDark, x - 0.42, y, z);
  body.box(0.11, 1.25, 0.11, PALETTE.timberDark, x + 0.42, y, z);
  // Heavy overhead crossbeam
  body.box(1.18, 0.16, 0.18, PALETTE.timberMid, x, y + 1.08, z);
  // Iron screw spindle + capstan bar
  body.cyl(0.05, 0.05, 0.68, 6, PALETTE.iron, x, y + 0.55, z);
  body.box(0.62, 0.06, 0.06, PALETTE.timberLight, x, y + 0.82, z, 0.35);
  // Round oak crushing vat brimming with burgundy grapes
  body.cyl(0.36, 0.33, 0.44, 8, PALETTE.timberLight, x, y, z);
  body.cyl(0.37, 0.37, 0.06, 8, PALETTE.iron, x, y + 0.12, z);
  body.cyl(0.37, 0.37, 0.06, 8, PALETTE.iron, x, y + 0.34, z);
  body.cyl(0.31, 0.31, 0.06, 8, PALETTE.grapePurple, x, y + 0.42, z);
}

/** Sculpted tapered octagonal stone windmill tower + timber balcony + conical agent roof + axle dormer. */
function buildWindmillTower(
  body: MeshComposer,
  roof: MeshComposer,
  x: number,
  baseY: number,
  z: number,
  opts: {
    rBase: number;
    rMid: number;
    rTop: number;
    baseH: number;
    shaftH: number;
    capH: number;
    finial?: boolean;
  },
): { axleY: number; axleZ: number } {
  const { rBase, rMid, rTop, baseH, shaftH, capH } = opts;

  // Flared octagonal stone base
  body.cyl(rMid, rBase, baseH, 8, PALETTE.stoneMid, x, baseY, z, 0, Math.PI / 8);
  // Stone cornice band at balcony level
  const balcY = baseY + baseH;
  body.cyl(rMid + 0.24, rMid + 0.10, 0.16, 8, PALETTE.timberDark, x, balcY - 0.06, z, 0, Math.PI / 8);
  // Timber gallery balcony railing (8 crisp balustrade posts + handrail cap)
  const balcR = rMid + 0.20;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    body.box(0.07, 0.34, 0.07, PALETTE.timberMid, x + Math.cos(a) * balcR, balcY + 0.10, z + Math.sin(a) * balcR);
  }
  body.cyl(balcR + 0.04, balcR + 0.04, 0.07, 8, PALETTE.timberLight, x, balcY + 0.42, z, 0, Math.PI / 8);

  // Tapered plastered octagonal upper tower shaft
  body.cyl(rTop, rMid - 0.02, shaftH, 8, PALETTE.plasterWarm, x, balcY + 0.10, z, 0, Math.PI / 8);
  const capBaseY = balcY + 0.10 + shaftH;

  // Arched mill doorway on front (+Z) stone base + upper tower slit windows
  archedDoorway(body, x, baseY, z + rBase * 0.88, 0.56, 0.88, "+z", {
    frameColor: PALETTE.stoneLight,
    doorColor: PALETTE.timberDark,
  });
  framedWindow(body, x + rMid * 0.86, balcY + shaftH * 0.42, z, 0.30, 0.42, "+x");
  framedWindow(body, x - rMid * 0.86, balcY + shaftH * 0.42, z, 0.30, 0.42, "-x");
  framedWindow(body, x, balcY + shaftH * 0.42, z - rMid * 0.86, 0.30, 0.42, "-z");

  // Wooden eave collar + conical agent-colored roof cap
  body.cyl(rTop + 0.12, rTop + 0.06, 0.12, 8, PALETTE.timberDark, x, capBaseY - 0.04, z, 0, Math.PI / 8);
  roof.cone(rTop + 0.24, capH, 8, PALETTE.whiteRoofBase, x, capBaseY + 0.06, z, Math.PI / 8);

  if (opts.finial) {
    body.cyl(0.03, 0.05, 0.34, 6, PALETTE.brass, x, capBaseY + capH + 0.02, z);
    octa(body, 0.10, PALETTE.brass, x, capBaseY + capH + 0.38, z, 0.9, 1.3, 0.9);
  }

  // Protruding timber axle housing projecting cleanly past the balcony & adjacent gable eaves toward +Z (+0.15u clearance)
  const axleY = capBaseY + capH * 0.22;
  const hubProj = balcR + 0.39;
  body.box(0.42, 0.36, hubProj * 0.74, PALETTE.timberMid, x, axleY - 0.18, z + hubProj * 0.42);
  centeredCyl(body, 0.12, 0.14, hubProj * 0.50, 6, PALETTE.timberDark, x, axleY, z + hubProj * 0.80, Math.PI * 0.5, 0, 0);

  return { axleY, axleZ: z + hubProj + 0.10 };
}

/**
 * Animated 4-blade wooden lattice windmill sails (`mode: "spinZ"`).
 * Built with central timber/iron hub, main spars, outer edge rails, 3 cross-slats per blade,
 * and crisp cream canvas sailcloth panels (NEVER solid paddles!).
 */
function buildWindmillSails(bladeLen: number, pivot: readonly [number, number, number]): AnimatedSubPart {
  const m = new MeshComposer();

  // Central octagonal hub + iron nose cap
  centeredCyl(m, 0.18, 0.22, 0.34, 8, PALETTE.timberDark, 0, 0, 0, Math.PI * 0.5, 0, 0);
  centeredCyl(m, 0.11, 0.15, 0.10, 6, PALETTE.iron, 0, 0, 0.19, Math.PI * 0.5, 0, 0);

  // Two continuous heavy timber cross-spars
  centeredBox(m, 0.11, bladeLen * 2, 0.09, PALETTE.timberDark, 0, 0, 0.04);
  centeredBox(m, bladeLen * 2, 0.11, 0.09, PALETTE.timberDark, 0, 0, 0.04);

  const sailW = bladeLen * 0.24;
  const innerR = bladeLen * 0.26;
  const outerR = bladeLen * 0.96;
  const span = outerR - innerR;
  const midR = (innerR + outerR) * 0.5;

  // 4 lattice blades rotated 90° around Z
  for (let b = 0; b < 4; b++) {
    const a = b * Math.PI * 0.5;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const place = (lx: number, ly: number, w: number, h: number, d: number, col: number, lz: number) => {
      const rx = lx * ca - ly * sa;
      const ry = lx * sa + ly * ca;
      centeredBox(m, w, h, d, col, rx, ry, lz, 0, 0, a);
    };

    // Outer wooden rail parallel to spar
    place(sailW, midR, 0.06, span, 0.06, PALETTE.timberMid, 0.06);

    // 3 crisp lattice cross-rungs tying spar to outer rail (recessed slightly from outer rail Z for zero Z-fighting)
    for (let k = 0; k < 3; k++) {
      const rPos = innerR + (k / 2) * span;
      place(sailW * 0.5, rPos, sailW + 0.02, 0.055, 0.046, PALETTE.timberMid, 0.056);
    }

    // Crisp cream canvas sailcloth stretched behind the wooden lattice
    place(sailW * 0.52, midR, sailW * 0.88, span * 0.92, 0.025, PALETTE.clothCream, 0.025);
  }

  return {
    geometry: m.build(),
    pivot,
    mode: "spinZ",
  };
}

/**
 * Slender tapered corbelled brick kiln chimney with stone plinth, double limestone collar bands,
 * stepped crown, and recessed dark flue throat (replaces the old bloated fat red cylinders!).
 */
function collaredKilnFlue(
  body: MeshComposer,
  x: number,
  baseY: number,
  z: number,
  h: number,
  rBot = 0.38,
  rTop = 0.22,
): void {
  // Square stone plinth pedestal
  body.box(rBot * 2.25, 0.42, rBot * 2.25, PALETTE.stoneMid, x, baseY, z);
  const shaftY = baseY + 0.42;
  const shaftH = Math.max(1.2, h - 0.66);
  const splitY = shaftH * 0.36;
  const r1 = rBot + (rTop - rBot) * 0.36;
  const r2 = rBot + (rTop - rBot) * 0.72;

  // Slender tapered octagonal weathered dark Mesopotamian brick lower stack transitioning to warm kiln brick
  openCyl(body, r1, rBot, splitY, 8, PALETTE.brickDark, x, shaftY, z, Math.PI / 8);
  openCyl(body, rTop, r1, shaftH - splitY, 8, PALETTE.brickWarm, x, shaftY + splitY, z, Math.PI / 8);

  // Two recessed limestone structural collar bands
  openCyl(body, r1 + 0.055, r1 + 0.055, 0.12, 8, PALETTE.stoneLight, x, shaftY + splitY - 0.04, z, Math.PI / 8);
  openCyl(body, r2 + 0.05, r2 + 0.05, 0.11, 8, PALETTE.stoneLight, x, shaftY + shaftH * 0.70, z, Math.PI / 8);

  // Corbelled stone cap ledge + dark flue throat
  const crownY = shaftY + shaftH;
  openCyl(body, rTop + 0.09, rTop + 0.03, 0.12, 8, PALETTE.stoneLight, x, crownY - 0.02, z, Math.PI / 8);
  body.cyl(rTop + 0.12, rTop + 0.12, 0.08, 8, PALETTE.stoneDark, x, crownY + 0.10, z, 0, Math.PI / 8);
  body.cyl(rTop * 0.68, rTop * 0.68, 0.08, 6, PALETTE.windowDark, x, crownY + 0.18, z, 0, Math.PI / 6);
}

/** Vaulted arched brick firing firebox with dark iron grate bars and warm glowing ember bed. */
function glowingFirebox(body: MeshComposer, x: number, y: number, z: number, w = 0.72, h = 0.66): void {
  // Arched brick surround cheek walls + keystone arch
  body.box(w + 0.26, h + 0.14, 0.32, PALETTE.brickDark, x, y, z);
  body.box(w, h * 0.82, 0.08, PALETTE.hearthGlow, x, y + 0.04, z + 0.14);
  body.box(w * 0.56, h * 0.42, 0.06, ACCENT.hearthCore, x, y + 0.06, z + 0.17);
  // Crisp iron firebox grate bars
  for (const gx of [-w * 0.28, 0, w * 0.28]) {
    body.box(0.05, h * 0.84, 0.06, PALETTE.iron, x + gx, y + 0.04, z + 0.19);
  }
  body.box(w + 0.06, 0.07, 0.08, PALETTE.iron, x, y + h * 0.82, z + 0.19);
}

/**
 * Animated articulated wooden jib lumber crane boom (`mode: "swayY"`).
 * Local origin (0, 0, 0) sits right atop the stationary crane mast; boom extends forward along +Z
 * with rear stone counterweight along -Z, iron pulley, hanging rope & suspended timber beam!
 */
function buildJibCraneBoom(
  reachZ: number,
  riseY: number,
  dropLen: number,
  pivot: readonly [number, number, number],
): AnimatedSubPart {
  const m = new MeshComposer();

  // Iron swivel turret collar at mast top
  centeredCyl(m, 0.19, 0.21, 0.24, 8, PALETTE.iron, 0, 0, 0);

  // Rear counterweight timber tail + strapped limestone block extending along -Z
  centeredBox(m, 0.14, 0.16, 0.72, PALETTE.timberDark, 0, 0.04, -0.34);
  centeredBox(m, 0.42, 0.34, 0.36, PALETTE.stoneMid, 0, -0.02, -0.56);
  centeredBox(m, 0.45, 0.07, 0.39, PALETTE.iron, 0, 0.02, -0.56);

  // Angled main wooden jib boom extending forward along +Z and upward by +riseY
  const boomLen = Math.hypot(reachZ, riseY);
  const pitch = -Math.atan2(riseY, reachZ); // negative rx lifts +Z upward (+Y)
  centeredBox(m, 0.17, 0.19, boomLen, PALETTE.timberMid, 0, riseY * 0.5, reachZ * 0.5, pitch, 0, 0);

  // Secondary lower diagonal brace strut
  const strutZ = reachZ * 0.58;
  const strutY = riseY * 0.52;
  const strutLen = Math.hypot(strutZ, strutY + 0.42);
  const strutPitch = -Math.atan2(strutY + 0.42, strutZ);
  centeredBox(
    m,
    0.12,
    0.12,
    strutLen,
    PALETTE.timberLight,
    0,
    (strutY - 0.42) * 0.5,
    strutZ * 0.5,
    strutPitch,
    0,
    0,
  );

  // Iron pulley wheel at boom tip
  centeredCyl(m, 0.16, 0.16, 0.09, 8, PALETTE.iron, 0, riseY - 0.04, reachZ, 0, 0, Math.PI * 0.5);

  // Hanging braided hoisting rope + suspended pale timber beam with iron sling straps
  const ropeTop = riseY - 0.10;
  const beamY = ropeTop - dropLen;
  centeredCyl(m, 0.036, 0.036, dropLen, 5, PALETTE.clothCream, 0, ropeTop - dropLen * 0.5, reachZ);
  centeredBox(m, 0.88, 0.18, 0.20, ACCENT.timberPale, 0, beamY, reachZ);
  centeredBox(m, 0.07, 0.21, 0.23, PALETTE.iron, -0.18, beamY, reachZ);
  centeredBox(m, 0.07, 0.21, 0.23, PALETTE.iron, 0.18, beamY, reachZ);

  return {
    geometry: m.build(),
    pivot,
    mode: "swayY",
  };
}

/**
 * Animated spoked wooden overshot waterwheel (`mode: "spinZ"`, wheel in XY plane, axle along Z).
 * Chunky KayKit-inspired timber spokes, twin wheel rims, iron hub & 8 wide water-paddle boards.
 */
function buildAnimatedWaterwheel(r: number, pivot: readonly [number, number, number]): AnimatedSubPart {
  const m = new MeshComposer();

  // Iron axle hub + wooden boss
  centeredCyl(m, 0.13, 0.13, 0.38, 6, PALETTE.iron, 0, 0, 0, Math.PI * 0.5, 0, 0);
  centeredCyl(m, 0.19, 0.19, 0.24, 6, PALETTE.timberDark, 0, 0, 0, Math.PI * 0.5, 0, 0);

  // 4 continuous wooden spoke crossbars (8 radial spokes)
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI;
    centeredBox(m, 0.08, r * 1.94, 0.10, PALETTE.timberDark, 0, 0, 0, 0, 0, a);
  }

  // Twin wooden wheel rims + 8 chunky paddle buckets around the circumference
  const rimSegLen = r * 0.78;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    // Wide paddle board projecting radially outward
    centeredBox(m, 0.22, 0.08, 0.30, PALETTE.timberLight, px, py, 0, 0, 0, a);
    // Twin rim cheeks joining paddles
    const ra = a + Math.PI / 8;
    const rx = Math.cos(ra) * (r * 0.86);
    const ry = Math.sin(ra) * (r * 0.86);
    centeredBox(m, 0.07, rimSegLen, 0.05, PALETTE.timberMid, rx, ry, 0.12, 0, 0, ra);
    centeredBox(m, 0.07, rimSegLen, 0.05, PALETTE.timberMid, rx, ry, -0.12, 0, 0, ra);
  }

  return {
    geometry: m.build(),
    pivot,
    mode: "spinZ",
  };
}

/**
 * Animated rooftop heraldic guild pennant (`mode: "swayY"`) fluttering cleanly from a brass roof mast.
 */
function buildRooftopPennant(pivot: readonly [number, number, number], s = 1.0): AnimatedSubPart {
  const m = new MeshComposer();
  // Brass mounting collar wrapping the mast at local origin (0, 0, 0)
  centeredCyl(m, 0.08 * s, 0.08 * s, 0.30 * s, 6, PALETTE.brass, 0, 0, 0);
  // Two gently angled crimson banner segments creating a subtle wind-wave silhouette
  centeredBox(m, 0.46 * s, 0.30 * s, 0.045 * s, PALETTE.clothCrimson, 0.26 * s, 0, 0.02 * s, 0, 0.12, 0);
  centeredBox(m, 0.46 * s, 0.055 * s, 0.055 * s, PALETTE.brass, 0.26 * s, 0.12 * s, 0.02 * s, 0, 0.12, 0);
  centeredBox(m, 0.46 * s, 0.055 * s, 0.055 * s, PALETTE.brass, 0.26 * s, -0.12 * s, 0.02 * s, 0, 0.12, 0);
  centeredBox(m, 0.42 * s, 0.22 * s, 0.04 * s, PALETTE.clothCrimson, 0.66 * s, 0.01 * s, -0.02 * s, 0, -0.16, 0);
  // Swallowtail gold finial tip
  octa(m, 0.10 * s, PALETTE.brass, 0.90 * s, 0.01 * s, -0.05 * s, 1.4, 0.85, 0.45, 0);

  return {
    geometry: m.build(),
    pivot,
    mode: "swayY",
  };
}

/** Wooden dye vat brimming with rich dyed liquid. */
function dyeVat(body: MeshComposer, x: number, y: number, z: number, dyeHex: number): void {
  body.cyl(0.34, 0.30, 0.44, 6, PALETTE.timberMid, x, y, z);
  openCyl(body, 0.35, 0.35, 0.06, 6, PALETTE.iron, x, y + 0.12, z);
  openCyl(body, 0.35, 0.35, 0.06, 6, PALETTE.iron, x, y + 0.33, z);
  body.cyl(0.29, 0.29, 0.05, 6, dyeHex, x, y + 0.42, z);
}

/** Small wooden wheelbarrow prop for kilns / bakeries / yards. */
function wheelbarrow(body: MeshComposer, x: number, y: number, z: number, loadHex: number, ry = 0): void {
  const put = (w: number, h: number, d: number, col: number, lx: number, ly: number, lz: number) => {
    const [wx, wz] = rotXZ(x, z, lx, lz, ry);
    body.box(w, h, d, col, wx, y + ly, wz, ry);
  };
  put(0.46, 0.24, 0.56, PALETTE.timberMid, 0, 0.20, 0);
  put(0.38, 0.12, 0.44, loadHex, 0, 0.38, 0);
  put(0.06, 0.06, 0.88, PALETTE.timberDark, -0.18, 0.18, -0.10);
  put(0.06, 0.06, 0.88, PALETTE.timberDark, 0.18, 0.18, -0.10);
  put(0.06, 0.20, 0.06, PALETTE.timberDark, -0.18, 0, -0.26);
  put(0.06, 0.20, 0.06, PALETTE.timberDark, 0.18, 0, -0.26);
  const [wx, wz] = rotXZ(x, z, 0, 0.36, ry);
  centeredCyl(body, 0.16, 0.16, 0.07, 6, PALETTE.timberDark, wx, y + 0.16, wz, 0, ry, Math.PI * 0.5);
}

/** Carved wooden table & chairs furniture display for Joinery. */
function furnitureDisplay(body: MeshComposer, x: number, y: number, z: number): void {
  // Carved timber table
  body.box(0.86, 0.08, 0.52, ACCENT.timberPale, x, y + 0.44, z);
  for (const sx of [-0.35, 0.35]) {
    for (const sz of [-0.19, 0.19]) {
      body.box(0.07, 0.44, 0.07, PALETTE.timberMid, x + sx, y, z + sz);
    }
  }
  // Two matching high-back wooden chairs flanking the table
  for (const cx of [x - 0.68, x + 0.68]) {
    body.box(0.30, 0.06, 0.30, PALETTE.timberLight, cx, y + 0.26, z);
    body.box(0.06, 0.26, 0.06, PALETTE.timberDark, cx - 0.11, y, z - 0.11);
    body.box(0.06, 0.26, 0.06, PALETTE.timberDark, cx + 0.11, y, z - 0.11);
    body.box(0.06, 0.26, 0.06, PALETTE.timberDark, cx - 0.11, y, z + 0.11);
    body.box(0.06, 0.26, 0.06, PALETTE.timberDark, cx + 0.11, y, z + 0.11);
    body.box(0.30, 0.34, 0.06, PALETTE.timberMid, cx, y + 0.30, z - 0.12);
  }
}

function finalize(
  id: string,
  body: MeshComposer,
  roof: MeshComposer,
  bounds: { width: number; depth: number; height: number },
  animated?: AnimatedSubPart,
): AssetBundle {
  return {
    id,
    body: body.build(),
    roof: roof.build(),
    ...(animated ? { animated } : {}),
    bounds,
  };
}

function buildHouseL1(): AssetBundle { return buildResidence("houseL1", 4.4, 4.4, 3.6); }
function buildHouseL2(): AssetBundle { return buildResidence("houseL2", 5.2, 5, 4.4); }
function buildHouseL3(): AssetBundle { return buildResidence("houseL3", 6, 5.8, 5.2); }
function buildHouseL4(): AssetBundle { return buildResidence("houseL4", 6.8, 6.6, 5.8); }
function buildGreatHouse(): AssetBundle { return buildResidence("greatHouse", 7.4, 7.4, 6.6); }
function buildGuildHallL1(): AssetBundle { return buildResidence("guildHallL1", 8, 8, 6.7); }
function buildGuildHallL2(): AssetBundle { return buildResidence("guildHallL2", 9.2, 8.8, 7.6); }
function buildGuildHallL3(): AssetBundle { return buildResidence("guildHallL3", 10.4, 9.8, 9.2); }
function buildBakeryL1(): AssetBundle { return buildProduction("bakeryL1", 5.4, 5.4, 6.8, "spinZ"); }
function buildBakeryL2(): AssetBundle { return buildProduction("bakeryL2", 6, 5.8, 7.6, "spinZ"); }
function buildBakeryL3(): AssetBundle { return buildProduction("bakeryL3", 6.6, 6.4, 8.4, "spinZ"); }
function buildWeaveryL1(): AssetBundle { return buildProduction("weaveryL1", 5.4, 5.2, 3.8); }
function buildWeaveryL2(): AssetBundle { return buildProduction("weaveryL2", 6, 5.8, 4.4, "spinZ"); }
function buildWeaveryL3(): AssetBundle { return buildProduction("weaveryL3", 6.6, 6.4, 5, "spinZ"); }
function buildKilnL1(): AssetBundle { return buildProduction("kilnL1", 5.4, 5.2, 5.65); }
function buildKilnL2(): AssetBundle { return buildProduction("kilnL2", 6, 5.8, 6.4); }
function buildKilnL3(): AssetBundle { return buildProduction("kilnL3", 6.6, 6.4, 7.25); }
function buildJoineryL1(): AssetBundle { return buildProduction("joineryL1", 5.4, 5.2, 3.8); }
function buildJoineryL2(): AssetBundle { return buildProduction("joineryL2", 6.2, 6, 5.6, "swayY"); }
function buildJoineryL3(): AssetBundle { return buildProduction("joineryL3", 6.6, 6.4, 6.4, "swayY"); }
function buildWineryL1(): AssetBundle { return buildProduction("wineryL1", 5.4, 5.2, 3.8); }
function buildWineryL2(): AssetBundle { return buildProduction("wineryL2", 6, 5.8, 4.6); }
function buildWineryL3(): AssetBundle { return buildProduction("wineryL3", 6.6, 6.4, 6); }
// ================================================================ 8. ROUND 9 MEGACOMPLEXES (10^2 / 10^3 Endgame Landmarks)

/** Animated sparkling courtyard fountain water jet (`mode: "bobY"`) for `megaResidential`. */
function buildFountainJet(pivot: readonly [number, number, number]): AnimatedSubPart {
  const m = new MeshComposer();
  octa(m, 0.13, 0x89d9e2, 0, 0.04, 0, 0.85, 1.45, 0.85, 0.2);
  octa(m, 0.09, 0xd8f5f8, 0.09, 0.16, 0.06, 0.9, 1.0, 0.9, 0.7);
  octa(m, 0.09, 0xd8f5f8, -0.09, 0.14, -0.06, 0.9, 1.0, 0.9, 1.3);
  return {
    geometry: m.build(),
    pivot,
    mode: "bobY",
  };
}

/** Twin staggered heraldic banners fluttering together around a central acropolis mast (`mode: "swayY"`). */
function buildTwinAcropolisBanners(pivot: readonly [number, number, number]): AnimatedSubPart {
  const m = new MeshComposer();
  // Upper gilded royal crimson banner
  centeredCyl(m, 0.075, 0.075, 0.46, 6, PALETTE.brass, 0, 0, 0);
  centeredBox(m, 0.44, 0.24, 0.045, PALETTE.clothCrimson, 0.25, 0.11, 0.02, 0, 0.12, 0);
  centeredBox(m, 0.44, 0.045, 0.055, PALETTE.brass, 0.25, 0.21, 0.02, 0, 0.12, 0);
  centeredBox(m, 0.40, 0.18, 0.04, PALETTE.clothCrimson, 0.63, 0.12, -0.02, 0, -0.16, 0);
  octa(m, 0.09, PALETTE.brass, 0.86, 0.12, -0.05, 1.35, 0.8, 0.45, 0);

  // Lower slightly trailing ochre/gold companion standard
  centeredBox(m, 0.38, 0.20, 0.045, PALETTE.clothOchre, 0.22, -0.14, -0.02, 0, -0.14, 0);
  centeredBox(m, 0.38, 0.04, 0.055, PALETTE.brass, 0.22, -0.22, -0.02, 0, -0.14, 0);
  centeredBox(m, 0.34, 0.15, 0.04, PALETTE.clothOchre, 0.54, -0.13, 0.02, 0, 0.15, 0);
  octa(m, 0.08, PALETTE.brass, 0.74, -0.13, 0.05, 1.3, 0.75, 0.45, 0);

  return {
    geometry: m.build(),
    pivot,
    mode: "swayY",
  };
}

/**
 * 1. Grand Roman/Mediterranean Insula Quarter (`×100 / ×1,000` Houses).
 * 4-story terraced U-shaped urban apartment block with ground-floor stone colonnaded arcade,
 * warm cream/ochre plaster upper floors, recessed arched shuttered window rows, terracotta
 * cornice bands, hipped tiled roofs (`roof`), twin corner loggia belvedere towers, and a
 * sunlit courtyard fountain + cypresses (`animated` sparkling fountain water jet).
 */
export function buildMegaResidential(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // Grand dressed-stone insula terrace plinth + broad front courtyard steps
  body.plinth(5.22, 5.18, 0.34, PALETTE.stoneMid, 0, 0, 0);
  body.box(1.90, 0.16, 0.34, PALETTE.stoneLight, 0, 0, 2.50);
  const baseY = 0.34;

  // Rear 4-story grand terraced insula main block (y = 0.34..3.86)
  // Ground-floor stone colonnaded arcade base (y = 0.34..1.46)
  body.box(4.68, 1.12, 1.54, PALETTE.stoneLight, 0, baseY, -1.60);
  body.box(3.40, 0.94, 0.12, PALETTE.windowDark, 0, baseY + 0.04, -0.82);
  for (const cx of [-1.52, -0.76, 0, 0.76, 1.52]) {
    classicalColumn(body, cx, baseY, -0.74, 0.085, 1.10);
  }
  body.box(4.78, 0.14, 1.66, PALETTE.terracotta, 0, baseY + 1.10, -1.58);

  // Stories 2 & 3 warm ochre-cream plaster block with terracotta cornice divider
  body.box(4.60, 1.66, 1.48, PALETTE.plasterCream, 0, baseY + 1.24, -1.62);
  body.box(4.74, 0.12, 1.62, PALETTE.terracotta, 0, baseY + 2.02, -1.62);
  body.box(4.74, 0.12, 1.62, PALETTE.stoneLight, 0, baseY + 2.86, -1.62);

  // Story 4 terraced penthouse setback (y = 3.24..3.88)
  body.box(3.10, 0.64, 1.24, PALETTE.plasterWarm, 0, baseY + 2.98, -1.64);
  hippedRoofWithEaves(body, roof, 3.10, baseY + 3.62, 1.24, 0.84, 0, -1.64, {
    ridgeW: 1.75,
    ridgeD: 0.18,
    overhang: 0.34,
    corniceColor: PALETTE.terracotta,
    ridgeColor: PALETTE.timberDark,
  });

  // Recessed shuttered apartment window rows across Stories 2, 3, and 4 (front + rear articulated!)
  for (const wx of [-1.36, -0.46, 0.46, 1.36]) {
    framedWindow(body, wx, baseY + 1.42, -0.88, 0.36, 0.44, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 2.26, -0.88, 0.36, 0.44, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  }
  for (const wx of [-0.90, 0, 0.90]) {
    framedWindow(body, wx, baseY + 1.42, -2.36, 0.38, 0.44, "-z");
    framedWindow(body, wx, baseY + 2.26, -2.36, 0.38, 0.44, "-z");
  }
  for (const wx of [-0.95, 0, 0.95]) {
    framedWindow(body, wx, baseY + 3.08, -1.02, 0.38, 0.40, "+z", { sillColor: PALETTE.terracotta });
  }
  // Small corbelled brick chimney on main roof
  corbelledChimney(body, -0.92, baseY + 3.55, -2.02, 0.30, 1.02, PALETTE.brickWarm);

  // Twin corner 5-story loggia belvedere towers at back-left & back-right (apex ~5.06 <= 5.2!)
  for (const sx of [-1, 1]) {
    const tx = sx * 1.82;
    const tz = -1.78;
    body.box(1.16, 4.02, 1.16, PALETTE.plasterWarm, tx, baseY, tz);
    body.box(1.24, 0.10, 1.24, PALETTE.terracotta, tx, baseY + 2.04, tz);
    body.box(1.24, 0.10, 1.24, PALETTE.stoneLight, tx, baseY + 3.18, tz);
    // Recessed open belvedere loggia openings on top story
    body.box(0.68, 0.56, 1.20, PALETTE.windowDark, tx, baseY + 3.32, tz);
    body.box(1.20, 0.56, 0.68, PALETTE.windowDark, tx, baseY + 3.32, tz);
    hippedRoofWithEaves(body, roof, 1.16, baseY + 4.02, 1.16, 0.62, tx, tz, {
      ridgeW: 0.14,
      ridgeD: 0.14,
      overhang: 0.28,
      corniceColor: PALETTE.stoneLight,
      ridgeColor: PALETTE.terracotta,
    });
    octa(body, 0.08, PALETTE.brass, tx, baseY + 4.74, tz, 0.85, 1.35, 0.85);
  }

  // Twin flanking 3-story colonnaded courtyard wings (left & right along Z)
  for (const sx of [-1, 1]) {
    const wx = sx * 1.74;
    // Stone ground arcade + 2 plaster apartment stories
    body.box(1.28, 1.06, 2.75, PALETTE.stoneLight, wx, baseY, 0.68);
    body.box(1.24, 1.72, 2.70, PALETTE.plasterCream, wx, baseY + 1.06, 0.68);
    body.box(1.34, 0.11, 2.80, PALETTE.terracotta, wx, baseY + 1.06, 0.68);
    body.box(1.34, 0.10, 2.80, PALETTE.terracotta, wx, baseY + 1.92, 0.68);
    // Inner courtyard peristyle arcade columns facing the fountain
    for (const cz of [-0.15, 0.68, 1.50]) {
      classicalColumn(body, sx * 1.04, baseY, cz, 0.075, 1.05);
    }
    body.box(0.18, 0.12, 2.25, PALETTE.stoneLight, sx * 1.04, baseY + 1.04, 0.68);
    // Front street-facing shuttered windows + outer facade windows
    framedWindow(body, wx, baseY + 1.28, 2.03, 0.42, 0.44, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 2.12, 2.03, 0.42, 0.44, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
    for (const wz of [-0.05, 1.15]) {
      framedWindow(body, wx + sx * 0.62, baseY + 1.28, wz, 0.40, 0.42, sx > 0 ? "+x" : "-x");
      framedWindow(body, wx + sx * 0.62, baseY + 2.12, wz, 0.40, 0.42, sx > 0 ? "+x" : "-x");
    }
    hippedRoofWithEaves(body, roof, 1.24, baseY + 2.78, 2.70, 0.68, wx, 0.68, {
      ridgeW: 0.18,
      ridgeD: 1.72,
      overhang: 0.28,
      corniceColor: PALETTE.stoneLight,
    });
  }

  // Front stone courtyard gateway parapet + central turquoise fountain + cypresses
  for (const sx of [-1, 1]) {
    body.box(0.76, 0.56, 0.20, PALETTE.stoneMid, sx * 0.96, baseY, 2.22);
    body.box(0.82, 0.08, 0.26, PALETTE.stoneLight, sx * 0.96, baseY + 0.56, 2.22);
    body.box(0.26, 0.78, 0.26, PALETTE.stoneLight, sx * 0.56, baseY, 2.22);
    octa(body, 0.085, PALETTE.terracotta, sx * 0.56, baseY + 0.86, 2.22);
  }
  body.box(1.26, 0.14, 0.30, PALETTE.stoneLight, 0, baseY + 0.74, 2.22);

  courtyardFountain(body, 0, baseY, 0.86, 1.04);
  cypressTree(body, -0.76, baseY, 1.74, 1.48, true);
  cypressTree(body, 0.76, baseY, 1.74, 1.48, true);

  const animated = buildFountainJet([0, baseY + 0.82, 0.86]);

  const rear=elevation(body,{x:0,z:-1.6,w:4.68,d:1.54},2);
  for(const u of [-1.76,-.584,.584,1.76])insetLight(rear,u,.618,.538,.591);
  for(const dir of sides) {
    const tower=elevation(body,{x:dir*1.82,z:-1.78,w:1.16,d:1.16},dir>0?1:3);
    for(const y of [.64,1.63,2.669])insetLight(tower,0,y,.474,.564);
    const wing={x:dir*1.74,z:.68,w:1.28,d:2.75};
    for(const u of [-.61,.61])insetLight(elevation(body,wing,dir>0?1:3),u,.631,.483,.55);
    insetLight(elevation(body,wing,0),0,.628,.44,.55);
  }
  const attic=elevation(body,{x:0,z:-1.64,w:3.1,d:1.24},2);
  for(const u of [-.85,0,.85]) {
    attic.rect(u,3.456,.011,.41,.327,glass);
    attic.rect(u,3.456,.026,.041,.327,walnut);
    attic.rect(u,3.411,.033,.52,.052,PORT.shade);
  }
  return finalize("megaResidential", body, roof, { width: 5.4, depth: 5.4, height: 5.2 }, animated);
}

/**
 * 2. Grand Manufactory & Foundry Campus (`×100 / ×1,000` Workshops).
 * Multi-hall industrial complex with lofty gabled clerestory main hall (`roof`), glowing foundry
 * arches, twin tall tapered limestone-collared red-brick kiln chimneys, side forge annex +
 * rooftop water cistern, animated courtyard timber gantry crane (`swayY`), and trade freight dock.
 */
export function buildMegaWorkshop(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // Heavy dressed-stone industrial compound plinth + front timber loading dock
  body.plinth(5.42, 5.18, 0.34, PALETTE.stoneDark, 0, 0, 0);
  const baseY = 0.34;

  // Lofty gabled clerestory main manufactory hall (left-rear, y = 0.34..2.84)
  const hx = -0.80;
  const hz = -0.88;
  timberFramedBox(body, 3.45, 2.50, 2.35, hx, baseY, hz, {
    wallColor: PALETTE.plasterWarm,
    lowerStoneH: 1.08,
    lowerColor: PALETTE.stoneMid,
    midBeamY: 1.18,
    postSize: 0.16,
  });
  // Twin glowing arched foundry hearths + arched workshop portal on front facade
  glowingFirebox(body, hx - 0.98, baseY + 0.06, hz + 1.16, 0.64, 0.64);
  glowingFirebox(body, hx + 0.98, baseY + 0.06, hz + 1.16, 0.64, 0.64);
  archedDoorway(body, hx, baseY, hz + 1.175, 0.74, 1.08, "+z", {
    frameColor: PALETTE.stoneLight,
    doorColor: PALETTE.timberDark,
  });
  // Upper story factory window band
  for (const wx of [hx - 1.05, hx, hx + 1.05]) {
    framedWindow(body, wx, baseY + 1.54, hz + 1.175, 0.54, 0.56, "+z");
  }
  overhangingGableRoof(body, roof, 3.45, baseY + 2.50, 2.35, 1.04, hx, hz, 0, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.22,
    gableOver: 0.18,
  });

  // Elevated full-length clerestory lantern monitor crowning the main hall (peak ~4.68)
  body.box(2.45, 0.58, 1.08, PALETTE.plasterCream, hx, baseY + 3.30, hz);
  body.box(2.24, 0.30, 1.14, PALETTE.windowDark, hx, baseY + 3.44, hz);
  overhangingGableRoof(body, roof, 2.45, baseY + 3.86, 1.08, 0.44, hx, hz, 0, {
    wallColor: PALETTE.plasterCream,
    eaveOver: 0.16,
    gableOver: 0.12,
    thickness: 0.09,
    bargeboards: false,
  });

  // Side vaulted brick forge annex + elevated wooden water cistern on +X
  body.box(1.52, 1.58, 2.15, PALETTE.brickWarm, 1.76, baseY, -0.92);
  body.box(1.58, 0.10, 2.22, PALETTE.stoneLight, 1.76, baseY + 1.54, -0.92);
  centeredBox(roof, 1.66, 0.11, 2.34, PALETTE.whiteRoofBase, 1.78, baseY + 1.82, -0.92, 0, 0, -0.22);
  // Wooden water cistern on heavy timber cradle beside the forge
  for (const [cx, cz] of [
    [1.46, -0.58],
    [2.06, -0.58],
    [1.46, -1.24],
    [2.06, -1.24],
  ] as const) {
    body.box(0.10, 0.62, 0.10, PALETTE.timberDark, cx, baseY + 1.64, cz);
  }
  body.cyl(0.46, 0.48, 0.86, 8, PALETTE.timberMid, 1.76, baseY + 2.20, -0.91);
  openCyl(body, 0.50, 0.50, 0.08, 8, PALETTE.iron, 1.76, baseY + 2.42, -0.91);
  openCyl(body, 0.50, 0.50, 0.08, 8, PALETTE.iron, 1.76, baseY + 2.86, -0.91);
  body.cyl(0.40, 0.40, 0.05, 8, PALETTE.waterBlue, 1.76, baseY + 3.04, -0.91);

  // Twin tall tapered limestone-collared red-brick kiln chimneys (heights ~5.26 and ~4.68 <= 5.4!)
  collaredKilnFlue(body, -2.14, baseY, -2.02, 4.72, 0.36, 0.21);
  collaredKilnFlue(body, 2.02, baseY, -2.02, 4.14, 0.34, 0.20);

  // Courtyard heavy-timber gantry jib crane (`animated`, `mode: "swayY"`)
  const craneX = 1.52;
  const craneZ = 0.86;
  const mastTopY = baseY + 2.82;
  body.plinth(1.04, 1.04, 0.42, PALETTE.stoneDark, craneX, baseY, craneZ);
  body.box(0.24, 2.42, 0.24, PALETTE.timberDark, craneX, baseY + 0.42, craneZ);
  for (const [ox, oz, rx, rz] of [
    [0.22, 0, 0, 0.42],
    [-0.22, 0, 0, -0.42],
    [0, 0.22, -0.42, 0],
    [0, -0.22, 0.42, 0],
  ] as const) {
    centeredBox(body, 0.09, 0.72, 0.09, PALETTE.timberMid, craneX + ox, baseY + 0.72, craneZ + oz, rx, 0, rz);
  }
  // Swept boom bounds: X in [1.52±1.14]=[0.38,2.66] <= ±2.80; Z in [0.86-0.78, 0.86+1.16]=[0.08,2.02] <= ±2.70; Y <= 4.22 <= 5.4
  const animated = buildJibCraneBoom(1.06, 0.90, 1.48, [craneX, mastTopY, craneZ]);

  // Front timber freight loading dock packed with barrels, crates, amphorae, bricks & dyed cloth rack
  body.box(2.55, 0.22, 1.24, PALETTE.timberMid, -0.82, baseY, 1.66);
  oakBarrel(body, -1.68, baseY + 0.22, 1.42, 0.96, false);
  oakBarrel(body, -1.16, baseY + 0.22, 1.44, 0.96, false);
  oakBarrel(body, -1.42, baseY + 0.22, 1.94, 0.96, true, 0.15);
  woodenCrate(body, -0.32, baseY + 0.22, 1.46, 0.50, 0.08);
  woodenCrate(body, 0.18, baseY + 0.22, 1.54, 0.44, -0.14);
  woodenCrate(body, -0.24, baseY + 0.72, 1.48, 0.38, 0.28);
  terracottaPot(body, 0.56, baseY, 2.02, 1.05);
  terracottaPot(body, 0.90, baseY, 2.12, 0.95);
  brickPallet(body, 1.68, baseY, 1.96, 3, 0.04);
  clothDryingRack(body, -2.26, baseY, 1.22, 1.65, 1.38, Math.PI * 0.5, [PALETTE.clothTeal, PALETTE.clothCrimson]);

  const foundry={x:hx,z:hz,w:3.45,d:2.35};
  for(const side of [2,3]) {
    const f=elevation(body,foundry,side);
    for(const y of [.615,1.842])for(const u of side===2?[-.997,-.16,.674]:[-.576,.576])
      insetLight(f,u,y,.438,.554,true,cedar);
  }
  const forge={x:1.76,z:-.92,w:1.52,d:2.15};
  for(const side of [0,1,2]) {
    const f=elevation(body,forge,side);
    for(const u of side===1?[-.484,.484]:side===0?[-.339,.339]:[.325])
      insetLight(f,u,.676,.391,.698,true,PORT.bronze);
  }
  for(const side of [1,3])insetLight(elevation(body,foundry,side),0,3.03,.403,.296,true,cedar);
  insetLight(elevation(body,foundry,1),0,2.234,.384,.328,true,cedar);
  return finalize("megaWorkshop", body, roof, { width: 5.6, depth: 5.4, height: 5.4 }, animated);
}

/**
 * 3. Grand Estate & Granary Compound (`×100 / ×1,000` Extractors).
 * Monumental walled agricultural/resource compound with twin cylindrical domed limestone granary
 * silos (`roof` on domes & storage pavilion), arched stone storage colonnade, terraced cultivated
 * golden-wheat, blue-flax & timber yard, and an animated elevated estate windmill (`spinZ`).
 */
export function buildMegaExtractor(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // Walled limestone estate compound plinth
  body.plinth(5.42, 5.18, 0.32, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.32;

  // Low perimeter stone estate walls with arched front gate piers
  for (const sx of [-1, 1]) {
    body.box(1.90, 0.48, 0.20, PALETTE.stoneMid, sx * 1.56, baseY, 2.32);
    body.box(1.96, 0.07, 0.26, PALETTE.stoneLight, sx * 1.56, baseY + 0.48, 2.32);
    body.box(0.28, 0.72, 0.28, PALETTE.stoneLight, sx * 0.62, baseY, 2.32);
    octa(body, 0.085, PALETTE.brass, sx * 0.62, baseY + 0.80, 2.32);
  }
  body.box(1.38, 0.12, 0.34, PALETTE.stoneLight, 0, 0, 2.48);

  // Twin cylindrical domed limestone granary silos (rear-left, with agent-colored domed caps!)
  for (const sx of [-1.72, -0.18]) {
    const sz = -1.48;
    body.cyl(0.74, 0.80, 0.46, 8, PALETTE.stoneDark, sx, baseY, sz, 0, Math.PI / 8);
    body.cyl(0.68, 0.72, 1.92, 8, PALETTE.plasterWarm, sx, baseY + 0.46, sz, 0, Math.PI / 8);
    openCyl(body, 0.73, 0.73, 0.09, 8, PALETTE.timberDark, sx, baseY + 1.05, sz, Math.PI / 8);
    openCyl(body, 0.72, 0.72, 0.09, 8, PALETTE.timberDark, sx, baseY + 1.82, sz, Math.PI / 8);
    body.cyl(0.76, 0.70, 0.14, 8, PALETTE.stoneLight, sx, baseY + 2.36, sz, 0, Math.PI / 8);
    roof.dome(0.75, 8, PALETTE.whiteRoofBase, sx, baseY + 2.48, sz, 0.94);
    body.cyl(0.03, 0.045, 0.26, 6, PALETTE.brass, sx, baseY + 3.16, sz);
    octa(body, 0.085, PALETTE.brass, sx, baseY + 3.45, sz, 0.85, 1.3, 0.85);
  }
  // Elevated stone gallery bridgeway linking the twin granary silos
  body.box(1.42, 0.52, 0.68, PALETTE.stoneLight, -0.95, baseY + 1.48, -1.48);

  // Arched stone storage colonnade pavilion fronting the granary silos
  const px = -1.04;
  const pz = -0.02;
  body.box(2.65, 1.56, 1.32, PALETTE.plasterCream, px, baseY, pz);
  body.box(2.30, 1.12, 0.14, PALETTE.windowDark, px, baseY + 0.04, pz + 0.64);
  for (const cx of [-2.12, -1.40, -0.68, 0.04]) {
    classicalColumn(body, cx, baseY, pz + 0.72, 0.08, 1.34);
  }
  body.box(2.74, 0.16, 1.52, PALETTE.stoneLight, px, baseY + 1.34, pz + 0.08);
  hippedRoofWithEaves(body, roof, 2.68, baseY + 1.56, 1.42, 0.74, px, pz + 0.04, {
    ridgeW: 1.45,
    ridgeD: 0.18,
    overhang: 0.30,
    corniceColor: PALETTE.stoneLight,
  });
  // Grain sacks & wine barrel sheltered in the colonnade
  flourSack(body, -1.78, baseY, pz + 0.94, 1.02);
  flourSack(body, -1.42, baseY, pz + 0.98, 0.95);
  oakBarrel(body, -0.34, baseY, pz + 0.96, 0.95, false);

  // Elevated estate stone windmill tower on rear-right (`+X`) + animated lattice sails (`spinZ`)
  const { axleY, axleZ } = buildWindmillTower(body, roof, 1.50, baseY, -1.16, {
    rBase: 0.90,
    rMid: 0.74,
    rTop: 0.58,
    baseH: 1.24,
    shaftH: 1.42,
    capH: 0.94,
    finial: true,
  });
  // Full 360° sweep check: X in [1.50±1.22]=[0.28,2.72] <= ±2.80; Y in [3.26±1.22]=[2.04,4.48] <= 4.8!
  const animated = buildWindmillSails(1.22, [1.50, axleY, axleZ]);

  // Terraced golden wheat & flowering cerulean-flax estate demonstration beds (front-right yard)
  const fx = 1.42;
  const fz = 1.18;
  body.box(1.96, 0.18, 1.54, PALETTE.stoneLight, fx, baseY, fz);
  body.box(1.80, 0.12, 1.38, PALETTE.soilDark, fx, baseY + 0.14, fz);
  // 4 sculpted golden wheat ridges
  for (let i = 0; i < 4; i++) {
    const rz = fz - 0.50 + i * 0.24;
    const col = i % 2 === 0 ? PALETTE.wheatRich : PALETTE.strawGold;
    body.box(1.66, 0.22 + (i % 2) * 0.04, 0.14, col, fx, baseY + 0.24, rz);
  }
  // 2 flowering cerulean flax rows along front terrace edge
  for (let i = 0; i < 2; i++) {
    const rz = fz + 0.42 + i * 0.18;
    body.box(1.64, 0.14, 0.10, PALETTE.flaxStem, fx, baseY + 0.24, rz);
    body.box(1.60, 0.08, 0.12, PALETTE.flaxBlue, fx, baseY + 0.36, rz);
  }

  // Stacked timber log yard + clay brick stack in front-left courtyard
  lumberStack(body, -1.52, baseY, 1.56, 1.56, 3, 0.04);
  brickPallet(body, -0.32, baseY, 1.66, 2, -0.08);

  for(const x of [-1.72,-.18])granaryVents(body,x,-1.48,.706,1.504,.602);
  const barn={x:px,z:pz,w:2.65,d:1.32};
  for(const side of [1,3]) insetLight(elevation(body,barn,side),0,.692,.444,.744,true,PORT.bronze);
  for(const side of [1,2,3]) {
    const f=elevation(body,{x:1.5,z:-1.16,w:1.478,d:1.478},side);
    insetLight(f,0,.574,.362,.524,true,cedar);
  }
  for(const u of [-.726,0,.726])insetLight(elevation(body,barn,2),u,.622,.428,.649,false,cedar);
  for(const sx of [-1.72,-.18]) {
    for(let i=0;i<4;i++) {
      const a=i*Math.PI/2+Math.PI/8;
      centeredBox(body,.065,.75,.065,PORT.bronze,sx+Math.sin(a)*.577,3.134,-1.48+Math.cos(a)*.577,-.612,a);
    }
  }
  return finalize("megaExtractor", body, roof, { width: 5.6, depth: 5.4, height: 4.8 }, animated);
}

/**
 * 4. Grand Guild Basilica & Acropolis (`×100 / ×1,000` Guild Halls).
 * Stepped marble-and-sandstone civic citadel with broad ceremonial staircase, double-tier
 * Corinthian portico, flanking colonnaded wings, grand central ribbed dome (`roof`) crowned
 * with a gilded finial cupola, and animated fluttering twin guild banners (`swayY`).
 */
export function buildMegaGuild(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // 3-tiered stepped marble-and-sandstone acropolis podium + broad ceremonial staircase
  body.box(5.88, 0.22, 5.72, PALETTE.stoneDark, 0, 0, 0);
  body.box(5.52, 0.20, 5.36, PALETTE.stoneMid, 0, 0.22, 0);
  body.box(5.16, 0.20, 5.00, PALETTE.plasterCream, 0, 0.42, 0);
  // Broad ceremonial front staircase projecting cleanly within depth=6.0 (±3.0)
  body.box(3.30, 0.20, 0.56, PALETTE.stoneLight, 0, 0, 2.70);
  body.box(2.96, 0.20, 0.40, PALETTE.stoneLight, 0, 0.20, 2.54);
  body.box(2.62, 0.20, 0.28, PALETTE.plasterCream, 0, 0.40, 2.40);
  // Twin bronze entrance braziers flanking the grand stairs
  for (const sx of [-1.72, 1.72]) {
    body.box(0.32, 0.54, 0.32, PALETTE.stoneLight, sx, 0.42, 2.42);
    body.cyl(0.18, 0.11, 0.18, 6, PALETTE.brass, sx, 0.96, 2.42);
    octa(body, 0.11, PALETTE.hearthGlow, sx, 1.22, 2.42, 0.85, 1.3, 0.85);
  }

  const baseY = 0.62;

  // Central basilica sanctuary core (y = 0.62..3.06)
  body.box(3.32, 2.44, 3.10, PALETTE.plasterCream, 0, baseY, -0.44);
  body.box(3.48, 0.18, 3.26, PALETTE.stoneLight, 0, baseY + 2.34, -0.44);
  // Monumental recessed double bronze sanctuary doors + brass molding
  archedDoorway(body, 0, baseY, 1.11, 1.18, 1.72, "+z", {
    frameColor: PALETTE.stoneLight,
    doorColor: ACCENT.bronzeDoor,
    step: false,
  });
  body.box(0.06, 1.64, 0.08, PALETTE.brass, 0, baseY + 0.04, 1.15);

  // Twin symmetrical flanking colonnaded wings (left & right)
  for (const sx of [-1, 1]) {
    const wx = sx * 2.04;
    body.box(1.16, 2.02, 3.20, PALETTE.plasterWarm, wx, baseY, -0.26);
    body.box(1.24, 0.14, 3.28, PALETTE.stoneLight, wx, baseY + 1.94, -0.26);
    // Front colonnade screen on each wing
    body.box(0.84, 1.30, 0.10, PALETTE.windowDark, wx, baseY + 0.06, 1.34);
    for (const ax of [-0.38, 0.38]) {
      classicalColumn(body, wx + ax, baseY, 1.44, 0.08, 1.56);
    }
    body.box(1.12, 0.16, 0.32, PALETTE.stoneLight, wx, baseY + 1.56, 1.38);
    for (const wz of [-1.05, 0.15]) {
      framedWindow(body, wx + sx * 0.58, baseY + 0.96, wz, 0.42, 0.72, sx > 0 ? "+x" : "-x", {
        sillColor: PALETTE.stoneLight,
      });
    }
    hippedRoofWithEaves(body, roof, 1.16, baseY + 2.02, 3.20, 0.68, wx, -0.26, {
      ridgeW: 0.18,
      ridgeD: 2.05,
      overhang: 0.24,
      corniceColor: PALETTE.stoneLight,
    });
  }

  // DOUBLE-TIER CORINTHIAN FRONT PORTICO (+Z face!)
  // Tier 1: 6 fluted limestone columns + wide carved entablature (y = 0.62..2.54)
  for (let i = 0; i < 6; i++) {
    const cx = -1.55 + (i / 5) * 3.10;
    classicalColumn(body, cx, baseY, 1.94, 0.105, 1.76);
  }
  body.box(3.52, 0.24, 1.06, PALETTE.stoneLight, 0, baseY + 1.76, 1.60);
  body.box(3.60, 0.08, 1.12, PALETTE.brass, 0, baseY + 2.00, 1.60);

  // Tier 2: 4 elevated upper Corinthian gallery columns + gilded policy pediment + gabled portico roof
  const t2Y = baseY + 2.08;
  for (let i = 0; i < 4; i++) {
    const cx = -1.14 + (i / 3) * 2.28;
    classicalColumn(body, cx, t2Y, 1.66, 0.09, 1.28);
  }
  body.box(2.74, 0.22, 0.94, PALETTE.stoneLight, 0, t2Y + 1.28, 1.36);
  overhangingGableRoof(body, roof, 1.10, t2Y + 1.50, 2.72, 0.74, 0, 1.32, Math.PI * 0.5, {
    wallColor: PALETTE.plasterCream,
    trimColor: PALETTE.stoneLight,
    eaveOver: 0.18,
    gableOver: 0.12,
    thickness: 0.11,
  });
  body.box(1.16, 0.34, 0.10, PALETTE.brass, 0, t2Y + 1.58, 1.90);

  // Grand central octagonal drum + RIBBED AGENT-COLORED DOME (`roof`) + gilded lantern cupola!
  const drumZ = -0.44;
  const drumY = baseY + 2.38;
  body.cyl(1.42, 1.48, 0.80, 8, PALETTE.plasterCream, 0, drumY, drumZ, 0, Math.PI / 8);
  body.cyl(1.52, 1.46, 0.14, 8, PALETTE.stoneLight, 0, drumY + 0.76, drumZ, 0, Math.PI / 8);
  // 8 recessed drum clerestory windows + classical pilasters around the rotunda
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const wx = Math.sin(a) * 1.38;
    const wz = drumZ + Math.cos(a) * 1.38;
    centeredBox(body, 0.38, 0.44, 0.10, PALETTE.windowDark, wx, drumY + 0.38, wz, 0, a, 0);
    const pa = a + Math.PI / 8;
    centeredBox(body, 0.14, 0.78, 0.16, PALETTE.stoneLight, Math.sin(pa) * 1.44, drumY + 0.38, drumZ + Math.cos(pa) * 1.44, 0, pa, 0);
  }

  // Grand ribbed dome (y = 3.88..5.20) with 8 dual-segment curved marble dome ribs hugging the dome contour!
  const domeY = drumY + 0.88;
  roof.dome(1.48, 8, PALETTE.whiteRoofBase, 0, domeY, drumZ, 0.90);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    // Lower curved rib segment (steeper tangent hugging lower dome)
    centeredBox(body, 0.11, 0.74, 0.10, PALETTE.stoneLight, Math.sin(a) * 1.33, domeY + 0.36, drumZ + Math.cos(a) * 1.33, -0.34, a, 0);
    // Upper curved rib segment (flatter tangent sweeping cleanly into the cupola base)
    centeredBox(body, 0.10, 0.74, 0.10, PALETTE.stoneLight, Math.sin(a) * 0.91, domeY + 0.94, drumZ + Math.cos(a) * 0.91, -0.94, a, 0);
  }

  // Gilded lantern cupola + towering acropolis finial spire (top ~6.66 <= 6.8!)
  const cupY = domeY + 1.20;
  body.cyl(0.56, 0.62, 0.14, 8, PALETTE.stoneLight, 0, cupY, drumZ, 0, Math.PI / 8);
  body.cyl(0.42, 0.42, 0.44, 6, PALETTE.windowDark, 0, cupY + 0.14, drumZ);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    body.box(0.08, 0.46, 0.08, PALETTE.brass, Math.sin(a) * 0.48, cupY + 0.12, drumZ + Math.cos(a) * 0.48);
  }
  body.cyl(0.54, 0.50, 0.10, 8, PALETTE.stoneLight, 0, cupY + 0.56, drumZ);
  roof.cone(0.56, 0.32, 8, PALETTE.whiteRoofBase, 0, cupY + 0.66, drumZ, Math.PI / 8);
  body.cyl(0.04, 0.06, 0.52, 6, PALETTE.brass, 0, cupY + 0.92, drumZ);
  octa(body, 0.14, PALETTE.brass, 0, cupY + 1.46, drumZ, 0.9, 1.35, 0.9);

  // Twin vertical heraldic district banners flanking the ceremonial staircase (`roof` layer!)
  for (const sx of [-2.30, 2.30]) {
    body.box(0.32, 0.22, 0.32, PALETTE.stoneLight, sx, baseY, 2.18);
    body.cyl(0.04, 0.05, 2.35, 6, PALETTE.timberDark, sx, baseY + 0.22, 2.18);
    body.box(0.50, 0.05, 0.05, PALETTE.brass, sx, baseY + 2.46, 2.18);
    roof.box(0.42, 1.05, 0.05, PALETTE.whiteRoofBase, sx, baseY + 1.40, 2.22);
  }

  // Twin staggered animated royal guild banners fluttering cleanly atop the acropolis spire (`swayY`)
  const animated = buildTwinAcropolisBanners([0, cupY + 1.15, drumZ]);

  const apse={x:0,z:-.44,w:3.32,d:3.10};
  const rear=elevation(body,apse,2);
  for(const u of [-1,0,1])insetLight(rear,u,1.027,.567,1.308,true,PORT.lapis);
  for(const s of sides) {
    const wing={x:s*2.04,z:-.26,w:1.16,d:3.2};
    insetLight(elevation(body,wing,2),0,1.035,.518,.883,true,PORT.lapis);
    for(const u of [-1.042,.206])insetLight(elevation(body,wing,s>0?1:3),u,.849,.383,.471,true,cedar);
    for(const t of [s*1.478,s*.505]) {
      rear.box(t,.62,.139,.133,2.118,.149,PORT.stone);
      rear.box(t,2.545,.139,.206,.143,.209,PORT.cornice);
    }
    const f=elevation(body,wing,s>0?1:3);
    for(const u of [-1.31,1.31])f.box(u,baseY,.065,.124,1.928,.13,PORT.shade);
  }
  rear.box(0,2.669,.174,3.368,.116,.42,PORT.lapis);
  rear.box(0,2.783,.174,3.452,.085,.471,PORT.stone);
  for(let i=0;i<8;i++) {
    const f=elevation(body,{x:0,z:drumZ,w:2.874,d:2.874},i/2);
    f.rect(0,drumY+.176,.007,.323,.395,glass);
    f.rect(0,drumY+.172,.013,.047,.398,PORT.gilt);
    f.rect(0,drumY+.32,.014,.353,.054,PORT.bronze);
  }
  return finalize("megaGuild", body, roof, { width: 6.0, depth: 6.0, height: 6.8 }, animated);
}

// ================================================================ 9. ROUND 10 MEDIEVAL-STEAMPUNK / SUMERPUNK LANDMARKS (Tier-4 ×500 & Tier-5 ×1,000+ Apex)

/** Wrap a sculpted multi-tuft hanging-garden botanical hedgerow & trailing foliage band around a ziggurat terrace edge. */
function hangingGardenRing(
  body: MeshComposer,
  cx: number,
  y: number,
  cz: number,
  w: number,
  d: number,
  band = 0.42,
  height = 0.34,
): void {
  const hw = w * 0.5;
  const hd = d * 0.5;
  const maxTufts = Math.max(3, Math.min(5, Math.round(Math.max(w, d) / 1.35)));
  // Sculpted organic shrub clusters seated in recessed stone planter rims along all 4 perimeter edges
  for (const sz of [-1, 1]) {
    sculptedHedgeStrip(body, cx, y, cz + sz * (hd - band * 0.45), w - 0.10, band, height * 1.18, {
      curb: true,
      maxTufts,
      bright: sz > 0,
      segs: 4,
    });
  }
  for (const sx of [-1, 1]) {
    sculptedHedgeStrip(body, cx + sx * (hw - band * 0.45), y, cz, band, Math.max(0.4, d - band * 2.1), height * 1.14, {
      curb: true,
      maxTufts: Math.max(2, maxTufts - 1),
      bright: sx > 0,
      segs: 4,
    });
  }
  // Soft rounded cascading corner foliage clusters draped over the cornice
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addFoliageTuft(
        body,
        0.22,
        height * 1.25,
        0.22,
        4,
        BOTANICAL_GREENS[2],
        cx + sx * (hw - 0.14),
        y - height * 0.10,
        cz + sz * (hd - 0.14),
        sx * 2.1 + sz * 3.3,
        0.64,
      );
    }
  }
}

/**
 * Sunlit Mesopotamian-Mediterranean stepped ziggurat masonry tier with rhythmic vertical pilaster ribs,
 * optional glazed royal-lapis inlaid frieze, brass cornice band, and crisp recessed dark-mullioned
 * clerestory windows framed by dressed limestone sills and lintels.
 */
function brassRibbedTier(
  body: MeshComposer,
  cx: number,
  y: number,
  cz: number,
  w: number,
  h: number,
  d: number,
  wallHex: number,
  ribHex: number,
  ribsPerSide: number,
  opts: {
    corniceHex?: number;
    friezeHex?: number;
    amberWindows?: boolean;
    windowBand?: boolean;
  } = {},
): void {
  body.box(w, h, d, wallHex, cx, y, cz);
  if (opts.friezeHex !== undefined) {
    const fh = Math.min(0.26, h * 0.14);
    body.box(w + 0.06, fh, d + 0.06, opts.friezeHex, cx, y + h - 0.08 - fh, cz);
  }
  body.box(w + 0.16, 0.12, d + 0.16, opts.corniceHex ?? PALETTE.brass, cx, y + h - 0.08, cz);

  const hw = w * 0.5;
  const hd = d * 0.5;
  const ribH = h - 0.08;
  for (let i = 0; i < ribsPerSide; i++) {
    const t = ribsPerSide > 1 ? i / (ribsPerSide - 1) - 0.5 : 0;
    const rx = t * (w - 0.34);
    const rz = t * (d - 0.34);
    body.box(0.14, ribH, 0.12, ribHex, cx + rx, y, cz + hd + 0.02);
    body.box(0.14, ribH, 0.12, ribHex, cx + rx, y, cz - hd - 0.02);
    body.box(0.12, ribH, 0.14, ribHex, cx + hw + 0.02, y, cz + rz);
    body.box(0.12, ribH, 0.14, ribHex, cx - hw - 0.02, y, cz + rz);
  }

  if (opts.amberWindows && ribsPerSide >= 3) {
    const wh = Math.min(0.84, h * 0.44);
    const wy = y + h * 0.30;
    body.box(w + 0.09, 0.06, d + 0.09, PALETTE.stoneLight, cx, wy - 0.04, cz);
    body.box(w + 0.09, 0.06, d + 0.09, PALETTE.stoneLight, cx, wy + wh - 0.01, cz);
    for (let i = 0; i < ribsPerSide - 1; i++) {
      const t = (i + 0.5) / (ribsPerSide - 1) - 0.5;
      const wx = t * (w - 0.34);
      const wz = t * (d - 0.34);
      body.box(0.24, wh, 0.05, PALETTE.windowDark, cx + wx, wy, cz + hd + 0.01);
      body.box(0.24, wh, 0.05, PALETTE.windowDark, cx + wx, wy, cz - hd - 0.01);
      body.box(0.05, wh, 0.24, PALETTE.windowDark, cx + hw + 0.01, wy, cz + wz);
      body.box(0.05, wh, 0.24, PALETTE.windowDark, cx - hw - 0.01, wy, cz + wz);
    }
  } else if (opts.windowBand) {
    const bh = Math.min(0.42, h * 0.22);
    const wy = y + h * 0.42;
    body.box(w - 0.42, bh, d + 0.05, PALETTE.windowDark, cx, wy, cz);
    body.box(w + 0.05, bh, d - 0.42, PALETTE.windowDark, cx, wy, cz);
    body.box(w + 0.10, 0.06, d + 0.10, PALETTE.stoneLight, cx, wy - 0.04, cz);
    body.box(w + 0.10, 0.06, d + 0.10, PALETTE.stoneLight, cx, wy + bh - 0.01, cz);
  }
}

/** Monumental angled exterior processional ziggurat ramp stairway with battered stone-and-brass cheek walls. */
function processionalRamp(
  body: MeshComposer,
  cx: number,
  yBottom: number,
  zBottom: number,
  yTop: number,
  zTop: number,
  width: number,
  ry = 0,
): void {
  const steps=Math.ceil((yTop-yBottom)/.235);
  const dy=(yTop-yBottom)/steps,dz=(zTop-zBottom)/steps;
  const half=width/2;
  const at=(u:number,y:number,z:number):Point=>[cx+Math.cos(ry)*u+Math.sin(ry)*z,y,Math.cos(ry)*z-Math.sin(ry)*u];
  for(let i=0;i<steps;i++) {
    const z=zBottom+i*dz,y=yBottom+i*dy;
    body.face(PORT.shade,at(-half,y,z),at(half,y,z),at(half,y+dy,z),at(-half,y+dy,z));
    body.face(PORT.cornice,at(-half,y+dy,z),at(half,y+dy,z),at(half,y+dy,z+dz),at(-half,y+dy,z+dz));
  }
  for(const s of sides) {
    const u=s*(half+.077),a=zBottom,k=zTop;
    const h=yTop-yBottom,run=a-k;
    const [x,,z]=at(u,0,(a+k)/2);
    centeredBox(body,.166,.201,Math.hypot(run,h),PORT.bronze,x,(yTop+yBottom)/2+.195,z,Math.atan2(h,run),ry);
    // Closed outer cheek, triangular inner haunch and projecting nose.
    for(const dir of sides) {
      const px=u+dir*.077;
      const outer=[at(px,yBottom,a),at(px,yBottom,k),at(px,yTop+.19,k),at(px,yBottom+.19,a)] as const;
      if(dir>0)body.face(PORT.ochre,...outer);
      else body.face(PORT.ochre,outer[3],outer[2],outer[1],outer[0]);
    }
    const [px,,pz]=at(u,0,a);
    body.box(.19,.328,.13,PORT.shade,px,yBottom,pz,ry);
  }
}

/** Animated sparkling twin waterfall / fountain cascades (`mode: "bobY"`) for `citadelResidential`. */
function buildGardenCascade(pivot: readonly [number, number, number]): AnimatedSubPart {
  const m = new MeshComposer();
  // Front-center Tier-1 fountain jet + flanking turquoise cascade droplets
  octa(m, 0.16, 0x86dce5, 0, -0.58, 2.75, 0.9, 1.5, 0.9, 0.2);
  octa(m, 0.12, 0xd8f6fa, 0.10, -0.34, 2.78, 0.9, 1.1, 0.9, 0.9);
  // Twin upper conservatory balcony shimmer plumes
  for (const sx of [-1.25, 1.25]) {
    octa(m, 0.14, 0x7fd6e0, sx, 1.05, 1.98, 0.85, 1.45, 0.85, sx * 0.4);
    octa(m, 0.10, 0xd8f6fa, sx, 1.26, 2.04, 0.9, 1.0, 0.9, 0.6);
  }
  return {
    geometry: m.build(),
    pivot,
    mode: "bobY",
  };
}

/** Giant animated geared bronze flywheel (`mode: "spinZ"`) for `citadelWorkshop`. */
function buildGearedFlywheel(r: number, pivot: readonly [number, number, number]): AnimatedSubPart {
  const m = new MeshComposer();

  // Riveted bronze central hub + iron axle shaft extending into cathedral wall
  centeredCyl(m, 0.34, 0.38, 0.32, 8, SUMER.brassBright, 0, 0, 0, Math.PI * 0.5, 0, 0);
  centeredCyl(m, 0.18, 0.18, 0.52, 6, PALETTE.iron, 0, 0, -0.14, Math.PI * 0.5, 0, 0);

  // 3 heavy cross-spoke bars (6 radial iron/bronze spokes)
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI;
    centeredBox(m, 0.16, r * 1.84, 0.12, PALETTE.iron, 0, 0, 0, 0, 0, a);
    centeredBox(m, 0.08, r * 1.76, 0.16, PALETTE.brass, 0, 0, 0.02, 0, 0, a);
  }

  // Outer 12-chord bronze flywheel rim + 12 bold protruding bronze gear teeth!
  const segs = 12;
  const chord = 2 * r * Math.sin(Math.PI / segs) + 0.06;
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const rx = Math.cos(a) * r;
    const ry = Math.sin(a) * r;
    centeredBox(m, 0.20, chord, 0.22, SUMER.bronzeBurnished, rx, ry, 0, 0, 0, a);
    // Bold exterior gear cog projecting radially outward
    const gx = Math.cos(a) * (r + 0.16);
    const gy = Math.sin(a) * (r + 0.16);
    centeredBox(m, 0.18, 0.18, 0.18, SUMER.brassBright, gx, gy, 0, 0, 0, a);
  }

  return {
    geometry: m.build(),
    pivot,
    mode: "spinZ",
  };
}

/** Animated vertical-axis medieval-steampunk brass-and-canvas wind turbine (`mode: "spinY"`) for `citadelExtractor`. */
function buildVerticalWindTurbine(r: number, h: number, pivot: readonly [number, number, number]): AnimatedSubPart {
  const m = new MeshComposer();

  // Tall central burnished-brass drive shaft + top gilded weather finial
  m.cyl(0.11, 0.14, h, 8, PALETTE.brass, 0, 0, 0);
  octa(m, 0.22, SUMER.brassBright, 0, h + 0.18, 0, 0.85, 1.45, 0.85);

  // Lower & upper 4-arm brass spider spokes supporting 4 curved medieval canvas turbine sails
  const yBot = h * 0.16;
  const yTop = h * 0.86;
  const sailH = yTop - yBot;
  const sailMidY = (yBot + yTop) * 0.5;

  for (const yArm of [yBot, yTop]) {
    centeredCyl(m, 0.22, 0.22, 0.14, 6, PALETTE.iron, 0, yArm, 0);
    centeredBox(m, r * 2.0, 0.08, 0.09, PALETTE.brass, 0, yArm, 0);
    centeredBox(m, 0.09, 0.08, r * 2.0, PALETTE.brass, 0, yArm, 0);
  }

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const sx = Math.cos(a) * r;
    const sz = Math.sin(a) * r;
    // Vertical brass spar + angled cream-canvas scoop sail + timber horizontal battens
    centeredCyl(m, 0.045, 0.045, sailH + 0.16, 6, SUMER.bronzeBurnished, sx, sailMidY, sz);
    const sailYaw = -a + 0.34;
    const ox = sx + Math.cos(a + Math.PI * 0.5) * 0.26;
    const oz = sz + Math.sin(a + Math.PI * 0.5) * 0.26;
    centeredBox(m, 0.06, sailH * 0.94, 0.62, PALETTE.clothCream, ox, sailMidY, oz, 0, sailYaw, 0);
    centeredBox(m, 0.09, 0.06, 0.66, PALETTE.timberDark, ox, yBot + sailH * 0.25, oz, 0, sailYaw, 0);
    centeredBox(m, 0.09, 0.06, 0.66, PALETTE.timberDark, ox, yBot + sailH * 0.75, oz, 0, sailYaw, 0);
  }

  return {
    geometry: m.build(),
    pivot,
    mode: "spinY",
  };
}

/**
 * 1. Sunlit Hanging-Garden Terraced Ziggurat Quarter (`×500` Houses — `citadelResidential`).
 * 4-tier stepped cream-travertine & dressed-sandstone urban ziggurat accented with refined glazed-lapis
 * friezes, draped with lush cascading hanging-garden hedges & terraced cypresses on every tier, arched
 * limestone colonnades, brass skybridges, twin sunlit sandstone corner watch-loggias (`roof`), and a
 * dark-mullioned Mediterranean belvedere conservatory crowned by an overhanging tiled hipped roof!
 */
export function buildCitadelResidential(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();
  const sandstoneWall = 0xd8c39d;

  // Stepped limestone urban podium + ceremonial entrance stairs
  body.box(7.24, 0.22, 7.24, PALETTE.stoneDark, 0, 0, 0);
  body.box(6.92, 0.18, 6.92, PALETTE.stoneLight, 0, 0.22, 0);
  body.box(2.40, 0.20, 0.56, PALETTE.stoneLight, 0, 0, 3.38);
  body.box(2.04, 0.18, 0.36, PALETTE.plasterCream, 0, 0.20, 3.24);
  const baseY = 0.40;

  // Tier 1: Grand Sunlit Sandstone Colonnaded Base (6.46 × 2.10 × 6.46, y = 0.40..2.50)
  brassRibbedTier(body, 0, baseY, 0, 6.46, 2.10, 6.46, PALETTE.plasterWarm, PALETTE.stoneLight, 6, {
    corniceHex: PALETTE.brass,
    friezeHex: SUMER.lapisDeep,
  });
  // Dressed stone base plinth molding + slim inlaid royal-lapis dado fillet + ground front colonnade
  body.box(6.54, 0.24, 6.54, PALETTE.stoneMid, 0, baseY, 0);
  body.box(6.56, 0.09, 6.56, SUMER.lapisDeep, 0, baseY + 0.24, 0);
  body.box(3.80, 1.42, 0.14, PALETTE.windowDark, 0, baseY + 0.04, 3.22);
  for (const cx of [-1.72, -0.86, 0, 0.86, 1.72]) {
    classicalColumn(body, cx, baseY, 3.32, 0.11, 1.56);
  }
  body.box(4.06, 0.18, 0.34, PALETTE.stoneLight, 0, baseY + 1.56, 3.26);
  // Front Tier-1 turquoise reflecting basin beneath the grand cascade
  courtyardFountain(body, 0, baseY + 2.10, 2.75, 0.84);
  hangingGardenRing(body, 0, baseY + 2.10, 0, 6.42, 6.42, 0.46, 0.36);

  // Terraced corner cypresses rising from Tier 1 hanging gardens
  for (const sx of [-2.78, 2.78]) {
    cypressTree(body, sx, baseY + 2.10, -2.78, 1.65, false);
  }

  // Tier 2: Sunlit Cream Travertine Terraced Residence Tier (4.86 × 1.95 × 4.86, y = 2.50..4.45)
  const t2Y = baseY + 2.10;
  brassRibbedTier(body, 0, t2Y, 0, 4.86, 1.95, 4.86, PALETTE.plasterCream, SUMER.sandstoneGold, 5, {
    corniceHex: PALETTE.brass,
    friezeHex: SUMER.lapisDeep,
    amberWindows: true,
  });
  hangingGardenRing(body, 0, t2Y + 1.95, 0, 4.82, 4.82, 0.42, 0.34);

  // Twin Sunlit Sandstone & Glazed-Lapis Frieze Corner Watch-Loggias + Brass-Railed Skybridges!
  for (const sx of [-1, 1]) {
    const lx = sx * 2.56;
    const lz = 2.48;
    body.box(1.30, 3.45, 1.30, sandstoneWall, lx, t2Y, lz);
    body.box(1.38, 0.12, 1.38, PALETTE.brass, lx, t2Y + 1.80, lz);
    body.box(1.34, 0.22, 1.34, SUMER.lapisDeep, lx, t2Y + 3.14, lz);
    body.box(1.38, 0.12, 1.38, PALETTE.stoneLight, lx, t2Y + 3.36, lz);
    // Shaded dark-mullioned open arched loggia bays near top
    body.box(1.36, 0.06, 1.36, PALETTE.stoneLight, lx, t2Y + 2.42, lz);
    body.box(0.76, 0.64, 1.34, PALETTE.windowDark, lx, t2Y + 2.48, lz);
    body.box(1.34, 0.64, 0.76, PALETTE.windowDark, lx, t2Y + 2.48, lz);
    body.box(0.11, 0.68, 1.38, PALETTE.stoneLight, lx, t2Y + 2.46, lz);
    body.box(1.38, 0.68, 0.11, PALETTE.stoneLight, lx, t2Y + 2.46, lz);
    hippedRoofWithEaves(body, roof, 1.30, t2Y + 3.45, 1.30, 0.86, lx, lz, {
      ridgeW: 0.16,
      ridgeD: 0.16,
      overhang: 0.30,
      corniceColor: PALETTE.brass,
      ridgeColor: SUMER.brassBright,
    });
    octa(body, 0.11, SUMER.brassBright, lx, t2Y + 4.44, lz, 0.85, 1.35, 0.85);

    // Ornate brass-railed skybridge connecting watch-loggia into Tier 3 gallery
    body.box(0.54, 0.14, 1.15, PALETTE.stoneLight, sx * 2.02, t2Y + 1.90, 1.88, -sx * 0.45);
    body.box(0.58, 0.24, 0.07, PALETTE.brass, sx * 2.02, t2Y + 2.04, 1.88, -sx * 0.45);
  }

  // Tier 3: Dressed Sandstone & Glazed-Lapis Frieze Upper Residence Terrace (3.42 × 1.85 × 3.42, y = 4.45..6.30)
  const t3Y = t2Y + 1.95;
  brassRibbedTier(body, 0, t3Y, 0, 3.42, 1.85, 3.42, sandstoneWall, PALETTE.stoneLight, 4, {
    corniceHex: PALETTE.brass,
    friezeHex: SUMER.lapisDeep,
    amberWindows: true,
  });
  hangingGardenRing(body, 0, t3Y + 1.85, 0, 3.38, 3.38, 0.36, 0.30);

  // Tier 4: Sunlit Mediterranean Belvedere Conservatory Pavilion (`roof` overhanging hipped cap, apex ~9.44 <= 9.6!)
  const t4Y = t3Y + 1.85;
  body.box(2.18, 1.66, 2.18, PALETTE.plasterCream, 0, t4Y, 0);
  body.box(2.26, 0.08, 2.26, PALETTE.stoneLight, 0, t4Y + 0.40, 0);
  // Crisp recessed dark-mullioned conservatory arches framed by travertine corner piers & burnished brass mullions
  body.box(1.78, 1.02, 2.22, PALETTE.windowDark, 0, t4Y + 0.48, 0);
  body.box(2.22, 1.02, 1.78, PALETTE.windowDark, 0, t4Y + 0.48, 0);
  body.box(0.10, 1.06, 2.26, PALETTE.brass, 0, t4Y + 0.46, 0);
  body.box(2.26, 1.06, 0.10, PALETTE.brass, 0, t4Y + 0.46, 0);
  body.box(2.24, 0.06, 2.24, PALETTE.brass, 0, t4Y + 1.18, 0);
  body.box(2.22, 0.16, 2.22, SUMER.lapisDeep, 0, t4Y + 1.50, 0);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      body.box(0.22, 1.66, 0.22, PALETTE.stoneLight, sx * 1.00, t4Y, sz * 1.00);
      body.box(0.10, 1.66, 0.10, PALETTE.brass, sx * 1.07, t4Y, sz * 1.07);
    }
  }
  hippedRoofWithEaves(body, roof, 2.22, t4Y + 1.66, 2.22, 1.04, 0, 0, {
    ridgeW: 0.26,
    ridgeD: 0.26,
    overhang: 0.42,
    corniceColor: PALETTE.brass,
    ridgeColor: SUMER.brassBright,
  });
  body.cyl(0.045, 0.065, 0.26, 6, SUMER.brassBright, 0, t4Y + 2.68, 0);
  octa(body, 0.11, SUMER.brassBright, 0, t4Y + 3.00, 0, 0.9, 1.30, 0.9);

  const animated = buildGardenCascade([0, baseY + 3.55, 0]);

  for(let side=0;side<4;side++) {
    const f=elevation(body,{x:0,z:0,w:6.46,d:6.46},side);
    for(let i=-2;i<=2;i++)if(side!==0||Math.abs(i)===2)
      insetLight(f,i*1.224,.948,.593,.761,true,PORT.lapis);
    for(const dir of sides)insetLight(elevation(body,{x:dir*2.56,z:2.48,w:1.3,d:1.3},side),
      0,t2Y+.352,.502,.935,true,verde);
  }
  return finalize("citadelResidential", body, roof, { width: 7.4, depth: 7.4, height: 9.6 }, animated);
}

/**
 * 2. Clockwork Brass Foundry & Steam-Kiln Cathedral (`×500` Workshops — `citadelWorkshop`).
 * Medieval-Steampunk industrial cathedral with buttressed sandstone-and-terracotta hall, riveted
 * copper/brass horizontal boiler drums, curving overhead brass steam pipes, 3 tall brass-banded
 * foundry chimneys, glowing warm-amber furnace arches, iron-and-glass clerestory roof (`roof`),
 * and a GIANT animated geared bronze flywheel (`spinZ`) mounted prominently on the facade!
 */
export function buildCitadelWorkshop(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // Heavy basalt-and-sandstone foundry foundation plinth
  body.box(7.38, 0.24, 7.16, PALETTE.stoneDark, 0, 0, 0);
  body.box(7.06, 0.20, 6.84, PALETTE.stoneMid, 0, 0.24, 0);
  const baseY = 0.44;

  // Main Buttressed Sandstone & Terracotta Foundry Cathedral Hall (x = -0.52, z = -0.35)
  const hx = -0.52;
  const hz = -0.35;
  const hw = 4.65;
  const hd = 4.35;
  const hh = 4.42;

  body.box(hw, 1.65, hd, PALETTE.brickWarm, hx, baseY, hz);
  body.box(hw - 0.08, hh - 1.65, hd - 0.08, PALETTE.plasterWarm, hx, baseY + 1.65, hz);
  body.box(hw + 0.16, 0.16, hd + 0.16, PALETTE.brass, hx, baseY + 1.62, hz);
  body.box(hw + 0.18, 0.16, hd + 0.18, PALETTE.iron, hx, baseY + hh - 0.10, hz);

  // Heavy stepped stone flying buttresses along both flanks + iron straps
  for (const sx of [-1, 1]) {
    for (const bz of [-1.75, -0.35, 1.05]) {
      const bx = hx + sx * (hw * 0.5 + 0.18);
      body.box(0.42, 2.25, 0.44, PALETTE.stoneMid, bx, baseY, hz + bz);
      body.box(0.32, 1.85, 0.34, PALETTE.stoneLight, bx - sx * 0.05, baseY + 2.25, hz + bz);
      body.box(0.36, 0.10, 0.38, PALETTE.brass, bx - sx * 0.05, baseY + 4.08, hz + bz);
    }
  }

  // 3 warm glowing amber-orange furnace arches across the cathedral ground facade
  for (const fx of [hx - 1.48, hx, hx + 1.48]) {
    glowingFirebox(body, fx, baseY + 0.08, hz + hd * 0.5 - 0.02, 0.84, 1.12);
  }
  // Shaded recessed gothic/industrial clerestory windows on the cathedral flanks framed by stone sills & iron mullions
  for (const sx of [-1, 1]) {
    for (const wz of [-1.05, 0.35]) {
      body.box(0.08, 1.45, 0.62, PALETTE.windowDark, hx + sx * (hw * 0.5 - 0.01), baseY + 2.35, hz + wz);
      body.box(0.12, 0.08, 0.72, PALETTE.stoneLight, hx + sx * (hw * 0.5 + 0.01), baseY + 2.31, hz + wz);
      body.box(0.12, 0.08, 0.72, PALETTE.stoneLight, hx + sx * (hw * 0.5 + 0.01), baseY + 3.78, hz + wz);
      body.box(0.11, 1.50, 0.08, PALETTE.iron, hx + sx * (hw * 0.5 + 0.01), baseY + 2.35, hz + wz);
    }
  }

  // Steep iron-ribbed cathedral roof (`roof`) + elevated steam-vent clerestory lantern (`roof`)
  overhangingGableRoof(body, roof, hd, baseY + hh, hw, 1.78, hx, hz, Math.PI * 0.5, {
    wallColor: PALETTE.plasterWarm,
    trimColor: PALETTE.iron,
    eaveOver: 0.28,
    gableOver: 0.22,
    thickness: 0.15,
  });
  // Clerestory iron-louvered ridge lantern
  body.box(1.52, 0.88, 3.10, PALETTE.iron, hx, baseY + hh + 1.38, hz);
  body.box(1.58, 0.48, 2.75, PALETTE.windowDark, hx, baseY + hh + 1.58, hz);
  overhangingGableRoof(body, roof, 3.16, baseY + hh + 2.24, 1.56, 0.68, hx, hz, Math.PI * 0.5, {
    wallColor: PALETTE.iron,
    trimColor: PALETTE.brass,
    eaveOver: 0.18,
    gableOver: 0.14,
    thickness: 0.10,
    bargeboards: false,
  });

  // RIVETED COPPER & BRASS HORIZONTAL BOILER DRUMS on +X flank (pure medieval-steampunk!)
  for (const bz of [-1.15, 0.95]) {
    const bx = 2.66;
    // Stone boiler saddle cradles
    body.box(1.18, 0.72, 0.32, PALETTE.stoneDark, bx, baseY, bz - 0.52);
    body.box(1.18, 0.72, 0.32, PALETTE.stoneDark, bx, baseY, bz + 0.52);
    // Massive horizontal copper boiler cylinder + dark iron rivet straps + brass pressure dome!
    centeredCyl(body, 0.66, 0.66, 1.68, 8, SUMER.copperRiveted, bx, baseY + 1.24, bz, Math.PI * 0.5, 0, 0);
    for (const dz of [-0.52, 0, 0.52]) {
      centeredCyl(body, 0.69, 0.69, 0.10, 8, PALETTE.iron, bx, baseY + 1.24, bz + dz, Math.PI * 0.5, 0, 0, true);
    }
    body.cyl(0.28, 0.32, 0.46, 8, PALETTE.brass, bx, baseY + 1.82, bz);
    body.dome(0.29, 8, SUMER.brassBright, bx, baseY + 2.26, bz, 0.8);

    // Curving overhead brass steam pipes spanning from the copper boiler into the cathedral nave!
    body.cyl(0.10, 0.10, 1.45, 6, PALETTE.brass, bx, baseY + 2.40, bz);
    centeredCyl(body, 0.12, 0.12, 1.38, 6, SUMER.brassBright, bx - 0.64, baseY + 3.84, bz, 0, 0, Math.PI * 0.5);
    octa(body, 0.15, PALETTE.brass, bx, baseY + 3.84, bz);
  }
  // Longitudinal brass steam manifold tying both boilers together
  centeredCyl(body, 0.11, 0.11, 2.24, 6, PALETTE.brass, 2.66, baseY + 3.84, -0.10, Math.PI * 0.5, 0, 0);

  // 3 Tall Tapered Brass-Banded Foundry Chimneys (heights ~9.96, ~9.26, ~8.76 <= 10.2!)
  const stacks: readonly [number, number, number][] = [
    [-2.78, -2.56, 9.28],
    [-0.10, -2.92, 8.62],
    [2.68, -2.62, 8.12],
  ];
  for (const [sx, sz, sh] of stacks) {
    collaredKilnFlue(body, sx, baseY, sz, sh, 0.44, 0.25);
    // Gleaming burnished-brass band mid-stack for medieval-steampunk industrial cohesion
    openCyl(body, 0.40, 0.40, 0.16, 8, PALETTE.brass, sx, baseY + sh * 0.52, sz, Math.PI / 8);
  }

  // Front trade freight props (barrels, crates & brick stack clear of the facade flywheel!)
  oakBarrel(body, -2.72, baseY, 2.75, 1.15, false);
  oakBarrel(body, -2.12, baseY, 2.86, 1.15, false);
  woodenCrate(body, 1.72, baseY, 2.66, 0.62, 0.10);
  woodenCrate(body, 2.40, baseY, 2.76, 0.54, -0.15);
  brickPallet(body, -1.15, baseY, 2.90, 3, 0.04);

  // GIANT ANIMATED GEARED BRONZE FLYWHEEL (`spinZ`) mounted prominently on the cathedral front facade!
  // Pivot at [-0.52, 4.18, 2.18], radius 1.48 (+0.16 cog = 1.64) -> Y in [2.54, 5.82] (clear of furnaces!), Z ~2.32 <= 3.7!
  const animated = buildGearedFlywheel(1.42, [hx, baseY + 3.74, hz + hd * 0.5 + 0.34]);

  const main={x:hx,z:hz,w:hw,d:hd};
  const nave=elevation(body,main,2);
  for(const u of [-1.62,-.82,.82,1.62]) {
    insetLight(nave,u,.847,.447,.72,true,PORT.bronze);
    insetLight(nave,u,2.613,.478,1.289,true,PORT.bronze);
  }
  for(const side of [1,3])for(const u of [-1.059,.344]) {
    insetLight(elevation(body,main,side),u,.856,.555,.643,true,PORT.bronze);
  }
  for(const s of sides) {
    nave.rake(0,baseY+hh+1.6,s*2.272,baseY+hh,.093,.149,.153,walnut);
    nave.rake(0,baseY+hh,s*1.042,baseY+hh+.875,.097,.119,.130,walnut);
    nave.box(s*1.211,baseY,.092,.147,hh,.168,PORT.base);
  }
  nave.box(0,baseY+hh,.087,.176,1.686,.13,PALETTE.iron);
  return finalize("citadelWorkshop", body, roof, { width: 7.6, depth: 7.4, height: 10.2 }, animated);
}

/**
 * 3. Hydraulic Aqueduct & Brass Wind-Turbine Granary (`×500` Extractors — `citadelExtractor`).
 * Monumental walled hydraulic-agricultural estate featuring triple ribbed copper-and-tile domed
 * mega-silos (`roof`), elevated stone-and-brass aqueduct water flume brimming with shimmering
 * turquoise water, terraced golden wheat & flax planters, and a tall animated vertical-axis
 * medieval-steampunk brass-and-canvas wind turbine (`spinY`)!
 */
export function buildCitadelExtractor(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // Walled limestone estate foundation plinth
  body.plinth(7.36, 7.14, 0.40, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.40;

  // Low perimeter limestone estate walls + grand front arched entrance piers
  for (const sx of [-1, 1]) {
    body.box(2.55, 0.62, 0.24, PALETTE.stoneMid, sx * 2.15, baseY, 3.24);
    body.box(2.62, 0.09, 0.30, PALETTE.stoneLight, sx * 2.15, baseY + 0.62, 3.24);
    body.box(0.36, 0.94, 0.36, PALETTE.stoneLight, sx * 0.88, baseY, 3.24);
    octa(body, 0.12, PALETTE.brass, sx * 0.88, baseY + 1.06, 3.24);
  }
  body.box(1.92, 0.16, 0.42, PALETTE.stoneLight, 0, 0, 3.44);

  // TRIPLE RIBBED COPPER-AND-TILE DOMED MEGA-SILOS (sweeping rear-left crescent!)
  const silos: readonly [number, number, number][] = [
    [-2.24, -1.62, 3.65],
    [-0.38, -2.14, 4.15],
    [1.48, -1.68, 3.65],
  ];
  for (const [sx, sz, sh] of silos) {
    body.cyl(0.94, 1.04, 0.62, 8, PALETTE.stoneDark, sx, baseY, sz, 0, Math.PI / 8);
    body.cyl(0.88, 0.92, sh, 8, PALETTE.plasterWarm, sx, baseY + 0.62, sz, 0, Math.PI / 8);
    // Riveted copper & burnished brass tension hoops
    openCyl(body, 0.93, 0.93, 0.11, 8, SUMER.copperRiveted, sx, baseY + 1.55, sz, Math.PI / 8);
    openCyl(body, 0.92, 0.92, 0.11, 8, PALETTE.brass, sx, baseY + 2.65, sz, Math.PI / 8);
    openCyl(body, 0.91, 0.91, 0.11, 8, SUMER.copperRiveted, sx, baseY + sh - 0.15, sz, Math.PI / 8);
    body.cyl(0.96, 0.90, 0.16, 8, PALETTE.stoneLight, sx, baseY + 0.62 + sh - 0.04, sz, 0, Math.PI / 8);

    // Ribbed agent-colored mega-dome (`roof`) with 4 curved copper dome ribs + brass finial
    const domeY = baseY + 0.62 + sh + 0.08;
    roof.dome(0.94, 8, PALETTE.whiteRoofBase, sx, domeY, sz, 0.94);
    for (let r = 0; r < 4; r++) {
      const a = (r / 4) * Math.PI * 2 + Math.PI / 4;
      centeredBox(body, 0.09, 0.96, 0.09, SUMER.copperRiveted, sx + Math.sin(a) * 0.72, domeY + 0.44, sz + Math.cos(a) * 0.72, -0.62, a, 0);
    }
    body.cyl(0.035, 0.055, 0.34, 6, SUMER.brassBright, sx, domeY + 0.86, sz);
    octa(body, 0.11, SUMER.brassBright, sx, domeY + 1.24, sz, 0.85, 1.35, 0.85);
  }
  // Elevated stone sky-gallery linking the triple mega-silos
  body.box(3.45, 0.68, 0.82, PALETTE.stoneLight, -0.38, baseY + 2.25, -1.78);

  // ELEVATED STONE-AND-BRASS AQUEDUCT WATER FLUME carrying turquoise water across the courtyard!
  const aqY = baseY + 2.35;
  const aqZ = 0.25;
  for (const ax of [-3.12, -1.78, -0.44, 0.90]) {
    body.box(0.46, 2.35, 0.68, PALETTE.stoneMid, ax, baseY, aqZ);
    body.box(0.54, 0.14, 0.76, PALETTE.stoneLight, ax, aqY - 0.12, aqZ);
  }
  // Recessed brass-rimmed stone aqueduct channel brimming with shimmering turquoise water (`0.12u` above stone floor!)
  body.box(4.85, 0.24, 0.74, PALETTE.stoneLight, -0.95, aqY, aqZ);
  body.box(4.85, 0.18, 0.13, PALETTE.stoneLight, -0.95, aqY + 0.24, aqZ - 0.305);
  body.box(4.85, 0.18, 0.13, PALETTE.stoneLight, -0.95, aqY + 0.24, aqZ + 0.305);
  body.box(4.92, 0.06, 0.16, PALETTE.brass, -0.95, aqY + 0.42, aqZ - 0.31);
  body.box(4.92, 0.06, 0.16, PALETTE.brass, -0.95, aqY + 0.42, aqZ + 0.31);
  body.box(4.70, 0.10, 0.46, ACCENT.waterTurquoise, -0.95, aqY + 0.26, aqZ);

  // Terraced Golden Wheat, Flowering Cerulean Flax & Timber Estate Planters (front courtyard!)
  // Left golden wheat terrace
  body.box(2.35, 0.24, 1.95, PALETTE.stoneLight, -2.02, baseY, 1.96);
  body.box(2.16, 0.14, 1.76, PALETTE.soilDark, -2.02, baseY + 0.18, 1.96);
  for (let i = 0; i < 5; i++) {
    const rz = 1.26 + i * 0.34;
    const col = i % 2 === 0 ? PALETTE.wheatRich : PALETTE.strawGold;
    body.box(1.98, 0.26 + (i % 2) * 0.05, 0.18, col, -2.02, baseY + 0.30, rz);
  }
  // Right flowering cerulean flax terrace + stacked pale timber logs & grain sacks
  body.box(1.95, 0.24, 1.15, PALETTE.stoneLight, 2.22, baseY, 2.38);
  body.box(1.78, 0.14, 0.98, PALETTE.soilDark, 2.22, baseY + 0.18, 2.38);
  for (let i = 0; i < 3; i++) {
    const rz = 2.08 + i * 0.30;
    body.box(1.62, 0.18, 0.12, PALETTE.flaxStem, 2.22, baseY + 0.30, rz);
    body.box(1.58, 0.10, 0.15, PALETTE.flaxBlue, 2.22, baseY + 0.44, rz);
  }
  lumberStack(body, -0.05, baseY, 2.02, 1.48, 3, 0.04);
  flourSack(body, -0.52, baseY, 1.15, 1.10);
  flourSack(body, -0.10, baseY, 1.18, 1.05);

  // Hydraulic Sunlit Sandstone & Glazed-Lapis Banded Wind-Turbine Pump Tower (x = 2.02, z = 0.46)
  const tx = 2.02;
  const tz = 0.46;
  body.cyl(1.18, 1.32, 0.78, 8, PALETTE.stoneDark, tx, baseY, tz, 0, Math.PI / 8);
  body.cyl(0.96, 1.12, 3.92, 8, 0xd8c39d, tx, baseY + 0.78, tz, 0, Math.PI / 8);
  openCyl(body, 1.08, 1.08, 0.14, 8, PALETTE.brass, tx, baseY + 2.45, tz, Math.PI / 8);
  openCyl(body, 1.00, 1.02, 0.38, 8, SUMER.lapisDeep, tx, baseY + 4.18, tz, Math.PI / 8);
  // Receiving turquoise cistern basin collar halfway up the pump tower
  body.cyl(1.22, 1.12, 0.32, 8, PALETTE.stoneLight, tx, baseY + 4.56, tz, 0, Math.PI / 8);
  body.cyl(1.26, 1.26, 0.10, 8, PALETTE.brass, tx, baseY + 4.86, tz, 0, Math.PI / 8);

  // ANIMATED VERTICAL-AXIS MEDIEVAL-STEAMPUNK WIND TURBINE (`spinY`)
  // Pivot [2.02, 5.34, 0.46], radius 1.28 (+0.32 sail chord = 1.44 max) -> X in [0.58, 3.46] <= ±3.8, Z in [-0.98, 1.90] <= ±3.7, Y <= 8.95 <= 9.2!
  const animated = buildVerticalWindTurbine(1.26, 3.32, [tx, baseY + 4.94, tz]);

  for(const [x,z,rise] of silos) {
    granaryVents(body,x,z,.913,baseY+1.697,.838);
    granaryVents(body,x,z,.899,baseY+rise+.013,.548);
  }
  granaryVents(body,tx,tz,1.077,baseY+1.183,1.027);
  granaryVents(body,tx,tz,1.012,baseY+2.748,1.178);
  for(const x of [-2.45,-1.11,.23]) {
    const p=new PortBuilding("aqueduct",1,1,1);
    p.arch(0,0,0,.437,.584,0,7);
    const voussoirs=p.body.build();
    body.addGeometry(voussoirs,PORT.stone,{x,y:aqY-.54,z:aqZ});
    voussoirs.dispose();
  }
  return finalize("citadelExtractor", body, roof, { width: 7.6, depth: 7.4, height: 9.2 }, animated);
}

/**
 * 4. Sunlit Sandstone & Glazed-Lapis Basilica (`×500` Guild Halls — `citadelGuild`).
 * Monumental stepped limestone & dressed-sandstone ziggurat-basilica accented with glazed royal-lapis
 * friezes, grand exterior processional ramp stairs, 4 sunlit buttressed corner bastions topped with
 * emerald garden beds, vertical burnished-brass facade ribs, ribbed domed sanctuary (`roof`), and a
 * a static bronze pinnacle.
 */
export function buildCitadelGuild(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();
  const sandstoneWall = 0xd8c39d;

  // 3-tiered monumental stepped limestone acropolis foundation
  body.box(7.62, 0.26, 7.62, PALETTE.stoneDark, 0, 0, 0);
  body.box(7.24, 0.24, 7.24, PALETTE.stoneMid, 0, 0.26, 0);
  body.box(6.86, 0.22, 6.86, PALETTE.stoneLight, 0, 0.50, 0);
  const baseY = 0.72;

  // Grand exterior processional ramp stairway climbing straight up the front +Z face!
  processionalRamp(body, 0, 0, 3.74, baseY + 2.48, 2.08, 1.56, 0);
  // Twin bronze processional standards flanking the ramp foot
  for (const sx of [-1.25, 1.25]) {
    body.box(0.36, 0.62, 0.36, PALETTE.stoneLight, sx, 0.26, 3.55);
    body.cyl(0.20, 0.12, 0.20, 6, PALETTE.brass, sx, 0.88, 3.55);
    octa(body, 0.12, SUMER.brassBright, sx, 1.16, 3.55, 0.85, 1.30, 0.85);
  }

  // 4 Sunlit Dressed-Sandstone Buttressed Corner Bastions with glazed royal-lapis upper friezes!
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const bx = sx * 2.52;
      const bz = sz * 2.52;
      // Lower sandstone bastion body + stepped cream upper shaft
      body.box(1.72, 2.08, 1.72, sandstoneWall, bx, baseY, bz);
      body.box(1.64, 1.76, 1.64, PALETTE.plasterCream, bx, baseY + 2.08, bz);
      // Mid burnished-brass cornice, glazed royal-lapis upper frieze & limestone crown
      body.box(1.80, 0.14, 1.80, PALETTE.brass, bx, baseY + 2.05, bz);
      body.box(1.70, 0.26, 1.70, SUMER.lapisDeep, bx, baseY + 3.56, bz);
      body.box(1.82, 0.16, 1.82, PALETTE.stoneLight, bx, baseY + 3.82, bz);
      // Recessed dark bastion portal + stone lintel + dark recessed upper lancet windows
      body.box(0.68, 1.25, 1.76, PALETTE.windowDark, bx, baseY + 0.04, bz);
      body.box(1.76, 1.25, 0.68, PALETTE.windowDark, bx, baseY + 0.04, bz);
      body.box(0.84, 0.10, 1.78, PALETTE.stoneLight, bx, baseY + 1.29, bz);
      body.box(1.78, 0.10, 0.84, PALETTE.stoneLight, bx, baseY + 1.29, bz);
      body.box(1.70, 0.06, 1.70, PALETTE.stoneLight, bx, baseY + 2.46, bz);
      body.box(0.34, 0.78, 1.68, PALETTE.windowDark, bx, baseY + 2.52, bz);
      body.box(1.68, 0.78, 0.34, PALETTE.windowDark, bx, baseY + 2.52, bz);
      // Lush emerald hanging-garden rooftop bed + slender cypress atop every bastion!
      hangingGardenRing(body, bx, baseY + 3.96, bz, 1.56, 1.56, 0.34, 0.32);
      cypressTree(body, bx, baseY + 3.96, bz, 1.48, false);
    }
  }

  // Stepped Central Ziggurat-Basilica Sanctuary
  // Tier 1: Sunlit Cream Travertine Sanctuary Hall with burnished-brass facade ribs (4.64 × 2.52 × 4.64)
  brassRibbedTier(body, 0, baseY, 0, 4.64, 2.52, 4.64, PALETTE.plasterCream, PALETTE.brass, 6, {
    corniceHex: SUMER.brassBright,
    friezeHex: SUMER.lapisDeep,
    amberWindows: true,
  });
  archedDoorway(body, 0, baseY + 2.52, 1.78, 1.06, 1.48, "+z", {
    frameColor: PALETTE.brass,
    doorColor: ACCENT.bronzeDoor,
    step: false,
  });

  // Tier 2: Golden Sandstone & Glazed-Lapis Frieze Council Tier (3.56 × 2.08 × 3.56, y = 3.24..5.32)
  const t2Y = baseY + 2.52;
  brassRibbedTier(body, 0, t2Y, 0, 3.56, 2.08, 3.56, SUMER.sandstoneGold, PALETTE.stoneLight, 5, {
    corniceHex: PALETTE.brass,
    friezeHex: SUMER.lapisDeep,
    amberWindows: true,
  });
  hangingGardenRing(body, 0, t2Y + 2.08, 0, 3.52, 3.52, 0.32, 0.28);

  // Elevated Octagonal Colonnaded Rotunda Drum (y = 5.32..6.54)
  const drumY = t2Y + 2.08;
  body.cyl(1.56, 1.64, 1.18, 8, PALETTE.plasterCream, 0, drumY, 0, 0, Math.PI / 8);
  body.cyl(1.60, 1.62, 0.18, 8, SUMER.lapisDeep, 0, drumY + 0.94, 0, 0, Math.PI / 8);
  body.cyl(1.68, 1.60, 0.16, 8, PALETTE.brass, 0, drumY + 1.12, 0, 0, Math.PI / 8);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    centeredBox(body, 0.40, 0.66, 0.10, PALETTE.windowDark, Math.sin(a) * 1.54, drumY + 0.54, Math.cos(a) * 1.54, 0, a, 0);
    const pa = a + Math.PI / 8;
    centeredBox(body, 0.16, 1.12, 0.18, PALETTE.brass, Math.sin(pa) * 1.60, drumY + 0.56, Math.cos(pa) * 1.60, 0, pa, 0);
  }

  // Grand Ribbed Domed Sanctuary (`roof` layer + 8 dual-segment curved brass ribs, y = 6.58..8.04)
  const domeY = drumY + 1.26;
  roof.dome(1.62, 8, PALETTE.whiteRoofBase, 0, domeY, 0, 0.92);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    centeredBox(body, 0.11, 0.82, 0.11, SUMER.brassBright, Math.sin(a) * 1.46, domeY + 0.40, Math.cos(a) * 1.46, -0.34, a, 0);
    centeredBox(body, 0.10, 0.82, 0.10, SUMER.brassBright, Math.sin(a) * 0.98, domeY + 1.04, Math.cos(a) * 0.98, -0.94, a, 0);
  }

  // Octagonal bronze pedestal.
  const pedY = domeY + 1.38;
  body.cyl(0.68, 0.76, 0.22, 8, PALETTE.stoneLight, 0, pedY, 0, 0, Math.PI / 8);
  body.cyl(0.46, 0.54, 0.42, 8, SUMER.lapisGlaze, 0, pedY + 0.22, 0, 0, Math.PI / 8);
  body.cyl(0.56, 0.52, 0.12, 8, PALETTE.brass, 0, pedY + 0.62, 0, 0, Math.PI / 8);

  body.cyl(0.22, 0.36, 0.86, 8, 0x9a7838, 0, pedY + 0.74);
  body.dodeca(0.42, PALETTE.brass, 0, pedY + 1.76, 0, 0.85, 1.4, 0.85);
  body.cone(0.14, 0.42, 6, 0x9a7838, 0, pedY + 2.12);
  for(const sx of sides)for(const sz of sides) {
    const fort={x:sx*2.52,z:sz*2.52,w:1.72,d:1.72};
    for(const side of [sx>0?1:3,sz>0?0:2]) {
      const f=elevation(body,fort,side);
      insetLight(f,0,baseY+.165,.626,1.085,true,PORT.lapis);
      insetLight(elevation(body,{...fort,w:1.64,d:1.64},side),0,baseY+2.51,.354,.729,false,PORT.bronze);
      for(const s of sides)f.ledge(s*.715,baseY,.1,.152,2.075,PORT.shade);
    }
  }
  for(let i=0;i<8;i++) {
    const f=elevation(body,{x:0,z:0,w:3.183,d:3.183},i/2);
    f.rect(0,drumY+.245,.01,.319,.581,glass);
    f.rect(0,drumY+.224,.03,.046,.621,PORT.gilt);
    f.rect(0,drumY+.554,.031,.346,.042,PORT.gilt);
  }
  return finalize("citadelGuild", body, roof, { width: 7.8, depth: 7.8, height: 11.4 });
}

/**
 * 5. Sovereign Sunlit Ziggurat & Hanging Gardens (`×1,000+ Apex` — `apexZiggurat`).
 * The literal 3D centerpiece towering `15.2u` high in sunlit Mediterranean-Mesopotamian travertine!
 * 5-tier stepped dressed-sandstone, warm travertine, and glazed-lapis-frieze ziggurat encircled by
 * lush emerald hanging-garden terraces, monumental central processional ramp stairways,
 * 4 radial arched stone viaduct portals, 4 corner domed shrine pavilions (`roof`), crisp dark
 * recessed colonnaded clerestories and stepped summit shrine.
 */
export function buildApexZiggurat(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();
  const sandstoneWall = 0xd8c39d;

  // Sovereign 2-stepped Acropolis Foundation Terrace (9.22 × 9.22 × 0.64)
  body.box(9.22, 0.34, 9.22, PALETTE.stoneDark, 0, 0, 0);
  body.box(8.84, 0.30, 8.84, PALETTE.stoneLight, 0, 0.34, 0);
  body.box(8.94, 0.08, 8.94, PALETTE.brass, 0, 0.58, 0);
  const baseY = 0.64;

  // 4 Radial Arched Stone Viaduct Portals on ±Z and ±X axes
  for (let i = 0; i < 4; i++) {
    const ry = i * Math.PI * 0.5;
    const [gx, gz] = rotXZ(0, 0, 0, 4.18, ry);
    body.box(1.92, 1.88, 0.72, PALETTE.stoneLight, gx, baseY, gz, ry);
    body.box(1.02, 1.32, 0.78, PALETTE.windowDark, gx, baseY, gz, ry);
    body.box(2.04, 0.16, 0.82, PALETTE.brass, gx, baseY + 1.82, gz, ry);
  }

  // 4 Corner Sunlit Travertine Domed Shrine Pavilions (`roof` domes!) + lush emerald garden beds
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const px = sx * 3.42;
      const pz = sz * 3.42;
      body.box(1.74, 1.72, 1.74, PALETTE.plasterCream, px, baseY, pz);
      body.box(1.78, 0.22, 1.78, SUMER.lapisDeep, px, baseY + 1.44, pz);
      body.box(1.82, 0.14, 1.82, PALETTE.brass, px, baseY + 1.66, pz);
      body.box(1.80, 0.06, 1.80, PALETTE.stoneLight, px, baseY + 0.22, pz);
      body.box(0.64, 1.00, 1.78, PALETTE.windowDark, px, baseY + 0.28, pz);
      body.box(1.78, 1.00, 0.64, PALETTE.windowDark, px, baseY + 0.28, pz);
      roof.dome(0.86, 8, PALETTE.whiteRoofBase, px, baseY + 1.78, pz, 0.92);
      body.cyl(0.035, 0.05, 0.34, 6, SUMER.brassBright, px, baseY + 2.54, pz);
      octa(body, 0.11, SUMER.brassBright, px, baseY + 2.92, pz, 0.85, 1.35, 0.85);
      // Encircling sculpted corner botanical garden hedges
      sculptedHedgeStrip(body, px - sx * 1.12, baseY, pz, 0.44, 1.72, 0.40, { curb: true, maxTufts: 3 });
      sculptedHedgeStrip(body, px, baseY, pz - sz * 1.12, 1.72, 0.44, 0.40, { curb: true, maxTufts: 3, bright: true });
    }
  }

  // ---- 5-TIER STEPPED SUNLIT MESOPOTAMIAN ZIGGURAT (y = 0.64..11.68) ----

  // Tier 1: Dressed Sandstone Sovereign Base with carved limestone ribs + glazed-lapis frieze (7.08 × 2.50 × 7.08)
  brassRibbedTier(body, 0, baseY, 0, 7.08, 2.50, 7.08, sandstoneWall, PALETTE.stoneLight, 5, {
    corniceHex: SUMER.brassBright,
    friezeHex: SUMER.lapisDeep,
    amberWindows: true,
  });
  hangingGardenRing(body, 0, baseY + 2.50, 0, 7.02, 7.02, 0.50, 0.40);

  // Tier 2: Warm Travertine Terraced Tier + hanging gardens (5.64 × 2.28 × 5.64, y = 3.14..5.42)
  const t2Y = baseY + 2.50;
  brassRibbedTier(body, 0, t2Y, 0, 5.64, 2.28, 5.64, PALETTE.plasterWarm, SUMER.sandstoneGold, 4, {
    corniceHex: PALETTE.brass,
    friezeHex: SUMER.lapisDeep,
    amberWindows: true,
  });
  hangingGardenRing(body, 0, t2Y + 2.28, 0, 5.58, 5.58, 0.44, 0.36);

  // Tier 3: Golden Sandstone Colonnaded Clerestory Tier (4.36 × 2.10 × 4.36, y = 5.42..7.52)
  const t3Y = t2Y + 2.28;
  brassRibbedTier(body, 0, t3Y, 0, 4.36, 2.10, 4.36, SUMER.sandstoneGold, PALETTE.stoneLight, 4, {
    corniceHex: SUMER.brassBright,
    friezeHex: SUMER.lapisDeep,
    windowBand: true,
  });
  hangingGardenRing(body, 0, t3Y + 2.10, 0, 4.32, 4.32, 0.36, 0.30);

  // Tier 4: Cream Limestone & Brass Gallery Tier with corner pinnacle spires (3.24 × 1.92 × 3.24, y = 7.52..9.44)
  const t4Y = t3Y + 2.10;
  brassRibbedTier(body, 0, t4Y, 0, 3.24, 1.92, 3.24, PALETTE.plasterCream, PALETTE.brass, 3, {
    corniceHex: SUMER.brassBright,
    friezeHex: SUMER.lapisGlaze,
    amberWindows: true,
  });
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      body.cyl(0.06, 0.12, 0.92, 6, SUMER.brassBright, sx * 1.48, t4Y + 1.92, sz * 1.48);
      octa(body, 0.12, SUMER.brassBright, sx * 1.48, t4Y + 2.88, sz * 1.48, 0.85, 1.35, 0.85);
    }
  }

  // Tier 5: Sunlit Colonnaded Limestone & Brass Summit Shrine Sanctuary (2.20 × 2.18 × 2.20, y = 9.44..11.62)
  const t5Y = t4Y + 1.92;
  body.box(2.20, 2.18, 2.20, PALETTE.plasterCream, 0, t5Y, 0);
  body.box(2.28, 0.08, 2.28, PALETTE.stoneLight, 0, t5Y + 0.42, 0);
  // Grand shaded dark sanctuary colonnade arches framed by travertine piers & central mullions
  body.box(1.68, 1.38, 2.24, PALETTE.windowDark, 0, t5Y + 0.50, 0);
  body.box(2.24, 1.38, 1.68, PALETTE.windowDark, 0, t5Y + 0.50, 0);
  body.box(0.14, 1.40, 2.28, PALETTE.stoneLight, 0, t5Y + 0.48, 0);
  body.box(2.28, 1.40, 0.14, PALETTE.stoneLight, 0, t5Y + 0.48, 0);
  body.box(2.26, 0.22, 2.26, SUMER.lapisDeep, 0, t5Y + 1.88, 0);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      body.box(0.26, 2.18, 0.26, PALETTE.stoneLight, sx * 1.01, t5Y, sz * 1.01);
      body.box(0.12, 2.20, 0.12, SUMER.brassBright, sx * 1.09, t5Y, sz * 1.09);
    }
  }
  body.box(2.46, 0.18, 2.46, PALETTE.brass, 0, t5Y + 2.10, 0);
  // Overhanging agent-colored tiled summit shrine roof cap (`roof`, y = 11.72..12.50)
  roof.hipRoof(2.58, 0.78, 2.58, 0.78, 0.78, PALETTE.whiteRoofBase, 0, t5Y + 2.28, 0);
  body.cyl(0.32, 0.44, 0.34, 8, PALETTE.brass, 0, t5Y + 3.04, 0);

  // Monumental Grand Central Processional Ramp Stairway climbing uninterrupted up the front (+Z) face!
  processionalRamp(body, 0, baseY, 4.24, t4Y + 1.80, 1.56, 1.18, 0);
  // Twin flanking lower processional ramps climbing Tiers 1–2 on +X and -X
  processionalRamp(body, 0, baseY, 4.18, t2Y + 2.10, 2.74, 0.96, Math.PI * 0.5);
  processionalRamp(body, 0, baseY, 4.18, t2Y + 2.10, 2.74, 0.96, -Math.PI * 0.5);

  body.box(0.76, 0.24, 0.76, PALETTE.plasterCream, 0, t5Y + 3.36);
  body.box(0.54, 0.26, 0.54, 0x9a7838, 0, t5Y + 3.60);
  body.cone(0.38, 0.65, 4, PALETTE.brass, 0, t5Y + 3.86, 0, Math.PI / 4);
  for(let side=0;side<4;side++) {
    const f=elevation(body,{x:0,z:0,w:2.24,d:2.24},side);
    for(const dir of sides)insetLight(f,dir*.436,t5Y+.648,.404,.818,true,PORT.lapis);
    const gate=elevation(body,{x:0,z:0,w:9.152,d:9.152},side);
    insetLight(gate,0,baseY+.062,.819,1.164,true,PORT.bronze);
  }
  return finalize("apexZiggurat", body, roof, { width: 9.4, depth: 9.4, height: 15.2 });
}

// ================================================================ 10. ROUND 12 SHOULDER-TO-SHOULDER URBAN ROW BLOCKS

/** Compact terracotta window flower-box bursting with sculpted botanical foliage & bright blossoms on any cardinal wall face. */
function windowFlowerBox(body: MeshComposer, x: number, y: number, z: number, w: number, facing: FaceDir, blossomCol: number = PALETTE.clothCrimson): void {
  const ry = facing === "+z" ? 0 : facing === "-z" ? Math.PI : facing === "+x" ? Math.PI * 0.5 : -Math.PI * 0.5;
  const alongX = facing === "+z" || facing === "-z";
  const [px, pz] = rotXZ(x, z, 0, 0.09, ry);
  body.box(w + 0.08, 0.13, 0.16, PALETTE.terracotta, px, y - 0.14, pz, ry);
  const rLong = Math.max(0.08, w * 0.20);
  const rShort = 0.07;
  for (const fx of [-w * 0.24, 0, w * 0.24]) {
    const [tx, tz] = rotXZ(x, z, fx, 0.09, ry);
    addFoliageTuft(body, alongX ? rLong : rShort, 0.13, alongX ? rShort : rLong, 4, fx === 0 ? BOTANICAL_GREENS[2] : BOTANICAL_GREENS[1], tx, y - 0.02, tz, x + fx * 3.1, 0.65);
  }
  const [bx, bz] = rotXZ(x, z, 0, 0.10, ry);
  addFoliageTuft(body, alongX ? Math.max(0.07, w * 0.14) : 0.06, 0.09, alongX ? 0.06 : Math.max(0.07, w * 0.14), 4, blossomCol, bx, y + 0.06, bz, x + z, 0.55);
}

/** Lean stone-lintel rear/courtyard doorway (3 boxes = 36 tris) for crisp 360° back facades. */
function rowCourtyardDoor(
  body: MeshComposer,
  x: number,
  y: number,
  z: number,
  doorW: number,
  doorH: number,
  facing: FaceDir,
): void {
  const ry = facing === "+z" ? 0 : facing === "-z" ? Math.PI : facing === "+x" ? Math.PI * 0.5 : -Math.PI * 0.5;
  const put = (bw: number, bh: number, bd: number, col: number, lx: number, ly: number, lz: number) => {
    const [wx, wz] = rotXZ(x, z, lx, lz, ry);
    body.box(bw, bh, bd, col, wx, y + ly, wz, ry);
  };
  put(doorW + 0.16, doorH + 0.04, 0.05, PALETTE.stoneLight, 0, 0, 0.022);
  put(doorW, doorH, 0.06, PALETTE.timberDark, 0, 0, 0.042);
  put(doorW + 0.24, 0.11, 0.13, PALETTE.stoneLight, 0, doorH, 0.055);
}

/** Cantilevered wooden balcony with dark brackets, timber railing & lush planter box on front (+Z) or rear (-Z). */
function timberBalcony(body: MeshComposer, x: number, y: number, wallZ: number, w: number, facing: "+z" | "-z"): void {
  const dir = facing === "+z" ? 1 : -1;
  const d = 0.26;
  const bz = wallZ + dir * (d * 0.5);
  body.box(w, 0.08, d, PALETTE.timberDark, x, y, bz);
  for (const sx of [-w * 0.44, w * 0.44]) {
    body.box(0.065, 0.14, d * 0.85, PALETTE.timberDark, x + sx, y - 0.14, bz - dir * 0.02);
    body.box(0.065, 0.34, 0.065, PALETTE.timberMid, x + sx, y + 0.08, wallZ + dir * (d - 0.03));
  }
  body.box(w + 0.04, 0.06, 0.07, PALETTE.timberDark, x, y + 0.40, wallZ + dir * (d - 0.03));
  sculptedHedgeStrip(body, x, y + 0.08, wallZ + dir * (d - 0.08), w * 0.68, 0.14, 0.18, { maxTufts: 3, bright: true });
}

/**
 * Dual-face through-wall shuttered window pair (6 boxes = 72 tris for FOUR shuttered windows across
 * both opposite faces — 18 tris per window, zero Z-fighting with +0.015 proud pane separation!).
 */
function dualFaceWindowPair(
  body: MeshComposer,
  cx: number,
  y: number,
  cz: number,
  wallSpan: number,
  offset: number,
  winW: number,
  winH: number,
  axis: "z" | "x",
  opts: {
    shutterColor?: number;
    sillColor?: number;
    lintelColor?: number;
    shutters?: boolean;
  } = {},
): void {
  const sillCol = opts.sillColor ?? PALETTE.stoneLight;
  const lintelCol = opts.lintelColor ?? PALETTE.timberDark;
  const shutCol = opts.shutterColor ?? ACCENT.shutterGreen;
  const pairSpan = offset * 2 + winW + 0.30;
  const sw = winW + Math.max(0.18, winW * 0.62);
  if (axis === "z") {
    body.box(pairSpan, 0.065, wallSpan + 0.09, sillCol, cx, y - 0.045, cz);
    body.box(pairSpan, 0.075, wallSpan + 0.09, lintelCol, cx, y + winH - 0.01, cz);
    for (const s of [-1, 1]) {
      if (opts.shutters !== false) {
        body.box(sw, winH - 0.02, wallSpan + 0.04, shutCol, cx + s * offset, y + 0.01, cz);
      }
      body.box(winW, winH, wallSpan + 0.07, PALETTE.windowDark, cx + s * offset, y, cz);
    }
  } else {
    body.box(wallSpan + 0.09, 0.065, pairSpan, sillCol, cx, y - 0.045, cz);
    body.box(wallSpan + 0.09, 0.075, pairSpan, lintelCol, cx, y + winH - 0.01, cz);
    for (const s of [-1, 1]) {
      if (opts.shutters !== false) {
        body.box(wallSpan + 0.04, winH - 0.02, sw, shutCol, cx, y + 0.01, cz + s * offset);
      }
      body.box(wallSpan + 0.07, winH, winW, PALETTE.windowDark, cx, y, cz + s * offset);
    }
  }
}

/** Lean overhanging pitched gable roof (44 tris instead of 92 tris — skips tiny bargeboards for dense quarters!). */
function leanGableRoof(
  body: MeshComposer,
  roof: MeshComposer,
  w: number,
  wallTopY: number,
  d: number,
  roofH: number,
  x: number,
  z: number,
  ry = 0,
  wallColor: number = PALETTE.plasterCream,
  eaveOver = 0.14,
  gableOver = 0.08,
): void {
  overhangingGableRoof(body, roof, w, wallTopY, d, roofH, x, z, ry, {
    wallColor,
    eaveOver,
    gableOver,
    thickness: 0.10,
    bargeboards: false,
  });
}

/**
 * 1. Connected 3-Unit Mediterranean Terraced Row-House Block (`urbanRowHouses`, ×15–×25 Houses).
 * Three tightly joined 2-to-3-story Roman/Mediterranean townhouses filling an entire street face
 * wall-to-wall with zero suburban gaps: varied roofline heights, central front-facing stepped gable,
 * flush limestone party-wall ends for seamless shoulder-to-shoulder rows, warm cream/ochre/terracotta
 * plaster walls, ground arched shopfronts & striped awnings, shuttered front + rear windows,
 * cantilevered balconies, window flower-boxes & clay chimney pots!
 */
export function buildUrbanRowHouses(style: ResidenceStyle = 0): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // Shared continuous dressed-stone street terrace plinth (6.76 × 2.54 × 0.24) — connects flush shoulder-to-shoulder!
  body.plinth(6.76, 2.54, 0.24, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.24;

  // ---- UNIT A (Left: 2-Story Cream Plaster Townhouse, x = -2.20, w = 2.20, d = 2.06, h = 2.22) ----
  const ax = -2.20;
  const ah = [2.22,2.32,2.08][style]!;
  timberFramedBox(body, 2.20, ah, 2.06, ax, baseY, 0, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 0.74,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 1.12,
    postSize: 0.10,
  });
  body.box(0.14, ah + 0.16, 2.12, PALETTE.stoneLight, -3.31, baseY, 0);
  // Front (+Z) arched shopfront door, shop window & full-span striped café awning + Rear (-Z) courtyard door
  archedDoorway(body, ax - 0.40, baseY, 1.03, 0.54, 0.92, "+z", { step: false });
  framedWindow(body, ax + 0.46, baseY + 0.42, 1.03, 0.42, 0.44, "+z");
  stripedAwning(body, roof, ax + 0.03, baseY + 1.12, 1.19, 1.66, 0.34, baseY, "+z");
  rowCourtyardDoor(body, ax + 0.34, baseY, -1.03, 0.54, 0.92, "-z");
  terracottaAwning(body, ax + 0.34, baseY + 1.14, -1.16, 0.84, 0.30, "-z");
  // Dual-face upper green-shuttered windows (front +Z & rear -Z) + terracotta flower-boxes
  dualFaceWindowPair(body, ax, baseY + 1.44, 0, 2.06, 0.44, 0.40, 0.46, "z", { shutterColor: ACCENT.shutterGreen, sillColor: PALETTE.timberMid });
  windowFlowerBox(body, ax + 0.44, baseY + 1.42, 1.03, 0.44, "+z", PALETTE.clothCrimson);
  windowFlowerBox(body, ax - 0.44, baseY + 1.42, -1.03, 0.44, "-z", PALETTE.clothOchre);
  // Pitched gable roof along X + corbelled dark-brick chimney pot
  leanGableRoof(body, roof, 2.20, baseY + ah, 2.06, 0.86, ax, 0, 0, PALETTE.plasterCream, 0.16, 0.06);
  corbelledChimney(body, ax - 0.66, baseY + ah + 0.24, -0.56, 0.28, 0.86, PALETTE.brickDark);

  // ---- UNIT B (Center: Tall 3-Story Sunlit Ochre Townhouse with Cross-Gable, Quoins & Balconies, x = 0, w = 2.24, d = 2.18, h = 2.68) ----
  const bh = style===2 ? 2.52 : 2.68;
  timberFramedBox(body, 2.24, bh, 2.18, 0, baseY, 0, {
    wallColor: SUMER.sandstoneGold,
    lowerStoneH: 0.94,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 1.84,
    postSize: 0.11,
    cornerPosts: false,
    quoins: true,
  });
  // Ground-floor twin arched Roman shopfronts (+Z) & courtyard doors (-Z) + twin balconies
  archedDoorway(body, -0.46, baseY, 1.09, 0.54, 0.88, "+z", { step: false });
  archedDoorway(body, 0.46, baseY, 1.09, 0.54, 0.88, "+z", { step: false });
  rowCourtyardDoor(body, -0.46, baseY, -1.09, 0.54, 0.88, "-z");
  rowCourtyardDoor(body, 0.46, baseY, -1.09, 0.54, 0.88, "-z");
  timberBalcony(body, 0, baseY + 1.04, 1.09, 1.54, "+z");
  timberBalcony(body, 0, baseY + 1.04, -1.09, 1.54, "-z");
  // Dual-face Story 2 blue-shuttered French windows + Story 3 attic gallery windows (front +Z & rear -Z)
  dualFaceWindowPair(body, 0, baseY + 1.22, 0, 2.18, 0.44, 0.42, 0.50, "z", { shutterColor: ACCENT.shutterBlue, sillColor: PALETTE.timberMid });
  dualFaceWindowPair(body, 0, baseY + 2.07, 0, 2.18, 0.42, 0.38, 0.40, "z", { shutters: false });
  // Front-facing Mediterranean cross-gable roof + stepped Sumerian gable crest & terracotta finials (maxY ~3.87 <= 3.90!)
  if(style===1) {
    roof.hipRoof(2.42,.58,2.42,1.52,.18,PORT.white,0,baseY+bh,0);
    body.box(2.41,.12,2.4,PORT.cornice,0,baseY+bh-.12,0);
  } else leanGableRoof(body, roof, 2.18, baseY + bh, 2.24, 0.78, 0, 0, Math.PI * 0.5, SUMER.sandstoneGold, 0.14, 0.10);
  if(style!==1) for (const sz of [-1, 1]) {
    body.box(0.42, 0.10, 0.18, PALETTE.stoneLight, 0, baseY + bh + 0.66, sz * 1.12);
    body.box(0.24, 0.10, 0.16, PALETTE.plasterWarm, 0, baseY + bh + 0.76, sz * 1.12);
    body.box(0.14, 0.09, 0.12, ACCENT.clayPot, 0, baseY + bh + 0.86, sz * 1.12);
  }

  // ---- UNIT C (Right: 2.5-Story Warm Terracotta-Blush Townhouse, x = +2.20, w = 2.20, d = 2.06, h = 2.46) ----
  const cx = 2.20;
  const ch = 2.46;
  timberFramedBox(body, 2.20, ch, 2.06, cx, baseY, 0, {
    wallColor: 0xd9bfa4,
    lowerStoneH: 0.80,
    lowerColor: PALETTE.stoneMid,
    midBeamY: 1.22,
    postSize: 0.10,
  });
  body.box(0.14, ch + 0.16, 2.12, PALETTE.stoneLight, 3.31, baseY, 0);
  framedWindow(body, cx - 0.46, baseY + 0.44, 1.03, 0.40, 0.44, "+z");
  archedDoorway(body, cx + 0.34, baseY, 1.03, 0.54, 0.92, "+z", { step: false });
  stripedAwning(body, roof, cx - 0.06, baseY + 1.14, 1.19, 1.66, 0.34, baseY, "+z");
  rowCourtyardDoor(body, cx - 0.36, baseY, -1.03, 0.54, 0.92, "-z");
  terracottaAwning(body, cx - 0.36, baseY + 1.14, -1.16, 0.84, 0.30, "-z");
  body.cyl(0.12, 0.09, 0.28, 6, ACCENT.clayPot, cx + 0.88, baseY, 1.16);
  addFoliageTuft(body, 0.13, 0.18, 0.13, 5, BOTANICAL_GREENS[2], cx + 0.88, baseY + 0.26, 1.16, cx + 0.7, 0.62);
  // Dual-face upper shuttered windows (front +Z & rear -Z) + flower-boxes
  dualFaceWindowPair(body, cx, baseY + 1.54, 0, 2.06, 0.44, 0.40, 0.46, "z", { shutterColor: ACCENT.shutterGreen, sillColor: PALETTE.timberMid });
  windowFlowerBox(body, cx - 0.44, baseY + 1.52, 1.03, 0.44, "+z", PALETTE.clothOchre);
  windowFlowerBox(body, cx + 0.44, baseY + 1.52, -1.03, 0.44, "-z", PALETTE.clothCrimson);
  // Hipped Mediterranean tiled roof (`roof`) + twin terracotta clay chimney pots
  hippedRoofWithEaves(body, roof, 2.20, baseY + ch, 2.06, 0.78, cx, 0, {
    ridgeW: 0.94,
    ridgeD: 0.22,
    overhang: 0.16,
    corniceColor: PALETTE.timberMid,
  });
  body.box(0.36, 0.44, 0.24, PALETTE.brickWarm, cx + 0.44, baseY + ch + 0.42, -0.44);
  body.cyl(0.065, 0.08, 0.20, 6, ACCENT.clayPot, cx + 0.36, baseY + ch + 0.86, -0.44);
  body.cyl(0.065, 0.08, 0.20, 6, ACCENT.clayPot, cx + 0.52, baseY + ch + 0.86, -0.44);

  return finalize("urbanRowHouses", body, roof, { width: 6.8, depth: 2.9, height: 3.9 });
}

/**
 * 2. Connected 4-Story Roman-Sumerpunk Imperial Terrace Block (`imperialRowInsula`, ×40–×60 Units).
 * Continuous warm dressed-sandstone & cream-travertine 4-story Roman imperial insula designed to
 * harmonize organically with all 20 agent district roof colors while preserving unmistakable
 * Medieval-Steampunk / Sumerpunk richness: full-length limestone colonnaded arcade on both front
 * & rear, refined deep glazed-lapis (`0x1e3b62`) vertical pilaster inlays, window spandrels &
 * cornice frieze bands, burnished-brass balcony railings & horizontal piping, lush emerald hanging
 * planters, warm honey-amber arched upper clerestory gallery, and tiered hipped roofs (`roof`)
 * flanked by twin sandstone-and-lapis skylight conservatory lanterns!
 */
export function buildImperialRowInsula(style: ResidenceStyle = 0): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  const lapisTrim = [0x1e3b62,0x84412e,0x3e615b][style]!;
  const sandstoneWall = [0xd8c39d,0xedd9b8,0xe2b18e][style]!;
  const travertinePier = 0xcbbda5;
  const shutterBronze = 0x5c4f41;

  // Continuous dressed-limestone imperial sidewalk plinth (7.18 × 3.04 × 0.30) — seamless shoulder-to-shoulder lock!
  body.box(7.18, 0.16, 3.04, PALETTE.stoneDark, 0, 0, 0);
  body.box(7.12, 0.14, 2.90, PALETTE.stoneLight, 0, 0.16, 0);
  const baseY = 0.30;

  // ---- STORY 1: Full-Length Limestone Colonnaded Arcade on BOTH +Z and -Z (y = 0.30..1.48) ----
  body.box(6.76, 1.18, 2.16, PALETTE.windowDark, 0, baseY, 0);
  for (const bx of [-2.28, 0, 2.28]) {
    body.box(0.86, 0.66, 2.20, ACCENT.bronzeDoor, bx, baseY, 0);
    body.box(0.88, 0.06, 2.22, PALETTE.brass, bx, baseY + 0.67, 0);
  }
  // Warm dressed-travertine corner & bay-divider piers with buttressed base collars & sleek inlaid deep-lapis flutes!
  for (const px of [-3.41, -1.16, 1.16, 3.41]) {
    body.box(0.34, 3.36, 2.66, travertinePier, px, baseY, 0);
    body.box(0.36, 0.34, 2.78, PALETTE.stoneLight, px === -3.41 ? -3.40 : px === 3.41 ? 3.40 : px, baseY, 0);
    body.box(0.13, 3.22, 2.74, lapisTrim, px, baseY + 0.08, 0);
  }
  for (const sz of [-1, 1]) {
    for (const sx of [-1, 1]) {
      terracottaPot(body, sx * 1.52, baseY, sz * 1.30, 0.74);
    }
  }
  // 6 lean classical limestone columns along BOTH front (+Z) and rear (-Z) colonnades (open hex shaft + square capital!)
  for (const sz of [-1, 1]) {
    for (const cx of [-2.66, -1.90, -0.44, 0.44, 1.90, 2.66]) {
      openCyl(body, 0.074, 0.085, 1.00, 6, PALETTE.stoneLight, cx, baseY, sz * 1.28);
      body.box(0.22, 0.14, 0.22, PALETTE.stoneLight, cx, baseY + 1.00, sz * 1.28);
    }
  }
  // Carved limestone entablature + slim glazed-lapis frieze + gleaming burnished-brass cornice molding
  body.box(7.16, 0.14, 2.76, PALETTE.stoneLight, 0, baseY + 1.14, 0);
  body.box(7.12, 0.07, 2.80, lapisTrim, 0, baseY + 1.25, 0);
  body.box(7.18, 0.07, 2.84, PALETTE.brass, 0, baseY + 1.32, 0);

  // ---- STORIES 2 & 3: Warm Cream Travertine & Dressed Sandstone Imperial Terrace (y = 1.66..3.66) ----
  body.box(7.06, 1.00, 2.48, PALETTE.plasterCream, 0, baseY + 1.36, 0);
  body.box(7.06, 1.02, 2.48, sandstoneWall, 0, baseY + 2.36, 0);
  // Horizontal limestone stringcourse + gleaming burnished-brass steam pipe dividing Story 2 and Story 3
  body.box(7.14, 0.10, 2.64, PALETTE.stoneLight, 0, baseY + 2.34, 0);
  centeredCyl(body, 0.045, 0.045, 7.12, 6, SUMER.brassBright, 0, baseY + 2.44, 1.30, 0, 0, Math.PI * 0.5, true);
  centeredCyl(body, 0.045, 0.045, 7.12, 6, SUMER.brassBright, 0, baseY + 2.44, -1.30, 0, 0, Math.PI * 0.5, true);
  // Top Story 3 stepped limestone cornice + refined deep-lapis frieze band + brass crown molding
  body.box(7.14, 0.09, 2.70, lapisTrim, 0, baseY + 3.28, 0);
  body.box(7.16, 0.12, 2.76, PALETTE.stoneLight, 0, baseY + 3.37, 0);
  body.box(7.18, 0.07, 2.82, PALETTE.brass, 0, baseY + 3.49, 0);

  // Dual-face Story 2 & Story 3 harmonized bay windows (pierces cleanly through +Z and -Z — half the tris!)
  const bayCenters = [-2.28, 0, 2.28] as const;
  for (const bx of bayCenters) {
    dualFaceWindowPair(body, bx, baseY + 1.62, 0, 2.48, 0.39, 0.38, 0.54, "z", {
      shutterColor: shutterBronze,
      sillColor: PALETTE.stoneLight,
      lintelColor: lapisTrim,
    });
    dualFaceWindowPair(body, bx, baseY + 2.60, 0, 2.48, 0.39, 0.38, 0.52, "z", {
      shutterColor: shutterBronze,
      sillColor: PALETTE.stoneLight,
      lintelColor: lapisTrim,
    });
  }
  // Front (+Z) & Rear (-Z) Story 2 burnished-brass balconies + lush emerald hanging planters
  for (const s of [-1, 1] as const) {
    const wz = s * 1.24;
    for (const bx of bayCenters) {
      body.box(1.78, 0.07, 0.28, PALETTE.stoneLight, bx, baseY + 1.40, wz + s * 0.14);
      body.box(1.80, 0.05, 0.06, SUMER.brassBright, bx, baseY + 1.74, wz + s * 0.25);
      for (const rx of [-0.82, 0.82]) {
        body.box(0.055, 0.34, 0.055, PALETTE.brass, bx + rx, baseY + 1.44, wz + s * 0.25);
      }
      sculptedHedgeStrip(body, bx, baseY + 1.47, wz + s * 0.20, 1.38, 0.16, 0.20, { maxTufts: 3, blossoms: true });
    }
  }

  // ---- STORY 4: Setback Warm-Travertine Clerestory Gallery + Stepped Sumerian Terrace Parapets (y = 3.86..4.78) ----
  const s4Y = baseY + 3.56;
  body.box(6.72, 0.94, 2.10, PALETTE.plasterWarm, 0, s4Y, 0);
  for (const sz of [-1, 1]) {
    sculptedHedgeStrip(body, 0, s4Y, sz * 1.18, 6.72, 0.24, 0.28, { curb: true, maxTufts: 6, bright: sz > 0 });
    for (const sx of [-1, 1]) {
      steppedParapet(body, sx * 2.64, s4Y, sz * 1.24, 0.92, 0.14, "x", PALETTE.plasterWarm, PALETTE.stoneLight);
    }
  }
  // Sunlit travertine, glazed-lapis frieze & brass framed recessed dark clerestory arcade (5 bays front & rear!)
  body.box(3.60, 0.68, 2.14, PALETTE.plasterCream, 0, s4Y + 0.18, 0);
  body.box(3.66, 0.06, 2.22, PALETTE.stoneLight, 0, s4Y + 0.18, 0);
  body.box(3.64, 0.12, 2.18, lapisTrim, 0, s4Y + 0.74, 0);
  body.box(3.68, 0.07, 2.24, PALETTE.brass, 0, s4Y + 0.86, 0);
  const openings=5-style, spacing=3.5/openings;
  for (let i=0;i<openings;i++) {
    body.box(spacing*.66, 0.50, 2.19, PALETTE.windowDark, (i-(openings-1)/2)*spacing, s4Y + 0.24, 0);
  }
  for (let i=1;i<openings;i++) {
    body.box(0.09, 0.56, 2.22, SUMER.brassBright, (i-openings/2)*spacing, s4Y + 0.22, 0);
  }
  if(style===1) leanGableRoof(body,roof,3.75,s4Y+.94,2.24,.75,0,0,0,sandstoneWall,.12,.08);
  else hippedRoofWithEaves(body, roof, 4.18, s4Y + 0.94, 2.10, style===2 ? .42 : .74, 0, 0, {
    ridgeW: 2.65,
    ridgeD: 0.26,
    overhang: 0.30,
    corniceColor: PALETTE.brass,
    ridgeColor: SUMER.brassBright,
  });

  // ---- TWIN SANDSTONE-AND-LAPIS CORNER BELVEDERE LANTERN TOWERS (x = ±2.64, apex ~5.72 <= 5.80!) ----
  for (const sx of [-1, 1]) {
    const tx = sx * 2.64;
    body.box(1.42, 1.12, 1.88, sandstoneWall, tx, s4Y, 0);
    body.box(1.48, 0.06, 1.94, PALETTE.stoneLight, tx, s4Y + 0.26, 0);
    body.box(1.46, 0.14, 1.92, lapisTrim, tx, s4Y + 0.90, 0);
    body.box(1.50, 0.09, 1.96, PALETTE.brass, tx, s4Y + 1.04, 0);
    body.box(0.92, 0.54, 1.93, PALETTE.windowDark, tx, s4Y + 0.32, 0);
    body.box(1.47, 0.54, 1.20, PALETTE.windowDark, tx, s4Y + 0.32, 0);
    body.box(0.10, 0.58, 1.97, PALETTE.stoneLight, tx, s4Y + 0.30, 0);
    body.box(1.51, 0.58, 0.10, PALETTE.stoneLight, tx, s4Y + 0.30, 0);
    hippedRoofWithEaves(body, roof, 1.42, s4Y + 1.12, 1.88, 0.54, tx, 0, {
      ridgeW: 0.18,
      ridgeD: 0.42,
      overhang: 0.26,
      corniceColor: PALETTE.brass,
      ridgeColor: SUMER.brassBright,
    });
    octa(body, 0.10, SUMER.brassBright, tx, s4Y + 1.76, 0, 0.85, 1.35, 0.85);
  }

  return finalize("imperialRowInsula", body, roof, { width: 7.2, depth: 3.2, height: 5.8 });
}

/**
 * 3. Connected Roman-Sumerpunk Guild & Market Arcade Terrace (`urbanMarketArcade`, ×20–×35 Mixed Commercial).
 * Flush 6.76-wide dressed-travertine street frontage (`X[-3.38,+3.38]` matching `urbanRowHouses`!) built to
 * alternate organically along dense Day-68/100 avenues: lively 4-arch ground stone merchant colonnade stocked
 * with striped awnings, amphorae, cloth bolts & trade crates; warm ochre/terracotta/travertine 2-to-3-story
 * asymmetric upper craft-loft wings with a central protruding timber goods-hoist gable, right stepped masonry
 * parapet, full 360° shuttered rear courtyard loading facade, and varied multi-level agent-tinted roofs!
 */
export function buildUrbanMarketArcade(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(6.76, 2.74, 0.24, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.24;

  // ---- GROUND FLOOR: Lively 4-Arch Stone Merchant Colonnade (y = 0.24..1.44) ----
  body.box(6.48, 1.18, 1.98, PALETTE.windowDark, 0, baseY, -0.09);
  body.box(6.74, 1.20, 0.16, PALETTE.stoneLight, 0, baseY, -1.04);
  body.box(0.18, 1.20, 2.28, PALETTE.stoneLight, -3.29, baseY, 0.04);
  body.box(0.18, 1.20, 2.28, PALETTE.stoneLight, 3.29, baseY, 0.04);

  // 5 sturdy travertine front arcade piers defining the 4 merchant arches + dark cedar arch lintel beam
  for (const px of [-3.24, -1.64, 0, 1.64, 3.24]) {
    body.box(0.22, 1.04, 0.24, PALETTE.stoneLight, px, baseY, 1.08);
    body.box(0.26, 0.14, 0.28, PALETTE.stoneMid, px, baseY + 1.02, 1.08);
  }
  body.box(6.76, 0.22, 0.28, PALETTE.stoneLight, 0, baseY + 1.00, 1.08);
  body.box(6.74, 0.075, 0.32, PALETTE.timberDark, 0, baseY + 1.16, 1.08);
  for (const sx of [-1, 1]) {
    body.box(0.22, 0.28, 0.28, PALETTE.stoneMid, sx * 3.25, baseY + 0.12, 1.08);
    body.box(0.22, 0.28, 0.28, PALETTE.stoneMid, sx * 3.25, baseY + 0.56, 1.08);
  }
  for (const bx of [-2.46, -0.82, 0.82, 2.46]) {
    body.box(0.22, 0.14, 0.32, PALETTE.stoneMid, bx, baseY + 1.03, 1.08);
    body.box(0.76, 0.84, 0.08, PALETTE.timberDark, bx, baseY, 0.89);
  }
  body.box(6.76, 0.12, 2.42, PALETTE.stoneLight, 0, baseY + 1.20, 0.04);

  // Front (+Z) lively merchant wares & asymmetric striped market awnings
  stripedAwning(body, roof, -2.46, baseY + 1.08, 1.25, 1.38, 0.34, baseY, "+z");
  stripedAwning(body, roof, 2.46, baseY + 1.08, 1.25, 1.38, 0.34, baseY, "+z");
  body.box(1.10, 0.42, 0.30, PALETTE.timberMid, -2.46, baseY, 1.06);
  body.box(0.38, 0.16, 0.22, PALETTE.clothCrimson, -2.70, baseY + 0.42, 1.06);
  body.box(0.36, 0.18, 0.22, PALETTE.clothTeal, -2.22, baseY + 0.42, 1.06);
  body.cyl(0.11, 0.08, 0.32, 6, ACCENT.clayPot, -1.24, baseY, 1.14);
  body.cyl(0.10, 0.075, 0.28, 6, PALETTE.terracotta, -0.44, baseY, 1.16);
  body.box(0.88, 0.40, 0.28, PALETTE.timberMid, 0.94, baseY, 1.06);
  body.box(0.36, 0.16, 0.20, PALETTE.clothOchre, 1.06, baseY + 0.40, 1.06);
  body.box(0.34, 0.34, 0.32, PALETTE.timberLight, 0.40, baseY, 1.14);
  body.box(0.42, 0.38, 0.34, PALETTE.timberLight, 2.18, baseY, 1.12);
  body.box(0.32, 0.28, 0.28, PALETTE.timberMid, 2.20, baseY + 0.38, 1.12);
  body.cyl(0.11, 0.085, 0.32, 6, ACCENT.clayPot, 2.74, baseY, 1.16);

  // Rear (-Z) Courtyard Loading Bay Facade
  rowCourtyardDoor(body, 0.04, baseY, -1.12, 0.96, 0.98, "-z");
  rowCourtyardDoor(body, -2.24, baseY, -1.12, 0.54, 0.90, "-z");
  rowCourtyardDoor(body, 2.26, baseY, -1.12, 0.54, 0.90, "-z");
  body.box(0.40, 0.36, 0.34, PALETTE.timberLight, -1.14, baseY, -1.24);
  oakBarrel(body, 1.16, baseY, -1.26, 0.78, false);

  const upperY = baseY + 1.32;

  // ---- UPPER LEFT WING: 2-Story Sunlit Ochre Craft Loft + Hipped Tiled Roof ----
  const lx = -2.22;
  const lh = 1.44;
  timberFramedBox(body, 2.18, lh, 2.14, lx, upperY, 0, { wallColor: SUMER.sandstoneGold, postSize: 0.10 });
  body.box(0.14, lh + 0.14, 2.20, PALETTE.stoneLight, -3.31, upperY, 0);
  dualFaceWindowPair(body, lx, upperY + 0.42, 0, 2.14, 0.44, 0.40, 0.48, "z", { shutterColor: PALETTE.terracotta, sillColor: PALETTE.timberMid });
  windowFlowerBox(body, lx - 0.44, upperY + 0.40, 1.07, 0.44, "+z", PALETTE.clothOchre);
  hippedRoofWithEaves(body, roof, 2.18, upperY + lh, 2.14, 0.78, lx, 0, {
    ridgeW: 0.88,
    ridgeD: 0.22,
    overhang: 0.16,
    corniceColor: PALETTE.timberMid,
  });
  corbelledChimney(body, lx - 0.52, upperY + lh + 0.22, -0.52, 0.26, 0.76, PALETTE.brickWarm);

  // ---- UPPER CENTER WING: Tall 3-Story Terracotta Guild Loft + Protruding Timber Goods-Hoist Gable ----
  const mx = 0.04;
  const mh = 1.92;
  timberFramedBox(body, 2.34, mh, 2.28, mx, upperY, 0, {
    wallColor: 0xd9b898,
    midBeamY: 0.98,
    postSize: 0.11,
    cornerPosts: false,
  });
  // Dual-face Story 2 paired counting-house windows + Story 3 twin timber loft loading doors
  dualFaceWindowPair(body, mx, upperY + 0.32, 0, 2.28, 0.42, 0.38, 0.50, "z", { shutterColor: ACCENT.shutterBlue });
  body.box(0.84, 0.74, 2.34, PALETTE.timberMid, mx, upperY + 1.10, 0);
  body.box(0.68, 0.66, 2.38, PALETTE.timberDark, mx, upperY + 1.10, 0);
  body.box(0.94, 0.09, 2.42, PALETTE.timberDark, mx, upperY + 1.82, 0);
  leanGableRoof(body, roof, 2.28, upperY + mh, 2.34, 0.80, mx, 0, Math.PI * 0.5, 0xd9b898, 0.15, 0.10);
  // Signature Protruding Timber Goods-Hoist Beam, Diagonal Brace, Brass Pulley & Suspended Cargo Crate (+Z, maxZ = 1.46 <= 1.50!)
  body.box(0.12, 0.13, 0.52, PALETTE.timberDark, mx, upperY + mh + 0.32, 1.16);
  centeredBox(body, 0.09, 0.32, 0.09, PALETTE.timberMid, mx, upperY + mh + 0.20, 1.22, -0.68, 0, 0);
  centeredCyl(body, 0.085, 0.085, 0.06, 6, PALETTE.brass, mx, upperY + mh + 0.26, 1.36, 0, 0, Math.PI * 0.5);
  body.box(0.035, 0.64, 0.035, ACCENT.timberPale, mx, upperY + mh - 0.36, 1.36);
  body.box(0.24, 0.22, 0.20, PALETTE.timberLight, mx, upperY + mh - 0.56, 1.36);

  // ---- UPPER RIGHT WING: 2.5-Story Cream Travertine Guild Wing + Asymmetric Stepped Masonry Parapet ----
  const rx = 2.26;
  const rh = 1.62;
  timberFramedBox(body, 2.16, rh, 2.14, rx, upperY, 0, { wallColor: PALETTE.plasterCream, postSize: 0.10 });
  body.box(0.14, rh + 0.18, 2.20, PALETTE.stoneLight, 3.31, upperY, 0);
  timberBalcony(body, rx, upperY + 0.12, 1.07, 1.46, "+z");
  dualFaceWindowPair(body, rx, upperY + 0.34, 0, 2.14, 0.42, 0.40, 0.50, "z", { shutterColor: ACCENT.shutterBlue, sillColor: PALETTE.timberMid });
  windowFlowerBox(body, rx + 0.42, upperY + 0.32, -1.07, 0.44, "-z", PALETTE.clothCrimson);

  // Asymmetric 3-Step Mediterranean Limestone Parapet + Flat Sunlit Roof Terrace with Cedar Pergola & Amphora
  const paraY = upperY + rh;
  body.box(2.16, 0.24, 0.20, PALETTE.plasterCream, rx, paraY, 0.98);
  body.box(2.20, 0.07, 0.24, PALETTE.stoneLight, rx, paraY + 0.24, 0.98);
  body.box(1.36, 0.22, 0.20, PALETTE.plasterCream, rx - 0.24, paraY + 0.24, 0.98);
  body.box(1.42, 0.07, 0.24, PALETTE.stoneLight, rx - 0.24, paraY + 0.46, 0.98);
  body.box(0.62, 0.18, 0.20, PALETTE.plasterCream, rx - 0.48, paraY + 0.46, 0.98);
  body.box(0.68, 0.07, 0.24, PALETTE.terracotta, rx - 0.48, paraY + 0.64, 0.98);
  body.box(2.12, 0.06, 0.96, PALETTE.stoneLight, rx, paraY, 0.42);
  cedarPergola(body, rx + 0.14, paraY + 0.06, 0.36, 1.42, 0.76, 0.84, true);
  terracottaPot(body, rx - 0.72, paraY + 0.06, 0.48, 0.80);
  centeredBox(roof, 2.16, 0.10, 1.18, PALETTE.whiteRoofBase, rx, paraY + 0.18, -0.52, -0.22, 0, 0);
  body.box(2.16, 0.08, 0.12, PALETTE.timberDark, rx, paraY + 0.16, 0.86);

  return finalize("urbanMarketArcade", body, roof, { width: 6.8, depth: 3.0, height: 4.5 });
}

// ================================================================ 11. ROUND 14 ULTRA-DENSE LEAN-POLY FULL-QUARTER BLOCKS

/**
 * 1. Packed 8-House Roman/Mediterranean Courtyard Quarter (`urbanQuarterBlock`, 9.8 × 9.8 × 4.6, <= 1,850 tris).
 * 1 instanced draw stamps 8 tightly-packed multi-height Mediterranean townhouses mixing overhanging pitched
 * gables, cross-gables, steep narrow-ridge hipped roofs, a sunlit rooftop cedar pergola terrace, terracotta
 * chimney pots, striped café awnings, and a lush inner courtyard with stone well & twin Italian cypresses —
 * eliminating flat-topped waffle roofs across every 20-agent frontier-model city at < 240K tris!
 */
export function buildUrbanQuarterBlock(style: ResidenceStyle = 0): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // Continuous warm travertine street quarter plinth (9.70 × 9.70 × 0.24) + inner cobbled courtyard pad
  body.plinth(9.70, 9.70, 0.24, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.24;
  body.box(4.80, 0.04, 4.40, PALETTE.stoneLight, 0, baseY, -0.12);

  // Ultra-lean house-unit builder: stone wainscoting + plastered upper story + timber wall-plate + dual-face shuttered windows + ground doorway
  const addQuarterHouse = (
    hx: number,
    hz: number,
    w: number,
    d: number,
    h: number,
    wallCol: number,
    lowerCol: number,
    shutterCol: number,
    winAxis: "z" | "x",
    doorFace: FaceDir,
    extraTall = false,
  ) => {
    const lowH = 0.80;
    body.box(w + 0.04, lowH, d + 0.04, lowerCol, hx, baseY, hz);
    body.box(w, h - lowH, d, wallCol, hx, baseY + lowH, hz);
    body.box(w + 0.10, 0.08, d + 0.10, PALETTE.timberMid, hx, baseY + h - 0.07, hz);

    // Lean Story-2 dual-face shuttered window pair (staggered depth -> zero Z-fighting!)
    const span = winAxis === "z" ? d : w;
    const off = (winAxis === "z" ? w : d) * [.23,.175,.273][style]!;
    const pairSpan = off * 2 + 0.68;
    if (winAxis === "z") {
      body.box(pairSpan, 0.065, span + 0.10, PALETTE.stoneLight, hx, baseY + 1.24, hz);
      for (const s of [-1, 1]) {
        body.box(0.62, 0.42, span + 0.04, shutterCol, hx + s * off, baseY + 1.31, hz);
        body.box(0.36, 0.44, span + 0.07, PALETTE.windowDark, hx + s * off, baseY + 1.30, hz);
      }
      if (extraTall) {
        for (const s of [-1, 1]) {
          body.box(0.36, 0.42, span + 0.06, PALETTE.windowDark, hx + s * off, baseY + 2.18, hz);
        }
      }
    } else {
      body.box(span + 0.10, 0.065, pairSpan, PALETTE.stoneLight, hx, baseY + 1.24, hz);
      for (const s of [-1, 1]) {
        body.box(span + 0.04, 0.42, 0.62, shutterCol, hx, baseY + 1.31, hz + s * off);
        body.box(span + 0.07, 0.44, 0.36, PALETTE.windowDark, hx, baseY + 1.30, hz + s * off);
      }
      if (extraTall) {
        for (const s of [-1, 1]) {
          body.box(span + 0.06, 0.42, 0.36, PALETTE.windowDark, hx, baseY + 2.18, hz + s * off);
        }
      }
    }
    // Recessed dark-timber ground shop/courtyard doorway on primary street face (+0.03 proud of wainscoting)
    const ry = doorFace === "+z" ? 0 : doorFace === "-z" ? Math.PI : doorFace === "+x" ? Math.PI * 0.5 : -Math.PI * 0.5;
    const faceOff = (doorFace === "+z" || doorFace === "-z" ? d : w) * 0.5 + 0.02;
    const [dx, dz] = rotXZ(hx, hz, 0, faceOff + 0.025, ry);
    body.box(0.56, 0.74, 0.05, PALETTE.timberDark, dx, baseY, dz, ry);
  };

  // Steep, crisp Mediterranean hipped roof with razor-narrow terracotta ridge (eliminates flat dark slabs!)
  const addCrispHip = (hx: number, wallTopY: number, hz: number, w: number, d: number, roofH: number) => {
    const alongX = w >= d;
    const rw = alongX ? Math.max(0.22, w - d * 0.56) : 0.10;
    const rd = alongX ? 0.10 : Math.max(0.22, d - w * 0.56);
    roof.hipRoof(w + 0.28, roofH, d + 0.28, rw, rd, PALETTE.whiteRoofBase, hx, wallTopY + 0.01, hz);
    body.box(rw + 0.10, 0.07, rd + 0.10, PALETTE.terracotta, hx, wallTopY + roofH, hz);
  };

  // Lean brick chimney topped with a tapered terracotta clay chimney pot (24 tris!)
  const addPotChimney = (cx: number, y: number, cz: number, h: number) => {
    body.box(0.28, h, 0.28, PALETTE.brickWarm, cx, y, cz);
    openCyl(body, 0.075, 0.10, 0.22, 6, ACCENT.clayPot, cx, y + h, cz);
  };

  // Ultra-lean striped shopfront awning (3 boxes = 36t, strictly clamped inside ±4.86!)
  const addLeanAwning = (x: number, topY: number, z: number, w: number, d: number, facing: FaceDir, crimson = true) => {
    const ry = facing === "+z" ? 0 : facing === "-z" ? Math.PI : facing === "+x" ? Math.PI * 0.5 : -Math.PI * 0.5;
    const slope = 0.32;
    const edges = [-0.5, -0.335, -0.145, 0.145, 0.335, 0.5];
    for (let i = 0; i < edges.length - 1; i++) {
      const a = edges[i]!;
      const b = edges[i + 1]!;
      const panelW = Math.max(0.04, (b - a) * w - 0.005);
      const [sx, sz] = rotXZ(x, z, (a + b) * w * 0.5, 0, ry);
      const isCream = i % 2 === 1;
      if (isCream) {
        centeredBox(body, panelW, 0.072, d, PALETTE.clothCream, sx, topY, sz, slope, ry, 0);
      } else if (crimson) {
        centeredBox(body, panelW, 0.072, d, PALETTE.clothCrimson, sx, topY, sz, slope, ry, 0);
      } else {
        centeredBox(roof, panelW, 0.072, d, PALETTE.whiteRoofBase, sx, topY, sz, slope, ry, 0);
      }
    }
  };

  // ---- 8 VARIED CONNECTED MEDITERRANEAN TOWNHOUSES (steep gables, crisp hips, pergola terrace, staggered 2.0..4.54u <= 4.60!) ----
  // H1 (SW Corner — Cozy 2-Story Cream Plaster + Steep Narrow-Ridge Hipped Roof + Red-and-Cream Café Awning + Pot Chimney)
  addQuarterHouse(-3.12, 3.16, 3.04, 2.84, 2.06, PALETTE.plasterCream, PALETTE.stoneLight, ACCENT.shutterGreen, "z", "+z");
  addLeanAwning(-3.12, baseY + 1.00, 4.70, 1.62, 0.26, "+z", true);
  body.box(0.05, 0.42, 0.62, ACCENT.shutterGreen, -4.64, baseY + 1.31, 3.16);
  body.box(0.07, 0.44, 0.36, PALETTE.windowDark, -4.65, baseY + 1.30, 3.16);
  addCrispHip(-3.12, baseY + 2.06, 3.16, 3.04, 2.84, 1.06);
  addPotChimney(-4.04, baseY + 2.40, 2.48, 0.68);

  // H2 (South-East Center — Tall 3-Story Sunlit Ochre + Dramatic Front Cross-Gable + Flower Balcony, peak ~4.46 <= 4.60!)
  addQuarterHouse(1.02, 3.36, 2.58, 2.46, 3.08, SUMER.sandstoneGold, PALETTE.stoneLight, ACCENT.shutterBlue, "z", "+z", true);
  body.box(1.48, 0.07, 0.20, PALETTE.timberDark, 1.02, baseY + 1.10, 4.68);
  sculptedHedgeStrip(body, 1.02, baseY + 1.17, 4.71, 1.36, 0.14, 0.18, { maxTufts: 3, blossoms: true });
  if (style===1) addCrispHip(1.02,baseY+3.08,3.36,2.58,2.46,.81);
  else leanGableRoof(body, roof, 2.46, baseY + 3.08, 2.58, 1.08, 1.02, 3.36, Math.PI * 0.5, SUMER.sandstoneGold, 0.16, 0.10);

  // H3 (SE Corner — Terracotta-Blush 2.5-Story Corner Tavern + Pitched Gable along Z + East Awning + South Street Window)
  addQuarterHouse(3.48, 3.04, 2.34, 3.06, 2.46, 0xd9bfa4, PALETTE.stoneMid, PALETTE.terracotta, "x", "+x");
  addLeanAwning(4.74, baseY + 1.02, 3.04, 1.56, 0.24, "+x", false);
  body.box(0.62, 0.42, 0.05, PALETTE.terracotta, 3.48, baseY + 1.31, 4.57);
  body.box(0.36, 0.44, 0.07, PALETTE.windowDark, 3.48, baseY + 1.30, 4.58);
  leanGableRoof(body, roof, 3.06, baseY + 2.46, 2.34, 1.04, 3.48, 3.04, Math.PI * 0.5, 0xd9bfa4, 0.14, 0.10);
  addPotChimney(3.92, baseY + 2.74, 2.16, 0.72);

  // H4 (West Center — Sunlit Apricot 2.5-Story + Overhanging West Gable)
  addQuarterHouse(-3.48, 0.48, 2.34, 2.50, 2.68, 0xe0c8a4, PALETTE.stoneMid, ACCENT.shutterGreen, "x", "-x");
  leanGableRoof(body, roof, 2.34, baseY + 2.68, 2.50, 1.02, -3.48, 0.48, 0, 0xe0c8a4, 0.14, 0.09);

  // H5 (NW Corner — Tall 3-Story Sandstone Corner Tower-House + Steep Hipped Roof + West Awning, peak ~4.50 <= 4.60!)
  addQuarterHouse(-3.12, -3.10, 3.04, 2.94, 3.10, 0xd8c39d, PALETTE.stoneLight, ACCENT.shutterBlue, "z", "-z", true);
  addLeanAwning(-4.74, baseY + 1.02, -3.10, 1.60, 0.24, "-x", true);
  addCrispHip(-3.12, baseY + 3.10, -3.10, 3.04, 2.94, 1.12);
  addPotChimney(-3.98, baseY + 3.46, -2.38, 0.66);

  // H6 (North-East Center — Cozy 2-Story Cream Plaster + Overhanging Pitched Gable + North Awning)
  addQuarterHouse(0.98, -3.36, 2.58, 2.44, 2.22, PALETTE.plasterCream, PALETTE.stoneLight, ACCENT.shutterGreen, "z", "-z");
  addLeanAwning(0.98, baseY + 1.00, -4.70, 1.54, 0.26, "-z", true);
  leanGableRoof(body, roof, 2.58, baseY + 2.22, 2.44, 1.04, 0.98, -3.36, 0, PALETTE.plasterCream, 0.15, 0.10);

  // H7 (NE Corner — Sunlit 2-Story Terracotta-Blush Roof-Terrace House with Stepped Parapet, North Window & Olive Pergola!)
  addQuarterHouse(3.46, -3.06, 2.36, 3.02, 2.34, 0xd9bfa4, PALETTE.stoneMid, ACCENT.shutterBlue, "x", "+x");
  body.box(0.62, 0.42, 0.05, ACCENT.shutterBlue, 3.46, baseY + 1.31, -4.57);
  body.box(0.36, 0.44, 0.07, PALETTE.windowDark, 3.46, baseY + 1.30, -4.58);
  const terY = baseY + 2.34;
  body.box(2.36, 0.24, 0.16, PALETTE.stoneLight, 3.46, terY, -4.48);
  body.box(1.30, 0.18, 0.16, PALETTE.terracotta, 3.16, terY + 0.24, -4.48);
  for (const sx of [-0.72, 0.72]) {
    for (const sz of [-0.88, 0.88]) {
      body.box(0.08, 0.78, 0.08, PALETTE.timberDark, 3.46 + sx, terY, -3.02 + sz);
    }
  }
  body.box(1.66, 0.07, 1.98, PALETTE.timberMid, 3.46, terY + 0.76, -3.02);
  octa(body, 0.56, PALETTE.leafMid, 3.42, terY + 0.92, -3.04, 1.38, 0.36, 1.62, 0.4);

  // H8 (East Center — Tall 3-Story Cream Plaster + Steep Narrow-Ridge Hipped Roof)
  addQuarterHouse(3.48, -0.42, 2.32, 2.24, 2.86, PALETTE.plasterCream, PALETTE.stoneLight, ACCENT.shutterGreen, "x", "+x", true);
  if(style===2) leanGableRoof(body,roof,2.32,baseY+2.86,2.24,.86,3.48,-.42,0,PORT.cream,.14,.08);
  else addCrispHip(3.48, baseY + 2.86, -0.42, 2.32, 2.24, 1.02);

  // ---- 4 ARCHED ALLEYWAY ENTRANCES (N / S / E / W) WITH SCULPTED BOTANICAL PLANTERS ----
  body.box(1.28, 0.42, 0.54, PALETTE.stoneLight, -0.92, baseY + 1.54, 4.26);
  sculptedHedgeStrip(body, -0.92, baseY + 1.96, 4.26, 1.04, 0.32, 0.22, { maxTufts: 3, blossoms: true });
  body.box(1.26, 0.42, 0.54, PALETTE.stoneLight, -0.92, baseY + 1.54, -4.26);
  sculptedHedgeStrip(body, -0.92, baseY + 1.96, -4.26, 1.02, 0.32, 0.22, { maxTufts: 3 });
  body.box(0.54, 0.42, 0.98, PALETTE.stoneLight, -4.32, baseY + 1.54, -1.20);
  body.box(0.54, 0.42, 0.94, PALETTE.stoneLight, 4.32, baseY + 1.54, 1.10);

  // ---- INTIMATE PAVED INNER COURTYARD: Covered Stone Well + Twin Tall Italian Cypresses ----
  openCyl(body, 0.46, 0.50, 0.52, 6, PALETTE.stoneLight, -0.25, baseY + 0.04, -0.15);
  body.box(0.62, 0.08, 0.62, ACCENT.waterTurquoise, -0.25, baseY + 0.44, -0.15);
  body.box(0.08, 0.78, 0.08, PALETTE.timberDark, -0.60, baseY + 0.48, -0.15);
  body.box(0.08, 0.78, 0.08, PALETTE.timberDark, 0.10, baseY + 0.48, -0.15);
  roof.hipRoof(1.06, 0.42, 0.88, 0.36, 0.08, PALETTE.whiteRoofBase, -0.25, baseY + 1.24, -0.15);

  // Twin sculpted courtyard Italian cypresses rising cleanly above inner eaves
  cypressTree(body, 1.30, baseY + 0.04, -0.92, 2.25, true);
  cypressTree(body, -1.18, baseY + 0.04, 1.04, 1.96, true);

  return finalize("urbanQuarterBlock", body, roof, { width: 9.8, depth: 9.8, height: 4.6 });
}

/**
 * 2. Packed 4-Story Mediterranean-Mesopotamian Imperial Residential Quarter (`imperialQuarterBlock`, 10.2 × 10.2 × 7.2, <= 1,850 tris).
 * 10 interconnected 3-to-4-story dressed-sandstone, cream, and terracotta-blush palazzi framed with subtle
 * royal-lapis cornices, crisp shaded `PALETTE.windowDark` arches (ZERO daytime yellow window stripes!),
 * varied steep overhanging gables, cross-gables, narrow-ridge hipped roofs, terracotta chimney pots, a sunlit
 * belvedere corner pavilion, 2 covered pitched-roof skybridges, and an emerald courtyard fountain & cypresses!
 */
export function buildImperialQuarterBlock(style: ResidenceStyle = 0): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  const lapisTrim = 0x1e3b62;
  const sandstoneWall = 0xd8c39d;
  const blushWall = 0xd9bfa4;
  const travertinePier = 0xcbbda5;

  // Continuous dressed-limestone imperial quarter plinth (10.14 × 10.14 × 0.28)
  body.box(10.14, 0.16, 10.14, PALETTE.stoneDark, 0, 0, 0);
  body.box(10.02, 0.12, 10.02, PALETTE.stoneLight, 0, 0.16, 0);
  const baseY = 0.28;

  // ---- INNER EMERALD HANGING-GARDEN COURT (recessed turquoise basin + gilded fountain obelisk + sculpted hedges + cypresses) ----
  body.box(2.38, 0.10, 2.38, PALETTE.stoneDark, 0, baseY, 0);
  body.box(2.38, 0.16, 0.20, PALETTE.stoneLight, 0, baseY + 0.10, -1.09);
  body.box(2.38, 0.16, 0.20, PALETTE.stoneLight, 0, baseY + 0.10, 1.09);
  body.box(0.20, 0.16, 1.98, PALETTE.stoneLight, -1.09, baseY + 0.10, 0);
  body.box(0.20, 0.16, 1.98, PALETTE.stoneLight, 1.09, baseY + 0.10, 0);
  body.box(1.94, 0.09, 1.94, ACCENT.waterTurquoise, 0, baseY + 0.11, 0);
  body.box(0.24, 0.94, 0.24, PALETTE.stoneMid, 0, baseY + 0.10, 0);
  octa(body, 0.18, SUMER.brassBright, 0, baseY + 1.18, 0, 0.9, 1.5, 0.9);
  for (const s of [-1, 1]) {
    sculptedHedgeStrip(body, 0, baseY, s * 1.58, 2.76, 0.34, 0.32, { curb: true, maxTufts: 4, blossoms: true });
  }
  cypressTree(body, -1.64, baseY, -1.64, 2.45, false);
  cypressTree(body, 1.64, baseY, 1.64, 2.28, false);

  // Steep crisp-ridge Mediterranean hip roof with slim terracotta ridge cap (ZERO flat brass plateaus!)
  const addSteepHip = (hx: number, topY: number, hz: number, w: number, d: number, roofH: number) => {
    const alongX = w >= d;
    const rw = alongX ? Math.max(0.16, w - d * 0.62) : 0.12;
    const rd = alongX ? 0.12 : Math.max(0.16, d - w * 0.62);
    roof.hipRoof(w + 0.26, roofH, d + 0.26, rw, rd, PALETTE.whiteRoofBase, hx, topY, hz);
    body.box(rw + 0.08, 0.07, rd + 0.08, PALETTE.terracotta, hx, topY + roofH - 0.01, hz);
  };

  // Lean brick chimney topped with a tapered terracotta clay chimney pot
  const addChimneyPot = (cx: number, y: number, cz: number, h: number) => {
    body.box(0.30, h, 0.30, PALETTE.brickDark, cx, y, cz);
    openCyl(body, 0.08, 0.105, 0.24, 6, ACCENT.clayPot, cx, y + h, cz);
  };

  // Varied 4-story corner Mediterranean-Mesopotamian palazzo (4 distinct roof crown styles: belvedere / gableZ / gableX / pergolaHip!)
  const addCornerPalazzo = (
    cx: number,
    cz: number,
    w: number,
    d: number,
    h: number,
    wallCol: number,
    crown: "belvedere" | "gableZ" | "gableX" | "terraceHip",
  ) => {
    const arcH = 1.20;
    // Story 1 dressed-limestone arcade pierced cleanly by shaded X & Z colonnade openings
    body.box(w, arcH, d, PALETTE.stoneLight, cx, baseY, cz);
    body.box(w - 0.86, arcH - 0.14, d + 0.06, PALETTE.windowDark, cx, baseY, cz);
    body.box(w + 0.06, arcH - 0.14, d - 0.86, PALETTE.windowDark, cx, baseY, cz);
    body.box(w + 0.10, 0.09, d + 0.10, PALETTE.brass, cx, baseY + arcH, cz);

    const mainY = baseY + arcH + 0.09;
    const mainH = h - arcH - 0.09;
    body.box(w - 0.04, mainH, d - 0.04, wallCol, cx, mainY, cz);
    // Subtle outer royal-lapis corner pilaster + sandstone mid-belt dividing Story 2 & Story 3 + top lapis cornice
    const ox = cx > 0 ? 1 : -1;
    const oz = cz > 0 ? 1 : -1;
    body.box(0.20, mainH, 0.20, lapisTrim, cx + ox * (w * 0.5 - 0.08), mainY, cz + oz * (d * 0.5 - 0.08));
    body.box(w + 0.10, 0.24, d + 0.10, PALETTE.stoneLight, cx, mainY + mainH * 0.43, cz);
    body.box(w + 0.08, 0.14, d + 0.08, lapisTrim, cx, baseY + h - 0.14, cz);

    // 4 crisp dual-face dark recessed window columns spanning Story 2 & Story 3 (bisected by mid-belt -> 16 dark windows!)
    const winSpanH = mainH - 0.52;
    for (const s of [-1, 1]) {
      body.box(0.42, winSpanH, d + 0.04, PALETTE.windowDark, cx + s * (w * 0.22), mainY + 0.24, cz);
      body.box(w + 0.04, winSpanH, 0.42, PALETTE.windowDark, cx, mainY + 0.24, cz + s * (d * 0.22));
    }

    const topY = baseY + h;
    if (crown === "belvedere") {
      // Sculpted terrace planter ledge + Story 4 sunlit cream belvedere with dark arched loggias + steep tiled hip roof
      body.box(w + 0.06, 0.14, d + 0.06, PALETTE.stoneLight, cx, topY, cz);
      sculptedHedgeStrip(body, cx, topY + 0.12, cz + oz * (d * 0.44), w - 0.12, 0.26, 0.22, { maxTufts: 3, bright: true });
      const pY = topY + 0.14;
      const pw = w * 0.72;
      const pd = d * 0.72;
      body.box(pw, 0.92, pd, PALETTE.plasterCream, cx, pY, cz);
      body.box(pw + 0.05, 0.52, pd * 0.54, PALETTE.windowDark, cx, pY + 0.20, cz);
      body.box(pw * 0.54, 0.52, pd + 0.05, PALETTE.windowDark, cx, pY + 0.20, cz);
      body.box(pw + 0.10, 0.08, pd + 0.10, PALETTE.stoneLight, cx, pY + 0.86, cz);
      roof.hipRoof(pw + 0.34, 0.92, pd + 0.34, 0.20, 0.20, PALETTE.whiteRoofBase, cx, pY + 0.92, cz);
      octa(body, 0.11, SUMER.brassBright, cx, pY + 1.92, cz, 0.85, 1.35, 0.85);
    } else if (crown === "gableZ") {
      leanGableRoof(body, roof, d - 0.04, topY, w - 0.04, 1.16, cx, cz, Math.PI * 0.5, wallCol, 0.12, 0.09);
      addChimneyPot(cx - ox * 0.72, topY + 0.24, cz - oz * 0.72, 0.86);
    } else if (crown === "gableX") {
      leanGableRoof(body, roof, w - 0.04, topY, d - 0.04, 1.12, cx, cz, 0, wallCol, 0.12, 0.09);
      addChimneyPot(cx - ox * 0.72, topY + 0.24, cz - oz * 0.72, 0.82);
    } else {
      // Sunlit terraced corner roof: stone cornice + sculpted corner botanical planters + steep narrow-ridge hipped roof
      body.box(w + 0.06, 0.14, d + 0.06, PALETTE.stoneLight, cx, topY, cz);
      addSteepHip(cx, topY + 0.14, cz, w - 0.04, d - 0.04, 1.12);
      addChimneyPot(cx - ox * 0.68, topY + 0.42, cz - oz * 0.68, 0.72);
    }
  };

  // Varied 3-story interconnected flank insula (ZERO daytime yellow amberWarm bands! Crisp dark windows + pitched gables & steep hips!)
  const addFlankInsula = (
    fx: number,
    fz: number,
    w: number,
    d: number,
    h: number,
    winAxis: "z" | "x",
    wallCol: number,
    gable: boolean,
  ) => {
    const arcH = 1.14;
    body.box(w, arcH, d, PALETTE.stoneLight, fx, baseY, fz);
    if (winAxis === "z") {
      body.box(w - 0.36, arcH - 0.14, d + 0.06, PALETTE.windowDark, fx, baseY, fz);
    } else {
      body.box(w + 0.06, arcH - 0.14, d - 0.36, PALETTE.windowDark, fx, baseY, fz);
    }
    body.box(w, h - arcH, d - 0.04, wallCol, fx, baseY + arcH, fz);
    body.box(w + 0.08, 0.20, d + 0.08, PALETTE.stoneLight, fx, baseY + arcH + (h - arcH) * 0.45, fz);
    body.box(w + 0.08, 0.12, d + 0.08, lapisTrim, fx, baseY + h - 0.12, fz);

    // Story 2 & Story 3 recessed dark windows cleanly bisected by the mid-story limestone stringcourse (zero yellow strips!)
    const off = (winAxis === "z" ? w : d) * 0.24;
    const winH = h - arcH - 0.46;
    if (winAxis === "z") {
      for (const s of [-1, 1]) {
        body.box(0.36, winH, d + 0.04, PALETTE.windowDark, fx + s * off, baseY + arcH + 0.18, fz);
      }
    } else {
      for (const s of [-1, 1]) {
        body.box(w + 0.04, winH, 0.36, PALETTE.windowDark, fx, baseY + arcH + 0.18, fz + s * off);
      }
    }

    const topY = baseY + h;
    if (gable) {
      const ry = winAxis === "z" ? Math.PI * 0.5 : 0;
      const gLen = winAxis === "z" ? d - 0.04 : w;
      const gSpan = winAxis === "z" ? w : d - 0.04;
      leanGableRoof(body, roof, gLen, topY, gSpan, 1.02, fx, fz, ry, wallCol, 0.14, 0.08);
    } else {
      addSteepHip(fx, topY, fz, w, d - 0.04, 0.98);
    }
  };

  // ---- 4 VARIED CORNER IMPERIAL PALAZZI (strictly inside ±5.06 <= ±5.10, organic skyline 5.4u..7.12u <= 7.20!) ----
  const crowns=["gableZ","terraceHip","belvedere","gableX"] as const;
  addCornerPalazzo(-3.38, 3.38, 2.96, 2.96, 4.46, PALETTE.plasterCream, crowns[style]);
  addCornerPalazzo(3.38, 3.38, 2.96, 2.96, 4.10, blushWall, crowns[style+1]!);
  addCornerPalazzo(-3.38, -3.38, 2.96, 2.96, 4.66, sandstoneWall, crowns[(style+2)%4]!);
  addCornerPalazzo(3.38, -3.38, 2.96, 2.96, 4.38, PALETTE.plasterWarm, crowns[(style+3)%4]!);

  // ---- 6 INTERCONNECTED 3-STORY FLANK INSULAE (staggered heights 3.26..3.92 + mixed gables & steep hips!) ----
  addFlankInsula(-1.22, 3.60, 1.44, 2.56, 3.26, "z", PALETTE.plasterWarm, false);
  addFlankInsula(1.24, 3.60, 1.40, 2.56, 3.84, "z", sandstoneWall, true);
  addFlankInsula(-1.24, -3.60, 1.42, 2.56, 3.74, "z", PALETTE.plasterCream, false);
  addFlankInsula(1.24, -3.60, 1.42, 2.56, 3.30, "z", blushWall, false);
  addFlankInsula(-3.60, 0.64, 2.56, 2.56, 3.92, "x", PALETTE.plasterCream, false);
  addFlankInsula(3.60, -0.64, 2.56, 2.56, 3.64, "x", sandstoneWall, true);

  // ---- 2 COVERED MEDITERRANEAN SKYBRIDGES SPANNING SOUTH & EAST ALLEYS (dark gallery windows + crisp pitched roofs!) ----
  // Skybridge #1 across South Alley (+Z, x = +0.02, z = +4.12)
  body.box(1.38, 0.14, 1.06, PALETTE.stoneLight, 0.02, baseY + 2.34, 4.12);
  body.box(1.26, 0.54, 0.92, PALETTE.plasterCream, 0.02, baseY + 2.48, 4.12);
  body.box(0.84, 0.34, 0.98, PALETTE.windowDark, 0.02, baseY + 2.58, 4.12);
  body.box(1.34, 0.10, 1.02, lapisTrim, 0.02, baseY + 2.98, 4.12);
  roof.hipRoof(1.42, 0.44, 1.14, 0.56, 0.10, PALETTE.whiteRoofBase, 0.02, baseY + 3.08, 4.12);

  // Skybridge #2 across East Alley (+X, x = +4.12, z = +1.30)
  body.box(1.06, 0.14, 1.44, PALETTE.stoneLight, 4.12, baseY + 2.60, 1.30);
  body.box(0.92, 0.54, 1.32, PALETTE.plasterWarm, 4.12, baseY + 2.74, 1.30);
  body.box(0.98, 0.34, 0.88, PALETTE.windowDark, 4.12, baseY + 2.84, 1.30);
  body.box(1.02, 0.10, 1.40, lapisTrim, 4.12, baseY + 3.24, 1.30);
  roof.hipRoof(1.14, 0.44, 1.46, 0.10, 0.58, PALETTE.whiteRoofBase, 4.12, baseY + 3.34, 1.30);

  // Travertine gateway arches spanning North Alley (-Z) & West Alley (-X) topped with sculpted botanical planters
  body.box(1.22, 0.42, 0.64, travertinePier, 0, baseY + 1.62, -4.38);
  sculptedHedgeStrip(body, 0, baseY + 2.04, -4.38, 1.04, 0.36, 0.22, { maxTufts: 3, blossoms: true });
  body.box(0.64, 0.42, 1.42, travertinePier, -4.38, baseY + 1.62, -1.30);
  sculptedHedgeStrip(body, -4.38, baseY + 2.04, -1.30, 0.36, 1.18, 0.22, { maxTufts: 3 });

  return finalize("imperialQuarterBlock", body, roof, { width: 10.2, depth: 10.2, height: 7.2 });
}

// ================================================================ 12. ROUND 17 MIDDLE-PHASE CONSTRUCTION SITES

/**
 * Exact endpoint-to-endpoint timber/rope strut using MeshComposer's "YXZ" Euler convention:
 * R_y(ry) * R_x(rx) * (0,1,0) = (sin(ry)*sin(rx), cos(rx), cos(ry)*sin(rx)).
 */
function timberStrut(
  m: MeshComposer,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  thickness: number,
  colorHex: number,
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-4) return;
  const horiz = Math.hypot(dx, dz);
  const rx = Math.atan2(horiz, dy);
  const ry = horiz > 1e-5 ? Math.atan2(dx, dz) : 0;
  centeredBox(m, thickness, len, thickness, colorHex, (x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5, rx, ry, 0);
}

/**
 * 1. Small Middle-Phase Construction Site (`constructionSmall`, 3.2 × 3.2 × 3.4, <= 650 tris).
 * Raised dressed-limestone foundation, stepped half-built stone & mudbrick wall courses, exposed
 * timber floor joists, 4 corner scaffold poles with diagonal cross-braces & plank catwalks, leaning
 * builder's ladder, sloped agent-tinted rain tarp (`roof`), stacked cut-stone blocks, mortar barrel,
 * and a live `animated` (`bobY`) rope-hoisted timber beam suspended from the overhead hoist rail!
 */
export function buildConstructionSmall(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // ---- RAISED DRESSED-LIMESTONE FOUNDATION PLINTH + NON-COPLANAR SUBFLOOR & STEP ----
  body.plinth(3.04, 3.04, 0.24, PALETTE.stoneMid, 0, 0, 0);
  body.box(2.44, 0.06, 2.44, PALETTE.stoneLight, 0, 0.24, 0); // +0.06 step above plinth -> ZERO Z-fighting!
  body.box(0.84, 0.14, 0.22, PALETTE.stoneLight, 0, 0, 1.46); // front threshold step (maxZ = 1.57 <= 1.60)
  const floorY = 0.30;

  // ---- HALF-BUILT STEPPED STONE & WARM MUDBRICK WALL COURSES (100% physically supported, ZERO floating joists!) ----
  // Rear (-Z) rising stone lower course + stepped warm brick/mudbrick masonry courses
  body.box(2.16, 0.62, 0.24, PALETTE.stoneLight, 0, floorY, -0.96);
  body.box(1.52, 0.54, 0.22, PALETTE.brickWarm, -0.30, floorY + 0.62, -0.96);
  body.box(0.76, 0.34, 0.22, PALETTE.plasterWarm, -0.64, floorY + 1.16, -0.96);
  // Left (-X) wall cleanly abutting rear face at z = -0.84 (zero corner Z-fighting!)
  body.box(0.24, 0.62, 1.80, PALETTE.stoneLight, -0.96, floorY, 0.06);
  body.box(0.22, 0.54, 1.38, PALETTE.plasterCream, -0.96, floorY + 0.62, -0.15);
  // Right (+X) wall rising to 1.16 on the rear-mid span so overhead floor joists rest solidly on BOTH walls!
  body.box(0.24, 0.62, 1.68, PALETTE.stoneLight, 0.96, floorY, 0.00);
  body.box(0.22, 0.54, 1.08, PALETTE.brickWarm, 0.96, floorY + 0.62, -0.30);
  // Front (+Z) doorway piers (matching 0.72 height!) + rough-hewn timber doorway lintel resting solidly on BOTH piers!
  body.box(0.64, 0.72, 0.24, PALETTE.stoneLight, -0.76, floorY, 0.96);
  body.box(0.64, 0.72, 0.24, PALETTE.stoneLight, 0.76, floorY, 0.96);
  body.box(1.88, 0.11, 0.28, PALETTE.timberDark, 0, floorY + 0.72, 0.96);
  // 2 exposed chestnut timber floor joists spanning solidly wall-to-wall across the completed rear/mid mudbrick courses!
  for (const jz of [-0.54, -0.02]) {
    body.box(2.14, 0.10, 0.10, PALETTE.timberMid, 0, floorY + 1.16, jz);
  }

  // ---- TIMBER CORNER SCAFFOLD POLES, TOP GANTRY STRINGERS, CROSS-BRACES, PLANK CATWALKS & LEANING LADDER ----
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      body.box(0.09, 2.66, 0.09, PALETTE.timberMid, sx * 1.32, 0.24, sz * 1.32);
    }
  }
  // Mid-rear support pole for the builder's sun-tarp awning
  body.box(0.08, 2.52, 0.08, PALETTE.timberMid, 0.02, 0.24, -1.32);
  // Top horizontal gantry stringer rails resting solidly across the left & right corner scaffold poles (`y = 2.84`)
  body.box(0.09, 0.09, 2.76, PALETTE.timberDark, -1.32, 2.84, 0);
  body.box(0.09, 0.09, 2.76, PALETTE.timberDark, 1.32, 2.84, 0);
  // Horizontal ledger rails + non-overlapping L-shaped wooden plank catwalks (rear -Z & left -X)
  body.box(2.74, 0.07, 0.07, PALETTE.timberDark, 0, 1.62, -1.40);
  body.box(0.07, 0.07, 2.74, PALETTE.timberDark, -1.40, 1.62, 0);
  body.box(2.68, 0.07, 0.32, PALETTE.timberLight, 0, 1.69, -1.28);
  body.box(0.32, 0.07, 2.34, PALETTE.timberLight, -1.28, 1.69, 0.06); // starts at z = -1.11, clear of rear catwalk!
  // Guard rails at top of rear & left scaffold
  body.box(2.74, 0.07, 0.07, PALETTE.timberDark, 0, 2.46, -1.40);
  body.box(0.07, 0.07, 2.74, PALETTE.timberDark, -1.40, 2.46, 0);
  // 3 proud diagonal cross-braces offset cleanly outside poles (zero coplanar clash!)
  timberStrut(body, -1.32, 0.36, -1.42, 1.32, 1.60, -1.42, 0.06, PALETTE.timberDark);
  timberStrut(body, -1.42, 0.36, -1.32, -1.42, 1.60, 1.32, 0.06, PALETTE.timberDark);
  timberStrut(body, 1.42, 0.36, -1.32, 1.42, 1.60, 1.32, 0.06, PALETTE.timberMid);

  // Sloped builder's sun-tarp awning (`roof` agent-tinted) seated squarely onto rear-left poles & mid-rear pole!
  centeredBox(roof, 1.44, 0.06, 0.96, PALETTE.whiteRoofBase, -0.66, 2.66, -0.96, 0.20, 0, 0);

  // Leaning wooden builder's ladder against the front-left catwalk (2 rails + 3 rungs)
  timberStrut(body, -1.06, 0.24, 1.46, -1.06, 1.78, 1.06, 0.055, PALETTE.timberDark);
  timberStrut(body, -0.68, 0.24, 1.46, -0.68, 1.78, 1.06, 0.055, PALETTE.timberDark);
  for (const t of [0.22, 0.48, 0.74]) {
    body.box(0.42, 0.045, 0.05, PALETTE.timberLight, -0.87, 0.24 + 1.54 * t, 1.46 - 0.40 * t);
  }

  // ---- STACKED CUT-STONE MASONRY BLOCKS & LIME-MORTAR BARREL ----
  body.box(0.46, 0.24, 0.32, PALETTE.stoneLight, 0.68, floorY, 1.24);
  body.box(0.42, 0.24, 0.30, PALETTE.stoneMid, 0.74, floorY + 0.24, 1.24);
  body.box(0.36, 0.20, 0.28, PALETTE.stoneLight, 1.18, floorY, 0.94);
  openCyl(body, 0.20, 0.18, 0.48, 6, PALETTE.timberMid, 1.22, 0.24, 0.36);
  body.cyl(0.17, 0.17, 0.06, 6, PALETTE.plasterCream, 1.22, 0.66, 0.36); // lime mortar fill

  // ---- OVERHEAD HOIST GALLOWS BEAM RESTING SQUARELY ON BOTH TOP GANTRY STRINGERS + `animated` (`bobY`) TIMBER BEAM ----
  body.box(2.82, 0.11, 0.11, PALETTE.timberDark, 0, 2.93, 0.18);
  body.box(0.14, 0.16, 0.14, PALETTE.brass, 0.12, 2.79, 0.18);

  const anim = new MeshComposer();
  // Local pivot = [0.12, 2.06, 0.18]; bobY sweeps ±0.14 -> Y[1.76, 2.90 <= 3.40]!
  anim.box(0.04, 0.70, 0.04, ACCENT.timberPale, 0, 0.00, 0); // taut hoist rope tucked cleanly inside brass pulley!
  anim.box(1.18, 0.14, 0.14, PALETTE.timberLight, 0, -0.14, 0, 0.28); // suspended rough-hewn timber beam
  anim.box(0.06, 0.18, 0.18, PALETTE.timberDark, -0.24, -0.16, 0.07, 0.28); // left sling strap
  anim.box(0.06, 0.18, 0.18, PALETTE.timberDark, 0.24, -0.16, -0.07, 0.28); // right sling strap

  const animated: AnimatedSubPart = {
    geometry: anim.build(),
    pivot: [0.12, 2.06, 0.18],
    mode: "bobY",
  };

  return finalize("constructionSmall", body, roof, { width: 3.2, depth: 3.2, height: 3.4 }, animated);
}

/**
 * 2. Large Middle-Phase Compound / Citadel Construction Site (`constructionLarge`, 5.2 × 5.2 × 5.8, <= 1,100 tris).
 * Monumental stepped limestone foundation, multi-bay stone arch footings with timber arch centering,
 * exposed heavy timber joists, two-tier timber scaffolding with cross-braces & catwalks, sloped
 * agent-tinted builder's tarp awning (`roof`), stacked ashlar blocks & lumber, and an unmistakable
 * wooden Roman A-frame treadwheel crane with `animated` (`bobY`) hoisted cut-stone block!
 */
export function buildConstructionLarge(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // ---- MONUMENTAL STEPPED DRESSED-LIMESTONE FOUNDATION PLATFORM ----
  body.box(5.04, 0.22, 5.04, PALETTE.stoneDark, 0, 0, 0);
  body.box(4.62, 0.14, 4.62, PALETTE.stoneMid, 0, 0.22, 0); // strictly stepped +0.14 above outer base!
  const floorY = 0.36;

  // ---- MULTI-BAY STONE ARCH FOOTINGS & RISING MASONRY WALLS (ZERO CORNER Z-FIGHTING!) ----
  // 4 dressed-limestone front arcade piers (`z = +1.64`)
  const frontPiers: readonly [number, number][] = [
    [-1.66, 1.82],
    [-0.56, 1.82],
    [0.56, 1.76],
    [1.66, 1.24],
  ];
  for (const [px, ph] of frontPiers) {
    body.box(0.46, 0.16, 0.46, PALETTE.stoneDark, px, floorY, 1.64);
    body.box(0.36, ph - 0.16, 0.36, PALETTE.stoneLight, px, floorY + 0.16, 1.64);
  }
  // Completed stone arch lintel over left bay + wooden arch-centering falsework frame under center bay!
  body.box(1.48, 0.32, 0.38, PALETTE.stoneLight, -1.11, floorY + 1.82, 1.64);
  body.box(0.76, 0.08, 0.26, PALETTE.timberLight, 0, floorY + 1.48, 1.64);
  timberStrut(body, -0.38, floorY + 1.50, 1.64, 0, floorY + 1.80, 1.64, 0.07, PALETTE.timberMid);
  timberStrut(body, 0.38, floorY + 1.50, 1.64, 0, floorY + 1.80, 1.64, 0.07, PALETTE.timberMid);
  body.box(1.18, 0.24, 0.38, PALETTE.stoneMid, 0, floorY + 1.82, 1.64);

  // Rear (-Z) grand rising sandstone & brick wall with stepped construction progress courses
  body.box(3.68, 1.38, 0.30, PALETTE.stoneLight, 0, floorY, -1.64);
  body.box(2.58, 0.66, 0.28, SUMER.sandstoneGold, -0.52, floorY + 1.38, -1.64);
  body.box(1.36, 0.48, 0.28, PALETTE.brickWarm, -1.08, floorY + 2.04, -1.64);
  // Left (-X) & Right (+X) rising walls cleanly abutting between z = -1.46 and z = +1.42 (zero corner overlap!)
  body.box(0.30, 1.82, 2.88, PALETTE.stoneLight, -1.66, floorY, -0.02);
  body.box(0.28, 0.54, 1.86, SUMER.sandstoneGold, -1.66, floorY + 1.82, -0.52);
  // Right (+X) wall stepped up to 1.72 on rear half so joists rest solidly on BOTH walls!
  body.box(0.30, 1.72, 1.24, PALETTE.stoneLight, 1.66, floorY, -0.84);
  body.box(0.30, 0.96, 1.06, PALETTE.stoneLight, 1.66, floorY, 0.31);

  // 3 exposed heavy chestnut timber floor joists resting 100% solidly on BOTH walls (leaving open crane bay!)
  body.box(3.56, 0.13, 0.13, PALETTE.timberDark, 0, floorY + 1.72, -1.16);
  body.box(3.56, 0.13, 0.13, PALETTE.timberDark, 0, floorY + 1.72, -0.58);
  body.box(2.38, 0.13, 0.13, PALETTE.timberDark, -0.56, floorY + 1.72, 1.06); // rests solidly on left wall & center-right pier!

  // ---- TWO-TIER TIMBER SCAFFOLDING WRAPPING LEFT (-X) & REAR (-Z) ----
  const poleCoords: readonly [number, number][] = [
    [-2.18, -2.18],
    [0.0, -2.18],
    [2.18, -2.18],
    [-2.18, 0.0],
    [-2.18, 2.18],
    [2.18, 0.0],
  ];
  for (const [px, pz] of poleCoords) {
    body.box(0.10, 3.74, 0.10, PALETTE.timberMid, px, 0.22, pz);
  }
  // Tier 1 (y = 1.86) & Tier 2 (y = 3.24) non-overlapping wooden plank catwalks + guard rails
  for (const cy of [1.86, 3.24]) {
    body.box(4.48, 0.08, 0.36, PALETTE.timberLight, 0, cy, -2.14);
    body.box(0.36, 0.08, 4.02, PALETTE.timberLight, -2.14, cy, 0.20); // starts at z = -1.81 -> zero corner overlap!
    body.box(4.52, 0.07, 0.07, PALETTE.timberDark, 0, cy + 0.56, -2.26);
    body.box(0.07, 0.07, 4.52, PALETTE.timberDark, -2.26, cy + 0.56, 0);
  }
  // 4 proud diagonal scaffold cross-braces
  timberStrut(body, -2.18, 0.36, -2.28, 0.0, 1.84, -2.28, 0.065, PALETTE.timberDark);
  timberStrut(body, 0.0, 1.94, -2.28, 2.18, 3.22, -2.28, 0.065, PALETTE.timberDark);
  timberStrut(body, -2.28, 0.36, -2.18, -2.28, 1.84, 0.0, 0.065, PALETTE.timberDark);
  timberStrut(body, -2.28, 1.94, 0.0, -2.28, 3.22, 2.18, 0.065, PALETTE.timberDark);

  // ---- BUILDER'S SLOPED AGENT-TINTED TARP AWNING (`roof`, supported on ALL 4 corners!) + CUT-STONE & LUMBER YARD ----
  body.box(0.09, 1.66, 0.09, PALETTE.timberMid, 0.68, floorY, 2.22);
  body.box(0.09, 1.66, 0.09, PALETTE.timberMid, 2.18, floorY, 2.22);
  body.box(0.09, 1.92, 0.09, PALETTE.timberMid, 0.68, floorY, 1.22);
  body.box(0.09, 1.92, 0.09, PALETTE.timberMid, 2.18, floorY, 1.22);
  centeredBox(roof, 1.84, 0.07, 1.24, PALETTE.whiteRoofBase, 1.44, 2.14, 1.72, 0.26, 0, 0);
  centeredBox(body, 0.26, 0.08, 1.26, PALETTE.clothCream, 1.06, 2.148, 1.72, 0.26, 0, 0);
  centeredBox(body, 0.26, 0.08, 1.26, PALETTE.clothCream, 1.82, 2.148, 1.72, 0.26, 0, 0);
  // Neatly stacked cut-stone ashlar blocks, sawn lumber planks & lime-mortar barrel
  body.box(0.58, 0.32, 0.40, PALETTE.stoneLight, 1.86, floorY, 1.26);
  body.box(0.52, 0.28, 0.36, PALETTE.stoneMid, 1.84, floorY + 0.32, 1.26);
  body.box(1.12, 0.14, 0.42, PALETTE.timberLight, 1.34, floorY, 2.02);
  body.box(1.04, 0.14, 0.34, ACCENT.timberPale, 1.36, floorY + 0.14, 2.02);
  openCyl(body, 0.22, 0.20, 0.52, 6, PALETTE.timberMid, 2.18, floorY, 0.52);
  body.cyl(0.19, 0.19, 0.06, 6, PALETTE.plasterCream, 2.18, floorY + 0.46, 0.52);

  // ---- SHOWSTOPPER: WOODEN ROMAN A-FRAME TREADWHEEL CRANE (`y = 0.36..5.54 <= 5.80!`) ----
  // Heavy timber crane skid deck + stone counterweight box
  body.box(1.76, 0.14, 1.28, PALETTE.timberDark, -0.08, floorY, -0.18);
  body.box(0.64, 0.52, 0.64, PALETTE.stoneDark, -0.82, floorY + 0.14, -0.22);
  const apexX = 0.82;
  const apexY = 5.44;
  const apexZ = 0.12;
  // Twin soaring A-frame timber legs converging to the crane head
  timberStrut(body, -0.36, floorY + 0.14, -0.70, apexX, apexY, apexZ, 0.13, PALETTE.timberMid);
  timberStrut(body, -0.36, floorY + 0.14, 0.34, apexX, apexY, apexZ, 0.13, PALETTE.timberMid);
  // Horizontal A-frame cross-ties + rear angled backstay anchored into the stone counterweight
  body.box(0.11, 0.11, 0.86, PALETTE.timberDark, 0.06, 2.28, -0.12);
  body.box(0.10, 0.10, 0.52, PALETTE.timberDark, 0.46, 3.92, 0.02);
  timberStrut(body, -0.82, floorY + 0.64, -0.22, apexX - 0.04, apexY - 0.08, apexZ, 0.10, PALETTE.timberDark);

  // Authentic Roman Wooden Treadwheel Drum (elevated cleanly on axle journal posts — unmistakable silhouette!)
  const twX = -0.16;
  const twY = 1.62;
  const twZ = -0.14;
  body.box(0.11, 1.18, 0.11, PALETTE.timberDark, twX, floorY + 0.14, twZ - 0.42);
  body.box(0.11, 1.18, 0.11, PALETTE.timberDark, twX, floorY + 0.14, twZ + 0.42);
  centeredCyl(body, 0.86, 0.86, 0.38, 8, PALETTE.timberLight, twX, twY, twZ, Math.PI * 0.5, 0, 0, true);
  centeredBox(body, 1.66, 0.08, 0.08, PALETTE.timberDark, twX, twY, twZ, 0, 0, 0.35);
  centeredBox(body, 1.66, 0.08, 0.08, PALETTE.timberDark, twX, twY, twZ, 0, 0, 0.35 + Math.PI * 0.5);
  centeredCyl(body, 0.11, 0.11, 0.98, 6, PALETTE.timberDark, twX, twY, twZ, Math.PI * 0.5, 0, 0);

  // Brass apex hoist pulley + inclined winch cable running from pulley down to treadwheel axle
  body.box(0.22, 0.24, 0.22, PALETTE.brass, apexX, apexY - 0.18, apexZ);
  timberStrut(body, twX, twY, twZ, apexX, apexY - 0.14, apexZ, 0.04, ACCENT.timberPale);

  // ---- `animated` (`bobY`) HOISTED CUT-LIMESTONE BLOCK SUSPENDED FROM THE CRANE APEX! ----
  const anim = new MeshComposer();
  // Local pivot = [0.82, 3.38, 0.12]; bobY sweeps ±0.14 -> Y[2.80, 5.26 <= 5.80]!
  anim.box(0.045, 1.72, 0.045, ACCENT.timberPale, 0, 0.00, 0); // taut hoist cable seated cleanly in apex pulley!
  anim.box(0.68, 0.44, 0.56, PALETTE.stoneLight, 0, -0.44, 0, 0.22); // cut-limestone ashlar block
  anim.box(0.74, 0.08, 0.10, PALETTE.iron, 0, -0.26, 0, 0.22); // iron lifting clamp band X
  anim.box(0.10, 0.48, 0.62, PALETTE.timberDark, 0, -0.46, 0, 0.22); // timber hoist cradle harness Z

  const animated: AnimatedSubPart = {
    geometry: anim.build(),
    pivot: [apexX, 3.38, apexZ],
    mode: "bobY",
  };

  return finalize("constructionLarge", body, roof, { width: 5.2, depth: 5.2, height: 5.8 }, animated);
}

// ================================================================ Public Export

export const WORKSHOP_AND_CIVIC_BUILDERS: Record<WorkshopAndCivicAssetKey, () => AssetBundle> = {
  houseL1: buildHouseL1,
  houseL2: buildHouseL2,
  houseL3: buildHouseL3,
  houseL4: buildHouseL4,
  greatHouse: buildGreatHouse,

  guildHallL1: buildGuildHallL1,
  guildHallL2: buildGuildHallL2,
  guildHallL3: buildGuildHallL3,

  bakeryL1: buildBakeryL1,
  bakeryL2: buildBakeryL2,
  bakeryL3: buildBakeryL3,

  weaveryL1: buildWeaveryL1,
  weaveryL2: buildWeaveryL2,
  weaveryL3: buildWeaveryL3,

  kilnL1: buildKilnL1,
  kilnL2: buildKilnL2,
  kilnL3: buildKilnL3,

  joineryL1: buildJoineryL1,
  joineryL2: buildJoineryL2,
  joineryL3: buildJoineryL3,

  wineryL1: buildWineryL1,
  wineryL2: buildWineryL2,
  wineryL3: buildWineryL3,
};

export function buildWorkshopAndCivicAssets(): WorkshopAndCivicAssets {
  return {
    houseL1: buildHouseL1(),
    houseL2: buildHouseL2(),
    houseL3: buildHouseL3(),
    houseL4: buildHouseL4(),
    greatHouse: buildGreatHouse(),

    guildHallL1: buildGuildHallL1(),
    guildHallL2: buildGuildHallL2(),
    guildHallL3: buildGuildHallL3(),

    bakeryL1: buildBakeryL1(),
    bakeryL2: buildBakeryL2(),
    bakeryL3: buildBakeryL3(),

    weaveryL1: buildWeaveryL1(),
    weaveryL2: buildWeaveryL2(),
    weaveryL3: buildWeaveryL3(),

    kilnL1: buildKilnL1(),
    kilnL2: buildKilnL2(),
    kilnL3: buildKilnL3(),

    joineryL1: buildJoineryL1(),
    joineryL2: buildJoineryL2(),
    joineryL3: buildJoineryL3(),

    wineryL1: buildWineryL1(),
    wineryL2: buildWineryL2(),
    wineryL3: buildWineryL3(),
  };
}

/** Re-export Original ERiDU handcrafted architectural primitives so L4–L10 artisan builders share identical visual DNA. */
export {
  ACCENT,
  SUMER,
  centeredBox,
  centeredCyl,
  openCyl,
  octa,
  gablePediment,
  rotXZ,
  overhangingGableRoof,
  hippedRoofWithEaves,
  timberFramedBox,
  cornerQuoins,
  cedarPergola,
  steppedParapet,
  terracottaAwning,
  archedDoorway,
  framedWindow,
  corbelledChimney,
  stripedAwning,
  classicalColumn,
  cypressTree,
  courtyardFountain,
  flourSack,
  terracottaPot,
  oakBarrel,
  woodenCrate,
  woodpile,
  brickPallet,
  lumberStack,
  clothDryingRack,
  vineArbor,
  wineScrewPress,
  buildWindmillTower,
  buildWindmillSails,
  collaredKilnFlue,
  glowingFirebox,
  buildJibCraneBoom,
  buildAnimatedWaterwheel,
  buildRooftopPennant,
  dyeVat,
  wheelbarrow,
  furnitureDisplay,
  hangingGardenRing,
  brassRibbedTier,
  processionalRamp,
  buildGardenCascade,
  buildGearedFlywheel,
  buildVerticalWindTurbine,
  buildFountainJet,
  buildTwinAcropolisBanners,
  addFoliageTuft,
  sculptedHedgeStrip,
  finalize as finalizeClassicBundle,
};
export type { FaceDir };


// Smaller existing compounds keep their original massing. On their solid
// stone ranges the projecting casing supplies the recess for the sash.
function insetLight(f:Wall,u:number,y:number,w:number,h:number,arched=false,shutter:number=verde) {
  const {rect,ledge,b,at}=f;
  rect(u,y,.009,w,h,walnut);
  rect(u,y+.046,.016,w-.088,h-.082,glass);
  rect(u,y,.028,.042,h,PORT.bronze);
  rect(u,y+h*.61,.029,w,.042,walnut);
  ledge(u,y-.065,.115,w+.176,.075,PORT.cornice);
  rect(u,y+h-.018,.046,w+.16,.061,PORT.shade);
  for(const s of sides)rect(u+s*w*.61,y,.038,w*.22,h,shutter);
  if(!arched)return;
  const r=w/2,neck=y+h;
  for(const dir of sides)ledge(u+dir*(r+.048),y,.087,.089,h,PORT.stone);
  const arc=(j:number,t:number,d:number)=>at(u+(r+t)*Math.cos(j*Math.PI/5),neck+(r+t)*.74*Math.sin(j*Math.PI/5),d);
  for(let i=0;i<5;i++) {
    b.face(0x293f47,at(u,neck,.033),arc(i,0,.033),arc(i+1,0,.033));
    b.face(PORT.base,arc(i,0,.09),arc(i+1,0,.09),arc(i+1,0,.033),arc(i,0,.033));
    b.face(i===2?PORT.cornice:PORT.shade,arc(i,0,.09),arc(i,.102,.09),arc(i+1,.102,.09),arc(i+1,0,.09));
  }
  b.face(PORT.gilt,at(u-.057,neck+r*.754,.095),at(u+.057,neck+r*.754,.095),at(u,neck+r*.53,.095));
}

// Window heads and tension ribs sit tangent to the eight stone facets.
function granaryVents(b:MeshComposer,x:number,z:number,r:number,y:number,height:number) {
  for(let i=0;i<8;i++) {
    const a=i*Math.PI/4,s=Math.sin(a),c=Math.cos(a);
    const f=elevation(b,{x,z,w:r*1.86,d:r*1.86},i/2);
    f.rect(0,y+.056,.014,r*.398,height-.112,glass);
    f.rect(0,y+.056,.032,.045,height-.112,walnut);
    f.ledge(0,y,.083,r*.566,.078,PORT.stone);
    f.ledge(0,y+height-.089,.087,r*.566,.087,PORT.shade);
    b.box(.061,height+.353,.069,PORT.bronze,x+s*r*.914+c*r*.375,y-.176,z+c*r*.914-s*r*.375,a);
  }
}

// Work in wall coordinates. The same jamb depth, bedding planes and pane UVs
// survive a quarter turn, including on the two normally hidden elevations.
type Block = { x:number; z:number; w:number; d:number };
type Wall = ReturnType<typeof elevation>;
const sides = [-1,1] as const;
const glass = PALETTE.windowGlass;
const walnut = 0x4c3025, cedar = 0x884a30, verde = 0x35675e;

function elevation(b:MeshComposer, lot:Block, side:number) {
  const {x,z,w,d}=lot, a=side*Math.PI/2, c=Math.cos(a), s=Math.sin(a);
  const span=side%2 ? d:w, edge=(side%2 ? w:d)/2;
  const at=(u:number,y:number,t=0):Point=>[x+c*u+s*(edge+t),y,z-s*u+c*(edge+t)];
  function rect(u:number,y:number,t:number,width:number,h:number,color:number) {
    const l=u-width/2,r=u+width/2;
    b.face(color,at(l,y,t),at(r,y,t),at(r,y+h,t),at(l,y+h,t));
  }
  // Relief let into the masonry. Omit only the buried face.
  function ledge(u:number,y:number,t:number,width:number,h:number,color:number,back=0) {
    const l=u-width/2,r=u+width/2;
    rect(u,y,t,width,h,color);
    b.face(color,at(l,y+h,t),at(r,y+h,t),at(r,y+h,back),at(l,y+h,back));
    b.face(color,at(l,y,back),at(r,y,back),at(r,y,t),at(l,y,t));
    for(const dir of sides) {
      const px=u+dir*width/2,f=dir>0?t:back,k=dir>0?back:t;
      b.face(color,at(px,y,f),at(px,y,k),at(px,y+h,k),at(px,y+h,f));
    }
  }
  function box(u:number,y:number,t:number,width:number,h:number,depth:number,color:number) {
    const [px,,pz]=at(u,y,t);
    b.box(width,h,depth,color,px,y,pz,a);
  }
  function rake(u:number,v:number,to:number,top:number,t:number,width:number,depth:number,color:number) {
    const [px,py,pz]=at((u+to)/2,(v+top)/2,t);
    centeredBox(b,Math.hypot(u-to,v-top)+.016,width,depth,color,px,py,pz,0,a,Math.atan2(top-v,to-u));
  }
  return {at,rect,ledge,box,rake,b,span,a};
}

// The wall stops at the arris. A four-sided stone reveal returns into
// the opening, with the sash further back than both the shutters and trim.
function opening(f:Wall,u:number,y:number,w:number,h:number,arch:boolean,shutter:number,
  compact:boolean,door=false,depth=.12) {
  const {b,at,rect,ledge}=f, r=w/2, l=u-r, right=u+r;
  const rise=arch?Math.min(r*.96,h*.34):0, spring=y+h-rise, head=y+h;
  const t=Math.min(.115,w*.134,h*.125), back=-depth, trim=door?PORT.stone:PORT.shade;
  const pane=door?walnut:glass;
  rect(u,y,back,w,spring-y,PORT.recess);
  if(!door) {
    rect(u,y+t*.48,back+.007,w-t,spring-y-t*.96,pane);
    rect(u,y,back+.021,t*.58,spring-y,walnut);
    rect(u,y+(spring-y)*.57,back+.022,w,t*.46,walnut);
  } else {
    for(const s of sides) {
      const x=u+s*w*.236;
      rect(x,y,back+.012,w*.434,spring-y-.04,cedar);
      for(const pct of [.19,.76]) rect(x,y+(spring-y)*pct,back+.023,w*.4,t*.54,PORT.bronze);
      rect(u+s*t*.72,y+(spring-y)*.43,back+.024,t*.55,t*1.35,PORT.gilt);
    }
  }
  for(const s of sides) {
    const px=u+s*r, z0=s<0?.045:back, z1=s<0?back:.045;
    b.face(trim,at(px,y,z0),at(px,y,z1),at(px,spring,z1),at(px,spring,z0));
    rect(px+s*t*.5,y,.045,t,spring-y,trim);
    const edge=px+s*t;
    b.face(trim,at(edge,y,s<0?0:.045),at(edge,y,s<0?.045:0),
      at(edge,spring,s<0?.045:0),at(edge,spring,s<0?0:.045));
    if(shutter) {
      const inner=px+s*t,outer=inner+s*w*.31;
      const slat=(j:number,k:number)=>at(j?outer:inner,y+k,.054+(j?.063:0));
      const i=s<0?1:0, j=1-i, sh=spring-y;
      b.face(shutter,slat(i,0),slat(j,0),slat(j,sh),slat(i,sh));
      const n=compact?3:5;
      for(let k=1;k<=n;k++) {
        const v=sh*k/(n+1),lip=(q:number)=>at(q?outer:inner,y+v-.036,.087+(q?.063:0));
        b.face(shutter===verde?0x659182:0xb6744d,lip(i),lip(j),slat(j,v+.024),slat(i,v+.024));
      }
    }
  }
  if(arch) {
    const n=compact?5:7;
    const arc=(i:number,extra:number,z:number)=>at(u+(r+extra)*Math.cos(i*Math.PI/n),
      spring+(rise+extra)*Math.sin(i*Math.PI/n),z);
    for(let i=0;i<n;i++) {
      const key=i===(n-1)/2, color=key?PORT.cornice:i%2?PORT.shade:PORT.stone;
      const a=arc(i,0,.045),e=arc(i+1,0,.045);
      b.face(door?PORT.recess:0x39464a,at(u,spring,back),arc(i,0,back),arc(i+1,0,back));
      b.face(PORT.base,a,e,arc(i+1,0,back),arc(i,0,back));
      b.face(color,a,arc(i,t,.045),arc(i+1,t,.045),e);
      // Fill the two spandrels up to the square head of the rough opening.
      const cap=(j:number)=>at(u+r*Math.cos(j*Math.PI/n),head);
      b.face(trim,arc(i,0,0),cap(i),cap(i+1),arc(i+1,0,0));
    }
  } else {
    b.face(PORT.base,at(l,head,back),at(right,head,back),at(right,head,.05),at(l,head,.05));
    if(compact) rect(u,head,.05,w+t*2,t,PORT.stone);
    else ledge(u,head,.108,w+t*2.9,t,PORT.stone);
  }
  ledge(u,y-t*.87,.159,w+t*3.1,t*.87,PORT.cornice,back);
}

type RangeSpec = {
  floors:number; bays:number; returns:number; color:number; accent:number;
  shutters?:number; civic?:boolean; arched?:boolean; timber?:boolean;
  entry?:boolean; compact?:boolean; rearDoor?:boolean; pilasters?:boolean;
};

// Build the masonry *between* openings instead of covering solid walls with
// decals. The upper and lower strips span a single bay, so there is no overlap.
export function inhabitedRange(p:PortBuilding,lot:Block,base:number,eaves:number,spec:RangeSpec) {
  const {body:b}=p,{x,z,w,d}=lot;
  const {floors,bays,returns,color,accent,civic,timber,compact}=spec;
  const pitch=(eaves-base)/floors;
  b.box(w+.29,.13,d+.29,PORT.base,x,base,z);
  b.box(w+.18,.085,d+.18,PORT.stone,x,base+.13,z);
  for(let k=0;k<floors;k++) {
    const y=base+k*pitch,top=y+pitch;
    const finish=k===0&&floors>1 ? (timber?0xc7ab85:PORT.stone) : k%2&&civic?0xe2bb85:color;
    if(k) {
      b.box(w+.19,.115,d+.19,timber?walnut:PORT.cornice,x,y-.06,z);
      b.box(w+.125,.066,d+.125,accent,x,y+.055,z);
    }
    for(let side=0;side<4;side++) {
      const f=elevation(b,lot,side),{rect,at,span}=f;
      const entry=k===0&&(side===0&&spec.entry || side===2&&spec.rearDoor);
      const n=side%2?returns:entry?3:bays, bay=(span-.29)/n;
      const arch=!!(civic||spec.arched);
      let cursor=-span/2;
      for(let j=0;j<n;j++) {
        const door=!!entry&&j===1, u=bay*(j-(n-1)/2);
        const shutter=door?0:spec.shutters??0;
        const ww=Math.min(bay*(door?.85:shutter?.45:arch?.585:.52),pitch*(door?.61:.46));
        const bottom=y+(door?.215:Math.max(.32,pitch*(civic?.19:.235)));
        const head=top-Math.max(.265,pitch*(door?.125:.202));
        const left=u-ww/2, end=j===n-1?span/2:u+ww/2;
        rect((cursor+left)/2,y,0,left-cursor,pitch,finish);
        rect(u,y,0,ww,bottom-y,finish);
        rect(u,head,0,ww,top-head,finish);
        if(j===n-1)rect((u+ww/2+end)/2,y,0,end-u-ww/2,pitch,finish);
        cursor=end;
        opening(f,u,bottom,ww,head-bottom,arch||door,shutter,!!compact,door,Math.min(.18,ww*.18));
        if((civic||spec.pilasters)&&j>0&&(!compact||!civic||side%2===0)) {
          const px=u-bay/2,wide=Math.min(.235,bay*.154);
          f.ledge(px,y+.11,.108,wide,pitch-.29,PORT.stone);
          for(const s of sides)rect(px+s*wide*.22,y+.18,.112,wide*.115,pitch-.48,PORT.base);
          rect(px,top-.29,.115,wide*1.43,.11,PORT.cornice);
        }
        if(timber&&k>0&&j>0) f.ledge(u-bay/2,y+.08,.087,.104,pitch-.13,walnut);
      }
      if(timber&&k>0)for(const dir of sides) {
        const a=dir*(span/2-.11);
        f.rake(a,top-.58,a-dir*.48,top-.095,.086,.093,.069,cedar);
      }
      // Alternating long and short returns wrap each corner.
      for(const dir of sides) {
        if(civic) {
          const u=dir*(span/2-.086);
          f.ledge(u,y,.113,.211,pitch-.15,PORT.stone);
          rect(u,y+.12,.121,.072,pitch-.43,PORT.base);
          continue;
        }
        const courses=compact?3:5;
        for(let i=0;i<courses;i++) {
          const len=Math.min(span*.085,(i+side)%2?.198:.317),height=(pitch-.16)/courses;
          const yy=y+.085+i*height,edge=dir*span/2,t=.073;
          rect(edge-dir*(len-t)/2,yy,t,len+t,height-.02,i%2?PORT.shade:PORT.cornice);
          const u=edge-dir*len, z0=dir>0?0:t,z1=t-z0;
          b.face(PORT.base,at(u,yy,z0),at(u,yy,z1),at(u,yy+height-.02,z1),at(u,yy+height-.02,z0));
        }
      }
    }
  }
  b.box(w+.23,.135,d+.23,accent,x,eaves-.224,z);
  b.box(w+.37,.094,d+.37,PORT.cornice,x,eaves-.094,z);
  // A solid bearing plane for any tower or terrace above.
  b.face(PORT.shade,[x-w/2,eaves,z-d/2],[x-w/2,eaves,z+d/2],[x+w/2,eaves,z+d/2],[x+w/2,eaves,z-d/2]);
}

function balcony(f:Wall,u:number,y:number,w:number,run:number,marble=false) {
  const rail=marble?PORT.stone:0x544639;
  f.box(u,y-.115,run/2,w,.145,run+.09,marble?PORT.cornice:cedar);
  f.box(u,y+.51,run,w,.068,.084,rail);
  f.box(u,y+.107,run,w,.052,.066,rail);
  for(const s of sides) {
    f.box(u+s*(w/2-.044),y+.51,run/2,.087,.072,run,rail);
    f.box(u+s*w*.39,y-.32,run*.28,.135,.21,run*.63,PORT.shade);
  }
  const count=Math.ceil(w/.31);
  for(let i=0;i<=count;i++)f.box(u+(w-.095)*(i/count-.5),y+.025,run,marble?.088:.043,.49,.065,rail);
}

function dentils(b:MeshComposer,lot:Block,y:number,n:number) {
  for(let side=0;side<4;side++) {
    const f=elevation(b,lot,side);
    for(let j=0;j<n;j++) {
      const u=f.span*((j+.5)/n-.5);
      f.ledge(u,y-.273,.174,.133,.141,PORT.cornice,.043);
    }
  }
}

function chimney(b:MeshComposer,x:number,base:number,z:number,top:number,brick=false) {
  const h=top-base,cap=Math.min(.29,h*.24);
  b.box(.431,h-cap,.45,brick?0xad5135:PORT.shade,x,base,z);
  b.box(.47,.065,.49,PORT.base,x,top-cap-.25,z);
  b.box(.538,.112,.54,PORT.cornice,x,top-cap-.112,z);
  for(const s of sides) {
    b.cyl(.084,.104,cap,6,PORT.tile,x+s*.112,top-cap,z);
    b.cyl(.061,.061,.008,6,PORT.recess,x+s*.112,top-.007,z);
  }
}

// Slopes are emitted directly into the tintable batch. The soffit, fascia,
// gable infill and projecting timbers stay in their own material colours.
export function tiledRange(p:PortBuilding,lot:Block,y:number,peak:number,
  style:ResidenceStyle=0,compact=false,over=.31) {
  const turn=style===1?1:0,hip=style===2;
  const {body:b,roof:r}=p,{x,z}=lot;
  const w=(turn?lot.d:lot.w)+2*over,d=(turn?lot.w:lot.d)+2*over;
  const a=turn*Math.PI/2, rise=peak-y-.106, ridge=w*(hip?.54:1);
  b.box(w,.086,d,walnut,x,y-.048,z,a);
  if(hip) r.hipRoof(w,rise,d,ridge,.076,PORT.white,x,y+.038,z,a);
  else {
    for(const dir of sides) {
      const f=elevation(b,lot,dir===1?turn:turn+2);
      const t=over-d/2;
      r.face(PORT.white,f.at(-w/2,y+.038,over),f.at(w/2,y+.038,over),
        f.at(w/2,y+.038+rise,t),f.at(-w/2,y+.038+rise,t));
      const g=elevation(b,lot,dir===1?turn+1:(turn+3)%4);
      const v=y+.038;
      b.face(0xe4c194,g.at(-d/2,v,over-.046),g.at(d/2,v,over-.046),g.at(0,v+rise,over-.046));
      for(const s of sides) {
        g.rake(0,v+rise-.022,s*d/2,v,over-.018,.09,.082,cedar);
        g.rect(s*d*.088,v+.075,over-.036,.072,rise*.46,walnut);
      }
      g.rect(0,v+.038,over-.033,.095,rise*.91,cedar);
      g.rect(0,v+rise*.394,over-.027,d*.5,.073,cedar);
    }
  }
  b.box(ridge+.026,.106,.163,0xa74429,x,peak-.106,z,a);
  for(const s of sides) {
    const f=elevation(b,lot,s===1?turn:turn+2);
    const n=compact?5:9;
    for(let i=0;i<n;i++)f.ledge((i/(n-1)-.5)*(w-.51),y-.143,over+.035,.099,.115,cedar,.058);
    for(const u of [-ridge*.45,ridge*.45]) {
      const [px,,pz]=f.at(u,y,over-d/2);
      if(s>0)b.box(.096,.117,.192,0xd77747,px,peak-.117,pz,a);
    }
  }
}

function dormer(p:PortBuilding,lot:Block,y:number,peak:number,side:number,u:number) {
  const f=elevation(p.body,lot,side),rise=peak-y, h=rise*.57,w=Math.min(1.38,f.span*.32);
  const front=-.024, run=(side%2?lot.w:lot.d)*.316;
  
  // Cheeks start at the wall plate and terminate inside the main rafters.
  f.box(u,y,front-run/2,w,h,run,PORT.cream);
  f.rect(u,y+h*.24,front+.011,w*.43,h*.61,glass);
  f.ledge(u,y+h*.17,.08,w*.66,.072,PORT.stone,front);
  f.rect(u,y+h*.24,.013,.047,h*.61,walnut);
  for(const dir of sides) f.ledge(u+dir*w*.316,y+h*.24,.061,w*.16,h*.61,verde,front);
  // Cut both valleys to the main roof pitch. A rectangular dormer cap
  // would otherwise show an unsupported rear gable against the skyline.
  const extent=(side%2?lot.w:lot.d)/2, half=w/2+.102;
  const valley=(v:number)=>.295-(extent+.295)*(v-.038)/(rise-.106);
  const valleyFoot=Math.max(-extent,valley(h)),valleyHead=Math.max(-extent,valley(rise*.86));
  for(const s of sides) {
    const a=f.at(u+s*half,y+h,.147),c=f.at(u,y+rise*.86,.147);
    const k=f.at(u,y+rise*.86,valleyHead),l=f.at(u+s*half,y+h,valleyFoot);
    if(s<0)p.roof.face(PORT.white,a,c,k,l);
    else p.roof.face(PORT.white,c,a,l,k);
  }
  p.body.face(PORT.stone,f.at(u-w*.55,y+h,.144),f.at(u+w*.55,y+h,.144),f.at(u,y+h+rise*.277,.144));
  for(const dir of sides)f.rake(u,y+h+rise*.285,u+dir*(w/2+.102),y+h,.15,.062,.059,cedar);
}

export function colonnade(p:PortBuilding,lot:Block,side:number,base:number,top:number,
  width:number,run:number,n:number,arched:boolean,fluted=false) {
  const f=elevation(p.body,lot,side),span=width/n,r=Math.min(span*.41,(top-base)*.36);
  const spring=top-.169-(arched?r*1.25:0);
  for(let i=0;i<=n;i++) {
    const u=-width/2+i*span;
    const [x,,z]=f.at(u,base,run-.168);
    p.column(x,base,z,spring-base,Math.min(span*.102,.148),fluted);
    if(arched&&i<n) {
      const [px,,pz]=f.at(u+span/2,base,run-.168);
      p.arch(px,spring,pz,r,.236,f.a,5);
    }
  }
  f.box(0,top-.182,run/2,width+.42,.184,run+.123,PORT.cornice);
  f.rect(0,top-.145,run+.066,width+.38,.082,PORT.lapis);
}

export type ResidenceStyle = 0 | 1 | 2;
export const hasResidentialStyles=(id:string)=>/^(houseL|greatHouse|urbanMidriseBlock|urbanRowHouses|urbanQuarterBlock|imperialQuarterBlock|imperialRowInsula)/.test(id);

function residence(p:PortBuilding,level:number,style:ResidenceStyle) {
  const {body:b,w,d,h,id}=p;
  const early=level<4,grand=level>=8,villa=id.startsWith("greatHouse"),urban=id.startsWith("urban");
  const base=.185, peak=h-.14;
  const eaves=peak-Math.min(w*(early?.198:.218),h*.254);
  const floors=Math.max(1,Math.round((eaves-base)/(villa?3.6:level===3?2.36:2.79)));
  const pitch=(eaves-base)/floors;
  const front=d*(villa?.015:urban?.303:early?.276:.216), rear=-d*(villa?.412:.389);
  const lot={x:0,z:(front+rear)/2,w:w*(villa?.844:urban?.879:.801),d:front-rear};
  const tint=[PORT.cream,0xecc395,0xd49671][style]!;
  const shutters=[verde,cedar,0x405372][style]!;
  const accent=grand||villa?PORT.lapis:style===2?verde:walnut;
  b.plinth(w*.977,d*.977,base,PORT.base);
  inhabitedRange(p,lot,base,eaves,{floors,bays:level===3?2:urban?4:3,returns:villa||level===3?1:2,
    color:tint,accent,shutters,entry:true,rearDoor:level!==3,compact:early||floors>=3||villa});
  dentils(b,lot,eaves,level===3?3:early?4:grand?8:6);
  tiledRange(p,lot,eaves,peak,style,early,.295);
  const x=style===1?-lot.w*.18:-lot.w*.325;
  chimney(b,x,eaves-.14,lot.z+lot.d*(style===1?-.29:-.128),h-.015);
  const street=elevation(b,lot,0),garden=elevation(b,lot,2);
  if(level>=2) dormer(p,lot,eaves,peak,style===1?1:0,style===1?0:lot.w*.119);
  if(grand) dormer(p,lot,eaves,peak,style===1?3:2,-lot.w*.119);
  const run=villa?d*.168:Math.min(d*.177,d*.463-front);
  const top=base+pitch-.045;
  if(villa) {
    // The pair of low side ranges embrace a sunken court. Their roof ridges
    // are independent of the rear range, never stacked on a sloping roof.
    for(const dir of sides) {
      const wing={x:dir*w*.332,z:d*.216,w:w*.189,d:d*.403};
      const beam=base+Math.min(pitch*.92,3.16);
      b.box(wing.w,beam-base,wing.d,tint,wing.x,base,wing.z);
      b.box(wing.w+.186,.21,wing.d+.18,PORT.shade,wing.x,base,wing.z);
      b.box(wing.w+.27,.14,wing.d+.24,accent,wing.x,beam-.14,wing.z);
      for(const side of [0,1,3]) {
        const f=elevation(b,wing,side);
        for(const u of side===0?[0]:[-.74,.74]) {
          f.ledge(u,base+.601,.075,.684,beam-base-1.09,walnut);
          f.rect(u,base+.68,.081,.515,beam-base-1.25,glass);
          f.rect(u,base+.68,.09,.05,beam-base-1.25,cedar);
          f.ledge(u,base+.52,.16,.835,.09,PORT.stone);
          for(const s of sides)f.rect(u+s*.44,base+.615,.049,.176,beam-base-1.12,shutters);
        }
      }
      p.roof.hipRoof(wing.w+.47,.62,wing.d+.44,.126,wing.d*.68,PORT.white,wing.x,beam,wing.z);
      b.box(.172,.092,wing.d*.7,PORT.tile,wing.x,beam+.61,wing.z);
    }
    const pool=d*.245;
    b.box(w*.256,.084,d*.244,PORT.stone,0,base,pool);
    b.box(w*.219,.023,d*.203,0x4c908c,0,base+.084,pool);
  }
  const span=villa?w*.36:Math.min(lot.w*.77,early?2.36:4.49);
  if(early) {
    for(const s of sides) {
      street.box(s*span*.42,base,run-.11,.118,pitch*.802,.125,cedar);
      street.rake(s*span*.42,base+pitch*.802-.39,s*(span*.42-.36),base+pitch*.802,run-.11,.083,.086,walnut);
    }
    const v=base+pitch*.802;
    street.box(0,v-.07,run-.11,span,.132,.179,walnut);
    p.roof.gableRoof(span+.16,.246,run+.32,PORT.white,0,v+.061,front+run*.48);
  } else {
    colonnade(p,lot,0,base,top,span,run,3,style!==2,grand&&level===9);
    balcony(street,0,top+.086,span+.27,run-.034,villa);
    if(grand) {
      const k=floors-1;
      colonnade(p,lot,0,base+k*pitch,eaves,span*.96,.658,3,true);
      // The top gallery rests on the balcony slab and its corbels.
      balcony(street,0,base+k*pitch,span+.28,.672);
    }
  }
  if(floors>1)balcony(garden,0,base+pitch,lot.w*.495,Math.min(.477,d*.097));
  else {
    garden.box(0,base+pitch*.871,.173,1.52,.092,.441,cedar);
    for(const dir of sides)garden.box(dir*.575,base+pitch*.871-.194,.109,.131,.2,.29,walnut);
  }
  for(const f of [street,garden]) {
    f.box(0,base,.173,1.493,.114,.362,PORT.shade);
    f.box(0,base+.114,.101,1.36,.1,.25,PORT.stone);
  }
  return p.finish();
}

function basilica(p:PortBuilding,level:number) {
  const {w,d,h,body:b,roof:r}=p,early=level<=3,grand=level>=8;
  const base=.392, z=-d*.088,low={x:0,z,w:w*.757,d:d*.615};
  const floorCount=early?1:level<6?2:grand?3:2;
  const shoulder=h*(early?.468:grand?.558:.538);
  const pitch=(shoulder-base)/floorCount;
  b.plinth(w*.969,d*.96,base,PORT.base);
  const color=level%3===0?0xe4b37c:PORT.cream;
  const spec={color,accent:PORT.lapis,civic:true,compact:true};
  inhabitedRange(p,low,base,shoulder,{...spec,floors:floorCount,bays:3,returns:early?1:2,entry:true});
  const porch=low.d/2+z+d*.152, top=base+pitch*.862;
  const span=w*.477;
  if(early) {
    for(const dir of sides)p.column(dir*span*.376,base,porch-.21,top-base,.148);
    b.box(span,.161,d*.176,PORT.stone,0,top-.161,porch-d*.088);
    p.pediment(0,top,porch,span,d*.176,.48,5);
  } else {
    p.portico(0,base,porch,span,top-base,d*.163,4,grand,.682);
    balcony(elevation(b,low,2),0,base+pitch,low.w*.62,.621,true);
    if(grand) {
      colonnade(p,low,2,base,base+pitch-.05,low.w*.58,.64,3,true);
      colonnade(p,low,0,base+pitch*2,shoulder,low.w*.795,.72,3,true);
      balcony(elevation(b,low,0),0,base+pitch*2,low.w*.854,.73,true);
    }
  }
  p.stairs(span*.84,d*.477,d*.263,base+.213,early?3:5);
  // A receding clerestory built on the same centre as the nave. Each
  // exposed bay has a glazed lunette order, including the rear pediment.
  const cler={x:0,z,w:w*.506,d:d*.416};
  const cap=h*(early?.735:.778);
  const bays=grand?3:2;
  inhabitedRange(p,cler,shoulder,cap,{...spec,floors:1,bays,returns:early?1:2,
    color:PORT.cream,compact:true});
  for(const [tier,at] of [[low,shoulder],[cler,cap]] as const) {
    for(let i=0;i<4;i++) {
      const wall=elevation(b,tier,i);
      const n=grand?15:5;
      for(let j=0;j<n;j++) {
        const a=wall.span*((j+.5)/n-.5),y=at-.155;
        b.face(PORT.gilt,wall.at(a-.085,y,.119),wall.at(a,y-.061,.119),
          wall.at(a+.085,y,.119),wall.at(a,y+.061,.119));
      }
    }
  }
  // Square belfry, open arches and a hanging bronze bell on a real beam.
  const tw=w*(early?.227:.269), foot=cap+.112, bellTop=cap+(h-cap)*.55;
  b.box(tw+.39,.119,tw+.39,PORT.shade,0,cap,z);
  for(const sx of sides)for(const sz of sides){
    const x=sx*tw*.414,bz=z+sz*tw*.414;
    b.box(tw*.146,bellTop-foot,tw*.146,PORT.stone,x,foot,bz);
    if(!early)b.box(tw*.2,.136,tw*.2,PORT.cornice,x,bellTop-.19,bz);
  }
  if(!early)for(let side=0;side<4;side++) {
    const f=elevation(b,{x:0,z,w:tw*.828,d:tw*.828},side);
    const [x,,bz]=f.at(0,0);
    p.arch(x,bellTop-tw*.415,bz,tw*.337,tw*.147,f.a,5);
  }
  const bell=bellTop-foot;
  b.box(tw+.32,.172,tw+.32,PORT.lapis,0,bellTop-.02,z);
  b.box(tw+.5,.098,tw+.5,PORT.cornice,0,bellTop+.142,z);
  b.cyl(tw*.103,tw*.224,bell*.49,8,PORT.bronze,0,bellTop-bell*.481,z);
  b.cyl(tw*.223,tw*.253,.099,8,PORT.gilt,0,bellTop-bell*.49-.054,z);
  r.hipRoof(tw+.56,h-bellTop-.54,tw+.56,.147,.147,PORT.white,0,bellTop+.235,z);
  b.cyl(.083,.174,.26,6,PORT.bronze,0,h-.351,z);
  b.cone(.096,.124,6,PORT.gilt,0,h-.128,z);
  return p.finish();
}

export function buildResidence(id:string,w:number,d:number,h:number,style:ResidenceStyle=0):AssetBundle {
  if(id==="urbanRowHouses")return buildUrbanRowHouses(style);
  if(id==="imperialRowInsula")return buildImperialRowInsula(style);
  if(id==="urbanQuarterBlock")return buildUrbanQuarterBlock(style);
  if(id==="imperialQuarterBlock")return buildImperialQuarterBlock(style);
  const p=new PortBuilding(id,w,d,h),level=Number(id.split("L")[1]??4);
  return id.startsWith("guildHall")?basilica(p,level):residence(p,level,style);
}


// Workshops share the bearing walls and eaves of the street, but the
// courtyard layout, roof profile and machinery follow the trade.
function leanTo(p:PortBuilding,x:number,y:number,z:number,w:number,d:number,h:number,arch=false) {
  const b=p.body,span=w-.24,top=y+h;
  for(const s of sides) {
    for(const dir of sides)b.box(.128,h,.13,cedar,x+s*span/2,y,z+dir*(d/2-.117));
    b.box(.154,.112,d,walnut,x+s*span/2,top-.106,z);
    b.box(w,.124,.147,cedar,x,top-.118,z+s*(d/2-.117));
  }
  if(arch) p.arch(x,top-span*.52,z+d/2-.117,span*.412,.166,0,5);
  p.roof.gableRoof(w+.165,.353,d+.17,PORT.white,x,top,z);
  b.box(w+.184,.08,.102,PORT.tile,x,top+.329,z);
}

function clothCanopy(p:PortBuilding,x:number,y:number,z:number,w:number,run:number,color:number) {
  const b=p.body;
  for(const dir of sides)b.box(.081,y-.35,.084,walnut,x+dir*w*.454,.16,z+run-.047);
  b.box(w,.083,.086,cedar,x,y-.221,z+run-.047);
  for(let i=0;i<7;i++) {
    const l=x+w*(i/7-.5),r=l+w/7,cloth=i%2?PORT.cornice:color;
    const a:Point=[l,y-.184,z+run],e:Point=[r,y-.184,z+run];
    b.face(cloth,a,e,[r,y,z],[l,y,z]);
    b.face(cloth,[l,y,z],[r,y,z],e,a);
    b.face(cloth,[l,y-.34,z+run],[r,y-.34,z+run],e,a);
    b.face(cloth,[l,y-.34,z+run],[(l+r)/2,y-.427,z+run],[r,y-.34,z+run]);
  }
}

function fireMouth(p:PortBuilding,x:number,y:number,z:number,r:number) {
  const b=p.body, spring=y+r*1.14;
  b.box(r*2.39,r*1.15,.297,0x74331f,x,y,z-.063);
  p.panel(x,y+.018,z+.092,r*1.93,r*1.12,PORT.recess);
  p.panel(x,y+.027,z+.098,r*1.63,r*.754,PALETTE.hearthGlow);
  p.panel(x,y+.035,z+.105,r*.961,r*.493,0xffbb47);
  for(const s of sides)p.panel(x+s*r*.47,y+.032,z+.119,.038,r,PALETTE.iron);
  for(let i=0;i<5;i++) {
    const pt=(j:number):Point=>[x+Math.cos(j*Math.PI/5)*r,spring+Math.sin(j*Math.PI/5)*r,z+.088];
    b.face(PORT.recess,[x,spring,z+.088],pt(i),pt(i+1));
  }
  p.arch(x,spring,z+.031,r,.212,0,5,false);
}

function bakehouse(p:PortBuilding,lot:Block,eaves:number,peak:number,level:number) {
  const {body:b,w,d}=p,base=.16, early=level<4;
  const cx=-w*.346,cz=d*.274,size=w*.111;
  b.cyl(size,size,.682,8,0xb56744,cx,base,cz);
  b.dome(size,8,0xc87249,cx,base+.676,cz,.799);
  fireMouth(p,cx,base+.093,cz+size*.921,.261);
  chimney(b,lot.x-lot.w*.295,eaves-.193,lot.z-.17,peak+.408,true);
  dormer(p,lot,eaves,peak,0,lot.w*.132);
  const sx=-w*.022,sz=lot.z+lot.d/2;
  clothCanopy(p,sx,Math.min(eaves-.22,2.184),sz,w*.242,d*.269,PORT.red);
  b.box(w*.216,.554,.408,cedar,sx,base,d*.235);
  b.box(w*.238,.091,.501,0xc28b52,sx,base+.55,d*.235);
  for(let i=-1;i<=1;i++) {
    const x=sx+w*.069*i;
    b.dome(.158,5,0xe4ab51,x,base+.64,d*.235,1.04);
  }
  flourSack(b,sx+w*.082,base,d*.357,1.09);
  if(!early) {
    b.cyl(size*1.04,size*1.04,.115,8,PORT.shade,cx,base+.59,cz);
    flourSack(b,sx-w*.029,base,d*.362,.953);
    flourSack(b,sx+w*.019,base,d*.417,.82);
  }
}

function bottleKiln(p:PortBuilding,x:number,z:number,r:number,top:number,rich:boolean) {
  const b=p.body,base=.16,h=top-base,turn=Math.PI/8;
  const courses=[[0,1.05,0x8e452c],[.114,1.05,0xa45132],[.349,.936,0xba6742],
    [.493,.78,0xc87c53],[.691,.417,0xa65438],[.943,.308,0x7d402c]] as const;
  for(let i=1;i<courses.length;i++) {
    const [f,rad]=courses[i]!,[from,lo,tone]=courses[i-1]!;
    openCyl(b,rad*r,lo*r,h*(f-from),8,tone,x,base+from*h,z,turn);
    if(i<5) openCyl(b,rad*r+.029,rad*r+.047,.098,8,PALETTE.iron,x,base+f*h-.067,z,turn);
  }
  b.cyl(r*.386,r*.312,h*.028,8,PORT.shade,x,base+h*.943,z,0,turn);
  b.cyl(r*.411,r*.411,h*.029,8,PORT.tile,x,base+h*.971,z,0,turn);
  b.cyl(r*.272,r*.272,.009,8,PORT.recess,x,top-.008,z,0,turn);
  fireMouth(p,x,base+.129,z+r*.963,r*.387);
  if(rich)for(let i=0;i<8;i++) {
    const a=i*Math.PI/4;
    centeredBox(b,r*.396,.351,.082,walnut,x+Math.sin(a)*r*.929,base+h*.213,z+Math.cos(a)*r*.929,-.071,a);
    centeredBox(b,r*.444,.081,.123,PORT.shade,x+Math.sin(a)*r*.915,base+h*.213+.192,z+Math.cos(a)*r*.915,-.071,a);
  }
}

function loomMonitor(p:PortBuilding,lot:Block,y:number,peak:number) {
  const {body:b,roof:r}=p,{x,z,w,d}=lot;
  const width=w+.51,depth=d+.54, top=peak-.32, gutter=y+(peak-y)*.393;
  for(const dir of sides) {
    const f=elevation(b,lot,dir===1?0:2), t=-d*.321;
    r.face(PORT.white,f.at(-width/2,y,.27),f.at(width/2,y,.27),
      f.at(width/2,gutter,t),f.at(-width/2,gutter,t));
    f.box(0,y-.06,.24,width,.096,.127,cedar);
    f.box(0,gutter-.072,t,w+.21,top-gutter+.072,.14,walnut);
    for(let i=0;i<6;i++)f.rect((i-2.5)*w/6,gutter,t+.076,w*.139,top-gutter-.06,glass);
    const g=elevation(b,lot,dir===1?1:3);
    b.face(0xe4c194,g.at(-depth/2,y,.22),g.at(depth/2,y,.22),g.at(d*.179,gutter,.22),g.at(-d*.179,gutter,.22));
    g.ledge(0,gutter,.099,d*.372,top-gutter,walnut);
    g.rect(0,gutter+.034,.108,d*.282,top-gutter-.086,glass);
    for(let i=-2;i<=2;i++)f.ledge(w*i/5,y-.163,.298,.103,.119,cedar);
  }
  r.gableRoof(w+.539,.295,d*.401+.274,PORT.white,x,top,z);
  b.box(w+.56,.089,.133,PORT.tile,x,peak-.089,z);
}

function drive(p:PortBuilding,mode:AnimatedSubPart["mode"],mill:boolean,level:number):AnimatedSubPart {
  const {w,d,h,body:b}=p,x=w*.254,z=-d*.043,base=.16;
  if(mode==="spinZ") {
    const radius=Math.min(w*(mill?.221:.162),h*.277);
    if(mill) {
      const axle=h-radius-.053, r=w*.134;
      b.cyl(r*.74,r,axle-base+.177,8,PORT.cream,x,base,z,0,Math.PI/8);
      b.cyl(r*1.03,r*1.034,.248,8,PORT.shade,x,base,z);
      b.cyl(r*.92,r*.92,.174,8,cedar,x,axle+.122,z);
      p.roof.cone(r*.991,radius*.679,8,PORT.white,x,axle+.293,z,Math.PI/8);
      for(let j=0;j<8;j++) {
        const a=j*Math.PI/4;
        centeredBox(b,r*.324,axle*.208,.096,glass,x+Math.sin(a)*r*.811,axle*.619,z+Math.cos(a)*r*.811,-.031,a);
      }
      if(level>=4) {
        b.cyl(r*1.099,r*1.016,.158,8,PORT.lapis,x,axle*.473,z);
        for(let i=0;i<8;i++) {
          const a=i*Math.PI/4;
          b.box(.084,.473,.085,cedar,x+Math.sin(a)*r,axle*.473+.12,z+Math.cos(a)*r);
          centeredBox(b,r*.781,.074,.074,cedar,x+Math.sin(a+Math.PI/8)*r*.924,axle*.473+.593,z+Math.cos(a+Math.PI/8)*r*.924,0,a+Math.PI/8);
        }
      }
      const face=d*.159;
      centeredCyl(b,.118,.123,face-z,6,walnut,x,axle,(face+z)/2,Math.PI/2);
      return buildWindmillSails(radius,[x,axle,face]);
    }
    const y=base+radius+.135, face=d*.104;
    b.box(radius*2+.334,.097,.873,0x438487,x,base,face);
    for(const s of sides) {
      b.box(.179,y-base+.138,.156,cedar,x,base,face+s*.334);
      b.box(.26,.163,.223,PORT.bronze,x,y-.103,face+s*.334);
    }
    centeredCyl(b,.087,.087,.822,6,walnut,x,y,face,Math.PI/2);
    return buildAnimatedWaterwheel(radius,[x,y,face]);
  }
  const mast=h-(mode==="bobY"?.3:.974);
  b.box(.241,mast-base,.236,cedar,x,base,z);
  b.box(.523,.367,.512,PORT.shade,x,base,z);
  b.box(.298,.146,.299,PALETTE.iron,x,mast-.436,z);
  if(mode==="swayY")return buildJibCraneBoom(d*.304,.743,h*.478,[x,mast,z]);
  const reach=d*.3;
  b.box(.162,.168,reach+.846,cedar,x,mast,z+reach*.31);
  centeredBox(b,.14,.133,Math.hypot(reach*.71,1.052),cedar,x,mast-.526,z+reach*.355,-Math.atan2(1.052,reach*.71));
  centeredCyl(b,.188,.188,.112,8,PALETTE.iron,x,mast,z+reach,0,0,Math.PI/2);
  b.box(.041,mast*.585,.042,walnut,x,mast*.415,z+reach);
  const moving=new MeshComposer();
  moving.cyl(.341,.236,.38,7,0xb27844,0,-.37);
  moving.cyl(.348,.348,.068,7,PALETTE.iron,0,-.041);
  return {mode,pivot:[x,mast*.415,z+reach],geometry:moving.build()};
}

function harvest(p:PortBuilding,flax:boolean,level:number,moving:boolean) {
  const {w,d,body:b}=p,x=w*.283,z=-d*.287,y=.16;
  const count=level>=8?10:6;
  for(let i=0;i<count;i++) {
    const row=w*((i+.5)/count*.879-.44);
    if(Math.abs(row+w*.163)<.37)continue;
    const h=.29+(i%3)*.061;
    b.box(w*.791/count,h,d*.217,flax?0x6d874b:0xc9973b,row,y,d*.347);
    b.box(w*.741/count,.101,d*.213,flax?0x7794be:0xe9be5b,row,y+h,d*.347);
    for(const dir of sides)b.cone(.164,.286,4,flax?0x9da5d3:0xf0cd69,row,y+h+.051,d*(.347+dir*.06));
  }
  if(flax) {
    b.box(w*.308,.241,d*.222,PORT.shade,x,y,z);
    b.box(w*.276,.02,d*.187,0x457f85,x,y+.237,z);
    clothDryingRack(b,x,y,z-d*.115,w*.319,1.428,0,[PORT.cream,0x6683aa,PORT.stone,0x315178]);
    for(let i=0;i<4;i++)b.box(.095,.034,d*.153,0xb7a366,x+(i-1.5)*.255,y+.252,z,.082);
  } else {
    for(let i=0;i<(moving?2:3);i++) {
      const px=x+(i%2-.5)*.94,pz=z+Math.floor(i/2)*.844;
      b.cyl(.414,.486,.634,7,0xd49936,px,y,pz);
      b.cone(.49,.421,7,0xe6b856,px,y+.621,pz);
      openCyl(b,.47,.488,.067,7,0x946139,px,y+.243,pz);
    }
  }
  for(const s of sides) {
    for(const a of [-.04,.175,.391])b.box(.088,.721,.086,cedar,s*w*.454,y,d*a);
    for(const yy of [.22,.536])b.box(.067,.096,d*.451,0xac7744,s*w*.454,y+yy,d*.175);
  }
  if(level>3)wheelbarrow(b,-w*.368,y,d*.136,flax?0x6a8bb2:0xe5b554,.51);
}

function timberYard(p:PortBuilding,wood:boolean,level:number) {
  const {w,d,body:b}=p,x=w*.276, z=-d*.286;
  leanTo(p,x,.16,z,w*.301,d*.313,1.823,true);
  for(const s of sides)b.box(.154,.659,.84,walnut,x+s*w*.091,.16,z);
  for(let i=0;i<3;i++)b.box(w*.245,.153,.332,i%2?0xa35e34:0xde9f62,x,.809+i*.151,z);
  if(wood) {
    for(let i=0;i<5;i++) {
      const y=.348+Math.floor(i/3)*.321,z=d*.3+(i%3+(i>=3?.5:0))*.349;
      centeredCyl(b,.191,.19,w*.367,6,0x825132,x,y,z,0,0,Math.PI/2);
      centeredCyl(b,.144,.146,w*.373,6,0xd29656,x,y,z,0,0,Math.PI/2);
    }
  } else {
    for(const dir of sides)b.box(.106,1.15,.823,cedar,x+dir*w*.119,.16,d*.354);
    for(let i=0;i<5;i++)b.box(w*.369,.117,.562,i%2?0xa2653e:0xd49759,x,.23+i*.221,d*.357);
  }
  if(level>=4)wheelbarrow(b,-w*.34,.16,d*.304,PORT.cedar);
}

export function buildProduction(id:string,w:number,d:number,h:number,motion?:AnimatedSubPart["mode"]):AssetBundle {
  const p=new PortBuilding(id,w,d,h),b=p.body;
  const [role,tier]=id.split("L"),level=Number(tier);
  const early=level<4,grand=level>=8,base=.16;
  const bakery=role==="bakery",loom=role==="weavery",kiln=role==="kiln",wine=role==="winery";
  const farm=role==="farm",flax=role==="flaxField",clay=role==="clayPit",wood=role==="woodlot";
  const timber=role==="joinery"||wood, mill=bakery||farm&&level!==6&&level!==9;
  const lot={x:-w*.163,z:-d*.168,w:w*.504,d:d*.494};
  const peak=h*(bakery?.697:kiln?.738:motion==="swayY"||motion==="bobY"?.799:farm&&motion&&mill?.827:.997);
  const eaves=peak-Math.min(peak*.258,lot.w*(loom?.342:.29));
  const floors=early?1:Math.max(grand?3:2,Math.round((eaves-base)/(wine?3.29:2.69)));
  const pitch=(eaves-base)/floors;
  const front=lot.z+lot.d/2;
  const plaster=kiln||clay?0xd88c62:loom?0xeed4a7:wine?0xe4b385:timber?0xe8c08f:PORT.cream;
  const accent=timber?walnut:loom||grand?PORT.lapis:kiln?PORT.red:cedar;
  b.plinth(w*.969,d*.968,base,farm||flax?0x947142:clay?0xac6848:PORT.base);
  inhabitedRange(p,lot,base,eaves,{floors,bays:grand?3:2,returns:early?1:2,entry:true,
    compact:!grand,shutters:loom?0:timber||clay?cedar:verde,arched:loom||wine,timber,
    color:plaster,accent});
  if(loom)loomMonitor(p,lot,eaves,peak);
  else tiledRange(p,lot,eaves,peak,wine?2:timber||clay?1:0,!grand,.283);
  const f=elevation(b,lot,0);
  f.box(0,base,.211,1.163,.118,.461,PORT.shade);
  f.box(0,base+.118,.142,1.063,.093,.316,PORT.stone);
  if(!early) {
    if(!bakery)colonnade(p,lot,0,base,base+pitch,lot.w*.779,.776,3,!timber&&level>4);
    if(grand||wine)balcony(f,0,base+pitch+.059,lot.w*.867,.774,wine);
    if(grand) {
      dentils(b,lot,eaves,5);
      balcony(elevation(b,lot,2),0,base+pitch*(floors-1),lot.w*.676,.405);
    }
  }
  if(bakery)bakehouse(p,lot,eaves,peak,level);
  if(loom) {
    clothDryingRack(b,w*.269,base,-d*.327,w*.327,1.874,0,[PORT.red,0x277282,PORT.cream,PORT.lapis]);
    clothDryingRack(b,w*.223,base,d*.368,w*.396,1.581,0,[PORT.lapis,0xb44237,0xe4aa43,0x45716b]);
    for(const s of sides)dyeVat(b,w*.247+s*.419,base,-d*.192,s===1?0x366095:PORT.red);
    if(!early)clothCanopy(p,lot.x,base+pitch-.172,front,lot.w*.904,.984,0x33716d);
  }
  if(wine) {
    const x=w*.257,z=-d*.218;
    vineArbor(b,x,base,z,w*.321,d*.345,1.88);
    wineScrewPress(b,x,base,z);
    b.box(w*.396,.134,.567,cedar,x,base,d*.312);
    for(let i=-1;i<=1;i++)terracottaPot(b,x+i*.512,base+.134,d*.312,1.466);
    if(!early)for(const dir of sides)oakBarrel(b,-w*.36,base,d*(.282+dir*.073),1.136);
  }
  if(kiln||clay) {
    if(kiln) bottleKiln(p,w*.267,-d*.172,w*.159,h-.015,!early);
    else {
      b.cyl(w*.152,w*.165,.179,8,0x944927,w*.24,base,d*.29);
      b.cyl(w*.131,w*.131,.037,8,0x683523,w*.24,base+.173,d*.29);
      if(!motion)bottleKiln(p,w*.283,-d*.26,.779,h*.919,false);
    }
    const cx=clay?-w*.34:w*.226,cz=d*.323;
    leanTo(p,cx,base,cz,w*(clay?.206:.372),d*.222,Math.min(1.59,h*.472));
    for(let i=0;i<(early?6:9);i++) {
      b.box(w*(clay?.049:.096),.203,.603,i%2?0xc55932:0xdb8959,cx+(i%3-1)*w*(clay?.055:.104),base+Math.floor(i/3)*.218,cz);
    }
    if(!early)wheelbarrow(b,clay?w*.261:-w*.332,base,clay?-d*.306:d*.32,PORT.tile);
  }
  if(timber)timberYard(p,wood,level);
  if(farm||flax)harvest(p,flax,level,!!motion);
  return p.finish(motion?drive(p,motion,mill,level):undefined);
}
