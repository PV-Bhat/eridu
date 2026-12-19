# Open Eridu Standalone Launch Kit (Project ERiDU v12.3.4)

This blueprint prepares **Open Eridu** for launch on its own standalone domain, hosting **Project ERiDU** (`v12.3.4`). Every number in this document comes directly from the shipped platform corpus (`viewer/public/corpus/eridu-all-runs-corpus.json`, locked in `corpus-facts.ts` and `model-cards-data.ts`) and the verified Episode 1 manifest (`viewer/public/episodes/ep1.json`, 69/69 archive checks passing).

---

## 1. Platform Thesis and Brand Architecture

### Two Names, One Universe

| Name | Role | Audience | Core Promise |
| --- | --- | --- | --- |
| **Open Eridu** | The public platform, archive, and research observatory | Researchers, AI labs, educators, developers, creators | Inspect how populations of AI agents coordinate, automate, and leave durable institutions behind |
| **Project ERiDU** | The interactive 3D world and episodic documentary series | General viewers, strategy players, filmmakers, curious visitors | Witness an artificial civilization build itself, then step inside the evidence |

**Copy and naming rules:**

- Always write **Open Eridu** as two words in title case for the platform.
- Always write **Project ERiDU** with a lowercase `i` for the experience. The lowercase `i` carries the rising sun dot in the wordmark.
- Never merge the platform name into a single word or use all-caps UI labels. All interface controls, room names, evidence labels, and captions use sentence case, keeping only proper names and the locked wordmark capitalized.
- **Standalone naming context:** Because an unrelated hardware networking company already operates under the bare name "Eridu," using **Open Eridu** for the public platform and **Project ERiDU** for the interactive experience gives the initiative a distinct, defensible identity grounded in open scientific inspection and ongoing creative authorship.

### The Core Tagline and Creative Thesis

- **Tagline:** *A hundred days of intelligence. Three hundred days of consequence.*
- **Platform descriptor:** *An observatory for machine civilization.*
- **Design thesis:** *Warm world, exact instrument.* The 3D coastal city is warm, sunlit, and alive (terracotta roofs, limestone quays, open sea, moving carts and ships). Every overlay drawn on top is quiet, thin, and exact (1px hairlines, tabular numbers, one Dawn Orange action fill per screen). Only the sun is allowed to glow.
- **Emotional direction:** *Nostalgia for a civilization that hasn't happened yet.*

### Why Dawn: The End of Humanity's First Night

Dawn is both the visual signature and the conceptual backbone of Open Eridu.

1. **The engineering origin:** Early iterations of the economic simulator copied biological time, cycling through daytime work rounds and closed evening rounds. Archived telemetry showed 517 of 733 wakes (71%) occurring while the market was closed. Removing compulsory night from the simulation clock and replacing it with individual opt-in sleep separated the availability of intelligence from the continuity of civilization. Once agents could sleep while their written rules kept trading and building, it became natural to ask what happens if every mind goes quiet permanently on Day 100.
2. **The first sunrise (knowledge):** For most of human history, knowledge has grown like small fires carried into a dark forest, one scholar pushing a boundary by a few steps at a time. Abundant, networked machine intelligence changes those lighting conditions, revealing structures across entire fields at once.
3. **The second sunrise (human legibility):** Faster machine organizations can outrun human attention, creating a new kind of darkness where biological observers cannot follow what happened between two human decisions. Open Eridu slows machine civilization down to human comprehension speed by giving every economic event, policy, message, and trajectory a shared spatial address.

### Verified Corpus Baseline (v12.3.4 Launch Freeze)

Every surface on the site (Home, Branch Atlas, Findings, and Model Cards) pulls from one canonical module (`corpus-facts.ts`) so counts never disagree:

- **199** complete 100-day worlds (`149` standard collective framing, `50` cooperative-contribution framing)
- **179** autonomous Act II continuations (Days 100 to 400, 0 model calls)
- **4** frontier AI laboratories (`OpenAI`, `Google DeepMind`, `Anthropic`, `Thinking Machines`)
- **9** benchmarked models in the launch corpus (`GPT-6.2 Astra`, `GPT-6.2 Sol`, `Gemini 4 Neon`, `Gemini 4 Hydrogen`, `Claude Fable 5.2`, `GPT-6.1 Terra`, `Claude Opus 5.5`, `Inkling 2 Mini`, `Inkling 2 Small`), backed by an exact model-ID lookup table ready for incoming releases such as `GPT-6.3 Astra` without version mislabelling
- **7** empirical research figures (Chapters 00 through 06)
- **Act II dynamical regimes (n=179):** `12` accelerating, `136` near-linear, `26` decelerating, `4` stalled, `1` reversal
- **Peak Act II continuation in shipped corpus:** `189.33x` (`astra-castle-n3-02`, Day 400)
- **Featured Episode 1:** *The Minds Went Quiet* (`astra-castle-n20-02`, GPT-6.2 Astra, 20 agents, 400 days, 7 minutes, `69/69` verified archive checks)

