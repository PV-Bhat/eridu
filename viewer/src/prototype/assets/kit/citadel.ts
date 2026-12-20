import { PALETTE, MeshComposer, TEX_LAYER as T, type Point, type AuthoredLod, type UV } from "../builder";
import type { AssetBundle } from "../types";
import { archedPortal, archedWindow, facades, recessedWindow, wall, type Plan } from "./facade";
import {
  beam,
  bronze,
  cylindricalShaft,
  Face,
  faceBox,
  frame,
  gilt,
  quad,
  radial,
  rectUV,
  shade,
  stone,
  tau,
  type Detail,
  type Frame,
  type Layer,
} from "./geometry";

export const marble = 0xf6eddc,
  brick = 0xde9976,
  copper = 0x6da296,
  clay = 0xda7954;
export const trim = T.TRAVERTINE_TRIM,
  baseStone = T.TRAVERTINE_RUSTICATED;
export interface CivicBundle extends AssetBundle {
  lod1: AuthoredLod;
  lod2: AuthoredLod;
}

// Keep analytic normals at the duplicated seam of a turned or spun surface.
export class Masonry extends MeshComposer {
  private cursor = 0;
  private smooth: [number, Point][] = [];
  override face(...args: Parameters<MeshComposer["face"]>) {
    const [color, a, b, c, d, layer, finish] = args;
    // Lay long retaining walls in repeated vertical bays. Keep their world-space UVs.
    if (
      d &&
      !finish?.uv &&
      a[1] === b[1] &&
      c[1] === d[1] &&
      Math.abs(d[1] - a[1]) > 1.6 &&
      a[0] === d[0] &&
      a[2] === d[2] &&
      b[0] === c[0] &&
      b[2] === c[2]
    ) {
      const n = Math.ceil(Math.hypot(a[0] - b[0], a[2] - b[2]) / 1.96);
      if (n > 1) {
        const p = (i: number, y: number): Point => [
          a[0] + ((b[0] - a[0]) * i) / n,
          y,
          a[2] + ((b[2] - a[2]) * i) / n,
        ];
        for (let i = 0; i < n; i++)
          super.face(color, p(i, a[1]), p(i + 1, a[1]), p(i + 1, c[1]), p(i, c[1]), layer, finish);
        this.cursor += 6 * n;
        return this;
      }
    }
    this.cursor += d ? 6 : 3;
    return super.face(...args);
  }
  curved(points: Point[], normals: Point[], color: number, layer: Layer, uv: UV[]) {
    for (const i of points.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2])
      this.smooth.push([this.cursor++, normals[i]!]);
    super.face(color, points[0]!, points[1]!, points[2]!, points[3], layer, { uv });
  }
  override build() {
    const geo = super.build(),
      n = geo.getAttribute("normal");
    for (const [i, p] of this.smooth) n.setXYZ(i, ...p);
    return geo;
  }
}
export interface CivicSite {
  b: Masonry;
  roof: Masonry;
  lod: Detail;
}
export function civic(
  id: string,
  width: number,
  depth: number,
  height: number,
  draw: (s: CivicSite) => void,
): CivicBundle {
  const make = (lod: Detail) => {
    const b = new Masonry(),
      roof = new Masonry();
    draw({ b, roof, lod });
    return { body: b.build(), roof: roof.build() };
  };
  const full = make(0),
    lod1 = make(1),
    lod2 = make(2);
  full.body.addEventListener("dispose", () => {
    for (const g of [lod1, lod2]) {
      g.body.dispose();
      g.roof.dispose();
    }
  });
  return { id, bounds: { width, depth, height }, ...full, lod1, lod2 };
}

export function course(
  b: MeshComposer,
  p: Plan,
  y: number,
  h: number,
  over = 0,
  layer: Layer = trim,
  tint = marble,
  mask: number = Face.all,
) {
  faceBox(b, layer, p.x, y, p.z, p.w + 2 * over, h, p.d + 2 * over, mask, tint);
}

// The profile runs from bottom to top. Pole triangles close rounded shoulders
// without collapsing a quad at the axis. R and Y are in metres.
export function turned(
  b: Masonry,
  x: number,
  z: number,
  profile: [number, number][],
  n: number,
  layer: Layer,
  tint: number,
  smooth = true,
) {
  const rings = profile.map(([r, y], j) => {
    const [r0, y0] = profile[Math.max(0, j - 1)]!,
      [r1, y1] = profile[Math.min(profile.length - 1, j + 1)]!;
    const slope = Math.atan2(r0 - r1, y1 - y0);
    return Array.from({ length: n + 1 }, (_, i) => {
      const a = (i * tau) / n;
      const normal: Point = r
        ? [Math.sin(a) * Math.cos(slope), Math.sin(slope), Math.cos(a) * Math.cos(slope)]
        : [0, j ? 1 : -1, 0];
      return { p: radial(x, z, a, y, r), normal, uv: [i / n, (y - profile[0]![1]) * 0.6] as UV };
    });
  });
  for (let j = 1; j < rings.length; j++)
    for (let i = 0; i < n; i++) {
      const lo = rings[j - 1]!,
        hi = rings[j]!;
      const row = [lo[i]!, lo[i + 1]!, hi[i + 1]!, hi[i]!];
      if (!profile[j]![0]) row.pop();
      if (!profile[j - 1]![0]) row.shift();
      const p = row.map((v) => v.p),
        uv = row.map((v) => v.uv);
      if (smooth)
        b.curved(
          p,
          row.map((v) => v.normal),
          tint,
          layer,
          uv,
        );
      else b.face(tint, p[0]!, p[1]!, p[2]!, p[3], layer, { uv });
    }
}

