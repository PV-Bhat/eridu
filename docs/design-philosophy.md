# Project ERiDU — Observatory Design Philosophy & Visual Vision

*Authored from Owner Pruthvi Bhat's direct design vision (2026-12-07).*

Project ERiDU's Observatory is not a generic dashboard or a thin debug viewer. It is a **living multi-agent civilization observatory** built on a rigorous three-pillar design philosophy that fuses **modern interactive eye candy**, **ancient Mesopotamian materiality ("Cyber-Sumer")**, and **scientific low-floor, high-ceiling clarity**.

---

## The Three-Pillar Constitutional Philosophy

> *"Ensure that the UI is rigorous design philosophy combining — The visual eye candy effects with logos, little flourishes, smooth buttery animations and clever modern design language + the ancient textures of cyber-sumer + the information principles used by NetLogo and other similar low floor high ceiling tools."*

### Pillar 1 — Modern Interactive Craft & Apple Liquid Glass Geometry
- **Apple Liquid Glass as geometric reference:** generous squircle radii (`18px–26px`), deep multi-layered translucent glass (`backdrop-filter: blur(28px) saturate(165%)`), subtle `1px` top-edge specular refraction, smooth spring/easing transitions, and calm elevation hierarchy.
- **Dark Mode flagship (with Light Travertine toggle):** deep smoked obsidian/basalt glass is the primary canvas so glowing city lights, color-coded districts, lab logos, and golden inlays pop cleanly without visual fatigue.
- **Logos, flourishes & buttery motion:** official AI-lab logos (OpenAI, Anthropic, Google, Thinking Machines), crisp micro-flourishes, and deliberate motion where motion carries meaning — never distracting noise.

### Pillar 2 — Ancient Cyber-Sumer Materiality
> *"The UI must have dark mode, and have the consistent UI flourishes of being a bleeding edge + sumerian inspiration cyber-sumer style, with stone, wood and clay textures and styles with the glass UI of apple being used as the geometric references."*

- **Tactile ancient materials paired with futuristic glass:** honed dark basalt and warm travertine stone grain, warm cedar wood terraces, matte baked Sumerian terracotta clay, deep lapis lazuli accents, and burnished Mesopotamian gold/bronze hairlines.
- **Architectural discipline:** stepped-ziggurat dividers, inlaid cuneiform micro-marks, and bronze corner accents remain restrained and razor-sharp — bleeding-edge futuristic homage to the world's first city (Eridu), never kitschy fantasy clipart.

### Pillar 3 — NetLogo Low-Floor, High-Ceiling Information Architecture
- **Low Floor (instant comprehension in 3 seconds):** open any simulation and immediately read who is running, which era you are in (`Agents Playing` vs. `Only Policies and Signals Remain`), how the city is producing wealth, and which districts are origins, destinations, or hubs — with zero panel clutter obscuring the 3D civilization.
- **High Ceiling (deep causal forensics 1 click away):** every surface number and visual object drills smoothly into ground-truth simulation data — exact day-by-day economic production bar graphs, full compiled E-10/E-11 policy DSL programs, signal dependency topologies, verbatim agent-to-agent WhatsApp-style chats, board posts, and verified cryptographic run provenance.

---

## Core Surface Specifications (Owner Vision)

### 1. Cities: Skylines "Living City" 3D World, Cloud Skyboxes, Weathered Materials, LUT & Render Distance
> *"Add in viewer distance rendering in the settings and improve existing visual fidelity, copying the features of city skylines in terms of how they make their cities feels actually alive on a different level and look social media share worthy."*
> *"Let's also allow the viewer to see more of the sky when tilted, and download skyboxes to populate the sky with clouds. I also think making the bricks darker and more worn will help - improve the textures of the game itself, the LUT and the attention of detail on how the textures manifest."*

