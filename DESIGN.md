---
name: ERiDU Archival Atlas Design System
version: 1.0
shadcn_style_reference: lyra + sera (crisp architectural 2–4px geometry + editorial serif/sans hierarchy)
default_theme: parchment (light)
alternate_theme: nocturnal-folio (dark)
colors:
  parchment:
    background: "#f5efe3"        # Warm archival cotton vellum
    surface: "#faf6ee"           # Raised map sheet / folio surface
    surface_muted: "#ece4d3"     # Recessed band / table header / hover wash
    foreground: "#1e1914"        # Iron-gall primary ink (≥ 13:1 on background)
    foreground_secondary: "#574d41" # Sepia-slate secondary ink (≥ 6.8:1)
    muted_foreground: "#786c5c"  # Cartographic annotation ink (≥ 4.6:1)
    border: "#d5cbb8"            # Primary hairline engraving rule
    border_strong: "#b8aa92"     # Active frame / divider emphasis
    primary: "#24476e"           # Royal Lapis Indigo — single primary interactive accent
    primary_foreground: "#faf6ee"
    accent_warm: "#994226"       # Kiln Vermilion — Act II / critical editorial accent
    accent_brass: "#846123"      # Tarnished Brass — quiet focal metric / rank highlight
    destructive: "#a63128"       # Archival Carmine — refusals & errors only
    ring: "#24476e"
  nocturnal:
    background: "#171411"        # Lamp-lit dark folio cloth
    surface: "#1f1b17"           # Raised slate-umber sheet
    surface_muted: "#29231d"     # Recessed band / hover wash
    foreground: "#efe8da"        # Warm vellum ink (≥ 13:1)
    foreground_secondary: "#bfb3a0" # Muted parchment ink (≥ 8.2:1)
    muted_foreground: "#938674"  # Cartographic annotation ink (≥ 4.8:1)
    border: "#362e26"            # Crisp hairline rule
    border_strong: "#52463a"
    primary: "#7ea6cf"           # Moonlight Lapis
    primary_foreground: "#13171c"
    accent_warm: "#d47652"       # Warm Terracotta — Act II accent
    accent_brass: "#cca054"      # Muted Brass
    destructive: "#d96359"
    ring: "#7ea6cf"
typography:
  serif: '"Newsreader", "Iowan Old Style", "Palatino Linotype", Georgia, serif'
  sans: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
  mono: '"IBM Plex Mono", "JetBrains Mono", ui-monospace, SFMono-Regular, Consolas, monospace'
  scale:
    folio_title: { size: "18px", weight: 500, line_height: 1.2, family: "serif", tracking: "-0.01em" }
    section_head: { size: "13px", weight: 600, line_height: 1.3, family: "sans", tracking: "0.005em" }
    body: { size: "12.5px", weight: 400, line_height: 1.45, family: "sans" }
    label: { size: "10.5px", weight: 500, line_height: 1.2, family: "sans", tracking: "0.06em", transform: "uppercase" }
    metric_hero: { size: "17px", weight: 600, line_height: 1.15, family: "mono", numeric: "tabular-nums" }
    metric_sm: { size: "12px", weight: 500, line_height: 1.2, family: "mono", numeric: "tabular-nums" }
radius:
  none: "0px"      # Hairline tabs, table rows, section dividers
  xs: "2px"        # Badges, map plates, micro-controls, avatars
  sm: "3px"        # Primary shadcn controls: buttons, inputs, toggle groups, triggers
  md: "4px"        # Sheets, popovers, dropdowns, floating HUD rails & decks
  lg: "6px"        # Full-screen modals / dialogs only (hard ceiling: NEVER > 6px, NEVER 999px pills!)
spacing:
  base: "4px"
  control_height_sm: "28px"
  control_height_md: "32px"
  panel_padding: "16px"
  section_gap: "12px"
elevation:
  flat: "none"
  sheet: "0 1px 2px rgba(26, 20, 14, 0.08), 0 8px 24px -12px rgba(26, 20, 14, 0.16)"
  popover: "0 2px 6px rgba(26, 20, 14, 0.10), 0 12px 28px -10px rgba(26, 20, 14, 0.22)"
---

# Project ERiDU — Archival Atlas Design System (`DESIGN.md`)

> *"Good design is as little design as possible."* — Dieter Rams  
> *"Simplicity isn't merely the absence of clutter; it's about bringing order to complexity."* — Jony Ive

## 1. Visual Thesis: Navigating an Ultra-Advanced Parchment Atlas

