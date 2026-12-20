import { MeshComposer, TEX_LAYER as T } from "../builder";
import {
  Face, beam, bronze, crimson, cylindricalColumn, faceBox, frame, gilt, ochre, quad, shade, stone,
  type Detail, type Frame,
} from "./geometry";
import {
  addRomanArch,
  archedPortal,
  archedWindow,
  cargoDoor,
  cornerQuoins,
  facades,
  recessedWindow,
  romanArcade,
  shutteredWindow,
  stoneStair,
  stripedAwning,
  wall,
  type Facade,
  type Plan,
} from "./facade";
import { overhangingGableRoof } from "./roofs";
import { amphora, hoopedBarrel, woodenCrate, quayTop, type HarborTier } from "./wharf";

interface Hall extends Plan {
  wing?: boolean;
  outer: "north" | "south";
}

export function ranges(tier: HarborTier): Hall[] {
  switch (tier) {
    case 1:
      return [{ x: 1.04, z: -0.49, w: 5.12, d: 3.64, outer: "south" }];
    case 4:
      return [{ x: 1.28, z: -0.49, w: 5.31, d: 3.82, outer: "south" }];
    case 7:
      return [
        { x: 1.46, z: -1.72, w: 5.1, d: 2.79, outer: "north" },
        { x: 2.55, z: 1.575, w: 2.65, d: 2.8, wing: true, outer: "south" },
      ];
    case 10:
    case 12: {
      const imperial = tier === 12;
      const w = imperial ? 5.5 : 5.18, d = imperial ? 2.29 : 2.16;
      const z = passagePlan(tier).d / 2 + d / 2;
      return [
        { x: 1.48, z: -z, w, d, outer: "north" },
        { x: 1.48, z, w, d, outer: "south" },
      ];
    }
  }
}

function loggia(
  b: MeshComposer,
  { span, at }: Facade,
  floor: number,
  belt: number,
  top: number,
  bays: number,
  detail: Detail,
  upper: boolean,
  arched: boolean,
  dye?: number,
) {
  const projection = 0.76,
    length = span - 0.1;
  const outer: Frame = (u, y, v) => at(u, y, v + projection);
  const pitch = (length - 0.24) / bays;
  const order = (base: number, head: number) => {
    for (let i = 0; i <= bays; i++) {
      const [x, , z] = outer(pitch * (i - bays / 2), 0, 0);
      cylindricalColumn(b, x, z, base, head, 0.094, detail);
    }
  };
  if (arched) romanArcade(b, outer, length, floor, belt, bays, 0.24, detail);
  else order(floor, belt);
  const entablature = (y: number, inset: number) =>
    faceBox(
      b,
      T.TRAVERTINE,
      0,
      y,
      (0.978 + inset) / 2,
      span - 0.04,
      0.16,
      0.978 - inset,
      Face.all ^ Face.back,
      stone,
      at,
    );
  entablature(belt, 0.18);
  if (upper) {
    order(belt + 0.16, top - 0.14);
    if (!detail) {
      beam(
        b,
        outer(-length / 2 + 0.1, belt + 0.565, 0),
        outer(length / 2 - 0.1, belt + 0.565, 0),
        0.044,
        T.VERDIGRIS,
        bronze,
      );
      for (let i = 0; i < bays; i++)
        for (const offset of [-0.18, 0.18]) {
          const u = (i + 0.5 - bays / 2 + offset) * pitch;
          beam(b, outer(u, belt + 0.16, 0), outer(u, belt + 0.565, 0), 0.035, T.VERDIGRIS, bronze);
        }
    }
  }
  if (dye && !detail) {
    const cloth: Frame = (u, y, v) => outer(u, y, v + 0.205);
    const projection = span > 5 ? (upper ? 0.292 : 0.39) : 0.54;
    stripedAwning(b, cloth, 0, belt + (upper ? 0.095 : 0.15), span - 0.26, projection, dye);
  }
}