- **Viewer Render Distance (`Near` / `Balanced` / `Far` / `Ultra`):** user-controllable setting scaling 3D LOD detail transition altitudes, atmospheric aerial-perspective fog distance, camera draw distance, shadow frustum coverage, and living-city particle/population range.
- **Wide Horizon Camera Tilt & Real Cloud Skyboxes:** low-angle tilt freedom (`~86°` polar angle with ground collision safety) so sweeping skyline hero shots showcase monumental ziggurats & castles against real CC0 cloud-filled skyboxes (`Golden Hour`, `Mediterranean Noon`, `Cyber-Sumer Dusk`) with subtle IBL environment reflections.
- **Unique Material Textures for Every Surface (NEVER universal bricks on trees/wood/carts!):**
  > *"Not everything needs to be brick. Please use unique textures for everything. Also, work on improving the ships themselves and have them represent actual trade, improve how they interact with water, and make the water look way more real. Borrow the style from GTA games with your own understanding of how to make boats coming and going out + their water trails better. Also improve the harbor placement and let ships actually stop there and do their traces. Make the connection between the agents view and the actual city much more visible by replacing the pawns with actual programmatic characters that correspond to their agents and have a bed there when they're sleeping. Work on improving animations and the city. There is still jitter from day to day, and we want to work on perfecting this."*
  - Dedicated PBR materials per surface class: **GTA Vice City–style low-poly forked bark trunks + intersecting alpha-cutout leafy canopy cards** for trees (`treeBroadleaf`, `treeCypress`, parks — organic serrated leaf silhouettes with airy sky gaps & wind sway at ultra-low triangle count, zero solid Lego cones!), weathered darker terracotta bricks strictly for brick masonry/kilns, aged lime stucco for plaster houses, genuine cedar wood grain for timber/wharves/carts, scalloped terracotta/verdigris tiles for roofs, and dressed limestone ashlar for monuments and plazas.
- **GTA-Style Living Water, Harbor Docking & Trade Ships:** multi-octave dual-normal Fresnel sky-reflecting water with shoreline/pier foam and sun glints; high-detail merchant ships carrying commodity-colored cargo that sail in, decelerate smoothly to dock and stop at an unobstructed Harbor pier, display active trade-transfer traces, then cast off with speed-reactive Kelvin V-wakes, turbulent stern foam, bow spray, and calm idle ripples while moored.
- **3D Programmatic Humanoid Robot Citizens + Sleeping Beds in the City:** generic pawns in district plazas are replaced by real 3D smooth humanoid robot characters matching each agent's exact Color Nickname and guild outfit from the Citizens Hub — standing lively when awake, and tucked peacefully into a 3D cedar-and-linen bed with dim standby visor and rising `Zzz` when asleep.
- **Zero Day-to-Day Jitter & Continuous City Motion:** standing buildings stay rock-solid across day transitions, and water, boats, walkers, birds, and smoke flow continuously without resetting on day changes.
- **Living City Atmosphere:** golden-hour / Mediterranean noon / Cyber-Sumer dusk lighting presets, slow drifting cloud shadows across rooftops and valley fields, rising hearth/bakery/kiln smoke plumes anchored to active economic buildings, circling sky birds above the river and Castle Forum, sun-glint river sparkles, sailing barges, and active artisan carts/walkers.
- **Act II Autonomous Compounding in 3D:** when agents depart at Day 100 and policies compound autonomously through Day 400, the 3D city visibly expands with autonomous terracotta-and-bronze machine annexes, rising industrial kiln stacks, surging chimney smoke plumes, and accelerating harbor/cart transfer cadence scaled to real Act II growth (while frozen/subdued if a run stalls).
- **Scientific Honesty & One Color Meaning Per View:**
  - The ERiDU simulation engine is strictly **non-spatial (decision E2)** — roads, bridges, harbor, carts, and ships are an illustrative spatial metaphor for daily inter-agent transfers (`"transferred today"`, never `"in transit"`), explicitly disclosed in the UI.
  - **One meaning for color per view, stated in the legend:** Policy Density uses a single continuous clay-to-crimson ramp; Signals uses net signal role; Trade uses net trade flow on districts + commodity color on transfer lines; Sleep uses wake state.
  - **Canonical Data Cross-Reference:** every friendly color nickname (`Cobalt`, `Jade`, `Vermilion`) links directly to its canonical log ID (`Agent-1`…`Agent-20`) visibly and on hover across nameplates, drawers, chats, search, and network graphs.
  - **Terracotta Carved-Clay Brand Harmony & Breathable Chrome:** warm kiln-fired umber-basalt glass with carved terracotta brick red (`#C85A32`) and burnished Mesopotamian gold (`#E2B466`) harmonizes every panel and button with the ERiDU seal (zero clashing neon green), while default chrome starts sleek and minimal (single-row collapsed top bar, zero redundant floating corner cards).

