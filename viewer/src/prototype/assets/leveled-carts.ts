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
  /** Warm amber oil lanterns, headlamps, glowing firebox grate & mullioned coach windows (null on L1-L2). */
  readonly emissive: BufferGeometry | null;
  /** Exhaust stack tips `[x, y, z]` in local cart coordinates for rising steam wisps (L6-L10). */
  readonly steamVents: readonly (readonly [number, number, number])[];
  /** Physical local footprint `[width, depth, height]` for grounding & clearance checks. */
  readonly bounds: { readonly width: number; readonly depth: number; readonly height: number };
  /** True for steam-propelled vehicles (`L6..L10`) — enables piston cadence & steam puffs. */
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

/** Curated warm Sumer-Steampunk vehicle material colors (strictly cohesive daylight palette). */
const CART_PALETTE = {
  cedarDark: 0x4b311d,
  cedarMid: 0x764f2f,
  cedarLight: 0xa6794c,
  linenCream: 0xefe7d5,
  linenShade: 0xd9cdb6,
  guildTerracotta: 0xa84d31,
  guildOchre: 0xc8923e,
  basaltDark: 0x3f4045,
  basaltMid: 0x56585f,
  travertine: 0xdccfb8,
  lapisDeep: 0x1b457a,
  lapisRich: 0x295fa0,
  lapisBright: 0x3b78bd,
  verdigris: 0x458678,
  ironDark: 0x4c5159,
  gunmetal: 0x5d626c,
  copperDeep: 0x9c532e,
  copperBright: 0xc26e3d,
  brassAntique: 0xb68a3c,
  brassBright: 0xdba84a,
  goldCupola: 0xe6bb5a,
  amberLamp: 0xffd268,
  fireboxEmber: 0xff822e,
  coachWindow: 0xffd886,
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
 * Crisp spoked wheel grounded cleanly at `y = 0` (`centerY = r`).
 * Spokes are strictly inset inside the tire width & hub stands proud by `+0.035u` -> ZERO Z-fighting!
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
  const spokeHex = opts.spokeHex ?? CART_PALETTE.cedarLight;
  const hubHex = opts.hubHex ?? CART_PALETTE.brassBright;
  const spokeTarget = opts.spokesInMetal || !body ? metal : body;
  // Exact 10-sided decagon flat bottom contact patch resting at y = 0.000!
  const cy = r * Math.cos(Math.PI / 10);

  // Outer tire rim (10-sided wheel drum)
  addCenteredCyl(metal, r, r, thick, 10, rimHex, x, cy, z, 0, 0, Math.PI / 2);

  // Inner rail flange on L9/L10 bogie wheels (offset cleanly inward so zero coplanar clash!)
  if (opts.flangedRail) {
    const inward = x >= 0 ? -1 : 1;
    addCenteredCyl(
      metal,
      r * 1.045,
      r * 1.045,
      0.032,
      10,
      CART_PALETTE.brassBright,
      x + inward * (thick * 0.5 + 0.02),
      cy,
      z,
      0,
      0,
      Math.PI / 2,
    );
  }

  // Crisp proud 3D spokes (`+0.018u` proud of tire cheek -> unmistakable spoked silhouettes & zero Z-fighting!)
  const spokeThick = thick + 0.036;
  const spokeBar = Math.max(0.044, r * 0.15);
  const spokeLen = r * 1.74;
  addCenteredBox(spokeTarget, spokeThick, spokeLen, spokeBar, spokeHex, x, cy, z, 0, 0, 0);
  addCenteredBox(spokeTarget, spokeThick, spokeBar, spokeLen, spokeHex, x, cy, z, 0, 0, 0);
  addCenteredBox(spokeTarget, spokeThick, spokeLen * 0.94, spokeBar * 0.86, spokeHex, x, cy, z, Math.PI / 4, 0, 0);
  addCenteredBox(spokeTarget, spokeThick, spokeLen * 0.94, spokeBar * 0.86, spokeHex, x, cy, z, -Math.PI / 4, 0, 0);

  // Proud central brass/iron axle hub cap extending cleanly beyond spokes
  const sideSign = x >= 0 ? 1 : -1;
  addCenteredCyl(
    metal,
    r * 0.28,
    r * 0.30,
    thick + 0.095,
    6,
    hubHex,
    x + sideSign * 0.018,
    cy,
    z,
    0,
    0,
    Math.PI / 2,
  );
}