export function eaveHeight(tier: HarborTier, wing = false) {
  switch (tier) {
    case 1:
      return 3.71;
    case 4:
      return 4.94;
    case 7:
      return wing ? 5.06 : 5.42;
    case 10:
      return 5.69;
    case 12:
      return 5.96;
  }
}

export function eavePlan(tier: HarborTier, hall: Hall) {
  const porch = tier >= 7 ? 0.9 : 0,
    gallery = tier >= 10 || hall.wing ? 0.9 : 0;
  return {
    x: hall.x - porch / 2,
    z: hall.z + ((hall.outer === "north" ? -1 : 1) * gallery) / 2,
    w: hall.w + porch,
    d: hall.d + gallery,
  };
}

/** A spread-wing aquila in low relief, contained within the terracotta tympanum. */
function bronzeEagle(b: MeshComposer, at: Frame, y: number) {
  const p = (u: number, h: number, depth = 0.06) => at(u, y + h, depth);
  for (const sign of [-1, 1]) {
    const wing = (u: number, h: number, depth?: number) => p(u * sign, h, depth);
    for (let i = 0; i < 3; i++) {
      const tip = wing(0.55 - i * 0.065, 0.285 - i * 0.08);
      const root = wing(0.075, 0.155 - i * 0.035, 0.118);
      const shoulder = wing(0.055, 0.336 - i * 0.055, 0.114);
      b.face(i === 0 ? gilt : 0xc98e42, root, sign > 0 ? tip : shoulder, sign > 0 ? shoulder : tip,
        undefined, T.VERDIGRIS);
    }
  }
  quad(b, T.VERDIGRIS, [p(-0.115, 0.036), p(0.115, 0.036), p(0.048, 0.18, 0.14), p(-0.048, 0.18, 0.14)], gilt);
  quad(b, T.VERDIGRIS, [p(-0.048, 0.18, 0.14), p(0.048, 0.18, 0.14), p(0.09, 0.36), p(-0.09, 0.36)], gilt);
  quad(b, T.VERDIGRIS, [p(-0.056, 0.36), p(0.056, 0.36), p(0.11, 0.452), p(-0.037, 0.455)], gilt);
  b.face(gilt, p(0.068, 0.39), p(0.17, 0.39), p(0.11, 0.452), undefined, T.VERDIGRIS);
}

export function passagePlan(tier: HarborTier): Plan {
  return tier === 12 ? { x: 1.03, z: 0, w: 7.36, d: 2.38 } : { x: 1.03, z: 0, w: 7.06, d: 2.18 };
}

