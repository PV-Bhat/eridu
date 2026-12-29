#!/usr/bin/env node
/**
 * Eridu Offline Deterministic 4K Video Renderer (Pure Node 24, zero external npm deps)
 *
 * Implements the Opus 5.5 High + Astra 6.3 High Cinema Renderer Spec:
 *   - D3 Atomic single-step capture loop:
 *       await window.__ERIDU_CINEMA__.ready()
 *       await window.__ERIDU_CINEMA__.load(storyboard, { fps, tier })
 *       const r = await window.__ERIDU_CINEMA__.renderFrameAt(t) // verifies r && r.ready
 *       Page.captureScreenshot({ format: "png", fromSurface: true, captureBeyondViewport: false })
 *   - D8 4K capture geometry:
 *       CSS viewport 1920x1080 @ deviceScaleFactor: 2 -> crisp 3840x2160 output (default 30 fps; 60 opt-in)
 *   - Streaming PNG-to-ffmpeg pipe (`image2pipe`, libx264 slow crf 14 yuv420p) — never buffers all frames in RAM
 *   - Lossless PNG-sequence + encode.ps1 / encode.sh fallback when ffmpeg is absent
 *   - `--doctor` preflight (Node >= 24, browser, live ANGLE WebGL renderer, ffmpeg, viewer/dist freshness)
 *   - `--contact-sheet` midpoint-per-shot labeled grid preview (`contact.png`) via browser offscreen <canvas>
 */

import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const VIEWER_ROOT = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(VIEWER_ROOT, "..");
const EXTRACT_STORY_SCRIPT = path.join(
  REPO_ROOT,
  "skills",
  "eridu-video-director",
  "scripts",
  "extract-story.mjs"
);

const PRESETS = {
  preview: { width: 960, height: 540, fps: 24, tier: "studio", dpr: 1 },
  "720p": { width: 1280, height: 720, fps: 30, tier: "cinema_4k", dpr: 1 },
  "1080p": { width: 1920, height: 1080, fps: 30, tier: "cinema_4k", dpr: 1 },
  "4k": { width: 3840, height: 2160, fps: 30, tier: "cinema_4k", dpr: 2 },
};

const VALID_TIERS = new Set(["interactive", "studio", "cinema_4k"]);
const VALID_FORMATS = new Set(["mp4", "webm", "png-sequence"]);

