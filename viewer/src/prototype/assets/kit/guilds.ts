import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { PALETTE, TEX_LAYER as T, type Point } from "../builder";
import type { AssetBundle } from "../types";
import { addRomanArch, facades, stripedAwning, type Plan } from "./facade";
import {
  bronze,
  cylindricalShaft,
  Face,
  faceBox,
  frame,
  gilt,
  quad,
  radial,
  rectUV,
  stone,
  type Frame,
} from "./geometry";
import {
  banner,
  baseStone,
  brick,
  civic,
  clay,
  column,
  course,
  cupola,
  fenestrate,
  fountain,
  marble,
  portico,
  stairFlight,
  templeRoof,
  topiary,
  trim,
  turned,
  type CivicSite,
} from "./citadel";

const halls = [
  [8, 7.6, 5.8],
  [8.8, 8, 6.8],
  [9.6, 8.6, 7.8],
  [9.4, 8.8, 9.2],
  [9.5, 8.9, 10],
  [9.6, 9, 10.45],
  [9.6, 9, 10.9],
  [9.6, 9.1, 11.35],
  [9.7, 9.15, 11.8],
  [9.8, 9.2, 12.25],
  [9.8, 9.6, 12.7],
  [10.2, 9.9, 13.15],
] as const;

export function loggia(
  s: CivicSite,
  at: Frame,
  span: number,
  y: number,
  top: number,
  n: number,
  r = 0.133,
  rich = false,
) {
  const { b, lod } = s,
    pitch = span / n,
    cap = top - 0.13,
    spring = cap - pitch * 0.5 - 0.087;
  for (let i = 0; i <= n; i++) {
    const u = pitch * (i - n / 2),
      [x, , z] = at(u, 0, 0);
    if (lod === 2) {
      if (!i || i === n || i === 2)
        cylindricalShaft(b, T.FLUTED_TRAVERTINE, x, z, y, top, r, r, marble, 0, 4);
    } else {
      if (rich) column(s, x, z, y, spring, r);
      else {
        cylindricalShaft(b, T.FLUTED_TRAVERTINE, x, z, y, spring, r, r * 0.91, marble, 0, lod ? 5 : 7);
        if (!lod)
          faceBox(
            b,
            trim,
            u,
            spring - 0.119,
            0,
            r * 2.58,
            0.119,
            r * 2.58,
            Face.sides | Face.bottom,
            marble,
            at,
          );
      }
      if (i < n) addRomanArch(b, at, u + pitch / 2, spring, cap, pitch, r * 2.28, lod ? 3 : 5);
    }
  }
  if (lod !== 2) faceBox(b, trim, 0, cap, 0, span + r * 2.48, 0.13, r * 2.7, Face.all, marble, at);
}

function parapet(s: CivicSite, at: Frame, span: number, y: number) {
  const { b, lod } = s;
  if (lod) return;
  const n = Math.ceil(span / 0.48);
  for (let j = 0; j <= n; j++) {
    const [x, , z] = at(span * (j / n - 0.5), y, 0);
    cylindricalShaft(b, trim, x, z, y, y + 0.468, j % 4 ? 0.059 : 0.086, 0.058, marble, 0, 4);
  }
  faceBox(b, trim, 0, y + 0.468, 0, span + 0.16, 0.103, 0.181, Face.all, marble, at);
}

// A flared stone surround runs from inside the backing masonry to the
// projecting lip and returns to the pane. No unconnected window cards.
function framedLight({ b, lod }: CivicSite, at: Frame, y: number, w: number, h: number, door = false) {
  const ring = (margin: number, z: number): Point[] => [
    at(-w / 2 - margin, y, z),
    at(w / 2 + margin, y, z),
    at(w / 2 + margin, y + h + margin, z),
    at(-w / 2 - margin, y + h + margin, z),
  ];
  const back = ring(0.086, -0.072),
    pane = ring(0, 0.067),
    lip = lod === 2 ? pane : ring(0.024, 0.146);
  for (let i = door ? 1 : 0; i < 4; i++) {
    const j = (i + 1) % 4;
    quad(b, trim, [back[i]!, back[j]!, lip[j]!, lip[i]!], marble);
    if (lod !== 2) quad(b, trim, [lip[i]!, lip[j]!, pane[j]!, pane[i]!], stone);
  }
  quad(
    b,
    door ? T.CEDAR_DOOR : T.WINDOW_GLASS,
    [pane[0]!, pane[1]!, pane[2]!, pane[3]!],
    door ? 0x79402b : PALETTE.windowGlass,
    rectUV(door ? 0 : 64, 0, door ? 1 : 65, 1),
  );
}

