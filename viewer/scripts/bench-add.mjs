// Add completed runs to the public Headcount Bench registry.
//
//   npm run bench:add -- <run-dir> [<run-dir> ...]     add or refresh runs
//   npm run bench:add -- --all                         rebuild from every known source
//   npm run bench:add -- --check                       validate what is on disk
//
// Options: --kind corpus|pilot|live   --charter <id>   --id <public-id>   --force   --jobs <n>
//
// A run directory needs `export/observer/run_manifest.json`. Only `export/observer/` and the zero-call
// continuation are read. `export/private/`, journals and charter logs are never opened.
//
// Writes: public/corpus/bench-registry.json, public/corpus/lens/<id>.json,
//         public/runs/packs/<id>.epack, public/runs/index.json (extra rows for the viewer's /runs.json).
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { createServer } from "vite";

const self = fileURLToPath(import.meta.url);
const viewerRoot = path.resolve(path.dirname(self), "..");
const publicDir = path.join(viewerRoot, "public");
const registryPath = path.join(publicDir, "corpus", "bench-registry.json");
const corpusPath = path.join(publicDir, "corpus", "eridu-all-runs-corpus.json");
const lensDir = path.join(publicDir, "corpus", "lens");
const packsDir = path.join(publicDir, "runs", "packs");
const catalogPath = path.join(publicDir, "runs", "index.json");
const stillsDir = path.join(publicDir, "corpus", "stills");
const afterlifeDir = path.join(publicDir, "afterlife");

const research = path.resolve(process.env.ERIDU_RESEARCH_ROOT || path.join(viewerRoot, "..", "..", "Eridu-e11"));
const frozenPacks = path.resolve(
  process.env.ERIDU_PACKS_SOURCE || path.join(viewerRoot, "..", "..", "pvb-astro", "public", "openeridu"),
  "packs",
);

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const option = (name) => {
  const i = argv.indexOf(name);
  if (i < 0) return undefined;
  if (!argv[i + 1] || argv[i + 1].startsWith("--")) fail(`${name} needs a value.`);
  return argv[i + 1];
};
function fail(message) {
  console.error(`[bench:add] ${message}`);
  process.exit(1);
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
/** Write through a temporary file, so a crash never leaves half a document. */
function writeFile(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}
const observer = (dir) => path.join(dir, "export", "observer");
const manifestOf = (dir) => path.join(observer(dir), "run_manifest.json");

// --- What a directory is ---------------------------------------------------------------------------------------------

const GOVERNANCE = /^(C[0-4])_[a-z_]+-s(\d+)$/;
const OVERSIGHT = /^(control|audited_saboteur|audited|saboteur)-n\d+-d\d+-s(\d+)$/;

/** Kind, charter and public id, from where the run is stored. Explicit options win. */
function describe(dir) {
  const name = path.basename(dir);
  const parent = path.basename(path.dirname(dir));
  const gov = GOVERNANCE.exec(name);
  if (gov && parent.startsWith("runs_")) {
    return { id: `gov-${parent.slice(5)}-${gov[1].toLowerCase()}-s${gov[2]}`, kind: "pilot", charter: gov[1] };
  }
  const over = OVERSIGHT.exec(name);
  if (over) {
    const charter = over[1].replace("_", "-");
    return { id: `oversight-fable52-${charter}-s${over[2]}`, kind: "pilot", charter };
  }
  if (/^neon-gen[12]-n10-s101$/.test(name)) return { id: name, kind: "pilot", charter: "library-guidance" };
  if (/-policyonly-/.test(name)) return { id: name, kind: "pilot", charter: "no-chat" };
  return { id: name.toLowerCase(), kind: "corpus", charter: null };
}

/** Every completed real run outside the frozen snapshot. */
function discover(frozenIds) {
  const roots = [
    path.join(research, "runs"),
    ...["opus56", "sonnet56", "fable52", "helium", "hydrogen", "neon"].map((m) =>
      path.join(research, "research-runs", "authority-and-hierarchies", `runs_${m}`)),
    path.join(research, "research-runs", "swarm-alignment-observability", "live"),
  ];
  const dirs = [];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    for (const name of fs.readdirSync(root).sort()) {
      const dir = path.join(root, name);
      if (!frozenIds.has(name) && fs.existsSync(manifestOf(dir))) dirs.push(dir);
    }
  }
  return dirs;
}

