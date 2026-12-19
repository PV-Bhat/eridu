/**
 * Open Eridu - Dawn Coastal Architectural Blueprints Catalog (`coastal-landmarks-catalog.ts`)
 *
 * Six schema-valid, Dawn-themed Mediterranean/Mesopotamian coastal architectural landmarks
 * authored for Blueprint Studio and coastal city districts. Every preset ships with:
 *   1. Deterministic ArchCode (`archcode_v1`) compiling cleanly through `compileArchCodeTS`
 *      and `compileBlueprintGeometry` from `../blueprint-compiler` with zero warnings and
 *      all five PBR mesh channels (solid, metallic, glazed, emissive, glass).
 *   2. A matching declarative `sections` + `appendages` fallback specification so both the
 *      ArchCode path and declarative Blueprint Studio editor path stay cohesive.
 *   3. Restrained limestone, sandstone, fired terracotta, burnished bronze, verdigris copper,
 *      glazed lapis, cedar timber, and warm Dawn amber/orange architectural palettes.
 */

import {
  compileArchCodeTS,
  compileBlueprintGeometry,
  type ArchCodeCompileResult,
  type CompiledBlueprintGeometry,
} from "../blueprint-compiler";
import type { BlueprintRecord, BlueprintSpec } from "../../types";

export type CoastalLandmarkId =
  | "pharos-of-eridu"
  | "grand-canal-arch-gate"
  | "seawall-fish-arcade"
  | "dawn-observatory-spire"
  | "terraced-promenade-villa"
  | "autonomous-guild-foundry";

export type CoastalDistrictZone =
  | "harbor_headland"
  | "canal_mouth"
  | "seawall_quay"
  | "acropolis_ridge"
  | "cliffside_promenade"
  | "guild_precinct";

export type CoastalEraTag =
  | "Dawn Monument"
  | "Act I Harbor"
  | "Act I Civic"
  | "Act II Persistent";

export interface CoastalPaletteSwatch {
  readonly limestone: string;
  readonly terracotta: string;
  readonly bronze: string;
  readonly lapis: string;
  readonly dawnGlow: string;
  readonly accent: string;
}

export interface CoastalLandmarkEntry {
  readonly id: CoastalLandmarkId;
  readonly title: string;
  readonly subtitle: string;
  readonly districtZone: CoastalDistrictZone;
  readonly eraTag: CoastalEraTag;
  readonly targetHeightMeters: number;
  readonly footprintMeters: readonly [number, number];
  readonly palette: CoastalPaletteSwatch;
  readonly spec: BlueprintSpec;
}

export interface CompiledCoastalLandmark {
  readonly spec: BlueprintSpec;
  readonly archCodeResult: ArchCodeCompileResult;
  readonly geometry: CompiledBlueprintGeometry;
}

/** Restrained Dawn-themed Mediterranean/Mesopotamian architectural palette. */
export const COASTAL_DAWN_PALETTE = {
  limestone: "#dccdb3",
  limestoneLight: "#e7dac4",
  sandstone: "#c9ae82",
  terracotta: "#b85838",
  kilnBrick: "#9e482e",
  basalt: "#3b3532",
  lapis: "#224a7a",
  lapisDeep: "#1c3c63",
  bronze: "#c29248",
  alabasterGold: "#e6d3a7",
  verdigris: "#4b8779",
  cedar: "#6b4528",
  oliveFoliage: "#4c7440",
  harborGlass: "#27485b",
  indigoGlass: "#233c54",
  aegeanWater: "#2d6a7c",
  dawnOrange: "#f08a45",
  dawnAmber: "#f2b05e",
  warmLantern: "#f2c06b",
} as const;

