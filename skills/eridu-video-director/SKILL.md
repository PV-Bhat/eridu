---
name: eridu-video-director
description: Direct, storyboard, preview, and render deterministic 4K cinematic videos of Project ERiDU runs and bundled cities using Storyboard JSON v1, extract-story.mjs, and the zero-dependency CDP renderer render-video.mjs.
---

# Eridu Video Director

Turn any Project ERiDU simulation run (`runs/<id>/`) or bundled public city (`viewer/public/cities/<slug>/`) into a deterministic, cinema-grade 4K video — complete with eased camera orbits, `0–100%` curtain sweeps, unified custom agent/signal filters, Day-100 *The Last Thought* ceremonies, Act II machine-afterlife codas, and editorial title cards.

## Quick-Start Workflow (5 Steps)

```powershell
# 1. Preflight doctor check (Node >= 24, browser, live ANGLE WebGL, ffmpeg, viewer/dist)
node viewer/scripts/render-video.mjs --doctor

# 2. List & inspect runs, then emit a Storyboard JSON v1 file
node skills/eridu-video-director/scripts/extract-story.mjs --list
node skills/eridu-video-director/scripts/extract-story.mjs `
  --run openeridu-ziggurat-metro-01 `
  --emit-storyboard viewer/renders/metro-storyboard.json

# 3. Contact-sheet visual check (1 midpoint frame per shot -> labeled contact.png)
node viewer/scripts/render-video.mjs `
  --storyboard viewer/renders/metro-storyboard.json `
  --contact-sheet

# 4. Fast slice preview (960x540 @ 24fps, first 5 seconds)
node viewer/scripts/render-video.mjs `
  --storyboard viewer/renders/metro-storyboard.json `
  --preset preview --start-sec 0 --duration 5

# 5. Full 4K30 cinema master (CSS 1920x1080 @ dpr 2 -> crisp 3840x2160, BT.709 tv-range libx264 crf 14)
node viewer/scripts/render-video.mjs `
  --storyboard skills/eridu-video-director/templates/founding-to-afterlife.json `
  --preset 4k --audio procedural
# Optional 4K60: add --fps 60 · External score: --audio score.wav --audio-offset 2.5
```

> **Note on `ffmpeg`:** `render-video.mjs` auto-detects `ffmpeg` via `--ffmpeg`, `FFMPEG_PATH`, `PATH`, Python `imageio_ffmpeg.get_ffmpeg_exe()`, and common Windows install directories. PNG frames stream directly into `ffmpeg` via `image2pipe` (zero RAM buffering). When `ffmpeg` is absent, it never crashes — it saves lossless PNG frames (`frame_000001.png`…), `render_manifest.json`, and ready-to-run `encode.ps1` + `encode.sh` scripts (`winget install Gyan.FFmpeg`).

## Cinematography Cheat-Sheet

- **Shot duration:** Keep shots between **4–8 seconds** so the viewer absorbs geography before the next lens or camera transition.
- **Classic rhythm:** **Establish → Detail → Reveal** (wide `golden_hour` orbit → tight `custom` or `follow` spotlight → pullback or Act II coda).
- **Curtain discipline:** At most **1 curtain sweep per 30 seconds**; use `x: [0.0, 1.0]` with `easeInOutQuint` so the reveal feels deliberate and physical.
- **Grounded storytelling (zero false claims):** Always check `extract-story.mjs --json` `signalChannels` and `tradeByRange` BEFORE writing shots or title cards. If `signalChannels.crossAgentTotal === 0`, skip a multi-channel signals shot and fall back to an HQ-beacon (`self`) close-up or retitle honestly — never claim signal arcs or trades a run doesn't contain.
- **Strict schema validation:** `render-video.mjs --dry-run` rejects unknown keys (with Levenshtein `<= 2` `"did you mean?"` hints) and unrecognized `customFilter.preset` IDs (`trade_wealth | signal_nerves | policy_engine | agent_spotlight`) and exits `1`.
- **Title card safe areas:** Keep editorial headings in `lower_third` or `top_left`; reserve `center` strictly for Day-100 `ceremony` cards or closing cards.
- **Which lens tells which story:**
  - `city` — Founding dawn, skyline milestones, closing hero shots
  - `agents` — **Sprint 3** Flattened porcelain UKKIN Agent Stage (`uStage = 1.0`), hybrid `i`-Pawns/avatars, head-height catenary message ribbons, queued envelopes & sleeping automation
  - `trade` — Peak commerce surges, harbor caravan traffic, supply-chain booms
  - `policies` — **Sprint 3** Policy Lens (`uStage = 0.35`), ME Floor Clock-Dials, Mechanical Sunrise Gate strips, confirmed `cause_eid` evidence routes
  - `signals` — Agent-to-agent coordination (`direct | market | order | trader | self`)
  - `score` — Act II machine afterlife compounding & tier evolution
  - `custom` — Isolating one agent/seat with dimmed surroundings (`CustomFilterConfig` v1)

