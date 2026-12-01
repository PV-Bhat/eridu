// How things look: which KayKit model draws which building, and the colours of seats. A building's job reads from
// its shape: a grain field, a windmill, a lumbermill, a mine. These tables are decoration only. Nothing here is a game rule.

export type BuildingKind = "house" | "processor" | "extractor" | "unknown";
/** Multipliers on a model's colours; a part may go above 1, to pull a colour somewhere a plain tint cannot. */
export type Gain = readonly [number, number, number];

/** One model of a building, placed on the building's hex. */
export interface Piece { model: string; scale: number; dx?: number; dy?: number; dz?: number; rot?: number; gain?: Gain;
  /** Drawn at every zoom like the first piece (a monument's columns), not only zoomed in. */
  keep?: boolean }

/** The ways one level of a building may look. A building picks one from its ID and keeps it for the run. */
export type Variants = readonly (readonly Piece[])[];

export interface Look {
  kind: BuildingKind;
  /** The looks for levels 1, 2 and 3 (houses: and 4). A higher level is a bigger model, or one more prop beside it. */
  levels: readonly Variants[];
  /** How many sixths of a turn the building may take (1: it always faces the front). */
  turns: readonly number[];
  /** The height of each level's building, in world units: where its flows start and end. */
  height: readonly number[];
}

// The pack has each roofed building in four roof colours. A seat builds in one of them (`roofOf`). The tables name
// the red model; `inRoof` gives the same model in a seat's colour.
export const ROOFS = ["red", "blue", "yellow", "green"] as const;
export type Roof = (typeof ROOFS)[number];
/** The roof colours, for a swatch on a name tag. */
export const ROOF_COLOR: Record<Roof, number> = { red: 0xd9483a, blue: 0x2f86cc, yellow: 0xf2a53c, green: 0x16966a };
/** A light shade on top of the roof colour, so two seats with the same colour still differ a little. */
export const SHADES = [0xffffff, 0xf6dcc4, 0xd4deee] as const;
const RED = (name: string) => `building_${name}_red`;
export const inRoof = (model: string, roof: Roof): string => (model.endsWith("_red") ? `${model.slice(0, -3)}${roof}` : model);

/**
 * The roof colour and shade of a district, from its place among the districts. Neighbouring districts never share a
 * colour, and districts with the same colour and shade are far apart.
 */
export function roofOf(gx: number, gz: number): { roof: Roof; shade: number } {
  return { roof: ROOFS[(((gx + 2 * gz) % 4) + 4) % 4]!, shade: SHADES[(((gx - gz) % 3) + 3) % 3]! };
}

const SPOTS: readonly (readonly [number, number])[] = [[0.7, 0.32], [0.28, 0.72], [-0.25, 0.78]]; // the front of a hex
const props = (model: string, scale: number, n: number, gain?: Gain): Piece[] =>
  SPOTS.slice(0, n).map(([dx, dz], i) => ({ model, scale, dx, dz, rot: i, ...(gain ? { gain } : {}) }));

/** Barrels are wine: its piles, its carts and the winery. */
export const WINE_CASK = "barrel";

const SANDSTONE: Gain = [2.1, 1.6, 0.85]; // the Halloween pack's grey stone, warmed to sandstone
const FLAX: Gain = [0.28, 0.98, 3.2]; // pulls the grain field's gold towards rich cerulean-teal flax
const TERRACOTTA: Gain = [1.42, 0.88, 0.65]; // warms stone mounds into terracotta clay

// A stone garden wall on a hex edge (`fence_stone_straight` stands on edge 3): the front edges face the camera.
const WALL = (edge: number): Piece => ({ model: "fence_stone_straight", scale: 0.96, rot: (((3 - edge + 6) % 6) * 2) / 3 });

