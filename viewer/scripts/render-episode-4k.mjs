#!/usr/bin/env node
/**
 * Project ERiDU — Deterministic 4K Episode & Storyboard Renderer (Pure Node 24, zero external deps)
 *
 * Drives headless Edge/Chrome over CDP using `window.__ERIDU_CINEMA__.seekFrame(i)` at
 * `1920x1080` (preview) or `3840x2160` (4K: CSS 1920x1080 @ dpr 2), captures lossless PNG frames,
 * writes optional `.vtt` subtitles, and prints/runs an `ffmpeg` stitch command.
 *
 * Examples:
 *   node scripts/render-episode-4k.mjs public/episodes/ep1.json --dry-run
 *   node scripts/render-episode-4k.mjs public/episodes/ep1.json --preset 1080p --fps 24 --chapter 3 --vtt
 *   node scripts/render-episode-4k.mjs public/episodes/ep1.json --preset 4k --fps 30 --burn-subtitles
 */

import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const VIEWER_ROOT = path.resolve(__dirname, "..");

const PRESETS = {
  "1080p": { id: "1080p", width: 1920, height: 1080, cssWidth: 1920, cssHeight: 1080, dpr: 1, defaultFps: 30, tier: "cinema_4k" },
  "4k": { id: "4k", width: 3840, height: 2160, cssWidth: 1920, cssHeight: 1080, dpr: 2, defaultFps: 30, tier: "cinema_4k" },
};

