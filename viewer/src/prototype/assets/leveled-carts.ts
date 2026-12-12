import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
} from "three";
import { CART_LEVEL_MILESTONES, MAX_CART_LEVEL } from "../types";
import { MeshComposer, PALETTE } from "./builder";

/**
 * Project Eridu — Sumer-Steampunk 10-Level Evolving Cart Fleet (`L1 → L10`)
 *
 * Tactile alternate-modern Mesopotamian craft progression (NO neon cyberpunk):
 *   L1: Timber Handcart (2-wheel barrow, pushing shafts, raw sacks)
 *   L2: Oxen Plank Cart (heavy cedar bed, oxen yoke, tall iron-banded spoked wheels)
 *   L3: Canvas Merchant Wagon (4-wheel arched ribbed linen canopy + hanging brass oil lantern)
 *   L4: Painted Guild Dray (terracotta/ochre paneled 4-wheel dray + glazed commodity chests + lamps)
 *   L5: Bronze-Banded Freighter (riveted copper corner gussets, brass leaf-springs & geared mid-axle)
 *   L6: Pressurized Boiler Cart (upright riveted copper boiler, brass bands & slender stack)
 *   L7: Sumer Steam-Carriage (horizontal riveted brass boiler, spoked flywheels & dual amber headlamps)
 *   L8: Armored Foundry Traction (basalt-and-brass twin-piston engine, glowing firebox & twin stacks)
 *   L9: Lapis Guild Rail-Coach (glazed cobalt-lapis coach, brass cowcatcher, 6 flanged rail wheels & twin stacks)
 *   L10: Apex Articulated Steam-Tram (dual-bay copper-and-lapis articulated tram, gilded cupola dome, twin stacks & rail lanterns)
 *
 * All meshes face +Z (forward), rest cleanly at `y = 0.000`, maintain `>= 0.03u` physical clearance
 * on every trim/band/lamp (zero Z-fighting), and split cleanly into `body`, `metal`, `cargo`, and `emissive`
 * channels for O(1) instanced rendering in `motion.ts`.
 */

export interface CartWheelAxleSpec {
  readonly z: number;
  readonly halfTrack: number;
  readonly radius: number;
  readonly thick: number;
  readonly isMetal: boolean;
}

export interface LeveledCartAsset {
  readonly level: number;
  readonly name: string;
  readonly propulsion: string;
  /** Primary bodywork: timber, linen canvas, painted guild panels, volcanic basalt & glazed lapis. */
  readonly body: BufferGeometry;
  /** Riveted copper, hammered brass, dark forged iron wheels, boilers, flywheels, pipes & stacks. */
  readonly metal: BufferGeometry;
  /** Neutral-white commodity-tinted cargo bay / freight load (tinted per good via `instanceColor`). */
  readonly cargo: BufferGeometry;
  /** Warm amber oil lanterns, headlamps, glowing firebox grate & clerestory beacons (null on L1-L2). */
  readonly emissive: BufferGeometry | null;
  /** Exhaust stack tips `[x, y, z]` in local cart coordinates for rising steam wisps (L6-L10). */
  readonly steamVents: readonly (readonly [number, number, number])[];
  /** Axle descriptors driving real-time distance-synced spinning spoked wheels in `motion.ts`. */
  readonly wheelAxles: readonly CartWheelAxleSpec[];
  /** Physical local footprint `[width, depth, height]` for grounding & clearance checks. */
  readonly bounds: { readonly width: number; readonly depth: number; readonly height: number };
  /** True for steam-propelled vehicles (`L6..L10`) — enables piston cadence & steam wisps. */
  readonly isSteam: boolean;
  /** True for rail-bogie coaches & steam-trams (`L9..L10`) — enables smooth rail glide. */
  readonly isRail: boolean;
  /** Soft contact shadow footprint `[width, length]` beneath vehicle. */
  readonly shadowScale: readonly [number, number];
}

export interface LeveledCartSet {
  /** Indexed `0..9` for levels `1..10`. */
  readonly levels: readonly LeveledCartAsset[];
  /** Clamped level lookup (`1..10`). */
  get(level: number): LeveledCartAsset;
  /** Dispose all GPU BufferGeometries cleanly. */
  dispose(): void;
}

/**
 * Warm, authentic Sumerian mineral & botanical cargo pigments for 3D leveled cart crates/sacks/hoppers.
 * Keeps Trade-lens info overlays distinct (`COMMODITY_HEX`) while eliminating fluorescent magenta/cyan
 * crates (`#ff00ff` / `#06b6d4`) in daylight city scenes!
 */
export const SUMERIAN_CARGO_HEX: Readonly<Record<string, number>> = {
  grain: 0xd9a441,
  wheat: 0xd9a441,
  bread: 0xc97b36,
  food: 0xc97b36,
  clay: 0xb67948,
  bricks: 0xb85233,
  brick: 0xb85233,
  stone: 0x9b8f7a,
  timber: 0x7c5332,
  wood: 0x7c5332,
  logs: 0x7c5332,
  flax: 0x7d9256,
  cloth: 0x3b6e84,
  linen: 0x3b6e84,
  wine: 0x8a385c,
  grapes: 0x8a385c,
  furniture: 0x8c6239,
  coin: 0xd4a442,
  silver: 0xb4a892,
  signal: 0x457b9d,
};

/** Resolve an authentic warm Sumerian 3D cart cargo tint hex for any commodity name. */
export function sumerianCargoHexFor(good: string, fallback = 0xc99642): number {
  const key = good.trim().toLowerCase();
  return SUMERIAN_CARGO_HEX[key] ?? fallback;
}

/** Curated warm Mediterranean-Mesopotamian craft vehicle palette (harmonized sunlit masonry, burnished lapis, weathered cedar & hammered bronze). */
const CART_PALETTE = {
  cedarDark: 0x4e3522,
  cedarMid: 0x795434,
  cedarLight: 0xa98055,
  linenCream: 0xefe5d2,
  linenShade: 0xd9cbb2,
  guildTerracotta: 0xa85236,
  guildOchre: 0xc29044,
  basaltDark: 0x3e4047,
  basaltMid: 0x565961,
  travertine: 0xe3d6be,
  travertineTrim: 0xcfbd9f,
  lapisDeep: 0x244a75,
  lapisRich: 0x2e5884,
  lapisBright: 0x3b6994,
  verdigris: 0x4b7c70,
  windowSlate: 0x253240,
  ironDark: 0x474c54,
  gunmetal: 0x595f69,
  copperDeep: 0x8f4c2b,
  copperBright: 0xb36438,
  brassAntique: 0xa47a3a,
  brassBright: 0xc09446,
  goldCupola: 0xcda150,
  amberLamp: 0xe8b962,
  fireboxEmber: 0xd96c28,
  coachWindow: 0xd9a85c,
  driverSkin: 0xc89972,
  driverTunic: 0xe8dcc4,
  driverSash: 0x9c4230,
  driverCap: 0x355375,
} as const;

// ---------------------------------------------------------------- Local Sculpting Helpers (Zero Z-Fighting)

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
  const effSegs = segs >= 12 ? 10 : segs;
  const g = new CylinderGeometry(rTop, rBot, h, effSegs);
  c.addGeometry(g, hex, { x, y, z, rx, ry, rz });
  g.dispose();
}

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

/** Smooth horizontal arched barrel vault (for L3 canvas canopy & L9/L10 coach roofs), running along Z. */
function addArchedCanopy(
  c: MeshComposer,
  halfW: number,
  archH: number,
  lenZ: number,
  wallThick: number,
  segs: number,
  hex: number,
  yBase: number,
  zCenter: number,
): void {
  const z0 = zCenter - lenZ * 0.5;
  const z1 = zCenter + lenZ * 0.5;
  const verts: number[] = [];
  const pushQuad = (
    a: [number, number, number],
    b: [number, number, number],
    d: [number, number, number],
    e: [number, number, number],
  ) => {
    verts.push(a[0], a[1], a[2], b[0], b[1], b[2], d[0], d[1], d[2]);
    verts.push(a[0], a[1], a[2], d[0], d[1], d[2], e[0], e[1], e[2]);
  };

  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI;
    const a1 = ((i + 1) / segs) * Math.PI;
    const ox0 = Math.cos(a0) * halfW;
    const oy0 = yBase + Math.sin(a0) * archH;
    const ox1 = Math.cos(a1) * halfW;
    const oy1 = yBase + Math.sin(a1) * archH;

    const iw = Math.max(0.05, halfW - wallThick);
    const ih = Math.max(0.05, archH - wallThick);
    const ix0 = Math.cos(a0) * iw;
    const iy0 = yBase + Math.sin(a0) * ih;
    const ix1 = Math.cos(a1) * iw;
    const iy1 = yBase + Math.sin(a1) * ih;

    // Outer vaulted skin (+outward)
    pushQuad([ox0, oy0, z1], [ox1, oy1, z1], [ox1, oy1, z0], [ox0, oy0, z0]);
    // Inner vaulted ceiling (-inward)
    pushQuad([ix0, iy0, z0], [ix1, iy1, z0], [ix1, iy1, z1], [ix0, iy0, z1]);
    // Front (+Z) & rear (-Z) arch lip rims
    pushQuad([ox0, oy0, z1], [ix0, iy0, z1], [ix1, iy1, z1], [ox1, oy1, z1]);
    pushQuad([ox1, oy1, z0], [ix1, iy1, z0], [ix0, iy0, z0], [ox0, oy0, z0]);
  }

  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(verts), 3));
  c.addGeometry(g, hex, {}, { bottom: 0.88, top: 1.08, jitter: 0.02 });
  g.dispose();
}

