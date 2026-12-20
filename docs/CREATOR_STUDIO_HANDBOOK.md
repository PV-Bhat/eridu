# Open Eridu Creator Studio Handbook (Project ERiDU v12.3.4)

This handbook is a practical production guide for YouTubers, educators, journalists, and AI researchers who want to turn recorded civilizations from **Open Eridu** into deterministic 1080p or 4K documentaries, classroom walkthroughs, and interactive research explainers.

Every video produced with **Project ERiDU** shares one unusual property: your audience does not have to take your narration on faith. Every claim, quote, and turning point links directly back into the live 3D browser observatory at the exact day, lens, agent, and ledger event where it happened.

---

## 1. Who This Handbook Is For

| Creator Profile | What You Can Build | Primary Tools Used |
| --- | --- | --- |
| **YouTube Filmmakers** | 5 to 12 minute narrated documentaries, short-form vertical clips, model-drop comparisons | Studio Director, `eridu-cinema-render` 4K CLI, Dawn soundscape stems, clickable YouTube chapter deep links |
| **Educators and Instructors** | Interactive lectures on multi-agent coordination, automation failure modes, and experimental controls | Watch Room Episode Shelf, Curtain Split (`City / Policies` or `City / Awake`), `.vtt` captions, Research figures |
| **AI Researchers and Technical Writers** | Reproducible visual abstracts, animated scaling plates, auditable deep links inside papers and blogs | `Nordic Crisp` photography, `verify-episode.mjs`, `share-link.ts` permalinks with `beat=` event IDs |

---

## 2. Finding a Real Story Inside the 199-World Archive

You do not need to invent drama in Project ERiDU. The strongest episodes begin in the **Research** room (`?screen=research`) and **Explore** room (`?screen=explore`), where surprising outliers point straight to concrete mechanisms in the event logs.

### Step 1: Spot an Outlier in Research

Open the seven empirical figures (Chapters `00` through `06`) to locate worlds with sharp narrative tension:

- **Swarm Synergy (Chapter `02`):** Compare a visually massive 20-agent city against its matched N=1 solo baseline to uncover coordination taxes.
- **Autonomous Era and Regime Map (Chapters `04` and `05`):** Look across the `179` Act II continuations (`12` accelerating, `136` near-linear, `26` decelerating, `4` stalled, `1` reversal). Ask why a rare city accelerated (`astra-castle-n3-02` at `189.33x`), why a trailing sibling overtook a Day 100 leader (`astra-castle-n20-02` passing `astra-castle-n20-01` on Day 167), or why the lone reversal stopped (`neon-solo-01-b` reversing from Day 130 to Day 139).
- **Machine Pace (Chapter `06`):** Scrub two matched cities together across 10-day windows to see whether a city is gaining daily output or losing pace over time.

### Step 2: Interrogate the City Across All Eight Lenses

Once you click a point on a research figure and land inside Explore, inspect the same day through multiple spatial layers without losing your bearings:

| Lens | What It Reveals for Your Story | Best Narrative Moment |
| --- | --- | --- |
| **City** | Physical scale, coastal port growth, Citadel tiers, civic monuments | Opening reveals, Day 1 to Day 100 timelapses |
| **Agents** | House colors, individual territories, contributor arcs feeding monuments | Introducing protagonists and duplicate-commitment collisions |
| **Policies** | Executable automation networks and cross-agent rule dependencies | Showing how 99% of construction shifts from manual turns to rules |
| **Signals** | Machine-readable triggers and alert thresholds | Exposing silent alarms or coordination broadcasts |
| **Trade** | Recorded resource transfers filtered by manual vs policy routes | Proving the city keeps trading on zero-wake days |
| **Awake** | Which minds paid for an active model call today vs slept | Highlighting zero-wake stretches and Day 100 shutdown |
| **Score** | Spatial contribution towers and Act II compounding trajectories | Sibling overtakes, doublings, and reversals |
| **Curtain split** | Side-by-side split comparing physical `City` against any analytical lens | Revealing hidden mechanisms directly over the sunlit architecture |

### Step 3: Pull Verbatim Quotes and Exact Ledger IDs

Click any citizen or district to dock its **5:7 Agent Player Card** (`344 x 482`) in the east folio:

- Check the **10-good inventory tray** (`Grain -> Bread`, `Flax -> Cloth`, `Timber -> Furniture`, `Clay -> Bricks`, `Wine`, `Coin`) for recorded surplus listings (lapis up-tick) and shortages (Kiln Vermilion down-tick).
- Open **Messages** and **Board** to extract exact verbatim quotes (`snapshot.seats[seat].post.text`).
- Open **Activity** to capture exact ledger event IDs (for example `d43:e93`, `d100:e105391`, or refusal IDs `d43:e125` to `d43:e240`).
- Open **Policies** to inspect the exact condition and loop logic that drives Act II behavior.

