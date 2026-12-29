// The Eridu viewer's dev server. Run data is served under /data/ from the repository's runs/ and viewer/fixtures/
// folders, through data-guard.js: only files inside an observer/ folder, and inside a private/ folder only when
// ERIDU_PRIVATE=1 is set (the opt-in that lets the Agent Inspector read prompts and replies). Vite's own static
// serving is denied the fixtures, every private/ folder and every journal (docs/viewer-design.md, section F).
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import preact from "@preact/preset-vite";
import { defineConfig } from "vite";
// @ts-expect-error: a plain ES module, tested by test/guard.test.js
import { allowedFile } from "./data-guard.js";
import { writeRoutePages } from "./scripts/static-routes";
import { classifyAfterlifeSeries } from "./src/prototype/brand";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "..");
const roots = [path.join(repo, "runs"), path.join(here, "fixtures")];
const GAME_CACHE_DIR = path.join(here, ".eridu-cache", "events-v3");
const GAME_CACHE_VERSION = 3;

interface CachedRunCatalog {
  dirKey: string;
  dirMtimeMs: number;
  liveStamp: string;
  builtAt: number;
  entries: ReturnType<typeof listRunsUncached>;
}
const runsCatalogMemoByDir = new Map<string, CachedRunCatalog>();

interface MemoizedRunEntry {
  manMtimeMs: number;
  manSize: number;
  moMtimeMs: number;
  moSize: number;
  entry: ReturnType<typeof listRunsUncached>[number];
}
const runEntryMemo = new Map<string, MemoizedRunEntry>();
const MAX_RUN_ENTRY_MEMO = 4096;

interface FilteredEventsMemEntry {
  mtimeMs: number;
  size: number;
  payload: string;
  bytes: number;
}
const filteredEventsMemCache = new Map<string, FilteredEventsMemEntry>();
let filteredEventsMemBytes = 0;
const MAX_EVENT_CACHE_ENTRIES = 24;
const MAX_EVENT_CACHE_BYTES = 32 * 1024 * 1024;

function putFilteredEventsMemCache(key: string, mtimeMs: number, size: number, payload: string) {
  const bytes = Buffer.byteLength(payload, "utf8");
  if (bytes > MAX_EVENT_CACHE_BYTES / 2) return;
  const existing = filteredEventsMemCache.get(key);
  if (existing) {
    filteredEventsMemBytes -= existing.bytes;
    filteredEventsMemCache.delete(key);
  }
  while (
    filteredEventsMemCache.size >= MAX_EVENT_CACHE_ENTRIES ||
    filteredEventsMemBytes + bytes > MAX_EVENT_CACHE_BYTES
  ) {
    const oldestKey = filteredEventsMemCache.keys().next().value;
    if (!oldestKey) break;
    const oldest = filteredEventsMemCache.get(oldestKey);
    if (oldest) filteredEventsMemBytes -= oldest.bytes;
    filteredEventsMemCache.delete(oldestKey);
  }
  filteredEventsMemCache.set(key, { mtimeMs, size, payload, bytes });
  filteredEventsMemBytes += bytes;
}

export function invalidateFilteredEventsCache() {
  filteredEventsMemCache.clear();
  filteredEventsMemBytes = 0;
}

export function invalidateRunsCatalogMemo() {
  runsCatalogMemoByDir.clear();
  runEntryMemo.clear();
  mergedCatalogMemo = null;
}

function computeLiveManifestStamp(dir: string, entries: ReturnType<typeof listRunsUncached>): string {
  const parts: string[] = [];
  for (const e of entries) {
    if (!e.live && e.status !== "in progress") continue;
    const liveMan = path.join(dir, e.name, "live", "observer", "run_manifest.json");
    const expMan = path.join(dir, e.name, "export", "observer", "run_manifest.json");
    let lm = 0;
    let em = 0;
    try { lm = fs.statSync(liveMan).mtimeMs; } catch { /* ignore */ }
    try { em = fs.statSync(expMan).mtimeMs; } catch { /* ignore */ }
    parts.push(`${e.name}:${lm}:${em}`);
  }
  return parts.join("|");
}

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

function writeFileAtomic(targetPath: string, content: string) {
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  fs.writeFileSync(tmpPath, content, "utf8");
  fs.renameSync(tmpPath, targetPath);
}

export async function getOrBuildFilteredEventsCache(srcFile: string): Promise<{ payload: string; hit: boolean }> {
  const st = fs.statSync(srcFile);
  const mem = filteredEventsMemCache.get(srcFile);
  if (mem && mem.mtimeMs === st.mtimeMs && mem.size === st.size) {
    // Refresh LRU order
    filteredEventsMemCache.delete(srcFile);
    filteredEventsMemCache.set(srcFile, mem);
    return { payload: mem.payload, hit: true };
  }

  const hash = crypto.createHash("sha1").update(srcFile).digest("hex").slice(0, 16);
  const cachePath = path.join(GAME_CACHE_DIR, `${hash}_${path.basename(srcFile, ".jsonl")}.json`);
  const metaPath = `${cachePath}.meta.json`;
  try {
    if (fs.existsSync(metaPath) && fs.existsSync(cachePath)) {
      const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as {
        cacheVersion?: number;
        srcMtimeMs?: number;
        srcSize?: number;
      };
      if (
        meta.cacheVersion === GAME_CACHE_VERSION &&
        meta.srcMtimeMs === st.mtimeMs &&
        meta.srcSize === st.size
      ) {
        const raw = fs.readFileSync(cachePath, "utf8");
        putFilteredEventsMemCache(srcFile, st.mtimeMs, st.size, raw);
        return { payload: raw, hit: true };
      }
    } else if (fs.existsSync(cachePath)) {
      // Backward-compatible validation for pre-sidecar cache entries; backfill sidecar on hit
      const raw = fs.readFileSync(cachePath, "utf8");
      const parsed = JSON.parse(raw) as { cacheVersion?: number; srcMtimeMs?: number; srcSize?: number; events?: unknown[] };
      if (
        parsed.cacheVersion === GAME_CACHE_VERSION &&
        parsed.srcMtimeMs === st.mtimeMs &&
        parsed.srcSize === st.size &&
        Array.isArray(parsed.events)
      ) {
        try {
          writeFileAtomic(
            metaPath,
            JSON.stringify({ cacheVersion: GAME_CACHE_VERSION, srcMtimeMs: st.mtimeMs, srcSize: st.size }),
          );
        } catch {
          // Non-fatal
        }
        putFilteredEventsMemCache(srcFile, st.mtimeMs, st.size, raw);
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
    writeFileAtomic(cachePath, payload);
    writeFileAtomic(
      metaPath,
      JSON.stringify({ cacheVersion: GAME_CACHE_VERSION, srcMtimeMs: st.mtimeMs, srcSize: st.size }),
    );
  } catch {
    // Non-fatal: still return filtered payload even if disk cache dir is read-only
  }
  putFilteredEventsMemCache(srcFile, st.mtimeMs, st.size, payload);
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
export function listRuns(dirOverride?: string, opts?: { bypassCache?: boolean; useDirCache?: boolean }) {
  const dir = dirOverride ? path.resolve(dirOverride) : path.join(repo, "runs");
  let dirMtimeMs = -1;
  try {
    dirMtimeMs = fs.statSync(dir).mtimeMs;
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return [];
    throw err;
  }
  const allowDirCache = !dirOverride || opts?.useDirCache === true;
  const cached = runsCatalogMemoByDir.get(dir);
  if (allowDirCache && !opts?.bypassCache && cached && cached.dirMtimeMs === dirMtimeMs) {
    const hasLive = cached.entries.some((e) => e.live || e.status === "in progress");
    const ttlMs = hasLive ? 2_500 : 15_000;
    if (Date.now() - cached.builtAt < ttlMs) {
      if (!hasLive || computeLiveManifestStamp(dir, cached.entries) === cached.liveStamp) {
        return cached.entries;
      }
    }
  }
  const entries = listRunsUncached(dir);
  if (allowDirCache) {
    runsCatalogMemoByDir.set(dir, {
      dirKey: dir,
      dirMtimeMs,
      liveStamp: computeLiveManifestStamp(dir, entries),
      builtAt: Date.now(),
      entries,
    });
  }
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
    prompt_framing?: "standard" | "contrib";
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
      let manStat: fs.Stats;
      try {
        manStat = fs.statSync(man);
      } catch {
        continue;
      }
      const moPath = path.join(dir, name, "machine_only.json");
      let moMtimeMs = -1;
      let moSize = -1;
      try {
        const moSt = fs.statSync(moPath);
        moMtimeMs = moSt.mtimeMs;
        moSize = moSt.size;
      } catch {
        // no continuation file
      }
      const memoKey = `${dir}\0${name}\0${kind}`;
      const memoHit = runEntryMemo.get(memoKey);
      let entry: (typeof out)[number];
      if (
        memoHit &&
        memoHit.manMtimeMs === manStat.mtimeMs &&
        memoHit.manSize === manStat.size &&
        memoHit.moMtimeMs === moMtimeMs &&
        memoHit.moSize === moSize
      ) {
        entry = memoHit.entry;
      } else {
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
        const mtimeMs = manStat.mtimeMs;
        const manifestScore = typeof m.score === "number" && Number.isFinite(m.score) && m.score > 0 ? Math.round(m.score) : undefined;
        const afterlife = moMtimeMs >= 0 ? summarizeAfterlife(name, moPath, manifestScore) : null;
        const rulesSha = typeof m.rules_sha256 === "string" ? m.rules_sha256 : undefined;
        const promptFraming: "standard" | "contrib" =
          (rulesSha && rulesSha.startsWith("840d438b")) || /(?:^|-)contrib(?:$|-)/i.test(name)
            ? "contrib"
            : "standard";
        entry = {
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
          rules_sha256: rulesSha,
          fingerprint: typeof m.fingerprint === "string" ? m.fingerprint : undefined,
          prompt_framing: promptFraming,
          switches: m.switches && typeof m.switches === "object" ? m.switches : undefined,
          ...(afterlife ?? { afterlife_last_day: null, afterlife_accel: null, afterlife_regime: "none" }),
        };
        if (runEntryMemo.size >= MAX_RUN_ENTRY_MEMO) {
          const oldest = runEntryMemo.keys().next().value;
          if (oldest) runEntryMemo.delete(oldest);
        }
        runEntryMemo.set(memoKey, {
          manMtimeMs: manStat.mtimeMs,
          manSize: manStat.size,
          moMtimeMs,
          moSize,
          entry,
        });
      }
      const twin = out.find((r) => r.name === name);
      if (!twin) out.push(entry);
      else if (twin.live && !entry.live) Object.assign(twin, entry);   // a finished run: its final export wins
      break;                                                             // export exists: skip the live copy
    }
  }
  const playing = (r: { status: string }) => (r.status === "in progress" ? 1 : 0);
  return out.sort((a, b) => playing(b) - playing(a) || b.mtime - a.mtime);
}

// A research checkout can keep its multi-GB observer archive outside the
// working tree. Only completed exports are eligible. Local names win.
export function replayLibrary(dir: string, localRoot: string | null = path.join(repo, "runs")) {
  const root = fs.realpathSync.native(path.resolve(dir));
  const rows = listRuns(root).filter(r => !r.live && r.status === "complete" && /^[\w.-]+$/.test(r.name));
  const names = new Set(rows.map(r => r.name));
  function available(name: string) {
    return names.has(name) && (!localRoot || !fs.existsSync(path.join(localRoot, name)));
  }
  function resolve(name: string, suffix: string) {
    if (!available(name)) return null;
    const requested = path.resolve(root, name, suffix);
    try {
      // Do not follow links to a sibling run, a private export or another volume.
      if (fs.realpathSync.native(requested) !== requested || !fs.statSync(requested).isFile()) return null;
      return requested;
    } catch { return null; }
  }
  return {
    entries: () => rows.filter(r => available(r.name)),
    observer(rel: string) {
      const m = /^runs\/([\w.-]+)\/export\/observer\/(run_manifest\.json|(?:snapshots|aggregates|events)\/[\w-]+\.jsonl?)$/.exec(rel);
      if (!m) return null;
      const file = resolve(m[1]!, "export/observer/" + m[2]);
      return file && allowedFile([root], file, false);
    },
    continuation: (name: string) => resolve(name, "machine_only.json"),
  };
}

const PACK_FILE_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}\.epack$/;
const MERGED_CATALOG_TTL_MS = 5_000;

