// Procedural KayKit-style low-poly geometry builder.
//
// Solid architectural parts (Winery, Guild Hall, outer-ring Signal Tower, and all building level add-ons) are UV-mapped
// directly onto the real KayKit `hexagons_medieval.png` texture atlas (using the exact same `this.solid` / `this.asleep`
// materials as `building_home_A_*` and `building_workshop_*`). This guarantees pixel-identical roof hues, plaster,
// slate stone, and chestnut-brown timber trim with zero color drift, while still batching cleanly via InstancedMesh.
// Self-lit accents (glowing beacon crystals, amber fire flames, lanterns, and wildflowers) use a lightweight luminous part.

import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, DodecahedronGeometry,
  Matrix4, MeshBasicMaterial, MeshLambertMaterial, OctahedronGeometry, Quaternion, Vector3, type Material,
} from "three";
import { ROOFS, type Roof } from "./looks";

export interface CraftedPart {
  geometry: BufferGeometry;
  material: Material;
  asleep?: Material;
  glow?: boolean;
}

export interface CraftMaterials {
  atlas: Material;
  atlasAsleep: Material;
  vertexSolid: MeshLambertMaterial;
  vertexAsleep: MeshLambertMaterial;
  glow: MeshBasicMaterial;
}

/** Optional external KayKit atlas materials passed from `CityScene` so procedural buildings share the exact GLTF texture. */
export interface AtlasMaterials {
  solid: Material;
  asleep: Material;
}

export function createCraftMaterials(atlas?: AtlasMaterials): CraftMaterials {
  const vertexSolid = new MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const vertexAsleep = new MeshLambertMaterial({ vertexColors: true, flatShading: true, transparent: true, opacity: 0.62 });
  return {
    atlas: atlas?.solid ?? vertexSolid,
    atlasAsleep: atlas?.asleep ?? vertexAsleep,
    vertexSolid,
    vertexAsleep,
    glow: new MeshBasicMaterial({ vertexColors: true }),
  };
}

// ---------------------------------------------------------------- exact KayKit `hexagons_medieval.png` UV swatches
// Sampled directly from `building_home_A_{red,blue,yellow,green}.gltf` & `building_workshop_red.gltf`
// (glTF UV convention: flipY = false, v = 0 top, v = 1 bottom). Each entry is [u, vTop, vBottom] so vertical faces
// pick up the same subtle vertical shading gradient as real KayKit buildings.
type Swatch = readonly [number, number, number];

const ROOF_UV: Record<Roof, Swatch> = {
  blue: [0.063, 0.831, 0.921],
  red: [0.188, 0.831, 0.921],
  yellow: [0.313, 0.831, 0.921],
  green: [0.438, 0.831, 0.921],
};

const UV = {
  // Exact `home_A` & `workshop` chestnut timber brown (beams, corner framing, bargeboards, doors)
  woodLight: [0.688, 0.055, 0.115] as Swatch,
  wood: [0.818, 0.085, 0.175] as Swatch,
  woodDark: [0.818, 0.185, 0.235] as Swatch,
  // Exact KayKit warm cream plaster stucco
  plaster: [0.688, 0.530, 0.595] as Swatch,
  plasterWarm: [0.688, 0.785, 0.855] as Swatch,
  // Exact `home_A` & `workshop` cool-warm slate masonry stone
  stoneLight: [0.188, 0.075, 0.155] as Swatch,
  stone: [0.308, 0.070, 0.165] as Swatch,
  stoneDark: [0.432, 0.095, 0.175] as Swatch,
  // Iron, brass/gold, terracotta brick, thatch, canvas, cloth, foliage, and burgundy wine grapes
  iron: [0.562, 0.090, 0.170] as Swatch,
  brass: [0.438, 0.285, 0.365] as Swatch,
  gold: [0.562, 0.780, 0.840] as Swatch,
  terracotta: [0.938, 0.085, 0.165] as Swatch,
  brick: [0.938, 0.145, 0.215] as Swatch,
  thatch: [0.438, 0.295, 0.395] as Swatch,
  canvas: [0.688, 0.300, 0.390] as Swatch,
  clothTeal: [0.062, 0.285, 0.395] as Swatch,
  clothCream: [0.688, 0.535, 0.610] as Swatch,
  leaf: [0.562, 0.335, 0.415] as Swatch,
  leafDark: [0.562, 0.415, 0.475] as Swatch,
  grape: [0.812, 0.690, 0.730] as Swatch,
  grapeBright: [0.812, 0.640, 0.700] as Swatch,
  cyanDim: [0.188, 0.390, 0.465] as Swatch,
} as const;

// Self-lit glow/accent colors (rendered via `MeshBasicMaterial({ vertexColors: true })` so beacons & lanterns shine).
const GLOW = {
  lantern: 0xffe694,
  amberFlame: 0xffa62b,
  amberCore: 0xfff099,
  cyanCrystal: 0x52e5ff,
  cyanCore: 0xcbf8ff,
  pulseGlow: 0xfff6c4,
  brokenRed: 0xe03a2f,
} as const;

// ---------------------------------------------------------------- geometry builder

interface AtlasBuf {
  pos: Float32Array;
  uv: Float32Array;
}

interface ColorBuf {
  pos: Float32Array;
  col: Float32Array;
}

const _mat = new Matrix4();
const _pos = new Vector3();
const _quat = new Quaternion();
const _scl = new Vector3();
const _axisX = new Vector3(1, 0, 0);
const _axisY = new Vector3(0, 1, 0);
const _axisZ = new Vector3(0, 0, 1);
const _tmpQ = new Quaternion();
const _color = new Color();

function stampAtlas(
  base: BufferGeometry,
  swatch: Swatch,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1,
): AtlasBuf {
  const g = base.index ? base.toNonIndexed() : base.clone();
  _quat.identity();
  if (ry) _quat.multiply(_tmpQ.setFromAxisAngle(_axisY, ry));
  if (rx) _quat.multiply(_tmpQ.setFromAxisAngle(_axisX, rx));
  if (rz) _quat.multiply(_tmpQ.setFromAxisAngle(_axisZ, rz));
  _mat.compose(_pos.set(x, y, z), _quat, _scl.set(sx, sy, sz));
  g.applyMatrix4(_mat);
  const p = g.getAttribute("position") as BufferAttribute;
  const pos = new Float32Array(p.array as Float32Array);
  const count = pos.length / 3;
  // Find local vertical range so each piece gently samples the swatch's vertical gradient (lighter on top, richer below).
  let minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < count; i++) {
    const py = pos[i * 3 + 1]!;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }
  const spanY = Math.max(1e-4, maxY - minY);
  const uv = new Float32Array(count * 2);
  const [u, vTop, vBot] = swatch;
  for (let i = 0; i < count; i++) {
    const t = Math.max(0, Math.min(1, (pos[i * 3 + 1]! - minY) / spanY));
    uv[i * 2] = u;
    uv[i * 2 + 1] = vBot + (vTop - vBot) * t;
  }
  g.dispose();
  return { pos, uv };
}

