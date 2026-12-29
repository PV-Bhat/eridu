import { MeshComposer, TEX_LAYER as T, type Point, type UV } from "../builder";
import {
  Face,
  beam,
  cylindricalShaft,
  frame,
  gilt,
  oak,
  quad,
  radial,
  rectUV,
  shade,
  stone,
  sun,
  tau,
  wood,
  type Detail,
  type Frame,
  type Layer,
} from "./geometry";
import { recessedWindow, wall, type Plan } from "./facade";

type Tile = typeof T.TERRACOTTA | typeof T.TERRACOTTA_OCHRE | typeof T.TERRACOTTA_CRIMSON;
export interface Roof {
  plan: Plan;
  y: number;
  tile?: Tile;
  pediment?: Layer;
  pitch?: number;
  overhang?: number;
  detail?: Detail;
  crosswise?: boolean;
  loftVent?: boolean;
  /** The opposite eave terminates flush against the raised customs passage. */
  outerEave?: "north" | "south";
  hideRafters?: boolean;
}

function tails(body: MeshComposer, at: Frame, y: number, span: number, run: number, slope: number, over: number) {
  const count = Math.max(2, Math.round(span / 0.45));
  for (let i = 0; i < count; i++) {
    const x = span * ((i + 0.5) / count - 0.5);
    const end = run + over - 0.028;
    const p = (u: number, t: number, h: number) => at(x + u, y + (run - t) * slope + h, t);
    for (const dir of [-1, 1]) {
      const u = 0.044 * dir,
        a = dir > 0 ? end : run,
        c = dir > 0 ? run : end;
      quad(body, T.TIMBER, [p(u, a, -0.11), p(u, c, -0.11), p(u, c, 0), p(u, a, 0)], wood);
    }
    quad(body, T.TIMBER, [p(-0.044, end, -0.11), p(0.044, end, -0.11), p(0.044, end, 0), p(-0.044, end, 0)], wood);
    quad(
      body,
      T.TIMBER,
      [p(-0.044, run, -0.11), p(0.044, run, -0.11), p(0.044, end, -0.11), p(-0.044, end, -0.11)],
      oak,
    );
  }
}

/** Pale stone copings stay on the smooth travertine trim layer, independent of the roof tint and brick joints. */
function ridge(body: MeshComposer, a: Point, c: Point) {
  beam(body, a, c, 0.17, T.TRAVERTINE_TRIM, stone, true, 0.125);
}

/** Parallel tile runs end on the ridge or on the diagonal hip, with no fan-shaped UVs. */
function tileSlope(
  roof: MeshComposer,
  tile: Tile,
  side: Frame,
  half: number,
  ridgeHalf: number,
  eave: number,
  run: number,
  low: number,
  high: number,
) {
  // Six bold imbrices per tile repeat, centred at u = n / 6 (aligned 1:1 with vRawUv).
  const rows = Math.round((2 * half) / 0.285),
    length = Math.hypot(run, high - low);
  const fraction = (x: number) =>
    ridgeHalf === half ? 1 : Math.min(1, Math.max(0, (half - Math.abs(x)) / (half - ridgeHalf)));
  for (let i = 0; i < rows; i++) {
    const center = ((i + 0.5) * 2 * half) / rows - half,
      dx = half / rows;
    for (const dir of [-1, 1]) {
      const left = dir < 0 ? center - dx : center,
        right = dir < 0 ? center : center + dx;
      const l = dir < 0 ? 0.108 : 0.153,
        r = dir < 0 ? 0.153 : 0.108;
      const u = (i + (dir < 0 ? -0.5 : 0)) / 6,
        v = u + 1 / 12;
      const a = side(left, low + l, eave),
        c = side(right, low + r, eave);
      const fl = fraction(left),
        fr = fraction(right);
      const e = side(left, low + l + fl * (high - low), eave - run * fl);
      const d = side(right, low + r + fr * (high - low), eave - run * fr);
      const uv: UV[] = [
        [u, length * 0.36],
        [v, length * 0.36],
        [v, (1 - fr) * length * 0.36],
        [u, (1 - fl) * length * 0.36],
      ];
      if (fl < 0.00001) roof.face(sun, a, c, d, undefined, tile, { uv });
      else if (fr < 0.00001) roof.face(sun, a, c, e, undefined, tile, { uv: [uv[0]!, uv[1]!, uv[3]!] });
      else quad(roof, tile, [a, c, d, e], dir < 0 ? 0xf4ece0 : sun, uv);
      quad(roof, tile, [side(left, low, eave), side(right, low, eave), c, a], 0xf4ece0, rectUV(u, 0, v, 0.045));
    }
  }
}

