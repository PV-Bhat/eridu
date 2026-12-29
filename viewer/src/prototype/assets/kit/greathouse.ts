import { Vector3, type BufferGeometry } from "three";
import { MeshComposer, PALETTE, TEX_LAYER as T, type Point, type UV } from "../builder";
import {
  Face,
  beam,
  cylindricalColumn,
  cylindricalShaft,
  faceBox,
  frame,
  gilt,
  quad,
  radial,
  rectUV,
  shade,
  stone,
  tau,
  wood,
  type Detail,
  type Frame,
  type Layer,
} from "./geometry";
import { facades, recessedWindow, romanArcade, stripedAwning, wall, type Facade, type Plan } from "./facade";
import { ribbedDome } from "./roofs";
import {
  arbor,
  cypress,
  districts,
  distantWall,
  drape,
  ivy,
  residentialBundle,
  roofRange,
  terrace,
  type ResidenceStyle,
  type Site,
} from "./residential";

export function impluvium(b: MeshComposer, z: number, y: number, r: number, tiers: number, detail: Detail) {
  const water = 0x44baba;
  if (!tiers) {
    for (const { at, span, side } of facades({ x: 0, z, w: 2 * r, d: 2 * r })) {
      faceBox(
        b,
        T.TRAVERTINE,
        0,
        y,
        0,
        span + (side === "south" || side === "north" ? 0.116 : -0.116),
        0.18,
        0.116,
        Face.standing,
        stone,
        at,
      );
    }
    faceBox(b, T.COURTYARD, 0, y, z, 2 * r - 0.116, 0.127, 2 * r - 0.116, Face.top, water);
    return;
  }
  const rings = detail || r < 0.5 ? 6 : 8;
  cylindricalShaft(b, T.TRAVERTINE, 0, z, y, y + 0.175, r * 0.96, r, stone, Face.top, rings);
  cylindricalShaft(b, T.COURTYARD, 0, z, y + 0.175, y + 0.219, r * 0.851, r * 0.851, water, Face.top, rings);
  if (detail) return;
  for (let i = 0; i < tiers; i++) {
    const v = y + 0.219 + 0.417 * i,
      radius = Math.min(r * 0.55, 0.427) * (1 - 0.265 * i);
    cylindricalShaft(b, T.FLUTED_TRAVERTINE, 0, z, v, v + 0.274, 0.098, 0.067, stone, 0, 8);
    cylindricalShaft(b, T.TRAVERTINE, 0, z, v + 0.274, v + 0.375, 0.064, radius, stone, Face.top, rings);
    cylindricalShaft(
      b,
      T.COURTYARD,
      0,
      z,
      v + 0.375,
      v + 0.417,
      radius * 0.877,
      radius * 0.877,
      water,
      Face.top,
      rings,
    );
    for (let j = 0; j < 4; j++) {
      const a = (j * tau) / 4 + 0.325;
      beam(
        b,
        [radius * 0.84 * Math.sin(a), v + 0.413, z + radius * 0.84 * Math.cos(a)],
        [radius * 1.1 * Math.sin(a), v, z + radius * 1.1 * Math.cos(a)],
        0.024,
        T.COURTYARD,
        0x88dfda,
      );
    }
  }
}

// Clear depths between the column axes and the room walls.
const sideWalk = 0.39, rearWalk = 0.48;

