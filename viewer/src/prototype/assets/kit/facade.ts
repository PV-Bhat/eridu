import { MeshComposer, PALETTE, TEX_LAYER as T, type Point, type UV } from "../builder";
import {
  Face,
  addKneeBrace,
  beam,
  bronze,
  brine,
  cream,
  crimson,
  faceBox,
  frame,
  quad,
  rectUV,
  shade,
  stone,
  sun,
  wood,
  type Detail,
  type Frame,
  type Layer,
} from "./geometry";

export interface Plan {
  x: number;
  z: number;
  w: number;
  d: number;
}
export interface Facade {
  at: Frame;
  span: number;
  side: "south" | "east" | "north" | "river";
}

export function facades({ x, z, w, d }: Plan): Facade[] {
  return [
    { side: "south", at: frame(x, z + d / 2), span: w },
    { side: "east", at: frame(x + w / 2, z, Math.PI / 2), span: d },
    { side: "north", at: frame(x, z - d / 2, Math.PI), span: w },
    { side: "river", at: frame(x - w / 2, z, -Math.PI / 2), span: d },
  ];
}

export function cornerQuoins(b: MeshComposer, plan: Plan, y: number, top: number, width = 0.19) {
  for (const { at, span } of facades(plan)) {
    for (const sign of [-1, 1]) {
      const u = sign * (span / 2 - width);
      const start = sign > 0 ? 0 : 0.105,
        end = 0.105 - start;
      quad(b, T.TRAVERTINE, [at(u, y, start), at(u, y, end), at(u, top, end), at(u, top, start)], stone);
      const a = sign > 0 ? u : -span / 2 - 0.105,
        c = sign > 0 ? span / 2 + 0.105 : u;
      quad(
        b,
        T.TRAVERTINE,
        [at(a, y, 0.105), at(c, y, 0.105), at(c, top, 0.105), at(a, top, 0.105)],
        stone,
        undefined,
        [0.78, 0.78, 0.85, 0.85],
      );
    }
  }
}

/** An opening describes a cut in a wall, never a decal placed over a closed box. */
export interface Opening {
  u: number;
  y: number;
  w: number;
  h: number;
  door?: boolean;
  arch?: boolean;
  shutters?: boolean;
  hoist?: boolean;
}
export const recessedWindow = (u: number, y: number, w = 0.7, h = 1.2): Opening => ({ u, y, w, h });
export const shutteredWindow = (u: number, y: number, w = 0.7, h = 1.2): Opening => ({
  u,
  y,
  w,
  h,
  shutters: true,
});
export const archedWindow = (u: number, y: number, w = 0.7, h = 1.2): Opening => ({ u, y, w, h, arch: true });
export const recessedDoor = (u: number, y: number, w = 1.16, h = 2.3): Opening => ({ u, y, w, h, door: true });
export const archedPortal = (u: number, y: number, w = 1.16, h = 2.3): Opening => ({
  u,
  y,
  w,
  h,
  door: true,
  arch: true,
});
export const cargoDoor = (u: number, y: number, w = 1.44, h = 2.3): Opening => ({
  u,
  y,
  w,
  h,
  door: true,
  hoist: true,
});

export function wallAO(y: number, base: number, top: number, eaves: boolean) {
  if (y < 0.9 || y <= base + 0.001) return 0.78;
  if (y >= top - 0.001) return eaves ? 0.82 : 0.84;
  return 1;
}

