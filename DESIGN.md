---
name: Project ERiDU Archival Atlas
version: 2.0
default_theme: parchment
alternate_theme: nocturnal-folio
---

# Open Eridu design guide

Open Eridu is the platform. Project ERiDU is the experience. The city stays in view as people move between rooms. Keep a single canvas mounted, let the daylight and house colours carry the scene, and give the controls the quiet precision of a printed atlas.

## One palette

The runtime source is `viewer/src/prototype/ui/tokens.css`. Every sheet and popover inherits the active theme.

| Token | Archival Parchment | Nocturnal Folio | Use |
| --- | --- | --- | --- |
| `--bg` | #f5efe3 | #121826 | Page |
| `--surface` | #faf6ee | #182033 | Paper, controls and folios |
| `--ink` | #1e1914 | #f3ede6 | Text and line art |
| `--hairline` | rgba(30, 25, 20, 0.14) | rgba(243, 237, 230, 0.14) | 1px rules |
| `--dawn-orange` | #f08a45 | #f08a45 | Sun, progress, active underline and one primary fill |
| `--dawn-ink` | #a34a17 | #ffb46b | Warm emphasis on a contrasting surface (5.17:1 on `--bg` in light) |
| `--lapis` | #24476e | #7ea6cf | Links, focus, selection, listings and data |
| `--vermilion` | #994226 | #d47652 | Kiln Vermilion for Act II and recorded shortages |

Use dark ink (`--primary-foreground`) on the Dawn Orange action (`--primary`) in both themes, and `var(--surface)` on `--accent-warm` (`.ui-btn--warm`, 5.49:1 in light). Reserve the #ffd9a3 to #e0703a gradient for the sun mark. Use lapis or ink for small text where warm ink falls below 4.5 to 1. House pigments follow each agent from the map to its crest. Pair colour with a label or a distinct glyph.

### Layout zone tokens

`viewer/src/prototype/ui/safe-area.ts` publishes the five HUD zone metrics (`--nav-h`, `--dock-h`, `--stage-h`, `--west-w`, `--east-w`; default `--nav-h: 44px`). HUD stylesheets read these tokens exclusively rather than hardcoding pixel offsets so zones yield in layout and never overlap.

## Type and geometry

Use Newsreader for titles and captions, Inter for controls and prose, and IBM Plex Mono with tabular figures for quantities, ranks and dates. Use sentence case. Keep proper names and the locked wordmark intact. Set room labels at 13px, medium weight, and the platform name at 17px. Keep buttons at least 44px tall on touch screens.

Use 1px rules, square table rows, 2–4px control corners and a maximum 6px radius. Separate sections with space and rules. Avoid pills, nested boxes, glowing controls, stacked shadows, pulsing indicators and ornamental gradients. Provide a visible keyboard focus ring and honour reduced motion.

## One city, five rooms

Home leaves at least 60% of the desktop city visible. Its bottom-left sheet is at most 440px wide. The 220px lockup leads to the featured episode and two 44px doors: **Watch Episode 1** (the one filled primary) and **Explore a city** (outline, same width). Research and Studio live in the north bar. Dragging or scrolling the map dismisses the sheet in 240ms without resetting the camera.

Watch introduces the featured run. Explore keeps the lens controls west, the selection folio east and playback south. Research opens the findings chapters on the right, with a dimmed city alongside. Studio indexes the existing creator tools over the current shot. Keep recorded events separate from illustrative motion. Label Day 100 records when the timeline enters Act II.

At 900px and above, the 44px north bar centres four room links with a 2px orange underline. Below 900px, move them into a persistent 56px bottom bar plus the safe area. Limit Home to 56vh. Lens exposes eight lenses and the deeper views in two taps. Allow full-height sheets to scroll as one page.

## The single card exception

The Agent Player Card is the only card pattern. It replaces the citizen inspector header. All other collections use lists, tables or sheets. Never add a separate player-card launcher.

The full 5∶7 card is 344 × 482px in a 368px folio. Show the house crest, name, rank and state, a plan of the district, four comparable measures, the ten goods in production order, signature policies and four actions. Keep Activity, Policies, Messages and Assets immediately below. Rank navigation stops at each end.

In Citizens, use the same design at 220 × 308px, scaled to two columns on phones. Retain the crest, plan, wealth share and three largest holdings. Lift 2px on hover. Enter over 200ms from 8px below, with no tilt or flip. Show exact quantities on demand and draw inventory ticks only from recorded listing and shortage data.

## Materials