const BROWSER_CANDIDATES = [
  process.env.ERIDU_BROWSER,
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter(Boolean);

const WINDOWS_FFMPEG_CANDIDATES = [
  "C:\\ffmpeg\\bin\\ffmpeg.exe",
  "C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe",
  "C:\\Program Files (x86)\\ffmpeg\\bin\\ffmpeg.exe",
  path.join(os.homedir(), "scoop", "shims", "ffmpeg.exe"),
  path.join(os.homedir(), "AppData", "Local", "Microsoft", "WinGet", "Links", "ffmpeg.exe"),
  path.join(os.homedir(), "AppData", "Local", "Programs", "Python", "Python312", "Lib", "site-packages", "imageio_ffmpeg", "binaries", "ffmpeg-win-x86_64-v7.1.exe"),
  path.join(os.homedir(), "AppData", "Local", "Programs", "Python", "Python311", "Lib", "site-packages", "imageio_ffmpeg", "binaries", "ffmpeg-win-x86_64-v7.1.exe"),
];

function printHelp() {
  console.log(`Eridu Offline Deterministic 4K Video Renderer (zero-dep Node 24)

Usage:
  node viewer/scripts/render-video.mjs [options]

Preflight & Preview:
  --doctor                     Check Node >= 24, Edge/Chrome, live ANGLE WebGL, ffmpeg, viewer/dist
  --contact-sheet              Capture 1 midpoint frame per shot into labeled contact.png grid
  --dry-run                    Print resolved render plan, detect ffmpeg/browser, and exit 0

Story Input:
  --storyboard <path.json>     Path to a Storyboard JSON v1 file
  --run <runId>                Run ID or city slug (auto-builds storyboard if --storyboard omitted)

Output:
  --out <path>                 Output MP4/WebM path OR output directory
                               (default: viewer/renders/<slug>-<timestamp>)
  --format <mp4|webm|png-sequence>  Output format (default: mp4)
  --keep-frames                Also write lossless frames/frame_000001.png while streaming to ffmpeg

Quality & Resolution:
  --preset <preview|720p|1080p|4k>  Resolution/FPS/Tier preset (default: 1080p)
                               preview = 960x540@24fps   (dpr 1, tier studio)
                               720p    = 1280x720@30fps  (dpr 1, tier cinema_4k)
                               1080p   = 1920x1080@30fps (dpr 1, tier cinema_4k)
                               4k      = 3840x2160@30fps (CSS 1920x1080 @ dpr 2, tier cinema_4k)
  --width <N>                  Override output width in pixels (auto dpr 2 at >=3840x2160)
  --height <N>                 Override output height in pixels
  --fps <N>                    Override frame rate (e.g. --fps 60 for 4K60 opt-in)
  --tier <interactive|studio|cinema_4k>  Override render tier

Slice & Execution:
  --start-sec <sec>            Start timestamp in seconds (default: 0)
  --duration <sec>             Render only this many seconds
  --max-frames <N>             Cap total captured frames
  --url <url>                  Use an already running viewer URL (default: auto vite preview)
  --audio <file|procedural>    Mux audio file (WAV/MP3/AAC) OR 'procedural' OfflineAudioContext synth sting (-c:a aac -b:a 320k)
  --audio-offset <sec>         Audio seek offset in seconds (default: 0)
  --software                   Use SwiftShader software WebGL (warns above 720p)
  --ffmpeg <path>              Explicit path to ffmpeg binary
  --help, -h                   Show this help message
`);
}

function parseArgs(argv) {
  const opts = {
    doctor: false,
    contactSheet: false,
    storyboard: null,
    run: null,
    out: null,
    preset: "1080p",
    width: null,
    height: null,
    fps: null,
    tier: null,
    startSec: 0,
    duration: null,
    maxFrames: null,
    url: null,
    format: "mp4",
    keepFrames: false,
    software: false,
    dryRun: false,
    ffmpeg: null,
    audio: null,
    audioOffset: 0,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--doctor") opts.doctor = true;
    else if (arg === "--contact-sheet") opts.contactSheet = true;
    else if (arg === "--storyboard" && argv[i + 1]) opts.storyboard = argv[++i];
    else if (arg === "--run" && argv[i + 1]) opts.run = argv[++i];
    else if (arg === "--out" && argv[i + 1]) opts.out = argv[++i];
    else if (arg === "--preset" && argv[i + 1]) opts.preset = argv[++i];
    else if (arg === "--width" && argv[i + 1]) opts.width = Number(argv[++i]);
    else if (arg === "--height" && argv[i + 1]) opts.height = Number(argv[++i]);
    else if (arg === "--fps" && argv[i + 1]) opts.fps = Number(argv[++i]);
    else if (arg === "--tier" && argv[i + 1]) opts.tier = argv[++i];
    else if (arg === "--start-sec" && argv[i + 1]) opts.startSec = Number(argv[++i]);
    else if (arg === "--duration" && argv[i + 1]) opts.duration = Number(argv[++i]);
    else if (arg === "--max-frames" && argv[i + 1]) opts.maxFrames = Number(argv[++i]);
    else if (arg === "--url" && argv[i + 1]) opts.url = argv[++i];
    else if (arg === "--format" && argv[i + 1]) opts.format = argv[++i];
    else if (arg === "--keep-frames") opts.keepFrames = true;
    else if (arg === "--software") opts.software = true;
    else if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--ffmpeg" && argv[i + 1]) opts.ffmpeg = argv[++i];
    else if (arg === "--audio" && argv[i + 1]) opts.audio = argv[++i];
    else if (arg === "--audio-offset" && argv[i + 1]) opts.audioOffset = Number(argv[++i]);
    else if (arg === "--help" || arg === "-h") opts.help = true;
  }
  return opts;
}

function slugify(value) {
  return String(value || "eridu-render")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "eridu-render";
}

function timestampTag() {
  return new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
}

async function pathExists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function findBrowser() {
  for (const candidate of BROWSER_CANDIDATES) {
    if (await pathExists(candidate)) return candidate;
  }
  return null;
}

async function detectFfmpeg(explicitPath) {
  const tryBinary = (binPath, source) => {
    try {
      execFileSync(binPath, ["-version"], { stdio: "ignore" });
      return { found: true, path: binPath, source };
    } catch {
      return null;
    }
  };

  if (explicitPath) {
    const hit = tryBinary(explicitPath, "--ffmpeg");
    if (hit) return hit;
  }
  if (process.env.FFMPEG_PATH) {
    const hit = tryBinary(process.env.FFMPEG_PATH, "FFMPEG_PATH");
    if (hit) return hit;
  }
  const onPath = tryBinary("ffmpeg", "PATH");
  if (onPath) return onPath;

  for (const py of ["python", "python3", "py"]) {
    try {
      const exe = execFileSync(
        py,
        ["-c", "import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())"],
        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
      ).trim();
      if (exe && (await pathExists(exe))) {
        const hit = tryBinary(exe, `python:${py}:imageio_ffmpeg`);
        if (hit) return hit;
      }
    } catch {
      // continue
    }
  }

  if (process.platform === "win32") {
    for (const candidate of WINDOWS_FFMPEG_CANDIDATES) {
      if (await pathExists(candidate)) {
        const hit = tryBinary(candidate, "windows-common");
        if (hit) return hit;
      }
    }
  }

  return { found: false, path: null, source: null };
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

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

class CDPClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      const onOpen = () => {
        cleanup();
        resolve();
      };
      const onError = (err) => {
        cleanup();
        reject(new Error(`CDP WebSocket error: ${err?.message || String(err)}`));
      };
      const cleanup = () => {
        this.ws.removeEventListener("open", onOpen);
        this.ws.removeEventListener("error", onError);
      };
      this.ws.addEventListener("open", onOpen);
      this.ws.addEventListener("error", onError);
    });

    this.ws.addEventListener("message", (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id) {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) {
            entry.reject(
              new Error(`CDP ${entry.method} failed: ${msg.error.message}`)
            );
          } else {
            entry.resolve(msg.result);
          }
        }
      } else if (msg.method) {
        const handlers = this.listeners.get(msg.method);
        if (handlers) {
          for (const h of handlers) h(msg.params);
        }
      }
    });

    this.ws.addEventListener("close", (ev) => {
      const why = `CDP connection closed (code=${ev?.code ?? "?"} reason=${ev?.reason || "none"})`;
      for (const [, entry] of this.pending) {
        entry.reject(new Error(`${why} while awaiting ${entry.method}`));
      }
      this.pending.clear();
    });
  }

  on(method, handler) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(handler);
  }

  send(method, params = {}, timeoutMs = 90000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP timeout (${timeoutMs}ms) on ${method}`));
        }
      }, timeoutMs);
      this.pending.set(id, {
        method,
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression, awaitPromise = true) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise,
    });
    if (res.exceptionDetails) {
      const desc =
        res.exceptionDetails.exception?.description ||
        res.exceptionDetails.text ||
        "Evaluation error";
      throw new Error(`Page eval error: ${desc}`);
    }
    return res.result?.value;
  }

  close() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.close();
    }
  }
}

async function launchBrowser({ browserPath, cssWidth, cssHeight, dpr, software }) {
  const port = await getFreePort();
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), "eridu-render-cdp-"));
  const glFlags = software
    ? [
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
        "--enable-webgl",
      ]
    : [
        "--use-gl=angle",
        "--use-angle=d3d11",
        "--enable-gpu",
        "--enable-webgl",
        "--ignore-gpu-blocklist",
      ];

  const args = [
    "--headless=new",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    `--window-size=${cssWidth},${cssHeight}`,
    `--force-device-scale-factor=${dpr}`,
    "--force-color-profile=srgb",
    "--hide-scrollbars",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-networking",
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    "--disable-backgrounding-occluded-windows",
    "--mute-audio",
    ...glFlags,
    "about:blank",
  ];

  const proc = spawn(browserPath, args, {
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });

  let stderrBuf = "";
  proc.stderr.on("data", (d) => {
    stderrBuf += d.toString();
    if (stderrBuf.length > 8000) stderrBuf = stderrBuf.slice(-4000);
  });

  const deadline = Date.now() + 20000;
  let pageWsUrl = null;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error(
        `Browser exited prematurely (${proc.exitCode}). stderr:\n${stderrBuf}`
      );
    }
    try {
      const resp = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (resp.ok) {
        const targets = await resp.json();
        const page = targets.find(
          (t) => t.type === "page" && t.webSocketDebuggerUrl
        );
        if (page) {
          pageWsUrl = page.webSocketDebuggerUrl;
          break;
        }
      }
    } catch {
      // still booting
    }
    await sleep(150);
  }

  if (!pageWsUrl) {
    proc.kill();
    throw new Error(
      `Timed out waiting for CDP target on port ${port}. stderr:\n${stderrBuf}`
    );
  }

  const cleanup = async () => {
    try {
      proc.kill();
    } catch {
      // ignore
    }
    await sleep(300);
    try {
      await fs.rm(userDataDir, { recursive: true, force: true });
    } catch {
      // ignore locked files on Windows
    }
  };

  return { proc, port, pageWsUrl, cleanup };
}

async function runDoctor(opts) {
  const checks = [];
  let fatal = false;

  // 1. Node >= 24
  const nodeMajor = Number(process.versions.node.split(".")[0]);
  const nodeOk = nodeMajor >= 24;
  checks.push({
    name: "Node.js >= 24",
    ok: nodeOk,
    detail: `v${process.versions.node}${nodeOk ? "" : " (upgrade to Node 24+ for native WebSocket CDP)"}`,
  });
  if (!nodeOk) fatal = true;

  // 2. Browser discovery
  const browserPath = await findBrowser();
  checks.push({
    name: "Headless Browser",
    ok: Boolean(browserPath),
    detail: browserPath || "Not found (install Edge/Chrome or set ERIDU_BROWSER)",
  });
  if (!browserPath) fatal = true;

  // 3. Live WebGL renderer probe
  let webglRenderer = "(skipped — no browser)";
  let webglOk = false;
  if (browserPath) {
    let br = null;
    let cdp = null;
    try {
      br = await launchBrowser({
        browserPath,
        cssWidth: 320,
        cssHeight: 240,
        dpr: 1,
        software: opts.software,
      });
      cdp = new CDPClient(br.pageWsUrl);
      await cdp.connect();
      await cdp.send("Runtime.enable");
      webglRenderer = await cdp.evaluate(`(() => {
        const c = document.createElement("canvas");
        const gl = c.getContext("webgl2") || c.getContext("webgl");
        if (!gl) return "NO_WEBGL";
        const ext = gl.getExtension("WEBGL_debug_renderer_info");
        return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      })()`);
      webglOk = Boolean(webglRenderer && webglRenderer !== "NO_WEBGL");
    } catch (err) {
      webglRenderer = `PROBE_ERROR: ${err.message}`;
    } finally {
      if (cdp) cdp.close();
      if (br) await br.cleanup();
    }
  }
  checks.push({
    name: opts.software ? "WebGL (SwiftShader)" : "WebGL (ANGLE D3D11)",
    ok: webglOk,
    detail: webglRenderer,
  });
  if (!webglOk) fatal = true;

  // 4. ffmpeg detection
  const ffmpeg = await detectFfmpeg(opts.ffmpeg);
  checks.push({
    name: "ffmpeg encoder",
    ok: ffmpeg.found,
    detail: ffmpeg.found
      ? `${ffmpeg.path} (${ffmpeg.source})`
      : "Not found (renderer will save lossless PNG sequence + encode.ps1/encode.sh; install via: winget install Gyan.FFmpeg)",
  });

  // 5. viewer/dist/index.html freshness
  const distIndex = path.join(VIEWER_ROOT, "dist", "index.html");
  let distDetail = "MISSING — run `npm run build` in viewer/";
  let distOk = false;
  if (await pathExists(distIndex)) {
    const stat = await fs.stat(distIndex);
    const ageHours = ((Date.now() - stat.mtimeMs) / 36e5).toFixed(1);
    distOk = true;
    distDetail = `${distIndex} (built ${ageHours}h ago${Number(ageHours) > 24 ? " — consider rebuilding if viewer source changed" : ""})`;
  } else if (opts.url) {
    distOk = true;
    distDetail = `Skipped (--url ${opts.url} provided)`;
  }
  checks.push({
    name: "viewer/dist/index.html",
    ok: distOk,
    detail: distDetail,
  });
  if (!distOk) fatal = true;

  console.log("\n=== Eridu Cinema Renderer — Doctor Preflight ===");
  for (const c of checks) {
    const badge = c.ok ? "[PASS]" : "[WARN]";
    console.log(`  ${badge} ${c.name.padEnd(24, " ")} ${c.detail}`);
  }
  console.log(fatal ? "\nStatus: NOT READY — fix [WARN] items above.\n" : "\nStatus: READY for deterministic rendering.\n");
  process.exit(fatal ? 1 : 0);
}

async function startVitePreview() {
  const port = await getFreePort();
  const viteBin = path.join(VIEWER_ROOT, "node_modules", "vite", "bin", "vite.js");
  const proc = spawn(
    process.execPath,
    [viteBin, "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
    {
      cwd: VIEWER_ROOT,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    }
  );
  const baseUrl = `http://127.0.0.1:${port}`;

  const deadline = Date.now() + 20000;
  let ready = false;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error(`vite preview exited prematurely with code ${proc.exitCode}`);
    }
    try {
      const resp = await fetch(baseUrl);
      if (resp.ok) {
        ready = true;
        break;
      }
    } catch {
      // still starting
    }
    await sleep(200);
  }
  if (!ready) {
    proc.kill();
    throw new Error(`Timed out waiting for vite preview at ${baseUrl}`);
  }

  return {
    baseUrl,
    port,
    cleanup: () => {
      try {
        proc.kill();
      } catch {
        // ignore
      }
    },
  };
}