function apse(s: CivicSite, x: number, z: number, r: number, y: number, top: number) {
  const { b, roof, lod } = s,
    n = lod === 2 ? 6 : lod ? 10 : 16,
    cap = top - r * 0.48;
  if (r > 1.08) {
    // The diameter is buried in the nave. End the barrel and tiled half dome
    // there so that neither cuts through the portico or the gallery above it.
    const bays = lod === 2 ? 4 : lod ? 6 : 8;
    const arc = (i: number, h: number, radius = r) =>
      radial(x, z, Math.PI * (0.5 + i / bays), h, radius);
    for (let i = 0; i < bays; i++) {
      const eave = lod ? r : r + 0.106;
      quad(b, T.ROMAN_BRICK, [arc(i, y), arc(i + 1, y), arc(i + 1, cap), arc(i, cap)], brick);
      if (!lod) {
        quad(b, trim, [arc(i, cap - 0.21), arc(i + 1, cap - 0.21),
          arc(i + 1, cap, eave), arc(i, cap, eave)], marble);
        const [px, , pz] = arc(i, y);
        if (i > 0 && i % 2 === 0)
          framedLight(s, frame(px, pz, Math.PI * (0.5 + i / bays)), y + (cap - y) * 0.33,
            r * 0.244, (cap - y) * 0.46);
      }
      roof.face(clay, arc(i, cap, eave), arc(i + 1, cap, eave), [x, top, z], undefined, T.TERRACOTTA_OCHRE);
    }
    return;
  }
  cylindricalShaft(
    b,
    top < 4 ? T.OCHRE_STUCCO : T.ROMAN_BRICK,
    x,
    z,
    y,
    cap,
    r,
    r,
    top < 4 ? 0xf3d7ab : brick,
    0,
    n,
    3,
  );
  if (!lod) {
    cylindricalShaft(b, trim, x, z, cap - 0.185, cap, r + 0.048, r + 0.107, marble, 0, n);
    for (const k of [-1, 0, 1]) {
      const a = Math.PI + k * 0.7854,
        at = frame(x + Math.sin(a) * r, z + Math.cos(a) * r, a);
      framedLight(s, at, y + (cap - y) * 0.34, 0.35, (cap - y) * 0.46 - 0.094);
    }
  }
  turned(
    roof,
    x,
    z,
    [
      [r + (lod ? 0 : 0.107), cap],
      [r * 0.71, cap + r * 0.318],
      [0, top],
    ],
    n,
    T.TERRACOTTA_OCHRE,
    clay,
    false,
  );
}

