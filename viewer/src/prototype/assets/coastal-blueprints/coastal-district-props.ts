/**
 * Open Eridu - Dawn Coastal Civic & Maritime District Props (`coastal-district-props.ts`)
 *
 * Six modular Dawn-themed Mediterranean/Mesopotamian coastal civic & maritime ArchCode
 * blueprints engineered for waterfront districts, cargo quays, breakwater heads, and
 * Blueprint Studio shelves. Every preset compiles cleanly through `compileArchCodeTS`
 * and `compileBlueprintGeometry` from `../blueprint-compiler` with zero warnings,
 * grounded y = 0 bounds, all five PBR mesh channels, and a matching declarative fallback.
 */

import {
  compileArchCodeTS,
  compileBlueprintGeometry,
  type ArchCodeCompileResult,
  type CompiledBlueprintGeometry,
} from "../blueprint-compiler";
import type { BlueprintRecord, BlueprintSpec } from "../../types";
import {
  COASTAL_DAWN_PALETTE,
  type CoastalPaletteSwatch,
} from "./coastal-landmarks-catalog";

export type CoastalPropId =
  | "seawall-salt-pans-pavilion"
  | "harbor-crane-tower"
  | "timber-grain-silo-complex"
  | "merchants-guild-exchange"
  | "tidal-breakwater-beacon"
  | "amphitheater-harbor-steps";

export type CoastalPropZone =
  | "salt_flats_seawall"
  | "cargo_quay"
  | "granary_wharf"
  | "bourse_plaza"
  | "outer_breakwater"
  | "waterfront_agora";

export type CoastalPropCategory = "maritime" | "civic" | "trade" | "beacon";

export interface CoastalPropEntry {
  readonly id: CoastalPropId;
  readonly title: string;
  readonly subtitle: string;
  readonly districtZone: CoastalPropZone;
  readonly category: CoastalPropCategory;
  readonly targetHeightMeters: number;
  readonly footprintMeters: readonly [number, number];
  readonly palette: CoastalPaletteSwatch;
  readonly spec: BlueprintSpec;
}

export interface CompiledCoastalProp {
  readonly spec: BlueprintSpec;
  readonly archCodeResult: ArchCodeCompileResult;
  readonly geometry: CompiledBlueprintGeometry;
}

const SEAWALL_SALT_PANS_PAVILION_SPEC: BlueprintSpec = {
  id: "seawall-salt-pans-pavilion",
  name: "Seawall Salt Pans Pavilion",
  tier: 3,
  format: "archcode_v1",
  plan: "rect",
  baseWidth: 32,
  baseDepth: 22,
  paletteSummary:
    "Basalt seawall dyke, dressed travertine salt pans, shallow Aegean brine glass, cedar weighing pavilion, fired terracotta roof & Dawn lantern cupola",
  architectNote:
    "Tiered coastal salt evaporation basins bordered by a basalt tide dyke and glazed lapis sluice gates, overlooked by a timber-and-limestone weighing pavilion with a bronze tide wheel.",
  constituentModels: ["lancet_window_bay", "lantern_crown"],
  customColors: {
    travertine: COASTAL_DAWN_PALETTE.limestone,
    sandstone_ashlar: COASTAL_DAWN_PALETTE.sandstone,
    fired_terracotta: COASTAL_DAWN_PALETTE.terracotta,
    kiln_basalt: COASTAL_DAWN_PALETTE.basalt,
    cedar_lattice: COASTAL_DAWN_PALETTE.cedar,
    glazed_lapis: COASTAL_DAWN_PALETTE.lapis,
    burnished_bronze: COASTAL_DAWN_PALETTE.bronze,
    verdigris_copper: COASTAL_DAWN_PALETTE.verdigris,
    emissive: COASTAL_DAWN_PALETTE.warmLantern,
  },
  archCode: `# Seawall Salt Pans Pavilion (Tier 3 - 16.6m Coastal Evaporation Basins & Weighing Pavilion)
limestone = palette("travertine")
plaster = "#e7dac4"
sandstone = palette("sandstone_ashlar")
terracotta = palette("fired_terracotta")
basalt = palette("kiln_basalt")
cedar = palette("cedar_lattice")
lapis = palette("glazed_lapis")
bronze = palette("burnished_bronze")
verdigris = palette("verdigris_copper")
brine_glass = mat("#2d6a7c", roughness=0.10, metalness=0.20, opacity=0.58)
clerestory_glass = mat("#27485b", roughness=0.14, metalness=0.30, opacity=0.52)
bronze_mat = mat("#c29248", roughness=0.26, metalness=0.86, preset="burnished_bronze")
lantern_mat = mat("#f2c06b", roughness=0.22, metalness=0.0, emissive="#f2c06b", emissiveIntensity=1.40)

# 1. Outer basalt seawall dyke & dressed travertine evaporation terrace (0..2.2m)
box(x=0, y=0, z=0, w=32.0, h=1.35, d=22.0, color=basalt)
box(x=0, y=1.35, z=0, w=30.6, h=0.85, d=20.6, color=limestone)

# Four stepped coastal salt-pan basins along the sunny seaward terrace (+Z)
for px in [-10.2, -3.4, 3.4, 10.2]:
  # Limestone basin curb and shallow translucent Aegean brine surface
  box(x=px, y=2.2, z=4.6, w=5.9, h=0.45, d=9.4, color=sandstone)
  box(x=px, y=2.55, z=4.6, w=5.1, h=0.24, d=8.6, material=brine_glass)
  # Glazed lapis tidal sluice weir at seaward edge
  box(x=px, y=2.2, z=9.45, w=2.2, h=0.72, d=0.45, color=lapis)

# Twin conical harvested sea-salt heaps beside the east & west drying curbs
for sx in [-12.6, 12.6]:
  cone(x=sx, y=2.2, z=-1.8, r=1.85, h=2.1, sides=10, color=plaster)
  cylinder(x=sx, y=2.2, z=9.8, rBot=0.35, rTop=0.28, h=1.4, sides=8, color=bronze)

# 2. North Weighing Pavilion, Arched Loggia & Bronze Tide Wheel (2.2..10.6m)
box(x=0, y=2.2, z=-5.6, w=23.6, h=7.4, d=7.8, color=plaster)
for i in range(4):
  ax = -8.4 + i * 5.6
  arch(x=ax, y=2.2, z=-1.45, w=5.2, h=6.4, d=1.35, color=limestone)
  box(x=ax, y=2.2, z=-2.3, w=3.2, h=0.95, d=1.2, color=cedar)
  sphere(x=ax, y=7.25, z=-1.05, r=0.34, material=lantern_mat)

lancet_window_bay(x=0, y=3.8, z=-9.65, w=16.8, h=4.2, bays=5, ry=pi, frame=cedar, glow="#f2c06b")
box(x=0, y=9.4, z=-5.6, w=24.2, h=0.75, d=8.4, color=lapis)
box(x=0, y=10.15, z=-5.6, w=25.0, h=0.48, d=9.2, color=cedar)

# Bronze coastal tide-lifting water wheel mounted beside the east sluice channel
torus(x=13.2, y=5.2, z=-4.8, r=2.45, tube=0.32, ry=pi * 0.5, material=bronze_mat)
cylinder(x=13.2, y=4.7, z=-4.8, rBot=0.48, rTop=0.48, h=1.0, sides=8, color=bronze)
box(x=12.4, y=2.2, z=-4.8, w=1.4, h=3.2, d=1.8, color=sandstone)

# 3. Overhanging Pitched Terracotta Roof, Clerestory & Dawn Lantern Cupola (10.6..16.6m)
loft(
  x=0, y=10.6, z=-5.6,
  slices=[
    [0.0, [[-13.4, 5.2], [13.4, 5.2], [13.4, -5.2], [-13.4, -5.2]]],
    [2.7, [[-9.8, 2.2], [9.8, 2.2], [9.8, -2.2], [-9.8, -2.2]]],
  ],
  color=terracotta,
)
box(x=0, y=13.3, z=-5.6, w=15.6, h=1.45, d=3.6, material=clerestory_glass)
box(x=0, y=14.75, z=-5.6, w=16.4, h=0.42, d=4.1, color=terracotta)
lantern_crown(x=0, y=14.9, z=-5.6, r=1.45, h=1.7, frame=verdigris, glow="#f08a45")
`,
  sections: [
    {
      widthRatio: 1.0,
      depthRatio: 1.0,
      height: 7,
      taperTop: 0.98,
      facade: "colonnade_arcade",
      windowPattern: "grand_arch_bays",
      materialPrimary: "travertine",
      materialTrim: "kiln_basalt",
      materialAccent: "glazed_lapis",
      emissiveColor: COASTAL_DAWN_PALETTE.warmLantern,
    },
    {
      widthRatio: 0.84,
      depthRatio: 0.68,
      height: 5,
      taperTop: 0.86,
      facade: "carved_relief",
      windowPattern: "amber_lanterns",
      materialPrimary: "fired_terracotta",
      materialTrim: "cedar_lattice",
      materialAccent: "burnished_bronze",
      emissiveColor: COASTAL_DAWN_PALETTE.warmLantern,
    },
    {
      widthRatio: 0.52,
      depthRatio: 0.42,
      height: 4,
      taperTop: 0.84,
      facade: "recessed_lancet",
      windowPattern: "amber_lanterns",
      materialPrimary: "fired_terracotta",
      materialTrim: "verdigris_copper",
      materialAccent: "burnished_bronze",
      emissiveColor: COASTAL_DAWN_PALETTE.dawnOrange,
    },
  ],
  appendages: [
    { kind: "cantilever_balcony", atSection: 0, scale: 0.85, material: "cedar_lattice" },
    { kind: "wind_catcher", atSection: 2, scale: 0.78, material: "verdigris_copper" },
  ],
};

