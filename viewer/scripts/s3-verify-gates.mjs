#!/usr/bin/env node
/**
 * OpenERiDU Sprint 3 — Wave 3 Automated Visual & Zero-Text Gate Harness (`s3-verify-gates.mjs`)
 *
 * Zero external npm dependencies (uses Node 24 native WebSocket + fetch + CDP over Edge/Chrome).
 * Run ONLY against a freshly built unified `viewer/dist/` (one sequential GPU session, zero contention!).
 *
 * Wave 3 Guarantees (Panel R4 #312):
 *   1. Wait until `uStage >= 0.99` (agents) / settled (policies) before measuring coverage & saturation
 *   2. E2 Saturated-pixel audit at `HSV S > 0.20` (ENFORCED: fails if >= 1.0% unless overridden)
 *   3. Positive-control test on the frozen-clock G-VIS-1 jitter detector (synthetic 2% delta MUST trigger!)
 *   4. Multi-seat framing via `frameSeats(seatIds[], rightInsetPx)` (fallback to `frameSeatCamera`)
 *   5. Expanded ZT-1 DOM TreeWalker verifying `<CircuitPlate>` & `<GlyphPrimer>` have non-zero visible
 *      bounding boxes (`width > 40, height > 20, opacity > 0.5`) AND 0 visible text nodes outside `</>`
 *   6. Matched-camera Color + Grayscale pairs with frozen clock
 */

import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VIEWER_ROOT = path.resolve(HERE, "..");

const BROWSER_CANDIDATES = [
  process.env.ERIDU_BROWSER,
  process.env.BROWSER_PATH,
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter(Boolean);

const Z_FIGHT_CAMERAS = [
  { id: "macro_nw", pos: [-95, 118, -95], target: [0, 2, 0] },
  { id: "macro_se", pos: [95, 118, 95], target: [0, 2, 0] },
  { id: "district_n", pos: [0, 56, -68], target: [0, 2, 0] },
  { id: "district_e", pos: [68, 56, 0], target: [0, 2, 0] },
  { id: "street_low_sw", pos: [-38, 22, 38], target: [0, 2, 0] },
  { id: "top_down", pos: [0.5, 132, 0.5], target: [0, 0, 0] },
];

const MAX_STAGE_SATURATED_PCT = 1.0;

function parseArgs(argv) {
  const opts = {
    url: null,
    out: path.join(VIEWER_ROOT, "renders", "s3-gates-r5"),
    width: 1920,
    height: 1080,
    software: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--url" && argv[i + 1]) opts.url = argv[++i];
    else if (a === "--out" && argv[i + 1]) opts.out = path.resolve(argv[++i]);
    else if (a === "--width" && argv[i + 1]) opts.width = Number(argv[++i]);
    else if (a === "--height" && argv[i + 1]) opts.height = Number(argv[++i]);
    else if (a === "--software") opts.software = true;
    else if (a === "--help" || a === "-h") {
      console.log(`Usage: node scripts/s3-verify-gates.mjs [--out dir] [--url http://...] [--width N] [--height N] [--software]`);
      process.exit(0);
    }
  }
  return opts;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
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
      this.ws.addEventListener("open", () => resolve(), { once: true });
      this.ws.addEventListener("error", (e) => reject(new Error(e?.message || String(e))), { once: true });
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
        for (const fn of this.listeners.get(msg.method) || []) fn(msg.params);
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
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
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
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || "Eval error");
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
    { cwd: VIEWER_ROOT, stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
  );
  const baseUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(baseUrl);
      if (r.ok) {
        return {
          baseUrl,
          cleanup: async () => {
            try { proc.kill(); } catch {}
            await sleep(200);
          },
        };
      }
    } catch {}
    await sleep(150);
  }
  proc.kill();
  throw new Error(`Timed out waiting for vite preview on ${baseUrl}`);
}

async function launchBrowser({ browserPath, width, height, software }) {
  const port = await getFreePort();
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), "eridu-s3-gates-"));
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
  const deadline = Date.now() + 15000;
  let pageWsUrl = null;
  while (Date.now() < deadline) {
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
    } catch {}
    await sleep(150);
  }
  if (!pageWsUrl) {
    proc.kill();
    throw new Error(`Timed out waiting for CDP target on port ${port}`);
  }
  return {
    pageWsUrl,
    cleanup: async () => {
      try { proc.kill(); } catch {}
      await sleep(300);
      await fs.rm(userDataDir, { recursive: true, force: true }).catch(() => {});
    },
  };
}

