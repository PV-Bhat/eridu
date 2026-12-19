# Open Eridu Technical Architecture Whitepaper (Project ERiDU v12.3.4)

This whitepaper documents the frontend, rendering, audio, and deterministic cinema architecture powering **Open Eridu** and **Project ERiDU** (`v12.3.4`). Every formula, file path, byte size, uniform name, timing constant, and benchmark figure in this paper comes directly from the shipped `viewer/` codebase (`TypeScript 7.0.2`, `Preact 11.2.0`, `Three.js 0.187.0`, `Vite 8.3.4`, `Vitest 5.0.5`) and verified Sprint 7 performance runs.

---

## 1. Architectural Thesis and Core System Invariants

Most multi-agent evaluation tools present raw JSON logs or detached dashboard charts. **Project ERiDU** takes a spatial-observatory approach governed by the thesis **Warm world, exact instrument**: a single, persistent 3D WebGL coastal civilization carries the visual warmth of daylight, limestone, terracotta, and sea, while every analytical overlay drawn over it stays quiet, archival, and verifiable (`1px` hairlines, tabular monospace numerals, and at most one Dawn Orange `#f08a45` primary action fill per screen).

### Four Binding Engineering Invariants

1. **Single mounted WebGL canvas:** The Three.js renderer mounts once on boot and never unmounts when switching between the five rooms (**Home**, **Watch**, **Explore**, **Research**, and **Studio**). Room transitions adjust camera composition, lighting grade, and thin DOM overlays while displaying a `2px` Dawn Orange hairline rather than tearing down GPU resources or re-running the full arrival screen.
2. **Zero third-party runtime dependencies:** All three font families (`Newsreader`, `Inter`, `IBM Plex Mono`) ship as self-hosted local WOFF2 assets; sky noise (`public/sky/cloud-field.png`), vector icons, Open Graph SVGs, corpus JSON (`public/corpus/eridu-all-runs-corpus.json`), Episode 1 progressive packs (`ep1-faststart.epack`), and procedural Web Audio run 100% locally with zero external CDN requests on first paint.
3. **One truth source per domain:** Corpus statistics come strictly from `corpus-facts.ts` (locked against `eridu-all-runs-corpus.json` in tests); model identity comes strictly from exact normalized requested-ID lookup in `brand.ts`; URL state comes strictly from `share-link.ts`; and both interactive Watch playback and offline 4K rendering read the exact same `EpisodeManifestV1` / `EriduStoryboardV1` JSON files.
4. **Honest record-scope disclosure:** The economic simulator (`v11.1`, rules SHA-256 `bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350`) is intentionally non-spatial, and Act II (`Days 101 to 400`, zero LLM calls) records aggregate score trajectories rather than daily building geometry. Every Act II UI surface and documentary chapter explicitly states that the physical city and transfer ledger reflect Day 100 as built.

### System Dataflow Overview

```mermaid
flowchart LR
  Archive["v11.1 Observer Archives & 199-World Corpus JSON"] --> FastPack["Progressive .epack & corpus-facts.ts"]
  Archive --> Verifier["verify-episode.mjs (Archive Truth Gate)"]
  FastPack --> WorldPlan["world-plan.ts R(N, rho) & grid.ts Road Graph"]
  WorldPlan --> ThreeScene["Persistent WebGL Canvas (scene.ts, materials.ts, living-city.ts)"]
  LUT["32^3 Dawn LUTs (dawn-luts.ts) & cloud-field.png"] --> ThreeScene
  Arrival["Single-Timeline WAAPI Arrival (src/arrival.ts)"] --> ThreeScene
  ThreeScene --> Rooms["5-Room SPA (Home, Watch, Explore, Research, Studio)"]
  Rooms --> Cards["5:7 Agent Player Cards & Citizens Deck"]
  Rooms --> Audio["Procedural Dawn Web Audio (soundscape.ts & dawn-sting.ts)"]
  Rooms --> DeepLinks["share-link.ts & platform-seo.ts"]
  Verifier --> Manifest["EpisodeManifestV1 (ep1/ep2/ep3.json)"]
  Manifest --> Rooms
  Manifest --> Cinema["Headless Edge CDP 4K Pipeline (render-episode-4k.mjs)"]
  Manifest --> OfflineWAV["Offline Dawn WAV Synth (render-ep1-soundtrack.mjs)"]
  OfflineWAV --> Cinema
```

### Unified Dawn Token Architecture (`DESIGN.md` and `viewer/src/prototype/ui/tokens.css`)

| Token | Archival Parchment (Light Default) | Nocturnal Folio (Dark) | Engineering Rule |
| --- | --- | --- | --- |
| `--bg` | `#f5efe3` | `#121826` | Page ground; dark mode matches Arrival sky navy for seamless handoff |
| `--surface` | `#faf6ee` | `#182033` | Sheets, folios, controls, and 5:7 Agent Player Cards |
| `--ink` | `#1e1914` | `#f3ede6` | Primary text and `1px` architectural line art |
| `--hairline` | `rgba(30, 25, 20, 0.14)` | `rgba(243, 237, 230, 0.14)` | Uniform `1px` dividers; radius `2px` to `4px` (`6px` cap); zero pills |
| `--dawn-orange` | `#f08a45` | `#f08a45` | Sun mark, timeline progress, active room underline, single primary fill per screen (`#1e1914` ink) |
| `--dawn-ink` | `#b4541c` | `#ffb46b` | High-contrast warm text accent (`>= 4.5:1` WCAG AA) |
| `--lapis` | `#24476e` | `#7ea6cf` | Links, focus rings, selection, active market listings, data emphasis |
| `--vermilion` | `#994226` | `#d47652` | Kiln Vermilion reserved strictly for Act II markers and recorded shortages |

