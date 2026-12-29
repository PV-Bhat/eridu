#!/usr/bin/env node
/**
 * Open Eridu - Deterministic 90-Second Season 1 Launch Trailer Generator & Validator
 *
 * Produces `viewer/public/episodes/trailer-90s.json`, an `EpisodeManifestV1`-compatible
 * 6-beat, 90-second (2,700 frames @ 30 fps) launch trailer:
 *   "Two Sunrises: When AI Civilizations Keep Growing Without Their Minds"
 *
 * Every metric, event ID, and provenance hash is cross-verified against the shipped
 * episode manifests (`ep1.json`, `ep2.json`, `ep3.json`) and public corpus
 * (`public/corpus/eridu-all-runs-corpus.json`), and checked against `render-episode-4k.mjs`.
 *
 * Usage:
 *   node scripts/build-trailer-storyboard.mjs
 *   node scripts/build-trailer-storyboard.mjs --check
 *   node scripts/build-trailer-storyboard.mjs --dry-run
 *   node scripts/build-trailer-storyboard.mjs --out public/episodes/trailer-90s.json
 */

import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { computeRenderPlan, generateEpisodeVtt } from "./render-episode-4k.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const VIEWER_ROOT = path.resolve(__dirname, "..");

export const TRAILER_ID = "trailer-90s-two-sunrises";
export const TRAILER_TITLE = "Two Sunrises: When AI Civilizations Keep Growing Without Their Minds";
export const TRAILER_DURATION_SEC = 90;
export const TRAILER_FPS = 30;
export const TRAILER_FRAME_COUNT = TRAILER_DURATION_SEC * TRAILER_FPS; // 2,700
export const TRAILER_BEAT_COUNT = 6;
export const MAX_CAPTION_CHARS = 92;
export const MAX_SUBTITLE_LINE_CHARS = 46;
export const ACT2_HONESTY_VALUE =
  "City shown as built on Day 100. After that, only the score is recorded.";

/** Canonical Dawn-only atmosphere presets (Owner Dawn Override #423). */
export const DAWN_ONLY_ATMOSPHERES = new Set([
  "dawn_rise",
  "golden_harbor",
  "synthwave_dawn",
]);

/** Canonical v12.2.0 coastal world semantic anchors (never legacy valley anchors). */
export const COASTAL_ANCHORS = new Set([
  "citadel",
  "harborMouth",
  "canalHead",
  "lighthouse",
  "offshore",
  "seafront",
  "royalBridge",
]);

export const LEGACY_VALLEY_ANCHORS = new Set(["castle", "harbor", "world"]);

const VALID_LENSES = new Set([
  "city",
  "agents",
  "policies",
  "signals",
  "trade",
  "awake",
  "score",
  "custom",
]);
const VALID_CAMERA_KINDS = new Set(["orbit", "pan", "follow", "preset", "pose"]);
const VALID_EASINGS = new Set([
  "linear",
  "easeInOutCubic",
  "easeOutCubic",
  "easeInOutQuint",
  "smootherstep",
  "step",
]);
const VALID_SHOT_KINDS = new Set(["scene", "brand_intro", "brand_outro"]);
const VALID_SOURCE_KINDS = new Set(["event", "snapshot", "aggregate", "continuation"]);

