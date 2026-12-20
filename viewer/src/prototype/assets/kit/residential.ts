import type { BufferGeometry } from "three";
import { MeshComposer, PALETTE, TEX_LAYER as T, type AuthoredLod, type Point } from "../builder";
import type { AssetBundle } from "../types";
import {
  Face,
  beam,
  bronze,
  cream,
  crimson,
  cylindricalShaft,
  faceBox,
  frame,
  oak,
  ochre,
  quad,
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
import {
  archedPortal,
  facades,
  recessedDoor,
  recessedWindow,
  romanArcade,
  stripedAwning,
  wall,
  type Facade,
  type Plan,
} from "./facade";
import { ribbedDome } from "./roofs";
import { amphora, hoopedBarrel } from "./wharf";

export type ResidenceStyle = 0 | 1 | 2;
export const districts = [
  { wall: T.CREAM_STUCCO, tile: T.TERRACOTTA, shutter: 0x426644, stripe: crimson, clay: 0xdb8d64 },
  { wall: T.OCHRE_STUCCO, tile: T.TERRACOTTA_OCHRE, shutter: 0x305475, stripe: ochre, clay: 0xe6a078 },
  { wall: T.ROMAN_BRICK, tile: T.TERRACOTTA_CRIMSON, shutter: oak, stripe: crimson, clay: 0xd88862 },
] as const;

// Shared facade helpers supply neutral stone/sun finishes. Tint those at emission
// so all three mesh resolutions use one palette without recolouring glass or water.
const travertine = 0xf4ead8;
const finishes: Partial<Record<Layer, number>> = {
  [T.CREAM_STUCCO]: 0xf6ecd8,
  [T.OCHRE_STUCCO]: 0xf4e4c4,
  [T.ROMAN_BRICK]: 0xe9aa87,
  [T.HALF_TIMBER]: 0xf2dfbf,
  [T.TRAVERTINE]: travertine,
  [T.TRAVERTINE_TRIM]: travertine,
  [T.FLUTED_TRAVERTINE]: travertine,
  [T.TERRACOTTA_OCHRE]: districts[1].clay,
};

interface LeafVertex {
  p: Point;
  n: Point;
  ao: number;
}

class ResidentialBody extends MeshComposer {
  private readonly leafNormals: Point[] = [];

  override face(...args: Parameters<MeshComposer["face"]>) {
    const [tint, a, b, , , layer, finish] = args;
    // Set B keeps the 25-layer atlas. The shader selects glass by pane UV
    // (64..65) independently of the underlying smooth window surround.
    if (tint === PALETTE.windowGlass) args[5] = T.TRAVERTINE_TRIM;
    if (tint === shade && layer === T.TRAVERTINE_TRIM) {
      // Recessed jambs share the stone hue, darkened inside the reveal.
      args[0] = travertine;
      args[6] = { ...finish, ao: [0.76, 0.76, 0.76, 0.76] };
    } else if (tint === sun || tint === stone || tint === 0xede7da) {
      args[0] = finishes[layer as Layer] ?? tint;
      if (finish?.ao?.[0] === 0.78 || (a[1] === 0 && b[1] === 0 && finish?.ao?.[0] === 0.92))
        args[6] = { ...finish, ao: [0.76, 0.76, ...finish.ao.slice(2)] };
    }
    return super.face(...args);
  }

  leafFace(tint: number, a: LeafVertex, b: LeafVertex, c: LeafVertex) {
    this.face(tint, a.p, b.p, c.p, undefined, T.FOLIAGE, { ao: [a.ao, b.ao, c.ao] });
    this.leafNormals.push(a.n, b.n, c.n);
  }

  // Two staggered shoulders with shallow rounded caps. Analytic normals cross
  // the UV seam and tilt toward the sun even on the drooping lower leaves.
  lobe(x: number, y: number, z: number, rx: number, ry: number, rz: number, tint: number) {
    const vertex = (i: number, v: number, radius: number, ny: number) => {
      const a = i * tau / 6 + x + z;
      const dx = Math.sin(a), dz = Math.cos(a);
      const r = radius * (1 + 0.07 * Math.cos(3 * a + y));
      const horizontal = Math.sqrt(1 - ny * ny);
      return {
        p: [x + rx * r * dx, y + ry * v, z + rz * r * dz] as Point,
        n: [dx * horizontal, ny, dz * horizontal] as Point,
        ao: 0.86 + 0.14 * v,
      };
    };
    const foot = vertex(0, -1, 0, -1), crown = vertex(0, 1, 0, 1);
    const lower = Array.from({ length: 6 }, (_, i) => vertex(i, -0.42, 0.97, -0.22));
    const upper = Array.from({ length: 6 }, (_, i) =>
      ry > rx ? vertex(i + 0.5, 0.73, 0.626, 0.58) : vertex(i + 0.5, 0.63, 0.78, 0.74),
    );
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6;
      this.leafFace(tint, foot, lower[j]!, lower[i]!);
      this.leafFace(tint, lower[i]!, lower[j]!, upper[i]!);
      this.leafFace(tint, upper[i]!, lower[j]!, upper[j]!);
      this.leafFace(tint, upper[i]!, upper[j]!, crown);
    }
  }

  override build() {
    const geometry = super.build();
    if (this.leafNormals.length) {
      const layer = geometry.getAttribute("aTexLayer"), normals = geometry.getAttribute("normal");
      for (let i = 0, j = 0; i < layer.count; i++)
        if (layer.getX(i) === T.FOLIAGE) normals.setXYZ(i, ...this.leafNormals[j++]!);
    }
    return geometry;
  }
}

export interface Site {
  body: ResidentialBody;
  roof: MeshComposer;
  style: ResidenceStyle;
  detail: Detail;
}
export interface ResidentialBundle extends AssetBundle {
  lod1: AuthoredLod;
  lod2: AuthoredLod;
}

export function residentialBundle(
  id: string,
  bounds: AssetBundle["bounds"],
  style: ResidenceStyle,
  draw: (site: Site) => BufferGeometry | void,
): ResidentialBundle {
  const build = (detail: Detail) => {
    const body = new ResidentialBody(),
      roof = new MeshComposer();
    const indexedRoof = draw({ body, roof, style, detail });
    return { body: body.build(), roof: indexedRoof ?? roof.build() };
  };
  const near = build(0),
    lod1 = build(1),
    lod2 = build(2);
  // Registries release the two main surfaces. Keep the two distance meshes on that lifecycle.
  near.body.addEventListener("dispose", () => {
    lod1.body.dispose();
    lod1.roof.dispose();
    lod2.body.dispose();
    lod2.roof.dispose();
  });
  return { id, bounds, ...near, lod1, lod2 };
}

export const offsetFrame =
  (at: Frame, x: number, z: number): Frame =>
  (u, y, out) =>
    at(u + x, y, out + z);

export function slab(b: MeshComposer, p: Plan, y: number, h: number, over = 0, layer: Layer = T.TRAVERTINE) {
  faceBox(b, layer, p.x, y, p.z, p.w + 2 * over, h, p.d + 2 * over, Face.standing);
}

// Retain the near mesh's world-scaled masonry UVs on each survey bay.
export function distantWall(
  b: MeshComposer,
  { at, span }: Facade,
  layer: Layer,
  y: number,
  top: number,
) {
  const n = top - y > 1.6 ? Math.ceil(span / 2) : 1;
  for (let i = 0; i < n; i++) {
    const l = span * (i / n - 0.5),
      r = l + span / n;
    quad(
      b,
      layer,
      [at(l, y, 0), at(r, y, 0), at(r, top, 0), at(l, top, 0)],
      sun,
      undefined,
      [0.76, 0.76, 0.82, 0.82],
    );
  }
}

