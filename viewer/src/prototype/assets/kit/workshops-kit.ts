import { TEX_LAYER as T, type Point } from "../builder";
import type { AnimatedSubPart } from "../types";
import { Masonry, course, turned, type CivicSite } from "./citadel";
import {
  archedPortal,
  archedWindow,
  facades,
  recessedWindow,
  romanArcade,
  shutteredWindow,
  stripedAwning,
  wall,
  type Plan,
} from "./facade";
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
  radial,
  rectUV,
  shade,
  stone,
  sun,
  tau,
  wood,
  type Layer,
} from "./geometry";
import { dyes, grainSack, industryLot, loaf, roll, roundAmphora, tradeRoof } from "./storage-kit";

const base = 0.14;
const iron = 0x4d423a;
const clay = 0xe59a75;
const lots = [
  [5.4, 5.2],
  [6, 5.8],
  [6.6, 6.4],
  [7.4, 7.2],
  [7.6, 7.4],
  [7.8, 7.6],
  [8, 7.8],
  [8, 7.9],
  [8.1, 8],
  [8.2, 8.1],
] as const;

const wallPigments = {
  [T.ROMAN_BRICK]: 0xe8a784,
  [T.OCHRE_STUCCO]: 0xf4e4c4,
  [T.CREAM_STUCCO]: 0xf6ecd8,
  [T.HALF_TIMBER]: 0xf0d8b2,
};
type WallFinish = keyof typeof wallPigments;
const travertine = 0xf4e5cb;
const firedClay = 0xe3a16b;

// Tint the shared wall and gable builders at emission. Keep their AO, recessed
// jambs, glazing and shutters, and leave the rest of the courtyard untouched.
class HallFaces extends Masonry {
  constructor(
    private readonly body: Masonry,
    private readonly finish: WallFinish,
  ) {
    super();
  }

  override face(...args: Parameters<Masonry["face"]>) {
    const [color, , , , , layer] = args;
    if (color === sun || color === stone) {
      if (layer === this.finish) args[0] = wallPigments[this.finish];
      else if (layer === T.TRAVERTINE_TRIM)
        args[0] = this.finish === T.CREAM_STUCCO ? firedClay : travertine;
    }
    this.body.face(...args);
    return this;
  }
}

interface Hall {
  plan: Plan;
  layer: WallFinish | typeof T.TRAVERTINE;
  y: number;
  eaves: number;
  entrance?: "arch" | "stalls" | "open";
  loft?: WallFinish;
  tile?: 9 | 10 | 11;
  pitch?: number;
}

/** Wrapped bearing walls, including the rear delivery elevation. Open shops have real interiors. */
export function tradeHall(s: CivicSite, opts: Hall) {
  const { b, lod } = s;
  const { plan: p, y, eaves, layer, entrance = "arch", loft, tile, pitch } = opts;
  const bottom = y + 0.236,
    top = loft ? eaves - 1.305 : eaves;
  const finish = loft ?? layer;
  const open = entrance !== "arch";
  // Open sheds retain their original ochre wash below the loft.
  const upper = finish === T.TRAVERTINE || (open && finish === T.OCHRE_STUCCO) ? b : new HallFaces(b, finish);
  const lower = layer === finish ? upper : b;
  if (loft) {
    const timber = loft === T.HALF_TIMBER;
    const tint = timber ? oak : loft === T.CREAM_STUCCO ? firedClay : travertine;
    course(
      b, p, top, 0.116, lod === 2 ? 0 : 0.073,
      timber ? T.TIMBER : T.TRAVERTINE_TRIM, tint, lod === 2 ? Face.sides : Face.standing,
    );
  }
  const front = p.z + p.d / 2;
  for (const f of facades(p)) {
    const { at, span, side } = f;
    const south = side === "south",
      end = south || side === "north";
    const count = span > 4.5 ? 3 : span > 2.7 ? 2 : 1;
    const windows = (low: number, high: number, recessed: boolean) => {
      const h = high - low,
        w = Math.min(0.536, (span / count) * 0.36);
      return Array.from({ length: count }, (_, i) => {
        const u = ((i + 0.5 - count / 2) * span) / count;
        return (recessed ? recessedWindow : shutteredWindow)(u, low + h * 0.307, w, h * 0.447);
      });
    };
    if (loft) wall(upper, f, loft, top + 0.116, eaves, windows(top + 0.116, eaves, true), lod);
    if (open && south) continue;
    const door = south || (end && span > 3.9);
    const openings = windows(bottom, top, false);
    if (door) {
      openings.splice(0, openings.length, archedPortal(0, y, 1.005, (top - y) * 0.82));
      if (span > 3.74) {
        const u = span * 0.313;
        openings.unshift(shutteredWindow(-u, bottom + 0.61, 0.421, 0.66));
        openings.push(shutteredWindow(u, bottom + 0.61, 0.421, 0.66));
      }
    }
    wall(lower, f, layer, door ? y : bottom, top, openings, lod);
    if (!door) wall(b, f, T.ROMAN_BRICK, y, bottom, [], lod);
    if (lod === 2 && door)
      faceBox(b, T.CEDAR_DOOR, 0, y, 0.035, 0.99, (top - y) * 0.77, 0.07, Face.front, wood, at);
    if (open && lod < 2) {
      const r = span / 2;
      quad(b, T.TIMBER, [at(r, y, -0.081), at(-r, y, -0.081), at(-r, top, -0.081), at(r, top, -0.081)], 0x89613f);
    }
  }
  if (open) {
    faceBox(b, T.TIMBER, p.x, top, p.z, p.w, 0.08, p.d, Face.bottom, oak);
    const at = frame(p.x, front + 0.128);
    if (entrance === "stalls" && lod < 2) romanArcade(b, at, p.w, y, top, 2, 0.256, lod);
    else {
      for (const i of [-1, 0, 1]) {
        const x = p.x + i * (p.w / 2 - 0.089);
        faceBox(b, T.TIMBER, x, y, front + 0.085, 0.178, top - y - 0.153, 0.117, Face.sides, wood);
        if (!lod)
          for (const dir of [-1, 1])
            if (i !== dir)
              beam(
                b,
                [x + dir * 0.101, top - 0.678, front + 0.096],
                [x + dir * 0.648, top - 0.064, front + 0.096],
                0.083,
              );
      }
      faceBox(b, T.TIMBER, p.x, top - 0.153, front + 0.108, p.w + 0.151, 0.153, 0.316, Face.standing, oak);
    }
  }
  tradeRoof({ ...s, b: upper }, p, eaves, finish, tile, pitch, entrance === "stalls" ? 0.346 : 0.22);
}