export function peristyle(
  s: Site,
  court: Plan,
  y: number,
  h: number,
  tiers: number,
  lavish = false,
  openFront = false,
) {
  const { body: b, detail } = s;
  if (detail === 2) return;
  for (let j = 0; j < tiers; j++) {
    const base = y + j * h,
      top = base + h - 0.122;
    for (const { at, span, side } of facades(court)) {
      const horizontal = side === "north" || side === "south";
      const n = horizontal ? 3 : 2;
      for (let i = horizontal ? 0 : 1; i <= (horizontal ? n : n - 1); i++) {
        if (openFront && side === "south" && i !== 0 && i !== n) continue;
        const [x, , z] = at(span * (i / n - 0.5), 0, 0);
        cylindricalColumn(
          b,
          x,
          z,
          base,
          top,
          openFront ? 0.095 : 0.079,
          detail ? 2 : lavish || (!openFront && tiers === 2 && side === "north") ? 0 : 1,
          lavish && j === 1,
        );
      }
      if (openFront && side === "south") continue;
      // The villa gallery spans right back to the masonry. Butt the side
      // decks against the rear deck, leaving an uninterrupted open centre.
      const reach = openFront ? (horizontal ? rearWalk : sideWalk) : 0.118;
      const offset = !openFront || horizontal ? 0 : side === "east" ? -0.118 : 0.118;
      faceBox(
        b,
        openFront ? T.TRAVERTINE_TRIM : T.TRAVERTINE,
        offset,
        top,
        (reach - 0.118) / 2,
        openFront ? span + (horizontal ? 2 * sideWalk : 0) : span + (horizontal ? 0.236 : -0.236),
        0.122,
        reach + 0.118,
        Face.all,
        stone,
        at,
      );
      if (!detail && (side === "north" || (side === "south" && tiers === 2)))
        for (const sign of [-1, 1]) drape(b, at, (sign * span) / 3, base + 0.075, top, span / 3);
    }
  }
}

// The non-indexed composer splits faces at the UV seam. Average the normals of
// coincident clay vertices without welding UVs or softening the adjoining stone.
function finishVilla(body: BufferGeometry) {
  const pos = body.getAttribute("position"), normal = body.getAttribute("normal"),
    layer = body.getAttribute("aTexLayer"), uv = body.getAttribute("uv");
  const sums = new Map<string, Vector3>(), smooth = new Map<number, Vector3>();
  const n = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    // The shared residential composer retags glazing as trim for older houses.
    if (uv.getX(i) >= 64 && uv.getX(i) <= 65) layer.setX(i, T.WINDOW_GLASS);
    if (layer.getX(i) !== T.TERRACOTTA) continue;
    const k = [pos.getX(i), pos.getY(i), pos.getZ(i)].map(v => Math.round(v * 1e5)).join();
    const sum = sums.get(k) ?? new Vector3();
    sum.add(n.fromBufferAttribute(normal, i));
    sums.set(k, sum);
    smooth.set(i, sum);
  }
  for (const sum of sums.values()) sum.normalize();
  for (const [i, v] of smooth) normal.setXYZ(i, v.x, v.y, v.z);
}

function amphora(b: MeshComposer, x: number, y: number, z: number, h: number) {
  // Foot, belly, shoulder, throat and rolled lip. Keep the mouth in shadow.
  const profile = [[0, 0.15], [0.48, 0.32], [0.7, 0.29], [0.86, 0.145], [0.96, 0.145], [1, 0.21]] as const;
  const point = (i: number, j: number) => {
    const [rise, r] = profile[j]!;
    return radial(x, z, i * tau / 10, y + rise * h, r * h);
  };
  for (let i = 0; i < 10; i++) {
    for (let j = 1; j < profile.length; j++)
      quad(b, T.TERRACOTTA, [point(i, j - 1), point(i + 1, j - 1), point(i + 1, j), point(i, j)],
        0xd38656, rectUV(i / 10, profile[j - 1]![0], (i + 1) / 10, profile[j]![0]));
    b.face(0x56372b, [x, y + 0.96 * h, z], point(i, 5), point(i + 1, 5), undefined, T.LOAM);
  }
}

/** Cut each bay to the outer edge of the moulding. The recessed leaf, return
 * and raised archivolt follow the same contour, including the spring points. */