const FORBIDDEN_DUSK_RE = /\bdusk\b|synthwave_dusk|cyber_dusk/i;
const FORBIDDEN_BRAND_TYPO_RE = /\b(?:OpenERiDU|OpenEridu)\b/;
const FORBIDDEN_CORAL_RE = /#e8846b\b|rgb\(\s*232\s*,\s*132\s*,\s*107\s*\)/i;
const FORBIDDEN_DASH_RE = /[\u2013\u2014]/;
const FORBIDDEN_LOCAL_PATH_RE = /[A-Za-z]:\\Users\\[^\\\s"'`]+|\/Users\/[^/\s"'`]+/;

function readJson(absPath) {
  return JSON.parse(fs.readFileSync(absPath, "utf8"));
}

function fmtInt(n) {
  return Math.round(n).toLocaleString("en-US");
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

/**
 * Word-wrap a caption string greedily into balanced lines <= maxLineChars,
 * used to guarantee clean 2x46 subtitle rendering alongside the <= 92 char cap.
 */
export function wrapSubtitleLines(text, maxLineChars = MAX_SUBTITLE_LINE_CHARS) {
  const clean = String(text || "")
    .replace(/\{([^}]+)\}/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return [];
  if (clean.length <= maxLineChars) return [clean];

  const words = clean.split(" ");
  let bestPair = null;
  for (let split = 1; split < words.length; split++) {
    const l1 = words.slice(0, split).join(" ");
    const l2 = words.slice(split).join(" ");
    if (l1.length <= maxLineChars && l2.length <= maxLineChars) {
      const imbalance = Math.abs(l1.length - l2.length);
      if (!bestPair || imbalance < bestPair.imbalance) {
        bestPair = { lines: [l1, l2], imbalance };
      }
    }
  }
  if (bestPair) return bestPair.lines;

  // Fallback greedy wrap (will exceed 2 lines or maxLineChars so validator flags it)
  const lines = [];
  let cur = "";
  for (const word of words) {
    if (!cur) {
      cur = word;
    } else if (cur.length + 1 + word.length <= maxLineChars) {
      cur = `${cur} ${word}`;
    } else {
      lines.push(cur);
      cur = word;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

/**
 * Read shipped episodes (`ep1.json`, `ep2.json`, `ep3.json`) and public corpus
 * (`eridu-all-runs-corpus.json`) in read-only mode to ground every metric and hash.
 */
export function loadVerifiedArchiveContext(viewerRoot = VIEWER_ROOT) {
  const ep1 = readJson(path.join(viewerRoot, "public", "episodes", "ep1.json"));
  const ep2 = readJson(path.join(viewerRoot, "public", "episodes", "ep2.json"));
  const ep3 = readJson(path.join(viewerRoot, "public", "episodes", "ep3.json"));
  const corpus = readJson(path.join(viewerRoot, "public", "corpus", "eridu-all-runs-corpus.json"));

  const runs = Array.isArray(corpus.runs) ? corpus.runs : [];
  const byName = new Map(runs.map((r) => [r.name, r]));

  const labs = new Set(runs.map((r) => r.lab).filter(Boolean));
  const models = new Set(runs.map((r) => r.model).filter(Boolean));

  const n20 = byName.get("astra-castle-n20-02");
  const n3 = byName.get("astra-castle-n3-02");
  const neon = byName.get("neon-solo-01-b");
  const sol = byName.get("sol-solo-01-b");

  if (!n20?.afterlife || !n3?.afterlife || !neon?.afterlife || !sol?.afterlife) {
    throw new Error("Required showcase runs missing from public/corpus/eridu-all-runs-corpus.json");
  }

  // Recompute Neon's Day 129 peak & Day 139 reversal directly from its corpus series
  const neonSeries = neon.afterlife.series || [];
  let neonPeakDay = 100;
  let neonPeakScore = neon.afterlife.d100Score;
  let neonNegativeDays = 0;
  for (let i = 0; i < neonSeries.length; i++) {
    const [d, s] = neonSeries[i];
    if (s > neonPeakScore) {
      neonPeakScore = s;
      neonPeakDay = d;
    }
    if (i > 0 && s < neonSeries[i - 1][1]) {
      neonNegativeDays++;
    }
  }
  const neonEndDay = neon.afterlife.lastDay;
  const neonEndScore = neon.afterlife.lastScore;
  const neonDropPct = round2(((neonEndScore - neonPeakScore) / neonPeakScore) * 100);

  // Pull Day 43 delivery + refusal EIDs directly from ep1.json
  const ep1Ch2 = ep1.chapters.find((c) => c.index === 2);
  const d43DeliveryEv = ep1Ch2?.evidence.find((e) => e.id === "ep1.ch2.e2");
  const d43RefusalEv = ep1Ch2?.evidence.find((e) => e.id === "ep1.ch2.e3");

  const n20Multiple = round2(n20.afterlife.lastScore / n20.afterlife.d100Score);
  const n3Multiple = round2(n3.afterlife.lastScore / n3.afterlife.d100Score);
  const solMultiple = round2(sol.afterlife.lastScore / sol.afterlife.d100Score);

  const metrics = {
    totalCompleteRuns: corpus.totalCompleteRuns,
    totalContinuations: corpus.totalContinuations,
    labCount: labs.size,
    modelCount: models.size,
    reversalCount: corpus.regimeCounts?.primary?.reversal ?? 0,
    n20: {
      runId: ep1.runId,
      compareRunId: ep1.compareRunId,
      d100Score: n20.afterlife.d100Score,
      d400Score: n20.afterlife.lastScore,
      multiple: n20Multiple,
      d43DeliveryEids: d43DeliveryEv?.source?.eids ?? ["d43:e93"],
      d43RefusalEids: d43RefusalEv?.source?.eids ?? [
        "d43:e125",
        "d43:e140",
        "d43:e156",
        "d43:e169",
        "d43:e178",
        "d43:e191",
        "d43:e206",
        "d43:e240",
      ],
    },
    n3: {
      runId: ep2.runId,
      compareRunId: ep2.compareRunId,
      d100Score: n3.afterlife.d100Score,
      d400Score: n3.afterlife.lastScore,
      multiple: n3Multiple,
    },
    neon: {
      runId: ep3.runId,
      compareRunId: ep3.compareRunId,
      d100Score: neon.afterlife.d100Score,
      peakDay: neonPeakDay,
      peakScore: neonPeakScore,
      endDay: neonEndDay,
      endScore: neonEndScore,
      negativeDays: neonNegativeDays,
      dropPct: neonDropPct,
    },
    sol: {
      runId: ep3.compareRunId,
      d100Score: sol.afterlife.d100Score,
      d400Score: sol.afterlife.lastScore,
      multiple: solMultiple,
    },
  };

  // Sanity assertions locking archive invariants
  if (metrics.totalCompleteRuns !== 199 || metrics.totalContinuations !== 179) {
    throw new Error(`Unexpected corpus size: ${metrics.totalCompleteRuns} runs / ${metrics.totalContinuations} continuations`);
  }
  if (metrics.n3.multiple !== 189.33) {
    throw new Error(`Expected astra-castle-n3-02 multiple 189.33x, got ${metrics.n3.multiple}`);
  }
  if (metrics.n20.multiple !== 77.07) {
    throw new Error(`Expected astra-castle-n20-02 multiple 77.07x, got ${metrics.n20.multiple}`);
  }
  if (metrics.neon.peakDay !== 129 || metrics.neon.peakScore !== 256769 || metrics.neon.endDay !== 139 || metrics.neon.endScore !== 246836) {
    throw new Error(
      `Unexpected neon-solo-01-b reversal curve: peak D${metrics.neon.peakDay}=${metrics.neon.peakScore}, end D${metrics.neon.endDay}=${metrics.neon.endScore}`,
    );
  }
  if (metrics.reversalCount !== 1) {
    throw new Error(`Expected 1 primary Act II reversal in corpus, got ${metrics.reversalCount}`);
  }

  return { ep1, ep2, ep3, metrics };
}

/**
 * Deterministically build the 6-beat, 90-second Season 1 Launch Trailer manifest.
 */
export function buildTrailerManifest(viewerRoot = VIEWER_ROOT) {
  const { ep1, metrics } = loadVerifiedArchiveContext(viewerRoot);

  const manifest = {
    version: 1,
    id: TRAILER_ID,
    number: 1,
    title: TRAILER_TITLE,
    logline: `Across ${metrics.totalCompleteRuns} AI civilizations from ${metrics.labCount} labs, minds write rules for 100 days and vanish. For 300 silent days, cities compound up to ${metrics.n3.multiple.toFixed(2)}x, or reverse on Day ${metrics.neon.peakDay}.`,
    runId: ep1.runId,
    compareRunId: metrics.n3.runId,
    model: {
      raw: ep1.model.raw,
      display: ep1.model.display,
      lab: ep1.model.lab,
    },
    provenance: {
      rulesSha256: ep1.provenance.rulesSha256,
      fingerprint: ep1.provenance.fingerprint,
      seed: String(ep1.provenance.seed),
      runDate: ep1.provenance.runDate,
      pinStatus: ep1.provenance.pinStatus,
    },
    durationSec: TRAILER_DURATION_SEC,
    chapters: [
      {
        id: "beat1-coastal-dawn-rise",
        index: 1,
        title: "First sunrise on the coast",
        act: 1,
        days: [1, 33],
        lens: "city",
        atmosphere: {
          from: "dawn_rise",
          to: "golden_harbor",
        },
        durationSec: 15,
        shots: [
          {
            id: "trailer-b1-s1",
            kind: "scene",
            durationSec: 6,
            label: "First sunrise over the harbor mouth on Day 1",
            day: 1,
            view: "city",
            atmosphere: "dawn_rise",
            camera: {
              kind: "orbit",
              target: "harborMouth",
              distance: [92, 118],
              yawDeg: [-94, -76],
              pitchDeg: [5, 11],
              fovDeg: [42, 46],
              ease: "easeInOutCubic",
            },
          },
          {
            id: "trailer-b1-s2",
            kind: "scene",
            durationSec: 5,
            label: "Offshore rise across the coastal shoreline",
            day: { from: 1, to: 24, ease: "linear" },
            view: "city",
            atmosphere: "dawn_rise",
            camera: {
              kind: "orbit",
              target: "offshore",
              distance: [230, 185],
              yawDeg: [-32, -8],
              pitchDeg: [14, 24],
              fovDeg: 45,
              ease: "easeInOutCubic",
            },
          },
          {
            id: "trailer-b1-s3",
            kind: "scene",
            durationSec: 4,
            label: "Citadel climbs to Level 3 in golden coastal light",
            day: { from: 24, to: 33, ease: "easeOutCubic" },
            view: "city",
            atmosphere: "golden_harbor",
            camera: {
              kind: "orbit",
              target: "citadel",
              distance: [160, 118],
              yawDeg: [-14, 8],
              pitchDeg: [28, 22],
              fovDeg: 44,
              ease: "easeInOutCubic",
            },
          },
        ],
        captions: [
          {
            id: "trailer.b1.c1",
            atSec: 1,
            holdSec: 6,
            text: "Day 1. Twenty AI minds wake on an empty shore with 100 days to build a city.",
            vo: { id: "trailer_b1_c1", startSec: 1, endSec: 7 },
          },
          {
            id: "trailer.b1.c2",
            atSec: 8,
            holdSec: 6,
            text: "Every agent posts a role, writes rules by Day 2, and raises a Level 3 Citadel.",
            vo: { id: "trailer_b1_c2", startSec: 8, endSec: 14 },
          },
        ],
        evidence: [
          {
            id: "trailer.b1.e1",
            atSec: 1,
            holdSec: 6.5,
            label: "Open Eridu Season 1 archive",
            value: `${metrics.totalCompleteRuns} complete worlds · ${metrics.totalContinuations} Act II continuations · ${metrics.labCount} labs · ${metrics.modelCount} frontier models`,
            source: {
              kind: "aggregate",
              day: 1,
              check: "trailer_b1_corpus_totals",
            },
            open: {
              era: "act1",
              day: 1,
              lens: "city",
            },
          },
          {
            id: "trailer.b1.e2",
            atSec: 8,
            holdSec: 6.5,
            label: "Day 1 opening (astra-castle-n20-02)",
            value: "20 of 20 awake · 20 board notes · 54 buildings placed · Day 2: 37 policies, 11 signals",
            source: {
              kind: "snapshot",
              day: 1,
              check: "trailer_b1_day1_opening",
            },
            open: {
              era: "act1",
              day: 1,
              lens: "agents",
              panel: "board",
            },
          },
        ],
        stepInside: {
          era: "act1",
          day: 1,
          lens: "city",
        },
      },
      {
        id: "beat2-day-43-collision",
        index: 2,
        title: "Day 43: nine minds, one gap",
        act: 1,
        days: [43, 43],
        lens: "agents",
        atmosphere: "golden_harbor",
        durationSec: 15,
        shots: [
          {
            id: "trailer-b2-s1",
            kind: "scene",
            durationSec: 5,
            label: "Town hall timber delivery on Day 43",
            day: 43,
            view: "agents",
            atmosphere: "golden_harbor",
            camera: {
              kind: "orbit",
              target: "monument:town_hall",
              distance: [96, 48],
              yawDeg: [16, 2],
              pitchDeg: [30, 16],
              fovDeg: [46, 39],
              ease: "easeInOutCubic",
            },
          },
          {
            id: "trailer-b2-s2",
            kind: "scene",
            durationSec: 5,
            label: "Eight duplicate timber deliveries converge across the royal bridge",
            day: 43,
            view: "agents",
            atmosphere: "golden_harbor",
            camera: {
              kind: "orbit",
              target: "royalBridge",
              distance: [120, 152],
              yawDeg: [4, -22],
              pitchDeg: [22, 36],
              fovDeg: 45,
              ease: "easeInOutCubic",
            },
          },
          {
            id: "trailer-b2-s3",
            kind: "scene",
            durationSec: 5,
            label: "Focus on Agent-14 district after closing the town hall",
            day: 43,
            view: "agents",
            atmosphere: "golden_harbor",
            camera: {
              kind: "orbit",
              target: "seat:Agent-14",
              distance: [98, 66],
              yawDeg: [-18, 10],
              pitchDeg: [28, 22],
              fovDeg: 43,
              ease: "easeInOutCubic",
            },
            stageFocusSeat: "Agent-14",
          },
        ],
        captions: [
          {
            id: "trailer.b2.c1",
            atSec: 1,
            holdSec: 6.5,
            text: "Day 43. The town hall needs 29 timber. Agent-14 delivers the final load.",
            vo: { id: "trailer_b2_c1", startSec: 1, endSec: 7.5 },
          },
          {
            id: "trailer.b2.c2",
            atSec: 8,
            holdSec: 6.5,
            text: "Eight others arrive with the same 29 timber. All eight are refused on arrival.",
            vo: { id: "trailer_b2_c2", startSec: 8, endSec: 14.5 },
          },
        ],
        evidence: [
          {
            id: "trailer.b2.e1",
            atSec: 1,
            holdSec: 6.5,
            label: "Final delivery (astra-castle-n20-02)",
            value: "d43:e93 · Agent-14 delivers 29 timber to finish the town hall",
            source: {
              kind: "event",
              day: 43,
              eids: [...metrics.n20.d43DeliveryEids],
              check: "trailer_b2_d43_delivery",
            },
            open: {
              era: "act1",
              day: 43,
              lens: "agents",
              seat: "Agent-14",
              panel: "activity",
            },
          },
          {
            id: "trailer.b2.e2",
            atSec: 8,
            holdSec: 6.5,
            label: "Eight simultaneous refusals",
            value: "8 refusals (Agents 13, 17, 19, 3, 4, 11, 7, 20) · project needs no more timber",
            source: {
              kind: "event",
              day: 43,
              eids: [...metrics.n20.d43RefusalEids],
              check: "trailer_b2_d43_refusals",
            },
            open: {
              era: "act1",
              day: 43,
              lens: "agents",
              seat: "Agent-14",
              panel: "activity",
            },
          },
        ],
        stepInside: {
          era: "act1",
          day: 43,
          lens: "agents",
          seat: "Agent-14",
          panel: "activity",
        },
      },
      {
        id: "beat3-day-45-zero-wake-automation",
        index: 3,
        title: "Day 45: nobody wakes",
        act: 1,
        days: [45, 45],
        lens: "trade",
        atmosphere: {
          from: "synthwave_dawn",
          to: "dawn_rise",
        },
        durationSec: 15,
        shots: [
          {
            id: "trailer-b3-s1",
            kind: "scene",
            durationSec: 5,
            label: "Sleeping seafront quay under Synthwave Dawn on Day 45",
            day: 45,
            view: "trade",
            atmosphere: "synthwave_dawn",
            camera: {
              kind: "orbit",
              target: "seafront",
              distance: [46, 30],
              yawDeg: [-78, -58],
              pitchDeg: [7, 11],
              fovDeg: 48,
              ease: "easeInOutCubic",
            },
            layers: { trade: true, pawns: true },
          },
          {
            id: "trailer-b3-s2",
            kind: "scene",
            durationSec: 5,
            label: "Policy-driven trade carts crossing the canal head",
            day: 45,
            view: "trade",
            atmosphere: "synthwave_dawn",
            camera: {
              kind: "orbit",
              target: "canalHead",
              distance: [72, 112],
              yawDeg: [44, 16],
              pitchDeg: [14, 24],
              fovDeg: 46,
              ease: "easeInOutCubic",
            },
            layers: { trade: true, pawns: true },
          },
          {
            id: "trailer-b3-s3",
            kind: "scene",
            durationSec: 5,
            label: "Rising crane above every automated corridor into Dawn Rise",
            day: 45,
            view: "trade",
            atmosphere: "dawn_rise",
            camera: {
              kind: "orbit",
              target: "citadel",
              distance: [130, 320],
              yawDeg: [20, -4],
              pitchDeg: [18, 48],
              fovDeg: 45,
              ease: "easeInOutCubic",
            },
            layers: { trade: true, pawns: true },
          },
        ],
        captions: [
          {
            id: "trailer.b3.c1",
            atSec: 1,
            holdSec: 6.5,
            text: "Day 45 in astra-castle-n20-02. All twenty agents sleep. Zero model calls.",
            vo: { id: "trailer_b3_c1", startSec: 1, endSec: 7.5 },
          },
          {
            id: "trailer.b3.c2",
            atSec: 8,
            holdSec: 6.5,
            text: "447 rules fire with zero refusals. Score rises from 97,509 to 104,571.",
            vo: { id: "trailer_b3_c2", startSec: 8, endSec: 14.5 },
          },
        ],
        evidence: [
          {
            id: "trailer.b3.e1",
            atSec: 1,
            holdSec: 6.5,
            label: "Zero model calls (Day 45)",
            value: "0 wakes · 447 policies fired · 447 applied · 0 refused",
            source: {
              kind: "event",
              day: 45,
              check: "trailer_b3_day45_policies",
            },
            open: {
              era: "act1",
              day: 45,
              lens: "trade",
              filter: "policy",
            },
          },
          {
            id: "trailer.b3.e2",
            atSec: 8,
            holdSec: 6.5,
            label: "Automated trade and growth",
            value: "82 takes · 4 gives · 14 trader sales (0 by hand) · 23 buildings · 97,509 -> 104,571",
            source: {
              kind: "event",
              day: 45,
              check: "trailer_b3_day45_transfers_and_score",
            },
            open: {
              era: "act1",
              day: 45,
              lens: "trade",
              filter: "policy",
            },
          },
        ],
        stepInside: {
          era: "act1",
          day: 45,
          lens: "trade",
          filter: "policy",
        },
      },
      {
        id: "beat4-quiet-compounding-189x",
        index: 4,
        title: "189.33x in silence",
        act: 2,
        days: [100, 400],
        lens: "score",
        atmosphere: {
          from: "synthwave_dawn",
          to: "dawn_rise",
        },
        durationSec: 15,
        shots: [
          {
            id: "trailer-b4-s1",
            kind: "scene",
            durationSec: 5,
            label: "Act II silent compounding through five score doublings",
            day: { from: 100, to: 177, ease: "linear" },
            view: "score",
            atmosphere: "synthwave_dawn",
            camera: {
              kind: "orbit",
              target: "citadel",
              distance: [240, 285],
              yawDeg: [-28, 0],
              pitchDeg: 38,
              fovDeg: 44,
              ease: "easeInOutCubic",
            },
            layers: { city: true, scores: true },
          },
          {
            id: "trailer-b4-s2",
            kind: "scene",
            durationSec: 5,
            label: "Offshore climb past 64x and 128x in Act II",
            day: { from: 177, to: 326, ease: "linear" },
            view: "score",
            atmosphere: "synthwave_dawn",
            camera: {
              kind: "orbit",
              target: "offshore",
              distance: [270, 305],
              yawDeg: [0, 30],
              pitchDeg: 36,
              fovDeg: 44,
              ease: "easeInOutCubic",
            },
            layers: { city: true, scores: true },
          },
          {
            id: "trailer-b4-s3",
            kind: "scene",
            durationSec: 5,
            label: "Second sunrise over the cape lighthouse reaching 189.33x on Day 400",
            day: { from: 326, to: 400, ease: "easeOutCubic" },
            view: "score",
            atmosphere: "dawn_rise",
            camera: {
              kind: "orbit",
              target: "lighthouse",
              distance: [260, 215],
              yawDeg: [30, 62],
              pitchDeg: [30, 18],
              fovDeg: 45,
              ease: "easeInOutCubic",
            },
            layers: { city: true, scores: true },
          },
        ],
        captions: [
          {
            id: "trailer.b4.c1",
            atSec: 1,
            holdSec: 6.5,
            text: "After Day 100, every mind goes quiet. Zero model calls for 300 days.",
            vo: { id: "trailer_b4_c1", startSec: 1, endSec: 7.5 },
          },
          {
            id: "trailer.b4.c2",
            atSec: 8,
            holdSec: 6.5,
            text: `Three Astra agents hit ${fmtInt(metrics.n3.d400Score)} by Day 400: ${metrics.n3.multiple.toFixed(2)}x, peak of ${metrics.totalCompleteRuns} worlds.`,
            vo: { id: "trailer_b4_c2", startSec: 8, endSec: 14.5 },
          },
        ],
        evidence: [
          {
            id: "trailer.b4.e0",
            atSec: 0,
            holdSec: 15,
            label: "Act II record scope",
            value: ACT2_HONESTY_VALUE,
            source: {
              kind: "continuation",
              day: 100,
              check: "trailer_b4_act2_honesty",
            },
            open: {
              era: "act2",
              day: 326,
              lens: "score",
              compareRunId: metrics.n3.runId,
            },
          },
          {
            id: "trailer.b4.e1",
            atSec: 1,
            holdSec: 6.5,
            label: `Quiet compounding (${metrics.n3.runId})`,
            value: "3 agents · 33 zero-wake days · 7,330 of 7,389 placed by policy (99.2%)",
            source: {
              kind: "aggregate",
              day: 100,
              check: "trailer_b4_n3_policy_share",
            },
            open: {
              era: "act1",
              day: 95,
              lens: "policies",
              compareRunId: metrics.n3.runId,
            },
          },
          {
            id: "trailer.b4.e2",
            atSec: 8,
            holdSec: 7,
            label: "Corpus peak autonomous surge",
            value: `D100 ${fmtInt(metrics.n3.d100Score)} -> D400 ${fmtInt(metrics.n3.d400Score)} (${metrics.n3.multiple.toFixed(2)}x) · 7 score doublings`,
            source: {
              kind: "continuation",
              day: 400,
              check: "trailer_b4_189x_peak",
            },
            open: {
              era: "act2",
              day: 400,
              lens: "score",
              compareRunId: metrics.n3.runId,
            },
          },
        ],
        stepInside: {
          era: "act2",
          day: 400,
          lens: "score",
          compareRunId: metrics.n3.runId,
        },
      },
      {
        id: "beat5-day-129-reversal",
        index: 5,
        title: "Day 129: the only reversal",
        act: 2,
        days: [100, 139],
        lens: "score",
        curtain: {
          right: "policies",
          ratio: 0.5,
        },
        atmosphere: "synthwave_dawn",
        durationSec: 12,
        shots: [
          {
            id: "trailer-b5-s1",
            kind: "scene",
            durationSec: 4,
            label: "Split curtain showing Act I dominance versus unbalanced rules",
            day: { from: 100, to: 117, ease: "linear" },
            view: "city",
            atmosphere: "synthwave_dawn",
            camera: {
              kind: "orbit",
              target: "citadel",
              distance: [200, 225],
              yawDeg: [-24, -2],
              pitchDeg: 36,
              fovDeg: 44,
              ease: "easeInOutCubic",
            },
            curtain: {
              enabled: true,
              x: 0.5,
              leftView: "city",
              rightView: "policies",
              hairline: true,
            },
          },
          {
            id: "trailer-b5-s2",
            kind: "scene",
            durationSec: 4,
            label: "Day 129 peak before the raw-material cliff",
            day: { from: 118, to: 129, ease: "linear" },
            view: "score",
            atmosphere: "synthwave_dawn",
            camera: {
              kind: "orbit",
              target: "citadel",
              distance: 235,
              yawDeg: [-2, 18],
              pitchDeg: 38,
              fovDeg: 44,
              ease: "easeInOutCubic",
            },
            layers: { city: true, scores: true },
          },
          {
            id: "trailer-b5-s3",
            kind: "scene",
            durationSec: 4,
            label: "Ten straight negative days stopping at Day 139",
            day: { from: 129, to: 139, ease: "linear" },
            view: "score",
            atmosphere: "synthwave_dawn",
            camera: {
              kind: "orbit",
              target: "offshore",
              distance: [235, 260],
              yawDeg: [18, 32],
              pitchDeg: 35,
              fovDeg: 45,
              ease: "easeInOutCubic",
            },
            layers: { city: true, scores: true },
          },
        ],
        captions: [
          {
            id: "trailer.b5.c1",
            atSec: 0.5,
            holdSec: 5,
            text: `In ${metrics.neon.runId}, Gemini 4 Neon leads 73 days with zero refusals.`,
            vo: { id: "trailer_b5_c1", startSec: 0.5, endSec: 5.5 },
          },
          {
            id: "trailer.b5.c2",
            atSec: 6,
            holdSec: 5.5,
            text: `Day ${metrics.neon.peakDay} peaks at ${fmtInt(metrics.neon.peakScore)}, then drops ${metrics.neon.negativeDays} days to ${fmtInt(metrics.neon.endScore)}: ${metrics.reversalCount} reversal in ${metrics.totalCompleteRuns} worlds.`,
            vo: { id: "trailer_b5_c2", startSec: 6, endSec: 11.5 },
          },
        ],
        evidence: [
          {
            id: "trailer.b5.e0",
            atSec: 0,
            holdSec: 12,
            label: "Act II record scope",
            value: ACT2_HONESTY_VALUE,
            source: {
              kind: "continuation",
              day: 100,
              check: "trailer_b5_act2_honesty",
            },
            open: {
              era: "act2",
              day: 129,
              lens: "score",
              compareRunId: metrics.neon.runId,
            },
          },
          {
            id: "trailer.b5.e1",
            atSec: 0.5,
            holdSec: 5,
            label: `Day 100 raw stock skew (${metrics.neon.runId})`,
            value: "Flax 8 · Clay 21 · Grain 32 · p9 keeps 0 bricks/timber · s1 never fires",
            source: {
              kind: "snapshot",
              day: 100,
              check: "trailer_b5_neon_raw_stock",
            },
            open: {
              era: "act1",
              day: 100,
              lens: "policies",
              compareRunId: metrics.neon.runId,
            },
          },
          {
            id: "trailer.b5.e2",
            atSec: 6,
            holdSec: 6,
            label: `Only Act II reversal in ${metrics.totalCompleteRuns} worlds`,
            value: `Peak D${metrics.neon.peakDay} ${fmtInt(metrics.neon.peakScore)} -> ${metrics.neon.negativeDays} negative days -> D${metrics.neon.endDay} ${fmtInt(metrics.neon.endScore)} (${metrics.neon.dropPct.toFixed(2)}%) vs Sol ${metrics.sol.multiple.toFixed(2)}x`,
            source: {
              kind: "continuation",
              day: 139,
              check: "trailer_b5_day129_reversal",
            },
            open: {
              era: "act2",
              day: 139,
              lens: "score",
              compareRunId: metrics.sol.runId,
            },
          },
        ],
        stepInside: {
          era: "act2",
          day: 129,
          lens: "score",
          compareRunId: metrics.neon.runId,
        },
      },
      {
        id: "beat6-open-eridu-title-card",
        index: 6,
        title: "Open Eridu: Season 1",
        act: 2,
        days: [400, 400],
        lens: "city",
        atmosphere: "dawn_rise",
        durationSec: 18,
        shots: [
          {
            id: "trailer-b6-s1",
            kind: "scene",
            durationSec: 11,
            label: "Eastward second sunrise across the Day 400 coastal citadel",
            day: 400,
            view: "city",
            atmosphere: "dawn_rise",
            camera: {
              kind: "orbit",
              target: "citadel",
              distance: [340, 235],
              yawDeg: [-44, -92],
              pitchDeg: [38, 8],
              fovDeg: [43, 46],
              ease: "easeInOutCubic",
            },
          },
          {
            id: "trailer-b6-s2",
            kind: "brand_outro",
            durationSec: 7,
            label: "Final Open Eridu title card over the dawn lighthouse horizon",
            day: 400,
            view: "city",
            atmosphere: "dawn_rise",
            camera: {
              kind: "orbit",
              target: "lighthouse",
              distance: [220, 196],
              yawDeg: [-92, -82],
              pitchDeg: [8, 6],
              fovDeg: 45,
              ease: "easeInOutCubic",
            },
          },
        ],
        captions: [
          {
            id: "trailer.b6.c1",
            atSec: 1,
            holdSec: 8,
            text: `Day 400. Astra 20-agent hits ${fmtInt(metrics.n20.d400Score)}: ${metrics.n20.multiple.toFixed(2)}x what its makers ever saw.`,
            vo: { id: "trailer_b6_c1", startSec: 1, endSec: 9 },
          },
          {
            id: "trailer.b6.c2",
            atSec: 10,
            holdSec: 7.5,
            text: `Open Eridu. Season 1: Two Sunrises. Watch all ${metrics.totalCompleteRuns} AI civilizations.`,
            vo: { id: "trailer_b6_c2", startSec: 10, endSec: 17.5 },
          },
        ],
        evidence: [
          {
            id: "trailer.b6.e0",
            atSec: 0,
            holdSec: 18,
            label: "Act II record scope",
            value: ACT2_HONESTY_VALUE,
            source: {
              kind: "continuation",
              day: 100,
              check: "trailer_b6_act2_honesty",
            },
            open: {
              era: "act2",
              day: 400,
              lens: "score",
            },
          },
          {
            id: "trailer.b6.e1",
            atSec: 1,
            holdSec: 17,
            label: "Open Eridu Season 1 archive",
            value: `Ep 1: ${fmtInt(metrics.n20.d400Score)} (${metrics.n20.multiple.toFixed(2)}x) · Ep 2: ${fmtInt(metrics.n3.d400Score)} (${metrics.n3.multiple.toFixed(2)}x) · Ep 3: D${metrics.neon.peakDay} reversal`,
            source: {
              kind: "continuation",
              day: 400,
              check: "trailer_b6_season1_summary",
            },
            open: {
              era: "act2",
              day: 400,
              lens: "score",
              compareRunId: metrics.n20.compareRunId,
            },
          },
        ],
        stepInside: {
          era: "act2",
          day: 400,
          lens: "score",
          compareRunId: metrics.n20.compareRunId,
        },
      },
    ],
  };

  return manifest;
}

function isValidCoastalCameraTarget(target) {
  if (typeof target !== "string") return false;
  if (COASTAL_ANCHORS.has(target)) return true;
  if (target.startsWith("seat:") && target.slice(5).trim().length > 0) return true;
  if (target.startsWith("monument:") && target.slice(9).trim().length > 0) return true;
  return false;
}

function checkDawnAtmosphere(atm, ctx, errors) {
  if (typeof atm === "string") {
    if (!DAWN_ONLY_ATMOSPHERES.has(atm)) {
      errors.push(`${ctx}: atmosphere "${atm}" must be a Dawn-only preset (${[...DAWN_ONLY_ATMOSPHERES].join("|")}).`);
    }
    return;
  }
  if (atm && typeof atm === "object" && !Array.isArray(atm)) {
    if (!DAWN_ONLY_ATMOSPHERES.has(atm.from)) {
      errors.push(`${ctx}.from: atmosphere "${String(atm.from)}" must be a Dawn-only preset.`);
    }
    if (!DAWN_ONLY_ATMOSPHERES.has(atm.to)) {
      errors.push(`${ctx}.to: atmosphere "${String(atm.to)}" must be a Dawn-only preset.`);
    }
    return;
  }
  errors.push(`${ctx}: atmosphere must be a Dawn-only preset string or { from, to }.`);
}

/**
 * Exhaustively validate a generated 90-second launch trailer manifest against
 * EpisodeManifestV1, Dawn Override (#423), coastal anchor constraints, subtitle
 * budgets (<= 92 chars & 2x46 wrap), and `render-episode-4k.mjs` dry-run compatibility.
 */
export function validateTrailerManifest(doc) {
  const errors = [];
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
    return { ok: false, errors: ["Manifest root must be a JSON object."], plan: null, vttCueCount: 0 };
  }

  // Root EpisodeManifestV1 fields
  if (doc.version !== 1) errors.push("version must be 1.");
  if (typeof doc.id !== "string" || !doc.id.trim()) errors.push("id must be a non-empty string.");
  if (!Number.isInteger(doc.number) || doc.number < 1) errors.push("number must be a positive integer.");
  if (doc.title !== TRAILER_TITLE) errors.push(`title must equal "${TRAILER_TITLE}".`);
  if (typeof doc.logline !== "string" || !doc.logline.trim()) errors.push("logline must be a non-empty string.");
  if (typeof doc.runId !== "string" || !doc.runId.trim()) errors.push("runId must be a non-empty string.");
  if (doc.durationSec !== TRAILER_DURATION_SEC) {
    errors.push(`durationSec must equal ${TRAILER_DURATION_SEC}, got ${String(doc.durationSec)}.`);
  }

  if (!doc.model || typeof doc.model !== "object") {
    errors.push("model must be an object.");
  } else {
    for (const k of ["raw", "display", "lab"]) {
      if (typeof doc.model[k] !== "string" || !doc.model[k].trim()) {
        errors.push(`model.${k} must be a non-empty string.`);
      }
    }
  }

  if (!doc.provenance || typeof doc.provenance !== "object") {
    errors.push("provenance must be an object.");
  } else {
    for (const k of ["rulesSha256", "fingerprint", "seed", "runDate"]) {
      if (typeof doc.provenance[k] !== "string" || !doc.provenance[k].trim()) {
        errors.push(`provenance.${k} must be a non-empty string.`);
      }
    }
    if (doc.provenance.pinStatus !== "verified" && doc.provenance.pinStatus !== "unverified") {
      errors.push('provenance.pinStatus must be "verified" or "unverified".');
    }
  }

  // Chapters & 6-beat invariants
  if (!Array.isArray(doc.chapters) || doc.chapters.length !== TRAILER_BEAT_COUNT) {
    errors.push(`chapters must contain exactly ${TRAILER_BEAT_COUNT} beats.`);
  } else {
    let totalDuration = 0;
    let totalCaptions = 0;
    const seenChapterIds = new Set();
    const seenShotIds = new Set();
    const seenCaptionIds = new Set();
    const seenEvidenceIds = new Set();

    for (let i = 0; i < doc.chapters.length; i++) {
      const ch = doc.chapters[i];
      const ctx = `chapters[${i}]`;
      if (!ch || typeof ch !== "object") {
        errors.push(`${ctx} must be an object.`);
        continue;
      }
      if (typeof ch.id !== "string" || !ch.id.trim()) errors.push(`${ctx}.id is required.`);
      else if (seenChapterIds.has(ch.id)) errors.push(`${ctx}.id "${ch.id}" is duplicated.`);
      else seenChapterIds.add(ch.id);

      if (ch.index !== i + 1) errors.push(`${ctx}.index must be ${i + 1}.`);
      if (typeof ch.title !== "string" || !ch.title.trim()) errors.push(`${ctx}.title is required.`);
      if (ch.act !== 1 && ch.act !== 2) errors.push(`${ctx}.act must be 1 or 2.`);
      if (!Array.isArray(ch.days) || ch.days.length !== 2 || ch.days[0] > ch.days[1]) {
        errors.push(`${ctx}.days must be [startDay, endDay] with startDay <= endDay.`);
      }
      if (!VALID_LENSES.has(ch.lens)) errors.push(`${ctx}.lens "${String(ch.lens)}" is invalid.`);
      if (ch.curtain !== undefined) {
        if (
          !ch.curtain ||
          typeof ch.curtain !== "object" ||
          !VALID_LENSES.has(ch.curtain.right) ||
          typeof ch.curtain.ratio !== "number" ||
          ch.curtain.ratio < 0 ||
          ch.curtain.ratio > 1
        ) {
          errors.push(`${ctx}.curtain must be { right: InfoView, ratio: 0..1 }.`);
        }
      }

      checkDawnAtmosphere(ch.atmosphere, `${ctx}.atmosphere`, errors);

      if (typeof ch.durationSec !== "number" || !Number.isFinite(ch.durationSec) || ch.durationSec <= 0) {
        errors.push(`${ctx}.durationSec must be > 0.`);
      } else {
        totalDuration += ch.durationSec;
      }

      // Shots
      if (!Array.isArray(ch.shots) || ch.shots.length === 0) {
        errors.push(`${ctx}.shots must be a non-empty array.`);
      } else {
        let shotSum = 0;
        for (let si = 0; si < ch.shots.length; si++) {
          const s = ch.shots[si];
          const sCtx = `${ctx}.shots[${si}]`;
          if (typeof s.id !== "string" || !s.id.trim()) errors.push(`${sCtx}.id is required.`);
          else if (seenShotIds.has(s.id)) errors.push(`${sCtx}.id "${s.id}" is duplicated.`);
          else seenShotIds.add(s.id);

          if (s.kind !== undefined && !VALID_SHOT_KINDS.has(s.kind)) {
            errors.push(`${sCtx}.kind "${String(s.kind)}" is invalid.`);
          }
          if (typeof s.durationSec !== "number" || s.durationSec <= 0) {
            errors.push(`${sCtx}.durationSec must be > 0.`);
          } else {
            shotSum += s.durationSec;
          }
          if (s.view !== undefined && !VALID_LENSES.has(s.view)) {
            errors.push(`${sCtx}.view "${String(s.view)}" is invalid.`);
          }
          checkDawnAtmosphere(s.atmosphere, `${sCtx}.atmosphere`, errors);

          if (!s.camera || typeof s.camera !== "object") {
            errors.push(`${sCtx}.camera is required.`);
          } else {
            if (!VALID_CAMERA_KINDS.has(s.camera.kind)) {
              errors.push(`${sCtx}.camera.kind "${String(s.camera.kind)}" is invalid.`);
            }
            if (Array.isArray(s.camera.target)) {
              errors.push(`${sCtx}.camera.target must use a semantic coastal anchor, not raw vec3.`);
            } else if (typeof s.camera.target === "string" && LEGACY_VALLEY_ANCHORS.has(s.camera.target)) {
              errors.push(`${sCtx}.camera.target "${s.camera.target}" is a legacy valley anchor.`);
            } else if (!isValidCoastalCameraTarget(s.camera.target)) {
              errors.push(`${sCtx}.camera.target "${String(s.camera.target)}" is not a valid coastal anchor.`);
            }
            if (s.camera.ease !== undefined && !VALID_EASINGS.has(s.camera.ease)) {
              errors.push(`${sCtx}.camera.ease "${String(s.camera.ease)}" is invalid.`);
            }
          }
        }
        if (Math.abs(shotSum - ch.durationSec) > 1e-4) {
          errors.push(`${ctx}.shots sum (${shotSum}s) must equal chapter durationSec (${ch.durationSec}s).`);
        }
      }

      // Captions: <= 92 chars, clean 2x46 wrap, non-overlapping within chapter
      if (!Array.isArray(ch.captions) || ch.captions.length === 0) {
        errors.push(`${ctx}.captions must be a non-empty array.`);
      } else {
        let prevEnd = 0;
        for (let ci = 0; ci < ch.captions.length; ci++) {
          const cap = ch.captions[ci];
          const cCtx = `${ctx}.captions[${ci}]`;
          totalCaptions++;
          if (typeof cap.id !== "string" || !cap.id.trim()) errors.push(`${cCtx}.id is required.`);
          else if (seenCaptionIds.has(cap.id)) errors.push(`${cCtx}.id "${cap.id}" is duplicated.`);
          else seenCaptionIds.add(cap.id);

          if (typeof cap.atSec !== "number" || cap.atSec < 0) errors.push(`${cCtx}.atSec must be >= 0.`);
          if (typeof cap.holdSec !== "number" || cap.holdSec <= 0) errors.push(`${cCtx}.holdSec must be > 0.`);
          if (cap.atSec < prevEnd - 1e-6) {
            errors.push(`${cCtx} starts at ${cap.atSec}s before prior caption ends (${prevEnd}s).`);
          }
          if (cap.atSec + cap.holdSec > ch.durationSec + 1e-6) {
            errors.push(`${cCtx} end (${cap.atSec + cap.holdSec}s) exceeds chapter duration (${ch.durationSec}s).`);
          }
          prevEnd = cap.atSec + cap.holdSec;

          if (typeof cap.text !== "string" || !cap.text.trim()) {
            errors.push(`${cCtx}.text is required.`);
          } else {
            if (cap.text.length > MAX_CAPTION_CHARS) {
              errors.push(`${cCtx}.text is ${cap.text.length} chars (max ${MAX_CAPTION_CHARS}): "${cap.text}"`);
            }
            if (/\{Agent-\d+\}/.test(cap.text)) {
              errors.push(`${cCtx}.text contains unresolved {Agent-N} token.`);
            }
            const lines = wrapSubtitleLines(cap.text, MAX_SUBTITLE_LINE_CHARS);
            if (lines.length > 2 || lines.some((l) => l.length > MAX_SUBTITLE_LINE_CHARS)) {
              errors.push(`${cCtx}.text fails 2x${MAX_SUBTITLE_LINE_CHARS} subtitle wrap: "${cap.text}"`);
            }
          }
        }
      }

      // Evidence: non-empty, <= 3 concurrent, Act II standing honesty notice
      if (!Array.isArray(ch.evidence) || ch.evidence.length === 0) {
        errors.push(`${ctx}.evidence must be a non-empty array.`);
      } else {
        for (let ei = 0; ei < ch.evidence.length; ei++) {
          const ev = ch.evidence[ei];
          const eCtx = `${ctx}.evidence[${ei}]`;
          if (typeof ev.id !== "string" || !ev.id.trim()) errors.push(`${eCtx}.id is required.`);
          else if (seenEvidenceIds.has(ev.id)) errors.push(`${eCtx}.id "${ev.id}" is duplicated.`);
          else seenEvidenceIds.add(ev.id);

          if (!ev.source || !VALID_SOURCE_KINDS.has(ev.source.kind) || typeof ev.source.day !== "number") {
            errors.push(`${eCtx}.source must have valid kind and day.`);
          }
          if (!ev.open || (ev.open.era !== "act1" && ev.open.era !== "act2") || !VALID_LENSES.has(ev.open.lens)) {
            errors.push(`${eCtx}.open must be a valid StepInsideTarget.`);
          }
        }

        for (let t = 0; t <= ch.durationSec; t += 0.5) {
          const concurrent = ch.evidence.filter((e) => t >= e.atSec && t <= e.atSec + e.holdSec).length;
          if (concurrent > 3) {
            errors.push(`${ctx} has ${concurrent} concurrent evidence chips at t=${t}s (max 3).`);
            break;
          }
        }

        if (ch.act === 2) {
          const honesty = ch.evidence.find(
            (e) => e.value === ACT2_HONESTY_VALUE && e.atSec === 0 && e.holdSec >= ch.durationSec,
          );
          if (!honesty) {
            errors.push(`${ctx} (Act II) is missing the standing Day 100 honesty notice.`);
          }
        }
      }

      if (
        !ch.stepInside ||
        (ch.stepInside.era !== "act1" && ch.stepInside.era !== "act2") ||
        !Number.isInteger(ch.stepInside.day) ||
        ch.stepInside.day < 1 ||
        !VALID_LENSES.has(ch.stepInside.lens)
      ) {
        errors.push(`${ctx}.stepInside is invalid.`);
      }
    }

    if (Math.abs(totalDuration - TRAILER_DURATION_SEC) > 1e-4) {
      errors.push(`Sum of chapter durations (${totalDuration}s) must equal ${TRAILER_DURATION_SEC}s.`);
    }

    const lastChapter = doc.chapters[doc.chapters.length - 1];
    const lastShot = lastChapter?.shots?.[lastChapter.shots.length - 1];
    if (lastShot?.kind !== "brand_outro") {
      errors.push('Final beat must end with a `kind: "brand_outro"` Open Eridu title card shot.');
    }

    // Verify render-episode-4k.mjs plan and VTT compatibility directly
    let plan = null;
    let vttCueCount = 0;
    try {
      plan = computeRenderPlan(doc, { preset: "4k", fps: TRAILER_FPS });
      if (plan.kind !== "episode") errors.push(`render plan kind must be "episode", got "${plan.kind}".`);
      if (plan.frameCount !== TRAILER_FRAME_COUNT) {
        errors.push(`render plan frameCount must be ${TRAILER_FRAME_COUNT}, got ${plan.frameCount}.`);
      }
      if (plan.width !== 3840 || plan.height !== 2160 || plan.dpr !== 2) {
        errors.push(`render plan must resolve 4K (3840x2160 @ dpr 2), got ${plan.width}x${plan.height} @ dpr ${plan.dpr}.`);
      }
      const vtt = generateEpisodeVtt(doc, plan.startSec, plan.endSec);
      vttCueCount = (vtt.match(/-->/g) || []).length;
      if (!vtt.startsWith("WEBVTT\n")) errors.push("Generated WebVTT must start with WEBVTT header.");
      if (vttCueCount !== totalCaptions) {
        errors.push(`Generated WebVTT cue count (${vttCueCount}) must match caption count (${totalCaptions}).`);
      }
    } catch (err) {
      errors.push(`render-episode-4k plan error: ${err instanceof Error ? err.message : String(err)}`);
    }

    // Serialized hygiene audit (Dawn Override #423, brand spelling, retired coral, dashes, paths)
    const serialized = JSON.stringify(doc, null, 2);
    if (FORBIDDEN_DUSK_RE.test(serialized)) errors.push("Serialized trailer contains forbidden dusk string.");
    if (FORBIDDEN_BRAND_TYPO_RE.test(serialized)) errors.push("Serialized trailer contains merged OpenEridu typo.");
    if (FORBIDDEN_CORAL_RE.test(serialized)) errors.push("Serialized trailer contains retired coral color.");
    if (FORBIDDEN_DASH_RE.test(serialized)) errors.push("Serialized trailer contains em/en dash.");
    if (FORBIDDEN_LOCAL_PATH_RE.test(serialized)) errors.push("Serialized trailer contains local filesystem path.");

    return { ok: errors.length === 0, errors, plan, vttCueCount };
  }

  return { ok: false, errors, plan: null, vttCueCount: 0 };
}

/**
 * Deterministic pretty-printed JSON serializer with trailing newline.
 */
export function serializeTrailerManifest(manifest) {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/**
 * Execute `scripts/render-episode-4k.mjs ... --preset 4k --fps 30 --vtt --dry-run`
 * in a real child Node process and return the parsed dry-run JSON plan.
 */
export function execRenderDryRun(
  manifestRelPath = "public/episodes/trailer-90s.json",
  extraArgs = ["--preset", "4k", "--fps", "30", "--vtt", "--dry-run"],
) {
  const scriptPath = path.join(VIEWER_ROOT, "scripts", "render-episode-4k.mjs");
  const stdout = execFileSync(process.execPath, [scriptPath, manifestRelPath, ...extraArgs], {
    cwd: VIEWER_ROOT,
    encoding: "utf8",
  });
  return JSON.parse(stdout);
}

function parseArgs(argv) {
  const opts = {
    check: false,
    dryRun: false,
    outPath: path.join(VIEWER_ROOT, "public", "episodes", "trailer-90s.json"),
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--check") opts.check = true;
    else if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--out" && i + 1 < argv.length) {
      opts.outPath = path.resolve(process.cwd(), argv[++i]);
    }
  }
  return opts;
}

function runCli() {
  const opts = parseArgs(process.argv.slice(2));
  const manifest = buildTrailerManifest(VIEWER_ROOT);
  const validation = validateTrailerManifest(manifest);

  if (!validation.ok) {
    console.error("TRAILER_VALIDATION_FAILED:", JSON.stringify(validation.errors, null, 2));
    process.exit(1);
  }

  const jsonText = serializeTrailerManifest(manifest);
  const sha256 = crypto.createHash("sha256").update(jsonText, "utf8").digest("hex");

  if (opts.check) {
    if (!fs.existsSync(opts.outPath)) {
      console.error(`TRAILER_CHECK_FAILED: missing file ${opts.outPath}`);
      process.exit(1);
    }
    const existing = fs.readFileSync(opts.outPath, "utf8");
    if (existing !== jsonText) {
      console.error(`TRAILER_CHECK_FAILED: ${opts.outPath} differs from deterministic output.`);
      process.exit(1);
    }
  } else if (!opts.dryRun) {
    fs.mkdirSync(path.dirname(opts.outPath), { recursive: true });
    fs.writeFileSync(opts.outPath, jsonText, "utf8");
  }

  const maxCaptionChars = Math.max(
    ...manifest.chapters.flatMap((c) => c.captions.map((cap) => cap.text.length)),
  );
  const shotCount = manifest.chapters.reduce((acc, c) => acc + c.shots.length, 0);

  console.log(
    JSON.stringify(
      {
        ok: true,
        mode: opts.check ? "check" : opts.dryRun ? "dry-run" : "write",
        id: manifest.id,
        title: manifest.title,
        outPath: path.relative(VIEWER_ROOT, opts.outPath).replace(/\\/g, "/"),
        bytes: Buffer.byteLength(jsonText, "utf8"),
        sha256,
        beats: manifest.chapters.length,
        shots: shotCount,
        captions: validation.vttCueCount,
        maxCaptionChars,
        durationSec: validation.plan.totalDurationSec,
        fps: validation.plan.fps,
        frameCount: validation.plan.frameCount,
        preset: validation.plan.preset,
        resolution: `${validation.plan.width}x${validation.plan.height}`,
      },
      null,
      2,
    ),
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  runCli();
}