function court({ b, lod }: CivicSite, level: number) {
  faceBox(b, T.COURTYARD, 0, 0, 0, 7.355, base, 7.157);
  if (lod === 2) return;
  const h = level >= 7 ? 0.68 : 0.487;
  for (const sign of [-1, 1]) {
    const x = sign * 3.505;
    faceBox(b, T.ROMAN_BRICK, x, base, 0, 0.165, h, 6.434);
    faceBox(b, T.TRAVERTINE, sign * 2.21, base, 3.389, 2.4, h, 0.165);
    if (lod) continue;
    for (const z of [-3.287, -0.784, 1.456, 3.338])
      faceBox(b, T.TRAVERTINE, x, base, z, 0.28, h + 0.13, 0.28, Face.standing, stone);
    faceBox(b, T.TRAVERTINE_TRIM, sign * 1.04, base, 3.389, 0.295, h + 0.113, 0.289);
    faceBox(b, T.TRAVERTINE_TRIM, sign * 2.21, base + h, 3.389, 2.38, 0.055, 0.208);
    if (level >= 4) faceBox(b, T.TRAVERTINE_TRIM, x, base + h, 0, 0.178, 0.058, 6.41);
  }
  faceBox(b, T.TRAVERTINE, 0, base, -3.429, 6.747, h, 0.165);
}

/** Firebrick voussoirs enclose a soot-black throat with a second, smaller bed of coals. */
function firebox({ b, lod }: CivicSite, x: number, y: number, z: number, r: number) {
  const at = frame(x, z),
    n = lod ? 5 : 10;
  const spring = y + r * 0.82;
  for (const sign of [-1, 1])
    faceBox(b, T.ROMAN_BRICK, sign * r * 1.196, y, -0.09, r * 0.392, r * 0.82, 0.34, Face.sides, clay, at);
  for (let i = 0; i < n; i++) {
    const p = (j: number, k: number, depth: number) =>
      at(
        -k * r * Math.cos((j * Math.PI) / n),
        spring + k * r * Math.sin((j * Math.PI) / n),
        depth + (k > 1 ? 0.048 : 0),
      );
    quad(
      b,
      T.ROMAN_BRICK,
      [p(i, 1, 0.08), p(i + 1, 1, 0.08), p(i + 1, 1.392, 0.08), p(i, 1.392, 0.08)],
      i % 2 ? clay : 0xc57955,
    );
    quad(
      b,
      T.ROMAN_BRICK,
      [p(i, 1.392, 0.08), p(i + 1, 1.392, 0.08), p(i + 1, 1.392, -0.26), p(i, 1.392, -0.26)],
      clay,
    );
    quad(b, T.ROMAN_BRICK, [p(i, 1, 0.08), p(i, 1, 0), p(i + 1, 1, 0), p(i + 1, 1, 0.08)], 0x622816);
    const a = p(i, 1, 0),
      c = p(i + 1, 1, 0);
    const l: Point = [a[0], spring, z],
      m: Point = [c[0], spring, z];
    if (!i) b.face(0x371b14, l, m, c, undefined, T.LOAM);
    else if (i === n - 1) b.face(0x371b14, l, m, a, undefined, T.LOAM);
    else quad(b, T.LOAM, [l, m, c, a], 0x371b14);
  }
  quad(b, T.LOAM, [at(-r, y, 0), at(r, y, 0), at(r, spring, 0), at(-r, spring, 0)], 0x401b14);
  if (!lod)
    for (let i = -2; i <= 2; i++)
      b.face(
        i % 2 ? 0xf87921 : 0xffbd3d,
        at((i - 0.47) * r * 0.31, y, 0.045),
        at((i + 0.47) * r * 0.31, y, 0.045),
        at(i * r * 0.32, y + r * (1.164 - Math.abs(i) * 0.358), 0.045),
        undefined,
        T.OCHRE_STUCCO,
      );
}

