# Open Eridu — Creative Direction and Sprint 8 Master Execution Plan

Creative Director: Claude Fable 5.2 · For: Claude Opus 5.5 (Assistant Creative Lead) and four Gemini engineering tracks · 20 December 2026

## Context

The 3D city passed its visual overhaul. The interface around it has not: the 168-screenshot review and the code audit show a product that tells four different stories about one cart, shows three different "levels" for one Citadel, defines "asleep" three different ways, and paints four unsanctioned dark surfaces over a parchment design system that already exists.

The owner's verdict is the brief: *"citizens view is great actually! why are there TWO different views??"* This plan answers that question for every screen. It names what Citizens gets right, turns that into six laws, and then deletes or merges everything that breaks them.

Three findings from verification shape the whole plan:

1. **The design system is already written and already right.** `DESIGN.md` and `viewer/src/prototype/ui/tokens.css` define the parchment and Nocturnal Folio palettes, the type trio, the 2–6px radius scale, and the fixed zones (lens controls west, selection folio east, playback south). The defects are disobedience, not absence. This sprint enforces the guide and amends it in four places (§I, "Amendments").
2. **Light-mode Economy fails contrast for one reason.** Its secondary text is the correct token (`--muted-foreground` → `#5f5952`, 6.0:1 on parchment) on a hardcoded espresso panel. Tokenised text on an untokenised surface. Every contrast failure in the audit is this same bug or a one-token fix.
3. **`index.tsx` is at 14,494 lines, six under the cap.** No track may add to it. The sprint opens with an extraction pass that takes it to roughly 12,000 and then freezes it to one owner.

Corrections to the brief, verified in code (the plan uses the corrected facts):

| Brief said | Code says |
|---|---|
| Citizens grid and Agent Civilization are two copies of one view | Citizens is `cards/roster-gallery.tsx` (65 lines) over `PlayerCard`. The hub's own citizen roster is reachable only through the inspector's "Full folio" button or `?legacyHub=1`. The duplicate is the hub's roster and profile pages, not the grid |
| 9 `MannequinAvatarSvg` sites across four files | All 9 render sites are in `civilization-hub.tsx` (6) and `network-canvas.tsx` (3). `index.tsx:163, 304-306` is a dead lazy import. `blueprint-studio.tsx:19` imports only `buildAgentIdentityMap` |
| "All agents 235" is a misleading agent count | It is `frame.messages.length`, a message count with the wrong label (`ui/east-scope.tsx:132-133`) |
| A cart opens one dispatch panel with four stories | It opens two panels in sequence: a centred `LivingQuotePopover`, then the east `CartInspectorCard` once that closes. The popover's prose is a random line from a fixed pool, and its destination is guessed from the good (`inferTripRoles`, `motion.ts:1116`), not read from the trip |
| `View Score ->` is the walker action | It exists for one caravan voice line (`walker-dialogue.ts:700`); the review did not hit it. It goes either way |
| Citadel is "Level 3 of 10" with a 1–12 selector | The real cap is 12 (`MAX_BUILDING_LEVEL`, `types.ts:233`); "of 10" is hardcoded text. "Apex L12 Reached" comes from a different, score-boosted tier that drives the 3D model (`architecture.ts:8367-8385`) |
| The wonder ladder is one definition | It is defined three times, and the Arch, Temple and Theatre have 3D gates that differ from their score thresholds |
| Economy fails in Light because it lacks a light style | Its parchment style exists but lives in `findings-modal.css:1844-1880`, which loads only after Findings has been opened |
| `live-3d-portrait.ts` is trivially extendable to wonders | It renders walkers, vehicles and ships at 224px. Buildings, monuments and goods need new subject builders. `buildRomanResourceProp` has no production caller yet |
| Moment cards show an empty live shot | They are typographic SVG and never capture a frame. A capture path exists (`scene.ts:6750`) and only Photo mode uses it |
| The boot loader is fake | It runs on real weighted pipeline events (`src/arrival.ts`). The fake stepped timer is in the Watch room (`home-door.tsx:146-158`) |
| A 14,500-line guard, a lint script and UI audit gates exist | None do. The "Fable 6.2 gates" are 3D mesh checks. Phase 0 adds the UI gates |
| New resource icons need wiring into a few views | Nothing references `public/icons/resources/` yet, and there are five competing goods lists and colour maps to collapse first |

---

## Part I — The Open Eridu design manifesto

### Why Citizens works

Look at `L14-citizens.jpg` and count what is absent. No panel inside a panel. No shadow. No colour that isn't a house. No number without a neighbour to compare it to. No sentence at all.

What remains is a printed plate: a seal and a serif name say *who*, the district plan says *where* using the real footprint, one aligned bar says *how large*, three holdings say *what*, and one written word says *awake or not*. Every card puts the same fact in the same place, so twenty governors compare in one scan. It is the only screen in the product where the interface is entirely evidence.

Its two flaws are small and instructive: the rank line `1 · of · 20` is justified into three scattered fragments, and the three holdings are unlabelled monochrome glyphs. Both get fixed in §III-B, and both fixes apply everywhere else.

### The six laws

**Law 1 — One sheet, one night.**
The page is `--bg`. A plate is `--surface` with one `--border` hairline. Depth stops there: nothing bordered sits inside something bordered. Groups separate by rule and space. Shadows (`--shadow-sheet`, `--shadow-popover`) belong only to plates floating over the 3D city. Corners come from the radius scale and never exceed 6px.
There is exactly one dark theme. `#211914` (Economy), `#241b15` (Blueprint Studio), `#17192c` (Watch) and the boot screen's theme-blind `#121826` are four private nights; all go. No colour literal may appear in component CSS or TSX outside `ui/tokens.css`. The exemptions are data-driven house colours (`--house`), 3D materials, and the Moment Card artboard, which is an export with its own chosen paper.

**Law 2 — One identity, one name, one unit.**
A governor is seal + house colour + serif name on every surface. `Agent-17` is a detail, shown on demand. A place has one canonical name (Citadel, never also Castle). A number carries its label and unit and comes from one selector, so two screens cannot disagree. A kind of thing has one inspector, in the east zone, whatever was clicked to reach it. If a datum is already on screen, it is not shown again.

**Law 3 — The record speaks first.**
Every factual line about a trade, a level or a milestone renders from one replay record, and the same record produces the same words everywhere. Colour commentary sits beneath it as a quotation and may not name a good, quantity or place the record does not contain. Illustrative motion is labelled illustrative. A preview is announced by a banner and never rewrites recorded history. What the archive does not hold reads "not recorded".