// The atlas' cast-metal slice is verdigris. Use a dark patinated bronze
// for the legs, with a warmer burnished rim against the fire.
const darkBronze = 0x61432b;
export function tripodFire({ b, lod }: CivicSite, x: number, y: number, z: number, size = 1) {
  const point = (a: number, h: number, r: number) => radial(x, z, a, y + size * h, r * size);
  for (let i = 0; i < 3; i++) {
    const a = i * tau / 3;
    const foot = point(a, 0, .281), socket = point(a, .894, .133);
    if (!lod) beam(b, foot, socket, .055 * size, T.VERDIGRIS, darkBronze);
    else {
      const knee = point(a + .16, 0, .242), toe = point(a - .16, 0, .242);
      if (lod === 2) {
        b.face(darkBronze, toe, knee, point(a, .91, .095), undefined, T.VERDIGRIS);
      } else {
        b.face(darkBronze, foot, knee, socket, undefined, T.VERDIGRIS);
        b.face(darkBronze, knee, toe, socket, undefined, T.VERDIGRIS);
        b.face(darkBronze, toe, foot, socket, undefined, T.VERDIGRIS);
      }
    }
  }
  const n = lod === 2 ? 3 : lod ? 5 : 8;
  const bowl: [number, number][] = [[lod === 2 ? 0 : .095 * size, y + .792 * size]];
  if (!lod) bowl.push([.239 * size, y + .885 * size]);
  bowl.push([.304 * size, y + 1.013 * size]);
  turned(b, x, z, bowl, n, T.VERDIGRIS, darkBronze);
  if (!lod) cylindricalShaft(b, T.VERDIGRIS, x, z, y + 1.011 * size, y + 1.066 * size,
    .315 * size, .313 * size, 0xc88641, 0, n);
  const lip = lod ? 1.013 : 1.066;
  // Radial flame normals keep the luminous faces upright. Offset the edges
  // from the pane shader's centre mullion, keeping the 64.5 crest marker.
  const normal = (t: number): Point => [Math.sin(t), 0, Math.cos(t)];
  const heart = (a: number): Point => [
    x + size * (.097 * Math.sin(a) - .042), y + size * (lip + .284), z + size * .103 * Math.cos(a),
  ];
  const tip: Point = [x + .092 * size, y + size * (lip + .627), z - .043 * size];
  for (let i = 0; i < n; i++) {
    const a = i * tau / n, c = (i + 1) * tau / n;
    const p = point(a, lip - .012, .299), q = point(c, lip - .012, .299);
    if (!lod) {
      const tongue = point(a + .63, lip + (i % 2 ? .265 : .414), .187);
      b.curved([p, q, tongue], [normal(a), normal(c), normal(a + .63)], 0xff7222, T.WINDOW_GLASS,
        [[64.28, .25], [64.72, .25], [64.5, .51]]);
      b.curved([p, q, heart(c), heart(a)], [normal(a), normal(c), normal(c), normal(a)],
        0xffdc62, T.WINDOW_GLASS, rectUV(64.23, .18, 64.77, .44));
    }
    b.curved([lod ? p : heart(a), lod ? q : heart(c), tip], [normal(a), normal(c), normal((a+c)/2)],
      i % 2 ? 0xffb538 : 0xffcf5a, T.WINDOW_GLASS, [[64.27, .17], [64.73, .17], [64.5, .48]]);
  }
}

export function topiary(b: Masonry, x: number, z: number, y: number, h: number, pot = true) {
  const r = Math.min(0.32, h * 0.18),
    foot = pot ? h * 0.25 : h * 0.07;
  if (pot)
    turned(
      b,
      x,
      z,
      [
        [r * 0.54, y],
        [r * 0.83, y + foot * 0.25],
        [r, y + foot * 0.68],
        [r * 0.96, y + foot * 0.82],
        [r * 1.08, y + foot * 0.9],
        [r * 0.98, y + foot],
        [0, y + foot * 0.87],
      ],
      10,
      T.TERRACOTTA,
      clay,
    );
  cylindricalShaft(
    b,
    T.PINE_BARK,
    x,
    z,
    pot ? y + foot * 0.75 : y,
    y + h * 0.54,
    r * 0.22,
    r * 0.15,
    0x71452c,
    0,
    5,
  );
  for (const k of [-1, 0, 1]) {
    const a = y + foot + (k ? 0 : h * 0.06),
      t = y + h * (k ? 0.79 + 0.05 * k : 1),
      s = r * (k ? 0.71 : 0.88);
    turned(
      b,
      x + k * r * 0.42,
      z + (k ? 0.06 : -0.04),
      [
        [0, a],
        [s, a + (t - a) * 0.22],
        [s * 0.75, a + (t - a) * 0.68],
        [0, t],
      ],
      6,
      T.FOLIAGE,
      k ? 0x4c7137 : 0x688347,
    );
  }
}

export function column(s: CivicSite, x: number, z: number, y: number, top: number, r: number, rich = false,
  segments = s.lod ? (s.lod === 1 ? 6 : 4) : rich ? 10 : 6) {
  const { b, lod } = s;
  if (lod) {
    cylindricalShaft(b, T.FLUTED_TRAVERTINE, x, z, y, top, r, r * 0.91, marble, 0, segments);
    return;
  }
  const foot = r * 0.85,
    neck = top - r * 1.42;
  faceBox(b, trim, x, y, z, 2.52 * r, foot, 2.52 * r, Face.standing, marble);
  cylindricalShaft(b, T.FLUTED_TRAVERTINE, x, z, y + foot, neck, r, r * 0.88, marble, 0, segments);
  cylindricalShaft(
    b,
    trim,
    x,
    z,
    neck,
    top - r * 0.48,
    r * 0.88,
    r * 1.32,
    rich ? 0xeed39a : marble,
    0,
    segments,
  );
  faceBox(b, trim, x, top - r * 0.48, z, r * 2.7, r * 0.48, r * 2.7, Face.sides | Face.bottom, marble);
  if (rich) {
    cylindricalShaft(b, trim, x, z, y + foot, y + foot + r * 0.42, r * 1.22, r, stone, 0, segments);
    cylindricalShaft(b, T.VERDIGRIS, x, z, neck - r * 0.19, neck, r * 0.94, r * 0.94, gilt, 0, segments);
  }
}