const PHAROS_OF_ERIDU_SPEC: BlueprintSpec = {
  id: "pharos-of-eridu",
  name: "Pharos of Eridu",
  tier: 5,
  format: "archcode_v1",
  plan: "chamfered_oct",
  baseWidth: 24,
  baseDepth: 24,
  paletteSummary:
    "Sunlit travertine, weathered basalt breakwater, glazed lapis maritime band, verdigris copper, burnished bronze & Dawn beacon",
  architectNote:
    "Monumental three-tier coastal lighthouse anchored on a sea-battered basalt plinth, rising through an octagonal watch drum and peristyle storm-glass chamber to a bronze lantern dome and Dawn beacon.",
  constituentModels: [
    "ziggurat_tier",
    "flying_buttress",
    "arch_portal",
    "lancet_window_bay",
    "colonnade_ring",
    "lantern_crown",
  ],
  customColors: {
    travertine: COASTAL_DAWN_PALETTE.limestone,
    sandstone_ashlar: COASTAL_DAWN_PALETTE.sandstone,
    kiln_basalt: COASTAL_DAWN_PALETTE.basalt,
    glazed_lapis: COASTAL_DAWN_PALETTE.lapis,
    burnished_bronze: COASTAL_DAWN_PALETTE.bronze,
    verdigris_copper: COASTAL_DAWN_PALETTE.verdigris,
    emissive: COASTAL_DAWN_PALETTE.dawnOrange,
  },
  archCode: `# Pharos of Eridu (Tier 5 - 78m Three-Tier Coastal Lighthouse & Dawn Beacon)
limestone = palette("travertine")
sandstone = palette("sandstone_ashlar")
basalt = palette("kiln_basalt")
lapis = palette("glazed_lapis")
bronze = palette("burnished_bronze")
verdigris = palette("verdigris_copper")
alabaster = palette("alabaster_gold")
storm_glass = mat("#27485b", roughness=0.14, metalness=0.34, opacity=0.52)
dawn_beacon = mat("#f08a45", roughness=0.18, metalness=0.0, emissive="#f08a45", emissiveIntensity=1.85)
warm_lantern = mat("#f2b05e", roughness=0.22, metalness=0.0, emissive="#f2b05e", emissiveIntensity=1.45)

# 1. Sea-battered basalt breakwater & dressed limestone quay plinth (0..4.2m)
box(x=0, y=0, z=0, w=24.0, h=2.4, d=24.0, color=basalt)
box(x=0, y=2.4, z=0, w=21.6, h=1.8, d=21.6, color=limestone)
box(x=0, y=4.05, z=0, w=22.0, h=0.32, d=22.0, color=bronze)
# Harbor approach steps and twin mooring lanterns on the sea-facing south side
box(x=0, y=0, z=12.6, w=8.2, h=1.2, d=2.0, color=sandstone)
box(x=0, y=1.2, z=11.7, w=7.4, h=1.2, d=1.6, color=limestone)
for sx in [-5.2, 5.2]:
  cylinder(x=sx, y=2.4, z=11.4, rBot=0.65, rTop=0.52, h=2.8, sides=8, color=bronze)
  sphere(x=sx, y=5.55, z=11.4, r=0.55, material=warm_lantern)

# Radial breakwater bastion stones around the plinth corners
radial(4, lambda a, i: box(x=10.6, y=0, z=10.6, w=3.2, h=3.4, d=3.2, color=basalt))

# 2. Tier 1 - Battered Square Limestone Fortress Shaft (4.4..26.4m)
ziggurat_tier(x=0, y=4.4, z=0, w=19.2, d=19.2, h=21.6, taper=0.86, color=limestone, trim=bronze)
flying_buttress(x=0, y=2.4, z=0, rInner=8.6, rOuter=12.4, h=18.5, count=4, color=sandstone, accent=bronze)
arch_portal(x=0, y=4.4, z=9.4, w=5.8, h=8.2, d=2.2, color=sandstone, glow="#f2b05e")

# Cardinal stair-slit lancets on Tier 1 and glazed lapis maritime dado band
for idx in range(4):
  ang = idx * pi * 0.5
  lx = sin(ang) * 8.95
  lz = cos(ang) * 8.95
  lancet_window_bay(x=lx, y=14.6, z=lz, w=6.8, h=7.4, bays=3, ry=ang, frame=bronze, glow="#f2b05e")

box(x=0, y=23.2, z=0, w=17.4, h=1.8, d=17.4, color=lapis)
# Four corner stone parapet turrets crowning Tier 1
for sx in [-7.6, 7.6]:
  for sz in [-7.6, 7.6]:
    box(x=sx, y=26.2, z=sz, w=2.6, h=3.2, d=2.6, color=sandstone)
    cone(x=sx, y=29.4, z=sz, r=1.85, h=2.4, sides=4, ry=pi * 0.25, color=verdigris)

# 3. Tier 2 - Tapered Octagonal Watch Drum (26.2..49.6m)
prism(x=0, y=26.2, z=0, rBot=7.8, rTop=6.5, h=22.4, sides=8, color=sandstone)
# Eight vertical bronze weather ribs framing the octagonal drum
radial(8, lambda a, i: box(x=7.05, y=26.8, z=0, w=0.48, h=21.2, d=0.48, color=bronze))
# Recessed amber watch slits on cardinal octagonal faces
for idx in range(4):
  ang = idx * pi * 0.5
  wx = sin(ang) * 6.95
  wz = cos(ang) * 6.95
  lancet_window_bay(x=wx, y=31.2, z=wz, w=4.4, h=12.4, bays=2, ry=ang, frame=bronze, glow="#f2c06b")

# Glazed lapis astragal collar & cantilevered limestone watch gallery
cylinder(x=0, y=46.6, z=0, rBot=6.85, rTop=6.95, h=1.9, sides=8, color=lapis)
cylinder(x=0, y=48.5, z=0, rBot=6.7, rTop=7.85, h=1.4, sides=12, color=limestone)
torus(x=0, y=50.55, z=0, r=7.65, tube=0.34, rx=pi * 0.5, material=mat("#c29248", roughness=0.26, metalness=0.86, preset="burnished_bronze"))

# 4. Tier 3 - Peristyle Storm-Glass Lantern Chamber (49.9..64.0m)
colonnade_ring(x=0, y=49.9, z=0, r=6.1, h=13.2, count=12, color=limestone, trim=bronze)
cylinder(x=0, y=50.1, z=0, rBot=4.85, rTop=4.75, h=12.6, sides=12, material=storm_glass)
# Elevated bronze Fresnel reflector pedestal and Dawn Orange luminous beacon
cylinder(x=0, y=50.2, z=0, rBot=2.5, rTop=2.1, h=4.2, sides=10, color=bronze)
sphere(x=0, y=57.2, z=0, r=2.55, material=dawn_beacon)
torus(x=0, y=57.2, z=0, r=3.55, tube=0.28, rx=pi * 0.5, material=mat("#c29248", roughness=0.26, metalness=0.86, preset="burnished_bronze"))
torus(x=0, y=57.2, z=0, r=3.25, tube=0.22, rx=0.45, ry=0.35, material=mat("#e6d3a7", roughness=0.30, metalness=0.56, preset="alabaster_gold"))

# 5. Crown - Verdigris & Bronze Lantern Dome + Dawn Finial (63.2..78.0m)
cylinder(x=0, y=63.2, z=0, rBot=6.45, rTop=5.95, h=1.35, sides=12, color=bronze)
lantern_crown(x=0, y=64.55, z=0, r=4.6, h=5.8, frame=verdigris, glow="#f08a45")
dome(x=0, y=70.35, z=0, r=4.75, h=4.0, color=verdigris)
radial(8, lambda a, i: box(x=3.35, y=70.5, z=0, w=0.30, h=3.2, d=0.30, color=bronze))
cone(x=0, y=73.9, z=0, r=0.95, h=3.4, sides=8, color=bronze)
sphere(x=0, y=77.6, z=0, r=0.68, material=dawn_beacon)
`,
  sections: [
    {
      widthRatio: 1.0,
      depthRatio: 1.0,
      height: 22,
      taperTop: 0.88,
      facade: "carved_relief",
      windowPattern: "grand_arch_bays",
      materialPrimary: "travertine",
      materialTrim: "sandstone_ashlar",
      materialAccent: "glazed_lapis",
      emissiveColor: COASTAL_DAWN_PALETTE.dawnAmber,
    },
    {
      widthRatio: 0.74,
      depthRatio: 0.74,
      height: 24,
      taperTop: 0.86,
      facade: "fluted_ribs",
      windowPattern: "amber_lanterns",
      materialPrimary: "sandstone_ashlar",
      materialTrim: "burnished_bronze",
      materialAccent: "glazed_lapis",
      emissiveColor: COASTAL_DAWN_PALETTE.warmLantern,
    },
    {
      widthRatio: 0.56,
      depthRatio: 0.56,
      height: 18,
      taperTop: 0.94,
      facade: "colonnade_arcade",
      windowPattern: "observatory_oculus",
      materialPrimary: "travertine",
      materialTrim: "burnished_bronze",
      materialAccent: "verdigris_copper",
      emissiveColor: COASTAL_DAWN_PALETTE.dawnOrange,
    },
    {
      widthRatio: 0.40,
      depthRatio: 0.40,
      height: 12,
      taperTop: 0.82,
      facade: "vertical_fins",
      windowPattern: "observatory_oculus",
      materialPrimary: "verdigris_copper",
      materialTrim: "burnished_bronze",
      materialAccent: "alabaster_gold",
      emissiveColor: COASTAL_DAWN_PALETTE.dawnOrange,
    },
  ],
  appendages: [
    { kind: "buttresses", atSection: 0, scale: 1.05, material: "sandstone_ashlar" },
    { kind: "cantilever_balcony", atSection: 1, scale: 1.0, material: "burnished_bronze" },
    { kind: "bronze_beacon", atSection: 3, scale: 1.12, material: "burnished_bronze" },
  ],
};

