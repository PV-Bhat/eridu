#!/usr/bin/env node
/**
 * Project Eridu — Automated Performance & Two-Tier Render Benchmark (`perf-bench.mjs`)
 *
 * Zero external npm dependencies (uses Node 24 native WebSocket + fetch + CDP over Edge/Chrome).
 * Measures and reports Before vs After metrics for Sprint 2:
 *   1. Production bundle audit (`dist/assets/` raw & gzip KB, initial entry JS/CSS vs lazy chunks)
 *   2. Cold boot latency (ms from navigation to first rendered WebGL frame + init phase breakdown)
 *   3. Interactive day-scrub p50 / p95 / max latency (ms)
 *   4. Interactive camera-orbit FPS, p50/p95 frame time, draw calls & triangles
 *   5. Full 0%..100% Curtain Split single-pass fast-path verification
 *   6. Offline `cinema_4k` tier & deterministic `stepCinemaFrame(dt)` verification
 *
 * Usage:
 *   node scripts/perf-bench.mjs [--url http://127.0.0.1:4173/?prototype=1] [--run <name>]
 *                               [--out perf-report.json] [--compare baseline.json]
 *                               [--skip-browser] [--software] [--width 1440] [--height 900]
 */

import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VIEWER_ROOT = path.resolve(HERE, "..");
const DIST_DIR = path.join(VIEWER_ROOT, "dist");

const REQUIRED_COLD_DAWN_MARKS = [
  "eridu:shellPaint",
  "eridu:firstDrawEnd",
  "eridu:firstFramePresented", // accepts eridu:dayPresented as alias
  "eridu:interactiveReady",
];

const S3_GATE_THRESHOLDS = {
  morphP99MaxMs: 25,
  maxNewOverlayDraws: 13,
  maxProgramDelta: 0,
  maxMorphPreactCommits: 0,
  maxPrototypeJsKb: 420,
  maxPrototypeCssKb: 220,
};
/** Verified Pre-Sprint-2 baseline (`viewer/dist/assets/`, binary KiB = bytes/1024). */
const PRE_SPRINT2_BASELINE = {
  mainJsKb: 1365.55,
  mainJsGzipKb: 419.97,
  mainCssKb: 513.10,
  mainCssGzipKb: 86.78,
  engine3dKb: 695.01,
  classicAssetsKb: 676.24,
  vendorThreeKb: 662.67,
  vendorUiKb: 63.03,
};

const BROWSER_CANDIDATES = [
  process.env.ERIDU_BROWSER,
  process.env.BROWSER_PATH,
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter(Boolean);

function parseArgs(argv) {
  const opts = {
    url: null,
    run: null,
    day: null,
    out: null,
    compare: null,
    skipBrowser: false,
    software: false,
    width: 1440,
    height: 900,
    scrubDays: 10,
    orbitFrames: 36,
    bootRuns: 1,
    strictMarks: true,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--url" && argv[i + 1]) opts.url = argv[++i];
    else if (a === "--run" && argv[i + 1]) opts.run = argv[++i];
    else if (a === "--day" && argv[i + 1]) opts.day = Number(argv[++i]);
    else if (a === "--out" && argv[i + 1]) opts.out = argv[++i];
    else if (a === "--compare" && argv[i + 1]) opts.compare = argv[++i];
    else if (a === "--skip-browser") opts.skipBrowser = true;
    else if (a === "--software") opts.software = true;
    else if (a === "--width" && argv[i + 1]) opts.width = Number(argv[++i]);
    else if (a === "--height" && argv[i + 1]) opts.height = Number(argv[++i]);
    else if (a === "--scrub-days" && argv[i + 1]) opts.scrubDays = Number(argv[++i]);
    else if (a === "--orbit-frames" && argv[i + 1]) opts.orbitFrames = Number(argv[++i]);
    else if ((a === "--boot-runs" || a === "--runs") && argv[i + 1]) opts.bootRuns = Math.max(1, Number(argv[++i]));
    else if (a === "--allow-missing-marks") opts.strictMarks = false;
    else if (a === "--help" || a === "-h") {
      console.log(`Usage: node scripts/perf-bench.mjs [options]
  --url <url>           Use existing running viewer URL (default: auto-starts vite preview)
  --run <name>          Run ID query parameter (optional)
  --day <N>             Initial day query parameter (optional)
  --out <file.json>     Save full JSON benchmark report
  --compare <base.json> Compare against a prior perf-bench JSON report
  --skip-browser        Only audit dist/ bundle sizes (no Chromium/Edge launch)
  --software            Force ANGLE SwiftShader software WebGL
  --width <px>          Viewport width (default 1440)
  --height <px>         Viewport height (default 900)
  --scrub-days <N>      Number of day-scrub steps to time (default 10)
  --orbit-frames <N>    Number of camera-orbit frames to time (default 36)`);
      process.exit(0);
    }
  }
  return opts;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return Number(sorted[idx].toFixed(2));
}

function statsOf(values) {
  if (!values.length) return { count: 0, avgMs: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0, maxMs: 0 };
  const s = [...values].sort((a, b) => a - b);
  const sum = s.reduce((a, b) => a + b, 0);
  return {
    count: s.length,
    avgMs: Number((sum / s.length).toFixed(2)),
    p50Ms: percentile(s, 0.5),
    p95Ms: percentile(s, 0.95),
    p99Ms: percentile(s, 0.99),
    maxMs: Number(s[s.length - 1].toFixed(2)),
  };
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

async function findBrowser() {
  for (const candidate of BROWSER_CANDIDATES) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch {
      // continue
    }
  }
  throw new Error(`No Edge/Chromium binary found. Checked: ${BROWSER_CANDIDATES.join(", ")}`);
}

async function auditBundle(distDir) {
  const assetsDir = path.join(distDir, "assets");
  let files;
  try {
    files = await fs.readdir(assetsDir);
  } catch {
    return { error: `Missing ${assetsDir} — run 'npm run build' first` };
  }

  let indexHtml = "";
  try {
    indexHtml = await fs.readFile(path.join(distDir, "index.html"), "utf8");
  } catch {
    // ignore
  }

  const entryRefs = new Set();
  for (const m of indexHtml.matchAll(/(?:src|href)=["'][^"']*assets\/([^"'?#]+)["']/g)) {
    entryRefs.add(m[1]);
  }

  const jsChunks = [];
  const cssChunks = [];
  for (const name of files) {
    if (!name.endsWith(".js") && !name.endsWith(".css")) continue;
    const buf = await fs.readFile(path.join(assetsDir, name));
    const gz = gzipSync(buf, { level: 9 });
    const entry = {
      name,
      kb: Number((buf.length / 1024).toFixed(2)),
      gzipKb: Number((gz.length / 1024).toFixed(2)),
      inIndexHtml: entryRefs.has(name),
      isWorker: name.includes(".worker-"),
    };
    if (name.endsWith(".js")) jsChunks.push(entry);
    else cssChunks.push(entry);
  }
  jsChunks.sort((a, b) => b.kb - a.kb);
  cssChunks.sort((a, b) => b.kb - a.kb);

  const findPrefix = (arr, prefix) => arr.find((c) => c.name.startsWith(prefix)) ?? null;
  const mainJs = findPrefix(jsChunks, "main-");
  const mainCss = findPrefix(cssChunks, "main-");
  const protoJs = findPrefix(jsChunks, "prototype-");
  const protoCss = findPrefix(cssChunks, "prototype-");
  const totalJsKb = Number(jsChunks.filter((c) => !c.isWorker).reduce((s, c) => s + c.kb, 0).toFixed(2));
  const totalCssKb = Number(cssChunks.reduce((s, c) => s + c.kb, 0).toFixed(2));
  const initialJsKb = Number(jsChunks.filter((c) => c.inIndexHtml).reduce((s, c) => s + c.kb, 0).toFixed(2));
  const initialJsGzipKb = Number(jsChunks.filter((c) => c.inIndexHtml).reduce((s, c) => s + c.gzipKb, 0).toFixed(2));
  const initialCssKb = Number(cssChunks.filter((c) => c.inIndexHtml).reduce((s, c) => s + c.kb, 0).toFixed(2));
  const LAZY_CHUNK_PREFIXES = [
    "modal-",
    "vendor-charts-",
    "findings-modal-",
    "civilization-hub-",
    "blueprint-studio-",
    "blueprint-compiler-",
    "run-studio-",
    "city-study-",
    "wake-trace-",
    "display-settings-",
    "story-walkthrough-",
    "studio-card-",
    "app-",
  ];
  const isLazyChunk = (name) => LAZY_CHUNK_PREFIXES.some((p) => name.startsWith(p));
  const lazyJsChunks = jsChunks.filter((c) => !c.inIndexHtml && !c.isWorker && isLazyChunk(c.name));

  return {
    mainJsKb: mainJs?.kb ?? 0,
    mainJsGzipKb: mainJs?.gzipKb ?? 0,
    mainJsDeltaVsBaselineKb: Number(((mainJs?.kb ?? 0) - PRE_SPRINT2_BASELINE.mainJsKb).toFixed(2)),
    mainCssKb: mainCss?.kb ?? 0,
    mainCssGzipKb: mainCss?.gzipKb ?? 0,
    prototypeJsKb: protoJs?.kb ?? null,
    prototypeJsGzipKb: protoJs?.gzipKb ?? null,
    prototypeCssKb: protoCss?.kb ?? null,
    prototypeCssGzipKb: protoCss?.gzipKb ?? null,
    prototypeBundleOk:
      (protoJs ? protoJs.kb <= S3_GATE_THRESHOLDS.maxPrototypeJsKb : true) &&
      (protoCss ? protoCss.kb <= S3_GATE_THRESHOLDS.maxPrototypeCssKb : true),
    initialHtmlJsKb: initialJsKb,
    initialHtmlJsGzipKb: initialJsGzipKb,
    initialHtmlCssKb: initialCssKb,
    totalNonWorkerJsKb: totalJsKb,
    totalCssKb,
    lazyModalChunkCount: lazyJsChunks.length,
    lazyModalTotalKb: Number(lazyJsChunks.reduce((s, c) => s + c.kb, 0).toFixed(2)),
    jsChunks: jsChunks.filter((c) => !c.isWorker),
    workerChunks: jsChunks.filter((c) => c.isWorker),
    cssChunks,
  };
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
          if (msg.error) entry.reject(new Error(`CDP ${entry.method}: ${msg.error.message}`));
          else entry.resolve(msg.result);
        }
      } else if (msg.method) {
        const list = this.listeners.get(msg.method);
        if (list) for (const fn of list) fn(msg.params);
      }
    });

    this.ws.addEventListener("close", () => {
      for (const [, entry] of this.pending) entry.reject(new Error("CDP connection closed"));
      this.pending.clear();
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }

  send(method, params = {}, timeoutMs = 45000) {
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

  async evaluate(expression, awaitPromise = true, timeoutMs = 45000) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise,
    }, timeoutMs);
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
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.close();
  }
}

