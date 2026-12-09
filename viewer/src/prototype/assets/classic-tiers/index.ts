import type { AssetBundle } from "../types";
import {
  buildClassicExtractorCastleTiers,
  type ClassicExtractorCastleKey,
} from "./extractors-castle";
import {
  buildClassicResidentialCivicTiers,
  type ClassicResidentialCivicKey,
} from "./residential-civic";
import {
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
  buildClassicResidentialCivicTiers,
  buildClassicWorkshopTiers,
  buildClassicExtractorCastleTiers,
};

/**
 * Build all 96 individually handcrafted Classic ERiDU L4–L10 architectural `AssetBundle` tiers
 * (Houses L5..L10, Great Houses L4..L10, Guild Halls L4..L10, Connected Urban Mid-Rise Blocks L6/L8/L10,
 * Artisan Workshops L4..L10, Rural Extractors L4..L10, Sovereign Castles L4..L10, and River Harbors L4/L7/L10).
 */
export function createClassicHighTierRegistry(): ClassicHighTierRegistry {
  return {
    ...buildClassicResidentialCivicTiers(),
    ...buildClassicWorkshopTiers(),
    ...buildClassicExtractorCastleTiers(),
  };
}

/** Dispose all GPU BufferGeometries owned by a `ClassicHighTierRegistry`. */
export function disposeClassicHighTierRegistry(registry: ClassicHighTierRegistry): void {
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