const GRAND_CANAL_ARCH_GATE_SPEC: BlueprintSpec = {
  id: "grand-canal-arch-gate",
  name: "Grand Canal Arch Gate",
  tier: 4,
  format: "archcode_v1",
  plan: "twin_tower",
  baseWidth: 38,
  baseDepth: 16,
  paletteSummary:
    "Dressed travertine archway, basalt tide cutwaters, glazed lapis spandrel frieze, fired terracotta eaves & burnished bronze gatehouse",
  architectNote:
    "Twin-tower maritime sea-gate straddling the open Grand Canal mouth, uniting wave-cut limestone bastions beneath a monumental vaulted span and an elevated bronze-and-glass harbor-master gallery.",
  constituentModels: [
    "ziggurat_tier",
    "arch_portal",
    "lancet_window_bay",
    "skybridge_span",
    "lantern_crown",
    "obelisk_finial",
  ],
  customColors: {
    travertine: COASTAL_DAWN_PALETTE.limestone,
    sandstone_ashlar: COASTAL_DAWN_PALETTE.sandstone,
    kiln_basalt: COASTAL_DAWN_PALETTE.basalt,
    fired_terracotta: COASTAL_DAWN_PALETTE.terracotta,
    glazed_lapis: COASTAL_DAWN_PALETTE.lapis,
    burnished_bronze: COASTAL_DAWN_PALETTE.bronze,
    verdigris_copper: COASTAL_DAWN_PALETTE.verdigris,
    emissive: COASTAL_DAWN_PALETTE.dawnAmber,
  },
  archCode: `# Grand Canal Arch Gate (Tier 4 - 48m Twin-Tower Maritime Archway)
limestone = palette("travertine")
sandstone = palette("sandstone_ashlar")
basalt = palette("kiln_basalt")
terracotta = palette("fired_terracotta")
lapis = palette("glazed_lapis")
bronze = palette("burnished_bronze")
verdigris = palette("verdigris_copper")
canal_glass = "#27485b"
dawn_glow = "#f08a45"
amber_glow = "#f2b05e"

# 1. Twin basalt tide cutwaters & lower bastion piers leaving center canal open (-6.5..+6.5m)
cutwater_pts = [[-5.6, 6.2], [0.0, 8.0], [5.6, 6.2], [5.6, -6.2], [0.0, -8.0], [-5.6, -6.2]]
for side in [-12.6, 12.6]:
  box(x=side, y=0, z=0, w=12.2, h=2.2, d=14.4, color=basalt)
  extrude_polygon(x=side, y=2.2, z=0, points=cutwater_pts, h=2.0, color=basalt)
  ziggurat_tier(x=side, y=4.2, z=0, w=11.4, d=11.8, h=16.8, taper=0.92, color=limestone, trim=bronze)
  # Harbor-side and city-side pedestrian quay portals inside each bastion
  arch_portal(x=side, y=4.2, z=5.85, w=4.4, h=6.4, d=1.6, color=sandstone, glow=amber_glow)
  arch_portal(x=side, y=4.2, z=-5.85, w=4.4, h=6.4, d=1.6, ry=pi, color=sandstone, glow=amber_glow)
  # Glazed lapis civic band encircling each bastion tower
  box(x=side, y=18.2, z=0, w=10.9, h=1.55, d=11.3, color=lapis)

# 2. Monumental three-ribbed limestone archway spanning the open Grand Canal entrance (0..21.2m)
for az in [-3.9, 0.0, 3.9]:
  arch(x=0, y=0, z=az, w=17.8, h=19.8, d=2.7, color=limestone)
# Glazed lapis spandrel fascia & burnished-bronze harbor chain-teeth along the arch crown
box(x=0, y=19.4, z=0, w=17.2, h=1.6, d=10.6, color=sandstone)
box(x=0, y=19.65, z=5.45, w=16.2, h=1.1, d=0.45, color=lapis)
box(x=0, y=19.65, z=-5.45, w=16.2, h=1.1, d=0.45, color=lapis)
for tooth in range(-3, 4):
  box(x=tooth * 1.65, y=16.4, z=0, w=0.38, h=2.9, d=0.55, color=bronze)

# 3. Elevated Harbor-Master Bridge Gallery & Signal Bell-Cot (21.1..31.4m)
skybridge_span(x=0, y=21.1, z=0, span=18.8, h=5.2, d=7.4, color=bronze, glass=canal_glass, glow=amber_glow)
# Overhanging pitched terracotta roof along the bridge gallery
loft(
  x=0, y=26.35, z=0,
  slices=[
    [0.0, [[-8.8, 4.3], [8.8, 4.3], [8.8, -4.3], [-8.8, -4.3]]],
    [2.4, [[-7.2, 1.4], [7.2, 1.4], [7.2, -1.4], [-7.2, -1.4]]],
  ],
  color=terracotta,
)
# Central harbor signal bell-cot crowning the canal span
box(x=0, y=28.6, z=0, w=4.2, h=0.55, d=3.6, color=bronze)
lantern_crown(x=0, y=29.15, z=0, r=1.55, h=2.4, frame=bronze, glow=dawn_glow)

# 4. Upper Twin Watchtowers, Lancet Galleries & Bronze Signal Cupolas (21.2..48.0m)
for side in [-12.6, 12.6]:
  ziggurat_tier(x=side, y=21.2, z=0, w=9.6, d=9.8, h=13.2, taper=0.90, color=sandstone, trim=bronze)
  lancet_window_bay(x=side, y=23.2, z=4.85, w=6.2, h=8.8, bays=3, frame=bronze, glow=amber_glow)
  lancet_window_bay(x=side, y=23.2, z=-4.85, w=6.2, h=8.8, bays=3, ry=pi, frame=bronze, glow=amber_glow)
  # Projecting sandstone watch cornice & octagonal signal drum
  box(x=side, y=34.5, z=0, w=9.5, h=0.85, d=9.5, color=limestone)
  box(x=side, y=35.35, z=0, w=8.2, h=1.25, d=8.2, color=lapis)
  prism(x=side, y=36.6, z=0, rBot=3.85, rTop=3.45, h=4.2, sides=8, color=limestone)
  lantern_crown(x=side, y=40.8, z=0, r=2.85, h=3.6, frame=verdigris, glow=dawn_glow)
  obelisk_finial(x=side, y=44.6, z=0, w=1.45, h=3.6, color=bronze, glow=amber_glow)
`,
  sections: [
    {
      widthRatio: 1.0,
      depthRatio: 1.0,
      height: 14,
      taperTop: 0.94,
      facade: "colonnade_arcade",
      windowPattern: "grand_arch_bays",
      materialPrimary: "travertine",
      materialTrim: "kiln_basalt",
      materialAccent: "glazed_lapis",
      emissiveColor: COASTAL_DAWN_PALETTE.dawnAmber,
    },
    {
      widthRatio: 0.92,
      depthRatio: 0.90,
      height: 14,
      taperTop: 0.92,
      facade: "recessed_lancet",
      windowPattern: "amber_lanterns",
      materialPrimary: "sandstone_ashlar",
      materialTrim: "burnished_bronze",
      materialAccent: "glazed_lapis",
      emissiveColor: COASTAL_DAWN_PALETTE.dawnAmber,
    },
    {
      widthRatio: 0.80,
      depthRatio: 0.80,
      height: 12,
      taperTop: 0.90,
      facade: "carved_relief",
      windowPattern: "amber_lanterns",
      materialPrimary: "travertine",
      materialTrim: "fired_terracotta",
      materialAccent: "burnished_bronze",
      emissiveColor: COASTAL_DAWN_PALETTE.dawnOrange,
    },
    {
      widthRatio: 0.64,
      depthRatio: 0.64,
      height: 8,
      taperTop: 0.86,
      facade: "fluted_ribs",
      windowPattern: "observatory_oculus",
      materialPrimary: "verdigris_copper",
      materialTrim: "burnished_bronze",
      materialAccent: "alabaster_gold",
      emissiveColor: COASTAL_DAWN_PALETTE.dawnOrange,
    },
  ],
  appendages: [
    { kind: "skybridge", atSection: 1, scale: 1.12, material: "burnished_bronze" },
    { kind: "corner_turrets", atSection: 2, scale: 0.90, material: "verdigris_copper" },
    { kind: "obelisk_spire", atSection: 3, scale: 0.88, material: "burnished_bronze" },
  ],
};

