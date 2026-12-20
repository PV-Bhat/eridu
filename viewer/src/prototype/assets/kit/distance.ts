import { MeshComposer, TEX_LAYER as T, type Point } from "../builder";
import { Face, beam, cream, faceBox, frame, oak, quad, rectUV, stone, sun } from "./geometry";
import { facades } from "./facade";
import { countingHouseLink, customsPassage, eaveHeight, eavePlan, ranges } from "./horrea";
import { addCurvedShipHull, merchant, quayTop, southCrane, wharf, type HarborTier } from "./wharf";

/** Survey scale uses the district material's bay coordinates and baked layer means. */
export function harborSilhouette(tier: HarborTier, w: number, d: number, pivot: Point) {
  const b = new MeshComposer(),
    roof = new MeshComposer();
  const marble = 0xe6d9c0;
  wharf(b, w, d, tier, 2);
  for (const hall of ranges(tier)) {
    const plan = eavePlan(tier, hall),
      y = eaveHeight(tier, hall.wing);
    const long = (hall.wing ? plan.d : plan.w) / 2,
      run = (hall.wing ? plan.w : plan.d) / 2;
    const wall = tier === 1 ? T.OCHRE_STUCCO : tier === 7 ? T.CREAM_STUCCO : T.ROMAN_BRICK;
    const tint = tier === 1 ? 0xd9a85e : tier === 7 ? 0xeadfc8 : 0xb5623f;
    for (const { at, span } of facades(plan)) {
      const bays = Math.ceil(span / 1.94);
      for (let i = 0; i < bays; i++) {
        const a = span * (i / bays - 0.5),
          c = a + span / bays;
        quad(
          b,
          wall,
          [at(a, quayTop, 0), at(c, quayTop, 0), at(c, y, 0), at(a, y, 0)],
          tint,
          rectUV(96 + i, 0, 97 + i, tier === 1 ? 1 : 2),
          [0.78, 0.78, 0.82, 0.82],
        );
      }
    }
    for (const dir of [-1, 1]) {
      const p = frame(plan.x, plan.z, (hall.wing ? Math.PI / 2 : 0) + (dir > 0 ? 0 : Math.PI));
      const crest = y + run * 0.45 + 0.16;
      if (dir > 0)
        quad(b, T.TRAVERTINE, [p(-long - 0.25, crest + 0.06, 0.08), p(long + 0.25, crest + 0.06, 0.08),
          p(long + 0.25, crest + 0.06, -0.08), p(-long - 0.25, crest + 0.06, -0.08)], stone);
      for (const sign of [-1, 1]) {
        // Plumb-cut verges meet at one edge. Only the visible cap is needed at survey scale.
        const l = long + 0.25 - sign * 0.075, r = l + sign * 0.15;
        const edge = sign * (run + 0.3);
        quad(b, T.TRAVERTINE, [p(l, y + 0.06, edge), p(r, y + 0.06, edge),
          p(r, crest + 0.06, 0), p(l, crest + 0.06, 0)], stone);
      }
      b.face(marble, p(long, y, run), p(long, y, -run), p(long, crest, 0), undefined, T.TRAVERTINE);
      quad(
        roof,
        tier === 10 ? T.TERRACOTTA_CRIMSON : T.TERRACOTTA,
        [
          p(-long - 0.25, y, run + 0.3),
          p(long + 0.25, y, run + 0.3),
          p(long + 0.25, crest, 0),
          p(-long - 0.25, crest, 0),
        ],
        sun,
      );
    }
  }
  if (tier === 7) countingHouseLink(b);
  if (tier >= 10) customsPassage(b, roof, tier, 2);
  if (tier >= 7) {
    const { x, z } = merchant;
    addCurvedShipHull(b, x, z, 2);
    faceBox(b, T.TIMBER, x, 0.61, z, 0.09, 2.93, 0.09, Face.sides, oak);
    const p = frame(x, z, -1.07);
    for (const dir of [-1, 1])
      quad(
        b,
        T.LINEN_AWNING,
        [p(-dir, 1.61, 0.12), p(dir, 1.61, 0.12), p(dir, 3.3, 0.12), p(-dir, 3.3, 0.12)],
        cream,
        rectUV(0.215, 0, 0.28, 1),
      );
  }
  const crane = (x: number, z: number) => {
    beam(b, [x + 0.2, quayTop, z], [x - 1.6, 3.15, z], 0.17, T.TIMBER, oak);
    beam(b, [x - 0.56, quayTop, z + 0.25], [x - 0.68, 1.9, z], 0.14, T.TIMBER, oak);
  };
  crane(pivot[0], pivot[2]);
  if (tier === 12) crane(southCrane[0], southCrane[2]);
  return { body: b.build(), roof: roof.build() };
}