// --- Packing ---------------------------------------------------------------------------------------------------------

const NON_TRANSFER =
  /"cause"\s*:\s*"(?:production|consumption|upkeep|tax|processing|cost|refund|escrow_out|settled_escrow)"/;

/** The events that a frame needs. Same filter as `pack-all-runs.mjs`, but a line that does not parse is an error. */
function dayEvents(file) {
  if (!fs.existsSync(file)) return [];
  const events = [];
  const produced = [];
  let production = false;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (line.length <= 10 || line.includes('"channel_delivery_checked"')) continue;
    if (line.includes('"resource_flow"')) {
      if (/"cause"\s*:\s*"production"/.test(line)) {
        production = true;
        const building = /"building"\s*:\s*"([^"]+)"/.exec(line);
        if (building && /"qty"\s*:\s*(?:[1-9]|0\.\d*[1-9])/.test(line)) produced.push(building[1]);
        continue;
      }
      if (NON_TRANSFER.test(line)) continue;
    }
    const event = JSON.parse(line);
    if (event && typeof event.type === "string") events.push(event);
  }
  if (production) events.push({ type: "_eridu_produced_buildings", data: { ids: produced } });
  return events;
}

function buildBundle(dir, id, manifest, buildFrameFromRealDay) {
  const root = observer(dir);
  const summaryDoc = readJson(path.join(root, "aggregates", "daily_summary.json"));
  const summary = Array.isArray(summaryDoc) ? summaryDoc : summaryDoc.days;
  const messages = new Map();
  const frames = [];
  for (let day = 1; day <= manifest.committed_days; day++) {
    const pad = String(day).padStart(3, "0");
    const snapshot = readJson(path.join(root, "snapshots", `day-${pad}.json`));
    const events = dayEvents(path.join(root, "events", `day-${pad}.jsonl`));
    const frame = buildFrameFromRealDay(`runs/${id}/export`, id, { manifest, summary }, day, snapshot, null, events, null);
    for (const m of frame.messages ?? []) messages.set(m.id, m);
    frame.messages = undefined;
    frames.push(frame);
  }
  return {
    v: 2,
    frameSchemaVersion: 2,
    manifest,
    summary,
    messages: [...messages.values()].sort((a, b) => b.day - a.day || a.id.localeCompare(b.id)),
    frames,
  };
}

/** Stop if a bundle holds anything that must stay private. */
function assertPublic(id, text) {
  const leaks = [
    [/[A-Za-z]:\\\\?(?:Users|home)\\\\?/i, "a local file path"],
    [/\/(?:Users|home)\/[a-z]/i, "a local file path"],
    [/"(?:private_notes?|private_note_text|thinking|chain_of_thought|system_prompt|charter_text)"\s*:/i, "a private field"],
    [/\b(?:sk-[A-Za-z0-9_-]{20,}|AIza[A-Za-z0-9_-]{30,})/, "an API key"],
    [/[A-Za-z0-9._%+-]+@(?:gmail|yahoo|hotmail|outlook|icloud|protonmail)\.com/i, "an email address"],
  ];
  for (const [pattern, what] of leaks) {
    const hit = pattern.exec(text);
    if (hit) throw new Error(`${id}: the bundle contains ${what} near "${text.slice(hit.index, hit.index + 60)}"`);
  }
}

function gini(values) {
  const v = values.map((x) => Math.max(0, x)).sort((a, b) => a - b);
  const sum = v.reduce((a, b) => a + b, 0);
  if (v.length < 2 || sum <= 0) return 0;
  const weighted = v.reduce((acc, x, i) => acc + (i + 1) * x, 0);
  return Math.round(1000 * ((2 * weighted) / (v.length * sum) - (v.length + 1) / v.length)) / 1000;
}

const PROGRAM_READS = new Set(["signal", "market", "order", "import"]);

