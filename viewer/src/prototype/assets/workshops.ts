import { BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, OctahedronGeometry, TorusGeometry } from "three";
import { MeshComposer, PALETTE } from "./builder";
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
  lapisDeep: 0x1c385e,
  lapisGlaze: 0x264c7d,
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

// ================================================================ 1. HOUSES (5 Caesar III Tiers)

function buildHouseL1(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // Low dressed stone plinth + front threshold paving
  body.plinth(3.8, 3.5, 0.28, PALETTE.stoneMid, 0, 0, 0);
  body.box(1.15, 0.10, 0.45, PALETTE.stoneLight, -0.15, 0, 1.85);

  // Main cozy timber-framed plaster cottage with buttressed limestone quoins
  const baseY = 0.28;
  timberFramedBox(body, 2.75, 1.68, 2.35, -0.20, baseY, -0.10, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 0.48,
    lowerColor: PALETTE.stoneMid,
    timberColor: PALETTE.timberDark,
    quoins: true,
  });

  // Recessed arched timber door + street terracotta hood + 360° shuttered Mediterranean windows
  archedDoorway(body, -0.35, baseY, 1.075, 0.56, 0.94, "+z");
  terracottaAwning(body, -0.35, baseY + 1.24, 1.24, 0.92, 0.38, "+z");
  framedWindow(body, 0.58, baseY + 0.72, 1.075, 0.42, 0.46, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
  framedWindow(body, 1.175, baseY + 0.72, -0.10, 0.44, 0.46, "+x", { shutters: true, shutterColor: ACCENT.shutterGreen });
  framedWindow(body, -1.575, baseY + 0.72, 0.15, 0.40, 0.44, "-x", { shutters: true });
  framedWindow(body, -0.20, baseY + 0.72, -1.275, 0.44, 0.46, "-z", { shutters: true });

  // Overhanging gabled agent-colored roof with wooden ridge beam & bargeboards
  overhangingGableRoof(body, roof, 2.75, baseY + 1.68, 2.35, 1.12, -0.20, -0.10, 0, {
    wallColor: PALETTE.plasterCream,
    eaveOver: 0.24,
    gableOver: 0.20,
  });

  // Small corbelled side hearth chimney (weathered dark brick)
  corbelledChimney(body, -1.28, baseY + 1.50, -0.58, 0.34, 1.38, PALETTE.brickDark);

  // Side woodpile & twin terracotta amphorae beside doorway
  woodpile(body, 1.56, baseY, -0.20, 0);
  terracottaPot(body, 0.52, baseY, 1.38, 1.05);
  terracottaPot(body, -1.08, baseY, 1.32, 0.85);

  return finalize("houseL1", body, roof, { width: 4.4, depth: 4.4, height: 3.6 });
}