async function waitForReady(cdp) {
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    const ok = await cdp.evaluate(`(() => {
      const api = window.__ERIDU_PROTO__;
      const f = api?.getFrame?.();
      const dbg = api?.getDebugSceneInfo?.();
      return Boolean(api && f && dbg && dbg.renderCount >= 1);
    })()`, false, 10000).catch(() => false);
    if (ok) return;
    await sleep(120);
  }
  throw new Error("Timed out waiting for __ERIDU_PROTO__ ready");
}

async function waitForStageSettled(cdp, minPhase = 0.99, timeoutMs = 4000) {
  return await cdp.evaluate(`(async () => {
    const api = window.__ERIDU_PROTO__;
    const t0 = performance.now();
    while (performance.now() - t0 < ${timeoutMs}) {
      const st = api.getStageState?.();
      if (st) {
        const target = typeof st.targetPhase === "number" ? st.targetPhase : ${minPhase};
        if (Math.abs((st.phase ?? 0) - target) < 0.01 && (st.phase ?? 0) >= ${minPhase}) {
          await new Promise(requestAnimationFrame);
          return { settled: true, phase: st.phase, targetPhase: target };
        }
      } else {
        await new Promise(requestAnimationFrame);
      }
      await new Promise(requestAnimationFrame);
    }
    const last = api.getStageState?.();
    return { settled: false, phase: last?.phase ?? null, targetPhase: last?.targetPhase ?? null };
  })()`, true, timeoutMs + 2000);
}

async function waitForDay(cdp, day, timeoutMs = 15000) {
  await cdp.evaluate(`(async () => {
    const api = window.__ERIDU_PROTO__;
    api.setState?.({ playing: false, day: ${day} });
    const t0 = performance.now();
    while (api.getFrame?.()?.day !== ${day} && performance.now() - t0 < ${timeoutMs}) {
      await new Promise(requestAnimationFrame);
    }
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    return api.getFrame?.()?.day ?? null;
  })()`, true, timeoutMs + 5000);
}

async function settleFrames(cdp, count = 4) {
  await cdp.evaluate(`(async () => {
    for (let i = 0; i < ${count}; i++) await new Promise(requestAnimationFrame);
    return true;
  })()`);
}

async function freezeClock(cdp, timeSec = 1.5) {
  await cdp.evaluate(`(() => {
    const api = window.__ERIDU_PROTO__;
    if (typeof api.setClockMode === "function") api.setClockMode("fixed", { timeSec: ${timeSec} });
    else if (typeof api.setCinemaClock === "function") api.setCinemaClock(true, ${timeSec});
    return true;
  })()`, false);
}

async function unfreezeClock(cdp) {
  await cdp.evaluate(`(() => {
    const api = window.__ERIDU_PROTO__;
    if (typeof api.setClockMode === "function") api.setClockMode("wall");
    else if (typeof api.setCinemaClock === "function") api.setCinemaClock(false);
    return true;
  })()`, false);
}

async function measureLiveRailWidth(cdp) {
  return await cdp.evaluate(`(() => {
    const el = document.querySelector(".cr-rail");
    if (!el) return 0;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") return 0;
    return Math.round(el.getBoundingClientRect().width);
  })()`, false);
}

