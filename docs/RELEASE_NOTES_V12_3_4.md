# Project ERiDU Release Notes (`v12.0.0` through `v12.3.4`)

**Open Eridu** (`https://openeridu.org`) hosts **Project ERiDU**, an interactive 3D coastal observatory and episodic documentary platform built over **199** complete 100-day multi-agent civilizations (`149` standard, `50` cooperative) and **179** autonomous 300-day Act II continuations across **9** frontier models from **4** AI laboratories (`v11.1` frozen rules SHA-256 `bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350`).

These release notes document the complete engineering progression from the `v12.0.0` observatory baseline through the standalone **`v12.3.4`** launch freeze, including every shipped feature, verified performance benchmark, automated test count, and backward-compatible migration detail.

---

## Summary of the `v12.0.0` -> `v12.3.4` Progression

| Release | Codename / Focus | Headline Deliverables |
| --- | --- | --- |
| **`v12.3.4`** | **Standalone Launch Freeze** | Absolute-URL SEO & JSON-LD (`platform-seo.ts`), `1200 x 630` OG SVG/PNG cards, Episode 2 & 3 verified manifests (`77/77`, `74/74`) + `catalog.json`, Episode Shelf, Director Cue Strip, offline Dawn WAV renderer, interactive SVG Research Figures & Regime Explorer, GPU Budget Monitor, public release hygiene gate, launch/press/creator/educator docs |
| **`v12.3.3`** | **Surface and Nocturnal Parity** | Four-width responsive layout polish (`1440px`, `1024px`, `768px`, `390px`), Nocturnal Folio (`#121826` / `#182033`) visual parity, `>= 44px` touch targets, zero horizontal overflow |
| **`v12.3.2`** | **Dawn Lighting, LUTs, and Audio** | Procedural `32^3` cinematic Dawn LUTs (`dawn-luts.ts`) with anti-magenta guard, 5-preset light tuning, unified Dawn identity alignment, 5-mode procedural Web Audio Dawn synthesizer (`soundscape.ts`, `dawn-sting.ts`) |
| **`v12.3.1`** | **Episode 1 Pacing and Captions** | Editorial screening pass, strict `2 lines x 46 chars` (`<= 92` chars) caption wrap, WebVTT + CSV narration cue exporter (`export-episode-captions.mjs`), VO slot timing, synced 7-minute documentary script |
| **`v12.3.0`** | **Episode One, Research, and Studio** | Playable 7-minute Episode 1 (*The Minds Went Quiet*, `69/69` verified checks, `ep1-faststart.epack` `2.31 MB`), 2.39:1 letterbox player with zero-timer Step Inside + `400ms` Resume, Research room (`7` figures + `9` Model Cards), Studio room index, semantic storyboard anchors, deterministic 4K CDP renderer (`render-episode-4k.mjs`) |
| **`v12.2.0`** | **The Expandable Coastal World** | Parametric coastal port (`world-plan.ts`, `R(N, rho)` from `N=1` to `N=140`), Grand Canal, breakwaters, piers, cape lighthouse, grow-only `F(day)` waterfront dressing, unified sea/canal water + 3 ship lanes, HDR solar disc + Mie corona, shared `256 x 256` `cloud-field.png` sky & ground shadows, Dawn Rise arrival solar match cut (`<= 3px`), 6 coastal landmark blueprints |
| **`v12.1.0`** | **The Front Door and Silky Arrival** | 5-Room persistent-WebGL SPA (`Home`, `Watch`, `Explore`, `Research`, `Studio`), unified Archival Parchment / Nocturnal Folio + Dawn Orange `#f08a45` palette (`DESIGN.md` v2.0), tactile 5:7 Agent Player Cards + Citizens deck + 10-good `GoodIcon` SVGs, single-timeline 15-layer WAAPI compositor Arrival, self-hosted fonts, build-time version stamp, and 6 core audit fixes |
| **`v12.0.0`** | **Initial Observatory Baseline** | Winding-valley 3D prototype, 8 analytical lenses, Curtain split, 199-world corpus baseline, initial storyboard cinema hooks |

---

## Detailed Version-by-Version Changelog

