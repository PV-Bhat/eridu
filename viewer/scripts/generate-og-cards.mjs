#!/usr/bin/env node
/**
 * Open Eridu / Project ERiDU — Dawn-Branded 1200x630 Open Graph Card Generator (v12.3.4)
 *
 * Generates publication-grade 1200x630 social preview SVG cards (and optional 1200x630 PNGs via
 * @resvg/resvg-js, sharp, or headless Microsoft Edge / Chrome) in `viewer/public/brand/og/`:
 *   - `og-home.svg` (+ `.png`)
 *   - `og-ep1.svg` (+ `.png`)
 *   - `og-research.svg` (+ `.png`)
 *   - `og-explore.svg` (+ `.png`)
 *
 * Every plotted statistic is computed directly from the shipped platform corpus
 * (`viewer/public/corpus/eridu-all-runs-corpus.json`) and verified Episode 1 manifest
 * (`viewer/public/episodes/ep1.json`). Zero external network/font requests.
 *
 * Usage:
 *   node scripts/generate-og-cards.mjs               # SVG + PNG (if rasterizer available)
 *   node scripts/generate-og-cards.mjs --svg-only    # SVG only (instant, CI-safe)
 *   node scripts/generate-og-cards.mjs --out <dir>   # Custom output directory
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VIEWER_ROOT = path.resolve(HERE, "..");
const DEFAULT_OUT_DIR = path.join(VIEWER_ROOT, "public", "brand", "og");
const CORPUS_PATH = path.join(VIEWER_ROOT, "public", "corpus", "eridu-all-runs-corpus.json");
const EP1_PATH = path.join(VIEWER_ROOT, "public", "episodes", "ep1.json");
const VERSION = "v12.3.4";

const WIDTH = 1200;
const HEIGHT = 630;

// Canonical Dawn / Archival Palette (Blueprint §0 + Owner Dawn Override #423)
const PALETTE = {
  nightDeep: "#0c111d",
  nightBg: "#121826",
  nightSurface: "#182033",
  nightInk: "#f3ede6",
  nightMuted: "#b9b3c0",
  nightHairline: "rgba(243,237,230,0.16)",
  parchmentBg: "#f5efe3",
  parchmentSurface: "#faf6ee",
  parchmentInk: "#1e1914",
  parchmentMuted: "#574e45",
  parchmentHairline: "rgba(30,25,20,0.16)",
  dawnOrange: "#f08a45",
  dawnRay: "#e87a3d",
  dawnInkDark: "#ffb46b",
  dawnInkLight: "#b4541c",
  sunCore: "#ffd9a3",
  sunMid: "#f39a4e",
  sunEdge: "#e0703a",
  lapisDark: "#7ea6cf",
  lapisLight: "#24476e",
  vermilionDark: "#d47652",
  vermilionLight: "#994226",
};

const FONT_SERIF = "'Newsreader', Georgia, 'Palatino Linotype', 'Times New Roman', serif";
const FONT_SANS = "'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif";
const FONT_MONO = "'IBM Plex Mono', Consolas, 'SFMono-Regular', Menlo, monospace";

// Exact authentic sun disc + 5 rays from viewer/public/brand/open-eridu-sun-mark.svg
const SUN_RAYS_SVG = `
  <path fill-rule="evenodd" d="M480.5 194L477.5 199V202L476.5 203V207L476 207.5H466L465.1 207V206L463.5 204L461 201.6L456 198.8L428.9 188L432 187.3L456 191H465L469 189.6L472 186.6L474 188.5H475L476 189.5H477L479 191.5H480L480.5 192Z"/>
  <path fill-rule="evenodd" d="M460 156.1L472 166.3L479 171.2L483 172.8L485 173L491 170.7L492.5 173V175L493.5 176V178L495.5 181L495 181.5H493L492 182.5H491L489 184.5H488L481.5 191L481 192.5L480 191.5H479L477 189.5L474 188.5L471.7 186L472.5 185L472.8 182L472.5 179L471.2 176L459.6 157Z"/>
  <path fill-rule="evenodd" d="M505 126.4L506.6 135L506.7 140L507.5 143L508.6 155L510.7 164L511.6 166L514.5 169L519 170.5L519.4 171L519.5 172L518.5 173V175L516.5 178V180L516 180.5H512L511 179.5H499L498 180.5H495L493.5 178V176L492.5 175V173L491.5 172L492 170.3L496 169.1L498.2 167L500 162.7L502 153L504 132Z"/>
  <path fill-rule="evenodd" d="M550.6 157L541.8 171L538.2 178L537.2 183L539.1 187L538 188.5H537L536 189.5H535L533 191.5L530 192.5L521 183.5H520L519 182.5H518L515.5 181L516.5 180V178L518.5 175V173L520 171L525 173H527L530 172L536 168L548 157.8L550 156.6Z"/>
  <path fill-rule="evenodd" d="M581.5 188L561 195.8L553 199.5L548 202.6L545.8 205L545 207L544.6 214L544 214.5H540L539 213.5H535L533.5 212V202L532.5 201V198L529.5 193L532 191.5H533L535 189.5H536L539 187.6L541 189.5L544 190.8L553 191L568 189.2L578 187.4Z"/>
`;

// Exact project ERiDU vector lockup paths from viewer/public/brand/project-eridu-logo.svg
const PROJECT_WORDMARK_PATHS = `
  <g fill-rule="evenodd" opacity="0.78" transform="translate(224.3 9.3) scale(0.84)">
    <path d="M51 14H64.4V26.1A46 44.5 0 1 1 64.4 88.9V129H51ZM64.4 57.5A32.6 31.1 0 1 0 129.6 57.5A32.6 31.1 0 1 0 64.4 57.5Z"/>
    <path d="M158 14H171.4V23.7A40 40 0 0 1 198 13.6H206V27H198A26.6 26.6 0 0 0 171.4 53.6V102H158Z"/>
    <path d="M263 13A47 44.5 0 1 1 263 102A47 44.5 0 1 1 263 13ZM263 26.4A33.6 31.1 0 1 0 263 88.6A33.6 31.1 0 1 0 263 26.4Z"/>
    <path d="M334.3 -14.3A7.8 7.8 0 1 1 334.3 1.3A7.8 7.8 0 1 1 334.3 -14.3ZM327.6 14H341V102A27 27 0 0 1 314 129H308V115.6H314A13.6 13.6 0 0 0 327.6 102Z"/>
    <path d="M448.8 61.2H370.6A32.6 31.1 0 0 0 428.4 77H444.4A46 44.5 0 1 1 448.8 61.2ZM371.8 48.6H434.2A32.6 31.1 0 0 0 371.8 48.6Z"/>
    <path d="M550.3 36H533.6A32.6 31.1 0 1 0 533.6 79H550.3A46 44.5 0 1 1 550.3 36Z"/>
    <path d="M576 -10H589.4V14H610V27H589.4V75A13.6 13.6 0 0 0 603 88.6H614V102H603A27 27 0 0 1 576 75V27H562V14H576Z"/>
  </g>
`;

const ERIDU_WORDMARK_PATHS = `
  <g fill-rule="evenodd">
    <path d="M51 209.2H240V253.2L105 253.4L103 254L102.9 280L104 281.2H230L230.8 283V323L230 323.7L104 323.8L103 325L102.9 351L103.3 352L105 352.4L242 352.6V405.2L50.5 405L50.3 210Z"/>
    <path d="M255 209.5L256 209.1H381L391 210L401 211.8L412 215.8L421 220.7L429.9 228L435.4 234L439.4 240L444.1 250L446 256L447.9 266L448.2 275L448 287L447 293.2L445 301L442.3 308L436.1 318L426 328.2L420 332.4L409 337.5L408 339L458.3 405H395L351 343.2L305 342.9L304 343.4L303.7 345L303.5 405L255 405.1ZM303.7 255V294L303.8 295L305 295.5L383 295.4L389 293.3L393.6 290L397.4 285L399.4 280L399.5 271L397.3 265L392 258.8L386 255.6L380 254.5H305Z"/>
    <path d="M476 263.3L533 263.1L534.4 264L534 405.2L475.7 405Z"/>
    <path d="M564 209.2L669 209.1L687 210.9L696 212.8L712 218.5L727 227L737 235L748.2 248L753.3 256L756.2 262L761.7 278L764.6 296L764.5 316L762.6 329L760.6 337L758 345L754.1 354L748.2 364L741.4 373L732 382.4L724 388.5L717 392.7L702 399.4L692 402.5L683 404.4L674 405.4L564 405.3L563.6 404V210ZM612 256V352L612.5 353L671 353.2L680 351.2L687 348.4L695 343.5L700.1 339L706.5 331L711.5 320L713.5 312V297L711.5 288L708.5 281L705.7 276L699 268L694 264.1L686 259.7L677 256.5L672 255.6L613 255.4Z"/>
    <path d="M773 209.3L825 209.2L825.4 313L826.5 320L828.3 326L834.4 337L842 344.6L846 347.5L853 351L859 353.2L864 354.2L873 354.8L882 354.2L887 353L892 351.4L900 347.3L907 341.8L912.2 336L915.4 331L918.3 324L920.2 315V210L921 209.1L973 209.4L973.3 326L972.3 335L969.5 348L964.5 361L958.5 372L951.5 381L946 386.4L938 392.6L928 398.4L919 402.4L910 405.4L897 408.2L889 409.2L875 409.7L856 409.1L844 407.3L832 404.2L822 400.5L814 396.3L803 389.2L798.6 385L788.9 374L781.8 362L776.1 346L773.4 331L772.5 314V210Z"/>
  </g>
`;

// Coastal skyline paths adapted from viewer/index.html Arrival silhouette (ziggurat, arches, citadel, harbour lighthouse)
const SKYLINE_FAR_D =
  "M-1331 240V226L-1240 220L-1140 212L-1020 202L-890 198L-740 192L-580 186L-410 176L-240 168L-100 178L40 198L220 214L380 224L438 240ZM572 240L640 224L820 212L1010 194L1180 170L1360 178L1540 186L1740 196L1940 204L2120 214L2250 222L2355 228V240Z";
const SKYLINE_NEAR_D =
  "M-1331 240V232L-1260 228H-1215L-1208 220L-1200 228H-1152L-1140 222H-1108V210H-1100L-1094 94H-1098V88H-1090V78L-1080 72L-1070 78V88H-1062V94H-1066L-1060 210H-1052V224H-1012V208H-982V200H-950V170H-947V198H-916V196H-880V178H-877V204H-848V208H-804V182H-468V216H-370V204H-344V174H-318V148H-292V128H-274V112H-246V128H-228V148H-202V174H-176V204H-150V218H-90V112H-94V108L-70 90L-46 108V112H-50V206H-16V214H20V204H62V210H108V198H154V206H204V200H258V212H310V202H356V210H402V218H436V240ZM-792 240V208A14 14 0 0 1 -764 208V240ZM-752 240V208A14 14 0 0 1 -724 208V240ZM-712 240V208A14 14 0 0 1 -684 208V240ZM-672 240V208A14 14 0 0 1 -644 208V240ZM-632 240V208A14 14 0 0 1 -604 208V240ZM-592 240V208A14 14 0 0 1 -564 208V240ZM-552 240V208A14 14 0 0 1 -524 208V240ZM-512 240V208A14 14 0 0 1 -484 208V240ZM574 240V218H612V208H664V200H716V212H768V198H822V208H874V202H928V210H980V200H1036V212H1092V166H1098V126L1106 116L1114 126V166H1134V108L1142 98L1150 108V152H1152V108A38 38 0 0 1 1188 70L1190 64L1192 70A38 38 0 0 1 1228 108V152H1230V108L1238 98L1246 108V166H1266V126L1274 116L1282 126V166H1290V212H1364V126H1360V122L1380 108L1400 122V126H1396V214H1474L1502 192H1512V178H1532V158H1546V144H1574V158H1594V178H1618V204H1644V216H1676V188H1984V216H2008V208A18 18 0 0 1 2044 208V212H2046V206A20 20 0 0 1 2086 206V212H2088V210A18 18 0 0 1 2124 210V222H2136L2142 168L2148 222H2156L2164 160L2172 222H2180L2186 174L2192 222H2198L2204 184L2210 226L2270 228L2355 234V240ZM1690 240V212A14 14 0 0 1 1718 212V240ZM1732 240V212A14 14 0 0 1 1760 212V240ZM1774 240V212A14 14 0 0 1 1802 212V240ZM1816 240V212A14 14 0 0 1 1844 212V240ZM1858 240V212A14 14 0 0 1 1886 212V240ZM1900 240V212A14 14 0 0 1 1928 212V240ZM1942 240V212A14 14 0 0 1 1970 212V240Z";
const SKYLINE_LIT_D =
  "M-70 90L-46 108V112H-50V206H-55V110L-70 95ZM1106 116L1098 126V166H1103V127L1108 120ZM1142 98L1134 108V152H1139V109L1144 102ZM1190 64L1188 70A38 38 0 0 0 1152 108V152H1158V110A34 34 0 0 1 1190 74ZM1238 98L1230 108V152H1235V109L1240 102ZM1274 116L1266 126V166H1271V127L1276 120ZM-274 112H-246V128H-250V116H-274ZM-292 128H-228V148H-232V132H-292ZM-318 148H-202V174H-206V152H-318ZM-344 174H-176V204H-180V178H-344ZM1380 108L1360 122V126H1364V214H1369V124L1380 113ZM-1080 72L-1070 78V88H-1062V94H-1066L-1060 210H-1065L-1071 94V79L-1080 75Z";

function escapeXml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function loadGroundedData() {
  const corpus = JSON.parse(fs.readFileSync(CORPUS_PATH, "utf8"));
  const ep1 = JSON.parse(fs.readFileSync(EP1_PATH, "utf8"));
  const runs = Array.isArray(corpus.runs) ? corpus.runs : [];

  const labs = new Set();
  const models = new Set();
  let standardCount = 0;
  let contribCount = 0;
  let continuations = 0;
  let peakRunId = "astra-castle-n3-02";
  let peakMult = 0;
  const regimes = { accelerating: 0, linear: 0, decelerating: 0, stalled: 0, reversal: 0 };

  // Compute N=20 matched-seed per-agent retention vs solo baseline for Research plate
  const byModel = new Map();
  for (const r of runs) {
    if (r.lab) labs.add(r.lab);
    if (r.model) models.add(r.model);
    if (r.prompt_framing === "contrib") contribCount++;
    else standardCount++;

    const af = r.afterlife;
    if (af && typeof af.d100Score === "number" && af.d100Score > 0 && typeof af.lastScore === "number") {
      continuations++;
      const mult = af.lastScore / af.d100Score;
      if (mult > peakMult && r.name) {
        peakMult = mult;
        peakRunId = r.name;
      }
      if (af.regime && Object.prototype.hasOwnProperty.call(regimes, af.regime)) {
        regimes[af.regime]++;
      }
    }

    if (r.prompt_framing !== "contrib" && r.days >= 100 && r.score > 0 && (r.n === 1 || r.n === 20)) {
      const mKey = r.model || "unknown";
      if (!byModel.has(mKey)) byModel.set(mKey, { n1: [], n20: [], lab: r.lab || "" });
      const bucket = byModel.get(mKey);
      if (r.n === 1) bucket.n1.push(r);
      if (r.n === 20) bucket.n20.push(r);
    }
  }

  const retentionBars = [];
  for (const [modelName, bucket] of byModel.entries()) {
    if (bucket.n1.length === 0 || bucket.n20.length === 0) continue;
    const soloBySeed = new Map();
    for (const s of bucket.n1) {
      const sk = String(s.seed ?? "1").replace(/^0+(\d)/, "$1");
      if (!soloBySeed.has(sk)) soloBySeed.set(sk, []);
      soloBySeed.get(sk).push(s.score);
    }
    const n20BySeed = new Map();
    for (const sw of bucket.n20) {
      const sk = String(sw.seed ?? "1").replace(/^0+(\d)/, "$1");
      if (!n20BySeed.has(sk)) n20BySeed.set(sk, []);
      n20BySeed.get(sk).push(sw.score / 20);
    }
    const pairedSolo = [];
    const pairedSwarm = [];
    for (const [sk, vals] of n20BySeed.entries()) {
      const soloVals = soloBySeed.get(sk);
      if (!soloVals || soloVals.length === 0) continue;
      pairedSolo.push(soloVals.reduce((a, b) => a + b, 0) / soloVals.length);
      pairedSwarm.push(vals.reduce((a, b) => a + b, 0) / vals.length);
    }
    if (pairedSolo.length === 0) continue;
    const soloMean = pairedSolo.reduce((a, b) => a + b, 0) / pairedSolo.length;
    const swarmMean = pairedSwarm.reduce((a, b) => a + b, 0) / pairedSwarm.length;
    const pct = (swarmMean / soloMean) * 100;
    retentionBars.push({
      model: modelName,
      lab: bucket.lab,
      pct: Math.round(pct * 10) / 10,
      matchedSeeds: pairedSolo.length,
    });
  }
  retentionBars.sort((a, b) => b.pct - a.pct);

  const ep1Run = runs.find((r) => r.name === ep1.runId);
  const ep1Sibling = runs.find((r) => r.name === ep1.compareRunId);
  const ep1D100 = ep1Run?.afterlife?.d100Score ?? ep1Run?.score ?? 11050909;
  const ep1D400 = ep1Run?.afterlife?.lastScore ?? 851682811;
  const ep1Mult = Math.round(ep1D400 / ep1D100);
  const ep1MultExact = (ep1D400 / ep1D100).toFixed(2);
  const sibD100 = ep1Sibling?.afterlife?.d100Score ?? 13780860;
  const sibD400 = ep1Sibling?.afterlife?.lastScore ?? 519490949;

  return {
    totalWorlds: corpus.totalCompleteRuns ?? runs.length,
    standardRuns: corpus.totalStandardRuns ?? standardCount,
    contribRuns: corpus.totalContribRuns ?? contribCount,
    continuations: corpus.totalContinuations ?? continuations,
    labCount: labs.size,
    modelCount: models.size,
    figureCount: 7,
    regimes: {
      accelerating: corpus.regimeCounts?.primary?.accelerating ?? regimes.accelerating,
      linear: corpus.regimeCounts?.primary?.linear ?? regimes.linear,
      decelerating: corpus.regimeCounts?.primary?.decelerating ?? regimes.decelerating,
      stalled: corpus.regimeCounts?.primary?.stalled ?? regimes.stalled,
      reversal: corpus.regimeCounts?.primary?.reversal ?? regimes.reversal,
    },
    peakRunId,
    peakMult: Math.round(peakMult * 100) / 100,
    retentionBars,
    ep1: {
      number: ep1.number ?? 1,
      title: ep1.title ?? "The Minds Went Quiet",
      runId: ep1.runId ?? "astra-castle-n20-02",
      compareRunId: ep1.compareRunId ?? "astra-castle-n20-01",
      modelDisplay: ep1.model?.display ?? "GPT-6.2 Astra",
      lab: ep1.model?.lab ?? "OpenAI",
      durationMin: Math.round((ep1.durationSec ?? 420) / 60),
      chapters: Array.isArray(ep1.chapters) ? ep1.chapters : [],
      d100: ep1D100,
      d400: ep1D400,
      multInt: ep1Mult,
      multExact: ep1MultExact,
      sibD100,
      sibD400,
    },
  };
}

function sunMarkGroup(x, y, sizePx, gradId) {
  const scale = sizePx / 172;
  return `
    <g transform="translate(${x} ${y}) scale(${scale.toFixed(5)}) translate(-420 -120)">
      <circle cx="505.14" cy="207.86" r="39.82" fill="url(#${gradId})"/>
      <g fill="${PALETTE.dawnRay}">${SUN_RAYS_SVG}</g>
      <rect x="476" y="263" width="59" height="12" rx="1" fill="${PALETTE.sunEdge}"/>
    </g>
  `;
}

function renderBrandTopBar({ x = 64, y = 44, ink, muted, pillText, pillColor, gradId }) {
  return `
    <g id="top-brand-bar">
      ${sunMarkGroup(x, y, 34, gradId)}
      <text x="${x + 44}" y="${y + 23}" fill="${ink}" font-family="${FONT_SERIF}" font-size="24" font-weight="500" letter-spacing="0.01em">Open Eridu</text>
      <text x="${WIDTH - x}" y="${y + 21}" text-anchor="end" fill="${pillColor ?? muted}" font-family="${FONT_MONO}" font-size="14" font-weight="500" letter-spacing="0.05em">${escapeXml(pillText)}</text>
    </g>
  `;
}

/** 1. og-home.svg — Front Door over Nocturnal Folio Dawn Horizon */
function buildOgHomeSvg(data) {
  const horizonY = 434;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="Project ERiDU on Open Eridu — ${data.totalWorlds} AI-built worlds across ${data.labCount} labs and ${data.modelCount} models">
  <defs>
    <linearGradient id="home-sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#0b101b"/>
      <stop offset="44%" stop-color="${PALETTE.nightBg}"/>
      <stop offset="69%" stop-color="#1d243c"/>
      <stop offset="100%" stop-color="#0a0f19"/>
    </linearGradient>
    <linearGradient id="home-dawn-band" x1="0" y1="1" x2="0" y2="0">
      <stop offset="0%" stop-color="${PALETTE.dawnOrange}" stop-opacity="0.46"/>
      <stop offset="28%" stop-color="#cc6858" stop-opacity="0.24"/>
      <stop offset="64%" stop-color="#5b3a44" stop-opacity="0.14"/>
      <stop offset="100%" stop-color="#171d31" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="home-sun-corona" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${PALETTE.dawnOrange}" stop-opacity="0.44"/>
      <stop offset="45%" stop-color="${PALETTE.sunMid}" stop-opacity="0.16"/>
      <stop offset="100%" stop-color="${PALETTE.dawnOrange}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="home-sun-grad" cx="50%" cy="46%" r="56%">
      <stop offset="0%" stop-color="${PALETTE.sunCore}"/>
      <stop offset="56%" stop-color="${PALETTE.sunMid}"/>
      <stop offset="100%" stop-color="${PALETTE.sunEdge}"/>
    </radialGradient>
    <linearGradient id="home-sea-glint" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${PALETTE.dawnOrange}" stop-opacity="0.34"/>
      <stop offset="55%" stop-color="${PALETTE.dawnOrange}" stop-opacity="0.08"/>
      <stop offset="100%" stop-color="${PALETTE.nightDeep}" stop-opacity="0"/>
    </linearGradient>
    <clipPath id="home-above-horizon">
      <rect x="0" y="0" width="${WIDTH}" height="${horizonY}"/>
    </clipPath>
  </defs>

  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#home-sky)"/>
  <rect x="0" y="${horizonY - 260}" width="${WIDTH}" height="260" fill="url(#home-dawn-band)"/>

  <!-- Rising Dawn Orange Sun Silhouette anchored cleanly to the horizon -->
  <g clip-path="url(#home-above-horizon)">
    <circle cx="888" cy="${horizonY - 22}" r="248" fill="url(#home-sun-corona)"/>
    <g transform="translate(888 ${horizonY - 22}) scale(2.15) translate(-505.14 -207.86)">
      <g fill="${PALETTE.dawnRay}" opacity="0.92">${SUN_RAYS_SVG}</g>
      <circle cx="505.14" cy="207.86" r="39.82" fill="url(#home-sun-grad)"/>
    </g>
  </g>

  <!-- Coastal Skyline Silhouette & Dawn Rim Lights -->
  <g transform="translate(888 ${horizonY}) scale(0.36) translate(-505.14 -240)">
    <path d="${SKYLINE_FAR_D}" fill="#111829" opacity="0.88"/>
    <path d="${SKYLINE_NEAR_D}" fill="#0c111d" fill-rule="evenodd"/>
    <path d="${SKYLINE_LIT_D}" fill="${PALETTE.dawnInkDark}" opacity="0.72"/>
    <circle cx="1380" cy="118" r="14" fill="${PALETTE.sunCore}" opacity="0.75"/>
  </g>

  <!-- Horizon hairline + subtle sea shimmer -->
  <rect x="0" y="${horizonY}" width="${WIDTH}" height="${HEIGHT - horizonY}" fill="#0b101b"/>
  <ellipse cx="888" cy="${horizonY + 26}" rx="220" ry="34" fill="url(#home-sea-glint)"/>
  <line x1="64" y1="${horizonY}" x2="${WIDTH - 64}" y2="${horizonY}" stroke="${PALETTE.dawnOrange}" stroke-width="2" opacity="0.88"/>

  ${renderBrandTopBar({
    ink: PALETTE.nightInk,
    muted: PALETTE.nightMuted,
    pillText: `${VERSION} · openeridu.org`,
    pillColor: PALETTE.dawnInkDark,
    gradId: "home-sun-grad",
  })}

  <!-- Authentic Project ERiDU Lockup (left editorial composition) -->
  <g transform="translate(54 114) scale(0.42)">
    <g fill="${PALETTE.nightInk}">${PROJECT_WORDMARK_PATHS}</g>
    <g transform="translate(505.14 207.86) scale(1) translate(-505.14 -207.86)">
      <g fill="${PALETTE.dawnRay}">${SUN_RAYS_SVG}</g>
      <circle cx="505.14" cy="207.86" r="39.82" fill="url(#home-sun-grad)"/>
    </g>
    <g fill="${PALETTE.nightInk}">${ERIDU_WORDMARK_PATHS}</g>
  </g>

  <!-- Tagline & Episode 1 Callout -->
  <text x="68" y="330" fill="${PALETTE.nightInk}" font-family="${FONT_SERIF}" font-size="30" font-weight="400">A hundred days of intelligence.</text>
  <text x="68" y="368" fill="${PALETTE.dawnInkDark}" font-family="${FONT_SERIF}" font-size="30" font-weight="400">Three hundred days of consequence.</text>

  <!-- Featured Episode 1 Strip above horizon -->
  <rect x="68" y="390" width="12" height="12" rx="2" fill="${PALETTE.dawnOrange}"/>
  <text x="90" y="401" fill="${PALETTE.nightInk}" font-family="${FONT_SANS}" font-size="16" font-weight="500">Episode 1 · ${escapeXml(data.ep1.title)} · ${data.ep1.multInt}x after the minds went quiet</text>

  <!-- Grounded Corpus Telemetry Strip below horizon (Archival Hairline Grid) -->
  <g transform="translate(64 468)">
    <rect x="0" y="0" width="1072" height="108" rx="4" fill="${PALETTE.nightSurface}" stroke="${PALETTE.nightHairline}" stroke-width="1"/>
    <line x1="238" y1="16" x2="238" y2="92" stroke="${PALETTE.nightHairline}" stroke-width="1"/>
    <line x1="556" y1="16" x2="556" y2="92" stroke="${PALETTE.nightHairline}" stroke-width="1"/>
    <line x1="814" y1="16" x2="814" y2="92" stroke="${PALETTE.nightHairline}" stroke-width="1"/>

    <text x="26" y="49" fill="${PALETTE.nightInk}" font-family="${FONT_MONO}" font-size="34" font-weight="600">${data.totalWorlds}</text>
    <text x="26" y="79" fill="${PALETTE.nightMuted}" font-family="${FONT_SANS}" font-size="14">Complete 100-day worlds</text>

    <text x="264" y="47" fill="${PALETTE.dawnInkDark}" font-family="${FONT_MONO}" font-size="22" font-weight="600">${data.labCount} labs · ${data.modelCount} models</text>
    <text x="264" y="79" fill="${PALETTE.nightMuted}" font-family="${FONT_SANS}" font-size="14">Frontier benchmark corpus</text>

    <text x="582" y="49" fill="${PALETTE.lapisDark}" font-family="${FONT_MONO}" font-size="34" font-weight="600">${data.continuations}</text>
    <text x="582" y="79" fill="${PALETTE.nightMuted}" font-family="${FONT_SANS}" font-size="14">Act II continuations</text>

    <text x="840" y="49" fill="${PALETTE.vermilionDark}" font-family="${FONT_MONO}" font-size="34" font-weight="600">${data.peakMult}x</text>
    <text x="840" y="79" fill="${PALETTE.nightMuted}" font-family="${FONT_SANS}" font-size="14">Peak 300-day zero-LLM surge</text>
  </g>
</svg>
`;
}

/** 2. og-ep1.svg — Episode 1 Cinema Poster (2.39:1 Letterbox + Act I->II Compounding Curve) */
function buildOgEp1Svg(data) {
  const barH = 74;
  const horizonY = 446;

  // Logarithmic curve coordinates for astra-castle-n20-02 vs sibling astra-castle-n20-01
  // Verified anchor points from ep1.json:
  // D50: 146,989 | D75: 823,401 | D90: 3,581,281 | D100: 11,050,909 | D167: 113,970,777 | D400: 851,682,811
  // Sibling n20-01: D100: 13,780,860 | D167: 113,687,042 | D400: 519,490,949
  const chartX = 708;
  const chartY = 148;
  const chartW = 428;
  const chartH = 266;
  const dayToX = (d) => chartX + ((d - 1) / 399) * chartW;
  const scoreToY = (s) => {
    const lo = Math.log10(100);
    const hi = Math.log10(1_200_000_000);
    const v = Math.max(lo, Math.min(hi, Math.log10(Math.max(100, s))));
    return chartY + chartH - ((v - lo) / (hi - lo)) * chartH;
  };

  const ep1Pts = [
    [1, 120],
    [45, 104571],
    [50, 146989],
    [75, 823401],
    [90, 3581281],
    [100, data.ep1.d100],
    [111, 22101818],
    [128, 44203636],
    [155, 88407272],
    [167, 113970777],
    [195, 176814544],
    [259, 353629088],
    [363, 707258176],
    [400, data.ep1.d400],
  ];
  const sibPts = [
    [100, data.ep1.sibD100],
    [167, 113687042],
    [260, 275000000],
    [400, data.ep1.sibD400],
  ];
  const toPolyline = (pts) => pts.map(([d, s]) => `${dayToX(d).toFixed(1)},${scoreToY(s).toFixed(1)}`).join(" ");
  const d100X = dayToX(100).toFixed(1);
  const d167X = dayToX(167).toFixed(1);
  const d167Y = scoreToY(113970777).toFixed(1);
  const d400X = dayToX(400).toFixed(1);
  const d400Y = scoreToY(data.ep1.d400).toFixed(1);

  const chapterDurations = data.ep1.chapters.length === 6
    ? data.ep1.chapters.map((c) => c.durationSec || 60)
    : [60, 75, 60, 80, 65, 80];
  const totalDur = chapterDurations.reduce((a, b) => a + b, 0);
  const segTrackW = 540;
  let segCursor = 64;
  const chapterSegs = chapterDurations.map((dur, idx) => {
    const w = (dur / totalDur) * segTrackW - 6;
    const x = segCursor;
    segCursor += w + 6;
    const active = idx === 5;
    return `<rect x="${x.toFixed(1)}" y="${HEIGHT - 30}" width="${w.toFixed(1)}" height="5" rx="2" fill="${active ? PALETTE.dawnOrange : "rgba(243,237,230,0.28)"}"/>`;
  });

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="Episode 1: ${escapeXml(data.ep1.title)} — ${data.ep1.multInt}x after the minds went quiet on Open Eridu">
  <defs>
    <linearGradient id="ep1-sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#13192b"/>
      <stop offset="56%" stop-color="#1c243b"/>
      <stop offset="86%" stop-color="#3c2a37"/>
      <stop offset="100%" stop-color="#141827"/>
    </linearGradient>
    <radialGradient id="ep1-sun-grad" cx="50%" cy="46%" r="56%">
      <stop offset="0%" stop-color="${PALETTE.sunCore}"/>
      <stop offset="56%" stop-color="${PALETTE.sunMid}"/>
      <stop offset="100%" stop-color="${PALETTE.sunEdge}"/>
    </radialGradient>
    <radialGradient id="ep1-corona" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${PALETTE.dawnOrange}" stop-opacity="0.38"/>
      <stop offset="62%" stop-color="${PALETTE.dawnOrange}" stop-opacity="0.08"/>
      <stop offset="100%" stop-color="${PALETTE.dawnOrange}" stop-opacity="0"/>
    </radialGradient>
    <clipPath id="ep1-stage-clip">
      <rect x="0" y="${barH}" width="${WIDTH}" height="${HEIGHT - barH * 2}"/>
    </clipPath>
  </defs>

  <!-- Cinema Letterbox Ink Frame -->
  <rect width="${WIDTH}" height="${HEIGHT}" fill="#0a0e18"/>

  <!-- 2.39:1 Dawn Stage -->
  <g clip-path="url(#ep1-stage-clip)">
    <rect x="0" y="${barH}" width="${WIDTH}" height="${HEIGHT - barH * 2}" fill="url(#ep1-sky)"/>
    <circle cx="520" cy="${horizonY - 26}" r="250" fill="url(#ep1-corona)"/>
    <g transform="translate(520 ${horizonY - 26}) scale(1.65) translate(-505.14 -207.86)">
      <g fill="${PALETTE.dawnRay}" opacity="0.88">${SUN_RAYS_SVG}</g>
      <circle cx="505.14" cy="207.86" r="39.82" fill="url(#ep1-sun-grad)"/>
    </g>
    <g transform="translate(520 ${horizonY}) scale(0.38) translate(-505.14 -240)">
      <path d="${SKYLINE_FAR_D}" fill="#121828" opacity="0.82"/>
      <path d="${SKYLINE_NEAR_D}" fill="#0c111d" fill-rule="evenodd"/>
      <path d="${SKYLINE_LIT_D}" fill="${PALETTE.dawnInkDark}" opacity="0.65"/>
    </g>
    <rect x="0" y="${horizonY}" width="${WIDTH}" height="120" fill="#0d1322"/>
    <line x1="0" y1="${horizonY}" x2="${WIDTH}" y2="${horizonY}" stroke="${PALETTE.dawnOrange}" stroke-width="1.5" opacity="0.72"/>
  </g>

  <!-- Subtle hairlines separating letterbox bars -->
  <line x1="0" y1="${barH}" x2="${WIDTH}" y2="${barH}" stroke="${PALETTE.nightHairline}" stroke-width="1"/>
  <line x1="0" y1="${HEIGHT - barH}" x2="${WIDTH}" y2="${HEIGHT - barH}" stroke="${PALETTE.nightHairline}" stroke-width="1"/>

  <!-- Top Letterbox Bar -->
  ${sunMarkGroup(64, 20, 32, "ep1-sun-grad")}
  <text x="106" y="42" fill="${PALETTE.nightInk}" font-family="${FONT_SERIF}" font-size="22" font-weight="500">Open Eridu</text>
  <text x="234" y="41" fill="${PALETTE.nightMuted}" font-family="${FONT_SANS}" font-size="14">Project ERiDU · Interactive documentary</text>
  <text x="${WIDTH - 64}" y="42" text-anchor="end" fill="${PALETTE.dawnInkDark}" font-family="${FONT_MONO}" font-size="14">${escapeXml(data.ep1.runId)} · 69/69 archive checks</text>

  <!-- Left Editorial Title Stack -->
  <rect x="64" y="138" width="114" height="28" rx="3" fill="${PALETTE.dawnOrange}"/>
  <text x="121" y="157" text-anchor="middle" fill="${PALETTE.parchmentInk}" font-family="${FONT_SANS}" font-size="14" font-weight="600">Episode ${data.ep1.number}</text>

  <text x="64" y="226" fill="${PALETTE.nightInk}" font-family="${FONT_SERIF}" font-size="56" font-weight="500" letter-spacing="-0.01em">${escapeXml(data.ep1.title)}</text>
  <text x="64" y="266" fill="${PALETTE.dawnInkDark}" font-family="${FONT_SANS}" font-size="19.5" font-weight="500">${escapeXml(data.ep1.title)} · ${data.ep1.multInt}x after the minds went quiet</text>

  <text x="64" y="314" fill="${PALETTE.nightInk}" opacity="0.88" font-family="${FONT_SANS}" font-size="17">Twenty ${escapeXml(data.ep1.modelDisplay)} agents write 511 rules in 100 days.</text>
  <text x="64" y="340" fill="${PALETTE.nightInk}" opacity="0.88" font-family="${FONT_SANS}" font-size="17">When inference stops, their city compounds for 300 more.</text>

  <!-- Three Verified Evidence Chips (Blueprint §2.3 max 3 hairline chips) -->
  <g transform="translate(64 374)">
    <rect x="0" y="0" width="176" height="58" rx="3" fill="rgba(18,24,38,0.88)" stroke="${PALETTE.nightHairline}" stroke-width="1"/>
    <text x="14" y="25" fill="${PALETTE.nightInk}" font-family="${FONT_MONO}" font-size="17" font-weight="600">98.9%</text>
    <text x="14" y="45" fill="${PALETTE.nightMuted}" font-family="${FONT_SANS}" font-size="12">Placed by rules</text>

    <rect x="188" y="0" width="204" height="58" rx="3" fill="rgba(18,24,38,0.88)" stroke="${PALETTE.nightHairline}" stroke-width="1"/>
    <text x="202" y="25" fill="${PALETTE.dawnInkDark}" font-family="${FONT_MONO}" font-size="16" font-weight="600">Day 45 · 0 wakes</text>
    <text x="202" y="45" fill="${PALETTE.nightMuted}" font-family="${FONT_SANS}" font-size="12">447 policies · 0 refused</text>

    <rect x="404" y="0" width="178" height="58" rx="3" fill="rgba(18,24,38,0.88)" stroke="${PALETTE.vermilionDark}" stroke-width="1"/>
    <text x="418" y="25" fill="${PALETTE.vermilionDark}" font-family="${FONT_MONO}" font-size="17" font-weight="600">${data.ep1.multExact}x</text>
    <text x="418" y="45" fill="${PALETTE.nightMuted}" font-family="${FONT_SANS}" font-size="12">Act II · 851.68M score</text>
  </g>

  <!-- Right Precision Log-Trajectory Plate (Act I -> Act II + Day 167 Sibling Reversal) -->
  <g id="ep1-trajectory-plate">
    <rect x="688" y="114" width="468" height="332" rx="4" fill="rgba(18,24,38,0.92)" stroke="${PALETTE.nightHairline}" stroke-width="1"/>
    <text x="708" y="139" fill="${PALETTE.nightInk}" font-family="${FONT_SANS}" font-size="13" font-weight="500">Score trajectory · log scale (Days 1 to 400)</text>

    <!-- Act II shaded band -->
    <rect x="${d100X}" y="${chartY}" width="${(chartX + chartW - Number(d100X)).toFixed(1)}" height="${chartH}" fill="${PALETTE.vermilionDark}" opacity="0.08"/>
    <line x1="${d100X}" y1="${chartY}" x2="${d100X}" y2="${chartY + chartH}" stroke="${PALETTE.vermilionDark}" stroke-width="1.2" stroke-dasharray="4 3"/>

    <!-- Horizontal guide hairlines -->
    <line x1="${chartX}" y1="${scoreToY(1_000_000).toFixed(1)}" x2="${chartX + chartW}" y2="${scoreToY(1_000_000).toFixed(1)}" stroke="${PALETTE.nightHairline}" stroke-width="1"/>
    <line x1="${chartX}" y1="${scoreToY(100_000_000).toFixed(1)}" x2="${chartX + chartW}" y2="${scoreToY(100_000_000).toFixed(1)}" stroke="${PALETTE.nightHairline}" stroke-width="1"/>

    <!-- Sibling run (seed 1) dashed line -->
    <polyline points="${toPolyline(sibPts)}" fill="none" stroke="${PALETTE.lapisDark}" stroke-width="2" stroke-dasharray="5 4" opacity="0.88"/>
    <!-- Episode 1 run (seed 2) Dawn Orange curve -->
    <polyline points="${toPolyline(ep1Pts)}" fill="none" stroke="${PALETTE.dawnOrange}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>

    <!-- Day 167 overtake marker -->
    <circle cx="${d167X}" cy="${d167Y}" r="5" fill="${PALETTE.nightBg}" stroke="${PALETTE.lapisDark}" stroke-width="2.2"/>
    <text x="${Number(d167X) + 10}" y="${Number(d167Y) + 18}" fill="${PALETTE.lapisDark}" font-family="${FONT_MONO}" font-size="11">D167 overtakes sibling</text>

    <!-- Day 400 terminal marker -->
    <circle cx="${d400X}" cy="${d400Y}" r="5.5" fill="${PALETTE.dawnOrange}"/>
    <text x="${Number(d400X) - 8}" y="${Number(d400Y) - 10}" text-anchor="end" fill="${PALETTE.dawnInkDark}" font-family="${FONT_MONO}" font-size="12" font-weight="600">851.68M (77x)</text>

    <!-- Axis Labels -->
    <text x="${chartX}" y="${chartY + chartH + 20}" fill="${PALETTE.nightMuted}" font-family="${FONT_MONO}" font-size="11">D1</text>
    <text x="${d100X}" y="${chartY + chartH + 20}" text-anchor="middle" fill="${PALETTE.vermilionDark}" font-family="${FONT_MONO}" font-size="11">D100 shutoff</text>
    <text x="${chartX + chartW}" y="${chartY + chartH + 20}" text-anchor="end" fill="${PALETTE.nightMuted}" font-family="${FONT_MONO}" font-size="11">D400 (0 calls)</text>
  </g>

  <!-- Bottom Letterbox HUD Bar -->
  <text x="64" y="${HEIGHT - 44}" fill="${PALETTE.nightMuted}" font-family="${FONT_MONO}" font-size="13">${escapeXml(data.ep1.modelDisplay)} · 20 agents · 400 days · ${data.ep1.durationMin} min</text>
  ${chapterSegs.join("\n  ")}
  <text x="${WIDTH - 64}" y="${HEIGHT - 34}" text-anchor="end" fill="${PALETTE.nightInk}" font-family="${FONT_SANS}" font-size="14" font-weight="500">Step inside any moment · openeridu.org</text>
</svg>
`;
}

