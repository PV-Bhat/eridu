import { Color, type BufferGeometry } from "three";
import { MeshComposer, TEX_LAYER as T, type Point } from "../builder";
import {
  Face,
  beam,
  brine,
  bronze,
  cream,
  cylindricalShaft,
  faceBox,
  frame,
  oak,
  quad,
  rectUV,
  shade,
  stone,
  tau,
  wood,
  type Detail,
  type Layer,
} from "./geometry";

export type HarborTier = 1 | 4 | 7 | 10 | 12;
export const quayTop = 0.62;
const deck = quayTop;
const split = -1.96, pierEnd = 2.98, pileX = -3.53;
export const merchant = { x: -4.55, z: 0.45 };
export const southCrane: Point = [-3.34, deck, 3.76];
export function cranePivot(tier: HarborTier, depth: number): Point {
  return [tier === 1 ? -3.2 : tier === 4 ? -3.43 : -3.56, deck, -depth / 2 + 1.28];
}

// MeshComposer takes one colour per face. Interpolate the wet course in linear RGB
// after triangulation so adjacent faces, including the pile seams, agree at each height.
const waterline = 0.45;
const submergedBase = -1.15;
const waterLow = -0.82;
const algaeTop = -0.35;
const shipDrop = -0.96;
const dryStone = 0xebe3d3;
export function weatherWaterline(geo: BufferGeometry) {
  const p = geo.getAttribute("position"), layer = geo.getAttribute("aTexLayer"), colors = geo.getAttribute("color");
  const moss = new Color(0x6b7064), dry = new Color(dryStone), tint = new Color();
  for (let i = 0; i < p.count; i++) {
    const material = layer.getX(i), y = p.getY(i);
    if (y > algaeTop + 1e-4 || (material !== T.QUAY_ASHLAR && material !== T.TIMBER)) continue;
    const t = Math.max(0, Math.min(1, (y - waterLow) / (algaeTop - waterLow)));
    tint.lerpColors(moss, dry, t);
    if (material === T.TIMBER) {
      colors.setXYZ(i, colors.getX(i) * tint.r, colors.getY(i) * tint.g, colors.getZ(i) * tint.b);
    } else colors.setXYZ(i, tint.r, tint.g, tint.b);
  }
}

export function woodenCrate(b: MeshComposer, x: number, y: number, z: number, s = 0.48) {
  faceBox(b, T.TIMBER, x, y, z, s, s, s, Face.standing, wood);
  for (const h of [0.035, s - 0.1])
    faceBox(b, T.TIMBER, x, y + h, z, s + 0.076, 0.062, s + 0.076, Face.sides, brine);
}

export function hoopedBarrel(b: MeshComposer, x: number, y: number, z: number) {
  cylindricalShaft(b, T.TIMBER, x, z, y, y + 0.31, 0.211, 0.25, wood);
  cylindricalShaft(b, T.TIMBER, x, z, y + 0.31, y + 0.62, 0.25, 0.211, wood, Face.top);
  for (const h of [0.1, 0.46]) cylindricalShaft(b, T.VERDIGRIS, x, z, y + h, y + h + 0.063, 0.254, 0.254, brine);
}

export function amphora(b: MeshComposer, x: number, y: number, z: number, s = 1) {
  const part = (a: number, c: number, r: number, t: number) =>
    cylindricalShaft(b, T.TERRACOTTA_OCHRE, x, z, y + a * s, y + c * s, r * s, t * s, stone, 0, 6);
  part(0, 0.35, 0.085, 0.164);
  part(0.35, 0.5, 0.164, 0.063);
  part(0.5, 0.615, 0.063, 0.071);
  cylindricalShaft(b, T.TERRACOTTA_OCHRE, x, z, y + 0.615 * s, y + 0.66 * s, 0.088 * s, 0.088 * s, shade, Face.top, 6);
  for (const dir of [-1, 1]) {
    const p = (u: number, v: number): Point => [x + dir * u * s, y + v * s, z];
    beam(b, p(0.055, 0.575), p(0.182, 0.534), 0.032, T.TERRACOTTA_OCHRE, stone);
    beam(b, p(0.182, 0.534), p(0.13, 0.395), 0.032, T.TERRACOTTA_OCHRE, stone);
  }
}