function shutters(
  b: MeshComposer,
  at: Frame,
  u: number,
  y: number,
  w: number,
  h: number,
  style: ResidenceStyle,
  louvers: boolean,
) {
  for (const sign of [-1, 1]) {
    const blade = (t: number, v: number, out = 0) =>
      at(u + sign * (w * 0.5 + 0.086 + w * 0.38 * t), y + h * v, 0.077 + (0.096 + 0.025 * style) * t + out);
    const l = sign < 0 ? 1 : 0,
      r = 1 - l;
    const color = districts[style].shutter;
    quad(b, T.CEDAR_DOOR, [blade(l, 0), blade(r, 0), blade(r, 1), blade(l, 1)], color, rectUV(0, 0, 0.36, 1));
    if (louvers) {
      for (const v of [0.18, 0.43, 0.68])
        quad(
          b,
          T.TIMBER,
          [blade(l, v, 0.036), blade(r, v, 0.036), blade(r, v + 0.12), blade(l, v + 0.12)],
          color,
          rectUV(0, 0, 0.16, 0.04),
          [0.69, 0.69, 1, 1],
        );
    }
  }
}

const leaf = [0x5a7c42, 0x6d924e, 0x466634] as const;

export function flowerBox(b: ResidentialBody, at: Frame, u: number, y: number, w: number) {
  faceBox(b, T.ROMAN_BRICK, u, y - 0.195, 0.19, w, 0.14, 0.23, Face.all ^ Face.back, 0xc9794a, at);
  for (const t of [-1, 1]) {
    const [x, , z] = at(u + t * w * 0.202, y, 0.213);
    b.lobe(x, y + t * 0.012, z, w * 0.303, 0.122, 0.142, leaf[t > 0 ? 0 : 1]);
  }
  const [x, , z] = at(u - w * 0.124, y, 0.282);
  b.lobe(x, y + 0.128, z, 0.099, 0.071, 0.085, 0xb86462);
}

export function ivy(b: ResidentialBody, at: Frame, u: number, y: number, h: number, bloom = false) {
  // A continuous scalloped half-round vine. Its open back beds into the wall.
  const n = Math.max(4, Math.ceil(h / 0.33));
  const origin = at(0, 0, 0);
  let prev: LeafVertex[] = [];
  for (let i = 0; i <= n; i++) {
    const end = i === 0 || i === n;
    const r = (0.214 - 0.055 * i / n) * (end ? 0.51 : i % 2 ? 1.18 : 0.8);
    const v = y + (i * h) / n, center = u + 0.082 * Math.sin(i * 1.37);
    const ny = i === 0 ? -0.75 : i === n ? 0.91 : i % 2 ? 0.18 : 0.49;
    const k = Math.sqrt(1 - ny * ny);
    const row = Array.from({ length: 5 }, (_, j): LeafVertex => {
      const a = (j - 2) * Math.PI / 4, dx = Math.sin(a), dz = Math.cos(a);
      const normal = at(dx * k, ny, dz * k);
      return {
        p: at(center + r * dx, v + (end ? 0 : 0.055 * Math.sin(j + i)), (end ? 0.03 : r) * dz - 0.012),
        n: [normal[0] - origin[0], ny, normal[2] - origin[2]],
        ao: 0.77 + 0.21 * dz,
      };
    });
    if (i) {
      const tint = leaf[Math.floor(i / 2) % 3]!;
      for (let j = 0; j < 4; j++) {
        b.leafFace(tint, prev[j]!, prev[j + 1]!, row[j + 1]!);
        b.leafFace(tint, prev[j]!, row[j + 1]!, row[j]!);
      }
    }
    if (bloom && i === n - 2) {
      const [x, , z] = at(center, v, r);
      b.lobe(x, v, z, 0.117, 0.092, 0.115, 0xb05d68);
    }
    prev = row;
  }
}

export function cypress(b: ResidentialBody, x: number, z: number, y: number, h: number) {
  cylindricalShaft(b, T.TERRACOTTA, x, z, y, y + 0.22, 0.125, 0.17, districts[0].clay, 0, 6);
  const reach = h - 0.21, root = y + 0.21;
  b.lobe(x, root + 0.274 * reach, z, 0.217, reach * 0.315, 0.197, leaf[2]);
  b.lobe(x + 0.029, root + 0.57 * reach, z, 0.183, reach * 0.286, 0.174, 0x50703c);
  b.lobe(x - 0.009, root + 0.806 * reach, z, 0.129, reach * 0.194, 0.124, leaf[0]);
}

interface RangeOptions {
  bays?: number;
  returns?: number;
  street?: boolean;
  ornate?: boolean;
  simpleDoor?: boolean;
  compact?: boolean;
  pilasters?: boolean;
  // Suppress a blind party wall or continue above its adjoining roof.
  party?: Partial<Record<Facade["side"], number>>;
  upper?: boolean;
  pediments?: boolean;
  firstFloor?: number;
  court?: number;
  innerBack?: number;
  economical?: boolean;
  streetReturn?: Facade["side"];
}