function bay(s: Site, at: Frame, layer: Layer, u: number, pitch: number, y: number, top: number,
  arch: boolean, door: boolean, niche: boolean) {
  const b = s.body, h = top - y;
  const proportions = districtForms[s.style];
  const r = door ? Math.min(0.53, pitch * 0.34) : Math.min(0.34, pitch * proportions.pane);
  const sill = door ? y : y + h * 0.303;
  const head = y + h * (door ? 0.8 : 0.728);
  const spring = head - (arch ? r : 0), t = 0.084;
  const left = u - r - t, right = u + r + t;
  const panel = (a: number, c: number, lo: number, hi: number) =>
    quad(b, layer, [at(a, lo, 0), at(c, lo, 0), at(c, hi, 0), at(a, hi, 0)], stone, undefined,
      [lo === y ? 0.79 : 1, lo === y ? 0.79 : 1, 0.87, 0.87]);
  panel(u - pitch / 2, left, y, top);
  panel(right, u + pitch / 2, y, top);
  if (!door) panel(left, right, y, sill - t);
  const inner: Point[] = [], rim: Point[] = [], outer: Point[] = [], uv: UV[] = [];
  const edge = (x: number, v: number, dx: number, dy: number) => {
    inner.push(at(x, v, niche ? -0.32 : door ? -0.18 : -0.11));
    rim.push(at(x, v, v === sill && !door ? 0.135 : 0.078));
    outer.push(at(x + dx, v + dy, 0));
    uv.push([(door || niche ? 0 : 64) + (x - u + r) / (2 * r), (v - sill) / (head - sill)]);
  };
  edge(u - r, sill, -t, door ? 0 : -t);
  edge(u + r, sill, t, door ? 0 : -t);
  const n = arch ? 4 : 1;
  for (let i = 0; i <= n; i++) {
    const a = i * Math.PI / n, dx = Math.cos(a), dy = arch ? Math.sin(a) : 0;
    edge(u + r * dx, spring + r * dy, t * dx, arch ? t * dy : t);
    if (i) {
      const l = u + (r + t) * dx, k = u + (r + t) * Math.cos((i - 1) * Math.PI / n);
      quad(b, layer, [outer[i + 2]!, outer[i + 1]!, at(k, top, 0), at(l, top, 0)], stone);
    }
  }
  // Horizontal courses keep the pane triangles inside each successive chord.
  const fill = (a: number, c: number, d: number, e?: number) => {
    const indices = e === undefined ? [a, c, d] : [a, c, d, e];
    b.face(niche ? 0x9d8b73 : door ? wood : PALETTE.windowGlass, inner[a]!, inner[c]!, inner[d]!,
      e === undefined ? undefined : inner[e], niche ? T.TRAVERTINE : door ? T.CEDAR_DOOR : T.WINDOW_GLASS,
      { uv: indices.map(i => uv[i]!) });
  };
  fill(0, 1, 2, inner.length - 1);
  if (arch) {
    fill(6, 2, 3, 5);
    fill(5, 3, 4);
  }
  for (let i = 0; i < inner.length; i++) {
    const j = (i + 1) % inner.length;
    if (door && !i) continue;
    quad(b, T.TRAVERTINE_TRIM, [rim[i]!, rim[j]!, inner[j]!, inner[i]!], i ? shade : stone);
    quad(b, T.TRAVERTINE_TRIM, [outer[i]!, outer[j]!, rim[j]!, rim[i]!], stone);
  }
  if (niche) {
    const [x, , z] = at(u, sill, -0.079);
    amphora(b, x, sill, z, Math.min(0.61, h * 0.286));
  } else if (!door) {
    for (const sign of [-1, 1]) {
      const hinge = u + sign * (r + t);
      const leaf = (end: number, v: number) =>
        at(hinge + sign * r * 0.72 * end, v, 0.045 + proportions.shutter * end);
      const l = sign < 0 ? 1 : 0, k = 1 - l;
      quad(b, T.SHUTTER_TIMBER, [leaf(l, sill), leaf(k, sill), leaf(k, spring), leaf(l, spring)],
        districts[s.style].shutter, rectUV(0, 0, 1, 1));
    }
  }
}