const SEAWALL_FISH_ARCADE_SPEC: BlueprintSpec = {
  id: "seawall-fish-arcade",
  name: "Seawall Fish Arcade",
  tier: 3,
  format: "archcode_v1",
  plan: "rect",
  baseWidth: 36,
  baseDepth: 15,
  paletteSummary:
    "Warm travertine colonnade, pitched fired terracotta roof, carved cedar market stalls, glazed lapis mosaic frieze & Dawn lantern clerestory",
  architectNote:
    "Vaulted Mediterranean harbor market colonnade raised along the limestone seawall, sheltering cedar merchant stalls under a broad pitched terracotta roof and glazed sea-air clerestory.",
  constituentModels: [
    "lancet_window_bay",
    "lantern_crown",
  ],
  customColors: {
    travertine: COASTAL_DAWN_PALETTE.limestone,
    sandstone_ashlar: COASTAL_DAWN_PALETTE.sandstone,
    fired_terracotta: COASTAL_DAWN_PALETTE.terracotta,
    kiln_basalt: COASTAL_DAWN_PALETTE.basalt,
    cedar_lattice: COASTAL_DAWN_PALETTE.cedar,
    glazed_lapis: COASTAL_DAWN_PALETTE.lapis,
    burnished_bronze: COASTAL_DAWN_PALETTE.bronze,
    emissive: COASTAL_DAWN_PALETTE.warmLantern,
  },
  archCode: `# Seawall Fish Arcade (Tier 3 - 22.5m Vaulted Terracotta Harbor Market Colonnade)
limestone = palette("travertine")
sandstone = palette("sandstone_ashlar")
terracotta = palette("fired_terracotta")
kiln_tile = "#9e482e"
basalt = palette("kiln_basalt")
cedar = palette("cedar_lattice")
lapis = palette("glazed_lapis")
bronze = palette("burnished_bronze")
verdigris = palette("verdigris_copper")
clerestory_glass = mat("#27485b", roughness=0.14, metalness=0.28, opacity=0.54)
stall_glow = mat("#f2c06b", roughness=0.22, metalness=0.0, emissive="#f2c06b", emissiveIntensity=1.45)

# 1. Stepped basalt seawall quay & dressed travertine market platform (0..2.2m)
box(x=0, y=0, z=0, w=36.0, h=1.35, d=15.0, color=basalt)
box(x=0, y=1.35, z=0, w=34.8, h=0.85, d=13.8, color=limestone)
# Broad quay steps and rhythmic bronze mooring bollards facing the harbor (+Z)
box(x=0, y=0, z=7.9, w=22.0, h=0.72, d=1.2, color=sandstone)
for bx in [-15.0, -10.0, -5.0, 0.0, 5.0, 10.0, 15.0]:
  cylinder(x=bx, y=1.35, z=7.05, rBot=0.34, rTop=0.28, h=1.15, sides=8, color=bronze)

# 2. Double-sided vaulted limestone arcade colonnade (2.2..10.8m)
for i in range(6):
  ax = -13.5 + i * 5.4
  arch(x=ax, y=2.2, z=5.4, w=5.32, h=8.5, d=1.8, color=limestone)
  arch(x=ax, y=2.2, z=-5.4, w=5.32, h=8.5, d=1.8, color=limestone)
  # Bronze tension tie-rods bracing the coastal arcade piers
  box(x=ax, y=7.6, z=0, w=0.22, h=0.22, d=10.4, color=bronze)
# Monumental end-gable harbor portals at east and west ends
for ex in [-16.2, 16.2]:
  arch(x=ex, y=2.2, z=0, w=9.6, h=8.5, d=1.8, ry=pi * 0.5, color=sandstone)

# Interior vaulted market spine, cedar stalls & warm Dawn oil-lantern strips
box(x=0, y=2.2, z=0, w=28.6, h=8.4, d=4.2, color=sandstone)
for i in range(6):
  sx = -13.5 + i * 5.4
  # Cedar stall counters and overhanging timber shade awnings on harbor front
  box(x=sx, y=2.2, z=3.2, w=4.1, h=1.15, d=1.55, color=cedar)
  box(x=sx, y=5.45, z=3.35, w=4.3, h=0.28, d=2.1, rx=0.22, color=terracotta)
  # Warm glowing market stall lantern strip
  box(x=sx, y=4.55, z=2.32, w=3.1, h=0.52, d=0.22, material=stall_glow)
  box(x=sx, y=4.55, z=-2.32, w=3.1, h=0.52, d=0.22, material=stall_glow)

# Glazed lapis maritime mosaic frieze & carved travertine cornice
box(x=0, y=10.8, z=0, w=33.8, h=0.92, d=13.0, color=lapis)
box(x=0, y=11.72, z=0, w=35.0, h=0.58, d=14.2, color=cedar)

# 3. Overhanging Pitched Fired-Terracotta Roof & Sea-Air Clerestory Monitor (12.3..22.6m)
loft(
  x=0, y=12.3, z=0,
  slices=[
    [0.0, [[-18.2, 7.6], [18.2, 7.6], [18.2, -7.6], [-18.2, -7.6]]],
    [3.8, [[-14.2, 3.2], [14.2, 3.2], [14.2, -3.2], [-14.2, -3.2]]],
  ],
  color=terracotta,
)
# Rhythmic raised terracotta roof tile ribs along the pitched eaves
for ri in range(-6, 7):
  rx_pos = ri * 2.65
  box(x=rx_pos, y=14.1, z=5.25, w=0.34, h=0.38, d=4.8, rx=0.68, color=kiln_tile)
  box(x=rx_pos, y=14.1, z=-5.25, w=0.34, h=0.38, d=4.8, rx=-0.68, color=kiln_tile)

# Clerestory daylight monitor with translucent sea-glass and bronze mullions
box(x=0, y=16.1, z=0, w=25.6, h=2.4, d=5.2, material=clerestory_glass)
lancet_window_bay(x=0, y=16.3, z=2.65, w=23.4, h=1.9, bays=8, frame=bronze, glow="#f2c06b")
lancet_window_bay(x=0, y=16.3, z=-2.65, w=23.4, h=1.9, bays=8, ry=pi, frame=bronze, glow="#f2c06b")
loft(
  x=0, y=18.5, z=0,
  slices=[
    [0.0, [[-14.0, 3.3], [14.0, 3.3], [14.0, -3.3], [-14.0, -3.3]]],
    [1.8, [[-11.8, 0.45], [11.8, 0.45], [11.8, -0.45], [-11.8, -0.45]]],
  ],
  color=kiln_tile,
)

# Central bronze & verdigris harbor-market bell cupola (20.1..22.8m)
box(x=0, y=20.1, z=0, w=3.6, h=0.5, d=3.2, color=bronze)
lantern_crown(x=0, y=20.6, z=0, r=1.45, h=1.9, frame=verdigris, glow="#f08a45")
`,
  sections: [
    {
      widthRatio: 1.0,
      depthRatio: 1.0,
      height: 10,
      taperTop: 0.98,
      facade: "colonnade_arcade",
      windowPattern: "grand_arch_bays",
      materialPrimary: "travertine",
      materialTrim: "sandstone_ashlar",
      materialAccent: "glazed_lapis",
      emissiveColor: COASTAL_DAWN_PALETTE.warmLantern,
    },
    {
      widthRatio: 0.92,
      depthRatio: 0.86,
      height: 7,
      taperTop: 0.82,
      facade: "carved_relief",
      windowPattern: "amber_lanterns",
      materialPrimary: "fired_terracotta",
      materialTrim: "cedar_lattice",
      materialAccent: "burnished_bronze",
      emissiveColor: COASTAL_DAWN_PALETTE.warmLantern,
    },
    {
      widthRatio: 0.70,
      depthRatio: 0.48,
      height: 5,
      taperTop: 0.84,
      facade: "recessed_lancet",
      windowPattern: "amber_lanterns",
      materialPrimary: "fired_terracotta",
      materialTrim: "burnished_bronze",
      materialAccent: "verdigris_copper",
      emissiveColor: COASTAL_DAWN_PALETTE.dawnOrange,
    },
  ],
  appendages: [
    { kind: "cantilever_balcony", atSection: 0, scale: 0.85, material: "cedar_lattice" },
    { kind: "wind_catcher", atSection: 2, scale: 0.80, material: "verdigris_copper" },
  ],
};

