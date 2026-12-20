import { TEX_LAYER as T, type Point } from "../builder";
import type { AnimatedSubPart } from "../types";
import { Masonry, topiary, turned, type CivicSite } from "./citadel";
import {
  Face,
  beam,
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
} from "./geometry";
import { grainSack, industryLot, roll } from "./storage-kit";
import { tradeHall } from "./workshops-kit";

const base = 0.127,
  straw = 0xf0bc54;
const sizes = [6.8, 7.2, 7.6, 7.8, 8, 8, 8.2, 8.2, 8.4, 8.4] as const;

/** A forked trunk carries a low, broad umbrella. Each overlapping crown has smooth pole normals. */
function olive({ b, lod }: CivicSite, x: number, z: number, h: number, pine = false) {
  const branch = h * (pine ? 0.661 : 0.433);
  const reach = pine ? 0.54 : 0.443;
  cylindricalShaft(
    b,
    T.PINE_BARK,
    x,
    z,
    base,
    Math.max(branch + 0.227, h - (pine ? 0.529 : 0.884)),
    0.154,
    0.078,
    oak,
    0,
    lod ? 5 : 8,
  );
  const count = lod === 2 ? 1 : lod ? 3 : 6;
  for (let i = 0; i < count; i++) {
    const a = (i * tau) / 5,
      dx = i ? reach * Math.sin(a) : 0,
      dz = i ? reach * Math.cos(a) : 0;
    const y = i ? h - 0.321 + 0.136 * Math.sin(i * 2.7) : h;
    const r = lod === 2 ? 0.883 : i ? 0.469 + 0.083 * Math.cos(a * 4) : 0.593;
    const d = pine ? 0.742 : 1.183;
    if (i && !lod) beam(b, [x, branch, z], [x + dx, y - 0.096, z + dz], 0.081, T.PINE_BARK, oak);
    turned(
      b,
      x + dx,
      z + dz,
      [
        [0, y - d],
        [r * 0.864, y - d * 0.764],
        [r, y - d * 0.434],
        [r * 0.733, y - d * 0.198],
        [0, y],
      ],
      lod === 2 ? 5 : lod ? 6 : 8,
      T.FOLIAGE,
      [0x728442, 0x546935, 0x637642, 0x7d8b4e][i % 4]!,
    );
  }
}

function boundary({ b, lod }: CivicSite, level: number) {
  for (const sign of [-1, 1]) {
    const x = sign * 3.707;
    faceBox(b, T.COASTAL_ROCK, x, base, 0, 0.186, 0.379, 7.417, Face.standing, 0xd4bd94);
    faceBox(b, T.COASTAL_ROCK, sign * 2.165, base, 3.588, 2.795, 0.379, 0.18, Face.standing, 0xd4bd94);
    if (lod) continue;
    for (let i = 0; i < 14; i++) {
      const z = i * 0.518 - 3.374;
      faceBox(
        b,
        T.TRAVERTINE,
        x,
        0.506,
        z,
        0.236,
        0.108 + 0.035 * Math.sin(i * 4),
        0.503,
        Face.standing,
        i % 2 ? stone : shade,
      );
    }
    for (let i = 0; i < 5; i++)
      faceBox(
        b,
        T.TRAVERTINE,
        sign * (1.051 + i * 0.556),
        0.506,
        3.588,
        0.537,
        0.106,
        0.225,
        Face.standing,
        shade,
      );
    if (level >= 4)
      for (const z of [-3.455, -0.243, 3.478])
        faceBox(b, T.TIMBER, x, 0.506, z, 0.152, 0.517, 0.156, Face.standing, oak);
  }
}

