// The Eridu viewer's dev server. Run data is served under /data/ from the repository's runs/ and viewer/fixtures/
// folders, through data-guard.js: only files inside an observer/ folder, and inside a private/ folder only when
// ERIDU_PRIVATE=1 is set (the opt-in that lets the Agent Inspector read prompts and replies). Vite's own static
// serving is denied the fixtures, every private/ folder and every journal (docs/viewer-design.md, section F).
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import preact from "@preact/preset-vite";
import { defineConfig } from "vite";
// @ts-expect-error: a plain ES module, tested by test/guard.test.js
import { allowedFile } from "./data-guard.js";
import { classifyAfterlifeSeries } from "./src/prototype/brand";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..");
const roots = [path.join(repo, "runs"), path.join(here, "fixtures")];
const GAME_CACHE_DIR = path.join(here, ".eridu-cache", "events-v3");
const GAME_CACHE_VERSION = 3;

interface CachedRunCatalog {
  dirKey: string;
  dirMtimeMs: number;
  builtAt: number;
  entries: ReturnType<typeof listRunsUncached>;
}
let runsCatalogMemo: CachedRunCatalog | null = null;

const NON_TRANSFER_CAUSE_RE =
  /"cause"\s*:\s*"(?:production|consumption|upkeep|tax|processing|cost|refund|escrow_out|settled_escrow)"/;
const PRODUCTION_CAUSE_RE = /"cause"\s*:\s*"production"/;
const BUILDING_ID_RE = /"building"\s*:\s*"([^"]+)"/;
const POSITIVE_QTY_RE = /"qty"\s*:\s*([1-9]\d*(?:\.\d+)?|0\.[0-9]*[1-9]\d*)/;

function shouldKeepEventLine(line: string): boolean {
  if (line.length <= 10) return false;
  if (line.includes('"channel_delivery_checked"')) return false;
  if (line.includes('"resource_flow"') && NON_TRANSFER_CAUSE_RE.test(line)) {
    return false;
  }
  return true;
}

