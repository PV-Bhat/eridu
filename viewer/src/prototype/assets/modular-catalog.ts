/**
 * OpenEridu — Stackable Modular Cyber-Sumer Catalog (`modular-catalog.ts`)
 *
 * Verbatim TypeScript mirror of `openeridu/modular_catalog.json` (single source of truth):
 *   - Exact logarithmic score-gated `HEIGHT_CURVE` & `maxHeightForCityScore(score)`
 *   - 8 cohesive Cyber-Sumer material palettes
 *   - 32 catalog entries across 5 socket-snapped slots:
 *       podium (6), body (10), setback (6), crown (6), wings (4, incl. "none")
 *   - Curated starter presets spanning 14m guildhalls -> 48m landmarks -> 165m maxed-out arcologies
 */

import type { ModularSlot, ModularStackSpec } from "../types";

export interface ModularPaletteDef {
  id: string;
  name: string;
  wall: string;
  stone: string;
  roof: string;
  glazed: string;
  metal: string;
  timber: string;
  glass: string;
  foliage: string;
  water: string;
  emissive: string;
}

export interface ModularModuleDef {
  id: string;
  slot: ModularSlot;
  name: string;
  minTier: number;
  heightMeters: number;
  baseWidthMeters: number;
  topSocketMeters: number;
  taperFactor: number;
  computeWeight: number;
  tags: readonly string[];
  description: string;
}

export const MODULAR_SCHEMA_VERSION = "modular_v1" as const;

export const MODULAR_HEIGHT_CURVE = {
  description:
    "Strict logarithmic score-gated max building height in meters: 14.0m at <=10k, 29.5m at 100k, 45.7m at 500k, 54.0m at 1M, 87.5m at 10M, 130.0m at 100M, 181.5m at 1B, 222.8m at 5B, 260.0m at 20B+ (cap reached at ~18.7B).",
  minScore: 10_000,
  baseMeters: 14.0,
  linearCoeff: 11.0,
  quadCoeff: 4.5,
  maxMeters: 260.0,
} as const;

/**
 * Exact logarithmic score-to-height ceiling matching Python `openeridu/modules.py` 1:1:
 *   10k -> 14.0m, 100k -> 29.5m, 500k -> 45.7m, 933k -> 53.1m, 1M -> 54.0m,
 *   10M -> 87.5m, 100M -> 130.0m, 1B -> 181.5m, 5B -> 222.8m, 20B+ -> 260.0m (cap reached at ~18.7B)
 */
export function maxHeightForCityScore(score: number): number {
  const s = Number.isFinite(score) ? score : 0;
  if (s <= MODULAR_HEIGHT_CURVE.minScore) {
    return MODULAR_HEIGHT_CURVE.baseMeters;
  }
  const x = Math.log10(Math.max(MODULAR_HEIGHT_CURVE.minScore, s)) - 4.0;
  const raw =
    MODULAR_HEIGHT_CURVE.baseMeters +
    MODULAR_HEIGHT_CURVE.linearCoeff * x +
    MODULAR_HEIGHT_CURVE.quadCoeff * x * x;
  return Math.round(Math.min(MODULAR_HEIGHT_CURVE.maxMeters, raw) * 10) / 10;
}