/** Fold each drill over a ridge, then scatter heads along both shoulders of the crop. */
function field(s: CivicSite, x: number, w: number, n: number, flax: boolean) {
  const { b, lod } = s;
  const color = flax ? 0x638d64 : 0xffdf84;
  const near = 3.279,
    far = 0.733;
  const rows = lod === 2 ? Math.ceil(n / 2) : n;
  faceBox(b, T.LOAM, x, base, 2.004, w, 0.071, 2.719, Face.standing, 0xc08651);
  const step = w / rows,
    h = flax ? 0.643 : 0.871;
  for (let i = 0; i < rows; i++) {
    const cx = x - w / 2 + (i + 0.5) * step,
      r = step * 0.435,
      top = h + 0.045 * Math.sin(i * 5);
    const tint = i % 2 ? color : flax ? 0x739c69 : 0xf9cd6b;
    const layer = flax ? T.MEADOW : T.OCHRE_STUCCO;
    const edge = (j: number, z: number): Point => [cx + j * r, j ? 0.198 : top, z];
    for (const sign of [-1, 1]) {
      const l = sign < 0 ? -1 : 0,
        k = l + 1;
      quad(
        b,
        layer,
        [edge(l, near), edge(k, near), edge(k, far), edge(l, far)],
        tint,
        undefined,
        sign < 0 ? [0.644, 1, 1, 0.644] : [1, 0.644, 0.644, 1],
      );
      const z = sign > 0 ? near : far;
      b.face(tint, edge(-sign, z), edge(sign, z), edge(0, z), undefined, layer);
    }
    if (lod === 2) continue;
    const heads = lod ? 4 : 12;
    for (let j = 0; j < heads; j++) {
      const z = far + 0.117 + ((near - far - 0.238) * j) / (heads - 1);
      const dx = Math.sin(i * 35 + j * 8) * r * 0.413;
      const cy = top - 0.057 + 0.048 * Math.cos(j * 2.7 + i);
      if (flax) {
        const c = j % 2 ? 0x75a4e7 : 0xb9c9fa;
        const rad = lod ? 0.106 : 0.084;
        const p = (a: number): Point => [cx + rad * Math.sin(a), cy + 0.106, z + rad * Math.cos(a)];
        for (let k = 0; k < 4; k++)
          b.face(c, [cx, cy - 0.075, z], p((k * tau) / 4), p(((k + 1) * tau) / 4), undefined, T.CREAM_STUCCO);
      } else {
        for (const dir of [-1, 1]) {
          const u = cx + dir * r * 0.67;
          const tip: Point = [cx + dx + dir * 0.065, cy + 0.178, z + 0.065];
          const a: Point = [u, 0.376, z - 0.103],
            d: Point = [u, 0.376, z + 0.103];
          b.face(0xffda73, a, d, tip, undefined, layer);
          b.face(0xf8c460, d, a, tip, undefined, layer);
        }
      }
    }
  }
}

function trough({ b, lod }: CivicSite, x: number, z: number, y: number, wet: boolean) {
  const w = wet ? 2.389 : 1.662,
    d = wet ? 1.626 : 0.92;
  const layer = wet ? T.TRAVERTINE : T.QUAY_ASHLAR;
  for (const sign of [-1, 1]) {
    faceBox(b, layer, x + (sign * (w - 0.13)) / 2, y, z, 0.13, 0.36, d);
    faceBox(b, layer, x, y, z + (sign * (d - 0.13)) / 2, w - 0.26, 0.36, 0.13);
  }
  faceBox(
    b,
    wet ? T.VERDIGRIS : T.LOAM,
    x,
    y + 0.215,
    z,
    w - 0.26,
    0.069,
    d - 0.26,
    Face.top,
    wet ? 0x59bab6 : 0xb56745,
  );
  if (!lod && wet)
    for (const u of [-0.701, 0, 0.701]) {
      const at = frame(x + u, z, 0);
      for (let i = -2; i <= 2; i++)
        beam(
          b,
          at(i * 0.083, y + 0.301, -0.437),
          at(i * 0.083, y + 0.301, 0.437),
          0.077,
          T.LINEN_AWNING,
          straw,
          true,
        );
      beam(b, at(-0.219, y + 0.352, 0), at(0.219, y + 0.352, 0), 0.042, T.TIMBER, oak);
    }
}

function hay(b: Masonry, x: number, z: number, y: number, lod: Detail) {
  faceBox(b, T.LINEN_AWNING, x, y, z, 0.772, 0.416, 0.513, Face.standing, straw);
  if (!lod)
    for (const dx of [-0.22, 0.22])
      faceBox(b, T.TIMBER, x + dx, y, z, 0.033, 0.435, 0.543, Face.front | Face.back | Face.top, oak);
}

