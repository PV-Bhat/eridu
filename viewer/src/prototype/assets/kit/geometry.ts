import { Vector3 } from "three";
import { MeshComposer, TEX_LAYER as T, type Point, type TexLayerId, type UV } from "../builder";

export type Layer = Exclude<TexLayerId, 0>;
export type Detail = 0 | 1 | 2;
export type Frame = (u: number, y: number, out: number) => Point;
export const stone = 0xf8f5ed;
export const sun = 0xfaf7f0;
export const shade = 0xd5cfc4;
export const bronze = 0x684d33;
export const gilt = 0xffc15e;
export const wood = 0x8e5c36;
export const oak = 0x6c4324;
export const brine = 0x52341d;
export const cream = 0xf2e7d2;
export const crimson = 0xa63a2a;
export const ochre = 0xc68a3c;
export const tau = 2 * Math.PI;

/** Local +u points right seen from outside. Out is the signed distance from the facade. */
export function frame(x: number, z: number, yaw = 0): Frame {
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  return (u, y, out) => [x + c * u + s * out, y, z - s * u + c * out];
}

export function quad(
  b: MeshComposer,
  layer: Layer,
  points: readonly [Point, Point, Point, Point],
  tint = sun,
  uv?: readonly UV[],
  ao?: readonly number[],
) {
  b.face(tint, ...points, layer, { uv, ao });
}

export function rectUV(u: number, v: number, endU: number, endV: number): UV[] {
  return [
    [u, v],
    [endU, v],
    [endU, endV],
    [u, endV],
  ];
}

export const Face = {
  front: 1,
  right: 2,
  back: 4,
  left: 8,
  top: 16,
  bottom: 32,
  sides: 15,
  standing: 31,
  all: 63,
} as const;

/** Ground anchored, in an optional facade frame. No allocation of intermediate Three geometries. */
export function faceBox(
  b: MeshComposer,
  layer: Layer,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  mask: number = Face.standing,
  tint = stone,
  at: Frame = frame(0, 0),
) {
  const l = x - w / 2,
    r = x + w / 2,
    f = z + d / 2,
    k = z - d / 2,
    t = y + h;
  const panel = (u: number, v: number, a: number, c: number) => {
    const grain = layer === T.TIMBER && h > Math.hypot(u - a, v - c);
    const uv: UV[] | undefined =
      layer === T.CEDAR_DOOR
        ? rectUV(0, 0, 1, 1)
        : grain
          ? [
              [0, 0],
              [0, 0.05],
              [h * 0.46, 0.05],
              [h * 0.46, 0],
            ]
          : undefined;
    quad(b, layer, [at(u, y, v), at(a, y, c), at(a, t, c), at(u, t, v)], tint, uv, [0.92, 0.92, 1, 1]);
  };
  if (mask & Face.front) panel(l, f, r, f);
  if (mask & Face.right) panel(r, f, r, k);
  if (mask & Face.back) panel(r, k, l, k);
  if (mask & Face.left) panel(l, k, l, f);
  if (mask & Face.top) quad(b, layer, [at(l, t, f), at(r, t, f), at(r, t, k), at(l, t, k)], tint);
  if (mask & Face.bottom)
    quad(b, layer, [at(l, y, k), at(r, y, k), at(r, y, f), at(l, y, f)], tint, undefined, [0.75, 0.75, 0.75, 0.75]);
}

/** A spar cut between two joints. Its grain follows the member even on a diagonal. */
export function beam(
  b: MeshComposer,
  start: Point,
  end: Point,
  size: number,
  layer: Layer = T.TIMBER,
  tint = oak,
  caps = false,
  thickness = size,
) {
  const axis = new Vector3(...end).sub(new Vector3(...start));
  const len = axis.length();
  axis.normalize();
  const u = new Vector3(0, 1, 0);
  if (Math.abs(axis.y) > 0.99) u.set(0, 0, 1);
  u.cross(axis).normalize();
  const v = axis.clone().cross(u);
  const corners = (p: Point) =>
    [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([i, j]) =>
      new Vector3(...p)
        .addScaledVector(u, (i! * size) / 2)
        .addScaledVector(v, (j! * thickness) / 2)
        .toArray(),
    );
  const a = corners(start),
    c = corners(end);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    quad(b, layer, [a[j]!, c[j]!, c[i]!, a[i]!], tint, rectUV(0, 0, len * 0.48, size * 0.45));
  }
  if (caps) {
    quad(b, layer, [a[3]!, a[2]!, a[1]!, a[0]!], tint);
    quad(b, layer, [c[0]!, c[1]!, c[2]!, c[3]!], tint);
  }
}