function stampColor(
  base: BufferGeometry,
  hex: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1,
): ColorBuf {
  const g = base.index ? base.toNonIndexed() : base.clone();
  _quat.identity();
  if (ry) _quat.multiply(_tmpQ.setFromAxisAngle(_axisY, ry));
  if (rx) _quat.multiply(_tmpQ.setFromAxisAngle(_axisX, rx));
  if (rz) _quat.multiply(_tmpQ.setFromAxisAngle(_axisZ, rz));
  _mat.compose(_pos.set(x, y, z), _quat, _scl.set(sx, sy, sz));
  g.applyMatrix4(_mat);
  const p = g.getAttribute("position") as BufferAttribute;
  const pos = new Float32Array(p.array as Float32Array);
  const count = pos.length / 3;
  const col = new Float32Array(count * 3);
  _color.setHex(hex);
  for (let i = 0; i < count; i++) {
    col[i * 3] = _color.r;
    col[i * 3 + 1] = _color.g;
    col[i * 3 + 2] = _color.b;
  }
  g.dispose();
  return { pos, col };
}

function mergeAtlas(list: AtlasBuf[]): BufferGeometry {
  let total = 0;
  for (const b of list) total += b.pos.length;
  const pos = new Float32Array(total);
  const uv = new Float32Array((total / 3) * 2);
  let pOff = 0, uOff = 0;
  for (const b of list) {
    pos.set(b.pos, pOff);
    uv.set(b.uv, uOff);
    pOff += b.pos.length;
    uOff += b.uv.length;
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3));
  g.setAttribute("uv", new BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

function mergeColor(list: ColorBuf[]): BufferGeometry {
  let total = 0;
  for (const b of list) total += b.pos.length;
  const pos = new Float32Array(total);
  const col = new Float32Array(total);
  let off = 0;
  for (const b of list) {
    pos.set(b.pos, off);
    col.set(b.col, off);
    off += b.pos.length;
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3));
  g.setAttribute("color", new BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

class Builder {
  private atlas: AtlasBuf[] = [];
  private glow: ColorBuf[] = [];
  private vsolid: ColorBuf[] = [];

  private pushAtlas(base: BufferGeometry, swatch: Swatch, x: number, y: number, z: number,
    rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    this.atlas.push(stampAtlas(base, swatch, x, y, z, rx, ry, rz, sx, sy, sz));
    base.dispose();
  }

  private pushGlow(base: BufferGeometry, hex: number, x: number, y: number, z: number,
    rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    this.glow.push(stampColor(base, hex, x, y, z, rx, ry, rz, sx, sy, sz));
    base.dispose();
  }

  private pushVertexSolid(base: BufferGeometry, hex: number, x: number, y: number, z: number,
    rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    this.vsolid.push(stampColor(base, hex, x, y, z, rx, ry, rz, sx, sy, sz));
    base.dispose();
  }

  box(w: number, h: number, d: number, swatch: Swatch, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
    this.pushAtlas(new BoxGeometry(w, h, d), swatch, x, y, z, rx, ry, rz);
  }

  glowBox(w: number, h: number, d: number, hex: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
    this.pushGlow(new BoxGeometry(w, h, d), hex, x, y, z, rx, ry, rz);
  }

  cyl(rt: number, rb: number, h: number, seg: number, swatch: Swatch, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
    this.pushAtlas(new CylinderGeometry(rt, rb, h, seg), swatch, x, y, z, rx, ry, rz);
  }

  glowCyl(rt: number, rb: number, h: number, seg: number, hex: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
    this.pushGlow(new CylinderGeometry(rt, rb, h, seg), hex, x, y, z, rx, ry, rz);
  }

  cone(r: number, h: number, seg: number, swatch: Swatch, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
    this.pushAtlas(new ConeGeometry(r, h, seg), swatch, x, y, z, rx, ry, rz);
  }

  glowCone(r: number, h: number, seg: number, hex: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
    this.pushGlow(new ConeGeometry(r, h, seg), hex, x, y, z, rx, ry, rz);
  }

  oct(r: number, swatch: Swatch, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, ry = 0) {
    this.pushAtlas(new OctahedronGeometry(r, 0), swatch, x, y, z, 0, ry, 0, sx, sy, sz);
  }

  glowOct(r: number, hex: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, ry = 0) {
    this.pushGlow(new OctahedronGeometry(r, 0), hex, x, y, z, 0, ry, 0, sx, sy, sz);
  }

  dodec(r: number, swatch: Swatch, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) {
    this.pushAtlas(new DodecahedronGeometry(r, 0), swatch, x, y, z, 0, 0, 0, sx, sy, sz);
  }

  colorDodec(r: number, hex: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) {
    this.pushVertexSolid(new DodecahedronGeometry(r, 0), hex, x, y, z, 0, 0, 0, sx, sy, sz);
  }

  colorCyl(rt: number, rb: number, h: number, seg: number, hex: number, x: number, y: number, z: number, ry = 0) {
    this.pushVertexSolid(new CylinderGeometry(rt, rb, h, seg), hex, x, y, z, 0, ry, 0);
  }

  /** Pitched gable roof oriented along the Z axis (ridge along Z, slopes facing ±X) or X axis (`alongX`). */
  gable(w: number, h: number, d: number, swatch: Swatch, x: number, y: number, z: number, alongX = false) {
    const len = alongX ? w : d;
    const span = alongX ? d : w;
    const g = new CylinderGeometry(span * 0.58, span * 0.58, len, 3);
    g.rotateZ(Math.PI / 2);
    g.rotateX(Math.PI / 6);
    if (!alongX) g.rotateY(Math.PI / 2);
    const sy = h / (span * 0.58 * 1.5);
    this.pushAtlas(g, swatch, x, y + h * 0.34, z, 0, 0, 0, 1, sy, 1);
  }

  finish(mats: CraftMaterials, owned: { dispose(): void }[]): CraftedPart[] {
    const parts: CraftedPart[] = [];
    if (this.atlas.length) {
      const geometry = mergeAtlas(this.atlas);
      owned.push(geometry);
      parts.push({ geometry, material: mats.atlas, asleep: mats.atlasAsleep });
    }
    if (this.vsolid.length) {
      const geometry = mergeColor(this.vsolid);
      owned.push(geometry);
      parts.push({ geometry, material: mats.vertexSolid, asleep: mats.vertexAsleep });
    }
    if (this.glow.length) {
      const geometry = mergeColor(this.glow);
      owned.push(geometry);
      parts.push({ geometry, material: mats.glow, asleep: mats.vertexAsleep, glow: true });
    }
    return parts;
  }
}

// ---------------------------------------------------------------- 1. Custom Guild Hall (L1 / L2 / L3)

/** Local rooftop platform offsets (in model units) for Beacons (left) and Receivers (right) on the outer-ring Signal Tower. */
export const SIGNAL_TOWER_PLATFORMS: readonly {
  beacon: readonly [number, number, number];
  receiver: readonly [number, number, number];
}[] = [
  { beacon: [-0.46, 1.18, 0.0], receiver: [0.46, 1.18, 0.0] }, // L1
  { beacon: [-0.52, 1.44, 0.0], receiver: [0.52, 1.44, 0.0] }, // L2
  { beacon: [-0.56, 1.70, 0.0], receiver: [0.56, 1.70, 0.0] }, // L3
];
/** Kept as alias for backward compatibility. */
export const GUILD_HALL_PLATFORMS = SIGNAL_TOWER_PLATFORMS;

function buildGuildHall(level: 1 | 2 | 3, roof: Roof, mats: CraftMaterials, owned: { dispose(): void }[]): CraftedPart[] {
  const b = new Builder();
  const roofUv = ROOF_UV[roof];

  // Stepped KayKit slate stone foundation
  b.cyl(0.88 + (level - 1) * 0.05, 0.94 + (level - 1) * 0.05, 0.16, 6, UV.stoneDark, 0, 0.08, 0, 0, Math.PI / 6);
  if (level >= 2) {
    b.box(1.30, 0.12, 1.00, UV.stone, 0, 0.22, 0);
  }
  const baseY = level >= 2 ? 0.28 : 0.16;

  // Central Command Hall body in KayKit cream plaster + chestnut timber corner pilasters
  const hallW = 0.66 + (level - 1) * 0.08;
  const hallH = 0.74 + (level - 1) * 0.22;
  const hallD = 0.74 + (level - 1) * 0.07;
  b.box(hallW, hallH, hallD, UV.plaster, 0, baseY + hallH / 2, -0.02);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.box(0.08, hallH + 0.03, 0.08, UV.wood, sx * (hallW / 2), baseY + hallH / 2, -0.02 + sz * (hallD / 2));
    }
  }
  b.box(hallW + 0.06, 0.06, hallD + 0.06, UV.wood, 0, baseY + hallH, -0.02);
  if (level >= 2) {
    b.box(hallW + 0.06, 0.065, hallD + 0.06, UV.wood, 0, baseY + hallH * 0.50, -0.02);
  }

  // Front arched oak doorway + steps
  b.box(0.32, 0.08, 0.22, UV.stoneLight, 0, baseY + 0.04, hallD / 2 + 0.08);
  b.box(0.24, 0.34, 0.08, UV.woodDark, 0, baseY + 0.21, hallD / 2 - 0.01);
  b.cyl(0.12, 0.12, 0.09, 8, UV.woodDark, 0, baseY + 0.38, hallD / 2 - 0.01, Math.PI / 2);

  // Glowing policy-capacity crest / lantern rose on front facade
  const crestY = baseY + hallH * (level === 1 ? 0.74 : 0.78);
  b.cyl(0.13 + (level - 1) * 0.025, 0.13 + (level - 1) * 0.025, 0.08, 6, UV.brass, 0, crestY, hallD / 2 + 0.01, Math.PI / 2);
  b.glowCyl(0.085 + (level - 1) * 0.02, 0.085 + (level - 1) * 0.02, 0.10, 6, GLOW.lantern, 0, crestY, hallD / 2 + 0.02, Math.PI / 2);
  if (level >= 3) {
    for (const sx of [-1, 1]) {
      b.glowBox(0.06, 0.11, 0.06, GLOW.lantern, sx * 0.25, crestY - 0.11, hallD / 2 + 0.04);
    }
  }

  // Front colonnade portico for L2 & L3
  if (level >= 2) {
    for (const sx of [-1, 1]) {
      b.cyl(0.055, 0.065, 0.44, 6, UV.stoneLight, sx * 0.24, baseY + 0.22, hallD / 2 + 0.16);
    }
    b.box(0.56, 0.075, 0.24, UV.wood, 0, baseY + 0.46, hallD / 2 + 0.12);
    b.gable(0.58, 0.22, 0.26, roofUv, 0, baseY + 0.50, hallD / 2 + 0.12, false);
  }

  // Central pitched roof in EXACT seat KayKit roof swatch + chestnut brown ridge beam
  const roofY = baseY + hallH;
  const roofH = 0.44 + (level - 1) * 0.07;
  b.gable(hallW + 0.18, roofH, hallD + 0.16, roofUv, 0, roofY, -0.02, false);
  b.box(0.08, 0.065, hallD + 0.18, UV.wood, 0, roofY + roofH, -0.02);
  if (level >= 2) {
    b.cyl(0.03, 0.04, 0.24, 6, UV.brass, 0, roofY + roofH + 0.12, 0);
    b.oct(0.07, UV.gold, 0, roofY + roofH + 0.26, 0);
  }

  // Flanking stone command wings with seat-colored banners
  const wingW = 0.36 + (level - 1) * 0.04;
  const wingD = 0.48 + (level - 1) * 0.04;
  const wingH = 0.62 + (level - 1) * 0.18;
  const wxOff = hallW / 2 + wingW / 2 - 0.04;
  for (const sx of [-1, 1]) {
    const wx = sx * wxOff;
    b.box(wingW, wingH, wingD, UV.stone, wx, baseY + wingH / 2, 0.02);
    b.box(wingW + 0.06, 0.07, wingD + 0.06, UV.stoneLight, wx, baseY + wingH, 0.02);
    b.gable(wingW + 0.08, 0.24 + (level - 1) * 0.04, wingD + 0.08, roofUv, wx, baseY + wingH + 0.03, 0.02, true);
    if (level >= 2) {
      b.box(0.04, 0.30 + (level - 2) * 0.10, 0.16, roofUv, wx + sx * (wingW / 2 + 0.02), baseY + wingH * 0.60, 0.02);
    }
    b.box(0.065, 0.16, 0.05, UV.woodDark, wx, baseY + wingH * 0.55, wingD / 2 + 0.01);
  }

  return b.finish(mats, owned);
}