function mill(s: CivicSite, level: number, imperial: boolean): AnimatedSubPart | void {
  const { b, lod, roof } = s;
  const x = 2.172,
    z = -1.834,
    h = 3.594 + 0.098 * level;
  const n = lod === 2 ? 6 : lod ? 10 : 16;
  turned(
    b,
    x,
    z,
    [
      [0.891, base],
      [0.662, h],
    ],
    n,
    T.TRAVERTINE,
    stone,
  );
  if (!lod) {
    for (let i = 0; i < 8; i++) {
      const a = (i * tau) / 8,
        at = frame(x, z, a);
      const p = (u: number, y: number): Point => at(u, y, 0.912 - ((y - base) * 0.229) / (h - base));
      quad(
        b,
        T.SHUTTER_TIMBER,
        [p(-0.128, h - 1.243), p(0.128, h - 1.243), p(0.128, h - 0.718), p(-0.128, h - 0.718)],
        oak,
        rectUV(0, 0, 1, 1),
      );
    }
    faceBox(b, T.CEDAR_DOOR, x, base, z + 0.867, 0.539, 1.316, 0.132, Face.standing, wood);
    cylindricalShaft(b, T.TRAVERTINE_RUSTICATED, x, z, base, 0.458, 0.948, 0.928, shade, 0, n);
    cylindricalShaft(b, T.LAPIS_FRIEZE, x, z, h - 0.254, h, 0.714, 0.694, cream, 0, n);
  }
  turned(
    roof,
    x,
    z,
    [
      [0.901, h],
      [0.764, h + 0.232],
      [0, h + 0.756],
    ],
    n,
    T.TERRACOTTA_CRIMSON,
    0xe6a581,
    false,
  );
  const pivot: Point = imperial ? [x, h + 0.736, z] : [x, h - 0.136, z + 1.018];
  if (!imperial) beam(b, [x, pivot[1], z + 0.404], [x, pivot[1], pivot[2] - 0.063], 0.159, T.TIMBER, oak, true);
  const rotor = lod ? b : new Masonry();
  const pt = (u: number, v: number, w: number): Point =>
    lod ? [u + pivot[0], v + pivot[1], w + pivot[2]] : [u, v, w];
  if (imperial) {
    beam(rotor, pt(0, 0, 0), pt(0, 1.778, 0), 0.139, T.TIMBER, oak, true);
    for (let k = 0; k < 4; k++) {
      const at = frame(0, 0, (k * tau) / 4);
      const q = (u: number, y: number, d: number) => pt(...at(u, y, d));
      for (const y of lod ? [0.134] : [0.134, 1.615])
        beam(rotor, q(0, y, 0), q(0.951, y, y > 1 ? 0.229 : 0), lod ? 0.04 : 0.064);
      for (const sign of [-1, 1])
        quad(
          rotor,
          T.LINEN_AWNING,
          [
            q(0.667 + sign * 0.261, 0.134, 0),
            q(0.667 - sign * 0.261, 0.134, 0),
            q(0.667 - sign * 0.261, 1.615, 0.229),
            q(0.667 + sign * 0.261, 1.615, 0.229),
          ],
          cream,
        );
    }
  } else {
    for (let i = 0; i < 4; i++) {
      const a = 0.747 + (i * tau) / 4,
        c = Math.cos(a),
        d = Math.sin(a);
      const p = (r: number, t: number) => pt(c * r - d * t, d * r + c * t, t * 0.45);
      if (lod !== 2) beam(rotor, p(0.136, 0), p(1.769, 0), 0.082, T.TIMBER, wood, true);
      for (const side of [-1, 1]) {
        const u = side > 0 ? 0 : 0.394,
          v = 0.394 - u;
        quad(
          rotor,
          T.LINEN_AWNING,
          [p(lod === 2 ? 0.087 : 0.454, u), p(1.723, u), p(1.723, v), p(lod === 2 ? 0.087 : 0.454, v)],
          cream,
          rectUV(0.216, 0, 0.28, 1),
        );
      }
      if (!lod) {
        beam(rotor, p(0.428, 0.394), p(1.739, 0.394), 0.05);
        for (let j = 0; j < 5; j++) beam(rotor, p(0.451 + j * 0.315, 0), p(0.451 + j * 0.315, 0.394), 0.04);
      }
    }
    if (!lod) roll(rotor, 0, 0, 0, 0.283, 0.155, 8, T.VERDIGRIS, bronze);
    else faceBox(rotor, T.VERDIGRIS, pivot[0], pivot[1] - 0.144, pivot[2], 0.285, 0.288, 0.238, Face.all, bronze);
  }
  if (!lod) return { geometry: rotor.build(), pivot, mode: imperial ? "spinY" : "spinZ" };
}

