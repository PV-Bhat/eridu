#!/usr/bin/env node
/**
 * Project ERiDU — Deterministic Offline 90-Second Launch Trailer Soundtrack ("Two Sunrises")
 *
 * Pure Node.js DSP (zero external dependencies) outputting a cinema-mastered
 * 44.1 kHz 16-bit stereo PCM RIFF `.wav` score synced to the 6-beat 90-second
 * Open Eridu Season 1 launch trailer:
 *   - Beat 1 (0..15s):  Dawn Rise horizon swell — analog pad & coastal air rising from zero
 *   - Beat 2 (15..30s): Day 43 urgent pulse — taut 92 BPM muted synthwave pulse + collision ticks
 *   - Beat 3 (30..45s): Day 45 hushed clockwork — bass drops to hush; precision escapement & shimmer
 *   - Beat 4 (45..60s): 189.33x ascending harmonic bloom — soaring rising chords & bright arpeggio
 *   - Beat 5 (60..72s): Day 129 brief tension drop — minor-second suspension & mechanical friction
 *   - Beat 6 (72..90s): Luminous Dawn Orange Dmaj9 finale — full radiant Dawn chord & clean release
 *
 * Examples:
 *   node scripts/render-trailer-soundtrack.mjs --dry-run
 *   node scripts/render-trailer-soundtrack.mjs --duration=5 --out renders/trailer-5s.wav
 *   node scripts/render-trailer-soundtrack.mjs --out renders/trailer-90s-soundtrack.wav
 */

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  DEFAULT_SAMPLE_RATE,
  WAV_HEADER_BYTES,
  createSeededRng,
  encodeStereoWavPcm16,
} from "./render-ep1-soundtrack.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const VIEWER_ROOT = path.resolve(__dirname, "..");

export const TRAILER_DEFAULT_DURATION_SEC = 90;
export const TRAILER_DEFAULT_BPM = 92;
export const TRAILER_DEFAULT_SEED = 0x90d4a1;

const TWO_PI = Math.PI * 2;
const TABLE_SIZE = 4096;
const TABLE_MASK = TABLE_SIZE - 1;
const BLOCK_SIZE = 256;

