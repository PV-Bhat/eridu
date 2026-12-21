import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerDir = path.resolve(here, "..");
const distDir = path.join(viewerDir, "dist");

const candidates = [
  process.env.ERIDU_PACKS_SOURCE,
  path.resolve(viewerDir, "../../pvb-astro/public/openeridu"),
].filter(Boolean);

const sourceRoot = candidates.find(
  (dir) => fs.existsSync(path.join(dir, "packs")) && fs.existsSync(path.join(dir, "runs.json")),
);

if (!sourceRoot) {
  console.error(
    "[stage-deploy-packs] Could not find packs/ and runs.json. Set ERIDU_PACKS_SOURCE to a folder containing packs/ and runs.json.",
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

fs.copyFileSync(path.join(sourceRoot, "runs.json"), path.join(distDir, "runs.json"));
console.log(`[stage-deploy-packs] Staged ${copied} .epack files and runs.json into ${distDir}`);