export const MODULAR_PALETTES: readonly ModularPaletteDef[] = [
  {
    id: "sumerian_travertine",
    name: "Sumerian Travertine & Lapis",
    wall: "#d6c6a8",
    stone: "#b5a07d",
    roof: "#9a4830",
    glazed: "#214574",
    metal: "#b9883c",
    timber: "#5b3c24",
    glass: "#26374a",
    foliage: "#49753c",
    water: "#3ba2b2",
    emissive: "#ffca6b",
  },
  {
    id: "kiln_basalt",
    name: "Kiln Basalt & Ember Bronze",
    wall: "#504742",
    stone: "#38312d",
    roof: "#7a3524",
    glazed: "#3a4a5e",
    metal: "#c6773a",
    timber: "#3f281a",
    glass: "#242c36",
    foliage: "#4b683b",
    water: "#368694",
    emissive: "#ff8d3d",
  },
  {
    id: "hanging_oasis",
    name: "Hanging Oasis & Verdigris",
    wall: "#dfd0b4",
    stone: "#b8aa88",
    roof: "#49796b",
    glazed: "#2e6d68",
    metal: "#b88c42",
    timber: "#6b472a",
    glass: "#2b4b54",
    foliage: "#457d3a",
    water: "#3ab0be",
    emissive: "#ffd67a",
  },
  {
    id: "ishtar_lapis",
    name: "Ishtar Gate Lapis & Gold",
    wall: "#e2d5ba",
    stone: "#beab8a",
    roof: "#234a7a",
    glazed: "#1d4273",
    metal: "#d4a448",
    timber: "#563820",
    glass: "#1e3450",
    foliage: "#48743d",
    water: "#3aa6bc",
    emissive: "#ffe08c",
  },
  {
    id: "terracotta_guild",
    name: "Fired Terracotta & Sage",
    wall: "#d1ad88",
    stone: "#a97d56",
    roof: "#a64c30",
    glazed: "#44786b",
    metal: "#b5853b",
    timber: "#523520",
    glass: "#2a3b47",
    foliage: "#527841",
    water: "#3d98a6",
    emissive: "#ffc55e",
  },
  {
    id: "alabaster_citadel",
    name: "Alabaster Citadel & Indigo",
    wall: "#e5dbc5",
    stone: "#c5ae86",
    roof: "#46586e",
    glazed: "#274166",
    metal: "#bd8d3b",
    timber: "#5c3e26",
    glass: "#283649",
    foliage: "#4c7440",
    water: "#3ca2b5",
    emissive: "#ffdb82",
  },
  {
    id: "cedar_mercantile",
    name: "Cedar & Ochre Guildhouse",
    wall: "#ddd0b8",
    stone: "#bea57e",
    roof: "#8e482e",
    glazed: "#4c6c47",
    metal: "#a87a38",
    timber: "#6e4626",
    glass: "#2c3d47",
    foliage: "#4f7a3f",
    water: "#3c9aa8",
    emissive: "#ffca66",
  },
  {
    id: "obsidian_observatory",
    name: "Obsidian Slate & Astral Gold",
    wall: "#535862",
    stone: "#393d45",
    roof: "#2d4b73",
    glazed: "#265285",
    metal: "#cea048",
    timber: "#3c2b22",
    glass: "#1f2d3e",
    foliage: "#456b43",
    water: "#3797b0",
    emissive: "#ffe296",
  },
];