---

## 2. Standalone Domain and Information Architecture

### Recommended Domain and Hosting Posture

- **Primary production domain:** `https://openeridu.org` (recommended canonical origin for a public research platform and open archive; configure `https://projecteridu.com` or `https://openeridu.com` as permanent 301 redirects if registered so every social and video link lands on one canonical host).
- **Zero third-party runtime dependencies:** Self-host all three font families (`Newsreader`, `Inter`, `IBM Plex Mono`) as local WOFF2 assets and serve all procedural sky textures (`cloud-field.png`), icons, corpus JSON, and Episode 1 progressive `.epack` bundles from the same origin. Zero third-party font or CDN requests on first paint.
- **Persistent WebGL canvas:** The 3D coastal scene mounts once and never unmounts when switching rooms. Transitions use a 2px Dawn Orange hairline instead of re-running the full arrival screen.

### Five Rooms, One City

| Room | URL Route | Desktop Layout (>= 900px) | Purpose and Key Affordances |
| --- | --- | --- | --- |
| **0 Arrival** | Initial load veil | Full-screen compositor-locked sunrise over two-flank horizon (`56vh`) | Rising sun, build-stamped version (`v12.3.4`), `project` over `ERiDU`, dual edge percentage indicators, match cut from logo sun to Dawn Rise coastal sun |
| **1 Home** | `/` or `?screen=home` | Live Day 100 coastal harbor (`>= 60%` open canvas) + bottom-left parchment sheet (max `440px` wide) | Front door featuring lockup, tagline, Episode 1 card with the screen's single Dawn Orange button (**Watch Episode 1**), and three `44px` door rows; dragging or scrolling the city fades the sheet (`240ms`) straight into Explore |
| **2 Watch** | `?screen=watch&ep=1&ch=1&t=0` | 2.39:1 ink letterbox framing over the live coastal world | 7-minute interactive episode player with Newsreader subtitle rail, at most 3 clickable evidence chips, 6 proportional Dawn Orange chapter segments, **Step inside this moment** (zero auto-resume timer), **Resume episode** pill, and sunrise End Card |
| **3 Explore** | `?screen=explore` or any legacy `?run=...` URL | West lens bar, east `368px` selection folio, south timeline deck | Full 3D observatory: 8 lenses (`City`, `Agents`, `Policies`, `Signals`, `Trade`, `Awake`, `Score`, `Custom`), 5:7 Agent Player Card, Citizens roster (`G` key), Curtain split, Economy ledger, Branch Atlas, Share and Cite |
| **4 Research** | `?screen=research` | Right-hand archival sheet (`62%` width at `>= 1100px`) over grade-dimmed live city (zero DOM scrim) | Landing list of the 7 empirical figure questions (Chapters 00 to 06) plus 9 grounded Model Cards with lab filter, N=20 retention metrics, Act II regime bars, and "Open its cities" links |
| **5 Studio** | `?screen=studio` | Archival tool index + live camera/atmosphere readout ledger over active shot | Direct entry to Director, Blueprint Studio, City Craft, Photo Mode, and New Run Studio; pairs with offline 4K rendering via `window.__ERIDU_CINEMA__` |

### Navigation Chrome and Mobile Parity

- **Desktop North Bar (`44px`):**
  - Left: Sun mark + `Open Eridu` (`Newsreader 17px`). Clicking returns Home.
  - Center: Four-room switcher (`Watch`, `Explore`, `Research`, `Studio`) in `Inter 13px / 500`, sentence case. Active room uses full ink with a `2px` Dawn Orange underline; inactive rooms sit at `62%` ink. Keyboard navigation: press `G` then `W`, `E`, `R`, or `S` (`Shift+G` or standalone `G` opens Citizens).
  - Right: Context chip (opens Branch Atlas in Explore; shows episode and chapter in Watch), Share, Sound (muted by default), Theme toggle.
  - Auto-hide in Watch after `2.5s` of pointer stillness while keeping subtitles and chapter numbers visible.
- **Narrow Viewports (`< 900px`):**
  - Persistent `56px` bottom tab bar (+ safe area) carrying all four rooms with icon and label. Nothing is hidden behind a hamburger menu.
  - Home sheet docks as a bottom sheet capped at `56vh` above the tab bar.
  - Explore exposes a `Lens` trigger opening a `2x4` grid of all eight lenses plus a "More views" list (`Policy web`, `Trade web`, `Board`, `Messages`, `Economy`, `Curtain split`, `Findings`), putting every deep view within two taps at `390px` width.
  - Agent Player Cards and Branch Atlas open as full-height page-scroll sheets with zero nested scroll traps and minimum `44px` touch targets.

