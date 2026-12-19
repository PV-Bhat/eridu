import { describe, expect, it } from "vitest";
import viteConfigRaw from "../../../vite.config.ts?raw";
import indexHtmlRaw from "../../../index.html?raw";
import auditScriptRaw from "../../../scripts/audit-bundle-budget.mjs?raw";

interface ChunkSample {
  file: string;
  rawBytes: number;
  gzipBytes: number;
  brotliBytes: number;
}

interface EpackSample {
  file: string;
  bytes: number;
}

const BUDGETS = {
  entryShellGzipKB: 120,
  vendorThreeGzipKB: 220,
  vendorUiGzipKB: 40,
  sharedEngineGzipKB: 220,
  sceneGzipKB: 260,
  maxSingleJsGzipKB: 320,
  maxSingleJsRawKB: 1200,
  totalJsGzipKB: 1500,
  totalCssGzipKB: 150,
  maxAllowedEpackBytes: 3_500_000,
} as const;

type ChunkGroup =
  | "css"
  | "entry-shell"
  | "vendor-three"
  | "vendor-ui"
  | "vendor-charts"
  | "shared-engine"
  | "scene"
  | "app"
  | "prototype"
  | "worker"
  | "other-js";

function classifyChunk(filePath: string): ChunkGroup {
  const base = filePath.split("/").pop() ?? filePath;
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

function budgetForGroup(group: ChunkGroup): number {
  switch (group) {
    case "entry-shell":
      return BUDGETS.entryShellGzipKB;
    case "vendor-three":
      return BUDGETS.vendorThreeGzipKB;
    case "vendor-ui":
      return BUDGETS.vendorUiGzipKB;
    case "shared-engine":
      return BUDGETS.sharedEngineGzipKB;
    case "scene":
      return BUDGETS.sceneGzipKB;
    case "css":
      return BUDGETS.totalCssGzipKB;
    default:
      return BUDGETS.maxSingleJsGzipKB;
  }
}

function evaluateBundleBudget(chunks: readonly ChunkSample[], epacks: readonly EpackSample[], html: string) {
  const failures: string[] = [];
  const groups = new Set<ChunkGroup>();
  let totalJsGzip = 0;
  let totalCssGzip = 0;

  for (const c of chunks) {
    const group = classifyChunk(c.file);
    groups.add(group);
    const rawKB = c.rawBytes / 1024;
    const gzipKB = c.gzipBytes / 1024;
    const limitKB = budgetForGroup(group);
    if (gzipKB > limitKB) failures.push(`chunk_gzip:${c.file}`);
    if (group !== "css" && rawKB > BUDGETS.maxSingleJsRawKB) failures.push(`chunk_raw:${c.file}`);
    if (group === "css") totalCssGzip += gzipKB;
    else totalJsGzip += gzipKB;
  }

  if (totalJsGzip > BUDGETS.totalJsGzipKB) failures.push("total_js_gzip");
  if (totalCssGzip > BUDGETS.totalCssGzipKB) failures.push("total_css_gzip");

  for (const req of ["entry-shell", "vendor-three", "vendor-ui", "shared-engine", "scene"] as const) {
    if (!groups.has(req)) failures.push(`missing_split:${req}`);
  }

  for (const ep of epacks) {
    if (/(?:^|\/)packs\/.+\.epack$/i.test(ep.file)) {
      failures.push(`forbidden_dist_pack:${ep.file}`);
    } else if (ep.bytes > BUDGETS.maxAllowedEpackBytes) {
      failures.push(`oversized_epack:${ep.file}`);
    }
  }

  if (!/<style\b[^>]*id=["']arrival-critical["'][^>]*>/i.test(html)) failures.push("missing_arrival_style");
  if (!/<div\b[^>]*id=["']arrival["'][^>]*>/i.test(html)) failures.push("missing_arrival_shell");
  if (!/<link\b[^>]*rel=["']modulepreload["'][^>]*href=["'][^"']*assets\/scene-[^"']+\.js["'][^>]*>/i.test(html)) {
    failures.push("missing_scene_preload");
  }
  for (const tag of ["og:url", "og:image", "twitter:image"] as const) {
    const re = new RegExp(`<meta\\b[^>]+(?:property|name)=["']${tag}["'][^>]+content=["']([^"']+)["']`, "i");
    const m = re.exec(html);
    if (!m || !/^https:\/\//i.test(m[1]!) || m[1]!.includes("%VITE_SITE_URL%")) {
      failures.push(`invalid_og:${tag}`);
    }
  }
  if (/fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com|cdn\.jsdelivr\.net/i.test(html)) {
    failures.push("third_party_cdn");
  }

  return { pass: failures.length === 0, failures };
}

const VALID_COMPILED_HTML = [
  "<!doctype html><html><head>",
  '<meta property="og:url" content="https://openeridu.org/" />',
  '<meta property="og:image" content="https://openeridu.org/brand/og/og-home.png" />',
  '<meta name="twitter:image" content="https://openeridu.org/brand/og/og-home.png" />',
  '<style id="arrival-critical">#arrival{position:fixed}</style>',
  '<link rel="modulepreload" crossorigin href="/assets/scene-ClVFSn08.js">',
  '</head><body><div id="arrival"></div></body></html>',
].join("");

const HEALTHY_CHUNKS: readonly ChunkSample[] = [
  { file: "assets/index-CdYC9T9s.js", rawBytes: 42_000, gzipBytes: 14_800, brotliBytes: 12_400 },
  { file: "assets/vendor-ui-DwSTn8NS.js", rawBytes: 22_000, gzipBytes: 8_900, brotliBytes: 7_500 },
  { file: "assets/vendor-three-Cw4XGokC.js", rawBytes: 633_287, gzipBytes: 164_000, brotliBytes: 134_000 },
  { file: "assets/shared-engine-D3mx1fHN.js", rawBytes: 522_473, gzipBytes: 151_000, brotliBytes: 124_000 },
  { file: "assets/scene-ClVFSn08.js", rawBytes: 713_117, gzipBytes: 202_000, brotliBytes: 165_000 },
  { file: "assets/prototype-DZw27S06.css", rawBytes: 233_028, gzipBytes: 42_000, brotliBytes: 34_000 },
];

describe("Sprint 7 Production Bundle Budget & Regression Guard", () => {
  it("locks Vite config code-splitting groups, critical scene preload plugin, and HTTPS SITE_URL replacement", () => {
    expect(viteConfigRaw).toContain('name: "vendor-three"');
    expect(viteConfigRaw).toContain('name: "vendor-charts"');
    expect(viteConfigRaw).toContain('name: "vendor-ui"');
    expect(viteConfigRaw).toContain('name: "shared-engine"');
    expect(viteConfigRaw).toContain('name: "eridu-modulepreload"');
    expect(viteConfigRaw).toContain("scene-.+\\.js");
    expect(viteConfigRaw).toContain("chunkSizeWarningLimit: 1200");
    expect(viteConfigRaw).toContain("%VITE_SITE_URL%");
    expect(viteConfigRaw).toMatch(/VITE_SITE_URL[^;\n]*https:\/\//);
  });

  it("verifies source index.html Arrival critical inline CSS/shell, zero third-party CDNs, and OG metadata", () => {
    expect(indexHtmlRaw).toContain('<style id="arrival-critical">');
    expect(indexHtmlRaw).toContain('<div id="arrival"');
    expect(indexHtmlRaw).toContain('property="og:image"');
    expect(indexHtmlRaw).toContain('name="twitter:image"');
    expect(indexHtmlRaw).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com|cdn\.jsdelivr\.net/i);
    expect(indexHtmlRaw).not.toMatch(/\b(?:OpenERiDU|OpenEridu)\b/);
  });

  it("verifies scripts/audit-bundle-budget.mjs exposes CLI flags, gzip/brotli metering, epack guard, and Markdown table", () => {
    expect(auditScriptRaw).toContain("--dist");
    expect(auditScriptRaw).toContain("--dry-run");
    expect(auditScriptRaw).toContain("--json");
    expect(auditScriptRaw).toContain("--markdown");
    expect(auditScriptRaw).toContain("gzipSync");
    expect(auditScriptRaw).toContain("brotliCompressSync");
    expect(auditScriptRaw).toContain("dist/packs/");
    expect(auditScriptRaw).toContain("formatBudgetMarkdown");
    expect(auditScriptRaw).toContain("| Chunk | Group | Raw KB | Gzip KB | Brotli KB | Gzip Budget | Status |");
  });

  it("passes healthy v12.3.4 dist snapshot including compact 2.31 MB ep1-faststart.epack", () => {
    const res = evaluateBundleBudget(
      HEALTHY_CHUNKS,
      [{ file: "episodes/ep1-faststart.epack", bytes: 2_305_426 }],
      VALID_COMPILED_HTML,
    );
    expect(res.failures).toEqual([]);
    expect(res.pass).toBe(true);
  });

  it("catches missing Three.js split, giant dist/packs/*.epack leaks, chunk blowups, and broken OG/preload tags", () => {
    // 1. Missing vendor-three code-split
    const noThree = evaluateBundleBudget(
      HEALTHY_CHUNKS.filter((c) => !c.file.includes("vendor-three")),
      [],
      VALID_COMPILED_HTML,
    );
    expect(noThree.pass).toBe(false);
    expect(noThree.failures).toContain("missing_split:vendor-three");

    // 2. Accidental 12 MB .epack inside dist/packs/
    const leakedPack = evaluateBundleBudget(
      HEALTHY_CHUNKS,
      [{ file: "packs/astra-castle-n20-02.epack", bytes: 12_039_206 }],
      VALID_COMPILED_HTML,
    );
    expect(leakedPack.pass).toBe(false);
    expect(leakedPack.failures).toContain("forbidden_dist_pack:packs/astra-castle-n20-02.epack");

    // 3. Oversized .epack even outside packs/
    const oversizedEpack = evaluateBundleBudget(
      HEALTHY_CHUNKS,
      [{ file: "episodes/full-100d.epack", bytes: 12_039_206 }],
      VALID_COMPILED_HTML,
    );
    expect(oversizedEpack.pass).toBe(false);
    expect(oversizedEpack.failures).toContain("oversized_epack:episodes/full-100d.epack");

    // 4. Oversized entry shell chunk (>120 KB gzip)
    const bloatedShell = evaluateBundleBudget(
      HEALTHY_CHUNKS.map((c) =>
        c.file.includes("index-") && c.file.endsWith(".js") ? { ...c, gzipBytes: 150 * 1024 } : c,
      ),
      [],
      VALID_COMPILED_HTML,
    );
    expect(bloatedShell.pass).toBe(false);
    expect(bloatedShell.failures).toContain("chunk_gzip:assets/index-CdYC9T9s.js");

    // 5. Relative OG image + missing scene preload + leaked Google Fonts CDN
    const badHtml = '<!doctype html><html><head><meta property="og:image" content="/brand/og.jpg" /><link href="https://fonts.googleapis.com/css2?family=Inter" rel="stylesheet"></head><body></body></html>';
    const htmlFail = evaluateBundleBudget(HEALTHY_CHUNKS, [], badHtml);
    expect(htmlFail.pass).toBe(false);
    expect(htmlFail.failures).toContain("missing_arrival_style");
    expect(htmlFail.failures).toContain("missing_scene_preload");
    expect(htmlFail.failures).toContain("invalid_og:og:image");
    expect(htmlFail.failures).toContain("third_party_cdn");
  });
});