---

## 3. Working Inside the Studio Room (`?screen=studio`)

Press `G` then `S` (or click **Studio** in the north bar / mobile bottom tab bar) to enter the Studio room without unmounting your active 3D scene.

### Live Shot Readout Ledger

The top of Studio prints the live camera and environment state for the frame currently behind the panel: active city run ID, day and era (`Act I` or `Act II`), active lens, Dawn atmosphere preset, semantic camera preset, and exact `yaw`, `pitch`, and `distance` in meters.

### The Five Built-In Studio Tools

1. **Director:** Sequence shots, day sweeps, lenses, curtain splits, and Dawn atmosphere transitions. Always prefer semantic coastal anchors (`offshore`, `seafront`, `harbor`, `royal_bridge`, `overview`, `macro`, `citadel`, `harborMouth`, `lighthouse`, `seat:<id>`, `monument:<kind>`) over literal XYZ coordinates so your storyboard remains valid across any city size (`N = 1` to `100`).
2. **Blueprint Studio:** Inspect modular Mesopotamian and Mediterranean structures and edit declarative architectural designs for title cards or structural cutaways.
3. **City Craft:** Display all ten architectural development tiers cleanly in isolation to explain visual progression to new viewers.
4. **Photo Mode:** Dismiss every interface rule and export crisp, watermark-free high-resolution stills for YouTube thumbnails, A/B thumbnail variants, and journal figures.
5. **New Run Studio:** Configure reproducible experiment templates and inspect provenance metadata (`rules_sha256`, `seed`, requested model ID, `pin_status`).

### Studio Episode Director Cue Strip and Episode Shelf

- **Episode Director Cue Strip (`director-cue-strip.tsx`):** Load any `EpisodeManifestV1` (`ep1.json`, `ep2.json`, `ep3.json`, or your own JSON) inside Studio to inspect every chapter's Act, day range, semantic camera anchor, Dawn atmosphere transition, caption count, and verified evidence chips. Jump directly to any chapter with one click, choose your preset (`4k` or `1080p`), frame rate (`24`, `30`, or `60` fps), subtitle burning, and ProRes options, then click the Dawn Orange **Copy command** button to copy the exact one-line CLI render command.
- **Watch Room Episode Shelf (`episode-shelf.tsx`):** Browse curated episodes (`public/episodes/catalog.json`), launch interactive playback, step straight into a featured civilization, or download `.vtt` subtitle tracks and `-cue-sheet.csv` narration sheets directly from the browser.

---

## 4. Authoring and Verifying Your Own `EpisodeManifestV1`

Both the interactive browser **Watch** player and the offline 4K renderer consume the exact same JSON format (`EpisodeManifestV1`, validated by `viewer/src/prototype/episode/episode-manifest.ts`). Author once, publish both an interactive web episode and a 4K YouTube film.

### Manifest Structure Checklist

```json
{
  "version": 1,
  "id": "ep-custom-harbor-study",
  "number": 4,
  "title": "Your Episode Title",
  "logline": "One plain sentence summarizing the empirical arc.",
  "runId": "astra-castle-n20-02",
  "compareRunId": "astra-castle-n20-01",
  "model": { "raw": "gpt-6.2-astra@medium", "display": "GPT-6.2 Astra", "lab": "OpenAI" },
  "provenance": {
    "rulesSha256": "<64-char sha256>",
    "fingerprint": "<64-char sha256>",
    "seed": "2",
    "runDate": "2026-12-10",
    "pinStatus": "unverified"
  },
  "durationSec": 360,
  "chapters": []
}
```

Inside each chapter:

- **Agent tokens:** Write `{Agent-14}` inside caption text instead of hard-coding nicknames. Both the Watch HUD and the caption exporter resolve `{Agent-N}` deterministically through `agent-palette.ts` (`Agent-1` = Cobalt, `Agent-2` = Vermilion, `Agent-14` = Copper, `Agent-17` = Ruby) so subtitles always match the 3D house colors.
- **VO clock slots:** Attach `"vo": { "id": "ep4_ch1_c1", "startSec": 2, "endSec": 14 }` to every caption. When you later drop recorded WAV stems into `audio.voStems`, the Watch player locks its engine clock to `audio.currentTime` automatically.
- **Evidence chips:** Display at most **3 concurrent chips** per frame (`atSec` + `holdSec`), each carrying a real `source` (`event`, `snapshot`, `aggregate`, or `continuation`) and a clickable `open` target (`StepInsideTarget`).
- **Act II honesty rule (mandatory):** Whenever a chapter enters Act II (`days > 100`), include a standing evidence chip stating clearly: `"City shown as built on Day 100. After that, only the score is recorded."`