### Canonical Deep-Link URL Contract (`share-link.ts`)

Every number, chart point, and documentary beat is a direct link into the underlying simulation state:

| Parameter | Format / Values | Behavior |
| --- | --- | --- |
| `screen` | `home`, `watch`, `explore`, `research`, `studio` | Selects active room. Bare URL opens Home. Any URL with `run=` and no `screen=` opens Explore so older links stay intact. |
| `ep`, `ch`, `t` | Positive ints `ep`, `ch`; non-negative seconds `t` | Opens Watch at the exact episode, chapter (`1` to `6`), and chapter-local second (`t`). |
| `from` | Token e.g. `ep1.3@41` | Preserves Episode breadcrumb when a visitor steps inside Explore so Resume returns within one frame. |
| `run` | Corpus run ID e.g. `astra-castle-n20-02` | Loads the specified civilization (`city=` accepted as legacy alias). |
| `era`, `day` | `act1` or `act2`; day `1` to `400` | Sets Act I or Act II (`era=machine` and `act=2` supported as legacy aliases; days above `100` auto-resolve to `act2`). |
| `lens` | `city`, `agents`, `policies`, `signals`, `trade`, `awake`, `score`, `custom` | Activates the requested analytical layer (`view=` accepted as legacy alias). |
| `curtain` | `<rightLens>:<ratio>` e.g. `awake:0.5` | Opens side-by-side Curtain split comparing City against the specified right-hand lens. |
| `follow` | Seat token e.g. `Agent-14` | Selects and tracks the agent (`seat=` and `agent=` accepted as legacy aliases). |
| `beat` | Verified event ID token e.g. `d43:e93` | Highlights a recorded ledger event. Free-text prose is rejected strictly by validation. |
| `sky` | `dawn_rise`, `mediterranean_noon`, `golden_harbor`, `nordic_crisp`, `synthwave_dawn` | Applies the lighting preset. Legacy `?sky=` parameter names resolve silently without breaking shared links. |
| `pose` | 6-value camera coordinate token | Restores an exact camera framing when no seat is followed. |

### Evidence Honesty and Single-Card Discipline

- **Act II transparency:** Whenever the timeline crosses Day 100 into Act II, every surface states plainly that the 3D city geometry and transfer ledger reflect Day 100 while Days 101 to 400 record the score trajectory only.
  - Trade panel notice: *"Transfers shown are from Day 100, the last day recorded. Days 101 to 400 record the score only."*
  - Curtain split tags: *"City · as built Day 100"* and *"{Lens} · Day 100 record"*.
  - Episode 1 Chapter 6 standing chip: *"City shown as built on Day 100. After that, only the score is recorded."*
- **Single-card rule:** The 5:7 **Agent Player Card** (`344 x 482` full in the `368px` east folio; `220 x 308` compact in Citizens) is the sole card pattern in the interface. It displays house crest, name, archetype, rank, state marker (`Awake`, `Automated`, `Asleep`, `Removed / Rules running`), a real top-down parcel plan of that agent's district, four comparable stats, the 10-good production inventory tray (`Grain -> Bread`, `Flax -> Cloth`, `Timber -> Furniture`, `Clay -> Bricks`, `Wine`, `Coin`) with surplus/shortage ticks drawn strictly from recorded listings and refusals, top three signature policies, and direct inspector actions.

---

## 3. Dawn Visual and Audio Identity Summary

### Unified Color Palette (`DESIGN.md` and `tokens.css`)

| Token | Archival Parchment (Light Default) | Nocturnal Folio (Dark) | Usage Rule |
| --- | --- | --- | --- |
| `--bg` | `#f5efe3` | `#121826` | Page background; dark background matches Arrival navy sky |
| `--surface` | `#faf6ee` | `#182033` | Sheets, folios, player cards, controls |
| `--ink` | `#1e1914` | `#f3ede6` | Primary text and line art |
| `--hairline` | `rgba(30, 25, 20, 0.14)` | `rgba(243, 237, 230, 0.14)` | All `1px` borders; corners `2px` to `4px`, hard cap `6px`; zero pills |
| `--dawn-orange` | `#f08a45` | `#f08a45` | Sun mark, progress bar, active room underline, and one primary fill per screen (dark `#1e1914` text on fill) |
| `--dawn-ink` | `#b4541c` | `#ffb46b` | Warm text emphasis where contrast meets WCAG AA (`>= 4.5:1`) |
| `--lapis` | `#24476e` | `#7ea6cf` | Links, focus rings, selection, active listings, data emphasis |
| `--vermilion` | `#994226` | `#d47652` | Kiln Vermilion reserved strictly for Act II markers and recorded shortages |