/** The full-depth vault is open from the quay to the road. Its side piers abut the two halls. */
export function customsPassage(b: MeshComposer, roof: MeshComposer, tier: HarborTier, detail: Detail) {
  const plan = passagePlan(tier), { x, w, d } = plan;
  const imperial = tier === 12, belt = 3.46;
  const top = eaveHeight(tier) + (imperial ? 0.57 : 0.26);
  const pier = 0.24, clear = d - 2 * pier, spring = belt - clear / 2 - 0.19;
  const axis = frame(x, 0, -Math.PI / 2);
  addRomanArch(b, axis, 0, spring, belt, clear, w, detail ? 4 : 10);
  for (const sign of [-1, 1]) {
    const z = sign * (d - pier) / 2;
    // Divide the barrel sides into masonry bays, with no concealed walls crossing the passage.
    for (let i = 0; i < 4; i++) {
      const px = x + w * ((i + 0.5) / 4 - 0.5);
      const ends = i === 0 ? Face.left : i === 3 ? Face.right : 0;
      faceBox(b, T.TRAVERTINE, px, quayTop, z, w / 4, spring - quayTop, pier, Face.front | Face.back | ends);
      faceBox(b, T.TRAVERTINE, px, spring, z, w / 4, belt - spring, pier, (sign > 0 ? Face.front : Face.back) | ends);
    }
  }
  faceBox(b, T.TRAVERTINE, x, belt, 0, w + 0.16, 0.16, d - 0.36, Face.standing);
  if (detail === 2) {
    for (const dir of [-1, 1])
      faceBox(b, T.TRAVERTINE, x, belt + 0.16, dir * d / 4, w, top - belt - 0.16, d / 2, Face.left | Face.right);
  } else {
    for (const dir of [-1, 1]) {
      const end = frame(x + dir * (w / 2 - 0.13), 0, dir * Math.PI / 2);
      if (imperial && !detail) bronzeEagle(b, frame(x + dir * w / 2, 0, dir * Math.PI / 2), top);
      for (const sign of [-1, 1]) {
        const [px, , pz] = end(sign * (clear / 2 - 0.105), 0, 0);
        cylindricalColumn(b, px, pz, belt + 0.16, top - 0.14, 0.115, detail, imperial);
        if (!detail) {
          faceBox(b, T.TRAVERTINE, sign * (d - pier) / 2, spring - 0.12, 0.14,
            pier + 0.13, 0.12, 0.36, Face.all, stone, end);
        }
      }
      if (!detail) {
        beam(b, end(-clear / 2, 4.24, 0), end(clear / 2, 4.24, 0), 0.065, T.VERDIGRIS, bronze);
        for (let i = -3; i <= 3; i++)
          beam(b, end(i * 0.19, belt + 0.16, 0), end(i * 0.19, 4.24, 0), 0.036, T.VERDIGRIS, bronze);
        faceBox(b, T.TRAVERTINE, 0, belt - 0.29, 0.185, 0.22, 0.285, 0.14, Face.standing, stone, end);
      }
      const office: Frame = (u, y, v) => end(u, y, v - 0.78);
      wall(b, { span: d, at: office, side: dir > 0 ? "east" : "river" }, T.CREAM_STUCCO,
        belt + 0.16, top - 0.14, [archedPortal(0, belt + 0.16, 1.04, top - belt - 0.57)], detail);
    }
  }
  faceBox(b, T.TRAVERTINE, x, top - 0.14, 0, w + 0.22, 0.14, d + 0.18, Face.all);
  // The raised clerestory closes both valleys below the master loggia's pediment.
  faceBox(b, T.TRAVERTINE, x, eaveHeight(tier) - 0.14, 0, w, top - eaveHeight(tier), d, Face.front | Face.back);
  overhangingGableRoof(b, roof, {
    plan, y: top, pitch: imperial ? 0.53 : 0.44, overhang: 0.21, detail, hideRafters: true,
    pediment: imperial ? T.TERRACOTTA : T.TRAVERTINE, tile: imperial ? T.TERRACOTTA_CRIMSON : T.TERRACOTTA,
  });
}