/** Annular drum, open on both ends. The same rim section works for bronze mooring eyes. */
function wheel(
  b: MeshComposer,
  x: number,
  y: number,
  z: number,
  r: number,
  depth: number,
  thickness: number,
  layer: Layer,
  tint: number,
  turn = 0,
) {
  const at = frame(x, z, turn),
    n = r > 0.3 ? 10 : 6;
  const point = (i: number, s: number, inset = 0) =>
    at((r - inset) * Math.cos((i * tau) / n), y + (r - inset) * Math.sin((i * tau) / n), (s * depth) / 2);
  for (let i = 0; i < n; i++) {
    const j = i + 1;
    quad(b, layer, [point(i, -1), point(j, -1), point(j, 1), point(i, 1)], tint);
    quad(
      b,
      layer,
      [point(j, -1, thickness), point(i, -1, thickness), point(i, 1, thickness), point(j, 1, thickness)],
      tint,
    );
    for (const dir of [-1, 1]) {
      const a = dir > 0 ? i : j,
        c = dir > 0 ? j : i;
      quad(b, layer, [point(a, dir), point(c, dir), point(c, dir, thickness), point(a, dir, thickness)], tint);
    }
  }
}

function bollard(b: MeshComposer, x: number, z: number) {
  cylindricalShaft(b, T.TIMBER, x, z, deck, deck + 0.395, 0.114, 0.117, wood, 0, 6);
  for (const h of [0.19, 0.265])
    cylindricalShaft(b, T.LINEN_AWNING, x, z, deck + h, deck + h + 0.05, 0.143, 0.15, 0xd7bd91, 0, 6);
  cylindricalShaft(b, T.VERDIGRIS, x, z, deck + 0.395, deck + 0.505, 0.155, 0.15, bronze, Face.top, 6);
}

export function wharf(b: MeshComposer, w: number, d: number, tier: HarborTier, detail: Detail) {
  const west = -w / 2 + 0.085,
    east = -west,
    south = d / 2 - 0.035,
    north = -south;
  const edge = -2.56, pier = tier >= 7 ? pileX - 0.15 : west + 0.04;
  const end = tier === 12 ? pierEnd : south;
  // The head and the imperial return are solid stone. Leave open water between them.
  const coping = (a: number, c: number, l: number, k: number) => {
    const mask = Face.sides ^ (a === edge ? 0 : Face.right);
    const bands: ReadonlyArray<readonly [number, number]> = detail === 2
      ? [[submergedBase, algaeTop], [algaeTop, deck - 0.115]]
      : [[submergedBase, waterLow], [waterLow, algaeTop], [algaeTop, deck - 0.115]];
    for (const [lo, hi] of bands)
      faceBox(b, T.QUAY_ASHLAR, (a + c) / 2, lo, (l + k) / 2, c - a, hi - lo, k - l, mask, dryStone);
    faceBox(
      b,
      T.FLAGSTONE,
      (a + c) / 2,
      deck - 0.115,
      (l + k) / 2,
      c - a,
      0.115,
      k - l,
      mask | Face.top,
      stone,
    );
  };
  coping(edge, east, north, south);
  // Seat each turntable just inside the nosing, leaving the hook suspended over water.
  coping(cranePivot(tier, d)[0] - 0.79, edge, north, split);
  if (tier === 12) coping(southCrane[0] - 0.79, edge, end, south);
  if (detail) {
    faceBox(
      b,
      T.TIMBER,
      (edge + pier) / 2,
      deck - 0.22,
      (split + end) / 2,
      edge - pier,
      0.22,
      end - split,
      Face.standing,
      wood,
    );
    return;
  }
  const planks = Math.ceil((end - split) / 0.3),
    step = (end - split) / planks;
  for (let i = 0; i < planks; i++) {
    faceBox(
      b,
      T.TIMBER,
      (edge + pier) / 2,
      deck - 0.145,
      split + step * (i + 0.5),
      edge - pier,
      0.145,
      step - 0.013,
      Face.standing ^ Face.right,
      i % 3 ? wood : oak,
    );
  }
  const postX = pier + 0.15, first = split + 0.18, pitch = (end - split - 0.36) / 4;
  faceBox(
    b,
    T.TIMBER,
    postX,
    waterline,
    (split + end) / 2,
    0.198,
    deck - waterline - 0.145,
    end - split,
    Face.all ^ Face.top,
    brine,
  );
  for (let i = 0; i <= 4; i++) {
    const z = first + pitch * i;
    cylindricalShaft(b, T.TIMBER, postX, z, submergedBase, waterline, 0.114, 0.106, brine, 0, 6);
    if (i < 4)
      for (const side of [-1, 1])
        beam(
          b,
          [postX + side * 0.082, side > 0 ? -0.68 : 0.42, z],
          [postX + side * 0.082, side > 0 ? 0.42 : -0.68, z + pitch],
          0.063,
          T.TIMBER, brine,
        );
    if (i % 2 === 0) bollard(b, postX, z);
    if (i === 1 || i === 3) {
      wheel(b, pier - 0.036, deck - 0.11, z, 0.108, 0.056, 0.031, T.VERDIGRIS, bronze, -Math.PI / 2);
      beam(b, [pier, deck - 0.046, z], [pier - 0.045, deck - 0.046, z], 0.05, T.VERDIGRIS, bronze);
    }
  }
}

