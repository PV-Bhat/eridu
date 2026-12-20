import { BufferGeometry, Color, Float32BufferAttribute } from "three";
import { MeshComposer, TEX_LAYER as T } from "../builder";
import { Face, cylindricalShaft, faceBox, frame, quad, stone } from "./geometry";
import { stripedAwning } from "./facade";
import { impluvium, peristyle } from "./greathouse";
import {
  arcade,
  type BarrelSlope,
  chimney,
  cypress,
  districts,
  gallery,
  ivy,
  laundry,
  offsetFrame,
  range,
  residentialBundle,
  roofRange,
  serviceStair,
  slab,
  type ResidenceStyle,
  type Site,
} from "./residential";

export const blockLots = {
  urbanRowHouses: [6.8, 2.9, 3.9, 2],
  urbanMarketArcade: [6.8, 3, 4.5, 2],
  imperialRowInsula: [7.2, 3.2, 5.8, 3],
  urbanQuarterBlock: [9.8, 9.8, 4.6, 2],
  imperialQuarterBlock: [10.2, 10.2, 7.2, 3],
  urbanMidriseBlockL6: [8.4, 8.4, 7.6, 3],
  urbanMidriseBlockL8: [8.5, 8.5, 10.2, 4],
  urbanMidriseBlockL10: [8.6, 8.6, 13, 5],
  urbanMidriseBlockL12: [8.6, 8.6, 15.2, 6],
  megaResidential: [5.4, 5.4, 5.2, 3],
  citadelResidential: [7.4, 7.4, 9.6, 5],
} as const;
export type BlockId = keyof typeof blockLots;

const neighbor = (s: Site, i: number): Site => ({ ...s, style: ((s.style + i) % 3) as ResidenceStyle });

function row(s: Site, width: number, depth: number, peak: number, floors: number, market: boolean) {
  const { body: b, detail, style } = s;
  const w = (width - 0.528) / 3,
    d = depth - 1.159;
  const front = frame(0, d / 2),
    back = frame(0, -d / 2, Math.PI);
  const height = [peak - 0.497 - style * 0.04, peak, peak - 0.274 + style * 0.037];
  for (let i = 0; i < 3; i++) {
    const plan = { x: (i - 1) * w, z: 0, w, d },
      unit = neighbor(s, i);
    const top = height[i]!,
      eave = top - 0.616 - unit.style * 0.058;
    const west = i > 0,
      east = i < 2;
    range(unit, plan, 0, eave, floors, {
      bays: market ? 1 : 2,
      returns: 1,
      compact: true,
      street: true,
      party: { river: west ? eave : undefined, east: east ? eave : undefined },
    });
    if (i === 1)
      for (const dir of [-1, 1]) {
        const at = frame((dir * w) / 2, 0, (dir * Math.PI) / 2);
        const base = height[i + dir]! - 0.616 - neighbor(s, i + dir).style * 0.058;
        quad(
          b,
          districts[unit.style].wall,
          [at(-d / 2, base, 0), at(d / 2, base, 0), at(d / 2, eave, 0), at(-d / 2, eave, 0)],
          stone,
        );
      }
    roofRange(unit, plan, eave, top, {
      cross: i === 1,
      over: i === 1 ? 0.164 : 0.203,
      compact: true,
      narrow: true,
    });
    if (detail && i !== 1) {
      const edge = frame((i - 1) * w * 1.5, 0, ((i - 1) * Math.PI) / 2);
      faceBox(b, T.TRAVERTINE, 0, eave - 0.13, 0.083, d, 0.13, 0.166, Face.front, stone, edge);
      if (market && detail === 2)
        faceBox(b, T.TRAVERTINE, 0, 0, 0.04, d, 0.17, 0.08, Face.front, stone, edge);
    }
    if (detail) continue;
    if (i !== 1) chimney(b, plan.x, 0, eave - 0.066, top + 0.138, 0.244);
    const belt = 0.17 + (eave - 0.17) / floors;
    if (!market || i !== 1)
      stripedAwning(
        b,
        offsetFrame(front, plan.x, market ? 0.308 : 0),
        0,
        market ? 1.261 : belt - 0.196,
        w * 0.66,
        market ? 0.235 : 0.418,
        districts[unit.style].stripe,
      );
    if (i === 1) {
      gallery(b, back, belt + 0.054, w - 0.485, 0.394);
      laundry(b, back, belt + 0.882, w - 0.217);
    } else {
      ivy(b, back, -plan.x, 0.1, eave * 0.657, i === 2);
      if (floors === 3) gallery(b, offsetFrame(back, -plan.x, 0), belt + 0.059, w - 0.453, 0.387);
    }
  }
  if (!detail) {
    if (market) arcade(s, front, 0, 1.493, w * 3 - 0.147, 5, 0.226);
    for (const dir of [-1, 1])
      faceBox(b, T.TIMBER, dir * w, 0, -d / 2 - 0.186, 0.157, 0.834, 0.273, Face.standing, 0x6c4324);
  }
}