function furnace(s: CivicSite, x: number, z: number, r: number, high: number, bottle: boolean, early = false) {
  const { b, lod } = s,
    y = bottle ? base : 0.805;
  if (!bottle) faceBox(b, T.ROMAN_BRICK, x, base, z, 2.088, y - base, 2.088);
  const h = high - y;
  const profile: [number, number][] =
    lod === 2
      ? bottle
        ? [
            [1, 0],
            [0.974, 0.4],
            [0.36, 0.76],
            [0.32, 1],
          ]
        : [
            [1, 0],
            [0.87, 0.6],
            [0, 1],
          ]
      : bottle
        ? [
            [0.964, 0],
            [1, 0.244],
            [0.939, 0.413],
            [0.778, 0.536],
            [0.512, 0.67],
            [0.371, 0.803],
            [0.326, 0.96],
            [0.363, 1],
          ]
        : [
            [1, 0],
            [1, 0.179],
            [0.946, 0.487],
            [0.79, 0.705],
            [0.564, 0.878],
            [0.242, 0.977],
            [0, 1],
          ];
  const n = lod === 2 ? 7 : lod ? 10 : early ? 12 : 14;
  turned(
    b,
    x,
    z,
    profile.map(([u, v]) => [r * u, y + h * v]),
    n,
    T.ROMAN_BRICK,
    clay,
  );
  if (bottle) {
    turned(
      b,
      x,
      z,
      [
        [r * (lod === 2 ? 0.32 : 0.363), high],
        [0, high - 0.117],
      ],
      n,
      T.LOAM,
      0x36211c,
      false,
    );
    if (!lod)
      for (const [t, k] of [
        [0.243, 1],
        [0.413, 0.94],
        [0.535, 0.778],
        [0.957, 0.329],
      ] as const) {
        if (early && t === 0.535) continue;
        const a = y + t * h;
        turned(
          b,
          x,
          z,
          [
            [r * k, a - 0.076],
            [r * k + 0.062, a - 0.046],
            [r * k + 0.052, a + 0.045],
            [r * k - 0.026, a + 0.067],
          ],
          10,
          T.VERDIGRIS,
          iron,
        );
      }
  }
  if (lod < 2) {
    firebox(s, x, y, z + r + 0.048, 0.364 * r);
    faceBox(b, T.TRAVERTINE_TRIM, x, y, z + r + 0.17, 1.147 * r, 0.075, 0.46, Face.standing, shade);
  }
}

function oven(s: CivicSite, level: number) {
  const { b, lod } = s;
  furnace(s, -2.066, 0.659, 1, 2.257, false);
  const h = 3.586 + level * 0.099;
  faceBox(b, T.ROMAN_BRICK, -2.727, base, -0.221, 0.465, h - base, 0.462, Face.sides, clay);
  faceBox(b, T.TRAVERTINE_TRIM, -2.727, h, -0.221, 0.61, 0.145, 0.6);
  if (lod !== 2) {
    cylindricalShaft(b, T.ROMAN_BRICK, -2.727, -0.221, h + 0.145, h + 0.462, 0.211, 0.177, clay);
    turned(
      b,
      -2.727,
      -0.221,
      [
        [0.177, h + 0.462],
        [0, h + 0.384],
      ],
      8,
      T.LOAM,
      0x462e23,
      false,
    );
  }
}

function bakehouse(s: CivicSite, level: number) {
  const { b, lod } = s;
  const p = { x: 0.68, z: -1.813, w: 4.714, d: 2.368 },
    eaves = level >= 6 ? 3.968 : 2.799;
  tradeHall(s, {
    plan: p,
    layer: T.OCHRE_STUCCO,
    y: base,
    eaves,
    entrance: "stalls",
    loft: level >= 6 ? T.ROMAN_BRICK : undefined,
  });
  oven(s, level);
  faceBox(b, T.TIMBER, 1.26, base, 0.554, 3.136, 0.78, 0.675, Face.standing, wood);
  if (lod === 2) {
    quad(
      b,
      T.LINEN_AWNING,
      [
        [-0.413, 1.596, 1.141],
        [2.891, 1.596, 1.141],
        [2.891, 2.426, -0.661],
        [-0.413, 2.426, -0.661],
      ],
      0xd3694d,
    );
    return;
  }
  stripedAwning(b, frame(1.238, -0.3), 0, 2.424, 3.335, 1.444);
  for (const x of [-0.245, 2.722]) faceBox(b, T.TIMBER, x, base, 1.029, 0.078, 1.578, 0.078, Face.sides, wood);
  faceBox(b, T.TIMBER, 1.26, 0.92, 0.554, 3.33, 0.089, 0.788, Face.all, oak);
  for (const x of [0.127, 0.68, 1.233, 1.786, 2.339]) loaf(b, x, 1.009, 0.651, 0.203, lod ? 5 : 9);
  if (!lod) {
    for (const y of [0.685, 1.236]) {
      faceBox(b, T.TIMBER, 1.722, y, -1.371, 1.778, 0.107, 0.397, Face.all, wood);
      for (let i = 0; i < 4; i++) loaf(b, 1.095 + i * 0.412, y + 0.107, -1.365, 0.174);
    }
    for (const x of [0.97, 2.469]) faceBox(b, T.TIMBER, x, base, -1.377, 0.079, 1.277, 0.105, Face.sides, oak);
    for (let k = 0; k < level + 3; k++) {
      const x = -2.839 + (k % 4) * 0.385,
        y = base + Math.floor(k / 4) * 0.218;
      roll(b, x, y + 0.121, 2.549, 0.364, 0.121, 8, T.TIMBER, wood, 0xdfb07d);
    }
  }
  for (const x of [1.617, 2.205, 2.793]) grainSack(b, x, base, 2.368, 0.249, lod);
  if (!lod && level >= 3) for (const x of [1.892, 2.489]) grainSack(b, x, base, 1.916, 0.23, lod);
}

