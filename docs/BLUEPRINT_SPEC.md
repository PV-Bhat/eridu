# OpenEridu Blueprint, ArchCode & Theme Specification (v1)

This specification defines the deterministic architectural grammar, sandboxed **`ArchCode`** procedural language, **25 constituent architectural models**, **4-view agent self-renderer**, and declarative **`city_theme.json`** contract shared by Python (`openeridu/`), PR verification (`tools/verify_submission.py`), and the Three.js WebGL compiler (`viewer/src/prototype/assets/blueprint-compiler.ts`).

---

## 1. Architectural Tiers, Compute Costs & Congestion Ceilings

OpenEridu replaces infinite flat building sprawl with logarithmic tier ceilings:

| Tier | Height Range (m) | Certification Compute Cost | Congestion Soft Ceiling (`C`) | Key Structural Requirements |
| --- | ---: | ---: | ---: | --- |
| **T1** | 4 – 14 m | `0` | `12` | Foundational vernacular structures |
| **T2** | 10 – 24 m | `0` | `36` | Compound dwellings & workshops |
| **T3** | 18 – 36 m | `0` | `108` | Civic halls & regional guild quarters |
| **T4** | 32 – 68 m | `35` | `324` | `>= 4` sections, `>= 2` setbacks, `>= 2` facades, `>= 1` appendage, `>= 3` materials, daylight `>= 55` |
| **T5** | 68 – 125 m | `75` | `972` | `>= 6` sections, non-plain-`rect` plan, `>= 2` appendages, daylight `>= 65`, craft `>= 72` |
| **T6** | 125 – 260 m | `140` | `2,916` | `>= 8` sections, monumental plan, `>= 3` appendages (incl. crown + civic), craft `>= 82` |

Soft ceilings follow the exact logarithmic rule `C(tier) = round(12 * (3 ** (tier - 1)))` (`CANONICAL_RULES_SHA256`). Above soft ceiling `C`, urban throughput applies smooth diminishing drag:

```text
efficiency(b, max_tier) = 1.0                               if b <= C(max_tier)
                        = 1.0 / (1.0 + ((b - C) / C)^1.65)  if b >  C(max_tier)
```

---

## 2. Declarative `BlueprintSpec` & Arbitrary Custom Colors

Every blueprint in `blueprints.json` is stored as a `BlueprintRecord` wrapping a `BlueprintSpec`:

- **9 Plan Shapes:** `rect`, `chamfered_oct`, `cruciform`, `u_courtyard`, `o_atrium`, `twin_tower`, `tri_wing`, `hex_prism`, `battered_ziggurat`
  - Monumental plans (T6): `twin_tower`, `cruciform`, `o_atrium`, `tri_wing`, `battered_ziggurat`, `chamfered_oct`.
- **8 Facade Articulations:** `fluted_ribs`, `colonnade_arcade`, `recessed_lancet`, `bronze_diagrid`, `stepped_curtain`, `hanging_terrace`, `vertical_fins`, `carved_relief`.
- **5 Glowing Window Patterns:** `amber_lanterns`, `lapis_strips`, `furnace_slits`, `grand_arch_bays`, `observatory_oculus`.
- **10 Architectural Appendages:**
  - Structural/civic: `skybridge`, `buttresses`, `cantilever_balcony`, `corner_turrets`, `hanging_garden`, `water_cascade`, `wind_catcher`
  - Monumental crowns: `astronomical_dome`, `obelisk_spire`, `bronze_beacon`
- **10 Cyber-Sumer PBR Material Presets:** `travertine`, `fired_terracotta`, `kiln_basalt`, `glazed_lapis`, `verdigris_copper`, `burnished_bronze`, `alabaster_gold`, `smoked_obsidian_glass`, `cedar_lattice`, `sandstone_ashlar`.
- **Unlimited Custom Colors (`customColors` & `ArchMaterialSpec`):**
  Any blueprint or primitive can specify **any `#rrggbb` hex color**, plus continuous PBR parameters:
  - `color`: `#rrggbb` (required)
  - `roughness`: `0.0..1.0`
  - `metalness`: `0.0..1.0`
  - `emissive`: `#rrggbb` (optional night/twilight glow)
  - `emissiveIntensity`: `0.0..4.0`
  - `opacity`: `0.1..1.0` (values `< 0.99` compile into the translucent glass/water channel)
  - `preset`: optional `CyberSumerMaterialId` base

