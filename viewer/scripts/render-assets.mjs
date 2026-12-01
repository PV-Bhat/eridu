#!/usr/bin/env node
/**
 * Automated Headless Edge (CDP) 3/4 Asset Contact Sheet Renderer
 * for Project Eridu's 50 handcrafted 3D models (`viewer/src/prototype/assets/`).
 *
 * Renders every model individually framed to its bounding box on a neutral daylight
 * drafting pedestal with shadows, bounds wire-footprint, and triangle count readout,
 * composited into crisp high-res contact sheets for immediate visual self-review!
 *
 * Works even if only `workshops.ts` OR `extractors.ts` has landed so far.
 *
 * Usage:
 *   node scripts/render-assets.mjs [--url http://localhost:5176/] [--out viewer/.qa-shots] [--also <artifactDir>] [--only workshops|extractors|world|all]
 */

import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const DEFAULT_URL = "http://localhost:5176/";
const BROWSER_CANDIDATES = [
  process.env.ERIDU_BROWSER,
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
].filter(Boolean);

const SHEETS = {
  workshops: {
    filename: "asset_sheet_workshops.png",
    title: "Project Eridu — Residential, Guild Halls & 5 Workshops (23 Models)",
    cols: 5,
    keys: [
      "houseL1", "houseL2", "houseL3", "houseL4", "greatHouse",
      "guildHallL1", "guildHallL2", "guildHallL3", null, null,
      "bakeryL1", "bakeryL2", "bakeryL3", "weaveryL1", "weaveryL2",
      "weaveryL3", "kilnL1", "kilnL2", "kilnL3", "joineryL1",
      "joineryL2", "joineryL3", "wineryL1", "wineryL2", "wineryL3",
    ],
  },
  extractors: {
    filename: "asset_sheet_extractors.png",
    title: "Project Eridu — 4 Rural & Industrial Extractors L1–L3 (12 Models)",
    cols: 4,
    keys: [
      "farmL1", "farmL2", "farmL3", null,
      "flaxFieldL1", "flaxFieldL2", "flaxFieldL3", null,
      "clayPitL1", "clayPitL2", "clayPitL3", null,
      "woodlotL1", "woodlotL2", "woodlotL3", null,
    ].filter(Boolean),
  },
  world: {
    filename: "asset_sheet_world_civic.png",
    title: "Project Eridu — Settlement Core, Civic Monuments, Infrastructure & Nature (15 Models)",
    cols: 5,
    keys: [
      "castle", "harbor", "monumentMarket", "monumentTavern", "monumentTownHall",
      "monumentChurch", "monumentTemple", "monumentWatchtower", "bridgeArch", "cartWood",
      "agentMeeple", "treeCypress", "treeBroadleaf", "rockOutcrop", "stockpileYard",
    ],
  },
  r9: {
    filename: "asset_sheet_r9_new.png",
    title: "Project Eridu Round 9 — 6 Open Commodity Cargo Carts & 4 Architectural Megacomplexes (10 New Models + cartWood)",
    cols: 4,
    keys: [
      "cartTimber", "cartBricks", "cartGrain", "cartWine",
      "cartBread", "cartCloth", "cartWood", null,
      "megaResidential", "megaWorkshop", "megaExtractor", "megaGuild",
    ],
  },
  r10: {
    filename: "asset_sheet_r10_new.png",
    title: "Project Eridu Round 10 — 5 Medieval-Steampunk Citadels/Ziggurat + 9 Caesar IV Parks, Aqueduct, Barge & Castle L3 (14 New Models)",
    cols: 5,
    keys: [
      "citadelResidential", "citadelWorkshop", "citadelExtractor", "citadelGuild", "apexZiggurat",
      "decorParkGarden", "decorFountainPlaza", "decorGazebo", "decorStatuePlinth", "decorAqueductArch",
      "decorStreetLamp", "decorMarketStall", "riverBarge", "castleL3", null,
    ],
  },
  r12: {
    filename: "asset_sheet_r12_new.png",
    title: "Project Eridu Round 12 — Living City Walkers & Gift Riders + Caesar III Countryside + Connected Urban Row-Blocks (10 New Models)",
    cols: 5,
    keys: [
      "walkerHorseRider", "walkerPeasant", "walkerArtisan", "walkerScholar", "walkerNoble",
      "ruralOrchardPlot", "ruralWheatPatch", "riverReeds", "urbanRowHouses", "imperialRowInsula",
    ],
  },
  r13: {
    filename: "asset_sheet_r13_rowblocks.png",
    title: "Project Eridu Round 13 — 3 Connected Urban Terrace Silhouettes (urbanRowHouses, urbanMarketArcade, harmonized imperialRowInsula)",
    cols: 3,
    keys: ["urbanRowHouses", "urbanMarketArcade", "imperialRowInsula"],
  },
};

