import { BoxGeometry, CylinderGeometry, Matrix4, Quaternion, Vector3 } from "three";
import { MeshComposer, PALETTE } from "../builder";
import type { AnimatedSubPart, AssetBundle } from "../types";
import {
  ACCENT,
  SUMER,
  archedDoorway,
  brickPallet,
  buildAnimatedWaterwheel,
  buildJibCraneBoom,
  buildWindmillSails,
  buildWindmillTower,
  cedarPergola,
  centeredBox,
  centeredCyl,
  classicalColumn,
  clothDryingRack,
  collaredKilnFlue,
  corbelledChimney,
  cornerQuoins,
  cypressTree,
  dyeVat,
  finalizeClassicBundle,
  flourSack,
  framedWindow,
  furnitureDisplay,
  glowingFirebox,
  hippedRoofWithEaves,
  lumberStack,
  oakBarrel,
  octa,
  openCyl,
  overhangingGableRoof,
  steppedParapet,
  stripedAwning,
  terracottaAwning,
  terracottaPot,
  timberFramedBox,
  vineArbor,
  wheelbarrow,
  wineScrewPress,
  woodenCrate,
  woodpile,
} from "../workshops";
import type { FaceDir } from "../workshops";

export type ClassicWorkshopTierKey =
  | "bakeryL4"
  | "bakeryL5"
  | "bakeryL6"
  | "bakeryL7"
  | "bakeryL8"
  | "bakeryL9"
  | "bakeryL10"
  | "weaveryL4"
  | "weaveryL5"
  | "weaveryL6"
  | "weaveryL7"
  | "weaveryL8"
  | "weaveryL9"
  | "weaveryL10"
  | "kilnL4"
  | "kilnL5"
  | "kilnL6"
  | "kilnL7"
  | "kilnL8"
  | "kilnL9"
  | "kilnL10"
  | "joineryL4"
  | "joineryL5"
  | "joineryL6"
  | "joineryL7"
  | "joineryL8"
  | "joineryL9"
  | "joineryL10"
  | "wineryL4"
  | "wineryL5"
  | "wineryL6"
  | "wineryL7"
  | "wineryL8"
  | "wineryL9"
  | "wineryL10";

const _UP = new Vector3(0, 1, 0);
const _ONE = new Vector3(1, 1, 1);

/** Exact endpoint-to-endpoint diagonal timber strut (zero floating or Euler drift). */
function timberStrut(
  body: MeshComposer,
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  thickness = 0.08,
  colorHex: number = PALETTE.timberDark,
): void {
  const a = new Vector3(x1, y1, z1);
  const b = new Vector3(x2, y2, z2);
  const delta = b.clone().sub(a);
  const len = delta.length();
  if (len < 1e-4) return;
  const mid = a.clone().addScaledVector(delta, 0.5);
  const quat = new Quaternion().setFromUnitVectors(_UP, delta.normalize());
  const g = new BoxGeometry(thickness, len, thickness);
  g.applyMatrix4(new Matrix4().compose(mid, quat, _ONE));
  body.addGeometry(g, colorHex);
  g.dispose();
}

/** Exact endpoint-to-endpoint riveted copper/bronze pipe with collar flanges anchored cleanly at both ends. */
function anchoredPipe(
  body: MeshComposer,
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  radius = 0.11,
  pipeHex: number = SUMER.copperRiveted,
  collarHex: number = PALETTE.brass,
): void {
  const a = new Vector3(x1, y1, z1);
  const b = new Vector3(x2, y2, z2);
  const delta = b.clone().sub(a);
  const len = delta.length();
  if (len < 1e-4) return;
  const dir = delta.clone().normalize();
  const mid = a.clone().addScaledVector(delta, 0.5);
  const quat = new Quaternion().setFromUnitVectors(_UP, dir);
  const g = new CylinderGeometry(radius, radius, len, 6);
  g.applyMatrix4(new Matrix4().compose(mid, quat, _ONE));
  body.addGeometry(g, pipeHex);
  g.dispose();
  // Riveted brass end-flange collars sealing both anchor sockets cleanly
  for (const frac of [0.12, 0.5, 0.88]) {
    const pos = a.clone().addScaledVector(delta, frac);
    const cg = new CylinderGeometry(radius * 1.28, radius * 1.28, 0.09, 6);
    cg.applyMatrix4(new Matrix4().compose(pos, quat, _ONE));
    body.addGeometry(cg, collarHex);
    cg.dispose();
  }
}

/**
 * Overhanging timber balcony with bracket corbels, balustrade rail, and optional draped woven textiles.
 * Always sits cleanly anchored to a wall face (`+z`, `-z`, `+x`, `-x`).
 */
function timberBalcony(
  body: MeshComposer,
  x: number,
  floorY: number,
  z: number,
  len: number,
  proj: number,
  facing: FaceDir,
  opts: {
    railColor?: number;
    drapes?: readonly number[];
  } = {},
): void {
  const railCol = opts.railColor ?? PALETTE.timberMid;
  const alongX = facing === "+z" || facing === "-z";
  const sign = facing === "+z" || facing === "+x" ? 1 : -1;
  const cx = alongX ? x : x + sign * (proj * 0.5);
  const cz = alongX ? z + sign * (proj * 0.5) : z;
  const bw = alongX ? len : proj;
  const bd = alongX ? proj : len;

  // Deck plank slab + corbel beams underneath
  body.box(bw, 0.12, bd, PALETTE.timberDark, cx, floorY, cz);
  const corbelCount = Math.max(2, Math.round(len / 1.1) + 1);
  for (let i = 0; i < corbelCount; i++) {
    const t = corbelCount > 1 ? i / (corbelCount - 1) - 0.5 : 0;
    const off = t * (len - 0.36);
    if (alongX) {
      body.box(0.10, 0.20, proj * 0.86, PALETTE.timberDark, x + off, floorY - 0.20, z + sign * (proj * 0.40));
    } else {
      body.box(proj * 0.86, 0.20, 0.10, PALETTE.timberDark, x + sign * (proj * 0.40), floorY - 0.20, z + off);
    }
  }

  // Balustrade posts + top handrail
  const railH = 0.50;
  const edgeOff = sign * (proj - 0.06);
  const postCount = Math.max(3, Math.round(len / 0.72) + 1);
  for (let i = 0; i < postCount; i++) {
    const t = postCount > 1 ? i / (postCount - 1) - 0.5 : 0;
    const off = t * (len - 0.16);
    if (alongX) {
      body.box(0.07, railH, 0.07, PALETTE.timberDark, x + off, floorY + 0.12, z + edgeOff);
    } else {
      body.box(0.07, railH, 0.07, PALETTE.timberDark, x + edgeOff, floorY + 0.12, z + off);
    }
  }
  if (alongX) {
    body.box(len + 0.06, 0.08, 0.10, railCol, x, floorY + 0.12 + railH, z + edgeOff);
    for (const sx of [-1, 1]) {
      body.box(0.08, 0.08, proj, railCol, x + sx * (len * 0.5 - 0.04), floorY + 0.12 + railH, z + sign * (proj * 0.5));
    }
  } else {
    body.box(0.10, 0.08, len + 0.06, railCol, x + edgeOff, floorY + 0.12 + railH, z);
    for (const sz of [-1, 1]) {
      body.box(proj, 0.08, 0.08, railCol, x + sign * (proj * 0.5), floorY + 0.12 + railH, z + sz * (len * 0.5 - 0.04));
    }
  }

  // Optional draped colorful tapestries hanging over the front handrail
  const drapes = opts.drapes;
  if (drapes && drapes.length > 0) {
    const usable = len * 0.78;
    const step = usable / drapes.length;
    for (let i = 0; i < drapes.length; i++) {
      const off = -usable * 0.5 + (i + 0.5) * step;
      const panelW = step * 0.68;
      const panelH = 0.62 + (i % 2) * 0.14;
      const drapeTop = floorY + 0.12 + railH + 0.02;
      if (alongX) {
        body.box(panelW, panelH, 0.06, drapes[i]!, x + off, drapeTop - panelH, z + sign * (proj + 0.02));
      } else {
        body.box(0.06, panelH, panelW, drapes[i]!, x + sign * (proj + 0.02), drapeTop - panelH, z + off);
      }
    }
  }
}

/** Sunlit louvered ridge clerestory lantern crowning pitched/hipped craft halls (dark shadowed louver slats, ZERO bright yellow!). */
function clerestoryMonitor(
  body: MeshComposer,
  roof: MeshComposer,
  x: number,
  baseY: number,
  z: number,
  w: number,
  h: number,
  d: number,
  ry = 0,
  opts: { wallColor?: number; trimColor?: number; roofH?: number; brassFinials?: boolean } = {},
): void {
  const wallCol = opts.wallColor ?? PALETTE.plasterWarm;
  const trimCol = opts.trimColor ?? PALETTE.timberDark;
  const roofH = opts.roofH ?? Math.max(0.42, d * 0.42);
  body.box(w, h, d, wallCol, x, baseY, z, ry);
  // A continuous cedar sill and two bronze dividers frame both elevations.
  body.box(w + 0.16, 0.10, d + 0.30, trimCol, x, baseY + h - 0.10, z, ry);
  body.box(w - 0.28, h * 0.48, d + 0.10, PALETTE.windowDark, x, baseY + h * 0.24, z, ry);
  body.box(w - 0.14, 0.08, d + 0.26, 0x995435, x, baseY + h * 0.24 - 0.08, z, ry);
  for (const u of [-w * 0.16, w * 0.16]) {
    body.box(0.076, h * 0.48, d + 0.20, PALETTE.brass,
      x + Math.cos(ry) * u, baseY + h * 0.24, z - Math.sin(ry) * u, ry);
  }
  overhangingGableRoof(body, roof, w, baseY + h, d, roofH, x, z, ry, {
    wallColor: wallCol,
    trimColor: trimCol,
    eaveOver: 0.18,
    gableOver: 0.14,
    thickness: 0.10,
    bargeboards: false,
  });
  if (opts.brassFinials) {
    for (const sx of [-w * 0.42, w * 0.42]) {
      const fx = x + Math.cos(ry) * sx;
      const fz = z - Math.sin(ry) * sx;
      body.cyl(0.047, 0.115, 0.34, 6, SUMER.copperRiveted, fx, baseY + h + roofH, fz);
      octa(body, 0.09, PALETTE.brass, fx, baseY + h + roofH + 0.38, fz, 0.85, 1.3, 0.85);
    }
  }
}

/** Domed stone grain silo with timber/bronze hoop bands and conical or domed roof cap. */
function grainSilo(
  body: MeshComposer,
  roof: MeshComposer,
  x: number,
  baseY: number,
  z: number,
  r: number,
  shaftH: number,
  opts: {
    capKind?: "terracottaDome" | "roofDome" | "copperDome" | "thatchCone";
    bandColor?: number;
    lapisBand?: boolean;
    finial?: boolean;
  } = {},
): number {
  const baseH = 0.56;
  const bandCol = opts.bandColor ?? PALETTE.timberDark;
  body.cyl(r * 0.96, r * 1.04, baseH, 8, PALETTE.stoneDark, x, baseY, z, 0, Math.PI / 8);
  body.cyl(r * 0.92, r * 0.95, shaftH, 8, PALETTE.plasterWarm, x, baseY + baseH, z, 0, Math.PI / 8);
  const bands = shaftH >= 3.2 ? 3 : 2;
  for (let i = 1; i <= bands; i++) {
    const by = baseY + baseH + (i / (bands + 1)) * shaftH;
    openCyl(body, r * 0.98, r * 0.98, 0.11, 8, bandCol, x, by, z, Math.PI / 8);
  }
  const topY = baseY + baseH + shaftH;
  if (opts.lapisBand) {
    openCyl(body, r * 0.99, r * 0.99, 0.28, 8, SUMER.lapisGlaze, x, topY - 0.36, z, Math.PI / 8);
  }
  body.cyl(r * 1.04, r * 0.96, 0.16, 8, PALETTE.stoneLight, x, topY - 0.04, z, 0, Math.PI / 8);
  const capBase = topY + 0.11;
  let apexY = capBase;
  const capKind = opts.capKind ?? "terracottaDome";
  if (capKind === "thatchCone") {
    body.cone(r * 1.08, r * 1.15, 8, PALETTE.thatch, x, capBase, z, Math.PI / 8);
    apexY = capBase + r * 1.15;
  } else if (capKind === "roofDome") {
    roof.dome(r * 0.99, 8, PALETTE.whiteRoofBase, x, capBase, z, 0.92);
    apexY = capBase + r * 0.92;
  } else if (capKind === "copperDome") {
    body.dome(r * 0.99, 8, SUMER.copperRiveted, x, capBase, z, 0.95);
    openCyl(body, r * 1.02, r * 1.02, 0.09, 8, PALETTE.brass, x, capBase, z, Math.PI / 8);
    apexY = capBase + r * 0.95;
  } else {
    body.dome(r * 0.99, 8, PALETTE.terracotta, x, capBase, z, 0.90);
    apexY = capBase + r * 0.90;
  }
  if (opts.finial) {
    body.cyl(0.03, 0.05, 0.34, 6, PALETTE.brass, x, apexY - 0.02, z);
    octa(body, 0.10, PALETTE.brass, x, apexY + 0.35, z, 0.85, 1.35, 0.85);
    apexY += 0.48;
  }
  return apexY;
}

/** Sunlit burnished copper alembic courtyard pavilion for high-tier Wineries (L7–L10). */
function copperAlembicPavilion(
  body: MeshComposer,
  roof: MeshComposer,
  x: number,
  baseY: number,
  z: number,
  twinStills = false,
): void {
  const pw = twinStills ? 2.40 : 1.75;
  const pd = 1.65;
  const ph = 2.05;
  // Stone dais pad
  body.box(pw, 0.22, pd, PALETTE.stoneLight, x, baseY, z);
  const deckY = baseY + 0.22;
  // 4 slender dressed-stone / cedar pavilion corner columns supporting overhanging hipped tiled canopy
  const px = pw * 0.43;
  const pz = pd * 0.41;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      classicalColumn(body, x + sx * px, deckY, z + sz * pz, 0.085, ph);
    }
  }
  hippedRoofWithEaves(body, roof, pw, deckY + ph, pd, 0.72, x, z, {
    ridgeW: pw * 0.38,
    ridgeD: 0.22,
    overhang: 0.32,
    corniceColor: PALETTE.timberMid,
  });

  // Brick hearth base + riveted copper pot-still dome + anchored swan-neck condenser coil into oak cooling tub!
  const offsets = twinStills ? [-0.52, 0.36] : [-0.24];
  for (const ox of offsets) {
    const sx = x + ox;
    body.cyl(0.32, 0.36, 0.44, 8, PALETTE.brickWarm, sx, deckY, z - 0.14);
    body.cyl(0.30, 0.32, 0.42, 8, SUMER.copperRiveted, sx, deckY + 0.44, z - 0.14);
    openCyl(body, 0.33, 0.33, 0.06, 8, PALETTE.brass, sx, deckY + 0.62, z - 0.14);
    body.dome(0.30, 8, SUMER.copperRiveted, sx, deckY + 0.85, z - 0.14, 1.05);
    body.cyl(0.09, 0.14, 0.34, 6, PALETTE.brass, sx, deckY + 1.10, z - 0.14);
    // Cleanly anchored swan-neck pipe curving down into the wooden cooling tub!
    const tubX = twinStills ? x + 0.86 : x + 0.44;
    const tubZ = z + 0.22;
    anchoredPipe(body, sx, deckY + 1.42, z - 0.14, (sx + tubX) * 0.5, deckY + 1.50, (z - 0.14 + tubZ) * 0.5, 0.045, PALETTE.brass, SUMER.copperRiveted);
    anchoredPipe(body, (sx + tubX) * 0.5, deckY + 1.50, (z - 0.14 + tubZ) * 0.5, tubX, deckY + 0.58, tubZ, 0.045, PALETTE.brass, SUMER.copperRiveted);
  }
  const tubX = twinStills ? x + 0.86 : x + 0.44;
  const tubZ = z + 0.22;
  body.cyl(0.28, 0.25, 0.60, 8, PALETTE.timberMid, tubX, deckY, tubZ);
  openCyl(body, 0.29, 0.29, 0.06, 8, PALETTE.iron, tubX, deckY + 0.16, tubZ);
  openCyl(body, 0.29, 0.29, 0.06, 8, PALETTE.iron, tubX, deckY + 0.46, tubZ);
  body.cyl(0.24, 0.24, 0.05, 8, ACCENT.waterTurquoise, tubX, deckY + 0.58, tubZ);
}

/** Stacked horizontal oak wine barrel rack (3 bottom + 2 top) sitting neatly on a timber skid. */
function barrelRack(body: MeshComposer, x: number, baseY: number, z: number, ry = 0): void {
  body.box(1.38, 0.12, 0.62, PALETTE.timberDark, x, baseY, z, ry);
  const c = Math.cos(ry);
  const s = Math.sin(ry);
  const put = (lx: number, ly: number) => {
    oakBarrel(body, x + lx * c, baseY + ly, z - lx * s, 0.96, true, ry);
  };
  put(-0.44, 0.10);
  put(0.0, 0.10);
  put(0.44, 0.10);
  put(-0.22, 0.47);
  put(0.22, 0.47);
}

/** Bread counter table loaded with golden crusty loaves. */
function breadStall(body: MeshComposer, x: number, baseY: number, z: number): void {
  body.box(1.32, 0.48, 0.44, PALETTE.timberMid, x, baseY, z);
  body.box(1.38, 0.07, 0.50, PALETTE.clothCream, x, baseY + 0.48, z);
  for (const lx of [-0.42, -0.14, 0.14, 0.42]) {
    centeredCyl(body, 0.10, 0.10, 0.24, 6, ACCENT.breadLoaf, x + lx, baseY + 0.60, z, 0, 0, Math.PI * 0.5);
  }
}

/** Stationary stone crane pedestal + braced mast for animated pivoting jib crane booms. */
function craneMastPedestal(
  body: MeshComposer,
  x: number,
  baseY: number,
  z: number,
  pedH: number,
  mastH: number,
  opts: { pedW?: number; brassTrim?: boolean; lapisBand?: boolean } = {},
): number {
  const pw = opts.pedW ?? 1.42;
  body.plinth(pw, pw, pedH, PALETTE.stoneDark, x, baseY, z);
  if (opts.lapisBand && pedH >= 1.2) {
    body.box(pw * 0.96, 0.24, pw * 0.96, SUMER.lapisGlaze, x, baseY + pedH * 0.52, z);
  }
  if (opts.brassTrim) {
    body.box(pw + 0.08, 0.10, pw + 0.08, PALETTE.brass, x, baseY + pedH - 0.06, z);
  }
  body.box(0.30, mastH, 0.30, PALETTE.timberDark, x, baseY + pedH, z);
  const braceY = baseY + pedH;
  const braceReach = Math.min(pw * 0.38, 0.54);
  const braceRise = Math.min(mastH * 0.42, 1.35);
  timberStrut(body, x + braceReach, braceY, z, x + 0.10, braceY + braceRise, z, 0.10, PALETTE.timberMid);
  timberStrut(body, x - braceReach, braceY, z, x - 0.10, braceY + braceRise, z, 0.10, PALETTE.timberMid);
  timberStrut(body, x, braceY, z + braceReach, x, braceY + braceRise, z + 0.10, 0.10, PALETTE.timberMid);
  timberStrut(body, x, braceY, z - braceReach, x, braceY + braceRise, z - 0.10, 0.10, PALETTE.timberMid);
  return baseY + pedH + mastH;
}

/** Recessed stone millrace trough + recessed timber launder flume feeding an animated overshot wooden waterwheel (`spinZ`, zero Z-fighting!). */
function waterwheelMillrace(
  body: MeshComposer,
  x: number,
  baseY: number,
  z: number,
  wheelR: number,
  elevated = false,
): AnimatedSubPart {
  // Recessed stone millrace floor (`baseY .. baseY + 0.08`) + 4 non-overlapping rim walls (`baseY + 0.08 .. baseY + 0.25`)
  body.box(1.62, 0.08, 0.70, PALETTE.stoneDark, x, baseY, z);
  body.box(1.62, 0.17, 0.10, PALETTE.stoneLight, x, baseY + 0.08, z - 0.30);
  body.box(1.62, 0.17, 0.10, PALETTE.stoneLight, x, baseY + 0.08, z + 0.30);
  body.box(0.10, 0.17, 0.50, PALETTE.stoneLight, x - 0.76, baseY + 0.08, z);
  body.box(0.10, 0.17, 0.50, PALETTE.stoneLight, x + 0.76, baseY + 0.08, z);
  // Water strictly `0.10u` above recessed stone floor & `0.07u` below coping rim!
  body.box(1.40, 0.09, 0.48, PALETTE.waterBlue, x, baseY + 0.09, z);

  const axleY = baseY + wheelR + 0.28;
  body.box(0.16, axleY - baseY + 0.24, 0.16, PALETTE.timberDark, x, baseY + 0.16, z - 0.30);
  if (elevated) {
    // Arched stone aqueduct pier carrying the water launder cleanly above the overshot wheel
    body.box(0.46, axleY + wheelR - baseY + 0.05, 0.46, PALETTE.stoneLight, x, baseY, z - 0.92);
  }
  const flumeY = axleY + wheelR + 0.04;
  // Recessed timber launder trough (`0.08u` strict water clearance above timber bed!)
  body.box(0.34, 0.06, 1.15, PALETTE.timberMid, x, flumeY, z - 0.42);
  body.box(0.06, 0.13, 1.15, PALETTE.timberDark, x - 0.14, flumeY + 0.06, z - 0.42);
  body.box(0.06, 0.13, 1.15, PALETTE.timberDark, x + 0.14, flumeY + 0.06, z - 0.42);
  body.box(0.20, 0.07, 1.08, PALETTE.waterBlue, x, flumeY + 0.07, z - 0.42);
  return buildAnimatedWaterwheel(wheelR, [x, axleY, z]);
}

// ============================================================================
// 1. BAKERY L4 -> L10 (Stone Windmill + Bakehouse + Granary Silos + Hearth)
// ============================================================================