/**
 * Crisp wheel rim & axle assembly grounded strictly at `y = 0` (`cy = r * cos(PI/10)`).
 * Static outer tire, recessed inner wheel web & flanged rail lip live on the cart body;
 * dynamic rotating spokes & proud brass hubcaps are rendered via `motion.ts`'s spinning wheel pool
 * (leaving a clean subtle inner hub boss as fallback at far LOD).
 */
function addWheel(
  metal: MeshComposer,
  body: MeshComposer | null,
  x: number,
  z: number,
  r: number,
  thick: number,
  opts: {
    rimHex?: number;
    spokeHex?: number;
    hubHex?: number;
    spokesInMetal?: boolean;
    flangedRail?: boolean;
  } = {},
): void {
  const rimHex = opts.rimHex ?? CART_PALETTE.ironDark;
  const spokeHex = opts.spokeHex ?? CART_PALETTE.cedarDark;
  const hubHex = opts.hubHex ?? CART_PALETTE.brassAntique;
  const webTarget = opts.spokesInMetal || !body ? metal : body;
  // Exact 10-sided decagon flat bottom contact patch resting at y = 0.000!
  const cy = r * Math.cos(Math.PI / 10);

  // Outer tire rim (10-sided wheel drum)
  addCenteredCyl(metal, r, r, thick, 10, rimHex, x, cy, z, 0, 0, Math.PI / 2);

  // Recessed warm inner felloe/backing ring (inset by `-0.025u` so rotating spokes spin cleanly proud with zero Z-fighting!)
  addCenteredCyl(webTarget, r * 0.78, r * 0.78, Math.max(0.03, thick - 0.035), 10, spokeHex, x, cy, z, 0, 0, Math.PI / 2);

  // Inner rail flange on L9/L10 bogie wheels (offset cleanly inward so zero coplanar clash!)
  if (opts.flangedRail) {
    const inward = x >= 0 ? -1 : 1;
    addCenteredCyl(
      metal,
      r * 1.045,
      r * 1.045,
      0.032,
      10,
      CART_PALETTE.brassAntique,
      x + inward * (thick * 0.5 + 0.02),
      cy,
      z,
      0,
      0,
      Math.PI / 2,
    );
  }

  // Central axle spindle boss (flushed inside the spinning hubcap in `motion.ts`)
  const sideSign = x >= 0 ? 1 : -1;
  addCenteredCyl(
    metal,
    r * 0.22,
    r * 0.24,
    thick + 0.04,
    6,
    hubHex,
    x + sideSign * 0.01,
    cy,
    z,
    0,
    0,
    Math.PI / 2,
  );
}

/** Add a matched pair of left/right wheels plus connecting under-axle rod & register axle metadata for spinning wheels. */
function addAxlePair(
  metal: MeshComposer,
  body: MeshComposer | null,
  halfTrack: number,
  z: number,
  r: number,
  thick: number,
  opts: Parameters<typeof addWheel>[6] = {},
  axlesOut?: CartWheelAxleSpec[],
): void {
  addWheel(metal, body, -halfTrack, z, r, thick, opts);
  addWheel(metal, body, halfTrack, z, r, thick, opts);
  addCenteredCyl(metal, 0.055, 0.055, halfTrack * 1.92, 6, CART_PALETTE.ironDark, 0, r * Math.cos(Math.PI / 10), z, 0, 0, Math.PI / 2);
  if (axlesOut) {
    axlesOut.push({
      z,
      halfTrack,
      radius: r,
      thick,
      isMetal: Boolean(opts.spokesInMetal || !body),
    });
  }
}

/** Sculpted miniature Sumerian/Mediterranean coachman or tram driver silhouette seated in cab (`+Z` facing). */
function addDriverSilhouette(
  body: MeshComposer,
  metal: MeshComposer,
  x: number,
  seatY: number,
  z: number,
  sashHex: number = CART_PALETTE.driverSash,
  scale = 1.0,
): void {
  const s = scale;
  // Tunic torso + guild shoulder mantle/sash
  body.box(0.24 * s, 0.30 * s, 0.16 * s, CART_PALETTE.driverTunic, x, seatY, z);
  body.box(0.27 * s, 0.12 * s, 0.18 * s, sashHex, x, seatY + 0.16 * s, z);
  // Forward forearms holding reins / brass throttle lever
  body.box(0.065 * s, 0.065 * s, 0.18 * s, CART_PALETTE.driverTunic, x - 0.14 * s, seatY + 0.16 * s, z + 0.12 * s);
  body.box(0.065 * s, 0.065 * s, 0.18 * s, CART_PALETTE.driverTunic, x + 0.14 * s, seatY + 0.16 * s, z + 0.12 * s);
  // Head + woven Mediterranean sun-cap / turban
  body.cyl(0.082 * s, 0.088 * s, 0.15 * s, 7, CART_PALETTE.driverSkin, x, seatY + 0.30 * s, z + 0.01 * s);
  body.cyl(0.095 * s, 0.105 * s, 0.075 * s, 7, CART_PALETTE.driverCap, x, seatY + 0.41 * s, z + 0.01 * s);
  // Brass throttle / rein bar
  metal.cyl(0.02 * s, 0.02 * s, 0.24 * s, 5, CART_PALETTE.brassAntique, x + 0.12 * s, seatY + 0.06 * s, z + 0.22 * s);
}

/** Warm Sumer-Steampunk hanging or mounted brass oil lantern (zero Z-fighting!). */
function addBrassLantern(
  metal: MeshComposer,
  emissive: MeshComposer,
  x: number,
  y: number,
  z: number,
  scale = 1.0,
): void {
  const s = scale;
  metal.cyl(0.085 * s, 0.07 * s, 0.055 * s, 6, CART_PALETTE.brassAntique, x, y, z);
  emissive.cyl(0.068 * s, 0.068 * s, 0.11 * s, 6, CART_PALETTE.amberLamp, x, y + 0.055 * s, z);
  metal.cone(0.105 * s, 0.08 * s, 6, CART_PALETTE.brassBright, x, y + 0.165 * s, z);
}

/**
 * Bold forward-facing (`+Z`) riveted brass locomotive headlamp for L6–L10 steam vehicles & rail trams.
 * Flared reflector bezel + proud warm glowing amber lens (`+0.032u` clearance -> zero Z-fighting, readable at street & district zoom!).
 */
function addBrassHeadlamp(
  metal: MeshComposer,
  emissive: MeshComposer,
  x: number,
  y: number,
  z: number,
  scale = 1.0,
): void {
  const s = scale;
  // Bracket stem & cylindrical brass lamp drum
  metal.box(0.085 * s, 0.07 * s, 0.12 * s, CART_PALETTE.brassAntique, x, y - 0.12 * s, z - 0.03 * s);
  addCenteredCyl(metal, 0.115 * s, 0.115 * s, 0.15 * s, 8, CART_PALETTE.brassAntique, x, y, z, Math.PI / 2, 0, 0);
  // Flared forward brass reflector hood
  addCenteredCyl(
    metal,
    0.152 * s,
    0.116 * s,
    0.095 * s,
    8,
    CART_PALETTE.brassBright,
    x,
    y,
    z + 0.095 * s,
    Math.PI / 2,
    0,
    0,
  );
  // Proud warm amber glowing bullseye lens (`+0.035u` proud of bezel mouth -> zero Z-fighting!)
  addCenteredCyl(
    emissive,
    0.114 * s,
    0.122 * s,
    0.055 * s,
    8,
    CART_PALETTE.amberLamp,
    x,
    y,
    z + 0.138 * s,
    Math.PI / 2,
    0,
    0,
  );
  // Top brass lamp vent chimney cap
  metal.cyl(0.042 * s, 0.052 * s, 0.075 * s, 6, CART_PALETTE.brassBright, x, y + 0.105 * s, z);
}