/** A stayed cedar derrick with a hand windlass, before the port acquires a treadwheel. */
export function derrick(b: MeshComposer) {
  const at = frame(0, 0, -0.11);
  const tip = at(-1.48, 2.04, 0);
  faceBox(b, T.TIMBER, 0, 0, 0, 1.12, 0.13, 0.88, Face.standing, brine, at);
  beam(b, at(0.13, 0.13, 0), at(0.13, 2.49, 0), 0.16, T.TIMBER, oak, true);
  beam(b, at(0.08, 0.32, 0), tip, 0.144, T.TIMBER, oak, true);
  for (const dir of [-1, 1]) {
    beam(b, at(0.45, 0.1, dir * 0.36), at(0.13, 1.55, 0), 0.107);
    beam(b, at(0.12, 2.36, 0.064 * dir), tip, 0.028, T.LINEN_AWNING, shade);
    beam(b, at(-0.25, 0.12, dir * 0.27), at(0.12, 0.95, dir * 0.07), 0.084);
  }
  beam(b, at(0.12, 0.77, -0.42), at(0.12, 0.77, 0.42), 0.166, T.TIMBER, wood, true);
  beam(b, at(0.12, 0.48, 0.43), at(0.12, 1.06, 0.43), 0.062, T.TIMBER, brine, true);
  beam(b, tip, at(-1.48, 0.71, 0), 0.038, T.LINEN_AWNING, shade);
  wheel(b, tip[0], 0.64, tip[2], 0.094, 0.05, 0.033, T.VERDIGRIS, bronze);
}

export function treadwheelCrane(
  b: MeshComposer,
  x: number,
  y: number,
  z: number,
  reach: number,
  detail: Detail = 0,
) {
  const p = frame(x, z, -0.11);
  const a = (u: number, h: number, v = 0) => p(u, y + h, v);
  faceBox(b, T.TIMBER, 0, y, 0, 1.22, 0.13, 0.86, Face.standing, brine, p);
  for (const dir of [-1, 1]) {
    beam(b, a(-0.51, 0.1, dir * 0.327), a(-0.115, 1.68, dir * 0.08), 0.118);
    beam(b, a(0.48, 0.1, dir * 0.327), a(-0.115, 1.68, dir * 0.08), 0.118);
    if (!detail) beam(b, a(-0.46, 0.18, dir * 0.31), a(0.21, 0.91, dir * 0.201), 0.076);
  }
  const head = a(-reach, 2.52);
  beam(b, a(0.22, 0.13), head, 0.162, T.TIMBER, oak, true);
  const axle = a(0.39, 0.82, 0.39);
  beam(b, a(0.39, 0.82, -0.32), a(0.39, 0.82, 0.68), 0.147, T.VERDIGRIS, bronze, true);
  wheel(b, axle[0], axle[1], axle[2], 0.611, 0.33, 0.083, T.TIMBER, oak, -0.11);
  if (detail) return;
  beam(b, a(-0.115, 1.68, -0.19), a(-0.115, 1.68, 0.19), 0.124, T.TIMBER, oak, true);
  beam(b, a(-0.115, 1.68), a(0.044 - reach * 0.8, 2.042), 0.088);
  beam(b, a(-0.1, 1.68), head, 0.029, T.LINEN_AWNING, shade);
  beam(b, head, a(-reach, 0.94), 0.03, T.LINEN_AWNING, shade);
  cylindricalShaft(
    b,
    T.TIMBER,
    head[0],
    head[2],
    y + 0.77,
    y + 0.99,
    0.107,
    0.094,
    oak,
    Face.top | Face.bottom,
    6,
  );
  for (let i = 0; i < 8; i++) {
    const u = Math.cos((i * tau) / 8),
      v = Math.sin((i * tau) / 8);
    beam(b, a(0.39 + u * 0.049, 0.82 + v * 0.049, 0.41), a(0.39 + u * 0.56, 0.82 + v * 0.56, 0.41), 0.065);
  }
  beam(b, a(0.38, 0.115, 0.59), a(0.39, 0.86, 0.59), 0.095);
  wheel(b, head[0], y + 0.72, head[2], 0.09, 0.043, 0.028, T.VERDIGRIS, bronze);
}

