import { buildResidence } from "../workshops";
import type { AssetBundle } from "../types";

// Preserve every authored lot envelope. Each factory is evaluated lazily by the registry.
export const CLASSIC_RESIDENTIAL_CIVIC_BUILDERS = {
  houseL5: () => buildResidence("houseL5", 7, 6.8, 7),
  houseL6: () => buildResidence("houseL6", 7.2, 7, 8.6),
  houseL7: () => buildResidence("houseL7", 7.3, 7.2, 10.4),
  houseL8: () => buildResidence("houseL8", 7.4, 7.3, 12.2),
  houseL9: () => buildResidence("houseL9", 7.5, 7.4, 14),
  houseL10: () => buildResidence("houseL10", 7.6, 7.6, 16),
  greatHouseL4: () => buildResidence("greatHouseL4", 7.5, 7.5, 8.2),
  greatHouseL5: () => buildResidence("greatHouseL5", 7.6, 7.6, 9.8),
  greatHouseL6: () => buildResidence("greatHouseL6", 7.7, 7.7, 11.4),
  greatHouseL7: () => buildResidence("greatHouseL7", 7.8, 7.8, 13.2),
  greatHouseL8: () => buildResidence("greatHouseL8", 7.9, 7.9, 15),
  greatHouseL9: () => buildResidence("greatHouseL9", 7.95, 7.95, 16.6),
  greatHouseL10: () => buildResidence("greatHouseL10", 8, 8, 18.2),
  guildHallL4: () => buildResidence("guildHallL4", 9.4, 8.8, 11),
  guildHallL5: () => buildResidence("guildHallL5", 9.5, 8.9, 12.6),
  guildHallL6: () => buildResidence("guildHallL6", 9.6, 9, 14.4),
  guildHallL7: () => buildResidence("guildHallL7", 9.65, 9.05, 16.2),
  guildHallL8: () => buildResidence("guildHallL8", 9.7, 9.1, 17.8),
  guildHallL9: () => buildResidence("guildHallL9", 9.75, 9.15, 19.5),
  guildHallL10: () => buildResidence("guildHallL10", 9.8, 9.2, 21.2),
  urbanMidriseBlockL6: () => buildResidence("urbanMidriseBlockL6", 8.4, 8.4, 7.6),
  urbanMidriseBlockL8: () => buildResidence("urbanMidriseBlockL8", 8.5, 8.5, 10.2),
  urbanMidriseBlockL10: () => buildResidence("urbanMidriseBlockL10", 8.6, 8.6, 13),
} satisfies Record<string, () => AssetBundle>;

export type ClassicResidentialCivicKey = keyof typeof CLASSIC_RESIDENTIAL_CIVIC_BUILDERS;

export function buildClassicResidentialCivicTiers(): Record<ClassicResidentialCivicKey, AssetBundle> {
  const bundles = {} as Record<ClassicResidentialCivicKey, AssetBundle>;
  for (const id of Object.keys(CLASSIC_RESIDENTIAL_CIVIC_BUILDERS) as ClassicResidentialCivicKey[]) {
    bundles[id] = CLASSIC_RESIDENTIAL_CIVIC_BUILDERS[id]();
  }
  return bundles;
}