const DAWN_OBSERVATORY_SPIRE_SPEC: BlueprintSpec = {
  id: "dawn-observatory-spire",
  name: "Dawn Observatory Spire",
  tier: 6,
  format: "archcode_v1",
  plan: "battered_ziggurat",
  baseWidth: 30,
  baseDepth: 30,
  paletteSummary:
    "Sunlit travertine ziggurat, deep glazed lapis azimuth friezes, indigo-slate celestial glass, burnished bronze armillary & Dawn solar spire",
  architectNote:
    "Monumental four-tier astronomical ziggurat oriented to first light, encircled by a helical bronze horizon walkway and crowned by a ribbed celestial dome, nested armillary sphere, and solstice needle.",
  constituentModels: [
    "ziggurat_tier",
    "stepped_pylon",
    "flying_buttress",
    "lancet_window_bay",
    "hanging_garden_terrace",
    "colonnade_ring",
    "helical_stair_ribbon",
    "solar_vane_array",
    "geodesic_dome",
    "observatory_armillary",
    "ribbed_spire",
  ],
  customColors: {
    travertine: COASTAL_DAWN_PALETTE.limestone,
    sandstone_ashlar: COASTAL_DAWN_PALETTE.sandstone,
    kiln_basalt: COASTAL_DAWN_PALETTE.basalt,
    glazed_lapis: COASTAL_DAWN_PALETTE.lapis,
    burnished_bronze: COASTAL_DAWN_PALETTE.bronze,
    alabaster_gold: COASTAL_DAWN_PALETTE.alabasterGold,
    emissive: COASTAL_DAWN_PALETTE.dawnOrange,
  },
  archCode: `# Dawn Observatory Spire (Tier 6 - 116m Astronomical Ziggurat & Bronze Armillary Spire)
limestone = palette("travertine")
sandstone = palette("sandstone_ashlar")
basalt = palette("kiln_basalt")
lapis = palette("glazed_lapis")
bronze = palette("burnished_bronze")
alabaster = palette("alabaster_gold")
dawn_glow = "#f08a45"
gold_glow = "#f2c06b"
celestial_glass = "#233c54"

# 1. Astronomical solstice compass precinct & sunrise alignment pylons (0..4.0m)
box(x=0, y=0, z=0, w=30.0, h=2.0, d=30.0, color=basalt)
box(x=0, y=2.0, z=0, w=27.8, h=2.0, d=27.8, color=limestone)
cylinder(x=0, y=3.9, z=0, rBot=13.2, rTop=13.2, h=0.35, sides=12, color=lapis)
for sx in [-11.8, 11.8]:
  stepped_pylon(x=sx, y=2.0, z=11.4, w=3.4, h=14.0, color=sandstone, trim=bronze)

# 2. Four-Tier Stepped Astronomical Ziggurat (4.2..50.2m)
tier_widths = [25.6, 21.4, 17.6, 14.4]
for i in range(4):
  y0 = 4.2 + i * 11.5
  tw = tier_widths[i]
  body_col = limestone if i % 2 == 0 else sandstone
  ziggurat_tier(x=0, y=y0, z=0, w=tw, d=tw, h=11.1, taper=0.86, color=body_col, trim=bronze)
  # Glazed lapis astronomical azimuth band around each tier
  box(x=0, y=y0 + 8.6, z=0, w=tw * 0.91, h=1.3, d=tw * 0.91, color=lapis)
  # Cardinal transit slits
  off = tw * 0.465
  bay_w = tw * 0.56
  lancet_window_bay(x=0, y=y0 + 1.4, z=off, w=bay_w, h=6.4, bays=3, frame=bronze, glow=gold_glow)
  lancet_window_bay(x=0, y=y0 + 1.4, z=-off, w=bay_w, h=6.4, bays=3, ry=pi, frame=bronze, glow=gold_glow)
  lancet_window_bay(x=off, y=y0 + 1.4, z=0, w=bay_w, h=6.4, bays=3, ry=pi * 0.5, frame=bronze, glow=gold_glow)
  lancet_window_bay(x=-off, y=y0 + 1.4, z=0, w=bay_w, h=6.4, bays=3, ry=-pi * 0.5, frame=bronze, glow=gold_glow)

# Diagonal limestone & bronze flying buttresses + mid-level olive cypress terrace
flying_buttress(x=0, y=2.0, z=0, rInner=11.4, rOuter=15.6, h=28.0, count=4, color=sandstone, accent=bronze)
hanging_garden_terrace(x=0, y=27.2, z=0, w=16.8, d=16.8, planter=limestone, foliage="#4c7440")

# 3. Octagonal Star-Chart Drum, Peristyle & Helical Horizon Walkway (50.2..78.4m)
colonnade_ring(x=0, y=50.2, z=0, r=7.1, h=10.0, count=12, color=limestone, trim=bronze)
prism(x=0, y=50.2, z=0, rBot=6.35, rTop=5.4, h=28.0, sides=8, color=alabaster)
cylinder(x=0, y=64.0, z=0, rBot=6.15, rTop=6.0, h=2.1, sides=8, color=lapis)
helical_stair_ribbon(x=0, y=52.0, z=0, r=6.9, h=24.0, turns=1.5, color=bronze)
solar_vane_array(x=0, y=71.2, z=0, r=6.6, count=6, color=lapis, trim=bronze)

# 4. Celestial Dome, Nested Bronze Armillary & Dawn Solstice Spire (78.2..116.0m)
cylinder(x=0, y=78.2, z=0, rBot=6.15, rTop=5.95, h=1.4, sides=12, color=bronze)
geodesic_dome(x=0, y=79.6, z=0, r=5.6, h=6.2, color=bronze, glass=celestial_glass, glow=dawn_glow)
observatory_armillary(x=0, y=85.8, z=0, r=5.1, color=bronze, glow=dawn_glow)
ribbed_spire(x=0, y=96.2, z=0, r=2.3, h=19.2, color=bronze, glow=gold_glow)
`,
  sections: [
    {
      widthRatio: 1.0,
      depthRatio: 1.0,
      height: 20,
      taperTop: 0.84,
      facade: "colonnade_arcade",
      windowPattern: "grand_arch_bays",
      materialPrimary: "travertine",
      materialTrim: "kiln_basalt",
      materialAccent: "glazed_lapis",
      emissiveColor: COASTAL_DAWN_PALETTE.warmLantern,
    },
    {
      widthRatio: 0.84,
      depthRatio: 0.84,
      height: 18,
      taperTop: 0.84,
      facade: "hanging_terrace",
      windowPattern: "amber_lanterns",
      materialPrimary: "sandstone_ashlar",
      materialTrim: "burnished_bronze",
      materialAccent: "glazed_lapis",
      emissiveColor: COASTAL_DAWN_PALETTE.warmLantern,
    },
    {
      widthRatio: 0.68,
      depthRatio: 0.68,
      height: 18,
      taperTop: 0.84,
      facade: "recessed_lancet",
      windowPattern: "amber_lanterns",
      materialPrimary: "travertine",
      materialTrim: "glazed_lapis",
      materialAccent: "burnished_bronze",
      emissiveColor: COASTAL_DAWN_PALETTE.dawnAmber,
    },
    {
      widthRatio: 0.54,
      depthRatio: 0.54,
      height: 18,
      taperTop: 0.86,
      facade: "fluted_ribs",
      windowPattern: "observatory_oculus",
      materialPrimary: "alabaster_gold",
      materialTrim: "burnished_bronze",
      materialAccent: "glazed_lapis",
      emissiveColor: COASTAL_DAWN_PALETTE.dawnOrange,
    },
    {
      widthRatio: 0.40,
      depthRatio: 0.40,
      height: 16,
      taperTop: 0.84,
      facade: "vertical_fins",
      windowPattern: "observatory_oculus",
      materialPrimary: "alabaster_gold",
      materialTrim: "glazed_lapis",
      materialAccent: "burnished_bronze",
      emissiveColor: COASTAL_DAWN_PALETTE.dawnOrange,
    },
  ],
  appendages: [
    { kind: "buttresses", atSection: 0, scale: 1.1, material: "sandstone_ashlar" },
    { kind: "hanging_garden", atSection: 1, scale: 1.0, material: "travertine" },
    { kind: "astronomical_dome", atSection: 4, scale: 1.08, material: "burnished_bronze" },
    { kind: "obelisk_spire", atSection: 4, scale: 1.05, material: "burnished_bronze" },
  ],
};

