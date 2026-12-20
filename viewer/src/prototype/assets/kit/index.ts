export * from "./geometry";
export * from "./facade";
export * from "./roofs";
export * from "./wharf";
export * from "./horrea";
export * from "./distance";
export { buildSovereignCitadel, capitolPlan, type CivicBundle } from "./citadel";
export { buildCivicBasilica, buildImperialExchange } from "./guilds";
export * from "./wonders";
export { buildRomanHouse, type ResidentialBundle, type ResidenceStyle } from "./residential";
export { buildPeristyleHouse } from "./greathouse";
export { buildRomanBlock, blockLots, type BlockId } from "./blocks";

import type { AssetBundle } from "../types";
import type { AuthoredLod } from "../builder";
export interface HarborBundle extends AssetBundle {
  lod1: AuthoredLod;
  lod2: AuthoredLod;
}

export { buildBakery, buildWeavery, buildKiln, buildJoinery, buildWinery, buildMegaWorkshop, buildCitadelWorkshop } from "./workshops-kit";
export { buildFarm, buildFlaxField, buildClayPit, buildWoodlot, buildMegaExtractor, buildCitadelExtractor } from "./extractors-kit";
export {
  buildCharterBoard, granary, warehouse, stockpileGrainSacks, stockpileBrickPallets, stockpileCedarLumber,
  stockpileWineAmphorae, stockpileClothBolts, stockpileBreadBaskets,
  roundAmphora, STOCKPILE_BUILDERS, updateStockpileInstances,
} from "./storage-kit";