### `v12.3.4` (Standalone Launch Freeze and Research Observatory Expansion)

- **Standalone Domain SEO, Open Graph, and JSON-LD (`platform-seo.ts`):** Added a DOM-optional metadata resolver covering all 5 Open Eridu routes (`home`, `watch`, `explore`, `research`, `studio`). Guarantees strictly absolute HTTP(S) canonical URLs and social card images (eliminating relative-path preview failures), XSS-escaped Schema.org JSON-LD (`Organization`, `WebSite`, `SoftwareApplication`, `VideoObject`/`Episode`, `Dataset`), and automatic Act II Day 100 honesty notices when resolving `day > 100` links (`13/13` Vitest passing).
- **Shipped Official `1200 x 630` Social Cards (`public/brand/og/`):** Shipped zero-external-fetch vector SVGs and rasterized PNGs (`og-home`, `og-ep1`, `og-research`, `og-explore`) featuring verified corpus counts (`199` worlds, `4` labs, `9` models) and Episode 1 highlights.
- **Season 1 Episode Catalog Expansion (`public/episodes/`):**
  - Landed verified `ep2.json` (*The City That Slept*, `astra-castle-n3-02`, `360s`, `6` chapters, `18` coastal shots, `189.33x` autonomous peak, **`77/77` raw archive checks passing**).
  - Landed verified `ep3.json` (*When the Machine Stops*, `neon-solo-01-b` vs `sol-solo-01-b`, `360s`, `6` chapters, `17` coastal shots, sole Act II reversal in 199 worlds, **`74/74` raw archive checks passing**).
  - Landed unified `catalog.json` (`25/25` parity checks passing) wired to **Episode Shelf** (`episode-shelf.tsx`) and **Director Cue Strip** (`director-cue-strip.tsx`, live `render-episode-4k.mjs` command builder with `parseEpisodeRenderArgs` round-trip verification).
- **Offline Dawn Soundtrack Synthesizer (`scripts/render-ep1-soundtrack.mjs`):** Added a pure Node.js deterministic DSP WAV renderer outputting cinema-mastered `44.1 kHz` 16-bit stereo PCM RIFF WAV files (`74,088,044` bytes for `420s`) synced 1:1 to Episode 1's six chapters, piping directly into `render-episode-4k.mjs --audio`.
- **Interactive Research Figures and Autonomous Regime Explorer (`research/`):**
  - Added three interactive Dawn-themed SVG figures under `research/figures/`: **Swarm Scaling Curve** (`scaling-curve-svg.tsx`, all `9` models, `N = 1..20`, framing toggles, matched retention tooltips), **Act II Regime Scatter Map** (`regime-scatter-svg.tsx`, all `179` continuations across `5` regimes), and **4-Layer Network Centrality Divergence Card** (`layer-divergence-card.tsx`, grounded in the 52-city `N = 10, 20` centrality study with clickable Day 13 and Day 17 inspection doors).
  - Added **Autonomous Regime Explorer** (`regime-explorer.tsx`) exposing all `179` continuations (`12` accelerating, `136` near-linear, `26` decelerating, `4` stalled, `1` reversal) with lab/`N`/regime filters, multi-key sorting, exact `accelRatio` and `stallVerified` telemetry, and 1-click Act II city launch.
- **Zero-Allocation Runtime GPU Budget Monitor (`perf/gpu-budget-monitor.ts`):** Added pre-allocated TypedArray ring buffers tracking median/P95/P99/max frame times, WebGL draw calls/triangles/programs/geometries/textures, and preset-switch shader leak assertions (`deltaPrograms === 0`, worst switch frame `<= 50 ms`) published non-destructively to `window.__ERIDU_PERF__`.
- **Public Release Hygiene Gate (`scripts/validate-public-release.mjs` & `release-hygiene.test.ts`):** Automated 6-check scanner verifying `281+` files for zero brand typos, zero retired accent tokens, zero legacy evening UI labels, zero leaked paths, absolute OG URLs, and binary validity of all sky, episode, caption, and OG assets.
- **Complete Public Documentation Suite (`docs/`):** Published `OPEN_ERIDU_LAUNCH_KIT.md`, `EP1_THE_MINDS_WENT_QUIET_SCRIPT.md`, `EP2_EP3_DOCUMENTARY_SCRIPTS.md`, `CREATOR_STUDIO_HANDBOOK.md`, `OPEN_ERIDU_PRESS_AND_MEDIA_KIT.md`, `EDUCATOR_LAB_MODULES.md`, `OPEN_ERIDU_ARCHITECTURE_WHITEPAPER.md`, and these release notes.