/** Flared riveted steampunk exhaust chimney stack rising from `yBase` to `yBase + h`. */
function addSteamChimney(
  metal: MeshComposer,
  x: number,
  yBase: number,
  z: number,
  h: number,
  r = 0.095,
  pipeHex: number = CART_PALETTE.ironDark,
  collarHex: number = CART_PALETTE.brassBright,
): readonly [number, number, number] {
  // Base flange collar
  metal.cyl(r * 1.38, r * 1.48, 0.08, 8, collarHex, x, yBase, z);
  // Main flue stack
  metal.cyl(r * 0.94, r * 1.06, Math.max(0.18, h - 0.16), 8, pipeHex, x, yBase + 0.08, z);
  // Mid brass reinforcing band
  metal.cyl(r * 1.18, r * 1.18, 0.055, 8, collarHex, x, yBase + h * 0.52, z);
  // Flared brass crown lip at stack top
  metal.cyl(r * 1.42, r * 1.02, 0.11, 8, collarHex, x, yBase + h - 0.11, z);
  return [x, yBase + h + 0.03, z] as const;
}

/** Sculpted commodity-tintable freight loads: tied grain sacks, amphorae, timber bundles, woven cloth bolts & strapped chests! */
function addCargoSacksAndCrates(
  cargo: MeshComposer,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  style: "sacks" | "crates" | "glazed" | "hopper",
): void {
  const W = PALETTE.whiteRoofBase;
  const WSoft = 0xe8e2d6;
  if (style === "sacks") {
    // Plump tied grain sacks + tapered wine amphora + rolled cloth bolt
    const r = Math.min(w, d) * 0.25;
    for (const [ox, oz, hs] of [
      [-w * 0.22, -d * 0.18, 0.72],
      [w * 0.22, -d * 0.14, 0.66],
    ] as const) {
      cargo.cyl(r * 0.80, r * 1.04, h * hs, 7, W, x + ox, y, z + oz);
      cargo.dome(r * 0.80, 7, W, x + ox, y + h * hs, z + oz, 0.56);
      // Cinched sack neck knot
      cargo.cyl(r * 0.34, r * 0.24, h * 0.16, 6, WSoft, x + ox, y + h * (hs + 0.16), z + oz);
    }
    // Horizontal rolled woven cloth bolt resting across front of bed
    addCenteredCyl(cargo, h * 0.24, h * 0.24, w * 0.82, 8, WSoft, x, y + h * 0.25, z + d * 0.24, 0, 0, Math.PI / 2);
  } else if (style === "crates") {
    // Stacked timber/barrel rolls + pair of tapered Mediterranean amphorae + banded chest
    const barrelR = Math.min(w * 0.22, h * 0.30);
    addCenteredCyl(cargo, barrelR, barrelR, d * 0.44, 8, W, x - w * 0.24, y + barrelR, z - d * 0.20, Math.PI / 2, 0, 0);
    addCenteredCyl(cargo, barrelR, barrelR, d * 0.44, 8, WSoft, x + w * 0.22, y + barrelR, z - d * 0.20, Math.PI / 2, 0, 0);
    // Upper nestled timber log / rolled cloth bundle
    addCenteredCyl(cargo, barrelR * 0.86, barrelR * 0.86, d * 0.42, 8, W, x - w * 0.02, y + barrelR * 2.55, z - d * 0.20, Math.PI / 2, 0, 0);
    // Front pair of tapered amphorae + low banded crate
    cargo.box(w * 0.44, h * 0.54, d * 0.36, W, x - w * 0.22, y, z + d * 0.24);
    const ampR = Math.min(w * 0.13, d * 0.14);
    for (const ax of [w * 0.14, w * 0.34]) {
      cargo.cyl(ampR * 1.05, ampR * 0.65, h * 0.46, 7, WSoft, x + ax, y, z + d * 0.24);
      cargo.cyl(ampR * 0.48, ampR * 0.95, h * 0.24, 7, W, x + ax, y + h * 0.46, z + d * 0.24);
    }
  } else if (style === "glazed") {
    // Rich merchant cargo assortment: arched lid chests, twin horizontal wine casks, rolled cloth bolts & amphorae (NO plain flat square block!)
    const caskR = Math.min(w * 0.20, h * 0.30);
    // Left twin stacked casks / woven cloth bolts
    addCenteredCyl(cargo, caskR, caskR, d * 0.48, 8, WSoft, x - w * 0.24, y + caskR, z - d * 0.18, Math.PI / 2, 0, 0);
    addCenteredCyl(cargo, caskR * 0.82, caskR * 0.82, d * 0.44, 8, W, x - w * 0.22, y + caskR * 2.38, z - d * 0.16, Math.PI / 2, 0, 0);
    // Right stepped guild chest with chamfered lid
    cargo.box(w * 0.44, h * 0.56, d * 0.52, W, x + w * 0.22, y, z - d * 0.18);
    cargo.hipRoof(w * 0.46, h * 0.22, d * 0.54, w * 0.26, d * 0.34, WSoft, x + w * 0.22, y + h * 0.56, z - d * 0.18);
    // Forward cinched sacks + amphora pair
    const sR = Math.min(w * 0.16, d * 0.18);
    cargo.cyl(sR * 0.78, sR * 1.02, h * 0.48, 7, W, x - w * 0.18, y, z + d * 0.26);
    cargo.dome(sR * 0.78, 7, W, x - w * 0.18, y + h * 0.48, z + d * 0.26, 0.58);
    cargo.cyl(sR * 0.95, sR * 0.62, h * 0.42, 7, WSoft, x + w * 0.20, y, z + d * 0.26);
    cargo.cyl(sR * 0.45, sR * 0.85, h * 0.22, 7, W, x + w * 0.20, y + h * 0.42, z + d * 0.26);
  } else {
    // Sculpted foundry mineral/masonry hopper mound + flanking banded barrels
    cargo.box(w * 0.88, h * 0.38, d * 0.86, W, x, y, z);
    cargo.hipRoof(w * 0.82, h * 0.46, d * 0.78, w * 0.34, d * 0.36, WSoft, x, y + h * 0.38, z);
    const bR = Math.min(w * 0.15, d * 0.18);
    cargo.cyl(bR * 0.92, bR, h * 0.54, 7, W, x - w * 0.26, y + h * 0.32, z - d * 0.16);
    cargo.cyl(bR * 0.92, bR, h * 0.54, 7, W, x + w * 0.26, y + h * 0.32, z + d * 0.16);
  }
}

function finalizeCart(
  level: number,
  bodyC: MeshComposer,
  metalC: MeshComposer,
  cargoC: MeshComposer,
  emissiveC: MeshComposer | null,
  steamVents: readonly (readonly [number, number, number])[],
  wheelAxles: readonly CartWheelAxleSpec[],
  isSteam: boolean,
  isRail: boolean,
  shadowScale: readonly [number, number],
): LeveledCartAsset {
  const meta = CART_LEVEL_MILESTONES[Math.max(0, Math.min(CART_LEVEL_MILESTONES.length - 1, level - 1))]!;
  const body = bodyC.build();
  const metal = metalC.build();
  const cargo = cargoC.build();
  const emissive = emissiveC ? emissiveC.build() : null;

  // Compute true combined physical bounds across all channels
  body.computeBoundingBox();
  const box = body.boundingBox!.clone();
  for (const g of [metal, cargo, emissive]) {
    if (!g) continue;
    g.computeBoundingBox();
    if (g.boundingBox) box.union(g.boundingBox);
  }

  return {
    level,
    name: meta.name,
    propulsion: meta.propulsion,
    body,
    metal,
    cargo,
    emissive,
    steamVents,
    wheelAxles,
    bounds: {
      width: Number((box.max.x - box.min.x).toFixed(2)),
      depth: Number((box.max.z - box.min.z).toFixed(2)),
      height: Number(box.max.y.toFixed(2)),
    },
    isSteam,
    isRail,
    shadowScale,
  };
}

// ---------------------------------------------------------------- 10 Distinct Leveled Cart Builders (`L1 → L10`)

