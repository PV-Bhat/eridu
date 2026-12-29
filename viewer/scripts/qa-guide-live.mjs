import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const distDir = path.join(root, "dist");
const outDir = "C:\\Users\\astro\\.gemini\\antigravity\\brain\\bd36ed10-c80a-485e-bc52-fddadd29e649\\scratch\\guide_qa";
fs.mkdirSync(outDir, { recursive: true });

const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), "eridu-qa-guide-"));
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
};

const server = createServer((req, res) => {
  const clean = decodeURIComponent((req.url || "/").split("?")[0]);
  let filePath = path.join(distDir, clean === "/" ? "index.html" : clean);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    const htmlAlt = filePath + ".html";
    if (fs.existsSync(htmlAlt)) filePath = htmlAlt;
    else filePath = path.join(distDir, "index.html");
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
  const cdpPort = 9360 + Math.floor(Math.random() * 200);

  edgeProc = spawn(
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    [
      "--headless=new",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-background-networking",
      "--disable-extensions",
      "--disable-gpu",
      "--mute-audio",
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${profile}`,
      "--window-size=1440,900",
      "--force-device-scale-factor=1",
      "about:blank",
    ],
    { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] },
  );

  let wsUrl;
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
      const list = await r.json();
      const page = list.find((t) => t.type === "page");
      if (page?.webSocketDebuggerUrl) {
        wsUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch {}
    await sleep(300);
  }
  if (!wsUrl) throw new Error("CDP target not found");

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve);
    ws.addEventListener("error", reject);
  });

  const consoleErrors = [];
  const failedUrls = [];
  let nextId = 1;
  const pending = new Map();
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.method === "Runtime.exceptionThrown") {
      consoleErrors.push(msg.params?.exceptionDetails?.text || "Runtime exception");
    }
    if (msg.method === "Network.loadingFailed") {
      failedUrls.push(msg.params?.errorText || "Network fail");
    }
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
  await cdp("Runtime.enable");
  await cdp("Network.enable");
  await cdp("Page.addScriptToEvaluateOnNewDocument", {
    source: `try { localStorage.setItem("eridu.atlas.theme", "light"); } catch {}`,
  });
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  await cdp("Page.navigate", { url: `http://127.0.0.1:${httpPort}/guide` });
  await sleep(1600);

  const evalVal = async (expression) => {
    const r = await cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    return r.result?.value;
  };
  const shot = async (name) => {
    const res = await cdp("Page.captureScreenshot", { format: "jpeg", quality: 90 });
    fs.writeFileSync(path.join(outDir, name + ".jpg"), Buffer.from(res.data, "base64"));
  };

  // Wait until Preact mounts .guide-root before capturing hero
  for (let i = 0; i < 30; i++) {
    const ready = await evalVal(`Boolean(document.querySelector('.guide-root'))`);
    if (ready) break;
    await sleep(200);
  }
  await sleep(600);

  const metrics = await evalVal(`({
    title: document.title,
    h1: document.querySelector('h1')?.textContent,
    overflowPx: document.documentElement.scrollWidth - window.innerWidth,
    brokenImages: [...document.images].filter(i => i.loading !== 'lazy' && i.complete && i.naturalWidth === 0).map(i => i.getAttribute('src')),
  })`);
  console.log("Desktop light metrics:", JSON.stringify(metrics));
  await shot("01-hero-premise");

  // Scroll to Economy (2A), click Level 2, capture
  await evalVal(`document.getElementById('economy').scrollIntoView({ behavior: 'instant' })`);
  await sleep(600);
  await evalVal(`[...document.querySelectorAll('#economy .g-seg-btn')].find(b => b.textContent.includes('Level 2'))?.click()`);
  await sleep(500);
  await shot("02-economy-chains");

  // Scroll to Castle (3), advance to Castle L3 and select Temple
  await evalVal(`document.getElementById('castle').scrollIntoView({ behavior: 'instant' })`);
  await sleep(500);
  await evalVal(`[...document.querySelectorAll('#castle .g-seg-btn')].find(b => b.textContent.includes('Castle L3'))?.click()`);
  await sleep(500);
  await evalVal(`[...document.querySelectorAll('#castle .g-unlock-card')].find(b => b.textContent.includes('Temple'))?.click()`);
  await sleep(500);
  await shot("03-castle-monuments");

  // Scroll to Policies (4A), set bread to 10 so rule fires (+90 coin!)
  await evalVal(`document.getElementById('policies').scrollIntoView({ behavior: 'instant' })`);
  await sleep(500);
  await evalVal(`[...document.querySelectorAll('#policies .g-slider-stop')].find(b => b.textContent.includes('10 bread'))?.click()`);
  await sleep(500);
  await shot("04-policies-living");

  // Scroll to Headcount (5), set to 20 agents
  await evalVal(`document.getElementById('headcount').scrollIntoView({ behavior: 'instant' })`);
  await sleep(500);
  await evalVal(`[...document.querySelectorAll('#headcount .g-slider-stop')].find(b => b.textContent.includes('20 agents'))?.click()`);
  await sleep(600);
  await shot("05-headcount-20");

  // Scroll to Explorer (6A) Curtain + (6B/6C)
  await evalVal(`document.getElementById('explorer').scrollIntoView({ behavior: 'instant' })`);
  await sleep(800);
  await shot("06-explorer-curtain");

  // Scroll down inside Explorer to Time & Inspector
  await evalVal(`window.scrollBy(0, 740)`);
  await sleep(700);
  await shot("07-explorer-time-inspect");

  await evalVal(`window.scrollBy(0, 560)`);
  await sleep(600);
  await evalVal(`[...document.querySelectorAll('#explorer .g-pin')].find(b => b.textContent.includes('Trade cart'))?.click()`);
  await sleep(400);
  await shot("07b-explorer-pins");

  // Scroll to Closing Sunrise
  await evalVal(`document.querySelector('.guide-closing').scrollIntoView({ behavior: 'instant' })`);
  await sleep(600);
  await shot("08-closing-sunrise");

  // Toggle Dark Mode and capture Economy + Policies in dark theme
  await evalVal(`document.querySelector('.site-theme')?.click()`);
  await sleep(300);
  await evalVal(`document.getElementById('economy').scrollIntoView({ behavior: 'instant' })`);
  await sleep(500);
  await shot("09-dark-economy");

  // Switch back to Light Mode and check Mobile 390x844
  await evalVal(`document.querySelector('.site-theme')?.click()`);
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await evalVal(`window.scrollTo(0, 0)`);
  await sleep(600);
  const mobileMetrics = await evalVal(`({
    overflowPx: document.documentElement.scrollWidth - window.innerWidth,
    brokenImages: [...document.images].filter(i => i.complete && i.naturalWidth === 0).map(i => i.getAttribute('src')),
  })`);
  console.log("Mobile 390x844 metrics:", JSON.stringify(mobileMetrics));
  await shot("10-mobile-hero");

  ws.close();
  killEdge();
  server.close();
  try { fs.rmSync(tmpBase, { recursive: true, force: true }); } catch {}

  console.log("Console errors:", consoleErrors.length, consoleErrors);
  console.log("Failed network requests:", failedUrls.length, failedUrls);
  if (consoleErrors.length || (metrics?.brokenImages?.length ?? 0) > 0 || (metrics?.overflowPx ?? 0) > 1 || (mobileMetrics?.overflowPx ?? 0) > 1) {
    process.exit(1);
  }
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  killEdge();
  server.close();
  process.exit(1);
});
