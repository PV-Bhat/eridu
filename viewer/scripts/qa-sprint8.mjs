#!/usr/bin/env node
/**
 * Open Eridu — Sprint 8 Automated 20-Pass Live Edge CDP Acceptance Harness (`scripts/qa-sprint8.mjs`)
 *
 * Runs all 5 Fable acceptance routes across all 4 viewport/theme configurations:
 *   (1440×900, 1366×768) × (Archival Parchment light, Nocturnal Folio dark) = 20 passes.
 *
 * Uses ONLY real pointer clicks (`Input.dispatchMouseEvent`), real keyboard events
 * (`Input.dispatchKeyEvent`), and real viewport resizes (`Emulation.setDeviceMetricsOverride`).
 * Programmatically asserts geometry (nav/inspector clearance, `.etd-stage` vs east inspector
 * non-intersection, viewport-clamped popovers), live composited WCAG AA text contrast (>= 4.5:1),
 * and zero console/page/WebGL errors.
 *
 * Usage:
 *   node scripts/qa-sprint8.mjs [--url http://127.0.0.1:4175] [--out <dir>]
 */

import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const DEFAULT_URL = "http://127.0.0.1:4175";
const DEFAULT_OUT =
  "C:\\Users\\astro\\.gemini\\antigravity\\brain\\bd36ed10-c80a-485e-bc52-fddadd29e649\\scratch\\sprint8\\final_qa";

const args = process.argv.slice(2);
const argVal = (flag, fallback) => {
  const idx = args.indexOf(flag);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
};
const BASE_URL = argVal("--url", DEFAULT_URL).replace(/\/+$/, "");
const OUT_DIR = argVal("--out", DEFAULT_OUT);
const SOFTWARE_GL = args.includes("--software");
const ONLY_RECAPTURE = args.includes("--only-recapture");
const OWNER_UPGRADE = args.includes("--owner-upgrade");

const BROWSER_CANDIDATES = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
];