### Choosing Dawn Lighting Presets for Visual Storytelling

| Preset ID | Display Name | Best Editorial Use |
| --- | --- | --- |
| `dawn_rise` | **Dawn Rise** | Opening sunrises (match cut from Arrival), waking horizons, hopeful Act II finales |
| `mediterranean_noon` | **Mediterranean Noon** | High-visibility daytime architecture, monument completions, coordination collisions |
| `golden_harbor` | **Golden Harbor** | Default coastal hero lighting, industrial compounding, warm harbor portraits |
| `nordic_crisp` | **Nordic Crisp** | Clean policy autopsies, analytical overlays, academic publication screenshots |
| `synthwave_dawn` | **Synthwave Dawn** | Zero-wake quiet hours, Day 100 Last Thought shutdowns, early Act II stillness |

### Verify Every Number Before Rendering

Run the archive verifier against the real replay folder before spending GPU time on a 4K render:

```bash
# PowerShell: $env:ERIDU_REPLAY_ROOT = "<path-to-eridu-runs>"
export ERIDU_REPLAY_ROOT="<path-to-eridu-runs>"
cd viewer
node scripts/verify-episode.mjs public/episodes/ep1.json
```

The verifier recomputes provenance, verbatim quotes, event IDs, building/policy tallies, doubling days, and sibling scores from raw observer exports and exits `0` only on `0` mismatches.

---

## 5. Subtitles, Narration Cue Sheets, and Dawn Audio Workflow

### Export WebVTT Subtitles and Narration Cue Sheets

Run the caption exporter on any `EpisodeManifestV1` JSON file:

```bash
cd viewer
node scripts/export-episode-captions.mjs public/episodes/ep1.json
```

What this tool guarantees automatically:

- Resolves every `{Agent-N}` token to its canonical house display name.
- Wraps and balances every subtitle strictly within the **2 lines x 46 characters (`<= 92` characters)** Watch HUD budget, cleanly subdividing longer lines at natural punctuation boundaries while preserving proportional timestamps.
- Writes `<dir>/<stem>.vtt` (upload directly to YouTube Closed Captions or burn via `--burn-subtitles`) and `<dir>/<stem>-cue-sheet.csv` (spreadsheet-ready voiceover timing sheet with `chapter`, `caption_id`, `start_sec`, `end_sec`, `duration_sec`, `text`, `char_count`, `line_wrap_ok`).

### Export a Deterministic Offline Dawn Soundtrack (WAV)

In addition to live Web Audio playback inside the browser (`dawn-sting.ts` and `soundscape.ts`), Project ERiDU ships a pure Node.js offline synthesizer (`viewer/scripts/render-ep1-soundtrack.mjs`) that renders a cinema-mastered `44.1 kHz` 16-bit stereo PCM WAV synced 1:1 to episode chapter boundaries (`Dm9 -> Bbmaj9 -> Fmaj7 -> C6/9` in Act I, transitioning at the Day 100 shutoff into a sparse suspended chord bed and quiet clockwork escapement ticks in Act II, resolving on a warm Dawn `Dmaj9` end card):

```bash
cd viewer
# Preview chapter cues and WAV size before rendering
node scripts/render-ep1-soundtrack.mjs --dry-run

# Render a fast 5-second audio check
node scripts/render-ep1-soundtrack.mjs --duration=5 --out renders/ep1-preview-5s.wav

# Render the full deterministic 7-minute stereo WAV (84 BPM, fixed seed 0x51a7e2)
node scripts/render-ep1-soundtrack.mjs --out renders/ep1-soundtrack.wav
```

You can pass the exported WAV directly to `render-episode-4k.mjs --audio renders/ep1-soundtrack.wav` for a music-only cinema cut, or import it into your DAW as a copyright-free bed underneath your voiceover track. Supported flags include `--episode <path>`, `--out <path>`, `--duration <sec>`, `--start <sec>`, `--sample-rate <hz>`, `--bpm <bpm>`, `--seed <int>`, and `--dry-run`.

### Recording and Mixing Narration With the Dawn Score