export function horrea(b: MeshComposer, roof: MeshComposer, tier: HarborTier, detail: Detail) {
  const early = tier === 1,
    grand = tier >= 7;
  const floor = quayTop + 0.29,
    belt = early ? 3.26 : tier === 4 ? 3.32 : 3.46;
  for (const hall of ranges(tier)) {
    const { x, z, w, d, wing, outer } = hall;
    const top = eaveHeight(tier, wing);
    const lower = early || tier === 4 ? T.OCHRE_STUCCO : tier === 7 ? T.CREAM_STUCCO : T.ROMAN_BRICK;
    const upper = tier === 4 || tier === 12 ? T.ROMAN_BRICK : tier === 7 ? T.CREAM_STUCCO : T.OCHRE_STUCCO;
    faceBox(b, T.TRAVERTINE, x, quayTop, z, w + 0.22, floor - quayTop, d + 0.22, Face.standing, shade);
    for (const f of facades(hall)) {
      const { side, span, at } = f;
      const loading = side === "river" || side === "east",
        long = span > 4;
      if ((tier >= 10 || wing) && !loading && side !== outer) {
        // The vault carries the lower wall. Only the return of the counting room is visible above it.
        if (wing) wall(b, f, lower, floor, belt, [recessedWindow(0, floor + 1.01, 0.42, 0.78)], detail);
        for (let i = -1; i <= 1; i++)
          faceBox(b, T.ROMAN_BRICK, i * span / 3, belt + 0.16, -0.07, span / 3, top - belt - 0.3,
            0.14, Face.front, stone, at);
        continue;
      }
      const portal = loading ? cargoDoor(0, floor, early ? 1.54 : 1.24, 2.01) : archedPortal(0, floor, 1.08, 1.99);
      const pos = span * 0.315;
      const office = (u: number) =>
        (early || tier === 7 || side === outer ? shutteredWindow : recessedWindow)(u, floor + 0.89, 0.53, 0.9);
      const returnWall = tier === 7 && side === "south" && !wing;
      const bays = returnWall
        ? [office(-pos), recessedWindow(0.64, floor + 0.89, 0.45, 0.9)]
        : long ? [office(-pos), portal, office(pos)] : [portal];
      if (loading && span >= 3.6) {
        for (const dir of [-1, 1]) {
          const slit = recessedWindow(dir * 1.235, floor + 1.04, 0.34, 0.72);
          if (dir < 0) bays.unshift(slit);
          else bays.push(slit);
        }
      }
      wall(b, f, lower, floor, belt, bays, detail, false);
      const count = long ? 3 : 2,
        sill = belt + (early ? 0.125 : 0.39);
      if (!early) {
        const loft = Array.from({ length: count }, (_, i) => {
          const u = span * ((i + 0.5) / count - 0.5),
            h = Math.min(1.16, top - sill - 0.36);
          return tier === 4
            ? archedWindow(u, sill, 0.58, h)
            : long && (tier !== 12 || side === outer)
              ? shutteredWindow(u, sill, 0.54, h)
              : recessedWindow(u, sill, 0.42, h);
        });
        wall(b, f, upper, belt + 0.16, top - 0.14, returnWall
          ? [loft[0]!, recessedWindow(0.64, sill, 0.45, 1.05)] : loft, detail);
      } else wall(b, f, lower, belt, top - 0.14, [], detail);
      if (detail === 2) continue;
      if (!returnWall)
        stoneStair(b, at, quayTop, floor - quayTop, loading ? 1.44 : 1.22, 2, side === outer ? 0.59 : 0.54);
      if (!detail && long)
        for (const sign of [-1, 1]) {
          faceBox(
            b,
            T.TRAVERTINE,
            (sign * span) / 6,
            floor,
            0.072,
            0.155,
            belt - floor,
            0.144,
            Face.sides ^ Face.back,
            stone,
            at,
          );
        }
      if (side === "river") {
        if (early) {
          // One shallow customs arch leaves the projecting hoist and the two guard slits clear.
          const arch: Frame = (u, y, v) => at(u, y, v + 0.41);
          romanArcade(b, arch, 2.01, quayTop, 3.36, 1, 0.15, detail);
          faceBox(b, T.TRAVERTINE, 0, 3.36, 0.274, 2.12, 0.105, 0.548, Face.all ^ Face.back, stone, at);
        } else {
          loggia(b, f, quayTop, belt, top, 1, detail, grand, true, tier === 10 ? ochre : crimson);
        }
      }
      if (side === outer && (tier === 4 || tier >= 10 || (tier === 7 && wing))) {
        loggia(b, f, quayTop, belt, top, long ? 3 : 1, detail, grand, tier === 4,
          tier === 4 || tier === 10 ? crimson : tier === 12 ? ochre : undefined);
      }
    }
    if (!detail) {
      cornerQuoins(b, hall, floor, belt);
      if (!early) cornerQuoins(b, hall, belt + 0.16, top - 0.14);
    }
    if (!early) faceBox(b, T.TRAVERTINE, x, belt, z, w + 0.36, 0.16, d + 0.36, Face.all);
    // Carry the eave and pediment to the OUTER column line, including the returns.
    const cover = eavePlan(tier, hall);
    faceBox(b, T.TRAVERTINE, cover.x, top - 0.14, cover.z, cover.w + 0.22, 0.14, cover.d + 0.22, Face.all);
    if (cover.d > d && detail !== 2) {
      const px = x - w / 2 - 0.76,
        pz = z + (outer === "north" ? -1 : 1) * (d / 2 + 0.76);
      cylindricalColumn(b, px, pz, quayTop, belt, 0.105, detail);
      faceBox(b, T.TRAVERTINE, px + 0.2, belt, pz + (outer === "north" ? 1 : -1) * 0.2, 0.84, 0.16, 0.84, Face.all);
      cylindricalColumn(b, px, pz, belt + 0.16, top - 0.14, 0.105, detail);
    }
    overhangingGableRoof(b, roof, {
      plan: cover,
      y: top,
      loftVent: early,
      overhang: tier === 12 ? 0.3 : 0.34,
      tile: tier === 10 ? T.TERRACOTTA_CRIMSON : T.TERRACOTTA,
      pediment: early ? lower : grand ? T.TRAVERTINE : T.ROMAN_BRICK,
      crosswise: wing,
      outerEave: tier >= 10 ? outer : undefined,
      detail,
    });
  }
  if (tier === 7) countingHouseLink(b);
  if (tier >= 10) customsPassage(b, roof, tier, detail);
}

