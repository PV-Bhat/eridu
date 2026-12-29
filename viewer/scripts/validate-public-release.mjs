#!/usr/bin/env node
/**
 * Open Eridu / Project ERiDU — Automated Public Release Hygiene Validator (Sprint 7)
 *
 * Scans `viewer/src/prototype/`, `viewer/public/episodes/`, `viewer/public/brand/`,
 * `viewer/public/sky/`, and `viewer/index.html` for release-blocking defects:
 *   1. Zero `OpenERiDU` / `OpenEridu` merged typos in user-facing UI strings & assets
 *   2. Zero retired coral `#e8846b` in Sprint 7 CSS/TSX/OG assets
 *   3. Zero user-facing "dusk" labels (#423 Owner Dawn Override; silent legacy `?sky=` aliases allowed)
 *   4. Zero relative `og:image` / `twitter:image` URLs in `platform-seo.ts` & `index.html`
 *   5. Zero leaked local filesystem paths, personal emails, or private names in public trees
 *   6. Presence & binary/structural validity of required public release assets:
 *      - `public/sky/cloud-field.png`
 *      - `public/episodes/ep1.json`
 *      - `public/episodes/ep1-faststart.epack` (gzip + v2 schema + SHA-256 parity with index)
 *      - `public/episodes/ep1.vtt`
 *      - `public/episodes/ep1-cue-sheet.csv`
 *      - `public/brand/og/og-{home,bench,research,explore,data,ep1,guide,swarm}.{svg,png}`
 *      - `public/apple-touch-icon.png` and `public/brand/apple-touch-icon.png` (180x180)
 *
 * Usage:
 *   node scripts/validate-public-release.mjs [--json] [--strict]
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerRoot = path.resolve(here, "..");
const argv = process.argv.slice(2);
const JSON_OUT = argv.includes("--json");
const STRICT = argv.includes("--strict");

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const GZIP_MAGIC = Buffer.from([0x1f, 0x8b]);

const SPRINT7_NEW_PREFIXES = [
  "src/prototype/platform/",
  "src/prototype/cards/",
  "src/prototype/episode/",
  "src/prototype/research/",
  "src/prototype/studio/",
  "src/prototype/lut/",
  "src/prototype/ui/tokens.css",
  "src/prototype/ui/dawn-audio-dock",
  "src/prototype/platform-seo.ts",
  "src/prototype/soundscape.ts",
  "src/prototype/ambient-city-sfx.ts",
  "src/prototype/world-plan.ts",
  "src/prototype/corpus-facts.ts",
  "src/prototype/share-link.ts",
  "public/brand/og/",
  "public/episodes/",
];

function rel(absPath) {
  return path.relative(viewerRoot, absPath).replace(/\\/g, "/");
}

function isTestFile(relPath) {
  return /\.(?:test|spec)\.[cm]?[jt]sx?$/i.test(relPath) || relPath.includes("/tests/");
}

function isSprint7File(relPath) {
  return SPRINT7_NEW_PREFIXES.some((prefix) => relPath === prefix || relPath.startsWith(prefix));
}

function walkFiles(dir, exts) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  const stack = [dir];
  while (stack.length) {
    const cur = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch (err) {
      if (err && err.code === "ENOENT") continue;
      throw err;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const full = path.join(cur, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "node_modules" || entry.name === "dist") continue;
        stack.push(full);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (!exts || exts.has(ext)) out.push(full);
      }
    }
  }
  return out.sort();
}

function stripCommentsForUiScan(text, ext) {
  if (ext === ".css") {
    return text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
  }
  if (ext === ".ts" || ext === ".tsx" || ext === ".js" || ext === ".mjs") {
    // Replace block and line comments with spaces while preserving line numbers
    return text
      .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
      .replace(/(^|[^:\\])\/\/[^\n]*/g, (m, pre) => pre + " ".repeat(m.length - pre.length));
  }
  return text;
}

const report = {
  viewerRoot,
  checkedAt: new Date().toISOString(),
  scannedFiles: 0,
  checks: {},
  failures: [],
  warnings: [],
};

function addFailure(check, file, line, message) {
  report.failures.push({ check, file, line, message });
}
function addWarning(check, file, line, message) {
  report.warnings.push({ check, file, line, message });
}