/** L1: Timber Handcart — rustic two-wheel wooden barrow with pushing handles & raw cargo sacks. */
function buildCartL1(): LeveledCartAsset {
  const b = new MeshComposer();
  const m = new MeshComposer();
  const cg = new MeshComposer();
  const axles: CartWheelAxleSpec[] = [];

  // Two spoked wooden wheels with dark iron rims resting cleanly at y = 0
  addAxlePair(m, b, 0.54, -0.05, 0.33, 0.08, {
    rimHex: CART_PALETTE.ironDark,
    spokeHex: CART_PALETTE.cedarDark,
    hubHex: CART_PALETTE.ironDark,
  }, axles);

  // Simple plank tray bed + splayed side boards + wooden resting legs
  b.box(0.86, 0.10, 1.32, CART_PALETTE.cedarMid, 0, 0.36, -0.06);
  for (const sx of [-0.40, 0.40]) {
    b.box(0.07, 0.28, 1.32, CART_PALETTE.cedarLight, sx, 0.46, -0.06);
    // Forward wooden pushing/pulling shafts (+Z)
    b.box(0.07, 0.07, 0.78, CART_PALETTE.cedarDark, sx * 0.78, 0.44, 0.90);
    // Rear timber support skids (lifted 0.06u while rolling)
    b.box(0.07, 0.30, 0.07, CART_PALETTE.cedarDark, sx * 0.78, 0.08, -0.58);
  }
  b.box(0.84, 0.26, 0.07, CART_PALETTE.cedarDark, 0, 0.46, -0.68);
  b.box(0.70, 0.06, 0.06, CART_PALETTE.cedarLight, 0, 0.45, 1.24); // front crossbar handle

  // Commodity-tinted raw burlap sacks & crate
  addCargoSacksAndCrates(cg, 0, 0.47, -0.08, 0.72, 0.54, 1.06, "sacks");

  return finalizeCart(1, b, m, cg, null, [], axles, false, false, [1.25, 2.25]);
}

/** L2: Oxen Plank Cart — heavy cedar freight bed, tall iron-banded wheels, side stakes & wooden yoke. */
function buildCartL2(): LeveledCartAsset {
  const b = new MeshComposer();
  const m = new MeshComposer();
  const cg = new MeshComposer();
  const axles: CartWheelAxleSpec[] = [];

  // Tall heavy iron-banded spoked wheels
  addAxlePair(m, b, 0.62, -0.18, 0.44, 0.10, {
    rimHex: CART_PALETTE.ironDark,
    spokeHex: CART_PALETTE.cedarDark,
    hubHex: CART_PALETTE.brassAntique,
  }, axles);

  // Stout cedar chassis rails & heavy plank bed
  b.box(1.06, 0.14, 1.66, CART_PALETTE.cedarDark, 0, 0.46, -0.18);
  b.box(1.00, 0.06, 1.60, CART_PALETTE.cedarLight, 0, 0.60, -0.18);
  // Slatted vertical cedar side-stakes + top rail
  for (const sx of [-0.50, 0.50]) {
    for (const sz of [-0.90, -0.42, 0.06, 0.54]) {
      b.box(0.065, 0.42, 0.065, CART_PALETTE.cedarDark, sx, 0.60, sz);
    }
    b.box(0.07, 0.07, 1.62, CART_PALETTE.cedarMid, sx, 0.96, -0.18);
    // Iron corner strapping proud by 0.03u
    m.box(0.04, 0.14, 0.14, CART_PALETTE.ironDark, sx + Math.sign(sx) * 0.04, 0.50, 0.58);
    m.box(0.04, 0.14, 0.14, CART_PALETTE.ironDark, sx + Math.sign(sx) * 0.04, 0.50, -0.94);
  }
  b.box(1.04, 0.36, 0.07, CART_PALETTE.cedarMid, 0, 0.60, -0.98);
  b.box(1.04, 0.32, 0.07, CART_PALETTE.cedarMid, 0, 0.60, 0.62);

  // Heavy forward draft beam & curved cedar oxen yoke (+Z)
  b.box(0.11, 0.10, 0.96, CART_PALETTE.cedarDark, 0, 0.50, 1.06);
  b.box(0.92, 0.10, 0.12, CART_PALETTE.cedarMid, 0, 0.56, 1.44);
  m.box(0.16, 0.12, 0.14, CART_PALETTE.ironDark, 0, 0.54, 1.44);

  addCargoSacksAndCrates(cg, 0, 0.66, -0.20, 0.88, 0.68, 1.38, "crates");

  return finalizeCart(2, b, m, cg, null, [], axles, false, false, [1.45, 2.75]);
}

/** L3: Canvas Merchant Wagon — 4-wheel carriage with arched ribbed linen canopy, seated coachman & hanging brass oil lantern. */
function buildCartL3(): LeveledCartAsset {
  const b = new MeshComposer();
  const m = new MeshComposer();
  const cg = new MeshComposer();
  const em = new MeshComposer();
  const axles: CartWheelAxleSpec[] = [];

  // 4-wheel steering carriage layout: smaller front wheels + taller rear wheels
  addAxlePair(m, b, 0.60, 0.68, 0.32, 0.09, { rimHex: CART_PALETTE.ironDark, hubHex: CART_PALETTE.brassAntique }, axles);
  addAxlePair(m, b, 0.63, -0.64, 0.43, 0.10, { rimHex: CART_PALETTE.ironDark, hubHex: CART_PALETTE.brassAntique }, axles);

  // Underslung wooden reach frame & deep plank wagon box
  b.box(0.46, 0.10, 1.48, CART_PALETTE.cedarDark, 0, 0.38, 0.02);
  b.box(1.10, 0.42, 1.98, CART_PALETTE.cedarMid, 0, 0.48, -0.06);
  // Proud cedar side trim strips (+0.032u clearance)
  for (const sx of [-0.57, 0.57]) {
    b.box(0.05, 0.08, 2.02, CART_PALETTE.cedarDark, sx, 0.84, -0.06);
  }
  // Elevated driver bench seat at front (+Z) + seated merchant coachman + hitch shafts
  b.box(1.06, 0.14, 0.34, CART_PALETTE.cedarLight, 0, 0.90, 0.92);
  b.box(0.96, 0.18, 0.07, CART_PALETTE.cedarDark, 0, 1.04, 0.78);
  addDriverSilhouette(b, m, 0.0, 1.04, 0.92, CART_PALETTE.guildTerracotta, 0.92);
  b.box(0.10, 0.09, 0.52, CART_PALETTE.cedarDark, 0, 0.46, 1.18);

  // Arched pleated sun-bleached linen canvas canopy over the rear 1.62u freight bay
  addArchedCanopy(b, 0.62, 0.82, 1.62, 0.06, 8, CART_PALETTE.linenCream, 0.90, -0.22);
  // Crisp proud exterior cedar hoop ribs framing the canvas tilt (+0.03u proud)
  for (const rz of [-0.94, -0.46, 0.02, 0.50]) {
    addArchedCanopy(b, 0.655, 0.855, 0.065, 0.04, 8, CART_PALETTE.cedarDark, 0.90, rz);
  }

  // Warm hanging brass oil lantern suspended beneath the front canopy arch!
  m.box(0.04, 0.16, 0.04, CART_PALETTE.brassAntique, 0, 1.54, 0.60);
  addBrassLantern(m, em, 0, 1.32, 0.60, 0.95);

  // Commodity-tinted cargo visible cleanly inside the open front & rear canopy arches + rear deck
  addCargoSacksAndCrates(cg, 0, 0.90, -0.24, 0.86, 0.58, 1.42, "crates");

  return finalizeCart(3, b, m, cg, em, [], axles, false, false, [1.50, 2.95]);
}

/** L4: Painted Guild Dray — four-wheel terracotta-and-ochre freighter with guild coachman, sculpted chests & side lamps. */
function buildCartL4(): LeveledCartAsset {
  const b = new MeshComposer();
  const m = new MeshComposer();
  const cg = new MeshComposer();
  const em = new MeshComposer();
  const axles: CartWheelAxleSpec[] = [];

  // Four stout dual-axle iron-rimmed wheels with brass hub caps
  addAxlePair(m, b, 0.64, 0.74, 0.36, 0.10, { rimHex: CART_PALETTE.ironDark, hubHex: CART_PALETTE.brassBright }, axles);
  addAxlePair(m, b, 0.64, -0.68, 0.42, 0.11, { rimHex: CART_PALETTE.ironDark, hubHex: CART_PALETTE.brassBright }, axles);

  // Heavy painted guild chassis: dark cedar frame + terracotta/ochre recessed side panels
  b.box(1.12, 0.14, 2.18, CART_PALETTE.cedarDark, 0, 0.42, 0.02);
  b.box(1.16, 0.44, 1.96, CART_PALETTE.guildTerracotta, 0, 0.56, -0.06);
  for (const sx of [-0.61, 0.61]) {
    // Painted ochre inset panel & proud brass corner strapping (+0.032u)
    b.box(0.04, 0.28, 1.62, CART_PALETTE.guildOchre, sx, 0.64, -0.06);
    m.box(0.045, 0.46, 0.12, CART_PALETTE.brassAntique, sx, 0.55, 0.84);
    m.box(0.045, 0.46, 0.12, CART_PALETTE.brassAntique, sx, 0.55, -0.96);
  }

  // Elevated guild driver box with brass foot-guard rail & seated guild driver
  b.box(1.10, 0.46, 0.52, CART_PALETTE.cedarMid, 0, 0.56, 0.96);
  b.box(1.16, 0.08, 0.58, CART_PALETTE.travertine, 0, 1.02, 0.96);
  addDriverSilhouette(b, m, 0.0, 1.10, 0.94, CART_PALETTE.lapisDeep, 0.94);
  m.box(1.14, 0.06, 0.06, CART_PALETTE.brassBright, 0, 1.24, 1.18);
  for (const sx of [-0.52, 0.52]) {
    m.box(0.05, 0.24, 0.05, CART_PALETTE.brassAntique, sx, 1.04, 1.18);
    addBrassLantern(m, em, sx * 1.12, 1.06, 1.16, 0.82);
  }
  b.box(0.10, 0.09, 0.46, CART_PALETTE.cedarDark, 0, 0.46, 1.32);

  // Tiered glazed commodity chests strapped onto rear dray bed
  addCargoSacksAndCrates(cg, 0, 1.00, -0.22, 1.02, 0.72, 1.56, "glazed");
  // Dark iron hold-down straps crossing cleanly proud (+0.032u) over cargo chests
  for (const sz of [-0.56, 0.14]) {
    m.box(1.06, 0.05, 0.07, CART_PALETTE.ironDark, 0, 1.46, sz);
  }

  return finalizeCart(4, b, m, cg, em, [], axles, false, false, [1.56, 3.05]);
}