---

## 2. The Expandable Coastal World (`world-plan.ts`, `grid.ts`, `riverfront.ts`)

Prior to `v12.2.0`, cities sat inside a fixed winding river valley whose bounding banks clipped large swarms (`N >= 50`) and severed land connectivity into east/west halves. **Open Eridu** replaces the valley with a single parametric coastal geography in `viewer/src/prototype/world-plan.ts` (`coastalPlan`) oriented along standard right-handed axes (`+X` east, `+Z` south toward open sea, `+Y` up, Citadel forum at `(0, 0)`, sea level locked at `y = -0.58` so all reflection and contact code remains intact).

### The Parametric Scaling Law `R(N, rho)`

A single radius variable `R` governs the entire coastline, canal, harbor, farmland apron, camera envelope, and shader horizon from a solo jetty (`N = 1`) through `MAX_AGENTS = 140` with zero special cases:

```text
R(N, rho) = 140 + 50 * sqrt(max(1, N)) + max(0, rho - 38)
R_used    = max(R(N, rho), graph.cityExtentRadius)
```

- `N` is the agent count (`nSeats`).
- `rho` (`maxBuiltRadius`) is the maximum district territory radius reached in the run (baseline `38` world units; flat for `rho <= 38`, linear `+1` unit per unit above `38`).
- Geometric derivation: inter-district spacing is `78` units, requiring `78 / sqrt(pi) ~= 44` units per `sqrt(N)` for a full circle; flattening the southern flank against a straight seafront removes roughly `24%` of the disc area, raising the scaling coefficient from `44` to `50`.
- Camera limits scale from the same `R`: `MAX_DIST = max(1320, 3.4 * R)`, macro distance `clamp(2.3 * R, 458, 2.6 * R)`, and terrain shader `uCityRadius` binds dynamically to `R` with radial haze fade across `1.2 * R` to `1.8 * R`.

### Derived Coastal Elements (`coastalPlan`)

| Element | Parametric Law in `world-plan.ts` | Role and Invariants |
| --- | --- | --- |
| **Southern Seafront Quay** | `seafrontZ = 0.42 * R` | Straight urban port edge; open sea beyond `+Z` |
| **Urban Seafront Length** | `2 * sqrt(R^2 - z_f^2) ~= 1.81 * R` | Chord length carrying `9`-unit seawall promenade and quay kit |
| **Eastern Coastline** | `eastCoastX = 1.30 * R + 60` | Farmland apron extends from `R` to `eastCoastX`, meeting the eastern sea |
| **Grand Canal Axis** | `canalX = min(-2, round(-34 / 26)) * 26 = -52` | Snapped cleanly to a north-south block seam (`blockWidth = 26`) outside the central forum |
| **Grand Canal Half-Width** | `h_c = clamp(11 + 0.6 * sqrt(N), 11.5, 18)` | Scales smoothly from hamlet creek (`11.6`) to metropolitan shipping channel (`18.0`) |
| **Grand Canal Extent** | `canalRange = [-0.30 * R, 0.42 * R]` | Terminates inland at a `4 * h_c` square turning basin (`canalHead`), keeping northern land connected |
| **Harbor Basin and Moles** | Width `3 * h_c`, depth `0.10 * R`; two moles of length `0.16 * R` | Twin breakwaters flank the canal mouth; east mole carries the harbor beacon |
| **Piers** | `count = clamp(round(sqrt(N)), 1, 10)`, length `18 + 2 * sqrt(N)` | Distributed symmetrically on both flanks of the harbor mouth along `seafrontZ` |
| **Cape Lighthouse** | `(eastCoastX - 20, seafrontZ + 0.08 * R)`, `tier` `1` (`N < 5`), `2` (`N < 20`), `3` (`N >= 20`) | Anchors the south-east cape where south and east coastlines meet |
| **Semantic Camera Anchors** | `citadel`, `royalBridge`, `harborMouth`, `canalHead`, `lighthouse`, `offshore`, `seafront`, `overview`, `macro` | Eliminates literal world coordinates from presets and episode storyboards |

### Grow-Only Waterfront Dressing and Water Simulation

1. **Immutable land plate, dynamic waterfront maturity:** For any recorded replay, `R` is solved once up front so districts never jump during scrubbing. Day-by-day expansion is expressed through `updateCoastGrowth(plan, source, day, footprint)`, which tracks a grow-only high-water mark per `WorldPlan` in a `WeakMap` (resetting cleanly on rewind or run switch):
   `fraction = max(previous, (day - 1) / 99, min(footprint / R, sqrt((day - 1) / 99)))`.
   Promenade extent, quay lamps, active piers, breakwater length, lighthouse tier, and ploughed farmland all scale from this fraction: Day 1 opens as a quiet jetty on bare sand; Day 100 stands as a working Mediterranean port.