// A long ridge along Z with a classical tympanum at either end. Tile courses
// and the exposed roll at each joint share the same six-column texture repeat.
export function templeRoof(
  { b, roof, lod }: CivicSite,
  p: Plan,
  y: number,
  top: number,
  red = false,
  relief = true,
) {
  const tile = red ? T.TERRACOTTA_CRIMSON : T.TERRACOTTA;
  const w = p.w / 2,
    d = p.d / 2,
    rise = top - y,
    high = top - (lod ? 0 : 0.092);
  const n = lod || !relief ? 1 : Math.max(6, Math.round(p.d / 0.31));
  for (const dir of [-1, 1]) {
    const side = frame(p.x, p.z, (dir * Math.PI) / 2);
    const point = (u: number, v: number, dy = 0) => side(u, y + (high - y) * v + dy, w * (1 - v));
    for (let i = 0; i < n; i++) {
      const count = n === 1 ? 1 : 3;
      for (let j = 0; j < count; j++) {
        const a = i + j / count,
          c = i + (j + 1) / count,
          l = (2 * d * a) / n - d,
          r = (2 * d * c) / n - d;
        const dl = j ? 0.046 : 0,
          dr = j + 1 < count ? 0.046 : 0;
        quad(
          roof,
          tile,
          [point(l, 0, dl), point(r, 0, dr), point(r, 1, dr), point(l, 1, dl)],
          red ? 0xc95540 : clay,
          rectUV(n === 1 ? 0 : a / 6, w * 0.55, n === 1 ? p.d * 0.54 : c / 6, 0),
        );
      }
    }
    const at = frame(p.x, p.z + dir * d, dir > 0 ? 0 : Math.PI);
    const pieces = lod && rise <= 1.6 ? 1 : Math.ceil(w / 1.94);
    for (const sign of [-1, 1])
      for (let i = 0; i < pieces; i++) {
        const x0 = (sign * w * i) / pieces,
          x1 = (sign * w * (i + 1)) / pieces;
        const a = Math.min(x0, x1),
          c = Math.max(x0, x1);
        const h = (x: number) => y + (high - y) * (1 - Math.abs(x) / w);
        const row = [at(a, y, 0), at(c, y, 0)];
        if (h(c) > y + 0.001) row.push(at(c, h(c), 0));
        if (h(a) > y + 0.001) row.push(at(a, h(a), 0));
        b.face(marble, row[0]!, row[1]!, row[2]!, row[3], T.TRAVERTINE);
      }
    if (!lod)
      for (const sign of [-1, 1]) {
        // Plumb-cut copings butt at the apex instead of crossing at the ridge.
        const pt = (i: number, k: number) =>
          at(
            sign * w * (1 - i / pieces),
            y + ((high - y) * i) / pieces + (k < 2 ? -0.078 : 0.078),
            k === 0 || k === 3 ? 0.036 : 0.174,
          );
        for (let j = 0; j < pieces; j++)
          for (let k = 0; k < 4; k++) {
            const next = (k + 1) % 4,
              a = sign < 0 ? j : j + 1,
              c = sign < 0 ? j + 1 : j;
            quad(b, trim, [pt(a, k), pt(c, k), pt(c, next), pt(a, next)], marble);
          }
      }
  }
  if (!lod) beam(b, [p.x, high, p.z - d - 0.076], [p.x, high, p.z + d + 0.076], 0.184, tile, clay, true);
  quad(
    b,
    trim,
    [
      [p.x - w, y, p.z - d],
      [p.x + w, y, p.z - d],
      [p.x + w, y, p.z + d],
      [p.x - w, y, p.z + d],
    ],
    shade,
  );
}

export function eagleFinial(b: Masonry, x: number, z: number, y: number, h: number, lod: Detail) {
  turned(
    b,
    x,
    z,
    [
      [h * 0.22, y],
      [h * 0.11, y + h * 0.23],
      [h * 0.21, y + h * 0.46],
      [h * 0.125, y + h * 0.7],
      [0, y + h * 0.83],
    ],
    lod ? 5 : 10,
    T.VERDIGRIS,
    gilt,
  );
  if (!lod) {
    turned(
      b,
      x + h * 0.095,
      z + h * 0.05,
      [
        [0, y + h * 0.55],
        [h * 0.13, y + h * 0.71],
        [0, y + h * 0.86],
      ],
      8,
      T.VERDIGRIS,
      gilt,
    );
    beam(
      b,
      [x + 0.1 * h, y + 0.72 * h, z],
      [x + 0.33 * h, y + 0.68 * h, z + 0.085 * h],
      0.092 * h,
      T.VERDIGRIS,
      bronze,
      true,
    );
  }
  for (const sign of [-1, 1])
    for (let i = 0; i < (lod ? 1 : 4); i++) {
      const tip = h * (1 - 0.09 * i);
      beam(
        b,
        [x + sign * h * 0.095, y + h * (0.54 - 0.055 * i), z],
        [x + sign * tip, y + h * (0.932 - 0.13 * i), z - h * 0.18],
        h * 0.105,
        T.VERDIGRIS,
        i % 2 ? 0xd09043 : gilt,
        true,
        h * 0.109,
      );
    }
}

export function cupola(
  s: CivicSite,
  x: number,
  z: number,
  y: number,
  top: number,
  r: number,
  green: boolean,
  lamp: boolean,
  hero = false,
) {
  const { b, roof, lod } = s;
  const n = lod === 2 ? Math.max(10, Math.ceil((tau * r) / (lamp && hero ? 1.95 : 1.74))) : lod ? 16 : hero ? 28 : 20,
    rows = lod === 2 ? 2 : lod ? 3 : hero ? 6 : 4;
  const neck = lamp ? 0.218 : 0.105,
    angle = Math.acos(neck);
  const crown = y + (top - y) * (lamp && lod !== 2 ? 0.59 : 0.84),
    metal = green ? b : roof;
  const point = (i: number, j: number, lift = 0) => {
    const a = (angle * j) / rows;
    return radial(
      x,
      z,
      (i * tau) / n,
      y + ((crown - y) * Math.sin(a)) / Math.sin(angle) + lift * Math.sin(a),
      (r + lift) * Math.cos(a),
    );
  };
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < n; i++) {
      quad(
        metal,
        green ? T.VERDIGRIS : T.TERRACOTTA_CRIMSON,
        [point(i, j), point(i + 1, j), point(i + 1, j + 1), point(i, j + 1)],
        green ? copper : 0xc8614d,
        rectUV((i * 8) / n, 1 - j / rows, ((i + 1) * 8) / n, 1 - (j + 1) / rows),
      );
      if (!lod && i % 2 === 0)
        for (const k of [-1, 1]) {
          const a = k < 0 ? i - 0.108 : i,
            c = k < 0 ? i : i + 0.108;
          const p = (u: number, v: number) => point(u, v, u === i ? r * 0.035 : 0);
          quad(b, T.VERDIGRIS, [p(a, j), p(c, j), p(c, j + 1), p(a, j + 1)], k === 1 ? gilt : 0xb47737);
        }
    }
  const rim = r * neck,
    h = top - crown;
  if (lamp && lod !== 2) {
    // Open curb, eight independent posts, shallow cap and a seated finial.
    const bottom = crown + h * 0.075,
      lintel = crown + h * 0.5;
    for (let i = 0; i < 16; i++) {
      const p = (k: number, radius: number, t: number) => radial(x, z, (k * tau) / 16, t, radius * rim);
      for (const [a, v, c, w] of [
        [1, crown, 1.22, bottom],
        [1.22, bottom, 0.76, bottom - 0.04],
        [0.76, bottom - 0.04, 0.76, crown - 0.14],
      ] as const)
        quad(b, trim, [p(i, a, v), p(i + 1, a, v), p(i + 1, c, w), p(i, c, w)], marble);
    }
    for (let i = 0; i < 8; i++) {
      const [cx, , cz] = radial(x, z, (i * tau) / 8, bottom, rim);
      cylindricalShaft(
        b,
        T.FLUTED_TRAVERTINE,
        cx,
        cz,
        bottom - 0.025,
        lintel,
        rim * 0.113,
        rim * 0.1,
        marble,
        0,
        lod ? 4 : 6,
      );
    }
    turned(
      b,
      x,
      z,
      [
        [0, lintel + 0.05],
        [rim * 1.25, lintel],
        [rim * 1.23, lintel + h * 0.055],
        [rim * 0.88, lintel + h * 0.17],
        [rim * 0.23, lintel + h * 0.23],
      ],
      lod ? 8 : 16,
      T.VERDIGRIS,
      green ? copper : gilt,
      false,
    );
    if (hero) eagleFinial(b, x, z, lintel + h * 0.23, h * 0.27, lod);
    else
      turned(
        b,
        x,
        z,
        [
          [rim * 0.23, lintel + h * 0.23],
          [rim * 0.38, top - h * 0.14],
          [0, top],
        ],
        10,
        T.VERDIGRIS,
        gilt,
      );
  } else {
    turned(
      b,
      x,
      z,
      [
        [rim, crown],
        [rim * 0.95, crown + h * 0.45],
        [0, top],
      ],
      lod === 2 ? 6 : 12,
      T.VERDIGRIS,
      gilt,
    );
  }
}