function buildBakeryL4(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(6.85, 6.55, 0.36, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.36;

  // Grand octagonal stone windmill tower on rear-left
  const { axleY, axleZ } = buildWindmillTower(body, roof, -1.35, baseY, -1.05, {
    rBase: 1.38,
    rMid: 1.12,
    rTop: 0.86,
    baseH: 2.25,
    shaftH: 2.75,
    capH: 1.62,
    finial: true,
  });
  const animated = buildWindmillSails(2.45, [-1.35, axleY, axleZ]);

  // Two-story timber-framed bakehouse wing on +X with quoins & shuttered windows
  timberFramedBox(body, 2.95, 2.95, 2.75, 1.35, baseY, 0.35, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.12,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 1.48,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 2.95, baseY + 2.95, 2.75, 1.28, 1.35, 0.35, 0, {
    wallColor: PALETTE.plasterCream,
    eaveOver: 0.24,
    gableOver: 0.20,
  });
  glowingFirebox(body, 0.65, baseY + 0.08, 1.72, 0.68, 0.66);
  glowingFirebox(body, 1.55, baseY + 0.08, 1.72, 0.68, 0.66);
  archedDoorway(body, 2.38, baseY, 1.725, 0.58, 0.98, "+z");
  for (const wx of [0.68, 1.98]) {
    framedWindow(body, wx, baseY + 1.88, 1.725, 0.50, 0.54, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
  }
  framedWindow(body, 2.825, baseY + 1.88, 0.35, 0.50, 0.54, "+x", { shutters: true });
  framedWindow(body, 1.35, baseY + 1.88, -1.025, 0.50, 0.54, "-z", { shutters: true });
  corbelledChimney(body, 2.32, baseY + 2.75, -0.52, 0.46, 2.55, PALETTE.brickDark);

  // Striped storefront awning + golden bread counter
  stripedAwning(body, roof, 1.35, baseY + 1.44, 2.22, 2.65, 0.94, baseY, "+z");
  breadStall(body, 1.65, baseY, 2.48);

  // Twin domed stone grain silos linked by an overhead timber grain chute
  grainSilo(body, roof, 1.18, baseY, -2.02, 0.74, 2.85, { capKind: "terracottaDome" });
  grainSilo(body, roof, 2.52, baseY, -1.96, 0.66, 2.35, { capKind: "roofDome" });
  body.box(1.30, 0.42, 0.56, PALETTE.timberMid, 1.85, baseY + 1.95, -2.00);

  // Courtyard flour pallets & wheelbarrow
  body.box(1.30, 0.08, 0.95, PALETTE.timberDark, -1.15, baseY, 2.20);
  flourSack(body, -1.48, baseY + 0.08, 2.05, 1.15);
  flourSack(body, -0.95, baseY + 0.08, 2.05, 1.15);
  flourSack(body, -1.25, baseY + 0.08, 2.42, 1.08);
  flourSack(body, -1.18, baseY + 0.44, 2.18, 1.02);
  wheelbarrow(body, -2.35, baseY, 1.95, ACCENT.flourSack, 0.4);

  return finalizeClassicBundle("bakeryL4", body, roof, { width: 7.4, depth: 7.2, height: 8.9 }, animated);
}

function buildBakeryL5(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(7.15, 6.85, 0.38, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.38;

  // Taller stone-and-plaster windmill tower stepped forward for full open-air sail clearance
  const { axleY, axleZ } = buildWindmillTower(body, roof, -1.62, baseY, -0.52, {
    rBase: 1.40,
    rMid: 1.14,
    rTop: 0.88,
    baseH: 2.55,
    shaftH: 3.15,
    capH: 1.66,
    finial: true,
  });
  const animated = buildWindmillSails(2.34, [-1.62, axleY, axleZ]);

  // L-shaped two-and-a-half story Guild Bakehouse with upper grain-loft dormer
  timberFramedBox(body, 3.25, 3.45, 2.55, 1.56, baseY, -0.58, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.25,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 1.72,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 3.25, baseY + 3.45, 2.55, 1.34, 1.56, -0.58, 0, {
    wallColor: PALETTE.plasterCream,
    eaveOver: 0.24,
    gableOver: 0.20,
  });
  // Front-facing cross-gable grain loft hoist wing projecting over ground bakery loggia
  timberFramedBox(body, 1.88, 2.55, 1.65, 1.98, baseY, 1.22, {
    wallColor: PALETTE.plasterWarm,
    lowerStoneH: 1.10,
    lowerColor: PALETTE.stoneMid,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 1.65, baseY + 2.55, 1.88, 0.94, 1.98, 1.22, Math.PI * 0.5, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.22,
    gableOver: 0.18,
  });
  // Timber hoist beam projecting from upper loft gable
  body.box(0.14, 0.14, 0.82, PALETTE.timberDark, 1.98, baseY + 2.86, 2.22);
  framedWindow(body, 1.98, baseY + 1.55, 2.045, 0.56, 0.58, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });

  // Ground stone colonnade loggia shading twin glowing brick bread ovens
  for (const cx of [0.22, 0.98, 1.74]) {
    classicalColumn(body, cx, baseY, 1.22, 0.095, 1.35);
  }
  body.box(1.88, 0.14, 0.45, PALETTE.stoneLight, 0.98, baseY + 1.35, 1.12);
  glowingFirebox(body, 0.48, baseY + 0.08, 0.72, 0.64, 0.66);
  glowingFirebox(body, 1.28, baseY + 0.08, 0.72, 0.64, 0.66);
  archedDoorway(body, 1.98, baseY, 2.045, 0.64, 1.02, "+z");
  for (const wx of [0.68, 2.38]) {
    framedWindow(body, wx, baseY + 2.25, 0.695, 0.50, 0.56, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
  }
  framedWindow(body, 3.185, baseY + 2.25, -0.58, 0.50, 0.56, "+x", { shutters: true });
  corbelledChimney(body, 2.65, baseY + 3.25, -1.32, 0.50, 3.05, PALETTE.brickDark);

  // Twin tall banded grain silos behind the bakehouse
  grainSilo(body, roof, 0.88, baseY, -2.42, 0.74, 3.35, { capKind: "terracottaDome", finial: true });
  grainSilo(body, roof, 2.36, baseY, -2.38, 0.70, 2.95, { capKind: "roofDome" });

  // Striped storefront bread stall, flour sacks & firewood stack
  stripedAwning(body, roof, 0.35, baseY + 1.38, 1.92, 1.92, 0.90, baseY, "+z");
  breadStall(body, 0.35, baseY, 2.24);
  flourSack(body, -1.45, baseY, 2.25, 1.18);
  flourSack(body, -0.92, baseY, 2.32, 1.12);
  flourSack(body, -1.20, baseY + 0.36, 2.26, 1.02);
  woodpile(body, -2.55, baseY, 1.85, 0.15);

  return finalizeClassicBundle("bakeryL5", body, roof, { width: 7.6, depth: 7.4, height: 9.6 }, animated);
}

function buildBakeryL6(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(7.45, 7.15, 0.40, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.40;

  // Towering octagonal stone windmill stepped cleanly forward for open sail clearance
  const { axleY, axleZ } = buildWindmillTower(body, roof, -1.64, baseY, -0.42, {
    rBase: 1.44,
    rMid: 1.16,
    rTop: 0.90,
    baseH: 2.90,
    shaftH: 3.55,
    capH: 1.74,
    finial: true,
  });
  const animated = buildWindmillSails(2.34, [-1.64, axleY, axleZ]);

  // 3-story timber-framed Courtyard Millhouse with hipped roof & clerestory monitor
  timberFramedBox(body, 3.45, 4.15, 2.65, 1.62, baseY, -0.68, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.38,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 2.55,
    quoins: true,
  });
  hippedRoofWithEaves(body, roof, 3.45, baseY + 4.15, 2.65, 1.32, 1.62, -0.68, {
    ridgeW: 1.75,
    ridgeD: 0.42,
    overhang: 0.38,
  });
  clerestoryMonitor(body, roof, 1.62, baseY + 5.36, -0.68, 1.78, 0.62, 0.90, 0, {
    wallColor: PALETTE.plasterWarm,
    roofH: 0.46,
  });

  // Shuttered 2nd & 3rd floor windows + upper timber balcony overlooking flour court
  for (const wx of [0.58, 1.62, 2.66]) {
    framedWindow(body, wx, baseY + 1.72, 0.645, 0.48, 0.54, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 3.00, 0.645, 0.48, 0.54, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  }
  timberBalcony(body, 1.62, baseY + 2.65, 0.645, 2.65, 0.60, "+z");
  framedWindow(body, 3.345, baseY + 1.85, -0.68, 0.50, 0.56, "+x", { shutters: true });
  framedWindow(body, 3.345, baseY + 3.05, -0.68, 0.50, 0.56, "+x", { shutters: true });
  framedWindow(body, 1.62, baseY + 3.05, -2.005, 0.52, 0.56, "-z", { shutters: true });

  // Ground arched twin-oven hearth hall + tall corbelled brick chimney
  glowingFirebox(body, 0.68, baseY + 0.08, 0.64, 0.66, 0.68);
  glowingFirebox(body, 1.62, baseY + 0.08, 0.64, 0.66, 0.68);
  archedDoorway(body, 2.62, baseY, 0.645, 0.68, 1.12, "+z");
  corbelledChimney(body, 2.86, baseY + 3.95, -1.52, 0.52, 3.45, PALETTE.brickDark);

  // Twin tall stone grain silos at rear linked by stone bridgeway
  grainSilo(body, roof, 0.72, baseY, -2.55, 0.76, 3.95, { capKind: "terracottaDome", finial: true });
  grainSilo(body, roof, 2.38, baseY, -2.52, 0.76, 3.65, { capKind: "roofDome", finial: true });
  body.box(1.55, 0.55, 0.66, PALETTE.stoneLight, 1.55, baseY + 2.65, -2.54);

  // Front cross-gabled bakery shop pavilion + striped awning + bread display + flour court
  timberFramedBox(body, 1.72, 1.95, 1.52, 2.38, baseY, 1.82, {
    wallColor: PALETTE.plasterWarm,
    lowerStoneH: 0.72,
    lowerColor: PALETTE.stoneMid,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 1.52, baseY + 1.95, 1.72, 0.86, 2.38, 1.82, Math.PI * 0.5, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.22,
    gableOver: 0.16,
  });
  stripedAwning(body, roof, 0.58, baseY + 1.40, 1.72, 2.02, 0.90, baseY, "+z");
  breadStall(body, 0.58, baseY, 2.15);
  flourSack(body, -1.42, baseY, 2.35, 1.20);
  flourSack(body, -0.88, baseY, 2.42, 1.14);
  flourSack(body, -1.16, baseY + 0.38, 2.36, 1.05);
  cypressTree(body, -2.75, baseY, 2.35, 2.10, true);

  return finalizeClassicBundle("bakeryL6", body, roof, { width: 7.8, depth: 7.6, height: 10.4 }, animated);
}

function buildBakeryL7(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(7.60, 7.35, 0.42, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.42;

  // Monumental octagonal stone windmill stepped forward so sails spin cleanly in open daylight
  const { axleY, axleZ } = buildWindmillTower(body, roof, -1.66, baseY, -0.36, {
    rBase: 1.46,
    rMid: 1.18,
    rTop: 0.90,
    baseH: 3.30,
    shaftH: 3.95,
    capH: 1.80,
    finial: true,
  });
  openCyl(body, 1.22, 1.22, 0.22, 8, SUMER.copperRiveted, -1.66, baseY + 3.05, -0.36, Math.PI / 8);
  const animated = buildWindmillSails(2.30, [-1.66, axleY, axleZ]);

  // 3.5-story Grand Stone Flour Mill & Domed Hearth Hall
  timberFramedBox(body, 3.55, 4.95, 2.68, 1.66, baseY, -0.72, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.55,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 3.18,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 3.55, baseY + 4.95, 2.68, 1.48, 1.66, -0.72, 0, {
    wallColor: PALETTE.plasterCream,
    eaveOver: 0.26,
    gableOver: 0.22,
  });
  clerestoryMonitor(body, roof, 1.66, baseY + 6.22, -0.72, 2.25, 0.72, 1.00, 0, {
    wallColor: PALETTE.plasterCream,
    roofH: 0.50,
    brassFinials: true,
  });

  // Ground stone colonnade arcade fronting arched bread ovens
  for (const cx of [0.12, 0.89, 1.66, 2.43, 3.20]) {
    classicalColumn(body, cx, baseY, 1.02, 0.095, 1.52);
  }
  body.box(3.42, 0.18, 0.56, PALETTE.stoneLight, 1.66, baseY + 1.52, 0.88);
  glowingFirebox(body, 0.56, baseY + 0.08, 0.62, 0.62, 0.66);
  glowingFirebox(body, 1.66, baseY + 0.08, 0.62, 0.62, 0.66);
  archedDoorway(body, 2.74, baseY, 0.625, 0.68, 1.18, "+z", { doorColor: ACCENT.bronzeDoor, step: false });

  // Multi-story shuttered windows + overhanging timber loft balcony
  for (const wx of [0.58, 1.66, 2.74]) {
    framedWindow(body, wx, baseY + 2.08, 0.625, 0.50, 0.58, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 3.65, 0.625, 0.50, 0.58, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  }
  timberBalcony(body, 1.66, baseY + 3.24, 0.625, 2.92, 0.60, "+z");
  framedWindow(body, 3.435, baseY + 2.15, -0.72, 0.52, 0.58, "+x", { shutters: true });
  framedWindow(body, 3.435, baseY + 3.65, -0.72, 0.52, 0.58, "+x", { shutters: true });

  // Twin copper-capped granary silos + anchored copper grain conveyor chute from windmill!
  grainSilo(body, roof, 0.72, baseY, -2.62, 0.78, 4.55, { capKind: "copperDome", bandColor: PALETTE.brass, finial: true });
  grainSilo(body, roof, 2.46, baseY, -2.58, 0.76, 4.15, { capKind: "terracottaDome", bandColor: PALETTE.timberDark, finial: true });
  anchoredPipe(body, -1.08, baseY + 4.45, -1.25, 0.72, baseY + 3.95, -2.62, 0.11, SUMER.copperRiveted, PALETTE.brass);

  // Tall corbelled brick bakery chimney + brass grain hopper in courtyard
  corbelledChimney(body, 2.98, baseY + 4.60, -1.58, 0.54, 3.85, PALETTE.brickDark);
  body.box(0.88, 0.58, 0.88, PALETTE.timberDark, -1.42, baseY, 2.08);
  body.cyl(0.54, 0.22, 0.76, 8, PALETTE.brass, -1.42, baseY + 0.58, 2.08);
  openCyl(body, 0.56, 0.56, 0.08, 8, SUMER.copperRiveted, -1.42, baseY + 1.26, 2.08);

  // Striped bread market awning, bread stall, flour sacks & cypresses
  stripedAwning(body, roof, 1.66, baseY + 1.56, 1.88, 2.55, 0.96, baseY, "+z");
  breadStall(body, 1.66, baseY, 2.38);
  flourSack(body, -0.25, baseY, 2.55, 1.18);
  flourSack(body, 0.24, baseY, 2.62, 1.12);
  cypressTree(body, -2.85, baseY, 2.45, 2.30, true);
  cypressTree(body, 3.08, baseY, 2.55, 2.15, true);

  return finalizeClassicBundle("bakeryL7", body, roof, { width: 8.0, depth: 7.8, height: 11.2 }, animated);
}

function buildBakeryL8(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(7.72, 7.45, 0.44, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.44;

  // Grand octagonal windmill tower with deep lapis glaze collar & open front-west sail clearance
  const { axleY, axleZ } = buildWindmillTower(body, roof, -1.66, baseY, -0.34, {
    rBase: 1.48,
    rMid: 1.20,
    rTop: 0.92,
    baseH: 3.70,
    shaftH: 4.35,
    capH: 1.86,
    finial: true,
  });
  openCyl(body, 1.24, 1.24, 0.28, 8, SUMER.lapisGlaze, -1.66, baseY + 3.25, -0.34, Math.PI / 8);
  openCyl(body, 1.26, 1.26, 0.10, 8, PALETTE.brass, -1.66, baseY + 3.53, -0.34, Math.PI / 8);
  const animated = buildWindmillSails(2.30, [-1.66, axleY, axleZ]);

  // 3.5-story Master Bakers' Exchange with Mediterranean stepped eave skirt & hipped tiled roof
  timberFramedBox(body, 3.62, 5.45, 2.72, 1.66, baseY, -0.72, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.65,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 3.45,
    quoins: true,
  });
  hippedRoofWithEaves(body, roof, 3.62, baseY + 5.45, 2.72, 0.72, 1.66, -0.72, {
    ridgeW: 2.78,
    ridgeD: 2.08,
    overhang: 0.36,
    corniceColor: PALETTE.stoneLight,
  });
  // Recessed stepped 4th-story grain loft pavilion emerging cleanly from the tiled skirt
  timberFramedBox(body, 2.78, 1.48, 2.08, 1.66, baseY + 6.08, -0.72, {
    wallColor: PALETTE.plasterWarm,
    timberColor: PALETTE.timberDark,
  });
  hippedRoofWithEaves(body, roof, 2.78, baseY + 7.56, 2.08, 1.32, 1.66, -0.72, {
    ridgeW: 1.20,
    ridgeD: 0.30,
    overhang: 0.40,
    ridgeColor: PALETTE.brass,
  });
  body.cyl(0.04, 0.06, 0.46, 6, PALETTE.brass, 1.66, baseY + 8.90, -0.72);
  octa(body, 0.13, PALETTE.brass, 1.66, baseY + 9.38, -0.72, 0.85, 1.35, 0.85);

  // Shuttered windows across 3 full habitable stories + timber balcony
  for (const wx of [0.56, 1.66, 2.76]) {
    framedWindow(body, wx, baseY + 2.15, 0.64, 0.50, 0.58, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 3.92, 0.64, 0.50, 0.58, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  }
  for (const wx of [1.02, 2.30]) {
    framedWindow(body, wx, baseY + 6.50, 0.32, 0.48, 0.52, "+z", { shutters: true });
    framedWindow(body, wx, baseY + 6.50, -1.76, 0.48, 0.52, "-z", { shutters: true });
  }
  timberBalcony(body, 1.66, baseY + 3.48, 0.64, 3.05, 0.62, "+z");
  framedWindow(body, 3.47, baseY + 2.15, -0.72, 0.52, 0.58, "+x", { shutters: true });
  framedWindow(body, 3.47, baseY + 3.92, -0.72, 0.52, 0.58, "+x", { shutters: true });

  // Ground colonnaded hearth gallery with 3 arched brick ovens + dual corbelled chimneys
  for (const cx of [0.10, 0.88, 1.66, 2.44, 3.22]) {
    classicalColumn(body, cx, baseY, 1.06, 0.10, 1.62);
  }
  body.box(3.52, 0.18, 0.56, PALETTE.stoneLight, 1.66, baseY + 1.62, 0.92);
  glowingFirebox(body, 0.54, baseY + 0.08, 0.62, 0.60, 0.68);
  glowingFirebox(body, 1.66, baseY + 0.08, 0.62, 0.60, 0.68);
  glowingFirebox(body, 2.78, baseY + 0.08, 0.62, 0.60, 0.68);
  corbelledChimney(body, 3.02, baseY + 5.10, -1.62, 0.54, 4.15, PALETTE.brickDark);
  corbelledChimney(body, 0.34, baseY + 5.10, -1.62, 0.48, 3.55, PALETTE.brickWarm);

  // Twin tall granary silos + anchored copper grain conveyor from windmill to silos
  grainSilo(body, roof, 0.72, baseY, -2.66, 0.80, 5.25, { capKind: "copperDome", bandColor: PALETTE.brass, lapisBand: true, finial: true });
  grainSilo(body, roof, 2.50, baseY, -2.62, 0.78, 4.75, { capKind: "roofDome", bandColor: PALETTE.timberDark, finial: true });
  anchoredPipe(body, -1.08, baseY + 5.15, -1.25, 0.72, baseY + 4.65, -2.66, 0.11, SUMER.copperRiveted, PALETTE.brass);
  anchoredPipe(body, 0.72, baseY + 4.30, -2.66, 2.50, baseY + 4.10, -2.62, 0.10, SUMER.copperRiveted, PALETTE.brass);

  // Front courtyard brass grain hopper, striped pastry stall, flour sacks & cypresses
  body.box(0.92, 0.64, 0.92, PALETTE.timberDark, -1.48, baseY, 2.15);
  body.cyl(0.58, 0.24, 0.82, 8, PALETTE.brass, -1.48, baseY + 0.64, 2.15);
  stripedAwning(body, roof, 1.66, baseY + 1.62, 1.96, 2.75, 0.96, baseY, "+z");
  breadStall(body, 1.66, baseY, 2.46);
  flourSack(body, -0.25, baseY, 2.65, 1.20);
  flourSack(body, 0.25, baseY, 2.72, 1.15);
  cypressTree(body, -2.92, baseY, 2.55, 2.40, true);
  cypressTree(body, 3.16, baseY, 2.62, 2.25, true);

  return finalizeClassicBundle("bakeryL8", body, roof, { width: 8.0, depth: 7.9, height: 12.0 }, animated);
}

function buildBakeryL9(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(7.80, 7.55, 0.46, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.46;

  // Towering octagonal limestone & deep lapis windmill keep stepped cleanly forward
  const { axleY, axleZ } = buildWindmillTower(body, roof, -1.66, baseY, -0.32, {
    rBase: 1.50,
    rMid: 1.22,
    rTop: 0.94,
    baseH: 4.10,
    shaftH: 4.70,
    capH: 1.94,
    finial: true,
  });
  openCyl(body, 1.26, 1.26, 0.30, 8, SUMER.lapisDeep, -1.66, baseY + 3.55, -0.32, Math.PI / 8);
  openCyl(body, 1.28, 1.28, 0.10, 8, PALETTE.brass, -1.66, baseY + 3.85, -0.32, Math.PI / 8);
  const animated = buildWindmillSails(2.30, [-1.66, axleY, axleZ]);

  // Monumental 4-story Imperial Granary & Millhouse with Mediterranean stepped tiled skirt
  timberFramedBox(body, 3.68, 5.95, 2.76, 1.68, baseY, -0.74, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.75,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 3.85,
    quoins: true,
  });
  body.box(3.76, 0.22, 2.84, SUMER.lapisGlaze, 1.68, baseY + 5.58, -0.74);
  body.box(3.84, 0.10, 2.92, PALETTE.stoneLight, 1.68, baseY + 5.80, -0.74);
  hippedRoofWithEaves(body, roof, 3.68, baseY + 5.95, 2.76, 0.72, 1.68, -0.74, {
    ridgeW: 2.90,
    ridgeD: 2.14,
    overhang: 0.38,
    corniceColor: PALETTE.stoneLight,
  });

  // Recessed stepped upper gable loft + clerestory lantern cupola
  timberFramedBox(body, 2.90, 1.75, 2.14, 1.68, baseY + 6.58, -0.74, {
    wallColor: PALETTE.plasterWarm,
    timberColor: PALETTE.timberDark,
  });
  overhangingGableRoof(body, roof, 2.90, baseY + 8.33, 2.14, 1.32, 1.68, -0.74, 0, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.26,
    gableOver: 0.20,
  });
  clerestoryMonitor(body, roof, 1.68, baseY + 9.45, -0.74, 1.60, 0.66, 0.90, 0, {
    wallColor: PALETTE.plasterCream,
    roofH: 0.48,
    brassFinials: true,
  });

  // Shuttered multi-story windows & double balconies
  for (const wx of [0.56, 1.68, 2.80]) {
    framedWindow(body, wx, baseY + 2.25, 0.64, 0.50, 0.58, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 4.30, 0.64, 0.50, 0.58, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  }
  for (const wx of [1.02, 2.34]) {
    framedWindow(body, wx, baseY + 7.05, 0.33, 0.50, 0.54, "+z", { shutters: true });
    framedWindow(body, wx, baseY + 7.05, -1.81, 0.50, 0.54, "-z", { shutters: true });
  }
  timberBalcony(body, 1.68, baseY + 3.85, 0.64, 3.12, 0.62, "+z");
  framedWindow(body, 3.52, baseY + 2.25, -0.74, 0.52, 0.58, "+x", { shutters: true });
  framedWindow(body, 3.52, baseY + 4.30, -0.74, 0.52, 0.58, "+x", { shutters: true });

  // Ground stone arcade + 3 arched brick ovens + twin tall corbelled brick chimneys
  for (const cx of [0.10, 0.89, 1.68, 2.47, 3.26]) {
    classicalColumn(body, cx, baseY, 1.08, 0.10, 1.70);
  }
  body.box(3.58, 0.20, 0.58, PALETTE.stoneLight, 1.68, baseY + 1.70, 0.94);
  glowingFirebox(body, 0.54, baseY + 0.08, 0.62, 0.62, 0.68);
  glowingFirebox(body, 1.68, baseY + 0.08, 0.62, 0.62, 0.68);
  glowingFirebox(body, 2.82, baseY + 0.08, 0.62, 0.62, 0.68);
  corbelledChimney(body, 3.08, baseY + 5.75, -1.66, 0.56, 4.55, PALETTE.brickDark);
  corbelledChimney(body, 0.34, baseY + 5.75, -1.66, 0.50, 3.95, PALETTE.brickWarm);

  // Twin tall copper-domed granary silos connected by a covered stone-and-timber bridgeway
  grainSilo(body, roof, 0.72, baseY, -2.72, 0.82, 5.85, { capKind: "copperDome", bandColor: PALETTE.brass, lapisBand: true, finial: true });
  grainSilo(body, roof, 2.54, baseY, -2.68, 0.82, 5.45, { capKind: "copperDome", bandColor: PALETTE.brass, lapisBand: true, finial: true });
  body.box(1.70, 0.72, 0.76, PALETTE.plasterWarm, 1.63, baseY + 4.20, -2.70);
  body.box(1.78, 0.12, 0.84, PALETTE.timberDark, 1.63, baseY + 4.90, -2.70);
  anchoredPipe(body, -1.08, baseY + 5.75, -1.24, 0.72, baseY + 5.25, -2.72, 0.12, SUMER.copperRiveted, PALETTE.brass);

  // Front pastry showroom, brass grain hopper, flour sacks & cypresses
  body.box(0.95, 0.66, 0.95, PALETTE.timberDark, -1.52, baseY, 2.22);
  body.cyl(0.60, 0.24, 0.86, 8, PALETTE.brass, -1.52, baseY + 0.66, 2.22);
  stripedAwning(body, roof, 1.68, baseY + 1.66, 2.02, 2.85, 0.96, baseY, "+z");
  breadStall(body, 1.68, baseY, 2.54);
  flourSack(body, -0.25, baseY, 2.72, 1.22);
  flourSack(body, 0.26, baseY, 2.80, 1.15);
  cypressTree(body, -2.98, baseY, 2.62, 2.55, true);
  cypressTree(body, 3.22, baseY, 2.68, 2.40, true);

  return finalizeClassicBundle("bakeryL9", body, roof, { width: 8.1, depth: 8.0, height: 12.9 }, animated);
}

function buildBakeryL10(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(7.84, 7.62, 0.48, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.48;

  // Apex Royal Octagonal Windmill Keep stepped forward for crystal-clear sail sweep & <=8.0u width
  const { axleY, axleZ } = buildWindmillTower(body, roof, -1.66, baseY, -0.30, {
    rBase: 1.50,
    rMid: 1.22,
    rTop: 0.94,
    baseH: 4.45,
    shaftH: 5.15,
    capH: 2.02,
    finial: true,
  });
  openCyl(body, 1.26, 1.26, 0.34, 8, SUMER.lapisDeep, -1.66, baseY + 3.85, -0.30, Math.PI / 8);
  openCyl(body, 1.28, 1.28, 0.11, 8, PALETTE.brass, -1.66, baseY + 4.19, -0.30, Math.PI / 8);
  openCyl(body, 1.02, 1.02, 0.11, 8, PALETTE.brass, -1.66, baseY + 8.45, -0.30, Math.PI / 8);
  const animated = buildWindmillSails(2.30, [-1.66, axleY, axleZ]);

  // Apex 4-story Grand Royal Mill & Hearth Hall with stepped tiled skirt & gilded clerestory cupola
  timberFramedBox(body, 3.72, 6.45, 2.80, 1.70, baseY, -0.74, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.85,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 4.15,
    quoins: true,
  });
  body.box(3.80, 0.24, 2.88, SUMER.lapisDeep, 1.70, baseY + 6.06, -0.74);
  body.box(3.88, 0.10, 2.96, PALETTE.brass, 1.70, baseY + 6.32, -0.74);
  hippedRoofWithEaves(body, roof, 3.72, baseY + 6.45, 2.80, 0.74, 1.70, -0.74, {
    ridgeW: 2.96,
    ridgeD: 2.18,
    overhang: 0.38,
    corniceColor: PALETTE.stoneLight,
  });

  // Recessed 5th-level sunlit grain loft + overhanging hipped roof + gilded copper cupola
  timberFramedBox(body, 2.96, 1.92, 2.18, 1.70, baseY + 7.08, -0.74, {
    wallColor: PALETTE.plasterWarm,
    timberColor: PALETTE.timberDark,
  });
  hippedRoofWithEaves(body, roof, 2.96, baseY + 9.00, 2.18, 1.42, 1.70, -0.74, {
    ridgeW: 1.32,
    ridgeD: 0.38,
    overhang: 0.42,
    corniceColor: PALETTE.stoneLight,
    ridgeColor: PALETTE.brass,
  });
  body.cyl(0.60, 0.66, 0.82, 8, PALETTE.plasterCream, 1.70, baseY + 10.35, -0.74, 0, Math.PI / 8);
  body.cyl(0.64, 0.64, 0.40, 8, PALETTE.windowDark, 1.70, baseY + 10.52, -0.74, 0, Math.PI / 8);
  body.dome(0.66, 8, SUMER.copperRiveted, 1.70, baseY + 11.16, -0.74, 0.90);
  body.cyl(0.04, 0.06, 0.54, 6, PALETTE.brass, 1.70, baseY + 11.74, -0.74);
  octa(body, 0.14, PALETTE.brass, 1.70, baseY + 12.30, -0.74, 0.85, 1.35, 0.85);

  // Shuttered multi-story windows & double carved timber balconies
  for (const wx of [0.56, 1.70, 2.84]) {
    framedWindow(body, wx, baseY + 2.38, 0.66, 0.50, 0.60, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 4.65, 0.66, 0.50, 0.60, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  }
  for (const wx of [1.02, 2.38]) {
    framedWindow(body, wx, baseY + 7.62, 0.35, 0.50, 0.56, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 7.62, -1.83, 0.50, 0.56, "-z", { shutters: true });
  }
  timberBalcony(body, 1.70, baseY + 4.18, 0.66, 3.20, 0.64, "+z", { railColor: PALETTE.brass });
  framedWindow(body, 3.56, baseY + 2.38, -0.74, 0.52, 0.60, "+x", { shutters: true });
  framedWindow(body, 3.56, baseY + 4.65, -0.74, 0.52, 0.60, "+x", { shutters: true });

  // Ground dressed-limestone colonnaded arcade + triple brick ovens + twin towering corbelled chimneys
  for (const cx of [0.10, 0.90, 1.70, 2.50, 3.30]) {
    classicalColumn(body, cx, baseY, 1.12, 0.105, 1.80);
  }
  body.box(3.64, 0.22, 0.58, PALETTE.stoneLight, 1.70, baseY + 1.80, 0.96);
  glowingFirebox(body, 0.56, baseY + 0.08, 0.64, 0.64, 0.70);
  glowingFirebox(body, 1.70, baseY + 0.08, 0.64, 0.64, 0.70);
  glowingFirebox(body, 2.84, baseY + 0.08, 0.64, 0.64, 0.70);
  corbelledChimney(body, 3.12, baseY + 6.15, -1.68, 0.58, 4.95, PALETTE.brickDark);
  corbelledChimney(body, 0.32, baseY + 6.15, -1.68, 0.52, 4.25, PALETTE.brickWarm);

  // Twin tall copper-domed granary silos with covered bridge & riveted copper grain conveyor
  grainSilo(body, roof, 0.72, baseY, -2.74, 0.84, 6.45, { capKind: "copperDome", bandColor: PALETTE.brass, lapisBand: true, finial: true });
  grainSilo(body, roof, 2.58, baseY, -2.70, 0.84, 5.95, { capKind: "copperDome", bandColor: PALETTE.brass, lapisBand: true, finial: true });
  body.box(1.74, 0.76, 0.78, PALETTE.plasterWarm, 1.65, baseY + 4.75, -2.72);
  body.box(1.82, 0.12, 0.86, PALETTE.brass, 1.65, baseY + 5.50, -2.72);
  anchoredPipe(body, -1.08, baseY + 6.35, -1.24, 0.72, baseY + 5.85, -2.74, 0.12, SUMER.copperRiveted, PALETTE.brass);

  // Sunlit front pastry market, brass grain hopper, flour pallets & cypresses
  body.box(0.96, 0.68, 0.96, PALETTE.timberDark, -1.56, baseY, 2.24);
  body.cyl(0.60, 0.24, 0.88, 8, PALETTE.brass, -1.56, baseY + 0.68, 2.24);
  stripedAwning(body, roof, 1.70, baseY + 1.72, 2.08, 2.95, 0.98, baseY, "+z");
  breadStall(body, 1.70, baseY, 2.60);
  flourSack(body, -0.25, baseY, 2.78, 1.24);
  flourSack(body, 0.28, baseY, 2.86, 1.18);
  cypressTree(body, -3.02, baseY, 2.68, 2.65, true);
  cypressTree(body, 3.24, baseY, 2.72, 2.55, true);

  return finalizeClassicBundle("bakeryL10", body, roof, { width: 8.1, depth: 8.0, height: 13.4 }, animated);
}

// ============================================================================
// 2. WEAVERY L4 -> L10 (Clerestory Loom Halls + Draped Balconies + Dye Vats)
// ============================================================================

function buildWeaveryL4(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(6.85, 6.55, 0.36, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.36;

  // Two-story sunlit timber-framed main loom hall with clerestory monitor
  timberFramedBox(body, 4.75, 2.95, 2.55, -0.52, baseY, -1.45, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 0.96,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 1.48,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 4.75, baseY + 2.95, 2.55, 1.18, -0.52, -1.45, 0, {
    wallColor: PALETTE.plasterCream,
    eaveOver: 0.24,
    gableOver: 0.20,
  });
  clerestoryMonitor(body, roof, -0.52, baseY + 3.92, -1.45, 3.25, 0.64, 1.16, 0, {
    wallColor: PALETTE.plasterWarm,
    roofH: 0.50,
  });
  for (const wx of [-1.75, -0.52, 0.72]) {
    framedWindow(body, wx, baseY + 1.85, -0.175, 0.54, 0.54, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
    framedWindow(body, wx, baseY + 1.85, -2.725, 0.52, 0.54, "-z", { shutters: true });
  }
  // Overhanging timber tapestry-drying balcony on main loom hall
  timberBalcony(body, -0.52, baseY + 1.52, -0.175, 3.45, 0.62, "+z", {
    drapes: [PALETTE.clothTeal, PALETTE.clothCrimson, PALETTE.clothOchre, PALETTE.clothCream],
  });

  // Cross-gabled front-left textile showroom with striped awning
  timberFramedBox(body, 2.25, 2.45, 2.55, -1.92, baseY, 0.72, {
    wallColor: PALETTE.plasterWarm,
    lowerStoneH: 0.85,
    lowerColor: PALETTE.stoneLight,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 2.55, baseY + 2.45, 2.25, 1.04, -1.92, 0.72, Math.PI * 0.5, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.22,
    gableOver: 0.18,
  });
  archedDoorway(body, -1.92, baseY, 1.995, 0.72, 1.12, "+z");
  stripedAwning(body, roof, -1.92, baseY + 1.44, 2.45, 1.85, 0.86, baseY, "+z");
  framedWindow(body, -3.045, baseY + 1.38, 0.72, 0.52, 0.54, "-x", { shutters: true });

  // Covered dye-yard canopy + 3 dye vats + spinning overshot waterwheel
  body.box(1.52, 0.24, 2.45, PALETTE.timberMid, 2.48, baseY, -1.35);
  for (const sz of [-2.48, -0.22]) {
    body.box(0.10, 1.92, 0.10, PALETTE.timberDark, 3.12, baseY + 0.24, sz);
  }
  centeredBox(roof, 1.62, 0.11, 2.58, PALETTE.whiteRoofBase, 2.54, baseY + 2.24, -1.35, 0, 0, -0.22);
  dyeVat(body, 2.45, baseY + 0.24, -2.08, ACCENT.dyeIndigo);
  dyeVat(body, 2.45, baseY + 0.24, -1.35, ACCENT.dyeCrimson);
  dyeVat(body, 2.45, baseY + 0.24, -0.62, ACCENT.dyeOchre);
  const animated = waterwheelMillrace(body, 2.52, baseY, 0.35, 0.72, false);

  // Courtyard cloth drying racks & bolt stacks
  clothDryingRack(body, 0.92, baseY, 1.28, 2.55, 1.58, 0, [PALETTE.clothTeal, PALETTE.clothCrimson, PALETTE.clothCream]);
  clothDryingRack(body, 0.92, baseY, 2.25, 2.45, 1.50, 0, [PALETTE.clothOchre, PALETTE.clothTeal, PALETTE.clothCrimson]);
  woodenCrate(body, -0.82, baseY, 2.55, 0.52, 0.08);

  return finalizeClassicBundle("weaveryL4", body, roof, { width: 7.4, depth: 7.2, height: 6.0 }, animated);
}

function buildWeaveryL5(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(7.15, 6.85, 0.38, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.38;

  // 2.5-story U-shaped Guild Weavery main hall with double-pitched clerestory
  timberFramedBox(body, 5.15, 3.65, 2.65, -0.35, baseY, -1.55, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.15,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 1.85,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 5.15, baseY + 3.65, 2.65, 1.24, -0.35, -1.55, 0, {
    wallColor: PALETTE.plasterCream,
    eaveOver: 0.26,
    gableOver: 0.20,
  });
  clerestoryMonitor(body, roof, -0.35, baseY + 4.72, -1.55, 3.65, 0.72, 1.22, 0, {
    wallColor: PALETTE.plasterWarm,
    roofH: 0.54,
  });
  for (const wx of [-1.85, -0.35, 1.15]) {
    framedWindow(body, wx, baseY + 2.38, -0.225, 0.54, 0.58, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 2.38, -2.875, 0.54, 0.58, "-z", { shutters: true });
  }
  timberBalcony(body, -0.35, baseY + 1.92, -0.225, 4.15, 0.66, "+z", {
    drapes: [ACCENT.dyeIndigo, PALETTE.clothCrimson, PALETTE.clothOchre, PALETTE.clothTeal, PALETTE.clothCream],
  });

  // Flanking cross-gabled front-left tapestry showroom wing with arched arcade & striped awning
  timberFramedBox(body, 2.35, 3.05, 2.75, -2.05, baseY, 0.85, {
    wallColor: PALETTE.plasterWarm,
    lowerStoneH: 1.10,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 1.55,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 2.75, baseY + 3.05, 2.35, 1.08, -2.05, 0.85, Math.PI * 0.5, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.24,
    gableOver: 0.18,
  });
  archedDoorway(body, -2.05, baseY, 2.225, 0.74, 1.18, "+z");
  framedWindow(body, -2.05, baseY + 1.92, 2.225, 0.56, 0.56, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  framedWindow(body, -3.225, baseY + 1.92, 0.85, 0.52, 0.56, "-x", { shutters: true });
  stripedAwning(body, roof, -2.05, baseY + 1.48, 2.68, 2.05, 0.88, baseY, "+z");

  // Covered stone-and-timber dye house on +X with 4 dye vats & spinning waterwheel
  body.box(1.58, 0.26, 2.65, PALETTE.timberMid, 2.55, baseY, -1.42);
  for (const sz of [-2.65, -0.18]) {
    body.box(0.11, 2.15, 0.11, PALETTE.timberDark, 3.22, baseY + 0.26, sz);
  }
  centeredBox(roof, 1.70, 0.11, 2.82, PALETTE.whiteRoofBase, 2.62, baseY + 2.48, -1.42, 0, 0, -0.22);
  dyeVat(body, 2.55, baseY + 0.26, -2.25, ACCENT.dyeIndigo);
  dyeVat(body, 2.55, baseY + 0.26, -1.42, ACCENT.dyeCrimson);
  dyeVat(body, 2.55, baseY + 0.26, -0.58, ACCENT.dyeOchre);
  const animated = waterwheelMillrace(body, 2.58, baseY, 0.52, 0.76, true);

  // Courtyard draped cloth racks & rolled textile dock
  clothDryingRack(body, 0.85, baseY, 1.42, 2.65, 1.62, 0, [PALETTE.clothTeal, PALETTE.clothCrimson, PALETTE.clothOchre, PALETTE.clothCream]);
  clothDryingRack(body, 0.85, baseY, 2.42, 2.55, 1.54, 0, [ACCENT.dyeIndigo, PALETTE.clothCream, PALETTE.clothCrimson]);
  cypressTree(body, 2.92, baseY, 2.52, 1.95, true);

  return finalizeClassicBundle("weaveryL5", body, roof, { width: 7.6, depth: 7.4, height: 6.9 }, animated);
}

function buildWeaveryL6(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(7.45, 7.15, 0.40, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.40;

  // 3-story Master Drapers' Cloister Hall with stone ground arcade & overhanging hipped/gabled roofs
  timberFramedBox(body, 5.45, 4.45, 2.75, -0.35, baseY, -1.58, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.42,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 2.85,
    quoins: true,
  });
  hippedRoofWithEaves(body, roof, 5.45, baseY + 4.45, 2.75, 1.32, -0.35, -1.58, {
    ridgeW: 3.15,
    ridgeD: 0.44,
    overhang: 0.42,
  });
  clerestoryMonitor(body, roof, -0.35, baseY + 5.64, -1.58, 3.15, 0.76, 1.18, 0, {
    wallColor: PALETTE.plasterWarm,
    roofH: 0.56,
  });

  // Ground stone colonnade & double-tier overhanging tapestry balconies
  for (const cx of [-2.45, -1.40, -0.35, 0.70, 1.75]) {
    classicalColumn(body, cx, baseY, -0.05, 0.095, 1.42);
  }
  body.box(4.65, 0.16, 0.45, PALETTE.stoneLight, -0.35, baseY + 1.42, -0.12);
  timberBalcony(body, -0.35, baseY + 2.88, -0.205, 4.35, 0.68, "+z", {
    drapes: [PALETTE.clothTeal, PALETTE.clothCrimson, PALETTE.clothOchre, ACCENT.dyeIndigo, PALETTE.clothCream],
  });
  for (const wx of [-1.95, -0.88, 0.18, 1.25]) {
    framedWindow(body, wx, baseY + 1.88, -0.205, 0.46, 0.54, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 3.45, -0.205, 0.46, 0.54, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  }
  for (const wx of [-1.85, -0.35, 1.15]) {
    framedWindow(body, wx, baseY + 3.45, -2.955, 0.52, 0.56, "-z", { shutters: true });
  }

  // Front-left 2.5-story cross-gable showroom wing with draped side balcony & striped awning
  timberFramedBox(body, 2.35, 3.55, 2.85, -2.18, baseY, 1.05, {
    wallColor: PALETTE.plasterWarm,
    lowerStoneH: 1.25,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 2.25,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 2.85, baseY + 3.55, 2.35, 1.15, -2.18, 1.05, Math.PI * 0.5, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.24,
    gableOver: 0.18,
  });
  timberBalcony(body, -1.005, baseY + 2.25, 1.05, 2.15, 0.56, "+x", {
    drapes: [PALETTE.clothCrimson, PALETTE.clothOchre, PALETTE.clothTeal],
  });
  archedDoorway(body, -2.18, baseY, 2.475, 0.78, 1.22, "+z");
  stripedAwning(body, roof, -2.18, baseY + 1.52, 2.92, 2.10, 0.90, baseY, "+z");
  framedWindow(body, -2.18, baseY + 2.45, 2.475, 0.56, 0.56, "+z", { shutters: true });

  // Stone dye-house + spinning overshot waterwheel + 3 courtyard dye vats + cloth racks
  body.box(1.52, 0.26, 2.55, PALETTE.stoneLight, 2.68, baseY, -1.45);
  dyeVat(body, 2.68, baseY + 0.26, -2.25, ACCENT.dyeIndigo);
  dyeVat(body, 2.68, baseY + 0.26, -1.45, ACCENT.dyeCrimson);
  dyeVat(body, 2.68, baseY + 0.26, -0.65, ACCENT.dyeOchre);
  const animated = waterwheelMillrace(body, 2.65, baseY, 0.65, 0.78, true);

  clothDryingRack(body, 0.88, baseY, 1.55, 2.65, 1.66, 0, [PALETTE.clothTeal, PALETTE.clothCrimson, PALETTE.clothOchre, PALETTE.clothCream]);
  clothDryingRack(body, 0.88, baseY, 2.58, 2.55, 1.56, 0, [ACCENT.dyeIndigo, PALETTE.clothCream, PALETTE.clothCrimson]);
  cypressTree(body, 3.05, baseY, 2.65, 2.15, true);

  return finalizeClassicBundle("weaveryL6", body, roof, { width: 7.8, depth: 7.6, height: 7.8 }, animated);
}

function buildWeaveryL7(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(7.60, 7.35, 0.42, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.42;

  // 3.5-story Grand Tapestry & Silk Manufactory with crisp stone-framed lapis frieze
  timberFramedBox(body, 5.65, 5.15, 2.85, -0.32, baseY, -1.62, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.52,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 3.30,
    quoins: true,
  });
  body.box(5.74, 0.08, 2.94, PALETTE.stoneLight, -0.32, baseY + 4.70, -1.62);
  body.box(5.72, 0.20, 2.92, SUMER.lapisGlaze, -0.32, baseY + 4.78, -1.62);
  body.box(5.76, 0.09, 2.96, PALETTE.stoneLight, -0.32, baseY + 4.98, -1.62);
  overhangingGableRoof(body, roof, 5.65, baseY + 5.15, 2.85, 1.44, -0.32, -1.62, 0, {
    wallColor: PALETTE.plasterCream,
    eaveOver: 0.28,
    gableOver: 0.22,
  });
  clerestoryMonitor(body, roof, -0.32, baseY + 6.42, -1.62, 3.75, 0.80, 1.24, 0, {
    wallColor: PALETTE.plasterWarm,
    roofH: 0.56,
    brassFinials: true,
  });

  // Stone ground colonnade + draped timber balcony
  for (const cx of [-2.55, -1.45, -0.32, 0.80, 1.90]) {
    classicalColumn(body, cx, baseY, -0.02, 0.10, 1.52);
  }
  body.box(4.85, 0.18, 0.48, PALETTE.stoneLight, -0.32, baseY + 1.52, -0.10);
  timberBalcony(body, -0.32, baseY + 3.32, -0.195, 4.55, 0.68, "+z", {
    drapes: [ACCENT.dyeIndigo, PALETTE.clothCrimson, PALETTE.clothOchre, PALETTE.clothTeal, PALETTE.clothCream],
  });
  for (const wx of [-2.05, -0.90, 0.25, 1.40]) {
    framedWindow(body, wx, baseY + 2.02, -0.195, 0.48, 0.56, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 3.85, -0.195, 0.48, 0.56, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  }

  // Front-left 3-story showroom wing with draped timber balcony & striped silk market awning
  timberFramedBox(body, 2.45, 4.15, 2.95, -2.22, baseY, 1.12, {
    wallColor: PALETTE.plasterWarm,
    lowerStoneH: 1.35,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 2.65,
    quoins: true,
  });
  hippedRoofWithEaves(body, roof, 2.45, baseY + 4.15, 2.95, 1.18, -2.22, 1.12, {
    ridgeW: 0.42,
    ridgeD: 1.55,
    overhang: 0.36,
  });
  timberBalcony(body, -0.995, baseY + 2.68, 1.12, 2.25, 0.58, "+x", {
    drapes: [PALETTE.clothCrimson, PALETTE.clothOchre, PALETTE.clothTeal],
  });
  archedDoorway(body, -2.22, baseY, 2.595, 0.80, 1.24, "+z", { doorColor: ACCENT.bronzeDoor });
  stripedAwning(body, roof, -2.22, baseY + 1.58, 3.04, 2.15, 0.90, baseY, "+z");
  framedWindow(body, -2.22, baseY + 2.95, 2.595, 0.58, 0.58, "+z", { shutters: true });

  // Copper dye boiler vat + wooden dye vats + arched aqueduct spinning waterwheel
  body.box(1.55, 0.28, 2.65, PALETTE.stoneLight, 2.75, baseY, -1.48);
  body.cyl(0.42, 0.45, 0.66, 8, SUMER.copperRiveted, 2.75, baseY + 0.28, -2.22);
  openCyl(body, 0.46, 0.46, 0.08, 8, PALETTE.brass, 2.75, baseY + 0.72, -2.22);
  body.cyl(0.36, 0.36, 0.05, 8, ACCENT.dyeIndigo, 2.75, baseY + 0.92, -2.22);
  dyeVat(body, 2.75, baseY + 0.28, -1.38, ACCENT.dyeCrimson);
  dyeVat(body, 2.75, baseY + 0.28, -0.58, ACCENT.dyeOchre);
  const animated = waterwheelMillrace(body, 2.72, baseY, 0.72, 0.82, true);

  clothDryingRack(body, 0.88, baseY, 1.62, 2.70, 1.68, 0, [PALETTE.clothTeal, PALETTE.clothCrimson, PALETTE.clothOchre, PALETTE.clothCream]);
  clothDryingRack(body, 0.88, baseY, 2.68, 2.60, 1.58, 0, [ACCENT.dyeIndigo, PALETTE.clothCream, PALETTE.clothCrimson]);
  cypressTree(body, 3.12, baseY, 2.75, 2.30, true);

  return finalizeClassicBundle("weaveryL7", body, roof, { width: 8.0, depth: 7.8, height: 8.6 }, animated);
}

function buildWeaveryL8(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(7.72, 7.45, 0.44, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.44;

  // 4-story Royal Clothiers' Exchange with Mediterranean stepped tiled eave skirt & draped balconies
  timberFramedBox(body, 5.75, 5.45, 2.95, -0.32, baseY, -1.62, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.58,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 3.48,
    quoins: true,
  });
  body.box(5.84, 0.08, 3.04, PALETTE.stoneLight, -0.32, baseY + 5.02, -1.62);
  body.box(5.82, 0.20, 3.02, SUMER.lapisGlaze, -0.32, baseY + 5.10, -1.62);
  // Mediterranean pitched tiled eave skirt wrapping the setback shoulder cleanly
  hippedRoofWithEaves(body, roof, 5.75, baseY + 5.45, 2.95, 0.72, -0.32, -1.62, {
    ridgeW: 4.52,
    ridgeD: 2.25,
    overhang: 0.36,
    corniceColor: PALETTE.stoneLight,
  });
  // Stepped upper weaving loft + overarching gable + clerestory lantern
  timberFramedBox(body, 4.52, 1.38, 2.25, -0.32, baseY + 6.08, -1.62, {
    wallColor: PALETTE.plasterWarm,
    timberColor: PALETTE.timberDark,
  });
  overhangingGableRoof(body, roof, 4.52, baseY + 7.46, 2.25, 1.12, -0.32, -1.62, 0, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.26,
    gableOver: 0.20,
  });
  clerestoryMonitor(body, roof, -0.32, baseY + 8.44, -1.62, 2.75, 0.62, 0.96, 0, {
    wallColor: PALETTE.plasterCream,
    roofH: 0.44,
    brassFinials: true,
  });

  // Ground stone bazaar colonnade + two stacked overhanging timber tapestry balconies!
  for (const cx of [-2.60, -1.48, -0.32, 0.82, 1.95]) {
    classicalColumn(body, cx, baseY, 0.04, 0.10, 1.58);
  }
  body.box(4.95, 0.18, 0.50, PALETTE.stoneLight, -0.32, baseY + 1.58, -0.06);
  timberBalcony(body, -0.32, baseY + 3.52, -0.145, 4.65, 0.68, "+z", {
    drapes: [ACCENT.dyeIndigo, PALETTE.clothCrimson, PALETTE.clothOchre, PALETTE.clothTeal, PALETTE.clothCream],
  });
  timberBalcony(body, -0.32, baseY + 6.14, -0.495, 3.55, 0.54, "+z", {
    railColor: PALETTE.brass,
    drapes: [PALETTE.clothCrimson, PALETTE.clothOchre, PALETTE.clothTeal],
  });
  for (const wx of [-2.12, -0.92, 0.28, 1.48]) {
    framedWindow(body, wx, baseY + 2.15, -0.145, 0.48, 0.56, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 4.10, -0.145, 0.48, 0.56, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  }
  for (const wx of [-1.55, -0.32, 0.92]) {
    framedWindow(body, wx, baseY + 6.50, -0.495, 0.48, 0.50, "+z");
    framedWindow(body, wx, baseY + 4.10, -3.095, 0.52, 0.56, "-z", { shutters: true });
  }

  // Front-left 3-story showroom wing with striped bazaar awning & corner timber balcony
  timberFramedBox(body, 2.50, 4.55, 2.95, -2.25, baseY, 1.15, {
    wallColor: PALETTE.plasterWarm,
    lowerStoneH: 1.42,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 2.88,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 2.95, baseY + 4.55, 2.50, 1.14, -2.25, 1.15, Math.PI * 0.5, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.24,
    gableOver: 0.18,
  });
  timberBalcony(body, -1.00, baseY + 2.90, 1.15, 2.25, 0.58, "+x", {
    drapes: [PALETTE.clothTeal, PALETTE.clothCrimson, PALETTE.clothOchre],
  });
  archedDoorway(body, -2.25, baseY, 2.625, 0.82, 1.26, "+z", { doorColor: ACCENT.bronzeDoor });
  stripedAwning(body, roof, -2.25, baseY + 1.62, 3.08, 2.22, 0.92, baseY, "+z");
  framedWindow(body, -2.25, baseY + 3.30, 2.625, 0.58, 0.58, "+z", { shutters: true });

  // Riveted copper dye kettles + elevated stone aqueduct spinning waterwheel + draped racks
  body.box(1.56, 0.28, 2.75, PALETTE.stoneLight, 2.80, baseY, -1.50);
  for (const [dz, col] of [[-2.32, ACCENT.dyeIndigo], [-1.46, ACCENT.dyeCrimson], [-0.60, ACCENT.dyeOchre]] as const) {
    body.cyl(0.38, 0.42, 0.62, 8, SUMER.copperRiveted, 2.80, baseY + 0.28, dz);
    openCyl(body, 0.43, 0.43, 0.08, 8, PALETTE.brass, 2.80, baseY + 0.68, dz);
    body.cyl(0.32, 0.32, 0.05, 8, col, 2.80, baseY + 0.88, dz);
  }
  const animated = waterwheelMillrace(body, 2.78, baseY, 0.78, 0.84, true);

  clothDryingRack(body, 0.90, baseY, 1.66, 2.72, 1.72, 0, [PALETTE.clothTeal, PALETTE.clothCrimson, PALETTE.clothOchre, PALETTE.clothCream]);
  clothDryingRack(body, 0.90, baseY, 2.72, 2.62, 1.62, 0, [ACCENT.dyeIndigo, PALETTE.clothCream, PALETTE.clothCrimson]);
  cypressTree(body, 3.16, baseY, 2.80, 2.40, true);

  return finalizeClassicBundle("weaveryL8", body, roof, { width: 8.0, depth: 7.9, height: 10.6 }, animated);
}

function buildWeaveryL9(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(7.80, 7.55, 0.46, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.46;

  // 4-story Imperial Silk & Loom Basilica with Mediterranean stepped tiled skirt & clerestory
  timberFramedBox(body, 5.85, 5.95, 3.00, -0.32, baseY, -1.65, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.68,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 3.78,
    quoins: true,
  });
  body.box(5.94, 0.08, 3.08, PALETTE.stoneLight, -0.32, baseY + 5.50, -1.65);
  body.box(5.92, 0.22, 3.06, SUMER.lapisDeep, -0.32, baseY + 5.58, -1.65);
  body.box(5.98, 0.09, 3.12, PALETTE.brass, -0.32, baseY + 5.80, -1.65);
  hippedRoofWithEaves(body, roof, 5.85, baseY + 5.95, 3.00, 0.74, -0.32, -1.65, {
    ridgeW: 4.68,
    ridgeD: 2.32,
    overhang: 0.38,
    corniceColor: PALETTE.stoneLight,
  });

  timberFramedBox(body, 4.68, 1.62, 2.32, -0.32, baseY + 6.58, -1.65, {
    wallColor: PALETTE.plasterWarm,
    timberColor: PALETTE.timberDark,
  });
  hippedRoofWithEaves(body, roof, 4.68, baseY + 8.20, 2.32, 1.18, -0.32, -1.65, {
    ridgeW: 2.65,
    ridgeD: 0.42,
    overhang: 0.42,
    ridgeColor: PALETTE.brass,
  });
  clerestoryMonitor(body, roof, -0.32, baseY + 9.26, -1.65, 2.55, 0.66, 0.96, 0, {
    wallColor: PALETTE.plasterCream,
    roofH: 0.48,
    brassFinials: true,
  });

  // Ground stone colonnade + twin draped tapestry balconies
  for (const cx of [-2.65, -1.50, -0.32, 0.85, 2.00]) {
    classicalColumn(body, cx, baseY, 0.06, 0.105, 1.68);
  }
  body.box(5.05, 0.20, 0.52, PALETTE.stoneLight, -0.32, baseY + 1.68, -0.04);
  timberBalcony(body, -0.32, baseY + 3.82, -0.15, 4.75, 0.70, "+z", {
    drapes: [ACCENT.dyeIndigo, PALETTE.clothCrimson, PALETTE.clothOchre, PALETTE.clothTeal, PALETTE.clothCream],
  });
  timberBalcony(body, -0.32, baseY + 6.64, -0.49, 3.72, 0.56, "+z", {
    railColor: PALETTE.brass,
    drapes: [PALETTE.clothCrimson, PALETTE.clothOchre, PALETTE.clothTeal, ACCENT.dyeIndigo],
  });
  for (const wx of [-2.15, -0.94, 0.28, 1.50]) {
    framedWindow(body, wx, baseY + 2.32, -0.15, 0.50, 0.58, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 4.42, -0.15, 0.50, 0.58, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  }
  for (const wx of [-1.62, -0.32, 0.98]) {
    framedWindow(body, wx, baseY + 7.10, -0.49, 0.50, 0.54, "+z", { shutters: true });
    framedWindow(body, wx, baseY + 4.42, -3.15, 0.54, 0.58, "-z", { shutters: true });
  }

  // Front-left 3.5-story silk showroom & weaving tower wing
  timberFramedBox(body, 2.55, 5.05, 2.98, -2.28, baseY, 1.18, {
    wallColor: PALETTE.plasterWarm,
    lowerStoneH: 1.50,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 3.22,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 2.98, baseY + 5.05, 2.55, 1.18, -2.28, 1.18, Math.PI * 0.5, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.26,
    gableOver: 0.18,
  });
  timberBalcony(body, -1.005, baseY + 3.25, 1.18, 2.35, 0.60, "+x", {
    drapes: [PALETTE.clothTeal, PALETTE.clothCrimson, PALETTE.clothOchre],
  });
  archedDoorway(body, -2.28, baseY, 2.67, 0.84, 1.30, "+z", { doorColor: ACCENT.bronzeDoor });
  stripedAwning(body, roof, -2.28, baseY + 1.66, 3.12, 2.28, 0.94, baseY, "+z");
  framedWindow(body, -2.28, baseY + 3.65, 2.67, 0.58, 0.58, "+z", { shutters: true });

  // Covered copper dye-house pavilion + elevated stone aqueduct waterwheel + cloth racks
  body.box(1.58, 0.28, 2.78, PALETTE.stoneLight, 2.84, baseY, -1.52);
  for (const [dz, col] of [[-2.35, ACCENT.dyeIndigo], [-1.48, ACCENT.dyeCrimson], [-0.62, ACCENT.dyeOchre]] as const) {
    body.cyl(0.40, 0.44, 0.66, 8, SUMER.copperRiveted, 2.84, baseY + 0.28, dz);
    openCyl(body, 0.45, 0.45, 0.08, 8, PALETTE.brass, 2.84, baseY + 0.72, dz);
    body.cyl(0.34, 0.34, 0.05, 8, col, 2.84, baseY + 0.92, dz);
  }
  const animated = waterwheelMillrace(body, 2.82, baseY, 0.82, 0.86, true);

  clothDryingRack(body, 0.92, baseY, 1.72, 2.76, 1.74, 0, [PALETTE.clothTeal, PALETTE.clothCrimson, PALETTE.clothOchre, PALETTE.clothCream]);
  clothDryingRack(body, 0.92, baseY, 2.78, 2.66, 1.64, 0, [ACCENT.dyeIndigo, PALETTE.clothCream, PALETTE.clothCrimson]);
  cypressTree(body, 3.20, baseY, 2.86, 2.55, true);

  return finalizeClassicBundle("weaveryL9", body, roof, { width: 8.1, depth: 8.0, height: 11.5 }, animated);
}

function buildWeaveryL10(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(7.88, 7.65, 0.48, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.48;

  // Apex 4.5-story Grand Master Weavers' Hall — wide-shouldered with Mediterranean stepped tiled skirt & clerestory cupola
  timberFramedBox(body, 5.95, 6.45, 3.05, -0.32, baseY, -1.66, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.78,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 4.08,
    quoins: true,
  });
  body.box(6.04, 0.08, 3.14, PALETTE.stoneLight, -0.32, baseY + 5.98, -1.66);
  body.box(6.02, 0.22, 3.12, SUMER.lapisDeep, -0.32, baseY + 6.06, -1.66);
  body.box(6.10, 0.09, 3.20, PALETTE.brass, -0.32, baseY + 6.28, -1.66);
  hippedRoofWithEaves(body, roof, 5.95, baseY + 6.45, 3.05, 0.78, -0.32, -1.66, {
    ridgeW: 4.82,
    ridgeD: 2.38,
    overhang: 0.40,
    corniceColor: PALETTE.stoneLight,
  });

  // Stepped 5th-story sunlit tapestry loft + overhanging hipped roof + grand clerestory lantern
  timberFramedBox(body, 4.82, 1.85, 2.38, -0.32, baseY + 7.12, -1.66, {
    wallColor: PALETTE.plasterWarm,
    timberColor: PALETTE.timberDark,
  });
  hippedRoofWithEaves(body, roof, 4.82, baseY + 8.97, 2.38, 1.24, -0.32, -1.66, {
    ridgeW: 2.75,
    ridgeD: 0.44,
    overhang: 0.44,
    corniceColor: PALETTE.stoneLight,
    ridgeColor: PALETTE.brass,
  });
  clerestoryMonitor(body, roof, -0.32, baseY + 10.08, -1.66, 2.68, 0.70, 1.00, 0, {
    wallColor: PALETTE.plasterCream,
    roofH: 0.52,
    brassFinials: true,
  });

  // Ground dressed-stone silk arcade + twin overhanging draped tapestry balconies!
  for (const cx of [-2.70, -1.52, -0.32, 0.88, 2.06]) {
    classicalColumn(body, cx, baseY, 0.08, 0.105, 1.78);
  }
  body.box(5.15, 0.20, 0.54, PALETTE.stoneLight, -0.32, baseY + 1.78, -0.02);
  timberBalcony(body, -0.32, baseY + 4.12, -0.135, 4.85, 0.72, "+z", {
    drapes: [ACCENT.dyeIndigo, PALETTE.clothCrimson, PALETTE.clothOchre, PALETTE.clothTeal, PALETTE.clothCream],
  });
  timberBalcony(body, -0.32, baseY + 7.18, -0.47, 3.92, 0.58, "+z", {
    railColor: PALETTE.brass,
    drapes: [PALETTE.clothCrimson, PALETTE.clothOchre, PALETTE.clothTeal, ACCENT.dyeIndigo],
  });
  for (const wx of [-2.20, -0.96, 0.30, 1.54]) {
    framedWindow(body, wx, baseY + 2.45, -0.135, 0.50, 0.60, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 4.75, -0.135, 0.50, 0.60, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  }
  for (const wx of [-1.68, -0.32, 1.04]) {
    framedWindow(body, wx, baseY + 7.68, -0.47, 0.50, 0.56, "+z", { shutters: true });
    framedWindow(body, wx, baseY + 4.75, -3.185, 0.54, 0.60, "-z", { shutters: true });
  }

  // Front-left 4-story cross-gable silk showroom wing + overhanging side balcony + striped awning
  timberFramedBox(body, 2.58, 5.55, 3.02, -2.30, baseY, 1.20, {
    wallColor: PALETTE.plasterWarm,
    lowerStoneH: 1.58,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 3.55,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 3.02, baseY + 5.55, 2.58, 1.22, -2.30, 1.20, Math.PI * 0.5, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.26,
    gableOver: 0.20,
  });
  timberBalcony(body, -1.01, baseY + 3.58, 1.20, 2.40, 0.62, "+x", {
    railColor: PALETTE.brass,
    drapes: [PALETTE.clothTeal, PALETTE.clothCrimson, PALETTE.clothOchre],
  });
  archedDoorway(body, -2.30, baseY, 2.71, 0.86, 1.32, "+z", { doorColor: ACCENT.bronzeDoor });
  stripedAwning(body, roof, -2.30, baseY + 1.72, 3.16, 2.34, 0.94, baseY, "+z");
  framedWindow(body, -2.30, baseY + 4.05, 2.71, 0.60, 0.60, "+z", { shutters: true });

  // Burnished copper dye-house pavilion + arched stone aqueduct waterwheel + courtyard cloth racks
  body.box(1.62, 0.30, 2.82, PALETTE.stoneLight, 2.88, baseY, -1.52);
  for (const [dz, col] of [[-2.38, ACCENT.dyeIndigo], [-1.50, ACCENT.dyeCrimson], [-0.62, ACCENT.dyeOchre]] as const) {
    body.cyl(0.42, 0.45, 0.68, 8, SUMER.copperRiveted, 2.88, baseY + 0.30, dz);
    openCyl(body, 0.47, 0.47, 0.08, 8, PALETTE.brass, 2.88, baseY + 0.76, dz);
    body.cyl(0.36, 0.36, 0.05, 8, col, 2.88, baseY + 0.96, dz);
  }
  const animated = waterwheelMillrace(body, 2.84, baseY, 0.86, 0.88, true);

  clothDryingRack(body, 0.94, baseY, 1.74, 2.80, 1.76, 0, [PALETTE.clothTeal, PALETTE.clothCrimson, PALETTE.clothOchre, PALETTE.clothCream]);
  clothDryingRack(body, 0.94, baseY, 2.82, 2.68, 1.66, 0, [ACCENT.dyeIndigo, PALETTE.clothCream, PALETTE.clothCrimson]);
  cypressTree(body, 3.24, baseY, 2.90, 2.65, true);

  return finalizeClassicBundle("weaveryL10", body, roof, { width: 8.2, depth: 8.1, height: 12.4 }, animated);
}

// ============================================================================
// 3. KILN L4 -> L10 (Brickworks, Arched Furnaces, Corbelled Flues & Copper Drafts)
// ============================================================================

function buildKilnL4(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(6.85, 6.55, 0.36, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.36;

  // Triple vaulted brick kiln furnace bench along rear-left
  body.box(4.45, 1.35, 2.25, PALETTE.stoneMid, -1.05, baseY, -1.48);
  body.box(4.56, 0.12, 2.36, PALETTE.stoneLight, -1.05, baseY + 1.30, -1.48);
  for (const bx of [-3.22, -1.78, -0.32, 1.12]) {
    body.box(0.24, 1.48, 2.38, PALETTE.stoneLight, bx, baseY, -1.48);
  }
  for (const ox of [-2.50, -1.05, 0.40]) {
    body.cyl(0.76, 0.80, 0.26, 8, PALETTE.brickDark, ox, baseY + 1.35, -1.48, 0, Math.PI / 8);
    body.cyl(0.72, 0.76, 0.34, 8, PALETTE.brickWarm, ox, baseY + 1.61, -1.48, 0, Math.PI / 8);
    openCyl(body, 0.77, 0.77, 0.08, 8, PALETTE.iron, ox, baseY + 1.76, -1.48, Math.PI / 8);
    body.dome(0.74, 8, PALETTE.terracotta, ox, baseY + 1.92, -1.48, 0.88);
    glowingFirebox(body, ox, baseY + 0.08, -0.34, 0.64, 0.68);
  }

  // Twin tall tapered collared brick chimneys
  collaredKilnFlue(body, -2.62, baseY, -2.58, 6.85, 0.44, 0.25);
  collaredKilnFlue(body, 0.62, baseY, -2.58, 5.85, 0.40, 0.23);

  // Brickmaker's warm brick-and-limestone molding workshop on +X
  timberFramedBox(body, 2.05, 2.35, 2.65, 2.18, baseY, -0.55, {
    wallColor: PALETTE.brickWarm,
    lowerStoneH: 0.92,
    lowerColor: PALETTE.stoneMid,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 2.65, baseY + 2.35, 2.05, 1.02, 2.18, -0.55, Math.PI * 0.5, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.22,
    gableOver: 0.18,
  });
  archedDoorway(body, 2.18, baseY, 0.775, 0.68, 1.08, "+z");
  framedWindow(body, 3.205, baseY + 1.28, -0.55, 0.52, 0.50, "+x", { shutters: true });
  framedWindow(body, 2.18, baseY + 1.28, -1.875, 0.50, 0.48, "-z");

  // Long covered brick-drying gallery with cedar knee-braces across front
  const gx = -1.05;
  const gz = 1.82;
  for (const sx of [-2.95, -1.05, 0.85]) {
    for (const sz of [1.12, 2.52]) {
      body.box(0.12, 1.72, 0.12, PALETTE.timberDark, sx, baseY, sz);
    }
    body.box(0.10, 0.10, 1.50, PALETTE.timberDark, sx, baseY + 1.62, gz);
  }
  body.box(3.92, 0.10, 0.10, PALETTE.timberDark, gx, baseY + 1.64, 1.12);
  body.box(3.92, 0.10, 0.10, PALETTE.timberDark, gx, baseY + 1.64, 2.52);
  timberStrut(body, -2.95, baseY + 1.18, 2.52, -2.50, baseY + 1.64, 2.52, 0.065, PALETTE.timberDark);
  timberStrut(body, 0.85, baseY + 1.18, 2.52, 0.40, baseY + 1.64, 2.52, 0.065, PALETTE.timberDark);
  overhangingGableRoof(body, roof, 3.92, baseY + 1.72, 1.55, 0.82, gx, gz, 0, {
    includePediment: false,
    eaveOver: 0.22,
    gableOver: 0.18,
  });
  brickPallet(body, -2.25, baseY, gz, 3, 0);
  brickPallet(body, -1.05, baseY, gz, 3, 0);
  brickPallet(body, 0.15, baseY, gz, 3, 0);

  // Stacked brick pallets, clay mixing bin & wheelbarrow
  brickPallet(body, 2.15, baseY, 1.92, 4, 0.05);
  wheelbarrow(body, 1.15, baseY, 2.48, PALETTE.clayDeep, 0.5);
  terracottaPot(body, 2.95, baseY, 1.25, 1.05);

  return finalizeClassicBundle("kilnL4", body, roof, { width: 7.4, depth: 7.2, height: 8.0 });
}

function buildKilnL5(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(7.15, 6.85, 0.38, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.38;

  // Two-story warm red-brick & limestone molding house on rear-left (-X, -Z) so kiln domes shine in front-right 3/4 view!
  timberFramedBox(body, 2.75, 3.45, 2.75, -1.88, baseY, -1.45, {
    wallColor: PALETTE.brickWarm,
    lowerStoneH: 1.22,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 1.82,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 2.75, baseY + 3.45, 2.75, 1.22, -1.88, -1.45, 0, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.24,
    gableOver: 0.20,
  });
  archedDoorway(body, -1.88, baseY, -0.075, 0.72, 1.12, "+z");
  for (const wx of [-2.52, -1.24]) {
    framedWindow(body, wx, baseY + 2.28, -0.075, 0.48, 0.54, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 2.28, -2.825, 0.48, 0.54, "-z", { shutters: true });
  }
  framedWindow(body, -0.505, baseY + 2.28, -1.45, 0.52, 0.54, "+x", { shutters: true });

  // Buttressed triple-arch brick kiln furnace battery prominently showcased on center/front-right (+X)
  body.box(3.55, 1.48, 2.15, PALETTE.stoneMid, 1.68, baseY, -0.45);
  body.box(3.66, 0.12, 2.26, PALETTE.stoneLight, 1.68, baseY + 1.44, -0.45);
  for (const bx of [-0.04, 1.11, 2.25, 3.40]) {
    body.box(0.22, 1.62, 2.28, PALETTE.stoneLight, bx, baseY, -0.45);
  }
  for (const ox of [0.54, 1.68, 2.82]) {
    body.cyl(0.60, 0.64, 0.28, 8, PALETTE.brickDark, ox, baseY + 1.48, -0.45, 0, Math.PI / 8);
    body.cyl(0.56, 0.60, 0.36, 8, PALETTE.brickWarm, ox, baseY + 1.76, -0.45, 0, Math.PI / 8);
    openCyl(body, 0.61, 0.61, 0.08, 8, PALETTE.iron, ox, baseY + 1.94, -0.45, Math.PI / 8);
    body.dome(0.58, 8, PALETTE.terracotta, ox, baseY + 2.10, -0.45, 0.90);
    glowingFirebox(body, ox, baseY + 0.08, 0.63, 0.56, 0.68);
  }

  // Twin tall tapered collared brick chimneys rising cleanly behind the kiln domes
  collaredKilnFlue(body, 0.72, baseY, -2.52, 7.65, 0.46, 0.26);
  collaredKilnFlue(body, 2.68, baseY, -2.52, 6.55, 0.42, 0.24);

  // Open covered timber brick-drying gallery on front-left + brick & amphora yard on front-right
  const gx = -1.58;
  const gz = 1.98;
  for (const sx of [-3.12, -1.58, -0.04]) {
    for (const sz of [1.28, 2.68]) {
      body.box(0.12, 1.78, 0.12, PALETTE.timberDark, sx, baseY, sz);
    }
    body.box(0.10, 0.10, 1.50, PALETTE.timberDark, sx, baseY + 1.68, gz);
  }
  body.box(3.22, 0.10, 0.10, PALETTE.timberDark, gx, baseY + 1.70, 1.28);
  body.box(3.22, 0.10, 0.10, PALETTE.timberDark, gx, baseY + 1.70, 2.68);
  overhangingGableRoof(body, roof, 3.22, baseY + 1.78, 1.56, 0.84, gx, gz, 0, {
    includePediment: false,
    eaveOver: 0.22,
    gableOver: 0.18,
  });
  brickPallet(body, -2.42, baseY, gz, 3, 0);
  brickPallet(body, -1.32, baseY, gz, 4, 0);
  brickPallet(body, 1.48, baseY, 2.18, 4, 0.04);
  brickPallet(body, 2.65, baseY, 2.12, 3, -0.05);
  terracottaPot(body, 0.55, baseY, 2.45, 1.12);
  terracottaPot(body, 0.90, baseY, 2.72, 0.98);

  return finalizeClassicBundle("kilnL5", body, roof, { width: 7.6, depth: 7.4, height: 8.8 });
}

function buildKilnL6(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(7.45, 7.15, 0.40, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.40;

  // 2.5-story Guild Brick & Glazed-Tile Hall on rear-left (-X, -Z) with ridge clerestory heat vent
  timberFramedBox(body, 2.95, 4.15, 2.85, -1.92, baseY, -1.52, {
    wallColor: PALETTE.brickWarm,
    lowerStoneH: 1.45,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 2.55,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 2.95, baseY + 4.15, 2.85, 1.26, -1.92, -1.52, 0, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.26,
    gableOver: 0.20,
  });
  clerestoryMonitor(body, roof, -1.92, baseY + 5.22, -1.52, 1.95, 0.62, 0.98, 0, {
    wallColor: PALETTE.plasterWarm,
    roofH: 0.46,
  });
  archedDoorway(body, -1.92, baseY, -0.095, 0.78, 1.22, "+z");
  for (const wx of [-2.60, -1.24]) {
    framedWindow(body, wx, baseY + 1.85, -0.095, 0.48, 0.54, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 3.05, -0.095, 0.48, 0.54, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
    framedWindow(body, wx, baseY + 3.05, -2.945, 0.48, 0.54, "-z", { shutters: true });
  }
  framedWindow(body, -0.445, baseY + 3.05, -1.52, 0.54, 0.56, "+x", { shutters: true });

  // Stepped buttressed triple-arch brick kiln battery prominently showcased on center/front-right (+X)!
  body.box(3.62, 1.62, 2.22, PALETTE.stoneMid, 1.72, baseY, -0.48);
  body.box(3.74, 0.14, 2.34, PALETTE.stoneLight, 1.72, baseY + 1.56, -0.48);
  for (const bx of [-0.04, 1.13, 2.31, 3.48]) {
    body.box(0.22, 1.78, 2.36, PALETTE.stoneLight, bx, baseY, -0.48);
  }
  for (const ox of [0.54, 1.72, 2.90]) {
    body.cyl(0.62, 0.66, 0.32, 8, PALETTE.brickDark, ox, baseY + 1.62, -0.48, 0, Math.PI / 8);
    body.cyl(0.58, 0.62, 0.40, 8, PALETTE.brickWarm, ox, baseY + 1.94, -0.48, 0, Math.PI / 8);
    openCyl(body, 0.63, 0.63, 0.08, 8, PALETTE.iron, ox, baseY + 2.12, -0.48, Math.PI / 8);
    body.dome(0.60, 8, PALETTE.terracotta, ox, baseY + 2.32, -0.48, 0.92);
    glowingFirebox(body, ox, baseY + 0.08, 0.64, 0.58, 0.72);
  }

  // Twin towering collared chimneys behind kiln domes bridged by a dressed-stone flue arch
  collaredKilnFlue(body, 0.66, baseY, -2.62, 8.45, 0.48, 0.26);
  collaredKilnFlue(body, 2.80, baseY, -2.62, 7.25, 0.44, 0.24);
  body.box(2.15, 0.38, 0.46, PALETTE.stoneLight, 1.73, baseY + 3.65, -2.62);

  // Covered drying cloister on front-left + brick pallets & glazed lapis tile crate on front-right
  const gx = -1.62;
  const gz = 2.06;
  for (const sx of [-3.22, -1.62, -0.02]) {
    for (const sz of [1.34, 2.78]) {
      body.box(0.12, 1.84, 0.12, PALETTE.timberDark, sx, baseY, sz);
    }
    body.box(0.10, 0.10, 1.54, PALETTE.timberDark, sx, baseY + 1.74, gz);
  }
  body.box(3.32, 0.10, 0.10, PALETTE.timberDark, gx, baseY + 1.76, 1.34);
  body.box(3.32, 0.10, 0.10, PALETTE.timberDark, gx, baseY + 1.76, 2.78);
  overhangingGableRoof(body, roof, 3.32, baseY + 1.84, 1.60, 0.88, gx, gz, 0, {
    includePediment: false,
    eaveOver: 0.22,
    gableOver: 0.18,
  });
  brickPallet(body, -2.48, baseY, gz, 4, 0);
  brickPallet(body, -1.32, baseY, gz, 4, 0);
  brickPallet(body, 1.62, baseY, 2.26, 4, 0.05);
  brickPallet(body, 2.82, baseY, 2.18, 4, -0.04);
  woodenCrate(body, 0.62, baseY, 2.38, 0.56, 0.08);
  body.box(0.46, 0.10, 0.46, SUMER.lapisGlaze, 0.62, baseY + 0.56, 2.38, 0.08);

  return finalizeClassicBundle("kilnL6", body, roof, { width: 7.8, depth: 7.6, height: 9.6 });
}

function buildKilnL7(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(7.60, 7.35, 0.42, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.42;

  // 3-story Grand Mesopotamian Ceramic Foundry Hall on rear-left (-X, -Z)
  timberFramedBox(body, 3.05, 4.95, 2.95, -1.96, baseY, -1.55, {
    wallColor: PALETTE.brickWarm,
    lowerStoneH: 1.62,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 3.18,
    quoins: true,
  });
  hippedRoofWithEaves(body, roof, 3.05, baseY + 4.95, 2.95, 1.36, -1.96, -1.55, {
    ridgeW: 1.55,
    ridgeD: 0.52,
    overhang: 0.40,
  });
  clerestoryMonitor(body, roof, -1.96, baseY + 6.20, -1.55, 1.85, 0.68, 0.96, 0, {
    wallColor: PALETTE.plasterWarm,
    roofH: 0.48,
    brassFinials: true,
  });
  archedDoorway(body, -1.96, baseY, -0.075, 0.82, 1.28, "+z", { doorColor: ACCENT.bronzeDoor });
  for (const wx of [-2.68, -1.24]) {
    framedWindow(body, wx, baseY + 2.15, -0.075, 0.50, 0.56, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 3.68, -0.075, 0.50, 0.56, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  }
  for (const wz of [-2.22, -0.88]) {
    framedWindow(body, -0.435, baseY + 2.15, wz, 0.50, 0.56, "+x", { shutters: true });
    framedWindow(body, -0.435, baseY + 3.68, wz, 0.50, 0.56, "+x", { shutters: true });
  }

  // Prominent triple vaulted brick furnace battery on front-right (+X) + cleanly anchored riveted copper draft pipes!
  body.box(3.68, 1.76, 2.26, PALETTE.stoneMid, 1.74, baseY, -0.46);
  body.box(3.82, 0.14, 2.38, PALETTE.stoneLight, 1.74, baseY + 1.70, -0.46);
  for (const bx of [-0.04, 1.15, 2.33, 3.52]) {
    body.box(0.22, 1.92, 2.40, PALETTE.stoneLight, bx, baseY, -0.46);
  }
  for (const ox of [0.55, 1.74, 2.93]) {
    body.cyl(0.62, 0.66, 0.36, 8, PALETTE.brickDark, ox, baseY + 1.76, -0.46, 0, Math.PI / 8);
    body.cyl(0.58, 0.62, 0.44, 8, PALETTE.brickWarm, ox, baseY + 2.12, -0.46, 0, Math.PI / 8);
    openCyl(body, 0.64, 0.64, 0.09, 8, PALETTE.brass, ox, baseY + 2.34, -0.46, Math.PI / 8);
    body.dome(0.60, 8, PALETTE.terracotta, ox, baseY + 2.54, -0.46, 0.92);
    glowingFirebox(body, ox, baseY + 0.08, 0.68, 0.60, 0.74);
  }

  collaredKilnFlue(body, 0.62, baseY, -2.68, 9.35, 0.50, 0.27);
  collaredKilnFlue(body, 2.86, baseY, -2.68, 8.15, 0.46, 0.25);
  // Sweeping endpoint-anchored riveted copper draft manifolds completely visible in 3/4 view!
  anchoredPipe(body, 0.55, baseY + 3.04, -0.46, 0.62, baseY + 4.35, -2.68, 0.12, SUMER.copperRiveted, PALETTE.brass);
  anchoredPipe(body, 1.74, baseY + 3.04, -0.46, 0.62, baseY + 4.85, -2.68, 0.11, SUMER.copperRiveted, PALETTE.brass);
  anchoredPipe(body, 1.74, baseY + 3.04, -0.46, 2.86, baseY + 4.45, -2.68, 0.11, SUMER.copperRiveted, PALETTE.brass);
  anchoredPipe(body, 2.93, baseY + 3.04, -0.46, 2.86, baseY + 4.15, -2.68, 0.12, SUMER.copperRiveted, PALETTE.brass);

  // Covered drying gallery on front-left + brick pallets & terracotta amphorae on front-right
  const gx = -1.68;
  const gz = 2.12;
  for (const sx of [-3.30, -1.68, -0.06]) {
    for (const sz of [1.38, 2.86]) {
      body.box(0.12, 1.90, 0.12, PALETTE.timberDark, sx, baseY, sz);
    }
    body.box(0.10, 0.10, 1.58, PALETTE.timberDark, sx, baseY + 1.80, gz);
  }
  body.box(3.36, 0.10, 0.10, PALETTE.timberDark, gx, baseY + 1.82, 1.38);
  body.box(3.36, 0.10, 0.10, PALETTE.timberDark, gx, baseY + 1.82, 2.86);
  overhangingGableRoof(body, roof, 3.36, baseY + 1.90, 1.62, 0.90, gx, gz, 0, {
    includePediment: false,
    eaveOver: 0.22,
    gableOver: 0.18,
  });
  brickPallet(body, -2.55, baseY, gz, 4, 0);
  brickPallet(body, -1.36, baseY, gz, 4, 0);
  brickPallet(body, 1.65, baseY, 2.32, 4, 0.05);
  brickPallet(body, 2.88, baseY, 2.24, 4, -0.04);
  terracottaPot(body, 0.58, baseY, 2.52, 1.15);
  terracottaPot(body, 0.94, baseY, 2.78, 1.02);

  return finalizeClassicBundle("kilnL7", body, roof, { width: 8.0, depth: 7.8, height: 10.5 });
}

function buildKilnL8(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(7.72, 7.45, 0.44, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.44;

  // 3.5-story Master Kiln & Glaze Manufactory Hall on rear-left (-X, -Z) with ground arcade & balcony
  timberFramedBox(body, 3.12, 5.55, 3.00, -1.98, baseY, -1.58, {
    wallColor: PALETTE.brickWarm,
    lowerStoneH: 1.68,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 3.52,
    quoins: true,
  });
  body.box(3.20, 0.08, 3.08, PALETTE.stoneLight, -1.98, baseY + 5.10, -1.58);
  body.box(3.18, 0.22, 3.06, SUMER.lapisGlaze, -1.98, baseY + 5.18, -1.58);
  overhangingGableRoof(body, roof, 3.12, baseY + 5.55, 3.00, 1.38, -1.98, -1.58, 0, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.28,
    gableOver: 0.22,
  });
  clerestoryMonitor(body, roof, -1.98, baseY + 6.76, -1.58, 2.05, 0.70, 1.00, 0, {
    wallColor: PALETTE.plasterCream,
    roofH: 0.50,
    brassFinials: true,
  });
  for (const cx of [-3.08, -1.98, -0.88]) {
    classicalColumn(body, cx, baseY, 0.14, 0.10, 1.65);
  }
  body.box(2.70, 0.18, 0.50, PALETTE.stoneLight, -1.98, baseY + 1.65, 0.04);
  archedDoorway(body, -1.98, baseY, -0.08, 0.84, 1.32, "+z", { doorColor: ACCENT.bronzeDoor, step: false });
  for (const wx of [-2.72, -1.24]) {
    framedWindow(body, wx, baseY + 2.32, -0.08, 0.52, 0.58, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 4.02, -0.08, 0.52, 0.58, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  }
  timberBalcony(body, -1.98, baseY + 3.55, -0.08, 2.45, 0.56, "+z");
  for (const wz of [-2.28, -0.88]) {
    framedWindow(body, -0.42, baseY + 2.32, wz, 0.50, 0.58, "+x", { shutters: true });
    framedWindow(body, -0.42, baseY + 4.02, wz, 0.50, 0.58, "+x", { shutters: true });
  }

  // Prominent triple vaulted brick furnace battery on front-right (+X) + 3 staggered collared chimneys + copper manifolds!
  body.box(3.74, 1.88, 2.30, PALETTE.stoneMid, 1.78, baseY, -0.46);
  body.box(3.88, 0.14, 2.42, PALETTE.stoneLight, 1.78, baseY + 1.82, -0.46);
  for (const bx of [-0.04, 1.17, 2.39, 3.60]) {
    body.box(0.22, 2.04, 2.44, PALETTE.stoneLight, bx, baseY, -0.46);
  }
  for (const ox of [0.56, 1.78, 3.00]) {
    body.cyl(0.63, 0.67, 0.40, 8, PALETTE.brickDark, ox, baseY + 1.88, -0.46, 0, Math.PI / 8);
    body.cyl(0.59, 0.63, 0.46, 8, PALETTE.brickWarm, ox, baseY + 2.28, -0.46, 0, Math.PI / 8);
    openCyl(body, 0.65, 0.65, 0.09, 8, PALETTE.brass, ox, baseY + 2.52, -0.46, Math.PI / 8);
    body.dome(0.61, 8, PALETTE.terracotta, ox, baseY + 2.72, -0.46, 0.92);
    glowingFirebox(body, ox, baseY + 0.08, 0.70, 0.62, 0.76);
  }

  collaredKilnFlue(body, 0.56, baseY, -2.74, 10.20, 0.52, 0.28);
  collaredKilnFlue(body, 1.78, baseY, -2.74, 9.10, 0.48, 0.26);
  collaredKilnFlue(body, 3.00, baseY, -2.74, 8.20, 0.46, 0.25);
  anchoredPipe(body, 0.56, baseY + 3.24, -0.46, 0.56, baseY + 4.70, -2.74, 0.12, SUMER.copperRiveted, PALETTE.brass);
  anchoredPipe(body, 1.78, baseY + 3.24, -0.46, 1.78, baseY + 4.50, -2.74, 0.12, SUMER.copperRiveted, PALETTE.brass);
  anchoredPipe(body, 3.00, baseY + 3.24, -0.46, 3.00, baseY + 4.30, -2.74, 0.12, SUMER.copperRiveted, PALETTE.brass);
  anchoredPipe(body, 0.56, baseY + 5.30, -2.74, 3.00, baseY + 5.30, -2.74, 0.10, SUMER.copperRiveted, PALETTE.brass);

  // Covered brick-drying gallery on front-left + brick pallets & amphorae on front-right
  const gx = -1.72;
  const gz = 2.18;
  for (const sx of [-3.34, -1.72, -0.10]) {
    for (const sz of [1.44, 2.92]) {
      body.box(0.12, 1.96, 0.12, PALETTE.timberDark, sx, baseY, sz);
    }
    body.box(0.10, 0.10, 1.58, PALETTE.timberDark, sx, baseY + 1.86, gz);
  }
  body.box(3.38, 0.10, 0.10, PALETTE.timberDark, gx, baseY + 1.88, 1.44);
  body.box(3.38, 0.10, 0.10, PALETTE.timberDark, gx, baseY + 1.88, 2.92);
  overhangingGableRoof(body, roof, 3.38, baseY + 1.96, 1.64, 0.92, gx, gz, 0, {
    includePediment: false,
    eaveOver: 0.22,
    gableOver: 0.18,
  });
  brickPallet(body, -2.60, baseY, gz, 4, 0);
  brickPallet(body, -1.40, baseY, gz, 4, 0);
  brickPallet(body, 1.68, baseY, 2.38, 4, 0.05);
  brickPallet(body, 2.92, baseY, 2.32, 4, -0.04);
  terracottaPot(body, 0.58, baseY, 2.62, 1.18);

  return finalizeClassicBundle("kilnL8", body, roof, { width: 8.0, depth: 7.9, height: 11.4 });
}

function buildKilnL9(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(7.80, 7.55, 0.46, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.46;

  // 4-story Imperial Brick & Lapis-Glaze Works Hall on rear-left (-X, -Z)
  timberFramedBox(body, 3.18, 6.25, 3.04, -2.00, baseY, -1.60, {
    wallColor: PALETTE.brickWarm,
    lowerStoneH: 1.78,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 3.95,
    quoins: true,
  });
  body.box(3.26, 0.08, 3.12, PALETTE.stoneLight, -2.00, baseY + 5.76, -1.60);
  body.box(3.24, 0.24, 3.10, SUMER.lapisDeep, -2.00, baseY + 5.84, -1.60);
  body.box(3.32, 0.10, 3.18, PALETTE.brass, -2.00, baseY + 6.08, -1.60);
  hippedRoofWithEaves(body, roof, 3.18, baseY + 6.25, 3.04, 1.44, -2.00, -1.60, {
    ridgeW: 1.65,
    ridgeD: 0.56,
    overhang: 0.42,
    ridgeColor: PALETTE.brass,
  });
  clerestoryMonitor(body, roof, -2.00, baseY + 7.56, -1.60, 2.00, 0.74, 1.00, 0, {
    wallColor: PALETTE.plasterCream,
    roofH: 0.54,
    brassFinials: true,
  });

  // Ground colonnade + multi-story shuttered windows & brass-railed balcony
  for (const cx of [-3.12, -2.00, -0.88]) {
    classicalColumn(body, cx, baseY, 0.18, 0.105, 1.75);
  }
  body.box(2.80, 0.18, 0.52, PALETTE.stoneLight, -2.00, baseY + 1.75, 0.06);
  archedDoorway(body, -2.00, baseY, -0.08, 0.86, 1.36, "+z", { doorColor: ACCENT.bronzeDoor, step: false });
  for (const wx of [-2.76, -1.24]) {
    framedWindow(body, wx, baseY + 2.48, -0.08, 0.52, 0.60, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 4.48, -0.08, 0.52, 0.60, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  }
  timberBalcony(body, -2.00, baseY + 3.98, -0.08, 2.55, 0.58, "+z", { railColor: PALETTE.brass });
  for (const wz of [-2.32, -0.88]) {
    framedWindow(body, -0.41, baseY + 2.48, wz, 0.52, 0.60, "+x", { shutters: true });
    framedWindow(body, -0.41, baseY + 4.48, wz, 0.52, 0.60, "+x", { shutters: true });
  }

  // Grand stepped triple-arch furnace battery on front-right (+X) + 3 towering collared chimneys + copper manifolds!
  body.box(3.78, 2.02, 2.34, PALETTE.stoneMid, 1.80, baseY, -0.46);
  body.box(3.92, 0.14, 2.46, PALETTE.stoneLight, 1.80, baseY + 1.96, -0.46);
  for (const bx of [-0.04, 1.19, 2.41, 3.64]) {
    body.box(0.22, 2.18, 2.48, PALETTE.stoneLight, bx, baseY, -0.46);
  }
  for (const ox of [0.58, 1.80, 3.02]) {
    body.cyl(0.64, 0.68, 0.44, 8, PALETTE.brickDark, ox, baseY + 2.02, -0.46, 0, Math.PI / 8);
    body.cyl(0.60, 0.64, 0.48, 8, PALETTE.brickWarm, ox, baseY + 2.46, -0.46, 0, Math.PI / 8);
    openCyl(body, 0.66, 0.66, 0.10, 8, PALETTE.brass, ox, baseY + 2.70, -0.46, Math.PI / 8);
    body.dome(0.62, 8, PALETTE.terracotta, ox, baseY + 2.92, -0.46, 0.94);
    glowingFirebox(body, ox, baseY + 0.08, 0.72, 0.64, 0.78);
  }

  collaredKilnFlue(body, 0.58, baseY, -2.78, 11.15, 0.54, 0.29);
  collaredKilnFlue(body, 1.80, baseY, -2.78, 9.85, 0.50, 0.27);
  collaredKilnFlue(body, 3.02, baseY, -2.78, 8.95, 0.48, 0.26);
  openCyl(body, 0.36, 0.36, 0.14, 8, PALETTE.brass, 0.58, baseY + 9.40, -2.78, Math.PI / 8);
  anchoredPipe(body, 0.58, baseY + 3.46, -0.46, 0.58, baseY + 5.10, -2.78, 0.13, SUMER.copperRiveted, PALETTE.brass);
  anchoredPipe(body, 1.80, baseY + 3.46, -0.46, 1.80, baseY + 4.90, -2.78, 0.13, SUMER.copperRiveted, PALETTE.brass);
  anchoredPipe(body, 3.02, baseY + 3.46, -0.46, 3.02, baseY + 4.70, -2.78, 0.13, SUMER.copperRiveted, PALETTE.brass);
  anchoredPipe(body, 0.58, baseY + 5.85, -2.78, 3.02, baseY + 5.85, -2.78, 0.11, SUMER.copperRiveted, PALETTE.brass);

  // Shaded drying arcade on front-left + stacked brick pallets & glazed amphorae on front-right
  const gx = -1.74;
  const gz = 2.22;
  for (const sx of [-3.38, -1.74, -0.10]) {
    for (const sz of [1.46, 2.98]) {
      body.box(0.13, 2.02, 0.13, PALETTE.timberDark, sx, baseY, sz);
    }
    body.box(0.10, 0.10, 1.62, PALETTE.timberDark, sx, baseY + 1.92, gz);
  }
  body.box(3.42, 0.10, 0.10, PALETTE.timberDark, gx, baseY + 1.94, 1.46);
  body.box(3.42, 0.10, 0.10, PALETTE.timberDark, gx, baseY + 1.94, 2.98);
  overhangingGableRoof(body, roof, 3.42, baseY + 2.02, 1.66, 0.94, gx, gz, 0, {
    includePediment: false,
    eaveOver: 0.24,
    gableOver: 0.18,
  });
  brickPallet(body, -2.62, baseY, gz, 4, 0);
  brickPallet(body, -1.42, baseY, gz, 4, 0);
  brickPallet(body, 1.72, baseY, 2.46, 4, 0.05);
  brickPallet(body, 2.96, baseY, 2.38, 4, -0.04);
  terracottaPot(body, 0.58, baseY, 2.70, 1.22);

  return finalizeClassicBundle("kilnL9", body, roof, { width: 8.1, depth: 8.0, height: 12.4 });
}

function buildKilnL10(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(7.88, 7.65, 0.48, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.48;

  // Apex 4.5-story Grand Royal Brickworks & Ceramic Foundry Hall on rear-left (-X, -Z)
  timberFramedBox(body, 3.24, 6.95, 3.08, -2.02, baseY, -1.62, {
    wallColor: PALETTE.brickWarm,
    lowerStoneH: 1.88,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 4.38,
    quoins: true,
  });
  body.box(3.32, 0.08, 3.16, PALETTE.stoneLight, -2.02, baseY + 6.44, -1.62);
  body.box(3.30, 0.26, 3.14, SUMER.lapisDeep, -2.02, baseY + 6.52, -1.62);
  body.box(3.38, 0.11, 3.22, PALETTE.brass, -2.02, baseY + 6.78, -1.62);
  hippedRoofWithEaves(body, roof, 3.24, baseY + 6.95, 3.08, 1.50, -2.02, -1.62, {
    ridgeW: 1.72,
    ridgeD: 0.60,
    overhang: 0.44,
    corniceColor: PALETTE.stoneLight,
    ridgeColor: PALETTE.brass,
  });
  clerestoryMonitor(body, roof, -2.02, baseY + 8.32, -1.62, 2.10, 0.78, 1.04, 0, {
    wallColor: PALETTE.plasterCream,
    roofH: 0.58,
    brassFinials: true,
  });

  // Arched stone colonnade + multi-story shuttered glazing lofts + brass-railed balcony
  for (const cx of [-3.16, -2.02, -0.88]) {
    classicalColumn(body, cx, baseY, 0.22, 0.11, 1.85);
  }
  body.box(2.86, 0.20, 0.54, PALETTE.stoneLight, -2.02, baseY + 1.85, 0.08);
  archedDoorway(body, -2.02, baseY, -0.08, 0.88, 1.40, "+z", { doorColor: ACCENT.bronzeDoor, step: false });
  for (const wx of [-2.80, -1.24]) {
    framedWindow(body, wx, baseY + 2.68, -0.08, 0.54, 0.62, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 4.95, -0.08, 0.54, 0.62, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
  }
  timberBalcony(body, -2.02, baseY + 4.42, -0.08, 2.65, 0.60, "+z", { railColor: PALETTE.brass });
  for (const wz of [-2.36, -0.88]) {
    framedWindow(body, -0.40, baseY + 2.68, wz, 0.54, 0.62, "+x", { shutters: true });
    framedWindow(body, -0.40, baseY + 4.95, wz, 0.54, 0.62, "+x", { shutters: true });
  }

  // Grand triple-vaulted kiln battery prominently showcased on front-right (+X) + 3 towering collared chimneys + copper manifolds!
  body.box(3.82, 2.16, 2.38, PALETTE.stoneMid, 1.82, baseY, -0.46);
  body.box(3.96, 0.15, 2.50, PALETTE.stoneLight, 1.82, baseY + 2.08, -0.46);
  for (const bx of [-0.04, 1.20, 2.44, 3.68]) {
    body.box(0.22, 2.32, 2.52, PALETTE.stoneLight, bx, baseY, -0.46);
  }
  for (const ox of [0.58, 1.82, 3.06]) {
    body.cyl(0.65, 0.69, 0.46, 8, PALETTE.brickDark, ox, baseY + 2.16, -0.46, 0, Math.PI / 8);
    body.cyl(0.61, 0.65, 0.52, 8, PALETTE.brickWarm, ox, baseY + 2.62, -0.46, 0, Math.PI / 8);
    openCyl(body, 0.67, 0.67, 0.10, 8, PALETTE.brass, ox, baseY + 2.88, -0.46, Math.PI / 8);
    body.dome(0.63, 8, PALETTE.terracotta, ox, baseY + 3.12, -0.46, 0.94);
    glowingFirebox(body, ox, baseY + 0.08, 0.74, 0.66, 0.80);
  }

  collaredKilnFlue(body, 0.58, baseY, -2.82, 12.25, 0.56, 0.30);
  collaredKilnFlue(body, 1.82, baseY, -2.82, 10.85, 0.52, 0.28);
  collaredKilnFlue(body, 3.06, baseY, -2.82, 9.75, 0.48, 0.26);
  openCyl(body, 0.38, 0.38, 0.16, 8, PALETTE.brass, 0.58, baseY + 10.45, -2.82, Math.PI / 8);
  openCyl(body, 0.36, 0.36, 0.14, 8, PALETTE.brass, 1.82, baseY + 9.20, -2.82, Math.PI / 8);
  anchoredPipe(body, 0.58, baseY + 3.68, -0.46, 0.58, baseY + 5.45, -2.82, 0.13, SUMER.copperRiveted, PALETTE.brass);
  anchoredPipe(body, 1.82, baseY + 3.68, -0.46, 1.82, baseY + 5.25, -2.82, 0.13, SUMER.copperRiveted, PALETTE.brass);
  anchoredPipe(body, 3.06, baseY + 3.68, -0.46, 3.06, baseY + 5.05, -2.82, 0.13, SUMER.copperRiveted, PALETTE.brass);
  anchoredPipe(body, 0.58, baseY + 6.40, -2.82, 3.06, baseY + 6.40, -2.82, 0.12, SUMER.copperRiveted, PALETTE.brass);
  anchoredPipe(body, 0.58, baseY + 6.40, -2.82, -0.42, baseY + 5.75, -1.82, 0.11, SUMER.copperRiveted, PALETTE.brass);

  // Covered drying cloister on front-left + brick pallets & glazed amphorae on front-right
  const gx = -1.76;
  const gz = 2.26;
  for (const sx of [-3.42, -1.76, -0.10]) {
    for (const sz of [1.48, 3.04]) {
      body.box(0.13, 2.08, 0.13, PALETTE.timberDark, sx, baseY, sz);
    }
    body.box(0.10, 0.10, 1.66, PALETTE.timberDark, sx, baseY + 1.98, gz);
  }
  body.box(3.46, 0.10, 0.10, PALETTE.timberDark, gx, baseY + 2.00, 1.48);
  body.box(3.46, 0.10, 0.10, PALETTE.timberDark, gx, baseY + 2.00, 3.04);
  overhangingGableRoof(body, roof, 3.46, baseY + 2.08, 1.70, 0.96, gx, gz, 0, {
    includePediment: false,
    eaveOver: 0.24,
    gableOver: 0.18,
  });
  brickPallet(body, -2.66, baseY, gz, 4, 0);
  brickPallet(body, -1.44, baseY, gz, 4, 0);
  brickPallet(body, 1.76, baseY, 2.52, 4, 0.05);
  brickPallet(body, 3.02, baseY, 2.44, 4, -0.04);
  terracottaPot(body, 0.58, baseY, 2.74, 1.25);
  terracottaPot(body, 0.96, baseY, 2.94, 1.12);

  return finalizeClassicBundle("kilnL10", body, roof, { width: 8.2, depth: 8.1, height: 13.4 });
}

// ============================================================================
// 4. JOINERY L4 -> L10 (Half-Timbered Carpentry Halls + Animated Jib Cranes)
// ============================================================================

function buildJoineryL4(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(6.85, 6.55, 0.36, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.36;

  // Two-story half-timbered Joinery Hall on rear-left
  timberFramedBox(body, 4.45, 3.15, 2.55, -0.92, baseY, -1.52, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 0.96,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 1.62,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 4.45, baseY + 3.15, 2.55, 1.32, -0.92, -1.52, 0, {
    wallColor: PALETTE.plasterCream,
    eaveOver: 0.26,
    gableOver: 0.22,
  });
  archedDoorway(body, -0.10, baseY, -0.245, 0.80, 1.24, "+z");
  for (const wx of [-1.85, -0.55, 0.65]) {
    framedWindow(body, wx, baseY + 1.98, -0.245, 0.50, 0.54, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 1.98, -2.795, 0.50, 0.54, "-z", { shutters: true });
  }
  framedWindow(body, -3.145, baseY + 1.98, -1.52, 0.50, 0.54, "-x", { shutters: true });
  stripedAwning(body, roof, -0.10, baseY + 1.52, 0.26, 1.75, 0.88, baseY, "+z");

  // Front-left open heavy-timber carpentry truss bay
  const bx = -2.15;
  const bz = 1.15;
  body.box(0.16, 1.45, 2.65, PALETTE.timberLight, bx - 0.98, baseY, bz);
  for (const px of [bx - 0.98, bx + 0.98]) {
    for (const pz of [bz - 1.22, bz, bz + 1.22]) {
      body.box(0.24, 0.18, 0.24, PALETTE.stoneLight, px, baseY, pz);
      body.box(0.15, 2.15, 0.15, PALETTE.timberDark, px, baseY, pz);
    }
  }
  body.box(0.12, 0.12, 2.60, PALETTE.timberDark, bx + 0.98, baseY + 2.04, bz);
  body.box(2.06, 0.12, 0.12, PALETTE.timberDark, bx, baseY + 2.04, bz + 1.22);
  timberStrut(body, bx + 0.98, baseY + 1.58, bz + 1.22, bx + 0.52, baseY + 2.04, bz + 1.22, 0.07, PALETTE.timberDark);
  timberStrut(body, bx - 0.98, baseY + 1.58, bz + 1.22, bx - 0.52, baseY + 2.04, bz + 1.22, 0.07, PALETTE.timberDark);
  overhangingGableRoof(body, roof, 2.65, baseY + 2.15, 2.12, 1.02, bx, bz, Math.PI * 0.5, {
    includePediment: false,
    eaveOver: 0.24,
    gableOver: 0.18,
  });
  body.box(0.82, 0.66, 1.85, PALETTE.timberMid, bx - 0.26, baseY, bz);
  body.box(0.36, 0.09, 1.55, ACCENT.timberPale, bx - 0.24, baseY + 0.66, bz, 0.08);

  // Tall stone-based animated pivoting jib crane on +X
  const craneX = 2.02;
  const craneZ = -0.35;
  const mastTopY = craneMastPedestal(body, craneX, baseY, craneZ, 0.85, 3.85);
  const animated = buildJibCraneBoom(1.48, 1.22, 2.25, [craneX, mastTopY, craneZ]);

  furnitureDisplay(body, 0.12, baseY, 2.18);
  lumberStack(body, 2.05, baseY, 2.38, 1.85, 4, 0.04);
  woodenCrate(body, 2.15, baseY, 1.38, 0.52, -0.10);

  return finalizeClassicBundle("joineryL4", body, roof, { width: 7.4, depth: 7.2, height: 7.2 }, animated);
}

function buildJoineryL5(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(7.15, 6.85, 0.38, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.38;

  // 2.5-story half-timbered Master Carpenters' Hall with timber balcony & hoist dormer
  timberFramedBox(body, 4.75, 3.85, 2.65, -0.92, baseY, -1.58, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.15,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 1.98,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 4.75, baseY + 3.85, 2.65, 1.40, -0.92, -1.58, 0, {
    wallColor: PALETTE.plasterCream,
    eaveOver: 0.28,
    gableOver: 0.22,
  });
  // Upper carpentry loft dormer gable with timber hoist beam
  body.box(1.45, 1.02, 0.95, PALETTE.plasterWarm, -0.92, baseY + 3.72, -0.22);
  overhangingGableRoof(body, roof, 0.95, baseY + 4.72, 1.45, 0.68, -0.92, -0.22, Math.PI * 0.5, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.18,
    gableOver: 0.16,
  });
  body.box(0.14, 0.14, 0.72, PALETTE.timberDark, -0.92, baseY + 4.98, 0.52);

  timberBalcony(body, -0.92, baseY + 2.02, -0.255, 3.65, 0.62, "+z");
  archedDoorway(body, -0.10, baseY, -0.255, 0.82, 1.26, "+z");
  for (const wx of [-2.05, -0.78, 0.52]) {
    framedWindow(body, wx, baseY + 2.55, -0.255, 0.50, 0.56, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 2.55, -2.905, 0.50, 0.56, "-z", { shutters: true });
  }
  stripedAwning(body, roof, -0.10, baseY + 1.54, 0.28, 1.85, 0.88, baseY, "+z");

  // Front-left open covered sawyer's truss shed
  const bx = -2.25;
  const bz = 1.25;
  body.box(0.16, 1.52, 2.75, PALETTE.timberLight, bx - 1.02, baseY, bz);
  for (const px of [bx - 1.02, bx + 1.02]) {
    for (const pz of [bz - 1.25, bz, bz + 1.25]) {
      body.box(0.24, 0.18, 0.24, PALETTE.stoneLight, px, baseY, pz);
      body.box(0.15, 2.28, 0.15, PALETTE.timberDark, px, baseY, pz);
    }
  }
  body.box(0.12, 0.12, 2.68, PALETTE.timberDark, bx + 1.02, baseY + 2.18, bz);
  body.box(2.14, 0.12, 0.12, PALETTE.timberDark, bx, baseY + 2.18, bz + 1.25);
  overhangingGableRoof(body, roof, 2.75, baseY + 2.28, 2.18, 1.06, bx, bz, Math.PI * 0.5, {
    includePediment: false,
    eaveOver: 0.24,
    gableOver: 0.18,
  });
  body.box(0.84, 0.68, 1.92, PALETTE.timberMid, bx - 0.28, baseY, bz);

  // Elevated stone crane tower + animated pivoting jib boom
  const craneX = 2.12;
  const craneZ = -0.32;
  const mastTopY = craneMastPedestal(body, craneX, baseY, craneZ, 1.35, 4.15);
  const animated = buildJibCraneBoom(1.52, 1.28, 2.55, [craneX, mastTopY, craneZ]);

  furnitureDisplay(body, 0.12, baseY, 2.28);
  lumberStack(body, 2.12, baseY, 2.48, 1.92, 4, 0.04);
  woodenCrate(body, 2.24, baseY, 1.45, 0.54, -0.10);

  return finalizeClassicBundle("joineryL5", body, roof, { width: 7.6, depth: 7.4, height: 8.0 }, animated);
}

function buildJoineryL6(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(7.45, 7.15, 0.40, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.40;

  // 3-story half-timbered Guild Cabinetmakers' Hall with stone ground arcade & wrap-around balcony
  timberFramedBox(body, 4.95, 4.65, 2.75, -0.95, baseY, -1.62, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.42,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 2.95,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 4.95, baseY + 4.65, 2.75, 1.48, -0.95, -1.62, 0, {
    wallColor: PALETTE.plasterCream,
    eaveOver: 0.28,
    gableOver: 0.22,
  });
  clerestoryMonitor(body, roof, -0.95, baseY + 5.95, -1.62, 2.85, 0.68, 1.08, 0, {
    wallColor: PALETTE.plasterWarm,
    roofH: 0.50,
  });

  // Ground stone colonnade + overhanging timber balcony + shuttered windows
  for (const cx of [-2.85, -1.90, -0.95, 0.00, 0.95]) {
    classicalColumn(body, cx, baseY, -0.05, 0.095, 1.42);
  }
  body.box(4.25, 0.16, 0.48, PALETTE.stoneLight, -0.95, baseY + 1.42, -0.14);
  timberBalcony(body, -0.95, baseY + 2.98, -0.245, 3.95, 0.66, "+z");
  for (const wx of [-2.18, -0.95, 0.28]) {
    framedWindow(body, wx, baseY + 1.92, -0.245, 0.50, 0.56, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 3.55, -0.245, 0.50, 0.56, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
    framedWindow(body, wx, baseY + 3.55, -2.995, 0.52, 0.56, "-z", { shutters: true });
  }

  // Front-left 2-story half-timbered truss & furniture gallery wing
  timberFramedBox(body, 2.25, 3.25, 2.85, -2.32, baseY, 1.25, {
    wallColor: PALETTE.plasterWarm,
    lowerStoneH: 1.15,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 1.78,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 2.85, baseY + 3.25, 2.25, 1.12, -2.32, 1.25, Math.PI * 0.5, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.24,
    gableOver: 0.18,
  });
  archedDoorway(body, -2.32, baseY, 2.675, 0.78, 1.20, "+z");
  stripedAwning(body, roof, -2.32, baseY + 1.54, 3.12, 2.02, 0.88, baseY, "+z");
  framedWindow(body, -2.32, baseY + 2.22, 2.675, 0.56, 0.54, "+z", { shutters: true });

  // Tall buttressed stone crane tower + animated pivoting jib boom
  const craneX = 2.22;
  const craneZ = -0.35;
  const mastTopY = craneMastPedestal(body, craneX, baseY, craneZ, 2.15, 4.25, { pedW: 1.52 });
  const animated = buildJibCraneBoom(1.52, 1.32, 2.85, [craneX, mastTopY, craneZ]);

  furnitureDisplay(body, 0.15, baseY, 2.38);
  lumberStack(body, 2.22, baseY, 2.58, 1.95, 4, 0.04);
  woodenCrate(body, 2.35, baseY, 1.48, 0.54, -0.10);

  return finalizeClassicBundle("joineryL6", body, roof, { width: 7.8, depth: 7.6, height: 8.9 }, animated);
}

function buildJoineryL7(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(7.60, 7.35, 0.42, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.42;

  // 3.5-story Grand Shipwrights' & Joinery Hall with cross-gables & clerestory monitor
  timberFramedBox(body, 5.15, 5.45, 2.85, -0.92, baseY, -1.65, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.55,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 3.45,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 5.15, baseY + 5.45, 2.85, 1.56, -0.92, -1.65, 0, {
    wallColor: PALETTE.plasterCream,
    eaveOver: 0.28,
    gableOver: 0.22,
  });
  clerestoryMonitor(body, roof, -0.92, baseY + 6.82, -1.65, 3.15, 0.78, 1.16, 0, {
    wallColor: PALETTE.plasterWarm,
    roofH: 0.56,
    brassFinials: true,
  });

  // Ground colonnade + timber balcony + multi-story shuttered windows
  for (const cx of [-2.95, -1.95, -0.92, 0.10, 1.12]) {
    classicalColumn(body, cx, baseY, 0.02, 0.10, 1.55);
  }
  body.box(4.48, 0.18, 0.50, PALETTE.stoneLight, -0.92, baseY + 1.55, -0.08);
  timberBalcony(body, -0.92, baseY + 3.48, -0.225, 4.15, 0.68, "+z");
  for (const wx of [-2.25, -0.92, 0.40]) {
    framedWindow(body, wx, baseY + 2.15, -0.225, 0.52, 0.58, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 4.08, -0.225, 0.52, 0.58, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
    framedWindow(body, wx, baseY + 4.08, -3.075, 0.54, 0.58, "-z", { shutters: true });
  }

  // Front-left 3-story half-timbered cross-gable wing with overhanging hoist gable
  timberFramedBox(body, 2.38, 4.05, 2.95, -2.35, baseY, 1.25, {
    wallColor: PALETTE.plasterWarm,
    lowerStoneH: 1.32,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 2.55,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 2.95, baseY + 4.05, 2.38, 1.22, -2.35, 1.25, Math.PI * 0.5, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.26,
    gableOver: 0.20,
  });
  body.box(0.14, 0.14, 0.78, PALETTE.timberDark, -2.35, baseY + 4.42, 2.98);
  archedDoorway(body, -2.35, baseY, 2.725, 0.80, 1.24, "+z", { doorColor: ACCENT.bronzeDoor });
  stripedAwning(body, roof, -2.35, baseY + 1.60, 3.16, 2.12, 0.90, baseY, "+z");
  framedWindow(body, -2.35, baseY + 2.88, 2.725, 0.58, 0.58, "+z", { shutters: true });

  // Tall stone-and-bronze-collared crane bastion stepped forward into the open sunlit east lumber yard
  const craneX = 2.30;
  const craneZ = 0.42;
  const mastTopY = craneMastPedestal(body, craneX, baseY, craneZ, 2.55, 4.15, { pedW: 1.54, brassTrim: true });
  const animated = buildJibCraneBoom(1.52, 1.32, 3.05, [craneX, mastTopY, craneZ]);

  furnitureDisplay(body, 0.12, baseY, 2.45);
  lumberStack(body, 1.92, baseY, 2.68, 1.96, 4, 0.04);
  woodenCrate(body, 0.95, baseY, 1.85, 0.54, -0.10);
  cypressTree(body, 3.18, baseY, 2.75, 2.25, true);

  return finalizeClassicBundle("joineryL7", body, roof, { width: 8.0, depth: 7.8, height: 9.8 }, animated);
}

function buildJoineryL8(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(7.72, 7.45, 0.44, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.44;

  // 4-story Master Timber Exchange & Joinery Works with stepped tiled eave skirt & double balconies
  timberFramedBox(body, 5.25, 5.75, 2.95, -0.92, baseY, -1.66, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.62,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 3.62,
    quoins: true,
  });
  body.box(5.34, 0.08, 3.04, PALETTE.stoneLight, -0.92, baseY + 5.32, -1.66);
  body.box(5.32, 0.20, 3.02, SUMER.lapisGlaze, -0.92, baseY + 5.40, -1.66);
  hippedRoofWithEaves(body, roof, 5.25, baseY + 5.75, 2.95, 0.72, -0.92, -1.66, {
    ridgeW: 4.05,
    ridgeD: 2.22,
    overhang: 0.36,
    corniceColor: PALETTE.stoneLight,
  });
  timberFramedBox(body, 4.05, 1.48, 2.22, -0.92, baseY + 6.38, -1.66, {
    wallColor: PALETTE.plasterWarm,
    timberColor: PALETTE.timberDark,
  });
  overhangingGableRoof(body, roof, 4.05, baseY + 7.86, 2.22, 1.18, -0.92, -1.66, 0, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.28,
    gableOver: 0.22,
  });
  clerestoryMonitor(body, roof, -0.92, baseY + 8.90, -1.66, 2.35, 0.64, 0.96, 0, {
    wallColor: PALETTE.plasterCream,
    roofH: 0.48,
    brassFinials: true,
  });

  // Ground stone colonnade + twin overhanging timber balconies + shuttered windows
  for (const cx of [-3.00, -1.96, -0.92, 0.12, 1.16]) {
    classicalColumn(body, cx, baseY, 0.06, 0.10, 1.62);
  }
  body.box(4.56, 0.18, 0.52, PALETTE.stoneLight, -0.92, baseY + 1.62, -0.06);
  timberBalcony(body, -0.92, baseY + 3.66, -0.185, 4.25, 0.68, "+z");
  timberBalcony(body, -0.92, baseY + 6.44, -0.55, 3.22, 0.54, "+z", { railColor: PALETTE.brass });
  for (const wx of [-2.28, -0.92, 0.44]) {
    framedWindow(body, wx, baseY + 2.22, -0.185, 0.52, 0.58, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 4.25, -0.185, 0.52, 0.58, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
    framedWindow(body, wx, baseY + 4.25, -3.135, 0.54, 0.58, "-z", { shutters: true });
  }

  // Front-left 3.5-story half-timbered showroom & framing wing
  timberFramedBox(body, 2.45, 4.65, 3.00, -2.38, baseY, 1.28, {
    wallColor: PALETTE.plasterWarm,
    lowerStoneH: 1.45,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 2.98,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 3.00, baseY + 4.65, 2.45, 1.22, -2.38, 1.28, Math.PI * 0.5, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.26,
    gableOver: 0.20,
  });
  timberBalcony(body, -1.155, baseY + 3.00, 1.28, 2.25, 0.58, "+x");
  archedDoorway(body, -2.38, baseY, 2.78, 0.82, 1.28, "+z", { doorColor: ACCENT.bronzeDoor });
  stripedAwning(body, roof, -2.38, baseY + 1.66, 3.22, 2.18, 0.92, baseY, "+z");
  framedWindow(body, -2.38, baseY + 3.40, 2.78, 0.58, 0.58, "+z", { shutters: true });

  // Buttressed stone crane keep in open sunlit east yard + animated pivoting jib boom
  const craneX = 2.34;
  const craneZ = 0.44;
  const mastTopY = craneMastPedestal(body, craneX, baseY, craneZ, 3.25, 4.25, { pedW: 1.58, brassTrim: true, lapisBand: true });
  const animated = buildJibCraneBoom(1.54, 1.38, 3.35, [craneX, mastTopY, craneZ]);

  furnitureDisplay(body, 0.14, baseY, 2.52);
  lumberStack(body, 1.96, baseY, 2.74, 2.00, 4, 0.04);
  woodenCrate(body, 0.98, baseY, 1.88, 0.56, -0.10);
  cypressTree(body, 3.22, baseY, 2.82, 2.40, true);

  return finalizeClassicBundle("joineryL8", body, roof, { width: 8.0, depth: 7.9, height: 11.1 }, animated);
}

function buildJoineryL9(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(7.80, 7.55, 0.46, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.46;

  // 4.5-story Imperial Cedar & Shipbuilding Hall with stepped tiled skirt & ridge cupola
  timberFramedBox(body, 5.35, 6.25, 3.00, -0.92, baseY, -1.68, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.72,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 3.95,
    quoins: true,
  });
  body.box(5.44, 0.08, 3.08, PALETTE.stoneLight, -0.92, baseY + 5.78, -1.68);
  body.box(5.42, 0.22, 3.06, SUMER.lapisDeep, -0.92, baseY + 5.86, -1.68);
  body.box(5.50, 0.10, 3.14, PALETTE.brass, -0.92, baseY + 6.08, -1.68);
  hippedRoofWithEaves(body, roof, 5.35, baseY + 6.25, 3.00, 0.74, -0.92, -1.68, {
    ridgeW: 4.20,
    ridgeD: 2.28,
    overhang: 0.38,
    corniceColor: PALETTE.stoneLight,
  });
  timberFramedBox(body, 4.20, 1.72, 2.28, -0.92, baseY + 6.88, -1.68, {
    wallColor: PALETTE.plasterWarm,
    timberColor: PALETTE.timberDark,
  });
  overhangingGableRoof(body, roof, 4.20, baseY + 8.60, 2.28, 1.24, -0.92, -1.68, 0, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.28,
    gableOver: 0.22,
  });
  clerestoryMonitor(body, roof, -0.92, baseY + 9.68, -1.68, 2.45, 0.70, 0.98, 0, {
    wallColor: PALETTE.plasterCream,
    roofH: 0.50,
    brassFinials: true,
  });

  for (const cx of [-3.05, -1.98, -0.92, 0.14, 1.20]) {
    classicalColumn(body, cx, baseY, 0.08, 0.105, 1.72);
  }
  body.box(4.65, 0.20, 0.54, PALETTE.stoneLight, -0.92, baseY + 1.72, -0.04);
  timberBalcony(body, -0.92, baseY + 3.98, -0.18, 4.35, 0.70, "+z");
  timberBalcony(body, -0.92, baseY + 6.94, -0.54, 3.38, 0.56, "+z", { railColor: PALETTE.brass });
  for (const wx of [-2.32, -0.92, 0.48]) {
    framedWindow(body, wx, baseY + 2.38, -0.18, 0.52, 0.60, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 4.58, -0.18, 0.52, 0.60, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
    framedWindow(body, wx, baseY + 4.58, -3.18, 0.54, 0.60, "-z", { shutters: true });
  }

  // Front-left 4-story cross-gable hoist wing
  timberFramedBox(body, 2.50, 5.25, 3.04, -2.40, baseY, 1.30, {
    wallColor: PALETTE.plasterWarm,
    lowerStoneH: 1.52,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 3.35,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 3.04, baseY + 5.25, 2.50, 1.26, -2.40, 1.30, Math.PI * 0.5, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.26,
    gableOver: 0.20,
  });
  body.box(0.15, 0.15, 0.85, PALETTE.timberDark, -2.40, baseY + 5.68, 3.05);
  timberBalcony(body, -1.15, baseY + 3.38, 1.30, 2.35, 0.60, "+x", { railColor: PALETTE.brass });
  archedDoorway(body, -2.40, baseY, 2.82, 0.84, 1.32, "+z", { doorColor: ACCENT.bronzeDoor });
  stripedAwning(body, roof, -2.40, baseY + 1.72, 3.26, 2.24, 0.94, baseY, "+z");
  framedWindow(body, -2.40, baseY + 3.80, 2.82, 0.60, 0.60, "+z", { shutters: true });

  // Towering limestone-and-lapis crane bastion stepped forward into the open east lumber yard!
  const craneX = 2.36;
  const craneZ = 0.46;
  const mastTopY = craneMastPedestal(body, craneX, baseY, craneZ, 3.95, 4.35, { pedW: 1.62, brassTrim: true, lapisBand: true });
  const animated = buildJibCraneBoom(1.56, 1.42, 3.70, [craneX, mastTopY, craneZ]);

  furnitureDisplay(body, 0.16, baseY, 2.58);
  lumberStack(body, 2.00, baseY, 2.80, 2.04, 4, 0.04);
  woodenCrate(body, 1.00, baseY, 1.92, 0.56, -0.10);
  cypressTree(body, 3.26, baseY, 2.88, 2.55, true);

  return finalizeClassicBundle("joineryL9", body, roof, { width: 8.1, depth: 8.0, height: 12.0 }, animated);
}

function buildJoineryL10(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(7.88, 7.65, 0.48, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.48;

  // Apex 5-story Grand Royal Joinery & Shipwright Hall with Mediterranean stepped tiled skirt & cupola
  timberFramedBox(body, 5.45, 6.75, 3.05, -0.92, baseY, -1.70, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.82,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 4.25,
    quoins: true,
  });
  body.box(5.54, 0.08, 3.14, PALETTE.stoneLight, -0.92, baseY + 6.26, -1.70);
  body.box(5.52, 0.24, 3.12, SUMER.lapisDeep, -0.92, baseY + 6.34, -1.70);
  body.box(5.60, 0.10, 3.20, PALETTE.brass, -0.92, baseY + 6.58, -1.70);
  hippedRoofWithEaves(body, roof, 5.45, baseY + 6.75, 3.05, 0.78, -0.92, -1.70, {
    ridgeW: 4.32,
    ridgeD: 2.34,
    overhang: 0.40,
    corniceColor: PALETTE.stoneLight,
  });

  timberFramedBox(body, 4.32, 1.95, 2.34, -0.92, baseY + 7.42, -1.70, {
    wallColor: PALETTE.plasterWarm,
    timberColor: PALETTE.timberDark,
  });
  overhangingGableRoof(body, roof, 4.32, baseY + 9.37, 2.34, 1.32, -0.92, -1.70, 0, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.30,
    gableOver: 0.24,
  });
  clerestoryMonitor(body, roof, -0.92, baseY + 10.52, -1.70, 2.55, 0.74, 1.02, 0, {
    wallColor: PALETTE.plasterCream,
    roofH: 0.54,
    brassFinials: true,
  });

  // Grand stone showroom colonnade + double wrap-around carved cedar balconies
  for (const cx of [-3.10, -2.01, -0.92, 0.17, 1.26]) {
    classicalColumn(body, cx, baseY, 0.10, 0.11, 1.82);
  }
  body.box(4.76, 0.20, 0.56, PALETTE.stoneLight, -0.92, baseY + 1.82, -0.02);
  timberBalcony(body, -0.92, baseY + 4.28, -0.175, 4.48, 0.72, "+z", { railColor: PALETTE.brass });
  timberBalcony(body, -0.92, baseY + 7.48, -0.53, 3.58, 0.58, "+z", { railColor: PALETTE.brass });
  for (const wx of [-2.35, -0.92, 0.52]) {
    framedWindow(body, wx, baseY + 2.52, -0.175, 0.54, 0.62, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 4.92, -0.175, 0.54, 0.62, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
    framedWindow(body, wx, baseY + 4.92, -3.225, 0.56, 0.62, "-z", { shutters: true });
  }

  // Front-left 4.5-story cross-gable shipwright hoist wing
  timberFramedBox(body, 2.55, 5.85, 3.08, -2.42, baseY, 1.32, {
    wallColor: PALETTE.plasterWarm,
    lowerStoneH: 1.60,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 3.72,
    quoins: true,
  });
  overhangingGableRoof(body, roof, 3.08, baseY + 5.85, 2.55, 1.32, -2.42, 1.32, Math.PI * 0.5, {
    wallColor: PALETTE.plasterWarm,
    eaveOver: 0.28,
    gableOver: 0.20,
  });
  body.box(0.16, 0.16, 0.90, PALETTE.timberDark, -2.42, baseY + 6.32, 3.12);
  timberBalcony(body, -1.145, baseY + 3.75, 1.32, 2.45, 0.62, "+x", { railColor: PALETTE.brass });
  archedDoorway(body, -2.42, baseY, 2.86, 0.86, 1.36, "+z", { doorColor: ACCENT.bronzeDoor });
  stripedAwning(body, roof, -2.42, baseY + 1.76, 3.30, 2.30, 0.96, baseY, "+z");
  framedWindow(body, -2.42, baseY + 4.25, 2.86, 0.60, 0.62, "+z", { shutters: true });

  // Monumental limestone-and-brass crane tower stepped cleanly forward into the open east lumber yard!
  const craneX = 2.38;
  const craneZ = 0.48;
  const mastTopY = craneMastPedestal(body, craneX, baseY, craneZ, 4.65, 4.45, { pedW: 1.66, brassTrim: true, lapisBand: true });
  const animated = buildJibCraneBoom(1.56, 1.46, 4.05, [craneX, mastTopY, craneZ]);

  furnitureDisplay(body, 0.18, baseY, 2.64);
  lumberStack(body, 2.02, baseY, 2.86, 2.08, 4, 0.04);
  woodenCrate(body, 1.02, baseY, 1.98, 0.58, -0.10);
  cypressTree(body, 3.30, baseY, 2.94, 2.68, true);

  return finalizeClassicBundle("joineryL10", body, roof, { width: 8.2, depth: 8.1, height: 12.9 }, animated);
}

// ============================================================================
// 5. WINERY L4 -> L10 (Vineyard Villas, Arched Cellars, Vine Pergolas & Alembics)
// ============================================================================

function buildWineryL4(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(6.85, 6.55, 0.36, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.36;

  // Two-story sunlit Mediterranean stone vineyard villa
  timberFramedBox(body, 3.55, 2.85, 2.65, -0.18, baseY, -1.38, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.25,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 1.38,
    quoins: true,
  });
  hippedRoofWithEaves(body, roof, 3.55, baseY + 2.85, 2.65, 1.32, -0.18, -1.38, {
    ridgeW: 1.65,
    ridgeD: 0.36,
    overhang: 0.40,
  });
  archedDoorway(body, -0.18, baseY, -0.055, 0.86, 1.22, "+z", { doorColor: ACCENT.bronzeDoor });
  for (const wx of [-1.05, 0.68]) {
    framedWindow(body, wx, baseY + 1.75, -0.055, 0.48, 0.52, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 1.75, -2.705, 0.48, 0.52, "-z", { shutters: true });
  }
  stripedAwning(body, roof, -0.18, baseY + 1.44, 0.48, 2.35, 0.94, baseY, "+z");

  // Taller square stone aging cellar tower on rear-left
  const tx = -2.35;
  const tz = -1.82;
  timberFramedBox(body, 1.68, 4.75, 1.68, tx, baseY, tz, {
    wallColor: PALETTE.stoneLight,
    lowerStoneH: 2.15,
    lowerColor: PALETTE.stoneMid,
    midBeamY: 3.35,
    quoins: true,
  });
  framedWindow(body, tx, baseY + 3.72, tz + 0.84, 0.48, 0.56, "+z");
  framedWindow(body, tx - 0.84, baseY + 3.72, tz, 0.48, 0.56, "-x");
  framedWindow(body, tx, baseY + 3.72, tz - 0.84, 0.48, 0.56, "-z");
  hippedRoofWithEaves(body, roof, 1.68, baseY + 4.75, 1.68, 1.18, tx, tz, {
    ridgeW: 0.18,
    ridgeD: 0.18,
    overhang: 0.38,
  });
  body.cyl(0.035, 0.05, 0.34, 6, PALETTE.brass, tx, baseY + 5.95, tz);
  octa(body, 0.11, PALETTE.brass, tx, baseY + 6.32, tz, 0.9, 1.35, 0.9);

  // Twin lush grapevine pergolas on eastern vineyard terrace
  vineArbor(body, 2.32, baseY, -1.35, 1.78, 2.55, 1.92, 6);
  vineArbor(body, 2.32, baseY, 1.38, 1.78, 2.35, 1.68, 6);

  // Courtyard wooden screw-press, twin barrel racks & harvest amphorae
  wineScrewPress(body, -2.18, baseY, 0.82);
  barrelRack(body, -0.20, baseY, 2.15, 0);
  barrelRack(body, -1.95, baseY, 2.18, 0);
  terracottaPot(body, 0.82, baseY, 2.68, 1.05);
  cypressTree(body, 1.25, baseY, 2.75, 1.95, true);

  return finalizeClassicBundle("wineryL4", body, roof, { width: 7.4, depth: 7.2, height: 6.8 });
}

function buildWineryL5(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(7.15, 6.85, 0.38, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.38;

  // 2.5-story L-shaped Mediterranean stone vineyard villa & arched cellar loggia
  timberFramedBox(body, 3.85, 3.45, 2.75, -0.15, baseY, -1.48, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.42,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 1.75,
    quoins: true,
  });
  hippedRoofWithEaves(body, roof, 3.85, baseY + 3.45, 2.75, 1.38, -0.15, -1.48, {
    ridgeW: 1.95,
    ridgeD: 0.38,
    overhang: 0.42,
  });
  // Stone cellar loggia colonnade fronting the villa
  for (const cx of [-1.45, -0.58, 0.28, 1.15]) {
    classicalColumn(body, cx, baseY, 0.25, 0.095, 1.48);
  }
  body.box(3.05, 0.16, 0.56, PALETTE.stoneLight, -0.15, baseY + 1.48, 0.12);
  archedDoorway(body, -0.15, baseY, -0.105, 0.88, 1.26, "+z", { doorColor: ACCENT.bronzeDoor, step: false });
  for (const wx of [-1.18, -0.15, 0.88]) {
    framedWindow(body, wx, baseY + 2.22, -0.105, 0.48, 0.54, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 2.22, -2.855, 0.48, 0.54, "-z", { shutters: true });
  }
  // Upper terrace grapevine pergola atop front cellar roof!
  timberBalcony(body, -0.15, baseY + 1.64, -0.105, 3.05, 0.72, "+z");

  // Taller stone belvedere aging tower on rear-left
  const tx = -2.48;
  const tz = -1.92;
  timberFramedBox(body, 1.75, 5.45, 1.75, tx, baseY, tz, {
    wallColor: PALETTE.stoneLight,
    lowerStoneH: 2.45,
    lowerColor: PALETTE.stoneMid,
    midBeamY: 3.95,
    quoins: true,
  });
  framedWindow(body, tx, baseY + 4.35, tz + 0.875, 0.50, 0.58, "+z");
  framedWindow(body, tx - 0.875, baseY + 4.35, tz, 0.50, 0.58, "-x");
  framedWindow(body, tx, baseY + 4.35, tz - 0.875, 0.50, 0.58, "-z");
  hippedRoofWithEaves(body, roof, 1.75, baseY + 5.45, 1.75, 1.24, tx, tz, {
    ridgeW: 0.20,
    ridgeD: 0.20,
    overhang: 0.40,
  });
  body.cyl(0.035, 0.05, 0.36, 6, PALETTE.brass, tx, baseY + 6.72, tz);
  octa(body, 0.12, PALETTE.brass, tx, baseY + 7.12, tz, 0.9, 1.35, 0.9);

  // Eastern terraced vine trellises + stone cellar porch on front-right
  vineArbor(body, 2.45, baseY, -1.42, 1.82, 2.65, 1.98, 6);
  vineArbor(body, 2.45, baseY, 1.48, 1.82, 2.45, 1.72, 6);

  // Courtyard screw-press, triple oak barrel racks & stepped stone courtyard wall
  wineScrewPress(body, -2.28, baseY, 0.86);
  barrelRack(body, -0.18, baseY, 2.15, 0);
  barrelRack(body, -2.02, baseY, 2.24, 0);
  steppedParapet(body, -1.08, baseY, 3.05, 2.45, 0.22, "x", PALETTE.plasterWarm, PALETTE.stoneLight);
  terracottaPot(body, 0.92, baseY, 2.75, 1.08);
  cypressTree(body, 1.38, baseY, 2.82, 2.15, true);

  return finalizeClassicBundle("wineryL5", body, roof, { width: 7.6, depth: 7.4, height: 7.6 });
}

function buildWineryL6(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(7.45, 7.15, 0.40, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.40;

  // 3-story Grand Vintners' Cloister Estate with vaulted stone terrace & elevated rooftop vine arbor!
  timberFramedBox(body, 4.15, 4.15, 2.85, -0.12, baseY, -1.55, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.55,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 2.68,
    quoins: true,
  });
  hippedRoofWithEaves(body, roof, 4.15, baseY + 4.15, 2.85, 1.42, -0.12, -1.55, {
    ridgeW: 2.15,
    ridgeD: 0.42,
    overhang: 0.42,
  });
  for (const cx of [-1.62, -0.62, 0.38, 1.38]) {
    classicalColumn(body, cx, baseY, 0.28, 0.10, 1.55);
  }
  body.box(3.45, 0.18, 0.62, PALETTE.stoneLight, -0.12, baseY + 1.55, 0.12);
  archedDoorway(body, -0.12, baseY, -0.125, 0.90, 1.28, "+z", { doorColor: ACCENT.bronzeDoor, step: false });
  for (const wx of [-1.28, -0.12, 1.04]) {
    framedWindow(body, wx, baseY + 1.98, -0.125, 0.48, 0.54, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 3.12, -0.125, 0.48, 0.54, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
    framedWindow(body, wx, baseY + 3.12, -2.975, 0.50, 0.54, "-z", { shutters: true });
  }
  stripedAwning(body, roof, -0.12, baseY + 1.52, 0.78, 2.55, 0.94, baseY, "+z");

  // Elevated stone cellar terrace wing on +X carrying a 2nd-story rooftop grapevine pergola!
  timberFramedBox(body, 2.05, 1.95, 2.85, 2.48, baseY, -1.25, {
    wallColor: PALETTE.stoneLight,
    lowerStoneH: 0.98,
    lowerColor: PALETTE.stoneMid,
    quoins: true,
  });
  archedDoorway(body, 2.48, baseY, 0.175, 0.72, 1.08, "+z");
  vineArbor(body, 2.48, baseY + 1.95, -1.25, 1.85, 2.55, 1.58, 6);
  // Ground vineyard trellis right in front of the terrace
  vineArbor(body, 2.48, baseY, 1.68, 1.85, 2.35, 1.72, 6);

  // Tall quoined stone belvedere aging tower on rear-left
  const tx = -2.58;
  const tz = -2.02;
  timberFramedBox(body, 1.82, 6.25, 1.82, tx, baseY, tz, {
    wallColor: PALETTE.stoneLight,
    lowerStoneH: 2.75,
    lowerColor: PALETTE.stoneMid,
    midBeamY: 4.55,
    quoins: true,
  });
  framedWindow(body, tx, baseY + 4.98, tz + 0.91, 0.52, 0.60, "+z");
  framedWindow(body, tx - 0.91, baseY + 4.98, tz, 0.52, 0.60, "-x");
  framedWindow(body, tx, baseY + 4.98, tz - 0.91, 0.52, 0.60, "-z");
  hippedRoofWithEaves(body, roof, 1.82, baseY + 6.25, 1.82, 1.28, tx, tz, {
    ridgeW: 0.22,
    ridgeD: 0.22,
    overhang: 0.42,
  });
  body.cyl(0.04, 0.055, 0.38, 6, PALETTE.brass, tx, baseY + 7.56, tz);
  octa(body, 0.12, PALETTE.brass, tx, baseY + 7.98, tz, 0.9, 1.35, 0.9);

  // Courtyard screw-press, triple oak barrel racks & cypresses
  wineScrewPress(body, -2.38, baseY, 0.95);
  barrelRack(body, -0.22, baseY, 2.28, 0);
  barrelRack(body, -2.08, baseY, 2.35, 0);
  cypressTree(body, 1.15, baseY, 2.85, 2.25, true);
  cypressTree(body, -3.12, baseY, 2.65, 2.10, true);

  return finalizeClassicBundle("wineryL6", body, roof, { width: 7.8, depth: 7.6, height: 8.5 });
}

function buildWineryL7(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(7.60, 7.35, 0.42, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.42;

  // 3.5-story Master Cooperage & Copper Alembic Vineyard Villa
  timberFramedBox(body, 4.25, 4.95, 2.95, -0.10, baseY, -1.58, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.65,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 3.18,
    quoins: true,
  });
  hippedRoofWithEaves(body, roof, 4.25, baseY + 4.95, 2.95, 1.48, -0.10, -1.58, {
    ridgeW: 2.25,
    ridgeD: 0.44,
    overhang: 0.44,
  });
  for (const cx of [-1.65, -0.62, 0.42, 1.45]) {
    classicalColumn(body, cx, baseY, 0.34, 0.10, 1.62);
  }
  body.box(3.55, 0.18, 0.64, PALETTE.stoneLight, -0.10, baseY + 1.62, 0.16);
  archedDoorway(body, -0.10, baseY, -0.105, 0.92, 1.32, "+z", { doorColor: ACCENT.bronzeDoor, step: false });
  timberBalcony(body, -0.10, baseY + 3.22, -0.105, 3.45, 0.64, "+z");
  for (const wx of [-1.32, -0.10, 1.12]) {
    framedWindow(body, wx, baseY + 2.15, -0.105, 0.50, 0.58, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 3.72, -0.105, 0.50, 0.58, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
    framedWindow(body, wx, baseY + 3.72, -3.055, 0.52, 0.58, "-z", { shutters: true });
  }

  // Elevated stone cellar terrace carrying terraced vine pergola + ground vine arbor on +X
  timberFramedBox(body, 2.12, 2.18, 2.95, 2.55, baseY, -1.25, {
    wallColor: PALETTE.stoneLight,
    lowerStoneH: 1.08,
    lowerColor: PALETTE.stoneMid,
    quoins: true,
  });
  archedDoorway(body, 2.55, baseY, 0.225, 0.74, 1.12, "+z");
  vineArbor(body, 2.55, baseY + 2.18, -1.25, 1.92, 2.65, 1.62, 6);
  vineArbor(body, 2.55, baseY, 1.82, 1.92, 2.25, 1.72, 6);

  // Tall stone cellar campanile tower stepped cleanly proud of rear-left villa seam (zero Z-fighting)
  const tx = -2.74;
  const tz = -2.28;
  timberFramedBox(body, 1.86, 7.15, 1.86, tx, baseY, tz, {
    wallColor: PALETTE.stoneLight,
    lowerStoneH: 3.15,
    lowerColor: PALETTE.stoneMid,
    midBeamY: 5.25,
    quoins: true,
  });
  body.box(2.06, 0.14, 2.06, PALETTE.stoneLight, tx, baseY + 5.20, tz);
  framedWindow(body, tx, baseY + 5.75, tz + 0.93, 0.54, 0.62, "+z");
  framedWindow(body, tx - 0.93, baseY + 5.75, tz, 0.54, 0.62, "-x");
  framedWindow(body, tx, baseY + 5.75, tz - 0.93, 0.54, 0.62, "-z");
  hippedRoofWithEaves(body, roof, 1.86, baseY + 7.15, 1.86, 1.32, tx, tz, {
    ridgeW: 0.22,
    ridgeD: 0.22,
    overhang: 0.42,
    ridgeColor: PALETTE.brass,
  });
  body.cyl(0.04, 0.055, 0.42, 6, PALETTE.brass, tx, baseY + 8.50, tz);
  octa(body, 0.13, PALETTE.brass, tx, baseY + 8.96, tz, 0.9, 1.35, 0.9);

  // Tasteful sunlit courtyard BURNISHED COPPER ALEMBIC PAVILION (L7 signature craft addition!)
  copperAlembicPavilion(body, roof, -0.05, baseY, 1.95, false);

  // Courtyard screw-press, stacked oak cask rack & cypresses
  wineScrewPress(body, -2.42, baseY, 0.96);
  barrelRack(body, -2.18, baseY, 2.48, 0);
  cypressTree(body, 1.25, baseY, 2.92, 2.35, true);
  cypressTree(body, -3.18, baseY, 2.75, 2.25, true);

  return finalizeClassicBundle("wineryL7", body, roof, { width: 8.0, depth: 7.8, height: 9.5 });
}

function buildWineryL8(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(7.72, 7.45, 0.44, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.44;

  // 4-story Noble Vintners' Vineyard Palazzo with arched colonnade & stepped upper loggia
  timberFramedBox(body, 4.35, 5.65, 3.00, -0.08, baseY, -1.62, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.72,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 3.58,
    quoins: true,
  });
  body.box(4.44, 0.08, 3.08, PALETTE.stoneLight, -0.08, baseY + 5.18, -1.62);
  body.box(4.42, 0.22, 3.06, SUMER.lapisGlaze, -0.08, baseY + 5.26, -1.62);
  hippedRoofWithEaves(body, roof, 4.35, baseY + 5.65, 3.00, 1.52, -0.08, -1.62, {
    ridgeW: 2.35,
    ridgeD: 0.46,
    overhang: 0.44,
    ridgeColor: PALETTE.brass,
  });
  // Sunlit rooftop belvedere cupola over the main winery hall
  clerestoryMonitor(body, roof, -0.08, baseY + 7.04, -1.62, 2.05, 0.68, 0.96, 0, {
    wallColor: PALETTE.plasterWarm,
    roofH: 0.48,
    brassFinials: true,
  });

  for (const cx of [-1.68, -0.62, 0.44, 1.50]) {
    classicalColumn(body, cx, baseY, 0.36, 0.105, 1.72);
  }
  body.box(3.65, 0.18, 0.66, PALETTE.stoneLight, -0.08, baseY + 1.72, 0.18);
  archedDoorway(body, -0.08, baseY, -0.12, 0.94, 1.36, "+z", { doorColor: ACCENT.bronzeDoor, step: false });
  timberBalcony(body, -0.08, baseY + 3.62, -0.12, 3.55, 0.66, "+z");
  for (const wx of [-1.35, -0.08, 1.18]) {
    framedWindow(body, wx, baseY + 2.28, -0.12, 0.50, 0.60, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 4.18, -0.12, 0.50, 0.60, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
    framedWindow(body, wx, baseY + 4.18, -3.12, 0.52, 0.60, "-z", { shutters: true });
  }

  // Two-tier cascading grapevine pergola terraces on +X!
  timberFramedBox(body, 2.15, 2.65, 2.98, 2.62, baseY, -1.25, {
    wallColor: PALETTE.stoneLight,
    lowerStoneH: 1.25,
    lowerColor: PALETTE.stoneMid,
    quoins: true,
  });
  archedDoorway(body, 2.62, baseY, 0.24, 0.76, 1.15, "+z");
  vineArbor(body, 2.62, baseY + 2.65, -1.25, 1.95, 2.68, 1.66, 6);
  vineArbor(body, 2.62, baseY, 1.88, 1.95, 2.30, 1.76, 6);

  // Tall quoined stone aging campanile stepped proud on rear-left with crisp belfry cornice collar
  const tx = -2.76;
  const tz = -2.32;
  timberFramedBox(body, 1.88, 7.95, 1.88, tx, baseY, tz, {
    wallColor: PALETTE.stoneLight,
    lowerStoneH: 3.45,
    lowerColor: PALETTE.stoneMid,
    midBeamY: 5.85,
    quoins: true,
  });
  body.box(2.12, 0.14, 2.12, PALETTE.stoneLight, tx, baseY + 6.12, tz);
  body.box(2.04, 0.08, 2.04, PALETTE.timberDark, tx, baseY + 6.04, tz);
  // Open belvedere arches at top story
  body.box(1.10, 1.15, 1.92, PALETTE.windowDark, tx, baseY + 6.38, tz);
  body.box(1.92, 1.15, 1.10, PALETTE.windowDark, tx, baseY + 6.38, tz);
  hippedRoofWithEaves(body, roof, 1.88, baseY + 7.95, 1.88, 1.38, tx, tz, {
    ridgeW: 0.24,
    ridgeD: 0.24,
    overhang: 0.44,
    ridgeColor: PALETTE.brass,
  });
  body.cyl(0.04, 0.055, 0.46, 6, PALETTE.brass, tx, baseY + 9.36, tz);
  octa(body, 0.14, PALETTE.brass, tx, baseY + 9.86, tz, 0.9, 1.35, 0.9);

  // Burnished copper alembic courtyard pavilion + screw-press + oak barrel racks + cypresses
  copperAlembicPavilion(body, roof, -0.02, baseY, 2.02, false);
  wineScrewPress(body, -2.48, baseY, 1.02);
  barrelRack(body, -2.22, baseY, 2.55, 0);
  cypressTree(body, 1.28, baseY, 2.98, 2.48, true);
  cypressTree(body, -3.22, baseY, 2.82, 2.35, true);

  return finalizeClassicBundle("wineryL8", body, roof, { width: 8.0, depth: 7.9, height: 10.4 });
}

function buildWineryL9(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(7.80, 7.55, 0.46, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.46;

  // 4.5-story Imperial Hanging-Vineyard Villa with refined lapis frieze & stepped rooftop pergola
  timberFramedBox(body, 4.45, 6.45, 3.05, -0.08, baseY, -1.64, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.82,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 4.08,
    quoins: true,
  });
  body.box(4.54, 0.08, 3.14, PALETTE.stoneLight, -0.08, baseY + 5.96, -1.64);
  body.box(4.52, 0.24, 3.12, SUMER.lapisDeep, -0.08, baseY + 6.04, -1.64);
  body.box(4.60, 0.10, 3.20, PALETTE.brass, -0.08, baseY + 6.28, -1.64);
  hippedRoofWithEaves(body, roof, 4.45, baseY + 6.45, 3.05, 1.58, -0.08, -1.64, {
    ridgeW: 2.45,
    ridgeD: 0.48,
    overhang: 0.46,
    ridgeColor: PALETTE.brass,
  });
  clerestoryMonitor(body, roof, -0.08, baseY + 7.90, -1.64, 2.15, 0.76, 1.02, 0, {
    wallColor: PALETTE.plasterCream,
    roofH: 0.54,
    brassFinials: true,
  });

  // Ground stone cellar arcade + double balconies + shuttered windows
  for (const cx of [-1.72, -0.64, 0.44, 1.52]) {
    classicalColumn(body, cx, baseY, 0.38, 0.105, 1.82);
  }
  body.box(3.74, 0.20, 0.68, PALETTE.stoneLight, -0.08, baseY + 1.82, 0.20);
  archedDoorway(body, -0.08, baseY, -0.115, 0.96, 1.40, "+z", { doorColor: ACCENT.bronzeDoor, step: false });
  timberBalcony(body, -0.08, baseY + 4.12, -0.115, 3.65, 0.68, "+z", { railColor: PALETTE.brass });
  for (const wx of [-1.38, -0.08, 1.22]) {
    framedWindow(body, wx, baseY + 2.48, -0.115, 0.52, 0.62, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 4.72, -0.115, 0.52, 0.62, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
    framedWindow(body, wx, baseY + 4.72, -3.165, 0.54, 0.62, "-z", { shutters: true });
  }

  // Stepped 2-tier eastern hanging-vineyard pavilion with vine arbors on both levels
  timberFramedBox(body, 2.20, 3.25, 3.02, 2.66, baseY, -1.25, {
    wallColor: PALETTE.stoneLight,
    lowerStoneH: 1.45,
    lowerColor: PALETTE.stoneMid,
    quoins: true,
  });
  archedDoorway(body, 2.66, baseY, 0.26, 0.78, 1.18, "+z");
  framedWindow(body, 2.66, baseY + 1.98, 0.26, 0.52, 0.54, "+z", { shutters: true });
  vineArbor(body, 2.66, baseY + 3.25, -1.25, 1.98, 2.72, 1.72, 6);
  vineArbor(body, 2.66, baseY, 1.92, 1.98, 2.34, 1.82, 6);

  // Towering quoined stone aging campanile stepped cleanly proud with dressed-stone belfry cornice collar
  const tx = -2.78;
  const tz = -2.36;
  timberFramedBox(body, 1.90, 8.85, 1.90, tx, baseY, tz, {
    wallColor: PALETTE.stoneLight,
    lowerStoneH: 3.85,
    lowerColor: PALETTE.stoneMid,
    midBeamY: 6.45,
    quoins: true,
  });
  body.box(1.98, 0.24, 1.98, SUMER.lapisGlaze, tx, baseY + 6.46, tz);
  body.box(2.14, 0.14, 2.14, PALETTE.stoneLight, tx, baseY + 6.72, tz);
  body.box(2.06, 0.08, 2.06, PALETTE.timberDark, tx, baseY + 6.38, tz);
  body.box(1.14, 1.25, 1.94, PALETTE.windowDark, tx, baseY + 7.12, tz);
  body.box(1.94, 1.25, 1.14, PALETTE.windowDark, tx, baseY + 7.12, tz);
  hippedRoofWithEaves(body, roof, 1.90, baseY + 8.85, 1.90, 1.44, tx, tz, {
    ridgeW: 0.24,
    ridgeD: 0.24,
    overhang: 0.46,
    ridgeColor: PALETTE.brass,
  });
  body.cyl(0.04, 0.06, 0.52, 6, PALETTE.brass, tx, baseY + 10.32, tz);
  octa(body, 0.14, PALETTE.brass, tx, baseY + 10.88, tz, 0.9, 1.35, 0.9);

  // Courtyard twin-still burnished copper alembic pavilion + screw-press + oak casks + cypresses
  copperAlembicPavilion(body, roof, 0.15, baseY, 2.12, true);
  wineScrewPress(body, -2.52, baseY, 1.05);
  barrelRack(body, -2.26, baseY, 2.62, 0);
  cypressTree(body, -3.26, baseY, 2.88, 2.55, true);
  terracottaPot(body, 1.52, baseY, 3.05, 1.18);

  return finalizeClassicBundle("wineryL9", body, roof, { width: 8.1, depth: 8.0, height: 11.4 });
}

function buildWineryL10(): AssetBundle {
  const body = new MeshComposer();
  const roof = new MeshComposer();

  body.plinth(7.88, 7.65, 0.48, PALETTE.stoneMid, 0, 0, 0);
  const baseY = 0.48;

  // Apex 5-story Grand Royal Vineyard Villa & Cellar Palace
  timberFramedBox(body, 4.52, 7.25, 3.10, -0.06, baseY, -1.66, {
    wallColor: PALETTE.plasterCream,
    lowerStoneH: 1.92,
    lowerColor: PALETTE.stoneLight,
    midBeamY: 4.55,
    quoins: true,
  });
  body.box(4.60, 0.08, 3.18, PALETTE.stoneLight, -0.06, baseY + 6.72, -1.66);
  body.box(4.58, 0.26, 3.16, SUMER.lapisDeep, -0.06, baseY + 6.80, -1.66);
  body.box(4.66, 0.11, 3.24, PALETTE.brass, -0.06, baseY + 7.06, -1.66);
  hippedRoofWithEaves(body, roof, 4.52, baseY + 7.25, 3.10, 1.66, -0.06, -1.66, {
    ridgeW: 2.55,
    ridgeD: 0.50,
    overhang: 0.48,
    corniceColor: PALETTE.stoneLight,
    ridgeColor: PALETTE.brass,
  });
  // Sunlit copper-capped vineyard belvedere cupola atop the main palazzo
  body.cyl(0.68, 0.74, 0.92, 8, PALETTE.plasterCream, -0.06, baseY + 8.84, -1.66, 0, Math.PI / 8);
  body.cyl(0.72, 0.72, 0.48, 8, PALETTE.windowDark, -0.06, baseY + 9.04, -1.66, 0, Math.PI / 8);
  body.dome(0.74, 8, SUMER.copperRiveted, -0.06, baseY + 9.75, -1.66, 0.92);
  body.cyl(0.04, 0.06, 0.56, 6, PALETTE.brass, -0.06, baseY + 10.40, -1.66);
  octa(body, 0.14, PALETTE.brass, -0.06, baseY + 10.98, -1.66, 0.9, 1.35, 0.9);

  // Ground dressed-limestone cellar colonnade + upper brass-trimmed balcony + shuttered windows
  for (const cx of [-1.75, -0.65, 0.46, 1.56]) {
    classicalColumn(body, cx, baseY, 0.42, 0.11, 1.92);
  }
  body.box(3.82, 0.20, 0.70, PALETTE.stoneLight, -0.06, baseY + 1.92, 0.22);
  archedDoorway(body, -0.06, baseY, -0.11, 0.98, 1.44, "+z", { doorColor: ACCENT.bronzeDoor, step: false });
  timberBalcony(body, -0.06, baseY + 4.58, -0.11, 3.75, 0.70, "+z", { railColor: PALETTE.brass });
  for (const wx of [-1.42, -0.06, 1.28]) {
    framedWindow(body, wx, baseY + 2.72, -0.11, 0.54, 0.64, "+z", { shutters: true, shutterColor: ACCENT.shutterGreen });
    framedWindow(body, wx, baseY + 5.25, -0.11, 0.54, 0.64, "+z", { shutters: true, shutterColor: ACCENT.shutterBlue });
    framedWindow(body, wx, baseY + 5.25, -3.21, 0.56, 0.64, "-z", { shutters: true });
  }

  // Two-tier cascading hanging-vineyard estate wing on +X
  timberFramedBox(body, 2.24, 3.85, 3.05, 2.68, baseY, -1.25, {
    wallColor: PALETTE.stoneLight,
    lowerStoneH: 1.65,
    lowerColor: PALETTE.stoneMid,
    midBeamY: 2.05,
    quoins: true,
  });
  archedDoorway(body, 2.68, baseY, 0.275, 0.80, 1.22, "+z");
  framedWindow(body, 2.68, baseY + 2.45, 0.275, 0.54, 0.58, "+z", { shutters: true });
  vineArbor(body, 2.68, baseY + 3.85, -1.25, 2.02, 2.76, 1.76, 6);
  vineArbor(body, 2.68, baseY, 1.95, 2.02, 2.38, 1.86, 6);

  // Towering quoined stone aging campanile stepped cleanly proud with arched belfry, cornice collar & gilded spire
  const tx = -2.80;
  const tz = -2.38;
  timberFramedBox(body, 1.94, 9.75, 1.94, tx, baseY, tz, {
    wallColor: PALETTE.stoneLight,
    lowerStoneH: 4.15,
    lowerColor: PALETTE.stoneMid,
    midBeamY: 7.15,
    quoins: true,
  });
  body.box(2.02, 0.26, 2.02, SUMER.lapisDeep, tx, baseY + 7.12, tz);
  body.box(2.18, 0.15, 2.18, PALETTE.stoneLight, tx, baseY + 7.40, tz);
  body.box(2.10, 0.08, 2.10, PALETTE.brass, tx, baseY + 7.55, tz);
  body.box(1.16, 1.38, 1.98, PALETTE.windowDark, tx, baseY + 7.85, tz);
  body.box(1.98, 1.38, 1.16, PALETTE.windowDark, tx, baseY + 7.85, tz);
  hippedRoofWithEaves(body, roof, 1.94, baseY + 9.75, 1.94, 1.50, tx, tz, {
    ridgeW: 0.26,
    ridgeD: 0.26,
    overhang: 0.48,
    corniceColor: PALETTE.stoneLight,
    ridgeColor: PALETTE.brass,
  });
  body.cyl(0.045, 0.065, 0.58, 6, PALETTE.brass, tx, baseY + 11.28, tz);
  octa(body, 0.15, PALETTE.brass, tx, baseY + 11.90, tz, 0.9, 1.35, 0.9);

  // Twin-still burnished copper alembic courtyard pavilion + screw-press + oak casks + cypresses + amphorae
  copperAlembicPavilion(body, roof, 0.18, baseY, 2.18, true);
  wineScrewPress(body, -2.54, baseY, 1.08);
  barrelRack(body, -2.28, baseY, 2.66, 0);
  cypressTree(body, -3.28, baseY, 2.94, 2.68, true);
  terracottaPot(body, 1.54, baseY, 3.10, 1.24);
  cedarPergola(body, -1.45, baseY, 2.92, 1.10, 0.92, 1.38, true);

  return finalizeClassicBundle("wineryL10", body, roof, { width: 8.2, depth: 8.1, height: 12.7 });
}

// ============================================================================
// Public Export
// ============================================================================

export const CLASSIC_WORKSHOP_TIER_BUILDERS: Record<ClassicWorkshopTierKey, () => AssetBundle> = {
  bakeryL4: buildBakeryL4,
  bakeryL5: buildBakeryL5,
  bakeryL6: buildBakeryL6,
  bakeryL7: buildBakeryL7,
  bakeryL8: buildBakeryL8,
  bakeryL9: buildBakeryL9,
  bakeryL10: buildBakeryL10,

  weaveryL4: buildWeaveryL4,
  weaveryL5: buildWeaveryL5,
  weaveryL6: buildWeaveryL6,
  weaveryL7: buildWeaveryL7,
  weaveryL8: buildWeaveryL8,
  weaveryL9: buildWeaveryL9,
  weaveryL10: buildWeaveryL10,

  kilnL4: buildKilnL4,
  kilnL5: buildKilnL5,
  kilnL6: buildKilnL6,
  kilnL7: buildKilnL7,
  kilnL8: buildKilnL8,
  kilnL9: buildKilnL9,
  kilnL10: buildKilnL10,

  joineryL4: buildJoineryL4,
  joineryL5: buildJoineryL5,
  joineryL6: buildJoineryL6,
  joineryL7: buildJoineryL7,
  joineryL8: buildJoineryL8,
  joineryL9: buildJoineryL9,
  joineryL10: buildJoineryL10,

  wineryL4: buildWineryL4,
  wineryL5: buildWineryL5,
  wineryL6: buildWineryL6,
  wineryL7: buildWineryL7,
  wineryL8: buildWineryL8,
  wineryL9: buildWineryL9,
  wineryL10: buildWineryL10,
};

export function buildClassicWorkshopTiers(): Record<ClassicWorkshopTierKey, AssetBundle> {
  return {
    bakeryL4: buildBakeryL4(),
    bakeryL5: buildBakeryL5(),
    bakeryL6: buildBakeryL6(),
    bakeryL7: buildBakeryL7(),
    bakeryL8: buildBakeryL8(),
    bakeryL9: buildBakeryL9(),
    bakeryL10: buildBakeryL10(),

    weaveryL4: buildWeaveryL4(),
    weaveryL5: buildWeaveryL5(),
    weaveryL6: buildWeaveryL6(),
    weaveryL7: buildWeaveryL7(),
    weaveryL8: buildWeaveryL8(),
    weaveryL9: buildWeaveryL9(),
    weaveryL10: buildWeaveryL10(),

    kilnL4: buildKilnL4(),
    kilnL5: buildKilnL5(),
    kilnL6: buildKilnL6(),
    kilnL7: buildKilnL7(),
    kilnL8: buildKilnL8(),
    kilnL9: buildKilnL9(),
    kilnL10: buildKilnL10(),

    joineryL4: buildJoineryL4(),
    joineryL5: buildJoineryL5(),
    joineryL6: buildJoineryL6(),
    joineryL7: buildJoineryL7(),
    joineryL8: buildJoineryL8(),
    joineryL9: buildJoineryL9(),
    joineryL10: buildJoineryL10(),

    wineryL4: buildWineryL4(),
    wineryL5: buildWineryL5(),
    wineryL6: buildWineryL6(),
    wineryL7: buildWineryL7(),
    wineryL8: buildWineryL8(),
    wineryL9: buildWineryL9(),
    wineryL10: buildWineryL10(),
  };
}