async function startPreviewServer() {
  const port = await getFreePort();
  const viteBin = path.join(VIEWER_ROOT, "node_modules", "vite", "bin", "vite.js");
  const proc = spawn(
    process.execPath,
    [viteBin, "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
    {
      cwd: VIEWER_ROOT,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    },
  );
  let stderrBuf = "";
  proc.stderr.on("data", (d) => {
    stderrBuf += d.toString();
    if (stderrBuf.length > 4000) stderrBuf = stderrBuf.slice(-2000);
  });
  const baseUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 20000;
  let ready = false;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error(`vite preview exited early (${proc.exitCode}):\n${stderrBuf}`);
    }
    try {
      const r = await fetch(baseUrl);
      if (r.ok) {
        ready = true;
        break;
      }
    } catch {
      // booting
    }
    await sleep(150);
  }
  if (!ready) {
    proc.kill();
    throw new Error(`Timed out waiting for vite preview on ${baseUrl}:\n${stderrBuf}`);
  }
  return {
    baseUrl,
    cleanup: async () => {
      try {
        proc.kill();
      } catch {
        // ignore
      }
      await sleep(200);
    },
  };
}

async function launchBrowser({ browserPath, width, height, software }) {
  const port = await getFreePort();
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), "eridu-perf-"));
  const glFlags = software
    ? ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--enable-webgl"]
    : ["--use-gl=angle", "--use-angle=d3d11", "--enable-webgl", "--ignore-gpu-blocklist"];
  const args = [
    "--headless=new",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    `--window-size=${width},${height}`,
    "--force-device-scale-factor=1",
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
  const proc = spawn(browserPath, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  let stderrBuf = "";
  proc.stderr.on("data", (d) => {
    stderrBuf += d.toString();
    if (stderrBuf.length > 6000) stderrBuf = stderrBuf.slice(-3000);
  });

  const deadline = Date.now() + 15000;
  let pageWsUrl = null;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) throw new Error(`Browser exited (${proc.exitCode}):\n${stderrBuf}`);
    try {
      const resp = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (resp.ok) {
        const targets = await resp.json();
        const page = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
        if (page) {
          pageWsUrl = page.webSocketDebuggerUrl;
          break;
        }
      }
    } catch {
      // waiting
    }
    await sleep(150);
  }
  if (!pageWsUrl) {
    proc.kill();
    throw new Error(`Timed out waiting for CDP target on port ${port}.\n${stderrBuf}`);
  }

  return {
    pageWsUrl,
    cleanup: async () => {
      try {
        proc.kill();
      } catch {
        // ignore
      }
      await sleep(300);
      await fs.rm(userDataDir, { recursive: true, force: true }).catch(() => {});
    },
  };
}

