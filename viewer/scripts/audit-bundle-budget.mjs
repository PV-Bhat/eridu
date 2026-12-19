#!/usr/bin/env node
/**
 * Open Eridu / Project ERiDU — Vite Production Bundle Analyzer & Regression Guard (Sprint 7)
 *
 * Audits a built Vite `dist/` directory for:
 *   1. Per-chunk raw, gzip-9, and brotli-9 sizes against explicit regression budgets
 *   2. Three.js & vendor code-splitting verification (`vendor-three`, `vendor-ui`, `shared-engine`, `scene`)
 *   3. Zero giant `.epack` files accidentally copied into `dist/packs/` (or > 3.5 MB anywhere in `dist/`)
 *   4. `dist/index.html` Arrival inline critical CSS/shell, `scene-*.js` modulepreload, absolute HTTPS OG/Twitter tags,
 *      zero unresolved `%VITE_SITE_URL%`, zero third-party CDN requests, zero brand/Dusk regressions
 *   5. Clean JSON and Markdown budget table reports
 *
 * Usage:
 *   node scripts/audit-bundle-budget.mjs [--dist=dist] [--json] [--markdown] [--dry-run] [--out-md=<file>] [--out-json=<file>]
 */

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import zlib from "node:zlib";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerRoot = path.resolve(here, "..");

export const DEFAULT_BUDGETS = Object.freeze({
  entryShellGzipKB: 120,
  vendorThreeGzipKB: 220,
  vendorUiGzipKB: 40,
  sharedEngineGzipKB: 220,
  sceneGzipKB: 260,
  maxSingleJsGzipKB: 320,
  maxSingleJsRawKB: 1200, // mirrors vite.config.ts chunkSizeWarningLimit: 1200
  totalJsGzipKB: 1500,
  totalCssGzipKB: 150,
  maxAllowedEpackBytes: 3_500_000, // permits compact progressive fast-start (~2.31 MB), blocks 12+ MB full packs
});

export function classifyChunk(fileName) {
  const base = path.basename(fileName);
  if (/\.css$/i.test(base)) return "css";
  if (/^index-[A-Za-z0-9_-]+\.js$/i.test(base)) return "entry-shell";
  if (/^vendor-three-[A-Za-z0-9_-]+\.js$/i.test(base)) return "vendor-three";
  if (/^vendor-ui-[A-Za-z0-9_-]+\.js$/i.test(base)) return "vendor-ui";
  if (/^vendor-charts-[A-Za-z0-9_-]+\.js$/i.test(base)) return "vendor-charts";
  if (/^shared-engine-[A-Za-z0-9_-]+\.js$/i.test(base)) return "shared-engine";
  if (/^scene-[A-Za-z0-9_-]+\.js$/i.test(base)) return "scene";
  if (/^app-[A-Za-z0-9_-]+\.js$/i.test(base)) return "app";
  if (/^prototype-[A-Za-z0-9_-]+\.js$/i.test(base)) return "prototype";
  if (/\.worker-[A-Za-z0-9_-]+\.js$/i.test(base)) return "worker";
  return "other-js";
}

function roundKB(bytes) {
  return Number((bytes / 1024).toFixed(2));
}

function budgetForGroup(group, budgets) {
  switch (group) {
    case "entry-shell":
      return budgets.entryShellGzipKB;
    case "vendor-three":
      return budgets.vendorThreeGzipKB;
    case "vendor-ui":
      return budgets.vendorUiGzipKB;
    case "shared-engine":
      return budgets.sharedEngineGzipKB;
    case "scene":
      return budgets.sceneGzipKB;
    case "css":
      return budgets.totalCssGzipKB;
    default:
      return budgets.maxSingleJsGzipKB;
  }
}