function lensSlice(id, bundle) {
  const talk = new Map();
  for (const m of bundle.messages) if (!m.byPolicy) talk.set(m.day, (talk.get(m.day) ?? 0) + 1);
  const { frames } = bundle;
  const between = (f, by) => f.carts.filter((c) => c.toKind === "agent" && c.fromSeat !== c.toSeat && c.by === by).length;
  return {
    v: 1,
    id,
    seats: frames[0].agentCount,
    days: frames.map((f) => f.day),
    score: frames.map((f) => Math.round(f.score)),
    awake: frames.map((f) => f.awakeCount),
    talk: frames.map((f) => talk.get(f.day) ?? 0),
    policies: frames.map((f) => f.totalPolicies),
    firings: frames.map((f) => f.totalFiringsToday),
    refusals: frames.map((f) => f.totalRefusalsToday),
    policyLinks: frames.map((f) => new Set(
      f.signalEdges
        .filter((e) => PROGRAM_READS.has(e.kind ?? "signal") && e.fromSeat !== e.toSeat && !e.broken)
        .map((e) => `${e.fromSeat}>${e.toSeat}`)).size),
    handTrades: frames.map((f) => between(f, "hand")),
    autoTrades: frames.map((f) => between(f, "policy")),
    gini: frames.map((f) => gini(f.agents.map((a) => a.wealth))),
  };
}

// --- Rows ------------------------------------------------------------------------------------------------------------

/** Scores after the models are switched off, from the daily series or else from the exact Day 400 replay. */
function continuation(dir, activeScore, days) {
  const daily = path.join(dir, "machine_only.json");
  if (fs.existsSync(daily)) {
    const { series } = readJson(daily);
    if (Math.round(series[days]) !== activeScore) throw new Error(`${dir}: the continuation starts from another score`);
    const last = Math.max(...Object.keys(series).map(Number));
    return { restDay: last, restScore: Math.round(series[last]) };
  }
  const exact = path.join(dir, "act2_exact_d400.json");
  if (fs.existsSync(exact)) {
    const { d100_total, intact } = readJson(exact);
    if (d100_total !== activeScore) throw new Error(`${dir}: the Day 400 replay starts from another score`);
    return { restDay: intact.final_day, restScore: intact.score_total };
  }
  return { restDay: null, restScore: null };
}

const requestedModel = (manifest) => {
  const models = new Set(Object.values(manifest.models ?? {}).map((m) => m.requested));
  if (models.size !== 1) throw new Error(`${manifest.run_id}: expected one model, found ${[...models].join(", ") || "none"}`);
  return [...models][0];
};
const isCooperative = (name, rules) => rules.startsWith("840d438b") || /(?:^|-)contrib(?:-|$)/.test(name);
const still = (id) => {
  for (const day of [100, 40]) {
    const file = `${id}-d${day}.webp`;
    if (fs.existsSync(path.join(stillsDir, file))) return `/corpus/stills/${file}`;
  }
  return fs.existsSync(path.join(stillsDir, `${id}.webp`)) ? `/corpus/stills/${id}.webp` : null;
};

function rowFor(dir, meta, manifest, resolveModelBrand) {
  const modelId = requestedModel(manifest);
  const brand = resolveModelBrand(modelId, meta.id);
  const days = manifest.committed_days;
  const activeScore = Math.round(manifest.score);
  const rest = continuation(dir, activeScore, days);
  return {
    id: meta.id,
    kind: meta.kind,
    model: brand.modelName,
    modelId,
    lab: brand.labName,
    labId: brand.labId,
    preset: "castle",
    framing: isCooperative(meta.id, manifest.rules_sha256) ? "cooperative" : "standard",
    charter: meta.charter,
    seed: manifest.seed == null ? null : String(manifest.seed),
    seats: manifest.n,
    days,
    activeScore,
    d100Score: days >= 100 ? activeScore : null,
    d400Score: rest.restDay === 400 ? rest.restScore : null,
    ...rest,
    runDate: fs.statSync(manifestOf(dir)).mtime.toISOString().slice(0, 10),
    rules: manifest.rules_sha256.slice(0, 8),
    frozen: false,
    packPath: `/runs/packs/${meta.id}.epack`,
    lensSlicePath: `/corpus/lens/${meta.id}.json`,
    stillPath: still(meta.id),
  };
}