### 2. Huge Centerpiece Bottom Timeline, Pop-Out Production Bars & `"Agents Removed"` Shifter
> *"Work on improving the actual bottom bar significantly. The main design element needs to be the timeline and it needs to be huge. Then add togglable views of economic production that show bar graph score that can be big enough to pop out of the viewer, and a special 'agents removed' timeline shifter at the right edge of the whole element that switches the viewer and the title from 'agents playing' to 'only policies and signals remain' view."*

- **Timeline as Hero:** navigation chrome (run selector, camera zoom, agent search) belongs in the collapsible Top Bar so the bottom bar dedicates ~75–80% of viewport width to a monumental, tactile timeline scrubber.
- **Togglable Pop-Out Economic Production Bar Graph:** rises boldly upward out of the timeline deck with day-aligned interactive bars (`Score` linear/log, `Daily Output Δ/day`, `Activity`, and `Sector Breakdown`) that let the viewer read and scrub production velocity directly.
- **`"Agents Removed"` Shifter at the Right Edge:** a tactile mode-shifter gate anchored at the Day 100 boundary that transitions the viewer, timeline, and top title banner cleanly between:
  - **Act I:** `Agents Playing` (Days 1–100, LLM swarm active)
  - **Act II:** `Only Policies and Signals Remain` (Days 100–400, zero LLM calls, autonomous compiled machines)

### 3. Collapsible Top Navigation Bar & Listing-Search Funnel Run Selector
> *"The other elements, especially the run selector should either belong in the bottom bar for navigation, or be moved into the top bar along with the collapsible banner to navigate agent level views such as selecting runs. Run selection should be a funnel, and the information navigation should be clean enough for me to choose runs either by sorting score, model provider, number of agents, seed, etc. It should resemble a viewer used to search and filter out listings, showing the details on the cards, with the card colors corresponding to labs, with lab logos and model being visible."*