## Storyboard JSON v1 Schema

| Field | Type / Values | 1-Line Example |
| :--- | :--- | :--- |
| `version` | `1` | `"version": 1` |
| `title` | `string` | `"title": "Eridu: Founding to Afterlife"` |
| `runId` | `string?` | `"runId": "openeridu-ziggurat-metro-01"` |
| `fps` / `width` / `height` | `number?` | `"fps": 30, "width": 3840, "height": 2160` |
| `renderTier` | `"interactive" \| "studio" \| "cinema_4k"` | `"renderTier": "cinema_4k"` |
| `atmosphere` | `"mediterranean" \| "golden_hour" \| "cyber_dusk" \| "dawn_eridu"` | `"atmosphere": "dawn_eridu"` |
| `theme` | `"light" \| "dark"` | `"theme": "dark"` |
| `hideHud` / `watermark` | `boolean?` | `"hideHud": true, "watermark": true` |
| `shots[].kind` | `"scene" \| "brand_intro" \| "brand_outro"` | `"kind": "brand_intro"` (3.0s Sunrise-over-`i`) |
| `shots[].day` | `number \| { from, to, ease? }` | `"day": { "from": 1, "to": 20, "ease": "easeInOutCubic" }` |
| `shots[].view` | `"city" \| "agents" \| "policies" \| "signals" \| "trade" \| "awake" \| "score" \| "custom"` | `"view": "agents"` |
| `shots[].stageFlows` | `{ mask?: 0..63, harborSales?: boolean }` (6-bit `StageFlowFlag`: 1=Msg/Board, 2=Sleep/Wake, 4=Trade, 8=Castle, 16=Signals, 32=ME Dials) | `"stageFlows": { "mask": 3, "harborSales": false }` |
| `shots[].stageFocusSeat` | `string?` (optional seat spotlighted on Agent Stage) | `"stageFocusSeat": "Agent-2"` |
| `shots[].policyPlateSeat` | `string?` (optional seat opening SVG Circuit Plate) | `"policyPlateSeat": "S04"` |
| `shots[].policyCircuitId` | `string?` (normalized policy ID highlighted in Plate/Tablet) | `"policyCircuitId": "e469"` |
| `shots[].curtain` | `{ enabled, x: 0..1 \| [a, b], leftView?, rightView?, ease? }` | `"curtain": { "enabled": true, "x": [0, 1], "leftView": "city", "rightView": "agents" }` |
| `shots[].camera` | `{ kind: "orbit"\|"pan"\|"follow"\|"preset"\|"pose", target?, distance?, yawDeg?, pitchDeg?, seat? }` | `"camera": { "kind": "orbit", "target": "castle", "distance": [68, 50], "yawDeg": [-28, 32] }` |
| `shots[].ceremony` | `"none" \| "last_thought"` | `"ceremony": "last_thought"` |
| `shots[].customFilter` | Unified `CustomFilterConfig` v1 (canonical D1 channels: `direct \| market \| order \| trader \| self`) | `"customFilter": { "enabled": true, "selectedSeats": ["Agent-1"], "dimBackground": 0.55, "layers": { "signals": true, "signalChannels": { "direct": true, "market": true, "order": true, "trader": true, "self": false } } }` |
| `titleCards[]` | `{ id, startSec, endSec, heading, subheading?, kicker?, position?, style?, fadeSec? }` | `{ "id": "t1", "startSec": 0.6, "endSec": 5, "heading": "Founding", "position": "lower_third", "style": "editorial" }` |

