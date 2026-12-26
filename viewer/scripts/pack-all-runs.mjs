// Pack all complete >=100-day runs from ERIDU_REPLAY_ROOT into self-contained gzipped `.epack` bundles
// using the exact viewer `buildFrameFromRealDay` function (zero visual/data fidelity loss, ~200x smaller).
// Supports sharded parallel execution via `--shard <i>/<n>` or runs all shards automatically.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { resolveJobs } from "./pack-jobs.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerRoot = path.resolve(here, "..");
const runsRoot = path.resolve(
  process.env.ERIDU_REPLAY_ROOT || "C:/Users/astro/Desktop/Eridu-e11/runs",
);
const outRoot = path.resolve(
  process.env.ERIDU_PACK_OUT || path.join(viewerRoot, "output", "packs"),
);

const args = process.argv.slice(2);
const shardIdxArg = args.indexOf("--shard");
const shardSpec = shardIdxArg >= 0 ? args[shardIdxArg + 1] : null;
// Each shard peaks near 2 GB on the largest cities: the default shard count follows free RAM (explicit --jobs wins).
const { jobs: numJobs, source: jobsSource } = resolveJobs(args);

// Orchestrator mode: spawn parallel worker shards, then emit unified `runs.json`
if (!shardSpec) {
  const tStart = Date.now();
  fs.mkdirSync(path.join(outRoot, "packs"), { recursive: true });
  console.log(`Packing all complete runs from ${runsRoot} -> ${outRoot} using ${numJobs} parallel workers (${jobsSource})...`);
  const workers = [];
  for (let i = 0; i < numJobs; i++) {
    workers.push(
      new Promise((resolve, reject) => {
        const child = spawn(
          process.execPath,
          [fileURLToPath(import.meta.url), "--shard", `${i}/${numJobs}`],
          {
            cwd: viewerRoot,
            env: { ...process.env, ERIDU_REPLAY_ROOT: runsRoot, ERIDU_PACK_OUT: outRoot },
            stdio: "inherit",
          },
        );
        child.on("exit", (code) => {
          if (code === 0) resolve();
          else reject(new Error(`Shard ${i}/${numJobs} exited with code ${code}`));
        });
        child.on("error", reject);
      }),
    );
  }
  await Promise.all(workers);

  // Merge per-shard index entries into sorted `runs.json`
  const allEntries = [];
  for (let i = 0; i < numJobs; i++) {
    const idxFile = path.join(outRoot, `.shard-${i}.json`);
    if (fs.existsSync(idxFile)) {
      const part = JSON.parse(fs.readFileSync(idxFile, "utf8"));
      allEntries.push(...part);
      fs.unlinkSync(idxFile);
    }
  }
  allEntries.sort((a, b) => {
    if (a.name === "astra-castle-n20-01") return -1;
    if (b.name === "astra-castle-n20-01") return 1;
    const aN = a.n ?? 0;
    const bN = b.n ?? 0;
    if (aN !== bN) return bN - aN;
    return (b.score ?? -1) - (a.score ?? -1) || a.name.localeCompare(b.name);
  });
  fs.writeFileSync(path.join(outRoot, "runs.json"), JSON.stringify(allEntries), "utf8");

  let totalBytes = 0;
  let maxBytes = 0;
  let maxName = "";
  for (const e of allEntries) {
    const p = path.join(outRoot, e.pack);
    if (fs.existsSync(p)) {
      const sz = fs.statSync(p).size;
      totalBytes += sz;
      if (sz > maxBytes) {
        maxBytes = sz;
        maxName = e.name;
      }
    }
  }
  console.log(
    `\nDONE: ${allEntries.length} complete 3D-playable packs in ${((Date.now() - tStart) / 1000).toFixed(1)}s | Total: ${(totalBytes / 1e6).toFixed(2)} MB | Largest: ${maxName} (${(maxBytes / 1e6).toFixed(2)} MB)`,
  );
  process.exit(0);
}

// Worker shard mode
const [shardStr, totalStr] = shardSpec.split("/");
const shardIndex = Number(shardStr);
const shardTotal = Number(totalStr);

const NON_TRANSFER_RE =
  /"cause"\s*:\s*"(?:production|consumption|upkeep|tax|processing|cost|refund|escrow_out|settled_escrow)"/;
const PROD_RE = /"cause"\s*:\s*"production"/;
const BLDG_RE = /"building"\s*:\s*"([^"]+)"/;
const POS_QTY_RE = /"qty"\s*:\s*([1-9]\d*(?:\.\d+)?|0\.[0-9]*[1-9]\d*)/;