### `v12.3.3` (Surface, Responsive, and Nocturnal Folio Parity)

- Audited typography, spacing, hairline rules (`1px`, radius `<= 6px`, zero pills), and contrast across four viewport targets (`1440px`, `1024px`, `768px`, and `390px`).
- Completed **Nocturnal Folio** (`#121826` ground / `#182033` surface / `#f3ede6` ink / `#ffb46b` Dawn ink / `#7ea6cf` Lapis / `#d47652` Kiln Vermilion) parity across Home, Watch, Explore, Research, Studio, and 5:7 Agent Player Cards.
- Verified zero horizontal overflow, full-height single-page scrolling sheets (eliminating nested scroll traps on narrow screens), `>= 44px` minimum touch targets, and `>= 16px` mobile episode caption legibility.

### `v12.3.2` (Dawn Lighting, `32^3` LUT Pipeline, and Procedural Audio)

- Added procedural `32 x 32 x 32` 3D LUT strip generator (`viewer/src/prototype/lut/dawn-luts.ts`, `1024 x 32` RGBA `Uint8Array`, `131,072` bytes per look) delivering four calibrated cinema looks (`identity_32`, `dawn_archival_film`, `golden_harbor_cinema`, `synthwave_dawn` with explicit anti-magenta color guard).
- Tuned all five canonical Dawn lighting presets (`dawn_rise`, `mediterranean_noon`, `golden_harbor`, `nordic_crisp`, `synthwave_dawn`) from multi-camera stills, locking zero shader recompilations (`material.needsUpdate` never triggered) during `600 ms` uniform tweens and `1,200 ms` sun slerps.
- Completed Owner Dawn identity alignment across UI labels, presets, soundscape modes, and docs while keeping silent legacy `?sky=` aliases active for older shared URLs.
- Shipped 100% browser-local procedural Web Audio synthesizer (`soundscape.ts`, `dawn-sting.ts`, `84 BPM` `Dm9 -> Bbmaj9 -> Fmaj7 -> C6/9` progression, 5 adaptive modes where `act2` drops bass gain to `0.0` and enables quiet clockwork escapement ticks, muted by default, zero network calls, `19/19` audio unit tests passing).

### `v12.3.1` (Episode 1 Editorial, Captioning, and Voiceover Readiness)

- Completed cold end-to-end editorial screening of Episode 1, trimming captions cleanly inside the strict `2 lines x 46 characters` (`<= 92` chars) Watch HUD rail budget with `240 ms` cross-fades.
- Shipped `scripts/export-episode-captions.mjs` generating balanced `public/episodes/ep1.vtt` (`32` cues, `3,787` bytes) and `public/episodes/ep1-cue-sheet.csv` (`32` rows, `3,430` bytes) directly from `ep1.json` with `{Agent-N}` house-name token resolution.
- Locked `vo: { id, startSec, endSec }` metadata on every Episode 1 caption so recorded voiceover tracks synchronize without re-timing shots or subtitles.

### `v12.3.0` (Episode One, Research Room, Studio Index, and 4K Cinema Pipeline)