// ---------------------------------------------------------------- 2. Outer-Ring Signal Tower (L1 / L2 / L3)

function buildSignalTower(level: 1 | 2 | 3, roof: Roof, mats: CraftMaterials, owned: { dispose(): void }[]): CraftedPart[] {
  const b = new Builder();
  const roofUv = ROOF_UV[roof];
  const plat = SIGNAL_TOWER_PLATFORMS[level - 1]!;
  const py = plat.beacon[1];
  const px = Math.abs(plat.beacon[0]);

  // Stepped hexagonal stone signal bastion
  b.cyl(0.84 + (level - 1) * 0.04, 0.90 + (level - 1) * 0.04, 0.16, 6, UV.stoneDark, 0, 0.08, 0, 0, Math.PI / 6);
  const baseY = 0.16;

  // Central watch arch & pitched seat-colored signal spire bridge
  const midH = py - baseY - 0.16;
  b.box(0.56, midH, 0.44, UV.stone, 0, baseY + midH / 2, 0);
  b.box(0.24, 0.32, 0.48, UV.woodDark, 0, baseY + 0.16, 0);
  b.gable(0.60, 0.32 + (level - 1) * 0.05, 0.50, roofUv, 0, baseY + midH, 0, false);
  b.box(0.07, 0.055, 0.52, UV.wood, 0, baseY + midH + 0.32 + (level - 1) * 0.05, 0);
  b.glowBox(0.09, 0.11, 0.09, GLOW.lantern, 0, baseY + midH * 0.72, 0.24);

  // Dedicated left (Beacon) & right (Receiver) stone platforms with battlements
  const wingW = 0.40 + (level - 1) * 0.03;
  const wingD = 0.48 + (level - 1) * 0.04;
  const wingH = py - baseY;
  for (const sx of [-1, 1]) {
    const wx = sx * px;
    b.box(wingW, wingH, wingD, UV.stone, wx, baseY + wingH / 2, 0);
    b.box(wingW + 0.08, 0.08, wingD + 0.08, UV.stoneLight, wx, py - 0.04, 0);
    for (const cx of [-1, 1]) {
      for (const cz of [-1, 1]) {
        b.box(0.085, 0.10, 0.085, UV.stoneLight, wx + cx * (wingW / 2), py + 0.04, cz * (wingD / 2));
      }
    }
    // Seat-colored heraldic pennant on outer face
    b.box(0.04, 0.32 + (level - 1) * 0.08, 0.18, roofUv, wx + sx * (wingW / 2 + 0.02), baseY + wingH * 0.62, 0);
  }

  return b.finish(mats, owned);
}