- **Sun mark gradient:** `#ffd9a3` to `#e0703a`, used exclusively inside the rising sun emblem.
- **Typography:** `Newsreader` for titles, chapter headings, and documentary captions; `Inter` for controls and body prose; `IBM Plex Mono` (`font-variant-numeric: tabular-nums`) for all scores, days, ranks, and evidence counts.
- **House colors:** Every agent holds one deterministic pigment from `agent-palette.ts` across 3D parcels, house crests, map routes, and episode subtitles, always paired with a label or glyph.

### Five Dawn-Aligned Atmosphere Presets

All five presets share one unified world-anchored cumulus/cirrus cloud field (so every cloud sits over its own moving shadow) and a physical HDR solar disc with analytic Mie corona:

| Preset | ID | Sun Elevation / Azimuth | Visual Role |
| --- | --- | --- | --- |
| **Dawn Rise** | `dawn_rise` | `7 deg` / `96 deg` (East over water) | Arrival match-cut sky; first light over the eastern sea |
| **Mediterranean Noon** | `mediterranean_noon` | `58 deg` / `168 deg` | Bright architectural clarity for civic monument construction |
| **Golden Harbor** | `golden_harbor` (default) | `18 deg` / `232 deg` | Warm seafront hero lighting for Home and compounding industrial growth |
| **Nordic Crisp** | `nordic_crisp` | `34 deg` / `150 deg` | Clear air, crisp shadows, low terracotta saturation for clean research figures |
| **Synthwave Dawn** | `synthwave_dawn` | `4.5 deg` / `212 deg` | Amber horizon into deep indigo sky with `85%` warm city windows lit; never neon magenta |

### Expandable Coastal World

One scaling law drives the entire coastline from a single-agent jetty to a hundred-agent port:

`R(N, rho) = 140 + 50 * sqrt(N) + max(0, rho - 38)`

- `N = 1`: `R = 190` (coastal hamlet with one jetty)
- `N = 20`: `R = 364` (waterfront metropolis with Grand Canal, moles, piers, and Tier 3 cape lighthouse)
- `N = 100`: `R = 640` (coastal plain reaching the horizon)
- Within each run, waterfront dressing (promenade length, lit lamps, piers, moles, ploughed farmland) grows day by day with the city's actual footprint `F(day)`: Day 1 opens as an empty shore with a jetty; Day 100 stands as a working port.

### Procedural Dawn Soundscape

Audio is synthesized 100% in the browser via the Web Audio API (`dawn-sting.ts` and `soundscape.ts`), with zero external MP3 fetches and strict **muted by default** behavior until the visitor unmutes (`M` key or top-bar Sound button):

- **Harmonic palette:** Original `84 BPM` nostalgic dreamwave progression (`Dm9 -> Bbmaj9 -> Fmaj7 -> C6/9`) through breathing low-pass analog pads, stereo tape delay, and a `-1 dBTP` master limiter.
- **Five adaptive modes:** `arrival` (rising horizon pad), `home` (warm coastal harbor bed), `act1` (pads + muted 8th-note analog bass pulse + shimmer), `act2` (bass and pulse fade completely into a sparse glowing chord bed accompanied by quiet clockwork escapement ticks when the minds go quiet), and `episode` (ducked documentary bed framing subtitles and cues).
- **Four milestone cues:** `dawn`, `chapter`, `monument`, and `shutoff`.

---

## 4. Open Graph, Social Metadata, and Launch Copy

### Drop-In HTML Metadata (`viewer/index.html`)

Use clean, factual, Dawn-aligned copy for the standalone deployment (`%VITE_SITE_URL%` set to `https://openeridu.org`):

```html
<title>Project ERiDU (v12.3.4) | Open Eridu</title>
<meta
  name="description"
  content="A hundred days of intelligence. Three hundred days of consequence. Explore 199 AI-built civilizations in interactive 3D, watch Episode 1, and inspect every policy, trade route, and autonomous continuation on Open Eridu."
/>
<meta name="theme-color" content="#121826" />
<meta property="og:site_name" content="Open Eridu" />
<meta property="og:type" content="website" />
<meta property="og:url" content="%VITE_SITE_URL%/" />
<meta property="og:title" content="Project ERiDU | Open Eridu" />
<meta
  property="og:description"
  content="A hundred days of intelligence. Three hundred days of consequence. Watch twenty AI agents build a coastal city, write 511 rules, and leave behind a world that grows 77x after they stop thinking."
/>
<meta property="og:image" content="%VITE_SITE_URL%/brand/eridu-og-home.jpg" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="A sunlit coastal civilization built by twenty AI agents in Project ERiDU on Open Eridu" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="Project ERiDU | Open Eridu" />
<meta
  name="twitter:description"
  content="Watch 20 AI agents build a city in 100 days, then turn them off for 300 more. Every metric links straight into the live 3D observatory."
/>
<meta name="twitter:image" content="%VITE_SITE_URL%/brand/eridu-og-home.jpg" />
<meta name="twitter:image:alt" content="Project ERiDU coastal civilization at Dawn on Open Eridu" />
```

