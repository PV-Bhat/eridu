import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const REQUIRED_FROZEN_PACKS = 199;
const REQUIRED_SUPPLEMENTAL_PACKS = 95;
const REQUIRED_TOTAL_RUNS = 294;
const REQUIRED_AFTERLIFE_SERIES = 240;
const REQUIRED_OPENING_PACKETS = 14;
const here = path.dirname(fileURLToPath(import.meta.url));
const viewerDir = path.resolve(here, "..");
const distDir = path.resolve(process.env.ERIDU_DIST_DIR || path.join(viewerDir, "dist"));
const registryPath = path.join(viewerDir, "public", "corpus", "bench-registry.json");

// Never reuse stale `.cloudflare/output/...` as an input pack source.
const candidates = [
  process.env.ERIDU_PACKS_SOURCE,
  path.resolve(viewerDir, "../../pvb-astro/public/openeridu"),
].filter(Boolean);

function hasPacksAndCatalog(dir) {
  const packsDir = path.join(dir, "packs");
  const runsPath = path.join(dir, "runs.json");
  if (!fs.existsSync(packsDir) || !fs.existsSync(runsPath)) return false;
  try {
    const count = fs.readdirSync(packsDir).filter((n) => n.endsWith(".epack")).length;
    return count >= REQUIRED_FROZEN_PACKS;
  } catch {
    return false;
  }
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

const sourceRoot = candidates.find(hasPacksAndCatalog);
if (!sourceRoot) {
  console.error(
    `[stage-deploy-packs] Could not find a clean pack source with >= ${REQUIRED_FROZEN_PACKS} .epack files and runs.json. ` +
      `Checked: ${candidates.join(", ")}. Set ERIDU_PACKS_SOURCE to a folder containing packs/ and runs.json.`,
  );
  process.exit(1);
}

// Load registry as the single authoritative manifest of what gets staged.
if (!fs.existsSync(registryPath)) {
  console.error(`[stage-deploy-packs] Missing registry ${registryPath}.`);
  process.exit(1);
}
const registry = JSON.parse(fs.readFileSync(registryPath, "utf8"));
const regRuns = Array.isArray(registry.runs) ? registry.runs : [];
if (regRuns.length !== REQUIRED_TOTAL_RUNS) {
  console.error(`[stage-deploy-packs] Registry has ${regRuns.length} runs; expected exactly ${REQUIRED_TOTAL_RUNS}.`);
  process.exit(1);
}
const frozenReg = regRuns.filter((r) => r.frozen);
const suppReg = regRuns.filter((r) => !r.frozen);
if (frozenReg.length !== REQUIRED_FROZEN_PACKS || suppReg.length !== REQUIRED_SUPPLEMENTAL_PACKS) {
  console.error(
    `[stage-deploy-packs] Registry split mismatch: frozen=${frozenReg.length} (exp ${REQUIRED_FROZEN_PACKS}), supp=${suppReg.length} (exp ${REQUIRED_SUPPLEMENTAL_PACKS}).`,
  );
  process.exit(1);
}

// Stage ONLY the exact 199 registry-listed frozen packs (remove any stale extra packs in dist/packs).
const srcPacks = path.join(sourceRoot, "packs");
const dstPacks = path.join(distDir, "packs");
fs.rmSync(dstPacks, { recursive: true, force: true });
fs.mkdirSync(dstPacks, { recursive: true });
let copied = 0;
for (const r of frozenReg) {
  const relPack = r.packPath.replace(/^\//, "");
  const fileName = path.basename(relPack);
  const srcFile = path.join(srcPacks, fileName);
  if (!fs.existsSync(srcFile)) {
    console.error(`[stage-deploy-packs] Missing frozen source pack ${srcFile}`);
    process.exit(1);
  }
  fs.copyFileSync(srcFile, path.join(dstPacks, fileName));
  copied++;
}

// Verify frozen catalog + supplemental public/runs/index.json merge to exact 294 unique registry runs.
const srcRunsPath = path.join(sourceRoot, "runs.json");
const runsParsed = JSON.parse(fs.readFileSync(srcRunsPath, "utf8"));
if (!Array.isArray(runsParsed) || runsParsed.length < REQUIRED_FROZEN_PACKS) {
  console.error(`[stage-deploy-packs] ${srcRunsPath} has ${Array.isArray(runsParsed) ? runsParsed.length : 0} runs; expected >= ${REQUIRED_FROZEN_PACKS}.`);
  process.exit(1);
}
const extraPath = path.join(viewerDir, "public", "runs", "index.json");
if (!fs.existsSync(extraPath)) {
  console.error(`[stage-deploy-packs] Missing supplemental catalog ${extraPath}. Run \`npm run bench:add -- --all\`.`);
  process.exit(1);
}
const extra = JSON.parse(fs.readFileSync(extraPath, "utf8"));
if (!Array.isArray(extra) || extra.length !== REQUIRED_SUPPLEMENTAL_PACKS) {
  console.error(`[stage-deploy-packs] ${extraPath} has ${Array.isArray(extra) ? extra.length : 0} rows; expected exactly ${REQUIRED_SUPPLEMENTAL_PACKS}.`);
  process.exit(1);
}

const names = new Set(extra.map((run) => run.name));
const merged = [...runsParsed.filter((run) => !names.has(run.name)), ...extra];
const mergedIds = new Set(merged.map((r) => r.name));
if (merged.length !== mergedIds.size || mergedIds.size !== REQUIRED_TOTAL_RUNS) {
  console.error(`[stage-deploy-packs] Merged catalog invalid: rows=${merged.length}, unique=${mergedIds.size}, expected=${REQUIRED_TOTAL_RUNS}.`);
  process.exit(1);
}
const missingInCatalog = regRuns.filter((r) => !mergedIds.has(r.id));
if (missingInCatalog.length) {
  console.error(`[stage-deploy-packs] ${missingInCatalog.length} registry IDs missing from runs.json, first ${missingInCatalog[0].id}.`);
  process.exit(1);
}

// Stage all 240 validated afterlife continuations from public/afterlife into dist/afterlife.
const afterlifeSrc = path.join(viewerDir, "public", "afterlife");
const afterlifeDst = path.join(distDir, "afterlife");
if (!fs.existsSync(afterlifeSrc)) {
  console.error(`[stage-deploy-packs] Missing ${afterlifeSrc}. Run \`node scripts/generate-afterlife.mjs\`.`);
  process.exit(1);
}
fs.rmSync(afterlifeDst, { recursive: true, force: true });
fs.mkdirSync(afterlifeDst, { recursive: true });
const afterlifeFiles = fs.readdirSync(afterlifeSrc).filter((f) => f.endsWith(".json")).sort();
for (const file of afterlifeFiles) {
  fs.copyFileSync(path.join(afterlifeSrc, file), path.join(afterlifeDst, file));
}
if (afterlifeFiles.length < REQUIRED_AFTERLIFE_SERIES) {
  console.error(`[stage-deploy-packs] Only ${afterlifeFiles.length} afterlife JSONs in ${afterlifeSrc}; expected at least ${REQUIRED_AFTERLIFE_SERIES}.`);
  process.exit(1);
}

// Ensure supplemental packed_continuation flags match staged files in merged runs.json.
const mergedById = new Map(merged.map((r) => [r.name, r]));
for (const row of extra) {
  const hasFile = fs.existsSync(path.join(afterlifeDst, `${row.name}.json`));
  if (Boolean(row.packed_continuation) !== Boolean(row.afterlife_valid && hasFile)) {
    console.error(`[stage-deploy-packs] Supplemental flag mismatch for ${row.name}: packed_continuation=${row.packed_continuation}, afterlife_valid=${row.afterlife_valid}, hasFile=${hasFile}`);
    process.exit(1);
  }
}

// Stage and verify opening packets (`public/runs/opening` -> `dist/runs/opening`).
const openingSrc = path.join(viewerDir, "public", "runs", "opening");
const openingDst = path.join(distDir, "runs", "opening");
if (!fs.existsSync(openingSrc)) {
  console.error(`[stage-deploy-packs] Missing ${openingSrc}. Run \`node scripts/bake-opening-packets.mjs\`.`);
  process.exit(1);
}
fs.rmSync(openingDst, { recursive: true, force: true });
fs.cpSync(openingSrc, openingDst, { recursive: true });
const openingIndexPath = path.join(openingDst, "index.json");
if (!fs.existsSync(openingIndexPath)) {
  console.error(`[stage-deploy-packs] Missing opening index ${openingIndexPath}.`);
  process.exit(1);
}
const openingIndex = JSON.parse(fs.readFileSync(openingIndexPath, "utf8"));
if (!Array.isArray(openingIndex)) {
  console.error(`[stage-deploy-packs] Expected array in ${openingIndexPath}.`);
  process.exit(1);
}
const openingPackets = [];
for (const meta of openingIndex) {
  if (!meta || typeof meta !== "object" || !meta.entryUrl) continue;
  const absP = path.join(distDir, String(meta.entryUrl).replace(/^\//, ""));
  if (!fs.existsSync(absP)) {
    console.error(`[stage-deploy-packs] Missing opening packet ${meta.entryUrl} for ${meta.runId} d${meta.day}`);
    process.exit(1);
  }
  const statBytes = fs.statSync(absP).size;
  if (typeof meta.rawBytes === "number" && meta.rawBytes !== statBytes) {
    console.error(`[stage-deploy-packs] Opening packet byte mismatch for ${meta.runId} d${meta.day}: manifest=${meta.rawBytes}, disk=${statBytes}`);
    process.exit(1);
  }
  if (meta.summaryUrl) {
    const absSum = path.join(distDir, String(meta.summaryUrl).replace(/^\//, ""));
    if (!fs.existsSync(absSum)) {
      console.error(`[stage-deploy-packs] Missing opening summary ${meta.summaryUrl} for ${meta.runId} d${meta.day}`);
      process.exit(1);
    }
  }
  openingPackets.push(`${meta.runId}:d${meta.day}`);
}
if (openingPackets.length < REQUIRED_OPENING_PACKETS) {
  console.error(`[stage-deploy-packs] Only ${openingPackets.length} opening packets verified; expected at least ${REQUIRED_OPENING_PACKETS}.`);
  process.exit(1);
}

// Independently decode and verify ALL 294 staged packs + lens slices + stills + afterlife endpoints.
const problems = [];
const packHashes = {};
for (const r of [...regRuns].sort((a, b) => a.id.localeCompare(b.id))) {
  const relPack = r.packPath.replace(/^\//, "");
  const absPack = path.join(distDir, relPack);
  if (!fs.existsSync(absPack)) { problems.push(`${r.id}: missing pack ${r.packPath}`); continue; }
  const gz = fs.readFileSync(absPack);
  if (gz.length > 25 * 1024 * 1024) problems.push(`${r.id}: pack exceeds 25 MiB Cloudflare limit`);
  try {
    const bundle = JSON.parse(zlib.gunzipSync(gz).toString("utf8"));
    const frames = Array.isArray(bundle.frames) ? bundle.frames : [];
    if (frames.length !== r.days) problems.push(`${r.id}: frame count ${frames.length} != days ${r.days}`);
    const last = frames.at(-1);
    if (!last || Math.round(last.score) !== Math.round(r.activeScore)) {
      problems.push(`${r.id}: last frame score ${last ? Math.round(last.score) : "none"} != activeScore ${r.activeScore}`);
    }
    if (bundle.manifest?.run_id && bundle.manifest.run_id !== r.id) {
      problems.push(`${r.id}: manifest run_id ${bundle.manifest.run_id} mismatch`);
    }
    packHashes[r.id] = crypto.createHash("sha256").update(gz).digest("hex");
  } catch (e) {
    problems.push(`${r.id}: pack decode failed (${e.message})`);
  }
  if (r.lensSlicePath) {
    const absLens = path.join(distDir, r.lensSlicePath.replace(/^\//, ""));
    if (!fs.existsSync(absLens)) problems.push(`${r.id}: missing lens ${r.lensSlicePath}`);
    else {
      const slice = JSON.parse(fs.readFileSync(absLens, "utf8"));
      if (Math.round(slice.score?.at(-1)) !== Math.round(r.activeScore)) {
        problems.push(`${r.id}: lens final score mismatch`);
      }
    }
  }
  if (r.stillPath && !fs.existsSync(path.join(distDir, r.stillPath.replace(/^\//, "")))) {
    problems.push(`${r.id}: missing still ${r.stillPath}`);
  }
  const cat = mergedById.get(r.id);
  if (!cat) problems.push(`${r.id}: missing merged catalog row`);
}

if (problems.length) {
  console.error(`[stage-deploy-packs] Release gate failed (${problems.length} issue(s)):\n  ${problems.slice(0, 20).join("\n  ")}`);
  process.exit(1);
}

const mergedJson = JSON.stringify(merged);
const runsJsonPath = path.join(distDir, "runs.json");
fs.writeFileSync(runsJsonPath, mergedJson, "utf8");
const releaseManifest = {
  schemaVersion: "eridu-release-manifest-1",
  counts: {
    totalRuns: REQUIRED_TOTAL_RUNS,
    frozenPacks: copied,
    supplementalPacks: suppReg.length,
    afterlifeSeries: afterlifeFiles.length,
    openingPackets: openingPackets.length,
  },
  runsJsonSha256: crypto.createHash("sha256").update(mergedJson, "utf8").digest("hex"),
  registrySha256: sha256File(registryPath),
  packSha256: packHashes,
};
fs.writeFileSync(path.join(distDir, "release-manifest.json"), JSON.stringify(releaseManifest, null, 2) + "\n", "utf8");

console.log(
  `[stage-deploy-packs] OK. Verified ${REQUIRED_TOTAL_RUNS}/${REQUIRED_TOTAL_RUNS} decoded packs (${copied} frozen, ${suppReg.length} supp), ${afterlifeFiles.length} afterlife series, ${openingPackets.length} opening packets into ${distDir}.`,
);