**Law 4 — Three voices, sentence case, AA.**
Newsreader for names and titles. Inter for labels and prose. IBM Plex Mono for numerals only, tabular. Sentence case throughout: no uppercase eyebrow labels, no letter-spaced captions (`CARAVAN DISPATCH`, `PROGRESSION`, `ECONOMY & STATISTICS`, `DAY` all go). Text is at least 12px; numerals and axis ticks at least 11px. Every rendered text pair meets 4.5:1, including inactive tabs, captions and chart axes, measured on the final composite in both themes.

**Law 5 — Pictures for nouns, colour for meaning.**
Goods are the painted gouache icon plus the good's name, at 24px or larger. People are seals. Monuments, vehicles and the selected citizen are live 3D renders. Controls and states are 1.5px line glyphs. Nothing is identified by a bare coloured dot or an unlabelled glyph.
Colour has assigned jobs: a house pigment means that house and nothing else; dawn orange is the one filled primary action on a surface and the marker for "now"; lapis is selection, focus and links; `--c-talk`, `--c-goods`, `--c-fired`, `--c-signal`, `--c-rest` keep their single meanings. A state is always a written word with its glyph and colour.

**Law 6 — One owner per edge, one action per surface.**
North is identity and rooms. West is lenses and the governor roster. East is the one inspector. South is the timeline and its drawer. Nothing floats in the centre except a confirmation. Zones never overlap: a zone that opens makes its neighbours yield in layout, not in z-order. Every menu is clamped to the viewport after layout. Every surface fits 1366×768 with its title, close control and primary action visible, and has one filled primary action.

### Amendments to `DESIGN.md` (Opus applies in Phase 0)

1. **Goods are painted.** The "unified line icons" rule keeps controls, states, lenses and screens. Goods switch to the gouache set.
2. **Home has two doors, not three.** Watch Episode 1 and Explore a city.
3. **`--dawn-ink` (light) darkens from `#b4541c` to `#a34a17`.** That moves it from 4.34:1 to 5.17:1 on `--bg` and fixes `D100`, `--primary-text` and `--accent-warm-text` at once. `.ui-btn--warm` switches its label to `var(--surface)` (5.49:1); it is 3.51:1 today.
4. **New layout tokens** `--nav-h: 44px`, `--dock-h`, `--west-w`, `--east-w` become the only way a HUD element learns where another one is.

Nocturnal Folio stays lapis-night (`#121826` / `#182033`). The problem was never that dark mode is navy; it was navy appearing in Light mode and three other darks competing with it. Once Law 1 holds, changing the night is a four-line edit to one file, and that decision can be taken after the sprint with real screenshots.

---

## Part II — The great consolidation

### The one mental model: city, inspector, folio

Open Eridu has three things and only three.

- **The city** is the map with one lens over it. It owns the centre.
- **The inspector** is the east sheet. It describes the one thing you clicked: a governor, a shipment, a building. One component frame, one position, one close button.
- **The folio** is the book of the city: seven full-sheet pages in the Citizens style, behind one tab bar. Citizens · Board · Messages · Policy web · Trade web · Economy · Achievements.

Everything on screen today is one of these three or it is deleted. The Lens menu's "More views", the Agent Civilization shell, the Economy modal, the centre-screen Dispatch dialog and the west-side Citadel provenance panel are all second copies of one of the three.

State collapses the same way. `seatDirectoryOpen` (`index.tsx:8149`), `hubSection` (`:8143`) and the Economy modal flag become one value: `folioPage: null | "citizens" | "board" | "messages" | "policies" | "trade" | "economy" | "achievements"`.

### II-A. Citizens and social views

**Keep.** `cards/roster-gallery.tsx` and `PlayerCard` as they are. `cardsFor(frame, act2)` in `cards/card-model.ts:87-103` becomes the only source of rank, share and state for every governor surface.

**Merge.**

| Today | Becomes |
|---|---|
| `RosterGallery` behind `seatDirectoryOpen`; hub behind `hubSection`; tab bar vanishes when you go from Board to Citizens | One `FolioFrame` with a persistent tab bar. Citizens is page one |
| Hub header "Agent Civilization · 20 citizens · Day 100/100 · 511 policies · 11.1M", its own theme toggle, "Back to 3D ×" | Page title in serif, tabs, "Close". The stat line repeats the HUD and goes (Law 2) |
| Inspector → "Full folio" → hub roster rail + `AdminPlayerCard` with its own Overview / Activity / Policies / Messages / Assets tabs (`civilization-hub.tsx:459, 962-988, 1889`) | The east inspector is the only profile. It gains an expand control (368px docked, up to 760px expanded, same tabs, same component). "Full folio" is removed |
| Three state rules: `card-model.ts:95-96` (Automated = fired today), hub `agentStatusKind` `:122-126` (Code = has policies), `frame.asleepCount` (everyone not awake) | The `card-model` rule everywhere: Awake, Automated, Asleep, and "Rules running" in Act II. Economy's "5/20 asleep" becomes "15 awake · 5 automated · 0 asleep" from the same selector |
| "16 of 28 policies executed" (distinct policies) vs "19 fired" (total runs) vs "28 (19)" | One formatter that names both units: "16 of 28 policies ran · 19 runs" |
| "All agents 235" (`ui/east-scope.tsx:132-133`) | "All messages 235" |
| `{n} citizens` unpluralised (`civilization-hub.tsx:1834`, `run-selector-modal.tsx:1461`); "citizens" and "agents" used for the same people | One `plural()` helper. Wherever a number counts them, the noun is "agents", as the north bar and the Atlas list already say. "Citizens" stays as the page name and "Governors" heads the roster rail |

**Delete.**

- `avatar-mannequin.tsx`, all 2,028 lines. The 9 render sites (`civilization-hub.tsx:698, 1240, 1304, 1358, 1411, 2120`; `network-canvas.tsx:1288, 1299, 1913`) become `<GovernorSeal>`. `buildAgentIdentityMap` already exists in `agent-palette.ts:170`; `agentSeatNumber` moves there. The dead lazy import at `index.tsx:163, 304-306` goes.
- The hub's Citizens tab, roster rail, `AdminPlayerCard`, `agentStatusKind`, and the `?legacyHub=1` path (`index.tsx:8169-8172, 13323`).
- `ui/seat-directory.tsx` and its CSS (501 lines), imported only by `safe-area.test.ts`.
- Four of the five goods lists: `ERIDU_GOODS_ORDER` (`index.tsx:2531`, nine goods, no coin), `ERIDU_GOODS` (`policy-dag-model.ts:217`), and the PNG `GoodIcon` and `GOOD_COLOR` in `src/icons.tsx`. `GOOD_ORDER` and `GOOD_LABELS` in `assets/icons/goods-icons.tsx` remain; `COMMODITY_HEX` in `types.ts:781` remains as the only goods colour map, for charts and 3D.
- The unused `lensCounts` prop (`ui/expanding-dock.tsx:32`), which passes `asleepCount` under the key `awake`.