export function range(s: Site, p: Plan, y: number, top: number, floors: number, opt: RangeOptions = {}) {
  const { body: b, style, detail } = s,
    palette = districts[style];
  const base = y + 0.17,
    first = opt.firstFloor ?? (top - base) / floors;
  const level = (i: number) =>
    i === 0 ? base : base + first + ((top - base - first) * (i - 1)) / Math.max(1, floors - 1);
  const masonry = (f: number) => {
    if (style !== 2 || (!opt.upper && f === 0)) return palette.wall;
    return opt.economical || floors >= 4 ? T.OCHRE_STUCCO : T.HALF_TIMBER;
  };
  if (detail === 2 && opt.street && !opt.compact) {
    faceBox(b, T.TRAVERTINE, p.x, y, p.z, p.w, 0.17, p.d + 0.15, Face.front | Face.back);
  }
  if (detail !== 2) {
    const strip = (over: number) => {
      const west = opt.party?.river ? over : 0,
        east = opt.party?.east ? over : 0;
      const front = opt.party?.south || opt.court ? over : 0,
        rear = opt.party?.north || opt.innerBack ? over : 0;
      return {
        x: p.x + (west - east) / 2,
        z: p.z + (rear - front) / 2,
        w: p.w - west - east,
        d: p.d - front - rear,
      };
    };
    const band = (v: number, h: number, over: number, layer: Layer = T.TRAVERTINE) => {
      const plan = strip(over);
      const mask =
        Face.standing ^
        (opt.court || opt.party?.south ? Face.front : 0) ^
        (opt.party?.east ? Face.right : 0) ^
        (opt.party?.river ? Face.left : 0) ^
        (opt.innerBack ? Face.back : 0);
      faceBox(b, layer, plan.x, v, plan.z, plan.w + 2 * over, h, plan.d + 2 * over, mask);
      const extent = opt.court ?? opt.innerBack ?? (opt.party?.south && v > opt.party.south ? p.w : 0);
      if (extent) {
        const at = opt.innerBack ? frame(p.x, p.z - p.d / 2, Math.PI) : frame(p.x, p.z + p.d / 2);
        faceBox(b, layer, 0, v, over / 2, extent - 2 * over, h, over, Face.front | Face.top, stone, at);
      }
    };
    band(y, 0.17, 0.075);
    for (let f = 1; f <= floors; f++) {
      if (detail === 1 && f !== floors) continue;
      const cap = f === floors;
      const over = cap ? 0.101 : 0.048;
      band(
        level(f) - (cap ? 0.126 : 0.084),
        cap ? 0.126 : 0.084,
        over,
        cap && floors >= 4 ? T.LAPIS_FRIEZE : T.TRAVERTINE_TRIM,
      );
    }
  }
  for (const outer of facades(p)) {
    const side =
      opt.court && outer.side === "south"
        ? { ...outer, span: opt.court }
        : opt.innerBack && outer.side === "north"
          ? { ...outer, span: opt.innerBack }
          : outer;
    const { at, span } = side;
    const start = opt.party?.[side.side] ?? y;
    if (start >= top - 0.01) continue;
    const front = side.side === "south",
      rear = side.side === "north";
    const count =
      (front && opt.court) || (rear && opt.innerBack)
        ? Math.ceil(span / 2.46)
        : ((front || rear ? opt.bays : opt.returns) ?? Math.max(1, Math.round(span / 1.94)));
    if (
      detail === 2 ||
      (detail &&
        opt.compact &&
        side.side !== opt.streetReturn &&
        (opt.economical ||
          floors === 1 ||
          (side.side === "river" && !opt.innerBack) ||
          (floors >= 4 && rear && !opt.court && !opt.innerBack)))
    ) {
      let bottom = detail === 2 ? start : Math.max(base, start);
      for (let f = 0; f < floors; f++) {
        if (f + 1 < floors && masonry(f) === masonry(f + 1)) continue;
        const end = level(f + 1);
        if (end > bottom) {
          distantWall(b, side, masonry(f), bottom, end);
          bottom = end;
        }
      }
      continue;
    }
    const pitch = (span - 0.29) / count;
    if (
      !detail &&
      !((front && opt.court) || (rear && opt.innerBack)) &&
      !(opt.economical && (front || rear))
    ) {
      for (const sign of [-1, 1]) {
        const u = sign * (span / 2 - 0.107);
        faceBox(
          b,
          opt.pilasters ? T.FLUTED_TRAVERTINE : T.TRAVERTINE,
          u,
          Math.max(start, base),
          0.046,
          0.212,
          top - Math.max(start, base) - 0.126,
          0.092,
          Face.front | (sign > 0 ? Face.left : Face.right),
          stone,
          at,
        );
      }
    }
    for (let f = 0; f < floors; f++) {
      const lo = Math.max(level(f), start),
        hi = level(f + 1);
      if (hi - lo < 0.01) continue;
      const mat = masonry(f);
      if (hi - lo < 0.83) {
        quad(
          b,
          mat,
          [at(-span / 2, lo, 0), at(span / 2, lo, 0), at(span / 2, hi, 0), at(-span / 2, hi, 0)],
          stone,
        );
        continue;
      }
      const openings = Array.from({ length: count }, (_, i) => {
        const u = pitch * (i - (count - 1) / 2);
        const door = opt.street && !f && (front || rear) && i === Math.floor((count - 1) / 2);
        if (door) {
          const portal = front && opt.ornate && !opt.simpleDoor && hi - lo > 1.45 ? archedPortal : recessedDoor;
          return portal(u, lo, Math.min(1.05, pitch * 0.63), Math.min(2.28, (hi - lo) * 0.79));
        }
        const w = Math.min(0.79, pitch * (style === 1 ? 0.391 : 0.36)),
          h = Math.min(1.32, (hi - lo) * 0.48);
        return recessedWindow(u, lo + (hi - lo) * 0.27, w, h);
      });
      const rich = !detail && !opt.compact;
      wall(b, side, mat, lo, hi, openings, rich ? 0 : 1);
      if (detail) continue;
      for (const o of openings) {
        if (o.door) continue;
        shutters(b, at, o.u, o.y, o.w, o.h, style, !!opt.ornate && front && (floors <= 2 || f === 1));
        if (opt.ornate && f === 1 && (front || rear) && Math.abs(o.u) > 0.3 && !opt.pediments)
          flowerBox(b, at, o.u, o.y, o.w + 0.09);
        if (opt.pediments && f === 1) {
          const v = o.y + o.h + 0.108;
          b.face(
            stone,
            at(o.u - 0.51, v, 0.114),
            at(o.u + 0.51, v, 0.114),
            at(o.u, v + 0.205, 0.114),
            undefined,
            T.TRAVERTINE,
          );
        }
      }
    }
  }
}

export interface BarrelSlope {
  at: Frame;
  halfSpan: number;
  run: number;
  low: number;
  crest: number;
  ribs: number;
  style: ResidenceStyle;
}

interface RoofOptions {
  attic?: boolean;
  abutsRear?: boolean;
  abutsFront?: boolean;
  cross?: boolean;
  hip?: boolean;
  over?: number;
  compact?: boolean;
  narrow?: boolean;
  barrel?: (slope: BarrelSlope) => void;
  fascia?: boolean;
  crimson?: boolean;
}

function atticVent(b: MeshComposer, at: Frame, layer: Layer, run: number, y: number, top: number, detail: Detail) {
  const rise = top - y, sill = y + rise * 0.21, head = y + rise * 0.63;
  const r = Math.min(0.265, run * 0.211);
  const side = (v: number) => run * (top - v) / rise;
  const a = side(sill), c = side(head);
  const panel = (l: number, right: number, lo: number, hi: number, l2 = l, r2 = right) =>
    quad(b, layer, [at(l, lo, 0), at(right, lo, 0), at(r2, hi, 0), at(l2, hi, 0)], sun);
  panel(-run, run, y, sill, -a, a);
  panel(-a, -r, sill, head, -c, -r);
  panel(r, a, sill, head, r, c);
  b.face(sun, at(-c, head, 0), at(c, head, 0), at(0, top, 0), undefined, layer);
  faceBox(b, T.TRAVERTINE_TRIM, 0, y, 0.052, run * 1.83, 0.079, 0.104, Face.front | Face.top, stone, at);
  // Return the cut edges to a dark liner behind the angled blades.
  const corners = [[-r, sill], [r, sill], [r, head], [-r, head]] as const;
  const rim = (p: number, q: number) => at(p + Math.sign(p) * 0.054, q + (q === head ? 0.052 : -0.052), 0);
  const lip = detail ? 0 : 0.064;
  for (let i = 0; i < 4; i++) {
    const [u, v] = corners[i]!, [x, h] = corners[(i + 1) % 4]!;
    if (!detail)
      quad(b, T.TRAVERTINE_TRIM, [rim(u, v), rim(x, h), at(x, h, lip), at(u, v, lip)], stone);
    quad(b, T.TRAVERTINE, [at(u, v, lip), at(x, h, lip), at(x, h, -0.136), at(u, v, -0.136)], shade);
  }
  quad(b, T.TIMBER, [at(-r, sill, -0.136), at(r, sill, -0.136), at(r, head, -0.136), at(-r, head, -0.136)], 0x39251a);
  if (detail) return;
  for (const i of [0, 1, 2]) {
    const v = sill + (head - sill) * (i + 0.21) / 3, h = v + (head - sill) * 0.19;
    quad(b, T.CEDAR_DOOR, [at(-r, v, -0.018), at(r, v, -0.018), at(r, h, -0.09), at(-r, h, -0.09)], oak);
  }
}

/** Fold the actual eave silhouette at each imbrex. The ridge, gable rakes and soffit
 * stay on the untinted body so district colour affects only fired clay. */