// ---------------------------------------------------------------- 3. Custom Winery (L1 / L2 / L3)

function buildWinery(level: 1 | 2 | 3, roof: Roof, mats: CraftMaterials, owned: { dispose(): void }[]): CraftedPart[] {
  const b = new Builder();
  const roofUv = ROOF_UV[roof];

  // Compact KayKit stone foundation
  b.cyl(0.84 + (level - 1) * 0.05, 0.90 + (level - 1) * 0.05, 0.12, 6, UV.stoneDark, 0, 0.06, 0, 0, Math.PI / 6);

  // Main press-house: lower KayKit slate stone + upper KayKit cream plaster + chestnut timber framing
  const w = 0.76 + (level - 1) * 0.09;
  const h = 0.62 + (level - 1) * 0.13;
  const d = 0.70 + (level - 1) * 0.08;
  const lowerH = h * 0.54;
  const upperH = h - lowerH;
  b.box(w, lowerH, d, UV.stone, -0.06, 0.12 + lowerH / 2, -0.06);
  b.box(w - 0.02, upperH, d - 0.02, UV.plaster, -0.06, 0.12 + lowerH + upperH / 2, -0.06);
  // Signature KayKit timber framing: corner posts + mid-band beam + eave fascia in exact `home_A` brown
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.box(0.075, h + 0.02, 0.075, UV.wood, -0.06 + sx * (w / 2), 0.12 + h / 2, -0.06 + sz * (d / 2));
    }
  }
  b.box(w + 0.06, 0.065, d + 0.06, UV.wood, -0.06, 0.12 + lowerH, -0.06);
  b.box(w + 0.08, 0.06, d + 0.08, UV.wood, -0.06, 0.12 + h, -0.06);

  // Pitched roof in EXACT seat KayKit roof swatch + brown ridge beam & gable bargeboards
  const roofH = 0.40 + (level - 1) * 0.05;
  b.gable(w + 0.18, roofH, d + 0.16, roofUv, -0.06, 0.12 + h, -0.06, false);
  b.box(0.08, 0.065, d + 0.18, UV.wood, -0.06, 0.12 + h + roofH, -0.06);
  for (const sz of [-1, 1]) {
    b.box(w + 0.20, 0.055, 0.06, UV.wood, -0.06, 0.12 + h + 0.02, -0.06 + sz * (d / 2 + 0.07));
  }

  // Recessed arched oak cellar door on front (+Z) with light stone arch surround
  b.box(0.32, 0.34, 0.08, UV.stoneLight, -0.06, 0.12 + 0.17, -0.06 + d / 2 + 0.02);
  b.box(0.22, 0.28, 0.09, UV.woodDark, -0.06, 0.12 + 0.14, -0.06 + d / 2 + 0.03);
  b.cyl(0.11, 0.11, 0.09, 8, UV.woodDark, -0.06, 0.12 + 0.28, -0.06 + d / 2 + 0.03, Math.PI / 2);

  // Trellised burgundy grape arbor along the right side (+X) in matching KayKit timber & foliage
  const trellisX = 0.44 + (level - 1) * 0.05;
  const trellisLen = 0.64 + (level - 1) * 0.10;
  for (const sz of [-0.26, 0.26]) {
    b.box(0.06, 0.54, 0.06, UV.wood, trellisX + 0.13, 0.39, sz);
  }
  b.box(0.34, 0.05, trellisLen, UV.woodLight, trellisX, 0.66, 0);
  b.box(0.36, 0.10, trellisLen + 0.04, UV.leaf, trellisX, 0.72, 0);
  b.box(0.26, 0.07, trellisLen - 0.1, UV.leafDark, trellisX + 0.03, 0.79, 0.03);
  const clusters = level === 1 ? 3 : level === 2 ? 5 : 7;
  for (let i = 0; i < clusters; i++) {
    const gz = -trellisLen * 0.38 + (i / Math.max(1, clusters - 1)) * trellisLen * 0.76;
    const gx = trellisX + (i % 2 === 0 ? 0.11 : -0.04);
    b.dodec(0.072, i % 2 === 0 ? UV.grape : UV.grapeBright, gx, 0.61, gz, 0.9, 1.2, 0.9);
  }

  // L2: Side crushing press wing + screw beam with KayKit timber trim
  if (level >= 2) {
    b.box(0.40, 0.44, 0.40, UV.stone, -0.52, 0.12 + 0.22, 0.10);
    b.box(0.44, 0.055, 0.44, UV.wood, -0.52, 0.12 + 0.44, 0.10);
    b.gable(0.48, 0.25, 0.46, roofUv, -0.52, 0.12 + 0.45, 0.10, true);
    b.cyl(0.04, 0.04, 0.36, 6, UV.woodDark, -0.52, 0.50, 0.32, Math.PI / 2);
  }

  // L3: Stone aging cellar tower with timber cornice, conical roof & warm cellar sconce
  if (level >= 3) {
    b.cyl(0.25, 0.28, 1.10, 8, UV.stoneLight, -0.44, 0.12 + 0.55, -0.32);
    b.cyl(0.28, 0.28, 0.06, 8, UV.wood, -0.44, 0.12 + 1.10, -0.32);
    b.cone(0.33, 0.44, 8, roofUv, -0.44, 0.12 + 1.12 + 0.22, -0.32);
    b.oct(0.055, UV.brass, -0.44, 0.12 + 1.12 + 0.46, -0.32);
    b.glowBox(0.065, 0.095, 0.065, GLOW.lantern, 0.15, 0.48, -0.06 + d / 2 + 0.06);
  }

  return b.finish(mats, owned);
}