**Portraits.** Seals in every list, feed and graph. The live 3D figure appears in one place, the inspector header of the selected governor. That keeps one identity system and reserves the expensive render for the moment of attention.

### II-B. Shipment, walker and convoy inspection

**The model.** A click on anything that moves opens the east inspector, immediately, with one record. There is no centre dialog and no second panel. The inspector reads a single view-model, `shipmentRecord(trip, frame)`, and every word on it comes from that object.

**Why it contradicts itself today.**

| Line on screen | Actual source | Fix |
|---|---|---|
| Prose "wine, furniture, ingots to the Grand Port" | `pick(LINES.veh_caravan, seed)`, a random canned line (`walker-dialogue.ts:504-505, 920`) | Quotes come only from templates filled by the record. Every pool line that names a good, quantity, place or monument is parametrised or deleted |
| Subtitle "Indigo · bread to Granary" | `entity.targetRole`, guessed from the good by `inferTripRoles` | The UI never reads `targetRole`. It reads `trip.toKind` / `trip.toSeat`. The guess keeps steering the illustrative 3D route only |
| Heading "Indigo → Citadel, 464 bread, manual" | `CartTrip` (`types.ts:700-721`), the real record | This becomes the whole inspector |
| Leg "Agent-8 → Castle" | Raw seat id and the sim's word for the Citadel | `partyName()` returns governor nicknames and canonical place names |
| "L9 Lapis Guild Rail-Coach" on a red horse cart | `CART_LEVEL_MILESTONES` steampunk names and a private level formula (`index.tsx:6658`) | The vehicle line shows `convoyLabelForLevel(resolveCartLevel(...))`, the same label and level the street model uses |

**Delete.**

- `ui/living-quote-popover.tsx` as a centred dialog, with its CSS at `prototype.css:6878+`. Its `PortraitMat` moves into the inspector.
- `CartEvolutionTrack` (`index.tsx:6534-6613`): ten tier buttons, lore and "Next cart tier". Tier preview belongs to City Craft.
- `ACTION_LABELS.score` and "View Score →" (`walker-dialogue.ts:700`).
- The duplicate vehicle-name ladder at `scene.ts:3445`.
- The separate floating corridor card. Its two links survive as inspector actions.

**Seam fixes (Phase 0).**

- `scene.ts:3441-3462` calls both `onSelectLiving` and `onSelectCart`; it becomes one `onSelectShipment(tripId, entity)`. The `cartEntity` gains its `tripId`, which it never had.
- `CartTrip` gains a `day` field, set where the id is built (`run-adapter.ts:1718`), instead of being parsed back out of the id.
- `.obs-inspector` gets its top offset in base CSS. Today the fix lives only in the lazily loaded `civilization-hub.css:2831-2835`, which is why the header hides under the nav until the hub has been opened once.

Trips are merged per day on `from|to|good|mode` (`run-adapter.ts:1706-1731`), so a "shipment" can be several transfers. The inspector says so: "464 bread · 3 transfers".

### II-C. Citadel and monument progression

**Four ladders, four names, and the word "level" used once.**

| Name | What it is | Source | Range |
|---|---|---|---|
| **Citadel level** | The recorded level of the Citadel | `frame.castle.level` via `resolveRecordedCastleLevel` | 0–12 |
| **City tier** | How grand the city is drawn, set by score | `scoreCitadelVisualTier` / `effCityTier` | 1–12 |
| **Wonders** | Eight score milestones | One `WONDERS` table on `frame.score` | 1K … 10B |
| **Harbor stage** | Growth of the port from cargo landed | `HARBOR_TRADE_STAGE_THRESHOLDS`, `riverfront.ts:1099` | 0–6 |

Built projects are not a ladder. They are **civic works**: "16 built · 7 types", from `frame.castle.monumentsBuilt`.

**Merge.**

- The Citadel opens one east inspector. The west `MonumentProvenancePopover` becomes its Contributions section.
- `ORDER_OF_MAGNITUDE_WONDERS` (`ui/monument-provenance.tsx:92`), `highestUnlockedWonder` (`walker-dialogue.ts:758`) and `WONDER_MILESTONES` (`ui/proclamation-scrolls.tsx:27`) become one `ui/achievements/milestones.ts`.
- All achievement surfaces (inspector summary, HUD, Scrolls, gallery) read `milestones.ts`.

**Delete.**

- Hardcoded "of 10", "L10 Cap", "Apex Level 10", "L1–L10", "Apex L10", "1 to 10", "Launch Maxed L10" (`index.tsx:6444, 6854, 6856, 7011, 7038, 13523, 13535, 13543, 13570, 13596`). Every cap reads `MAX_BUILDING_LEVEL`.
- The level `<select>`, "Preview L4" and the "Next unlock / Apex L12 Reached" block from the building inspector (`index.tsx:6997-7038`). City Craft is the one place that previews tiers.
- The preview toast, which falls back to "Timber Handcart" at tiers 11 and 12 (`index.tsx:11006, 13496`).

**Preview.** `levelPreviewOverride` changes the 3D city and nothing else. `resolveRecordedCastleLevel` stops honouring it (`monument-provenance.tsx:41`), so nameplates, provenance and inspectors always show the record. A persistent banner under the north bar carries the truth: "Previewing city tier 4 · the record is tier 12 — Return to the record". It survives panel closes and Study day and clears only by its button or Escape.

**Achievements gallery.** Specified in §III-D. It answers "what did this civilization achieve, and what remains" with three bands: Wonders, Harbor, Civic works.

### II-D. HUD spatial ownership