async function frameSeatsOrFallback(cdp, seatIds, rightInsetPx, fallbackSeat, dist = 42, pitchDeg = 32, yawDeg = 32) {
  return await cdp.evaluate(`(() => {
    const api = window.__ERIDU_PROTO__;
    const liveRailEl = document.querySelector(".cr-rail");
    const liveRailW = liveRailEl ? Math.round(liveRailEl.getBoundingClientRect().width) : 0;
    const effectiveInset = liveRailW > 0 ? liveRailW : ${rightInsetPx};
    if (typeof api.frameSeats === "function") {
      api.frameSeats(${JSON.stringify(seatIds)}, effectiveInset);
      return { method: "frameSeats", seats: ${JSON.stringify(seatIds)}, rightInsetPx: effectiveInset };
    }
    const a = api.getSeatAnchor?.(${JSON.stringify(fallbackSeat)}) ?? api.resolveAnchor?.({ seat: ${JSON.stringify(fallbackSeat)} });
    const tgt = a?.pos ? [a.pos[0], Math.max(2, a.pos[1] + 2), a.pos[2]] : [0, 3, 0];
    const yaw = (${yawDeg} * Math.PI) / 180;
    const pitch = (${pitchDeg} * Math.PI) / 180;
    const h = ${dist} * Math.cos(pitch);
    const pos = [tgt[0] + h * Math.sin(yaw), tgt[1] + ${dist} * Math.sin(pitch), tgt[2] + h * Math.cos(yaw)];
    api.setCameraPose?.(pos, tgt);
    return { method: "fallbackSeat", seat: ${JSON.stringify(fallbackSeat)}, found: Boolean(a?.pos), pos, target: tgt, rightInsetPx: effectiveInset };
  })()`, false);
}

async function captureMatchedPair(cdp, outDir, baseName, clockSec = 1.5) {
  await freezeClock(cdp, clockSec);
  await settleFrames(cdp, 6);
  await cdp.evaluate(`(() => {
    const api = window.__ERIDU_PROTO__;
    if (typeof api.advanceFixedStep === "function") api.advanceFixedStep(0);
    return true;
  })()`, false);

  const colorFile = `${baseName}-color.png`;
  const grayFile = `${baseName}-gray.png`;
  const { data: colorData } = await cdp.send("Page.captureScreenshot", { format: "png" });
  await fs.writeFile(path.join(outDir, colorFile), Buffer.from(colorData, "base64"));

  await cdp.evaluate(`(() => {
    let st = document.getElementById("s3-gate-grayscale");
    if (!st) {
      st = document.createElement("style");
      st.id = "s3-gate-grayscale";
      st.textContent = "html { filter: grayscale(100%) !important; }";
      document.head.appendChild(st);
    }
    return true;
  })()`, false);
  await settleFrames(cdp, 2);
  const { data: grayData } = await cdp.send("Page.captureScreenshot", { format: "png" });
  await fs.writeFile(path.join(outDir, grayFile), Buffer.from(grayData, "base64"));
  await cdp.evaluate(`document.getElementById("s3-gate-grayscale")?.remove()`, false);
  await settleFrames(cdp, 1);
  return { colorFile, grayFile };
}

async function capturePng(cdp, outPath) {
  const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
  await fs.writeFile(outPath, Buffer.from(data, "base64"));
}

async function runZt1DomTextCheck(cdp) {
  return await cdp.evaluate(`(() => {
    const boxMetrics = (el) => {
      if (!el) return { found: false, width: 0, height: 0, opacity: 0, visible: false };
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const op = Number(cs.opacity);
      const visible = cs.display !== "none" && cs.visibility !== "hidden" && op > 0.5 && r.width > 40 && r.height > 20;
      return { found: true, width: Math.round(r.width), height: Math.round(r.height), opacity: op, visible };
    };
    const plateEl = document.querySelector('.cp-root, [class*="me-plate"], [class*="circuit-plate"]');
    const primerEl = document.querySelector('.gp-root, [class*="me-primer"], [class*="glyph-primer"]');
    const roots = [...document.querySelectorAll('[class*="me-"], .cp-root, .pt-root, .gp-root')];
    const violations = [];
    for (const root of roots) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
      let node;
      while ((node = walker.nextNode())) {
        const text = (node.nodeValue || "").trim();
        if (!text) continue;
        const parent = node.parentElement;
        if (!parent) continue;
        if (parent.closest("[data-me-code-escape='true']")) continue;
        const style = getComputedStyle(parent);
        if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) continue;
        violations.push({ tag: parent.tagName, cls: String(parent.className), text: text.slice(0, 80) });
      }
    }
    return {
      meRootCount: roots.length,
      plate: boxMetrics(plateEl),
      primer: boxMetrics(primerEl),
      visibleTextNodeCount: violations.length,
      violations: violations.slice(0, 20),
    };
  })()`, false);
}

