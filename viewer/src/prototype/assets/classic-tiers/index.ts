import type { AssetBundle } from "../types";
import {
  CLASSIC_EXTRACTOR_CASTLE_BUILDERS,
  buildClassicExtractorCastleTiers,
  type ClassicExtractorCastleKey,
} from "./extractors-castle";
import {
  CLASSIC_RESIDENTIAL_CIVIC_BUILDERS,
  buildClassicResidentialCivicTiers,
  type ClassicResidentialCivicKey,
} from "./residential-civic";
import {
  CLASSIC_WORKSHOP_TIER_BUILDERS,
  buildClassicWorkshopTiers,
  type ClassicWorkshopTierKey,
} from "./workshops-high";

export type ClassicHighTierKey =
  | ClassicResidentialCivicKey
  | ClassicWorkshopTierKey
  | ClassicExtractorCastleKey;

export type ClassicHighTierRegistry = Record<ClassicHighTierKey, AssetBundle>;

export type {
  ClassicResidentialCivicKey,
  ClassicWorkshopTierKey,
  ClassicExtractorCastleKey,
};

export {
  CLASSIC_RESIDENTIAL_CIVIC_BUILDERS,
  CLASSIC_WORKSHOP_TIER_BUILDERS,
  CLASSIC_EXTRACTOR_CASTLE_BUILDERS,
  buildClassicResidentialCivicTiers,
  buildClassicWorkshopTiers,
  buildClassicExtractorCastleTiers,
};

const CLASSIC_HIGH_TIER_BUILDERS: Record<ClassicHighTierKey, () => AssetBundle> = {
  ...CLASSIC_RESIDENTIAL_CIVIC_BUILDERS,
  ...CLASSIC_WORKSHOP_TIER_BUILDERS,
  ...CLASSIC_EXTRACTOR_CASTLE_BUILDERS,
};

const CLASSIC_HIGH_TIER_KEYS = Object.keys(CLASSIC_HIGH_TIER_BUILDERS) as ClassicHighTierKey[];
const CLASSIC_CACHE_MAP = new WeakMap<object, Map<string, AssetBundle>>();

function createLazyClassicRegistry(): ClassicHighTierRegistry {
  const cache = new Map<string, AssetBundle>();
  const target = {} as ClassicHighTierRegistry;

  const getOrBuild = (key: string): AssetBundle | undefined => {
    const cached = cache.get(key);
    if (cached) return cached;
    const factory = (CLASSIC_HIGH_TIER_BUILDERS as Record<string, (() => AssetBundle) | undefined>)[key];
    if (!factory) return undefined;
    const bundle = factory();
    cache.set(key, bundle);
    return bundle;
  };

  const proxy = new Proxy(target, {
    get(_t, prop) {
      if (typeof prop === "string" && prop in CLASSIC_HIGH_TIER_BUILDERS) {
        return getOrBuild(prop);
      }
      return undefined;
    },
    has(_t, prop) {
      return typeof prop === "string" && prop in CLASSIC_HIGH_TIER_BUILDERS;
    },
    ownKeys() {
      return CLASSIC_HIGH_TIER_KEYS;
    },
    getOwnPropertyDescriptor(_t, prop) {
      if (typeof prop === "string" && prop in CLASSIC_HIGH_TIER_BUILDERS) {
        return {
          enumerable: true,
          configurable: true,
          get: () => getOrBuild(prop),
        };
      }
      return undefined;
    },
  });

  CLASSIC_CACHE_MAP.set(proxy, cache);
  return proxy;
}

/**
 * Create a transparent lazy-caching registry for all 96 individually handcrafted Classic ERiDU L4–L10
 * architectural `AssetBundle` tiers. Each bundle is compiled strictly on first property access and cached.
 */
export function createClassicHighTierRegistry(): ClassicHighTierRegistry {
  return createLazyClassicRegistry();
}

/** Return the number of L4–L10 high-tier bundles actually compiled so far (for lazy-boot proof). */
export function getMaterializedClassicHighTierCount(registry: ClassicHighTierRegistry): number {
  return CLASSIC_CACHE_MAP.get(registry)?.size ?? 0;
}

/** Eagerly compile and cache every bundle in a `ClassicHighTierRegistry` (e.g. for `cinema_4k` prewarm). */
export function prewarmClassicHighTierRegistry(registry: ClassicHighTierRegistry): void {
  for (const key of CLASSIC_HIGH_TIER_KEYS) {
    void registry[key];
  }
}

/** Dispose all GPU BufferGeometries already materialized by a `ClassicHighTierRegistry` without triggering lazy builds. */
export function disposeClassicHighTierRegistry(registry: ClassicHighTierRegistry): void {
  const seen = new Set<object>();
  const cache = CLASSIC_CACHE_MAP.get(registry);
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