export function fountain(b: Masonry, x: number, z: number, y: number, r: number, small = false) {
  const n = small ? 10 : 18;
  turned(
    b,
    x,
    z,
    [
      [r * 0.94, y],
      [r, y + r * 0.24],
      [r * 0.86, y + r * 0.32],
      [r * 0.78, y + r * 0.19],
    ],
    n,
    trim,
    marble,
    false,
  );
  turned(
    b,
    x,
    z,
    [
      [r * 0.825, y + r * 0.246],
      [0, y + r * 0.3],
    ],
    n,
    T.COURTYARD,
    0x43cfd0,
  );
  turned(
    b,
    x,
    z,
    [
      [r * 0.23, y + r * 0.24],
      [r * 0.105, y + r * 0.83],
      [r * 0.44, y + r * 0.96],
      [r * 0.42, y + r * 1.03],
      [0, y + r * 0.94],
    ],
    n,
    trim,
    stone,
  );
  turned(
    b,
    x,
    z,
    [
      [r * 0.094, y + r * 0.97],
      [0, y + r * 1.46],
    ],
    8,
    T.COURTYARD,
    0x93f1eb,
  );
}

export function banner(b: Masonry, x: number, z: number, y: number, h: number, animate = false) {
  cylindricalShaft(b, T.VERDIGRIS, x, z, y, y + h, h * 0.023, h * 0.015, bronze, 0, 6);
  const cloth = animate ? new Masonry() : b;
  const at = animate ? frame(0, 0) : frame(x, z),
    top = animate ? 0 : y + h * 0.95;
  for (let i = 0; i < 4; i++) {
    const a = (i: number, t: number) =>
      at(h * i * 0.074, top - h * (t * 0.39 + 0.022 * Math.sin(i)), h * 0.042 * Math.sin(i * 1.6));
    for (const k of [-1, 1]) {
      const l = k === 1 ? i : i + 1,
        r = k === 1 ? i + 1 : i;
      quad(
        cloth,
        T.LINEN_AWNING,
        [a(l, 1), a(r, 1), a(r, 0), a(l, 0)],
        i === 3 ? gilt : 0xb03127,
        rectUV(0.215, 1, 0.28, 0),
      );
    }
  }
  return animate
    ? { geometry: cloth.build(), pivot: [x, y + h * 0.95, z] as const, mode: "swayY" as const }
    : undefined;
}

// A continuous round-headed reveal. Vertical strips on each side of the
// arch meet the soffit exactly, including the first and last half-voussoirs.
export function arcadeBay(
  b: Masonry,
  at: Frame,
  u: number,
  y: number,
  top: number,
  pitch: number,
  layer: Layer,
  door = false,
  n = 5,
  blind = false,
) {
  const r = Math.min(pitch * (door ? 0.332 : 0.274), 0.89, (top - y) * 0.31);
  const sill = door ? y : y + (top - y) * 0.19,
    spring = top - r - (top - y) * 0.167,
    back = door ? -0.21 : -0.136;
  const color = layer === T.ROMAN_BRICK ? brick : layer === T.OCHRE_STUCCO ? 0xf4d9b2 : marble;
  const fill = door ? T.CEDAR_DOOR : T.WINDOW_GLASS;
  const pigment = door ? 0x885533 : PALETTE.windowGlass;
  const pt = (a: number, h: number, t = 0) => at(u + a, h, t);
  if (blind && !door) {
    // One backplate behind the reveal. Use the same world-scale UVs as the surrounding ashlar.
    quad(b, T.TRAVERTINE, [
      pt(-r, sill, back), pt(r, sill, back), pt(r, spring + r, back), pt(-r, spring + r, back),
    ], 0xd8ccb8);
  }
  const pane = (a: number, v: number, c: number, w: number) => {
    const map = (x: number, h: number): UV => [
      (door ? 0 : 64) + (x / r + 1) * 0.5,
      (h - sill) / (spring + r - sill),
    ];
    const p = [pt(a, sill, back), pt(c, sill, back), pt(c, w, back), pt(a, v, back)];
    b.face(pigment, p[0]!, p[1]!, p[2]!, p[3]!, fill, {
      uv: [map(a, sill), map(c, sill), map(c, w), map(a, v)],
    });
  };
  for (const k of [-1, 1]) {
    const a = k < 0 ? -pitch / 2 : r,
      c = k < 0 ? -r : pitch / 2;
    quad(b, layer, [pt(a, y), pt(c, y), pt(c, top), pt(a, top)], color);
    const v = k < 0 ? sill : spring,
      w = k < 0 ? spring : sill;
    quad(b, trim, [pt(k * r, v), pt(k * r, v, back), pt(k * r, w, back), pt(k * r, w)], shade);
  }
  if (!door) quad(b, layer, [pt(-r, y), pt(r, y), pt(r, sill), pt(-r, sill)], color);
  if (!door) quad(b, trim, [pt(-r, sill), pt(r, sill), pt(r, sill, back), pt(-r, sill, back)], stone);
  for (let i = 0; i < n; i++) {
    const a = -r * Math.cos((i * Math.PI) / n),
      c = -r * Math.cos(((i + 1) * Math.PI) / n);
    const v = spring + r * Math.sin((i * Math.PI) / n),
      w = spring + r * Math.sin(((i + 1) * Math.PI) / n);
    if (!blind || door) pane(a, v, c, w);
    quad(b, trim, [pt(a, v), pt(a, v, back), pt(c, w, back), pt(c, w)], shade);
    quad(b, layer, [pt(a, v), pt(c, w), pt(c, top), pt(a, top)], color);
  }
}