const BROWSER_CANDIDATES = [
  process.env.ERIDU_BROWSER,
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/microsoft-edge",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter(Boolean);

const WINDOWS_FFMPEG_CANDIDATES = [
  process.env.ERIDU_FFMPEG,
  "C:\\ffmpeg\\bin\\ffmpeg.exe",
  "C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe",
  path.join(os.homedir(), "scoop", "shims", "ffmpeg.exe"),
  path.join(os.homedir(), "AppData", "Local", "Microsoft", "WinGet", "Links", "ffmpeg.exe"),
].filter(Boolean);

function printHelp() {
  console.log(`Project ERiDU — Deterministic 4K Episode & Storyboard Renderer

Usage:
  node scripts/render-episode-4k.mjs <manifest.json> [options]

Options:
  --preset <1080p|4k>    Output resolution preset (default: 4k = 3840x2160 @ dpr 2)
  --fps <24|30|60>       Frame rate in frames per second (default: 30)
  --chapter <1..N>       Render only a single episode chapter
  --start <sec>          Start timestamp in seconds (overrides chapter start)
  --end <sec>            End timestamp in seconds (overrides chapter end)
  --out <dir>            Output directory (default: viewer/renders/<id>-<preset>)
  --vtt                  Export WebVTT subtitle file (subtitles.vtt)
  --burn-subtitles       Export subtitles.vtt and burn captions into video via ffmpeg
  --audio <path>         Optional audio stem (WAV/MP3/AAC) to mux into final video
  --prores               Master as Apple ProRes 422 HQ (.mov) instead of H.264 (.mp4)
  --frames-only          Capture lossless PNG frames and write ffmpeg command without encoding
  --url <http://...>     Attach to an already running viewer URL instead of starting vite preview
  --browser <path>       Explicit Edge/Chrome executable path
  --ffmpeg <path>        Explicit ffmpeg binary path
  --dry-run              Print resolved render plan, chapter ranges, and ffmpeg command, then exit 0
  --help, -h             Show this help message
`);
}

export function parseCliArgs(argv) {
  const opts = {
    input: null,
    outDir: null,
    preset: "4k",
    fps: null,
    chapter: null,
    startSec: null,
    endSec: null,
    vtt: false,
    burnSubtitles: false,
    prores: false,
    framesOnly: false,
    audioPath: null,
    url: null,
    browser: null,
    ffmpeg: null,
    dryRun: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") opts.help = true;
    else if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--vtt") opts.vtt = true;
    else if (a === "--burn-subtitles") { opts.burnSubtitles = true; opts.vtt = true; }
    else if (a === "--prores") opts.prores = true;
    else if (a === "--frames-only") opts.framesOnly = true;
    else if (a === "--preset" && i + 1 < argv.length) opts.preset = argv[++i].toLowerCase() === "1080p" ? "1080p" : "4k";
    else if (a === "--fps" && i + 1 < argv.length) { const n = Number(argv[++i]); if (Number.isFinite(n) && n >= 1 && n <= 120) opts.fps = Math.round(n); }
    else if (a === "--chapter" && i + 1 < argv.length) { const n = Number(argv[++i]); if (Number.isInteger(n) && n >= 1) opts.chapter = n; }
    else if ((a === "--start" || a === "--start-sec") && i + 1 < argv.length) { const n = Number(argv[++i]); if (Number.isFinite(n) && n >= 0) opts.startSec = n; }
    else if ((a === "--end" || a === "--end-sec") && i + 1 < argv.length) { const n = Number(argv[++i]); if (Number.isFinite(n) && n > 0) opts.endSec = n; }
    else if ((a === "--out" || a === "--out-dir") && i + 1 < argv.length) opts.outDir = argv[++i];
    else if (a === "--audio" && i + 1 < argv.length) opts.audioPath = argv[++i];
    else if (a === "--url" && i + 1 < argv.length) opts.url = argv[++i];
    else if (a === "--browser" && i + 1 < argv.length) opts.browser = argv[++i];
    else if (a === "--ffmpeg" && i + 1 < argv.length) opts.ffmpeg = argv[++i];
    else if ((a === "--episode" || a === "--storyboard" || a === "--input") && i + 1 < argv.length) opts.input = argv[++i];
    else if (!a.startsWith("-") && !opts.input) opts.input = a;
  }
  return opts;
}

export function computeRenderPlan(doc, opts = {}) {
  const presetSpec = PRESETS[opts.preset === "1080p" ? "1080p" : "4k"];
  const fps = opts.fps && Number.isFinite(opts.fps) && opts.fps > 0 ? Math.round(opts.fps) : presetSpec.defaultFps;

  const isEp = Array.isArray(doc?.chapters);
  let totalDurationSec = 0;
  const chapters = [];

  if (isEp) {
    let cursor = 0;
    for (const ch of doc.chapters) {
      const dur = Math.max(0.1, Number(ch.durationSec) || 1);
      const sf = Math.round(cursor * fps);
      const ef = Math.round((cursor + dur) * fps);
      chapters.push({
        index: ch.index,
        id: ch.id,
        title: ch.title,
        startSec: cursor,
        endSec: cursor + dur,
        startFrame: sf,
        endFrame: ef,
        frameCount: Math.max(1, ef - sf),
      });
      cursor += dur;
    }
    totalDurationSec = cursor;
  } else if (Array.isArray(doc?.shots)) {
    totalDurationSec = doc.shots.reduce((acc, s) => acc + Math.max(0.1, Number(s.durationSec) || 0), 0);
  } else {
    throw new Error("Input JSON must be an EpisodeManifestV1 (chapters[]) or EriduStoryboardV1 (shots[]).");
  }

  let startSec = 0;
  let endSec = totalDurationSec;
  if (opts.chapter != null && chapters.length > 0) {
    const ch = chapters.find((c) => c.index === opts.chapter);
    if (!ch) throw new Error(`Chapter ${opts.chapter} not found (available: 1..${chapters.length}).`);
    startSec = ch.startSec;
    endSec = ch.endSec;
  }
  if (opts.startSec != null) startSec = Math.max(0, Math.min(totalDurationSec, opts.startSec));
  if (opts.endSec != null) endSec = Math.max(startSec, Math.min(totalDurationSec, opts.endSec));

  const startFrame = Math.round(startSec * fps);
  const endFrame = Math.max(startFrame + 1, Math.round(endSec * fps));
  return {
    kind: isEp ? "episode" : "storyboard",
    id: doc.id || "storyboard",
    title: doc.title || "Project ERiDU",
    runId: doc.runId || "astra-castle-n20-02",
    preset: presetSpec.id,
    width: presetSpec.width,
    height: presetSpec.height,
    cssWidth: presetSpec.cssWidth,
    cssHeight: presetSpec.cssHeight,
    dpr: presetSpec.dpr,
    fps,
    tier: presetSpec.tier,
    totalDurationSec,
    startSec,
    endSec,
    durationSec: Math.max(0, Number((endSec - startSec).toFixed(4))),
    startFrame,
    endFrame,
    frameCount: Math.max(1, endFrame - startFrame),
    chapters,
  };
}

function formatVttTs(sec) {
  const totalMs = Math.round(Math.max(0, sec) * 1000);
  const ms = totalMs % 1000;
  const totalS = Math.floor(totalMs / 1000);
  const s = totalS % 60;
  const totalM = Math.floor(totalS / 60);
  const m = totalM % 60;
  const h = Math.floor(totalM / 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
}

export function generateEpisodeVtt(doc, startSec = 0, endSec = Infinity) {
  if (!Array.isArray(doc?.chapters)) return "WEBVTT\n";
  const lines = ["WEBVTT", ""];
  let cursor = 0;
  for (const ch of doc.chapters) {
    const chStart = cursor;
    const chEnd = cursor + Math.max(0.1, Number(ch.durationSec) || 1);
    for (const cap of ch.captions || []) {
      const absStart = chStart + cap.atSec;
      const absEnd = Math.min(chEnd, absStart + cap.holdSec);
      if (absEnd <= startSec || absStart >= endSec) continue;
      const relStart = Math.max(0, absStart - startSec);
      const relEnd = Math.max(relStart + 0.1, Math.min(endSec, absEnd) - startSec);
      const clean = String(cap.text || "").replace(/\{([^}]+)\}/g, "$1").trim();
      const text = cap.quote ? `${cap.quote.seat} (Day ${cap.quote.day}): “${clean}”` : clean;
      lines.push(cap.id, `${formatVttTs(relStart)} --> ${formatVttTs(relEnd)}`, text, "");
    }
    cursor = chEnd;
  }
  return lines.join("\n");
}

function escapeFilterPath(p) {
  return p.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");
}

export function buildFfmpegArgs({ framesPattern, outFile, fps, startFrame = 0, vttPath = null, burnSubtitles = false, audioPath = null, prores = false }) {
  const args = ["-y", "-framerate", String(Math.max(1, Math.round(fps)))];
  if (startFrame > 0) args.push("-start_number", String(Math.floor(startFrame)));
  args.push("-i", framesPattern);
  if (audioPath) args.push("-i", audioPath);
  if (burnSubtitles && vttPath) args.push("-vf", `subtitles='${escapeFilterPath(vttPath)}'`);
  if (prores) {
    args.push("-c:v", "prores_ks", "-profile:v", "3", "-pix_fmt", "yuv422p10le");
  } else {
    args.push("-c:v", "libx264", "-preset", "slow", "-crf", "14", "-pix_fmt", "yuv420p", "-movflags", "+faststart");
  }
  if (audioPath) args.push("-c:a", "aac", "-b:a", "320k", "-shortest");
  args.push(outFile);
  return args;
}

function resolveBinary(explicit, candidates, cmdName) {
  if (explicit && fs.existsSync(explicit)) return explicit;
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  try {
    const out = execFileSync(process.platform === "win32" ? "where" : "which", [cmdName], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    const first = out.split(/\r?\n/)[0]?.trim();
    if (first && fs.existsSync(first)) return first;
  } catch {
    /* not on PATH */
  }
  return null;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForHttp(url, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class CdpSession {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener("open", () => resolve());
      this.ws.addEventListener("error", (err) => reject(err));
    });
    this.ws.addEventListener("message", (evt) => {
      const msg = JSON.parse(String(evt.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
  }
  async send(method, params = {}) {
    await this.ready;
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evalJson(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.text || JSON.stringify(res.exceptionDetails));
    }
    return res.result?.value;
  }
  close() {
    try { this.ws.close(); } catch { /* ignore */ }
  }
}

async function runCli() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help || !opts.input) {
    printHelp();
    process.exit(opts.help ? 0 : 1);
  }

  const inputPath = path.resolve(process.cwd(), opts.input);
  if (!fs.existsSync(inputPath)) {
    console.error(`ERROR: Input manifest not found: ${inputPath}`);
    process.exit(1);
  }

  const doc = JSON.parse(fs.readFileSync(inputPath, "utf8"));
  const plan = computeRenderPlan(doc, opts);
  const outDir = path.resolve(
    process.cwd(),
    opts.outDir || path.join(VIEWER_ROOT, "renders", `${plan.id}-${plan.preset}`),
  );
  const framesDir = path.join(outDir, "frames");
  const framesPattern = path.join(framesDir, "frame_%06d.png");
  const vttPath = opts.vtt ? path.join(outDir, "subtitles.vtt") : null;
  const outExt = opts.prores ? ".mov" : ".mp4";
  const outVideo = path.join(outDir, `${plan.id}-${plan.preset}${outExt}`);

  const ffmpegArgs = buildFfmpegArgs({
    framesPattern,
    outFile: outVideo,
    fps: plan.fps,
    startFrame: plan.startFrame,
    vttPath,
    burnSubtitles: opts.burnSubtitles,
    audioPath: opts.audioPath ? path.resolve(process.cwd(), opts.audioPath) : null,
    prores: opts.prores,
  });

  const browserBin = resolveBinary(opts.browser, BROWSER_CANDIDATES, "msedge");
  const ffmpegBin = resolveBinary(opts.ffmpeg, WINDOWS_FFMPEG_CANDIDATES, "ffmpeg");
  const vttText = opts.vtt ? generateEpisodeVtt(doc, plan.startSec, plan.endSec) : null;
  const cueCount = vttText ? (vttText.match(/-->/g) || []).length : 0;

  if (opts.dryRun) {
    console.log(
      JSON.stringify(
        {
          dryRun: true,
          input: inputPath,
          outDir,
          outVideo,
          browserBin,
          ffmpegBin,
          vttPath,
          cueCount,
          plan,
          ffmpegCommand: [ffmpegBin || "ffmpeg", ...ffmpegArgs],
        },
        null,
        2,
      ),
    );
    return;
  }

  if (!browserBin) {
    console.error("ERROR: Edge/Chrome executable not found. Pass --browser <path> or set ERIDU_BROWSER.");
    process.exit(1);
  }

  await fsp.mkdir(framesDir, { recursive: true });
  if (vttPath && vttText) {
    await fsp.writeFile(vttPath, vttText, "utf8");
  }
  await fsp.writeFile(
    path.join(outDir, "ffmpeg-command.txt"),
    `${[ffmpegBin || "ffmpeg", ...ffmpegArgs].map((x) => (/\s/.test(x) ? `"${x}"` : x)).join(" ")}\n`,
    "utf8",
  );

  // Start local preview server if --url not provided
  let previewProc = null;
  let targetUrl = opts.url;
  if (!targetUrl) {
    const previewPort = await getFreePort();
    previewProc = spawn(
      process.platform === "win32" ? "npx.cmd" : "npx",
      ["vite", "preview", "--host", "127.0.0.1", "--port", String(previewPort), "--strictPort"],
      { cwd: VIEWER_ROOT, stdio: "ignore", shell: process.platform === "win32" },
    );
    targetUrl = `http://127.0.0.1:${previewPort}/?cinema=1&run=${encodeURIComponent(plan.runId)}`;
    await waitForHttp(`http://127.0.0.1:${previewPort}/`, 20000);
  } else if (!targetUrl.includes("cinema=")) {
    targetUrl += `${targetUrl.includes("?") ? "&" : "?"}cinema=1`;
  }

  const cdpPort = await getFreePort();
  const userDataDir = await fsp.mkdtemp(path.join(os.tmpdir(), "eridu-cdp-"));
  const browserProc = spawn(
    browserBin,
    [
      "--headless=new",
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${userDataDir}`,
      "--enable-webgl",
      "--use-gl=angle",
      "--ignore-gpu-blocklist",
      "--no-first-run",
      "--no-default-browser-check",
      `--window-size=${plan.cssWidth},${plan.cssHeight}`,
      "about:blank",
    ],
    { stdio: "ignore" },
  );

  try {
    await waitForHttp(`http://127.0.0.1:${cdpPort}/json/list`, 15000);
    const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
    const pageTarget = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
    if (!pageTarget) throw new Error("Could not find CDP page target");

    const cdp = new CdpSession(pageTarget.webSocketDebuggerUrl);
    try {
      await cdp.send("Page.enable");
      await cdp.send("Runtime.enable");
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: plan.cssWidth,
        height: plan.cssHeight,
        deviceScaleFactor: plan.dpr,
        mobile: false,
      });
      await cdp.send("Page.navigate", { url: targetUrl });

      // Wait for window.__ERIDU_CINEMA__.ready()
      await cdp.evalJson(`(async () => {
        const deadline = Date.now() + 45000;
        while (!window.__ERIDU_CINEMA__ && Date.now() < deadline) {
          await new Promise(r => setTimeout(r, 100));
        }
        if (!window.__ERIDU_CINEMA__) throw new Error("__ERIDU_CINEMA__ not found");
        return await window.__ERIDU_CINEMA__.ready();
      })()`);

      await cdp.evalJson(
        `window.__ERIDU_CINEMA__.load(${JSON.stringify(doc)}, { fps: ${plan.fps}, tier: ${JSON.stringify(plan.tier)} })`,
      );

      console.log(`Capturing ${plan.frameCount} frames (${plan.width}x${plan.height} @ ${plan.fps}fps) -> ${framesDir}`);
      for (let f = plan.startFrame; f < plan.endFrame; f++) {
        await cdp.evalJson(
          `window.__ERIDU_CINEMA__.seekFrame ? window.__ERIDU_CINEMA__.seekFrame(${f}) : window.__ERIDU_CINEMA__.renderFrameAt(${f} / ${plan.fps})`,
        );
        const shot = await cdp.send("Page.captureScreenshot", {
          format: "png",
          fromSurface: true,
          captureBeyondViewport: false,
        });
        const frameFile = path.join(framesDir, `frame_${String(f).padStart(6, "0")}.png`);
        await fsp.writeFile(frameFile, Buffer.from(shot.data, "base64"));
        const done = f - plan.startFrame + 1;
        if (done === 1 || done % plan.fps === 0 || done === plan.frameCount) {
          console.log(`  [${done}/${plan.frameCount}] frame_${String(f).padStart(6, "0")}.png`);
        }
      }
    } finally {
      cdp.close();
    }
  } finally {
    browserProc.kill();
    previewProc?.kill();
    await fsp.rm(userDataDir, { recursive: true, force: true }).catch(() => {});
  }

  if (!opts.framesOnly && ffmpegBin) {
    console.log(`Encoding final video -> ${outVideo}`);
    execFileSync(ffmpegBin, ffmpegArgs, { stdio: "inherit" });
    console.log(`DONE: ${outVideo}`);
  } else {
    console.log(`Frames captured in ${framesDir}. Run ffmpeg command saved in ${path.join(outDir, "ffmpeg-command.txt")}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  runCli().catch((err) => {
    console.error("render-episode-4k failed:", err);
    process.exit(1);
  });
}
