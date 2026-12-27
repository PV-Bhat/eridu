#!/usr/bin/env node
// Measures the four numbers of the site that matter most, in a real headless Edge or Chrome over CDP, cache disabled:
//
//   hero      /            frame times while the visitor watches the hero, and the requests it makes meanwhile
//   home3d    /            ms from the first scroll to the live city, then its frame times
//   research  /research    ms from navigation to the first presented city, then its frame times
//   explore   /explore     the same for Explore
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
      } else if (msg.method) for (const fn of this.listeners.get(msg.method) ?? []) fn(msg.params);
    });
  }
  on(method, fn) {
    this.listeners.set(method, [...(this.listeners.get(method) ?? []), fn]);
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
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
  cdp.on("Network.requestWillBeSent", () => requests++);
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  const go = async (route) => {
    await cdp.send("Page.navigate", { url: "about:blank" });
    await sleep(300);
    requests = 0;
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
    // Home: the hero first, untouched, then the walk.
    await go("/");
    await cdp.eval(WAIT("document.readyState === 'complete'"));
    await sleep(500);
    const heroRequestsBefore = requests;
    report.hero = { ...(await cdp.eval(FRAMES(OPTS.seconds))), requestsDuringHero: requests - heroRequestsBefore, requestsTotal: requests };
    const scrolled = await cdp.eval(`(() => { const t = performance.now(); document.querySelector("#walk-intro")?.scrollIntoView(); return t; })()`);
    const readyMs = await cdp.eval(WAIT("document.querySelector('.home-live-frame')?.dataset.state === 'live'", String(scrolled)));
    await sleep(800);
    report.home3d = { readyMs, ...(await cdp.eval(FRAMES(OPTS.seconds))), requests };

    for (const route of ["research", "explore"]) {
      await go(`/${route}`);
      const ready = await cdp.eval(WAIT(PRESENTED));
      await sleep(800);
      report[route] = { readyMs: ready, ...(await cdp.eval(FRAMES(OPTS.seconds))), requests };
    }
  } finally {
    cdp.ws.close();
    await stop();
    server?.stop();
  }

  console.table(Object.fromEntries(["hero", "home3d", "research", "explore"].map((k) => [k, report[k]])));
  if (OPTS.compare) {
    const old = JSON.parse(await fs.readFile(OPTS.compare, "utf8"));
    for (const k of ["hero", "home3d", "research", "explore"]) {
      const [a, b] = [old[k], report[k]];
      if (!a || !b) continue;
      const x = (before, after, lowerIsBetter = true) =>
        before && after ? `${(lowerIsBetter ? before / after : after / before).toFixed(1)}x` : "n/a";
      console.log(
        `${k.padEnd(9)} fps ${a.fps} -> ${b.fps} (${x(a.fps, b.fps, false)})  avg ${a.avgFrameMs} -> ${b.avgFrameMs} ms (${x(a.avgFrameMs, b.avgFrameMs)})` +
          `  p95 ${a.p95FrameMs} -> ${b.p95FrameMs} ms (${x(a.p95FrameMs, b.p95FrameMs)})` +
          (a.readyMs || b.readyMs ? `  ready ${a.readyMs} -> ${b.readyMs} ms (${x(a.readyMs, b.readyMs)})` : ""),
      );
    }
  }
  if (OPTS.out) await fs.writeFile(OPTS.out, JSON.stringify(report, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