/** Add a matched pair of left/right wheels plus connecting under-axle rod. */
function addAxlePair(
  metal: MeshComposer,
  body: MeshComposer | null,
  halfTrack: number,
  z: number,
  r: number,
  thick: number,
  opts: Parameters<typeof addWheel>[6] = {},
): void {
  addWheel(metal, body, -halfTrack, z, r, thick, opts);
  addWheel(metal, body, halfTrack, z, r, thick, opts);
  addCenteredCyl(metal, 0.055, 0.055, halfTrack * 1.92, 6, CART_PALETTE.ironDark, 0, r, z, 0, 0, Math.PI / 2);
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

/** Commodity-tintable cargo sacks & tied freight crates (`PALETTE.whiteRoofBase` -> tinted per good!). */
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
  if (style === "sacks") {
    const r = Math.min(w, d) * 0.26;
    cargo.cyl(r * 0.78, r * 1.02, h * 0.72, 6, W, x - w * 0.22, y, z - d * 0.18);
    cargo.dome(r * 0.78, 6, W, x - w * 0.22, y + h * 0.70, z - d * 0.18, 0.55);
    cargo.cyl(r * 0.76, r * 1.0, h * 0.68, 6, W, x + w * 0.22, y, z - d * 0.14);
    cargo.dome(r * 0.76, 6, W, x + w * 0.22, y + h * 0.66, z - d * 0.14, 0.55);
    cargo.box(w * 0.76, h * 0.58, d * 0.36, W, x, y, z + d * 0.24);
  } else if (style === "crates") {
    cargo.box(w * 0.46, h * 0.68, d * 0.46, W, x - w * 0.24, y, z - d * 0.22);
    cargo.box(w * 0.46, h * 0.68, d * 0.46, W, x + w * 0.24, y, z - d * 0.22);
    cargo.box(w * 0.88, h * 0.56, d * 0.42, W, x, y, z + d * 0.24);
    cargo.box(w * 0.56, h * 0.42, d * 0.42, W, x, y + h * 0.68, z - d * 0.18);
  } else if (style === "glazed") {
    // Stepped tiered guild freight chests with crisp upper crown crate
    cargo.box(w * 0.94, h * 0.64, d * 0.92, W, x, y, z);
    cargo.box(w * 0.72, h * 0.36, d * 0.68, W, x, y + h * 0.64, z - d * 0.04);
  } else {
    // Sloped faceted industrial hopper cargo mound
    cargo.box(w * 0.92, h * 0.48, d * 0.90, W, x, y, z);
    cargo.hipRoof(w * 0.86, h * 0.52, d * 0.84, w * 0.38, d * 0.44, W, x, y + h * 0.48, z);
  }
}

function finalizeCart(
  level: number,
  bodyC: MeshComposer,
  metalC: MeshComposer,
  cargoC: MeshComposer,
  emissiveC: MeshComposer | null,
  steamVents: readonly (readonly [number, number, number])[],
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

  // Two spoked wooden wheels with dark iron rims resting cleanly at y = 0
  addAxlePair(m, b, 0.54, -0.05, 0.33, 0.08, {
    rimHex: CART_PALETTE.ironDark,
    spokeHex: CART_PALETTE.cedarDark,
    hubHex: CART_PALETTE.ironDark,
  });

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

  return finalizeCart(1, b, m, cg, null, [], false, false, [1.25, 2.25]);
}