const LOOKS: Record<string, Look> = {
  // Houses vary so a street feels lived-in, and each level is clearly larger and more ornate than the one below:
  // L1 cottage, L2 larger stone-plinth home with chimney, L3 home + annex + striped awning + chimney,
  // L4 grand manor with turret, wing, fortified wall and garden stone walls. No house is the tavern or has a barrel.
  house: {
    kind: "house",
    turns: [0, 1, 2, 3, 4, 5],
    height: [1.25, 1.68, 1.92, 2.32],
    levels: [
      [[{ model: RED("home_A"), scale: 1.25 }], [{ model: RED("home_B"), scale: 0.98 }]],
      [
        [
          { model: RED("home_B"), scale: 1.32, dy: 0.08 },
          { model: "craft_stone_plinth", scale: 0.84 },
          { model: "craft_chimney", scale: 0.9, dx: 0.34, dz: -0.30, dy: 0.55 },
        ],
        [
          { model: RED("home_A"), scale: 1.6, dy: 0.08 },
          { model: "craft_stone_plinth", scale: 0.84 },
          { model: "craft_chimney", scale: 0.9, dx: -0.32, dz: -0.26, dy: 0.52 },
        ],
      ],
      [
        [
          { model: RED("home_B"), scale: 1.4, dx: -0.2, dz: -0.22, dy: 0.08 },
          { model: RED("home_A"), scale: 0.95, dx: 0.56, dz: 0.42, rot: 1 },
          { model: "craft_stone_plinth", scale: 0.92 },
          { model: "craft_chimney", scale: 0.95, dx: -0.42, dz: -0.44, dy: 0.68 },
          { model: "craft_awning_red", scale: 0.85, dx: -0.02, dz: 0.38 },
          { model: "trough_long", scale: 1.8, dx: -0.42, dz: 0.66, rot: 1 },
        ],
        [
          { model: RED("home_A"), scale: 1.55, dx: -0.12, dz: -0.24, dy: 0.08 },
          { model: RED("home_B"), scale: 1.0, dx: 0.62, dz: 0.3, rot: 3 },
          { model: "craft_stone_plinth", scale: 0.92 },
          { model: "craft_chimney", scale: 0.95, dx: 0.12, dz: -0.48, dy: 0.62 },
          { model: "craft_awning_red", scale: 0.85, dx: -0.36, dz: 0.32, rot: 1 },
          { model: "haybale", scale: 1.7, dx: -0.5, dz: 0.66, rot: 1 },
        ],
      ],
      [
        [
          { model: RED("home_B"), scale: 1.5, dx: -0.12, dz: -0.3, dy: 0.10 },
          { model: RED("tower_A"), scale: 0.6, dx: -0.7, dz: 0.3 },
          { model: RED("home_A"), scale: 1.0, dx: 0.62, dz: 0.2, rot: 3 },
          { model: "craft_stone_plinth", scale: 0.98 },
          { model: "craft_chimney", scale: 1.0, dx: 0.16, dz: -0.52, dy: 0.80 },
          { model: "craft_fortified_wall", scale: 0.88, dx: 0.05, dz: 0.72 },
          WALL(0), WALL(1),
        ],
        [
          { model: RED("home_A"), scale: 1.7, dx: -0.1, dz: -0.28, dy: 0.10 },
          { model: RED("tower_A"), scale: 0.6, dx: 0.55, dz: -0.55 },
          { model: RED("home_B"), scale: 1.05, dx: -0.62, dz: 0.4, rot: 1 },
          { model: "craft_stone_plinth", scale: 0.98 },
          { model: "craft_chimney", scale: 1.0, dx: -0.38, dz: -0.45, dy: 0.78 },
          { model: "craft_fortified_wall", scale: 0.88, dx: 0.12, dz: 0.72 },
          WALL(0), WALL(1),
        ],
      ],
    ],
  },
  // Bakeries: L1 windmill, L2 stone plinth + granary silo + sack, L3 bigger windmill + granary silo + hearth chimney + awning + 2 sacks.
  bakery: {
    kind: "processor",
    turns: [0, 1, 5],
    height: [1.86, 2.24, 2.62],
    levels: [
      [[{ model: RED("windmill"), scale: 0.98 }]],
      [[
        { model: RED("windmill"), scale: 1.15, dx: -0.12, dz: -0.12, dy: 0.08 },
        { model: "craft_stone_plinth", scale: 0.86 },
        { model: "craft_granary_silo", scale: 0.88, dx: 0.54, dz: -0.28 },
        ...props("sack", 2.1, 1),
      ]],
      [[
        { model: RED("windmill"), scale: 1.32, dx: -0.18, dz: -0.18, dy: 0.10 },
        { model: "craft_stone_plinth", scale: 0.96 },
        { model: "craft_granary_silo", scale: 1.0, dx: 0.58, dz: -0.26 },
        { model: "craft_chimney", scale: 0.95, dx: -0.52, dz: -0.36, dy: 0.45 },
        { model: "craft_awning_red", scale: 0.82, dx: 0.28, dz: 0.54 },
        ...props("sack", 2.1, 2),
      ]],
    ],
  },
  // Weaveries: L1 watermill, L2 + loom shed with draped cloth, L3 stone plinth + loom shed + awning + 2 long crates.
  weavery: {
    kind: "processor",
    turns: [0, 1, 5],
    height: [1.47, 1.78, 2.08],
    levels: [
      [[{ model: RED("watermill"), scale: 0.98, dy: 0.294 }]],
      [[
        { model: RED("watermill"), scale: 1.15, dx: -0.12, dz: -0.12, dy: 0.345 },
        { model: "craft_loom_shed", scale: 0.92, dx: 0.50, dz: 0.34, rot: 1 },
        ...props("crate_long_A", 1.55, 1),
      ]],
      [[
        { model: RED("watermill"), scale: 1.32, dx: -0.18, dz: -0.18, dy: 0.396 },
        { model: "craft_stone_plinth", scale: 0.94 },
        { model: "craft_loom_shed", scale: 1.02, dx: 0.54, dz: 0.26, rot: 1 },
        { model: "craft_awning_red", scale: 0.85, dx: -0.32, dz: 0.52 },
        ...props("crate_long_A", 1.55, 2),
      ]],
    ],
  },
  // Kilns: L1 blacksmith, L2 + terracotta kiln smokestack with glowing hearth, L3 stone plinth + twin smokestacks.
  kiln: {
    kind: "processor",
    turns: [0, 1, 5],
    height: [1.05, 1.58, 1.88],
    levels: [
      [[{ model: RED("blacksmith"), scale: 0.98 }]],
      [[
        { model: RED("blacksmith"), scale: 1.15, dx: -0.12, dz: -0.12, dy: 0.06 },
        { model: "craft_kiln_stack", scale: 0.92, dx: -0.48, dz: -0.34 },
        ...props("resource_stone", 1.15, 1, TERRACOTTA),
      ]],
      [[
        { model: RED("blacksmith"), scale: 1.32, dx: -0.16, dz: -0.16, dy: 0.10 },
        { model: "craft_stone_plinth", scale: 0.96 },
        { model: "craft_kiln_stack", scale: 1.08, dx: -0.50, dz: -0.34 },
        { model: "craft_kiln_stack", scale: 0.82, dx: 0.48, dz: -0.36 },
        ...props("resource_stone", 1.15, 2, TERRACOTTA),
      ]],
    ],
  },
  // Joineries: L1 workshop, L2 + timber crane & lumber stack, L3 stone plinth + crane + awning + 2 lumber stacks.
  joinery: {
    kind: "processor",
    turns: [0, 1, 5],
    height: [1.0, 1.48, 1.72],
    levels: [
      [[{ model: RED("workshop"), scale: 0.84 }]],
      [[
        { model: RED("workshop"), scale: 0.98, dx: -0.12, dz: -0.12 },
        { model: "craft_lumber_crane", scale: 0.92, dx: 0.54, dz: -0.24, rot: 2 },
        ...props("resource_lumber", 1.3, 1),
      ]],
      [[
        { model: RED("workshop"), scale: 1.14, dx: -0.18, dz: -0.18, dy: 0.08 },
        { model: "craft_stone_plinth", scale: 0.94 },
        { model: "craft_lumber_crane", scale: 1.06, dx: 0.56, dz: -0.22, rot: 2 },
        { model: "craft_awning_red", scale: 0.84, dx: -0.24, dz: 0.54 },
        ...props("resource_lumber", 1.3, 2),
      ]],
    ],
  },
  // E11 castle: custom procedural stone press-house Winery scaled naturally (~0.72-0.78x) to sit alongside
  // KayKit houses/workshops, with arched cellar door, trellised purple vines, press annex (L2), cellar tower (L3),
  // and oak barrels beside it (1/2/3 per level).
  winery: {
    kind: "processor",
    turns: [0, 1, 5],
    height: [1.02, 1.24, 1.54],
    levels: [
      [[
        { model: "craft_winery_L1_red", scale: 0.72 },
        ...props(WINE_CASK, 1.75, 1),
      ]],
      [[
        { model: "craft_winery_L2_red", scale: 0.76 },
        ...props(WINE_CASK, 1.8, 2),
      ]],
      [[
        { model: "craft_winery_L3_red", scale: 0.80 },
        ...props(WINE_CASK, 1.85, 3),
      ]],
    ],
  },
  // E10 guild_halls: custom procedural stepped Command Hall in the seat's colour with glowing lantern policy crest
  // and dedicated left/right rooftop platforms for Beacons and Receivers. Always faces front (turn 0) so rooftop mounts align cleanly.
  "guild hall": {
    kind: "processor",
    turns: [0],
    height: [1.75, 2.08, 2.42],
    levels: [
      [[{ model: "craft_guild_hall_L1_red", scale: 1.0 }]],
      [[
        { model: "craft_guild_hall_L2_red", scale: 1.04 },
        { model: "crate_A_big", scale: 1.15, dx: 0.68, dz: 0.44, rot: 1 },
      ]],
      [[
        { model: "craft_guild_hall_L3_red", scale: 1.08 },
        { model: "crate_A_big", scale: 1.2, dx: 0.70, dz: 0.46, rot: 1 },
        { model: "craft_road_lantern", scale: 0.78, dx: -0.66, dz: 0.56, rot: 1 },
      ]],
    ],
  },
  // Farms: L1 grain field, L2 + harvest barn + haybale, L3 + harvest barn + granary silo + 2 haybales.
  farm: {
    kind: "extractor",
    turns: [0],
    height: [0.4, 0.85, 1.35],
    levels: [
      [[{ model: "building_grain", scale: 1 }]],
      [[
        { model: "building_grain", scale: 1 },
        { model: "craft_field_barn", scale: 0.88, dx: -0.44, dz: -0.36, rot: 1 },
        ...props("haybale", 1.8, 1),
      ]],
      [[
        { model: "building_grain", scale: 1 },
        { model: "craft_field_barn", scale: 0.96, dx: -0.46, dz: -0.36, rot: 1 },
        { model: "craft_granary_silo", scale: 0.86, dx: 0.44, dz: -0.38 },
        ...props("haybale", 1.8, 2),
      ]],
    ],
  },
  // Flax fields: L1 cerulean flax field, L2 + drying barn + flax sheaf, L3 + barn + drying rack shed + 2 sheaves.
  "flax field": {
    kind: "extractor",
    turns: [0],
    height: [0.4, 0.85, 1.1],
    levels: [
      [[{ model: "building_grain", scale: 1, gain: FLAX }]],
      [[
        { model: "building_grain", scale: 1, gain: FLAX },
        { model: "craft_field_barn", scale: 0.86, dx: -0.44, dz: -0.36, rot: 1 },
        ...props("haybale", 1.8, 1, FLAX),
      ]],
      [[
        { model: "building_grain", scale: 1, gain: FLAX },
        { model: "craft_field_barn", scale: 0.94, dx: -0.46, dz: -0.36, rot: 1 },
        { model: "craft_loom_shed", scale: 0.78, dx: 0.44, dz: -0.34 },
        ...props("haybale", 1.8, 2, FLAX),
      ]],
    ],
  },
  // Clay pits: L1 mine, L2 + pithead hoist + clay mound, L3 + hoist + small brick drying stack + mound + bucket.
  "clay pit": {
    kind: "extractor",
    turns: [0, 1, 5],
    height: [1.05, 1.32, 1.56],
    levels: [
      [[{ model: RED("mine"), scale: 0.92 }]],
      [[
        { model: RED("mine"), scale: 1.04 },
        { model: "craft_mine_hoist", scale: 0.9, dx: -0.46, dz: 0.28 },
        { model: "resource_stone", scale: 1.25, dx: 0.68, dz: 0.34, gain: TERRACOTTA },
      ]],
      [[
        { model: RED("mine"), scale: 1.16 },
        { model: "craft_mine_hoist", scale: 1.04, dx: -0.48, dz: 0.26 },
        { model: "craft_kiln_stack", scale: 0.68, dx: 0.50, dz: -0.32 },
        { model: "resource_stone", scale: 1.25, dx: 0.68, dz: 0.34, gain: TERRACOTTA },
        { model: "bucket_empty", scale: 1.85, dx: 0.25, dz: 0.72 },
      ]],
    ],
  },
  // Woodlots: L1 lumbermill + cut logs, L2 + lifting crane + lumber, L3 + crane + timber shed + 2 lumber stacks.
  woodlot: {
    kind: "extractor",
    turns: [0, 1, 5],
    height: [1.0, 1.38, 1.62],
    levels: [
      [[{ model: RED("lumbermill"), scale: 0.85 }, { model: "trees_A_cut", scale: 0.62, dx: 0.35, dz: 0.48 }]],
      [[
        { model: RED("lumbermill"), scale: 1.02 },
        { model: "craft_lumber_crane", scale: 0.88, dx: -0.48, dz: 0.30, rot: 1 },
        { model: "resource_lumber", scale: 1.4, dx: 0.6, dz: 0.52 },
      ]],
      [[
        { model: RED("lumbermill"), scale: 1.2 },
        { model: "craft_lumber_crane", scale: 1.02, dx: -0.50, dz: 0.28, rot: 1 },
        { model: "craft_field_barn", scale: 0.82, dx: 0.48, dz: -0.36 },
        { model: "resource_lumber", scale: 1.4, dx: 0.6, dz: 0.52 },
        { model: "resource_lumber", scale: 1.35, dx: -0.08, dz: 0.78, rot: 1 },
      ]],
    ],
  },
};