function estate(s: CivicSite, level: number, flax: boolean, imperial = false, estateStore = false) {
  const { b, lod } = s;
  faceBox(b, T.MEADOW, 0, 0, 0, 7.749, base, 7.74, Face.standing, 0xd5b773);
  const tower = !flax && level >= 3;
  const loft = level >= 6;
  tradeHall(s, {
    plan: { x: -1.248, z: -2.043, w: 3.652, d: 2.474 },
    y: base,
    eaves: loft ? 3.632 : 2.287,
    layer: flax ? T.CREAM_STUCCO : T.TRAVERTINE,
    loft: loft ? T.CREAM_STUCCO : undefined,
    tile: flax ? T.TERRACOTTA_OCHRE : T.TERRACOTTA,
  });
  if (lod !== 2) boundary(s, level);
  field(s, -1.998, 2.941, level >= 5 ? 7 : 5, flax);
  if (flax) {
    trough(s, 1.856, 2.181, base, true);
    olive(s, 2.589, -2.636, 2.856);
    if (lod === 2) return;
    for (const x of [1.209, 3.096]) faceBox(b, T.TIMBER, x, base, -0.862, 0.094, 1.742, 0.093, Face.sides, wood);
    beam(b, [1.056, 1.923, -0.862], [3.255, 1.923, -0.862], 0.108, T.TIMBER, oak, true);
    for (let i = 0; i < 4; i++) {
      const x = 1.524 + i * 0.426;
      turned(
        b,
        x,
        -0.862,
        [
          [0.175, 0.636],
          [0.074, 1.482],
          [0.153, 1.82],
          [0, 2.009],
        ],
        lod ? 5 : 8,
        T.LINEN_AWNING,
        straw,
      );
      if (!lod) cylindricalShaft(b, T.TIMBER, x, -0.862, 1.426, 1.527, 0.104, 0.106, oak);
    }
    for (const x of [1.109, 1.978, 2.847]) {
      turned(
        b,
        x,
        0.37,
        [
          [0.251, base],
          [0.371, 0.666],
          [0.317, 0.689],
          [0, 0.489],
        ],
        lod ? 6 : 10,
        T.TIMBER,
        0xda9e5e,
      );
      if (!lod)
        for (const y of [0.264, 0.428, 0.574])
          cylindricalShaft(b, T.LINEN_AWNING, x, 0.37, y, y + 0.057, 0.174 + y * 0.36, 0.194 + y * 0.36, cream);
    }
    return;
  }
  field(s, 2.045, 2.704, level >= 7 ? 7 : 5, estateStore);
  if (!tower) olive(s, 2.162, -2.344, 2.837);
  if (lod !== 2) {
    for (const x of [-3.347, 3.343]) topiary(b, x, -0.478, base, 2.046, false);
    faceBox(b, T.TIMBER, -1.051, base, 0.016, 3.217, 0.087, 1.162, Face.standing, 0xcd9859);
    for (const x of [0.923, 1.756, 2.59]) hay(b, x, 0.001, base, lod);
    if (!lod) for (const x of [1.346, 2.173]) hay(b, x, 0.001, base + 0.416, lod);
    if (estateStore && !lod) {
      for (const x of [-2.341, -1.827, -0.442, 0.062]) grainSack(b, x, 0.214, 0.012, 0.226, 0);
    }
    if (imperial) {
      faceBox(b, T.MARBLE_POLYCHROME, -1.167, 0.214, 0.014, 1.995, 0.103, 1.089);
      for (const x of [-2.143, -0.191])
        cylindricalShaft(b, T.FLUTED_TRAVERTINE, x, 0.014, 0.317, 2.248, 0.137, 0.119, stone);
      faceBox(b, T.TRAVERTINE_TRIM, -1.167, 2.248, 0.014, 2.322, 0.187, 0.333);
    }
  }
  if (tower) return mill(s, level, imperial);
}