1. **Pacing:** Aim for `125` to `155` words per minute. Leave `1` to `2` seconds of silence on major cuts, monument completions, and the Day 100 shutoff so the city and music breathe.
2. **Procedural Dawn score:** Open Eridu's original `84 BPM` nostalgic analog dreamwave progression (`Dm9 -> Bbmaj9 -> Fmaj7 -> C6/9`, synthesized 100% locally in both the browser and `render-ep1-soundtrack.mjs`) is completely free of third-party copyright claims.
3. **Act I vs Act II sound design:** Use the muted `84 BPM` analog bass pulse during active Act I growth, then remove the bass pulse completely at the Day 100 shutoff (`shutoff` cue) so Act II plays on sparse glowing harmonic pads and quiet clockwork escapement ticks (`880 Hz` / `740 Hz`).
4. **Master loudness:** Deliver the final narration + music WAV stem at `-14 LUFS` integrated with a `-1.0 dBTP` true peak ceiling, ducking the music bed `-18 dB` to `-22 dB` beneath speech.

---

## 6. Deterministic 1080p and 4K Cinema Rendering (`eridu-cinema-render`)

Project ERiDU ships with a zero-dependency Node 24 headless Edge/Chrome CDP renderer (`viewer/scripts/render-episode-4k.mjs`) plus a native agent skill (`.agents/skills/eridu-cinema-render/SKILL.md`).

Instead of screen-recording a real-time browser window (which drops frames when complex 65,000-building cities pan), the renderer steps `window.__ERIDU_CINEMA__.seekFrame(i)` (`i / fps`) deterministically frame by frame, precompiles shaders, disables CSS transitions, captures lossless PNGs, and stitches the master via `ffmpeg`.

### Step 1: Always Preview the Plan With `--dry-run`

```bash
cd viewer
node scripts/render-episode-4k.mjs public/episodes/ep1.json --preset 4k --fps 30 --vtt --dry-run
```

Verify total frame count (for example `420s x 30fps = 12,600` frames), chapter boundaries, browser binary detection, and the generated `ffmpeg` command before launching a full capture.

### Step 2: Common Render Recipes

#### Fast 1080p Chapter Preview (24fps, Burned Subtitles)

```bash
cd viewer
npm run build
node scripts/render-episode-4k.mjs public/episodes/ep1.json --preset 1080p --fps 24 --chapter 3 --burn-subtitles
```

#### Full 4K YouTube H.264 Master (`3840x2160` @ `30fps`, CRF 14)

`--preset 4k` drives a `1920x1080` CSS viewport at `deviceScaleFactor: 2` so HUD hairlines, typography, and 3D coastal geometry render razor sharp at native `3840x2160`:

```bash
cd viewer
npm run build
node scripts/render-episode-4k.mjs public/episodes/ep1.json --preset 4k --fps 30 --vtt --audio ./renders/ep1-master-audio.wav
```

#### 4K Apple ProRes 422 HQ Editing Master (`.mov`)

Use `--prores` when importing footage into DaVinci Resolve, Premiere Pro, or Final Cut for additional color grading or multi-track mixing:

```bash
cd viewer
node scripts/render-episode-4k.mjs public/episodes/ep1.json --preset 4k --fps 30 --prores --vtt --audio ./renders/ep1-master-audio.wav
```

#### Custom Programmatic B-Roll Slice (60fps)

Capture an isolated 15-second B-roll clip from any `EpisodeManifestV1` or `EriduStoryboardV1` JSON:

```bash
cd viewer
node scripts/render-episode-4k.mjs ./my-storyboard.json --preset 4k --fps 60 --start 10 --end 25 --out ./renders/harbor-broll
```

#### Capturing Lossless Frames Without Local `ffmpeg`

Pass `--frames-only` to save `frames/frame_%06d.png`, `subtitles.vtt`, and `ffmpeg-command.txt`. Encode later on any machine with `ffmpeg`:

```bash
ffmpeg -y -framerate 30 -start_number 0 -i frames/frame_%06d.png \
  -i ep1-master-audio.wav \
  -c:v libx264 -preset slow -crf 14 -pix_fmt yuv420p \
  -c:a aac -b:a 256k -movflags +faststart \
  ep1-the-minds-went-quiet-4k.mp4
```

### Complete CLI Flag Reference (`render-episode-4k.mjs`)

