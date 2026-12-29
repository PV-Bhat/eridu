#!/usr/bin/env node
// Measures the site performance contract in a real headless Edge or Chrome over CDP, cache disabled:
//
//   hero          /                                       frame times while the visitor watches the hero, and requests during hero
//   home3d        /                                       ms from the first scroll to the live city, then its frame times
//   research      /research                               zero-3D editorial content ready time + frame times
//   exploreHub    /explore                                bare Hub ready time (zero 3D / zero worker)
//   exploreWorld  /explore?run=astra63-castle-n20-01&day=100  direct flagship 3D city ready time + frame times
//   research3d    /explore?mode=research                  guided 3D Research Explorer ready time + frame times
//   explore       (alias of exploreWorld for --compare backwards compatibility with perf_before.json)
//
//   node scripts/bench-site.mjs [--url http://127.0.0.1:4173] [--out site-perf.json] [--compare old.json]
//                               [--width 1440] [--height 900] [--seconds 4] [--software]
//
// Without --url it starts `vite preview` on the built `dist/`. With --compare it prints the speedup of each number.
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const VIEWER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = (name, fallback) => {
  const at = process.argv.indexOf(name);
  return at > 0 ? process.argv[at + 1] : fallback;
};
const OPTS = {
  url: arg("--url"),
  out: arg("--out"),
  compare: arg("--compare"),
  width: Number(arg("--width", 1440)),
  height: Number(arg("--height", 900)),
  seconds: Number(arg("--seconds", 4)),
  software: process.argv.includes("--software"),
};
const BROWSERS = [
  process.env.ERIDU_BROWSER,
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].filter(Boolean);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () =>
  new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });

class Cdp {
  constructor(ws) {
    this.ws = new WebSocket(ws);
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
  }
  async open() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
    this.ws.addEventListener("message", ({ data }) => {
      const msg = JSON.parse(String(data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
      } else if (msg.method) for (const fn of this.listeners.get(msg.method) ?? []) fn(msg.params, msg.sessionId);
    });
  }
  on(method, fn) {
    this.listeners.set(method, [...(this.listeners.get(method) ?? []), fn]);
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      const payload = sessionId ? { id, method, params, sessionId } : { id, method, params };
      this.ws.send(JSON.stringify(payload));
    });
  }
  async eval(expression) {
    const res = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description ?? res.exceptionDetails.text);
    return res.result?.value;
  }
}

async function preview() {
  const port = await freePort();
  const proc = spawn(process.execPath, [path.join(VIEWER, "node_modules", "vite", "bin", "vite.js"), "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {
    cwd: VIEWER,
    stdio: "ignore",
    windowsHide: true,
  });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 150; i++) {
    try {
      if ((await fetch(url)).ok) return { url, stop: () => proc.kill() };
    } catch {
      await sleep(150);
    }
  }
  proc.kill();
  throw new Error("vite preview did not start");
}

async function browser() {
  let exe;
  for (const candidate of BROWSERS) {
    try {
      await fs.access(candidate);
      exe = candidate;
      break;
    } catch {}
  }
  if (!exe) throw new Error("No Edge or Chrome found. Set ERIDU_BROWSER.");
  const port = await freePort();
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), "eridu-site-"));
  const gl = OPTS.software ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : ["--use-angle=d3d11", "--ignore-gpu-blocklist"];
  const proc = spawn(exe, [
    "--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, `--window-size=${OPTS.width},${OPTS.height}`,
    "--force-device-scale-factor=1", "--hide-scrollbars", "--no-first-run", "--mute-audio", "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding", "--use-gl=angle", "--enable-webgl", ...gl, "about:blank",
  ], { stdio: "ignore", windowsHide: true });
  for (let i = 0; i < 100; i++) {
    try {
      const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page");
      if (page) {
        const cdp = new Cdp(page.webSocketDebuggerUrl);
        await cdp.open();
        return { cdp, stop: async () => { proc.kill(); await sleep(300); await fs.rm(profile, { recursive: true, force: true }).catch(() => {}); } };
      }
    } catch {}
    await sleep(150);
  }
  proc.kill();
  throw new Error("The browser did not open a page");
}