Locked architectural direction: **Eridu meets Imperial Rome, as a classical Mediterranean port.** Stepped civic podium terraces (ziggurat plinths), glazed lapis frieze bands (≤ 5% of any façade), and Dawn sunlight over the sea carry classical Roman forms: fluted travertine columns, triangular pediments with dentil cornices, coffered arches, ribbed Pantheon domes, peristyle Great Houses, macellum porticos, and aqueduct arcades. Buildings carry **no floating or spinning ring ornaments**; grounded mechanisms (pennants, windmills, waterwheels, jib cranes, and fountain jets) remain.

All ten seamless WebP PBR texture sets live under `viewer/public/textures/roman/` (`*_albedo.webp` in sRGB + `*_normal.webp` in linear OpenGL `+Y`):

| Role | Hex | Texture pair (`viewer/public/textures/roman/`) | Primary use |
| --- | --- | --- | --- |
| Travertine ashlar | `#E6D9BF` | `travertine_ashlar_albedo.webp`, `travertine_ashlar_normal.webp` | Civic podiums, fluted columns, ashlar walls, harbor quays |
| Stucco / limewash | `#EAD2A8` / warm `#E3BE8E` | `stucco_plaster_albedo.webp`, `stucco_plaster_normal.webp` | Houses, insulae, plastered courtyards |
| Terracotta imbrex/tegula | `#B9573A` → weathered `#A9604A` | `terracotta_tiles_albedo.webp`, `terracotta_tiles_normal.webp` | Pitched roofs (UV `v` runs down-slope so ribs drain correctly) |
| Via basalt flagstone | `#47423D` (curb `#D8CCB4`) | `roman_flagstone_albedo.webp`, `roman_flagstone_normal.webp` | Roads, avenues, plazas, recessed lapis curb inlays |
| Meadow terrain | `#9AA36A` / dry `#B7A874` | `terrain_meadow_albedo.webp`, `terrain_meadow_normal.webp` | Terrain base with two-scale rotation blend and distant normal fade |
| Farmland loam | `#8C6A48` | `farmland_loam_albedo.webp`, `farmland_loam_normal.webp` | Agricultural field parcels and tilled earth |
| Coastal rock | `#B9AE98` | `coastal_rock_albedo.webp`, `coastal_rock_normal.webp` | Outcrops, breakwater moles, cliffs, foundations |
| Mediterranean foliage | olive `#7E8B5A`, cypress `#3F5236`, pine `#56683F` | `mediterranean_foliage_albedo.webp`, `mediterranean_foliage_normal.webp` | Volumetric stone pine, cypress, and olive crowns |
| Roman timber | `#6B4E35` | `roman_timber_albedo.webp`, `roman_timber_normal.webp` | Roof rafters, harbor cranes, docks, timber framing |
| Eridu lapis frieze | `#24476E` / glaze `#2E4C8A` | `eridu_lapis_frieze_albedo.webp`, `eridu_lapis_frieze_normal.webp` | Signature frieze bands, podium courses, recessed road curbs |

Flat accent tints (no separate texture map):

| Role | Hex | Use |
| --- | --- | --- |
| Pompeian red (≤ 3%) | `#9C3A2B` | Door panels, interior frieze accents |
| Burnished bronze | `#9A7838` | Dome ribs, finials, civic statuary, fittings |
| Verdigris bronze | `#5D7E6C` | Monumental ribbed domes and weathered roof crests |

### Material rules

- **No extra material slots:** Upgrade existing procedural `CanvasTexture` slots in place via `ImageBitmapLoader` during post-reveal idle (`colorSpace`, `RepeatWrapping`, mipmaps, and anisotropy preserved) so boot shader compilation stays flat.
- **Scale and normal restraint:** Tile meadow at ~6 m per tile with `normalScale` `0.18–0.25`, fading to `0` beyond 150 m. Orient terracotta roof UVs down-slope along `v`.
- **Single-CTA discipline:** Keep Dawn Orange (`#f08a45`) reserved for **one** filled primary CTA per screen, progress indicators, and active room underlines. Secondary controls, `D100` era threshold chips, and active toggle states use crisp outlines (`#24476E` Lapis or `--dawn-ink`) with dark ink or high-contrast text.
- **Goods are painted; controls are line art:** Controls, states, lenses, and screens share a unified `1.5px` stroke grammar (`fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round"`). Goods use the painted gouache set (`public/icons/resources/{good}.webp`, rendered by `GoodIcon` at `>= 24px` with the good's name); monochrome line glyphs (`GoodGlyph`) remain strictly for map ink.
- **Monospace restraint:** Reserve `IBM Plex Mono` strictly for numbers, IDs, coordinates, dates, and counts—keep prose words (`agents`, `of`, labels) in `Inter`.