function pitchedRoof(body: MeshComposer, roof: MeshComposer, opts: Roof, hip: boolean) {
  const {
    plan,
    y,
    tile = T.TERRACOTTA,
    pediment = T.CREAM_STUCCO,
    overhang = 0.34,
    pitch = 0.45,
    detail = 0,
    crosswise,
  } = opts;
  const { x, z } = plan,
    yaw = crosswise ? Math.PI / 2 : 0;
  const half = (crosswise ? plan.d : plan.w) / 2,
    run = (crosswise ? plan.w : plan.d) / 2;
  const len = half + overhang - (hip ? 0 : 0.072),
    high = y + run * pitch;
  const ridgeHalf = hip ? Math.max(0.36 * len, len - run - overhang) : len;
  const at = frame(x, z, yaw);
  for (const sign of [-1, 1]) {
    const flush = opts.outerEave && opts.outerEave !== (sign > 0 ? "south" : "north");
    const over = flush ? 0 : overhang, fall = run + over, low = y - over * pitch;
    const side = frame(x, z, yaw + (sign < 0 ? Math.PI : 0));
    const a = side(-len, low, fall),
      c = side(len, low, fall);
    const f = side(ridgeHalf, high, 0);
    if (!detail) {
      tileSlope(roof, tile, side, len, ridgeHalf, fall, fall, low, high);
    } else {
      const p = side(-len, low + 0.11, fall),
        q = side(len, low + 0.11, fall);
      quad(roof, tile, [p, q, side(ridgeHalf, high + 0.11, 0), side(-ridgeHalf, high + 0.11, 0)]);
      quad(roof, tile, [a, c, q, p], 0xf4ece0);
    }
    // Soffit under the overhang, leaving the hidden roof interior empty.
    const inset = hip ? (over * (len - ridgeHalf)) / fall : 0;
    if (over) quad(body, T.TIMBER, [side(-len + inset, y, run), side(len - inset, y, run), c, a], oak);
    if (!detail && over && !opts.hideRafters)
      tails(body, side, y, half * 2, run, pitch, over);
    if (!hip) {
      const apex = side(half, high, 0);
      const jamb = 0.42;
      if (opts.loftVent && high - jamb * pitch - y >= 0.54 && run >= 1.1) {
        // Cut the clerestory into the gable. The two spandrels follow the roof rake.
        const [cx, , cz] = side(half, y, 0);
        const at = frame(cx, cz, yaw + (sign * Math.PI) / 2);
        const head = high - jamb * pitch;
        const a = at(-jamb, head, 0),
          c = at(jamb, head, 0);
        body.face(stone, at(-run, y, 0), at(-jamb, y, 0), a, undefined, pediment, { ao: [0.82, 1, 0.82] });
        body.face(stone, at(jamb, y, 0), at(run, y, 0), c, undefined, pediment, { ao: [1, 0.82, 0.82] });
        body.face(stone, a, c, apex, undefined, pediment, { ao: [0.82, 0.82, 0.82] });
        wall(
          body,
          { at, span: 2 * jamb, side: sign > 0 ? "east" : "river" },
          pediment,
          y,
          head,
          [recessedWindow(0, y + 0.16, 0.39, 0.25)],
          detail,
        );
      } else {
        body.face(stone, side(half, y, run), side(half, y, -run), apex, undefined, pediment, {
          ao: pediment === T.TERRACOTTA ? undefined : [0.82, 0.82, 1],
        });
      }
      for (const dir of [-1, 1]) {
        // Plumb cuts meet at the ridge. A rotated box would overlap its opposite verge.
        const edge = (u: number, v: number, h: number) => side(dir * (len + 0.072) + u, high - v * pitch + h, v);
        const s = 0.072;
        quad(body, T.TRAVERTINE_TRIM, [
          edge(-s, fall, 0.208),
          edge(s, fall, 0.208),
          edge(s, 0, 0.208),
          edge(-s, 0, 0.208),
        ]);
        quad(
          body,
          T.TRAVERTINE_TRIM,
          [edge(-s, 0, -0.04), edge(s, 0, -0.04), edge(s, fall, -0.04), edge(-s, fall, -0.04)],
          shade,
        );
        quad(body, T.TRAVERTINE_TRIM, [
          edge(-s, fall, -0.04),
          edge(s, fall, -0.04),
          edge(s, fall, 0.208),
          edge(-s, fall, 0.208),
        ]);
        for (const offset of [-s, s]) {
          const a = offset > 0 ? fall : 0,
            c = fall - a;
          quad(body, T.TRAVERTINE_TRIM, [
            edge(offset, a, -0.04),
            edge(offset, c, -0.04),
            edge(offset, c, 0.208),
            edge(offset, a, 0.208),
          ]);
        }
        const outer = dir > 0 ? len : -half,
          inner = dir > 0 ? half : -len;
        quad(
          body,
          T.TIMBER,
          [side(inner, high, 0), side(outer, high, 0), side(outer, y, run), side(inner, y, run)],
          oak,
        );
      }
    } else {
      const g = side(len, low, -fall),
        peak = side(ridgeHalf, high + 0.11, 0);
      const end = frame(x, z, yaw + (sign * Math.PI) / 2);
      if (!detail) tileSlope(roof, tile, end, fall, 0, len, len - ridgeHalf, low, high);
      else {
        roof.face(sun, side(len, low + 0.11, fall), side(len, low + 0.11, -fall), peak, undefined, tile);
        quad(roof, tile, [c, g, side(len, low + 0.11, -fall), side(len, low + 0.11, fall)], 0xf4ece0);
      }
      body.face(oak, g, c, f, undefined, T.TIMBER);
      ridge(body, side(len, low + 0.13, fall), side(ridgeHalf, high + 0.13, 0));
      ridge(body, side(len, low + 0.13, -fall), side(ridgeHalf, high + 0.13, 0));
      if (!detail)
        tails(
          body,
          end,
          low + (over * (high - low)) / (len - ridgeHalf),
          run * 2,
          half,
          (high - low) / (len - ridgeHalf),
          over,
        );
    }
  }
  ridge(body, at(-ridgeHalf, high + 0.16, 0), at(ridgeHalf, high + 0.16, 0));
}