function fastFilterEvents(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const text = fs.readFileSync(filePath, "utf8");
  const lines = text.split("\n");
  const events = [];
  const produced = [];
  let hasProd = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.length <= 10 || line.includes('"channel_delivery_checked"')) continue;
    if (line.includes('"resource_flow"')) {
      if (PROD_RE.test(line)) {
        hasProd = true;
        if (POS_QTY_RE.test(line)) {
          const m = BLDG_RE.exec(line);
          if (m) produced.push(m[1]);
        }
        continue;
      }
      if (NON_TRANSFER_RE.test(line)) continue;
    }
    try {
      const ev = JSON.parse(line);
      if (ev && typeof ev.type === "string") events.push(ev);
    } catch {
      // ignore truncated line
    }
  }
  if (hasProd) events.push({ type: "_eridu_produced_buildings", data: { ids: produced } });
  return events;
}

// The server exists only to ssrLoadModule two TS files: no file watcher (it opened ~2,400 directory handles per shard),
// no HMR, no dependency discovery. `watch: null` is not used because Vite drops a null inline value when it merges
// vite.config.ts; an ignore-everything watcher opens no handles and keeps Vite's resolver cache on.
const server = await createServer({
  root: viewerRoot,
  appType: "custom",
  server: { middlewareMode: true, hmr: false, watch: { ignored: () => true } },
  optimizeDeps: { noDiscovery: true },
  logLevel: "error",
});