function kilnYard(s: CivicSite, level: number, crane = false) {
  const { b, lod } = s;
  tradeHall(s, {
    plan: { x: 0.472, z: -1.993, w: 5.11, d: 1.742 },
    y: base,
    eaves: level >= 7 ? 3.748 : 2.46,
    layer: T.ROMAN_BRICK,
    loft: level >= 7 ? T.ROMAN_BRICK : undefined,
    tile: crane ? T.TERRACOTTA_CRIMSON : T.TERRACOTTA_OCHRE,
  });
  furnace(s, -2.208, 0.376, 1.016, 3.349 + 0.091 * level, true, level <= 3);
  furnace(s, 0.032, 0.255, 0.987, 3.686 + 0.101 * level, true, level <= 3);
  if (lod === 2) {
    faceBox(b, T.ROMAN_BRICK, 2.236, base, 1.242, 1.51, 0.864, 2.582, Face.standing, clay);
    return;
  }
  for (const z of level >= 4 && !crane ? [0.066, 1.203, 2.411] : [0.128, 1.834]) {
    const x = 2.236;
    faceBox(b, T.TIMBER, x, base, z, 1.641, 0.125, 0.868, Face.standing, wood);
    if (lod) faceBox(b, T.ROMAN_BRICK, x, base + 0.125, z, 1.496, 0.683, 0.748);
    else {
      for (const u of [-0.774, 0.774])
        for (const v of [-0.342, 0.342])
          faceBox(b, T.TIMBER, x + u, base + 0.125, z + v, 0.067, 1.052, 0.067, Face.standing, oak);
      for (let j = 0; j < (level >= 8 && !crane ? 3 : 2); j++) {
        const y = base + 0.125 + j * 0.318;
        if (j) faceBox(b, T.TIMBER, x, y, z, 1.455, 0.055, 0.635, Face.standing, wood);
        const count = level <= 3 ? 4 : 5;
        for (let i = 0; i < count; i++)
          faceBox(
            b,
            T.ROMAN_BRICK,
            x + (i - (count - 1) / 2) * 0.272,
            y + (j ? 0.055 : 0),
            z,
            0.248,
            j ? 0.263 : 0.318,
            0.664,
            Face.standing,
            i % 2 ? clay : 0xca7757,
          );
      }
    }
  }
  for (let j = 0; j < (lod ? 1 : 3); j++)
    for (let i = 0; i < 3 - j; i++)
      roll(
        b,
        -2.106,
        0.3 + j * 0.266,
        2.221 + i * 0.322 + j * 0.161,
        1.862,
        0.16,
        lod ? 6 : 8,
        T.TIMBER,
        oak,
        0xe6bc87,
      );
}

function disk(b: Masonry, x: number, z: number, y: number, r: number, n: number, layer: Layer, color: number) {
  const edge = (i: number): Point => [x + r * Math.sin((i * tau) / n), y, z + r * Math.cos((i * tau) / n)];
  for (let i = 0; i < n / 2; i++) {
    const points = [edge(i), edge(i + 1)];
    if (i + 1 < n / 2) points.push(edge(n - i - 1));
    if (i) points.push(edge(n - i));
    b.face(color, points[0]!, points[1]!, points[2]!, points[3], layer);
  }
}

function loomHall(s: CivicSite, level: number) {
  const { b, lod } = s;
  const p = { x: -0.279, z: -1.666, w: 5.236, d: 2.592 },
    y = level >= 6 ? 3.771 : 2.512;
  tradeHall(s, {
    plan: p,
    y: base,
    eaves: y,
    layer: T.CREAM_STUCCO,
    loft: level >= 6 ? T.CREAM_STUCCO : undefined,
    tile: T.TERRACOTTA_OCHRE,
  });
  const monitor = { ...p, w: 4.091, d: 1.04 };
  const clerestory = new HallFaces(b, T.CREAM_STUCCO);
  const h = y + 1.311;
  for (const f of facades(monitor)) {
    const n = f.span > 2 ? (level <= 3 ? 3 : 4) : 1;
    wall(
      clerestory,
      f,
      T.CREAM_STUCCO,
      y + 0.238,
      h,
      Array.from({ length: n }, (_, i) =>
        (n === 1 && level <= 3 ? recessedWindow : archedWindow)(
          (i - (n - 1) / 2) * 0.925,
          y + 0.538,
          0.436,
          0.584,
        ),
      ),
      lod,
    );
  }
  tradeRoof({ ...s, b: clerestory }, monitor, h, T.CREAM_STUCCO, T.TERRACOTTA, 0.445, 0.167, level <= 3);
  const x = 1.684;
  for (const z of level >= 4 ? [0.481, 1.527] : [1.168]) {
    for (const u of [-1.186, 1.186]) faceBox(b, T.TIMBER, x + u, base, z, 0.079, 1.922, 0.079, Face.sides, wood);
    faceBox(b, T.TIMBER, x, 2.062, z, 2.624, 0.106, 0.114, Face.standing, oak);
    const n = lod === 2 ? 3 : 5;
    for (let i = 0; i < n; i++) {
      const l = x - 1.11 + (2.22 * i) / n,
        r = l + 2.02 / n;
      for (const sign of [-1, 1]) {
        const a = sign > 0 ? l : r,
          c = sign > 0 ? r : l;
        const pt = (u: number, t: number): Point => [
          u,
          2.125 - t * (1.189 + 0.153 * (i % 3)),
          z + sign * (0.055 + 0.081 * t),
        ];
        const dye = dyes[(i + (z < 1 ? 2 : 0)) % 5]!;
        quad(b, T.LINEN_AWNING, [pt(a, 1), pt(c, 1), pt(c, 0), pt(a, 0)], dye, rectUV(0.216, 0, 0.28, 1));
        if (!lod)
          quad(
            b,
            T.LINEN_AWNING,
            [pt(a, 1.053), pt(c, 1.053), pt(c, 1), pt(a, 1)],
            cream,
            rectUV(0.216, 0, 0.28, 0.1),
          );
      }
    }
  }
  if (lod === 2) return;
  for (let i = 0; i < 3; i++) {
    const x = -2.709 + i * 1.092,
      z = 2.351,
      n = lod ? 6 : level <= 3 ? 8 : 10;
    turned(
      b,
      x,
      z,
      [
        [0.376, base],
        [0.476, 0.776],
        [0.409, 0.776],
        [0.397, 0.713],
      ],
      n,
      T.TIMBER,
      wood,
      false,
    );
    disk(b, x, z, 0.713, 0.397, n, T.CREAM_STUCCO, dyes[i]!);
    if (!lod)
      for (const v of [0.27, 0.663]) {
        const r = 0.398 + 0.156 * (v - base);
        cylindricalShaft(b, T.VERDIGRIS, x, z, v, v + 0.046, r, r + 0.008, iron, 0, n);
      }
  }
  if (!lod) {
    faceBox(b, T.TIMBER, -2.143, base, 0.58, 1.799, 0.471, 0.847, Face.standing, wood);
    for (let j = 0; j < (level <= 3 ? 1 : 2); j++)
      for (let i = 0; i < 3 - j; i++)
        roll(
          b,
          -2.143,
          0.74 + j * 0.226,
          0.317 + i * 0.265 + j * 0.132,
          1.51,
          0.131,
          8,
          T.LINEN_AWNING,
          dyes[i + j * 2]!,
          cream,
        );
  }
}