/** A suspended load moves in local coordinates. The timber mast and windlass stay planted. */
function derrick({ b, lod }: CivicSite, x: number, y: number, z: number, level: number, clay: boolean) {
  const high = y + 2.457 + level * 0.076;
  faceBox(b, T.TRAVERTINE_RUSTICATED, x, y, z, 0.549, 0.48, 0.576);
  faceBox(b, T.TIMBER, x, y + 0.48, z, 0.207, high - y - 0.48, 0.222, Face.standing, wood);
  const pivot: Point = [x, high - 0.194, z];
  const move = level >= (clay ? 2 : 3) && !lod;
  const arm = move && !clay ? new Masonry() : b;
  const p = (u: number, v: number, w: number): Point =>
    arm === b ? [pivot[0] + u, pivot[1] + v, pivot[2] + w] : [u, v, w];
  beam(arm, p(-1.951, 0, 0), p(0.467, 0, 0), 0.133, T.TIMBER, wood, true);
  if (lod === 2) return;
  beam(arm, p(-1.502, 0, 0), p(0, -0.962, 0), 0.062, T.TIMBER, oak);
  roll(b, x, y + 0.864, z + 0.154, 0.632, 0.141, 8, T.TIMBER, oak, wood);
  const a = move ? (clay ? new Masonry() : arm) : b;
  const u = move ? -1.814 : x - 1.814,
    v = move ? 0 : pivot[1],
    w = move ? 0 : z;
  beam(a, [u, v, w], [u, v - 1.466, w], 0.023, T.LINEN_AWNING, shade);
  if (clay) {
    turned(
      a,
      u,
      w,
      [
        [0.154, v - 1.657],
        [0.223, v - 1.316],
        [0, v - 1.368],
      ],
      8,
      T.TIMBER,
      wood,
    );
    cylindricalShaft(a, T.VERDIGRIS, u, w, v - 1.454, v - 1.404, 0.221, 0.231, bronze);
    if (!lod)
      for (const dir of [-1, 1])
        beam(a, [u, v - 1.091, w], [u + dir * 0.195, v - 1.348, w], 0.024, T.LINEN_AWNING, cream);
  } else faceBox(a, T.VERDIGRIS, u, v - 1.547, w, 0.102, 0.175, 0.102, Face.all, bronze);
  if (move) return { geometry: a.build(), pivot, mode: clay ? "bobY" : "swayY" } satisfies AnimatedSubPart;
}

