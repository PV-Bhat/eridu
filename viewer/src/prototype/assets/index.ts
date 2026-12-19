import {
  EXTRACTOR_AND_WORLD_BUILDERS,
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
  WORKSHOP_AND_CIVIC_BUILDERS,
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
  EXTRACTOR_AND_WORLD_BUILDERS,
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
  WORKSHOP_AND_CIVIC_BUILDERS,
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

const ASSET_REGISTRY_BUILDERS: Record<keyof AssetRegistry, () => AssetBundle> = {
  ...WORKSHOP_AND_CIVIC_BUILDERS,
  urbanRowHouses: buildUrbanRowHouses,
  urbanMarketArcade: buildUrbanMarketArcade,
  imperialRowInsula: buildImperialRowInsula,
  urbanQuarterBlock: buildUrbanQuarterBlock,
  imperialQuarterBlock: buildImperialQuarterBlock,
  megaResidential: buildMegaResidential,
  megaWorkshop: buildMegaWorkshop,
  megaExtractor: buildMegaExtractor,
  megaGuild: buildMegaGuild,
  citadelResidential: buildCitadelResidential,
  citadelWorkshop: buildCitadelWorkshop,
  citadelExtractor: buildCitadelExtractor,
  citadelGuild: buildCitadelGuild,
  apexZiggurat: buildApexZiggurat,
  constructionSmall: buildConstructionSmall,
  constructionLarge: buildConstructionLarge,
  ...EXTRACTOR_AND_WORLD_BUILDERS,
  warehouse: buildWarehouse,
  castleL3: buildCastleL3,
  decorParkGarden: buildDecorParkGarden,
  decorFountainPlaza: buildDecorFountainPlaza,
  decorGazebo: buildDecorGazebo,
  decorStatuePlinth: buildDecorStatuePlinth,
  decorAqueductArch: buildDecorAqueductArch,
  decorAqueductCistern: buildDecorAqueductCistern,
  decorStreetLamp: buildDecorStreetLamp,
  decorMarketStall: buildDecorMarketStall,
  riverBarge: buildRiverBarge,
  cartTimber: buildCartTimber,
  cartBricks: buildCartBricks,
  cartGrain: buildCartGrain,
  cartWine: buildCartWine,
  cartBread: buildCartBread,
  cartCloth: buildCartCloth,
  walkerHorseRider: buildWalkerHorseRider,
  walkerPeasant: buildWalkerPeasant,
  walkerArtisan: buildWalkerArtisan,
  walkerScholar: buildWalkerScholar,
  walkerNoble: buildWalkerNoble,
  ruralOrchardPlot: buildRuralOrchardPlot,
  ruralWheatPatch: buildRuralWheatPatch,
  riverReeds: buildRiverReeds,
};

const ASSET_REGISTRY_KEYS = Object.keys(ASSET_REGISTRY_BUILDERS) as (keyof AssetRegistry)[];
const ASSET_CACHE_MAP = new WeakMap<object, Map<string, AssetBundle>>();

/**
 * Create a transparent lazy-caching 91-asset handcrafted Eridu 3D Asset Registry.
 * Each asset bundle is compiled strictly on first property access and cached thereafter.
 */
export function createAssetRegistry(): AssetRegistry {
  const cache = new Map<string, AssetBundle>();
  const target = {} as AssetRegistry;

  const getOrBuild = (key: string): AssetBundle | undefined => {
    const cached = cache.get(key);
    if (cached) return cached;
    const factory = (ASSET_REGISTRY_BUILDERS as Record<string, (() => AssetBundle) | undefined>)[key];
    if (!factory) return undefined;
    const bundle = factory();
    cache.set(key, bundle);
    return bundle;
  };

  const proxy = new Proxy(target, {
    get(_t, prop) {
      if (typeof prop === "string" && prop in ASSET_REGISTRY_BUILDERS) {
        return getOrBuild(prop);
      }
      return undefined;
    },
    has(_t, prop) {
      return typeof prop === "string" && prop in ASSET_REGISTRY_BUILDERS;
    },
    ownKeys() {
      return ASSET_REGISTRY_KEYS;
    },
    getOwnPropertyDescriptor(_t, prop) {
      if (typeof prop === "string" && prop in ASSET_REGISTRY_BUILDERS) {
        return {
          enumerable: true,
          configurable: true,
          get: () => getOrBuild(prop),
        };
      }
      return undefined;
    },
  });

  ASSET_CACHE_MAP.set(proxy, cache);
  return proxy;
}

/** Return the number of base AssetRegistry bundles actually compiled so far (for lazy-boot proof). */
export function getMaterializedAssetCount(registry: AssetRegistry): number {
  return ASSET_CACHE_MAP.get(registry)?.size ?? 0;
}

/** Eagerly compile and cache every bundle in an `AssetRegistry` (e.g. for `cinema_4k` prewarm). */
export function prewarmAssetRegistry(registry: AssetRegistry): void {
  for (const key of ASSET_REGISTRY_KEYS) {
    void registry[key];
  }
}

export type {
  ClassicHighTierKey,
  ClassicHighTierRegistry,
} from "./classic-tiers";

/** Dispose all GPU BufferGeometries already materialized by an `AssetRegistry` without triggering lazy builds. */
export function disposeAssetRegistry(registry: AssetRegistry): void {
  const seen = new Set<object>();
  const cache = ASSET_CACHE_MAP.get(registry);
  const bundles = cache ? cache.values() : (Object.values(registry) as AssetBundle[]);
  for (const bundle of bundles) {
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
  cache?.clear();
}