function joiners(s: CivicSite, level: number) {
  const { b, lod, roof } = s;
  tradeHall(s, {
    plan: { x: -0.832, z: -1.869, w: 4.316, d: 2.32 },
    y: base,
    eaves: level >= 3 ? 3.924 : 2.618,
    layer: T.HALF_TIMBER,
    loft: level >= 3 ? T.HALF_TIMBER : undefined,
    entrance: "open",
  });
  for (const x of [1.667, 3.049])
    for (const z of [-2.534, 0.564])
      faceBox(b, T.TIMBER, x, base, z, 0.142, 2.125 - (x - 1.667) * 0.394, 0.146, Face.sides, wood);
  const n = lod ? 1 : 13;
  for (let i = 0; i < n; i++) {
    const z = -2.97 + (i * 3.926) / n,
      end = z + 3.926 / n;
    quad(
      roof,
      T.TERRACOTTA_OCHRE,
      [
        [3.284, 1.721, end],
        [3.284, 1.721, z],
        [1.488, 2.43, z],
        [1.488, 2.43, end],
      ],
      stone,
      rectUV(i / 6, 0.834, (i + 1) / 6, 0),
    );
    if (!lod) beam(b, [1.488, 2.361, z], [3.284, 1.652, z], 0.081, T.TIMBER, wood, true);
  }
  for (const [x, y] of [
    [1.667, 2.297],
    [3.049, 1.751],
  ] as const)
    beam(b, [x, y, -3.067], [x, y, 1.043], 0.239, T.TIMBER, oak, true);
  if (lod === 2) {
    faceBox(b, T.TIMBER, -1.815, base, 1.447, 2.663, 0.984, 0.821, Face.standing, wood);
    return;
  }
  for (const x of [-2.562, -0.971]) {
    for (const dir of [-1, 1])
      for (const z of [1.111, 1.955])
        beam(
          b,
          [x + dir * 0.335, 0.149, z + dir * 0.115],
          [x - dir * 0.074, 1.079, z + dir * 0.115],
          0.105,
          T.TIMBER,
          wood,
          true,
        );
    beam(b, [x, 1.01, 0.831], [x, 1.01, 2.251], 0.122, T.TIMBER, oak, true);
  }
  for (let i = 0; i < (lod ? 1 : 3); i++)
    faceBox(b, T.TIMBER, -1.815, 1.072, 1.166 + i * 0.326, 2.794, 0.105, 0.303, Face.all, i % 2 ? wood : 0xce935c);
  if (!lod) {
    // A workbench and an upright rack of seasoning boards in the deep hall.
    for (const x of [-2.526, -1.177])
      for (const z of [-2.344, -1.701]) faceBox(b, T.TIMBER, x, base, z, 0.126, 0.752, 0.123, Face.sides, oak);
    faceBox(b, T.TIMBER, -1.851, base + 0.752, -2.015, 1.787, 0.116, 0.885, Face.all, wood);
    for (let i = 0; i < level + 2; i++) {
      const x = -0.698 + i * 0.143;
      beam(
        b,
        [x, base + 0.016, -2.153],
        [x, 1.584 + 0.318 * Math.cos(i * 2), -2.67],
        0.133,
        T.TIMBER,
        i % 2 ? 0xc5915f : wood,
        true,
        0.077,
      );
    }
    for (const z of [-1.421, -0.094]) {
      const h = z < -1 ? 0.815 : 0.548;
      for (const x of [1.996, 2.707])
        for (const u of [-0.284, 0.284]) faceBox(b, T.TIMBER, x, base, z + u, 0.098, h, 0.094, Face.sides, oak);
      faceBox(b, T.TIMBER, 2.352, base + h, z, 1.005, 0.104, 0.806, Face.all, wood);
      if (h < 0.7)
        for (let i = 0; i < 5; i++)
          faceBox(b, T.TIMBER, 1.982 + i * 0.184, base + h + 0.104, z - 0.321, 0.13, 0.638, 0.076, Face.all, wood);
    }
    for (let j = 0; j < 5; j++)
      for (let i = 0; i < 3; i++)
        faceBox(
          b,
          T.TIMBER,
          1.664,
          base + j * 0.135,
          1.923 + 0.367 * i,
          2.47 - j * 0.059,
          0.135,
          0.34,
          Face.standing,
          j % 2 ? wood : 0xc38d55,
        );
    for (const x of [-2.69, -1.85, -1.01, -0.17, 0.67])
      beam(b, [x, 2.479, -2.883], [x, 2.479, -0.72], 0.125, T.TIMBER, oak, true);
  }
}