const HARBOR_CRANE_TOWER_SPEC: BlueprintSpec = {
  id: "harbor-crane-tower",
  name: "Harbor Crane Tower",
  tier: 3,
  format: "archcode_v1",
  plan: "rect",
  baseWidth: 18,
  baseDepth: 22,
  paletteSummary:
    "Basalt wharf pier, battered sandstone winch bastion, burnished bronze slewing gear, heavy cedar cantilevered jib boom & glazed operator cupola",
  architectNote:
    "Heavy coastal stone-and-timber harbor crane tower set on a basalt cargo wharf, pairing a battered limestone winch house and bronze slewing turret with a projecting cedar counterweight jib.",
  constituentModels: ["ziggurat_tier", "arch_portal", "lancet_window_bay"],
  customColors: {
    travertine: COASTAL_DAWN_PALETTE.limestone,
    sandstone_ashlar: COASTAL_DAWN_PALETTE.sandstone,
    kiln_basalt: COASTAL_DAWN_PALETTE.basalt,
    cedar_lattice: COASTAL_DAWN_PALETTE.cedar,
    glazed_lapis: COASTAL_DAWN_PALETTE.lapis,
    burnished_bronze: COASTAL_DAWN_PALETTE.bronze,
    verdigris_copper: COASTAL_DAWN_PALETTE.verdigris,
    emissive: COASTAL_DAWN_PALETTE.dawnOrange,
  },
  archCode: `# Harbor Crane Tower (Tier 3 - 34m Stone Winch Bastion & Cantilevered Cedar Jib Boom)
limestone = palette("travertine")
sandstone = palette("sandstone_ashlar")
basalt = palette("kiln_basalt")
cedar = palette("cedar_lattice")
lapis = palette("glazed_lapis")
bronze = palette("burnished_bronze")
verdigris = palette("verdigris_copper")
cab_glass = mat("#27485b", roughness=0.14, metalness=0.32, opacity=0.54)
cedar_mat = mat("#6b4528", roughness=0.84, metalness=0.04, preset="cedar_lattice")
bronze_mat = mat("#c29248", roughness=0.26, metalness=0.86, preset="burnished_bronze")
beacon_mat = mat("#f08a45", roughness=0.20, metalness=0.0, emissive="#f08a45", emissiveIntensity=1.65)
lantern_mat = mat("#f2b05e", roughness=0.22, metalness=0.0, emissive="#f2b05e", emissiveIntensity=1.40)

# 1. Basalt cargo wharf pier, timber sea fenders & dressed stone blocks (0..3.0m)
box(x=0, y=0, z=0, w=18.0, h=1.8, d=18.0, color=basalt)
box(x=0, y=1.8, z=0, w=16.6, h=1.2, d=16.6, color=sandstone)
# Sea-edge cedar fender pilings & bronze mooring bollards (+Z quay berth)
for fx in [-7.2, -3.6, 0.0, 3.6, 7.2]:
  cylinder(x=fx, y=0, z=9.25, rBot=0.38, rTop=0.36, h=3.2, sides=8, color=cedar)
for bx in [-7.4, 7.4]:
  cylinder(x=bx, y=3.0, z=7.2, rBot=0.42, rTop=0.34, h=1.2, sides=8, color=bronze)

# Stacked quarried limestone blocks staged along the cargo apron
box(x=-6.2, y=3.0, z=5.2, w=2.2, h=1.4, d=1.8, color=limestone)
box(x=-5.8, y=4.4, z=5.2, w=1.6, h=1.1, d=1.5, color=sandstone)

# 2. Battered Stone Winch Bastion & Flanking Bronze Treadwheels (3.0..18.0m)
ziggurat_tier(x=0, y=3.0, z=-0.6, w=13.6, d=13.6, h=14.6, taper=0.84, color=limestone, trim=bronze)
arch_portal(x=0, y=3.0, z=6.15, w=5.2, h=6.8, d=2.0, color=sandstone, glow="#f2b05e")
lancet_window_bay(x=0, y=10.4, z=5.65, w=7.2, h=4.8, bays=3, frame=bronze, glow="#f2b05e")
lancet_window_bay(x=0, y=10.4, z=-6.85, w=7.2, h=4.8, bays=3, ry=pi, frame=bronze, glow="#f2b05e")
# Glazed lapis Harbor Works heraldry collar
box(x=0, y=15.4, z=-0.6, w=12.1, h=1.45, d=12.1, color=lapis)

# Twin exterior bronze haulage winch drums on east & west flanks
for side in [-6.8, 6.8]:
  torus(x=side, y=9.8, z=-0.6, r=2.3, tube=0.34, ry=pi * 0.5, material=bronze_mat)
  cylinder(x=side, y=9.2, z=-0.6, rBot=0.55, rTop=0.55, h=1.2, sides=8, color=bronze)

# 3. Rotating Bronze Slewing Turret & Glazed Operator Lookout Cab (17.8..25.6m)
cylinder(x=0, y=17.8, z=-0.6, rBot=5.3, rTop=5.1, h=1.2, sides=12, color=bronze)
torus(x=0, y=19.2, z=-0.6, r=5.35, tube=0.32, rx=pi * 0.5, material=bronze_mat)
prism(x=0, y=19.0, z=-0.6, rBot=4.2, rTop=3.9, h=4.6, sides=8, color=cedar)
cylinder(x=0, y=19.7, z=-0.6, rBot=4.35, rTop=4.25, h=2.8, sides=8, material=cab_glass)
dome(x=0, y=23.6, z=-0.6, r=4.15, h=2.2, color=verdigris)
sphere(x=0, y=26.15, z=-0.6, r=0.65, material=beacon_mat)

# 4. Cantilevered Heavy Cedar Jib Boom, Stone Counterweight & Hoist Hook (18.4..34.0m)
# Twin inclined cedar jib spars projecting forward over the harbor berth (+Z)
for sx in [-1.5, 1.5]:
  tube_path(path=[[sx, 19.2, 2.4], [sx * 0.45, 32.8, 12.6]], r=0.46, sides=6, material=cedar_mat)
  # Tension stay-rods from top kingpost mast to jib tip and rear basalt counterweight
  tube_path(path=[[sx * 0.4, 25.4, -0.6], [sx * 0.45, 32.8, 12.6]], r=0.18, sides=5, material=bronze_mat)
  tube_path(path=[[sx * 0.4, 25.4, -0.6], [sx * 0.85, 20.6, -9.2]], r=0.22, sides=5, material=bronze_mat)

# Cross-bracing on the jib boom & pulley headblock
box(x=0, y=25.6, z=7.2, w=2.6, h=0.42, d=0.42, color=bronze)
box(x=0, y=32.5, z=12.6, w=2.2, h=0.95, d=1.4, color=bronze)
sphere(x=0, y=33.6, z=12.6, r=0.48, material=beacon_mat)

# Heavy basalt & bronze counterweight box suspended at the rear (-Z)
box(x=0, y=17.4, z=-9.4, w=4.4, h=3.2, d=3.2, color=basalt)
box(x=0, y=20.4, z=-9.4, w=4.7, h=0.42, d=3.5, color=bronze)

# Vertical hoist cable descending from jib tip to a suspended bronze cargo lantern cradle
tube_path(path=[[0, 32.4, 12.6], [0, 14.2, 12.6]], r=0.14, sides=5, material=bronze_mat)
box(x=0, y=12.6, z=12.6, w=2.1, h=1.6, d=2.1, color=cedar)
sphere(x=0, y=14.6, z=12.6, r=0.42, material=lantern_mat)
`,
  sections: [
    {
      widthRatio: 1.0,
      depthRatio: 1.0,
      height: 12,
      taperTop: 0.88,
      facade: "carved_relief",
      windowPattern: "grand_arch_bays",
      materialPrimary: "travertine",
      materialTrim: "kiln_basalt",
      materialAccent: "burnished_bronze",
      emissiveColor: COASTAL_DAWN_PALETTE.dawnAmber,
    },
    {
      widthRatio: 0.72,
      depthRatio: 0.72,
      height: 11,
      taperTop: 0.90,
      facade: "recessed_lancet",
      windowPattern: "amber_lanterns",
      materialPrimary: "sandstone_ashlar",
      materialTrim: "burnished_bronze",
      materialAccent: "glazed_lapis",
      emissiveColor: COASTAL_DAWN_PALETTE.dawnAmber,
    },
    {
      widthRatio: 0.56,
      depthRatio: 0.56,
      height: 10,
      taperTop: 0.88,
      facade: "vertical_fins",
      windowPattern: "observatory_oculus",
      materialPrimary: "cedar_lattice",
      materialTrim: "burnished_bronze",
      materialAccent: "verdigris_copper",
      emissiveColor: COASTAL_DAWN_PALETTE.dawnOrange,
    },
  ],
  appendages: [
    { kind: "cantilever_balcony", atSection: 1, scale: 1.05, material: "burnished_bronze" },
    { kind: "bronze_beacon", atSection: 2, scale: 0.95, material: "burnished_bronze" },
  ],
};