function computeStoryboardDuration(storyboard) {
  if (!storyboard || !Array.isArray(storyboard.shots)) return 30;
  return storyboard.shots.reduce((sum, s) => sum + (Number(s?.durationSec) || 0), 0);
}

function computeShotMidpoints(storyboard) {
  if (!storyboard || !Array.isArray(storyboard.shots) || storyboard.shots.length === 0) {
    return [{ index: 0, id: "shot-1", label: "Midpoint", tSec: 0 }];
  }
  let cursor = 0;
  return storyboard.shots.map((shot, idx) => {
    const dur = Math.max(0.1, Number(shot?.durationSec) || 1);
    const mid = cursor + dur * 0.5;
    cursor += dur;
    return {
      index: idx,
      id: shot.id || `shot-${idx + 1}`,
      label: shot.label || shot.id || `Shot ${idx + 1}`,
      tSec: Number(mid.toFixed(3)),
    };
  });
}

function resolveOutputPaths(opts, storyboard) {
  const label = slugify(storyboard?.title || opts.run || "eridu-cinema");
  const stamp = timestampTag();
  let outputDir;
  let outputVideo;

  if (opts.out) {
    const resolved = path.resolve(process.cwd(), opts.out);
    const ext = path.extname(resolved).toLowerCase();
    if (ext === ".mp4" || ext === ".webm") {
      outputVideo = resolved;
      outputDir = path.dirname(resolved);
    } else {
      outputDir = resolved;
      outputVideo =
        opts.format === "png-sequence"
          ? null
          : path.join(outputDir, `${label}.${opts.format}`);
    }
  } else {
    outputDir = path.join(VIEWER_ROOT, "renders", `${label}-${stamp}`);
    outputVideo =
      opts.format === "png-sequence"
        ? null
        : path.join(outputDir, `${label}.${opts.format}`);
  }

  const framesDir = path.join(outputDir, "frames");
  const contactSheetPath = path.join(outputDir, "contact.png");
  return { outputDir, framesDir, outputVideo, contactSheetPath };
}