/** L5: Bronze-Banded Freighter — geared mid-axle, riveted copper corner plates, brass leaf-springs & cab bulkhead. */
function buildCartL5(): LeveledCartAsset {
  const b = new MeshComposer();
  const m = new MeshComposer();
  const cg = new MeshComposer();
  const em = new MeshComposer();
  const axles: CartWheelAxleSpec[] = [];

  // Four geared-axle heavy spoked wheels (all metalwork spokes!)
  addAxlePair(m, null, 0.65, 0.80, 0.38, 0.11, {
    rimHex: CART_PALETTE.ironDark,
    spokeHex: CART_PALETTE.brassAntique,
    hubHex: CART_PALETTE.brassBright,
    spokesInMetal: true,
  }, axles);
  addAxlePair(m, null, 0.66, -0.74, 0.46, 0.12, {
    rimHex: CART_PALETTE.ironDark,
    spokeHex: CART_PALETTE.brassAntique,
    hubHex: CART_PALETTE.brassBright,
    spokesInMetal: true,
  }, axles);

  // Curved brass leaf-springs over all 4 wheel arches + mid-chassis geared drive drum!
  for (const sx of [-0.56, 0.56]) {
    m.box(0.08, 0.10, 0.62, CART_PALETTE.brassBright, sx, 0.44, 0.80);
    m.box(0.08, 0.10, 0.68, CART_PALETTE.brassBright, sx, 0.50, -0.74);
  }
  addCenteredCyl(m, 0.24, 0.24, 0.42, 8, CART_PALETTE.copperBright, 0, 0.38, 0.02, 0, 0, Math.PI / 2);

  // Heavy dark-iron & cedar freight bed with riveted copper corner gusset plates (+0.035u proud!)
  m.box(1.18, 0.16, 2.38, CART_PALETTE.ironDark, 0, 0.50, 0.02);
  b.box(1.14, 0.42, 1.66, CART_PALETTE.cedarDark, 0, 0.66, -0.30);
  for (const sx of [-0.61, 0.61]) {
    for (const sz of [-1.06, 0.44]) {
      m.box(0.055, 0.44, 0.22, CART_PALETTE.copperBright, sx, 0.65, sz);
    }
    m.box(0.045, 0.09, 1.68, CART_PALETTE.brassAntique, sx, 1.02, -0.30);
  }

  // Half-timbered & bronze-capped elevated driver cab bulkhead at front (+Z) with open viewing arch & driver
  b.box(1.12, 0.42, 0.66, CART_PALETTE.cedarMid, 0, 0.66, 0.86);
  for (const sx of [-0.50, 0.50]) {
    b.box(0.10, 0.48, 0.10, CART_PALETTE.cedarDark, sx, 1.06, 1.12);
    b.box(0.10, 0.48, 0.10, CART_PALETTE.cedarDark, sx, 1.06, 0.58);
  }
  b.box(1.06, 0.46, 0.08, CART_PALETTE.cedarDark, 0, 1.06, 0.56);
  addDriverSilhouette(b, m, 0.0, 1.06, 0.84, CART_PALETTE.guildOchre, 0.90);
  m.box(1.22, 0.09, 0.78, CART_PALETTE.copperDeep, 0, 1.52, 0.86);
  b.hipRoof(1.20, 0.24, 0.76, 0.72, 0.32, CART_PALETTE.verdigris, 0, 1.61, 0.86);
  // Twin warm amber carriage headlamps mounted cleanly proud on front cab corners
  for (const sx of [-0.46, 0.46]) {
    addBrassLantern(m, em, sx, 1.12, 1.24, 0.92);
  }

  // Tall commodity-tinted freight bin load
  addCargoSacksAndCrates(cg, 0, 1.08, -0.32, 1.00, 0.78, 1.46, "glazed");

  return finalizeCart(5, b, m, cg, em, [], axles, false, false, [1.60, 3.15]);
}

/** L6: Pressurized Boiler Cart — first steam hauler with upright riveted copper boiler & slender brass chimney! */
function buildCartL6(): LeveledCartAsset {
  const b = new MeshComposer();
  const m = new MeshComposer();
  const cg = new MeshComposer();
  const em = new MeshComposer();
  const axles: CartWheelAxleSpec[] = [];

  // Front steering wheels + heavy geared steam-drive rear wheels
  addAxlePair(m, null, 0.62, 0.86, 0.34, 0.10, {
    rimHex: CART_PALETTE.ironDark,
    spokeHex: CART_PALETTE.brassAntique,
    hubHex: CART_PALETTE.brassBright,
    spokesInMetal: true,
  }, axles);
  addAxlePair(m, null, 0.66, -0.76, 0.48, 0.13, {
    rimHex: CART_PALETTE.ironDark,
    spokeHex: CART_PALETTE.copperBright,
    hubHex: CART_PALETTE.brassBright,
    spokesInMetal: true,
  }, axles);

  // Heavy riveted iron chassis frame + side copper steam feed pipes
  m.box(1.18, 0.18, 2.48, CART_PALETTE.ironDark, 0, 0.46, 0.04);
  for (const sx of [-0.63, 0.63]) {
    addCenteredCyl(m, 0.048, 0.048, 1.72, 6, CART_PALETTE.copperBright, sx, 0.56, 0.02, Math.PI / 2, 0, 0);
  }

  // Front-mounted UPRIGHT RIVETED COPPER BOILER (`z = 0.76`) + brass pressure bands + glowing firebox slit!
  const bz = 0.76;
  m.cyl(0.46, 0.48, 0.24, 10, CART_PALETTE.ironDark, 0, 0.64, bz); // firebox ash base
  em.box(0.32, 0.14, 0.06, CART_PALETTE.fireboxEmber, 0, 0.69, bz + 0.48); // warm firebox grate glow
  m.cyl(0.44, 0.45, 0.88, 10, CART_PALETTE.copperBright, 0, 0.88, bz); // vertical copper boiler drum
  // Proud riveted brass pressure bands (`+0.032u` off boiler drum)
  m.cyl(0.475, 0.475, 0.07, 10, CART_PALETTE.brassBright, 0, 1.06, bz);
  m.cyl(0.475, 0.475, 0.07, 10, CART_PALETTE.brassBright, 0, 1.54, bz);
  m.dome(0.44, 10, CART_PALETTE.brassAntique, 0, 1.76, bz, 0.45);
  // Slender brass-crowned vertical exhaust chimney rising to `y = 2.44`!
  const vent = addSteamChimney(m, 0, 1.92, bz + 0.06, 0.52, 0.09, CART_PALETTE.ironDark, CART_PALETTE.brassBright);

  // Prominent forward brass boiler headlamp + open timber/brass freight bed behind boiler
  addBrassHeadlamp(m, em, 0, 1.24, bz + 0.49, 1.08);
  b.box(1.16, 0.46, 1.48, CART_PALETTE.cedarMid, 0, 0.64, -0.46);
  for (const sx of [-0.60, 0.60]) {
    m.box(0.05, 0.08, 1.52, CART_PALETTE.brassAntique, sx, 1.05, -0.46);
  }
  addCargoSacksAndCrates(cg, 0, 1.10, -0.46, 1.00, 0.72, 1.32, "crates");

  return finalizeCart(6, b, m, cg, em, [vent], axles, true, false, [1.62, 3.20]);
}