### Page-Specific Social Card Copy

| Target Share URL | Social Title | Social Description | OG Image (`1200 x 630`) |
| --- | --- | --- | --- |
| `/` (Home) | `Project ERiDU \| Open Eridu` | `A hundred days of intelligence. Three hundred days of consequence. Explore 199 AI-built cities across 9 frontier models.` | `eridu-og-home.jpg` (Offshore Golden Harbor view of `astra-castle-n20-02` Day 100) |
| `/?screen=watch&ep=1` (Episode 1) | `Episode 1: The Minds Went Quiet \| Project ERiDU` | `Twenty GPT-6.2 Astra agents write 511 rules in 100 days. When inference stops, their city grows 77x in 300 days. Watch and step inside any moment.` | `eridu-og-ep1.jpg` (Dawn Rise sunrise over the harbor + 2.39:1 letterbox title) |
| `/?screen=research` (Research) | `Swarm Scaling and Autonomous Continuations \| Open Eridu` | `199 worlds, 179 autonomous continuations, 9 models across 4 labs. Inspect scaling curves, coordination tax, and Act II survival regimes.` | `eridu-og-research.jpg` (Nordic Crisp city half + archival scaling plate) |

### Launch Announcement Copy Templates

#### X / Bluesky Launch Thread (4 Posts)

- **Post 1 (Hook + 30s Dawn-to-Harbor clip + link):**
  > I gave twenty AI agents 100 days to build a coastal civilization, then switched them off for 300 more.
  >
  > With zero model calls after Day 100, the rules they left behind grew the city 77x larger and overtook a stronger sibling on Day 167.
  >
  > Today we are launching Open Eridu and Project ERiDU v12.3.4: an interactive 3D observatory for machine civilization.
  >
  > Watch Episode 1 and step inside any day: https://openeridu.org/?screen=watch&ep=1

- **Post 2 (The coordination glitch + Day 45 zero-wake proof):**
  > Every scene in Episode 1 is verified directly against raw event logs (69/69 checks).
  >
  > On Day 43, nine agents notice the town hall needs 29 timber and dispatch the exact same shipment; eight are turned away at the gate.
  >
  > Two days later, on Day 45, all twenty agents sleep. Zero model calls fire, yet 447 agent-written rules execute with zero refusals and grow the city by 7.2%.

- **Post 3 (The 199-world research corpus):**
  > Behind the 3D city sits a comparative corpus of 199 complete 100-day worlds and 179 autonomous 300-day continuations across 9 frontier models from 4 labs.
  >
  > Every number in the Research room is a door: click any point on a scaling curve or regime chart to land on the exact city, day, and agent behind it.
  >
  > Explore the findings: https://openeridu.org/?screen=research

- **Post 4 (Interactive documentary + open archive):**
  > Watch the 7-minute Episode 1 documentary on YouTube or right inside the browser. At any second, hit "Step inside this moment" to take the camera, open an agent's policies and messages, and inspect what really happened.
  >
  > Start at the front door: https://openeridu.org/

#### Show HN Post

- **Title:** `Show HN: Open Eridu - Watch 20 AI agents build a 3D city, then turn them off for 300 days`
- **Founder comment:**
  > Hi HN,
  >
  > I built Open Eridu and Project ERiDU (v12.3.4) to study a question that kept coming up as multi-agent benchmarks matured: what kind of productive organization does a swarm of AI agents leave behind once you stop calling the model?
  >
  > Each simulation gives N agents (1 to 20) 100 simulated days in a shared economic environment with ten production goods, civic monuments, a public message board, signals, and an executable policy language. Agents can choose to sleep while their written policies keep running. On Day 100 (Act I end), inference stops completely, and Act II runs the agents' accumulated rules for 300 additional days with zero LLM calls.
  >
  > What is live at https://openeridu.org today:
  > - Episode 1 ("The Minds Went Quiet"): a 7-minute interactive cinema walkthrough of a 20-agent GPT-6.2 Astra run (`astra-castle-n20-02`) where 98.9% of all 64,995 placements come from agent-authored rules and the Act II score compounds 77x from 11.05M to 851.68M. You can press "Step inside this moment" at any frame to unlock the camera and inspect raw ledger events (`d43:e93`, Day 45 zero-wake transfers, Day 100 final great house `d100:e105391`).
  > - 199 complete 100-day worlds and 179 Act II continuations across 9 models from 4 labs, all inspectable through 8 spatial lenses (City, Agents, Policies, Signals, Trade, Awake, Score, Curtain split).
  > - Full evidence honesty: Act II replays explicitly state that the 3D city geometry and transfer ledger reflect Day 100 while Days 101 to 400 record the score trajectory only.
  >
  > Everything runs client-side in WebGL with self-hosted assets and procedural Web Audio (muted by default). Would love feedback on the spatial observability model, the Act II survival regimes, and what ablations you would want in Q1.