export function addKneeBrace(b: MeshComposer, at: Frame, u: number, y: number, reach: number, size = 0.085) {
  beam(b, at(u, y - reach, 0), at(u, y, reach), size);
}

export function radial(x: number, z: number, a: number, y: number, r: number): Point {
  return [x + Math.sin(a) * r, y, z + Math.cos(a) * r];
}

/** Open ends by default. Wrap the seam by duplicating its UV, never by interpolating across it. */
export function cylindricalShaft(
  b: MeshComposer,
  layer: Layer,
  x: number,
  z: number,
  y: number,
  top: number,
  r: number,
  rt = r,
  tint = stone,
  caps = 0,
  n = 8,
  turns = 1,
) {
  const at = (i: number, h: number, radius: number) => radial(x, z, (i * tau) / n, h, radius);
  for (let i = 0; i < n; i++) {
    const a = at(i, y, r),
      c = at(i + 1, y, r),
      d = at(i + 1, top, rt),
      e = at(i, top, rt);
    const u = (i * turns) / n,
      u1 = ((i + 1) * turns) / n,
      v = Math.hypot(top - y, r - rt) * 0.46;
    const uv =
      layer === T.TIMBER
        ? ([
            [0, u],
            [0, u1],
            [v, u1],
            [v, u],
          ] as UV[])
        : rectUV(u, 0, u1, v);
    if (rt === 0) b.face(tint, a, c, d, undefined, layer, { uv: [uv[0]!, uv[1]!, [(u + u1) / 2, v]] });
    else quad(b, layer, [a, c, d, e], tint, uv, [0.86, 0.86, 1, 1]);
    if (caps & Face.bottom) b.face(tint, [x, y, z], c, a, undefined, layer);
    if (rt && caps & Face.top) b.face(tint, [x, top, z], e, d, undefined, layer);
  }
}

export function cylindricalColumn(
  b: MeshComposer,
  x: number,
  z: number,
  y: number,
  top: number,
  r: number,
  detail: Detail = 0,
  corinthian = false,
) {
  if (detail) {
    cylindricalShaft(b, T.FLUTED_TRAVERTINE, x, z, y, top, r, r * 0.92, stone, 0, detail === 2 ? 4 : 6);
    return;
  }
  const foot = r * 1.12,
    cap = r * 1.45;
  faceBox(b, T.TRAVERTINE, x, y, z, 2.52 * r, foot, 2.52 * r);
  cylindricalShaft(b, T.FLUTED_TRAVERTINE, x, z, y + foot, top - cap, r, r * 0.92);
  if (corinthian) cylindricalShaft(b, T.TRAVERTINE, x, z, top - cap, top - cap * 0.44, r * 0.92, r * 1.34);
  faceBox(
    b,
    T.TRAVERTINE,
    x,
    corinthian ? top - cap * 0.44 : top - cap,
    z,
    2.58 * r,
    corinthian ? cap * 0.44 : cap,
    2.58 * r,
    Face.sides | Face.bottom,
  );
}

export { cylindricalColumn as classicalColumn };

export function corbelledChimney(b: MeshComposer, x: number, y: number, z: number, h: number, w = 0.48) {
  faceBox(b, T.ROMAN_BRICK, x, y, z, w, h, w, Face.sides);
  faceBox(b, T.TRAVERTINE, x, y + h, z, w + 0.14, 0.12, w + 0.14, Face.all);
  cylindricalShaft(b, T.TERRACOTTA, x, z, y + h + 0.12, y + h + 0.34, w * 0.35, w * 0.3);
  cylindricalShaft(b, T.TERRACOTTA, x, z, y + h + 0.34, y + h + 0.42, w * 0.38, w * 0.38, shade, Face.top);
}