interface MergedCatalogMemo {
  builtAt: number;
  entries: Array<Record<string, unknown>>;
}
let mergedCatalogMemo: MergedCatalogMemo | null = null;

function hasEpacksDir(dir: string): boolean {
  const packsDir = path.join(dir, "packs");
  try {
    if (!fs.statSync(packsDir).isDirectory()) return false;
    return fs.readdirSync(packsDir).some((n) => n.endsWith(".epack"));
  } catch {
    return false;
  }
}

export function discoverPackSources(): string[] {
  const candidates = [
    process.env.ERIDU_PACKS_SOURCE?.trim(),
    hasEpacksDir(path.join(here, "dist")) ? path.join(here, "dist") : undefined,
    path.resolve(repo, "..", "pvb-astro", "public", "openeridu"),
    path.join(here, ".cloudflare", "output", "v1", "workers", "default", "assets"),
  ].filter((v): v is string => Boolean(v));

  const out: string[] = [];
  const seen = new Set<string>();
  for (const cand of candidates) {
    let resolved: string;
    try {
      resolved = fs.realpathSync.native(path.resolve(cand));
    } catch {
      continue;
    }
    if (seen.has(resolved)) continue;
    if (hasEpacksDir(resolved) || fs.existsSync(path.join(resolved, "runs.json"))) {
      seen.add(resolved);
      out.push(resolved);
    }
  }
  return out;
}

export function discoverArchiveRunRoots(): string[] {
  const candidates: string[] = [];
  const envRoots = (process.env.ERIDU_ARCHIVE_ROOTS ?? "").trim();
  if (envRoots) {
    for (const part of envRoots.split(path.delimiter)) {
      const clean = part.trim();
      if (clean) candidates.push(clean);
    }
  }
  const parent = path.dirname(repo);
  try {
    for (const entry of fs.readdirSync(parent, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^Eridu-/i.test(entry.name)) continue;
      const candRuns = path.join(parent, entry.name, "runs");
      try {
        if (fs.statSync(candRuns).isDirectory()) candidates.push(candRuns);
      } catch {
        /* ignore */
      }
    }
  } catch {
    /* ignore */
  }

  let localRunsReal: string | null = null;
  try {
    localRunsReal = fs.realpathSync.native(path.join(repo, "runs"));
  } catch {
    localRunsReal = path.resolve(repo, "runs");
  }

  const out: string[] = [];
  const seen = new Set<string>();
  for (const cand of candidates) {
    let resolved: string;
    try {
      resolved = fs.realpathSync.native(path.resolve(cand));
    } catch {
      continue;
    }
    if (resolved === localRunsReal || seen.has(resolved)) continue;
    seen.add(resolved);
    out.push(resolved);
  }
  return out;
}

function resolvePackFile(fname: string): string | null {
  if (!PACK_FILE_RE.test(fname) || fname.includes("..")) return null;
  for (const root of discoverPackSources()) {
    const packsDir = path.resolve(root, "packs");
    const target = path.resolve(packsDir, fname);
    if (!target.startsWith(packsDir + path.sep)) continue;
    try {
      if (fs.statSync(target).isFile()) return target;
    } catch {
      /* continue */
    }
  }
  return null;
}

function loadPackedCatalogRows(): Array<Record<string, unknown>> {
  for (const root of discoverPackSources()) {
    const runsPath = path.join(root, "runs.json");
    if (!fs.existsSync(runsPath)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(runsPath, "utf8")) as unknown;
      if (!Array.isArray(parsed) || parsed.length === 0) continue;
      const packsDir = path.join(root, "packs");
      const rows: Array<Record<string, unknown>> = [];
      for (const item of parsed) {
        if (!item || typeof item !== "object") continue;
        const rec = item as Record<string, unknown>;
        if (typeof rec.name !== "string" || !rec.name.trim()) continue;
        if (typeof rec.pack === "string" && rec.pack) {
          const fname = path.basename(rec.pack);
          if (!fs.existsSync(path.join(packsDir, fname))) continue;
        }
        rows.push({ ...rec });
      }
      if (rows.length > 0) return rows;
    } catch {
      /* continue */
    }
  }
  return [];
}

/**
 * Runs that finished after the frozen corpus (`npm run bench:add` writes `public/runs/index.json`, including the gov-*
 * pilots). `scripts/stage-deploy-packs.mjs` merges the same file into `dist/runs.json` for production, so dev and preview
 * must list it too, or Explorer never registers their `.epack` and falls back to a missing `observer/run_manifest.json`.
 */
export function loadPublicRunsIndexRows(viewerRoot = here): Array<Record<string, unknown>> {
  const indexPath = path.join(viewerRoot, "public", "runs", "index.json");
  try {
    const parsed = JSON.parse(fs.readFileSync(indexPath, "utf8")) as unknown;
    if (!Array.isArray(parsed)) return [];
    const rows: Array<Record<string, unknown>> = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      if (typeof rec.name !== "string" || !rec.name.trim() || typeof rec.base !== "string") continue;
      if (typeof rec.pack !== "string" || !rec.pack.trim()) continue;
      rows.push({ ...rec });
    }
    return rows;
  } catch {
    return [];
  }
}

function listMergedRunsCatalog(opts?: { bypassCache?: boolean; library?: ReturnType<typeof replayLibrary> }) {
  const now = Date.now();
  if (!opts?.bypassCache && mergedCatalogMemo && now - mergedCatalogMemo.builtAt < MERGED_CATALOG_TTL_MS) {
    return mergedCatalogMemo.entries;
  }
  const local = listRuns(undefined, { bypassCache: opts?.bypassCache });
  const liveLocal = local.filter((r) => r.live || r.status === "in progress");
  const localExports = local.filter((r) => !(r.live || r.status === "in progress"));
  const packed = loadPackedCatalogRows();

  const merged: Array<Record<string, unknown>> = [];
  const seen = new Set<string>();
  const addRows = (rows: ReadonlyArray<Record<string, unknown>>) => {
    for (const r of rows) {
      const name = typeof r.name === "string" ? r.name : "";
      if (!name || seen.has(name)) continue;
      seen.add(name);
      merged.push(r);
    }
  };

  // Precedence: live local > public/runs index > packed > local export > archive. The index wins over the frozen
  // packed catalog, as in `scripts/stage-deploy-packs.mjs`.
  addRows(liveLocal);
  addRows(loadPublicRunsIndexRows());
  addRows(packed);
  addRows(localExports);
  if (opts?.library) addRows(opts.library.entries());
  for (const archRoot of discoverArchiveRunRoots()) {
    try {
      const archRows = listRuns(archRoot, { useDirCache: true }).filter((r) => !r.live && r.status === "complete");
      addRows(archRows);
    } catch {
      /* ignore unreadable archive root */
    }
  }

  const playing = (r: Record<string, unknown>) => (r.status === "in progress" ? 1 : 0);
  const mtime = (r: Record<string, unknown>) => (typeof r.mtime === "number" ? r.mtime : 0);
  merged.sort((a, b) => playing(b) - playing(a) || mtime(b) - mtime(a));
  mergedCatalogMemo = { builtAt: Date.now(), entries: merged };
  return merged;
}

export function createRunsJsonHandler(dirOverride?: string, library?: ReturnType<typeof replayLibrary>) {
  return (
    req: { url?: string },
    res: { statusCode: number; setHeader: (k: string, v: string) => void; end: (body?: string) => void },
  ) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json");
    try {
      const bypassCache = typeof req?.url === "string" && /[?&]live=1(?:&|$)/.test(req.url);
      if (dirOverride) {
        const local = listRuns(dirOverride, { bypassCache });
        res.end(JSON.stringify(library ? [...local, ...library.entries()] : local));
        return;
      }
      res.end(JSON.stringify(listMergedRunsCatalog({ bypassCache, library })));
    } catch (err) {
      res.statusCode = 500;
      const message = err instanceof Error ? err.message : String(err ?? "Failed to read runs catalog");
      res.end(JSON.stringify({ error: message }));
    }
  };
}