// ---------------------------------------------------------------- 4. Building Level-Upgrade Add-ons (KayKit atlas UVs)

function buildStonePlinth(mats: CraftMaterials, owned: { dispose(): void }[]): CraftedPart[] {
  const b = new Builder();
  b.cyl(0.84, 0.92, 0.14, 6, UV.stoneDark, 0, 0.07, 0, 0, Math.PI / 6);
  b.cyl(0.76, 0.82, 0.06, 6, UV.stoneLight, 0, 0.16, 0, 0, Math.PI / 6);
  return b.finish(mats, owned);
}

function buildChimney(mats: CraftMaterials, owned: { dispose(): void }[]): CraftedPart[] {
  const b = new Builder();
  b.box(0.24, 0.62, 0.24, UV.brick, 0, 0.31, 0);
  b.box(0.30, 0.08, 0.30, UV.stoneLight, 0, 0.64, 0);
  b.box(0.18, 0.10, 0.18, UV.stoneDark, 0, 0.72, 0);
  return b.finish(mats, owned);
}

function buildAwning(roof: Roof, mats: CraftMaterials, owned: { dispose(): void }[]): CraftedPart[] {
  const b = new Builder();
  const roofUv = ROOF_UV[roof];
  b.box(0.05, 0.42, 0.05, UV.wood, -0.26, 0.21, 0.16);
  b.box(0.05, 0.42, 0.05, UV.wood, 0.26, 0.21, 0.16);
  b.box(0.62, 0.05, 0.38, roofUv, 0, 0.44, 0.02, 0.28);
  b.box(0.16, 0.06, 0.39, UV.canvas, -0.15, 0.445, 0.02, 0.28);
  b.box(0.16, 0.06, 0.39, UV.canvas, 0.15, 0.445, 0.02, 0.28);
  return b.finish(mats, owned);
}

function buildGranarySilo(mats: CraftMaterials, owned: { dispose(): void }[]): CraftedPart[] {
  const b = new Builder();
  b.cyl(0.26, 0.29, 0.22, 8, UV.stoneDark, 0, 0.11, 0);
  b.cyl(0.24, 0.25, 0.74, 8, UV.plasterWarm, 0, 0.59, 0);
  b.cyl(0.26, 0.26, 0.05, 8, UV.wood, 0, 0.40, 0);
  b.cyl(0.26, 0.26, 0.05, 8, UV.wood, 0, 0.74, 0);
  b.cone(0.32, 0.36, 8, UV.thatch, 0, 1.14, 0);
  return b.finish(mats, owned);
}

function buildKilnStack(mats: CraftMaterials, owned: { dispose(): void }[]): CraftedPart[] {
  const b = new Builder();
  b.box(0.38, 0.34, 0.38, UV.stoneDark, 0, 0.17, 0);
  b.cyl(0.13, 0.22, 1.05, 6, UV.terracotta, 0, 0.84, 0);
  b.cyl(0.17, 0.15, 0.10, 6, UV.stoneDark, 0, 1.38, 0);
  b.glowBox(0.16, 0.14, 0.06, GLOW.amberFlame, 0, 0.14, 0.18);
  return b.finish(mats, owned);
}

function buildLoomShed(mats: CraftMaterials, owned: { dispose(): void }[]): CraftedPart[] {
  const b = new Builder();
  for (const sx of [-0.26, 0.26]) {
    for (const sz of [-0.18, 0.18]) {
      b.box(0.05, 0.54, 0.05, UV.woodDark, sx, 0.27, sz);
    }
  }
  b.box(0.64, 0.06, 0.48, UV.woodLight, 0, 0.56, 0, 0.18);
  b.box(0.46, 0.05, 0.05, UV.wood, 0, 0.44, 0);
  b.box(0.18, 0.32, 0.04, UV.clothTeal, -0.10, 0.28, 0);
  b.box(0.16, 0.28, 0.04, UV.clothCream, 0.11, 0.30, 0);
  return b.finish(mats, owned);
}

function buildLumberCrane(mats: CraftMaterials, owned: { dispose(): void }[]): CraftedPart[] {
  const b = new Builder();
  b.box(0.36, 0.12, 0.36, UV.stoneDark, 0, 0.06, 0);
  b.box(0.09, 1.08, 0.09, UV.woodDark, 0, 0.62, 0);
  b.box(0.08, 0.72, 0.08, UV.wood, 0.22, 1.08, 0, 0, 0, -0.92);
  b.box(0.06, 0.40, 0.06, UV.woodLight, 0.10, 0.86, 0, 0, 0, -0.65);
  b.cyl(0.018, 0.018, 0.46, 4, UV.canvas, 0.46, 1.02, 0);
  b.cyl(0.07, 0.07, 0.36, 6, UV.woodLight, 0.46, 0.78, 0, Math.PI / 2);
  return b.finish(mats, owned);
}