/** Smooth courses on the small, closely viewed imperial block. The slope grid shares
 * vertices across courses, with a UV seam at each ridge and separate clay eaves. */
function barrelCourses(slopes: BarrelSlope[]) {
  const pos: number[] = [],
    colors: number[] = [],
    map: number[] = [],
    materials: number[] = [],
    indices: number[] = [];
  for (const { at, halfSpan, run, low, crest, ribs, style } of slopes) {
    const steps = ribs * 4,
      pitch = steps + 1,
      base = pos.length / 3;
    const { tile, clay } = districts[style],
      tint = new Color(clay);
    for (let j = 0; j <= 5; j++)
      for (let i = 0; i <= steps; i++) {
        const u = i / steps,
          v = j / 5;
        const relief = 0.044 * Math.sin(((i % 4) * Math.PI) / 4) + 0.011 * Math.sin(j * Math.PI * 0.5);
        pos.push(...at(halfSpan * (2 * u - 1), low + v * (crest - low) + relief, run * (1 - v)));
        const ao = 0.9 + 0.1 * v;
        colors.push(tint.r * ao, tint.g * ao, tint.b * ao);
        map.push(i / 32 - 0.03125, run * 0.5 * (1 - v));
        materials.push(tile);
        if (i < steps && j < 5) {
          const k = base + j * pitch + i;
          indices.push(k, k + 1, k + pitch + 1, k, k + pitch + 1, k + pitch);
        }
      }
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geo.setAttribute("uv", new Float32BufferAttribute(map, 2));
  geo.setAttribute("aTexLayer", new Float32BufferAttribute(materials, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

function perimeter(s: Site, id: BlockId, size: number, peak: number, floors: number) {
  const { body: b, detail, style } = s;
  const mega = id === "megaResidential",
    citadel = id === "citadelResidential";
  const quarter = id.endsWith("QuarterBlock"),
    royal = mega || citadel;
  const w = size - 0.776,
    d = size - (mega ? 1.048 : 1.587),
    base = 0.118;
  const thick = mega ? 0.946 : citadel ? 1.342 : quarter ? 1.98 : 1.732;
  const sideWidth = thick + style * 0.044;
  const court = { x: 0, z: 0, w: w - 2 * sideWidth, d: d - 2 * thick };
  const front = frame(0, d / 2),
    rear = frame(0, -d / 2, Math.PI);
  const rise = mega ? 0.575 : 0.848;
  const eave = peak - rise,
    lower = eave - 0.437 - style * 0.038,
    sideTop = lower - (mega ? 0.545 : 0.536);
  const slopes: BarrelSlope[] = [];
  const barrel = mega && !detail ? (slope: BarrelSlope) => slopes.push(slope) : undefined;
  const footing = quarter && detail === 2 ? 0 : base;
  if (footing) slab(b, { x: 0, z: 0, w, d }, 0, base, 0.155, T.COURTYARD);
  else faceBox(b, T.COURTYARD, 0, 0, 0, court.w, base, court.d, Face.top);
  if (detail === 2)
    faceBox(b, T.TRAVERTINE, 0, lower - 0.126, 0.05, w, 0.126, 0.1, Face.front, stone, rear);
  for (const dir of [-1, 1]) {
    const block = neighbor(s, dir > 0 ? 0 : 1);
    const p = { x: 0, z: (dir * (d - thick)) / 2, w, d: thick },
      h = dir > 0 ? eave : lower;
    const bays = mega ? 2 : quarter ? 4 : 3;
    range(block, p, footing, h, quarter && dir < 0 && floors === 3 ? 2 : floors, {
      bays,
      returns: 1,
      compact: true,
      street: true,
      pilasters: floors >= 4,
      innerBack: dir > 0 ? court.w : undefined,
      court: dir < 0 ? court.w : undefined,
    });
    roofRange(block, p, h, h + rise, { over: 0.248, narrow: true, compact: true, barrel, fascia: !royal });
    const wing = { x: (dir * (w - sideWidth)) / 2, z: 0, w: sideWidth, d: court.d };
    const flank = neighbor(s, dir > 0 ? 2 : quarter && style === 1 ? 0 : 1);
    range(flank, wing, footing, sideTop, Math.max(1, floors - 1), {
      returns: 2,
      compact: true,
      economical: true,
      party: { north: sideTop, south: sideTop },
    });
    roofRange(flank, wing, sideTop, sideTop + rise * 0.795, {
      over: 0.232,
      cross: true,
      abutsRear: mega,
      abutsFront: mega,
      compact: true,
      narrow: true,
      barrel,
      fascia: !royal,
    });
    for (const sign of [-1, 1]) {
      const at = frame(wing.x, (-sign * court.d) / 2, sign > 0 ? 0 : Math.PI);
      const high = sign > 0 ? lower : eave;
      quad(
        b,
        districts[block.style].wall,
        [
          at(-sideWidth / 2, sideTop, 0),
          at(sideWidth / 2, sideTop, 0),
          at(sideWidth / 2, high, 0),
          at(-sideWidth / 2, high, 0),
        ],
        stone,
      );
    }
  }
  if (detail) return;
  const first = base + 0.17 + (eave - base - 0.17) / floors;
  const belt = base + 0.17 + (lower - base - 0.17) / (quarter ? 2 : floors);
  if (mega) {
    gallery(b, rear, belt + 0.052, w * 0.492, 0.389);
    laundry(b, rear, belt + 0.901, w * 0.536);
    ivy(b, rear, -w / 2 + 0.171, base, lower * 0.693, true);
    for (const dir of [-1, 1]) cypress(b, dir * court.w * 0.336, 0, base, 1.082);
  } else {
    laundry(b, rear, belt + 0.956, w * 0.543);
    gallery(b, rear, belt + 0.052, w * 0.514, 0.496);
    if (!quarter) serviceStair(b, rear, base, belt + 0.052 - base, w - 0.62);
    ivy(b, rear, w / 2 - 0.19, base, lower * 0.687, floors >= 4);
    chimney(b, -w * 0.322, -(d - thick) / 2 - 0.173, lower - 0.167, peak - 0.244, 0.341);
  }
  if (!quarter) {
    arcade(s, front, base, first - 0.162, w - 0.291, mega ? 3 : 4, mega ? 0.292 : 0.422);
    if (!mega)
      for (const sign of [-1, 1])
        stripedAwning(
          b,
          offsetFrame(front, 0, 0.524),
          sign * w * 0.318,
          first - 0.29,
          1.513,
          0.222,
          districts[style].stripe,
        );
  }
  if (royal) {
    const colonnade = { ...court, w: court.w - 0.524, d: court.d - 0.53 };
    peristyle(s, colonnade, base, first - base - 0.163, citadel ? 2 : 1, citadel);
    impluvium(b, 0, base, mega ? 0.485 : 0.664, 1, 0);
    if (citadel) {
      for (const sign of [-1, 1]) cypress(b, sign * court.w * 0.323, 0, base, 1.658);
      gallery(b, front, first + 0.067, w - 0.69, 0.559, true);
    }
  } else {
    if (floors >= 4) impluvium(b, 0, base, 0.645, 1, 0);
    else cypress(b, 0, 0, base, 1.76);
  }
  if (slopes.length) return barrelCourses(slopes);
}

export function buildRomanBlock(id: BlockId, style: ResidenceStyle = 0) {
  const [width, depth, height, floors] = blockLots[id];
  const bundle = residentialBundle(id, { width, depth, height }, style, (s) => {
    if (depth < 4) row(s, width, depth, height, floors, id === "urbanMarketArcade");
    else return perimeter(s, id, width, height, floors);
  });
  if (id === "megaResidential" || id === "citadelResidential") {
    const jet = new MeshComposer();
    cylindricalShaft(jet, T.COURTYARD, 0, 0, -0.071, 0.279, 0.043, 0.018, 0x72d9d4, 0, 6);
    bundle.animated = { geometry: jet.build(), pivot: [0, 0.754, 0], mode: "bobY" };
  }
  return bundle;
}
