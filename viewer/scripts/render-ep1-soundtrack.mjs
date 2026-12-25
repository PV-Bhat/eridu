#!/usr/bin/env node
/**
 * Project ERiDU — Deterministic Offline Dawn Dreamwave Soundtrack Renderer (Pure Node.js)
 *
 * Synthesizes a cinema-mastered 7-minute (420s) procedural stereo WAV soundtrack
 * synced 1:1 to Episode 1 ("The Minds Went Quiet", `public/episodes/ep1.json`):
 *   - Ch 1 (0..60s):   Dawn Rise analog pad swell + soft bass entry
 *   - Ch 2-4 (60..275s): Warm nostalgic Dm9 -> Bbmaj9 -> Fmaj7 -> C6/9 breathing chords
 *                        + gentle coastal air + muted 84 BPM pulse + glassy shimmer
 *   - Ch 5 (275..340s): Climactic tension building to Day 100 shutdown sting
 *   - Ch 6 (340..420s): Bass & pulse dissolve cleanly into a sparse suspended chord bed
 *                        + quiet clockwork escapement ticks, resolving into a warm Dawn
 *                        major-9 chord on the final end card
 *
 * Output: standard 44.1 kHz 16-bit stereo PCM RIFF WAV ready for:
 *   node scripts/render-episode-4k.mjs public/episodes/ep1.json --audio <out.wav>
 *
 * Examples:
 *   node scripts/render-ep1-soundtrack.mjs --dry-run
 *   node scripts/render-ep1-soundtrack.mjs --duration=5 --out renders/ep1-preview-5s.wav
 *   node scripts/render-ep1-soundtrack.mjs --out renders/ep1-soundtrack.wav
 */

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const VIEWER_ROOT = path.resolve(__dirname, "..");

export const DEFAULT_SAMPLE_RATE = 44100;
export const DEFAULT_BPM = 84;
export const DEFAULT_SEED = 0x51a7e2;
export const WAV_HEADER_BYTES = 44;

const TWO_PI = Math.PI * 2;
const TABLE_SIZE = 4096;
const TABLE_MASK = TABLE_SIZE - 1;
const BLOCK_SIZE = 256;

/** Precomputed band-limited warm analog wavetables (zero aliasing / zero chiptune harshness). */
function buildWavetables() {
  const sine = new Float64Array(TABLE_SIZE);
  const warmSaw = new Float64Array(TABLE_SIZE);
  const triangle = new Float64Array(TABLE_SIZE);

  for (let i = 0; i < TABLE_SIZE; i++) {
    const phase = (i / TABLE_SIZE) * TWO_PI;
    sine[i] = Math.sin(phase);

    // Band-limited warm analog sawtooth (10 harmonics with gentle Lanczos/Gibbs rolloff)
    let saw = 0;
    const maxH = 10;
    for (let h = 1; h <= maxH; h++) {
      const sigma = Math.sin((Math.PI * h) / (maxH + 1)) / ((Math.PI * h) / (maxH + 1));
      saw += (sigma * Math.sin(phase * h)) / h;
    }
    warmSaw[i] = saw * 0.62;

    // Warm band-limited triangle (odd harmonics 1..9)
    let tri = 0;
    for (let k = 0; k < 5; k++) {
      const h = 2 * k + 1;
      const sign = k % 2 === 0 ? 1 : -1;
      tri += (sign * Math.sin(phase * h)) / (h * h);
    }
    triangle[i] = tri * 0.81;
  }

  return { sine, warmSaw, triangle };
}

const TABLES = buildWavetables();

function sampleTable(table, phase01) {
  const wrapped = phase01 - Math.floor(phase01);
  const pos = wrapped * TABLE_SIZE;
  const idx = pos | 0;
  const frac = pos - idx;
  const a = table[idx & TABLE_MASK];
  const b = table[(idx + 1) & TABLE_MASK];
  return a + (b - a) * frac;
}

/** Deterministic Mulberry32 PRNG for bit-reproducible coastal air & noise textures. */
export function createSeededRng(seed = DEFAULT_SEED) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
}

function clamp(v, lo, hi) {
  if (!Number.isFinite(v)) return lo;
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * clamp(t, 0, 1);
}