export function auditHtmlDocument(html) {
  const failures = [];
  const hasArrivalStyle = /<style\b[^>]*id=["']arrival-critical["'][^>]*>/i.test(html);
  const hasArrivalShell = /<div\b[^>]*id=["']arrival["'][^>]*>/i.test(html);
  const modulePreloads = [...html.matchAll(/<link\b[^>]*rel=["']modulepreload["'][^>]*href=["']([^"']+)["'][^>]*>/gi)].map(
    (m) => m[1],
  );
  const hasScenePreload = modulePreloads.some((href) => /(?:^|\/)assets\/scene-[^/]+\.js$/i.test(href));

  if (!hasArrivalStyle) failures.push("Missing inline <style id=\"arrival-critical\"> in dist/index.html");
  if (!hasArrivalShell) failures.push("Missing <div id=\"arrival\"> boot shell in dist/index.html");
  if (!hasScenePreload) failures.push("Missing <link rel=\"modulepreload\"> for critical scene-*.js chunk");

  // OG & Twitter absolute HTTPS checks
  const ogTags = {};
  const metaRe = /<meta\b[^>]+(?:property|name)=["'](og:url|og:image|twitter:image)["'][^>]*>/gi;
  let match;
  while ((match = metaRe.exec(html))) {
    const attr = match[1].toLowerCase();
    const contentMatch = /content=["']([^"']+)["']/i.exec(match[0]);
    const val = contentMatch ? contentMatch[1] : "";
    ogTags[attr] = val;
    if (!/^https:\/\//i.test(val)) {
      failures.push(`${attr} must be an absolute https:// URL (got "${val}")`);
    }
    if (val.includes("%VITE_SITE_URL%")) {
      failures.push(`${attr} contains unresolved %VITE_SITE_URL% placeholder`);
    }
  }
  for (const required of ["og:url", "og:image", "twitter:image"]) {
    if (!ogTags[required]) failures.push(`Missing <meta> tag for ${required}`);
  }

  // Zero third-party font/CDN requests
  const thirdPartyAssets = [];
  const extAssetRe = /<(?:link|script)\b[^>]+(?:href|src)=["'](https?:\/\/[^"']+)["'][^>]*>/gi;
  while ((match = extAssetRe.exec(html))) {
    const url = match[1];
    if (!/^https:\/\/openeridu\.(?:com|org)\b/i.test(url)) {
      thirdPartyAssets.push(url);
    }
  }
  if (thirdPartyAssets.length > 0) {
    failures.push(`Third-party external script/link asset(s) in dist/index.html: ${thirdPartyAssets.join(", ")}`);
  }

  // Brand & Dawn override check on built HTML
  if (/\b(?:OpenERiDU|OpenEridu)\b/.test(html)) {
    failures.push("Merged brand typo (OpenERiDU/OpenEridu) present in dist/index.html");
  }
  if (/\b(?:Synthwave\s+Dusk|Cyber(?:-Sumer)?\s+Dusk)\b/i.test(html)) {
    failures.push("User-facing Dusk label present in dist/index.html");
  }

  return {
    pass: failures.length === 0,
    hasArrivalStyle,
    hasArrivalShell,
    hasScenePreload,
    modulePreloads,
    ogTags,
    thirdPartyAssets,
    failures,
  };
}

export function auditBundleSnapshot({ chunks, epacks, indexHtml, budgets = DEFAULT_BUDGETS }) {
  const failures = [];
  const warnings = [];

  const enrichedChunks = chunks
    .map((c) => {
      const group = c.group || classifyChunk(c.file);
      const rawKB = roundKB(c.rawBytes);
      const gzipKB = roundKB(c.gzipBytes);
      const brotliKB = roundKB(c.brotliBytes);
      const limitGzipKB = budgetForGroup(group, budgets);
      const overGzip = gzipKB > limitGzipKB;
      const overRaw = group !== "css" && rawKB > budgets.maxSingleJsRawKB;
      if (overGzip) {
        failures.push(`Chunk ${c.file} (${group}) gzip ${gzipKB} KB exceeds budget ${limitGzipKB} KB`);
      }
      if (overRaw) {
        failures.push(`Chunk ${c.file} (${group}) raw ${rawKB} KB exceeds ${budgets.maxSingleJsRawKB} KB ceiling`);
      }
      return {
        file: c.file,
        group,
        rawBytes: c.rawBytes,
        gzipBytes: c.gzipBytes,
        brotliBytes: c.brotliBytes,
        rawKB,
        gzipKB,
        brotliKB,
        budgetGzipKB: limitGzipKB,
        pass: !overGzip && !overRaw,
      };
    })
    .sort((a, b) => b.gzipBytes - a.gzipBytes);

  const jsChunks = enrichedChunks.filter((c) => c.group !== "css");
  const cssChunks = enrichedChunks.filter((c) => c.group === "css");
  const totalJsRawKB = roundKB(jsChunks.reduce((s, c) => s + c.rawBytes, 0));
  const totalJsGzipKB = roundKB(jsChunks.reduce((s, c) => s + c.gzipBytes, 0));
  const totalJsBrotliKB = roundKB(jsChunks.reduce((s, c) => s + c.brotliBytes, 0));
  const totalCssRawKB = roundKB(cssChunks.reduce((s, c) => s + c.rawBytes, 0));
  const totalCssGzipKB = roundKB(cssChunks.reduce((s, c) => s + c.gzipBytes, 0));
  const totalCssBrotliKB = roundKB(cssChunks.reduce((s, c) => s + c.brotliBytes, 0));

  if (totalJsGzipKB > budgets.totalJsGzipKB) {
    failures.push(`Total JS gzip ${totalJsGzipKB} KB exceeds budget ${budgets.totalJsGzipKB} KB`);
  }
  if (totalCssGzipKB > budgets.totalCssGzipKB) {
    failures.push(`Total CSS gzip ${totalCssGzipKB} KB exceeds budget ${budgets.totalCssGzipKB} KB`);
  }

  // Code-splitting verification
  const groupsPresent = new Set(enrichedChunks.map((c) => c.group));
  const requiredSplitGroups = ["entry-shell", "vendor-three", "vendor-ui", "shared-engine", "scene"];
  const missingSplits = requiredSplitGroups.filter((g) => !groupsPresent.has(g));
  for (const g of missingSplits) {
    failures.push(`Missing required Vite code-split chunk group: ${g}`);
  }
  const codeSplittingPass = missingSplits.length === 0;

  // Giant .epack guard
  const badEpacks = [];
  for (const ep of epacks) {
    const norm = ep.file.replace(/\\/g, "/");
    if (/(?:^|\/)packs\/.+\.epack$/i.test(norm)) {
      badEpacks.push({ ...ep, reason: "Accidental .epack inside dist/packs/" });
      failures.push(`Forbidden .epack in dist/packs/: ${norm} (${roundKB(ep.bytes)} KB)`);
    } else if (ep.bytes > budgets.maxAllowedEpackBytes) {
      badEpacks.push({ ...ep, reason: `Exceeds ${roundKB(budgets.maxAllowedEpackBytes)} KB limit` });
      failures.push(`Oversized .epack in dist/: ${norm} (${roundKB(ep.bytes)} KB > ${roundKB(budgets.maxAllowedEpackBytes)} KB)`);
    }
  }
  const epackGuardPass = badEpacks.length === 0;

  // HTML Arrival preload + OG checks
  const htmlAudit = indexHtml != null ? auditHtmlDocument(indexHtml) : { pass: false, failures: ["Missing dist/index.html"] };
  for (const f of htmlAudit.failures) {
    failures.push(f);
  }

  return {
    pass: failures.length === 0,
    budgets,
    totals: {
      jsChunkCount: jsChunks.length,
      cssChunkCount: cssChunks.length,
      totalJsRawKB,
      totalJsGzipKB,
      totalJsBrotliKB,
      totalCssRawKB,
      totalCssGzipKB,
      totalCssBrotliKB,
    },
    gates: {
      chunkBudgets: enrichedChunks.every((c) => c.pass) && totalJsGzipKB <= budgets.totalJsGzipKB && totalCssGzipKB <= budgets.totalCssGzipKB,
      codeSplitting: codeSplittingPass,
      epackGuard: epackGuardPass,
      htmlPreloadAndOg: htmlAudit.pass,
    },
    missingSplits,
    epacks: {
      found: epacks,
      violations: badEpacks,
    },
    htmlAudit,
    chunks: enrichedChunks,
    failures,
    warnings,
  };
}

function walkFiles(dir) {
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
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile()) out.push(full);
    }
  }
  return out.sort();
}

export function auditDistDirectory(distDir, budgets = DEFAULT_BUDGETS) {
  const absDist = path.resolve(distDir);
  if (!fs.existsSync(absDist)) {
    throw new Error(`Dist directory not found: ${absDist}`);
  }
  const allFiles = walkFiles(absDist);
  const chunks = [];
  const epacks = [];

  for (const abs of allFiles) {
    const rel = path.relative(absDist, abs).replace(/\\/g, "/");
    if (/^assets\/.+\.(?:js|css)$/i.test(rel)) {
      const buf = fs.readFileSync(abs);
      const gz = zlib.gzipSync(buf, { level: 9 });
      const br = zlib.brotliCompressSync(buf, {
        params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 },
      });
      chunks.push({
        file: rel,
        group: classifyChunk(rel),
        rawBytes: buf.length,
        gzipBytes: gz.length,
        brotliBytes: br.length,
      });
    } else if (/\.epack$/i.test(rel)) {
      epacks.push({
        file: rel,
        bytes: fs.statSync(abs).size,
      });
    }
  }

  const indexPath = path.join(absDist, "index.html");
  const indexHtml = fs.existsSync(indexPath) ? fs.readFileSync(indexPath, "utf8") : null;
  const result = auditBundleSnapshot({ chunks, epacks, indexHtml, budgets });
  return {
    distDir: absDist,
    auditedAt: new Date().toISOString(),
    ...result,
  };
}

export function formatBudgetMarkdown(report) {
  const lines = [];
  lines.push("# Open Eridu Production Bundle Budget Audit");
  lines.push("");
  lines.push(`- **Status:** ${report.pass ? "PASS" : "FAIL"}`);
  lines.push(`- **JS Chunks:** ${report.totals.jsChunkCount} (${report.totals.totalJsRawKB} KB raw / ${report.totals.totalJsGzipKB} KB gzip / ${report.totals.totalJsBrotliKB} KB brotli; budget <= ${report.budgets.totalJsGzipKB} KB gzip)`);
  lines.push(`- **CSS Chunks:** ${report.totals.cssChunkCount} (${report.totals.totalCssRawKB} KB raw / ${report.totals.totalCssGzipKB} KB gzip / ${report.totals.totalCssBrotliKB} KB brotli; budget <= ${report.budgets.totalCssGzipKB} KB gzip)`);
  lines.push(`- **Gates:** Chunk Budgets=${report.gates.chunkBudgets ? "PASS" : "FAIL"} | Code Splitting=${report.gates.codeSplitting ? "PASS" : "FAIL"} | Epack Guard=${report.gates.epackGuard ? "PASS" : "FAIL"} | HTML Preload & OG=${report.gates.htmlPreloadAndOg ? "PASS" : "FAIL"}`);
  lines.push("");
  lines.push("| Chunk | Group | Raw KB | Gzip KB | Brotli KB | Gzip Budget | Status |");
  lines.push("|---|---|---:|---:|---:|---:|---|");
  for (const c of report.chunks.slice(0, 20)) {
    lines.push(
      `| \`${c.file}\` | ${c.group} | ${c.rawKB.toFixed(1)} | ${c.gzipKB.toFixed(1)} | ${c.brotliKB.toFixed(1)} | <= ${c.budgetGzipKB} KB | ${c.pass ? "PASS" : "FAIL"} |`,
    );
  }
  if (report.failures.length > 0) {
    lines.push("");
    lines.push("## Failures");
    for (const f of report.failures) {
      lines.push(`- ${f}`);
    }
  }
  return lines.join("\n") + "\n";
}

export function parseCliArgs(argv) {
  const getArg = (flag, fallback = null) => {
    const idx = argv.indexOf(flag);
    if (idx >= 0 && argv[idx + 1] && !argv[idx + 1].startsWith("--")) return argv[idx + 1];
    const eq = argv.find((a) => a.startsWith(`${flag}=`));
    return eq ? eq.slice(flag.length + 1) : fallback;
  };
  return {
    dist: getArg("--dist", "dist"),
    json: argv.includes("--json"),
    markdown: argv.includes("--markdown"),
    dryRun: argv.includes("--dry-run"),
    outMd: getArg("--out-md"),
    outJson: getArg("--out-json"),
  };
}

function buildDryRunFixtureReport() {
  const sampleHtml = [
    "<!doctype html><html><head>",
    '<meta property="og:url" content="https://openeridu.org/" />',
    '<meta property="og:image" content="https://openeridu.org/brand/og/og-home.png" />',
    '<meta name="twitter:image" content="https://openeridu.org/brand/og/og-home.png" />',
    '<style id="arrival-critical">#arrival{position:fixed}</style>',
    '<link rel="modulepreload" crossorigin href="/assets/scene-dryrun01.js">',
    '</head><body><div id="arrival"></div></body></html>',
  ].join("");

  const sampleChunks = [
    { file: "assets/index-dryrun01.js", rawBytes: 42_000, gzipBytes: 14_500, brotliBytes: 12_100 },
    { file: "assets/vendor-ui-dryrun01.js", rawBytes: 22_000, gzipBytes: 8_800, brotliBytes: 7_400 },
    { file: "assets/vendor-three-dryrun01.js", rawBytes: 633_000, gzipBytes: 162_000, brotliBytes: 132_000 },
    { file: "assets/shared-engine-dryrun01.js", rawBytes: 522_000, gzipBytes: 148_000, brotliBytes: 121_000 },
    { file: "assets/scene-dryrun01.js", rawBytes: 713_000, gzipBytes: 196_000, brotliBytes: 161_000 },
    { file: "assets/index-dryrun01.css", rawBytes: 24_000, gzipBytes: 6_200, brotliBytes: 5_100 },
  ];

  return {
    dryRun: true,
    distDir: "(dry-run-fixture)",
    auditedAt: new Date().toISOString(),
    ...auditBundleSnapshot({
      chunks: sampleChunks,
      epacks: [{ file: "episodes/ep1-faststart.epack", bytes: 2_305_426 }],
      indexHtml: sampleHtml,
    }),
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  const opts = parseCliArgs(process.argv.slice(2));
  const report = opts.dryRun
    ? buildDryRunFixtureReport()
    : auditDistDirectory(path.isAbsolute(opts.dist) ? opts.dist : path.resolve(viewerRoot, opts.dist));

  const md = formatBudgetMarkdown(report);
  if (opts.outMd) {
    const absMd = path.resolve(opts.outMd);
    fs.mkdirSync(path.dirname(absMd), { recursive: true });
    fs.writeFileSync(absMd, md, "utf8");
  }
  if (opts.outJson) {
    const absJson = path.resolve(opts.outJson);
    fs.mkdirSync(path.dirname(absJson), { recursive: true });
    fs.writeFileSync(absJson, JSON.stringify(report, null, 2) + "\n", "utf8");
  }

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else if (opts.markdown) {
    console.log(md);
  } else {
    console.log(
      "BUNDLE_BUDGET_AUDIT",
      JSON.stringify(
        {
          pass: report.pass,
          dryRun: Boolean(report.dryRun),
          distDir: report.distDir,
          totals: report.totals,
          gates: report.gates,
          topChunks: report.chunks.slice(0, 8).map((c) => ({
            file: c.file,
            group: c.group,
            rawKB: c.rawKB,
            gzipKB: c.gzipKB,
            brotliKB: c.brotliKB,
            budgetGzipKB: c.budgetGzipKB,
            pass: c.pass,
          })),
          epacks: report.epacks,
          failures: report.failures,
        },
        null,
        2,
      ),
    );
  }
  process.exit(report.pass ? 0 : 1);
}
