import { BufferGeometry, Float32BufferAttribute } from "three";
import { MeshComposer, PALETTE } from "../builder";
import type { AnimatedSubPart, AssetBundle } from "../types";
import {
  ACCENT,
  SUMER,
  addFoliageTuft,
  archedDoorway,
  buildArmillarySphere,
  buildRooftopPennant,
  cedarPergola,
  centeredBox,
  centeredCyl,
  classicalColumn,
  corbelledChimney,
  cornerQuoins,
  courtyardFountain,
  cypressTree,
  finalizeClassicBundle,
  framedWindow,
  gablePediment,
  hangingGardenRing,
  hippedRoofWithEaves,
  octa,
  openCyl,
  overhangingGableRoof,
  rotXZ,
  sculptedHedgeStrip,
  steppedParapet,
  stripedAwning,
  terracottaAwning,
  terracottaPot,
  timberFramedBox,
  woodenCrate,
  type FaceDir,
} from "../workshops";

export type ClassicResidentialCivicKey =
  | "houseL5"
  | "houseL6"
  | "houseL7"
  | "houseL8"
  | "houseL9"
  | "houseL10"
  | "greatHouseL4"
  | "greatHouseL5"
  | "greatHouseL6"
  | "greatHouseL7"
  | "greatHouseL8"
  | "greatHouseL9"
  | "greatHouseL10"
  | "guildHallL4"
  | "guildHallL5"
  | "guildHallL6"
  | "guildHallL7"
  | "guildHallL8"
  | "guildHallL9"
  | "guildHallL10"
  | "urbanMidriseBlockL6"
  | "urbanMidriseBlockL8"
  | "urbanMidriseBlockL10";

// ================================================================ Shared Artisanal Craft Helpers

/** Cohesive sunlit Mediterranean plaster & stone tints complementing PALETTE / ACCENT / SUMER. */
const TINT = {
  blushPlaster: 0xd9bfa4,
  apricotPlaster: 0xe0c8a4,
  sandstoneWarm: 0xd8c39d,
  travertinePale: 0xd0c4b0,
  bronzeBell: 0x9b7438,
} as const;

function faceYaw(facing: FaceDir): number {
  return facing === "+z" ? 0 : facing === "-z" ? Math.PI : facing === "+x" ? Math.PI * 0.5 : -Math.PI * 0.5;
}

/**
 * Cantilevered wooden Mediterranean balcony with corbelled cedar brackets, corner balusters,
 * handrail, and optional lush terracotta flower box on any cardinal wall face (`+z/-z/+x/-x`).
 * Anchored directly against `wallX`/`wallZ` with zero floating or coplanar clash.
 */
function cantileverBalcony(
  body: MeshComposer,
  x: number,
  y: number,
  z: number,
  w: number,
  facing: FaceDir,
  opts: {
    depth?: number;
    hasFlowers?: boolean;
    blossomColor?: number;
    brassRail?: boolean;
  } = {},
): void {
  const ry = faceYaw(facing);
  const d = opts.depth ?? 0.34;
  const railCol = opts.brassRail ? PALETTE.brass : PALETTE.timberDark;
  const put = (bw: number, bh: number, bd: number, col: number, lx: number, ly: number, lz: number) => {
    const [wx, wz] = rotXZ(x, z, lx, lz, ry);
    body.box(bw, bh, bd, col, wx, y + ly, wz, ry);
  };

  // Floor slab projecting cleanly outward from wall face (+0.01 clearance avoids wall coplanar overlap)
  put(w, 0.085, d, PALETTE.timberDark, 0, 0, d * 0.5 + 0.01);
  // Corbelled diagonal/stepped brackets underneath
  for (const bx of [-w * 0.38, w * 0.38]) {
    put(0.08, 0.15, d * 0.74, PALETTE.timberMid, bx, -0.155, d * 0.38 + 0.01);
  }
  // Corner & center vertical balustrade posts
  const postXs = w >= 1.6 ? [-w * 0.45, 0, w * 0.45] : [-w * 0.44, w * 0.44];
  for (const px of postXs) {
    put(0.065, 0.35, 0.065, PALETTE.timberMid, px, 0.09, d - 0.03);
  }
  // Side end-rails tying cleanly back toward the wall
  for (const sx of [-1, 1]) {
    put(0.06, 0.06, d - 0.02, railCol, sx * (w * 0.45), 0.445, d * 0.5 + 0.01);
  }
  // Front top handrail
  put(w + 0.04, 0.065, 0.075, railCol, 0, 0.44, d - 0.03);

  if (opts.hasFlowers !== false) {
    const alongX = facing === "+z" || facing === "-z";
    const rLong = Math.max(0.08, w * 0.15);
    const rShort = 0.065;
    put(w * 0.64, 0.13, 0.14, PALETTE.terracotta, 0, 0.09, d - 0.12);
    for (const fx of [-w * 0.19, 0, w * 0.19]) {
      const [tx, tz] = rotXZ(x, z, fx, d - 0.12, ry);
      addFoliageTuft(body, alongX ? rLong : rShort, 0.14, alongX ? rShort : rLong, 4, fx === 0 ? 0x4f7744 : 0x3b5e36, tx, y + 0.21, tz, x + fx * 3.1, 0.65);
    }
    const [bx, bz] = rotXZ(x, z, 0, d - 0.12, ry);
    addFoliageTuft(body, alongX ? Math.max(0.06, w * 0.11) : 0.055, 0.09, alongX ? 0.055 : Math.max(0.06, w * 0.11), 4, opts.blossomColor ?? PALETTE.clothCrimson, bx, y + 0.30, bz, x + z, 0.56);
  }
}

/**
 * Recessed shaded classical loggia/arcade bay backed by `PALETTE.windowDark` and framed by
 * fluted `classicalColumn`s + carved limestone lintel cornice on any cardinal face.
 */
function archedLoggiaBay(
  body: MeshComposer,
  x: number,
  y: number,
  z: number,
  spanW: number,
  h: number,
  colCount: number,
  facing: FaceDir,
  opts: {
    colRadius?: number;
    lintelColor?: number;
    brassTrim?: boolean;
    proj?: number;
  } = {},
): void {
  const ry = faceYaw(facing);
  const colR = opts.colRadius ?? 0.095;
  const proj = opts.proj ?? 0.18;
  const lintelH = 0.16;
  const colH = Math.max(0.5, h - lintelH);

  const [bx, bz] = rotXZ(x, z, 0, 0.035, ry);
  body.box(spanW - 0.14, colH - 0.04, 0.07, PALETTE.windowDark, bx, y + 0.03, bz, ry);

  for (let i = 0; i < colCount; i++) {
    const t = colCount > 1 ? i / (colCount - 1) - 0.5 : 0;
    const lx = t * (spanW - colR * 2.4);
    const [cx, cz] = rotXZ(x, z, lx, proj, ry);
    classicalColumn(body, cx, y, cz, colR, colH);
  }

  // Carve a shallow segmental opening between each pair of capitals. The
  // face and the intrados share their curved edge, leaving the backing dark.
  const pitch = (spanW - colR * 2.4) / (colCount - 1);
  const rise = Math.min(colH * 0.32, pitch * 0.4);
  const front = proj + colR * 0.84;
  const stone: number[] = [];
  for (let bay = 0; bay < colCount - 1; bay++) {
    const center = (bay + 1 - colCount / 2) * pitch;
    const edge = (j: number, depth: number) => {
      const a = j * Math.PI / 6;
      return [center - pitch * 0.5 * Math.cos(a), colH - 0.07 - rise * (1 - Math.sin(a)), depth];
    };
    for (let j = 0; j < 6; j++) {
      const a = edge(j, front), b = edge(j + 1, front);
      const c = [b[0]!, colH, front], d = [a[0]!, colH, front];
      const e = edge(j, 0.07), f = edge(j + 1, 0.07);
      stone.push(...a, ...b, ...c, ...a, ...c, ...d, ...a, ...e, ...f, ...a, ...f, ...b);
    }
  }
  const arches = new BufferGeometry();
  arches.setAttribute("position", new Float32BufferAttribute(stone, 3));
  body.addGeometry(arches, opts.lintelColor ?? PALETTE.stoneLight, { x, y, z, ry });
  arches.dispose();

  const [ex, ez] = rotXZ(x, z, 0, proj * 0.62, ry);
  body.box(spanW + 0.16, lintelH, proj * 1.45 + 0.12, opts.lintelColor ?? PALETTE.stoneLight, ex, y + colH, ez, ry);
  if (opts.brassTrim) {
    body.box(spanW + 0.22, 0.06, proj * 1.45 + 0.18, PALETTE.brass, ex, y + colH + lintelH, ez, ry);
  }
}

/**
 * Place a horizontal row of crisp dark recessed Mediterranean windows (`PALETTE.windowDark`)
 * with carved limestone sills, dark cedar lintels & optional shutters along any cardinal facade.
 * Uses lean 3-box shuttered window assembly (~45% fewer tris than 5-box per window, visually identical,
 * with strict depth staggering for zero Z-fighting!).
 */
function windowRow(
  body: MeshComposer,
  cx: number,
  y: number,
  cz: number,
  offsets: readonly number[],
  winW: number,
  winH: number,
  facing: FaceDir,
  opts: {
    shutters?: boolean;
    shutterColor?: number;
    sillColor?: number;
  } = {},
): void {
  const ry = faceYaw(facing);
  const sillCol = opts.sillColor ?? PALETTE.stoneLight;
  const shutCol = opts.shutterColor ?? PALETTE.timberDark;
  const shutW = winW + Math.max(0.18, winW * 0.56);
  const put = (bw: number, bh: number, bd: number, col: number, lx: number, ly: number, lz: number) => {
    const [wx, wz] = rotXZ(cx, cz, lx, lz, ry);
    body.box(bw, bh, bd, col, wx, y + ly, wz, ry);
  };
  for (const off of offsets) {
    if (opts.shutters) {
      // Shutters, glazing and the projecting stone sill use distinct depths.
      put(shutW, winH - 0.02, 0.06, shutCol, off, 0.01, 0.02);
      put(winW, winH, 0.07, PALETTE.windowGlass, off, 0, 0.065);
    } else {
      put(winW, winH, 0.045, PALETTE.windowGlass, off, 0, 0.024);
    }
    put(winW + 0.18, 0.09, 0.18, sillCol, off, -0.09, 0.08);
    put(winW + 0.22, 0.09, 0.16, 0x855033, off, winH, 0.075);
  }
}

/**
 * Sculpted Mediterranean botanical planter hedge bed seated cleanly on a terrace or courtyard floor (zero flat green boxes!).
 */
function terracePlanter(
  body: MeshComposer,
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  hasBlossoms = false,
): void {
  sculptedHedgeStrip(body, x, y, z, w, d, 0.52, {
    curb: true,
    curbColor: PALETTE.stoneLight,
    blossoms: hasBlossoms,
    maxTufts: Math.max(2, Math.min(5, Math.round(Math.max(w, d) / 0.52))),
  });
}

/**
 * Ornate sunlit octagonal belvedere lantern cupola — open classical corner columns around a
 * shadowed interior core (`PALETTE.windowDark`, ZERO daytime glowing yellow!), carved stone
 * cornice, overhanging tiled cap (`roof`), and burnished brass finial.
 */
function sunlitBelvedereCupola(
  body: MeshComposer,
  roof: MeshComposer,
  x: number,
  baseY: number,
  z: number,
  r: number,
  shaftH: number,
  roofH: number,
  opts: {
    domed?: boolean;
    brassTrim?: boolean;
    finialH?: number;
    lapisBase?: boolean;
  } = {},
): number {
  const pedH = 0.22;
  body.cyl(r * 1.08, r * 1.14, pedH, 8, opts.lapisBase ? SUMER.lapisDeep : PALETTE.stoneLight, x, baseY, z, 0, Math.PI / 8);
  const colY = baseY + pedH;
  // Shadowed interior loggia core (dark recess, never bright yellow)
  body.cyl(r * 0.66, r * 0.66, shaftH - 0.04, 8, PALETTE.windowDark, x, colY, z, 0, Math.PI / 8);
  // 8 slender perimeter columns framing open arches
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const cx = x + Math.sin(a) * (r * 0.90);
    const cz = z + Math.cos(a) * (r * 0.90);
    body.box(0.12, shaftH, 0.12, PALETTE.stoneLight, cx, colY, cz, a);
  }
  const cornY = colY + shaftH;
  body.cyl(r * 1.14, r * 1.04, 0.14, 8, opts.brassTrim ? PALETTE.brass : PALETTE.stoneLight, x, cornY, z, 0, Math.PI / 8);

  const capY = cornY + 0.12;
  if (opts.domed) {
    roof.dome(r * 1.16, 8, PALETTE.whiteRoofBase, x, capY, z, roofH / (r * 1.16));
    // 8 subtle curved ribs hugging the cupola dome
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const ribCol = opts.brassTrim ? PALETTE.brass : PALETTE.stoneLight;
      centeredBox(
        body,
        0.075,
        roofH * 0.62,
        0.075,
        ribCol,
        x + Math.sin(a) * (r * 0.96),
        capY + roofH * 0.34,
        z + Math.cos(a) * (r * 0.96),
        -0.46,
        a,
        0,
      );
    }
  } else {
    roof.cone(r * 1.24, roofH, 8, PALETTE.whiteRoofBase, x, capY, z, Math.PI / 8);
  }

  const finY = capY + roofH - 0.04;
  const finH = opts.finialH ?? 0.56;
  body.cyl(0.08, Math.min(0.22, r * 0.34), finH * 0.38, 8, 0x986039, x, finY, z);
  body.cyl(0.04, 0.06, finH * 0.62, 6, PALETTE.brass, x, finY + finH * 0.38, z);
  octa(body, 0.12, SUMER.brassBright, x, finY + finH + 0.06, z, 0.85, 1.35, 0.85);
  return finY + finH + 0.22;
}

/**
 * Ornate burnished-brass astronomical guild clock dial mounted flush onto any cardinal belfry face.
 * Dark bronze-slate clock face + octagonal brass bezel + 4 cardinal hour pips + gilded hands.
 */
function brassClockDial(
  body: MeshComposer,
  x: number,
  cy: number,
  z: number,
  r: number,
  facing: FaceDir,
): void {
  const ry = faceYaw(facing);
  const putBox = (bw: number, bh: number, bd: number, col: number, lx: number, ly: number, lz: number, rz = 0) => {
    const [wx, wz] = rotXZ(x, z, lx, lz, ry);
    centeredBox(body, bw, bh, bd, col, wx, cy + ly, wz, 0, ry, rz);
  };
  const [bx, bz] = rotXZ(x, z, 0, 0.045, ry);
  centeredCyl(body, r, r, 0.07, 8, PALETTE.brass, bx, cy, bz, Math.PI * 0.5, ry, 0);
  const [fx, fz] = rotXZ(x, z, 0, 0.068, ry);
  centeredCyl(body, r * 0.82, r * 0.82, 0.05, 8, SUMER.lapisObsidian, fx, cy, fz, Math.PI * 0.5, ry, 0);
  // 4 cardinal gilded hour pips
  for (const [px, py] of [
    [0, r * 0.64],
    [0, -r * 0.64],
    [r * 0.64, 0],
    [-r * 0.64, 0],
  ]) {
    putBox(0.07, 0.07, 0.05, SUMER.brassBright, px!, py!, 0.088);
  }
  // Minute & hour gilded clock hands
  putBox(0.055, r * 0.58, 0.045, SUMER.brassBright, 0, r * 0.22, 0.095, 0);
  putBox(r * 0.42, 0.055, 0.045, SUMER.brassBright, r * 0.16, 0.04, 0.10, -0.35);
}

/**
 * Cleanly ground-anchored 4-column stone arcade front/side screen wrapping a residential or civic ground floor.
 */
function stoneShopArcade(
  body: MeshComposer,
  x: number,
  baseY: number,
  z: number,
  w: number,
  h: number,
  bays: number,
  facing: FaceDir,
): void {
  const ry = faceYaw(facing);
  const pierCount = bays + 1;
  const pierW = 0.24;
  const span = w - pierW;
  const [bkx, bkz] = rotXZ(x, z, 0, 0.03, ry);
  body.box(w - 0.18, h - 0.22, 0.08, PALETTE.windowDark, bkx, baseY, bkz, ry);
  for (let i = 0; i < pierCount; i++) {
    const lx = -span * 0.5 + (i / (pierCount - 1)) * span;
    const [px, pz] = rotXZ(x, z, lx, 0.14, ry);
    body.box(pierW, h - 0.18, 0.24, PALETTE.stoneLight, px, baseY, pz, ry);
    body.box(pierW + 0.06, 0.10, 0.28, PALETTE.stoneMid, px, baseY + h - 0.24, pz, ry);
  }
  const [lx, lz] = rotXZ(x, z, 0, 0.14, ry);
  body.box(w + 0.08, 0.20, 0.28, PALETTE.stoneLight, lx, baseY + h - 0.18, lz, ry);
}

// ================================================================ 1. HOUSES (L5 → L10)

/**
 * houseL5 — Terraced Mediterranean Insula with Ground Shop Awnings (7.0 × 6.8 × 7.0).
 * Evolves naturally from houseL4's 5.8u atrium villa into a lively 3-story sunlit insula with
 * twin street-level striped shop awnings, timber balconies, a rooftop cedar pergola terrace,
 * and a rear-left square belvedere stair-turret!
 */
function buildHouseL5(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // Stepped dressed-limestone foundation plinth + front entry steps
  body.plinth(6.74, 6.46, 0.34, PALETTE.stoneMid, 0, 0, 0);
  body.box(1.90, 0.16, 0.36, PALETTE.stoneLight, -0.85, 0, 3.22);
  const baseY = 0.34;

  // Main 3-story cream-plaster insula block (x = -0.58, z = -0.68, w = 4.95, d = 3.85, h = 4.35)
  const mainH = 4.35;
  timberFramedBox(body, 4.95, mainH, 3.85, -0.58, baseY, -0.68, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.48,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 2.90,
    quoins: true,
  });
  hippedRoofWithEaves(body, roof, 4.95, baseY + mainH, 3.85, 1.24, -0.58, -0.68, {
    ridgeW: 2.35,
    ridgeD: 0.72,
    overhang: 0.40,
  });

  // Ground street-level shop portals & twin striped Mediterranean awnings (+Z wall at z = 1.245, lowerStone at 1.265)
  archedDoorway(body, -1.80, baseY, 1.265, 0.72, 1.18, "+z", { step: false });
  archedDoorway(body, -0.05, baseY, 1.265, 0.72, 1.18, "+z", { step: false });
  stripedAwning(body, roof, -1.80, baseY + 1.44, 1.72, 1.56, 0.76, baseY, "+z");
  stripedAwning(body, roof, -0.05, baseY + 1.44, 1.72, 1.52, 0.76, baseY, "+z");
  // Merchant counter & terracotta amphorae beneath awnings
  body.box(0.86, 0.42, 0.34, PALETTE.timberMid, -1.02, baseY, 1.58);
  terracottaPot(body, -2.72, baseY, 1.76, 1.05);
  terracottaPot(body, 0.88, baseY, 1.78, 0.92);

  // Story 2 & Story 3 shuttered dark windows + cantilevered front wooden balcony (360° articulation!)
  windowRow(body, -0.58, baseY + 1.88, 1.245, [-1.52, -0.20, 1.10], 0.46, 0.56, "+z", {
    shutters: true,
    shutterColor: ACCENT.shutterGreen,
  });
  windowRow(body, -0.58, baseY + 3.30, 1.245, [-1.52, -0.20, 1.10], 0.46, 0.54, "+z", {
    shutters: true,
    shutterColor: ACCENT.shutterBlue,
  });
  cantileverBalcony(body, -0.78, baseY + 1.66, 1.245, 2.25, "+z", { hasFlowers: true, blossomColor: PALETTE.clothCrimson });

  // Rear (-Z) & West (-X) 360° facades
  archedDoorway(body, -0.58, baseY, -2.625, 0.68, 1.10, "-z", { step: false });
  windowRow(body, -0.58, baseY + 1.88, -2.605, [-1.62, -0.58, 0.58], 0.46, 0.54, "-z", {
    shutters: true,
    shutterColor: ACCENT.shutterGreen,
  });
  windowRow(body, -0.58, baseY + 3.30, -2.605, [-1.62, -0.58, 0.58], 0.46, 0.52, "-z", {
    shutters: true,
    shutterColor: ACCENT.shutterBlue,
  });
  windowRow(body, -3.055, baseY + 1.88, -0.68, [-1.05, 0.42], 0.46, 0.54, "-x", { shutters: true });
  windowRow(body, -3.055, baseY + 3.30, -0.68, [-1.05, 0.42], 0.46, 0.52, "-x", { shutters: true });

  // Projecting East 2-Story Terrace Wing (x = 1.98, z = 0.68, w = 2.25, d = 3.65, h = 2.86)
  // Topped with a sunlit cedar pergola garden roof terrace!
  const wingH = 2.86;
  timberFramedBox(body, 2.25, wingH, 3.65, 1.98, baseY, 0.68, {
    wallColor: PALETTE.plasterWarm,
    lowerStoneH: 1.38,
    lowerColor: PALETTE.stoneMid,
    quoins: true,
  });
  // Low stone terrace parapet + Sumerian stepped parapet crest on front (+Z)
  const terY = baseY + wingH;
  body.box(2.26, 0.34, 0.16, PALETTE.stoneLight, 1.98, terY, 2.42);
  body.box(0.16, 0.34, 3.40, PALETTE.stoneLight, 3.02, terY, 0.68);
  steppedParapet(body, 1.98, terY + 0.34, 2.42, 1.36, 0.16, "x", PALETTE.plasterWarm, PALETTE.stoneLight);
  cedarPergola(body, 2.02, terY, 0.85, 1.62, 2.25, 1.18, true);
  terracottaPot(body, 1.32, terY, 2.06, 0.88);
  // East wing windows & front shop doorway
  archedDoorway(body, 1.98, baseY, 2.525, 0.66, 1.08, "+z", { step: false });
  terracottaAwning(body, 1.98, baseY + 1.32, 2.74, 1.24, 0.42, "+z");
  framedWindow(body, 1.98, baseY + 1.82, 2.505, 0.52, 0.56, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  windowRow(body, 3.105, baseY + 1.82, 0.68, [-0.95, 0.75], 0.46, 0.54, "+x", {
    shutters: true,
    shutterColor: ACCENT.shutterGreen,
  });
  windowRow(body, 3.125, baseY + 0.52, 0.68, [-0.95, 0.75], 0.44, 0.46, "+x");

  // Rear-left Belvedere Stair-Turret rising gracefully to ~6.90 <= 7.0!
  const tx = -2.18;
  const tz = -1.72;
  const turretH = 5.20;
  timberFramedBox(body, 1.72, turretH, 1.72, tx, baseY, tz, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.50,
    lowerColor: PALETTE.stoneMid,
    midBeamY: 4.10,
    quoins: true,
  });
  for (const f of ["+z", "-z", "+x", "-x"] as const) {
    const wx = f === "+x" ? tx + 0.86 : f === "-x" ? tx - 0.86 : tx;
    const wz = f === "+z" ? tz + 0.86 : f === "-z" ? tz - 0.86 : tz;
    framedWindow(body, wx, baseY + 4.38, wz, 0.46, 0.56, f, { sillColor: PALETTE.stoneLight });
  }
  hippedRoofWithEaves(body, roof, 1.72, baseY + turretH, 1.72, 1.00, tx, tz, {
    ridgeW: 0.22,
    ridgeD: 0.22,
    overhang: 0.34,
  });
  octa(body, 0.11, PALETTE.brass, tx, baseY + turretH + 1.14, tz, 0.85, 1.35, 0.85);

  // Twin corbelled brick chimneys + cozy front courtyard cypress & dwarf garden wall
  corbelledChimney(body, 1.24, baseY + 4.10, -1.62, 0.36, 1.65, PALETTE.brickDark);
  corbelledChimney(body, -0.45, baseY + 4.15, -2.02, 0.32, 1.55, PALETTE.brickWarm);

  body.box(1.64, 0.54, 0.20, PALETTE.stoneMid, -2.42, baseY, 2.86);
  body.box(1.70, 0.08, 0.26, PALETTE.stoneLight, -2.42, baseY + 0.54, 2.86);
  cypressTree(body, -2.62, baseY, 2.26, 2.05, true);
  cypressTree(body, 0.42, baseY, 2.62, 1.75, true);

  return finalizeClassicBundle("houseL5", body, roof, { width: 7.0, depth: 6.8, height: 7.0 });
}

/**
 * houseL6 — U-Shaped Courtyard Apartment House (7.2 × 7.0 × 8.6).
 * Sunlit 4-story rear apartment wing + twin 3-story flanking U-wings embracing a paved peristyle
 * courtyard with turquoise reflecting fountain, cypresses, wooden balconies & upper pergola terrace!
 */