const TIMBER_GRAIN_SILO_COMPLEX_SPEC: BlueprintSpec = {
  id: "timber-grain-silo-complex",
  name: "Timber Grain Silo Complex",
  tier: 4,
  format: "archcode_v1",
  plan: "rect",
  baseWidth: 30,
  baseDepth: 22,
  paletteSummary:
    "Ventilated basalt granary plinth, six banded sandstone-and-cedar silos, burnished bronze tension hoops, fired terracotta cones & elevated conveyor gallery",
  architectNote:
    "Clustered coastal harbor granary complex combining six bronze-hooped limestone and cedar storage silos with an elevated glass-and-bronze grain conveyor gallery and drying wind-catchers.",
  constituentModels: ["skybridge_span", "lancet_window_bay", "wind_catcher_tower"],
  customColors: {
    travertine: COASTAL_DAWN_PALETTE.limestone,
    sandstone_ashlar: COASTAL_DAWN_PALETTE.sandstone,
    fired_terracotta: COASTAL_DAWN_PALETTE.terracotta,
    kiln_basalt: COASTAL_DAWN_PALETTE.basalt,
    cedar_lattice: COASTAL_DAWN_PALETTE.cedar,
    glazed_lapis: COASTAL_DAWN_PALETTE.lapis,
    burnished_bronze: COASTAL_DAWN_PALETTE.bronze,
    verdigris_copper: COASTAL_DAWN_PALETTE.verdigris,
    emissive: COASTAL_DAWN_PALETTE.warmLantern,
  },
  archCode: `# Timber Grain Silo Complex (Tier 4 - 38m Six-Silo Harbor Granary & Elevated Conveyor Gallery)
limestone = palette("travertine")
sandstone = palette("sandstone_ashlar")
terracotta = palette("fired_terracotta")
basalt = palette("kiln_basalt")
cedar = palette("cedar_lattice")
lapis = palette("glazed_lapis")
bronze = palette("burnished_bronze")
verdigris = palette("verdigris_copper")
bronze_mat = mat("#c29248", roughness=0.26, metalness=0.86, preset="burnished_bronze")
lantern_mat = mat("#f2ba66", roughness=0.22, metalness=0.0, emissive="#f2ba66", emissiveIntensity=1.40)

# 1. Damp-proof ventilated basalt & travertine granary vault plinth (0..4.2m)
box(x=0, y=0, z=0, w=30.0, h=2.0, d=22.0, color=basalt)
box(x=0, y=2.0, z=0, w=28.6, h=2.2, d=20.6, color=limestone)
# Arched waterfront grain-cart loading vaults along the front facade (+Z)
for vx in [-9.6, 0.0, 9.6]:
  arch(x=vx, y=0, z=10.6, w=5.6, h=4.0, d=1.6, color=sandstone)
  sphere(x=vx, y=3.6, z=11.4, r=0.36, material=lantern_mat)

# 2. Six Clustered Cylindrical Grain Silos (2 rows x 3 drums, 4.2..28.8m)
for sx in [-9.6, 0.0, 9.6]:
  for sz in [-4.8, 4.8]:
    # Lower dressed sandstone cylinder + upper cedar stave cylinder
    cylinder(x=sx, y=4.2, z=sz, rBot=4.15, rTop=4.1, h=9.6, sides=12, color=sandstone)
    cylinder(x=sx, y=13.8, z=sz, rBot=4.05, rTop=4.0, h=11.4, sides=12, color=cedar)
    # Three burnished-bronze tension hoops & glazed lapis gauge band
    for hy in [9.2, 16.4, 21.6]:
      torus(x=sx, y=hy, z=sz, r=4.18, tube=0.22, rx=pi * 0.5, material=bronze_mat)
    cylinder(x=sx, y=23.4, z=sz, rBot=4.14, rTop=4.14, h=1.05, sides=12, color=lapis)
    # Conical fired-terracotta rain hood & verdigris vent cap
    cone(x=sx, y=25.2, z=sz, r=4.45, h=3.6, sides=12, color=terracotta)
    cylinder(x=sx, y=28.6, z=sz, rBot=0.75, rTop=0.65, h=0.95, sides=8, color=verdigris)

# 3. Elevated Grain Conveyor Sky-Gallery & Central Elevator Headhouse (24.4..38.0m)
skybridge_span(x=0, y=24.4, z=0, span=23.6, h=4.2, d=5.2, color=bronze, glass="#27485b", glow="#f2ba66")
box(x=0, y=28.5, z=0, w=9.8, h=6.4, d=8.8, color=limestone)
box(x=0, y=33.8, z=0, w=10.2, h=0.85, d=9.2, color=lapis)
lancet_window_bay(x=0, y=29.4, z=4.55, w=6.8, h=3.8, bays=3, frame=bronze, glow="#f2ba66")
lancet_window_bay(x=0, y=29.4, z=-4.55, w=6.8, h=3.8, bays=3, ry=pi, frame=bronze, glow="#f2ba66")

# Overhanging terracotta hip roof on the elevator headhouse + flanking drying wind-catchers
loft(
  x=0, y=34.8, z=0,
  slices=[
    [0.0, [[-5.6, 5.1], [5.6, 5.1], [5.6, -5.1], [-5.6, -5.1]]],
    [2.6, [[-2.4, 2.0], [2.4, 2.0], [2.4, -2.0], [-2.4, -2.0]]],
  ],
  color=terracotta,
)
box(x=0, y=37.4, z=0, w=2.8, h=0.55, d=2.4, color=bronze)

for wx in [-9.6, 9.6]:
  wind_catcher_tower(x=wx, y=27.6, z=0, w=2.4, h=6.4, color=sandstone, trim=cedar, accent=verdigris)
`,
  sections: [
    {
      widthRatio: 1.0,
      depthRatio: 1.0,
      height: 12,
      taperTop: 0.96,
      facade: "colonnade_arcade",
      windowPattern: "grand_arch_bays",
      materialPrimary: "sandstone_ashlar",
      materialTrim: "kiln_basalt",
      materialAccent: "burnished_bronze",
      emissiveColor: COASTAL_DAWN_PALETTE.warmLantern,
    },
    {
      widthRatio: 0.90,
      depthRatio: 0.86,
      height: 14,
      taperTop: 0.94,
      facade: "fluted_ribs",
      windowPattern: "amber_lanterns",
      materialPrimary: "cedar_lattice",
      materialTrim: "burnished_bronze",
      materialAccent: "glazed_lapis",
      emissiveColor: COASTAL_DAWN_PALETTE.warmLantern,
    },
    {
      widthRatio: 0.62,
      depthRatio: 0.56,
      height: 10,
      taperTop: 0.88,
      facade: "recessed_lancet",
      windowPattern: "amber_lanterns",
      materialPrimary: "travertine",
      materialTrim: "fired_terracotta",
      materialAccent: "verdigris_copper",
      emissiveColor: COASTAL_DAWN_PALETTE.dawnAmber,
    },
  ],
  appendages: [
    { kind: "skybridge", atSection: 1, scale: 0.98, material: "burnished_bronze" },
    { kind: "wind_catcher", atSection: 2, scale: 0.90, material: "verdigris_copper" },
  ],
};