export const MODULAR_MODULES: readonly ModularModuleDef[] = [
  // ---- PODIUMS (6) ----
  {
    id: "grand_stair_plinth",
    slot: "podium",
    name: "Grand Stairway Plinth",
    minTier: 3,
    heightMeters: 4.8,
    baseWidthMeters: 13.6,
    topSocketMeters: 10.6,
    taperFactor: 1.0,
    computeWeight: 6,
    tags: ["civic", "monumental", "stairs"],
    description:
      "Stepped ashlar stone podium with axial grand staircases, bronze portal doors, stone balusters, and corner lantern braziers.",
  },
  {
    id: "bazaar_arcade_base",
    slot: "podium",
    name: "Vaulted Bazaar Arcade",
    minTier: 3,
    heightMeters: 4.5,
    baseWidthMeters: 13.2,
    topSocketMeters: 10.8,
    taperFactor: 1.0,
    computeWeight: 5,
    tags: ["market", "trade", "arcade"],
    description:
      "Ground-floor vaulted stone market arcade with arched colonnades, cedar shop awnings, dressed corner piers, and carved cornice.",
  },
  {
    id: "fortified_bastion_base",
    slot: "podium",
    name: "Fortified Bastion Base",
    minTier: 3,
    heightMeters: 5.2,
    baseWidthMeters: 14.0,
    topSocketMeters: 10.6,
    taperFactor: 1.0,
    computeWeight: 7,
    tags: ["citadel", "fortress", "stone"],
    description:
      "Battered masonry fortress plinth with chamfered quoins, arched gatehouse, machicolation cornice, and flanking torch sconces.",
  },
  {
    id: "courtyard_cloister_base",
    slot: "podium",
    name: "Peristyle Cloister Court",
    minTier: 4,
    heightMeters: 4.8,
    baseWidthMeters: 14.2,
    topSocketMeters: 10.4,
    taperFactor: 1.0,
    computeWeight: 7,
    tags: ["garden", "colonnade", "water"],
    description:
      "Open peristyle colonnade framing turquoise reflecting pools, cypress planters, carved entablatures, and stone terrace aprons.",
  },
  {
    id: "kiln_foundry_plinth",
    slot: "podium",
    name: "Kiln Foundry Podium",
    minTier: 3,
    heightMeters: 5.0,
    baseWidthMeters: 13.8,
    topSocketMeters: 10.8,
    taperFactor: 1.0,
    computeWeight: 6,
    tags: ["industrial", "kiln", "basalt"],
    description:
      "Heavy ashlar-and-basalt craft podium with recessed arched furnace grates, glowing hearth vents, riveted copper flues, and iron tie-beams.",
  },
  {
    id: "canal_colonnade_base",
    slot: "podium",
    name: "Ishtar Portico Base",
    minTier: 4,
    heightMeters: 5.4,
    baseWidthMeters: 14.0,
    topSocketMeters: 10.6,
    taperFactor: 1.0,
    computeWeight: 8,
    tags: ["ceremonial", "lapis", "colonnade"],
    description:
      "Double-height Sumerian columned portico with glazed Ishtar-Gate dado frieze, overhanging carved stone deck, and twin ceremonial ramps.",
  },

  // ---- BODY TIERS (10) ----
  {
    id: "lancet_ashlar_hall",
    slot: "body",
    name: "Lancet Ashlar Hall",
    minTier: 3,
    heightMeters: 4.6,
    baseWidthMeters: 10.6,
    topSocketMeters: 10.2,
    taperFactor: 0.96,
    computeWeight: 5,
    tags: ["stone", "windows", "classic"],
    description:
      "Dressed-stone civic chamber with deep recessed arched windows, warm glowing sashes, corner pilasters, and dentil cornice.",
  },
  {
    id: "terracotta_loggia_tier",
    slot: "body",
    name: "Terracotta Eave Loggia",
    minTier: 3,
    heightMeters: 4.8,
    baseWidthMeters: 10.6,
    topSocketMeters: 9.8,
    taperFactor: 0.94,
    computeWeight: 6,
    tags: ["terracotta", "loggia", "eaves"],
    description:
      "Wrap-around arched balcony gallery crowned by overhanging pitched terracotta tiled eave skirts and carved timber rafter tails.",
  },
  {
    id: "ishtar_lapis_gallery",
    slot: "body",
    name: "Ishtar Lapis Gallery",
    minTier: 4,
    heightMeters: 5.0,
    baseWidthMeters: 10.6,
    topSocketMeters: 10.0,
    taperFactor: 0.95,
    computeWeight: 7,
    tags: ["lapis", "ceremonial", "glazed"],
    description:
      "Ceremonial glazed-lapis tiled chamber framed by burnished bronze relief bands, narrow arched lancets, and stepped merlons.",
  },
  {
    id: "hanging_garden_terrace",
    slot: "body",
    name: "Hanging Garden Tier",
    minTier: 4,
    heightMeters: 4.8,
    baseWidthMeters: 10.8,
    topSocketMeters: 9.4,
    taperFactor: 0.91,
    computeWeight: 8,
    tags: ["garden", "greenery", "terrace"],
    description:
      "Recessed botanical chamber wrapped in stone planter troughs, sculpted cypress and palm canopies, cedar trellises, and water spouts.",
  },
  {
    id: "buttressed_nave_tier",
    slot: "body",
    name: "Buttressed Cathedral Nave",
    minTier: 4,
    heightMeters: 5.4,
    baseWidthMeters: 10.6,
    topSocketMeters: 9.8,
    taperFactor: 0.94,
    computeWeight: 8,
    tags: ["monumental", "buttress", "tall"],
    description:
      "Tall ribbed masonry chamber braced by tapered stone piers and flying buttresses framing tall mullioned lancet glazing.",
  },
  {
    id: "cedar_lattice_atrium",
    slot: "body",
    name: "Cedar Mashrabiya Atrium",
    minTier: 3,
    heightMeters: 4.4,
    baseWidthMeters: 10.4,
    topSocketMeters: 10.0,
    taperFactor: 0.96,
    computeWeight: 6,
    tags: ["timber", "mercantile", "warm"],
    description:
      "Mercantile guild chamber with corbeled cedar lattice bay windows, overhanging tiled eaves, and warm lantern sill strips.",
  },
  {
    id: "octagonal_rotunda_drum",
    slot: "body",
    name: "Octagonal Rotunda Drum",
    minTier: 4,
    heightMeters: 5.0,
    baseWidthMeters: 10.2,
    topSocketMeters: 9.2,
    taperFactor: 0.92,
    computeWeight: 7,
    tags: ["octagonal", "observatory", "arches"],
    description:
      "Chamfered 8-sided ashlar drum wrapped in blind arches, twin bronze astragal rings, recessed oculi, and stepped octagonal cornice.",
  },
  {
    id: "kiln_furnace_tier",
    slot: "body",
    name: "Smelter & Forge Tier",
    minTier: 3,
    heightMeters: 4.8,
    baseWidthMeters: 10.6,
    topSocketMeters: 10.0,
    taperFactor: 0.95,
    computeWeight: 6,
    tags: ["industrial", "ember", "copper"],
    description:
      "Artisan masonry forge floor with glowing recessed hearth slits, riveted bronze exhaust ducts, reinforced piers, and timber gallery.",
  },
  {
    id: "colonnaded_treasury_tier",
    slot: "body",
    name: "Peristyle Treasury Hall",
    minTier: 5,
    heightMeters: 5.2,
    baseWidthMeters: 10.6,
    topSocketMeters: 9.8,
    taperFactor: 0.94,
    computeWeight: 9,
    tags: ["colonnade", "treasury", "bronze"],
    description:
      "Peripteral hall encircled by fluted stone columns, recessed dark treasury vaults, gilded bronze architrave, and carved frieze.",
  },
  {
    id: "cantilever_chancery_hall",
    slot: "body",
    name: "Corbeled Chancery Hall",
    minTier: 5,
    heightMeters: 5.0,
    baseWidthMeters: 10.6,
    topSocketMeters: 10.0,
    taperFactor: 0.95,
    computeWeight: 8,
    tags: ["clerestory", "corbel", "guild"],
    description:
      "Stone-corbeled council floor with broad bronze-mullioned clerestory bays, overhanging tiled eaves, and corner lantern finials.",
  },

  // ---- SETBACKS (6) ----
  {
    id: "stepped_ziggurat_collar",
    slot: "setback",
    name: "Stepped Ziggurat Setback",
    minTier: 4,
    heightMeters: 2.8,
    baseWidthMeters: 10.6,
    topSocketMeters: 8.4,
    taperFactor: 0.80,
    computeWeight: 5,
    tags: ["ziggurat", "setback", "stepped"],
    description:
      "Three-step monumental Sumerian setback transition with glazed tile risers, corner obelisk finials, and walkable parapet ledge.",
  },
  {
    id: "belvedere_colonnade_deck",
    slot: "setback",
    name: "Belvedere Colonnade Deck",
    minTier: 4,
    heightMeters: 3.0,
    baseWidthMeters: 10.6,
    topSocketMeters: 8.2,
    taperFactor: 0.79,
    computeWeight: 6,
    tags: ["balcony", "colonnade", "panoramic"],
    description:
      "Open panoramic observation deck framed by carved stone balustrades, slender column ring, tiled skirt, and corner braziers.",
  },
  {
    id: "palm_oasis_setback",
    slot: "setback",
    name: "Palm Oasis Terrace",
    minTier: 4,
    heightMeters: 2.8,
    baseWidthMeters: 10.8,
    topSocketMeters: 8.2,
    taperFactor: 0.78,
    computeWeight: 6,
    tags: ["garden", "palms", "terrace"],
    description:
      "Wide terraced rooftop garden with stone planter curbs, corner palms and cypress trees, cedar shade arbors, and paved court.",
  },
  {
    id: "water_cascade_ledge",
    slot: "setback",
    name: "Aqueduct Cascade Ledge",
    minTier: 5,
    heightMeters: 3.0,
    baseWidthMeters: 10.6,
    topSocketMeters: 8.4,
    taperFactor: 0.80,
    computeWeight: 7,
    tags: ["water", "aqueduct", "lapis"],
    description:
      "Stepped stone aqueduct terrace holding turquoise overflow basins on all four flanks with burnished bronze spouts.",
  },
  {
    id: "arched_cloister_collar",
    slot: "setback",
    name: "Tiled Cloister Transition",
    minTier: 4,
    heightMeters: 2.6,
    baseWidthMeters: 10.6,
    topSocketMeters: 8.6,
    taperFactor: 0.82,
    computeWeight: 5,
    tags: ["terracotta", "cloister", "arches"],
    description:
      "Recessed arched collar crowned by deep overhanging clay-tile hipped skirt roofs and carved corner pediments.",
  },
  {
    id: "skybridge_gallery_collar",
    slot: "setback",
    name: "Bronze Sky-Gallery Collar",
    minTier: 5,
    heightMeters: 3.2,
    baseWidthMeters: 10.6,
    topSocketMeters: 8.4,
    taperFactor: 0.80,
    computeWeight: 8,
    tags: ["bronze", "glass", "observatory"],
    description:
      "Ornate upper sky-walk gallery framed by riveted bronze trusses, mullioned glass corner bays, and beacon lanterns.",
  },

  // ---- CROWNS (6) ----
  {
    id: "terracotta_hipped_lantern",
    slot: "crown",
    name: "Terracotta Hipped Lantern",
    minTier: 3,
    heightMeters: 4.4,
    baseWidthMeters: 10.0,
    topSocketMeters: 0.0,
    taperFactor: 0.0,
    computeWeight: 5,
    tags: ["terracotta", "roof", "classic"],
    description:
      "Overhanging pitched terracotta hipped roof with timber ridge beams, raised central louvered cupola, warm glow, and bronze finial.",
  },
  {
    id: "ribbed_lapis_dome",
    slot: "crown",
    name: "Ribbed Lapis Dome",
    minTier: 4,
    heightMeters: 5.8,
    baseWidthMeters: 9.8,
    topSocketMeters: 0.0,
    taperFactor: 0.0,
    computeWeight: 7,
    tags: ["dome", "lapis", "bronze"],
    description:
      "Eight-ribbed glazed lapis dome atop an octagonal windowed tholobate drum with gilded ribs, corner cupolas, and spire finial.",
  },
  {
    id: "gilded_armillary_observatory",
    slot: "crown",
    name: "Gilded Armillary Observatory",
    minTier: 5,
    heightMeters: 6.6,
    baseWidthMeters: 9.6,
    topSocketMeters: 0.0,
    taperFactor: 0.0,
    computeWeight: 9,
    tags: ["observatory", "armillary", "gold"],
    description:
      "Open columned temple rotunda cradling interlocked burnished-bronze celestial armillary rings around a luminous amber oculus.",
  },
  {
    id: "bronze_stepped_spire",
    slot: "crown",
    name: "Bronze Ziggurat Spire",
    minTier: 5,
    heightMeters: 6.8,
    baseWidthMeters: 9.4,
    topSocketMeters: 0.0,
    taperFactor: 0.0,
    computeWeight: 8,
    tags: ["spire", "ziggurat", "bronze"],
    description:
      "Stepped monumental pinnacle clad in fluted bronze and glazed lapis bands tapering into an obelisk finial and glowing beacon.",
  },
  {
    id: "wind_catcher_pavilion",
    slot: "crown",
    name: "Badgir Wind-Catcher Court",
    minTier: 3,
    heightMeters: 4.8,
    baseWidthMeters: 10.0,
    topSocketMeters: 0.0,
    taperFactor: 0.0,
    computeWeight: 6,
    tags: ["sumerian", "windcatcher", "terracotta"],
    description:
      "Authentic twin-axis Mesopotamian wind-catcher towers flanking a tiled rooftop pavilion with carved cedar louvers and brass spires.",
  },
  {
    id: "hanging_oasis_crown",
    slot: "crown",
    name: "Hanging Oasis Sanctuary",
    minTier: 4,
    heightMeters: 5.2,
    baseWidthMeters: 10.2,
    topSocketMeters: 0.0,
    taperFactor: 0.0,
    computeWeight: 7,
    tags: ["garden", "fountain", "sanctuary"],
    description:
      "Crowned rooftop garden pavilion encircled by arched stone pergolas, sculpted cypresses, turquoise fountain basin, and gilded gazebo.",
  },

  // ---- SIDE WINGS (4) ----
  {
    id: "none",
    slot: "wings",
    name: "Clean Silhouette",
    minTier: 3,
    heightMeters: 0.0,
    baseWidthMeters: 0.0,
    topSocketMeters: 0.0,
    taperFactor: 1.0,
    computeWeight: 0,
    tags: ["clean"],
    description: "No side wing attachments.",
  },
  {
    id: "corner_watch_turrets",
    slot: "wings",
    name: "Corner Watch Turrets",
    minTier: 4,
    heightMeters: 0.0,
    baseWidthMeters: 14.4,
    topSocketMeters: 0.0,
    taperFactor: 1.0,
    computeWeight: 5,
    tags: ["turrets", "citadel", "terracotta"],
    description:
      "Four grounded octagonal stone turrets anchored to the podium corners, crowned with pitched terracotta conical roofs and bronze tips.",
  },
  {
    id: "flying_stone_buttresses",
    slot: "wings",
    name: "Flying Stone Buttresses",
    minTier: 4,
    heightMeters: 0.0,
    baseWidthMeters: 14.6,
    topSocketMeters: 0.0,
    taperFactor: 1.0,
    computeWeight: 5,
    tags: ["buttress", "monumental", "stone"],
    description:
      "Four sloped ashlar buttress piers rising from the podium apron and bracing the lower shaft with carved masonry flyers.",
  },
  {
    id: "brazier_pylon_flanks",
    slot: "wings",
    name: "Ceremonial Brazier Pylons",
    minTier: 3,
    heightMeters: 0.0,
    baseWidthMeters: 14.4,
    topSocketMeters: 0.0,
    taperFactor: 1.0,
    computeWeight: 4,
    tags: ["pylons", "braziers", "ceremonial"],
    description:
      "Four battered Sumerian corner pylons adorned with glazed lapis banners and glowing bronze fire-bowl braziers.",
  },
];

