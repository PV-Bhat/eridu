import {
  buildCartBread,
  buildCartBricks,
  buildCartCloth,
  buildCartGrain,
  buildCartTimber,
  buildCartWine,
  buildCastleL3,
  buildDecorAqueductArch,
  buildDecorAqueductCistern,
  buildDecorFountainPlaza,
  buildDecorGazebo,
  buildDecorMarketStall,
  buildDecorParkGarden,
  buildDecorStatuePlinth,
  buildDecorStreetLamp,
  buildExtractorAndWorldAssets,
  buildRiverBarge,
  buildRiverReeds,
  buildRuralOrchardPlot,
  buildRuralWheatPatch,
  buildWalkerArtisan,
  buildWalkerHorseRider,
  buildWalkerNoble,
  buildWalkerPeasant,
  buildWalkerScholar,
  buildWarehouse,
} from "./extractors";
import type { AssetBundle, AssetRegistry } from "./types";
import {
  buildApexZiggurat,
  buildCitadelExtractor,
  buildCitadelGuild,
  buildCitadelResidential,
  buildCitadelWorkshop,
  buildConstructionLarge,
  buildConstructionSmall,
  buildImperialQuarterBlock,
  buildImperialRowInsula,
  buildMegaExtractor,
  buildMegaGuild,
  buildMegaResidential,
  buildMegaWorkshop,
  buildUrbanMarketArcade,
  buildUrbanQuarterBlock,
  buildUrbanRowHouses,
  buildWorkshopAndCivicAssets,
} from "./workshops";

export { MeshComposer, PALETTE } from "./builder";
export {
  buildCartBread,
  buildCartBricks,
  buildCartCloth,
  buildCartGrain,
  buildCartTimber,
  buildCartWine,
  buildCastleL3,
  buildDecorAqueductArch,
  buildDecorAqueductCistern,
  buildDecorFountainPlaza,
  buildDecorGazebo,
  buildDecorMarketStall,
  buildDecorParkGarden,
  buildDecorStatuePlinth,
  buildDecorStreetLamp,
  buildExtractorAndWorldAssets,
  buildRiverBarge,
  buildRiverReeds,
  buildRuralOrchardPlot,
  buildRuralWheatPatch,
  buildWalkerArtisan,
  buildWalkerHorseRider,
  buildWalkerNoble,
  buildWalkerPeasant,
  buildWalkerScholar,
  buildWarehouse,
  type ExtractorAndWorldAssetKey,
  type ExtractorAndWorldAssets,
} from "./extractors";
export type { AnimatedPartMode, AnimatedSubPart, AssetBundle, AssetRegistry } from "./types";
export {
  buildApexZiggurat,
  buildCitadelExtractor,
  buildCitadelGuild,
  buildCitadelResidential,
  buildCitadelWorkshop,
  buildConstructionLarge,
  buildConstructionSmall,
  buildImperialQuarterBlock,
  buildImperialRowInsula,
  buildMegaExtractor,
  buildMegaGuild,
  buildMegaResidential,
  buildMegaWorkshop,
  buildUrbanMarketArcade,
  buildUrbanQuarterBlock,
  buildUrbanRowHouses,
  buildWorkshopAndCivicAssets,
} from "./workshops";

/**
 * Build the complete 91-asset handcrafted Eridu 3D Asset Registry combining all
 * residential/civic/workshop + Connected Row-Blocks + Megacomplexes + Tier-4/5 Sumerpunk Citadels & Ziggurat
 * + Middle-Phase Construction Scaffolding (`workshops.ts`) with all extractor, settlement core, Castle L3,
 * Logistics Warehouse, infrastructure, 7 commodity carts, Caesar IV parks/plazas/aqueducts/river barge,
 * 5 living population models (horse courier + 4 tiered walkers), and Caesar III countryside props (`extractors.ts`).
 */
export function createAssetRegistry(): AssetRegistry {
  return {
    ...buildWorkshopAndCivicAssets(),
    urbanRowHouses: buildUrbanRowHouses(),
    urbanMarketArcade: buildUrbanMarketArcade(),
    imperialRowInsula: buildImperialRowInsula(),
    urbanQuarterBlock: buildUrbanQuarterBlock(),
    imperialQuarterBlock: buildImperialQuarterBlock(),
    megaResidential: buildMegaResidential(),
    megaWorkshop: buildMegaWorkshop(),
    megaExtractor: buildMegaExtractor(),
    megaGuild: buildMegaGuild(),
    citadelResidential: buildCitadelResidential(),
    citadelWorkshop: buildCitadelWorkshop(),
    citadelExtractor: buildCitadelExtractor(),
    citadelGuild: buildCitadelGuild(),
    apexZiggurat: buildApexZiggurat(),
    constructionSmall: buildConstructionSmall(),
    constructionLarge: buildConstructionLarge(),
    ...buildExtractorAndWorldAssets(),
    warehouse: buildWarehouse(),
    castleL3: buildCastleL3(),
    decorParkGarden: buildDecorParkGarden(),
    decorFountainPlaza: buildDecorFountainPlaza(),
    decorGazebo: buildDecorGazebo(),
    decorStatuePlinth: buildDecorStatuePlinth(),
    decorAqueductArch: buildDecorAqueductArch(),
    decorAqueductCistern: buildDecorAqueductCistern(),
    decorStreetLamp: buildDecorStreetLamp(),
    decorMarketStall: buildDecorMarketStall(),
    riverBarge: buildRiverBarge(),
    cartTimber: buildCartTimber(),
    cartBricks: buildCartBricks(),
    cartGrain: buildCartGrain(),
    cartWine: buildCartWine(),
    cartBread: buildCartBread(),
    cartCloth: buildCartCloth(),
    walkerHorseRider: buildWalkerHorseRider(),
    walkerPeasant: buildWalkerPeasant(),
    walkerArtisan: buildWalkerArtisan(),
    walkerScholar: buildWalkerScholar(),
    walkerNoble: buildWalkerNoble(),
    ruralOrchardPlot: buildRuralOrchardPlot(),
    ruralWheatPatch: buildRuralWheatPatch(),
    riverReeds: buildRiverReeds(),
  };
}

export {
  createClassicHighTierRegistry,
  disposeClassicHighTierRegistry,
  type ClassicHighTierKey,
  type ClassicHighTierRegistry,
} from "./classic-tiers";

/** Dispose all GPU BufferGeometries owned by an `AssetRegistry`. */
export function disposeAssetRegistry(registry: AssetRegistry): void {
  const seen = new Set<object>();
  for (const bundle of Object.values(registry) as AssetBundle[]) {
    if (bundle.body && !seen.has(bundle.body)) {
      seen.add(bundle.body);
      bundle.body.dispose();
    }
    if (bundle.roof && !seen.has(bundle.roof)) {
      seen.add(bundle.roof);
      bundle.roof.dispose();
    }
    if (bundle.animated?.geometry && !seen.has(bundle.animated.geometry)) {
      seen.add(bundle.animated.geometry);
      bundle.animated.geometry.dispose();
    }
  }
}