/** Frame intervals of the page over `seconds`, from requestAnimationFrame. */
const FRAMES = (seconds) => `(async () => {
  const times = [];
  let last = await new Promise(requestAnimationFrame);
  const end = last + ${seconds * 1000};
  while (last < end) { const now = await new Promise(requestAnimationFrame); times.push(now - last); last = now; }
  times.sort((a, b) => a - b);
  const avg = times.reduce((a, b) => a + b, 0) / Math.max(1, times.length);
  const p95 = times[Math.min(times.length - 1, Math.floor(times.length * 0.95))] ?? 0;
  return { fps: +(1000 / Math.max(1, avg)).toFixed(1), avgFrameMs: +avg.toFixed(1), p95FrameMs: +p95.toFixed(1), maxFrameMs: +(times.at(-1) ?? 0).toFixed(1) };
})()`;

/** Waits in the page until `condition` holds, and returns the ms that it took from `since` (a performance.now()). */
const WAIT = (condition, since = "0", timeout = 60000) => `(async () => {
  const t0 = performance.now();
  while (!(${condition})) {
    if (performance.now() - t0 > ${timeout}) return null;
    await new Promise((r) => setTimeout(r, 16));
  }
  return +(performance.now() - (${since})).toFixed(0);
})()`;

const PRESENTED = "window.__ERIDU_LAST_PRESENTED__ && (window.__ERIDU_RENDER_COUNT || 0) > 0";