function aperture(b: MeshComposer, at: Frame, o: Opening, layer: Layer, detail: Detail) {
  const { u, y, w, h, door, arch } = o,
    r = w / 2,
    left = u - r,
    right = u + r;
  const back = door ? -0.21 : -0.09,
    proud = detail ? 0 : 0.1,
    t = 0.09;
  const head = y + h,
    spring = arch && !detail ? head - r : head;
  // Pane UV is the shader's glass discriminator. Tag glass with WINDOW_GLASS so bricks never bleed into panes.
  const fill = door ? T.CEDAR_DOOR : T.WINDOW_GLASS;
  const color = door ? wood : PALETTE.windowGlass;
  const map = (x: number, v: number): UV => [(door ? 0 : 64) + (x - left) / w, (v - y) / h];
  quad(b, fill, [at(left, y, back), at(right, y, back), at(right, spring, back), at(left, spring, back)], color, [
    map(left, y),
    map(right, y),
    map(right, spring),
    map(left, spring),
  ]);
  if (!arch && !door && !detail) {
    // Miter the returns into one continuous bevel. A projecting lower edge throws a sill shadow.
    const inset = [at(left, y, back), at(right, y, back), at(right, head, back), at(left, head, back)];
    const rim = [at(left, y, 0.145), at(right, y, 0.145), at(right, head, proud), at(left, head, proud)];
    const outer = [
      at(left - t, y - t, 0),
      at(right + t, y - t, 0),
      at(right + t, head + t, 0),
      at(left - t, head + t, 0),
    ];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      quad(b, T.TRAVERTINE_TRIM, [outer[i]!, outer[j]!, rim[j]!, rim[i]!], stone);
      quad(b, T.TRAVERTINE_TRIM, [rim[i]!, rim[j]!, inset[j]!, inset[i]!], i === 0 ? stone : shade);
    }
    if (o.shutters)
      for (const sign of [-1, 1]) {
        const sw = w * 0.38;
        const sx = u + sign * (r + t + 0.04 + sw / 2);
        const lS = sx - sw / 2, rS = sx + sw / 2, dS = 0.076, topY = y + h;
        // Map each louvered shutter leaf cleanly 0..1 across its front elevation (T.SHUTTER_TIMBER = 27)
        quad(b, T.SHUTTER_TIMBER, [at(lS, y, dS), at(rS, y, dS), at(rS, topY, dS), at(lS, topY, dS)], wood, rectUV(0, 0, 1, 1), [0.92, 0.92, 1, 1]);
        quad(b, T.SHUTTER_TIMBER, [at(lS, y, 0), at(lS, y, dS), at(lS, topY, dS), at(lS, topY, 0)], shade, rectUV(0, 0, 0.12, 1), [0.92, 0.92, 1, 1]);
        quad(b, T.SHUTTER_TIMBER, [at(rS, y, dS), at(rS, y, 0), at(rS, topY, 0), at(rS, topY, dS)], shade, rectUV(0.88, 0, 1, 1), [0.92, 0.92, 1, 1]);
        quad(b, T.SHUTTER_TIMBER, [at(lS, topY, dS), at(rS, topY, dS), at(rS, topY, 0), at(lS, topY, 0)], wood, rectUV(0, 0.9, 1, 1));
        quad(b, T.SHUTTER_TIMBER, [at(lS, y, 0), at(rS, y, 0), at(rS, y, dS), at(lS, y, dS)], shade, rectUV(0, 0, 1, 0.1), [0.75, 0.75, 0.75, 0.75]);
      }
    return;
  }
  const reveal = (a: number, v: number, c: number, s: number) =>
    quad(b, T.TRAVERTINE_TRIM, [at(a, v, proud), at(a, v, back), at(c, s, back), at(c, s, proud)], shade);
  reveal(left, y, left, spring);
  reveal(right, spring, right, y);
  // Sill extends all the way to the pane. No second surface beneath it.
  const ledge = detail ? 0 : 0.165;
  if (!door)
    quad(b, T.TRAVERTINE_TRIM, [at(left, y, ledge), at(right, y, ledge), at(right, y, back), at(left, y, back)], stone);
  if (!detail) {
    for (const sign of [-1, 1]) {
      const x = u + sign * (r + t / 2);
      faceBox(
        b,
        T.TRAVERTINE_TRIM,
        x,
        y,
        proud / 2,
        t,
        spring - y,
        proud,
        Face.front | (sign > 0 ? Face.right : Face.left),
        stone,
        at,
      );
    }
    const l = left - t,
      k = right + t;
    if (!door) {
      faceBox(
        b,
        T.TRAVERTINE_TRIM,
        u,
        y - 0.08,
        ledge / 2,
        w + 2 * t,
        0.08,
        ledge,
        (Face.sides ^ Face.back) | Face.bottom,
        stone,
        at,
      );
      for (const a of [l, right])
        quad(b, T.TRAVERTINE_TRIM, [at(a, y, ledge), at(a + t, y, ledge), at(a + t, y, 0), at(a, y, 0)], stone);
    }
    if (door) {
      faceBox(
        b,
        T.TIMBER,
        u,
        y,
        back + 0.023,
        0.055,
        spring - y,
        0.046,
        Face.front | Face.left | Face.right,
        wood,
        at,
      );
      for (const v of [0.22, 0.79])
        faceBox(
          b,
          T.VERDIGRIS,
          u,
          y + (spring - y) * v,
          back + 0.077,
          w * 0.91,
          0.065,
          0.064,
          Face.front | Face.top | Face.bottom,
          brine,
          at,
        );
    }
    if (o.hoist) {
      beam(b, at(u, head + 0.185, 0), at(u, head + 0.185, 0.69), 0.115, T.TIMBER, wood, true);
      addKneeBrace(b, at, u, head + 0.138, 0.29, 0.047);
      beam(b, at(u, head + 0.18, 0.61), at(u, head - 0.19, 0.61), 0.022, T.LINEN_AWNING, shade);
      faceBox(b, T.VERDIGRIS, u, head - 0.27, 0.61, 0.09, 0.13, 0.09, Face.all, bronze, at);
    }
  }
  if (!arch || detail) {
    reveal(left, head, right, head);
    if (!detail)
      faceBox(
        b,
        T.TRAVERTINE_TRIM,
        u,
        head,
        proud / 2,
        w + 2 * t,
        t,
        proud,
        Face.front | Face.right | Face.left | Face.top,
        stone,
        at,
      );
    return;
  }
  const n = door ? 6 : 5;
  const arc = (i: number, radius: number): [number, number] => [
    u - radius * Math.cos((i * Math.PI) / n),
    spring + radius * Math.sin((i * Math.PI) / n),
  ];
  for (let i = 0; i < n; i++) {
    const [a, v] = arc(i, r),
      [c, s] = arc(i + 1, r),
      [l, p] = arc(i, r + t),
      [k, q] = arc(i + 1, r + t);
    reveal(a, v, c, s);
    // Vertical strips fill the arched leaf and spandrel without crossing the reveal.
    const bottomA = at(a, spring, back),
      bottomC = at(c, spring, back);
    if (i === 0)
      b.face(color, bottomA, bottomC, at(c, s, back), undefined, fill, {
        uv: [map(a, spring), map(c, spring), map(c, s)],
      });
    else if (i === n - 1)
      b.face(color, bottomA, bottomC, at(a, v, back), undefined, fill, {
        uv: [map(a, spring), map(c, spring), map(a, v)],
      });
    else
      quad(b, fill, [bottomA, bottomC, at(c, s, back), at(a, v, back)], color, [
        map(a, spring),
        map(c, spring),
        map(c, s),
        map(a, v),
      ]);
    quad(
      b,
      T.TRAVERTINE_TRIM,
      [at(a, v, proud), at(c, s, proud), at(k, q, proud), at(l, p, proud)],
      i % 2 ? stone : 0xede7da,
    );
    quad(b, T.TRAVERTINE_TRIM, [at(l, p, proud), at(k, q, proud), at(k, q, 0), at(l, p, 0)], stone);
    const line = head + t + 0.035;
    quad(b, layer, [at(l, p, 0), at(k, q, 0), at(k, line, 0), at(l, line, 0)]);
  }
}