function buildHouseL6(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // Dressed limestone foundation terrace + recessed courtyard paving
  body.plinth(6.94, 6.72, 0.36, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.36;
  body.box(2.96, 0.06, 3.12, PALETTE.stoneLight, 0, baseY, 1.22);
  courtyardFountain(body, 0, baseY + 0.06, 1.18, 1.14);

  // Rear 4-Story Main Cream-Plaster Apartment Block (w = 6.24, d = 2.48, h = 6.14, z = -1.78)
  const mainH = 6.14;
  timberFramedBox(body, 6.24, mainH, 2.48, 0, baseY, -1.78, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.52,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 3.06,
    quoins: true,
  });
  // Second timber belt course separating Story 3 and Story 4
  body.box(6.34, 0.09, 2.58, PALETTE.timberDark, 0, baseY + 4.58, -1.78);
  hippedRoofWithEaves(body, roof, 6.24, baseY + mainH, 2.48, 1.48, 0, -1.78, {
    ridgeW: 3.65,
    ridgeD: 0.34,
    overhang: 0.44,
  });
  // Central gabled penthouse dormer crowning the main apartment front face (apex ~8.48 <= 8.6)
  body.box(2.10, 1.06, 1.38, PALETTE.plasterCream, 0, baseY + mainH - 0.14, -1.06);
  framedWindow(body, -0.44, baseY + mainH + 0.14, -0.37, 0.40, 0.52, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  framedWindow(body, 0.44, baseY + mainH + 0.14, -0.37, 0.40, 0.52, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  overhangingGableRoof(body, roof, 1.48, baseY + mainH + 0.90, 2.12, 0.88, 0, -1.06, Math.PI * 0.5, {
    wallColor: PALETTE.plasterCream,
    eaveOver: 0.18,
    gableOver: 0.14,
  });

  // Main rear block front (+Z courtyard face), rear (-Z), and side windows + courtyard balcony
  archedDoorway(body, 0, baseY, -0.52, 0.88, 1.24, "+z", { step: false });
  for (const wy of [1.94, 3.48, 5.02]) {
    windowRow(body, 0, baseY + wy, -0.54, [-1.15, 0, 1.15], 0.46, 0.56, "+z", {
      shutters: true,
      shutterColor: wy > 4 ? ACCENT.shutterBlue : ACCENT.shutterGreen,
    });
    windowRow(body, 0, baseY + wy, -3.02, [-2.15, -0.72, 0.72, 2.15], 0.46, 0.56, "-z", {
      shutters: true,
      shutterColor: ACCENT.shutterGreen,
    });
  }
  cantileverBalcony(body, 0, baseY + 3.24, -0.54, 2.70, "+z", { hasFlowers: true, blossomColor: PALETTE.clothOchre });
  // Ground rear doorway + flank windows on upper levels
  archedDoorway(body, 0, baseY, -3.04, 0.78, 1.14, "-z", { step: false });
  for (const sx of [-1, 1]) {
    for (const wy of [3.48, 5.02]) {
      framedWindow(body, sx * 3.12, baseY + wy, -1.78, 0.48, 0.54, sx > 0 ? "+x" : "-x", { shutters: true });
    }
  }

  // Left (-X) 3-Story Courtyard Wing with Overhanging Pitched Gable Roof (w = 1.66, d = 3.22, h = 4.42)
  const lwX = -2.29;
  const lwZ = 1.04;
  const lwH = 4.42;
  timberFramedBox(body, 1.66, lwH, 3.22, lwX, baseY, lwZ, {
    wallColor: PALETTE.plasterWarm,
    lowerStoneH: 1.48,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 2.94,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 3.22, baseY + lwH, 1.66, 1.06, lwX, lwZ, Math.PI * 0.5, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.22,
    gableOver: 0.16,
  });
  // Inner courtyard colonnade along left wing
  for (const cz of [0.06, 1.04, 2.02]) {
    classicalColumn(body, -1.32, baseY, cz, 0.085, 1.46);
  }
  body.box(0.24, 0.14, 2.86, PALETTE.stoneLight, -1.32, baseY + 1.46, 1.04);
  framedWindow(body, lwX, baseY + 1.88, 2.65, 0.48, 0.56, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  framedWindow(body, lwX, baseY + 3.36, 2.65, 0.48, 0.54, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  windowRow(body, -3.12, baseY + 1.88, lwZ, [-0.72, 0.72], 0.46, 0.54, "-x", { shutters: true });
  windowRow(body, -3.12, baseY + 3.36, lwZ, [-0.72, 0.72], 0.46, 0.52, "-x", { shutters: true });
  cantileverBalcony(body, lwX, baseY + 1.68, 2.65, 1.24, "+z", { hasFlowers: true });

  // Right (+X) 2.5-Story Sunlit Terrace Wing topped with Cedar Pergola & Shaded Loggia (w = 1.66, d = 3.22, h = 3.52)
  const rwX = 2.29;
  const rwZ = 1.04;
  const rwH = 3.52;
  timberFramedBox(body, 1.66, rwH, 3.22, rwX, baseY, rwZ, {
    wallColor: TINT.apricotPlaster,
    lowerStoneH: 1.48,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 2.82,
    quoins: true,
  });
  for (const cz of [0.06, 1.04, 2.02]) {
    classicalColumn(body, 1.32, baseY, cz, 0.085, 1.46);
  }
  body.box(0.24, 0.14, 2.86, PALETTE.stoneLight, 1.32, baseY + 1.46, 1.04);
  framedWindow(body, rwX, baseY + 1.94, 2.65, 0.50, 0.56, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
  windowRow(body, 3.12, baseY + 1.94, rwZ, [-0.72, 0.72], 0.46, 0.54, "+x", { shutters: true });
  // Sunlit rooftop pergola terrace + terracotta parapet on right wing
  const rwTerY = baseY + rwH;
  body.box(1.66, 0.34, 0.16, PALETTE.stoneLight, rwX, rwTerY, 2.56);
  body.box(0.16, 0.34, 3.04, PALETTE.stoneLight, 3.04, rwTerY, rwZ);
  cedarPergola(body, rwX, rwTerY, 1.10, 1.28, 2.24, 1.12, true);

  // Front courtyard stone gateway wall, stepped Sumerian crest, flanking striped shop awning & twin cypresses
  for (const sx of [-1, 1]) {
    body.box(1.96, 0.68, 0.22, PALETTE.stoneMid, sx * 1.96, baseY, 3.04);
    body.box(2.04, 0.09, 0.28, PALETTE.stoneLight, sx * 1.96, baseY + 0.68, 3.04);
    body.box(0.36, 1.04, 0.36, PALETTE.stoneLight, sx * 0.90, baseY, 3.04);
    octa(body, 0.11, PALETTE.terracotta, sx * 0.90, baseY + 1.14, 3.04);
  }
  body.box(1.96, 0.18, 0.38, PALETTE.stoneLight, 0, baseY + 1.00, 3.04);
  steppedParapet(body, 0, baseY + 1.18, 3.04, 1.72, 0.22, "x", PALETTE.plasterWarm, PALETTE.stoneLight);
  body.box(1.88, 0.14, 0.34, PALETTE.stoneLight, 0, 0, 3.26);

  cypressTree(body, -0.92, baseY, 2.24, 1.95, true);
  cypressTree(body, 0.92, baseY, 2.24, 1.95, true);
  corbelledChimney(body, -2.28, baseY + mainH - 0.10, -2.35, 0.38, 1.75, PALETTE.brickDark);
  corbelledChimney(body, 2.18, baseY + mainH - 0.10, -2.35, 0.36, 1.62, PALETTE.brickWarm);

  return finalizeClassicBundle("houseL6", body, roof, { width: 7.2, depth: 7.0, height: 8.6 });
}

/**
 * houseL7 — Hanging-Balcony Mid-Rise Residence (7.3 × 7.2 × 10.4).
 * Warm 5-story Mediterranean terraced apartment house with wrap-around ground colonnade shops,
 * tiered cantilevered wooden hanging balconies dripping with greenery, an offset gabled east wing,
 * mid-level sunlit pergola terrace, and a crown belvedere pavilion!
 */
function buildHouseL7(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // Two-stepped travertine plinth + front threshold steps
  body.box(7.06, 0.22, 6.94, PALETTE.stoneDark, 0, 0, 0);
  body.box(6.78, 0.18, 6.66, PALETTE.stoneLight, 0, 0.22, 0);
  body.box(2.25, 0.18, 0.38, PALETTE.stoneLight, -0.35, 0, 3.38);
  const baseY = 0.40;

  // Stories 1–3 Lower Residential Podium (w = 6.04, d = 5.56, h = 4.65, z = -0.14)
  const podH = 4.65;
  timberFramedBox(body, 6.04, podH, 5.56, 0, baseY, -0.14, {
    wallColor: PALETTE.plasterWarm,
    lowerStoneH: 1.56,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 3.12,
    quoins: true,
  });
  // Ground front arched shop colonnade + twin striped awnings + wooden bench & amphorae
  stoneShopArcade(body, 0, baseY, 2.66, 5.10, 1.54, 4, "+z");
  stripedAwning(body, roof, -1.65, baseY + 1.48, 3.08, 1.54, 0.62, baseY, "+z");
  stripedAwning(body, roof, 1.65, baseY + 1.48, 3.08, 1.54, 0.62, baseY, "+z");
  terracottaPot(body, -0.62, baseY, 2.98, 1.05);
  terracottaPot(body, 0.62, baseY, 2.98, 1.05);
  archedDoorway(body, 0, baseY, -2.94, 0.86, 1.24, "-z", { step: false });

  // Tiered cantilevered hanging balconies with lush flower boxes on Stories 2 & 3 (360°!)
  cantileverBalcony(body, -1.55, baseY + 1.68, 2.64, 2.10, "+z", { hasFlowers: true, blossomColor: PALETTE.clothCrimson });
  cantileverBalcony(body, 1.55, baseY + 1.68, 2.64, 2.10, "+z", { hasFlowers: true, blossomColor: PALETTE.clothOchre });
  cantileverBalcony(body, 0, baseY + 3.22, 2.64, 2.85, "+z", { hasFlowers: true, brassRail: true });
  cantileverBalcony(body, 3.02, baseY + 1.68, -0.14, 2.25, "+x", { hasFlowers: true, blossomColor: PALETTE.clothCrimson });
  cantileverBalcony(body, -3.02, baseY + 3.22, -0.14, 2.25, "-x", { hasFlowers: true, blossomColor: PALETTE.clothOchre });

  // 360° dark shuttered windows across Stories 2–3
  for (const wy of [1.96, 3.50]) {
    windowRow(body, 0, baseY + wy, 2.64, [-2.02, -0.68, 0.68, 2.02], 0.46, 0.56, "+z", {
      shutters: true,
      shutterColor: wy > 3 ? ACCENT.shutterBlue : ACCENT.shutterGreen,
    });
    windowRow(body, 0, baseY + wy, -2.92, [-2.02, -0.68, 0.68, 2.02], 0.46, 0.56, "-z", {
      shutters: true,
      shutterColor: ACCENT.shutterGreen,
    });
    windowRow(body, 3.02, baseY + wy, -0.14, [-1.52, 0, 1.52], 0.46, 0.54, "+x", { shutters: true });
    windowRow(body, -3.02, baseY + wy, -0.14, [-1.52, 0, 1.52], 0.46, 0.54, "-x", { shutters: true });
  }

  // Mid-level sunlit L-shaped garden deck along the front & west setback (`y = baseY + podH`)
  const t2Y = baseY + podH;
  body.box(6.14, 0.14, 5.66, PALETTE.stoneLight, 0, t2Y - 0.04, -0.14);
  body.box(6.02, 0.34, 0.18, PALETTE.stoneLight, 0, t2Y + 0.10, 2.52);
  terracePlanter(body, -1.78, t2Y + 0.10, 2.10, 1.82, 0.52, true);
  cypressTree(body, 2.48, t2Y + 0.10, 2.08, 1.85, true);
  cedarPergola(body, -1.72, t2Y + 0.10, 1.15, 1.82, 1.48, 1.18, true);

  // Stories 4–5 Stepped Dual-Wing Upper Residence (`y = 5.05..7.55`, apex cupola ~10.30 <= 10.4!)
  // Main Rear-West Cream-Plaster Hall (w = 4.46, d = 3.55, h = 2.66, x = -0.52, z = -0.96)
  const upH = 2.66;
  timberFramedBox(body, 4.46, upH, 3.55, -0.52, t2Y + 0.08, -0.96, {
    wallColor: PALETTE.plasterCream,
    midBeamY: 1.34,
    quoins: true,
  });
  body.box(4.60, 0.08, 3.68, PALETTE.brass, -0.52, t2Y + 0.08 + upH - 0.06, -0.96);
  hippedRoofWithEaves(body, roof, 4.46, t2Y + 0.08 + upH, 3.55, 1.14, -0.52, -0.96, {
    ridgeW: 2.15,
    ridgeD: 0.96,
    overhang: 0.42,
    corniceColor: PALETTE.stoneLight,
  });
  for (const wy of [0.34, 1.62]) {
    windowRow(body, -0.52, t2Y + 0.08 + wy, 0.815, [-1.34, 0, 1.34], 0.46, 0.50, "+z", {
      shutters: true,
      shutterColor: ACCENT.shutterBlue,
    });
    windowRow(body, -0.52, t2Y + 0.08 + wy, -2.735, [-1.34, 0, 1.34], 0.46, 0.50, "-z", {
      shutters: true,
      shutterColor: ACCENT.shutterGreen,
    });
    windowRow(body, -2.75, t2Y + 0.08 + wy, -0.96, [-0.88, 0.88], 0.44, 0.48, "-x", { shutters: true });
  }
  cantileverBalcony(body, -0.52, t2Y + 1.42, 0.815, 2.35, "+z", { hasFlowers: true, brassRail: true });

  // Offset East Cross-Gabled Sunlit Ochre Wing (w = 1.98, d = 3.05, h = 2.24, x = 1.82, z = 0.06)
  const ewH = 2.24;
  timberFramedBox(body, 1.98, ewH, 3.05, 1.82, t2Y + 0.08, 0.06, {
    wallColor: SUMER.sandstoneGold,
    midBeamY: 1.12,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 3.05, t2Y + 0.08 + ewH, 1.98, 0.92, 1.82, 0.06, Math.PI * 0.5, {
    wallColor: SUMER.sandstoneGold,
    eaveOver: 0.22,
    gableOver: 0.16,
  });
  framedWindow(body, 1.82, t2Y + 0.46, 1.585, 0.48, 0.50, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
  framedWindow(body, 1.82, t2Y + 1.48, 1.585, 0.48, 0.48, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
  windowRow(body, 2.81, t2Y + 1.36, 0.06, [-0.72, 0.72], 0.44, 0.48, "+x", { shutters: true });

  // Crown Sunlit Belvedere Stair-Lantern Pavilion atop main hall (peak ~10.30 <= 10.4!)
  const cupBaseY = t2Y + 0.08 + upH + 0.62;
  body.box(1.92, 0.38, 1.92, PALETTE.plasterCream, -0.52, cupBaseY - 0.34, -0.96);
  sunlitBelvedereCupola(body, roof, -0.52, cupBaseY, -0.96, 0.88, 0.64, 0.58, {
    domed: false,
    brassTrim: true,
    finialH: 0.30,
  });

  // Twin tall brick chimneys anchoring the silhouette
  corbelledChimney(body, -2.18, t2Y + upH - 0.10, -2.18, 0.38, 1.65, PALETTE.brickDark);
  corbelledChimney(body, 1.18, t2Y + upH - 0.10, -2.18, 0.36, 1.55, PALETTE.brickWarm);

  return finalizeClassicBundle("houseL7", body, roof, { width: 7.3, depth: 7.2, height: 10.4 });
}

/**
 * houseL8 — Grand Bologna/Babylon Stepped Arcade Residence (7.4 × 7.3 × 12.2).
 * Celebrated wrap-around arched ground street porticos, rich terracotta-blush & sandstone-gold
 * stories, stepped hanging-garden roof terraces, and an unmistakable Bologna-style residential
 * belvedere tower with arched 4-sided loggias & overhanging hipped roof!
 */
function buildHouseL8(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // Two-tier dressed travertine street podium
  body.box(7.18, 0.24, 7.08, PALETTE.stoneDark, 0, 0, 0);
  body.box(6.92, 0.20, 6.82, PALETTE.stoneLight, 0, 0.24, 0);
  const baseY = 0.44;

  // Story 1: Wrap-around Bologna-style Classical Portico Base (6.36 × 1.72 × 6.12)
  const arcH = 1.72;
  body.box(6.02, arcH, 5.76, PALETTE.stoneLight, 0, baseY, 0);
  archedLoggiaBay(body, 0, baseY, 2.88, 5.56, arcH, 5, "+z", { colRadius: 0.105, proj: 0.22 });
  archedLoggiaBay(body, 3.01, baseY, 0, 5.10, arcH, 5, "+x", { colRadius: 0.10, proj: 0.20 });
  archedLoggiaBay(body, -3.01, baseY, 0, 5.10, arcH, 5, "-x", { colRadius: 0.10, proj: 0.20 });
  archedDoorway(body, 0, baseY, -2.88, 0.92, 1.32, "-z", { step: false });
  // Striped Mediterranean café awnings & terracotta pots outside ground arcade
  stripedAwning(body, roof, -1.62, baseY + 1.48, 3.30, 1.72, 0.56, baseY, "+z");
  stripedAwning(body, roof, 1.62, baseY + 1.48, 3.30, 1.72, 0.56, baseY, "+z");
  terracottaPot(body, -0.58, baseY, 3.24, 1.05);
  terracottaPot(body, 0.58, baseY, 3.24, 1.05);

  // Stories 2–3: Terracotta-Blush & Sandstone Noble Arcade Residence (y = 2.16..5.48)
  const s2Y = baseY + arcH;
  const s2H = 3.32;
  timberFramedBox(body, 6.20, s2H, 5.86, 0, s2Y, 0, {
    wallColor: TINT.blushPlaster,
    midBeamY: 1.66,
    quoins: true,
  });
  body.box(6.34, 0.10, 6.00, PALETTE.stoneLight, 0, s2Y + s2H - 0.04, 0);
  body.box(6.38, 0.07, 6.04, PALETTE.brass, 0, s2Y + s2H + 0.06, 0);

  // Mid-level recessed arched loggia gallery on +Z Story 2 + wooden balconies + 360° dark shuttered windows
  archedLoggiaBay(body, 0, s2Y + 0.14, 2.93, 2.48, 1.44, 4, "+z", { colRadius: 0.075, proj: 0.14 });
  cantileverBalcony(body, -2.08, s2Y + 0.26, 2.93, 1.36, "+z", { hasFlowers: true, blossomColor: PALETTE.clothOchre });
  cantileverBalcony(body, 2.08, s2Y + 0.26, 2.93, 1.36, "+z", { hasFlowers: true, blossomColor: PALETTE.clothCrimson });
  windowRow(body, 0, s2Y + 0.44, 2.93, [-2.08, 2.08], 0.48, 0.58, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
  windowRow(body, 0, s2Y + 2.02, 2.93, [-2.12, -0.72, 0.72, 2.12], 0.48, 0.58, "+z", {
    shutters: true,
    shutterColor: ACCENT.shutterBlue,
  });
  for (const wy of [0.44, 2.02]) {
    windowRow(body, 0, s2Y + wy, -2.93, [-2.05, -0.68, 0.68, 2.05], 0.48, 0.56, "-z", {
      shutters: true,
      shutterColor: ACCENT.shutterGreen,
    });
    windowRow(body, 3.10, s2Y + wy, 0, [-1.72, 0, 1.72], 0.48, 0.56, "+x", { shutters: true });
    windowRow(body, -3.10, s2Y + wy, 0, [-1.72, 0, 1.72], 0.48, 0.56, "-x", { shutters: true });
  }

  // Stories 4–5: Asymmetrically Stepped Sunlit Cream-Plaster Wings + SE Garden Terrace (`y = 5.61..8.91`)
  const s4Y = s2Y + s2H + 0.13;
  // South-East sunlit roof garden deck with pergola, emerald planter & cypress!
  body.box(6.16, 0.34, 0.18, PALETTE.stoneLight, 0, s4Y, 2.82);
  body.box(0.18, 0.34, 5.56, PALETTE.stoneLight, 3.00, s4Y, 0);
  cedarPergola(body, 1.82, s4Y, 1.56, 1.86, 1.72, 1.18, true);
  cypressTree(body, -2.42, s4Y, 2.24, 1.95, true);
  terracePlanter(body, -0.65, s4Y, 2.40, 2.15, 0.46, true);

  // Main North-West 2-story stepped block (w = 4.92, d = 4.24, h = 3.26, x = -0.44, z = -0.66)
  const s4H = 3.26;
  timberFramedBox(body, 4.92, s4H, 4.24, -0.44, s4Y, -0.66, {
    wallColor: PALETTE.plasterCream,
    midBeamY: 1.62,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 4.92, s4Y + s4H, 4.24, 1.34, -0.44, -0.66, 0, {
    wallColor: PALETTE.plasterCream,
    eaveOver: 0.26,
    gableOver: 0.20,
  });
  for (const wy of [0.42, 1.98]) {
    windowRow(body, -0.44, s4Y + wy, 1.46, [-1.52, -0.22, 1.08], 0.46, 0.56, "+z", {
      shutters: true,
      shutterColor: ACCENT.shutterGreen,
    });
    windowRow(body, -0.44, s4Y + wy, -2.78, [-1.52, -0.22, 1.08], 0.46, 0.56, "-z", {
      shutters: true,
      shutterColor: ACCENT.shutterBlue,
    });
    windowRow(body, -2.90, s4Y + wy, -0.66, [-1.05, 0.85], 0.46, 0.54, "-x", { shutters: true });
    windowRow(body, 2.02, s4Y + wy, -0.66, [-1.05, 0.85], 0.46, 0.54, "+x", { shutters: true });
  }
  cantileverBalcony(body, -0.44, s4Y + 1.68, 1.46, 2.42, "+z", { hasFlowers: true, brassRail: true });

  // Story 6–7 Crown: Bologna-Style Residential Belvedere Tower rising cleanly from NW ridge (`y = 8.65..12.10 <= 12.2!`)
  const twX = -0.92;
  const twZ = -0.82;
  const twY = s4Y + s4H - 0.24;
  const twH = 1.96;
  timberFramedBox(body, 2.66, twH, 2.48, twX, twY, twZ, {
    wallColor: SUMER.sandstoneGold,
    timberColor: PALETTE.stoneLight,
    quoins: true,
  });
  // Open 4-sided arched loggia openings near top of tower (dark shaded interior + limestone columns!)
  archedLoggiaBay(body, twX, twY + 0.58, twZ + 1.24, 2.04, 1.22, 3, "+z", { colRadius: 0.08, proj: 0.12, brassTrim: true });
  archedLoggiaBay(body, twX, twY + 0.58, twZ - 1.24, 2.04, 1.22, 3, "-z", { colRadius: 0.08, proj: 0.12 });
  archedLoggiaBay(body, twX + 1.33, twY + 0.58, twZ, 1.88, 1.22, 3, "+x", { colRadius: 0.08, proj: 0.12 });
  archedLoggiaBay(body, twX - 1.33, twY + 0.58, twZ, 1.88, 1.22, 3, "-x", { colRadius: 0.08, proj: 0.12 });

  hippedRoofWithEaves(body, roof, 2.66, twY + twH, 2.48, 0.96, twX, twZ, {
    ridgeW: 0.72,
    ridgeD: 0.54,
    overhang: 0.44,
    corniceColor: PALETTE.stoneLight,
    ridgeColor: PALETTE.brass,
  });
  body.cyl(0.035, 0.055, 0.28, 6, PALETTE.brass, twX, twY + twH + 1.00, twZ);
  octa(body, 0.11, SUMER.brassBright, twX, twY + twH + 1.32, twZ, 0.85, 1.35, 0.85);

  // Twin tall weathered-brick chimneys flanking the gable
  corbelledChimney(body, 1.48, s4Y + s4H + 0.18, -1.85, 0.38, 1.92, PALETTE.brickDark);
  corbelledChimney(body, -2.32, s4Y + s4H + 0.18, 0.42, 0.36, 1.72, PALETTE.brickWarm);

  return finalizeClassicBundle("houseL8", body, roof, { width: 7.4, depth: 7.3, height: 12.2 });
}

/**
 * houseL9 — Sumer-Terrace Residence with Subtle Lapis Wainscoting & Cypress Decks (7.5 × 7.4 × 14.0).
 * Warm sunlit sandstone & cream-plaster stepped 7-story Mediterranean-Mesopotamian terrace house
 * enriched with tasteful deep-royal-lapis wainscoting bands, lush cypress garden decks, a cross-gabled
 * west apartment wing, and a graceful open-columned sunlit rooftop belvedere!
 */
function buildHouseL9(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // Two-stepped limestone podium + ceremonial entry steps + cypress terrace planters
  body.box(7.28, 0.24, 7.18, PALETTE.stoneDark, 0, 0, 0);
  body.box(7.02, 0.22, 6.92, PALETTE.stoneLight, 0, 0.24, 0);
  body.box(2.60, 0.20, 0.40, PALETTE.stoneLight, 0, 0, 3.46);
  const baseY = 0.46;

  // ---- DECK 1 (Stories 1–3, y = 0.46..5.66): Warm Sandstone Base + Subtle Royal Lapis Wainscoting ----
  const d1H = 5.20;
  timberFramedBox(body, 6.32, d1H, 5.96, 0, baseY, -0.08, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.66,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 3.44,
    quoins: true,
  });
  // Subtle royal-lapis glazed brick wainscoting band + brass fillet above ground story (Mesopotamian craft DNA!)
  body.box(6.42, 0.34, 6.06, SUMER.lapisDeep, 0, baseY + 1.56, -0.08);
  body.box(6.48, 0.08, 6.12, PALETTE.brass, 0, baseY + 1.90, -0.08);
  body.box(6.42, 0.22, 6.06, SUMER.lapisGlaze, 0, baseY + d1H - 0.22, -0.08);
  body.box(6.48, 0.09, 6.12, PALETTE.stoneLight, 0, baseY + d1H, -0.08);

  // Grand ground arched entrance + flanking colonnaded shop arcades & striped awnings
  archedDoorway(body, 0, baseY, 2.92, 1.06, 1.48, "+z", { doorColor: ACCENT.bronzeDoor, step: false });
  stoneShopArcade(body, -2.02, baseY, 2.92, 2.02, 1.52, 2, "+z");
  stoneShopArcade(body, 2.02, baseY, 2.92, 2.02, 1.52, 2, "+z");
  stripedAwning(body, roof, -2.02, baseY + 1.48, 3.34, 1.72, 0.56, baseY, "+z");
  stripedAwning(body, roof, 2.02, baseY + 1.48, 3.34, 1.72, 0.56, baseY, "+z");
  archedDoorway(body, 0, baseY, -3.08, 0.90, 1.30, "-z", { step: false });

  // Stories 2–3 shuttered dark windows + cantilevered balconies on all 4 facades
  for (const wy of [2.16, 3.82]) {
    windowRow(body, 0, baseY + wy, 2.90, [-2.18, -0.78, 0.78, 2.18], 0.48, 0.58, "+z", {
      shutters: true,
      shutterColor: wy > 3 ? ACCENT.shutterBlue : ACCENT.shutterGreen,
    });
    windowRow(body, 0, baseY + wy, -3.06, [-2.18, -0.78, 0.78, 2.18], 0.48, 0.58, "-z", {
      shutters: true,
      shutterColor: ACCENT.shutterGreen,
    });
    windowRow(body, 3.16, baseY + wy, -0.08, [-1.80, 0, 1.80], 0.46, 0.56, "+x", { shutters: true });
    windowRow(body, -3.16, baseY + wy, -0.08, [-1.80, 0, 1.80], 0.46, 0.56, "-x", { shutters: true });
  }
  cantileverBalcony(body, 0, baseY + 3.56, 2.90, 2.60, "+z", { hasFlowers: true, brassRail: true });
  cantileverBalcony(body, 3.16, baseY + 2.04, -0.08, 2.10, "+x", { hasFlowers: true, blossomColor: PALETTE.clothOchre });

  // ---- DECK 2 (Stories 4–5, y = 5.75..9.25): Sunlit Cypress Hanging-Garden Terrace & Stepped Wings ----
  const d2Y = baseY + d1H + 0.09;
  hangingGardenRing(body, 0, d2Y, -0.08, 6.26, 5.90, 0.42, 0.34);
  for (const sx of [-2.68, 2.68]) {
    cypressTree(body, sx, d2Y, 2.46, 1.92, false);
    cypressTree(body, sx, d2Y, -2.54, 1.82, false);
  }
  cedarPergola(body, 0.92, d2Y, 2.05, 1.95, 1.18, 1.15, true);

  // Recessed warm-sandstone mid-tier residence (w = 4.96, d = 4.42, h = 3.10, z = -0.32)
  const d2H = 3.10;
  timberFramedBox(body, 4.96, d2H, 4.42, 0, d2Y, -0.32, {
    wallColor: TINT.sandstoneWarm,
    midBeamY: 1.54,
    quoins: true,
  });
  body.box(5.06, 0.18, 4.52, SUMER.lapisDeep, 0, d2Y + d2H - 0.18, -0.32);
  body.box(5.14, 0.09, 4.60, PALETTE.brass, 0, d2Y + d2H, -0.32);

  // Projecting cross-gabled west apartment bay breaking up the massing organically
  timberFramedBox(body, 1.62, 2.52, 2.65, -1.96, d2Y, 0.72, {
    wallColor: PALETTE.plasterCream,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 2.65, d2Y + 2.52, 1.62, 0.90, -1.96, 0.72, Math.PI * 0.5, {
    wallColor: PALETTE.plasterCream,
    eaveOver: 0.20,
    gableOver: 0.14,
  });
  framedWindow(body, -1.96, d2Y + 0.54, 2.045, 0.48, 0.52, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  framedWindow(body, -1.96, d2Y + 1.64, 2.045, 0.48, 0.50, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });

  // Deck 2 arched courtyard loggia + 360° dark shuttered windows
  archedLoggiaBay(body, 0.65, d2Y + 0.16, 1.89, 2.48, 1.38, 4, "+z", { colRadius: 0.08, proj: 0.14 });
  windowRow(body, 0.65, d2Y + 1.84, 1.89, [-0.88, 0.0, 0.88], 0.46, 0.52, "+z", {
    shutters: true,
    shutterColor: ACCENT.shutterGreen,
  });
  for (const wy of [0.42, 1.84]) {
    windowRow(body, 0, d2Y + wy, -2.53, [-1.52, 0, 1.52], 0.48, 0.52, "-z", { shutters: true });
    windowRow(body, 2.48, d2Y + wy, -0.32, [-1.12, 0.82], 0.46, 0.52, "+x", { shutters: true });
    windowRow(body, -2.48, d2Y + wy, -0.96, [-0.62, 0.62], 0.44, 0.50, "-x", { shutters: true });
  }

  // ---- DECK 3 (Stories 6–7, y = 8.94..13.90 <= 14.0!): Upper Residence + Sunlit Columned Belvedere ----
  const d3Y = d2Y + d2H + 0.09;
  hangingGardenRing(body, 0, d3Y, -0.32, 4.88, 4.34, 0.34, 0.28);

  const d3H = 1.94;
  timberFramedBox(body, 3.68, d3H, 3.36, 0, d3Y, -0.38, {
    wallColor: PALETTE.plasterCream,
    timberColor: PALETTE.stoneLight,
    quoins: true,
  });
  body.box(3.78, 0.16, 3.46, SUMER.lapisGlaze, 0, d3Y + d3H - 0.16, -0.38);
  for (const f of ["+z", "-z", "+x", "-x"] as const) {
    const isZ = f === "+z" || f === "-z";
    const fx = f === "+x" ? 1.84 : f === "-x" ? -1.84 : 0;
    const fz = f === "+z" ? 1.30 : f === "-z" ? -2.06 : -0.38;
    windowRow(body, fx, d3Y + 0.56, fz, isZ ? [-0.92, 0, 0.92] : [-0.78, 0.78], 0.46, 0.62, f, {
      shutters: true,
      shutterColor: ACCENT.shutterBlue,
    });
  }
  hippedRoofWithEaves(body, roof, 3.68, d3Y + d3H, 3.36, 1.08, 0, -0.38, {
    ridgeW: 1.72,
    ridgeD: 1.56,
    overhang: 0.44,
    corniceColor: PALETTE.stoneLight,
    ridgeColor: PALETTE.brass,
  });

  // Sunlit open-columned octagonal rooftop belvedere pavilion crowning the hipped roof (`apex ~13.90 <= 14.0!`)
  const cupY = d3Y + d3H + 0.80;
  sunlitBelvedereCupola(body, roof, 0, cupY, -0.38, 0.92, 0.72, 0.62, {
    domed: false,
    brassTrim: true,
    lapisBase: true,
    finialH: 0.34,
  });

  // Twin slender corbelled brick chimneys
  corbelledChimney(body, -1.68, d3Y + d3H - 0.15, -1.68, 0.36, 1.72, PALETTE.brickDark);
  corbelledChimney(body, 1.68, d3Y + d3H - 0.15, -1.68, 0.34, 1.60, PALETTE.brickWarm);

  return finalizeClassicBundle("houseL9", body, roof, { width: 7.5, depth: 7.4, height: 14.0 });
}

/**
 * houseL10 — Apex 8–9 Story Grand Mid-Rise Mansion with Twin Tiled Hipped Roofs & Sunlit Lantern Cupola
 * (7.6 × 7.6 × 16.0).
 * The pinnacle of human-livable Mediterranean-Mesopotamian residential craft: wrap-around classical
 * ground colonnade, stepped cypress hanging-garden terraces, twin flanking gabled side bays,
 * twin upper hipped-roof residence pavilions joined by an arched sunlit sky-loggia bridge, and
 * a soaring open-columned lantern cupola crowning the center!
 */
function buildHouseL10(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // Monumental 2-tier dressed travertine terrace + wide ceremonial stairs
  body.box(7.38, 0.26, 7.38, PALETTE.stoneDark, 0, 0, 0);
  body.box(7.10, 0.24, 7.10, PALETTE.stoneLight, 0, 0.26, 0);
  body.box(2.90, 0.22, 0.42, PALETTE.stoneLight, 0, 0, 3.55);
  const baseY = 0.50;

  // ---- TIER 1 (Stories 1–3, y = 0.50..5.85): Wrap-Around Classical Colonnade & Noble Mansion Base ----
  const t1H = 5.35;
  timberFramedBox(body, 6.46, t1H, 6.18, 0, baseY, -0.06, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.74,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 3.58,
    quoins: true,
  });
  // Subtle deep-royal-lapis frieze & burnished brass trim belt separating ground colonnade from living stories
  body.box(6.56, 0.32, 6.28, SUMER.lapisDeep, 0, baseY + 1.66, -0.06);
  body.box(6.62, 0.08, 6.34, PALETTE.brass, 0, baseY + 1.98, -0.06);
  body.box(6.56, 0.22, 6.28, SUMER.lapisGlaze, 0, baseY + t1H - 0.22, -0.06);
  body.box(6.64, 0.10, 6.36, PALETTE.stoneLight, 0, baseY + t1H, -0.06);

  // Grand front classical colonnade entrance + flanking striped merchant/café awnings
  archedLoggiaBay(body, 0, baseY, 3.03, 5.72, 1.72, 6, "+z", { colRadius: 0.11, proj: 0.24 });
  archedDoorway(body, 0, baseY, 3.05, 1.12, 1.54, "+z", { doorColor: ACCENT.bronzeDoor, step: false });
  stripedAwning(body, roof, -2.06, baseY + 1.48, 3.44, 1.52, 0.52, baseY, "+z");
  stripedAwning(body, roof, 2.06, baseY + 1.48, 3.44, 1.52, 0.52, baseY, "+z");
  archedLoggiaBay(body, 3.23, baseY, -0.06, 4.90, 1.72, 5, "+x", { colRadius: 0.10, proj: 0.18 });
  archedLoggiaBay(body, -3.23, baseY, -0.06, 4.90, 1.72, 5, "-x", { colRadius: 0.10, proj: 0.18 });
  archedDoorway(body, 0, baseY, -3.17, 0.96, 1.38, "-z", { step: false });
  cypressTree(body, -3.16, baseY, 3.10, 2.05, true);
  cypressTree(body, 3.16, baseY, 3.10, 2.05, true);

  // Stories 2–3 shuttered dark windows & cantilevered timber balconies on all 4 facades
  for (const wy of [2.22, 3.92]) {
    windowRow(body, 0, baseY + wy, 3.03, [-2.22, -0.80, 0.80, 2.22], 0.48, 0.62, "+z", {
      shutters: true,
      shutterColor: wy > 3.2 ? ACCENT.shutterBlue : ACCENT.shutterGreen,
    });
    windowRow(body, 0, baseY + wy, -3.15, [-2.22, -0.80, 0.80, 2.22], 0.48, 0.62, "-z", {
      shutters: true,
      shutterColor: ACCENT.shutterGreen,
    });
    windowRow(body, 3.23, baseY + wy, -0.06, [-1.85, 0, 1.85], 0.48, 0.60, "+x", { shutters: true });
    windowRow(body, -3.23, baseY + wy, -0.06, [-1.85, 0, 1.85], 0.48, 0.60, "-x", { shutters: true });
  }
  cantileverBalcony(body, 0, baseY + 3.68, 3.03, 2.75, "+z", { hasFlowers: true, brassRail: true });
  cantileverBalcony(body, 3.23, baseY + 2.08, -0.06, 2.35, "+x", { hasFlowers: true, blossomColor: PALETTE.clothCrimson });
  cantileverBalcony(body, -3.23, baseY + 2.08, -0.06, 2.35, "-x", { hasFlowers: true, blossomColor: PALETTE.clothOchre });

  // ---- TIER 2 (Stories 4–6, y = 5.95..10.45): Hanging-Garden Terrace Residence + Twin Gabled Flank Bays ----
  const t2Y = baseY + t1H + 0.10;
  hangingGardenRing(body, 0, t2Y, -0.06, 6.40, 6.12, 0.42, 0.34);
  for (const sx of [-2.76, 2.76]) {
    cypressTree(body, sx, t2Y, 2.54, 1.98, false);
    cypressTree(body, sx, t2Y, -2.62, 1.88, false);
  }

  const t2H = 4.46;
  timberFramedBox(body, 5.26, t2H, 4.86, 0, t2Y, -0.10, {
    wallColor: TINT.sandstoneWarm,
    midBeamY: 2.24,
    quoins: true,
  });
  body.box(5.38, 0.18, 4.98, SUMER.lapisDeep, 0, t2Y + t2H - 0.18, -0.10);
  body.box(5.46, 0.09, 5.06, PALETTE.brass, 0, t2Y + t2H, -0.10);

  // Twin symmetrical projecting cross-gabled side bays on +X & -X (giving unmistakable human scale & roof layering!)
  for (const sx of [-1, 1]) {
    const bx = sx * 2.54;
    timberFramedBox(body, 1.24, 3.42, 2.48, bx, t2Y, -0.10, {
      wallColor: PALETTE.plasterCream,
      midBeamY: 1.72,
      quoins: false,
    });
    overhangingGableRoof(body, roof, 1.38, t2Y + 3.42, 2.48, 0.98, bx, -0.10, 0, {
      wallColor: PALETTE.plasterCream,
      eaveOver: 0.20,
      gableOver: 0.14,
    });
    const fx = sx > 0 ? bx + 0.62 : bx - 0.62;
    const face: FaceDir = sx > 0 ? "+x" : "-x";
    windowRow(body, fx, t2Y + 0.64, -0.10, [-0.54, 0.54], 0.42, 0.56, face, {
      shutters: true,
      shutterColor: ACCENT.shutterBlue,
    });
    windowRow(body, fx, t2Y + 2.16, -0.10, [-0.54, 0.54], 0.42, 0.56, face, {
      shutters: true,
      shutterColor: ACCENT.shutterGreen,
    });
  }

  // Front & rear Story 4–6 grand arched terrace loggias + shuttered windows
  archedLoggiaBay(body, 0, t2Y + 0.22, 2.33, 3.35, 1.72, 5, "+z", { colRadius: 0.085, proj: 0.16, brassTrim: true });
  windowRow(body, 0, t2Y + 2.66, 2.33, [-1.72, -0.58, 0.58, 1.72], 0.46, 0.62, "+z", {
    shutters: true,
    shutterColor: ACCENT.shutterBlue,
  });
  cantileverBalcony(body, 0, t2Y + 2.42, 2.33, 2.55, "+z", { hasFlowers: true, brassRail: true });
  for (const wy of [0.64, 2.66]) {
    windowRow(body, 0, t2Y + wy, -2.53, [-1.72, -0.58, 0.58, 1.72], 0.46, 0.60, "-z", {
      shutters: true,
      shutterColor: ACCENT.shutterGreen,
    });
  }

  // ---- TIER 3 (Stories 7–8, y = 10.50..15.86 <= 16.0!): Twin Tiled Hipped Pavilions + Sunlit Lantern Cupola ----
  const t3Y = t2Y + t2H + 0.09;
  hangingGardenRing(body, 0, t3Y, -0.10, 5.18, 4.78, 0.34, 0.28);

  // Twin Upper Grand Mansion Pavilions flanking a central sunlit sky-loggia bridge!
  const pavH = 2.56;
  for (const sx of [-1, 1]) {
    const px = sx * 1.44;
    timberFramedBox(body, 1.98, pavH, 3.32, px, t3Y, -0.10, {
      wallColor: PALETTE.plasterCream,
      timberColor: PALETTE.stoneLight,
      quoins: true,
    });
    body.box(2.06, 0.16, 3.40, SUMER.lapisDeep, px, t3Y + pavH - 0.16, -0.10);
    // Windows on front (+Z), rear (-Z), and outer flank
    for (const wy of [0.38, 1.48]) {
      windowRow(body, px, t3Y + wy, 1.56, [-0.46, 0.46], 0.42, 0.54, "+z", {
        shutters: true,
        shutterColor: ACCENT.shutterBlue,
      });
      windowRow(body, px, t3Y + wy, -1.76, [-0.46, 0.46], 0.42, 0.54, "-z", {
        shutters: true,
        shutterColor: ACCENT.shutterGreen,
      });
      windowRow(body, px + sx * 0.99, t3Y + wy, -0.10, [-0.84, 0.84], 0.42, 0.54, sx > 0 ? "+x" : "-x", {
        shutters: true,
      });
    }
    // Signature Twin Overhanging Tiled Hipped Roofs (`roof`, ridge ~14.22!)
    hippedRoofWithEaves(body, roof, 1.98, t3Y + pavH, 3.32, 1.08, px, -0.10, {
      ridgeW: 0.42,
      ridgeD: 1.62,
      overhang: 0.38,
      corniceColor: PALETTE.stoneLight,
      ridgeColor: PALETTE.brass,
    });
    octa(body, 0.10, SUMER.brassBright, px, t3Y + pavH + 1.24, -0.10, 0.85, 1.35, 0.85);
    corbelledChimney(body, px + sx * 0.52, t3Y + pavH - 0.10, -1.26, 0.32, 1.55, PALETTE.brickDark);
  }

  // Central Arched Sunlit Sky-Loggia connecting the Twin Pavilions & anchoring the central Lantern Cupola!
  body.box(1.16, pavH + 0.12, 2.48, TINT.travertinePale, 0, t3Y, -0.10);
  archedLoggiaBay(body, 0, t3Y + 0.24, 1.14, 1.02, 1.98, 2, "+z", { colRadius: 0.08, proj: 0.12, brassTrim: true });
  archedLoggiaBay(body, 0, t3Y + 0.24, -1.34, 1.02, 1.98, 2, "-z", { colRadius: 0.08, proj: 0.12 });
  body.box(1.48, 0.20, 2.58, PALETTE.stoneLight, 0, t3Y + pavH + 0.08, -0.10);

  // Crowning Sunlit Open-Columned Lantern Cupola rising cleanly between the twin tiled hipped roofs!
  // Base at y = 13.34 -> shaft + dome + brass finial apex ~15.88 <= 16.0!
  const cupY = t3Y + pavH + 0.24;
  sunlitBelvedereCupola(body, roof, 0, cupY, -0.10, 0.94, 0.92, 0.74, {
    domed: true,
    brassTrim: true,
    lapisBase: true,
    finialH: 0.36,
  });

  return finalizeClassicBundle("houseL10", body, roof, { width: 7.6, depth: 7.6, height: 16.0 });
}

// ================================================================ 2. GREAT HOUSES (L4 → L10)

/**
 * greatHouseL4 — Aristocratic Terraced Courtyard Villa (7.5 × 7.5 × 8.2).
 * Direct evolution of Original ERiDU's beloved `greatHouse` (6.6u): grand stepped palace terrace,
 * formal turquoise peristyle courtyard, twin 2-story colonnaded manor wings, classical 4-column
 * terracotta-pedimented portico, and an elevated 3-story noble clerestory manor hall!
 */
function buildGreatHouseL4(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // Grand 2-stepped limestone palace terrace + ceremonial stairs & brass braziers
  body.box(7.24, 0.24, 7.24, PALETTE.stoneDark, 0, 0, 0);
  body.box(6.88, 0.20, 6.88, PALETTE.stoneLight, 0, 0.24, 0);
  body.box(2.55, 0.18, 0.46, PALETTE.stoneLight, 0, 0, 3.48);
  body.box(2.15, 0.18, 0.30, PALETTE.stoneLight, 0, 0.18, 3.34);
  for (const sx of [-1.42, 1.42]) {
    body.box(0.32, 0.56, 0.32, PALETTE.stoneLight, sx, 0.24, 3.24);
    body.cyl(0.18, 0.11, 0.18, 6, PALETTE.brass, sx, 0.80, 3.24);
  }
  const baseY = 0.44;

  // Central Elevated 3-Story Palatial Pavilion (w = 3.75, d = 2.95, h = 4.95, z = -1.42)
  timberFramedBox(body, 3.75, 3.15, 2.95, 0, baseY, -1.42, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.24,
    lowerColor: PALETTE.stoneLight,
    timberColor: PALETTE.stoneMid,
    quoins: true,
  });
  // Elevated Story 3 Clerestory Noble Hall
  const clY = baseY + 3.15;
  timberFramedBox(body, 2.98, 1.92, 2.38, 0, clY, -1.42, {
    wallColor: PALETTE.plasterCream,
    timberColor: PALETTE.stoneLight,
    quoins: true,
  });
  for (const f of ["+z", "-z"] as const) {
    const fz = f === "+z" ? -0.23 : -2.61;
    windowRow(body, 0, clY + 0.60, fz, [-0.88, 0, 0.88], 0.46, 0.72, f, {
      shutters: true,
      shutterColor: ACCENT.shutterBlue,
    });
  }
  windowRow(body, 1.49, clY + 0.60, -1.42, [-0.58, 0.58], 0.44, 0.68, "+x", { shutters: true });
  windowRow(body, -1.49, clY + 0.60, -1.42, [-0.58, 0.58], 0.44, 0.68, "-x", { shutters: true });
  hippedRoofWithEaves(body, roof, 2.98, clY + 1.92, 2.38, 1.62, 0, -1.42, {
    ridgeW: 1.18,
    ridgeD: 0.44,
    overhang: 0.48,
    corniceColor: PALETTE.stoneLight,
    ridgeColor: PALETTE.terracotta,
  });
  body.cyl(0.04, 0.06, 0.48, 6, PALETTE.brass, 0, clY + 3.56, -1.42);
  octa(body, 0.15, SUMER.brassBright, 0, clY + 4.08, -1.42, 0.9, 1.35, 0.9);

  // Rear (-Z) main hall windows + 4-column classical portico with terracotta pediment on +Z
  windowRow(body, 0, baseY + 1.74, -2.895, [-1.15, 0, 1.15], 0.50, 0.66, "-z", {
    shutters: true,
    shutterColor: ACCENT.shutterGreen,
  });
  for (const cx of [-1.28, -0.43, 0.43, 1.28]) {
    classicalColumn(body, cx, baseY, 0.44, 0.115, 2.52);
  }
  body.box(3.10, 0.24, 0.60, PALETTE.stoneLight, 0, baseY + 2.52, 0.34);
  gablePediment(body, 0.28, 0.80, 3.04, PALETTE.terracotta, 0, baseY + 2.76, 0.42, Math.PI * 0.5);
  archedDoorway(body, 0, baseY, 0.075, 0.98, 1.56, "+z", {
    frameColor: PALETTE.stoneLight,
    doorColor: ACCENT.bronzeDoor,
    step: false,
  });

  // Symmetrical Twin 2-Story Flank Manor Wings with Inner Courtyard Colonnades & Shuttered Windows
  for (const sx of [-1, 1]) {
    const wx = sx * 2.48;
    timberFramedBox(body, 1.70, 2.98, 4.35, wx, baseY, 0.08, {
      wallColor: PALETTE.plasterWarm,
      lowerStoneH: 1.12,
      lowerColor: PALETTE.stoneLight,
      midBeamY: 1.54,
      quoins: true,
    });
    hippedRoofWithEaves(body, roof, 1.70, baseY + 2.98, 4.35, 1.08, wx, 0.08, {
      ridgeW: 0.26,
      ridgeD: 2.65,
      overhang: 0.36,
      corniceColor: PALETTE.stoneLight,
    });
    for (const cz of [-0.50, 0.52, 1.54]) {
      classicalColumn(body, sx * 1.48, baseY, cz, 0.095, 1.76);
    }
    body.box(0.26, 0.16, 3.05, PALETTE.stoneLight, sx * 1.48, baseY + 1.76, 0.52);
    framedWindow(body, wx, baseY + 1.88, 2.255, 0.54, 0.62, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
    framedWindow(body, wx, baseY + 1.88, -2.095, 0.54, 0.62, "-z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    windowRow(body, wx + sx * 0.85, baseY + 1.88, 0.08, [-1.18, 0, 1.18], 0.48, 0.58, sx > 0 ? "+x" : "-x", {
      shutters: true,
    });
    corbelledChimney(body, wx + sx * 0.32, baseY + 2.88, -1.25, 0.34, 1.55, PALETTE.brickDark);
  }

  // Formal Courtyard Turquoise Fountain + Twin Cypresses + Balustrade
  courtyardFountain(body, 0, baseY, 1.76, 1.42);
  cypressTree(body, -1.24, baseY, 2.74, 2.02, true);
  cypressTree(body, 1.24, baseY, 2.74, 2.02, true);
  for (const sx of [-1, 1]) {
    body.box(1.56, 0.48, 0.22, PALETTE.stoneLight, sx * 2.34, baseY, 3.12);
    body.box(1.62, 0.08, 0.28, PALETTE.stoneMid, sx * 2.34, baseY + 0.48, 3.12);
  }

  return finalizeClassicBundle("greatHouseL4", body, roof, { width: 7.5, depth: 7.5, height: 8.2 });
}

/**
 * greatHouseL5 — Double-Colonnade Patrizier Manor Estate (7.6 × 7.6 × 9.8).
 * Adds a double-tier classical front portico overlooking the formal fountain court, twin square
 * front-corner garden pavilions framing the courtyard entrance, and an elevated clerestory lantern!
 */
function buildGreatHouseL5(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // Two-stepped travertine podium + ceremonial front stairs & braziers
  body.box(7.36, 0.24, 7.36, PALETTE.stoneDark, 0, 0, 0);
  body.box(7.02, 0.22, 7.02, PALETTE.stoneLight, 0, 0.24, 0);
  body.box(2.70, 0.20, 0.46, PALETTE.stoneLight, 0, 0, 3.55);
  body.box(2.28, 0.20, 0.30, PALETTE.stoneLight, 0, 0.20, 3.40);
  for (const sx of [-1.50, 1.50]) {
    body.box(0.34, 0.58, 0.34, PALETTE.stoneLight, sx, 0.24, 3.30);
    body.cyl(0.18, 0.11, 0.18, 6, PALETTE.brass, sx, 0.82, 3.30);
  }
  const baseY = 0.46;

  // Symmetrical Flanking 2.5-Story Manor Wings + Front-Corner Square Garden Pavilions
  for (const sx of [-1, 1]) {
    const wx = sx * 2.56;
    timberFramedBox(body, 1.66, 3.56, 4.46, wx, baseY, -0.35, {
      wallColor: PALETTE.plasterWarm,
      lowerStoneH: 1.24,
      lowerColor: PALETTE.stoneLight,
      midBeamY: 1.98,
      quoins: true,
    });
    hippedRoofWithEaves(body, roof, 1.66, baseY + 3.56, 4.46, 1.08, wx, -0.35, {
      ridgeW: 0.26,
      ridgeD: 2.72,
      overhang: 0.34,
      corniceColor: PALETTE.stoneLight,
    });
    windowRow(body, wx + sx * 0.83, baseY + 2.34, -0.35, [-1.26, 0, 1.26], 0.48, 0.60, sx > 0 ? "+x" : "-x", {
      shutters: true,
      shutterColor: ACCENT.shutterGreen,
    });
    framedWindow(body, wx, baseY + 2.34, -2.58, 0.52, 0.62, "-z", { shutters: true });

    // Front-corner square aristocratic garden loggia pavilion (z = 2.48)
    const px = sx * 2.56;
    const pz = 2.46;
    timberFramedBox(body, 1.48, 2.46, 1.48, px, baseY, pz, {
      wallColor: PALETTE.plasterCream,
      lowerStoneH: 0.88,
      lowerColor: PALETTE.stoneLight,
      quoins: false,
    });
    framedWindow(body, px, baseY + 1.24, pz + 0.74, 0.50, 0.60, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
    framedWindow(body, px + sx * 0.74, baseY + 1.24, pz, 0.48, 0.58, sx > 0 ? "+x" : "-x", { shutters: true });
    hippedRoofWithEaves(body, roof, 1.48, baseY + 2.46, 1.48, 0.86, px, pz, {
      ridgeW: 0.20,
      ridgeD: 0.20,
      overhang: 0.30,
      corniceColor: PALETTE.stoneLight,
    });
    octa(body, 0.10, PALETTE.brass, px, baseY + 3.44, pz, 0.85, 1.35, 0.85);
  }

  // Central 4-Story Noble Manor Core (w = 3.96, d = 3.16, h = 6.18, z = -1.36)
  const coreH = 4.46;
  timberFramedBox(body, 3.96, coreH, 3.16, 0, baseY, -1.36, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.38,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 2.74,
    quoins: true,
  });
  // Double-Tier Classical Front Portico (+Z facing formal fountain court!)
  for (const cx of [-1.44, -0.86, -0.29, 0.29, 0.86, 1.44]) {
    classicalColumn(body, cx, baseY, 0.66, 0.10, 2.24);
  }
  body.box(3.48, 0.22, 0.86, PALETTE.stoneLight, 0, baseY + 2.24, 0.44);
  archedDoorway(body, 0, baseY, 0.24, 1.02, 1.62, "+z", { doorColor: ACCENT.bronzeDoor, step: false });
  // Upper Portico Loggia (4 columns + terracotta pediment!)
  const upPortY = baseY + 2.46;
  for (const cx of [-1.14, -0.38, 0.38, 1.14]) {
    classicalColumn(body, cx, upPortY, 0.56, 0.09, 1.72);
  }
  body.box(2.96, 0.22, 0.72, PALETTE.stoneLight, 0, upPortY + 1.72, 0.36);
  gablePediment(body, 0.26, 0.76, 2.92, PALETTE.terracotta, 0, upPortY + 1.94, 0.46, Math.PI * 0.5);
  windowRow(body, 0, baseY + 3.04, 0.22, [-0.88, 0, 0.88], 0.46, 0.64, "+z");
  windowRow(body, 0, baseY + 1.88, -2.94, [-1.22, 0, 1.22], 0.48, 0.64, "-z", { shutters: true });
  windowRow(body, 0, baseY + 3.36, -2.94, [-1.22, 0, 1.22], 0.48, 0.62, "-z", { shutters: true, shutterColor: ACCENT.shutterBlue });

  // Elevated Story 4 Noble Clerestory Hall + Sunlit Cupola Lantern (`y = 4.92..9.68 <= 9.8!`)
  const clY = baseY + coreH;
  timberFramedBox(body, 3.24, 1.68, 2.52, 0, clY, -1.36, {
    wallColor: TINT.sandstoneWarm,
    timberColor: PALETTE.stoneLight,
    quoins: true,
  });
  for (const f of ["+z", "-z"] as const) {
    windowRow(body, 0, clY + 0.52, f === "+z" ? -0.10 : -2.62, [-0.94, 0, 0.94], 0.46, 0.66, f, {
      shutters: true,
      shutterColor: ACCENT.shutterBlue,
    });
  }
  hippedRoofWithEaves(body, roof, 3.24, clY + 1.68, 2.52, 1.26, 0, -1.36, {
    ridgeW: 1.48,
    ridgeD: 0.92,
    overhang: 0.46,
    corniceColor: PALETTE.stoneLight,
    ridgeColor: PALETTE.brass,
  });
  sunlitBelvedereCupola(body, roof, 0, clY + 2.58, -1.36, 0.72, 0.68, 0.62, {
    domed: false,
    brassTrim: true,
    finialH: 0.34,
  });

  // Formal Courtyard Fountain & 4 Cypresses
  courtyardFountain(body, 0, baseY, 2.02, 1.44);
  cypressTree(body, -1.28, baseY, 2.94, 2.02, true);
  cypressTree(body, 1.28, baseY, 2.94, 2.02, true);
  cypressTree(body, -1.36, baseY, 1.22, 1.68, true);
  cypressTree(body, 1.36, baseY, 1.22, 1.68, true);
  corbelledChimney(body, -1.62, clY + 0.25, -2.26, 0.36, 1.95, PALETTE.brickDark);
  corbelledChimney(body, 1.62, clY + 0.25, -2.26, 0.36, 1.95, PALETTE.brickDark);

  return finalizeClassicBundle("greatHouseL5", body, roof, { width: 7.6, depth: 7.6, height: 9.8 });
}

/**
 * greatHouseL6 — Grand Terraced Peristyle Palazzo (7.7 × 7.7 × 11.4).
 * Full U-shaped 3-story colonnaded palace with lush cedar pergola roof terraces atop both wings,
 * stepped aristocratic noble floor, and a sweeping central domed-hip palazzo belvedere!
 */
function buildGreatHouseL6(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // Two-stepped limestone palace terrace + front stairs & braziers
  body.box(7.48, 0.26, 7.48, PALETTE.stoneDark, 0, 0, 0);
  body.box(7.14, 0.22, 7.14, PALETTE.stoneLight, 0, 0.26, 0);
  body.box(2.85, 0.20, 0.44, PALETTE.stoneLight, 0, 0, 3.60);
  body.box(2.40, 0.20, 0.30, PALETTE.stoneLight, 0, 0.20, 3.44);
  for (const sx of [-1.58, 1.58]) {
    body.box(0.34, 0.60, 0.34, PALETTE.stoneLight, sx, 0.26, 3.36);
    body.cyl(0.19, 0.12, 0.18, 6, PALETTE.brass, sx, 0.86, 3.36);
  }
  const baseY = 0.48;

  // Flanking 3-Story Colonnaded Palace Wings topped with Sunlit Rooftop Garden Terraces & Cedar Pergolas
  const wingH = 4.66;
  for (const sx of [-1, 1]) {
    const wx = sx * 2.54;
    timberFramedBox(body, 1.76, wingH, 5.46, wx, baseY, 0.12, {
      wallColor: PALETTE.plasterWarm,
      lowerStoneH: 1.56,
      lowerColor: PALETTE.stoneLight,
      midBeamY: 3.12,
      quoins: true,
    });
    // Ground courtyard colonnade
    for (const cz of [-0.65, 0.35, 1.35, 2.35]) {
      classicalColumn(body, sx * 1.50, baseY, cz, 0.095, 1.58);
    }
    body.box(0.28, 0.16, 3.55, PALETTE.stoneLight, sx * 1.50, baseY + 1.58, 0.85);
    // Shuttered windows on Stories 2 & 3 (front, rear, outer flank)
    for (const wy of [1.96, 3.48]) {
      framedWindow(body, wx, baseY + wy, 2.85, 0.54, 0.62, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
      framedWindow(body, wx, baseY + wy, -2.61, 0.54, 0.62, "-z", { shutters: true });
      windowRow(body, wx + sx * 0.88, baseY + wy, 0.12, [-1.72, 0, 1.72], 0.48, 0.58, sx > 0 ? "+x" : "-x", {
        shutters: true,
        shutterColor: ACCENT.shutterGreen,
      });
    }
    // Sunlit rooftop pergola garden deck + low parapet + terrace cypress
    const terY = baseY + wingH;
    body.box(1.80, 0.36, 0.18, PALETTE.stoneLight, wx, terY, 2.76);
    steppedParapet(body, wx, terY + 0.36, 2.76, 1.32, 0.16, "x", PALETTE.plasterCream, PALETTE.stoneLight);
    cedarPergola(body, wx, terY, 0.48, 1.34, 2.76, 1.18, true);
    cypressTree(body, wx, terY, 2.28, 1.72, true);
  }

  // Central Stepped Palazzo Core (Stories 1–3 base y = 0.48..5.50, then Stories 4–5 y = 5.50..8.82)
  const c1H = 5.02;
  timberFramedBox(body, 4.10, c1H, 3.36, 0, baseY, -1.28, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.62,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 3.32,
    quoins: true,
  });
  // Monumental 4-column portico + terracotta pediment overlooking the courtyard fountain
  for (const cx of [-1.26, -0.42, 0.42, 1.26]) {
    classicalColumn(body, cx, baseY, 0.82, 0.115, 2.86);
  }
  body.box(3.16, 0.26, 0.88, PALETTE.stoneLight, 0, baseY + 2.86, 0.60);
  gablePediment(body, 0.28, 0.82, 3.12, PALETTE.terracotta, 0, baseY + 3.12, 0.68, Math.PI * 0.5);
  archedDoorway(body, 0, baseY, 0.42, 1.08, 1.72, "+z", { doorColor: ACCENT.bronzeDoor, step: false });
  windowRow(body, 0, baseY + 3.92, 0.40, [-1.18, 0, 1.18], 0.48, 0.62, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  for (const wy of [2.04, 3.72]) {
    windowRow(body, 0, baseY + wy, -2.96, [-1.28, 0, 1.28], 0.50, 0.64, "-z", { shutters: true });
  }

  // Upper 2-Story Stepped Noble Hall (`y = 5.50..8.38`)
  const c2Y = baseY + c1H;
  const c2H = 2.86;
  timberFramedBox(body, 3.68, c2H, 3.04, 0, c2Y, -1.16, {
    wallColor: TINT.sandstoneWarm,
    midBeamY: 1.44,
    timberColor: PALETTE.stoneLight,
    quoins: true,
  });
  body.box(3.82, 0.09, 3.18, PALETTE.brass, 0, c2Y + c2H - 0.04, -1.16);
  // Triple arched loggia facing south (+Z) over the courtyard!
  archedLoggiaBay(body, 0, c2Y + 0.12, 0.36, 2.82, 1.34, 4, "+z", { colRadius: 0.085, proj: 0.14 });
  windowRow(body, 0, c2Y + 1.78, 0.36, [-1.10, 0, 1.10], 0.46, 0.56, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  for (const wy of [0.38, 1.78]) {
    windowRow(body, 0, c2Y + wy, -2.68, [-1.10, 0, 1.10], 0.46, 0.56, "-z", { shutters: true });
    windowRow(body, 1.84, c2Y + wy, -1.16, [-0.72, 0.72], 0.46, 0.54, "+x", { shutters: true });
    windowRow(body, -1.84, c2Y + wy, -1.16, [-0.72, 0.72], 0.46, 0.54, "-x", { shutters: true });
  }

  // Sweeping Overhanging Hipped Roof + Central Sunlit Domed Belvedere (`y = 8.36..11.28 <= 11.4!`)
  hippedRoofWithEaves(body, roof, 3.68, c2Y + c2H, 3.04, 1.12, 0, -1.16, {
    ridgeW: 1.68,
    ridgeD: 1.38,
    overhang: 0.48,
    corniceColor: PALETTE.stoneLight,
    ridgeColor: PALETTE.brass,
  });
  sunlitBelvedereCupola(body, roof, 0, c2Y + c2H + 0.80, -1.16, 0.82, 0.68, 0.60, {
    domed: true,
    brassTrim: true,
    finialH: 0.30,
  });

  // Formal Courtyard Turquoise Fountain & Flanking Cypresses
  courtyardFountain(body, 0, baseY, 2.08, 1.48);
  cypressTree(body, -1.18, baseY, 3.02, 2.08, true);
  cypressTree(body, 1.18, baseY, 3.02, 2.08, true);
  corbelledChimney(body, -1.82, c2Y + 1.85, -2.28, 0.36, 1.85, PALETTE.brickDark);
  corbelledChimney(body, 1.82, c2Y + 1.85, -2.28, 0.36, 1.85, PALETTE.brickDark);

  return finalizeClassicBundle("greatHouseL6", body, roof, { width: 7.7, depth: 7.7, height: 11.4 });
}

/**
 * greatHouseL7 — Hanging-Garden Noble Estate with Twin Wing Turrets (7.8 × 7.8 × 13.2).
 * Introduces twin symmetrical aristocratic belvedere corner turrets rising off the hanging-garden
 * terrace wings, framing a grand stepped sandstone & royal-lapis-trimmed central noble pavilion!
 */
function buildGreatHouseL7(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // Two-stepped travertine palace podium + grand stairs & braziers
  body.box(7.58, 0.26, 7.58, PALETTE.stoneDark, 0, 0, 0);
  body.box(7.24, 0.24, 7.24, PALETTE.stoneLight, 0, 0.26, 0);
  body.box(3.00, 0.22, 0.44, PALETTE.stoneLight, 0, 0, 3.66);
  body.box(2.55, 0.22, 0.30, PALETTE.stoneLight, 0, 0.22, 3.50);
  for (const sx of [-1.66, 1.66]) {
    body.box(0.34, 0.62, 0.34, PALETTE.stoneLight, sx, 0.26, 3.42);
    body.cyl(0.19, 0.12, 0.18, 6, PALETTE.brass, sx, 0.88, 3.42);
  }
  const baseY = 0.50;

  // Lower Palatial U-Shaped Courtyard Base (Stories 1–3, y = 0.50..5.65)
  const wingH = 5.15;
  for (const sx of [-1, 1]) {
    const wx = sx * 2.58;
    timberFramedBox(body, 1.78, wingH, 5.56, wx, baseY, 0.08, {
      wallColor: PALETTE.plasterWarm,
      lowerStoneH: 1.66,
      lowerColor: PALETTE.stoneLight,
      midBeamY: 3.38,
      quoins: true,
    });
    body.box(1.86, 0.12, 5.64, PALETTE.brass, wx, baseY + wingH - 0.06, 0.08);
    // Courtyard colonnade + upper windows
    for (const cz of [-0.62, 0.38, 1.38, 2.38]) {
      classicalColumn(body, sx * 1.54, baseY, cz, 0.095, 1.68);
    }
    body.box(0.28, 0.16, 3.56, PALETTE.stoneLight, sx * 1.54, baseY + 1.68, 0.88);
    for (const wy of [2.10, 3.74]) {
      framedWindow(body, wx, baseY + wy, 2.86, 0.54, 0.64, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
      framedWindow(body, wx, baseY + wy, -2.70, 0.54, 0.64, "-z", { shutters: true });
      windowRow(body, wx + sx * 0.89, baseY + wy, 0.08, [-1.75, 0, 1.75], 0.48, 0.60, sx > 0 ? "+x" : "-x", {
        shutters: true,
        shutterColor: ACCENT.shutterGreen,
      });
    }
    // Emerald hanging-garden edge & front cypress on wing roof terrace
    terracePlanter(body, wx, baseY + wingH + 0.06, 2.52, 1.56, 0.46, true);
    cypressTree(body, wx, baseY + wingH + 0.06, 1.76, 1.82, true);

    // TWIN FLANKING ARISTOCRATIC BELVEDERE WING TURRETS (`y = 5.65..9.68`)
    const turY = baseY + wingH;
    const turZ = -0.78;
    const turH = 2.84;
    timberFramedBox(body, 1.62, turH, 1.68, wx, turY, turZ, {
      wallColor: PALETTE.plasterCream,
      timberColor: PALETTE.stoneLight,
      quoins: true,
    });
    body.box(1.70, 0.18, 1.76, SUMER.lapisDeep, wx, turY + turH - 0.18, turZ);
    for (const wy of [0.54, 1.66]) {
      framedWindow(body, wx, turY + wy, turZ + 0.84, 0.48, 0.58, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
      framedWindow(body, wx, turY + wy, turZ - 0.84, 0.48, 0.58, "-z", { shutters: true });
      framedWindow(body, wx + sx * 0.81, turY + wy, turZ, 0.48, 0.58, sx > 0 ? "+x" : "-x", { shutters: true });
    }
    hippedRoofWithEaves(body, roof, 1.62, turY + turH, 1.68, 1.06, wx, turZ, {
      ridgeW: 0.24,
      ridgeD: 0.24,
      overhang: 0.34,
      corniceColor: PALETTE.stoneLight,
      ridgeColor: PALETTE.brass,
    });
    octa(body, 0.11, SUMER.brassBright, wx, turY + turH + 1.22, turZ, 0.85, 1.35, 0.85);
  }

  // Central Grand Noble Hall (`y = 0.50..10.22`) with 6-Column Portico & Subtle Royal Lapis Frieze
  const c1H = 5.42;
  timberFramedBox(body, 4.24, c1H, 3.56, 0, baseY, -1.24, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.72,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 3.56,
    quoins: true,
  });
  // 6-Column Classical Portico + Carved Terracotta Pediment
  for (let i = 0; i < 6; i++) {
    const cx = -1.45 + (i / 5) * 2.90;
    classicalColumn(body, cx, baseY, 0.96, 0.105, 3.06);
  }
  body.box(3.48, 0.28, 0.92, PALETTE.stoneLight, 0, baseY + 3.06, 0.72);
  gablePediment(body, 0.30, 0.86, 3.44, PALETTE.terracotta, 0, baseY + 3.34, 0.80, Math.PI * 0.5);
  archedDoorway(body, 0, baseY, 0.56, 1.14, 1.82, "+z", { doorColor: ACCENT.bronzeDoor, step: false });
  windowRow(body, 0, baseY + 4.30, 0.54, [-1.24, 0, 1.24], 0.48, 0.64, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  for (const wy of [2.16, 3.92]) {
    windowRow(body, 0, baseY + wy, -3.02, [-1.32, 0, 1.32], 0.50, 0.64, "-z", { shutters: true });
  }

  // Elevated Stories 4–6 Central Noble Pavilion (`y = 5.92..13.08 <= 13.2!`)
  const c2Y = baseY + c1H;
  const c2H = 3.74;
  timberFramedBox(body, 3.74, c2H, 3.18, 0, c2Y, -1.16, {
    wallColor: TINT.sandstoneWarm,
    midBeamY: 1.88,
    timberColor: PALETTE.stoneLight,
    quoins: true,
  });
  body.box(3.86, 0.22, 3.30, SUMER.lapisDeep, 0, c2Y + c2H - 0.22, -1.16);
  body.box(3.94, 0.09, 3.38, PALETTE.brass, 0, c2Y + c2H, -1.16);

  archedLoggiaBay(body, 0, c2Y + 0.14, 0.43, 2.92, 1.62, 4, "+z", { colRadius: 0.09, proj: 0.16, brassTrim: true });
  windowRow(body, 0, c2Y + 2.34, 0.43, [-1.14, 0, 1.14], 0.48, 0.64, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  for (const wy of [0.52, 2.34]) {
    windowRow(body, 0, c2Y + wy, -2.75, [-1.14, 0, 1.14], 0.48, 0.62, "-z", { shutters: true });
  }
  hippedRoofWithEaves(body, roof, 3.74, c2Y + c2H + 0.06, 3.18, 1.26, 0, -1.16, {
    ridgeW: 1.66,
    ridgeD: 1.40,
    overhang: 0.50,
    corniceColor: PALETTE.stoneLight,
    ridgeColor: PALETTE.brass,
  });
  // Crowning Open-Columned Sunlit Belvedere Lantern (`apex ~13.06 <= 13.2!`)
  sunlitBelvedereCupola(body, roof, 0, c2Y + c2H + 0.94, -1.16, 0.88, 0.78, 0.66, {
    domed: true,
    brassTrim: true,
    lapisBase: true,
    finialH: 0.34,
  });

  // Formal Courtyard Fountain & Cypress Promenade
  courtyardFountain(body, 0, baseY, 2.18, 1.52);
  cypressTree(body, -1.24, baseY, 3.08, 2.10, true);
  cypressTree(body, 1.24, baseY, 3.08, 2.10, true);

  return finalizeClassicBundle("greatHouseL7", body, roof, { width: 7.8, depth: 7.8, height: 13.2 });
}

/**
 * greatHouseL8 — Stepped Mediterranean-Mesopotamian Grand Palazzo (7.9 × 7.9 × 15.0).
 * 3 sweeping aristocratic tiers: wrap-around stone arcade podium with flanking gabled loggia wings,
 * lush emerald hanging-garden middle terrace with cedar pergolas & subtle lapis wainscoting,
 * and a majestic pilastered grand manor pavilion crowned with a sunlit octagonal cupola!
 */
function buildGreatHouseL8(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // Monumental 2-step travertine terrace + grand entrance steps & braziers
  body.box(7.68, 0.28, 7.68, PALETTE.stoneDark, 0, 0, 0);
  body.box(7.36, 0.24, 7.36, PALETTE.stoneLight, 0, 0.28, 0);
  body.box(3.12, 0.22, 0.46, PALETTE.stoneLight, 0, 0, 3.70);
  body.box(2.68, 0.22, 0.30, PALETTE.stoneLight, 0, 0.22, 3.54);
  for (const sx of [-1.72, 1.72]) {
    body.box(0.36, 0.64, 0.36, PALETTE.stoneLight, sx, 0.28, 3.46);
    body.cyl(0.20, 0.12, 0.20, 6, PALETTE.brass, sx, 0.92, 3.46);
  }
  const baseY = 0.52;

  // ---- TIER 1 (Stories 1–3, y = 0.52..5.94): Palatial Arcade Podium + Flanking Gabled Loggia Wings ----
  const t1H = 5.42;
  timberFramedBox(body, 6.72, t1H, 6.26, 0, baseY, -0.26, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.76,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 3.62,
    quoins: true,
  });
  body.box(6.82, 0.28, 6.36, SUMER.lapisDeep, 0, baseY + 1.70, -0.26);
  body.box(6.88, 0.09, 6.42, PALETTE.brass, 0, baseY + 1.98, -0.26);
  body.box(6.84, 0.14, 6.38, PALETTE.stoneLight, 0, baseY + t1H, -0.26);

  // Grand 6-column terracotta-pedimented central front portico + bronze doors
  for (let i = 0; i < 6; i++) {
    const cx = -1.60 + (i / 5) * 3.20;
    classicalColumn(body, cx, baseY, 3.26, 0.115, 3.26);
  }
  body.box(3.84, 0.28, 0.78, PALETTE.stoneLight, 0, baseY + 3.26, 3.06);
  gablePediment(body, 0.30, 0.88, 3.78, PALETTE.terracotta, 0, baseY + 3.54, 3.16, Math.PI * 0.5);
  archedDoorway(body, 0, baseY, 2.89, 1.18, 1.88, "+z", { doorColor: ACCENT.bronzeDoor, step: false });

  // Flanking lower side arcade wings + pitched gable projections on +X and -X
  for (const sx of [-1, 1]) {
    archedLoggiaBay(body, sx * 3.36, baseY, -0.26, 5.10, 1.74, 5, sx > 0 ? "+x" : "-x", {
      colRadius: 0.10,
      proj: 0.18,
    });
    for (const wy of [2.26, 3.98]) {
      windowRow(body, sx * 3.36, baseY + wy, -0.26, [-1.92, 0, 1.92], 0.50, 0.64, sx > 0 ? "+x" : "-x", {
        shutters: true,
        shutterColor: ACCENT.shutterGreen,
      });
    }
    // Front shoulder windows flanking portico
    framedWindow(body, sx * 2.52, baseY + 2.26, 2.87, 0.54, 0.64, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
    framedWindow(body, sx * 2.52, baseY + 3.98, 2.87, 0.54, 0.64, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
    // Mini pitched-roof flanking courtyard pavilions atop Tier 1 front shoulders (`y = 6.08..8.35`)
    const px = sx * 2.56;
    const pz = 2.02;
    timberFramedBox(body, 1.44, 1.54, 1.62, px, baseY + t1H + 0.14, pz, {
      wallColor: PALETTE.plasterWarm,
      quoins: false,
    });
    overhangingGableRoof(body, roof, 1.62, baseY + t1H + 1.68, 1.44, 0.78, px, pz, Math.PI * 0.5, {
      wallColor: PALETTE.plasterWarm,
      eaveOver: 0.18,
      gableOver: 0.14,
    });
    framedWindow(body, px, baseY + t1H + 0.62, pz + 0.81, 0.44, 0.56, "+z", { shutters: true });
  }
  for (const wy of [2.26, 3.98]) {
    windowRow(body, 0, baseY + wy, -3.39, [-2.28, -0.76, 0.76, 2.28], 0.50, 0.64, "-z", { shutters: true });
  }
  archedDoorway(body, 0, baseY, -3.41, 0.96, 1.42, "-z", { step: false });
  cypressTree(body, -3.20, baseY, 3.16, 2.05, true);
  cypressTree(body, 3.20, baseY, 3.16, 2.05, true);

  // ---- TIER 2 (Stories 4–5, y = 6.08..10.22): Hanging-Garden Terrace Residence ----
  const t2Y = baseY + t1H + 0.14;
  hangingGardenRing(body, 0, t2Y, -0.26, 6.62, 6.16, 0.44, 0.34);
  cypressTree(body, -2.86, t2Y, -2.88, 1.98, false);
  cypressTree(body, 2.86, t2Y, -2.88, 1.98, false);
  cedarPergola(body, 0, t2Y, 2.14, 2.75, 1.18, 1.22, true);

  const t2H = 4.10;
  timberFramedBox(body, 5.24, t2H, 4.72, 0, t2Y, -0.44, {
    wallColor: TINT.sandstoneWarm,
    midBeamY: 2.06,
    timberColor: PALETTE.stoneLight,
    quoins: true,
  });
  body.box(5.36, 0.22, 4.84, SUMER.lapisDeep, 0, t2Y + t2H - 0.22, -0.44);
  body.box(5.44, 0.10, 4.92, PALETTE.brass, 0, t2Y + t2H, -0.44);

  archedLoggiaBay(body, 0, t2Y + 0.18, 1.92, 3.55, 1.76, 5, "+z", { colRadius: 0.09, proj: 0.16, brassTrim: true });
  windowRow(body, 0, t2Y + 2.46, 1.92, [-1.76, -0.58, 0.58, 1.76], 0.48, 0.64, "+z", {
    shutters: true,
    shutterColor: ACCENT.shutterBlue,
  });
  for (const wy of [0.58, 2.46]) {
    windowRow(body, 0, t2Y + wy, -2.80, [-1.76, -0.58, 0.58, 1.76], 0.48, 0.64, "-z", { shutters: true });
    windowRow(body, 2.62, t2Y + wy, -0.44, [-1.32, 0, 1.32], 0.48, 0.62, "+x", { shutters: true });
    windowRow(body, -2.62, t2Y + wy, -0.44, [-1.32, 0, 1.32], 0.48, 0.62, "-x", { shutters: true });
  }

  // Rear (-Z) aristocrat balcony breaking up the back facade cleanly
  cantileverBalcony(body, 0, t2Y + 2.18, -2.80, 2.65, "-z", { hasFlowers: true, brassRail: true });

  // ---- TIER 3 (Stories 6–7, y = 10.28..14.92 <= 15.0!): Grand Pilastered Manor Crown + Sunlit Cupola ----
  const t3Y = t2Y + t2H + 0.10;
  hangingGardenRing(body, 0, t3Y, -0.44, 5.14, 4.62, 0.36, 0.28);

  const t3H = 2.02;
  timberFramedBox(body, 3.82, t3H, 3.42, 0, t3Y, -0.44, {
    wallColor: PALETTE.plasterCream,
    timberColor: PALETTE.stoneLight,
    quoins: true,
  });
  body.box(3.92, 0.18, 3.52, SUMER.lapisGlaze, 0, t3Y + t3H - 0.18, -0.44);
  for (const f of ["+z", "-z", "+x", "-x"] as const) {
    const isZ = f === "+z" || f === "-z";
    const fx = f === "+x" ? 1.91 : f === "-x" ? -1.91 : 0;
    const fz = f === "+z" ? 1.27 : f === "-z" ? -2.15 : -0.44;
    windowRow(body, fx, t3Y + 0.50, fz, isZ ? [-1.06, 0, 1.06] : [-0.84, 0.84], 0.48, 0.74, f, {
      shutters: true,
      shutterColor: ACCENT.shutterBlue,
    });
  }
  hippedRoofWithEaves(body, roof, 3.82, t3Y + t3H, 3.42, 1.20, 0, -0.44, {
    ridgeW: 1.76,
    ridgeD: 1.56,
    overhang: 0.50,
    corniceColor: PALETTE.stoneLight,
    ridgeColor: PALETTE.brass,
  });
  sunlitBelvedereCupola(body, roof, 0, t3Y + t3H + 0.66, -0.44, 0.88, 0.60, 0.56, {
    domed: true,
    brassTrim: true,
    lapisBase: true,
    finialH: 0.26,
  });

  return finalizeClassicBundle("greatHouseL8", body, roof, { width: 7.9, depth: 7.9, height: 15.0 });
}

/**
 * greatHouseL9 — Imperial Terraced Garden Villa-Palace (7.95 × 7.95 × 16.6).
 * Twin projecting cross-gabled aristocratic wings framing an upper hanging-garden courtyard deck
 * with turquoise sky-fountain & cedar pergola, topped by a grand double-stepped manor belvedere!
 */
function buildGreatHouseL9(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // 2-step travertine plinth + grand front stairs + twin entrance fountains
  body.box(7.74, 0.28, 7.74, PALETTE.stoneDark, 0, 0, 0);
  body.box(7.42, 0.26, 7.42, PALETTE.stoneLight, 0, 0.28, 0);
  body.box(3.25, 0.24, 0.44, PALETTE.stoneLight, 0, 0, 3.74);
  body.box(2.80, 0.24, 0.30, PALETTE.stoneLight, 0, 0.24, 3.58);
  const baseY = 0.54;

  // ---- TIER 1 (Stories 1–3, y = 0.54..6.04): Full Colonnaded Manor Base + Twin Front Fountain Courts ----
  const t1H = 5.50;
  timberFramedBox(body, 6.84, t1H, 6.32, 0, baseY, -0.28, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.80,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 3.68,
    quoins: true,
  });
  body.box(6.94, 0.30, 6.42, SUMER.lapisDeep, 0, baseY + 1.72, -0.28);
  body.box(7.00, 0.09, 6.48, PALETTE.brass, 0, baseY + 2.02, -0.28);
  body.box(6.96, 0.14, 6.44, PALETTE.stoneLight, 0, baseY + t1H, -0.28);

  // 6-Column Grand Classical Portico + Terracotta Pediment + Bronze Doors
  for (let i = 0; i < 6; i++) {
    const cx = -1.68 + (i / 5) * 3.36;
    classicalColumn(body, cx, baseY, 3.30, 0.12, 3.36);
  }
  body.box(4.02, 0.30, 0.84, PALETTE.stoneLight, 0, baseY + 3.36, 3.08);
  gablePediment(body, 0.30, 0.90, 3.94, PALETTE.terracotta, 0, baseY + 3.66, 3.18, Math.PI * 0.5);
  archedDoorway(body, 0, baseY, 2.90, 1.24, 1.94, "+z", { doorColor: ACCENT.bronzeDoor, step: false });

  // Twin flanking stone courtyard fountain basins & cypresses beside stairs
  for (const sx of [-1, 1]) {
    courtyardFountain(body, sx * 2.58, baseY, 3.22, 0.98);
    cypressTree(body, sx * 3.36, baseY, 3.22, 2.12, true);
    archedLoggiaBay(body, sx * 3.42, baseY, -0.28, 5.20, 1.78, 5, sx > 0 ? "+x" : "-x", {
      colRadius: 0.10,
      proj: 0.18,
    });
    for (const wy of [2.30, 4.02]) {
      windowRow(body, sx * 3.42, baseY + wy, -0.28, [-1.96, 0, 1.96], 0.50, 0.64, sx > 0 ? "+x" : "-x", {
        shutters: true,
        shutterColor: ACCENT.shutterGreen,
      });
    }
    framedWindow(body, sx * 2.58, baseY + 2.30, 2.88, 0.54, 0.64, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
    framedWindow(body, sx * 2.58, baseY + 4.02, 2.88, 0.54, 0.64, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  }
  for (const wy of [2.30, 4.02]) {
    windowRow(body, 0, baseY + wy, -3.44, [-2.34, -0.78, 0.78, 2.34], 0.50, 0.64, "-z", { shutters: true });
  }
  archedDoorway(body, 0, baseY, -3.46, 0.98, 1.44, "-z", { step: false });

  // ---- TIER 2 (Stories 4–6, y = 6.18..11.12): Twin-Winged Gabled Aristocratic Terrace + Upper Sky-Pool ----
  const t2Y = baseY + t1H + 0.14;
  hangingGardenRing(body, 0, t2Y, -0.28, 6.74, 6.22, 0.44, 0.34);
  for (const sx of [-2.94, 2.94]) {
    cypressTree(body, sx, t2Y, 2.46, 2.02, false);
    cypressTree(body, sx, t2Y, -2.96, 1.96, false);
  }
  // Elevated upper turquoise courtyard pool & cedar pergola overlooking the portico!
  courtyardFountain(body, 0, t2Y, 1.98, 1.18);
  cedarPergola(body, 0, t2Y, 1.02, 2.35, 1.15, 1.24, true);

  // Main recessed sandstone mid-palace block (`w = 5.36, d = 4.38, h = 4.86, z = -0.72`)
  const t2H = 4.86;
  timberFramedBox(body, 5.36, t2H, 4.38, 0, t2Y, -0.72, {
    wallColor: TINT.sandstoneWarm,
    midBeamY: 2.44,
    timberColor: PALETTE.stoneLight,
    quoins: true,
  });
  body.box(5.48, 0.24, 4.50, SUMER.lapisDeep, 0, t2Y + t2H - 0.24, -0.72);
  body.box(5.56, 0.10, 4.58, PALETTE.brass, 0, t2Y + t2H, -0.72);

  // Twin Projecting Front-Flank Cross-Gabled Noble Wings framing the upper sky-pool terrace!
  for (const sx of [-1, 1]) {
    const gx = sx * 2.18;
    const gz = 1.48;
    timberFramedBox(body, 1.72, 3.64, 1.96, gx, t2Y, gz, {
      wallColor: PALETTE.plasterCream,
      midBeamY: 1.82,
      quoins: true,
    });
    overhangingGableRoof(body, roof, 2.06, t2Y + 3.64, 1.72, 0.94, gx, gz, Math.PI * 0.5, {
      wallColor: PALETTE.plasterCream,
      eaveOver: 0.22,
      gableOver: 0.16,
    });
    for (const wy of [0.58, 2.18]) {
      framedWindow(body, gx, t2Y + wy, gz + 0.98, 0.52, 0.62, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
      framedWindow(body, gx + sx * 0.86, t2Y + wy, gz, 0.48, 0.60, sx > 0 ? "+x" : "-x", { shutters: true });
    }
  }
  archedLoggiaBay(body, 0, t2Y + 0.24, 1.47, 2.52, 1.88, 4, "+z", { colRadius: 0.09, proj: 0.14, brassTrim: true });
  windowRow(body, 0, t2Y + 2.86, 1.47, [-0.88, 0, 0.88], 0.48, 0.68, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  for (const wy of [0.68, 2.86]) {
    windowRow(body, 0, t2Y + wy, -2.91, [-1.78, -0.60, 0.60, 1.78], 0.50, 0.66, "-z", { shutters: true });
    windowRow(body, 2.68, t2Y + wy, -0.96, [-1.05, 0.45], 0.48, 0.64, "+x", { shutters: true });
    windowRow(body, -2.68, t2Y + wy, -0.96, [-1.05, 0.45], 0.48, 0.64, "-x", { shutters: true });
  }

  // ---- TIER 3 (Stories 7–8, y = 11.14..16.50 <= 16.6!): Grand Belvedere Palace Crown ----
  const t3Y = t2Y + t2H + 0.10;
  hangingGardenRing(body, 0, t3Y, -0.72, 5.26, 4.28, 0.36, 0.28);

  const t3H = 2.48;
  timberFramedBox(body, 3.88, t3H, 3.24, 0, t3Y, -0.72, {
    wallColor: PALETTE.plasterCream,
    timberColor: PALETTE.stoneLight,
    quoins: true,
  });
  body.box(3.98, 0.20, 3.34, SUMER.lapisGlaze, 0, t3Y + t3H - 0.20, -0.72);
  for (const f of ["+z", "-z", "+x", "-x"] as const) {
    const isZ = f === "+z" || f === "-z";
    const fx = f === "+x" ? 1.94 : f === "-x" ? -1.94 : 0;
    const fz = f === "+z" ? 0.90 : f === "-z" ? -2.34 : -0.72;
    windowRow(body, fx, t3Y + 0.66, fz, isZ ? [-1.08, 0, 1.08] : [-0.78, 0.78], 0.50, 0.88, f, {
      shutters: true,
      shutterColor: ACCENT.shutterBlue,
    });
  }
  hippedRoofWithEaves(body, roof, 3.88, t3Y + t3H, 3.24, 1.32, 0, -0.72, {
    ridgeW: 1.82,
    ridgeD: 1.48,
    overhang: 0.52,
    corniceColor: PALETTE.stoneLight,
    ridgeColor: PALETTE.brass,
  });
  // Rear (-Z) grand aristocrat balcony + Crowning Double-Stepped Columned Belvedere Pavilion (`apex ~16.48 <= 16.6!`)
  cantileverBalcony(body, 0, t2Y + 2.54, -2.91, 2.85, "-z", { hasFlowers: true, brassRail: true });
  sunlitBelvedereCupola(body, roof, 0, t3Y + t3H + 0.72, -0.72, 0.94, 0.68, 0.60, {
    domed: true,
    brassTrim: true,
    lapisBase: true,
    finialH: 0.30,
  });

  return finalizeClassicBundle("greatHouseL9", body, roof, { width: 7.95, depth: 7.95, height: 16.6 });
}

/**
 * greatHouseL10 — Sovereign Palatial Terraced Estate (8.0 × 8.0 × 18.2).
 * The ultimate aristocratic villa-palace of Original ERiDU: ceremonial staircase + formal reflecting
 * fountain court, 6-column terracotta-pedimented portico, 3 lush hanging-garden terraces, twin
 * flanking hipped-roof corner belvedere turrets, sweeping overhanging tiled pavilion roofs,
 * sunlit ribbed domed cupola, and an animated fluttering estate rooftop pennant!
 */
function buildGreatHouseL10(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // Monumental 2-step travertine terrace + wide ceremonial stairs & bronze braziers
  body.box(7.82, 0.28, 7.82, PALETTE.stoneDark, 0, 0, 0);
  body.box(7.50, 0.28, 7.50, PALETTE.stoneLight, 0, 0.28, 0);
  body.box(3.38, 0.24, 0.44, PALETTE.stoneLight, 0, 0, 3.78);
  body.box(2.90, 0.24, 0.30, PALETTE.stoneLight, 0, 0.24, 3.62);
  for (const sx of [-1.80, 1.80]) {
    body.box(0.36, 0.66, 0.36, PALETTE.stoneLight, sx, 0.28, 3.54);
    body.cyl(0.20, 0.12, 0.20, 6, PALETTE.brass, sx, 0.94, 3.54);
  }
  const baseY = 0.56;

  // ---- TIER 1 (Stories 1–3, y = 0.56..6.16): Monumental Classical Estate Base ----
  const t1H = 5.60;
  timberFramedBox(body, 6.94, t1H, 6.38, 0, baseY, -0.30, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.84,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 3.74,
    quoins: true,
  });
  body.box(7.04, 0.32, 6.48, SUMER.lapisDeep, 0, baseY + 1.76, -0.30);
  body.box(7.10, 0.09, 6.54, PALETTE.brass, 0, baseY + 2.08, -0.30);
  body.box(7.06, 0.14, 6.50, PALETTE.stoneLight, 0, baseY + t1H, -0.30);

  // Grand 6-Column Classical Portico + Ornate Terracotta Pediment + Double Bronze Doors
  for (let i = 0; i < 6; i++) {
    const cx = -1.75 + (i / 5) * 3.50;
    classicalColumn(body, cx, baseY, 3.32, 0.125, 3.44);
  }
  body.box(4.16, 0.30, 0.86, PALETTE.stoneLight, 0, baseY + 3.44, 3.10);
  gablePediment(body, 0.30, 0.94, 4.08, PALETTE.terracotta, 0, baseY + 3.74, 3.20, Math.PI * 0.5);
  archedDoorway(body, 0, baseY, 2.91, 1.32, 2.02, "+z", { doorColor: ACCENT.bronzeDoor, step: false });
  body.box(0.06, 1.92, 0.08, PALETTE.brass, 0, baseY + 0.04, 2.96);

  // Flanking courtyard fountains, cypresses & 360° colonnade arcades + shuttered noble windows
  for (const sx of [-1, 1]) {
    courtyardFountain(body, sx * 2.66, baseY, 3.26, 0.96);
    cypressTree(body, sx * 3.42, baseY, 3.24, 2.18, true);
    archedLoggiaBay(body, sx * 3.47, baseY, -0.30, 5.26, 1.82, 5, sx > 0 ? "+x" : "-x", {
      colRadius: 0.105,
      proj: 0.18,
    });
    for (const wy of [2.36, 4.10]) {
      windowRow(body, sx * 3.47, baseY + wy, -0.30, [-1.98, 0, 1.98], 0.50, 0.66, sx > 0 ? "+x" : "-x", {
        shutters: true,
        shutterColor: ACCENT.shutterGreen,
      });
    }
    framedWindow(body, sx * 2.64, baseY + 2.36, 2.89, 0.54, 0.66, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
    framedWindow(body, sx * 2.64, baseY + 4.10, 2.89, 0.54, 0.66, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
    steppedParapet(body, sx * 2.68, baseY + t1H + 0.14, 2.84, 1.36, 0.18, "x", PALETTE.plasterWarm, PALETTE.stoneLight);
  }
  for (const wy of [2.36, 4.10]) {
    windowRow(body, 0, baseY + wy, -3.49, [-2.36, -0.78, 0.78, 2.36], 0.50, 0.66, "-z", { shutters: true });
  }
  archedDoorway(body, 0, baseY, -3.51, 1.02, 1.48, "-z", { step: false });

  // ---- TIER 2 (Stories 4–6, y = 6.30..11.12): Stepped Garden Residence + Twin Corner Belvedere Turrets ----
  const t2Y = baseY + t1H + 0.14;
  hangingGardenRing(body, 0, t2Y, -0.30, 6.84, 6.28, 0.44, 0.34);
  for (const sx of [-2.98, 2.98]) {
    cypressTree(body, sx, t2Y, -3.00, 2.02, false);
  }
  cedarPergola(body, 0, t2Y, 2.04, 2.68, 1.18, 1.24, true);

  const t2H = 4.78;
  timberFramedBox(body, 5.42, t2H, 4.68, 0, t2Y, -0.58, {
    wallColor: TINT.sandstoneWarm,
    midBeamY: 2.40,
    timberColor: PALETTE.stoneLight,
    quoins: true,
  });
  body.box(5.54, 0.24, 4.80, SUMER.lapisDeep, 0, t2Y + t2H - 0.24, -0.58);
  body.box(5.62, 0.10, 4.88, PALETTE.brass, 0, t2Y + t2H, -0.58);

  // Twin Symmetrical Flanking Corner Belvedere Turrets rising cleanly off Tier 2 shoulders!
  for (const sx of [-1, 1]) {
    const tx = sx * 2.52;
    const tz = 1.62;
    const turH = 4.02;
    timberFramedBox(body, 1.64, turH, 1.64, tx, t2Y, tz, {
      wallColor: PALETTE.plasterCream,
      midBeamY: 2.02,
      timberColor: PALETTE.stoneLight,
      quoins: true,
    });
    body.box(1.72, 0.18, 1.72, SUMER.lapisGlaze, tx, t2Y + turH - 0.18, tz);
    for (const wy of [0.58, 2.38]) {
      framedWindow(body, tx, t2Y + wy, tz + 0.82, 0.50, 0.62, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
      framedWindow(body, tx + sx * 0.82, t2Y + wy, tz, 0.48, 0.62, sx > 0 ? "+x" : "-x", { shutters: true });
    }
    hippedRoofWithEaves(body, roof, 1.64, t2Y + turH, 1.64, 1.06, tx, tz, {
      ridgeW: 0.24,
      ridgeD: 0.24,
      overhang: 0.36,
      corniceColor: PALETTE.stoneLight,
      ridgeColor: PALETTE.brass,
    });
    octa(body, 0.11, SUMER.brassBright, tx, t2Y + turH + 1.22, tz, 0.85, 1.35, 0.85);
  }

  // Tier 2 Central Grand Arched Noble Loggia + Shuttered Upper Gallery
  archedLoggiaBay(body, 0, t2Y + 0.22, 1.76, 3.20, 1.88, 5, "+z", { colRadius: 0.09, proj: 0.16, brassTrim: true });
  windowRow(body, 0, t2Y + 2.80, 1.76, [-1.14, 0, 1.14], 0.48, 0.68, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  for (const wy of [0.68, 2.80]) {
    windowRow(body, 0, t2Y + wy, -2.92, [-1.82, -0.60, 0.60, 1.82], 0.50, 0.66, "-z", { shutters: true });
    windowRow(body, 2.71, t2Y + wy, -0.82, [-1.05, 0.48], 0.48, 0.64, "+x", { shutters: true });
    windowRow(body, -2.71, t2Y + wy, -0.82, [-1.05, 0.48], 0.48, 0.64, "-x", { shutters: true });
  }

  // Rear (-Z) arched aristocratic loggia + balcony breaking up the 360° back facade!
  cantileverBalcony(body, 0, t2Y + 2.54, -2.92, 3.05, "-z", { hasFlowers: true, brassRail: true });
  cantileverBalcony(body, 0, baseY + 3.82, -3.49, 2.80, "-z", { hasFlowers: true, blossomColor: PALETTE.clothOchre });

  // ---- TIER 3 (Stories 7–8, y = 11.18..15.18): Stepped Manor Pavilion + Sweeping Hipped Tiled Roof ----
  const t3Y = t2Y + t2H + 0.10;
  hangingGardenRing(body, 0, t3Y, -0.58, 5.32, 4.58, 0.36, 0.28);

  const t3H = 2.74;
  timberFramedBox(body, 4.02, t3H, 3.48, 0, t3Y, -0.58, {
    wallColor: PALETTE.plasterCream,
    timberColor: PALETTE.stoneLight,
    quoins: true,
  });
  body.box(4.12, 0.22, 3.58, SUMER.lapisDeep, 0, t3Y + t3H - 0.22, -0.58);
  body.box(4.20, 0.09, 3.66, PALETTE.brass, 0, t3Y + t3H, -0.58);
  for (const f of ["+z", "-z", "+x", "-x"] as const) {
    const isZ = f === "+z" || f === "-z";
    const fx = f === "+x" ? 2.01 : f === "-x" ? -2.01 : 0;
    const fz = f === "+z" ? 1.16 : f === "-z" ? -2.32 : -0.58;
    windowRow(body, fx, t3Y + 0.72, fz, isZ ? [-1.14, 0, 1.14] : [-0.88, 0.88], 0.50, 0.96, f, {
      shutters: true,
      shutterColor: ACCENT.shutterBlue,
    });
  }
  hippedRoofWithEaves(body, roof, 4.02, t3Y + t3H + 0.06, 3.48, 1.42, 0, -0.58, {
    ridgeW: 1.92,
    ridgeD: 1.62,
    overhang: 0.54,
    corniceColor: PALETTE.stoneLight,
    ridgeColor: PALETTE.brass,
  });

  // ---- CROWN (y = 14.94..18.08 <= 18.2!): Open-Columned Ribbed Domed Belvedere + Animated Estate Pennant ----
  const cupBaseY = t3Y + t3H + 1.02;
  const finTop = sunlitBelvedereCupola(body, roof, 0, cupBaseY, -0.58, 1.02, 1.04, 0.86, {
    domed: true,
    brassTrim: true,
    lapisBase: true,
    finialH: 0.78,
  });
  const animated = buildRooftopPennant([0, finTop - 0.44, -0.58], 0.98);

  return finalizeClassicBundle("greatHouseL10", body, roof, { width: 8.0, depth: 8.0, height: 18.2 }, animated);
}

// ================================================================ 3. GUILD HALLS (L4 → L10)

/**
 * Shared sculptural foundation + ceremonial staircase + courtyard balustrades & braziers
 * continuing Original ERiDU `guildHallL3`'s unmistakable civic acropolis podium strictly inside `<= 9.8 × 9.2`.
 */
function guildAcropolisPodium(
  body: MeshComposer,
  roof: MeshComposer,
  w: number,
  d: number,
  podiumH: number,
  opts: {
    hasSteppedParapets?: boolean;
    bannerH?: number;
    crates?: boolean;
  } = {},
): number {
  const h1 = podiumH * 0.36;
  const h2 = podiumH * 0.34;
  const h3 = podiumH - h1 - h2;
  body.box(w, h1, d, PALETTE.stoneDark, 0, 0, 0);
  body.box(w - 0.42, h2, d - 0.42, PALETTE.stoneMid, 0, h1, 0);
  body.box(w - 0.84, h3, d - 0.84, PALETTE.stoneLight, 0, h1 + h2, 0);

  // Ceremonial 3-step grand front staircase with staggered widths/heights (zero coplanar clash with podium!)
  const frontZ = d * 0.5;
  body.box(4.80, h1 - 0.015, 0.56, PALETTE.stoneLight, 0, 0, frontZ - 0.04);
  body.box(4.35, h2 - 0.015, 0.42, PALETTE.stoneLight, 0, h1 - 0.015, frontZ - 0.22);
  body.box(3.90, h3 - 0.015, 0.30, PALETTE.stoneLight, 0, h1 + h2 - 0.03, frontZ - 0.40);

  // Flanking stone courtyard balustrade + brass braziers (no bright flame blobs, warm burnished brass bowls!)
  const balZ = frontZ - 0.62;
  for (const sx of [-1, 1]) {
    const bx = sx * (w * 0.34);
    body.box(1.72, 0.46, 0.22, PALETTE.stoneLight, bx, podiumH, balZ);
    body.box(1.80, 0.08, 0.28, PALETTE.stoneMid, bx, podiumH + 0.46, balZ);
    if (opts.hasSteppedParapets) {
      steppedParapet(body, bx, podiumH + 0.54, balZ, 1.18, 0.18, "x", PALETTE.plasterWarm, PALETTE.stoneLight);
    }
    const pierX = sx * 2.28;
    body.box(0.36, 0.66, 0.36, PALETTE.stoneLight, pierX, podiumH, balZ);
    body.cyl(0.20, 0.12, 0.20, 6, PALETTE.brass, pierX, podiumH + 0.66, balZ);
    octa(body, 0.12, SUMER.brassBright, pierX, podiumH + 0.94, balZ, 0.9, 1.25, 0.9);
  }

  // Twin vertical district heraldic banners (`roof` for agent district color!)
  const bH = opts.bannerH ?? 3.10;
  for (const sx of [-1, 1]) {
    const fx = sx * (w * 0.425);
    const fz = frontZ - 1.10;
    body.box(0.36, 0.24, 0.36, PALETTE.stoneLight, fx, podiumH, fz);
    body.cyl(0.05, 0.06, bH, 6, PALETTE.timberDark, fx, podiumH + 0.24, fz);
    body.box(0.64, 0.06, 0.06, PALETTE.brass, fx, podiumH + bH + 0.10, fz);
    roof.box(0.54, 1.38, 0.05, PALETTE.whiteRoofBase, fx, podiumH + bH - 1.30, fz + 0.04);
  }

  if (opts.crates !== false) {
    woodenCrate(body, w * 0.36, podiumH, frontZ - 1.88, 0.54, 0.14);
    woodenCrate(body, w * 0.41, podiumH, frontZ - 1.66, 0.44, -0.22);
  }

  return podiumH;
}

/**
 * Shared 8-column classical portico facade with gilded policy-tablet pediment & recessed bronze doors.
 */
function guildClassicalPortico(
  body: MeshComposer,
  roof: MeshComposer,
  baseY: number,
  porticoZ: number,
  hallFrontZ: number,
  colH: number,
  opts: {
    doubleTier?: boolean;
    upperColH?: number;
    spanW?: number;
  } = {},
): void {
  const spanW = opts.spanW ?? 7.10;
  // Ground 8 fluted classical columns
  for (let i = 0; i < 8; i++) {
    const cx = -spanW * 0.5 + (i / 7) * spanW;
    classicalColumn(body, cx, baseY, porticoZ, 0.14, colH);
  }
  const entD = Math.max(1.22, porticoZ - hallFrontZ + 0.44);
  const entZ = (porticoZ + hallFrontZ) * 0.5 + 0.14;
  body.box(spanW + 0.70, 0.36, entD, PALETTE.stoneLight, 0, baseY + colH, entZ);
  body.box(spanW + 0.80, 0.09, entD + 0.08, PALETTE.brass, 0, baseY + colH + 0.36, entZ);

  // Monumental recessed double bronze doors + central brass astragal molding
  archedDoorway(body, 0, baseY, hallFrontZ + 0.02, 1.62, Math.min(2.42, colH * 0.74), "+z", {
    frameColor: PALETTE.stoneLight,
    doorColor: ACCENT.bronzeDoor,
    step: false,
  });
  body.box(0.08, Math.min(2.30, colH * 0.70), 0.10, PALETTE.brass, 0, baseY + 0.04, hallFrontZ + 0.06);

  if (opts.doubleTier) {
    const t2Y = baseY + colH + 0.45;
    const uH = opts.upperColH ?? 2.15;
    const uSpan = spanW * 0.72;
    for (let i = 0; i < 6; i++) {
      const cx = -uSpan * 0.5 + (i / 5) * uSpan;
      classicalColumn(body, cx, t2Y, porticoZ - 0.14, 0.12, uH);
    }
    body.box(uSpan + 0.64, 0.32, entD * 0.88, PALETTE.stoneLight, 0, t2Y + uH, entZ - 0.08);
    overhangingGableRoof(body, roof, entD * 0.92, t2Y + uH + 0.32, uSpan + 0.60, 1.18, 0, entZ - 0.10, Math.PI * 0.5, {
      wallColor: PALETTE.plasterWarm,
      trimColor: PALETTE.stoneLight,
      eaveOver: 0.22,
      gableOver: 0.16,
      thickness: 0.13,
    });
    const pedZ = entZ - 0.10 + entD * 0.46 + 0.06;
    body.box(2.15, 0.52, 0.12, PALETTE.brass, 0, t2Y + uH + 0.44, pedZ);
    body.box(1.74, 0.08, 0.15, ACCENT.bronzeDoor, 0, t2Y + uH + 0.72, pedZ + 0.02);
    body.box(1.74, 0.08, 0.15, ACCENT.bronzeDoor, 0, t2Y + uH + 0.54, pedZ + 0.02);
  } else {
    const roofY = baseY + colH + 0.45;
    overhangingGableRoof(body, roof, entD + 0.06, roofY, spanW * 0.76, 1.24, 0, entZ - 0.04, Math.PI * 0.5, {
      wallColor: PALETTE.plasterWarm,
      trimColor: PALETTE.stoneLight,
      eaveOver: 0.22,
      gableOver: 0.16,
      thickness: 0.13,
    });
    const pedZ = entZ - 0.04 + entD * 0.50 + 0.08;
    body.box(2.10, 0.50, 0.12, PALETTE.brass, 0, roofY + 0.12, pedZ);
    body.box(1.70, 0.08, 0.15, ACCENT.bronzeDoor, 0, roofY + 0.40, pedZ + 0.02);
    body.box(1.70, 0.08, 0.15, ACCENT.bronzeDoor, 0, roofY + 0.22, pedZ + 0.02);
  }
}

/**
 * Cast bronze civic bell suspended cleanly inside an open columned belfry bell-chamber.
 */
function suspendedGuildBell(body: MeshComposer, x: number, ceilingY: number, z: number, scale = 1.0): void {
  body.box(0.56 * scale, 0.11 * scale, 0.14 * scale, PALETTE.timberDark, x, ceilingY - 0.16 * scale, z);
  body.cyl(0.05 * scale, 0.05 * scale, 0.24 * scale, 6, PALETTE.iron, x, ceilingY - 0.36 * scale, z);
  body.cyl(0.18 * scale, 0.34 * scale, 0.44 * scale, 8, TINT.bronzeBell, x, ceilingY - 0.76 * scale, z);
  body.cyl(0.37 * scale, 0.39 * scale, 0.08 * scale, 8, PALETTE.brass, x, ceilingY - 0.80 * scale, z);
  octa(body, 0.09 * scale, PALETTE.iron, x, ceilingY - 0.86 * scale, z);
}

/**
 * guildHallL4 — Grand Colonnaded Guild Exchange (9.4 × 8.8 × 11.0).
 * Evolves guildHallL3's 9.2u 8-column basilica with taller archive wings trimmed in subtle deep
 * royal lapis, a 2-tier columned Council Lantern Belfry with brass clockwork medallions, and
 * a fluttering rooftop civic pennant!
 */
function buildGuildHallL4(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  const baseY = guildAcropolisPodium(body, roof, 9.14, 8.38, 0.68, { hasSteppedParapets: true, bannerH: 3.15 });

  // Central Basilica Hall (`w = 5.10, d = 4.65, h = 4.68, z = -0.92`)
  const hallH = 4.68;
  timberFramedBox(body, 5.10, hallH, 4.65, 0, baseY, -0.92, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.56,
    lowerColor: PALETTE.stoneLight,
    timberColor: PALETTE.stoneMid,
    postSize: 0.24,
    quoins: true,
  });
  body.box(5.22, 0.24, 4.77, SUMER.lapisDeep, 0, baseY + hallH - 0.24, -0.92);
  for (const rwx of [-1.48, 0, 1.48]) {
    framedWindow(body, rwx, baseY + 2.28, -3.245, 0.62, 1.16, "-z", { sillColor: PALETTE.stoneLight });
  }
  for (const px of [-2.20, -0.74, 0.74, 2.20]) {
    body.box(0.24, 4.32, 0.14, PALETTE.stoneLight, px, baseY, -3.25);
  }
  hippedRoofWithEaves(body, roof, 5.10, baseY + hallH, 4.65, 1.38, 0, -0.92, {
    ridgeW: 3.00,
    ridgeD: 2.75,
    overhang: 0.44,
    corniceColor: PALETTE.stoneLight,
    ridgeColor: PALETTE.brass,
  });

  // Grand 8-Column Portico + Gilded Policy-Tablet Pediment + Bronze Doors
  guildClassicalPortico(body, roof, baseY, 2.58, 1.405, 3.36, { spanW: 6.96 });

  // Flanking Treasury & Royal-Lapis-Trimmed Archive Wings (`x = ±3.34`)
  for (const sx of [-1, 1]) {
    const wx = sx * 3.34;
    timberFramedBox(body, 2.02, 3.68, 4.92, wx, baseY, -0.78, {
      wallColor: PALETTE.plasterWarm,
      lowerStoneH: 1.40,
      lowerColor: PALETTE.stoneLight,
      timberColor: PALETTE.stoneMid,
      quoins: true,
    });
    body.box(2.10, 0.22, 5.00, SUMER.lapisGlaze, wx, baseY + 3.44, -0.78);
    hippedRoofWithEaves(body, roof, 2.02, baseY + 3.68, 4.92, 1.18, wx, -0.78, {
      ridgeW: 0.34,
      ridgeD: 3.00,
      overhang: 0.34,
      corniceColor: PALETTE.stoneLight,
    });
    for (const wz of [-2.02, -0.78, 0.46]) {
      framedWindow(body, wx + sx * 1.01, baseY + 2.04, wz, 0.52, 0.88, sx > 0 ? "+x" : "-x", {
        sillColor: PALETTE.stoneLight,
      });
    }
    framedWindow(body, wx, baseY + 2.04, -3.24, 0.56, 0.90, "-z", { sillColor: PALETTE.stoneLight });
  }

  // Raised 2-Tier Council Lantern Belfry (`y = 5.56..10.88 <= 11.0!`)
  const twY = baseY + hallH + 0.22;
  body.box(2.96, 1.34, 2.96, PALETTE.plasterCream, 0, twY, -0.92);
  body.box(3.08, 0.16, 3.08, PALETTE.stoneLight, 0, twY + 1.28, -0.92);
  brassClockDial(body, 0, twY + 0.68, -0.92 + 1.48, 0.46, "+z");
  brassClockDial(body, 0, twY + 0.68, -0.92 - 1.48, 0.46, "-z");
  brassClockDial(body, 1.48, twY + 0.68, -0.92, 0.46, "+x");
  brassClockDial(body, -1.48, twY + 0.68, -0.92, 0.46, "-x");

  // Open 8-column upper belfry stage with cast bronze guild bell, hipped tiled cap & animated pennant!
  const belfY = twY + 1.44;
  const belfH = 1.44;
  body.box(1.16, belfH - 0.16, 1.16, PALETTE.windowDark, 0, belfY, -0.92);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      classicalColumn(body, sx * 1.16, belfY, -0.92 + sz * 1.16, 0.11, belfH);
    }
    classicalColumn(body, sx * 1.16, belfY, -0.92, 0.095, belfH);
    classicalColumn(body, 0, belfY, -0.92 + sx * 1.16, 0.095, belfH);
  }
  suspendedGuildBell(body, 0, belfY + belfH, -0.92, 0.90);
  body.box(2.74, 0.18, 2.74, PALETTE.stoneLight, 0, belfY + belfH, -0.92);
  roof.hipRoof(3.06, 1.06, 3.06, 0.60, 0.60, PALETTE.whiteRoofBase, 0, belfY + belfH + 0.16, -0.92);

  const mastY = belfY + belfH + 1.20;
  body.cyl(0.34, 0.40, 0.14, 8, PALETTE.brass, 0, mastY, -0.92);
  body.cyl(0.055, 0.08, 0.72, 6, PALETTE.brass, 0, mastY + 0.14, -0.92);
  octa(body, 0.16, SUMER.brassBright, 0, mastY + 0.90, -0.92, 0.9, 1.35, 0.9);
  const animated = buildRooftopPennant([0, mastY + 0.58, -0.92], 1.12);

  return finalizeClassicBundle("guildHallL4", body, roof, { width: 9.4, depth: 8.8, height: 11.0 }, animated);
}

/**
 * guildHallL5 — Double-Portico Civic Basilica & Lapis Archive (9.5 × 8.9 × 12.6).
 * Introduces a grand double-tier classical portico, deep royal-lapis ground archive arcades
 * on the flanking wings, a tall stepped basilica clerestory, and a soaring square civic belfry!
 */
function buildGuildHallL5(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  const baseY = guildAcropolisPodium(body, roof, 9.24, 8.48, 0.72, { hasSteppedParapets: true, bannerH: 3.30 });

  // Central Tall 2-Tier Clerestory Basilica (`w = 5.18, d = 4.68, h = 5.92, z = -0.92`)
  const hallH = 5.92;
  timberFramedBox(body, 5.18, hallH, 4.68, 0, baseY, -0.92, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.72,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 3.66,
    timberColor: PALETTE.stoneMid,
    postSize: 0.24,
    quoins: true,
  });
  body.box(5.30, 0.26, 4.80, SUMER.lapisDeep, 0, baseY + hallH - 0.26, -0.92);
  for (const wy of [2.16, 4.18]) {
    windowRow(body, 0, baseY + wy, -3.26, [-1.52, 0, 1.52], 0.60, 0.96, "-z", { sillColor: PALETTE.stoneLight });
  }
  hippedRoofWithEaves(body, roof, 5.18, baseY + hallH, 4.68, 1.34, 0, -0.92, {
    ridgeW: 3.06,
    ridgeD: 2.80,
    overhang: 0.46,
    corniceColor: PALETTE.stoneLight,
    ridgeColor: PALETTE.brass,
  });

  // Grand Double-Tier Classical Portico (8 ground + 6 upper columns + gilded policy pediment!)
  guildClassicalPortico(body, roof, baseY, 2.62, 1.42, 3.34, { doubleTier: true, upperColH: 2.02, spanW: 7.06 });

  // Flanking Royal-Lapis-Arcaded Archive & Treasury Wings (`x = ±3.38`)
  for (const sx of [-1, 1]) {
    const wx = sx * 3.38;
    timberFramedBox(body, 2.08, 4.24, 5.02, wx, baseY, -0.78, {
      wallColor: PALETTE.plasterWarm,
      lowerStoneH: 1.66,
      lowerColor: SUMER.lapisDeep,
      midBeamY: 2.38,
      timberColor: PALETTE.stoneLight,
      quoins: true,
    });
    body.box(2.16, 0.10, 5.10, PALETTE.brass, wx, baseY + 1.66, -0.78);
    hippedRoofWithEaves(body, roof, 2.08, baseY + 4.24, 5.02, 1.24, wx, -0.78, {
      ridgeW: 0.36,
      ridgeD: 3.08,
      overhang: 0.34,
      corniceColor: PALETTE.stoneLight,
    });
    for (const wz of [-2.05, -0.78, 0.48]) {
      framedWindow(body, wx + sx * 1.04, baseY + 2.68, wz, 0.52, 0.94, sx > 0 ? "+x" : "-x", {
        sillColor: PALETTE.stoneLight,
      });
    }
    framedWindow(body, wx, baseY + 2.68, -3.29, 0.56, 0.94, "-z", { sillColor: PALETTE.stoneLight });
  }

  // Soaring Stepped Square Civic Belfry Tower (`y = 6.96..12.48 <= 12.6!`)
  const twY = baseY + hallH + 0.32;
  body.box(2.86, 1.50, 2.86, TINT.sandstoneWarm, 0, twY, -0.92);
  body.box(2.98, 0.16, 2.98, SUMER.lapisDeep, 0, twY + 1.34, -0.92);
  body.box(3.06, 0.10, 3.06, PALETTE.brass, 0, twY + 1.50, -0.92);
  for (const f of ["+z", "-z", "+x", "-x"] as const) {
    const cx = f === "+x" ? 1.43 : f === "-x" ? -1.43 : 0;
    const cz = f === "+z" ? -0.92 + 1.43 : f === "-z" ? -0.92 - 1.43 : -0.92;
    brassClockDial(body, cx, twY + 0.72, cz, 0.50, f);
  }

  // Open 8-Column Bell-Chamber with Suspended Cast Bronze Guild Bell!
  const belfY = twY + 1.60;
  const belfH = 1.54;
  body.box(1.14, belfH - 0.16, 1.14, PALETTE.windowDark, 0, belfY, -0.92);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      classicalColumn(body, sx * 1.12, belfY, -0.92 + sz * 1.12, 0.115, belfH);
    }
    classicalColumn(body, sx * 1.12, belfY, -0.92, 0.095, belfH);
    classicalColumn(body, 0, belfY, -0.92 + sx * 1.12, 0.095, belfH);
  }
  suspendedGuildBell(body, 0, belfY + belfH, -0.92, 0.96);
  body.box(2.68, 0.18, 2.68, PALETTE.stoneLight, 0, belfY + belfH, -0.92);
  roof.hipRoof(3.04, 1.04, 3.04, 0.54, 0.54, PALETTE.whiteRoofBase, 0, belfY + belfH + 0.16, -0.92);

  const mastY = belfY + belfH + 1.18;
  body.cyl(0.32, 0.38, 0.14, 8, PALETTE.brass, 0, mastY, -0.92);
  body.cyl(0.055, 0.08, 0.72, 6, PALETTE.brass, 0, mastY + 0.14, -0.92);
  octa(body, 0.16, SUMER.brassBright, 0, mastY + 0.90, -0.92, 0.9, 1.35, 0.9);
  const animated = buildRooftopPennant([0, mastY + 0.58, -0.92], 1.14);

  return finalizeClassicBundle("guildHallL5", body, roof, { width: 9.5, depth: 8.9, height: 12.6 }, animated);
}

/**
 * guildHallL6 — Stepped Civic Exchange with Twin Lapis Archive Pavilions (9.6 × 9.0 × 14.4).
 * Elevates both archive wings into twin stepped royal-lapis & cream pavilions framing a soaring
 * octagonal colonnaded Council Dome & Lantern Tower crowned by a fluttering guild pennant!
 */
function buildGuildHallL6(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  const baseY = guildAcropolisPodium(body, roof, 9.36, 8.58, 0.74, { hasSteppedParapets: true, bannerH: 3.40 });

  // Central 2-Tier Stepped Basilica Hall (`y = 0.74..8.40`)
  const h1 = 4.65;
  timberFramedBox(body, 5.26, h1, 4.72, 0, baseY, -0.92, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.72,
    lowerColor: PALETTE.stoneLight,
    timberColor: PALETTE.stoneMid,
    postSize: 0.24,
    quoins: true,
  });
  body.box(5.38, 0.26, 4.84, SUMER.lapisDeep, 0, baseY + h1 - 0.26, -0.92);
  windowRow(body, 0, baseY + 2.38, -3.28, [-1.56, 0, 1.56], 0.62, 1.12, "-z", { sillColor: PALETTE.stoneLight });

  // Stepped Basilica Tier 2 Clerestory Gallery (`y = 5.39..8.14`)
  const h2Y = baseY + h1;
  const h2 = 2.75;
  timberFramedBox(body, 4.32, h2, 3.86, 0, h2Y, -0.92, {
    wallColor: TINT.sandstoneWarm,
    timberColor: PALETTE.stoneLight,
    quoins: true,
  });
  body.box(4.44, 0.22, 3.98, SUMER.lapisGlaze, 0, h2Y + h2 - 0.22, -0.92);
  body.box(4.52, 0.10, 4.06, PALETTE.brass, 0, h2Y + h2, -0.92);
  windowRow(body, 0, h2Y + 0.88, -2.85, [-1.24, 0, 1.24], 0.56, 1.04, "-z", { sillColor: PALETTE.stoneLight });
  windowRow(body, 2.16, h2Y + 0.88, -0.92, [-1.02, 1.02], 0.52, 1.00, "+x", { sillColor: PALETTE.stoneLight });
  windowRow(body, -2.16, h2Y + 0.88, -0.92, [-1.02, 1.02], 0.52, 1.00, "-x", { sillColor: PALETTE.stoneLight });
  hippedRoofWithEaves(body, roof, 4.32, h2Y + h2 + 0.08, 3.86, 1.18, 0, -0.92, {
    ridgeW: 2.52,
    ridgeD: 2.32,
    overhang: 0.44,
    corniceColor: PALETTE.stoneLight,
    ridgeColor: PALETTE.brass,
  });

  // Grand Double-Tier Classical Portico
  guildClassicalPortico(body, roof, baseY, 2.66, 1.44, 3.36, { doubleTier: true, upperColH: 2.08, spanW: 7.16 });

  // Flanking Twin Stepped Royal-Lapis Archive Pavilions (`x = ±3.42`, two distinct roofed tiers!)
  for (const sx of [-1, 1]) {
    const wx = sx * 3.42;
    timberFramedBox(body, 2.14, 4.46, 5.10, wx, baseY, -0.78, {
      wallColor: PALETTE.plasterWarm,
      lowerStoneH: 1.76,
      lowerColor: SUMER.lapisDeep,
      midBeamY: 2.56,
      timberColor: PALETTE.stoneLight,
      quoins: true,
    });
    body.box(2.22, 0.10, 5.18, PALETTE.brass, wx, baseY + 1.76, -0.78);
    for (const wz of [-2.08, -0.78, 0.52]) {
      framedWindow(body, wx + sx * 1.07, baseY + 2.82, wz, 0.52, 0.96, sx > 0 ? "+x" : "-x", {
        sillColor: PALETTE.stoneLight,
      });
    }
    framedWindow(body, wx, baseY + 2.82, -3.33, 0.56, 0.96, "-z", { sillColor: PALETTE.stoneLight });
    // Emerald garden ledge + subordinate stepped Archive Pavilion atop each wing (`y = 5.20..8.62`)
    const pY = baseY + 4.46;
    terracePlanter(body, wx, pY, 1.46, 1.88, 0.44, true);
    timberFramedBox(body, 1.72, 2.04, 2.66, wx, pY, -1.16, {
      wallColor: PALETTE.plasterCream,
      timberColor: PALETTE.stoneLight,
      quoins: false,
    });
    body.box(1.80, 0.18, 2.74, SUMER.lapisDeep, wx, pY + 1.86, -1.16);
    framedWindow(body, wx, pY + 0.62, 0.17, 0.54, 0.78, "+z", { sillColor: PALETTE.stoneLight });
    framedWindow(body, wx + sx * 0.86, pY + 0.62, -1.16, 0.56, 0.78, sx > 0 ? "+x" : "-x", {
      sillColor: PALETTE.stoneLight,
    });
    hippedRoofWithEaves(body, roof, 1.72, pY + 2.04, 2.66, 0.98, wx, -1.16, {
      ridgeW: 0.30,
      ridgeD: 1.24,
      overhang: 0.34,
      corniceColor: PALETTE.stoneLight,
      ridgeColor: PALETTE.brass,
    });
    octa(body, 0.12, SUMER.brassBright, wx, pY + 3.16, -1.16, 0.85, 1.35, 0.85);
  }

  // Octagonal Colonnaded Council Drum + Ribbed Tiled Sanctuary Dome + Cupola (`y = 8.98..14.22 <= 14.4!`)
  const drumY = h2Y + h2 + 0.76;
  body.cyl(1.68, 1.76, 1.42, 8, PALETTE.plasterCream, 0, drumY, -0.92, 0, Math.PI / 8);
  body.cyl(1.80, 1.72, 0.16, 8, PALETTE.brass, 0, drumY + 1.38, -0.92, 0, Math.PI / 8);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    centeredBox(body, 0.44, 0.82, 0.10, PALETTE.windowDark, Math.sin(a) * 1.66, drumY + 0.68, -0.92 + Math.cos(a) * 1.66, 0, a, 0);
    const pa = a + Math.PI / 8;
    centeredBox(body, 0.16, 1.36, 0.18, PALETTE.stoneLight, Math.sin(pa) * 1.72, drumY + 0.68, -0.92 + Math.cos(pa) * 1.72, 0, pa, 0);
  }
  const domeY = drumY + 1.52;
  roof.dome(1.74, 8, PALETTE.whiteRoofBase, 0, domeY, -0.92, 0.88);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    centeredBox(body, 0.11, 0.88, 0.10, PALETTE.stoneLight, Math.sin(a) * 1.56, domeY + 0.42, -0.92 + Math.cos(a) * 1.56, -0.34, a, 0);
    centeredBox(body, 0.10, 0.86, 0.10, PALETTE.brass, Math.sin(a) * 1.04, domeY + 1.08, -0.92 + Math.cos(a) * 1.04, -0.94, a, 0);
  }

  // Sunlit Open-Columned Lantern Cupola + Animated Guild Pennant (`y = 11.96..14.24 <= 14.4!`)
  const cupFinTop = sunlitBelvedereCupola(body, roof, 0, domeY + 1.44, -0.92, 0.68, 0.72, 0.56, {
    domed: false,
    brassTrim: true,
    lapisBase: true,
    finialH: 0.74,
  });
  const animated = buildRooftopPennant([0, cupFinTop - 0.44, -0.92], 1.18);

  return finalizeClassicBundle("guildHallL6", body, roof, { width: 9.6, depth: 9.0, height: 14.4 }, animated);
}

/**
 * guildHallL7 — Clockwork Belfry Guild Exchange (9.65 × 9.05 × 16.2).
 * Introduces the unmistakable tall Mesopotamian Brass Clockwork Belfry Tower rising above the
 * stepped double-portico basilica — featuring 4 ornate circular brass astronomical clock dials,
 * an open columned bell-chamber housing a cast bronze guild bell, tiled spire & fluttering pennant!
 */
function buildGuildHallL7(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  const baseY = guildAcropolisPodium(body, roof, 9.40, 8.64, 0.76, { hasSteppedParapets: true, bannerH: 3.50 });

  // Central 2-Tier Stepped Basilica Hall (`y = 0.76..9.05`)
  const h1 = 4.86;
  timberFramedBox(body, 5.32, h1, 4.78, 0, baseY, -0.92, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.78,
    lowerColor: PALETTE.stoneLight,
    timberColor: PALETTE.stoneMid,
    postSize: 0.24,
    quoins: true,
  });
  body.box(5.44, 0.26, 4.90, SUMER.lapisDeep, 0, baseY + h1 - 0.26, -0.92);
  windowRow(body, 0, baseY + 2.46, -3.31, [-1.58, 0, 1.58], 0.62, 1.16, "-z", { sillColor: PALETTE.stoneLight });

  const h2Y = baseY + h1;
  const h2 = 3.12;
  timberFramedBox(body, 4.44, h2, 3.96, 0, h2Y, -0.92, {
    wallColor: TINT.sandstoneWarm,
    timberColor: PALETTE.stoneLight,
    quoins: true,
  });
  body.box(4.56, 0.24, 4.08, SUMER.lapisGlaze, 0, h2Y + h2 - 0.24, -0.92);
  body.box(4.64, 0.10, 4.16, PALETTE.brass, 0, h2Y + h2, -0.92);
  windowRow(body, 0, h2Y + 1.04, -2.90, [-1.28, 0, 1.28], 0.56, 1.12, "-z", { sillColor: PALETTE.stoneLight });
  windowRow(body, 2.22, h2Y + 1.04, -0.92, [-1.06, 1.06], 0.54, 1.08, "+x", { sillColor: PALETTE.stoneLight });
  windowRow(body, -2.22, h2Y + 1.04, -0.92, [-1.06, 1.06], 0.54, 1.08, "-x", { sillColor: PALETTE.stoneLight });
  hippedRoofWithEaves(body, roof, 4.44, h2Y + h2 + 0.08, 3.96, 1.24, 0, -0.92, {
    ridgeW: 2.86,
    ridgeD: 2.66,
    overhang: 0.46,
    corniceColor: PALETTE.stoneLight,
    ridgeColor: PALETTE.brass,
  });

  // Grand Double-Tier Classical Portico
  guildClassicalPortico(body, roof, baseY, 2.70, 1.47, 3.42, { doubleTier: true, upperColH: 2.18, spanW: 7.22 });

  // Flanking Stepped Royal-Lapis Archive Wings with Upper Colonnaded Loggias (`x = ±3.44`)
  for (const sx of [-1, 1]) {
    const wx = sx * 3.44;
    timberFramedBox(body, 2.16, 4.78, 5.14, wx, baseY, -0.78, {
      wallColor: PALETTE.plasterWarm,
      lowerStoneH: 1.82,
      lowerColor: SUMER.lapisDeep,
      midBeamY: 2.72,
      timberColor: PALETTE.stoneLight,
      quoins: true,
    });
    body.box(2.24, 0.10, 5.22, PALETTE.brass, wx, baseY + 1.82, -0.78);
    for (const wz of [-2.08, -0.78, 0.52]) {
      framedWindow(body, wx + sx * 1.08, baseY + 3.04, wz, 0.54, 1.02, sx > 0 ? "+x" : "-x", {
        sillColor: PALETTE.stoneLight,
      });
    }
    framedWindow(body, wx, baseY + 3.04, -3.35, 0.56, 1.02, "-z", { sillColor: PALETTE.stoneLight });

    const pY = baseY + 4.78;
    terracePlanter(body, wx, pY, 1.48, 1.92, 0.44, true);
    timberFramedBox(body, 1.76, 2.28, 2.74, wx, pY, -1.16, {
      wallColor: PALETTE.plasterCream,
      timberColor: PALETTE.stoneLight,
      quoins: false,
    });
    body.box(1.84, 0.20, 2.82, SUMER.lapisDeep, wx, pY + 2.08, -1.16);
    archedLoggiaBay(body, wx, pY + 0.18, 0.21, 1.42, 1.56, 3, "+z", { colRadius: 0.075, proj: 0.12 });
    framedWindow(body, wx + sx * 0.88, pY + 0.72, -1.16, 0.56, 0.86, sx > 0 ? "+x" : "-x", {
      sillColor: PALETTE.stoneLight,
    });
    hippedRoofWithEaves(body, roof, 1.76, pY + 2.28, 2.74, 1.02, wx, -1.16, {
      ridgeW: 0.30,
      ridgeD: 1.32,
      overhang: 0.36,
      corniceColor: PALETTE.stoneLight,
      ridgeColor: PALETTE.brass,
    });
    octa(body, 0.12, SUMER.brassBright, wx, pY + 3.44, -1.16, 0.85, 1.35, 0.85);
  }

  // ---- SIGNATURE TALL TERRACED BRASS CLOCKWORK BELFRY TOWER (`y = 9.42..16.06 <= 16.2!`) ----
  const bBaseY = h2Y + h2 + 0.68;
  // Clock-Dial Stage (2.78 × 2.24 × 2.78) with 4 ornate burnished-brass astronomical clock dials!
  timberFramedBox(body, 2.78, 2.24, 2.78, 0, bBaseY, -0.92, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 0.58,
    lowerColor: SUMER.lapisDeep,
    timberColor: PALETTE.stoneLight,
    quoins: true,
  });
  body.box(2.94, 0.16, 2.94, PALETTE.stoneLight, 0, bBaseY + 2.14, -0.92);
  body.box(3.02, 0.10, 3.02, PALETTE.brass, 0, bBaseY + 2.30, -0.92);
  for (const f of ["+z", "-z", "+x", "-x"] as const) {
    const cx = f === "+x" ? 1.39 : f === "-x" ? -1.39 : 0;
    const cz = f === "+z" ? -0.92 + 1.39 : f === "-z" ? -0.92 - 1.39 : -0.92;
    brassClockDial(body, cx, bBaseY + 1.32, cz, 0.60, f);
  }

  // Open 8-Column Bell-Chamber housing a Suspended Cast Bronze Guild Bell! (`y = 11.82..13.56`)
  const bellY = bBaseY + 2.40;
  const bellH = 1.72;
  body.box(1.16, bellH - 0.16, 1.16, PALETTE.windowDark, 0, bellY, -0.92);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      classicalColumn(body, sx * 1.12, bellY, -0.92 + sz * 1.12, 0.12, bellH);
    }
    classicalColumn(body, sx * 1.12, bellY, -0.92, 0.10, bellH);
    classicalColumn(body, 0, bellY, -0.92 + sx * 1.12, 0.10, bellH);
  }
  suspendedGuildBell(body, 0, bellY + bellH, -0.92, 1.04);
  body.box(2.74, 0.18, 2.74, PALETTE.stoneLight, 0, bellY + bellH, -0.92);
  body.box(2.84, 0.08, 2.84, PALETTE.brass, 0, bellY + bellH + 0.18, -0.92);

  // Overhanging Tiled Belfry Spire + Animated Guild Pennant (`apex ~16.06 <= 16.2!`)
  roof.hipRoof(3.04, 1.06, 3.04, 0.50, 0.50, PALETTE.whiteRoofBase, 0, bellY + bellH + 0.24, -0.92);
  const mastY = bellY + bellH + 1.28;
  body.cyl(0.32, 0.38, 0.14, 8, PALETTE.brass, 0, mastY, -0.92);
  body.cyl(0.055, 0.08, 0.78, 6, PALETTE.brass, 0, mastY + 0.14, -0.92);
  octa(body, 0.17, SUMER.brassBright, 0, mastY + 0.96, -0.92, 0.9, 1.35, 0.9);
  const animated = buildRooftopPennant([0, mastY + 0.64, -0.92], 1.20);

  return finalizeClassicBundle("guildHallL7", body, roof, { width: 9.65, depth: 9.05, height: 16.2 }, animated);
}

/**
 * guildHallL8 — Grand Mesopotamian Civic Basilica & Astrolabe Belfry (9.7 × 9.1 × 17.8).
 * Elevates the civic exchange into an iconic 3-story royal-lapis & sandstone basilica with
 * stepped tiled pavilions, a brass clockwork octagonal drum, and a crowning animated orbiting
 * gilded brass `buildArmillarySphere`!
 */
function buildGuildHallL8(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  const baseY = guildAcropolisPodium(body, roof, 9.46, 8.70, 0.78, { hasSteppedParapets: true, bannerH: 3.60 });

  // Central Stepped Basilica Tier 1 (`y = 0.78..5.90`) + Tier 2 (`y = 5.90..9.48`)
  const h1 = 5.12;
  timberFramedBox(body, 5.40, h1, 4.82, 0, baseY, -0.94, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.84,
    lowerColor: PALETTE.stoneLight,
    timberColor: PALETTE.stoneMid,
    postSize: 0.24,
    quoins: true,
  });
  body.box(5.52, 0.28, 4.94, SUMER.lapisDeep, 0, baseY + h1 - 0.28, -0.94);
  windowRow(body, 0, baseY + 2.60, -3.35, [-1.62, 0, 1.62], 0.64, 1.22, "-z", { sillColor: PALETTE.stoneLight });

  const h2Y = baseY + h1;
  const h2 = 3.54;
  timberFramedBox(body, 4.54, h2, 4.04, 0, h2Y, -0.94, {
    wallColor: TINT.sandstoneWarm,
    midBeamY: 1.78,
    timberColor: PALETTE.stoneLight,
    quoins: true,
  });
  body.box(4.66, 0.24, 4.16, SUMER.lapisGlaze, 0, h2Y + h2 - 0.24, -0.94);
  body.box(4.74, 0.10, 4.24, PALETTE.brass, 0, h2Y + h2, -0.94);
  windowRow(body, 0, h2Y + 1.28, -2.96, [-1.32, 0, 1.32], 0.58, 1.18, "-z", { sillColor: PALETTE.stoneLight });
  windowRow(body, 2.27, h2Y + 1.28, -0.94, [-1.08, 1.08], 0.56, 1.14, "+x", { sillColor: PALETTE.stoneLight });
  windowRow(body, -2.27, h2Y + 1.28, -0.94, [-1.08, 1.08], 0.56, 1.14, "-x", { sillColor: PALETTE.stoneLight });
  hippedRoofWithEaves(body, roof, 4.54, h2Y + h2 + 0.08, 4.04, 1.28, 0, -0.94, {
    ridgeW: 2.94,
    ridgeD: 2.74,
    overhang: 0.48,
    corniceColor: PALETTE.stoneLight,
    ridgeColor: PALETTE.brass,
  });

  // Grand Double-Tier 8-Column Portico
  guildClassicalPortico(body, roof, baseY, 2.74, 1.47, 3.52, { doubleTier: true, upperColH: 2.26, spanW: 7.28 });

  // Flanking 3-Story Royal-Lapis & Cream Archive Wings (`x = ±3.46`) + Stepped Archive Pavilions
  for (const sx of [-1, 1]) {
    const wx = sx * 3.46;
    timberFramedBox(body, 2.18, 5.14, 5.18, wx, baseY, -0.80, {
      wallColor: PALETTE.plasterWarm,
      lowerStoneH: 1.92,
      lowerColor: SUMER.lapisDeep,
      midBeamY: 3.16,
      timberColor: PALETTE.stoneLight,
      quoins: true,
    });
    body.box(2.26, 0.10, 5.26, PALETTE.brass, wx, baseY + 1.92, -0.80);
    for (const wz of [-2.10, -0.80, 0.50]) {
      framedWindow(body, wx + sx * 1.09, baseY + 3.42, wz, 0.54, 1.06, sx > 0 ? "+x" : "-x", {
        sillColor: PALETTE.stoneLight,
      });
    }
    framedWindow(body, wx, baseY + 3.42, -3.39, 0.58, 1.06, "-z", { sillColor: PALETTE.stoneLight });

    const pY = baseY + 5.14;
    cypressTree(body, wx, pY, 1.38, 1.88, true);
    timberFramedBox(body, 1.80, 2.52, 2.82, wx, pY, -1.16, {
      wallColor: PALETTE.plasterCream,
      timberColor: PALETTE.stoneLight,
      quoins: true,
    });
    body.box(1.88, 0.22, 2.90, SUMER.lapisDeep, wx, pY + 2.30, -1.16);
    archedLoggiaBay(body, wx, pY + 0.18, 0.25, 1.46, 1.66, 3, "+z", { colRadius: 0.08, proj: 0.12, brassTrim: true });
    framedWindow(body, wx + sx * 0.90, pY + 0.82, -1.16, 0.56, 0.92, sx > 0 ? "+x" : "-x", {
      sillColor: PALETTE.stoneLight,
    });
    hippedRoofWithEaves(body, roof, 1.80, pY + 2.52, 2.82, 1.08, wx, -1.16, {
      ridgeW: 0.32,
      ridgeD: 1.38,
      overhang: 0.36,
      corniceColor: PALETTE.stoneLight,
      ridgeColor: PALETTE.brass,
    });
    octa(body, 0.13, SUMER.brassBright, wx, pY + 3.74, -1.16, 0.85, 1.35, 0.85);
  }

  // ---- STEPPED CLOCKWORK BELFRY + OCTAGONAL DOME + ANIMATED ARMILLARY SPHERE (`apex ~17.68 <= 17.8!`) ----
  const bBaseY = h2Y + h2 + 0.68;
  timberFramedBox(body, 2.84, 2.26, 2.84, 0, bBaseY, -0.94, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 0.60,
    lowerColor: SUMER.lapisDeep,
    timberColor: PALETTE.stoneLight,
    quoins: true,
  });
  body.box(3.00, 0.16, 3.00, PALETTE.stoneLight, 0, bBaseY + 2.16, -0.94);
  body.box(3.08, 0.10, 3.08, PALETTE.brass, 0, bBaseY + 2.32, -0.94);
  for (const f of ["+z", "-z", "+x", "-x"] as const) {
    const cx = f === "+x" ? 1.42 : f === "-x" ? -1.42 : 0;
    const cz = f === "+z" ? -0.94 + 1.42 : f === "-z" ? -0.94 - 1.42 : -0.94;
    brassClockDial(body, cx, bBaseY + 1.34, cz, 0.60, f);
  }

  // Octagonal Colonnaded Belfry Drum + Ribbed Tiled Dome
  const drumY = bBaseY + 2.42;
  body.cyl(1.36, 1.44, 1.26, 8, PALETTE.windowDark, 0, drumY, -0.94, 0, Math.PI / 8);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    classicalColumn(body, Math.sin(a) * 1.32, drumY, -0.94 + Math.cos(a) * 1.32, 0.10, 1.26);
  }
  body.cyl(1.56, 1.46, 0.14, 8, PALETTE.stoneLight, 0, drumY + 1.24, -0.94, 0, Math.PI / 8);
  body.cyl(1.62, 1.56, 0.08, 8, PALETTE.brass, 0, drumY + 1.38, -0.94, 0, Math.PI / 8);
  const domeY = drumY + 1.44;
  roof.dome(1.48, 8, PALETTE.whiteRoofBase, 0, domeY, -0.94, 0.80);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    centeredBox(body, 0.09, 0.82, 0.09, PALETTE.brass, Math.sin(a) * 1.26, domeY + 0.38, -0.94 + Math.cos(a) * 1.26, -0.44, a, 0);
  }

  // Brass Observatory Pedestal + Orbiting Gilded Brass Armillary Sphere (`spinY`, apex ~17.68 <= 17.8!)
  const pedY = domeY + 1.12;
  body.cyl(0.54, 0.64, 0.20, 8, SUMER.lapisDeep, 0, pedY, -0.94, 0, Math.PI / 8);
  body.cyl(0.42, 0.48, 0.20, 8, PALETTE.brass, 0, pedY + 0.20, -0.94, 0, Math.PI / 8);
  const animated = buildArmillarySphere(0.88, [0, pedY + 1.30, -0.94]);

  return finalizeClassicBundle("guildHallL8", body, roof, { width: 9.7, depth: 9.1, height: 17.8 }, animated);
}

/**
 * guildHallL9 — Imperial Stepped Civic Exchange & Twin Archive Complex (9.75 × 9.15 × 19.5).
 * 3-tier monumental stepped civic basilica framed by emerald hanging-garden ledges and twin tall
 * royal-lapis archive pavilions, rising to a majestic brass clockwork belfry & orbiting armillary!
 */
function buildGuildHallL9(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  const baseY = guildAcropolisPodium(body, roof, 9.52, 8.78, 0.80, { hasSteppedParapets: true, bannerH: 3.70 });

  // ---- CENTRAL 3-TIER STEPPED CIVIC BASILICA (`y = 0.80..11.20`) ----
  // Tier 1 Base Hall (y = 0.80..5.72)
  const h1 = 4.92;
  timberFramedBox(body, 5.46, h1, 4.86, 0, baseY, -0.94, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.80,
    lowerColor: PALETTE.stoneLight,
    timberColor: PALETTE.stoneMid,
    postSize: 0.24,
    quoins: true,
  });
  body.box(5.58, 0.26, 4.98, SUMER.lapisDeep, 0, baseY + h1 - 0.26, -0.94);
  windowRow(body, 0, baseY + 2.50, -3.37, [-1.64, 0, 1.64], 0.64, 1.16, "-z", { sillColor: PALETTE.stoneLight });

  // Tier 2 Colonnaded Council Gallery (`y = 5.72..8.78`)
  const h2Y = baseY + h1;
  const h2 = 3.06;
  timberFramedBox(body, 4.72, h2, 4.18, 0, h2Y, -0.94, {
    wallColor: TINT.sandstoneWarm,
    timberColor: PALETTE.stoneLight,
    quoins: true,
  });
  body.box(4.84, 0.22, 4.30, SUMER.lapisDeep, 0, h2Y + h2 - 0.22, -0.94);
  body.box(4.92, 0.10, 4.38, PALETTE.brass, 0, h2Y + h2, -0.94);
  archedLoggiaBay(body, 0, h2Y + 0.20, 1.15, 3.68, 2.02, 5, "+z", { colRadius: 0.095, proj: 0.16, brassTrim: true });
  windowRow(body, 0, h2Y + 1.04, -3.03, [-1.36, 0, 1.36], 0.58, 1.10, "-z", { sillColor: PALETTE.stoneLight });
  windowRow(body, 2.36, h2Y + 1.04, -0.94, [-1.12, 1.12], 0.56, 1.06, "+x", { sillColor: PALETTE.stoneLight });
  windowRow(body, -2.36, h2Y + 1.04, -0.94, [-1.12, 1.12], 0.56, 1.06, "-x", { sillColor: PALETTE.stoneLight });

  // Tier 3 Stepped Council Pavilion (`y = 8.88..11.86`)
  const h3Y = h2Y + h2 + 0.10;
  hangingGardenRing(body, 0, h3Y, -0.94, 4.66, 4.12, 0.34, 0.26);
  const h3 = 1.92;
  timberFramedBox(body, 3.82, h3, 3.44, 0, h3Y, -0.94, {
    wallColor: PALETTE.plasterCream,
    timberColor: PALETTE.stoneLight,
    quoins: true,
  });
  body.box(3.94, 0.18, 3.56, SUMER.lapisGlaze, 0, h3Y + h3 - 0.18, -0.94);
  for (const f of ["+z", "-z", "+x", "-x"] as const) {
    const isZ = f === "+z" || f === "-z";
    const fx = f === "+x" ? 1.91 : f === "-x" ? -1.91 : 0;
    const fz = f === "+z" ? -0.94 + 1.72 : f === "-z" ? -0.94 - 1.72 : -0.94;
    windowRow(body, fx, h3Y + 0.50, fz, isZ ? [-1.06, 0, 1.06] : [-0.84, 0.84], 0.50, 0.80, f, {
      sillColor: PALETTE.stoneLight,
    });
  }
  hippedRoofWithEaves(body, roof, 3.82, h3Y + h3, 3.44, 1.12, 0, -0.94, {
    ridgeW: 2.54,
    ridgeD: 2.38,
    overhang: 0.48,
    corniceColor: PALETTE.stoneLight,
    ridgeColor: PALETTE.brass,
  });

  // Grand Double-Tier Classical Front Portico
  guildClassicalPortico(body, roof, baseY, 2.78, 1.49, 3.56, { doubleTier: true, upperColH: 2.30, spanW: 7.36 });

  // Flanking Twin Tall Royal-Lapis Archive Pavilions (`x = ±3.48`, apex ~10.8)
  for (const sx of [-1, 1]) {
    const wx = sx * 3.48;
    timberFramedBox(body, 2.20, 5.42, 5.22, wx, baseY, -0.80, {
      wallColor: PALETTE.plasterWarm,
      lowerStoneH: 2.02,
      lowerColor: SUMER.lapisDeep,
      midBeamY: 3.36,
      timberColor: PALETTE.stoneLight,
      quoins: true,
    });
    body.box(2.28, 0.10, 5.30, PALETTE.brass, wx, baseY + 2.02, -0.80);
    for (const wz of [-2.12, -0.80, 0.52]) {
      framedWindow(body, wx + sx * 1.10, baseY + 3.64, wz, 0.54, 1.10, sx > 0 ? "+x" : "-x", {
        sillColor: PALETTE.stoneLight,
      });
    }
    framedWindow(body, wx, baseY + 3.64, -3.41, 0.58, 1.10, "-z", { sillColor: PALETTE.stoneLight });

    const pY = baseY + 5.42;
    terracePlanter(body, wx, pY, 1.46, 1.94, 0.46, true);
    cypressTree(body, wx, pY, 0.86, 1.82, true);
    timberFramedBox(body, 1.84, 3.24, 2.90, wx, pY, -1.16, {
      wallColor: PALETTE.plasterCream,
      midBeamY: 1.62,
      timberColor: PALETTE.stoneLight,
      quoins: true,
    });
    body.box(1.92, 0.24, 2.98, SUMER.lapisDeep, wx, pY + 3.00, -1.16);
    archedLoggiaBay(body, wx, pY + 0.18, 0.29, 1.48, 1.46, 3, "+z", { colRadius: 0.08, proj: 0.12 });
    framedWindow(body, wx, pY + 1.92, 0.29, 0.56, 0.78, "+z", { sillColor: PALETTE.stoneLight });
    for (const wy of [0.58, 1.92]) {
      framedWindow(body, wx + sx * 0.92, pY + wy, -1.16, 0.56, 0.82, sx > 0 ? "+x" : "-x", {
        sillColor: PALETTE.stoneLight,
      });
    }
    hippedRoofWithEaves(body, roof, 1.84, pY + 3.24, 2.90, 1.12, wx, -1.16, {
      ridgeW: 0.34,
      ridgeD: 1.42,
      overhang: 0.38,
      corniceColor: PALETTE.stoneLight,
      ridgeColor: PALETTE.brass,
    });
    octa(body, 0.14, SUMER.brassBright, wx, pY + 4.52, -1.16, 0.85, 1.35, 0.85);
  }

  // ---- SOARING BRASS CLOCKWORK BELFRY & OBSERVATORY SPIRE (`apex ~19.38 <= 19.5!`) ----
  const bBaseY = h3Y + h3 + 0.72;
  // Clock Stage
  timberFramedBox(body, 2.66, 2.24, 2.66, 0, bBaseY, -0.94, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 0.60,
    lowerColor: SUMER.lapisDeep,
    timberColor: PALETTE.stoneLight,
    quoins: true,
  });
  body.box(2.82, 0.16, 2.82, PALETTE.stoneLight, 0, bBaseY + 2.14, -0.94);
  body.box(2.90, 0.10, 2.90, PALETTE.brass, 0, bBaseY + 2.30, -0.94);
  for (const f of ["+z", "-z", "+x", "-x"] as const) {
    const cx = f === "+x" ? 1.33 : f === "-x" ? -1.33 : 0;
    const cz = f === "+z" ? -0.94 + 1.33 : f === "-z" ? -0.94 - 1.33 : -0.94;
    brassClockDial(body, cx, bBaseY + 1.32, cz, 0.60, f);
  }

  // Open Octagonal Bell-Chamber + Cast Bronze Bell + Ribbed Tiled Cupola
  const bellY = bBaseY + 2.40;
  const bellH = 1.44;
  body.cyl(1.16, 1.24, bellH - 0.16, 8, PALETTE.windowDark, 0, bellY, -0.94, 0, Math.PI / 8);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    classicalColumn(body, Math.sin(a) * 1.26, bellY, -0.94 + Math.cos(a) * 1.26, 0.095, bellH);
  }
  suspendedGuildBell(body, 0, bellY + bellH, -0.94, 0.96);
  body.cyl(1.50, 1.40, 0.14, 8, PALETTE.stoneLight, 0, bellY + bellH, -0.94, 0, Math.PI / 8);
  body.cyl(1.56, 1.50, 0.08, 8, PALETTE.brass, 0, bellY + bellH + 0.14, -0.94, 0, Math.PI / 8);

  const domeY = bellY + bellH + 0.20;
  roof.dome(1.44, 8, PALETTE.whiteRoofBase, 0, domeY, -0.94, 0.80);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    centeredBox(body, 0.09, 0.80, 0.09, PALETTE.brass, Math.sin(a) * 1.22, domeY + 0.38, -0.94 + Math.cos(a) * 1.22, -0.44, a, 0);
  }

  // Brass Observatory Pedestal + Orbiting Gilded Armillary Sphere (`spinY`, apex ~19.38 <= 19.5!)
  const pedY = domeY + 1.08;
  body.cyl(0.52, 0.62, 0.20, 8, SUMER.lapisDeep, 0, pedY, -0.94, 0, Math.PI / 8);
  body.cyl(0.42, 0.48, 0.20, 8, PALETTE.brass, 0, pedY + 0.20, -0.94, 0, Math.PI / 8);
  const animated = buildArmillarySphere(0.92, [0, pedY + 1.38, -0.94]);

  return finalizeClassicBundle("guildHallL9", body, roof, { width: 9.75, depth: 9.15, height: 19.5 }, animated);
}