const TERRACED_PROMENADE_VILLA_SPEC: BlueprintSpec = {
  id: "terraced-promenade-villa",
  name: "Terraced Promenade Villa",
  tier: 3,
  format: "archcode_v1",
  plan: "u_courtyard",
  baseWidth: 28,
  baseDepth: 24,
  paletteSummary:
    "Sunlit limestone plaster, sandstone terrace plinth, fired terracotta pitched roofs, slatted cedar pergolas, olive foliage & glazed lapis fountain basin",
  architectNote:
    "Sunlit Mediterranean coastal limestone courtyard villa terraced above the promenade, pairing a lapis-tiled garden court and shaded cedar roof pergolas with an airy belvedere loggia and cooling wind-catchers.",
  constituentModels: [
    "palm_grove_planter",
    "lancet_window_bay",
    "wind_catcher_tower",
    "lantern_crown",
  ],
  customColors: {
    travertine: COASTAL_DAWN_PALETTE.limestone,
    sandstone_ashlar: COASTAL_DAWN_PALETTE.sandstone,
    fired_terracotta: COASTAL_DAWN_PALETTE.terracotta,
    cedar_lattice: COASTAL_DAWN_PALETTE.cedar,
    glazed_lapis: COASTAL_DAWN_PALETTE.lapis,
    burnished_bronze: COASTAL_DAWN_PALETTE.bronze,
    verdigris_copper: COASTAL_DAWN_PALETTE.verdigris,
    emissive: COASTAL_DAWN_PALETTE.warmLantern,
  },
  archCode: `# Terraced Promenade Villa (Tier 3 - 24.4m Sunlit Coastal Limestone Courtyard Villa with Pergolas)
limestone = palette("travertine")
plaster = "#e7dac4"
sandstone = palette("sandstone_ashlar")
terracotta = palette("fired_terracotta")
cedar = palette("cedar_lattice")
lapis = palette("glazed_lapis")
bronze = palette("burnished_bronze")
verdigris = palette("verdigris_copper")
olive_dark = mat("#3f6436", roughness=0.84, metalness=0.02)
olive_mid = mat("#4c7440", roughness=0.82, metalness=0.02)
pool_glass = mat("#2d6a7c", roughness=0.10, metalness=0.18, opacity=0.60)
belvedere_glass = mat("#27485b", roughness=0.14, metalness=0.30, opacity=0.52)
warm_lantern = mat("#f2c06b", roughness=0.22, metalness=0.0, emissive="#f2c06b", emissiveIntensity=1.40)

# 1. Cliffside promenade retaining terrace, steps & courtyard reflecting basin (0..3.6m)
box(x=0, y=0, z=0, w=28.0, h=2.0, d=24.0, color=sandstone)
box(x=0, y=2.0, z=0, w=26.6, h=1.6, d=22.6, color=limestone)
# Sea-facing promenade limestone stairs & flanking palm planters
box(x=0, y=0, z=12.4, w=9.2, h=1.0, d=2.0, color=limestone)
box(x=0, y=1.0, z=11.5, w=8.4, h=1.0, d=1.6, color=plaster)
for sx in [-10.4, 10.4]:
  palm_grove_planter(x=sx, y=3.6, z=8.8, r=2.0, stone=limestone, foliage="#4c7440")

# Glazed lapis courtyard fountain basin & promenade balustrade
box(x=0, y=3.6, z=2.8, w=7.2, h=0.65, d=7.2, color=lapis)
box(x=0, y=4.15, z=2.8, w=5.8, h=0.28, d=5.8, material=pool_glass)
cylinder(x=0, y=4.15, z=2.8, rBot=0.65, rTop=0.42, h=1.4, sides=8, color=bronze)
for bx in [-6.8, -3.4, 3.4, 6.8]:
  box(x=bx, y=3.6, z=10.8, w=0.45, h=1.05, d=0.45, color=sandstone)
  box(x=bx, y=4.65, z=10.8, w=0.62, h=0.20, d=0.62, color=terracotta)

# 2. U-Shaped Sunlit Limestone Courtyard Wings (3.6..11.2m)
# Main rear salon wing
box(x=0, y=3.6, z=-6.2, w=23.6, h=7.6, d=7.4, color=plaster)
box(x=0, y=10.35, z=-6.2, w=24.1, h=0.55, d=7.9, color=lapis)
lancet_window_bay(x=0, y=5.0, z=-2.35, w=12.4, h=4.8, bays=4, frame=cedar, glow="#f2c06b")
lancet_window_bay(x=0, y=5.0, z=-10.05, w=15.0, h=4.8, bays=5, ry=pi, frame=cedar, glow="#f2c06b")

# Flanking east & west courtyard loggia wings
for side in [-8.4, 8.4]:
  box(x=side, y=3.6, z=1.6, w=6.8, h=7.2, d=10.6, color=plaster)
  box(x=side, y=10.55, z=1.6, w=7.2, h=0.45, d=11.0, color=sandstone)
  # Ground-level arched sea-front loggia opening on each wing
  arch(x=side, y=3.6, z=7.0, w=5.6, h=5.8, d=1.2, color=limestone)
  # Warm lit interior courtyard bays facing inward
  inner_x = side - 3.55 if side > 0 else side + 3.55
  inner_ry = -pi * 0.5 if side > 0 else pi * 0.5
  lancet_window_bay(x=inner_x, y=4.8, z=1.6, w=7.4, h=4.6, bays=3, ry=inner_ry, frame=cedar, glow="#f2c06b")
  # Courtyard lantern sconce
  sphere(x=side, y=9.9, z=7.2, r=0.42, material=warm_lantern)

# 3. Handcrafted Slatted Cedar Pergolas & Olive Terrace Planters atop East/West Wings (11.0..14.8m)
for side in [-8.4, 8.4]:
  for pz in [-2.4, 1.6, 5.6]:
    for px_off in [-2.6, 2.6]:
      box(x=side + px_off, y=11.0, z=pz, w=0.38, h=3.2, d=0.38, color=cedar)
  # Longitudinal pergola beams
  for px_off in [-2.6, 2.6]:
    box(x=side + px_off, y=14.1, z=1.6, w=0.34, h=0.36, d=9.2, color=cedar)
  # Seven rhythmic transverse cedar shade slats
  for si in range(7):
    sz = -2.6 + si * 1.4
    box(x=side, y=14.42, z=sz, w=6.2, h=0.22, d=0.32, color=cedar)
  # Terracotta terrace planters & sculpted olive foliage
  for pz in [-1.0, 4.2]:
    box(x=side, y=11.0, z=pz, w=1.7, h=0.75, d=1.7, color=terracotta)
    sphere(x=side, y=12.45, z=pz, r=1.05, material=olive_mid)
    sphere(x=side + 0.35, y=12.75, z=pz + 0.25, r=0.72, material=olive_dark)

# 4. Upper Sunlit Belvedere Pavilion, Terracotta Hip Roof & Cooling Wind-Catchers (11.2..24.4m)
# Lower terracotta eave collar around rear wing
loft(
  x=0, y=11.2, z=-6.2,
  slices=[
    [0.0, [[-12.6, 4.4], [12.6, 4.4], [12.6, -4.4], [-12.6, -4.4]]],
    [1.8, [[-10.4, 3.4], [10.4, 3.4], [10.4, -3.4], [-10.4, -3.4]]],
  ],
  color=terracotta,
)
# Central belvedere hall with arched clerestory glazing
box(x=0, y=12.9, z=-6.2, w=12.6, h=5.2, d=5.8, color=plaster)
box(x=0, y=13.5, z=-3.2, w=9.8, h=3.6, d=0.35, material=belvedere_glass)
lancet_window_bay(x=0, y=13.6, z=-3.12, w=9.4, h=3.4, bays=4, frame=bronze, glow="#f2c06b")
box(x=0, y=17.55, z=-6.2, w=13.0, h=0.65, d=6.2, color=lapis)

# Pitched fired-terracotta hipped belvedere roof & bronze dawn cupola
loft(
  x=0, y=18.2, z=-6.2,
  slices=[
    [0.0, [[-7.2, 3.8], [7.2, 3.8], [7.2, -3.8], [-7.2, -3.8]]],
    [2.8, [[-3.4, 1.2], [3.4, 1.2], [3.4, -1.2], [-3.4, -1.2]]],
  ],
  color=terracotta,
)
lantern_crown(x=0, y=20.9, z=-6.2, r=1.4, h=2.2, frame=verdigris, glow="#f08a45")

# Twin Mesopotamian cooling wind-catchers flanking the rear terrace
for sx in [-8.6, 8.6]:
  wind_catcher_tower(x=sx, y=12.8, z=-6.4, w=2.4, h=6.4, color=sandstone, trim=cedar, accent=verdigris)
`,
  sections: [
    {
      widthRatio: 1.0,
      depthRatio: 1.0,
      height: 8,
      taperTop: 0.98,
      facade: "colonnade_arcade",
      windowPattern: "grand_arch_bays",
      materialPrimary: "travertine",
      materialTrim: "sandstone_ashlar",
      materialAccent: "glazed_lapis",
      emissiveColor: COASTAL_DAWN_PALETTE.warmLantern,
    },
    {
      widthRatio: 0.88,
      depthRatio: 0.82,
      height: 7,
      taperTop: 0.94,
      facade: "hanging_terrace",
      windowPattern: "amber_lanterns",
      materialPrimary: "travertine",
      materialTrim: "cedar_lattice",
      materialAccent: "fired_terracotta",
      emissiveColor: COASTAL_DAWN_PALETTE.warmLantern,
    },
    {
      widthRatio: 0.56,
      depthRatio: 0.46,
      height: 7,
      taperTop: 0.88,
      facade: "carved_relief",
      windowPattern: "amber_lanterns",
      materialPrimary: "fired_terracotta",
      materialTrim: "burnished_bronze",
      materialAccent: "verdigris_copper",
      emissiveColor: COASTAL_DAWN_PALETTE.dawnOrange,
    },
  ],
  appendages: [
    { kind: "hanging_garden", atSection: 1, scale: 0.96, material: "cedar_lattice" },
    { kind: "wind_catcher", atSection: 2, scale: 0.85, material: "verdigris_copper" },
  ],
};