// Gather text files across `src/prototype/`, `public/episodes/`, `public/brand/`, and `index.html`
const TEXT_EXTS = new Set([".ts", ".tsx", ".css", ".json", ".svg", ".vtt", ".csv", ".html"]);
const scanTargets = [
  ...walkFiles(path.join(viewerRoot, "src", "prototype"), TEXT_EXTS),
  ...walkFiles(path.join(viewerRoot, "public", "episodes"), TEXT_EXTS),
  ...walkFiles(path.join(viewerRoot, "public", "brand"), new Set([".svg", ".json"])),
  path.join(viewerRoot, "index.html"),
].filter((f) => fs.existsSync(f));

report.scannedFiles = scanTargets.length;

// ---------------------------------------------------------------------------
// 1. Brand spelling (`OpenERiDU` / `OpenEridu` typos in user-facing strings)
// 2. Retired coral (`#e8846b` in Sprint 7 CSS/TSX/OG assets)
// 3. User-facing "dusk" labels (#423 Dawn Override; legacy `?sky=` aliases ok)
// 4. Privacy & local-path leakage
// ---------------------------------------------------------------------------
const BRAND_TYPO_RE = /\b(?:OpenERiDU|OpenEridu)\b/;
const CORAL_RE = /#e8846b\b|rgb\(\s*232\s*,\s*132\s*,\s*107\s*\)/i;
const USER_FACING_DUSK_RE =
  /(?:["'`>])[^"'`<>\n]*\b(?:Synthwave\s+Dusk|Cyber(?:-Sumer)?\s+Dusk|Dusk\s+(?:sky|preset|mode|theme|light|horizon))\b[^"'`<>\n]*(?:["'`<])/i;
