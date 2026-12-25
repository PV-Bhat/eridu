import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MIN_REQUIRED_PACKS = 199;
const here = path.dirname(fileURLToPath(import.meta.url));
const viewerDir = path.resolve(here, "..");
const distDir = path.join(viewerDir, "dist");

const candidates = [
  process.env.ERIDU_PACKS_SOURCE,
  path.resolve(viewerDir, "../../pvb-astro/public/openeridu"),
  path.resolve(viewerDir, ".cloudflare/output/v1/workers/default/assets"),
].filter(Boolean);

function hasPacksAndCatalog(dir) {
  const packsDir = path.join(dir, "packs");
  const runsPath = path.join(dir, "runs.json");
  if (!fs.existsSync(packsDir) || !fs.existsSync(runsPath)) return false;
  try {
    const count = fs.readdirSync(packsDir).filter((n) => n.endsWith(".epack")).length;
    return count >= MIN_REQUIRED_PACKS;
  } catch {
    return false;
  }
}

const sourceRoot = candidates.find(hasPacksAndCatalog);

if (!sourceRoot) {
  console.error(
    `[stage-deploy-packs] Could not find a pack source with >= ${MIN_REQUIRED_PACKS} .epack files and runs.json. ` +
      `Checked: ${candidates.join(", ")}. Set ERIDU_PACKS_SOURCE to a folder containing packs/ and runs.json.`,
  );
  process.exit(1);
}

const srcPacks = path.join(sourceRoot, "packs");
const dstPacks = path.join(distDir, "packs");
fs.mkdirSync(dstPacks, { recursive: true });

let copied = 0;
for (const entry of fs.readdirSync(srcPacks, { withFileTypes: true })) {
  if (!entry.isFile() || !entry.name.endsWith(".epack")) continue;
  fs.copyFileSync(path.join(srcPacks, entry.name), path.join(dstPacks, entry.name));
  copied++;
}

if (copied < MIN_REQUIRED_PACKS) {
  console.error(
    `[stage-deploy-packs] Only staged ${copied} .epack files from ${srcPacks}; expected at least ${MIN_REQUIRED_PACKS}.`,
  );
  process.exit(1);
}

const srcRunsPath = path.join(sourceRoot, "runs.json");
const runsRaw = fs.readFileSync(srcRunsPath, "utf8");
const runsParsed = JSON.parse(runsRaw);
if (!Array.isArray(runsParsed) || runsParsed.length < MIN_REQUIRED_PACKS) {
  console.error(
    `[stage-deploy-packs] ${srcRunsPath} has ${Array.isArray(runsParsed) ? runsParsed.length : 0} runs; expected at least ${MIN_REQUIRED_PACKS}.`,
  );
  process.exit(1);
}

fs.writeFileSync(path.join(distDir, "runs.json"), runsRaw, "utf8");
console.log(
  `[stage-deploy-packs] Staged ${copied} .epack files and runs.json (${runsParsed.length} runs) from ${sourceRoot} into ${distDir}`,
);
