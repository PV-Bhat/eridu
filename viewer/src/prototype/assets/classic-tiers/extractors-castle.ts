import { buildProduction } from "../workshops";
import { buildCapitolium, buildHorrea } from "../extractors";
import type { AssetBundle } from "../types";

// Preserve every authored lot envelope. Each factory is evaluated lazily by the registry.
export const CLASSIC_EXTRACTOR_CASTLE_BUILDERS = {
  farmL4: () => buildProduction("farmL4", 7.8, 7.8, 5.5),
  farmL5: () => buildProduction("farmL5", 8, 8, 6.4, "spinZ"),
  farmL6: () => buildProduction("farmL6", 8, 8, 6.7, "spinZ"),
  farmL7: () => buildProduction("farmL7", 8.2, 8.2, 7.4, "spinZ"),
  farmL8: () => buildProduction("farmL8", 8.2, 8.2, 8, "spinZ"),
  farmL9: () => buildProduction("farmL9", 8.4, 8.4, 8.5, "spinZ"),
  farmL10: () => buildProduction("farmL10", 8.4, 8.4, 9, "spinZ"),
  flaxFieldL4: () => buildProduction("flaxFieldL4", 7.8, 7.8, 5),
  flaxFieldL5: () => buildProduction("flaxFieldL5", 8, 8, 5.7, "spinZ"),
  flaxFieldL6: () => buildProduction("flaxFieldL6", 8, 8, 6.3),
  flaxFieldL7: () => buildProduction("flaxFieldL7", 8.2, 8.2, 7.8, "swayY"),
  flaxFieldL8: () => buildProduction("flaxFieldL8", 8.2, 8.2, 8.1, "spinZ"),
  flaxFieldL9: () => buildProduction("flaxFieldL9", 8.4, 8.4, 8.8, "swayY"),
  flaxFieldL10: () => buildProduction("flaxFieldL10", 8.4, 8.4, 9.4, "spinZ"),
  clayPitL4: () => buildProduction("clayPitL4", 7.8, 7.8, 5.7, "bobY"),
  clayPitL5: () => buildProduction("clayPitL5", 8, 8, 6.3, "swayY"),
  clayPitL6: () => buildProduction("clayPitL6", 8, 8, 6.8, "spinZ"),
  clayPitL7: () => buildProduction("clayPitL7", 8.2, 8.2, 7.4, "bobY"),
  clayPitL8: () => buildProduction("clayPitL8", 8.2, 8.2, 8, "swayY"),
  clayPitL9: () => buildProduction("clayPitL9", 8.4, 8.4, 8.6, "bobY"),
  clayPitL10: () => buildProduction("clayPitL10", 8.4, 8.4, 9.1, "swayY"),
  woodlotL4: () => buildProduction("woodlotL4", 7.8, 7.8, 6.2, "swayY"),
  woodlotL5: () => buildProduction("woodlotL5", 8, 8, 6.7, "spinZ"),
  woodlotL6: () => buildProduction("woodlotL6", 8, 8, 7.1, "swayY"),
  woodlotL7: () => buildProduction("woodlotL7", 8.2, 8.2, 7.6, "spinZ"),
  woodlotL8: () => buildProduction("woodlotL8", 8.2, 8.2, 8.1, "swayY"),
  woodlotL9: () => buildProduction("woodlotL9", 8.4, 8.4, 8.7, "spinZ"),
  woodlotL10: () => buildProduction("woodlotL10", 8.4, 8.4, 9.3, "swayY"),
  castleL4: () => buildCapitolium("castleL4", 17.2, 17.2, 26.6),
  castleL5: () => buildCapitolium("castleL5", 17.4, 17.4, 27.8),
  castleL6: () => buildCapitolium("castleL6", 17.4, 17.4, 29.2),
  castleL7: () => buildCapitolium("castleL7", 17.5, 17.5, 30.5),
  castleL8: () => buildCapitolium("castleL8", 17.5, 17.5, 32),
  castleL9: () => buildCapitolium("castleL9", 17.6, 17.6, 33.4),
  castleL10: () => buildCapitolium("castleL10", 17.6, 17.6, 34.8),
  harborL4: () => buildHorrea("harborL4", 10.6, 8.6, 7.2),
  harborL7: () => buildHorrea("harborL7", 10.8, 8.8, 8.9),
  harborL10: () => buildHorrea("harborL10", 11.2, 9.2, 10.7),
} satisfies Record<string, () => AssetBundle>;

export type ClassicExtractorCastleKey = keyof typeof CLASSIC_EXTRACTOR_CASTLE_BUILDERS;

export function buildClassicExtractorCastleTiers(): Record<ClassicExtractorCastleKey, AssetBundle> {
  const bundles = {} as Record<ClassicExtractorCastleKey, AssetBundle>;
  for (const id of Object.keys(CLASSIC_EXTRACTOR_CASTLE_BUILDERS) as ClassicExtractorCastleKey[]) {
    bundles[id] = CLASSIC_EXTRACTOR_CASTLE_BUILDERS[id]();
  }
  return bundles;
}