export function roofRange(s: Site, plan: Plan, eave: number, peak: number, opts: RoofOptions = {}) {
  const { body: b, roof, style, detail } = s,
    { x, z } = plan;
  const palette = districts[opts.crimson ? 2 : style];
  const half = (opts.cross ? plan.d : plan.w) / 2,
    run = (opts.cross ? plan.w : plan.d) / 2;
  const yaw = opts.cross ? Math.PI / 2 : 0,
    over = opts.over ?? 0.218;
  const len = half + over,
    fall = run + over,
    crest = peak - (detail === 2 ? 0 : 0.086);
  const hip = opts.hip ? Math.min(fall * 0.71, len * 0.6) : 0;
  const low = eave - ((crest - eave) * over) / run;
  const axis = frame(x, z, yaw);
  for (const sign of [-1, 1]) {
    const at = frame(x, z, yaw + (sign < 0 ? Math.PI : 0));
    const a = at(-len, low, fall),
      c = at(len, low, fall);
    const columns = 2 * Math.max(3, Math.round((2 * len) / (opts.narrow ? 0.433 : opts.compact ? 0.39 : 0.296)));
    const n = detail ? 1 : columns;
    if (!detail && opts.barrel) {
      opts.barrel({ at, halfSpan: len, run: fall, low, crest, ribs: n / 2, style });
    } else
      for (let i = 0; i < n; i++) {
        const point = (k: number, t: number) => {
          const lift = detail ? 0 : (k % 2) * 0.044;
          return at(((2 * k) / n - 1) * (len - hip * t), low + t * (crest - low) + lift, fall * (1 - t));
        };
        const l = point(i, 0),
          r = point(i + 1, 0);
        const u = (i - 0.5) * 0.0625,
          v = u + (detail ? columns : 1) * 0.0625;
        quad(
          roof,
          palette.tile,
          [l, r, point(i + 1, 1), point(i, 1)],
          palette.clay,
          rectUV(u, fall * 0.5, v, 0),
          [0.9, 0.9, 1, 1],
        );
        if (!detail && opts.fascia && i % 2 === 0) {
          roof.face(palette.clay, l, point(i + 2, 0), r, undefined, palette.tile, { ao: [0.76, 0.76, 0.89] });
        } else if (!detail && !opts.fascia)
          quad(
            roof,
            palette.tile,
            [
              at(((2 * i) / n - 1) * len, low - 0.088, fall),
              at(((2 * (i + 1)) / n - 1) * len, low - 0.088, fall),
              r,
              l,
            ],
            palette.clay,
            rectUV(u, 0.05, v, 0),
            [0.76, 0.76, 0.93, 0.93],
          );
      }
    if (!detail && (opts.fascia || opts.barrel))
      quad(
        b,
        T.TIMBER,
        [at(-len, low - 0.088, fall), at(len, low - 0.088, fall), c, a],
        0x6c4324,
        undefined,
        [0.76, 0.76, 0.82, 0.82],
      );
    const tip = at(len - hip, crest, 0);
    if (hip) {
      if (!detail) b.face(oak, at(len, low, -fall), c, tip, undefined, T.TIMBER, { ao: [0.76, 0.76, 0.76] });
      roof.face(palette.clay, c, at(len, low, -fall), tip, undefined, palette.tile, {
        uv: [
          [0, fall * 0.5],
          [fall * 0.84, fall * 0.5],
          [fall * 0.42, 0],
        ],
      });
      if (!detail)
        for (const dir of [-1, 1]) beam(b, at(len, low, dir * fall), tip, 0.095, T.TRAVERTINE, stone);
    } else if (!(sign > 0 ? opts.abutsRear : opts.abutsFront)) {
      const gable = style === 2 ? T.HALF_TIMBER : districts[style].wall;
      if (opts.attic && detail !== 2)
        atticVent(b, (u, y, out) => at(half + out, y, -u), gable, run, eave, crest, detail);
      else
        b.face(stone, at(half, eave, run), at(half, eave, -run), at(half, crest, 0), undefined, gable, {
          ao: [0.82, 0.82, 1],
        });
      if (!detail)
        for (const dir of [-1, 1])
          beam(
            b,
            at(len, low, dir * fall),
            at(len, crest - (0.065 * (crest - low)) / fall, dir * 0.065),
            0.112,
            T.TRAVERTINE_TRIM,
            stone,
            false,
            0.136,
          );
    }
    if (detail === 2) continue;
    quad(
      b,
      T.TIMBER,
      [at(-half, eave, run), at(half, eave, run), c, a],
      oak,
      undefined,
      [0.76, 0.76, 0.76, 0.76],
    );
    if (detail) continue;
    const tails = Math.max(2, Math.round((half * 2) / (opts.compact ? 0.94 : 0.65)));
    for (let i = 0; i < tails; i++) {
      const u = half * ((2 * (i + 0.5)) / tails - 1);
      faceBox(
        b,
        T.TIMBER,
        u,
        low - 0.16,
        run + over * 0.45,
        0.09,
        0.121,
        over * 0.9,
        Face.front | Face.bottom,
        wood,
        at,
      );
    }
  }
  if (detail !== 2)
    beam(
      b,
      axis(-len + hip, crest + 0.02, 0),
      axis(len - hip, crest + 0.02, 0),
      0.142,
      T.TRAVERTINE_TRIM,
      stone,
      !(opts.abutsRear && opts.abutsFront),
      0.132,
    );
}

export function terrace(b: MeshComposer, p: Plan, y: number, detail: Detail) {
  if (detail) {
    faceBox(b, T.COURTYARD, p.x, y, p.z, p.w, 0.086, p.d, Face.top);
    return;
  }
  slab(b, p, y, 0.086, 0.04, T.COURTYARD);
  for (const { at, span, side } of facades(p)) {
    const w = span - (side === "south" || side === "north" ? 0 : 0.234);
    faceBox(
      b,
      T.TRAVERTINE,
      0,
      y + 0.086,
      -0.0585,
      w,
      0.338,
      0.117,
      Face.front | Face.back | Face.top,
      stone,
      at,
    );
  }
}

export function arbor(
  b: ResidentialBody,
  x: number,
  z: number,
  y: number,
  w: number,
  d: number,
  h: number,
  small = false,
) {
  for (const sign of [-1, 1]) {
    for (const dir of [-1, 1])
      faceBox(b, T.TIMBER, x + (sign * w) / 2, y, z + (dir * d) / 2, 0.095, h, 0.095, Face.sides, oak);
    faceBox(b, T.TIMBER, x, y + h, z + (sign * d) / 2, w + 0.32, 0.1, 0.11, Face.all, wood);
  }
  const n = small ? 3 : 5;
  for (let i = 0; i <= n; i++) {
    const u = x + w * (i / n - 0.5);
    faceBox(
      b,
      T.TIMBER,
      u,
      y + h + 0.1,
      z,
      0.088,
      0.087,
      d + 0.39,
      small ? Face.top | Face.left | Face.right : Face.all,
      wood,
    );
  }
  const lobes = small ? 3 : 6;
  for (let i = 0; i < lobes; i++) {
    const cx = x + w * (i / (lobes - 1) - 0.5) * 0.89;
    const cz = z + d * (0.08 + 0.164 * Math.cos(i * 2.48));
    const radius = w * (small ? 0.334 : 0.182);
    b.lobe(cx, y + h + 0.16 - 0.049 * (i % 2), cz, radius, 0.19 + 0.04 * (i % 2),
      d * (0.384 + 0.052 * Math.sin(i)), leaf[(i + 1) % 3]!);
  }
  if (!small) {
    const post = frame(x - w / 2, z + d / 2);
    ivy(b, post, 0, y + h * 0.41, h * 0.66, true);
  }
}

export function railing(b: MeshComposer, at: Frame, y: number, w: number, out: number, metal = false) {
  const layer = metal ? T.VERDIGRIS : T.TIMBER,
    tint = metal ? bronze : oak;
  const n = Math.ceil(w / 0.418);
  for (let i = 0; i <= n; i++) {
    const x = w * (i / n - 0.5);
    faceBox(b, layer, x, y, out, 0.044, 0.48, 0.044, Face.sides, tint, at);
  }
  faceBox(b, layer, 0, y + 0.48, out, w + 0.092, 0.063, 0.071, Face.all, tint, at);
  for (const sign of [-1, 1])
    faceBox(
      b,
      layer,
      (sign * w) / 2,
      y + 0.48,
      out / 2,
      0.044,
      0.063,
      out - 0.074,
      Face.sides | Face.top,
      tint,
      at,
    );
}