| Defect | Cause | Rule that fixes it |
|---|---|---|
| Production chart covers the inspector | `.etd-stage` is absolutely positioned above the dock footer, so `--dock-h` never includes it; `--etd-dock-right` is never set (`timeline-deck.css:19, 858-880`) | The chart is the south drawer. It publishes `--stage-h` and yields its right edge to `--east-w`. East outranks the drawer; the drawer outranks the west rail |
| Shipment header under the nav | `top: 12px` in base CSS; fallbacks of 52, 58, 62 and 68px scattered around | One `--nav-h`. Every east sheet starts at `calc(var(--nav-h) + 12px)` with a sticky header |
| Camera menu clips at 1366 with Agents open | `.etd-tour-pop` is left-anchored at 276px on the last toolbar item (`timeline-deck.css:323-349`) | Anchor to the trigger's right edge, cap height to the space between nav and dock, scroll inside |
| Lens menu mixes 8 lenses and 10 destinations | "More views" (`ui/expanding-dock.tsx:279-289`) | Lens holds eight lenses. A Folio button opens the folio. Display moves to the north bar, Findings is the Research room, Run details moves to the run chip |
| Scrolls badge 2.45:1 | Inline `#fffdf9` on orange with a 999px radius (`ui/proclamation-scrolls.tsx:228-240, 371-373`) | `--primary-foreground` on `--primary` (7.0:1), `--radius-xs` |
| `D100` 4.34:1, and Day shown three times | `--dawn-ink` on `--bg`; readout, chip and axis end all say it | Token darkened (Amendment 3). One readout, "Day 100 of 100". The axis is a plain scale, 1 to 100 |
| Bare `11.1M` | `.etd-score-val` has no label (`timeline-deck.tsx:2871-2874`) | "Score 11.1M" with the subtraction on hover and focus |
| Economy unreadable in Light | Hardcoded `#211914` plus a light override in a lazy stylesheet | Economy becomes a folio page on `--bg`; `prototype.css:1209-1372` and `3382-3391` are deleted |

---

## Part III — Screen-by-screen specification

Line numbers below are today's. Phase 0 moves code, so tracks work from symbol names. Figures inside the layout sketches are illustrative unless they appear in the audit; the live page shows whatever the archive holds.

### III-A. Arrival, Home, Watch, Atlas

**Arrival (`viewer/index.html` critical CSS, `src/arrival.ts`, `src/arrival.css`).**

The loading logic stays; it is already honest. The art and the theme handling are replaced.

- An inline script sets `html[data-theme]` from `localStorage["eridu.atlas.theme"]` (default light) before first paint. The critical CSS carries the six core tokens for both themes, and a test asserts they equal `ui/tokens.css`.
- The picture is the real city: a still captured from the live renderer with `scene.captureDataUrl()`, low horizon, harbor and skyline at first light. Two files, `public/boot/dawn.webp` and `public/boot/night.webp`, 1920px wide and under 160 KB each. A two-stop token gradient paints first so nothing flashes.
- The city starts under morning haze, a `--veil` wash at 86%, and the haze lifts as `--arrival-progress` rises. That replaces the lit-window tiers and keeps progress visible in the picture itself.
- On it: the existing lockup in `--logo-ink`, the existing two-flank horizon hairline in `--dawn-orange`, and the existing status line ("Surveying the valley") in Inter 13px.
- Removed: the vector skyline, lit tiers and lantern (`index.html:114-133`), the navy veil gradient (`:34-39`), the version stamp (`:151-153`, to Run details), and both `5%` flank labels (the bar keeps `aria-valuenow`).
- Enter and Try again become `.ui-btn` on tokens.

The lockup is the same object on Arrival and on the Home sheet, so the title card settles into place instead of changing identity. The platform mark (sun and "Open Eridu") lives in the north bar. Two marks with one job each; the white-on-navy wordmark with a version number is the third identity, and it goes.

**Home (`platform/home-door.tsx`).**

```
project ERiDU
A hundred days of intelligence.
Three hundred days of consequence.
────────────────────────────────
Episode 1 · The Minds Went Quiet
GPT-6.2 Astra · 20 agents · 400 days · 7 min

[ Watch Episode 1 ]            filled, the one primary
[ Explore a city · 249 worlds ] outline, same width
```

- The Research and Studio doors go (`doors`, `:31-35`); both are in the north bar.
- The `65,075 buildings` fallback goes (`:87`, also `boot.ts:60`, `arrival.ts:1225`). `index.tsx:13916` passes the real `liveStat`, or the line is absent.
- The world count is the real `poolTotal`.

**Watch (`WatchRoom`, `home-door.tsx:143-205`; `platform/platform.css:102-111`).**

- The stepped timer (18 → 54 → 82) is replaced by the states `useEpisodeRoom` actually passes through: "Fetching episode", then "Loading day 100" with the byte fraction `loadPlatformDay` already reports, then ready. With no fraction the hairline is indeterminate.
- `--ep-ink-bar` and `--ep-ink-bar-elev` (`#17192c`, `#222542`) become `var(--bg)` and `var(--surface)`. The film is letterboxed on the sheet in both themes.
- Captions sit on a local `--veil` scrim.
- At rest the room shows the film, play, scrubber, chapter title and Leave. Chapters and Transcript open on request.

**Atlas (`ui/run-selector-modal.tsx`, `.css`).**

- Headline: "249 worlds · 199 in the benchmark". The long breakdown (`:748-779`) sits behind "How these are counted".
- `:1461` uses `plural()` and the noun "agents".
- `.rf-pano-actions` is sticky at the foot of the panorama and the illustration flexes, so "Enter world" is visible at 1366×768 without scrolling.
- Opens on Featured. The current city reads "You are here".
- Rows that share a title show model, agent count and final score to tell them apart.
- New run and PR submission move to Studio. Findings is the Research room.
- Its 86 private custom properties become aliases of `ui/tokens.css`.

### III-B. Explore HUD, governor roster, governor inspector, resource system

**Zones.** `ui/safe-area.ts` publishes `--nav-h`, `--dock-h`, `--stage-h`, `--west-w`, `--east-w`. No HUD stylesheet uses a literal offset.

```
┌ north: Open Eridu · Watch Explore Research Studio · run chip · Display · theme ┐
│ [Lens] [Folio] [Curtain] [Scrolls 3]                          ┌ east ────────┐ │
│ ┌ west rail ┐                                                 │ inspector    │ │
│ │ Governors │              the city                           │ sticky head  │ │
│ │ (Agents   │                                                 │ scroll body  │ │
│ │  lens)    │  ┌ south drawer: Production ─────────────┐      │              │ │
│ └───────────┘  └───────────────────────────────────────┘      └──────────────┘ │
│ └ south: ▶ ‹ Day 100 of 100 › · Score 11.1M · 1× 2× 4× 8× · Act I · Study day · Production · Camera ┘
└────────────────────────────────────────────────────────────────────────────────┘
```

- East: `top: calc(var(--nav-h) + 12px)`, `bottom: calc(var(--dock-h) + 24px)`, width 368px.
- South drawer: `right: calc(var(--east-w) + 24px)` when an inspector is open.
- West rail: `bottom: calc(var(--dock-h) + var(--stage-h) + 24px)`.
- Escape closes the topmost of: menu, drawer, inspector, folio.