- **Episode 1 (*The Minds Went Quiet*, `astra-castle-n20-02`):** Shipped the complete 7-minute (`420s`, `6` chapters) interactive documentary backed by `69/69` passing archive checks (`scripts/verify-episode.mjs`) and progressive fast-start playback (`public/episodes/ep1-faststart.epack`, `2,305,426` bytes, `18` keyframes, SHA-verified against `ep1-chapters-index.json`).
- **Interactive Watch Player (`episode/`):** Added 2.39:1 ink letterboxing, centered `Newsreader` subtitle rail, at most 3 clickable evidence chips per beat, 6 proportional Dawn Orange chapter segments, keyboard shortcuts (`Space`, `Left`/`Right`, `Up`/`Down`, `Enter`, `Esc`, `C`, `M`), `2.5s` idle auto-hide, **Step inside this moment** (`320 ms` bar retract, zero auto-resume timer, `from=ep1.3@41` URL breadcrumb), **Resume episode** (`400 ms` camera glide back), and sunrise End Card.
- **Research Room and Studio Room:** Promoted Findings chapters `00` through `06` into the right-hand Research room (`62%` sheet over grade-dimmed city: `exposure -0.25`, `saturation -0.2`, zero DOM scrim) alongside **9 grounded Model Cards** (`model-cards-data.ts`). Created the **Studio** room indexing Director, Blueprint Studio, City Craft, Photo Mode, and New Run Studio over the active shot.
- **Deterministic 4K CDP Renderer (`scripts/render-episode-4k.mjs` & `cinema-api.ts`):** Added zero-dependency Node 24 headless Edge/Chrome frame-by-frame capture stepping `window.__ERIDU_CINEMA__.seekFrame(i)` at `1080p` (`dpr 1`) or `4K` (`3840 x 2160` via CSS `1920 x 1080` at `dpr 2`), supporting `--dry-run`, `--chapter`, `--start`/`--end`, `--vtt`, `--burn-subtitles`, `--audio`, `--prores`, and `--frames-only`. Added semantic anchor targets (`citadel`, `harborMouth`, `canalHead`, `lighthouse`, `offshore`, `seat:<id>`, `monument:<kind>`) to `storyboard.ts`.

### `v12.2.0` (The Expandable Coastal World and Atmospheric Skybox)

- **Parametric Coastal Geography (`world-plan.ts`, `grid.ts`, `riverfront.ts`, `harbor-ships.ts`):** Replaced the fixed valley river with a sunlit Mediterranean/Mesopotamian coastal port driven by one scaling law `R(N, rho) = 140 + 50 * sqrt(N) + max(0, rho - 38)` (`N = 1` -> `190`, `N = 20` -> `364`, `N = 100` -> `640`, `N = 140` -> `732`), featuring a straight southern seafront quay, eastern coast cape with Tier 1/2/3 lighthouse, inland Grand Canal terminating at a square turning basin (preserving northern land connectivity), twin breakwaters, scaled piers (`1` to `10`), grow-only day-by-day waterfront dressing (`updateCoastGrowth`), unified sea-and-canal water with shoreline wave calming (`coastalWaterU` / `coastalWaveEdge`), and three distinct ship lanes (sea traders, canal barges, bay sailboats).
- **Atmospheric Skybox and Unified Cloud Field (`materials.ts`, `living-city.ts`):** Replaced baked skybox JPGs and mismatched noise shadows with a physical limb-darkened HDR solar disc, analytic Henyey-Greenstein Mie corona (`g = 0.76`), and one shared `256 x 256` RGBA Perlin-Worley texture (`public/sky/cloud-field.png`, `240,626` bytes) powering both the world-anchored volumetric cumulus slab (`y = 900`), high cirrus deck (`y = 2,400`), and offset-matched ground cloud shadows (`computeCloudShadowOffset`). Enforced `uCloudSteps <= 3` on interactive/low-tier/moving frames and `6` steps on Studio/4K frames.
- **Arrival Match Cut and Coastal Landmarks:** Wired the Dawn Rise camera opening so the Arrival sun aligns within `<= 3 px` of the HDR solar disc before a `6s` crane to Golden Harbor. Added 6 compiled Dawn coastal architectural blueprints (`coastal-landmarks-catalog.ts`: `pharos-of-eridu`, `grand-canal-arch-gate`, `seawall-fish-arcade`, `dawn-observatory-spire`, `terraced-promenade-villa`, `autonomous-guild-foundry`, `6/6` Vitest passing).

### `v12.1.0` (The Front Door, Unified Palette, Tactile 5:7 Cards, Silky Arrival, and Audit Fixes)