export function gallery(b: MeshComposer, at: Frame, y: number, w: number, out: number, metal = false) {
  faceBox(
    b,
    metal ? T.TRAVERTINE : T.TIMBER,
    0,
    y,
    out / 2,
    w,
    0.113,
    out,
    Face.all ^ Face.back,
    metal ? stone : wood,
    at,
  );
  railing(b, at, y + 0.113, w - 0.13, out - 0.054, metal);
  for (const sign of [-1, 1])
    beam(b, at(sign * w * 0.273, y - 0.39, 0), at(sign * w * 0.273, y, out * 0.89), 0.075, T.TIMBER, oak);
}

export function laundry(b: MeshComposer, at: Frame, y: number, w: number) {
  for (const sign of [-1, 1]) beam(b, at((sign * w) / 2, y, 0), at((sign * w) / 2, y, 0.443), 0.044);
  beam(b, at(-w / 2, y, 0.415), at(w / 2, y, 0.415), 0.023);
  const colors = [cream, 0xe4b565, 0x8ba9bc, 0xdba587, cream];
  for (let i = 0; i < 5; i++) {
    const l = w * (i / 5 - 0.485),
      r = l + w * 0.154;
    const hem = y - 0.46 - 0.12 * Math.sin(i * 2);
    for (const dir of [-1, 1]) {
      const a = dir > 0 ? l : r,
        c = dir > 0 ? r : l;
      quad(
        b,
        T.LINEN_AWNING,
        [at(a, hem, 0.49), at(c, hem + 0.045, 0.49), at(c, y, 0.415), at(a, y, 0.415)],
        colors[i]!,
        rectUV(0.215, 1, 0.28, 0),
      );
    }
  }
}

export function drape(b: MeshComposer, at: Frame, u: number, bottom: number, top: number, w: number) {
  for (const sign of [-1, 1]) {
    const l = u + sign * w * 0.43,
      edge = u + sign * w * 0.1;
    const pinch = bottom + (top - bottom) * 0.38;
    for (const dir of [-1, 1]) {
      const a = at(l, top, 0),
        c = at(edge, top, 0),
        p = at(l, pinch, 0.09),
        q = at(l - sign * 0.14, pinch, 0.09);
      const left = sign * dir > 0;
      const linen = sign < 0 ? cream : 0xe7ba76;
      quad(b, T.LINEN_AWNING, left ? [q, p, a, c] : [p, q, c, a], linen, rectUV(0.215, 1, 0.28, 0));
      const d = at(l, bottom, 0.04),
        e = at(l - sign * 0.24, bottom, 0.04);
      quad(b, T.LINEN_AWNING, left ? [e, d, p, q] : [d, e, q, p], 0xe8c897, rectUV(0.215, 1, 0.28, 0));
    }
  }
}

export function arcade(s: Site, at: Frame, y: number, top: number, w: number, bays: number, reach: number) {
  const { body: b, detail } = s;
  if (detail === 2) return;
  romanArcade(b, offsetFrame(at, 0, reach), w, y, top, bays, 0.205, 1);
  faceBox(
    b,
    T.TRAVERTINE,
    0,
    top,
    (reach + 0.11) / 2,
    w + 0.08,
    0.105,
    reach + 0.11,
    Face.all ^ Face.back,
    stone,
    at,
  );
  if (!detail)
    for (let j = 0; j <= bays; j++) {
      const u = (w - 0.205) * (j / bays - 0.5);
      faceBox(b, T.TRAVERTINE, u, y, reach, 0.279, 0.133, 0.279, Face.standing, shade, at);
      faceBox(
        b,
        T.TRAVERTINE,
        u,
        top - ((w - 0.205) / bays) * 0.5 - 0.093,
        reach,
        0.282,
        0.097,
        0.282,
        Face.all,
        stone,
        at,
      );
    }
}

export function chimney(b: MeshComposer, x: number, z: number, y: number, top: number, w = 0.36) {
  faceBox(b, T.ROMAN_BRICK, x, y, z, w, top - y - 0.162, w, Face.sides);
  faceBox(b, T.TRAVERTINE, x, top - 0.162, z, w + 0.112, 0.08, w + 0.112, Face.all);
  faceBox(b, T.ROMAN_BRICK, x, top - 0.082, z, w + 0.04, 0.082, w + 0.04, Face.standing);
}

export function serviceStair(b: MeshComposer, at: Frame, y: number, h: number, w: number) {
  const end = w * 0.5,
    run = w - 1.11;
  for (let i = 0; i < 11; i++) {
    const x = -end + (run * (i + 0.5)) / 11;
    faceBox(
      b,
      T.TRAVERTINE,
      x,
      y,
      0.367,
      run / 11,
      (h * (i + 1)) / 11,
      0.505,
      Face.front | Face.left | Face.top,
      stone,
      at,
    );
  }
  // Wine store under the landing, open behind the barrel.
  romanArcade(b, offsetFrame(at, end - 0.555, 0.55), 1.11, y, y + h - 0.12, 1, 0.143, 1);
  faceBox(
    b,
    T.TRAVERTINE,
    end - 0.555,
    y + h - 0.12,
    0.309,
    1.11,
    0.12,
    0.618,
    Face.all ^ Face.back,
    stone,
    at,
  );
  for (const x of [end - 0.991, end - 0.119])
    faceBox(b, T.TRAVERTINE, x, y, 0.24, 0.14, h - 0.12, 0.48, Face.right | Face.left, shade, at);
  const [x, , z] = at(end - 0.555, y, 0.31);
  hoopedBarrel(b, x, y, z);
  const coping = (i: number) => at(-end + (run * i) / 4, y + (h * (1 + (10 * i) / 4)) / 11 + 0.13, 0.696);
  for (let i = 0; i < 4; i++) beam(b, coping(i), coping(i + 1), 0.106, T.TRAVERTINE, 0xe0caa5, false, 0.236);
}

export function lantern(s: Site, x: number, z: number, y: number, top: number, r: number, open = false) {
  const { body: b, detail } = s;
  const drum = Math.max(y + (top - y) * 0.44, top - 0.112 - 1.12 * r);
  if (detail === 2) {
    cylindricalShaft(b, T.CREAM_STUCCO, x, z, y, drum + 0.112, r, r, stone, 0, 8);
    ribbedDome(b, x, z, drum + 0.112, top - 0.186, r, 0.084, detail);
    cylindricalShaft(b, T.VERDIGRIS, x, z, top - 0.186, top, 0.09, 0, 0xe5bb66, 0, 8);
    return;
  }
  cylindricalShaft(b, T.TRAVERTINE, x, z, y, y + 0.134, r * 1.08, r * 1.08, stone, Face.top, 8);
  if (!detail && open) {
    for (let i = 0; i < 8; i++) {
      const a = (i * tau) / 8;
      cylindricalShaft(
        b,
        T.FLUTED_TRAVERTINE,
        x + Math.sin(a) * r * 0.84,
        z + Math.cos(a) * r * 0.84,
        y + 0.134,
        drum,
        0.115,
        0.096,
        stone,
        0,
        6,
      );
    }
  } else cylindricalShaft(b, T.CREAM_STUCCO, x, z, y + 0.134, drum, r * 0.92, r * 0.92, stone, 0, 8);
  cylindricalShaft(
    b,
    T.TRAVERTINE,
    x,
    z,
    drum,
    drum + 0.112,
    r * 1.045,
    r * 1.045,
    stone,
    Face.bottom | Face.top,
    8,
  );
  ribbedDome(b, x, z, drum + 0.112, top - 0.186, r, 0.084, detail, false, detail ? 2 : 4);
  cylindricalShaft(b, T.VERDIGRIS, x, z, top - 0.186, top, 0.09, 0, 0xe5bb66, 0, 8);
}