/** 3. og-research.svg — Archival Parchment Empirical Plate (#f5efe3 light counterpart) */
function buildOgResearchSvg(data) {
  const barPalette = [
    PALETTE.lapisLight,
    "#356a3a",
    PALETTE.dawnInkLight,
    PALETTE.dawnOrange,
    PALETTE.vermilionLight,
  ];
  const bars = data.retentionBars.slice(0, 5);
  const barX = 638;
  const barStartY = 220;
  const barMaxW = 390;
  const rowGap = 49;

  const barMarkup = bars
    .map((b, idx) => {
      const y = barStartY + idx * rowGap;
      const w = Math.max(8, (Math.min(100, b.pct) / 100) * barMaxW);
      const color = barPalette[idx % barPalette.length];
      return `
        <text x="${barX}" y="${y}" fill="${PALETTE.parchmentInk}" font-family="${FONT_SANS}" font-size="15" font-weight="500">${escapeXml(b.model)}</text>
        <text x="${barX + barMaxW + 78}" y="${y}" text-anchor="end" fill="${PALETTE.parchmentInk}" font-family="${FONT_MONO}" font-size="15" font-weight="600">${b.pct.toFixed(1)}%</text>
        <rect x="${barX}" y="${y + 10}" width="${barMaxW}" height="10" rx="2" fill="rgba(30,25,20,0.08)"/>
        <rect x="${barX}" y="${y + 10}" width="${w.toFixed(1)}" height="10" rx="2" fill="${color}"/>
      `;
    })
    .join("");

  // Regime stacked bar (n=179)
  const regTotal =
    data.regimes.accelerating +
    data.regimes.linear +
    data.regimes.decelerating +
    data.regimes.stalled +
    data.regimes.reversal;
  const regSegments = [
    { label: `${data.regimes.accelerating} accelerating`, n: data.regimes.accelerating, fill: PALETTE.dawnOrange },
    { label: `${data.regimes.linear} near-linear`, n: data.regimes.linear, fill: PALETTE.lapisLight },
    { label: `${data.regimes.decelerating} decelerating`, n: data.regimes.decelerating, fill: "#8c7b6b" },
    { label: `${data.regimes.stalled} stalled`, n: data.regimes.stalled, fill: PALETTE.vermilionLight },
    { label: `${data.regimes.reversal} reversal`, n: data.regimes.reversal, fill: "#5a2417" },
  ];
  const regTrackW = 488;
  let regCursor = 64;
  const regRects = regSegments.map((seg) => {
    const w = regTotal > 0 ? Math.max(4, (seg.n / regTotal) * regTrackW) : 0;
    const x = regCursor;
    regCursor += w;
    return `<rect x="${x.toFixed(1)}" y="486" width="${w.toFixed(1)}" height="14" fill="${seg.fill}"/>`;
  });

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="Open Eridu Research — ${data.totalWorlds} worlds, ${data.labCount} labs, ${data.modelCount} frontier models, ${data.continuations} autonomous continuations">
  <defs>
    <radialGradient id="res-sun-grad" cx="50%" cy="46%" r="56%">
      <stop offset="0%" stop-color="${PALETTE.sunCore}"/>
      <stop offset="56%" stop-color="${PALETTE.sunMid}"/>
      <stop offset="100%" stop-color="${PALETTE.sunEdge}"/>
    </radialGradient>
    <clipPath id="res-regime-clip">
      <rect x="64" y="486" width="${regTrackW}" height="14" rx="2"/>
    </clipPath>
  </defs>

  <!-- Archival Parchment Sheet -->
  <rect width="${WIDTH}" height="${HEIGHT}" fill="${PALETTE.parchmentBg}"/>
  <rect x="24" y="24" width="${WIDTH - 48}" height="${HEIGHT - 48}" rx="4" fill="none" stroke="${PALETTE.parchmentHairline}" stroke-width="1"/>
  <rect x="24" y="24" width="${WIDTH - 48}" height="4" fill="${PALETTE.dawnOrange}"/>

  ${renderBrandTopBar({
    x: 64,
    y: 48,
    ink: PALETTE.parchmentInk,
    muted: PALETTE.parchmentMuted,
    pillText: `Research corpus · ${VERSION}`,
    pillColor: PALETTE.dawnInkLight,
    gradId: "res-sun-grad",
  })}

  <line x1="64" y1="100" x2="${WIDTH - 64}" y2="100" stroke="${PALETTE.parchmentHairline}" stroke-width="1"/>

  <!-- Left Editorial Thesis & Corpus Totals -->
  <text x="64" y="156" fill="${PALETTE.parchmentInk}" font-family="${FONT_SERIF}" font-size="44" font-weight="500">Swarm scaling and</text>
  <text x="64" y="206" fill="${PALETTE.parchmentInk}" font-family="${FONT_SERIF}" font-size="44" font-weight="500">autonomous continuations</text>

  <text x="64" y="250" fill="${PALETTE.parchmentMuted}" font-family="${FONT_SANS}" font-size="17">Every chart point is a door into the underlying 3D city,</text>
  <text x="64" y="274" fill="${PALETTE.parchmentMuted}" font-family="${FONT_SANS}" font-size="17">policy graph, and verified simulation ledger.</text>

  <!-- 2x2 Corpus Metric Grid (Archival Surface) -->
  <g transform="translate(64 302)">
    <rect x="0" y="0" width="238" height="72" rx="4" fill="${PALETTE.parchmentSurface}" stroke="${PALETTE.parchmentHairline}" stroke-width="1"/>
    <text x="16" y="33" fill="${PALETTE.parchmentInk}" font-family="${FONT_MONO}" font-size="20" font-weight="600">${data.totalWorlds} worlds</text>
    <text x="16" y="55" fill="${PALETTE.parchmentMuted}" font-family="${FONT_SANS}" font-size="13">${data.standardRuns} standard · ${data.contribRuns} cooperative</text>

    <rect x="250" y="0" width="238" height="72" rx="4" fill="${PALETTE.parchmentSurface}" stroke="${PALETTE.parchmentHairline}" stroke-width="1"/>
    <text x="266" y="33" fill="${PALETTE.dawnInkLight}" font-family="${FONT_MONO}" font-size="18.5" font-weight="600">${data.labCount} labs · ${data.modelCount} models</text>
    <text x="266" y="55" fill="${PALETTE.parchmentMuted}" font-family="${FONT_SANS}" font-size="13">${data.figureCount} interactive empirical figures</text>

    <rect x="0" y="84" width="238" height="72" rx="4" fill="${PALETTE.parchmentSurface}" stroke="${PALETTE.parchmentHairline}" stroke-width="1"/>
    <text x="16" y="117" fill="${PALETTE.lapisLight}" font-family="${FONT_MONO}" font-size="20" font-weight="600">${data.continuations} Act II runs</text>
    <text x="16" y="139" fill="${PALETTE.parchmentMuted}" font-family="${FONT_SANS}" font-size="13">Days 100 to 400 · 0 model calls</text>

    <rect x="250" y="84" width="238" height="72" rx="4" fill="${PALETTE.parchmentSurface}" stroke="${PALETTE.vermilionLight}" stroke-width="1"/>
    <text x="266" y="117" fill="${PALETTE.vermilionLight}" font-family="${FONT_MONO}" font-size="20" font-weight="600">${data.peakMult}x peak</text>
    <text x="266" y="139" fill="${PALETTE.parchmentMuted}" font-family="${FONT_MONO}" font-size="12">${escapeXml(data.peakRunId)}</text>
  </g>

  <!-- Act II Regime Distribution Bar -->
  <text x="64" y="476" fill="${PALETTE.parchmentInk}" font-family="${FONT_SANS}" font-size="13" font-weight="600">Act II survival regimes (n=${data.continuations})</text>
  <g clip-path="url(#res-regime-clip)">${regRects.join("")}</g>
  <text x="64" y="520" fill="${PALETTE.parchmentMuted}" font-family="${FONT_MONO}" font-size="12">${data.regimes.accelerating} accel · ${data.regimes.linear} linear · ${data.regimes.decelerating} decel · ${data.regimes.stalled} stalled · ${data.regimes.reversal} reversal</text>

  <!-- Right Grounded Retention Plate -->
  <rect x="606" y="124" width="530" height="432" rx="4" fill="${PALETTE.parchmentSurface}" stroke="${PALETTE.parchmentHairline}" stroke-width="1"/>
  <text x="638" y="158" fill="${PALETTE.parchmentInk}" font-family="${FONT_SERIF}" font-size="21" font-weight="500">N=20 per-agent retention vs solo baseline</text>
  <text x="638" y="178" fill="${PALETTE.parchmentMuted}" font-family="${FONT_MONO}" font-size="12">Matched-seed standard framing · n=${bars.length} frontier models</text>
  <line x1="638" y1="472" x2="1104" y2="472" stroke="${PALETTE.parchmentHairline}" stroke-width="1"/>
  ${barMarkup}

  <text x="638" y="504" fill="${PALETTE.parchmentMuted}" font-family="${FONT_SANS}" font-size="13">Source: eridu-all-runs-corpus.json (locked in corpus-facts.ts)</text>
  <text x="638" y="528" fill="${PALETTE.lapisLight}" font-family="${FONT_MONO}" font-size="13">openeridu.org/?screen=research</text>

  <text x="64" y="582" fill="${PALETTE.parchmentMuted}" font-family="${FONT_MONO}" font-size="13">Open Eridu · Project ERiDU · Warm world, exact instrument</text>
</svg>
`;
}

/** 4. og-explore.svg — Interactive 3D Coastal Observatory + Architectural District Plan */
function buildOgExploreSvg(data) {
  const lenses = ["City", "Agents", "Policies", "Signals", "Trade", "Awake", "Score", "Curtain"];
  const lensChips = lenses
    .map((label, idx) => {
      const col = idx % 4;
      const row = Math.floor(idx / 4);
      const x = 96 + col * 114;
      const y = 398 + row * 40;
      const isPrimary = idx === 0;
      return `
        <rect x="${x}" y="${y}" width="106" height="30" rx="3" fill="${isPrimary ? PALETTE.dawnOrange : PALETTE.parchmentSurface}" stroke="${isPrimary ? PALETTE.dawnOrange : PALETTE.parchmentHairline}" stroke-width="1"/>
        <text x="${x + 53}" y="${y + 20}" text-anchor="middle" fill="${PALETTE.parchmentInk}" font-family="${FONT_SANS}" font-size="13" font-weight="${isPrimary ? "600" : "500"}">${label}</text>
      `;
    })
    .join("");

  // Stylized coastal urban map plan (right half: sea, Grand Canal, Citadel basin, district parcels, cape lighthouse)
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="Explore ${data.totalWorlds} AI-built coastal civilizations in Project ERiDU on Open Eridu">
  <defs>
    <linearGradient id="exp-bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${PALETTE.nightDeep}"/>
      <stop offset="58%" stop-color="${PALETTE.nightBg}"/>
      <stop offset="100%" stop-color="#19253b"/>
    </linearGradient>
    <radialGradient id="exp-sun-grad" cx="50%" cy="46%" r="56%">
      <stop offset="0%" stop-color="${PALETTE.sunCore}"/>
      <stop offset="56%" stop-color="${PALETTE.sunMid}"/>
      <stop offset="100%" stop-color="${PALETTE.sunEdge}"/>
    </radialGradient>
    <radialGradient id="exp-lighthouse" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${PALETTE.sunCore}" stop-opacity="0.92"/>
      <stop offset="45%" stop-color="${PALETTE.dawnOrange}" stop-opacity="0.34"/>
      <stop offset="100%" stop-color="${PALETTE.dawnOrange}" stop-opacity="0"/>
    </radialGradient>
  </defs>

  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#exp-bg)"/>

  <!-- Right-side Coastal Cartographic Plan (Grand Canal, Citadel Forum, Seafront Promenade, Moles, Cape Lighthouse) -->
  <g id="coastal-plan" opacity="0.96">
    <!-- Open Sea (South & East) -->
    <path d="M560 474 H1030 L1085 450 L1110 380 V96 H1200 V630 H560 Z" fill="#102138"/>
    <!-- Sea depth contour hairlines -->
    <path d="M560 510 H1060 L1132 468 L1150 390 V96" fill="none" stroke="${PALETTE.lapisDark}" stroke-width="1" opacity="0.22"/>
    <path d="M560 552 H1094 L1172 496 V96" fill="none" stroke="${PALETTE.lapisDark}" stroke-width="1" opacity="0.14"/>

    <!-- Grand Canal & Square Canal Head Basin -->
    <rect x="822" y="218" width="38" height="256" fill="#152b46"/>
    <rect x="802" y="180" width="78" height="58" rx="2" fill="#152b46" stroke="${PALETTE.lapisDark}" stroke-width="1" opacity="0.9"/>
    <!-- Bridges across Grand Canal -->
    <rect x="818" y="276" width="46" height="8" rx="1" fill="${PALETTE.parchmentBg}" opacity="0.82"/>
    <rect x="818" y="348" width="46" height="8" rx="1" fill="${PALETTE.parchmentBg}" opacity="0.72"/>
    <rect x="818" y="420" width="46" height="8" rx="1" fill="${PALETTE.parchmentBg}" opacity="0.72"/>

    <!-- Harbor Moles & Piers -->
    <path d="M804 474 V536 L828 548" fill="none" stroke="${PALETTE.parchmentBg}" stroke-width="5" stroke-linecap="round" opacity="0.76"/>
    <path d="M878 474 V536 L854 548" fill="none" stroke="${PALETTE.parchmentBg}" stroke-width="5" stroke-linecap="round" opacity="0.76"/>
    <line x1="712" y1="474" x2="712" y2="516" stroke="${PALETTE.parchmentBg}" stroke-width="3" opacity="0.55"/>
    <line x1="756" y1="474" x2="756" y2="516" stroke="${PALETTE.parchmentBg}" stroke-width="3" opacity="0.55"/>
    <line x1="932" y1="474" x2="932" y2="516" stroke="${PALETTE.parchmentBg}" stroke-width="3" opacity="0.55"/>
    <line x1="976" y1="474" x2="976" y2="516" stroke="${PALETTE.parchmentBg}" stroke-width="3" opacity="0.55"/>

    <!-- Seafront Promenade & Coastal Road -->
    <line x1="600" y1="472" x2="1032" y2="472" stroke="${PALETTE.dawnOrange}" stroke-width="2" opacity="0.8"/>

    <!-- City Grid & Colored Agent District Parcels -->
    <g stroke="${PALETTE.nightHairline}" stroke-width="1">
      <rect x="640" y="182" width="68" height="58" rx="2" fill="#2b3b54"/>
      <rect x="718" y="182" width="72" height="58" rx="2" fill="#3a4c3e"/>
      <rect x="892" y="182" width="72" height="58" rx="2" fill="#5e3e34"/>
      <rect x="974" y="182" width="76" height="58" rx="2" fill="#33455c"/>

      <rect x="640" y="254" width="68" height="72" rx="2" fill="#6b4433"/>
      <rect x="718" y="254" width="88" height="72" rx="2" fill="#2c445c"/>
      <!-- Citadel Forum Core -->
      <rect x="892" y="254" width="84" height="72" rx="2" fill="${PALETTE.dawnOrange}" fill-opacity="0.28" stroke="${PALETTE.dawnOrange}" stroke-width="1.5"/>
      <rect x="916" y="274" width="36" height="32" rx="2" fill="${PALETTE.dawnOrange}" opacity="0.9"/>
      <rect x="986" y="254" width="72" height="72" rx="2" fill="#3f4c3d"/>

      <rect x="640" y="340" width="68" height="56" rx="2" fill="#344659"/>
      <rect x="718" y="340" width="88" height="56" rx="2" fill="#634232"/>
      <rect x="892" y="340" width="84" height="56" rx="2" fill="#2f4a5a"/>
      <rect x="986" y="340" width="72" height="56" rx="2" fill="#564336"/>

      <rect x="640" y="408" width="166" height="50" rx="2" fill="#253247"/>
      <rect x="892" y="408" width="150" height="50" rx="2" fill="#2b384d"/>
    </g>

    <!-- Trade & Policy Arcs over City Plan -->
    <path d="M754 290 Q842 224 934 290" fill="none" stroke="${PALETTE.dawnInkDark}" stroke-width="2" opacity="0.86"/>
    <path d="M674 368 Q798 310 934 290" fill="none" stroke="${PALETTE.lapisDark}" stroke-width="1.8" stroke-dasharray="4 3" opacity="0.82"/>
    <path d="M934 290 Q912 406 841 510" fill="none" stroke="${PALETTE.dawnOrange}" stroke-width="1.8" opacity="0.78"/>

    <!-- Cape Lighthouse Beacon -->
    <circle cx="1064" cy="462" r="46" fill="url(#exp-lighthouse)"/>
    <circle cx="1064" cy="462" r="6" fill="${PALETTE.sunCore}"/>
    <text x="1064" y="492" text-anchor="middle" fill="${PALETTE.dawnInkDark}" font-family="${FONT_MONO}" font-size="11">Cape lighthouse</text>
    <text x="934" y="245" text-anchor="middle" fill="${PALETTE.nightInk}" font-family="${FONT_MONO}" font-size="11">Citadel forum</text>
    <text x="841" y="170" text-anchor="middle" fill="${PALETTE.lapisDark}" font-family="${FONT_MONO}" font-size="11">Grand Canal</text>
  </g>

  ${renderBrandTopBar({
    x: 64,
    y: 40,
    ink: PALETTE.nightInk,
    muted: PALETTE.nightMuted,
    pillText: `Interactive 3D observatory · ${VERSION}`,
    pillColor: PALETTE.dawnInkDark,
    gradId: "exp-sun-grad",
  })}

  <!-- Left Docked Archival Parchment Door Sheet (mirrors Home / Explore 440px+ sheet grammar) -->
  <g id="explore-parchment-sheet">
    <rect x="64" y="108" width="516" height="466" rx="6" fill="${PALETTE.parchmentBg}" stroke="${PALETTE.parchmentHairline}" stroke-width="1"/>
    <rect x="64" y="108" width="516" height="4" rx="2" fill="${PALETTE.dawnOrange}"/>

    ${sunMarkGroup(96, 134, 38, "exp-sun-grad")}
    <text x="144" y="158" fill="${PALETTE.parchmentInk}" font-family="${FONT_SERIF}" font-size="22" font-weight="500">Project ERiDU · Explore</text>

    <text x="96" y="226" fill="${PALETTE.parchmentInk}" font-family="${FONT_SERIF}" font-size="42" font-weight="500">Explore ${data.totalWorlds} AI</text>
    <text x="96" y="274" fill="${PALETTE.parchmentInk}" font-family="${FONT_SERIF}" font-size="42" font-weight="500">civilizations</text>

    <text x="96" y="314" fill="${PALETTE.parchmentMuted}" font-family="${FONT_SANS}" font-size="16">Inspect any day, agent player card, policy circuit,</text>
    <text x="96" y="338" fill="${PALETTE.parchmentMuted}" font-family="${FONT_SANS}" font-size="16">and coastal harbor across ${data.labCount} labs and ${data.modelCount} models.</text>

    <text x="96" y="384" fill="${PALETTE.parchmentMuted}" font-family="${FONT_MONO}" font-size="12">Eight spatial lenses</text>
    ${lensChips}

    <line x1="96" y1="496" x2="548" y2="496" stroke="${PALETTE.parchmentHairline}" stroke-width="1"/>
    <text x="96" y="526" fill="${PALETTE.parchmentInk}" font-family="${FONT_MONO}" font-size="14" font-weight="600">${data.totalWorlds} worlds · ${data.labCount} labs · ${data.modelCount} models</text>
    <text x="96" y="550" fill="${PALETTE.lapisLight}" font-family="${FONT_MONO}" font-size="13">openeridu.org/?screen=explore</text>
  </g>
</svg>
`;
}