const MERCHANTS_GUILD_EXCHANGE_SPEC: BlueprintSpec = {
  id: "merchants-guild-exchange",
  name: "Merchants' Guild Exchange",
  tier: 4,
  format: "archcode_v1",
  plan: "o_atrium",
  baseWidth: 32,
  baseDepth: 26,
  paletteSummary:
    "Dressed travertine portico, corner bronze brazier plinths, deep glazed lapis ledger frieze, pitched terracotta eaves & ribbed verdigris cupola dome",
  architectNote:
    "Colonnaded coastal commodity bourse and maritime ledger hall rising from broad travertine plaza steps through a glazed lapis mezzanine to a ribbed verdigris dome and Dawn bell cupola.",
  constituentModels: [
    "ziggurat_tier",
    "statue_plinth",
    "arch_portal",
    "lancet_window_bay",
    "colonnade_ring",
    "lantern_crown",
  ],
  customColors: {
    travertine: COASTAL_DAWN_PALETTE.limestone,
    sandstone_ashlar: COASTAL_DAWN_PALETTE.sandstone,
    fired_terracotta: COASTAL_DAWN_PALETTE.terracotta,
    glazed_lapis: COASTAL_DAWN_PALETTE.lapis,
    burnished_bronze: COASTAL_DAWN_PALETTE.bronze,
    verdigris_copper: COASTAL_DAWN_PALETTE.verdigris,
    alabaster_gold: COASTAL_DAWN_PALETTE.alabasterGold,
    emissive: COASTAL_DAWN_PALETTE.dawnAmber,
  },
  archCode: `# Merchants' Guild Exchange (Tier 4 - 42m Colonnaded Coastal Bourse & Ribbed Verdigris Dome)
limestone = palette("travertine")
plaster = "#e7dac4"
sandstone = palette("sandstone_ashlar")
terracotta = palette("fired_terracotta")
lapis = palette("glazed_lapis")
bronze = palette("burnished_bronze")
verdigris = palette("verdigris_copper")
alabaster = palette("alabaster_gold")
cupola_glass = mat("#27485b", roughness=0.14, metalness=0.34, opacity=0.52)

# 1. Ceremonial travertine bourse plinth, broad steps & four bronze guild plinths (0..2.8m)
box(x=0, y=0, z=0, w=32.0, h=1.4, d=26.0, color=sandstone)
box(x=0, y=1.4, z=0, w=30.0, h=1.4, d=24.0, color=limestone)
box(x=0, y=0, z=13.5, w=12.6, h=1.2, d=2.0, color=limestone)
for sx in [-13.2, 13.2]:
  for sz in [-10.4, 10.4]:
    statue_plinth(x=sx, y=2.8, z=sz, scale=0.82, stone=limestone, bronze=bronze)

# 2. Ground Peristyle Exchange Portico & Axial Bourse Entry Portals (2.8..13.2m)
box(x=0, y=2.8, z=0, w=23.6, h=10.2, d=18.2, color=plaster)
arch_portal(x=0, y=2.8, z=9.4, w=6.8, h=8.6, d=2.4, color=limestone, glow="#f2c06b")
arch_portal(x=0, y=2.8, z=-9.4, w=6.8, h=8.6, d=2.4, ry=pi, color=limestone, glow="#f2c06b")
# Flanking portico arches along north, south, east & west colonnades
for ax in [-8.4, 8.4]:
  arch(x=ax, y=2.8, z=9.4, w=6.4, h=8.6, d=1.8, color=limestone)
  arch(x=ax, y=2.8, z=-9.4, w=6.4, h=8.6, d=1.8, color=limestone)
for az in [-4.8, 0.0, 4.8]:
  arch(x=12.2, y=2.8, z=az, w=4.6, h=8.6, d=1.8, ry=pi * 0.5, color=limestone)
  arch(x=-12.2, y=2.8, z=az, w=4.6, h=8.6, d=1.8, ry=pi * 0.5, color=limestone)

# Overhanging terracotta portico eave collar
loft(
  x=0, y=12.8, z=0,
  slices=[
    [0.0, [[-14.2, 11.2], [14.2, 11.2], [14.2, -11.2], [-14.2, -11.2]]],
    [2.0, [[-12.2, 9.4], [12.2, 9.4], [12.2, -9.4], [-12.2, -9.4]]],
  ],
  color=terracotta,
)

# 3. Glazed Lapis Ledger Mezzanine & Tally Clerestory Hall (14.8..26.6m)
ziggurat_tier(x=0, y=14.8, z=0, w=22.4, d=17.6, h=11.4, taper=0.92, color=sandstone, trim=bronze)
box(x=0, y=23.4, z=0, w=21.2, h=1.8, d=16.6, color=lapis)
lancet_window_bay(x=0, y=16.4, z=8.65, w=15.0, h=6.2, bays=5, frame=bronze, glow="#f2c06b")
lancet_window_bay(x=0, y=16.4, z=-8.65, w=15.0, h=6.2, bays=5, ry=pi, frame=bronze, glow="#f2c06b")
lancet_window_bay(x=11.05, y=16.4, z=0, w=11.0, h=6.2, bays=4, ry=pi * 0.5, frame=bronze, glow="#f2c06b")
lancet_window_bay(x=-11.05, y=16.4, z=0, w=11.0, h=6.2, bays=4, ry=-pi * 0.5, frame=bronze, glow="#f2c06b")

# 4. Octagonal Rotunda Drum, Ribbed Verdigris Dome & Dawn Bell Cupola (26.4..42.2m)
colonnade_ring(x=0, y=26.4, z=0, r=7.1, h=6.2, count=12, color=limestone, trim=bronze)
prism(x=0, y=26.4, z=0, rBot=6.0, rTop=5.7, h=6.0, sides=8, color=alabaster)
cylinder(x=0, y=27.2, z=0, rBot=6.15, rTop=6.05, h=4.2, sides=12, material=cupola_glass)
cylinder(x=0, y=32.4, z=0, rBot=6.4, rTop=6.1, h=1.0, sides=12, color=bronze)
dome(x=0, y=33.4, z=0, r=5.95, h=4.8, color=verdigris)
radial(8, lambda a, i: box(x=4.4, y=33.6, z=0, w=0.32, h=3.8, d=0.32, color=bronze))
lantern_crown(x=0, y=38.0, z=0, r=2.0, h=2.9, frame=bronze, glow="#f08a45")
cone(x=0, y=40.9, z=0, r=0.55, h=1.5, sides=8, color=bronze)
`,
  sections: [
    {
      widthRatio: 1.0,
      depthRatio: 1.0,
      height: 12,
      taperTop: 0.96,
      facade: "colonnade_arcade",
      windowPattern: "grand_arch_bays",
      materialPrimary: "travertine",
      materialTrim: "sandstone_ashlar",
      materialAccent: "burnished_bronze",
      emissiveColor: COASTAL_DAWN_PALETTE.warmLantern,
    },
    {
      widthRatio: 0.86,
      depthRatio: 0.84,
      height: 12,
      taperTop: 0.92,
      facade: "recessed_lancet",
      windowPattern: "amber_lanterns",
      materialPrimary: "sandstone_ashlar",
      materialTrim: "burnished_bronze",
      materialAccent: "glazed_lapis",
      emissiveColor: COASTAL_DAWN_PALETTE.warmLantern,
    },
    {
      widthRatio: 0.60,
      depthRatio: 0.60,
      height: 10,
      taperTop: 0.88,
      facade: "fluted_ribs",
      windowPattern: "observatory_oculus",
      materialPrimary: "alabaster_gold",
      materialTrim: "verdigris_copper",
      materialAccent: "burnished_bronze",
      emissiveColor: COASTAL_DAWN_PALETTE.dawnOrange,
    },
  ],
  appendages: [
    { kind: "corner_turrets", atSection: 1, scale: 0.85, material: "burnished_bronze" },
    { kind: "astronomical_dome", atSection: 2, scale: 0.92, material: "verdigris_copper" },
  ],
};