function belfry(s: CivicSite, x: number, z: number, w: number, y: number, h: number, triple: boolean) {
  const { b, roof, lod } = s,
    peak = h - w * 0.325,
    foot = peak - w * 0.96;
  const p = { x, z, w, d: w },
    opening = lod === 2 ? peak : foot;
  course(b, p, y, opening - y, 0, T.ROMAN_BRICK, brick, Face.sides);
  if (lod !== 2) {
    course(b, p, foot, 0.155, 0.103);
    course(b, p, peak - 0.148, 0.148, 0.14);
    const floors = 3;
    for (const f of facades(p)) {
      for (let j = 0; j < floors; j++) {
        const door = f.side === "south" && !j;
        const v = door ? y : y + ((foot - y) * (j + 0.435)) / floors;
        const span = door ? 0.84 : 0.326,
          high = door ? 1.57 : 0.72;
        framedLight(s, f.at, v, span, high, door);
      }
      const n = triple ? 3 : 1,
        pitch = (w - 0.52) / n,
        cap = peak - 0.148,
        spring = cap - pitch * 0.5 - 0.11;
      const at: Frame = (u, v, t) => f.at(u, v, t - 0.13);
      for (let i = 0; i < n; i++) {
        addRomanArch(b, at, (i + 0.5 - n / 2) * pitch, spring, cap, pitch, 0.26, lod ? 3 : 7);
        if (i > 0) {
          const [cx, , cz] = at((i - n / 2) * pitch, 0, 0);
          cylindricalShaft(b, T.FLUTED_TRAVERTINE, cx, cz, foot + 0.155, spring, 0.114, 0.105, stone, 0, 6);
        }
      }
    }
    for (const i of [-1, 1])
      for (const j of [-1, 1])
        faceBox(
          b,
          trim,
          x + (i * (w - 0.26)) / 2,
          foot + 0.155,
          z + (j * (w - 0.26)) / 2,
          0.26,
          peak - 0.303 - foot,
          0.26,
          Face.sides,
          marble,
        );
    if (!lod) {
      for (const k of [-1, 1])
        for (const j of [-1, 1]) {
          const cx = x + k * (w / 2 - 0.034),
            cz = z + j * (w / 2 - 0.034);
          faceBox(b, trim, cx, y, cz, 0.161, foot - y, 0.161, Face.sides, marble);
          for (let i = 0; i < floors; i++)
            faceBox(
              b,
              trim,
              cx,
              y + ((foot - y) * (i + 0.08)) / floors,
              cz,
              0.236,
              0.214,
              0.236,
              Face.all,
              marble,
            );
        }
      for (const k of [1 / 3, 2 / 3]) course(b, p, y + (foot - y) * k, 0.105, 0.131);
      turned(
        b,
        x,
        z,
        [
          [w * 0.239, peak - w * 0.88],
          [w * 0.255, peak - w * 0.79],
          [w * 0.169, peak - w * 0.69],
          [w * 0.124, peak - w * 0.42],
          [w * 0.055, peak - 0.144],
        ],
        10,
        T.VERDIGRIS,
        0xc78941,
      );
      turned(
        b,
        x,
        z,
        [
          [0, peak - w * 0.875],
          [w * 0.076, peak - w * 0.84],
          [w * 0.034, peak - w * 0.75],
        ],
        8,
        T.VERDIGRIS,
        bronze,
      );
    }
  }
  const half = w * 0.5 + 0.14;
  for (let i = 0; i < 4; i++) {
    const at = frame(x, z, (i * Math.PI) / 2);
    roof.face(
      clay,
      at(-half, peak, half),
      at(half, peak, half),
      at(0, h, 0),
      undefined,
      T.TERRACOTTA_CRIMSON,
      {
        uv: [
          [0, 0.86],
          [1, 0.86],
          [0.5, 0],
        ],
      },
    );
  }
  if (lod === 2) {
    course(b, p, peak - 0.12, 0.12, 0.14);
    for (const f of facades(p)) framedLight(s, f.at, foot + 0.22, w * 0.445, w * 0.68);
    course(b, p, foot, 0.129, 0.081, trim, marble, Face.sides);
  }
}