**West buttons.** Lens opens the eight lenses and nothing else. Folio opens the folio on the page last viewed. Curtain and Scrolls are unchanged apart from the badge.

**Dock (`timeline-deck.tsx`, `.css`).**

- "Day 100 of 100": label in Inter, numerals in mono, no capitals. Axis ticks are plain numbers.
- "Score 11.1M". Hover or focus shows three rows: gross wealth 11,053,849, starting wealth −2,940, score 11,050,909, and a link to Economy. The subtraction is shown only when the parts sum to the recorded score; otherwise the recorded score stands alone.
- "Act I" with one button, "Continue without agents · days 101–400". In Act II: "Act II · rules running · layout frozen at day 100".
- The dead Camera panel in `city-study.tsx:433` is deleted.

**Governor roster (new `ui/agents-roster-sidebar.tsx`), shown when the Agents lens is active.**

```
Governors · 20                 [grid]
───────────────────────────────────
[seal] Ruby        119.5k   ☀ Awake
[seal] Vermilion    60.7k   ☀ Awake
[seal] Teal         86.4k   ⚙ Automated
…
───────────────────────────────────
Layers
```

- 264px wide, 32px rows: seal 20px, name in Newsreader, wealth in mono, state as glyph and word.
- Sorted by rank from `cardsFor()`. Sort and filter state is shared with the Citizens grid; the grid button opens it.
- A row click calls the same path as a grid click: `jumpToSeat`, then `setEast(pickCitizensAgentEastState())`. The camera flies there and the inspector opens.
- The Messages and Sleep state toggles (`StageFlowToggles`) move behind "Layers".
- The list scrolls inside the rail. In Nocturnal Folio the Agents lens dims the city by no more than 45%.

**Governor inspector (extracted to `ui/inspector/agent-inspector.tsx`; header is `PlayerCard`).**

```
[seal] Azure                                   ‹ › [expand] [×]
       Kiln and bricks
#12 of 20                                          ☀ Awake
────────────────────────────────────────────────────────────
[ district plan ]
Wealth share     ▬▬▬▬▬▬───   4.8%
Workforce        ▬▬▬▬▬────   10.9k
Automation       ▬▬▬▬▬▬▬──   83%
Policies today   ▬▬▬▬─────   11 of 23 ran · 14 runs
Today: grain to Ruby, wine to Teal
────────────────────────────────────────────────────────────
[icon] Bricks    43.1k   +1.2k
[icon] Coin      31.8k   +310
[icon] Bread     26.0k   −450
Show all 10 goods
────────────────────────────────────────────────────────────
Activity · Policies · Messages · Assets
```

- Rank is one unbreakable "#12 of 20". State is its own element. Row one of `.player-card` changes from `52px` to `minmax(52px, auto)` (`cards/cards.css:51`). The same change fixes the scattered rank on the Citizens tile.
- The prose line "Workforce 10.9k · Automation 83%" goes; the bars already say it. One sentence remains, and it says only what the numbers cannot.
- Holdings default to the three largest movements. The signed daily change appears only when the previous day's frame is loaded; otherwise the row shows the recorded "listed" or "short" mark.
- The Assets tab lists all ten goods from `GOOD_ORDER` with painted icons. The coloured dots go (`index.tsx:7715-7725`).
- The content before the tabs stays compact so the first tab body is above the fold at 768.

**Resource system.**

| Where | Form | Size |
|---|---|---|
| Lists, tables, holdings, legends | `GoodIcon` (painted, `public/icons/resources/{good}.webp`) with the name | 24px rows, 28px card holdings, 32px Economy |
| Shipment hero | 3D prop from `buildRomanResourceProp(good)`, rendered by `renderGoodPortrait` | 96px |
| On the street | The same 3D prop on carts and porters | Astra's follow-up, outside this sprint |
| Under 20px | The good's name, no picture | — |

`GoodIcon` in `assets/icons/goods-icons.tsx:205` keeps its name and props and changes its body to the painted image, so every existing caller upgrades at once. Paths use `import.meta.env.BASE_URL`. The old line glyphs remain as `GoodGlyph` for map ink only.

### III-C. The shipment inspector

One component, `ui/shipment/shipment-inspector.tsx`, in the east zone.

```ts
type Party =
  | { kind: "governor"; seat: string; name: string; houseHex: string }
  | { kind: "place"; place: "citadel" | "harbor"; name: string };

type ShipmentRecord = {
  id: string; day: number;
  good: GoodId; qty: number; transfers: number;
  from: Party; to: Party;
  dispatch: { kind: "manual" } | { kind: "policy"; policyId: string; policyName: string; ownerSeat: string };
  vehicle: { label: string; portraitKey: string };
  legs: { from: Party; to: Party; qty: number }[];
  recorded: boolean;   // false for an ambient walker with no ledger row
};
```

```
Shipment                                               [×]
────────────────────────────────────────────────────────────
[seal] Indigo   ───────▶   [glyph] Citadel
            [ 3D bread ]
            464 bread · day 100
Manual dispatch
[ Follow shipment ]  Inspect Indigo · Locate Citadel
────────────────────────────────────────────────────────────
▸ 3 transfers on this route today
▸ Vehicle · Imperial caravan
────────────────────────────────────────────────────────────
“Bread for the Citadel, and not a loaf short.”
```

- **Header** is sticky: the word "Shipment" and the close button, always below the north bar.
- **Record** is sender, arrow, recipient; the good as the 3D prop; quantity, good and day; then one line of dispatch type. A policy shipment reads "Policy · {policy name}" beside its owner's seal and is a link.
- **Actions.** Follow shipment is the one filled button. Inspect {sender} opens the governor inspector. Locate {destination} frames the building and outlines it for two seconds. Inspect policy appears only for a policy dispatch and opens that policy in its owner's Policies tab. A manual shipment shows three actions and no policy link. When the recipient is a governor, "Inspect {recipient}" joins the row.
- **Disclosures.** Transfers lists the legs with canonical names and appears only when there is more than one. Vehicle shows the portrait, the street label, and one sentence: "Street models are illustrative. The record above is the ledger." "Replay traffic on this day" sits here.
- **Quote** is last, set as a quotation, and built from the record.
- **Ambient walker** (`recorded: false`): title is the character ("Lucius, porter"), the record block reads "Ambient citizen · not a recorded transfer", and the actions are Follow and Locate {destination}. No ledger link is offered.
- A route clicked on the map opens this same inspector for that trip.