/** L2: Oxen Plank Cart — heavy cedar freight bed, tall iron-banded wheels, side stakes & wooden yoke. */
function buildCartL2(): LeveledCartAsset {
  const b = new MeshComposer();
  const m = new MeshComposer();
  const cg = new MeshComposer();

  // Tall heavy iron-banded spoked wheels
  addAxlePair(m, b, 0.62, -0.18, 0.44, 0.10, {
    rimHex: CART_PALETTE.ironDark,
    spokeHex: CART_PALETTE.cedarDark,
    hubHex: CART_PALETTE.brassAntique,
  });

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

  return finalizeCart(2, b, m, cg, null, [], false, false, [1.45, 2.75]);
}

/** L3: Canvas Merchant Wagon — 4-wheel carriage with arched ribbed linen canopy & hanging brass oil lantern. */
function buildCartL3(): LeveledCartAsset {
  const b = new MeshComposer();
  const m = new MeshComposer();
  const cg = new MeshComposer();
  const em = new MeshComposer();

  // 4-wheel steering carriage layout: smaller front wheels + taller rear wheels
  addAxlePair(m, b, 0.60, 0.68, 0.32, 0.09, { rimHex: CART_PALETTE.ironDark, hubHex: CART_PALETTE.brassAntique });
  addAxlePair(m, b, 0.63, -0.64, 0.43, 0.10, { rimHex: CART_PALETTE.ironDark, hubHex: CART_PALETTE.brassAntique });

  // Underslung wooden reach frame & deep plank wagon box
  b.box(0.46, 0.10, 1.48, CART_PALETTE.cedarDark, 0, 0.38, 0.02);
  b.box(1.10, 0.42, 1.98, CART_PALETTE.cedarMid, 0, 0.48, -0.06);
  // Proud cedar side trim strips (+0.032u clearance)
  for (const sx of [-0.57, 0.57]) {
    b.box(0.05, 0.08, 2.02, CART_PALETTE.cedarDark, sx, 0.84, -0.06);
  }
  // Elevated driver bench seat at front (+Z) + hitch shafts
  b.box(1.06, 0.14, 0.34, CART_PALETTE.cedarLight, 0, 0.90, 0.92);
  b.box(0.96, 0.18, 0.07, CART_PALETTE.cedarDark, 0, 1.04, 0.78);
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

  return finalizeCart(3, b, m, cg, em, [], false, false, [1.50, 2.95]);
}

/** L4: Painted Guild Dray — four-wheel terracotta-and-ochre freighter with glazed commodity chests & side lamps. */
function buildCartL4(): LeveledCartAsset {
  const b = new MeshComposer();
  const m = new MeshComposer();
  const cg = new MeshComposer();
  const em = new MeshComposer();

  // Four stout dual-axle iron-rimmed wheels with brass hub caps
  addAxlePair(m, b, 0.64, 0.74, 0.36, 0.10, { rimHex: CART_PALETTE.ironDark, hubHex: CART_PALETTE.brassBright });
  addAxlePair(m, b, 0.64, -0.68, 0.42, 0.11, { rimHex: CART_PALETTE.ironDark, hubHex: CART_PALETTE.brassBright });

  // Heavy painted guild chassis: dark cedar frame + terracotta/ochre recessed side panels
  b.box(1.12, 0.14, 2.18, CART_PALETTE.cedarDark, 0, 0.42, 0.02);
  b.box(1.16, 0.44, 1.96, CART_PALETTE.guildTerracotta, 0, 0.56, -0.06);
  for (const sx of [-0.61, 0.61]) {
    // Painted ochre inset panel & proud brass corner strapping (+0.032u)
    b.box(0.04, 0.28, 1.62, CART_PALETTE.guildOchre, sx, 0.64, -0.06);
    m.box(0.045, 0.46, 0.12, CART_PALETTE.brassAntique, sx, 0.55, 0.84);
    m.box(0.045, 0.46, 0.12, CART_PALETTE.brassAntique, sx, 0.55, -0.96);
  }

  // Elevated guild driver box with brass foot-guard rail & curved sun-visor hood
  b.box(1.10, 0.46, 0.52, CART_PALETTE.cedarMid, 0, 0.56, 0.96);
  b.box(1.16, 0.08, 0.58, CART_PALETTE.travertine, 0, 1.02, 0.96);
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

  return finalizeCart(4, b, m, cg, em, [], false, false, [1.56, 3.05]);
}