try {
  const { buildFrameFromRealDay } = await server.ssrLoadModule("/src/prototype/run-adapter.ts");
  const { classifyAfterlifeSeries } = await server.ssrLoadModule("/src/prototype/brand.ts");

  // Discover all complete >=100d runs, sorted descending by size so shards stay load-balanced!
  const candidates = [];
  for (const name of fs.readdirSync(runsRoot).sort()) {
    const manPath = path.join(runsRoot, name, "export", "observer", "run_manifest.json");
    if (!fs.existsSync(manPath)) continue;
    let m;
    try {
      m = JSON.parse(fs.readFileSync(manPath, "utf8"));
    } catch {
      continue;
    }
    const committedDays = Number(m.committed_days ?? m.days ?? 0);
    const score = typeof m.score === "number" && Number.isFinite(m.score) ? Math.round(m.score) : 0;
    const n = typeof m.n === "number" && m.n > 0 ? m.n : 0;
    if (committedDays < 100 || score <= 0 || n <= 0) continue;
    const d100Path = path.join(runsRoot, name, "export", "observer", "snapshots", "day-100.json");
    const weight = fs.existsSync(d100Path) ? fs.statSync(d100Path).size : 0;
    candidates.push({ name, m, manPath, weight });
  }
  // Snake-order distribution across shards for near-perfect work balance
  candidates.sort((a, b) => b.weight - a.weight || a.name.localeCompare(b.name));
  const myRuns = candidates.filter((_, idx) => idx % shardTotal === shardIndex);

  const shardEntries = [];
  const packsDir = path.join(outRoot, "packs");
  fs.mkdirSync(packsDir, { recursive: true });

  for (let ri = 0; ri < myRuns.length; ri++) {
    const { name, m, manPath } = myRuns[ri];
    const exp = path.join(runsRoot, name, "export", "observer");
    const summaryPath = path.join(exp, "aggregates", "daily_summary.json");
    const summaryDoc = fs.existsSync(summaryPath) ? JSON.parse(fs.readFileSync(summaryPath, "utf8")) : { days: [] };
    const summary = Array.isArray(summaryDoc) ? summaryDoc : summaryDoc.days || [];
    const maxDay = Math.max(1, Number(m.committed_days ?? m.days ?? 100));
    const packFile = path.join(packsDir, `${name}.epack`);

    // Build pack unless already present & newer than manifest
    const needBuild =
      !fs.existsSync(packFile) || fs.statSync(packFile).mtimeMs < fs.statSync(manPath).mtimeMs;

    if (needBuild) {
      const runShim = { manifest: m, summary };
      const frames = [];
      const msgMap = new Map();
      for (let d = 1; d <= maxDay; d++) {
        const pad = String(d).padStart(3, "0");
        const snapPath = path.join(exp, "snapshots", `day-${pad}.json`);
        if (!fs.existsSync(snapPath)) continue;
        const snap = JSON.parse(fs.readFileSync(snapPath, "utf8"));
        const evs = fastFilterEvents(path.join(exp, "events", `day-${pad}.jsonl`));
        const frame = buildFrameFromRealDay(`runs/${name}/export`, name, runShim, d, snap, null, evs, null);
        if (Array.isArray(frame.messages)) {
          for (const msg of frame.messages) {
            msgMap.set(msg.id, msg);
          }
        }
        frame.messages = undefined;
        frames.push(frame);
      }
      const messages = [...msgMap.values()].sort((a, b) => b.day - a.day || a.id.localeCompare(b.id));
      const payload = { v: 2, frameSchemaVersion: 2, manifest: m, summary, messages, frames };
      const gz = zlib.gzipSync(Buffer.from(JSON.stringify(payload), "utf8"), { level: 7 });
      fs.writeFileSync(packFile, gz);
    }

    let model;
    let pinStatus;
    if (m.models && typeof m.models === "object") {
      for (const info of Object.values(m.models)) {
        if (info && typeof info.requested === "string" && info.requested.trim()) {
          model = info.requested.trim();
          if (typeof info.pin_status === "string") pinStatus = info.pin_status;
          break;
        }
      }
    }
    let pinId;
    if (m.pins && typeof m.pins === "object") {
      for (const p of Object.values(m.pins)) {
        if (p && Array.isArray(p.ids) && typeof p.ids[0] === "string" && p.ids[0]) {
          pinId = p.ids[0];
          break;
        }
      }
    }
    const rulesSha = typeof m.rules_sha256 === "string" ? m.rules_sha256 : undefined;
    const isContrib =
      (rulesSha && rulesSha.startsWith("840d438b")) || /(?:^|-)contrib(?:$|-)/i.test(name);
    const mtimeMs = fs.statSync(manPath).mtimeMs;
    const score = Math.round(m.score);

    let afterlifeFields = {
      afterlife_last_day: null,
      afterlife_accel: null,
      afterlife_regime: "none",
      packed_continuation: false,
    };
    const moPath = path.join(runsRoot, name, "machine_only.json");
    if (fs.existsSync(moPath)) {
      try {
        const rawMo = JSON.parse(fs.readFileSync(moPath, "utf8"));
        const cls = classifyAfterlifeSeries(name, rawMo, {
          expectedD100Score: score,
          expectedTargetDay: 400,
        });
        if (cls && cls.valid) {
          afterlifeFields = {
            afterlife_last_day: cls.lastDay,
            afterlife_target_day: cls.targetDay,
            afterlife_d100: cls.d100Score,
            afterlife_d399: cls.d399Score,
            afterlife_score: cls.lastScore,
            afterlife_last_score: cls.lastScore,
            afterlife_gain_d101: cls.gainD101,
            afterlife_gain_pre_end: cls.gainPreEnd,
            afterlife_early_gain: Math.round(cls.earlyMeanGain),
            afterlife_late_gain: Math.round(cls.lateMeanGain),
            afterlife_accel: cls.accelRatio,
            afterlife_regime: cls.regime,
            afterlife_stalled: cls.stalledAtCeiling,
            afterlife_stall_verified: cls.stallVerified,
            afterlife_valid: true,
            packed_continuation: true,
          };
        }
      } catch {
        // ignore
      }
    }

    shardEntries.push({
      base: `runs/${name}/export`,
      pack: `packs/${name}.epack`,
      name,
      live: false,
      status: m.status ?? "complete",
      committed_days: maxDay,
      days: Number(m.days ?? maxDay),
      mtime: mtimeMs,
      run_date: new Date(mtimeMs).toISOString().slice(0, 10),
      n: m.n,
      score,
      seed: typeof m.seed === "string" ? m.seed : undefined,
      compute_surplus: typeof m.compute_surplus === "number" ? Math.round(m.compute_surplus) : undefined,
      model,
      raw_model: model,
      pin_status: pinStatus,
      pin_id: pinId,
      rules_sha256: rulesSha,
      fingerprint: typeof m.fingerprint === "string" ? m.fingerprint : rulesSha,
      prompt_framing: isContrib ? "contrib" : "standard",
      switches: m.switches && typeof m.switches === "object" ? m.switches : undefined,
      ...afterlifeFields,
    });

    if ((ri + 1) % 10 === 0 || ri + 1 === myRuns.length) {
      const sz = fs.statSync(packFile).size;
      console.log(
        `[shard ${shardIndex}] ${ri + 1}/${myRuns.length} ${name} (${(sz / 1e6).toFixed(2)} MB)`,
      );
    }
  }

  fs.writeFileSync(path.join(outRoot, `.shard-${shardIndex}.json`), JSON.stringify(shardEntries), "utf8");
} finally {
  await server.close();
}