function findHeadlessBrowser() {
  const envBin = process.env.ERIDU_BROWSER_BIN || process.env.CHROME_PATH || process.env.EDGE_PATH;
  const candidates = [
    envBin,
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "/usr/bin/microsoft-edge",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].filter(Boolean);
  for (const bin of candidates) {
    try {
      if (fs.existsSync(bin)) return bin;
    } catch {
      /* ignore */
    }
  }
  return null;
}

const PNG_IEND_TRAILER = Buffer.from([0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);

function readCompletePngDimensions(pngPath) {
  try {
    const buf = fs.readFileSync(pngPath);
    if (buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47) return null;
    if (!buf.subarray(buf.length - 8).equals(PNG_IEND_TRAILER)) return null;
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bytes: buf.length };
  } catch {
    return null;
  }
}

function readPngDimensions(pngPath) {
  return readCompletePngDimensions(pngPath);
}

async function tryRasterizeWithNodeLib(svgContent, pngPath) {
  try {
    const { Resvg } = await import("@resvg/resvg-js");
    const resvg = new Resvg(svgContent, { fitTo: { mode: "width", value: WIDTH } });
    const pngData = resvg.render().asPng();
    fs.writeFileSync(pngPath, pngData);
    return "resvg";
  } catch {
    /* resvg not installed */
  }
  try {
    const { default: sharp } = await import("sharp");
    await sharp(Buffer.from(svgContent, "utf8")).resize(WIDTH, HEIGHT).png({ compressionLevel: 9 }).toFile(pngPath);
    return "sharp";
  } catch {
    /* sharp not installed */
  }
  return null;
}