// Station offsets, beam and sheer. Each strake follows both the rising bow and the tucked stern.
const stations = [
  [-2.03, 0.026, 0.55],
  [-1.71, 0.332, 0.29],
  [-1.26, 0.545, 0.112],
  [-0.65, 0.637, 0.04],
  [0, 0.661, 0],
  [0.82, 0.629, 0.053],
  [1.44, 0.5, 0.149],
  [1.86, 0.305, 0.315],
  [2.12, 0.055, 0.59],
] as const;

export function addCurvedShipHull(b: MeshComposer, x: number, z: number, detail: Detail = 0, lastPost = pierEnd - 0.18) {
  const sy = (h: number) => h + shipDrop;
  if (detail) {
    for (let i = 0; i < 8; i += 2) {
      const a = stations[i]!,
        c = stations[i + 2]!;
      const edge = (s: (typeof stations)[number], dir: number): Point => [x + s[1] * dir, sy(0.68 + s[2]), z + s[0]];
      for (const dir of [-1, 1]) {
        const l = dir > 0 ? c : a,
          k = dir > 0 ? a : c;
        quad(b, T.TIMBER, [[x, sy(0.02), z + l[0]], [x, sy(0.02), z + k[0]], edge(k, dir), edge(l, dir)], wood);
      }
      quad(b, T.TIMBER, [edge(c, -1), edge(c, 1), edge(a, 1), edge(a, -1)], wood);
    }
    return;
  }
  for (let i = 0; i < stations.length - 1; i++) {
    const a = stations[i]!,
      c = stations[i + 1]!;
    for (const sign of [-1, 1]) {
      const p = (s: (typeof stations)[number], level: number): Point => {
        const [u, r, h] = s;
        const cross = [
          [r * 0.24, 0.025 + h * 0.36],
          [r * 0.76, 0.258 + h * 0.61],
          [r, 0.539 + h * 0.8],
          [r, 0.72 + h],
          [r * 0.98, 0.792 + h],
          [r * 0.82, 0.792 + h],
          [r * 0.82, 0.495],
        ] as const;
        const [beam, y] = cross[level]!;
        return [x + sign * beam, sy(y), z + u];
      };
      for (let j = 0; j < 6; j++) {
        const l = sign > 0 ? c : a,
          k = sign > 0 ? a : c;
        quad(
          b,
          T.TIMBER,
          [p(l, j), p(k, j), p(k, j + 1), p(l, j + 1)],
          [brine, oak, wood, brine, wood, oak][j]!,
          rectUV(l[0] * 0.45, 0, k[0] * 0.45, 0.085),
        );
      }
    }
    const edge = (s: (typeof stations)[number], dir: number): Point => [x + s[1] * 0.82 * dir, sy(0.495), z + s[0]];
    quad(b, T.TIMBER, [edge(c, -1), edge(c, 1), edge(a, 1), edge(a, -1)], wood);
    const keel = (s: (typeof stations)[number], dir: number): Point => [
      x + s[1] * 0.24 * dir,
      sy(0.025 + s[2] * 0.36),
      z + s[0],
    ];
    quad(b, T.TIMBER, [keel(a, -1), keel(a, 1), keel(c, 1), keel(c, -1)], brine);
  }
  for (const [u, r, h] of [stations[0], stations[8]]) {
    const s = Math.sign(u);
    quad(
      b,
      T.TIMBER,
      [
        [x - s * r * 0.24, sy(0.025 + h * 0.36), z + u],
        [x + s * r * 0.24, sy(0.025 + h * 0.36), z + u],
        [x + s * r, sy(0.792 + h), z + u],
        [x - s * r, sy(0.792 + h), z + u],
      ],
      wood,
    );
    beam(b, [x, sy(0.495), z + u], [x, sy(0.91 + h), z + u], 0.114, T.TIMBER, wood, true);
    beam(b, [x, sy(0.9 + h), z + u], [x, sy(0.98 + h), z + u - Math.sign(u) * 0.18], 0.048, T.TIMBER, wood, true);
  }
  woodenCrate(b, x, sy(0.495), z + 1, 0.41);
  woodenCrate(b, x + 0.145, sy(0.495), z - 0.89, 0.365);
  woodenCrate(b, x - 0.204, sy(0.495), z - 0.95, 0.275);
  beam(b, [x + 0.38, sy(1.01), z - 1.62], [pileX, 0.81, split + 0.18], 0.022, T.LINEN_AWNING, shade);
  beam(b, [x + 0.47, sy(0.93), z + 1.44], [pileX, 0.81, lastPost], 0.022, T.LINEN_AWNING, shade);
}