2. **Unified water and three ship lanes:** Sea and canal share one extended water shader with shore-distance depth tinting (`0.5 * R` shallow turquoise to deep lapis), calm inner-harbor chop transitioning to offshore swell (`amplitude 0.16`, `wavelength 60+`) via `coastalWaterU()` and `coastalWaveEdge()` (`0..0.16` shoreline smoothing ramp), CPU-synchronized wave sampling for hull buoyancy, and three traffic lanes (`harbor-ships.ts`): offshore sea traders mooring at outer moles (synced to recorded trader events), canal barges lowering masts under bridges between `harborMouth` and `canalHead`, and decorative bay sailboats.
3. **Compatibility shim (`grid.ts`):** `riverCenterX`, `riverHalfWidth`, and `isInRiver` delegate straight to `plan.canalCenterX`, `plan.canalHalfWidth`, and `plan.isWater`, keeping roughly `145` legacy call sites intact while guaranteeing zero parcels or road vertices ever fall into water (`isWater(x, z, margin)` tests sea, east coast, canal channel, and canal-head basin).

### Verified Scale Solve Performance (`bench_render_budget.mjs`, `--runs=5`, `--expose-gc`)

| Team Size `N` | Radius `R` | Blocks | Parcels | Piers | Median Solve (`coastalPlan` + `buildCityRoadGraph`) | P95 Solve | Retained V8 Heap | Budget Gate |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `1` | `190.0` | `16` | `88` | `1` | `3.36 ms` | `3.54 ms` | `112.4 KB` | PASS |
| `5` | `251.8` | `54` | `285` | `2` | `7.19 ms` | `8.78 ms` | `293.1 KB` | PASS |
| `10` | `298.1` | `111` | `586` | `3` | `12.06 ms` | `22.21 ms` | `28.6 KB` | PASS |
| `20` | `363.6` | `219` | `1,122` | `4` | **`18.46 ms`** | `N/A` | `814.3 KB` | **PASS (`< 25 ms`)** |
| `50` | `493.6` | `559` | `3,017` | `7` | `46.40 ms` | `60.73 ms` | `3,785.5 KB` | PASS |
| `100` | `640.0` | `1,041` | `5,314` | `10` | **`72.67 ms`** | `N/A` | `7,118.9 KB` | **PASS (`< 120 ms`)** |
| `140` (`MAX_AGENTS`) | `731.6` (`R_used 733.6`) | `1,513` | `7,848` | `10` | **`175.02 ms`** | `N/A` | `4,911.0 KB` | **PASS (`< 250 ms`)** |

---

## 3. Atmospheric Skybox, Shared Cloud Field, and `32^3` Dawn LUT Pipeline

Project ERiDU's lighting stack (`materials.ts`, `living-city.ts`, `lut/dawn-luts.ts`) delivers Cities: Skylines atmospheric depth while maintaining a single compiled shader permutation across every preset switch.

### Physical Solar Disc and Analytic Mie Corona

Instead of a static environment photograph (whose baked sun fights dynamic shadows), the procedural sky dome renders three physically locked terms driven directly by `uSunDir`:

- **Limb-darkened HDR solar disc:** Angular radius `1.25 deg` below `20 deg` elevation (expanding to `1.6 deg` at the horizon for atmospheric refraction), narrowing to `0.9 deg` above `40 deg`. HDR emission runs `20x` to `40x` ambient sky radiance so ACES filmic tonemapping rolls the core cleanly into white-gold rather than clipping to flat grey. Never renders below the horizon plane.
- **Analytic Henyey-Greenstein Mie corona (`g = 0.76`):** Tinted by each preset's `sunHalo`, eliminating the need for a costly post-process bloom pass (`bloom: 0` across all five presets).
- **Azimuthal horizon glow:** Centered on the solar azimuth and amplified as elevation drops, feeding matching sun-glitter paths across the coastal water shader.

### Unified Perlin-Worley Cloud Field (`public/sky/cloud-field.png`)

To ensure every cloud puff casts its shadow directly beneath itself, both sky raymarching and terrain/building cloud-shadow sampling read one pre-generated, tiling `256 x 256` RGBA texture (`240,626` bytes, zero boot-time procedural generation cost):

- **Channel layout:** `R` = Perlin-Worley cumulus cell coverage (distinct puffs rather than uniform mist), `G` = edge erosion detail, `B` = high-altitude cirrus streaks, `A` = per-cell vertical thickness variation.
- **Cumulus raymarch slab:** World-anchored at altitude `y = 900` with cell tops spanning `y = 1020..1160`. View rays intersect the slab and march through world `(x, z) + wind * t`, computing density via `remap(R, 1 - uCloudCoverage, 1)` shaped by a flat-base, rounded-top vertical profile.
- **Interactive step guard (`uCloudSteps`):** Defaults to `<= 3` steps and automatically locks `uCloudSteps = 3` whenever `lowTierGpu`, `activeRenderTier === "interactive"`, or `interactionMoving` is true, skipping the 2-tap sun self-shadow (`if (uCloudSteps > 3)`). Static Studio stills and headless 4K renders (`"studio"` / `"cinema_4k"`) automatically step up to `uCloudSteps = 6` with 2-tap self-shadowing and early ray termination (`transmission < 0.008`). Above camera altitude `y = 650..850`, the deck fades out smoothly (`1.0 - smoothstep(650.0, 850.0, cameraPosition.y)`) so macro views keep ground shadows without obstructing the city.
- **Synchronized ground cloud shadows (`computeCloudShadowOffset`):** Every patched terrain and building material samples the exact same texture, scale, and wind vector offset along the sun ray from the slab base: `offset = - (sunDir.xz / sunDir.y) * 900`.
- **High cirrus deck:** Thin layer at altitude `2,400` from channel `B`, stretched along the wind at `0.35x` cumulus speed for parallax.