async function runBrowserBenchmark(opts) {
  let server = null;
  let browser = null;
  let cdp = null;
  const errors = [];
  try {
    let targetUrl = opts.url;
    if (!targetUrl) {
      console.error("[perf-bench] Starting vite preview server...");
      server = await startPreviewServer();
      const u = new URL(server.baseUrl);
      u.searchParams.set("prototype", "1");
      u.searchParams.set("play", "0");
      if (opts.run) u.searchParams.set("run", opts.run);
      if (opts.day !== null && Number.isFinite(opts.day)) u.searchParams.set("day", String(opts.day));
      targetUrl = u.toString();
      console.error(`[perf-bench] Preview ready at ${targetUrl}`);
    }

    const browserPath = await findBrowser();
    console.error(`[perf-bench] Launching ${browserPath}...`);
    browser = await launchBrowser({
      browserPath,
      width: opts.width,
      height: opts.height,
      software: opts.software,
    });
    cdp = new CDPClient(browser.pageWsUrl);
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Network.enable");
    await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: opts.width,
      height: opts.height,
      deviceScaleFactor: 1,
      mobile: false,
    });

    cdp.on("Runtime.exceptionThrown", (p) => {
      const msg = p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || "Runtime exception";
      errors.push(msg);
      console.error(`[perf-bench][PAGE-ERROR] ${msg}`);
    });
    cdp.on("Runtime.consoleAPICalled", (p) => {
      if (p.type === "error") {
        const text = (p.args || []).map((a) => a.description || a.value || "").join(" ");
        console.error(`[perf-bench][CONSOLE-ERROR] ${text}`);
      }
    });

    // 1. Cold Boot measurement (supports --boot-runs N for Gate G-P5 median of 5 / 20!)
    const bootColdMsSamples = [];
    const bootShellSamples = [];
    const bootFirstDrawSamples = [];
    const bootFirstFrameSamples = [];
    const bootInteractiveSamples = [];
    let coldBootMs = null;
    for (let runIdx = 0; runIdx < opts.bootRuns; runIdx++) {
      if (runIdx > 0) {
        // Explicitly release WebGL contexts before navigating away so consecutive cold boots never exhaust GPU contexts
        await cdp.evaluate(`(() => {
          try {
            for (const c of document.querySelectorAll("canvas")) {
              const gl = c.getContext("webgl2") || c.getContext("webgl");
              gl?.getExtension("WEBGL_lose_context")?.loseContext();
            }
          } catch {}
          return true;
        })()`, false, 5000).catch(() => {});
        await cdp.send("Page.navigate", { url: "about:blank" });
        await sleep(500);
      }
      console.error(`[perf-bench] Measuring cold boot run ${runIdx + 1}/${opts.bootRuns} (cache disabled)...`);
      const navT0 = performance.now();
      await cdp.send("Page.navigate", { url: targetUrl });

      let sampleColdMs = null;
      let firstRenderWallMs = null;
      const bootDeadline = Date.now() + 90000;
      while (Date.now() < bootDeadline) {
        let ready = null;
        try {
          ready = await cdp.evaluate(`(() => {
            const api = window.__ERIDU_PROTO__;
            if (!api) return null;
            const f = api.getFrame?.();
            const dbg = api.getDebugSceneInfo?.();
            if (!f || !dbg || (dbg.renderCount || 0) < 1) return null;
            const marks = {};
            for (const m of performance.getEntriesByType("mark") || []) {
              if (String(m.name).startsWith("eridu:")) marks[m.name] = Number(m.startTime.toFixed(1));
            }
            return { renderCount: dbg.renderCount, marks };
          })()`, false, 10000);
        } catch (err) {
          // Transient execution-context swap during navigation; retry
          await sleep(80);
          continue;
        }
        if (ready) {
          if (firstRenderWallMs === null) firstRenderWallMs = Number((performance.now() - navT0).toFixed(1));
          const presentedMark =
            typeof ready.marks["eridu:firstFramePresented"] === "number"
              ? ready.marks["eridu:firstFramePresented"]
              : typeof ready.marks["eridu:dayPresented"] === "number"
                ? ready.marks["eridu:dayPresented"]
                : null;
          const hasAllBootMarks =
            typeof ready.marks["eridu:shellPaint"] === "number" &&
            typeof ready.marks["eridu:firstDrawEnd"] === "number" &&
            presentedMark !== null &&
            typeof ready.marks["eridu:interactiveReady"] === "number";
          if (hasAllBootMarks || performance.now() - navT0 - firstRenderWallMs > 3000) {
            sampleColdMs = Number((performance.now() - navT0).toFixed(1));
            bootColdMsSamples.push(sampleColdMs);
            if (typeof ready.marks["eridu:shellPaint"] === "number") bootShellSamples.push(ready.marks["eridu:shellPaint"]);
            if (typeof ready.marks["eridu:firstDrawEnd"] === "number") bootFirstDrawSamples.push(ready.marks["eridu:firstDrawEnd"]);
            if (presentedMark !== null) bootFirstFrameSamples.push(presentedMark);
            if (typeof ready.marks["eridu:interactiveReady"] === "number") bootInteractiveSamples.push(ready.marks["eridu:interactiveReady"]);
            break;
          }
        }
        await sleep(50);
      }
      if (sampleColdMs === null) {
        const diag = await cdp.evaluate(`(() => ({
          url: location.href,
          readyState: document.readyState,
          hasApi: Boolean(window.__ERIDU_PROTO__),
          hasFrame: Boolean(window.__ERIDU_PROTO__?.getFrame?.()),
          renderCount: window.__ERIDU_PROTO__?.getDebugSceneInfo?.()?.renderCount ?? null,
          marks: (performance.getEntriesByType("mark") || []).map(m => m.name),
          bodySnippet: (document.body?.innerText || "").slice(0, 240),
        }))()`, false, 5000).catch((e) => ({ diagErr: String(e) }));
        throw new Error(`Timed out waiting for first WebGL frame (run ${runIdx + 1}) | diag=${JSON.stringify(diag)} | errors=${JSON.stringify(errors)}`);
      }
      coldBootMs = sampleColdMs;
    }
    const sortedCold = [...bootColdMsSamples].sort((a, b) => a - b);
    coldBootMs = percentile(sortedCold, 0.5);
    const coldBootP95Ms = percentile(sortedCold, 0.95);
    const coldBootMinMs = sortedCold.length ? sortedCold[0] : null;
    const coldBootMaxMs = sortedCold.length ? sortedCold[sortedCold.length - 1] : null;

    // Wait briefly for initial settle, then run structured micro-benchmarks in separate CDP phases
    console.error(`[perf-bench] Cold boot done in ${coldBootMs}ms! Collecting boot & init metrics...`);
    await sleep(400);

    const bootInfo = await cdp.evaluate(`(() => {
      const api = window.__ERIDU_PROTO__;
      const frame = api.getFrame();
      const initDbg = api.getDebugSceneInfo();
      const initPerf = api.getPerfMetrics ? api.getPerfMetrics() : null;
      const resEntries = performance.getEntriesByType("resource") || [];
      let bootPathJsBytes = 0;
      let bootPathCssBytes = 0;
      const bootJsFiles = [];
      for (const r of resEntries) {
        const name = String(r.name || "");
        const size = Number(r.decodedBodySize || r.transferSize || 0);
        if (/\\.js(?:\\?|$)/i.test(name)) {
          bootPathJsBytes += size;
          bootJsFiles.push({ file: name.split("/").pop(), kb: Number((size / 1024).toFixed(1)) });
        } else if (/\\.css(?:\\?|$)/i.test(name)) {
          bootPathCssBytes += size;
        }
      }
      const perfMarks = {};
      for (const m of performance.getEntriesByType("mark") || []) {
        if (String(m.name).startsWith("eridu:")) perfMarks[m.name] = Number(m.startTime.toFixed(1));
      }
      return {
        runName: frame.runName,
        day: frame.day,
        totalDays: Math.max(1, frame.totalDays || 100),
        totalBuildings: frame.totalBuildings,
        gpuRenderer: initDbg.gpuRenderer,
        bootPathJsKb: Number((bootPathJsBytes / 1024).toFixed(1)),
        bootPathCssKb: Number((bootPathCssBytes / 1024).toFixed(1)),
        bootJsFiles,
        perfMarks,
        initPerf,
      };
    })()`);

    console.error(`[perf-bench] Run=${bootInfo.runName} D${bootInfo.day}/${bootInfo.totalDays} (${bootInfo.totalBuildings} bldgs) | bootJS=${bootInfo.bootPathJsKb}KiB | bundles@1st=${bootInfo.initPerf?.materializedBundles?.atFirstFrameTotal ?? "?"}/187`);
    console.error(`[perf-bench] Init breakdown: mats=${bootInfo.initPerf?.materialsInitMs}ms, assets=${bootInfo.initPerf?.assetsInitMs}ms, arch=${bootInfo.initPerf?.archInitMs}ms, sceneMount=${bootInfo.initPerf?.coldBootMs}ms | marks=${JSON.stringify(bootInfo.perfMarks)}`);
    console.error(`[perf-bench] Boot JS files: ${bootInfo.bootJsFiles.map((f) => `${f.file}(${f.kb}KiB)`).join(", ")}`);

    // 1b. Sprint 3 Cold Dawn P0 Mark #5: wait for eridu:prewarmDone, then measure morph_after_prewarm
    // Raw (afterPrograms - baselinePrograms) === 0 enforced — NEVER mask raw +N behind internal delta!
    console.error("[perf-bench] Waiting for eridu:prewarmDone & measuring morph_after_prewarm (uStage 0->1 & 0->0.6)...");
    const stageActivation = await cdp.evaluate(`(async () => {
      const api = window.__ERIDU_PROTO__;
      const prewarmStart = performance.now();
      while (performance.now() - prewarmStart < 15000) {
        const hasMark = (performance.getEntriesByName("eridu:prewarmDone") || []).length > 0;
        if (hasMark || window.__ERIDU_PERF__?.prewarmDone === true) break;
        await new Promise((r) => setTimeout(r, 80));
      }
      const prewarmWaitMs = Number((performance.now() - prewarmStart).toFixed(1));
      const prewarmCompleted =
        (performance.getEntriesByName("eridu:prewarmDone") || []).length > 0 ||
        window.__ERIDU_PERF__?.prewarmDone === true;

      const measureRawPrograms = () => {
        const dbg = api.getDebugSceneInfo?.() ?? {};
        if (typeof dbg.programs === "number") return dbg.programs;
        if (typeof dbg.programCount === "number") return dbg.programCount;
        const p = api.getPerfMetrics?.();
        if (typeof p?.programs === "number") return p.programs;
        if (typeof p?.programsAfterStage === "number") return p.programsAfterStage;
        return null;
      };
      const measureOverlayDraws = () => {
        const p = api.getPerfMetrics?.();
        if (typeof p?.overlayDrawCount === "number") return p.overlayDrawCount;
        const dbg = api.getDebugSceneInfo?.() ?? {};
        if (typeof dbg.overlayDrawCount === "number") return dbg.overlayDrawCount;
        return null;
      };
      const measureDraws = () => {
        const dbg = api.getDebugSceneInfo?.() ?? {};
        return typeof dbg.drawCalls === "number" ? dbg.drawCalls : (api.getTelemetry?.()?.drawCalls ?? 0);
      };
      const measureCommits = () =>
        typeof window.__ERIDU_APP_RENDER_COUNT === "number" ? window.__ERIDU_APP_RENDER_COUNT : null;

      const sampleMorph = async (label, targetView, markName) => {
        api.setState?.({ playing: false, splitCompare: false, view: "city" });
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        const baselinePrograms = measureRawPrograms();
        const baselineDraws = measureDraws();
        const preTriggerCommits = measureCommits();

        const frameTimes = [];
        api.setState?.({ view: targetView });
        // Exclude the single commit-then-morph trigger by waiting 1 rAF before starting the tween window!
        await new Promise(requestAnimationFrame);
        const beforeCommits = measureCommits();
        const tStart = performance.now();
        let lastTs = tStart;
        const windowMs = 420;
        while (performance.now() - tStart < windowMs) {
          const now = await new Promise(requestAnimationFrame);
          frameTimes.push(Number((now - lastTs).toFixed(2)));
          lastTs = now;
        }
        const afterPrograms = measureRawPrograms();
        const afterDraws = measureDraws();
        const afterCommits = measureCommits();
        const overlayDrawCount = measureOverlayDraws();
        const rawDeltaPrograms =
          baselinePrograms !== null && afterPrograms !== null ? afterPrograms - baselinePrograms : null;
        const sorted = [...frameTimes].sort((a, b) => a - b);
        const p99Ms = sorted.length
          ? sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * 0.99))]
          : 0;
        const p95Ms = sorted.length
          ? sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * 0.95))]
          : 0;
        try { performance.mark(markName); } catch {}
        const marks = performance.getEntriesByName(markName);
        return {
          label,
          targetView,
          prewarmCompleted,
          prewarmWaitMs,
          markMs: marks.length ? Number(marks[marks.length - 1].startTime.toFixed(1)) : null,
          baselinePrograms,
          afterPrograms,
          rawDeltaPrograms,
          deltaPrograms: rawDeltaPrograms,
          baselineDraws,
          afterDraws,
          overlayDrawCount,
          newOverlayDraws: overlayDrawCount !== null ? overlayDrawCount : (afterDraws - baselineDraws),
          preTriggerCommits:
            preTriggerCommits !== null && beforeCommits !== null ? beforeCommits - preTriggerCommits : null,
          preactCommitsDuringMorph:
            beforeCommits !== null && afterCommits !== null ? afterCommits - beforeCommits : null,
          morphFrames: frameTimes.length,
          morphP95Ms: p95Ms,
          morphP99Ms: p99Ms,
          morphMaxMs: sorted.length ? sorted[sorted.length - 1] : 0,
        };
      };

      const agentsStage = await sampleMorph("morph_after_prewarm_agents", "agents", "eridu:stageAgentsActivated");
      const policyLens = await sampleMorph("morph_after_prewarm_policies", "policies", "eridu:stagePoliciesActivated");
      const perfGlobal = window.__ERIDU_PERF__ ?? {};
      const perfApi = api.getPerfMetrics?.() ?? {};
      const programCountAtFrame0 =
        typeof perfGlobal.programBreakdown?.frame0Programs === "number"
          ? perfGlobal.programBreakdown.frame0Programs
          : typeof perfApi.programBreakdown?.frame0Programs === "number"
            ? perfApi.programBreakdown.frame0Programs
            : typeof perfGlobal.programCountAtFrame0 === "number"
              ? perfGlobal.programCountAtFrame0
              : null;
      const totalPrograms = measureRawPrograms();
      api.setState?.({ view: "city" });
      await new Promise(requestAnimationFrame);
      return { prewarmCompleted, prewarmWaitMs, programCountAtFrame0, totalPrograms, agentsStage, policyLens };
    })()`);

    // 1c. Wait briefly for post-first-frame non-blocking idle precompile slots (Opus #242 1a), then measure lens-switch hitches (G-P8)
    console.error("[perf-bench] Waiting for post-first-frame idle precompile slots & measuring lens-switch hitches...");
    const lensSwitchMs = await cdp.evaluate(`(async () => {
      const api = window.__ERIDU_PROTO__;
      const idleWaitStart = performance.now();
      while (performance.now() - idleWaitStart < 1500) {
        if (api.getPerfMetrics?.()?.precompileDone) break;
        await new Promise((r) => setTimeout(r, 60));
      }
      api.setRenderTier?.("interactive");
      api.setState?.({ playing: false, splitCompare: false, view: "city" });
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      const out = {};
      for (const v of ["agents", "policies", "signals", "trade", "awake", "score", "custom", "city"]) {
        const lt0 = performance.now();
        api.setState?.({ view: v });
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        out[v] = Number((performance.now() - lt0).toFixed(1));
      }
      return out;
    })()`);

    // 2. Day Scrubbing Latency benchmark (cached + live)
    console.error("[perf-bench] Measuring day-scrub latency...");
    const scrubRes = await cdp.evaluate(`(async () => {
      const api = window.__ERIDU_PROTO__;
      const frame = api.getFrame();
      const totalDays = Math.max(1, frame.totalDays || 100);
      const scrubCount = Math.min(${opts.scrubDays}, Math.max(2, totalDays - 1));
      const startDay = Math.max(1, Math.min(totalDays - scrubCount, frame.day - scrubCount));
      const targetDays = [];
      for (let i = 0; i < scrubCount; i++) {
        targetDays.push(Math.min(totalDays, startDay + i));
      }
      const uncachedWallMs = [];
      const uncachedBuildMs = [];
      for (const targetDay of targetDays) {
        const t0 = performance.now();
        api.setState?.({ day: targetDay });
        const waitStart = performance.now();
        while (api.getFrame()?.day !== targetDay && performance.now() - waitStart < 3500) {
          await new Promise(requestAnimationFrame);
        }
        await new Promise(requestAnimationFrame);
        uncachedWallMs.push(performance.now() - t0);
        uncachedBuildMs.push(api.getLastBuildMs?.() ?? 0);
      }
      // Second pass over the exact same days -> cached day-scrub latency + exact in-app onPresented mark (Opus #251 G-P6)!
      const cachedWallMs = [];
      const cachedInAppPresentMs = [];
      const cachedBuildMs = [];
      const cachedToFrameMs = [];
      const cachedPresentMs = [];
      for (let i = targetDays.length - 1; i >= 0; i--) {
        const targetDay = targetDays[i];
        const beforeRc = api.getDebugSceneInfo().renderCount;
        window.__ERIDU_LAST_PRESENTED__ = null;
        const t0 = performance.now();
        api.setState?.({ day: targetDay });
        const waitStart = performance.now();
        while (api.getFrame()?.day !== targetDay && performance.now() - waitStart < 2000) {
          await new Promise(requestAnimationFrame);
        }
        const tFrame = performance.now();
        while (
          window.__ERIDU_LAST_PRESENTED__?.day !== targetDay &&
          api.getDebugSceneInfo().renderCount <= beforeRc &&
          performance.now() - tFrame < 500
        ) {
          await new Promise(requestAnimationFrame);
        }
        const tPresent = performance.now();
        const exactPresentTs =
          window.__ERIDU_LAST_PRESENTED__?.day === targetDay ? window.__ERIDU_LAST_PRESENTED__.ts : tPresent;
        cachedToFrameMs.push(tFrame - t0);
        cachedPresentMs.push(Math.max(0, exactPresentTs - tFrame));
        cachedWallMs.push(tPresent - t0);
        cachedInAppPresentMs.push(Math.max(0, exactPresentTs - t0));
        cachedBuildMs.push(api.getLastBuildMs?.() ?? 0);
      }
      return {
        targetDays,
        uncachedWallMs,
        uncachedBuildMs,
        cachedWallMs,
        cachedInAppPresentMs,
        cachedBuildMs,
        cachedToFrameMs,
        cachedPresentMs,
      };
    })()`, true, 90000);

    // 3. Interactive Camera Orbit FPS & Frame Time benchmark
    console.error("[perf-bench] Measuring interactive camera orbit FPS...");
    const orbit = await cdp.evaluate(`(async () => {
      const api = window.__ERIDU_PROTO__;
      const samples = ${opts.orbitFrames};
      const frameTimes = [];
      let drawSum = 0;
      let triSum = 0;
      let lastTs = performance.now();
      const startRenderCount = api.getDebugSceneInfo().renderCount;
      const startShadowBakes = api.getPerfMetrics?.()?.shadowBakeCount ?? 0;
      const startDprTransitions = api.getPerfMetrics?.()?.dprTransitions?.length ?? 0;
      for (let i = -8; i <= samples; i++) {
        const a = 0.35 + 0.45 * Math.sin((2 * Math.PI * i) / samples);
        const radius = i < samples / 2 ? 185 : 95;
        const height = i < samples / 2 ? 125 : 42;
        api.setCameraPose([radius * Math.sin(a), height, radius * Math.cos(a)], [0, 4, 0]);
        const now = await new Promise(requestAnimationFrame);
        if (i > 0) {
          frameTimes.push(now - lastTs);
          const tel = api.getTelemetry();
          drawSum += tel.drawCalls || 0;
          triSum += tel.triangles || 0;
        }
        lastTs = now;
      }
      const orbitRendered = api.getDebugSceneInfo().renderCount - startRenderCount;
      const endPerf = api.getPerfMetrics?.();
      const shadowBakesDuringOrbit = (endPerf?.shadowBakeCount ?? startShadowBakes) - startShadowBakes;
      const dprTransitions = (endPerf?.dprTransitions || []).slice(startDprTransitions);
      const orbitMeanMs = frameTimes.reduce((a, b) => a + b, 0) / Math.max(1, frameTimes.length);
      return {
        samples,
        rendered: orbitRendered,
        fps: Number((1000 / Math.max(0.01, orbitMeanMs)).toFixed(2)),
        meanMs: Number(orbitMeanMs.toFixed(2)),
        frameTimes,
        avgDrawCalls: Math.round(drawSum / Math.max(1, frameTimes.length)),
        avgTriangles: Math.round(triSum / Math.max(1, frameTimes.length)),
        shadowBakesDuringOrbit,
        dprTransitions,
      };
    })()`);

    // 4. Full 0%..100% Curtain Split Sweep + 5. Two-Tier cinema_4k Stepper verification
    console.error("[perf-bench] Verifying 0..100% curtain & cinema_4k deterministic stepper...");
    const tierAndCurtain = await cdp.evaluate(`(async () => {
      const api = window.__ERIDU_PROTO__;
      let curtainProof = { supported: false };
      if (typeof api.setCurtainSplit === "function") {
        const drawsAt = {};
        for (const r of [0.0, 0.5, 1.0]) {
          api.setCurtainSplit(true, r, "policies");
          await new Promise(requestAnimationFrame);
          await new Promise(requestAnimationFrame);
          drawsAt[String(r)] = api.getDebugSceneInfo().drawCalls;
        }
        api.setCurtainSplit(true, 0.5, "policies");
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);

        // Gate G-C2: measure PrototypeApp React renders during 20-step pointer drag on .eridu-curtain-hit
        let appRendersDuringDrag = null;
        const hitEl = document.querySelector(".eridu-curtain-hit");
        if (hitEl) {
          const rect = document.body.getBoundingClientRect();
          const beforeApp = typeof window.__ERIDU_APP_RENDER_COUNT === "number" ? window.__ERIDU_APP_RENDER_COUNT : null;
          hitEl.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: rect.width * 0.5, clientY: rect.height * 0.5, pointerId: 1, isPrimary: true }));
          for (let s = 0; s <= 20; s++) {
            const x = rect.width * (s / 20);
            hitEl.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: x, clientY: rect.height * 0.5, pointerId: 1, isPrimary: true }));
            await new Promise(requestAnimationFrame);
          }
          const midApp = typeof window.__ERIDU_APP_RENDER_COUNT === "number" ? window.__ERIDU_APP_RENDER_COUNT : null;
          hitEl.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: rect.width * 0.5, clientY: rect.height * 0.5, pointerId: 1, isPrimary: true }));
          if (beforeApp !== null && midApp !== null) appRendersDuringDrag = midApp - beforeApp;
        }

        api.setCurtainSplit(false, 0.5, "city");
        await new Promise(requestAnimationFrame);
        curtainProof = {
          supported: true,
          drawsAt0: drawsAt["0"],
          drawsAt50: drawsAt["0.5"],
          drawsAt100: drawsAt["1"],
          singlePassFastPathVerified:
            drawsAt["0"] < drawsAt["0.5"] && drawsAt["1"] < drawsAt["0.5"],
          appRendersDuringDrag,
        };
      }

      let cinemaProof = { supported: false };
      if (
        typeof api.setRenderTier === "function" &&
        (typeof api.advanceFixedStep === "function" || typeof api.stepCinemaFrame === "function")
      ) {
        api.setDayLoadInFlight?.(false);
        api.setRenderTier("cinema_4k");
        if (typeof api.setClockMode === "function") api.setClockMode("fixed", { timeSec: 10.0 });
        else api.setCinemaClock?.(true, 10.0);
        const beforeRc = api.getDebugSceneInfo().renderCount;
        const steps = [];
        for (let k = 0; k < 5; k++) {
          const r = typeof api.advanceFixedStep === "function"
            ? api.advanceFixedStep(1 / 30)
            : api.stepCinemaFrame(1 / 30);
          steps.push(r);
        }
        const afterRc = api.getDebugSceneInfo().renderCount;
        const cSettings = api.getRenderSettings();
        const cPerf = api.getPerfMetrics ? api.getPerfMetrics() : null;
        if (typeof api.setClockMode === "function") api.setClockMode("wall");
        else api.setCinemaClock?.(false);
        api.setRenderTier("interactive");
        cinemaProof = {
          supported: true,
          renderTierApplied: cPerf?.renderTier ?? "cinema_4k",
          shadowSize: cSettings.shadowSize,
          pixelRatio: cSettings.pixelRatio,
          cameraFar: cSettings.cameraFar,
          stepsExecuted: steps.length,
          exactRenderIncrement: afterRc - beforeRc === steps.length,
          startTimeSec: 10.0,
          endTimeSec: Number((steps[steps.length - 1]?.timeSec ?? 0).toFixed(4)),
          allFramesReady: steps.every((s) => s && s.frameReady === true),
          drawCalls: steps[steps.length - 1]?.drawCalls ?? 0,
        };
      }
      return {
        curtainProof,
        cinemaProof,
        finalPerf: api.getPerfMetrics ? api.getPerfMetrics() : null,
      };
    })()`);

    const runtime = {
      ...bootInfo,
      lensSwitchMs,
      stageActivation,
      scrubWallMs: scrubRes.cachedWallMs,
      scrubBuildMs: scrubRes.cachedBuildMs,
      uncachedScrubWallMs: scrubRes.uncachedWallMs,
      uncachedScrubBuildMs: scrubRes.uncachedBuildMs,
      orbit,
      curtainProof: tierAndCurtain.curtainProof,
      cinemaProof: tierAndCurtain.cinemaProof,
      finalPerf: tierAndCurtain.finalPerf,
    };

    // Strict Cold Dawn P0 5-mark validation (ZERO silent fallbacks!)
    const missingMarks = [];
    const pm = runtime.perfMarks || {};
    if (typeof pm["eridu:shellPaint"] !== "number") missingMarks.push("eridu:shellPaint");
    if (typeof pm["eridu:firstDrawEnd"] !== "number") missingMarks.push("eridu:firstDrawEnd");
    if (
      typeof pm["eridu:firstFramePresented"] !== "number" &&
      typeof pm["eridu:dayPresented"] !== "number"
    ) {
      missingMarks.push("eridu:dayPresented|eridu:firstFramePresented");
    }
    if (typeof pm["eridu:interactiveReady"] !== "number") missingMarks.push("eridu:interactiveReady");
    if (
      typeof stageActivation?.agentsStage?.markMs !== "number" ||
      typeof stageActivation?.policyLens?.markMs !== "number"
    ) {
      missingMarks.push("eridu:stageAgentsActivated|eridu:stagePoliciesActivated");
    }

    const s3GateFailures = [];
    for (const st of [stageActivation?.agentsStage, stageActivation?.policyLens]) {
      if (!st) continue;
      if (st.rawDeltaPrograms === null) {
        s3GateFailures.push(`${st.label}: rawDeltaPrograms=null (must be real integer 0!)`);
      } else if (st.rawDeltaPrograms !== S3_GATE_THRESHOLDS.maxProgramDelta) {
        s3GateFailures.push(`${st.label}: rawDeltaPrograms=${st.rawDeltaPrograms} (must equal 0!)`);
      }
      if (
        st.preactCommitsDuringMorph !== null &&
        st.preactCommitsDuringMorph > S3_GATE_THRESHOLDS.maxMorphPreactCommits
      ) {
        s3GateFailures.push(`${st.label}: preactCommitsDuringMorph=${st.preactCommitsDuringMorph} > 0`);
      }
      if (st.morphP99Ms > S3_GATE_THRESHOLDS.morphP99MaxMs) {
        s3GateFailures.push(`${st.label}: morphP99Ms=${st.morphP99Ms} > ${S3_GATE_THRESHOLDS.morphP99MaxMs}`);
      }
      if (st.newOverlayDraws > S3_GATE_THRESHOLDS.maxNewOverlayDraws) {
        s3GateFailures.push(`${st.label}: newOverlayDraws=${st.newOverlayDraws} > ${S3_GATE_THRESHOLDS.maxNewOverlayDraws}`);
      }
    }

    return {
      targetUrl,
      viewport: [opts.width, opts.height],
      coldBootMs,
      coldBootMinMs,
      coldBootMaxMs,
      coldBootP95Ms,
      bootRuns: opts.bootRuns,
      bootColdMsSamples,
      programCountAtFrame0: stageActivation?.programCountAtFrame0 ?? null,
      totalPrograms: stageActivation?.totalPrograms ?? null,
      bootShellMedianMs: bootShellSamples.length ? percentile([...bootShellSamples].sort((a, b) => a - b), 0.5) : null,
      bootFirstDrawMedianMs: bootFirstDrawSamples.length ? percentile([...bootFirstDrawSamples].sort((a, b) => a - b), 0.5) : null,
      bootFirstFrameMedianMs: bootFirstFrameSamples.length ? percentile([...bootFirstFrameSamples].sort((a, b) => a - b), 0.5) : null,
      bootInteractiveMedianMs: bootInteractiveSamples.length ? percentile([...bootInteractiveSamples].sort((a, b) => a - b), 0.5) : null,
      missingMarks,
      s3GateFailures,
      strictMarksEnforced: opts.strictMarks,
      stageActivation,
      runName: runtime.runName,
      totalDays: runtime.totalDays,
      totalBuildings: runtime.totalBuildings,
      gpuRenderer: runtime.gpuRenderer,
      bootPathJsKb: runtime.bootPathJsKb,
      bootPathCssKb: runtime.bootPathCssKb,
      bootJsFiles: runtime.bootJsFiles,
      perfMarks: runtime.perfMarks,
      lensSwitchMs: runtime.lensSwitchMs,
      initBreakdown: runtime.initPerf
        ? {
            materialsInitMs: runtime.initPerf.materialsInitMs,
            assetsInitMs: runtime.initPerf.assetsInitMs,
            archInitMs: runtime.initPerf.archInitMs,
            coldBootSceneMs: runtime.initPerf.coldBootMs,
            materializedBundlesAtFirstFrame: runtime.initPerf.materializedBundles?.atFirstFrameTotal ?? null,
            materializedBundlesNow: runtime.initPerf.materializedBundles ?? null,
          }
        : null,
      vendorChartsExcludedFromBoot: !runtime.bootJsFiles.some((f) => /vendor-charts/i.test(f.file || "")),
      scrubWall: statsOf(runtime.scrubWallMs),
      scrubInAppPresent: statsOf(scrubRes.cachedInAppPresentMs || []),
      scrubBuild: statsOf(runtime.scrubBuildMs),
      scrubToFrame: statsOf(scrubRes.cachedToFrameMs || []),
      scrubPresent: statsOf(scrubRes.cachedPresentMs || []),
      textureUpgrade: runtime.finalPerf?.textureUpgrade ?? null,
      uncachedScrubWall: statsOf(runtime.uncachedScrubWallMs),
      uncachedScrubBuild: statsOf(runtime.uncachedScrubBuildMs),
      orbit: {
        fps: runtime.orbit.fps,
        meanMs: runtime.orbit.meanMs,
        ...statsOf(runtime.orbit.frameTimes),
        avgDrawCalls: runtime.orbit.avgDrawCalls,
        avgTriangles: runtime.orbit.avgTriangles,
        shadowBakesDuringOrbit: runtime.orbit.shadowBakesDuringOrbit ?? null,
        dprTransitions: runtime.orbit.dprTransitions ?? [],
      },
      curtainProof: runtime.curtainProof,
      cinemaProof: runtime.cinemaProof,
      errors,
    };
  } finally {
    if (cdp) cdp.close();
    if (browser) await browser.cleanup();
    if (server) await server.cleanup();
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const bundle = await auditBundle(DIST_DIR);
  const report = {
    timestamp: new Date().toISOString(),
    baseline: PRE_SPRINT2_BASELINE,
    bundle,
    browser: null,
  };

  if (!opts.skipBrowser) {
    report.browser = await runBrowserBenchmark(opts);
  }

  let prior = null;
  if (opts.compare) {
    try {
      prior = JSON.parse(await fs.readFile(opts.compare, "utf8"));
    } catch (err) {
      console.warn(`Could not read --compare file ${opts.compare}: ${err.message}`);
    }
  }

  if (opts.out) {
    await fs.mkdir(path.dirname(path.resolve(opts.out)), { recursive: true });
    await fs.writeFile(opts.out, JSON.stringify(report, null, 2), "utf8");
  }

  // Human-readable summary table
  console.log("\n=== OpenERiDU Sprint 2 Performance Benchmark ===");
  if (bundle.error) {
    console.log(`Bundle: ${bundle.error}`);
  } else {
    console.log(
      `Bundle: main.js=${bundle.mainJsKb} kB (${bundle.mainJsGzipKb} kB gz, delta vs pre-S2: ${bundle.mainJsDeltaVsBaselineKb >= 0 ? "+" : ""}${bundle.mainJsDeltaVsBaselineKb} kB) | main.css=${bundle.mainCssKb} kB | initialHTML JS=${bundle.initialHtmlJsKb} kB (${bundle.initialHtmlJsGzipKb} kB gz) | lazy modals=${bundle.lazyModalChunkCount} (${bundle.lazyModalTotalKb} kB)`,
    );
    if (bundle.prototypeJsKb !== null || bundle.prototypeCssKb !== null) {
      console.log(
        `  Prototype Chunk Budget: prototype.js=${bundle.prototypeJsKb ?? "?"} kB (limit <= ${S3_GATE_THRESHOLDS.maxPrototypeJsKb}) | prototype.css=${bundle.prototypeCssKb ?? "?"} kB (limit <= ${S3_GATE_THRESHOLDS.maxPrototypeCssKb}) | pass=${bundle.prototypeBundleOk}`,
      );
      if (!bundle.prototypeBundleOk) process.exitCode = 1;
    }
    for (const c of bundle.jsChunks.slice(0, 12)) {
      const tag = c.inIndexHtml
        ? "[entry]"
        : c.name.startsWith("app-")
          ? "[classic-only]"
          : /^(?:modal-|vendor-charts-|findings-modal-|civilization-hub-|blueprint-studio-|blueprint-compiler-|run-studio-|city-study-|wake-trace-|display-settings-|story-walkthrough-|studio-card-)/.test(c.name)
            ? "[lazy-chunk]"
            : "[boot-chunk]";
      console.log(`  - ${c.name.padEnd(36)} ${String(c.kb).padStart(8)} KiB  (gz ${String(c.gzipKb).padStart(7)} KiB) ${tag}`);
    }
  }
  if (report.browser) {
    const b = report.browser;
    console.log(`\nRuntime (${b.runName}, ${b.totalBuildings} buildings, GPU: ${b.gpuRenderer}):`);
    console.log(`  Cold Boot (nav -> first WebGL frame): min=${b.coldBootMinMs ?? "?"}ms  p50=${b.coldBootMs}ms  p95=${b.coldBootP95Ms ?? "?"}ms  max=${b.coldBootMaxMs ?? "?"}ms  runs=${JSON.stringify(b.bootColdMsSamples)} | programs@F0=${b.programCountAtFrame0 ?? "?"}  totalPrograms=${b.totalPrograms ?? "?"} | boot-path JS=${b.bootPathJsKb} KiB, CSS=${b.bootPathCssKb} KiB` +
      (prior?.browser?.coldBootMs ? ` (prior: ${prior.browser.coldBootMs} ms)` : ""));
    if (b.perfMarks && Object.keys(b.perfMarks).length > 0) {
      console.log(`  Boot Marks: ${Object.entries(b.perfMarks).map(([k, v]) => `${k}=${v}ms`).join(", ")}`);
    }
    if (b.initBreakdown) {
      const mb = b.initBreakdown.materializedBundlesAtFirstFrame;
      const mbStr = mb !== null ? `, bundles@firstFrame=${mb}/187` : "";
      console.log(`  Init breakdown: mats=${b.initBreakdown.materialsInitMs}ms, assets=${b.initBreakdown.assetsInitMs}ms, arch=${b.initBreakdown.archInitMs}ms, sceneMount=${b.initBreakdown.coldBootSceneMs}ms${mbStr} | vendor-charts excluded=${b.vendorChartsExcludedFromBoot}`);
    }
    if (b.lensSwitchMs) {
      console.log(`  Lens Switch:       ${Object.entries(b.lensSwitchMs).map(([k, v]) => `${k}=${v}ms`).join("  ")}`);
    }
    console.log(`  Day Scrub (cached):   p50=${b.scrubWall.p50Ms}ms  p95=${b.scrubWall.p95Ms}ms  max=${b.scrubWall.maxMs}ms (toFrame p50=${b.scrubToFrame?.p50Ms}ms, build p50=${b.scrubBuild.p50Ms}ms, present p50=${b.scrubPresent?.p50Ms}ms)`);
    console.log(`  Day Scrub (uncached): p50=${b.uncachedScrubWall.p50Ms}ms  p95=${b.uncachedScrubWall.p95Ms}ms  max=${b.uncachedScrubWall.maxMs}ms`);
    console.log(`  Camera Orbit:      ${b.orbit.fps} FPS  (p50=${b.orbit.p50Ms}ms, p95=${b.orbit.p95Ms}ms, p99=${b.orbit.p99Ms}ms, draws=${b.orbit.avgDrawCalls}, tris=${b.orbit.avgTriangles})`);
    console.log(`  Curtain 0..100%:   supported=${b.curtainProof.supported}  draws@0%=${b.curtainProof.drawsAt0}  draws@50%=${b.curtainProof.drawsAt50}  draws@100%=${b.curtainProof.drawsAt100}  fastPath=${b.curtainProof.singlePassFastPathVerified}  appRendersDuringDrag=${b.curtainProof.appRendersDuringDrag}`);
    console.log(`  Cinema 4K Tier:    supported=${b.cinemaProof.supported}  shadow=${b.cinemaProof.shadowSize}  dpr=${b.cinemaProof.pixelRatio}  exactSteps=${b.cinemaProof.exactRenderIncrement}  allReady=${b.cinemaProof.allFramesReady}`);
    if (b.stageActivation) {
      for (const st of [b.stageActivation.agentsStage, b.stageActivation.policyLens]) {
        if (!st) continue;
        console.log(`  Stage Activation (${st.label}): Δprograms=${st.deltaPrograms}  preactCommits=${st.preactCommitsDuringMorph}  morphP99=${st.morphP99Ms}ms  newDraws=${st.newOverlayDraws}  mark=${st.markMs}ms`);
      }
    }
    if (b.missingMarks && b.missingMarks.length > 0) {
      console.error(`  COLD DAWN P0 MISSING MARKS (${b.missingMarks.length}): ${b.missingMarks.join(", ")}`);
      if (b.strictMarksEnforced) process.exitCode = 1;
    }
    if (b.s3GateFailures && b.s3GateFailures.length > 0) {
      console.error(`  SPRINT 3 STAGE GATE FAILURES (${b.s3GateFailures.length}):`);
      for (const f of b.s3GateFailures) console.error(`    FAIL: ${f}`);
      process.exitCode = 1;
    }
    console.log(`  Console/Runtime Errors: ${b.errors.length}`);
    if (b.errors.length > 0) {
      for (const e of b.errors) console.error(`    ERROR: ${e}`);
      process.exitCode = 1;
    }
  }
}

main()
  .then(() => {
    process.exit(process.exitCode ?? 0);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