export function overhangingGableRoof(body: MeshComposer, roof: MeshComposer, opts: Roof) {
  pitchedRoof(body, roof, opts, false);
}
export function hippedRoofWithEaves(body: MeshComposer, roof: MeshComposer, opts: Roof) {
  pitchedRoof(body, roof, opts, true);
}

export function conicalRoof(b: MeshComposer, x: number, z: number, y: number, top: number, r: number) {
  cylindricalShaft(b, T.VERDIGRIS, x, z, y, top, r, 0, sun, Face.bottom);
}

/** Meridians keep copper seams vertical. Truncate the crown to receive a finial or tholos. */
export function ribbedDome(
  b: MeshComposer,
  x: number,
  z: number,
  y: number,
  top: number,
  r: number,
  neck: number,
  detail: Detail = 0,
  conical = false,
  rings = detail === 2 ? 2 : 4,
) {
  const angle = Math.acos(neck / r);
  const point = (i: number, j: number, lift = 0) => {
    const a = (angle * j) / rings;
    const radius = conical ? r - ((r - neck) * j) / rings : r * Math.cos(a);
    const rise = conical ? j / rings : Math.sin(a) / Math.sin(angle);
    return radial(x, z, (i * tau) / 8, y + rise * (top - y) + lift * Math.sin(a), radius + lift * Math.cos(a));
  };
  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < rings; j++) {
      const uv: UV[] = rectUV(i / 8, 1 - j / rings, (i + 1) / 8, 1 - (j + 1) / rings);
      quad(b, T.VERDIGRIS, [point(i, j), point(i + 1, j), point(i + 1, j + 1), point(i, j + 1)], sun, uv);
      if (!detail)
        for (const dir of [-1, 1]) {
          const a = dir > 0 ? i : i - 0.05,
            c = dir > 0 ? i + 0.05 : i;
          quad(
            b,
            T.VERDIGRIS,
            [
              point(a, j, a === i ? 0.043 : 0),
              point(c, j, c === i ? 0.043 : 0),
              point(c, j + 1, c === i ? 0.043 : 0),
              point(a, j + 1, a === i ? 0.043 : 0),
            ],
            gilt,
          );
        }
    }
  }
}