function elevation(s: Site, side: Facade, y: number, top: number, count: number, upper: boolean,
  kind: "hall" | "flank" | "court" | "garden" | "inner") {
  const { body: b, detail, style } = s, { at, span } = side;
  const plaster = upper && style === 2 ? T.OCHRE_STUCCO : districts[style].wall;
  if (detail === 2 || (detail && (kind === "inner" || kind === "garden"))) {
    distantWall(b, side, plaster, y, top);
    return;
  }
  const pitch = span / count;
  if (detail || kind === "inner") {
    const bays = Array.from({ length: count }, (_, i) =>
      recessedWindow(pitch * (i - (count - 1) / 2), y + (top - y) * 0.26,
        Math.min(0.73, pitch * 0.38), (top - y) * 0.48));
    wall(b, side, plaster, y, top, bays, 1);
    return;
  }
  for (let i = 0; i < count; i++) {
    const entry = !upper && (kind === "court" || kind === "hall") && i === (count - 1) / 2;
    const arched = entry || kind === "garden" || (upper && (kind === "hall" || kind === "flank"));
    const niche = kind === "garden" && side.side === "south";
    bay(s, at, plaster, (i - (count - 1) / 2) * pitch, pitch, y, top, arched, entry, niche);
  }
}

// Seat the ribs in a continuous cornice and close the crown with a low metal boss.
function cupola(b: MeshComposer, x: number, z: number, spring: number, top: number, r: number, detail: Detail) {
  const boss = r * 0.143;
  if (detail === 2) {
    cylindricalShaft(b, T.VERDIGRIS, x, z, spring, top - r * 0.24, r, r * 0.64, stone);
    cylindricalShaft(b, T.VERDIGRIS, x, z, top - r * 0.24, top, r * 0.64, 0, stone);
    return;
  }
  ribbedDome(b, x, z, spring, top - boss, r, boss, detail, false, detail ? 2 : r < 1.1 ? 3 : 4);
  cylindricalShaft(b, T.VERDIGRIS, x, z, top - boss, top, boss * 1.15, boss * 0.57, gilt, Face.top);
}

function receptionDome(s: Site, z: number, eave: number, ridge: number, height: number, r: number) {
  const { body: b, detail } = s;
  const spring = height - r * 0.91, drum = r * 0.94;
  if (detail) {
    cylindricalShaft(b, T.TRAVERTINE, 0, z, eave, spring, drum, r, stone);
  } else {
    const sill = ridge + 0.06, head = spring - 0.12;
    cylindricalShaft(b, T.TRAVERTINE, 0, z, eave, sill, drum, drum, stone);
    // Eight recessed bronze vents, one in each facet of the clerestory.
    for (let i = 0; i < 8; i++) {
      const at = frame(0, z, (i + 0.5) * tau / 8);
      const half = drum * Math.sin(Math.PI / 8), out = drum * Math.cos(Math.PI / 8);
      for (const dir of [-1, 1]) {
        const a = dir * half, edge = a * 0.41;
        const l = Math.min(a, edge), k = Math.max(a, edge);
        quad(b, T.TRAVERTINE, [at(l, sill, out), at(k, sill, out), at(k, head, out), at(l, head, out)], stone);
        const f = out - 0.091;
        const lz = dir < 0 ? out : f, rz = dir < 0 ? f : out;
        quad(b, T.TRAVERTINE_TRIM, [at(edge, sill, lz), at(edge, sill, rz), at(edge, head, rz), at(edge, head, lz)], shade);
      }
      faceBox(b, T.SHUTTER_TIMBER, 0, sill, out - 0.091, half * 0.82, head - sill, 0, Face.front, 0x594a35, at);
    }
    cylindricalShaft(b, T.TRAVERTINE_TRIM, 0, z, sill - 0.083, sill, drum, r * 1.014, stone, Face.top);
    cylindricalShaft(b, T.TRAVERTINE_TRIM, 0, z, head, spring, drum, r * 1.045, stone, Face.top | Face.bottom);
  }
  cupola(b, 0, z, spring, height, r, detail);
}

