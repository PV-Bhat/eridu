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
  homeBootJsGzipKB: 700,
  mainThreadJsGzipKB: 1400,
  workerJsGzipKB: 220,
  totalJsGzipKB: 1600,
  totalJsBrotliKB: 1450,
  totalCssGzipKB: 150,
  maxAllowedEpackBytes: 3_500_000,
} as const;

const FORBIDDEN_HOME_BOOT_GROUPS = new Set<ChunkGroup>(["research-screen", "studio-screen"]);

function normalizeAssetRef(ref: string): string {
  return ref
    .trim()
    .replace(/[?#].*$/, "")
    .replace(/^https?:\/\/[^/]+/i, "")
    .replace(/^(?:\.\/|\/)+/, "")
    .replace(/\\/g, "/");
}

type ChunkGroup =
  | "css"
  | "entry-shell"
  | "vendor-three"
  | "vendor-ui"
  | "vendor-charts"
  | "shared-engine"
  | "scene"
  | "research-screen"
  | "studio-screen"
  | "ink-overlay"
  | "blueprint-compiler"
  | "findings-modal"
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
  if (/^research-screen-[A-Za-z0-9_-]+\.js$/i.test(base)) return "research-screen";
  if (/^studio-screen-[A-Za-z0-9_-]+\.js$/i.test(base)) return "studio-screen";
  if (/^ink-overlay-[A-Za-z0-9_-]+\.js$/i.test(base)) return "ink-overlay";
  if (/^blueprint-compiler-[A-Za-z0-9_-]+\.js$/i.test(base)) return "blueprint-compiler";
  if (/^findings-modal-[A-Za-z0-9_-]+\.js$/i.test(base)) return "findings-modal";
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

  const moduleScripts: string[] = [];
  for (const tagMatch of html.matchAll(/<script\b[^>]*>/gi)) {
    const tag = tagMatch[0];
    if (!/\btype=["']module["']/i.test(tag)) continue;
    const srcMatch = /\bsrc=["']([^"']+)["']/i.exec(tag);
    if (srcMatch?.[1]) moduleScripts.push(srcMatch[1]);
  }
  const modulePreloads: string[] = [];
  for (const tagMatch of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = tagMatch[0];
    if (!/\brel=["']modulepreload["']/i.test(tag)) continue;
    const hrefMatch = /\bhref=["']([^"']+)["']/i.exec(tag);
    if (hrefMatch?.[1]) modulePreloads.push(hrefMatch[1]);
  }
  const homeBootFiles = [
    ...new Set([...moduleScripts, ...modulePreloads].map(normalizeAssetRef).filter((f) => /\.js$/i.test(f))),
  ];
  const homeBootFileSet = new Set(homeBootFiles);
  const homeBootForbiddenChunks = homeBootFiles.filter((file) => FORBIDDEN_HOME_BOOT_GROUPS.has(classifyChunk(file)));
  for (const f of homeBootForbiddenChunks) {
    failures.push(`home_boot_forbidden_chunk:${f}`);
  }

  let homeBootJsGzip = 0;
  let mainThreadJsGzip = 0;
  let workerJsGzip = 0;
  let totalJsGzip = 0;
  let totalJsBrotli = 0;
  let totalCssGzip = 0;

  for (const c of chunks) {
    const group = classifyChunk(c.file);
    groups.add(group);
    const rawKB = c.rawBytes / 1024;
    const gzipKB = c.gzipBytes / 1024;
    const brotliKB = c.brotliBytes / 1024;
    const limitKB = budgetForGroup(group);
    if (gzipKB > limitKB) failures.push(`chunk_gzip:${c.file}`);
    if (group !== "css" && rawKB > BUDGETS.maxSingleJsRawKB) failures.push(`chunk_raw:${c.file}`);
    if (group === "css") {
      totalCssGzip += gzipKB;
    } else {
      totalJsGzip += gzipKB;
      totalJsBrotli += brotliKB;
      if (group === "worker") workerJsGzip += gzipKB;
      else mainThreadJsGzip += gzipKB;
      if (homeBootFileSet.has(normalizeAssetRef(c.file))) homeBootJsGzip += gzipKB;
    }
  }

  if (homeBootJsGzip > BUDGETS.homeBootJsGzipKB) failures.push("home_boot_js_gzip");
  if (mainThreadJsGzip > BUDGETS.mainThreadJsGzipKB) failures.push("main_thread_js_gzip");
  if (workerJsGzip > BUDGETS.workerJsGzipKB) failures.push("worker_js_gzip");
  if (totalJsGzip > BUDGETS.totalJsGzipKB) failures.push("total_js_gzip");
  if (totalJsBrotli > BUDGETS.totalJsBrotliKB) failures.push("total_js_brotli");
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

  return {
    pass: failures.length === 0,
    failures,
    homeBootFiles,
    homeBootJsGzipKB: Number(homeBootJsGzip.toFixed(2)),
    mainThreadJsGzipKB: Number(mainThreadJsGzip.toFixed(2)),
    workerJsGzipKB: Number(workerJsGzip.toFixed(2)),
    totalJsGzipKB: Number(totalJsGzip.toFixed(2)),
    totalJsBrotliKB: Number(totalJsBrotli.toFixed(2)),
  };
}

const VALID_COMPILED_HTML = [
  "<!doctype html><html><head>",
  '<meta property="og:url" content="https://openeridu.org/" />',
  '<meta property="og:image" content="https://openeridu.org/brand/og/og-home.png" />',
  '<meta name="twitter:image" content="https://openeridu.org/brand/og/og-home.png" />',
  '<style id="arrival-critical">#arrival{position:fixed}</style>',
  '<script type="module" crossorigin src="/assets/index-CdYC9T9s.js"></script>',
  '<link rel="modulepreload" crossorigin href="/assets/rolldown-runtime-DK3Fl9T5.js">',
  '<link rel="modulepreload" crossorigin href="/assets/vendor-ui-DwSTn8NS.js">',
  '<link rel="modulepreload" crossorigin href="/assets/vendor-three-Cw4XGokC.js">',
  '<link rel="modulepreload" crossorigin href="/assets/shared-engine-D3mx1fHN.js">',
  '<link rel="modulepreload" crossorigin href="/assets/scene-ClVFSn08.js">',
  '</head><body><div id="arrival"></div></body></html>',
].join("");

const HEALTHY_CHUNKS: readonly ChunkSample[] = [
  { file: "assets/index-CdYC9T9s.js", rawBytes: 42_000, gzipBytes: 2_300, brotliBytes: 2_000 },
  { file: "assets/rolldown-runtime-DK3Fl9T5.js", rawBytes: 158, gzipBytes: 154, brotliBytes: 126 },
  { file: "assets/vendor-ui-DwSTn8NS.js", rawBytes: 22_000, gzipBytes: 7_800, brotliBytes: 7_000 },
  { file: "assets/vendor-three-Cw4XGokC.js", rawBytes: 658_287, gzipBytes: 162_500, brotliBytes: 145_400 },
  { file: "assets/shared-engine-D3mx1fHN.js", rawBytes: 554_290, gzipBytes: 177_800, brotliBytes: 162_000 },
  { file: "assets/scene-ClVFSn08.js", rawBytes: 730_886, gzipBytes: 235_000, brotliBytes: 213_300 },
  { file: "assets/prototype-fvUQTJFc.js", rawBytes: 538_071, gzipBytes: 168_800, brotliBytes: 145_700 },
  { file: "assets/app-CS1UkkgA.js", rawBytes: 517_052, gzipBytes: 156_500, brotliBytes: 142_500 },
  { file: "assets/research-screen-dnIx3us4.js", rawBytes: 22_000, gzipBytes: 5_950, brotliBytes: 5_200 },
  { file: "assets/studio-screen-oLnB43HZ.js", rawBytes: 14_000, gzipBytes: 3_680, brotliBytes: 3_200 },
  { file: "assets/ink-overlay-BwtAEgc2.js", rawBytes: 18_000, gzipBytes: 5_820, brotliBytes: 5_100 },
  { file: "assets/blueprint-compiler-BiHMeKDe.js", rawBytes: 90_000, gzipBytes: 28_160, brotliBytes: 25_000 },
  { file: "assets/findings-modal-4o5mhKEn.js", rawBytes: 70_000, gzipBytes: 21_940, brotliBytes: 19_500 },
  { file: "assets/day.worker-BiSrrSLf.js", rawBytes: 372_503, gzipBytes: 95_037, brotliBytes: 87_762 },
  { file: "assets/roads.worker-etfh1_dk.js", rawBytes: 128_857, gzipBytes: 37_853, brotliBytes: 35_171 },
  { file: "assets/courts.worker-Dtwm5cdb.js", rawBytes: 118_807, gzipBytes: 35_302, brotliBytes: 33_024 },
  { file: "assets/prototype-DZw27S06.css", rawBytes: 233_028, gzipBytes: 42_000, brotliBytes: 34_000 },
];

describe("Sprint 7 Production Bundle Budget & Regression Guard", () => {
  it("locks Vite config code-splitting groups, one HTML file per screen, and HTTPS SITE_URL replacement", () => {
    expect(viteConfigRaw).toContain('name: "vendor-three"');
    expect(viteConfigRaw).toContain('name: "vendor-charts"');
    expect(viteConfigRaw).toContain('name: "vendor-ui"');
    expect(viteConfigRaw).toContain('name: "research-screen"');
    expect(viteConfigRaw).toContain('name: "studio-screen"');
    expect(viteConfigRaw).toContain('name: "ink-overlay"');
    expect(viteConfigRaw).toContain('name: "blueprint-compiler"');
    expect(viteConfigRaw).toContain('name: "findings-modal"');
    expect(viteConfigRaw).toContain('name: "engine-types"');
    expect(viteConfigRaw).toContain('name: "soundscape"');
    expect(viteConfigRaw).toContain('name: "episode-runtime"');
    expect(viteConfigRaw).toContain("writeRoutePages(");
    expect(viteConfigRaw).toContain("chunkSizeWarningLimit: 1200");
    expect(viteConfigRaw).toContain("%VITE_SITE_URL%");
    expect(viteConfigRaw).toMatch(/VITE_SITE_URL[^;\n]*https:\/\//);
    expect(BUDGETS.homeBootJsGzipKB).toBe(700);
    expect(BUDGETS.mainThreadJsGzipKB).toBe(1400);
    expect(BUDGETS.workerJsGzipKB).toBe(220);
    expect(BUDGETS.totalJsGzipKB).toBe(1600);
    expect(BUDGETS.totalJsBrotliKB).toBe(1450);
  });

  it("verifies source index.html Arrival critical inline CSS/shell, zero third-party CDNs, and OG metadata", () => {
    expect(indexHtmlRaw).toContain('<style id="arrival-critical">');
    expect(indexHtmlRaw).toContain('<div id="arrival"');
    expect(indexHtmlRaw).toContain('property="og:image"');
    expect(indexHtmlRaw).toContain('name="twitter:image"');
    expect(indexHtmlRaw).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com|cdn\.jsdelivr\.net/i);
    expect(indexHtmlRaw).not.toMatch(/\b(?:OpenERiDU|OpenEridu)\b/);
  });

  it("verifies scripts/audit-bundle-budget.mjs exposes CLI flags, 3-tier budgets, chunk classifications, epack guard, and Markdown table", () => {
    expect(auditScriptRaw).toContain("--dist");
    expect(auditScriptRaw).toContain("--dry-run");
    expect(auditScriptRaw).toContain("--json");
    expect(auditScriptRaw).toContain("--markdown");
    expect(auditScriptRaw).toContain("gzipSync");
    expect(auditScriptRaw).toContain("brotliCompressSync");
    expect(auditScriptRaw).toContain("homeBootJsGzipKB: 700");
    expect(auditScriptRaw).toContain("mainThreadJsGzipKB: 1400");
    expect(auditScriptRaw).toContain("workerJsGzipKB: 220");
    expect(auditScriptRaw).toContain("totalJsGzipKB: 1600");
    expect(auditScriptRaw).toContain("totalJsBrotliKB: 1450");
    for (const group of ["research-screen", "studio-screen", "ink-overlay", "blueprint-compiler", "findings-modal"]) {
      expect(auditScriptRaw).toContain(`return "${group}"`);
    }
    expect(auditScriptRaw).toContain("dist/packs/");
    expect(auditScriptRaw).toContain("formatBudgetMarkdown");
    expect(auditScriptRaw).toContain("| Tier | Chunks | Raw KB | Gzip KB | Brotli KB | Budget | Status |");
    expect(auditScriptRaw).toContain("| Chunk | Group | Raw KB | Gzip KB | Brotli KB | Gzip Budget | Status |");
  });

  it("passes healthy 3-tier dist snapshot including off-thread workers and compact 2.31 MB ep1-faststart.epack", () => {
    const res = evaluateBundleBudget(
      HEALTHY_CHUNKS,
      [{ file: "episodes/ep1-faststart.epack", bytes: 2_305_426 }],
      VALID_COMPILED_HTML,
    );
    expect(res.failures).toEqual([]);
    expect(res.pass).toBe(true);
    expect(res.homeBootJsGzipKB).toBeLessThanOrEqual(BUDGETS.homeBootJsGzipKB);
    expect(res.mainThreadJsGzipKB).toBeLessThanOrEqual(BUDGETS.mainThreadJsGzipKB);
    expect(res.workerJsGzipKB).toBeLessThanOrEqual(BUDGETS.workerJsGzipKB);
    expect(res.totalJsGzipKB).toBeLessThanOrEqual(BUDGETS.totalJsGzipKB);
    expect(res.totalJsBrotliKB).toBeLessThanOrEqual(BUDGETS.totalJsBrotliKB);
    expect(res.homeBootFiles.some((f) => /research-screen|studio-screen/.test(f))).toBe(false);
  });

  it("allows realistic totalJsGzipKB between 1400 and 1600 KB when off-thread workers push total over 1400 KB", () => {
    const chunksWithExtraMain: ChunkSample[] = [
      ...HEALTHY_CHUNKS,
      { file: "assets/motion-8MeRkDKa.js", rawBytes: 420_000, gzipBytes: 240 * 1024, brotliBytes: 220 * 1024 },
      { file: "assets/classic-tiers-CpsL2MiO.js", rawBytes: 380_000, gzipBytes: 170 * 1024, brotliBytes: 155 * 1024 },
    ];
    const res = evaluateBundleBudget(chunksWithExtraMain, [], VALID_COMPILED_HTML);
    expect(res.mainThreadJsGzipKB).toBeGreaterThan(1300);
    expect(res.mainThreadJsGzipKB).toBeLessThanOrEqual(1400);
    expect(res.totalJsGzipKB).toBeGreaterThan(1400);
    expect(res.totalJsGzipKB).toBeLessThanOrEqual(1600);
    expect(res.pass).toBe(true);
    expect(res.failures).toEqual([]);
  });

  it("catches missing Three.js split, giant dist/packs/*.epack leaks, Home boot lazy leaks, and all 3-tier regressions", () => {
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
    expect(bloatedShell.failures).toContain("home_boot_js_gzip");

    // 5. Relative OG image + missing scene preload + leaked Google Fonts CDN
    const badHtml = '<!doctype html><html><head><meta property="og:image" content="/brand/og.jpg" /><link href="https://fonts.googleapis.com/css2?family=Inter" rel="stylesheet"></head><body></body></html>';
    const htmlFail = evaluateBundleBudget(HEALTHY_CHUNKS, [], badHtml);
    expect(htmlFail.pass).toBe(false);
    expect(htmlFail.failures).toContain("missing_arrival_style");
    expect(htmlFail.failures).toContain("missing_scene_preload");
    expect(htmlFail.failures).toContain("invalid_og:og:image");
    expect(htmlFail.failures).toContain("third_party_cdn");

    // 6. Home boot leaking research-screen / studio-screen modulepreload chunks fails cleanly
    const lazyLeakHtml = VALID_COMPILED_HTML.replace(
      "</head>",
      '<link rel="modulepreload" crossorigin href="/assets/research-screen-dnIx3us4.js">' +
        '<link rel="modulepreload" crossorigin href="/assets/studio-screen-oLnB43HZ.js"></head>',
    );
    const lazyLeak = evaluateBundleBudget(HEALTHY_CHUNKS, [], lazyLeakHtml);
    expect(lazyLeak.pass).toBe(false);
    expect(lazyLeak.failures).toContain("home_boot_forbidden_chunk:assets/research-screen-dnIx3us4.js");
    expect(lazyLeak.failures).toContain("home_boot_forbidden_chunk:assets/studio-screen-oLnB43HZ.js");

    // 7. Home boot JS gzip > 700 KB fails cleanly
    const bloatedHomeHtml = VALID_COMPILED_HTML.replace(
      "</head>",
      '<link rel="modulepreload" crossorigin href="/assets/prototype-fvUQTJFc.js"></head>',
    );
    const overHomeBoot = evaluateBundleBudget(HEALTHY_CHUNKS, [], bloatedHomeHtml);
    expect(overHomeBoot.pass).toBe(false);
    expect(overHomeBoot.homeBootJsGzipKB).toBeGreaterThan(700);
    expect(overHomeBoot.failures).toContain("home_boot_js_gzip");

    // 8. Main-thread JS gzip > 1,400 KB Opus v12.3.4 freeze budget fails cleanly
    const overMainThread = evaluateBundleBudget(
      [
        ...HEALTHY_CHUNKS,
        { file: "assets/extra-a-abc123.js", rawBytes: 700_000, gzipBytes: 260 * 1024, brotliBytes: 210 * 1024 },
        { file: "assets/extra-b-abc123.js", rawBytes: 700_000, gzipBytes: 260 * 1024, brotliBytes: 210 * 1024 },
      ],
      [],
      VALID_COMPILED_HTML,
    );
    expect(overMainThread.pass).toBe(false);
    expect(overMainThread.failures).toContain("main_thread_js_gzip");
    expect(overMainThread.failures).toContain("total_js_gzip");

    // 9. Worker JS gzip > 220 KB fails cleanly (off-thread worker regressions are still caught)
    const overWorkers = evaluateBundleBudget(
      [
        ...HEALTHY_CHUNKS,
        { file: "assets/sim.worker-abc123.js", rawBytes: 260_000, gzipBytes: 80 * 1024, brotliBytes: 70 * 1024 },
      ],
      [],
      VALID_COMPILED_HTML,
    );
    expect(overWorkers.pass).toBe(false);
    expect(overWorkers.workerJsGzipKB).toBeGreaterThan(220);
    expect(overWorkers.failures).toContain("worker_js_gzip");

    // 10. Total JS brotli > 1,450 KB fails cleanly
    const overBrotli = evaluateBundleBudget(
      HEALTHY_CHUNKS.map((c) =>
        c.file.includes("shared-engine") ? { ...c, brotliBytes: c.brotliBytes + 520 * 1024 } : c,
      ),
      [],
      VALID_COMPILED_HTML,
    );
    expect(overBrotli.pass).toBe(false);
    expect(overBrotli.failures).toContain("total_js_brotli");
  });
});