/** A continuous vine along a rail. Vary the overhang and sag of each section
 * independently so the two vines knit together above the crossbars. */
function vine({ b, lod }: CivicSite, side: number, level: number) {
  const spans = lod === 2 ? 2 : level <= 3 ? 4 : lod || level < 8 ? 6 : 7;
  const n = lod || level < 8 ? 5 : 6;
  const rings = Array.from({ length: spans + 1 }, (_, j) => {
    const t = j / spans, phase = j * 2.37 + side;
    const end = !j ? -1 : j === spans ? 1 : 0;
    const x = 2.18 + side * (0.53 + 0.065 * Math.cos(phase));
    const y = 2.609 + 0.097 * Math.sin(phase);
    return Array.from({ length: n + 1 }, (_, i) => {
      const a = (i * tau) / n + 0.21 * Math.sin(phase), u = Math.cos(a), v = Math.sin(a);
      const outside = Math.max(0, u * side);
      const reach = (lod === 2 ? 1.335 : end ? 0.54 : 0.737) + 0.078 * Math.sin(phase + a);
      const drop = outside * (0.152 + 0.146 * Math.cos(phase)) + Math.abs(end) * 0.109;
      const p: Point = [x + reach * u, y + v * (0.31 + 0.053 * Math.sin(phase)) - drop,
        -2.695 + t * 3.265 + end * (0.13 * v - 0.105 * u * u)];
      const norm: Point = [u, v, 0];
      return { p, norm, uv: [i * 2 / n, t * 2.5] as const };
    });
  });
  const leaf = (...row: (typeof rings)[number]) =>
    b.curved(row.map(r => r.p), row.map(r => r.norm), side > 0 ? 0x6e8938 : 0x587637,
      T.FOLIAGE, row.map(r => r.uv));
  for (let j = 0; j <= spans; j++) {
    const ring = rings[j]!;
    if (j === 0 || j === spans) {
      const dir = j ? 1 : -1;
      const tip = { p: [2.18 + side * 0.53, 2.33, j ? 0.849 : -2.98] as Point,
        norm: [0, 0, dir] as Point, uv: [1, j ? 2.75 : -0.25] as const };
      for (let i = 0; i < n; i++)
        if (j) leaf(ring[i]!, ring[i + 1]!, tip);
        else leaf(ring[i + 1]!, ring[i]!, tip);
    }
    if (j) for (let i = 0; i < n; i++)
      leaf(rings[j - 1]![i]!, rings[j - 1]![i + 1]!, ring[i + 1]!, ring[i]!);
  }
}

function grapeBunch({ b, lod }: CivicSite, x: number, z: number, y: number, level: number, rafterZ: number) {
  if (lod) {
    turned(b, x, z, [[0, y - 0.42], [0.195, y - 0.137], [0.235, y + 0.06], [0, 2.525]],
      4, T.CREAM_STUCCO, 0x722d73);
    return;
  }
  beam(b, [x, y, z], [Math.min(x, 3.093), 2.358, rafterZ], 0.083, T.TIMBER, 0x90663a);
  // Broad shoulders taper into a pair of pendant berries.
  const size = level <= 3 ? 0.184 : 0.134;
  for (let i = 0; i < 5; i++) {
    const a = x + (i * tau) / 3;
    const height = i < 3 ? y + 0.043 * Math.sin(a) : y - (i - 2) * size * 1.28;
    const [u, h, v] = radial(x, z, a, height, i < 3 ? 0.91 * size : 0.033);
    const r = size * (i === 4 ? 1 : i === 3 ? 1.19 : 1.055);
    turned(b, u, v, [[0, h - r], [r, h - r * 0.43], [r, h + r * 0.41], [0, h + r]],
      level < 8 ? 4 : 5, T.CREAM_STUCCO, i % 2 ? 0x5c245e : 0x722d73);
  }
}

function grapeArbor(s: CivicSite, level: number) {
  const { b, lod } = s;
  const young = level <= 3;
  for (const side of [-1, 1]) {
    const x = 2.18 + side * 0.835;
    for (const z of [-2.46, 0.344])
      faceBox(b, T.TIMBER, x, base, z, 0.152, lod === 2 ? 2.428 : 2.014, 0.153, Face.sides, wood);
    if (lod === 2) continue;
    faceBox(b, T.TIMBER, x, 2.154, -1.058, 0.184, 0.154, 3.276, Face.all, oak);
    if (!lod && level >= 8) {
      beam(b, [x, 1.741, 0.344], [x, 2.191, -0.119], 0.092, T.TIMBER, wood);
      beam(b, [x, 1.741, -2.46], [x, 2.191, -1.997], 0.092, T.TIMBER, wood);
    }
    vine(s, side, level);
  }
  if (lod === 2) return vine(s, 0, level);
  const bars = young ? 3 : lod ? 4 : 6;
  const spacing = 3.004 / (bars - 1);
  const rafterZ = (i: number) => -2.56 + i * spacing;
  for (let j = 0; j < bars; j++)
    faceBox(b, T.TIMBER, 2.18, 2.308, rafterZ(j), 2.135, 0.148, 0.148, Face.all, wood);
  if (!lod) {
    // Leafy side shoots trail past the rail, with sunlit new growth across the crown.
    const shoots = young ? 4 : level < 8 ? 11 : 19;
    for (let j = 0; j < shoots; j++) {
      const t = j * 2.4, side = j % 2 ? 1 : -1;
      const fringe = j % 3 !== 0;
      const x = 2.18 + side * (fringe ? 0.967 : 0.284) + 0.128 * Math.sin(t);
      const z = -2.557 + 3.105 * ((j * 0.382 + 0.913) % 1);
      const h = (fringe ? 2.47 : 2.762) + 0.183 * Math.sin(t);
      const r = (fringe ? 0.364 : 0.517) + 0.056 * Math.cos(t);
      const tint = fringe ? (j % 4 < 2 ? 0x739040 : 0x526d32) : 0x8e9f43;
      turned(b, x, z, [[0, h - (fringe ? 0.438 : 0.252)], [r, h - 0.105],
        [r * 0.811, h + 0.122], [0, h + 0.286]], 5, T.FOLIAGE, tint);
    }
  }
  const bunches = [
    [1.617, 0.655, 1.987], [3.268, -0.346, 1.902], [2.654, -2.751, 2.046],
    [2.592, 0.661, 1.822], [3.258, -1.617, 2.009], [1.594, -2.734, 1.856],
  ] as const;
  const count = young ? 3 : level < 8 ? 4 : bunches.length;
  for (let i = 0; i < count; i++) {
    const [x, z, y] = bunches[i]!;
    grapeBunch(s, x, z, y, level, rafterZ(Math.round((z + 2.56) / spacing)));
  }
}