const AUTONOMOUS_GUILD_FOUNDRY_SPEC: BlueprintSpec = {
  id: "autonomous-guild-foundry",
  name: "Autonomous Guild Foundry",
  tier: 4,
  format: "archcode_v1",
  plan: "cruciform",
  baseWidth: 30,
  baseDepth: 26,
  paletteSummary:
    "Stepped fired kiln-brick, basalt engine plinth, burnished bronze trusses & flywheels, verdigris copper condensers, glazed lapis guild seals & persistent Dawn embers",
  architectNote:
    "Stepped brick and bronze civic guild hall embodying Act II persistent machinery: heavy delivery vaults, flanking bronze flywheel condensers, a diagrid clockwork nave, and twin exhaust stacks framing a Dawn beacon crown.",
  constituentModels: [
    "ziggurat_tier",
    "arch_portal",
    "stepped_pylon",
    "lancet_window_bay",
    "diagrid_shell",
    "lantern_crown",
    "obelisk_finial",
  ],
  customColors: {
    fired_terracotta: COASTAL_DAWN_PALETTE.terracotta,
    kiln_basalt: COASTAL_DAWN_PALETTE.basalt,
    travertine: COASTAL_DAWN_PALETTE.limestone,
    burnished_bronze: COASTAL_DAWN_PALETTE.bronze,
    verdigris_copper: COASTAL_DAWN_PALETTE.verdigris,
    glazed_lapis: COASTAL_DAWN_PALETTE.lapis,
    emissive: COASTAL_DAWN_PALETTE.dawnOrange,
  },
  archCode: `# Autonomous Guild Foundry (Tier 4 - 56m Stepped Brick & Bronze Act II Persistent Machinery Hall)
brick = palette("fired_terracotta")
kiln_brick = "#9e482e"
basalt = palette("kiln_basalt")
limestone = palette("travertine")
bronze = palette("burnished_bronze")
verdigris = palette("verdigris_copper")
lapis = palette("glazed_lapis")
foundry_glass = "#263846"
ember_glow = "#f08a45"
amber_glow = "#f2b05e"
bronze_mat = mat("#c29248", roughness=0.26, metalness=0.86, preset="burnished_bronze")
ember_mat = mat("#f08a45", roughness=0.20, metalness=0.0, emissive="#f08a45", emissiveIntensity=1.65)

# 1. Heavy basalt & fired-brick engine plinth with axial cart delivery vaults (0..12.2m)
box(x=0, y=0, z=0, w=30.0, h=2.4, d=26.0, color=basalt)
ziggurat_tier(x=0, y=2.4, z=0, w=27.2, d=23.4, h=9.6, taper=0.90, color=basalt, trim=bronze)
arch_portal(x=0, y=2.4, z=11.6, w=7.2, h=7.8, d=2.4, color=limestone, glow=ember_glow)
arch_portal(x=0, y=2.4, z=-11.6, w=7.2, h=7.8, d=2.4, ry=pi, color=limestone, glow=ember_glow)
# Four corner stepped brick-and-bronze buttress pylons
for sx in [-12.8, 12.8]:
  for sz in [-10.8, 10.8]:
    stepped_pylon(x=sx, y=0, z=sz, w=3.8, h=16.0, color=kiln_brick, trim=bronze)

# 2. Stepped Fired-Brick Guild Nave & Persistent Clockwork Flanks (12.2..33.6m)
ziggurat_tier(x=0, y=12.2, z=0, w=22.4, d=19.2, h=11.4, taper=0.88, color=brick, trim=bronze)
box(x=0, y=21.2, z=0, w=20.6, h=1.5, d=17.6, color=lapis)
# Policy-loom glowing clerestory slits across north and south facades
lancet_window_bay(x=0, y=14.0, z=9.45, w=14.4, h=6.4, bays=6, frame=bronze, glow=ember_glow)
lancet_window_bay(x=0, y=14.0, z=-9.45, w=14.4, h=6.4, bays=6, ry=pi, frame=bronze, glow=ember_glow)

# Flanking Act II persistent bronze flywheels, verdigris pressure condensers & steam conduits
for side in [-12.2, 12.2]:
  box(x=side, y=12.0, z=0, w=4.4, h=1.2, d=12.6, color=basalt)
  # Twin verdigris-copper condenser drums
  for cz in [-3.8, 3.8]:
    cylinder(x=side, y=13.2, z=cz, rBot=1.75, rTop=1.65, h=8.2, sides=10, color=verdigris)
    dome(x=side, y=21.4, z=cz, r=1.68, h=1.5, color=bronze)
  # Vertical bronze flywheel gear ring standing between condensers
  torus(x=side, y=17.4, z=0, r=2.75, tube=0.38, ry=pi * 0.5, material=bronze_mat)
  cylinder(x=side, y=16.8, z=0, rBot=0.62, rTop=0.62, h=1.2, sides=8, color=bronze)
  # Overhead bronze steam conduit tying condensers into the upper gearhouse
  inner_x = side - 4.4 if side > 0 else side + 4.4
  tube_path(path=[[side, 22.4, 0], [side, 26.8, 0], [inner_x, 26.8, 0]], r=0.45, sides=6, material=bronze_mat)

# Upper stepped limestone-and-brick hall braced by a bronze diagrid exoskeleton (23.8..34.0m)
ziggurat_tier(x=0, y=23.8, z=0, w=16.4, d=15.0, h=9.6, taper=0.88, color=limestone, trim=bronze)
diagrid_shell(x=0, y=24.0, z=0, rBot=8.2, rTop=7.4, h=9.2, rings=2, sides=8, color=bronze, glass=foundry_glass)
box(x=0, y=31.6, z=0, w=14.9, h=1.35, d=13.6, color=lapis)

# 3. Four Stepped Brick Exhaust Flues & Autonomous Gearhouse Crown (33.6..56.0m)
for sx in [-6.4, 6.4]:
  for sz in [-5.8, 5.8]:
    box(x=sx, y=33.6, z=sz, w=2.2, h=8.4, d=2.2, color=kiln_brick)
    box(x=sx, y=42.0, z=sz, w=1.75, h=4.2, d=1.75, color=basalt)
    box(x=sx, y=44.6, z=sz, w=1.9, h=0.65, d=1.9, material=ember_mat)
    box(x=sx, y=46.2, z=sz, w=2.25, h=0.75, d=2.25, color=verdigris)

# Central clockwork gearhouse drum, Dawn ember lantern crown & guild obelisk spire
prism(x=0, y=33.6, z=0, rBot=5.4, rTop=4.8, h=7.4, sides=8, color=brick)
torus(x=0, y=37.4, z=0, r=5.65, tube=0.34, rx=pi * 0.5, material=bronze_mat)
lantern_crown(x=0, y=41.0, z=0, r=4.1, h=6.4, frame=bronze, glow=ember_glow)
obelisk_finial(x=0, y=48.2, z=0, w=2.4, h=7.8, color=bronze, glow=amber_glow)
`,
  sections: [
    {
      widthRatio: 1.0,
      depthRatio: 1.0,
      height: 14,
      taperTop: 0.92,
      facade: "colonnade_arcade",
      windowPattern: "furnace_slits",
      materialPrimary: "kiln_basalt",
      materialTrim: "fired_terracotta",
      materialAccent: "burnished_bronze",
      emissiveColor: COASTAL_DAWN_PALETTE.dawnOrange,
    },
    {
      widthRatio: 0.84,
      depthRatio: 0.84,
      height: 16,
      taperTop: 0.90,
      facade: "bronze_diagrid",
      windowPattern: "furnace_slits",
      materialPrimary: "fired_terracotta",
      materialTrim: "burnished_bronze",
      materialAccent: "glazed_lapis",
      emissiveColor: COASTAL_DAWN_PALETTE.dawnOrange,
    },
    {
      widthRatio: 0.66,
      depthRatio: 0.66,
      height: 14,
      taperTop: 0.90,
      facade: "stepped_curtain",
      windowPattern: "amber_lanterns",
      materialPrimary: "travertine",
      materialTrim: "burnished_bronze",
      materialAccent: "verdigris_copper",
      emissiveColor: COASTAL_DAWN_PALETTE.dawnAmber,
    },
    {
      widthRatio: 0.46,
      depthRatio: 0.46,
      height: 12,
      taperTop: 0.86,
      facade: "carved_relief",
      windowPattern: "observatory_oculus",
      materialPrimary: "fired_terracotta",
      materialTrim: "burnished_bronze",
      materialAccent: "glazed_lapis",
      emissiveColor: COASTAL_DAWN_PALETTE.dawnOrange,
    },
  ],
  appendages: [
    { kind: "buttresses", atSection: 0, scale: 1.05, material: "fired_terracotta" },
    { kind: "corner_turrets", atSection: 2, scale: 0.92, material: "verdigris_copper" },
    { kind: "bronze_beacon", atSection: 3, scale: 1.08, material: "burnished_bronze" },
  ],
};