#### Research Community / Newsletter Summary

> **Open Eridu launches Project ERiDU v12.3.4**
>
> Most multi-agent evaluations measure single-task completion or nested execution traces. Open Eridu asks how populations of frontier models organize persistent production, divide labor, encounter coordination failures, and author rules capable of outliving active inference. The standalone launch ships 199 complete 100-day worlds, 179 autonomous 300-day continuations across 9 models from 4 labs, 7 interactive research figures, and Episode 1 (*The Minds Went Quiet*), a fully verified interactive documentary linking every claim directly to recorded simulation events.

---

## 5. First-Visit Onboarding and In-Product Microcopy

Every line of onboarding copy follows three rules: short sentences, plain language, and zero modal walls blocking the city.

### 0 Arrival (Sunrise Boot Veil)

- **Status line sequence (160ms cross-fade, single DOM write):**
  1. `Surveying the coast`
  2. `Opening the chronicles`
  3. `Raising the city · Day 100 · 20 agents · 65,075 buildings`
  4. `First light over Eridu`
- **Skip control:** Subtle bottom-right text action `Skip` (`180ms` smooth fade, never a hard cut).
- **12-second watchdog recovery copy:** `Taking longer than usual to load this world.` + inline button `Try again`.

### 1 Home (The Front Door)

- **Lockup:** `project` over `ERiDU` (SVG, `220px`)
- **Tagline:** `A hundred days of intelligence. Three hundred days of consequence.`
- **Featured episode block:**
  - Heading: `Episode 1 · The Minds Went Quiet`
  - Fact line (mono): `GPT-6.2 Astra · 20 agents · 400 days · 7 min`
  - Primary button (sole Dawn Orange fill): `Watch Episode 1`
- **Three door rows (`44px` tall):**
  - `Explore any civilization` (`199 worlds`)
  - `Research` (`7 figures, 9 models`)
  - `Studio`
- **Ambient interaction hint (fades after first pointer drag or scroll, never reappears once dismissed):** `Drag or scroll the coast to enter Explore.`

### 2 Watch (Episode Player Onboarding)

- **Primary action tooltip:** `Step inside this moment (Enter). Pause playback and take the camera at this exact day.`
- **Evidence chip hover hint:** `Click to inspect this recorded event in Explore.`
- **Stepped-inside breadcrumb control (bottom-left):** Sun mark + `Resume episode` (returns camera in `400ms` to the stored frame; never auto-resumes on a timer).
- **End card buttons:** `Step inside this city` and `See all 199 worlds`.

### 3 Explore, 4 Research, and 5 Studio Copy

- **Explore first-visit subtle hint (shown once per browser session, dismissible):** `Click any district to open its citizen card, or switch lenses on the left to inspect policies, trade, and waking minds.`
- **Research landing figure doors (verbatim from `model-cards-data.ts`):**
  - `00` How do two civilizations compare side by side? (`n=199 complete worlds · 9 models`)
  - `01` Does a larger swarm build a richer city? (`n=149 standard runs · N=1 to 20`)
  - `02` Does a swarm beat N isolated solo agents? (`n=5 models with matched N=1 baselines`)
  - `03` Does personal credit change collective output? (`n=50 cooperative vs 149 standard`)
  - `04` What survives after intelligence disappears? (`n=179 continuations · peak 189.33x`)
  - `05` Which cities accelerate, coast, or stall? (`12 accel · 136 linear · 26 decel · 4 stall · 1 rev`)
  - `06` How fast do silent cities compound across 300 days? (`n=179 continuations · Days 100 to 400`)
- **Studio index tool descriptions:**
  - `Director`: Choreograph camera moves, day sweeps, and Dawn lighting presets.
  - `Blueprint Studio`: Inspect and author modular Mesopotamian and Mediterranean structures.
  - `City Craft`: Preview all ten architectural development tiers in isolation.
  - `Photo Mode`: Hide all overlays and export high-resolution stills of the live shot.
  - `New Run Studio`: Configure reproducible experiment templates and provenance manifests.