/**
 * guildHallL10 — Sovereign Grand Guild Exchange & Celestial Clockwork Belfry (9.8 × 9.2 × 21.2).
 * The supreme civic monument of Original ERiDU: 3-tier limestone acropolis, monumental double-tier
 * 8-column classical portico with gilded policy-tablet pediment & double bronze doors, twin 3-story
 * deep-royal-lapis & limestone archive pavilions with hanging gardens, 3-tier stepped grand basilica,
 * soaring brass clockwork belfry with 4 astronomical clock dials & cast bronze bell, ribbed tiled
 * cupola, and a majestic animated orbiting `buildArmillarySphere` crowning 21.02u!
 */
function buildGuildHallL10(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  const baseY = guildAcropolisPodium(body, roof, 9.58, 8.84, 0.84, { hasSteppedParapets: true, bannerH: 3.85 });

  // ---- CENTRAL 3-TIER MONUMENTAL STEPPED BASILICA (`y = 0.84..12.64`) ----
  // Tier 1 Grand Basilica Hall (`y = 0.84..6.10`)
  const h1 = 5.26;
  timberFramedBox(body, 5.52, h1, 4.92, 0, baseY, -0.94, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.92,
    lowerColor: PALETTE.stoneLight,
    timberColor: PALETTE.stoneMid,
    postSize: 0.26,
    quoins: true,
  });
  body.box(5.64, 0.28, 5.04, SUMER.lapisDeep, 0, baseY + h1 - 0.28, -0.94);
  body.box(5.72, 0.10, 5.12, PALETTE.brass, 0, baseY + h1, -0.94);
  windowRow(body, 0, baseY + 2.62, -3.40, [-1.68, 0, 1.68], 0.66, 1.24, "-z", { sillColor: PALETTE.stoneLight });

  // Tier 2 Grand Colonnaded Council Gallery (`y = 6.20..9.56`)
  const h2Y = baseY + h1 + 0.10;
  const h2 = 3.36;
  timberFramedBox(body, 4.82, h2, 4.26, 0, h2Y, -0.94, {
    wallColor: TINT.sandstoneWarm,
    midBeamY: 1.68,
    timberColor: PALETTE.stoneLight,
    quoins: true,
  });
  body.box(4.94, 0.24, 4.38, SUMER.lapisDeep, 0, h2Y + h2 - 0.24, -0.94);
  body.box(5.02, 0.10, 4.46, PALETTE.brass, 0, h2Y + h2, -0.94);
  archedLoggiaBay(body, 0, h2Y + 0.22, 1.19, 3.84, 2.24, 6, "+z", { colRadius: 0.095, proj: 0.16, brassTrim: true });
  windowRow(body, 0, h2Y + 1.18, -3.07, [-1.42, 0, 1.42], 0.60, 1.18, "-z", { sillColor: PALETTE.stoneLight });
  windowRow(body, 2.41, h2Y + 1.18, -0.94, [-1.14, 1.14], 0.58, 1.14, "+x", { sillColor: PALETTE.stoneLight });
  windowRow(body, -2.41, h2Y + 1.18, -0.94, [-1.14, 1.14], 0.58, 1.14, "-x", { sillColor: PALETTE.stoneLight });

  // Tier 3 Stepped Tiled Council Pavilion (`y = 9.66..12.92`)
  const h3Y = h2Y + h2 + 0.10;
  hangingGardenRing(body, 0, h3Y, -0.94, 4.74, 4.18, 0.36, 0.28);
  const h3 = 2.22;
  timberFramedBox(body, 3.94, h3, 3.54, 0, h3Y, -0.94, {
    wallColor: PALETTE.plasterCream,
    timberColor: PALETTE.stoneLight,
    quoins: true,
  });
  body.box(4.06, 0.20, 3.66, SUMER.lapisGlaze, 0, h3Y + h3 - 0.20, -0.94);
  body.box(4.14, 0.10, 3.74, PALETTE.brass, 0, h3Y + h3, -0.94);
  for (const f of ["+z", "-z", "+x", "-x"] as const) {
    const isZ = f === "+z" || f === "-z";
    const fx = f === "+x" ? 1.97 : f === "-x" ? -1.97 : 0;
    const fz = f === "+z" ? -0.94 + 1.77 : f === "-z" ? -0.94 - 1.77 : -0.94;
    windowRow(body, fx, h3Y + 0.58, fz, isZ ? [-1.10, 0, 1.10] : [-0.88, 0.88], 0.52, 0.88, f, {
      sillColor: PALETTE.stoneLight,
    });
  }
  hippedRoofWithEaves(body, roof, 3.94, h3Y + h3 + 0.08, 3.54, 1.18, 0, -0.94, {
    ridgeW: 2.66,
    ridgeD: 2.46,
    overhang: 0.52,
    corniceColor: PALETTE.stoneLight,
    ridgeColor: PALETTE.brass,
  });

  // Grand Double-Tier 8-Column Classical Portico + Gilded Policy Pediment + Double Bronze Doors
  guildClassicalPortico(body, roof, baseY, 2.82, 1.52, 3.64, { doubleTier: true, upperColH: 2.42, spanW: 7.42 });

  // Flanking Twin 3-Story Deep Royal Lapis & Limestone Treasury / Archive Pavilions (`x = ±3.52`, apex ~11.8!)
  for (const sx of [-1, 1]) {
    const wx = sx * 3.52;
    timberFramedBox(body, 2.24, 5.76, 5.26, wx, baseY, -0.80, {
      wallColor: PALETTE.plasterWarm,
      lowerStoneH: 2.12,
      lowerColor: SUMER.lapisDeep,
      midBeamY: 3.62,
      timberColor: PALETTE.stoneLight,
      quoins: true,
    });
    body.box(2.32, 0.10, 5.34, PALETTE.brass, wx, baseY + 2.12, -0.80);
    for (const wz of [-2.12, -0.80, 0.52]) {
      framedWindow(body, wx + sx * 1.12, baseY + 3.92, wz, 0.54, 1.14, sx > 0 ? "+x" : "-x", {
        sillColor: PALETTE.stoneLight,
      });
    }
    framedWindow(body, wx, baseY + 3.92, -3.43, 0.58, 1.14, "-z", { sillColor: PALETTE.stoneLight });

    const pY = baseY + 5.76;
    terracePlanter(body, wx, pY, 1.48, 1.98, 0.46, true);
    cypressTree(body, wx, pY, 0.86, 1.92, true);
    timberFramedBox(body, 1.88, 3.68, 2.94, wx, pY, -1.16, {
      wallColor: PALETTE.plasterCream,
      midBeamY: 1.84,
      timberColor: PALETTE.stoneLight,
      quoins: true,
    });
    body.box(1.96, 0.24, 3.02, SUMER.lapisDeep, wx, pY + 3.44, -1.16);
    archedLoggiaBay(body, wx, pY + 0.18, 0.31, 1.52, 1.56, 3, "+z", { colRadius: 0.08, proj: 0.12, brassTrim: true });
    framedWindow(body, wx, pY + 2.18, 0.31, 0.58, 0.86, "+z", { sillColor: PALETTE.stoneLight });
    for (const wy of [0.64, 2.18]) {
      framedWindow(body, wx + sx * 0.94, pY + wy, -1.16, 0.58, 0.88, sx > 0 ? "+x" : "-x", {
        sillColor: PALETTE.stoneLight,
      });
    }
    hippedRoofWithEaves(body, roof, 1.88, pY + 3.68, 2.94, 1.18, wx, -1.16, {
      ridgeW: 0.34,
      ridgeD: 1.46,
      overhang: 0.38,
      corniceColor: PALETTE.stoneLight,
      ridgeColor: PALETTE.brass,
    });
    octa(body, 0.15, SUMER.brassBright, wx, pY + 5.02, -1.16, 0.85, 1.35, 0.85);
  }

  // ---- SOARING IMPERIAL BRASS CLOCKWORK BELFRY TOWER & CELESTIAL CROWN (`apex ~21.08 <= 21.2!`) ----
  const bBaseY = h3Y + h3 + 0.80;
  // Clock-Dial Stage with 4 large ornate burnished-brass astronomical clock dials!
  timberFramedBox(body, 2.74, 2.48, 2.74, 0, bBaseY, -0.94, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 0.68,
    lowerColor: SUMER.lapisDeep,
    timberColor: PALETTE.stoneLight,
    quoins: true,
  });
  body.box(2.90, 0.16, 2.90, PALETTE.stoneLight, 0, bBaseY + 2.38, -0.94);
  body.box(2.98, 0.10, 2.98, PALETTE.brass, 0, bBaseY + 2.54, -0.94);
  for (const f of ["+z", "-z", "+x", "-x"] as const) {
    const cx = f === "+x" ? 1.37 : f === "-x" ? -1.37 : 0;
    const cz = f === "+z" ? -0.94 + 1.37 : f === "-z" ? -0.94 - 1.37 : -0.94;
    brassClockDial(body, cx, bBaseY + 1.46, cz, 0.64, f);
  }

  // Open 8-Column Octagonal Bell-Chamber + Suspended Cast Bronze Guild Bell
  const bellY = bBaseY + 2.64;
  const bellH = 1.56;
  body.cyl(1.18, 1.26, bellH - 0.16, 8, PALETTE.windowDark, 0, bellY, -0.94, 0, Math.PI / 8);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    classicalColumn(body, Math.sin(a) * 1.28, bellY, -0.94 + Math.cos(a) * 1.28, 0.10, bellH);
  }
  suspendedGuildBell(body, 0, bellY + bellH, -0.94, 1.04);
  body.cyl(1.54, 1.44, 0.14, 8, PALETTE.stoneLight, 0, bellY + bellH, -0.94, 0, Math.PI / 8);
  body.cyl(1.60, 1.54, 0.08, 8, PALETTE.brass, 0, bellY + bellH + 0.14, -0.94, 0, Math.PI / 8);

  // Curved Ribbed Tiled Cupola Dome
  const domeY = bellY + bellH + 0.20;
  roof.dome(1.48, 8, PALETTE.whiteRoofBase, 0, domeY, -0.94, 0.80);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    centeredBox(body, 0.095, 0.82, 0.095, SUMER.brassBright, Math.sin(a) * 1.24, domeY + 0.38, -0.94 + Math.cos(a) * 1.24, -0.44, a, 0);
  }

  // Octagonal Royal-Lapis & Brass Observatory Pedestal + Orbiting Celestial Armillary Sphere (`spinY`, apex ~21.08 <= 21.2!)
  const pedY = domeY + 1.08;
  body.cyl(0.54, 0.64, 0.20, 8, SUMER.lapisDeep, 0, pedY, -0.94, 0, Math.PI / 8);
  body.cyl(0.44, 0.50, 0.18, 8, PALETTE.brass, 0, pedY + 0.20, -0.94, 0, Math.PI / 8);
  const animated = buildArmillarySphere(0.96, [0, pedY + 1.42, -0.94]);

  return finalizeClassicBundle("guildHallL10", body, roof, { width: 9.8, depth: 9.2, height: 21.2 }, animated);
}