// Fix extractors cols to 3 (4 rows x 3 levels = ultra clean L1 / L2 / L3 comparison!)
SHEETS.extractors.cols = 3;

function parseArgs(argv) {
  const opts = {
    url: DEFAULT_URL,
    out: path.resolve(process.cwd(), ".qa-shots"),
    also: null,
    only: "all",
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--url" && argv[i + 1]) opts.url = argv[++i];
    else if (a === "--out" && argv[i + 1]) opts.out = argv[++i];
    else if (a === "--also" && argv[i + 1]) opts.also = argv[++i];
    else if (a === "--only" && argv[i + 1]) opts.only = argv[++i];
  }
  return opts;
}

async function findBrowser() {
  for (const c of BROWSER_CANDIDATES) {
    try {
      await fs.access(c);
      return c;
    } catch {
      // continue
    }
  }
  throw new Error("No Chromium/Edge binary found.");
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
  }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", (e) => reject(new Error(String(e))), { once: true });
    });
    this.ws.addEventListener("message", (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id && this.pending.has(msg.id)) {
        const entry = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) entry.reject(new Error(msg.error.message));
        else entry.resolve(msg.result);
      }
    });
  }
  send(method, params = {}, timeoutMs = 45000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP timeout on ${method}`));
        }
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evaluate(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        res.exceptionDetails.exception?.description ||
          res.exceptionDetails.text ||
          "Eval error"
      );
    }
    return res.result?.value;
  }
  close() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.close();
  }
}

async function launchBrowser(browserPath) {
  const port = await getFreePort();
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), "eridu-assets-edge-"));
  const proc = spawn(
    browserPath,
    [
      "--headless=new",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      "--window-size=1280,900",
      "--no-first-run",
      "--no-default-browser-check",
      "--use-gl=angle",
      "--use-angle=d3d11",
      "--enable-webgl",
      "--ignore-gpu-blocklist",
      "about:blank",
    ],
    { stdio: ["ignore", "pipe", "pipe"], windowsHide: true }
  );

  const deadline = Date.now() + 15000;
  let wsUrl = null;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (r.ok) {
        const list = await r.json();
        const p = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
        if (p) { wsUrl = p.webSocketDebuggerUrl; break; }
      }
    } catch {
      // waiting
    }
    await sleep(150);
  }
  if (!wsUrl) {
    proc.kill();
    throw new Error("Timed out waiting for headless Edge CDP");
  }
  const cleanup = async () => {
    try { proc.kill(); } catch { /* ignore */ }
    await sleep(250);
    try { await fs.rm(userDataDir, { recursive: true, force: true }); } catch { /* ignore */ }
  };
  return { wsUrl, cleanup };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const browserPath = await findBrowser();
  await fs.mkdir(opts.out, { recursive: true });
  if (opts.also) await fs.mkdir(opts.also, { recursive: true });

  // Resolve Vite's exact `three` module specifier from builder.ts
  const baseUrl = opts.url.replace(/\/$/, "");
  const builderResp = await fetch(`${baseUrl}/src/prototype/assets/builder.ts`);
  if (!builderResp.ok) {
    throw new Error(`Vite dev server not serving /src/prototype/assets/builder.ts (${builderResp.status})`);
  }
  const builderSrc = await builderResp.text();
  const threeMatch = builderSrc.match(/from\s+["']([^"']*three[^"']*)["']/);
  if (!threeMatch) {
    throw new Error("Could not detect Vite's resolved `three` import path from builder.ts");
  }
  const threeSpecifier = threeMatch[1];
  console.log(`[assets] Resolved Three.js module: ${threeSpecifier}`);

  const session = await launchBrowser(browserPath);
  const cdp = new CDPClient(session.wsUrl);
  try {
    await cdp.connect();
    await cdp.send("Runtime.enable");
    await cdp.send("Page.enable");
    // Navigate to Vite origin (lightweight 200 OK JSON so no app bundle boots, exact same origin!)
    await cdp.send("Page.navigate", { url: `${baseUrl}/runs.json` });
    await sleep(600);

    const requestedSheets =
      opts.only === "all" ? ["workshops", "extractors", "world", "r9", "r10", "r12"] : [opts.only];

    const result = await cdp.evaluate(`(async () => {
      const THREE = await import(${JSON.stringify(threeSpecifier)});

      // Load whatever asset modules exist right now
      let registry = {};
      try {
        const mod = await import("/src/prototype/assets/index.ts?t=" + Date.now());
        if (mod.createAssetRegistry) registry = mod.createAssetRegistry();
      } catch (e) {
        // Fallback: load individual modules if index.ts isn't ready yet
        try {
          const w = await import("/src/prototype/assets/workshops.ts?t=" + Date.now());
          if (w.buildWorkshopAndCivicAssets) Object.assign(registry, w.buildWorkshopAndCivicAssets());
        } catch {}
        try {
          const ex = await import("/src/prototype/assets/extractors.ts?t=" + Date.now());
          if (ex.buildExtractorAndWorldAssets) Object.assign(registry, ex.buildExtractorAndWorldAssets());
        } catch {}
      }

      const availableKeys = Object.keys(registry);
      if (availableKeys.length === 0) {
        return { error: "No assets found in assets/index.ts, workshops.ts, or extractors.ts" };
      }

      const cellW = 360;
      const cellH = 310;
      const headerH = 54;

      const glCanvas = document.createElement("canvas");
      glCanvas.width = cellW;
      glCanvas.height = cellH - 44;
      const renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true, preserveDrawingBuffer: true });
      renderer.setSize(cellW, cellH - 44, false);
      renderer.setPixelRatio(1);
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.04;

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0xeef2f5);

      const hemi = new THREE.HemisphereLight(0xdfefff, 0x8f826c, 0.9);
      scene.add(hemi);
      const sun = new THREE.DirectionalLight(0xfff4de, 2.45);
      sun.position.set(18, 28, 20);
      sun.castShadow = true;
      sun.shadow.mapSize.set(1024, 1024);
      sun.shadow.camera.left = -16;
      sun.shadow.camera.right = 16;
      sun.shadow.camera.top = 16;
      sun.shadow.camera.bottom = -16;
      sun.shadow.camera.near = 1;
      sun.shadow.camera.far = 80;
      sun.shadow.bias = -0.0005;
      scene.add(sun);
      const fill = new THREE.DirectionalLight(0x9ec5f0, 0.55);
      fill.position.set(-16, 12, -14);
      scene.add(fill);

      // Subtle drafting ground pedestal
      const ground = new THREE.Mesh(
        new THREE.CircleGeometry(18, 48),
        new THREE.MeshStandardMaterial({ color: 0xdce4d2, roughness: 0.92, metalness: 0.0 })
      );
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = -0.01;
      ground.receiveShadow = true;
      scene.add(ground);

      const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, metalness: 0.05 });
      const roofMat = new THREE.MeshStandardMaterial({ vertexColors: true, color: 0xb85c42, roughness: 0.8, metalness: 0.04 });

      const camera = new THREE.PerspectiveCamera(34, cellW / (cellH - 44), 0.1, 200);

      function triCount(geo) {
        if (!geo) return 0;
        if (geo.index) return Math.round(geo.index.count / 3);
        const pos = geo.getAttribute("position");
        return pos ? Math.round(pos.count / 3) : 0;
      }

      const sheetsCfg = ${JSON.stringify(SHEETS)};
      const reqList = ${JSON.stringify(requestedSheets)};
      const outputs = [];

      for (const sheetId of reqList) {
        const cfg = sheetsCfg[sheetId];
        if (!cfg) continue;
        const present = cfg.keys.filter((k) => k && registry[k]);
        if (present.length === 0) continue;

        const cols = cfg.cols;
        const rows = Math.ceil(cfg.keys.length / cols);
        const outW = cols * cellW;
        const outH = headerH + rows * cellH;

        const comp = document.createElement("canvas");
        comp.width = outW;
        comp.height = outH;
        const ctx = comp.getContext("2d");

        ctx.fillStyle = "#1b2430";
        ctx.fillRect(0, 0, outW, outH);

        // Header bar
        ctx.fillStyle = "#141b24";
        ctx.fillRect(0, 0, outW, headerH);
        ctx.fillStyle = "#f1f5f9";
        ctx.font = "700 20px system-ui, Segoe UI, sans-serif";
        ctx.fillText(cfg.title + " (" + present.length + "/" + cfg.keys.filter(Boolean).length + " built)", 20, 34);

        const stats = [];

        for (let idx = 0; idx < cfg.keys.length; idx++) {
          const key = cfg.keys[idx];
          const col = idx % cols;
          const row = Math.floor(idx / cols);
          const x0 = col * cellW;
          const y0 = headerH + row * cellH;

          ctx.fillStyle = "#e6ebf0";
          ctx.fillRect(x0 + 2, y0 + 2, cellW - 4, cellH - 4);

          if (!key || !registry[key]) {
            if (key) {
              ctx.fillStyle = "#64748b";
              ctx.font = "600 14px system-ui, sans-serif";
              ctx.fillText(key + " (not yet built)", x0 + 16, y0 + cellH / 2);
            }
            continue;
          }

          const bundle = registry[key];
          const group = new THREE.Group();

          const bodyMesh = new THREE.Mesh(bundle.body, bodyMat);
          bodyMesh.castShadow = true;
          bodyMesh.receiveShadow = true;
          group.add(bodyMesh);

          if (bundle.roof) {
            const roofMesh = new THREE.Mesh(bundle.roof, roofMat);
            roofMesh.castShadow = true;
            roofMesh.receiveShadow = true;
            group.add(roofMesh);
          }

          if (bundle.animated) {
            const animMesh = new THREE.Mesh(bundle.animated.geometry, bodyMat);
            animMesh.position.set(
              bundle.animated.pivot[0],
              bundle.animated.pivot[1],
              bundle.animated.pivot[2]
            );
            animMesh.castShadow = true;
            group.add(animMesh);
          }

          // Subtle bounds footprint outline on ground
          const bw = bundle.bounds.width;
          const bd = bundle.bounds.depth;
          const ringPts = [
            new THREE.Vector3(-bw / 2, 0.03, -bd / 2),
            new THREE.Vector3(bw / 2, 0.03, -bd / 2),
            new THREE.Vector3(bw / 2, 0.03, bd / 2),
            new THREE.Vector3(-bw / 2, 0.03, bd / 2),
            new THREE.Vector3(-bw / 2, 0.03, -bd / 2),
          ];
          const ringGeo = new THREE.BufferGeometry().setFromPoints(ringPts);
          const ringMat = new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.45 });
          const ringLine = new THREE.Line(ringGeo, ringMat);
          group.add(ringLine);

          scene.add(group);

          // Fit camera nicely to actual bounding box (3/4 angle)
          const bbox = new THREE.Box3().setFromObject(bodyMesh);
          if (bundle.roof) bbox.expandByObject(group.children[1]);
          const size = new THREE.Vector3();
          const center = new THREE.Vector3();
          bbox.getSize(size);
          bbox.getCenter(center);
          const radius = Math.max(1.2, Math.hypot(size.x, size.y * 1.15, size.z) * 0.54);
          const dist = radius / Math.sin((34 * Math.PI) / 360) * 1.12;
          camera.position.set(center.x + dist * 0.68, center.y + dist * 0.56, center.z + dist * 0.72);
          camera.lookAt(center.x, center.y * 0.82, center.z);
          camera.updateProjectionMatrix();

          renderer.render(scene, camera);
          ctx.drawImage(glCanvas, x0 + 2, y0 + 2, cellW - 4, cellH - 46);

          // Label footer strip
          ctx.fillStyle = "#1e293b";
          ctx.fillRect(x0 + 2, y0 + cellH - 44, cellW - 4, 42);
          ctx.fillStyle = "#f8fafc";
          ctx.font = "700 14px system-ui, Segoe UI, sans-serif";
          ctx.fillText(key, x0 + 12, y0 + cellH - 24);

          const tris = triCount(bundle.body) + triCount(bundle.roof) + triCount(bundle.animated?.geometry);
          const meta =
            size.x.toFixed(1) + "×" + size.z.toFixed(1) + "×" + size.y.toFixed(1) +
            "  |  " + tris + " tris" + (bundle.animated ? " · anim" : "");
          ctx.fillStyle = "#94a3b8";
          ctx.font = "500 11.5px ui-monospace, Consolas, monospace";
          ctx.fillText(meta, x0 + 12, y0 + cellH - 8);

          stats.push({ key, tris, actual: [Number(size.x.toFixed(2)), Number(size.y.toFixed(2)), Number(size.z.toFixed(2))], minY: Number(bbox.min.y.toFixed(2)) });

          scene.remove(group);
          ringGeo.dispose();
          ringMat.dispose();
        }

        const dataUrl = comp.toDataURL("image/png");
        outputs.push({ sheetId, filename: cfg.filename, count: present.length, dataBase64: dataUrl.split(",")[1], stats });
      }

      renderer.dispose();
      return { availableCount: availableKeys.length, outputs };
    })()`);

    if (result.error) {
      console.error(`[assets] ${result.error}`);
      process.exitCode = 1;
      return;
    }

    for (const sheet of result.outputs) {
      const buf = Buffer.from(sheet.dataBase64, "base64");
      const outPath = path.join(opts.out, sheet.filename);
      await fs.writeFile(outPath, buf);
      console.log(`[assets] Saved ${outPath} (${sheet.count} models)`);
      if (opts.also) {
        const copyPath = path.join(opts.also, sheet.filename);
        await fs.writeFile(copyPath, buf);
        console.log(`[assets] Copied ${copyPath}`);
      }
    }
    const summaryPath = path.join(opts.out, "asset_stats.json");
    await fs.writeFile(
      summaryPath,
      JSON.stringify(
        result.outputs.map((o) => ({ sheetId: o.sheetId, filename: o.filename, stats: o.stats })),
        null,
        2
      )
    );
    console.log(`[assets] Total assets found: ${result.availableCount} | Stats: ${summaryPath}`);
  } finally {
    cdp.close();
    await session.cleanup();
  }
}

await main();