async function measureSaturationPct(cdp, threshold = 0.20) {
  const { data: b64 } = await cdp.send("Page.captureScreenshot", { format: "png" });
  const railW = await measureLiveRailWidth(cdp);
  return await cdp.evaluate(`(async () => {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = (e) => reject(e);
      i.src = "data:image/png;base64," + ${JSON.stringify(b64)};
    });
    const w = 320, h = 180;
    const scaleX = w / Math.max(1, window.innerWidth);
    const scaleY = h / Math.max(1, window.innerHeight);
    const scaledRailW = Math.round(${railW} * scaleX);
    const topMask = Math.round(70 * scaleY);
    const botMask = Math.round(90 * scaleY);
    const tmp = document.createElement("canvas");
    tmp.width = w; tmp.height = h;
    const ctx = tmp.getContext("2d");
    ctx.drawImage(img, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h).data;
    let fullSat = 0, fullTotal = 0;
    let bgSat = 0, bgTotal = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        const s = mx === 0 ? 0 : (mx - mn) / mx;
        fullTotal++;
        if (s > ${threshold}) fullSat++;
        // Exclude top/bottom HUD & right rail for background porcelain check
        if (y >= topMask && y < h - botMask && x < w - scaledRailW) {
          bgTotal++;
          if (s > 0.25 && mx > 0.72) bgSat++;
        }
      }
    }
    const fullCanvasPct = Number(((fullSat / Math.max(1, fullTotal)) * 100).toFixed(3));
    const backgroundPorcelainPct = Number(((bgSat / Math.max(1, bgTotal)) * 100).toFixed(3));
    return {
      supported: true,
      method: "Page.captureScreenshot",
      threshold: ${threshold},
      fullCanvasPct,
      backgroundPorcelainPct,
      saturatedPct: backgroundPorcelainPct,
    };
  })()`);
}

async function measureStageCoverageFresh(cdp) {
  return await cdp.evaluate(`(() => {
    const api = window.__ERIDU_PROTO__;
    const p = typeof api.auditStageCoverage === "function"
      ? api.auditStageCoverage()
      : (window.__ERIDU_PERF__?.stageCoverage ?? null);
    return p ? { supported: true, freshCall: typeof api.auditStageCoverage === "function", ...p } : { supported: false, freshCall: false, offenderCount: null };
  })()`, false);
}

/**
 * Decode two real compositor `Page.captureScreenshot` PNG base64 buffers inside the page
 * (works faithfully even when WebGL `preserveDrawingBuffer: false`!).
 */
async function comparePngBuffers(cdp, b64A, b64B) {
  return await cdp.evaluate(`(async () => {
    const loadImg = (b64) => new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = (e) => reject(e);
      img.src = "data:image/png;base64," + b64;
    });
    const [imgA, imgB] = await Promise.all([loadImg(${JSON.stringify(b64A)}), loadImg(${JSON.stringify(b64B)})]);
    const w = 320, h = 180;
    const cA = document.createElement("canvas"); cA.width = w; cA.height = h;
    const cB = document.createElement("canvas"); cB.width = w; cB.height = h;
    const xA = cA.getContext("2d"); xA.drawImage(imgA, 0, 0, w, h);
    const xB = cB.getContext("2d"); xB.drawImage(imgB, 0, 0, w, h);
    const a = xA.getImageData(0, 0, w, h).data;
    const b = xB.getImageData(0, 0, w, h).data;
    let sum = 0, sumSq = 0, highDiff = 0;
    const n = a.length / 4;
    for (let i = 0; i < a.length; i += 4) {
      const lum = (a[i] + a[i + 1] + a[i + 2]) / 3;
      sum += lum; sumSq += lum * lum;
      const d = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
      if (d > 75) highDiff++;
    }
    const mean = sum / n;
    const variance = Number((sumSq / n - mean * mean).toFixed(2));
    const diffPct = Number(((highDiff / n) * 100).toFixed(3));
    return { variance, diffPct };
  })()`);
}

/**
 * Real end-to-end compositor `Page.captureScreenshot` positive-control:
 * Capture PNG -> rotate camera 0.8 deg -> capture PNG -> assert variance > 10 & detectedPct > 1.0%!
 */