/** Freestanding screw press in front of the arbor. Leave a ring of exposed
 * must between the staved basket and the lip of the stone collecting basin. */
function winePress({ b, lod }: CivicSite, level: number) {
  const x = 0.79, z = 1.65;
  const timber = 0xc98b50;
  for (const dir of [-1, 1])
    faceBox(b, T.TIMBER, x + dir * 0.983, base, z, 0.208, 1.92, 0.282, Face.sides, timber);
  faceBox(b, T.TIMBER, x, 2.06, z, 2.542, 0.271, 0.375, Face.all, timber);
  if (lod === 2) {
    faceBox(b, T.TRAVERTINE, x, base, z, 1.675, 0.541, 1.675);
    faceBox(b, T.TIMBER, x, 0.681, z, 0.862, 0.401, 0.862, Face.standing, timber);
    faceBox(b, T.TIMBER, x, 1.082, z, 0.258, 1.66, 0.254, Face.standing, wood);
    return;
  }
  const n = lod || level <= 3 ? 8 : 12;
  turned(b, x, z, [[0.771, base], [0.863, 0.608], [0.736, 0.608], [0.724, 0.539]],
    n, T.TRAVERTINE, travertine, false);
  disk(b, x, z, 0.539, 0.724, n, T.CREAM_STUCCO, 0x6b1d2f);
  cylindricalShaft(b, T.TIMBER, x, z, 0.539, 1.082, 0.437, 0.478, timber, 0, n);
  disk(b, x, z, 1.082, 0.478, n, T.TIMBER, timber);
  const spindle = level <= 3 ? 0.209 : 0.159;
  cylindricalShaft(b, T.TIMBER, x, z, 1.082, 2.841, spindle, spindle, oak, Face.top, 6);
  beam(b, [x - 0.813, 2.58, z + 0.362], [x + 0.813, 2.58, z - 0.362], 0.175, T.TIMBER, timber, true);
  if (lod) return;
  for (const h of [0.62, 0.936]) {
    const radius = 0.457 + (h - 0.539) * 0.076;
    cylindricalShaft(b, T.VERDIGRIS, x, z, h, h + 0.078, radius, radius + 0.006, iron, 0, n);
  }
  // Sweep one continuous raised thread up the spindle, with a shaded underside.
  const steps = level <= 3 ? 5 : 6;
  const thread = (i: number, dy = 0) =>
    radial(x, z, (i * tau) / steps, 1.166 + (0.273 * i) / steps + dy, spindle * (dy ? 0.85 : 1.57));
  for (let i = 0; i < 3 * steps; i++) {
    const a = thread(i), c = thread(i + 1);
    quad(b, T.TIMBER, [thread(i, -0.089), thread(i + 1, -0.089), c, a], wood);
    quad(b, T.TIMBER, [a, c, thread(i + 1, 0.089), thread(i, 0.089)], timber);
  }
  if (level >= 4) {
    for (const dir of [-1, 1]) {
      const u = x + dir * 0.983;
      faceBox(b, T.TRAVERTINE_TRIM, u, base, z, 0.342, 0.262, 0.417, Face.standing, travertine);
      beam(b, [u, 1.58, z], [x + dir * 0.501, 2.112, z], 0.163, T.TIMBER, wood);
      faceBox(b, T.VERDIGRIS, u, 2.016, z, 0.102, 0.359, 0.465, Face.all, iron);
    }
    cylindricalShaft(b, T.TIMBER, x, z, 1.082, 1.158, 0.324, 0.279, wood, Face.top, 8);
  }
}

/** Keep the stockpile lathe and its smooth normals. The flat handle straps on
 * the larger cellar jars turn by one facet and thicken across the grip. */
class CellarJar extends Masonry {
  private readonly at;

  constructor(
    private readonly body: Masonry,
    private readonly x: number,
    z: number,
    private readonly scale: number,
    yaw: number,
  ) {
    super();
    this.at = frame(x, z, yaw);
  }

  override curved(...args: Parameters<Masonry["curved"]>) {
    this.body.curved(...args);
  }

  override face(...args: Parameters<Masonry["face"]>) {
    const [tint, a, b, c, d, layer, finish] = args;
    if (!d) this.body.face(...args); // Recessed mouth
    else {
      const grip = ([u, y]: Point) => {
        const h = (y - base) / this.scale;
        const rise = h > 0.4 ? (h - 0.455) * 1.1 * this.scale : 0;
        const reach = rise < 0 ? 1 : 1.11;
        return this.at((u - this.x) * reach, y + rise, 0);
      };
      this.body.face(tint, grip(a), grip(b), grip(c), grip(d), layer, finish);
    }
    return this;
  }
}