function tholos(s: Site, x: number, z: number, y: number, r: number) {
  const { body: b, detail } = s;
  const foot = y + 0.154, cap = foot + 1.55 * r, spring = cap + 0.158;
  if (detail === 2) {
    cylindricalShaft(b, T.TRAVERTINE, x, z, y, spring, r * 0.78, r * 0.86, stone, 0, 6);
    cylindricalShaft(b, T.VERDIGRIS, x, z, spring, spring + r * 0.66, r, 0, stone, 0, 6);
    return;
  }
  cylindricalShaft(b, T.TRAVERTINE, x, z, y, foot, r, r * 0.95, stone, Face.top);
  for (let i = 0; i < 8; i++) {
    const [cx, , cz] = radial(x, z, i * tau / 8, y, 0.773 * r);
    cylindricalColumn(b, cx, cz, foot, cap, 0.078 * r, detail ? 2 : 1);
  }
  cylindricalShaft(b, T.TRAVERTINE_TRIM, x, z, cap, spring, r * 0.93, r, stone, Face.top | Face.bottom);
  cupola(b, x, z, spring, spring + 0.68 * r, r * 0.96, detail);
}

export function gardenGate(s: Site, width: number, z: number, y: number, height: number, imperial: boolean) {
  const { body: b, detail } = s, at = frame(0, z);
  const opening = imperial ? width - 0.26 : 1.94;
  const pier = (width - opening) / 2;
  for (const sign of [-1, 1]) {
    const x = sign * (width + opening) / 4;
    faceBox(b, T.TRAVERTINE, x, y, z, pier, height * 0.69, 0.22,
      detail === 2 ? Face.front | Face.back : Face.standing);
    if (!detail)
      faceBox(b, T.TRAVERTINE_TRIM, x, y + height * 0.69, z, pier, 0.1, 0.31, Face.standing);
  }
  if (detail === 2) {
    faceBox(b, T.TRAVERTINE, 0, y + height * 0.72, z, opening, height * 0.28, 0.24, Face.front | Face.back);
  } else {
    if (!imperial || !detail) romanArcade(b, at, opening, y, y + height, imperial ? 3 : 1, 0.2, 1);
    faceBox(b, T.TRAVERTINE_TRIM, 0, y + height, z, opening + 0.12, 0.114, imperial ? 0.632 : 0.36, Face.all);
    if (imperial) {
      for (let i = 0; i <= 3; i++) {
        const x = (opening - 0.2) * (i / 3 - 0.5);
        cylindricalColumn(b, x, z + 0.235, y, y + height, 0.096, detail ? 2 : 1);
        if (!detail)
          faceBox(b, T.TRAVERTINE_TRIM, x, y + height - 0.131, z + 0.235, 0.248, 0.131, 0.248,
            Face.sides | Face.bottom);
      }
    } else if (!detail) {
      for (const sign of [-1, 1]) {
        const u = sign * (opening / 2 - 0.1);
        faceBox(b, T.FLUTED_TRAVERTINE, u, y, z + 0.154, 0.167, height, 0.108, Face.sides);
        beam(b, at(sign * 0.94, y + height + 0.155, 0.14), at(0, y + height + 0.456, 0.14),
          0.13, T.TRAVERTINE_TRIM, stone);
      }
      b.face(stone, at(-0.94, y + height + 0.114, 0.14), at(0.94, y + height + 0.114, 0.14),
        at(0, y + height + 0.426, 0.14), undefined, T.TRAVERTINE);
    }
  }
  if (imperial)
    roofRange(s, { x: 0, z, w: opening + 0.082, d: 0.64 }, y + height + 0.114, y + height + 0.386,
      { crimson: true, over: 0.108, compact: true, fascia: true });
}

// Local roof pitch, glazing and shutter projection vary without moving the foundations.
const districtForms = [
  { rise: 0.654, pane: 0.188, shutter: 0.089 },
  { rise: 0.515, pane: 0.172, shutter: 0.066 },
  { rise: 0.762, pane: 0.204, shutter: 0.125 },
] as const;

// Lot width and depth, total height, tablinum depth, eave, dome radius (metres).
// The first three ranks share the base greatHouse registry entry.
const villas = [
  [7.4, 5.2, 2.8, 4.19, 0],
  [7.6, 5.7, 2.9, 4.62, 0],
  [7.7, 6.2, 3, 5.08, 0],
  [7.85, 6.7, 3.05, 5.48, 0],
  [8, 7.2, 3.12, 5.94, 0],
  [8.04, 7.7, 3.2, 6.32, 0],
  [8.12, 8.2, 3.1, 6.4, 0.86],
  [8.32, 8.8, 3.2, 6.55, 1.04],
  [8.4, 9.5, 3.3, 6.8, 1.32],
  [8.44, 10.4, 3.4, 7.15, 1.52],
] as const;

