// How things look: which KayKit model draws which building, and the colours of seats. A building's job reads from
// its shape: a grain field, a windmill, a mine. These tables are decoration only. Nothing here is a game rule.

export type BuildingKind = "house" | "processor" | "extractor" | "unknown";
/** Multipliers on a model's colours; a part may go above 1, to pull a colour somewhere a plain tint cannot. */
export type Gain = readonly [number, number, number];

/** One model of a building, placed on the building's hex. */
export interface Piece { model: string; scale: number; dx?: number; dy?: number; dz?: number; rot?: number; gain?: Gain }

export interface Look {
  kind: BuildingKind;
  /** The pieces for levels 1, 2 and 3. A higher level is a bigger model, or one more prop beside it. */
  levels: readonly [readonly Piece[], readonly Piece[], readonly Piece[]];
  /** The height of each level's building, in world units: where its flows start and end. */
  height: readonly [number, number, number];
}

const RED = (name: string) => `building_${name}_red`; // terracotta roofs for every building: they suit the clay palette
const SPOTS: readonly (readonly [number, number])[] = [[0.72, 0.3], [0.3, 0.74], [-0.2, 0.82]]; // the front of a hex
const props = (model: string, scale: number, n: number): Piece[] =>
  SPOTS.slice(0, n).map(([dx, dz], i) => ({ model, scale, dx, dz, rot: i }));

/** A workshop: the same model, a fifth bigger each level, with a crate beside it for each level above the first. */
function workshop(model: string, tall: number, dy = 0): Look {
  const sizes = [1, 1.2, 1.4] as const;
  const level = (i: number): Piece[] => [{ model, scale: sizes[i]!, dy: dy * sizes[i]!, dx: -0.12 * i, dz: -0.12 * i }, ...props("crate_B_big", 1.7, i)];
  return { kind: "processor", levels: [level(0), level(1), level(2)], height: [tall, tall * 1.2, tall * 1.4] };
}

/** A field or a pit: a whole hex, with one more prop each level. */
function ground(pieces: readonly Piece[], prop: string, propScale: number, tall: number): Look {
  const level = (i: number): Piece[] => [...pieces, ...props(prop, propScale, i)];
  return { kind: "extractor", levels: [level(0), level(1), level(2)], height: [tall, tall, tall] };
}

const FLAX: Gain = [0.3, 0.95, 3.4]; // pulls the grain field's gold towards the blue-green of a flax field

const LOOKS: Record<string, Look> = {
  house: { kind: "house", levels: [[{ model: RED("home_A"), scale: 1.3 }], [{ model: RED("home_B"), scale: 1.3 }], [{ model: RED("tavern"), scale: 1.3 }]],
    height: [1.2, 1.65, 1.7] },
  bakery: workshop(RED("windmill"), 1.9),
  weavery: workshop(RED("watermill"), 1.5, 0.3),
  kiln: workshop(RED("blacksmith"), 1.0),
  joinery: workshop(RED("lumbermill"), 1.6),
  farm: ground([{ model: "building_grain", scale: 1 }], "barrel", 1.8, 0.4),
  "flax field": ground([{ model: "building_grain", scale: 1, gain: FLAX }], "barrel", 1.8, 0.4),
  "clay pit": ground([{ model: RED("mine"), scale: 0.95 }], "resource_stone", 1.2, 1.1),
  woodlot: { kind: "extractor", height: [1.2, 1.0, 1.0], levels: [
    [{ model: "trees_A_medium", scale: 1 }],
    [{ model: "trees_A_large", scale: 1 }, { model: "resource_lumber", scale: 1.3, dx: 0.5, dz: 0.75 }],
    [{ model: "trees_A_large", scale: 1 }, { model: "resource_lumber", scale: 1.3, dx: 0.5, dz: 0.75 },
      { model: "resource_lumber", scale: 1.3, dx: -0.1, dz: 0.92, rot: 1 }],
  ] },
};
const WELL: Piece[] = [{ model: RED("well"), scale: 1.4 }];
const UNKNOWN: Look = { kind: "unknown", levels: [WELL, WELL, WELL], height: [1.2, 1.2, 1.2] };

export const look = (type: string): Look => LOOKS[type] ?? UNKNOWN;
export const knownType = (type: string): boolean => type in LOOKS;

/** Other pieces of the scene. */
export const TILE_MODEL = "hex_grass";
export const YARD_MODEL = "building_dirt";
export const MARKET_MODEL = RED("market");
export const SITE_MODEL = "building_stage_B"; // a building being built
export const SCAFFOLD_MODEL = "building_scaffolding"; // around anything being built or upgraded
export const CRATE_MODELS = ["crate_A_big", "crate_B_big"] as const; // a commission
export const TRADER_MODELS = { tent: "tent", crate: "crate_long_A", barrow: "wheelbarrow" } as const;
export const EDGE_MODELS = ["tree_single_A", "tree_single_B", "trees_A_small", "rock_single_C"] as const; // the outer meadow

/** A stockpile model: its scale, and how far to raise it so it stands on the ground. */
export interface PileLook { model: string; scale: number; lift?: number }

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
  coin: [{ model: "Gold_Nuggets", scale: 0.6, lift: 0.03 }, { model: "Gold_Bars_Stack_Small", scale: 0.75 }, { model: "Gold_Bars_Stack_Medium", scale: 0.75 }],
};
/** Goods whose pile carries the good's icon, because its model does not show the good. */
export const BADGED: ReadonlySet<string> = new Set(["bread"]);

/** The size of a pile: 0 small (under 10), 1 medium (under 100), 2 large. It steps with the logarithm. */
export const pileStep = (qty: number): 0 | 1 | 2 => (qty < 10 ? 0 : qty < 100 ? 1 : 2);

/** Every model the scene may draw. They are loaded once. */
export const MODELS: readonly string[] = [...new Set([
  ...[...Object.values(LOOKS), UNKNOWN].flatMap((l) => l.levels.flat().map((p) => p.model)),
  TILE_MODEL, YARD_MODEL, MARKET_MODEL, SITE_MODEL, SCAFFOLD_MODEL, ...CRATE_MODELS, ...Object.values(TRADER_MODELS), ...EDGE_MODELS,
  ...Object.values(PILES).flat().map((p) => p.model),
])];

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