async function loadOrBuildStoryboard(opts) {
  if (opts.storyboard) {
    const sbPath = path.resolve(process.cwd(), opts.storyboard);
    const raw = await fs.readFile(sbPath, "utf8");
    const parsed = JSON.parse(raw);
    return { storyboard: parsed, source: sbPath };
  }

  if (opts.run && (await pathExists(EXTRACT_STORY_SCRIPT))) {
    const tmpOut = path.join(os.tmpdir(), `eridu-auto-sb-${Date.now()}.json`);
    try {
      execFileSync(
        process.execPath,
        [EXTRACT_STORY_SCRIPT, "--run", opts.run, "--emit-storyboard", tmpOut, "--preset", opts.preset],
        { stdio: "pipe", encoding: "utf8" }
      );
      const raw = await fs.readFile(tmpOut, "utf8");
      const parsed = JSON.parse(raw);
      return { storyboard: parsed, source: `extract-story:${opts.run}` };
    } catch {
      // Fall back to in-browser buildAutoStoryboard()
    } finally {
      await fs.rm(tmpOut, { force: true }).catch(() => {});
    }
  }

  return { storyboard: null, source: "runtime:buildAutoStoryboard()" };
}

async function writeEncodeScripts({ outputDir, framesDir, outputVideo, fps, width, height, format }) {
  const relFrames = path.relative(outputDir, framesDir).replace(/\\/g, "/") || "frames";
  const targetName = outputVideo ? path.basename(outputVideo) : `eridu-${width}x${height}.${format === "webm" ? "webm" : "mp4"}`;

  const mp4Cmd = `ffmpeg -y -framerate ${fps} -i "${relFrames}/frame_%06d.png" -vf "scale=out_range=tv:out_color_matrix=bt709" -c:v libx264 -preset medium -crf 14 -pix_fmt yuv420p -colorspace bt709 -color_primaries bt709 -color_trc bt709 -movflags +faststart "${targetName}"`;
  const hevcCmd = `ffmpeg -y -framerate ${fps} -i "${relFrames}/frame_%06d.png" -vf "scale=out_range=tv:out_color_matrix=bt709" -c:v libx265 -preset slow -crf 16 -pix_fmt yuv420p -colorspace bt709 -color_primaries bt709 -color_trc bt709 -tag:v hvc1 -movflags +faststart "${targetName.replace(/\.mp4$/i, ".hevc.mp4")}"`;
  const webmCmd = `ffmpeg -y -framerate ${fps} -i "${relFrames}/frame_%06d.png" -c:v libvpx-vp9 -b:v 0 -crf 22 -pix_fmt yuv420p "${targetName.replace(/\.(mp4|webm)$/i, ".webm")}"`;

  const ps1 = `# Eridu Offline Render Encode Script (PowerShell)
# Resolution: ${width}x${height} @ ${fps} fps
# Install ffmpeg on Windows: winget install Gyan.FFmpeg
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
  Write-Host "ffmpeg not found on PATH. Install it with: winget install Gyan.FFmpeg" -ForegroundColor Yellow
  exit 1
}
Write-Host "Encoding H.264 MP4 (${width}x${height}@${fps}fps)..." -ForegroundColor Cyan
${mp4Cmd}
# Optional HEVC master: ${hevcCmd}
# Optional WebM (VP9): ${webmCmd}
Write-Host "Done -> ${targetName}" -ForegroundColor Green
`;

  const sh = `#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "ffmpeg not found on PATH. Install on Windows with: winget install Gyan.FFmpeg" >&2
  exit 1
fi
${format === "webm" ? webmCmd : mp4Cmd}
# Optional HEVC master: ${hevcCmd}
echo "Done -> ${targetName}"
`;

  await fs.writeFile(path.join(outputDir, "encode.ps1"), ps1, "utf8");
  await fs.writeFile(path.join(outputDir, "encode.sh"), sh, "utf8");
  return {
    mp4Cmd,
    hevcCmd,
    webmCmd,
    hint: "Install ffmpeg (e.g. `winget install Gyan.FFmpeg`) and run encode.ps1 or encode.sh inside the output directory.",
  };
}

function spawnFfmpegPipe({ ffmpegPath, outputVideo, fps, format, inputCodec = "png", audioPath = null, audioOffset = 0 }) {
  const audioInputArgs = audioPath
    ? [
        ...(Number.isFinite(audioOffset) && audioOffset > 0 ? ["-ss", String(audioOffset)] : []),
        "-i", audioPath,
      ]
    : [];
  const audioEncodeArgs = audioPath
    ? format === "webm"
      ? ["-map", "0:v:0", "-map", "1:a:0", "-c:a", "libopus", "-b:a", "192k", "-shortest"]
      : ["-map", "0:v:0", "-map", "1:a:0", "-c:a", "aac", "-b:a", "320k", "-shortest"]
    : [];
  const args =
    format === "webm"
      ? [
          "-y",
          "-f", "image2pipe",
          "-vcodec", inputCodec,
          "-probesize", "100M",
          "-analyzeduration", "10M",
          "-framerate", String(fps),
          "-i", "-",
          ...audioInputArgs,
          "-c:v", "libvpx-vp9",
          "-b:v", "0",
          "-crf", "22",
          "-pix_fmt", "yuv420p",
          ...audioEncodeArgs,
          outputVideo,
        ]
      : [
          "-y",
          "-f", "image2pipe",
          "-vcodec", inputCodec,
          "-probesize", "100M",
          "-analyzeduration", "10M",
          "-framerate", String(fps),
          "-i", "-",
          ...audioInputArgs,
          "-vf", "scale=out_range=tv:out_color_matrix=bt709",
          "-c:v", "libx264",
          "-preset", "medium",
          "-crf", "14",
          "-pix_fmt", "yuv420p",
          "-colorspace", "bt709",
          "-color_primaries", "bt709",
          "-color_trc", "bt709",
          ...audioEncodeArgs,
          "-movflags", "+faststart",
          outputVideo,
        ];

  const proc = spawn(ffmpegPath, args, {
    stdio: ["pipe", "ignore", "pipe"],
    windowsHide: true,
  });

  let stderrBuf = "";
  proc.stderr.on("data", (d) => {
    stderrBuf += d.toString();
    if (stderrBuf.length > 8000) stderrBuf = stderrBuf.slice(-4000);
  });

  let aborted = false;
  const done = new Promise((resolve, reject) => {
    proc.on("error", (err) => {
      if (aborted) resolve();
      else reject(err);
    });
    proc.on("close", (code) => {
      if (aborted || code === 0) resolve();
      else reject(new Error(`ffmpeg exited with code ${code}:\n${stderrBuf}`));
    });
  });

  proc.stdin.on("error", () => {});

  const writeFrame = (pngBuf) =>
    new Promise((resolve, reject) => {
      if (!proc.stdin.write(pngBuf)) {
        const onDrain = () => {
          proc.stdin.removeListener("error", onErr);
          resolve();
        };
        const onErr = (err) => {
          proc.stdin.removeListener("drain", onDrain);
          reject(err);
        };
        proc.stdin.once("drain", onDrain);
        proc.stdin.once("error", onErr);
      } else {
        resolve();
      }
    });

  const close = async (abort = false) => {
    if (abort) {
      aborted = true;
      try { proc.stdin.destroy(); } catch {}
      try { proc.kill(); } catch {}
      await done.catch(() => {});
      return;
    }
    proc.stdin.end();
    await done;
  };

  return { proc, writeFrame, close };
}