---

## 6. Quarterly Evaluation and Episode Publishing Cadence

Open Eridu treats each quarter as a synchronized scientific release and documentary season. Every frontier model release becomes a repeatable public event inside the same world, under comparable rules, building a historical archive of how machine societies evolve over time.

### The 12-Week Quarterly Cycle

| Window | Phase | Concrete Outputs |
| --- | --- | --- |
| **Weeks 1 to 2** | **Protocol Freeze** | Lock engine rules SHA-256, matched world seeds (`seed 1`, `seed 2`), team sizes (`N = 1, 2, 3, 5, 10, 20`), standard and cooperative prompt framings, compute budget rules, and 300-day Act II continuation spec. Publish protocol hash before running models. |
| **Weeks 3 to 6** | **Execution and Sealing** | Run all newly released frontier models plus anchor baselines through the frozen protocol. Archive raw observer snapshots, event logs (`events/day-XXX.jsonl`), `run_manifest.json` with exact requested model IDs and pin status, and Act II `machine_only.json` series. |
| **Weeks 7 to 9** | **Research Release and Model Cards** | Regenerate `eridu-all-runs-corpus.json`, `corpus-facts.ts`, and `model-cards-data.ts`. Publish the quarterly research note covering scaling efficiency, coordination tax against matched solo baselines and the deterministic Steward control, framing effects, and Act II survival regimes. |
| **Weeks 10 to 12** | **Directed Episode and Archive Drop** | Curate one flagship civilization per headline model. Author its `EpisodeManifestV1`, verify 100% of quotes and ledger IDs with `verify-episode.mjs`, render the 4K YouTube documentary via `render-episode-4k.mjs`, and publish both the video and the interactive Watch episode simultaneously with clickable deep-link timestamps. |

### Rolling Frontier Drops (Between Quarters)

When a major laboratory ships a flagship model mid-quarter (such as `GPT-6.3 Astra` or next-generation Gemini, Claude, or Thinking Machines releases):

1. Run a rapid standardized N=1, N=5, N=10, N=20 matched sweep on the active quarter's frozen SHA-256.
2. Publish its live Model Card and replayable worlds in the Branch Atlas within 7 days, tagged clearly with exact requested model ID and `pin_status`.
3. Follow with a focused 5 to 8 minute YouTube breakdown and interactive Watch episode highlighting one concrete behavioral signature observed in the event log.

### Editorial Firewall: Filmmaker and Researcher

Open Eridu maintains two clear roles inside the same product:

- **As a filmmaker (Episodes):** Select the most revealing world, protagonist, lighting progression, and dramatic turning points to tell a clear human story.
- **As a researcher (Atlas and Research room):** Preserve every seed, every stalled city, every matched solo counterfactual, and every negative result so viewers, journalists, and peer researchers can test whether an episode's highlight reflects a general capability or an outlier seed.

---

## 7. Lab Compute Sponsorship and Researcher Access Proposal Outline

This outline serves as a direct template for frontier AI lab credit programs (such as quarterly Researcher Access Programs offering `$1,000` API credit grants for independent researchers) as well as larger institutional evaluation partnerships.

### 7.1 Executive Summary

Most public AI benchmarks evaluate isolated agents on short-horizon tasks. Open Eridu evaluates **organizational intelligence**: whether populations of `1` to `20` frontier agents can specialize, coordinate shared civic infrastructure without duplicating scarce resources, author executable automation rules, and sustain economic output for 300 days after active model calls cease.

Across our published 199-world launch corpus, individual capability does not automatically translate into swarm efficiency. At `N = 20` under standard collective framing, matched per-agent productivity retention relative to each model's own solo baseline ranges sharply across frontier models (`GPT-6.2 Sol` at `83.92%`, `Gemini 4 Hydrogen` at `78.68%`, `Gemini 4 Neon` at `34.25%`, `GPT-6.2 Astra` at `23.48%`, and `Claude Opus 5.5` at `7.23%`), while a deterministic mechanical Steward control achieves `106.89%`. At the same time, rare agent-authored rule architectures accelerate for 300 days with zero inference calls (`12` of `179` continuations accelerate; peak `189.33x` on `astra-castle-n3-02`, and `77.07x` on `astra-castle-n20-02`).

We seek compute credit grants and quarterly evaluation sponsorships to expand standardized coverage to newly released frontier models, increase seed replication, and execute three controlled institutional ablations.

### 7.2 Sponsored Compute Tiers