export const MODULAR_PALETTES_BY_ID: ReadonlyMap<string, ModularPaletteDef> = new Map(
  MODULAR_PALETTES.map((p) => [p.id, p] as const),
);

export const MODULAR_MODULES_BY_ID: ReadonlyMap<string, ModularModuleDef> = new Map(
  MODULAR_MODULES.map((m) => [m.id, m] as const),
);

export const MODULAR_MODULES_BY_SLOT: Readonly<Record<ModularSlot, readonly ModularModuleDef[]>> = {
  podium: MODULAR_MODULES.filter((m) => m.slot === "podium"),
  body: MODULAR_MODULES.filter((m) => m.slot === "body"),
  setback: MODULAR_MODULES.filter((m) => m.slot === "setback"),
  crown: MODULAR_MODULES.filter((m) => m.slot === "crown"),
  wings: MODULAR_MODULES.filter((m) => m.slot === "wings"),
};

/** Target city score presets for the Studio Score-to-Height Ceiling Preview selector. */
export const STUDIO_SCORE_MILESTONES: readonly { label: string; score: number; tierHint: string }[] = [
  { label: "50k Town", score: 50_000, tierHint: "T3 Guildhalls" },
  { label: "500k City", score: 500_000, tierHint: "T4 Landmarks" },
  { label: "1M Metro", score: 1_000_000, tierHint: "T4–T5 Ziggurats" },
  { label: "10M Empire", score: 10_000_000, tierHint: "T5 Spires" },
  { label: "100M Capital", score: 100_000_000, tierHint: "T6 Citadels" },
  { label: "1B+ Maxed-Out", score: 1_000_000_000, tierHint: "T6 Arcologies" },
];