/** Ordered catalog of all 6 Dawn-themed Mediterranean/Mesopotamian coastal architectural landmarks. */
export const COASTAL_LANDMARK_ENTRIES: readonly CoastalLandmarkEntry[] = [
  {
    id: "pharos-of-eridu",
    title: "Pharos of Eridu",
    subtitle: "Monumental three-tier coastal lighthouse with bronze lantern dome and Dawn beacon",
    districtZone: "harbor_headland",
    eraTag: "Dawn Monument",
    targetHeightMeters: 78,
    footprintMeters: [24, 24],
    palette: {
      limestone: COASTAL_DAWN_PALETTE.limestone,
      terracotta: COASTAL_DAWN_PALETTE.sandstone,
      bronze: COASTAL_DAWN_PALETTE.bronze,
      lapis: COASTAL_DAWN_PALETTE.lapis,
      dawnGlow: COASTAL_DAWN_PALETTE.dawnOrange,
      accent: COASTAL_DAWN_PALETTE.verdigris,
    },
    spec: PHAROS_OF_ERIDU_SPEC,
  },
  {
    id: "grand-canal-arch-gate",
    title: "Grand Canal Arch Gate",
    subtitle: "Twin-tower limestone archway straddling the open Grand Canal entrance",
    districtZone: "canal_mouth",
    eraTag: "Act I Harbor",
    targetHeightMeters: 48,
    footprintMeters: [38, 16],
    palette: {
      limestone: COASTAL_DAWN_PALETTE.limestone,
      terracotta: COASTAL_DAWN_PALETTE.terracotta,
      bronze: COASTAL_DAWN_PALETTE.bronze,
      lapis: COASTAL_DAWN_PALETTE.lapis,
      dawnGlow: COASTAL_DAWN_PALETTE.dawnAmber,
      accent: COASTAL_DAWN_PALETTE.basalt,
    },
    spec: GRAND_CANAL_ARCH_GATE_SPEC,
  },
  {
    id: "seawall-fish-arcade",
    title: "Seawall Fish Arcade",
    subtitle: "Vaulted terracotta-roofed harbor market colonnade along the limestone quay",
    districtZone: "seawall_quay",
    eraTag: "Act I Civic",
    targetHeightMeters: 22.5,
    footprintMeters: [36, 15],
    palette: {
      limestone: COASTAL_DAWN_PALETTE.limestone,
      terracotta: COASTAL_DAWN_PALETTE.terracotta,
      bronze: COASTAL_DAWN_PALETTE.bronze,
      lapis: COASTAL_DAWN_PALETTE.lapis,
      dawnGlow: COASTAL_DAWN_PALETTE.warmLantern,
      accent: COASTAL_DAWN_PALETTE.cedar,
    },
    spec: SEAWALL_FISH_ARCADE_SPEC,
  },
  {
    id: "dawn-observatory-spire",
    title: "Dawn Observatory Spire",
    subtitle: "Astronomical ziggurat and nested bronze armillary spire aligned to first light",
    districtZone: "acropolis_ridge",
    eraTag: "Dawn Monument",
    targetHeightMeters: 116,
    footprintMeters: [30, 30],
    palette: {
      limestone: COASTAL_DAWN_PALETTE.limestone,
      terracotta: COASTAL_DAWN_PALETTE.sandstone,
      bronze: COASTAL_DAWN_PALETTE.bronze,
      lapis: COASTAL_DAWN_PALETTE.lapis,
      dawnGlow: COASTAL_DAWN_PALETTE.dawnOrange,
      accent: COASTAL_DAWN_PALETTE.alabasterGold,
    },
    spec: DAWN_OBSERVATORY_SPIRE_SPEC,
  },
  {
    id: "terraced-promenade-villa",
    title: "Terraced Promenade Villa",
    subtitle: "Sunlit coastal limestone courtyard villa with slatted cedar pergolas and belvedere",
    districtZone: "cliffside_promenade",
    eraTag: "Act I Civic",
    targetHeightMeters: 24.4,
    footprintMeters: [28, 24],
    palette: {
      limestone: COASTAL_DAWN_PALETTE.limestoneLight,
      terracotta: COASTAL_DAWN_PALETTE.terracotta,
      bronze: COASTAL_DAWN_PALETTE.bronze,
      lapis: COASTAL_DAWN_PALETTE.lapis,
      dawnGlow: COASTAL_DAWN_PALETTE.warmLantern,
      accent: COASTAL_DAWN_PALETTE.cedar,
    },
    spec: TERRACED_PROMENADE_VILLA_SPEC,
  },
  {
    id: "autonomous-guild-foundry",
    title: "Autonomous Guild Foundry",
    subtitle: "Stepped brick and bronze civic guild hall embodying Act II persistent machinery",
    districtZone: "guild_precinct",
    eraTag: "Act II Persistent",
    targetHeightMeters: 56,
    footprintMeters: [30, 26],
    palette: {
      limestone: COASTAL_DAWN_PALETTE.limestone,
      terracotta: COASTAL_DAWN_PALETTE.terracotta,
      bronze: COASTAL_DAWN_PALETTE.bronze,
      lapis: COASTAL_DAWN_PALETTE.lapis,
      dawnGlow: COASTAL_DAWN_PALETTE.dawnOrange,
      accent: COASTAL_DAWN_PALETTE.verdigris,
    },
    spec: AUTONOMOUS_GUILD_FOUNDRY_SPEC,
  },
] as const;

/** Flat `BlueprintSpec[]` export ready for Blueprint Studio preset shelves alongside `SAMPLE_BLUEPRINTS`. */
export const COASTAL_LANDMARK_BLUEPRINTS: readonly BlueprintSpec[] = COASTAL_LANDMARK_ENTRIES.map(
  (entry) => entry.spec,
);

/** O(1) lookup map of coastal landmark entries keyed by canonical slug ID. */
export const COASTAL_LANDMARKS_BY_ID: Readonly<Record<CoastalLandmarkId, CoastalLandmarkEntry>> = {
  "pharos-of-eridu": COASTAL_LANDMARK_ENTRIES[0]!,
  "grand-canal-arch-gate": COASTAL_LANDMARK_ENTRIES[1]!,
  "seawall-fish-arcade": COASTAL_LANDMARK_ENTRIES[2]!,
  "dawn-observatory-spire": COASTAL_LANDMARK_ENTRIES[3]!,
  "terraced-promenade-villa": COASTAL_LANDMARK_ENTRIES[4]!,
  "autonomous-guild-foundry": COASTAL_LANDMARK_ENTRIES[5]!,
};

/** Retrieve a canonical coastal landmark `BlueprintSpec` by ID. */
export function getCoastalLandmarkBlueprint(id: CoastalLandmarkId): BlueprintSpec {
  return COASTAL_LANDMARKS_BY_ID[id].spec;
}

/**
 * Compile any coastal landmark through both `compileArchCodeTS` (for strict warning/error validation)
 * and `compileBlueprintGeometry` (for watertight 5-channel PBR Three.js geometry).
 */
export function compileCoastalLandmark(
  idOrSpec: CoastalLandmarkId | BlueprintSpec,
): CompiledCoastalLandmark {
  const spec = typeof idOrSpec === "string" ? getCoastalLandmarkBlueprint(idOrSpec) : idOrSpec;
  const archCodeResult = compileArchCodeTS(spec.archCode ?? "");
  const geometry = compileBlueprintGeometry(spec);
  return { spec, archCodeResult, geometry };
}

/** Build a ready-to-display Blueprint Studio `BlueprintRecord` for any coastal landmark entry. */
export function makeCoastalBlueprintRecord(
  entry: CoastalLandmarkEntry,
  index = 0,
): BlueprintRecord {
  const spec = entry.spec;
  const seat = `Harbor-Guild-${index + 1}`;
  const computeSpent = spec.tier >= 6 ? 140 : spec.tier === 5 ? 75 : spec.tier === 4 ? 35 : 20;
  return {
    spec,
    format: "archcode_v1",
    authorSeat: seat,
    authorNickname: entry.eraTag,
    originatorSeatId: seat,
    adoptedBySeats: [],
    adoptionCount: 0,
    resourceDiscountPct: 15,
    designedDay: entry.eraTag === "Act II Persistent" ? 100 : 1,
    computeSpent,
    licenseFeeCoin: 0,
    licenseFeeCompute: Math.max(4, Math.round(computeSpent * 0.25)),
    licensees: [],
    builtCount: 1,
    craftScore: 90,
    daylightScore: 86,
    throughputMultiplier: spec.tier >= 6 ? 2.4 : spec.tier === 5 ? 1.85 : spec.tier === 4 ? 1.42 : 1.18,
    totalHeightMeters: entry.targetHeightMeters,
    blueprintHash: `coastal-dawn-${entry.id}`,
    structuralNotes: [entry.subtitle],
  };
}