const WELL: Piece[] = [{ model: RED("well"), scale: 1.4 }];

/** The landmarks a district earns (`earned` in layout.ts): each takes a whole hex, larger than any house, in the
 *  seat's roof colour. `height`: where a label stands over it. */
export const LANDMARK_LOOKS: Record<string, { pieces: readonly Piece[]; height: number; name: string; why: string }> = {
  // An inn with a pavilion for its guests: the pack's tavern carries a barrel, and barrels are wine.
  tavern: { name: "Tavern", why: "its first level-3 house", height: 2.3, pieces: [
    { model: RED("home_B"), scale: 1.55, dx: -0.2, dz: -0.25 }, { model: RED("tent"), scale: 0.62, dx: 0.5, dz: 0.45 },
    { model: "trough_long", scale: 1.9, dx: -0.62, dz: 0.62, rot: 1 }] },
  market: { name: "Market", why: "a workshop of every kind", height: 1.2, pieces: [{ model: RED("market"), scale: 1.06 }] },
  townhall: { name: "Town hall", why: "at least half its buildings at level 3", height: 2.3, pieces: [{ model: RED("townhall"), scale: 1.18 }] },
  church: { name: "Church", why: "ten level-3 houses", height: 2.45, pieces: [{ model: RED("church"), scale: 1.46 }] },
};