### III-D. Economy, Citadel and the achievements gallery

**Economy (folio page; `ScoresModal` extracted to `ui/economy/economy-page.tsx`).**

Three tabs in sentence case: Overview · Trajectory · Agent matrix. All on `--bg`, no modal, no badge.

- **Figures row.** Score, Workforce, Buildings, Policies. Four figures on the sheet separated by hairlines, each with an ink sparkline; only Score's is accented. The score figure carries the subtraction beneath it under the same sum-check rule as the HUD.
- **Wealth composition.** One stacked bar with four directly labelled segments (Buildings, Stockpiles, Citadel and monuments, Coin), coloured from `--lapis`, `--c-goods`, `--vermilion`, `--c-fired`.
- **Leaderboard.** `[seal] Ruby · 799k · 7.6%` with the bar in the house pigment and the role as a caption. `a.displayName` at `index.tsx:5011` becomes the nickname. Agent ids move to a tooltip.
- **Stockpile.** The ten-slice donut and its dot chips are replaced by ten sorted rows: painted icon, name, quantity, bar. "Cargo moved today" uses the same row.
- **States.** "15 awake · 5 automated · 0 asleep" from the shared selector.
- **Trajectory.** The chart draws on `--surface` with `--hairline` gridlines and `--muted-foreground` axes; the tooltip is `.ui-atlas-surface`. No navy island. Sparkline hexes in TSX (`index.tsx:4853-4920`) become tokens.
- **Agent matrix.** Token table; governor names lead.
- "Compute surplus: 1,682" gets a plain label or moves to details.

**Citadel inspector (extracted to `ui/inspector/building-inspector.tsx`).**

```
Eridu Citadel                                   [locate] [×]
Level 3 of 12 · Courtyard villa and craft hall
Drawn at city tier 12 for a score of 11.1M
────────────────────────────────────────────────────────────
Wonders       5 of 8 · next Palatine Forum at 100M
Harbor        stage 4 of 6
Civic works   16 built · 7 types
[ Open achievements ]
────────────────────────────────────────────────────────────
Contributions · day 100
[seal] Sage     2.30k   Mixed
[seal] Teal     1.81k   Policy
…
Proposed by: not recorded
────────────────────────────────────────────────────────────
Open settlement ledger · Preview city tiers
```

- The "Drawn at city tier" line appears only when tier and level differ. It is the honest explanation for a level-3 Citadel that looks imperial.
- "Preview city tiers" opens City Craft, where every string reads from `MAX_BUILDING_LEVEL`: "City tiers 1–12", "Recorded (tier N)", "Preview tier 12".
- The map nameplate becomes a working button that opens this inspector.
- `ui/monument-provenance.css` (41 hex, 46 rgba, 3 `var`) is rewritten on tokens.

**Achievements (folio page; new `ui/achievements/`).**

```
Achievements                                    Day 100 · Score 11.1M

Wonders · unlocked by city score                            5 of 8
1K ●──10K ●──100K ●──1M ●──10M ●─▲──100M ○──1B ○──10B ○
[plate] [plate] [plate] [plate]
[plate] [plate] [plate] [plate]

Harbor · grown by cargo landed                       stage 4 of 6
[plate] [plate] [plate] [plate] [plate] [plate] [plate]

Civic works · built by contributions            16 built · 7 types
Great house ×6 · Watchtower ×5 · Market · Tavern · Temple · Basilica · Town hall
```

- The ladder is one log-scale track with eight stops and a marker at the current score. It is the whole story in one line.
- Four columns at both 1440 and 1366. The page scrolls as one sheet.

| Plate state | Picture | Text | Action |
|---|---|---|---|
| Unlocked | Full sunlit 3D render, same camera for every plate | Name in Newsreader · "10M score · reached day 93" | Locate, when the monument stands in the city |
| Locked | The same model in one matte stone material under flat light, with a lock glyph | Name · "Needs 100M score" · "Now 11.1M · 88.9M to go" · a thin linear bar | Preview model: the sunlit render with a "Preview" mark, inside the plate only |
| History unknown | As unlocked | "Reached · day not recorded" | Locate |

- "Reached day" is the first day the recorded score series meets the threshold. If the series is not loaded, the plate says so.
- **Unlocked means the score threshold is met**, which is what the ladder has always meant. Standing in the city is a separate fact, because three wonders have their own 3D gates: the Arch needs 250 buildings (`architecture.ts:11163-11193`), the Temple needs to be in `castle.monumentsBuilt`, and the Theatre has an end-of-run alternative. When a wonder is unlocked but not standing, the plate states the real gate ("Appears at 250 buildings"). Phase 0 exposes a read-only list of placed wonders from the scene.
- **Harbor plates** use the stage names already written and never shown (`riverfront.ts:1100-1108`). The unit is cargo loads landed. When the count is the estimate at `scene.ts:6448-6450`, the number is prefixed "about".
- **Civic works** are rows, not plates: type, count, first completion day or "not recorded", Locate, and Contributors, which opens the provenance section in the inspector.

**Portrait renderer (`ui/live-3d-portrait.ts`).** Two new exports beside the existing one:

```ts
renderMonumentPortrait(key: WonderKey | HarborStageKey, state: "built" | "locked"): string | null  // 640×480
renderGoodPortrait(good: GoodId): string | null                                                    // 224×224
```

Subjects come from the existing builders (`assets/kit/wonders.ts`, `buildTriumphalArch`, `buildPeripteros`, `buildRomanResourceProp`). Renders are cached by key, state and theme, produced one per idle callback after the page opens, and never during camera motion. Plates show name and numbers at once and the picture when ready. If a harbor stage cannot be isolated from `dressInnerHarborBasin` cheaply, its plate ships with name and numbers and no picture; it never ships with a stand-in.

### III-E. Studio and Research

**Studio shell (`studio/studio-screen.tsx`).**

- Header: "Studio" and one shot line in plain words, "GPT-6.2 Astra · day 100 · City lens". The raw export path sits behind Details. The three other repetitions of shot context go (`:549-581`, `:605-613`, and the Moment card subtitle).
- One exit, "Return to Explore".
- Five tabs: **Shot · Blueprints · Moment cards · Episodes · Audio.**

| Today | Becomes |
|---|---|
| "Director" tool tile | Deleted. It starts the same camera mode as Explore's Camera menu |
| "Camera Director" popover in the dock | The one `CameraMenu` component, used by the dock and by the Shot tab |
| "Director cues" tab | "Episodes": the cue sheet. The Node command, dry run and render parameters sit under Advanced |
| `ATMOSPHERE_LABELS` mapping three keys to "Synthwave Dawn" (`:152-163`) | The names shown in `ui/atmosphere-selector.tsx` |