- **Five-Room Persistent-WebGL SPA (`platform/`):** Built **Home** (`>= 60%` visible harbor, `<= 440px` sheet dismissing in `240 ms` on drag/scroll), desktop `44px` north bar (`Watch`, `Explore`, `Research`, `Studio`, `g` + `w/e/r/s`), narrow-viewport persistent `56px` bottom tab bar (zero hamburger menu), and 2-tap Explore Lens sheet.
- **Unified Dawn Palette (`DESIGN.md` v2.0 & `ui/tokens.css`):** Reconciled divergent light/dark styles into one system pairing **Archival Parchment** (`#f5efe3` / `#faf6ee`), **Nocturnal Folio** (`#121826` / `#182033`), **Dawn Orange** (`#f08a45`), **Lapis** (`#24476e` / `#7ea6cf`), and **Kiln Vermilion** (`#994226` / `#d47652`).
- **Tactile 5:7 Agent Player Cards (`cards/` & `assets/icons/`):** Introduced the sole card pattern (`344 x 482` full card replacing the inspector header; `220 x 308` compact Citizens grid via `G` key), complete with lazy-loaded real district plans, 4 comparable stats, 10-good production-chain inventory tray with custom `24px` `1.5px`-stroke `<GoodIcon>` SVGs and recorded surplus/shortage ticks, signature policies, 4 semantic `<StateGlyph>` indicators, and `ArrowLeft`/`ArrowRight` rank navigation.
- **Single-Timeline WAAPI Arrival (`src/arrival.ts`):** Eliminated boot stutter by replacing 21 per-tick root CSS variable writes and forced layouts with 15 transform/opacity-only WAAPI animations steered smoothly via `updatePlaybackRate()` (`350 ms` chase constant, `<= 1%` label sync, `160 ms` status cross-fade, `180 ms` smooth skip fade, `12 s` stall watchdog, 2-frame `< 20 ms` Beat 2 reveal gate, `uFirstLight` in-scene wash, self-hosted WOFF2 fonts, and build-time inline SVG version stamp).
- **Six Core Scientific Audit Fixes:**
  1. Exact normalized requested-ID model registry in `brand.ts` (correctly distinguishing `GPT-6.3 Astra` without substring guessing; displaying unknown IDs verbatim).
  2. Unified Act II honesty helpers (`formatAct2TradeNotice`, `formatAct2CurtainLabels`) across Trade, Economy, Curtain split, and Watch.
  3. Canonical `share-link.ts` builder/parser always preserving `pose` or `follow` and validating clean `beat=` ID tokens.
  4. Single canonical `corpus-facts.ts` locking Home, Branch Atlas, Findings, and Model Cards to `199 / 149 / 50 / 179 / 4 / 9 / 7` and peak `189.33x`.
  5. Two-tap narrow-viewport discoverability for all 8 lenses and deep analytical views.
  6. Automatic lazy-chunk retry (`importChunkWithRetry`) and visible recovery UI.

### `v12.0.0` (Initial Observatory Baseline)

- Shipped the initial Three.js/Preact 3D valley-river research viewer over the 199-world `v11.1` corpus with 8 spatial lenses, Curtain split, Economy ledger, Findings modal, and initial storyboard capture hooks.

---

## Verified Performance, Asset, and Test Benchmarks (`v12.3.4`)

All metrics below come directly from executed automated test suites and benchmark scripts in `viewer/`:

| Domain | Verified Metric / Suite Result | Status |
| --- | --- | --- |
| **Coastal Plan + Road Graph Solve (`bench_render_budget.mjs`)** | `N=1`: `3.36 ms` (`112.4 KB`); `N=20`: **`18.46 ms`** (`< 25 ms`); `N=100`: **`72.67 ms`** (`< 120 ms`); `N=140`: **`175.02 ms`** (`< 250 ms`) | **PASS** |
| **Arrival Compositor & Boot Targets** | Cold `<= 6.4 s`, warm `<= 3.5 s`, `15` transform/opacity WAAPI timelines, `0` root `#arrival` style writes, `<= 1%` label sync, `2` consecutive `< 20 ms` Beat 2 gate, `<= 3 px` solar match cut, `0` third-party requests | **PASS** (`5/5` tests) |
| **GPU & Preset Switch Stability (`gpu-budget-monitor.test.ts`)** | `deltaPrograms === 0` across 20 rapid Dawn preset switches; `<= 50 ms` worst switch frame; `0` hot-path heap allocations across 1,000 frames; `uCloudSteps <= 3` interactive guard | **PASS** (`17/17` `perf/` tests) |
| **Episode Archive Truth Verification** | Episode 1 (`ep1.json`): **`69/69`**; Episode 2 (`ep2.json`): **`77/77`**; Episode 3 (`ep3.json`): **`74/74`**; Catalog (`catalog.json`): **`25/25`** (`0` mismatches) | **PASS** |
| **Shipped Static Asset Footprints** | `cloud-field.png`: `240,626 B` (`256x256`); `ep1-faststart.epack`: `2,305,426 B` (`18` frames, SHA-verified); `32^3` LUT strip: `131,072 B`; `ep1.vtt`: `3,787 B` (`32` cues); `ep1-soundtrack.wav`: `74,088,044 B` (`420s` 44.1 kHz stereo; `5s` preview `0.86s`) | **PASS** |
| **Component and Integration Vitest Suites** | `episode/`: **`33/33`**; `research/`: **`26/26`**; `soundscape` + `soundtrack` + `sfx`: **`19/19`**; `perf/`: **`17/17`**; `platform-seo`: **`13/13`**; `coastal-blueprints`: **`6/6`**; `release-hygiene`: **`3/3`** | **PASS** (`0` TS errors in all S7 modules) |

---

## Migration Notes and Backward Compatibility (`v12.0.0` -> `v12.3.4`)

1. **Existing Explore and Run Links Stay Intact:** Any URL shared prior to `v12.1.0` containing `?run=` (or legacy `?city=`, `?view=`, `?seat=`, `?agent=`, `?era=machine`, `?act=2`) without `?screen=` automatically opens **Explore** at the requested run, day, and lens. Bare root URLs (`/`) now open **Home**.
2. **Legacy Atmosphere `?sky=` Aliases:** Older atmosphere IDs (`dawn_eridu`, `mediterranean`, `golden_hour`, plus retired evening `?sky=` query tokens) resolve silently through `resolveAtmospherePreset()` and `resolveSoundscapeAtmosphere()` to the five canonical Dawn presets (`dawn_rise`, `mediterranean_noon`, `golden_harbor`, `nordic_crisp`, `synthwave_dawn`). Selectors enumerate only the five canonical Dawn presets.
3. **Strict `beat=` Token Validation:** Free-text caption strings are no longer serialized into or accepted by `?beat=` URLs. Update any automated link builders to pass verified event or caption ID tokens (for example `beat=d43:e93` or `beat=d100:e105391`).
4. **Dissolved and Relocated UI Surfaces:**
   - The legacy `Tools` header popover has been dissolved: Display Settings, Economy Ledger, and Curtain Split stay in **Explore**; Blueprint Studio, City Craft, Director, Photo Mode, and New Run Studio now live in **Studio** (`?screen=studio`).
   - `ui/seat-directory.tsx` has been retired in favor of the **Citizens** 5:7 deck (`G` key, `cards/roster-gallery.tsx`).
   - `eridu-title-overlay` has been replaced by **Home** (`platform/home-door.tsx`), and clicking the top-left `Open Eridu` sun mark now returns Home while the top-right context chip opens the Branch Atlas.
   - Theme switching no longer overrides an explicitly chosen Dawn atmosphere preset.
5. **Coastal Cutover and Unlisted Valley Escape Hatch:** Recorded simulation runs store non-spatial economic ledgers rather than coordinates, so **zero replay data migration is required** when moving from valley to coast; city geometry re-solves deterministically per seed. The unlisted developer query flag `?world=valley` remains available strictly for internal A/B debugging during transition and is scheduled for deletion once standalone website launch sign-off completes.
6. **Honest Model Pinning and Act II Record Labeling:** Integrations consuming `brand.ts` or `model-cards-data.ts` should rely on exact normalized `rawModelId` strings and preserve `pin_status` (`verified` vs `unverified`) alongside the mandatory Day 100 physical-layout notice whenever displaying Act II Days 101 to 400.