function podium(s: Site, size: number, y: number, level: number) {
  const { body: b, detail } = s;
  const w = size - 0.16, d = size - 0.68, z = -0.1;
  const marble = level >= 8, tall = level >= 11;
  const plinth = marble ? T.TRAVERTINE_RUSTICATED : T.TRAVERTINE;
  const inset = detail === 2 ? 0 : tall ? 0.108 : 0.047;
  faceBox(b, plinth, 0, 0, z, w, y - inset, d, Face.sides);
  if (inset) faceBox(b, T.TRAVERTINE_TRIM, 0, y - inset, z, w + 0.08, inset, d + 0.08, Face.sides);
  faceBox(b, marble ? T.MARBLE_POLYCHROME : T.COURTYARD, 0, 0, z, w + (inset ? 0.08 : 0), y,
    d + (inset ? 0.08 : 0), Face.top);
  if (detail === 2 || level < 5) return;
  const count = tall ? 4 : 2;
  for (let i = 0; i < count; i++) {
    const run = 0.38 / count;
    faceBox(b, T.TRAVERTINE, 0, 0, size / 2 - 0.02 - (i + 0.5) * run,
      level >= 10 ? 3.48 : 2.36, (i + 1) * y / count, run, Face.front | Face.top | Face.right | Face.left);
  }
}

function loggia(s: Site, rear: Plan, base: number, first: number, level: number) {
  const { body: b, detail } = s, back = rear.z - rear.d / 2, at = frame(0, back, Math.PI);
  const w = rear.w * 0.64;
  if (detail) return;
  for (let i = 0; i < 4; i++) {
    const u = (i / 3 - 0.5) * (w - 0.29);
    cylindricalColumn(b, u, back - 0.389, base, first - 0.164, 0.105, level >= 11 ? 0 : 1);
  }
  faceBox(b, T.TRAVERTINE_TRIM, 0, first - 0.164, 0.283, w, 0.164, 0.566, Face.all ^ Face.back, stone, at);
  faceBox(b, T.TRAVERTINE, 0, first, 0.49, w, 0.26, 0.109, Face.standing, stone, at);
  for (const sign of [-1, 1]) {
    const u = sign * (rear.w / 2 - 0.138);
    faceBox(b, T.FLUTED_TRAVERTINE, u, base, 0.054, 0.22, (first - base) * 2 - 0.14,
      0.108, Face.sides ^ Face.back, stone, at);
    if (level >= 8 || sign === -1) ivy(b, at, u - sign * 0.206, base, (first - base) * 1.19, level >= 11);
  }
}

function band(b: MeshComposer, side: Facade, top: number, h: number, depth: number) {
  faceBox(b, T.TRAVERTINE_TRIM, 0, top - h, depth / 2, side.span, h, depth,
    Face.front | Face.top, stone, side.at);
}