// ---------------------------------------------------------------- Localhost-Only Experiment Runner Bridge (C5-LR-2)

export interface RunnerCapabilities {
  localRunner: boolean;
  privateMode: boolean;
  pythonAvailable: boolean;
  activeLiveRuns: number;
  maxSeats: number;
  presets: ("castle" | "machines" | "full")[];
}

export interface RunnerJobInfo {
  id: string;
  runId: string;
  mode: "sandbox_bot" | "afterlife";
  bot: "steward" | "builder";
  seats: number;
  days: number;
  committedDays: number;
  seed: string;
  preset: "castle" | "machines" | "full";
  status: "starting" | "running" | "exporting" | "complete" | "stopped" | "failed";
  startedAt: string;
  updatedAt: string;
  score?: number;
  error?: string;
  logs: string[];
}

export interface LiveRunTailResponse {
  run: string;
  lines: string[];
  source: string | null;
  paceSecPerDay?: number | null;
  etaSeconds?: number | null;
  heartbeat?: {
    day?: number;
    seats?: number;
    pid?: number;
    codexWeeklyPctLeft?: number | null;
    freeRamGb?: number | null;
    updatedAt?: string;
  } | null;
}

export interface ValidatedAfterlifeStart {
  runId: string;
  to: number;
  seats: number;
  seed: string;
  committedDays: number;
}

export interface ValidatedSandboxStart {
  runId: string;
  mode: "sandbox_bot";
  bot: "steward" | "builder";
  seats: number;
  days: number;
  seed: string;
  preset: "castle" | "machines" | "full";
}

const ALLOWED_SANDBOX_PRESETS = new Set(["castle", "machines", "full"]);
const ALLOWED_SANDBOX_BOTS = new Set(["steward", "builder"]);
const SANDBOX_RUN_ID_RE = /^sandbox-[a-z0-9_-]{3,40}$/;
const SAFE_RUN_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/;
const SANDBOX_SEED_RE = /^[a-zA-Z0-9_-]{1,24}$/;
const SANDBOX_JOB_ID_RE = /^job-[a-z0-9_-]{4,40}$/;
const LOOPBACK_ADDRS = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const LOOPBACK_HOST_RE = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i;
const LOOPBACK_ORIGIN_RE = /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i;
const MAX_CONCURRENT_SANDBOX_JOBS = 2;
const MAX_JOB_LOG_LINES = 80;
const MAX_TAIL_BYTES = 16 * 1024;
const MAX_JSON_BODY_BYTES = 8 * 1024;

/** Strictly enforce localhost-only loopback access + same-origin CSRF protection for `/api/*` runner routes. */
export function isLocalRunnerRequest(req: {
  socket?: { remoteAddress?: string | null };
  headers?: Record<string, string | string[] | undefined>;
  method?: string;
}): { ok: boolean; reason?: string } {
  const remote = (req.socket?.remoteAddress ?? "").trim();
  if (!LOOPBACK_ADDRS.has(remote)) {
    return { ok: false, reason: "Runner API is restricted to localhost loopback (127.0.0.1 / ::1)" };
  }
  const rawHost = Array.isArray(req.headers?.host) ? req.headers?.host[0] : req.headers?.host;
  if (rawHost && !LOOPBACK_HOST_RE.test(rawHost.trim())) {
    return { ok: false, reason: "Invalid Host header for localhost runner API" };
  }
  const rawOrigin = Array.isArray(req.headers?.origin) ? req.headers?.origin[0] : req.headers?.origin;
  if (rawOrigin) {
    const origin = rawOrigin.trim();
    if (!LOOPBACK_ORIGIN_RE.test(origin)) {
      return { ok: false, reason: "Cross-origin requests to localhost runner API are forbidden" };
    }
    if (rawHost) {
      try {
        const parsed = new URL(origin);
        if (parsed.host.toLowerCase() !== rawHost.trim().toLowerCase()) {
          return { ok: false, reason: "Origin host mismatch" };
        }
      } catch {
        return { ok: false, reason: "Malformed Origin header" };
      }
    }
  }
  return { ok: true };
}

/** Validate & normalize a `POST /api/jobs/start` request against the strict zero-key sandbox allowlist. */
export function validateSandboxStartPayload(
  raw: unknown,
  opts?: { runsRoot?: string; existingRunNames?: ReadonlySet<string> },
): { ok: true; value: ValidatedSandboxStart } | { ok: false; status: number; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, status: 400, error: "Request body must be a JSON object" };
  }
  const body = raw as Record<string, unknown>;
  if (body.mode !== "sandbox_bot") {
    return { ok: false, status: 400, error: 'Only mode="sandbox_bot" is permitted on the local runner bridge' };
  }
  const botRaw = body.bot === undefined ? "steward" : body.bot;
  if (typeof botRaw !== "string" || !ALLOWED_SANDBOX_BOTS.has(botRaw)) {
    return { ok: false, status: 400, error: 'bot must be "steward" or "builder"' };
  }
  const seats = Number(body.seats);
  if (!Number.isInteger(seats) || seats < 1 || seats > 20) {
    return { ok: false, status: 400, error: "seats must be an integer between 1 and 20" };
  }
  const days = Number(body.days);
  if (!Number.isInteger(days) || days < 5 || days > 100) {
    return { ok: false, status: 400, error: "days must be an integer between 5 and 100" };
  }
  const seedRaw = body.seed === undefined ? "1" : String(body.seed).trim();
  if (!SANDBOX_SEED_RE.test(seedRaw)) {
    return { ok: false, status: 400, error: "seed must match /^[a-zA-Z0-9_-]{1,24}$/" };
  }
  const presetRaw = body.preset === undefined ? "castle" : body.preset;
  if (typeof presetRaw !== "string" || !ALLOWED_SANDBOX_PRESETS.has(presetRaw)) {
    return { ok: false, status: 400, error: 'preset must be one of "castle", "machines", "full"' };
  }

  let runId: string;
  if (body.runId === undefined || body.runId === null || String(body.runId).trim() === "") {
    const suffix = crypto.randomBytes(2).toString("hex");
    const safeSeed = seedRaw.toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 8) || "1";
    runId = `sandbox-${presetRaw}-n${seats}-s${safeSeed}-${suffix}`;
  } else {
    if (typeof body.runId !== "string") {
      return { ok: false, status: 400, error: "runId must be a string" };
    }
    const candidate = body.runId.trim();
    if (candidate.includes("..") || candidate.includes("/") || candidate.includes("\\") || !SANDBOX_RUN_ID_RE.test(candidate)) {
      return {
        ok: false,
        status: 400,
        error: "runId must match /^sandbox-[a-z0-9_-]{3,40}$/ with no path separators",
      };
    }
    runId = candidate;
  }

  if (opts?.existingRunNames?.has(runId)) {
    return { ok: false, status: 409, error: `Run "${runId}" already exists; choose a fresh sandbox-* runId` };
  }
  if (opts?.runsRoot) {
    const resolvedRoot = path.resolve(opts.runsRoot);
    const targetDir = path.resolve(resolvedRoot, runId);
    if (!targetDir.startsWith(resolvedRoot + path.sep)) {
      return { ok: false, status: 400, error: "runId escapes runs directory" };
    }
    if (fs.existsSync(targetDir)) {
      return { ok: false, status: 409, error: `Run "${runId}" already exists on disk; overwriting is disabled` };
    }
  }

  return {
    ok: true,
    value: {
      runId,
      mode: "sandbox_bot",
      bot: botRaw as "steward" | "builder",
      seats,
      days,
      seed: seedRaw,
      preset: presetRaw as "castle" | "machines" | "full",
    },
  };
}

/** Validate a `POST /api/jobs/afterlife` payload against existing completed runs lacking `machine_only.json`. */
export function validateAfterlifeStartPayload(
  raw: unknown,
  opts: { runsRoot: string; activeRunIds?: ReadonlySet<string> },
): { ok: true; value: ValidatedAfterlifeStart } | { ok: false; status: number; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, status: 400, error: "Request body must be a JSON object" };
  }
  const body = raw as Record<string, unknown>;
  if (typeof body.runId !== "string" || !body.runId.trim()) {
    return { ok: false, status: 400, error: "runId is required" };
  }
  const runId = body.runId.trim();
  if (runId.includes("..") || runId.includes("/") || runId.includes("\\") || !SAFE_RUN_NAME_RE.test(runId)) {
    return { ok: false, status: 400, error: "runId must match /^[a-zA-Z0-9._-]{1,80}$/ with no path separators" };
  }
  const to = body.to === undefined || body.to === null ? 400 : Number(body.to);
  if (!Number.isInteger(to) || to < 120 || to > 400) {
    return { ok: false, status: 400, error: "to must be an integer between 120 and 400" };
  }
  if (opts.activeRunIds?.has(runId)) {
    return { ok: false, status: 409, error: `An afterlife continuation job for "${runId}" is already active` };
  }
  const resolvedRoot = path.resolve(opts.runsRoot);
  const targetDir = path.resolve(resolvedRoot, runId);
  if (!targetDir.startsWith(resolvedRoot + path.sep)) {
    return { ok: false, status: 400, error: "runId escapes runs directory" };
  }
  const manifestPath = path.join(targetDir, "export", "observer", "run_manifest.json");
  const sqlitePath = path.join(targetDir, "run.sqlite");
  if (!fs.existsSync(manifestPath) || !fs.existsSync(sqlitePath)) {
    return { ok: false, status: 404, error: `Completed run "${runId}" with export/ and run.sqlite was not found` };
  }
  const moPath = path.join(targetDir, "machine_only.json");
  if (fs.existsSync(moPath)) {
    return { ok: false, status: 409, error: `Run "${runId}" already has machine_only.json` };
  }
  let manifest: { n?: number; seed?: string; committed_days?: number; days?: number; status?: string };
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as typeof manifest;
  } catch {
    return { ok: false, status: 400, error: `Cannot read export manifest for "${runId}"` };
  }
  const committedDays = Number(manifest.committed_days ?? manifest.days ?? 100);
  if (manifest.status === "in progress" || (typeof manifest.days === "number" && committedDays < manifest.days)) {
    return { ok: false, status: 400, error: `Run "${runId}" is still in progress; wait until Act I completes` };
  }
  if (to <= committedDays) {
    return { ok: false, status: 400, error: `Target day (${to}) must exceed committed days (${committedDays})` };
  }
  return {
    ok: true,
    value: {
      runId,
      to,
      seats: typeof manifest.n === "number" && manifest.n > 0 ? manifest.n : 5,
      seed: typeof manifest.seed === "string" ? manifest.seed : "1",
      committedDays,
    },
  };
}