function dormer(s: Site, p: Plan, x: number, eave: number, peak: number) {
  const z = p.z + p.d * 0.33,
    face = frame(x, z);
  const y = eave + (peak - eave) * 0.26,
    head = y + 0.486;
  wall(
    s.body,
    { at: face, span: 0.824, side: "south" },
    T.CREAM_STUCCO,
    y,
    head,
    [recessedWindow(0, y + 0.078, 0.319, 0.276)],
    1,
  );
  for (const sign of [-1, 1]) {
    const u = 0.412 * sign;
    const a = face(u, y, 0),
      b = face(u, head, 0),
      c = face(u, head, -p.d * 0.245);
    s.body.face(stone, a, sign > 0 ? c : b, sign > 0 ? b : c, undefined, T.CREAM_STUCCO);
  }
  roofRange(s, { x, z: z - p.d * 0.121, w: 0.824, d: p.d * 0.242 }, head, head + 0.294, {
    cross: true,
    compact: true,
    over: 0.077,
  });
}

const houses = [
  [4.4, 4.4, 3.6, 1],
  [4.8, 4.8, 4.3, 1],
  [6, 5.8, 5, 2],
  [6.8, 6.6, 5.8, 2],
  [7, 6.8, 7.2, 3],
  [7.2, 7, 8.6, 3],
  [7.3, 7.2, 10, 4],
  [7.6, 7.6, 11.4, 4],
  [7.8, 7.8, 12.1, 5],
  [8.4, 8.4, 12.8, 5],
  [8.42, 8.42, 14, 5],
  [8.44, 8.44, 15.2, 6],
] as const;

function kitchenGarden(s: Site, p: Plan, peak: number) {
  const { body: b, detail } = s;
  const x = 1.57, mouth = frame(x, 0.831);
  const edge = p.x + p.w / 2;
  faceBox(b, T.TRAVERTINE, 2.094, 0, 0, 0.132, 0.45, 3.08, Face.standing);
  for (const dir of [-1, 1])
    faceBox(b, T.TRAVERTINE, (edge + 2.028) / 2, 0, dir * 1.474, 2.028 - edge, 0.45, 0.132, Face.standing);
  faceBox(b, T.ROMAN_BRICK, x, 0, 0.441, 0.752, 0.55, 0.78, Face.sides);
  faceBox(b, T.TRAVERTINE_TRIM, x, 0.55, 0.445, 0.824, 0.085, 0.874, Face.standing);
  faceBox(b, T.ROMAN_BRICK, x, 0.635, 0.454, 0.448, 0.038, 0.754, Face.front | Face.top, 0x623924);
  chimney(b, x, 0.289, 1.04, peak - 0.124, 0.304);
  // Barrel-vaulted oven. The inner arch returns to a soot-dark firebox.
  const spring = 0.868, depth = 0.765, bevel = 0.05;
  for (const dir of [-1, 1])
    faceBox(
      b, T.ROMAN_BRICK, dir * 0.295, 0.635, -(depth + bevel) / 2, 0.14, spring - 0.635,
      depth - bevel, Face.sides, stone, mouth,
    );
  const n = detail ? 4 : 8;
  const arc = (i: number, r: number, out: number) =>
    mouth(-r * Math.cos(i * Math.PI / n), spring + r * Math.sin(i * Math.PI / n), out);
  const inner = (i: number) => arc(i, 0.225, 0);
  const outer = (i: number) => arc(i, 0.365, -bevel);
  const back = (i: number) => arc(i, 0.365, -depth);
  for (let i = 0; i < n; i++) {
    const j = i + 1;
    quad(b, T.ROMAN_BRICK, [inner(i), inner(j), outer(j), outer(i)], i % 2 ? 0xb26948 : 0xcc8050);
    quad(b, T.ROMAN_BRICK, [outer(i), outer(j), back(j), back(i)], stone);
    quad(b, T.ROMAN_BRICK, [arc(i, 0.225, -depth), arc(j, 0.225, -depth), inner(j), inner(i)], 0x613524);
  }
  for (let i = 0; i < n / 2; i++) {
    const a = back(i), right = back(n - i), c = back(n - i - 1), d = back(i + 1);
    const tip = i + 1 === n / 2;
    b.face(0x39211a, a, right, c, tip ? undefined : d, T.ROMAN_BRICK);
    b.face(stone, right, a, d, tip ? undefined : c, T.ROMAN_BRICK);
  }
  faceBox(b, T.ROMAN_BRICK, x, 0.635, 0.026, 0.73, spring - 0.635, 0.08, Face.front | Face.back, 0x4c2b21);
  if (detail) return;
  for (const z of [-0.74, 1.144]) {
    faceBox(b, T.LOAM, 1.623, 0, z, 0.777, 0.326, z < 0 ? 1.238 : 0.487, Face.top, 0x805939);
    for (const dir of [-1, 1])
      b.lobe(1.63 + dir * 0.158, 0.476, z + dir * 0.061, 0.237, 0.178, 0.206, leaf[dir + 1]!);
    b.lobe(1.649, 0.596, z, 0.123, 0.078, 0.1, 0xb86462);
  }
  cypress(b, 1.587, -1.172, 0.326, 1.491);
}

function cottage(s: Site, p: Plan, level: number, peak: number) {
  const { body: b, detail, style } = s,
    eave = peak - (level === 1 ? 1.046 : 1.214) - style * 0.056;
  const front = frame(p.x, p.z + p.d / 2),
    back = frame(p.x, p.z - p.d / 2, Math.PI);
  range(s, p, 0, eave, 1, { bays: 3, returns: 2, street: true, ornate: true, simpleDoor: level === 1 });
  roofRange(s, p, eave, peak, { cross: level === 1, attic: true });
  if (detail === 2) return;
  const sign = style === 1 ? -1 : 1;
  if (level === 2) {
    chimney(b, sign * (p.w / 2 - 0.046), p.z - 0.524, 0, peak - 0.077, 0.375);
    dormer(s, p, style * 0.34 - 0.34, eave, peak);
    if (!detail) {
      stripedAwning(b, front, 0, eave * 0.813, 2.14, 0.55, districts[style].stripe);
      faceBox(b, T.TRAVERTINE, 0, 0, 0.746, p.w, 0.49, 0.135, Face.standing, stone, back);
      cypress(b, -p.w * 0.369, -p.d / 2 - 0.397, 0, 1.569);
      const at = offsetFrame(back, -0.012, 0);
      quad(
        s.roof,
        districts[style].tile,
        [at(-0.772, 1.79, 0.596), at(0.772, 1.79, 0.596), at(0.772, 2.035, 0), at(-0.772, 2.035, 0)],
        districts[style].clay,
        rectUV(0, 0.31, 0.73, 0),
      );
      for (const dir of [-1, 1]) beam(b, at(dir * 0.697, 1.319, 0), at(dir * 0.697, 1.759, 0.563), 0.084);
      for (const dir of [-1, 1])
        faceBox(
          b,
          T.TRAVERTINE,
          dir * (p.w / 2 - 0.0675),
          0,
          0.339,
          0.135,
          0.49,
          0.678,
          Face.standing,
          stone,
          back,
        );
    }
  } else {
    kitchenGarden(s, p, peak);
    // Shed roof falls away from the back door and carries no terrace furniture.
    const dye = districts[style];
    quad(
      s.roof,
      dye.tile,
      [back(-1.07, 1.73, 0.776), back(1.07, 1.73, 0.776), back(1.07, 2.07, 0), back(-1.07, 2.07, 0)],
      dye.clay,
      rectUV(0, 0.41, 1, 0),
    );
    for (const sign of [-1, 1])
      faceBox(b, T.TIMBER, sign * 0.948, 0, 0.682, 0.096, 1.796, 0.096, Face.sides, oak, back);
  }
  if (detail) return;
  for (const dir of [-1, 1]) amphora(b, p.x + dir * 0.812, 0, p.z + p.d / 2 + 0.253, 0.88 + dir * 0.09);
  ivy(b, back, -p.w / 2 + 0.164, 0.14, eave - 0.38);
  laundry(b, back, level === 1 ? 1.526 : 2.32, 1.43);
  if (level === 1) return;
  const [x, , z] = front(sign * (p.w / 2 - 0.14), 0, 0.276);
  cypress(b, x, z, 0, 1.19);
  faceBox(b, T.ROMAN_BRICK, sign * (p.w / 2 + 0.091), 0, p.z, 0.445, 0.87, 0.554, Face.standing);
}