// Cella, treasury and portico fronts all use the same cut masonry openings.
export function fenestrate(
  s: CivicSite,
  p: Plan,
  y: number,
  top: number,
  layer: Layer,
  bays: number,
  returns: number,
  doors: boolean | "front" = true,
  rich = false,
  shutters = false,
) {
  const { b, lod } = s;
  for (const f of facades(p)) {
    const front = f.side === "south",
      end = front || f.side === "north";
    const count = end ? bays : returns,
      pitch = f.span / count,
      h = top - y;
    const windows = Array.from({ length: count }, (_, i) => {
      const u = pitch * (i + 0.5 - count / 2);
      const door = (doors === "front" ? front : doors && end) && i === Math.floor(count / 2);
      const w = Math.min(door ? 1.82 : 1.28, pitch * (door ? 0.64 : shutters ? 0.4 : 0.52), h * 0.55);
      if (door) return archedPortal(u, y, w, h * 0.79);
      const op = (rich ? archedWindow : recessedWindow)(u, y + h * 0.235, w, h * 0.55);
      op.shutters = shutters;
      return op;
    });
    if (rich && !lod) {
      for (let i = 0; i < count; i++)
        arcadeBay(b, f.at, windows[i]!.u, y, top, pitch, layer, !!windows[i]!.door, 5, layer === baseStone);
    } else wall(b, f, layer, y, top, windows, lod);
  }
}

export function portico(
  s: CivicSite,
  at: Frame,
  span: number,
  y: number,
  top: number,
  n: number,
  r: number,
  rich = false,
  segments?: number,
) {
  for (let i = 0; i < n; i++) {
    const [x, , z] = at(span * (i / (n - 1) - 0.5), 0, 0);
    column(s, x, z, y, top, r, rich, segments);
  }
}

// Curved porticus with radial rafters. The roof and soffit use the same
// chord endpoints, so adjacent bays meet even on the tightest exedrae.
export function exedra(
  s: CivicSite,
  x: number,
  z: number,
  r: number,
  start: number,
  end: number,
  y: number,
  top: number,
  width: number,
  bays: number,
) {
  const { b, roof, lod } = s,
    eave = top - width * 0.36;
  const n = lod === 2 ? 3 : lod ? Math.ceil(bays * 0.7) : bays;
  const p = (i: number, offset: number, h: number) =>
    radial(x, z, start + ((end - start) * i) / n, h, r + offset * width);
  for (let i = 0; i <= n; i++) {
    const [cx, , cz] = p(i, 0, y);
    cylindricalShaft(
      b,
      T.FLUTED_TRAVERTINE,
      cx,
      cz,
      y,
      eave,
      width * 0.116,
      width * 0.107,
      marble,
      0,
      lod === 2 ? 5 : lod ? 4 : 8,
    );
    if (i === n) continue;
    const section = [
      [-0.5, eave],
      [0.5, eave - 0.066],
      [0.5, eave + width * 0.12],
      [0, top],
      [-0.5, eave + width * 0.12],
      [-0.5, eave],
    ] as const;
    for (let j = 0; j < 5; j++) {
      const [a, v] = section[j]!,
        [c, w] = section[j + 1]!;
      const tile = j === 2 || j === 3;
      quad(
        tile ? roof : b,
        tile ? T.TERRACOTTA : trim,
        [p(i, a, v), p(i + 1, a, v), p(i + 1, c, w), p(i, c, w)],
        tile ? clay : marble,
      );
    }
  }
  for (const i of [0, n]) {
    const f = i ? 1 : -1;
    b.face(marble, p(i, 0.5 * f, eave), p(i, -0.5 * f, eave), p(i, 0, top), undefined, trim);
  }
}

interface Flight {
  at: Frame;
  y: number;
  rise: number;
  width: number;
  run: number;
}
export function stairFlight(s: CivicSite, { at, y, rise, width, run }: Flight, rails = true) {
  const { b, lod } = s;
  const steps = lod ? Math.ceil(rise / 1.57) : Math.ceil(rise / 0.168);
  const tread = run / steps,
    dh = rise / steps,
    w = width / 2;
  for (let i = 0; i < steps; i++) {
    const high = y + (i + 1) * dh,
      near = run - i * tread,
      far = near - tread;
    const front = lod ? high - dh : high;
    if (!lod)
      quad(
        b,
        baseStone,
        [at(-w, high - dh, near), at(w, high - dh, near), at(w, high, near), at(-w, high, near)],
        shade,
      );
    quad(b, trim, [at(-w, front, near), at(w, front, near), at(w, high, far), at(-w, high, far)], marble);
    for (const k of [-1, 1]) {
      const x = k * w,
        pts = [at(x, y, near), at(x, y, far), at(x, high, far)];
      if (i || !lod) pts.push(at(x, high, near));
      if (k < 0) pts.reverse();
      b.face(stone, pts[0]!, pts[1]!, pts[2]!, pts[3], baseStone);
    }
  }
  if (lod || !rails) return;
  for (const k of [-1, 1]) {
    const u = k * (w - 0.147);
    const height = (t: number) => y + 0.49 + (1 - t) * rise;
    const sections = Math.ceil(run / 1.82);
    for (let i = 0; i < sections; i++)
      beam(
        b,
        at(u, height(i / sections), (run * i) / sections),
        at(u, height((i + 1) / sections), (run * (i + 1)) / sections),
        0.169,
        trim,
        marble,
        false,
        0.145,
      );
    const count = Math.ceil(run / 0.55);
    for (let j = 0; j <= count; j++) {
      const t = 0.036 + (0.928 * j) / count;
      const [x, , z] = at(u, 0, run * t);
      cylindricalShaft(
        b,
        trim,
        x,
        z,
        height(t) - 0.49,
        height(t),
        j % count ? 0.056 : 0.113,
        0.065,
        marble,
        0,
        4,
      );
    }
  }
}