/** L7: Sumer Steam-Carriage — horizontal riveted brass boiler, spoked flywheels, copper cab with engineer & dual headlamps! */
function buildCartL7(): LeveledCartAsset {
  const b = new MeshComposer();
  const m = new MeshComposer();
  const cg = new MeshComposer();
  const em = new MeshComposer();
  const axles: CartWheelAxleSpec[] = [];

  // Four ornate spoked brass-and-iron steam-carriage wheels
  addAxlePair(m, null, 0.63, 0.94, 0.36, 0.10, {
    rimHex: CART_PALETTE.ironDark,
    spokeHex: CART_PALETTE.brassBright,
    hubHex: CART_PALETTE.brassBright,
    spokesInMetal: true,
  }, axles);
  addAxlePair(m, null, 0.67, -0.82, 0.50, 0.13, {
    rimHex: CART_PALETTE.ironDark,
    spokeHex: CART_PALETTE.brassBright,
    hubHex: CART_PALETTE.goldCupola,
    spokesInMetal: true,
  }, axles);

  // Heavy riveted undercarriage + stepped bronze bumper apron
  m.box(1.20, 0.18, 2.72, CART_PALETTE.ironDark, 0, 0.48, 0.04);
  m.box(1.26, 0.14, 0.24, CART_PALETTE.brassAntique, 0, 0.46, 1.44);

  // HORIZONTAL RIVETED BRASS-AND-COPPER BOILER BARREL running forward (`z = 0.18..1.28`)
  addCenteredCyl(m, 0.40, 0.40, 1.16, 10, CART_PALETTE.copperBright, 0, 1.06, 0.72, Math.PI / 2, 0, 0);
  // Proud brass boiler rings (+0.035u radial clearance!)
  for (const bz of [0.36, 0.72, 1.08]) {
    addCenteredCyl(m, 0.435, 0.435, 0.07, 10, CART_PALETTE.brassBright, 0, 1.06, bz, Math.PI / 2, 0, 0);
  }
  // Dark iron smokebox nose cap, proud brass boiler door medallion & fluted brass steam dome
  addCenteredCyl(m, 0.41, 0.41, 0.22, 10, CART_PALETTE.ironDark, 0, 1.06, 1.32, Math.PI / 2, 0, 0);
  addCenteredCyl(m, 0.21, 0.24, 0.06, 8, CART_PALETTE.brassBright, 0, 1.06, 1.44, Math.PI / 2, 0, 0);
  m.cyl(0.20, 0.22, 0.28, 8, CART_PALETTE.brassBright, 0, 1.44, 0.58);
  m.dome(0.20, 8, CART_PALETTE.goldCupola, 0, 1.72, 0.58, 0.55);
  // Tall flared brass chimney rising cleanly at front smokebox (`y = 2.52`)!
  const vent = addSteamChimney(m, 0, 1.42, 1.18, 1.08, 0.10, CART_PALETTE.ironDark, CART_PALETTE.brassBright);

  // Twin external SPOKED BRASS FLYWHEELS & horizontal piston rods flanking engine bay!
  for (const sx of [-0.66, 0.66]) {
    addCenteredCyl(m, 0.27, 0.27, 0.075, 10, CART_PALETTE.brassBright, sx, 0.96, 0.46, 0, 0, Math.PI / 2);
    addCenteredCyl(m, 0.16, 0.16, 0.10, 8, CART_PALETTE.copperDeep, sx, 0.96, 0.46, 0, 0, Math.PI / 2);
    addCenteredCyl(m, 0.04, 0.04, 1.12, 6, CART_PALETTE.brassAntique, sx + Math.sign(sx) * 0.05, 0.68, -0.14, Math.PI / 2, 0, 0);
  }

  // Dual prominent warm amber locomotive headlamps on nose + firebox amber glow beneath boiler
  for (const sx of [-0.44, 0.44]) {
    addBrassHeadlamp(m, em, sx, 1.02, 1.44, 1.12);
  }
  em.box(0.54, 0.16, 0.26, CART_PALETTE.fireboxEmber, 0, 0.68, 0.24);

  // Travertine-and-timber arched driver canopy + standing steam engineer + rear commodity cargo bed
  b.box(1.18, 0.52, 1.36, CART_PALETTE.travertine, 0, 0.66, -0.62);
  addDriverSilhouette(b, m, 0.0, 1.18, -0.18, CART_PALETTE.copperDeep, 0.96);
  for (const sx of [-0.56, 0.56]) {
    m.box(0.06, 0.88, 0.06, CART_PALETTE.brassAntique, sx, 1.16, 0.02);
    m.box(0.06, 0.88, 0.06, CART_PALETTE.brassAntique, sx, 1.16, -0.58);
  }
  addArchedCanopy(m, 0.64, 0.24, 0.82, 0.055, 8, CART_PALETTE.copperDeep, 2.02, -0.28);
  addCargoSacksAndCrates(cg, 0, 1.18, -0.86, 1.02, 0.72, 0.92, "glazed");

  return finalizeCart(7, b, m, cg, em, [vent], axles, true, false, [1.66, 3.35]);
}

/** L8: Armored Foundry Traction — basalt-and-brass twin-piston traction engine with glowing firebox & twin stacks! */
function buildCartL8(): LeveledCartAsset {
  const b = new MeshComposer();
  const m = new MeshComposer();
  const cg = new MeshComposer();
  const em = new MeshComposer();
  const axles: CartWheelAxleSpec[] = [];

  // Wide heavy foundry traction drive wheels (`r = 0.52`) + beefy front traction rollers
  addAxlePair(m, null, 0.64, 1.00, 0.38, 0.15, {
    rimHex: CART_PALETTE.gunmetal,
    spokeHex: CART_PALETTE.brassAntique,
    hubHex: CART_PALETTE.brassBright,
    spokesInMetal: true,
  }, axles);
  addAxlePair(m, null, 0.68, -0.84, 0.52, 0.16, {
    rimHex: CART_PALETTE.gunmetal,
    spokeHex: CART_PALETTE.brassAntique,
    hubHex: CART_PALETTE.goldCupola,
    spokesInMetal: true,
  }, axles);

  // Heavy volcanic-basalt & riveted-iron armored chassis + beveled ram prow
  m.box(1.24, 0.22, 2.86, CART_PALETTE.ironDark, 0, 0.48, 0.04);
  b.box(1.22, 0.34, 0.32, CART_PALETTE.basaltDark, 0, 0.48, 1.50);
  m.box(1.28, 0.09, 0.08, CART_PALETTE.brassBright, 0, 0.62, 1.66);

  // Armored basalt-and-brass twin-piston locomotive hull (`z = 0.14..1.42`)
  b.box(1.14, 0.86, 1.30, CART_PALETTE.basaltMid, 0, 0.70, 0.78);
  // Chamfered armored engine hood + proud riveted bronze armor ribs
  b.hipRoof(1.16, 0.26, 1.32, 0.82, 0.96, CART_PALETTE.basaltDark, 0, 1.56, 0.78);
  for (const sz of [0.34, 0.78, 1.22]) {
    m.box(1.20, 0.86, 0.08, CART_PALETTE.brassAntique, 0, 0.70, sz);
  }
  // Twin side-mounted heavy brass piston cylinders + connecting drive rods!
  for (const sx of [-0.66, 0.66]) {
    addCenteredCyl(m, 0.17, 0.17, 0.66, 8, CART_PALETTE.copperBright, sx, 0.84, 0.82, Math.PI / 2, 0, 0);
    addCenteredCyl(m, 0.05, 0.05, 1.28, 6, CART_PALETTE.brassBright, sx + Math.sign(sx) * 0.05, 0.68, -0.06, Math.PI / 2, 0, 0);
  }

  // Deep glowing forge-amber firebox furnace grate + twin armored headlamps!
  em.box(0.56, 0.24, 0.08, CART_PALETTE.fireboxEmber, 0, 0.82, 1.44);
  // Forged iron grate bars proud of glowing firebox (`+0.035u`)
  for (const gx of [-0.18, 0, 0.18]) {
    m.box(0.04, 0.26, 0.04, CART_PALETTE.ironDark, gx, 0.81, 1.49);
  }
  for (const sx of [-0.48, 0.48]) {
    addBrassHeadlamp(m, em, sx, 1.24, 1.47, 1.12);
  }

  // Twin stout brass-crowned industrial exhaust stacks (`y = 2.66`)!
  const ventL = addSteamChimney(m, -0.26, 1.76, 1.00, 0.88, 0.105, CART_PALETTE.ironDark, CART_PALETTE.brassBright);
  const ventR = addSteamChimney(m, 0.26, 1.76, 1.00, 0.88, 0.105, CART_PALETTE.ironDark, CART_PALETTE.brassBright);

  // Enclosed stepped travertine-and-basalt driver cab (`z = -0.18`) with recessed mullioned windows + rear foundry hopper!
  b.box(1.22, 0.62, 0.68, CART_PALETTE.basaltDark, 0, 0.70, -0.18);
  b.box(1.20, 0.54, 0.66, CART_PALETTE.travertine, 0, 1.32, -0.18);
  m.box(1.30, 0.10, 0.78, CART_PALETTE.copperDeep, 0, 1.86, -0.18);
  b.hipRoof(1.26, 0.28, 0.74, 0.76, 0.36, CART_PALETTE.copperDeep, 0, 1.96, -0.18);
  for (const sx of [-0.635, 0.635]) {
    b.box(0.04, 0.34, 0.36, CART_PALETTE.windowSlate, sx, 1.38, -0.18);
    m.box(0.05, 0.04, 0.40, CART_PALETTE.brassAntique, sx, 1.72, -0.18);
  }

  // Rear armored bolted foundry cargo hopper (`z = -0.94`)
  b.box(1.22, 0.56, 0.94, CART_PALETTE.basaltMid, 0, 0.70, -0.94);
  m.box(1.28, 0.08, 0.98, CART_PALETTE.brassAntique, 0, 1.24, -0.94);
  addCargoSacksAndCrates(cg, 0, 1.30, -0.94, 1.06, 0.66, 0.82, "hopper");

  return finalizeCart(8, b, m, cg, em, [ventL, ventR], axles, true, false, [1.72, 3.45]);
}