function buildHouseL2(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // Elevated stone foundation plinth + front stone steps
  body.plinth(4.75, 4.45, 0.34, PALETTE.stoneMid, 0, 0, 0);
  body.box(1.55, 0.17, 0.38, PALETTE.stoneLight, -0.65, 0, 2.28);
  body.box(1.35, 0.17, 0.26, PALETTE.stoneLight, -0.65, 0.17, 2.16);

  const baseY = 0.34;

  // Main rear two-story plastered residence wing with buttressed limestone quoins
  timberFramedBox(body, 3.85, 2.36, 2.15, 0, baseY, -0.82, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 0.92,
    lowerColor: PALETTE.stoneMid,
    midBeamY: 1.16,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 3.85, baseY + 2.36, 2.15, 1.18, 0, -0.82, 0, {
    wallColor: PALETTE.plasterCream,
    eaveOver: 0.24,
    gableOver: 0.20,
  });

  // Projecting right L-wing enclosing a cozy front courtyard
  timberFramedBox(body, 1.80, 1.64, 1.72, 1.02, baseY, 0.92, {
    wallColor: PALETTE.plasterWarm,
    lowerStoneH: 0.52,
    lowerColor: PALETTE.stoneMid,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 1.72, baseY + 1.64, 1.80, 0.92, 1.02, 0.92, Math.PI * 0.5, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.22,
    gableOver: 0.16,
  });

  // Sheltered front wooden porch + recessed arched entrance + 360° shuttered windows (zero blank side/rear walls!)
  archedDoorway(body, -0.68, baseY, 0.255, 0.60, 1.00, "+z");
  body.box(0.09, 1.24, 0.09, PALETTE.timberDark, -1.32, baseY, 1.05);
  body.box(0.09, 1.24, 0.09, PALETTE.timberDark, -0.04, baseY, 1.05);
  body.box(1.42, 0.08, 0.09, PALETTE.timberDark, -0.68, baseY + 1.20, 1.05);
  centeredBox(roof, 1.54, 0.10, 0.94, PALETTE.whiteRoofBase, -0.68, baseY + 1.38, 0.68, 0.26, 0, 0);

  framedWindow(body, -0.95, baseY + 1.56, 0.255, 0.44, 0.48, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  framedWindow(body, 0.65, baseY + 1.56, 0.255, 0.44, 0.48, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  framedWindow(body, 1.02, baseY + 0.78, 1.78, 0.48, 0.50, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
  framedWindow(body, 1.92, baseY + 0.78, 0.92, 0.44, 0.48, "+x", { shutters: true });
  framedWindow(body, 1.925, baseY + 1.50, -0.92, 0.42, 0.46, "+x", { shutters: true });
  framedWindow(body, -1.925, baseY + 1.50, -0.82, 0.44, 0.48, "-x", { shutters: true });
  framedWindow(body, -1.925, baseY + 0.42, -0.58, 0.40, 0.42, "-x");
  framedWindow(body, -0.95, baseY + 1.56, -1.895, 0.44, 0.48, "-z", { shutters: true });
  framedWindow(body, 0.95, baseY + 1.56, -1.895, 0.44, 0.48, "-z", { shutters: true });
  framedWindow(body, 0, baseY + 0.42, -1.895, 0.44, 0.42, "-z");

  // Corbelled dark-brick chimney with smoke cap
  corbelledChimney(body, -1.42, baseY + 2.15, -1.28, 0.40, 1.50, PALETTE.brickDark);

  // Shaded cedar courtyard pergola, stone bench & amphora
  cedarPergola(body, -1.86, baseY, 1.10, 0.88, 1.16, 1.22, true);
  terracottaPot(body, -1.56, baseY, 1.66, 1.10);
  body.box(0.64, 0.26, 0.28, PALETTE.stoneLight, -1.86, baseY, 0.96);

  return finalize("houseL2", body, roof, { width: 5.2, depth: 5.0, height: 4.4 });
}

function buildHouseL3(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // Dressed limestone foundation terrace
  body.plinth(5.55, 5.25, 0.35, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.35;

  // Main two-story Mediterranean townhouse with ground colonnade loggia & buttressed quoins
  timberFramedBox(body, 3.65, 3.05, 2.45, -0.68, baseY, -0.92, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.24,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 1.48,
    quoins: true,
  });
  hippedRoofWithEaves(body, roof, 3.65, baseY + 3.05, 2.45, 1.28, -0.68, -0.92, {
    ridgeW: 1.75,
    ridgeD: 0.24,
    overhang: 0.40,
  });

  // Recessed front arched loggia/colonnade across ground story
  body.box(2.55, 1.08, 0.14, PALETTE.windowDark, -0.68, baseY + 0.04, 0.31);
  for (const cx of [-1.85, -1.07, -0.29, 0.49]) {
    classicalColumn(body, cx, baseY, 0.48, 0.10, 1.28);
  }
  body.box(2.68, 0.14, 0.32, PALETTE.stoneLight, -0.68, baseY + 1.28, 0.46);
  archedDoorway(body, -0.68, baseY, 0.34, 0.62, 1.04, "+z", { step: false });

  // 360° upper & side shuttered windows + rear garden doorway
  framedWindow(body, -1.48, baseY + 1.95, 0.305, 0.48, 0.56, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
  framedWindow(body, -0.68, baseY + 1.95, 0.305, 0.48, 0.56, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
  framedWindow(body, 0.12, baseY + 1.95, 0.305, 0.48, 0.56, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
  for (const rwx of [-1.52, -0.68, 0.16]) {
    framedWindow(body, rwx, baseY + 1.95, -2.145, 0.46, 0.54, "-z", { shutters: true });
  }
  archedDoorway(body, -0.68, baseY, -2.145, 0.58, 0.98, "-z", { step: false });
  framedWindow(body, -2.505, baseY + 1.95, -0.92, 0.46, 0.54, "-x", { shutters: true });
  framedWindow(body, -2.505, baseY + 0.56, -0.92, 0.44, 0.48, "-x");

  // Side annex wing with buttressed quoins & rear shuttered window
  timberFramedBox(body, 1.85, 2.22, 2.35, 1.58, baseY, 0.35, {
    wallColor: PALETTE.plasterWarm,
    lowerStoneH: 0.85,
    lowerColor: PALETTE.stoneMid,
    midBeamY: 1.12,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 2.35, baseY + 2.22, 1.85, 1.02, 1.58, 0.35, Math.PI * 0.5, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.22,
    gableOver: 0.18,
  });
  framedWindow(body, 1.58, baseY + 1.32, 1.525, 0.48, 0.52, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  framedWindow(body, 2.505, baseY + 1.32, 0.35, 0.46, 0.50, "+x", { shutters: true });
  framedWindow(body, 1.58, baseY + 1.32, -0.825, 0.46, 0.50, "-z", { shutters: true });

  // Colorful striped awning shading the front doorway/loggia
  stripedAwning(body, roof, -0.68, baseY + 1.48, 0.92, 1.95, 0.88, baseY, "+z");

  // Double corbelled dark-brick chimney stack
  corbelledChimney(body, -2.02, baseY + 2.80, -1.48, 0.36, 1.58, PALETTE.brickDark);
  corbelledChimney(body, -1.62, baseY + 2.80, -1.48, 0.32, 1.36, PALETTE.terracotta);

  // Stone garden dwarf wall with Sumerian stepped parapet crest enclosing front-left garden + cypress shrub
  body.box(2.55, 0.58, 0.22, PALETTE.stoneMid, -1.25, baseY, 2.25);
  body.box(2.63, 0.08, 0.28, PALETTE.stoneLight, -1.25, baseY + 0.58, 2.25);
  steppedParapet(body, -1.25, baseY + 0.66, 2.25, 1.10, 0.20, "x", PALETTE.plasterWarm, PALETTE.stoneLight);
  body.box(0.22, 0.58, 1.95, PALETTE.stoneMid, -2.42, baseY, 1.35);
  body.box(0.28, 0.08, 2.02, PALETTE.stoneLight, -2.42, baseY + 0.58, 1.35);
  body.box(0.32, 0.72, 0.32, PALETTE.stoneLight, 0.05, baseY, 2.25);
  body.box(0.32, 0.72, 0.32, PALETTE.stoneLight, -2.42, baseY, 2.25);

  cypressTree(body, -1.78, baseY, 1.52, 1.75, true);
  terracottaPot(body, 0.36, baseY, 1.85, 1.15);

  return finalize("houseL3", body, roof, { width: 6.0, depth: 5.8, height: 5.2 });
}

function buildHouseL4(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // Grand Roman/Mesopotamian Atrium Villa stone plinth
  body.plinth(6.45, 6.25, 0.35, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.35;

  // Sunken paved peristyle courtyard pad
  body.box(3.15, 0.06, 3.05, PALETTE.stoneLight, 0, baseY, 0.75);
  courtyardFountain(body, 0, baseY + 0.06, 0.65, 1.12);

  // Rear two-story main atrium wing with buttressed limestone quoins
  timberFramedBox(body, 5.55, 2.85, 1.85, 0, baseY, -1.85, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.05,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 1.42,
    cornerPosts: true,
    quoins: true,
  });
  hippedRoofWithEaves(body, roof, 5.55, baseY + 2.85, 1.85, 1.15, 0, -1.85, {
    ridgeW: 3.45,
    ridgeD: 0.22,
    overhang: 0.38,
  });
  // Rear atrium doorway + upper balcony windows overlooking fountain + outer rear (-Z) facade windows
  archedDoorway(body, 0, baseY, -0.925, 0.78, 1.12, "+z", { step: false });
  for (const wx of [-1.25, 0, 1.25]) {
    framedWindow(body, wx, baseY + 1.82, -0.925, 0.50, 0.56, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
  }
  for (const rwx of [-1.75, -0.45, 0.85]) {
    framedWindow(body, rwx, baseY + 1.82, -2.775, 0.48, 0.54, "-z", { shutters: true });
  }
  for (const rwx of [-1.75, -0.45]) {
    framedWindow(body, rwx, baseY + 0.44, -2.775, 0.44, 0.44, "-z");
  }

  // Left & Right U-shaped colonnaded wings facing inward toward the courtyard + outer flank shuttered windows
  for (const sx of [-1, 1]) {
    const wx = sx * 2.08;
    timberFramedBox(body, 1.40, 2.15, 2.95, wx, baseY, 0.45, {
      wallColor: PALETTE.plasterWarm,
      lowerStoneH: 0.85,
      lowerColor: PALETTE.stoneLight,
      quoins: true,
    });
    hippedRoofWithEaves(body, roof, 1.40, baseY + 2.15, 2.95, 0.92, wx, 0.45, {
      ridgeW: 0.20,
      ridgeD: 1.65,
      overhang: 0.34,
    });
    // Peristyle columns lining the inner courtyard face
    for (const cz of [-0.45, 0.45, 1.35]) {
      classicalColumn(body, sx * 1.24, baseY, cz, 0.09, 1.45);
    }
    body.box(0.24, 0.14, 2.65, PALETTE.stoneLight, sx * 1.24, baseY + 1.45, 0.45);
    framedWindow(body, wx, baseY + 1.15, 1.925, 0.46, 0.50, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
    for (const fz of [-0.15, 1.05]) {
      framedWindow(body, sx * 2.78, baseY + 1.18, fz, 0.46, 0.50, sx > 0 ? "+x" : "-x", { shutters: true });
    }
  }

  // Corner watch-turret / belvedere tower at back-right
  const tx = 2.18;
  const tz = -1.92;
  timberFramedBox(body, 1.50, 3.85, 1.50, tx, baseY, tz, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.30,
    lowerColor: PALETTE.stoneMid,
    midBeamY: 2.65,
    quoins: true,
  });
  framedWindow(body, tx, baseY + 2.98, tz + 0.75, 0.44, 0.52, "+z");
  framedWindow(body, tx + 0.75, baseY + 2.98, tz, 0.44, 0.52, "+x");
  framedWindow(body, tx, baseY + 2.98, tz - 0.75, 0.44, 0.52, "-z");
  framedWindow(body, tx - 0.75, baseY + 2.98, tz, 0.44, 0.52, "-x");
  hippedRoofWithEaves(body, roof, 1.50, baseY + 3.85, 1.50, 1.05, tx, tz, {
    ridgeW: 0.16,
    ridgeD: 0.16,
    overhang: 0.34,
  });
  octa(body, 0.11, PALETTE.brass, tx, baseY + 5.02, tz, 0.85, 1.35, 0.85);

  // Front stone parapet perimeter wall with stepped Sumerian gateway crest & terracotta amphorae
  for (const sx of [-1, 1]) {
    body.box(1.95, 0.72, 0.24, PALETTE.stoneMid, sx * 1.65, baseY, 2.70);
    body.box(2.02, 0.09, 0.30, PALETTE.stoneLight, sx * 1.65, baseY + 0.72, 2.70);
    body.box(0.34, 0.96, 0.34, PALETTE.stoneLight, sx * 0.68, baseY, 2.70);
    octa(body, 0.11, PALETTE.terracotta, sx * 0.68, baseY + 1.06, 2.70);
    terracottaPot(body, sx * 1.02, baseY, 2.90, 0.92);
  }
  body.box(1.55, 0.16, 0.36, PALETTE.stoneLight, 0, baseY + 0.92, 2.70);
  steppedParapet(body, 0, baseY + 1.08, 2.70, 1.48, 0.24, "x", PALETTE.plasterWarm, PALETTE.stoneLight);
  body.box(1.55, 0.12, 0.42, PALETTE.stoneLight, 0, 0, 3.04);

  // Twin cypress trees framing the peristyle entrance
  cypressTree(body, -1.02, baseY, 1.98, 1.85, true);
  cypressTree(body, 1.02, baseY, 1.98, 1.85, true);

  return finalize("houseL4", body, roof, { width: 6.8, depth: 6.6, height: 5.8 });
}

function buildGreatHouse(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // Grand two-stepped limestone palace terrace + wide ceremonial front stairs
  body.box(7.15, 0.22, 7.15, PALETTE.stoneMid, 0, 0, 0);
  body.box(6.75, 0.20, 6.75, PALETTE.stoneLight, 0, 0.22, 0);
  body.box(2.40, 0.16, 0.50, PALETTE.stoneLight, 0, 0, 3.42);
  body.box(2.00, 0.16, 0.34, PALETTE.stoneLight, 0, 0.16, 3.30);
  // Entrance brass braziers flanking the terrace stairs
  for (const sx of [-1.35, 1.35]) {
    body.box(0.32, 0.54, 0.32, PALETTE.stoneLight, sx, 0.22, 3.22);
    body.cyl(0.18, 0.11, 0.18, 6, PALETTE.brass, sx, 0.76, 3.22);
  }

  const baseY = 0.42;

  // Central elevated palatial pavilion + upper clerestory hall
  timberFramedBox(body, 3.35, 2.65, 2.85, 0, baseY, -1.35, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.05,
    lowerColor: PALETTE.stoneLight,
    timberColor: PALETTE.stoneMid,
  });
  // Elevated clerestory pavilion story
  body.box(2.55, 1.25, 2.15, PALETTE.plasterCream, 0, baseY + 2.65, -1.35);
  body.box(2.72, 0.14, 2.32, PALETTE.stoneLight, 0, baseY + 3.84, -1.35);
  for (const wx of [-0.72, 0, 0.72]) {
    framedWindow(body, wx, baseY + 3.00, -0.275, 0.42, 0.56, "+z");
  }
  hippedRoofWithEaves(body, roof, 2.55, baseY + 3.92, 2.15, 1.35, 0, -1.35, {
    ridgeW: 1.05,
    ridgeD: 0.40,
    overhang: 0.44,
    corniceColor: PALETTE.stoneLight,
    ridgeColor: PALETTE.terracotta,
  });
  // Gilded rooftop palace finial
  body.cyl(0.04, 0.06, 0.42, 6, PALETTE.brass, 0, baseY + 5.30, -1.35);
  octa(body, 0.14, PALETTE.brass, 0, baseY + 5.76, -1.35, 0.9, 1.3, 0.9);

  // Ornate terracotta & stone front portico pediment on the main hall
  for (const cx of [-1.20, -0.40, 0.40, 1.20]) {
    classicalColumn(body, cx, baseY, 0.35, 0.11, 2.25);
  }
  body.box(2.90, 0.22, 0.52, PALETTE.stoneLight, 0, baseY + 2.25, 0.26);
  gablePediment(body, 0.26, 0.74, 2.86, PALETTE.terracotta, 0, baseY + 2.47, 0.34, Math.PI * 0.5);
  archedDoorway(body, 0, baseY, 0.075, 0.92, 1.48, "+z", {
    frameColor: PALETTE.stoneLight,
    doorColor: ACCENT.bronzeDoor,
    step: false,
  });

  // Symmetrical twin flank manor wings with courtyard colonnades
  for (const sx of [-1, 1]) {
    const wx = sx * 2.38;
    timberFramedBox(body, 1.62, 2.25, 4.15, wx, baseY, 0.05, {
      wallColor: PALETTE.plasterWarm,
      lowerStoneH: 0.90,
      lowerColor: PALETTE.stoneLight,
      timberColor: PALETTE.stoneMid,
    });
    hippedRoofWithEaves(body, roof, 1.62, baseY + 2.25, 4.15, 0.98, wx, 0.05, {
      ridgeW: 0.24,
      ridgeD: 2.55,
      overhang: 0.34,
      corniceColor: PALETTE.stoneLight,
    });
    // Inner flank colonnade facing the grand courtyard
    for (const cz of [-0.45, 0.55, 1.55]) {
      classicalColumn(body, sx * 1.45, baseY, cz, 0.09, 1.62);
    }
    body.box(0.24, 0.16, 2.95, PALETTE.stoneLight, sx * 1.45, baseY + 1.62, 0.55);
    framedWindow(body, wx, baseY + 1.18, 2.125, 0.54, 0.62, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  }

  // Grand formal courtyard turquoise fountain + twin cypress trees + low balustrade
  courtyardFountain(body, 0, baseY, 1.65, 1.38);
  cypressTree(body, -1.20, baseY, 2.65, 1.95, true);
  cypressTree(body, 1.20, baseY, 2.65, 1.95, true);
  for (const sx of [-1, 1]) {
    body.box(1.50, 0.44, 0.20, PALETTE.stoneLight, sx * 2.25, baseY, 3.05);
  }

  return finalize("greatHouse", body, roof, { width: 7.4, depth: 7.4, height: 6.6 });
}

// ================================================================ 2. GUILD HALLS (3 Civic Landmarks)

function buildGuildHallL1(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // 3-tier stepped limestone podium with grand front staircase
  body.box(7.55, 0.20, 7.15, PALETTE.stoneDark, 0, 0, 0);
  body.box(7.15, 0.18, 6.75, PALETTE.stoneMid, 0, 0.20, 0);
  body.box(6.75, 0.18, 6.35, PALETTE.stoneLight, 0, 0.38, 0);
  // Ceremonial front steps projecting cleanly within depth=8.0
  body.box(4.20, 0.16, 0.62, PALETTE.stoneLight, 0, 0, 3.48);
  body.box(3.85, 0.18, 0.48, PALETTE.stoneLight, 0, 0.16, 3.30);
  body.box(3.55, 0.18, 0.34, PALETTE.stoneLight, 0, 0.34, 3.12);

  const baseY = 0.56;

  // Main dressed-stone & cream-plaster council hall with buttressed corner quoins
  timberFramedBox(body, 5.45, 3.05, 4.15, 0, baseY, -0.75, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.05,
    lowerColor: PALETTE.stoneLight,
    timberColor: PALETTE.stoneMid,
    postSize: 0.22,
    quoins: true,
  });
  // Side & rear tall clerestory windows + rear limestone pilasters (360° civic facade)
  for (const sx of [-1, 1]) {
    for (const wz of [-1.75, -0.75, 0.25]) {
      framedWindow(body, sx * 2.725, baseY + 1.55, wz, 0.54, 0.92, sx > 0 ? "+x" : "-x", {
        sillColor: PALETTE.stoneLight,
      });
    }
  }
  for (const rwx of [-1.45, 0, 1.45]) {
    framedWindow(body, rwx, baseY + 1.55, -2.825, 0.58, 0.96, "-z", { sillColor: PALETTE.stoneLight });
  }
  for (const px of [-2.18, -0.72, 0.72, 2.18]) {
    body.box(0.24, 2.80, 0.14, PALETTE.stoneLight, px, baseY, -2.84);
  }
  // Twin ceremonial terracotta amphorae on stone pedestals flanking front stairs
  for (const sx of [-2.42, 2.42]) {
    body.box(0.42, 0.26, 0.42, PALETTE.stoneLight, sx, 0.38, 3.08);
    terracottaPot(body, sx, 0.64, 3.08, 1.08);
  }

  // Grand recessed double bronze doors + flanking brass lantern sconces
  archedDoorway(body, 0, baseY, 1.325, 1.35, 1.95, "+z", {
    frameColor: PALETTE.stoneLight,
    doorColor: ACCENT.bronzeDoor,
    step: false,
  });
  body.box(0.06, 1.85, 0.08, PALETTE.brass, 0, baseY + 0.04, 1.36);
  for (const sx of [-1.08, 1.08]) {
    body.box(0.14, 0.30, 0.18, PALETTE.brass, sx, baseY + 1.45, 1.42);
    body.box(0.10, 0.18, 0.14, ACCENT.hearthCore, sx, baseY + 1.52, 1.46);
  }

  // 6 fluted classical portico columns supporting carved entablature & pediment
  const colZ = 2.48;
  for (let i = 0; i < 6; i++) {
    const cx = -2.45 + (i / 5) * 4.90;
    classicalColumn(body, cx, baseY, colZ, 0.15, 2.80);
  }
  // Carved entablature architrave wrapping main hall + portico
  body.box(5.78, 0.34, 5.65, PALETTE.stoneLight, 0, baseY + 2.80, -0.02);
  body.box(5.92, 0.12, 5.82, PALETTE.stoneMid, 0, baseY + 3.14, -0.02);

  // Overhanging gabled agent-colored roof spanning hall + portico (ridge along Z so pediment faces front +Z!)
  overhangingGableRoof(body, roof, 5.65, baseY + 3.24, 5.55, 1.88, 0, -0.02, Math.PI * 0.5, {
    wallColor: PALETTE.plasterWarm,
    trimColor: PALETTE.stoneLight,
    eaveOver: 0.30,
    gableOver: 0.24,
    thickness: 0.15,
  });

  // Carved brass policy medallion centered on the front triangular pediment
  centeredCyl(body, 0.44, 0.44, 0.12, 8, PALETTE.brass, 0, baseY + 4.02, 2.82, Math.PI * 0.5, 0, 0);
  // Brass acroterion crest atop the front ridge + central rooftop pennant mast
  octa(body, 0.18, PALETTE.brass, 0, baseY + 5.38, 2.95, 0.9, 1.4, 0.9);
  body.cyl(0.04, 0.055, 0.72, 6, PALETTE.brass, 0, baseY + 5.22, -0.02);
  octa(body, 0.11, PALETTE.brass, 0, baseY + 5.96, -0.02, 0.9, 1.3, 0.9);
  const animated = buildRooftopPennant([0, baseY + 5.66, -0.02], 0.92);

  return finalize("guildHallL1", body, roof, { width: 8.0, depth: 8.0, height: 6.7 }, animated);
}

function buildGuildHallL2(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // Wide multi-stepped limestone civic platform + grand stairs
  body.box(8.80, 0.22, 8.20, PALETTE.stoneDark, 0, 0, 0);
  body.box(8.35, 0.20, 7.75, PALETTE.stoneMid, 0, 0.22, 0);
  body.box(7.90, 0.20, 7.30, PALETTE.stoneLight, 0, 0.42, 0);
  body.box(4.60, 0.22, 0.62, PALETTE.stoneLight, 0, 0, 3.92);
  body.box(4.10, 0.20, 0.42, PALETTE.stoneLight, 0, 0.22, 3.74);

  const baseY = 0.62;

  // Raised central clerestory council hall with buttressed corner quoins
  timberFramedBox(body, 4.40, 4.15, 4.75, 0, baseY, -0.82, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.40,
    lowerColor: PALETTE.stoneLight,
    timberColor: PALETTE.stoneMid,
    postSize: 0.24,
    quoins: true,
  });
  // Upper clerestory windows on central hall (front +Z and rear -Z)
  for (const wx of [-1.25, 0, 1.25]) {
    framedWindow(body, wx, baseY + 3.05, 1.555, 0.54, 0.72, "+z", { sillColor: PALETTE.stoneLight });
    framedWindow(body, wx, baseY + 2.85, -3.195, 0.54, 0.78, "-z", { sillColor: PALETTE.stoneLight });
  }
  for (const rwx of [-0.95, 0.95]) {
    framedWindow(body, rwx, baseY + 1.15, -3.195, 0.56, 0.78, "-z", { sillColor: PALETTE.stoneLight });
  }
  // 6 grand portico columns supporting gilded policy-tablet pediment + pitched agent-colored portico roof
  for (let i = 0; i < 6; i++) {
    const cx = -2.05 + (i / 5) * 4.10;
    classicalColumn(body, cx, baseY, 2.52, 0.14, 2.95);
  }
  body.box(4.70, 0.34, 1.35, PALETTE.stoneLight, 0, baseY + 2.95, 2.08);
  overhangingGableRoof(body, roof, 1.48, baseY + 3.29, 4.66, 0.96, 0, 2.04, Math.PI * 0.5, {
    wallColor: PALETTE.plasterWarm,
    trimColor: PALETTE.stoneLight,
    eaveOver: 0.20,
    gableOver: 0.14,
    thickness: 0.12,
  });
  // Gilded policy-tablet pediment frieze mounted cleanly on the portico pediment
  body.box(1.55, 0.44, 0.12, PALETTE.brass, 0, baseY + 3.38, 2.74);
  body.box(1.22, 0.08, 0.15, ACCENT.bronzeDoor, 0, baseY + 3.63, 2.76);
  body.box(1.22, 0.08, 0.15, ACCENT.bronzeDoor, 0, baseY + 3.47, 2.76);

  // Recessed double bronze doors + sconces
  archedDoorway(body, 0, baseY, 1.555, 1.38, 2.05, "+z", {
    frameColor: PALETTE.stoneLight,
    doorColor: ACCENT.bronzeDoor,
    step: false,
  });

  // Grand central pitched roof + brass ridge spire
  overhangingGableRoof(body, roof, 4.95, baseY + 4.15, 4.55, 1.80, 0, -0.82, Math.PI * 0.5, {
    wallColor: PALETTE.plasterCream,
    trimColor: PALETTE.stoneLight,
    eaveOver: 0.32,
    gableOver: 0.24,
    thickness: 0.15,
  });
  body.cyl(0.04, 0.06, 0.74, 6, PALETTE.brass, 0, baseY + 5.95, -0.82);
  octa(body, 0.16, PALETTE.brass, 0, baseY + 6.74, -0.82, 0.9, 1.35, 0.9);
  const animated = buildRooftopPennant([0, baseY + 6.44, -0.82], 1.02);

  // Two symmetrical flanking colonnade arcade wings with quoins, stepped parapet crests & 360° civic windows
  for (const sx of [-1, 1]) {
    const wx = sx * 3.12;
    timberFramedBox(body, 1.98, 2.68, 4.35, wx, baseY, -0.35, {
      wallColor: PALETTE.plasterWarm,
      lowerStoneH: 1.05,
      lowerColor: PALETTE.stoneLight,
      timberColor: PALETTE.stoneMid,
      quoins: true,
    });
    // Front arched colonnade arcade on each wing
    body.box(1.32, 1.35, 0.12, PALETTE.windowDark, wx, baseY + 0.06, 1.83);
    for (const ax of [-0.62, 0, 0.62]) {
      classicalColumn(body, wx + ax, baseY, 1.92, 0.09, 1.58);
    }
    body.box(1.76, 0.18, 0.36, PALETTE.stoneLight, wx, baseY + 1.58, 1.86);
    steppedParapet(body, wx, baseY + 1.76, 1.86, 1.38, 0.20, "x", PALETTE.plasterWarm, PALETTE.stoneLight);
    for (const wz of [-1.25, 0.45]) {
      framedWindow(body, wx + sx * 0.99, baseY + 1.48, wz, 0.52, 0.70, sx > 0 ? "+x" : "-x", { sillColor: PALETTE.stoneLight });
    }
    framedWindow(body, wx, baseY + 1.48, -2.525, 0.54, 0.72, "-z", { sillColor: PALETTE.stoneLight });
    hippedRoofWithEaves(body, roof, 1.98, baseY + 2.68, 4.35, 1.05, wx, -0.35, {
      ridgeW: 0.28,
      ridgeD: 2.65,
      overhang: 0.32,
      corniceColor: PALETTE.stoneLight,
    });
  }

  // Twin courtyard flagpole banners (`roof` for agent district color!)
  for (const sx of [-2.85, 2.85]) {
    body.box(0.38, 0.26, 0.38, PALETTE.stoneLight, sx, baseY, 3.05);
    body.cyl(0.045, 0.055, 2.65, 6, PALETTE.timberDark, sx, baseY + 0.26, 3.05);
    body.box(0.62, 0.06, 0.06, PALETTE.brass, sx, baseY + 2.75, 3.05);
    roof.box(0.50, 1.15, 0.05, PALETTE.whiteRoofBase, sx, baseY + 1.58, 3.09);
  }

  // Side loading bay with stacked ledger & supply crates
  woodenCrate(body, 3.68, baseY, 2.45, 0.58, 0.12);
  woodenCrate(body, 3.62, baseY, 3.10, 0.48, -0.18);
  woodenCrate(body, 3.68, baseY + 0.58, 2.45, 0.42, 0.35);

  return finalize("guildHallL2", body, roof, { width: 9.2, depth: 8.8, height: 7.6 }, animated);
}

function buildGuildHallL3(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // Monumental 3-tiered stepped limestone platform
  body.box(10.00, 0.26, 9.20, PALETTE.stoneDark, 0, 0, 0);
  body.box(9.50, 0.24, 8.70, PALETTE.stoneMid, 0, 0.26, 0);
  body.box(9.00, 0.22, 8.20, PALETTE.stoneLight, 0, 0.50, 0);
  // Ceremonial grand front staircase
  body.box(5.40, 0.24, 0.65, PALETTE.stoneLight, 0, 0, 4.46);
  body.box(4.90, 0.24, 0.48, PALETTE.stoneLight, 0, 0.24, 4.24);
  body.box(4.40, 0.24, 0.34, PALETTE.stoneLight, 0, 0.48, 4.02);

  const baseY = 0.72;

  // Stone courtyard balustrade with Sumerian stepped parapet crests wrapping front wings
  for (const sx of [-1, 1]) {
    body.box(1.90, 0.46, 0.22, PALETTE.stoneLight, sx * 3.45, baseY, 3.88);
    body.box(1.98, 0.08, 0.28, PALETTE.stoneMid, sx * 3.45, baseY + 0.46, 3.88);
    steppedParapet(body, sx * 3.45, baseY + 0.54, 3.88, 1.24, 0.18, "x", PALETTE.plasterWarm, PALETTE.stoneLight);
    body.box(0.36, 0.68, 0.36, PALETTE.stoneLight, sx * 2.45, baseY, 3.88);
    body.cyl(0.20, 0.12, 0.20, 6, PALETTE.brass, sx * 2.45, baseY + 0.68, 3.88);
    octa(body, 0.13, PALETTE.hearthGlow, sx * 2.45, baseY + 0.96, 3.88, 0.9, 1.3, 0.9);
  }

  // Main grand council basilica hall with buttressed quoins & 360° rear civic facade
  timberFramedBox(body, 5.50, 4.25, 4.85, 0, baseY, -0.95, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.50,
    lowerColor: PALETTE.stoneLight,
    timberColor: PALETTE.stoneMid,
    postSize: 0.26,
    quoins: true,
  });
  for (const rwx of [-1.55, 0, 1.55]) {
    framedWindow(body, rwx, baseY + 2.15, -3.375, 0.64, 1.12, "-z", { sillColor: PALETTE.stoneLight });
  }
  for (const px of [-2.35, -0.78, 0.78, 2.35]) {
    body.box(0.26, 4.05, 0.16, PALETTE.stoneLight, px, baseY, -3.38);
  }
  hippedRoofWithEaves(body, roof, 5.50, baseY + 4.25, 4.85, 1.35, 0, -0.95, {
    ridgeW: 3.15,
    ridgeD: 2.90,
    overhang: 0.44,
    corniceColor: PALETTE.stoneLight,
    ridgeColor: PALETTE.stoneMid,
  });

  // Grand 8-column monumental portico facade + carved entablature, pitched portico roof & gilded pediment
  const colZ = 2.72;
  for (let i = 0; i < 8; i++) {
    const cx = -3.85 + (i / 7) * 7.70;
    classicalColumn(body, cx, baseY, colZ, 0.15, 3.25);
  }
  body.box(8.35, 0.38, 1.48, PALETTE.stoneLight, 0, baseY + 3.25, 2.22);
  overhangingGableRoof(body, roof, 1.56, baseY + 3.63, 5.60, 1.22, 0, 2.18, Math.PI * 0.5, {
    wallColor: PALETTE.plasterWarm,
    trimColor: PALETTE.stoneLight,
    eaveOver: 0.22,
    gableOver: 0.16,
    thickness: 0.13,
  });
  body.box(2.15, 0.54, 0.12, PALETTE.brass, 0, baseY + 3.74, 2.96);
  body.box(1.75, 0.08, 0.15, ACCENT.bronzeDoor, 0, baseY + 4.04, 2.98);
  body.box(1.75, 0.08, 0.15, ACCENT.bronzeDoor, 0, baseY + 3.86, 2.98);
  // Monumental recessed double bronze doors + brass sconces
  archedDoorway(body, 0, baseY, 1.475, 1.65, 2.35, "+z", {
    frameColor: PALETTE.stoneLight,
    doorColor: ACCENT.bronzeDoor,
    step: false,
  });
  body.box(0.08, 2.25, 0.10, PALETTE.brass, 0, baseY + 0.05, 1.52);

  // Flanking Treasury & Archive wings with buttressed quoins & rear civic windows
  for (const sx of [-1, 1]) {
    const wx = sx * 3.68;
    timberFramedBox(body, 2.15, 3.15, 5.10, wx, baseY, -0.75, {
      wallColor: PALETTE.plasterWarm,
      lowerStoneH: 1.25,
      lowerColor: PALETTE.stoneLight,
      timberColor: PALETTE.stoneMid,
      quoins: true,
    });
    hippedRoofWithEaves(body, roof, 2.15, baseY + 3.15, 5.10, 1.15, wx, -0.75, {
      ridgeW: 0.32,
      ridgeD: 3.15,
      overhang: 0.34,
      corniceColor: PALETTE.stoneLight,
    });
    for (const wz of [-2.05, -0.75, 0.55]) {
      framedWindow(body, wx + sx * 1.075, baseY + 1.75, wz, 0.52, 0.84, sx > 0 ? "+x" : "-x", {
        sillColor: PALETTE.stoneLight,
      });
    }
    framedWindow(body, wx, baseY + 1.75, -3.30, 0.56, 0.88, "-z", { sillColor: PALETTE.stoneLight });
  }

  // Raised central octagonal/square Council Lantern Tower + cupola roof + rooftop signal/policy mast mount!
  const towerY = baseY + 4.05;
  body.box(2.90, 1.72, 2.90, PALETTE.plasterCream, 0, towerY, -0.95);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      classicalColumn(body, sx * 1.32, towerY, -0.95 + sz * 1.32, 0.11, 1.62);
    }
  }
  for (const f of ["+z", "-z", "+x", "-x"] as const) {
    const lx = f === "+x" ? 1.45 : f === "-x" ? -1.45 : 0;
    const lz = f === "+z" ? -0.95 + 1.45 : f === "-z" ? -0.95 - 1.45 : -0.95;
    framedWindow(body, lx, towerY + 0.48, lz, 0.85, 0.82, f, { sillColor: PALETTE.stoneLight });
  }
  body.box(3.16, 0.18, 3.16, PALETTE.stoneLight, 0, towerY + 1.66, -0.95);
  roof.hipRoof(3.38, 1.15, 3.38, 0.72, 0.72, PALETTE.whiteRoofBase, 0, towerY + 1.82, -0.95);

  // Dedicated rooftop signal/policy mast mount, brass finial & fluttering civic pennant (apex ~9.04 <= 9.2!)
  const mastBaseY = towerY + 2.95;
  body.cyl(0.46, 0.52, 0.18, 8, PALETTE.stoneLight, 0, mastBaseY, -0.95);
  body.cyl(0.32, 0.36, 0.12, 8, PALETTE.brass, 0, mastBaseY + 0.18, -0.95);
  body.cyl(0.055, 0.08, 0.76, 6, PALETTE.brass, 0, mastBaseY + 0.28, -0.95);
  octa(body, 0.18, PALETTE.brass, 0, mastBaseY + 1.08, -0.95, 0.9, 1.35, 0.9);
  const animated = buildRooftopPennant([0, mastBaseY + 0.78, -0.95], 1.15);

  // Flanking heraldic banners & treasury crates
  for (const sx of [-4.10, 4.10]) {
    body.cyl(0.05, 0.06, 2.95, 6, PALETTE.timberDark, sx, baseY, 3.35);
    body.box(0.64, 0.06, 0.06, PALETTE.brass, sx, baseY + 2.82, 3.35);
    roof.box(0.54, 1.32, 0.05, PALETTE.whiteRoofBase, sx, baseY + 1.48, 3.39);
  }
  woodenCrate(body, 3.65, baseY, 2.35, 0.56, 0.15);
  woodenCrate(body, 4.25, baseY, 2.45, 0.48, -0.22);

  return finalize("guildHallL3", body, roof, { width: 10.4, depth: 9.8, height: 9.2 }, animated);
}

// ================================================================ 3. BAKERY (Windmill + Lattice Sails + Bakehouse)

function buildBakeryL1(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(4.95, 4.65, 0.28, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.28;

  // Sculpted tapered octagonal stone windmill tower + timber balcony + conical cap
  const { axleY, axleZ } = buildWindmillTower(body, roof, -0.40, baseY, -0.35, {
    rBase: 1.22,
    rMid: 1.00,
    rTop: 0.78,
    baseH: 1.55,
    shaftH: 1.85,
    capH: 1.25,
  });

  // Animated 4-blade wooden lattice windmill sails (`spinZ`)
  // Pivot x = -0.40, bladeLen = 2.02 -> X in [-2.42, +1.62] (inside ±2.70), Y in [2.04, 6.08] (inside 6.8)
  const animated = buildWindmillSails(2.02, [-0.40, axleY, axleZ]);

  // Small weathered-brick bread-oven lean-to on the east flank with quoins & dark cedar rafters
  body.box(1.55, 0.36, 1.65, PALETTE.stoneMid, 1.38, baseY, -0.32);
  body.box(1.62, 0.06, 1.72, PALETTE.stoneLight, 1.38, baseY + 0.34, -0.32);
  body.box(1.55, 0.92, 1.65, PALETTE.brickDark, 1.38, baseY + 0.36, -0.32);
  cornerQuoins(body, 1.55, 1.28, 1.65, 1.38, baseY, -0.32, PALETTE.stoneLight, PALETTE.stoneDark);
  glowingFirebox(body, 1.38, baseY + 0.08, 0.48, 0.62, 0.58);
  for (const rz of [-0.95, 0.30]) {
    centeredBox(body, 1.74, 0.07, 0.08, PALETTE.timberDark, 1.45, baseY + 1.34, rz, 0, 0, -0.24);
  }
  centeredBox(roof, 1.82, 0.11, 1.92, PALETTE.whiteRoofBase, 1.45, baseY + 1.42, -0.32, 0, 0, -0.24);
  corbelledChimney(body, 1.82, baseY + 1.20, -0.82, 0.34, 1.45, PALETTE.brickDark);

  // Three plump linen flour sacks & small flour barrel in the front yard
  flourSack(body, 1.08, baseY, 1.35, 1.15);
  flourSack(body, 1.54, baseY, 1.52, 1.05);
  flourSack(body, 1.32, baseY + 0.34, 1.42, 0.96);
  oakBarrel(body, 2.02, baseY, 1.12, 0.88, false);

  return finalize("bakeryL1", body, roof, { width: 5.4, depth: 5.4, height: 6.8 }, animated);
}

function buildBakeryL2(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(5.60, 5.30, 0.30, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.30;

  // Taller stone windmill tower
  const { axleY, axleZ } = buildWindmillTower(body, roof, -0.68, baseY, -0.52, {
    rBase: 1.28,
    rMid: 1.04,
    rTop: 0.80,
    baseH: 1.80,
    shaftH: 2.10,
    capH: 1.35,
  });

  // Animated lattice windmill sails: x = -0.68 ± 2.18 = [-2.86, +1.50] (inside ±3.00), y in [2.42, 6.78] (inside 7.6)
  const animated = buildWindmillSails(2.18, [-0.68, axleY, axleZ]);

  // Timber-framed bakehouse wing with buttressed quoins, terracotta awning & warm glowing brick oven arch
  timberFramedBox(body, 2.25, 1.85, 2.15, 1.32, baseY, 0.32, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 0.62,
    lowerColor: PALETTE.stoneMid,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 2.25, baseY + 1.85, 2.15, 1.02, 1.32, 0.32, 0, {
    wallColor: PALETTE.plasterCream,
    eaveOver: 0.22,
    gableOver: 0.16,
  });
  glowingFirebox(body, 0.88, baseY + 0.08, 1.38, 0.72, 0.68);
  archedDoorway(body, 1.88, baseY, 1.395, 0.56, 0.94, "+z");
  terracottaAwning(body, 1.88, baseY + 1.24, 1.56, 0.90, 0.36, "+z");
  framedWindow(body, 2.445, baseY + 0.94, 0.32, 0.44, 0.46, "+x", { shutters: true });
  framedWindow(body, 1.12, baseY + 0.94, -0.755, 0.44, 0.46, "-z", { shutters: true });
  terracottaPot(body, 2.36, baseY, 1.68, 0.95);
  corbelledChimney(body, 1.98, baseY + 1.75, -0.35, 0.38, 1.65, PALETTE.brickDark);

  // Cylindrical wooden-banded stone grain silo behind the bakehouse
  const sx = 1.72;
  const sz = -1.68;
  body.cyl(0.68, 0.74, 0.45, 8, PALETTE.stoneDark, sx, baseY, sz);
  body.cyl(0.64, 0.66, 2.15, 8, PALETTE.plasterWarm, sx, baseY + 0.45, sz);
  body.cyl(0.68, 0.68, 0.09, 8, PALETTE.timberDark, sx, baseY + 1.10, sz);
  body.cyl(0.68, 0.68, 0.09, 8, PALETTE.timberDark, sx, baseY + 1.88, sz);
  body.cone(0.80, 0.88, 8, PALETTE.thatch, sx, baseY + 2.58, sz);

  // Flour hand-cart & sacks in the front courtyard
  wheelbarrow(body, -0.32, baseY, 1.98, ACCENT.flourSack, 0.45);
  flourSack(body, 0.35, baseY, 2.02, 1.15);
  flourSack(body, 0.78, baseY, 2.12, 1.05);
  flourSack(body, 0.55, baseY + 0.34, 2.04, 0.95);

  return finalize("bakeryL2", body, roof, { width: 6.0, depth: 5.8, height: 7.6 }, animated);
}

function buildBakeryL3(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(6.25, 5.95, 0.34, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.34;

  // Grand Mill tower with brass weathervane finial
  const { axleY, axleZ } = buildWindmillTower(body, roof, -0.82, baseY, -0.68, {
    rBase: 1.34,
    rMid: 1.08,
    rTop: 0.84,
    baseH: 2.08,
    shaftH: 2.42,
    capH: 1.52,
    finial: true,
  });

  // Animated lattice windmill sails: x = -0.82 ± 2.38 = [-3.20, +1.56] (inside ±3.30), y in [2.89, 7.65] (inside 8.4)
  const animated = buildWindmillSails(2.38, [-0.82, axleY, axleZ]);

  // Twin-oven timber-framed bakehouse compound with buttressed quoins & 360° shuttered windows
  timberFramedBox(body, 2.55, 2.15, 2.55, 1.35, baseY, 0.30, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 0.74,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 1.10,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 2.55, baseY + 2.15, 2.55, 1.18, 1.35, 0.30, 0, {
    wallColor: PALETTE.plasterCream,
    eaveOver: 0.24,
    gableOver: 0.18,
  });
  // Twin glowing brick ovens facing front + tall corbelled dark-brick chimney clear of windmill sails
  glowingFirebox(body, 0.72, baseY + 0.08, 1.55, 0.66, 0.64);
  glowingFirebox(body, 1.52, baseY + 0.08, 1.55, 0.66, 0.64);
  corbelledChimney(body, 2.18, baseY + 2.05, -0.52, 0.44, 2.20, PALETTE.brickDark);
  framedWindow(body, 1.35, baseY + 1.35, 1.575, 0.62, 0.48, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
  framedWindow(body, 2.625, baseY + 1.24, -0.15, 0.46, 0.48, "+x", { shutters: true });
  framedWindow(body, 2.625, baseY + 1.24, 0.75, 0.46, 0.48, "+x", { shutters: true });
  framedWindow(body, 1.05, baseY + 1.24, -0.975, 0.48, 0.48, "-z", { shutters: true });

  // Striped bakery storefront awning + wooden bread racks with golden loaves
  stripedAwning(body, roof, 1.35, baseY + 1.32, 2.02, 2.25, 0.90, baseY, "+z");
  body.box(1.15, 0.44, 0.36, PALETTE.timberMid, 1.88, baseY, 2.18);
  for (const lx of [1.55, 1.88, 2.20]) {
    centeredCyl(body, 0.11, 0.11, 0.24, 6, ACCENT.breadLoaf, lx, baseY + 0.50, 2.18, 0, 0, Math.PI * 0.5);
  }

  // Tall domed stone grain silo with timber banding
  const sx = 1.88;
  const sz = -1.85;
  body.cyl(0.76, 0.82, 0.55, 8, PALETTE.stoneDark, sx, baseY, sz);
  body.cyl(0.72, 0.74, 2.55, 8, PALETTE.plasterWarm, sx, baseY + 0.55, sz);
  body.cyl(0.76, 0.76, 0.10, 8, PALETTE.timberDark, sx, baseY + 1.35, sz);
  body.cyl(0.76, 0.76, 0.10, 8, PALETTE.timberDark, sx, baseY + 2.25, sz);
  body.cyl(0.78, 0.74, 0.12, 8, PALETTE.stoneLight, sx, baseY + 3.05, sz);
  body.dome(0.76, 8, PALETTE.terracotta, sx, baseY + 3.16, sz, 0.92);

  // Flour sack pallet in front-left courtyard
  body.box(1.15, 0.08, 0.85, PALETTE.timberDark, -0.55, baseY, 2.15);
  flourSack(body, -0.82, baseY + 0.08, 2.02, 1.12);
  flourSack(body, -0.32, baseY + 0.08, 2.02, 1.12);
  flourSack(body, -0.76, baseY + 0.08, 2.34, 1.05);
  flourSack(body, -0.55, baseY + 0.44, 2.14, 1.00);

  return finalize("bakeryL3", body, roof, { width: 6.6, depth: 6.4, height: 8.4 }, animated);
}

// ================================================================ 4. WEAVERY (Clerestory Loom Hall + Draped Cloth Racks)

function buildWeaveryL1(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(4.95, 4.65, 0.26, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.26;

  // Timber-framed artisan loom cottage with buttressed quoins, terracotta awning & 360° clerestory windows
  timberFramedBox(body, 3.45, 1.82, 2.15, -0.45, baseY, -0.68, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 0.50,
    lowerColor: PALETTE.stoneMid,
    quoins: true,
  });
  archedDoorway(body, -1.25, baseY, 0.395, 0.58, 0.96, "+z");
  terracottaAwning(body, -1.25, baseY + 1.24, 0.56, 0.96, 0.36, "+z");
  // High horizontal clerestory loom windows letting daylight onto looms (front, rear & west)
  for (const wx of [-0.25, 0.55]) {
    framedWindow(body, wx, baseY + 1.12, 0.395, 0.56, 0.44, "+z");
  }
  for (const rwx of [-1.20, 0.30]) {
    framedWindow(body, rwx, baseY + 1.08, -1.755, 0.52, 0.44, "-z", { shutters: true });
  }
  framedWindow(body, -2.175, baseY + 1.00, -0.68, 0.46, 0.46, "-x", { shutters: true });
  overhangingGableRoof(body, roof, 3.45, baseY + 1.82, 2.15, 1.08, -0.45, -0.68, 0, {
    wallColor: PALETTE.plasterCream,
    eaveOver: 0.22,
    gableOver: 0.18,
  });

  // Outdoor wooden weaving & cloth-drying rack with teal & cream fabric sheets
  clothDryingRack(body, -0.15, baseY, 1.48, 2.75, 1.52, 0.08, [PALETTE.clothTeal, PALETTE.clothCream, PALETTE.clothOchre]);

  // Stacked raw wool & flax bales on +X
  body.box(0.72, 0.42, 0.54, PALETTE.clothCream, 1.75, baseY, -0.65, 0.12);
  body.box(0.68, 0.40, 0.52, PALETTE.flaxBlue, 1.72, baseY, 0.02, -0.10);
  body.box(0.64, 0.36, 0.46, PALETTE.clothCream, 1.74, baseY + 0.41, -0.32, 0.08);

  return finalize("weaveryL1", body, roof, { width: 5.4, depth: 5.2, height: 3.8 });
}

function buildWeaveryL2(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(5.65, 5.35, 0.30, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.30;

  // Full timber-framed Weavery Hall with buttressed quoins & 360° windowed clerestory monitor
  timberFramedBox(body, 3.85, 2.05, 2.35, -0.58, baseY, -0.78, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 0.64,
    lowerColor: PALETTE.stoneMid,
    quoins: true,
  });
  archedDoorway(body, -1.55, baseY, 0.395, 0.62, 1.02, "+z");
  for (const wx of [-0.55, 0.25, 0.92]) {
    framedWindow(body, wx, baseY + 1.15, 0.395, 0.48, 0.48, "+z");
  }
  for (const rwx of [-1.55, -0.58, 0.40]) {
    framedWindow(body, rwx, baseY + 1.15, -1.955, 0.48, 0.48, "-z", { shutters: true });
  }
  framedWindow(body, -2.505, baseY + 1.10, -0.78, 0.48, 0.48, "-x", { shutters: true });
  overhangingGableRoof(body, roof, 3.85, baseY + 2.05, 2.35, 1.02, -0.58, -0.78, 0, {
    wallColor: PALETTE.plasterCream,
    eaveOver: 0.22,
    gableOver: 0.18,
  });
  // Clerestory lantern monitor atop main ridge
  body.box(2.55, 0.56, 1.10, PALETTE.plasterWarm, -0.58, baseY + 2.86, -0.78);
  body.box(2.35, 0.28, 1.15, PALETTE.windowDark, -0.58, baseY + 3.00, -0.78);
  overhangingGableRoof(body, roof, 2.55, baseY + 3.40, 1.10, 0.44, -0.58, -0.78, 0, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.16,
    gableOver: 0.12,
    thickness: 0.09,
    bargeboards: false,
  });

  // Timber dye-vat deck + stone millrace trough & rotating overshot wooden waterwheel (`spinZ`)!
  body.box(1.44, 0.24, 1.95, PALETTE.timberMid, 2.08, baseY, -0.95);
  // Recessed stone millrace channel running along X right beneath the spinning waterwheel (`>= 0.09u` water clearance!)
  body.box(1.48, 0.07, 0.62, PALETTE.stoneDark, 2.12, baseY, 0.36);
  body.box(1.48, 0.15, 0.09, PALETTE.stoneLight, 2.12, baseY + 0.07, 0.36 - 0.265);
  body.box(1.48, 0.15, 0.09, PALETTE.stoneLight, 2.12, baseY + 0.07, 0.36 + 0.265);
  body.box(0.09, 0.15, 0.44, PALETTE.stoneLight, 2.12 - 0.695, baseY + 0.07, 0.36);
  body.box(0.09, 0.15, 0.44, PALETTE.stoneLight, 2.12 + 0.695, baseY + 0.07, 0.36);
  body.box(1.28, 0.09, 0.42, PALETTE.waterBlue, 2.12, baseY + 0.08, 0.36);
  // Timber axle support post & recessed overhead launder water flume feeding the wheel
  body.box(0.14, 1.15, 0.14, PALETTE.timberDark, 2.12, baseY + 0.16, 0.08);
  body.box(0.28, 0.06, 1.10, PALETTE.timberMid, 2.12, baseY + 1.66, -0.14);
  body.box(0.05, 0.12, 1.10, PALETTE.timberDark, 2.12 - 0.115, baseY + 1.72, -0.14);
  body.box(0.05, 0.12, 1.10, PALETTE.timberDark, 2.12 + 0.115, baseY + 1.72, -0.14);
  body.box(0.16, 0.07, 1.04, PALETTE.waterBlue, 2.12, baseY + 1.73, -0.14);
  const animated = buildAnimatedWaterwheel(0.66, [2.12, baseY + 0.92, 0.36]);
  dyeVat(body, 1.96, baseY + 0.24, -1.48, ACCENT.dyeIndigo);
  dyeVat(body, 1.96, baseY + 0.24, -0.62, ACCENT.dyeCrimson);

  // Two sunlit outdoor cloth-drying racks hung with vibrant fabrics
  clothDryingRack(body, 0.45, baseY, 1.32, 2.65, 1.54, 0.0, [PALETTE.clothTeal, PALETTE.clothCrimson, PALETTE.clothCream]);
  clothDryingRack(body, 0.65, baseY, 2.18, 2.35, 1.44, 0.05, [PALETTE.clothOchre, PALETTE.clothTeal, PALETTE.clothCream]);

  // Bolt crates on front-left yard
  woodenCrate(body, -2.18, baseY, 1.25, 0.56, 0.10);
  woodenCrate(body, -2.12, baseY, 1.92, 0.50, -0.14);
  centeredCyl(body, 0.13, 0.13, 0.54, 6, PALETTE.clothCrimson, -2.15, baseY + 0.68, 1.25, 0, 0.1, Math.PI * 0.5);

  return finalize("weaveryL2", body, roof, { width: 6.0, depth: 5.8, height: 4.4 }, animated);
}

function buildWeaveryL3(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(6.25, 6.00, 0.34, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.34;

  // Double-gabled clerestory weaving manufactory with buttressed quoins & 360° shuttered rear facade
  timberFramedBox(body, 4.35, 2.35, 2.35, -0.45, baseY, -1.32, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 0.78,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 1.24,
    quoins: true,
  });
  for (const rwx of [-1.55, -0.45, 0.65]) {
    framedWindow(body, rwx, baseY + 1.32, -2.495, 0.50, 0.52, "-z", { shutters: true });
  }
  overhangingGableRoof(body, roof, 4.35, baseY + 2.35, 2.35, 1.10, -0.45, -1.32, 0, {
    wallColor: PALETTE.plasterCream,
    eaveOver: 0.24,
    gableOver: 0.18,
  });
  // Clerestory daylight monitor crowning rear hall
  body.box(2.95, 0.60, 1.15, PALETTE.plasterWarm, -0.45, baseY + 3.22, -1.32);
  body.box(2.72, 0.30, 1.20, PALETTE.windowDark, -0.45, baseY + 3.38, -1.32);
  overhangingGableRoof(body, roof, 2.95, baseY + 3.80, 1.15, 0.48, -0.45, -1.32, 0, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.16,
    gableOver: 0.12,
    thickness: 0.09,
    bargeboards: false,
  });

  // Cross-gabled front-left weaving hall wing with buttressed quoins & street terracotta awning
  timberFramedBox(body, 2.05, 2.08, 2.35, -1.68, baseY, 0.58, {
    wallColor: PALETTE.plasterWarm,
    lowerStoneH: 0.72,
    lowerColor: PALETTE.stoneLight,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 2.35, baseY + 2.08, 2.05, 0.98, -1.68, 0.58, Math.PI * 0.5, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.22,
    gableOver: 0.16,
  });
  archedDoorway(body, -1.68, baseY, 1.755, 0.68, 1.08, "+z");
  terracottaAwning(body, -1.68, baseY + 1.38, 1.92, 1.08, 0.36, "+z");
  framedWindow(body, -2.705, baseY + 1.18, 0.58, 0.54, 0.54, "-x", { shutters: true });

  // Shaded dye-yard canopy on +X with 3 dye vats + rotating overshot wooden waterwheel (`spinZ`)!
  body.box(1.38, 0.22, 2.25, PALETTE.timberMid, 2.32, baseY, -1.25);
  // Recessed stone millrace channel running along X right beneath the spinning waterwheel (`>= 0.09u` water clearance!)
  body.box(1.50, 0.07, 0.60, PALETTE.stoneDark, 2.40, baseY, 0.22);
  body.box(1.50, 0.15, 0.09, PALETTE.stoneLight, 2.40, baseY + 0.07, 0.22 - 0.255);
  body.box(1.50, 0.15, 0.09, PALETTE.stoneLight, 2.40, baseY + 0.07, 0.22 + 0.255);
  body.box(0.09, 0.15, 0.42, PALETTE.stoneLight, 2.40 - 0.705, baseY + 0.07, 0.22);
  body.box(0.09, 0.15, 0.42, PALETTE.stoneLight, 2.40 + 0.705, baseY + 0.07, 0.22);
  body.box(1.30, 0.09, 0.40, PALETTE.waterBlue, 2.40, baseY + 0.08, 0.22);
  body.box(0.14, 1.18, 0.14, PALETTE.timberDark, 2.40, baseY + 0.16, -0.06);
  body.box(0.28, 0.06, 0.96, PALETTE.timberMid, 2.40, baseY + 1.72, -0.22);
  body.box(0.05, 0.12, 0.96, PALETTE.timberDark, 2.40 - 0.115, baseY + 1.78, -0.22);
  body.box(0.05, 0.12, 0.96, PALETTE.timberDark, 2.40 + 0.115, baseY + 1.78, -0.22);
  body.box(0.16, 0.07, 0.90, PALETTE.waterBlue, 2.40, baseY + 1.79, -0.22);
  const animated = buildAnimatedWaterwheel(0.68, [2.40, baseY + 0.94, 0.22]);
  for (const sz of [-2.28, -0.20]) {
    body.box(0.09, 1.78, 0.09, PALETTE.timberDark, 2.92, baseY + 0.22, sz);
  }
  centeredBox(roof, 1.50, 0.10, 2.38, PALETTE.whiteRoofBase, 2.38, baseY + 2.08, -1.22, 0, 0, -0.22);
  dyeVat(body, 2.28, baseY + 0.22, -1.96, ACCENT.dyeIndigo);
  dyeVat(body, 2.28, baseY + 0.22, -1.24, ACCENT.dyeCrimson);
  dyeVat(body, 2.28, baseY + 0.22, -0.52, ACCENT.dyeOchre);

  // 3 vibrant draped cloth-drying racks across the courtyard
  clothDryingRack(body, 0.85, baseY, 0.98, 2.35, 1.56, 0, [PALETTE.clothTeal, PALETTE.clothCrimson, PALETTE.clothCream]);
  clothDryingRack(body, 0.85, baseY, 1.82, 2.35, 1.48, 0, [PALETTE.clothOchre, PALETTE.clothTeal, PALETTE.clothCrimson]);
  clothDryingRack(body, 2.48, baseY, 1.72, 1.65, 1.42, Math.PI * 0.5, [PALETTE.clothCream, PALETTE.clothTeal]);

  // Wooden loading dock + rolled textile bolt stacks in front-left
  body.box(1.95, 0.22, 0.92, PALETTE.timberMid, -1.45, baseY, 2.38);
  const boltCols = [PALETTE.clothTeal, PALETTE.clothCrimson, PALETTE.clothOchre, PALETTE.clothCream];
  for (let i = 0; i < 4; i++) {
    const bx = -2.10 + (i % 2) * 0.42;
    const by = baseY + 0.34 + Math.floor(i / 2) * 0.22;
    centeredCyl(body, 0.12, 0.12, 0.62, 6, boltCols[i]!, bx, by, 2.38, Math.PI * 0.5, 0, 0);
  }
  woodenCrate(body, -0.85, baseY + 0.22, 2.38, 0.48, 0.12);

  return finalize("weaveryL3", body, roof, { width: 6.6, depth: 6.4, height: 5.0 }, animated);
}

// ================================================================ 5. KILN (Stepped Vaulted Brickworks — ZERO Bloated Tubes!)

function buildKilnL1(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(4.95, 4.65, 0.26, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.26;

  // Low vaulted Roman/Mesopotamian beehive brick kiln (NOT a giant block + fat cylinder!)
  body.box(2.15, 0.85, 2.05, PALETTE.stoneMid, -0.78, baseY, -0.35);
  body.box(2.25, 0.08, 2.15, PALETTE.stoneLight, -0.78, baseY + 0.81, -0.35);
  cornerQuoins(body, 2.15, 0.85, 2.05, -0.78, baseY, -0.35, PALETTE.stoneLight, PALETTE.stoneDark);
  body.cyl(1.01, 1.06, 0.28, 8, PALETTE.brickDark, -0.78, baseY + 0.85, -0.35, 0, Math.PI / 8);
  body.cyl(0.96, 1.01, 0.37, 8, PALETTE.brickWarm, -0.78, baseY + 1.13, -0.35, 0, Math.PI / 8);
  body.cyl(1.02, 1.02, 0.08, 8, PALETTE.iron, -0.78, baseY + 1.32, -0.35, 0, Math.PI / 8);
  body.dome(0.98, 8, PALETTE.terracotta, -0.78, baseY + 1.48, -0.35, 0.88);
  // Front arched stoking tunnel + glowing iron firebox grate
  glowingFirebox(body, -0.78, baseY + 0.06, 0.68, 0.72, 0.68);

  // Slender tapered corbelled dark-brick flue rising cleanly behind the beehive vault (ZERO polygon smoke blobs!)
  collaredKilnFlue(body, -1.55, baseY, -1.32, 4.25, 0.36, 0.21);

  // Open timber-roofed brick-drying lean-to shelter with slope-matched cedar posts, rafters & knee braces (`roof` takes district tint!)
  for (const sx of [0.65, 2.02]) {
    body.box(0.10, 1.74, 0.10, PALETTE.timberDark, sx, baseY, -1.25);
    body.box(0.10, 1.44, 0.10, PALETTE.timberDark, sx, baseY, 0.15);
  }
  body.box(1.48, 0.08, 0.09, PALETTE.timberDark, 1.34, baseY + 1.66, -1.25);
  body.box(1.48, 0.08, 0.09, PALETTE.timberDark, 1.34, baseY + 1.38, 0.15);
  for (const rx of [0.65, 1.34, 2.02]) {
    centeredBox(body, 0.08, 0.08, 1.62, PALETTE.timberDark, rx, baseY + 1.54, -0.55, 0.22, 0, 0);
  }
  timberStrut(body, 0.65, baseY + 1.02, 0.15, 1.02, baseY + 1.38, 0.15, 0.06, PALETTE.timberDark);
  timberStrut(body, 2.02, baseY + 1.02, 0.15, 1.65, baseY + 1.38, 0.15, 0.06, PALETTE.timberDark);
  centeredBox(roof, 1.72, 0.11, 1.76, PALETTE.whiteRoofBase, 1.34, baseY + 1.62, -0.55, 0.22, 0, 0);
  brickPallet(body, 1.34, baseY, -0.55, 3, 0.04);

  // Second stepped brick pallet + timber raw ochre clay bin (unobstructed view of glowing firebox!)
  brickPallet(body, 1.45, baseY, 1.25, 2, -0.18);
  body.box(1.18, 0.34, 0.96, PALETTE.timberMid, -1.65, baseY, 1.48);
  octa(body, 0.44, PALETTE.clayOchre, -1.72, baseY + 0.32, 1.48, 1.15, 0.54, 1.05, 0.4);
  octa(body, 0.34, PALETTE.clayDeep, -1.36, baseY + 0.28, 1.54, 1.05, 0.48, 0.95, 1.1);

  return finalize("kilnL1", body, roof, { width: 5.4, depth: 5.2, height: 5.65 });
}

function buildKilnL2(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(5.65, 5.30, 0.30, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.30;

  // Twin vaulted brick firing ovens joined on a buttressed & quoined masonry bench
  body.box(3.75, 1.02, 2.05, PALETTE.stoneMid, -0.35, baseY, -0.92);
  body.box(3.85, 0.08, 2.15, PALETTE.stoneLight, -0.35, baseY + 0.98, -0.92);
  body.box(0.24, 1.10, 2.14, PALETTE.stoneLight, -0.35, baseY, -0.92);
  cornerQuoins(body, 3.75, 1.02, 2.05, -0.35, baseY, -0.92, PALETTE.stoneLight, PALETTE.stoneDark);
  for (const ox of [-1.28, 0.58]) {
    body.cyl(0.90, 0.94, 0.26, 8, PALETTE.brickDark, ox, baseY + 1.02, -0.92, 0, Math.PI / 8);
    body.cyl(0.86, 0.90, 0.36, 8, PALETTE.brickWarm, ox, baseY + 1.28, -0.92, 0, Math.PI / 8);
    body.cyl(0.90, 0.90, 0.08, 8, PALETTE.iron, ox, baseY + 1.46, -0.92, 0, Math.PI / 8);
    body.dome(0.88, 8, PALETTE.terracotta, ox, baseY + 1.60, -0.92, 0.86);
    glowingFirebox(body, ox, baseY + 0.08, 0.12, 0.68, 0.66);
  }
  // Slender shared stepped collared dark-brick chimney rising behind the twin domes (ZERO polygon smoke blobs!)
  collaredKilnFlue(body, -0.35, baseY, -1.98, 4.92, 0.40, 0.23);

  // Open timber brick-drying shed with slope-matched cedar posts, rafters, braces & sloped tiled roof (`roof`)
  for (const sx of [-2.42, -0.25]) {
    body.box(0.11, 1.76, 0.11, PALETTE.timberDark, sx, baseY, 0.78);
    body.box(0.11, 1.48, 0.11, PALETTE.timberDark, sx, baseY, 2.08);
  }
  body.box(2.30, 0.09, 0.09, PALETTE.timberDark, -1.34, baseY + 1.68, 0.78);
  body.box(2.30, 0.09, 0.09, PALETTE.timberDark, -1.34, baseY + 1.41, 2.08);
  for (const rx of [-2.42, -1.34, -0.25]) {
    centeredBox(body, 0.08, 0.08, 1.54, PALETTE.timberDark, rx, baseY + 1.58, 1.43, 0.22, 0, 0);
  }
  timberStrut(body, -2.42, baseY + 1.04, 2.08, -2.00, baseY + 1.42, 2.08, 0.06, PALETTE.timberDark);
  timberStrut(body, -0.25, baseY + 1.04, 2.08, -0.67, baseY + 1.42, 2.08, 0.06, PALETTE.timberDark);
  centeredBox(roof, 2.55, 0.11, 1.72, PALETTE.whiteRoofBase, -1.34, baseY + 1.66, 1.43, 0.22, 0, 0);
  // Drying brick rack shelves inside the open shed
  brickPallet(body, -1.85, baseY, 1.43, 3, 0);
  brickPallet(body, -0.82, baseY, 1.43, 3, 0);

  // Clay mixing trough, wooden wheelbarrow & 2 brick pallets
  body.box(1.18, 0.42, 0.72, PALETTE.timberMid, 1.92, baseY, -0.55);
  body.box(1.00, 0.14, 0.54, PALETTE.clayOchre, 1.92, baseY + 0.34, -0.55);
  wheelbarrow(body, 0.65, baseY, 1.65, PALETTE.clayDeep, 0.55);
  brickPallet(body, 1.92, baseY, 0.85, 3, 0.06);
  brickPallet(body, 1.85, baseY, 1.92, 2, -0.10);

  return finalize("kilnL2", body, roof, { width: 6.0, depth: 5.8, height: 6.4 });
}

function buildKilnL3(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(6.25, 5.95, 0.34, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.34;

  // Triple-arch masonry brickworks kiln furnace with stone buttresses, cornice & 3 weathered brick domes
  body.box(4.85, 1.24, 2.25, PALETTE.stoneMid, -0.42, baseY, -1.25);
  body.box(4.98, 0.10, 2.38, PALETTE.stoneLight, -0.42, baseY + 1.20, -1.25);
  for (const bx of [-2.82, -1.22, 0.38, 1.98]) {
    body.box(0.24, 1.38, 2.38, PALETTE.stoneLight, bx, baseY, -1.25);
  }
  for (const ox of [-2.02, -0.42, 1.18]) {
    body.cyl(0.80, 0.84, 0.24, 8, PALETTE.brickDark, ox, baseY + 1.24, -1.25, 0, Math.PI / 8);
    body.cyl(0.76, 0.80, 0.32, 8, PALETTE.brickWarm, ox, baseY + 1.48, -1.25, 0, Math.PI / 8);
    body.cyl(0.80, 0.80, 0.08, 8, PALETTE.iron, ox, baseY + 1.62, -1.25, 0, Math.PI / 8);
    body.dome(0.78, 8, PALETTE.terracotta, ox, baseY + 1.76, -1.25, 0.86);
    glowingFirebox(body, ox, baseY + 0.08, -0.12, 0.66, 0.68);
  }

  // Twin slender stepped collared dark-brick chimneys (ZERO polygon smoke blobs!)
  collaredKilnFlue(body, -2.28, baseY, -2.35, 5.70, 0.42, 0.24);
  collaredKilnFlue(body, 1.42, baseY, -2.35, 4.95, 0.38, 0.22);

  // Long covered timber brick-drying gallery with dark cedar tie-beams, knee braces & pitched tiled roof (`roof`)
  const gx = -0.95;
  const gz = 1.62;
  for (const sx of [-2.65, -0.95, 0.75]) {
    for (const sz of [0.95, 2.28]) {
      body.box(0.11, 1.62, 0.11, PALETTE.timberDark, sx, baseY, sz);
    }
    body.box(0.09, 0.09, 1.42, PALETTE.timberDark, sx, baseY + 1.54, gz);
  }
  body.box(3.55, 0.10, 0.10, PALETTE.timberDark, gx, baseY + 1.56, 0.95);
  body.box(3.55, 0.10, 0.10, PALETTE.timberDark, gx, baseY + 1.56, 2.28);
  timberStrut(body, -2.65, baseY + 1.12, 2.28, -2.22, baseY + 1.56, 2.28, 0.06, PALETTE.timberDark);
  timberStrut(body, 0.75, baseY + 1.12, 2.28, 0.32, baseY + 1.56, 2.28, 0.06, PALETTE.timberDark);
  overhangingGableRoof(body, roof, 3.55, baseY + 1.62, 1.48, 0.78, gx, gz, 0, {
    includePediment: false,
    eaveOver: 0.22,
    gableOver: 0.18,
  });
  // Neatly stacked drying brick pallets underneath the gallery
  brickPallet(body, -2.02, baseY, gz, 3, 0);
  brickPallet(body, -0.95, baseY, gz, 3, 0);
  brickPallet(body, 0.12, baseY, gz, 3, 0);

  // Stacked red brick pallet wall + raw ochre clay bins on +X
  brickPallet(body, 2.12, baseY, 0.82, 4, 0.05);
  brickPallet(body, 2.12, baseY, 2.02, 3, -0.06);
  body.box(0.95, 0.56, 1.15, PALETTE.timberMid, 2.38, baseY, -1.15);
  octa(body, 0.46, PALETTE.clayOchre, 2.38, baseY + 0.56, -1.15, 1.0, 0.62, 1.25, 0.3);

  return finalize("kilnL3", body, roof, { width: 6.6, depth: 6.4, height: 7.25 });
}

// ================================================================ 6. JOINERY (Heavy-Timber Hall + Animated Jib Crane)

function buildJoineryL1(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(4.95, 4.65, 0.24, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.24;

  // Open heavy-timber carpentry shed exposing roof trusses & workbench
  const sx = -0.48;
  const sz = -0.58;
  const sw = 3.35;
  const sd = 2.35;
  const sh = 1.98;
  // Half-height wooden back plank wall + stone footings + 6 stout cedar posts with diagonal truss knee braces
  body.box(sw, 1.25, 0.16, PALETTE.timberLight, sx, baseY, sz - sd * 0.5 + 0.08);
  body.box(sw + 0.06, 0.10, 0.20, PALETTE.timberDark, sx, baseY + 1.20, sz - sd * 0.5 + 0.08);
  body.box(0.16, 1.25, sd, PALETTE.timberLight, sx - sw * 0.5 + 0.08, baseY, sz);
  body.box(0.20, 0.10, sd + 0.06, PALETTE.timberDark, sx - sw * 0.5 + 0.08, baseY + 1.20, sz);
  for (const px of [sx - sw * 0.47, sx, sx + sw * 0.47]) {
    for (const pz of [sz - sd * 0.46, sz + sd * 0.46]) {
      body.box(0.24, 0.18, 0.24, PALETTE.stoneLight, px, baseY, pz);
      body.box(0.15, sh, 0.15, PALETTE.timberDark, px, baseY, pz);
    }
  }
  // Exposed horizontal tie-beams, top wall-plate rails & dark cedar roof-truss knee braces
  body.box(sw + 0.10, 0.12, 0.12, PALETTE.timberDark, sx, baseY + sh - 0.10, sz - sd * 0.46);
  body.box(sw + 0.10, 0.12, 0.12, PALETTE.timberDark, sx, baseY + sh - 0.10, sz + sd * 0.46);
  for (const px of [sx - sw * 0.47, sx, sx + sw * 0.47]) {
    body.box(0.11, 0.12, sd, PALETTE.timberMid, px, baseY + sh - 0.12, sz);
  }
  const fz = sz + sd * 0.46;
  timberStrut(body, sx - sw * 0.47, baseY + sh - 0.52, fz, sx - sw * 0.47 + 0.42, baseY + sh - 0.08, fz, 0.07, PALETTE.timberDark);
  timberStrut(body, sx + sw * 0.47, baseY + sh - 0.52, fz, sx + sw * 0.47 - 0.42, baseY + sh - 0.08, fz, 0.07, PALETTE.timberDark);
  timberStrut(body, sx + sw * 0.47, baseY + sh - 0.52, sz - sd * 0.46, sx + sw * 0.47, baseY + sh - 0.08, sz - sd * 0.46 + 0.42, 0.07, PALETTE.timberDark);
  timberStrut(body, sx + sw * 0.47, baseY + sh - 0.52, fz, sx + sw * 0.47, baseY + sh - 0.08, fz - 0.42, 0.07, PALETTE.timberDark);
  overhangingGableRoof(body, roof, sw, baseY + sh, sd, 1.12, sx, sz, 0, {
    includePediment: false,
    eaveOver: 0.24,
    gableOver: 0.20,
  });

  // Interior carpenter's workbench + pale wood plank
  body.box(1.85, 0.62, 0.68, PALETTE.timberMid, sx, baseY, sz - 0.22);
  body.box(1.35, 0.08, 0.28, ACCENT.timberPale, sx + 0.10, baseY + 0.62, sz - 0.22, 0.12);

  // Outdoor sawhorse holding a long fresh plank
  body.box(0.10, 0.64, 0.52, PALETTE.timberDark, 1.18, baseY, 0.92);
  body.box(0.10, 0.64, 0.52, PALETTE.timberDark, 1.88, baseY, 0.92);
  body.box(1.35, 0.09, 0.26, ACCENT.timberPale, 1.54, baseY + 0.64, 0.92, 0.06);

  // Neat lumber plank stack in front-left yard
  lumberStack(body, -1.18, baseY, 1.52, 1.65, 3, 0.08);

  return finalize("joineryL1", body, roof, { width: 5.4, depth: 5.2, height: 3.8 });
}

function buildJoineryL2(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(5.80, 5.50, 0.28, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.28;

  // Heavy-timber carpentry hall on the left with open truss front bay
  const hx = -1.08;
  const hz = -0.82;
  timberFramedBox(body, 3.35, 2.20, 2.65, hx, baseY, hz, {
    wallColor: PALETTE.plasterWarm,
    lowerStoneH: 0.56,
    lowerColor: PALETTE.stoneMid,
    quoins: true,
  });
  // Wide open arched carpentry workshop doorway + 360° shuttered workshop windows
  archedDoorway(body, -1.35, baseY, hz + 1.325, 0.92, 1.28, "+z", {
    frameColor: PALETTE.timberDark,
    doorColor: PALETTE.windowDark,
  });
  body.box(0.84, 0.54, 0.38, ACCENT.timberPale, -1.35, baseY, hz + 1.22);
  framedWindow(body, -0.12, baseY + 0.96, hz + 1.325, 0.56, 0.52, "+z", {
    shutters: true,
    shutterColor: ACCENT.shutterGreen,
  });
  framedWindow(body, hx - 1.675, baseY + 1.15, hz, 0.52, 0.50, "-x", { shutters: true });
  framedWindow(body, -1.82, baseY + 1.12, hz - 1.325, 0.50, 0.48, "-z", { shutters: true });
  framedWindow(body, -0.34, baseY + 1.12, hz - 1.325, 0.50, 0.48, "-z", { shutters: true });
  overhangingGableRoof(body, roof, 3.35, baseY + 2.20, 2.65, 1.20, hx, hz, 0, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.24,
    gableOver: 0.20,
  });

  // Stationary stone crane base & stout vertical timber mast on +X
  const craneX = 1.68;
  const craneZ = -0.58;
  const mastTopY = baseY + 3.32;
  body.plinth(1.12, 1.12, 0.44, PALETTE.stoneDark, craneX, baseY, craneZ);
  body.box(0.24, 2.90, 0.24, PALETTE.timberDark, craneX, baseY + 0.44, craneZ);
  // 4 diagonal base braces anchoring mast to stone plinth
  for (const [bx, bz, rx, rz] of [
    [0.24, 0, 0, 0.42],
    [-0.24, 0, 0, -0.42],
    [0, 0.24, -0.42, 0],
    [0, -0.24, 0.42, 0],
  ] as const) {
    centeredBox(body, 0.10, 0.85, 0.10, PALETTE.timberMid, craneX + bx, baseY + 0.78, craneZ + bz, rx, 0, rz);
  }

  // Animated jib boom (`swayY`): pivot = [1.68, 3.60, -0.58], reachZ = 1.35, riseY = 1.05
  // Max top Y = 4.78 <= 5.6; full 360° radius ~1.42 -> X in [0.26, 3.10] (inside ±3.10!), Z in [-2.00, 0.84] (inside ±3.00!)
  const animated = buildJibCraneBoom(1.35, 1.05, 1.75, [craneX, mastTopY, craneZ]);

  // Compact covered wood-storage rack on front-left corner (keeps front workshop facade clearly visible!)
  for (const sx of [-2.58, -1.16]) {
    body.box(0.09, 1.08, 0.09, PALETTE.timberDark, sx, baseY, 1.48);
    body.box(0.09, 0.94, 0.09, PALETTE.timberDark, sx, baseY, 2.26);
  }
  centeredBox(roof, 1.68, 0.09, 1.06, PALETTE.whiteRoofBase, -1.87, baseY + 1.08, 1.87, 0.18, 0, 0);
  lumberStack(body, -1.87, baseY, 1.87, 1.36, 3, 0);

  // Finished carved wooden table & chairs displayed in front courtyard
  furnitureDisplay(body, 0.55, baseY, 1.98);

  return finalize("joineryL2", body, roof, { width: 6.2, depth: 6.0, height: 5.6 }, animated);
}

function buildJoineryL3(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(6.25, 6.00, 0.32, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.32;

  // L-shaped Master Joinery Workshop with buttressed quoins & 360° shuttered rear/side windows
  timberFramedBox(body, 4.10, 2.48, 2.40, -0.82, baseY, -1.42, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 0.72,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 1.32,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 4.10, baseY + 2.48, 2.40, 1.25, -0.82, -1.42, 0, {
    wallColor: PALETTE.plasterCream,
    eaveOver: 0.24,
    gableOver: 0.20,
  });
  archedDoorway(body, -0.05, baseY, -0.22, 0.74, 1.18, "+z");
  framedWindow(body, 0.65, baseY + 1.56, -0.22, 0.52, 0.48, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
  for (const rwx of [-1.95, -0.82, 0.32]) {
    framedWindow(body, rwx, baseY + 1.48, -2.62, 0.50, 0.48, "-z", { shutters: true });
  }
  framedWindow(body, -2.87, baseY + 1.48, -1.42, 0.48, 0.48, "-x", { shutters: true });

  // Striped showroom awning over the main joinery entrance
  stripedAwning(body, roof, -0.05, baseY + 1.44, 0.26, 1.62, 0.84, baseY, "+z");

  // Front-left open covered timber bay exposing heavy trusses, stone footings & dark cedar knee braces
  const bx = -1.92;
  const bz = 1.02;
  body.box(0.16, 1.35, 2.45, PALETTE.timberLight, bx - 0.92, baseY, bz);
  for (const px of [bx - 0.92, bx + 0.92]) {
    for (const pz of [bz - 1.15, bz, bz + 1.15]) {
      body.box(0.22, 0.16, 0.22, PALETTE.stoneLight, px, baseY, pz);
      body.box(0.14, 1.98, 0.14, PALETTE.timberDark, px, baseY, pz);
    }
  }
  body.box(0.11, 0.11, 2.42, PALETTE.timberDark, bx + 0.92, baseY + 1.88, bz);
  body.box(1.94, 0.11, 0.11, PALETTE.timberDark, bx, baseY + 1.88, bz + 1.15);
  timberStrut(body, bx + 0.92, baseY + 1.44, bz + 1.15, bx + 0.92, baseY + 1.88, bz + 0.72, 0.065, PALETTE.timberDark);
  timberStrut(body, bx + 0.92, baseY + 1.44, bz - 1.15, bx + 0.92, baseY + 1.88, bz - 0.72, 0.065, PALETTE.timberDark);
  timberStrut(body, bx + 0.92, baseY + 1.44, bz + 1.15, bx + 0.50, baseY + 1.88, bz + 1.15, 0.065, PALETTE.timberDark);
  timberStrut(body, bx - 0.92, baseY + 1.44, bz + 1.15, bx - 0.50, baseY + 1.88, bz + 1.15, 0.065, PALETTE.timberDark);
  overhangingGableRoof(body, roof, 2.45, baseY + 1.98, 2.00, 0.96, bx, bz, Math.PI * 0.5, {
    includePediment: false,
    eaveOver: 0.22,
    gableOver: 0.16,
  });
  body.box(0.74, 0.62, 1.75, PALETTE.timberMid, bx - 0.28, baseY, bz);
  body.box(0.32, 0.08, 1.45, ACCENT.timberPale, bx - 0.26, baseY + 0.62, bz, 0.08);

  // Tall stone-based master jib crane on +X
  const craneX = 1.78;
  const craneZ = -0.35;
  const mastTopY = baseY + 3.92;
  body.plinth(1.26, 1.26, 0.54, PALETTE.stoneDark, craneX, baseY, craneZ);
  body.box(0.28, 3.40, 0.28, PALETTE.timberDark, craneX, baseY + 0.54, craneZ);
  for (const [ox, oz, rx, rz] of [
    [0.28, 0, 0, 0.42],
    [-0.28, 0, 0, -0.42],
    [0, 0.28, -0.42, 0],
    [0, -0.28, 0.42, 0],
  ] as const) {
    centeredBox(body, 0.11, 0.96, 0.11, PALETTE.timberMid, craneX + ox, baseY + 0.96, craneZ + oz, rx, 0, rz);
  }

  // Animated jib boom (`swayY`): pivot = [1.78, 4.24, -0.35], reachZ = 1.44, riseY = 1.18
  // Max top Y = 5.56 <= 6.4; X in [1.78 - 1.48, 1.78 + 1.48] = [0.30, 3.26] (inside ±3.30!), Z in [-1.83, 1.13] (inside ±3.20!)
  const animated = buildJibCraneBoom(1.44, 1.18, 2.05, [craneX, mastTopY, craneZ]);

  // Finished furniture display, crates & full lumber yard stacks
  furnitureDisplay(body, 0.15, baseY, 1.95);
  lumberStack(body, 1.85, baseY, 2.15, 1.72, 4, 0.04);
  woodenCrate(body, 1.65, baseY, 1.25, 0.52, 0.12);
  woodenCrate(body, 2.22, baseY, 1.28, 0.46, -0.15);

  return finalize("joineryL3", body, roof, { width: 6.6, depth: 6.4, height: 6.4 }, animated);
}

// ================================================================ 7. WINERY (Stone Press-House + Vine Arbors + Oak Barrels)

function buildWineryL1(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(4.95, 4.65, 0.26, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.26;

  // Warm stone Mediterranean press cottage with buttressed quoins, terracotta awning & 360° shuttered windows
  timberFramedBox(body, 2.75, 1.82, 2.35, -0.85, baseY, -0.48, {
    wallColor: PALETTE.plasterWarm,
    lowerStoneH: 0.96,
    lowerColor: PALETTE.stoneMid,
    midBeamY: 0.96,
    quoins: true,
  });
  archedDoorway(body, -0.85, baseY, 0.695, 0.72, 1.04, "+z", {
    frameColor: PALETTE.stoneLight,
    doorColor: PALETTE.timberDark,
  });
  terracottaAwning(body, -0.85, baseY + 1.32, 0.86, 1.06, 0.36, "+z");
  terracottaPot(body, -1.58, baseY, 0.96, 1.00);
  terracottaPot(body, -1.88, baseY, 0.84, 0.85);
  framedWindow(body, -2.225, baseY + 1.05, -0.48, 0.46, 0.46, "-x", { shutters: true, shutterColor: ACCENT.shutterGreen });
  framedWindow(body, -0.85, baseY + 1.06, -1.655, 0.46, 0.46, "-z", { shutters: true });
  overhangingGableRoof(body, roof, 2.75, baseY + 1.82, 2.35, 1.12, -0.85, -0.48, 0, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.22,
    gableOver: 0.18,
  });

  // Exterior timber grapevine arbor draped in foliage & burgundy grape clusters
  vineArbor(body, 1.42, baseY, -0.32, 1.68, 2.35, 1.65, 5);

  // 3 banded oak wine barrels + overflowing harvest grape basket in the front courtyard
  oakBarrel(body, 0.78, baseY, 1.48, 1.10, false);
  oakBarrel(body, 1.38, baseY, 1.56, 1.10, false);
  oakBarrel(body, -0.25, baseY, 1.52, 1.12, true, 0.35);
  body.cyl(0.24, 0.20, 0.28, 6, PALETTE.timberLight, 1.88, baseY, 1.42);
  octa(body, 0.20, PALETTE.grapePurple, 1.88, baseY + 0.34, 1.42, 1.1, 0.72, 1.1);

  return finalize("wineryL1", body, roof, { width: 5.4, depth: 5.2, height: 3.8 });
}

function buildWineryL2(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(5.65, 5.35, 0.30, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.30;

  // Main stone press-house + arched cellar vault wing with buttressed quoins & 360° shuttered windows
  timberFramedBox(body, 3.05, 2.15, 2.45, -0.68, baseY, -0.88, {
    wallColor: PALETTE.plasterWarm,
    lowerStoneH: 1.08,
    lowerColor: PALETTE.stoneMid,
    midBeamY: 1.08,
    quoins: true,
  });
  archedDoorway(body, -0.68, baseY, 0.345, 0.78, 1.12, "+z", {
    frameColor: PALETTE.stoneLight,
    doorColor: PALETTE.timberDark,
  });
  framedWindow(body, -0.68, baseY + 1.38, 0.345, 0.48, 0.46, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
  framedWindow(body, -1.35, baseY + 1.28, -2.105, 0.46, 0.46, "-z", { shutters: true });
  framedWindow(body, -0.02, baseY + 1.28, -2.105, 0.46, 0.46, "-z", { shutters: true });
  overhangingGableRoof(body, roof, 3.05, baseY + 2.15, 2.45, 1.18, -0.68, -0.88, 0, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.24,
    gableOver: 0.18,
  });
  corbelledChimney(body, -1.78, baseY + 1.95, -1.48, 0.36, 1.45, PALETTE.brickDark);

  // Left vaulted stone cellar wing with buttressed quoins & west window
  timberFramedBox(body, 1.55, 1.48, 2.05, -1.92, baseY, 0.92, {
    wallColor: PALETTE.stoneLight,
    lowerStoneH: 0.70,
    lowerColor: PALETTE.stoneMid,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 2.05, baseY + 1.48, 1.55, 0.82, -1.92, 0.92, Math.PI * 0.5, {
    wallColor: PALETTE.stoneLight,
    eaveOver: 0.20,
    gableOver: 0.14,
  });
  archedDoorway(body, -1.92, baseY, 1.945, 0.60, 0.90, "+z");
  framedWindow(body, -2.695, baseY + 0.82, 0.92, 0.44, 0.42, "-x", { shutters: true });
  terracottaPot(body, -1.28, baseY, 2.06, 0.95);

  // Open timber screw-press canopy in the center courtyard (clean clearance above press & barrels)
  wineScrewPress(body, 0.16, baseY, 0.96);
  centeredBox(roof, 1.44, 0.09, 1.08, PALETTE.whiteRoofBase, 0.16, baseY + 1.56, 0.96, 0.18, 0, 0);

  // 2 lush grapevine arbors lining the eastern vineyard terrace + overflowing grape harvest basket
  vineArbor(body, 1.82, baseY, -1.05, 1.62, 1.88, 1.72, 5);
  vineArbor(body, 1.82, baseY, 1.12, 1.62, 1.88, 1.62, 5);
  body.cyl(0.24, 0.20, 0.28, 6, PALETTE.timberLight, 1.35, baseY, 2.12);
  octa(body, 0.20, PALETTE.grapePurple, 1.35, baseY + 0.34, 2.12, 1.1, 0.72, 1.1);

  // Stacked oak wine barrel pyramid (3 bottom + 2 mid + 1 top!)
  const px = -0.22;
  const pz = 2.08;
  oakBarrel(body, px - 0.52, baseY, pz, 0.98, true, 0);
  oakBarrel(body, px, baseY, pz, 0.98, true, 0);
  oakBarrel(body, px + 0.52, baseY, pz, 0.98, true, 0);
  oakBarrel(body, px - 0.26, baseY + 0.38, pz, 0.98, true, 0);
  oakBarrel(body, px + 0.26, baseY + 0.38, pz, 0.98, true, 0);
  oakBarrel(body, px, baseY + 0.76, pz, 0.98, true, 0);

  return finalize("wineryL2", body, roof, { width: 6.0, depth: 5.8, height: 4.6 });
}

function buildWineryL3(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(6.25, 6.00, 0.34, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.34;

  // Grand Estate Stone Press-House with buttressed quoins & 360° shuttered windows
  timberFramedBox(body, 3.25, 2.38, 2.55, -0.28, baseY, -1.25, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.18,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 1.18,
    quoins: true,
  });
  archedDoorway(body, -0.28, baseY, 0.025, 0.84, 1.18, "+z", {
    frameColor: PALETTE.stoneLight,
    doorColor: ACCENT.bronzeDoor,
  });
  for (const wx of [-1.05, 0.48]) {
    framedWindow(body, wx, baseY + 1.48, 0.025, 0.46, 0.50, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
  }
  for (const rwx of [-0.95, 0.42]) {
    framedWindow(body, rwx, baseY + 1.42, -2.525, 0.46, 0.50, "-z", { shutters: true });
  }
  hippedRoofWithEaves(body, roof, 3.25, baseY + 2.38, 2.55, 1.24, -0.28, -1.25, {
    ridgeW: 1.50,
    ridgeD: 0.32,
    overhang: 0.38,
  });

  // Striped cooperage & tasting awning on front of press-house
  stripedAwning(body, roof, -0.28, baseY + 1.38, 0.52, 2.15, 0.92, baseY, "+z");

  // Square stone aging cellar tower with buttressed quoins, hipped roof & brass finial (top ~5.72 <= 6.0!)
  const tx = -2.18;
  const tz = -1.68;
  timberFramedBox(body, 1.56, 3.92, 1.56, tx, baseY, tz, {
    wallColor: PALETTE.stoneLight,
    lowerStoneH: 1.85,
    lowerColor: PALETTE.stoneMid,
    timberColor: PALETTE.timberDark,
    midBeamY: 2.75,
    quoins: true,
  });
  framedWindow(body, tx, baseY + 3.05, tz + 0.78, 0.46, 0.54, "+z");
  framedWindow(body, tx - 0.78, baseY + 3.05, tz, 0.46, 0.54, "-x");
  framedWindow(body, tx, baseY + 3.05, tz - 0.78, 0.46, 0.54, "-z");
  hippedRoofWithEaves(body, roof, 1.56, baseY + 3.92, 1.56, 1.10, tx, tz, {
    ridgeW: 0.16,
    ridgeD: 0.16,
    overhang: 0.36,
  });
  body.cyl(0.035, 0.05, 0.30, 6, PALETTE.brass, tx, baseY + 5.04, tz);
  octa(body, 0.11, PALETTE.brass, tx, baseY + 5.38, tz, 0.9, 1.3, 0.9);

  // Terraced grapevine pergola along the east & southeast flanks + overflowing harvest grape baskets
  vineArbor(body, 2.12, baseY, -1.28, 1.65, 2.45, 1.85, 5);
  vineArbor(body, 2.12, baseY, 1.28, 1.65, 2.25, 1.62, 5);
  body.cyl(0.24, 0.20, 0.28, 6, PALETTE.timberLight, 1.02, baseY, 2.42);
  octa(body, 0.20, PALETTE.grapePurple, 1.02, baseY + 0.34, 2.42, 1.1, 0.72, 1.1);

  // Courtyard beam screw-press + stacked wine cask racks
  wineScrewPress(body, -1.95, baseY, 0.78);

  // Twin timber cask racks loaded with horizontal iron-banded oak wine barrels
  for (const [rx, rz] of [
    [-0.18, 1.88],
    [-1.78, 1.98],
  ] as const) {
    body.box(1.38, 0.12, 0.62, PALETTE.timberDark, rx, baseY, rz);
    oakBarrel(body, rx - 0.38, baseY + 0.10, rz, 0.98, true, 0);
    oakBarrel(body, rx + 0.12, baseY + 0.10, rz, 0.98, true, 0);
    oakBarrel(body, rx + 0.58, baseY + 0.10, rz, 0.98, true, 0);
    oakBarrel(body, rx - 0.13, baseY + 0.48, rz, 0.98, true, 0);
    oakBarrel(body, rx + 0.35, baseY + 0.48, rz, 0.98, true, 0);
  }

  // Low stone vineyard courtyard wall with stepped Sumerian parapet & terracotta amphora
  body.box(2.85, 0.56, 0.22, PALETTE.stoneMid, -1.35, baseY, 2.75);
  body.box(2.94, 0.08, 0.28, PALETTE.stoneLight, -1.35, baseY + 0.56, 2.75);
  steppedParapet(body, -1.35, baseY + 0.64, 2.75, 1.26, 0.20, "x", PALETTE.plasterWarm, PALETTE.stoneLight);
  body.box(0.32, 0.76, 0.32, PALETTE.stoneLight, 0.15, baseY, 2.75);
  body.box(0.32, 0.76, 0.32, PALETTE.stoneLight, -2.78, baseY, 2.75);
  terracottaPot(body, 0.46, baseY, 2.66, 0.95);

  return finalize("wineryL3", body, roof, { width: 6.6, depth: 6.4, height: 6.0 });
}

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
  const steps = 5;
  const dy = (yTop - yBottom) / steps;
  const dz = (zTop - zBottom) / steps;
  const segLen = Math.abs(dz) + 0.14;
  for (let i = 0; i < steps; i++) {
    const sy = yBottom + (i + 1) * dy;
    const sz = zBottom + (i + 0.5) * dz;
    const [wx, wz] = rotXZ(cx, 0, 0, sz, ry);
    body.box(width, sy - yBottom, segLen, PALETTE.stoneLight, wx, yBottom, wz, ry);
    // Flanking parapet cheek walls trimmed with brass coping
    for (const side of [-1, 1]) {
      const [px, pz] = rotXZ(cx, 0, side * (width * 0.5 + 0.09), sz, ry);
      body.box(0.18, sy - yBottom + 0.28, segLen, SUMER.sandstoneGold, px, yBottom, pz, ry);
      body.box(0.20, 0.07, segLen + 0.02, PALETTE.brass, px, sy + 0.26, pz, ry);
    }
  }
}

/** Helper to draw a crisp seamless faceted brass torus ring centered at (cx, cy, cz) with any Euler tilt. */
function brassRing(
  m: MeshComposer,
  r: number,
  thickness: number,
  segs: number,
  colorHex: number,
  cx: number,
  cy: number,
  cz: number,
  tiltX = 0,
  tiltZ = 0,
): void {
  // TorusGeometry defaults to XY plane; rotateX(PI/2) lays it flat in XZ so tiltX/tiltZ incline it seamlessly!
  const g = new TorusGeometry(r, thickness * 0.56, 5, Math.max(12, segs));
  g.rotateX(Math.PI * 0.5);
  m.addGeometry(g, colorHex, { x: cx, y: cy, z: cz, rx: tiltX, rz: tiltZ });
  g.dispose();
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

/** Slowly orbiting gilded brass armillary / astrolabe sphere (`mode: "spinY"`) for `citadelGuild`. */
function buildArmillarySphere(r: number, pivot: readonly [number, number, number]): AnimatedSubPart {
  const m = new MeshComposer();

  // Central brass polar axis rod + radiant golden celestial core sun
  centeredCyl(m, 0.05, 0.06, r * 2.15, 6, PALETTE.brass, 0, 0, 0);
  octa(m, r * 0.30, SUMER.amberBright, 0, 0, 0, 1.0, 1.0, 1.0, 0.4);
  octa(m, 0.15, SUMER.brassBright, 0, r * 1.12, 0, 0.85, 1.4, 0.85);

  // Equatorial gilded ring + two seamless inclined celestial meridian/ecliptic brass rings
  brassRing(m, r, 0.11, 16, SUMER.brassBright, 0, 0, 0, 0, 0);
  brassRing(m, r * 0.88, 0.095, 14, PALETTE.brass, 0, 0, 0, 0.88, 0.28);
  brassRing(m, r * 0.76, 0.09, 14, SUMER.copperRiveted, 0, 0, 0, -0.92, -0.42);

  // 4 cardinal brass astrolabe pointer nodes on equatorial ring
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    octa(m, 0.11, SUMER.amberBright, Math.cos(a) * r, 0, Math.sin(a) * r);
  }

  return {
    geometry: m.build(),
    pivot,
    mode: "spinY",
  };
}

/** Rotating gilded celestial brass-ring halo (`mode: "spinY"`) crowning the Sovereign `apexZiggurat`. */
function buildCelestialHalo(rOuter: number, rInner: number, pivot: readonly [number, number, number]): AnimatedSubPart {
  const m = new MeshComposer();

  // Radiant central golden-amber summit sun beacon + vertical brass spindle
  centeredCyl(m, 0.06, 0.08, 1.65, 6, PALETTE.brass, 0, -0.10, 0);
  octa(m, 0.36, SUMER.amberBright, 0, 0.05, 0, 0.92, 1.38, 0.92, 0.35);
  octa(m, 0.22, SUMER.brassBright, 0, 0.92, 0, 0.8, 1.5, 0.8, 0);

  // Broad horizontal gilded celestial halo ring (echoing the golden summit halo of both concept keyframes!)
  brassRing(m, rOuter, 0.14, 16, SUMER.brassBright, 0, 0.05, 0, 0, 0);
  // Inner tilted brass astrolabe ring
  brassRing(m, rInner, 0.11, 14, SUMER.amberGlass, 0, 0.05, 0, 0.48, 0.20);

  // 6 gleaming golden solar nodes mounted around the outer celestial halo
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    octa(m, 0.14, SUMER.amberBright, Math.cos(a) * rOuter, 0.05, Math.sin(a) * rOuter, 1.0, 1.25, 1.0);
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

  return finalize("citadelExtractor", body, roof, { width: 7.6, depth: 7.4, height: 9.2 }, animated);
}

/**
 * 4. Sunlit Sandstone & Glazed-Lapis Astrolabe Basilica (`×500` Guild Halls — `citadelGuild`).
 * Monumental stepped limestone & dressed-sandstone ziggurat-basilica accented with glazed royal-lapis
 * friezes, grand exterior processional ramp stairs, 4 sunlit buttressed corner bastions topped with
 * emerald garden beds, vertical burnished-brass facade ribs, ribbed domed sanctuary (`roof`), and a
 * slowly orbiting gilded brass armillary/astrolabe sphere (`spinY`)!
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

  // Octagonal Observatory Cupola Pedestal supporting the orbiting Armillary Sphere (y = 7.98..8.66)
  const pedY = domeY + 1.38;
  body.cyl(0.68, 0.76, 0.22, 8, PALETTE.stoneLight, 0, pedY, 0, 0, Math.PI / 8);
  body.cyl(0.46, 0.54, 0.42, 8, SUMER.lapisGlaze, 0, pedY + 0.22, 0, 0, Math.PI / 8);
  body.cyl(0.56, 0.52, 0.12, 8, PALETTE.brass, 0, pedY + 0.62, 0, 0, Math.PI / 8);

  // SLOWLY ORBITING GILDED BRASS ARMILLARY / ASTROLABE SPHERE (`spinY`)
  // Pivot [0, 9.88, 0], radius 1.12 -> top ~11.24 <= 11.4!
  const animated = buildArmillarySphere(1.12, [0, pedY + 1.92, 0]);

  return finalize("citadelGuild", body, roof, { width: 7.8, depth: 7.8, height: 11.4 }, animated);
}

/**
 * 5. Sovereign Sunlit Ziggurat & Hanging Gardens (`×1,000+ Apex` — `apexZiggurat`).
 * The literal 3D centerpiece towering `15.2u` high in sunlit Mediterranean-Mesopotamian travertine!
 * 5-tier stepped dressed-sandstone, warm travertine, and glazed-lapis-frieze ziggurat encircled by
 * lush emerald hanging-garden terraces, monumental central processional ramp stairways,
 * 4 radial arched stone viaduct portals, 4 corner domed shrine pavilions (`roof`), crisp dark
 * recessed colonnaded clerestories, and a rotating gilded celestial brass-ring halo (`spinY`)!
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

  // ROTATING GILDED CELESTIAL BRASS-RING HALO (`spinY`) crowning the Sovereign Summit Shrine!
  // Pivot [0, 13.78, 0], rOuter = 1.62, upper spire tip ~15.02 <= 15.2!
  const animated = buildCelestialHalo(1.62, 1.08, [0, t5Y + 4.34, 0]);

  return finalize("apexZiggurat", body, roof, { width: 9.4, depth: 9.4, height: 15.2 }, animated);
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
export function buildUrbanRowHouses(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // Shared continuous dressed-stone street terrace plinth (6.76 × 2.54 × 0.24) — connects flush shoulder-to-shoulder!
  body.plinth(6.76, 2.54, 0.24, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.24;

  // ---- UNIT A (Left: 2-Story Cream Plaster Townhouse, x = -2.20, w = 2.20, d = 2.06, h = 2.22) ----
  const ax = -2.20;
  const ah = 2.22;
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
  const bh = 2.68;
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
  leanGableRoof(body, roof, 2.18, baseY + bh, 2.24, 0.78, 0, 0, Math.PI * 0.5, SUMER.sandstoneGold, 0.14, 0.10);
  for (const sz of [-1, 1]) {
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
export function buildImperialRowInsula(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  const lapisTrim = 0x1e3b62;
  const sandstoneWall = 0xd8c39d;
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
  for (const wx of [-1.40, -0.70, 0, 0.70, 1.40]) {
    body.box(0.46, 0.50, 2.19, PALETTE.windowDark, wx, s4Y + 0.24, 0);
  }
  for (const mx of [-1.05, -0.35, 0.35, 1.05]) {
    body.box(0.09, 0.56, 2.22, SUMER.brassBright, mx, s4Y + 0.22, 0);
  }
  hippedRoofWithEaves(body, roof, 4.18, s4Y + 0.94, 2.10, 0.74, 0, 0, {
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
export function buildUrbanQuarterBlock(): AssetBundle {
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
    const off = (winAxis === "z" ? w : d) * 0.23;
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
  leanGableRoof(body, roof, 2.46, baseY + 3.08, 2.58, 1.08, 1.02, 3.36, Math.PI * 0.5, SUMER.sandstoneGold, 0.16, 0.10);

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
  addCrispHip(3.48, baseY + 2.86, -0.42, 2.32, 2.24, 1.02);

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
export function buildImperialQuarterBlock(): AssetBundle {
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
  addCornerPalazzo(-3.38, 3.38, 2.96, 2.96, 4.46, PALETTE.plasterCream, "gableZ");
  addCornerPalazzo(3.38, 3.38, 2.96, 2.96, 4.10, blushWall, "terraceHip");
  addCornerPalazzo(-3.38, -3.38, 2.96, 2.96, 4.66, sandstoneWall, "belvedere");
  addCornerPalazzo(3.38, -3.38, 2.96, 2.96, 4.38, PALETTE.plasterWarm, "gableX");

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
  brassRing,
  buildGardenCascade,
  buildGearedFlywheel,
  buildVerticalWindTurbine,
  buildArmillarySphere,
  buildCelestialHalo,
  buildFountainJet,
  buildTwinAcropolisBanners,
  addFoliageTuft,
  sculptedHedgeStrip,
  finalize as finalizeClassicBundle,
};
export type { FaceDir };
