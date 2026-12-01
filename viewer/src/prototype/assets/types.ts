import type { BufferGeometry } from "three";

export type AnimatedPartMode = "spinX" | "spinZ" | "spinY" | "swayY" | "bobY";

export interface AnimatedSubPart {
  /** Geometry in local coordinates centered around its own pivot (0, 0, 0). */
  geometry: BufferGeometry;
  /** Offset of the pivot in the parent asset's local space. */
  pivot: readonly [number, number, number];
  mode: AnimatedPartMode;
}

/**
 * Multi-layer merged geometry bundle for one handcrafted Eridu 3D asset.
 *
 * - `body` uses a shared PBR material with `vertexColors: true` (plaster, stone, timber beams,
 *   terracotta brick, dark recessed windows, woven cloth, foliage, iron fittings, crates, barrels).
 * - `roof` (optional) uses a shared roof-tile PBR material tinted per-agent via
 *   `InstancedMesh.setColorAt(i, agentRoofColor)` so each agent's district has distinct identity.
 * - `animated` (optional) holds moving mechanical parts (windmill sails, lumber crane arm, etc.).
 * - `bounds` declares the exact ground footprint & height so `grid.ts` guarantees zero collisions.
 */
export interface AssetBundle {
  id: string;
  body: BufferGeometry;
  roof?: BufferGeometry;
  animated?: AnimatedSubPart;
  bounds: {
    width: number;
    depth: number;
    height: number;
  };
}

export interface AssetRegistry {
  // Residential & Civic
  houseL1: AssetBundle;
  houseL2: AssetBundle;
  houseL3: AssetBundle;
  houseL4: AssetBundle;
  greatHouse: AssetBundle;
  urbanRowHouses: AssetBundle;
  urbanMarketArcade: AssetBundle;
  imperialRowInsula: AssetBundle;
  urbanQuarterBlock: AssetBundle;
  imperialQuarterBlock: AssetBundle;
  guildHallL1: AssetBundle;
  guildHallL2: AssetBundle;
  guildHallL3: AssetBundle;

  // 4 Monumental 10^2 Classical Megacomplexes (Round 9)
  megaResidential: AssetBundle;
  megaWorkshop: AssetBundle;
  megaExtractor: AssetBundle;
  megaGuild: AssetBundle;

  // 5 Towering Tier-4 (×500) & Tier-5 (×1,000+ Apex) Medieval-Steampunk / Sumerpunk Landmarks (Round 10!)
  citadelResidential: AssetBundle;
  citadelWorkshop: AssetBundle;
  citadelExtractor: AssetBundle;
  citadelGuild: AssetBundle;
  apexZiggurat: AssetBundle;

  // 5 Workshops / Processors (each with distinct silhouette & yard props)
  bakeryL1: AssetBundle;
  bakeryL2: AssetBundle;
  bakeryL3: AssetBundle;
  weaveryL1: AssetBundle;
  weaveryL2: AssetBundle;
  weaveryL3: AssetBundle;
  kilnL1: AssetBundle;
  kilnL2: AssetBundle;
  kilnL3: AssetBundle;
  joineryL1: AssetBundle;
  joineryL2: AssetBundle;
  joineryL3: AssetBundle;
  wineryL1: AssetBundle;
  wineryL2: AssetBundle;
  wineryL3: AssetBundle;

  // 4 Extractors (open, breathing rural/industrial lots)
  farmL1: AssetBundle;
  farmL2: AssetBundle;
  farmL3: AssetBundle;
  flaxFieldL1: AssetBundle;
  flaxFieldL2: AssetBundle;
  flaxFieldL3: AssetBundle;
  clayPitL1: AssetBundle;
  clayPitL2: AssetBundle;
  clayPitL3: AssetBundle;
  woodlotL1: AssetBundle;
  woodlotL2: AssetBundle;
  woodlotL3: AssetBundle;

  // Settlement Core, Infrastructure, Parks/Decor, Nature & Agents
  castle: AssetBundle;
  castleL3: AssetBundle;
  harbor: AssetBundle;
  monumentMarket: AssetBundle;
  monumentTavern: AssetBundle;
  monumentTownHall: AssetBundle;
  monumentChurch: AssetBundle;
  monumentTemple: AssetBundle;
  monumentWatchtower: AssetBundle;
  bridgeArch: AssetBundle;
  decorParkGarden: AssetBundle;
  decorFountainPlaza: AssetBundle;
  decorGazebo: AssetBundle;
  decorStatuePlinth: AssetBundle;
  decorAqueductArch: AssetBundle;
  decorAqueductCistern: AssetBundle;
  decorStreetLamp: AssetBundle;
  decorMarketStall: AssetBundle;
  riverBarge: AssetBundle;
  cartWood: AssetBundle;
  cartTimber: AssetBundle;
  cartBricks: AssetBundle;
  cartGrain: AssetBundle;
  cartWine: AssetBundle;
  cartBread: AssetBundle;
  cartCloth: AssetBundle;
  walkerHorseRider: AssetBundle;
  walkerPeasant: AssetBundle;
  walkerArtisan: AssetBundle;
  walkerScholar: AssetBundle;
  walkerNoble: AssetBundle;
  ruralOrchardPlot: AssetBundle;
  ruralWheatPatch: AssetBundle;
  riverReeds: AssetBundle;
  agentMeeple: AssetBundle;
  treeCypress: AssetBundle;
  treeBroadleaf: AssetBundle;
  rockOutcrop: AssetBundle;
  stockpileYard: AssetBundle;
  warehouse: AssetBundle;
  constructionSmall: AssetBundle;
  constructionLarge: AssetBundle;
}