/** One storey. Split only at actual openings and structural edges. */
export function wall(
  b: MeshComposer,
  { at, span }: Facade,
  layer: Layer,
  base: number,
  top: number,
  bays: Opening[],
  detail: Detail = 0,
  eaves = true,
) {
  const fill = (l: number, r: number, y: number, h: number) => {
    if (r - l < 0.0001 || h - y < 0.0001) return;
    const a = wallAO(y, base, top, eaves),
      c = wallAO(h, base, top, eaves);
    quad(b, layer, [at(l, y, 0), at(r, y, 0), at(r, h, 0), at(l, h, 0)], sun, undefined, [a, a, c, c]);
  };
  let cursor = -span / 2;
  for (const o of detail === 2 ? [] : bays) {
    const arch = o.arch && !detail;
    const l = o.u - o.w / 2,
      r = o.u + o.w / 2,
      head = o.y + o.h;
    const extra = arch ? 0.09 : 0;
    fill(cursor, l - extra, base, top);
    if (arch) {
      fill(l - extra, l, base, head - o.w / 2);
      fill(r, r + extra, base, head - o.w / 2);
    }
    fill(l, r, base, o.y);
    fill(l - extra, r + extra, arch ? head + 0.125 : head, top);
    aperture(b, at, o, layer, detail);
    cursor = r + extra;
  }
  fill(cursor, span / 2, base, top);
}