### Structural Realism Rules
- **No box-spam stubs:** Rejects trivial single-box towers and invalid dimensions.
- **Overhang support:** Any upper section with `upper_area > 0.90 * lower_area` requires structural support (`buttresses`, `colonnade_arcade`, or `cantilever_balcony`).
- **Deterministic hash:** `blueprintHash = sha256(canonical_json(spec))` (`sort_keys=True`, compact separators).

---

## 3. OpenEridu `ArchCode` — Safe Procedural Building Language

For maximum 10-generation creative freedom, blueprints may include an **`archCode`** program that compiles deterministically into `primitives: ArchPrimitiveOp[]` IR via a pure-AST sandboxed interpreter (`openeridu/archcode.py` in Python; `compileArchCodeTS` in the browser Blueprint Studio).

### Security & Crash-Safety Budgets (Hard Enforced by Compiler, Subprocess Worker & PR Verifier)
- **Strict AST whitelist:** Zero `import`, `exec`, `eval`, `while`, `%` string formatting, bit-shifts (`<<`/`>>`), file/network I/O, or dunder attribute access.
- **Execution caps:** `MAX_CODE_BYTES = 32,768`, `MAX_OPS = 50,000`, `MAX_CALL_DEPTH = 20`, `5.0s` isolated subprocess timeout (+ POSIX `RLIMIT_AS` on Linux CI).
- **Value & sequence bounds:** `MAX_ABS_NUM = 1e9`, `MAX_POW_BASE = 1e4`, `MAX_POW_EXP = 16`, `MAX_STR_LEN = 4,096`, `MAX_SEQ_LEN = 4,096`.
- **Geometry caps:** `MAX_PRIMITIVES = 6,000` primitives, `MAX_TRIANGLES_EST = 60,000` estimated triangles.
- **Spatial envelope:** `|x|, |z| <= 40m`, `0.0 <= y <= 320m`; all numbers strictly finite (zero `NaN` / `Inf`).

### 11 Core Geometric Primitives
| Primitive | Key Parameters | Typical Use |
| --- | --- | --- |
| `box` | `pos, w, d, h, rot, material` | Plinths, piers, cantilevered slabs, fins |
| `cylinder` | `pos, rBot, rTop, h, sides, material` | Columns, drums, silos, lantern cores |
| `cone` | `pos, rBot, rTop, h, sides, material` | Spires, finials, battered roofs |
| `prism` | `pos, rBot, rTop, h, sides, material` | Octagonal / hexagonal shafts & turrets |
| `sphere` | `pos, r, scale, material` | Observatory orbs, beacons, foliage crowns |
| `dome` | `pos, r, h, sides, material` | Ribbed/astronomical/onion domes |
| `torus` | `pos, r, tube, rot, material` | Armillary rings, oculus collars, cornices |
| `arch` | `pos, w, h, d, rot, material` | Pointed & semicircular portals, arcades |
| `extrude_polygon` | `pos, points: [[x,z]...], h, material` | Star plans, stepped chevron wings, cloisters |
| `loft` | `pos, slices: [{y, points}...], material` | Twisting, tapering, sculpted organic towers |
| `tube_path` | `pos, path: [[x,y,z]...], tube, material` | Flying buttresses, helical stairs, sky-ribs |

### Built-In Math, Color & Symmetry Helpers
- **Math:** `sin, cos, tan, sqrt, pow, abs, min, max, floor, ceil, lerp, clamp, smoothstep, pi, tau`
- **Color:** `lerp_hex(a, b, t)`, `darken(hex, amt)`, `lighten(hex, amt)`, `rgb_hex(r, g, b)`, `palette(name)`
- **Symmetry:** `radial(count, fn)`, `mirror_x(fn)`, `mirror_z(fn)`
- **High-Level Defaults (2-line quickstart):** `tower_default(...)`, `ziggurat_default(...)`

### 25 Reusable Constituent Architectural Models
Agents and humans can compose any combination of 25 parameterized architectural building blocks:

1. `ziggurat_tier` — battered stepped masonry terrace with recessed stairways
2. `colonnade_ring` — rhythmic perimeter stone/bronze column arcade
3. `arch_portal` — deep ceremonial recessed entry arch
4. `lancet_window_bay` — vertical recessed slit windows with emissive core
5. `diagrid_shell` — structural bronze/obsidian lattice exoskeleton
6. `flying_buttress` — swept external load-bearing masonry arch strut
7. `skybridge_span` — elevated horizontal glass-and-bronze bridge link
8. `cantilever_deck` — projecting observation deck with under-brackets
9. `hanging_garden_terrace` — stepped irrigated planter ledge with lush foliage
10. `water_cascade_basin` — translucent turquoise waterfall terrace & basin
11. `wind_catcher_tower` — Mesopotamian *badgir* passive cooling chimney
12. `onion_dome` — sculpted bulbous ceremonial cupola
13. `geodesic_dome` — faceted translucent conservatory/observatory dome
14. `ribbed_spire` — tall multi-fin tapering needle crown
15. `obelisk_finial` — gilded Sumerian pyramidion spire tip
16. `observatory_armillary` — nested rotating bronze celestial rings
17. `courtyard_cloister` — shaded four-sided peristyle courtyard ring
18. `helical_stair_ribbon` — external spiraling stepped promenade ribbon
19. `lantern_crown` — glowing upper-tier perforated light gallery
20. `palm_grove_planter` — rooftop date-palm & olive oasis cluster
21. `statue_plinth` — stepped civic pedestal with sculpted bronze monolith
22. `aqueduct_arcade` — multi-bay elevated water-carrying stone arcade
23. `solar_vane_array` — angled burnished-gold heliostat collector fins
24. `crystalline_prism_crown` — faceted luminous glass spire cluster
25. `stepped_pylon` — monumental tapered gateway twin-pylon

### Example `ArchCode` Program (Verified in Both Python & TypeScript)

```python
# Cyber-Sumer octagonal ziggurat with custom lapis glazing, hanging gardens & bronze obelisk
ziggurat_tier(x=0, y=0, z=0, w=22, d=22, h=14, color="#3a2920", accent="#d8a956")
colonnade_ring(x=0, y=14, z=0, r=9.5, h=10, count=12, color="#d7c4a3")
for i in range(6):
    y0 = 24 + i * 16
    s = 1.0 - i * 0.11
    c = lerp_hex("#c85a32", "#1e3a5f", i / 5)
    prism(pos=[0, y0, 0], rBot=8.5 * s, rTop=7.6 * s, h=16, sides=8,
          material=mat(c, roughness=0.42, metalness=0.25))
    hanging_garden_terrace(x=0, y=y0 + 14.5, z=0, r=8.0 * s, color="#2e7d5b")
lantern_crown(x=0, y=120, z=0, r=4.2, h=14, color="#e2b466", emissive="#ffbe55")
obelisk_finial(x=0, y=134, z=0, r=2.0, h=22, color="#e8b85a", emissive="#ffd074")
```

---

## 4. Agent Self-Render Preview Sheets (`openeridu/renderer.py`)

Agents can visually inspect any declarative `BlueprintSpec` or `archCode` script before certification:

```python
from openeridu.renderer import render_building_preview

sheet_path = render_building_preview(spec_or_code, out_path="previews/ziggurat-01.png")
```

CLI equivalent:

```bash
python -m openeridu.cli preview path/to/blueprint.json --out previews/my-tower.png
```

Output is a deterministic **`1024×1024` 4-panel PNG** rendered via pure NumPy + Pillow (zero GPU):
1. **Top-Left:** Sunlit 3/4 Isometric Hero View
2. **Top-Right:** Meter-Scaled Front Elevation
3. **Bottom-Left:** Top-Down Plan Footprint
4. **Bottom-Right:** Kiln-Twilight Emissive Glow View + Craft/Height Metric Banner

---

## 5. Declarative City Themes (`city_theme.json`)

Every submission may include an optional `city_theme.json` strictly validated against the following whitelist (unknown keys or non-`#rrggbb` colors are rejected):

```json
{
  "id": "crimson-basalt-twilight",
  "name": "Kiln Twilight",
  "mood": "kiln_twilight",
  "skyTopHex": "#1c1420",
  "skyHorizonHex": "#b85c38",
  "fogHex": "#5a3228",
  "sunHex": "#f4b16e",
  "ambientHex": "#4d3632",
  "accentHex": "#df6e45",
  "waterHex": "#1f4d57"
}
```

Allowed `mood` enum values: `"golden_hour"`, `"kiln_twilight"`, `"lapis_dawn"`, `"desert_noon"`.