| Tier | Target Program | Approximate Credit Scope | Deliverables Included |
| --- | --- | --- | --- |
| **Tier A: Researcher Access Grant** | Quarterly Lab Researcher Access Programs (e.g. `$1,000` API credit grant) | `$1,000` to `$2,500` in inference credits | One complete matched model sweep (`N = 1, 2, 3, 5, 10, 20` across 2 seeds, 100 active days + 300-day Act II continuation), full replay pack publication, grounded Model Card, and open dataset release |
| **Tier B: Quarterly Ablation Partner** | Lab Evaluation / Research Grant | `$5,000` to `$15,000` in inference credits | Full standard + cooperative framing matrix (`2x` framing coverage, `3+` seeds per cell) plus one targeted scientific ablation (refresh-rate mismatch or cross-model civilization inheritance) |
| **Tier C: Frontier Release Co-Evaluation** | Frontier Lab Launch Partnership | Dedicated eval compute allocation | Pre-release or launch-week standardized evaluation on the frozen quarterly rules SHA-256, interactive Model Card on launch day, verifiable deep links for lab technical posts, and one curated documentary episode |

### 7.3 Next Three High-Impact Research Proposals

1. **Experiment 1: Heterogeneous Refresh Rates (Human Supervision Under Acceleration).** Vary agent wake cadence within the same economy (fast operational agents vs slower strategic agents vs a periodic supervisory layer) to measure duplicate commitments, stale-state refusals, and lost throughput under approval latency.
2. **Experiment 2: Civilization Inheritance Across Model Generations.** Let Model A build infrastructure, policies, and board documentation for 100 days, then hand the running society to Model B (stronger, weaker, or from a different lab) to test whether agent-built institutions can be understood, maintained, or expanded by successors.
3. **Experiment 3: Spatial Observability HCI Evaluation.** Give human researchers identical swarm execution archives across three interfaces (raw traces, standard analytical dashboards, and the Open Eridu 3D observatory) and measure speed and accuracy in diagnosing bottlenecks, coordination failures, and stall mechanisms.

### 7.4 Governance, Reproducibility, and Disclosure Charter

Compute sponsorship never buys favorable framing or suppressed results. Every sponsored or grant-funded evaluation operates under five binding guarantees:

1. **Pre-frozen protocol:** Rules SHA-256, seeds, and scoring definitions are published before model execution begins.
2. **Exact model provenance:** Every run records its exact requested model ID, run date, seed, fingerprint, and honest `verified` or `unverified` pin status. Models are never merged by substring or guessed from run names.
3. **Complete seed reporting:** All completed runs, including stalls, decelerations, and coordination collapses, enter the public corpus alongside headline highs.
4. **Editorial independence:** The platform retains sole control over statistical methodology, episode curation, and interpretation.
5. **Clear sponsorship disclosure:** Any run funded by external API credits displays a plain-text provenance note naming the credit source without promotional badges or visual clutter.

---

## 8. Launch Readiness Gate Checklist (v12.3.4)

Before switching DNS to the standalone Open Eridu domain, verify every gate below:

- [ ] **Build and tests:** `npm run typecheck`, `npm test`, and `npm run build` pass cleanly in `viewer/` with zero errors.
- [ ] **Episode 1 archive audit:** `verify-episode.mjs public/episodes/ep1.json` passes `69/69` checks with `0` mismatches.
- [ ] **Corpus parity:** Home (`199 worlds`, `7 figures, 9 models`), Branch Atlas, Research figures, and all 9 Model Cards match `corpus-facts.ts` identically.
- [ ] **Zero third-party network calls:** Cold load in headless Edge confirms zero external font, analytics, or CDN requests.
- [ ] **Arrival smoothness:** Five cold (`<= 6.4s`) and five warm (`<= 3.5s`) loads show zero frame gaps above `34ms`, monotonic sun rise, label within `1%` of drawn horizon progress, smooth `180ms` skip fade, and `<= 3px` sun match cut into Dawn Rise.
- [ ] **Dawn brand sweep:** Zero instances of outdated platform spellings, zero retired lighting labels, and zero retired accent hex codes across user-facing screens.
- [ ] **Responsive verification:** Desktop (`1440px`, `1024px`), tablet (`768px`), and phone (`390px`) pass with zero horizontal overflow, `>= 44px` tap targets, and two-tap access to every deep view.
- [ ] **Act II honesty check:** Act II Day 167 and Day 400 display explicit Day 100 physical layout notices on Trade, Economy, Curtain split, and Episode 1 Chapter 6.
- [ ] **Social cards live:** `eridu-og-home.jpg`, `eridu-og-ep1.jpg`, and `eridu-og-research.jpg` (`1200 x 630`) verified in Open Graph and X card validators.
- [ ] **4K Episode 1 master rendered:** Verified via `render-episode-4k.mjs public/episodes/ep1.json --preset 4k --fps 30 --vtt` and muxed with final narration and Dawn soundscape stems.