function buildMineHoist(mats: CraftMaterials, owned: { dispose(): void }[]): CraftedPart[] {
  const b = new Builder();
  b.box(0.07, 0.96, 0.07, UV.woodDark, -0.20, 0.46, 0, 0, 0, -0.18);
  b.box(0.07, 0.96, 0.07, UV.woodDark, 0.20, 0.46, 0, 0, 0, 0.18);
  b.box(0.34, 0.07, 0.12, UV.wood, 0, 0.92, 0);
  b.cyl(0.14, 0.14, 0.05, 8, UV.iron, 0, 0.98, 0, Math.PI / 2);
  b.cyl(0.02, 0.02, 0.68, 4, UV.canvas, 0, 0.56, 0);
  b.box(0.18, 0.16, 0.18, UV.terracotta, 0, 0.22, 0);
  return b.finish(mats, owned);
}

function buildFieldBarn(mats: CraftMaterials, owned: { dispose(): void }[]): CraftedPart[] {
  const b = new Builder();
  b.box(0.46, 0.34, 0.36, UV.woodLight, 0, 0.17, 0);
  b.box(0.16, 0.24, 0.04, UV.woodDark, 0, 0.12, 0.18);
  b.gable(0.54, 0.26, 0.42, UV.thatch, 0, 0.34, 0, false);
  return b.finish(mats, owned);
}

function buildFortifiedWall(mats: CraftMaterials, owned: { dispose(): void }[]): CraftedPart[] {
  const b = new Builder();
  b.box(0.86, 0.34, 0.14, UV.stone, 0, 0.17, 0);
  for (const x of [-0.32, -0.10, 0.12, 0.34]) {
    b.box(0.14, 0.11, 0.16, UV.stoneLight, x, 0.39, 0);
  }
  return b.finish(mats, owned);
}

// ---------------------------------------------------------------- 5. Signal Infrastructure (Beacons, Receivers, Post)

function buildSignalPost(mats: CraftMaterials, owned: { dispose(): void }[]): CraftedPart[] {
  const b = new Builder();
  b.cyl(0.28, 0.34, 0.14, 6, UV.stoneDark, 0, 0.07, 0);
  b.box(0.11, 1.04, 0.11, UV.woodDark, 0, 0.58, 0);
  b.box(0.06, 0.40, 0.06, UV.wood, -0.15, 0.26, 0, 0, 0, -0.55);
  b.box(0.06, 0.40, 0.06, UV.wood, 0.15, 0.26, 0, 0, 0, 0.55);
  b.box(0.86, 0.075, 0.14, UV.wood, 0, 1.04, 0);
  b.box(0.28, 0.055, 0.28, UV.woodLight, -0.36, 1.09, 0);
  b.box(0.28, 0.055, 0.28, UV.woodLight, 0.36, 1.09, 0);
  return b.finish(mats, owned);
}

function buildBeaconComputed(on: boolean, mats: CraftMaterials, owned: { dispose(): void }[]): CraftedPart[] {
  const b = new Builder();
  b.cyl(0.11, 0.15, 0.14, 6, UV.stoneLight, 0, 0.07, 0);
  b.cyl(0.09, 0.11, 0.08, 6, UV.brass, 0, 0.18, 0);
  if (on) {
    b.glowOct(0.16, GLOW.cyanCrystal, 0, 0.42, 0, 0.72, 1.45, 0.72);
    b.glowOct(0.09, GLOW.cyanCore, 0, 0.42, 0, 0.6, 1.15, 0.6, Math.PI / 4);
  } else {
    b.oct(0.16, UV.cyanDim, 0, 0.42, 0, 0.72, 1.45, 0.72);
  }
  return b.finish(mats, owned);
}

function buildBeaconLatch(on: boolean, mats: CraftMaterials, owned: { dispose(): void }[]): CraftedPart[] {
  const b = new Builder();
  b.cyl(0.08, 0.14, 0.18, 6, UV.iron, 0, 0.09, 0);
  b.cyl(0.18, 0.11, 0.14, 6, UV.iron, 0, 0.24, 0);
  if (on) {
    b.glowCyl(0.14, 0.14, 0.04, 6, GLOW.amberFlame, 0, 0.32, 0);
    b.glowCone(0.13, 0.34, 5, GLOW.amberFlame, 0, 0.48, 0);
    b.glowCone(0.07, 0.24, 5, GLOW.amberCore, 0.02, 0.44, -0.01, 0.1, 0.5, -0.1);
  } else {
    b.cyl(0.14, 0.14, 0.04, 6, UV.iron, 0, 0.32, 0);
  }
  return b.finish(mats, owned);
}

function buildBeaconPulse(on: boolean, mats: CraftMaterials, owned: { dispose(): void }[]): CraftedPart[] {
  const b = new Builder();
  b.cyl(0.11, 0.15, 0.12, 6, UV.stoneDark, 0, 0.06, 0);
  b.cyl(0.035, 0.06, 0.52, 6, on ? UV.gold : UV.brass, 0, 0.38, 0);
  if (on) {
    b.glowCyl(0.15, 0.15, 0.04, 8, GLOW.pulseGlow, 0, 0.32, 0);
    b.glowCyl(0.11, 0.11, 0.04, 8, GLOW.pulseGlow, 0, 0.48, 0);
    b.glowOct(0.09, GLOW.pulseGlow, 0, 0.68, 0, 0.8, 1.1, 0.8);
  } else {
    b.cyl(0.15, 0.15, 0.04, 8, UV.brass, 0, 0.32, 0);
    b.cyl(0.11, 0.11, 0.04, 8, UV.brass, 0, 0.48, 0);
    b.oct(0.09, UV.gold, 0, 0.68, 0, 0.8, 1.1, 0.8);
  }
  return b.finish(mats, owned);
}

function buildBeaconCluster(on: boolean, mats: CraftMaterials, owned: { dispose(): void }[]): CraftedPart[] {
  const b = new Builder();
  b.cyl(0.15, 0.19, 0.12, 6, UV.brass, 0, 0.06, 0);
  if (on) {
    b.glowOct(0.13, GLOW.cyanCrystal, 0, 0.40, 0, 0.72, 1.4, 0.72);
    b.glowOct(0.10, GLOW.amberFlame, -0.11, 0.30, 0.06, 0.7, 1.15, 0.7, 0.5);
    b.glowOct(0.10, GLOW.pulseGlow, 0.11, 0.30, -0.05, 0.7, 1.15, 0.7, -0.4);
  } else {
    b.oct(0.13, UV.cyanDim, 0, 0.40, 0, 0.72, 1.4, 0.72);
    b.oct(0.10, UV.stoneDark, -0.11, 0.30, 0.06, 0.7, 1.15, 0.7, 0.5);
    b.oct(0.10, UV.brass, 0.11, 0.30, -0.05, 0.7, 1.15, 0.7, -0.4);
  }
  return b.finish(mats, owned);
}