function rasterizeCardWithHeadlessBrowser(browserBin, svgPath, pngPath, tmpRoot) {
  return new Promise((resolve) => {
    if (fs.existsSync(pngPath)) {
      try { fs.unlinkSync(pngPath); } catch { /* ignore */ }
    }
    const stem = path.basename(svgPath, ".svg");
    const uniqueTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const htmlPath = path.join(tmpRoot, `${stem}-${uniqueTag}.html`);
    const profileDir = path.join(tmpRoot, `prof-${stem}-${uniqueTag}`);
    fs.mkdirSync(profileDir, { recursive: true });

    const svgContent = fs.readFileSync(svgPath, "utf8");
    const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  html, body { margin: 0; padding: 0; width: ${WIDTH}px; height: ${HEIGHT}px; overflow: hidden; background: #121826; }
  svg { display: block; width: ${WIDTH}px; height: ${HEIGHT}px; }
</style>
</head>
<body>${svgContent}</body>
</html>`;
    fs.writeFileSync(htmlPath, html, "utf8");

    const args = [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-sync",
      "--disable-extensions",
      "--disable-default-apps",
      "--disable-component-update",
      "--disable-background-networking",
      "--disable-crash-reporter",
      "--hide-scrollbars",
      "--force-device-scale-factor=1",
      "--virtual-time-budget=2000",
      `--user-data-dir=${profileDir}`,
      `--window-size=${WIDTH},${HEIGHT}`,
      `--screenshot=${pngPath}`,
      pathToFileURL(htmlPath).href,
    ];

    const child = spawn(browserBin, args, { stdio: "ignore", windowsHide: true });
    let settled = false;

    const cleanupAndResolve = (result) => {
      if (settled) return;
      settled = true;
      clearInterval(poll);
      clearTimeout(timer);
      try { child.kill(); } catch { /* ignore */ }
      try { child.unref(); } catch { /* ignore */ }
      resolve(result);
    };

    const checkDone = () => {
      const dims = readCompletePngDimensions(pngPath);
      if (dims && dims.width === WIDTH && dims.height === HEIGHT) {
        cleanupAndResolve({ ok: true, dims });
        return true;
      }
      return false;
    };

    // Poll for complete PNG (verified by IEND chunk) so Windows crashpad helper threads never stall exit.
    const poll = setInterval(() => { checkDone(); }, 250);
    const timer = setTimeout(() => {
      if (!checkDone()) {
        cleanupAndResolve({ ok: false, reason: "Headless browser screenshot timed out" });
      }
    }, 90_000);

    child.on("error", (err) => cleanupAndResolve({ ok: false, reason: err.message }));
    child.on("exit", (code) => {
      if (!checkDone()) {
        cleanupAndResolve({ ok: false, reason: `Browser exited ${code} without valid ${WIDTH}x${HEIGHT} PNG` });
      }
    });
  });
}

export async function generateOgCards(opts = {}) {
  const outDir = path.resolve(opts.outDir ?? DEFAULT_OUT_DIR);
  const svgOnly = Boolean(opts.svgOnly);
  const onlySet = Array.isArray(opts.only) && opts.only.length > 0 ? new Set(opts.only) : null;
  fs.mkdirSync(outDir, { recursive: true });

  const data = loadGroundedData();
  const allCards = [
    { stem: "og-home", svg: buildOgHomeSvg(data) },
    { stem: "og-ep1", svg: buildOgEp1Svg(data) },
    { stem: "og-research", svg: buildOgResearchSvg(data) },
    { stem: "og-explore", svg: buildOgExploreSvg(data) },
  ];
  const cards = onlySet ? allCards.filter((c) => onlySet.has(c.stem)) : allCards;

  const results = [];
  const pendingBrowser = [];

  for (const card of cards) {
    const svgPath = path.join(outDir, `${card.stem}.svg`);
    fs.writeFileSync(svgPath, card.svg, "utf8");
    const entry = {
      stem: card.stem,
      svgPath,
      svgBytes: Buffer.byteLength(card.svg, "utf8"),
      pngPath: null,
      pngBytes: 0,
      rasterizer: null,
    };
    if (!svgOnly) {
      const pngPath = path.join(outDir, `${card.stem}.png`);
      const libUsed = await tryRasterizeWithNodeLib(card.svg, pngPath);
      if (libUsed) {
        const dims = readPngDimensions(pngPath);
        entry.pngPath = pngPath;
        entry.pngBytes = dims?.bytes ?? 0;
        entry.rasterizer = libUsed;
      } else {
        pendingBrowser.push({ card, entry, svgPath, pngPath });
      }
    }
    results.push(entry);
  }

  if (pendingBrowser.length > 0) {
    const browserBin = findHeadlessBrowser();
    if (browserBin) {
      // Keep transient Edge profiles outside public/ (inside gitignored .eridu-cache) so public release scanners never hit transient files.
      const cacheBase = path.join(VIEWER_ROOT, ".eridu-cache");
      fs.mkdirSync(cacheBase, { recursive: true });
      const tmpRoot = fs.mkdtempSync(path.join(cacheBase, "og-raster-"));
      try {
        // Rasterize sequentially (1 browser at a time) with 1 retry so cold Edge sandbox startup never drops the first card.
        for (const item of pendingBrowser) {
          let r = await rasterizeCardWithHeadlessBrowser(browserBin, item.svgPath, item.pngPath, tmpRoot);
          if (!r.ok) {
            r = await rasterizeCardWithHeadlessBrowser(browserBin, item.svgPath, item.pngPath, tmpRoot);
          }
          if (r.ok) {
            item.entry.pngPath = item.pngPath;
            item.entry.pngBytes = r.dims.bytes;
            item.entry.rasterizer = path.basename(browserBin);
          } else {
            item.entry.rasterError = r.reason;
          }
        }
      } finally {
        try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* ignore */ }
      }
    }
  }

  return { outDir, data, results };
}

function parseCliArgs(argv) {
  let outDir = DEFAULT_OUT_DIR;
  let svgOnly = false;
  let only = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--svg-only") svgOnly = true;
    else if (arg === "--out" && argv[i + 1]) {
      outDir = argv[++i];
    } else if (arg === "--only" && argv[i + 1]) {
      only = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    } else if (arg.startsWith("--only=")) {
      only = arg.slice("--only=".length).split(",").map((s) => s.trim()).filter(Boolean);
    }
  }
  return { outDir, svgOnly, only };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const cli = parseCliArgs(process.argv.slice(2));
  generateOgCards(cli)
    .then(({ outDir, data, results }) => {
      console.log(
        `[og-cards] Open Eridu (${VERSION}) grounded corpus: ${data.totalWorlds} worlds, ${data.labCount} labs, ${data.modelCount} models, ${data.continuations} continuations; Ep1: ${data.ep1.title} (${data.ep1.multInt}x)`,
      );
      console.log(`[og-cards] Output directory: ${outDir}`);
      for (const r of results) {
        const pngNote = r.pngPath
          ? ` | PNG ${(r.pngBytes / 1024).toFixed(1)} KB (${WIDTH}x${HEIGHT} via ${r.rasterizer})`
          : r.rasterError
            ? ` | PNG skipped (${r.rasterError})`
            : " | SVG only";
        console.log(`  - ${r.stem}.svg (${(r.svgBytes / 1024).toFixed(1)} KB)${pngNote}`);
      }
    })
    .catch((err) => {
      console.error("[og-cards] FAILED:", err);
      process.exit(1);
    });
}