function merchantHouse(s: Site, p: Plan, level: number, peak: number, floors: number) {
  const { body: b, style, detail } = s,
    small = level === 3;
  const eave = peak - 1.11 - style * 0.062,
    wing = small
      ? 1.62
      : level === 4
        ? 1.52 + style * 0.109
        : level === 5
          ? 0
          : p.w * (0.342 - style * 0.014);
  const main = { ...p, x: -wing / 2, w: p.w - wing };
  const front = frame(main.x, main.z + main.d / 2),
    rear = frame(main.x, main.z - main.d / 2, Math.PI);
  const floor = 0.17 + (eave - 0.17) / floors;
  range(s, main, 0, eave, floors, {
    street: true,
    bays: level === 5 ? 3 : 2,
    returns: small ? 2 : 3,
    ornate: !small,
    pilasters: level >= 7,
    pediments: level >= 7,
    party: wing ? { east: eave } : undefined,
  });
  if (level === 4) {
    for (const dir of [-1, 1]) {
      const gable = { ...main, x: main.x + dir * main.w * 0.25, w: main.w * 0.5 };
      roofRange(s, gable, eave, peak - (dir > 0 ? 0.144 : 0), {
        attic: true,
        cross: true,
        over: dir > 0 ? 0.297 : 0.192,
        compact: true,
      });
    }
  } else roofRange(s, main, eave, peak, { hip: small, attic: true, compact: level >= 5 });
  if (wing) {
    const bay = {
      x: (p.w - wing) / 2,
      z: p.z - (small ? 0.083 : 0.292),
      w: wing,
      d: p.d - (small ? 0.68 : 1.01),
    };
    const h = eave - (small ? 0.611 : level === 4 ? 0.756 : 1.023);
    range(s, bay, 0, h, floors, {
      bays: 1, returns: small || detail === 1 ? 2 : 3, compact: true, party: { river: h },
    });
    const bearing = frame(main.x + main.w / 2, 0, Math.PI / 2);
    // The party wall is exposed at the setback and above the lower wing.
    const left = -(bay.z + bay.d / 2),
      right = bay.d / 2 - bay.z;
    for (const [a, c, v] of [
      [-p.d / 2, left, 0],
      [left, right, h],
      [right, p.d / 2, 0],
    ] as const) {
      quad(
        b,
        districts[style].wall,
        [bearing(a, v, 0), bearing(c, v, 0), bearing(c, eave, 0), bearing(a, eave, 0)],
        stone,
      );
    }
    if (small) roofRange(s, bay, h, h + 0.748, { attic: true, cross: true, over: 0.248, compact: true });
    else {
      terrace(b, bay, h, detail);
      if (!detail) {
        if (level >= 6) arbor(b, bay.x, bay.z - 0.652, h + 0.086, bay.w - 0.73, 1.76, 1.444);
        cypress(b, bay.x, bay.z + bay.d * 0.339, h + 0.086, 1.185);
      }
    }
  }
  if (detail === 2) return;
  if (level === 5 && !detail) for (const dir of [-1, 1]) dormer(s, main, dir * 1.296, eave, peak);
  if (!detail) {
    if (small) {
      for (const u of [-1.22, 0, 1.22]) {
        const [x, , z] = front(u, 0, 0.419);
        cylindricalShaft(b, T.FLUTED_TRAVERTINE, x, z, 0, floor - 0.181, 0.093, 0.083, stone, 0, 7);
      }
      faceBox(
        b,
        T.TRAVERTINE,
        0,
        floor - 0.181,
        0.298,
        2.78,
        0.127,
        0.596,
        Face.all ^ Face.back,
        stone,
        front,
      );
      cypress(b, p.w * 0.413, p.z - p.d / 2 - 0.324, 0, 1.92);
    } else {
      arcade(s, front, 0, floor - 0.218, main.w - 0.14, level >= 5 ? 3 : 2, 0.384);
      stripedAwning(
        b,
        offsetFrame(front, 0, 0.495),
        -main.w * 0.243,
        floor - 0.357,
        main.w * 0.401,
        0.32,
        districts[style].stripe,
      );
    }
    gallery(b, rear, floor + 0.054, Math.min(main.w - 0.524, 2.668), 0.53);
    laundry(b, rear, floor + 1.195, main.w * 0.611);
    if (level >= 5) serviceStair(b, rear, 0, floor + 0.054, main.w - 0.44);
    if (level >= 6) gallery(b, front, floor + 0.043, main.w - 0.525, 0.559, true);
    ivy(b, frame(p.w / 2, p.z, Math.PI / 2), -p.d * 0.28, 0.14, eave * 0.72, level >= 6);
    if (small)
      faceBox(
        b,
        T.TRAVERTINE,
        0,
        0,
        0.788,
        p.w,
        0.457,
        0.12,
        Face.standing,
        stone,
        frame(0, p.z - p.d / 2, Math.PI),
      );
  }
  chimney(b, main.x - main.w * 0.317, main.z - main.d * 0.227, eave - 0.07, peak - 0.063);
}