ERiDU is not a generic SaaS dashboard, nor a neon-rimmed AI demo, nor a cluttered game HUD. It is an **ultra-advanced cartographic instrument**: warm archival cotton parchment overlaid with razor-sharp hairline geometry, classical editorial typography, and precision `shadcn/ui`-inspired interactive controls framing a sunlit 3D Mediterranean-Mesopotamian metropolis.

The 3D city is the hero. At least **88% of the viewport** remains clear, unobstructed map at rest. Every piece of interface chrome must behave like fine printed marginalia on an engraved atlas plate — understated, tactile, predictable in position, and completely silent until needed.

---

## 2. Core Design Philosophy (Six Laws)

### Law I — Deference & Aggressive Subtraction (Apple HIG × Dieter Rams)
- Before adding or keeping any text, icon, border, or pill, ask: **"What breaks for the human if we delete this?"**
- If an element merely echoes status already visible elsewhere, **delete it**.
- Default surfaces carry only the **essential orienting facts** (Which run? What day? What total score?). Everything analytical lives cleanly one click deeper.

### Law II — Classic Architectural Craft (Zero AI-Slop Clichés)
Explicitly **banned** across the entire application:
- **NO blinking, pulsing, or breathing dots** (`animate-pulse`, pulsing green `LIVE` orbs, glowing era beacons). Status is communicated with crisp static typography, hairline rules, or clean geometric marks (`■`, `◆`, `—`).
- **NO bubbly rounded pills or squircle bloat** (`border-radius: 999px`, `16px–26px` capsules). Corners stay architectural: **`2px`–`4px`** across HUD bars, buttons, tabs, badges, and sheets (`6px` hard ceiling on top-level dialogs).
- **NO frosted neon glass or ambient glow halos** (`blur(28px) saturate(165%)`, glowing gold box-shadows, radial neon gradients). Parchment surfaces are crisp, high-opacity matte vellum (`rgba(245, 239, 227, 0.94)`) with hairline borders (`1px solid var(--border)`).
- **NO box-inside-box nesting ("Card Soup").** A drawer or sheet is ONE surface plane. Separate its sections with **`1px` `<Separator />` hairlines** and generous vertical rhythm, never bordered cards nested inside bordered cards.
- **NO rainbow progress bars or multi-color badge confetti.** Use iron-gall neutral ink for 95% of the UI, reserving **Lapis Indigo (`--primary`)** for interactive focus, **Kiln Vermilion (`--accent-warm`)** for Act II / era shift, and **Carmine (`--destructive`)** strictly for refusals and errors.

### Law III — Predictable Fixed Spatial Grammar (Four Cartographic Zones)
Humans must always know *exactly* where to look without scanning the screen. Every control belongs to **exactly one** of four fixed marginalia zones:

| Zone | Screen Edge | Exclusive Responsibility | Strictly Forbidden Here |
| :--- | :--- | :--- | :--- |
| **1. North Marginalia** | Top edge (single quiet `44px` strip) | **Identity & Primary Value:** Active run selector (`Model · N=20`), single canonical Score (`15.0M · 1.1×`), and 3 quiet right actions (`Tools ▾` popover, `+ Run`, `Theme`). | Secondary floating pill bars beneath it, duplicate Day/Gain/0-LLM readouts, truncated era sentences, duplicate nav icons. |
| **2. West Index Rail** | Left edge (`44px` vertical strip) | **Predictable Navigation:** 5 quiet icon destinations with crisp tooltips — `Lenses (1–5)`, `Citizens (G)`, `Economy (E)`, `Run Lab (Shift+N)`, `Display`. | Badges stacked on every icon, floating labels, oversized rounded squircle tiles. |
| **3. South Chronometer** | Bottom edge (clean drafting strip) | **Time & Era Control:** Play/Pause, `Day X / Y`, Speed `ToggleGroup` (`1× 2× 4× 8×`), `Act I / Act II` switch, `Production ▾` pop-out trigger, and clean scrubber rail. | Duplicate Score / Gain / ×D100 / 0-LLM KPI badges, floating mid-bottom captions, double-printed `Non-Spatial E2` disclaimers. |
| **4. East Folio Sheet** | Right edge (`368px` contextual sheet; `388px` form sheet for New Run Studio) | **Probed Depth:** Opens ONLY when an Agent, Building, or Run Studio is selected. Single hairline-divided vellum folio. | Permanently open clutter, stacked KPI boxes pushing content below the fold. |