async function compositeContactSheet(cdp, tiles, title) {
  const payload = JSON.stringify({ tiles, title });
  const dataUrl = await cdp.evaluate(`(async () => {
    const { tiles, title } = ${payload};
    const cols = tiles.length <= 2 ? tiles.length : (tiles.length <= 4 ? 2 : 3);
    const rows = Math.max(1, Math.ceil(tiles.length / cols));
    const tileW = 640;
    const tileH = 360;
    const pad = 16;
    const headerH = 56;
    const labelH = 34;

    const canvas = document.createElement("canvas");
    canvas.width = cols * tileW + (cols + 1) * pad;
    canvas.height = headerH + rows * (tileH + labelH) + (rows + 1) * pad;
    const ctx = canvas.getContext("2d");

    ctx.fillStyle = "#111318";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = "#f4efe6";
    ctx.font = "600 22px system-ui, -apple-system, Segoe UI, sans-serif";
    ctx.fillText(title + "  —  Contact Sheet (" + tiles.length + " shots)", pad, 36);

    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = pad + col * (tileW + pad);
      const y = headerH + pad + row * (tileH + labelH + pad);

      const img = new Image();
      await new Promise((res, rej) => {
        img.onload = res;
        img.onerror = rej;
        img.src = "data:image/png;base64," + t.base64;
      });
      ctx.drawImage(img, x, y, tileW, tileH);

      ctx.fillStyle = "#1c2028";
      ctx.fillRect(x, y + tileH, tileW, labelH);
      ctx.fillStyle = "#e7decb";
      ctx.font = "500 14px system-ui, -apple-system, Segoe UI, sans-serif";
      ctx.fillText("#" + (i + 1) + "  " + t.label + "  (t=" + t.tSec.toFixed(2) + "s)", x + 10, y + tileH + 22);
    }

    return canvas.toDataURL("image/png");
  })()`);
  const base64 = String(dataUrl).replace(/^data:image\/png;base64,/, "");
  return Buffer.from(base64, "base64");
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const prev = Array.from({ length: n + 1 }, (_, j) => j);
  const curr = new Array(n + 1).fill(0);
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j++) prev[j] = curr[j];
  }
  return prev[n];
}

function suggestClosest(token, allowed, maxDist = 2) {
  let best = null;
  let bestDist = maxDist + 1;
  const low = token.toLowerCase();
  for (const cand of allowed) {
    const d = levenshtein(low, cand.toLowerCase());
    if (d < bestDist) {
      bestDist = d;
      best = cand;
    }
  }
  return bestDist <= maxDist ? best : null;
}

function checkUnknownKeysCli(obj, allowed, scope, errors) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return;
  const set = new Set(allowed);
  for (const k of Object.keys(obj)) {
    if (!set.has(k)) {
      const sug = suggestClosest(k, allowed, 2);
      errors.push(
        sug
          ? `${scope}.${k}: unknown key (did you mean '${sug}'?)`
          : `${scope}.${k}: unknown key (allowed: ${allowed.join(", ")})`
      );
    }
  }
}