function buildBeaconBroken(mats: CraftMaterials, owned: { dispose(): void }[]): CraftedPart[] {
  const b = new Builder();
  b.cyl(0.10, 0.14, 0.12, 6, UV.stoneDark, 0, 0.06, 0);
  b.glowOct(0.13, GLOW.brokenRed, 0.03, 0.28, 0, 0.7, 1.1, 0.7, 0.4);
  return b.finish(mats, owned);
}

function buildReceiverHorn(hot: boolean, mats: CraftMaterials, owned: { dispose(): void }[]): CraftedPart[] {
  const b = new Builder();
  b.cyl(0.09, 0.13, 0.14, 6, UV.stone, 0, 0.07, 0);
  b.cyl(0.04, 0.05, 0.18, 6, UV.brass, 0, 0.22, 0);
  b.cyl(0.16, 0.045, 0.30, 7, hot ? UV.gold : UV.brass, 0, 0.36, 0.10, Math.PI / 2 - 0.32);
  if (hot) {
    b.glowCyl(0.13, 0.11, 0.04, 7, GLOW.lantern, 0, 0.40, 0.24, Math.PI / 2 - 0.32);
  } else {
    b.cyl(0.13, 0.11, 0.04, 7, UV.stoneDark, 0, 0.40, 0.24, Math.PI / 2 - 0.32);
  }
  return b.finish(mats, owned);
}

function buildReceiverCrown(hot: boolean, mats: CraftMaterials, owned: { dispose(): void }[]): CraftedPart[] {
  const b = new Builder();
  b.cyl(0.11, 0.15, 0.14, 6, UV.stone, 0, 0.07, 0);
  b.cyl(0.05, 0.06, 0.22, 6, UV.brass, 0, 0.24, 0);
  b.cyl(0.18, 0.14, 0.08, 6, hot ? UV.gold : UV.brass, 0, 0.36, 0);
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    if (hot) b.glowCone(0.05, 0.16, 4, GLOW.lantern, Math.cos(a) * 0.16, 0.45, Math.sin(a) * 0.16);
    else b.cone(0.05, 0.16, 4, UV.gold, Math.cos(a) * 0.16, 0.45, Math.sin(a) * 0.16);
  }
  return b.finish(mats, owned);
}

// ---------------------------------------------------------------- 6. Far-Zoom Stepped District Plinth

function buildDistrictPlinth(mats: CraftMaterials, owned: { dispose(): void }[]): CraftedPart[] {
  const b = new Builder();
  // 3-tier terraced low-poly hexagonal plinth (unit height = 1.0, scaled by sy = block.height, tinted per seat)
  b.colorCyl(0.98, 1.04, 0.24, 6, 0xd8d3cb, 0, 0.12, 0, Math.PI / 6);
  b.colorCyl(0.86, 0.93, 0.48, 6, 0xede9e1, 0, 0.48, 0, Math.PI / 6);
  b.colorCyl(0.74, 0.80, 0.28, 6, 0xffffff, 0, 0.86, 0, Math.PI / 6);
  return b.finish(mats, owned);
}

// ---------------------------------------------------------------- 7. Wayside & Terrain Dressing

function buildMilestone(mats: CraftMaterials, owned: { dispose(): void }[]): CraftedPart[] {
  const b = new Builder();
  b.cyl(0.10, 0.14, 0.34, 6, UV.stone, 0, 0.17, 0);
  b.box(0.14, 0.08, 0.14, UV.stoneLight, 0, 0.36, 0);
  return b.finish(mats, owned);
}

function buildRoadLantern(mats: CraftMaterials, owned: { dispose(): void }[]): CraftedPart[] {
  const b = new Builder();
  b.cyl(0.08, 0.11, 0.10, 6, UV.stoneDark, 0, 0.05, 0);
  b.box(0.06, 0.74, 0.06, UV.woodDark, 0, 0.44, 0);
  b.box(0.22, 0.05, 0.05, UV.iron, 0.09, 0.78, 0);
  b.glowBox(0.10, 0.13, 0.10, GLOW.lantern, 0.17, 0.68, 0);
  b.cone(0.09, 0.08, 4, UV.iron, 0.17, 0.78, 0);
  return b.finish(mats, owned);
}

function buildWildflowers(mats: CraftMaterials, owned: { dispose(): void }[]): CraftedPart[] {
  const b = new Builder();
  const blooms: [number, number, number][] = [
    [-0.14, -0.08, 0xf2c84b],
    [0.12, -0.10, 0xe88b9c],
    [0.02, 0.14, 0xb88ce0],
    [-0.08, 0.10, 0xf7e17c],
    [0.16, 0.06, 0xf2a766],
  ];
  for (const [fx, fz, hex] of blooms) {
    b.box(0.03, 0.12, 0.03, UV.leaf, fx, 0.06, fz);
    b.colorDodec(0.055, hex, fx, 0.14, fz);
  }
  return b.finish(mats, owned);
}

function buildHedgerow(mats: CraftMaterials, owned: { dispose(): void }[]): CraftedPart[] {
  const b = new Builder();
  b.box(0.76, 0.14, 0.22, UV.stone, 0, 0.07, 0);
  b.dodec(0.19, UV.leaf, -0.22, 0.24, 0, 1.1, 0.9, 0.9);
  b.dodec(0.22, UV.leafDark, 0.02, 0.28, 0.02, 1.15, 0.95, 0.9);
  b.dodec(0.18, UV.leaf, 0.26, 0.23, -0.02, 1.0, 0.85, 0.9);
  return b.finish(mats, owned);
}

// ---------------------------------------------------------------- Registry

const ROOFED_CRAFT = [
  "craft_guild_hall_L1_red", "craft_guild_hall_L2_red", "craft_guild_hall_L3_red",
  "craft_signal_tower_L1_red", "craft_signal_tower_L2_red", "craft_signal_tower_L3_red",
  "craft_winery_L1_red", "craft_winery_L2_red", "craft_winery_L3_red",
  "craft_awning_red",
] as const;

