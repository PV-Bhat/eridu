import { buildProduction } from "../workshops";
import type { AssetBundle } from "../types";

// Preserve every authored lot envelope. Each factory is evaluated lazily by the registry.
export const CLASSIC_WORKSHOP_TIER_BUILDERS = {
  bakeryL4: () => buildProduction("bakeryL4", 7.4, 7.2, 8.9, "spinZ"),
  bakeryL5: () => buildProduction("bakeryL5", 7.6, 7.4, 9.6, "spinZ"),
  bakeryL6: () => buildProduction("bakeryL6", 7.8, 7.6, 10.4, "spinZ"),
  bakeryL7: () => buildProduction("bakeryL7", 8, 7.8, 11.2, "spinZ"),
  bakeryL8: () => buildProduction("bakeryL8", 8, 7.9, 12, "spinZ"),
  bakeryL9: () => buildProduction("bakeryL9", 8.1, 8, 12.9, "spinZ"),
  bakeryL10: () => buildProduction("bakeryL10", 8.1, 8, 13.4, "spinZ"),
  weaveryL4: () => buildProduction("weaveryL4", 7.4, 7.2, 6, "spinZ"),
  weaveryL5: () => buildProduction("weaveryL5", 7.6, 7.4, 6.9, "spinZ"),
  weaveryL6: () => buildProduction("weaveryL6", 7.8, 7.6, 7.8, "spinZ"),
  weaveryL7: () => buildProduction("weaveryL7", 8, 7.8, 8.6, "spinZ"),
  weaveryL8: () => buildProduction("weaveryL8", 8, 7.9, 10.6, "spinZ"),
  weaveryL9: () => buildProduction("weaveryL9", 8.1, 8, 11.5, "spinZ"),
  weaveryL10: () => buildProduction("weaveryL10", 8.2, 8.1, 12.4, "spinZ"),
  kilnL4: () => buildProduction("kilnL4", 7.4, 7.2, 8),
  kilnL5: () => buildProduction("kilnL5", 7.6, 7.4, 8.8),
  kilnL6: () => buildProduction("kilnL6", 7.8, 7.6, 9.6),
  kilnL7: () => buildProduction("kilnL7", 8, 7.8, 10.5),
  kilnL8: () => buildProduction("kilnL8", 8, 7.9, 11.4),
  kilnL9: () => buildProduction("kilnL9", 8.1, 8, 12.4),
  kilnL10: () => buildProduction("kilnL10", 8.2, 8.1, 13.4),
  joineryL4: () => buildProduction("joineryL4", 7.4, 7.2, 7.2, "swayY"),
  joineryL5: () => buildProduction("joineryL5", 7.6, 7.4, 8, "swayY"),
  joineryL6: () => buildProduction("joineryL6", 7.8, 7.6, 8.9, "swayY"),
  joineryL7: () => buildProduction("joineryL7", 8, 7.8, 9.8, "swayY"),
  joineryL8: () => buildProduction("joineryL8", 8, 7.9, 11.1, "swayY"),
  joineryL9: () => buildProduction("joineryL9", 8.1, 8, 12, "swayY"),
  joineryL10: () => buildProduction("joineryL10", 8.2, 8.1, 12.9, "swayY"),
  wineryL4: () => buildProduction("wineryL4", 7.4, 7.2, 6.8),
  wineryL5: () => buildProduction("wineryL5", 7.6, 7.4, 7.6),
  wineryL6: () => buildProduction("wineryL6", 7.8, 7.6, 8.5),
  wineryL7: () => buildProduction("wineryL7", 8, 7.8, 9.5),
  wineryL8: () => buildProduction("wineryL8", 8, 7.9, 10.4),
  wineryL9: () => buildProduction("wineryL9", 8.1, 8, 11.4),
  wineryL10: () => buildProduction("wineryL10", 8.2, 8.1, 12.7),
} satisfies Record<string, () => AssetBundle>;

export type ClassicWorkshopTierKey = keyof typeof CLASSIC_WORKSHOP_TIER_BUILDERS;

export function buildClassicWorkshopTiers(): Record<ClassicWorkshopTierKey, AssetBundle> {
  const bundles = {} as Record<ClassicWorkshopTierKey, AssetBundle>;
  for (const id of Object.keys(CLASSIC_WORKSHOP_TIER_BUILDERS) as ClassicWorkshopTierKey[]) {
    bundles[id] = CLASSIC_WORKSHOP_TIER_BUILDERS[id]();
  }
  return bundles;
}