export function addBillowingSail(b: MeshComposer, x: number, z: number, detail: Detail = 0) {
  const sy = (h: number) => h + shipDrop;
  cylindricalShaft(b, T.TIMBER, x, z, sy(0.495), sy(3.54), 0.073, 0.047, oak, Face.top, 6);
  const at = frame(x, z, -1.07);
  beam(b, at(-1.22, sy(3.3), 0.069), at(1.22, sy(3.3), 0.069), 0.071, T.TIMBER, oak, true);
  if (!detail)
    for (const dir of [-1, 1]) {
      beam(b, at(dir * 1.18, sy(3.3), 0.07), at(0, sy(3.52), 0), 0.021, T.LINEN_AWNING, shade);
      beam(b, at(dir * 1.02, sy(1.59), 0.094), [x, sy(0.99), z + dir * 1.6], 0.021, T.LINEN_AWNING, shade);
    }
  const cols = detail ? 2 : 4,
    rows = detail ? 3 : 4;
  const point = (u: number, v: number) =>
    at(
      (u - 0.5) * (2.04 + v * 0.22),
      sy(1.59 + 1.71 * v - 0.12 * Math.sin(u * Math.PI) * (1 - v)),
      0.094 + (0.25 + 0.094 * Math.sin(u * Math.PI)) * Math.sin(v * Math.PI),
    );
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++) {
      const a = i / cols,
        c = (i + 1) / cols,
        l = j / rows,
        k = (j + 1) / rows;
      // Fit each sewn panel to one cream stripe of the woven linen, leaving the red stripes for canopies.
      for (const dir of [-1, 1]) {
        const left = dir > 0 ? a : c,
          right = dir > 0 ? c : a;
        quad(
          b,
          T.LINEN_AWNING,
          [point(left, l), point(right, l), point(right, k), point(left, k)],
          i % 2 ? stone : cream,
          rectUV(0.215, l, 0.283, k),
        );
      }
    }
}

/** Average shared-vertex normals on the billowing linen sail (separating front vs back faces). */
export function smoothSailNormals(geo: BufferGeometry) {
  const pos = geo.getAttribute("position");
  const norm = geo.getAttribute("normal");
  const tex = geo.getAttribute("aTexLayer");
  if (!pos || !norm || !tex) return;
  const minY = 1.25 + shipDrop;
  const buckets = new Map<string, { idxs: number[]; nx: number[]; ny: number[]; nz: number[] }>();
  for (let i = 0; i < pos.count; i++) {
    const layer = tex.getX(i);
    const py = pos.getY(i);
    if (Math.abs(layer - T.LINEN_AWNING) > 0.25 || py < minY || pos.getX(i) > -3.1) continue;
    const key = `${Math.round(pos.getX(i) * 500)},${Math.round(py * 500)},${Math.round(pos.getZ(i) * 500)}`;
    let b = buckets.get(key);
    if (!b) {
      b = { idxs: [], nx: [], ny: [], nz: [] };
      buckets.set(key, b);
    }
    b.idxs.push(i);
    b.nx.push(norm.getX(i));
    b.ny.push(norm.getY(i));
    b.nz.push(norm.getZ(i));
  }
  for (const b of buckets.values()) {
    if (b.idxs.length < 2) continue;
    const outX = new Float64Array(b.idxs.length);
    const outY = new Float64Array(b.idxs.length);
    const outZ = new Float64Array(b.idxs.length);
    for (let a = 0; a < b.idxs.length; a++) {
      let sx = 0, sy = 0, sz = 0;
      for (let c = 0; c < b.idxs.length; c++) {
        // Keep front and back sail faces separate so opposing normals never cancel.
        const dot = b.nx[a]! * b.nx[c]! + b.ny[a]! * b.ny[c]! + b.nz[a]! * b.nz[c]!;
        if (dot > 0.25) {
          sx += b.nx[c]!;
          sy += b.ny[c]!;
          sz += b.nz[c]!;
        }
      }
      const len = Math.hypot(sx, sy, sz) || 1;
      outX[a] = sx / len;
      outY[a] = sy / len;
      outZ[a] = sz / len;
    }
    for (let a = 0; a < b.idxs.length; a++) {
      norm.setXYZ(b.idxs[a]!, outX[a]!, outY[a]!, outZ[a]!);
    }
  }
  norm.needsUpdate = true;
}