/** L5: Bronze-Banded Freighter — geared mid-axle, riveted copper corner plates, brass leaf-springs & cab bulkhead. */
function buildCartL5(): LeveledCartAsset {
  const b = new MeshComposer();
  const m = new MeshComposer();
  const cg = new MeshComposer();
  const em = new MeshComposer();

  // Four geared-axle heavy spoked wheels (all metalwork spokes!)
  addAxlePair(m, null, 0.65, 0.80, 0.38, 0.11, {
    rimHex: CART_PALETTE.ironDark,
    spokeHex: CART_PALETTE.brassAntique,
    hubHex: CART_PALETTE.brassBright,
    spokesInMetal: true,
  });
  addAxlePair(m, null, 0.66, -0.74, 0.46, 0.12, {
    rimHex: CART_PALETTE.ironDark,
    spokeHex: CART_PALETTE.brassAntique,
    hubHex: CART_PALETTE.brassBright,
    spokesInMetal: true,
  });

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

  // Half-timbered & bronze-capped elevated driver cab bulkhead at front (+Z)
  b.box(1.12, 0.86, 0.66, CART_PALETTE.cedarMid, 0, 0.66, 0.86);
  m.box(1.22, 0.09, 0.78, CART_PALETTE.copperDeep, 0, 1.52, 0.86);
  b.hipRoof(1.20, 0.24, 0.76, 0.72, 0.32, CART_PALETTE.verdigris, 0, 1.61, 0.86);
  // Twin warm amber carriage headlamps mounted cleanly proud on front cab corners
  for (const sx of [-0.46, 0.46]) {
    addBrassLantern(m, em, sx, 1.12, 1.24, 0.92);
  }

  // Tall commodity-tinted freight bin load
  addCargoSacksAndCrates(cg, 0, 1.08, -0.32, 1.00, 0.78, 1.46, "glazed");

  return finalizeCart(5, b, m, cg, em, [], false, false, [1.60, 3.15]);
}

/** L6: Pressurized Boiler Cart — first steam hauler with upright riveted copper boiler & slender brass chimney! */
function buildCartL6(): LeveledCartAsset {
  const b = new MeshComposer();
  const m = new MeshComposer();
  const cg = new MeshComposer();
  const em = new MeshComposer();

  // Front steering wheels + heavy geared steam-drive rear wheels
  addAxlePair(m, null, 0.62, 0.86, 0.34, 0.10, {
    rimHex: CART_PALETTE.ironDark,
    spokeHex: CART_PALETTE.brassAntique,
    hubHex: CART_PALETTE.brassBright,
    spokesInMetal: true,
  });
  addAxlePair(m, null, 0.66, -0.76, 0.48, 0.13, {
    rimHex: CART_PALETTE.ironDark,
    spokeHex: CART_PALETTE.copperBright,
    hubHex: CART_PALETTE.brassBright,
    spokesInMetal: true,
  });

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

  return finalizeCart(6, b, m, cg, em, [vent], true, false, [1.62, 3.20]);
}