const LABEL_DUSK_RE = /\b(?:label|title|text|name|heading|caption)\s*:\s*["'`][^"'`\n]*\bdusk\b[^"'`\n]*["'`]/i;
const LOCAL_PATH_RE = /[A-Za-z]:\\Users\\[^\\\s"'`]+|\/Users\/[^/\s"'`]+/;
const PERSONAL_EMAIL_RE = /\b[A-Za-z0-9._%+-]+@(?:gmail|yahoo|hotmail|outlook|icloud|protonmail)\.com\b/i;

// Known legacy non-UI identifier contexts where `OpenEridu` appears only as a technical comment/slug/fixture
const ALLOW_BRAND_LINE_RE = /(?:eridu-all-runs-corpus|openeridu\.org|openeridu-|#0|never\s+`|ban|forbid|typo)/i;

let brandHardHits = 0;
let brandLegacyWarnings = 0;
let coralSprint7Hits = 0;
let coralLegacyWarnings = 0;
let duskHardHits = 0;
let duskLegacyWarnings = 0;
let privacyHits = 0;

for (const absPath of scanTargets) {
  const relPath = rel(absPath);
  if (isTestFile(relPath)) continue;
  const ext = path.extname(absPath).toLowerCase();
  let raw;
  try {
    raw = fs.readFileSync(absPath, "utf8");
  } catch (err) {
    if (err && err.code === "ENOENT") continue;
    throw err;
  }
  const clean = stripCommentsForUiScan(raw, ext);
  const lines = clean.split(/\r?\n/);
  const inSprint7 = isSprint7File(relPath) || relPath === "index.html";

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;

    // 1. Brand spelling
    if (BRAND_TYPO_RE.test(line) && !ALLOW_BRAND_LINE_RE.test(line)) {
      if (inSprint7) {
        brandHardHits++;
        addFailure("brand_spelling", relPath, lineNo, `Merged brand typo found: ${line.trim().slice(0, 110)}`);
      } else {
        brandLegacyWarnings++;
        addWarning("brand_spelling_legacy", relPath, lineNo, `Legacy merged brand spelling: ${line.trim().slice(0, 110)}`);
      }
    }

    // 2. Retired coral #e8846b
    if (CORAL_RE.test(line)) {
      if (inSprint7) {
        coralSprint7Hits++;
        addFailure("retired_coral", relPath, lineNo, `Retired coral #e8846b in Sprint 7 file: ${line.trim().slice(0, 110)}`);
      } else {
        coralLegacyWarnings++;
        addWarning("retired_coral_legacy", relPath, lineNo, `Legacy coral #e8846b reference: ${line.trim().slice(0, 110)}`);
      }
    }

    // 3. User-facing "dusk" labels (silent legacy aliases `cyber_dusk` / `synthwave_dusk` allowed)
    const isSilentAliasOnly =
      /\b(?:cyber_dusk|synthwave_dusk)\b/.test(line) && !USER_FACING_DUSK_RE.test(line) && !LABEL_DUSK_RE.test(line);
    if (!isSilentAliasOnly && (USER_FACING_DUSK_RE.test(line) || LABEL_DUSK_RE.test(line))) {
      if (inSprint7) {
        duskHardHits++;
        addFailure("dawn_override_dusk_label", relPath, lineNo, `User-facing Dusk label in Sprint 7 file: ${line.trim().slice(0, 110)}`);
      } else {
        duskLegacyWarnings++;
        addWarning("dawn_override_dusk_legacy", relPath, lineNo, `Legacy Dusk label: ${line.trim().slice(0, 110)}`);
      }
    }

    // 4. Local user paths & personal emails in shipped code/assets
    if (LOCAL_PATH_RE.test(line)) {
      privacyHits++;
      addFailure("privacy_local_path", relPath, lineNo, `Local user filesystem path leaked: ${line.trim().slice(0, 110)}`);
    }
    if (PERSONAL_EMAIL_RE.test(line)) {
      privacyHits++;
      addFailure("privacy_email", relPath, lineNo, `Personal email leaked: ${line.trim().slice(0, 110)}`);
    }
  }
}

report.checks.brandSpelling = {
  pass: brandHardHits === 0 && (!STRICT || brandLegacyWarnings === 0),
  sprint7Hits: brandHardHits,
  legacyWarnings: brandLegacyWarnings,
};
report.checks.retiredCoral = {
  pass: coralSprint7Hits === 0 && (!STRICT || coralLegacyWarnings === 0),
  sprint7Hits: coralSprint7Hits,
  legacyWarnings: coralLegacyWarnings,
};
report.checks.dawnOverrideNoDuskLabels = {
  pass: duskHardHits === 0 && (!STRICT || duskLegacyWarnings === 0),
  sprint7Hits: duskHardHits,
  legacyWarnings: duskLegacyWarnings,
};
report.checks.privacyAndPaths = {
  pass: privacyHits === 0,
  hits: privacyHits,
};

// ---------------------------------------------------------------------------
// 5. Absolute `og:image` / `twitter:image` URLs in `index.html` & `platform-seo.ts`
// ---------------------------------------------------------------------------
const ogIssues = [];
const indexHtmlPath = path.join(viewerRoot, "index.html");
const viteConfigPath = path.join(viewerRoot, "vite.config.ts");
const viteConfigText = fs.existsSync(viteConfigPath) ? fs.readFileSync(viteConfigPath, "utf8") : "";
const viteHasDefaultSiteUrl =
  /VITE_SITE_URL/.test(viteConfigText) && /https:\/\//.test(viteConfigText);

if (fs.existsSync(indexHtmlPath)) {
  const html = fs.readFileSync(indexHtmlPath, "utf8");
  const metaRe = /<meta\b[^>]+(?:property|name)=["'](og:image|twitter:image|og:url)["'][^>]*>/gi;
  let m;
  while ((m = metaRe.exec(html))) {
    const tag = m[0];
    const attr = m[1];
    const cMatch = /content=["']([^"']+)["']/i.exec(tag);
    const val = cMatch ? cMatch[1] : "";
    const isAbsolute = /^https?:\/\//i.test(val);
    const isEnvTemplated = val.startsWith("%VITE_SITE_URL%/");
    if (!isAbsolute && !(isEnvTemplated && viteHasDefaultSiteUrl)) {
      ogIssues.push({
        file: "index.html",
        attr,
        value: val,
        reason: isEnvTemplated
          ? "Uses %VITE_SITE_URL% without guaranteed https:// fallback in vite.config.ts"
          : "Relative social metadata URL",
      });
      if (isEnvTemplated) {
        addWarning("og_image_template", "index.html", 19, `${attr}="${val}" relies on VITE_SITE_URL env at build time`);
      } else {
        addFailure("og_image_relative", "index.html", 19, `Relative ${attr} URL: ${val}`);
      }
    }
  }
}

const seoPath = path.join(viewerRoot, "src", "prototype", "platform-seo.ts");
let seoAbsoluteOk = false;
if (fs.existsSync(seoPath)) {
  const seoText = fs.readFileSync(seoPath, "utf8");
  const hasHttpsDefault = /DEFAULT_SITE_URL\s*=\s*["']https:\/\/[^"']+["']/.test(seoText);
  const hasRelativeOgReturn = /return\s+["']\.?\/brand\/og\//.test(seoText);
  seoAbsoluteOk = hasHttpsDefault && !hasRelativeOgReturn;
  if (!seoAbsoluteOk) {
    addFailure("platform_seo_og", "src/prototype/platform-seo.ts", 29, "platform-seo.ts must guarantee absolute https:// OG URLs");
  }
} else {
  addFailure("platform_seo_missing", "src/prototype/platform-seo.ts", 1, "Missing platform-seo.ts");
}

report.checks.ogImageAbsolute = {
  pass: seoAbsoluteOk && ogIssues.filter((x) => !x.value.startsWith("%VITE_SITE_URL%/")).length === 0,
  platformSeoAbsolute: seoAbsoluteOk,
  indexHtmlIssues: ogIssues,
};

// ---------------------------------------------------------------------------
// 6. Required Public Release Assets Presence & Structural Validity
// ---------------------------------------------------------------------------
const assetChecks = {};

function checkPng(relPath, minBytes = 1024) {
  const abs = path.join(viewerRoot, relPath);
  if (!fs.existsSync(abs)) {
    addFailure("missing_asset", relPath, 0, `Missing required PNG asset: ${relPath}`);
    return { exists: false, valid: false };
  }
  const buf = fs.readFileSync(abs);
  const validMagic = buf.length >= 24 && buf.subarray(0, 8).equals(PNG_MAGIC);
  const width = validMagic ? buf.readUInt32BE(16) : 0;
  const height = validMagic ? buf.readUInt32BE(20) : 0;
  const valid = validMagic && buf.length >= minBytes && width > 0 && height > 0;
  if (!valid) {
    addFailure("invalid_asset", relPath, 0, `Invalid PNG asset (${buf.length} B, ${width}x${height})`);
  }
  return { exists: true, valid, bytes: buf.length, width, height };
}

assetChecks.cloudFieldPng = checkPng("public/sky/cloud-field.png", 1024);

// ep1.json
{
  const relPath = "public/episodes/ep1.json";
  const abs = path.join(viewerRoot, relPath);
  if (!fs.existsSync(abs)) {
    addFailure("missing_asset", relPath, 0, "Missing Episode 1 manifest");
    assetChecks.ep1Json = { exists: false, valid: false };
  } else {
    try {
      const ep1 = JSON.parse(fs.readFileSync(abs, "utf8"));
      const valid =
        ep1.version === 1 &&
        ep1.id === "ep1-the-minds-went-quiet" &&
        ep1.runId === "astra-castle-n20-02" &&
        Array.isArray(ep1.chapters) &&
        ep1.chapters.length === 6;
      if (!valid) addFailure("invalid_asset", relPath, 0, "ep1.json failed structural validation");
      assetChecks.ep1Json = { exists: true, valid, chapters: ep1.chapters?.length ?? 0, bytes: fs.statSync(abs).size };
    } catch (e) {
      addFailure("invalid_asset", relPath, 0, `ep1.json parse error: ${e.message}`);
      assetChecks.ep1Json = { exists: true, valid: false };
    }
  }
}

// ep1-faststart.epack + ep1-chapters-index.json parity
{
  const relPack = "public/episodes/ep1-faststart.epack";
  const relIdx = "public/episodes/ep1-chapters-index.json";
  const absPack = path.join(viewerRoot, relPack);
  const absIdx = path.join(viewerRoot, relIdx);
  if (!fs.existsSync(absPack)) {
    addFailure("missing_asset", relPack, 0, "Missing ep1-faststart.epack");
    assetChecks.ep1FastStartEpack = { exists: false, valid: false };
  } else {
    const gzBuf = fs.readFileSync(absPack);
    const isGz = gzBuf.length > 100 && gzBuf.subarray(0, 2).equals(GZIP_MAGIC);
    const sha256 = crypto.createHash("sha256").update(gzBuf).digest("hex");
    let frameCount = 0;
    let schemaVersion = 0;
    let indexShaMatch = null;
    try {
      const payload = JSON.parse(zlib.gunzipSync(gzBuf).toString("utf8"));
      frameCount = Array.isArray(payload.frames) ? payload.frames.length : 0;
      schemaVersion = Number(payload.frameSchemaVersion ?? 0);
    } catch (e) {
      addFailure("invalid_asset", relPack, 0, `ep1-faststart.epack gunzip/JSON error: ${e.message}`);
    }
    if (fs.existsSync(absIdx)) {
      try {
        const idx = JSON.parse(fs.readFileSync(absIdx, "utf8"));
        indexShaMatch = idx?.fastStartPack?.sha256 === sha256;
        if (!indexShaMatch) {
          addFailure("invalid_asset", relPack, 0, "ep1-faststart.epack SHA-256 does not match ep1-chapters-index.json");
        }
      } catch {}
    }
    const valid = isGz && schemaVersion === 2 && frameCount === 18 && indexShaMatch !== false;
    if (!valid) addFailure("invalid_asset", relPack, 0, `Invalid ep1-faststart.epack (frames=${frameCount}, schema=${schemaVersion})`);
    assetChecks.ep1FastStartEpack = { exists: true, valid, bytes: gzBuf.length, frameCount, schemaVersion, sha256, indexShaMatch };
  }
}

// ep1.vtt
{
  const relPath = "public/episodes/ep1.vtt";
  const abs = path.join(viewerRoot, relPath);
  if (!fs.existsSync(abs)) {
    addFailure("missing_asset", relPath, 0, "Missing ep1.vtt");
    assetChecks.ep1Vtt = { exists: false, valid: false };
  } else {
    const text = fs.readFileSync(abs, "utf8");
    const cues = (text.match(/-->/g) || []).length;
    const valid = text.trimStart().startsWith("WEBVTT") && cues >= 20;
    if (!valid) addFailure("invalid_asset", relPath, 0, `Invalid WebVTT (${cues} cues)`);
    assetChecks.ep1Vtt = { exists: true, valid, cues, bytes: Buffer.byteLength(text, "utf8") };
  }
}

// ep1-cue-sheet.csv
{
  const relPath = "public/episodes/ep1-cue-sheet.csv";
  const abs = path.join(viewerRoot, relPath);
  if (!fs.existsSync(abs)) {
    addFailure("missing_asset", relPath, 0, "Missing ep1-cue-sheet.csv");
    assetChecks.ep1CueSheetCsv = { exists: false, valid: false };
  } else {
    const lines = fs
      .readFileSync(abs, "utf8")
      .split(/\r?\n/)
      .filter((l) => l.trim().length > 0);
    const dataRows = Math.max(0, lines.length - 1);
    const valid = lines.length >= 21 && /caption_id/i.test(lines[0] || "");
    if (!valid) addFailure("invalid_asset", relPath, 0, `Invalid ep1-cue-sheet.csv (${dataRows} rows)`);
    assetChecks.ep1CueSheetCsv = { exists: true, valid, rows: dataRows, bytes: fs.statSync(abs).size };
  }
}

// OG cards (all 8 route cards): SVGs required; 1200x630 PNGs validated if present (required in --strict)
assetChecks.ogCards = {};
for (const key of ["home", "bench", "research", "explore", "data", "ep1", "guide", "swarm"]) {
  const svgRel = `public/brand/og/og-${key}.svg`;
  const pngRel = `public/brand/og/og-${key}.png`;
  const svgAbs = path.join(viewerRoot, svgRel);
  const pngAbs = path.join(viewerRoot, pngRel);
  const svgOk = fs.existsSync(svgAbs) && /<svg\b/i.test(fs.readFileSync(svgAbs, "utf8"));
  if (!svgOk) addFailure("missing_asset", svgRel, 0, `Missing or invalid OG SVG: ${svgRel}`);
  let pngCheck;
  if (fs.existsSync(pngAbs)) {
    pngCheck = checkPng(pngRel, 1024);
    if (pngCheck.valid && (pngCheck.width !== 1200 || pngCheck.height !== 630)) {
      pngCheck.valid = false;
      addFailure("invalid_asset", pngRel, 0, `Expected 1200x630 OG PNG, got ${pngCheck.width}x${pngCheck.height}`);
    }
  } else {
    pngCheck = { exists: false, valid: !STRICT };
    if (STRICT) addFailure("missing_asset", pngRel, 0, `Missing OG PNG in --strict mode: ${pngRel}`);
    else addWarning("missing_og_png", pngRel, 0, `OG PNG not rasterized yet (SVG present): ${pngRel}`);
  }
  assetChecks.ogCards[key] = { svgOk, png: pngCheck };
}

assetChecks.appleTouchIconBrand = checkPng("public/brand/apple-touch-icon.png", 1024);
assetChecks.appleTouchIconRoot = checkPng("public/apple-touch-icon.png", 1024);
for (const k of ["appleTouchIconBrand", "appleTouchIconRoot"]) {
  const c = assetChecks[k];
  if (c.valid && (c.width !== 180 || c.height !== 180)) {
    c.valid = false;
    addFailure("invalid_asset", k, 0, `Expected 180x180 apple-touch-icon.png, got ${c.width}x${c.height}`);
  }
}

report.checks.requiredAssets = {
  pass:
    assetChecks.cloudFieldPng.valid &&
    assetChecks.ep1Json.valid &&
    assetChecks.ep1FastStartEpack.valid &&
    assetChecks.ep1Vtt.valid &&
    assetChecks.ep1CueSheetCsv.valid &&
    assetChecks.appleTouchIconBrand.valid &&
    assetChecks.appleTouchIconRoot.valid &&
    Object.values(assetChecks.ogCards).every((c) => c.svgOk && c.png.valid),
  ...assetChecks,
};

const allPass =
  report.failures.length === 0 &&
  Object.values(report.checks).every((c) => c.pass === true);
report.pass = allPass;

if (JSON_OUT) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(
    "PUBLIC_RELEASE_GATE_REPORT",
    JSON.stringify(
      {
        pass: report.pass,
        scannedFiles: report.scannedFiles,
        failureCount: report.failures.length,
        warningCount: report.warnings.length,
        checks: Object.fromEntries(
          Object.entries(report.checks).map(([k, v]) => [k, { pass: v.pass }]),
        ),
        assets: {
          cloudFieldPng: `${assetChecks.cloudFieldPng.width}x${assetChecks.cloudFieldPng.height} (${assetChecks.cloudFieldPng.bytes} B)`,
          ep1Json: `${assetChecks.ep1Json.chapters} chapters (${assetChecks.ep1Json.bytes} B)`,
          ep1FastStartEpack: `${assetChecks.ep1FastStartEpack.frameCount} frames (${assetChecks.ep1FastStartEpack.bytes} B, shaMatch=${assetChecks.ep1FastStartEpack.indexShaMatch})`,
          ep1Vtt: `${assetChecks.ep1Vtt.cues} cues (${assetChecks.ep1Vtt.bytes} B)`,
          ep1CueSheetCsv: `${assetChecks.ep1CueSheetCsv.rows} rows (${assetChecks.ep1CueSheetCsv.bytes} B)`,
          ogCards: Object.fromEntries(
            Object.entries(assetChecks.ogCards).map(([k, v]) => [
              k,
              `${v.svgOk ? "svg:ok" : "svg:FAIL"}, png:${v.png.exists ? `${v.png.width}x${v.png.height}` : "missing(svg-only)"}`,
            ]),
          ),
        },
        failures: report.failures.slice(0, 25),
        warningsSample: report.warnings.slice(0, 15),
      },
      null,
      2,
    ),
  );
}

process.exit(allPass ? 0 : 1);