export interface StarterModularPreset {
  id: string;
  name: string;
  tier: number;
  targetScore: number;
  architectNote: string;
  stack: ModularStackSpec;
}

/** Curated stackable Cyber-Sumer presets showcasing Castle-L3 craftsmanship from 18m guildhalls to 156m maxed-out arcologies. */
export const STARTER_MODULAR_PRESETS: readonly StarterModularPreset[] = [
  {
    id: "eridu-merchant-guildhall-t3",
    name: "Cedar Bazaar Guildhall",
    tier: 3,
    targetScore: 50_000,
    architectNote:
      "Proportional Sumerian market guildhouse pairing a vaulted bazaar arcade, mashrabiya bay atrium, overhanging terracotta loggia, and hipped cupola.",
    stack: {
      style: "cedar_mercantile",
      base: "bazaar_arcade_base",
      floors: ["cedar_lattice_atrium", "terracotta_loggia_tier"],
      roof: "terracotta_hipped_lantern",
      accent: "brazier_pylon_flanks",
    },
  },
  {
    id: "eridu-hanging-oasis-t4",
    name: "Hanging Oasis Ziggurat",
    tier: 4,
    targetScore: 500_000,
    architectNote:
      "Stepped peristyle courtyard sanctuary rising through terracotta loggias, lush hanging garden terraces, a palm oasis setback, and a ribbed lapis dome.",
    stack: {
      style: "hanging_oasis",
      base: "courtyard_cloister_base",
      floors: [
        "terracotta_loggia_tier",
        "hanging_garden_terrace",
        "palm_oasis_setback",
        "lancet_ashlar_hall",
        "octagonal_rotunda_drum",
      ],
      roof: "ribbed_lapis_dome",
      accent: "corner_watch_turrets",
    },
  },
  {
    id: "eridu-ishtar-citadel-t4",
    name: "Ishtar Lapis Citadel",
    tier: 4,
    targetScore: 1_000_000,
    architectNote:
      "Ceremonial Ishtar-Gate portico braced by flying stone buttresses, glazed lapis galleries, stepped ziggurat setbacks, aqueduct cascades, and a gilded armillary observatory.",
    stack: {
      style: "ishtar_lapis",
      base: "canal_colonnade_base",
      floors: [
        "buttressed_nave_tier",
        "ishtar_lapis_gallery",
        "stepped_ziggurat_collar",
        "colonnaded_treasury_tier",
        "water_cascade_ledge",
        "octagonal_rotunda_drum",
        "belvedere_colonnade_deck",
      ],
      roof: "gilded_armillary_observatory",
      accent: "flying_stone_buttresses",
    },
  },
  {
    id: "crimson-kiln-bastion-t4",
    name: "Kiln Basalt Foundry Keep",
    tier: 4,
    targetScore: 500_000,
    architectNote:
      "Fortified basalt smelter keep with glowing recessed furnace grates, riveted ember-bronze tiers, arched cloister eaves, and twin Mesopotamian wind-catchers.",
    stack: {
      style: "kiln_basalt",
      base: "kiln_foundry_plinth",
      floors: [
        "kiln_furnace_tier",
        "buttressed_nave_tier",
        "arched_cloister_collar",
        "cantilever_chancery_hall",
        "stepped_ziggurat_collar",
        "kiln_furnace_tier",
      ],
      roof: "wind_catcher_pavilion",
      accent: "corner_watch_turrets",
    },
  },
  {
    id: "anu-sovereign-arcology-t6",
    name: "Anu Sovereign Arcology (1B+)",
    tier: 6,
    targetScore: 1_000_000_000,
    architectNote:
      "Reserved strictly for maxed-out 1B+ civilizations: a 149m socket-snapped Cyber-Sumer ziggurat uniting stepped colonnades, hanging gardens, aqueduct cascades, sky-galleries, and a bronze stepped spire.",
    stack: {
      style: "sumerian_travertine",
      base: "grand_stair_plinth",
      floors: [
        "buttressed_nave_tier",
        "colonnaded_treasury_tier",
        "terracotta_loggia_tier",
        "ishtar_lapis_gallery",
        "stepped_ziggurat_collar",
        "hanging_garden_terrace",
        "lancet_ashlar_hall",
        "buttressed_nave_tier",
        "palm_oasis_setback",
        "ishtar_lapis_gallery",
        "colonnaded_treasury_tier",
        "water_cascade_ledge",
        "cantilever_chancery_hall",
        "hanging_garden_terrace",
        "belvedere_colonnade_deck",
        "octagonal_rotunda_drum",
        "ishtar_lapis_gallery",
        "skybridge_gallery_collar",
        "lancet_ashlar_hall",
        "octagonal_rotunda_drum",
        "arched_cloister_collar",
        "cantilever_chancery_hall",
        "stepped_ziggurat_collar",
        "octagonal_rotunda_drum",
        "belvedere_colonnade_deck",
        "lancet_ashlar_hall",
        "ishtar_lapis_gallery",
        "skybridge_gallery_collar",
        "octagonal_rotunda_drum",
        "colonnaded_treasury_tier",
      ],
      roof: "bronze_stepped_spire",
      accent: "flying_stone_buttresses",
    },
  },
];
