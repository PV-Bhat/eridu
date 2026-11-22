// How things look: which KayKit model draws which building, and the colours of goods, good families and seats.
// These tables are decoration only. Nothing here is a game rule.

export type Family = "housing" | "food" | "textiles" | "materials" | "furniture" | "other";

export const FAMILY_COLOR: Record<Family, number> = {
  housing: 0xffffff,
  food: 0xe9b949,
  textiles: 0x7f8fe6,
  materials: 0xd0744f,
  furniture: 0x58a36c,
  other: 0xb48ab8,
};

export const FAMILY_LABEL: Record<Family, string> = {
  housing: "houses (pack colours)",
  food: "food: farm, bakery",
  textiles: "textiles: flax field, weavery",
  materials: "materials: clay pit, kiln",
  furniture: "furniture: woodlot, joinery",
  other: "a type this viewer does not know",
};

/** One colour per good. A raw good and its processed good share a hue; the processed one is deeper. */
export const ITEM_COLOR: Record<string, number> = {
  grain: 0xf2d16b,
  bread: 0xd98a1f,
  flax: 0xa9b8ff,
  cloth: 0x5a63d8,
  clay: 0xe8a07a,
  bricks: 0xb8482c,
  timber: 0x8fd08f,
  furniture: 0x2f8f5b,
  coin: 0xfff3a8,
};
export const UNKNOWN_ITEM_COLOR = 0xff4fd8;

export type BuildingKind = "house" | "processor" | "extractor" | "unknown";

export interface Look {
  kind: BuildingKind;
  family: Family;
  /** The model for levels 1, 2 and 3 (houses and processors), or the ground tile (extractors). */
  models: readonly [string, string, string];
  /** Extractors: the small piece repeated on the tile, three per level. */
  prop?: { model: string; scale: number; tint: number };
}

const HOUSE = ["building_B", "building_F", "building_H"] as const; // plain fronts, taller by level
const SHOP = ["building_A", "building_E", "building_G"] as const; // fronts with an awning, taller by level
const FIELD = ["base", "base", "base"] as const;

const LOOKS: Record<string, Look> = {
  house: { kind: "house", family: "housing", models: HOUSE },
  bakery: { kind: "processor", family: "food", models: SHOP },
  weavery: { kind: "processor", family: "textiles", models: SHOP },
  kiln: { kind: "processor", family: "materials", models: SHOP },
  joinery: { kind: "processor", family: "furniture", models: SHOP },
  farm: { kind: "extractor", family: "food", models: FIELD, prop: { model: "bush", scale: 1.9, tint: 0xffe066 } },
  "flax field": { kind: "extractor", family: "textiles", models: FIELD, prop: { model: "bush", scale: 1.9, tint: 0x8f9cff } },
  "clay pit": { kind: "extractor", family: "materials", models: FIELD, prop: { model: "box_A", scale: 2.2, tint: 0xe08a5e } },
  woodlot: { kind: "extractor", family: "furniture", models: FIELD, prop: { model: "bush", scale: 2.6, tint: 0x6fbf73 } },
};
const UNKNOWN: Look = { kind: "unknown", family: "other", models: ["building_D", "building_D", "building_D"] };

export const look = (type: string): Look => LOOKS[type] ?? UNKNOWN;
export const knownType = (type: string): boolean => type in LOOKS;

/** Heights of the models, in world units, read from the pack's files. */
export const MODEL_HEIGHT: Record<string, number> = {
  building_A: 1.65, building_B: 1.65, building_C: 2.98, building_D: 2.97, building_E: 2.35, building_F: 2.35,
  building_G: 2.98, building_H: 3.05, base: 0.1,
};

/** Every model the scene may draw. They are loaded once. */
export const MODELS = [
  "building_A", "building_B", "building_D", "building_E", "building_F", "building_G", "building_H", "base",
  "road_straight", "road_corner", "road_tsplit", "road_junction", "bush", "box_A", "box_B", "bench", "streetlight",
  "watertower", "car_sedan", "car_taxi", "car_hatchback", "car_stationwagon",
] as const;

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

/** A distinct hue per seat, stable for any N (the golden angle). */
export const seatColor = (index: number): number => hsl((index * 137.508) % 360, 0.55, 0.62);

export const css = (c: number): string => `#${c.toString(16).padStart(6, "0")}`;