| Flag | Default | Description |
| --- | --- | --- |
| `--preset <1080p\|4k>` | `4k` | `1080p` (`1920x1080`, dpr 1) or `4k` (`3840x2160`, CSS `1920x1080` at dpr 2) |
| `--fps <24\|30\|60>` | `30` | Deterministic frame rate (`1` to `120` supported) |
| `--chapter <1..N>` | All | Render a single episode chapter |
| `--start <sec>` / `--end <sec>` | Full span | Render an arbitrary second range (overrides chapter boundaries) |
| `--out <dir>` | `viewer/renders/<id>-<preset>` | Output directory for frames, subtitles, and stitched video |
| `--vtt` | Off | Export synchronized `subtitles.vtt` |
| `--burn-subtitles` | Off | Export `subtitles.vtt` and hard-burn captions into the encoded video |
| `--audio <path>` | None | Mux WAV, MP3, or AAC master audio track into the final video |
| `--prores` | Off | Output Apple ProRes 422 HQ (`.mov`) instead of H.264 (`.mp4`) |
| `--frames-only` | Off | Capture PNG frames + `ffmpeg-command.txt` without running `ffmpeg` |
| `--url <http://...>` | Auto `vite preview` | Attach to an active local dev server instead of spawning preview |
| `--browser <path>` | Auto-detected | Explicit Edge or Chrome binary path (or set `ERIDU_BROWSER`) |
| `--ffmpeg <path>` | Auto-detected | Explicit `ffmpeg` path (or set `ERIDU_FFMPEG`) |
| `--dry-run` | Off | Print resolved frame plan, chapters, and `ffmpeg` command, then exit `0` |

### Using the Native Agent Skill (`eridu-cinema-render`)

If you collaborate with an AI coding agent inside the Eridu repository, the repo ships `.agents/skills/eridu-cinema-render/SKILL.md`. You can ask the agent directly: *"Verify Episode 1 and render a 1080p 24fps preview of Chapter 3 with burned subtitles"* or *"Export a 4K ProRes master of my custom storyboard from second 15 to second 40"*, and it will run the verified pipeline automatically.

---

## 7. Connecting Your Video to the Live World (`share-link.ts`)

Every Open Eridu documentary ends with an invitation to investigate. Build clickable YouTube description links and blog citations using the canonical `share-link.ts` parameters:

### Deep-Link Recipes

- **Open an interactive Episode at any chapter and local second:**
  `https://openeridu.org/?screen=watch&ep=1&ch=3&t=19`
- **Land inside Explore at an exact day, lens, agent, and recorded ledger event:**
  `https://openeridu.org/?screen=explore&run=astra-castle-n20-02&era=act1&day=43&lens=agents&sky=mediterranean_noon&follow=Agent-14&beat=d43:e93`
- **Open a side-by-side Curtain Split comparing the living city against an analytical lens:**
  `https://openeridu.org/?screen=explore&run=astra-castle-n20-02&era=act1&day=100&lens=city&curtain=awake:0.5&sky=synthwave_dawn`
- **Jump straight into an Act II autonomous milestone:**
  `https://openeridu.org/?screen=explore&run=astra-castle-n20-02&era=act2&day=167&lens=score&sky=dawn_rise`
- **Send researchers directly to the 7 empirical figures and 9 Model Cards:**
  `https://openeridu.org/?screen=research`

### Link Validation Rules to Keep in Mind

- `beat=` accepts only clean event or beat ID tokens (such as `d43:e93` or `d100:e105391`). Free-text prose is strictly rejected by `share-link.ts`.
- Any link containing `run=` without `screen=` automatically opens **Explore**, preserving backward compatibility for older blog and paper citations.
- Use **Share** in the top-right bar of Explore to copy a permalink that captures your exact camera `pose` automatically when no seat is followed.

---

## 8. Creator Provenance and Editorial Trust Checklist

Before publishing any documentary, classroom module, or benchmark video built with Open Eridu, verify these six standards:

- [ ] **Name the platform and experience accurately:** Use **Open Eridu** for the platform and **Project ERiDU** for the interactive world.
- [ ] **Publish full provenance in your description:** Always list `runId`, exact requested model ID, `pin_status` (`verified` or `unverified`), `seed`, `runDate`, and `rules_sha256`.
- [ ] **Distinguish recorded evidence from visual reconstruction:** If you create custom B-roll, interior animations, or illustrative graphics outside the engine, label them plainly as reconstructions while linking viewers to the real event IDs underneath.
- [ ] **Include the Act II record-scope notice:** Whenever showing Days 101 to 400, state clearly that the physical city layout and transfer ledger reflect Day 100 while Days 101 to 400 record the score trajectory only.
- [ ] **Link the broader corpus alongside your highlight:** Give viewers a direct link to the Research room (`?screen=research`) or sibling seed so they can check how representative your featured city is across all 199 worlds.
- [ ] **Check accessibility:** Upload your generated `.vtt` caption track, verify legible subtitle contrast, and honor Dawn visual calm (clear numbers, unhurried cuts, zero misleading graphics).
