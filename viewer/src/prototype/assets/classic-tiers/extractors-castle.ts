import { buildFarm, buildFlaxField, buildClayPit, buildWoodlot } from "../kit/extractors-kit";
import { buildHorrea } from "../extractors";
import { buildSovereignCitadel } from "../kit/citadel";
import type { AssetBundle } from "../types";

// Preserve every authored lot envelope. Each factory is evaluated lazily by the registry.
export const CLASSIC_EXTRACTOR_CASTLE_BUILDERS = {
  farmL4: () => buildFarm(4),
  farmL5: () => buildFarm(5),
  farmL6: () => buildFarm(6),
  farmL7: () => buildFarm(7),
  farmL8: () => buildFarm(8),
  farmL9: () => buildFarm(9),
  farmL10: () => buildFarm(10),
  flaxFieldL4: () => buildFlaxField(4),
  flaxFieldL5: () => buildFlaxField(5),
  flaxFieldL6: () => buildFlaxField(6),
  flaxFieldL7: () => buildFlaxField(7),
  flaxFieldL8: () => buildFlaxField(8),
  flaxFieldL9: () => buildFlaxField(9),
  flaxFieldL10: () => buildFlaxField(10),
  clayPitL4: () => buildClayPit(4),
  clayPitL5: () => buildClayPit(5),
  clayPitL6: () => buildClayPit(6),
  clayPitL7: () => buildClayPit(7),
  clayPitL8: () => buildClayPit(8),
  clayPitL9: () => buildClayPit(9),
  clayPitL10: () => buildClayPit(10),
  woodlotL4: () => buildWoodlot(4),
  woodlotL5: () => buildWoodlot(5),
  woodlotL6: () => buildWoodlot(6),
  woodlotL7: () => buildWoodlot(7),
  woodlotL8: () => buildWoodlot(8),
  woodlotL9: () => buildWoodlot(9),
  woodlotL10: () => buildWoodlot(10),
  castleL4: () => buildSovereignCitadel(4),
  castleL5: () => buildSovereignCitadel(5),
  castleL6: () => buildSovereignCitadel(6),
  castleL7: () => buildSovereignCitadel(7),
  castleL8: () => buildSovereignCitadel(8),
  castleL9: () => buildSovereignCitadel(9),
  castleL10: () => buildSovereignCitadel(10),
  castleL11: () => buildSovereignCitadel(11),
  castleL12: () => buildSovereignCitadel(12),
  harborL4: () => buildHorrea("harborL4", 10.6, 8.6, 6.1),
  harborL7: () => buildHorrea("harborL7", 10.8, 8.8, 6.35),
  harborL10: () => buildHorrea("harborL10", 11.2, 9.2, 6.75),
  harborL12: () => buildHorrea("harborL12", 11.6, 9.6, 7.5),
} satisfies Record<string, () => AssetBundle>;

export type ClassicExtractorCastleKey = keyof typeof CLASSIC_EXTRACTOR_CASTLE_BUILDERS;

export function buildClassicExtractorCastleTiers(): Record<ClassicExtractorCastleKey, AssetBundle> {
  const bundles = {} as Record<ClassicExtractorCastleKey, AssetBundle>;
  for (const id of Object.keys(CLASSIC_EXTRACTOR_CASTLE_BUILDERS) as ClassicExtractorCastleKey[]) {
    bundles[id] = CLASSIC_EXTRACTOR_CASTLE_BUILDERS[id]();
  }
  return bundles;
}