/** Through arch. Pair the opposite spandrels with a continuous stone soffit. */
export function addRomanArch(
  b: MeshComposer,
  at: Frame,
  u: number,
  spring: number,
  top: number,
  span: number,
  depth: number,
  n = 8,
) {
  const r = span / 2;
  for (let i = 0; i < n; i++) {
    const a = u - r * Math.cos((i * Math.PI) / n),
      c = u - r * Math.cos(((i + 1) * Math.PI) / n);
    const p = spring + r * Math.sin((i * Math.PI) / n),
      q = spring + r * Math.sin(((i + 1) * Math.PI) / n);
    const f = depth / 2;
    quad(b, T.TRAVERTINE, [at(a, p, f), at(c, q, f), at(c, top, f), at(a, top, f)], i % 2 ? stone : 0xede7da);
    quad(b, T.TRAVERTINE, [at(c, q, -f), at(a, p, -f), at(a, top, -f), at(c, top, -f)], stone);
    quad(b, T.TRAVERTINE, [at(a, p, f), at(a, p, -f), at(c, q, -f), at(c, q, f)], shade);
  }
}

export function romanArcade(
  b: MeshComposer,
  at: Frame,
  width: number,
  y: number,
  top: number,
  bays: number,
  depth = 0.26,
  detail: Detail = 0,
) {
  const pitch = (width - depth) / bays,
    clear = pitch - depth,
    spring = top - clear / 2 - 0.125;
  for (let i = 0; i <= bays; i++) {
    const u = pitch * (i - bays / 2);
    faceBox(b, T.TRAVERTINE, u, y, 0, depth, spring - y, depth, Face.sides, stone, at);
    faceBox(
      b,
      T.TRAVERTINE,
      u,
      spring,
      0,
      depth,
      top - spring,
      depth,
      Face.front | Face.back | (i === 0 ? Face.left : i === bays ? Face.right : 0),
      stone,
      at,
    );
    if (!detail) {
      faceBox(b, T.TRAVERTINE, u, y, 0, depth + 0.13, 0.19, depth + 0.13, Face.standing, shade, at);
      faceBox(b, T.TRAVERTINE, u, spring - 0.105, 0, depth + 0.094, 0.105, depth + 0.094, Face.all, stone, at);
    }
    if (i < bays) addRomanArch(b, at, u + pitch / 2, spring, top, clear, depth, detail ? 4 : 6);
  }
}

export function stoneStair(
  b: MeshComposer,
  at: Frame,
  y: number,
  rise: number,
  width: number,
  steps = 3,
  run = 0.72,
) {
  for (let i = 0; i < steps; i++) {
    const d = run / steps;
    faceBox(
      b,
      T.TRAVERTINE,
      0,
      y,
      run + 0.115 - (i + 0.5) * d,
      width,
      (rise * (i + 1)) / steps,
      d,
      Face.standing ^ Face.back,
      stone,
      at,
    );
  }
}

export function stripedAwning(b: MeshComposer, at: Frame, u: number, y: number, w: number, d = 0.65, dye = crimson) {
  const fall = d * 0.48;
  const point = (x: number, t: number) => at(x, y - fall * t - 0.045 * Math.sin(t * Math.PI), d * t);
  // Sample the undyed band of the linen map so the woven red does not tint the cream or ochre.
  const strips = 2 * Math.round(w / 0.72) + 1;
  for (let i = 0; i < strips; i++) {
    const left = u + w * (i / strips - 0.5), right = left + w / strips;
    const color = i % 2 ? cream : dye;
    for (const dir of [-1, 1]) {
      const l = dir > 0 ? left : right, r = dir > 0 ? right : left;
      for (const t of [0, 0.5])
        quad(b, T.LINEN_AWNING, [point(l, t + 0.5), point(r, t + 0.5), point(r, t), point(l, t)],
          color, rectUV(0.215, t + 0.5, 0.283, t));
    }
    quad(b, T.LINEN_AWNING,
      [at(left, y - fall - 0.12, d), at(right, y - fall - 0.12, d), point(right, 1), point(left, 1)],
      color, rectUV(0.215, 1.15, 0.283, 1));
  }
  for (const x of [u - w / 2 + 0.05, u + w / 2 - 0.05])
    beam(b, at(x, y - fall - 0.36, 0), at(x, y - fall - 0.02, d), 0.052);
}