function validateStoryboardCli(sb) {
  const errors = [];
  if (!sb || typeof sb !== "object" || Array.isArray(sb)) {
    return ["Storyboard root must be a JSON object."];
  }
  const ROOT_KEYS = ["version", "title", "subtitle", "runId", "fps", "width", "height", "renderTier", "theme", "atmosphere", "hideHud", "watermark", "audio", "shots", "titleCards"];
  const SHOT_KEYS = ["id", "kind", "durationSec", "label", "day", "camera", "view", "layers", "customFilter", "curtain", "atmosphere", "theme", "cinematicLens", "ceremony", "hideHud", "stageFlows", "stageFocusSeat", "policyPlateSeat", "policyCircuitId"];
  const CAM_KEYS = ["kind", "target", "distance", "yawDeg", "pitchDeg", "fovDeg", "pos", "fromPos", "toPos", "fromTarget", "toTarget", "preset", "seat", "orbitDegPerSec", "ease"];
  const CURTAIN_KEYS = ["enabled", "x", "leftView", "rightView", "ease", "hairline"];
  const CF_KEYS = ["enabled", "version", "preset", "presetId", "selectedSeats", "highlightSeats", "dimBackground", "dimOthers", "signalChannels", "tradeGoods", "policyMetric", "onlyAwake", "minWealth", "showTraffic", "layers", "thresholds"];
  const CF_LAYER_KEYS = ["cityBuildings", "scoreColumns", "citadelSpire", "logarithmicScale", "policyHeat", "policyIntensityMin", "tradeCorridors", "tradePathMode", "tradeGood", "signals", "signalChannels", "awakeState", "streetLife"];
  const SIG_KEYS = ["direct", "order", "market", "trader", "self"];
  const STREET_KEYS = ["pawns", "walkers", "carts"];
  const THRESH_KEYS = ["minWealth", "minAutomationPct"];
  const SHOT_LAYER_KEYS = ["city", "policies", "signals", "trade", "scores", "labels", "pawns", "speechBubbles"];
  const CARD_KEYS = ["id", "startSec", "endSec", "heading", "subheading", "kicker", "position", "style", "fadeSec"];
  const VALID_PRESETS = ["trade_wealth", "signal_nerves", "policy_engine", "agent_spotlight"];

  checkUnknownKeysCli(sb, ROOT_KEYS, "storyboard", errors);
  if (sb.version !== 1) errors.push("storyboard.version must equal 1.");
  if (typeof sb.title !== "string" || !sb.title.trim()) errors.push("storyboard.title must be a non-empty string.");
  if (!Array.isArray(sb.shots) || sb.shots.length === 0) {
    errors.push("storyboard.shots must be a non-empty array.");
  } else {
    sb.shots.forEach((shot, i) => {
      const p = `shots[${i}]`;
      checkUnknownKeysCli(shot, SHOT_KEYS, p, errors);
      if (shot?.day && typeof shot.day === "object") checkUnknownKeysCli(shot.day, ["from", "to", "ease"], `${p}.day`, errors);
      if (shot?.camera) checkUnknownKeysCli(shot.camera, CAM_KEYS, `${p}.camera`, errors);
      if (shot?.layers) checkUnknownKeysCli(shot.layers, SHOT_LAYER_KEYS, `${p}.layers`, errors);
      if (shot?.curtain) checkUnknownKeysCli(shot.curtain, CURTAIN_KEYS, `${p}.curtain`, errors);
      if (shot?.customFilter) {
        const cf = shot.customFilter;
        checkUnknownKeysCli(cf, CF_KEYS, `${p}.customFilter`, errors);
        for (const field of ["preset", "presetId"]) {
          if (cf[field] !== undefined && cf[field] !== null) {
            if (typeof cf[field] !== "string" || !VALID_PRESETS.includes(cf[field])) {
              const sug = typeof cf[field] === "string" ? suggestClosest(cf[field], VALID_PRESETS, 2) : null;
              errors.push(
                sug
                  ? `${p}.customFilter.${field} '${cf[field]}' is not recognized (did you mean '${sug}'?)`
                  : `${p}.customFilter.${field} '${cf[field]}' is not recognized (valid: ${VALID_PRESETS.join("|")})`
              );
            }
          }
        }
        if (cf.layers) {
          checkUnknownKeysCli(cf.layers, CF_LAYER_KEYS, `${p}.customFilter.layers`, errors);
          if (cf.layers.signalChannels) checkUnknownKeysCli(cf.layers.signalChannels, SIG_KEYS, `${p}.customFilter.layers.signalChannels`, errors);
          if (cf.layers.streetLife) checkUnknownKeysCli(cf.layers.streetLife, STREET_KEYS, `${p}.customFilter.layers.streetLife`, errors);
        }
        if (cf.thresholds) checkUnknownKeysCli(cf.thresholds, THRESH_KEYS, `${p}.customFilter.thresholds`, errors);
      }
    });
  }
  if (Array.isArray(sb.titleCards)) {
    sb.titleCards.forEach((c, i) => checkUnknownKeysCli(c, CARD_KEYS, `titleCards[${i}]`, errors));
  }
  return errors;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    process.exit(0);
  }
  if (opts.doctor) {
    await runDoctor(opts);
    return;
  }

  const preset = PRESETS[opts.preset];
  if (!preset) {
    throw new Error(`Invalid --preset "${opts.preset}". Valid: ${Object.keys(PRESETS).join(", ")}`);
  }
  if (!VALID_FORMATS.has(opts.format)) {
    throw new Error(`Invalid --format "${opts.format}". Valid: ${Array.from(VALID_FORMATS).join(", ")}`);
  }

  const width = Number.isFinite(opts.width) && opts.width > 0 ? Math.round(opts.width) : preset.width;
  const height = Number.isFinite(opts.height) && opts.height > 0 ? Math.round(opts.height) : preset.height;
  const fps = Number.isFinite(opts.fps) && opts.fps > 0 ? opts.fps : preset.fps;
  const tier = opts.tier || preset.tier;
  if (!VALID_TIERS.has(tier)) {
    throw new Error(`Invalid --tier "${tier}". Valid: ${Array.from(VALID_TIERS).join(", ")}`);
  }

  // D8: 4K uses CSS 1920x1080 @ deviceScaleFactor: 2 -> crisp 3840x2160 output
  const dpr = width >= 3840 && height >= 2160 ? 2 : 1;
  const cssWidth = Math.round(width / dpr);
  const cssHeight = Math.round(height / dpr);

  if (opts.software && (width > 1280 || height > 720)) {
    console.warn(`[warn] --software (SwiftShader) at ${width}x${height} will be very slow. Consider --preset 720p or hardware ANGLE D3D11.`);
  }

  const { storyboard, source: storyboardSource } = await loadOrBuildStoryboard(opts);
  if (storyboard) {
    const schemaErrors = validateStoryboardCli(storyboard);
    if (schemaErrors.length > 0) {
      console.error("\n[render-video] Storyboard validation FAILED:");
      for (const e of schemaErrors) console.error(`  - ${e}`);
      console.error("");
      process.exit(1);
    }
  }
  const runId = opts.run || storyboard?.runId || null;
  const totalDurationSec = storyboard ? computeStoryboardDuration(storyboard) : 30;
  const startSec = Math.max(0, Number.isFinite(opts.startSec) ? opts.startSec : 0);
  const sliceDuration = Number.isFinite(opts.duration) && opts.duration > 0
    ? Math.min(opts.duration, Math.max(0.1, totalDurationSec - startSec))
    : Math.max(0.1, totalDurationSec - startSec);
  let frameCount = opts.contactSheet
    ? (storyboard?.shots?.length || 1)
    : Math.max(1, Math.round(sliceDuration * fps));
  if (!opts.contactSheet && Number.isFinite(opts.maxFrames) && opts.maxFrames > 0) {
    frameCount = Math.min(frameCount, Math.round(opts.maxFrames));
  }

  const { outputDir, framesDir, outputVideo, contactSheetPath } = resolveOutputPaths(opts, storyboard);
  const ffmpeg = await detectFfmpeg(opts.ffmpeg);
  const browserPath = await findBrowser();

  const plan = {
    mode: opts.contactSheet ? "contact-sheet" : "video",
    storyboardSource,
    storyboardTitle: storyboard?.title || "(runtime auto storyboard)",
    runId,
    preset: opts.preset,
    outputResolution: `${width}x${height}`,
    cssViewport: `${cssWidth}x${cssHeight}`,
    deviceScaleFactor: dpr,
    width,
    height,
    fps,
    tier,
    format: opts.format,
    startSec,
    sliceDurationSec: Number(sliceDuration.toFixed(3)),
    frameCount,
    outputDir,
    framesDir: opts.keepFrames || !ffmpeg.found || opts.format === "png-sequence" ? framesDir : "(streamed directly to ffmpeg)",
    outputVideo: opts.contactSheet ? null : outputVideo,
    contactSheet: opts.contactSheet ? contactSheetPath : null,
    keepFrames: opts.keepFrames,
    software: opts.software,
    browserFound: Boolean(browserPath),
    browserPath,
    ffmpegFound: ffmpeg.found,
    ffmpegPath: ffmpeg.path,
    ffmpegSource: ffmpeg.source,
    url: opts.url || "(auto vite preview against viewer/dist)",
  };

  if (opts.dryRun) {
    console.log("\n=== Eridu Cinema Renderer — Dry Run Plan ===");
    console.log(JSON.stringify(plan, null, 2));
    if (!ffmpeg.found && !opts.contactSheet) {
      console.log("\n[note] ffmpeg not detected. Real renders will save lossless PNG frames + encode.ps1 + encode.sh.");
      console.log("       To install ffmpeg on Windows: winget install Gyan.FFmpeg");
    }
    console.log("");
    process.exit(0);
  }

  if (!browserPath) {
    throw new Error(
      `No Chromium/Edge binary found. Checked ERIDU_BROWSER and standard paths:\n  ${BROWSER_CANDIDATES.join("\n  ")}`
    );
  }

  await fs.mkdir(outputDir, { recursive: true });
  const writeDiskFrames = !opts.contactSheet && (opts.keepFrames || !ffmpeg.found || opts.format === "png-sequence");
  if (writeDiskFrames) await fs.mkdir(framesDir, { recursive: true });

  const usePipe = !opts.contactSheet && ffmpeg.found && opts.format !== "png-sequence" && Boolean(outputVideo);
  let ffmpegPipe = null;
  let renderFailed = false;

  const startedAt = Date.now();
  let previewServer = null;
  let browser = null;
  let cdp = null;

  try {
    let baseUrl = opts.url;
    if (!baseUrl) {
      previewServer = await startVitePreview();
      baseUrl = previewServer.baseUrl;
    }

    const navUrl = new URL(baseUrl);
    navUrl.searchParams.set("prototype", "1");
    navUrl.searchParams.set("cinema", "1");
    if (runId) {
      const cleanSlug = runId.replace(/^cities\//i, "").split("/")[0];
      const isPublicCity = await pathExists(path.join(VIEWER_ROOT, "public", "cities", cleanSlug));
      if (isPublicCity || /^cities\//i.test(runId)) {
        navUrl.searchParams.set("city", cleanSlug);
      } else {
        const normalizedRun =
          /^(?:runs\/|synthetic:|fixture)/i.test(runId)
            ? runId
            : runId.includes("/")
              ? `runs/${runId.replace(/^\/+/, "")}${/\/(?:export|live)$/i.test(runId) ? "" : "/export"}`
              : runId;
        navUrl.searchParams.set("run", normalizedRun);
      }
    }
    const firstShotDay = storyboard?.shots?.[0]?.day;
    const initDay = typeof firstShotDay === "number"
      ? Math.round(firstShotDay)
      : (firstShotDay && typeof firstShotDay === "object" && Number.isFinite(firstShotDay.from)
          ? Math.round(firstShotDay.from)
          : null);
    if (initDay != null && initDay >= 1) {
      navUrl.searchParams.set("day", String(initDay));
    }

    console.log(`[render] Launching browser (${opts.software ? "SwiftShader" : "ANGLE D3D11"}) CSS ${cssWidth}x${cssHeight} @ dpr ${dpr} -> ${width}x${height}...`);
    browser = await launchBrowser({ browserPath, cssWidth, cssHeight, dpr, software: opts.software });

    cdp = new CDPClient(browser.pageWsUrl);
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Network.enable");
    const pageErrors = [];
    const netErrors = [];
    cdp.on("Runtime.consoleAPICalled", (evt) => {
      if (evt.type === "error") {
        const msg = (evt.args || []).map((a) => a.value ?? a.description ?? a.type).join(" ");
        pageErrors.push(`console.error: ${msg}`);
      }
    });
    cdp.on("Runtime.exceptionThrown", (evt) => {
      const msg = evt.exceptionDetails?.exception?.description || evt.exceptionDetails?.text || "exception";
      pageErrors.push(`exception: ${msg}`);
    });
    cdp.on("Network.responseReceived", (evt) => {
      if (evt.response && evt.response.status >= 400) {
        netErrors.push(`${evt.response.status} ${evt.response.url}`);
      }
    });
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: cssWidth,
      height: cssHeight,
      deviceScaleFactor: dpr,
      mobile: false,
    });

    console.log(`[render] Navigating to ${navUrl.toString()}`);
    await cdp.send("Page.navigate", { url: navUrl.toString() });

    // D3: Wait for atomic cinema bridge ready()
    const readyDeadline = Date.now() + 90000;
    let isReady = false;
    let lastReadyErr = null;
    while (Date.now() < readyDeadline) {
      try {
        const ok = await cdp.evaluate(
          `Boolean(window.__ERIDU_CINEMA__ && typeof window.__ERIDU_CINEMA__.isFrameReady === "function" && window.__ERIDU_CINEMA__.isFrameReady())`
        );
        if (ok) {
          isReady = true;
          break;
        }
      } catch (err) {
        lastReadyErr = err?.message || String(err);
      }
      await sleep(250);
    }
    if (!isReady) {
      const diag = await cdp.evaluate(`(() => {
        const p = window.__ERIDU_PROTO__;
        const c = window.__ERIDU_CINEMA__;
        return {
          href: location.href,
          hasProto: Boolean(p),
          hasCinema: Boolean(c),
          cinemaReady: c?.isFrameReady?.() ?? null,
          sceneReady: p?.isFrameReady?.() ?? null,
          frameDay: p?.getFrame?.()?.day ?? null,
          frameSource: p?.getFrame?.()?.sourceId ?? null,
          telemetry: p?.getTelemetry?.() ?? null,
          webglErr: window.__ERIDU_WEBGL_ERR__ ?? null,
          bodyText: (document.body?.innerText || "").slice(0, 260),
        };
      })()`).catch(() => null);
      throw new Error(
        `Timed out waiting for window.__ERIDU_CINEMA__.ready(). lastErr=${lastReadyErr} diag=${JSON.stringify(diag)} netErrors=${JSON.stringify(netErrors.slice(0, 8))} errors=${JSON.stringify(pageErrors.slice(0, 5))}`
      );
    }

    const loadOpts = JSON.stringify({ fps, tier });
    if (storyboard) {
      console.log(`[render] Loading storyboard: "${storyboard.title || "Untitled"}" (fps=${fps}, tier=${tier})`);
      await cdp.evaluate(
        `window.__ERIDU_CINEMA__.load(${JSON.stringify(storyboard)}, ${loadOpts})`
      );
    } else {
      console.log(`[render] Building auto storyboard via window.__ERIDU_CINEMA__.buildAutoStoryboard()`);
      await cdp.evaluate(
        `(() => { const sb = window.__ERIDU_CINEMA__.buildAutoStoryboard(); return window.__ERIDU_CINEMA__.load(sb, ${loadOpts}); })()`
      );
    }

    if (opts.contactSheet) {
      const midpoints = computeShotMidpoints(storyboard);
      const tiles = [];
      console.log(`[contact] Capturing ${midpoints.length} shot midpoint frames...`);
      for (const mp of midpoints) {
        const res = await cdp.evaluate(`(async () => {
          const r = await window.__ERIDU_CINEMA__.renderFrameAt(${mp.tSec});
          const st = window.__ERIDU_PROTO__?.getState?.();
          return { ...r, _view: st?.view, _split: st?.splitCompare, _ratio: st?.splitRatio, _day: st?.day };
        })()`);
        if (!res || !res.ready) {
          throw new Error(`renderFrameAt(${mp.tSec}) did not report ready=true for shot "${mp.id}"`);
        }
        const shot = await cdp.send("Page.captureScreenshot", {
          format: width >= 3840 || height >= 2160 ? "jpeg" : "png",
          ...(width >= 3840 || height >= 2160 ? { quality: 90 } : {}),
          fromSurface: true,
          captureBeyondViewport: false,
        });
        tiles.push({ label: mp.label, tSec: mp.tSec, base64: shot.data });
        console.log(`[contact] Shot ${mp.index + 1}/${midpoints.length}: "${mp.label}" @ t=${mp.tSec.toFixed(2)}s (view=${res._view} split=${res._split} ratio=${res._ratio} day=${res._day})`);
      }
      const gridPng = await compositeContactSheet(cdp, tiles, storyboard?.title || runId || "Eridu");
      await fs.writeFile(contactSheetPath, gridPng);
      console.log(`[contact] Wrote contact sheet -> ${contactSheetPath}`);
    } else {
      let resolvedAudioPath = null;
      if (opts.audio) {
        if (opts.audio === "procedural") {
          const exactDur = frameCount / fps;
          console.log(`[render] Rendering deterministic procedural dawn-synth audio (${exactDur.toFixed(2)}s @ 48kHz)...`);
          const totalLen = await cdp.evaluate(
            `(async () => { window.__ERIDU_WAV_B64__ = String(await window.__ERIDU_CINEMA__.renderProceduralAudioWav(${exactDur}, { flashSec: 0.58, bpm: 86 })); return window.__ERIDU_WAV_B64__.length; })()`
          );
          const chunks = [];
          const chunkSize = 512000;
          for (let off = 0; off < totalLen; off += chunkSize) {
            chunks.push(await cdp.evaluate(`window.__ERIDU_WAV_B64__.slice(${off}, ${off + chunkSize})`));
          }
          await cdp.evaluate(`delete window.__ERIDU_WAV_B64__`);
          const wavB64 = chunks.join("");
          resolvedAudioPath = path.join(outputDir, "procedural_audio.wav");
          await fs.writeFile(resolvedAudioPath, Buffer.from(wavB64, "base64"));
          console.log(`[render] Wrote procedural WAV -> ${resolvedAudioPath}`);
        } else {
          resolvedAudioPath = path.resolve(process.cwd(), opts.audio);
          if (!(await pathExists(resolvedAudioPath))) {
            throw new Error(`--audio file not found: ${resolvedAudioPath}`);
          }
        }
      }
      // At 4K (3840x2160), a single lossless PNG base64 CDP frame (~20-30 MB) can exceed Node's WebSocket frame limit;
      // use quality-98 JPEG (~1.5 MB/frame, visually lossless before yuv420p H.264 encode, 5x faster!) when piping 4K video directly to ffmpeg.
      const useJpegStream = usePipe && !writeDiskFrames && (width >= 3840 || height >= 2160);
      const captureFormat = useJpegStream ? "jpeg" : "png";
      const pipeCodec = useJpegStream ? "mjpeg" : "png";
      console.log(`[render] Streaming ${frameCount} frames (${startSec}s + ${sliceDuration.toFixed(2)}s @ ${fps} fps, capture=${captureFormat}${resolvedAudioPath ? `, audio=${path.basename(resolvedAudioPath)}` : ""})...`);
      for (let i = 0; i < frameCount; i++) {
        const t = startSec + i / fps;
        const r = await cdp.evaluate(`window.__ERIDU_CINEMA__.renderFrameAt(${t})`);
        if (!r || !r.ready) {
          throw new Error(`Frame ${i + 1}: renderFrameAt(${t.toFixed(4)}) returned not ready`);
        }
        const shot = await cdp.send("Page.captureScreenshot", {
          format: captureFormat,
          ...(captureFormat === "jpeg" ? { quality: 90 } : {}),
          fromSurface: true,
          captureBeyondViewport: false,
        });
        const frameBuf = Buffer.from(shot.data, "base64");
        if (i === 0 && usePipe && !ffmpegPipe) {
          ffmpegPipe = spawnFfmpegPipe({
            ffmpegPath: ffmpeg.path,
            outputVideo,
            fps,
            format: opts.format,
            inputCodec: pipeCodec,
            audioPath: resolvedAudioPath,
            audioOffset: opts.audio === "procedural" ? 0 : opts.audioOffset,
          });
        }
        if (writeDiskFrames) {
          const frameName = `frame_${String(i + 1).padStart(6, "0")}.png`;
          await fs.writeFile(path.join(framesDir, frameName), frameBuf);
        }
        if (ffmpegPipe) {
          await ffmpegPipe.writeFrame(frameBuf);
        }
        if ((i + 1) % Math.max(1, Math.round(fps)) === 0 || i === frameCount - 1) {
          const pct = (((i + 1) / frameCount) * 100).toFixed(1);
          console.log(`[render] Frame ${i + 1}/${frameCount} (${pct}%) t=${t.toFixed(2)}s`);
        }
      }
    }
  } catch (err) {
    renderFailed = true;
    throw err;
  } finally {
    if (ffmpegPipe) await ffmpegPipe.close(renderFailed);
    if (cdp) cdp.close();
    if (browser) await browser.cleanup();
    if (previewServer) previewServer.cleanup();
  }

  let encodeScripts = null;
  if (!opts.contactSheet && (writeDiskFrames || !ffmpeg.found)) {
    encodeScripts = await writeEncodeScripts({
      outputDir,
      framesDir,
      outputVideo,
      fps,
      width,
      height,
      format: opts.format,
    });
    if (!ffmpeg.found && opts.format !== "png-sequence") {
      console.log(`[render] ffmpeg not found — saved lossless PNG sequence in ${framesDir}`);
      console.log(`[render] Wrote encode.ps1 + encode.sh in ${outputDir}`);
      console.log(`[render] Install ffmpeg on Windows: winget install Gyan.FFmpeg`);
    }
  }

  const elapsedMs = Date.now() - startedAt;
  const manifest = {
    version: 1,
    mode: opts.contactSheet ? "contact-sheet" : "video",
    width,
    height,
    cssWidth,
    cssHeight,
    deviceScaleFactor: dpr,
    fps,
    frameCount,
    tier,
    format: opts.format,
    storyboardTitle: storyboard?.title || "auto",
    storyboardSource,
    runId,
    startSec,
    sliceDurationSec: Number(sliceDuration.toFixed(3)),
    elapsedMs,
    avgMsPerFrame: Number((elapsedMs / Math.max(1, frameCount)).toFixed(1)),
    ffmpegFound: ffmpeg.found,
    ffmpegPath: ffmpeg.path,
    encoded: Boolean(ffmpegPipe),
    outputVideo: ffmpegPipe ? outputVideo : null,
    contactSheet: opts.contactSheet ? contactSheetPath : null,
    framesDir: writeDiskFrames ? framesDir : null,
    encodeHint: ffmpegPipe || opts.contactSheet ? null : encodeScripts?.hint || null,
    createdAt: new Date().toISOString(),
  };

  const manifestPath = path.join(outputDir, "render_manifest.json");
  await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  console.log(`[render] Done in ${(elapsedMs / 1000).toFixed(1)}s. Manifest: ${manifestPath}`);
}

main().catch((err) => {
  console.error(`[render-video] ERROR: ${err.message}`);
  process.exit(1);
});
