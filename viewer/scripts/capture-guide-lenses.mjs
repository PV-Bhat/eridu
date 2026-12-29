import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const distDir = path.join(root, "dist");
const outDir = path.join(root, "public", "guide", "lenses");
fs.mkdirSync(outDir, { recursive: true });

const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), "eridu-guide-lenses-"));
const profile = path.join(tmpBase, "edge-prof");
fs.mkdirSync(profile, { recursive: true });

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".epack": "application/octet-stream",
  ".wasm": "application/wasm",
  ".gz": "application/gzip",
};

const server = createServer((req, res) => {
  const clean = decodeURIComponent((req.url || "/").split("?")[0]);
  let filePath = path.join(distDir, clean === "/" ? "index.html" : clean);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    const htmlAlt = filePath + ".html";
    if (fs.existsSync(htmlAlt)) filePath = htmlAlt;
    else filePath = path.join(distDir, "explore.html");
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
  fs.createReadStream(filePath).pipe(res);
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let edgeProc;
function killEdge() {
  if (edgeProc && edgeProc.pid) {
    spawnSync("taskkill", ["/F", "/T", "/PID", String(edgeProc.pid)], { stdio: "ignore" });
  }
}

async function run() {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const httpPort = server.address().port;
  const cdpPort = 9348;

  edgeProc = spawn(
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    [
      "--headless=new",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-background-networking",
      "--disable-extensions",
      "--mute-audio",
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${profile}`,
      "--window-size=1280,720",
      "--force-device-scale-factor=1",
      "about:blank",
    ],
    { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] },
  );

  let wsUrl;
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
      const list = await r.json();
      const page = list.find((t) => t.type === "page");
      if (page?.webSocketDebuggerUrl) {
        wsUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch {
      // wait
    }
    await sleep(250);
  }
  if (!wsUrl) throw new Error("CDP target not found");

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve);
    ws.addEventListener("error", reject);
  });

  let nextId = 1;
  const pending = new Map();
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  });
  const cdp = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

  await cdp("Page.enable");
  await cdp("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 720,
    deviceScaleFactor: 1,
    mobile: false,
  });

  // Force crisp LIGHT / PARCHMENT mode so ownership, policies, signals, trade & score pop like Video B!
  await cdp("Page.addScriptToEvaluateOnNewDocument", {
    source: `
      try {
        localStorage.setItem("eridu.atlas.theme", "light");
        localStorage.setItem("eridu.welcome.seen", "1");
        localStorage.setItem("eridu.tutorial.dismissed", "1");
      } catch {}
    `,
  });

  const targetUrl = `http://127.0.0.1:${httpPort}/explore?run=astra-castle-n20-02&day=100&lens=city`;
  console.log("Navigating (light mode, Day 100):", targetUrl);
  await cdp("Page.navigate", { url: targetUrl });

  for (let i = 0; i < 90; i++) {
    const res = await cdp("Runtime.evaluate", {
      expression: `(() => {
        const arr = document.getElementById('arrival');
        const hidden = !arr || arr.hidden || getComputedStyle(arr).display === 'none' || Number(getComputedStyle(arr).opacity) < 0.05;
        const canvas = document.querySelector('canvas');
        return { hidden, hasCanvas: Boolean(canvas && canvas.width > 300) };
      })()`,
      returnByValue: true,
    });
    if (res.result?.value?.hidden && res.result?.value?.hasCanvas) break;
    await sleep(500);
  }
  await sleep(2400);

  // Ensure light theme & dismiss any open tutorial/welcome card cleanly
  await cdp("Runtime.evaluate", {
    expression: `(() => {
      document.documentElement.dataset.theme = "light";
      document.querySelectorAll('button').forEach(b => {
        const t = (b.textContent || '').trim().toLowerCase();
        const ar = (b.getAttribute('aria-label') || '').toLowerCase();
        if (t === 'skip' || t === 'dismiss' || ar.includes('close tutorial') || ar.includes('dismiss')) b.click();
      });
    })()`,
  });
  await sleep(600);

  const pressKey = async (key, code) => {
    await cdp("Input.dispatchKeyEvent", { type: "keyDown", key, code: code || key, text: key.length === 1 ? key : "" });
    await sleep(60);
    await cdp("Input.dispatchKeyEvent", { type: "keyUp", key, code: code || key });
    await sleep(120);
  };

  await pressKey("Escape", "Escape");
  await sleep(250);
  await pressKey("Escape", "Escape");
  await sleep(300);

  // Pause simulation playback if running so every lens frame is frozen at the exact same moment!
  const pauseIfRunning = async () => {
    await cdp("Runtime.evaluate", {
      expression: `(() => {
        const btn = document.querySelector('button[aria-label*="Pause"], button[title*="Pause"]');
        if (btn) btn.click();
      })()`,
    });
  };
  await pauseIfRunning();
  await sleep(300);

  // Lock camera on Grand Overview ('i')
  await pressKey("i", "KeyI");
  await sleep(1800);

  // Hide only tutorial card if still visible before taking explorer-hud shot
  await cdp("Runtime.evaluate", {
    expression: `(() => {
      document.querySelectorAll('[class*="tutorial"], [class*="tour"], [class*="guide-card"]').forEach(el => {
        if (el.tagName !== 'BUTTON') el.style.display = 'none';
      });
    })()`,
  });
  await sleep(300);

  const shotPng = async (name) => {
    const shot = await cdp("Page.captureScreenshot", { format: "png" });
    const p = path.join(tmpBase, name + ".png");
    fs.writeFileSync(p, Buffer.from(shot.data, "base64"));
    console.log("Captured", name);
  };

  const only = (process.env.ONLY_LENSES || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!only.length) await shotPng("explorer-hud");

  // Hide HUD via Photo Mode ('h') AND hide ONLY the tiny bottom-right "Photo Mode" bar so every lens plate is spotless!
  await pressKey("h", "KeyH");
  await sleep(600);
  await cdp("Runtime.evaluate", {
    expression: `(() => {
      document.querySelectorAll('div, aside, footer, button').forEach(el => {
        if (el.querySelector('canvas')) return;
        const r = el.getBoundingClientRect();
        if (r.height > 0 && r.height < 64 && r.width < 520 && (el.textContent || '').includes('Photo Mode')) {
          el.style.display = 'none';
        }
      });
    })()`,
  });
  await sleep(300);

  // Switch lenses via URL navigation so Photo Mode never swallows keystrokes or drops overlays,
  // then verify distinct pixel hashes before encoding WebPs.
  const LENSES = [
    ["city", "lens-city"],
    ["agents", "lens-agents"],
    ["policies", "lens-policies"],
    ["signals", "lens-signals"],
    ["trade", "lens-trade"],
    ["awake", "lens-awake"],
    ["score", "lens-score"],
  ];
  const targets = only.length ? LENSES.filter(([id]) => only.includes(id)) : LENSES;

  const crypto = await import("node:crypto");
  const seenHashes = new Map();
  for (const [lensId, name] of targets) {
    const lensUrl = `http://127.0.0.1:${httpPort}/explore?run=astra-castle-n20-02&day=100&lens=${lensId}`;
    await cdp("Page.navigate", { url: lensUrl });
    let loaded = false;
    for (let i = 0; i < 60; i++) {
      const ready = await cdp("Runtime.evaluate", {
        expression: `(() => {
          const arr = document.getElementById('arrival');
          const hidden = !arr || arr.hidden || getComputedStyle(arr).display === 'none' || Number(getComputedStyle(arr).opacity) < 0.05;
          const canvas = document.querySelector('canvas');
          const shell = document.querySelector('.obs-shell');
          return { ok: hidden && Boolean(canvas && canvas.width > 300), lens: shell?.dataset?.lens || '' };
        })()`,
        returnByValue: true,
      });
      if (ready.result?.value?.ok && (!ready.result?.value?.lens || ready.result?.value?.lens === lensId)) {
        loaded = true;
        break;
      }
      await sleep(300);
    }
    if (!loaded) throw new Error(`Timed out waiting for ${lensId} scene to dismiss #arrival`);
    await sleep(1600);
    await cdp("Runtime.evaluate", {
      expression: `(() => {
        document.documentElement.dataset.theme = "light";
        document.querySelectorAll('button').forEach(b => {
          const t = (b.textContent || '').trim().toLowerCase();
          if (t === 'skip' || t === 'dismiss') b.click();
        });
      })()`,
    });
    await pressKey("i", "KeyI");
    await sleep(2200);
    // Hide chrome UI directly without Photo Mode ('h') so 2D ink/policy/signal overlay canvases stay visible.
    await cdp("Runtime.evaluate", {
      expression: `(() => {
        const style = document.createElement('style');
        style.textContent = \`
          header, nav, footer, aside, .obs-bottom-dock, .obs-north, .obs-west, .obs-east,
          .eridu-timeline-dock, [class*="dock"], [class*="hud"], [class*="tutorial"], [class*="tour"],
          [class*="legend"], [class*="toast"], [class*="badge"], .site-header, .site-footer {
            visibility: hidden !important;
          }
          canvas, .eridu-ink-canvas { visibility: visible !important; }
        \`;
        document.head.appendChild(style);
      })()`,
    });
    await sleep(500);
    await shotPng(name);
    const pngBuf = fs.readFileSync(path.join(tmpBase, name + ".png"));
    const hash = crypto.createHash("sha256").update(pngBuf).digest("hex").slice(0, 12);
    if (seenHashes.has(hash)) {
      throw new Error(`Duplicate lens capture detected: ${name} matches ${seenHashes.get(hash)} (${hash})`);
    }
    seenHashes.set(hash, name);
  }

  ws.close();
  killEdge();
  server.close();

  const py = spawnSync(
    "py",
    [
      "-3.12",
      "-c",
      `
from pathlib import Path
from PIL import Image
src = Path(${JSON.stringify(tmpBase)})
dst = Path(${JSON.stringify(outDir)})
dst.mkdir(parents=True, exist_ok=True)
total = 0
for p in sorted(src.glob("*.png")):
    im = Image.open(p).convert("RGB")
    out = dst / (p.stem + ".webp")
    im.save(out, "WEBP", quality=88, method=5)
    total += out.stat().st_size
    print(f"  {out.name:24s} {im.width}x{im.height}  {out.stat().st_size:>8,} B")
print(f"TOTAL: {len(list(dst.glob('*.webp')))} WebPs, {total/1024:.1f} KB")
`,
    ],
    { stdio: "inherit" },
  );
  try {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  } catch {
    // ignore
  }
  process.exit(py.status || 0);
}

run().catch((err) => {
  console.error(err);
  killEdge();
  server.close();
  process.exit(1);
});