/** L9: Lapis Guild Rail-Coach — burnished lapis & ivory travertine coach, ribbed brass cowcatcher, 6 rail wheels & twin stacks! */
function buildCartL9(): LeveledCartAsset {
  const b = new MeshComposer();
  const m = new MeshComposer();
  const cg = new MeshComposer();
  const em = new MeshComposer();
  const axles: CartWheelAxleSpec[] = [];

  // 6 flanged brass-rimmed rail bogie wheels (`±0.62u` track gauge aligns with 3D tramway rails!) + side coupling rods
  for (const wz of [1.02, 0.02, -0.98]) {
    addAxlePair(m, null, 0.62, wz, 0.36, 0.10, {
      rimHex: CART_PALETTE.ironDark,
      spokeHex: CART_PALETTE.brassAntique,
      hubHex: CART_PALETTE.brassBright,
      spokesInMetal: true,
      flangedRail: true,
    }, axles);
  }
  for (const sx of [-0.69, 0.69]) {
    m.box(0.055, 0.075, 2.18, CART_PALETTE.brassAntique, sx, 0.36, 0.02);
  }

  // Sleek dark-iron rail chassis sill + pointed RIBBED BRASS COWCATCHER sweeping cleanly at nose (`+Z`)!
  m.box(1.26, 0.18, 2.94, CART_PALETTE.ironDark, 0, 0.44, 0.02);
  // Swept wedge cowcatcher prow (`z = 1.48..1.84`)
  for (let i = -2; i <= 2; i++) {
    const cx = i * 0.22;
    const zTip = 1.82 - Math.abs(i) * 0.08;
    addCenteredBox(m, 0.065, 0.44, 0.08, CART_PALETTE.brassAntique, cx, 0.34, (1.48 + zTip) * 0.5, 0.56, 0, 0);
  }
  m.box(1.20, 0.08, 0.10, CART_PALETTE.brassAntique, 0, 0.14, 1.54);

  // Forward riveted copper steam boiler hood (`z = 0.72..1.42`) + antique brass medallion + twin brass-collared chimneys!
  addCenteredCyl(m, 0.42, 0.42, 0.86, 10, CART_PALETTE.copperDeep, 0, 1.06, 1.04, Math.PI / 2, 0, 0);
  addCenteredCyl(m, 0.22, 0.25, 0.06, 8, CART_PALETTE.brassBright, 0, 1.04, 1.49, Math.PI / 2, 0, 0);
  addCenteredCyl(m, 0.455, 0.455, 0.07, 10, CART_PALETTE.brassBright, 0, 1.06, 1.24, Math.PI / 2, 0, 0);
  addCenteredCyl(m, 0.455, 0.455, 0.07, 10, CART_PALETTE.brassBright, 0, 1.06, 0.84, Math.PI / 2, 0, 0);
  const ventFront = addSteamChimney(m, 0, 1.44, 1.26, 1.24, 0.105, CART_PALETTE.ironDark, CART_PALETTE.brassAntique);
  const ventMid = addSteamChimney(m, 0, 1.46, 0.78, 1.12, 0.095, CART_PALETTE.ironDark, CART_PALETTE.brassAntique);
  // Grand central locomotive cyclops headlamp atop smokebox brow + twin lower flank bumper lamps
  addBrassHeadlamp(m, em, 0, 1.46, 1.48, 1.20);
  addBrassHeadlamp(m, em, -0.46, 0.72, 1.50, 0.84);
  addBrassHeadlamp(m, em, 0.46, 0.72, 1.50, 0.84);

  // HARMONIZED MEDITERRANEAN COACH BODY: deep burnished lapis lower waist + sunlit ivory travertine coach + open brass-railed engineer footplate!
  b.box(1.28, 0.58, 1.98, CART_PALETTE.lapisDeep, 0, 0.62, -0.36);
  b.box(1.26, 0.64, 1.56, CART_PALETTE.travertine, 0, 1.20, -0.57);
  // Open front engineer footplate (`z = 0.22..0.64`) with twin brass cab pillars & clearly visible tram engineer!
  for (const sx of [-0.58, 0.58]) {
    m.box(0.055, 0.66, 0.055, CART_PALETTE.brassAntique, sx, 1.20, 0.58);
  }
  addDriverSilhouette(b, m, 0.0, 1.20, 0.42, CART_PALETTE.lapisDeep, 0.92);
  // Proud cedar & antique-brass belt-frieze + recessed dark-slate mullioned coach windows (ZERO daytime neon-yellow slabs!)
  for (const sx of [-0.67, 0.67]) {
    b.box(0.04, 0.36, 1.88, CART_PALETTE.cedarMid, sx, 0.72, -0.36);
    m.box(0.05, 0.075, 2.02, CART_PALETTE.brassAntique, sx, 1.18, -0.36);
    m.box(0.05, 0.075, 2.02, CART_PALETTE.brassAntique, sx, 1.76, -0.36);
    for (const wz of [-1.04, -0.56, -0.08]) {
      b.box(0.04, 0.38, 0.34, CART_PALETTE.windowSlate, sx, 1.30, wz);
      m.box(0.05, 0.04, 0.38, CART_PALETTE.brassBright, sx, 1.68, wz);
    }
  }
  // Arched aged-verdigris coach roof + weathered cedar roof-rack framing sculpted commodity freight!
  addArchedCanopy(b, 0.68, 0.28, 2.04, 0.06, 8, CART_PALETTE.verdigris, 1.84, -0.36);
  b.box(1.00, 0.08, 1.58, CART_PALETTE.cedarDark, 0, 2.08, -0.36);
  m.box(1.04, 0.06, 1.62, CART_PALETTE.brassAntique, 0, 2.12, -0.36);
  addCargoSacksAndCrates(cg, 0, 2.18, -0.36, 0.90, 0.48, 1.38, "glazed");

  return finalizeCart(9, b, m, cg, em, [ventFront, ventMid], axles, true, true, [1.68, 3.60]);
}