function palazzo(s: Site, p: Plan, level: number, peak: number, floors: number) {
  const { body: b, detail, style } = s;
  const setback = level >= 9 && level !== 10,
    crown = level === 12;
  const eave = peak - (crown ? 3.19 : level === 8 || level === 10 ? 2.226 : 1.203) - style * 0.041;
  const first = ((eave - 0.17) / floors) * (level === 11 ? 1.26 : level >= 10 ? 1.14 : 1.04);
  const upper = (eave - 0.17 - first) / (floors - 1),
    belt = 0.17 + first;
  const split = setback ? floors - 2 : floors;
  const ledge = eave - (floors - split) * upper;
  const front = frame(0, p.z + p.d / 2),
    rear = frame(0, p.z - p.d / 2, Math.PI);
  if (level >= 10)
    slab(b, { x: 0, z: 0, w: 8.04 + (level - 10) * 0.11, d: 7.62 + (level - 10) * 0.03 }, 0, 0.074);
  range(s, p, 0, ledge, split, {
    street: true,
    bays: 3,
    returns: 3,
    firstFloor: first,
    ornate: level !== 9 && !crown,
    pilasters: true,
    pediments: level >= 10,
  });
  const retreat = 1.52 + 0.094 * style;
  const high = setback ? { ...p, z: p.z - retreat / 2, d: p.d - retreat } : p;
  if (setback) {
    slab(b, p, ledge, 0.104, 0.155, T.FLAGSTONE);
    range(s, high, ledge + 0.104, eave, 2, {
      bays: 3,
      returns: 2,
      pilasters: true,
      ornate: level === 11,
      upper: true,
    });
    if (!detail) {
      const at = frame(0, high.z + high.d / 2);
      arcade(s, at, ledge + 0.104, ledge + upper - 0.109, high.w - 0.24, 4, 1.114);
      railing(b, at, ledge + 0.104, high.w - 0.794, 1.383, true);
      for (const dir of [-1, 1]) {
        cypress(b, dir * (p.w / 2 - 0.33), p.z + p.d / 2 - 0.247, ledge + 0.104, 1.42);
        ivy(b, front, dir * (p.w / 2 - 0.402), ledge - 1.553, 1.483, true);
        drape(b, offsetFrame(at, 0, 0.928), dir * 1.624, ledge + 0.22, ledge + upper - 0.182, 1.467);
      }
    }
  }
  if (level === 8 || level === 10) {
    if (level === 10) {
      // Four parapeted passages around the roof light, open down to its glazed floor.
      const opening = 1.664,
        dz = (p.d - opening) / 2;
      for (const dir of [-1, 1]) {
        terrace(b, { ...p, z: p.z + (dir * (p.d - dz)) / 2, d: dz }, eave, detail);
        terrace(
          b,
          { ...p, x: (dir * (p.w + opening)) / 4, w: (p.w - opening) / 2, d: opening - 0.087 },
          eave,
          detail,
        );
        if (!detail)
          arbor(
            b,
            dir * p.w * 0.238,
            p.z + (dir * (p.d - dz)) / 2,
            eave + 0.086,
            2.034,
            dz - 0.66,
            1.74,
            true,
          );
      }
      slab(b, { x: 0, z: p.z, w: opening, d: opening }, eave - 0.93, 0.067, 0, T.VERDIGRIS);
      for (const { at, span } of facades({ x: 0, z: p.z, w: opening, d: opening }))
        quad(
          b,
          T.TRAVERTINE,
          [
            at(span / 2, eave - 0.87, 0),
            at(-span / 2, eave - 0.87, 0),
            at(-span / 2, eave, 0),
            at(span / 2, eave, 0),
          ],
          shade,
        );
    } else {
      terrace(b, p, eave, detail);
      if (!detail) {
        arbor(b, -0.385, p.z + 0.166, eave + 0.086, 3.79, 2.796, 1.75);
        for (const dir of [-1, 1]) {
          cypress(b, dir * 2.473, p.z + 1.689, eave + 0.086, 1.064);
          flowerBox(b, front, dir * 1.819, eave + 0.392, 1.226);
        }
      }
    }
    if (detail !== 2)
      for (const dir of [-1, 1])
        chimney(
          b,
          dir * (p.w / 2 - 0.422),
          p.z + dir * p.d * 0.382,
          eave + 0.086,
          peak - (dir > 0 ? 0 : 0.187),
          0.415,
        );
    // A small tiled stair head is set behind the garden.
    const stair = { x: p.w * 0.297, z: p.z - p.d * 0.297, w: 1.44, d: 1.44 };
    const h = detail === 2 ? peak - 0.577 : eave + 1.139;
    range(s, stair, eave + 0.086, h, 1, { compact: true });
    roofRange(s, stair, h, detail === 2 ? peak : h + 0.61, { compact: true, over: 0.208 });
  } else if (crown) {
    const center = 2.592,
      w = (high.w - center) / 2;
    const flat = { ...high, w: center };
    terrace(b, flat, eave, detail);
    for (const sign of [-1, 1])
      roofRange(s, { ...high, x: (sign * (center + w)) / 2, w }, eave, eave + 1.032, {
        cross: true,
        crimson: true,
        over: 0.164,
      });
    lantern(s, 0, high.z, eave + 0.086, peak, 1.014, true);
  } else roofRange(s, high, eave, peak, { hip: true, over: level === 11 ? 0.17 : 0.218 });
  if (detail) return;
  arcade(s, front, 0, belt - 0.206, p.w - 0.199, 3, 0.439);
  if (level === 10) {
    gallery(b, front, belt + upper * 2 + 0.053, 2.732, 0.61, true);
    const y = belt - 0.078;
    b.face(
      stone,
      front(-1.194, y, 0.569),
      front(1.194, y, 0.569),
      front(0, y + 0.529, 0.569),
      undefined,
      T.TRAVERTINE,
    );
    for (const dir of [-1, 1])
      beam(b, front(dir * 1.268, y, 0.581), front(dir * 0.042, y + 0.56, 0.581), 0.157, T.TRAVERTINE, stone);
    for (const side of facades(p).slice(1))
      arcade(s, side.at, 0, belt - 0.206, side.span - 0.32, 3, side.side === "north" ? 0.424 : 0.108);
  }
  if (level >= 11) {
    arcade(s, front, belt + 0.109, belt + upper - 0.199, p.w - 0.266, 4, 0.536);
    for (const sign of [-1, 1]) {
      const x = sign * p.w * 0.31;
      drape(b, offsetFrame(front, 0, 0.337), x, belt + 0.165, belt + upper - 0.217, 1.51);
      cylindricalShaft(
        b,
        T.FLUTED_TRAVERTINE,
        x,
        p.z + p.d / 2 + 0.596,
        0,
        belt - 0.201,
        0.128,
        0.108,
        stone,
      );
    }
    gallery(b, front, belt + upper + 0.031, p.w - 0.554, 0.639, true);
  }
  if (level === 8 || level === 11)
    for (const sign of [-1, 1])
      gallery(b, offsetFrame(front, (sign * (p.w - 0.29)) / 3, 0), belt + 0.107, 1.222, 0.337, true);
  for (const sign of [-1, 1]) {
    stripedAwning(
      b,
      offsetFrame(front, 0, 0.552),
      sign * p.w * 0.296,
      belt - 0.413,
      1.627,
      0.264,
      districts[style].stripe,
    );
    ivy(b, sign === 1 ? front : rear, p.w / 2 - 0.174, 0.12, ledge * 0.831, true);
  }
  if (crown) {
    for (const dir of [-1, 1]) {
      flowerBox(b, front, dir * p.w * 0.299, belt + upper + 0.277, 1.528);
        ivy(b, offsetFrame(front, 0, 0.398), dir * p.w * 0.292, belt + upper - 0.532, 0.822, true);
    }
  }
  if (level !== 10) serviceStair(b, rear, 0, belt + 0.067, p.w - 0.616);
  else {
    // The full wraparound arcade leaves the service balcony above a tiled lean-to.
    const u = p.w * 0.254,
      out = 0.794,
      y = belt - 0.319;
    quad(
      s.roof,
      districts[style].tile,
      [rear(-u, y - 0.21, out), rear(u, y - 0.21, out), rear(u, y, 0.54), rear(-u, y, 0.54)],
      districts[style].clay,
      rectUV(0, 0.21, 1, 0),
    );
    for (const dir of [-1, 1]) beam(b, rear(dir * u, y - 0.425, 0.55), rear(dir * u, y - 0.231, out), 0.052);
  }
  gallery(b, rear, belt + 0.067, p.w * (level >= 10 ? 0.628 : 0.685), 0.56);
  gallery(b, rear, belt + upper + 0.067, p.w * 0.448, 0.56);
  laundry(b, rear, belt + upper * 0.764, p.w * 0.641);
  faceBox(b, T.TRAVERTINE, p.w * 0.321, 0, 0.48, 1.024, 0.391, 0.454, Face.standing, stone, rear);
  faceBox(b, T.VERDIGRIS, p.w * 0.321, 0.391, 0.48, 0.848, 0.04, 0.327, Face.top, 0x489eaa, rear);
}

export function buildRomanHouse(level: number, style: ResidenceStyle = 0): ResidentialBundle {
  const spec = houses[level - 1];
  if (!spec) throw new RangeError("Unknown house tier " + level);
  const [width, depth, height, floors] = spec;
  return residentialBundle("houseL" + level, { width, depth, height }, style, (s) => {
    const w = level >= 10 ? 7.8 + (level - 10) * 0.07 : width - 0.84 - style * 0.035;
    const p = level === 1
      ? { x: -0.365, z: 0, w: 3.04, d: depth - 1.742 }
      : { x: 0, z: 0, w, d: depth - 1.742 };
    if (level <= 2) cottage(s, p, level, height);
    else if (level <= 7) merchantHouse(s, p, level, height, floors);
    else palazzo(s, p, level, height, floors);
  });
}