function smoothstep(edge0, edge1, x) {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Original nostalgic dreamwave progression (Dm9 -> Bbmaj9 -> Fmaj7 -> C6/9). */
const ACT1_CHORDS = [
  {
    name: "Dm9",
    bassHz: 73.42,
    padHz: [146.83, 220.0, 261.63, 329.63, 349.23],
    shimmerHz: [440.0, 659.25, 587.33, 523.25],
  },
  {
    name: "Bbmaj9",
    bassHz: 58.27,
    padHz: [116.54, 174.61, 220.0, 261.63, 293.66],
    shimmerHz: [349.23, 523.25, 587.33, 440.0],
  },
  {
    name: "Fmaj7",
    bassHz: 87.31,
    padHz: [174.61, 261.63, 329.63, 440.0],
    shimmerHz: [523.25, 659.25, 587.33, 440.0],
  },
  {
    name: "C6/9",
    bassHz: 65.41,
    padHz: [130.81, 196.0, 220.0, 293.66, 329.63],
    shimmerHz: [392.0, 587.33, 659.25, 523.25],
  },
];

/** Act II ("The minds went quiet") sparse suspended chord bed. */
const ACT2_CHORDS = [
  {
    name: "Dsus2(add11)",
    bassHz: 73.42,
    padHz: [146.83, 220.0, 329.63, 392.0],
    shimmerHz: [659.25, 587.33],
  },
  {
    name: "Bbmaj7(#11)",
    bassHz: 58.27,
    padHz: [116.54, 174.61, 220.0, 329.63],
    shimmerHz: [523.25, 440.0],
  },
  {
    name: "Fadd9",
    bassHz: 87.31,
    padHz: [174.61, 261.63, 392.0, 440.0],
    shimmerHz: [587.33, 523.25],
  },
  {
    name: "Am7(11)",
    bassHz: 55.0,
    padHz: [110.0, 164.81, 196.0, 293.66],
    shimmerHz: [440.0, 392.0],
  },
];

/** Final Dawn end-card resolution chord (luminous Dmaj9). */
const FINAL_DAWN_CHORD = {
  name: "Dmaj9",
  bassHz: 73.42,
  padHz: [146.83, 220.0, 293.66, 329.63, 369.99],
  shimmerHz: [587.33, 659.25, 739.99],
};

function printHelp() {
  console.log(`Project ERiDU — Deterministic Episode 1 Dawn Dreamwave Soundtrack Renderer

Usage:
  node scripts/render-ep1-soundtrack.mjs [manifest.json] [options]

Options:
  --episode <path>       Episode manifest JSON (default: public/episodes/ep1.json)
  --out <path>           Output 16-bit stereo WAV path (default: renders/ep1-soundtrack.wav)
  --duration <sec>       Render length in seconds (default: manifest duration, e.g. 420)
  --start <sec>          Start offset within episode timeline in seconds (default: 0)
  --sample-rate <hz>     Output sample rate in Hz (default: 44100)
  --bpm <bpm>            Dreamwave tempo in BPM (default: 84)
  --seed <int>           Deterministic PRNG seed (default: 0x51a7e2)
  --dry-run              Print resolved chapter cue plan & WAV byte estimate, then exit 0
  --help, -h             Show this help message
`);
}

/** Parse CLI flags supporting both `--flag value` and `--flag=value`. */
export function parseCliArgs(argv) {
  const opts = {
    input: null,
    outPath: null,
    durationSec: null,
    startSec: 0,
    sampleRate: DEFAULT_SAMPLE_RATE,
    bpm: DEFAULT_BPM,
    seed: DEFAULT_SEED,
    dryRun: false,
    help: false,
  };

  const readVal = (arg, next) => {
    const eq = arg.indexOf("=");
    if (eq >= 0) return { val: arg.slice(eq + 1), consumedNext: false };
    return { val: next, consumedNext: true };
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const key = a.includes("=") ? a.slice(0, a.indexOf("=")) : a;
    if (a === "--help" || a === "-h") {
      opts.help = true;
    } else if (a === "--dry-run") {
      opts.dryRun = true;
    } else if (key === "--episode" || key === "--input") {
      const { val, consumedNext } = readVal(a, argv[i + 1]);
      if (val) opts.input = val;
      if (consumedNext) i++;
    } else if (key === "--out" || key === "--output") {
      const { val, consumedNext } = readVal(a, argv[i + 1]);
      if (val) opts.outPath = val;
      if (consumedNext) i++;
    } else if (key === "--duration" || key === "--duration-sec") {
      const { val, consumedNext } = readVal(a, argv[i + 1]);
      const n = Number(val);
      if (Number.isFinite(n) && n > 0) opts.durationSec = n;
      if (consumedNext) i++;
    } else if (key === "--start" || key === "--start-sec") {
      const { val, consumedNext } = readVal(a, argv[i + 1]);
      const n = Number(val);
      if (Number.isFinite(n) && n >= 0) opts.startSec = n;
      if (consumedNext) i++;
    } else if (key === "--sample-rate" || key === "--sr") {
      const { val, consumedNext } = readVal(a, argv[i + 1]);
      const n = Math.round(Number(val));
      if (Number.isFinite(n) && n >= 8000 && n <= 96000) opts.sampleRate = n;
      if (consumedNext) i++;
    } else if (key === "--bpm") {
      const { val, consumedNext } = readVal(a, argv[i + 1]);
      const n = Number(val);
      if (Number.isFinite(n) && n >= 60 && n <= 130) opts.bpm = n;
      if (consumedNext) i++;
    } else if (key === "--seed") {
      const { val, consumedNext } = readVal(a, argv[i + 1]);
      const n = Number(val);
      if (Number.isFinite(n)) opts.seed = n >>> 0;
      if (consumedNext) i++;
    } else if (!a.startsWith("-") && !opts.input) {
      opts.input = a;
    }
  }
  return opts;
}

/** Build the deterministic chapter-synced soundtrack plan from an EpisodeManifestV1 JSON object. */
export function buildSoundtrackPlan(manifest, options = {}) {
  const rawChapters = Array.isArray(manifest?.chapters) ? manifest.chapters : [];
  let cursor = 0;
  const chapters = rawChapters.map((ch, idx) => {
    const dur = Math.max(1, Number(ch.durationSec) || 60);
    const startSec = cursor;
    const endSec = cursor + dur;
    cursor = endSec;

    const index = Number(ch.index) || idx + 1;
    const act = ch.act === 2 ? 2 : 1;
    let musicalRole = "act1_dreamwave";
    if (index === 1) musicalRole = "dawn_rise_swell";
    else if (index === 3) musicalRole = "quiet_sleep_shimmer";
    else if (index === 5) musicalRole = "climactic_tension_to_shutoff";
    else if (act === 2 || index >= 6) musicalRole = "act2_quiet_minds_to_dawn_resolution";

    return {
      index,
      id: String(ch.id || `ch${index}`),
      title: String(ch.title || `Chapter ${index}`),
      act,
      startSec,
      endSec,
      durationSec: dur,
      musicalRole,
    };
  });

  const manifestDurationSec =
    chapters.length > 0 ? cursor : Math.max(1, Number(manifest?.durationSec) || 420);
  const startSec = clamp(options.startSec ?? 0, 0, Math.max(0, manifestDurationSec - 0.5));
  const durationSec = clamp(
    options.durationSec ?? manifestDurationSec - startSec,
    0.5,
    manifestDurationSec - startSec,
  );
  const sampleRate = clamp(Math.round(options.sampleRate ?? DEFAULT_SAMPLE_RATE), 8000, 96000);
  const bpm = clamp(options.bpm ?? DEFAULT_BPM, 60, 130);
  const seed = (options.seed ?? DEFAULT_SEED) >>> 0;

  // Locate Day 100 shutoff boundary (adapts cleanly to both 400s and shorter ~140-170s pacing)
  const firstAct2 = chapters.find((c) => c.act === 2);
  const lastAct1 = firstAct2
    ? chapters[Math.max(0, chapters.indexOf(firstAct2) - 1)]
    : chapters[chapters.length - 1];
  const lastAct1Dur = lastAct1?.durationSec ?? 65;
  const shutoffLead = lastAct1Dur >= 30 ? 8.0 : Math.min(6.0, lastAct1Dur * 0.35);
  const shutoffAtSec = firstAct2
    ? Math.max((lastAct1?.startSec ?? 0) + 1.5, firstAct2.startSec - shutoffLead)
    : manifestDurationSec * 0.79;
  const act2StartSec = firstAct2 ? firstAct2.startSec : manifestDurationSec * 0.81;
  const act2Dur = Math.max(1, manifestDurationSec - act2StartSec);
  const endCardLead = act2Dur >= 40 ? 16 : Math.max(6, Math.round(act2Dur * 0.35));
  const endCardStartSec = Math.max(act2StartSec + Math.min(10, act2Dur * 0.45), manifestDurationSec - endCardLead);

  const cues = [
    { kind: "dawn_swell", atSec: 0, label: "Dawn Rise analog pad swell" },
    { kind: "bass_entry", atSec: Math.min(14, (chapters[0]?.endSec ?? 60) * 0.25), label: "Soft muted 84 BPM bass entry" },
  ];
  for (const ch of chapters) {
    if (ch.index > 1 && ch.act === 1) {
      cues.push({
        kind: "chapter_chime",
        atSec: ch.startSec,
        label: `Chapter ${ch.index} transition (${ch.title})`,
      });
    }
  }
  cues.push(
    { kind: "shutoff_sigh", atSec: shutoffAtSec, label: "Day 100 shutdown analog sigh" },
    { kind: "shutoff_bell", atSec: shutoffAtSec + 3.6, label: "Last thought deep bronze bell" },
    { kind: "act2_quiet_minds", atSec: act2StartSec, label: "Act II bass dissolves; sparse bed + clockwork ticks" },
    { kind: "dawn_end_card", atSec: endCardStartSec, label: "Warm Dawn Dmaj9 end-card resolution" },
  );

  const numSamples = Math.round(durationSec * sampleRate);
  const wavBytes = WAV_HEADER_BYTES + numSamples * 4; // stereo 16-bit = 4 bytes/frame

  return {
    episodeId: String(manifest?.id || "ep1-the-minds-went-quiet"),
    title: String(manifest?.title || "The Minds Went Quiet"),
    manifestDurationSec,
    startSec,
    durationSec,
    endSec: startSec + durationSec,
    sampleRate,
    bpm,
    seed,
    numSamples,
    wavBytes,
    shutoffAtSec,
    act2StartSec,
    endCardStartSec,
    chapters,
    cues,
  };
}

/** Evaluate continuous musical envelope & chapter parameters at absolute episode time `tSec`. */
function evaluateTimelineProfile(plan, tSec) {
  const ch1End = plan.chapters[0]?.endSec ?? 60;
  const ch2End = plan.chapters[1]?.endSec ?? 135;
  const ch3End = plan.chapters[2]?.endSec ?? 195;
  const ch4End = plan.chapters[3]?.endSec ?? 275;
  const shutoffAt = plan.shutoffAtSec;
  const act2At = plan.act2StartSec;
  const endCardAt = plan.endCardStartSec;
  const totalEnd = plan.manifestDurationSec;

  // Global gentle fade-in (1.8s) and end-card release fade-out (3.5s)
  const globalFadeIn = smoothstep(0, 1.8, tSec);
  const globalFadeOut = 1 - smoothstep(totalEnd - 3.6, totalEnd - 0.08, tSec);
  const masterEnv = globalFadeIn * globalFadeOut;

  // Ch 1: Dawn Rise swell -> soft bass entry (scales proportionally for snappy shorter chapters)
  if (tSec < ch1End) {
    const riseEnd = Math.min(14, ch1End * 0.38);
    const bassStart = Math.min(13.5, ch1End * 0.36);
    const bassEnd = Math.min(22, ch1End * 0.62);
    const rise = smoothstep(0, riseEnd, tSec);
    const bassIn = smoothstep(bassStart, bassEnd, tSec);
    return {
      masterEnv,
      padGain: lerp(0.14, 0.34, rise),
      padCutoffHz: lerp(240, 1180, rise),
      bassGain: lerp(0.0, 0.21, bassIn),
      shimmerGain: lerp(0.03, 0.12, smoothstep(riseEnd * 0.5, Math.min(28, ch1End * 0.75), tSec)),
      clockGain: 0.0,
      airGain: lerp(0.025, 0.055, rise),
      section: "act1",
      padTriangleMix: lerp(0.68, 0.62, rise),
    };
  }

  // Ch 2 — warm sunlit coastal dreamwave (silky triangle-forward voicing)
  if (tSec < ch2End) {
    return {
      masterEnv,
      padGain: 0.35,
      padCutoffHz: 1160,
      bassGain: 0.24,
      shimmerGain: 0.14,
      clockGain: 0.0,
      airGain: 0.055,
      section: "act1",
      padTriangleMix: 0.62,
    };
  }

  // Ch 3 — hushed, shimmering automated movement
  if (tSec < ch3End) {
    const blendSpan = Math.min(4, Math.max(1.2, (ch3End - ch2End) * 0.2));
    const blendIn = smoothstep(ch2End, ch2End + blendSpan, tSec);
    const blendOut = 1 - smoothstep(ch3End - blendSpan, ch3End, tSec);
    const hushed = blendIn * blendOut;
    return {
      masterEnv,
      padGain: lerp(0.35, 0.3, hushed),
      padCutoffHz: lerp(1160, 920, hushed),
      bassGain: lerp(0.24, 0.15, hushed),
      shimmerGain: lerp(0.14, 0.19, hushed),
      clockGain: lerp(0.0, 0.045, hushed),
      airGain: 0.052,
      section: "act1",
      padTriangleMix: lerp(0.62, 0.72, hushed),
    };
  }

  // Ch 4 — Golden Harbor expansive growth
  if (tSec < ch4End) {
    const swell = smoothstep(ch3End, ch4End, tSec);
    return {
      masterEnv,
      padGain: lerp(0.34, 0.38, swell),
      padCutoffHz: lerp(1120, 1340, swell),
      bassGain: lerp(0.23, 0.26, swell),
      shimmerGain: 0.16,
      clockGain: 0.0,
      airGain: 0.058,
      section: "act1",
      padTriangleMix: 0.62,
    };
  }

  // Ch 5: The last day (275..340s) — climactic tension building to Day 100 shutdown sting
  if (tSec < act2At) {
    const build = smoothstep(ch4End, shutoffAt - 1.5, tSec);
    const shutoffDrop = 1 - smoothstep(shutoffAt - 0.8, shutoffAt + 1.4, tSec);
    const bedReturn = smoothstep(act2At - 2.5, act2At, tSec);
    return {
      masterEnv,
      padGain: lerp(0.36, 0.44, build) * shutoffDrop + 0.18 * bedReturn,
      padCutoffHz: lerp(1180, 1780, build) * shutoffDrop + 640 * (1 - shutoffDrop),
      bassGain: lerp(0.27, 0.33, build) * (1 - smoothstep(shutoffAt - 1.0, shutoffAt + 0.4, tSec)),
      shimmerGain: 0.15 * shutoffDrop,
      clockGain: 0.0,
      airGain: lerp(0.055, 0.038, 1 - shutoffDrop),
      section: bedReturn > 0.5 ? "act2" : "act1",
      padTriangleMix: lerp(0.32, 0.65, 1 - shutoffDrop),
    };
  }

  // Ch 6: Three hundred days of consequence (340..420s) — Act II quiet minds -> Dawn end card
  if (tSec < endCardAt) {
    const settled = smoothstep(act2At, act2At + 4.5, tSec);
    return {
      masterEnv,
      padGain: lerp(0.22, 0.29, settled),
      padCutoffHz: lerp(620, 790, settled),
      bassGain: 0.0, // Strictly zero bass pulse in Act II!
      shimmerGain: 0.085,
      clockGain: lerp(0.06, 0.145, settled),
      airGain: 0.048,
      section: "act2",
      padTriangleMix: 0.72,
    };
  }

  // Final Dawn End Card (404..420s): clockwork fades out, warm luminous Dawn Dmaj9 swells & releases
  const dawnBloom = smoothstep(endCardAt, endCardAt + 7.5, tSec);
  const clockFade = 1 - smoothstep(endCardAt, endCardAt + 5.0, tSec);
  return {
    masterEnv,
    padGain: lerp(0.29, 0.4, dawnBloom),
    padCutoffHz: lerp(780, 1460, dawnBloom),
    bassGain: 0.0,
    shimmerGain: lerp(0.085, 0.15, dawnBloom),
    clockGain: 0.145 * clockFade,
    airGain: lerp(0.048, 0.062, dawnBloom),
    section: "end_dawn",
    padTriangleMix: lerp(0.72, 0.42, dawnBloom),
  };
}

/** 2-pole State-Variable Lowpass Filter state (warm analog rolloff, unconditionally stable). */
function createSvfState() {
  return { low: 0, band: 0 };
}

function svfProcessLowpass(state, input, fCoeff, qDamp) {
  const high = input - state.low - qDamp * state.band;
  state.band += fCoeff * high;
  state.low += fCoeff * state.band;
  return state.low;
}

/**
 * Deterministic pure-Node synthesis of the Episode 1 Dawn Dreamwave stereo soundtrack.
 * Supports full 420s render or fast sub-window renders (`--start`, `--duration`).
 */
export function renderSoundtrackBuffer(plan) {
  const { sampleRate, numSamples, startSec, durationSec, bpm, seed } = plan;
  const left = new Float32Array(numSamples);
  const right = new Float32Array(numSamples);

  const eighthSec = 60 / bpm / 2; // ~0.35714s at 84 BPM
  const chordDurSec = eighthSec * 16; // 2 bars (~5.714s) per chord
  const rng = createSeededRng(seed);

  // Persistent stereo tape delay lines (L = 1 eighth, R = 1.5 eighths)
  const delayLenL = Math.max(64, Math.round(eighthSec * 1.0 * sampleRate));
  const delayLenR = Math.max(64, Math.round(eighthSec * 1.5 * sampleRate));
  const delayBufL = new Float32Array(delayLenL);
  const delayBufR = new Float32Array(delayLenR);
  let delayIdxL = 0;
  let delayIdxR = 0;
  let delayDampL = 0;
  let delayDampR = 0;
  const delayDampCoeff = clamp((TWO_PI * 1450) / sampleRate, 0.05, 0.45);

  // Per-bus SVF filter states & air noise states
  const padSvfL = createSvfState();
  const padSvfR = createSvfState();
  const bassSvf = createSvfState();
  let airBrownL = 0;
  let airBrownR = 0;
  let airLpL = 0;
  let airLpR = 0;

  // Oscillator phase accumulators for up to 5 pad voices (2 detuned oscillators each) + bass
  const padPhaseA = new Float64Array(5);
  const padPhaseB = new Float64Array(5);
  let bassPhaseSaw = 0;
  let bassPhaseSub = 0;
  let shimmerPhase = 0;

  // Track chapter energy statistics for diagnostics & tests
  const chapterStats = plan.chapters.map((ch) => ({
    index: ch.index,
    id: ch.id,
    title: ch.title,
    act: ch.act,
    samples: 0,
    sumSq: 0,
    bassSumSq: 0,
    clockSumSq: 0,
  }));

  // Precompute chapter chime cue times
  const chapterChimeTimes = plan.cues
    .filter((c) => c.kind === "chapter_chime")
    .map((c) => c.atSec);

  const shutoffSighAt = plan.shutoffAtSec;
  const shutoffBellAt = plan.shutoffAtSec + 3.6;
  const invSr = 1 / sampleRate;

  // Render fade boundaries for sub-window renders (--duration < 420) so previews never click
  const renderFadeIn = Math.min(0.15, durationSec * 0.1);
  const renderFadeOut = Math.min(0.35, durationSec * 0.15);

  let peakAbs = 0;
  let totalSumSq = 0;

  // Process in 256-sample control blocks
  for (let blockStart = 0; blockStart < numSamples; blockStart += BLOCK_SIZE) {
    const blockEnd = Math.min(numSamples, blockStart + BLOCK_SIZE);
    const blockMidSec = startSec + (blockStart + (blockEnd - blockStart) * 0.5) * invSr;
    const prof = evaluateTimelineProfile(plan, blockMidSec);

    // Choose chord progression & current chord smoothly
    const chordFloat = blockMidSec / chordDurSec;
    const chordIdx = Math.floor(chordFloat);
    const chordFrac = chordFloat - chordIdx;
    const chordTable =
      prof.section === "end_dawn"
        ? [FINAL_DAWN_CHORD]
        : prof.section === "act2"
          ? ACT2_CHORDS
          : ACT1_CHORDS;
    const chord = chordTable[chordIdx % chordTable.length];

    // Gentle overlapping chord breath envelope (soft swell in/out per 2-bar chord)
    const chordEnv =
      prof.section === "end_dawn"
        ? 0.92
        : 0.72 + 0.28 * Math.sin(Math.PI * chordFrac);

    // Slow analog filter breathing LFO (0.075 Hz)
    const lfoBreath = 1 + 0.16 * Math.sin(TWO_PI * 0.075 * blockMidSec);
    const padCutHz = clamp(prof.padCutoffHz * lfoBreath, 180, 2600);
    const padFCoeff = clamp(2 * Math.sin((Math.PI * padCutHz) / sampleRate), 0.008, 0.55);
    const padQDamp = prof.section === "act2" ? 0.95 : 0.78;

    // Locate current chapter bucket for stats
    let activeStat = null;
    for (let c = 0; c < plan.chapters.length; c++) {
      const ch = plan.chapters[c];
      if (blockMidSec >= ch.startSec && blockMidSec < ch.endSec) {
        activeStat = chapterStats[c];
        break;
      }
    }

    // Per-voice stereo pan weights for the chord notes
    const voiceCount = chord.padHz.length;
    const voiceNorm = 1 / Math.max(1, voiceCount * 1.15);

    for (let i = blockStart; i < blockEnd; i++) {
      const localSec = i * invSr;
      const tSec = startSec + localSec;

      // Sub-window render anti-click envelope
      const winEnv =
        smoothstep(0, renderFadeIn, localSec) *
        (1 - smoothstep(durationSec - renderFadeOut, durationSec, localSec));

      // 1. Warm Analog Dreamwave Pad (detuned band-limited saw + warm triangle pairs)
      let padDryL = 0;
      let padDryR = 0;
      const triMix = prof.padTriangleMix;
      const sawMix = 1 - triMix;

      for (let v = 0; v < voiceCount; v++) {
        const freq = chord.padHz[v];
        // Slight analog stereo detune (±5.5 cents) + gentle drift
        const detA = freq * (1 - 0.0031 - v * 0.00025);
        const detB = freq * (1 + 0.0031 + v * 0.00022);
        padPhaseA[v] = (padPhaseA[v] + detA * invSr) % 1;
        padPhaseB[v] = (padPhaseB[v] + detB * invSr) % 1;

        const sigA =
          sawMix * sampleTable(TABLES.warmSaw, padPhaseA[v]) +
          triMix * sampleTable(TABLES.triangle, padPhaseA[v]);
        const sigB =
          sawMix * sampleTable(TABLES.triangle, padPhaseB[v]) +
          triMix * sampleTable(TABLES.sine, padPhaseB[v]);

        const pan = voiceCount > 1 ? ((v / (voiceCount - 1)) * 2 - 1) * 0.56 : 0;
        const gL = 0.5 * (1 - pan);
        const gR = 0.5 * (1 + pan);
        padDryL += (sigA * gL + sigB * (1 - gL) * 0.65) * voiceNorm;
        padDryR += (sigA * gR + sigB * (1 - gR) * 0.65) * voiceNorm;
      }

      const padFiltL = svfProcessLowpass(padSvfL, padDryL, padFCoeff, padQDamp) * prof.padGain * chordEnv;
      const padFiltR = svfProcessLowpass(padSvfR, padDryR, padFCoeff, padQDamp) * prof.padGain * chordEnv;

      // 2. Warm Muted 8th-Note Analog Bass Pulse (Act I only; strictly 0 in Act II!)
      let bassSample = 0;
      if (prof.bassGain > 0.0005) {
        const stepFloat = tSec / eighthSec;
        const stepIdx = Math.floor(stepFloat);
        const stepPos = (stepFloat - stepIdx) * eighthSec;
        const accent = stepIdx % 4 === 0 ? 1.0 : stepIdx % 2 === 0 ? 0.8 : 0.66;
        const bassEnv =
          smoothstep(0, 0.014, stepPos) * Math.exp(-stepPos / (eighthSec * 0.42));
        const bassCutHz = 115 + 310 * accent * Math.exp(-stepPos / (eighthSec * 0.3));
        const bassFCoeff = clamp(2 * Math.sin((Math.PI * bassCutHz) / sampleRate), 0.008, 0.35);

        bassPhaseSaw = (bassPhaseSaw + chord.bassHz * invSr) % 1;
        bassPhaseSub = (bassPhaseSub + chord.bassHz * invSr) % 1;
        const rawSaw = sampleTable(TABLES.warmSaw, bassPhaseSaw);
        const rawSub = sampleTable(TABLES.sine, bassPhaseSub);
        const filtSaw = svfProcessLowpass(bassSvf, rawSaw, bassFCoeff, 0.85);
        bassSample = (filtSaw * 0.72 + rawSub * 0.52) * bassEnv * prof.bassGain * accent;
      }

      // 3. Sparse Glassy Dawn Shimmer Notes (beats 4 & 10 of each 2-bar chord)
      let shimL = 0;
      let shimR = 0;
      if (prof.shimmerGain > 0.001 && chord.shimmerHz.length > 0) {
        const stepInChordFloat = (tSec % chordDurSec) / eighthSec;
        const activeCue =
          stepInChordFloat >= 4 && stepInChordFloat < 9
            ? { offset: (stepInChordFloat - 4) * eighthSec, slot: 0, pan: -0.42 }
            : stepInChordFloat >= 10 && stepInChordFloat < 15
              ? { offset: (stepInChordFloat - 10) * eighthSec, slot: 1, pan: 0.42 }
              : null;
        if (activeCue) {
          const noteHz = chord.shimmerHz[(chordIdx + activeCue.slot) % chord.shimmerHz.length];
          shimmerPhase = (shimmerPhase + noteHz * invSr) % 1;
          const env =
            smoothstep(0, 0.045, activeCue.offset) * Math.exp(-activeCue.offset / 0.62);
          const s =
            (0.65 * sampleTable(TABLES.triangle, shimmerPhase) +
              0.35 * sampleTable(TABLES.sine, shimmerPhase * 2)) *
            env *
            prof.shimmerGain *
            0.35;
          shimL = s * (0.5 * (1 - activeCue.pan));
          shimR = s * (0.5 * (1 + activeCue.pan));
        }
      }

      // 4. Act II Quiet Clockwork Escapement Ticks (every 4 eighths = 1.428s)
      let clockSample = 0;
      if (prof.clockGain > 0.001) {
        const tickPeriod = eighthSec * 4;
        const tickNum = Math.floor(tSec / tickPeriod);
        const tickPos = tSec - tickNum * tickPeriod;
        if (tickPos >= 0 && tickPos < 0.055) {
          const basePitch = tickNum % 2 === 0 ? 880 : 740;
          const pitch = basePitch * Math.exp(-tickPos * 26);
          const env = smoothstep(0, 0.0025, tickPos) * Math.exp(-tickPos / 0.014);
          clockSample = Math.sin(TWO_PI * pitch * tickPos) * env * prof.clockGain * 0.42;
        }
      }

      // 5. Gentle Seeded Coastal Sea Swell & Harbor Breeze Wash
      const nL = rng();
      const nR = rng();
      airBrownL = (airBrownL + 0.028 * nL) / 1.028;
      airBrownR = (airBrownR + 0.028 * nR) / 1.028;
      const swellMod = 0.72 + 0.28 * Math.sin(TWO_PI * 0.095 * tSec);
      const airAlpha = clamp((TWO_PI * (340 + 130 * swellMod)) / sampleRate, 0.02, 0.25);
      airLpL += airAlpha * (airBrownL * 2.1 - airLpL);
      airLpR += airAlpha * (airBrownR * 2.1 - airLpR);
      const airL = airLpL * prof.airGain * swellMod;
      const airR = airLpR * prof.airGain * swellMod;

      // 6. Chapter Transition Chimes + Day 100 Shutdown Sting ("The minds went quiet")
      let cueSample = 0;
      for (let c = 0; c < chapterChimeTimes.length; c++) {
        const dt = tSec - chapterChimeTimes[c];
        if (dt >= 0 && dt < 2.6) {
          const env = smoothstep(0, 0.03, dt) * Math.exp(-dt / 0.92);
          const tone =
            0.55 * Math.sin(TWO_PI * 220.0 * dt) +
            0.35 * Math.sin(TWO_PI * 329.63 * dt) +
            0.18 * Math.sin(TWO_PI * 659.25 * dt);
          cueSample += tone * env * 0.095;
        }
      }

      // Day 100 serene descending warm fifth sigh (A3 -> D3, E3 -> A2 — poetic & calm, never glitchy)
      const sighDt = tSec - shutoffSighAt;
      if (sighDt >= 0 && sighDt < 2.4) {
        const frac = sighDt / 2.4;
        const env = smoothstep(0, 0.2, sighDt) * Math.exp(-sighDt / 0.92);
        const phase1 = TWO_PI * 220.0 * ((Math.pow(146.83 / 220.0, frac) - 1) / Math.log(146.83 / 220.0)) * 2.4;
        const phase2 = TWO_PI * 164.81 * ((Math.pow(110.0 / 164.81, frac) - 1) / Math.log(110.0 / 164.81)) * 2.4;
        const sigh = 0.58 * Math.sin(phase1) + 0.42 * Math.sin(phase2);
        cueSample += sigh * env * 0.2;
      }

      // Deep resonant Last Thought bronze-analog bell (335.6..339.8s)
      const bellDt = tSec - shutoffBellAt;
      if (bellDt >= 0 && bellDt < 4.2) {
        const env1 = smoothstep(0, 0.015, bellDt) * Math.exp(-bellDt / 1.45);
        const env2 = smoothstep(0, 0.01, bellDt) * Math.exp(-bellDt / 0.78);
        const bell =
          0.72 * Math.sin(TWO_PI * 110.0 * bellDt) * env1 +
          0.22 * Math.sin(TWO_PI * 220.22 * bellDt) * env2 +
          0.09 * Math.sin(TWO_PI * 329.67 * bellDt) * Math.exp(-bellDt / 0.48);
        cueSample += bell * 0.28;
      }

      // 7. Dual-Tap Warm Ping-Pong Stereo Tape Delay Send
      const sendL = padFiltL * 0.52 + shimL * 0.9 + cueSample * 0.65 + clockSample * 0.35;
      const sendR = padFiltR * 0.52 + shimR * 0.9 + cueSample * 0.65 + clockSample * 0.35;
      const tapL = delayBufL[delayIdxL];
      const tapR = delayBufR[delayIdxR];
      delayDampL += delayDampCoeff * (tapL - delayDampL);
      delayDampR += delayDampCoeff * (tapR - delayDampR);
      delayBufL[delayIdxL] = sendL + delayDampR * 0.33;
      delayBufR[delayIdxR] = sendR + delayDampL * 0.31;
      delayIdxL = (delayIdxL + 1) % delayLenL;
      delayIdxR = (delayIdxR + 1) % delayLenR;

      // Sum dry + wet stereo mix
      const env = prof.masterEnv * winEnv;
      const rawL =
        (padFiltL + bassSample + shimL + clockSample * 0.85 + airL + cueSample + delayDampL * 0.28) *
        env;
      const rawR =
        (padFiltR + bassSample + shimR + clockSample * 1.0 + airR + cueSample + delayDampR * 0.26) *
        env;

      // Soft analog tape saturation + -1.0 dBFS ceiling limiter (never clips!)
      const outL = Math.tanh(rawL * 1.18) * 0.89;
      const outR = Math.tanh(rawR * 1.18) * 0.89;
      left[i] = outL;
      right[i] = outR;

      const absMax = Math.max(Math.abs(outL), Math.abs(outR));
      if (absMax > peakAbs) peakAbs = absMax;
      const frameEnergy = 0.5 * (outL * outL + outR * outR);
      totalSumSq += frameEnergy;

      if (activeStat) {
        activeStat.samples++;
        activeStat.sumSq += frameEnergy;
        activeStat.bassSumSq += bassSample * bassSample * env * env;
        activeStat.clockSumSq += clockSample * clockSample * env * env;
      }
    }
  }

  const rms = Math.sqrt(totalSumSq / Math.max(1, numSamples));
  const rmsDb = rms > 1e-7 ? 20 * Math.log10(rms) : -140;

  return {
    left,
    right,
    sampleRate,
    startSec,
    durationSec,
    numSamples,
    peakAbs,
    rmsDb,
    chapterStats: chapterStats.map((s) => ({
      index: s.index,
      id: s.id,
      title: s.title,
      act: s.act,
      samples: s.samples,
      rms: s.samples > 0 ? Math.sqrt(s.sumSq / s.samples) : 0,
      bassRms: s.samples > 0 ? Math.sqrt(s.bassSumSq / s.samples) : 0,
      clockRms: s.samples > 0 ? Math.sqrt(s.clockSumSq / s.samples) : 0,
    })),
    plan,
  };
}

/** Encode stereo Float32 channels into a standard 16-bit PCM RIFF WAV Uint8Array. */
export function encodeStereoWavPcm16(left, right, sampleRate = DEFAULT_SAMPLE_RATE) {
  const numSamples = Math.min(left.length, right.length);
  const numChannels = 2;
  const bitsPerSample = 16;
  const blockAlign = numChannels * (bitsPerSample / 8); // 4 bytes
  const byteRate = sampleRate * blockAlign;
  const dataBytes = numSamples * blockAlign;
  const out = new ArrayBuffer(WAV_HEADER_BYTES + dataBytes);
  const view = new DataView(out);

  const writeAscii = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, "data");
  view.setUint32(40, dataBytes, true);

  let offset = WAV_HEADER_BYTES;
  for (let i = 0; i < numSamples; i++) {
    const sL = clamp(left[i] ?? 0, -1, 1);
    const sR = clamp(right[i] ?? 0, -1, 1);
    view.setInt16(offset, sL < 0 ? Math.round(sL * 0x8000) : Math.round(sL * 0x7fff), true);
    view.setInt16(offset + 2, sR < 0 ? Math.round(sR * 0x8000) : Math.round(sR * 0x7fff), true);
    offset += 4;
  }

  return new Uint8Array(out);
}

