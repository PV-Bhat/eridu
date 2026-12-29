/**
 * Generate and verify all 240 standalone Act II daily continuation files under `public/afterlife/<id>.json`.
 *   - 179 frozen series from `public/corpus/eridu-all-runs-corpus.json`
 *   - 61 supplemental series from `../../Eridu-e11/runs/<id>/machine_only.json` (or `ERIDU_RESEARCH_ROOT`)
 *
 * Also synchronizes `packed_continuation` flags inside `public/runs/index.json` (61 true, 34 false).
 * Validates every series with `classifyAfterlifeSeries` from `src/prototype/brand.ts` — zero fabricated days,
 * zero baseline discrepancies allowed.
 *
 * Usage:
 *   node scripts/generate-afterlife.mjs           # build missing/stale files & sync index flags
 *   node scripts/generate-afterlife.mjs --check   # verify 240/240 files & flags without writing
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerRoot = path.resolve(here, "..");
const publicDir = path.join(viewerRoot, "public");
const afterlifeDir = path.join(publicDir, "afterlife");
const corpusPath = path.join(publicDir, "corpus", "eridu-all-runs-corpus.json");
const registryPath = path.join(publicDir, "corpus", "bench-registry.json");
const catalogPath = path.join(publicDir, "runs", "index.json");
const researchRoot = path.resolve(
  process.env.ERIDU_RESEARCH_ROOT || path.join(viewerRoot, "..", "..", "Eridu-e11"),
);
const researchRunsDir = path.join(researchRoot, "runs");
const CHECK_ONLY = process.argv.includes("--check");
const EXPECTED_FROZEN = 179;
const EXPECTED_SUPPLEMENTAL = 61;
const EXPECTED_TOTAL = EXPECTED_FROZEN + EXPECTED_SUPPLEMENTAL;

const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const writeAtomic = (file, data) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data, "utf8");
  fs.renameSync(tmp, file);
};

function normalizeSeriesObject(series) {
  const out = {};
  const entries = Array.isArray(series)
    ? series.map(([day, score]) => [Number(day), Math.round(Number(score))])
    : Object.entries(series ?? {}).map(([day, score]) => [Number(day), Math.round(Number(score))]);
  entries.sort((a, b) => a[0] - b[0]);
  for (const [day, score] of entries) {
    if (!Number.isInteger(day) || !Number.isFinite(score)) {
      throw new Error(`Invalid series pair [${day}, ${score}]`);
    }
    out[String(day)] = score;
  }
  return out;
}

function serializeAfterlife(doc) {
  const ordered = {
    to: doc.to,
    ...(doc.engine_id ? { engine_id: doc.engine_id } : {}),
    stopped_at_ceiling: Boolean(doc.stopped_at_ceiling),
    series: doc.series,
  };
  return JSON.stringify(ordered);
}

async function loadClassifier() {
  const version = readJson(path.join(viewerRoot, "package.json")).version;
  const server = await createServer({
    root: viewerRoot,
    configFile: false,
    define: { __APP_VERSION__: JSON.stringify(version) },
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, watch: null, ws: false },
    logLevel: "error",
  });
  try {
    const brand = await server.ssrLoadModule("/src/prototype/brand.ts");
    return brand.classifyAfterlifeSeries;
  } finally {
    await server.close();
  }
}

function verifyExisting() {
  const corpus = readJson(corpusPath);
  const catalog = readJson(catalogPath);
  const frozenIds = corpus.runs.filter((r) => r.afterlife && Array.isArray(r.afterlife.series)).map((r) => r.name);
  const suppIds = catalog.filter((r) => r.afterlife_valid).map((r) => r.name);
  const problems = [];
  if (frozenIds.length !== EXPECTED_FROZEN) {
    problems.push(`Expected ${EXPECTED_FROZEN} frozen series, found ${frozenIds.length}`);
  }
  if (suppIds.length !== EXPECTED_SUPPLEMENTAL) {
    problems.push(`Expected ${EXPECTED_SUPPLEMENTAL} valid supplemental runs, found ${suppIds.length}`);
  }
  const allExpected = new Set([...frozenIds, ...suppIds]);
  if (allExpected.size !== EXPECTED_TOTAL) {
    problems.push(`Expected ${EXPECTED_TOTAL} unique continuation IDs, found ${allExpected.size}`);
  }
  for (const id of allExpected) {
    const file = path.join(afterlifeDir, `${id}.json`);
    if (!fs.existsSync(file)) {
      problems.push(`Missing ${path.relative(viewerRoot, file)}`);
      continue;
    }
    try {
      const parsed = readJson(file);
      if (!parsed.series || typeof parsed.series !== "object" || Object.keys(parsed.series).length < 2) {
        problems.push(`${id}: invalid or empty series`);
      }
    } catch (e) {
      problems.push(`${id}: JSON parse failed (${e.message})`);
    }
  }
  for (const row of catalog) {
    const expectedFlag = Boolean(row.afterlife_valid && fs.existsSync(path.join(afterlifeDir, `${row.name}.json`)));
    if (Boolean(row.packed_continuation) !== expectedFlag) {
      problems.push(`runs/index.json ${row.name}: packed_continuation=${row.packed_continuation}, expected ${expectedFlag}`);
    }
  }
  if (problems.length) {
    console.error(`[afterlife] Check failed (${problems.length} issue(s)):\n  ${problems.slice(0, 20).join("\n  ")}`);
    process.exit(1);
  }
  console.log(`[afterlife] OK. Verified ${allExpected.size}/${EXPECTED_TOTAL} continuation files (${frozenIds.length} frozen, ${suppIds.length} supplemental) and ${suppIds.length} catalog flags.`);
}

if (CHECK_ONLY) {
  verifyExisting();
  process.exit(0);
}

const classifyAfterlifeSeries = await loadClassifier();
const corpus = readJson(corpusPath);
const registry = readJson(registryPath);
const catalog = readJson(catalogPath);
const regById = new Map(registry.runs.map((r) => [r.id, r]));

fs.mkdirSync(afterlifeDir, { recursive: true });
let written = 0;
let preserved = 0;
const validIds = new Set();

// 1. 179 frozen series from public/corpus/eridu-all-runs-corpus.json
for (const run of corpus.runs) {
  const af = run.afterlife;
  if (!af || !Array.isArray(af.series) || af.series.length < 2) continue;
  const series = normalizeSeriesObject(af.series);
  const doc = {
    to: Number(af.to ?? 400),
    stopped_at_ceiling: Boolean(af.stallVerified),
    series,
  };
  const cls = classifyAfterlifeSeries(run.name, doc, {
    expectedD100Score: Math.round(run.score),
    expectedTargetDay: doc.to,
  });
  if (!cls.valid) {
    throw new Error(`Frozen continuation ${run.name} failed validation: ${cls.invalidReason ?? "invalid"}`);
  }
  if (Math.round(cls.lastScore) !== Math.round(af.lastScore)) {
    throw new Error(`Frozen continuation ${run.name} lastScore mismatch: ${cls.lastScore} vs ${af.lastScore}`);
  }
  if (cls.lastDay !== af.lastDay) {
    throw new Error(`Frozen continuation ${run.name} lastDay mismatch: ${cls.lastDay} vs ${af.lastDay}`);
  }
  if (cls.regime !== af.regime) {
    throw new Error(`Frozen continuation ${run.name} regime mismatch: ${cls.regime} vs ${af.regime}`);
  }
  const outFile = path.join(afterlifeDir, `${run.name}.json`);
  const payload = serializeAfterlife(doc);
  if (fs.existsSync(outFile) && fs.readFileSync(outFile, "utf8") === payload) preserved++;
  else {
    writeAtomic(outFile, payload);
    written++;
  }
  validIds.add(run.name);
}

// 2. 61 supplemental series from Eridu-e11/runs/<id>/machine_only.json (preserving existing astra63 if present)
let suppCount = 0;
for (const row of catalog) {
  if (!row.afterlife_valid) {
    row.packed_continuation = false;
    continue;
  }
  const regRow = regById.get(row.name);
  if (!regRow) throw new Error(`Catalog run ${row.name} missing from bench-registry.json`);
  const existingPath = path.join(afterlifeDir, `${row.name}.json`);
  const srcPath = path.join(researchRunsDir, row.name, "machine_only.json");
  let rawDoc;
  if (fs.existsSync(srcPath)) {
    rawDoc = readJson(srcPath);
  } else if (fs.existsSync(existingPath)) {
    rawDoc = readJson(existingPath);
  } else {
    throw new Error(`Missing machine_only.json for ${row.name} at ${srcPath}`);
  }
  const series = normalizeSeriesObject(rawDoc.series);
  const doc = {
    to: Number(rawDoc.to ?? row.afterlife_target_day ?? 400),
    ...(rawDoc.engine_id ? { engine_id: rawDoc.engine_id } : {}),
    stopped_at_ceiling: Boolean(rawDoc.stopped_at_ceiling),
    series,
  };
  const cls = classifyAfterlifeSeries(row.name, doc, {
    expectedD100Score: Math.round(regRow.activeScore),
    expectedTargetDay: doc.to,
  });
  if (!cls.valid) {
    throw new Error(`Supplemental continuation ${row.name} failed validation: ${cls.invalidReason ?? "invalid"}`);
  }
  if (regRow.restScore != null && Math.round(cls.lastScore) !== Math.round(regRow.restScore)) {
    throw new Error(`Supplemental ${row.name} restScore mismatch: ${cls.lastScore} vs ${regRow.restScore}`);
  }
  if (regRow.restDay != null && cls.lastDay !== regRow.restDay) {
    throw new Error(`Supplemental ${row.name} restDay mismatch: ${cls.lastDay} vs ${regRow.restDay}`);
  }
  const payload = serializeAfterlife(doc);
  if (fs.existsSync(existingPath)) {
    const cur = readJson(existingPath);
    if (
      cur.to === doc.to &&
      Boolean(cur.stopped_at_ceiling) === doc.stopped_at_ceiling &&
      JSON.stringify(normalizeSeriesObject(cur.series)) === JSON.stringify(doc.series)
    ) {
      preserved++;
    } else {
      writeAtomic(existingPath, payload);
      written++;
    }
  } else {
    writeAtomic(existingPath, payload);
    written++;
  }
  row.packed_continuation = true;
  validIds.add(row.name);
  suppCount++;
}

if (validIds.size !== EXPECTED_TOTAL || suppCount !== EXPECTED_SUPPLEMENTAL) {
  throw new Error(`Expected ${EXPECTED_TOTAL} total (${EXPECTED_SUPPLEMENTAL} supp), got ${validIds.size} (${suppCount} supp)`);
}

writeAtomic(catalogPath, JSON.stringify(catalog));
console.log(
  `[afterlife] Generated ${validIds.size}/${EXPECTED_TOTAL} validated continuations (${EXPECTED_FROZEN} frozen, ${suppCount} supplemental; written=${written}, unchanged=${preserved}) and synced public/runs/index.json.`,
);
