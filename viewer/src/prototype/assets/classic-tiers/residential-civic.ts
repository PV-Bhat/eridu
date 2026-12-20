import { buildRomanHouse } from "../kit/residential";
import { buildPeristyleHouse } from "../kit/greathouse";
import { buildRomanBlock } from "../kit/blocks";
import { buildCivicBasilica } from "../kit/guilds";
import type { AssetBundle } from "../types";

// Preserve every authored lot envelope. Each factory is evaluated lazily by the registry.
export const CLASSIC_RESIDENTIAL_CIVIC_BUILDERS = {
  houseL5: () => buildRomanHouse(5),
  houseL6: () => buildRomanHouse(6),
  houseL7: () => buildRomanHouse(7),
  houseL8: () => buildRomanHouse(8),
  houseL9: () => buildRomanHouse(9),
  houseL10: () => buildRomanHouse(10),
  houseL11: () => buildRomanHouse(11),
  houseL12: () => buildRomanHouse(12),
  greatHouseL4: () => buildPeristyleHouse(4),
  greatHouseL5: () => buildPeristyleHouse(5),
  greatHouseL6: () => buildPeristyleHouse(6),
  greatHouseL7: () => buildPeristyleHouse(7),
  greatHouseL8: () => buildPeristyleHouse(8),
  greatHouseL9: () => buildPeristyleHouse(9),
  greatHouseL10: () => buildPeristyleHouse(10),
  greatHouseL11: () => buildPeristyleHouse(11),
  greatHouseL12: () => buildPeristyleHouse(12),
  guildHallL4: () => buildCivicBasilica(4),
  guildHallL5: () => buildCivicBasilica(5),
  guildHallL6: () => buildCivicBasilica(6),
  guildHallL7: () => buildCivicBasilica(7),
  guildHallL8: () => buildCivicBasilica(8),
  guildHallL9: () => buildCivicBasilica(9),
  guildHallL10: () => buildCivicBasilica(10),
  guildHallL11: () => buildCivicBasilica(11),
  guildHallL12: () => buildCivicBasilica(12),
  urbanMidriseBlockL6: () => buildRomanBlock("urbanMidriseBlockL6"),
  urbanMidriseBlockL8: () => buildRomanBlock("urbanMidriseBlockL8"),
  urbanMidriseBlockL10: () => buildRomanBlock("urbanMidriseBlockL10"),
  urbanMidriseBlockL12: () => buildRomanBlock("urbanMidriseBlockL12"),
} satisfies Record<string, () => AssetBundle>;

export type ClassicResidentialCivicKey = keyof typeof CLASSIC_RESIDENTIAL_CIVIC_BUILDERS;

export function buildClassicResidentialCivicTiers(): Record<ClassicResidentialCivicKey, AssetBundle> {
  const bundles = {} as Record<ClassicResidentialCivicKey, AssetBundle>;
  for (const id of Object.keys(CLASSIC_RESIDENTIAL_CIVIC_BUILDERS) as ClassicResidentialCivicKey[]) {
    bundles[id] = CLASSIC_RESIDENTIAL_CIVIC_BUILDERS[id]();
  }
  return bundles;
}
