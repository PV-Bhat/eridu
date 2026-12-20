import { buildBakery, buildWeavery, buildKiln, buildJoinery, buildWinery } from "../kit/workshops-kit";
import type { AssetBundle } from "../types";

// Preserve every authored lot envelope. Each factory is evaluated lazily by the registry.
export const CLASSIC_WORKSHOP_TIER_BUILDERS = {
  bakeryL4: () => buildBakery(4),
  bakeryL5: () => buildBakery(5),
  bakeryL6: () => buildBakery(6),
  bakeryL7: () => buildBakery(7),
  bakeryL8: () => buildBakery(8),
  bakeryL9: () => buildBakery(9),
  bakeryL10: () => buildBakery(10),
  weaveryL4: () => buildWeavery(4),
  weaveryL5: () => buildWeavery(5),
  weaveryL6: () => buildWeavery(6),
  weaveryL7: () => buildWeavery(7),
  weaveryL8: () => buildWeavery(8),
  weaveryL9: () => buildWeavery(9),
  weaveryL10: () => buildWeavery(10),
  kilnL4: () => buildKiln(4),
  kilnL5: () => buildKiln(5),
  kilnL6: () => buildKiln(6),
  kilnL7: () => buildKiln(7),
  kilnL8: () => buildKiln(8),
  kilnL9: () => buildKiln(9),
  kilnL10: () => buildKiln(10),
  joineryL4: () => buildJoinery(4),
  joineryL5: () => buildJoinery(5),
  joineryL6: () => buildJoinery(6),
  joineryL7: () => buildJoinery(7),
  joineryL8: () => buildJoinery(8),
  joineryL9: () => buildJoinery(9),
  joineryL10: () => buildJoinery(10),
  wineryL4: () => buildWinery(4),
  wineryL5: () => buildWinery(5),
  wineryL6: () => buildWinery(6),
  wineryL7: () => buildWinery(7),
  wineryL8: () => buildWinery(8),
  wineryL9: () => buildWinery(9),
  wineryL10: () => buildWinery(10),
} satisfies Record<string, () => AssetBundle>;

export type ClassicWorkshopTierKey = keyof typeof CLASSIC_WORKSHOP_TIER_BUILDERS;

export function buildClassicWorkshopTiers(): Record<ClassicWorkshopTierKey, AssetBundle> {
  const bundles = {} as Record<ClassicWorkshopTierKey, AssetBundle>;
  for (const id of Object.keys(CLASSIC_WORKSHOP_TIER_BUILDERS) as ClassicWorkshopTierKey[]) {
    bundles[id] = CLASSIC_WORKSHOP_TIER_BUILDERS[id]();
  }
  return bundles;
}