const heights = [11.6, 11.6, 18.5, 20, 22, 24, 25.5, 26.1, 26.7, 27.3, 27.9, 28.5];
export function capitolPlan(level: number) {
  const height = heights[level - 1]!;
  if (!height) throw new RangeError("Citadel tier " + level);
  const width = level < 3 ? 14 : level === 3 ? 17.2 : level < 7 ? 17.4 : level < 11 ? 17.6 : 18.4;
  const deck = 0.16,
    podium = height * 0.205,
    net = podium - deck,
    half = width / 2;
  const run = net / Math.tan((28 * Math.PI) / 180);
  const flights: Flight[] = [];
  let front: number;
  if (level < 4) {
    front = half - 0.43 - run;
    flights.push({ at: frame(0, front), y: deck, rise: net, width: width * 0.48, run });
  } else {
    // Two mirrored switchbacks. A level turn at the outside of each flight
    // leads back to the balcony, then a short northbound run to the pronaos.
    const lane = 1.53,
      edge = half - 1.09,
      leg = run * 0.385,
      middle = 1.74,
      turn = middle + leg;
    const lift = net * 0.385,
      landing = deck + 2 * lift;
    front = edge - 1.5 * lane - run * 0.23;
    for (const k of [-1, 1]) {
      flights.push({
        at: frame(k * turn, edge, (-k * Math.PI) / 2),
        y: deck,
        rise: lift,
        width: lane,
        run: leg,
      });
      flights.push({
        at: frame(k * middle, edge - lane, (k * Math.PI) / 2),
        y: deck + lift,
        rise: lift,
        width: lane,
        run: leg,
      });
    }
    flights.push({ at: frame(0, front), y: landing, rise: net * 0.23, width: 3.26, run: run * 0.23 });
  }
  return { height, width, deck, podium, front, flights };
}

function forecourt(s: CivicSite, level: number) {
  const { b, lod } = s,
    { width, deck, podium, front, flights } = capitolPlan(level);
  const half = width / 2;
  course(b, { x: 0, z: 0, w: width, d: width }, 0, deck, 0, T.MARBLE_POLYCHROME, marble, Face.standing);
  for (const f of flights) stairFlight(s, f);
  if (level >= 7) {
    const upper=flights[4]!;
    for (const k of [-1,1]) tripodFire(s,k*(upper.width/2+.294),podium,front-.164,1.08);
  }
  if (level >= 4) {
    const edge = half - 1.09,
      lane = 1.53,
      lift = flights[0]!.rise,
      turn = 1.74 + flights[0]!.run;
    const landing = deck + 2 * lift;
    for (const k of [-1, 1]) {
      const p = { x: k * (turn + 0.788), z: edge - lane * 0.5, w: 1.576, d: lane * 2 };
      course(b, p, deck, lod ? lift : lift - 0.115, 0, baseStone, marble, Face.standing);
      if (!lod) course(b, p, deck + lift - 0.115, 0.115);
      if (!lod) {
        const x = p.x + k * 0.628;
        for (let i = 0; i <= 6; i++)
          cylindricalShaft(
            b,
            trim,
            x,
            p.z + (i - 3) * 0.463,
            deck + lift,
            deck + lift + 0.52,
            0.075,
            0.062,
            marble,
            0,
            6,
          );
        faceBox(b, trim, x, deck + lift + 0.52, p.z, 0.22, 0.115, 3.01);
      }
    }
    const recess = 1.008;
    const p = { x: 0, z: edge - lane * 0.5 - recess * 0.5, w: 3.48, d: lane * 2 - recess };
    const upper = flights[4]!;
    course(
      b,
      { x: 0, z: front + upper.run / 2, w: upper.width, d: upper.run },
      deck,
      landing - deck,
      0,
      baseStone,
      marble,
      Face.left | Face.right,
    );
    const wallTop = lod === 2 ? landing : landing - 0.21;
    for (const f of facades(p)) {
      wall(
        b,
        f,
        baseStone,
        deck,
        wallTop,
        f.side === "south" ? [archedWindow(0, deck + 0.19, 1.48, wallTop - deck - 0.46)] : [],
        lod,
      );
    }
    if (lod !== 2) course(b, p, wallTop, 0.21, 0.038);
    if (lod !== 2) {
      const bz = edge + lane * 0.5 - recess;
      for (let i = -4; i <= 4; i++)
        cylindricalShaft(b, trim, i * 0.392, bz - 0.134, landing, landing + 0.55, 0.084, 0.061, marble, 0, 6);
      faceBox(b, trim, 0, landing + 0.55, bz - 0.134, 3.4, 0.136, 0.185);
      fountain(b, 0, bz + 0.439, deck, 0.794, !!lod);
    }
  } else if (lod !== 2) {
    for (const k of [-1, 1]) {
      const f = flights[0]!,
        x = k * (f.width / 2 + 0.315);
      for (let j = 0; j < 4; j++) {
        const z = front + (f.run * (j + 0.5)) / 4,
          high = deck + f.rise * (1 - j / 4) + 0.25;
        faceBox(b, baseStone, x, deck, z, 0.58, high - deck, f.run / 4);
        faceBox(b, trim, x, high, z, 0.66, 0.132, f.run / 4, Face.all);
        if (!lod && j === 3)
          turned(
            b,
            x,
            z,
            [
              [0.206, high + 0.132],
              [0.136, high + 0.35],
              [0.38, high + 0.57],
              [0.36, high + 0.68],
              [0, high + 0.59],
            ],
            10,
            T.VERDIGRIS,
            bronze,
          );
      }
    }
  }
}