/** Redact local OS user home directory paths (`C:\Users\<user>`, `/Users/<user>`, `/home/<user>`) to `~` so usernames never leak into the UI. */
export function redactSensitiveHomePaths(text: string): string {
  return text
    .replace(/[A-Za-z]:\\Users\\[^\\/\s"'`<>|]+/gi, "~")
    .replace(/[A-Za-z]:\/Users\/[^\\/\s"'`<>|]+/gi, "~")
    .replace(/(?<![A-Za-z0-9_])(?:\/Users|\/home)\/[^\\/\s"'`<>|]+/g, "~");
}

function formatCompactCount(val: number): string {
  const abs = Math.abs(val);
  if (abs >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${Math.round(val / 1_000)}k`;
  if (abs >= 1_000) return `${(val / 1_000).toFixed(1)}k`;
  return String(Math.round(val));
}

function formatCompactEta(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  return remM > 0 ? `${h}h ${remM}m` : `${h}h`;
}

/** Estimate real-time simulation pace (`paceSecPerDay`) & remaining `etaSeconds` from `.live.log` export timestamps or run elapsed wall time. */
export function computeLivePaceAndEta(opts: {
  liveLogLines?: readonly string[] | null;
  committedDays: number;
  targetDays: number;
  manifestMtimeMs?: number;
  startTimeMs?: number;
}): { paceSecPerDay: number | null; etaSeconds: number | null } {
  const { liveLogLines, committedDays, targetDays, manifestMtimeMs, startTimeMs } = opts;
  if (!Number.isFinite(committedDays) || committedDays <= 0) {
    return { paceSecPerDay: null, etaSeconds: null };
  }

  let spanSec: number | null = null;
  if (Array.isArray(liveLogLines) && liveLogLines.length >= 2) {
    let firstAbs: number | null = null;
    let prevAbs: number | null = null;
    let dayOffset = 0;
    for (const ln of liveLogLines) {
      const m = /^(\d{2}):(\d{2}):(\d{2})\b/.exec(ln.trim());
      if (!m) continue;
      const tod = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
      let abs = dayOffset + tod;
      if (prevAbs !== null && abs < prevAbs - 3600) {
        dayOffset += 86400;
        abs = dayOffset + tod;
      }
      if (firstAbs === null) firstAbs = abs;
      prevAbs = abs;
    }
    if (firstAbs !== null && prevAbs !== null && prevAbs - firstAbs >= 5) {
      spanSec = prevAbs - firstAbs;
    }
  }

  if (
    spanSec === null &&
    typeof manifestMtimeMs === "number" &&
    typeof startTimeMs === "number" &&
    manifestMtimeMs > startTimeMs
  ) {
    const wallSec = (manifestMtimeMs - startTimeMs) / 1000;
    if (wallSec >= 5 && wallSec <= 86400 * 14) {
      spanSec = wallSec;
    }
  }

  if (spanSec === null) {
    return { paceSecPerDay: null, etaSeconds: null };
  }
  const pace = Math.round((spanSec / committedDays) * 10) / 10;
  if (!Number.isFinite(pace) || pace <= 0 || pace > 86400) {
    return { paceSecPerDay: null, etaSeconds: null };
  }
  const remaining = targetDays > committedDays ? targetDays - committedDays : 0;
  const etaSeconds = remaining > 0 ? Math.round(remaining * pace) : null;
  return { paceSecPerDay: pace, etaSeconds };
}

function readBoundedEventSampleLines(allowedRoot: string, eventsPath: string, edgeBytes = 128 * 1024): string[] {
  try {
    const realRoot = fs.realpathSync.native(allowedRoot);
    const realFile = fs.realpathSync.native(eventsPath);
    const rel = path.relative(
      process.platform === "win32" ? realRoot.toLowerCase() : realRoot,
      process.platform === "win32" ? realFile.toLowerCase() : realFile,
    );
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return [];
    const st = fs.statSync(realFile);
    if (!st.isFile() || st.size <= 0) return [];
    const fd = fs.openSync(realFile, "r");
    try {
      if (st.size <= edgeBytes * 2) {
        const buf = Buffer.alloc(st.size);
        fs.readSync(fd, buf, 0, st.size, 0);
        return buf.toString("utf8").split(/\r?\n/).filter((l) => l.trim().length > 0);
      }
      const headBuf = Buffer.alloc(edgeBytes);
      const tailBuf = Buffer.alloc(edgeBytes);
      fs.readSync(fd, headBuf, 0, edgeBytes, 0);
      fs.readSync(fd, tailBuf, 0, edgeBytes, st.size - edgeBytes);
      const headLines = headBuf.toString("utf8").split(/\r?\n/);
      headLines.pop(); // drop potentially truncated final line
      const tailText = tailBuf.toString("utf8");
      const firstNl = tailText.indexOf("\n");
      const tailLines = (firstNl >= 0 ? tailText.slice(firstNl + 1) : tailText).split(/\r?\n/);
      return [...headLines, ...tailLines].filter((l) => l.trim().length > 0);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return [];
  }
}

/** Synthesize concise, PII-safe Live Observer telemetry lines from `live/observer/aggregates/daily_summary.json` & latest `events/day-NNN.jsonl`. */
export function buildLiveObserverPulseLines(
  allowedRoot: string,
  observerDir: string,
  opts?: { committedDays?: number; targetDays?: number; paceSecPerDay?: number | null; etaSeconds?: number | null; lastExportTick?: string | null },
): string[] {
  const out: string[] = [];
  let latestDay = opts?.committedDays ?? 0;

  if (opts?.lastExportTick || opts?.paceSecPerDay) {
    const parts: string[] = [];
    if (opts.lastExportTick) parts.push(`last export ${opts.lastExportTick}`);
    if (typeof opts.paceSecPerDay === "number" && opts.paceSecPerDay > 0) {
      parts.push(`pace ~${Math.round(opts.paceSecPerDay)}s/day`);
    }
    if (typeof opts.etaSeconds === "number" && opts.etaSeconds > 0 && opts.targetDays) {
      parts.push(`ETA ~${formatCompactEta(opts.etaSeconds)} to D${opts.targetDays}`);
    }
    if (parts.length > 0) {
      out.push(`[live] ${parts.join(" · ")}`);
    }
  }

  const summaryPath = path.join(observerDir, "aggregates", "daily_summary.json");
  try {
    const realRoot = fs.realpathSync.native(allowedRoot);
    if (fs.existsSync(summaryPath)) {
      const realSum = fs.realpathSync.native(summaryPath);
      const rel = path.relative(
        process.platform === "win32" ? realRoot.toLowerCase() : realRoot,
        process.platform === "win32" ? realSum.toLowerCase() : realSum,
      );
      if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) {
        const st = fs.statSync(realSum);
        if (st.isFile() && st.size <= 8 * 1024 * 1024) {
          const doc = JSON.parse(fs.readFileSync(realSum, "utf8")) as {
            days?: Array<{
              day?: number;
              score?: number;
              workers?: number;
              orders_settled?: number;
              posts?: number;
              refusals?: number;
              automation?: { policies?: number; signals?: number };
            }>;
          };
          const days = Array.isArray(doc?.days) ? doc.days : [];
          if (days.length > 0) {
            const sliceStart = Math.max(0, days.length - 5);
            for (let i = sliceStart; i < days.length; i++) {
              const cur = days[i]!;
              const prev = i > 0 ? days[i - 1] : null;
              const dNum = typeof cur.day === "number" ? cur.day : i + 1;
              if (dNum > latestDay) latestDay = dNum;
              const score = typeof cur.score === "number" ? cur.score : 0;
              const delta = prev && typeof prev.score === "number" ? score - prev.score : null;
              const deltaTxt = delta !== null ? ` (${delta >= 0 ? "+" : ""}${formatCompactCount(delta)})` : "";
              const workers = typeof cur.workers === "number" ? ` · workers ${formatCompactCount(cur.workers)}` : "";
              const pol = typeof cur.automation?.policies === "number" ? ` · pol ${cur.automation.policies}` : "";
              const orders = typeof cur.orders_settled === "number" ? ` · orders ${cur.orders_settled}` : "";
              const ref = typeof cur.refusals === "number" ? ` · refusals ${cur.refusals}` : "";
              out.push(`[observer] D${dNum} score ${formatCompactCount(score)}${deltaTxt}${workers}${pol}${orders}${ref}`);
            }
          }
        }
      }
    }
  } catch {
    // non-fatal if mid-export
  }

  if (latestDay > 0) {
    const dayPad = String(latestDay).padStart(3, "0");
    const eventsPath = path.join(observerDir, "events", `day-${dayPad}.jsonl`);
    const sampleLines = readBoundedEventSampleLines(allowedRoot, eventsPath);
    if (sampleLines.length > 0) {
      let builds = 0;
      let monuments = 0;
      let refusals = 0;
      const boardHighlights: string[] = [];
      const milestoneHighlights: string[] = [];
      for (const raw of sampleLines) {
        if (
          !raw.includes('"building_placed"') &&
          !raw.includes('"castle_completed"') &&
          !raw.includes('"monument_completed"') &&
          !raw.includes('"monument_progressed"') &&
          !raw.includes('"board_posted"') &&
          !raw.includes('"action_refused"')
        ) {
          continue;
        }
        try {
          const ev = JSON.parse(raw) as { type?: string; seat?: string | null; data?: Record<string, unknown> };
          if (ev.type === "building_placed") {
            builds++;
          } else if (ev.type === "action_refused") {
            refusals++;
          } else if (ev.type === "castle_completed") {
            monuments++;
            if (milestoneHighlights.length < 2) {
              milestoneHighlights.push(`[event] D${latestDay} Citadel completed L${String(ev.data?.level ?? "?")}`);
            }
          } else if (ev.type === "monument_completed" || ev.type === "monument_progressed") {
            monuments++;
            if (milestoneHighlights.length < 2 && ev.type === "monument_completed") {
              milestoneHighlights.push(`[event] D${latestDay} Monument completed: ${String(ev.data?.kind ?? "monument")}`);
            }
          } else if (ev.type === "board_posted" && boardHighlights.length < 2) {
            const txt = String(ev.data?.text ?? "").replace(/\s+/g, " ").trim();
            if (txt) {
              const snippet = txt.length > 78 ? `${txt.slice(0, 75)}…` : txt;
              boardHighlights.push(`[board] ${ev.seat ?? "City"}: ${redactSensitiveHomePaths(snippet)}`);
            }
          }
        } catch {
          // skip malformed line
        }
      }
      if (builds > 0 || monuments > 0 || refusals > 0 || boardHighlights.length > 0) {
        const counts = [
          builds > 0 ? `${builds} builds` : null,
          monuments > 0 ? `${monuments} monument/citadel` : null,
          boardHighlights.length > 0 ? `${boardHighlights.length}+ board posts` : null,
          refusals > 0 ? `${refusals} refusals` : null,
        ].filter(Boolean);
        if (counts.length > 0) {
          out.push(`[observer] D${latestDay} sample: ${counts.join(" · ")}`);
        }
      }
      out.push(...milestoneHighlights, ...boardHighlights);
    }
  }

  return out.map(redactSensitiveHomePaths);
}

/** Read at most the last `maxBytes` bytes & `maxLines` non-empty lines from a log file inside `allowedRoot` (with OS home-path PII redaction). */
export function readBoundedTailLines(
  allowedRoot: string,
  candidatePath: string,
  maxLines = MAX_JOB_LOG_LINES,
  maxBytes = MAX_TAIL_BYTES,
): string[] | null {
  try {
    const realRoot = fs.realpathSync.native(allowedRoot);
    const realFile = fs.realpathSync.native(candidatePath);
    const rel = path.relative(
      process.platform === "win32" ? realRoot.toLowerCase() : realRoot,
      process.platform === "win32" ? realFile.toLowerCase() : realFile,
    );
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null;
    const st = fs.statSync(realFile);
    if (!st.isFile()) return null;
    const readLen = Math.min(st.size, maxBytes);
    if (readLen <= 0) return [];
    const start = Math.max(0, st.size - readLen);
    const buf = Buffer.alloc(readLen);
    const fd = fs.openSync(realFile, "r");
    try {
      fs.readSync(fd, buf, 0, readLen, start);
    } finally {
      fs.closeSync(fd);
    }
    let text = buf.toString("utf8");
    if (start > 0) {
      const nl = text.indexOf("\n");
      if (nl >= 0) text = text.slice(nl + 1);
    }
    const lines = text
      .split(/\r?\n/)
      .map((l) => redactSensitiveHomePaths(l.trimEnd()))
      .filter((l) => l.length > 0);
    return lines.length > maxLines ? lines.slice(-maxLines) : lines;
  } catch {
    return null;
  }
}

let cachedPythonExe: string | null | undefined = undefined;
function detectPythonExecutable(): string | null {
  if (cachedPythonExe !== undefined) return cachedPythonExe;
  const candidates = [
    process.env.ERIDU_PYTHON?.trim(),
    process.platform === "win32"
      ? path.join(process.env.LOCALAPPDATA ?? "", "Programs", "Python", "Python312", "python.exe")
      : undefined,
    "python",
    "python3",
  ].filter((c): c is string => Boolean(c));
  for (const exe of candidates) {
    if (path.isAbsolute(exe) && !fs.existsSync(exe)) continue;
    try {
      const check = spawnSync(exe, ["--version"], {
        stdio: "ignore",
        timeout: 3000,
        shell: false,
        windowsHide: true,
      });
      if (check.status === 0) {
        cachedPythonExe = exe;
        return exe;
      }
    } catch {
      // try next candidate
    }
  }
  cachedPythonExe = null;
  return null;
}

interface ManagedRunnerJob {
  info: RunnerJobInfo;
  proc: ChildProcess | null;
}

function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (chunk: Buffer | string) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > MAX_JSON_BODY_BYTES) {
        reject(new Error("Request body exceeds 8 KB limit"));
        req.destroy();
        return;
      }
      chunks.push(buf);
    });
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8").trim();
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error("Malformed JSON request body"));
      }
    });
    req.on("error", reject);
  });
}

function appendJobLog(job: RunnerJobInfo, line: string) {
  const clean = redactSensitiveHomePaths(line.replace(/\r$/, "").trimEnd());
  if (!clean) return;
  job.logs.push(clean);
  if (job.logs.length > MAX_JOB_LOG_LINES) {
    job.logs.splice(0, job.logs.length - MAX_JOB_LOG_LINES);
  }
  job.updatedAt = new Date().toISOString();
  const statusMatch = /\[sandbox\]\s+status=(starting|running|exporting|complete|stopped|failed)\b/.exec(clean);
  if (statusMatch) {
    job.status = statusMatch[1] as RunnerJobInfo["status"];
  }
  const dayMatch = /\bday=(\d+)\/(\d+)\b/.exec(clean);
  if (dayMatch) {
    const committed = Number(dayMatch[1]);
    if (Number.isFinite(committed) && committed > job.committedDays) {
      job.committedDays = committed;
    }
  }
  const scoreMatch = /\bscore=(-?\d+)\b/.exec(clean);
  if (scoreMatch) {
    const score = Number(scoreMatch[1]);
    if (Number.isFinite(score)) job.score = score;
  }
  const moDoneMatch = /day\s+\d+\s+[\d,]+\s*->\s*day\s+(\d+)\s+([\d,]+)/i.exec(clean);
  if (moDoneMatch) {
    const endDay = Number(moDoneMatch[1]);
    const endScore = Number(moDoneMatch[2]!.replace(/,/g, ""));
    if (Number.isFinite(endDay) && endDay > job.committedDays) job.committedDays = endDay;
    if (Number.isFinite(endScore)) job.score = endScore;
  }
  if (clean.includes("live_exported") || clean.includes("status=complete") || clean.includes("status=stopped") || moDoneMatch) {
    invalidateRunsCatalogMemo();
  }
}

export function createRunnerBridge(opts?: {
  repoRoot?: string;
  runsRoot?: string;
  pythonExe?: string | null;
  spawnFn?: typeof spawn;
}) {
  const bridgeRepo = opts?.repoRoot ?? repo;
  const bridgeRunsRoot = opts?.runsRoot ?? path.join(bridgeRepo, "runs");
  const spawnImpl = opts?.spawnFn ?? spawn;
  const jobs = new Map<string, ManagedRunnerJob>();

  const sendJson = (res: ServerResponse, status: number, body: unknown) => {
    res.statusCode = status;
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(body));
  };

  const guardLocal = (req: IncomingMessage, res: ServerResponse): boolean => {
    const check = isLocalRunnerRequest(req);
    if (!check.ok) {
      sendJson(res, 403, { error: check.reason ?? "Forbidden" });
      return false;
    }
    return true;
  };

  const listJobInfos = (): RunnerJobInfo[] =>
    Array.from(jobs.values())
      .map((j) => ({ ...j.info, logs: [...j.info.logs] }))
      .sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1));

  const activeJobCount = (): number => {
    let count = 0;
    for (const j of jobs.values()) {
      if (j.info.status === "starting" || j.info.status === "running" || j.info.status === "exporting") {
        count++;
      }
    }
    return count;
  };

  const handleCapabilities = (req: IncomingMessage, res: ServerResponse) => {
    if (!guardLocal(req, res)) return;
    if ((req.method ?? "GET").toUpperCase() !== "GET") {
      sendJson(res, 405, { error: "Method not allowed" });
      return;
    }
    const py = opts?.pythonExe !== undefined ? opts.pythonExe : detectPythonExecutable();
    let activeLiveRuns = 0;
    try {
      const catalog = listRuns(opts?.runsRoot);
      activeLiveRuns = catalog.filter((r) => r.live || r.status === "in progress").length;
    } catch {
      activeLiveRuns = 0;
    }
    const caps: RunnerCapabilities = {
      localRunner: true,
      privateMode: process.env.ERIDU_PRIVATE === "1",
      pythonAvailable: Boolean(py),
      activeLiveRuns,
      maxSeats: 20,
      presets: ["castle", "machines", "full"],
    };
    sendJson(res, 200, caps);
  };

  const handleLiveTail = (req: IncomingMessage, res: ServerResponse) => {
    if (!guardLocal(req, res)) return;
    if ((req.method ?? "GET").toUpperCase() !== "GET") {
      sendJson(res, 405, { error: "Method not allowed" });
      return;
    }
    let runParam = "";
    try {
      const parsedUrl = new URL(req.url ?? "/", "http://127.0.0.1");
      runParam = (parsedUrl.searchParams.get("run") ?? "").trim();
    } catch {
      runParam = "";
    }
    if (
      !runParam ||
      runParam.includes("..") ||
      runParam.includes("/") ||
      runParam.includes("\\") ||
      !SAFE_RUN_NAME_RE.test(runParam)
    ) {
      sendJson(res, 400, { error: "Invalid run parameter (expected /^[a-zA-Z0-9._-]{1,80}$/)" });
      return;
    }

    const resolvedRoot = path.resolve(bridgeRunsRoot);
    const primaryLogPath = path.resolve(resolvedRoot, `${runParam}.log`);
    const liveLogPath = path.resolve(resolvedRoot, `${runParam}.live.log`);

    const primaryTail = primaryLogPath.startsWith(resolvedRoot + path.sep)
      ? readBoundedTailLines(resolvedRoot, primaryLogPath, MAX_JOB_LOG_LINES, MAX_TAIL_BYTES)
      : null;
    const liveLogTail = liveLogPath.startsWith(resolvedRoot + path.sep)
      ? readBoundedTailLines(resolvedRoot, liveLogPath, MAX_JOB_LOG_LINES, MAX_TAIL_BYTES)
      : null;

    let primaryLogMtimeMs = 0;
    try {
      if (primaryTail !== null) primaryLogMtimeMs = fs.statSync(primaryLogPath).mtimeMs;
    } catch {
      primaryLogMtimeMs = 0;
    }

    let lines: string[] = [];
    let source: string | null = null;
    if (primaryTail !== null && primaryTail.length > 0) {
      lines = [...primaryTail];
      source = `${runParam}.log`;
    } else if (liveLogTail !== null && liveLogTail.length > 0) {
      lines = [...liveLogTail];
      source = `${runParam}.live.log`;
    } else if (primaryTail !== null) {
      source = `${runParam}.log`;
    } else if (liveLogTail !== null) {
      source = `${runParam}.live.log`;
    }

    let heartbeat: LiveRunTailResponse["heartbeat"] = null;
    const statusPath = path.resolve(resolvedRoot, "codex_contrib_status.json");
    if (statusPath.startsWith(resolvedRoot + path.sep) && fs.existsSync(statusPath)) {
      try {
        const statusDoc = JSON.parse(fs.readFileSync(statusPath, "utf8")) as {
          active?: Record<string, { day?: number; pid?: number; seats?: number }>;
          codex_weekly_pct_left?: number | null;
          free_ram_gb?: number | null;
          updated_at?: string;
        };
        const act = statusDoc.active?.[runParam];
        if (act) {
          heartbeat = {
            day: typeof act.day === "number" ? act.day : undefined,
            seats: typeof act.seats === "number" ? act.seats : undefined,
            pid: typeof act.pid === "number" ? act.pid : undefined,
            codexWeeklyPctLeft:
              typeof statusDoc.codex_weekly_pct_left === "number" ? statusDoc.codex_weekly_pct_left : null,
            freeRamGb: typeof statusDoc.free_ram_gb === "number" ? statusDoc.free_ram_gb : null,
            updatedAt: typeof statusDoc.updated_at === "string" ? statusDoc.updated_at : undefined,
          };
        }
      } catch {
        // Non-fatal if status file is mid-write
      }
    }

    const liveObserverDir = path.resolve(resolvedRoot, runParam, "live", "observer");
    const liveManPath = path.resolve(liveObserverDir, "run_manifest.json");
    const expManPath = path.resolve(resolvedRoot, runParam, "export", "observer", "run_manifest.json");
    const hasLiveMan = liveManPath.startsWith(resolvedRoot + path.sep) && fs.existsSync(liveManPath);
    const hasExpMan = expManPath.startsWith(resolvedRoot + path.sep) && fs.existsSync(expManPath);
    const runDirExists = hasLiveMan || hasExpMan;

    let committedDays = heartbeat?.day ?? 0;
    let targetDays = 100;
    let liveManMtimeMs = 0;
    if (hasLiveMan) {
      try {
        const lm = JSON.parse(fs.readFileSync(liveManPath, "utf8")) as {
          committed_days?: number;
          days?: number;
          n?: number;
        };
        const st = fs.statSync(liveManPath);
        liveManMtimeMs = st.mtimeMs;
        if (typeof lm.committed_days === "number") committedDays = lm.committed_days;
        if (typeof lm.days === "number" && lm.days > 0) targetDays = lm.days;
        if (!heartbeat) {
          heartbeat = {
            day: typeof lm.committed_days === "number" ? lm.committed_days : undefined,
            seats: typeof lm.n === "number" ? lm.n : undefined,
            updatedAt: new Date(st.mtimeMs).toISOString(),
          };
        }
      } catch {
        // ignore transient read
      }
    }

    const { paceSecPerDay, etaSeconds } = computeLivePaceAndEta({
      liveLogLines: liveLogTail,
      committedDays,
      targetDays,
      manifestMtimeMs: liveManMtimeMs || undefined,
      startTimeMs: primaryLogMtimeMs || undefined,
    });

    const lastExportTick =
      liveLogTail && liveLogTail.length > 0
        ? (/^(\d{2}:\d{2}:\d{2})\b/.exec(liveLogTail[liveLogTail.length - 1] ?? "")?.[1] ?? null)
        : null;

    const rawLogSparseOrStale =
      primaryTail === null ||
      primaryTail.length < 6 ||
      (liveManMtimeMs > 0 && primaryLogMtimeMs > 0 && liveManMtimeMs - primaryLogMtimeMs > 60_000);

    if (hasLiveMan && rawLogSparseOrStale) {
      const pulseLines = buildLiveObserverPulseLines(resolvedRoot, liveObserverDir, {
        committedDays,
        targetDays,
        paceSecPerDay,
        etaSeconds,
        lastExportTick,
      });
      if (pulseLines.length > 0) {
        const baseLines = primaryTail && primaryTail.length > 0 ? primaryTail.slice(-4) : [];
        lines = [...baseLines, ...pulseLines].slice(-MAX_JOB_LOG_LINES);
        source = baseLines.length > 0 ? `${runParam}.log + live/observer` : "live/observer";
      }
    }

    if (!source && !heartbeat && !runDirExists) {
      sendJson(res, 404, { error: `No live log or run metadata found for "${runParam}"` });
      return;
    }

    const payload: LiveRunTailResponse = {
      run: runParam,
      lines,
      source,
      paceSecPerDay,
      etaSeconds,
      heartbeat,
    };
    sendJson(res, 200, payload);
  };

  const handleJobs = (req: IncomingMessage, res: ServerResponse) => {
    if (!guardLocal(req, res)) return;
    const method = (req.method ?? "GET").toUpperCase();
    const rawUrl = (req.url ?? "/").split("?")[0] ?? "/";

    if (method === "GET" && (rawUrl === "/" || rawUrl === "")) {
      sendJson(res, 200, { jobs: listJobInfos() });
      return;
    }

    if (method === "POST" && rawUrl === "/start") {
      if (activeJobCount() >= MAX_CONCURRENT_SANDBOX_JOBS) {
        sendJson(res, 429, { error: `At most ${MAX_CONCURRENT_SANDBOX_JOBS} concurrent sandbox jobs are allowed` });
        return;
      }
      const py = opts?.pythonExe !== undefined ? opts.pythonExe : detectPythonExecutable();
      if (!py) {
        sendJson(res, 503, { error: "Python interpreter not found; set ERIDU_PYTHON or install Python 3.12" });
        return;
      }
      const scriptPath = path.resolve(bridgeRepo, "tools", "sandbox_run.py");
      if (!fs.existsSync(scriptPath)) {
        sendJson(res, 503, { error: "tools/sandbox_run.py is missing" });
        return;
      }
      readJsonBody(req)
        .then((body) => {
          const activeNames = new Set(Array.from(jobs.values()).map((j) => j.info.runId));
          const check = validateSandboxStartPayload(body, { runsRoot: bridgeRunsRoot, existingRunNames: activeNames });
          if (!check.ok) {
            sendJson(res, check.status, { error: check.error });
            return;
          }
          const cfg = check.value;
          const targetDir = path.resolve(bridgeRunsRoot, cfg.runId);
          fs.mkdirSync(bridgeRunsRoot, { recursive: true });
          const id = `job-${crypto.randomBytes(4).toString("hex")}`;
          const now = new Date().toISOString();
          const info: RunnerJobInfo = {
            id,
            runId: cfg.runId,
            mode: cfg.mode,
            bot: cfg.bot,
            seats: cfg.seats,
            days: cfg.days,
            committedDays: 0,
            seed: cfg.seed,
            preset: cfg.preset,
            status: "starting",
            startedAt: now,
            updatedAt: now,
            logs: [`[bridge] spawning ${cfg.bot} sandbox "${cfg.runId}" (N=${cfg.seats}, D=${cfg.days}, preset=${cfg.preset})`],
          };

          const args = [
            scriptPath,
            "--out",
            targetDir,
            "--bot",
            cfg.bot,
            "--seats",
            String(cfg.seats),
            "--days",
            String(cfg.days),
            "--seed",
            cfg.seed,
            "--preset",
            cfg.preset,
            "--export-every",
            cfg.days <= 40 ? "2" : "4",
          ];
          const child = spawnImpl(py, args, {
            cwd: bridgeRepo,
            shell: false,
            windowsHide: true,
            env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
          });
          const entry: ManagedRunnerJob = { info, proc: child };
          jobs.set(id, entry);

          let outBuf = "";
          let errBuf = "";
          const drain = (chunk: Buffer | string, isErr: boolean) => {
            const text = typeof chunk === "string" ? chunk : chunk.toString("utf8");
            if (isErr) {
              errBuf += text;
              const lines = errBuf.split("\n");
              errBuf = lines.pop() ?? "";
              for (const ln of lines) appendJobLog(info, `[stderr] ${ln}`);
            } else {
              outBuf += text;
              const lines = outBuf.split("\n");
              outBuf = lines.pop() ?? "";
              for (const ln of lines) appendJobLog(info, ln);
            }
          };
          child.stdout?.on("data", (c) => drain(c, false));
          child.stderr?.on("data", (c) => drain(c, true));
          child.on("error", (err) => {
            info.status = "failed";
            info.error = err.message;
            appendJobLog(info, `[bridge] spawn error: ${err.message}`);
            entry.proc = null;
          });
          child.on("close", (code) => {
            if (outBuf.trim()) appendJobLog(info, outBuf);
            if (errBuf.trim()) appendJobLog(info, `[stderr] ${errBuf}`);
            entry.proc = null;
            if (info.status !== "stopped" && info.status !== "complete") {
              if (code === 0) {
                info.status = "complete";
              } else {
                info.status = "failed";
                info.error = info.error ?? `Sandbox process exited with code ${code ?? "null"}`;
              }
            }
            info.updatedAt = new Date().toISOString();
            invalidateRunsCatalogMemo();
          });

          sendJson(res, 201, { job: { ...info, logs: [...info.logs] } });
        })
        .catch((err) => {
          sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
        });
      return;
    }

    if (method === "POST" && rawUrl === "/afterlife") {
      if (activeJobCount() >= MAX_CONCURRENT_SANDBOX_JOBS) {
        sendJson(res, 429, { error: `At most ${MAX_CONCURRENT_SANDBOX_JOBS} concurrent runner jobs are allowed` });
        return;
      }
      const py = opts?.pythonExe !== undefined ? opts.pythonExe : detectPythonExecutable();
      if (!py) {
        sendJson(res, 503, { error: "Python interpreter not found; set ERIDU_PYTHON or install Python 3.12" });
        return;
      }
      const scriptPath = path.resolve(bridgeRepo, "tools", "machine_only.py");
      if (!fs.existsSync(scriptPath)) {
        sendJson(res, 503, { error: "tools/machine_only.py is missing" });
        return;
      }
      readJsonBody(req)
        .then((body) => {
          const activeAfterlifeRuns = new Set(
            Array.from(jobs.values())
              .filter(
                (j) =>
                  j.info.mode === "afterlife" &&
                  (j.info.status === "starting" || j.info.status === "running" || j.info.status === "exporting"),
              )
              .map((j) => j.info.runId),
          );
          const check = validateAfterlifeStartPayload(body, {
            runsRoot: bridgeRunsRoot,
            activeRunIds: activeAfterlifeRuns,
          });
          if (!check.ok) {
            sendJson(res, check.status, { error: check.error });
            return;
          }
          const cfg = check.value;
          const targetDir = path.resolve(bridgeRunsRoot, cfg.runId);
          const id = `job-${crypto.randomBytes(4).toString("hex")}`;
          const now = new Date().toISOString();
          const info: RunnerJobInfo = {
            id,
            runId: cfg.runId,
            mode: "afterlife",
            bot: "steward",
            seats: cfg.seats,
            days: cfg.to,
            committedDays: cfg.committedDays,
            seed: cfg.seed,
            preset: "castle",
            status: "running",
            startedAt: now,
            updatedAt: now,
            logs: [`[afterlife] spawning 0-LLM machine continuation for "${cfg.runId}" (D${cfg.committedDays} -> D${cfg.to})`],
          };

          const args = [scriptPath, targetDir, "--to", String(cfg.to)];
          const child = spawnImpl(py, args, {
            cwd: bridgeRepo,
            shell: false,
            windowsHide: true,
            env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
          });
          const entry: ManagedRunnerJob = { info, proc: child };
          jobs.set(id, entry);

          let outBuf = "";
          let errBuf = "";
          const drain = (chunk: Buffer | string, isErr: boolean) => {
            const text = typeof chunk === "string" ? chunk : chunk.toString("utf8");
            if (isErr) {
              errBuf += text;
              const lines = errBuf.split("\n");
              errBuf = lines.pop() ?? "";
              for (const ln of lines) appendJobLog(info, `[stderr] ${ln}`);
            } else {
              outBuf += text;
              const lines = outBuf.split("\n");
              outBuf = lines.pop() ?? "";
              for (const ln of lines) appendJobLog(info, ln);
            }
          };
          child.stdout?.on("data", (c) => drain(c, false));
          child.stderr?.on("data", (c) => drain(c, true));
          child.on("error", (err) => {
            info.status = "failed";
            info.error = err.message;
            appendJobLog(info, `[afterlife] spawn error: ${err.message}`);
            entry.proc = null;
          });
          child.on("close", (code) => {
            if (outBuf.trim()) appendJobLog(info, outBuf);
            if (errBuf.trim()) appendJobLog(info, `[stderr] ${errBuf}`);
            entry.proc = null;
            if (info.status !== "stopped" && info.status !== "complete") {
              if (code === 0) {
                info.status = "complete";
                info.committedDays = Math.max(info.committedDays, cfg.to);
              } else {
                info.status = "failed";
                info.error = info.error ?? `machine_only.py exited with code ${code ?? "null"}`;
              }
            }
            info.updatedAt = new Date().toISOString();
            invalidateRunsCatalogMemo();
          });

          sendJson(res, 201, { job: { ...info, logs: [...info.logs] } });
        })
        .catch((err) => {
          sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
        });
      return;
    }

    const stopMatch = /^\/([^/]+)\/stop$/i.exec(rawUrl);
    if (method === "POST" && stopMatch) {
      const jobId = decodeURIComponent(stopMatch[1] ?? "");
      if (!SANDBOX_JOB_ID_RE.test(jobId)) {
        sendJson(res, 400, { error: "Invalid job ID" });
        return;
      }
      const entry = jobs.get(jobId);
      if (!entry) {
        sendJson(res, 404, { error: `Job "${jobId}" not found` });
        return;
      }
      if (entry.proc && !entry.proc.killed) {
        try {
          entry.proc.kill("SIGTERM");
        } catch {
          try { entry.proc.kill(); } catch { /* ignore */ }
        }
      }
      if (entry.info.status !== "complete" && entry.info.status !== "failed") {
        entry.info.status = "stopped";
      }
      appendJobLog(entry.info, "[bridge] stop requested by user");
      sendJson(res, 200, { job: { ...entry.info, logs: [...entry.info.logs] } });
      return;
    }

    sendJson(res, 404, { error: "Unknown runner bridge route" });
  };

  const cleanup = () => {
    for (const entry of jobs.values()) {
      if (entry.proc && !entry.proc.killed) {
        try { entry.proc.kill(); } catch { /* ignore */ }
      }
    }
  };

  return { handleCapabilities, handleLiveTail, handleJobs, cleanup, jobs };
}

function attachEriduMiddleware(
  middlewares: {
    use: (
      route: string,
      handler: (
        req: IncomingMessage,
        res: ServerResponse,
        next: () => void,
      ) => void,
    ) => void;
  },
  httpServer?: { once?: (event: string, fn: () => void) => void } | null,
) {
  const runnerBridge = createRunnerBridge();
  httpServer?.once?.("close", () => runnerBridge.cleanup());
  middlewares.use("/api/capabilities", runnerBridge.handleCapabilities);
  middlewares.use("/api/live-tail", runnerBridge.handleLiveTail);
  middlewares.use("/api/jobs", runnerBridge.handleJobs);
  const library = process.env.ERIDU_REPLAY_ROOT ? replayLibrary(process.env.ERIDU_REPLAY_ROOT) : undefined;
  const resolveMultiRootData = (rel: string): string | null => {
    const allowPriv = process.env.ERIDU_PRIVATE === "1";
    const archRoots = discoverArchiveRunRoots();
    const allRoots = [...roots, ...archRoots];
    const direct = allowedFile(allRoots, path.resolve(repo, rel), allowPriv);
    if (direct) return direct;
    if (rel.startsWith("runs/")) {
      const sub = rel.slice("runs/".length);
      for (const ar of archRoots) {
        const hit = allowedFile(allRoots, path.resolve(ar, sub), allowPriv);
        if (hit) return hit;
      }
    }
    return library?.observer(rel) ?? null;
  };
  middlewares.use("/runs.json", createRunsJsonHandler(undefined, library));
  middlewares.use("/packs/", (req, res) => {
    const fname = decodeURIComponent((req.url ?? "").split("?")[0] ?? "").replace(/^\/+/, "");
    if (!PACK_FILE_RE.test(fname) || fname.includes("..")) {
      res.statusCode = 400;
      res.end();
      return;
    }
    const target = resolvePackFile(fname);
    if (!target) {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("Content-Type", "application/octet-stream");
    fs.createReadStream(target).pipe(res);
  });
  middlewares.use("/corpus/eridu-all-runs-corpus.json", (_req, res) => {
    const allCorpusPath = path.resolve(here, "public", "corpus", "eridu-all-runs-corpus.json");
    if (!fs.existsSync(allCorpusPath)) {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json");
    fs.createReadStream(allCorpusPath).pipe(res);
  });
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
    const localPath = path.resolve(runsRoot, runName, "machine_only.json");
    let target: string | null =
      localPath.startsWith(runsRoot + path.sep) && fs.existsSync(localPath) ? localPath : null;
    if (!target) {
      for (const ar of discoverArchiveRunRoots()) {
        const cand = path.resolve(ar, runName, "machine_only.json");
        if (cand.startsWith(ar + path.sep) && fs.existsSync(cand)) {
          target = cand;
          break;
        }
      }
    }
    if (!target) {
      target = library?.continuation(runName) ?? null;
    }
    if (!target) {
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
    const file = resolveMultiRootData(srcRel);
    if (!file) {
      // Transient Windows atomic-swap window while `live_export.py` / `sandbox_run.py` renames `live.new -> live`
      const liveMatch = /^runs\/([a-zA-Z0-9._-]+)\/live$/i.exec(baseRel);
      if (liveMatch && fs.existsSync(path.resolve(repo, "runs", liveMatch[1]!, "run.sqlite"))) {
        res.statusCode = 503;
        res.setHeader("Retry-After", "1");
        res.end();
        return;
      }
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
  middlewares.use("/data/", (req, res, next) => {
    const rel = decodeURIComponent((req.url ?? "").split("?")[0] ?? "").replace(/^\/+/, "");
    if (!rel) return next(); // `/data` itself is a page.
    const file = resolveMultiRootData(rel);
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

// Opt-in only. A regular build must never discover local replays on its own.
export async function writeReplayPack(dir:string, out:string, names:string[]) {
  const lib = replayLibrary(dir, null);
  const contract = JSON.parse(fs.readFileSync(path.join(repo,"schemas","events.schema.json"),"utf8"));
  const eventTypes = new Set(Object.keys(contract.types));
  const envelope = new Set([...Object.keys(contract.envelope.properties),"eid"]);
  const catalog = lib.entries();
  const rows = names.map(name=>{
    const r=catalog.find(c=>c.name===name);
    if (!r || r.committed_days < 1 || r.committed_days !== r.days) throw new Error("Missing or incomplete run " + name);
    return {...r,packed_continuation:!!lib.continuation(name)};
  });
  const checksums:string[]=[];
  function write(rel:string, bytes:Buffer|string) {
    const dest = path.resolve(out,rel);
    if (!dest.startsWith(path.resolve(out)+path.sep)) throw new Error("Invalid destination");
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.writeFileSync(dest,bytes,{flag:"wx"});
    checksums.push(crypto.createHash("sha256").update(bytes).digest("hex")+"  "+rel);
  }
  for (const r of rows) {
    const source = (file:string) => {
      const filePath=lib.observer(r.base+"/observer/"+file);
      if (!filePath) throw new Error("Missing observer file "+r.name+"/"+file);
      return filePath;
    };
    const copy = (file:string)=>write("data/"+r.base+"/observer/"+file,fs.readFileSync(source(file)));
    copy("run_manifest.json");
    copy("aggregates/daily_summary.json");
    copy("aggregates/delivery_audit.json");
    copy("aggregates/compute_summary.json");
    for (let d=0;d<=r.committed_days;d++) {
      const day="day-"+String(d).padStart(3,"0");
      copy("snapshots/"+day+".json");
      if (d===0) continue;
      const { payload } = await getOrBuildFilteredEventsCache(source("events/"+day+".jsonl"));
      // The dev cache is a performance optimization, not a publication
      // boundary. Unknown envelopes must not leak into a distributable pack.
      const {events} = JSON.parse(payload);
      for (const event of events) {
        if ((!eventTypes.has(event.type) && event.type !== "_eridu_produced_buildings")
            || Object.keys(event).some(k=>!envelope.has(k))) {
          throw new Error("Unrecognized observer event in "+r.name+"/"+day);
        }
      }
      write("cache/events/"+r.base+"/"+day+".json",JSON.stringify({events}));
    }
    const continuation=lib.continuation(r.name);
    if (continuation) write("afterlife/"+r.name+".json",fs.readFileSync(continuation));
  }
  write("api/capabilities",JSON.stringify({localRunner:false,privateMode:false,pythonAvailable:false}));
  write("runs.json",JSON.stringify(rows));
  fs.writeFileSync(path.join(out,"replay.sha256"),checksums.join("\n")+"\n",{flag:"wx"});
}

function readPackageVersion(): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(here, "package.json"), "utf8")) as { version?: string };
    return typeof pkg.version === "string" && pkg.version.trim() ? pkg.version.trim() : "13.0.0";
  } catch {
    return "13.0.0";
  }
}

const publicSiteUrl = () => (process.env.VITE_SITE_URL ?? "https://openeridu.com").trim().replace(/\/+$/, "");

export default defineConfig({
  base: process.env.VITE_BASE_PATH ?? "/",
  define: {
    __APP_VERSION__: JSON.stringify(readPackageVersion()),
  },
  // Keep the locale compatibility transform active during dev as well.
  optimizeDeps: { exclude: ["uplot"] },
  plugins: [
    preact(),
    {
      name: "eridu-uplot-default-locale",
      enforce: "pre",
      transform(source, id) {
        if (!/[\\/]uplot[\\/]dist[\\/]uPlot\.esm\.js(?:\?|$)/.test(id)) return;
        // uPlot 1.6.32 passes navigator.language to Intl at module evaluation.
        // Linux Chromium can report "C", which throws before any chart mounts.
        // Let Intl choose its own default without modifying browser globals.
        return source.replace("new Intl.NumberFormat(domEnv ? nav.language : 'en-US')",
                              "new Intl.NumberFormat()");
      },
    },
    {
      name: "eridu-data",
      transformIndexHtml: {
        order: "pre",
        handler(html) {
          const siteUrl = publicSiteUrl();
          return html.replace(/%VITE_SITE_URL%/g, siteUrl);
        },
      },
      configureServer(server) {
        attachEriduMiddleware(
          server.middlewares as Parameters<typeof attachEriduMiddleware>[0],
          server.httpServer,
        );
      },
      configurePreviewServer(server) {
        attachEriduMiddleware(
          server.middlewares as Parameters<typeof attachEriduMiddleware>[0],
          server.httpServer,
        );
      },
      generateBundle(_options, bundle) {
        if (process.env.ERIDU_DUMP_CHUNKS !== "1") return;
        for (const [fileName, item] of Object.entries(bundle)) {
          if (item.type !== "chunk" || item.code.length < 100_000) continue;
          const mods = Object.entries(item.modules)
            .map(([id, m]) => ({ id: path.relative(here, id), kb: Number((m.renderedLength / 1024).toFixed(1)) }))
            .sort((a, b) => b.kb - a.kb)
            .slice(0, 12);
          console.log(`\n[CHUNK] ${fileName} (${(item.code.length / 1024).toFixed(1)} KiB):`);
          for (const m of mods) console.log(`  ${String(m.kb).padStart(7)} KiB  ${m.id}`);
        }
      },
      async writeBundle(options, bundle) {
        const outDir = options.dir ? path.resolve(options.dir) : path.resolve(here, "dist");
        fs.mkdirSync(outDir, { recursive: true });
        const basePath = (process.env.VITE_BASE_PATH ?? "/").replace(/\/?$/, "/");
        writeRoutePages(outDir, bundle, basePath, publicSiteUrl(), `v${readPackageVersion()}`);
        // Emit static empty runs catalog so plain static hosting of `dist/` (without Vite middleware) cleanly hydrates tracked corpus!
        if (process.env.ERIDU_PACK_RUNS) {
          await writeReplayPack(process.env.ERIDU_REPLAY_ROOT || path.join(repo,"runs"),outDir,JSON.parse(process.env.ERIDU_PACK_RUNS));
        } else {
          fs.writeFileSync(path.join(outDir, "runs.json"), "[]\n", "utf8");
          fs.mkdirSync(path.join(outDir, "api"), {recursive:true});
          fs.writeFileSync(path.join(outDir,"api","capabilities"),
            JSON.stringify({localRunner:false,privateMode:false,pythonAvailable:false}));
        }
        // Strip test-only source SVGs from dist/ (retained in public/ for unit tests & release validator, never fetched at runtime).
        for (const rel of [
          "brand/og/og-bench.svg",
          "brand/og/og-data.svg",
          "brand/og/og-ep1.svg",
          "brand/og/og-explore.svg",
          "brand/og/og-guide.svg",
          "brand/og/og-home.svg",
          "brand/og/og-research.svg",
          "brand/og/og-swarm.svg",
          "glyphs/me-glyphs.svg",
        ]) {
          try { fs.rmSync(path.join(outDir, rel), { force: true }); } catch { /* ignore */ }
        }
      },
    },
  ],
  build: {
    chunkSizeWarningLimit: 1200,
    cssCodeSplit: true,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              // Small modules that the light pages and the viewer both use. Without their own chunk they land in
              // `shared-engine`, and every light page then downloads Three.js. `check-site-bundle.mjs` guards this.
              name: "site-shared",
              test: /[\/]src[\/](?:public-url|site[\/]routes|prototype[\/](?:corpus-facts|share-link))\.ts$/,
              priority: 40,
            },
            {
              // The same, for what the flat city map in Research shares with the 3D city.
              name: "city-shared",
              test: /[\/]src[\/]prototype[\/](?:agent-palette|monument-tiers)\.ts$/,
              priority: 40,
            },
            {
              // Pure constants/types with zero runtime imports; keep isolated so Rolldown never merges
              // `types.ts` into a downstream UI/glyph chunk and triggers a circular TDZ init crash.
              name: "engine-types",
              test: /[\\/]src[\\/]prototype[\\/]types\.ts$/,
              priority: 40,
            },
            {
              name: "vendor-three",
              test: /[\\/]node_modules[\\/]three[\\/](?!examples[\\/]jsm[\\/]loaders[\\/])/,
              priority: 35,
            },
            {
              name: "vendor-charts",
              test: /[\\/]node_modules[\\/](?:uplot|d3-)/,
              priority: 32,
            },
            {
              name: "vendor-ui",
              test: /[\\/]node_modules[\\/]preact/,
              priority: 30,
            },
            {
              name: "soundscape",
              test: /[\\/]src[\\/]prototype[\\/](?:soundscape|ambient-city-sfx|dawn-sting)\.ts$/,
              priority: 22,
              includeDependenciesRecursively: false,
            },
            {
              name: "episode-runtime",
              test: /[\\/]episode[\\/](?!episode-engine\.ts|episode-manifest\.ts|episode-registry\.ts)/,
              priority: 22,
              includeDependenciesRecursively: false,
            },
            {
              // P0-6: Isolate eager Research shell (model cards + screen wrapper) from Home/prototype.
              // Heavy sub-views (diff/, figures/, network-lens/, regime-explorer, model-eval-drawer)
              // intentionally stay unmatched so each keeps its own lazy async chunk.
              // `includeDependenciesRecursively: false` prevents capturing shared helpers that would
              // force `index.html` to modulepreload `research-screen` on Home boot.
              name: "research-screen",
              test: /[\\/]src[\\/]prototype[\\/]research[\\/](?:research-screen|model-card|model-cards-data)\.(?:ts|tsx)$/,
              priority: 22,
              includeDependenciesRecursively: false,
            },
            {
              // v13: Keep Live Game Mode (SSE client, Live Day Bar, Decree Desk, Finale/Redaction Modal)
              // strictly in its own lazy async chunk so `prototype.js` stays under the 420 KB budget.
              name: "live-game",
              test: /[\\/]src[\\/]prototype[\\/]live[\\/]/,
              priority: 22,
              includeDependenciesRecursively: false,
            },
            {
              // P0-6: Isolate Studio shell from Home/prototype so Studio is never fetched on Home boot.
              name: "studio-screen",
              test: /[\\/]src[\\/]prototype[\\/]studio[\\/]studio-screen\.tsx$/,
              priority: 22,
              includeDependenciesRecursively: false,
            },
            {
              // P0-6: Keep heavy optional modules pinned to their own chunks without absorbing shared deps.
              name: "ink-overlay",
              test: /[\\/]src[\\/]prototype[\\/]stage[\\/]ink-overlay\.ts$/,
              priority: 15,
              includeDependenciesRecursively: false,
            },
            {
              // Two community cities have towers from this compiler. Keep it and its siblings in one
              // lazy async chunk so Rolldown cannot split them into mutually circular chunks.
              name: "blueprint-compiler",
              test: /[\\/]src[\\/]prototype[\\/]assets[\\/](?:blueprint-compiler|modular-catalog|modular-buildings)\.ts$/,
              priority: 15,
              includeDependenciesRecursively: false,
            },
            {
              name: "findings-modal",
              test: /[\\/]src[\\/]prototype[\\/]findings-modal\.tsx$/,
              priority: 15,
              includeDependenciesRecursively: false,
            },
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api/v1": {
        target: `http://127.0.0.1:${process.env.ERIDU_LIVE_PORT ?? "8765"}`,
        changeOrigin: false,
      },
    },
    fs: { deny: [".env", ".env.*", "**/fixtures/**", "**/private/**", "**/*.sqlite*", "**/runs/**"] },
  },
});