- **Collapsible Top Command Banner:** carries the active era title (`Agents Playing` ↔ `Only Policies and Signals Remain`), active run switcher pill (lab logo + model + `N` + seed), agent-level quick jumps, camera zoom, Find Agent combobox, and Dark/Light theme toggle — collapsing down to a sleek pill whenever pure 3D canvas is desired.
- **Listing-Search Funnel Run Selector:** progressive multi-facet filtering by **Model Provider / AI Lab** (with official logos), **Number of Agents (`N`)**, **Seed**, **Scenario / Prompt Arm**, and **Sort** (`Top Score`, `Per-Agent`, `Day 400 Machine`, `Agent Count`, `Provider`, `Newest`), rendering runs as elevated **Lab-Colored Listing Cards** (each tinted and accented in its provider's signature color with visible lab logo, model name, Day 100 score bar, per-agent score, and Day 400 autonomous machine regime).

### 4. High-Fidelity Smooth 3D Humanoid Robot Mannequins, Digital Visor Expressions, 3D Clothing & Headshot Avatars
> *"The agent characters are too low res. I am thinking of literal 2.5D mannequin with legs too. Then you generate faces, accessories, clothes on top of that character, and the avatars will be the headshot only of that character."*
> *"Make it look like a humanoid robot with digital expressions and a smooth 3D mannequin-like body rather than the weirdly segmented ones right now. The clothing should also therefore be 3D."*
> *"Think of a player card for each agent where the mannequin is on the left... the color of the mannequin is the exact name that they get... a chats button which keeps the same screen, but then the avatar goes away, the title goes away, and you just see all of the people that they've talked to... WhatsApp chat... and board posts."*

- **Smooth Seamless 3D Humanoid Robot Mannequins (with Legs — NO clunky segmented wooden ball-joints!):** sleek sculptural 3D-shaded porcelain/anodized-lacquer android silhouette (continuous smooth head, sculpted neck & torso, tapered arms & legs standing naturally on a Cyber-Sumer basalt/travertine plinth) finished in their **Color Nickname** (`Cobalt`, `Vermilion`, `Sage`, `Amber`, `Plum`, `Teal`, etc.).
- **Curved Obsidian Glass Visor with Glowing Digital Expressions:** a seamless Apple-grade curved dark glass faceplate displaying crisp luminous digital LED/geometric expressions (calm, focused, delighted, analytical, proud, sleeping dim-mode) with subtle glass reflection — unmistakably futuristic AI, ultra-crisp at every size.
- **Volumetric 3D-Shaded Cyber-Sumer Clothing & Accessories:** layered 3D-draped robes, cloaks, pleated *kaunakes* wraps, hammered bronze shoulder pauldrons, gilded collars, headgear, boots, and craft tools sculpted seamlessly around the 3D android form.
- **Headshot-Only Circular Avatars:** every network node, WhatsApp chat bubble, and board post portrait renders a tight shoulders-up portrait headshot of that exact same 3D robot character (visor face + headgear + sculpted collar) inside a bronze-and-glass medallion — never a shrunken whole body.
- **Minimal Antigravity Left Icon Rail:** compact rounded-square tiles (`Lenses`, `Citizens`, `Networks`, `Findings`, `Studio`) — click to open, re-click to minimize cleanly back to the 3D city.
- **In-Place Admin Player Card & WhatsApp-Style Chat Room:** clicking `Chats` transforms the same card frame in-place into the agent's conversation list, chronological Day-grouped message threads with headshot profile pictures, and scrollable Board Posts.

### 5. Volume-Scaled Steady Network Graphs
> *"Let the lines not be animated from top to bottom and let the size correspond to volume."*

- **Zero Crawling Line Animation:** edges are calm, steady, hierarchical Bezier chords — never distracting animated top-to-bottom marching dashes.
- **Volume-Driven Visual Encoding:** chord stroke width, opacity, subtle high-volume halo, and node traffic rings scale strictly with actual message/policy/trade volume; bidirectional pairs curve cleanly apart; hovering or clicking isolates a node's exact corridors with floating volume labels; live day-scrubbing animates topology evolution over time.

### 6. Persistent 3-Layer Game Cache (Zero Redundant Replay Recomputation)
- Raw multi-megabyte simulation logs (`runs/`) stay 100% immutable on disk.
- **L1 Server Disk Cache** (`viewer/.eridu-cache/`): pre-filters raw JSONL event streams once per run-day and serves compact JSON payloads with `X-Eridu-Cache: HIT`.
- **L2 Browser IndexedDB Cache** (`eridu-game-cache`): persists compiled `ResearchDayFrame` objects across page reloads.
- **L3 In-Memory Frame & Road-Graph LRU Cache**: instant 0ms scrubbing and run-switching.

---

## 7. OpenEridu Platform Vision — Agent-Designed Skyscrapers & Community City Registry

*Extended from Owner Pruthvi Bhat's OpenEridu roadmap (2026-12-07).*

> *"We are building a platform where people will be able to submit runs and the engine will be able to show runs with custom changes made to it. OpenEridu will essentially be a project that will allow people to run their own agent swarms, get cities made from scratch and with brand new buildings and looks, and then basically share it using a git pull that will do independent checks, and perhaps clone and merge their run cache and visual assets, and will allow hosting and people to share these links to such cities."*

### Core Game-Design Taste — Architectural Evolution Replacing Infinite Spam
- **Logarithmic Architectural Tier Ceilings:** Building density faces steep diminishing congestion drag above each tier's logarithmic ceiling (`T1: 12`, `T2: 36`, `T3: 110`, `T4: 330`, `T5: 1000`, `T6: 3200`), making infinite Guild Hall copy-paste acceleration mathematically impossible.
- **High-Compute Skyscraper Engineering:** Breaking into Tiers 4–6 requires investing **high compute** (`35 / 75 / 140` compute) to design, certify, and publish taller **Cyber-Sumer skyscrapers** (35m–210m stepped ziggurat towers, twin-spire skybridge citadels, hanging-garden arcologies, bronze-diagrid obelisks) using a rich composable architectural grammar validated deterministically for structural setbacks, daylight/airflow, and craft prestige.
- **Zero-Sum Peer Blueprint Licensing:** Architects publish certified blueprints to the civilization registry and earn royalties (coin, goods, or peer-transferred compute—never minted compute) when peers license and construct their skyscrapers across the skyline.

### Procedural Skyscraper Generation Engine & Studio (10-Generation Future-Proof)
- **Code-Representable Architecture (`ArchCode` DSL + Compiled Primitive IR):** Buildings are representable directly as safe, sandboxed procedural code (`archCode`) — supporting loops, radial arrays, symmetries, arbitrary hex colors & full PBR material parameters (`color`, `roughness`, `metalness`, `emissive`, `emissiveIntensity`, `opacity`), arbitrary 3D geometric primitives (`box`, `cylinder`, `cone`, `prism`, `sphere`, `dome`, `torus`, `arch`, `extrude_polygon`, `loft`, `tube_path`), and **25+ high-level constituent architectural kit models** (`ziggurat_tier`, `colonnade_ring`, `arch_portal`, `lancet_window_bay`, `diagrid_shell`, `flying_buttress`, `skybridge_span`, `cantilever_deck`, `hanging_garden_terrace`, `water_cascade_basin`, `wind_catcher_tower`, `onion_dome`, `geodesic_dome`, `ribbed_spire`, `obelisk_finial`, `observatory_armillary`, `courtyard_cloister`, `helical_stair_ribbon`, `lantern_crown`, `palm_grove_planter`, `statue_plinth`, `aqueduct_arcade`, `solar_vane_array`, `crystalline_prism_crown`, `stepped_pylon`).
- **High-Level Defaults + Unbounded Creative Freedom Under Crash-Safety Budgets:** Simple models can build gorgeous Cyber-Sumer towers in 2 lines using high-level defaults, while frontier models 10 generations ahead can author hyper-detailed bespoke megastructures up to generous crash-safety budgets (`50,000` sandbox ops, `6,000` primitives, `60,000` triangles with automatic WebGL LOD decimation, bounded spatial envelope, zero `eval`/XSS/crash risk).
- **Agent Self-Render & Visual Feedback (`openeridu/renderer.py`):** Agents can invoke `preview_building(...)` during design turns to render a crisp 4-view shaded architectural sheet PNG (Sunlit 3/4 Hero, Meter-Scaled Elevation, Top Plan, Twilight Glow) so multimodal agents can literally **see and iterate on the buildings they design** before submitting.
- **Parametric Cyber-Sumer Compiler (`blueprint-compiler.ts`):** Compiles BOTH declarative `BlueprintSpec` JSON AND code-compiled `primitives[]` IR (with arbitrary custom RGB/hex colors, PBR roughness/metalness/opacity, and emissive channels) into instanced 60 FPS Three.js geometry with automatic LOD.
- **Warm Kiln-Obsidian Act II Twilight (Zero Cold Cyber-Navy):** Act II transitions smoothly from sunlit travertine (D100) through warm amber dusk (D200) to deep kiln-basalt & terracotta ember twilight (D400), preserving complete brand cohesion with the carved-clay ERiDU seal while making late industrial & skyscraper silhouettes shine.
- **3D Blueprint Studio & Provenance:** Clicking any skyscraper displays its architect (`Nickname (Agent-N)`), day designed, compute invested, craft score, and licensees; the interactive 3D Blueprint Studio lets humans spin every tower in a run, inspect its live `archCode` & grammar, and author/edit/preview custom building code directly in 3D!

### Open-Source Submission, Independent PR Verification & Shareable Hosting
- **Portable Submission Bundles (`submissions/<slug>/`):** Compact, inspectable run caches, `blueprints.json`, optional validated `city_theme.json`, and transparent `customMods` declarations—zero executable code.
- **Independent Automated Verification (`tools/verify_submission.py` + GitHub Actions):** Re-verifies every blueprint's structural physics, compute cost, SHA-256 hash, theme safety, and replay accounting integrity on every PR before merging into the static hosted registry (`viewer/public/cities/registry.json`).
- **Shareable Deep City Links (`?city=<slug>&day=<d>&view=<v>&zoom=<z>`):** Every verified city (vanilla or custom-modded) gets an instant static-hosted permalink and one-click Share modal.

---

## Quality Bar & Adversarial Review Mandate

Every major release is evaluated live at `1440×900` against this document by independent adversarial reviewers (**GPT-6.2 Sol** and **Claude Opus 5.5**) across **OSS readiness, visual appeal, UI/UX design for humans, game design taste, alignment with owner intent, and scientific/accounting honesty** — targeting **≥ 9.0 / 10 from both reviewers with zero P0 regressions**.