### Five Canonical Dawn Atmosphere Presets (`living-city.ts`)

Azimuth is measured clockwise from north (`90 deg` east, `180 deg` south), placing low suns over open south/east water. Legacy `?sky=` query parameters resolve silently via `resolveAtmospherePreset()` without breaking existing links.

| Preset ID | Display Label | Elevation / Azimuth | Sun Color / Int | Zenith / Horizon | Cloud Cov / Cirrus | Windows Lit | Primary Visual Role |
| --- | --- | --- | --- | --- | --- | ---: | --- |
| `dawn_rise` | **Dawn rise** | `7 deg` / `96 deg` | `#ffb27a` / `2.35` | `#2c3a66` / `#f3a878` | `0.30` / `0.55` | `40%` | Arrival match cut (`#ffd9a3 -> #e0703a` sun disc) and closing sunrises |
| `mediterranean_noon` | **Mediterranean noon** | `58 deg` / `168 deg` | `#fff4e0` / `3.20` | `#3f7fd0` / `#cfe3f2` | `0.22` / `0.15` | `0%` | Crisp midday architectural clarity and monument construction |
| `golden_harbor` | **Golden harbor** (default) | `18 deg` / `232 deg` | `#ffe1ae` / `3.48` | `#4a6ea8` / `#f6cf9c` | `0.38` / `0.35` | `10%` | Default Home seafront hero look and warm industrial growth |
| `nordic_crisp` | **Nordic crisp** | `34 deg` / `150 deg` | `#f4f8ff` / `2.90` | `#3a6fb8` / `#dbe7f0` | `0.48` / `0.10` | `0%` | Analytical instrument lighting for policies, trade, and research figures |
| `synthwave_dawn` | **Synthwave Dawn** | `4.5 deg` / `212 deg` | `#e58a5c` / `1.50` | `#241a4a` / `#e8845e` | `0.26` / `0.60` | `85%` | Pre-dawn indigo and warm amber for zero-wake nights and Act II stillness |

### Procedural `32^3` Dawn 3D LUT Pipeline (`lut/dawn-luts.ts`) and Zero-Leak Switching

Fused with ACES filmic tonemapping and uniform-driven grading (`shadowTint`, `highlightTint`, `contrast`, `contrastPivot`, `saturation`, `vibrance`, `terracottaRichness`, `microContrast`), the post-grade binds an always-active `32 x 32 x 32` 3D LUT slot encoded as a standard WebGL 2D horizontal strip (`1024 x 32` RGBA `Uint8Array`, `131,072` bytes per look, `LinearFilter`, `ClampToEdgeWrapping`, pixel index `x = bIdx * 32 + rIdx`, `y = gIdx`):

- `identity_32`: Exact 1:1 linear pass-through reference.
- `dawn_archival_film`: Monotonic Kodachrome-like highlight shoulder (`toeLift 0.014`, `contrast 0.16`, `shoulderSoftness 0.08`), warm parchment-limestone midtones, and selective lapis blue clarity boost.
- `golden_harbor_cinema`: Blue-violet shadow lift (`#2a2f4a`), warm amber sea-glint highlights (`#ffe0b3`), and selective terracotta facade richness.
- `synthwave_dawn`: Deep pre-dawn indigo shadows (`#121826`) rising into Dawn Orange (`#f08a45`) highlights with an explicit mathematical **anti-magenta guard** (`magentaExcess = max(0, min(r, b) - g - 0.06)`) pulling excess blue toward green so lighting stays strictly amber-and-indigo, never neon magenta.

**Zero-recompilation guarantee:** Switching presets tweens lighting and grade uniforms over `600 ms`, slerps solar direction over `1,200 ms` with a single end-of-tween shadow rebake, cross-fades A/B LUT texture slots, and **never sets `material.needsUpdate = true`**. Runtime verification via `gpu-budget-monitor.ts` (zero-allocation fixed `Float64Array`/`Uint32Array`/`Int32Array` ring buffers exporting `window.__ERIDU_PERF__`) enforces `deltaPrograms === 0` and worst switch frame `<= 50 ms` across 20 consecutive preset switches. Living City ambient VFX (`living-city.ts`: chimney plumes, articulated V-wing harbor gulls/swallows, river sun-glint sparkles, fountain mist, golden sun motes, market pennants, and window lanterns) run 100% on the GPU in **7 instanced draw calls** with one shared `uTime` uniform write per frame.

---

## 4. Single-Timeline WAAPI Compositor Arrival (`src/arrival.ts`)

Early v12.0 builds suffered visible sunrise pulsing and main-thread stalls because each progress update re-committed 21 CSS custom properties on `#arrival`, forced synchronous layout via `getBoundingClientRect()`, ran three unsynchronized clocks (speculative sun glide vs stepped beams/labels), executed a JS Beat 2 dissolve loop during WebGL shader compilation, and swapped Google Fonts mid-paint.