### Law IV — Single Source of Truth (Zero Data Duplication)
Every piece of telemetry has **one and only one** visible home at rest:
- **Run Name & Model** → North Marginalia (left)
- **City Score (& Act II multiplier)** → North Marginalia (left, right beside Run Name)
- **Current Day & Era (`Act I` / `Act II`)** → South Chronometer (bottom)
- **Live Running Experiments Count** → Quiet inline status text inside North Marginalia (opens Mission Control drawer on click; NO persistent floating pill in the bottom-right corner!)
- **Non-Spatial Engine Note (`E2`)** → Subtle `i` info popover on the Act/Era label (not stamped twice on screen)
- **Agent Awake/Asleep & Day Breakdown** → Once in the Agent Folio subtitle and once as a single-line Trace summary (never duplicated as pills + boxes + filter chips)

### Law V — Progressive Disclosure (Full Research Depth, Zero Default Noise)
Not a single capability is removed. Depth is cleanly layered behind shadcn-style triggers:
- **Level 0 (Default Atlas):** Map + 3 quiet marginalia edges (`North`, `West`, `South`).
- **Level 1 (Contextual Probe):** Click a citizen, building, `Production ▾`, `Tools ▾`, or `Browse Runs` → clean hairline Sheet/Popover reveals structured high-signal data immediately above the fold.
- **Level 2 (Forensic Expansion):** Inside the East Folio or Production Stage, expand `More metrics ▾`, `Compute ledger ▾`, `Anomaly jumps ▾`, or click any policy `TraceLine` to inspect full E-10 source code & signal reads.