const PLAIN_CRAFT = [
  "craft_stone_plinth",
  "craft_chimney",
  "craft_granary_silo",
  "craft_kiln_stack",
  "craft_loom_shed",
  "craft_lumber_crane",
  "craft_mine_hoist",
  "craft_field_barn",
  "craft_fortified_wall",
  "craft_signal_post",
  "craft_beacon_computed_on", "craft_beacon_computed_off",
  "craft_beacon_latch_on", "craft_beacon_latch_off",
  "craft_beacon_pulse_on", "craft_beacon_pulse_off",
  "craft_beacon_cluster_on", "craft_beacon_cluster_off",
  "craft_beacon_broken",
  "craft_receiver_horn", "craft_receiver_horn_hot",
  "craft_receiver_crown", "craft_receiver_crown_hot",
  "craft_milestone", "craft_road_lantern",
  "craft_wildflowers", "craft_hedgerow",
] as const;

/** Every procedural crafted model name (used by tests to verify zero unregistered models). */
export const CRAFTED_MODELS: readonly string[] = [
  ...ROOFED_CRAFT.flatMap((m) => ROOFS.map((r) => `${m.slice(0, -3)}${r}`)),
  ...PLAIN_CRAFT,
];

/** Real KayKit cargo prop descriptor mounted cleanly inside an open KayKit cart bed per good category. */
export interface CartCargoProp {
  model: string;
  scale: number;
  /** Local offsets inside the cart bed: `[sideOffset, forwardOffset, yLift, rotOffsetRadians]` */
  placements: readonly (readonly [number, number, number, number])[];
}

/** Real KayKit cargo props mounted cleanly inside `cart_*_accent` beds (never chunky dark boxes). */
export function cartCargoForGood(item: string): CartCargoProp | null {
  switch (item) {
    case "wine":
      return { model: "barrel", scale: 1.15, placements: [[-0.10, -0.10, 0.30, 0], [0.10, -0.10, 0.30, 0.5]] };
    case "timber":
      return { model: "resource_lumber", scale: 0.72, placements: [[0, -0.08, 0.30, Math.PI / 2]] };
    case "clay":
    case "bricks":
      return { model: "resource_stone", scale: 0.82, placements: [[0, -0.10, 0.29, 0]] };
    case "grain":
    case "bread":
      return { model: "sack", scale: 1.95, placements: [[-0.09, -0.14, 0.30, 0.2], [0.09, -0.06, 0.30, 1.4]] };
    case "flax":
    case "cloth":
      return { model: "crate_long_A", scale: 0.90, placements: [[0, -0.10, 0.30, 0]] };
    case "furniture":
      return { model: "crate_A_big", scale: 1.18, placements: [[0, -0.10, 0.30, 0]] };
    default:
      return null;
  }
}

/** Register every procedural model (plus the terraced far-zoom `_block`) into `CityScene.models`. */
export function registerCraftedModels(
  models: Map<string, CraftedPart[]>,
  owned: { dispose(): void }[],
  atlas?: AtlasMaterials,
): CraftMaterials {
  const mats = createCraftMaterials(atlas);
  owned.push(mats.vertexSolid, mats.vertexAsleep, mats.glow);

  for (const roof of ROOFS) {
    models.set(`craft_guild_hall_L1_${roof}`, buildGuildHall(1, roof, mats, owned));
    models.set(`craft_guild_hall_L2_${roof}`, buildGuildHall(2, roof, mats, owned));
    models.set(`craft_guild_hall_L3_${roof}`, buildGuildHall(3, roof, mats, owned));
    models.set(`craft_signal_tower_L1_${roof}`, buildSignalTower(1, roof, mats, owned));
    models.set(`craft_signal_tower_L2_${roof}`, buildSignalTower(2, roof, mats, owned));
    models.set(`craft_signal_tower_L3_${roof}`, buildSignalTower(3, roof, mats, owned));
    models.set(`craft_winery_L1_${roof}`, buildWinery(1, roof, mats, owned));
    models.set(`craft_winery_L2_${roof}`, buildWinery(2, roof, mats, owned));
    models.set(`craft_winery_L3_${roof}`, buildWinery(3, roof, mats, owned));
    models.set(`craft_awning_${roof}`, buildAwning(roof, mats, owned));
  }

  models.set("craft_stone_plinth", buildStonePlinth(mats, owned));
  models.set("craft_chimney", buildChimney(mats, owned));
  models.set("craft_granary_silo", buildGranarySilo(mats, owned));
  models.set("craft_kiln_stack", buildKilnStack(mats, owned));
  models.set("craft_loom_shed", buildLoomShed(mats, owned));
  models.set("craft_lumber_crane", buildLumberCrane(mats, owned));
  models.set("craft_mine_hoist", buildMineHoist(mats, owned));
  models.set("craft_field_barn", buildFieldBarn(mats, owned));
  models.set("craft_fortified_wall", buildFortifiedWall(mats, owned));

  models.set("craft_signal_post", buildSignalPost(mats, owned));
  models.set("craft_beacon_computed_on", buildBeaconComputed(true, mats, owned));
  models.set("craft_beacon_computed_off", buildBeaconComputed(false, mats, owned));
  models.set("craft_beacon_latch_on", buildBeaconLatch(true, mats, owned));
  models.set("craft_beacon_latch_off", buildBeaconLatch(false, mats, owned));
  models.set("craft_beacon_pulse_on", buildBeaconPulse(true, mats, owned));
  models.set("craft_beacon_pulse_off", buildBeaconPulse(false, mats, owned));
  models.set("craft_beacon_cluster_on", buildBeaconCluster(true, mats, owned));
  models.set("craft_beacon_cluster_off", buildBeaconCluster(false, mats, owned));
  models.set("craft_beacon_broken", buildBeaconBroken(mats, owned));
  models.set("craft_receiver_horn", buildReceiverHorn(false, mats, owned));
  models.set("craft_receiver_horn_hot", buildReceiverHorn(true, mats, owned));
  models.set("craft_receiver_crown", buildReceiverCrown(false, mats, owned));
  models.set("craft_receiver_crown_hot", buildReceiverCrown(true, mats, owned));

  models.set("craft_milestone", buildMilestone(mats, owned));
  models.set("craft_road_lantern", buildRoadLantern(mats, owned));
  models.set("craft_wildflowers", buildWildflowers(mats, owned));
  models.set("craft_hedgerow", buildHedgerow(mats, owned));

  // Sleek 3-tier terraced far-zoom district plinth
  models.set("_block", buildDistrictPlinth(mats, owned));

  return mats;
}