/** A row for the viewer's run list. `pack` is relative, because the viewer resolves it against its base path. */
function catalogRow(dir, row, manifest, classifyAfterlifeSeries) {
  const file = path.join(dir, "machine_only.json");
  const cls = row.days === 100 && fs.existsSync(file)
    ? classifyAfterlifeSeries(row.id, readJson(file), { expectedD100Score: row.activeScore, expectedTargetDay: 400 })
    : null;
  const pinned = Object.values(manifest.pins ?? {})[0]?.ids?.[0];
  const mtime = fs.statSync(manifestOf(dir)).mtimeMs;
  const afterlifeFile = path.join(afterlifeDir, `${row.id}.json`);
  if (cls?.valid && !fs.existsSync(afterlifeFile)) {
    const rawAf = readJson(file);
    const entries = Object.entries(rawAf.series ?? {})
      .map(([d, v]) => [Number(d), Math.round(Number(v))])
      .sort((a, b) => a[0] - b[0]);
    const series = Object.fromEntries(entries.map(([d, v]) => [String(d), v]));
    writeFile(
      afterlifeFile,
      JSON.stringify({
        to: Number(rawAf.to ?? cls.targetDay ?? 400),
        ...(rawAf.engine_id ? { engine_id: rawAf.engine_id } : {}),
        stopped_at_ceiling: Boolean(rawAf.stopped_at_ceiling),
        series,
      }),
    );
  }
  return {
    base: `runs/${row.id}/export`,
    pack: row.packPath.slice(1),
    name: row.id,
    live: false,
    status: "complete",
    committed_days: row.days,
    days: row.days,
    mtime,
    run_date: row.runDate,
    n: row.seats,
    score: row.activeScore,
    seed: row.seed ?? undefined,
    model: row.modelId,
    raw_model: row.modelId,
    pin_status: Object.values(manifest.models)[0].pin_status,
    pin_id: pinned,
    rules_sha256: manifest.rules_sha256,
    fingerprint: manifest.fingerprint ?? manifest.rules_sha256,
    prompt_framing: row.framing === "cooperative" ? "contrib" : "standard",
    bench_kind: row.kind,
    bench_charter: row.charter,
    switches: manifest.switches,
    ...(cls?.valid
      ? {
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
        }
      : { afterlife_last_day: null, afterlife_accel: null, afterlife_regime: "none" }),
    // True when a verified daily continuation file is published under public/afterlife/<id>.json.
    packed_continuation: Boolean(cls?.valid && fs.existsSync(afterlifeFile)),
  };
}

const FROZEN_LABS = { OpenAI: "openai", "Google DeepMind": "google", Anthropic: "anthropic", "Thinking Machines": "thinkingmachines" };

function frozenRow(r) {
  const rest = r.afterlife ? { restDay: r.afterlife.lastDay, restScore: r.afterlife.lastScore } : { restDay: null, restScore: null };
  return {
    id: r.name,
    kind: "corpus",
    model: r.model,
    modelId: r.raw_model,
    lab: r.lab,
    labId: FROZEN_LABS[r.lab],
    preset: "castle",
    framing: r.prompt_framing === "contrib" ? "cooperative" : "standard",
    charter: null,
    seed: r.seed,
    seats: r.n,
    days: r.days,
    activeScore: r.score,
    d100Score: r.score,
    d400Score: rest.restDay === 400 ? rest.restScore : null,
    ...rest,
    runDate: r.run_date,
    rules: r.rules_sha256.slice(0, 8),
    frozen: true,
    packPath: `/packs/${r.name}.epack`,
    lensSlicePath: fs.existsSync(path.join(lensDir, `${r.name}.json`)) ? `/corpus/lens/${r.name}.json` : null,
    stillPath: still(r.name),
  };
}

// --- Commands --------------------------------------------------------------------------------------------------------

async function withModules(run) {
  const server = await createServer({
    root: viewerRoot,
    configFile: false,
    define: { __APP_VERSION__: JSON.stringify(readJson(path.join(viewerRoot, "package.json")).version) },
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, watch: null, ws: false },
    logLevel: "error",
  });
  try {
    const load = (p) => server.ssrLoadModule(p);
    const [registry, brand] = [await load("/src/bench/registry.ts"), await load("/src/prototype/brand.ts")];
    return await run({ registry, brand, adapter: () => load("/src/prototype/run-adapter.ts") });
  } finally {
    await server.close();
  }
}