// The apse projects from the rear wall. Each radial bay shares its end
// points with the next, including the return at the spring of the half dome.
function blindApse(s: CivicSite, z: number, r: number, y: number, top: number) {
  const { b, roof, lod } = s,
    n = lod ? 3 : 5,
    cap = top - 0.48 * r,
    pitch = 2 * r * Math.sin(Math.PI / (2 * n)),
    edge = (i: number, h: number, extra = 0) =>
      radial(0, z, Math.PI * (0.5 + i / n), h, r + extra);
  for (let i = 0; i < n; i++) {
    const a = edge(i, y), c = edge(i + 1, y);
    const at = frame((a[0] + c[0]) / 2, (a[2] + c[2]) / 2, Math.PI * (0.5 + (i + 0.5) / n));
    if (lod) quad(b, T.TRAVERTINE, [a, c, edge(i + 1, cap), edge(i, cap)], marble);
    else {
      arcadeBay(b, at, 0, y, cap - 0.25, pitch, T.TRAVERTINE, false, 5, true);
      quad(b, trim, [edge(i, cap - 0.25), edge(i + 1, cap - 0.25),
        edge(i + 1, cap, 0.11), edge(i, cap, 0.11)], marble);
    }
    roof.face(clay, edge(i, cap, lod ? 0 : 0.11), edge(i + 1, cap, lod ? 0 : 0.11),
      [0, top, z], undefined, T.TERRACOTTA);
    if (!lod && i > 0) {
      const pier = frame(a[0], a[2], Math.PI * (0.5 + i / n));
      cylindricalShaft(b, T.FLUTED_TRAVERTINE, a[0], a[2], y, cap - 0.16, 0.138, 0.122, marble, 0, 6);
      for (let j = 0; j < 3; j++) {
        const rise = (cap - y) * 0.146;
        faceBox(b, j === 2 ? trim : baseStone, 0, y + j * rise, 0.105 - j * 0.027,
          0.48 - 0.074 * j, rise, 0.56 - 0.122 * j, Face.standing, stone, pier);
      }
    }
  }
}

function rotunda(s: CivicSite, level: number, site: Plan, y: number, eave: number, spring: number) {
  const { b, roof, lod } = s,
    cz = site.z - 0.19,
    r = site.d * 0.371,
    cap = eave - 0.46,
    orbit = r + 0.93,
    bays = 16,
    pitch = 2 * r * Math.sin(Math.PI / bays);
  for (let i = 0; i < bays; i++) {
    const a = (i * tau) / bays;
    const [x, , z] = radial(0, cz, a, y, r * Math.cos(Math.PI / bays));
    const at = frame(x, z, a);
    if (lod === 2 || (lod && i % 2))
      faceBox(b, T.TRAVERTINE, 0, y, -0.06, pitch, (lod === 2 ? spring : cap) - y, 0.12, Face.front, marble, at);
    else arcadeBay(b, at, 0, y, cap, pitch, T.TRAVERTINE, !i, lod ? 3 : 5, i === 8);
    // The portico takes over the four front bays. Leave the apse clear at the rear.
    if (lod === 2 || i < 2 || i > 13 || i === 7 || i === 8) continue;
    const [cx, , bz] = radial(0, cz, a + Math.PI / bays, y, orbit);
    column(s, cx, bz, y, cap, 0.345, true, lod ? 4 : 7);
  }
  blindApse(s, cz - r * 0.737, r * 0.486, y, cap - 0.11);
  const n = lod ? 14 : 28;
  const outer = orbit + 0.49;
  if (lod !== 2) {
    // Layered circular entablature with a shallow tiled annulus above the colonnade.
    turned(b, 0, cz, [[r - 0.21, cap + 0.068], [outer, cap], [outer + 0.105, cap + 0.31],
      [outer + 0.164, eave]], n, trim, marble, false);
    cylindricalShaft(roof, T.TERRACOTTA, 0, cz, eave, eave + 0.596, outer + 0.164, r - 0.06,
      clay, 0, n, 16);
    if (!lod && level >= 8)
      cylindricalShaft(b, T.LAPIS_FRIEZE, 0, cz, cap + 0.084, cap + 0.23,
        outer + 0.095, outer + 0.148, 0x8293ae, 0, n, 12);
  }
  return { radius: r, cz };
}

function imperialCourt(s: CivicSite, front: number, y: number) {
  const { lod } = s;
  for (const k of [-1, 1]) {
    const a = k * Math.PI / 2,
      z = front - 1.24,
      sweep = 1.074;
    // The arc begins beside the rotunda and joins the outer order of the tholos.
    if (lod !== 2) {
      const start = a - k * 0.835, end = a + k * 1.49;
      exedra(s, k * 4.66, z - 3.64 * Math.sin(sweep), 3.64, Math.min(start, end),
        Math.max(start, end), y, y + 3.86, 1.17, lod ? 5 : 7);
    }
    tholos(s, k * (4.66 + 3.64 * Math.cos(sweep)), z, y, 4.85);
  }
}

function tholos(s: CivicSite, x: number, z: number, y: number, h: number) {
  const { b, roof, lod } = s,
    top = y + h * 0.78;
  if (lod === 2) {
    cylindricalShaft(b, T.FLUTED_TRAVERTINE, x, z, y, top, 1, 1, marble, 0, 5);
    cylindricalShaft(roof, T.TERRACOTTA, x, z, top, y + h, 1.07, 0, clay, 0, 5);
    return;
  }
  turned(
    b,
    x,
    z,
    [
      [1.04, y],
      [1.08, y + 0.19],
      [0, y + 0.254],
    ],
    lod ? 8 : 12,
    trim,
    marble,
    false,
  );
  for (let i = 0; i < 8; i += lod ? 2 : 1) {
    const [cx, , cz] = radial(x, z, (i * tau) / 8, y, 0.827);
    cylindricalShaft(b, T.FLUTED_TRAVERTINE, cx, cz, y + 0.19, top, 0.143, 0.122, marble, 0, lod ? 5 : 6);
    if (!lod) cylindricalShaft(b, trim, cx, cz, top - 0.22, top, 0.123, 0.196, marble, 0, 6);
  }
  turned(
    b,
    x,
    z,
    [
      [0, top + 0.06],
      [1.06, top],
      [1.07, top + 0.197],
    ],
    lod ? 8 : 12,
    trim,
    marble,
    false,
  );
  turned(
    roof,
    x,
    z,
    [
      [1.07, top + 0.197],
      [0.74, top + h * 0.157],
      [0, y + h],
    ],
    lod ? 8 : 16,
    T.TERRACOTTA,
    clay,
    false,
  );
}

