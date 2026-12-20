import { buildBakery, buildWeavery, buildKiln, buildJoinery, buildWinery } from "./kit/workshops-kit";
export { buildBakery, buildWeavery, buildKiln, buildJoinery, buildWinery };
import { buildCivicBasilica, buildImperialExchange } from "./kit/guilds";
import { buildRomanHouse, type ResidenceStyle } from "./kit/residential";
import { buildPeristyleHouse } from "./kit/greathouse";
import { buildRomanBlock, blockLots, type BlockId } from "./kit/blocks";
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

export function buildHouseL1(style: ResidenceStyle = 0) { return buildRomanHouse(1, style); }
export function buildHouseL2(style: ResidenceStyle = 0) { return buildRomanHouse(2, style); }
export function buildHouseL3(style: ResidenceStyle = 0) { return buildRomanHouse(3, style); }
export function buildHouseL4(style: ResidenceStyle = 0) { return buildRomanHouse(4, style); }
export function buildGreatHouse(style: ResidenceStyle = 0) { return buildPeristyleHouse(3, style); }
function buildGuildHallL1(): AssetBundle { return buildCivicBasilica(1); }
function buildGuildHallL2(): AssetBundle { return buildCivicBasilica(2); }
function buildGuildHallL3(): AssetBundle { return buildCivicBasilica(3); }
function buildBakeryL1(): AssetBundle { return buildBakery(1); }
function buildBakeryL2(): AssetBundle { return buildBakery(2); }
function buildBakeryL3(): AssetBundle { return buildBakery(3); }
function buildWeaveryL1(): AssetBundle { return buildWeavery(1); }
function buildWeaveryL2(): AssetBundle { return buildWeavery(2); }
function buildWeaveryL3(): AssetBundle { return buildWeavery(3); }
function buildKilnL1(): AssetBundle { return buildKiln(1); }
function buildKilnL2(): AssetBundle { return buildKiln(2); }
function buildKilnL3(): AssetBundle { return buildKiln(3); }
function buildJoineryL1(): AssetBundle { return buildJoinery(1); }
function buildJoineryL2(): AssetBundle { return buildJoinery(2); }
function buildJoineryL3(): AssetBundle { return buildJoinery(3); }
function buildWineryL1(): AssetBundle { return buildWinery(1); }
function buildWineryL2(): AssetBundle { return buildWinery(2); }
function buildWineryL3(): AssetBundle { return buildWinery(3); }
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

export function buildMegaResidential(style: ResidenceStyle = 0) {
  return buildRomanBlock("megaResidential", style);
}

export { buildMegaWorkshop } from "./kit/workshops-kit";
export { buildMegaExtractor } from "./kit/extractors-kit";

export function buildMegaGuild(): AssetBundle { return buildImperialExchange("megaGuild"); }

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

export function buildCitadelResidential(style: ResidenceStyle = 0) {
  return buildRomanBlock("citadelResidential", style);
}

export { buildCitadelWorkshop } from "./kit/workshops-kit";
export { buildCitadelExtractor } from "./kit/extractors-kit";

export function buildCitadelGuild(): AssetBundle { return buildImperialExchange("citadelGuild"); }
export function buildApexZiggurat(): AssetBundle { return buildImperialExchange("apexZiggurat"); }

export function buildUrbanRowHouses(style: ResidenceStyle = 0) {
  return buildRomanBlock("urbanRowHouses", style);
}

export function buildUrbanMarketArcade(style: ResidenceStyle = 0) {
  return buildRomanBlock("urbanMarketArcade", style);
}

export function buildImperialRowInsula(style: ResidenceStyle = 0) {
  return buildRomanBlock("imperialRowInsula", style);
}

export function buildUrbanQuarterBlock(style: ResidenceStyle = 0) {
  return buildRomanBlock("urbanQuarterBlock", style);
}

export function buildImperialQuarterBlock(style: ResidenceStyle = 0) {
  return buildRomanBlock("imperialQuarterBlock", style);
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

export type { ResidenceStyle };
export const hasResidentialStyles = (id: string) =>
  /^(houseL\d+|greatHouse(?:L\d+)?)$/.test(id) || Object.hasOwn(blockLots, id);

export function buildResidence(id: string, w: number, d: number, h: number, style: ResidenceStyle = 0): AssetBundle {
  const level = Number(id.split("L")[1] ?? 4);
  if (id.startsWith("guildHall")) return buildCivicBasilica(level);
  if (Object.hasOwn(blockLots, id)) return buildRomanBlock(id as BlockId, style);
  if (id.startsWith("greatHouse")) return buildPeristyleHouse(id === "greatHouse" ? 3 : level, style);
  return buildRomanHouse(level, style);
}