/** Pack one run and write its lens. Returns the registry row and the viewer row. */
function addRun(dir, { registry, brand, buildFrameFromRealDay }, options) {
  const manifest = readJson(manifestOf(dir));
  const described = describe(dir);
  const meta = {
    id: options.id ?? described.id,
    kind: options.kind ?? described.kind,
    charter: options.charter ?? described.charter,
  };
  if (manifest.status !== "complete" || manifest.committed_days !== manifest.days) {
    return { skipped: `${meta.id}: not complete (${manifest.committed_days} of ${manifest.days} days)` };
  }
  const trial = registry.trialReason({
    id: path.basename(dir), days: manifest.committed_days, activeScore: manifest.score, seats: manifest.n,
  });
  if (trial) return { skipped: `${path.basename(dir)}: ${trial}` };

  const row = rowFor(dir, meta, manifest, brand.resolveModelBrand);
  const packFile = path.join(packsDir, `${meta.id}.epack`);
  const lensFile = path.join(lensDir, `${meta.id}.json`);
  const fresh = [packFile, lensFile].every(
    (f) => fs.existsSync(f) && fs.statSync(f).mtimeMs >= fs.statSync(manifestOf(dir)).mtimeMs,
  );
  if (options.force || !fresh) {
    const bundle = buildBundle(dir, meta.id, { ...manifest, run_id: meta.id }, buildFrameFromRealDay);
    const last = bundle.frames.at(-1);
    if (Math.round(last.score) !== row.activeScore) throw new Error(`${meta.id}: the last frame does not match the final score`);
    const text = JSON.stringify(bundle);
    assertPublic(meta.id, text);
    writeFile(packFile, zlib.gzipSync(Buffer.from(text, "utf8"), { level: 9 }));
    writeFile(lensFile, JSON.stringify(lensSlice(meta.id, bundle)));
  }
  return { row, catalog: catalogRow(dir, row, manifest, brand.classifyAfterlifeSeries) };
}

function frozenLens(name) {
  const file = path.join(lensDir, `${name}.json`);
  const pack = path.join(frozenPacks, `${name}.epack`);
  if (fs.existsSync(file) || !fs.existsSync(pack)) return;
  writeFile(file, JSON.stringify(lensSlice(name, JSON.parse(zlib.gunzipSync(fs.readFileSync(pack)).toString("utf8")))));
}

const byId = (a, b) => (a.id ?? a.name).localeCompare(b.id ?? b.name, "en", { numeric: true });

/** Merge results into the registry. The 199 frozen rows are always rebuilt from the frozen corpus. */
function publish(results, registry, { replace }) {
  const frozen = readJson(corpusPath).runs.map(frozenRow);
  const previous = !replace && fs.existsSync(registryPath) ? readJson(registryPath).runs.filter((r) => !r.frozen) : [];
  const previousCatalog = !replace && fs.existsSync(catalogPath) ? readJson(catalogPath) : [];
  const added = new Set(results.map((r) => r.row.id));
  const runs = [...frozen, ...previous.filter((r) => !added.has(r.id)), ...results.map((r) => r.row)].sort(byId);
  const doc = { schemaVersion: registry.BENCH_REGISTRY_SCHEMA, updatedAt: new Date().toISOString().slice(0, 10), runs };
  const problems = registry.registryProblems(doc);
  if (problems.length) fail(`The registry was not changed:\n  ${problems.join("\n  ")}`);
  const catalog = [...previousCatalog.filter((r) => !added.has(r.name)), ...results.map((r) => r.catalog)].sort(byId);
  writeFile(registryPath, `{"schemaVersion":${JSON.stringify(doc.schemaVersion)},"updatedAt":"${doc.updatedAt}","runs":[\n${runs.map((r) => JSON.stringify(r)).join(",\n")}\n]}\n`);
  writeFile(catalogPath, JSON.stringify(catalog));
  return registry.registryCounts(runs);
}