function sawmill(s: CivicSite, level: number) {
  const { b, lod } = s;
  faceBox(b, T.LOAM, 0, 0, 0, 7.756, base, 7.735, Face.standing, 0xd7b477);
  tradeHall(s, {
    plan: { x: -1.397, z: -1.749, w: 3.691, d: 2.312 },
    y: base,
    eaves: level >= 6 ? 3.763 : 2.446,
    layer: T.HALF_TIMBER,
    entrance: "open",
    loft: level >= 6 ? T.HALF_TIMBER : undefined,
  });
  olive(s, 2.671, -2.564, 3.664 + level * 0.09, true);
  if (lod === 2) faceBox(b, T.TIMBER, 1.977, base, -0.041, 2.612, 1.04, 1.558, Face.standing, wood);
  if (lod !== 2) {
    olive(s, 1.311, -2.132, 2.829);
    if (!lod && level >= 4) olive(s, -2.831, 0.629, 2.959, true);
    for (let j = 0; j < (lod ? 2 : 3); j++)
      for (let i = 0; i < 4 - j; i++)
        roll(
          b,
          1.977,
          0.321 + j * 0.382,
          -0.618 + i * 0.405 + j * 0.203,
          2.612,
          0.194,
          lod ? 8 : 10,
          T.PINE_BARK,
          oak,
          0xeac288,
        );
    for (let j = 0; j < (lod ? 1 : 4); j++)
      faceBox(
        b,
        T.TIMBER,
        -2.161,
        base + j * 0.182,
        2.395,
        2.304 - j * 0.072,
        0.182,
        0.814,
        Face.standing,
        j % 2 ? wood : 0xcb9964,
      );
    if (!lod)
      for (const x of [-3.016, -1.307])
        for (const z of [1.894, 2.897]) faceBox(b, T.TIMBER, x, base, z, 0.11, 0.961, 0.102, Face.standing, oak);
    turned(
      b,
      -0.461,
      1.102,
      [
        [0.438, base],
        [0.331, 0.649],
        [0.342, 0.745],
        [0, 0.785],
      ],
      lod ? 7 : 12,
      T.PINE_BARK,
      wood,
    );
    beam(b, [-0.596, 0.753, 1.102], [0.118, 1.528, 1.102], 0.061, T.TIMBER, wood, true);
    faceBox(b, T.VERDIGRIS, -0.581, 0.746, 1.102, 0.29, 0.173, 0.131, Face.all, bronze);
  }
  return derrick(s, 2.331, base, 2.405, level, false);
}