/** L7: Sumer Steam-Carriage — horizontal riveted brass boiler, spoked flywheels, copper cab & dual amber headlamps! */
function buildCartL7(): LeveledCartAsset {
  const b = new MeshComposer();
  const m = new MeshComposer();
  const cg = new MeshComposer();
  const em = new MeshComposer();

  // Four ornate spoked brass-and-iron steam-carriage wheels
  addAxlePair(m, null, 0.63, 0.94, 0.36, 0.10, {
    rimHex: CART_PALETTE.ironDark,
    spokeHex: CART_PALETTE.brassBright,
    hubHex: CART_PALETTE.brassBright,
    spokesInMetal: true,
  });
  addAxlePair(m, null, 0.67, -0.82, 0.50, 0.13, {
    rimHex: CART_PALETTE.ironDark,
    spokeHex: CART_PALETTE.brassBright,
    hubHex: CART_PALETTE.goldCupola,
    spokesInMetal: true,
  });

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

  // Travertine-and-timber arched driver canopy + rear commodity cargo bed
  b.box(1.18, 0.52, 1.36, CART_PALETTE.travertine, 0, 0.66, -0.62);
  for (const sx of [-0.56, 0.56]) {
    m.box(0.06, 0.88, 0.06, CART_PALETTE.brassAntique, sx, 1.16, 0.02);
    m.box(0.06, 0.88, 0.06, CART_PALETTE.brassAntique, sx, 1.16, -0.58);
  }
  addArchedCanopy(m, 0.64, 0.24, 0.82, 0.055, 8, CART_PALETTE.copperDeep, 2.02, -0.28);
  addCargoSacksAndCrates(cg, 0, 1.18, -0.78, 1.02, 0.72, 1.02, "glazed");

  return finalizeCart(7, b, m, cg, em, [vent], true, false, [1.66, 3.35]);
}

/** L8: Armored Foundry Traction — basalt-and-brass twin-piston traction engine with glowing firebox & twin stacks! */
function buildCartL8(): LeveledCartAsset {
  const b = new MeshComposer();
  const m = new MeshComposer();
  const cg = new MeshComposer();
  const em = new MeshComposer();

  // Wide heavy foundry traction drive wheels (`r = 0.52`) + beefy front traction rollers
  addAxlePair(m, null, 0.64, 1.00, 0.38, 0.15, {
    rimHex: CART_PALETTE.gunmetal,
    spokeHex: CART_PALETTE.brassAntique,
    hubHex: CART_PALETTE.brassBright,
    spokesInMetal: true,
  });
  addAxlePair(m, null, 0.68, -0.84, 0.52, 0.16, {
    rimHex: CART_PALETTE.gunmetal,
    spokeHex: CART_PALETTE.brassAntique,
    hubHex: CART_PALETTE.goldCupola,
    spokesInMetal: true,
  });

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

  // Enclosed stepped basalt-and-copper driver cab (`z = -0.18`) + glowing amber cab windows + rear foundry hopper!
  b.box(1.22, 1.16, 0.68, CART_PALETTE.basaltDark, 0, 0.70, -0.18);
  m.box(1.30, 0.10, 0.78, CART_PALETTE.copperBright, 0, 1.86, -0.18);
  b.hipRoof(1.26, 0.28, 0.74, 0.76, 0.36, CART_PALETTE.copperDeep, 0, 1.96, -0.18);
  for (const sx of [-0.64, 0.64]) {
    em.box(0.04, 0.34, 0.36, CART_PALETTE.coachWindow, sx, 1.32, -0.18);
  }

  // Rear armored bolted foundry cargo hopper (`z = -0.94`)
  b.box(1.22, 0.56, 0.94, CART_PALETTE.basaltMid, 0, 0.70, -0.94);
  m.box(1.28, 0.08, 0.98, CART_PALETTE.brassAntique, 0, 1.24, -0.94);
  addCargoSacksAndCrates(cg, 0, 1.30, -0.94, 1.06, 0.66, 0.82, "hopper");

  return finalizeCart(8, b, m, cg, em, [ventL, ventR], true, false, [1.72, 3.45]);
}