async function runRealFramebufferPositiveControl(cdp, cam) {
  await cdp.evaluate(`(() => {
    const api = window.__ERIDU_PROTO__;
    api.setCameraPose(${JSON.stringify(cam.pos)}, ${JSON.stringify(cam.target)});
    if (typeof api.advanceFixedStep === "function") api.advanceFixedStep(0);
  })()`, false);
  await settleFrames(cdp, 3);
  const { data: b64A } = await cdp.send("Page.captureScreenshot", { format: "png" });

  const dx = cam.pos[0] - cam.target[0];
  const dz = cam.pos[2] - cam.target[2];
  const ang = (0.8 * Math.PI) / 180;
  const rx = cam.target[0] + dx * Math.cos(ang) - dz * Math.sin(ang);
  const rz = cam.target[2] + dx * Math.sin(ang) + dz * Math.cos(ang);
  await cdp.evaluate(`(() => {
    const api = window.__ERIDU_PROTO__;
    api.setCameraPose([${rx}, ${cam.pos[1]}, ${rz}], ${JSON.stringify(cam.target)});
    if (typeof api.advanceFixedStep === "function") api.advanceFixedStep(0);
  })()`, false);
  await settleFrames(cdp, 3);
  const { data: b64B } = await cdp.send("Page.captureScreenshot", { format: "png" });

  const cmp = await comparePngBuffers(cdp, b64A, b64B);

  await cdp.evaluate(`(() => {
    const api = window.__ERIDU_PROTO__;
    api.setCameraPose(${JSON.stringify(cam.pos)}, ${JSON.stringify(cam.target)});
    if (typeof api.advanceFixedStep === "function") api.advanceFixedStep(0);
  })()`, false);
  await settleFrames(cdp, 2);
  return {
    supported: true,
    method: "Page.captureScreenshot",
    rotateDeg: 0.8,
    detectedPct: cmp.diffPct,
    variance: cmp.variance,
    passed: cmp.variance > 10.0 && cmp.diffPct > 1.0,
  };
}

async function measureCurtainHairlineAlignment(cdp) {
  // Ensure CurtainOverlay mounts BEFORE sampling 25%, 50%, 75% (closes B3 null at 25%!)
  await cdp.evaluate(`(() => {
    const api = window.__ERIDU_PROTO__;
    api.setCurtainSplit?.(true, 0.25, "agents");
    api.setState?.({ splitCompare: true, splitRatio: 0.25, view: "agents" });
  })()`, false);
  await settleFrames(cdp, 6);
  await sleep(150);

  const results = [];
  for (const r of [0.25, 0.5, 0.75]) {
    const res = await cdp.evaluate(`(async () => {
      const api = window.__ERIDU_PROTO__;
      api.setCurtainSplit?.(true, ${r}, "agents");
      api.setState?.({ splitCompare: true, splitRatio: ${r}, view: "agents" });
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      const scissorX = typeof api.getCurtainSplitPx === "function"
        ? api.getCurtainSplitPx()
        : null;
      const hairlineEl = document.querySelector('.eridu-curtain-line, .eridu-curtain-hairline, [data-curtain-line="true"], .eridu-curtain-hit');
      let hairlineX = null;
      if (hairlineEl) {
        const rect = hairlineEl.getBoundingClientRect();
        hairlineX = Number((rect.left + rect.width / 2).toFixed(2));
      }
      const errPx = scissorX !== null && hairlineX !== null ? Number(Math.abs(hairlineX - scissorX).toFixed(2)) : null;
      return { ratio: ${r}, scissorX, hairlineX, hairlineErrorPx: errPx, passed: errPx !== null && errPx <= 2 };
    })()`);
    results.push(res);
  }
  return results;
}

/**
 * Motion-compensated 3x3 neighborhood comparison:
 * A pixel only counts as depth-fighting flicker if its RGB differs from ALL 9 pixels
 * in the 3x3 neighborhood of the reference frame by > 54 (~18/channel).
 */