function pressHouse(s: CivicSite, level: number) {
  const { b, lod } = s;
  tradeHall(s, {
    plan: { x: -1.019, z: -1.707, w: 4.008, d: 2.369 },
    y: base,
    eaves: level >= 6 ? 3.98 : 2.709,
    layer: T.OCHRE_STUCCO,
    loft: level >= 6 ? T.OCHRE_STUCCO : undefined,
    tile: T.TERRACOTTA_CRIMSON,
  });
  grapeArbor(s, level);
  winePress(s, level);

  // Flank the cellar arch and press, keeping the route from the gate open.
  const jars = [
    [-2.732, 0.132], [2.856, 1.024], [2.123, -2.502],
    [-2.101, 0.987], [2.47, 1.996], [-2.813, 1.856],
    [2.926, 2.713], [2.644, -1.744],
    [-2.127, 2.419], [-2.907, 2.753], [2.101, 2.851], [1.764, -1.653],
  ] as const;
  // Keep the neck and rim above the street renderer's 0.008 m² triangle
  // cutoff even on the smallest lots, which scale the entire kit down.
  const [width, depth] = lots[level - 1]!;
  const scale = 2.29 / Math.min(width / 7.4, depth / 7.2, 0.758 + 0.044 * level);
  const count = lod === 2 ? 1 : lod ? 6 : level >= 8 ? jars.length : level >= 4 ? 8 : 6;
  for (let i = 0; i < count; i++) {
    const [x, z] = jars[i]!;
    const size = scale * (1 + 0.038 * (i % 3));
    const jar = lod ? b : new CellarJar(b, x, z, size, (i % 2 ? 1 : -1) * tau / 10);
    roundAmphora(jar, x, base, z, size, lod);
  }
}

function manufactory(s: CivicSite, level: number): AnimatedSubPart | void {
  const { b, lod } = s;
  const grand = level > 10;
  kilnYard(s, level, true);
  // The imperial foundry vents through paired corbelled stacks above the ridge.
  if (grand)
    for (const x of [-1.368, 2.281]) {
      const z = -1.993;
      faceBox(b, T.ROMAN_BRICK, x, 3.985, z, 0.559, 1.874, 0.563, Face.sides, clay);
      faceBox(b, T.TRAVERTINE_TRIM, x, 5.859, z, 0.723, 0.141, 0.722);
      if (!lod) {
        for (const h of [4.518, 5.369, 5.655])
          faceBox(b, T.LAPIS_FRIEZE, x, h, z, 0.665, 0.123, 0.672, Face.all, cream);
        turned(
          b,
          x,
          z,
          [
            [0.306, 6],
            [0.253, 6.347],
            [0.278, 6.418],
          ],
          12,
          T.ROMAN_BRICK,
          clay,
        );
        turned(
          b,
          x,
          z,
          [
            [0.278, 6.418],
            [0, 6.277],
          ],
          12,
          T.LOAM,
          0x382115,
          false,
        );
      }
    }
  if (lod === 2) return;
  const x = 1.273,
    z = 2.829,
    y = grand ? 3.919 : 3.246;
  faceBox(b, T.TIMBER, x, base, z, 0.188, y - base, 0.244, Face.standing, wood);
  const boom = lod ? b : new Masonry();
  const pivot: Point = [x, y - 0.237, z];
  const at = lod ? frame(x, z) : frame(0, 0);
  const h = lod ? pivot[1] : 0;
  beam(boom, at(-1.855, h, 0), at(0.647, h, 0), 0.156, T.TIMBER, wood, true);
  beam(boom, at(-1.579, h, 0), at(0, h - 0.998, 0), 0.065);
  beam(boom, at(-1.712, h, 0), at(-1.712, h - 1.376, 0), 0.03, T.LINEN_AWNING, shade);
  faceBox(boom, T.VERDIGRIS, -1.712, h - 1.543, 0, 0.161, 0.184, 0.16, Face.all, bronze, at);
  if (!lod) return { geometry: boom.build(), pivot, mode: "swayY" };
}

function workshop(role: string, level: number, draw: (s: CivicSite, tier: number) => void | AnimatedSubPart) {
  const mega = role === "megaWorkshop",
    grand = role === "citadelWorkshop";
  const [w, d] = mega ? [5.6, 5.4] : grand ? [7.6, 7.4] : lots[level - 1]!;
  const width = role === "joinery" && level === 2 ? 6.2 : role === "bakery" && level === 10 ? 8.1 : w;
  const depth =
    role === "joinery" && level === 2
      ? 6
      : role === "bakery" && level === 1
        ? 5.4
        : role === "bakery" && level === 10
          ? 8
          : d;
  return industryLot(
    mega || grand ? role : role + "L" + level,
    width,
    depth,
    7.4,
    7.2,
    0.758 + 0.044 * level,
    (s) => {
      court(s, level);
      return draw(s, level);
    },
  );
}

export const buildBakery = (level = 1) => workshop("bakery", level, bakehouse);
export const buildKiln = (level = 1) => workshop("kiln", level, kilnYard);
export const buildWeavery = (level = 1) => workshop("weavery", level, loomHall);
export const buildJoinery = (level = 1) => workshop("joinery", level, joiners);
export const buildWinery = (level = 1) => workshop("winery", level, pressHouse);
export const buildMegaWorkshop = () => workshop("megaWorkshop", 7, manufactory);
export const buildCitadelWorkshop = () => workshop("citadelWorkshop", 11, manufactory);