/** Run the CLI entrypoint cleanly (exported for programmatic tests as well). */
export function runCli(argv = process.argv.slice(2)) {
  const opts = parseCliArgs(argv);
  if (opts.help) {
    printHelp();
    return { exitCode: 0 };
  }

  const manifestPath = path.resolve(
    VIEWER_ROOT,
    opts.input || path.join("public", "episodes", "ep1.json"),
  );
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Episode manifest not found: ${manifestPath}`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const plan = buildSoundtrackPlan(manifest, opts);
  const outPath = path.resolve(
    VIEWER_ROOT,
    opts.outPath || path.join("renders", `${plan.episodeId}-soundtrack.wav`),
  );

  if (opts.dryRun) {
    const mb = (plan.wavBytes / (1024 * 1024)).toFixed(2);
    console.log(`[soundtrack] DRY RUN — ${plan.episodeId} ("${plan.title}")`);
    console.log(
      `[soundtrack] Window: ${plan.startSec.toFixed(1)}s -> ${plan.endSec.toFixed(1)}s (${plan.durationSec.toFixed(1)}s) @ ${plan.sampleRate} Hz stereo 16-bit PCM (${plan.wavBytes.toLocaleString()} bytes / ${mb} MiB)`,
    );
    console.log(`[soundtrack] Tempo: ${plan.bpm} BPM · Seed: 0x${plan.seed.toString(16)}`);
    for (const ch of plan.chapters) {
      console.log(
        `  Ch ${ch.index} [${ch.startSec}..${ch.endSec}s] Act ${ch.act} · ${ch.title} -> ${ch.musicalRole}`,
      );
    }
    for (const cue of plan.cues) {
      console.log(`  Cue @ ${cue.atSec.toFixed(1)}s · ${cue.kind}: ${cue.label}`);
    }
    console.log(`[soundtrack] Output path: ${outPath}`);
    console.log(
      `[soundtrack] Cinema mux: node scripts/render-episode-4k.mjs ${path.relative(VIEWER_ROOT, manifestPath)} --audio ${path.relative(VIEWER_ROOT, outPath)}`,
    );
    return { exitCode: 0, plan, outPath };
  }

  const t0 = Date.now();
  const rendered = renderSoundtrackBuffer(plan);
  const wavBytes = encodeStereoWavPcm16(rendered.left, rendered.right, rendered.sampleRate);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, wavBytes);
  const elapsedSec = ((Date.now() - t0) / 1000).toFixed(2);

  console.log(
    `[soundtrack] Rendered ${plan.durationSec.toFixed(1)}s stereo WAV (${wavBytes.length.toLocaleString()} bytes) -> ${outPath} in ${elapsedSec}s (peak=${rendered.peakAbs.toFixed(3)}, rms=${rendered.rmsDb.toFixed(1)} dBFS)`,
  );
  return { exitCode: 0, plan, outPath, wavBytes, rendered };
}

const isMain =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  try {
    const res = runCli(process.argv.slice(2));
    process.exit(res.exitCode ?? 0);
  } catch (err) {
    console.error(`[soundtrack] ERROR: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