**Blueprint Studio (`blueprint-studio.tsx`, `.css`).**

- `--cs-*` in `cyber-sumer-theme.css` and `--obs-*` in `prototype.css:6-24` become aliases of `ui/tokens.css` (Phase 0). The inline `studioContrast` block (`blueprint-studio.tsx:505-530, 942`) is deleted.
- In `blueprint-studio.css` the 93 hex fallbacks, 21 bare hex lines and 101 `rgba()` values are replaced by tokens. The file ends the sprint under the hex gate.
- Layout: Browse and Edit are separate modes. The selected name and primary action are pinned. Attribution, hash, metrics, notes and JSON share one scroll region. Everything fits 768 high.
- The shaded facade sits on `--surface`, not brown.

**Moment cards (`episode/story-cards-export-panel.tsx`, `story-cards-export.ts`).**

- The hero is the current frame: `scene.captureDataUrl()` embedded as an `<image>` in `renderStoryCardSvg` and in the PNG export.
- When no frame can be captured, the toggle reads "Citation card", never "Live shot".
- The artboard is fitted to the available height at every aspect ratio. Copy and Export are pinned in a footer.
- The paper choice (Archival Parchment, Nocturnal Folio) stays as an output option; this is the Law 1 exemption.
- Friendly title on the card. The full citation sits behind Details.

**Research (`research/research-screen.tsx`).**

- Tab names say what they answer: "After the agents leave · 179 runs", "Compare two runs", "How agents connect". The count stays dynamic.
- Each figure header gets Expand figure, which gives the findings panel the full width (`platform.css:211-232`) and restores on Escape.
- Hover or keyboard focus highlights one model; selected lines are labelled directly and the duplicate legend goes.

---

## Part IV — Execution plan

### Phase 0 — Opus: seams, kit and gates (serial, before any track starts)

Phase 0 exists so that four engineers never need the same file. Its exit test is `typecheck`, `vitest` and `build` green with screenshots unchanged except where listed.

1. **Extract from `index.tsx`** as pure moves, no behaviour change. Target: 12,800 lines or fewer.

   | Symbol | To | Track |
   |---|---|---|
   | `ScoresModal`, `OBSERVATORY_MODAL_TABS` | `ui/economy/economy-page.tsx` | C |
   | `LevelProgressionTrack` | `ui/inspector/level-track.tsx` | C |
   | `BuildingInspectorCard` | `ui/inspector/building-inspector.tsx` | C |
   | City Craft panel (`:13488-13628`) | `studio/city-craft-panel.tsx` | C |
   | `CartInspectorCard` | `ui/shipment/shipment-inspector.tsx` | B |
   | `AgentInspectorDrawer` | `ui/inspector/agent-inspector.tsx` | A |
   | Camera popover (`timeline-deck.tsx:3037-3110`) | `ui/camera-menu.tsx` | B |
   | `CartEvolutionTrack`, `ERIDU_GOODS_ORDER`, dead `MannequinHeadshot` import, `legacyHub` path | deleted | — |

2. **Move CSS out of `prototype.css`**: `.obs-scores-*` to `ui/economy/economy.css` (together with its parchment override from `findings-modal.css:1844-1880`), the living-quote block to `ui/shipment/shipment.css`, `.obs-inspector*` to `ui/inspector/inspector-frame.css` with the corrected top offset.
3. **Alias the legacy palettes** `--obs-*` and `--cs-*` to `ui/tokens.css`. Apply the four `DESIGN.md` amendments.
4. **Shared kit** in `ui/kit/`: `GovernorSeal` (from `Crest`, `cards/player-card.tsx:19-31`), `StateMark`, `FolioFrame` with the `folioPage` state, `InspectorFrame` (sticky header, close, scroll body), `PreviewBanner` mount, `plural()`, `partyName()`, number formatters. Switch `GoodIcon` to the painted set.
5. **Seams**: `onSelectShipment` and `tripId` in `scene.ts`; `CartTrip.day`; `resolveRecordedCastleLevel` ignores the override; `ui/achievements/milestones.ts` with the three old definitions rewired to it; read-only placed-wonders accessor; stub signatures for `renderMonumentPortrait` and `renderGoodPortrait`; zone tokens from `ui/safe-area.ts`; reroute `agent-palette` imports in `blueprint-studio.tsx`.
6. **Gates** (below).

After Phase 0 these files are frozen to Opus: `index.tsx`, `prototype.css`, `ui/tokens.css`, `ui/kit/*`, `scene.ts`, `types.ts`, `run-adapter.ts`, `architecture.ts`, `motion.ts`, `riverfront.ts`, `DESIGN.md`. A track that needs a change there asks for it in its hand-off note.

### The four tracks

| | Track A — People | Track B — Trade and HUD | Track C — Economy, Citadel, Achievements | Track D — Front door, Studio, Research |
|---|---|---|---|---|
| **Owns** | `cards/*` · `ui/inspector/agent-inspector.tsx` · `ui/agents-roster-sidebar.*` (new) · `civilization-hub.tsx`, `.css` · `network-canvas.tsx` · `avatar-mannequin.tsx` (delete) · `ui/seat-directory.*` (delete) · `ui/east-scope.*` · `ui/conversation-rail.*` · `ui/stage-flow-toggles.*` | `ui/shipment/*` · `ui/living-quote-popover.tsx` (delete) · `walker-dialogue.ts` · `timeline-deck.tsx`, `.css` · `ui/expanding-dock.*` · `ui/proclamation-scrolls.tsx` · `layer-sheet.css` · `city-study.*` · `ui/follow-telemetry.tsx` | `ui/economy/*` · `ui/inspector/building-inspector.tsx`, `level-track.tsx` · `ui/monument-provenance.*` · `ui/achievements/*` (new) · `ui/live-3d-portrait.ts` · `studio/city-craft-panel.tsx` · `ui/kit/preview-banner` body | `index.html` · `src/arrival.ts`, `arrival.css` · `boot.ts` · `platform/*` · `run-funnel.*` · `ui/run-selector-modal.*` · `studio/*` except City Craft · `blueprint-studio.*` · `cyber-sumer-theme.css` · `episode/*` · `research/*` · `findings-modal.css` · `cinema-brand-overlay.tsx` |
| **Delivers** | Folio pages Citizens, Board, Messages, Policy web, Trade web. Roster rail. Governor inspector with expand. Seals at all 9 mannequin sites. One state rule, one policy formatter. Graph nodes as seals on `--surface` | Shipment inspector and `shipmentRecord()`. Ambient walker variant. Dialogue pool audit. Dock: day, score popover, act control. Lens menu of eight. Folio button. Camera menu clamp. Scrolls badge. South drawer yielding to east | Folio pages Economy and Achievements. Citadel inspector. Preview banner. City Craft strings from `MAX_BUILDING_LEVEL`. Monument and good portrait renderers | Arrival with dawn and night stills. Home with two doors. Watch with real loading states. Atlas headline, plural, pinned Enter world. Studio five tabs, one camera menu. Blueprint tokenisation. Moment card live frame and fit. Research tab names and Expand figure. Display and Run details in the north bar |
| **Consumes** | `GovernorSeal`, `StateMark`, `GoodIcon`, `FolioFrame`, `InspectorFrame`, `LevelTrack` (C, read-only) | `InspectorFrame`, `GovernorSeal`, `GoodIcon`, `partyName`, `renderGoodPortrait` (C), zone tokens | `FolioFrame`, `InspectorFrame`, `GovernorSeal`, `GoodIcon`, `milestones.ts`, placed-wonders accessor | `CameraMenu` (B), `scene.captureDataUrl()`, tokens |