export function buildSovereignCitadel(level: number): CivicBundle {
  const { width: w, deck, podium: y, front, height: h } = capitolPlan(level);
  const early = level < 3,
    round = level >= 7,
    imperial = level >= 11;
  let standard: AssetBundle["animated"];
  const bundle = civic(level < 3 ? "castle" : "castleL" + level, w, w, h, (s) => {
    const { b, lod } = s;
    forecourt(s, level);
    const d = front + w / 2 - 0.6,
      z = front - d / 2,
      span = round ? 8.67 : w * 0.813;
    const platform = { x: 0, z, w: imperial ? w - 0.52 : round ? 12.22 : span, d };
    fenestrate(s, platform, deck, y - 0.28, baseStone, 5, 4, round ? false : "front", true);
    course(b, { ...platform, w: platform.w + 0.4 }, y - 0.28, 0.28, 0,
      imperial ? T.MARBLE_POLYCHROME : trim, marble, Face.standing);
    const eave = early ? h - 2.67 : h * (round ? 0.553 : 0.622),
      cap = eave - 0.46;
    const spring = h * (round ? 0.724 : 0.764);
    const drum = round ? rotunda(s, level, platform, y, eave, spring) : undefined;
    if (!round) {
      const cella = { x: 0, z: z - 0.26, w: span * 0.697, d: d * 0.616 };
      fenestrate(s, cella, y, cap, T.TRAVERTINE, 5, 4, "front");
      const rear = cella.z - cella.d / 2;
      blindApse(s, rear + 0.396, rear + w / 2 - 0.41, y, cap - 0.24);
    }
    const facade = front - 0.64,
      back = z - d * 0.449;
    const count = early ? 4 : 6;
    portico(s, frame(0, facade), span * 0.856, y, cap, lod === 2 ? 4 : count, early ? 0.324 : 0.36, true,
      imperial && lod === 2 ? 3 : undefined);
    if (!round && lod !== 2) {
      for (const k of [-1, 1]) {
        const x = k * span * 0.428;
        const n = lod ? 3 : level >= 4 ? 5 : 4;
        for (let i = 1; i <= n; i++) column(s, x, facade + ((back - facade) * i) / n, y, cap, 0.286, early);
      }
    }
    const porticoDepth = early ? d : d * 0.272;
    const ent = { x: 0, z: round ? front - porticoDepth / 2 : z, w: span * 0.967,
      d: round ? porticoDepth : d * 0.99 };
    course(b, ent, cap, 0.46, 0.024);
    if (!lod) {
      course(b, ent, cap + 0.266, 0.095, 0.15);
      if (level >= 8) course(b, ent, cap + 0.056, 0.077, 0.085, T.LAPIS_FRIEZE, 0x8293ae, Face.sides);
      for (const f of facades(ent)) {
        const n = Math.floor(f.span / (level < 4 ? 0.594 : 1.04));
        for (let j = 0; j < n; j++)
          faceBox(
            b,
            trim,
            ((j + 0.5 - n / 2) * f.span) / n,
            cap + 0.093,
            0.078,
            0.164,
            0.173,
            0.156,
            level < 4 ? Face.sides | Face.bottom : Face.front | Face.bottom,
            marble,
            f.at,
          );
      }
    }
    const pitch = early ? h - 0.98 : eave + 1.57;
    templeRoof(
      s,
      { x: 0, z: front - porticoDepth / 2, w: span, d: porticoDepth },
      eave,
      pitch,
      level === 3 || imperial,
    );
    if (!lod && level >= 7)
      for (const k of [-1, 0, 1]) {
        const v = k ? eave + 0.114 : pitch - 0.08;
        turned(
          b,
          k * span * 0.47,
          front,
          [
            [0.204, v],
            [0.1, v + 0.22],
            [0.184, v + 0.375],
            [0, v + 0.68],
          ],
          10,
          T.VERDIGRIS,
          gilt,
        );
      }
    if (early) eagleFinial(b, 0, z, pitch, 0.98, lod);
    else {
      const radius = drum?.radius ?? Math.min(span * 0.421, d * 0.39),
        cz = drum?.cz ?? z - d * 0.087;
      const n = lod === 2 ? Math.ceil((tau * radius) / 1.97) : lod ? 20 : 28;
      if (lod === 2) {
        if (!round) cylindricalShaft(b, T.TRAVERTINE, 0, cz, eave, spring, radius, radius, marble, 0, n, 8);
      } else {
        const bays = lod ? 8 : level === 3 ? 12 : 16;
        for (let i = 0; i < bays; i++) {
          const a = (tau * i) / bays;
          const [x, , bz] = radial(0, cz, a, eave, radius * Math.cos(Math.PI / bays));
          const f = frame(x, bz, a);
          arcadeBay(
            b,
            f,
            0,
            eave,
            spring,
            2 * radius * Math.sin(Math.PI / bays),
            level === 3 ? T.ROMAN_BRICK : T.TRAVERTINE,
            false,
            lod || level === 3 ? 3 : 4,
          );
          if (!lod) {
            const [px, , pz] = radial(0, cz, a + Math.PI / bays, eave, radius);
            cylindricalShaft(
              b,
              T.FLUTED_TRAVERTINE,
              px,
              pz,
              eave,
              spring - 0.215,
              0.143,
              0.131,
              marble,
              0,
              6,
            );
          }
        }
        cylindricalShaft(b, trim, 0, cz, spring - 0.265, spring, radius + 0.12, radius + 0.25, marble, 0, n);
      }
      cupola(s, 0, cz, spring, h, radius + 0.188, level >= 6 && level < 11, level >= 7, level >= 4);
      if (level === 3 && !lod) eagleFinial(b, 0, cz, h - 0.878, 0.878, lod);
    }
    if (imperial) imperialCourt(s, front, y);
    if (!lod) {
      for (const k of [-1, 1]) {
        topiary(b, k * (w * 0.5 - 0.656), -w * 0.5 + 1.06, imperial ? y : deck, 2.44, false);
        if (level < 4) topiary(b, k * (w * 0.5 - 0.71), front - 0.55, deck, 2, false);
      }
      if (early) standard = banner(b, -w * 0.335, front - 0.178, y, 2.33, true);
    }
  });
  if (standard) bundle.animated = standard;
  return bundle;
}
