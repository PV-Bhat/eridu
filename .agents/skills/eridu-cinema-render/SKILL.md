---
name: eridu-cinema-render
description: Render deterministic 1080p or 4K cinematic videos of any Project ERiDU episode (`ep1.json`) or storyboard (`EriduStoryboardV1`) using headless Edge CDP (`window.__ERIDU_CINEMA__`) and `ffmpeg`. Use whenever the user asks to render a 4K video, capture an episode chapter, export WebVTT subtitles, or verify a cinema render plan.
---

# Project ERiDU — Deterministic 4K Cinema Rendering Skill

This skill guides deterministic frame-by-frame video capture for **Project ERiDU** on **Open Eridu** using `viewer/scripts/render-episode-4k.mjs`, `window.__ERIDU_CINEMA__`, and `ffmpeg`.

## Core guarantees

- **Zero drift / fixed clock:** Each frame steps `window.__ERIDU_CINEMA__.seekFrame(i)` (`i / fps`) with CSS transitions disabled and exact shader precompilation.
- **Native 4K geometry:** `--preset 4k` renders a `1920x1080` CSS viewport at `deviceScaleFactor: 2` for crisp `3840x2160` PNG frames (`--preset 1080p` uses `1920x1080` at `dpr: 1`).
- **Same manifest everywhere:** `public/episodes/ep1.json` (and any `EpisodeManifestV1` or `EriduStoryboardV1`) renders identically in the live Watch player and offline 4K capture.

## Step 1: Verify episode evidence before rendering (recommended)

For any episode manifest, confirm zero evidence or quote mismatches against the replay archive first:

```bash
# Bash
ERIDU_REPLAY_ROOT=C:/Users/astro/Desktop/Eridu-e11/runs node viewer/scripts/verify-episode.mjs viewer/public/episodes/ep1.json
```

```powershell
# PowerShell
$env:ERIDU_REPLAY_ROOT = "C:/Users/astro/Desktop/Eridu-e11/runs"
Set-Location viewer
node scripts/verify-episode.mjs public/episodes/ep1.json
```

## Step 2: Preview the render plan with `--dry-run`

Always inspect frame counts, chapter boundaries, Edge/ffmpeg detection, and the exact `ffmpeg` stitch command before a multi-thousand-frame capture:

```powershell
Set-Location viewer
node scripts/render-episode-4k.mjs public/episodes/ep1.json --preset 4k --fps 30 --vtt --dry-run
```

## Step 3: Render a chapter preview or full 4K master

### Fast 1080p chapter preview (e.g. Chapter 3 at 24fps with burned subtitles)

```powershell
Set-Location viewer
npm run build
node scripts/render-episode-4k.mjs public/episodes/ep1.json --preset 1080p --fps 24 --chapter 3 --burn-subtitles
```

### Full 4K H.264 cinema master (`3840x2160` @ `30fps`, CRF 14)

```powershell
Set-Location viewer
npm run build
node scripts/render-episode-4k.mjs public/episodes/ep1.json --preset 4k --fps 30 --vtt
```

### 4K ProRes 422 HQ mastering with optional audio stem

```powershell
Set-Location viewer
node scripts/render-episode-4k.mjs public/episodes/ep1.json --preset 4k --fps 30 --prores --audio ./renders/ep1-narration.wav
```

### Render a custom time slice or storyboard JSON

```powershell
Set-Location viewer
node scripts/render-episode-4k.mjs ./my-storyboard.json --preset 4k --fps 60 --start 10 --end 25 --out ./renders/custom-clip
```

## Step 4: Manual `ffmpeg` encoding (when using `--frames-only`)

The script saves the exact stitch command in `<outDir>/ffmpeg-command.txt`. Standard H.264 mastering command:

```bash
ffmpeg -y -framerate 30 -start_number 0 -i frames/frame_%06d.png \
  -c:v libx264 -preset slow -crf 14 -pix_fmt yuv420p -movflags +faststart \
  ep1-the-minds-went-quiet-4k.mp4
```

## Troubleshooting

- **Browser not found:** Pass `--browser "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"` or set `ERIDU_BROWSER`.
- **FFmpeg not installed:** Run with `--frames-only` to capture lossless PNG frames plus `subtitles.vtt` and `ffmpeg-command.txt`, then encode once `ffmpeg` is available.
- **Attach to an active dev server:** Pass `--url "http://127.0.0.1:5173/?run=astra-castle-n20-02&cinema=1"` to skip spawning `vite preview`.