### Law VI — `shadcn/ui` Interactive Primitive Discipline
All interactive controls follow official `shadcn/ui` composition & token rules (adapted natively for ERiDU's Preact 11 runtime in `viewer/src/prototype/ui/`):
- **Semantic CSS variables** (`--background`, `--foreground`, `--card`, `--popover`, `--primary`, `--secondary`, `--muted`, `--muted-foreground`, `--accent`, `--border`, `--input`, `--ring`, `--radius`) mapped identically across Light (Parchment default) and Dark (Nocturnal Folio).
- **Consistent control heights:** `28px` (`sm` HUD chrome) and `32px` (`default` sheet/form controls) — buttons, selects, inputs, and toggle groups always align to the pixel.
- **Canonical primitives:** `Button` (`default | secondary | outline | ghost | destructive`), `ToggleGroup` (speeds, Act switch, filters), `Tabs` (underline hairline tabs, never bordered pill rows), `Separator` (`1px` hairline rule), `Collapsible` (progressive disclosure), `Popover` (`Tools`, `Display`, `Info`), `Sheet` (East Folio), `Trace` / `TraceLine` (chronological agent wake steps), `Empty`.
- **Uniform 4px/8px spacing** via `gap` (never ad-hoc margin hacks).
- **Accessible keyboard focus:** crisp `2px solid var(--ring)` with `2px` offset (`:focus-visible`).

---

## 3. Component Blueprints (Key Redesign Targets)

### A. North Marginalia (`TopNavigationBar`)
- **Height:** `44px`, crisp parchment sheet (`rgba(245, 239, 227, 0.94)`), `1px solid var(--border)`, `4px` radius, `12px` inset from top/right edges (aligned cleanly beside the `44px` West Rail).
- **Left Group:**
  1. Run Trigger (`Button` ghost/outline): subtle lab monogram + **`GPT-6.2 Astra`** (Serif/Sans crisp medium) + muted `N=20` + subtle chevron `▾` → opens `RunSelectorFunnel`.
  2. Hairline vertical `<Separator />`.
  3. **Canonical Score:** Tabular mono **`15.0M`** (plus quiet muted `1.1×` in Act II; hover tooltip shows exact score & daily delta).
  4. *(Conditional, only when local live runs > 0)* Hairline separator + quiet text button `Live (3)` (NO green blinking dot!) → toggles `LiveActivityDock`.
- **Right Group (Max 3 controls):**
  1. **`Tools ▾`** (`Popover` trigger): houses `City Craft (L1–L10 & Roads)`, `Studio Card`, `Split Compare`, `Photo Mode (H)`, `Share / BibTeX`, and `Legend`. *(Eliminates the entire floating secondary `City Craft | Studio | Photo | Share` bar!)*
  2. **`New Run`** (`Button` outline/secondary, compact `+ Run` — opens `NewRunStudio`).
  3. **`Theme`** (`Button` ghost icon — switches Parchment ↔ Nocturnal Folio).

### B. East Folio — Agent Inspector (`AgentInspectorDrawer`)
- **Width:** `368px`, crisp parchment folio (`var(--surface)`), `1px solid var(--border)`, `4px` radius.
- **Top Utility Bar (32px):** `#4 / 20` muted mono + `◀ ▶` ghost icon buttons on left · `Locate`, `Dossier`, `×` ghost icon buttons on right. Hairline `<Separator />`.
- **Compact Identity Header (56px):**
  - `40×40px` crisp framed (`2px` radius) character portrait (NO decorative building artwork thumbnail!).
  - **Title:** **`Teal`** in Editorial Serif (`18px`, weight `500`) + muted mono `Agent-6`.
  - **Single Subtitle:** `Master Mason · Awake` (plain sepia text — NO duplicate `Sovereign Guildmaster` pill, NO glowing `AWAKE` badge, NO `Player Card →` pill, NO district `(1,-1)` coordinate noise!).
- **Single Hairline Keyline Strip (52px — ZERO nested boxes, ZERO rainbow bars):**
  - 3 equal columns separated by `1px` vertical hairlines:
    - **`678k`** `Wealth (5.8%)`
    - **`86%`** `Automated · 25 pol`
    - **`15.5k`** `Workers`
  - Subtle inline toggle right underneath: `More metrics ▾` → expands a clean hairline row for `Coin (36.2k)` · `Compute (90)` · `Buildings (4.15k)`.
- **4 Crisp Underline Tabs (shadcn `TabsList`, `34px` height, `0px` radius bottom rule):**
  - `Activity` (Trace & Actions) · `Policies (25)` · `Messages (106)` · `Assets` (Buildings, Stock & Signals).
- **Clean `Activity` / Wake Trace Body (Immediately Above the Fold!):**
  - **Single calm summary line:** `Day 100 · Medium effort · 3 manual · 8 policies · 4 refusals`
  - **Compact utility strip:** Quiet inline `ToggleGroup` filter (`All | Manual | Policies | Refusals`) + two subtle disclosure triggers: `Compute 90 cr ▾` and `Jumps ▾` (revealing Refusal / First Sleep / Peak Nodes jumps on click!).
  - **Immediate `Trace` list:** Clean hairline-separated chronological `TraceLine` rows visible right at the top of the drawer — click any row to expand E-10 trigger/branch source & signal reads inside a clean parchment `CodeBlock`.

### C. South Chronometer (`BottomTimelineDeck`)
- **Single-Row Control Header (`34px`) + Clean Drafting Scrubber Track:**
  - Left: `Play / Pause` (`Button` primary/outline, `28px`, `3px` radius) · `◀` **`Day 101`** `/ 400` `▶` · Speed `ToggleGroup` (`1× 2× 4× 8×`) · quiet `Tour ▾` popover.
  - Right: `Act I | Act II` crisp segmented `ToggleGroup` (or subtle mode switch) + `Production ▾` outline trigger + tiny `i` tooltip icon for the `Non-Spatial E2` archival note.
  - **Removed from collapsed bar:** Duplicate `SCORE 15.0M`, `GAIN +1.24M/d`, `×D100 1.1×`, `LLM 0`, `End · D400` clutter, and redundant bottom/canvas `Illustrative spatial layout` strips! All deep telemetry lives inside the expandable `Production` stage (1 click!).

### D. 3D Map Overlays (Speech Bubbles & District Plates)
- Styled as crisp **engraved cartographic plates** (`2px` radius, parchment ground `#faf6ee`, `1px solid #b8aa92`, dark iron-gall ink `#1e1914`, zero glow/blur haze).
- At rest, keep simultaneous speech callouts restrained (max 2–3 calm minimal plates showing Name + concise excerpt; full details on hover/click) so the 3D city architecture dominates.

---

## 4. Do's and Don'ts Checklist (Enforced on Every PR & Review)

| Do | Don't |
| :--- | :--- |
| Default to warm archival parchment (`#f5efe3` / `#faf6ee`) with iron-gall ink (`#1e1914`). | Default to dark glowing glassmorphism with amber neon halos. |
| Use architectural `2px–4px` radii (max `6px` on dialogs). | Use `999px` pill buttons, `20px` bubble docks, or Apple squircle blobs. |
| Indicate live/awake state with quiet typography or a static geometric mark. | Use blinking, pulsing, or throbbing dots anywhere in the UI. |
| Separate sections with `1px` `<Separator />` hairlines and whitespace. | Nest bordered cards inside bordered cards ("card soup"). |
| Show every datum (Score, Day, Era, Awake) in **one** fixed zone. | Repeat Score, Gain, Multiplier, or `AWAKE` across 2–3 places simultaneously. |
| Put primary content (Trace steps, Policies, Messages) immediately above the fold. | Stack 5–10 rows of KPI boxes and filter bars that push real content off-screen. |
| Tuck secondary tools (`City Craft`, `Studio`, `Photo`, `Share`, `Compute Ledger`, `Jumps`) behind crisp `Popover` / `Collapsible` triggers. | Float secondary toolbars or persistent live-activity pills over the 3D map. |