function buildWavetables() {
  const sine = new Float64Array(TABLE_SIZE);
  const warmSaw = new Float64Array(TABLE_SIZE);
  const triangle = new Float64Array(TABLE_SIZE);
  for (let i = 0; i < TABLE_SIZE; i++) {
    const phase = (i / TABLE_SIZE) * TWO_PI;
    sine[i] = Math.sin(phase);
    let saw = 0;
    const maxH = 10;
    for (let h = 1; h <= maxH; h++) {
      const sigma = Math.sin((Math.PI * h) / (maxH + 1)) / ((Math.PI * h) / (maxH + 1));
      saw += (sigma * Math.sin(phase * h)) / h;
    }
    warmSaw[i] = saw * 0.62;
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
  return table[idx & TABLE_MASK] + (table[(idx + 1) & TABLE_MASK] - table[idx & TABLE_MASK]) * frac;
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

function createSvfState() {
  return { low: 0, band: 0 };
}

function svfLowpass(state, input, fCoeff, qDamp) {
  const high = input - state.low - qDamp * state.band;
  state.band += fCoeff * high;
  state.low += fCoeff * state.band;
  return state.low;
}

const DEFAULT_TRAILER_BEATS = [
  { index: 1, id: "beat1-dawn-horizon", title: "Dawn Rise horizon swell", startSec: 0, endSec: 15, durationSec: 15, role: "dawn_horizon_swell" },
  { index: 2, id: "beat2-day43-urgent", title: "Day 43 urgent pulse", startSec: 15, endSec: 30, durationSec: 15, role: "day43_urgent_pulse" },
  { index: 3, id: "beat3-day45-clockwork", title: "Day 45 hushed clockwork", startSec: 30, endSec: 45, durationSec: 15, role: "day45_hushed_clockwork" },
  { index: 4, id: "beat4-189x-bloom", title: "189.33x ascending harmonic bloom", startSec: 45, endSec: 60, durationSec: 15, role: "ascending_harmonic_bloom" },
  { index: 5, id: "beat5-day129-tension", title: "Day 129 brief tension drop", startSec: 60, endSec: 72, durationSec: 12, role: "day129_tension_drop" },
  { index: 6, id: "beat6-dawn-finale", title: "Luminous Dawn Orange Dmaj9 finale", startSec: 72, endSec: 90, durationSec: 18, role: "luminous_dawn_dmaj9_finale" },
];

const BEAT_VOICINGS = {
  dawn_horizon_swell: {
    bassHz: 73.42,
    padHz: [146.83, 220.0, 293.66, 329.63], // D5/9 horizon
    arpHz: [440.0, 659.25],
  },
  day43_urgent_pulse: {
    bassHz: 73.42,
    padHz: [146.83, 220.0, 261.63, 329.63, 349.23], // Dm9 taut
    arpHz: [440.0, 523.25, 587.33, 659.25],
  },
  day45_hushed_clockwork: {
    bassHz: 58.27,
    padHz: [116.54, 174.61, 220.0, 329.63], // Bbmaj7(#11) hushed
    arpHz: [523.25, 659.25, 587.33, 440.0],
  },
  ascending_harmonic_bloom: [
    { bassHz: 87.31, padHz: [174.61, 261.63, 329.63, 392.0, 440.0], arpHz: [523.25, 659.25, 783.99, 880.0] }, // Fmaj9
    { bassHz: 65.41, padHz: [130.81, 196.0, 246.94, 293.66, 392.0], arpHz: [587.33, 659.25, 783.99, 987.77] }, // Cmaj9
    { bassHz: 73.42, padHz: [146.83, 220.0, 293.66, 369.99, 440.0], arpHz: [587.33, 739.99, 880.0, 1174.66] }, // Dmaj9 rise
  ],
  day129_tension_drop: {
    bassHz: 73.42,
    padHz: [146.83, 155.56, 220.0, 311.13], // D + Eb minor-second suspension
    arpHz: [311.13, 293.66],
  },
  luminous_dawn_dmaj9_finale: {
    bassHz: 73.42,
    padHz: [146.83, 220.0, 277.18, 329.63, 369.99], // Radiant Dawn Orange Dmaj9 (D3, A3, C#4, E4, F#4)
    arpHz: [440.0, 587.33, 659.25, 739.99, 880.0],
  },
};

function printHelp() {
  console.log(`Project ERiDU — Deterministic 90-Second Launch Trailer Soundtrack ("Two Sunrises")

Usage:
  node scripts/render-trailer-soundtrack.mjs [options]

Options:
  --manifest <path>      Optional trailer manifest JSON (default: public/episodes/trailer-90s.json if present)
  --out <path>           Output 44.1 kHz 16-bit stereo WAV path (default: renders/trailer-90s-soundtrack.wav)
  --duration <sec>       Render length in seconds (default: 90)
  --start <sec>          Start offset in seconds (default: 0)
  --sample-rate <hz>     Output sample rate in Hz (default: 44100)
  --bpm <bpm>            Trailer tempo in BPM (default: 92)
  --seed <int>           Deterministic PRNG seed (default: 0x90d4a1)
  --dry-run              Print resolved 6-beat 90s trailer cue plan & WAV byte size, then exit 0
  --help, -h             Show this help message
`);
}

/** Parse CLI flags supporting both `--flag=value` and `--flag value`. */
export function parseCliArgs(argv) {
  const opts = {
    manifestPath: null,
    outPath: null,
    durationSec: null,
    startSec: 0,
    sampleRate: DEFAULT_SAMPLE_RATE,
    bpm: TRAILER_DEFAULT_BPM,
    seed: TRAILER_DEFAULT_SEED,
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
    } else if (key === "--manifest" || key === "--episode" || key === "--input") {
      const { val, consumedNext } = readVal(a, argv[i + 1]);
      if (val) opts.manifestPath = val;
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
      if (Number.isFinite(n) && n >= 60 && n <= 140) opts.bpm = n;
      if (consumedNext) i++;
    } else if (key === "--seed") {
      const { val, consumedNext } = readVal(a, argv[i + 1]);
      const n = Number(val);
      if (Number.isFinite(n)) opts.seed = n >>> 0;
      if (consumedNext) i++;
    } else if (!a.startsWith("-") && !opts.manifestPath) {
      opts.manifestPath = a;
    }
  }
  return opts;
}

/** Build the deterministic 6-beat 90-second "Two Sunrises" trailer soundtrack plan. */
export function buildTrailerSoundtrackPlan(manifest = null, options = {}) {
  const roles = DEFAULT_TRAILER_BEATS.map((b) => b.role);
  let beats;
  if (manifest && Array.isArray(manifest.chapters) && manifest.chapters.length === 6) {
    let cursor = 0;
    beats = manifest.chapters.map((ch, idx) => {
      const dur = Math.max(1, Number(ch.durationSec) || DEFAULT_TRAILER_BEATS[idx].durationSec);
      const startSec = cursor;
      const endSec = cursor + dur;
      cursor = endSec;
      return {
        index: Number(ch.index) || idx + 1,
        id: String(ch.id || DEFAULT_TRAILER_BEATS[idx].id),
        title: String(ch.title || DEFAULT_TRAILER_BEATS[idx].title),
        startSec,
        endSec,
        durationSec: dur,
        role: roles[idx],
      };
    });
  } else {
    beats = DEFAULT_TRAILER_BEATS.map((b) => ({ ...b }));
  }

  const totalManifestSec = beats[beats.length - 1]?.endSec ?? TRAILER_DEFAULT_DURATION_SEC;
  const startSec = clamp(options.startSec ?? 0, 0, Math.max(0, totalManifestSec - 0.5));
  const durationSec = clamp(
    options.durationSec ?? totalManifestSec - startSec,
    0.5,
    totalManifestSec - startSec,
  );
  const sampleRate = clamp(Math.round(options.sampleRate ?? DEFAULT_SAMPLE_RATE), 8000, 96000);
  const bpm = clamp(options.bpm ?? TRAILER_DEFAULT_BPM, 60, 140);
  const seed = (options.seed ?? TRAILER_DEFAULT_SEED) >>> 0;
  const numSamples = Math.round(durationSec * sampleRate);
  const wavBytes = WAV_HEADER_BYTES + numSamples * 4;

  const cues = [
    { kind: "dawn_horizon_swell", atSec: beats[0].startSec, label: "Beat 1: Dawn Rise horizon swell" },
    { kind: "day43_urgent_pulse", atSec: beats[1].startSec, label: "Beat 2: Day 43 urgent pulse & timber collision" },
    { kind: "day45_hushed_clockwork", atSec: beats[2].startSec, label: "Beat 3: Day 45 hushed zero-wake clockwork" },
    { kind: "ascending_harmonic_bloom", atSec: beats[3].startSec, label: "Beat 4: 189.33x ascending harmonic bloom" },
    { kind: "day129_tension_drop", atSec: beats[4].startSec, label: "Beat 5: Day 129 brief tension drop & friction" },
    { kind: "dawn_orange_dmaj9_finale", atSec: beats[5].startSec, label: "Beat 6: Luminous Dawn Orange Dmaj9 finale" },
  ];

  return {
    id: String(manifest?.id || "trailer-two-sunrises-90s"),
    title: String(manifest?.title || "Two Sunrises"),
    manifestDurationSec: totalManifestSec,
    startSec,
    durationSec,
    endSec: startSec + durationSec,
    sampleRate,
    bpm,
    seed,
    numSamples,
    wavBytes,
    beats,
    cues,
  };
}

/** Evaluate continuous trailer DSP parameters at timestamp `tSec` across the 6 beats. */
function evaluateTrailerProfile(plan, tSec) {
  const [b1, b2, b3, b4, b5, b6] = plan.beats;
  const totalEnd = plan.manifestDurationSec;

  const masterEnv =
    smoothstep(0, 1.4, tSec) * (1 - smoothstep(totalEnd - 3.8, totalEnd - 0.08, tSec));

  // Beat 1: Dawn Rise horizon swell (0..15s)
  if (tSec < b1.endSec) {
    const rise = smoothstep(b1.startSec, b1.endSec - 0.4, tSec);
    return {
      beatIdx: 0,
      role: b1.role,
      masterEnv,
      padGain: lerp(0.12, 0.36, rise),
      padCutoffHz: lerp(180, 1220, rise),
      bassGain: 0.0,
      clockGain: 0.0,
      bloomGain: lerp(0.02, 0.08, rise),
      frictionGain: 0.0,
      finaleGain: 0.0,
      airGain: lerp(0.03, 0.085, rise),
      beatProgress: rise,
    };
  }

  // Beat 2: Day 43 urgent pulse (15..30s)
  if (tSec < b2.endSec) {
    const prog = clamp((tSec - b2.startSec) / b2.durationSec, 0, 1);
    return {
      beatIdx: 1,
      role: b2.role,
      masterEnv,
      padGain: 0.34,
      padCutoffHz: lerp(1250, 1520, prog),
      bassGain: 0.31, // Urgent driving 92 BPM analog pulse
      clockGain: 0.04,
      bloomGain: 0.1,
      frictionGain: 0.0,
      finaleGain: 0.0,
      airGain: 0.045,
      beatProgress: prog,
    };
  }

  // Beat 3: Day 45 hushed clockwork (30..45s)
  if (tSec < b3.endSec) {
    const prog = clamp((tSec - b3.startSec) / b3.durationSec, 0, 1);
    const hush = smoothstep(b3.startSec, b3.startSec + 1.5, tSec);
    return {
      beatIdx: 2,
      role: b3.role,
      masterEnv,
      padGain: lerp(0.32, 0.25, hush),
      padCutoffHz: lerp(1120, 780, hush),
      bassGain: lerp(0.12, 0.045, hush), // Drops dramatically into hushed sleep pulse
      clockGain: lerp(0.08, 0.23, hush), // Crisp quiet factory escapement leads
      bloomGain: 0.12,
      frictionGain: 0.0,
      finaleGain: 0.0,
      airGain: 0.048,
      beatProgress: prog,
    };
  }

  // Beat 4: 189.33x ascending harmonic bloom (45..60s)
  if (tSec < b4.endSec) {
    const prog = clamp((tSec - b4.startSec) / b4.durationSec, 0, 1);
    return {
      beatIdx: 3,
      role: b4.role,
      masterEnv,
      padGain: lerp(0.3, 0.43, prog),
      padCutoffHz: lerp(880, 1940, prog),
      bassGain: lerp(0.12, 0.22, prog),
      clockGain: lerp(0.16, 0.1, prog),
      bloomGain: lerp(0.14, 0.3, prog), // Ascending luminous shimmer arpeggio bloom
      frictionGain: 0.0,
      finaleGain: 0.0,
      airGain: lerp(0.048, 0.072, prog),
      beatProgress: prog,
    };
  }

  // Beat 5: Day 129 brief tension drop (60..72s)
  if (tSec < b5.endSec) {
    const prog = clamp((tSec - b5.startSec) / b5.durationSec, 0, 1);
    const frictionEnv = smoothstep(0.06, 0.2, prog) * (1 - smoothstep(0.68, 0.84, prog));
    const preRise = smoothstep(0.82, 1.0, prog);
    return {
      beatIdx: 4,
      role: b5.role,
      masterEnv,
      padGain: lerp(0.24, 0.15, smoothstep(0, 0.7, prog)) + 0.14 * preRise,
      padCutoffHz: lerp(620, 480, smoothstep(0, 0.7, prog)) + 680 * preRise,
      bassGain: 0.0, // Bass cuts cleanly on the tension drop!
      clockGain: 0.0,
      bloomGain: 0.0,
      frictionGain: 0.2 * frictionEnv,
      finaleGain: 0.0,
      airGain: lerp(0.04, 0.095, preRise),
      beatProgress: prog,
    };
  }

  // Beat 6: Luminous Dawn Orange Dmaj9 finale (72..90s)
  const prog = clamp((tSec - b6.startSec) / b6.durationSec, 0, 1);
  const swell = smoothstep(0, 0.32, prog);
  return {
    beatIdx: 5,
    role: b6.role,
    masterEnv,
    padGain: lerp(0.34, 0.45, swell),
    padCutoffHz: lerp(1360, 1980, swell) * (1 - 0.35 * smoothstep(0.68, 1.0, prog)),
    bassGain: 0.19 * (1 - smoothstep(0.7, 0.92, prog)),
    clockGain: 0.0,
    bloomGain: lerp(0.16, 0.28, swell) * (1 - smoothstep(0.75, 1.0, prog)),
    frictionGain: 0.0,
    finaleGain: lerp(0.22, 0.34, swell),
    airGain: lerp(0.065, 0.045, prog),
    beatProgress: prog,
  };
}

/** Deterministic pure-Node synthesis of the 90-second "Two Sunrises" trailer WAV audio. */
export function renderTrailerSoundtrack(plan) {
  const { sampleRate, numSamples, startSec, durationSec, bpm, seed } = plan;
  const left = new Float32Array(numSamples);
  const right = new Float32Array(numSamples);

  const eighthSec = 60 / bpm / 2; // ~0.32609s at 92 BPM
  const invSr = 1 / sampleRate;
  const rng = createSeededRng(seed);

  // Dual-tap warm stereo tape delay
  const delayLenL = Math.max(64, Math.round(eighthSec * 1.0 * sampleRate));
  const delayLenR = Math.max(64, Math.round(eighthSec * 1.5 * sampleRate));
  const delayBufL = new Float32Array(delayLenL);
  const delayBufR = new Float32Array(delayLenR);
  let dIdxL = 0;
  let dIdxR = 0;
  let dDampL = 0;
  let dDampR = 0;
  const dDampCoeff = clamp((TWO_PI * 1550) / sampleRate, 0.05, 0.45);

  const svfL = createSvfState();
  const svfR = createSvfState();
  const bassSvf = createSvfState();
  let airBrownL = 0;
  let airBrownR = 0;
  let airLpL = 0;
  let airLpR = 0;

  const phaseA = new Float64Array(5);
  const phaseB = new Float64Array(5);
  let bassPhase = 0;
  let arpPhase = 0;

  const beatStats = plan.beats.map((b) => ({
    index: b.index,
    id: b.id,
    title: b.title,
    role: b.role,
    samples: 0,
    sumSq: 0,
    bassSumSq: 0,
    clockSumSq: 0,
    bloomSumSq: 0,
    frictionSumSq: 0,
    finaleSumSq: 0,
  }));

  const fadeIn = Math.min(0.12, durationSec * 0.1);
  const fadeOut = Math.min(0.35, durationSec * 0.15);
  const beat6Start = plan.beats[5].startSec;

  let peakAbs = 0;
  let totalSumSq = 0;

  for (let blockStart = 0; blockStart < numSamples; blockStart += BLOCK_SIZE) {
    const blockEnd = Math.min(numSamples, blockStart + BLOCK_SIZE);
    const midSec = startSec + (blockStart + (blockEnd - blockStart) * 0.5) * invSr;
    const prof = evaluateTrailerProfile(plan, midSec);
    const activeStat = beatStats[prof.beatIdx];

    const voicing =
      prof.role === "ascending_harmonic_bloom"
        ? BEAT_VOICINGS.ascending_harmonic_bloom[
            Math.min(2, Math.floor(prof.beatProgress * 2.99))
          ]
        : BEAT_VOICINGS[prof.role];

    const padFreqs = voicing.padHz;
    const cutHz = clamp(
      prof.padCutoffHz * (1 + 0.12 * Math.sin(TWO_PI * 0.09 * midSec)),
      160,
      2600,
    );
    const padFCoeff = clamp(2 * Math.sin((Math.PI * cutHz) / sampleRate), 0.008, 0.56);
    const norm = 1 / Math.max(1, padFreqs.length * 1.12);

    for (let i = blockStart; i < blockEnd; i++) {
      const localSec = i * invSr;
      const tSec = startSec + localSec;
      const winEnv =
        smoothstep(0, fadeIn, localSec) *
        (1 - smoothstep(durationSec - fadeOut, durationSec, localSec));

      // 1. Stereo-detuned warm analog pad
      let dryL = 0;
      let dryR = 0;
      for (let v = 0; v < padFreqs.length; v++) {
        const f = padFreqs[v];
        phaseA[v] = (phaseA[v] + f * (1 - 0.0032) * invSr) % 1;
        phaseB[v] = (phaseB[v] + f * (1 + 0.0032) * invSr) % 1;
        const a =
          0.62 * sampleTable(TABLES.warmSaw, phaseA[v]) +
          0.38 * sampleTable(TABLES.triangle, phaseA[v]);
        const b =
          0.55 * sampleTable(TABLES.triangle, phaseB[v]) +
          0.45 * sampleTable(TABLES.sine, phaseB[v]);
        const pan = padFreqs.length > 1 ? ((v / (padFreqs.length - 1)) * 2 - 1) * 0.56 : 0;
        dryL += (a * (0.5 * (1 - pan)) + b * 0.36) * norm;
        dryR += (a * (0.5 * (1 + pan)) + b * 0.36) * norm;
      }
      const padL = svfLowpass(svfL, dryL, padFCoeff, 0.78) * prof.padGain;
      const padR = svfLowpass(svfR, dryR, padFCoeff, 0.78) * prof.padGain;

      // 2. Urgent muted 92 BPM bass pulse (strongest Beat 2, hushed Beat 3, zero Beat 1 & Beat 5)
      let bass = 0;
      if (prof.bassGain > 0.0005) {
        const pulseGrid = prof.role === "luminous_dawn_dmaj9_finale" ? eighthSec * 4 : eighthSec;
        const stepFloat = tSec / pulseGrid;
        const stepIdx = Math.floor(stepFloat);
        const stepPos = (stepFloat - stepIdx) * pulseGrid;
        const accent = stepIdx % 4 === 0 ? 1.0 : stepIdx % 2 === 0 ? 0.82 : 0.68;
        const env = smoothstep(0, 0.012, stepPos) * Math.exp(-stepPos / (pulseGrid * 0.44));
        const bCut = 120 + 340 * accent * Math.exp(-stepPos / (pulseGrid * 0.3));
        const bF = clamp(2 * Math.sin((Math.PI * bCut) / sampleRate), 0.008, 0.36);
        bassPhase = (bassPhase + voicing.bassHz * invSr) % 1;
        bass =
          (0.72 * svfLowpass(bassSvf, sampleTable(TABLES.warmSaw, bassPhase), bF, 0.84) +
            0.52 * sampleTable(TABLES.sine, bassPhase)) *
          env *
          prof.bassGain *
          accent;
      }

      // 3. Day 45 hushed precision clockwork escapement
      let clock = 0;
      if (prof.clockGain > 0.001) {
        const tickPeriod = eighthSec * 2;
        const tickNum = Math.floor(tSec / tickPeriod);
        const tickPos = tSec - tickNum * tickPeriod;
        if (tickPos >= 0 && tickPos < 0.048) {
          const basePitch = tickNum % 2 === 0 ? 940 : 760;
          const env = smoothstep(0, 0.0022, tickPos) * Math.exp(-tickPos / 0.012);
          clock =
            Math.sin(TWO_PI * basePitch * Math.exp(-tickPos * 25) * tickPos) *
            env *
            prof.clockGain *
            0.48;
        }
      }

      // 4. Ascending harmonic bloom shimmer arpeggio (peaks Beat 4 & Beat 6!)
      let bloomL = 0;
      let bloomR = 0;
      if (prof.bloomGain > 0.001 && voicing.arpHz.length > 0) {
        const arpPeriod = prof.role === "ascending_harmonic_bloom" ? eighthSec : eighthSec * 2;
        const stepFloat = tSec / arpPeriod;
        const stepIdx = Math.floor(stepFloat);
        const stepPos = (stepFloat - stepIdx) * arpPeriod;
        const noteHz = voicing.arpHz[stepIdx % voicing.arpHz.length];
        arpPhase = (arpPhase + noteHz * invSr) % 1;
        const env = smoothstep(0, 0.02, stepPos) * Math.exp(-stepPos / 0.38);
        const s =
          (0.65 * sampleTable(TABLES.triangle, arpPhase) +
            0.35 * sampleTable(TABLES.sine, arpPhase * 2)) *
          env *
          prof.bloomGain *
          0.32;
        bloomL = s * (stepIdx % 2 === 0 ? 0.68 : 0.32);
        bloomR = s * (stepIdx % 2 === 0 ? 0.32 : 0.68);
      }

      // 5. Day 129 mechanical tension drop friction stutter (Beat 5 only)
      let friction = 0;
      if (prof.frictionGain > 0.001) {
        const stutterPeriod = eighthSec * 1.5;
        const idx = Math.floor(tSec / stutterPeriod);
        const pos = tSec - idx * stutterPeriod;
        if (pos >= 0 && pos < 0.09) {
          const env = smoothstep(0, 0.004, pos) * Math.exp(-pos / 0.026);
          const f1 = 185 - 32 * (idx % 3);
          friction =
            (0.55 * Math.sin(TWO_PI * f1 * pos) +
              0.35 * Math.sin(TWO_PI * f1 * 1.414 * pos) +
              0.25 * rng()) *
            env *
            prof.frictionGain *
            0.7;
        }
      }

      // 6. Luminous Dawn Orange Dmaj9 finale bell shimmer (Beat 6 hit at 72s)
      let finaleSig = 0;
      if (prof.finaleGain > 0.001) {
        const dt = tSec - beat6Start;
        if (dt >= 0) {
          const hitEnv = smoothstep(0, 0.03, dt) * Math.exp(-dt / 3.8);
          const chordGlow =
            0.4 * Math.sin(TWO_PI * 293.66 * dt) +
            0.3 * Math.sin(TWO_PI * 440.0 * dt) +
            0.22 * Math.sin(TWO_PI * 554.37 * dt) +
            0.24 * Math.sin(TWO_PI * 659.25 * dt) +
            0.2 * Math.sin(TWO_PI * 739.99 * dt);
          finaleSig = chordGlow * (0.28 + 0.72 * hitEnv) * prof.finaleGain * 0.42;
        }
      }

      // 7. Coastal Dawn air & horizon riser
      airBrownL = (airBrownL + 0.03 * rng()) / 1.03;
      airBrownR = (airBrownR + 0.03 * rng()) / 1.03;
      airLpL += 0.065 * (airBrownL * 2.1 - airLpL);
      airLpR += 0.065 * (airBrownR * 2.1 - airLpR);
      const airL = airLpL * prof.airGain;
      const airR = airLpR * prof.airGain;

      // Dual-tap warm stereo tape delay
      const sendL = padL * 0.5 + bloomL * 0.9 + finaleSig * 0.75 + clock * 0.35;
      const sendR = padR * 0.5 + bloomR * 0.9 + finaleSig * 0.75 + clock * 0.35;
      dDampL += dDampCoeff * (delayBufL[dIdxL] - dDampL);
      dDampR += dDampCoeff * (delayBufR[dIdxR] - dDampR);
      delayBufL[dIdxL] = sendL + dDampR * 0.33;
      delayBufR[dIdxR] = sendR + dDampL * 0.31;
      dIdxL = (dIdxL + 1) % delayLenL;
      dIdxR = (dIdxR + 1) % delayLenR;

      const env = prof.masterEnv * winEnv;
      const rawL =
        (padL + bass + clock * 0.85 + bloomL + friction + finaleSig + airL + dDampL * 0.28) * env;
      const rawR =
        (padR + bass + clock * 1.0 + bloomR + friction * 0.6 + finaleSig + airR + dDampR * 0.26) *
        env;

      const outL = Math.tanh(rawL * 1.18) * 0.89;
      const outR = Math.tanh(rawR * 1.18) * 0.89;
      left[i] = outL;
      right[i] = outR;

      const absMax = Math.max(Math.abs(outL), Math.abs(outR));
      if (absMax > peakAbs) peakAbs = absMax;
      const e = 0.5 * (outL * outL + outR * outR);
      totalSumSq += e;

      if (activeStat) {
        activeStat.samples++;
        activeStat.sumSq += e;
        activeStat.bassSumSq += bass * bass * env * env;
        activeStat.clockSumSq += clock * clock * env * env;
        activeStat.bloomSumSq += 0.5 * (bloomL * bloomL + bloomR * bloomR) * env * env;
        activeStat.frictionSumSq += friction * friction * env * env;
        activeStat.finaleSumSq += finaleSig * finaleSig * env * env;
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
    beatStats: beatStats.map((s) => ({
      index: s.index,
      id: s.id,
      title: s.title,
      role: s.role,
      samples: s.samples,
      rms: s.samples > 0 ? Math.sqrt(s.sumSq / s.samples) : 0,
      bassRms: s.samples > 0 ? Math.sqrt(s.bassSumSq / s.samples) : 0,
      clockRms: s.samples > 0 ? Math.sqrt(s.clockSumSq / s.samples) : 0,
      bloomRms: s.samples > 0 ? Math.sqrt(s.bloomSumSq / s.samples) : 0,
      frictionRms: s.samples > 0 ? Math.sqrt(s.frictionSumSq / s.samples) : 0,
      finaleRms: s.samples > 0 ? Math.sqrt(s.finaleSumSq / s.samples) : 0,
    })),
    plan,
  };
}

/** CLI runner for the 90-second "Two Sunrises" launch trailer soundtrack. */
export function runCli(argv = process.argv.slice(2)) {
  const opts = parseCliArgs(argv);
  if (opts.help) {
    printHelp();
    return { exitCode: 0 };
  }

  const defaultManifestPath = path.join(VIEWER_ROOT, "public", "episodes", "trailer-90s.json");
  const manifestPath = opts.manifestPath
    ? path.resolve(VIEWER_ROOT, opts.manifestPath)
    : defaultManifestPath;
  const manifest = fs.existsSync(manifestPath)
    ? JSON.parse(fs.readFileSync(manifestPath, "utf8"))
    : null;

  const plan = buildTrailerSoundtrackPlan(manifest, opts);
  const outPath = path.resolve(
    VIEWER_ROOT,
    opts.outPath || path.join("renders", "trailer-90s-soundtrack.wav"),
  );

  if (opts.dryRun) {
    const mb = (plan.wavBytes / (1024 * 1024)).toFixed(2);
    console.log(`[trailer-audio] DRY RUN — ${plan.id} ("${plan.title}")`);
    console.log(
      `[trailer-audio] Window: ${plan.startSec.toFixed(1)}s -> ${plan.endSec.toFixed(1)}s (${plan.durationSec.toFixed(1)}s) @ ${plan.sampleRate} Hz stereo 16-bit PCM (${plan.wavBytes.toLocaleString()} bytes / ${mb} MiB)`,
    );
    console.log(`[trailer-audio] Tempo: ${plan.bpm} BPM · Seed: 0x${plan.seed.toString(16)}`);
    for (const beat of plan.beats) {
      console.log(`  Beat ${beat.index} [${beat.startSec}..${beat.endSec}s] ${beat.title} -> ${beat.role}`);
    }
    console.log(`[trailer-audio] Output path: ${outPath}`);
    console.log(
      `[trailer-audio] Cinema mux: node scripts/render-episode-4k.mjs public/episodes/trailer-90s.json --audio ${path.relative(VIEWER_ROOT, outPath)}`,
    );
    return { exitCode: 0, plan, outPath };
  }

  const t0 = Date.now();
  const rendered = renderTrailerSoundtrack(plan);
  const wavBytes = encodeStereoWavPcm16(rendered.left, rendered.right, rendered.sampleRate);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, wavBytes);
  const elapsedSec = ((Date.now() - t0) / 1000).toFixed(2);

  console.log(
    `[trailer-audio] Rendered ${plan.durationSec.toFixed(1)}s stereo WAV (${wavBytes.length.toLocaleString()} bytes) -> ${outPath} in ${elapsedSec}s (peak=${rendered.peakAbs.toFixed(3)}, rms=${rendered.rmsDb.toFixed(1)} dBFS)`,
  );
  return { exitCode: 0, plan, outPath, wavBytes, rendered };
}

export { encodeStereoWavPcm16 };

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
    console.error(`[trailer-audio] ERROR: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