// The front portico is the crossbar of the U. The two tiled walks end
// short of the street, leaving a clear path on either side of the basin.
function fountainCourt(s: CivicSite, x: number, back: number, front: number, y: number, span: number, h: number) {
  const { b, lod } = s,
    z = (back + front) / 2,
    len = front - back,
    width = Math.min(span * 0.188, 1.14),
    r = Math.min(len * 0.31, span * 0.168),
    cap = y + h;
  for (const k of [-1, 1]) {
    const cx = x + k * (span - width) / 2,
      wing = { x: cx, z, w: width, d: len };
    if (lod === 2) {
      faceBox(b, trim, cx, y, z, width * 0.67, h, len, Face.sides, marble);
    } else {
      const row = len - width * 0.34;
      loggia(s, frame(cx + k * width * 0.29, z, k * Math.PI / 2), row, y, cap, 3, width * 0.101);
      for (let i = 0; i <= 3; i++)
        cylindricalShaft(b, T.FLUTED_TRAVERTINE, cx - k * width * 0.29, z + row * (i / 3 - 0.5),
          y, cap, width * 0.121, width * 0.106, marble, 0, lod ? 5 : 8);
      course(b, wing, cap, width * 0.131);
    }
    const eave = cap + (lod === 2 ? 0 : width * 0.131);
    templeRoof(s, wing, eave, eave + width * 0.34, false, false);
  }
  if (lod === 2) {
    cylindricalShaft(b, trim, x, z, y, y + r * 0.39, r, r, marble, Face.top, 6);
    return;
  }
  fountain(b, x, z, y, r, true);
  // A second pool sits inside the raised tazza, just below the spout.
  turned(b, x, z, [[r * 0.36, y + r * 1.02], [0, y + r * 0.995]], 10, T.COURTYARD, 0x43cfd0);
}

function merchantHall(s: CivicSite, level: number, w: number, d: number, h: number) {
  const { b, lod } = s,
    y = 0.19,
    early = level <= 3,
    grand = level >= 8,
    bourse = level >= 11,
    tower = level >= 5;
  const deck = { x: 0, z: 0, w, d };
  course(b, deck, 0, y, 0, grand ? T.MARBLE_POLYCHROME : baseStone);
  // Reserve the entire square campanile before laying out the nave and its apse.
  const tw = tower ? h / 3.35 : 0,
    x = tower ? -tw / 2 - 0.155 : 0,
    aisle = tower ? w - tw - 0.79 : early ? w * 0.836 + 0.136 : w * 0.622 + 1.75,
    naveWidth = tower ? aisle - 0.92 : w * (early ? 0.836 : 0.622),
    radius = tower ? naveWidth * 0.455 : Math.min(d * 0.118, 1.08);
  const rear = tower ? -d / 2 + radius + 0.31 : -d * (early ? 0.348 : 0.3345),
    face = d * (grand ? 0.073 : tower ? 0.257 : early ? 0.286 : 0.2425),
    z = (rear + face) / 2,
    nave = { x, z, w: naveWidth, d: face - rear },
    porch = face + 0.752;
  const floor = y + (h - y) * (early ? 0.425 : level === 4 ? 0.399 : grand ? 0.267 : 0.308);
  const eave = early ? h - 1.23 : level === 4 ? h - 1.64 : h * (grand ? 0.49 : 0.594);
  const lower = { ...nave, w: aisle, d: nave.d + 0.086 };
  const canopy = { x, z: z + 0.339, w: aisle + 0.196, d: nave.d + 1.049 };
  fenestrate(s, lower, y, floor - 0.186, baseStone, 3, early ? 3 : 2, tower ? "front" : true, !lod);
  course(b, canopy, floor - 0.186, 0.186);
  const front = frame(x, porch);
  loggia(s, front, aisle - 0.221, y, floor - 0.186, early ? 3 : 5, 0.136, grand);
  if (early && !lod) {
    for (const k of [-1, 1])
      stripedAwning(b, front, (k * (aisle - 0.221)) / 3, floor - 0.67, aisle * 0.256, 0.491);
  }
  const high = early ? { ...nave, z: z + 0.326, d: nave.d + 0.786 } : nave;
  fenestrate(
    s,
    high,
    floor,
    eave - 0.192,
    early ? T.CREAM_STUCCO : T.TRAVERTINE,
    3,
    grand ? 2 : 3,
    false,
    !early,
    early,
  );
  course(b, high, eave - 0.192, 0.192, 0.135);
  if (lod === 2 && !early && !bourse)
    for (const k of [-1, 1])
      faceBox(b, trim, x + k * (aisle / 2 - 0.117), y, porch - 0.48, 0.283, floor - y, 0.31, Face.sides);
  if (!early) {
    parapet(s, frame(x, porch + 0.048), aisle - 0.26, floor);
    if (!lod) for (const k of [-1, 1]) topiary(b, x + k * (aisle * 0.5 - 0.298), porch - 0.486, floor, 1.34);
    if (!lod)
      for (const k of [-1, 1]) {
        const flank = frame(x + k * (aisle * 0.5 - 0.127), z, (k * Math.PI) / 2);
        parapet(s, flank, nave.d - 0.58, floor);
        if (grand) {
          const at = frame(x + k * (nave.w * 0.5 + 0.303), z, (k * Math.PI) / 2);
          loggia(s, at, nave.d - 0.504, floor, eave - 0.192, 3, 0.123);
        }
      }
    if (grand) loggia(s, frame(x, porch - 0.138), aisle - 0.56, floor, eave - 0.192, 5, 0.119);
  }
  apse(s, x, rear, radius, y, early ? floor + 0.43 : floor + 1.3);
  if (grand) {
    const r = nave.w * 0.364;
    const crown = { ...canopy, w: aisle + 0.09 };
    course(b, crown, eave, 0.197, 0, T.MARBLE_POLYCHROME);
    cylindricalShaft(b, T.TRAVERTINE, x, z, eave + 0.197, eave + 0.614, r, r, marble, 0, lod ? 10 : 20);
    cupola(s, x, z, eave + 0.614, eave + (bourse ? 3.15 : 2.08), r + 0.094, true, bourse);
    if (level >= 9) {
      fountainCourt(s, x, porch + 0.25, d / 2 - 0.23, y, aisle, floor - y - 0.55);
    } else {
      if (lod !== 2) fountain(b, x, d * 0.31, y, 0.799, true);
      else faceBox(b, trim, x, y, d * 0.31, 1.44, 0.26, 1.44, Face.standing, marble);
      if (!lod) for (const k of [-1, 1]) banner(b, x + k * 1.782, d * 0.39, y, 2.38);
    }
  } else {
    templeRoof(
      s,
      { ...high, w: high.w + 0.33, d: high.d + 0.312 },
      eave,
      early || !tower ? h : eave + 1.42,
      early,
    );
  }
  if (tower) belfry(s, w / 2 - tw / 2 - 0.236, -d / 2 + tw / 2 + 0.32, tw, y, h, bourse);
}