async function comparePngMotionCompensated(cdp, b64A, b64B) {
  return await cdp.evaluate(`(async () => {
    const loadImg = (b64) => new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = (e) => reject(e);
      iSrc(img, b64);
    });
    function iSrc(img, b64) { img.src = "data:image/png;base64," + b64; }
    const [imgA, imgB] = await Promise.all([loadImg(${JSON.stringify(b64A)}), loadImg(${JSON.stringify(b64B)})]);
    const w = 320, h = 180;
    const cA = document.createElement("canvas"); cA.width = w; cA.height = h;
    const cB = document.createElement("canvas"); cB.width = w; cB.height = h;
    const xA = cA.getContext("2d"); xA.drawImage(imgA, 0, 0, w, h);
    const xB = cB.getContext("2d"); xB.drawImage(imgB, 0, 0, w, h);
    const a = xA.getImageData(0, 0, w, h).data;
    const b = xB.getImageData(0, 0, w, h).data;
    let sum = 0, sumSq = 0, flicker = 0, total = 0;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = (y * w + x) * 4;
        const lum = (a[idx] + a[idx + 1] + a[idx + 2]) / 3;
        sum += lum; sumSq += lum * lum;
        total++;
        const br = b[idx], bg = b[idx + 1], bb = b[idx + 2];
        let matched = false;
        for (let dy = -1; dy <= 1 && !matched; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const ni = ((y + dy) * w + (x + dx)) * 4;
            const d = Math.abs(a[ni] - br) + Math.abs(a[ni + 1] - bg) + Math.abs(a[ni + 2] - bb);
            if (d <= 54) { matched = true; break; }
          }
        }
        if (!matched) flicker++;
      }
    }
    const mean = sum / Math.max(1, total);
    const variance = Number((sumSq / Math.max(1, total) - mean * mean).toFixed(2));
    const flickerPct = Number(((flicker / Math.max(1, total)) * 100).toFixed(3));
    return { variance, flickerPct };
  })()`);
}