function reception(s: Site, p: Plan, inside: number, y: number, eave: number, wingTop: number, level: number) {
  const { body: b, detail } = s, first = (eave + y) / 2;
  for (const side of facades(p)) {
    const front = side.side === "south", rear = side.side === "north";
    const face = front ? { ...side, span: inside } : side;
    // Inside, set doors and windows between the two gallery decks. The
    // exterior reception rooms retain the taller floor-to-floor height.
    const split = front ? (y + wingTop) / 2 : first;
    const upper = front && level >= 9 ? wingTop : eave;
    const count = front ? 3 : rear ? (level >= 8 ? 5 : 3) : 2;
    const kind = front ? "court" : rear ? "hall" : "flank";
    if (detail === 2) distantWall(b, face, districts[s.style].wall, y, eave);
    else {
      elevation(s, face, y, split, count, false, kind);
      elevation(s, face, split, upper, count, true, kind);
      if (upper < eave) {
        distantWall(b, face, districts[s.style].wall, upper, eave);
        if (!detail) {
          faceBox(b, T.LAPIS_FRIEZE, 0, eave - 0.39, 0.038, inside, 0.247, 0.076, Face.front, stone, side.at);
          if (level >= 11)
            for (const i of [-1, 0, 1])
              stripedAwning(b, side.at, i * inside / 3, upper + 0.58, inside / 3 - 0.065, 0.75, 0xd8ad6b);
        }
      }
    }
    if (!detail) {
      band(b, face, eave, 0.143, 0.092);
      if (!rear && !front) band(b, face, first, 0.078, 0.063);
    }
    if (detail === 2 && rear)
      faceBox(b, T.TRAVERTINE_TRIM, 0, eave - 0.143, 0.047, face.span, 0.143, 0.094, Face.front, stone, face.at);
    if (!front) continue;
    // Fill the wall between each leaner wing gable and the full-height hall.
    const span = (p.w - inside) / 2;
    for (const dir of [-1, 1]) {
      const at = frame(dir * (inside + span) / 2, p.z + p.d / 2);
      distantWall(b, { ...side, at, span }, districts[s.style].wall, wingTop, eave);
    }
  }
  loggia(s, p, y, first, level);
}

function sideWing(s: Site, p: Plan, dir: number, base: number, first: number, top: number, level: number) {
  const { body: b, detail } = s;
  const outside = dir > 0 ? "east" : "river";
  for (const side of facades(p)) {
    if (side.side === "north") continue;
    if (side.side === "south") {
      elevation(s, side, first, top, 1, true, "flank");
      if (!detail && level >= 8 && (level < 10 || dir > 0 && level >= 11))
        stripedAwning(b, side.at, 0, top - 0.28, 1.12, 0.36, districts[s.style].stripe);
    } else {
      const kind = side.side === outside ? "flank" : "inner";
      if (detail === 2) distantWall(b, side, districts[s.style].wall, base, top);
      else {
        elevation(s, side, base, first, 1, false, kind);
        elevation(s, side, first, top, 1, true, kind);
      }
      if (!detail && kind === "flank") {
        band(b, side, first, 0.078, 0.063);
        const u = dir * (side.span / 2 - 0.105);
        faceBox(b, T.FLUTED_TRAVERTINE, u, base, 0.061, 0.21, top - base - 0.14,
          0.122, Face.sides ^ Face.back, stone, side.at);
      }
    }
    if (!detail && (level < 9 || side.side === "south" || side.side === outside))
      band(b, side, top, 0.14, 0.098);
  }
  roofRange(s, p, top, top + districtForms[s.style].rise, { cross: true, abutsRear: true, compact: true, narrow: true,
    fascia: true, crimson: level >= 9, over: 0.158 });
}

function gardenTerrace(s: Site, p: Plan, dir: number, base: number, first: number, level: number) {
  const { body: b, detail } = s;
  const deck = first + 0.086;
  for (const side of facades(p)) {
    if (side.side === "north") continue;
    const front = side.side === "south", outside = side.side === (dir > 0 ? "east" : "river");
    if (front || outside) {
      elevation(s, side, base, first, 1, false, "garden");
      if (!detail) band(b, side, first, 0.136, 0.09);
    } else distantWall(b, side, T.TRAVERTINE, base, first);
  }
  terrace(b, p, first, detail);
  if (level >= 10 && dir < 0) tholos(s, p.x, p.z, deck, 0.95 + (level - 10) * 0.025);
  if (detail) return;
  if (dir > 0 || (level >= 5 && level < 10))
    arbor(b, p.x, p.z, deck, p.w - 0.58, p.d - 0.5, level < 5 ? 1.09 : 1.41, level < 11);
  else if (level < 5) cypress(b, p.x, p.z, deck, 1.61);
  const front = p.z + p.d / 2;
  cypress(b, dir * (Math.abs(p.x) + p.w / 2 - 0.26), front + 0.14, base, level >= 8 ? 2.18 : 1.6);
  if (level === 8 || level >= 11) ivy(b, frame(p.x, front), -dir * (p.w / 2 - 0.165), base, first - base, true);
}