### Single-Clock Compositor Architecture

`viewer/src/arrival.ts` solves every stutter source structurally:

1. **15 compositor-locked WAAPI timelines:** On `beginArrival()`, the rig constructs `15` Web Animations API animations (`.arrival-sun-svg`, `.arrival-sun-corona`, `.arrival-dawn-band`, `.arrival-horizon-line--l`, `.arrival-horizon-line--r`, `.sun-ray-1..5`, `#skyline-lit-1..4`, `#skyline-lantern`), each spanning `TIMELINE_DURATION_MS = 1000` (`0..100%` progress), animating **strictly `transform` and `opacity`** (`fill: "both"`), with **zero** CSS custom-property writes on `#arrival`.
2. **Smooth rate steering (never restart eases):** Six weighted boot tracks drive truth progress (`ARRIVAL_TRACK_BASE = 0.06`, `catalog: 0.04`, `data: 0.14`, `scene: 0.24`, `city: 0.22`, `shaders: 0.22`, `firstFrame: 0.08`). A single `requestAnimationFrame` loop computes `computeGlideTarget()` (eases 60% toward the next phase ceiling `[0.10, 0.24, 0.48, 0.70, 0.92, 1.0]` using learned per-phase durations persisted in `localStorage` key `eridu:boot-phase-ms`) and steers all 15 animations continuously via `updatePlaybackRate()` with `CHASE_TIME_CONSTANT_SEC = 0.35`. Because the compositor maintains playback velocity independently, the sunrise stays smooth even during transient main-thread tasks, never moves backward, and never reaches `100%` before the real first WebGL frame.
3. **Truthful label binding and minimal DOM work:** Both percentage readouts (`font-variant-numeric: tabular-nums`, `min-width: 4ch`) and `aria-valuenow` read directly from `master.currentTime`, guaranteeing `<= 1%` drift between drawn horizon progress and numeric display. Status strings (`Surveying the coast` -> `Opening the chronicles` -> `Raising the city` -> `First light over Eridu`) cross-fade over `STATUS_CROSSFADE_MS = 160` as the sole DOM write.
4. **Resilience and graceful escape hatches:** A `STALL_WATCHDOG_MS = 12_000` timer surfaces a recovery *"Try again"* control if no track advances; lazy chunk imports retry automatically via `importChunkWithRetry()`; clicking **Skip** plays a clean `SKIP_FADE_MS = 180` compositor opacity fade rather than a 1-tick hard cut; and `arrivalStartedOnce` ensures the full-screen veil runs at most once per page session.
5. **Beat 2 frame-accurate handoff and solar match cut:** `finishArrival()` waits strictly for **two consecutive `< 20 ms` presented frames**, then dissolves all 7 overlay layers via compositor opacity animations (`PEAK_HOLD_SEC = 0.25s`, `VEIL_REVEAL_SEC = 0.70s`, `WORDMARK_FADE_SEC = 0.45s`), replaces the legacy `mix-blend-mode` DOM wash with an in-scene grade uniform (`uFirstLight` `1 -> 0` over `1.4s`), and defers secondary view warm-ups (`precompileViews()`) until `300 ms` after `arrivalComplete`. Under `Dawn Rise`, the camera opens with the HDR solar disc aligned within `<= 3 px` of the Arrival sun (`56vh` horizon), then cranes over `6s` into the Golden Harbor Home composition. Under `prefers-reduced-motion: reduce`, loading timelines pause cleanly, reveal delays collapse to `0`, and dissolves use `REDUCED_REVEAL_SEC`.
6. **Build-time version stamp and SVG layer audit:** Vite's `transformIndexHtml` generates the inline stroke-glyph version stamp directly from `package.json` so it paints at `0 ms` without manual SVG edits. `arrival-compositor.test.ts` (`5/5` Vitest PASS) additionally runs `auditArrivalMarkupLayers()` to flag interior `<svg>` children needing HTML-level `<svg>` hoisting for Chromium/Edge `cc::Layer` promotion.

---

## 5. Five-Room Persistent-WebGL SPA Architecture (`platform/`, `share-link.ts`, `platform-seo.ts`)

`viewer/src/prototype/platform/` organizes the entire experience into five screens sharing one live WebGL canvas without ballooning `index.tsx`:

| Room | Route | Primary Modules | Architectural Role |
| --- | --- | --- | --- |
| **1 Home** | `/` or `?screen=home` | `home-door.tsx`, `platform-manifest.ts` | Pins hero run (`astra-castle-n20-02`, Day 100, Golden Harbor, 90s gentle seafront drift) leaving `>= 60%` open canvas beside a `<= 440px` parchment sheet; pointer drag or wheel scroll fades the sheet in `240 ms` straight into Explore without resetting the camera |
| **2 Watch** | `?screen=watch&ep=1&ch=1&t=0` | `screens.ts` (`useEpisodeRoom`), `episode/episode-engine.ts`, `episode-player.tsx`, `episode-shelf.tsx` | 2.39:1 ink letterbox framing over the live world; single master clock (syncing to audio `currentTime` when a voice stem is attached, or `performance.now()` otherwise); `useEpisodeRoom` isolates 60fps progress inside the player so only shot changes, day ticks, and whole-second URL checkpoints cross into the main viewer; **Step inside this moment** pauses playback, stores pose + `from=ep1.3@41`, retracts letterbox bars in `320 ms`, and unlocks orbit with zero auto-resume timer; **Resume episode** glides back in `400 ms` |
| **3 Explore** | `?screen=explore` or legacy `?run=...` | `index.tsx`, `layer-sheet.ts`, `cards/`, `ui/` | Full observatory: 8 lenses (`City`, `Agents`, `Policies`, `Signals`, `Trade`, `Awake`, `Score`, `Custom`), west lens rail, east `368px` selection folio, south timeline deck, Curtain split, Economy ledger, Branch Atlas |
| **4 Research** | `?screen=research` | `research/research-screen.tsx`, `model-cards-data.ts`, `regime-explorer.tsx`, `figures/` | `62%` right-hand archival sheet (`>= 1100px`) over the grade-dimmed live city (`exposure -0.25`, `saturation -0.2`, zero DOM scrim); 7 empirical figure doors, 9 grounded Model Cards, interactive SVG figures, and 179-run Regime Explorer where every data point opens its city |
| **5 Studio** | `?screen=studio` | `studio/studio-screen.tsx`, `episode/director-cue-strip.tsx`, `assets/coastal-blueprints/` | Archival index over the active live shot exposing Director, Blueprint Studio (including 6 Dawn coastal landmark blueprints), City Craft, Photo Mode, New Run Studio, and the live 4K render CLI builder |

### Responsive Parity, Fast-Start Loading, URLs, and SEO

- **Desktop vs. narrow viewports (`900px` breakpoint):** At `>= 900px`, a `44px` north bar hosts the sun mark + `Open Eridu` (`Newsreader 17px`), four sentence-case room links (`Watch`, `Explore`, `Research`, `Studio`, `Inter 13px / 500`, `2px` Dawn Orange active underline, `g` then `w/e/r/s` keys), context chip, Share, Sound, and Theme. Below `900px`, navigation moves to a persistent `56px` (+ safe area) bottom tab bar with zero hamburger menus; Home caps at `56vh`; and Explore's **Lens** trigger opens a `2 x 4` lens grid + **More views** sheet putting every deep view within two taps at `390px` with `>= 44px` touch targets.
- **Progressive Episode 1 fast-start (`platform-manifest.ts`):** Because a full 100-day raw snapshot archive is large (Day 100 alone is `15 MB` uncompressed), `loadPlatformDay()` intercepts Episode 1 keyframes (`18` days listed in `ep1-chapters-index.json`) from a compact gzipped sparse bundle (`public/episodes/ep1-faststart.epack`, `2,305,426` bytes, SHA-verified), falling through seamlessly to full replay packs or local archives for arbitrary day scrubbing.
- **Canonical URL and Metadata Contracts:** `share-link.ts` strictly validates all 14 query keys (`screen`, `ep`, `ch`, `t`, `from`, `run`, `era`, `day`, `lens`, `sky`, `follow`, `pose`, `beat`, `curtain`), rejecting free-text prose in `beat=` while preserving backward compatibility for legacy `?run=` and `?sky=` links. `platform-seo.ts` (`13/13` Vitest PASS) resolves absolute HTTP(S) canonical URLs, Open Graph tags (`og-{home,ep1,research,explore}.{svg,png}` at `1200 x 630`), Twitter cards, and XSS-escaped Schema.org JSON-LD (`Organization`, `WebSite`, `SoftwareApplication`, `VideoObject`/`Episode`, `Dataset`) across all five routes.

---

## 6. Tactile 5:7 Agent Player Cards and Citizens Deck (`viewer/src/prototype/cards/`)

To eliminate "card soup" while giving every autonomous citizen tactile presence, `DESIGN.md` v2.0 establishes a **single-card rule**: the 5:7 **Agent Player Card** is the sole card pattern in the application.

### Full (`344 x 482`) and Compact (`220 x 308`) Card Architecture

Implemented across `player-card.tsx`, `roster-gallery.tsx`, `inventory-tray.tsx`, `district-plan.tsx`, and `card-model.ts`:

| Card Zone | Full Height | Implementation Details |
| --- | ---: | --- |
| **1. Crest** | `56 px` | Monochrome house emblem SVG (`stage/house-emblems.ts`) tinted via `--house` CSS custom property, `Newsreader 22px` citizen nickname, sentence-case behavioral archetype, tabular rank (`3 of 20`), and semantic state marker (`<StateGlyph>` + label: `Awake` sun in Dawn Orange, `Automated` cog in Lapis, `Asleep` moon at `50%` ink, `Removed / Rules running` in Kiln Vermilion during Act II) |
| **2. District Plan Portrait** | `150 px` | Lazy-loaded (`React.lazy` / `Suspense`) real top-down architectural parcel plan (`<DistrictPlan>` in `district-plan.tsx`) plotting that agent's actual day-specific parcels in house pigment over parchment with hairline roads and marked home parcel |
| **3. Four Comparable Stats** | `96 px` | Four tabular mono rows with proportional `4px` bars: `Wealth share` (`wealth / cityWealth`), `Workforce` (`workers`), `Automation` (policy-driven share of today's applied actions), and `Policy throughput` (`firingsToday of policyCount`) |
| **4. 10-Good Inventory Tray** | `108 px` | `<InventoryTray>` (`inventory-tray.tsx`) `5 x 2` grid (`56 x 48` tiles) ordered strictly as economic chains (`Grain -> Bread`, `Flax -> Cloth`, `Timber -> Furniture`, `Clay -> Bricks`, `Wine`, `Coin`) using custom `24px`, `1.5px`-stroke `<GoodIcon>` SVGs (`assets/icons/goods-icons.tsx`). Draws a lapis surplus up-tick strictly when `listings[good].remaining > 0` and a vermilion shortage down-tick strictly when zero stock meets active consumer buildings or recorded refusals. Zero-stock tiles dim to `35%` |
| **5. Signature Policies** | `44 px` | Top 3 policies ranked by firings; defers 10-day historical window fetch (`policyWindow`) by `350 ms` via `AbortController` so rapid scrubbing never stalls, displaying humanized sentence-case titles plus a cross-agent link glyph (`crossesHouses`) |
| **6. Direct Actions** | `44 px` | Four hairline buttons: `Follow in 3D` (`aria-pressed`), `Policies`, `Messages`, and `Full folio` |

- **Two entry paths, one component:** Clicking any district in 3D docks `FocusedPlayerCard` at the top of the `368px` East folio directly above the existing `Activity`, `Policies`, `Messages`, and `Assets` tabs, binding capture-phase `ArrowLeft` / `ArrowRight` rank stepping that stops cleanly at rank `1` and rank `N`. Pressing `G` opens `RosterGallery` (**Citizens**), rendering `220 x 308` compact cards (`5` columns at `1440px`, `2` columns at `390px`) with Crest, Portrait, Wealth bar, and top 3 commodity holdings, plus sort/filter controls (`Rank`, `Wealth`, `Workforce`, `Automation`, `Fired today`). Cards enter with a restrained `220 ms` `8px` rise (`2px` hover lift, `300 ms` day-tick numeric roll, zero card flips, tilts, or pulsing dots).

---

## 7. Procedural Dawn Web Audio Synthesizer and Offline Soundtrack DSP

Audio in Project ERiDU (`soundscape.ts`, `dawn-sting.ts`, `scripts/render-ep1-soundtrack.mjs`) fulfills the creative direction *"nostalgia for a civilization that hasn't happened yet"* with zero third-party samples or copyright exposure.

### Browser Web Audio Engine (`soundscape.ts` and `dawn-sting.ts`)

- **Strict privacy and silence invariants:** `isMuted()` defaults strictly to `true`; **zero `AudioContext`** is instantiated until the visitor explicitly unmutes (`M` key or top-bar Sound toggle). Missing Web Audio or DOM globals in SSR/Node/Vitest degrade silently while maintaining full state transitions (`19/19` audio unit tests passing).
- **Harmonic and signal architecture:** Original `84 BPM` nostalgic dreamwave progression (`Dm9 -> Bbmaj9 -> Fmaj7 -> C6/9` during active Act I; sparse suspended `Dsus2(add11) -> Bbmaj7(#11) -> Fadd9 -> Am7(11)` during Act II; luminous `Dmaj9` Dawn end-card resolution) routed through warm low-pass analog pads, stereo ping-pong tape delay, deterministic Mulberry32 PRNG coastal air wash (`makeSeededNoiseBuffer`), and a `-1 dBTP` ceiling limiter.
- **Five adaptive mode profiles (`MODE_PROFILES`):**

| Mode | Pad Gain / Cutoff | Bass Gain | Shimmer Gain | Clockwork Gain | Harbor Air | Acoustic Intent |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| `arrival` | `0.24` / `960 Hz` | `0.00` | `0.18` | `0.00` | `0.022` | Smooth rising horizon pad swell |
| `home` | `0.21` / `920 Hz` | `0.00` | `0.22` | `0.00` | `0.028` | Warm sunlit coastal harbor bed |
| `act1` | `0.23` / `1120 Hz` | `0.24` | `0.28` | `0.00` | `0.026` | Breathing chords + muted 84 BPM analog 8th-note bass pulse |
| `act2` | `0.19` / `690 Hz` | **`0.00`** | `0.12` | **`0.24`** | `0.016` | Bass recedes completely to zero; sparse chord bed + quiet clockwork escapement ticks |
| `episode` | `0.16` / `860 Hz` | `0.11` | `0.16` | `0.00` | `0.018` | Ducked documentary bed leaving clean headroom for narration and cues |

- Each of the five Dawn atmosphere presets scales filter cutoff, tape-delay wet/feedback, bass weight, harbor air, and shimmer via `ATMOSPHERE_TUNINGS`, complemented by four milestone cues (`dawn`, `chapter`, `monument`, `shutoff`).

### Deterministic Offline Soundtrack Renderer (`scripts/render-ep1-soundtrack.mjs`)

For offline YouTube 4K mastering, `viewer/scripts/render-ep1-soundtrack.mjs` implements the identical Dawn Dreamwave musical arc in pure, zero-dependency Node.js DSP:

- Precomputes `4096`-sample band-limited warm analog wavetables (`sine`, Lanczos-smoothed 10-harmonic `warmSaw`, odd-harmonic `triangle` for zero aliasing), 2-pole state-variable lowpass filters, dual-tap ping-pong stereo tape delay, Mulberry32 seeded PRNG (`DEFAULT_SEED = 0x51a7e2`), and soft tape saturation / `-1 dBFS` limiting.
- Syncs 1:1 to Episode 1's 6 chapter timestamps (`420s`, producing an exact `74,088,044`-byte `44.1 kHz` 16-bit stereo PCM RIFF WAV; verified 5-second preview builds in `0.86s` at `882,044` bytes with unit tests proving Act I bass activity -> Act II `bassRms === 0` with `clockRms > 0` -> click-free Dawn `Dmaj9` fade).

---

## 8. Deterministic 4K CDP Cinema Pipeline and Verification Gates

Real-time screen capture drops frames whenever a 65,000-building city sweeps across a 4K viewport. Project ERiDU replaces screen recording with a deterministic frame-by-frame headless Chromium DevTools Protocol (CDP) pipeline (`viewer/scripts/render-episode-4k.mjs` + `viewer/src/prototype/cinema-api.ts` + `.agents/skills/eridu-cinema-render/SKILL.md`).

### Unified Manifest Contract (`EpisodeManifestV1` and `EriduStoryboardV1`)

Both the live Watch player and offline 4K renderer consume the exact same JSON schema (`ep1.json`, `ep2.json`, `ep3.json`, `catalog.json`):

- Every chapter embeds `StoryboardShot[]` using semantic `WorldPlan` camera anchors (`citadel`, `harborMouth`, `canalHead`, `lighthouse`, `offshore`, `seat:<id>`, `monument:<kind>`) rather than brittle coordinates.
- Every subtitle carries `vo: { id, startSec, endSec }` and enforces the `<= 2 lines x 46 chars` (`<= 92` characters) Watch HUD budget via `scripts/export-episode-captions.mjs` (emitting synchronized `.vtt` tracks and `-cue-sheet.csv` spreadsheets).

### Deterministic Frame-Step Execution (`render-episode-4k.mjs`)

1. **Plan validation (`--dry-run`):** Parses CLI flags (`--preset 1080p|4k`, `--fps 24|30|60`, `--chapter`, `--start`, `--end`, `--vtt`, `--burn-subtitles`, `--audio`, `--prores`, `--frames-only`), resolves exact frame ranges (`420s x 30fps = 12,600` frames for Ep 1; `360s x 30fps = 10,800` frames for Ep 2/Ep 3), auto-detects Edge/Chrome and `ffmpeg`, and prints the full render plan before spending GPU time.
2. **Headless CDP capture:** Spawns `vite preview` (or attaches via `--url`), launches headless Edge/Chrome over native Node 24 WebSockets (zero Puppeteer/Playwright runtime dependency), configures viewport emulation (`1920 x 1080` at `dpr: 1` for `1080p`, or CSS `1920 x 1080` at `dpr: 2` for native `3840 x 2160` 4K so `1px` archival hairlines and typography render razor-sharp), forces `cinema_4k` 6-step volumetric clouds, disables CSS transitions, precompiles shaders, and steps `window.__ERIDU_CINEMA__.seekFrame(i)` (`t = i / fps`) deterministically while saving lossless `frames/frame_%06d.png`.
3. **Mastering:** Invokes `ffmpeg` to stitch lossless PNGs with optional `--audio` stems and optional burned captions into either YouTube-ready H.264 (`libx264 -preset slow -crf 14 -pix_fmt yuv420p -c:a aac -b:a 256k -movflags +faststart`) or Apple ProRes 422 HQ (`.mov` via `--prores`).

### Automated Release and Archive Verification Stack

| Verification Gate | Command / Module | What It Locks |
| --- | --- | --- |
| **Episode Archive Truth** | `node scripts/verify-episode.mjs public/episodes/ep1.json` (plus `ep2.json` / `ep3.json`) | Recomputes every quote, event ID, building/policy tally, doubling day, and sibling score against raw observer exports (`69/69` Ep 1, `77/77` Ep 2, `74/74` Ep 3, `25/25` Catalog) |
| **Public Release Hygiene** | `node scripts/validate-public-release.mjs` | Scans `280+` viewer files enforcing zero retired spellings/accents/lighting labels, zero leaked paths, absolute HTTPS OG URLs, and binary validity of `cloud-field.png`, `.epack`, `.vtt`, `.csv`, and `1200 x 630` OG assets |
| **Scale, Arrival, and GPU Budgets** | `src/prototype/perf/` (`s7-scale-budget`, `arrival-compositor`, `gpu-budget-monitor`) | `17/17` Vitest tests locking `R(N, rho)` solve budgets (`N=1..140`), `uCloudSteps <= 3` interactive guards, 15 WAAPI timelines, Beat 2 2-frame gate, and `deltaPrograms === 0` across preset switches |
| **SEO, Deep Links, and Corpus Parity** | `platform-seo.test.ts`, `share-link.test.ts`, `model-cards-data.test.ts`, `regime-explorer.test.tsx` | Locks exact `199 / 149 / 50 / 179 / 4 / 9 / 7` counts, absolute URLs, XSS-safe JSON-LD, and strict `beat=` validation |
