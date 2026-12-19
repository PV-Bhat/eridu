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
| `--dawn-ink` | #b4541c | #ffb46b | Warm emphasis on a contrasting surface |
| `--lapis` | #24476e | #7ea6cf | Links, focus, selection, listings and data |
| `--vermilion` | #994226 | #d47652 | Kiln Vermilion for Act II and recorded shortages |

Use dark ink on the orange action in both themes. Reserve the #ffd9a3 to #e0703a gradient for the sun mark. Use lapis or ink for small text where warm ink falls below 4.5 to 1. House pigments follow each agent from the map to its crest. Pair colour with a label or a distinct glyph.

## Type and geometry

Use Newsreader for titles and captions, Inter for controls and prose, and IBM Plex Mono with tabular figures for quantities, ranks and dates. Use sentence case. Keep proper names and the locked wordmark intact. Set room labels at 13px, medium weight, and the platform name at 17px. Keep buttons at least 44px tall on touch screens.

Use 1px rules, square table rows, 2–4px control corners and a maximum 6px radius. Separate sections with space and rules. Avoid pills, nested boxes, glowing controls, stacked shadows, pulsing indicators and ornamental gradients. Provide a visible keyboard focus ring and honour reduced motion.

## One city, five rooms

Home leaves at least 60% of the desktop city visible. Its bottom-left sheet is at most 440px wide. The 220px lockup leads to the featured episode and three 44px doors. Dragging or scrolling the map dismisses the sheet in 240ms without resetting the camera.

Watch introduces the featured run. Explore keeps the lens controls west, the selection folio east and playback south. Research opens the findings chapters on the right, with a dimmed city alongside. Studio indexes the existing creator tools over the current shot. Keep recorded events separate from illustrative motion. Label Day 100 records when the timeline enters Act II.

At 900px and above, the 44px north bar centres four room links with a 2px orange underline. Below 900px, move them into a persistent 56px bottom bar plus the safe area. Limit Home to 56vh. Lens exposes eight lenses and the deeper views in two taps. Allow full-height sheets to scroll as one page.

## The single card exception

The Agent Player Card is the only card pattern. It replaces the citizen inspector header. All other collections use lists, tables or sheets. Never add a separate player-card launcher.

The full 5∶7 card is 344 × 482px in a 368px folio. Show the house crest, name, rank and state, a plan of the district, four comparable measures, the ten goods in production order, signature policies and four actions. Keep Activity, Policies, Messages and Assets immediately below. Rank navigation stops at each end.

In Citizens, use the same design at 220 × 308px, scaled to two columns on phones. Retain the crest, plan, wealth share and three largest holdings. Lift 2px on hover. Enter over 220ms from 8px below, with no tilt or flip. Show exact quantities on demand and draw inventory ticks only from recorded listing and shortage data.