export function buildCivicBasilica(level: number) {
  const lot = halls[level - 1];
  if (!lot) throw new RangeError("Guild tier " + level);
  const [w, d, h] = lot;
  return civic("guildHallL" + level, w, d, h, (s) => merchantHall(s, level, w, d, h));
}

type Exchange = "megaGuild" | "citadelGuild" | "apexZiggurat";
export function buildImperialExchange(id: Exchange) {
  const apex = id === "apexZiggurat",
    small = id === "megaGuild";
  const w = small ? 6 : apex ? 9.4 : 7.8,
    h = small ? 6.8 : apex ? 15.2 : 11.4;
  let standard: AssetBundle["animated"];
  const bundle = civic(id, w, w, h, (s) => {
    const { b, lod } = s,
      deck = 0.144,
      rise = apex ? 0.215 : 0.28;
    const steps = apex ? 3 : 1;
    course(b, { x: 0, z: 0, w, d: w }, 0, deck, 0, T.MARBLE_POLYCHROME);
    for (let i = 0; i < steps; i++) {
      const d = w * (0.802 + (steps - 1 - i) * 0.032),
        y = deck + i * rise;
      const p = { x: 0, z: -w * 0.048, w: w * (0.9 - i * 0.088), d };
      course(b, p, y, rise - 0.096, 0, baseStone);
      course(b, p, y + rise - 0.096, 0.096, 0.073, i === steps - 1 ? T.MARBLE_POLYCHROME : trim);
      if (!lod)
        for (const f of facades(p)) {
          const n = Math.floor(f.span / 1.16);
          for (let j = 0; j < n; j++) {
            const u = f.span * ((j + 0.5) / n - 0.5);
            if (f.side === "south" && Math.abs(u) < w * 0.19) continue;
            faceBox(b, trim, u, y, 0.064, 0.186, rise - 0.096, 0.128, Face.sides, marble, f.at);
          }
        }
    }
    const y = deck + steps * rise,
      z = -w * 0.12,
      span = w * (apex ? 0.557 : 0.684);
    const p = { x: 0, z, w: span * 0.757, d: w * 0.291 };
    const cap = h * (apex ? 0.55 : 0.607),
      floor = y + (cap - y) * 0.51;
    const face = z + p.d * 0.5 + w * 0.083;
    const stairTop = w * 0.353 + 0.073;
    stairFlight(s, {
      at: frame(0, stairTop),
      y: deck,
      rise: y - deck,
      run: Math.min((y - deck) * 1.88, w * 0.475 - stairTop),
      width: w * 0.306,
    });
    for (const j of [0, 1]) {
      const v = j ? floor : y,
        top = j ? cap : floor;
      fenestrate(s, p, v, top - 0.119, j ? T.ROMAN_BRICK : T.TRAVERTINE, 3, 2, j ? false : "front", true);
      course(b, p, top - 0.119, 0.119, 0.085);
    }
    portico(s, frame(0, face), span * 0.889, y, cap, 6, w * 0.021, true);
    apse(s, 0, -w * 0.218, p.w * 0.432, y, floor + w * 0.105);
    fountainCourt(s, 0, face, w * 0.332, y, span, w * 0.216);
    if (lod !== 2)
      for (const k of [-1, 1]) {
        const at = frame(k * span * 0.4445, z - w * 0.029, (k * Math.PI) / 2);
        portico(s, at, p.d * 0.937, y, cap, small ? 3 : 4, w * 0.018, true);
      }
    const roofPlan = { x: 0, z, w: span + 0.122, d: (face - z) * 2 + 0.315 };
    course(b, roofPlan, cap, 0.214);
    templeRoof(
      s,
      { ...roofPlan, z: face - w * 0.057, d: w * 0.181 },
      cap + 0.214,
      cap + w * 0.141,
      true,
      false,
    );
    const r = span * 0.366,
      cz = z - w * 0.054,
      spring = cap + (h - cap) * 0.342;
    cylindricalShaft(b, baseStone, 0, cz, cap + 0.214, spring, r, r, marble, 0, lod === 2 ? 10 : 24, 5);
    if (!lod)
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6,
          at = frame(r * Math.sin(a), cz + r * Math.cos(a), a);
        framedLight(s, at, cap + 0.342, r * 0.275, spring - cap - 0.53);
        const angle = a + Math.PI / 12;
        cylindricalShaft(
          b,
          T.FLUTED_TRAVERTINE,
          r * Math.sin(angle),
          cz + r * Math.cos(angle),
          cap + 0.214,
          spring,
          0.078,
          0.073,
          marble,
          0,
          8,
        );
      }
    cupola(s, 0, cz, spring, h, r + 0.087, !apex, true, true);
    if (!lod) {
      for (const k of [-1, 1]) topiary(b, k * w * 0.308, -w * 0.398, y, w * 0.22, false);
      if (small)
        turned(
          b,
          -w * 0.404,
          w * 0.28,
          [
            [0.124, y],
            [0.134, y + 0.099],
            [0.089, y + 0.151],
            [0.069, y + 0.178],
            [0.051, y + 0.201],
          ],
          12,
          T.VERDIGRIS,
          gilt,
        );
      if (small) standard = banner(b, -w * 0.404, w * 0.28, y, 1.77, true);
    }
  });
  if (standard) bundle.animated = standard;
  // The repeated column orders on the compact exchange share many identical
  // corner attributes. Weld within material and normal seams for instancing.
  if (small) {
    const source = bundle.body;
    bundle.body = mergeVertices(source);
    bundle.body.addEventListener("dispose", () => source.dispose());
  }
  return bundle;
}