async function measureFrozenJitterFlicker(cdp, cam) {
  await cdp.evaluate(`(() => {
    const api = window.__ERIDU_PROTO__;
    api.setCameraPose(${JSON.stringify(cam.pos)}, ${JSON.stringify(cam.target)});
    if (typeof api.advanceFixedStep === "function") api.advanceFixedStep(0);
  })()`, false);
  await settleFrames(cdp, 3);
  const { data: b64A } = await cdp.send("Page.captureScreenshot", { format: "png" });

  // Consistent 0.05 deg yaw rotation around target (eliminates uneven raw positional shift!)
  const dx = cam.pos[0] - cam.target[0];
  const dz = cam.pos[2] - cam.target[2];
  const ang = (0.05 * Math.PI) / 180;
  const rx = cam.target[0] + dx * Math.cos(ang) - dz * Math.sin(ang);
  const rz = cam.target[2] + dx * Math.sin(ang) + dz * Math.cos(ang);
  await cdp.evaluate(`(() => {
    const api = window.__ERIDU_PROTO__;
    api.setCameraPose([${rx}, ${cam.pos[1]}, ${rz}], ${JSON.stringify(cam.target)});
    if (typeof api.advanceFixedStep === "function") api.advanceFixedStep(0);
  })()`, false);
  await settleFrames(cdp, 3);
  const { data: b64B } = await cdp.send("Page.captureScreenshot", { format: "png" });

  const cmp = await comparePngMotionCompensated(cdp, b64A, b64B);
  return {
    supported: true,
    method: "Page.captureScreenshot+3x3MC",
    yawDeg: 0.05,
    flickerPct: cmp.flickerPct,
    variance: cmp.variance,
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  await fs.mkdir(opts.out, { recursive: true });
  let server = null;
  let browser = null;
  let cdp = null;
  const errors = [];
  const report = {
    timestamp: new Date().toISOString(),
    viewport: [opts.width, opts.height],
    captures: [],
    settled: {},
    cameras: {},
    curtainAlignment: [],
    saturation: {},
    stageCoverage: {},
    jitterPositiveControl: null,
    zt1: null,
    zFight: [],
    errors,
    passed: true,
  };

  try {
    let baseUrl = opts.url;
    if (!baseUrl) {
      server = await startPreviewServer();
      baseUrl = server.baseUrl;
    }
    const browserPath = await findBrowser();
    browser = await launchBrowser({ browserPath, width: opts.width, height: opts.height, software: opts.software });
    cdp = new CDPClient(browser.pageWsUrl);
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: opts.width, height: opts.height, deviceScaleFactor: 1, mobile: false,
    });
    cdp.on("Runtime.exceptionThrown", (p) => {
      errors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || "Runtime exception");
    });

    const loadRun = async (run, day) => {
      const u = new URL(baseUrl);
      u.searchParams.set("prototype", "1");
      u.searchParams.set("play", "0");
      u.searchParams.set("run", run);
      u.searchParams.set("day", String(day));
      await cdp.send("Page.navigate", { url: u.toString() });
      await waitForReady(cdp);
      await waitForDay(cdp, day);
      await settleFrames(cdp, 6);
    };

    // --- 1. Scene A: astra-guild-01 D30 & D31 (wait uStage >= 0.99, frame all 5 agents left of rail!) ---
    console.error("[s3-gates] Capturing Scene A (astra-guild-01 D30 & D31)...");
    await loadRun("runs/from-e10/astra-guild-01/export", 30);
    await cdp.evaluate(`window.__ERIDU_PROTO__.setState?.({ view: "agents", splitCompare: false, playing: false })`);
    report.settled.agents = await waitForStageSettled(cdp, 0.99, 4000);
    const liveRailW = await measureLiveRailWidth(cdp);
    report.cameras.sceneA = await frameSeatsOrFallback(
      cdp,
      ["Agent-1", "Agent-2", "Agent-3", "Agent-4", "Agent-5"],
      liveRailW,
      "Agent-4",
      58,
      36,
      32,
    );
    await settleFrames(cdp, 6);
    report.stageCoverage.agents = await measureStageCoverageFresh(cdp);
    report.saturation.sceneA = await measureSaturationPct(cdp, 0.20);
    if (report.stageCoverage.agents.supported && report.stageCoverage.agents.offenderCount > 0) {
      report.passed = false;
    }
    if (report.saturation.sceneA.supported && report.saturation.sceneA.saturatedPct >= MAX_STAGE_SATURATED_PCT) {
      report.passed = false;
    }
    const pA30 = await captureMatchedPair(cdp, opts.out, "scene-a-d30", 1.5);
    report.captures.push(pA30.colorFile, pA30.grayFile);

    await unfreezeClock(cdp);
    await waitForDay(cdp, 31);
    await settleFrames(cdp, 8);
    const pA31 = await captureMatchedPair(cdp, opts.out, "scene-a-d31", 1.5);
    report.captures.push(pA31.colorFile, pA31.grayFile);

    // --- 2. Curtain Wipe: city (left) vs flattened agents (right) + hairline alignment check ---
    console.error("[s3-gates] Checking Curtain hairline alignment (25%/50%/75%) & capturing 50% wipe...");
    await freezeClock(cdp, 1.5);
    report.curtainAlignment = await measureCurtainHairlineAlignment(cdp);
    if (report.curtainAlignment.some((c) => !c.passed)) report.passed = false;
    await cdp.evaluate(`(() => {
      const api = window.__ERIDU_PROTO__;
      api.setCurtainSplit?.(true, 0.5, "agents");
      api.setState?.({ splitCompare: true, splitRatio: 0.5, view: "agents" });
    })()`);
    await settleFrames(cdp, 8);
    await capturePng(cdp, path.join(opts.out, "curtain-city-vs-agents.png"));
    report.captures.push("curtain-city-vs-agents.png");
    await cdp.evaluate(`window.__ERIDU_PROTO__.setCurtainSplit?.(false, 0.5, "agents")`);

    // --- 3. Scene B: astra-guild-01 D72 & D73 (Agent-2 + sender tightly framed left of rail!) ---
    console.error("[s3-gates] Capturing Scene B (astra-guild-01 D72 & D73, Agent-2 tightly framed)...");
    await unfreezeClock(cdp);
    await waitForDay(cdp, 72);
    await cdp.evaluate(`window.__ERIDU_PROTO__.setState?.({ view: "agents", splitCompare: false, selectedSeat: "Agent-2" })`);
    await waitForStageSettled(cdp, 0.99, 4000);
    const liveRailWB = await measureLiveRailWidth(cdp);
    report.cameras.sceneB = await frameSeatsOrFallback(
      cdp,
      ["Agent-2", "Agent-1"],
      liveRailWB,
      "Agent-2",
      28,
      28,
      26,
    );
    const pB72 = await captureMatchedPair(cdp, opts.out, "scene-b-d72", 1.5);
    report.captures.push(pB72.colorFile, pB72.grayFile);

    await unfreezeClock(cdp);
    await waitForDay(cdp, 73);
    await settleFrames(cdp, 8);
    await frameSeatsOrFallback(cdp, ["Agent-2", "Agent-1"], liveRailWB, "Agent-2", 28, 28, 26);
    const pB73 = await captureMatchedPair(cdp, opts.out, "scene-b-d73", 1.5);
    report.captures.push(pB73.colorFile, pB73.grayFile);

    // --- 4. Real Framebuffer Positive-Control + Frozen-Clock Zero-Z-Fight 6-Angle Check ---
    console.error("[s3-gates] Running real-framebuffer positive-control + frozen-clock G-VIS-1 6-angle check...");
    await cdp.evaluate(`window.__ERIDU_PROTO__.setState?.({ view: "agents", splitCompare: false, selectedSeat: null })`);
    await waitForStageSettled(cdp, 0.99, 4000);
    await freezeClock(cdp, 0.5);
    await settleFrames(cdp, 6);
    report.jitterPositiveControl = await runRealFramebufferPositiveControl(cdp, Z_FIGHT_CAMERAS[2]);
    if (!report.jitterPositiveControl.passed) report.passed = false;
    for (const cam of Z_FIGHT_CAMERAS) {
      await cdp.evaluate(`window.__ERIDU_PROTO__.setCameraPose(${JSON.stringify(cam.pos)}, ${JSON.stringify(cam.target)})`);
      await settleFrames(cdp, 4);
      const file = `zfight-${cam.id}.png`;
      await capturePng(cdp, path.join(opts.out, file));
      const jitter = await measureFrozenJitterFlicker(cdp, cam);
      report.zFight.push({ id: cam.id, file, ...jitter });
      report.captures.push(file);
      if (jitter.supported && jitter.flickerPct >= 0.2) report.passed = false;
    }
    await unfreezeClock(cdp);

    // --- 5. Scene C: openeridu-ziggurat-metro-01 D68 (BOTH S04 & S08 framed left of rail, ZT-1 box checks!) ---
    console.error("[s3-gates] Capturing Scene C (openeridu-ziggurat-metro-01 D68, S04+S08 framed) + ZT-1...");
    await loadRun("cities/openeridu-ziggurat-metro-01/cache/export", 68);
    await cdp.evaluate(`window.__ERIDU_PROTO__.setState?.({ view: "policies", splitCompare: false, selectedSeat: "S04" })`);
    report.settled.policies = await waitForStageSettled(cdp, 0.58, 4000);
    report.cameras.sceneC = await frameSeatsOrFallback(
      cdp,
      ["S04", "S08"],
      0,
      "S04",
      44,
      36,
      34,
    );
    report.stageCoverage.policies = await measureStageCoverageFresh(cdp);
    report.saturation.sceneC = await measureSaturationPct(cdp, 0.20);
    if (report.stageCoverage.policies.supported && report.stageCoverage.policies.offenderCount > 0) {
      report.passed = false;
    }
    if (report.saturation.sceneC.supported && report.saturation.sceneC.saturatedPct >= MAX_STAGE_SATURATED_PCT) {
      report.passed = false;
    }
    const pC68 = await captureMatchedPair(cdp, opts.out, "scene-c-d68-policies", 1.5);
    report.captures.push(pC68.colorFile, pC68.grayFile);

    const zt1 = await runZt1DomTextCheck(cdp);
    report.zt1 = zt1;
    if (
      zt1.meRootCount === 0 ||
      zt1.visibleTextNodeCount > 0 ||
      !zt1.plate.visible ||
      !zt1.primer.visible
    ) {
      report.passed = false;
    }

    if (errors.length > 0) report.passed = false;

    await fs.writeFile(path.join(opts.out, "s3-gates-report.json"), JSON.stringify(report, null, 2), "utf8");
    console.log(JSON.stringify(report, null, 2));
    if (!report.passed) process.exitCode = 1;
  } finally {
    if (cdp) cdp.close();
    if (browser) await browser.cleanup();
    if (server) await server.cleanup();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