/** A monument's look (E11 castle), on its own hex on the castle's green (`monumentHexes` in land.ts). Civic
 *  monuments are the settlement's, red like the castle; a great house is its owner's, a board-game toy house in its
 *  colour. `height`: where its label stands. `does`: its effect in one line (docs/e11-spec.md, sections 2 and 3). */
export interface MonumentLook { name: string; pieces: readonly Piece[]; height: number; owned?: boolean; does: string;
  /** Its front faces the camera, not the castle (a front that carries the look: the temple's columns). */
  showsFront?: boolean }
export const MONUMENT_LOOKS: Record<string, MonumentLook> = {
  market: { name: "Market", height: 1.3, does: "Trades between agents (give, take, fill) cost no action.",
    pieces: [{ model: RED("market"), scale: 1.12 }, { model: "crate_A_big", scale: 1.3, dx: 0.62, dz: 0.55 }, { model: "sack", scale: 2.1, dx: 0.2, dz: 0.8 }] },
  // The pack's tavern, with its great barrel and barrels beside it: the one place wine goes besides the yards.
  tavern: { name: "Tavern", height: 2.1, does: "Buys wine every day, at a fixed price.",
    pieces: [{ model: RED("tavern"), scale: 1.3 }, { model: WINE_CASK, scale: 1.9, dx: 0.72, dz: 0.4 },
      { model: WINE_CASK, scale: 1.7, dx: 0.5, dz: 0.72, rot: 1 }] },
  "town hall": { name: "Town hall", height: 2.3, does: "One more shared action a day for every agent.",
    pieces: [{ model: RED("townhall"), scale: 1.2 }] },
  church: { name: "Church", height: 2.45, does: "Houses can be upgraded to level 4.", pieces: [{ model: RED("church"), scale: 1.5 }] },
  // The temple: the pack's columned hall with its pediment and tiled roof, the candle shrine before it as its altar,
  // candles and lanterns at its steps. The Halloween stone is a cold grey: warmed to a pale sandstone, so it reads as
  // a temple, not a crypt.
  temple: { name: "Temple", height: 2.1, showsFront: true, does: "From the day after it is built, pilgrims buy bread and wine every day.",
    pieces: [
      { model: "crypt", scale: 0.21, dz: -0.12, gain: SANDSTONE },
      { model: "shrine_candles", scale: 0.42, dz: 0.78, gain: SANDSTONE, keep: true },
      { model: "candle_triple", scale: 0.8, dx: -0.42, dz: 0.82 }, { model: "candle_triple", scale: 0.8, dx: 0.42, dz: 0.82, rot: 2 },
      { model: "lantern_standing", scale: 0.75, dx: -0.78, dz: 0.62 }, { model: "lantern_standing", scale: 0.75, dx: 0.78, dz: 0.62 },
    ] },
  watchtower: { name: "Watchtower", height: 1.6, does: "Trader visits are announced earlier, for each watchtower.",
    pieces: [{ model: RED("watchtower"), scale: 1.35 }] },
  "great house": { name: "Great house", height: 1.5, owned: true, does: "Counts as two level-4 houses for its owner, without a church.",
    pieces: [{ model: "building_red", scale: 1.25 }] },
};
/** The monuments a settlement builds once, in the order their hexes are given; the rest are repeatable. */
export const CIVIC: readonly string[] = ["market", "tavern", "town hall", "church", "temple"];
export const monumentName = (kind: string): string => MONUMENT_LOOKS[kind]?.name ?? typeName(kind);