/** L10: Apex Articulated Steam-Tram — burnished lapis, ivory travertine & hammered copper dual-bay tram with brass cupola & sculpted cargo! */
function buildCartL10(): LeveledCartAsset {
  const b = new MeshComposer();
  const m = new MeshComposer();
  const cg = new MeshComposer();
  const em = new MeshComposer();
  const axles: CartWheelAxleSpec[] = [];

  // Two 4-wheel flanged brass rail bogie trucks (`±0.62u` track gauge) — front bay & rear bay!
  for (const wz of [1.14, 0.44, -0.58, -1.28]) {
    addAxlePair(m, null, 0.62, wz, 0.35, 0.10, {
      rimHex: CART_PALETTE.ironDark,
      spokeHex: CART_PALETTE.brassBright,
      hubHex: CART_PALETTE.goldCupola,
      spokesInMetal: true,
      flangedRail: true,
    }, axles);
  }
  // Antique-brass bogie side-frames linking each 4-wheel truck
  for (const sx of [-0.69, 0.69]) {
    m.box(0.055, 0.08, 0.92, CART_PALETTE.brassAntique, sx, 0.36, 0.79);
    m.box(0.055, 0.08, 0.92, CART_PALETTE.brassAntique, sx, 0.36, -0.93);
  }

  // Continuous articulated chassis sills + sweeping ANTIQUE-BRASS COWCATCHER prow (`+Z`)
  m.box(1.26, 0.18, 1.48, CART_PALETTE.ironDark, 0, 0.44, 0.80);
  m.box(1.26, 0.18, 1.46, CART_PALETTE.ironDark, 0, 0.44, -0.94);
  for (let i = -2; i <= 2; i++) {
    const cx = i * 0.23;
    const zTip = 1.88 - Math.abs(i) * 0.08;
    addCenteredBox(m, 0.065, 0.46, 0.08, CART_PALETTE.brassBright, cx, 0.34, (1.52 + zTip) * 0.5, 0.56, 0, 0);
  }
  m.box(1.22, 0.08, 0.10, CART_PALETTE.brassAntique, 0, 0.14, 1.58);

  // FRONT POWER BAY (`z = 0.08..1.54`): Burnished Lapis Wainscot + Open-Pillar Brass Engineer Vestibule + Hammered Copper Boiler!
  b.box(1.28, 0.58, 0.94, CART_PALETTE.lapisDeep, 0, 0.62, 0.55);
  b.box(1.26, 0.66, 0.44, CART_PALETTE.travertine, 0, 1.20, 0.30);
  // Open front engineer cab (`z = 0.52..0.98`) framed by brass corner pillars so the tram driver is cleanly visible!
  for (const sx of [-0.58, 0.58]) {
    m.box(0.055, 0.68, 0.055, CART_PALETTE.brassAntique, sx, 1.20, 0.96);
  }
  addDriverSilhouette(b, m, 0.0, 1.20, 0.76, CART_PALETTE.guildTerracotta, 0.92);
  // Streamlined riveted copper boiler cowl protruding forward (`z = 0.96..1.54`) with antique brass bands & sunburst medallion
  addCenteredCyl(m, 0.45, 0.45, 0.62, 10, CART_PALETTE.copperBright, 0, 1.08, 1.24, Math.PI / 2, 0, 0);
  addCenteredCyl(m, 0.24, 0.27, 0.06, 8, CART_PALETTE.brassBright, 0, 1.06, 1.56, Math.PI / 2, 0, 0);
  addCenteredCyl(m, 0.485, 0.485, 0.065, 10, CART_PALETTE.brassBright, 0, 1.08, 1.42, Math.PI / 2, 0, 0);
  addCenteredCyl(m, 0.485, 0.485, 0.065, 10, CART_PALETTE.brassBright, 0, 1.08, 1.10, Math.PI / 2, 0, 0);
  m.box(1.18, 0.44, 0.54, CART_PALETTE.ironDark, 0, 0.62, 1.24);
  // Triple warm brass locomotive headlamps across aerodynamic brow & nose
  addBrassHeadlamp(m, em, 0, 1.54, 1.48, 1.22);
  addBrassHeadlamp(m, em, -0.48, 0.96, 1.54, 0.96);
  addBrassHeadlamp(m, em, 0.48, 0.96, 1.54, 0.96);
  // Twin tall hammered-copper & antique-brass steam stacks rising symmetrically to `y = 2.86`!
  const ventL = addSteamChimney(m, -0.26, 1.46, 1.26, 1.38, 0.095, CART_PALETTE.copperDeep, CART_PALETTE.brassBright);
  const ventR = addSteamChimney(m, 0.26, 1.46, 1.26, 1.38, 0.095, CART_PALETTE.copperDeep, CART_PALETTE.brassBright);

  // ARTICULATED PLEATED BRONZE ACCORDION BELLOWS WAIST (`z = -0.20..0.08`) joining Front & Rear Bays!
  b.box(1.06, 1.22, 0.30, CART_PALETTE.cedarDark, 0, 0.60, -0.06);
  for (const bz of [-0.15, -0.06, 0.03]) {
    m.box(1.14, 1.26, 0.055, CART_PALETTE.brassAntique, 0, 0.59, bz);
  }

  // REAR PASSENGER & FREIGHT BAY (`z = -1.66..-0.20`): Burnished Lapis Lower Panel + Ivory Travertine Upper Clerestory!
  b.box(1.28, 0.58, 1.46, CART_PALETTE.lapisRich, 0, 0.62, -0.93);
  b.box(1.26, 0.66, 1.44, CART_PALETTE.travertine, 0, 1.20, -0.93);
  // Twin warm brass tail rail lanterns (`-Z`)
  addBrassLantern(m, em, -0.44, 0.98, -1.70, 0.78);
  addBrassLantern(m, em, 0.44, 0.98, -1.70, 0.78);

  // Refined cedar/brass moldings & recessed dark-slate mullioned coach windows along BOTH bays (`+0.032u`, ZERO neon-yellow walls!)
  for (const sx of [-0.67, 0.67]) {
    b.box(0.04, 0.14, 0.96, CART_PALETTE.cedarMid, sx, 0.68, 0.55);
    b.box(0.04, 0.14, 1.44, CART_PALETTE.cedarMid, sx, 0.68, -0.93);
    m.box(0.05, 0.075, 0.98, CART_PALETTE.brassAntique, sx, 1.18, 0.55);
    m.box(0.05, 0.075, 0.98, CART_PALETTE.brassAntique, sx, 1.78, 0.55);
    m.box(0.05, 0.075, 1.48, CART_PALETTE.brassAntique, sx, 1.18, -0.93);
    m.box(0.05, 0.075, 1.48, CART_PALETTE.brassAntique, sx, 1.78, -0.93);
    for (const wz of [0.30, -0.54, -0.96, -1.38]) {
      b.box(0.04, 0.38, 0.30, CART_PALETTE.windowSlate, sx, 1.32, wz);
      m.box(0.05, 0.04, 0.34, CART_PALETTE.brassBright, sx, 1.70, wz);
    }
  }

  // Arched aged-verdigris dual roofs + HAMMERED BRASS RIBBED CUPOLA DOME crowning the front-center clerestory!
  addArchedCanopy(b, 0.68, 0.28, 0.98, 0.06, 8, CART_PALETTE.verdigris, 1.86, 0.55);
  addArchedCanopy(b, 0.68, 0.28, 1.48, 0.06, 8, CART_PALETTE.verdigris, 1.86, -0.93);
  // Hammered-brass ribbed cupola with restrained dark-framed clerestory lantern & finial (`y = 2.10..2.94`)
  m.cyl(0.46, 0.48, 0.08, 8, CART_PALETTE.brassAntique, 0, 2.10, 0.52);
  b.cyl(0.39, 0.39, 0.16, 8, CART_PALETTE.windowSlate, 0, 2.18, 0.52);
  em.cyl(0.31, 0.31, 0.10, 8, CART_PALETTE.amberLamp, 0, 2.21, 0.52);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    m.box(0.055, 0.18, 0.055, CART_PALETTE.brassBright, Math.cos(a) * 0.42, 2.17, 0.52 + Math.sin(a) * 0.42);
  }
  m.dome(0.45, 8, CART_PALETTE.goldCupola, 0, 2.34, 0.52, 0.78);
  m.cyl(0.04, 0.08, 0.28, 6, CART_PALETTE.brassBright, 0, 2.68, 0.52);

  // Rear weathered-cedar & antique-brass roof deck framing sculpted commodity freight (barrels, chests, amphorae & sacks!)
  b.box(1.04, 0.07, 1.30, CART_PALETTE.cedarDark, 0, 2.10, -0.93);
  m.box(1.08, 0.06, 1.34, CART_PALETTE.brassAntique, 0, 2.14, -0.93);
  addCargoSacksAndCrates(cg, 0, 2.20, -0.93, 0.94, 0.52, 1.18, "glazed");

  return finalizeCart(10, b, m, cg, em, [ventL, ventR], axles, true, true, [1.72, 3.85]);
}

const CART_BUILDERS: readonly (() => LeveledCartAsset)[] = [
  buildCartL1,
  buildCartL2,
  buildCartL3,
  buildCartL4,
  buildCartL5,
  buildCartL6,
  buildCartL7,
  buildCartL8,
  buildCartL9,
  buildCartL10,
];

/** Build a single leveled Sumer-Steampunk cart asset (`level` clamped to `1..10`). */
export function buildLeveledCart(level: number): LeveledCartAsset {
  const clamped = Math.max(1, Math.min(MAX_CART_LEVEL, Math.round(level)));
  return CART_BUILDERS[clamped - 1]!();
}

/** Build all 10 visually distinct Sumer-Steampunk cart levels (`L1 → L10`) with clean `dispose()`. */
export function buildLeveledCartSet(): LeveledCartSet {
  const levels: LeveledCartAsset[] = CART_BUILDERS.map((fn) => fn());
  return {
    levels,
    get(level: number): LeveledCartAsset {
      const clamped = Math.max(1, Math.min(MAX_CART_LEVEL, Math.round(Number.isFinite(level) ? level : 1)));
      return levels[clamped - 1]!;
    },
    dispose(): void {
      for (let i = 0; i < levels.length; i++) {
        const item = levels[i]!;
        item.body.dispose();
        item.metal.dispose();
        item.cargo.dispose();
        item.emissive?.dispose();
      }
    },
  };
}