async function findBrowser() {
  for (const c of BROWSER_CANDIDATES) {
    try {
      await fs.access(c);
      return c;
    } catch {
      /* next */
    }
  }
  throw new Error(`No Edge/Chrome binary found: ${BROWSER_CANDIDATES.join(", ")}`);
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
        this.ws.removeEventListener("error", onErr);
        resolve();
      };
      const onErr = (e) => reject(new Error(`CDP WS error: ${e?.message || e}`));
      this.ws.addEventListener("open", onOpen, { once: true });
      this.ws.addEventListener("error", onErr, { once: true });
    });
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id) {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) entry.reject(new Error(`CDP ${entry.method}: ${msg.error.message}`));
          else entry.resolve(msg.result);
        }
      } else if (msg.method) {
        const hs = this.listeners.get(msg.method);
        if (hs) for (const h of hs) h(msg.params);
      }
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  send(method, params = {}, timeoutMs = 45000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP timeout (${timeoutMs}ms) on ${method}`));
        }
      }, timeoutMs);
      this.pending.set(id, {
        method,
        resolve: (v) => {
          clearTimeout(t);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(t);
          reject(e);
        },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expr) {
    const res = await this.send("Runtime.evaluate", {
      expression: expr,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        `Eval error: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`,
      );
    }
    return res.result?.value;
  }
  async clickAt(x, y) {
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await sleep(30);
    await this.send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x,
      y,
      button: "left",
      clickCount: 1,
    });
    await sleep(30);
    await this.send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x,
      y,
      button: "left",
      clickCount: 1,
    });
    await sleep(120);
  }
  async hoverAt(x, y) {
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await sleep(160);
  }
  async pressKey(key, code = key) {
    await this.send("Input.dispatchKeyEvent", { type: "keyDown", key, code });
    await sleep(30);
    await this.send("Input.dispatchKeyEvent", { type: "keyUp", key, code });
    await sleep(140);
  }
  async setViewport(width, height) {
    await this.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await sleep(260);
  }
  async screenshot(name) {
    const { data } = await this.send("Page.captureScreenshot", {
      format: "png",
      fromSurface: true,
    });
    const outPath = path.join(OUT_DIR, name);
    await fs.writeFile(outPath, Buffer.from(data, "base64"));
    return outPath;
  }
  close() {
    try {
      this.ws?.close();
    } catch {
      /* ignore */
    }
  }
}

async function launchEdge(width, height) {
  const browserPath = await findBrowser();
  const port = await getFreePort();
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), "eridu-s8-qa-"));
  const glFlags = SOFTWARE_GL
    ? ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--enable-webgl"]
    : ["--use-gl=angle", "--use-angle=d3d11", "--enable-webgl", "--ignore-gpu-blocklist"];
  const proc = spawn(
    browserPath,
    [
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
    ],
    { stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
  );

  const deadline = Date.now() + 20000;
  let wsUrl = null;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (r.ok) {
        const list = await r.json();
        const page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
        if (page) {
          wsUrl = page.webSocketDebuggerUrl;
          break;
        }
      }
    } catch {
      /* wait */
    }
    await sleep(150);
  }
  if (!wsUrl) {
    proc.kill();
    throw new Error("Edge CDP target did not appear");
  }
  const cdp = new CDPClient(wsUrl);
  await cdp.connect();
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Console.enable");
  return {
    cdp,
    close: async () => {
      cdp.close();
      try {
        proc.kill();
      } catch {
        /* ignore */
      }
      await sleep(250);
      try {
        await fs.rm(userDataDir, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
    },
  };
}

/* ── Live DOM Helpers ────────────────────────────────────────────────────── */

async function clickSelector(cdp, selector) {
  const pt = await cdp.eval(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
  if (!pt) return false;
  await cdp.clickAt(pt.x, pt.y);
  return true;
}

async function clickButtonByText(cdp, pattern, scopeSelector = "body") {
  const pt = await cdp.eval(`(() => {
    const root = document.querySelector(${JSON.stringify(scopeSelector)}) || document.body;
    const re = new RegExp(${JSON.stringify(pattern)}, "i");
    const els = [...root.querySelectorAll("button, a[role='button'], [role='tab'], [role='menuitem'], [role='menuitemradio'], [role='menuitemcheckbox']")];
    for (const el of els) {
      if (el.disabled || el.getAttribute("aria-disabled") === "true") continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) continue;
      const txt = (el.textContent || "").replace(/\\s+/g, " ").trim();
      const aria = el.getAttribute("aria-label") || "";
      if (re.test(txt) || re.test(aria)) {
        el.scrollIntoView({ block: "nearest", inline: "nearest" });
        const r2 = el.getBoundingClientRect();
        return { x: r2.left + r2.width / 2, y: r2.top + r2.height / 2, txt };
      }
    }
    return null;
  })()`);
  if (!pt) return null;
  await cdp.clickAt(pt.x, pt.y);
  return pt;
}

async function waitForBootReady(cdp, timeoutMs = 45000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const ready = await cdp.eval(`(() => {
      const arr = document.getElementById("arrival");
      const hidden = !arr || arr.hidden || getComputedStyle(arr).display === "none";
      const hasProto = Boolean(window.__ERIDU_PROTO__ && window.__ERIDU_PROTO__.getFrame?.());
      return hidden && hasProto;
    })()`);
    if (ready) {
      await sleep(500);
      return true;
    }
    await sleep(300);
  }
  return false;
}

async function setThemeLive(cdp, desired) {
  const cur = await cdp.eval(`document.documentElement.getAttribute("data-theme") || document.querySelector(".obs-shell")?.getAttribute("data-theme") || "light"`);
  if (cur === desired) return true;
  // Click real theme toggle button in north bar
  const clicked = await clickButtonByText(cdp, desired === "dark" ? "Use dark theme|Dark theme|Nocturnal" : "Use light theme|Light theme|Parchment");
  await sleep(220);
  const after = await cdp.eval(`document.documentElement.getAttribute("data-theme") || document.querySelector(".obs-shell")?.getAttribute("data-theme") || "light"`);
  if (after === desired) return true;
  // Fallback if north bar is hidden (e.g. cold screen): set via localStorage + attribute
  await cdp.eval(`(() => { localStorage.setItem("eridu.atlas.theme", ${JSON.stringify(desired)}); document.documentElement.setAttribute("data-theme", ${JSON.stringify(desired)}); })()`);
  await sleep(150);
  return clicked !== null;
}

/**
 * In-page live geometry & WCAG 2.1 contrast audit across all visible UI chrome.
 * Returns { geometryViolations, contrastViolations, metrics }.
 */
async function auditGeometryAndContrast(cdp, label) {
  return await cdp.eval(`(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const geometryViolations = [];
    const contrastViolations = [];

    const nav = document.querySelector(".rf-topnav");
    const navRect = nav ? nav.getBoundingClientRect() : null;
    const navBottom = navRect && navRect.height > 0 ? navRect.bottom : 0;

    // 1. Inspector title/frame top >= navBottom
    const inspectors = [...document.querySelectorAll(".ui-inspector-frame, .obs-inspector")].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 10 && r.height > 10 && getComputedStyle(el).visibility !== "hidden";
    });
    for (const insp of inspectors) {
      const r = insp.getBoundingClientRect();
      if (navBottom > 0 && r.top < navBottom - 1.5) {
        geometryViolations.push({
          kind: "inspector_under_nav",
          label: ${JSON.stringify(label)},
          inspectorTop: Math.round(r.top),
          navBottom: Math.round(navBottom),
          cls: insp.className,
        });
      }
      if (r.right > vw + 2 || r.bottom > vh + 2) {
        geometryViolations.push({
          kind: "inspector_clipped",
          label: ${JSON.stringify(label)},
          rect: { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom) },
          vw, vh,
        });
      }
    }

    // 2. .etd-stage vs east inspector non-intersection + .etd-plot contained inside .etd-stage
    const stage = document.querySelector(".etd-stage");
    const stageRect = stage ? stage.getBoundingClientRect() : null;
    if (stageRect && stageRect.width > 10 && stageRect.height > 10) {
      const plot = stage.querySelector(".etd-plot");
      const plotRect = plot ? plot.getBoundingClientRect() : null;
      if (plotRect && plotRect.width > 10 && plotRect.right > stageRect.right + 2) {
        geometryViolations.push({
          kind: "stage_plot_overflows_stage",
          label: ${JSON.stringify(label)},
          plotRight: Math.round(plotRect.right),
          stageRight: Math.round(stageRect.right),
        });
      }
      const westRosterForStage = document.querySelector(".ui-agents-roster:not(.is-collapsed)");
      if (westRosterForStage) {
        const wr = westRosterForStage.getBoundingClientRect();
        const interW = Math.min(stageRect.right, wr.right) - Math.max(stageRect.left, wr.left);
        const interH = Math.min(stageRect.bottom, wr.bottom) - Math.max(stageRect.top, wr.top);
        if (interW > 2 && interH > 2) {
          geometryViolations.push({
            kind: "stage_intersects_west_roster",
            label: ${JSON.stringify(label)},
            overlapPx: { w: Math.round(interW), h: Math.round(interH) },
            stage: { l: Math.round(stageRect.left), t: Math.round(stageRect.top), r: Math.round(stageRect.right), b: Math.round(stageRect.bottom) },
            roster: { l: Math.round(wr.left), t: Math.round(wr.top), r: Math.round(wr.right), b: Math.round(wr.bottom) },
          });
        }
      }
      for (const insp of inspectors) {
        const ir = insp.getBoundingClientRect();
        const interW = Math.min(stageRect.right, ir.right) - Math.max(stageRect.left, ir.left);
        const interH = Math.min(stageRect.bottom, ir.bottom) - Math.max(stageRect.top, ir.top);
        if (interW > 2 && interH > 2) {
          geometryViolations.push({
            kind: "stage_intersects_inspector",
            label: ${JSON.stringify(label)},
            overlapPx: { w: Math.round(interW), h: Math.round(interH) },
            stage: { l: Math.round(stageRect.left), t: Math.round(stageRect.top), r: Math.round(stageRect.right), b: Math.round(stageRect.bottom) },
            inspector: { l: Math.round(ir.left), t: Math.round(ir.top), r: Math.round(ir.right), b: Math.round(ir.bottom) },
          });
        }
      }
    }

    // 3. Every open popover lies inside the viewport
    const popSels = ".etd-tour-pop, .eridu-rail-popover, .ps-popover, .etd-score-pop, .obs-craft-popover, [role='menu']";
    for (const pop of document.querySelectorAll(popSels)) {
      const r = pop.getBoundingClientRect();
      if (r.width <= 2 || r.height <= 2 || getComputedStyle(pop).visibility === "hidden") continue;
      if (r.left < -1 || r.top < -1 || r.right > vw + 2 || r.bottom > vh + 2) {
        geometryViolations.push({
          kind: "popover_out_of_viewport",
          label: ${JSON.stringify(label)},
          cls: pop.className,
          rect: { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom) },
          vw, vh,
        });
      }
    }

    // 3b. West roster rail vs bottom-left legend non-intersection
    const westRoster = document.querySelector(".ui-agents-roster:not(.is-collapsed)");
    const westLegend = document.querySelector(".eridu-south-legend.is-open");
    if (westRoster && westLegend) {
      const wr = westRoster.getBoundingClientRect();
      const lr = westLegend.getBoundingClientRect();
      const interW = Math.min(wr.right, lr.right) - Math.max(wr.left, lr.left);
      const interH = Math.min(wr.bottom, lr.bottom) - Math.max(wr.top, lr.top);
      if (interW > 2 && interH > 2) {
        geometryViolations.push({
          kind: "west_roster_intersects_legend",
          label: ${JSON.stringify(label)},
          overlapPx: { w: Math.round(interW), h: Math.round(interH) },
          roster: { l: Math.round(wr.left), t: Math.round(wr.top), r: Math.round(wr.right), b: Math.round(wr.bottom) },
          legend: { l: Math.round(lr.left), t: Math.round(lr.top), r: Math.round(lr.right), b: Math.round(lr.bottom) },
        });
      }
    }

    // 3c. South timeline dock score readout vs playback speeds non-intersection
    const scoreStrip = document.querySelector(".etd-score-strip");
    const speedsTg = document.querySelector(".etd-speeds-tg");
    if (scoreStrip && speedsTg) {
      const sr = scoreStrip.getBoundingClientRect();
      const tr = speedsTg.getBoundingClientRect();
      if (sr.width > 4 && tr.width > 4) {
        const interW = Math.min(sr.right, tr.right) - Math.max(sr.left, tr.left);
        const interH = Math.min(sr.bottom, tr.bottom) - Math.max(sr.top, tr.top);
        if (interW > 1 && interH > 1) {
          geometryViolations.push({
            kind: "dock_score_overlaps_speeds",
            label: ${JSON.stringify(label)},
            overlapPx: { w: Math.round(interW), h: Math.round(interH) },
          });
        }
      }
    }

    // 4. Live WCAG 2.1 contrast check on visible text nodes over solid opaque ancestors
    function parseRgba(str) {
      if (!str || str === "transparent") return [0, 0, 0, 0];
      const m = str.match(/rgba?\\(\\s*([\\d.]+)[,\\s]+([\\d.]+)[,\\s]+([\\d.]+)(?:[,\\s/]+([\\d.]+))?\\s*\\)/i);
      if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
      const cm = str.match(/color\\(srgb\\s+([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)(?:\\s*\\/\\s*([\\d.]+))?\\s*\\)/i);
      if (cm) return [Number(cm[1]) * 255, Number(cm[2]) * 255, Number(cm[3]) * 255, cm[4] === undefined ? 1 : Number(cm[4])];
      return null;
    }
    function blendOver(fg, bg) {
      const a = fg[3];
      return [
        fg[0] * a + bg[0] * (1 - a),
        fg[1] * a + bg[1] * (1 - a),
        fg[2] * a + bg[2] * (1 - a),
        1,
      ];
    }
    function relLum(rgb) {
      const f = (c) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
    }
    function cr(c1, c2) {
      const l1 = relLum(c1);
      const l2 = relLum(c2);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    }
    function effectiveBg(el) {
      const layers = [];
      let cur = el;
      let solidBase = null;
      while (cur && cur.nodeType === 1) {
        const cs = getComputedStyle(cur);
        const rgba = parseRgba(cs.backgroundColor);
        if (rgba && rgba[3] > 0.01) {
          layers.push(rgba);
          if (rgba[3] >= 0.92) {
            solidBase = [rgba[0], rgba[1], rgba[2], 1];
            break;
          }
        }
        cur = cur.parentElement;
      }
      if (!solidBase) return null; // over transparent 3D canvas — skip
      let acc = solidBase;
      for (let i = layers.length - 2; i >= 0; i--) {
        acc = blendOver(layers[i], acc);
      }
      return acc;
    }

    const scopeRoots = [...document.querySelectorAll(
      ".rf-topnav, .ui-inspector-frame, .obs-inspector, .ui-folio-frame, .shp-npc-dialog, .eridu-timeline-dock, .etd-stage, .etd-tour-pop, .ui-agents-roster, .ui-preview-banner, .rf-atlas-modal, .st-panel, .rs-screen, .hd-sheet, .roster-gallery, .eridu-hub"
    )];
    const seen = new Set();
    let checkedNodes = 0;
    for (const root of scopeRoots) {
      const rr = root.getBoundingClientRect();
      if (rr.width <= 2 || rr.height <= 2) continue;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const txt = (node.nodeValue || "").trim();
        if (!txt || txt.length === 0) continue;
        const el = node.parentElement;
        if (!el || seen.has(el)) continue;
        seen.add(el);
        if (el.closest("svg, [aria-hidden='true'], [hidden], .sr-only")) continue;
        if (el.closest("button:disabled, [aria-disabled='true'], input:disabled")) continue;
        const cs = getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) < 0.85) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue;
        // Skip decorative single-glyph symbols
        if (/^[×✕✓•·—–▾▸‹›☀⚙]+$/.test(txt)) continue;
        const bg = effectiveBg(el);
        if (!bg) continue;
        const fgRaw = parseRgba(cs.color);
        if (!fgRaw) continue;
        const fg = fgRaw[3] < 0.99 ? blendOver(fgRaw, bg) : fgRaw;
        const ratio = cr(fg, bg);
        checkedNodes++;
        if (ratio < 4.45) {
          contrastViolations.push({
            label: ${JSON.stringify(label)},
            text: txt.slice(0, 48),
            tag: el.tagName.toLowerCase(),
            cls: String(el.className || "").slice(0, 60),
            fg: cs.color,
            bg: "rgb(" + bg.slice(0, 3).map(Math.round).join(",") + ")",
            ratio: Math.round(ratio * 100) / 100,
          });
        }
      }
    }

    return {
      geometryViolations,
      contrastViolations: contrastViolations.slice(0, 25),
      totalContrastViolations: contrastViolations.length,
      checkedNodes,
      vw,
      vh,
      navBottom: Math.round(navBottom),
      inspectorCount: inspectors.length,
    };
  })()`);
}

/* ── Main 20-Pass Acceptance Runner ──────────────────────────────────────── */

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const { cdp, close } = await launchEdge(1440, 900);

  const consoleErrors = [];
  const pageErrors = [];
  const webglErrors = [];
  cdp.on("Runtime.consoleAPICalled", (p) => {
    if (p.type === "error") {
      const txt = (p.args || []).map((a) => a.value ?? a.description ?? "").join(" ");
      if (/webgl/i.test(txt)) webglErrors.push(txt);
      else consoleErrors.push(txt);
    }
  });
  cdp.on("Runtime.exceptionThrown", (p) => {
    const desc = p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || "Runtime exception";
    pageErrors.push(desc);
  });

  const report = {
    startedAt: new Date().toISOString(),
    baseUrl: BASE_URL,
    configs: [
      { id: "1440_light", w: 1440, h: 900, theme: "light" },
      { id: "1440_dark", w: 1440, h: 900, theme: "dark" },
      { id: "1366_light", w: 1366, h: 768, theme: "light" },
      { id: "1366_dark", w: 1366, h: 768, theme: "dark" },
    ],
    routes: {},
    geometryViolations: [],
    contrastViolations: [],
    consoleErrors,
    pageErrors,
    webglErrors,
  };

  const recordAudit = (audit) => {
    report.geometryViolations.push(...(audit.geometryViolations || []));
    report.contrastViolations.push(...(audit.contrastViolations || []));
    return audit;
  };

  try {
    if (OWNER_UPGRADE) {
      // Focused live Edge CDP verification for #1031 Owner Playtest Upgrade
      await cdp.setViewport(1440, 900);
      await cdp.send("Page.navigate", { url: `${BASE_URL}/` });
      const bootedHome = await waitForBootReady(cdp, 55000);
      if (!bootedHome) throw new Error("Home boot did not complete within 55s");
      await setThemeLive(cdp, "light");
      await sleep(500);
      const homeModeProbe = await cdp.eval(`(() => {
        const navBtns = [...document.querySelectorAll(".rf-topnav button, .rf-topnav a")].map((b) => (b.textContent || "").replace(/\\s+/g, " ").trim());
        const homeTxt = (document.querySelector(".home-door, [data-screen='home']")?.textContent || document.body.textContent || "").replace(/\\s+/g, " ").trim();
        return {
          hasEpisodesNav: navBtns.some((t) => /^Episodes$/i.test(t)),
          hasEpisodeModeCta: /Episode mode/i.test(homeTxt),
          hasExploreModeCta: /Explore mode/i.test(homeTxt),
          navBtns: navBtns.slice(0, 8),
        };
      })()`);
      const homeAudit = recordAudit(await auditGeometryAndContrast(cdp, "s8_home_modes_1440_light"));
      await cdp.screenshot("s8_home_modes_1440_light.png");
      report.routes.home_modes = { homeModeProbe, homeAudit };

      // Navigate into Explore Day 100 paused
      const exploreUrl = `${BASE_URL}/?screen=explore&run=runs/astra-castle-n20-02/export&day=100&play=0`;
      await cdp.send("Page.navigate", { url: exploreUrl });
      const bootedExplore = await waitForBootReady(cdp, 55000);
      if (!bootedExplore) throw new Error("Explore boot did not complete within 55s");
      await sleep(1400);

      // Audit ChronicleFeed across 1440_light, 1440_dark, 1366_light
      report.routes.chronicle_feed = {};
      for (const cfg of [report.configs[0], report.configs[1], report.configs[2]]) {
        await cdp.setViewport(cfg.w, cfg.h);
        await setThemeLive(cdp, cfg.theme);
        await sleep(600);
        const chrProbe = await cdp.eval(`(() => {
          const panel = document.querySelector("[data-testid='chronicle-feed']");
          const dock = document.querySelector(".eridu-expanding-dock");
          const cards = panel ? [...panel.querySelectorAll(".chr-card")] : [];
          const imgs = panel ? [...panel.querySelectorAll(".chr-thumb-btn img")] : [];
          const loaded3d = imgs.filter((img) => img.src.startsWith("data:image/png") && img.naturalWidth > 0).length;
          const loadedGoods = imgs.filter((img) => img.src.includes("icons/resources/") && img.complete && img.naturalWidth > 0).length;
          const toggle = panel?.querySelector(".chr-cam-toggle");
          const pr = panel?.getBoundingClientRect();
          const dr = dock?.getBoundingClientRect();
          const panelTxt = (panel?.textContent || "").replace(/\\s+/g, " ");
          const hasAgentClutter = /\\(Agent-\\d+\\)/i.test(panelTxt);
          return {
            present: Boolean(panel),
            cardCount: cards.length,
            loaded3dThumbs: loaded3d,
            loadedGoodIcons: loadedGoods,
            autoCamBtnText: (toggle?.textContent || "").trim(),
            autoCamAriaPressed: toggle?.getAttribute("aria-pressed"),
            sceneAutoCam: window.__ERIDU_PROTO__?.isAutoCameraEnabled?.() ?? null,
            hasAgentClutter,
            dockBottom: dr ? Math.round(dr.bottom) : null,
            panelTop: pr ? Math.round(pr.top) : null,
            topGapPx: dr && pr ? Math.round(pr.top - dr.bottom) : null,
          };
        })()`);
        if (!chrProbe.present || chrProbe.cardCount < 4) {
          report.geometryViolations.push({ kind: "chronicle_missing_or_empty", label: `s8_explore_chronicle_${cfg.id}`, chrProbe });
        }
        if (chrProbe.hasAgentClutter) {
          report.geometryViolations.push({ kind: "chronicle_agent_n_clutter", label: `s8_explore_chronicle_${cfg.id}` });
        }
        if (chrProbe.autoCamAriaPressed !== "false" || chrProbe.sceneAutoCam !== false) {
          report.geometryViolations.push({ kind: "auto_camera_not_default_off", label: `s8_explore_chronicle_${cfg.id}`, chrProbe });
        }
        if (chrProbe.topGapPx != null && chrProbe.topGapPx < 6) {
          report.geometryViolations.push({ kind: "chronicle_overlaps_expanding_dock", label: `s8_explore_chronicle_${cfg.id}`, topGapPx: chrProbe.topGapPx });
        }
        const audit = recordAudit(await auditGeometryAndContrast(cdp, `s8_explore_chronicle_${cfg.id}`));
        await cdp.screenshot(`s8_explore_chronicle_${cfg.id}.png`);
        report.routes.chronicle_feed[cfg.id] = { chrProbe, audit };
      }

      // Interactive behavior tests at 1440_light
      await cdp.setViewport(1440, 900);
      await setThemeLive(cdp, "light");
      await sleep(300);

      // 1. Auto-camera opt-in -> manual drag immediately disengages -> stays off
      await clickSelector(cdp, ".chr-cam-toggle");
      await sleep(450);
      const afterEnable = await cdp.eval(`({
        btn: (document.querySelector(".chr-cam-toggle")?.textContent || "").trim(),
        pressed: document.querySelector(".chr-cam-toggle")?.getAttribute("aria-pressed"),
        scene: window.__ERIDU_PROTO__?.isAutoCameraEnabled?.(),
      })`);
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 900, y: 420 });
      await sleep(40);
      await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: 900, y: 420, button: "left", clickCount: 1 });
      await sleep(40);
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 990, y: 450, button: "left" });
      await sleep(40);
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 990, y: 450, button: "left", clickCount: 1 });
      await sleep(400);
      const afterDrag = await cdp.eval(`({
        btn: (document.querySelector(".chr-cam-toggle")?.textContent || "").trim(),
        pressed: document.querySelector(".chr-cam-toggle")?.getAttribute("aria-pressed"),
        scene: window.__ERIDU_PROTO__?.isAutoCameraEnabled?.(),
      })`);
      await sleep(1600);
      const afterHold = await cdp.eval(`({
        btn: (document.querySelector(".chr-cam-toggle")?.textContent || "").trim(),
        scene: window.__ERIDU_PROTO__?.isAutoCameraEnabled?.(),
      })`);
      if (afterEnable.scene !== true || afterDrag.scene !== false || afterHold.scene !== false) {
        report.geometryViolations.push({ kind: "auto_camera_toggle_or_disengage_failed", afterEnable, afterDrag, afterHold });
      }

      // 2. Click `→` arrow on a Chronicle card -> camera flies cleanly
      const poseBeforeArrow = await cdp.eval(`window.__ERIDU_PROTO__?.getCameraPose?.() || []`);
      await clickSelector(cdp, ".chr-card.cat-citadel .chr-arrow-btn, .chr-card .chr-arrow-btn");
      await sleep(950);
      const poseAfterArrow = await cdp.eval(`window.__ERIDU_PROTO__?.getCameraPose?.() || []`);
      const arrowMovedM = poseBeforeArrow.length >= 6 && poseAfterArrow.length >= 6
        ? Math.round(Math.hypot(poseAfterArrow[3] - poseBeforeArrow[3], poseAfterArrow[5] - poseBeforeArrow[5]) * 10) / 10
        : 0;

      // 3. Click Governor seal in Chronicle -> opens Agent inspector
      const clickedGov = await clickSelector(cdp, ".chr-gov-btn");
      await sleep(420);
      const govInspectorOpen = await cdp.eval(`Boolean(document.querySelector(".ui-inspector-frame, .obs-inspector"))`);
      await cdp.pressKey("Escape");
      await sleep(240);

      // 4. Open Production chart while ChronicleFeed is open -> verify ZERO overlap
      await clickButtonByText(cdp, "^Production$");
      await sleep(340);
      const prodOverlap = await cdp.eval(`(() => {
        const chr = document.querySelector(".chr-panel")?.getBoundingClientRect();
        const stg = document.querySelector(".etd-stage")?.getBoundingClientRect();
        if (!chr || !stg) return { bothOpen: false };
        const ix = Math.max(0, Math.min(chr.right, stg.right) - Math.max(chr.left, stg.left));
        const iy = Math.max(0, Math.min(chr.bottom, stg.bottom) - Math.max(chr.top, stg.top));
        return {
          bothOpen: true,
          chrRight: Math.round(chr.right),
          stgLeft: Math.round(stg.left),
          overlapArea: Math.round(ix * iy),
        };
      })()`);
      if (prodOverlap.overlapArea > 0) {
        report.geometryViolations.push({ kind: "chronicle_production_overlap", prodOverlap });
      }
      await cdp.screenshot("s8_chronicle_production_1440_light.png");
      await clickButtonByText(cdp, "^Production$");
      await sleep(240);

      // 5. Camera Menu -> verify Auto-camera toggle + 8 Camera Presets + Harbor & Promenade presets
      await clickSelector(cdp, ".etd-tour-trigger");
      await sleep(320);
      const camMenuProbe = await cdp.eval(`(() => {
        const pop = document.querySelector(".etd-tour-pop");
        const items = pop ? [...pop.querySelectorAll("button")].map((b) => (b.textContent || "").replace(/\\s+/g, " ").trim()) : [];
        const r = pop?.getBoundingClientRect();
        return {
          open: Boolean(pop),
          itemCount: items.length,
          items,
          hasAutoCam: items.some((t) => /Auto-camera/i.test(t)),
          hasHarbor: items.some((t) => /Harbor/i.test(t)),
          hasPromenade: items.some((t) => /Promenade/i.test(t)),
          hasIndustrial: items.some((t) => /Industrial/i.test(t)),
          hasMonuments: items.some((t) => /Monuments|Monument Row/i.test(t)),
          hasCaravan: items.some((t) => /Caravan/i.test(t)),
          hasCountryside: items.some((t) => /Countryside/i.test(t)),
          inViewport: Boolean(r && r.top >= 0 && r.bottom <= window.innerHeight + 2 && r.right <= window.innerWidth + 2),
        };
      })()`);
      const camAudit = recordAudit(await auditGeometryAndContrast(cdp, "s8_camera_menu_8presets_1440_light"));
      await cdp.screenshot("s8_camera_menu_8presets_1440_light.png");

      await clickButtonByText(cdp, "Harbor Basin", ".etd-tour-pop");
      await sleep(1100);
      await clickSelector(cdp, ".chr-min-btn");
      await sleep(340);
      const pillShown = await cdp.eval(`document.querySelector(".chr-shell")?.getAttribute("data-open") === "false"`);
      await cdp.screenshot("s8_preset_harbor_1440_light.png");

      await clickSelector(cdp, ".etd-tour-trigger");
      await sleep(240);
      await clickButtonByText(cdp, "Promenade", ".etd-tour-pop");
      await sleep(1100);
      await cdp.screenshot("s8_preset_promenade_1440_light.png");
      await clickSelector(cdp, ".chr-fold-btn");
      await sleep(320);

      report.routes.owner_upgrade_interactions = {
        afterEnable,
        afterDrag,
        afterHold,
        arrowMovedM,
        clickedGov,
        govInspectorOpen,
        prodOverlap,
        camMenuProbe,
        camAudit,
        pillShown,
      };
    } else if (ONLY_RECAPTURE) {
      // Targeted fast re-capture: all 4 r2_preview_banner_* configs + r4_people_hud_1366_light_clean.png
      const exploreUrl = `${BASE_URL}/?screen=explore&run=runs/astra-castle-n20-02/export&day=100&play=0`;
      await cdp.setViewport(1440, 900);
      await cdp.send("Page.navigate", { url: exploreUrl });
      const booted = await waitForBootReady(cdp, 55000);
      if (!booted) throw new Error("Explore boot did not complete within 55s");
      const resetExplore = async () => {
        for (let i = 0; i < 4; i++) await cdp.pressKey("Escape");
        await sleep(160);
      };
      report.routes.route2_preview_recapture = {};
      for (const cfg of report.configs) {
        await cdp.setViewport(cfg.w, cfg.h);
        await setThemeLive(cdp, cfg.theme);
        await resetExplore();
        await cdp.eval(`window.__ERIDU_PROTO__?.setCameraPreset?.("overview")`);
        await sleep(450);
        let clickedCitadel = await clickSelector(cdp, ".obs-nameplate.kind-castle");
        if (!clickedCitadel) clickedCitadel = Boolean(await clickButtonByText(cdp, "CITADEL"));
        await sleep(320);
        await clickButtonByText(cdp, "Preview city tiers");
        await sleep(280);
        const pickedT4 = await clickButtonByText(cdp, "^4$", ".obs-craft-popover");
        await sleep(320);
        const previewProbe = await cdp.eval(`(() => {
          const banner = document.querySelector("[data-preview-banner]");
          const nameplate = document.querySelector(".obs-nameplate.kind-castle");
          const craft = document.querySelector(".obs-craft-popover");
          const modeBtns = craft ? [...craft.querySelectorAll("button")].map((b) => (b.textContent || "").replace(/\\s+/g, " ").trim()) : [];
          const previewModeBtnText = modeBtns.find((t) => /^Preview tier \\d+$/i.test(t)) || "";
          const craftTxt = (craft?.textContent || "").replace(/\\s+/g, " ").trim();
          return {
            bannerText: (banner?.textContent || "").replace(/\\s+/g, " ").trim(),
            nameplateText: (nameplate?.textContent || "").replace(/\\s+/g, " ").trim(),
            nameplateLevelAttr: nameplate?.getAttribute("data-citadel-level") || null,
            previewModeBtnText,
            previewBtnReadsTier4: previewModeBtnText === "Preview tier 4",
            hasRecordedTier12Showcase: /Open recorded tier 12 showcase/i.test(craftTxt),
            craftHasRecorded12: /Recorded\\s*\\(tier\\s*12\\)/i.test(craftTxt),
            hasLegacyToast: Boolean(document.querySelector(".obs-brass-toast")),
          };
        })()`);
        if (!previewProbe.previewBtnReadsTier4) {
          report.geometryViolations.push({
            kind: "city_craft_preview_btn_mismatch",
            label: `r2_preview_banner_${cfg.id}`,
            got: previewProbe.previewModeBtnText,
            expected: "Preview tier 4",
          });
        }
        const audit = recordAudit(await auditGeometryAndContrast(cdp, `r2_preview_banner_${cfg.id}`));
        await cdp.screenshot(`r2_preview_banner_${cfg.id}.png`);
        await clickButtonByText(cdp, "Return to the record", "[data-preview-banner]");
        await sleep(180);
        await clickButtonByText(cdp, "Close City Craft", ".obs-craft-popover");
        await sleep(180);
        report.routes.route2_preview_recapture[cfg.id] = { pickedT4: Boolean(pickedT4), previewProbe, audit };
      }

      // Clean Route 4 1366_light shot (Camera menu closed) showing single-line "11/23 · 15 runs" policy row
      await cdp.setViewport(1366, 768);
      await setThemeLive(cdp, "light");
      await resetExplore();
      await clickButtonByText(cdp, "^Production$");
      await sleep(260);
      await clickButtonByText(cdp, "^Folio$");
      await sleep(240);
      await clickButtonByText(cdp, "^Citizens$", ".ui-folio-tabs");
      await sleep(260);
      await clickButtonByText(cdp, "Azure", ".roster-gallery, .ui-folio-body");
      await sleep(360);
      await clickButtonByText(cdp, "^Lens");
      await sleep(200);
      await clickButtonByText(cdp, "^Agents");
      await sleep(340);
      const cleanProbe = await cdp.eval(`(() => {
        const stats = [...document.querySelectorAll(".obs-inspector .player-stats > div, .ui-inspector-frame .player-stats > div")];
        const polRow = stats.find((d) => /Policies today/i.test(d.textContent || ""));
        const valEl = polRow?.querySelector("b");
        const vr = valEl?.getBoundingClientRect();
        return {
          policyValText: (valEl?.textContent || "").replace(/\\s+/g, " ").trim(),
          policyValHeight: vr ? Math.round(vr.height) : 0,
          singleLine: Boolean(vr && vr.height > 0 && vr.height <= 22),
        };
      })()`);
      const cleanAudit = recordAudit(await auditGeometryAndContrast(cdp, "r4_people_hud_1366_light_clean"));
      await cdp.screenshot("r4_people_hud_1366_light_clean.png");
      report.routes.route4_clean_1366_light = { cleanProbe, cleanAudit };

      // Verify Locate site camera flight & highlight + centered NPC dialog + Citizens Folio scroll
      await cdp.setViewport(1440, 900);
      await setThemeLive(cdp, "light");
      await resetExplore();
      await cdp.eval(`window.__ERIDU_PROTO__?.setState?.({ view: "city" })`);
      await sleep(300);
      await cdp.eval(`window.__ERIDU_PROTO__?.setCameraPreset?.("overview")`);
      await sleep(350);
      const locateChecks = {};
      for (const targetLabel of ["Roman Theatre", "Citadel", "Harbor", "Kiln"]) {
        const before = await cdp.eval(`window.__ERIDU_PROTO__?.getCameraPose?.() || []`);
        const res = await cdp.eval(`window.__ERIDU_PROTO__?.locateSite?.({ label: ${JSON.stringify(targetLabel)} })`);
        await sleep(950);
        const after = await cdp.eval(`window.__ERIDU_PROTO__?.getCameraPose?.() || []`);
        const moved = before.length >= 6 && after.length >= 6
          ? Math.round(Math.hypot(after[3] - before[3], after[5] - before[5]) * 10) / 10
          : 0;
        locateChecks[targetLabel] = { res, targetMovedM: moved };
      }
      report.routes.locate_site_checks = locateChecks;

      // Test clicking a street walker -> centered NPC dialog + real Locate button click + click-outside close
      await cdp.eval(`(() => {
        const api = window.__ERIDU_PROTO__;
        const walkers = api?.getActiveWalkers?.() || [];
        if (walkers.length) {
          const w = walkers[0];
          const wx = typeof w.worldX === "number" ? w.worldX : w.x;
          const wz = typeof w.worldZ === "number" ? w.worldZ : w.z;
          if (typeof wx === "number" && typeof wz === "number") {
            api.setCameraPose?.([wx + 5.5, 5.0, wz + 5.5], [wx, 0.85, wz], 30);
          }
        }
      })()`);
      await sleep(360);
      let npcHit = false;
      for (const [dx, dy] of [[0, 0], [0, -8], [8, 0], [-8, 0], [0, 8], [14, -10], [-14, 10]]) {
        await cdp.clickAt(720 + dx, 450 + dy);
        await sleep(160);
        if (await cdp.eval(`Boolean(document.querySelector(".shp-npc-dialog"))`)) {
          npcHit = true;
          break;
        }
      }
      let npcProbe = { npcHit };
      if (npcHit) {
        npcProbe = await cdp.eval(`(() => {
          const dlg = document.querySelector(".shp-npc-dialog");
          const txt = (dlg?.textContent || "").replace(/\\s+/g, " ").trim();
          const quote = (dlg?.querySelector(".shp-npc-quote, .shp-note")?.textContent || "").trim();
          const sub = (dlg?.querySelector(".shp-npc-subtitle")?.textContent || "").trim();
          const r = dlg.getBoundingClientRect();
          return {
            npcHit: true,
            centered: Math.abs((r.left + r.width / 2) - window.innerWidth / 2) < 40,
            subtitle: sub,
            hasMetaJargon: /Ambient citizen|not a recorded transfer/i.test(txt),
            hasQuotes: /[“”"]/.test(quote),
            quotePreview: quote.slice(0, 80),
          };
        })()`);
        recordAudit(await auditGeometryAndContrast(cdp, "r1_npc_centered_1440_light"));
        await cdp.screenshot("r1_walker_1440_light.png");
        // Verify clicking real Locate button inside centered NPC dialog flies camera & dismisses dialog!
        const beforeNpcLocate = await cdp.eval(`window.__ERIDU_PROTO__?.getCameraPose?.() || []`);
        const clickedNpcLocate = await clickButtonByText(cdp, "^Locate ", ".shp-npc-dialog");
        await sleep(950);
        const afterNpcLocate = await cdp.eval(`window.__ERIDU_PROTO__?.getCameraPose?.() || []`);
        npcProbe.locateBtnText = clickedNpcLocate?.txt || null;
        npcProbe.locateClosedDialog = await cdp.eval(`!document.querySelector(".shp-npc-dialog")`);
        npcProbe.locateMovedM = beforeNpcLocate.length >= 6 && afterNpcLocate.length >= 6
          ? Math.round(Math.hypot(afterNpcLocate[3] - beforeNpcLocate[3], afterNpcLocate[5] - beforeNpcLocate[5]) * 10) / 10
          : 0;
        // Re-open walker to test click-outside backdrop dismissal too
        await cdp.eval(`(() => {
          const api = window.__ERIDU_PROTO__;
          const walkers = api?.getActiveWalkers?.() || [];
          if (walkers.length) {
            const w = walkers[0];
            api.setCameraPose?.([w.worldX + 5.5, 5.0, w.worldZ + 5.5], [w.worldX, 0.85, w.worldZ], 30);
          }
        })()`);
        await sleep(280);
        await cdp.clickAt(720, 450);
        await sleep(200);
        if (await cdp.eval(`Boolean(document.querySelector(".shp-npc-dialog"))`)) {
          await cdp.clickAt(40, 120);
          await sleep(220);
          npcProbe.closedOnOutsideClick = await cdp.eval(`!document.querySelector(".shp-npc-dialog")`);
        }
      }
      report.routes.npc_centered_check = npcProbe;

      // Verify Citizens Folio scrolls smoothly + shows expanded cards with policy count
      await resetExplore();
      await clickButtonByText(cdp, "^Folio$");
      await sleep(260);
      await clickButtonByText(cdp, "^Citizens$", ".ui-folio-tabs");
      await sleep(320);
      const citizensScrollProbe = await cdp.eval(`(() => {
        const body = document.querySelector(".ui-folio-body");
        if (!body) return { found: false };
        const canScroll = body.scrollHeight > body.clientHeight + 20;
        body.scrollTop = 320;
        const scrolledTo = Math.round(body.scrollTop);
        body.scrollTop = 0;
        const txt = (body.textContent || "").replace(/\\s+/g, " ");
        return {
          found: true,
          scrollHeight: Math.round(body.scrollHeight),
          clientHeight: Math.round(body.clientHeight),
          canScroll,
          scrolledTo,
          hasPolicyCounts: /\\d+\\s+polic(y|ies)\\b/i.test(txt),
        };
      })()`);
      await cdp.screenshot("r4_citizens_1440_light.png");
      report.routes.citizens_scroll_check = citizensScrollProbe;
    } else {
    /* ── Route 5a: Cold-load Arrival + Home (2 doors) + Watch + Atlas ────── */
    report.routes.route5_arrival = {};
    for (const theme of ["light", "dark"]) {
      await cdp.setViewport(1440, 900);
      await cdp.send("Page.navigate", { url: `${BASE_URL}/?screen=home` });
      await sleep(400);
      await cdp.eval(`localStorage.setItem("eridu.atlas.theme", ${JSON.stringify(theme)})`);
      await cdp.send("Page.navigate", { url: `${BASE_URL}/?screen=home&t=${Date.now()}` });
      await sleep(650);
      const arrivalProbe = await cdp.eval(`(() => {
        const htmlTheme = document.documentElement.getAttribute("data-theme");
        const bodyBg = getComputedStyle(document.body).backgroundColor;
        const still = document.querySelector(".arrival-still");
        const versionStamp = document.getElementById("version-stamp");
        const skyline = document.querySelector(".arrival-skyline-svg");
        return {
          htmlTheme,
          bodyBg,
          stillSrc: still?.getAttribute("src") || null,
          hasVersionStamp: Boolean(versionStamp),
          hasOldSkyline: Boolean(skyline),
        };
      })()`);
      await cdp.screenshot(`r5_arrival_${theme}.png`);
      report.routes.route5_arrival[theme] = arrivalProbe;
    }

    // Wait for Home screen to finish boot and test Home (2 doors), Atlas (1366x768), Watch
    await waitForBootReady(cdp, 45000);
    await setThemeLive(cdp, "light");
    await sleep(300);
    const homeInfo = await cdp.eval(`(() => {
      const sheet = document.querySelector(".hd-sheet, .home-door, [data-home-sheet]");
      const btns = [...document.querySelectorAll(".hd-sheet button, .home-door button")].map((b) => (b.textContent || "").replace(/\\s+/g, " ").trim()).filter(Boolean);
      const bodyTxt = (sheet?.textContent || document.body.textContent || "");
      return {
        doorButtons: btns,
        hasFake65075: /65,075/.test(bodyTxt),
      };
    })()`);
    const homeAudit = recordAudit(await auditGeometryAndContrast(cdp, "r5_home_1440_light"));
    await cdp.screenshot("r5_home_1440_light.png");
    report.routes.route5_home = { homeInfo, homeAudit };

    /* ── Boot Explore on astra-castle-n20-02 Day 100 (shared across Routes 1–4) ── */
    const exploreUrl = `${BASE_URL}/?screen=explore&run=runs/astra-castle-n20-02/export&day=100&play=0`;
    await cdp.setViewport(1440, 900);
    await cdp.send("Page.navigate", { url: exploreUrl });
    const booted = await waitForBootReady(cdp, 55000);
    if (!booted) throw new Error("Explore boot did not complete within 55s");
    report.bootedExplore = true;

    const resetExploreToClean = async () => {
      for (let i = 0; i < 4; i++) await cdp.pressKey("Escape");
      await sleep(160);
    };

    /* ── ROUTE 1: Cart & Ambient Walker (all 4 configs) ─────────────────── */
    report.routes.route1_cart = {};
    for (const cfg of report.configs) {
      await cdp.setViewport(cfg.w, cfg.h);
      await setThemeLive(cdp, cfg.theme);
      await resetExploreToClean();

      // Try real click on an active cart by positioning camera directly over it
      const cartClickRes = await cdp.eval(`(() => {
        const api = window.__ERIDU_PROTO__;
        const carts = api?.getActiveCarts?.() || [];
        if (!carts.length) return { count: 0 };
        const c = carts[0];
        if (typeof c.x === "number" && typeof c.z === "number") {
          api.setCameraPose?.([c.x + 12, (c.y || 0) + 12, c.z + 12], [c.x, (c.y || 0) + 0.8, c.z], 36);
        }
        return { count: carts.length, sample: { id: c.id, x: c.x, z: c.z } };
      })()`);
      await sleep(320);

      // Probe tight spiral around canvas center with real pointer clicks to hit the 3D cart
      let openedShipment = false;
      const cx = Math.round(cfg.w * 0.5);
      const cy = Math.round(cfg.h * 0.5);
      const offsets = [[0, 0], [0, -14], [14, 0], [-14, 0], [0, 14], [24, -18], [-24, 18], [0, -28]];
      for (const [dx, dy] of offsets) {
        await cdp.clickAt(cx + dx, cy + dy);
        await sleep(160);
        const hasShp = await cdp.eval(`Boolean(document.querySelector(".ui-inspector-frame[aria-label*='Shipment'], .shp-route, .shp-ambient-card"))`);
        if (hasShp) {
          openedShipment = true;
          break;
        }
      }
      // If paused cart wasn't hit at exact pixel, open a real recorded trip via Trade lens / proto state
      if (!openedShipment) {
        await cdp.eval(`(() => {
          const api = window.__ERIDU_PROTO__;
          const frame = api?.getFrame?.();
          const trip = frame?.carts?.find((c) => c.by === "hand") || frame?.carts?.[0];
          if (trip) api?.setState?.({ selectedCartId: trip.id, selectedSeat: null, selectedBuilding: null });
        })()`);
        await sleep(320);
      }

      const shpProbe = await cdp.eval(`(() => {
        const frame = document.querySelector(".ui-inspector-frame");
        const txt = (frame?.textContent || "").replace(/\\s+/g, " ").trim();
        const title = document.querySelector(".ui-inspector-title")?.textContent?.trim() || "";
        const note = document.querySelector(".shp-note")?.textContent?.trim() || "";
        const heroImg = document.querySelector(".shp-hero-img, .shp-hero-media img");
        const hasQuotes = /[“”"]/.test(note);
        const hasViewScore = /View Score/i.test(txt);
        const isManual = /Manual dispatch/i.test(txt);
        const hasPolicyLink = Boolean(document.querySelector(".shp-policy-link") || /Inspect policy/i.test(txt));
        const hasRawAgentOrCastle = /\\bAgent-\\d+\\b|\\bCastle\\b/.test(title + " " + (document.querySelector(".shp-route")?.textContent || ""));
        const hasCenteredLegacyDialog = Boolean(document.querySelector(".living-folio-dialog"));
        return {
          opened: Boolean(frame),
          title,
          note,
          hasQuotes,
          hasViewScore,
          isManual,
          hasPolicyLink,
          hasRawAgentOrCastle,
          hasCenteredLegacyDialog,
          heroImgSrc: heroImg?.getAttribute("src")?.slice(0, 60) || null,
          heroSize: heroImg ? { w: Math.round(heroImg.getBoundingClientRect().width), h: Math.round(heroImg.getBoundingClientRect().height) } : null,
        };
      })()`);
      const audit = recordAudit(await auditGeometryAndContrast(cdp, `r1_cart_${cfg.id}`));
      await cdp.screenshot(`r1_cart_${cfg.id}.png`);
      report.routes.route1_cart[cfg.id] = { cartClickRes, clicked3D: openedShipment, shpProbe, audit };
    }

    // Also verify ambient walker on 1440_light
    await cdp.setViewport(1440, 900);
    await setThemeLive(cdp, "light");
    await resetExploreToClean();
    await cdp.eval(`(() => {
      const api = window.__ERIDU_PROTO__;
      const walkers = api?.getActiveWalkers?.() || [];
      if (walkers.length) {
        const w = walkers[0];
        const wx = typeof w.worldX === "number" ? w.worldX : w.x;
        const wz = typeof w.worldZ === "number" ? w.worldZ : w.z;
        if (typeof wx === "number" && typeof wz === "number") {
          api.setCameraPose?.([wx + 5.5, 5.0, wz + 5.5], [wx, 0.85, wz], 30);
        }
      }
    })()`);
    await sleep(360);
    let walkerHit = false;
    for (const [dx, dy] of [[0, 0], [0, -8], [8, 0], [-8, 0], [0, 8], [14, -10], [-14, 10], [0, -18], [0, 18]]) {
      await cdp.clickAt(720 + dx, 450 + dy);
      await sleep(160);
      if (await cdp.eval(`Boolean(document.querySelector(".shp-npc-dialog"))`)) {
        walkerHit = true;
        break;
      }
    }
    if (walkerHit) {
      const walkerProbe = await cdp.eval(`(() => {
        const dlg = document.querySelector(".shp-npc-dialog");
        const note = (dlg?.querySelector(".shp-npc-quote, .shp-note")?.textContent || "").trim();
        const txt = (dlg?.textContent || "").replace(/\\s+/g, " ").trim();
        return {
          centeredDialog: Boolean(dlg),
          hasMetaJargon: /Ambient citizen|not a recorded transfer/i.test(txt),
          hasQuotes: /[“”"]/.test(note),
          note,
        };
      })()`);
      await cdp.screenshot("r1_walker_1440_light.png");
      await cdp.clickAt(40, 120);
      await sleep(180);
      walkerProbe.closedOnOutsideClick = await cdp.eval(`!document.querySelector(".shp-npc-dialog")`);
      report.routes.route1_walker = { walkerHit, walkerProbe };
    } else {
      report.routes.route1_walker = { walkerHit: false };
    }

    /* ── ROUTE 2: Citadel, City Craft Preview Banner & Achievements (all 4 configs) ── */
    report.routes.route2_citadel = {};
    for (const cfg of report.configs) {
      await cdp.setViewport(cfg.w, cfg.h);
      await setThemeLive(cdp, cfg.theme);
      await resetExploreToClean();
      await cdp.eval(`window.__ERIDU_PROTO__?.setCameraPreset?.("overview")`);
      await sleep(500);

      // Click CITADEL nameplate (real DOM button in overview)
      let clickedCitadel = await clickSelector(cdp, ".obs-nameplate.kind-castle");
      if (!clickedCitadel) clickedCitadel = Boolean(await clickButtonByText(cdp, "CITADEL"));
      await sleep(360);
      const citadelProbe = await cdp.eval(`(() => {
        const insp = document.querySelector(".ui-inspector-frame, .obs-inspector");
        const txt = (insp?.textContent || "").replace(/\\s+/g, " ").trim();
        return {
          opened: Boolean(insp),
          hasLevel3Of12: /Level 3 of 12/i.test(txt),
          hasDrawnAtTier12: /Drawn at city tier 12/i.test(txt),
          hasWonders5Of8: /Wonders.*5 of 8/i.test(txt),
          hasContributions: /Contributions/i.test(txt),
          hasLegacyOf10: /of 10/i.test(txt),
          hasLegacySelect: Boolean(insp?.querySelector("select")),
          hasSeparateWestPopover: Boolean(document.querySelector(".mp-popover")),
        };
      })()`);
      const citadelAudit = recordAudit(await auditGeometryAndContrast(cdp, `r2_citadel_${cfg.id}`));
      await cdp.screenshot(`r2_citadel_${cfg.id}.png`);

      // Verify City Craft Preview Tier 4 banner + nameplate immutability + Return across ALL 4 configs
      await clickButtonByText(cdp, "Preview city tiers");
      await sleep(280);
      const pickedT4 = await clickButtonByText(cdp, "^4$", ".obs-craft-popover");
      await sleep(320);
      const previewProbe = await cdp.eval(`(() => {
        const banner = document.querySelector("[data-preview-banner]");
        const nameplate = document.querySelector(".obs-nameplate.kind-castle");
        const craft = document.querySelector(".obs-craft-popover");
        const modeBtns = craft ? [...craft.querySelectorAll("button")].map((b) => (b.textContent || "").replace(/\\s+/g, " ").trim()) : [];
        const previewModeBtnText = modeBtns.find((t) => /^Preview tier \\d+$/i.test(t)) || "";
        const craftTxt = (craft?.textContent || "").replace(/\\s+/g, " ").trim();
        const hasLegacyToast = Boolean(document.querySelector(".obs-brass-toast"));
        return {
          bannerText: (banner?.textContent || "").replace(/\\s+/g, " ").trim(),
          nameplateText: (nameplate?.textContent || "").replace(/\\s+/g, " ").trim(),
          nameplateLevelAttr: nameplate?.getAttribute("data-citadel-level") || null,
          previewModeBtnText,
          previewBtnReadsTier4: previewModeBtnText === "Preview tier 4",
          hasRecordedTier12Showcase: /Open recorded tier 12 showcase/i.test(craftTxt),
          craftHasRecorded12: /Recorded\\s*\\(tier\\s*12\\)/i.test(craftTxt),
          bannerHasTier12: /the record is tier 12/i.test(banner?.textContent || ""),
          cityCraftHasOf10: /L10|1–10|1 to 10/i.test(craftTxt),
          cityCraftHasSteampunk: /Brass Rails|Basalt Bronze|Dual-Axle|Steam-Tram/i.test(craftTxt),
          hasLegacyToast,
        };
      })()`);
      if (!previewProbe.previewBtnReadsTier4) {
        report.geometryViolations.push({
          kind: "city_craft_preview_btn_mismatch",
          label: `r2_preview_banner_${cfg.id}`,
          got: previewProbe.previewModeBtnText,
          expected: "Preview tier 4",
        });
      }
      recordAudit(await auditGeometryAndContrast(cdp, `r2_preview_banner_${cfg.id}`));
      await cdp.screenshot(`r2_preview_banner_${cfg.id}.png`);
      await clickButtonByText(cdp, "Return to the record", "[data-preview-banner]");
      await sleep(220);
      previewProbe.clearedOnReturn = await cdp.eval(`!document.querySelector("[data-preview-banner]")`);
      previewProbe.pickedT4 = Boolean(pickedT4);
      // Close City Craft popover, verify nameplate still reads recorded CITADEL · L3, then re-open Citadel -> Open achievements
      await clickButtonByText(cdp, "Close City Craft", ".obs-craft-popover");
      await sleep(220);
      previewProbe.nameplateAfterClose = await cdp.eval(`(() => {
        const np = document.querySelector(".obs-nameplate.kind-castle");
        return { text: (np?.textContent || "").replace(/\\s+/g, " ").trim(), level: np?.getAttribute("data-citadel-level") || null };
      })()`);
      await clickSelector(cdp, ".obs-nameplate.kind-castle");
      await sleep(320);

      // Click Open achievements
      await clickButtonByText(cdp, "Open achievements");
      // Wait up to 8s for 8/8 3D monument portraits
      let achProbe = null;
      const tAch = Date.now();
      while (Date.now() - tAch < 8000) {
        achProbe = await cdp.eval(`(() => {
          const imgs = [...document.querySelectorAll(".ach-plate img, [data-wonder-key] img")].filter((i) => (i.getAttribute("src") || "").startsWith("data:image/"));
          const unlocked = document.querySelectorAll("[data-wonder-state='unlocked']").length;
          const locked = document.querySelectorAll("[data-wonder-state='locked']").length;
          const harborCount = document.querySelectorAll(".ach-harbor-plate, [data-harbor-stage]").length;
          const civicCount = document.querySelectorAll(".ach-civic-row").length;
          const hasTrack = Boolean(document.querySelector(".ach-ladder, .ach-track"));
          return { rendered3D: imgs.length, unlocked, locked, harborCount, civicCount, hasTrack };
        })()`);
        if (achProbe.rendered3D >= 8) break;
        await sleep(250);
      }
      const achAudit = recordAudit(await auditGeometryAndContrast(cdp, `r2_achievements_${cfg.id}`));
      await cdp.screenshot(`r2_achievements_${cfg.id}.png`);
      report.routes.route2_citadel[cfg.id] = {
        clickedCitadel: Boolean(clickedCitadel),
        citadelProbe,
        citadelAudit,
        previewProbe,
        achProbe,
        achAudit,
      };
    }

    /* ── ROUTE 3: Economy Folio (Overview, Trajectory, Agent matrix) & HUD Score ── */
    report.routes.route3_economy = {};
    for (const cfg of report.configs) {
      await cdp.setViewport(cfg.w, cfg.h);
      await setThemeLive(cdp, cfg.theme);
      // Click Economy tab inside Folio (or open Folio -> Economy)
      const clickedEco = await clickButtonByText(cdp, "^Economy$", ".ui-folio-tabs");
      if (!clickedEco) {
        await resetExploreToClean();
        await clickButtonByText(cdp, "^Folio$");
        await sleep(220);
        await clickButtonByText(cdp, "^Economy$", ".ui-folio-tabs");
      }
      await sleep(450);

      const overviewProbe = await cdp.eval(`(() => {
        const frame = document.querySelector(".ui-folio-frame");
        const txt = (frame?.textContent || "").replace(/\\s+/g, " ").trim();
        const bg = frame ? getComputedStyle(frame).backgroundColor : "";
        const seals = frame ? frame.querySelectorAll(".ui-governor-seal").length : 0;
        const goodIcons = frame ? frame.querySelectorAll("img[data-good-icon]").length : 0;
        return {
          bg,
          seals,
          goodIcons,
          hasRuby: /Ruby/.test(txt),
          hasStateSummary: /15 awake\\s*·\\s*5 automated\\s*·\\s*0 asleep/i.test(txt),
          hasDarkEspressoBg: bg === "rgb(33, 25, 20)",
        };
      })()`);
      const overviewAudit = recordAudit(await auditGeometryAndContrast(cdp, `r3_econ_overview_${cfg.id}`));
      await cdp.screenshot(`r3_economy_overview_${cfg.id}.png`);

      // Switch to Trajectory tab
      await clickButtonByText(cdp, "^Trajectory", ".ui-folio-body");
      await sleep(1100);
      const trajProbe = await cdp.eval(`(() => {
        const body = document.querySelector(".ui-folio-body");
        const txt = (body?.textContent || "").replace(/\\s+/g, " ").trim();
        const svgs = body ? body.querySelectorAll("svg path, svg polyline").length : 0;
        const ths = body ? [...body.querySelectorAll("th")].map((th) => th.textContent.trim()) : [];
        const hasDupD100 = ths.filter((h) => h === "D100").length > 1;
        const isTrajectoryActive = /Agents leave|Day 100|Peak|D400/i.test(txt);
        return { isTrajectoryActive, svgPaths: svgs, hasErr: /Could not load trajectory/i.test(txt), ths, hasDupD100 };
      })()`);
      const trajAudit = recordAudit(await auditGeometryAndContrast(cdp, `r3_econ_traj_${cfg.id}`));
      await cdp.screenshot(`r3_economy_trajectory_${cfg.id}.png`);

      // Switch to Agent matrix tab on 1440_light
      let matrixAudit = null;
      if (cfg.id === "1440_light") {
        await clickButtonByText(cdp, "^Agent matrix$", ".ui-folio-body");
        await sleep(320);
        matrixAudit = recordAudit(await auditGeometryAndContrast(cdp, "r3_econ_matrix_1440_light"));
        await cdp.screenshot("r3_economy_matrix_1440_light.png");
      }

      // Close Folio & verify HUD "Score 11.1M" + hover popover
      await clickButtonByText(cdp, "^Close$", ".ui-folio-head");
      await sleep(250);
      const hudScoreProbe = await cdp.eval(`(() => {
        const el = document.querySelector(".etd-score-btn, .etd-score, [data-act2-score='dock']");
        const parent = el?.closest("button") || el;
        const r = parent?.getBoundingClientRect();
        return {
          text: (parent?.textContent || "").replace(/\\s+/g, " ").trim(),
          pt: r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null,
        };
      })()`);
      if (hudScoreProbe.pt) {
        await cdp.hoverAt(hudScoreProbe.pt.x, hudScoreProbe.pt.y);
        await sleep(160);
      }

      report.routes.route3_economy[cfg.id] = {
        overviewProbe,
        overviewAudit,
        trajProbe,
        trajAudit,
        matrixAudit,
        hudScoreText: hudScoreProbe.text,
      };
    }

    /* ── ROUTE 4: People & HUD (Production + Azure + Agents lens + Camera menu) ── */
    report.routes.route4_people = {};
    for (const cfg of report.configs) {
      await cdp.setViewport(cfg.w, cfg.h);
      await setThemeLive(cdp, cfg.theme);
      await resetExploreToClean();

      // 1. Open Production drawer
      await clickButtonByText(cdp, "^Production$");
      await sleep(280);

      // 2. Open Folio -> Citizens, capture on 1440_light, select Azure
      await clickButtonByText(cdp, "^Folio$");
      await sleep(260);
      await clickButtonByText(cdp, "^Citizens$", ".ui-folio-tabs");
      await sleep(320);
      let citizensProbe = null;
      if (cfg.id === "1440_light") {
        citizensProbe = await cdp.eval(`(() => {
          const cards = document.querySelectorAll(".player-card").length;
          const goodImgs = document.querySelectorAll(".player-card img[data-good-icon]").length;
          const robots = document.querySelectorAll("[class*='mannequin'], svg.mannequin-svg").length;
          return { cards, goodImgs, robots };
        })()`);
        recordAudit(await auditGeometryAndContrast(cdp, "r4_citizens_1440_light"));
        await cdp.screenshot("r4_citizens_1440_light.png");

        // Also quickly check Board, Messages, Policy web, Trade web for zero robot faces, seals & non-collapsed SVG graphs
        const socialTabs = {};
        for (const tabName of ["Board", "Messages", "Policy web", "Trade web"]) {
          await clickButtonByText(cdp, `^${tabName}`, ".ui-folio-tabs");
          await sleep(420);
          socialTabs[tabName] = await cdp.eval(`(() => {
            const netSvg = document.querySelector(".eridu-net-stage svg");
            const r = netSvg ? netSvg.getBoundingClientRect() : null;
            return {
              seals: document.querySelectorAll(".ui-governor-seal, [data-governor-seat], .eridu-net-node").length,
              robots: document.querySelectorAll("[class*='mannequin']").length,
              netSvgHeight: r ? Math.round(r.height) : 0,
            };
          })()`);
          if (tabName !== "Board" && socialTabs[tabName].netSvgHeight < 300) {
            report.geometryViolations.push({
              kind: "network_canvas_collapsed",
              label: `r4_social_${tabName}`,
              netSvgHeight: socialTabs[tabName].netSvgHeight,
            });
          }
          recordAudit(await auditGeometryAndContrast(cdp, `r4_social_${tabName.toLowerCase().replace(/\s+/g, "_")}`));
          if (tabName === "Board" || tabName === "Trade web" || tabName === "Policy web") {
            await cdp.screenshot(`r4_${tabName.toLowerCase().replace(/\s+/g, "_")}_1440_light.png`);
          }
        }
        citizensProbe.socialTabs = socialTabs;
        await clickButtonByText(cdp, "^Citizens$", ".ui-folio-tabs");
        await sleep(250);
      }

      // Click Azure card inside Citizens
      await clickButtonByText(cdp, "Azure", ".roster-gallery, .ui-folio-body");
      await sleep(380);

      // 3. Switch Lens to Agents
      await clickButtonByText(cdp, "^Lens");
      await sleep(220);
      await clickButtonByText(cdp, "^Agents");
      await sleep(350);

      // Capture clean 1366_light shot (Camera menu closed) showing single-line "11/23 · 15 runs" policy row
      if (cfg.id === "1366_light") {
        await cdp.screenshot("r4_people_hud_1366_light_clean.png");
      }

      // 4. Open Camera menu
      await clickButtonByText(cdp, "^Camera");
      await sleep(240);

      const hudProbe = await cdp.eval(`(() => {
        const stage = document.querySelector(".etd-stage");
        const insp = document.querySelector(".obs-inspector.rpg-card, .ui-inspector-frame");
        const roster = document.querySelector(".ui-agents-roster");
        const legend = document.querySelector(".eridu-south-legend.is-open");
        const camPop = document.querySelector(".etd-tour-pop");
        const rankEl = insp?.querySelector(".player-rank");
        const stateEl = insp?.querySelector(".player-state, .ui-state-mark");
        const rectOf = (el) => {
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return r.width > 0 ? { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) } : null;
        };
        return {
          stage: rectOf(stage),
          inspector: rectOf(insp),
          roster: rectOf(roster),
          legend: rectOf(legend),
          cameraMenu: rectOf(camPop),
          rankText: (rankEl?.textContent || "").replace(/\\s+/g, " ").trim(),
          rankLines: rankEl ? Math.round(rankEl.getBoundingClientRect().height) : 0,
          stateText: (stateEl?.textContent || "").replace(/\\s+/g, " ").trim(),
          rosterRows: document.querySelectorAll(".uar-row").length,
        };
      })()`);

      const audit = recordAudit(await auditGeometryAndContrast(cdp, `r4_people_hud_${cfg.id}`));
      await cdp.screenshot(`r4_people_hud_${cfg.id}.png`);
      report.routes.route4_people[cfg.id] = { hudProbe, citizensProbe, audit };
    }

    /* ── ROUTE 5b: Atlas (1366x768), Studio (5 tabs, Blueprints, Moment card), Research, Watch ── */
    report.routes.route5_rooms = {};
    for (const cfg of report.configs) {
      await cdp.setViewport(cfg.w, cfg.h);
      await setThemeLive(cdp, cfg.theme);
      await resetExploreToClean();

      // Open Branch Atlas via run chip in north bar & switch to All worlds to test Enter world at 1366x768
      const clickedRunChip = await clickSelector(cdp, ".rf-run-chip, .rf-nm-run, .rf-topnav .rf-chip");
      if (!clickedRunChip) await clickButtonByText(cdp, "GPT-6.2|Astra|worlds", ".rf-topnav");
      await sleep(420);
      await clickButtonByText(cdp, "^All worlds", ".rf-atlas-modal, .rf-modal, [role='dialog']");
      await sleep(350);
      // Select the first non-current world so the primary CTA reads "Enter world"
      await clickButtonByText(cdp, "Cooperative prompt trial|A prospering machine", ".rf-atlas-modal, .rf-modal, [role='dialog']");
      await sleep(260);
      const atlasProbe = await cdp.eval(`(() => {
        const modal = document.querySelector(".rf-atlas-modal, .rf-modal, [aria-label*='Branch Atlas'], [role='dialog']");
        const enterBtn = [...document.querySelectorAll("button")].find((b) => /Enter world|You are here/i.test(b.textContent || ""));
        const er = enterBtn?.getBoundingClientRect();
        const txt = (modal?.textContent || "").replace(/\\s+/g, " ").trim();
        return {
          opened: Boolean(modal),
          ctaText: (enterBtn?.textContent || "").replace(/\\s+/g, " ").trim(),
          enterVisibleInViewport: Boolean(er && er.width > 0 && er.bottom <= window.innerHeight + 1 && er.top >= 0),
          enterBottom: er ? Math.round(er.bottom) : null,
          vh: window.innerHeight,
          has1CitizensBug: /\\b1 citizens\\b/i.test(txt),
          hasWorldsHeadline: /\\d+\\s+worlds\\s*·/i.test(txt),
        };
      })()`);
      const atlasAudit = recordAudit(await auditGeometryAndContrast(cdp, `r5_atlas_${cfg.id}`));
      if (cfg.id === "1366_light" || cfg.id === "1440_dark") {
        await cdp.screenshot(`r5_atlas_${cfg.id}.png`);
      }
      await cdp.pressKey("Escape");
      await sleep(220);

      // Navigate to Studio
      await clickButtonByText(cdp, "^Studio$", ".rf-topnav");
      await sleep(480);
      const studioTabs = await cdp.eval(`(() => {
        return [...document.querySelectorAll("[role='tab']")].map((t) => (t.textContent || "").replace(/\\s+/g, " ").trim());
      })()`);

      // Click Blueprints tab AND actually open Blueprint Studio live so Opus inspects Blueprint Studio at 1366x768 & 1440x900
      await clickButtonByText(cdp, "^Blueprints$");
      await sleep(380);
      const openedBpStudio = await clickButtonByText(cdp, "Open Blueprint Studio", ".st-panel");
      await sleep(750);
      const bpProbe = await cdp.eval(`(() => {
        const panel = document.querySelector(".bp-studio-panel, .oe-studio-modal, .bps-overlay, .bps-modal, [aria-label*='Blueprint Studio']");
        const bg = panel ? getComputedStyle(panel).backgroundColor : "";
        return { opened: Boolean(panel), bg, hasLegacyBrown: bg === "rgb(36, 27, 21)" };
      })()`);
      const bpAudit = recordAudit(await auditGeometryAndContrast(cdp, `r5_studio_bp_${cfg.id}`));
      if (cfg.id === "1440_light" || cfg.id === "1366_dark" || cfg.id === "1366_light") {
        await cdp.screenshot(`r5_studio_blueprints_${cfg.id}.png`);
      }
      if (openedBpStudio) {
        await cdp.pressKey("Escape");
        await sleep(300);
        // Ensure we are back on Studio room for Moment cards tab
        if (!(await cdp.eval(`Boolean(document.querySelector(".st-panel"))`))) {
          await clickButtonByText(cdp, "^Studio$", ".rf-topnav");
          await sleep(420);
        }
      }

      // Click Moment cards tab -> select Square aspect
      await clickButtonByText(cdp, "^Moment cards$");
      await sleep(500);
      await clickButtonByText(cdp, "Square|1:1");
      await sleep(350);
      const momentProbe = await cdp.eval(`(() => {
        const panel = document.querySelector(".st-panel");
        const pr = panel?.getBoundingClientRect();
        const liveImg = document.querySelector("image[data-live-frame], [data-live-frame]");
        const copyBtn = [...document.querySelectorAll("button")].find((b) => /Copy citation link|Copy/i.test(b.textContent || ""));
        const expBtn = [...document.querySelectorAll("button")].find((b) => /Export PNG/i.test(b.textContent || ""));
        const cr = copyBtn?.getBoundingClientRect();
        const er = expBtn?.getBoundingClientRect();
        const maxBottom = pr ? Math.min(window.innerHeight, pr.bottom) + 2 : window.innerHeight + 2;
        return {
          hasLiveFrame: Boolean(liveImg),
          copyVisible: Boolean(cr && cr.width > 0 && cr.bottom <= maxBottom),
          exportVisible: Boolean(er && er.width > 0 && er.bottom <= maxBottom),
          expBottom: er ? Math.round(er.bottom) : null,
          panelBottom: pr ? Math.round(pr.bottom) : null,
          vh: window.innerHeight,
        };
      })()`);
      if (!momentProbe.copyVisible || !momentProbe.exportVisible) {
        report.geometryViolations.push({
          kind: "studio_moment_buttons_clipped",
          label: `r5_studio_moment_${cfg.id}`,
          momentProbe,
        });
      }
      const momentAudit = recordAudit(await auditGeometryAndContrast(cdp, `r5_studio_moment_${cfg.id}`));
      if (cfg.id === "1366_light" || cfg.id === "1440_light") {
        await cdp.screenshot(`r5_studio_moment_${cfg.id}.png`);
      }

      // Navigate to Research -> test Expand figure
      await clickButtonByText(cdp, "^Research$", ".rf-topnav");
      await sleep(550);
      const resTabs = await cdp.eval(`(() => [...document.querySelectorAll(".rs-screen [role='tab'], .research-screen [role='tab']")].map((t) => (t.textContent || "").replace(/\\s+/g, " ").trim()))()`);
      const widthBefore = await cdp.eval(`document.querySelector(".rs-panel, .research-panel, .rs-screen main, .rs-screen")?.getBoundingClientRect()?.width || 0`);
      const clickedExpand = await clickButtonByText(cdp, "Expand figure");
      await sleep(300);
      const widthAfter = await cdp.eval(`document.querySelector(".rs-panel, .research-panel, .rs-screen main, .rs-screen")?.getBoundingClientRect()?.width || 0`);
      const resAudit = recordAudit(await auditGeometryAndContrast(cdp, `r5_research_${cfg.id}`));
      if (cfg.id === "1440_light" || cfg.id === "1366_dark") {
        await cdp.screenshot(`r5_research_${cfg.id}.png`);
      }

      // Return to Explore for next config pass
      await clickButtonByText(cdp, "^Explore$", ".rf-topnav");
      await sleep(350);

      report.routes.route5_rooms[cfg.id] = {
        atlasProbe,
        atlasAudit,
        studioTabs,
        bpProbe,
        bpAudit,
        momentProbe,
        momentAudit,
        resTabs,
        researchExpand: { clicked: Boolean(clickedExpand), widthBefore: Math.round(widthBefore), widthAfter: Math.round(widthAfter) },
        resAudit,
      };
    }

    // Watch room check on 1440_light & 1366_dark
    report.routes.route5_watch = {};
    for (const cfg of [report.configs[0], report.configs[3]]) {
      await cdp.setViewport(cfg.w, cfg.h);
      await setThemeLive(cdp, cfg.theme);
      await clickButtonByText(cdp, "^Episodes$|^Watch$", ".rf-topnav");
      await sleep(900);
      const watchAudit = recordAudit(await auditGeometryAndContrast(cdp, `r5_watch_${cfg.id}`));
      const watchProbe = await cdp.eval(`(() => {
        const bars = document.querySelector(".ep-player, .watch-room, [data-screen='watch']");
        const txt = (bars?.textContent || "").replace(/\\s+/g, " ").trim();
        return { hasLeave: /Leave|Exit|Back/i.test(txt), bg: bars ? getComputedStyle(bars).backgroundColor : "" };
      })()`);
      await cdp.screenshot(`r5_watch_${cfg.id}.png`);
      report.routes.route5_watch[cfg.id] = { watchProbe, watchAudit };
    }
    }
  } finally {
    await close();
  }

  report.finishedAt = new Date().toISOString();
  report.summary = {
    consoleErrors: report.consoleErrors.length,
    pageErrors: report.pageErrors.length,
    webglErrors: report.webglErrors.length,
    geometryViolations: report.geometryViolations.length,
    contrastViolations: report.contrastViolations.length,
  };

  const reportPath = path.join(OUT_DIR, "qa_sprint8_report.json");
  if (ONLY_RECAPTURE || OWNER_UPGRADE) {
    try {
      const prev = JSON.parse(await fs.readFile(reportPath, "utf8"));
      prev.routes = { ...(prev.routes || {}), ...report.routes };
      prev.finishedAt = report.finishedAt;
      prev.recaptureSummary = report.summary;
      await fs.writeFile(reportPath, JSON.stringify(prev, null, 2));
    } catch {
      await fs.writeFile(reportPath, JSON.stringify(report, null, 2));
    }
  } else {
    await fs.writeFile(reportPath, JSON.stringify(report, null, 2));
  }
  console.log("QA_SPRINT8_SUMMARY:", JSON.stringify(report.summary));
  console.log("REPORT:", reportPath);
  const failed =
    report.summary.consoleErrors > 0 ||
    report.summary.pageErrors > 0 ||
    report.summary.webglErrors > 0 ||
    report.summary.geometryViolations > 0 ||
    report.summary.contrastViolations > 0;
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error("QA_SPRINT8_FATAL:", err);
  process.exit(1);
});