async function main() {
  const server = OPTS.url ? null : await preview();
  const base = OPTS.url ?? server.url;
  const { cdp, stop } = await browser();
  let requests = 0;
  let workerRequests = 0;
  let transferBytes = 0;
  let epackRequests = 0;
  let requestLedger = [];
  const countReq = (params, isWorker = false) => {
    requests++;
    if (isWorker) workerRequests++;
    const rawUrl = params?.request?.url ?? "";
    if (/\.epack(?:$|\?)/i.test(rawUrl)) epackRequests++;
    if (requestLedger.length < 250) {
      requestLedger.push({
        url: rawUrl.replace(base, "").slice(0, 120),
        type: params?.type ?? "",
        initiator: params?.initiator?.type ?? "",
        worker: isWorker,
        id: params?.requestId,
        bytes: 0,
      });
    }
  };
  const ledgerById = new Map();
  cdp.on("Network.requestWillBeSent", (p, sid) => {
    countReq(p, Boolean(sid));
    const entry = requestLedger.at(-1);
    if (entry?.id) ledgerById.set(entry.id, entry);
  });
  cdp.on("Network.loadingFinished", (p) => {
    if (typeof p?.encodedDataLength === "number" && p.encodedDataLength > 0) {
      transferBytes += p.encodedDataLength;
      const entry = ledgerById.get(p.requestId);
      if (entry) entry.bytes = p.encodedDataLength;
    }
  });
  cdp.on("Target.attachedToTarget", async ({ sessionId, targetInfo }) => {
    if (targetInfo?.type === "worker" || targetInfo?.type === "dedicated_worker") {
      try {
        await cdp.send("Network.enable", {}, sessionId);
        await cdp.send("Network.setCacheDisabled", { cacheDisabled: true }, sessionId);
      } catch {}
    }
  });
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  // True 1440x900 CSS content viewport (without window chrome shrinking to 1414x807).
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: OPTS.width,
    height: OPTS.height,
    deviceScaleFactor: 1,
    mobile: false,
  }).catch(() => {});
  try {
    await cdp.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  } catch {}
  const pageErrors = [];
  cdp.on("Runtime.exceptionThrown", (p) => pageErrors.push(p?.exceptionDetails?.exception?.description ?? p?.exceptionDetails?.text ?? "exception"));
  const resetNet = () => {
    requests = 0;
    workerRequests = 0;
    transferBytes = 0;
    epackRequests = 0;
    requestLedger = [];
    ledgerById.clear();
  };
  const captureDiag = () => cdp.eval(`(() => ({
    viewport: [window.innerWidth, window.innerHeight],
    boot: window.__ERIDU_PERF__?.boot ?? null,
    postRevealGaps: window.__ERIDU_PERF__?.postRevealGaps?.slice?.(0, 12) ?? null,
    metrics: typeof window.__ERIDU_PERF__?.getPerfMetrics === "function" ? window.__ERIDU_PERF__.getPerfMetrics() : null,
  }))()`).catch(() => null);
  const summarizeLedger = () => requestLedger.map(({ url, bytes, type, initiator, worker }) => ({ url, bytes, type, initiator, worker }));
  const go = async (route) => {
    await cdp.send("Page.navigate", { url: "about:blank" });
    await sleep(300);
    resetNet();
    const t0 = Date.now();
    await cdp.send("Page.navigate", { url: new URL(route, base).href });
    for (let i = 0; i < 200; i++) {
      try {
        if ((await cdp.eval("document.readyState")) !== "loading") break;
      } catch {}
      await sleep(50);
    }
    return t0;
  };
  const report = { url: base, viewport: [OPTS.width, OPTS.height], at: new Date().toISOString() };
  try {
    const logStep = (msg) => { if (process.env.ERIDU_BENCH_VERBOSE === "1") console.error(`[bench] ${msg}`); };
    // Home: hero untouched, then walk into live 3D city.
    logStep("hero start");
    await go("/");
    await cdp.eval(WAIT("document.readyState === 'complete'"));
    await sleep(500);
    const heroRequestsBefore = requests;
    const heroFrames = await cdp.eval(FRAMES(OPTS.seconds));
    report.hero = {
      ...heroFrames,
      requestsDuringHero: requests - heroRequestsBefore,
      requestsTotal: requests,
      transferKB: +(transferBytes / 1024).toFixed(1),
    };
    logStep(`hero done: reqs=${report.hero.requestsDuringHero}/${report.hero.requestsTotal} fps=${report.hero.fps}`);
    const scrolled = await cdp.eval(`(() => { const t = performance.now(); document.querySelector("#walk-intro")?.scrollIntoView(); return t; })()`);
    const readyMs = await cdp.eval(WAIT("document.querySelector('.home-live-frame')?.dataset.state === 'live'", String(scrolled), 30000));
    // Measure immediately at presentation (zero 800ms blind spot!)
    report.home3d = {
      readyMs,
      ...(await cdp.eval(FRAMES(OPTS.seconds))),
      requests,
      workerRequests,
      transferKB: +(transferBytes / 1024).toFixed(1),
    };
    const home3dDiag = await captureDiag();
    const home3dLedger = summarizeLedger();
    logStep(`home3d done: readyMs=${readyMs} fps=${report.home3d.fps} reqs=${requests}`);

    // Editorial /research is zero-3D: verify content ready & zero WebGL canvas.
    await go("/research");
    const researchReady = await cdp.eval(WAIT("document.readyState === 'complete' && Boolean(document.querySelector('#page h1, main h1'))", "0", 15000));
    await sleep(400);
    const researchHasCanvas = await cdp.eval("Boolean(document.querySelector('canvas'))");
    report.research = {
      readyMs: researchReady,
      ...(await cdp.eval(FRAMES(OPTS.seconds))),
      requests,
      transferKB: +(transferBytes / 1024).toFixed(1),
      hasCanvas: researchHasCanvas,
    };
    logStep(`research done: readyMs=${researchReady} hasCanvas=${researchHasCanvas} reqs=${requests}`);

    // Bare /explore Hub: zero-3D instant door screen.
    await go("/explore");
    const hubReady = await cdp.eval(WAIT("Boolean(document.querySelector('[data-testid=\"explorer-hub\"]'))", "0", 15000));
    await sleep(300);
    const hubHasCanvas = await cdp.eval("Boolean(document.querySelector('canvas'))");
    report.exploreHub = {
      readyMs: hubReady,
      requests,
      workerRequests,
      epackRequests,
      transferKB: +(transferBytes / 1024).toFixed(1),
      hasCanvas: hubHasCanvas,
    };
    logStep(`exploreHub done: readyMs=${hubReady} hasCanvas=${hubHasCanvas} reqs=${requests}`);

    // Direct flagship 3D world (/explore?run=astra63-castle-n20-01&day=100)
    await go("/explore?run=astra63-castle-n20-01&day=100");
    const worldReady = await cdp.eval(WAIT(PRESENTED, "0", 30000));
    const arrivalHidden = await cdp.eval(WAIT("Boolean(document.getElementById('arrival')?.hidden)", "0", 15000));
    // Measure immediately at presentation (zero 800ms blind spot!)
    report.exploreWorld = {
      readyMs: worldReady,
      inputReadyMs: arrivalHidden,
      ...(await cdp.eval(FRAMES(OPTS.seconds))),
      requests,
      workerRequests,
      epackRequests,
      transferKB: +(transferBytes / 1024).toFixed(1),
    };
    const worldDiag = await captureDiag();
    const worldLedger = summarizeLedger();
    report.explore = { ...report.exploreWorld };
    logStep(`exploreWorld done: readyMs=${worldReady} inputReadyMs=${arrivalHidden} epack=${epackRequests} reqs=${requests}`);

    // Guided 3D Research Explorer (/explore?mode=research)
    await go("/explore?mode=research");
    const res3dReady = await cdp.eval(WAIT(PRESENTED, "0", 30000));
    report.research3d = {
      readyMs: res3dReady,
      ...(await cdp.eval(FRAMES(OPTS.seconds))),
      requests,
      workerRequests,
      epackRequests,
      transferKB: +(transferBytes / 1024).toFixed(1),
    };
    report.diagnostics = {
      home3d: { ...home3dDiag, requestLedger: home3dLedger },
      exploreWorld: { ...worldDiag, requestLedger: worldLedger },
      research3d: { ...(await captureDiag()), requestLedger: summarizeLedger() },
    };
    logStep(`research3d done: readyMs=${res3dReady} reqs=${requests} errors=${pageErrors.length}`);
    if (pageErrors.length && process.env.ERIDU_BENCH_VERBOSE === "1") console.error("[bench] pageErrors:", pageErrors);
  } finally {
    cdp.ws.close();
    await stop();
    server?.stop();
  }

  console.table(Object.fromEntries(["hero", "home3d", "research", "exploreHub", "exploreWorld", "research3d"].map((k) => [k, report[k]])));
  if (OPTS.compare) {
    const old = JSON.parse(await fs.readFile(OPTS.compare, "utf8"));
    for (const k of ["hero", "home3d", "research", "explore"]) {
      const [a, b] = [old[k], report[k]];
      if (!a || !b) continue;
      const x = (before, after, lowerIsBetter = true) =>
        before && after ? `${(lowerIsBetter ? before / after : after / before).toFixed(1)}x` : "n/a";
      console.log(
        `${k.padEnd(9)} fps ${a.fps ?? "n/a"} -> ${b.fps ?? "n/a"} (${x(a.fps, b.fps, false)})` +
          `  avg ${a.avgFrameMs ?? "n/a"} -> ${b.avgFrameMs ?? "n/a"} ms (${x(a.avgFrameMs, b.avgFrameMs)})` +
          `  p95 ${a.p95FrameMs ?? "n/a"} -> ${b.p95FrameMs ?? "n/a"} ms (${x(a.p95FrameMs, b.p95FrameMs)})` +
          (a.readyMs || b.readyMs ? `  ready ${a.readyMs ?? "n/a"} -> ${b.readyMs ?? "n/a"} ms (${x(a.readyMs, b.readyMs)})` : ""),
      );
    }
  }
  if (OPTS.out) {
    await fs.mkdir(path.dirname(path.resolve(OPTS.out)), { recursive: true });
    await fs.writeFile(OPTS.out, JSON.stringify(report, null, 2));
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