There are three cross-track contracts: A reads `LevelTrack` from C, B calls `renderGoodPortrait` from C, and D mounts `CameraMenu` from B (`ui/camera-menu.tsx`, added to B's files). Phase 0 creates each as an extracted file or a stub, so no track waits on another.

### Gates Opus adds in Phase 0

`test/ui-laws.test.ts` (vitest):

1. `index.tsx` is at most 14,500 lines.
2. No `MannequinAvatarSvg` or `avatar-mannequin` anywhere in `src`.
3. No hex or `rgba()` literal in the clean-file list. The list starts with files already at zero (`cards.css`, `civilization-hub.css`, `research-screen.css`, `studio-screen.css` and others), adds every file created this sprint, and must include `blueprint-studio.css`, `platform.css`, `monument-provenance.css`, `economy.css` and `shipment.css` by sprint end.
4. In the same list: no `text-transform: uppercase`, no radius above 6px.
5. Token contrast from `ui/tokens.css`, both themes, each at least 4.5:1: ink, muted and dawn-ink on `--bg` and `--surface`; `--primary-foreground` on `--primary`; lapis, vermilion and each `--c-*` on `--bg`.
6. `shipmentRecord()` truth: for fixture trips, title, legs and quote name only the record's good, quantity and parties.
7. Single definitions: one wonder table, one governor-state function, one goods order.
8. The critical CSS tokens in `index.html` equal `ui/tokens.css`.

`scripts/qa-sprint8.mjs`, built on the raw-CDP harness in `scripts/qa-prototype.mjs`: captures the five routes below in all four configurations, and asserts geometry and contrast in the live page: inspector title top is at or below the nav bottom; `.etd-stage` and the east inspector do not intersect; every open popover lies inside the viewport; every visible text node over a solid ancestor is at least 4.5:1.

### Opus acceptance checklist

Run each route at 1440×900 and 1366×768, in Parchment and Nocturnal Folio, at default zoom. That is twenty passes, and a route passes only when all four of its configurations do.

1. **The cart.** Click the red caravan. One inspector opens in the east, title and close visible. Goods, quantity, endpoints and dispatch type are the same in the header, the transfers and the quote. A manual shipment has no policy link. Follow, Inspect and Locate each do what they say. Click a porter: it reads as ambient with no ledger link.
2. **The Citadel.** Click the dome or its nameplate. One panel. "Level 3 of 12" appears once and matches the nameplate. Open City Craft, preview tier 4: the banner appears, the nameplate and provenance do not change, the banner survives Study day and clears on Return. Open Achievements: five wonders sunlit, three in stone, each locked plate with a requirement, a current value and a gap that add up.
3. **The economy.** Folio → Economy in Parchment, then Trajectory and Agent matrix, then Nocturnal Folio. Every figure, caption, axis and inactive tab reads at normal scale. Ruby leads the leaderboard by name. The HUD reads "Score 11.1M" and its popover's subtraction is correct.
4. **The people.** Open Production, choose Azure from Citizens, switch to the Agents lens, open Camera. The chart and the inspector do not touch; the roster is on the left; the Camera menu is fully on screen; "#12 of 20" and "Awake" are on one line each. Ruby's policy count is the same in the inspector, the matrix and the roster. Board, Messages, Policy web and Trade web show seals and no robot faces. Awake, automated and asleep counts match across Economy, Citizens and the roster.
5. **The front door.** Cold load in each theme: no navy in Parchment, no flash, no version number. Home shows two doors. Watch a chapter: loading states are real, bars match the theme. Atlas: headline, "1 agent", Enter world visible at 768. Studio: five tabs, one shot line, Blueprint fits 768 and has no brown panel; a square Moment card shows the live frame with Copy and Export visible. Research: Expand figure fills the width.

Then, across everything:

- [ ] `npm run typecheck`, `npx vitest run --maxWorkers=1`, `VITE_BASE_PATH=/Eridu-e11/ npm run build` all pass (the gates in `CONTRIBUTING.md`).
- [ ] `test/ui-laws.test.ts` passes; `index.tsx` line count is reported in the hand-off.
- [ ] `scripts/qa-sprint8.mjs` reports zero geometry and contrast failures.
- [ ] Frame rate holds at 60 with the Achievements page open and after its renders complete (`scripts/perf-bench.mjs`).
- [ ] No simulation or replay value changed: `frame.score`, trip counts and castle level match the pre-sprint archive on days 1, 50 and 100.
- [ ] At rest in Explore, three chrome clusters or fewer and no datum shown twice.
- [ ] No uppercase label, no pill, no bordered box inside a bordered box in any captured screenshot.

### Risks Opus should watch

- **Phase 0 extraction.** The inline components close over helpers in `index.tsx`. Move helpers to `ui/kit/` first, then components, one per commit.
- **Palette aliasing.** Pointing `--obs-*` at tokens changes every legacy surface at once. Capture the 168-screenshot set before and after; anything that turns unreadable is a surface that was relying on the warm-dark default and needs its own token fix.
- **Monument renders.** Wonder geometry uses the city's texture-array material. If the portrait renderer cannot bind it cheaply, the built state uses a vertex-coloured travertine material; that is still the real model. Harbor stages have the stated no-picture fallback.
- **Dialogue audit.** `walker-dialogue.ts` has many pools. Gate 6 only covers shipments; Track B lists every pool line it changed or removed in its hand-off.