const TIDAL_BREAKWATER_BEACON_SPEC: BlueprintSpec = {
  id: "tidal-breakwater-beacon",
  name: "Tidal Breakwater Beacon",
  tier: 3,
  format: "archcode_v1",
  plan: "hex_prism",
  baseWidth: 16,
  baseDepth: 16,
  paletteSummary:
    "Hexagonal basalt wave-breaker head, glazed lapis tide gauge, fluted sandstone shaft, helical bronze stair, storm-glass lantern & Dawn brazier",
  architectNote:
    "Sculptural hexagonal breakwater mole-head beacon marking harbor depth with glazed lapis tide bands, an exterior spiral bronze stair, storm-glass gallery, and Dawn brazier flame.",
  constituentModels: [
    "helical_stair_ribbon",
    "lancet_window_bay",
    "lantern_crown",
    "obelisk_finial",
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
  archCode: `# Tidal Breakwater Beacon (Tier 3 - 36.2m Hexagonal Outer-Mole Tide Gauge & Dawn Beacon)
limestone = palette("travertine")
sandstone = palette("sandstone_ashlar")
basalt = palette("kiln_basalt")
lapis = palette("glazed_lapis")
bronze = palette("burnished_bronze")
verdigris = palette("verdigris_copper")
storm_glass = mat("#27485b", roughness=0.14, metalness=0.34, opacity=0.52)
bronze_mat = mat("#c29248", roughness=0.26, metalness=0.86, preset="burnished_bronze")
dawn_brazier = mat("#f08a45", roughness=0.18, metalness=0.0, emissive="#f08a45", emissiveIntensity=1.80)

# 1. Hexagonal basalt wave-armored mole head & radial sea spurs (0..6.4m)
prism(x=0, y=0, z=0, rBot=8.2, rTop=7.1, h=4.4, sides=6, color=basalt)
radial(6, lambda a, i: box(x=7.2, y=0, z=0, w=2.8, h=3.2, d=2.1, color=basalt))
prism(x=0, y=4.4, z=0, rBot=6.8, rTop=6.4, h=2.0, sides=6, color=limestone)
# Vertical glazed lapis tide-depth gauge markers along seaward face (+Z)
for ty in [0.8, 2.2, 3.6]:
  box(x=0, y=ty, z=7.05, w=1.4, h=0.65, d=0.45, color=lapis)

# 2. Tapered Hexagonal Sandstone Shaft, Bronze Ribs & Helical Service Stair (6.4..24.2m)
prism(x=0, y=6.4, z=0, rBot=4.8, rTop=3.45, h=17.6, sides=6, color=sandstone)
radial(6, lambda a, i: box(x=4.05, y=6.8, z=0, w=0.36, h=16.8, d=0.36, color=bronze))
helical_stair_ribbon(x=0, y=6.8, z=0, r=4.65, h=16.8, turns=1.25, color=bronze)
lancet_window_bay(x=0, y=10.4, z=4.15, w=3.2, h=9.6, bays=2, frame=bronze, glow="#f2b05e")
lancet_window_bay(x=0, y=10.4, z=-4.15, w=3.2, h=9.6, bays=2, ry=pi, frame=bronze, glow="#f2b05e")
prism(x=0, y=21.8, z=0, rBot=3.85, rTop=3.95, h=1.55, sides=6, color=lapis)

# 3. Cantilevered Watch Gallery, Storm-Glass Drum & Dawn Brazier Crown (23.8..36.2m)
cylinder(x=0, y=23.6, z=0, rBot=3.75, rTop=4.85, h=1.2, sides=12, color=limestone)
torus(x=0, y=25.4, z=0, r=4.75, tube=0.26, rx=pi * 0.5, material=bronze_mat)
cylinder(x=0, y=24.8, z=0, rBot=3.25, rTop=3.15, h=4.8, sides=6, material=storm_glass)
sphere(x=0, y=27.2, z=0, r=1.55, material=dawn_brazier)
lantern_crown(x=0, y=26.6, z=0, r=3.45, h=4.6, frame=verdigris, glow="#f08a45")
obelisk_finial(x=0, y=31.4, z=0, w=1.4, h=4.8, color=bronze, glow="#f2c06b")
`,
  sections: [
    {
      widthRatio: 1.0,
      depthRatio: 1.0,
      height: 8,
      taperTop: 0.88,
      facade: "carved_relief",
      windowPattern: "grand_arch_bays",
      materialPrimary: "kiln_basalt",
      materialTrim: "travertine",
      materialAccent: "glazed_lapis",
      emissiveColor: COASTAL_DAWN_PALETTE.dawnAmber,
    },
    {
      widthRatio: 0.66,
      depthRatio: 0.66,
      height: 16,
      taperTop: 0.84,
      facade: "fluted_ribs",
      windowPattern: "amber_lanterns",
      materialPrimary: "sandstone_ashlar",
      materialTrim: "burnished_bronze",
      materialAccent: "glazed_lapis",
      emissiveColor: COASTAL_DAWN_PALETTE.dawnAmber,
    },
    {
      widthRatio: 0.48,
      depthRatio: 0.48,
      height: 10,
      taperTop: 0.86,
      facade: "colonnade_arcade",
      windowPattern: "observatory_oculus",
      materialPrimary: "verdigris_copper",
      materialTrim: "burnished_bronze",
      materialAccent: "travertine",
      emissiveColor: COASTAL_DAWN_PALETTE.dawnOrange,
    },
  ],
  appendages: [
    { kind: "cantilever_balcony", atSection: 1, scale: 0.96, material: "burnished_bronze" },
    { kind: "bronze_beacon", atSection: 2, scale: 1.05, material: "burnished_bronze" },
  ],
};

const AMPHITHEATER_HARBOR_STEPS_SPEC: BlueprintSpec = {
  id: "amphitheater-harbor-steps",
  name: "Amphitheater Harbor Steps",
  tier: 3,
  format: "archcode_v1",
  plan: "u_courtyard",
  baseWidth: 36,
  baseDepth: 24,
  paletteSummary:
    "Sunlit travertine stepped cavea, glazed lapis orchestra mosaic, shallow harbor reflecting fore-channel, curved colonnade, terracotta loggia & Dawn proclamation pavilions",
  architectNote:
    "Semicircular coastal limestone amphitheater descending directly toward the harbor basin, uniting eight concentric sun-warmed seating tiers with a curved perimeter colonnade and twin Dawn proclamation pavilions.",
  constituentModels: ["lantern_crown", "palm_grove_planter"],
  customColors: {
    travertine: COASTAL_DAWN_PALETTE.limestone,
    sandstone_ashlar: COASTAL_DAWN_PALETTE.sandstone,
    fired_terracotta: COASTAL_DAWN_PALETTE.terracotta,
    glazed_lapis: COASTAL_DAWN_PALETTE.lapis,
    burnished_bronze: COASTAL_DAWN_PALETTE.bronze,
    verdigris_copper: COASTAL_DAWN_PALETTE.verdigris,
    emissive: COASTAL_DAWN_PALETTE.warmLantern,
  },
  archCode: `# Amphitheater Harbor Steps (Tier 3 - 18.6m Semicircular Coastal Limestone Assembly Steps)
limestone = palette("travertine")
plaster = "#e7dac4"
sandstone = palette("sandstone_ashlar")
terracotta = palette("fired_terracotta")
basalt = palette("kiln_basalt")
lapis = palette("glazed_lapis")
bronze = palette("burnished_bronze")
verdigris = palette("verdigris_copper")
harbor_water = mat("#2d6a7c", roughness=0.10, metalness=0.18, opacity=0.58)
bronze_mat = mat("#c29248", roughness=0.26, metalness=0.86, preset="burnished_bronze")
stage_lantern = mat("#f2c06b", roughness=0.22, metalness=0.0, emissive="#f2c06b", emissiveIntensity=1.40)

# 1. Seafront quay apron, shallow harbor reflecting fore-channel & mosaic orchestra (0..2.2m)
box(x=0, y=0, z=0, w=36.0, h=1.2, d=24.0, color=basalt)
box(x=0, y=1.2, z=-0.6, w=34.8, h=1.0, d=21.6, color=limestone)
# Shallow Aegean sea-water reflecting channel along the front harbor edge (+Z)
box(x=0, y=1.35, z=10.6, w=30.8, h=0.45, d=2.2, material=harbor_water)
box(x=0, y=1.2, z=11.8, w=34.8, h=0.75, d=0.45, color=sandstone)

# Circular glazed-lapis mosaic orchestra floor & bronze speakers' dais
cylinder(x=0, y=2.15, z=4.6, rBot=6.2, rTop=6.2, h=0.28, sides=14, color=lapis)
cylinder(x=0, y=2.35, z=4.6, rBot=2.1, rTop=1.9, h=0.55, sides=10, color=plaster)
torus(x=0, y=2.48, z=4.6, r=6.25, tube=0.18, rx=pi * 0.5, material=bronze_mat)

# 2. Eight Concentric Semicircular Limestone Seating Tiers (2.2..11.2m)
for tier in range(8):
  r = 6.9 + tier * 1.08
  step_y = 2.2 + tier * 1.08
  col = limestone if tier % 2 == 0 else sandstone
  for seg in range(9):
    ang = pi * 0.08 + (seg / 8.0) * (pi * 0.84)
    sx = cos(ang) * r
    sz = 4.6 - sin(ang) * r
    seg_w = (r * pi * 0.84) / 8.2
    box(x=sx, y=2.2, z=sz, w=seg_w, h=step_y - 1.12, d=1.22, ry=ang + pi * 0.5, color=col)

# Radial bronze aisle lanterns rising along the two flanking assembly stairs
for aisle_ang in [pi * 0.25, pi * 0.75]:
  for step_idx in [1, 4, 7]:
    r_l = 7.4 + step_idx * 1.08
    lx = cos(aisle_ang) * r_l
    lz = 4.6 - sin(aisle_ang) * r_l
    ly = 3.2 + step_idx * 1.08
    cylinder(x=lx, y=ly, z=lz, rBot=0.22, rTop=0.18, h=1.1, sides=6, color=bronze)
    sphere(x=lx, y=ly + 1.28, z=lz, r=0.26, material=stage_lantern)

# 3. Crowning Semicircular Upper Peristyle Colonnade & Terracotta Shade Loggia (10.2..18.6m)
for seg in range(9):
  ang = pi * 0.08 + (seg / 8.0) * (pi * 0.84)
  r_col = 15.65
  cx = cos(ang) * r_col
  cz = 4.6 - sin(ang) * r_col
  ry_seg = ang + pi * 0.5
  arch(x=cx, y=10.2, z=cz, w=5.2, h=5.8, d=1.55, ry=ry_seg, color=plaster)
  box(x=cx, y=15.95, z=cz, w=5.4, h=0.62, d=1.85, ry=ry_seg, color=lapis)
  box(x=cx, y=16.55, z=cz, w=5.65, h=0.68, d=2.6, ry=ry_seg, color=terracotta)

# Flanking coastal proclamation pavilions & olive palm planters framing the harbor view
for side in [-14.8, 14.8]:
  box(x=side, y=2.2, z=5.2, w=4.6, h=9.6, d=4.6, color=sandstone)
  box(x=side, y=11.0, z=5.2, w=4.9, h=0.85, d=4.9, color=lapis)
  lantern_crown(x=side, y=11.85, z=5.2, r=2.0, h=3.8, frame=verdigris, glow="#f08a45")
  cone(x=side, y=15.65, z=5.2, r=0.65, h=2.4, sides=8, color=bronze)
  palm_grove_planter(x=side, y=2.2, z=9.4, r=1.8, stone=limestone, foliage="#4c7440")
`,
  sections: [
    {
      widthRatio: 1.0,
      depthRatio: 1.0,
      height: 6,
      taperTop: 0.96,
      facade: "colonnade_arcade",
      windowPattern: "grand_arch_bays",
      materialPrimary: "travertine",
      materialTrim: "sandstone_ashlar",
      materialAccent: "glazed_lapis",
      emissiveColor: COASTAL_DAWN_PALETTE.warmLantern,
    },
    {
      widthRatio: 0.90,
      depthRatio: 0.86,
      height: 6,
      taperTop: 0.94,
      facade: "hanging_terrace",
      windowPattern: "amber_lanterns",
      materialPrimary: "sandstone_ashlar",
      materialTrim: "travertine",
      materialAccent: "burnished_bronze",
      emissiveColor: COASTAL_DAWN_PALETTE.warmLantern,
    },
    {
      widthRatio: 0.82,
      depthRatio: 0.78,
      height: 6,
      taperTop: 0.92,
      facade: "colonnade_arcade",
      windowPattern: "amber_lanterns",
      materialPrimary: "fired_terracotta",
      materialTrim: "glazed_lapis",
      materialAccent: "verdigris_copper",
      emissiveColor: COASTAL_DAWN_PALETTE.dawnOrange,
    },
  ],
  appendages: [
    { kind: "corner_turrets", atSection: 1, scale: 0.85, material: "verdigris_copper" },
    { kind: "bronze_beacon", atSection: 2, scale: 0.82, material: "burnished_bronze" },
  ],
};

/** Ordered catalog of all 6 Dawn coastal civic & maritime district prop blueprints. */
export const COASTAL_PROP_ENTRIES: readonly CoastalPropEntry[] = [
  {
    id: "seawall-salt-pans-pavilion",
    title: "Seawall Salt Pans Pavilion",
    subtitle: "Tiered basalt-dyked tidal evaporation basins and timber-and-limestone weighing pavilion",
    districtZone: "salt_flats_seawall",
    category: "maritime",
    targetHeightMeters: 16.6,
    footprintMeters: [32, 22],
    palette: {
      limestone: COASTAL_DAWN_PALETTE.limestone,
      terracotta: COASTAL_DAWN_PALETTE.terracotta,
      bronze: COASTAL_DAWN_PALETTE.bronze,
      lapis: COASTAL_DAWN_PALETTE.lapis,
      dawnGlow: COASTAL_DAWN_PALETTE.warmLantern,
      accent: COASTAL_DAWN_PALETTE.cedar,
    },
    spec: SEAWALL_SALT_PANS_PAVILION_SPEC,
  },
  {
    id: "harbor-crane-tower",
    title: "Harbor Crane Tower",
    subtitle: "Battered limestone winch bastion with bronze slewing turret and cantilevered cedar jib boom",
    districtZone: "cargo_quay",
    category: "maritime",
    targetHeightMeters: 34,
    footprintMeters: [18, 22],
    palette: {
      limestone: COASTAL_DAWN_PALETTE.limestone,
      terracotta: COASTAL_DAWN_PALETTE.sandstone,
      bronze: COASTAL_DAWN_PALETTE.bronze,
      lapis: COASTAL_DAWN_PALETTE.lapis,
      dawnGlow: COASTAL_DAWN_PALETTE.dawnOrange,
      accent: COASTAL_DAWN_PALETTE.cedar,
    },
    spec: HARBOR_CRANE_TOWER_SPEC,
  },
  {
    id: "timber-grain-silo-complex",
    title: "Timber Grain Silo Complex",
    subtitle: "Six bronze-hooped sandstone and cedar harbor silos linked by an elevated conveyor gallery",
    districtZone: "granary_wharf",
    category: "trade",
    targetHeightMeters: 38,
    footprintMeters: [30, 22],
    palette: {
      limestone: COASTAL_DAWN_PALETTE.limestone,
      terracotta: COASTAL_DAWN_PALETTE.terracotta,
      bronze: COASTAL_DAWN_PALETTE.bronze,
      lapis: COASTAL_DAWN_PALETTE.lapis,
      dawnGlow: COASTAL_DAWN_PALETTE.warmLantern,
      accent: COASTAL_DAWN_PALETTE.cedar,
    },
    spec: TIMBER_GRAIN_SILO_COMPLEX_SPEC,
  },
  {
    id: "merchants-guild-exchange",
    title: "Merchants' Guild Exchange",
    subtitle: "Colonnaded coastal commodity bourse with glazed lapis mezzanine and ribbed verdigris dome",
    districtZone: "bourse_plaza",
    category: "trade",
    targetHeightMeters: 42,
    footprintMeters: [32, 26],
    palette: {
      limestone: COASTAL_DAWN_PALETTE.limestone,
      terracotta: COASTAL_DAWN_PALETTE.terracotta,
      bronze: COASTAL_DAWN_PALETTE.bronze,
      lapis: COASTAL_DAWN_PALETTE.lapis,
      dawnGlow: COASTAL_DAWN_PALETTE.dawnAmber,
      accent: COASTAL_DAWN_PALETTE.verdigris,
    },
    spec: MERCHANTS_GUILD_EXCHANGE_SPEC,
  },
  {
    id: "tidal-breakwater-beacon",
    title: "Tidal Breakwater Beacon",
    subtitle: "Hexagonal wave-armored outer-mole beacon with lapis tide gauge and Dawn brazier lantern",
    districtZone: "outer_breakwater",
    category: "beacon",
    targetHeightMeters: 36.2,
    footprintMeters: [16, 16],
    palette: {
      limestone: COASTAL_DAWN_PALETTE.limestone,
      terracotta: COASTAL_DAWN_PALETTE.sandstone,
      bronze: COASTAL_DAWN_PALETTE.bronze,
      lapis: COASTAL_DAWN_PALETTE.lapis,
      dawnGlow: COASTAL_DAWN_PALETTE.dawnOrange,
      accent: COASTAL_DAWN_PALETTE.verdigris,
    },
    spec: TIDAL_BREAKWATER_BEACON_SPEC,
  },
  {
    id: "amphitheater-harbor-steps",
    title: "Amphitheater Harbor Steps",
    subtitle: "Semicircular stepped limestone civic amphitheater descending toward the harbor basin",
    districtZone: "waterfront_agora",
    category: "civic",
    targetHeightMeters: 18.6,
    footprintMeters: [36, 24],
    palette: {
      limestone: COASTAL_DAWN_PALETTE.limestone,
      terracotta: COASTAL_DAWN_PALETTE.terracotta,
      bronze: COASTAL_DAWN_PALETTE.bronze,
      lapis: COASTAL_DAWN_PALETTE.lapis,
      dawnGlow: COASTAL_DAWN_PALETTE.warmLantern,
      accent: COASTAL_DAWN_PALETTE.verdigris,
    },
    spec: AMPHITHEATER_HARBOR_STEPS_SPEC,
  },
] as const;

/** Flat `BlueprintSpec[]` export ready for Blueprint Studio shelves and coastal district kits. */
export const COASTAL_PROP_BLUEPRINTS: readonly BlueprintSpec[] = COASTAL_PROP_ENTRIES.map(
  (entry) => entry.spec,
);

/** O(1) lookup map of coastal prop entries keyed by canonical slug ID. */
export const COASTAL_PROPS_BY_ID: Readonly<Record<CoastalPropId, CoastalPropEntry>> = {
  "seawall-salt-pans-pavilion": COASTAL_PROP_ENTRIES[0]!,
  "harbor-crane-tower": COASTAL_PROP_ENTRIES[1]!,
  "timber-grain-silo-complex": COASTAL_PROP_ENTRIES[2]!,
  "merchants-guild-exchange": COASTAL_PROP_ENTRIES[3]!,
  "tidal-breakwater-beacon": COASTAL_PROP_ENTRIES[4]!,
  "amphitheater-harbor-steps": COASTAL_PROP_ENTRIES[5]!,
};

/** Retrieve a canonical coastal district prop `BlueprintSpec` by ID. */
export function getCoastalPropBlueprint(id: CoastalPropId): BlueprintSpec {
  return COASTAL_PROPS_BY_ID[id].spec;
}

/**
 * Compile any coastal district prop through both `compileArchCodeTS` (strict error/warning validation)
 * and `compileBlueprintGeometry` (watertight 5-channel PBR Three.js geometry).
 */
export function compileCoastalProp(idOrSpec: CoastalPropId | BlueprintSpec): CompiledCoastalProp {
  const spec = typeof idOrSpec === "string" ? getCoastalPropBlueprint(idOrSpec) : idOrSpec;
  const archCodeResult = compileArchCodeTS(spec.archCode ?? "");
  const geometry = compileBlueprintGeometry(spec);
  return { spec, archCodeResult, geometry };
}

/** Build a ready-to-display Blueprint Studio `BlueprintRecord` for any coastal district prop. */
export function makeCoastalPropRecord(entry: CoastalPropEntry, index = 0): BlueprintRecord {
  const spec = entry.spec;
  const seat = `Harbor-Works-${index + 1}`;
  const computeSpent = spec.tier >= 5 ? 75 : spec.tier === 4 ? 35 : 20;
  return {
    spec,
    format: "archcode_v1",
    authorSeat: seat,
    authorNickname: entry.category,
    originatorSeatId: seat,
    adoptedBySeats: [],
    adoptionCount: 0,
    resourceDiscountPct: 15,
    designedDay: 1,
    computeSpent,
    licenseFeeCoin: 0,
    licenseFeeCompute: Math.max(4, Math.round(computeSpent * 0.25)),
    licensees: [],
    builtCount: 1,
    craftScore: 88,
    daylightScore: 85,
    throughputMultiplier: spec.tier >= 4 ? 1.42 : 1.18,
    totalHeightMeters: entry.targetHeightMeters,
    blueprintHash: `coastal-prop-${entry.id}`,
    structuralNotes: [entry.subtitle],
  };
}