// ================================================================ 4. URBAN MIDRISE BLOCKS (L6, L8, L10)

interface MidriseUnitSpec {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  stories: number;
  wallCol: number;
  lowerCol: number;
  shutterCol: number;
  streetFaces: readonly FaceDir[];
  roofStyle: "hip" | "gableX" | "gableZ" | "pergola";
  roofH?: number;
  awningFace?: FaceDir;
  awningCrimson?: boolean;
  balconyFace?: FaceDir;
  balconyStory?: number;
  chimney?: boolean;
  lapisTrim?: boolean;
}

/**
 * Handcrafted lean multi-story Mediterranean townhouse unit for dense urban city blocks.
 * Builds ground stone shopfront/arcade, plastered upper stories with timber belt courses,
 * 100% dark shuttered windows (`PALETTE.windowDark` — ZERO bright daytime yellow!), optional
 * cantilevered balcony, striped shop awning, and mixed hipped/gabled/pergola rooftops!
 */
function buildMidriseUnit(body: MeshComposer, roof: MeshComposer, baseY: number, spec: MidriseUnitSpec): void {
  const { x, z, w, d, h, stories, wallCol, lowerCol, shutterCol } = spec;
  const shopH = Math.min(1.56, h * 0.28);

  // Dressed lower stone shopfront + upper sunlit lime-plaster shaft + crisp wall-plate cornice
  body.box(w + 0.04, shopH, d + 0.04, lowerCol, x, baseY, z);
  body.box(w + 0.08, 0.07, d + 0.08, PALETTE.stoneLight, x, baseY + shopH - 0.03, z);
  body.box(w, h - shopH, d, wallCol, x, baseY + shopH, z);
  body.box(w + 0.10, 0.09, d + 0.10, PALETTE.timberDark, x, baseY + h - 0.08, z);

  // Subtle horizontal timber/limestone string courses & optional deep-lapis upper cornice
  const upperStories = Math.max(1, stories - 1);
  const storyH = (h - shopH) / upperStories;
  for (let s = 1; s < upperStories; s++) {
    body.box(w + 0.07, 0.07, d + 0.07, PALETTE.timberMid, x, baseY + shopH + s * storyH - 0.03, z);
  }
  if (spec.lapisTrim) {
    body.box(w + 0.08, 0.18, d + 0.08, SUMER.lapisDeep, x, baseY + h - 0.26, z);
  }

  // Street-facing ground arched shop doors + crisp 360° dark shuttered windows on EVERY upper story!
  for (const face of spec.streetFaces) {
    const isZ = face === "+z" || face === "-z";
    const span = isZ ? w : d;
    const faceCoordX = face === "+x" ? x + w * 0.5 : face === "-x" ? x - w * 0.5 : x;
    const faceCoordZ = face === "+z" ? z + d * 0.5 : face === "-z" ? z - d * 0.5 : z;
    const shopCoordX = face === "+x" ? x + w * 0.5 + 0.02 : face === "-x" ? x - w * 0.5 - 0.02 : x;
    const shopCoordZ = face === "+z" ? z + d * 0.5 + 0.02 : face === "-z" ? z - d * 0.5 - 0.02 : z;

    // Ground arched merchant portal / shop opening
    archedDoorway(body, shopCoordX, baseY, shopCoordZ, Math.min(0.84, span * 0.34), Math.min(1.18, shopH - 0.22), face, {
      step: false,
    });

    // Upper-story dark shuttered windows (2 bays on wide facades, 1 centered on narrow facades)
    const offsets = span >= 2.2 ? [-span * 0.24, span * 0.24] : [0];
    for (let s = 0; s < upperStories; s++) {
      const wy = baseY + shopH + s * storyH + storyH * 0.26;
      const winH = Math.min(0.58, storyH * 0.46);
      windowRow(body, faceCoordX, wy, faceCoordZ, offsets, 0.42, winH, face, {
        shutters: true,
        shutterColor: s % 2 === 0 ? shutterCol : ACCENT.shutterBlue,
      });
    }
  }

  // Optional striped street-level market/café awning (strictly clamped within outer block bounds!)
  if (spec.awningFace) {
    const af = spec.awningFace;
    const ry = faceYaw(af);
    const span = af === "+z" || af === "-z" ? w : d;
    const halfOut = (af === "+z" || af === "-z" ? d : w) * 0.5;
    const awW = Math.min(1.66, span * 0.68);
    const awD = 0.34;
    const [ax, az] = rotXZ(x, z, 0, halfOut + awD * 0.46, ry);
    const slope = 0.30;
    const topY = baseY + shopH - 0.18;
    // 5 crisp non-overlapping side-by-side sloped awning strips (ZERO double-layer Z-fighting!)
    const edges = [-0.5, -0.335, -0.145, 0.145, 0.335, 0.5];
    for (let i = 0; i < edges.length - 1; i++) {
      const a = edges[i]!;
      const b = edges[i + 1]!;
      const panelW = Math.max(0.04, (b - a) * awW - 0.005);
      const [sx, sz] = rotXZ(ax, az, (a + b) * awW * 0.5, 0, ry);
      const isCream = i % 2 === 1;
      if (isCream) {
        centeredBox(body, panelW, 0.072, awD, PALETTE.clothCream, sx, topY, sz, slope, ry, 0);
      } else if (spec.awningCrimson) {
        centeredBox(body, panelW, 0.072, awD, PALETTE.clothCrimson, sx, topY, sz, slope, ry, 0);
      } else {
        centeredBox(roof, panelW, 0.072, awD, PALETTE.whiteRoofBase, sx, topY, sz, slope, ry, 0);
      }
    }
  }

  // Optional cantilevered wooden balcony with flower box
  if (spec.balconyFace) {
    const bf = spec.balconyFace;
    const bStory = Math.min(upperStories - 1, Math.max(0, (spec.balconyStory ?? 2) - 2));
    const by = baseY + shopH + bStory * storyH + 0.08;
    const bx = bf === "+x" ? x + w * 0.5 : bf === "-x" ? x - w * 0.5 : x;
    const bz = bf === "+z" ? z + d * 0.5 : bf === "-z" ? z - d * 0.5 : z;
    const bw = Math.min(1.72, (bf === "+z" || bf === "-z" ? w : d) * 0.64);
    cantileverBalcony(body, bx, by, bz, bw, bf, { depth: 0.26, hasFlowers: true, blossomColor: PALETTE.clothCrimson });
  }

  // Varied Mediterranean roof silhouette (pitched gable X, cross-gable Z, hipped tiled roof, or sunlit cedar pergola terrace!)
  const topY = baseY + h;
  const rH = spec.roofH ?? 0.96;
  if (spec.roofStyle === "hip") {
    hippedRoofWithEaves(body, roof, w, topY, d, rH, x, z, {
      ridgeW: Math.max(0.24, w * 0.42),
      ridgeD: Math.max(0.24, d * 0.34),
      overhang: 0.24,
    });
  } else if (spec.roofStyle === "gableX") {
    overhangingGableRoof(body, roof, w, topY, d, rH, x, z, 0, {
      wallColor: wallCol,
      eaveOver: 0.16,
      gableOver: 0.12,
      bargeboards: false,
    });
  } else if (spec.roofStyle === "gableZ") {
    overhangingGableRoof(body, roof, d, topY, w, rH, x, z, Math.PI * 0.5, {
      wallColor: wallCol,
      eaveOver: 0.16,
      gableOver: 0.12,
      bargeboards: false,
    });
  } else {
    // Sunlit Mediterranean roof terrace with stepped parapet crest + shaded cedar pergola!
    body.box(w, 0.32, 0.14, PALETTE.stoneLight, x, topY, z + d * 0.5 - 0.08);
    body.box(w, 0.32, 0.14, PALETTE.stoneLight, x, topY, z - d * 0.5 + 0.08);
    steppedParapet(body, x, topY + 0.32, z + d * 0.5 - 0.08, w * 0.62, 0.14, "x", wallCol, PALETTE.stoneLight);
    cedarPergola(body, x, topY, z, w * 0.72, d * 0.72, 1.04, true);
  }

  if (spec.chimney && spec.roofStyle !== "pergola") {
    corbelledChimney(body, x - w * 0.24, topY + 0.14, z - d * 0.22, 0.30, rH + 0.26, PALETTE.brickDark);
  }
}