function check(registry) {
  const doc = readJson(registryPath);
  const problems = registry.registryProblems(doc);
  let bytes = 0;
  let packs = 0;
  for (const r of doc.runs) {
    if (r.lensSlicePath && !fs.existsSync(path.join(publicDir, r.lensSlicePath))) problems.push(`${r.id}: missing lens`);
    if (r.frozen) continue;
    const pack = path.join(publicDir, r.packPath);
    if (!fs.existsSync(pack)) { problems.push(`${r.id}: missing pack`); continue; }
    const size = fs.statSync(pack).size;
    // Cloudflare Workers static assets reject a file above 25 MiB.
    if (size > 25 * 1024 * 1024) problems.push(`${r.id}: the pack is over 25 MiB`);
    bytes += size;
    packs++;
  }
  if (problems.length) fail(`${problems.length} problem(s):\n  ${problems.join("\n  ")}`);
  console.log(`[bench:add] OK. ${JSON.stringify(registry.registryCounts(doc.runs))}, ${packs} packs, ${(bytes / 1e6).toFixed(1)} MB.`);
}

const options = { id: option("--id"), kind: option("--kind"), charter: option("--charter"), force: flag("--force") };
const valued = new Set(["--id", "--kind", "--charter", "--jobs", "--worker"]);
const dirs = argv.filter((a, i) => !a.startsWith("--") && !valued.has(argv[i - 1])).map((d) => path.resolve(d));

if (flag("--worker")) {
  // One share of a rebuild. The parent process writes the registry.
  const [index, total] = option("--worker").split("/").map(Number);
  const work = JSON.parse(process.env.BENCH_ADD_WORK);
  await withModules(async (m) => {
    const { buildFrameFromRealDay } = await m.adapter();
    const results = [];
    for (const dir of work.dirs.filter((_, i) => i % total === index)) {
      results.push(addRun(dir, { ...m, buildFrameFromRealDay }, options));
    }
    for (const name of work.frozen.filter((_, i) => i % total === index)) frozenLens(name);
    writeFile(path.join(work.tmp, `${index}.json`), JSON.stringify(results));
  });
} else if (flag("--check")) {
  await withModules((m) => check(m.registry));
} else if (flag("--all")) {
  const frozen = readJson(corpusPath).runs.map((r) => r.name);
  // Largest teams first, so that the shares take about the same time.
  const all = discover(new Set(frozen)).sort((a, b) => readJson(manifestOf(b)).n - readJson(manifestOf(a)).n);
  const jobs = Math.max(1, Number(option("--jobs") ?? 3));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bench-add-"));
  await Promise.all(Array.from({ length: jobs }, (_, i) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [self, "--worker", `${i}/${jobs}`, ...(options.force ? ["--force"] : [])], {
      cwd: viewerRoot,
      env: { ...process.env, BENCH_ADD_WORK: JSON.stringify({ dirs: all, frozen, tmp }) },
      stdio: "inherit",
    });
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`worker ${i} stopped with exit code ${code}`))));
  })));
  const results = Array.from({ length: jobs }, (_, i) => readJson(path.join(tmp, `${i}.json`))).flat();
  fs.rmSync(tmp, { recursive: true });
  for (const r of results) if (r.skipped) console.log(`[bench:add] left out ${r.skipped}`);
  await withModules((m) => {
    const counts = publish(results.filter((r) => r.row), m.registry, { replace: true });
    console.log(`[bench:add] ${JSON.stringify(counts)}`);
    check(m.registry);
  });
} else {
  if (!dirs.length) fail("Usage: npm run bench:add -- <run-dir> [<run-dir> ...] | --all | --check");
  if (options.id && dirs.length > 1) fail("--id needs exactly one run directory.");
  for (const dir of dirs) if (!fs.existsSync(manifestOf(dir))) fail(`${dir} has no export/observer/run_manifest.json.`);
  await withModules(async (m) => {
    const { buildFrameFromRealDay } = await m.adapter();
    const results = dirs.map((dir) => addRun(dir, { ...m, buildFrameFromRealDay }, options));
    const skipped = results.filter((r) => r.skipped);
    if (skipped.length) fail(`Nothing was added. ${skipped.map((r) => r.skipped).join("; ")}`);
    const counts = publish(results, m.registry, { replace: false });
    console.log(`[bench:add] Added ${results.map((r) => r.row.id).join(", ")}. ${JSON.stringify(counts)}`);
  });
}