/** Short return under the cross gable of the L-shaped counting house. */
export function countingHouseLink(b: MeshComposer) {
  const [main, wing] = ranges(7);
  const north = main!.z + main!.d / 2, south = wing!.z - wing!.d / 2;
  const x = wing!.x, z = (north + south) / 2, w = wing!.w - 0.41;
  const sides = Face.left | Face.right;
  faceBox(b, T.CREAM_STUCCO, x, quayTop, z, w, 3.46 - quayTop, south - north, sides);
  faceBox(b, T.TRAVERTINE, x, 3.46, z, w + 0.11, 0.16, south - north, sides);
  const cornice = eaveHeight(7, true) - 0.16;
  faceBox(b, T.CREAM_STUCCO, x, 3.62, z, w, cornice - 3.62, south - north, sides);
  faceBox(b, T.TRAVERTINE, x, cornice, z, w + 0.11, 0.11, south - north, sides | Face.top);
}

export function freight(b: MeshComposer, tier: HarborTier) {
  const yard = tier >= 10 ? -2.75 : tier === 7 ? -0.58 : -2.54;
  const z = tier >= 10 ? 1.49 : tier === 7 ? 2.33 : 2.5;
  for (const dx of [-0.29, 0.29]) woodenCrate(b, yard + dx, quayTop, z);
  woodenCrate(b, yard - 0.18, quayTop + 0.48, z, 0.424);
  hoopedBarrel(b, yard - 0.1, quayTop, z + 0.63);
  hoopedBarrel(b, tier >= 7 ? -2.91 : -2.26, quayTop, tier >= 7 ? -1.71 : -1.32);
  for (let i = 0; i < 3; i++)
    amphora(
      b,
      (tier === 1 ? -3.48 : tier === 4 ? -3.68 : -3.02) + (i % 2) * 0.21,
      quayTop,
      -1.23 + i * 0.38,
      0.86 + 0.14 * (i % 2),
    );
  if (tier >= 10) {
    for (const z of [-3.88, -3.31]) woodenCrate(b, 5.1, quayTop, z, 0.46);
    woodenCrate(b, 5.1, quayTop + 0.46, -3.67, 0.39);
  } else {
    const x = tier === 7 ? 4.82 : 1.56;
    for (const dx of [0, -0.55]) woodenCrate(b, x + dx, quayTop, -3.58, 0.46);
  }
  if (tier < 7 || tier === 12) {
    // Outbound goods beside the road, clear of the cart lane through the arch.
    const x = tier === 12 ? 5.12 : 3.54;
    for (const dz of [0, 0.51]) amphora(b, x, quayTop, 2.91 + dz);
    hoopedBarrel(b, x - 0.59, quayTop, 3.3);
    if (tier === 12) {
      for (const z of [1.32, 1.92]) woodenCrate(b, 5.26, quayTop, z);
      woodenCrate(b, 5.26, quayTop + 0.48, 1.71, 0.41);
    }
  }
}