function excavation(s: CivicSite, level: number) {
  const { b, lod } = s;
  // Build outwards from the floor. No surface spans the hole, even at survey distance.
  const ledge = 1.071;
  faceBox(b, T.LOAM, 0, 0, 0, 7.722, base, 7.715, Face.standing, 0xbc6c45);
  const ring = (w: number, d: number, y: number, x = -0.782, z = 1.002): Point[] => [
    [x - w, y, z + d],
    [x + w, y, z + d],
    [x + w, y, z - d],
    [x - w, y, z - d],
  ];
  const steps = [
    ring(1.688, 1.14, base),
    ring(1.799, 1.303, 0.482),
    ring(2.044, 1.503, 0.482),
    ring(2.242, 1.692, 0.749),
    ring(2.376, 1.822, 0.749),
    ring(2.526, 1.961, ledge),
    ring(3.861, 3.8575, ledge, 0, 0),
    ring(3.861, 3.8575, base, 0, 0),
  ];
  for (let i = 0; i < 4; i++)
    for (let j = 1; j < steps.length; j++) {
      const inner = steps[j - 1]!,
        outer = steps[j]!,
        k = (i + 1) % 4;
      if (j % 2 === 0) {
        // Square-cut corners keep the horizontal ledges disjoint.
        const a = outer[i]!,
          c = outer[k]!,
          d = inner[k]!,
          e = inner[i]!;
        const p: Point = [i % 2 ? a[0] : e[0], a[1], a[2]],
          q: Point = [i % 2 ? c[0] : d[0], c[1], c[2]];
        const r: Point = [d[0], d[1], i % 2 ? c[2] : d[2]],
          t: Point = [e[0], e[1], i % 2 ? a[2] : e[2]];
        quad(b, T.OCHRE_STUCCO, [p, q, r, t], 0xdb935f);
        continue;
      }
      quad(b, T.LOAM, [outer[i]!, outer[k]!, inner[k]!, inner[i]!], 0xb56445);
    }
  tradeHall(s, {
    plan: { x: -1.71, z: -2.475, w: 3.252, d: 1.829 },
    y: ledge,
    eaves: ledge + 1.904 + level * 0.051,
    entrance: "open",
    layer: T.OCHRE_STUCCO,
    tile: T.TERRACOTTA_OCHRE,
  });
  const ramp = (u: number, v: number, h = 0): Point => [
    -1.485 + u,
    ledge + 0.048 - (ledge - base) * v + h,
    -1.058 + 2.458 * v,
  ];
  quad(b, T.TIMBER, [ramp(-0.49, 1), ramp(0.49, 1), ramp(0.49, 0), ramp(-0.49, 0)], wood);
  for (const sign of [-1, 1]) beam(b, ramp(sign * 0.489, 0), ramp(sign * 0.489, 1), 0.113, T.TIMBER, oak, true);
  if (lod !== 2) {
    trough(s, 2.776, 1.084, ledge, false);
    trough(s, 2.776, 2.52, ledge, false);
    if (!lod) {
      for (let i = 0; i < 13; i++)
        beam(b, ramp(-0.451, i / 13, 0.045), ramp(0.451, i / 13, 0.045), 0.046, T.TIMBER, oak);
      for (const z of [0.226, 1.116, 2.028])
        for (const x of [-3.165, 1.521])
          faceBox(b, T.TIMBER, x, 0.384, z, 0.086, 0.971, 0.107, Face.standing, oak);
      for (const x of [-3.165, 1.521])
        for (const y of [0.769, 1.015])
          faceBox(b, T.TIMBER, x, y, 1.093, 0.194, 0.182, 2.951, Face.standing, wood);
      // Timber shoring faces into the cut. The barrow stands beside the windlass.
      for (const x of [-2.654, -0.618, 0.458, 1.263]) {
        faceBox(b, T.TIMBER, x, 0.383, -0.593, 0.119, 0.85, 0.104, Face.standing, oak);
      }
      for (const y of [0.688, 0.932])
        faceBox(b, T.TIMBER, 0.464, y, -0.607, 1.879, 0.183, 0.236, Face.standing, wood);
      if (level >= 3) {
        const x = 2.891;
        roll(b, x, ledge + 0.211, -1.466, 0.115, 0.211, 10, T.TIMBER, wood, oak);
        faceBox(b, T.TIMBER, x, ledge + 0.42, -2.066, 0.697, 0.144, 1.025, Face.all, wood);
        for (const sign of [-1, 1]) {
          const u = x + sign * 0.195;
          beam(b, [u, ledge + 0.23, -1.492], [u, ledge + 0.675, -3.207], 0.081, T.TIMBER, oak, true);
          faceBox(b, T.TIMBER, x + sign * 0.103, ledge, -2.339, 0.079, 0.42, 0.097, Face.sides, wood);
          faceBox(b, T.TIMBER, x + sign * 0.327, ledge + 0.564, -2.066, 0.079, 0.269, 1.025, Face.standing, oak);
        }
        faceBox(b, T.LOAM, x, ledge + 0.564, -2.066, 0.568, 0.184, 0.897, Face.standing, 0xd18c59);
      }
      for (let k = 0; k < (level >= 7 ? 12 : 8); k++) {
        const x = -0.553 + (k % 4) * 0.415,
          z = -2.708 + Math.floor((k % 8) / 4) * 0.646;
        faceBox(
          b,
          T.ROMAN_BRICK,
          x,
          ledge + Math.floor(k / 8) * 0.284,
          z,
          0.372,
          0.284,
          0.592,
          Face.standing,
          0xd78b68,
        );
      }
    }
  }
  return derrick(s, 2.202, ledge, -1.602, level, true);
}

function rural(role: string, level: number, draw: (s: CivicSite, level: number) => void | AnimatedSubPart) {
  const mega = role === "megaExtractor",
    grand = role === "citadelExtractor";
  const width = mega ? 5.6 : grand ? 7.6 : sizes[level - 1]!,
    depth = mega ? 5.4 : grand ? 7.4 : width;
  return industryLot(
    mega || grand ? role : role + "L" + level,
    width,
    depth,
    7.8,
    7.8,
    0.776 + level * 0.042,
    (s) => draw(s, level),
  );
}

export const buildFarm = (level = 1) => rural("farm", level, (s, n) => estate(s, n, false));
export const buildFlaxField = (level = 1) => rural("flaxField", level, (s, n) => estate(s, n, true));
export const buildWoodlot = (level = 1) => rural("woodlot", level, sawmill);
export const buildClayPit = (level = 1) => rural("clayPit", level, excavation);
export const buildMegaExtractor = () => rural("megaExtractor", 5, (s, n) => estate(s, n, false, false, true));
export const buildCitadelExtractor = () => rural("citadelExtractor", 11, (s, n) => estate(s, n, false, true));