function courtGarden(b: Site["body"], court: Plan, y: number, level: number) {
  for (const sign of [-1, 1]) {
    const x = sign * (court.w / 2 - 0.235), z = court.z + 0.49;
    faceBox(b, T.TRAVERTINE, x, y, z, 0.36, 0.127, 0.75);
    b.lobe(x, y + 0.172, z, 0.202, 0.198, 0.398, 0x659048);
    if (level >= 8) {
      b.lobe(x, y + 0.218, z - 0.18, 0.176, 0.22, 0.219, 0x557c3f);
      b.lobe(x, y + 0.209, z + 0.21, 0.171, 0.196, 0.205, 0x759845);
    }
    if (level >= 11) cypress(b, x, court.z - 0.735, y, 1.76);
  }
}

/** Two occupied floors on a U plan. The portico stays low enough for oblique
 * views of the water, while the drum and copper vault account for the skyline. */
export function buildPeristyleHouse(level: number, style: ResidenceStyle = 0) {
  const spec = villas[Math.max(level, 3) - 3];
  if (!spec || level < 1) throw new RangeError("Unknown great house tier " + level);
  const [size, height, hallDepth, eave, dome] = spec;
  const atrium = level < 5, imperial = level >= 9, portico = level >= 10;
  const base = level >= 11 ? 0.472 : 0.141;
  const w = size - 0.49, back = -size / 2 + 0.64, front = size / 2 - 0.7;
  const rear = { x: 0, z: back + hallDepth / 2, w, d: hallDepth };
  const junction = back + hallDepth;
  const wingW = portico ? 2.24 : atrium ? 1.59 : 1.76;
  const gardenD = portico ? 2.26 : atrium ? 1.23 : 1.56;
  const inside = w - 2 * wingW, wingD = front - junction - gardenD;
  const wingTop = eave - (atrium ? 0.87 : imperial ? 1.26 : 1.03);
  const first = (base + wingTop) / 2;
  const poolZ = level >= 11 ? 0.964 : 0.817;
  const start = junction + rearWalk, end = front - 0.92;
  const court = { x: 0, z: (start + end) / 2, w: inside - 2 * sideWalk, d: end - start };
  const asset = residentialBundle(level <= 3 ? "greatHouse" : "greatHouseL" + level,
    { width: size, depth: size, height }, style, s => {
      const { body: b, detail } = s;
      podium(s, size, base, level);
      reception(s, rear, inside, base, eave, wingTop, level);
      const ridge = dome ? eave + 0.6 + (level - 9) * 0.093 : height;
      roofRange(s, rear, eave, ridge, { compact: true, narrow: true, fascia: true,
        over: 0.186, crimson: imperial });
      if (dome) receptionDome(s, rear.z, eave, ridge, height, dome);
      for (const dir of [-1, 1]) {
        const x = dir * (w - wingW) / 2;
        sideWing(s, { x, z: junction + wingD / 2, w: wingW, d: wingD }, dir, base, first, wingTop, level);
        gardenTerrace(s, { x, z: front - gardenD / 2, w: wingW, d: gardenD }, dir, base, first, level);
      }
      gardenGate(s, inside, front + (portico ? 0.08 : -0.043), base, portico ? 1.71 : 1.82, portico);
      const pool = level <= 3 ? 0.737 : imperial ? 0.94 : 0.852;
      if (detail === 2) {
        faceBox(b, T.COURTYARD, 0, base, poolZ, pool * 1.6, 0.18, pool * 1.6, Face.top, 0x44baba);
        return;
      }
      if (level === 4) {
        faceBox(b, T.TRAVERTINE_TRIM, 0, base, poolZ, 2 * pool + 0.21, 0.092, 2 * pool + 0.21);
        impluvium(b, poolZ, base + 0.092, pool, 0, detail);
      } else impluvium(b, poolZ, base, pool, imperial ? 2 : atrium ? 0 : 1, detail);
      peristyle(s, court, base, first - base, imperial ? 2 : 1, level >= 11, true);
      if (!detail) courtGarden(b, court, base, level);
    });
  for (const lod of [asset, asset.lod1, asset.lod2]) finishVilla(lod.body);
  return asset;
}