/** L9: Lapis Guild Rail-Coach — glazed cobalt-lapis freight coach, ribbed brass cowcatcher, 6 rail wheels & twin stacks! */
function buildCartL9(): LeveledCartAsset {
  const b = new MeshComposer();
  const m = new MeshComposer();
  const cg = new MeshComposer();
  const em = new MeshComposer();

  // 6 flanged brass-rimmed rail bogie wheels (`±0.62u` track gauge aligns with 3D tramway rails!) + side coupling rods
  for (const wz of [1.02, 0.02, -0.98]) {
    addAxlePair(m, null, 0.62, wz, 0.36, 0.10, {
      rimHex: CART_PALETTE.ironDark,
      spokeHex: CART_PALETTE.brassBright,
      hubHex: CART_PALETTE.goldCupola,
      spokesInMetal: true,
      flangedRail: true,
    });
  }
  for (const sx of [-0.69, 0.69]) {
    m.box(0.055, 0.075, 2.18, CART_PALETTE.brassBright, sx, 0.36, 0.02);
  }

  // Sleek dark-iron rail chassis sill + pointed RIBBED BRASS COWCATCHER sweeping cleanly at nose (`+Z`)!
  m.box(1.26, 0.18, 2.94, CART_PALETTE.ironDark, 0, 0.44, 0.02);
  // Swept wedge cowcatcher prow (`z = 1.48..1.84`)
  for (let i = -2; i <= 2; i++) {
    const cx = i * 0.22;
    const zTip = 1.82 - Math.abs(i) * 0.08;
    addCenteredBox(m, 0.065, 0.44, 0.08, CART_PALETTE.brassBright, cx, 0.34, (1.48 + zTip) * 0.5, 0.56, 0, 0);
  }
  m.box(1.20, 0.08, 0.10, CART_PALETTE.brassAntique, 0, 0.14, 1.54);

  // Forward riveted copper steam boiler hood (`z = 0.72..1.42`) + brass medallion + twin brass-collared chimneys!
  addCenteredCyl(m, 0.42, 0.42, 0.86, 10, CART_PALETTE.copperDeep, 0, 1.06, 1.04, Math.PI / 2, 0, 0);
  addCenteredCyl(m, 0.22, 0.25, 0.06, 8, CART_PALETTE.goldCupola, 0, 1.04, 1.49, Math.PI / 2, 0, 0);
  addCenteredCyl(m, 0.455, 0.455, 0.07, 10, CART_PALETTE.brassBright, 0, 1.06, 1.24, Math.PI / 2, 0, 0);
  addCenteredCyl(m, 0.455, 0.455, 0.07, 10, CART_PALETTE.brassBright, 0, 1.06, 0.84, Math.PI / 2, 0, 0);
  const ventFront = addSteamChimney(m, 0, 1.44, 1.26, 1.24, 0.105, CART_PALETTE.ironDark, CART_PALETTE.brassBright);
  const ventMid = addSteamChimney(m, 0, 1.46, 0.78, 1.12, 0.095, CART_PALETTE.ironDark, CART_PALETTE.brassAntique);
  // Grand central locomotive cyclops headlamp atop smokebox brow + twin lower flank bumper lamps
  addBrassHeadlamp(m, em, 0, 1.46, 1.48, 1.26);
  addBrassHeadlamp(m, em, -0.46, 0.72, 1.50, 0.88);
  addBrassHeadlamp(m, em, 0.46, 0.72, 1.50, 0.88);

  // GLAZED COBALT-LAPIS COACH BODY (`z = -1.36..0.64`) with gilded brass belt-frieze & glowing amber windows!
  b.box(1.28, 1.22, 1.98, CART_PALETTE.lapisDeep, 0, 0.62, -0.36);
  // Proud lighter lapis upper panels & gilded brass cuneiform cornice strips (`+0.032u`)
  for (const sx of [-0.67, 0.67]) {
    b.box(0.04, 0.44, 1.88, CART_PALETTE.lapisRich, sx, 0.72, -0.36);
    m.box(0.05, 0.075, 2.02, CART_PALETTE.brassBright, sx, 1.20, -0.36);
    m.box(0.05, 0.075, 2.02, CART_PALETTE.brassBright, sx, 1.76, -0.36);
    // 3 warm glowing arched amber coach windows per flank
    for (const wz of [-0.94, -0.36, 0.22]) {
      em.box(0.04, 0.38, 0.36, CART_PALETTE.coachWindow, sx, 1.32, wz);
    }
  }
  // Arched copper-verdigris coach roof + elevated commodity-tinted freight clerestory deck!
  addArchedCanopy(b, 0.68, 0.28, 2.04, 0.06, 8, CART_PALETTE.verdigris, 1.84, -0.36);
  m.box(0.98, 0.08, 1.56, CART_PALETTE.brassAntique, 0, 2.08, -0.36);
  addCargoSacksAndCrates(cg, 0, 2.16, -0.36, 0.88, 0.44, 1.36, "glazed");

  return finalizeCart(9, b, m, cg, em, [ventFront, ventMid], true, true, [1.68, 3.60]);
}