async function getOrBuildFilteredEventsCache(srcFile: string): Promise<{ payload: string; hit: boolean }> {
  const st = fs.statSync(srcFile);
  const hash = crypto.createHash("sha1").update(srcFile).digest("hex").slice(0, 16);
  const cachePath = path.join(GAME_CACHE_DIR, `${hash}_${path.basename(srcFile, ".jsonl")}.json`);
  try {
    if (fs.existsSync(cachePath)) {
      const raw = fs.readFileSync(cachePath, "utf8");
      const parsed = JSON.parse(raw) as { cacheVersion?: number; srcMtimeMs?: number; srcSize?: number; events?: unknown[] };
      if (
        parsed.cacheVersion === GAME_CACHE_VERSION &&
        parsed.srcMtimeMs === st.mtimeMs &&
        parsed.srcSize === st.size &&
        Array.isArray(parsed.events)
      ) {
        return { payload: raw, hit: true };
      }
    }
  } catch {
    // Recompute cleanly if cache entry is corrupt or half-written
  }

  const events: unknown[] = [];
  const producedBuildings = new Set<string>();
  let hasProductionEvents = false;
  const rl = readline.createInterface({
    input: fs.createReadStream(srcFile, { encoding: "utf8", highWaterMark: 256 * 1024 }),
    crlfDelay: Infinity,
  });
  for await (const line of rl) {
    if (line.includes('"resource_flow"') && PRODUCTION_CAUSE_RE.test(line)) {
      hasProductionEvents = true;
      if (POSITIVE_QTY_RE.test(line)) {
        const bm = BUILDING_ID_RE.exec(line);
        if (bm && bm[1]) producedBuildings.add(bm[1]);
      }
      continue;
    }
    if (!shouldKeepEventLine(line)) continue;
    try {
      const obj = JSON.parse(line) as { type?: unknown };
      if (obj && typeof obj.type === "string") events.push(obj);
    } catch {
      // Skip trailing truncated line cleanly
    }
  }
  if (hasProductionEvents) {
    events.push({
      type: "_eridu_produced_buildings",
      data: { ids: Array.from(producedBuildings) },
    });
  }

  const payload = JSON.stringify({
    cacheVersion: GAME_CACHE_VERSION,
    srcMtimeMs: st.mtimeMs,
    srcSize: st.size,
    events,
  });
  try {
    fs.mkdirSync(GAME_CACHE_DIR, { recursive: true });
    const tmpPath = `${cachePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, payload, "utf8");
    fs.renameSync(tmpPath, cachePath);
  } catch {
    // Non-fatal: still return filtered payload even if disk cache dir is read-only
  }
  return { payload, hit: false };
}

export function summarizeAfterlifeRaw(runName: string, raw: unknown, expectedD100Score?: number) {
  const s = classifyAfterlifeSeries(runName, raw, {
    expectedD100Score: expectedD100Score !== undefined && Number.isFinite(expectedD100Score) && expectedD100Score > 0 ? expectedD100Score : undefined,
    expectedTargetDay: 400,
  });
  if (!s) return null;
  // R34/R35 (Sol P1 #1 / P1 #3): Never republish rejected continuation scores, gains, or invalid endpoint days (e.g. D450) when `valid === false`!
  const ok = s.valid === true;
  return {
    afterlife_last_day: ok ? s.lastDay : null,
    afterlife_target_day: s.targetDay,
    afterlife_d100: ok ? s.d100Score : null,
    afterlife_d399: ok ? s.d399Score : null,
    afterlife_score: ok ? s.lastScore : null,
    afterlife_last_score: ok ? s.lastScore : null,
    afterlife_gain_d101: ok ? s.gainD101 : null,
    afterlife_gain_pre_end: ok ? s.gainPreEnd : null,
    afterlife_early_gain: ok ? Math.round(s.earlyMeanGain) : null,
    afterlife_late_gain: ok ? Math.round(s.lateMeanGain) : null,
    afterlife_accel: ok ? s.accelRatio : null,
    afterlife_regime: s.regime,
    afterlife_stalled: ok ? s.stalledAtCeiling : false,
    afterlife_stall_verified: ok ? s.stallVerified : false,
    afterlife_valid: ok,
    ...(s.malformedReason ? { afterlife_malformed_reason: s.malformedReason } : {}),
  };
}

export function summarizeAfterlife(runName: string, moPath: string, expectedD100Score?: number) {
  let raw: unknown;
  try { raw = JSON.parse(fs.readFileSync(moPath, "utf8")); } catch { return null; }
  return summarizeAfterlifeRaw(runName, raw, expectedD100Score);
}

// The runs the viewer can open, newest first, for the run picker and ?run=latest: each run folder's final export,
// or its live export while the run plays. Only names and manifest counts leave the server.
export function listRuns(dirOverride?: string) {
  if (dirOverride) return listRunsUncached(dirOverride);
  const dir = path.join(repo, "runs");
  let dirMtimeMs = -1;
  try {
    dirMtimeMs = fs.statSync(dir).mtimeMs;
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return [];
    throw err;
  }
  if (
    runsCatalogMemo &&
    runsCatalogMemo.dirKey === dir &&
    runsCatalogMemo.dirMtimeMs === dirMtimeMs &&
    Date.now() - runsCatalogMemo.builtAt < 15_000
  ) {
    return runsCatalogMemo.entries;
  }
  const entries = listRunsUncached(dir);
  runsCatalogMemo = { dirKey: dir, dirMtimeMs, builtAt: Date.now(), entries };
  return entries;
}

function listRunsUncached(dirOverride?: string) {
  const dir = dirOverride ?? path.join(repo, "runs");
  const out: {
    base: string;
    name: string;
    live: boolean;
    status: string;
    committed_days: number;
    days: number;
    mtime: number;
    run_date?: string;
    n?: number;
    score?: number;
    seed?: string;
    compute_surplus?: number;
    model?: string;
    raw_model?: string;
    pin_status?: string;
    pin_id?: string;
    rules_sha256?: string;
    fingerprint?: string;
    switches?: Record<string, boolean | number | string>;
    afterlife_last_day?: number | null;
    afterlife_target_day?: number;
    afterlife_d100?: number | null;
    afterlife_d399?: number | null;
    afterlife_score?: number | null;
    afterlife_last_score?: number | null;
    afterlife_gain_d101?: number | null;
    afterlife_gain_pre_end?: number | null;
    afterlife_early_gain?: number | null;
    afterlife_late_gain?: number | null;
    afterlife_accel?: number | null;
    afterlife_regime?: string;
    afterlife_stalled?: boolean;
    afterlife_stall_verified?: boolean;
    afterlife_valid?: boolean;
    afterlife_malformed_reason?: string;
  }[] = [];
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch (err) {
    // Fresh git clones have no local `runs/` directory (multi-GB replays are gitignored) -> return `200 []`
    // so the viewer launches immediately into bundled Stress Benchmarks (`synthetic:n100` / `synthetic:n37`).
    // Strictly propagate all non-ENOENT errors (`EACCES`, `EPERM`, `ENOTDIR`, `EIO`, etc.) so unreadable catalogs return HTTP 500!
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return [];
    throw err;
  }
  for (const name of names) {
    for (const kind of ["export", "live"]) {
      const man = path.join(dir, name, kind, "observer", "run_manifest.json");
      let m: {
        status?: string;
        committed_days?: number;
        days?: number;
        n?: number;
        score?: number;
        seed?: string;
        compute_surplus?: number;
        rules_sha256?: string;
        fingerprint?: string;
        models?: Record<string, { requested?: string; pin_status?: string }>;
        pins?: Record<string, { ids?: string[]; source?: string }>;
        switches?: Record<string, boolean | number | string>;
      };
      try { m = JSON.parse(fs.readFileSync(man, "utf8")); } catch { continue; }
      let model: string | undefined;
      let pinStatus: string | undefined;
      if (m.models && typeof m.models === "object") {
        for (const info of Object.values(m.models)) {
          if (info && typeof info.requested === "string" && info.requested.trim()) {
            model = info.requested.trim();
            if (typeof info.pin_status === "string") pinStatus = info.pin_status;
            break;
          }
        }
      }
      let pinId: string | undefined;
      if (m.pins && typeof m.pins === "object") {
        for (const p of Object.values(m.pins)) {
          if (p && Array.isArray(p.ids) && typeof p.ids[0] === "string" && p.ids[0]) {
            pinId = p.ids[0];
            break;
          }
        }
      }
      const mtimeMs = fs.statSync(man).mtimeMs;
      const manifestScore = typeof m.score === "number" && Number.isFinite(m.score) && m.score > 0 ? Math.round(m.score) : undefined;
      const afterlife = summarizeAfterlife(name, path.join(dir, name, "machine_only.json"), manifestScore);
      const entry = {
        base: `runs/${name}/${kind}`,
        name,
        live: kind === "live",
        status: m.status ?? "complete",
        committed_days: m.committed_days ?? 0,
        days: m.days ?? 0,
        mtime: mtimeMs,
        run_date: new Date(mtimeMs).toISOString().slice(0, 10),
        n: typeof m.n === "number" ? m.n : undefined,
        score: typeof m.score === "number" ? Math.round(m.score) : undefined,
        seed: typeof m.seed === "string" ? m.seed : undefined,
        compute_surplus: typeof m.compute_surplus === "number" ? Math.round(m.compute_surplus) : undefined,
        model,
        raw_model: model,
        pin_status: pinStatus,
        pin_id: pinId,
        rules_sha256: typeof m.rules_sha256 === "string" ? m.rules_sha256 : undefined,
        fingerprint: typeof m.fingerprint === "string" ? m.fingerprint : undefined,
        switches: m.switches && typeof m.switches === "object" ? m.switches : undefined,
        ...(afterlife ?? { afterlife_last_day: null, afterlife_accel: null, afterlife_regime: "none" }),
      };
      const twin = out.find((r) => r.name === name);
      if (!twin) out.push(entry);
      else if (twin.live && !entry.live) Object.assign(twin, entry);   // a finished run: its final export wins
      break;                                                             // export exists: skip the live copy
    }
  }
  const playing = (r: { status: string }) => (r.status === "in progress" ? 1 : 0);
  return out.sort((a, b) => playing(b) - playing(a) || b.mtime - a.mtime);
}

export function createRunsJsonHandler(dirOverride?: string) {
  return (
    _req: { url?: string },
    res: { statusCode: number; setHeader: (k: string, v: string) => void; end: (body?: string) => void },
  ) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json");
    try {
      res.end(JSON.stringify(listRuns(dirOverride)));
    } catch (err) {
      res.statusCode = 500;
      const message = err instanceof Error ? err.message : String(err ?? "Failed to read runs catalog");
      res.end(JSON.stringify({ error: message }));
    }
  };
}

function attachEriduMiddleware(middlewares: {
  use: (
    route: string,
    handler: (
      req: { url?: string },
      res: { statusCode: number; setHeader: (k: string, v: string) => void; end: (body?: string) => void } & NodeJS.WritableStream,
    ) => void,
  ) => void;
}) {
  middlewares.use("/runs.json", createRunsJsonHandler());
  middlewares.use("/corpus/eridu-v11-corpus.json", (_req, res) => {
    const corpusPath = path.resolve(repo, "docs", "eridu-v11-corpus.json");
    if (!fs.existsSync(corpusPath)) {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json");
    fs.createReadStream(corpusPath).pipe(res);
  });
  middlewares.use("/afterlife/", (req, res) => {
    const raw = decodeURIComponent((req.url ?? "").split("?")[0] ?? "").replace(/^\/+/, "");
    const runName = raw.replace(/\.json$/i, "");
    if (!/^[a-zA-Z0-9._-]+$/.test(runName) || runName.includes("..")) {
      res.statusCode = 400;
      res.end();
      return;
    }
    const runsRoot = path.resolve(repo, "runs");
    const target = path.resolve(runsRoot, runName, "machine_only.json");
    if (!target.startsWith(runsRoot + path.sep) || !fs.existsSync(target)) {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json");
    fs.createReadStream(target).pipe(res);
  });
  middlewares.use("/cache/events/", (req, res) => {
    const rawRel = decodeURIComponent((req.url ?? "").split("?")[0] ?? "").replace(/^\/+/, "");
    // Map `/cache/events/<base>/day-XXX.json` -> `<base>/observer/events/day-XXX.jsonl` via strict `allowedFile` guard!
    const m = /^(.+)\/(day-\d{3})\.json$/i.exec(rawRel);
    if (!m) {
      res.statusCode = 400;
      res.end();
      return;
    }
    const baseRel = m[1]!;
    const dayStem = m[2]!;
    const srcRel = `${baseRel}/observer/events/${dayStem}.jsonl`;
    const file = allowedFile(roots, path.resolve(repo, srcRel), process.env.ERIDU_PRIVATE === "1");
    if (!file) {
      res.statusCode = 404;
      res.end();
      return;
    }
    getOrBuildFilteredEventsCache(file)
      .then(({ payload, hit }) => {
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("Content-Type", "application/json");
        res.setHeader("X-Eridu-Cache", hit ? "HIT" : "MISS");
        res.end(payload);
      })
      .catch((err) => {
        res.statusCode = 500;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
      });
  });
  middlewares.use("/data/", (req, res) => {
    const rel = decodeURIComponent((req.url ?? "").split("?")[0] ?? "").replace(/^\/+/, "");
    const file = allowedFile(roots, path.resolve(repo, rel), process.env.ERIDU_PRIVATE === "1");
    if (!file) {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", file.endsWith(".json") ? "application/json" : "text/plain; charset=utf-8");
    fs.createReadStream(file).pipe(res);
  });
}

export default defineConfig({
  base: process.env.VITE_BASE_PATH ?? "/",
  plugins: [
    preact(),
    {
      name: "eridu-data",
      transformIndexHtml: {
        order: "pre",
        handler(html) {
          const siteUrl = (process.env.VITE_SITE_URL ?? "").trim().replace(/\/+$/, "");
          return html.replace(/%VITE_SITE_URL%/g, siteUrl);
        },
      },
      configureServer(server) {
        attachEriduMiddleware(server.middlewares as Parameters<typeof attachEriduMiddleware>[0]);
      },
      configurePreviewServer(server) {
        attachEriduMiddleware(server.middlewares as Parameters<typeof attachEriduMiddleware>[0]);
      },
      writeBundle(options) {
        const outDir = options.dir ? path.resolve(options.dir) : path.resolve(here, "dist");
        fs.mkdirSync(outDir, { recursive: true });
        // Emit static empty runs catalog so plain static hosting of `dist/` (without Vite middleware) cleanly hydrates tracked corpus!
        fs.writeFileSync(path.join(outDir, "runs.json"), "[]\n", "utf8");
        const corpusSrc = path.resolve(repo, "docs", "eridu-v11-corpus.json");
        if (!fs.existsSync(corpusSrc)) return;
        const corpusDestDir = path.join(outDir, "corpus");
        fs.mkdirSync(corpusDestDir, { recursive: true });
        fs.copyFileSync(corpusSrc, path.join(corpusDestDir, "eridu-v11-corpus.json"));
      },
    },
  ],
  build: {
    chunkSizeWarningLimit: 1200,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "vendor-three",
              test: /[\\/]node_modules[\\/]three[\\/]/,
              priority: 30,
            },
            {
              name: "vendor-ui",
              test: /[\\/]node_modules[\\/](?:preact|uplot|d3-)/,
              priority: 25,
            },
            {
              name: "classic-assets",
              test: /[\\/]src[\\/]prototype[\\/]assets[\\/]/,
              priority: 20,
            },
            {
              name: "engine-3d",
              test: /[\\/]src[\\/]prototype[\\/](?:architecture|materials|motion|living-city|world|grid|harbor-ships|sound|steampunk-styles|uv)\.ts$/,
              priority: 15,
            },
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    fs: { deny: [".env", ".env.*", "**/fixtures/**", "**/private/**", "**/*.sqlite*", "**/runs/**"] },
  },
});