/** The town's own ground under its core and workshops: a dirt plot on the grass. (The pack's `hex_transition` is a
 *  tile from grass to snow, on its winter texture: not a town's ground.) */
export const TOWN_GROUND = "building_dirt";
/** What fills a town hex no building stands on (`decorate` in frame.ts). */
export const DECOR = {
  well: RED("well"), shrine: RED("shrine"), cart: "cart", haybale: "haybale", fence: "fence_wood_straight",
  gate: "fence_wood_straight_gate", crate: "crate_A_big", crate2: "crate_B_big", trough: "trough_long", bucket: "bucket_water",
  sack: "sack", wheelbarrow: "wheelbarrow", trees: ["tree_single_A", "tree_single_B"],
} as const;
const UNKNOWN: Look = { kind: "unknown", levels: [[WELL], [WELL], [WELL]], turns: [0], height: [1.2, 1.2, 1.2] };

/** A stable number from a building's ID: it picks the building's variant and its turn. */
export function idHash(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** The pieces of one building at a level, and its turn in sixths. The same ID always gives the same answer. */
export function buildingLook(type: string, levelTier: number, id: string): { pieces: readonly Piece[]; turn: number } {
  const lk = look(type), variants = lk.levels[Math.min(levelTier, lk.levels.length - 1)]!, h = idHash(id);
  return { pieces: variants[h % variants.length]!, turn: lk.turns[(h >>> 8) % lk.turns.length]! };
}

export const look = (type: string): Look => LOOKS[type] ?? UNKNOWN;

/** A building type in plain words: "Clay pit". */
export const typeName = (type: string): string => type.charAt(0).toUpperCase() + type.slice(1);
export const knownType = (type: string): boolean => type in LOOKS;

/** Other pieces of the scene. */
export const TILE_MODEL = "hex_grass";
export const YARD_MODEL = "building_dirt";
// The plaza is the castle's courtyard: the castle asks for goods (the game's orders), and its crates stand inside its
// wall. Red, like the harbour: no seat's colour means anything here.
export const CASTLE_MODEL = "building_castle_red";
export const CASTLE_TOWERS = ["building_tower_A_red", "building_tower_B_red"] as const;
export const CASTLE_BANNER = "banner_red_full";
export const STABLES_MODEL = "building_stables_red"; // the castle's stable, in its courtyard
/** The castle at level 1 (E10 guild_halls): a bigger keep, real walls with gates in place of the curb, taller towers
 *  with banners. Its works toward level 1: scaffolding round the keep and the delivered goods piled in the courtyard. */
export const CASTLE_L1 = { wall: "wall_straight", gate: "wall_straight_gate",
  banner: "banner_red_full", scaffold: "building_scaffolding" } as const;
export const WELL_MODEL = RED("well");
export const DOCKS_MODEL = RED("docks");
export const SHIPYARD_MODEL = RED("shipyard");
export const WATCHTOWER_MODEL = RED("watchtower");
export const SHIP_MODEL = "ship"; // every trader's ship is the plain one, so a ship never reads as a seat's
// The agent and its district's pieces (KayKit Board Game Bits), in the board-game colour that is its roof colour. A
// fifth seat shares a colour with a far district, and the pieces take its roof's shade as their tint, as its roofs do.
export const MEEPLE_MODEL = (roof: Roof) => `meeple_${roof}`; // the agent
export const MEEPLE_TALL = 1.24; // the meeple model's height, in its own units
export const FLAG_MODEL = (roof: Roof) => `flag_A_${roof}`;
export const TOKEN_MODEL = (roof: Roof) => `token_${roof}`;
export const STAND_MODEL = (roof: Roof) => `playerstand_${roof}`; // the agent stands on it while awake
export const CART_OF = (roof: Roof) => `cart_${roof}_accent`; // goods on the way, in the sender's colour
export const MERCHANT_CART = "cart_merchant"; // goods on the way to a trader
export const HORSES = ["horse_A", "horse_B", "horse_C"] as const;
/** Coin on the roads: a rider in the sender's colour (saddle, a sack, a nugget), and the castle's covered treasury
 *  wagon. Gold rides on a cart's bed, sized in four steps (`goldStep` in flows.ts). */
export const HORSE_OF = (roof: Roof) => `horse_${roof}_full`;
export const HORSE_SADDLE = "horse_saddle";
export const SACK_MODEL = "sack";
export const NUGGET_MODEL = "Gold_Nugget_Small";
export const TREASURY_WAGON = "cart_merchant";
export const GOLD = ["Gold_Nuggets", "Gold_Bars_Stack_Small", "Gold_Bars_Stack_Medium", "Gold_Bars_Stack_Large"] as const;
/** Each gold model's scale on a cart, and as a pile a wagon leaves in a yard (a little smaller than the yard's own piles). */
export const GOLD_ON_CART: Record<string, number> = { Gold_Nuggets: 0.3, Gold_Bars_Stack_Small: 0.36, Gold_Bars_Stack_Medium: 0.32,
  Gold_Bars_Stack_Large: 0.26 };
export const GOLD_IN_YARD: Record<string, number> = { Gold_Nuggets: 0.42, Gold_Bars_Stack_Small: 0.42, Gold_Bars_Stack_Medium: 0.38,
  Gold_Bars_Stack_Large: 0.3 };
export const SITE_MODEL = "building_stage_B"; // a building being built (house)
export const SITE_MODELS: Record<BuildingKind, string> = {
  extractor: "building_stage_A",
  house: "building_stage_B",
  processor: "building_stage_C",
  unknown: "building_stage_B",
};
export const SCAFFOLD_MODEL = "building_scaffolding"; // around anything being built or upgraded
export const CRATE_MODELS = ["crate_A_big", "crate_B_big", "crate_open"] as const; // commissions
export const FENCE_MODEL = "fence_wood_straight"; // along sides of a field's hex
export const STONE_FENCE_MODEL = "fence_stone_straight"; // plaza perimeter curb
export const CART_MODEL = "wheelbarrow";
export const PLAZA_PROPS = ["tent", "pallet", "flag_red"] as const;
export const MARKET_TENT = "building_tent_blue"; // a docked trader's market on the shore: blue, a visitor's colour
/** Quiet dressing beside a workshop: decoration only. */
export const DRESSING_MODELS = [{ model: "sack", scale: 2.3 }, { model: "wheelbarrow", scale: 1.7 }] as const;

/** The land around the settlement (`land.ts`), and the coast, slope, road and river tiles in every shape. */
const LETTERS = "ABCDEFGHIJKLM".split("");
const COAST_LETTERS = "ABCDE".split("");
export const LAND_MODELS = [
  "hex_water", "hex_grass_sloped_low",
  "tree_single_A", "tree_single_B", "trees_A_cut",
  "trees_A_small", "trees_B_small", "trees_A_medium", "trees_B_medium", "trees_A_large", "trees_B_large",
  "rock_single_A", "rock_single_B", "rock_single_C", "rock_single_D", "rock_single_E",
  "hill_single_A", "hill_single_B", "hill_single_C",
  "hills_A", "hills_B", "hills_C", "hills_A_trees", "hills_B_trees", "hills_C_trees",
  "mountain_A", "mountain_B", "mountain_C",
  "mountain_A_grass", "mountain_B_grass", "mountain_C_grass",
  "mountain_A_grass_trees", "mountain_B_grass_trees", "mountain_C_grass_trees",
  "waterplant_A", "waterplant_B", "waterplant_C", "waterlily_A", "waterlily_B",
  "boat", "boatrack", "anchor", "crate_long_A",
  "hex_river_A_curvy", "hex_river_crossing_A", "hex_river_crossing_B", "building_bridge_A", "building_bridge_B",
  ...COAST_LETTERS.map((l) => `hex_coast_${l}`),
  ...LETTERS.map((l) => `hex_road_${l}`),
  ...LETTERS.slice(0, 12).map((l) => `hex_river_${l}`),
] as const;

/**
 * Loose nature (KayKit Forest Nature Pack): trees, bushes, grass tufts and rocks scattered inside land hexes. Each
 * model's scale brings it to the hex pack's size (its trees are about four times taller than the hex pack's).
 */
export interface NatureLook { model: string; scale: number }
export const NATURE = {
  // two kinds of stand: round broadleaf trees and tall narrow ones; a wood is mostly one kind
  broadleaf: [
    { model: "Tree_1_A_Color1", scale: 0.3 }, { model: "Tree_1_B_Color1", scale: 0.25 },
    { model: "Tree_3_A_Color1", scale: 0.34 }, { model: "Tree_3_B_Color1", scale: 0.28 },
  ],
  tall: [
    { model: "Tree_2_A_Color1", scale: 0.27 }, { model: "Tree_2_B_Color1", scale: 0.21 }, { model: "Tree_2_C_Color1", scale: 0.18 },
    { model: "Tree_4_A_Color1", scale: 0.24 }, { model: "Tree_4_B_Color1", scale: 0.19 },
  ],
  bare: [{ model: "Tree_Bare_1_A_Color1", scale: 0.36 }, { model: "Tree_Bare_1_B_Color1", scale: 0.33 }, { model: "Tree_Bare_2_A_Color1", scale: 0.28 }],
  bushes: [
    { model: "Bush_1_B_Color1", scale: 0.5 }, { model: "Bush_1_C_Color1", scale: 0.38 }, { model: "Bush_2_A_Color1", scale: 0.5 },
    { model: "Bush_2_B_Color1", scale: 0.36 }, { model: "Bush_2_C_Color1", scale: 0.24 }, { model: "Bush_3_A_Color1", scale: 0.48 },
    { model: "Bush_3_B_Color1", scale: 0.4 }, { model: "Bush_4_A_Color1", scale: 0.55 }, { model: "Bush_4_B_Color1", scale: 0.42 },
  ],
  grass: [
    { model: "Grass_1_A_Color1", scale: 0.42 }, { model: "Grass_1_B_Color1", scale: 0.4 }, { model: "Grass_1_C_Color1", scale: 0.36 },
    { model: "Grass_1_D_Color1", scale: 0.34 },
  ],
  reeds: [{ model: "Grass_2_A_Color1", scale: 0.34 }, { model: "Grass_2_B_Color1", scale: 0.32 }, { model: "Grass_2_C_Color1", scale: 0.3 }],
  // rocks by size: pebbles, stones and boulders, scaled by width
  pebbles: [
    { model: "Rock_1_A_Color1", scale: 0.33 }, { model: "Rock_1_B_Color1", scale: 0.34 }, { model: "Rock_1_C_Color1", scale: 0.33 },
    { model: "Rock_2_A_Color1", scale: 0.9 }, { model: "Rock_2_B_Color1", scale: 0.32 },
  ],
  stones: [
    { model: "Rock_1_D_Color1", scale: 0.36 }, { model: "Rock_1_E_Color1", scale: 0.38 }, { model: "Rock_1_F_Color1", scale: 0.42 },
    { model: "Rock_2_C_Color1", scale: 0.32 }, { model: "Rock_3_A_Color1", scale: 0.45 }, { model: "Rock_3_B_Color1", scale: 0.5 },
    { model: "Rock_3_C_Color1", scale: 0.5 }, { model: "Rock_3_D_Color1", scale: 0.46 }, { model: "Rock_3_E_Color1", scale: 0.36 },
    { model: "Rock_3_F_Color1", scale: 0.36 },
  ],
  boulders: [
    { model: "Rock_2_D_Color1", scale: 0.4 }, { model: "Rock_3_G_Color1", scale: 0.4 }, { model: "Rock_3_H_Color1", scale: 0.38 },
    { model: "Rock_3_J_Color1", scale: 0.38 }, { model: "Rock_3_K_Color1", scale: 0.3 },
  ],
} satisfies Record<string, readonly NatureLook[]>;
export const NATURE_MODELS = Object.values(NATURE).flat().map((n) => n.model);

/** A stockpile model: its scale, and how far to raise it so it stands on the ground. `copies`: where each copy of the
 *  model stands, in its own units (one, in the middle, by default). */
export interface PileLook { model: string; scale: number; lift?: number; copies?: readonly (readonly [number, number, number])[] }
const CASKS: readonly (readonly [number, number, number])[] = [[-0.105, 0, -0.06], [0.105, 0, -0.06], [0, 0, 0.12]]; // three on the ground

/**
 * Stockpiles (KayKit Resource Bits): the model for a small, a medium and a large pile of each good. The pack has no
 * loaf, so bread is a bare pallet and the scene puts the bread icon over it.
 */
export const PILES: Record<string, readonly [PileLook, PileLook, PileLook]> = {
  grain: [{ model: "Pallet_Wood_Covered_A", scale: 0.4 }, { model: "Pallet_Wood_Covered_A", scale: 0.49 }, { model: "Pallet_Wood_Covered_A", scale: 0.58 }],
  flax: [{ model: "Textiles_C", scale: 0.5 }, { model: "Pallet_Wood_Covered_B", scale: 0.47 }, { model: "Pallet_Wood_Covered_B", scale: 0.58 }],
  timber: [{ model: "Wood_Log_A", scale: 0.55, lift: 0.28 }, { model: "Wood_Log_B", scale: 0.75, lift: 0.28 }, { model: "Wood_Log_Stack", scale: 0.6 }],
  clay: [{ model: "Copper_Nugget_Small", scale: 4, lift: 0.06 }, { model: "Copper_Nuggets", scale: 0.85, lift: 0.03 }, { model: "Copper_Nugget_Large", scale: 2.4, lift: 0.23 }],
  bread: [{ model: "Pallet_Wood", scale: 0.36 }, { model: "Pallet_Wood", scale: 0.47 }, { model: "Pallet_Wood", scale: 0.58 }],
  cloth: [{ model: "Textiles_A", scale: 0.7 }, { model: "Textiles_Stack_Small", scale: 0.46, lift: 0.04 }, { model: "Textiles_Stack_Large_Colored", scale: 0.6, lift: 0.04 }],
  bricks: [{ model: "Copper_Bars_Stack_Small", scale: 0.75 }, { model: "Copper_Bars_Stack_Medium", scale: 0.75 }, { model: "Copper_Bars_Stack_Large", scale: 0.6 }],
  furniture: [{ model: "Wood_Planks_Stack_Small", scale: 0.5 }, { model: "Wood_Planks_Stack_Medium", scale: 0.52 }, { model: "Wood_Planks_Stack_Large", scale: 0.6 }],
  wine: [{ model: WINE_CASK, scale: 2.4 }, { model: WINE_CASK, scale: 2.1, copies: CASKS },
    { model: WINE_CASK, scale: 2.1, copies: [...CASKS, [0, 0.212, 0]] }],
  coin: [{ model: "Gold_Nuggets", scale: 0.6, lift: 0.03 }, { model: "Gold_Bars_Stack_Small", scale: 0.75 }, { model: "Gold_Bars_Stack_Medium", scale: 0.75 }],
};
/** Goods whose pile carries the good's icon, because its model does not show the good. */
export const BADGED: ReadonlySet<string> = new Set(["bread"]);

/** The size of a pile: 0 small (under 10), 1 medium (under 100), 2 large. It steps with the logarithm. */
export const pileStep = (qty: number): 0 | 1 | 2 => (qty < 10 ? 0 : qty < 100 ? 1 : 2);

/** Every glTF model the scene may draw. Procedural `craft_*` models are generated in `craft.ts`. */
export const MODELS: readonly string[] = [...new Set([
  ...[...Object.values(LOOKS), UNKNOWN].flatMap((l) => l.levels.flat(2).flatMap((p) => ROOFS.map((roof) => inRoof(p.model, roof)))),
  TILE_MODEL, YARD_MODEL, MARKET_TENT, CASTLE_MODEL, ...CASTLE_TOWERS, CASTLE_BANNER, STABLES_MODEL, WELL_MODEL, DOCKS_MODEL, SHIPYARD_MODEL, WATCHTOWER_MODEL,
  SHIP_MODEL, ...Object.values(SITE_MODELS), SCAFFOLD_MODEL, ...CRATE_MODELS,
  ...ROOFS.flatMap((r) => [MEEPLE_MODEL(r), FLAG_MODEL(r), TOKEN_MODEL(r), STAND_MODEL(r)]), ...ROOFS.map(CART_OF), MERCHANT_CART, ...HORSES,
  ...ROOFS.map(HORSE_OF), HORSE_SADDLE, SACK_MODEL, NUGGET_MODEL, TREASURY_WAGON, ...GOLD,
  FENCE_MODEL, STONE_FENCE_MODEL, CART_MODEL, ...PLAZA_PROPS, ...DRESSING_MODELS.map((d) => d.model),
  ...Object.values(LANDMARK_LOOKS).flatMap((l) => l.pieces.flatMap((p) => ROOFS.map((roof) => inRoof(p.model, roof)))),
  ...Object.values(MONUMENT_LOOKS).flatMap((l) => l.pieces.flatMap((p) => (l.owned ? ROOFS.map((roof) => inRoof(p.model, roof)) : [p.model]))),
  TOWN_GROUND, ...Object.values(CASTLE_L1), ...Object.values(DECOR).flat().flatMap((m) => ROOFS.map((roof) => inRoof(m, roof))),
  ...LAND_MODELS, ...NATURE_MODELS,
  ...Object.values(PILES).flat().map((p) => p.model),
])].filter((m) => !m.startsWith("craft_"));

export function mix(a: number, b: number, t: number): number {
  const ch = (s: number) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

export function hsl(h: number, s: number, l: number): number {
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return (f(0) << 16) | (f(8) << 8) | f(4);
}

/** A distinct hue per seat, stable for any N (the golden angle). Muted, to sit on the clay ground. */
export const seatColor = (index: number): number => hsl((index * 137.508) % 360, 0.38, 0.6);

export const css = (c: number): string => `#${c.toString(16).padStart(6, "0")}`;