/** L10: Apex Articulated Steam-Tram — dual-bay copper-and-lapis steam-tram, pleated bellows waist, gilded cupola dome & rail lanterns! */
function buildCartL10(): LeveledCartAsset {
  const b = new MeshComposer();
  const m = new MeshComposer();
  const cg = new MeshComposer();
  const em = new MeshComposer();

  // Two 4-wheel flanged brass rail bogie trucks (`±0.62u` track gauge) — front bay & rear bay!
  for (const wz of [1.14, 0.44, -0.58, -1.28]) {
    addAxlePair(m, null, 0.62, wz, 0.35, 0.10, {
      rimHex: CART_PALETTE.ironDark,
      spokeHex: CART_PALETTE.goldCupola,
      hubHex: CART_PALETTE.goldCupola,
      spokesInMetal: true,
      flangedRail: true,
    });
  }
  // Gleaming brass bogie side-frames linking each 4-wheel truck
  for (const sx of [-0.69, 0.69]) {
    m.box(0.055, 0.08, 0.92, CART_PALETTE.brassBright, sx, 0.36, 0.79);
    m.box(0.055, 0.08, 0.92, CART_PALETTE.brassBright, sx, 0.36, -0.93);
  }

  // Continuous articulated chassis sills + sweeping GILDED BRASS COWCATCHER prow (`+Z`)
  m.box(1.26, 0.18, 1.48, CART_PALETTE.ironDark, 0, 0.44, 0.80);
  m.box(1.26, 0.18, 1.46, CART_PALETTE.ironDark, 0, 0.44, -0.94);
  for (let i = -2; i <= 2; i++) {
    const cx = i * 0.23;
    const zTip = 1.88 - Math.abs(i) * 0.08;
    addCenteredBox(m, 0.065, 0.46, 0.08, CART_PALETTE.goldCupola, cx, 0.34, (1.52 + zTip) * 0.5, 0.56, 0, 0);
  }
  m.box(1.22, 0.08, 0.10, CART_PALETTE.brassBright, 0, 0.14, 1.58);

  // FRONT POWER BAY (`z = 0.08..1.54`): Glazed Lapis Cabin + Streamlined Copper Boiler Nose + Twin Stacks + Triple Lanterns!
  b.box(1.28, 1.24, 0.94, CART_PALETTE.lapisDeep, 0, 0.62, 0.55);
  // Streamlined riveted copper boiler cowl protruding forward (`z = 0.96..1.54`) with proud brass bands & sunburst medallion
  addCenteredCyl(m, 0.45, 0.45, 0.62, 10, CART_PALETTE.copperBright, 0, 1.08, 1.24, Math.PI / 2, 0, 0);
  addCenteredCyl(m, 0.24, 0.27, 0.06, 8, CART_PALETTE.goldCupola, 0, 1.06, 1.56, Math.PI / 2, 0, 0);
  addCenteredCyl(m, 0.485, 0.485, 0.065, 10, CART_PALETTE.goldCupola, 0, 1.08, 1.42, Math.PI / 2, 0, 0);
  addCenteredCyl(m, 0.485, 0.485, 0.065, 10, CART_PALETTE.goldCupola, 0, 1.08, 1.10, Math.PI / 2, 0, 0);
  m.box(1.18, 0.44, 0.54, CART_PALETTE.ironDark, 0, 0.62, 1.24);
  // Triple prominent warm amber locomotive headlamps across the aerodynamic brow & nose
  addBrassHeadlamp(m, em, 0, 1.54, 1.48, 1.32);
  addBrassHeadlamp(m, em, -0.48, 0.96, 1.54, 1.04);
  addBrassHeadlamp(m, em, 0.48, 0.96, 1.54, 1.04);
  // Twin tall gilded brass-crowned steam stacks rising symmetrically to `y = 2.86`!
  const ventL = addSteamChimney(m, -0.26, 1.46, 1.26, 1.38, 0.095, CART_PALETTE.copperDeep, CART_PALETTE.goldCupola);
  const ventR = addSteamChimney(m, 0.26, 1.46, 1.26, 1.38, 0.095, CART_PALETTE.copperDeep, CART_PALETTE.goldCupola);

  // ARTICULATED PLEATED BRONZE ACCORDION BELLOWS WAIST (`z = -0.20..0.08`) joining Front & Rear Bays!
  b.box(1.06, 1.22, 0.30, CART_PALETTE.basaltDark, 0, 0.60, -0.06);
  for (const bz of [-0.15, -0.06, 0.03]) {
    m.box(1.14, 1.26, 0.055, CART_PALETTE.brassAntique, 0, 0.59, bz);
  }

  // REAR GILDED PASSENGER & FREIGHT BAY (`z = -1.66..-0.20`): Lapis-and-Copper Coach + Gilded Cupola Dome!
  b.box(1.28, 1.24, 1.46, CART_PALETTE.lapisRich, 0, 0.62, -0.93);
  // Twin warm amber tail rail lanterns (`-Z`)
  addBrassLantern(m, em, -0.44, 0.98, -1.70, 0.80);
  addBrassLantern(m, em, 0.44, 0.98, -1.70, 0.80);

  // Continuous gilded brass trim moldings & warm glowing mullioned amber tram windows along BOTH bays (`+0.032u`)
  for (const sx of [-0.67, 0.67]) {
    m.box(0.05, 0.08, 0.98, CART_PALETTE.goldCupola, sx, 1.18, 0.55);
    m.box(0.05, 0.08, 0.98, CART_PALETTE.goldCupola, sx, 1.78, 0.55);
    m.box(0.05, 0.08, 1.48, CART_PALETTE.goldCupola, sx, 1.18, -0.93);
    m.box(0.05, 0.08, 1.48, CART_PALETTE.goldCupola, sx, 1.78, -0.93);
    for (const wz of [0.34, 0.76, -0.54, -0.96, -1.38]) {
      em.box(0.04, 0.38, 0.30, CART_PALETTE.coachWindow, sx, 1.32, wz);
    }
  }

  // Arched copper-and-verdigris dual roofs + iconic GILDED RIBBED CUPOLA DOME crowning the front-center clerestory!
  addArchedCanopy(b, 0.68, 0.28, 0.98, 0.06, 8, CART_PALETTE.verdigris, 1.86, 0.55);
  addArchedCanopy(b, 0.68, 0.28, 1.48, 0.06, 8, CART_PALETTE.verdigris, 1.86, -0.93);
  // Gilded Sumerian ribbed cupola dome with glowing clerestory drum & lantern finial (`y = 2.10..2.94`)
  m.cyl(0.46, 0.48, 0.08, 8, CART_PALETTE.brassBright, 0, 2.10, 0.52);
  em.cyl(0.39, 0.39, 0.16, 8, CART_PALETTE.amberLamp, 0, 2.18, 0.52);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    m.box(0.055, 0.18, 0.055, CART_PALETTE.brassAntique, Math.cos(a) * 0.42, 2.17, 0.52 + Math.sin(a) * 0.42);
  }
  m.dome(0.45, 8, CART_PALETTE.goldCupola, 0, 2.34, 0.52, 0.78);
  m.cyl(0.04, 0.08, 0.28, 6, CART_PALETTE.goldCupola, 0, 2.68, 0.52);

  // Rear panoramic brass-framed commodity freight compartment (`cargo`) cleanly visible from all angles!
  m.box(1.06, 0.08, 1.32, CART_PALETTE.goldCupola, 0, 2.10, -0.93);
  addCargoSacksAndCrates(cg, 0, 2.18, -0.93, 0.94, 0.50, 1.18, "glazed");

  return finalizeCart(10, b, m, cg, em, [ventL, ventR], true, true, [1.72, 3.85]);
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