### Built-In Templates

- [`templates/sprint3-agent-stage.json`](templates/sprint3-agent-stage.json) — **Sprint 3** 4-shot UKKIN Agent Stage showcase (`astra-guild-01` D30→31 & D72→73: golden-hour city → Curtain Wipe into flattened porcelain stage → Scene A `m111` delivery + `m119` broadcast → Scene B sleeping Agent-2 with bakery policy `d72:e156` + queued `m147` burst).
- [`templates/sprint3-visual-policies.json`](templates/sprint3-visual-policies.json) — **Sprint 3** 3-shot Zero-Text ME Policies showcase (`openeridu-ziggurat-metro-01` D68: `uStage=0.35` partial crush → S04 ME Floor Clock-Dial & Mechanical Sunrise Gate `e469→e470` 4 wine to S08 → Harbor `e471` stays dark).
- [`templates/sprint2-4k-showcase.json`](templates/sprint2-4k-showcase.json) — 10-second 4-shot 4K30 showcase (golden-hour establishing orbit → `0→100%` City/Trade curtain sweep → 5-channel `signal_nerves` custom filter spotlight → Day-100 *The Last Thought* ceremony).
- [`templates/founding-to-afterlife.json`](templates/founding-to-afterlife.json) — 6-shot civilization arc (establishing orbit → `0→100%` trade curtain sweep → policy automation web → Day 100 `last_thought` ceremony → Act II machine coda → closing skyline hero).
- [`templates/agent-detective-spotlight.json`](templates/agent-detective-spotlight.json) — 5-shot agent investigation (overview → custom filter spotlight on `Agent-1` with canonical D1 signal channels → follow chase orbit → split curtain City vs Signals → closing card).

### Reference Throughput (Intel UHD Graphics · ANGLE D3D11)

- **Contact Sheet (`1920×1080`, 4 shots):** ~108s total (including ~90s cold shader precompile).
- **4K30 Master (`3840×2160`, 300 frames / 10s, `libx264 -crf 14`):** 439.7s total (`1,465.6 ms/frame` inclusive / `~1.16 s/frame` steady-state), `100.14 MB` MP4 (`84 Mbps`, `3840×2160` progressive). On discrete GPUs expect 3–5× faster frame times.

## `window.__ERIDU_CINEMA__` Atomic Runtime API

When the viewer loads with `?prototype=1&cinema=1`, `render-video.mjs` drives:

- `await window.__ERIDU_CINEMA__.ready()` — resolves when WebGL scene, shaders, and initial run data are settled.
- `await window.__ERIDU_CINEMA__.load(storyboard, { fps, tier })` — validates and loads the storyboard + configures deterministic render tier (`interactive | studio | cinema_4k`).
- `const r = await window.__ERIDU_CINEMA__.renderFrameAt(tSec)` — atomically evaluates the storyboard at `tSec`, applies camera/layers/curtain/filters, awaits day data if needed, runs `advanceFixedStep(1/fps)`, flushes DOM title cards, and returns `{ ready: true, ... }`.
- `window.__ERIDU_CINEMA__.buildAutoStoryboard()` — fallback generator when `--storyboard` is omitted.

## Troubleshooting

| Symptom | Cause | Fix |
| :--- | :--- | :--- |
| `--doctor` warns `viewer/dist/index.html MISSING` | No production build yet | Run `npm run build` inside `viewer/` |
| `Timed out waiting for window.__ERIDU_CINEMA__.ready()` | Stale `dist/` or runtime error on boot | Rebuild `viewer/` or pass `--url http://localhost:5176` |
| `ffmpeg not found` | Not on `PATH` or in `imageio_ffmpeg` | Install via `winget install Gyan.FFmpeg` or run generated `encode.ps1` |
| Very slow render above 720p | `--software` (SwiftShader) active | Remove `--software` to use hardware ANGLE D3D11 |
| Wrong agent/channel missing in spotlight | Legacy channel name (`signal`/`import`) | Use canonical D1 keys: `direct`, `market`, `order`, `trader`, `self` |