/**
 * urbanMidriseBlockL6 — Dense 3–4 Story Connected Mediterranean City Block (8.4 × 8.4 × 7.6).
 * 6 tightly-packed connected 3-to-4 story townhouses with varied warm plaster/ochre/blush heights,
 * mixed pitched gables, hipped roofs & a roof-terrace pergola, arched street shops with striped
 * awnings, twin arched alleyway bridges, and a sunlit inner courtyard with stone well & cypresses!
 */
function buildUrbanMidriseBlockL6(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // Continuous warm travertine street block plinth (`8.18 × 8.18 × 0.28`) + paved inner courtyard
  body.plinth(8.18, 8.18, 0.28, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.28;
  body.box(3.30, 0.05, 3.30, PALETTE.stoneLight, 0, baseY, 0);

  // ---- 6 CONNECTED 3-TO-4 STORY TOWNHOUSES WRAPPING THE COURTYARD (outer walls inside ±3.86!) ----
  // SW Corner: 3.5-story Cream Plaster + Hipped Roof + Crimson Café Awning
  buildMidriseUnit(body, roof, baseY, {
    x: -2.42,
    z: 2.48,
    w: 2.86,
    d: 2.74,
    h: 4.54,
    stories: 3,
    wallCol: PALETTE.plasterCream,
    lowerCol: PALETTE.stoneLight,
    shutterCol: ACCENT.shutterGreen,
    streetFaces: ["+z", "-x"],
    roofStyle: "hip",
    roofH: 1.02,
    awningFace: "+z",
    awningCrimson: true,
    chimney: true,
  });

  // SE Corner: Tall 4-story Sunlit Ochre Corner House + Cross-Gable + Flower Balcony (peak ~7.46 <= 7.6!)
  buildMidriseUnit(body, roof, baseY, {
    x: 2.38,
    z: 2.42,
    w: 2.94,
    d: 2.86,
    h: 5.46,
    stories: 4,
    wallCol: SUMER.sandstoneGold,
    lowerCol: PALETTE.stoneMid,
    shutterCol: ACCENT.shutterBlue,
    streetFaces: ["+z", "+x"],
    roofStyle: "gableZ",
    roofH: 1.12,
    balconyFace: "+z",
    balconyStory: 3,
    chimney: true,
  });

  // West Mid-Flank: 3-story Terracotta-Blush + Cedar Rooftop Pergola Terrace + Striped Awning
  buildMidriseUnit(body, roof, baseY, {
    x: -2.72,
    z: -0.06,
    w: 2.26,
    d: 2.32,
    h: 4.18,
    stories: 3,
    wallCol: TINT.blushPlaster,
    lowerCol: PALETTE.stoneLight,
    shutterCol: ACCENT.shutterGreen,
    streetFaces: ["-x"],
    roofStyle: "pergola",
    awningFace: "-x",
    awningCrimson: false,
  });

  // East Mid-Flank: 3.5-story Pale Apricot-Sand + Pitched Gable + Balcony
  buildMidriseUnit(body, roof, baseY, {
    x: 2.72,
    z: -0.10,
    w: 2.26,
    d: 2.18,
    h: 4.86,
    stories: 3,
    wallCol: TINT.apricotPlaster,
    lowerCol: PALETTE.stoneLight,
    shutterCol: ACCENT.shutterBlue,
    streetFaces: ["+x"],
    roofStyle: "gableX",
    roofH: 0.98,
    balconyFace: "+x",
    balconyStory: 2,
  });

  // NW Corner: 4-story Warm Plaster Tower-House + Hipped Roof + West Awning
  buildMidriseUnit(body, roof, baseY, {
    x: -2.42,
    z: -2.52,
    w: 2.86,
    d: 2.66,
    h: 5.56,
    stories: 4,
    wallCol: PALETTE.plasterWarm,
    lowerCol: PALETTE.stoneMid,
    shutterCol: ACCENT.shutterBlue,
    streetFaces: ["-z", "-x"],
    roofStyle: "hip",
    roofH: 1.12,
    awningFace: "-z",
    awningCrimson: true,
    chimney: true,
  });

  // NE Corner: 3-story Cream Plaster + Hipped Roof + East Awning
  buildMidriseUnit(body, roof, baseY, {
    x: 2.38,
    z: -2.48,
    w: 2.94,
    d: 2.74,
    h: 4.42,
    stories: 3,
    wallCol: PALETTE.plasterCream,
    lowerCol: PALETTE.stoneLight,
    shutterCol: ACCENT.shutterGreen,
    streetFaces: ["-z", "+x"],
    roofStyle: "hip",
    roofH: 1.02,
    awningFace: "+x",
    awningCrimson: false,
  });

  // Twin Arched Alleyway Bridges (South +Z & North -Z) framing entry into the sunlit inner courtyard!
  for (const sz of [-1, 1]) {
    body.box(1.94, 0.56, 0.68, PALETTE.stoneLight, -0.02, baseY + 1.88, sz * 3.44);
    body.box(1.98, 0.09, 0.76, PALETTE.timberDark, -0.02, baseY + 2.44, sz * 3.44);
    terracePlanter(body, -0.02, baseY + 2.53, sz * 3.44, 1.36, 0.36, true);
  }

  // Sunlit Inner Courtyard: Covered Stone Well + Two Lush Italian Cypresses + Market Crates
  openCyl(body, 0.44, 0.48, 0.54, 6, PALETTE.stoneLight, -0.32, baseY + 0.05, 0.10);
  body.box(0.58, 0.06, 0.58, ACCENT.waterTurquoise, -0.32, baseY + 0.50, 0.10);
  body.box(0.08, 0.82, 0.08, PALETTE.timberDark, -0.66, baseY + 0.50, 0.10);
  body.box(0.08, 0.82, 0.08, PALETTE.timberDark, 0.02, baseY + 0.50, 0.10);
  roof.hipRoof(1.06, 0.38, 0.86, 0.42, 0.10, PALETTE.whiteRoofBase, -0.32, baseY + 1.30, 0.10);

  cypressTree(body, 0.86, baseY + 0.05, -0.78, 2.35, true);
  cypressTree(body, -0.78, baseY + 0.05, -0.88, 1.98, true);
  terracottaPot(body, 0.64, baseY + 0.05, 0.72, 1.05);

  return finalizeClassicBundle("urbanMidriseBlockL6", body, roof, { width: 8.4, depth: 8.4, height: 7.6 });
}

/**
 * urbanMidriseBlockL8 — Dense 4–5 Story Porticoed Insula Block (8.5 × 8.5 × 10.2).
 * Stepped-up 4-to-5 story historic Mediterranean city block with lively street-level striped
 * merchant awnings on all 4 sides, timber balconies, twin arched sky-bridges, varied gable & hip
 * tiled roofs, and a formal inner turquoise fountain courtyard with tall Italian cypresses!
 */
function buildUrbanMidriseBlockL8(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // Two-stepped travertine city block plinth (`8.28 × 8.28 × 0.32`)
  body.box(8.28, 0.18, 8.28, PALETTE.stoneDark, 0, 0, 0);
  body.box(8.04, 0.14, 8.04, PALETTE.stoneLight, 0, 0.18, 0);
  const baseY = 0.32;

  // ---- 6 VARIED 4-TO-5 STORY CONNECTED INSULA BUILDINGS (staggered skyline 7.2u..10.02u <= 10.2!) ----
  // SW Corner: Tall 5-Story Cream-Plaster Corner Palazzo + Hipped Roof + Café Awning + Balcony
  buildMidriseUnit(body, roof, baseY, {
    x: -2.44,
    z: 2.48,
    w: 2.92,
    d: 2.80,
    h: 7.56,
    stories: 5,
    wallCol: PALETTE.plasterCream,
    lowerCol: PALETTE.stoneLight,
    shutterCol: ACCENT.shutterGreen,
    streetFaces: ["+z", "-x"],
    roofStyle: "hip",
    roofH: 1.18,
    awningFace: "+z",
    awningCrimson: true,
    balconyFace: "+z",
    balconyStory: 3,
    chimney: true,
  });

  // SE Corner: 4.5-Story Sunlit Ochre Corner Insula + Cross-Gable + East Awning
  buildMidriseUnit(body, roof, baseY, {
    x: 2.40,
    z: 2.44,
    w: 2.98,
    d: 2.86,
    h: 6.74,
    stories: 4,
    wallCol: SUMER.sandstoneGold,
    lowerCol: PALETTE.stoneMid,
    shutterCol: ACCENT.shutterBlue,
    streetFaces: ["+z", "+x"],
    roofStyle: "gableZ",
    roofH: 1.18,
    awningFace: "+x",
    awningCrimson: false,
    balconyFace: "+z",
    balconyStory: 4,
    chimney: true,
  });

  // West Mid-Flank: 4-Story Terracotta-Blush + Pitched Gable + Balcony + West Awning
  buildMidriseUnit(body, roof, baseY, {
    x: -2.74,
    z: -0.06,
    w: 2.32,
    d: 2.26,
    h: 5.96,
    stories: 4,
    wallCol: TINT.blushPlaster,
    lowerCol: PALETTE.stoneLight,
    shutterCol: ACCENT.shutterGreen,
    streetFaces: ["-x"],
    roofStyle: "gableX",
    roofH: 1.02,
    awningFace: "-x",
    awningCrimson: true,
    balconyFace: "-x",
    balconyStory: 3,
  });

  // East Mid-Flank: 4-Story Apricot-Sand + Sunlit Rooftop Cedar Pergola Terrace!
  buildMidriseUnit(body, roof, baseY, {
    x: 2.74,
    z: -0.08,
    w: 2.32,
    d: 2.18,
    h: 5.74,
    stories: 4,
    wallCol: TINT.apricotPlaster,
    lowerCol: PALETTE.stoneLight,
    shutterCol: ACCENT.shutterBlue,
    streetFaces: ["+x"],
    roofStyle: "pergola",
    balconyFace: "+x",
    balconyStory: 2,
  });

  // NW Corner: Apex 5-Story Warm Sandstone Tower-House + Hipped Roof (peak ~10.08 <= 10.2!)
  buildMidriseUnit(body, roof, baseY, {
    x: -2.44,
    z: -2.50,
    w: 2.92,
    d: 2.74,
    h: 7.92,
    stories: 5,
    wallCol: TINT.sandstoneWarm,
    lowerCol: PALETTE.stoneMid,
    shutterCol: ACCENT.shutterBlue,
    streetFaces: ["-z", "-x"],
    roofStyle: "hip",
    roofH: 1.18,
    awningFace: "-z",
    awningCrimson: false,
    balconyFace: "-z",
    balconyStory: 4,
    chimney: true,
    lapisTrim: true,
  });

  // NE Corner: 4.5-Story Cream Plaster + Cross-Gable + Awning
  buildMidriseUnit(body, roof, baseY, {
    x: 2.40,
    z: -2.48,
    w: 2.98,
    d: 2.80,
    h: 6.46,
    stories: 4,
    wallCol: PALETTE.plasterCream,
    lowerCol: PALETTE.stoneLight,
    shutterCol: ACCENT.shutterGreen,
    streetFaces: ["-z", "+x"],
    roofStyle: "gableZ",
    roofH: 1.12,
    awningFace: "-z",
    awningCrimson: true,
    chimney: true,
  });

  // Covered Timber-and-Stone Alley Bridge on South (+Z) + Arched Stone Bridge on North (-Z)
  body.box(1.94, 0.96, 0.96, PALETTE.plasterWarm, -0.02, baseY + 2.52, 3.36);
  body.box(2.02, 0.12, 1.04, PALETTE.timberDark, -0.02, baseY + 2.46, 3.36);
  framedWindow(body, -0.02, baseY + 2.74, 3.84, 0.56, 0.52, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  overhangingGableRoof(body, roof, 1.96, baseY + 3.48, 0.98, 0.48, -0.02, 3.36, 0, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.12,
    gableOver: 0.08,
    bargeboards: false,
  });

  body.box(1.94, 0.62, 0.72, PALETTE.stoneLight, -0.02, baseY + 2.08, -3.44);
  terracePlanter(body, -0.02, baseY + 2.70, -3.44, 1.44, 0.38, true);

  // Formal Sunlit Inner Fountain Courtyard + Tall Italian Cypresses + Trade Crates
  courtyardFountain(body, 0, baseY, 0, 1.24);
  cypressTree(body, -0.92, baseY, -0.94, 2.65, true);
  cypressTree(body, 0.92, baseY, 0.94, 2.55, true);
  woodenCrate(body, 0.88, baseY, -0.88, 0.48, 0.18);

  return finalizeClassicBundle("urbanMidriseBlockL8", body, roof, { width: 8.5, depth: 8.5, height: 10.2 });
}

/**
 * urbanMidriseBlockL10 — Grand 5–6 Story Mediterranean-Babylonian Metropolis Block (8.6 × 8.6 × 13.0).
 * The ultimate living historic city quarter: 6 richly varied 5-to-6 story connected townhouses with
 * warm cream/sandstone/blush/ochre facades, subtle royal-lapis cornice bands on the tallest towers,
 * lively street-level striped awnings, cantilevered hanging-flower balconies, a 2-story arched
 * timber-and-stone skybridge across the South alley, mixed overhanging gables, hipped roofs &
 * pergola garden terraces, a corner belvedere lantern cupola, and a lush fountain-and-cypress court!
 */
function buildUrbanMidriseBlockL10(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  // Monumental 2-step travertine city block plinth (`8.40 × 8.40 × 0.36`)
  body.box(8.40, 0.20, 8.40, PALETTE.stoneDark, 0, 0, 0);
  body.box(8.16, 0.16, 8.16, PALETTE.stoneLight, 0, 0.20, 0);
  const baseY = 0.36;

  // ---- 6 VARIED 5-TO-6 STORY CONNECTED HISTORIC METROPOLIS TOWNHOUSES (skyline 8.8u..12.84u <= 13.0!) ----
  // SW Corner: 5.5-Story Cream-Plaster Merchant Palazzo + Hipped Roof + Café Awning + Double Balconies
  buildMidriseUnit(body, roof, baseY, {
    x: -2.48,
    z: 2.52,
    w: 2.98,
    d: 2.86,
    h: 8.92,
    stories: 5,
    wallCol: PALETTE.plasterCream,
    lowerCol: PALETTE.stoneLight,
    shutterCol: ACCENT.shutterGreen,
    streetFaces: ["+z", "-x"],
    roofStyle: "hip",
    roofH: 1.24,
    awningFace: "+z",
    awningCrimson: true,
    balconyFace: "+z",
    balconyStory: 4,
    chimney: true,
    lapisTrim: true,
  });

  // SE Corner: Apex 6-Story Sunlit Ochre Corner Mansion + Hipped Roof + Sunlit Belvedere Cupola (peak ~12.84 <= 13.0!)
  buildMidriseUnit(body, roof, baseY, {
    x: 2.44,
    z: 2.48,
    w: 3.04,
    d: 2.94,
    h: 9.48,
    stories: 6,
    wallCol: SUMER.sandstoneGold,
    lowerCol: PALETTE.stoneMid,
    shutterCol: ACCENT.shutterBlue,
    streetFaces: ["+z", "+x"],
    roofStyle: "hip",
    roofH: 1.22,
    awningFace: "+x",
    awningCrimson: false,
    balconyFace: "+z",
    balconyStory: 3,
    lapisTrim: true,
  });
  sunlitBelvedereCupola(body, roof, 2.44, baseY + 9.48 + 0.94, 2.48, 0.72, 0.74, 0.62, {
    domed: true,
    brassTrim: true,
    lapisBase: true,
    finialH: 0.32,
  });

  // West Mid-Flank: 5-Story Terracotta-Blush + Pitched Gable + Awning + Balcony
  buildMidriseUnit(body, roof, baseY, {
    x: -2.78,
    z: -0.08,
    w: 2.38,
    d: 2.32,
    h: 7.72,
    stories: 5,
    wallCol: TINT.blushPlaster,
    lowerCol: PALETTE.stoneLight,
    shutterCol: ACCENT.shutterGreen,
    streetFaces: ["-x"],
    roofStyle: "gableX",
    roofH: 1.12,
    awningFace: "-x",
    awningCrimson: true,
    balconyFace: "-x",
    balconyStory: 4,
    chimney: true,
  });

  // East Mid-Flank: 5-Story Apricot-Sand + Sunlit Cedar Pergola Rooftop Garden Terrace!
  buildMidriseUnit(body, roof, baseY, {
    x: 2.78,
    z: -0.08,
    w: 2.38,
    d: 2.20,
    h: 7.42,
    stories: 5,
    wallCol: TINT.apricotPlaster,
    lowerCol: PALETTE.stoneLight,
    shutterCol: ACCENT.shutterBlue,
    streetFaces: ["+x"],
    roofStyle: "pergola",
    balconyFace: "+x",
    balconyStory: 3,
  });

  // NW Corner: Tall 6-Story Warm Sandstone Insula Tower + Cross-Gable + Awning + Lapis Trim
  buildMidriseUnit(body, roof, baseY, {
    x: -2.48,
    z: -2.54,
    w: 2.98,
    d: 2.80,
    h: 9.74,
    stories: 6,
    wallCol: TINT.sandstoneWarm,
    lowerCol: PALETTE.stoneMid,
    shutterCol: ACCENT.shutterBlue,
    streetFaces: ["-z", "-x"],
    roofStyle: "gableZ",
    roofH: 1.32,
    awningFace: "-z",
    awningCrimson: false,
    balconyFace: "-z",
    balconyStory: 4,
    chimney: true,
    lapisTrim: true,
  });

  // NE Corner: 5-Story Cream Plaster + Hipped Roof + Striped Awning
  buildMidriseUnit(body, roof, baseY, {
    x: 2.44,
    z: -2.50,
    w: 3.04,
    d: 2.88,
    h: 8.16,
    stories: 5,
    wallCol: PALETTE.plasterCream,
    lowerCol: PALETTE.stoneLight,
    shutterCol: ACCENT.shutterGreen,
    streetFaces: ["-z", "+x"],
    roofStyle: "hip",
    roofH: 1.18,
    awningFace: "-z",
    awningCrimson: true,
    balconyFace: "+x",
    balconyStory: 4,
    chimney: true,
  });

  // Elevated 2-Story Covered Timber-and-Limestone Skybridge across the South Alley (+Z)!
  body.box(1.96, 1.32, 1.08, PALETTE.plasterCream, -0.02, baseY + 3.42, 3.38);
  body.box(2.04, 0.14, 1.16, PALETTE.brass, -0.02, baseY + 3.34, 3.38);
  body.box(2.04, 0.18, 1.16, SUMER.lapisDeep, -0.02, baseY + 4.56, 3.38);
  framedWindow(body, -0.34, baseY + 3.74, 3.92, 0.44, 0.58, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  framedWindow(body, 0.30, baseY + 3.74, 3.92, 0.44, 0.58, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  overhangingGableRoof(body, roof, 1.98, baseY + 4.74, 1.10, 0.56, -0.02, 3.38, 0, {
    wallColor: PALETTE.plasterCream,
    eaveOver: 0.14,
    gableOver: 0.10,
    bargeboards: false,
  });

  // North Alley Arched Stone Garden Bridge (-Z)
  body.box(1.96, 0.72, 0.78, PALETTE.stoneLight, -0.02, baseY + 2.48, -3.48);
  terracePlanter(body, -0.02, baseY + 3.20, -3.48, 1.48, 0.42, true);

  // Lush Sunken Inner Courtyard with Turquoise Fountain, Emerald Hedges & Tall Italian Cypresses!
  courtyardFountain(body, 0, baseY, 0, 1.32);
  cypressTree(body, -0.94, baseY, -0.96, 2.85, true);
  cypressTree(body, 0.94, baseY, 0.96, 2.75, true);
  terracePlanter(body, -0.88, baseY, 0.92, 0.72, 0.62, true);
  terracePlanter(body, 0.88, baseY, -0.92, 0.72, 0.62, true);

  return finalizeClassicBundle("urbanMidriseBlockL10", body, roof, { width: 8.6, depth: 8.6, height: 13.0 });
}

// ================================================================ Public Registry Builder

export const CLASSIC_RESIDENTIAL_CIVIC_BUILDERS: Record<ClassicResidentialCivicKey, () => AssetBundle> = {
  houseL5: buildHouseL5,
  houseL6: buildHouseL6,
  houseL7: buildHouseL7,
  houseL8: buildHouseL8,
  houseL9: buildHouseL9,
  houseL10: buildHouseL10,

  greatHouseL4: buildGreatHouseL4,
  greatHouseL5: buildGreatHouseL5,
  greatHouseL6: buildGreatHouseL6,
  greatHouseL7: buildGreatHouseL7,
  greatHouseL8: buildGreatHouseL8,
  greatHouseL9: buildGreatHouseL9,
  greatHouseL10: buildGreatHouseL10,

  guildHallL4: buildGuildHallL4,
  guildHallL5: buildGuildHallL5,
  guildHallL6: buildGuildHallL6,
  guildHallL7: buildGuildHallL7,
  guildHallL8: buildGuildHallL8,
  guildHallL9: buildGuildHallL9,
  guildHallL10: buildGuildHallL10,

  urbanMidriseBlockL6: buildUrbanMidriseBlockL6,
  urbanMidriseBlockL8: buildUrbanMidriseBlockL8,
  urbanMidriseBlockL10: buildUrbanMidriseBlockL10,
};

export function buildClassicResidentialCivicTiers(): Record<ClassicResidentialCivicKey, AssetBundle> {
  return {
    houseL5: buildHouseL5(),
    houseL6: buildHouseL6(),
    houseL7: buildHouseL7(),
    houseL8: buildHouseL8(),
    houseL9: buildHouseL9(),
    houseL10: buildHouseL10(),

    greatHouseL4: buildGreatHouseL4(),
    greatHouseL5: buildGreatHouseL5(),
    greatHouseL6: buildGreatHouseL6(),
    greatHouseL7: buildGreatHouseL7(),
    greatHouseL8: buildGreatHouseL8(),
    greatHouseL9: buildGreatHouseL9(),
    greatHouseL10: buildGreatHouseL10(),

    guildHallL4: buildGuildHallL4(),
    guildHallL5: buildGuildHallL5(),
    guildHallL6: buildGuildHallL6(),
    guildHallL7: buildGuildHallL7(),
    guildHallL8: buildGuildHallL8(),
    guildHallL9: buildGuildHallL9(),
    guildHallL10: buildGuildHallL10(),

    urbanMidriseBlockL6: buildUrbanMidriseBlockL6(),
    urbanMidriseBlockL8: buildUrbanMidriseBlockL8(),
    urbanMidriseBlockL10: buildUrbanMidriseBlockL10(),
  };
}
